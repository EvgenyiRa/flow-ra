import {test,expect,Page,JSHandle} from '@playwright/test';
import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {TestEnv,TestUserIds,makeTestUsers,setupTestEnv,registerTestUsers,openAppLoggedIn,teardownTestEnv} from './utils/testEnv';
import {goToContacts} from './utils/contacts';
import {cleanupUser} from './utils/helpers';
import {acceptCall,expectNoCall,expectRemoteAudio,hangup,startCallFromContacts} from './utils/videoCall';
import {isLdapMode} from './utils/ldap';
import query from '../db_apis/query';
import configs from '../configs/configs';

const backend=process.env.BENCH_BACKEND || 'node';
const startedAt=new Date().toISOString();
const users=makeTestUsers('met',['Замер Первый','Замер Второй','Замер Третий']);
const ids:TestUserIds={};
const warmup=10;
const samples=100;
const fileBytes=1024*1024;
const files=new Set<string>();
let env:TestEnv|undefined;
let browserVersion='';
let phase='Подготовка';
let complete=false;

type Api={
  chat:{
    getContacts:(args:object)=>Promise<{chat_groups_id:number}[]>;
    getMsgs:(args:{groupId:number})=>Promise<{rows:{id:number}[]}>;
  };
  webRtc:(args:object)=>Promise<{id:number}>;
};
type Series={name:string,ms:number[],concurrency:number,elapsedMs?:number};
const series:Series[]=[];
const phases:{name:string,startedAt:string,finishedAt:string}[]=[];

// При малом числе повторов высокий перцентиль просто повторял бы максимум.
function summarize({name,ms,concurrency,elapsedMs}:Series) {
  const sorted=ms.slice().sort((a,b)=>a-b);
  const n=sorted.length;
  const rank=(p:number)=>sorted[Math.ceil(n*p/100)-1];
  return {
    name,concurrency,n,min:sorted[0],p50:rank(50),p95:(n>=20)?rank(95):null,
    p99:(n>=100)?rank(99):null,max:sorted[n-1],
    opsPerSecond:(elapsedMs)?n*1000/elapsedMs:null,elapsedMs,samplesMs:ms
  };
}

async function step(name:string,run:()=>Promise<void>) {
  phase=name;
  // Метки UTC для сопоставления с нагрузкой контейнеров. Задержки считаем монотонным таймером.
  const start=new Date().toISOString();
  try {
    await test.step(name,run);
  } finally {
    phases.push({name,startedAt:start,finishedAt:new Date().toISOString()});
  }
}

// Тот же экземпляр ws.js, что в приложении Vite. Импорт выполняется вне замера.
async function getApi(page:Page) {
  return page.evaluateHandle<Api>(`(async()=>{
    const src=await (await fetch('/src/system.js')).text();
    const path=src.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
    const {api}=await import(path?.[1] || '/src/ws.js');
    if (!api?.chat?.getMsgs || !api.webRtc) throw new Error('Не загружен API приложения');
    return api;
  })()`);
}

// Измеряем внутри Chromium. Затраты Playwright на каждый отдельный RPC в выборку не входят.
async function measureReads(api:JSHandle<Api>,groupId:number,lastId:number) {
  for (const kind of ['getconfig','getContacts','getMsgs'] as const) {
    for (const concurrency of ((kind==='getMsgs')?[1,8]:[1])) {
      const name=kind+' × '+concurrency;
      await step(name,async ()=>{
        const result=await api.evaluate(async (client,{kind,groupId,lastId,concurrency,warmup,samples})=>{
          const read=async ()=>{
            if (kind==='getconfig') {
              const res=await fetch('/auth/getconfig',{cache:'no-store',signal:AbortSignal.timeout(15000)});
              return (res.ok) && (typeof (await res.json()).registrationOff==='boolean');
            }
            if (kind==='getContacts') {
              const rows=await client.chat.getContacts({});
              return (Array.isArray(rows)) && rows.some(row=>row.chat_groups_id===groupId);
            }
            const {rows}=await client.chat.getMsgs({groupId});
            return (rows?.length===15) && (rows[14].id===lastId);
          };
          const batch=async (count:number)=>{
            const ms:number[]=[];
            let next=0;
            await Promise.all(Array.from({length:concurrency},async ()=>{
              while (next<count) {
                next++;
                const start=performance.now();
                if (!(await read())) {
                  throw new Error('Некорректный ответ '+kind);
                }
                ms.push(performance.now()-start);
              }
            }));
            return ms;
          };
          await batch(warmup);
          const start=performance.now();
          const ms=await batch(samples);
          return {ms,elapsedMs:performance.now()-start};
        },{kind,groupId,lastId,concurrency,warmup,samples});
        expect(result.ms).toHaveLength(samples);
        series.push({name,concurrency,...result});
      });
    }
  }
}

