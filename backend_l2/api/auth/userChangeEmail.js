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
      maxSecEmailConfirm=commonWorkUsers.maxSecEmailConfirm;
      
module.exports=async (params,authKey)=> {
  const validFuncName={
    confirm:true,
    regenAuthCode:true
  }
  var res={err:1};
  let msgErrParams='No valid params';
  if ((typeof params==='object') && (typeof params['funcName']==='string') 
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
                  userObj.email=resDB[0].email.toLowerCase();
                  await query.find0({
                      sql:`WITH ruOld AS (
                            SELECT email
                              FROM REP_USERS
                             WHERE USER_ID=${userObj.id}
                          ),
                          ruUpd AS (
                            update rep_users
                               set email=$1
                              where user_id=${userObj.id}    
                          RETURNING email
                          )
                          INSERT INTO rep_users_logs(user_id, action, params_new, params_old, user_id_changer, insdate, tab_name,ip)                            
                              SELECT ${userObj.id},
                                      'updEmail', 
                                      to_jsonb(n),
                                      to_jsonb(o),
                                      ${userObj.id},
                                      CURRENT_TIMESTAMP,
                                      'rep_users',
                                      '${userObj.authId}'
                              FROM ruUpd n
                              JOIN ruOld o ON 1=1`,
                      params:[userObj.email]
                  });
                  await redis.client.set('usr_'+authKey, JSON.stringify(userObj),{EX : configs.redis.ex});                                     
                  res={err:0};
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
                            set err_count=${++resDB[0].err_count}                           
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
          const resCheckCountEmailUser=await checkCountEmailUser(userObj);                
          if (resCheckCountEmailUser==='') {
            const resSendCodeEmailUser=await sendCodeEmailUser(resCheckParams.val.email,userObj);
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
