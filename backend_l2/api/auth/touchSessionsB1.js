'use strict';
const {sessionRedis}=require('../../services/common.js'),
      query=require('../../db_apis/query.js'),
      configs=require('../../configs/configs.js');

//Продление срока действия активных сессий в PostgreSQL (вызывается периодически из backend_l1 вместе с EXPIRE в Redis).
module.exports=async (authIds,b1Key)=>{
  if ((!Array.isArray(authIds)) || (authIds.length===0) || (typeof b1Key!=='string') || (b1Key.length===0)) {
    return false;
  }
  const ids=[];
  for (const raw of authIds) {
    const id=+raw;
    if ((Number.isInteger(id)) && (id>0)) {
      ids.push(id);
      if (ids.length>=5000) {
        break;
      }
    }
  }
  if (ids.length===0) {
    return false;
  }
  try {
    if ((await sessionRedis(client=>client.get('b1Key')))!==b1Key) {
      return false;
    }
    const ttl=Math.max(60,+configs.redis.ex || 2592000);
    await query.find0({
      params:[ids,ttl],
      sql:`UPDATE rep_users_auth
              SET last_active=CURRENT_TIMESTAMP,
                  expires_at=CURRENT_TIMESTAMP+($2*INTERVAL '1 second')
            WHERE id=ANY($1::numeric[])
              AND key_socket IS NOT NULL AND expires_at>CURRENT_TIMESTAMP`
    });
    return true;
  } catch (err) {
    console.error('Ошибка продления сессий auth.touchSessionsB1',err.message);
    return false;
  }
};