// Три активных участника группы и отдельный личный контакт для звонка.
// Тестовые данные создаются до замеров. Сообщения пишутся только через приложение.
async function prepareChats() {
  const members=[ids[1]!,ids[2]!,ids[3]!];
  const pair=members.slice(0,2);
  const rows=await query.find0({
    sql:`WITH chats AS (
           INSERT INTO chat_groups(name,insdate,type,status,creator_id)
           VALUES ($1,now(),2,1,$2),($3,now(),1,1,$2) RETURNING id,type
         )
         INSERT INTO chat_groups_members(chat_groups_id,user_id,creator_id,status)
         SELECT id,u,$2,CASE WHEN type=2 THEN 1 END
           FROM chats CROSS JOIN unnest($4::numeric[]) u
          WHERE type=2 OR u<>$5
         RETURNING chat_groups_id,status`,
    params:['Замер '+users[1].login,ids[1],Math.max(...pair)+'_'+Math.min(...pair),members,ids[3]]
  });
  expect(rows).toHaveLength(5);
  const groupId=Number(rows.find((r:{status:number})=>r.status===1).chat_groups_id);
  expect(groupId).toBeGreaterThan(0);
  // Измеряем WS без дополнительной работы Service Worker на каждую рассылку.
  await query.find0({
    sql:`INSERT INTO chat_groups_user_settings(chat_groups_id,user_id,pwa_push)
         SELECT chat_groups_id,user_id,false FROM chat_groups_members WHERE chat_groups_id=$1`,
    params:[groupId]
  });
  return groupId;
}

function observeDelivery(page:Page,groupId:number) {
  // Один монотонный таймер процесса Playwright для отправителя и обоих получателей.
  const times=new Map<number,number>();
  page.on('websocket',socket=>socket.on('framereceived',({payload})=>{
    const prefix='methodFront,1,chatBroadcastMsg,';
    if ((typeof payload!=='string') || (!payload.startsWith(prefix))) {
      return;
    }
    const now=performance.now();
    const msg=JSON.parse(payload.slice(prefix.length));
    if ((msg?.groupId===groupId) && (msg.type===1) && (!times.has(msg.msgId))) {
      times.set(msg.msgId,now);
    }
  }));
  return times;
}

async function measureMessages(api:JSHandle<Api>,groupId:number,received:Map<number,number>[]) {
  const starts=new Map<number,number>();
  const ack:number[]=[];
  const delivery:number[]=[];
  let lastId=0;
  for (let i=0;i<warmup+samples;i++) {
    const start=performance.now();
    const {id,ms}=await api.evaluate(async (client,{groupId,i})=>{
      const params={groupId,type:1,edit:0,txt:'Замер '+String(i).padStart(3,'0')};
      const begin=performance.now();
      const reply=await client.webRtc({type:'chatSendMsgTxt',params});
      return {id:reply?.id,ms:performance.now()-begin};
    },{groupId,i});
    if ((!Number.isSafeInteger(id)) || (id<=lastId)) {
      throw new Error('Некорректный ID отправленного сообщения');
    }
    lastId=id;
    starts.set(id,start);
    if (i>=warmup) {
      ack.push(ms);
    }
  }
  series.push({name:'Отправка до ответа WS',ms:ack,concurrency:1});
  // Ожидание не участвует в замере. Потеря события у любого участника проваливает тест.
  const sent=Array.from(starts.keys());
  await expect.poll(()=>sent.filter(id=>received.every(tab=>tab.has(id))).length,{
    message:'Оба участника должны получить каждое отправленное сообщение по WebSocket'
  }).toBe(sent.length);
  for (const id of sent.slice(warmup)) {
    delivery.push(Math.max(...received.map(tab=>tab.get(id)!))-starts.get(id)!);
  }
  series.push({name:'Вызов Playwright до WS у обоих получателей',ms:delivery,concurrency:1});
  return lastId;
}

