'use strict';
const configs=require('../configs/configs.js'),
      email = require('../services/email.js'),
      emailTpl = require('./emailTpl.js'),
      isEmailSent = require('./isEmailSent.js');

//письмо с кодом подтверждения регистрации, lang - язык письма
module.exports=async (emailIn,actCode,lang)=>{
  var res=false;
  try {
    const {subject,html}=emailTpl.build('regCode',lang,{code:actCode});
    const emailOptions={
      from: (!!configs.email.from)?configs.email.from:configs.email.auth.user, // sender address
      to:emailIn, // list of receivers
      subject,
      html
    };
    const emailResult = await email.send(emailOptions);
    if (!isEmailSent(emailResult)) {                  
      console.log('Err send email',emailResult?.response);      
    }
    else {
      res=true;
    }   
  } catch (err) {
    console.log(err);    
  }
  return res;  
}
