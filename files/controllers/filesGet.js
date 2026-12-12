const fs=require('fs'),
      path=require('path'),
      resolveInStorage=require('../services/common.js').resolveInStorage,
      mime = require("mime"),
      JSZip = require("jszip");

async function post(req, res, next) {
    //console.log('req.body',req.body);
    if ((!!req.body.type) & (!!req.body.path)) {
        try {
          if (!Array.isArray(req.body.path)) {
            //путь - только внутри хранилища (см. resolveInStorage)
            const pathNormal=resolveInStorage(req.body.path);
            if (pathNormal===null) {
              return res.status(400).end();
            }
            let fileVal;
            //if (fs.existsSync(pathNormal)) {
            try {  
              fileVal=fs.readFileSync(pathNormal);
            } catch (err) {
              //console.log(`Error filesGet fs.readFileSync`,err);
              return res.status(200).json({ message: 'Ошибка получения файла' });
            }
            const fileType=req.body.path.split('.').pop();
            let mimeType=mime.getType(fileType) || 'application/octet-stream';            
            const fileBuffer = Buffer.from(fileVal, 'binary');
            if (req.body.type==='base64') {
              fileVal = fileBuffer.toString('base64');
              return res.status(200).json({ result: fileVal,mimeType:mimeType});
            }
            else if (req.body.type==='base64safe') {
              fileVal = fileBuffer.toString('base64')
                .replace(/\+/g, '-') // Convert '+' to '-'
                .replace(/\//g, '_') // Convert '/' to '_'
                .replace(/=+$/, ''); // Remove ending '=';
              return res.status(200).json({ result: fileVal,mimeType:mimeType});
            }
            else if (req.body.type==='text') {
              fileVal = fileBuffer.toString('utf8');
              return res.status(200).json({ result: fileVal,mimeType:mimeType});
            }
            else if (req.body.type==='binary') {
              if (mimeType.indexOf('text')>-1) {
                mimeType+='; charset=utf8';
              }
              return res.writeHead(200,
                {'Content-Type': mimeType,
                  'Content-Length': fileBuffer.length
                }).end(fileBuffer);
            }
          }
          else {
            const zip = new JSZip();
            req.body.path.forEach((item) => {
                const pathZipMass=item.split(path.sep),
                      pathZip=pathZipMass[pathZipMass.length-1];
                let fileVal;
                try {  
                  const pathItem=resolveInStorage(item);
                  if (pathItem===null) {
                    throw new Error('путь вне хранилища');
                  }
                  fileVal=fs.readFileSync(pathItem);
                  zip.file(pathZip, fileVal);
                } catch (err) {
                  console.log(`Error filesGet fs.readFileSync for zip`,err);
                }                                       
            });
            const data = await zip.generateAsync({ type:'base64', compression: 'DEFLATE' });
            return res.status(200).json({ result:data });
          }
        } catch (err) {
          console.log(`Error filesGet`,err);
          return res.status(400).end();
        }
    }
    else {
        return res.status(200).json({ message: 'Ошибка: некорректные параметры запроса' });
    }
}

module.exports.post = post;
