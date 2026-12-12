'use strict';
// node --test scripts/security-stability.test.cjs
// Обработчики из исходников, без запуска серверов, Redis или PostgreSQL.
const {test}=require('node:test'),
      assert=require('node:assert/strict'),
      {readFileSync}=require('node:fs'),
      {resolve}=require('node:path'),
      {runInNewContext}=require('node:vm'),
      {EventEmitter}=require('node:events'),
      {encode,decode}=require('../backend_l1/node_modules/msgpackr'),
      noop=()=>{};

function isolated(file,mocks,globals={},init='') {
  const filename=resolve(__dirname,'..',file),
        mod={exports:{}};
  runInNewContext(readFileSync(filename,'utf8')+'\n'+init,{
    module:mod,
    require:name=>{
      assert.ok(Object.hasOwn(mocks,name),'Не подменён модуль '+name);
      return mocks[name];
    },
    Buffer,AbortSignal,console,
    setTimeout:noop,clearTimeout:noop,setInterval:noop,clearInterval:noop,
    ...globals
  },{filename});
  return mod.exports;
}

async function connection(set) {
  const gateway=isolated('backend_l1/services/webSocket.js',{
    ws:{Server:EventEmitter,OPEN:1},
    msgpackr:{encode,decode},
    crypto:require('node:crypto'),
    perf_hooks:require('node:perf_hooks'),
    'node:stream':require('node:stream'),
    '../configs/configs.js':{auth:{countSecondBlock:10}},
    './common.js':{getIP:()=>'test',normLang:()=>null,msg:key=>key},
    './redis.js':{client:{exists:async()=>0,del:async()=>1,sendCommand:async()=>'OK'}},
    './apiRelay.js':{connect:()=>({api:{},onClose:noop})},
    './pwaPush.js':{}
  });
  const ws=new EventEmitter(),
        replies=[];
  gateway.api.auth={set};
  ws.send=data=>{
    if (Buffer.isBuffer(data)) {
      const offset=4+data.readUInt32BE(0);
      replies.push({header:data.toString('utf8',4,offset),data:decode(data.subarray(offset)).data});
    }
  };
  ws.readyState=1;
  gateway.keysSockets.temp=ws;
  await gateway.server.listeners('connection')[0](ws,{first:'api',keySocket:'temp'},{destroy:noop});
  const message=ws.listeners('message')[0];
  return {
    login:()=>message('auth,'+JSON.stringify({login:'session',pwd:true,visContacts:true,pwaEndpoint:null})),
    close:async ()=>{
      ws.readyState=3;
      await ws.listeners('close')[0]();
    },
    message,replies,keys:gateway.keysSockets
  };
}

const accepted=encode({data:{res:true,user:{id:42,authId:7}}});
test('После успешного входа сервер отвечает на первый вызов метода',async ()=>{
  const socket=await connection(async ()=>accepted);
  await socket.login();
  await socket.message('method,getIdForCamsRoom,1,[]');
  assert.equal(socket.replies[0]?.data.auth,true);
  assert.deepEqual(socket.replies.map(r=>r.header),['authRes','methodRes,1']);
});

test('Запоздалый ответ на вход не регистрирует закрытое соединение',async ()=>{
  const started=Promise.withResolvers(),
        response=Promise.withResolvers();
  let attempts=0;
  const socket=await connection(()=>{
    attempts++;
    started.resolve();
    return response.promise;
  });
  const login=socket.login();
  await started.promise;
  const duplicate=socket.login();
  await socket.close();
  response.resolve(accepted);
  await Promise.all([login,duplicate]);
  assert.equal(attempts,1);
  assert.deepEqual(Object.keys(socket.keys),[]);
  assert.deepEqual(socket.replies,[]);
});

async function manualTransaction(commitResult='COMMIT') {
  const events=[];
  let timeout;
  const client={
    query:async sql=>{
      events.push(sql);
      return {command:(sql==='COMMIT')?commitResult:sql};
    },
    release:()=>events.push('release')
  };
  const db=isolated('backend_l2/services/database.js',{
    '../configs/configs.js':{database:{dbtype:'pg'}},
    '../db_apis/query.js':{}
  },{pool:{connect:async ()=>client},setTimeout:fn=>{timeout=fn}},'poolPromise=pool;');
  const tx=await db.simpleExecute({sql:'change',isManualCommit:true});
  return {tx,events,timeout};
}

test('После отката по таймеру позднее подтверждение не проходит',async ()=>{
  const {tx,events,timeout}=await manualTransaction();
  await timeout();
  await assert.rejects(tx.manualCommit());
  assert.deepEqual(events,['BEGIN','change','ROLLBACK','release']);
});

test('Если PostgreSQL вернул ROLLBACK вместо COMMIT, фиксация считается неуспешной',async ()=>{
  const {tx,events}=await manualTransaction('ROLLBACK');
  await assert.rejects(tx.manualCommit());
  assert.equal(events.filter(e=>e==='release').length,1);
});

test('При успешной фиксации таймер не может повторно вернуть соединение в пул',async ()=>{
  const {tx,events,timeout}=await manualTransaction();
  const commit=tx.manualCommit(async conn=>{await conn.query('revoke')});
  await timeout();
  await commit;
  assert.deepEqual(events,['BEGIN','change','revoke','COMMIT','release']);
});
