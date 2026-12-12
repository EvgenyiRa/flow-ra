'use strict';
const query = require('../../db_apis/query.js'),
      redis=require('../../services/redis.js'),
      common = require('../../services/common.js'), 
      workParams = require('../../forApi/workParams.js'),
      email = require('../../services/email.js'),
      isEmailSent = require('../../forApi/isEmailSent.js'),
      emailTpl = require('../../forApi/emailTpl.js'),
      {msg} = require('../../forApi/i18n.js'),
      commonWorkUsers = require('../../forApi/commonWorkUsers.js'),
      checkPwd = require('../../forApi/checkPwd.js'),
      checkCountEmailUser = require('../../forApi/checkCountEmailUser.js'),
      sendCodeEmailUser = require('../../forApi/sendCodeEmailUser.js'),
      redisMutex = require('../../forApi/redisMutex.js'),
      authLdap = require('../../forApi/authLdap.js'),
      authDel=require('../auth/del.js'),
      configs=require('../../configs/configs.js'),      
      maxSecEmailConfirm=commonWorkUsers.maxSecEmailConfirm;
      
module.exports=async (key,val,authKey,...others)=> {
  var resObj={r:0};   
    //только поля профиля (форма настроек): ключ подставляется в SQL как имя столбца, а по чёрному списку проходили
    //password (пароль записывался открытым текстом без проверки старого) и другие параметры workParams
    if ((typeof key==='string')
        && (['fio','login','email','phone','sex','birthday'].indexOf(key)>-1)
        && (workParams.existParam(key)) && (typeof val!=='undefined') && (typeof authKey==='string')
        && (others.length===0)) {
      try {
        if ((authLdap.isOn()) && (['fio','login','email'].includes(key))) {
          resObj.err=authLdap.offMessage;
          return resObj;
        }
        let msgErrParams='No valid params';
        //проверяем валидность значения
        //возможно для некоторых типов пользователей если текущее поле login
        //то логин не номер телефона, надо переопределить на login2
        var keysCkeck=[key];
        if (key==='email') {
          if ((typeof val!=='object') || (val===null)) {
            throw msgErrParams;
          }
          keysCkeck.push('password');  
        } 
        //символы ФИО - по языку интерфейса сессии
        const userLang=await common.getUserRedis(authKey).then((u)=>((u!==false)?JSON.parse(u.json).lang:null)).catch(()=>null);
        var keyObj=workParams.getParamsCheck(keysCkeck,userLang);
        var paramsCheck={[key]:val};
        if (key==='email') {
          paramsCheck={
            email:val.email,
            password:val.pwd
          }  
        }
        var resCheckKey=workParams.check(paramsCheck,keyObj);
        if (!resCheckKey.prOk) {
          console.log(resCheckKey);                
          throw msgErrParams;
        }
        if (key==='email') {
          resCheckKey.val.email=resCheckKey.val.email.toLowerCase();
        }
        var user=await common.getUserRedis(authKey);
        if (user!==false) {
          var userObj=JSON.parse(user.json);          
          if ((resCheckKey.val[key]===userObj[key]) || ((key==='email') && (typeof userObj.email==='string') && (resCheckKey.val.email===userObj.email.toLowerCase()))) {
            throw msgErrParams;  
          }          
          if (key!=='email') {            
            if (key==='login') {
              const countLogin=await query.find0({
                sql:`Select count(1) val
                       from rep_users
                      where user_id!=${userObj.id}
                        and lower(login)=lower($1)
                        and status=4`,
                params:[resCheckKey.val.login],
              });
              if (countLogin[0].val>0) {
                resObj.err='srv.loginExists';
                return resObj;
              }
            }
            await query.find({
              sql: `WITH ruOld AS (
                      SELECT ${key}
                        FROM REP_USERS
                       WHERE USER_ID=${userObj.id}
                    ),
                    ruUpd AS (
                      UPDATE REP_USERS
                          SET ${key}=$1
                        WHERE USER_ID=${userObj.id}    
                    RETURNING ${key}
                    )
                    INSERT INTO rep_users_logs(user_id, action, params_new, params_old, user_id_changer, insdate, tab_name)                            
                        SELECT ${userObj.id},
                                'updAttr', 
                                to_jsonb(n),
                                to_jsonb(o),
                                ${userObj.id},
                                CURRENT_TIMESTAMP,
                                'rep_users'
                        FROM ruUpd n
                        JOIN ruOld o ON 1=1`,
              params:[resCheckKey.val[key]],
            });
            userObj[key]=resCheckKey.val[key];
            await redis.client.set('usr_'+authKey, JSON.stringify(userObj),{EX : configs.redis.ex});
            return {r:1};
          }  
          else if (key==='email') {
            //получаем хэш пароля для проверки
            var dbHash=await query.find0({
              sql:`SELECT PASSWORD
                     FROM rep_users
                    WHERE USER_ID=${userObj.id}
                      AND STATUS=4`
            });
            if (dbHash.length>0) {
              if (checkPwd(resCheckKey.val.password,dbHash[0].password)) {
                const countEmail=await query.find0({
                  params:[resCheckKey.val.email],
                  sql:`Select count(1) val
                         from rep_users
                        where user_id!=${userObj.id}
                          and lower(email)=lower($1)
                          and status=4`
                });
                if (countEmail[0].val>0) {
                  resObj.err='srv.emailRegisteredEdit';
                  return resObj;
                }
                //проверяем сколько раз уже отправляли за час
                const resCheckCountEmailUser=await checkCountEmailUser(userObj);                
                if (resCheckCountEmailUser==='') {
                  resCheckKey.val.email=resCheckKey.val.email.toLowerCase();                  
                  //отправляем письмо на старый ящик с оповещением
                  const {subject,html}=emailTpl.build('emailChangeNotice',userObj.lang,{email:resCheckKey.val.email});
                  const emailOptions={
                    from: (!!configs.email.from)?configs.email.from:configs.email.auth.user, // sender address
                    to: userObj.email,
                    subject,
                    html
                  };            
                  const emailResult = await email.send(emailOptions);
                  if (isEmailSent(emailResult)) {
                    const resSendCodeEmailUser=await sendCodeEmailUser(resCheckKey.val.email,userObj);
                    if (resSendCodeEmailUser) {
                      await redis.client.set('emailChangeAllowed_'+userObj.authId,resCheckKey.val.email,{EX:1800});
                      resObj.r=1;
                      resObj.maxSecEmailConfirm=maxSecEmailConfirm;
                      return resObj;  
                    }
                    else {
                      resObj.err='srv.sendConfirmCodeFailed';  
                    }    
                  }
                  else {
                    resObj.err='srv.oldEmailNoticeFailed';  
                  }                  
                }
                else {
                  resObj.err=resCheckCountEmailUser;  
                }
              }
              else {
                var resCheckErr=await redisMutex({
                  key:commonWorkUsers.keyCountErrPwd+userObj.authId,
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
                resObj.err=msg('srv.pwdWrongTries',{n:(commonWorkUsers.maxCountPwdErr-resCheckErr.n)});
                if (resCheckErr.n>=commonWorkUsers.maxCountPwdErr) {
                  resObj.authOff=true;
                  await authDel(authKey);
                }  
              }
            }
            else {
              resObj.err='srv.pwdInfoFailed';
              resObj.authOff=true;
              await authDel(authKey); 
            }
          }                                  
        }            
      } catch (err) {
        console.log(err);                      
      }
    }
    return resObj;
}
