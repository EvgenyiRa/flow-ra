'use strict';
const redis=require('../../services/redis.js');

module.exports=async (keyAuth)=> {
    //console.log('login,pwd',login,pwd);
    const result={res:false};
    if (typeof keyAuth==='string') {
      try {
        const keyEx=await redis.client.exists('usr_'+keyAuth);
        if (keyEx) {
            await redis.client.del('usr_'+keyAuth);
            await redis.client.del('usrk_'+keyAuth);
            result.res=true;
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
