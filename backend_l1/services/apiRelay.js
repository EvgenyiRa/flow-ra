'use strict';
//связь между процессами backend_l1 (роли см. index.js) по прямым Unix-сокетам, минуя главный процесс кластера:
//каждая роль-сервер (main, media) слушает свой абстрактный сокет Linux (без файла на диске),
//данные идут через буферы ядра в оперативной памяти, без TCP/IP. Кадр: [4 байта длина][msgpack];
//кадры одного тика отправляются одним системным вызовом (cork/uncork).
//  files -> main: методы l2 (api.chat.X(...) работает так же, как require('./webSocket.js').api.chat.X(...));
//  main -> media: управление mediasoup (services/media.js);
//  media -> main: уведомления браузерам (relayApi в webSocket.js).
//call - вызов с ответом: промис не отклоняется, при ошибке/недоступности процесса - false;
//notify - без ответа (уведомления браузерам, закрытие сокетов и т.п.)
const net=require('net'),
      { pack, unpack }=require('msgpackr');

//общая часть имён сокетов и ключ доступа задаёт главный процесс (index.js) через env. Абстрактный сокет не защищён
//правами файла, поэтому первым кадром клиент присылает ключ (и свою роль), без ключа соединение закрывается
const relayBase=process.env.L1_RELAY_NAME || 'flow-ra-l1-relay',
      relayToken=process.env.L1_RELAY_TOKEN || '',
      relayRole=process.env.ROLE || '',
      //сколько ждать ответа, мс (процесс мог зависнуть или ждать подключения l2)
      relayTimeout=120000,
      //после неудачного подключения столько мс вызовы сразу получают false, уведомления отбрасываются
      //(иначе каждое уведомление заново подключалось бы к упавшему процессу)
      reconnectDelay=1000,
      //защита от мусора в потоке
      maxFrame=100*1024*1024;

//сокет процесса роли name
const relayPath=(name)=>`\0${relayBase}-${name}`;

//кадр: длина + msgpack (копия: pack переиспользует свой внутренний буфер)
const frame=(obj)=>{
  const body=pack(obj),
        buf=Buffer.allocUnsafe(4+body.length);
  buf.writeUInt32BE(body.length,0);
  body.copy(buf,4);
  return buf;
}

//все кадры одного тика уходят в сокет одной записью
const sendFrame=(sock,obj)=>{
  if (sock.destroyed) {
    return;
  }
  if (sock.writableCorked===0) {
    sock.cork();
    process.nextTick(()=>sock.uncork());
  }
  sock.write(frame(obj));
}

//разбор потока на кадры
const frameReader=(sock,onMsg)=>{
  let buf=null;
  sock.on('data',(chunk)=>{
    buf=(buf)?Buffer.concat([buf,chunk]):chunk;
    while (buf.length>=4) {
      const len=buf.readUInt32BE(0);
      if (len>maxFrame) {
        console.error(`api relay: слишком большой кадр ${len}`);
        sock.destroy();
        buf=null;
        return;
      }
      if (buf.length<(4+len)) {
        break;
      }
      const body=buf.subarray(4,4+len);
      buf=buf.subarray(4+len);
      let msg;
      try {
        //Buffer в сообщении - срез принятого блока (без копирования), блок после приёма не меняется
        msg=unpack(body);
      } catch (err) {
        console.error('api relay: ошибка разбора кадра',err);
        sock.destroy();
        buf=null;
        return;
      }
      onMsg(msg);
    }
    if ((buf) && (buf.length===0)) {
      buf=null;
    }
  });
}

//---------- клиент: вызовы другого процесса ----------
const peers=new Map();//имя роли -> клиент
let sweepTimer=null;

//просроченные вызовы - одним таймером на все, а не таймером на каждый вызов
const startSweep=()=>{
  if (sweepTimer) {
    return;
  }
  sweepTimer=setInterval(()=>{
    const now=Date.now();
    for (const peer of peers.values()) {
      peer.sweep(now);
    }
  },5000);
  sweepTimer.unref();
}

