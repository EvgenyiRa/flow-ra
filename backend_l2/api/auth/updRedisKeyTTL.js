'use strict';
const redis=require('../../services/redis.js'),
      configs = require('../../configs/configs.js');

module.exports=async (keyAuth)=> {
    //console.log('login,pwd',login,pwd);
    const result={res:false};
    if (typeof keyAuth==='string') {
      try {
        const keyEx=await redis.client.exists('usr_'+keyAuth);
        if (keyEx) {
            await redis.client.expire('usr_'+keyAuth,configs.redis.ex);
            result.res=true;
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
