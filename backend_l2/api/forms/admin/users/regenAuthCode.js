const query = require('../../../../db_apis/query.js'),
      redis = require('../../../../services/redis.js'),
      workParams = require('../../../../forApi/workParams.js'),
      checkCountEmail = require('../../../../forApi/checkCountEmail.js'),
      sendCodeEmail = require('../../../../forApi/sendCodeEmail.js'),
      commonWorkUsers = require('../../../../forApi/commonWorkUsers.js'),
      authLdap = require('../../../../forApi/authLdap.js'),
      randomBytes=require('crypto').randomBytes,
      {normLang}=require('../../../../forApi/i18n.js'),
      maxSecEmailConfirm=commonWorkUsers.maxSecEmailConfirm;

module.exports=async (params,authKey)=> {
  var res={err:1};
  try {
    //вход через домен: коды регистрации/восстановления пароля не выдаются
    if (authLdap.isOn()) {
      res.txt=authLdap.offMessage;
      return res;
    }
    const checkParams=['email'];
    if (params.hasOwnProperty('password')) {
      checkParams.push('password');    
    }
    var validParams=workParams.getParamsCheck(checkParams);              
    var resCheckParams=workParams.check(params,validParams);
    if (!resCheckParams.prOk) {
      console.log(resCheckParams); 
      res.txt='srv.paramsCheckError';
      return res;
    }
    resCheckParams.val.email=resCheckParams.val.email.toLowerCase();
    var context = {
      params:[resCheckParams.val.email],
      sql:`select u.status,
                  u.user_id
              from rep_users u
            where u.email=$1
              and u.status in (1,4)
            order by u.user_id desc`
    };
    var resDB = await query.find0(context);
    if (resDB.length>0) {
      const keyERC='regcheck'+resCheckParams.val.email,
            existRegCheck=await redis.client.exists(keyERC);
      if ((resDB[0].status===1) || ((resDB[0].status===4) && (params.hasOwnProperty('password'))) || (existRegCheck)) {
        if ((resDB[0].status===1) && (!params.hasOwnProperty('password')) && (!existRegCheck)) {
          res.txt='srv.paramsCheckRetry';
        }
        else {
          if ((resDB[0].status===4) && (params.hasOwnProperty('password')) && (!existRegCheck)) {
            //если будут повторно запрашивать смс, то условие станет не валидным
            await redis.client.set(keyERC,resDB[0].user_id,{EX:maxSecEmailConfirm*10});
          }
          const resCheckSms=await checkCountEmail(resCheckParams.val.email);
          if (resCheckSms==='') {
            const actCode=randomBytes(3).toString('hex');                  
            const resSendEmail=await sendCodeEmail(resCheckParams.val.email,actCode,normLang(params.lang));
            if (resSendEmail) {
              await query.find0({ //#14749
                sql: `insert into rep_users_email (user_id,email,code,ip,insdate)
                          values (${resDB[0].user_id},$1,'${actCode}',$2,CURRENT_TIMESTAMP)`,
                params:[resCheckParams.val.email,params.ip],
              });                 
              res.maxSecEmailConfirm=maxSecEmailConfirm;
              res.err=0;
              //код подтверждения - только в письме: вернув его в ответе, любой по одному email
              //подтвердил бы чужой ящик и сменил пароль (activationCodeConfirm с password)
            }
            else {
              res.txt='srv.sendCodeEmailFailed';
            }
          }
          else {
            res.txt=resCheckSms;  
          }
        }
      }
      else if ((resDB[0].status===4) && (!params.hasOwnProperty('password'))) {
        res.txt='srv.alreadyActivated';
      }
    }
    else {
      res.txt='srv.notRegistered';
    }
  } catch (err) {
    console.log(err);    
  }
  return res;
}