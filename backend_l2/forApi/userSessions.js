'use strict';
const randomBytes=require('crypto').randomBytes,
      query=require('../db_apis/query.js'),
      redis=require('../services/redis.js'),
      wss=require('../services/webSocketClient.js'),
      database=require('../services/database.js'),
      common=require('../services/common.js'),
      configs=require('../configs/configs.js'),
      {cleanUserAgent}=require('./sessionCrypto.js');

// Версия и список прав всегда читаются одним снимком PostgreSQL.
const rightsSql=`u.rights_version,
  (SELECT json_agg(json_build_object('RIGHT_ID',r.rights_id,'RIGHT_NAME',r.name,'RIGHT_SYSNAME',r.sysname))
     FROM rep_users_rights ur JOIN rep_rights r ON r.rights_id=ur.right_id
    WHERE ur.user_id=u.user_id) rights`;
const accessPatch=row=>({hash:row.hash,rightsVersion:+row.rights_version,rights:row.rights || false});

// В индексе остаются и временно отключённые клиенты. При первом обращении после
// обновления сервера отбираем живые ключи пакетами, без GET на каждую строку журнала.
const indexLive=`local live={}
for i=2,#KEYS do
  local key=string.sub(KEYS[i],5)
  if redis.call('EXISTS',KEYS[i])==1 then
    redis.call('SADD',KEYS[1],key)
    table.insert(live,key)
  else
    redis.call('SREM',KEYS[1],key)
  end
end
redis.call('EXPIRE',KEYS[1],ARGV[1])
return live`;
const indexName=uid=>'sessions:'+uid;
const {sessionRedis}=common;
const indexKey=async (uid,key)=>{
  await sessionRedis(client=>client.multi().sAdd(indexName(uid),key).expire(indexName(uid),configs.redis.ex).exec());
};
const liveKeys=async (uid,refresh)=>{
  const index=indexName(uid);
  // Маркер * отличает полный индекс от первых ключей, добавленных при входе.
  const cached=(refresh)?[]:await sessionRedis(client=>client.sMembers(index));
  const ready=cached.includes('*');
  const candidates=(ready)?cached.filter(key=>key!=='*'):(await query.find0({
    params:[+uid],
    sql:'SELECT key_socket FROM rep_users_auth WHERE user_id=$1 AND key_socket IS NOT NULL'
  })).map(row=>row.key_socket);
  const keys=[];
  for (let i=0;i<candidates.length;i+=250) {
    const batch=candidates.slice(i,i+250).map(key=>'usr_'+key);
    keys.push(...await sessionRedis(client=>client.sendCommand(['EVAL',indexLive,String(batch.length+1),index,...batch,String(configs.redis.ex)])));
  }
  if (!ready) {
    await indexKey(uid,'*');
  }
  return keys;
};

const syncUserSessionsRedis=async (uid,patch,extraKey=null)=>{
  const keys=new Set((extraKey)?[extraKey]:[]);
  if (configs.database.dbtype==='pg') {
    // Для прав всегда сверяем полный список, даже при утрате части индекса.
    for (const key of await liveKeys(uid,patch.rightsVersion!==undefined)) {
      keys.add(key);
    }
  }
  const expired=[];
  let failure;
  for (const key of keys) {
    try {
      if (!(await common.patchSession(key,patch))) {
        expired.push(key);
      }
    } catch (err) {
      failure=err;
    }
  }
  if (expired.length) {
    await sessionRedis(client=>client.sRem(indexName(uid),expired));
  }
  if (failure) {
    throw failure;
  }
};

