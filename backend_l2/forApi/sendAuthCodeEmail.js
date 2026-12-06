'use strict';
const configs=require('../configs/configs.js'),
      email = require('../services/email.js'),
      emailTpl = require('./emailTpl.js'),
      isEmailSent = require('./isEmailSent.js');

//письмо с кодом входа (двухфакторная аутентификация), ttl - время действия кода в секундах, lang - язык письма
module.exports=async (emailIn,code,ttl,lang)=>{
  let res=false;
  try {
    const {subject,html}=emailTpl.build('authCode',lang,{code,minutes:Math.round(ttl/60)});
    const emailOptions={
      from: (!!configs.email.from)?configs.email.from:configs.email.auth.user,
      to:emailIn,
      subject,
      html
    };
    const emailResult = await email.send(emailOptions);
    //сервер принял письмо (текст ответа у серверов разный - см. isEmailSent)
    if (!isEmailSent(emailResult)) {
      console.log('Err send auth code email',emailResult?.response);
    }
    else {
      res=true;
    }
  } catch (err) {
    console.log(err);
  }
  return res;
}
