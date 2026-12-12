'use strict';
const randomBytes=require('crypto').randomBytes,
      query=require('../db_apis/query.js'),
      redis=require('../services/redis.js'),
      wss=require('../services/webSocketClient.js');

const database=require('../services/database.js'),
      common=require('../services/common.js'),
      configs=require('../configs/configs.js');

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

//После COMMIT удаляем отозванные сессии из Redis (с повтором при временном сбое),
//обновляем hash сохраняемой сессии и принудительно закрываем сокеты на L1.
const finishRevocation=async ({uid,exceptKey,keys,hash})=>{
  if ((exceptKey) && (hash)) {
    await common.patchSession(exceptKey,{hash}).catch(err=>{
      console.error('Ошибка обновления hash сессии',uid,err.message);
    });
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
};

const revokeUserSessions=async (userId,exceptKey=null)=>{
  const revoked=await database.transaction(conn=>revokeInTransaction(conn,userId,exceptKey));
  await finishRevocation(revoked);
};

//Точечное обновление полей во всех активных сессиях пользователя в Redis (common.getUserRedis читает только Redis).
const syncUserSessionsRedis=async (uid,patch,extraKey=null)=>{
  const keys=new Set((extraKey)?[extraKey]:[]);
  if (configs.database.dbtype==='pg') {
    const rows=await query.find0({
      params:[+uid],
      sql:'SELECT key_socket FROM rep_users_auth WHERE user_id=$1 AND key_socket IS NOT NULL'
    });
    for (const {key_socket:key} of rows) {
      if (key) {
        keys.add(key);
      }
    }
  }
  for (const key of keys) {
    await common.patchSession(key,patch);
  }
};

const syncUserRightsRedis=async (uid)=>{
  if (configs.database.dbtype!=='pg') {
    return;
  }
  const rightsRows=await query.find0({
    params:[+uid],
    sql:`SELECT ur.right_id "RIGHT_ID",r.name "RIGHT_NAME",r.sysname "RIGHT_SYSNAME"
           FROM rep_users_rights ur
           JOIN rep_rights r ON r.rights_id=ur.right_id
          WHERE ur.user_id=$1`
  });
  await syncUserSessionsRedis(uid,{rights:(rightsRows.length>0)?rightsRows:false});
};

const syncRightUsersRedis=async (rightId,userIdsIn=null)=>{
  if (configs.database.dbtype!=='pg') {
    return;
  }
  const userIds=(Array.isArray(userIdsIn))?userIdsIn:(await query.find0({
    params:[+rightId],
    sql:'SELECT DISTINCT user_id FROM rep_users_rights WHERE right_id=$1'
  })).map(r=>r.user_id);
  for (const uid of userIds) {
    await syncUserRightsRedis(uid);
  }
};

module.exports={
  revokeInTransaction,
  finishRevocation,
  revokeUserSessions,
  syncUserSessionsRedis,
  syncUserRightsRedis,
  syncRightUsersRedis
};
