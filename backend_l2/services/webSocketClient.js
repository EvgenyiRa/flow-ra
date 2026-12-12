// Создаётся экземпляр клиента
'use strict';
const configs=require('../configs/configs.js'),
      W3CWebSocket = require('websocket').w3cwebsocket,
      { performance } = require('perf_hooks'),
      clientConfig={
        maxReceivedFrameSize: 0x5000000,
        maxReceivedMessageSize: 0x1000000,
        //проверка живого соединения с l1 (/gateway): при перезапуске/обрыве l1 без TCP FIN сокет закрывается и срабатывает автопереподключение
        keepalive: true,
        keepaliveInterval: 10000,
        dropConnectionOnKeepaliveTimeout: true,
        keepaliveGracePeriod: 5000,
      },
      common = require('./common.js'),
      common2 = require('./common2.js'),
      randomBytes=require('crypto').randomBytes,
      { encode, decode }=require('msgpackr'),
      { AsyncLocalStorage }=require('async_hooks'),
      lengthKeyOne=16;

//контекст вызова метода api: через какое соединение (какой l1) пришёл вызов - {conString:'ws://ip:port'}.
//Нужен методам, которые сами обращаются к этому l1 по http (выгрузка переписки: поток файла должен идти в тот же l1)
const callContext=new AsyncLocalStorage();
const getCallContext=()=>callContext.getStore();

function packMessage(header, data) {
  // 1. Сериализуем заголовок
  var headerBuffer = Buffer.from(header);
  var binaryData=encode(data);
  // 2. Создаем общий буфер
  var totalLength = 4 + headerBuffer.length + binaryData.length;
  var buffer = Buffer.alloc(totalLength);
  // 3. Записываем длину заголовка (4 байта)
  buffer.writeUInt32BE(headerBuffer.length, 0);
  // 4. Копируем данные
  headerBuffer.copy(buffer, 4);
  binaryData.copy(buffer, 4 + headerBuffer.length);
  return buffer;
}

function unpackMessage(buffer) {
  // 1. Читаем длину заголовка
  var headerLength = buffer.readUInt32BE(0);  
  // 2. Извлекаем заголовок
  var header = buffer.toString('utf8', 4, 4 + headerLength);  
  // 3. Извлекаем бинарные данные
  var data = decode(buffer.subarray(4 + headerLength));
  return {header,data};
}

const api={},
      apiStr={},
      wsStat={},
      resolveObj={};
let wsClient={},
    apiExport,
    tekQueueLength=0,
    keyNumWs=[],
    tekIndexKeyForRunImport=0;