// Подтверждаем вход и восстановление в одном порядке. При сбое Redis не меняем
// присутствие, в том числе когда этот ключ уже используется в соседней вкладке.
// При активации продлеваем срок жизни сессии (30 дней) в Redis и PostgreSQL и проверяем pub_key.
const activateSession=async (key,obj,visContacts,pwaEndpoint,lang,ip=null,userAgent=null)=>{
  if ((typeof obj?.pubKey!=='string') || (obj.pubKey.length===0)) {
    await sessionRedis(client=>client.del('usr_'+key));
    return false;
  }
  const params=[obj.authId,key,obj.id];
  const [row]=await query.find0({
    params:[...params,pwaEndpoint],
    sql:`SELECT u.fio,u.login,u.email,u.phone,u.hash,a.lang,a.pub_key,a.ip AS auth_ip,${rightsSql},
                EXISTS(SELECT 1 FROM rep_users_pwa_subscriptions p
                        WHERE p.user_id=a.user_id AND p.endpoint=$4) AS subscribed
           FROM rep_users_auth a JOIN rep_users u ON u.user_id=a.user_id
          WHERE a.id=$1 AND a.key_socket=$2 AND a.user_id=$3 AND u.status=4
            AND (a.expires_at IS NULL OR a.expires_at>CURRENT_TIMESTAMP)`
  });
  if ((row) && (typeof row.pub_key==='string') && (row.pub_key===obj.pubKey)) {
    const ttl=Math.max(60,+configs.redis.ex || 2592000),
          nextIp=((typeof ip==='string') && (ip.length>0))?ip:(obj.ip || row.auth_ip),
          ua=cleanUserAgent(userAgent);
    const patch={fio:row.fio,login:row.login,email:row.email,phone:row.phone,ip:nextIp,
      lang:lang ?? row.lang,existPP:row.subscribed,...accessPatch(row),pending:undefined};
    await indexKey(obj.id,key);
    if (!(await common.patchSession(key,patch,ttl))) {
      return false;
    }
    // Пока PostgreSQL обновляет присутствие, права могли измениться. Проверяем
    // итоговый объект после UPDATE. Отказ Redis откатывает только этот вход.
    const inactive=new Error('Сессия отозвана');
    try {
      const active=await database.transaction(async conn=>{
        const {rows}=await conn.query(`UPDATE rep_users_auth a
              SET state=true,updstate=CURRENT_TIMESTAMP,last_active=CURRENT_TIMESTAMP,
                  expires_at=CURRENT_TIMESTAMP+($7*INTERVAL '1 second'),
                  ip=COALESCE($8,a.ip),user_agent=COALESCE($9,a.user_agent),
                  is_system=false,vis_contacts=$4,pwa_endpoint=$5,lang=COALESCE($6,a.lang)
             FROM rep_users u
            WHERE a.id=$1 AND a.key_socket=$2 AND a.user_id=$3
              AND u.user_id=a.user_id AND u.status=4
              AND a.pub_key=$10
              AND (a.expires_at IS NULL OR a.expires_at>CURRENT_TIMESTAMP)
        RETURNING a.id`,[...params,visContacts,pwaEndpoint,lang,ttl,nextIp || null,ua,obj.pubKey]);
        if (!rows.length) {
          // Ключ, открытый ключ, срок или статус уже изменился. Удалим устаревшую сессию после транзакции.
          return false;
        }
        const current=await common.getUserRedis(key,true);
        if (!current) {
          throw inactive;
        }
        const user=JSON.parse(current.json);
        if ((user.id!==obj.id) || (user.authId!==obj.authId) || (user.pubKey!==obj.pubKey)) {
          throw inactive;
        }
        return user;
      });
      if (active) {
        return active;
      }
    } catch (err) {
      if (err!==inactive) {
        throw err;
      }
      return false;
    }
  }
  await sessionRedis(client=>client.del('usr_'+key));
  return false;
};

const queueRevocation=async (conn,uid,keys,keepKey=null)=>{
  const {rows}=await conn.query(`INSERT INTO rep_session_sync(user_id,revoked_keys,keep_key)
    VALUES ($1,$2,$3) RETURNING *`,[uid,keys,keepKey]);
  return rows[0];
};

//Эту часть выполняем в транзакции изменения пароля или статуса.
//В журнале остаётся id входа. Сброшенный key_socket повторно активировать нельзя.
const revokeInTransaction=async (conn,userId,exceptKey=null)=>{
  const uid=+userId;
  const hash=randomBytes(64).toString('hex');
  // Восстановление, начатое до смены пароля, не должно вернуть старый hash.
  await conn.query('UPDATE rep_users SET hash=$2,rights_version=rights_version+1 WHERE user_id=$1',[uid,hash]);
  const {rows}=await conn.query(`SELECT id,key_socket,pwa_endpoint
    FROM rep_users_auth WHERE user_id=$1 AND key_socket IS NOT NULL FOR UPDATE`,[uid]);
  const keep=rows.find(row=>row.key_socket===exceptKey);
  // После ожидания блокировок инициатор мог быть отозван другой вкладкой.
  // Откат всей транзакции сохраняет действующие сессии и прежнюю версию прав.
  if ((exceptKey!==null) && (!keep)) {
    throw new Error('Сессия инициатора отозвана');
  }
  await conn.query(`UPDATE rep_users_auth SET state=false,updstate=CURRENT_TIMESTAMP,
      key_socket=NULL,pwa_endpoint=NULL
    WHERE user_id=$1 AND key_socket IS NOT NULL AND key_socket IS DISTINCT FROM $2`,[uid,exceptKey]);
  await conn.query(`DELETE FROM rep_users_pwa_subscriptions
    WHERE user_id=$1 AND endpoint IS DISTINCT FROM $2`,[uid,keep?.pwa_endpoint || null]);
  const job=await queueRevocation(conn,uid,rows.filter(row=>row!==keep).map(row=>row.key_socket),keep?.key_socket);
  if (keep) {
    job.hash=hash;
  }
  return job;
};

