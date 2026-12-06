const redis = require('redis'),
      configs = require('../configs/configs.js'),
      randomBytes=require('crypto').randomBytes;

const client = redis.createClient({url:`redis://${configs.redis.host}:${configs.redis.port}`,password:configs.redis.password});

let b1Key;

client.connect().then(()=> {
  console.log('Redis connected');
  /*создаем ключ для некоторых методов чтобы точно понимать что это пришло от системного кода l1
    (только процесс main, см. index.js: остальные процессы методы B1 не вызывают и не должны перезаписывать его ключ)*/
  if ((process.env.ROLE || 'main')==='main') {
    b1Key=performance.now()+randomBytes(32).toString('hex');
    client.set('b1Key',b1Key);
  }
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
