const redis = require('redis'),
      configs = require('../configs/configs.js');

const client = redis.createClient({url:`redis://${configs.redis.host}:${configs.redis.port}`,password:configs.redis.password});

client.connect().then(()=> {
    console.log('Redis connected');
});

client.on('error', (err) => {
  console.log('Redis error', err)
});

module.exports.client =client;
