#!/usr/bin/node
'use strict';
const cluster=require('cluster'),
      configs=require('./configs/configs.js');

//роли процессов кластера (связь между ними - прямые Unix-сокеты, services/apiRelay.js):
//main - один процесс на порту configs.webServerPort: вебсокеты браузеров и микросервисов l2, логика звонков, /auth.
//  Сокеты, звонки и соединения с l2 хранятся в его памяти, поэтому он не размножается;
//media - один процесс: mediasoup (транспорты, продюсеры, консумеры видео/аудио), внутри configs.rtc.workers
//  воркеров mediasoup на портах configs.rtc.port+0..workers-1 (udp/tcp, медиапотоки браузеров идут прямо туда). Http-порта нет: сигналы браузеров приходят
//  в вебсокет main, main передаёт их в media, уведомления браузерам media шлёт через main (services/media.js);
//files - configs.filesClusterCount процессов на общем порту configs.webServerFilesPort: загрузка/скачивание файлов (/files).
//  Соединений с l2 у них нет - методы l2 вызывают через main;
//export - один процесс на порту configs.webServerExportPort: выгрузки (поток CSV переписки) из l2 в скачивание браузера (/export).
//  Долгие потоки не нагружают main (вебсокеты, звонки) и files. Поток от l2 (POST) и скачивание браузером (GET)
//  стыкуются в памяти процесса, поэтому он один (в кластере files с общим портом они попали бы в разные процессы)
const roleMain='main',
      roleMedia='media',
      roleFiles='files',
      roleExport='export',
      //сколько ждать завершения процессов при остановке, прежде чем завершить их принудительно, мс
      shutdownTimeout=+process.env.CLUSTER_SHUTDOWN_TIMEOUT || 5000;

