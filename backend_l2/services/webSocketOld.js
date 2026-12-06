const WebSocket = require('ws'),
      wss= new WebSocket.Server({ noServer: true }),
      { performance } = require('perf_hooks');

const resolveObj={};
const getMethodApiClient=(keysocket,method,...args)=>{
  return new Promise((resolve) => {
    const massIds=[];
    for (const client of wss.clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      const id=performance.now();
      resolveObj[id]=resolve;
      massIds.push(id);
      client.send(`methodClient,${keysocket},${method},${id},${JSON.stringify(args)}`, { binary: false });
    }
    //timeout ожидания ответа клиента (4 минуты): теоритически, если клиентов несколько,
    //то только от одного прийдет ответ (от того к которому будет подключет конкретный клиент)
    setTimeout(() => {
        massIds.forEach((item) => {
          if (resolveObj.hasOwnProperty(item)) {
            delete resolveObj[item];
          }
        });
    }, 240000)
  })
}

wss.on('connection', async (wsf, request, socket, api)=> {
  //console.log('api',Array.from(api.keys()));
  wsf.send(`authRes,${JSON.stringify({methods:Array.from(api.keys())})}`);
  wsf.on('message', async (data)=> {
    //console.log(`Received message ${data} from user ${client}`);
    try {
      const dataP=JSON.parse(data);
      if (dataP.type==='method') {
        //console.log('Received: ' + dataP);
        const method=dataP.method,
              args=dataP.args,
              id=dataP.id;
        const fn = api.get(method);
        try {
          const result = await fn(...args);
          if (!result) {
            wsf.send(`${dataP.type},${id},${JSON.stringify({data:'No result'})}`);
            return;
          }
          wsf.send(`${dataP.type},${id},${JSON.stringify({data:result})}`);
        } catch (err) {
          console.dir({ err });
          wsf.send('"Server error"');
        }
      }
      else if (dataP.type==='methodClientRes') {
        if (resolveObj.hasOwnProperty(dataP.id)) {
          resolveObj[dataP.id]({...dataP.data});
          delete resolveObj[dataP.id];
        }
      }
    } catch (err) {
      console.log('wsCliient err msg: ', err);
      socket.destroy();
    }
  });
  wsf.on('close', function() {
    // отправка уведомления в консоль
    console.log('Пользователь отключился');
  });
});

module.exports={wss,getMethodApiClient};
