'use strict';
const query = require('../../db_apis/query.js'),
      redis=require('../../services/redis.js'),
      common = require('../../services/common.js'),      
      {msg} = require('../../forApi/i18n.js'),
      workParams = require('../../forApi/workParams.js'),
      confirmEmailCode=require('../../forApi/confirmEmailCode.js'),
      commonWorkUsers = require('../../forApi/commonWorkUsers.js'),
      checkCountEmailUser = require('../../forApi/checkCountEmailUser.js'),
      sendCodeEmailUser = require('../../forApi/sendCodeEmailUser.js'),
      authLdap = require('../../forApi/authLdap.js'),
      {syncUserSessionsRedis} = require('../../forApi/userSessions.js'),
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
          const check=workParams.check(params,workParams.getParamsCheck(['code']));
          const key='emailChangeAllowed_'+userObj.authId,
                email=await redis.client.get(key);
          if ((!check.prOk) || (!email)) {
            return {data:{err:1,txt:'srv.paramsCheckError'}};
          }
          res=await confirmEmailCode({
            purpose:'change',email,code:check.val.code,userId:userObj.id,authId:userObj.authId
          },async (conn,uid)=>{
            const {rows}=await conn.query(`SELECT u.email FROM rep_users u JOIN rep_users_auth a ON a.user_id=u.user_id
              WHERE u.user_id=$1 AND u.status=4 AND a.id=$2 AND a.key_socket=$3 FOR UPDATE OF u`,
            [uid,userObj.authId,authKey]);
            if (!rows.length) {
              return {err:1,txt:'srv.paramsCheckError'};
            }
            await conn.query('UPDATE rep_users SET email=$1 WHERE user_id=$2 AND status=4',[email,uid]);
            await conn.query(`INSERT INTO rep_users_logs
              (user_id,action,params_new,params_old,user_id_changer,insdate,tab_name,ip)
              VALUES ($1,'updEmail',jsonb_build_object('email',$2::text),jsonb_build_object('email',$3::text),
                $1,CURRENT_TIMESTAMP,'rep_users',$4)`,[uid,email,rows[0].email,userObj.ip || null]);
            return {err:0,email};
          });
          if (res.err===0) {
            await redis.client.sendCommand(['EVAL',"if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",'1',key,email]);
            await syncUserSessionsRedis(userObj.id,{email},authKey);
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
      if (err.code==='23505') {
        return {data:{err:1,txt:'srv.emailRegisteredEdit'}};
      }
      console.error('Ошибка смены email',err.message);
    }
  }
  return {data:res};
}
