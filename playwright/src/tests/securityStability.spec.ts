import {test,expect,BrowserContext,Page} from '@playwright/test';
import {
  generateValidPassword,
  getActivationCode,
  getUserByLogin,
  loadGen,
  registerAndLogin,
  logIn,
  logOut,
  navigateToMenuItem,
  getChatGroupByName,
  getGroupMember,
  getGroupAdmin,
  getChatMsgById,
  cleanupUser,
  ensureAllConnections
} from './utils/helpers';
import {isLdapMode} from './utils/ldap';
import {
  TestEnv,
  makeTestUsers,
  setupTestEnv,
  teardownTestEnv,
  registerTestUsers,
  openAppLoggedIn,
  openAppFreshLogin,
  createUserContext
} from './utils/testEnv';
import {
  goToContacts,
  handleAdminInvitation,
  openChannelAsReader,
  openChatWithContact,
  openChatWithGroup,
  openChatInfoFromHeader,
  openUserInfoFromChatMsg,
  sendMessage,
  waitForIncomingMessage,
  expectMessageDeleted,
  closeModals,
  createGroup,
  addUserToGroup,
  handleGroupInvitation,
  joinGroupBySearch
} from './utils/contacts';
import * as crypto from 'crypto';
import {runIsolated} from './utils/isolatedModule';
import query from '../db_apis/query';
import redis from '../services/redis';
import configs from '../configs/configs';
import common from '../services/common';
import database from '../services/database';

// Внутренний API хранилища проверяет файл независимо от метаданных и прав выдачи в L1.
async function stored(path:string):Promise<boolean> {
  const res=await fetch(configs.filesServer+'/files/state',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path}),
    signal:AbortSignal.timeout(10_000)
  });
  expect(res.status).toBe(200);
  const state=await res.json();
  expect(typeof state.result?.exists).toBe('boolean');
  return state.result.exists;
}

// Запоминаем только пути, выданные хранилищем для загрузок конкретного теста.
const uploadedPaths=new Set<string>();

async function attachmentPath(ticket:string,groupId:number):Promise<string> {
  const rows=await query.find0({
    sql:'SELECT files FROM chat_pending_uploads WHERE ticket=$1 AND group_id=$2 AND user_id=$3',
    params:[ticket,groupId,IDS[1]]
  });
  expect(rows).toHaveLength(1);
  const file=rows[0].files[0];
  expect(file).toMatchObject({t:'o',k:expect.stringMatching(/^[0-9a-f]{32}$/)});
  const path=`${String(groupId).slice(0,2)}/${groupId}/o/${file.k}`;
  uploadedPaths.add(path);
  return path;
}

// Сквозные E2E и API/БД автотесты исправлений безопасности и стабильности:
// - миграции 09–13 (уникальность активных логинов/email без учёта регистра, триггеры отзыва сессий, пул PG);
// - межчатовая изоляция удаления/редактирования/реакций, валидация геометок и работа участника со статусом 6;
// - телефон в ContactsView, скрытие email/телефона подписчиков каналов и живая смена роли chatBroadcastGroupRole;
// - приватные группы: запрет самодобавления без sysname, запрет wildcard-поиска и 10-мин превью только главного фото;
// - загрузка вложений /files/set, фильтрация опасных типов, билеты chat_pending_uploads, очистка сирот и пустая подпись;
// - глубокая история getMsgs с targetId (<=60 по возрастанию, next=1), разрыв gapBefore в UI и markChatRead;
// - сессии, cookie fkey, выход одного устройства, живая синхронизация прав (rights_version), смена пароля и коды email;
// - защита Web Push от SSRF на живом API и экранирование HTML/XSS в TableOLAP.
// ═══════════════════════════════════════════════════════════════════════════

const ADMIN_RIGHT_ID=1004;
const TIMESTAMP=Date.now();
const USERS=makeTestUsers(
  'sec',
  ['Безопасность Первый','Безопасность Второй','Безопасность Третий'],
  TIMESTAMP
);
const IDS:{1?:number;2?:number;3?:number}={};

// Минимальный валидный 1x1 PNG для загрузки фотографий групп
const VALID_PNG_BYTES=Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  'base64'
));

const loadWs=`
    const code=await (await fetch('/src/system.js',{cache:'no-store'})).text();
    const m=code.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
    const ws=await import((m)?m[1]:'/src/ws.js');
`;

// Вызов произвольного метода ws.api.<путь> в контексте открытой вкладки (тот же экземпляр ws.js, что у SPA)
async function callPageApi(page:Page,methodPath:string,args:any[]=[]):Promise<any> {
  return await page.evaluate(`(async ()=>{
    ${loadWs}
    const parts=${JSON.stringify(methodPath.split('.'))};
    let cur=ws.api;
    for (const p of parts) {
      cur=cur?.[p];
    }
    if (typeof cur!=='function') {
      throw new Error('Метод api.'+${JSON.stringify(methodPath)}+' недоступен');
    }
    return await cur(...${JSON.stringify(args)});
  })()`);
}

// Проверка наличия метода в ws.api (для контроля фильтрации browserDeniedMethods / *B1)
async function hasPageApiMethod(page:Page,methodPath:string):Promise<boolean> {
  return await page.evaluate(`(async ()=>{
    ${loadWs}
    const parts=${JSON.stringify(methodPath.split('.'))};
    let cur=ws.api;
    for (const p of parts) {
      cur=cur?.[p];
    }
    return (typeof cur==='function');
  })()`);
}

// Вызов ws.api.webRtc({type, params}) в контексте страницы
async function callPageWebRtc(page:Page,payload:Record<string,any>):Promise<any> {
  return callPageApi(page,'webRtc',[payload]);
}

// Задерживаем ровно один уже полученный ответ нужного чата. Сервер и события WebSocket
// продолжают работать. Возвращаем исходный метод даже при ошибке в проверке.
async function duringChatReply(
  page:Page,method:'getMsgs'|'getFirstNoReadMsg'|'delMsgsStateUser',groupId:number,
  start:()=>Promise<void>,during:(reply?:unknown)=>Promise<void>
):Promise<void> {
  await page.evaluate(`(async ()=>{
    ${loadWs}
    const chat=ws.api.chat;
    const method=${JSON.stringify(method)};
    const original=chat[method];
    const gate=window.__pwChatReply={ready:false};
    const hold=new Promise(resolve=>{gate.release=resolve;});
    gate.restore=()=>{
      if (chat[method]===intercept) chat[method]=original;
      gate.release();
    };
    const intercept=async (...args)=>{
      const id=(method==='getMsgs')?args[0].groupId:args[0];
      if (id!==${groupId}) return original(...args);
      // Авточтение передаёт конкретные id, кнопка «Пометить все прочитанными» — пустой массив.
      if ((method==='delMsgsStateUser') && ((!Array.isArray(args[1])) || (args[1].length!==0))) {
        return original(...args);
      }
      chat[method]=original;
      const result=await original(...args);
      if (method==='delMsgsStateUser') gate.reply=result;
      gate.ready=true;
      await hold;
      return result;
    };
    chat[method]=intercept;
  })()`);
  try {
    await start();
    await page.waitForFunction('window.__pwChatReply?.ready',null,{timeout:15_000});
    await during((method==='delMsgsStateUser')?await page.evaluate('window.__pwChatReply.reply'):undefined);
  } finally {
    await page.evaluate('window.__pwChatReply?.restore(); delete window.__pwChatReply;');
  }
}

// HTTP multipart загрузка файла в /files/set от имени текущей сессии страницы
async function uploadAttachmentHttp(
  page:Page,
  opts:{groupId:number;type:'o'|'a'|'v';fileName:string;bytes:number[];mime?:string}
):Promise<{status:number;body:string}> {
  return await page.evaluate(async (p)=>{
    const token=localStorage.getItem('keyAuth') || '';
    const fd=new FormData();
    const blob=new Blob([new Uint8Array(p.bytes)],{type:p.mime || 'application/octet-stream'});
    fd.append(encodeURIComponent(p.fileName),blob,p.fileName);
    const resp=await fetch('/files/set',{
      method:'POST',
      headers:{
        token,
        type:p.type,
        groupid:String(p.groupId)
      },
      body:fd
    });
    return {status:resp.status,body:await resp.text()};
  },opts);
}

// HTTP multipart загрузка пары фотографий группы (origin + mini) в /files/setphotogroup
async function uploadGroupPhotoHttp(
  page:Page,
  groupId:number,
  pngBytes:number[]
):Promise<{status:number;photoId:number}> {
  const photo=await page.evaluate(async (p)=>{
    const token=localStorage.getItem('keyAuth') || '';
    const fd=new FormData();
    const blob=new Blob([new Uint8Array(p.pngBytes)],{type:'image/png'});
    fd.append('origin',blob,'origin.png');
    fd.append('mini',blob,'mini.png');
    const resp=await fetch('/files/setphotogroup',{
      method:'POST',
      headers:{
        token,
        groupid:String(p.groupId)
      },
      body:fd
    });
    const txt=await resp.text();
    return {status:resp.status,photoId:Number(txt)};
  },{groupId,pngBytes});
  if (photo.status===200) {
    expect(photo.photoId).toBeGreaterThan(0);
    uploadedPaths.add(`groupphoto/${groupId}/${photo.photoId}`);
    uploadedPaths.add(`groupphoto/${groupId}/mini/${photo.photoId}`);
  }
  return photo;
}

