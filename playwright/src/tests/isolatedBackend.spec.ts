import {test,expect} from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vm from 'vm';
import * as crypto from 'crypto';
import * as net from 'net';
import * as stream from 'stream';
import {EventEmitter} from 'events';
import {performance} from 'perf_hooks';
import {spawnSync} from 'child_process';

// Изолированные модульные тесты узлов backend_l1, backend_l2, files и скриптов конфигурации.
// Выполняют реальный код исходников в изолированном VM-контексте с управляемыми заглушками,
// проверяя гонки сокетов, отказы Redis/PostgreSQL, синхронизацию прав/сессий, изоляцию медиа и защиту от SSRF.

const REPO_ROOTS=[
  path.resolve(__dirname,'../../..'),
  path.resolve(__dirname,'../repo_src')
];

const resolveRepoFile=(relPath:string):string=>{
  for (const root of REPO_ROOTS) {
    const candidate=path.resolve(root,relPath);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  // Запасной путь для каталогов backend_l2/{services,configs,db_apis}, копируемых в корень playwright/src
  if (relPath.startsWith('backend_l2/')) {
    const fallback=path.resolve(__dirname,'..',relPath.slice('backend_l2/'.length));
    if (fs.existsSync(fallback)) {
      return fallback;
    }
  }
  throw new Error(`Исходный файл не найден: ${relPath}`);
};

// Лёгкий бинарный кодек для подмены msgpackr внутри изолированного контекста L1
const encodeMock=(val:unknown):Buffer=>Buffer.from(JSON.stringify(val),'utf8');
const decodeMock=(buf:Uint8Array):any=>JSON.parse(Buffer.from(buf).toString('utf8'));
const noop=()=>{};

// Проверка отклонения промиса из другого VM-контекста (где err и Promise имеют собственные прототипы)
async function expectVmRejects(promiseLike:Promise<any>,pattern?:RegExp|string):Promise<void> {
  let rejected=false;
  let message='';
  try {
    await promiseLike;
  } catch (err:any) {
    rejected=true;
    message=String(err?.message ?? err);
  }
  expect(rejected,'Промис должен завершиться ошибкой').toBe(true);
  if (typeof pattern==='string') {
    expect(message).toContain(pattern);
  }
  else if (pattern instanceof RegExp) {
    expect(message).toMatch(pattern);
  }
}

function runIsolated(
  relFile:string,
  mocks:Record<string,any>,
  globals:Record<string,any>={},
  appendCode=''
):any {
  const filename=resolveRepoFile(relFile),
        mod={exports:{}};
  vm.runInNewContext(`${fs.readFileSync(filename,'utf8')}\n${appendCode}`,{
    module:mod,
    exports:mod.exports,
    require:(name:string)=>{
      if (!Object.prototype.hasOwnProperty.call(mocks,name)) {
        throw new Error(`Не подменён модуль ${name} при загрузке ${relFile}`);
      }
      return mocks[name];
    },
    Buffer,
    Uint8Array,
    AbortController,
    AbortSignal,
    URL,
    console:{log:noop,warn:noop,error:noop},
    setTimeout:noop,
    clearTimeout:noop,
    setInterval:()=>({unref:noop}),
    clearInterval:noop,
    queueMicrotask,
    ...globals
  },{filename});
  return mod.exports;
}

function loadL2Normalized(relUnderL2:string,deps:Record<string,any>):any {
  const filename=resolveRepoFile(`backend_l2/${relUnderL2}.js`),
        mod={exports:{}};
  vm.runInNewContext(fs.readFileSync(filename,'utf8'),{
    module:mod,
    exports:mod.exports,
    require:(name:string)=>{
      if ((name==='crypto') || (name==='net')) {
        return (name==='crypto')?crypto:net;
      }
      const key=name.replace(/^(\.\.\/|\.\/)+/,'').replace(/\.js$/,'');
      if (!Object.prototype.hasOwnProperty.call(deps,key)) {
        throw new Error(`Нет заглушки ${key} для backend_l2/${relUnderL2}.js`);
      }
      return deps[key];
    },
    Buffer,
    Uint8Array,
    URL,
    setTimeout,
    clearTimeout,
    setInterval:()=>({unref:noop}),
    clearInterval,
    console:{log:noop,warn:noop,error:noop}
  },{filename});
  return mod.exports;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. Шлюз L1 (backend_l1/services/webSocket.js): гонки входа, 2FA, kickUser, callL2
// ═══════════════════════════════════════════════════════════════════════════

interface GatewayHarnessOptions {
  set?:(...args:any[])=>Promise<any>;
  set2faB1?:(...args:any[])=>Promise<any>;
  setClient?:(...args:any[])=>Promise<any>;
  stateChangeB1?:(...args:any[])=>Promise<any>;
  ipBlocked?:boolean;
}

function createGatewayHarness(opts:GatewayHarnessOptions={}) {
  let checkErrCalls=0;
  const stateChanges:Array<{state:boolean;authId:number}>=[];
  const timers:Array<()=>void>=[];
  const gateway=runIsolated('backend_l1/services/webSocket.js',{
    ws:{Server:EventEmitter,OPEN:1},
    msgpackr:{encode:encodeMock,decode:decodeMock},
    crypto,
    perf_hooks:{performance},
    'node:stream':stream,
    '../configs/configs.js':{auth:{countSecondBlock:10}},
    './common.js':{
      getIP:()=>'10.0.0.5',
      isGatewayPeer:(req:any)=>req?.isPeer===true,
      normLang:(l:any)=>((typeof l==='string')?l:null),
      msg:(key:string)=>key,
      pushTxt:(k:string,v?:any)=>({k,v}),
      wsCloseReason:(r:string)=>String(r ?? '').slice(0,80),
      checkErr:async ()=>{
        checkErrCalls++;
        return true;
      }
    },
    './redis.js':{
      getB1Key:()=>'b1-secret',
      client:{
        exists:async ()=>(opts.ipBlocked)?1:0,
        get:async ()=>(opts.ipBlocked)?'2':null,
        del:async ()=>1,
        expire:async ()=>1,
        sendCommand:async ()=>'OK'
      }
    },
    './apiRelay.js':{
      connect:()=>({api:{},call:async ()=>false,notify:noop,onClose:noop})
    },
    './pwaPush.js':{sendPushNotification:async ()=>true}
  },{
    setTimeout:(fn:()=>void)=>{
      timers.push(fn);
      return timers.length;
    }
  });

  gateway.api.auth={
    set:opts.set ?? (async ()=>encodeMock({data:{res:true,user:{id:42,authId:7}}})),
    ...(opts.set2faB1?{set2faB1:opts.set2faB1}:{}),
    ...(opts.setClient?{setClient:opts.setClient}:{}),
    stateChangeB1:opts.stateChangeB1 ?? (async (state:boolean,authId:number)=>{
      stateChanges.push({state,authId});
      return encodeMock({data:{ok:true}});
    })
  };

  const openClient=async (keySocket='temp')=>{
    const ws:any=new EventEmitter();
    const replies:Array<{header:string;data:any}>=[];
    const textFrames:string[]=[];
    let closedReason:string|null=null;
    let tcpDestroyed=false;
    ws.readyState=1;
    ws.send=(data:any)=>{
      if (Buffer.isBuffer(data)) {
        const offset=4+data.readUInt32BE(0);
        replies.push({
          header:data.toString('utf8',4,offset),
          data:decodeMock(data.subarray(offset)).data
        });
      }
      else {
        textFrames.push(String(data));
      }
    };
    ws.close=(_code?:number,reason?:string)=>{
      closedReason=reason ?? '';
      ws.readyState=3;
    };
    gateway.keysSockets[keySocket]=ws;
    await gateway.server.listeners('connection')[0](
      ws,
      {first:'api',keySocket},
      {destroy:()=>{tcpDestroyed=true;}}
    );
    const onMessage=ws.listeners('message')[0];
    const onClose=ws.listeners('close')[0];
    return {
      ws,
      replies,
      textFrames,
      getClosedReason:()=>closedReason,
      isTcpDestroyed:()=>tcpDestroyed,
      send:(frame:string)=>onMessage(frame),
      loginRestore:(sessionKey='session')=>onMessage('auth,'+JSON.stringify({
        login:sessionKey,
        pwd:true,
        visContacts:true,
        pwaEndpoint:null
      })),
      loginPassword:(login:string,pwd:string)=>onMessage('auth,'+JSON.stringify({
        login,
        pwd,
        visContacts:true,
        pwaEndpoint:null
      })),
      login2fa:(token2fa:string,code2fa:string)=>onMessage('auth,'+JSON.stringify({
        token2fa,
        code2fa,
        visContacts:true,
        pwaEndpoint:null
      })),
      close:async ()=>{
        ws.readyState=3;
        await onClose();
      }
    };
  };

  const openGateway=async ()=>{
    const ws:any=new EventEmitter();
    const sentFrames:string[]=[];
    ws.readyState=1;
    ws.send=(data:any)=>{
      sentFrames.push((Buffer.isBuffer(data))?'<bin>':String(data));
    };
    await gateway.server.listeners('connection')[0](
      ws,
      {first:'gateway',isPeer:true,keySocket:'gw1'},
      {destroy:noop}
    );
    const onMessage=ws.listeners('message')[0];
    return {
      ws,
      sentFrames,
      send:(frame:string)=>onMessage(frame)
    };
  };

  return {
    gateway,
    openClient,
    openGateway,
    timers,
    stateChanges,
    getCheckErrCalls:()=>checkErrCalls
  };
}

test.describe('Изолированные модульные тесты безопасности и стабильности backend',()=>{
  test('L1 webSocket: после успешного входа сервер отвечает на первый вызов метода',async ()=>{
    const harness=createGatewayHarness();
    const client=await harness.openClient('temp1');
    await client.loginRestore('sess1');
    await client.send('method,getIdForCamsRoom,1,[]');
    expect(client.replies[0]?.data?.auth).toBe(true);
    expect(client.replies.map(r=>r.header)).toEqual(['authRes','methodRes,1']);
  });

  test('L1 webSocket: запоздалый ответ на вход не регистрирует закрытый сокет и сбрасывает stateChangeB1',async ()=>{
    let resolveAuth!:(val:any)=>void;
    let notifyStarted!:()=>void;
    const started=new Promise<void>(r=>{notifyStarted=r;});
    const response=new Promise<any>(r=>{resolveAuth=r;});
    let attempts=0;

    const harness=createGatewayHarness({
      set:()=>{
        attempts++;
        notifyStarted();
        return response;
      }
    });
    const client=await harness.openClient('temp2');
    const firstLogin=client.loginRestore('sess2');
    await started;
    // Повторный auth во время authInProgress игнорируется
    const duplicateLogin=client.loginRestore('sess2');
    await client.close();
    resolveAuth(encodeMock({data:{res:true,user:{id:42,authId:77}}}));
    await Promise.all([firstLogin,duplicateLogin]);

    expect(attempts).toBe(1);
    expect(Object.keys(harness.gateway.keysSockets)).toEqual([]);
    expect(client.replies).toEqual([]);
    expect(harness.stateChanges).toEqual([{state:false,authId:77}]);
  });

  test('L1 webSocket: отказ восстановления сессии по ключу не блокирует общий IP и возвращает srv.wrongLoginPwd',async ()=>{
    const harness=createGatewayHarness({
      set:async ()=>encodeMock({data:{res:false}}),
      ipBlocked:true
    });
    const client=await harness.openClient('temp3');
    await client.loginRestore('expired_session');

    expect(harness.getCheckErrCalls()).toBe(0);
    expect(client.replies[0]?.data?.auth).toBe(false);
    expect(client.replies[0]?.data?.message).toBe('srv.wrongLoginPwd');
  });

  test('L1 webSocket: недоступность L2 при входе по паролю и по 2FA не увеличивает счётчик ошибок IP',async ()=>{
    const harness=createGatewayHarness({
      set:async ()=>false,
      set2faB1:async ()=>encodeMock({data:{res:false,twoFactorStep:true,message:'srv.authUnavailable'}})
    });
    const c1=await harness.openClient('pwd_unavail');
    await c1.loginPassword('ivan','Secret1!');
    expect(c1.replies[0]?.data?.auth).toBe(false);
    expect(c1.replies[0]?.data?.message).toBe('srv.authUnavailable');

    const c2=await harness.openClient('twofa_unavail');
    await c2.login2fa('tok123','123456');
    expect(c2.replies[0]?.data?.auth).toBe(false);
    expect(c2.replies[0]?.data?.twoFactorStep).toBe(true);
    expect(c2.replies[0]?.data?.message).toBe('srv.authUnavailable');

    expect(harness.getCheckErrCalls()).toBe(0);
  });

  test('L1 webSocket: браузерный вход с login="esp32" не переключает соединение в режим камеры',async ()=>{
    let setClientCalled=false;
    const harness=createGatewayHarness({
      set:async ()=>encodeMock({data:{res:false}}),
      setClient:async ()=>{
        setClientCalled=true;
        return JSON.stringify({data:{res:true}});
      }
    });
    const client=await harness.openClient('spoof_esp32');
    await client.loginPassword('esp32','any');

    expect(setClientCalled).toBe(false);
    expect(client.ws.typeWs).toBe('auth');
    expect(client.replies[0]?.data?.auth).toBe(false);
  });

  test('L1 webSocket: kickUser закрывает только отозванные ключи (включая uid=0) и шлёт sessionHash на exceptKey',async ()=>{
    const harness=createGatewayHarness({
      set:async (login:string)=>encodeMock({data:{res:true,user:{id:42,authId:(login==='k_keep')?1:2}}})
    });
    const gw=await harness.openGateway();
    const kept=await harness.openClient('init_keep');
    const revoked=await harness.openClient('init_rev');
    await kept.loginRestore('k_keep');
    await revoked.loginRestore('k_rev');

    await gw.send('kickUser,'+JSON.stringify({
      userId:42,
      keys:['k_rev'],
      exceptKey:'k_keep',
      hash:'rotated_hash_99'
    }));

    expect(revoked.getClosedReason()).toBe('Auth revoked');
    expect(kept.getClosedReason()).toBeNull();
    expect(kept.textFrames.some(f=>f.includes('methodFront,1,sessionHash,') && f.includes('rotated_hash_99'))).toBe(true);

    // Отзыв по списку ключей при userId=0 (выход из сессии, когда запись уже удалена из Redis)
    const anon=await harness.openClient('init_zero');
    await anon.loginRestore('k_zero');
    await gw.send('kickUser,'+JSON.stringify({userId:0,keys:['k_zero']}));
    expect(anon.getClosedReason()).toBe('Auth revoked');
  });

  test('L1 webSocket: callL2 с AbortSignal не ждёт переподключения L2 и прерывается по abort',async ()=>{
    const harness=createGatewayHarness();
    const gw=await harness.openGateway();
    await gw.send('authClientMicro,gw_node_1,common,'+JSON.stringify(['forms.admin.users.setUser']));

    const ac=new AbortController();
    const pendingCall=harness.gateway.callL2('forms.admin.users.setUser',[{login:'u'},'ip'],ac.signal);
    ac.abort();
    expect(await pendingCall).toBe(false);

    // Если все соединения модуля закрыты, вызов с signal мгновенно возвращает false без очереди
    gw.ws.readyState=3;
    await gw.ws.listeners('close')[0]();
    const ac2=new AbortController();
    expect(await harness.gateway.callL2('forms.admin.users.setUser',[{login:'u'},'ip'],ac2.signal)).toBe(false);
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. Транзакции и пул PostgreSQL (database.js, configs.js, database-env.sh, docker-service-resources.jq)
  // ═══════════════════════════════════════════════════════════════════════════

  async function createManualTxHarness(commitResult='COMMIT') {
    const events:string[]=[];
    let timeoutFn:(()=>Promise<void>)|undefined;
    const client={
      query:async (sql:string)=>{
        events.push(sql);
        return {command:(sql==='COMMIT')?commitResult:sql,rows:[]};
      },
      release:(discard?:any)=>{
        events.push((discard)?'release:discard':'release');
      }
    };
    const db=runIsolated('backend_l2/services/database.js',{
      '../configs/configs.js':{database:{dbtype:'pg',pool:{max:40,idleTimeoutMillis:300000}}},
      '../db_apis/query.js':{}
    },{
      pool:{connect:async ()=>client},
      setTimeout:(fn:()=>Promise<void>)=>{timeoutFn=fn;return 1;}
    },'poolPromise=pool;');
    const tx=await db.simpleExecute({sql:'change',isManualCommit:true});
    return {db,tx,events,triggerTimeout:async ()=>{await timeoutFn?.();}};
  }

  test('L2 database: после отката по таймеру поздний manualCommit отклоняется',async ()=>{
    const {tx,events,triggerTimeout}=await createManualTxHarness();
    await triggerTimeout();
    await expectVmRejects(tx.manualCommit());
    expect(events).toEqual(['BEGIN','change','ROLLBACK','release']);
  });

  test('L2 database: если PostgreSQL вернул ROLLBACK вместо COMMIT, фиксация отклоняется с одним release',async ()=>{
    const {tx,events}=await createManualTxHarness('ROLLBACK');
    await expectVmRejects(tx.manualCommit());
    expect(events.filter(e=>e.startsWith('release')).length).toBe(1);
  });

  test('L2 database: при успешной фиксации с beforeCommit таймер не возвращает соединение повторно',async ()=>{
    const {tx,events,triggerTimeout}=await createManualTxHarness();
    const commitPromise=tx.manualCommit(async (conn:any)=>{
      await conn.query('revoke');
    });
    await triggerTimeout();
    await commitPromise;
    expect(events).toEqual(['BEGIN','change','revoke','COMMIT','release']);
  });

  test('L2 database: database.transaction откатывает при ошибке и выбраковывает соединение при сбое ROLLBACK',async ()=>{
    const events:string[]=[];
    const client={
      query:async (sql:string)=>{
        events.push(sql);
        if (sql==='ROLLBACK') {
          throw new Error('broken socket');
        }
        return {command:sql,rows:[]};
      },
      release:(discard?:any)=>{
        events.push((discard)?'release:discard':'release');
      }
    };
    const db=runIsolated('backend_l2/services/database.js',{
      '../configs/configs.js':{database:{dbtype:'pg'}},
      '../db_apis/query.js':{}
    },{pool:{connect:async ()=>client}},'poolPromise=pool;');

    await expectVmRejects(db.transaction(async (conn:any)=>{
      await conn.query('INSERT 1');
      throw new Error('business fail');
    }),'business fail');
    expect(events).toEqual(['BEGIN','INSERT 1','ROLLBACK','release:discard']);
  });

  test('L2 configs: настройки пула PostgreSQL PG_POOL_MAX=40 и PG_POOL_IDLE_TIMEOUT_MS=300000 и переопределение env',()=>{
    const loadConfigs=(env:Record<string,string|undefined>)=>runIsolated(
      'backend_l2/configs/configs.js',
      {},
      {process:{env}}
    );
    const defCfg=loadConfigs({});
    expect(defCfg.database.pool.max).toBe(40);
    expect(defCfg.database.pool.idleTimeoutMillis).toBe(300000);

    const customCfg=loadConfigs({PG_POOL_MAX:'75',PG_POOL_IDLE_TIMEOUT_MS:'120000'});
    expect(customCfg.database.pool.max).toBe(75);
    expect(customCfg.database.pool.idleTimeoutMillis).toBe(120000);

    // PG_POOL_MAX=0 зажимается минимум в 1, а PG_POOL_IDLE_TIMEOUT_MS=0 разрешён
    const zeroCfg=loadConfigs({PG_POOL_MAX:'0',PG_POOL_IDLE_TIMEOUT_MS:'0'});
    expect(zeroCfg.database.pool.max).toBe(1);
    expect(zeroCfg.database.pool.idleTimeoutMillis).toBe(0);
  });

  test('Скрипты database-env.sh и docker-service-resources.jq: дефолты и валидация границ пула и ресурсов',()=>{
    const jqCheck=spawnSync('jq',['--version'],{encoding:'utf8'});
    if (jqCheck.status!==0) {
      // В минимальном контейнере без jq проверка скриптов оболочки пропускается (configs.js проверен выше)
      return;
    }
    const dbEnvScript=resolveRepoFile('scripts/database-env.sh');
    const resJqFile=resolveRepoFile('scripts/docker-service-resources.jq');
    const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),'flowra-cfg-test-'));
    try {
      const cfgPath=path.join(tmpDir,'configs.json');
      const baseCfg={
        postgres:{
          adminPassword:'adm_secret',
          appUser:'flow_app',
          appPassword:'app_secret',
          database:'flow_db'
        },
        redis:{password:'redis_secret'}
      };
      fs.writeFileSync(cfgPath,JSON.stringify(baseCfg));

      const clientDef=spawnSync('bash',[dbEnvScript,'client',cfgPath],{encoding:'utf8'});
      expect(clientDef.status).toBe(0);
      expect(JSON.parse(clientDef.stdout)).toEqual({
        PG_USER:'flow_app',
        PG_PWD:'app_secret',
        PG_DB:'flow_db',
        PG_POOL_MAX:'40',
        PG_POOL_IDLE_TIMEOUT_MS:'300000'
      });

      const pgDef=spawnSync('bash',[dbEnvScript,'postgres',cfgPath],{encoding:'utf8'});
      expect(pgDef.status).toBe(0);
      expect(JSON.parse(pgDef.stdout).PG_WORK_MEM_MB).toBe('32');

      const pgResDef=spawnSync('jq',['-c','--arg','project','postgres','-f',resJqFile,cfgPath],{encoding:'utf8'});
      expect(pgResDef.status).toBe(0);
      expect(JSON.parse(pgResDef.stdout)).toEqual({cpus:4,memoryMb:6000,workMemMb:32});

      // Проверка кастомных параметров и ограничения EXPORT_WORKERS <= 8
      const customPath=path.join(tmpDir,'custom.json');
      fs.writeFileSync(customPath,JSON.stringify({
        postgres:{
          ...baseCfg.postgres,
          cpus:6,
          memoryMb:8192,
          workMemMb:48,
          poolMax:64,
          poolIdleTimeoutMs:180000
        }
      }));
      const clientCustom=spawnSync('bash',[dbEnvScript,'client',customPath],{encoding:'utf8'});
      expect(clientCustom.status).toBe(0);
      expect(JSON.parse(clientCustom.stdout).PG_POOL_MAX).toBe('64');
      expect(JSON.parse(clientCustom.stdout).PG_POOL_IDLE_TIMEOUT_MS).toBe('180000');

      const l2Res=spawnSync(
        'jq',
        ['-c','--arg','project','backend_l2','-f',resJqFile],
        {input:JSON.stringify({env:{EXPORT_WORKERS:20}}),encoding:'utf8'}
      );
      expect(l2Res.status).toBe(0);
      expect(JSON.parse(l2Res.stdout)).toEqual({workers:{EXPORT_WORKERS:8},cpus:9});

      // Невалидный poolMax > 500 и запрещённый appUser="postgres" должны завершаться ошибкой
      const badPoolPath=path.join(tmpDir,'bad_pool.json');
      fs.writeFileSync(badPoolPath,JSON.stringify({postgres:{...baseCfg.postgres,poolMax:501}}));
      expect(spawnSync('bash',[dbEnvScript,'client',badPoolPath],{encoding:'utf8'}).status).not.toBe(0);

      const badUserPath=path.join(tmpDir,'bad_user.json');
      fs.writeFileSync(badUserPath,JSON.stringify({postgres:{...baseCfg.postgres,appUser:'postgres'}}));
      expect(spawnSync('bash',[dbEnvScript,'client',badUserPath],{encoding:'utf8'}).status).not.toBe(0);
    } finally {
      fs.rmSync(tmpDir,{recursive:true,force:true});
    }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. Сессии, синхронизация прав и очередь rep_session_sync (common.js, userSessions.js)
  // ═══════════════════════════════════════════════════════════════════════════

  test('L2 common: getUserRedis работает строго с Redis и не обращается к PostgreSQL, getCheckRight поддерживает массив прав',async ()=>{
    const store=new Map<string,string>([['usr_key1',JSON.stringify({id:7,fio:'User'})]]);
    const common=runIsolated('backend_l2/services/common.js',{
      './redis.js':{client:{get:async (k:string)=>store.get(k) ?? null}},
      '../configs/configs.js':{database:{dbtype:'pg'}}
    });
    expect((await common.getUserRedis('key1'))?.json).toBe(store.get('usr_key1'));
    expect(await common.getUserRedis('missing')).toBe(false);
    expect(await common.getUserRedis('')).toBe(false);

    const rights=[{RIGHT_ID:1004,RIGHT_SYSNAME:'Admin'}];
    expect(common.getCheckRight('Admin',rights)).toBe(true);
    expect(common.getCheckRight(['Moderator','Admin'],rights)).toBe(true);
    expect(common.getCheckRight(['Moderator','Operator'],rights)).toBe(false);
  });

  const adminRights=[{RIGHT_ID:1004,RIGHT_SYSNAME:'Admin'}];

  function createSessionSyncFixture() {
    const baseSession={id:42,authId:7,ip:'test',rights:adminRights};
    const data=new Map<string,string>(
      ['a','b'].map(key=>['usr_'+key,JSON.stringify({...baseSession,keyu:key})])
    );
    const jobs:any[]=[];
    const kicks:any[]=[];
    const index=new Set<string>();
    const state:{
      version:number;
      online:boolean;
      gets:number;
      userDeleted:boolean;
      failDel?:boolean;
      failPatch?:string|null;
      onRestore?:()=>Promise<void>;
    }={version:0,online:false,gets:0,userDeleted:false};

    const client:any={
      isReady:true,
      get:async (key:string)=>{
        state.gets++;
        return data.get(key) ?? null;
      },
      mGet:async (names:string[])=>names.map(n=>data.get(n) ?? null),
      del:async (keys:string|string[])=>{
        if (state.failDel) {
          throw new Error('DEL');
        }
        for (const key of [keys].flat()) {
          data.delete(key);
        }
      },
      multi:()=>({
        sAdd(_name:string,key:string){
          for (const k of [key].flat()) {
            index.add(k);
          }
          return this;
        },
        expire(){
          return this;
        },
        async exec(){}
      }),
      sMembers:async ()=>Array.from(index),
      sRem:async (_name:string,keys:string[])=>keys.forEach(key=>index.delete(key)),
      sendCommand:async (rawArgs:string[])=>{
        const [cmd,arg1,_arg2,arg3,...rest]=rawArgs;
        if (cmd==='SCAN') {
          const usrKeys=Array.from(data.keys()).filter(k=>k.startsWith('usr_'));
          return ['0',usrKeys];
        }
        const script=arg1;
        const name=arg3;
        if (script.includes('EXISTS')) {
          const live=rest.slice(0,-1).filter(k=>data.has(k)).map(k=>k.slice(4));
          live.forEach(k=>index.add(k));
          index.add('*');
          return live;
        }
        if (state.failPatch===name) {
          throw new Error('EVAL');
        }
        if (data.get(name)!==rest[0]) {
          return 0;
        }
        data.set(name,rest[1]);
        return 1;
      }
    };

    const query={
      find0:async ({sql,params}:{sql:string;params:any[]})=>{
        if (sql.includes('FROM rep_session_sync s')) {
          return JSON.parse(JSON.stringify(jobs)).map((j:any)=>({
            ...j,
            deleted:(state.userDeleted && (j.rights_version!==null))
          }));
        }
        if (sql.startsWith('DELETE FROM rep_session_sync')) {
          const idx=jobs.findIndex(job=>job.id===params[0]);
          if (idx>=0) {
            jobs.splice(idx,1);
          }
          return [];
        }
        if (sql.startsWith('SELECT key_socket')) {
          if (state.userDeleted) {
            return [];
          }
          return ['a','b',...Array.from({length:100},(_,i)=>'old'+i)].map(key_socket=>({key_socket}));
        }
        if (sql.includes('u.rights_version')) {
          if (state.userDeleted) {
            return [];
          }
          const snapshot={
            hash:'h'+state.version,
            rights_version:state.version,
            rights:(state.version)?null:adminRights
          };
          if (sql.includes('rep_users_auth')) {
            await state.onRestore?.();
          }
          return [snapshot];
        }
        if (sql.includes('SET state=true')) {
          state.online=true;
          return [{id:7}];
        }
        throw new Error(`Неожиданный SQL в тесте: ${sql}`);
      }
    };

    let jobSeq=0;
    const db={
      transaction:(work:(conn:any)=>Promise<any>)=>work({
        query:async (sql:string,params:any[])=>{
          if (sql.includes('INSERT INTO rep_session_sync')) {
            const rights=sql.includes('rights_version');
            const job={
              id:++jobSeq,
              user_id:42,
              rights_version:(rights)?++state.version:null,
              revoked_keys:(rights)?[]:params[1],
              keep_key:null
            };
            jobs.push(JSON.parse(JSON.stringify(job)));
            return {rows:[job]};
          }
          return {rows:[{user_id:42,rights_id:1004}]};
        }
      })
    };

    const gateway={
      readyState:1,
      OPEN:1,
      send:(msg:string)=>kicks.push(JSON.parse(msg.slice('kickUser,'.length)))
    };

    const boot=()=>{
      const deps={
        redis:{client},
        'services/redis':{client},
        'configs/configs':{database:{dbtype:'pg'},redis:{ex:28800}},
        'services/database':db,
        'db_apis/query':query,
        'services/webSocketClient':{wsClient:{gateway}}
      };
      const common=loadL2Normalized('services/common',deps);
      const sessions=loadL2Normalized('forApi/userSessions',{...deps,'services/common':common});
      const readUser=async (key:string)=>{
        const res=await common.getUserRedis(key);
        return (res)?JSON.parse(res.json):false;
      };
      return {
        common,
        sessions,
        readUser,
        restore:()=>sessions.activateSession('a',baseSession,true,null,null)
      };
    };

    return {state,data,jobs,kicks,index,boot,gateway,client,...boot()};
  }

  test('L2 userSessions: восстановление со старым снимком не возвращает снятое право',async ()=>{
    const {state,sessions,restore,readUser}=createSessionSyncFixture();
    let notifyRead!:()=>void;
    let resumeRestore!:()=>void;
    const readDone=new Promise<void>(r=>{notifyRead=r;});
    const resumeGate=new Promise<void>(r=>{resumeRestore=r;});
    state.onRestore=()=>{
      notifyRead();
      return resumeGate;
    };

    const pendingRestore=restore();
    await readDone;
    await sessions.changeRights(1004,42,async ()=>{});
    expect((await readUser('a')).rights).toBe(false);
    resumeRestore();
    expect((await pendingRestore).rights).toBe(false);
    expect((await readUser('a')).rightsVersion).toBe(1);
    expect((await readUser('b')).rights).toBe(false);
  });

  test('L2 userSessions: сбой обновления одной сессии блокирует старые права до повтора и не мешает остальным',async ()=>{
    const {state,data,sessions,readUser,jobs,boot}=createSessionSyncFixture();
    state.failPatch='usr_a';
    await sessions.changeRights(1004,42,async ()=>{});
    expect(jobs.length).toBe(1);
    expect(JSON.parse(data.get('usr_a')!).rights).toBeTruthy();
    expect((await readUser('a')).rights).toBe(false);
    expect(JSON.parse(data.get('usr_b')!).rights).toBe(false);

    const next=boot();
    const retry=await next.sessions.startSessionSync();
    expect((await next.readUser('a')).rights).toBe(false);
    await new Promise(setImmediate);
    state.failPatch=null;
    retry();
    await new Promise(setImmediate);
    expect(jobs.length).toBe(0);
    expect(JSON.parse(data.get('usr_a')!).rights).toBe(false);
  });

  test('L2 userSessions: выход при отказе DEL закрывает только нужный ключ и переживает перезапуск до подключения L1',async ()=>{
    const {state,sessions,readUser,jobs,kicks,gateway,boot,data}=createSessionSyncFixture();
    state.failDel=true;
    await sessions.logout('a');
    expect(kicks[0].keys).toEqual(['a']);
    expect(await readUser('a')).toBe(false);
    expect(await readUser('b')).toBeTruthy();
    expect(data.has('usr_a')).toBe(true);

    gateway.readyState=0;
    const next=boot();
    const retry=await next.sessions.startSessionSync();
    expect(await next.readUser('a')).toBe(false);
    await new Promise(setImmediate);
    gateway.readyState=1;
    state.failDel=false;
    retry();
    await new Promise(setImmediate);
    expect(kicks[1].keys).toEqual(['a']);
    expect(jobs.length).toBe(0);
    expect(data.has('usr_a')).toBe(false);
    expect(await next.readUser('b')).toBeTruthy();
  });

  test('L2 userSessions: сбой Redis при восстановлении сохраняет состояние присутствия остальных вкладок',async ()=>{
    const {state,restore}=createSessionSyncFixture();
    state.failPatch='usr_a';
    for (const online of [false,true]) {
      state.online=online;
      await expectVmRejects(restore(),/EVAL/);
      expect(state.online).toBe(online);
    }
  });

  test('L2 userSessions: истёкшие ключи исключаются из индекса до чтения профилей',async ()=>{
    const {sessions,state,readUser}=createSessionSyncFixture();
    await sessions.syncUserSessionsRedis(42,{fio:'Обновлённое Имя'});
    expect(state.gets).toBe(2);
    expect((await readUser('b')).fio).toBe('Обновлённое Имя');
  });

  test('L2 common.patchSession: CAS сохраняет более новые права и hash и не воскрешает удалённый ключ',async ()=>{
    const {common,client,data,readUser}=createSessionSyncFixture();
    const origSend=client.sendCommand;
    client.sendCommand=async (args:string[])=>{
      client.sendCommand=origSend;
      data.set('usr_a',JSON.stringify({id:42,rightsVersion:2,rights:false,hash:'new_hash'}));
      return origSend(args);
    };
    await common.patchSession('a',{lang:'en',rightsVersion:1,rights:adminRights,hash:'old_hash'});
    const current=await readUser('a');
    expect(current.lang).toBe('en');
    expect(current.rights).toBe(false);
    expect(current.hash).toBe('new_hash');

    client.sendCommand=async (args:string[])=>{
      data.delete('usr_a');
      return origSend(args);
    };
    expect(await common.patchSession('a',{lang:'ru'})).toBe(false);
    expect(await readUser('a')).toBe(false);
  });

  test('L2 common.getUserRedis: черновик входа недоступен, а сбой Redis с throwOnError пробрасывает ошибку',async ()=>{
    const {common,data,client,readUser}=createSessionSyncFixture();
    data.set('usr_a',JSON.stringify({id:42,pending:true}));
    expect(await readUser('a')).toBe(false);
    client.isReady=false;
    expect(await readUser('b')).toBe(false);
    await expectVmRejects(common.getUserRedis('b',true),/Redis/);
  });

  test('L2 userSessions: физическое удаление пользователя без журнала очищает осиротевшие сессии через SCAN',async ()=>{
    const {state,data,jobs,kicks,boot}=createSessionSyncFixture();
    data.set('usrk_a','1');
    data.set('usr_other',JSON.stringify({id:99,fio:'Чужой'}));
    state.userDeleted=true;
    jobs.push({id:55,user_id:42,rights_version:3,revoked_keys:[],keep_key:null});

    const next=boot();
    await next.sessions.startSessionSync();
    await new Promise(setImmediate);

    expect(await next.readUser('a')).toBe(false);
    expect(data.has('usr_a')).toBe(false);
    expect(data.has('usrk_a')).toBe(false);
    expect(data.has('usr_b')).toBe(false);
    expect(data.has('usr_other')).toBe(true);
    expect(kicks.some(k=>k.userId===42)).toBe(true);
    expect(jobs.length).toBe(0);
  });

  test('L2 userSessions: запись триггера queue_deleted_sessions в rep_session_sync отзывает ключи при старте/опросе',async ()=>{
    const {data,jobs,kicks,boot}=createSessionSyncFixture();
    // Имитация строки, созданной триггером AFTER DELETE ON rep_users_auth
    jobs.push({id:88,user_id:42,rights_version:null,revoked_keys:['a'],keep_key:null});

    const next=boot();
    await next.sessions.startSessionSync();
    await new Promise(setImmediate);

    expect(kicks).toEqual([{userId:42,keys:['a']}]);
    expect(data.has('usr_a')).toBe(false);
    expect(data.has('usr_b')).toBe(true);
    expect(jobs.length).toBe(0);
  });

  test('L2 groupMemberAdminAgreement: при одобрении заявки (agree=3) в историю пишется ID нового участника',async ()=>{
    let saved:any;
    const approve=loadL2Normalized('api/chat/groupMemberAdminAgreement',{
      'services/common':{getUserRedis:async ()=>({json:JSON.stringify({id:42})})},
      'db_apis/query':{find0:async ()=>[{val:{agree:3,groupInfo:{type:3},usrNew:{id:44}}}]},
      'forApi/getSqlUserBroadcast':()=>'',
      setMsgTxt:async (params:any)=>{
        saved=params;
        return {msgId:9};
      }
    });
    const result=await approve({agree:3,chatGroupsId:1,msgId:8},'key');
    expect(saved.type).toBe(8);
    expect(saved.txt).toBe('44');
    expect(saved.txt).toBe(String(result.usrNew.id));
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. Изоляция медиакомнат (media.js), SSRF Web Push и файловый контроллер (filesDel/filesGet)
  // ═══════════════════════════════════════════════════════════════════════════

  test('L1 media: consumeNew отклоняет продюсер из соседней комнаты того же роутера и пустой producerId',async ()=>{
    let servedApi:any=null;
    let prodSeq=0;
    const knownProducers=new Set<string>();
    const fakeRouter={
      rtpCapabilities:{codecs:[]},
      canConsume:({producerId}:{producerId:string})=>knownProducers.has(producerId),
      createWebRtcTransport:async ()=>({
        id:'tr_'+(++prodSeq),
        closed:false,
        close:noop,
        iceParameters:{},
        iceCandidates:[],
        dtlsParameters:{},
        observer:new EventEmitter(),
        on:noop,
        produce:async ({kind}:{kind:string})=>{
          const id=`prod_${++prodSeq}`;
          knownProducers.add(id);
          return {id,kind,closed:false,close:noop,observer:new EventEmitter()};
        },
        consume:async ({producerId}:{producerId:string})=>({
          id:'cons_'+producerId,
          producerId,
          kind:'video',
          rtpParameters:{},
          type:'simple',
          producerPaused:false,
          closed:false,
          close:noop,
          observer:new EventEmitter()
        })
      })
    };
    const fakeWorker:any=new EventEmitter();
    fakeWorker.createRouter=async ()=>fakeRouter;
    fakeWorker.close=noop;

    runIsolated('backend_l1/services/media.js',{
      mediasoup:{createWorker:async ()=>fakeWorker},
      '../configs/configs.js':{rtc:{workers:1,port:0,listenIp:'127.0.0.1'}},
      child_process:{spawn:noop},
      perf_hooks:{performance},
      './apiRelay.js':{
        connect:()=>({call:async ()=>true,notify:noop}),
        serve:(_role:string,apiObj:any)=>{servedApi=apiObj;}
      }
    });

    expect(servedApi).not.toBeNull();
    // Комната A (участники 1 и 2) и комната B (участник 3) на одном и том же fakeRouter
    await servedApi.join({rid:'roomA',kind:'call',roomId:'roomA',uid:1,sid:101,user:{id:1,fio:'U1'}});
    await servedApi.join({rid:'roomA',kind:'call',roomId:'roomA',uid:2,sid:102,user:{id:2,fio:'U2'}});
    await servedApi.join({rid:'roomB',kind:'call',roomId:'roomB',uid:3,sid:103,user:{id:3,fio:'U3'}});

    await servedApi.webRtc({rid:'roomA',uid:1,sid:101},{type:'createWebRtcTransport'});
    await servedApi.webRtc({rid:'roomA',uid:2,sid:102},{type:'createSendTransport'});
    await servedApi.webRtc({rid:'roomB',uid:3,sid:103},{type:'createSendTransport'});

    const prodInRoomA=await servedApi.webRtc({rid:'roomA',uid:2,sid:102},{type:'produce',kind:'video',rtpParameters:{}});
    const prodInRoomB=await servedApi.webRtc({rid:'roomB',uid:3,sid:103},{type:'produce',kind:'video',rtpParameters:{}});
    expect(prodInRoomA.type).toBe('produced');
    expect(prodInRoomB.type).toBe('produced');

    // Пустой producerId -> отказ
    const emptyRes=await servedApi.webRtc(
      {rid:'roomA',uid:1,sid:101},
      {type:'consumeNew',producerId:'',rtpCapabilities:{}}
    );
    expect(emptyRes).toEqual({type:'error',data:'No producer available'});

    // Живой продюсер участника соседней комнаты roomB на том же роутере -> отказ (изоляция комнат)
    const crossRoomRes=await servedApi.webRtc(
      {rid:'roomA',uid:1,sid:101},
      {type:'consumeNew',producerId:prodInRoomB.id,rtpCapabilities:{}}
    );
    expect(crossRoomRes).toEqual({type:'error',data:'No producer available'});

    // Продюсер своего собеседника в roomA -> успех
    const sameRoomRes=await servedApi.webRtc(
      {rid:'roomA',uid:1,sid:101},
      {type:'consumeNew',producerId:prodInRoomA.id,rtpCapabilities:{}}
    );
    expect(sameRoomRes.type).toBe('consumerNewCreated');
    expect(sameRoomRes.consumerRes?.producerId).toBe(prodInRoomA.id);

    // Проверка ограничения ожидания занятого слота в join (Already in room)
    const immediateTimers=()=>{};
    let servedFastJoin:any=null;
    runIsolated('backend_l1/services/media.js',{
      mediasoup:{createWorker:async ()=>fakeWorker},
      '../configs/configs.js':{rtc:{workers:1,port:0,listenIp:'127.0.0.1'}},
      child_process:{spawn:noop},
      perf_hooks:{performance},
      './apiRelay.js':{
        connect:()=>({call:async ()=>true,notify:immediateTimers}),
        serve:(_role:string,apiObj:any)=>{servedFastJoin=apiObj;}
      }
    },{
      setTimeout:(fn:()=>void)=>{fn();return 1;}
    });
    await servedFastJoin.join({rid:'roomDup',kind:'call',roomId:'roomDup',uid:10,sid:201,user:{id:10,fio:'U10'}});
    const dupJoin=await servedFastJoin.join({rid:'roomDup',kind:'call',roomId:'roomDup',uid:10,sid:202,user:{id:10,fio:'U10'}});
    expect(dupJoin).toEqual({type:'error',data:'Already in room'});
  });

  test('L1 pwaPush и L2 setPwaSubscriptionUser: блокировка SSRF (приватные IPv4/IPv6, порты, DNS Rebinding)',async ()=>{
    // 1. Проверка фильтра сохранения подписки в L2
    const setSub=loadL2Normalized('api/chat/setPwaSubscriptionUser',{
      'db_apis/query':{find0:async ()=>[{user_id:1}]},
      'services/common':{getUserRedis:async ()=>({json:JSON.stringify({id:1,authId:10})})},
      'configs/configs':{app_env:'prod'}
    });
    const keys={p256dh:'BExampleKey123',auth:'AuthSecret123'};
    const blockedUrls=[
      'http://fcm.googleapis.com/fcm/send/1',
      'https://127.0.0.1/push',
      'https://10.0.0.1/push',
      'https://172.18.0.10/push',
      'https://192.168.1.5/push',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/push',
      'https://[::ffff:127.0.0.1]/push',
      'https://[fc00::1]/push',
      'https://[fe80::1]/push',
      'https://localhost/push',
      'https://d-redis/push',
      'https://push.example.com:6379/push',
      'https://push.example.com:5432/push',
      'https://user:pass@push.example.com/push',
      'http://172.18.0.11:45000/push/1'
    ];
    for (const endpoint of blockedUrls) {
      const res=await setSub({endpoint,keys},'valid_key');
      expect(res,`URL ${endpoint} должен отклоняться в prod`).toEqual({err:'srv.badPushSubscription'});
    }

    const allowedPublic=await setSub({endpoint:'https://fcm.googleapis.com/fcm/send/abc',keys},'valid_key');
    expect(allowedPublic).toEqual({ok:true});

    // 2. Проверка DNS Rebinding в L1 pwaPush (публичное доменное имя резолвится во внутренний IP)
    let capturedLookup:any=null;
    let sendNotificationCalls=0;
    const pwaPush=runIsolated('backend_l1/services/pwaPush.js',{
      net,
      dns:{
        lookup:(_host:string,_opts:any,cb:(err:any,addr:any,fam?:number)=>void)=>{
          cb(null,'172.18.0.10',4);
        }
      },
      https:{
        Agent:function(this:any,opts:any){
          capturedLookup=opts.lookup;
        }
      },
      'web-push':{
        setVapidDetails:noop,
        sendNotification:async (_sub:any,_payload:string,opts:any)=>{
          sendNotificationCalls++;
          if (opts?.agent) {
            await new Promise<void>((resolve,reject)=>{
              capturedLookup('evil-rebinding.example.com',{},(err:any)=>{
                if (err) {
                  reject(err);
                }
                else {
                  resolve();
                }
              });
            });
          }
        }
      },
      '../configs/configs.js':{app_env:'dev',pwa:{subject:'admin@example.com',pubKey:'pub',privateKey:'priv'}},
      './webSocket.js':{api:{}},
      './redis.js':{getB1Key:()=>'b1'}
    });

    const rebindRes=await pwaPush.sendPushNotification(
      {endpoint:'https://evil-rebinding.example.com/push/123',keys},
      'Title',
      'Body'
    );
    expect(sendNotificationCalls).toBe(1);
    expect(rebindRes).toBe(false);
  });

  test('files/controllers: filesDel отдаёт 500 при ошибке ФС и 200 code=-7 при ENOENT, filesGet закрывает 400 при traversal',async ()=>{
    let unlinkMode:'ok'|'enoent'|'eacces'='enoent';
    const storageRoot='/storage/root';
    const resolveInStorage=(rel:string)=>{
      const full=path.resolve(storageRoot,rel);
      return (full.startsWith(storageRoot+'/'))?full:null;
    };

    const filesDel=runIsolated('files/controllers/filesDel.js',{
      fs:{
        unlinkSync:()=>{
          if (unlinkMode==='enoent') {
            const e:any=new Error('not found');
            e.code='ENOENT';
            throw e;
          }
          if (unlinkMode==='eacces') {
            const e:any=new Error('permission denied');
            e.code='EACCES';
            throw e;
          }
        }
      },
      '../services/common.js':{resolveInStorage}
    });

    const makeRes=()=>{
      const state:{statusCode:number;body:any;ended:boolean}={statusCode:200,body:null,ended:false};
      const res:any={
        status:(code:number)=>{
          state.statusCode=code;
          return res;
        },
        json:(obj:any)=>{
          state.body=obj;
          state.ended=true;
          return res;
        },
        end:()=>{
          state.ended=true;
          return res;
        }
      };
      return {res,state};
    };

    // ENOENT -> 200 code:-7 (pendingUploads может удалить билет из БД)
    const r1=makeRes();
    await filesDel.post({body:{path:'1/missing.txt'}},r1.res,noop);
    expect(r1.state.statusCode).toBe(200);
    expect(r1.state.body?.code).toBe(-7);
    expect(r1.state.ended).toBe(true);

    // Реальная ошибка ФС (EACCES) -> 500 (pendingUploads оставит билет для повтора)
    unlinkMode='eacces';
    const r2=makeRes();
    await filesDel.post({body:{path:'1/locked.txt'}},r2.res,noop);
    expect(r2.state.statusCode).toBe(500);
    expect(r2.state.ended).toBe(true);

    // filesGet: попытка выхода за пределы хранилища (../) -> 400 с вызовом .end()
    const filesGet=runIsolated('files/controllers/filesGet.js',{
      fs:{readFileSync:()=>Buffer.from('secret')},
      path,
      '../services/common.js':{resolveInStorage},
      mime:{getType:()=>null},
      jszip:class {}
    });
    const r3=makeRes();
    await filesGet.post({body:{type:'text',path:'../../etc/passwd'}},r3.res,noop);
    expect(r3.state.statusCode).toBe(400);
    expect(r3.state.ended).toBe(true);
  });
});
