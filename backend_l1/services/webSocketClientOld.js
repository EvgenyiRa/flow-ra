// Создаётся экземпляр клиента
'use strict';
const configs=require('../configs/configs.js'),
      W3CWebSocket = require('websocket').w3cwebsocket,
      { performance } = require('perf_hooks');

const api={},
      apiStr={},
      apiStrServer={},
      apiStrClient={};
let wsClient;
const init=()=> {
  return new Promise((resolve) => {
  const wsStat={
    connect:false
  };
  const resolveObj={};

  console.log("Connect  to "+configs.webServerHost+" by WebSocket");
  wsClient = new W3CWebSocket(configs.webServerHost+'/api', 'echo-protocol');

  wsClient.onopen = function() {
      console.log(`Connected for ${configs.webServerHost} success`);
      wsStat.connect=true;
  };

  const loadApi=(methods)=>{
    for (let key in api) {
      delete api[key];
    }
    for (let key in apiStr) {
      delete apiStr[key];
    }
    for (let key in apiStrServer) {
      delete apiStrServer[key];
    }
    for (let key in apiStrClient) {
      delete apiStrClient[key];
    }
    for (const method of methods) {
      const path=method.split('.');
      let i=0;
      const setApiTree=(apiIn,i)=>{
          if (i===(path.length-1)) {
              apiIn[path[i]] = (...args) => new Promise((resolve2) => {
                const getMethod=()=>{
                  const id=performance.now();
                  resolveObj[id]=resolve2;
                  wsSend(JSON.stringify({
                    type:"method",
                    method:method,
                    args:args,
                    id:id
                  }));
                }
                if (wsStat.connect) {
                  if (wsClient.readyState!== wsClient.OPEN){
                      setTimeout(function (){
                          if(wsClient.readyState!== wsClient.OPEN){
                              wsStat.connect=false;
                              wsClient.close();
                              init().then((resWsCon) => {
                                if (resWsCon) {
                                    getMethod();
                                }
                                else {
                                    resolve2(false);
                                }
                              })
                          }
                          else {
                              getMethod();
                          }
                      },3000);
                  } else {
                      getMethod();
                  }
                }
                else if (!wsStat.connect) {
                    init().then((resWsCon) => {
                      if (resWsCon) {
                          getMethod();
                      }
                      else {
                          resolve2(false);
                      }
                    })
                }
                else {
                    resolve2(false);
                }
              });
              apiStr[method]=apiIn[path[i]];
              if (method.substring(0,7)==='client.') {
                apiStrClient[method]=apiStr[method];
              }
              else {
                apiStrServer[method]=apiStr[method];
              }
          }
          else {
              if (!!!apiIn[path[i]]) {
                apiIn[path[i]]={};
              }
              setApiTree(apiIn[path[i]],++i)
          }
      }
      setApiTree(api,i);
    };
  }

  wsClient.onmessage = (event) => {
    try {
      let eventData=event.data,
          tekIndexZ=eventData.indexOf(',');
      const type=eventData.substring(0,tekIndexZ);
      eventData=eventData.substring(tekIndexZ+1);
      if (type==='authRes') {
          //console.log('eventData',eventData);
          loadApi(JSON.parse(eventData).methods);
          resolve(true);
      }
      else if (type==='apiUpdate') {
          loadApi(JSON.parse(eventData).methods);
      }
      else if (type==='method') {
          tekIndexZ=eventData.indexOf(',');
          const id=eventData.substring(0,tekIndexZ);
          eventData=eventData.substring(tekIndexZ+1);
          if (!!resolveObj[id]) {
            resolveObj[id](eventData);
            delete resolveObj[id];
          }
      }
      else if (type==='methodClient') {
          tekIndexZ=eventData.indexOf(',');
          const keysocket=eventData.substring(0,tekIndexZ);
          eventData=eventData.substring(tekIndexZ+1);
          tekIndexZ=eventData.indexOf(',');
          const method=eventData.substring(0,tekIndexZ);
          eventData=eventData.substring(tekIndexZ+1);
          tekIndexZ=eventData.indexOf(',');
          const id=eventData.substring(0,tekIndexZ);
          eventData=eventData.substring(tekIndexZ+1);
          if (!!keysSockets) {
            if (keysSockets.hasOwnProperty(keysocket)) {
              keysSockets[keysocket].send(`methodClient,${id},${method},${eventData}`);
            }
          }
      }
    } catch (err) {
      console.log('try wsServer err msg: ', err);
    }
  }

  wsClient.onclose = function(event) {
      if (event.wasClean) {
          console.log('Соединение закрыто чисто');
      } else {
          console.log('Обрыв соединения'); // например, "убит" процесс сервера
      }
      console.log('Код: ' + event.code + ' причина: ' + event.reason);
      wsStat.connect=false;
      resolve(false);
  };

  wsClient.onerror = function(error) {
      console.log("Ошибка " + error.message);
      wsStat.connect=false;
      resolve(false);
  };

  const wsSend = (data)=> {
    // readyState - true, если есть подключение
    wsClient.send(data);
  }
});
}

const wsClose=()=>{
    wsClient.close();
}

let keysSockets;
const setKeysSockets=(keysSocketsIn)=>{
  keysSockets=keysSocketsIn;
}

const getWsClient=()=>{
  return wsClient;
}

module.exports={
  init,
  wsClose,
  api,
  apiStr,
  apiStrServer,
  apiStrClient,
  setKeysSockets,
  getWsClient
};
