'use strict';
const common=require('../../services/common.js'),
      query = require('../../db_apis/query.js');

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
        await common.patchSession(keyAuth,{last_menu:hash});
        result=true;
      }
    } catch (err) {
      console.log(err);
    }
  }
  return result;
}
