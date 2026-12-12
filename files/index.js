const cluster=require('cluster');

//количество воркеров (процессов веб-сервера): CLUSTER_COUNT, по умолчанию 2
const numWorkers=Math.max(1,parseInt(process.env.CLUSTER_COUNT,10) || 2);
//сколько ждать завершения воркеров при остановке, прежде чем завершить их принудительно, мс
const shutdownTimeout=+process.env.CLUSTER_SHUTDOWN_TIMEOUT || 5000;

if (cluster.isPrimary) {
  //подмена файлов в node_modules - один раз и до запуска воркеров (они загружают exceljs при старте)
  try {
    require('./services/patchModules.js').applyPatches();
  } catch (err) {
    console.error('Patching node_modules failed',err);
  }

  console.log(`Master ${process.pid} is running, workers: ${numWorkers}`);

  //у каждого воркера свой слот 0..numWorkers-1: при перезапуске воркер получает тот же слот,
  //а при отладке (--inspect у главного процесса) - тот же порт отладчика: порт главного + 1 + слот
  //(run_docker_dev.sh публикует debugPortCount портов подряд - нужно не меньше numWorkers+1)
  let forkSlot=0;
  cluster.setupPrimary({
    inspectPort:()=>process.debugPort+1+forkSlot
  });

  let shuttingDown=false;
  const restartTimers=new Set();

  //упавший сразу после старта воркер перезапускаем с растущей задержкой, чтобы не было бесконечного цикла перезапусков
  const restartDelayMin=1000,
        restartDelayMax=30000,
        //прожил дольше - считаем, что он работал нормально, задержка сбрасывается
        stableLifetime=30000;
  const slots=[];//slot: {delay}

  const forkWorker=(slot)=>{
    forkSlot=slot;
    const worker=cluster.fork({CLUSTER_WORKER_SLOT:String(slot)});
    worker.slot=slot;
    worker.startTime=Date.now();
    return worker;
  }

  for (let i=0; i<numWorkers; i++) {
    slots[i]={delay:0};
    forkWorker(i);
  }

  //автоудаление старых файлов пользователей - только здесь (один обход хранилища на все воркеры)
  const cleanupUserFiles=require('./services/cleanupUserFiles.js');
  cleanupUserFiles.start();

  cluster.on('exit',(worker,code,signal)=>{
    console.log(`Worker ${worker.process.pid} died (code ${code}${(signal)?`, signal ${signal}`:''})`);
    //при остановке и после штатного отключения (disconnect) не перезапускаем
    if ((shuttingDown) || (worker.exitedAfterDisconnect)) {
      return;
    }
    const slotState=slots[worker.slot] || {delay:0};
    if ((Date.now()-worker.startTime)>=stableLifetime) {
      slotState.delay=0;
    }
    const delay=slotState.delay;
    slotState.delay=Math.min(restartDelayMax,(delay>0)?delay*2:restartDelayMin);
    console.log(`Forking a new worker${(delay>0)?` in ${delay} ms`:''}...`);
    const timer=setTimeout(()=>{
      restartTimers.delete(timer);
      if (!shuttingDown) {
        forkWorker(worker.slot);
      }
    },delay);
    restartTimers.add(timer);
  });

  //остановка главного процесса: воркеры отключаются штатно (новые соединения не принимаются, текущие
  //дорабатывают), не успевшие за shutdownTimeout завершаются принудительно
  const shutdownMaster=async (signal)=>{
    if (shuttingDown) {
      return;
    }
    shuttingDown=true;
    console.log(`Master received ${signal}, terminating workers...`);
    cleanupUserFiles.stop();
    for (const timer of restartTimers) {
      clearTimeout(timer);
    }
    restartTimers.clear();
    //список - до отключения: worker.disconnect() сразу убирает воркер из cluster.workers,
    //и по cluster.workers таймер ниже не нашёл бы, кого завершать (воркер остался бы сиротой)
    const workers=Object.values(cluster.workers || {}).filter(Boolean);
    //таймер принудительного завершения - сразу: один зависший воркер не должен задерживать остановку бесконечно
    const forceTimer=setTimeout(()=>{
      for (const worker of workers) {
        if (!worker.isDead()) {
          console.log(`Killing worker ${worker.process.pid}`);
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
      //при Ctrl+C сигнал получают и воркеры - такой воркер уже мог отключиться сам
      if (worker.isConnected()) {
        worker.disconnect();
      }
    })));
    clearTimeout(forceTimer);
    console.log('All workers stopped, master exiting');
    process.exit(0);
  }

  process.on('SIGTERM',()=>shutdownMaster('SIGTERM'));
  process.on('SIGINT',()=>shutdownMaster('SIGINT'));
}
else {
  const webServer=require('./services/web-server.js');

  async function startup() {
    console.log(`Worker ${process.pid} (slot ${process.env.CLUSTER_WORKER_SLOT}): starting application`);

    try {
      console.log('Initializing web server module');

      await webServer.initialize();
    } catch (err) {
      console.error(err);

      process.exit(1); // Non-zero failure code
    }
  }

  startup();

  let shuttingDown=false;

  async function shutdown(e) {
    if (shuttingDown) {
      return;
    }
    shuttingDown=true;
    let err=e;

    console.log(`Worker ${process.pid}: shutting down`);

    try {
      console.log('Closing web server module');

      await webServer.close();
    } catch (e) {
      console.log('Encountered error', e);

      err=err || e;
    }

    console.log('Exiting process');

    if (err) {
      process.exit(1); // Non-zero failure code
    } else {
      process.exit(0);
    }
  }

  process.on('SIGTERM',()=>{
    console.log('Received SIGTERM');
    shutdown();
  });

  process.on('SIGINT',()=>{
    console.log('Received SIGINT');
    shutdown();
  });

  process.on('uncaughtException',(err)=>{
    console.log('Uncaught exception');
    console.error(err);
    //не надо так делать
    //shutdown(err);
  });

  process.on('unhandledRejection',(reason)=>{
    console.error('Unhandled rejection in files worker:',reason);
  });
}
