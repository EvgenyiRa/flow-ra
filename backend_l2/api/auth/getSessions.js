'use strict';
const query=require('../../db_apis/query.js'),
      common=require('../../services/common.js'),
      {sessionRedis}=common;

//Список активных сессий текущего пользователя (для просмотра и отзыва в настройках).
//Ключи сессий (key_socket) и pub_key наружу не отдаются.
module.exports=async (authKey)=>{
  const result={ok:false,sessions:[]};
  if ((typeof authKey==='string') && (authKey.length>0)) {
    try {
      const user=await common.getUserRedis(authKey);
      if (user!==false) {
        const userObj=JSON.parse(user.json);
        const rows=await query.find0({
          params:[userObj.id,userObj.authId],
          sql:`SELECT id,
                      insdate,
                      ip,
                      state,
                      COALESCE(last_active,updstate,insdate) AS last_active,
                      expires_at,
                      user_agent,
                      key_socket
                 FROM rep_users_auth
                WHERE user_id=$1
                  AND key_socket IS NOT NULL
                  AND pub_key IS NOT NULL AND expires_at>CURRENT_TIMESTAMP
                ORDER BY (id=$2) DESC, COALESCE(last_active,updstate,insdate) DESC, id DESC`
        });
        const sessions=[];
        for (let offset=0;offset<rows.length;offset+=100) {
          const batch=rows.slice(offset,offset+100);
          const redisKeys=batch.map((r)=>'usr_'+r.key_socket);
          const rawVals=await sessionRedis(client=>client.mGet(redisKeys));
          for (let i=0;i<batch.length;i++) {
            const row=batch[i],
                  session=(rawVals[i])?JSON.parse(rawVals[i]):null;
            if ((!session) || (session.pending) || (+session.id!==+userObj.id)
                || (+session.authId!==+row.id) || (common.isRevoked(row.key_socket))) {
              continue;
            }
            sessions.push({
              id:+row.id,
              current:(+row.id===+userObj.authId),
              ip:row.ip || '',
              online:(row.state===true),
              userAgent:row.user_agent || '',
              createdAt:row.insdate,
              lastActive:row.last_active,
              expiresAt:row.expires_at
            });
          }
        }
        result.ok=true;
        result.sessions=sessions;
      }
    } catch (err) {
      console.error('Ошибка чтения списка сессий auth.getSessions',err.message);
    }
  }
  return result;
};
