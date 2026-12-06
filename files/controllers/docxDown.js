const fs=require('fs'),
      path=require('path'),
      JSZip = require("jszip"),
      getFiles=require('../services/common.js').getFiles,
      resolveInStorage=require('../services/common.js').resolveInStorage;

async function post(req, res, next) {
    //console.log('req.body',req.body);
    try {
        //каталог шаблона - только внутри хранилища (см. resolveInStorage)
        const pathDocx=resolveInStorage(req.body?.path);
        if (pathDocx===null) {
          return res.status(200).json({ base64:'error' });
        }
        const files=getFiles(pathDocx),
              zip = new JSZip();
        files.forEach((item) => {
            const pathZip=item.split(pathDocx+path.sep);
            let fileVal=fs.readFileSync(item);
            zip.file(pathZip[1], fileVal);
        });
        const data = await zip.generateAsync({ type:'base64', compression: 'DEFLATE' });
        return res.status(200).json({ base64:data });
    } catch (err) {
      console.error(err);
      return res.status(200).json({ base64:'error' });
    }
}

module.exports.post = post;
