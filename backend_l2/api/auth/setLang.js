'use strict';
const query=require('../../db_apis/query.js'),
      configs=require('../../configs/configs.js'),
      redis=require('../../services/redis.js'),
      common=require('../../services/common.js'),
      {normLang}=require('../../forApi/i18n.js');

//смена языка интерфейса в настройках: язык текущей сессии (rep_users_auth.lang) и данных сессии в redis (язык писем)
module.exports=async (langIn,authKey)=>{
  const lang=normLang(langIn);
  if ((lang===null) || (typeof authKey!=='string')) {
    return {ok:false};
  }
  try {
    const user=await common.getUserRedis(authKey);
    if (user===false) {
      return {ok:false};
    }
    const userObj=JSON.parse(user.json);
    await query.find0({
      params:[userObj.authId,lang],
      sql:`UPDATE rep_users_auth
              SET lang=$2
            WHERE id=$1`
    });
    userObj.lang=lang;
    await redis.client.set('usr_'+authKey,JSON.stringify(userObj),{EX:configs.redis.ex});
    return {ok:true};
  } catch (err) {
    console.log('err auth.setLang',err);
  }
  return {ok:false};
}
