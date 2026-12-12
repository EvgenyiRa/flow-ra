const fs=require('fs'),
      path=require('path'),
      JSZip = require("jszip"),
      getFiles=require('../services/common.js').getFiles,
      resolveInStorage=require('../services/common.js').resolveInStorage;

async function post(req, res, next) {
      //console.log('req.body',req.body);
  try {
    //каталог - только внутри хранилища (см. resolveInStorage)
    const pathDir=resolveInStorage(req.body?.path);
    if (pathDir===null) {
      return res.status(400).end();
    }
    const files=getFiles(pathDir),
          zip = new JSZip(),
          rows= req.body.rows;
    files.forEach((item) => {
        const pathZip=item.split(pathDir+path.sep);
        let fileVal=fs.readFileSync(item);
        zip.file(pathZip[1], fileVal);
    });
    const data = await zip.generateAsync({ type:'base64', compression: 'DEFLATE' });
    return res.status(200).json({ result:data });

  } catch (err) {
    console.log(`Error dirDown`,err);
    return res.status(400).end();
  }

}

module.exports.post = post;
