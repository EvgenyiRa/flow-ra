'use strict';
const randomBytes=require('crypto').randomBytes,
      query=require('../db_apis/query.js'),
      redis=require('../services/redis.js'),
      wss=require('../services/webSocketClient.js');

const database=require('../services/database.js'),
      common=require('../services/common.js');

//Эту часть выполняем в транзакции изменения пароля или статуса.
//В журнале остаётся id входа. Сброшенный key_socket повторно активировать нельзя.
const revokeInTransaction=async (conn,userId,exceptKey=null)=>{
  const uid=+userId;
  const hash=randomBytes(64).toString('hex');
  await conn.query('UPDATE rep_users SET hash=$2 WHERE user_id=$1',[uid,hash]);
  const {rows}=await conn.query(`SELECT id,key_socket,pwa_endpoint
    FROM rep_users_auth WHERE user_id=$1 AND key_socket IS NOT NULL FOR UPDATE`,[uid]);
  const keep=rows.find(row=>row.key_socket===exceptKey);
  await conn.query(`UPDATE rep_users_auth SET state=false,updstate=CURRENT_TIMESTAMP,
      key_socket=NULL,pwa_endpoint=NULL
    WHERE user_id=$1 AND key_socket IS NOT NULL AND key_socket IS DISTINCT FROM $2`,[uid,exceptKey]);
  await conn.query(`DELETE FROM rep_users_pwa_subscriptions
    WHERE user_id=$1 AND endpoint IS DISTINCT FROM $2`,[uid,keep?.pwa_endpoint || null]);
  return {uid,exceptKey,hash:(keep)?hash:undefined,keys:rows.filter(row=>row!==keep).map(row=>row.key_socket)};
};

//После COMMIT закрываем сокеты независимо от доступности Redis.
//Даже при потере уведомления повторная проверка по БД запретит доступ.
const finishRevocation=async ({uid,exceptKey,keys,hash})=>{
  const msg=JSON.stringify({userId:uid,exceptKey,hash});
  for (const sock of Object.values(wss.wsClient || {})) {
    if ((sock) && (sock.readyState===sock.OPEN)) {
      try {
        sock.send('kickUser,'+msg,{binary:false});
      } catch (err) {
        console.error('Ошибка закрытия сокетов пользователя',uid,err.message);
      }
    }
  }
  for (let i=0;i<keys.length;i+=250) {
    const batch=keys.slice(i,i+250).map(k=>'usr_'+k);
    const clear=async (retry)=>{
      try {
        await redis.client.del(batch);
      } catch (err) {
        console.error('Ошибка удаления сессий',uid,err.message);
        if (retry<3) {
          setTimeout(()=>clear(retry+1),1000*2**retry).unref();
        }
      }
    };
    await clear(0);
  }
};

const revokeUserSessions=async (userId,exceptKey=null)=>{
  const revoked=await database.transaction(conn=>revokeInTransaction(conn,userId,exceptKey));
  await finishRevocation(revoked);
};

const syncUserRightsRedis=async (uid)=>{
  const rows=await query.find0({
    params:[uid],
    sql:'SELECT key_socket FROM rep_users_auth WHERE user_id=$1 AND key_socket IS NOT NULL'
  });
  for (const {key_socket:key} of rows) {
    const user=await common.getUserRedis(key,true);
    if (user) {
      await common.patchSession(key,{rights:JSON.parse(user.json).rights});
    }
  }
};

module.exports={revokeInTransaction,finishRevocation,revokeUserSessions,syncUserRightsRedis};
