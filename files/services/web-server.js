const webServerConfig = require('../config/web-server.js');
const path = require('path');
const fs = require('fs');

//подмена файла exceljs (исправление ошибок) выполняется один раз в главном процессе до запуска воркеров
//(services/patchModules.js, вызов в index.js): при одновременной записи из нескольких воркеров
//другой воркер мог загрузить наполовину записанный модуль

let https;
if (webServerConfig.https) {
    https = require('https');
}
else {
    https = require('http');
}
const express = require('express');
const routerFiles = require('./routerFiles.js'),
      routerDOCX = require('./routerDOCX.js'),
      routerDir = require('./routerDir.js'),
      routerXLSX = require('./routerXLSX.js');

const bodyParser = require('body-parser');

let httpsServer;

function initialize() {
  return new Promise((resolve, reject) => {
    const app = express();

    if (webServerConfig.https) {
      const serverKey=path.resolve('cert', 'server.key');
      const serverCert=path.resolve('cert', 'server.cert');
      const pathCert='/cert/server.key';
      httpsServer =https.createServer({
        key: fs.readFileSync(path.normalize(serverKey)),
        cert: fs.readFileSync(path.normalize(serverCert))
      }, app);
    }
    else {
        httpsServer = https.createServer(app);
    }

    app.use(bodyParser.json({limit: '100mb', extended: true}));
    app.use(bodyParser.urlencoded({limit: "100mb", extended: true, parameterLimit:100000}));
    app.use('/files', routerFiles);
    app.use('/docx', routerDOCX);
    app.use('/xlsx', routerXLSX);
    app.use('/dir', routerDir);

    httpsServer.listen(webServerConfig.port,webServerConfig.host)
      .on('listening', () => {
        console.log(`Web server listening on ${webServerConfig.host}:${webServerConfig.port}`);

        resolve();
      })
      .on('error', err => {
        reject(err);
      })
      .setTimeout(180000);
  });
}

module.exports.initialize = initialize;

function close() {
  return new Promise((resolve, reject) => {
    httpsServer.close((err) => {
      if (err) {
        reject(err);
        return;
      }

      resolve();
    });
  });
}

module.exports.close = close;
