import {test,expect,Locator,Page} from '@playwright/test';
import {
  loadGen,
  blurPage,
  focusPage,
  logIn,
  navigateToMenuItem,
  ensureAllConnections
} from './utils/helpers';
import {
  TestEnv,
  makeTestUsers,
  setupTestEnv,
  teardownTestEnv,
  registerTestUsers,
  openAppLoggedIn,
  openAppFreshLogin,
  clearImitatedPushes,
  expectImitatedPush,
  getImitatedPushes,
  createUserContext
} from './utils/testEnv';
import {
  goToContacts,
  openChatWithContact,
  expectBackgroundMessage,
  sendMessage,
  waitForIncomingMessage
} from './utils/contacts';
import query from '../db_apis/query';
import redis from '../services/redis';
import {runIsolated} from './utils/isolatedModule';

// E2E-проверка 6 доработок:
// 1) Криптографическая привязка сессии к браузеру (ECDSA P-256, IndexedDB extractable:false, challenge-response, смена IP, кража keyAuth)
// 2) Автоматическая синхронизация сообщений и контактов после переподключения
// 3) Проверка соединения сразу после возвращения в приложение (visibilitychange/focus) и восстановления сети (online)
// 4) Срок авторизации 30 дней с продлением и отзывом сессий в Настройках
// 5) Индикатор «Нет соединения» / «Подключение…»
// 6) Офлайн-загрузка интерфейса PWA (Service Worker cache)

const TIMESTAMP=Date.now();
const USERS=makeTestUsers('ses',[
  'Сессия Первый',
  'Сессия Второй',
  'Сессия Третий'
],TIMESTAMP);
const IDS:{1?:number;2?:number;3?:number}={};

let env:TestEnv;
let page1:Page;
let page2:Page;
let chat12Id=0;

// Используем те же экземпляры модулей, что и приложение, включая параметры версии Vite.
const loadWs=`
    const code=await (await fetch('/src/system.js')).text();
    const m=code.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
    const ws=await import((m)?m[1]:'/src/ws.js');
`;

async function callPageApi(page:Page,method:string,args:any[]=[]):Promise<any> {
  return await page.evaluate(`(async()=>{
    ${loadWs}
    const fn=ws.apiStr[${JSON.stringify(method)}];
    if (typeof fn!=='function') throw new Error('Нет метода '+${JSON.stringify(method)});
    return await fn(...${JSON.stringify(args)});
  })()`);
}

// Останавливаем только таймер, который приложение ставит внутри настоящего
// IntersectionObserver при появлении заданного сообщения. Сеть и рендер продолжают работать.
async function holdPendingRead(page:Page,groupId:number,text:string) {
  type ChatApi={delMsgsStateUser:(gid:number,ids:number[])=>Promise<unknown>};
  const chat=await page.evaluateHandle<ChatApi>(`(async()=>{${loadWs} return ws.api.chat;})()`);
  try {
    return await page.evaluateHandle(({api,groupId,text})=>{
      const originalRead=api.delMsgsStateUser;
      const reads:number[][]=[];
      let flush:(()=>unknown)|undefined;
      let scheduled=0;
      const Observer=window.IntersectionObserver;
      // Держим обёртку до restore(): отложенный markVisibleMessages() после getMsgs/afterLoadRows
      // иначе пересоздал бы нативный IntersectionObserver и потерял перехват таймера.
      class ReadObserver extends Observer {
        constructor(callback:IntersectionObserverCallback,options?:IntersectionObserverInit) {
          super((entries,observer)=>{
            const incoming=(window.IntersectionObserver===ReadObserver) && entries.some(e=>
              (e.intersectionRatio>0) && (e.target.matches('#chatMessages .chat-message[data-msgid]')) &&
              (e.target.textContent?.includes(text))
            );
            if (!incoming) {
              return callback(entries,observer);
            }
            const schedule=window.setTimeout;
            try {
              window.setTimeout=((fn:TimerHandler,ms:number,...args:any[])=>{
                if ((ms===1000) && (typeof fn==='function')) {
                  // Chat отменяет предыдущий таймер и ставит новый при повторном
                  // появлении строки. Удерживаем только последний обработчик.
                  flush=()=>fn(...args);
                  scheduled++;
                  return -1;
                }
                return schedule(fn,ms,...args);
              }) as typeof window.setTimeout;
              callback(entries,observer);
            } finally {
              window.setTimeout=schedule;
            }
          },options);
        }
      }
      const restore=()=>{
        window.IntersectionObserver=Observer;
        api.delMsgsStateUser=originalRead;
      };
      try {
        window.IntersectionObserver=ReadObserver;
        api.delMsgsStateUser=(gid:number,ids:number[])=>{
          if (gid===groupId) {
            reads.push(ids);
          }
          return originalRead(gid,ids);
        };
        document.dispatchEvent(new Event('visibilitychange'));
      } catch (err) {
        restore();
        throw err;
      }
      return {
        scheduled:()=>scheduled,
        run:async ()=>{
          if (!flush) {
            throw new Error('Таймер автопрочтения не установлен');
          }
          // Отправка может ждать ответа на предыдущий запрос этого чата.
          await flush();
          return reads;
        },
        restore
      };
    },{api:chat,groupId,text});
  } finally {
    await chat.dispose();
  }
}