//клиент процесса роли name: {api, call(method,args), notify(method,args), onClose(cb)};
//соединение создаётся при первом обращении и заново после обрыва (процесс перезапустился);
//onClose - обрыв установленного соединения (процесс упал или перезапущен: его состояние потеряно)
const connect=(name)=>{
  const exist=peers.get(name);
  if (exist) {
    return exist;
  }
  const path=relayPath(name),
        pending=new Map(),//id вызова -> {resolve,sock,method,deadline}
        closeCbs=[];
  let sock=null,
      seq=0,
      downUntil=0,
      down=false;

  //ответ с этим id уже не придёт
  const finish=(id,res)=>{
    const one=pending.get(id);
    if (one) {
      pending.delete(id);
      one.resolve(res);
    }
  }

  const getSocket=()=>{
    if ((sock) && (!sock.destroyed)) {
      return sock;
    }
    if (Date.now()<downUntil) {
      return null;
    }
    const s=net.connect(path);
    let connected=false;
    sock=s;
    frameReader(s,(msg)=>finish(msg.id,msg.r));
    s.on('connect',()=>{
      connected=true;
      if (down) {
        down=false;
        console.log(`api relay: соединение с ${name} восстановлено`);
      }
    });
    s.on('error',(err)=>{
      if (connected) {
        console.error(`api relay: соединение с ${name}: ${err.code || err.message}`);
        return;
      }
      downUntil=Date.now()+reconnectDelay;
      //в журнал - только первая неудача подряд
      if (!down) {
        down=true;
        console.error(`api relay: ${name} недоступен: ${err.code || err.message}`);
      }
    });
    s.on('close',()=>{
      if (sock===s) {
        sock=null;
      }
      //вызовы, отправленные в это соединение, ответа уже не получат
      for (const [id,one] of pending) {
        if (one.sock===s) {
          finish(id,false);
        }
      }
      if (connected) {
        console.error(`api relay: соединение с ${name} закрыто`);
        for (const cb of closeCbs) {
          try {
            cb();
          } catch (err) {
            console.error(`api relay: обработчик закрытия ${name}`,err);
          }
        }
      }
    });
    //запись до установки соединения буферизуется сокетом
    sendFrame(s,{token:relayToken,role:relayRole});
    return s;
  }

  const call=(method,args)=>new Promise((resolve)=>{
    const s=getSocket();
    if (!s) {
      resolve(false);
      return;
    }
    startSweep();
    const id=++seq;
    pending.set(id,{resolve,sock:s,method,deadline:Date.now()+relayTimeout});
    sendFrame(s,{id,m:method,a:args});
  });

  //кадр без id - сервер не отвечает
  const notify=(method,args)=>{
    const s=getSocket();
    if (s) {
      sendFrame(s,{m:method,a:args});
    }
  }

  const sweep=(now)=>{
    for (const [id,one] of pending) {
      if (one.deadline<=now) {
        console.error(`api relay: timeout ${name}.${one.method}`);
        finish(id,false);
      }
    }
  }

  //api.a.b.c(...args) -> call('a.b.c',args); дерево методов строится по обращению (список методов знает только сервер),
  //узлы кэшируются, чтобы не создавать объекты на каждый вызов
  const nodes=new Map();
  const apiNode=(p)=>{
    let node=nodes.get(p);
    if (!node) {
      node=new Proxy(()=>{},{
        //then - чтобы узел не считался thenable при await
        get:(target,prop)=>(((typeof prop!=='string') || (prop==='then'))?undefined:apiNode((p==='')?prop:`${p}.${prop}`)),
        apply:(target,thisArg,args)=>call(p,args)
      });
      nodes.set(p,node);
    }
    return node;
  }

  const peer={
    api:apiNode(''),
    call,
    notify,
    onClose:(cb)=>{
      closeCbs.push(cb);
    },
    sweep
  };
  peers.set(name,peer);
  return peer;
}

//---------- сервер: выполнение вызовов других процессов ----------
//метод по имени 'a.b.c' в первом дереве, где он есть (null - нет такого: например, l2 ещё не подключился)
const findMethod=(trees,method)=>{
  if (typeof method!=='string') {
    return null;
  }
  const parts=method.split('.');
  for (const tree of trees) {
    let node=tree;
    for (const part of parts) {
      if ((node===null) || ((typeof node!=='object') && (typeof node!=='function')) || (!Object.hasOwn(node,part))) {
        node=null;
        break;
      }
      node=node[part];
    }
    if (typeof node==='function') {
      return node;
    }
  }
  return null;
}

const runCall=async (trees,msg)=>{
  try {
    const fn=findMethod(trees,msg.m);
    if (fn) {
      const res=await fn(...((Array.isArray(msg.a))?msg.a:[]));
      return (res===undefined)?false:res;
    }
    console.log(`api relay: метод ${msg.m} не загружен (нет подключения l2?)`);
  } catch (err) {
    console.error(`api relay: ошибка ${msg.m}`,err);
  }
  return false;
}

//процесс роли name принимает вызовы других процессов: apiIn - дерево методов или массив деревьев (поиск по порядку);
//opts.onPeerClose(peer) - соединение клиента {role} закрыто (его процесс упал или перезапущен)
const serve=(name,apiIn,opts)=>{
  const trees=(Array.isArray(apiIn))?apiIn:[apiIn],
        path=relayPath(name),
        onPeerClose=opts?.onPeerClose;
  const server=net.createServer((s)=>{
    let peer=null;
    s.on('error',(err)=>{
      console.error(`api relay: соединение с ${(peer)?peer.role:'?'}: ${err.code || err.message}`);
    });
    s.on('close',()=>{
      if ((peer) && (typeof onPeerClose==='function')) {
        try {
          onPeerClose(peer);
        } catch (err) {
          console.error('api relay: onPeerClose',err);
        }
      }
    });
    frameReader(s,(msg)=>{
      if (!peer) {
        if ((relayToken!=='') && (msg?.token===relayToken)) {
          peer={role:String(msg.role || '')};
        }
        else {
          console.error('api relay: соединение без верного ключа закрыто');
          s.destroy();
        }
        return;
      }
      if (msg.id===undefined) {
        runCall(trees,msg);
        return;
      }
      runCall(trees,msg).then((res)=>sendFrame(s,{id:msg.id,r:res}));
    });
  });
  //exclusive: сокет создаёт и принимает соединения сам процесс. Без него в воркере кластера сокет держит главный процесс
  //и передаёт каждое соединение воркеру, а пока воркер перезапускается - принимает соединения, которые некому обслужить
  const listen=()=>{
    if (!server.listening) {
      server.listen({path,exclusive:true});
    }
  }
  server.on('listening',()=>{
    console.log(`api relay: ${name} слушает @${path.substring(1)}`);
  });
  server.on('error',(err)=>{
    console.error(`api relay: сервер ${name}`,err);
    setTimeout(listen,1000);
  });
  listen();
  return server;
}

module.exports={
  connect,
  serve,
  //процесс files: методы l2 через main (см. index.js)
  get api() {
    return connect('main').api;
  }
};