const init=async (apiExportIn,keyFowGWIn)=> {
    apiExport=apiExportIn;
    const oneConnectToGW=(oneConStringIn)=>{
      return new Promise((resolve) => {
        //генерируем ключ идентификации для сервера GATEWAY
        const keyFowGW=keyFowGWIn || randomBytes(64).toString('hex');
        wsStat[keyFowGW]={
          connect:false,
          autoConnectBeg:false,
          run:false,
          tekCount:0,
          conString:oneConStringIn
        };
        if (!keyNumWs.includes(keyFowGW)) {
          keyNumWs.push(keyFowGW);
        }

        if (!wsStat[keyFowGW].autoConnectBeg) {
          wsStat[keyFowGW].autoConnectBeg=true;

          console.log(`Connect for ${configs.microName} to ${oneConStringIn} by WebSocket`);
          wsClient[keyFowGW] = new W3CWebSocket(oneConStringIn+'/gateway', 'echo-protocol', null, null, null, clientConfig);

          wsClient[keyFowGW].onopen = function() {
              console.log(`Connected for ${configs.microName} to ${oneConStringIn} success`);
              wsStat[keyFowGW].connect=true;
              if (wsStat[keyFowGW].autoConnectBeg) {
                wsStat[keyFowGW].autoConnectBeg=false;
              }
              wsSend(`authClientMicro,${keyFowGW},${configs.microName},${JSON.stringify([...apiExport.keys()])}`);
              wsStat[keyFowGW].run=true;
              module.exports.onGatewayOpen?.();
          };

          const loadApi=(methods)=>{
            for (let key in api) {
              delete api[key];
            }
            for (let key in apiStr) {
              delete apiStr[key];
            }
            for (const method of methods) {
              const path=method.split('.');
              let i=0;
              const setApiTree=(apiIn,i)=>{
                  if (i===(path.length-1)) {
                      apiIn[path[i]] = (...args) => new Promise((resolve2) => {
                        const getMethod=()=>{
                          const id=performance.now()+randomBytes(8).toString('hex');
                          resolveObj[id]=resolve2;
                          //нагружаем коннекты по очереди для создания более равномерной нагрузки
                          //на следующем этапе доработок будем анализировать какой коннект сильней нагружен
                          if (keyNumWs.length>1) {
                            ++tekIndexKeyForRunImport;
                            if (tekIndexKeyForRunImport>=keyNumWs.length) {
                                tekIndexKeyForRunImport=0;
                            }
                          }
                          wsClient[keyNumWs[tekIndexKeyForRunImport]].send(`methodImport,${method},${id},${JSON.stringify(args)}`);
                        }
                        if (wsStat[keyFowGW].connect) {
                          if (wsClient[keyFowGW].readyState!== wsClient[keyFowGW].OPEN){
                              setTimeout(function (){
                                  if(wsClient[keyFowGW].readyState!== wsClient[keyFowGW].OPEN){
                                      if (wsStat[keyFowGW].connect) {
                                        getMethod();
                                      }
                                      else {
                                          resolve2(false);
                                      }
                                  }
                                  else {
                                      getMethod();
                                  }
                              },13000);
                          } else {
                              getMethod();
                          }
                        }
                        else if (!wsStat[keyFowGW].connect) {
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

          wsClient[keyFowGW].onmessage = async (event) => {
            try {
              var eventData,resDecode;
              if (event.data instanceof ArrayBuffer) {
                resDecode=unpackMessage(event.data);
                eventData=resDecode.header;
              }  
              else {
                eventData=event.data;
              }
              var tekIndexZ=eventData.indexOf(',');
              const type=eventData.substring(0,tekIndexZ);
              eventData=eventData.substring(tekIndexZ+1);
              if (type==='apiUpdate') {
                loadApi(JSON.parse(eventData));
                console.log(`Import API for ${configs.microName}`/*,eventData*/);
                resolve(true);
              }
              /*else if (type==='authClientMicroRes') {
                  resolve(true);
              }*/
              else if (type==='method') {
                  ++tekQueueLength;
                  const nameGW='methodRes';
                  let method,id;
                  try {
                    tekIndexZ=eventData.indexOf(',');
                    method=eventData.substring(0,tekIndexZ);
                    eventData=eventData.substring(tekIndexZ+1);
                    tekIndexZ=eventData.indexOf(',');
                    id=eventData.substring(0,tekIndexZ);
                    eventData=eventData.substring(tekIndexZ+1);
                    const args=JSON.parse(eventData);
                    const fn = apiExport.get(method);
                    //для вызовов из браузера l1 дописывает ключ сессии последним аргументом: лишние аргументы сдвинули бы его,
                    //и на месте authKey оказалось бы значение от браузера (например, чужой ключ сессии).
                    //Число объявленных параметров (без ...others) - верхняя граница числа аргументов любого вызова
                    if ((typeof fn!=='function') || (!Array.isArray(args)) || (args.length>fn.length)) {
                      throw new Error(`недопустимый вызов: аргументов ${(Array.isArray(args))?args.length:'-'}, параметров ${(typeof fn==='function')?fn.length:'-'}`);
                    }
                    callContext.run({conString:wsStat[keyFowGW]?.conString},()=>fn(...args)).then((result)=>{
                      --tekQueueLength;
                      if (result===undefined) {
                        var pMsg=packMessage(`${nameGW},${id}`,{data:'No result'});
                        wsSend(pMsg,true);
                      }
                      else {
                        var pMsg=packMessage(`${nameGW},${id}`,{data:result});
                        wsSend(pMsg,true);
                      }
                    }).catch((err)=>{
                      //необработанный reject завершил бы процесс l2 (отказ в обслуживании одним запросом)
                      --tekQueueLength;
                      console.error('Ошибка выполнения метода '+method,err);
                      wsSend(packMessage(`${nameGW},${id}`,{error:'srv.methodError'}),true);
                    });
                  } catch (err) {
                    --tekQueueLength;
                    console.error('Ошибка вызова метода '+((typeof method!=='undefined')?method:event.data),err);
                    if (typeof id!=='undefined') {
                      //подробности (текст ошибки, стек) - только в журнал, вызывающему - без них
                      var pMsg=packMessage(`${nameGW},${id}`,{error:'srv.methodCallError'});
                      wsSend(pMsg,true);
                    }
                  }
              }
              else if (type==='getQueueLength') {
                const nameGW='getQueueLengthRes';
                try {
                  const id=eventData;
                  wsSend(`${nameGW},${id},${tekQueueLength}`);
                } catch (err) {
                  console.error('Err getQueueLength',err);
                  if (typeof id!=='undefined') {
                    wsSend(`${nameGW},${id},error`);
                  }
                }
              }
              else if (type==='methodImportRes') {
                const id=eventData;
                if (resolveObj.hasOwnProperty(id)) {
                  resolveObj[id](resDecode.data);
                  delete resolveObj[id];
                }
              }
              else if (type==='methodClientRes') {
                tekIndexZ=eventData.indexOf(',');
                const id=eventData.substring(0,tekIndexZ);
                eventData=eventData.substring(tekIndexZ+1);
                if (!!resolveObj2[id]) {
                  resolveObj2[id](JSON.parse(eventData));
                  delete resolveObj2[id];
                }
              }
            } catch (err) {
              console.log('try wsServer err msg: ', err);
            }
          }

          wsClient[keyFowGW].onclose = function(event) {
              if (event.wasClean) {
                  console.log('Соединение закрыто чисто');
              } else {
                  console.log('Обрыв соединения'); // например, "убит" процесс сервера
              }
              console.log('Код: ' + event.code + ' причина: ' + event.reason);
              wsStat[keyFowGW].connect=false;
              if (wsStat[keyFowGW].autoConnectBeg) {
                wsStat[keyFowGW].autoConnectBeg=false;
              }
              wsStat[keyFowGW].run=true;
              delete wsClient[keyFowGW];
              resolve(false);
          };

          wsClient[keyFowGW].onerror = function(error) {
              console.log("Ошибка " + error.message);
              wsStat[keyFowGW].connect=false;
              if (wsStat[keyFowGW].autoConnectBeg) {
                wsStat[keyFowGW].autoConnectBeg=false;
              }
              wsStat[keyFowGW].run=true;
              delete wsClient[keyFowGW];
              resolve(false);
          };

          const wsSend = (data,isBin)=> {
            // readyState - true, если есть подключение
            //ответ на долгий метод может прийти после разрыва соединения (wsClient[keyFowGW] уже удалён):
            //исключение в обработчике промиса завершило бы процесс
            try {
              wsClient[keyFowGW].send(data, { binary: (isBin===true) });
            } catch (err) {
              console.log('wsSend: соединение с l1 закрыто, ответ не отправлен',err?.message);
            }
          }
        }
        else {
          console.log('Error initialize place');
          resolve(false);
          wsStat[keyFowGW].run=true;
        }
      });
    }
    let prOk=true;
    if (!!!keyFowGWIn) {
      for (let oneConString of configs.webServerHost) {
        const res=await oneConnectToGW(oneConString);
        if (!res) {
            prOk=false;
        }
      }
    }
    else {
      prOk=await oneConnectToGW(wsStat[keyFowGWIn].conString);
    }
    return prOk;
}

const wsClose=()=>{
    for (var key in wsClient) {
        wsClient[key].close();
    };
    wsClient={};
}

const timeout=5000,
      maxCount=100;
let myIntAutoConnect= setInterval(async ()=>{
  //если режим nslookup, то если получаем массив с IP которые отличаются от текущих,
  //то вырубаем процесс, чтобы произошел автоматический перезапуск на уровне контейнера/демона
  if (+configs.nslookupMode===1) {
    if (Array.isArray(configs.webServerIp)) {
      const ipsBefore=[...configs.webServerIp];
      if (await common2.getIpsByDns(configs)) {
        if (common.getDiffArray(ipsBefore,configs.webServerIp)) {
          console.log(`Reload for DNS change`);
          console.log(`IPS before`,ipsBefore);
          console.log(`IPS after`,configs.webServerIp);
          process.exit(1);
        }
      }
    }
  }
  for (var keyFowGW in wsStat) {
    if (wsStat[keyFowGW].run) {
      if ((!wsStat[keyFowGW].connect) & (!wsStat[keyFowGW].autoConnectBeg)) {
        init(apiExport,keyFowGW).then((res)=>{
            if (res) {
                wsStat[keyFowGW].tekCount=0;
            }
            else {
                ++wsStat[keyFowGW].tekCount;
            }
            if (wsStat[keyFowGW].tekCount>maxCount) {
              console.log(`Limit autoconnect for ${keyFowGW} off`);
              process.exit(1);
            }
        })
      }
    }
  }
},timeout);

const resolveObj2={};
const getMethodApiClient=(keysocket,method,...args)=>{
  return new Promise((resolve) => {
    const massIds=[];
    for (var keyFowGW in wsStat) {
      if (wsStat[keyFowGW].run) {
        if (wsStat[keyFowGW].connect){
          const id=performance.now();
          resolveObj2[id]=resolve;
          massIds.push(id);
          wsClient[keyFowGW].send(`methodClient,${keysocket},${method},${id},${JSON.stringify(args)}`, { binary: false });
        }
      }
    }
    //timeout ожидания ответа клиента (4 минуты): теоритически, если клиентов несколько,
    //то только от одного прийдет ответ (от того к которому будет подключет конкретный клиент)
    setTimeout(() => {
        massIds.forEach((item) => {
          if (resolveObj2.hasOwnProperty(item)) {
            delete resolveObj2[item];
          }
        });
    }, 240000)
  })
}

module.exports={
  init,
  wsClient,
  wsClose,
  api,
  apiStr,
  getMethodApiClient,
  getCallContext
};
