'use strict';
const crypto=require('crypto'),
      query=require('../db_apis/query.js'),
      configs=require('../configs/configs.js'),
      redis=require('../services/redis.js'),
      getHashPwd=require('./getHashPwd.js'),
      auth2fa=require('./auth2fa.js'),
      {parsePubKey}=require('./sessionCrypto.js');

//вход по корпоративной учетной записи (LDAP / Active Directory) вместо пароля из rep_users.
//Включается только явно: env backend_l2 (configs.json) LDAP_RUN=1 и заданы LDAP_URL, LDAP_DOMAIN, LDAP_URL_ATTR (база поиска).
//Учетная запись сервиса (LDAP_SA_LOGIN/LDAP_SA_PASS) необязательна: с ней пользователь ищется от её имени, затем
//проверяется его пароль (bind по найденному DN); без неё - bind пользователя по UPN (login@LDAP_DOMAIN), а его запись
//ищется от его имени по ответу сервера "Who am I?" (RFC 4532).
//Пароль домена нигде не сохраняется. Пользователь, которого нет в rep_users, создаётся (status 4) со случайным паролем;
//существующему обновляются ФИО/email из домена. Сессия - как после кода 2FA (auth2fa.finish: rep_users_auth + redis),
//код на email не отправляется: пароль проверил домен

const connectTimeout=5000,//мс, подключение к серверу каталога
      opTimeout=10000,//мс, одна операция bind/search (backend_l1 ждёт ответ auth.set без ограничения)
      maxLoginLength=256,
      maxPwdLength=1024,
      lockEx=10,//сек, блокировка создания/обновления одного пользователя (одновременный вход из нескольких вкладок)
      lockTries=50,
      lockDelay=100,//мс между попытками взять блокировку
      whoAmIOid='1.3.6.1.4.1.4203.1.11.3',//RFC 4532 "Who am I?": учетная запись, под которой выполнен bind
      userFilterBase='(&(objectCategory=person)(objectClass=user)',
      ldapAttrs=['sAMAccountName','userPrincipalName','displayName','cn','mail','telephoneNumber','mobile'];

//ответ на регистрацию/восстановление/смену пароля в приложении, пока включен вход через домен
const offMessage='srv.ldapOn';

//коды Active Directory из текста ошибки bind ("... AcceptSecurityContext error, data 533, v4563").
//Неверный пароль и "нет такого пользователя" (52e, 525) не различаем - иначе по ответу подбирали бы логины
const adErrors={
  '530':'srv.ad530',
  '532':'srv.ad532',
  '533':'srv.ad533',
  '701':'srv.ad701',
  '773':'srv.ad773',
  '775':'srv.ad775'
};

const isStr=(v)=>((typeof v==='string') && (v.trim().length>0));