async function measureFiles(api:JSHandle<Api>,receiver:Page,groupId:number) {
  const upload:number[]=[];
  const download:number[]=[];
  // Один прогрев. Проверку содержимого и запрос пути для уборки в таймер не включаем.
  for (let i=0;i<=5;i++) {
    const value=65+i;
    const result=await api.evaluate(async (_,{value,groupId,fileBytes})=>{
      const data=new FormData();
      data.append('sample.txt',new Blob([new Uint8Array(fileBytes).fill(value)],{type:'text/plain'}),'sample.txt');
      const headers={type:'o',groupId:String(groupId),token:localStorage.getItem('keyAuth') || ''};
      const start=performance.now();
      const res=await fetch('/files/set',{method:'POST',headers,body:data,signal:AbortSignal.timeout(30000)});
      const ticket=(await res.json()).redisKey;
      if ((!res.ok) || (!/^[0-9a-f]{48}$/.test(ticket))) {
        throw new Error('Ошибка загрузки файла');
      }
      return {ticket,ms:performance.now()-start};
    },{value,groupId,fileBytes});
    const rows=await query.find0({
      sql:'SELECT files FROM chat_pending_uploads WHERE ticket=$1 AND group_id=$2 AND user_id=$3',
      params:[result.ticket,groupId,ids[1]]
    });
    const key=rows[0]?.files?.[0]?.k;
    if ((typeof key!=='string') || (!/^[0-9a-f]{32}$/.test(key))) {
      throw new Error('Нет записи об отправленном вложении');
    }
    files.add(String(groupId).slice(0,2)+'/'+groupId+'/o/'+key);
    const id=await api.evaluate(async (client,{groupId,ticket})=>{
      const params={groupId,type:6,edit:0,txt:JSON.stringify({redisKey:ticket,txt:''})};
      return (await client.webRtc({type:'chatSendMsgTxt',params}))?.id;
    },{groupId,ticket:result.ticket});
    expect(id).toBeGreaterThan(0);
    const ms=await receiver.evaluate(async ({id,key,value,fileBytes})=>{
      const start=performance.now();
      const res=await fetch('/files/get?id='+id+'&kfile='+key,{cache:'no-store',signal:AbortSignal.timeout(30000)});
      const bytes=new Uint8Array(await res.arrayBuffer());
      const elapsed=performance.now()-start;
      if ((!res.ok) || (bytes.length!==fileBytes) || (!bytes.every(b=>b===value))) {
        throw new Error('Вложение получено с ошибкой');
      }
      return elapsed;
    },{id,key,value,fileBytes});
    if (i>0) {
      upload.push(result.ms);
      download.push(ms);
    }
  }
  series.push({name:'Загрузка 1 MiB до билета',ms:upload,concurrency:1},
    {name:'Скачивание 1 MiB другим пользователем',ms:download,concurrency:1});
}

async function measureRestore(page:Page) {
  const ms:number[]=[];
  let challenges=0;
  page.on('websocket',socket=>socket.on('framesent',({payload})=>{
    if ((typeof payload==='string') && (payload.startsWith('authChallenge,'))) {
      challenges++;
    }
  }));
  for (let i=0;i<=5;i++) {
    const before=challenges;
    const start=performance.now();
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('.pro-sidebar').first().waitFor({state:'visible',timeout:20000});
    const elapsed=performance.now()-start;
    expect(challenges).toBeGreaterThan(before);
    if (i>0) {
      ms.push(elapsed);
    }
  }
  series.push({name:'Перезагрузка до входа с challenge',ms,concurrency:1});
}

