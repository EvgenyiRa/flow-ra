const fs=require('fs'),
      path=require('path'),
      resolveInStorage=require('../services/common.js').resolveInStorage;

async function post(req, res, next) {
  //console.log('req.params',req.params);
  //путь - только внутри хранилища (см. resolveInStorage)
  const pathNormal=resolveInStorage(req.headers["path"]);
  if (pathNormal!==null) {
    try {
      const dir = path.dirname(pathNormal);
      fs.mkdirSync(dir, { recursive: true });
      const writeStream = fs.createWriteStream(pathNormal);
      // При получении запроса, мы направляем поток данных в файл
      req.pipe(writeStream);
      req.on('close', () => {
        if (!req.complete) {
          writeStream.destroy();
        }
      });
      req.on('error', (err) => {
        console.log('Error filesSetLong stream',err);
        writeStream.destroy();
        if (!res.headersSent) {
          res.status(400).end();
        }
      });
      writeStream.on('finish', () => {
        if (!res.headersSent) {
          res.status(200).json({ result: 'ok' });
        }
      });
      writeStream.on('error', (err) => {
        console.error('Error on writeStream:', err);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Write stream error' });
        }
      });
      writeStream.on('close', () => {
        if (!writeStream.writableFinished) {
          // Поток не был завершен корректно, файл частичный
          fs.unlink(pathNormal, (err) => {
              if (err) {
                  console.error('Ошибка при удалении частичного файла:', err);
              } else {
                  console.log('Частичный файл удален');
              }
          });
        }
      });
    } catch (err) {
      console.log(`Error filesSetLong`,err);
      return res.status(400).end();
    }
  }
  else {
    return res.status(400).end();
  }
}

module.exports.post = post;
