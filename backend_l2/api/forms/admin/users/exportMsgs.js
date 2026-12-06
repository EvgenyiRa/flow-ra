'use strict';
//Выгрузка переписки в CSV (форма администрирования, право Admin).
//params: {scope, id?, dateFrom?, dateTo?, gzip?}
//  scope: user - переписка пользователя id (чаты, где он участник, и его сообщения в остальных) | group - группа/канал id |
//         allUsers - все личные чаты | allGroups - все группы | allChannels - все каналы | all - вся переписка;
//  dateFrom/dateTo - 'YYYY-MM-DD' (включительно, часовой пояс приложения); gzip - сжатие при передаче (по умолчанию да).
//Файл формирует поток services/exportMsgsWorker.js и передаёт в процесс export того l1, через который пришёл вызов
//(POST http://<адрес l1>:<configs.l1ExportPort>/export/push, разовый билет exportTicket_<ключ> в redis).
//Ответ {fileKey,fileName}: браузер скачивает /export/get?key=<fileKey> (ссылка разовая, действует 60 с) | {err}
const common=require('../../../../services/common.js'),
      query=require('../../../../db_apis/query.js'),
      redis=require('../../../../services/redis.js'),
      configs=require('../../../../configs/configs.js'),
      wsClient=require('../../../../services/webSocketClient.js'),
      exportMsgs=require('../../../../services/exportMsgs.js'),
      exportLabels=require('../../../../forApi/exportLabels.js'),
      {msg}=require('../../../../forApi/i18n.js'),
      randomBytes=require('crypto').randomBytes;

//время жизни билета для l1 (поток выгрузки отправляет POST сразу после соединения с БД)
const ticketTtlS=60;

//части имени файла - подписи labels (exportLabels: переводит фронтенд), group - имя группы/канала
const scopeNames={
  user:'user',
  group:'',
  allUsers:'allUsers',
  allGroups:'allGroups',
  allChannels:'allChannels',
  all:'all'
};

const reDate=/^\d{4}-\d{2}-\d{2}$/;
const isDate=(s)=>((typeof s==='string') && (reDate.test(s)) && (new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s));

