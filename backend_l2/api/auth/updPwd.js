'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      email = require('../../services/email.js'),
      isEmailSent = require('../../forApi/isEmailSent.js'),
      emailTpl = require('../../forApi/emailTpl.js'),
      {msg} = require('../../forApi/i18n.js'),
      configs = require('../../configs/configs.js'),
      workParams = require('../../forApi/workParams.js'),
      getHashPwd = require('../../forApi/getHashPwd'),
      checkPwd = require('../../forApi/checkPwd.js'),
      commonWorkUsers = require('../../forApi/commonWorkUsers.js'),
      redisMutex = require('../../forApi/redisMutex.js'),
      authLdap = require('../../forApi/authLdap.js'),
      {revokeInTransaction,finishRevocation} = require('../../forApi/userSessions.js'),
      authDel=require('./del.js'),
      dbConfig = configs.database;

module.exports=async (pwdOld,pwdNew,keyAuth)=> {
    //console.log('login,pwd,ip',login,pwd, ip);
    const result={r:0,err:'srv.updPwdError'};
    //вход через домен: пароль приложения не используется, меняется пароль учетной записи домена
    if (authLdap.isOn()) {
      result.err='srv.ldapPwdInDomain';
      return result;
    }
    if ((typeof pwdOld==='string') && (typeof pwdNew==='string') && (typeof keyAuth==='string')) {
      const pwdRule=workParams.getParamsCheck('password');
      pwdRule.valueMissing=true;
      const resCheckPwd=workParams.check({password:pwdNew},{password:pwdRule});
      if ((!resCheckPwd.prOk) || (pwdNew!==resCheckPwd.val.password) || (pwdOld.length>1024)) {
        result.err='srv.paramsCheckError';
        return result;
      }
      try {
        let user=await common.getUserRedis(keyAuth);
        if (user!==false) {
          let context = {},
              userData=JSON.parse(user.json);
          if (dbConfig.dbtype!=='pg') {
            context.sql=`SELECT PASSWORD`;
          }
          else {
            const maxCountUpd=3,
                  countRegen=await query.find0({
                    sql:`Select count(1) val
                          from rep_users_logs
                          where user_id=${userData.id}
                            and action='updPwd'
                            and insdate >= (CURRENT_TIMESTAMP - INTERVAL '1 hour')`
                  });
            if (countRegen[0].val>=maxCountUpd) {
              result.err=msg('srv.updPwdLimit',{n:maxCountUpd});
              return result;
            }
            //для PostgreSQL принудительно устанавливаем верхний регистр наименования полей
            //для унификации 
            context.sql=`SELECT PASSWORD "PASSWORD"`;
          }
          context.sql+=`   FROM rep_users
                          WHERE USER_ID=${userData.id}
                            AND STATUS=4`;
          const rows = await query.find0(context);
          //console.log('context',context);
          if (rows.length>0) {
            if (checkPwd(pwdOld,rows[0]['PASSWORD'])) {
              if ((typeof userData.email==='string') && (userData.email!=='')) {
                const hashNew=getHashPwd(pwdNew);
                context=(dbConfig.dbtype!=='pg')?
                  {
                    sql:`UPDATE rep_users
                            SET PASSWORD='${hashNew.hash}'
                          WHERE USER_ID=${userData.id}`
                  }:
                  {
                    params:[rows[0]['PASSWORD'],hashNew.hash],
                    sql:`WITH ruOld AS (
                          SELECT $1::text password
                         ),
                         ruUpd AS (
                          update rep_users
                             set password=$2
                           where user_id=${userData.id} AND status=4 AND password=$1
                          RETURNING password
                          )
                          INSERT INTO rep_users_logs(user_id, action, params_new, params_old, user_id_changer, insdate, tab_name)                            
                              SELECT ${userData.id},
                                      'updPwd', 
                                      to_jsonb(n),
                                      to_jsonb(o),
                                      ${userData.id},
                                      CURRENT_TIMESTAMP,
                                      'rep_users'
                              FROM ruUpd n
                              JOIN ruOld o ON 1=1`,
                    isManualCommit:true
                  };
                const resDB=await query.find(context);
                if ((dbConfig.dbtype==='pg') && (!resDB.resDB.rowCount)) {
                  await resDB.manualRollback();
                  return result;
                }
                const {subject,html}=emailTpl.build('pwdChanged',userData.lang);
                const emailOptions={
                  from: (!!configs.email.from)?configs.email.from:configs.email.auth.user, // sender address
                  to:userData.email, // list of receivers
                  subject,
                  html
                };
                //console.log('emailOptions',emailOptions);
                const emailResult = await email.send(emailOptions);
                //console.log('emailResult',emailResult);
                const prOkSendE=isEmailSent(emailResult);
                if (!prOkSendE) {                                    
                  console.log('Err send email for updPwd',emailResult?.response);
                  result.err=msg('srv.updPwdNoticeFailed',{email:userData.email});
                  if (dbConfig.dbtype==='pg') {
                    await resDB.manualRollback();
                  }
                }
                else {
                  if (dbConfig.dbtype==='pg') {
                    const revoked=await resDB.manualCommit(conn=>revokeInTransaction(conn,userData.id,keyAuth));
                    await finishRevocation(revoked);
                  }
                  result.r=1;
                }
              }
              else {
                result.err='srv.noEmail';
              }
            }
            else {
              var resCheckErr=await redisMutex({
                key:commonWorkUsers.keyCountErrPwd+userData.authId,
                typeVal:'number',
                setVal:(dataIn)=>{
                  if (dataIn.e) {
                    return ++dataIn.v;
                  }
                  else {
                    return 1;
                  }
                }
              });
              result.err=msg('srv.oldPwdWrong',{n:(commonWorkUsers.maxCountPwdErr-resCheckErr.n)});
              if (resCheckErr.n>=commonWorkUsers.maxCountPwdErr) {
                result.authOff=true;
                await authDel(keyAuth);
              }
            }
          }
          else {
            result.err='srv.userDataFailed';
            result.authOff=true;
            await authDel(keyAuth);
          }
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
