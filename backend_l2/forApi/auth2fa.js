'use strict';
const crypto=require('crypto'),
      query=require('../db_apis/query.js'),
      database=require('../services/database.js'),
      configs=require('../configs/configs.js'),
      redis=require('../services/redis.js'),
      sendAuthCodeEmail=require('./sendAuthCodeEmail.js'),
      {msg}=require('./i18n.js');

//двухфакторная аутентификация при входе по паролю: код уходит на email пользователя
//и хранится только в redis - hash auth2fa_<token> {userId,code,tries,time}, живёт ttl секунд.
//token знает только браузер, прошедший проверку пароля; сессия (usr_<keySocket>) создаётся лишь после верного кода
const ttl=180,
      maxTries=5,
      codeLength=6,
      keyPrefix='auth2fa_';

//поля пользователя для авторизации; $1 - endpoint push-подписки браузера (EXIST_PP)
const userSelectSql=`SELECT r.USER_ID "USER_ID",
                            r.LOGIN "LOGIN",
                            r.PASSWORD "PASSWORD",
                            COALESCE(r.FIO,'null') "FIO",
                            COALESCE(r.EMAIL,'null') "EMAIL",
                            COALESCE(r.PHONE,'null') "PHONE",
                            r.sex "SEX",
                            TO_CHAR(r.birthday,'YYYY-MM-DD') "BIRTHDAY",
                            r.status,
                            COALESCE(last_menu,'') "LAST_MENU",
                            Case when rus.endpoint is not null then true
                              else false
                            end "EXIST_PP",
                            r.hash "USER_HASH"
                       FROM rep_users r
                       Left join rep_users_pwa_subscriptions rus
                         on $1::text is not null
                        and rus.endpoint=$1
                        and rus.user_id=r.user_id`;

//проверка кода одной операцией redis: верный - ключ удаляется (код одноразовый),
//неверный - +1 попытка, попытки исчерпаны - ключ удаляется.
//ответ: {-1} - кода нет (истёк/удалён), {0,userId} - верный, {tries} - неверный
const checkScript=`local code=redis.call('HGET',KEYS[1],'code')
if not code then
  return {-1}
end
if code==ARGV[1] then
  local userId=redis.call('HGET',KEYS[1],'userId')
  redis.call('DEL',KEYS[1])
  return {0,userId}
end
local tries=redis.call('HINCRBY',KEYS[1],'tries',1)
if tries>=tonumber(ARGV[2]) then
  redis.call('DEL',KEYS[1])
end
return {tries}`;

//email для показа пользователю: начало имени и домен (ab***@mail.ru)
const maskEmail=(email)=>{
  const at=email.lastIndexOf('@'),
        name=email.substring(0,at);
  return `${name.substring(0,(name.length>2)?2:1)}***${email.substring(at)}`;
}

//пароль верен: код в redis и на email (lang - язык письма); результат для auth.set (backend_l1 отдаёт его браузеру в authRes)
const create=async (row,lang)=>{
  const result={res:false,twoFactorStep:true},
        email=row['EMAIL'];
  if ((typeof email!=='string') || (email.indexOf('@')<1)) {
    result.message='srv.noEmailForCode';
    return result;
  }
  const token=crypto.randomBytes(16).toString('hex'),
        code=String(crypto.randomInt(0,10**codeLength)).padStart(codeLength,'0'),
        key=keyPrefix+token;
  //сохраняем до отправки: код должен существовать к моменту получения письма
  await redis.client.multi()
    .hSet(key,{userId:String(row['USER_ID']),code,tries:'0',time:String(Date.now())})
    .expire(key,ttl)
    .exec();
  if (!(await sendAuthCodeEmail(email,code,ttl,lang))) {
    await redis.client.del(key);
    result.message='srv.sendCodeFailed';
    return result;
  }
  const emailMask=maskEmail(email);
  result.twoFactor={token,email:emailMask,ttl,codeLength,triesLeft:maxTries};
  result.message=msg('srv.codeSentTo',{email:emailMask});
  return result;
}

//результат: {state:'ok',userId} | {state:'wrong',triesLeft} | {state:'tries'} (попытки исчерпаны) | {state:'expired'}
const check=async (token,code)=>{
  const res=await redis.client.sendCommand(['EVAL',checkScript,'1',keyPrefix+token,code,String(maxTries)]),
        state=+res[0];
  if (state===0) {
    return {state:'ok',userId:+res[1]};
  }
  if (state<0) {
    return {state:'expired'};
  }
  if (state>=maxTries) {
    return {state:'tries'};
  }
  return {state:'wrong',triesLeft:maxTries-state};
}

//код подтверждён: авторизация (запись в rep_users_auth, данные пользователя в redis usr_<keySocket>)
//lang - язык интерфейса (null - не передан); false - пользователь не найден/не активен
const finish=async (userId,ip,visContacts,pwaEndpoint,lang,keySocket)=>{
  const rows=await query.find0({
    params:[pwaEndpoint,userId],
    sql:`${userSelectSql}
          WHERE r.USER_ID=$2
            and r.status=4`
  });
  if (rows.length===0) {
    return false;
  }
  const user=await database.authUser(rows,{ip});
  const resAuthLog=await query.find0({
    params:[ip,visContacts,pwaEndpoint,keySocket,rows[0]['USER_ID'],lang],
    sql:`INSERT INTO rep_users_auth (user_id, insdate, ip, vis_contacts, pwa_endpoint, key_socket, lang)
              VALUES ($5, CURRENT_TIMESTAMP, $1, $2, $3, $4, $6)
            RETURNING id`
  });
  user.authId=resAuthLog[0].id;
  user.keyu=keySocket;
  //язык сессии: письма пользователю из настроек (смена email/пароля)
  user.lang=lang;
  await redis.client.set('usr_'+keySocket,JSON.stringify(user),{EX:configs.redis.ex});
  return user;
}

module.exports={
  ttl,
  maxTries,
  codeLength,
  keyPrefix,
  userSelectSql,
  create,
  check,
  finish
};
