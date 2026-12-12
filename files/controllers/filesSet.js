const fs=require('fs'),
      path=require('path'),
      resolveInStorage=require('../services/common.js').resolveInStorage;

async function post(req, res, next) {
    //console.log('req.body',req.body);
    if (((!!req.body.base64) || (typeof req.body.txt!=='undefined')) & (!!req.body.path)) {
        try {
          //пути - только внутри хранилища (см. resolveInStorage)
          const pathNormal=resolveInStorage(req.body.path);
          if ((pathNormal===null) || ((!!req.body.path_remove) && (resolveInStorage(req.body.path_remove)===null))) {
            return res.status(400).end();
          }
          let dirFile=pathNormal.split(path.sep);
          dirFile.pop();
          dirFile=dirFile.join(path.sep);
          fs.mkdirSync(dirFile, { recursive: true });
          let fileBuffer;
          if (!!req.body.base64) {
              fileBuffer = Buffer.from(req.body.base64, 'base64');
          }
          else {
              fileBuffer = req.body.txt;
          }
          fs.writeFileSync(pathNormal, fileBuffer);
          if (!!req.body.path_remove) {
              const pathNormalRemove=resolveInStorage(req.body.path_remove);
              try {  
                fs.unlinkSync(pathNormalRemove);
              } catch (err) {
                console.log(`Error filesSet fs.unlinkSync`,err);
                return res.status(200).json({ result: 'ok',resultDel:'Ошибка: файл не найден' });
              }
          }
          return res.status(200).json({ result: 'ok' });
        } catch (err) {
            console.log(`Error filesSet`,err);
            return res.status(400).end();
        }
    }
    else {
        return res.status(200).json({ message: 'Ошибка: некорректные параметры запроса' });
    }
}

module.exports.post = post;