//часть имени файла: символы, недопустимые в именах файлов и в заголовке, - пробелы; части имени разделены пробелами
//(длинное имя переносится по словам в сообщении о начале выгрузки)
const safeName=(s)=>String(s).replace(/[\\/:*?"<>|;\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,80).trim();

//дата-время для имени файла в часовом поясе приложения: 2026-11-06 15-30
const fileStamp=()=>{
  try {
    return new Date().toLocaleString('sv-SE',{timeZone:configs.timeZone,hour12:false}).replace(/:/g,'-').slice(0,16);
  } catch (err) {
    return new Date().toISOString().slice(0,16).replace('T',' ').replace(/:/g,'-');
  }
}

//адрес процесса export l1 для POST: хост соединения, по которому пришёл вызов (при нескольких l1 браузер скачивает
//через свой), порт - процесса выгрузок (не порт вебсокетов). Порт по умолчанию - если configs ещё старый (горячая перезагрузка api)
const getL1Url=()=>{
  const conString=wsClient.getCallContext()?.conString || configs.webServerHost?.[0];
  if (typeof conString!=='string') {
    return null;
  }
  try {
    const url=new URL(conString);
    return `http://${url.hostname}:${configs.l1ExportPort || 7779}`;
  } catch (err) {
    return null;
  }
}

module.exports=async (params,authKey)=>{
  try {
    const user=await common.getUserRedis(authKey);
    if (user===false) {
      return {err:'srv.authRequired'};
    }
    const userInfo=JSON.parse(user.json);
    if (!common.getCheckRight('Admin',userInfo.rights)) {
      return {err:'srv.noRights'};
    }
    if ((typeof params!=='object') || (params===null) || (!Object.hasOwn(scopeNames,params.scope))) {
      return {err:'srv.exportBadParams'};
    }
    //подписи CSV и имени файла на языке пользователя (params.labels), не переданы - русские
    const labels=exportLabels.clean(params.labels),
          job={scope:params.scope,gzip:(params.gzip!==false),labels},
          stamp=fileStamp();
    let namePart=(scopeNames[job.scope]==='')?'':labels[scopeNames[job.scope]];
    if ((job.scope==='user') || (job.scope==='group')) {
      const id=+params.id;
      if ((!Number.isInteger(id)) || (id<=0)) {
        return {err:(job.scope==='user')?'srv.noUserSelected':'srv.noGroupSelected'};
      }
      job.id=id;
      if (job.scope==='user') {
        const rows=await query.find0({sql:`SELECT login FROM rep_users WHERE user_id=$1`,params:[id]});
        if (rows.length===0) {
          return {err:'srv.userNotFound'};
        }
        namePart=`${labels.user} ${rows[0].login}`;
      }
      else {
        const rows=await query.find0({sql:`SELECT name,type FROM chat_groups WHERE id=$1 AND type IN (2,3)`,params:[id]});
        if (rows.length===0) {
          return {err:'srv.groupNotFound'};
        }
        namePart=`${(+rows[0].type===3)?labels.channel:labels.group} ${rows[0].name}`;
      }
    }
    for (const key of ['dateFrom','dateTo']) {
      if ((params[key]!==undefined) && (params[key]!==null) && (params[key]!=='')) {
        if (!isDate(params[key])) {
          return {err:'srv.exportBadDate'};
        }
        job[key]=params[key];
      }
    }
    if ((!!job.dateFrom) && (!!job.dateTo) && (job.dateFrom>job.dateTo)) {
      return {err:'srv.exportDateOrder'};
    }
    const l1Url=getL1Url();
    if (l1Url===null) {
      return {err:'srv.exportNoL1'};
    }
    const period=((!!job.dateFrom)?` ${labels.from} ${job.dateFrom}`:'')+((!!job.dateTo)?` ${labels.to} ${job.dateTo}`:''),
          fileName=`${safeName(labels.file)} ${safeName(namePart)}${period} ${stamp}.csv`,
          fileNameAscii=`messages ${job.scope}${(!!job.id)?' '+job.id:''} ${stamp}.csv`,
          fileKey=randomBytes(24).toString('hex'),
          ticketKey=`exportTicket_${fileKey}`;
    await redis.client.set(ticketKey,JSON.stringify({userId:userInfo.id,fileName,fileNameAscii,gzip:job.gzip}),{EX:ticketTtlS});
    const res=await exportMsgs.start({...job,fileKey,l1Url},(done)=>{
      console.log(`Выгрузка переписки ${fileName} (пользователь ${userInfo.id}): ${(done.ok)?'готово':'прервана - '+done.err}, строк ${done.rows}, байт ${done.bytes}`);
    });
    if (!res.ok) {
      redis.client.del(ticketKey).catch(()=>{});
      if (res.err==='busy') {
        return {err:'srv.exportBusy'};
      }
      console.error('Выгрузка переписки не началась',res.err);
      return {err:msg('srv.exportStartFailed',{err:res.err})};
    }
    //журнал: кто и что выгрузил (переписка - персональные данные)
    query.find0({
      sql:`INSERT INTO chat_logs(user_id, action, params_new, insdate, tab_name, auth_id)
           VALUES ($1,'exportMsgs',$2::jsonb,CURRENT_TIMESTAMP,'chat_msgs',$3)`,
      params:[userInfo.id,JSON.stringify({scope:job.scope,id:job.id,dateFrom:job.dateFrom,dateTo:job.dateTo,fileName}),userInfo.authId]
    }).catch((err)=>console.error('Выгрузка переписки: журнал',err));
    return {fileKey,fileName};
  } catch (err) {
    console.error('err forms.admin.users.exportMsgs',err);
  }
  return {err:'srv.exportError'};
};
