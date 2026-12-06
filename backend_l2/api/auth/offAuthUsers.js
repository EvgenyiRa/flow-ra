'use strict';
const redis=require('../../services/redis.js'),
      query = require('../../db_apis/query.js');

module.exports=async (keyR)=> {
  var result=false;
  if (typeof keyR==='string') {
    //console.log('login,pwd',login,pwd);        
    try {
      if (await redis.client.exists(keyR)) {
        var keySocketR=await redis.client.get(keyR);
        var keySocket=JSON.parse(keySocketR);
        await query.find0({
          params:[keySocket],
          sql:`UPDATE rep_users_auth 
                  SET state=false,
                      updstate=CURRENT_TIMESTAMP,
                      is_system=true
                WHERE key_socket=ANY($1::text[])
                  and state=true`
        });
        result=true;
      }
    } catch (err) {
      console.log(err);
    }
  }
  return result;
}
