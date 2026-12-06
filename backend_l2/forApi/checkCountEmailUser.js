'use strict';
const query = require('../db_apis/query.js'),
      commonWorkUsers=require('./commonWorkUsers.js'),
      {msg}=require('./i18n.js');

module.exports=async (userObj)=>{
  var res='';
  try {
    const countRegen=await query.find0({
      sql:`Select count(1) val
            from rep_users_email
            where user_id=${userObj.id}
              and insdate >= (CURRENT_TIMESTAMP - INTERVAL '1 hour')`
    });
    if (countRegen[0].val>=commonWorkUsers.maxCountRegen) {
      res=msg('srv.resendLimit',{n:commonWorkUsers.maxCountRegen});
    }  
  } catch (err) {
    console.log(err);
    res='srv.emailCheckError';    
  }
  return res;  
}