test('Бэкенды Flow-Ra — сравнительные замеры на dev-стенде',async ()=>{
  env=await setupTestEnv({usersCount:3});
  browserVersion=env.browser.version();
  const [sender,peer,other]=env.pages;
  await registerTestUsers(env.pages,users,ids);
  const groupId=await prepareChats();
  const received=[peer,other].map(page=>observeDelivery(page,groupId));
  for (const n of [1,2,3] as const) {
    const page=env.pages[n-1];
    await openAppLoggedIn(page,users[n]);
    await goToContacts(page);
  }
  // Дожидаемся исходного списка, чтобы фоновая загрузка контактов не попала в замеры.
  for (const page of env.pages) {
    await expect(page.locator('#aside-contacts')).toContainText('Замер '+users[1].login);
  }

  const api=await getApi(sender);
  let lastId=0;
  await step('Доставка группе',async ()=>{
    lastId=await measureMessages(api,groupId,received);
  });
  await measureReads(api,groupId,lastId);
  await step('Передача вложений',()=>measureFiles(api,peer,groupId));
  await api.dispose();
  await step('Восстановление сессии',()=>measureRestore(other));
  await step('Аудиозвонок',async ()=>{
    await startCallFromContacts(sender,users[2].fio);
    await expect(peer.locator('.vcw-incoming')).toBeVisible();
    const start=performance.now();
    await acceptCall(peer);
    await Promise.all([expectRemoteAudio(sender,users[2].fio),expectRemoteAudio(peer,users[1].fio)]);
    series.push({name:'Ответ до звука в обе стороны (UI)',ms:[performance.now()-start],concurrency:1});
    await hangup(sender);
    await Promise.all([expectNoCall(sender),expectNoCall(peer)]);
  });
  complete=true;
});

async function cleanup() {
  try {
    for (const context of env?.contexts || []) {
      await context.close();
    }
    if (files.size) {
      const res=await fetch(configs.filesServer+'/files/del',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({path:Array.from(files)}),signal:AbortSignal.timeout(15000)
      });
      expect(res.ok).toBe(true);
      expect((await res.json()).result).toBe('ok');
    }
  } finally {
    // Общий teardown логирует ошибки удаления. Для замеров сохраняем их как ошибку прогона.
    try {
      const failed:string[]=[];
      for (const user of Object.values(users)) {
        try {
          await cleanupUser(user.login);
        } catch {
          failed.push(user.login);
        }
      }
      expect(failed,'Не удалось удалить тестовых пользователей').toHaveLength(0);
    } finally {
      await teardownTestEnv(env,[]);
    }
  }
}

test.afterEach(async ({},info)=>{
  let cleaned=false;
  try {
    await cleanup();
    cleaned=true;
  } finally {
    const ok=(info.status==='passed') && (!info.errors.length) && (complete) && (cleaned);
    const revision=process.env.BENCH_REVISION || '';
    const metrics=series.map(summarize);
    const report={
      schema:1,backend,revision,startedAt,finishedAt:new Date().toISOString(),
      ok,failedPhase:(ok)?null:((complete)?'Очистка':phase),
      browserVersion,headless:!!process.env.CI,ldap:isLdapMode(),users:3,
      warmup:{messages:warmup,reads:warmup,files:1,restore:1,call:0},
      fileBytes,unit:'ms',percentile:'nearest-rank',phases,metrics
    };
    const format=(value:number|null)=>(value===null)?'—':value.toFixed(2);
    const table=[
      '# Flow-Ra · '+backend+' · '+startedAt,
      '',
      'Ревизия '+(revision || 'не указана')+'.',
      (ok)?'Замеры завершены.':'Неполный прогон. Этап сбоя — '+report.failedPhase+'.',
      'Chromium '+browserVersion+', headless='+report.headless+', LDAP='+report.ldap+'.',
      'Время в мс. Скорость указана только для непрерывных серий чтения.',
      '',
      '| Операция | N | min | p50 | p95 | p99 | max | оп/с |',
      '|---|---:|---:|---:|---:|---:|---:|---:|',
      ...metrics.map(r=>'| '+r.name+' | '+r.n+' | '+[r.min,r.p50,r.p95,r.p99,r.max,r.opsPerSecond].map(format).join(' | ')+' |'),
      ''
    ].join('\n');
    const json=JSON.stringify(report,null,2)+'\n';
    const dir=join(dirname(info.project.outputDir),'history');
    const prefix=join(dir,startedAt.replace(/[:.]/g,'-'));
    await mkdir(dir,{recursive:true});
    await writeFile(prefix+'.json',json);
    await writeFile(prefix+'.md',table);
    await info.attach('backend-metrics.json',{body:json,contentType:'application/json'});
    await info.attach('backend-metrics.md',{body:table,contentType:'text/markdown'});
    console.log(table+'\nФайлы замеров '+prefix+'.{json,md}');
  }
});
