'use strict';
const http=require('node:http'),
      {pipeline}=require('node:stream/promises'),
      busboy=require('busboy'),
      configs=require('../configs/configs.js');

//pipeline завершается после отправки тела. Сервер подтверждает запись отдельным HTTP-ответом.
const writeFile=async (file,path,signal)=>{
  const out=http.request(configs.filesServer+'/files/setlong',{
    method:'POST',
    headers:{'Content-Type':'application/octet-stream',Path:path},
    signal
  });
  let onAbort;
  const ack=new Promise((resolve,reject)=>{
    onAbort=()=>reject(new Error('Отмена записи файла'));
    signal.addEventListener('abort',onAbort,{once:true});
    out.once('error',reject);
    out.once('response',res=>{
      res.once('error',reject);
      res.once('end',()=>{
        if ((res.statusCode===200) && (res.complete)) {
          resolve();
        }
        else {
          reject(new Error('Ошибка записи файла '+res.statusCode));
        }
      });
      res.resume();
    });
  });
  const head=[];
  let size=0;
  file.on('data',chunk=>{
    if (size<8192) {
      const part=chunk.subarray(0,8192-size);
      head.push(part);
      size+=part.length;
    }
  });
  try {
    await Promise.all([pipeline(file,out,{signal}),ack]);
  } finally {
    signal.removeEventListener('abort',onAbort);
  }
  if ((file.truncated) || (!size)) {
    throw new Error('Файл пуст или превышает лимит');
  }
  return Buffer.concat(head);
};

//Каждая часть имеет свой путь, а вся загрузка — один результат и общую отмену.
module.exports=async (req,{limit,count,prepare,validate})=>{
  const bb=busboy({headers:req.headers,limits:{files:count,fileSize:limit+1},defCharset:'utf8'}),
        abort=new AbortController(),
        tasks=[],
        names=new Set();
  let failed;
  const cancel=(err)=>{
    if (!failed) {
      failed=err;
      //Внутри события limit busboy ещё изменяет текущий поток файла.
      //Прерываем после возврата из его обработчика multipart.
      queueMicrotask(()=>{
        abort.abort();
        req.unpipe(bb);
        bb.destroy(err);
        req.resume();
      });
    }
  };
  const onAbort=()=>cancel(new Error('Загрузка прервана')),
        timer=setTimeout(()=>cancel(new Error('Истекло время загрузки')),180000);
  req.once('aborted',onAbort);
  req.once('error',cancel);
  bb.once('filesLimit',()=>cancel(new Error('Слишком много файлов')));
  bb.on('file',(raw,file)=>{
    file.on('error',cancel);
    const save=async ()=>{
      const name=decodeURIComponent(raw);
      if ((failed) || (names.has(name))) {
        throw new Error('Повтор имени файла');
      }
      names.add(name);
      const item=prepare(name);
      file.once('limit',()=>cancel(new Error('Файл превышает лимит')));
      const data=await writeFile(file,item.path,abort.signal);
      const {fileTypeFromBuffer}=await import('file-type');
      const detected=await fileTypeFromBuffer(data).catch(()=>undefined);
      return validate(item,detected?.mime);
    };
    tasks.push(save().catch(cancel));
  });
  try {
    await new Promise((resolve,reject)=>{
      bb.once('error',reject);
      bb.once('finish',resolve);
      req.pipe(bb);
    }).catch(cancel);
    const files=await Promise.all(tasks);
    if ((failed) || (!files.length)) {
      throw failed || new Error('Нет файлов');
    }
    return files;
  } finally {
    clearTimeout(timer);
    req.off('aborted',onAbort);
    req.off('error',cancel);
  }
};