// Включаем выход в ту же очередь, что и блокировку и смену пароля.
const logout=async key=>{
  const job=await database.transaction(async conn=>{
    const {rows}=await conn.query('SELECT user_id,pwa_endpoint FROM rep_users_auth WHERE key_socket=$1 FOR UPDATE',[key]);
    if (!rows.length) {
      return (common.isRevoked(key))?null:queueRevocation(conn,0,[key]);
    }
    await conn.query(`UPDATE rep_users_auth SET state=false,updstate=CURRENT_TIMESTAMP,key_socket=NULL,pwa_endpoint=NULL
      WHERE key_socket=$1`,[key]);
    await conn.query('DELETE FROM rep_users_pwa_subscriptions WHERE user_id=$1 AND endpoint=$2',
      [rows[0].user_id,rows[0].pwa_endpoint]);
    return queueRevocation(conn,rows[0].user_id,[key]);
  });
  if (job) {
    await finishRevocation(job);
  }
};

const notifyRevocation=({user_id,revoked_keys,keep_key,hash,deleted})=>{
  let sent=false;
  for (const sock of Object.values(wss.wsClient || {})) {
    if ((sock) && (sock.readyState===sock.OPEN)) {
      try {
        // Повтор после сбоя не должен закрывать новые входы того же пользователя.
        for (let i=0;i<Math.max(1,revoked_keys.length);i+=250) {
          const msg={userId:user_id};
          if (!deleted) {
            msg.keys=revoked_keys.slice(i,i+250);
          }
          if ((i===0) && (keep_key) && (hash)) {
            Object.assign(msg,{exceptKey:keep_key,hash});
          }
          sock.send('kickUser,'+JSON.stringify(msg),{binary:false});
        }
        sent=true;
      } catch (err) {
        console.error('Ошибка закрытия сокетов пользователя',user_id,err.message);
      }
    }
  }
  return sent;
};

// Для старых задач журнал уже мог исчезнуть до установки триггеров.
// Индекс живёт меньше продлеваемых сессий, поэтому проверяем все страницы Redis.
// Ключи сессий уникальны. Повторный DEL после сбоя безопасен.
const clearDeletedUser=async uid=>{
  let cursor='0';
  do {
    const [next,names]=await sessionRedis(client=>client.sendCommand(['SCAN',cursor,'MATCH','usr_*','COUNT','250']));
    cursor=String(next);
    if (!names.length) {
      continue;
    }
    const values=await sessionRedis(client=>client.mGet(names));
    const remove=[];
    for (let i=0;i<values.length;i++) {
      if (values[i]===null) {
        continue;
      }
      let user;
      try {
        user=JSON.parse(values[i]);
      } catch {
        // Невалидный JSON не даёт доступа. Чужие ключи не удаляем.
        continue;
      }
      if (+user?.id===+uid) {
        remove.push(names[i],'usrk_'+names[i].slice(4));
      }
    }
    if (remove.length) {
      await sessionRedis(client=>client.del(remove));
    }
  } while (cursor!=='0');
  await sessionRedis(client=>client.del(indexName(uid)));
};

