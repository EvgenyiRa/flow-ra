const fs=require('fs'),
      resolveInStorage=require('../services/common.js').resolveInStorage;

async function post(req, res, next) {
  //console.log('req.body',req.body);
  //путь - только внутри хранилища (см. resolveInStorage)
  const pathNormal=resolveInStorage(req.body?.path);
  if (pathNormal!==null) {
    try {
      const contentDisposition=`attachment;`;
      //const contentDisposition=`attachment; filename="test test.csv"`;
      //console.log('contentDisposition',contentDisposition);
      //const stat = fs.statSync(req.params['filename']);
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
