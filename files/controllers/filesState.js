const fs=require('fs'),
      resolveInStorage=require('../services/common.js').resolveInStorage,
      mime = require("mime");

async function post(req, res, next) {
    //console.log('req.body',req.body);
    if (typeof req.body['path']==='string') {
        try {
          //путь - только внутри хранилища (см. resolveInStorage)
          const pathNormal=resolveInStorage(req.body.path);
          if (pathNormal===null) {
            return res.status(400).end();
          }
          let result;
          try {
            result=fs.statSync(pathNormal)
          } catch (err) {
            //console.log(`Error filesState fs.statSync`,err);
            return res.status(200).json({ result: {exists:false}});
          }
          const fileType=req.body.path.split('.').pop(),
                mimeType=mime.getType(fileType);
          result.mimeType=mimeType;
          result.exists=true;
          return res.status(200).json({ result: result});
        } catch (err) {
          console.log(`Error filesState`,err);
          return res.status(400).end();
        }
    }
    else {
        return res.status(200).json({ message: 'Ошибка: некорректные параметры запроса' });
    }
}

module.exports.post = post;
