const redis = require('redis'),
      configs = require('../configs/configs.js'),
      randomBytes=require('crypto').randomBytes;

const client = redis.createClient({url:`redis://${configs.redis.host}:${configs.redis.port}`,password:configs.redis.password});

const isMainRole=((process.env.ROLE || 'main')==='main');
let b1Key=(isMainRole)?(performance.now()+randomBytes(32).toString('hex')):undefined;

/*записываем системный ключ b1Key при первом подключении и при каждом переподключении после перезапуска Redis
  (только процесс main, см. index.js: остальные процессы методы B1 не вызывают и не должны перезаписывать его ключ)*/
client.on('ready', ()=> {
  console.log('Redis ready');
  if (isMainRole) {
    client.set('b1Key',b1Key).catch((err)=>{
      console.log('Redis set b1Key error',err);
    });
  }
});

client.connect().catch((err)=> {
  console.log('Redis connect error', err);
});

client.on('error', (err) => {
  console.log('Redis error', err)
});

const getB1Key=()=>{
  return b1Key; 
}

module.exports={
  client,
  getB1Key
}  
