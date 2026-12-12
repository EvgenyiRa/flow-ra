'use strict';
const randomBytes=require('crypto').randomBytes,
      query=require('../db_apis/query.js'),
      redis=require('../services/redis.js'),
      wss=require('../services/webSocketClient.js');

//отзыв активных сессий пользователя (блокировка, удаление, сброс/смена пароля):
//удаляет ключи usr_<key_socket> из Redis, закрывает состояние в rep_users_auth, обновляет hash для push
//и уведомляет backend_l1 о немедленном разрыве открытых сокетов (и звонков)
const revokeUserSessions=async (userId,exceptKeySocket=null)=>{
  if ((!Number.isInteger(+userId)) || (+userId<=0)) {
    return;
  }
  const uid=+userId,
        hasExcept=((typeof exceptKeySocket==='string') && (exceptKeySocket.length>0));
  try {
    const rows=await query.find0({
      params:[uid],
      sql:`SELECT key_socket
             FROM rep_users_auth
            WHERE user_id=$1`
    });
    for (const row of rows) {
      if ((typeof row?.key_socket==='string') && (row.key_socket.length>0) && (row.key_socket!==exceptKeySocket)) {
        await redis.client.del('usr_'+row.key_socket);
      }
    }
    await query.find0((hasExcept)?{
      params:[uid,exceptKeySocket],
      sql:`UPDATE rep_users_auth
              SET state=false,
                  updstate=CURRENT_TIMESTAMP
            WHERE user_id=$1
              AND key_socket!=$2`
    }:{
      params:[uid],
      sql:`UPDATE rep_users_auth
              SET state=false,
                  updstate=CURRENT_TIMESTAMP
            WHERE user_id=$1`
    });
    if (!hasExcept) {
      await query.find0({
        params:[uid,randomBytes(64).toString('hex')],
        sql:`UPDATE rep_users
                SET hash=$2
              WHERE user_id=$1`
      });
    }
    const msg=JSON.stringify({userId:uid,exceptKey:(hasExcept)?exceptKeySocket:null});
    for (const key in wss.wsClient) {
      const sock=wss.wsClient[key];
      if (sock?.readyState===sock?.OPEN) {
        try {
          sock.send(`kickUser,${msg}`,{binary:false});
        } catch (err) {
          console.log('revokeUserSessions kickUser send err',err?.message);
        }
      }
    }
  } catch (err) {
    console.error('revokeUserSessions err',err);
  }
};

//обновление кэша прав (userObj.rights) во всех активных сессиях пользователя в Redis
const syncUserRightsRedis=async (userId)=>{
  if ((!Number.isInteger(+userId)) || (+userId<=0)) {
    return;
  }
  const uid=+userId;
  try {
    const rowsR=await query.find0({
      params:[uid],
      sql:`SELECT ur.right_id "RIGHT_ID",
                  r.name "RIGHT_NAME",
                  r.sysname "RIGHT_SYSNAME"
             FROM rep_users u
             JOIN rep_users_rights ur
               ON ur.user_id=u.user_id
             JOIN rep_rights r
               ON r.rights_id=ur.right_id
            WHERE u.user_id=$1`
    });
    const rights=(rowsR.length>0)?rowsR:false;
    const rowsA=await query.find0({
      params:[uid],
      sql:`SELECT key_socket
             FROM rep_users_auth
            WHERE user_id=$1`
    });
    for (const row of rowsA) {
      if ((typeof row?.key_socket!=='string') || (row.key_socket.length===0)) {
        continue;
      }
      const rKey='usr_'+row.key_socket,
            raw=await redis.client.get(rKey);
      if (typeof raw==='string') {
        try {
          const obj=JSON.parse(raw);
          obj.rights=rights;
          await redis.client.set(rKey,JSON.stringify(obj),{KEEPTTL:true});
        } catch (err) {
          console.log('syncUserRightsRedis parse err',err?.message);
        }
      }
    }
  } catch (err) {
    console.error('syncUserRightsRedis err',err);
  }
};

module.exports={
  revokeUserSessions,
  syncUserRightsRedis
};
