'use strict';
const common=require('../../services/common.js'),
      {revokeOtherSessions}=require('../../forApi/userSessions.js');

//Отзыв всех остальных сессий текущего пользователя (текущая остаётся активной).
module.exports=async (authKey)=>{
  const result={ok:false,err:'srv.sessionRevokeError'};
  if ((typeof authKey==='string') && (authKey.length>0)) {
    try {
      const user=await common.getUserRedis(authKey);
      if (user!==false) {
        const userObj=JSON.parse(user.json);
        return await revokeOtherSessions(userObj.id,authKey,userObj.ip || null);
      }
    } catch (err) {
      console.error('Ошибка отзыва остальных сессий auth.revokeOtherSessions',err.message);
    }
  }
  return result;
};