if (cluster.isPrimary) {
  console.log(`Start F-control-server: master ${process.pid}, files workers: ${configs.filesClusterCount}`);
  //исправленные файлы пакетов (libsOverride -> node_modules) - до запуска процессов, которые их загружают
  require('./services/patchModules.js').applyPatches();

  //слот процесса: 0 - main, 1 - media, 2..filesClusterCount+1 - files, filesClusterCount+2 - export. Перезапущенный процесс
  //получает тот же слот, а при отладке (--inspect у главного процесса) - тот же порт отладчика: порт главного + 1 + слот
  //(run_docker_dev.sh публикует debugPortCount портов подряд - нужно не меньше filesClusterCount+4)
  let forkSlot=0;
  cluster.setupPrimary({
    inspectPort:()=>process.debugPort+1+forkSlot
  });

  //каналы между процессами (services/apiRelay.js): общая часть имён абстрактных Unix-сокетов (своя у каждого запуска)
  //и ключ доступа к ним - одни на все процессы и их перезапуски
  const relayEnv={
    L1_FILES_SECRET:require('crypto').randomBytes(32).toString('hex'),
    L1_RELAY_NAME:`flow-ra-l1-relay-${process.pid}`,
    L1_RELAY_TOKEN:require('crypto').randomBytes(32).toString('hex')
  };

  let shuttingDown=false;
  const restartTimers=new Set(),
        //упавший сразу после старта процесс перезапускаем с растущей задержкой, чтобы не было бесконечного цикла перезапусков
        restartDelayMin=1000,
        restartDelayMax=30000,
        //прожил дольше - считаем, что он работал нормально, задержка сбрасывается
        stableLifetime=30000,
        slots=[{role:roleMain,delay:0},{role:roleMedia,delay:0}];//slot: {role,delay}
  for (let i=0; i<configs.filesClusterCount; i++) {
    slots.push({role:roleFiles,delay:0});
  }
  slots.push({role:roleExport,delay:0});

  const forkWorker=(slot)=>{
    forkSlot=slot;
    const role=slots[slot].role,
          worker=cluster.fork({...relayEnv,ROLE:role,CLUSTER_WORKER_SLOT:String(slot)});
    worker.slot=slot;
    worker.role=role;
    worker.startTime=Date.now();
    return worker;
  }

  for (let i=0; i<slots.length; i++) {
    forkWorker(i);
  }

  cluster.on('exit',(worker,code,signal)=>{
    console.log(`Worker ${worker.role}(${worker.process.pid}) died (code ${code}${(signal)?`, signal ${signal}`:''})`);
    if (shuttingDown) {
      return;
    }
    const slotState=slots[worker.slot];
    if ((Date.now()-worker.startTime)>=stableLifetime) {
      slotState.delay=0;
    }
    const delay=slotState.delay;
    slotState.delay=Math.min(restartDelayMax,(delay>0)?delay*2:restartDelayMin);
    console.log(`Forking a new ${worker.role} worker${(delay>0)?` in ${delay} ms`:''}...`);
    const timer=setTimeout(()=>{
      restartTimers.delete(timer);
      if (!shuttingDown) {
        forkWorker(worker.slot);
      }
    },delay);
    restartTimers.add(timer);
  });

  //остановка главного процесса: процессы получают SIGTERM и закрываются сами (main - вместе с вебсокетами),
  //не успевшие за shutdownTimeout завершаются принудительно
  const shutdownMaster=async (signal)=>{
    if (shuttingDown) {
      return;
    }
    shuttingDown=true;
    console.log(`Master received ${signal}, terminating workers...`);
    for (const timer of restartTimers) {
      clearTimeout(timer);
    }
    restartTimers.clear();
    const workers=Object.values(cluster.workers || {}).filter(Boolean);
    //таймер принудительного завершения - сразу: один зависший процесс не должен задерживать остановку бесконечно
    const forceTimer=setTimeout(()=>{
      for (const worker of workers) {
        if (!worker.isDead()) {
          console.log(`Killing worker ${worker.role}(${worker.process.pid})`);
          worker.process.kill('SIGKILL');
        }
      }
      process.exit(1);
    },shutdownTimeout);
    await Promise.all(workers.map((worker)=>new Promise((resolve)=>{
      if (worker.isDead()) {
        resolve();
        return;
      }
      worker.once('exit',resolve);
      //при Ctrl+C сигнал получают и сами процессы - повторный вызов их shutdown ничего не делает
      worker.process.kill('SIGTERM');
    })));
    clearTimeout(forceTimer);
    console.log('All workers stopped, master exiting');
    process.exit(0);
  }

  process.on('SIGTERM',()=>shutdownMaster('SIGTERM'));
  process.on('SIGINT',()=>shutdownMaster('SIGINT'));
}
else if (process.env.ROLE===roleMedia) {
  //медиапроцесс: только mediasoup и связь с main, http-сервера нет
  console.log(`Worker ${roleMedia} ${process.pid} (slot ${process.env.CLUSTER_WORKER_SLOT}): starting`);
  const media=require('./services/media.js');

  //ошибка одной асинхронной операции (уведомление, закрытие участника) не должна обрывать медиа всех комнат
  process.on('unhandledRejection',(reason)=>{
    console.error('Unhandled rejection',reason);
  });

  let shuttingDown=false;
  const shutdown=()=>{
    if (shuttingDown) {
      return;
    }
    shuttingDown=true;
    console.log(`Worker ${roleMedia} ${process.pid}: shutting down`);
    media.close();
    process.exit(0);
  }
  process.on('SIGTERM',shutdown);
  process.on('SIGINT',shutdown);
}
else {
  const role=((process.env.ROLE===roleFiles) || (process.env.ROLE===roleExport))?process.env.ROLE:roleMain,
        http=require('http'),
        { performance }=require('perf_hooks'),
        randomBytes=require('crypto').randomBytes,
        common=require('./services/common.js'),
        webServerPort=+((role===roleFiles)?configs.webServerFilesPort:((role===roleExport)?configs.webServerExportPort:configs.webServerPort)),
        //вебсокеты загружаются только в main (mediasoup - в процессе media)
        webSocket=(role===roleMain)?require('./services/webSocket.js'):null,
        wss=(webSocket)?webSocket.server:null,
        wssGateway=(webSocket)?webSocket.serverGateway:null,
        //в каждой роли - только свои маршруты: /auth в main, /files в files, /export в export
        routers=(role===roleFiles)?
          {files:require('./services/routerFiles.js')}:
          ((role===roleExport)?
            {export:require('./services/routerExport.js')}:
            {auth:require('./services/routerAuth.js')});

  console.log(`Worker ${role} ${process.pid} (slot ${process.env.CLUSTER_WORKER_SLOT}): starting`);

  //необработанный отказ одного асинхронного действия не должен завершать рабочий процесс вместе со всеми соединениями/звонками
  process.on('unhandledRejection',(reason)=>{
    console.error(`Unhandled rejection (${role}):`,reason);
  });

  if (role===roleMain) {
    //вызовы других процессов: уведомления браузерам от media (relayApi), методы l2 от files (api)
    require('./services/apiRelay.js').serve(roleMain,[webSocket.relayApi,webSocket.api]);
  }

  const notFound=(res)=>{
    if (!res.headersSent) {
      res.statusCode=404;
    }
    if (!res.writableEnded) {
      res.end();
    }
  }

  console.log('Initializing web server module');
  const server=http.createServer((req,res)=>{
    req.ip=common.getIP(req);
    //console.log('req.ip',req.ip);
    if (configs.app_env==='dev') {
      //console.log('CORS!');
      if (!!req.headers.origin) {
        res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
        res.setHeader("Access-Control-Allow-Methods", 'POST, OPTIONS');
        res.setHeader("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, key, keyOne, result-key, city");
      }
    }

    const parts=req.url.split('/');
    if (parts.length===3) {
      req.router=parts[1];
      req.controller=parts[2];
      try {
        if (req.method==='OPTIONS') {
          res.writeHead(200);
          res.end();
          return;
        }
        const parIndex=req.controller.indexOf('?');
        if (parIndex>-1) {
          req.controller=req.controller.substring(0,parIndex);
        }
        if (Object.hasOwn(routers,req.router)) {
          routers[req.router](req,res);
        }
        else {
          notFound(res);
        }
      } catch (err) {
        console.error(err);
        notFound(res);
      }
    }
    else {
      notFound(res);
    }
  });
  if (role===roleExport) {
    //тело POST /export/push от l2 идёт всё время выгрузки: стандартный лимит Node на приём запроса (5 мин) оборвал бы
    //долгие выгрузки; зависшие соединения закрывает таймаут бездействия сокета (setTimeout ниже) и ожидание браузера
    server.requestTimeout=0;
  }

  if (role===roleMain) {
    server.on('upgrade',async function upgrade(request, socket, head) {
      //console.log(request);
      const [first]=request.url.substring(1).split('/');
      //шлюз микросервисов l2 - только напрямую из внутренней сети (не через прокси и не по подставленному X-Forwarded-For)
      if ((first==='gateway') && (!common.isGatewayPeer(request))) {
        console.log('Отклонено подключение к /gateway',common.getIP(request));
        socket.destroy();
        return;
      }
      if ((first==='api') || (first==='gateway')) {
        try {
          const targetWss=((first==='gateway') && (wssGateway))?wssGateway:wss;
          targetWss.handleUpgrade(request, socket, head, function done(ws) {
            if (first==='api') {
              const key=performance.now()+randomBytes(8).toString('hex');
              webSocket.keysSockets[key]=ws;
              request.keySocket=key;
            }
            request.first=first;
            targetWss.emit('connection', ws, request, socket);
          });
        } catch (err) {
          console.error(err);
          socket.destroy();
        }
      } else {
        socket.destroy();
      }
    });
  }

  //main и export - единственные процессы на своих портах: принимают соединения сами (exclusive), а не через главный процесс кластера;
  //процессы files делят общий порт, соединения между ними распределяет главный процесс
  server.listen({port:webServerPort,host:configs.webServerIP,exclusive:(role!==roleFiles)})
    .on('listening',()=>{
      console.log(`Web server (${role}) listening on ${configs.webServerIP}:${webServerPort}`);
    })
    .on('error',(err)=>{
      console.error(err);
    })
    .setTimeout(700000);

  let shuttingDown=false;
  async function shutdown(e) {
    if (shuttingDown) {
      return;
    }
    shuttingDown=true;
    function closeServer() {
      return new Promise((resolve, reject) => {
        if (wss) {
          console.log('Terminate sockets');
          for (const client of wss.clients) {
            client.terminate();
          }
        }
        if (wssGateway) {
          for (const client of wssGateway.clients) {
            client.terminate();
          }
        }
        server.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      });
    }
    let err=e;
    console.log(`Worker ${role} ${process.pid}: shutting down`);
    try {
      console.log('Closing web server module');
      await closeServer();
    } catch (e) {
      console.log('Encountered error', e);
      err=err || e;
    }

    console.log('Exiting process');
    process.exit((err)?1:0);
  }
  module.exports.shutdown=shutdown;

  process.on('SIGTERM', () => {
    console.log('Received SIGTERM');
    shutdown();
  });

  process.on('SIGINT', () => {
    console.log('Received SIGINT');
    shutdown();
  });
}
