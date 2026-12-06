'use strict';
const redis = require('../../services/redis.js'),
      common = require('../../services/common.js'),
      randomBytes=require('crypto').randomBytes,
      lifeKey=1800;//30 мин

module.exports=async (authKey)=> {
  var result=false;
  if (typeof authKey==='string') {
    try {
      var user=await common.getUserRedis(authKey);
      if (user!==false) {
        var userObj=JSON.parse(user.json);
        var keyR='groupPrivateHashOne'+userObj.authId;
        if (await redis.client.exists(keyR)) {
          result=await redis.client.get(keyR);          
        }
        else {
          result=randomBytes(16).toString('hex');
        }
        redis.client.set(keyR, result,{EX : lifeKey}); 
      } 
    } catch (err) {
      console.log(err);
    }
  }
  return result;
}
