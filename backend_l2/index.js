#!/usr/bin/node
'use strict';
const configs=require('./configs/configs.js'),
      wss=require('./services/webSocketClient.js'),        
      path = require('path'),
      fs = require('fs'),
      database = require('./services/database.js'),
      email = require('./services/email.js'),
      common2 = require('./services/common2.js')/*,
      cron = require('./services/cron.js')*/;

console.log("Start F-control-server (level 2)");

process.on('unhandledRejection',(reason)=>{
  console.error('Unhandled rejection in backend_l2:',reason);
});

const api = new Map();

const apiPath = 'api';

const cacheFile = (filePath) => {
  if (filePath[0]!=='.') {
    filePath='.'+path.sep+filePath;
  }
  const stateF=fs.statSync(filePath);
  //console.log('filePath',filePath);
  if (!stateF.isDirectory()) {
    const key=calcKey(filePath);
    //console.log('key',key);
    try {
      const libPath = require.resolve(filePath);
      delete require.cache[libPath];
    } catch (e) {
      console.error(e);
      return;
    }
    try {
      const method = require(filePath);
      api.set(key, method);
    } catch (e) {
      console.error(e);
      api.delete(key);
    }
  }
  else {
    if (configs.app_env==='dev') {
      watch(filePath);
    }
    cacheFolder(filePath);
  }
};

const cacheFolder = (pathIn) => {
  const files=fs.readdirSync(pathIn);
  for (var i = 0; i < files.length; i++) {
    cacheFile(path.join(pathIn,files[i]));
  }
};

const calcKey=(pathIn)=>{
  return pathIn.split(apiPath+path.sep)[1]
               .split('.')[0]
               .split(path.sep)
               .join('.');
}

const watch = (pathIn) => {
  fs.watch(pathIn, (event, file) => {
    console.log(event);
    const pathNew=path.join(pathIn,file);
    const delApi=()=>{
      //console.log('file',file);
      //console.log('file.length',file.length);
      if (file.indexOf('.js')>-1) {
        const key=calcKey(pathNew);
        api.delete(key);
      }
      else {
        for (let key of api.keys()) {
          if (key.indexOf(file+'.')===0) {
              api.delete(key);
          }
          else if (key.indexOf('.'+file+'.')>-1) {
              api.delete(key);
          }
        }
      }
    }
    if (event==='rename') {
      if (fs.existsSync(pathNew)) {
          cacheFile(pathNew);
      }
      else {
          delApi();
      }
      console.dir({ api });
    }
    else if (event==='change') {
      if (fs.existsSync(pathNew)) {
          cacheFile(pathNew);
      }
      else {
          delApi();
      }
      console.dir({ api });
    }
    else {
        cacheFile(pathNew);
    }
    for (const key in wss.wsClient) {
      if (wss.wsClient[key].readyState!== wss.wsClient[key].OPEN) continue;
      wss.wsClient[key].send(`apiUpdate,${JSON.stringify({methods:Array.from(api.keys())})}`, { binary: false });
    }
  });
};

(async function() {
  await common2.getIpsByDns(configs,true);
  cacheFolder(apiPath);
  if (configs.app_env==='dev') {
    watch('.'+path.sep+apiPath+path.sep);
  }

  console.log('Initializing functions');
  console.dir({ api });

  try {
    console.log('Initializing database module');
    database.initialize().then(async (res)=>{
        if (res) {
            console.log('Database module initialized successfully');
            await email.init();
            if (configs.database.dbtype==='pg') {
              wss.onGatewayOpen=await require('./forApi/userSessions.js').startSessionSync();
            }
            await wss.init(api);
            if (configs.database.dbtype==='pg') {
              require('./services/pendingUploads.js').run();
            }
        }
        else {
            process.exit(1);
        }
    }).catch((err)=>{
        console.error(err);
        process.exit(1);
    });
  } catch (err) {
    console.error(err);

    process.exit(1); // Non-zero failure code
  }

})();

async function shutdown(e) {
  let err = e;
  console.log('Shutting down');
  try {
    console.log('Closing  database module');
    await database.close();
  } catch (e) {
    console.log('Encountered error', e);
    err = err || e;
  }

  console.log('Exiting process');

  if (err) {
    process.exit(1); // Non-zero failure code
  } else {
    process.exit(0);
  }
}
module.exports.shutdown=shutdown;

process.on('SIGTERM', () => {
  console.log('Received SIGTERM');
  shutdown();
});

process.on('SIGINT', () => {
  console.log('Received SIGINT');
  shutdown();
});
