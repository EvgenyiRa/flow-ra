'use strict';
const redis=require('../../services/redis.js'),
      common=require('../../services/common.js'),
      query = require('../../db_apis/query.js'),
      configs = require('../../configs/configs.js');

module.exports=async (hash,keyAuth)=> {
  var result=false;
  if ((typeof hash==='string') && (hash.length<51) && (typeof keyAuth==='string')) {
    //console.log('login,pwd',login,pwd);        
    try {
      var user=await common.getUserRedis(keyAuth);
      if (user!==false) {
        var userInfo=JSON.parse(user.json);
        await query.find0({
          params:[hash],
          sql:`UPDATE rep_users 
                  SET last_menu=$1 
                WHERE user_id=${userInfo.id}`
        });
        userInfo.last_menu=hash;
        await redis.client.set('usr_'+keyAuth,JSON.stringify(userInfo),{EX : configs.redis.ex});
        result=true;
      }
    } catch (err) {
      console.log(err);
    }
  }
  return result;
}
