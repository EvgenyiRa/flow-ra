'use strict';
//Пул потоков (worker_threads) выгрузки переписки в CSV: services/exportMsgsWorker.js.
//Потоки создаются при первой выгрузке (не при старте l2), один поток - одна выгрузка; размер пула - env EXPORT_WORKERS
//(по умолчанию 2): это и ограничение одновременных выгрузок - лишняя сразу получает отказ, а не ждёт в очереди.
//Упавший поток удаляется (его задание завершается ошибкой), новый создаётся при следующей выгрузке
const {Worker}=require('worker_threads'),
      path=require('path');

const envWorkers=+process.env.EXPORT_WORKERS,
      poolSize=Math.min(8,((Number.isInteger(envWorkers)) && (envWorkers>0))?envWorkers:2),
      //ожидание готовности выгрузки (соединение с БД + ответ l1 "ready")
      readyWaitMs=30000;

//{worker, jobId|null}
const workers=[];
//jobId -> {resolve (до готовности), timer, onDone}
const jobs=new Map();
let jobSeq=0;

//ответ start() - один раз: готовность или ошибка
const settle=(jobId,res)=>{
  const job=jobs.get(jobId);
  if ((!!job) && (!!job.resolve)) {
    clearTimeout(job.timer);
    const resolve=job.resolve;
    job.resolve=null;
    resolve(res);
  }
}

const endJob=(entry,doneMsg)=>{
  const jobId=entry.jobId;
  if (jobId===null) {
    return;
  }
  entry.jobId=null;
  settle(jobId,{err:doneMsg.err || 'srv.exportAborted'});
  const job=jobs.get(jobId);
  jobs.delete(jobId);
  if (typeof job?.onDone==='function') {
    try {
      job.onDone(doneMsg);
    } catch (err) {
      console.error('Выгрузка переписки: onDone',err);
    }
  }
}

const dropWorker=(entry,errTxt)=>{
  const i=workers.indexOf(entry);
  if (i>-1) {
    workers.splice(i,1);
  }
  endJob(entry,{ok:false,err:errTxt,rows:0,bytes:0});
}

const createWorker=()=>{
  const entry={worker:new Worker(path.join(__dirname,'exportMsgsWorker.js')),jobId:null};
  entry.worker.on('message',(msg)=>{
    if ((msg?.jobId===undefined) || (msg.jobId!==entry.jobId)) {
      return;
    }
    if (msg.type==='ready') {
      settle(msg.jobId,{ok:true});
    }
    else if (msg.type==='error') {
      settle(msg.jobId,{err:msg.err});
    }
    else if (msg.type==='done') {
      endJob(entry,msg);
    }
  });
  entry.worker.on('error',(err)=>{
    console.error('Выгрузка переписки: ошибка потока',err);
    dropWorker(entry,'srv.exportWorkerError');
  });
  entry.worker.on('exit',(code)=>{
    dropWorker(entry,`srv.exportWorkerExit|${JSON.stringify({code})}`);
  });
  workers.push(entry);
  return entry;
}

//запуск выгрузки: job {scope,id?,dateFrom?,dateTo?,gzip,fileKey,l1Url}; onDone({ok,err,rows,bytes}) - по окончании.
//Результат - после готовности (l1 принял поток и ждёт браузер): {ok:true} | {err} | {err:'busy'} (все потоки заняты)
module.exports.start=(job,onDone)=>new Promise((resolve)=>{
  let entry=workers.find(el=>el.jobId===null);
  if (!entry) {
    if (workers.length>=poolSize) {
      resolve({err:'busy'});
      return;
    }
    entry=createWorker();
  }
  const jobId=++jobSeq;
  entry.jobId=jobId;
  const timer=setTimeout(()=>{
    settle(jobId,{err:'srv.exportTimeout'});
    entry.worker.postMessage({type:'abort',jobId});
  },readyWaitMs);
  jobs.set(jobId,{resolve,timer,onDone});
  entry.worker.postMessage({...job,type:'job',jobId});
});