// Загрузка должна завершиться для всех модулей стартовой страницы, включая импорты Vite.
async function waitForOfflineShell(page:Page) {
  await expect.poll(()=>page.evaluate(async ()=>{
    if (!navigator.serviceWorker?.controller) {
      return false;
    }
    const names=await caches.keys();
    const shellName=names.find(name=>name.startsWith('flow-ra-shell-v2-'));
    if (!shellName) {
      return false;
    }
    const shell=await caches.open(shellName);
    if (!(await shell.match('/index.html',{ignoreVary:true}))) {
      return false;
    }
    const modules=performance.getEntriesByType('resource').filter(entry=>{
      const u=new URL(entry.name);
      return (u.origin===location.origin) && (['script','link'].includes((entry as PerformanceResourceTiming).initiatorType))
        && (/^\/(?:assets|src|@vite|@fs|@id|node_modules)\//.test(u.pathname));
    });
    const stored=new Set((await shell.keys()).map(req=>req.url));
    if (names.includes('flow-ra-runtime-v2-dev')) {
      for (const req of await (await caches.open('flow-ra-runtime-v2-dev')).keys()) {
        stored.add(req.url);
      }
    }
    return (modules.length>0) && modules.every(entry=>stored.has(entry.name));
  }),{timeout:35_000}).toBe(true);
}

// Гарантированный личный чат между User1 и User2 в БД
async function ensureContactPair(u1:number,u2:number):Promise<number> {
  const name=`${Math.max(u1,u2)}_${Math.min(u1,u2)}`;
  const existing=await query.find0({
    sql:'SELECT id FROM chat_groups WHERE type=1 AND name=$1 LIMIT 1',
    params:[name]
  });
  if (existing.length>0) {
    return Number(existing[0].id);
  }
  const created=await query.find0({
    sql:`INSERT INTO chat_groups (name,insdate,type,status,creator_id)
         VALUES ($1,CURRENT_TIMESTAMP,1,1,$2) RETURNING id`,
    params:[name,u1]
  });
  const gid=Number(created[0].id);
  await query.find0({
    sql:`INSERT INTO chat_groups_members (chat_groups_id,user_id,insdate,creator_id)
         VALUES ($1,$2,CURRENT_TIMESTAMP,$2),($1,$3,CURRENT_TIMESTAMP,$2)
         ON CONFLICT DO NOTHING`,
    params:[gid,u1,u2]
  });
  return gid;
}

test.describe.serial('Криптопривязка сессий, 30 дней с отзывом, синхронизация и офлайн PWA',()=>{
  test.beforeAll(async ()=>{
    env=await setupTestEnv({usersCount:3});
    [page1,page2]=env.pages;
    await registerTestUsers(env.pages,USERS,IDS);
    chat12Id=await ensureContactPair(IDS[1]!,IDS[2]!);
  });

  test.afterAll(async ()=>{
    if (chat12Id>0) {
      await query.find0({sql:'DELETE FROM chat_msgs_state WHERE msg_id IN (SELECT id FROM chat_msgs WHERE chat_groups_id=$1)',params:[chat12Id]}).catch(()=>{});
      await query.find0({sql:'DELETE FROM chat_msgs WHERE chat_groups_id=$1',params:[chat12Id]}).catch(()=>{});
      await query.find0({sql:'DELETE FROM chat_groups_members WHERE chat_groups_id=$1',params:[chat12Id]}).catch(()=>{});
      await query.find0({sql:'DELETE FROM chat_groups WHERE id=$1',params:[chat12Id]}).catch(()=>{});
    }
    await teardownTestEnv(env,[USERS[1],USERS[2],USERS[3]]);
  });

  test('1. Криптографическая привязка сессии: ECDSA P-256 extractable:false, challenge-response при смене IP и запрет кражи keyAuth',async ()=>{
    await ensureAllConnections();
    await openAppFreshLogin(page1,USERS[1]);

    const keyAuth=await page1.evaluate(()=>localStorage.getItem('keyAuth'));
    expect(keyAuth).toBeTruthy();

    await test.step('Закрытый ключ ECDSA P-256 хранится в IndexedDB с extractable: false, открытый привязан к сессии на сервере',async ()=>{
      const idbCheck=await page1.evaluate(async (k)=>{
        const db=await new Promise<IDBDatabase>((resolve,reject)=>{
          const req=indexedDB.open('flow-ra-session',1);
          req.onsuccess=()=>resolve(req.result);
          req.onerror=()=>reject(req.error);
        });
        try {
          const rec=await new Promise<any>((resolve,reject)=>{
            const tx=db.transaction('keys','readonly');
            const req=tx.objectStore('keys').get(k!);
            req.onsuccess=()=>resolve(req.result);
            req.onerror=()=>reject(req.error);
          });
          let exportFailed=false;
          try {
            await crypto.subtle.exportKey('pkcs8',rec.privateKey);
          } catch (err) {
            exportFailed=true;
          }
          return {
            hasKey:Boolean(rec?.privateKey),
            extractable:rec?.privateKey?.extractable,
            algoName:rec?.privateKey?.algorithm?.name,
            namedCurve:rec?.privateKey?.algorithm?.namedCurve,
            exportFailed
          };
        } finally {
          db.close();
        }
      },keyAuth);

      expect(idbCheck).toEqual({
        hasKey:true,
        extractable:false,
        algoName:'ECDSA',
        namedCurve:'P-256',
        exportFailed:true
      });

      const dbRows=await query.find0({
        sql:'SELECT pub_key,expires_at,last_active,user_agent FROM rep_users_auth WHERE key_socket=$1',
        params:[keyAuth]
      });
      expect(dbRows).toHaveLength(1);
      expect(typeof dbRows[0].pub_key).toBe('string');
      expect(dbRows[0].pub_key.length).toBeGreaterThanOrEqual(80);
      expect(dbRows[0].expires_at).not.toBeNull();
      expect(dbRows[0].last_active).not.toBeNull();

      const redisRaw=await redis.client.get('usr_'+keyAuth);
      expect(redisRaw).toBeTruthy();
      expect(JSON.parse(redisRaw!).pubKey).toBe(dbRows[0].pub_key);
    });

    await test.step('Переподключение после смены IP (Wi-Fi/мобильная сеть/VPN) проходит автоматически через authChallenge',async ()=>{
      // Имитируем смену IP клиента (в БД и Redis записан прежний внешний адрес)
      const redisRaw=await redis.client.get('usr_'+keyAuth);
      const parsed=JSON.parse(redisRaw!);
      parsed.ip='203.0.113.77';
      await redis.client.set('usr_'+keyAuth,JSON.stringify(parsed),{KEEPTTL:true});
      await query.find0({
        sql:`UPDATE rep_users_auth SET ip='203.0.113.77' WHERE key_socket=$1`,
        params:[keyAuth]
      });

      let sawChallenge=false;
      let sawAuthRes=false;
      const onWs=(socket:any)=>{
        if (new URL(socket.url()).pathname.endsWith('/api')) {
          socket.on('framereceived',({payload}:{payload:string|Buffer})=>{
            if (typeof payload==='string' && payload.startsWith('authChallenge,')) {
              sawChallenge=true;
            }
            if (Buffer.isBuffer(payload) && payload.toString('utf8',4,11)==='authRes') {
              sawAuthRes=true;
            }
          });
        }
      };
      page1.on('websocket',onWs);
      try {
        await page1.reload();
        await expect(page1.locator('.pro-sidebar')).toBeVisible({timeout:20_000});
        expect(sawChallenge,'Восстановление должно проходить через одноразовый authChallenge').toBe(true);
        expect(sawAuthRes).toBe(true);
        expect(await page1.evaluate(()=>localStorage.getItem('keyAuth'))).toBe(keyAuth);
      } finally {
        page1.off('websocket',onWs);
      }
    });

    await test.step('Кража только keyAuth в другом браузере (даже в той же сети) и подмена подписи блокируются',async ()=>{
      const attackerCtx=await createUserContext(env.browser,401);
      try {
        const attackerPage=await attackerCtx.newPage();
        await loadGen(attackerPage);
        // 1) Подставляем украденный keyAuth в localStorage чужого браузера без закрытого ключа в IndexedDB
        await attackerPage.evaluate((stolen)=>{
          localStorage.setItem('keyAuth',stolen!);
        },keyAuth);
        await attackerPage.reload();
        await expect(attackerPage.locator('#user')).toBeVisible({timeout:15_000});
        await expect.poll(()=>attackerPage.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
        await expect(attackerPage.locator('#user')).toBeVisible();

        // 2) Прямая атака по WebSocket из той же сети: обход challenge и подпись чужим ключом ECDSA P-256
        const wsAttackResult=await attackerPage.evaluate(async (stolen)=>{
          const wsUrl=location.origin.replace(/^http/,'ws')+'/api';
          const source='/src/system.js';
          const {unpack}=await import(source);
          const attempt=(mode:'no-challenge'|'wrong-key')=>new Promise<unknown>((resolve,reject)=>{
            const ws=new WebSocket(wsUrl);
            let decoding=false;
            const timer=setTimeout(()=>{ws.close(); reject(new Error('Нет authRes'));},10_000);
            ws.onmessage=async (ev)=>{
              if (typeof ev.data==='string' && ev.data.startsWith('auth,')) {
                if (mode==='no-challenge') {
                  ws.send('auth,'+JSON.stringify({login:stolen,pwd:true,signature:'A'.repeat(86),visContacts:true,pwaEndpoint:null}));
                }
                else {
                  ws.send('authChallenge,'+JSON.stringify({keyAuth:stolen}));
                }
              }
              else if (typeof ev.data==='string' && ev.data.startsWith('authChallenge,')) {
                const ch=JSON.parse(ev.data.slice('authChallenge,'.length));
                const kp=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
                const payload=`flow-ra-session-restore:v1\n${ch.keyAuth}\n${ch.connId}\n${ch.nonce}\n${ch.ts}\n${ch.exp}`;
                const sig=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},kp.privateKey,new TextEncoder().encode(payload)));
                let bin='';
                for (let i=0;i<sig.length;i++) bin+=String.fromCharCode(sig[i]);
                const b64url=btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
                ws.send('auth,'+JSON.stringify({login:stolen,pwd:true,signature:b64url,visContacts:true,pwaEndpoint:null}));
              }
              else if (ev.data instanceof Blob) {
                decoding=true;
                const frame=await unpack(ev.data);
                clearTimeout(timer);
                ws.close();
                resolve({header:frame.header,data:frame.data.data});
              }
            };
            ws.onclose=()=>{
              if (!decoding) {
                clearTimeout(timer);
                reject(new Error('Сокет закрылся без authRes'));
              }
            };
          });
          return {
            noChallenge:await attempt('no-challenge'),
            wrongKey:await attempt('wrong-key')
          };
        },keyAuth);

        for (const frame of Object.values(wsAttackResult)) {
          expect(frame).toMatchObject({header:'authRes',data:{auth:false,message:'srv.wrongLoginPwd'}});
        }
        // Легитимная сессия User1 осталась активна и работает
        expect(await callPageApi(page1,'chat.getContacts',[{}])).toContainEqual(expect.objectContaining({chat_groups_id:chat12Id}));
      } finally {
        await attackerCtx.close();
      }
    });

    await test.step('Очистка IndexedDB (утрата закрытого ключа) требует повторной авторизации',async ()=>{
      const tempCtx=await createUserContext(env.browser,402);
      try {
        const p=await tempCtx.newPage();
        await loadGen(p);
        await logIn(p,USERS[1]);
        await p.evaluate(()=>new Promise<void>((resolve,reject)=>{
          localStorage.setItem('pw-preference','keep');
          const req=indexedDB.deleteDatabase('flow-ra-session');
          req.onsuccess=()=>resolve();
          req.onerror=()=>reject(req.error);
          req.onblocked=()=>reject(new Error('База ключей занята'));
        }));
        await p.addInitScript(()=>{
          sessionStorage.setItem('pw-starts',String(Number(sessionStorage.getItem('pw-starts'))+1));
        });
        await p.reload();
        await expect(p.locator('#user')).toBeVisible({timeout:15_000});
        await expect.poll(()=>p.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
        await expect(p.getByTestId('connection-status')).toBeHidden();
        await expect(p.locator('#public-page')).toBeVisible();
        expect((await tempCtx.cookies()).some(c=>c.name==='fkey')).toBe(false);
        expect(await p.evaluate(()=>({
          starts:sessionStorage.getItem('pw-starts'),
          preference:localStorage.getItem('pw-preference')
        }))).toEqual({starts:'1',preference:'keep'});
      } finally {
        await tempCtx.close();
      }
    });
  });

  test('2. Срок авторизации 30 дней с продлением и отзыв активных сессий в Настройках',async ()=>{
    await openAppLoggedIn(page1,USERS[1]);
    const mainKey=await page1.evaluate(()=>localStorage.getItem('keyAuth'));
    expect(mainKey).toBeTruthy();

    await test.step('TTL в Redis и expires_at в PostgreSQL равны ~30 дням и продлеваются при переподключении',async ()=>{
      const ttlBefore=await redis.client.ttl('usr_'+mainKey);
      expect(ttlBefore).toBeGreaterThan(29*86400);

      // Искусственно уменьшаем срок до 1 часа, затем переподключаемся и убеждаемся, что срок продлился до ~30 дней
      await redis.client.expire('usr_'+mainKey,3600);
      await query.find0({
        sql:`UPDATE rep_users_auth SET expires_at=CURRENT_TIMESTAMP+INTERVAL '1 hour' WHERE key_socket=$1`,
        params:[mainKey]
      });
      await page1.reload();
      await expect(page1.locator('.pro-sidebar')).toBeVisible({timeout:20_000});

      const ttlAfter=await redis.client.ttl('usr_'+mainKey);
      expect(ttlAfter).toBeGreaterThan(29*86400);
      const dbAfter=await query.find0({
        sql:`SELECT EXTRACT(EPOCH FROM (expires_at-CURRENT_TIMESTAMP)) AS sec_left FROM rep_users_auth WHERE key_socket=$1`,
        params:[mainKey]
      });
      expect(Number(dbAfter[0].sec_left)).toBeGreaterThan(29*86400);
    });

    const ctx2=await createUserContext(env.browser,403);
    const ctx3=await createUserContext(env.browser,404);
    try {
      const dev2=await ctx2.newPage();
      await loadGen(dev2);
      await logIn(dev2,USERS[1]);
      const key2=await dev2.evaluate(()=>localStorage.getItem('keyAuth'));

      const dev3=await ctx3.newPage();
      await loadGen(dev3);
      await logIn(dev3,USERS[1]);
      const key3=await dev3.evaluate(()=>localStorage.getItem('keyAuth'));

      // Проверяем API getSessions: без утечки key_socket и pub_key
      const sessionsRes=await callPageApi(page1,'auth.getSessions',[]);
      expect(sessionsRes?.ok).toBe(true);
      expect(sessionsRes.sessions.length).toBeGreaterThanOrEqual(3);
      for (const s of sessionsRes.sessions) {
        expect(s.key_socket).toBeUndefined();
        expect(s.pub_key).toBeUndefined();
        expect(s.pubKey).toBeUndefined();
      }

      // Открываем Настройки на основном устройстве и отзываем сначала одну сессию, потом все остальные
      await navigateToMenuItem(page1,'Настройки',{exact:true});
      const block=page1.getByTestId('active-sessions-block');
      await expect(block).toBeVisible({timeout:15_000});
      await expect(block.locator('.session-item--current')).toContainText('Текущая сессия');
      await expect(block.locator('.session-item--current button')).toHaveCount(0);

      const confirm=page1.locator('.modal.show').filter({hasText:'Подтвердите действие'});
      const confirmRevoke=async (result:string|RegExp)=>{
        await confirm.getByRole('button',{name:'OK',exact:true}).click();
        const notice=page1.locator('.modal.show').filter({hasText:result});
        await expect(notice).toBeVisible({timeout:15_000});
        await notice.getByRole('button',{name:'OK',exact:true}).click();
        // При зависшем закрытии .show уже снят, но диалог всё ещё блокирует настройки.
        await expect(page1.locator('body.modal-open, #root[aria-hidden="true"], .modal[role="dialog"], .modal-backdrop'))
          .toHaveCount(0);
      };

      // Отзываем конкретную сессию dev2 по её id
      const row2=await query.find0({sql:'SELECT id FROM rep_users_auth WHERE key_socket=$1',params:[key2]});
      const dev2Id=Number(row2[0].id);
      const item2=block.locator(`.session-item[data-session-id="${dev2Id}"]`);
      await expect(item2).toBeVisible({timeout:15_000});
      await item2.getByRole('button',{name:'Завершить',exact:true}).click();
      // Воспроизводим гонку react-bootstrap v1 на первом подтверждении.
      // У окна нет собственного transitionend, а событие дочернего элемента
      // отключает резервный таймер dom-helpers. Второе окно закрываем штатно.
      await confirm.evaluate(node=>{
        const observer=new MutationObserver(()=>{
          if (node.classList.contains('show')) {
            return;
          }
          observer.disconnect();
          node.style.transitionProperty='none';
          node.querySelector('.modal-dialog')!.dispatchEvent(new Event('transitionend',{bubbles:true}));
        });
        observer.observe(node,{attributes:true,attributeFilter:['class']});
      });
      await confirmRevoke('Сессия завершена');

      // dev2 немедленно выбит на экран входа, ключ в Redis удалён
      await expect(dev2.locator('#user')).toBeVisible({timeout:20_000});
      expect(await dev2.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
      expect(await redis.client.exists('usr_'+key2)).toBe(0);

      // Отзываем все остальные сессии (dev3)
      await block.getByRole('button',{name:'Завершить все остальные сессии',exact:true}).click();
      await confirmRevoke(/Завершено сессий: \d+/);

      await expect(dev3.locator('#user')).toBeVisible({timeout:20_000});
      expect(await dev3.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
      expect(await redis.client.exists('usr_'+key3)).toBe(0);

      // Основное устройство остаётся в системе
      await expect(page1.locator('.pro-sidebar')).toBeVisible();
      expect(await page1.evaluate(()=>localStorage.getItem('keyAuth'))).toBe(mainKey);
    } finally {
      await ctx2.close();
      await ctx3.close();
    }
  });

  test('Синхронизация сохраняет открытую историю, разрывы поиска и изменения за время загрузки',async ()=>{
    await loadGen(page1);
    const result=await page1.evaluate(async ()=>{
      const source='/src/forms/chatSync.js';
      const {readChatSnapshot,mergeChatSnapshot}=await import(source);
      // Непоследовательные id, как в базе с несколькими чатами.
      const history=Array.from({length:1050},(_,i)=>({id:i*3+1,stage:1,txt:'актуальный',state:2}));
      type ChatRow=(typeof history)[number] & {gapBefore?:boolean;reacts?:Record<string,number[]>};
      const old:ChatRow[]=history.map(row=>({...row,txt:'старый'}));
      const pages=async (rows:typeof history,loaded:typeof old)=>{
        const before=new Map(loaded.map(row=>[row.id,row]));
        const snapshot=await readChatSnapshot(7,before,async (p:{lastId?:number;targetId?:number})=>{
          if (!p.lastId) return {rows:rows.slice(-15),prev:1};
          const page=rows.filter(r=>(r.id>=p.targetId!) && (r.id<p.lastId!));
          return {rows:page.slice(0,60),next:Number(page.length>60),prev:0};
        },()=>true);
        return {before,snapshot};
      };
      const server=history.map((r,i)=>(i===1)?{...r,stage:2,txt:'',state:-1}:{...r,reacts:{like:[3]}});
      const incomingId=history.at(-1)!.id+3;
      const serverWithNew=[
        ...server,
        {id:incomingId,stage:1,txt:'новое',state:2},
        {id:incomingId+3,stage:1,txt:'прочитано',state:2}
      ];
      const {before,snapshot}=await pages(serverWithNew,old);
      const current=old.slice();
      current[0]={...old[0],reacts:{like:[2]}};
      current[1]={...old[1],reacts:{like:[2]}};
      current[2]={...old[2],state:-1};
      // Удаление через edit/isDel (state:2) и события по новым сообщениям за время загрузки снимка.
      current[3]={...old[3],stage:2,txt:'',state:2};
      current.push(
        {id:incomingId,stage:2,txt:'',state:-1},
        {id:incomingId+3,stage:1,txt:'прочитано',state:-1}
      );
      const merged=mergeChatSnapshot(before,current,snapshot);
      const missed=await pages(history,old.slice(0,15));
      const search=await pages(history,[old[0],{...old.at(-15)!,gapBefore:true},...old.slice(-14)]);
      return {
        count:merged.length,gaps:merged.filter((r:any)=>r.gapBefore).length,
        edited:merged[0],deleted:merged[1],read:merged[2],deletedWs:merged[3],
        newDeleted:merged.find((r:any)=>r.id===incomingId),
        newRead:merged.find((r:any)=>r.id===incomingId+3),
        limited:missed.snapshot.rows.length,
        limitGap:missed.snapshot.rows.at(-15).gapBefore,
        searchCount:search.snapshot.rows.length,searchGap:search.snapshot.rows[1].gapBefore
      };
    });
    expect(result).toMatchObject({
      count:1052,gaps:0,edited:{txt:'актуальный',reacts:{like:[3,2]}},
      deleted:{txt:'',stage:2,reacts:null,state:-1},read:{txt:'актуальный',state:-1},
      deletedWs:{txt:'',stage:2,reacts:null,state:-1},
      newDeleted:{txt:'',stage:2,reacts:null,state:-1},
      newRead:{txt:'прочитано',state:-1},
      limited:915,limitGap:true,searchCount:16,searchGap:true
    });
  });

  test('При переподключении удаление и прочтение учитываются до появления строк в таблице',async ()=>{
    await loadGen(page1);
    const result=await page1.evaluate(async ()=>{
      const source='/src/forms/chatSync.js';
      const {beginChatLoad,recordChatChange,deletedMessage,mergeChatSnapshot}=await import(source);
      const incoming={stage:1,txt:'исходный',state:1,reacts:{like:[3]}};
      const live=[{...incoming,id:15,stage:2,state:2},{...incoming,id:16},{...incoming,id:17}];
      const table={state:{rows:live}},other={state:{rows:live}};
      const sync=beginChatLoad(table),parallel=beginChatLoad(table),anotherChat=beginChatLoad(other);
      const snapshot={rows:[
        {...incoming,id:10},
        {...incoming,id:11},
        {...incoming,id:12},
        {...incoming,id:13,parent_id:10,parent_type:1,stage_p:1,txt_p:'цитата'},
        {...incoming,id:14}
      ],hasPrev:false};
      recordChatChange(table,[10],deletedMessage);
      parallel.finish();
      recordChatChange(table,[10],{txt:'поздняя правка',state:2});
      recordChatChange(table,[],{state:-1},12);
      recordChatChange(table,[12],{txt:'новая правка',state:2});
      recordChatChange(table,[14,16],{state:-1});
      recordChatChange(table,[17],deletedMessage);
      sync.finish();
      anotherChat.finish();
      recordChatChange(table,[13],deletedMessage);
      const merge=(load:unknown)=>mergeChatSnapshot(new Map(),live,snapshot,load);
      // Изменения в таблице после load.finish() не должны откатываться устаревшим load.
      const beforeAfterFinish=new Map([
        [20,{id:20,stage:1,txt:'v1',insdate:'t1',state:-1}],
        [21,{id:21,stage:1,txt:'parent',insdate:'t1',state:-1}],
        [23,{id:23,stage:1,txt:'v1',insdate:'t1',state:2}]
      ]);
      const t1='2026-01-01 10:00:00.12345+00',t2='2026-01-01 10:00:00.123456+00';
      const outsideReply={id:25,stage:1,txt:'reply',insdate:'t1',state:1,parent_id:2,parent_type:1,stage_p:1,txt_p:'outside'};
      const snapAfterFinish={rows:[
        {id:17,stage:1,txt:'old',insdate:t1,state:2},
        {id:18,stage:1,txt:'new',insdate:t2,state:2},
        {id:20,stage:1,txt:'v1',insdate:'t1',state:-1},
        {id:21,stage:1,txt:'parent',insdate:'t1',state:-1},
        {id:22,stage:1,txt:'reply',insdate:'t1',state:1,parent_id:21,parent_type:1,stage_p:1,txt_p:'parent'},
        {id:23,stage:1,txt:'v1',insdate:'t1',state:2},
        {id:24,stage:1,txt:'new',insdate:'t1',state:2},
        outsideReply,
        {id:26,stage:1,txt:'same',insdate:t1,state:-1},
        {id:27,stage:1,txt:'same',insdate:t2,state:2}
      ],hasPrev:false};
      const during=[
        {id:20,stage:1,txt:'v2',insdate:'t2',state:2},
        beforeAfterFinish.get(21)!,
        {id:23,stage:1,txt:'v2',insdate:'t2',state:-1},
        {id:24,stage:1,txt:'new',insdate:'t1',state:2},
        outsideReply
      ];
      const liveTable={state:{rows:during}};
      const loadAfterFinish=beginChatLoad(liveTable);
      recordChatChange(liveTable,[20,23],{txt:'v2',insdate:'t2',state:2});
      recordChatChange(liveTable,[],{state:-1},23);
      recordChatChange(liveTable,[16],deletedMessage);
      loadAfterFinish.finish();
      const currentAfterFinish=[
        // После finish пришла история. Удаление окончательно даже для строки вне снимка.
        {...incoming,id:16},
        // Для пересекающихся страниц проверяем оба порядка версий с разницей в микросекунды.
        {id:17,stage:1,txt:'new',insdate:t2,state:2},
        {id:18,stage:1,txt:'old',insdate:t1,state:2},
        // Поздняя строка с id<=readThrough не должна терять state:2.
        {id:19,stage:1,txt:'loaded-after-finish',insdate:'t3',state:2},
        {id:20,stage:1,txt:'v3',insdate:'t3',state:-1},
        {id:21,stage:2,txt:'',insdate:'t2',state:-1,reacts:null},
        // Возврат к исходному тексту — новая правка, которая снова требует прочтения.
        {id:23,stage:1,txt:'v1',insdate:'t3',state:2},
        {id:24,stage:1,txt:'newer',insdate:'t2',state:2},
        {...outsideReply,stage_p:2,txt_p:''},
        // Пересечение ответов истории при возврате текста (v1->v2->v1) в обоих порядках версий.
        {id:26,stage:1,txt:'same',insdate:t2,state:2},
        {id:27,stage:1,txt:'same',insdate:t1,state:-1}
      ];
      const afterFinish=mergeChatSnapshot(beforeAfterFinish,currentAfterFinish,snapAfterFinish,loadAfterFinish);
      return {rows:merge(sync),parallel:merge(parallel),other:merge(anotherChat),original:snapshot.rows[0],afterFinish};
    });
    const deleted={stage:2,txt:'',reacts:null,state:-1};
    expect(result.rows).toMatchObject([
      {id:10,...deleted},
      {id:11,state:-1},
      {id:12,txt:'новая правка',state:2},
      {id:13,state:1,stage:1,stage_p:2,txt_p:''},
      {id:14,state:-1},
      {id:15,...deleted},
      {id:16,state:-1},
      {id:17,...deleted}
    ]);
    expect(result.parallel[0]).toMatchObject(deleted);
    expect(result.parallel[1].state).toBe(1);
    expect(result.other[0]).toMatchObject({stage:1,txt:'исходный',state:1});
    expect(result.original).toMatchObject({stage:1,txt:'исходный',state:1});
    expect(result.afterFinish).toMatchObject([
      {id:16,...deleted},
      {id:17,txt:'new',insdate:'2026-01-01 10:00:00.123456+00',state:2},
      {id:18,txt:'new',insdate:'2026-01-01 10:00:00.123456+00',state:-1},
      {id:19,txt:'loaded-after-finish',state:2},
      {id:20,txt:'v3',insdate:'t3',state:-1},
      {id:21,...deleted},
      {id:22,stage_p:2,txt_p:''},
      {id:23,txt:'v1',insdate:'t3',state:2},
      {id:24,txt:'newer',insdate:'t2',state:2},
      {id:25,stage_p:2,txt_p:''},
      {id:26,txt:'same',insdate:'2026-01-01 10:00:00.123456+00',state:2},
      {id:27,txt:'same',insdate:'2026-01-01 10:00:00.123456+00',state:2}
    ]);
  });

  test('Пересечение страниц истории сохраняет реакции последней версии и подтверждения доставки и прочтения',async ()=>{
    await loadGen(page1);
    const result=await page1.evaluate(async ()=>{
      const source='/src/forms/chatSync.js';
      const {beginChatLoad,mergeChatSnapshot}=await import(source);
      const t1='2026-01-01 10:00:00+00',t2='2026-01-01 10:00:00.000001+00';
      const message={txt:'без правок',stage:1,insdate:t1,reacts:null,state:-1};
      const first=[
        {...message,id:1},
        {...message,id:2,reacts:{like:[3]}},
        {...message,id:3,state:1},
        {...message,id:4,state:2}
      ];
      const second=[
        {...message,id:1,insdate:t2,reacts:{like:[3]}},
        {...message,id:2,insdate:t2},
        {...message,id:3,state:2},
        {...message,id:4}
      ];
      const merge=(reverse:boolean,late:boolean)=>{
        const [rows,current]=(reverse)?[second,first]:[first,second];
        const load=beginChatLoad({state:{rows:(late)?[]:current}});
        load.finish();
        return mergeChatSnapshot(new Map(),current,{rows,hasPrev:false},load);
      };
      return [merge(false,false),merge(true,false),merge(false,true),merge(true,true)];
    });
    for (const rows of result) {
      expect(rows).toMatchObject([
        {id:1,reacts:{like:[3]},state:-1},
        {id:2,reacts:null,state:-1},
        {id:3,state:2},
        {id:4,state:-1}
      ]);
    }
  });

  test('Автопрочтение правки в той же строке и уведомление при смене адреса чата',async ()=>{
    await openAppLoggedIn(page2,USERS[2]);
    await openAppLoggedIn(page1,USERS[1]);
    await page1.bringToFront();
    // До клика сохраняем другой маршрут, иначе в БД уже может быть нужный чат.
    const lastMenu=async ()=>(await query.find0({
      sql:'SELECT last_menu FROM rep_users WHERE user_id=$1',
      params:[IDS[1]]
    }))[0]?.last_menu;
    await goToContacts(page1);
    await page1.evaluate(()=>{window.location.hash='videochatgen';});
    await expect.poll(lastMenu,{timeout:10_000}).toBe('videochatgen');
    await openChatWithContact(page1,USERS[2].fio);
    await expect.poll(lastMenu,{timeout:10_000}).toBe(`chat/${chat12Id}`);
    const send=async (txt:string,edit=0)=>{
      const result=await callPageApi(page2,'webRtc',[{
        type:'chatSendMsgTxt',params:{groupId:chat12Id,type:1,edit,txt}
      }]);
      expect(result?.id).toBeGreaterThan(0);
      return Number(result.id);
    };
    const text=`edit_same_${TIMESTAMP}`;
    const id=await send(text);
    const bubble=page1.locator(`#chatMessages .other-message[data-msgid="${id}"]`);
    await bubble.scrollIntoViewIfNeeded();
    await expect(bubble).toHaveAttribute('data-msgstate','-1',{timeout:10_000});

    // При прежнем тексте React может обновить лишь data-msgstate. Высокое
    // сообщение должно прочитаться и при видимости меньше половины строки.
    const tall=await page1.addStyleTag({content:`#chatMessages .chat-message[data-msgid="${id}"] { min-height: 220vh; }`});
    try {
      await bubble.evaluate(el=>el.scrollIntoView({block:'center'}));
      await expect(bubble).toBeInViewport();
      await expect(bubble).not.toBeInViewport({ratio:0.5});
      expect(await send(text,id)).toBe(id);
      // Ждём снятия отметки в БД, чтобы не принять за успех старое значение в DOM.
      await expect.poll(()=>query.find0({
        sql:'SELECT state FROM chat_msgs_state WHERE msg_id=$1 AND user_id=$2',
        params:[id,IDS[1]]
      }),{timeout:10_000}).toHaveLength(0);
      await expect(bubble).toHaveAttribute('data-msgstate','-1');
    } finally {
      await tall.evaluate(el=>el.parentNode?.removeChild(el));
      await tall.dispose();
    }
    await bubble.scrollIntoViewIfNeeded();

    const original=page1.url();
    const edited=`edit_during_switch_${TIMESTAMP}`;
    try {
      // Вкладка скрыта до нормализации #chat/<id> в #/chat/<id>. replaceState
      // оставляет этот адрес до конца проверки, не вызывая hashchange.
      await page1.evaluate(gid=>history.replaceState(history.state,'',`#chat/${gid}`),chat12Id);
      const blank=await blurPage(page1,env.contexts[0]);
      try {
        const hiddenEdit=`edit_before_hashchange_${TIMESTAMP}`;
        expect(await send(hiddenEdit,id)).toBe(id);
        await expectImitatedPush(page1,/Новое сообщение/,new RegExp(hiddenEdit));
        await expect(bubble).toContainText(hiddenEdit);
        await expect(bubble).toHaveAttribute('data-msgstate','2');
      } finally {
        await focusPage(page1,blank);
      }
      await expect(bubble).toHaveAttribute('data-msgstate','-1',{timeout:10_000});

      // Адрес уже указывает на другой чат, но таблица осталась прежней.
      await page1.evaluate(gid=>history.replaceState(history.state,'',`#/chat/${gid}`),chat12Id+1);
      expect(await send(edited,id)).toBe(id);
      await expectImitatedPush(page1,/Новое сообщение/,new RegExp(edited));
      await expect(bubble).toContainText(edited);
      await expect(bubble).toHaveAttribute('data-msgstate','2');
    } finally {
      await page1.evaluate(url=>{
        history.replaceState(history.state,'',url);
        document.dispatchEvent(new Event('visibilitychange'));
      },original);
    }
    await expect(bubble).toHaveAttribute('data-msgstate','-1',{timeout:10_000});
  });

  test('Отмена отложенного прочтения при правке в фоне, пакетное автопрочтение и разбор хэша',async ()=>{
    await openAppLoggedIn(page2,USERS[2]);
    await openAppLoggedIn(page1,USERS[1]);
    await page1.bringToFront();
    await openChatWithContact(page1,USERS[2].fio);

    // Проверка нормализации хэша и видимости чата на всех граничных вариантах адреса.
    const original=page1.url();
    const hashCheck=await page1.evaluate(async (orig)=>{
      const code=await (await fetch('/src/system.js')).text();
      const source=code.match(/["']([^"']*\/src\/store\/pwaInstallButton\.js(?:\?[^"']*)?)["']/)?.[1] || '/src/store/pwaInstallButton.js';
      const {getAppHash,isContactsVisible}=await import(source);
      const cases=['','#/','#chat/5','#/chat/5','#videochatgen','#chat/abc','#/settings'];
      const out:Array<{raw:string;norm:string;vis:boolean;vis5:boolean;vis6:boolean}>=[];
      try {
        for (const raw of cases) {
          const nextUrl=new URL(orig);
          history.replaceState(history.state,'',nextUrl.pathname+nextUrl.search+raw);
          out.push({
            raw,
            norm:getAppHash(),
            vis:isContactsVisible(),
            vis5:isContactsVisible(5),
            vis6:isContactsVisible(6)
          });
        }
      } finally {
        history.replaceState(history.state,'',orig);
      }
      return out;
    },original);
    expect(hashCheck).toEqual([
      {raw:'',norm:'',vis:false,vis5:false,vis6:false},
      {raw:'#/',norm:'#/',vis:false,vis5:false,vis6:false},
      {raw:'#chat/5',norm:'#/chat/5',vis:true,vis5:true,vis6:false},
      {raw:'#/chat/5',norm:'#/chat/5',vis:true,vis5:true,vis6:false},
      {raw:'#videochatgen',norm:'#/videochatgen',vis:true,vis5:false,vis6:false},
      {raw:'#chat/abc',norm:'#/chat/abc',vis:true,vis5:false,vis6:false},
      {raw:'#/settings',norm:'#/settings',vis:false,vis5:false,vis6:false}
    ]);

    const send=async (txt:string,edit=0)=>{
      const result=await callPageApi(page2,'webRtc',[{
        type:'chatSendMsgTxt',params:{groupId:chat12Id,type:1,edit,txt}
      }]);
      expect(result?.id).toBeGreaterThan(0);
      return Number(result.id);
    };

    // Сообщение попадает в очередь pendingReads (таймер 1000 мс), затем вкладка
    // перестаёт быть видимой для этого чата и приходит правка до истечения таймера.
    // cancelPendingRead отменяет чтение, а опустевшая очередь не должна слать [] («Прочитать всё»).
    const pendingText=`pending_read_${TIMESTAMP}`;
    const pendingEdited=`pending_edited_${TIMESTAMP}`;
    const otherText=`pending_other_${TIMESTAMP}`;
    const gate=await holdPendingRead(page1,chat12Id,pendingText);
    let idPending:number,idOther:number,pendingBubble:Locator;
    try {
      idPending=await send(pendingText);
      pendingBubble=page1.locator(`#chatMessages .other-message[data-msgid="${idPending}"]`);
      await expect(pendingBubble).toBeVisible({timeout:15_000});
      await pendingBubble.scrollIntoViewIfNeeded();
      await expect(pendingBubble).toHaveAttribute('data-msgstate','2');
      const scheduled=()=>gate.evaluate(g=>g.scheduled());
      await expect.poll(scheduled,{timeout:10_000}).toBeGreaterThan(0);
      // Повторная проверка видимости пересоздаёт наблюдатель и перезапускает таймер.
      const before=await scheduled();
      await page1.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
      await expect.poll(scheduled,{timeout:10_000}).toBeGreaterThan(before);
      await page1.evaluate(gid=>history.replaceState(history.state,'',`#/chat/${gid}`),chat12Id+1);
      expect(await send(pendingEdited,idPending)).toBe(idPending);
      idOther=await send(otherText);
      const otherBubble=page1.locator(`#chatMessages .other-message[data-msgid="${idOther}"]`);
      await expect(pendingBubble).toContainText(pendingEdited,{timeout:10_000});
      await expect(otherBubble).toBeAttached({timeout:10_000});
      await expectImitatedPush(page1,/Новое сообщение/,new RegExp(pendingEdited));
      expect(await gate.evaluate(g=>g.run()),'Отменённая очередь не должна отправлять даже пустой список id').toEqual([]);
      await expect(pendingBubble).toHaveAttribute('data-msgstate','2');
      await expect(otherBubble).toHaveAttribute('data-msgstate','2');
      const unreadRows=await query.find0({
        sql:'SELECT msg_id FROM chat_msgs_state WHERE msg_id=ANY($1::numeric[]) AND user_id=$2 ORDER BY msg_id',
        params:[[idPending,idOther],IDS[1]]
      });
      expect(unreadRows.map((r:any)=>+r.msg_id)).toEqual([idPending,idOther].sort((a,b)=>a-b));
    } finally {
      await gate.evaluate(g=>g.restore());
      await gate.dispose();
      await page1.evaluate(url=>{
        history.replaceState(history.state,'',url);
        document.dispatchEvent(new Event('visibilitychange'));
      },original);
    }
    const otherBubble=page1.locator(`#chatMessages .other-message[data-msgid="${idOther}"]`);
    await pendingBubble.scrollIntoViewIfNeeded();
    await otherBubble.scrollIntoViewIfNeeded();
    await expect(pendingBubble).toHaveAttribute('data-msgstate','-1',{timeout:10_000});
    await expect(otherBubble).toHaveAttribute('data-msgstate','-1',{timeout:10_000});
    await expect.poll(()=>query.find0({
      sql:'SELECT msg_id FROM chat_msgs_state WHERE msg_id=ANY($1::numeric[]) AND user_id=$2',
      params:[[idPending,idOther],IDS[1]]
    }),{timeout:10_000}).toHaveLength(0);

    // Пакетная вставка нескольких пересланных сообщений в активный видимый чат:
    // MutationObserver обрабатывает все добавленные строки без visibilitychange и без push.
    await clearImitatedPushes(page1);
    const fwdComment=`fwd_visible_${TIMESTAMP}`;
    const fwdRes=await callPageApi(page2,'webRtc',[{
      type:'chatForwardMsgs',
      params:{groupId:chat12Id,msgIds:[idPending,idOther],txt:fwdComment}
    }]);
    expect(Array.isArray(fwdRes?.msgs)).toBe(true);
    const fwdIds=(fwdRes.msgs as Array<{id:number}>).map(m=>Number(m.id));
    expect(fwdIds).toHaveLength(3);
    for (const fid of fwdIds) {
      const fwdBubble=page1.locator(`#chatMessages .other-message[data-msgid="${fid}"]`);
      await expect(fwdBubble).toBeAttached({timeout:15_000});
      await fwdBubble.scrollIntoViewIfNeeded();
      await expect(fwdBubble).toBeVisible({timeout:10_000});
      await expect(fwdBubble).toHaveAttribute('data-msgstate','-1',{timeout:10_000});
    }
    await expect.poll(()=>query.find0({
      sql:'SELECT msg_id FROM chat_msgs_state WHERE msg_id=ANY($1::numeric[]) AND user_id=$2',
      params:[fwdIds,IDS[1]]
    }),{timeout:10_000}).toHaveLength(0);
    expect((await getImitatedPushes(page1)).filter(p=>p.options?.data?.groupId===chat12Id)).toHaveLength(0);

    // React может добавить каждую строку отдельной мутацией. Вставка фрагмента
    // гарантирует один список addedNodes. До отрисовки удаляем копии строк.
    const observed=await page1.locator('#chatMessages').evaluate(async (table,ids)=>{
      const fragment=document.createDocumentFragment();
      const copies=ids.map(id=>{
        const row=table.querySelector(`.chat-message[data-msgid="${id}"]`)!.closest('tr')!.cloneNode(true) as HTMLElement;
        row.hidden=true;
        row.querySelector<HTMLElement>('.chat-message')!.dataset.msgstate='2';
        fragment.append(row);
        return row;
      });
      const seen=new Set<number>();
      const observe=IntersectionObserver.prototype.observe;
      try {
        IntersectionObserver.prototype.observe=function(node) {
          if (copies.some(row=>row.contains(node))) {
            seen.add(Number(node.getAttribute('data-msgid')));
            return;
          }
          observe.call(this,node);
        };
        table.querySelector('tbody')!.append(fragment);
        await Promise.resolve();
        return Array.from(seen);
      } finally {
        IntersectionObserver.prototype.observe=observe;
        copies.forEach(row=>row.remove());
      }
    },fwdIds);
    expect(observed).toEqual(fwdIds);
  });

  test('3. Индикатор «Нет соединения» / «Подключение…», проверка при возврате и восстановлении сети, автосинхронизация чата и контактов',async ()=>{
    await openAppLoggedIn(page1,USERS[1]);
    await openAppLoggedIn(page2,USERS[2]);

    await goToContacts(page1);
    await openChatWithContact(page1,USERS[2].fio);
    await goToContacts(page2);
    await openChatWithContact(page2,USERS[1].fio);

    const msgBase=`sync_base_${TIMESTAMP}`;
    await sendMessage(page2,msgBase);
    await waitForIncomingMessage(page1,msgBase);

    // Запоминаем только признак видимости из кадра авторизации.
    const pongs:string[]=[];
    const authVisibility:boolean[]=[];
    const onWs=(socket:any)=>{
      if (new URL(socket.url()).pathname.endsWith('/api')) {
        socket.on('framesent',({payload}:{payload:string|Buffer})=>{
          if ((typeof payload==='string') && (payload.startsWith('auth,'))) {
            authVisibility.push(JSON.parse(payload.slice('auth,'.length)).visContacts);
          }
        });
        socket.on('framereceived',({payload}:{payload:string|Buffer})=>{
          if (typeof payload==='string' && payload.startsWith('pong,')) {
            pongs.push(payload);
          }
        });
      }
    };
    page1.on('websocket',onWs);
    try {
      // Переподключаем page1, чтобы слушатель видел активный сокет
      await page1.reload();
      await expect(page1.locator('.pro-sidebar')).toBeVisible({timeout:20_000});
      await goToContacts(page1);
      await openChatWithContact(page1,USERS[2].fio);
      await expect(page1.locator('#chatMessages')).toContainText(msgBase,{timeout:15_000});

      // Проверяем активный ping/pong сразу при возвращении в приложение (focus / visibilitychange)
      const pongsBefore=pongs.length;
      await page1.evaluate(()=>{
        window.dispatchEvent(new Event('focus'));
      });
      await expect.poll(()=>pongs.length,{timeout:10_000}).toBeGreaterThan(pongsBefore);

      // Отключаем сеть на page1 -> немедленно виден индикатор «Нет соединения»
      const banner=page1.getByTestId('connection-status');
      await env.contexts[0].setOffline(true);
      await expect(banner).toBeVisible({timeout:10_000});
      await expect(banner).toHaveAttribute('data-status','offline');
      await expect(banner).toHaveText('Нет соединения');

      // Пока User1 офлайн, User2 отправляет 2 новых сообщения, а User3 появляется новым контактом в БД
      // Больше одной порции (60) плюс последние 15 и изменение перед всем пропуском.
      const edited='edited_'+msgBase;
      await query.find0({
        sql:'UPDATE chat_msgs SET txt=$3,upddate=CURRENT_TIMESTAMP WHERE chat_groups_id=$1 AND txt=$2',
        params:[chat12Id,msgBase,edited]
      });
      const prefix='batch_'+TIMESTAMP+'_';
      await query.find0({
        sql:`INSERT INTO chat_msgs(chat_groups_id,autor_id,insdate,txt,stage,type)
              SELECT $1,$2,CURRENT_TIMESTAMP,$3::text || n,1,1 FROM generate_series(1,90) n`,
        params:[chat12Id,IDS[2],prefix]
      });
      const msgMissed1=`sync_missed_1_${TIMESTAMP}`;
      const msgMissed2=`sync_missed_2_${TIMESTAMP}`;
      await sendMessage(page2,msgMissed1);
      await sendMessage(page2,msgMissed2);
      const chat13Id=await ensureContactPair(IDS[1]!,IDS[3]!);

      // Подключение может завершиться до следующего опроса Playwright.
      await page1.evaluate(()=>{
        const observer=new MutationObserver(()=>{
          const banner=document.querySelector('[data-testid="connection-status"]');
          if (banner?.getAttribute('data-status')==='connecting') {
            document.body.dataset.observedConnecting=banner.textContent || '';
            observer.disconnect();
          }
        });
        observer.observe(document.body,{subtree:true,attributes:true,childList:true,characterData:true});
      });
      const blank=await blurPage(page1,env.contexts[0]);
      try {
        authVisibility.length=0;
        await env.contexts[0].setOffline(false);
        await expect(banner).toBeHidden({timeout:20_000});
        await expect.poll(()=>authVisibility.length).toBeGreaterThan(0);
        expect(authVisibility.every(visible=>visible===false)).toBe(true);
        // Синхронизация истории в фоне не должна снимать отметку непрочитанного.
        const missed=page1.locator('#chatMessages .other-message').filter({hasText:msgMissed2});
        await expect(missed).toHaveAttribute('data-msgstate',/^[12]$/,{timeout:20_000});
        const live=`sync_hidden_${TIMESTAMP}`;
        await sendMessage(page2,live);
        await expectBackgroundMessage(page2,page1,live);
        await expect(missed).toHaveAttribute('data-msgstate',/^[12]$/);
      } finally {
        await focusPage(page1,blank);
      }

      // Оба пропущенных сообщения появились в открытом чате, а новый контакт User3 — в боковом меню без reload
      await expect(page1.locator('body')).toHaveAttribute('data-observed-connecting','Подключение…');
      await expect(page1.locator('#chatMessages')).toContainText(edited,{timeout:20_000});
      await expect(page1.locator('#chatMessages tr').filter({hasText:prefix})).toHaveCount(90,{timeout:20_000});
      await expect(page1.locator('#chatMessages')).toContainText(msgMissed1,{timeout:20_000});
      await expect(page1.locator('#chatMessages')).toContainText(msgMissed2,{timeout:20_000});
      await expect(page1.locator('table#aside-contacts')).toContainText(USERS[3].fio,{timeout:20_000});
      if (chat13Id>0) {
        await query.find0({sql:'DELETE FROM chat_groups_members WHERE chat_groups_id=$1',params:[chat13Id]}).catch(()=>{});
        await query.find0({sql:'DELETE FROM chat_groups WHERE id=$1',params:[chat13Id]}).catch(()=>{});
      }
    } finally {
      await env.contexts[0].setOffline(false).catch(()=>{});
      page1.off('websocket',onWs);
    }
  });

  test('4. Офлайн-загрузка интерфейса PWA (авторизованная оболочка и страница входа) без кэширования приватных /files и /auth',async ()=>{
    const pwaCtx=await createUserContext(env.browser,405);
    try {
      const p=await pwaCtx.newPage();
      await loadGen(p);
      await logIn(p,USERS[1]);

      // Ждём регистрации, активации SW и прогрева офлайн-кэша
      await waitForOfflineShell(p);
      await p.evaluate(async ()=>{
        await Promise.all(['/files/get?id=0','/auth/','/export/'].map(url=>fetch(url).catch(()=>{})));
        location.hash='#/settings';
      });

      // Проверяем, что приватные /files/* и /auth/* не попали в кэш SW
      const leakedPrivate=await p.evaluate(async ()=>{
        const names=await caches.keys();
        const bad:string[]=[];
        for (const name of names) {
          if (name==='i18n') continue;
          const c=await caches.open(name);
          for (const req of await c.keys()) {
            const path=new URL(req.url).pathname;
            if (path.startsWith('/files/') || path.startsWith('/auth/') || path.startsWith('/export/')) {
              bad.push(path);
            }
          }
        }
        return bad;
      });
      expect(leakedPrivate).toEqual([]);

      // Переходим в офлайн и перезагружаем страницу -> PWA загружается из SW кэша (оболочка + «Нет соединения»)
      await pwaCtx.setOffline(true);
      await p.reload({waitUntil:'domcontentloaded'});
      await expect(p.getByTestId('offline-shell')).toBeVisible({timeout:20_000});
      await expect(p.getByTestId('active-sessions-block')).toHaveCount(0);
      const banner=p.getByTestId('connection-status');
      await expect(banner).toBeVisible({timeout:10_000});
      await expect(banner).toHaveAttribute('data-status','offline');
      await expect(banner).toHaveText('Нет соединения');

      // Возвращаем сеть -> автоподключение по криптоключу и синхронизация контактов без ручного входа
      await pwaCtx.setOffline(false);
      await expect(banner).toBeHidden({timeout:25_000});
      await expect(p.getByTestId('active-sessions-block')).toBeVisible({timeout:20_000});
      await goToContacts(p);
      await expect(p.locator('table#aside-contacts')).toContainText(USERS[2].fio,{timeout:20_000});

      // Истечение срока между запусками. Даже действующие ключи браузера
      // и запись Redis не должны продлевать истёкшую сессию в PostgreSQL.
      const key=await p.evaluate(()=>localStorage.getItem('keyAuth'));
      expect(key).toBeTruthy();
      await pwaCtx.setOffline(true);
      await p.reload({waitUntil:'domcontentloaded'});
      await expect(p.getByTestId('offline-shell')).toBeVisible();
      await query.find0({
        sql:`UPDATE rep_users_auth SET expires_at=CURRENT_TIMESTAMP-INTERVAL '1 minute' WHERE key_socket=$1`,
        params:[key]
      });
      expect(await redis.client.exists('usr_'+key)).toBe(1);
      await pwaCtx.setOffline(false);
      await expect(p.locator('#user')).toBeVisible({timeout:20_000});
      expect(await p.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
      expect(await redis.client.exists('usr_'+key)).toBe(0);
    } finally {
      await pwaCtx.setOffline(false).catch(()=>{});
      await pwaCtx.close();
    }

    // Неавторизованное офлайн-открытие PWA: загружается форма входа и индикатор «Нет соединения»
    const guestCtx=await createUserContext(env.browser,406);
    try {
      const gp=await guestCtx.newPage();
      await loadGen(gp);
      await waitForOfflineShell(gp);

      await guestCtx.setOffline(true);
      await gp.reload({waitUntil:'domcontentloaded'});
      await expect(gp.locator('#user')).toBeVisible({timeout:20_000});
      const banner=gp.getByTestId('connection-status');
      await expect(banner).toHaveText('Нет соединения');
      const [config]=await Promise.all([
        gp.waitForResponse(r=>(new URL(r.url()).pathname==='/auth/getconfig') && (r.ok())),
        guestCtx.setOffline(false)
      ]);
      await expect(banner).toBeHidden({timeout:15_000});

      await test.step('Сеть вернулась раньше сервера. Гость ждёт ответа и повторяет запрос после 503',async ()=>{
        const {registrationOff}=await config.json();
        const registration=gp.locator('a[title="Перейти к регистрации"]');
        await expect(registration).toHaveCount((registrationOff)?0:1);
        let release:()=>void;
        const hold=new Promise<void>(resolve=>{release=resolve;});
        let attempts=0;
        await gp.route('**/auth/getconfig',async route=>{
          if (++attempts===1) {
            await hold;
            await route.fulfill({status:503});
          }
          else {
            await route.fulfill({json:{registrationOff:!registrationOff}});
          }
        });
        try {
          await guestCtx.setOffline(true);
          await expect(banner).toHaveText('Нет соединения');
          await guestCtx.setOffline(false);
          await expect.poll(()=>attempts).toBe(1);
          await gp.evaluate(()=>{
            window.dispatchEvent(new Event('focus'));
            document.dispatchEvent(new Event('visibilitychange'));
          });
          // Пока запрос в пути, online и возврат фокуса не должны скрыть баннер.
          expect(await banner.isVisible()).toBe(true);
          release();
          // Сервер восстанавливается без второго события online.
          await expect(registration).toHaveCount((registrationOff)?1:0);
          await expect(banner).toBeHidden();
          expect(attempts).toBe(2);
        } finally {
          release();
          await gp.unroute('**/auth/getconfig');
        }
      });
    } finally {
      await guestCtx.setOffline(false).catch(()=>{});
      await guestCtx.close();
    }
  });

  test('Обновление PWA по подтверждению, проверка раз в 30 минут и сохранение открытых вкладок',async ()=>{
    await loadGen(page1);

    // 1) Детерминированная проверка контроллера swUpdate.js: троттлинг 30 мин, первая установка,
    //    ожидание SKIP_WAITING, скрытие баннера и защита второй вкладки от принудительного reload.
    const logic=await page1.evaluate(async ()=>{
      const idxCode=await (await fetch('/src/index.jsx')).text();
      const source=idxCode.match(/["']([^"']*\/src\/swUpdate\.js(?:\?[^"']*)?)["']/)?.[1] || '/src/swUpdate.js';
      const {SW_UPDATE_INTERVAL_MS,createSwUpdateController}=await import(source);

      const makeEmitter=()=>{
        const map=new Map<string,Set<(...args:any[])=>void>>();
        return {
          addEventListener:(ev:string,fn:(...args:any[])=>void)=>{
            if (!map.has(ev)) map.set(ev,new Set());
            map.get(ev)!.add(fn);
          },
          removeEventListener:(ev:string,fn:(...args:any[])=>void)=>{
            map.get(ev)?.delete(fn);
          },
          emit:(ev:string,...args:any[])=>{
            for (const fn of Array.from(map.get(ev) || [])) fn(...args);
          }
        };
      };
      const makeStore=(init:any)=>{
        let state={...init};
        const subs=new Set<(s:any)=>void>();
        return {
          getState:()=>state,
          setState:(patch:any)=>{
            const next=(typeof patch==='function')?patch(state):patch;
            state={...state,...next};
            for (const fn of Array.from(subs)) fn(state);
          },
          subscribe:(fn:(s:any)=>void)=>{
            subs.add(fn);
            return ()=>subs.delete(fn);
          }
        };
      };
      const newWorker=(initial='installing')=>{
        const em=makeEmitter();
        const posted:any[]=[];
        const w:any={
          ...em,
          state:initial,
          posted,
          postMessage:(msg:any)=>{posted.push(msg);},
          setState:(next:string)=>{
            w.state=next;
            em.emit('statechange');
          }
        };
        return w;
      };

      let nowMs=1_000_000;
      let online=true;
      let visibility='visible';
      let intervalPassed=0;
      let intervalCb:(()=>void)|null=null;
      let updateCalls=0;
      let reloads1=0;
      const sw1:any={...makeEmitter(),controller:null};
      const win1=makeEmitter();
      const doc1=makeEmitter();
      const connStore=makeStore({status:'connected',reconnectSeq:0});
      const uiStore1=makeStore({updateReady:false,applying:false,dismissed:false});

      const ctrl1=createSwUpdateController({
        sw:sw1,
        win:win1,
        doc:doc1,
        connectionStore:connStore,
        store:uiStore1,
        now:()=>nowMs,
        setIntervalFn:(fn:()=>void,ms:number)=>{intervalCb=fn;intervalPassed=ms;return 1;},
        clearIntervalFn:()=>{intervalCb=null;},
        reloadPage:()=>{reloads1++;},
        getOnline:()=>online,
        getVisibility:()=>visibility
      });

      const reg:any={
        ...makeEmitter(),
        installing:null,
        waiting:null,
        update:async ()=>{updateCalls++;}
      };
      ctrl1.attachRegistration(reg);

      // Первая установка SW (контроллера раньше не было): баннера и reload быть не должно.
      const w1=newWorker('installing');
      reg.installing=w1;
      reg.emit('updatefound');
      w1.setState('installed');
      const afterFirstInstall={ready:uiStore1.getState().updateReady,reloads:reloads1};
      sw1.controller=w1;
      reg.installing=null;
      sw1.emit('controllerchange');
      const afterFirstClaim={ready:uiStore1.getState().updateReady,reloads:reloads1};

      // Троттлинг 30 минут: до 30 мин update() не вызывается ни по visibility, ни по online, ни по reconnect, ни по timer.
      nowMs+=29*60*1000+59_000;
      doc1.emit('visibilitychange');
      win1.emit('online');
      connStore.setState({reconnectSeq:1});
      intervalCb?.();
      await Promise.resolve();
      const callsBefore30m=updateCalls;

      // На границе 30 мин при offline или hidden тоже пропускаем.
      nowMs+=1000;
      online=false;
      await ctrl1.checkForUpdate('online');
      online=true;
      visibility='hidden';
      await ctrl1.checkForUpdate('visibility');
      const callsWhileOfflineOrHidden=updateCalls;

      // При возврате видимости онлайн ровно через 30 мин выполняется reg.update().
      visibility='visible';
      await ctrl1.checkForUpdate('visibility');
      const callsAt30m=updateCalls;

      // Ещё 5 мин — троттлинг; ещё +25 мин (итого 30 мин) — вызов по reconnectSeq.
      nowMs+=5*60*1000;
      connStore.setState({reconnectSeq:2});
      await Promise.resolve();
      const callsAt35m=updateCalls;
      nowMs+=25*60*1000;
      // Запрос длится 500 мс, но следующий тик через 30 минут не должен пропускаться.
      reg.update=async ()=>{updateCalls++;nowMs+=500;};
      connStore.setState({reconnectSeq:3});
      await Promise.resolve();
      const callsAt60m=updateCalls;

      // Ошибка при доступной сети: после online должен быть немедленный повтор.
      nowMs+=30*60*1000-500;
      reg.update=async ()=>{
        updateCalls++;
        throw new Error('net down');
      };
      intervalCb?.();
      await Promise.resolve();
      const callsAfterOfflineErr=updateCalls;
      reg.update=async ()=>{updateCalls++;};
      nowMs+=5000;
      win1.emit('online');
      await Promise.resolve();
      const callsAfterOnlineRetry=updateCalls;

      // Обновление (вариант Б): waiting SW показывает баннер без автоматического SKIP_WAITING.
      const w2=newWorker('installing');
      reg.installing=w2;
      reg.emit('updatefound');
      reg.waiting=w2;
      reg.installing=null;
      w2.setState('installed');
      const afterV2Waiting={
        ready:uiStore1.getState().updateReady,
        dismissed:uiStore1.getState().dismissed,
        posted:w2.posted.length
      };

      // Пока есть waiting, reg.update() не спамится даже спустя час.
      nowMs+=60*60*1000;
      await ctrl1.checkForUpdate('timer');
      const callsWhileWaiting=updateCalls;

      // Закрытие баннера скрывает его для w2, но новая версия w3 снова показывает баннер.
      ctrl1.dismissUpdate();
      const afterDismiss=uiStore1.getState().dismissed;
      await ctrl1.checkForUpdate('timer');
      const callsAfterDismiss=updateCalls;
      const w3=newWorker('installing');
      reg.installing=w3;
      reg.emit('updatefound');
      reg.waiting=w3;
      reg.installing=null;
      w3.setState('installed');
      const afterV3={ready:uiStore1.getState().updateReady,dismissed:uiStore1.getState().dismissed};

      // Клик «Обновить» шлёт SKIP_WAITING и перезагружает вкладку только после controllerchange (ровно 1 раз).
      const post=w3.postMessage;
      w3.postMessage=()=>{throw new Error('SW unavailable');};
      const failedApply={result:ctrl1.applyUpdate(),applying:uiStore1.getState().applying};
      w3.postMessage=post;
      const applied=ctrl1.applyUpdate();
      ctrl1.applyUpdate();
      const beforeCtrlChange={applied,applying:uiStore1.getState().applying,posted:w3.posted,reloads:reloads1};
      sw1.controller=w3;
      reg.waiting=null;
      sw1.emit('controllerchange');
      sw1.emit('controllerchange');
      const afterCtrlChange={reloads:reloads1};
      ctrl1.dispose();

      // Вторая вкладка (не нажимала «Обновить»): при controllerchange от первой вкладки
      // НЕ перезагружается принудительно, но показывает баннер; последующий applyUpdate перезагружает сразу.
      let reloads2=0;
      const sw2:any={...makeEmitter(),controller:w1};
      const uiStore2=makeStore({updateReady:false,applying:false,dismissed:false});
      const ctrl2=createSwUpdateController({
        sw:sw2,
        win:makeEmitter(),
        doc:makeEmitter(),
        connectionStore:makeStore({status:'connected',reconnectSeq:0}),
        store:uiStore2,
        now:()=>nowMs,
        setIntervalFn:()=>2,
        clearIntervalFn:()=>{},
        reloadPage:()=>{reloads2++;},
        getOnline:()=>true,
        getVisibility:()=>'visible'
      });
      sw2.controller=w3;
      sw2.emit('controllerchange');
      const tab2AfterExternal={
        reloads:reloads2,
        ready:uiStore2.getState().updateReady,
        dismissed:uiStore2.getState().dismissed
      };
      ctrl2.applyUpdate();
      const tab2AfterClick={reloads:reloads2};
      ctrl2.dispose();

      // Новая сборка появилась в уже устаревшей вкладке до её перезагрузки.
      const w4=newWorker('installed');
      const uiStore3=makeStore({});
      const ctrl3=createSwUpdateController({
        sw:sw2,store:uiStore3,intervalMs:0,reloadPage:()=>{reloads2++;}
      });
      sw2.emit('controllerchange');
      ctrl3.attachRegistration({...makeEmitter(),waiting:w4});
      ctrl3.applyUpdate();
      const nextWaiting={reloads:reloads2,posted:w4.posted};
      ctrl3.dispose();

      // Холодный старт вне сети, возврат связи в фоне и восстановление Enter без online.
      let retryNow=2_000_000,retryOnline=false,retryVis='hidden',retryCalls=0,retryFail=true;
      const win4=makeEmitter(),doc4=makeEmitter();
      const conn4=makeStore({status:'offline',reconnectSeq:0});
      const ctrl4=createSwUpdateController({
        sw:{...makeEmitter(),controller:w1},
        win:win4,
        doc:doc4,
        connectionStore:conn4,
        store:makeStore({updateReady:false,applying:false,dismissed:false}),
        now:()=>retryNow,
        setIntervalFn:()=>4,
        clearIntervalFn:()=>{},
        reloadPage:()=>{},
        getOnline:()=>retryOnline,
        getVisibility:()=>retryVis
      });
      const reg4:any={
        ...makeEmitter(),
        active:w1,
        installing:null,
        waiting:null,
        update:async ()=>{
          retryCalls++;
          if (retryFail) throw new Error('server 503');
        }
      };
      ctrl4.attachRegistration(reg4);
      // В фоне связь восстановилась: пока вкладка скрыта, update() не дёргаем.
      retryNow+=1000;
      retryOnline=true;
      win4.emit('online');
      await Promise.resolve();
      const hiddenRetryCalls=retryCalls;
      // При возврате во вкладку отложенный повтор выполняется сразу; при новой ошибке повторные переключения вкладок не спамят.
      retryVis='visible';
      doc4.emit('visibilitychange');
      await Promise.resolve();
      const afterReturnFail=retryCalls;
      retryVis='hidden';
      doc4.emit('visibilitychange');
      retryVis='visible';
      doc4.emit('visibilitychange');
      await Promise.resolve();
      const afterTabSwitchNoSpam=retryCalls;
      // На странице входа статус выходит из offline в connected без reconnectSeq и без события online.
      retryFail=false;
      retryNow+=2000;
      conn4.setState({status:'connected'});
      await Promise.resolve();
      const afterGuestRecover=retryCalls;

      // Два сигнала восстановления до отказа update() дают ровно один повтор.
      retryFail=true;
      const pending=ctrl4.checkForUpdate('manual',{force:true});
      win4.emit('online');
      conn4.setState({reconnectSeq:1});
      retryFail=false;
      await pending;
      await Promise.resolve();
      const afterPendingFailure=retryCalls;
      // Если исходная проверка успешна, повтор не нужен.
      const success=ctrl4.checkForUpdate('manual',{force:true});
      win4.emit('online');
      await success;
      const afterPendingSuccess=retryCalls;

      // Загрузка ресурсов SW может оборваться после успешного получения скрипта.
      const installing=newWorker();
      reg4.installing=installing;
      reg4.emit('updatefound');
      win4.emit('online');
      reg4.installing=null;
      installing.setState('redundant');
      await Promise.resolve();
      const afterInstallFailure=retryCalls;
      ctrl4.dispose();

      // При ошибке register() связь может вернуться до ответа getRegistration()
      // или позднее на странице входа, когда предыдущего SW ещё нет.
      const recoverRegistration=async (existing:boolean)=>{
        let registrations=0,updates=0;
        const conn=makeStore({status:'offline',reconnectSeq:0});
        const reg={...makeEmitter(),update:async ()=>{updates++;}};
        const ctrl=createSwUpdateController({
          sw:{
            ...makeEmitter(),
            controller:(existing)?w1:null,
            register:async ()=>{
              if (++registrations===1) throw new Error('503');
              return reg;
            },
            getRegistration:async ()=>(existing)?reg:undefined
          },
          win:makeEmitter(),doc:makeEmitter(),connectionStore:conn,store:makeStore({}),
          intervalMs:30*60*1000,setIntervalFn:()=>5,clearIntervalFn:()=>{},
          getOnline:()=>true,getVisibility:()=>'visible'
        });
        const load=ctrl.checkForUpdate('load');
        if (!existing) {
          await load;
        }
        conn.setState({status:'connected'});
        await load;
        await Promise.resolve();
        const attached=ctrl.getState().hasRegistration;
        ctrl.dispose();
        return {registrations,updates,attached};
      };

      return {
        intervalMs:SW_UPDATE_INTERVAL_MS,
        intervalPassed,
        afterFirstInstall,
        afterFirstClaim,
        callsBefore30m,
        callsWhileOfflineOrHidden,
        callsAt30m,
        callsAt35m,
        callsAt60m,
        callsAfterOfflineErr,
        callsAfterOnlineRetry,
        afterV2Waiting,
        callsWhileWaiting,
        afterDismiss,
        callsAfterDismiss,
        failedApply,
        afterV3,
        beforeCtrlChange,
        afterCtrlChange,
        tab2AfterExternal,
        tab2AfterClick,
        nextWaiting,
        hiddenRetryCalls,
        afterReturnFail,
        afterTabSwitchNoSpam,
        afterGuestRecover,
        afterPendingFailure,
        afterPendingSuccess,
        afterInstallFailure,
        fallback:await recoverRegistration(true),
        first:await recoverRegistration(false)
      };
    });

    expect(logic).toEqual({
      intervalMs:30*60*1000,
      intervalPassed:30*60*1000,
      afterFirstInstall:{ready:false,reloads:0},
      afterFirstClaim:{ready:false,reloads:0},
      callsBefore30m:0,
      callsWhileOfflineOrHidden:0,
      callsAt30m:1,
      callsAt35m:1,
      callsAt60m:2,
      callsAfterOfflineErr:3,
      callsAfterOnlineRetry:4,
      afterV2Waiting:{ready:true,dismissed:false,posted:0},
      callsWhileWaiting:4,
      afterDismiss:true,
      callsAfterDismiss:5,
      failedApply:{result:false,applying:false},
      afterV3:{ready:true,dismissed:false},
      beforeCtrlChange:{applied:true,applying:true,posted:[{type:'SKIP_WAITING'}],reloads:0},
      afterCtrlChange:{reloads:1},
      tab2AfterExternal:{reloads:0,ready:true,dismissed:false},
      tab2AfterClick:{reloads:1},
      nextWaiting:{reloads:1,posted:[{type:'SKIP_WAITING'}]},
      hiddenRetryCalls:0,
      afterReturnFail:1,
      afterTabSwitchNoSpam:1,
      afterGuestRecover:2,
      afterPendingFailure:4,
      afterPendingSuccess:5,
      afterInstallFailure:6,
      fallback:{registrations:1,updates:1,attached:true},
      first:{registrations:2,updates:0,attached:true}
    });

    // Chromium не даёт Playwright перехватить обновление основного скрипта SW.
    // Подменяем только первую установку. reg.update() получит настоящий /sw.js с сервера.
    const swCtx=await createUserContext(env.browser,407);
    const oldChunk='/assets/Settings-oldtest.js';
    try {
      let chunkAvailable=true;
      await swCtx.route('**'+oldChunk,route=>route.fulfill((chunkAvailable)
        ?{contentType:'application/javascript',body:'export default "old";'}
        :{status:404}));
      await swCtx.route('**/sw.js',async route=>{
        const swSource=await (await route.fetch()).text();
        const body='self.__WB_MANIFEST='+JSON.stringify([{url:oldChunk,revision:'old'}])+';\n'+swSource;
        await route.fulfill({
          status:200,
          contentType:'application/javascript; charset=utf-8',
          headers:{'cache-control':'no-store'},
          body
        });
      },{times:1});

      const tab1=await swCtx.newPage();
      await loadGen(tab1);
      await expect.poll(()=>tab1.evaluate(async url=>Boolean(
        (navigator.serviceWorker?.controller) && (await caches.match(url))
      ),oldChunk)).toBe(true);
      chunkAvailable=false;
      const banner1=tab1.getByTestId('sw-update-banner');
      await expect(banner1).toHaveCount(0);

      // Кладём маркерный старый кэш оболочки и метки жизни вкладок.
      await tab1.evaluate(async ()=>{
        (window as any).__swAlive='tab1';
        const oldCache=await caches.open('flow-ra-shell-v2-oldtest');
        await oldCache.put('/index.html',new Response('old'));
      });
      await tab1.evaluate(async ()=>{
        const reg=await navigator.serviceWorker.ready;
        await reg.update();
      });

      // Вторая вкладка открывается с уже ожидающим SW, без события updatefound.
      await expect(banner1).toBeVisible({timeout:15_000});
      await expect(banner1).toContainText('Доступна новая версия');
      const tab2=await swCtx.newPage();
      await loadGen(tab2);
      await tab2.evaluate(()=>{(window as any).__swAlive='tab2';});
      const banner2=tab2.getByTestId('sw-update-banner');
      await expect(banner2).toBeVisible({timeout:15_000});
      await tab1.bringToFront();
      const waitingCheck=await tab1.evaluate(async ()=>{
        const reg=await navigator.serviceWorker.getRegistration();
        const names=await caches.keys();
        return {
          hasWaiting:Boolean(reg?.waiting),
          oldCacheKept:names.includes('flow-ra-shell-v2-oldtest'),
          alive:(window as any).__swAlive
        };
      });
      expect(waitingCheck).toEqual({hasWaiting:true,oldCacheKept:true,alive:'tab1'});
      expect(await tab1.evaluate(async url=>(await import(url)).default,oldChunk)).toBe('old');

      // В офлайне баннер обновления и баннер «Нет соединения» не перекрывают друг друга.
      await tab1.setViewportSize({width:320,height:640});
      await swCtx.setOffline(true);
      const connBanner=tab1.getByTestId('connection-status');
      await expect(connBanner).toBeVisible({timeout:10_000});
      const boxes=await Promise.all([connBanner.boundingBox(),banner1.boundingBox()]);
      expect(boxes[0]).not.toBeNull();
      expect(boxes[1]).not.toBeNull();
      expect(boxes[0]!.y+boxes[0]!.height).toBeLessThanOrEqual(boxes[1]!.y+1);
      expect(boxes[1]!.x).toBeGreaterThanOrEqual(0);
      expect(boxes[1]!.x+boxes[1]!.width).toBeLessThanOrEqual(320);
      expect(boxes[1]!.height).toBeLessThan(60);
      await swCtx.setOffline(false);
      await expect(connBanner).toBeHidden({timeout:15_000});

      // На второй вкладке скрываем баннер крестиком.
      await tab2.bringToFront();
      await banner2.locator('button.update-banner__close').click();
      await expect(banner2).toHaveCount(0);

      // На первой вкладке нажимаем «Обновить» -> SKIP_WAITING -> старый кэш удаляется -> tab1 перезагружается.
      await tab1.bringToFront();
      await Promise.all([
        tab1.waitForNavigation({waitUntil:'domcontentloaded',timeout:20_000}),
        banner1.getByRole('button',{name:'Обновить',exact:true}).click()
      ]);
      await expect(tab1.locator('#user')).toBeVisible({timeout:20_000});
      await expect(banner1).toHaveCount(0);
      const afterApply=await tab1.evaluate(async ()=>{
        const reg=await navigator.serviceWorker.getRegistration();
        const names=await caches.keys();
        return {
          alive:(window as any).__swAlive ?? null,
          hasWaiting:Boolean(reg?.waiting),
          oldCacheDeleted:!names.includes('flow-ra-shell-v2-oldtest')
        };
      });
      expect(afterApply).toEqual({alive:null,hasWaiting:false,oldCacheDeleted:true});

      // Вторая вкладка НЕ перезагрузилась принудительно, но снова показывает баннер обновления.
      await tab2.bringToFront();
      expect(await tab2.evaluate(()=>(window as any).__swAlive)).toBe('tab2');
      await expect(banner2).toBeVisible({timeout:10_000});
      // У старой вкладки по-прежнему работает ленивый импорт уже удалённого с сервера чанка.
      expect(await tab2.evaluate(async url=>(await import(url)).default,oldChunk)).toBe('old');
      expect(await tab1.evaluate(async url=>(await fetch(url)).ok,oldChunk)).toBe(false);
      await Promise.all([
        tab2.waitForNavigation({waitUntil:'domcontentloaded',timeout:20_000}),
        banner2.getByRole('button',{name:'Обновить',exact:true}).click()
      ]);
      await expect(tab2.locator('#user')).toBeVisible({timeout:20_000});
      expect(await tab2.evaluate(()=>(window as any).__swAlive ?? null)).toBeNull();
    } finally {
      await swCtx.setOffline(false).catch(()=>{});
      await swCtx.close();
    }
  });
  test('5. Пуш после закрытия приложения доступен до истечения срока сессии',async ()=>{
    const page=env.pages[2];
    await openAppFreshLogin(page,USERS[3]);
    const session=await page.evaluate(()=>localStorage.getItem('keyAuth'));
    const other=await callPageApi(page,'auth.revokeOtherSessions');
    expect(other.ok).toBe(true);
    const recipients=runIsolated('backend_l2/forApi/getSqlUserBroadcast.js',{});
    const sql=recipients('(SELECT $1::numeric user_id,0::numeric chat_groups_id)');
    const offlineRecipients=async ()=>await query.find0({
      sql:`SELECT user_id FROM (${sql}) recipients WHERE rn=2 AND subscription IS NOT NULL`,
      params:[IDS[3]]
    });

    await page.goto('about:blank');
    await expect.poll(offlineRecipients,{timeout:15_000}).toHaveLength(1);
    const expired=await query.find0({
      sql:`UPDATE rep_users_auth SET expires_at=CURRENT_TIMESTAMP-INTERVAL '1 second'
           WHERE key_socket=$1 AND user_id=$2 RETURNING id`,
      params:[session,IDS[3]]
    });
    expect(expired).toHaveLength(1);
    expect(await offlineRecipients()).toHaveLength(0);
  });
});
