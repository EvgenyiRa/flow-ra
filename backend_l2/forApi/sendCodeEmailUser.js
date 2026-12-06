'use strict';
const configs=require('../configs/configs.js'),
      query = require('../db_apis/query.js'),      
      email = require('../services/email.js'),
      emailTpl = require('./emailTpl.js'),
      isEmailSent = require('./isEmailSent.js'),
      randomBytes=require('crypto').randomBytes;

//письмо с кодом подтверждения нового email (настройки); язык - сессии пользователя (userObj.lang)
module.exports=async (emailIn,userObj)=>{
  var res=false;
  try {
    var actCode=randomBytes(3).toString('hex');
    const {subject,html}=emailTpl.build('emailChangeCode',userObj.lang,{code:actCode});
    var emailOptions={
      from: (!!configs.email.from)?configs.email.from:configs.email.auth.user, // sender address
      to: emailIn,
      subject,
      html
    };            
    var emailResult = await email.send(emailOptions);
    //console.log('emailResult',emailResult);
    if (!isEmailSent(emailResult)) {                  
      console.log('Err send email',emailResult?.response);      
    }
    else {
      await query.find({
        params:[emailIn],
        sql: `insert into rep_users_email (user_id,email,code,ip,insdate)
                    values (${userObj.id},$1,'${actCode}','${userObj.authId}',CURRENT_TIMESTAMP)`
      });
      res=true;
    }   
  } catch (err) {
    console.log(err);    
  }
  return res;  
}
