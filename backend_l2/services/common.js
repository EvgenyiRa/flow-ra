const redis=require('./redis.js'),
      configs=require('../configs/configs.js');

module.exports.getIP=(req)=>{
  let ip = req.ip; // trust proxy sets ip to the remote client (not to the ip of the last reverse proxy server)
  if (ip.substr(0,7) == '::ffff:') { // fix for if you have both ipv4 and ipv6
    ip = ip.substr(7);
  }
  return ip;
}

module.exports.checkRequired=(valueIn)=> {
  let prOk=true,
      value=valueIn;
  if (!!!valueIn) {
      prOk=false;
      value='';
  }
  else {
    if (typeof valueIn==='string') {
      value=valueIn.trim();
      if (value==='') {
          prOk=false;
      }
    }
  }
  return [prOk,value];
}

module.exports.getRandomInRange=(min, max)=> {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// До завершения очистки Redis локально запрещаем отозванные ключи и устаревшие права.
// Список запретов восстанавливает единственный процесс L2 до открытия RPC.
const revoked=new Map(),pendingRights=new Map(),deletedUsers=new Map();
module.exports.holdDeletedUser=({user_id,id})=>{
  if (!deletedUsers.has(+user_id)) {
    deletedUsers.set(+user_id,new Set());
  }
  deletedUsers.get(+user_id).add(id);
};
module.exports.isRevoked=key=>revoked.has(key);
module.exports.holdSessions=({revoked_keys,user_id,rights_version})=>{
  for (const key of revoked_keys) {
    revoked.set(key,(revoked.get(key) || 0)+1);
  }
  if (rights_version!==null) {
    pendingRights.set(+user_id,Math.max(pendingRights.get(+user_id) || 0,+rights_version));
  }
};
module.exports.releaseSessions=({revoked_keys,user_id,rights_version,id})=>{
  const jobs=deletedUsers.get(+user_id);
  if ((jobs) && (jobs.delete(id)) && (!jobs.size)) {
    deletedUsers.delete(+user_id);
  }
  for (const key of revoked_keys) {
    const count=revoked.get(key);
    if (count>1) {
      revoked.set(key,count-1);
    }
    else {
      revoked.delete(key);
    }
  }
  if (pendingRights.get(+user_id)===+rights_version) {
    pendingRights.delete(+user_id);
  }
};

// Ограничиваем ожидание каждой команды, включая чтение и запись в цикле CAS.
// Таймаут не отменяет уже отправленную запись. При повторе проверяем версию и ключ.
const sessionRedis=async run=>{
  if (redis.client.isReady===false) {
    throw new Error('Redis недоступен');
  }
  let timer;
  try {
    return await Promise.race([
      run(redis.client),
      new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(new Error('Истекло время ожидания Redis')),3000);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
};
module.exports.sessionRedis=sessionRedis;

// Единственный источник сессии и прав — GET usr_<keyAuth>. Запрет не может дать доступ.
module.exports.getUserRedis=async (keyAuth,throwOnError=false)=>{
  if ((typeof keyAuth!=='string') || (keyAuth.length===0) || (revoked.has(keyAuth))) {
    return false;
  }
  try {
    const json=await sessionRedis(client=>client.get('usr_'+keyAuth));
    if ((!json) || (revoked.has(keyAuth))) {
      return false;
    }
    const user=JSON.parse(json);
    if ((!user) || (user.pending) || (deletedUsers.has(+user.id))) {
      return false;
    }
    if ((pendingRights.get(+user.id) || 0)>(user.rightsVersion || 0)) {
      return {json:JSON.stringify({...user,rights:false})};
    }
    return {json};
  } catch (err) {
    if (throwOnError) {
      throw err;
    }
    console.error('Ошибка проверки сессии',err.message);
    return false;
  }
};

//Обновляем только изменённые поля. Не перезаписываем чужие изменения или удалённый ключ.
//Если задан ttl (>0), одновременно продлеваем срок жизни ключа (при восстановлении сессии).
const replaceSession=`if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end
redis.call('SET',KEYS[1],ARGV[2],'XX','KEEPTTL')
return 1`;
const replaceSessionEx=`if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end
redis.call('SET',KEYS[1],ARGV[2],'XX','EX',tonumber(ARGV[3]))
return 1`;
module.exports.patchSession=async (key,patch,ttl)=>{
  const name='usr_'+key,
        extend=((Number.isInteger(ttl)) && (ttl>0));
  for (let i=0;i<5;i++) {
    const raw=await sessionRedis(client=>client.get(name));
    if (!raw) {
      return false;
    }
    const current=JSON.parse(raw);
    const updated={...current,...patch};
    // После конфликта CAS повторно сверяем версию именно с прочитанным значением.
    if ((patch.rightsVersion!==undefined) && ((current.rightsVersion || 0)>patch.rightsVersion)) {
      updated.hash=current.hash;
      updated.rights=current.rights;
      updated.rightsVersion=current.rightsVersion;
    }
    const next=JSON.stringify(updated);
    const cmd=(extend)?['EVAL',replaceSessionEx,'1',name,raw,next,String(ttl)]:['EVAL',replaceSession,'1',name,raw,next];
    if (await sessionRedis(client=>client.sendCommand(cmd))) {
      return true;
    }
  }
  throw new Error('Конфликт обновления сессии');
};

module.exports.setParamsForSQL=(params,data)=> {
  if ((!!params) & (!!data)) {
      let keySql='sql',
          keyParams='params';
      if (data.hasOwnProperty('execsql')) {
        keySql='execsql';  
      }
      if (data.hasOwnProperty('exec_params_in')) {
        keyParams='exec_params_in';  
      }      
      if (['mysql','pg'].indexOf(configs.database.dbtype)===-1) {
        if (typeof data['params']==='undefined') {
          data[keyParams]={};
        }
        for (let item in params) {
          if (!Array.isArray(params[item])) {
            data[keyParams][item]=params[item];
          }
          else {
              if (params[item].length>0) {
                let parSimv;
                if (configs.database.dbtype==='ora') {
                    parSimv=':';
                }
                else if (configs.database.dbtype==='mssql') {
                    parSimv='@';
                }
                let str_for_sql_params=parSimv+item+'_0';
                data[keyParams][item+'_0']=params[item][0];
                for (var i = 1; i < params[item].length; i++) {
                  data[keyParams][item+'_'+i]=params[item][i];
                  str_for_sql_params+=','+parSimv+item+'_'+i;
                }
                data[keySql]=data[keySql].split(parSimv+item).join(str_for_sql_params);
              }
              else {
                  if (configs.database.dbtype==='ora') {
                      data[keyParams][item]='';
                  }
                  else if (configs.database.dbtype==='mssql') {
                      data[keyParams][item]=null;
                  }
              }
          }
        };
      }
      else {
        if (typeof data['params']==='undefined') {
          data[keyParams]=[];
        }
        //для mysql параметры для запроса передаются знаком "?",
        //нет четкой привязки параметру, поэтому необходимо повторяющиеся параметры передать столько раз,
        //сколько они повторяются строго в последовательности, которой встречаются
        function pos_sl_simv(sql_true_v,pos_v) {
            var mass_simv=['+',' ',',',')','(',';','&','%','\'','=','|','\n','\r'];
            var pos_simv=77777;
            mass_simv.forEach(function(element) {
                var pos_pr_v=sql_true_v.indexOf(element,(pos_v+1));
                if ((pos_pr_v<pos_simv) & (pos_pr_v!=-1)) {
                    pos_simv=pos_pr_v;
                }
            });
            return pos_simv;
        }

        let simvUpd,
            countParam=0;
        if (configs.database.dbtype==='mysql') {
            simvUpd='?';
        }
        else {
            simvUpd='$';
        }

        var paramsMap={};//для pg маппинг чтобы не было повторений

        const calc_one_param=()=> {
          if ((pos>-1) && (typeof data[keySql][pos+1]==='string') && (data[keySql][pos+1]!==':')) {
              let pos_pr=pos_sl_simv(data[keySql],pos),
                  tek_param;
              if (pos_pr===77777) {
                  tek_param=data[keySql].substring((pos+1));
              }
              else {
                  tek_param=data[keySql].substring((pos+1),(pos_pr));
              }

              if (tek_param in params) {                
                let p_one_str_for_sql=simvUpd+((configs.database.dbtype==='mysql')?'':
                                               ((!paramsMap.hasOwnProperty(tek_param))?String(++countParam)
                                                :((!Array.isArray(params[tek_param]))?paramsMap[tek_param]:'')
                                               )
                                              );
                if (Array.isArray(params[tek_param])) {
                  if (params[tek_param].length>0) {
                    if ((configs.database.dbtype==='mysql') || (!paramsMap.hasOwnProperty(tek_param))) {
                      data[keyParams].push(params[tek_param][0]);
                      if (configs.database.dbtype==='pg') {
                        paramsMap[tek_param]=[String(countParam)];
                      }
                      for (var i = 1; i < params[tek_param].length; i++) {
                        var thisCountParam=String(++countParam);
                        data[keyParams].push(params[tek_param][i]);
                        if (configs.database.dbtype==='pg') {
                          paramsMap[tek_param].push(thisCountParam);
                        }
                        p_one_str_for_sql+=','+simvUpd+((configs.database.dbtype==='mysql')?'':thisCountParam);
                      }
                    }
                    else {
                      //повторное использование массива (pg): те же $n
                      p_one_str_for_sql+=paramsMap[tek_param].join(','+simvUpd);
                    }
                  }
                  else {
                    data[keyParams].push(null);
                  }
                }
                else if ((configs.database.dbtype==='mysql') || (!paramsMap.hasOwnProperty(tek_param))) {
                  data[keyParams].push(params[tek_param]);
                  paramsMap[tek_param]=String(countParam);
                }
                data[keySql]=data[keySql].substring(0,pos)+p_one_str_for_sql+data[keySql].substring(pos+tek_param.length+1);
                pos+=p_one_str_for_sql.length;
              }
              else {
                console.log('Не найден параметр для подстановки');
              }
          }
          else if (pos>-1) {
            ++pos;
          }
        }

        let pos = data[keySql].indexOf(":"); // находим первое совпадение
        //console.log(pos);
        calc_one_param();
        while ( pos != -1 ) { // до тех пор, пока не перестанут попадаться совпадения (т.е. indexOf не вернёт -1)
           pos = data[keySql].indexOf(":",pos+1); // находим следующее значение нужного слова (indexOf ищет начиная с позиции, переданной вторым аргументом)
           calc_one_param();
        }

      }
  }
}

module.exports.checkEmail=(value)=> {
  let prOk=false;
  if (typeof value==='string') {
    value=value.trim();          
    const re = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9]){0,61}\.?[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
    prOk=re.test(value);
  }
  return prOk;
}

module.exports.getCheckRight=(rigth,userRights)=> {
  var res=false;
  if (!Array.isArray(userRights)) {
    return false;
  }
  if (Array.isArray(rigth)) {
    for (let r in rigth) {
      if (module.exports.getCheckRight(rigth[r],userRights)) {
        return true;
      }
    }
  }
  for (var i = 0; i < userRights.length; i++) {
    if (userRights[i].RIGHT_SYSNAME===rigth) {
      return true;
    }
  }
  return res;
}