const pending=new Map();
const markDeleted=job=>{
  job.deleted=true;
  common.holdDeletedUser(job);
  if (!job.notified) {
    job.notified=notifyRevocation(job);
  }
};
const processJob=async job=>{
  const {user_id:uid,revoked_keys:keys,keep_key:keep}=job;
  if (job.rights_version!==null) {
    const [row]=await query.find0({params:[uid],sql:`SELECT u.hash,${rightsSql} FROM rep_users u WHERE u.user_id=$1`});
    if (row) {
      await syncUserSessionsRedis(uid,accessPatch(row));
    }
    else {
      markDeleted(job);
      await clearDeletedUser(uid);
    }
  }
  else {
    for (let i=0;i<keys.length;i+=250) {
      const batch=keys.slice(i,i+250);
      await sessionRedis(client=>client.del(batch.flatMap(key=>['usr_'+key,'usrk_'+key])));
      if (+uid>0) {
        await sessionRedis(client=>client.sRem(indexName(uid),batch));
      }
    }
    if (keep) {
      const [row]=await query.find0({params:[uid,keep],sql:`SELECT u.hash,${rightsSql} FROM rep_users u
        JOIN rep_users_auth a ON a.user_id=u.user_id WHERE u.user_id=$1 AND a.key_socket=$2`});
      if (row) {
        await common.patchSession(keep,accessPatch(row));
      }
    }
  }
  // При старте L2 запреты загружаются раньше подключения к L1.
  // До отправки адресного уведомления оставляем задание для следующей попытки.
  if (((job.rights_version===null) || (job.deleted)) && (!job.notified)) {
    return;
  }
  await query.find0({params:[job.id],sql:'DELETE FROM rep_session_sync WHERE id=$1'});
  common.releaseSessions(job);
  pending.delete(job.id);
};

const runJob=job=>{
  if (((job.rights_version===null) || (job.deleted)) && (!job.notified)) {
    job.notified=notifyRevocation(job);
  }
  if ((!job.running) && (redis.client.isReady!==false)) {
    job.running=processJob(job).catch(err=>{
      console.error('Ошибка синхронизации сессий',job.id,err.message);
    }).finally(()=>{job.running=null;});
  }
  return job.running;
};

// Изменение справочника может затронуть тысячи пользователей. Не занимаем
// весь пул запросами синхронизации и не ставим отзыв ключей в очередь за ними.
const runJobs=async jobs=>{
  const rights=[];
  const revocations=[];
  for (const job of jobs) {
    if (job.rights_version===null) {
      revocations.push(runJob(job));
    }
    else if (!job.running) {
      rights.push(job);
    }
  }
  for (let i=0;i<rights.length;i+=5) {
    await Promise.all(rights.slice(i,i+5).filter(job=>pending.has(job.id)).map(runJob));
  }
  await Promise.all(revocations);
};

const remember=job=>{
  const current=pending.get(job.id);
  if (current) {
    return current;
  }
  common.holdSessions(job);
  if (job.deleted) {
    markDeleted(job);
  }
  pending.set(job.id,job);
  return job;
};

// Не задерживаем закрытие сокетов или ответ после COMMIT при недоступном Redis.
// Повторяем только незавершённые операции, без параллельных копий одной задачи.
const finishJobs=async jobs=>{
  const registered=jobs.map(remember);
  let timer;
  try {
    await Promise.race([
      runJobs(registered),
      new Promise(resolve=>{timer=setTimeout(resolve,2000);})
    ]);
  } finally {
    clearTimeout(timer);
  }
};
const finishRevocation=job=>finishJobs([job]);

// Физическое удаление через SQL создаёт задания без вызова finishJobs в L2.
const loadJobs=async ()=>{
  const jobs=await query.find0({
    sql:`SELECT s.*,CASE WHEN s.keep_key IS NOT NULL THEN u.hash END AS hash,
                (u.user_id IS NULL AND s.rights_version IS NOT NULL) AS deleted
           FROM rep_session_sync s LEFT JOIN rep_users u ON u.user_id=s.user_id
          WHERE s.id<>ALL($1::bigint[]) ORDER BY s.id`,
    params:[[...pending.keys()]]
  });
  jobs.forEach(remember);
};
const startSessionSync=async ()=>{
  await loadJobs();
  const retry=()=>runJobs(pending.values());
  retry();
  let loading=false;
  setInterval(async ()=>{
    if (loading) {
      return;
    }
    loading=true;
    try {
      await loadJobs();
    } catch (err) {
      console.error('Ошибка чтения очереди сессий',err.message);
    } finally {
      loading=false;
    }
    retry();
  },15000).unref();
  return retry;
};

