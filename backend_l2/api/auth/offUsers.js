'use strict';
const redis=require('../../services/redis.js'),
      query = require('../../db_apis/query.js');

module.exports=async (keyR)=> {
  var result=false;
  if (typeof keyR==='string') {
    //console.log('login,pwd',login,pwd);        
    try {
      if (await redis.client.exists(keyR)) {
        var usersR=await redis.client.get(keyR);
        var users=JSON.parse(usersR);
        await query.find0({
          params:[users],
          sql:`UPDATE rep_users_auth 
                  SET state=false,
                      updstate=CURRENT_TIMESTAMP,
                      is_system=true
                WHERE user_id=ANY($1::int[])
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
