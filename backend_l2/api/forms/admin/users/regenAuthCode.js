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

      res.txt='srv.paramsCheckError';
      return res;
    }
    resCheckParams.val.email=resCheckParams.val.email.toLowerCase();
    var context = {
      params:[resCheckParams.val.email],
      sql:`select u.status,
                  u.user_id
              from rep_users u
            where lower(u.email)=$1
              and u.status in (1,4)
            order by u.status desc,u.user_id desc`
    };
    var resDB = await query.find0(context);
    if ((resDB.length>0) && (resDB[0].status===1) && (params.hasOwnProperty('password'))) {
      return {err:1,txt:'srv.emailNotConfirmed'};
    }
    if (resDB.length>0) {
      const {user_id:uid,status}=resDB[0],
            email=resCheckParams.val.email,
            purpose=(status===1)?'register':'reset',
            cacheKey='regcheck:'+purpose+':'+email;
      if (params.hasOwnProperty('password')) {
        await redis.client.set(cacheKey,String(uid),{EX:maxSecEmailConfirm*10});
      }
      else if ((await redis.client.get(cacheKey))!==String(uid)) {
        return {err:1,txt:(status===1)?'srv.paramsCheckRetry':'srv.alreadyActivated'};
      }
      const limitError=await checkCountEmail(email);
      if (limitError) {
        return {err:1,txt:limitError};
      }
      const code=randomBytes(3).toString('hex');
      if (!(await sendCodeEmail(email,code,normLang(params.lang)))) {
        return {err:1,txt:'srv.sendCodeEmailFailed'};
      }
      await query.find0({
        sql:`INSERT INTO rep_users_email (user_id,email,code,ip,insdate,purpose)
             VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP,$5)`,
        params:[uid,email,code,params.ip,purpose]
      });
      return {err:0,maxSecEmailConfirm};
    }
    else {
      res.txt='srv.notRegistered';
    }
  } catch (err) {
    console.log(err);    
  }
  return res;
}