// Запись в очередь и новая версия фиксируются вместе с изменением прав.
// Блокировка справочника сериализует выдачу с переименованием и удалением права.
const changeRights=async (rightId,uid,work)=>{
  const jobs=await database.transaction(async conn=>{
    const right=await conn.query('SELECT rights_id FROM rep_rights WHERE rights_id=$1 FOR UPDATE',[rightId]);
    if (!right.rows.length) {
      throw new Error('Право не найдено');
    }
    const ids=(uid===null)?(await conn.query(
      'SELECT user_id FROM rep_users_rights WHERE right_id=$1 ORDER BY user_id',[rightId]
    )).rows.map(row=>row.user_id):[uid];
    const users=await conn.query('SELECT user_id FROM rep_users WHERE user_id=ANY($1::numeric[]) ORDER BY user_id FOR UPDATE',[ids]);
    if ((uid!==null) && (!users.rows.length)) {
      throw new Error('Пользователь не найден');
    }
    await work(conn);
    const {rows}=await conn.query(`WITH changed AS (
      UPDATE rep_users SET rights_version=rights_version+1
       WHERE user_id=ANY($1::numeric[]) RETURNING user_id,rights_version
    )
    INSERT INTO rep_session_sync(user_id,rights_version)
      SELECT user_id,rights_version FROM changed RETURNING *`,[ids]);
    return rows;
  });
  await finishJobs(jobs);
};

// Отзыв одной конкретной сессии пользователя (по id записи rep_users_auth).
const revokeSessionById=async (userId,sessionId,actorIp=null)=>{
  const uid=+userId,
        sid=+sessionId;
  const job=await database.transaction(async conn=>{
    const {rows}=await conn.query(
      `SELECT id,key_socket,pwa_endpoint
         FROM rep_users_auth
        WHERE id=$1 AND user_id=$2 AND key_socket IS NOT NULL
          FOR UPDATE`,
      [sid,uid]
    );
    if (!rows.length) {
      return null;
    }
    const row=rows[0];
    await conn.query(
      `UPDATE rep_users_auth
          SET state=false,updstate=CURRENT_TIMESTAMP,key_socket=NULL,pwa_endpoint=NULL
        WHERE id=$1`,
      [sid]
    );
    if (row.pwa_endpoint) {
      await conn.query(
        `DELETE FROM rep_users_pwa_subscriptions
          WHERE user_id=$1 AND endpoint=$2
            AND NOT EXISTS (
              SELECT 1 FROM rep_users_auth
               WHERE user_id=$1 AND key_socket IS NOT NULL AND pwa_endpoint=$2
            )`,
        [uid,row.pwa_endpoint]
      );
    }
    await conn.query(
      `INSERT INTO rep_users_logs(user_id,action,params_new,ip,user_id_changer,insdate,tab_name)
            VALUES ($1,'revokeSession',jsonb_build_object('sessionId',$2::numeric),$3,$1,CURRENT_TIMESTAMP,'rep_users_auth')`,
      [uid,sid,actorIp]
    );
    return queueRevocation(conn,uid,[row.key_socket]);
  });
  if (!job) {
    return {ok:false,err:'srv.sessionNotFound'};
  }
  await finishRevocation(job);
  return {ok:true};
};

// Отзыв всех сессий пользователя, кроме текущей (keepKey).
const revokeOtherSessions=async (userId,keepKey,actorIp=null)=>{
  const uid=+userId;
  const job=await database.transaction(async conn=>{
    const {rows}=await conn.query(
      `SELECT id FROM rep_users_auth
        WHERE user_id=$1 AND key_socket IS NOT NULL AND key_socket IS DISTINCT FROM $2
        LIMIT 1`,
      [uid,keepKey]
    );
    if (!rows.length) {
      return null;
    }
    const revoked=await revokeInTransaction(conn,uid,keepKey);
    await conn.query(
      `INSERT INTO rep_users_logs(user_id,action,params_new,ip,user_id_changer,insdate,tab_name)
            VALUES ($1,'revokeOtherSessions',jsonb_build_object('count',$2::int),$3,$1,CURRENT_TIMESTAMP,'rep_users_auth')`,
      [uid,revoked.revoked_keys.length,actorIp]
    );
    return revoked;
  });
  if (!job) {
    return {ok:true,count:0};
  }
  await finishRevocation(job);
  return {ok:true,count:job.revoked_keys.length};
};

module.exports={activateSession,revokeInTransaction,finishRevocation,logout,
  revokeSessionById,revokeOtherSessions,
  syncUserSessionsRedis,changeRights,startSessionSync};
