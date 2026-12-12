'use strict';
const query = require('../../db_apis/query.js'),
      redis=require('../../services/redis.js'),
      common = require('../../services/common.js'),      
      {msg} = require('../../forApi/i18n.js'),
      workParams = require('../../forApi/workParams.js'),
      configs = require('../../configs/configs.js'),      
      commonWorkUsers = require('../../forApi/commonWorkUsers.js'),
      checkCountEmailUser = require('../../forApi/checkCountEmailUser.js'),
      sendCodeEmailUser = require('../../forApi/sendCodeEmailUser.js'),
      authLdap = require('../../forApi/authLdap.js'),
      maxSecEmailConfirm=commonWorkUsers.maxSecEmailConfirm;
      
module.exports=async (params,authKey)=> {
  const validFuncName={
    confirm:true,
    regenAuthCode:true
  }
  var res={err:1};
  let msgErrParams='No valid params';
  if (authLdap.isOn()) {
    res.txt=authLdap.offMessage;
    return {data:res};
  }
  if ((typeof params==='object') && (params!==null) && (typeof params['funcName']==='string') 
        && (validFuncName.hasOwnProperty(params['funcName']))        
      ) 
  {
    try {
      var user=await common.getUserRedis(authKey);
      if (user!==false) {
        var userObj=JSON.parse(user.json);
        if (params.funcName==='confirm') {
            var validParams=workParams.getParamsCheck(['code']);
            var resCheckParams=workParams.check(params,validParams);
            if (!resCheckParams.prOk) {
              console.log(resCheckParams);                
              throw msgErrParams;
            }
            var context = {
              sql:`select CURRENT_TIMESTAMP ctime,
                          s.insdate,
                          s.email,
                          s.code,
                          coalesce(s.err_count,0) err_count,
                          EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - s.insdate)) diff_seconds
                      from rep_users_email s 
                      join rep_users u
                        on u.user_id=s.user_id
                     where u.user_id=${userObj.id}
                       and u.status=4
                     order by s.insdate DESC
                     LIMIT 1`
            };
            var resDB = await query.find0(context);
            if (resDB.length>0) {
              const maxCountErr=7;                
              if ((resDB[0].code===resCheckParams.val.code.toLowerCase())  && (resDB[0].err_count<=maxCountErr)) {              
                const diffInSeconds = resDB[0].diff_seconds;//3 минуты на активацию
                if (diffInSeconds<maxSecEmailConfirm) {
                  const newEmail=resDB[0].email.toLowerCase();
                  const updRows=await query.find0({
                      sql:`WITH ruOld AS (
                            SELECT email
                              FROM REP_USERS
                             WHERE USER_ID=${userObj.id}
                          ),
                          ruUpd AS (
                            update rep_users
                               set email=$1
                              where user_id=${userObj.id}
                                and not exists (
                                  select 1
                                    from rep_users u2
                                   where u2.user_id!=${userObj.id}
                                     and u2.status=4
                                     and lower(u2.email)=lower($1)
                                )
                          RETURNING email
                          ),
                          insLog AS (
                          INSERT INTO rep_users_logs(user_id, action, params_new, params_old, user_id_changer, insdate, tab_name,ip)                            
                              SELECT ${userObj.id},
                                      'updEmail', 
                                      to_jsonb(n),
                                      to_jsonb(o),
                                      ${userObj.id},
                                      CURRENT_TIMESTAMP,
                                      'rep_users',
                                      $2
                              FROM ruUpd n
                              JOIN ruOld o ON 1=1
                          )
                          SELECT email FROM ruUpd`,
                      params:[newEmail,String(userObj.authId ?? '')]
                  });
                  if (updRows.length===0) {
                    res.txt='srv.emailRegisteredEdit';
                    return {data:res};
                  }
                  await query.find0({
                    params:[userObj.id],
                    sql:`DELETE FROM rep_users_email WHERE user_id=$1`
                  });
                  await redis.client.del('emailChangeAllowed_'+userObj.authId);
                  userObj.email=newEmail;
                  await redis.client.set('usr_'+authKey, JSON.stringify(userObj),{EX : configs.redis.ex});                                     
                  res={err:0,email:userObj.email};
                }
                else {
                  res.txt=msg('srv.activationExpired',{n:maxSecEmailConfirm/60});  
                }
              }  
              else {
                if (resDB[0].err_count<=maxCountErr) {
                  res.txt='srv.wrongCode'; 
                  await query.find({
                    params:[resDB[0].insdate],
                    sql:`update rep_users_email 
                            set err_count=coalesce(err_count,0)+1                           
                          where user_id=${userObj.id}
                            and date_trunc('second', insdate)=date_trunc('second', $1::timestamp)`
                  });  
                }
                else {
                  res.txt=msg('srv.codeErrLimit',{n:maxCountErr});  
                }
              }                                
            }
        }
        else if (params.funcName==='regenAuthCode') {                    
          var validParams=workParams.getParamsCheck(['email']);              
          var resCheckParams=workParams.check(params,validParams);
          if (!resCheckParams.prOk) {
            console.log(resCheckParams);                
            throw msgErrParams;
          }
          const targetEmail=resCheckParams.val.email.toLowerCase(),
                allowedEmail=await redis.client.get('emailChangeAllowed_'+userObj.authId);
          if ((typeof allowedEmail!=='string') || (allowedEmail!==targetEmail)) {
            res.txt='srv.paramsCheckError';
            return {data:res};
          }
          const countEmail=await query.find0({
            params:[targetEmail],
            sql:`Select count(1) val
                   from rep_users
                  where user_id!=${userObj.id}
                    and lower(email)=lower($1)
                    and status=4`
          });
          if (countEmail[0].val>0) {
            res.txt='srv.emailRegisteredEdit';
            return {data:res};
          }
          const resCheckCountEmailUser=await checkCountEmailUser(userObj);                
          if (resCheckCountEmailUser==='') {
            const resSendCodeEmailUser=await sendCodeEmailUser(targetEmail,userObj);
            if (resSendCodeEmailUser) {                              
              res.maxSecEmailConfirm=maxSecEmailConfirm;
              res.err=0;
            }
            else {
              res.txt='srv.sendCodeEmailFailed';
            }
          }
          else {
            res.txt=resCheckCountEmailUser;  
          }          
          return {data:res};
        }
      }
    } catch (err) {
      console.log(err);                      
    }
  }
  return {data:res};
}