//настройки LDAP или null (выключен/не настроен). Dev hot-reload api-файлов configs не перечитывает -
//ключа ldap может не быть до перезапуска backend_l2
const getCfg=()=>{
  const l=configs.ldap;
  if ((typeof l!=='object') || (l===null) || (l.run!==true)) {
    return null;
  }
  if ((!isStr(l.url)) || (!/^ldaps?:\/\//i.test(l.url.trim())) || (!isStr(l.domain)) || (!isStr(l.attr))) {
    return null;
  }
  const sa=((typeof l.servicesAccount==='object') && (l.servicesAccount!==null))?l.servicesAccount:{},
        useSa=((isStr(sa.login)) && (typeof sa.pass==='string') && (sa.pass.length>0));
  return {
    url:l.url.trim(),
    domain:l.domain.trim(),
    baseDN:l.attr.trim(),
    saLogin:(useSa)?sa.login.trim():null,
    saPass:(useSa)?sa.pass:null
  };
}

const isOn=()=>(getCfg()!==null);

//библиотека нужна только при включенном LDAP - без неё backend_l2 работает по старой схеме
let ldapts=null;
const getLdapts=()=>{
  if (ldapts===null) {
    ldapts=require('ldapts');
  }
  return ldapts;
}

//проверка настроек при запуске: ошибки конфигурации видны сразу, а не при первом входе
if (configs.ldap?.run===true) {
  if (!isOn()) {
    console.error('LDAP: LDAP_RUN=1, но не заданы LDAP_URL (ldap:// или ldaps://), LDAP_DOMAIN, LDAP_URL_ATTR - вход по корпоративным учетным записям выключен, работает обычный вход');
  }
  else {
    try {
      getLdapts();
    } catch (err) {
      console.error('LDAP: не установлена библиотека ldapts (npm install в backend_l2) - вход по корпоративным учетным записям недоступен');
    }
    if ((getCfg().saLogin===null) && ((isStr(configs.ldap.servicesAccount?.login)) || (isStr(configs.ldap.servicesAccount?.pass)))) {
      console.error('LDAP: учетная запись сервиса задана не полностью (нужны LDAP_SA_LOGIN и LDAP_SA_PASS) - поиск выполняется от имени входящего пользователя');
    }
  }
}

//имя учетной записи сервиса для bind: DN ("CN=..."), "DOMAIN\login" и UPN (login@domain) - как есть, иначе login@LDAP_DOMAIN
const bindName=(cfg,login)=>((/[@=\\]/.test(login))?login:`${login}@${cfg.domain}`);

//ввод пользователя: "login", "DOMAIN\login" (часть до "\" не проверяется - домен один) или "login@domain" (UPN/email).
//principal - имя для bind без учетной записи сервиса, filter - поиск с ней. null - недопустимый ввод
const parseLogin=(cfg,loginIn)=>{
  const {escapeFilter}=getLdapts();
  let v=loginIn.trim();
  const bs=v.lastIndexOf('\\');
  if (bs>-1) {
    v=v.substring(bs+1).trim();
  }
  if ((v.length===0) || (v.length>maxLoginLength)) {
    return null;
  }
  const at=v.lastIndexOf('@');
  if (at>-1) {
    if ((at===0) || (at===(v.length-1))) {
      return null;
    }
    return {
      principal:v,
      //значение экранируется (RFC 4515): иначе "*", "(", ")" в логине меняли бы фильтр
      filter:userFilterBase+escapeFilter`(|(userPrincipalName=${v})(mail=${v})))`
    };
  }
  return {
    principal:`${v}@${cfg.domain}`,
    filter:userFilterBase+escapeFilter`(sAMAccountName=${v}))`
  };
}

//запись каталога учетной записи, под которой выполнен bind (без учетной записи сервиса). Ищем по ответу "Who am I?",
//а не по введённому логину: AD сопоставляет имя для bind сначала с явным UPN, затем с sAMAccountName@домен, и поиск
//по вводу мог бы найти другого пользователя (чей логин/email совпал с UPN вошедшего) - вход под чужими данными
const boundEntry=async (cfg,client)=>{
  const {escapeFilter}=getLdapts(),
        who=String((await client.exop(whoAmIOid)).value || '');
  let res;
  if (/^u:/i.test(who)) {
    //AD: "u:DOMAIN\login"
    const sam=who.substring(who.lastIndexOf('\\')+1).replace(/^u:/i,'');
    if (sam.length===0) {
      return null;
    }
    res=await client.search(cfg.baseDN,{scope:'sub',filter:userFilterBase+escapeFilter`(sAMAccountName=${sam}))`,attributes:ldapAttrs});
  }
  else if (/^dn:./i.test(who)) {
    res=await client.search(who.substring(3),{scope:'base',filter:userFilterBase+')',attributes:ldapAttrs});
  }
  else {
    console.warn(`LDAP: сервер не вернул учетную запись на "Who am I?" (${who}) - вход отклонён`);
    return null;
  }
  if (res.searchEntries.length!==1) {
    console.warn(`LDAP: запись вошедшего "${who}" не найдена в базе LDAP_URL_ATTR (найдено: ${res.searchEntries.length}) - вход отклонён`);
    return null;
  }
  return res.searchEntries[0];
}

//первое значение атрибута записи каталога (имя - без учёта регистра)
const entryAttr=(entry,name)=>{
  const nameL=name.toLowerCase(),
        key=Object.keys(entry).find((k)=>(k.toLowerCase()===nameL));
  let v=(key===undefined)?undefined:entry[key];
  if (Array.isArray(v)) {
    v=v[0];
  }
  if (Buffer.isBuffer(v)) {
    v=v.toString('utf8');
  }
  return (typeof v==='string')?v.trim():'';
}

//данные пользователя из записи каталога (размеры - по колонкам rep_users); null - нет логина
const userFromEntry=(entry)=>{
  let login=entryAttr(entry,'sAMAccountName');
  if (login==='') {
    login=entryAttr(entry,'userPrincipalName').split('@')[0];
  }
  if ((login==='') || (login.length>100)) {
    return null;
  }
  const email=entryAttr(entry,'mail').toLowerCase(),
        phone=entryAttr(entry,'telephoneNumber') || entryAttr(entry,'mobile');
  return {
    login,
    fio:(entryAttr(entry,'displayName') || entryAttr(entry,'cn') || login).substring(0,120),
    email:((email.indexOf('@')>0) && (email.length<=254))?email:null,
    phone:(phone!=='')?phone.substring(0,100):null
  };
}

//проверка в каталоге: {state:'ok',user} | {state:'bad',message?} (неверные данные/запись не найдена) | {state:'error'} (сбой связи/настроек)
const checkLdap=async (cfg,p,pwd)=>{
  const {Client,InvalidCredentialsError}=getLdapts(),
        client=new Client({url:cfg.url,connectTimeout,timeout:opTimeout});
  let step='sa';
  try {
    let entry;
    if (cfg.saLogin!==null) {
      await client.bind(bindName(cfg,cfg.saLogin),cfg.saPass);
      const entries=(await client.search(cfg.baseDN,{scope:'sub',filter:p.filter,attributes:ldapAttrs})).searchEntries;
      if (entries.length!==1) {
        console.warn((entries.length>1)
          ?`LDAP: логину "${p.principal}" соответствует несколько записей каталога - вход отклонён`
          :`LDAP: учетная запись "${p.principal}" не найдена в каталоге (база LDAP_URL_ATTR) - вход отклонён`);
        return {state:'bad'};
      }
      entry=entries[0];
      if (!isStr(entry.dn)) {
        return {state:'bad'};
      }
      step='user';
      //пароль проверяет сервер каталога: bind найденной записи (по её DN) на том же соединении
      await client.bind(entry.dn,pwd);
    }
    else {
      step='user';
      await client.bind(p.principal,pwd);
      step='search';
      entry=await boundEntry(cfg,client);
      if (entry===null) {
        return {state:'bad'};
      }
    }
    const user=userFromEntry(entry);
    if (user===null) {
      console.warn(`LDAP: у записи "${entry.dn}" нет sAMAccountName/userPrincipalName - вход отклонён`);
      return {state:'bad'};
    }
    return {state:'ok',user};
  } catch (err) {
    if ((step==='user') && (err instanceof InvalidCredentialsError)) {
      const m=String(err.message || '').match(/data\s+([0-9a-f]+)/i),
            code=(m!==null)?m[1].toLowerCase():'';
      //в журнал - код отказа домена (пароля в ответе нет): по нему видно, почему вход отклонён
      console.warn(`LDAP: домен отклонил вход "${p.principal}": ${(code!=='')?`data ${code}`:String(err.message || '').substring(0,200)}`);
      return (adErrors.hasOwnProperty(code))?{state:'bad',message:adErrors[code]}:{state:'bad'};
    }
    //пароль в журнал не попадает: в тексте ошибок ldapts его нет
    console.error(`LDAP: ${(step==='sa')?'ошибка входа учетной записи сервиса или поиска':((step==='user')?'ошибка проверки пароля':'ошибка поиска')} (${p.principal}):`,err?.message || err);
    return {state:'error'};
  } finally {
    try {
      await client.unbind();
    } catch (err) {
      //соединение уже закрыто
    }
  }
}

const releaseLockLua=`if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end`;

const getLock=async (key)=>{
  const token=crypto.randomBytes(16).toString('hex');
  for (let i=0;i<lockTries;i++) {
    if ((await redis.client.sendCommand(['SET',key,token,'NX','EX',String(lockEx)]))==='OK') {
      return token;
    }
    await new Promise((resolve)=>setTimeout(resolve,lockDelay));
  }
  return null;
}

const resolveFreeEmail=async (emailIn,excludeUserId=null)=>{
  if ((typeof emailIn!=='string') || (emailIn==='')) {
    return null;
  }
  const rows=await query.find0((excludeUserId!==null)?{
    params:[emailIn,excludeUserId],
    sql:`SELECT 1 FROM rep_users WHERE status=4 AND lower(email)=lower($1) AND user_id!=$2 LIMIT 1`
  }:{
    params:[emailIn],
    sql:`SELECT 1 FROM rep_users WHERE status=4 AND lower(email)=lower($1) LIMIT 1`
  });
  if (rows.length>0) {
    console.warn(`LDAP: email "${emailIn}" уже закреплён за другим активным пользователем - поле email пропущено`);
    return null;
  }
  return emailIn;
};

//пользователь rep_users по логину домена (без учёта регистра): {userId} | {message} (вход запрещён)
const syncUser=async (u,ip)=>{
  //активный - первым; заблокированный (5 и др.) - раньше неподтверждённой регистрации (1): иначе блокировку обходили бы через неё
  const rows=await query.find0({
    params:[u.login],
    sql:`SELECT user_id, status, fio, email
           FROM rep_users
          WHERE lower(login)=lower($1)
          ORDER BY case when status=4 then 0
                        when status=1 then 2
                        else 1
                   end,
                   user_id`
  });
  if (rows.length>0) {
    const row=rows[0];
    if (row.status===4) {
      //данные в домене поменялись: обновляем ФИО и email (email пустой в домене - остаётся прежний)
      const freeEmail=(u.email!==null)?(await resolveFreeEmail(u.email,row.user_id)):null,
            email=(freeEmail!==null)?freeEmail:row.email;
      if ((row.fio!==u.fio) || (row.email!==email)) {
        await query.find0({
          params:[row.user_id,u.fio,email,ip],
          sql:`WITH ruOld AS (
                  SELECT fio, email
                    FROM rep_users
                   WHERE user_id=$1
                ),
                ruUpd AS (
                  UPDATE rep_users
                     SET fio=$2,
                         email=$3
                   WHERE user_id=$1
                     AND status=4
               RETURNING fio, email
                )
                INSERT INTO rep_users_logs(user_id, action, params_new, params_old, ip, user_id_changer, insdate, tab_name)
                     SELECT $1, 'updLdap', to_jsonb(n), to_jsonb(o), $4, $1, CURRENT_TIMESTAMP, 'rep_users'
                       FROM ruUpd n, ruOld o`
        });
        await require('./userSessions.js').syncUserSessionsRedis(row.user_id,{fio:u.fio,email});
      }
      return {userId:row.user_id};
    }
    if (row.status===1) {
      //незавершённая регистрация с этим логином (email не подтверждён, входа не было) - запись получает данные домена
      const safeEmail=await resolveFreeEmail(u.email,row.user_id);
      await query.find0({
        params:[row.user_id,u.fio,safeEmail,u.phone,getHashPwd(crypto.randomBytes(32).toString('hex')).hash,ip],
        sql:`WITH ruOld AS (
                SELECT fio, email, phone, status
                  FROM rep_users
                 WHERE user_id=$1
              ),
              ruUpd AS (
                UPDATE rep_users
                   SET fio=$2,
                       email=$3,
                       phone=COALESCE($4,phone),
                       password=$5,
                       status=4
                 WHERE user_id=$1
                   AND status=1
             RETURNING fio, email, phone, status
              )
              INSERT INTO rep_users_logs(user_id, action, params_new, params_old, ip, user_id_changer, insdate, tab_name)
                   SELECT $1, 'activateLdap', to_jsonb(n), to_jsonb(o), $6, $1, CURRENT_TIMESTAMP, 'rep_users'
                     FROM ruUpd n, ruOld o`
      });
      return {userId:row.user_id};
    }
    return {message:'srv.ldapBlocked'};
  }
  //первый вход: пароль случайный (вход по паролю rep_users невозможен), hash - как при регистрации
  const safeEmail=await resolveFreeEmail(u.email,null);
  const res=await query.find0({
    params:[
      u.fio,
      u.login,
      getHashPwd(crypto.randomBytes(32).toString('hex')).hash,
      safeEmail,
      u.phone,
      crypto.randomBytes(64).toString('hex'),
      ip
    ],
    sql:`WITH ruIns AS (
            INSERT INTO rep_users (fio, login, password, email, phone, status, hash)
                 VALUES ($1, $2, $3, $4, $5, 4, $6)
              RETURNING user_id, fio, login, email, phone, status
          )
          INSERT INTO rep_users_logs(user_id, action, params_new, ip, user_id_changer, insdate, tab_name)
               SELECT i.user_id, 'addLdap', to_jsonb(i), $7, i.user_id, CURRENT_TIMESTAMP, 'rep_users'
                 FROM ruIns i
            RETURNING user_id`
  });
  return {userId:res[0].user_id};
}

//вход по учетной записи домена; результат - как у auth.set: {res:true,user} (сессия создана) |
//{res:false,authMessage?} - authMessage backend_l1 показывает вместо стандартного "Неправильное сочетание логин/пароль"
const login=async (loginIn,pwd,visContacts,pwaEndpoint,lang,ip,keySocket,pubKey,userAgent)=>{
  const result={res:false},
        cfg=getCfg();
  //пустой пароль: AD принимает такой bind как анонимный ("unauthenticated bind") - это был бы вход без пароля
  if ((cfg===null) || (typeof loginIn!=='string') || (typeof pwd!=='string') || (pwd.length===0) || (pwd.length>maxPwdLength) || (!parsePubKey(pubKey))) {
    return result;
  }
  let resLdap;
  try {
    const p=parseLogin(cfg,loginIn);
    if (p===null) {
      return result;
    }
    resLdap=await checkLdap(cfg,p,pwd);
  } catch (err) {
    //нет библиотеки ldapts и т.п.
    console.error('LDAP: ошибка проверки учетной записи',err?.message || err);
    resLdap={state:'error'};
  }
  if (resLdap.state==='error') {
    result.authMessage='srv.ldapUnavailable';
    return result;
  }
  if (resLdap.state!=='ok') {
    if (typeof resLdap.message==='string') {
      result.authMessage=resLdap.message;
    }
    return result;
  }
  const keyLock='ldapUserLock_'+resLdap.user.login.toLowerCase(),
        lockToken=await getLock(keyLock);
  if (lockToken===null) {
    result.authMessage='srv.loginInProgress';
    return result;
  }
  let resSync;
  try {
    resSync=await syncUser(resLdap.user,ip);
  } finally {
    await redis.client.sendCommand(['EVAL',releaseLockLua,'1',keyLock,lockToken]).catch(()=>{});
  }
  if (typeof resSync.message==='string') {
    result.authMessage=resSync.message;
    return result;
  }
  //запись о входе (rep_users_auth) и сессия в redis - как после подтверждения кода 2FA
  const user=await auth2fa.finish(resSync.userId,ip,visContacts,pwaEndpoint,lang,keySocket,undefined,pubKey,userAgent);
  if (user===false) {
    return result;
  }
  const safeUser={...user};
  delete safeUser.pubKey;
  return {res:true,user:safeUser};
}

module.exports={
  isOn,
  offMessage,
  login
};
