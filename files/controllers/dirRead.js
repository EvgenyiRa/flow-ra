const fs=require('fs'),
      path=require('path'),
      resolveInStorage=require('../services/common.js').resolveInStorage,
      mime = require("mime");

async function post(req, res, next) {
    //console.log('req.body',req.body);
    try {
        //каталог - внутри хранилища или само хранилище (см. resolveInStorage)
        const pathDir=resolveInStorage(req.body?.path,true);
        if (pathDir===null) {
          return res.status(400).json({ files:false});
        }
        let files = fs.readdirSync(pathDir),
            filesTrue={};
        //console.log(files);
        for (let i in files) {
          let name = pathDir + path.sep + files[i];
          filesTrue[i]={};
          filesTrue[i].name=files[i];
          filesTrue[i].path=path.normalize(req.body.path+path.sep+files[i]);
          const isDirectory=fs.statSync(name).isDirectory();
          filesTrue[i].isDirectory=isDirectory;
          filesTrue[i].state=fs.statSync(name);
          if (!isDirectory) {
            filesTrue[i].mime=mime.getType(files[i].split('.').pop());
          }
        }
        return res.status(200).json({ files:filesTrue, pathSep: path.sep});
    } catch (err) {
      console.log(`Error dirRead`,err);
      return res.status(400).json({ files:false});
    }
}

module.exports.post = post;
