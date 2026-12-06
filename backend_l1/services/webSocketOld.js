const WebSocket = require('ws'),
      wss= new WebSocket.Server({ noServer: true }),
      configs=require('../configs/configs.js'),
      common=require('./common.js'),
      webSocketClient=require('./webSocketClient.js'),
      redis=require('./redis.js');

//соответствие сокета ключу (чтобы иметь возможность обратной связи)
const keysSockets={};
//передаем ссылку на объект ключей
webSocketClient.setKeysSockets(keysSockets);

wss.on('connection', async (wsf, request, socket)=> {
  //console.log('api',Array.from(api.keys()));
  const ip=common.getIP(request);
  console.log('Новый пользователь '+ip);
  let auth=false;
  const messDefault=`auth,who is?`;
  //JSON.stringify({type:'auth',data:"who is?"});
  wsf.send(messDefault);
  setTimeout(() => {
    if (auth===false) {
      socket.destroy();
    }
  }, 90000);
  wsf.on('message', async (data)=> {
    //console.log(`Received message ${data} from user ${client}`);
    try {
      const dataP=JSON.parse(data);
      if (auth===false) {
        if ((dataP.type==='auth') || (dataP.type==='authClient')) {
          const setAuth=async ()=>{
            const result={
                      auth:auth.res
                  };
            if (auth.res) {
                result.message='Welcome';
                if (dataP.type==='authClient') {
                  result.methods=Object.keys(webSocketClient.apiStrClient);
                }
                else {
                  result.methods=Object.keys(webSocketClient.apiStrServer);
                }
                result.user=auth.user;
                result.key=auth.key;
                if (!!ipInfo) {
                  redis.client.del('ipinfo_'+ip);
                }
            }
            else {
              const text='ip-'+ip+'; login-'+dataP.login+'; pwd-'+dataP.pwd;
              if (await common.checkErr(ipInfo,ip,text)) {
                result.message=blockTxt;
              }
              else {
                result.message='Неправильное сочетание логин/пароль';
              }
              //console.log(text);
            }
            //wsf.send(JSON.stringify({type:'authRes',data:result}));
            wsf.send(`authRes,${JSON.stringify({data:result})}`);
            if (!auth.res) {
                socket.destroy();
                delete keysSockets[request.keySocket];
            }
            else if (dataP.type==='auth') {
                delete keysSockets[request.keySocket];
            }
          }
          let prErrParams=false;
          if (dataP.type==='auth') {
            if ((!dataP.hasOwnProperty('login')) || (!dataP.hasOwnProperty('pwd'))) {
                prErrParams=true;
            }
          }
          else if (dataP.type==='authClient') {
            if ((!dataP.hasOwnProperty('webServerLogin')) || (!dataP.hasOwnProperty('webServerPwd')) || (!dataP.hasOwnProperty('login'))) {
                prErrParams=true;
            }
          }
          if (prErrParams) {
            console.log('Ошибка набора параметров '+ip);
            delete keysSockets[request.keySocket];
            socket.destroy();
            return;
          }
          let ipInfo;
          //проверяем что пользователь авторизован и ip соответствует
          //или не авторизован но метод auth.set
          if (await redis.client.exists('ipinfo_'+ip)) {
              ipInfo=await redis.client.get('ipinfo_'+ip);
          }
          const blockTxt=`Вход заблокирован на ${configs.auth.countSecondBlock} секунд`;
          if (!!ipInfo) {
            if (ipInfo[0]==='2') {
              console.log('Заблокированный пользователь '+ip+' пытается войти');
              wsf.send(`authRes,${JSON.stringify({data:{auth:false,message:blockTxt}})}`);
              delete keysSockets[request.keySocket];
              socket.destroy();
              return;
            }
          }
          if (dataP.type==='auth') {
            auth=JSON.parse(await webSocketClient.api.auth.set(dataP.login,dataP.pwd,ip)).data;
          }
          else if (dataP.type==='authClient') {
            auth=JSON.parse(await webSocketClient.api.auth.setClient(dataP.webServerLogin,dataP.webServerPwd,dataP.login,ip,request.keySocket)).data;
          }
          await setAuth();
        }
        else {
            socket.destroy();
            delete keysSockets[request.keySocket];
        }
      }
      else if (dataP.type==='method') {
        const nullMsg=`${dataP.type},null`;
        //console.log('Received: ' + dataP);
        if (auth!==false) {
          if (!webSocketClient.apiStr.hasOwnProperty(dataP.method)) {
            console.log('Попытка вызова несуществующего метода '+dataP.method);
            if (keysSockets.hasOwnProperty(request.keySocket)) {
              delete keysSockets[request.keySocket];
            }
            socket.destroy();
            return;
          }
          const method=dataP.method,
                args=dataP.args,
                id=dataP.id;
          args.push(dataP.keyAuth);
          try {
            const result = await webSocketClient.apiStr[method](...args);
            if (!result) {
              console.log(`От сервера пришел пустой ответ для метода ${method}, параметры ${JSON.stringify(args)}`);
              wsf.send(nullMsg);
              return;
            }
            //wsf.send(JSON.stringify({type:dataP.type,data:result,method:method,id:id}));
            wsf.send(`${dataP.type},${id},${result}`);
          } catch (err) {
            console.log('Ошибка обработки ответа от сервера');
            console.error(err);
            wsf.send(nullMsg);
          }
        }
        else {
          console.log('Неавторизованный пользователь пытается выполнить метод');
          if (keysSockets.hasOwnProperty(request.keySocket)) {
            delete keysSockets[request.keySocket];
          }
          socket.destroy();
        }
      }
      else if (dataP.type==='methodClientRes') {
        if (auth!==false) {
          try {
              console.log('dataP.data',dataP.data);
              webSocketClient.getWsClient().send(JSON.stringify({
                type:'methodClientRes',
                id:dataP.id,
                data:dataP.data
              }))
          } catch (err) {
            console.log('Ошибка передачи ответа от клинта серверу');
            console.error(err);
          }
        }
        else {
          console.log('Неавторизованный пользователь пытается передать результат выполнения метода');
          if (keysSockets.hasOwnProperty(request.keySocket)) {
            delete keysSockets[request.keySocket];
          }
          socket.destroy();
        }
      }
    } catch (err) {
      console.log('wsCliient err msg: ', err);
      socket.destroy();
      if (keysSockets.hasOwnProperty(request.keySocket)) {
        delete keysSockets[request.keySocket];
      }
      auth=false;
    }
  });
  wsf.on('close', function() {
    // отправка уведомления в консоль
    auth=false;
    if (keysSockets.hasOwnProperty(request.keySocket)) {
      delete keysSockets[request.keySocket];
    }
    console.log('Пользователь отключился');
  });
});

module.exports={wss,keysSockets};
