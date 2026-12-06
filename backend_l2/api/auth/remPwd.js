'use strict';
const query = require('../../db_apis/query.js'),
      getHashPwd = require('../../forApi/getHashPwd.js'),
      email = require('../../services/email.js'),
      isEmailSent = require('../../forApi/isEmailSent.js'),
      emailTpl = require('../../forApi/emailTpl.js'),
      {msg} = require('../../forApi/i18n.js'),
      configs = require('../../configs/configs.js'),
      checkCaptcha = require('../../forApi/checkCaptcha'),
      randomBytes=require('crypto').randomBytes;

module.exports=async (emailIn,captchaKey,captchaTxt,ip)=> {
    //console.log(emailIn,captchaKey,captchaTxt,ip);
    const result={res:false,validAction:false};
    if ((typeof emailIn==='string') && (typeof captchaKey==='string') && (typeof captchaTxt==='string') && (typeof ip==='string')) {
      try {
        //checkCaptcha асинхронная: без await промис всегда "истина" и капча не проверялась
        if (await checkCaptcha(captchaKey,captchaTxt,result)) {
          //точное совпадение: с like email "%" сбрасывал пароль первому попавшемуся пользователю
          let context = {
            sql:`SELECT USER_ID "ID"
                   FROM rep_users
                  WHERE UPPER(EMAIL) = :emailIn
                    AND STATUS=4`
          }
          const rows = await query.find2(context,{emailIn:emailIn.toUpperCase()});
          //console.log(resquery);
          //console.log('context',context);
          if (rows.length>0) {
            const idU=parseInt(rows[0]['ID']);
            if (!isNaN(idU)) {
              //случайная соль bcrypt (getHashPwd), а не общие константы; колонки SOL в PostgreSQL нет -
              //прежний UPDATE падал и сброс пароля не работал
              const pwdNew=randomBytes(4).toString('hex'),
                    hashNew=getHashPwd(pwdNew).hash;
              context={
                sql:`UPDATE rep_users
                        SET PASSWORD='${hashNew}'
                      WHERE USER_ID=${idU}
                        AND STATUS=4`
              };
              await query.find(context);
              
              const {subject,html}=emailTpl.build('pwdRestore',null,{pwd:pwdNew});
              const emailOptions={
                from: (!!configs.email.from)?configs.email.from:configs.email.auth.user, // sender address
                to:emailIn, // list of receivers
                subject,
                html
              };
              //console.log('emailOptions',emailOptions);
              const emailResult = await email.send(emailOptions);
              //console.log('emailResult',emailResult);
              if (!isEmailSent(emailResult)) {
                console.log('Err send email for updPwd',emailResult?.response);
                result.txt=msg('srv.remPwdNoticeFailed',{email:emailIn});
              }
              result.res=true;
            }
            else {
              result.txt='srv.emailNotFound';  
            }
          }
          else {
            result.txt='srv.emailNotFound';  
          }            
        }
      } catch (err) {
        result.txt='srv.unknownError';
        console.log(err);
      }
    }
    return result;
}
