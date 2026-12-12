const fs=require('fs'),
      path=require('path'),
      resolveInStorage=require('../services/common.js').resolveInStorage;

async function post(req, res, next) {
    //console.log('req.body',req.body);
    try {
        //каталог - только внутри хранилища (см. resolveInStorage)
        const pathDir=resolveInStorage(req.body?.path);
        if (pathDir===null) {
          return res.status(400).end();
        }
        fs.mkdirSync(pathDir, { recursive: true });
        return res.status(200).json({ result:'ok', pathSep: path.sep});
    } catch (err) {
      console.log(`Error dirAdd`,err);
      return res.status(400).end();
    }
}

module.exports.post = post;
