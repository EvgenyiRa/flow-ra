const fs=require('fs'),
      resolveInStorage=require('../services/common.js').resolveInStorage;

async function post(req, res, next) {
    //console.log('req.body',req.body);
    if ((!!req.body.pathOld) & (!!req.body.pathNew)) {
        try {
          //пути - только внутри хранилища (см. resolveInStorage)
          const pathNormalOld=resolveInStorage(req.body.pathOld);
          const pathNormalNew=resolveInStorage(req.body.pathNew);
          if ((pathNormalOld===null) || (pathNormalNew===null)) {
            return res.status(400).end();
          }
          try {
            fs.renameSync(pathNormalOld, pathNormalNew);
          } catch (err) {
            console.log(`Error filesRename fs.renameSync`,err);
            return res.status(200).json({ message: 'Ошибка: файл не найден' });
          }
          return res.status(200).json({ result: 'ok' });
        } catch (err) {
          console.log(`Error filesRename`,err);
          return res.status(400).end();
        }
    }
    else {
        return res.status(200).json({ message: 'Ошибка: некорректные параметры запроса' });
    }
}

module.exports.post = post;