// Подготавливаем пользователей один раз на воркер. Каждый сценарий можно выбрать по имени,
// после сбоя следующий воркер создаёт собственный набор данных.
test.describe('Безопасность, сессии, приватность и целостность данных',()=>{
  let env:TestEnv;
  let page1:Page;
  let page2:Page;
  let page3:Page;
  let chat12Id:number;
  let chat13Id:number;

  const seedContact=async (peer:2|3)=>{
    const ids=[IDS[1]!,IDS[peer]!];
    const rows=await query.find0({
      sql:`WITH channel AS (
        INSERT INTO chat_groups(name,insdate,type,status,creator_id)
        VALUES ($1,now(),1,1,$2) RETURNING id
      )
      INSERT INTO chat_groups_members(user_id,chat_groups_id)
      SELECT u,id FROM channel CROSS JOIN unnest($3::numeric[]) u RETURNING chat_groups_id`,
      params:[Math.max(...ids)+'_'+Math.min(...ids),ids[0],ids]
    });
    expect(rows).toHaveLength(2);
    return Number(rows[0].chat_groups_id);
  };

  const openUsers=async (...nums:(1|2|3)[])=>{
    for (const n of nums) {
      await openAppLoggedIn(env.pages[n-1],USERS[n]);
      await closeModals(env.pages[n-1]);
    }
  };

  // Временное право выдаём перед новым входом, а отзываем через L2, чтобы обновились и живые сессии.
  const openAdmin=async ()=>{
    const added=await query.find0({
      sql:'INSERT INTO rep_users_rights(user_id,right_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING user_id',
      params:[IDS[1],ADMIN_RIGHT_ID]
    });
    try {
      await openAppFreshLogin(page1,USERS[1]);
      return added.length>0;
    } catch (err) {
      // Без входа API отзыва недоступен. Удаляем только своё назначение, воркер завершит сессии в afterAll.
      if (added.length) {
        await query.find0({
          sql:'DELETE FROM rep_users_rights WHERE user_id=$1 AND right_id=$2',params:[IDS[1],ADMIN_RIGHT_ID]
        });
      }
      throw err;
    }
  };
  const revokeAdmin=async ()=>{
    expect(await callPageApi(page1,'forms.admin.users.setRightChange',[false,IDS[1],ADMIN_RIGHT_ID])).toEqual({res:'ok'});
    expect(await callPageApi(page1,'forms.admin.users.getCountLogin',['add',USERS[1].login,0])).toEqual([]);
  };

  // Выполняем все этапы очистки даже при ошибке одного из них. Ошибки остаются в отчёте теста.
  const cleanup=async (...steps:(()=>Promise<unknown>)[])=>{
    const errors:unknown[]=[];
    for (const step of steps) {
      try {
        await step();
      } catch (err) {
        errors.push(err);
      }
    }
    expect.soft(errors,'Ошибки очистки данных сценария').toEqual([]);
  };

  test.beforeAll(async ()=>{
    env=await setupTestEnv({usersCount:3});
    [page1,page2,page3]=env.pages;
    await registerTestUsers(env.pages,USERS,IDS);
    chat12Id=await seedContact(2);
    chat13Id=await seedContact(3);
  });

  test.afterEach(async ()=>{
    if (uploadedPaths.size) {
      // Проверки удаления выполняются в самом сценарии до этой страховочной очистки.
      const path=Array.from(uploadedPaths);
      uploadedPaths.clear();
      const res=await fetch(configs.filesServer+'/files/del',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path}),
        signal:AbortSignal.timeout(15_000)
      });
      expect(res.status).toBe(200);
      const data=await res.json();
      expect((data.result==='ok') || (data.code===-7)).toBe(true);
      for (const file of path) {
        expect(await stored(file),`Файл остался после очистки: ${file}`).toBe(false);
      }
    }
  });

  test.afterAll(async ()=>{
    await teardownTestEnv(env,[USERS[1],USERS[2],USERS[3]]);
  });

  test('Redis: реальный CAS сохраняет TTL и права, не восстанавливает удалённый ключ',async ()=>{
    const key='pw_cas_'+TIMESTAMP;
    const name='usr_'+key;
    const user={id:IDS[1],hash:'new',rights:false,rightsVersion:2};
    // Отдельный тестовый ключ без входа в rep_users_auth. Выполняем настоящий Lua в Redis.
    expect(await redis.client.set(name,JSON.stringify(user),{NX:true,EX:60})).toBe('OK');
    try {
      const before=await redis.client.pTTL(name);
      expect(before).toBeGreaterThan(0);
      const results=await Promise.all([
        common.patchSession(key,{lang:'en',hash:'old',rightsVersion:1,rights:[{RIGHT_SYSNAME:'Admin'}]}),
        common.patchSession(key,{fio:'Проверка Синхронизации'})
      ]);
      expect(results).toEqual([true,true]);
      expect(JSON.parse((await common.getUserRedis(key,true)).json)).toEqual({
        ...user,lang:'en',fio:'Проверка Синхронизации'
      });
      const after=await redis.client.pTTL(name);
      expect(after).toBeGreaterThan(0);
      expect(after).toBeLessThanOrEqual(before);
      await redis.client.del(name);
      expect(await common.patchSession(key,{lang:'ru'})).toBe(false);
      expect(await redis.client.exists(name)).toBe(0);
    } finally {
      await redis.client.del(name);
    }
  });

  test('Redis: конкурентные изменения под redisMutex и освобождение только своей блокировки',async ()=>{
    const lock=runIsolated('backend_l2/forApi/redisMutex.js',{
      crypto,'../services/redis.js':redis
    },{setTimeout,clearTimeout});
    const key='pw_lock_'+TIMESTAMP;
    const value=key+'val';
    try {
      const increment=()=>lock({
        key,typeVal:'number',delayIn:10,maxCountI:100,
        setVal:({v,e}:{v:number;e:number})=>((e)?v:0)+1
      });
      const results=await Promise.all([increment(),increment(),increment()]);
      expect(results.map(r=>r.n).sort()).toEqual([1,2,3]);
      expect(await redis.client.get(value)).toBe('3');
      expect(await redis.client.exists(key)).toBe(0);

      // Имитируем смену владельца по окончании TTL до выполнения finally первого владельца.
      let ttl=-1;
      const changed=await lock({key,typeVal:'number',exIn:30,valEx:60,setVal:async ()=>{
        ttl=await redis.client.pTTL(key);
        await redis.client.set(key,'next-owner',{XX:true,EX:30});
        return 4;
      }});
      expect(changed.n).toBe(4);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(30_000);
      const valueTtl=await redis.client.pTTL(value);
      expect(valueTtl).toBeGreaterThan(0);
      expect(valueTtl).toBeLessThanOrEqual(60_000);
      expect(await redis.client.get(key)).toBe('next-owner');
      expect(await lock({key,maxCountI:0,delayIn:1})).toBe(false);
      expect(await redis.client.get(key)).toBe('next-owner');
    } finally {
      await redis.client.del([key,value]);
    }
  });

  test('Коды email: разные назначения и сессии изолированы, погашенный код не открывает предыдущий',async ()=>{
    const limits=runIsolated('backend_l2/forApi/commonWorkUsers.js',{});
    const i18n={msg:(key:string)=>key};
    const confirm=runIsolated('backend_l2/forApi/confirmEmailCode.js',{
      '../services/database.js':database,'./commonWorkUsers.js':limits,'./i18n.js':i18n
    });
    const byEmail=runIsolated('backend_l2/forApi/checkCountEmail.js',{
      '../db_apis/query.js':query,'./commonWorkUsers':limits,'./i18n.js':i18n
    });
    const byUser=runIsolated('backend_l2/forApi/checkCountEmailUser.js',{
      '../db_apis/query.js':query,'./commonWorkUsers.js':limits,'./i18n.js':i18n
    });
    const email='pw_codes_'+TIMESTAMP+'@example.com';
    const userId=IDS[1]!;
    const used:number[]=[];
    const apply=async (_conn:any,uid:number)=>{
      used.push(uid);
      return {err:0};
    };
    const check=(purpose:string,code:string,authId:number|null=null)=>
      confirm({purpose,email,code,userId,authId},apply);
    try {
      expect(await byEmail(email)).toBe('');
      await query.find0({
        sql:`INSERT INTO rep_users_email(user_id,email,ip,insdate,purpose,code,auth_id)
          SELECT $1,$2,'127.0.0.1',now()-age*interval '1 second',purpose,code,auth_id
          FROM (VALUES (4,'register','aaaaaa',NULL),(3,'reset','bbbbbb',NULL),
                       (2,'change','cccccc',17),(1,'reset','dddddd',NULL)) c(age,purpose,code,auth_id)`,
        params:[userId,email]
      });
      for (const attempt of [
        ()=>check('register','dddddd'),
        ()=>check('reset','aaaaaa'),
        ()=>check('reset','bbbbbb'),
        ()=>check('change','cccccc',18),
        ()=>check('change','cccccc')
      ]) {
        expect((await attempt()).err).toBe(1);
      }
      expect(used).toEqual([]);
      // Ошибка применения не должна погасить код.
      const failed=await confirm({purpose:'register',email,code:'aaaaaa',userId},async ()=>({err:1}));
      expect(failed.err).toBe(1);
      // Реальная ошибка SQL внутри apply: откатить изменение счётчика и сохранить код для повторной попытки.
      // confirm скомпилирован в vm.runInNewContext (другой экземпляр Promise), поэтому ловим исключение напрямую.
      const registration={purpose:'register',email,code:'aaaaaa',userId};
      let sqlErr:unknown;
      try {
        await confirm(registration,async (conn:any)=>{
          const changed=await conn.query(`UPDATE rep_users_email SET err_count=7
            WHERE user_id=$1 AND email=$2 AND purpose='register'`,[userId,email]);
          expect(changed.rowCount).toBe(1);
          await conn.query(`INSERT INTO rep_users_email(user_id,email,ip,insdate,purpose,code)
            SELECT user_id,email,ip,insdate,purpose,code FROM rep_users_email
            WHERE user_id=$1 AND email=$2 AND purpose='register'`,[userId,email]);
          return {err:0};
        });
      } catch (err) {
        sqlErr=err;
      }
      expect(sqlErr).toMatchObject({code:'23505'});
      // Проверяем состояние сразу после ROLLBACK, до успешного повторного погашения.
      expect(await query.find0({
        sql:`SELECT err_count,code,used_at FROM rep_users_email
          WHERE user_id=$1 AND email=$2 AND purpose='register'`,params:[userId,email]
      })).toEqual([{err_count:1,code:'aaaaaa',used_at:null}]);
      expect(await check('register','aaaaaa')).toEqual({err:0});
      expect(await check('change','cccccc',17)).toEqual({err:0});
      const race=await Promise.all([check('reset','dddddd'),check('reset','dddddd')]);
      expect(race.map(r=>r.err).sort()).toEqual([0,1]);
      expect((await check('reset','bbbbbb')).err).toBe(1);
      expect(used).toEqual([userId,userId,userId]);
      const rows=await query.find0({
        sql:`SELECT code,used_at IS NOT NULL AS used,coalesce(err_count,0) AS errors
          FROM rep_users_email WHERE user_id=$1 AND email=$2 ORDER BY insdate`,
        params:[userId,email]
      });
      expect(rows).toEqual([
        {code:'',used:true,errors:1},
        {code:'bbbbbb',used:false,errors:0},
        {code:'',used:true,errors:0},
        {code:'',used:true,errors:2}
      ]);
      // Все четыре выдачи, в том числе уже погашенные, учитываются в часовом лимите.
      expect(await byEmail(email)).toBe('srv.resendLimit');
      expect(await byUser({id:userId})).toBe('srv.resendLimit');
      await query.find0({
        sql:`UPDATE rep_users_email SET insdate=now()-interval '61 minutes'
          WHERE user_id=$1 AND email=$2 AND purpose='register'`,params:[userId,email]
      });
      expect(await byEmail(email)).toBe('');
    } finally {
      await query.find0({sql:'DELETE FROM rep_users_email WHERE user_id=$1 AND email=$2',params:[userId,email]});
    }
  });

  test('Миграции PostgreSQL 09–14: уникальность активных логинов/email, схема сессий, криптопривязка 30д и триггеры отзыва',async ()=>{
    await ensureAllConnections();

    await test.step('Проверка настроек пула соединений PostgreSQL и 30-дневного TTL сессий',async ()=>{
      expect(configs.database.pool.max).toBe(Math.max(1,Number(process.env.PG_POOL_MAX ?? 40)));
      expect(configs.database.pool.idleTimeoutMillis).toBe(Number(process.env.PG_POOL_IDLE_TIMEOUT_MS ?? 300000));
      expect(configs.redis.ex).toBe(Math.max(60,Number(process.env.SESSION_TTL_SEC ?? 2592000)));
    });

    await test.step('Проверка индексов ui_rep_users_active_login/email, колонок миграции 14, новых таблиц и триггеров',async ()=>{
      const idxRows=await query.find0({
        sql:`SELECT c.relname,i.indisvalid,i.indisunique
               FROM pg_index i
               JOIN pg_class c ON c.oid=i.indexrelid
              WHERE c.relname IN ('ui_rep_users_active_login','ui_rep_users_active_email')`,
        params:[]
      });
      expect(idxRows.length,'Индексы ui_rep_users_active_login и ui_rep_users_active_email должны существовать').toBe(2);
      for (const row of idxRows) {
        expect(row.indisvalid).toBe(true);
        expect(row.indisunique).toBe(true);
      }

      const cols=await query.find0({
        sql:`SELECT table_name,column_name
               FROM information_schema.columns
              WHERE (table_name='rep_users' AND column_name='rights_version')
                 OR (table_name='rep_users_email' AND column_name IN ('purpose','auth_id','used_at'))
                 OR (table_name='chat_pending_uploads' AND column_name='ticket')
                 OR (table_name='rep_session_sync' AND column_name='revoked_keys')
                 OR (table_name='rep_users_auth' AND column_name IN ('pub_key','user_agent','last_active','expires_at'))`,
        params:[]
      });
      expect(cols.length).toBe(10);

      const authIdx=await query.find0({
        sql:`SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
              WHERE c.relname='i_rep_users_auth_user_key' AND i.indisvalid`,
        params:[]
      });
      expect(authIdx.length,'Индекс i_rep_users_auth_user_key должен существовать').toBe(1);

      const trgs=await query.find0({
        sql:`SELECT tgname FROM pg_trigger
              WHERE tgname IN ('queue_deleted_auth','queue_deleted_users')
                AND NOT tgisinternal AND tgenabled IN ('O','A')`,
        params:[]
      });
      expect(trgs.length,'Триггеры queue_deleted_auth и queue_deleted_users должны быть активны').toBe(2);
    });

    await test.step('Дубли активных (status=4) логина и email в другом регистре блокируются с кодом 23505, status=1 не мешает',async ()=>{
      const dupTempLogin=`secdup_${TIMESTAMP}`;
      try {
        let loginErrCode='';
        try {
          await query.find0({
            sql:`INSERT INTO rep_users (fio,login,password,email,status,hash)
                 VALUES ('Дубль Логина',$1,'x',$2,4,md5(random()::text || clock_timestamp()::text))`,
            params:[USERS[1].login.toUpperCase(),`uniq_${TIMESTAMP}@example.com`]
          });
        } catch (err:any) {
          loginErrCode=String(err?.code || '');
        }
        expect(loginErrCode,'Дубль активного логина в верхнем регистре должен отклоняться индексом').toBe('23505');

        let emailErrCode='';
        try {
          await query.find0({
            sql:`INSERT INTO rep_users (fio,login,password,email,status,hash)
                 VALUES ('Дубль Почты',$1,'x',$2,4,md5(random()::text || clock_timestamp()::text))`,
            params:[dupTempLogin,USERS[1].email.toUpperCase()]
          });
        } catch (err:any) {
          emailErrCode=String(err?.code || '');
        }
        expect(emailErrCode,'Дубль активного email в верхнем регистре должен отклоняться индексом').toBe('23505');

        // Неподтверждённая запись status=1 не блокируется частичным индексом status=4
        const unconfirmed=await query.find0({
          sql:`INSERT INTO rep_users (fio,login,password,email,status,hash)
               VALUES ('Черновик',$1,'x',$2,1,md5(random()::text || clock_timestamp()::text))
               RETURNING user_id`,
          params:[USERS[1].login.toUpperCase(),USERS[1].email.toUpperCase()]
        });
        expect(unconfirmed.length).toBe(1);
        await query.find0({
          sql:`DELETE FROM rep_users WHERE user_id=$1`,
          params:[unconfirmed[0].user_id]
        });
      } finally {
        await query.find0({
          sql:`DELETE FROM rep_users WHERE login=$1 OR (login=$2 AND email=$3)`,
          params:[dupTempLogin,USERS[1].login.toUpperCase(),`uniq_${TIMESTAMP}@example.com`]
        });
      }
    });

    await test.step('Триггер queue_deleted_users ставит key_socket в rep_session_sync, а L2 очищает Redis',async ()=>{
      const trgLogin=`sectrg_${TIMESTAMP}`;
      const fakeKey=`trg_key_${TIMESTAMP}_${Math.random().toString(36).slice(2,8)}`;
      let tempUid=0;
      try {
        const created=await query.find0({
          sql:`INSERT INTO rep_users (fio,login,password,email,status,hash)
               VALUES ('Тест Триггера',$1,'x',$2,4,md5(random()::text || clock_timestamp()::text))
               RETURNING user_id`,
          params:[trgLogin,`${trgLogin}@example.com`]
        });
        tempUid=Number(created[0].user_id);

        await query.find0({
          sql:`INSERT INTO rep_users_auth (user_id,key_socket,state,insdate,ip)
                VALUES ($1,$2,true,CURRENT_TIMESTAMP,'127.0.0.1')`,
          params:[tempUid,fakeKey]
        });
        await redis.client.set(`usr_${fakeKey}`,JSON.stringify({id:tempUid,fio:'Тест Триггера'}),{EX:300});

        // Проверяем и обратный порядок удаления. Внутри транзакции L2 ещё не видит
        // задание. После ROLLBACK должны вернуться и ключ, и исходное состояние очереди.
        const conn=await database.getPoolPromise().connect();
        try {
          await conn.query('BEGIN');
          await conn.query('DELETE FROM rep_users_auth WHERE user_id=$1',[tempUid]);
          await conn.query('DELETE FROM rep_users WHERE user_id=$1',[tempUid]);
          const queued=await conn.query('SELECT revoked_keys FROM rep_session_sync WHERE user_id=$1',[tempUid]);
          expect(queued.rows).toEqual([{revoked_keys:[fakeKey]}]);
        } finally {
          try {
            await conn.query('ROLLBACK');
          } finally {
            conn.release();
          }
        }
        expect(await query.find0({sql:'SELECT id FROM rep_session_sync WHERE user_id=$1',params:[tempUid]})).toEqual([]);
        expect(await redis.client.exists('usr_'+fakeKey)).toBe(1);
        // Теперь сначала удаляем пользователя и ждём, пока L2 увидит задание без перезапуска.
        await query.find0({
          sql:`DELETE FROM rep_users WHERE user_id=$1`,
          params:[tempUid]
        });
        const syncRows=await query.find0({
          sql:`SELECT revoked_keys FROM rep_session_sync WHERE user_id=$1`,
          params:[tempUid]
        });
        // Строка либо уже в очереди с нашим ключом, либо мгновенно обработана воркером L2
        if (syncRows.length>0) {
          expect(syncRows[0].revoked_keys).toContain(fakeKey);
        }

        // Фоновый опрос L2 (каждые 15 с) удаляет usr_<fakeKey> из Redis и очищает rep_session_sync
        await expect.poll(async ()=>{
          const inRedis=await redis.client.get(`usr_${fakeKey}`);
          const leftInSync=await query.find0({
            sql:`SELECT 1 FROM rep_session_sync WHERE user_id=$1`,
            params:[tempUid]
          });
          return ((inRedis===null) && (leftInSync.length===0));
        },{timeout:25_000,intervals:[500,1000,2000]}).toBe(true);
      } finally {
        if (tempUid>0) {
          await query.find0({sql:`DELETE FROM rep_users_auth WHERE user_id=$1`,params:[tempUid]}).catch(()=>{});
          await query.find0({sql:`DELETE FROM rep_users WHERE user_id=$1`,params:[tempUid]}).catch(()=>{});
          await query.find0({sql:`DELETE FROM rep_session_sync WHERE user_id=$1`,params:[tempUid]}).catch(()=>{});
        }
        await redis.client.del(`usr_${fakeKey}`).catch(()=>{});
      }
    });
  });

  test('Межчатовая изоляция сообщений/реакций, валидация координат и права участника со статусом 6',async ()=>{
    await openUsers(1,2,3);

    await test.step('Подстановка ID сообщения из другого чата при редактировании, удалении и реакции отклоняется',async ()=>{
      await openChatWithContact(page1,USERS[3].fio);
      const foreignText=`Секрет чата 1-3 ${Date.now()}`;
      await sendMessage(page1,foreignText);
      await openChatWithContact(page3,USERS[1].fio);
      await waitForIncomingMessage(page3,foreignText);

      const foreignRows=await query.find0({
        sql:`SELECT id FROM chat_msgs WHERE chat_groups_id=$1 AND txt=$2 ORDER BY id DESC LIMIT 1`,
        params:[chat13Id,foreignText]
      });
      expect(foreignRows.length).toBe(1);
      const foreignMsgId=Number(foreignRows[0].id);

      // Попытки воздействовать на foreignMsgId через chat12Id (как от автора User1, так и от постороннего User2)
      expect(await callPageWebRtc(page2,{
        type:'chatSendMsgReact',
        params:{groupId:chat12Id,edit:foreignMsgId,react:'👍'}
      })).toEqual({});
      expect(await callPageWebRtc(page1,{
        type:'chatSendMsgReact',
        params:{groupId:chat12Id,edit:foreignMsgId,react:'👍'}
      })).toEqual({});
      expect(await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:foreignMsgId,type:1,txt:'Подмена текста'}
      })).toEqual({err:'srv.dataError'});
      expect(await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:foreignMsgId,isDel:1}
      })).toEqual({err:'srv.dataError'});
      expect(await callPageWebRtc(page1,{
        type:'chatDelMsgs',
        params:{groupId:chat12Id,msgIds:[foreignMsgId]}
      })).toEqual({ids:[]});

      const untouched=await getChatMsgById(foreignMsgId);
      expect(untouched).not.toBeNull();
      expect(untouched!.txt).toBe(foreignText);
      expect(Number(untouched!.stage)).toBe(1);
      expect(untouched!.reacts).toBeNull();
    });

    await test.step('Валидация координат геометки (type=7, normMapTxt)',async ()=>{
      for (const badPayload of [
        'не JSON',
        JSON.stringify({p:[95,37.6],t:'широта > 90'}),
        JSON.stringify({p:[55.7,-185],t:'долгота < -180'}),
        JSON.stringify({p:['',37.6]}),
        JSON.stringify({p:[55.7,37.6],t:12345})
      ]) {
        const badRes=await callPageWebRtc(page1,{
          type:'chatSendMsgTxt',
          params:{groupId:chat12Id,edit:0,type:7,txt:badPayload}
        });
        expect(badRes, `Невалидная геометка ${badPayload}`).toEqual({err:'srv.dataError'});
      }

      const goodRes=await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:0,type:7,txt:JSON.stringify({p:[55.7558,37.6173],t:'Кремль'})}
      });
      expect(typeof goodRes?.id).toBe('number');
    });

    await test.step('Участник со статусом 6 пишет, редактирует, получает сообщения и ставит реакции',async ()=>{
      const grp6Name=`Группа статус6 ${TIMESTAMP}`;
      await createGroup(page1,grp6Name,'','group',true);
      await addUserToGroup(page1,grp6Name,USERS[2].fio);
      await handleGroupInvitation(page2,'accept');

      const grp6=await getChatGroupByName(grp6Name);
      expect(grp6).not.toBeNull();
      const grp6Id=Number(grp6!.id);

      await openChatWithGroup(page2,grp6Name);
      await openChatWithGroup(page1,grp6Name);
      const invRes=await callPageWebRtc(page1,{
        type:'chatGroupAdminsAdd',
        params:{chatGroupsId:grp6Id,usersIds:[IDS[2]]}
      });
      expect(invRes?.ok).toBe(true);
      await expect(page2.locator('.modal.show').filter({hasText:'Подтверждение стать администратором'})).toBeVisible();
      await closeModals(page2);

      const member6=await getGroupMember(grp6Id,IDS[2]!);
      expect(Number(member6?.status),'Статус действующего участника с приглашением в админы должен быть 6').toBe(6);

      // User2 отправляет сообщение, редактирует его и ставит реакцию при статусе 6
      const txtFrom6=`Пишу со статусом 6 ${Date.now()}`;
      const send6=await callPageWebRtc(page2,{
        type:'chatSendMsgTxt',
        params:{groupId:grp6Id,edit:0,type:1,txt:txtFrom6}
      });
      expect(typeof send6?.id).toBe('number');

      const editedTxt6=`Отредактировано со статусом 6 ${Date.now()}`;
      const edited=await callPageWebRtc(page2,{
        type:'chatSendMsgTxt',
        params:{groupId:grp6Id,edit:send6.id,type:1,txt:editedTxt6}
      });
      expect(edited?.id).toBe(send6.id);
      expect((await getChatMsgById(send6.id))?.txt).toBe(editedTxt6);

      // Реагировать можно только на чужое сообщение.
      const broadcastTo6=`Рассылка для статуса 6 ${Date.now()}`;
      await sendMessage(page1,broadcastTo6);
      await waitForIncomingMessage(page2,broadcastTo6);
      const posts=await query.find0({
        sql:'SELECT id FROM chat_msgs WHERE chat_groups_id=$1 AND autor_id=$2 AND txt=$3',
        params:[grp6Id,IDS[1],broadcastTo6]
      });
      expect(posts).toHaveLength(1);
      const msgId=Number(posts[0].id);
      const react6=await callPageWebRtc(page2,{
        type:'chatSendMsgReact',
        params:{groupId:grp6Id,edit:msgId,react:'👍'}
      });
      expect(react6?.res).toBe(1);
      expect((await getChatMsgById(msgId))?.reacts).toEqual({'👍':[IDS[2]]});
      expect(Number((await getGroupMember(grp6Id,IDS[2]!))?.status)).toBe(6);

      expect(await callPageWebRtc(page1,{
        type:'chatGroupAdminsDel',
        params:{chatGroupsId:grp6Id,usersIds:[IDS[2]]}
      })).toEqual({ok:true});
      await closeModals(page2);
      expect(Number((await getGroupMember(grp6Id,IDS[2]!))?.status)).toBe(1);
    });
  });

  test('Телефон в ContactsView, скрытие email/телефона подписчиков канала и живая смена роли chatBroadcastGroupRole',async ()=>{
    await openUsers(1,2,3);
    const phone1='89991112233';
    const phone2='89994445566';
    const chanPrivName=`Канал приватность ${TIMESTAMP}`;
    let chanPrivId:number;
    const chanSysname=`secch${TIMESTAMP.toString(36)}`.slice(0,18);

    try {
      await test.step('Установка телефонов через saveUserAttr и проверка отображения в ContactsView (но не у групп)',async ()=>{
        const r1=await callPageApi(page1,'auth.saveUserAttr',['phone',phone1]);
        const r2=await callPageApi(page2,'auth.saveUserAttr',['phone',phone2]);
        expect(r1?.r).toBe(1);
        expect(r2?.r).toBe(1);

        // Перезагружаем список контактов page1 и открываем карточку контакта User2 из шапки чата
        await page1.reload();
        await expect(page1.locator('.pro-sidebar')).toBeVisible({timeout:20_000});
        await openChatWithContact(page1,USERS[2].fio);
        const contactModal=await openChatInfoFromHeader(page1,USERS[2].fio,false);
        await expect(contactModal).toContainText('Телефон:');
        await expect(contactModal).toContainText(phone2);
        await closeModals(page1);
      });

      await test.step('У приглашённого в канал пользователя скрыты контакты пригласившего',async ()=>{
        await createGroup(page1,chanPrivName,chanSysname,'channel',false);
        const chanRow=await getChatGroupByName(chanPrivName);
        expect(chanRow).not.toBeNull();
        chanPrivId=Number(chanRow!.id);

        const removed=await callPageWebRtc(page1,{
          type:'chatContactDel',params:{chatGroupsId:chat13Id,chatGroupsType:1}
        });
        expect(removed?.ok).toBe(true);
        expect(await getGroupMember(chat13Id,IDS[3]!)).toBeNull();
        await openUsers(1,3);
        // getUsersInvitation выбирает только приглашения со статусом 2 от тех, кого нет в контактах.
        await query.find0({
          sql:`INSERT INTO chat_groups_members(chat_groups_id,user_id,creator_id,status) VALUES ($1,$2,$3,2)`,
          params:[chanPrivId,IDS[3],IDS[1]]
        });
        try {
          const invited=await callPageApi(page3,'chat.getUsersInvitation');
          expect(invited[IDS[1]!]).toMatchObject({id:IDS[1],fio:USERS[1].fio,email:null,phone:null});
        } finally {
          await query.find0({
            sql:'DELETE FROM chat_groups_members WHERE chat_groups_id=$1 AND user_id=$2 AND status=2',
            params:[chanPrivId,IDS[3]]
          });
        }
        await redis.client.del(`searchContacts${IDS[3]}`);
        await joinGroupBySearch(page3,chanPrivName,chanSysname,'channel');
        await expect.poll(async ()=>Number((await getGroupMember(chanPrivId,IDS[3]!))?.status)).toBe(1);

        // В карточке самого канала (isGroup: true) строка "Телефон:" не должна выводиться
        await openChatWithGroup(page1,chanPrivName);
        const groupModal=await openChatInfoFromHeader(page1,chanPrivName,true);
        await expect(groupModal).not.toContainText('Телефон:');
        await closeModals(page1);
      });

      let chanMsgText='';
      let chanMsgId=0;
      await test.step('Обычный подписчик канала не видит чужие email и телефон ни в API, ни в поиске по email, ни в карточке сообщения',async ()=>{
        await openChannelAsReader(page3,chanPrivName);
        await expect(page3.locator('#chat-input')).toHaveCount(0);
        await openChatWithGroup(page1,chanPrivName);
        chanMsgText=`Пост автора канала ${Date.now()}`;
        await sendMessage(page1,chanMsgText);
        await waitForIncomingMessage(page3,chanMsgText);

        const msgRows=await query.find0({
          sql:`SELECT id FROM chat_msgs WHERE chat_groups_id=$1 AND txt=$2 ORDER BY id DESC LIMIT 1`,
          params:[chanPrivId,chanMsgText]
        });
        chanMsgId=Number(msgRows[0].id);

        // 1. getGroupMembers для не-админа User3 маскирует email и phone у User1, но оставляет свои
        const membersRes=await callPageApi(page3,'chat.getGroupMembers',[{groupId:chanPrivId},1,50,{}]);
        const u1InMembers=membersRes.rows.find((r:any)=>Number(r.id)===IDS[1]);
        const u3InMembers=membersRes.rows.find((r:any)=>Number(r.id)===IDS[3]);
        expect(u1InMembers).toBeTruthy();
        expect(u1InMembers.email).toBeNull();
        expect(u1InMembers.phone).toBeNull();
        expect(u3InMembers.email).toBe(USERS[3].email.toLowerCase());

        // 2. Поиск по скрытому email через filterObj не раскрывает участника
        const filteredByEmail=await callPageApi(page3,'chat.getGroupMembers',[
          {groupId:chanPrivId},
          1,
          50,
          {email:{filterVal:USERS[1].email}}
        ]);
        expect(filteredByEmail.rows).toEqual([]);

        // 3. getGroupAdmins и getGroupMembersByMsgs также скрывают email и phone
        const adminsRes=await callPageApi(page3,'chat.getGroupAdmins',[{groupId:chanPrivId},1,50,{}]);
        const u1InAdmins=adminsRes.rows.find((r:any)=>Number(r.id)===IDS[1]);
        expect(u1InAdmins?.email).toBeNull();
        expect(u1InAdmins?.phone).toBeNull();

        const byMsgsRes=await callPageApi(page3,'chat.getGroupMembersByMsgs',[chanPrivId,[chanMsgId]]);
        const u1ByMsg=byMsgsRes.find((r:any)=>Number(r.id)===IDS[1]);
        expect(u1ByMsg?.email).toBeNull();
        expect(u1ByMsg?.phone).toBeNull();

        // 4. В UI карточка автора поста на page3 не содержит ни email, ни телефон User1
        const cardReader=await openUserInfoFromChatMsg(page3,chanMsgText,USERS[1].fio);
        await expect(cardReader).not.toContainText(USERS[1].email);
        await expect(cardReader).not.toContainText(phone1);
        await closeModals(page3);
      });

      await test.step('Назначение и снятие администратора канала: chatBroadcastGroupRole обновляет UI и видимость email/phone на лету',async ()=>{
        // Сервер принимает приглашения в администраторы только для прямых контактов.
        chat13Id=await seedContact(3);
        const sibling=await page3.context().newPage();
        try {
          await openAppLoggedIn(sibling,USERS[3]);
          await openChannelAsReader(sibling,chanPrivName);
          const tabs=[page3,sibling];
          for (const tab of tabs) {
            await expect(tab.locator('#chat-input')).toHaveCount(0);
            await expect(tab.locator('#chatMessages .chat-message').filter({hasText:chanMsgText})).toBeVisible();
          }
          // Приглашение получает последняя вкладка с данным ключом. Не переоткрываем чат:
          // инициатор должен обработать ответ, соседняя вкладка — chatBroadcastGroupRole.
          expect(await callPageWebRtc(page1,{
            type:'chatGroupAdminsAdd',
            params:{chatGroupsId:chanPrivId,usersIds:[IDS[3]]}
          })).toEqual({ok:true});
          await handleAdminInvitation(sibling,'accept');
          await expect.poll(async ()=>Number((await getGroupAdmin(chanPrivId,IDS[3]!))?.status)).toBe(1);

          const checkRole=async (admin:boolean)=>{
            for (const tab of tabs) {
              await closeModals(tab);
              const input=tab.locator('#chat-input');
              if (admin) {
                await expect(input).toBeVisible();
              } else {
                await expect(input).toHaveCount(0);
              }
              const byMsg=await callPageApi(tab,'chat.getGroupMembersByMsgs',[chanPrivId,[chanMsgId]]);
              const members=await callPageApi(tab,'chat.getGroupMembers',[{groupId:chanPrivId},1,50,{}]);
              const filtered=await callPageApi(tab,'chat.getGroupMembers',[
                {groupId:chanPrivId},1,50,{email:{filterVal:USERS[1].email}}
              ]);
              expect(filtered.rows.map((r:any)=>Number(r.id))).toEqual((admin)?[IDS[1]]:[]);
              for (const rows of [byMsg,members.rows]) {
                expect(rows.find((r:any)=>Number(r.id)===IDS[1])).toMatchObject({
                  email:(admin)?USERS[1].email.toLowerCase():null,phone:(admin)?phone1:null
                });
              }
              const card=await openUserInfoFromChatMsg(tab,chanMsgText,USERS[1].fio);
              for (const value of [USERS[1].email.toLowerCase(),phone1]) {
                if (admin) {
                  await expect(card).toContainText(value);
                } else {
                  await expect(card).not.toContainText(value);
                }
              }
              await closeModals(tab);
            }
          };
          await checkRole(true);
          const removed=await callPageWebRtc(page1,{
            type:'chatGroupAdminsDel',params:{chatGroupsId:chanPrivId,usersIds:[IDS[3]]}
          });
          expect(removed).toMatchObject({groupId:chanPrivId,type:11,msgId:expect.any(Number)});
          expect(await getGroupAdmin(chanPrivId,IDS[3]!)).toBeNull();
          await checkRole(false);
        } finally {
          await sibling.close();
        }
      });
    } finally {
      if (!(await getGroupMember(chat13Id,IDS[3]!))) {
        chat13Id=await seedContact(3);
      }
    }
  });

  test('Приватная группа: запрет самодобавления без sysname, запрет wildcard-поиска и превью только главного фото',async ()=>{
    await openUsers(1,3);
    const privGrpName=`Приватная фото ${TIMESTAMP}`;
    await createGroup(page1,privGrpName,'','group',true);
    const grpRow=await getChatGroupByName(privGrpName);
    expect(grpRow).not.toBeNull();
    const privGrpId=Number(grpRow!.id);
    const privSysname=String(grpRow!.sysname);
    expect(privSysname.length).toBeGreaterThan(4);

    const description='Описание '+TIMESTAMP;
    await query.find0({sql:'UPDATE chat_groups SET "desc"=$1 WHERE id=$2',params:[description,privGrpId]});
    expect(await callPageApi(page1,'chat.getGroupDesc',[privGrpId])).toBe(description);

    let secondaryPhotoId=0;
    let mainPhotoId=0;

    await test.step('Загрузка 3 фотографий группы, удаление одной (проверка пути delPhotoGroup) и выбор главного фото',async ()=>{
      const up1=await uploadGroupPhotoHttp(page1,privGrpId,VALID_PNG_BYTES);
      const up2=await uploadGroupPhotoHttp(page1,privGrpId,VALID_PNG_BYTES);
      const up3=await uploadGroupPhotoHttp(page1,privGrpId,VALID_PNG_BYTES);
      expect(up1.status).toBe(200);
      expect(up2.status).toBe(200);
      expect(up3.status).toBe(200);

      const paths=[`groupphoto/${privGrpId}/${up3.photoId}`,`groupphoto/${privGrpId}/mini/${up3.photoId}`];
      for (const path of paths) {
        expect(await stored(path)).toBe(true);
      }
      const delRes=await callPageApi(page1,'chat.delPhotoGroup',[up3.photoId]);
      expect(delRes?.ok).toBe(true);
      for (const path of paths) {
        expect(await stored(path)).toBe(false);
      }

      secondaryPhotoId=up1.photoId;
      mainPhotoId=up2.photoId;
      const genRes=await callPageApi(page1,'chat.setGenCurrentPhotoGroup',[mainPhotoId]);
      expect(genRes?.ok).toBe(true);
      expect(genRes?.photo?.[0]).toBe(mainPhotoId);
    });

    await test.step('Посторонний User3 не может вступить по ID без sysname, не читает описание и фото, не ищет по %',async ()=>{
      for (const secret of [{},{sysname:'wrong_secret_sysname'}]) {
        const denied=await callPageWebRtc(page3,{
          type:'chatGroupMembersAdd',
          params:{chatGroupsId:privGrpId,usersIds:[IDS[3]],...secret}
        });
        expect(denied?.err).toBe('srv.paramsTransferError');
        expect(await getGroupMember(privGrpId,IDS[3]!)).toBeNull();
      }

      const descDenied=await callPageApi(page3,'chat.getGroupDesc',[privGrpId]);
      expect(descDenied).toBeNull();

      // До точного поиска по sysname оба фото недоступны (404)
      const preStatuses=await page3.evaluate(async (p)=>{
        const rMain=await fetch(`/files/getphotogroup?id=${p.mainPhotoId}&groupid=${p.privGrpId}&m=0`);
        const rSec=await fetch(`/files/getphotogroup?id=${p.secondaryPhotoId}&groupid=${p.privGrpId}&m=0`);
        return {main:rMain.status,sec:rSec.status};
      },{privGrpId,mainPhotoId,secondaryPhotoId});
      expect(preStatuses).toEqual({main:404,sec:404});

      // Попытка обхода точного sysname через LIKE-подстановки % и _
      await redis.client.del(`searchContacts${IDS[3]}`);
      const wildAll=await callPageApi(page3,'chat.searchGroups',['%','',[],2]);
      expect(wildAll).toEqual([]);

      await redis.client.del(`searchContacts${IDS[3]}`);
      const wildPrefix=await callPageApi(page3,'chat.searchGroups',[`${privSysname.slice(0,4)}%`,'',[],2]);
      expect(wildPrefix).toEqual([]);
      // Подчёркивание проходит проверку формы sysname и должно сравниваться буквально.
      await redis.client.del(`searchContacts${IDS[3]}`);
      const wildcard='_'+privSysname.slice(1);
      expect(wildcard).not.toBe(privSysname);
      const noMatch=await callPageApi(page3,'chat.searchGroups',[wildcard,'',[],2]);
      expect(noMatch).toEqual([]);
      expect(await redis.client.exists(`photoGrpAccess_${IDS[3]}_${privGrpId}`)).toBe(0);
    });

    await test.step('Точный поиск по sysname выдаёт только 1 главное фото и открывает доступ к нему, но не к остальным фото группы',async ()=>{
      await redis.client.del(`searchContacts${IDS[3]}`);
      const exactRes=await callPageApi(page3,'chat.searchGroups',[privSysname,'',[],2]);
      expect(Array.isArray(exactRes)).toBe(true);
      expect(exactRes.length).toBe(1);
      expect(Number(exactRes[0].id)).toBe(privGrpId);
      expect(exactRes[0].photo,'В превью приватной группы должно возвращаться только одно главное фото').toEqual([mainPhotoId]);

      const ttl=await redis.client.ttl(`photoGrpAccess_${IDS[3]}_${privGrpId}`);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(600);

      const postStatuses=await page3.evaluate(async (p)=>{
        const rMain=await fetch(`/files/getphotogroup?id=${p.mainPhotoId}&groupid=${p.privGrpId}&m=0`);
        const rSec=await fetch(`/files/getphotogroup?id=${p.secondaryPhotoId}&groupid=${p.privGrpId}&m=0`);
        return {main:rMain.status,sec:rSec.status};
      },{privGrpId,mainPhotoId,secondaryPhotoId});
      expect(postStatuses.main,'Главное фото должно открываться по 10-минутному пропуску превью').toBe(200);
      expect(postStatuses.sec).toBe(404);
      // Контроль с тем же списком участников и действительным секретом.
      expect(await callPageWebRtc(page3,{
        type:'chatGroupMembersAdd',
        params:{chatGroupsId:privGrpId,usersIds:[IDS[3]],sysname:privSysname}
      })).toEqual({ok:true});
      expect(Number((await getGroupMember(privGrpId,IDS[3]!))?.status)).toBe(3);
      for (const id of [secondaryPhotoId,mainPhotoId]) {
        expect((await callPageApi(page1,'chat.delPhotoGroup',[id]))?.ok).toBe(true);
      }
    });
  });

  test('Загрузка файлов /files/set: фильтрация опасных типов, билеты chat_pending_uploads, очистка сирот и очистка подписи',async ()=>{
    await openUsers(1,2,3);
    const chanPrivName=`Канал вложения ${TIMESTAMP}`;
    const sysname='secfiles'+TIMESTAMP.toString(36);
    await createGroup(page1,chanPrivName,sysname,'channel',false);
    const chanPrivId=Number((await getChatGroupByName(chanPrivName))?.id);
    expect(chanPrivId).toBeGreaterThan(0);
    await redis.client.del(`searchContacts${IDS[3]}`);
    await joinGroupBySearch(page3,chanPrivName,sysname,'channel');
    expect(Number((await getGroupMember(chanPrivId,IDS[3]!))?.status)).toBe(1);
    expect(await getGroupAdmin(chanPrivId,IDS[3]!)).toBeNull();
    await test.step('Метод chat.registerUpload скрыт от браузера, подписчик не может загружать файлы в канал',async ()=>{
      expect(await hasPageApiMethod(page1,'chat.registerUpload')).toBe(false);

      const nonAdminUpload=await uploadAttachmentHttp(page3,{
        groupId:chanPrivId,
        type:'o',
        fileName:'reader.txt',
        bytes:Array.from(Buffer.from('Нет прав публикации в канал','utf8')),
        mime:'text/plain'
      });
      expect(nonAdminUpload.status).toBe(400);
    });

    await test.step('Запрещённые расширения, пустые файлы, переименованный ELF-бинарник и неверный медиатип получают HTTP 400',async ()=>{
      const textBytes=Array.from(Buffer.from('test content','utf8'));
      // ELF-заголовок исполняемого файла под видом .txt
      const elfBytes=[0x7f,0x45,0x4c,0x46,0x02,0x01,0x01,0x00,...new Array(64).fill(0)];

      for (const bad of [
        {type:'o' as const,fileName:'virus.exe',bytes:textBytes},
        {type:'o' as const,fileName:'script.js',bytes:textBytes},
        {type:'o' as const,fileName:'page.html',bytes:Array.from(Buffer.from('<script>alert(1)</script>'))},
        {type:'o' as const,fileName:'empty.txt',bytes:[]},
        {type:'o' as const,fileName:'disguised_elf.txt',bytes:elfBytes},
        {type:'v' as const,fileName:'not_video.txt',bytes:textBytes}
      ]) {
        const res=await uploadAttachmentHttp(page1,{groupId:chat12Id,...bad});
        expect(res.status,`Файл ${bad.fileName} (type=${bad.type}) должен отклоняться с кодом 400`).toBe(400);
      }
    });

    await test.step('Билет chat_pending_uploads защищён от кражи другим пользователем/чатом, гасится при вставке и позволяет стереть подпись',async ()=>{
      const fileContent='Содержимое проверочного документа';
      const up=await uploadAttachmentHttp(page1,{
        groupId:chat12Id,
        type:'o',
        fileName:'valid_doc.txt',
        bytes:Array.from(Buffer.from(fileContent,'utf8')),
        mime:'text/plain'
      });
      expect(up.status).toBe(200);
      const parsed=JSON.parse(up.body);
      expect(parsed.res).toBe('ok');
      const ticket:string=parsed.redisKey;
      expect(ticket).toMatch(/^[a-f0-9]{48}$/);

      const pendingBefore=await query.find0({
        sql:`SELECT user_id,group_id FROM chat_pending_uploads WHERE ticket=$1`,
        params:[ticket]
      });
      expect(pendingBefore.length).toBe(1);
      expect(Number(pendingBefore[0].user_id)).toBe(IDS[1]);
      expect(Number(pendingBefore[0].group_id)).toBe(chat12Id);

      // Чужой пользователь User2 не может прикрепить чужой ticket в этом же чате
      const stolenByUser2=await callPageWebRtc(page2,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:0,type:6,txt:JSON.stringify({redisKey:ticket,txt:'Кража'})}
      });
      expect(stolenByUser2).toEqual({err:'srv.dataError'});

      // Сам User1 не может прикрепить ticket в другой чат (chanPrivId)
      const wrongGroup=await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chanPrivId,edit:0,type:6,txt:JSON.stringify({redisKey:ticket,txt:'Другой чат'})}
      });
      expect(wrongGroup).toEqual({err:'srv.dataError'});

      // Обе попытки используют один билет. БД должна зафиксировать ровно одно сообщение.
      const storedPath=await attachmentPath(ticket,chat12Id);
      expect(await stored(storedPath)).toBe(true);
      const caption=`Подпись до очистки ${TIMESTAMP}`;
      const publish=()=>callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:0,type:6,txt:JSON.stringify({redisKey:ticket,txt:caption})}
      });
      const attempts=await Promise.all([publish(),publish()]);
      expect(attempts.filter(r=>typeof r?.id==='number')).toHaveLength(1);
      expect(attempts).toContainEqual({err:'srv.dataError'});
      const sendOk=attempts.find(r=>typeof r?.id==='number');
      const published=await query.find0({
        sql:'SELECT id FROM chat_msgs WHERE chat_groups_id=$1 AND type=6 AND txt LIKE $2',
        params:[chat12Id,'%'+caption+'%']
      });
      expect(published.map((row:any)=>Number(row.id))).toEqual([sendOk.id]);

      const pendingAfter=await query.find0({
        sql:`SELECT 1 FROM chat_pending_uploads WHERE ticket=$1`,
        params:[ticket]
      });
      expect(pendingAfter.length,'После вставки сообщения билет должен удаляться из chat_pending_uploads').toBe(0);

      // Повторное использование того же билета невозможно
      const replay=await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:0,type:6,txt:JSON.stringify({redisKey:ticket,txt:'Повтор'})}
      });
      expect(replay).toEqual({err:'srv.dataError'});

      // Редактирование сообщения с файлом: очистка подписи до пустой строки '' сохраняет список файлов
      const edit=await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:sendOk.id,type:1,txt:''}
      });
      expect(edit?.id).toBe(sendOk.id);
      const editedRow=await getChatMsgById(sendOk.id);
      const editedJson=JSON.parse(editedRow!.txt);
      expect(editedJson.txt).toBe('');
      expect(Array.isArray(editedJson.files)).toBe(true);
      expect(editedJson.files[0]?.n).toBe('valid_doc.txt');
      expect(await stored(storedPath)).toBe(true);
    });

    await test.step('Просроченные неопубликованные загрузки автоматически очищаются сервисом pendingUploads',async ()=>{
      const orphanUp=await uploadAttachmentHttp(page1,{
        groupId:chat12Id,
        type:'o',
        fileName:'orphan_cleanup.txt',
        bytes:Array.from(Buffer.from('Файл без сообщения','utf8')),
        mime:'text/plain'
      });
      expect(orphanUp.status).toBe(200);
      const orphanTicket:string=JSON.parse(orphanUp.body).redisKey;
      const path=await attachmentPath(orphanTicket,chat12Id);
      expect(await stored(path)).toBe(true);

      await query.find0({
        sql:`UPDATE chat_pending_uploads SET expires_at=clock_timestamp() - interval '10 seconds' WHERE ticket=$1`,
        params:[orphanTicket]
      });

      // pendingUploads.js проверяет таблицу каждые 5 секунд
      await expect.poll(async ()=>{
        const rows=await query.find0({
          sql:`SELECT 1 FROM chat_pending_uploads WHERE ticket=$1`,
          params:[orphanTicket]
        });
        return rows.length;
      },{timeout:20_000,intervals:[500,1000,2000]}).toBe(0);
      expect(await stored(path)).toBe(false);
    });
  });

  test('Глубокая история чата: getMsgs с targetId (<=60 по возрастанию, next=1), разрыв gapBefore в UI и delMsgsStateUser',async ()=>{
    // Вкладка не должна отмечать вставляемые сообщения прочитанными до открытия чата.
    await openUsers(1,2);
    expect((await callPageApi(page2,'chat.delMsgsStateUser',[chat12Id,[]]))?.ok).toBe(true);
    await page2.goto('about:blank');

    const batchTag=`HistBatch_${TIMESTAMP}`;
    let insertedIds:number[]=[];

    await test.step('Пакетная вставка 95 непрочитанных сообщений в чат User1->User2',async ()=>{
      const ins=await query.find0({
        sql:`WITH ins AS (
               INSERT INTO chat_msgs (chat_groups_id,autor_id,txt,type,stage,insdate)
               SELECT $1,$2,$3::text || ' #' || lpad(g::text,3,'0'),1,1,
                      CURRENT_TIMESTAMP + (g || ' milliseconds')::interval
                 FROM generate_series(1,95) g
               RETURNING id
             ),
             st AS (
                 INSERT INTO chat_msgs_state (msg_id,user_id,state)
                 SELECT id,$4,1 FROM ins
             )
             SELECT id FROM ins ORDER BY id ASC`,
        params:[chat12Id,IDS[1],batchTag,IDS[2]]
      });
      expect(ins.length).toBe(95);
      insertedIds=ins.map((r:any)=>Number(r.id));
    });

    await test.step('API chat.getMsgs с targetId возвращает окно <=60 сообщений по возрастанию с флагами next=1 и prev=1',async ()=>{
      const lastId=insertedIds[94];
      const targetId=insertedIds[4];
      const res=await callPageApi(page1,'chat.getMsgs',[{groupId:chat12Id,lastId,targetId}]);
      expect(Array.isArray(res?.rows)).toBe(true);
      expect(res.rows.length).toBe(60);
      expect(Number(res.rows[0].id)).toBe(targetId);
      expect(Number(res.rows[59].id)).toBe(insertedIds[63]);
      for (let i=1;i<res.rows.length;i++) {
        expect(Number(res.rows[i].id)).toBeGreaterThan(Number(res.rows[i-1].id));
      }
      expect(res.next,'Между окном targetId и lastId есть разрыв -> next=1').toBe(1);
      expect(res.prev,'Перед targetId есть более старые сообщения -> prev=1').toBe(1);
    });

    await test.step('UI: переход к первому непрочитанному рисует кнопку разрыва gapBefore («Загрузить ещё») и догружает середину без дублей',async ()=>{
      await openAppLoggedIn(page2,USERS[2]);
      await openChatWithContact(page2,USERS[1].fio);
      await expect(page2.locator('table#chatMessages')).toBeVisible({timeout:15_000});

      // Нажимаем на счётчик непрочитанных возле контакта User1 в боковой панели -> «Перейти к первому непрочитанному»
      const contactRow=page2.locator('table#aside-contacts tr').filter({hasText:USERS[1].fio}).first();
      const badge=contactRow.locator('.unread-badge').first();
      await expect(badge).toBeVisible({timeout:15_000});
      await badge.click();

      const unreadModal=page2.locator('.modal.show').filter({hasText:'Перейти к первому непрочитанному'}).last();
      await expect(unreadModal).toBeVisible({timeout:10_000});
      const goFirst=unreadModal.getByRole('button',{name:'Перейти к первому непрочитанному'});
      const firstThree=insertedIds.slice(0,3),visibleId=insertedIds[83];
      const message=(id:number)=>page2.locator(`#chatMessages .chat-message[data-msgid="${id}"]`);
      await duringChatReply(page2,'getFirstNoReadMsg',chat12Id,()=>goFirst.click(),async ()=>{
        // Первые три строки пока есть только в ответе. Удаление строки из открытой части
        // тем же событием позволяет дождаться его обработки до возврата истории.
        await expect(message(firstThree[0])).toHaveCount(0);
        const msgIds=[...firstThree,visibleId];
        expect(await callPageWebRtc(page1,{
          type:'chatDelMsgs',params:{groupId:chat12Id,msgIds}
        })).toEqual({ids:msgIds});
        await expectMessageDeleted(page2,String(visibleId));
      });
      await expect(unreadModal).toBeHidden();
      for (const id of firstThree) {
        await expectMessageDeleted(page2,String(id));
        await expect(message(id)).toHaveAttribute('data-msgstate','-1');
      }
      // Прокрутка идёт к первому оставшемуся непрочитанному (#004).
      await expect(message(insertedIds[3])).toBeInViewport({timeout:15_000});
      await expect(message(firstThree[0])).not.toBeInViewport();

      const gapButtons=page2.locator('table#chatMessages div.prevMsg button').filter({hasText:'Загрузить ещё'});
      await expect(gapButtons).toHaveCount(1);
      let newId=0;
      const liveText=batchTag+' в момент загрузки';
      const deletedId=insertedIds[70],legacyId=insertedIds[71],editedId=insertedIds[72];
      const revised=batchTag+' правка во время загрузки';
      await duringChatReply(page2,'getMsgs',chat12Id,()=>gapButtons.click(),async ()=>{
        // Строки уже попали в ответ, но таблица их ещё не получила.
        await expect(page2.locator(`#chatMessages [data-msgid="${deletedId}"]`)).toHaveCount(0);
        expect(await callPageWebRtc(page1,{
          type:'chatDelMsgs',params:{groupId:chat12Id,msgIds:[deletedId]}
        })).toEqual({ids:[deletedId]});
        expect(await callPageWebRtc(page1,{
          type:'chatSendMsgTxt',params:{groupId:chat12Id,edit:legacyId,isDel:1}
        })).toMatchObject({id:legacyId});
        expect(await callPageWebRtc(page1,{
          type:'chatSendMsgTxt',params:{groupId:chat12Id,edit:editedId,type:1,txt:revised}
        })).toMatchObject({id:editedId});
        const sent=await callPageWebRtc(page1,{
          type:'chatSendMsgTxt',params:{groupId:chat12Id,edit:0,type:1,txt:liveText}
        });
        newId=sent.id;
        expect(newId).toBeGreaterThan(insertedIds[94]);
        await waitForIncomingMessage(page2,liveText);
      });
      await expect(gapButtons).toHaveCount(0);
      for (const id of [deletedId,legacyId]) {
        await expectMessageDeleted(page2,String(id));
        await expect(page2.locator(`#chatMessages [data-msgid="${id}"]`)).toHaveAttribute('data-msgstate','-1');
      }
      await expect(page2.locator(`#chatMessages [data-msgid="${editedId}"]`)).toContainText(revised);

      await expect(
        page2.locator('table#chatMessages .chat-message').filter({hasText:`${batchTag} #065`}).first()
      ).toBeVisible({timeout:15_000});

      // Проверяем отсутствие дублей data-msgid после слияния mergeChatRows
      const msgIdsDom=await page2.locator('table#chatMessages .chat-message[data-msgid]').evaluateAll(
        (els)=>els.map((e)=>Number((e as HTMLElement).dataset.msgid))
      );
      expect(new Set(msgIdsDom).size,'В ленте сообщений не должно быть дублирующихся data-msgid').toBe(msgIdsDom.length);

      expect(msgIdsDom.filter(id=>insertedIds.includes(id))).toEqual(insertedIds);
      expect(msgIdsDom[msgIdsDom.length-1]).toBe(newId);

      // Наблюдатель уже мог прочитать хвост. Проверяем точные счётчики на известных данных
      // без открытой таблицы и конкурирующего markChatRead.
      await page2.goto('about:blank');
      await openAppLoggedIn(page2,USERS[2]);
      const read=(ids:number[])=>callPageApi(page2,'chat.delMsgsStateUser',[chat12Id,ids]);
      expect((await read([]))?.ok).toBe(true);
      const tail=insertedIds.slice(-3);
      await query.find0({
        sql:'INSERT INTO chat_msgs_state(msg_id,user_id,state) SELECT id,$1,1 FROM unnest($2::numeric[]) id',
        params:[IDS[2],tail]
      });
      expect(await read([tail[0]])).toEqual({ok:true,cntMsg:2,cntRead:1,lastReadId:tail[0]});
      expect(await read([])).toEqual({ok:true,cntMsg:0,cntRead:2,lastReadId:tail[2]});
      expect(await read([])).toEqual({ok:true,cntMsg:0,cntRead:0,lastReadId:null});
    });
  });

  test('markChatRead: новое сообщение остаётся непрочитанным при запоздалом ответе «Пометить все прочитанными»',async ()=>{
    await openUsers(1,2);
    expect((await callPageApi(page1,'chat.delMsgsStateUser',[chat12Id,[]]))?.ok).toBe(true);

    // Клик по .unread-badge в Aside всплывает до строки контакта и открывает chat12Id.
    // Единственное непрочитанное сообщение должно остаться за пределами первой страницы истории.
    const seedTag=`MarkRead_${TIMESTAMP}`;
    const seeded=await query.find0({
      sql:`WITH ins AS (
             INSERT INTO chat_msgs (chat_groups_id,autor_id,txt,type,stage,insdate)
             SELECT $1,$2,$3::text || E'\nстрока 2\nстрока 3 #' || lpad(g::text,2,'0'),1,1,
                    CURRENT_TIMESTAMP + (g || ' milliseconds')::interval
               FROM generate_series(1,61) g
             RETURNING id
           ),
           st AS (
             INSERT INTO chat_msgs_state (msg_id,user_id,state)
             SELECT min(id),$4,1 FROM ins
           )
           SELECT min(id) AS unread_id,max(id) AS tail_id FROM ins`,
      params:[chat12Id,IDS[2],seedTag,IDS[1]]
    });
    const unreadId=Number(seeded[0].unread_id);
    const tailId=Number(seeded[0].tail_id);
    expect(tailId).toBeGreaterThan(unreadId);

    await page1.goto('about:blank');
    await openAppLoggedIn(page1,USERS[1]);
    await goToContacts(page1);
    const badge=page1.locator('table#aside-contacts tr').filter({hasText:USERS[2].fio}).locator('.unread-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText('1');

    const send=async (txt:string)=>{
      const result=await callPageWebRtc(page2,{
        type:'chatSendMsgTxt',params:{groupId:chat12Id,edit:0,type:1,txt}
      });
      expect(result?.id).toBeGreaterThan(0);
      return Number(result.id);
    };

    await badge.click();
    const modal=page1.locator('.modal.show').filter({hasText:'Пометить все прочитанными'});
    await expect(modal).toBeVisible();
    const message=(id:number)=>page1.locator(`table#chatMessages .chat-message[data-msgid="${id}"]`);
    // Сначала дожидаемся начальной прокрутки вниз в afterLoadRows, затем уводим конец ленты из поля зрения.
    await expect(message(tailId)).toBeInViewport();
    await expect(message(unreadId)).toHaveCount(0);
    await page1.locator('table#chatMessages').evaluate(table=>{
      table.closest<HTMLElement>('.react-bootstrap-table')!.scrollTop=10;
    });
    await expect(message(tailId)).not.toBeInViewport();

    const mark=modal.getByRole('button',{name:'Пометить все прочитанными'});
    let lastId=0;
    await duringChatReply(page1,'delMsgsStateUser',chat12Id,()=>mark.click(),async reply=>{
      expect(reply).toEqual({ok:true,cntMsg:0,cntRead:1,lastReadId:unreadId});
      lastId=await send('Второе '+TIMESTAMP);
      expect(lastId).toBeGreaterThan(tailId);
      await expect(badge).toHaveText('2');
      // broadcastRow создаёт доставленное сообщение со state=2. Прочитанное получило бы -1.
      await expect(message(lastId)).toHaveAttribute('data-msgstate','2');
      await expect(message(lastId)).not.toBeInViewport();
    });
    await expect(modal).toBeHidden();
    await expect(badge).toHaveText('1');
    await expect(message(lastId)).toHaveAttribute('data-msgstate','2');
    await expect(message(lastId)).not.toBeInViewport();
    await expect.poll(()=>query.find0({
      sql:'SELECT state FROM chat_msgs_state WHERE user_id=$1 AND msg_id=$2',
      params:[IDS[1],lastId]
    })).toEqual([{state:2}]);
    const read=await callPageApi(page1,'chat.delMsgsStateUser',[chat12Id,[]]);
    expect(read).toEqual({ok:true,cntMsg:0,cntRead:1,lastReadId:lastId});
  });

  test('WebSocket: восстановление без перезагрузки и локальный выход при обрыве соединения',async ()=>{
    const ctx=await createUserContext(env.browser,201);
    try {
      const page=await ctx.newPage();
      // Запоминаем только сокет API этой страницы. Соединение, авторизация и события настоящие.
      await page.addInitScript(`
        window.WebSocket=class extends WebSocket {
          constructor(...args) {
            super(...args);
            if (new URL(this.url).pathname.endsWith('/api')) window.__pwApiSocket=this;
          }
        };
      `);
      await loadGen(page);
      await logIn(page,USERS[2]);
      const key=await page.evaluate(()=>localStorage.getItem('keyAuth'));
      const ticket=(await ctx.cookies()).find(c=>c.name==='fkey')?.value;
      expect(ticket).toBeTruthy();
      expect(ticket).not.toBe(key);
      // До ответа на автоматическое восстановление не вызываем RPC. Вызов сам мог бы открыть соединение.
      let receivedAuth=false;
      page.on('websocket',socket=>{
        if (new URL(socket.url()).pathname.endsWith('/api')) {
          socket.on('framereceived',({payload})=>{
            if (Buffer.isBuffer(payload) && payload.toString('utf8',4,11)==='authRes') {
              receivedAuth=true;
            }
          });
        }
      });
      await page.evaluate(`
        window.__pwPreviousSocket=window.__pwApiSocket;
        window.__pwPreviousSocket.close();
      `);
      await expect.poll(()=>receivedAuth,{timeout:20_000}).toBe(true);
      expect(await page.evaluate(`!!window.__pwPreviousSocket &&
        window.__pwApiSocket!==window.__pwPreviousSocket && window.__pwApiSocket.readyState===WebSocket.OPEN`)).toBe(true);
      expect(await page.evaluate(()=>localStorage.getItem('keyAuth'))).toBe(key);
      expect(await callPageApi(page,'chat.getContacts',[{}])).toContainEqual(expect.objectContaining({
        chat_groups_id:chat12Id
      }));

      // Закрываем транспорт на том же клике, который вызовет штатный delAuth в React.
      // На этапе всплытия до window обработчик React уже завершился, а страница ещё не перезагрузилась.
      const exit=page.locator('.pro-sidebar').getByText('Выход',{exact:true});
      await exit.evaluate(item=>{
        item.addEventListener('click',()=>{
          const socket=(window as any).__pwApiSocket as WebSocket;
          const connected=socket.readyState===WebSocket.OPEN;
          socket.close();
          window.addEventListener('click',()=>{
            sessionStorage.setItem('pwLogoutCleared',String(connected && (localStorage.getItem('keyAuth')===null)));
          },{once:true});
        },{capture:true,once:true});
      });
      await Promise.all([
        page.waitForEvent('load',{timeout:15_000}),
        navigateToMenuItem(page,'Выход',{exact:true})
      ]);
      await expect(page.locator('#user')).toBeVisible();
      expect(await page.evaluate(()=>sessionStorage.getItem('pwLogoutCleared'))).toBe('true');
      expect(await page.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
      expect((await ctx.cookies()).some(c=>c.name==='fkey')).toBe(false);
    } finally {
      await ctx.close();
    }
  });

  test('Сессии, cookie fkey, выход одного устройства, живая синхронизация прав, смена пароля и коды смены email',async ()=>{
    let ctx1b:BrowserContext|null=null;
    const newEmail=`sec1_upd_${TIMESTAMP}@example.com`;
    let temporaryAdmin=false;
    let temporaryAdmin2=false;

    try {
      await openAppFreshLogin(page1,USERS[1]);
      await openAppLoggedIn(page2,USERS[2]);

      await test.step('Второе устройство User1: выход очищает только его cookie fkey, Redis-ключ и push-подписку',async ()=>{
        // Отдельный userNum=101 -> собственный push endpoint /push/101, не пересекающийся с /push/1 у page1
        ctx1b=await createUserContext(env.browser,101);
        const page1b=await ctx1b.newPage();
        await loadGen(page1b);
        await logIn(page1b,USERS[1]);

        const cookiesBefore=await ctx1b.cookies();
        const fkeyBefore=cookiesBefore.find((c)=>c.name==='fkey');
        expect(fkeyBefore,'После входа должна устанавливаться cookie fkey для /files').toBeTruthy();
        expect(fkeyBefore?.path).toBe('/files');
        expect(fkeyBefore?.sameSite).toBe('Strict');

        const key1b=await page1b.evaluate(()=>localStorage.getItem('keyAuth'));
        expect(key1b).toBeTruthy();
        const mainKey=await page1.evaluate(()=>localStorage.getItem('keyAuth'));
        expect(mainKey).toBeTruthy();
        expect(mainKey).not.toBe(key1b);
        expect(fkeyBefore?.value).not.toBe(key1b);
        const devices=async ()=>query.find0({
          sql:`SELECT a.key_socket, p.endpoint FROM rep_users_auth a
               JOIN rep_users_pwa_subscriptions p ON p.user_id=a.user_id AND p.endpoint=a.pwa_endpoint
               WHERE a.user_id=$1 AND a.key_socket IN ($2,$3) ORDER BY p.endpoint`,
          params:[IDS[1],mainKey,key1b]
        });
        const subscriptions=await devices();
        expect(subscriptions).toEqual(expect.arrayContaining([
          {key_socket:mainKey,endpoint:expect.stringMatching(/\/push\/1$/)},
          {key_socket:key1b,endpoint:expect.stringMatching(/\/push\/101$/)}
        ]));
        expect(await redis.client.exists('usr_'+key1b)).toBe(1);

        if (!isLdapMode()) {
          const login=USERS[1].login;
          const changed='changed_'+TIMESTAMP;
          const checkLogin=async (value:string)=>{
            expect((await getUserByLogin(value))?.user_id).toBe(IDS[1]);
            for (const key of [mainKey,key1b]) {
              expect(JSON.parse(await redis.client.get('usr_'+key)).login).toBe(value);
            }
          };
          try {
            expect(await callPageApi(page1,'auth.saveUserAttr',['login',changed])).toEqual({r:1});
            await checkLogin(changed);
          } finally {
            if (await getUserByLogin(changed)) {
              USERS[1].login=changed;
              expect(await callPageApi(page1b,'auth.saveUserAttr',['login',login])).toEqual({r:1});
              USERS[1].login=login;
            }
          }
          await checkLogin(login);
        }

        await logOut(page1b);

        const cookiesAfter=await ctx1b.cookies();
        expect(cookiesAfter.find((c)=>c.name==='fkey'),'После выхода cookie fkey должна быть удалена').toBeUndefined();
        expect(await page1b.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
        expect(await redis.client.get(`usr_${key1b}`)).toBeNull();

        const sub101=await query.find0({
          sql:`SELECT 1 FROM rep_users_pwa_subscriptions WHERE user_id=$1 AND endpoint LIKE '%/push/101'`,
          params:[IDS[1]]
        });
        expect(sub101.length,'Push-подписка вышедшего устройства должна удаляться').toBe(0);

        expect(await devices()).toEqual(subscriptions.filter((s:any)=>s.key_socket===mainKey));
        expect(await redis.client.exists('usr_'+mainKey)).toBe(1);
        const selfContacts=await callPageApi(page1,'chat.getContacts',[{}]);
        expect(selfContacts).toContainEqual(expect.objectContaining({chat_groups_id:chat12Id}));
      });

      await test.step('Живая выдача и отзыв права Admin через setRightChange обновляет активную сессию без перелогина + защита права 1004',async ()=>{
        // Не-админ User2 не имеет доступа к getCountLogin / getCountEmail
        expect(await callPageApi(page2,'forms.admin.users.getCountLogin',['add',USERS[1].login,0])).toEqual([]);
        expect(await callPageApi(page2,'forms.admin.users.getCountEmail',['add',USERS[1].email,0])).toEqual([]);

        temporaryAdmin=await openAdmin();

        // Защита системного права Admin (1004) и валидация символов в setRight
        expect(await callPageApi(page1,'forms.admin.users.delRight',[ADMIN_RIGHT_ID])).toEqual({res:'err'});
        expect(await callPageApi(page1,'forms.admin.users.setRight',[
          'edit',
          {exec_params_in:{right_id:ADMIN_RIGHT_ID,rightName:'Admin',rightSysName:'HackedSysName'}}
        ])).toEqual({res:'err'});
        expect(await callPageApi(page1,'forms.admin.users.setRight',[
          'add',
          {exec_params_in:{rightName:'Злое <script> право',rightSysName:'EvilRight'}}
        ])).toEqual({res:'err'});

        // Выдаём право Admin пользователю User2 через API: его живая сессия на page2 сразу получает доступ
        const version=async ()=>Number((await getUserByLogin(USERS[2].login))?.rights_version);
        const key=await page2.evaluate(()=>localStorage.getItem('keyAuth'));
        const before=await version();
        const grantRes=await callPageApi(page1,'forms.admin.users.setRightChange',[true,IDS[2],ADMIN_RIGHT_ID]);
        expect(grantRes).toEqual({res:'ok'});
        temporaryAdmin2=true;

        const countWhenAdmin=await callPageApi(page2,'forms.admin.users.getCountLogin',['add',USERS[1].login,0]);
        expect(Number(countWhenAdmin?.[0]?.COUNT)).toBe(1);
        expect(await version()).toBe(before+1);
        const currentVersion=async ()=>JSON.parse(await redis.client.get('usr_'+key)).rightsVersion;
        expect(await currentVersion()).toBe(before+1);

        // Отзываем право Admin у User2: доступ на живой сессии page2 пропадает мгновенно без перелогина
        const revokeRes=await callPageApi(page1,'forms.admin.users.setRightChange',[false,IDS[2],ADMIN_RIGHT_ID]);
        expect(revokeRes).toEqual({res:'ok'});
        temporaryAdmin2=false;

        const countAfterRevoke=await callPageApi(page2,'forms.admin.users.getCountLogin',['add',USERS[1].login,0]);
        expect(countAfterRevoke).toEqual([]);
        expect(await version()).toBe(before+2);
        expect(await currentVersion()).toBe(before+2);
        expect(await page2.evaluate(()=>localStorage.getItem('keyAuth'))).toBe(key);
      });

      if (isLdapMode()) {
        await test.step('Режим LDAP: изменение ФИО, логина, email и пароля в приложении заблокировано',async ()=>{
          // По WebSocket приходит ключ перевода, локализованную строку проверяем только в UI.
          for (const args of [
            ['fio','Попытка Смены'],['login',`ldp_${TIMESTAMP.toString(36)}`],
            ['email',{email:`ldp_${TIMESTAMP}@example.com`,pwd:'any'}]
          ]) {
            expect((await callPageApi(page1,'auth.saveUserAttr',args))?.err).toBe('srv.ldapOn');
          }
          const confirmRes=await callPageApi(page1,'auth.userChangeEmail',[{funcName:'confirm',code:'123456'}]);
          expect(confirmRes?.data?.txt).toBe('srv.ldapOn');
          expect((await callPageApi(page1,'auth.updPwd',['x','y']))?.err).toBe('srv.ldapPwdInDomain');
        });
      }
      else {
        await test.step('Запрет пробелов по краям пароля и отзыв остальных устройств при смене пароля (updPwd)',async ()=>{
          const validCandidate=generateValidPassword();
          const leadSpace=await callPageApi(page1,'auth.updPwd',[USERS[1].password,` ${validCandidate}`]);
          expect(leadSpace).toEqual({r:0,err:'srv.paramsCheckError'});

          const trailSpace=await callPageApi(page1,'auth.updPwd',[USERS[1].password,`${validCandidate} `]);
          expect(trailSpace).toEqual({r:0,err:'srv.paramsCheckError'});

          // Авторизуем второе устройство page1b, затем меняем пароль на page1
          const page1b=ctx1b!.pages()[0];
          await loadGen(page1b);
          await logIn(page1b,USERS[1]);
          const keptKey=await page1.evaluate(()=>localStorage.getItem('keyAuth'));
          const revokedKey=await page1b.evaluate(()=>localStorage.getItem('keyAuth'));
          expect(await redis.client.exists('usr_'+revokedKey)).toBe(1);
          const beforeUser=await getUserByLogin(USERS[1].login);
          const hashBefore=String(beforeUser!.hash);
          const newPwd=generateValidPassword();

          const updRes=await callPageApi(page1,'auth.updPwd',[USERS[1].password,newPwd]);
          if (updRes?.r===1) {
            USERS[1].password=newPwd;
          }
          expect(updRes?.r).toBe(1);

          const afterUser=await getUserByLogin(USERS[1].login);
          expect(String(afterUser!.hash)).not.toBe(hashBefore);

          // Второе устройство принудительно выбито (Auth revoked) на экран логина, а page1 остаётся в системе
          await expect(page1b.locator('#user')).toBeVisible({timeout:20_000});
          expect(await page1b.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
          await expect(page1.locator('.pro-sidebar')).toBeVisible();
          expect(await redis.client.exists('usr_'+revokedKey)).toBe(0);
          expect(JSON.parse(await redis.client.get('usr_'+keptKey)).hash).toBe(afterUser.hash);
        });

        await test.step('Смена email: привязка кода к purpose="change" и auth_id текущей сессии, сохранение used_at после погашения',async ()=>{
          const page1b=ctx1b!.pages()[0];
          await loadGen(page1b);
          await logIn(page1b,USERS[1]);

          const reqChange=await callPageApi(page1,'auth.saveUserAttr',[
            'email',
            {email:newEmail,pwd:USERS[1].password}
          ]);
          expect(reqChange?.r).toBe(1);

          const codeRows=await query.find0({
            sql:`SELECT code,purpose,auth_id,used_at
                   FROM rep_users_email
                  WHERE lower(email)=lower($1)
                  ORDER BY insdate DESC LIMIT 1`,
            params:[newEmail]
          });
          expect(codeRows.length).toBe(1);
          expect(codeRows[0].purpose).toBe('change');
          const key=await page1.evaluate(()=>localStorage.getItem('keyAuth'));
          const originalSession=JSON.parse(await redis.client.get('usr_'+key));
          expect(Number(codeRows[0].auth_id)).toBe(originalSession.authId);
          expect(codeRows[0].used_at).toBeNull();

          const changeCode=await getActivationCode(newEmail,'change');
          expect(changeCode).toBeTruthy();

          // Попытка подтвердить этот код с другого устройства (другой authId того же пользователя) отклоняется
          const wrongSessionConfirm=await callPageApi(page1b,'auth.userChangeEmail',[
            {funcName:'confirm',code:changeCode}
          ]);
          expect(wrongSessionConfirm?.data?.err).toBe(1);

          // Две попытки из одной сессии. Только одна может погасить код.
          const confirm=()=>callPageApi(page1,'auth.userChangeEmail',[{funcName:'confirm',code:changeCode}]);
          const results=await Promise.all([confirm(),confirm()]);
          if (results.some(r=>r?.data?.err===0)) {
            USERS[1].email=newEmail;
          }
          expect(results.map(r=>r?.data?.err).sort()).toEqual([0,1]);

          const updatedUser=await getUserByLogin(USERS[1].login);
          expect(updatedUser?.email).toBe(newEmail.toLowerCase());
          const log=await query.find0({
            sql:`SELECT ip FROM rep_users_logs WHERE user_id=$1 AND action='updEmail' AND params_new->>'email'=$2`,
            params:[IDS[1],newEmail]
          });
          expect(log).toEqual([{ip:originalSession.ip}]);
          for (const tab of [page1,page1b]) {
            const current=await tab.evaluate(()=>localStorage.getItem('keyAuth'));
            expect(JSON.parse(await redis.client.get('usr_'+current)).email).toBe(newEmail);
          }

          // Запись кода НЕ удалена из rep_users_email (для лимита писем), но погашена (used_at IS NOT NULL, code='')
          const consumedRows=await query.find0({
            sql:`SELECT code,used_at FROM rep_users_email WHERE lower(email)=lower($1) ORDER BY insdate DESC LIMIT 1`,
            params:[newEmail]
          });
          expect(consumedRows.length).toBe(1);
          expect(consumedRows[0].used_at).not.toBeNull();
          expect(consumedRows[0].code).toBe('');

          // Повторное использование того же кода невозможно
          const replayConfirm=await callPageApi(page1,'auth.userChangeEmail',[
            {funcName:'confirm',code:changeCode}
          ]);
          expect(replayConfirm?.data?.err).toBe(1);
        });
      }
    } finally {
      await cleanup(
        async ()=>ctx1b?.close(),
        async ()=>{
          if (temporaryAdmin2) {
            expect(await callPageApi(page1,'forms.admin.users.setRightChange',[false,IDS[2],ADMIN_RIGHT_ID])).toEqual({res:'ok'});
          }
        },
        async ()=>temporaryAdmin && revokeAdmin(),
        ()=>query.find0({
          sql:`DELETE FROM rep_users_email WHERE user_id=$1 AND purpose='change' AND lower(email)=lower($2)`,
          params:[IDS[1],newEmail]
        })
      );
    }
  });

  test('Защита Web Push от SSRF на живом API и экранирование HTML/XSS в таблице администрирования TableOLAP',async ()=>{
    const xssLogin=`secxss_${TIMESTAMP.toString(36)}`;
    const xssFio='Тест <img src=x onerror="window.__olapXss=1"> Безопасность';
    let temporaryAdmin=false;

    try {
      await openAppLoggedIn(page2,USERS[2]);

      await test.step('api.chat.setPwaSubscriptionUser отклоняет внутренние адреса, IPv6 loopback/mapped и служебные порты',async ()=>{
        const keys={p256dh:'BTestKey1234567890',auth:'AuthTest123456'};
        for (const badEndpoint of [
          'http://127.0.0.1:6379/push',
          'https://127.0.0.1/push',
          'https://localhost/push',
          'https://172.18.0.10:8025/push',
          'https://d-pg:5432/push',
          'https://[::1]/push',
          'https://[::ffff:127.0.0.1]/push',
          'https://push.example.com:5432/push'
        ]) {
          const res=await callPageApi(page2,'chat.setPwaSubscriptionUser',[{endpoint:badEndpoint,keys}]);
          expect(res,`SSRF endpoint ${badEndpoint} должен блокироваться`).toEqual({err:'srv.badPushSubscription'});
        }
      });

      await test.step('TableOLAP в /#/admin экранирует HTML-теги в ФИО и не исполняет встроенный обработчик',async ()=>{
        await query.find0({
          sql:`INSERT INTO rep_users (fio,login,password,email,status,hash)
               VALUES ($1,$2,'x',$3,4,md5(random()::text || clock_timestamp()::text))`,
          params:[xssFio,xssLogin,`${xssLogin}@example.com`]
        });
        temporaryAdmin=await openAdmin();
        await navigateToMenuItem(page1,'Администрирование',{exact:true});
        await expect(page1).toHaveURL(/#\/admin/);
        const table=page1.locator('table#tabUsers');
        await expect(table).toBeVisible({timeout:20_000});

        await page1.locator('#searchUserLogin').fill(xssLogin);
        await page1.locator('main').getByRole('button',{name:'Найти',exact:true}).click();

        const xssRow=table.locator('tr.tr_tab').filter({hasText:xssLogin});
        await expect(xssRow).toHaveCount(1,{timeout:15_000});
        await expect(xssRow).toContainText('<img src=x');
        await expect(table.locator('img[src="x"]')).toHaveCount(0);
        expect(await page1.evaluate(()=>(window as any).__olapXss)).toBeUndefined();
      });
    } finally {
      await cleanup(()=>cleanupUser(xssLogin),async ()=>temporaryAdmin && revokeAdmin());
    }
  });

  for (const action of ['блокировка','удаление'] as const) {
    test(`Администрирование: ${action} завершает обе сессии и отзывает подписки`,async ()=>{
      // Блокировка и удаление меняют профиль, права, hash и сессии. Общих пользователей не затрагиваем.
      const block=action==='блокировка';
      const login='secadm_'+Date.now().toString(36);
      const user={login,fio:(block)?'Блокировка Тест':'Удаление Тест',email:login+'@example.com',password:generateValidPassword()};
      const contexts:BrowserContext[]=[];
      let temporaryAdmin=false;
      try {
        temporaryAdmin=await openAdmin();
        for (const device of [301,302]) {
          contexts.push(await createUserContext(env.browser,device));
        }
        const first=await contexts[0].newPage();
        await loadGen(first);
        await registerAndLogin(first,user);
        const uid=Number((await getUserByLogin(user.login))?.user_id);
        expect(uid).toBeGreaterThan(0);
        await openAppFreshLogin(first,user);
        const second=await contexts[1].newPage();
        await loadGen(second);
        await logIn(second,user);
        const pages=[first,second];
        const keys=await Promise.all(pages.map(p=>p.evaluate(()=>localStorage.getItem('keyAuth'))));
        expect(new Set(keys).size).toBe(2);
        for (let i=0;i<pages.length;i++) {
          const fkey=(await pages[i].context().cookies()).find(c=>c.name==='fkey');
          expect(fkey?.value).toBeTruthy();
          expect(fkey?.value).not.toBe(keys[i]);
        }
        const sessions=await query.find0({
          sql:`SELECT a.id FROM rep_users_auth a
               JOIN rep_users_pwa_subscriptions p ON p.user_id=a.user_id AND p.endpoint=a.pwa_endpoint
               WHERE a.user_id=$1 AND a.state AND a.key_socket=ANY($2::text[])`,
          params:[uid,keys]
        });
        expect(sessions).toHaveLength(2);
        for (const key of keys) {
          expect(await redis.client.exists('usr_'+key)).toBe(1);
        }
        const res=(block)?
          await callPageApi(page1,'forms.admin.users.setUser',[{
            typeAction:'edit',user_id:uid,fio:user.fio,login:user.login,email:user.email,status:5
          }]):
          await callPageApi(page1,'forms.admin.users.delUser',[uid]);
        expect(res).toEqual({res:'ok'});
        expect(Number((await getUserByLogin(user.login))?.status)).toBe((block)?5:6);
        for (const page of pages) {
          await expect(page.locator('#user')).toBeVisible({timeout:20_000});
          expect(await page.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
          expect((await page.context().cookies()).some(c=>c.name==='fkey')).toBe(false);
        }
        for (const key of keys) {
          await expect.poll(()=>redis.client.exists('usr_'+key)).toBe(0);
        }
        const after=await query.find0({
          sql:`SELECT state,key_socket,pwa_endpoint FROM rep_users_auth WHERE id=ANY($1::numeric[])`,
          params:[sessions.map((row:any)=>row.id)]
        });
        expect(after).toEqual(pages.map(()=>({state:false,key_socket:null,pwa_endpoint:null})));
        expect(await query.find0({
          sql:'SELECT endpoint FROM rep_users_pwa_subscriptions WHERE user_id=$1',params:[uid]
        })).toEqual([]);
      } finally {
        await cleanup(
          ...contexts.map(ctx=>()=>ctx.close()),
          ()=>cleanupUser(user.login),
          async ()=>temporaryAdmin && revokeAdmin()
        );
      }
    });
  }
});
