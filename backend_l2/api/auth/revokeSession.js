'use strict';
const common=require('../../services/common.js'),
      {revokeSessionById}=require('../../forApi/userSessions.js');

//Отзыв выбранной сессии текущего пользователя по её id (rep_users_auth.id).
module.exports=async (sessionId,authKey)=>{
  const result={ok:false,err:'srv.sessionRevokeError'};
  const sid=+sessionId;
  if ((Number.isInteger(sid)) && (sid>0) && (typeof authKey==='string') && (authKey.length>0)) {
    try {
      const user=await common.getUserRedis(authKey);
      if (user!==false) {
        const userObj=JSON.parse(user.json);
        const res=await revokeSessionById(userObj.id,sid,userObj.ip || null);
        if (res.ok) {
          return {ok:true,revokedCurrent:(sid===+userObj.authId)};
        }
        result.err=res.err || result.err;
      }
    } catch (err) {
      console.error('Ошибка отзыва сессии auth.revokeSession',err.message);
    }
  }
  return result;
};
