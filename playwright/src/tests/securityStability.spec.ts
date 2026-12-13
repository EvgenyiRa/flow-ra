import {test,expect,BrowserContext,Page} from '@playwright/test';
import {
  generateValidPassword,
  getActivationCode,
  getUserByLogin,
  loadGen,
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
import {isLdapMode,LDAP_OFF_MESSAGE} from './utils/ldap';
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
  openAddContactModal,
  searchContactByLoginThrottled,
  addFoundContact,
  handleContactInvitation,
  openChatWithContact,
  openChatWithGroup,
  openChatInfoFromHeader,
  openUserInfoFromChatMsg,
  sendMessage,
  waitForIncomingMessage,
  goToContacts,
  closeModals,
  createGroup,
  addUserToGroup,
  handleGroupInvitation,
  joinGroupBySearch
} from './utils/contacts';
import query from '../db_apis/query';
import redis from '../services/redis';
import configs from '../configs/configs';

// ═══════════════════════════════════════════════════════════════════════════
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

// Вызов произвольного метода ws.api.<путь> в контексте открытой вкладки (тот же экземпляр ws.js, что у SPA)
async function callPageApi(page:Page,methodPath:string,args:any[]=[]):Promise<any> {
  return await page.evaluate(`(async ()=>{
    const code=await (await fetch('/src/system.js',{cache:'no-store'})).text();
    const m=code.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
    const ws=await import((m)?m[1]:'/src/ws.js');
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
    const code=await (await fetch('/src/system.js',{cache:'no-store'})).text();
    const m=code.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
    const ws=await import((m)?m[1]:'/src/ws.js');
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
  return await page.evaluate(`(async ()=>{
    const code=await (await fetch('/src/system.js',{cache:'no-store'})).text();
    const m=code.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
    const ws=await import((m)?m[1]:'/src/ws.js');
    return await ws.api.webRtc(${JSON.stringify(payload)});
  })()`);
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
  return await page.evaluate(async (p)=>{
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
}

test.describe.serial('Безопасность, сессии, приватность и целостность данных',()=>{
  let env:TestEnv;
  let context1:BrowserContext;
  let context2:BrowserContext;
  let context3:BrowserContext;
  let page1:Page;
  let page2:Page;
  let page3:Page;

  // Общие идентификаторы чатов между сценариями
  let chat12Id=0;
  let chat13Id=0;
  let chanPrivName='';
  let chanPrivId=0;

  test.beforeAll(async ()=>{
    env=await setupTestEnv({usersCount:3});
    [context1,context2,context3]=env.contexts;
    [page1,page2,page3]=env.pages;
    await registerTestUsers(env.pages,USERS,IDS);
  });

  test.afterAll(async ()=>{
    await teardownTestEnv(env,[USERS[1],USERS[2],USERS[3]]);
  });

  test('Миграции PostgreSQL 09–13: уникальность активных логинов/email, схема сессий и триггеры отзыва',async ()=>{
    await ensureAllConnections();

    await test.step('Проверка настроек пула соединений PostgreSQL (configs.database.pool)',async ()=>{
      expect(Number(configs?.database?.pool?.max)).toBeGreaterThanOrEqual(1);
      expect(Number(configs?.database?.pool?.idleTimeoutMillis)).toBeGreaterThanOrEqual(0);
    });

    await test.step('Проверка индексов ui_rep_users_active_login/email, новых таблиц и триггеров',async ()=>{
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
                 OR (table_name='rep_session_sync' AND column_name='revoked_keys')`,
        params:[]
      });
      expect(cols.length).toBe(6);

      const trgs=await query.find0({
        sql:`SELECT tgname FROM pg_trigger
              WHERE tgname IN ('queue_deleted_auth','queue_deleted_users')
                AND NOT tgisinternal`,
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
          sql:`DELETE FROM rep_users WHERE login=$1`,
          params:[dupTempLogin]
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
          sql:`INSERT INTO rep_users_auth (user_id,key_socket,state,insdate)
               VALUES ($1,$2,true,CURRENT_TIMESTAMP)`,
          params:[tempUid,fakeKey]
        });
        await redis.client.set(`usr_${fakeKey}`,JSON.stringify({id:tempUid,fio:'Тест Триггера'}),{EX:300});

        // Удаляем пользователя до удаления журнала: триггер queue_deleted_users обязан зафиксировать fakeKey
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
    await openAppLoggedIn(page1,USERS[1]);
    await openAppLoggedIn(page2,USERS[2]);
    await openAppLoggedIn(page3,USERS[3]);

    await test.step('Создание двух отдельных личных чатов: User1<->User2 и User1<->User3',async ()=>{
      await openAddContactModal(page1);
      await searchContactByLoginThrottled(page1,USERS[2].login);
      await addFoundContact(page1);
      await handleContactInvitation(page2,'accept');

      await openAddContactModal(page1);
      await searchContactByLoginThrottled(page1,USERS[3].login);
      await addFoundContact(page1);
      await handleContactInvitation(page3,'accept');

      const rows12=await query.find0({
        sql:`SELECT g.id FROM chat_groups g
               JOIN chat_groups_members m1 ON m1.chat_groups_id=g.id AND m1.user_id=$1
               JOIN chat_groups_members m2 ON m2.chat_groups_id=g.id AND m2.user_id=$2
              WHERE g.type=1 AND g.status=1 LIMIT 1`,
        params:[IDS[1],IDS[2]]
      });
      const rows13=await query.find0({
        sql:`SELECT g.id FROM chat_groups g
               JOIN chat_groups_members m1 ON m1.chat_groups_id=g.id AND m1.user_id=$1
               JOIN chat_groups_members m2 ON m2.chat_groups_id=g.id AND m2.user_id=$2
              WHERE g.type=1 AND g.status=1 LIMIT 1`,
        params:[IDS[1],IDS[3]]
      });
      expect(rows12.length).toBe(1);
      expect(rows13.length).toBe(1);
      chat12Id=Number(rows12[0].id);
      chat13Id=Number(rows13[0].id);
    });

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
      await callPageWebRtc(page2,{
        type:'chatSendMsgReact',
        params:{groupId:chat12Id,edit:foreignMsgId,react:'👍'}
      });
      await callPageWebRtc(page1,{
        type:'chatSendMsgReact',
        params:{groupId:chat12Id,edit:foreignMsgId,react:'👍'}
      });
      await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:foreignMsgId,type:1,txt:'Подмена текста'}
      });
      await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:foreignMsgId,isDel:1}
      });
      await callPageWebRtc(page1,{
        type:'chatDelMsgs',
        params:{groupId:chat12Id,msgIds:[foreignMsgId]}
      });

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
        expect(badRes?.id,`Невалидная геометка ${badPayload} не должна сохраняться`).toBeUndefined();
      }

      const goodRes=await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:0,type:7,txt:JSON.stringify({p:[55.7558,37.6173],t:'Кремль'})}
      });
      expect(typeof goodRes?.id).toBe('number');
    });

    await test.step('Участник группы со статусом 6 (приглашён в админы) сохраняет права писать, реагировать и получать рассылку',async ()=>{
      const grp6Name=`Группа статус6 ${TIMESTAMP}`;
      await createGroup(page1,grp6Name,'','group',true);
      await addUserToGroup(page1,grp6Name,USERS[2].fio);
      await handleGroupInvitation(page2,'accept');

      const grp6=await getChatGroupByName(grp6Name);
      expect(grp6).not.toBeNull();
      const grp6Id=Number(grp6!.id);

      // Приглашаем User2 в администраторы через API (не отвечая на модалку), чтобы его статус в группе стал 6
      const invRes=await callPageWebRtc(page1,{
        type:'chatGroupAdminsAdd',
        params:{chatGroupsId:grp6Id,users:[IDS[2]]}
      });
      expect(invRes?.ok).toBe(true);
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
      await callPageWebRtc(page2,{
        type:'chatSendMsgTxt',
        params:{groupId:grp6Id,edit:send6.id,type:1,txt:editedTxt6}
      });
      const react6=await callPageWebRtc(page1,{
        type:'chatSendMsgReact',
        params:{groupId:grp6Id,edit:send6.id,react:'👍'}
      });
      expect(react6?.res).toBe(1);

      // User1 пишет в группу — User2 при статусе 6 получает живую WS-рассылку
      await openChatWithGroup(page2,grp6Name);
      await openChatWithGroup(page1,grp6Name);
      const broadcastTo6=`Рассылка для статуса 6 ${Date.now()}`;
      await sendMessage(page1,broadcastTo6);
      await waitForIncomingMessage(page2,broadcastTo6);

      // Отзываем приглашение в админы -> статус возвращается в 1
      await callPageWebRtc(page1,{
        type:'chatGroupAdminsDel',
        params:{chatGroupsId:grp6Id,users:[IDS[2]]}
      });
      await closeModals(page2);
      expect(Number((await getGroupMember(grp6Id,IDS[2]!))?.status)).toBe(1);
    });
  });

  test('Телефон в ContactsView, скрытие email/телефона подписчиков канала и живая смена роли chatBroadcastGroupRole',async ()=>{
    const phone1='+79991112233';
    const phone2='+79994445566';
    chanPrivName=`Канал приватность ${TIMESTAMP}`;
    const chanSysname=`secch${TIMESTAMP.toString(36)}`.slice(0,18);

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

    await test.step('Создание публичного канала: User3 вступает обычным подписчиком (не состоит в контактах с User1/User2)',async ()=>{
      await createGroup(page1,chanPrivName,chanSysname,'channel',false);
      const chanRow=await getChatGroupByName(chanPrivName);
      expect(chanRow).not.toBeNull();
      chanPrivId=Number(chanRow!.id);

      // Сбрасываем лимит поиска групп перед поиском канала на page3
      await redis.client.del(`searchContacts${IDS[3]}`);
      await joinGroupBySearch(page3,chanSysname,chanPrivName,'channel');

      // В карточке самого канала (isGroup: true) строка "Телефон:" не должна выводиться
      await openChatWithGroup(page1,chanPrivName);
      const groupModal=await openChatInfoFromHeader(page1,chanPrivName,true);
      await expect(groupModal).not.toContainText('Телефон:');
      await closeModals(page1);
    });

    let chanMsgText='';
    let chanMsgId=0;
    await test.step('Обычный подписчик канала не видит чужие email и телефон ни в API, ни в поиске по email, ни в карточке сообщения',async ()=>{
      // Удаляем прямой контакт User1-User3, чтобы User3 и User1 связывал ТОЛЬКО канал
      await callPageWebRtc(page1,{
        type:'chatContactDel',
        params:{chatGroupsId:chat13Id}
      });
      await closeModals(page3);

      await openChatWithGroup(page3,chanPrivName);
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

      // 2. Поиск по части скрытого email через filterObj не раскрывает участника
      const filteredByEmail=await callPageApi(page3,'chat.getGroupMembers',[
        {groupId:chanPrivId},
        1,
        50,
        {email:{filterVal:USERS[1].email.slice(0,5)}}
      ]);
      expect(filteredByEmail.rows).toEqual([]);

      // 3. getGroupAdmins, getGroupMembersByMsgs и getUsersInvitation также скрывают email и phone
      const adminsRes=await callPageApi(page3,'chat.getGroupAdmins',[{groupId:chanPrivId},1,50,{}]);
      const u1InAdmins=adminsRes.rows.find((r:any)=>Number(r.id)===IDS[1]);
      expect(u1InAdmins?.email).toBeNull();
      expect(u1InAdmins?.phone).toBeNull();

      const byMsgsRes=await callPageApi(page3,'chat.getGroupMembersByMsgs',[chanPrivId,[chanMsgId]]);
      const u1ByMsg=byMsgsRes.find((r:any)=>Number(r.id)===IDS[1]);
      expect(u1ByMsg?.email).toBeNull();
      expect(u1ByMsg?.phone).toBeNull();

      const invUsers=await callPageApi(page3,'chat.getUsersInvitation',[]);
      if (Array.isArray(invUsers)) {
        const u1Inv=invUsers.find((r:any)=>Number(r.id)===IDS[1]);
        if (u1Inv) {
          expect(u1Inv.email).toBeNull();
          expect(u1Inv.phone).toBeNull();
        }
      }

      // 4. В UI карточка автора поста на page3 не содержит ни email, ни телефон User1
      const cardReader=await openUserInfoFromChatMsg(page3,chanMsgText,USERS[1].fio);
      await expect(cardReader).not.toContainText(USERS[1].email);
      await expect(cardReader).not.toContainText(phone1);
      await closeModals(page3);
    });

    await test.step('Назначение и снятие администратора канала: chatBroadcastGroupRole обновляет UI и видимость email/phone на лету',async ()=>{
      // Назначаем User3 администратором канала
      await callPageWebRtc(page1,{
        type:'chatGroupAdminsAdd',
        params:{chatGroupsId:chanPrivId,users:[IDS[3]]}
      });
      await closeModals(page3);
      const agreeRes=await callPageWebRtc(page3,{
        type:'chatGroupAdminAgreement',
        params:{chatGroupsId:chanPrivId,agree:1}
      });
      expect(agreeRes?.ok).toBe(true);
      expect((await getGroupAdmin(chanPrivId,IDS[3]!))?.status).toBe(1);

      // Открываем канал заново/проверяем появление поля ввода и раскрытие email/телефона для админа
      await openChatWithGroup(page3,chanPrivName);
      await expect(page3.locator('#chat-input')).toBeVisible({timeout:15_000});

      const membersAsAdmin=await callPageApi(page3,'chat.getGroupMembers',[{groupId:chanPrivId},1,50,{}]);
      const u1ForAdmin=membersAsAdmin.rows.find((r:any)=>Number(r.id)===IDS[1]);
      expect(u1ForAdmin?.email).toBe(USERS[1].email.toLowerCase());
      expect(u1ForAdmin?.phone).toBe(phone1);

      const cardAsAdmin=await openUserInfoFromChatMsg(page3,chanMsgText,USERS[1].fio);
      await expect(cardAsAdmin).toContainText(USERS[1].email.toLowerCase());
      await expect(cardAsAdmin).toContainText(phone1);
      await closeModals(page3);

      // Снимаем полномочия администратора у User3 при открытом чате канала:
      // chatBroadcastGroupRole обязан скрыть #chat-input и перемонтировать таблицу без старого кэша email/phone
      const delAdmRes=await callPageWebRtc(page1,{
        type:'chatGroupAdminsDel',
        params:{chatGroupsId:chanPrivId,users:[IDS[3]]}
      });
      expect(delAdmRes?.ok).toBe(true);
      await expect(page3.locator('#chat-input')).toHaveCount(0,{timeout:15_000});
      await closeModals(page3);

      const cardAfterDemote=await openUserInfoFromChatMsg(page3,chanMsgText,USERS[1].fio);
      await expect(cardAfterDemote).not.toContainText(USERS[1].email.toLowerCase());
      await expect(cardAfterDemote).not.toContainText(phone1);
      await closeModals(page3);
    });
  });

  test('Приватная группа: запрет самодобавления без sysname, запрет wildcard-поиска и превью только главного фото',async ()=>{
    const privGrpName=`Приватная фото ${TIMESTAMP}`;
    await createGroup(page1,privGrpName,'','group',true);
    const grpRow=await getChatGroupByName(privGrpName);
    expect(grpRow).not.toBeNull();
    const privGrpId=Number(grpRow!.id);
    const privSysname=String(grpRow!.sysname);
    expect(privSysname.length).toBeGreaterThan(4);

    let secondaryPhotoId=0;
    let mainPhotoId=0;

    await test.step('Загрузка 3 фотографий группы, удаление одной (проверка пути delPhotoGroup) и выбор главного фото',async ()=>{
      const up1=await uploadGroupPhotoHttp(page1,privGrpId,VALID_PNG_BYTES);
      const up2=await uploadGroupPhotoHttp(page1,privGrpId,VALID_PNG_BYTES);
      const up3=await uploadGroupPhotoHttp(page1,privGrpId,VALID_PNG_BYTES);
      expect(up1.status).toBe(200);
      expect(up2.status).toBe(200);
      expect(up3.status).toBe(200);

      // Удаляем третье фото через chat.delPhotoGroup (проверяет исправленный путь groupphoto/<groupId>/<photoId>)
      const delRes=await callPageApi(page1,'chat.delPhotoGroup',[up3.photoId]);
      expect(delRes?.ok).toBe(true);

      secondaryPhotoId=up1.photoId;
      mainPhotoId=up2.photoId;
      const genRes=await callPageApi(page1,'chat.setGenCurrentPhotoGroup',[mainPhotoId]);
      expect(genRes?.ok).toBe(true);
      expect(genRes?.photo?.[0]).toBe(mainPhotoId);
    });

    await test.step('Посторонний User3 не может вступить по ID без sysname, не читает описание и фото, не ищет по %',async ()=>{
      await callPageWebRtc(page3,{
        type:'chatGroupMembersAdd',
        params:{chatGroupsId:privGrpId,users:[IDS[3]]}
      });
      await callPageWebRtc(page3,{
        type:'chatGroupMembersAdd',
        params:{chatGroupsId:privGrpId,users:[IDS[3]],sysname:'wrong_secret_sysname'}
      });
      expect(await getGroupMember(privGrpId,IDS[3]!)).toBeNull();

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
      expect(postStatuses.sec,'Второстепенные фото приватной группы должны оставаться закрытыми (404)').toBe(404);
    });
  });

  test('Загрузка файлов /files/set: фильтрация опасных типов, билеты chat_pending_uploads, очистка сирот и очистка подписи',async ()=>{
    await test.step('Метод chat.registerUpload скрыт от браузера, а подписчик канала не может загружать файлы в канал',async ()=>{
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
      expect(stolenByUser2?.id).toBeUndefined();

      // Сам User1 не может прикрепить ticket в другой чат (chanPrivId)
      const wrongGroup=await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chanPrivId,edit:0,type:6,txt:JSON.stringify({redisKey:ticket,txt:'Другой чат'})}
      });
      expect(wrongGroup?.id).toBeUndefined();

      // Штатная публикация в свой чат атомарно погашает запись из chat_pending_uploads
      const sendOk=await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:0,type:6,txt:JSON.stringify({redisKey:ticket,txt:'Подпись до очистки'})}
      });
      expect(typeof sendOk?.id).toBe('number');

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
      expect(replay?.id).toBeUndefined();

      // Редактирование сообщения с файлом: очистка подписи до пустой строки '' сохраняет список файлов
      await callPageWebRtc(page1,{
        type:'chatSendMsgTxt',
        params:{groupId:chat12Id,edit:sendOk.id,type:1,txt:''}
      });
      const editedRow=await getChatMsgById(sendOk.id);
      const editedJson=JSON.parse(editedRow!.txt);
      expect(editedJson.txt).toBe('');
      expect(Array.isArray(editedJson.files)).toBe(true);
      expect(editedJson.files[0]?.n).toBe('valid_doc.txt');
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
      },{timeout:15_000,intervals:[500,1000,2000]}).toBe(0);
    });
  });

  test('Глубокая история чата: getMsgs с targetId (<=60 по возрастанию, next=1), разрыв gapBefore в UI и delMsgsStateUser',async ()=>{
    // Открываем другой чат на page2 на время пакетной вставки, чтобы сообщения оставались непрочитанными
    await openChatWithGroup(page2,chanPrivName).catch(async ()=>{
      await goToContacts(page2);
    });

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
               INSERT INTO chat_msgs_state (msg_id,user_id,chat_groups_id,state)
               SELECT id,$4,$1,1 FROM ins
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
      const res=await callPageApi(page2,'chat.getMsgs',[{groupId:chat12Id,lastId,targetId}]);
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
      await page2.reload();
      await expect(page2.locator('.pro-sidebar')).toBeVisible({timeout:20_000});
      await openChatWithContact(page2,USERS[1].fio);
      await expect(page2.locator('table#chatMessages')).toBeVisible({timeout:15_000});

      // Нажимаем на счётчик непрочитанных возле контакта User1 в боковой панели -> «Перейти к первому непрочитанному»
      const contactRow=page2.locator('table#aside-contacts tr').filter({hasText:USERS[1].fio}).first();
      const badge=contactRow.locator('.unread-badge').first();
      await expect(badge).toBeVisible({timeout:15_000});
      await badge.click();

      const unreadModal=page2.locator('.modal.show').filter({hasText:'Перейти к первому непрочитанному'}).last();
      await expect(unreadModal).toBeVisible({timeout:10_000});
      await unreadModal.getByRole('button',{name:'Перейти к первому непрочитанному'}).click();

      // Первое непрочитанное сообщение (#001) появилось в таблице, а ниже окна — кнопка разрыва gapBefore
      await expect(
        page2.locator('table#chatMessages .chat-message').filter({hasText:`${batchTag} #001`}).first()
      ).toBeVisible({timeout:15_000});

      const gapButtons=page2.locator('table#chatMessages div.prevMsg button').filter({hasText:'Загрузить ещё'});
      // Первая кнопка вверху может относиться к маркеру начала истории (id=-1), последняя — именно разрыв gapBefore внутри ленты
      await expect(gapButtons.last()).toBeVisible({timeout:10_000});
      await gapButtons.last().click();

      await expect(
        page2.locator('table#chatMessages .chat-message').filter({hasText:`${batchTag} #065`}).first()
      ).toBeVisible({timeout:15_000});

      // Проверяем отсутствие дублей data-msgid после слияния mergeChatRows
      const msgIdsDom=await page2.locator('table#chatMessages .chat-message[data-msgid]').evaluateAll(
        (els)=>els.map((e)=>Number((e as HTMLElement).dataset.msgid))
      );
      expect(new Set(msgIdsDom).size,'В ленте сообщений не должно быть дублирующихся data-msgid').toBe(msgIdsDom.length);

      // Помечаем оставшиеся непрочитанные одним вызовом delMsgsStateUser([]) и проверяем cntRead / lastReadId
      const readAll=await callPageApi(page2,'chat.delMsgsStateUser',[chat12Id,[]]);
      expect(readAll?.ok).toBe(true);
      expect(readAll?.cntMsg).toBe(0);
      expect(typeof readAll?.cntRead).toBe('number');
      expect(Number(readAll?.lastReadId)).toBeGreaterThanOrEqual(insertedIds[94]);
    });
  });

  test('Сессии, cookie fkey, выход одного устройства, живая синхронизация прав, смена пароля и коды смены email',async ()=>{
    let ctx1b:BrowserContext|null=null;
    const origEmail1=USERS[1].email;
    const hadAdminBefore=(await query.find0({
      sql:`SELECT 1 FROM rep_users_rights WHERE user_id=$1 AND right_id=$2`,
      params:[IDS[1],ADMIN_RIGHT_ID]
    })).length>0;

    try {
      await openAppLoggedIn(page1,USERS[1]);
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

        // Первое устройство page1 продолжает работать
        const selfContacts=await callPageApi(page1,'chat.getContacts',[]);
        expect(Array.isArray(selfContacts)).toBe(true);
      });

      await test.step('Живая выдача и отзыв права Admin через setRightChange обновляет активную сессию без перелогина + защита права 1004',async ()=>{
        // Не-админ User2 не имеет доступа к getCountLogin / getCountEmail
        expect(await callPageApi(page2,'forms.admin.users.getCountLogin',['add',USERS[1].login,0])).toEqual([]);
        expect(await callPageApi(page2,'forms.admin.users.getCountEmail',['add',USERS[1].email,0])).toEqual([]);

        if (!hadAdminBefore) {
          await query.find0({
            sql:`INSERT INTO rep_users_rights (user_id,right_id) VALUES ($1,$2)`,
            params:[IDS[1],ADMIN_RIGHT_ID]
          });
        }
        await openAppFreshLogin(page1,USERS[1]);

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
        const grantRes=await callPageApi(page1,'forms.admin.users.setRightChange',[true,IDS[2],ADMIN_RIGHT_ID]);
        expect(grantRes).toEqual({res:'ok'});

        const countWhenAdmin=await callPageApi(page2,'forms.admin.users.getCountLogin',['add',USERS[1].login,0]);
        expect(Number(countWhenAdmin?.[0]?.COUNT)).toBe(1);

        // Отзываем право Admin у User2: доступ на живой сессии page2 пропадает мгновенно без перелогина
        const revokeRes=await callPageApi(page1,'forms.admin.users.setRightChange',[false,IDS[2],ADMIN_RIGHT_ID]);
        expect(revokeRes).toEqual({res:'ok'});

        const countAfterRevoke=await callPageApi(page2,'forms.admin.users.getCountLogin',['add',USERS[1].login,0]);
        expect(countAfterRevoke).toEqual([]);
      });

      if (isLdapMode()) {
        await test.step('Режим LDAP: изменение ФИО, логина, email и пароля в приложении заблокировано',async ()=>{
          const fioRes=await callPageApi(page1,'auth.saveUserAttr',['fio','Попытка Смены']);
          expect(fioRes?.err).toBe(LDAP_OFF_MESSAGE);
          const loginRes=await callPageApi(page1,'auth.saveUserAttr',['login',`ldp_${TIMESTAMP.toString(36)}`]);
          expect(loginRes?.err).toBe(LDAP_OFF_MESSAGE);
          const emailRes=await callPageApi(page1,'auth.saveUserAttr',['email',{email:`ldp_${TIMESTAMP}@example.com`,pwd:'any'}]);
          expect(emailRes?.err).toBe(LDAP_OFF_MESSAGE);
          const confirmRes=await callPageApi(page1,'auth.userChangeEmail',[{funcName:'confirm',code:'123456'}]);
          expect(confirmRes?.data?.txt).toBe(LDAP_OFF_MESSAGE);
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

          const beforeUser=await getUserByLogin(USERS[1].login);
          const hashBefore=String(beforeUser!.hash);
          const newPwd=generateValidPassword();

          const updRes=await callPageApi(page1,'auth.updPwd',[USERS[1].password,newPwd]);
          expect(updRes?.r).toBe(1);
          USERS[1].password=newPwd;

          const afterUser=await getUserByLogin(USERS[1].login);
          expect(String(afterUser!.hash)).not.toBe(hashBefore);

          // Второе устройство принудительно выбито (Auth revoked) на экран логина, а page1 остаётся в системе
          await expect(page1b.locator('#user')).toBeVisible({timeout:20_000});
          expect(await page1b.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
          await expect(page1.locator('.pro-sidebar')).toBeVisible();
        });

        await test.step('Смена email: привязка кода к purpose="change" и auth_id текущей сессии, сохранение used_at после погашения',async ()=>{
          const page1b=ctx1b!.pages()[0];
          await loadGen(page1b);
          await logIn(page1b,USERS[1]);

          const newEmail=`sec1_upd_${TIMESTAMP}@example.com`;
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
          expect(codeRows[0].auth_id).not.toBeNull();
          expect(codeRows[0].used_at).toBeNull();

          const changeCode=await getActivationCode(newEmail,'change');
          expect(changeCode).toBeTruthy();

          // Попытка подтвердить этот код с другого устройства (другой authId того же пользователя) отклоняется
          const wrongSessionConfirm=await callPageApi(page1b,'auth.userChangeEmail',[
            {funcName:'confirm',code:changeCode}
          ]);
          expect(wrongSessionConfirm?.data?.err).toBe(1);

          // Подтверждение из исходной сессии page1 проходит успешно
          const okConfirm=await callPageApi(page1,'auth.userChangeEmail',[
            {funcName:'confirm',code:changeCode}
          ]);
          expect(okConfirm?.data?.err).toBe(0);
          USERS[1].email=newEmail;

          const updatedUser=await getUserByLogin(USERS[1].login);
          expect(updatedUser?.email).toBe(newEmail.toLowerCase());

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
      if (ctx1b) {
        await ctx1b.close().catch(()=>{});
      }
      if (!hadAdminBefore) {
        await query.find0({
          sql:`DELETE FROM rep_users_rights WHERE user_id=$1 AND right_id=$2`,
          params:[IDS[1],ADMIN_RIGHT_ID]
        }).catch(()=>{});
      }
      await query.find0({
        sql:`DELETE FROM rep_users_rights WHERE user_id=$1 AND right_id=$2`,
        params:[IDS[2],ADMIN_RIGHT_ID]
      }).catch(()=>{});
      await query.find0({
        sql:`DELETE FROM rep_users_email WHERE lower(email)=lower($1)`,
        params:[origEmail1]
      }).catch(()=>{});
    }
  });

  test('Защита Web Push от SSRF на живом API и экранирование HTML/XSS в таблице администрирования TableOLAP',async ()=>{
    const xssLogin=`secxss_${TIMESTAMP.toString(36)}`;
    const xssFio='Тест <img src=x onerror="window.__olapXss=1"> Безопасность';
    const hadAdmin=(await query.find0({
      sql:`SELECT 1 FROM rep_users_rights WHERE user_id=$1 AND right_id=$2`,
      params:[IDS[1],ADMIN_RIGHT_ID]
    })).length>0;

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
        if (!hadAdmin) {
          await query.find0({
            sql:`INSERT INTO rep_users_rights (user_id,right_id) VALUES ($1,$2)`,
            params:[IDS[1],ADMIN_RIGHT_ID]
          });
        }

        await openAppFreshLogin(page1,USERS[1]);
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
      await cleanupUser(xssLogin).catch(()=>{});
      if (!hadAdmin) {
        await query.find0({
          sql:`DELETE FROM rep_users_rights WHERE user_id=$1 AND right_id=$2`,
          params:[IDS[1],ADMIN_RIGHT_ID]
        }).catch(()=>{});
      }
    }
  });
});
