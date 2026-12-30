import {test,expect} from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vm from 'vm';
import * as crypto from 'crypto';
import * as net from 'net';
import * as stream from 'stream';
import {EventEmitter,once} from 'events';
import {performance} from 'perf_hooks';
import {spawnSync} from 'child_process';
import {resolveRepoFile,runIsolated} from './utils/isolatedModule';

// Изолированные модульные тесты узлов backend_l1, backend_l2, files и скриптов конфигурации.
// Выполняют реальный код исходников в изолированном VM-контексте с управляемыми заглушками,
// проверяя гонки сокетов, отказы Redis/PostgreSQL, синхронизацию прав/сессий, изоляцию медиа и защиту от SSRF.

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

function loadL2Normalized(relUnderL2:string,deps:Record<string,any>,globals:Record<string,any>={}):any {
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
    console:{log:noop,warn:noop,error:noop},
    ...globals
  },{filename});
  return mod.exports;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. Шлюз L1 (backend_l1/services/webSocket.js): гонки входа, 2FA, kickUser, callL2
// ═══════════════════════════════════════════════════════════════════════════

//Генерация тестовой пары ключей ECDSA P-256 (SPKI base64 + подпись IEEE P1363 base64url, как в Web Crypto API)
const makeTestEcKeyPair=()=>{
  const {publicKey,privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const pubKey=publicKey.export({format:'der',type:'spki'}).toString('base64');
  const sign=(payload:string)=>crypto.sign(
    'sha256',
    Buffer.from(payload,'utf8'),
    {key:privateKey,dsaEncoding:'ieee-p1363'}
  ).toString('base64url');
  return {publicKey,privateKey,pubKey,sign};
};

const defaultTestKeyPair=makeTestEcKeyPair();
const buildRestorePayload=({keyAuth,connId,nonce,ts,exp}:{keyAuth:string;connId:string;nonce:string;ts:number;exp:number})=>
  `flow-ra-session-restore:v1\n${keyAuth}\n${connId}\n${nonce}\n${ts}\n${exp}`;

interface GatewayHarnessOptions {
  sendPushNotification?:(...args:any[])=>Promise<boolean>;
  set?:(...args:any[])=>Promise<any>;
  set2faB1?:(...args:any[])=>Promise<any>;
  restoreB1?:(...args:any[])=>Promise<any>;
  touchSessionsB1?:(...args:any[])=>Promise<any>;
  setClient?:(...args:any[])=>Promise<any>;
  stateChangeB1?:(...args:any[])=>Promise<any>;
  blockOnError?:boolean;
  ipBlocked?:boolean;
  expired?:boolean;
  now?:()=>number;
  h264Off?:boolean;
}

function createGatewayHarness(opts:GatewayHarnessOptions={}) {
  let checkErrCalls=0;
  const stateChanges:Array<{state:boolean;authId:number}>=[];
  const timers:Array<()=>void>=[];
  const intervals=new Map<number,()=>Promise<void>>();
  const expires:Array<[string,number]>=[];
  const redisSets=new Map<string,string>();
  const offAuthUsersKeys:string[][]=[];
  const gateway=runIsolated('backend_l1/services/webSocket.js',{
    ws:{Server:EventEmitter,OPEN:1},
    msgpackr:{encode:encodeMock,decode:decodeMock},
    crypto,
    perf_hooks:{performance},
    'node:stream':stream,
    '../configs/configs.js':{redis:{ex:900},auth:{countSecondBlock:10},rtc:{h264Off:opts.h264Off}},
    './common.js':{
      issueFilesKey:(key:string)=>key+'.signed',
      getIP:()=>'10.0.0.5',
      isGatewayPeer:(req:any)=>req?.isPeer===true,
      normLang:(l:any)=>((typeof l==='string')?l:null),
      msg:(key:string)=>key,
      pushTxt:(k:string,v?:any)=>({k,v}),
      wsCloseReason:(r:string)=>String(r ?? '').slice(0,80),
      checkErr:async ()=>{
        checkErrCalls++;
        return opts.blockOnError ?? true;
      }
    },
    './redis.js':{
      getB1Key:()=>'b1-secret',
      client:{
        exists:async ()=>(opts.ipBlocked)?1:0,
        get:async ()=>(opts.ipBlocked)?'2':null,
        set:async (key:string,val:string)=>{
          redisSets.set(key,val);
          return 'OK';
        },
        del:async ()=>1,
        expire:async (key:string,ex:number)=>{
          expires.push([key,ex]);
          return (opts.expired)?0:1;
        },
        sendCommand:async ()=>'OK'
      }
    },
    './apiRelay.js':{
      connect:()=>({api:{},call:async ()=>false,notify:noop,onClose:noop})
    },
    './pwaPush.js':{sendPushNotification:opts.sendPushNotification??(async ()=>true)}
  },{
    Date:class extends Date {
      static now(){return opts.now?.() ?? Date.now();}
    },
    setInterval:(fn:()=>Promise<void>,ms:number)=>{
      intervals.set(ms,fn);
      return {unref:noop};
    },
    setTimeout:(fn:()=>void)=>{
      timers.push(fn);
      return timers.length;
    }
  });

  gateway.api.auth={
    set:opts.set ?? (async ()=>encodeMock({data:{res:true,user:{id:42,authId:7}}})),
    restoreB1:opts.restoreB1 ?? (async ()=>encodeMock({data:{res:true,user:{id:42,authId:7}}})),
    ...(opts.set2faB1?{set2faB1:opts.set2faB1}:{}),
    ...(opts.touchSessionsB1?{touchSessionsB1:opts.touchSessionsB1}:{}),
    ...(opts.setClient?{setClient:opts.setClient}:{}),
    stateChangeB1:opts.stateChangeB1 ?? (async (state:boolean,authId:number)=>{
      stateChanges.push({state,authId});
      return encodeMock({data:{ok:true}});
    }),
    offAuthUsers:async (keyR:string)=>{
      offAuthUsersKeys.push(JSON.parse(redisSets.get(keyR)!));
      return encodeMock({data:true});
    }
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
      {first:'api',keySocket,headers:{'user-agent':'Mozilla/5.0 Chrome/120.0'}},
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
      requestChallenge:async (sessionKey='session')=>{
        const before=textFrames.length;
        await onMessage('authChallenge,'+JSON.stringify({keyAuth:sessionKey}));
        const frame=textFrames.slice(before).find(f=>f.startsWith('authChallenge,'));
        return (frame)?JSON.parse(frame.slice('authChallenge,'.length)):null;
      },
      loginRestore:async (sessionKey='session',keyPair=defaultTestKeyPair)=>{
        const before=textFrames.length;
        await onMessage('authChallenge,'+JSON.stringify({keyAuth:sessionKey}));
        const frame=textFrames.slice(before).find(f=>f.startsWith('authChallenge,'));
        const ch=(frame)?JSON.parse(frame.slice('authChallenge,'.length)):null;
        const signature=(ch)?keyPair.sign(buildRestorePayload(ch)):'A'.repeat(86);
        return await onMessage('auth,'+JSON.stringify({
          login:sessionKey,
          pwd:true,
          signature,
          visContacts:true,
          pwaEndpoint:null
        }));
      },
      loginPassword:(login:string,pwd:string,pubKey:string|undefined=defaultTestKeyPair.pubKey)=>onMessage('auth,'+JSON.stringify({
        login,
        pwd,
        pubKey,
        visContacts:true,
        pwaEndpoint:null
      })),
      login2fa:(token2fa:string,code2fa:string,pubKey:string|undefined=defaultTestKeyPair.pubKey)=>onMessage('auth,'+JSON.stringify({
        token2fa,
        code2fa,
        ...(pubKey!==undefined?{pubKey}:{}),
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
    intervals,
    expires,
    stateChanges,
    offAuthUsersKeys,
    getCheckErrCalls:()=>checkErrCalls
  };
}

test.describe('Изолированные модульные тесты безопасности и стабильности backend',()=>{
  test('L1 webSocket: после успешного входа сервер отвечает на первый вызов метода',async ()=>{
    const harness=createGatewayHarness();
    const client=await harness.openClient('temp1');
    await client.loginRestore('sess1');
    await client.send('method,webRtc,1,'+JSON.stringify([{type:'leave'}]));
    expect(client.replies[0]?.data?.auth).toBe(true);
    expect(client.replies[0]?.data?.rtcH264Off).toBe(false);
    expect(client.replies[0]?.data?.methods).not.toContain('getCamOut');
    expect(client.replies[0]?.data?.methods).not.toContain('getIdForCamsRoom');
    await expect.poll(()=>client.replies.map(r=>r.header)).toEqual(['authRes','methodRes,1']);

    const restricted=await createGatewayHarness({h264Off:true}).openClient();
    await restricted.loginRestore();
    expect(restricted.replies[0]?.data?.rtcH264Off).toBe(true);
  });

  test('L1 webSocket: в authRes попадают только браузерные методы дерева backend_l2/api',async ()=>{
    const root=resolveRepoFile('backend_l2/api');
    const methods=fs.readdirSync(root,{recursive:true,encoding:'utf8'})
      .filter(file=>file.endsWith('.js')).map(file=>file.slice(0,-3).split(path.sep).join('.'));
    const internal=new Set([
      'auth.set','auth.setClient','auth.offUsers','auth.offAuthUsers','auth.updRedisKeyTTL','auth.getCaptcha','auth.remPwd',
      'chat.setMsgTxt','chat.setMsgReact','chat.delMsgs','chat.forwardMsgs','chat.contactAdd','chat.contactAgreement',
      'chat.contactDel','chat.groupMemberAdd','chat.groupMemberAgreement','chat.groupMemberAdminAgreement',
      'chat.groupMemberDel','chat.groupAdminAdd','chat.groupAdminAgreement','chat.groupAdminDel','chat.getGroupMembersCall',
      'chat.getRoomByKey','chat.checkAccessPhoto','chat.checkMember','chat.registerUpload','chat.getGroupExists',
      'chat.getMsgForMedia','chat.setPhotoUser','chat.setPhotoGroup','forms.admin.users.regenAuthCode',
      'forms.admin.users.activationCodeConfirm','forms.admin.users.callBanSet','forms.admin.users.callBansClear'
    ]);
    expect(methods).toEqual(expect.arrayContaining(['auth.set2faB1','chat.getContacts','chat.registerUpload','forms.admin.users.callBanSet']));
    const harness=createGatewayHarness();
    const gw=await harness.openGateway();
    // Регистрация L2 заменяет обработчики входа. Вернём заглушки для выполнения самого входа.
    const auth={...harness.gateway.api.auth};
    await gw.send('authClientMicro,gw_node_1,common,'+JSON.stringify(methods));
    Object.assign(harness.gateway.api.auth,auth);
    const client=await harness.openClient();
    await client.loginRestore();
    const result=client.replies[0].data;
    expect(result.auth).toBe(true);
    const expected=methods.filter(name=>(!name.endsWith('B1')) && (!internal.has(name)));
    expect(result.methods.filter((name:string)=>methods.includes(name)).sort()).toEqual(expected.sort());
  });

  test('L1 webSocket: запоздалый ответ на вход не регистрирует закрытый сокет и сбрасывает stateChangeB1',async ()=>{
    let resolveAuth!:(val:any)=>void;
    let notifyStarted!:()=>void;
    const started=new Promise<void>(r=>{notifyStarted=r;});
    const response=new Promise<any>(r=>{resolveAuth=r;});
    let attempts=0;

    const harness=createGatewayHarness({
      restoreB1:()=>{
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
      restoreB1:async ()=>encodeMock({data:{res:false}}),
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

  test('L2 auth2fa.create: запись с TTL до отправки письма и удаление кода при отказе почты',async ()=>{
    const saved=new Map<string,any>();
    const mailed:string[]=[];
    let accepted=true;
    const client={
      multi:()=>{
        let entry:any;
        return {
          hSet(key:string,value:any) {
            entry={key,value};
            return this;
          },
          expire(key:string,ttl:number) {
            expect(key).toBe(entry.key);
            entry.ttl=ttl;
            return this;
          },
          exec:async ()=>saved.set(entry.key,entry)
        };
      },
      del:async (key:string)=>saved.delete(key)
    };
    const sessionCrypto=loadL2Normalized('forApi/sessionCrypto',{});
    const auth=loadL2Normalized('forApi/auth2fa',{
      'db_apis/query':{},'services/database':{},'configs/configs':{},userSessions:{},sessionCrypto,
      'services/common':{sessionRedis:(fn:any)=>fn(client)},i18n:{msg:(key:string)=>key},
      sendAuthCodeEmail:async (email:string,code:string,ttl:number,lang:string)=>{
        expect([email,ttl,lang]).toEqual(['user@example.org',180,'ru']);
        expect(code).toMatch(/^\d{6}$/);
        const entry=Array.from(saved.values()).find(row=>!mailed.includes(row.key));
        expect(entry).toMatchObject({ttl,value:{code,userId:'42',tries:'0',version:'v1'}});
        mailed.push(entry.key);
        return accepted;
      }
    });
    const row={USER_ID:42,EMAIL:'user@example.org',USER_HASH:'v1'};
    const ok=await auth.create(row,'ru');
    expect(ok).toMatchObject({res:false,twoFactorStep:true,twoFactor:{
      token:expect.stringMatching(/^[0-9a-f]{32}$/),email:'us***@example.org',ttl:180,codeLength:6,triesLeft:5
    }});
    expect(mailed).toEqual(['auth2fa_'+ok.twoFactor.token]);
    accepted=false;
    expect(await auth.create(row,'ru')).toEqual({res:false,twoFactorStep:true,message:'srv.sendCodeFailed'});
    expect(mailed).toHaveLength(2);
    expect(Array.from(saved.keys())).toEqual([mailed[0]]);
    expect((await auth.create({...row,EMAIL:null},'ru')).message).toBe('srv.noEmailForCode');
    expect(mailed).toHaveLength(2);
    expect(saved.size).toBe(1);
  });

  test('L1/L2 2FA: неверный код учитывается, отказ Redis при создании сессии после верного кода — нет',async ()=>{
    const drafts:any[]=[];
    const client={
      get:async (key:string)=>(key==='b1Key')?'b1-secret':null,
      sendCommand:async (args:string[])=>(args[4]==='123456')?[0,'42','version1']:[1],
      set:async (key:string,json:string,opts:any)=>{
        drafts.push({key,user:JSON.parse(json),opts});
        throw new Error('Redis SET');
      }
    };
    const configs={redis:{ex:900}};
    const common=loadL2Normalized('services/common',{redis:{client},'configs/configs':configs});
    const sessionCrypto=loadL2Normalized('forApi/sessionCrypto',{});
    const i18n={normLang:()=>null,msg:(key:string)=>key};
    const auth2fa=loadL2Normalized('forApi/auth2fa',{
      'db_apis/query':{find0:async ({sql}:any)=>sql.startsWith('INSERT')?[{id:7}]:[{USER_ID:42,USER_HASH:'version1'}]},
      'services/database':{authUser:async ()=>({id:42})},
      'configs/configs':configs,
      'services/common':common,
      userSessions:{activateSession:noop},
      sessionCrypto,
      sendAuthCodeEmail:noop,
      i18n
    });
    const check=loadL2Normalized('api/auth/set2faB1',{
      'services/common':common,'forApi/auth2fa':auth2fa,'forApi/sessionCrypto':sessionCrypto,'forApi/i18n':i18n
    });
    const harness=createGatewayHarness({
      set2faB1:async (...args:any[])=>encodeMock({data:await check(...args)}),
      blockOnError:false
    });
    const token='a'.repeat(32);
    const wrong=await harness.openClient('wrong');
    await wrong.login2fa(token,'000000');
    expect(wrong.replies[0].data).toMatchObject({auth:false,twoFactor:{token,triesLeft:4}});
    expect(harness.getCheckErrCalls()).toBe(1);
    expect(drafts).toHaveLength(0);
    const valid=await harness.openClient('valid');
    await valid.login2fa(token,'123456');
    expect(drafts).toEqual([{
      key:'usr_valid',user:expect.objectContaining({pending:true,id:42,authId:7,rights:false}),opts:{EX:900,NX:true}
    }]);
    expect(valid.replies[0].data).toMatchObject({auth:false,twoFactorStep:true,message:'srv.authUnavailable'});
    expect(harness.getCheckErrCalls()).toBe(1);
  });

  test('L1 webSocket: браузерный вход с login="esp32" не переключает соединение в режим esp32',async ()=>{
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
      restoreB1:async (login:string)=>encodeMock({data:{res:true,user:{id:42,authId:(login==='k_keep')?1:2}}})
    });
    const gw=await harness.openGateway();
    const kept=await harness.openClient('init_keep');
    const revoked=await harness.openClient('init_rev');
    await kept.loginRestore('k_keep');
    await revoked.loginRestore('k_rev');
    const sibling=await harness.openClient('init_sibling');
    await sibling.loginRestore('k_rev');
    await gw.send('kickUser,'+JSON.stringify({userId:43,keys:['k_rev']}));
    expect(revoked.getClosedReason()).toBeNull();
    expect(sibling.getClosedReason()).toBeNull();

    await gw.send('kickUser,'+JSON.stringify({
      userId:42,
      keys:['k_rev'],
      exceptKey:'k_keep',
      hash:'rotated_hash_99'
    }));

    expect(revoked.getClosedReason()).toBe('Auth revoked');
    expect(sibling.getClosedReason()).toBe('Auth revoked');
    expect(kept.getClosedReason()).toBeNull();
    expect(kept.textFrames.some(f=>f.includes('methodFront,1,sessionHash,') && f.includes('rotated_hash_99'))).toBe(true);

    // Отзыв по списку ключей при userId=0 (выход из сессии, когда запись уже удалена из Redis)
    const anon=await harness.openClient('init_zero');
    await anon.loginRestore('k_zero');
    await gw.send('kickUser,'+JSON.stringify({userId:0,keys:['k_zero']}));
    expect(anon.getClosedReason()).toBe('Auth revoked');
  });

  test('L1 webSocket: индекс сессий продлевается только вместе с живым ключом и вызывает touchSessionsB1',async ()=>{
    for (const expired of [false,true]) {
      const touched:number[][]=[];
      const harness=createGatewayHarness({
        expired,
        touchSessionsB1:async (ids:number[])=>{
          touched.push(ids);
          return encodeMock({data:true});
        }
      });
      const client=await harness.openClient();
      await client.loginRestore('active');
      client.ws.isAlive=true;
      await harness.intervals.get(1800000)!();
      expect(harness.expires).toEqual((expired)?[['usr_active',900]]:[['usr_active',900],['sessions:42',900]]);
      expect(touched).toEqual((expired)?[]:[[7]]);
      expect(client.getClosedReason()).toBe((expired)?'Auth revoked':null);
    }
  });

  test('L1 webSocket: одноразовый challenge привязан к сессии, соединению и времени, а ping/pong отвечает только авторизованным',async ()=>{
    const seenCalls:any[]=[];
    const harness=createGatewayHarness({
      restoreB1:async (...args:any[])=>{
        seenCalls.push(args);
        return encodeMock({data:{res:true,user:{id:42,authId:7}}});
      }
    });

    //1. Попытка восстановления без предварительного authChallenge отклоняется
    const noCh=await harness.openClient('no_ch');
    await noCh.send('auth,'+JSON.stringify({login:'sessA',pwd:true,signature:'A'.repeat(86),visContacts:true,pwaEndpoint:null}));
    expect(noCh.replies[0]?.data).toMatchObject({auth:false,message:'srv.wrongLoginPwd'});
    expect(seenCalls).toHaveLength(0);

    //2. Запрос для sessA нельзя использовать для sessB (привязка к сессии)
    const wrongSess=await harness.openClient('wrong_sess');
    const chA=await wrongSess.requestChallenge('sessA');
    expect(chA?.nonce?.length).toBeGreaterThanOrEqual(32);
    const sigA=defaultTestKeyPair.sign(buildRestorePayload(chA));
    await wrongSess.send('auth,'+JSON.stringify({login:'sessB',pwd:true,signature:sigA,visContacts:true,pwaEndpoint:null}));
    expect(wrongSess.replies[0]?.data).toMatchObject({auth:false,message:'srv.wrongLoginPwd'});
    expect(seenCalls).toHaveLength(0);

    //3. Повторное использование того же challenge на том же соединении невозможно (одноразовый)
    const replaySame=await harness.openClient('replay_same');
    const chSame=await replaySame.requestChallenge('sessR');
    const sigSame=defaultTestKeyPair.sign(buildRestorePayload(chSame));
    await replaySame.send('auth,'+JSON.stringify({login:'sessX',pwd:true,signature:sigSame,visContacts:true,pwaEndpoint:null}));
    expect(replaySame.replies[0]?.data?.auth).toBe(false);

    //4. Перехваченная подпись с сокета 1 не принимается на сокете 2 (разные connId/nonce)
    const realCrypto=loadL2Normalized('forApi/sessionCrypto',{});
    const sock1=await harness.openClient('s1');
    const ch1=await sock1.requestChallenge('sess1');
    const sig1=defaultTestKeyPair.sign(buildRestorePayload(ch1));
    const sock2=await harness.openClient('s2');
    const ch2=await sock2.requestChallenge('sess1');
    expect(ch2.connId).not.toBe(ch1.connId);
    expect(ch2.nonce).not.toBe(ch1.nonce);
    expect(realCrypto.verifySignature(defaultTestKeyPair.pubKey,buildRestorePayload(ch1),sig1)).toBe(true);
    expect(realCrypto.verifySignature(defaultTestKeyPair.pubKey,buildRestorePayload(ch2),sig1)).toBe(false);

    //5. Истёкший challenge (≥30 с) возвращает srv.authChallengeExpired (клиент не сбрасывает сессию)
    let fakeNow=1_700_000_000_000;
    const timed=createGatewayHarness({now:()=>fakeNow});
    const expSock=await timed.openClient('exp_sock');
    const chExp=await expSock.requestChallenge('sessExp');
    const sigExp=defaultTestKeyPair.sign(buildRestorePayload(chExp));
    fakeNow+=30_000;
    await expSock.send('auth,'+JSON.stringify({login:'sessExp',pwd:true,signature:sigExp,visContacts:true,pwaEndpoint:null}));
    expect(expSock.replies[0]?.data).toMatchObject({auth:false,message:'srv.authChallengeExpired'});
    expect(timed.getCheckErrCalls()).toBe(0);

    //6. ping/pong отвечает только авторизованному сокету
    const unauth=await harness.openClient('ping_unauth');
    await unauth.send('ping,abc1');
    expect(unauth.textFrames.some(f=>f==='pong,abc1')).toBe(false);

    const authed=await harness.openClient('ping_ok');
    await authed.loginRestore('sessPing');
    await authed.send('ping,abc2');
    expect(authed.textFrames).toContain('pong,abc2');
  });

  test('L2 sessionCrypto и auth.restoreB1: проверка подписи без привязки к IP, защита от кражи keyAuth и подмены ключа',async ()=>{
    const sessionCrypto=loadL2Normalized('forApi/sessionCrypto',{});
    const kp1=makeTestEcKeyPair();
    const kp2=makeTestEcKeyPair();
    const payload=sessionCrypto.buildRestoreChallengePayload({
      keyAuth:'sess_1',connId:'c1',nonce:'n1',ts:100,exp:30100
    });
    const validSig=kp1.sign(payload);
    expect(sessionCrypto.parsePubKey(kp1.pubKey)?.normalized).toBe(kp1.pubKey);
    expect(sessionCrypto.parsePubKey('not-a-valid-key')).toBeNull();
    expect(sessionCrypto.verifySignature(kp1.pubKey,payload,validSig)).toBe(true);
    expect(sessionCrypto.verifySignature(kp1.pubKey,payload+'x',validSig)).toBe(false);
    expect(sessionCrypto.verifySignature(kp2.pubKey,payload,validSig)).toBe(false);

    const savedUser={id:42,authId:7,ip:'192.0.2.10',pubKey:kp1.pubKey,fio:'Тест'};
    const activated:any[]=[];
    const common={
      sessionRedis:async (fn:any)=>fn({get:async (k:string)=>(k==='b1Key')?'b1-ok':null}),
      getUserRedis:async (k:string)=>(k==='sess_1')?{json:JSON.stringify(savedUser)}:false
    };
    const restoreB1=loadL2Normalized('api/auth/restoreB1',{
      'services/common':common,
      'forApi/userSessions':{
        activateSession:async (...args:any[])=>{
          activated.push(args);
          return {...savedUser,ip:args[5]};
        }
      },
      'forApi/sessionCrypto':sessionCrypto,
      'forApi/i18n':{normLang:(l:any)=>l || null}
    });

    //Смена Wi-Fi / мобильная сеть / VPN (другой IP): подпись верна -> вход успешен, pubKey не отдаётся наружу
    const okDiffIp=await restoreB1('sess_1',payload,validSig,true,null,'ru','198.51.100.99','Chrome/120','b1-ok');
    expect(okDiffIp.res).toBe(true);
    expect(okDiffIp.user.ip).toBe('198.51.100.99');
    expect(okDiffIp.user.pubKey).toBeUndefined();
    expect(activated).toHaveLength(1);

    //Кража keyAuth злоумышленником в той же сети (тот же IP, но другой ключ) -> доступ запрещён
    const stolenSig=kp2.sign(payload);
    const failSameIp=await restoreB1('sess_1',payload,stolenSig,true,null,'ru','192.0.2.10','Chrome/120','b1-ok');
    expect(failSameIp).toEqual({res:false});

    //Неверный b1Key -> отказ
    const failB1=await restoreB1('sess_1',payload,validSig,true,null,'ru','192.0.2.10','Chrome/120','wrong-b1');
    expect(failB1).toEqual({res:false,authMessage:'srv.authUnavailable'});

    //Старый путь восстановления через auth.set(keyAuth, true, ...) полностью отключён
    const authSet=loadL2Normalized('api/auth/set',{
      'db_apis/query':{find0:async ()=>{throw new Error('DB не должен вызываться');}},
      'forApi/auth2fa':{},'forApi/authLdap':{isOn:()=>false},
      'forApi/checkPwd':()=>false,'forApi/i18n':{normLang:()=>null}
    });
    expect(await authSet('sess_1',true,true,null,'ru','192.0.2.10','temp',null,null)).toEqual({res:false});
  });

  test('L1/L2 configs: срок сессии по умолчанию 30 дней (2592000 с) и переопределение SESSION_TTL_SEC',()=>{
    const l1Def=runIsolated('backend_l1/configs/configs.js',{},{process:{env:{}}});
    const l2Def=runIsolated('backend_l2/configs/configs.js',{},{process:{env:{}}});
    expect(l1Def.redis.ex).toBe(2592000);
    expect(l2Def.redis.ex).toBe(2592000);
    const l1Custom=runIsolated('backend_l1/configs/configs.js',{},{process:{env:{SESSION_TTL_SEC:'86400'}}});
    const l2Custom=runIsolated('backend_l2/configs/configs.js',{},{process:{env:{SESSION_TTL_SEC:'86400'}}});
    expect(l1Custom.redis.ex).toBe(86400);
    expect(l2Custom.redis.ex).toBe(86400);
  });

  test('L2 auth.getSessions, revokeSession, revokeOtherSessions и touchSessionsB1: права, фильтрация и отзыв',async ()=>{
    const rows=[
      {id:10,insdate:'2026-01-01',ip:'10.0.0.1',state:true,last_active:'2026-01-02',expires_at:'2026-02-01',user_agent:'Chrome',key_socket:'k_cur'},
      {id:11,insdate:'2026-01-01',ip:'10.0.0.2',state:false,last_active:'2026-01-01',expires_at:'2026-02-01',user_agent:'Safari',key_socket:'k_other'},
      {id:12,insdate:'2026-01-01',ip:'10.0.0.3',state:false,last_active:'2026-01-01',expires_at:'2026-02-01',user_agent:'Old',key_socket:'k_expired'}
    ];
    const common={
      getUserRedis:async (k:string)=>(k==='k_cur')?{json:JSON.stringify({id:42,authId:10,ip:'10.0.0.1'})}:false,
      isRevoked:()=>false,
      sessionRedis:async (fn:any)=>fn({
        mGet:async (keys:string[])=>keys.map(k=>(k==='usr_k_expired')?null:JSON.stringify({
          id:42,authId:(k==='usr_k_cur')?10:11
        })),
        get:async (k:string)=>(k==='b1Key')?'b1-sec':null
      })
    };
    const getSessions=loadL2Normalized('api/auth/getSessions',{
      'db_apis/query':{find0:async ()=>rows},
      'services/common':common
    });
    const listRes=await getSessions('k_cur');
    expect(listRes.ok).toBe(true);
    expect(listRes.sessions).toHaveLength(2);
    expect(listRes.sessions[0]).toMatchObject({id:10,current:true,online:true});
    expect(listRes.sessions[1]).toMatchObject({id:11,current:false,online:false});
    expect((listRes.sessions[0] as any).key_socket).toBeUndefined();

    const revokeCalls:any[]=[];
    const revokeSession=loadL2Normalized('api/auth/revokeSession',{
      'services/common':common,
      'forApi/userSessions':{
        revokeSessionById:async (uid:number,sid:number,ip:string)=>{
          revokeCalls.push({uid,sid,ip});
          return (sid===11)?{ok:true}:{ok:false,err:'srv.sessionNotFound'};
        }
      }
    });
    expect(await revokeSession(11,'k_cur')).toEqual({ok:true,revokedCurrent:false});
    expect(await revokeSession(999,'k_cur')).toEqual({ok:false,err:'srv.sessionNotFound'});
    expect(revokeCalls).toEqual([{uid:42,sid:11,ip:'10.0.0.1'},{uid:42,sid:999,ip:'10.0.0.1'}]);

    const revokeOthers=loadL2Normalized('api/auth/revokeOtherSessions',{
      'services/common':common,
      'forApi/userSessions':{
        revokeOtherSessions:async (uid:number,keepKey:string)=>({ok:true,count:(uid===42 && keepKey==='k_cur')?2:0})
      }
    });
    expect(await revokeOthers('k_cur')).toEqual({ok:true,count:2});

    const sqlCalls:any[]=[];
    const touchB1=loadL2Normalized('api/auth/touchSessionsB1',{
      'services/common':common,
      'db_apis/query':{find0:async (ctx:any)=>{sqlCalls.push(ctx); return [];}},
      'configs/configs':{redis:{ex:2592000}}
    });
    expect(await touchB1([10,11],'wrong')).toBe(false);
    expect(await touchB1([10,11],'b1-sec')).toBe(true);
    expect(sqlCalls).toHaveLength(1);
    expect(sqlCalls[0].params).toEqual([[10,11],2592000]);
  });

  test('L1 webSocket: callL2 с AbortSignal не ждёт переподключения L2 и прерывается по abort',async ()=>{
    const harness=createGatewayHarness();
    const gw=await harness.openGateway();
    await gw.send('authClientMicro,gw_node_1,common,'+JSON.stringify(['forms.admin.users.setUser']));

    const ac=new AbortController();
    const pendingCall=harness.gateway.callL2('forms.admin.users.setUser',[{login:'u'},'ip'],ac.signal);
    await new Promise(setImmediate);
    expect(gw.sentFrames.some(frame=>frame.startsWith('method,forms.admin.users.setUser,'))).toBe(true);
    ac.abort();
    expect(await pendingCall).toBe(false);

    // Если все соединения модуля закрыты, вызов с signal мгновенно возвращает false без очереди
    gw.ws.readyState=3;
    await gw.ws.listeners('close')[0]();
    const ac2=new AbortController();
    expect(await harness.gateway.callL2('forms.admin.users.setUser',[{login:'u'},'ip'],ac2.signal)).toBe(false);
  });

  test('L1 apiRelay: фрагменты кадра, предел размера и закрытие зарегистрированного процесса',()=>{
    const server=Object.assign(new EventEmitter(),{listen:noop});
    const closed:string[]=[];
    const calls:number[]=[];
    const relay=runIsolated('backend_l1/services/apiRelay.js',{
      net:{createServer:(accept:any)=>server.on('connection',accept)},
      msgpackr:{pack:encodeMock,unpack:decodeMock}
    },{process:{env:{L1_RELAY_TOKEN:'test-token'}}});
    relay.serve('media',{record:(n:number)=>calls.push(n)},{onPeerClose:({role}:any)=>closed.push(role)});
    const connect=()=>{
      const sock=new EventEmitter();
      Object.assign(sock,{destroy:()=>sock.emit('close')});
      server.emit('connection',sock);
      return sock;
    };
    const frame=(data:unknown)=>{
      const body=encodeMock(data);
      const size=Buffer.alloc(4);
      size.writeUInt32BE(body.length);
      return Buffer.concat([size,body]);
    };
    connect().emit('close');
    expect(closed).toEqual([]);
    const sock=connect();
    const hello=frame({token:'test-token',role:'main'});
    sock.emit('data',hello.subarray(0,2));
    sock.emit('data',Buffer.concat([hello.subarray(2),frame({m:'record',a:[42]})]));
    expect(calls).toEqual([42]);
    expect(closed).toEqual([]);
    // Достаточно заголовка, тело размером 100 МиБ не выделяем.
    const length=Buffer.alloc(4);
    length.writeUInt32BE(100*1024*1024+1);
    sock.emit('data',length);
    expect(closed).toEqual(['main']);
  });

  test('L1 Redis: процесс main повторно записывает тот же b1Key при ready, другие роли его не меняют',()=>{
    const writes:string[][]=[];
    for (const role of ['main','files']) {
      const client=Object.assign(new EventEmitter(),{
        connect:async ()=>{},
        set:async (key:string,value:string)=>writes.push([key,value])
      });
      const service=runIsolated('backend_l1/services/redis.js',{
        redis:{createClient:()=>client},'../configs/configs.js':{redis:{}},crypto
      },{process:{env:{ROLE:role}},performance});
      client.emit('ready');
      client.emit('ready');
      if (role==='main') {
        const key=service.getB1Key();
        expect(key).toBeTruthy();
        expect(writes).toEqual([['b1Key',key],['b1Key',key]]);
      }
      else {
        expect(service.getB1Key()).toBeUndefined();
        expect(writes).toHaveLength(2);
      }
    }
  });

  test('L1 /auth/gen: отменяет вызов L2 по таймауту и при закрытии HTTP, снимает таймер и обработчик',async ()=>{
    for (const closed of [false,true]) {
      const responses:any[]=[];
      const res=Object.assign(new EventEmitter(),{
        destroyed:false,
        writeHead:()=>res,
        end:(data:Buffer)=>responses.push(data && decodeMock(data))
      });
      let signal!:AbortSignal;
      let timeout!:()=>void;
      let cleared=false;
      const controller=runIsolated('backend_l1/controllers/authGen.js',{
        '../services/webSocket.js':{
          api:{forms:{admin:{users:{activationCodeConfirm:noop}}}},
          callL2:(_name:string,_args:any[],s:AbortSignal)=>new Promise(resolve=>{
            signal=s;
            s.addEventListener('abort',()=>resolve(false),{once:true});
          })
        },
        '../services/common':{getParamsHttp:async ()=>({funcName:'activationCodeConfirm'})},
        '../configs/configs':{},'../services/redis':{},msgpackr:{encode:encodeMock}
      },{
        setTimeout:(fn:()=>void,ms:number)=>{
          expect(ms).toBe(45000);
          timeout=fn;
          return fn;
        },
        clearTimeout:(fn:()=>void)=>{cleared=(fn===timeout);}
      });
      const pending=controller.post({ip:'127.0.0.1'},res);
      await new Promise(setImmediate);
      expect(signal.aborted).toBe(false);
      if (closed) {
        res.destroyed=true;
        res.emit('close');
      }
      else {
        timeout();
      }
      expect(signal.aborted).toBe(true);
      await pending;
      expect(responses).toEqual((closed)?[]:[{data:{err:'srv.authUnavailable'}}]);
      expect(cleared).toBe(true);
      expect(res.listenerCount('close')).toBe(0);
    }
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
    expect(jqCheck.status,jqCheck.error?.message || jqCheck.stderr || 'Проверка конфигурации требует jq').toBe(0);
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

      // Тот же путь из configs.json в --env-file, что у PostgreSQL и backend_l2 в run_docker_dev.sh.
      const specialPath=path.join(tmpDir,'special.json');
      const password='пробел #$= &"\\пример';
      fs.writeFileSync(specialPath,JSON.stringify({
        postgres:{...baseCfg.postgres,adminPassword:'admin:'+password,appPassword:password}
      }));
      const envLines=(target:string)=>{
        const json=spawnSync('bash',[dbEnvScript,target,specialPath],{encoding:'utf8'});
        expect(json.status,json.stderr).toBe(0);
        const env=spawnSync('jq',['-er','-f',resolveRepoFile('scripts/docker-env.jq')],{input:json.stdout,encoding:'utf8'});
        expect(env.status,env.stderr).toBe(0);
        return env.stdout.split('\n');
      };
      const client=envLines('client');
      expect(client).toContain('PG_PWD='+password);
      expect(client.some(line=>line.startsWith('POSTGRES_PASSWORD='))).toBe(false);
      expect(envLines('postgres')).toEqual(expect.arrayContaining(['PG_PWD='+password,'POSTGRES_PASSWORD=admin:'+password]));
      for (const invalid of ['one\ntwo','one\rtwo','one\0two']) {
        fs.writeFileSync(specialPath,JSON.stringify({postgres:{...baseCfg.postgres,appPassword:invalid}}));
        expect(spawnSync('bash',[dbEnvScript,'client',specialPath]).status).not.toBe(0);
      }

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
    const raw=JSON.stringify({id:7,fio:'User'});
    const gets:string[]=[];
    const client={isReady:true,get:async (key:string)=>{
      gets.push(key);
      return (key==='usr_key1')?raw:null;
    }};
    let sqlCalls=0;
    const failSql=()=>{
      sqlCalls++;
      throw new Error('SQL при чтении сессии');
    };
    const common=runIsolated('backend_l2/services/common.js',{
      './redis.js':{client},
      '../configs/configs.js':{database:{dbtype:'pg'}},
      '../db_apis/query.js':{find0:failSql,find:failSql},
      './database.js':{simpleExecute:failSql,transaction:failSql,getPoolPromise:failSql}
    });
    expect((await common.getUserRedis('key1'))?.json).toBe(raw);
    expect(gets).toEqual(['usr_key1']);
    expect(await common.getUserRedis('missing')).toBe(false);
    expect(gets).toEqual(['usr_key1','usr_missing']);
    common.holdSessions({revoked_keys:['key1'],user_id:7,rights_version:null});
    expect(await common.getUserRedis('key1')).toBe(false);
    expect(await common.getUserRedis('')).toBe(false);
    client.isReady=false;
    expect(await common.getUserRedis('other')).toBe(false);
    await expectVmRejects(common.getUserRedis('other',true),/Redis/);
    expect(gets).toEqual(['usr_key1','usr_missing']);
    expect(sqlCalls).toBe(0);

    const rights=[{RIGHT_ID:1004,RIGHT_SYSNAME:'Admin'}];
    expect(common.getCheckRight('Admin',rights)).toBe(true);
    expect(common.getCheckRight(['Moderator','Admin'],rights)).toBe(true);
    expect(common.getCheckRight(['Moderator','Operator'],rights)).toBe(false);
  });

  test('L2 getUserRedis: отзыв во время GET запрещает уже прочитанную сессию',async ()=>{
    const {client,common}=createSessionSyncFixture();
    const get=client.get;
    let release!:()=>void;
    const wait=new Promise<void>(resolve=>{release=resolve;});
    let started!:()=>void;
    const read=new Promise<void>(resolve=>{started=resolve;});
    client.get=async (key:string)=>{
      const snapshot=await get(key);
      started();
      await wait;
      return snapshot;
    };
    const pending=common.getUserRedis('a',true);
    await read;
    common.holdSessions({revoked_keys:['a'],user_id:42,rights_version:null});
    release();
    expect(await pending).toBe(false);
    expect(await common.getUserRedis('b')).toBeTruthy();
  });

  const adminRights=[{RIGHT_ID:1004,RIGHT_SYSNAME:'Admin'}];

  function createSessionSyncFixture(redisGlobals:Record<string,any>={}) {
    const baseSession={id:42,authId:7,ip:'test',pubKey:defaultTestKeyPair.pubKey,rights:adminRights};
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
      afterPresence?:()=>void;
      authMissing?:boolean;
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
          if (key==='sessions:42') {
            index.clear();
          }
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
          for (const name of rest.slice(0,-1)) {
            if (data.has(name)) {
              index.add(name.slice(4));
            }
            else {
              index.delete(name.slice(4));
            }
          }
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
          return JSON.parse(JSON.stringify(jobs.filter(job=>!params[0].includes(job.id)))).map((j:any)=>({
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
          if (sql.includes('a.pub_key')) {
            expect(sql).toContain('a.expires_at>CURRENT_TIMESTAMP');
            expect(sql).not.toContain('a.expires_at IS NULL');
          }
          const snapshot={
            hash:'h'+state.version,
            rights_version:state.version,
            rights:(state.version)?null:adminRights,
            pub_key:defaultTestKeyPair.pubKey,
            auth_ip:'test'
          };
          if (sql.includes('a.pub_key')) {
            await state.onRestore?.();
          }
          return [snapshot];
        }
        throw new Error(`Неожиданный SQL в тесте: ${sql}`);
      }
    };

    let jobSeq=0;
    const db={
      transaction:async (work:(conn:any)=>Promise<any>)=>{
        const previous=state.online;
        try {
          return await work({
            query:async (sql:string,params:any[])=>{
              if (sql.includes('SET state=true')) {
                expect(sql).toContain('a.expires_at>CURRENT_TIMESTAMP');
                expect(sql).not.toContain('a.expires_at IS NULL');
                if (state.authMissing) {
                  return {rows:[]};
                }
                state.online=true;
                state.afterPresence?.();
                return {rows:[{id:7}]};
              }
              if (sql.startsWith('SELECT user_id,pwa_endpoint')) {
                return {rows:(state.authMissing)?[]:[{user_id:42,pwa_endpoint:'test'}]};
              }
              if (sql.includes('INSERT INTO rep_session_sync')) {
                const rights=sql.includes('rights_version');
                const job={
                  id:++jobSeq,
                  user_id:(rights)?42:params[0],
                  rights_version:(rights)?++state.version:null,
                  revoked_keys:(rights)?[]:params[1],
                  keep_key:null
                };
                jobs.push(JSON.parse(JSON.stringify(job)));
                return {rows:[job]};
              }
              return {rows:[{user_id:42,rights_id:1004}]};
            }
          });
        } catch (err) {
          state.online=previous;
          throw err;
        }
      }
    };

    const gateway={
      readyState:1,
      OPEN:1,
      send:(msg:string)=>kicks.push(JSON.parse(msg.slice('kickUser,'.length)))
    };

    const boot=()=>{
      const sessionCrypto=loadL2Normalized('forApi/sessionCrypto',{});
      const deps={
        redis:{client},
        'services/redis':{client},
        'configs/configs':{database:{dbtype:'pg'},redis:{ex:2592000}},
        'services/database':db,
        'db_apis/query':query,
        'services/webSocketClient':{wsClient:{gateway}},
        sessionCrypto
      };
      let tick:()=>Promise<void>;
      const common=loadL2Normalized('services/common',deps,redisGlobals);
      const sessions=loadL2Normalized('forApi/userSessions',{...deps,'services/common':common},{
        setInterval:(fn:()=>Promise<void>,ms:number)=>{
          expect(ms).toBe(15000);
          tick=fn;
          return {unref:noop};
        }
      });
      const readUser=async (key:string)=>{
        const res=await common.getUserRedis(key);
        return (res)?JSON.parse(res.json):false;
      };
      return {
        common,
        sessions,
        poll:()=>tick(),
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

  test('L2 activateSession: сбой EVAL до UPDATE не меняет состояние остальных вкладок',async ()=>{
    const {state,restore}=createSessionSyncFixture();
    state.failPatch='usr_a';
    let updates=0;
    state.afterPresence=()=>{updates++;};
    for (const online of [false,true]) {
      state.online=online;
      await expectVmRejects(restore(),/EVAL/);
      expect(state.online).toBe(online);
    }
    expect(updates).toBe(0);
  });

  test('L2 activateSession: сбой Redis после UPDATE откатывает присутствие, в том числе при открытой вкладке',async ()=>{
    const {state,restore,client}=createSessionSyncFixture();
    expect((await restore()).id).toBe(42);
    expect(state.online).toBe(true);
    for (const online of [false,true]) {
      client.isReady=true;
      state.online=online;
      let updated=false;
      state.afterPresence=()=>{
        updated=state.online;
        client.isReady=false;
      };
      await expectVmRejects(restore(),/Redis/);
      expect(updated).toBe(true);
      expect(state.online).toBe(online);
    }
  });

  test('L2 activateSession: снятие Admin между UPDATE и итоговым GET видно уже в ответе входа',async ()=>{
    const {state,restore,data,readUser}=createSessionSyncFixture();
    state.afterPresence=()=>{
      const user=JSON.parse(data.get('usr_a')!);
      data.set('usr_a',JSON.stringify({...user,rights:false,rightsVersion:8,hash:'new'}));
    };
    const result=await restore();
    expect(result).toMatchObject({id:42,authId:7,rights:false,rightsVersion:8,hash:'new'});
    expect(await readUser('a')).toEqual(result);
    expect(state.online).toBe(true);
  });

  test('L2 activateSession: исчезновение записи до UPDATE приводит к удалению только старого ключа',async ()=>{
    const {state,restore,data}=createSessionSyncFixture();
    state.authMissing=true;
    expect(await restore()).toBe(false);
    expect(state.online).toBe(false);
    expect(data.has('usr_a')).toBe(false);
    expect(data.has('usr_b')).toBe(true);
  });

  test('L2 logout: повтор без журнала и Redis оставляет одно задание, после перезапуска ключ удаляется',async ()=>{
    const {state,client,sessions,boot,jobs,kicks,data}=createSessionSyncFixture();
    state.authMissing=true;
    client.isReady=false;
    await sessions.logout('a');
    await sessions.logout('a');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({user_id:0,revoked_keys:['a']});
    expect(kicks).toEqual([{userId:0,keys:['a']}]);
    expect(data.has('usr_a')).toBe(true);
    const next=boot();
    const retry=await next.sessions.startSessionSync();
    client.isReady=true;
    expect(await next.readUser('a')).toBe(false);
    await retry();
    expect(data.has('usr_a')).toBe(false);
    expect(await next.readUser('b')).toBeTruthy();
    expect(jobs).toHaveLength(0);
  });

  test('L2 sessionRedis: зависшие GET, EVAL и DEL ограничены по времени, DEL повторяется очередью',async ()=>{
    // Вызываем только таймеры Redis. Таймер ожидания очереди принадлежит другому модулю.
    const timers=new Set<()=>void>();
    const {common,client,sessions,jobs,data,readUser}=createSessionSyncFixture({
      setTimeout:(fn:()=>void,ms:number)=>{
        expect(ms).toBe(3000);
        timers.add(fn);
        return fn;
      },
      clearTimeout:(fn:()=>void)=>timers.delete(fn)
    });
    const timeout=async ()=>{
      await new Promise(setImmediate);
      expect(timers.size).toBe(1);
      timers.forEach(fn=>fn());
    };
    const hang=()=>new Promise<never>(noop);
    const {get,sendCommand,del}=client;
    client.get=hang;
    const read=common.getUserRedis('a',true);
    await timeout();
    await expectVmRejects(read,/Истекло время ожидания Redis/);
    client.get=get;
    client.sendCommand=hang;
    const write=common.patchSession('a',{lang:'ru'});
    await timeout();
    await expectVmRejects(write,/Истекло время ожидания Redis/);
    client.sendCommand=sendCommand;
    const retry=await sessions.startSessionSync();
    client.del=hang;
    const logout=sessions.logout('a');
    await timeout();
    await logout;
    expect(jobs).toHaveLength(1);
    expect(data.has('usr_a')).toBe(true);
    expect(await readUser('a')).toBe(false);
    client.del=del;
    await retry();
    expect(jobs).toHaveLength(0);
    expect(data.has('usr_a')).toBe(false);
    expect(timers.size).toBe(0);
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

  test('L2 userSessions: при неполном индексе повторяет SCAN после сбоя и проходит пустую страницу',async ()=>{
    const {state,data,index,client,jobs,sessions,readUser}=createSessionSyncFixture();
    state.userDeleted=true;
    index.add('a');
    data.set('usr_other',JSON.stringify({id:99}));
    data.set('usrk_b','1');
    jobs.push({id:56,user_id:42,rights_version:4,revoked_keys:[],keep_key:null});
    const cursors:string[]=[];
    let failed=false;
    client.sendCommand=async ([cmd,cursor]:string[])=>{
      if (cmd!=='SCAN') {
        throw new Error(cmd);
      }
      cursors.push(cursor);
      if (cursor==='0') {
        return ['1',['usr_a']];
      }
      if (cursor==='1') {
        if (!failed) {
          failed=true;
          throw new Error('SCAN');
        }
        return ['2',[]];
      }
      return ['0',['usr_b','usr_other']];
    };
    const retry=await sessions.startSessionSync();
    await new Promise(setImmediate);
    expect(jobs).toHaveLength(1);
    expect(data.has('usr_a')).toBe(false);
    expect(data.has('usr_b')).toBe(true);
    expect(await readUser('b')).toBe(false);
    expect((await readUser('other')).id).toBe(99);
    await retry();
    expect(cursors).toEqual(['0','1','0','1','2']);
    expect(Array.from(data.keys())).toEqual(['usr_other']);
    expect(index.size).toBe(0);
    expect(jobs).toHaveLength(0);
  });

  test('L2 userSessions: периодический опрос забирает задание триггера, созданное после запуска',async ()=>{
    const {data,jobs,kicks,sessions,poll}=createSessionSyncFixture();
    await sessions.startSessionSync();
    expect(kicks).toHaveLength(0);
    jobs.push({id:88,user_id:42,rights_version:null,revoked_keys:['a'],keep_key:null});
    await poll();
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

  test('L1: сообщение получают все вкладки, после перехода последнего сокета в CLOSING нужен серверный push',async ()=>{
    const pushes:number[]=[];
    const harness=createGatewayHarness({
      restoreB1:async (key:string)=>encodeMock({data:{res:true,user:(key==='viewer')?{id:43,authId:8}:{id:42,authId:7}}}),
      sendPushNotification:async (_sub,_title,_body,_actions,data)=>{
        pushes.push(data.msgId);
        return true;
      }
    });
    const sender=await harness.openClient('sender0');
    const first=await harness.openClient('viewer1');
    const second=await harness.openClient('viewer2');
    await sender.loginRestore('sender');
    await first.loginRestore('viewer');
    await second.loginRestore('viewer');
    const users=[{user_id:43,rn:1,key_socket:'viewer',subscription:{endpoint:'mock'}}];
    let msgId=0;
    harness.gateway.api.chat={setMsgTxt:async ()=>encodeMock({data:{msgId:++msgId,groupType:1,users}})};
    const send=async ()=>{
      const params={groupId:1,type:1,edit:0,txt:'Сообщение'};
      await sender.send(`method,webRtc,${msgId+1},`+JSON.stringify([{type:'chatSendMsgTxt',params}]));
      await new Promise(setImmediate);
    };
    const events=(frames:string[])=>frames.filter(f=>f.startsWith('methodFront,1,chatBroadcastMsg')).map(f=>f.split(',')[2]);
    await send();
    expect(events(first.textFrames)).toEqual(['chatBroadcastMsgSync']);
    expect(events(second.textFrames)).toEqual(['chatBroadcastMsg']);
    second.ws.readyState=2;
    await send();
    expect(events(first.textFrames)).toEqual(['chatBroadcastMsgSync','chatBroadcastMsg']);
    expect(pushes).toEqual([]);
    // close последней подключившейся вкладки не переводит всю сессию в офлайн.
    await second.close();
    expect(harness.stateChanges).toEqual([]);
    await send();
    expect(events(first.textFrames)).toEqual(['chatBroadcastMsgSync','chatBroadcastMsg','chatBroadcastMsg']);
    first.ws.readyState=2;
    await send();
    expect(pushes).toEqual([4]);
    expect(events(second.textFrames)).toHaveLength(1);
    await first.close();
    expect(harness.stateChanges).toEqual([{state:false,authId:8}]);
  });

  test('L1: sendChatToTabs и keyHasOpenSocket для пересылки, удаления, реакций и фильтра rn=1 в offAuthUsers',async ()=>{
    const pushes:Array<{endpoint:string;msgId?:number;msgIds?:number[]}>=[];
    const harness=createGatewayHarness({
      restoreB1:async (key:string)=>encodeMock({data:{res:true,user:(key==='viewer')?{id:43,authId:8}:{id:42,authId:7}}}),
      sendPushNotification:async (sub,_title,_body,_actions,data)=>{
        pushes.push({endpoint:sub.endpoint,msgId:data?.msgId,msgIds:data?.msgIds});
        return true;
      }
    });
    const sender=await harness.openClient('sender0');
    const first=await harness.openClient('viewer1');
    const second=await harness.openClient('viewer2');
    await sender.loginRestore('sender');
    await first.loginRestore('viewer');
    await second.loginRestore('viewer');

    const viewerRow={user_id:43,rn:1,key_socket:'viewer',user_hash:'h43',subscription:{endpoint:'mock'}};
    // getSqlUserBroadcast возвращает для rn=2 подписку без сессии и без key_socket.
    const usersWithOffline=[
      viewerRow,
      {user_id:44,rn:1,key_socket:'offPrimary',user_hash:'h44',subscription:null},
      {user_id:45,rn:2,key_socket:null,user_hash:'h45',subscription:{endpoint:'offline'}}
    ];
    harness.gateway.api.chat={
      setMsgTxt:async ()=>encodeMock({data:{msgId:100,groupType:1,users:usersWithOffline}}),
      forwardMsgs:async ()=>encodeMock({data:{
        ok:true,
        groupType:1,
        msgs:[
          {id:101,txt:'Комментарий',type:1,parentId:null},
          {id:102,txt:'Копия',type:1,parentId:50,parentType:1,parentAutorId:42,parentFio:'User',parentStage:1}
        ],
        users:[viewerRow]
      }}),
      delMsgs:async ()=>encodeMock({data:{ok:true,ids:[101,102],unread:{43:1},users:usersWithOffline}}),
      setMsgReact:async ()=>encodeMock({data:{autorId:42,users:[viewerRow]}})
    };
    const send=async (id:number,type:string,params:any)=>{
      await sender.send(`method,webRtc,${id},`+JSON.stringify([{type,params}]));
      await new Promise(setImmediate);
    };
    const events=(frames:string[])=>frames.filter(f=>f.startsWith('methodFront,1,chatBroadcast')).map(f=>{
      const start=f.indexOf(',','methodFront,1,'.length);
      return {method:f.slice('methodFront,1,'.length,start),data:JSON.parse(f.slice(start+1))};
    });

    // В offAuthUsers попадают только записи rn=1 без открытого сокета, а не rn>1.
    await send(10,'chatSendMsgTxt',{groupId:1,type:1,edit:0,txt:'Текст'});
    expect(harness.offAuthUsersKeys).toEqual([['offPrimary']]);
    expect(pushes).toEqual([{endpoint:'offline',msgId:100}]);
    pushes.length=0;

    // Пересылка: обе вкладки получают сообщения (Sync + Msg), серверный push не идёт.
    await send(11,'chatForwardMsgs',{groupId:1,msgIds:[50],txt:'Комментарий'});
    const initial=events(second.textFrames);
    expect(initial).toMatchObject([
      {method:'chatBroadcastMsg',data:{groupId:1,msgId:100}},
      {method:'chatBroadcastMsg',data:[{groupId:1,msgId:101},{groupId:1,msgId:102,parentId:50}]}
    ]);
    expect(events(first.textFrames)).toEqual(initial.map(({data})=>({method:'chatBroadcastMsgSync',data})));
    expect(pushes).toEqual([]);

    // Удаление и реакции доходят до обеих открытых вкладок без подмены имени события и без push.
    await send(12,'chatDelMsgs',{groupId:1,msgIds:[101,102]});
    expect(harness.offAuthUsersKeys).toEqual([['offPrimary'],['offPrimary']]);
    await send(13,'chatSendMsgReact',{groupId:1,edit:100,react:'like'});
    const changes=[
      {method:'chatBroadcastMsgsDel',data:{groupId:1,ids:[101,102],autorId:42,unread:1}},
      {method:'chatBroadcastMsgReact',data:{id:100,autorId:42,react:'like'}}
    ];
    expect(events(first.textFrames).slice(2)).toEqual(changes);
    expect(events(second.textFrames).slice(2)).toEqual(changes);
    expect(pushes).toEqual([]);

    // Если все сокеты ключа перешли в CLOSING, sendChatBroadcast для пересылки отправляет серверный push.
    first.ws.readyState=2;
    second.ws.readyState=2;
    await send(14,'chatForwardMsgs',{groupId:1,msgIds:[50],txt:'В офлайн'});
    expect(pushes).toEqual([{endpoint:'mock',msgId:102,msgIds:[101,102]}]);
    expect(events(first.textFrames)).toHaveLength(4);
    expect(events(second.textFrames)).toHaveLength(4);
  });

  test('L1 chatBroadcastMsg: у события типа 8 есть ID нового участника, контакты доступны только в группе',async ()=>{
    for (const type of [2,3]) {
      const harness=createGatewayHarness({
        set:async (login:string)=>encodeMock({data:{res:true,user:{id:(login==='viewer')?43:42,authId:7}}})
      });
      const admin=await harness.openClient('one');
      const viewer=await harness.openClient('two');
      await admin.loginRestore('admin');
      await viewer.loginRestore('viewer');
      const usrNew={id:44,fio:'Участник',login:'newuser',email:'user@example.com',phone:'89991234567',photo:null};
      harness.gateway.api.chat={
        groupMemberAdminAgreement:async ()=>encodeMock({data:{
          ok:true,agree:3,groupInfo:{type,name:'Чат'},usrNew,
          msgGM:{msgId:9,users:[{user_id:43,rn:1,key_socket:'viewer',subscription:null}]}
        }})
      };
      const params={chatGroupsId:1,msgId:8,agree:3};
      await admin.send('method,webRtc,1,'+JSON.stringify([{type:'chatGroupMemberAdminAgreement',params}]));
      await new Promise(setImmediate);
      expect(admin.replies[1]?.data).toEqual({ok:true,agree:3});
      const prefix='methodFront,1,chatBroadcastMsg,';
      const frames=viewer.textFrames.filter(f=>f.startsWith(prefix));
      expect(frames).toHaveLength(1);
      const event=JSON.parse(frames[0].slice(prefix.length));
      expect(event).toMatchObject({groupId:1,txt:44,type:8,msgId:9,autorId:42});
      expect(event.contact).toEqual((type===2)?usrNew:{...usrNew,email:null,phone:null});
      if (type===3) {
        expect(frames[0]).not.toContain(usrNew.email);
        expect(frames[0]).not.toContain(usrNew.phone);
      }
    }
  });

  test('L1 принимает для файлов только подтверждение своей сессии, выданное после входа',()=>{
    const common=runIsolated('backend_l1/services/common.js',{
      'node:crypto':crypto,'./redis.js':{},'../configs/configs.js':{}
    },{process:{env:{L1_FILES_SECRET:crypto.randomBytes(32).toString('hex')}}});
    const read=(cookie:string)=>common.getFilesKey({headers:{cookie:'fkey='+encodeURIComponent(cookie)}});
    const ticket=common.issueFilesKey('session.1');
    expect(read(ticket)).toBe('session.1');
    expect(read('session.1')).toBeNull();
    expect(read(ticket.replace('session.1','session.2'))).toBeNull();
    expect(read(ticket.slice(0,-1))).toBeNull();

    const noSecret=runIsolated('backend_l1/services/common.js',{
      'node:crypto':crypto,'./redis.js':{},'../configs/configs.js':{}
    },{process:{env:{}}});
    expect(noSecret.issueFilesKey('session.1')).toBeNull();
    expect(noSecret.getFilesKey({headers:{cookie:'fkey='+encodeURIComponent(ticket)}})).toBeNull();
  });

  test('L1 filesSet: прерванная загрузка очищает подготовленные файлы без регистрации билета',async ()=>{
    const saved:string[]=[];
    const removed:string[][]=[];
    let registrations=0;
    const filesSet=runIsolated('backend_l1/controllers/filesSet.js',{
      'node:crypto':crypto,
      '../services/common.js':{getFilesKey:()=>'key'},
      '../configs/configs':{filesServer:'http://files'},
      '../services/apiRelay.js':{api:{chat:{
        checkMember:async ()=>encodeMock({data:1}),
        registerUpload:async ()=>{registrations++;}
      }}},
      msgpackr:{decode:decodeMock},
      '../services/multipart.js':async (_req:any,opts:any)=>{
        saved.push(opts.prepare('part1.txt').path,opts.prepare('part2.txt').path);
        throw new Error('Соединение прервано');
      }
    },{
      fetch:async (_url:string,opts:any)=>{
        removed.push(JSON.parse(opts.body).path);
        return {ok:true};
      }
    });
    const denied:number[]=[];
    await filesSet.post({headers:{token:'other',type:'o',groupid:'123'}},{
      writeHead:(status:number)=>({end:()=>denied.push(status)})
    });
    expect(denied).toEqual([400]);
    expect(saved).toHaveLength(0);
    for (const destroyed of [false,true]) {
      const responses:number[]=[];
      const res={destroyed,writeHead:(status:number)=>({end:()=>responses.push(status)})};
      const start=saved.length;
      await filesSet.post({headers:{token:'key',type:'o',groupid:'123'}},res);
      expect(saved.slice(start)).toHaveLength(2);
      expect(removed[removed.length-1]).toEqual(saved.slice(start));
      expect(responses).toEqual((destroyed)?[]:[400]);
    }
    expect(removed).toHaveLength(2);
    expect(registrations).toBe(0);
  });

  test('L2 pendingUploads: при сбое хранилища оставляет билет, повтор с отсутствующим файлом завершает очистку',async ()=>{
    const calls:any[]=[];
    const removed:any[]=[];
    const query={find0:async ({sql,params}:any)=>{
      if (sql.startsWith('DELETE FROM chat_pending_uploads')) {
        removed.push(params);
        return [];
      }
      return [{ticket:'t1',group_id:123,files:[{t:'o',k:'first'},{t:'v',k:'second'}]}];
    }};
    const {cleanup}=runIsolated('backend_l2/services/pendingUploads.js',{
      '../db_apis/query.js':query,'../configs/configs.js':{filesServer:'http://files'}
    },{
      fetch:async (url:string,options:any)=>{
        calls.push({url,method:options.method,...JSON.parse(options.body)});
        return {ok:calls.length>1,json:async ()=>({code:(calls.length===1)?-1:-7})};
      }
    });
    await expectVmRejects(cleanup(),/Ошибка удаления временных файлов/);
    expect(removed).toEqual([]);
    await cleanup();
    const request={url:'http://files/files/del',method:'POST',path:['12/123/o/first','12/123/v/second']};
    expect(calls).toEqual([request,request]);
    expect(removed).toEqual([[['t1']]]);
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. Изоляция медиакомнат (media.js), SSRF Web Push и файловый контроллер (filesDel/filesGet)
  // ═══════════════════════════════════════════════════════════════════════════

  test('L1 exportFile: HEAD сохраняет билет, только первый GET забирает поток CSV',async ()=>{
    const key='a'.repeat(48);
    const commands:string[]=[];
    const tx={
      get(name:string) { commands.push('get '+name); return this; },
      del(name:string) { commands.push('del '+name); return this; },
      exec:async ()=>[JSON.stringify({userId:42,fileName:'Отчёт.csv',fileNameAscii:'report.csv',gzip:false}),1]
    };
    const file=runIsolated('backend_l1/controllers/exportFile.js',{
      stream,'../services/common.js':{isGatewayPeer:()=>true},'../services/redis.js':{client:{multi:()=>tx}}
    });
    const response=()=>{
      const res=Object.assign(new stream.PassThrough(),{
        status:0,headers:{} as Record<string,string>,body:'',
        writeHead(code:number,headers:Record<string,string>) {
          this.status=code;
          this.headers=headers;
        }
      });
      res.on('data',chunk=>{res.body+=chunk.toString();});
      return res;
    };
    const req=Object.assign(new stream.PassThrough(),{method:'POST',headers:{'x-export-key':key}});
    const control=response();
    await file.push(req,control);
    expect(commands).toEqual(['get exportTicket_'+key,'del exportTicket_'+key]);
    expect(control.status).toBe(200);
    expect(control.body).toBe('ready\n');
    const download=(method:string)=>{
      const res=response();
      file.get({method,url:'/export/get?key='+key},res);
      return res;
    };
    const head=download('HEAD');
    expect(head.status).toBe(204);
    expect(head.headers['X-Export-Ready']).toBe('1');
    expect(head.body).toBe('');
    const csv=download('GET');
    expect(csv.status).toBe(200);
    expect(csv.headers['Content-Disposition']).toContain(encodeURIComponent('Отчёт.csv'));
    expect(control.body).toBe('ready\ngo\n');
    expect(download('GET').status).toBe(404);
    expect(download('HEAD').status).toBe(404);
    const done=once(control,'finish');
    req.end('id,name\n1,Тест\n');
    await done;
    expect(csv.body).toBe('id,name\n1,Тест\n');
    expect(control.body).toBe('ready\ngo\ndone\n');
  });

  test('L1 media: изоляция продюсеров разных комнат и сброс при обрыве main',async ()=>{
    let servedApi:any=null;
    let onPeerClose!:(peer:{role:string})=>void;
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
      perf_hooks:{performance},
      './apiRelay.js':{
        connect:()=>({call:async ()=>true,notify:noop}),
        serve:(_role:string,apiObj:any,opts:any)=>{
          servedApi=apiObj;
          onPeerClose=opts.onPeerClose;
        }
      }
    });

    expect(servedApi).not.toBeNull();
    // Методы ESP32-камер и перекодирования ffmpeg удалены
    expect(servedApi.camStart).toBeUndefined();
    expect(servedApi.camFrame).toBeUndefined();
    expect(servedApi.camStop).toBeUndefined();
    expect(servedApi.camList).toBeUndefined();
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

    await test.step('Только обрыв main сбрасывает все комнаты и разрешает повторное использование sid',async ()=>{
      const oldMember=(rid:string,uid:number,sid:number)=>servedApi.webRtc({rid,uid,sid},{type:'createSendTransport'});
      onPeerClose({role:'files'});
      expect((await oldMember('roomA',1,101)).type).toBe('sendTransportCreated');
      servedApi.socketClosed(103);
      onPeerClose({role:'main'});
      for (const result of [await oldMember('roomA',1,101),await oldMember('roomB',3,103)]) {
        expect(result).toEqual({type:'error',data:'No valid room or member'});
      }
      expect((await servedApi.join({rid:'roomB',kind:'call',roomId:'roomB',uid:3,sid:103,user:{id:3}})).type)
        .toBe('routerRtpCapabilities');
    });

    // Проверка ограничения ожидания занятого слота в join (Already in room)
    const immediateTimers=()=>{};
    let servedFastJoin:any=null;
    runIsolated('backend_l1/services/media.js',{
      mediasoup:{createWorker:async ()=>fakeWorker},
      '../configs/configs.js':{rtc:{workers:1,port:0,listenIp:'127.0.0.1'}},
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

  test('L1 media и configs: H.264 по умолчанию, понижение H.264 -> VP9 -> VP8 и отключение через RTC_H264_OFF=1',async ()=>{
    // 1. Парсинг RTC_H264_OFF в backend_l1/configs/configs.js
    const loadConfigs=(env:Record<string,string|undefined>)=>runIsolated('backend_l1/configs/configs.js',{},{
      process:{env}
    });
    expect(loadConfigs({}).rtc.h264Off).toBe(false);
    expect(loadConfigs({RTC_H264_OFF:'0'}).rtc.h264Off).toBe(false);
    expect(loadConfigs({RTC_H264_OFF:'1'}).rtc.h264Off).toBe(true);
    expect(loadConfigs({RTC_H264_OFF:' 1 '}).rtc.h264Off).toBe(true);

    // Хелпер запуска media.js с управляемым флагом h264Off и сбором уведомлений main
    const startMedia=(h264Off:boolean)=>{
      let servedApi:any=null;
      let routerMediaCodecs:any[]=[];
      const notifications:Array<{method:string;args:any[]}>=[];
      const fakeRouter={
        rtpCapabilities:{codecs:[]},
        canConsume:()=>false,
        createWebRtcTransport:async ()=>({
          id:'tr1',closed:false,close:noop,iceParameters:{},iceCandidates:[],dtlsParameters:{},
          observer:new EventEmitter(),on:noop
        })
      };
      const fakeWorker:any=new EventEmitter();
      fakeWorker.createRouter=async (opts:any)=>{
        routerMediaCodecs=opts.mediaCodecs;
        return fakeRouter;
      };
      fakeWorker.close=noop;
      runIsolated('backend_l1/services/media.js',{
        mediasoup:{createWorker:async ()=>fakeWorker},
        '../configs/configs.js':{rtc:{workers:1,port:0,listenIp:'127.0.0.1',h264Off}},
        perf_hooks:{performance},
        './apiRelay.js':{
          connect:()=>({
            call:async ()=>true,
            notify:(method:string,args:any[])=>{notifications.push({method,args});}
          }),
          serve:(_role:string,apiObj:any)=>{servedApi=apiObj;}
        }
      });
      return {servedApi,getCodecs:()=>routerMediaCodecs,notifications};
    };

    const caps=(...mimes:string[])=>({codecs:mimes.map((mimeType)=>({mimeType}))});

    // 2. По умолчанию (h264Off=false): роутер содержит H.264 (Constrained Baseline 42e01f), VP9, VP8, Opus
    const mDefault=startMedia(false);
    await mDefault.servedApi.join({rid:'c1',kind:'call',roomId:'c1',uid:1,sid:11,user:{id:1,fio:'U1'}});
    expect(mDefault.getCodecs().map((c:any)=>c.mimeType)).toEqual(['video/H264','video/VP9','video/VP8','audio/opus']);
    expect(mDefault.getCodecs()[0].parameters).toEqual({
      'packetization-mode':1,
      'profile-level-id':'42e01f',
      'level-asymmetry-allowed':1
    });

    // Участник 1 с H.264/VP9/VP8 -> комната в H.264
    const r1=await mDefault.servedApi.webRtc(
      {rid:'c1',uid:1,sid:11},
      {type:'consume',rtpCapabilities:caps('video/H264','video/VP9','video/VP8'),sendRtpCapabilities:caps('video/H264','video/VP9','video/VP8')}
    );
    expect(r1.videoCodec).toBe('video/H264');

    // Участник 2 без H.264 (VP9/VP8) -> комната переходит на VP9, участнику 1 уходит webRtcVideoCodec
    await mDefault.servedApi.join({rid:'c1',kind:'call',roomId:'c1',uid:2,sid:12,user:{id:2,fio:'U2'}});
    const r2=await mDefault.servedApi.webRtc(
      {rid:'c1',uid:2,sid:12},
      {type:'consume',rtpCapabilities:caps('video/VP9','video/VP8'),sendRtpCapabilities:caps('video/VP9','video/VP8')}
    );
    expect(r2.videoCodec).toBe('video/VP9');
    expect(mDefault.notifications.at(-1)).toEqual({
      method:'l1.frontSend',
      args:[[11],'webRtcVideoCodec',{mimeType:'video/VP9'}]
    });

    // Участник 3 с H.264/VP9/VP8 -> комната остаётся на VP9 (обратно вверх не переключается)
    await mDefault.servedApi.join({rid:'c1',kind:'call',roomId:'c1',uid:3,sid:13,user:{id:3,fio:'U3'}});
    const r3=await mDefault.servedApi.webRtc(
      {rid:'c1',uid:3,sid:13},
      {type:'consume',rtpCapabilities:caps('video/H264','video/VP9','video/VP8'),sendRtpCapabilities:caps('video/H264','video/VP9','video/VP8')}
    );
    expect(r3.videoCodec).toBe('video/VP9');

    // Участник 4 только с VP8 -> комната переходит на VP8, уведомляются все остальные (11, 12, 13)
    await mDefault.servedApi.join({rid:'c1',kind:'call',roomId:'c1',uid:4,sid:14,user:{id:4,fio:'U4'}});
    const r4=await mDefault.servedApi.webRtc(
      {rid:'c1',uid:4,sid:14},
      {type:'consume',rtpCapabilities:caps('video/VP8'),sendRtpCapabilities:caps('video/VP8')}
    );
    expect(r4.videoCodec).toBe('video/VP8');
    expect(mDefault.notifications.at(-1)).toEqual({
      method:'l1.frontSend',
      args:[[11,12,13],'webRtcVideoCodec',{mimeType:'video/VP8'}]
    });

    // 3. Пересечение возможностей участников: U1 [H.264, VP8] + U2 [VP9, VP8] -> сразу VP8 (без несовместимого VP9)
    await mDefault.servedApi.join({rid:'c2',kind:'call',roomId:'c2',uid:1,sid:21,user:{id:1}});
    await mDefault.servedApi.webRtc(
      {rid:'c2',uid:1,sid:21},
      {type:'consume',rtpCapabilities:caps('video/H264','video/VP8'),sendRtpCapabilities:caps('video/H264','video/VP8')}
    );
    await mDefault.servedApi.join({rid:'c2',kind:'call',roomId:'c2',uid:2,sid:22,user:{id:2}});
    const rCross=await mDefault.servedApi.webRtc(
      {rid:'c2',uid:2,sid:22},
      {type:'consume',rtpCapabilities:caps('video/VP9','video/VP8'),sendRtpCapabilities:caps('video/VP9','video/VP8')}
    );
    expect(rCross.videoCodec).toBe('video/VP8');

    // 4. Асимметричный браузер (приём H.264 есть, отправки H.264 нет) -> сразу выбирает VP9
    await mDefault.servedApi.join({rid:'c3',kind:'call',roomId:'c3',uid:1,sid:31,user:{id:1}});
    const rAsym=await mDefault.servedApi.webRtc(
      {rid:'c3',uid:1,sid:31},
      {type:'consume',rtpCapabilities:caps('video/H264','video/VP9','video/VP8'),sendRtpCapabilities:caps('video/VP9','video/VP8')}
    );
    expect(rAsym.videoCodec).toBe('video/VP9');

    // 5. RTC_H264_OFF=1 (h264Off=true): H.264 отсутствует в роутере, основной кодек VP9, запасной VP8
    const mNoH264=startMedia(true);
    await mNoH264.servedApi.join({rid:'c4',kind:'call',roomId:'c4',uid:1,sid:41,user:{id:1}});
    expect(mNoH264.getCodecs().map((c:any)=>c.mimeType)).toEqual(['video/VP9','video/VP8','audio/opus']);
    const rOff1=await mNoH264.servedApi.webRtc(
      {rid:'c4',uid:1,sid:41},
      {type:'consume',rtpCapabilities:caps('video/H264','video/VP9','video/VP8'),sendRtpCapabilities:caps('video/H264','video/VP9','video/VP8')}
    );
    expect(rOff1.videoCodec).toBe('video/VP9');
    await mNoH264.servedApi.join({rid:'c4',kind:'call',roomId:'c4',uid:2,sid:42,user:{id:2}});
    const rOff2=await mNoH264.servedApi.webRtc(
      {rid:'c4',uid:2,sid:42},
      {type:'consume',rtpCapabilities:caps('video/VP8'),sendRtpCapabilities:caps('video/VP8')}
    );
    expect(rOff2.videoCodec).toBe('video/VP8');

    // Несовместимый участник не меняет кодек остальных. После выхода участника
    // без H.264 новый участник может потребовать переход с VP9 обратно на H.264.
    const joinWith=async (uid:number,...codecs:string[])=>{
      const ctx={rid:'c5',uid,sid:50+uid};
      await mDefault.servedApi.join({...ctx,kind:'vc',roomId:ctx.rid,user:{id:uid}});
      return (await mDefault.servedApi.webRtc(ctx,{
        type:'consume',rtpCapabilities:caps(...codecs),sendRtpCapabilities:caps(...codecs)
      })).videoCodec;
    };
    expect(await joinWith(1,'video/H264','video/VP9')).toBe('video/H264');
    expect(await joinWith(2,'video/VP9')).toBe('video/VP9');
    const n=mDefault.notifications.length;
    expect(await joinWith(3,'video/VP8')).toBe('video/VP9');
    expect(await joinWith(4)).toBe('video/VP9');
    expect(mDefault.notifications).toHaveLength(n);
    await mDefault.servedApi.leave('c5',2,52);
    await mDefault.servedApi.leave('c5',3,53);
    expect(await joinWith(5,'video/H264')).toBe('video/H264');
    expect(mDefault.notifications.at(-1)?.args[2]).toEqual({mimeType:'video/H264'});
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
