const fs=require('fs'),
      resolveInStorage=require('../services/common.js').resolveInStorage;

//Видеосообщения хранятся без расширения. Определяем контейнер по началу файла,
//даже если проигрыватель запросил фрагмент из середины.
async function videoType(path) {
  const file=await fs.promises.open(path,'r');
  try {
    const head=Buffer.alloc(12),
          {bytesRead}=await file.read(head,0,head.length,0);
    if (bytesRead===head.length) {
      if (head.toString('latin1',4,8)==='ftyp') {
        return 'video/mp4';
      }
      if (head.readUInt32BE(0)===0x1a45dfa3) {
        return 'video/webm';
      }
    }
    return null;
  } finally {
    await file.close();
  }
}

async function post(req, res, next) {
  //console.log('req.body',req.body);
  //путь - только внутри хранилища (см. resolveInStorage)
  const pathNormal=resolveInStorage(req.body?.path);
  if (pathNormal!==null) {
    try {
      if (/^\d+\/\d+\/v\/[0-9a-f]{8,64}$/.test(req.body.path)) {
        const mime=await videoType(pathNormal).catch(()=>null);
        if (mime) {
          //Express обрабатывает Range и выставляет длину и границы ответа.
          res.setHeader('Content-Type',mime);
          return res.sendFile(pathNormal,{cacheControl:false},(err)=>{
            if (err) {
              if (res.headersSent) {
                res.destroy();
              }
              else {
                res.status((err.status===416)?416:404).end();
              }
            }
          });
        }
      }
      const contentDisposition='attachment;';
      const stream=fs.createReadStream(pathNormal);
      //заголовки - после открытия файла: нет файла - 404, а не пустой ответ 200, который никогда не завершится
      stream.on('open', () => {
        res.writeHead(200, {
          "Content-Type": 'application/octet-stream',
          "Content-disposition":contentDisposition
        });
        stream.pipe(res);
      });
      stream.on('error', (e) => {
        if (!res.headersSent) {
          res.status(404).end();
        }
        else {
          res.destroy();
        }
      });
      res.on('close', () => {
        stream.destroy();
      });
    } catch (err) {
      console.log(`Error filesGetLong`,err);
      return res.status(400).end();
    }
  }
  else {
    return res.status(400).end();
  }
}

module.exports.post = post;
