'use strict';
const execquery = require('../../../../db_apis/execquery.js'),
      query = require('../../../../db_apis/query.js'),
      workParams = require('../../../../forApi/workParams.js'),
      common = require('../../../../services/common.js'),
      redis = require('../../../../services/redis.js'),
      getHashPwd = require('../../../../forApi/getHashPwd.js'),
      checkCountEmail = require('../../../../forApi/checkCountEmail.js'),
      sendCodeEmail = require('../../../../forApi/sendCodeEmail.js'),
      commonWorkUsers = require('../../../../forApi/commonWorkUsers.js'),
      authLdap = require('../../../../forApi/authLdap.js'),
      database=require('../../../../services/database.js'),
      {revokeInTransaction,finishRevocation,syncUserSessionsRedis} = require('../../../../forApi/userSessions.js'),
      configs=require('../../../../configs/configs.js'),
      randomBytes=require('crypto').randomBytes,
      {msg,normLang}=require('../../../../forApi/i18n.js'),
      maxSecEmailConfirm=commonWorkUsers.maxSecEmailConfirm;

module.exports=async (params,authKey,...others)=> {
    /*console.log('valId',valId);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpected'},
        msgErrParams='srv.paramsError';
    //язык письма с кодом подтверждения (регистрация на странице входа)
    const lang=normLang(params?.lang);
    if ((typeof params==='object')  & (typeof authKey==='string')) {
      try {
        var user=false,
            isIp=false;
        if ((params.hasOwnProperty('ip')) && (authKey==='ip') && (others.length===0))  {
          isIp=true;
          //вход через домен: самостоятельная регистрация не нужна (пользователь создаётся при первом входе)
          if (authLdap.isOn()) {
            return {err:authLdap.offMessage};
          }
        }
        else {
          user=await common.getUserRedis(authKey);
        }    
        if (((user!==false) && (others.length===0)) || (isIp)) {
          //data.city=user.city;
          let userInfo;
          if (!isIp) {
            userInfo=JSON.parse(user.json);
            if (!common.getCheckRight('Admin',userInfo.rights)) {
              return result;
            }
          }
          var validParamsKeys=['typeAction','fio','login','password','email'];
          if (!isIp) {
            validParamsKeys.push('phone','birthday','sex','status');  
          }
          //символы ФИО - по языку интерфейса: регистрации (params.lang) или сессии администратора
          var validParams=workParams.getParamsCheck(validParamsKeys,(isIp)?lang:normLang(userInfo?.lang));
          if (isIp) {
            validParams.typeAction.array=['add'];
          }
          if (params.typeAction==='add') {
            validParams.password.valueMissing=true;
          }
          else {
            validParams.user_id=workParams.getParamsCheck('user_id');  
          }            
          var resCheckParams=workParams.check(params,validParams);
          if ((!resCheckParams.prOk) || ((typeof resCheckParams.val.password==='string') && (params.password!==resCheckParams.val.password))) {
            return {err:msgErrParams};
          }
          if (isIp) {
            const limitError=await checkCountEmail(resCheckParams.val.email);
            if (limitError) {
              return {err:limitError};
            }
            resCheckParams.val.status=1;
            resCheckParams.val.birthday=null;
            resCheckParams.val.sex=null;
            resCheckParams.val.phone=null;
          }
          var data;
          resCheckParams.val.email=resCheckParams.val.email.toLowerCase();
          if (configs.database.dbtype!=='pg') {
            data={exec_params_in:resCheckParams.val};
          }          
          let userId;
          if (configs.database.dbtype==='pg') {
            const maxCountLogin=3;
            let paramsCheck=[resCheckParams.val.email];
            if (resCheckParams.val.typeAction==='edit') {
              paramsCheck.push(resCheckParams.val.user_id); 
            }
            const countEmail=(await query.find0({
              sql: `Select status 
                      from REP_USERS 
                    where lower(email)=lower($1)${(resCheckParams.val.typeAction==='edit')?' and user_id!=$2':''} 
                    order by user_id Desc`,
              params:paramsCheck
            }));
            if ((countEmail.length>maxCountLogin) && (resCheckParams.val.typeAction==='add')) {
              return {err:msg('srv.regEmailLimit',{n:maxCountLogin})};
            }
            else if (countEmail.length>0) {
              if (countEmail.some(item => item.status === 4)) {
                return {err:(resCheckParams.val.typeAction==='add')?'srv.emailRegistered':'srv.emailRegisteredEdit'};  
              } 
            }
            paramsCheck=[resCheckParams.val.login];
            if (resCheckParams.val.typeAction==='edit') {
              paramsCheck.push(resCheckParams.val.user_id); 
            }
            const countLogin=(await query.find0({
              sql: `Select status 
                      from REP_USERS 
                    where lower(login)=lower($1)${(resCheckParams.val.typeAction==='edit')?' and user_id!=$2':''} 
                    order by user_id Desc`,
              params:paramsCheck
            }));
            if ((countLogin.length>maxCountLogin) && (resCheckParams.val.typeAction==='add')) {
              return {err:msg('srv.regLoginLimit',{n:maxCountLogin})};
            }
            else if (countLogin.length>0) {
              if (countLogin.some(item => item.status === 4)) {
                return {err:'srv.loginRegistered'};  
              } 
            }
          }
          if (resCheckParams.val.typeAction==='add') { 
            const response=getHashPwd(resCheckParams.val.password);
            resCheckParams.val.password = response.hash;
            if (configs.database.dbtype!=='pg') {
              data.exec_params_in.password=response.hash  
            }           
            if (configs.database.dbtype==='mssql') {
              data.execsql=`BEGIN
                              INSERT INTO REP_USERS (FIO, LOGIN, PASSWORD, EMAIL, PHONE, STATUS)
                                    VALUES (@fio, @login, @password, @email, @phone, 1);
                              SELECT @user_id = SCOPE_IDENTITY();
                            END;`;
            }
            else if (configs.database.dbtype==='ora') {
              data.execsql=`INSERT INTO REP_USERS (USER_ID, FIO, LOGIN, PASSWORD, EMAIL, PHONE, STATUS)
                            VALUES (REP_USERS_ID_SQ.NEXTVAL, :fio, :login, :password, :email, :phone, 1)
                         RETURNING USER_ID INTO :user_id`;              
            }
            else if (configs.database.dbtype==='pg') {              
              userId=(await query.find0({sql: `Select NEXTVAL('REP_USERS_ID_SQ') id`}))[0].id;
              const hash=randomBytes(64).toString('hex');
              data={
                sql:`WITH ruIns AS (
                        INSERT INTO rep_users (user_id, fio, login, password, email, phone, birthday, sex, status, hash)
                             VALUES (${userId},$1, $2, $3, $4, $5, $6, $7, $8, '${hash}')
                          RETURNING fio, login, email, phone, birthday, sex, status, password
                      )
                        INSERT INTO rep_users_logs(user_id, action, params_new, ip, user_id_changer, insdate, tab_name)                            
                          SELECT ${userId},
                                 'add', 
                                 to_jsonb(i),
                                 $9,
                                 $10,
                                 CURRENT_TIMESTAMP,
                                 'rep_users'
                          FROM ruIns i`,
                params:[
                  resCheckParams.val.fio, 
                  resCheckParams.val.login, 
                  resCheckParams.val.password,
                  resCheckParams.val.email, 
                  resCheckParams.val.phone, 
                  resCheckParams.val.birthday, 
                  resCheckParams.val.sex, 
                  resCheckParams.val.status,
                  (isIp)?params.ip:null,
                  (isIp)?userId:userInfo.id,
                ],
                isManualCommit:true
              }              
            }        
            if (configs.database.dbtype==='ora') {
              data.exec_params_out=[
                {name:'user_id',type:'number'}
              ];
            }                        
          }
          else if (resCheckParams.val.typeAction==='edit') {
            userId=resCheckParams.val.user_id;
            if (typeof resCheckParams.val['password']==='string') {
              const response=getHashPwd(resCheckParams.val.password);
              resCheckParams.val.password = response.hash;
            }
            else {
              resCheckParams.val.password = null;  
            }
            if (configs.database.dbtype!=='pg') {
              data.exec_params_in['password']=resCheckParams.val.password;
              data.execsql=` UPDATE REP_USERS
                                SET FIO=:fio,
                                    LOGIN=:login,
                                    PASSWORD=COALESCE(:password,PASSWORD),
                                    EMAIL=:email,
                                    PHONE=:phone
                              WHERE USER_ID=:user_id`;
            }
            else {
              data={
                sql:`WITH ruOld AS (
                        SELECT fio, login, email, phone, birthday, sex,status${(resCheckParams.val.password!==null)?`, password`:''}
                          FROM REP_USERS
                         WHERE USER_ID=$10
                      ),
                      ruUpd AS (
                        UPDATE rep_users 
                           SET fio=$1, 
                                login=$2, 
                                password=COALESCE($3,password), 
                                email=$4, 
                                phone=$5, 
                                birthday=$6, 
                                sex=$7, 
                                status=$8
                         WHERE USER_ID=$10     
                        RETURNING fio, login, email, phone, birthday, sex, status${(resCheckParams.val.password!==null)?`, password`:''}
                      )
                      INSERT INTO rep_users_logs(user_id, action, params_new, params_old, user_id_changer, insdate, tab_name)                            
                           SELECT $10,
                                  'upd', 
                                  to_jsonb(n),
                                  to_jsonb(o),
                                  $9,
                                  CURRENT_TIMESTAMP,
                                  'rep_users'
                            FROM ruUpd n
                            JOIN ruOld o ON 1=1`,
                params:[
                  resCheckParams.val.fio, 
                  resCheckParams.val.login, 
                  resCheckParams.val.password,
                  resCheckParams.val.email, 
                  resCheckParams.val.phone, 
                  resCheckParams.val.birthday, 
                  resCheckParams.val.sex, 
                  resCheckParams.val.status,
                  userInfo.id,
                  resCheckParams.val.user_id
                ]
              }
            }
          }            
          if (['mysql'].indexOf(configs.database.dbtype)>-1) {
            const dataNew={
              sql:data.execsql
            }
            common.setParamsForSQL(data.exec_params_in,dataNew);
            data={execsql:[dataNew]};            
          }
          else if ((configs.database.dbtype!=='pg') && (resCheckParams.val.typeAction==='edit')) {
            common.setParamsForSQL(params,context);  
          }
          if (configs.database.dbtype!=='pg') {
            common.setParamsForSQL(params,context);
            result = await execquery.find(data);  
          }
          else if ((resCheckParams.val.typeAction==='edit') && ((resCheckParams.val.status!==4) || (resCheckParams.val.password!==null))) {
            const revoked=await database.transaction(async (conn)=>{
              await conn.query(data.sql,data.params);
              return revokeInTransaction(conn,userId);
            });
            await finishRevocation(revoked);
            return {res:'ok'};
          }
          else {
            result = await query.find(data);
          }          
          if (resCheckParams.val.typeAction==='add') {
            if (configs.database.dbtype==='mysql') {
              result={user_id:result[0].rows[0].user_id};
            }
            else if (configs.database.dbtype==='pg') {
              if (!isIp) {
                await result.manualCommit();
                return {user_id:userId};
              }
              const email=resCheckParams.val.email,
                    actCode=randomBytes(3).toString('hex');
              try {
                if (!(await sendCodeEmail(email,actCode,lang))) {
                  await result.manualRollback();
                  return {err:msg('srv.regEmailFailed',{email})};
                }
                await result.manualCommit(conn=>conn.query(
                  `INSERT INTO rep_users_email(user_id,email,code,ip,insdate,purpose)
                   VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP,'register')`,
                  [userId,email,actCode,params.ip]
                ));
              } catch (err) {
                await result.manualRollback();
                console.error('Ошибка сохранения регистрации',err.message);
                return {err:'srv.regEmailSaveFailed'};
              }
              //Сбой кэша повторной отправки не отменяет уже подтверждённую запись.
              await redis.client.set('regcheck:register:'+email,String(userId),{EX:maxSecEmailConfirm*10})
                .catch(err=>console.error('Ошибка разрешения повторной отправки',err.message));
              return {user_id:-7,maxSecEmailConfirm};
            }
            else if (configs.database.dbtype==='ora') {
              result={user_id:result.execout.user_id};              
            }
          }
          else {
            if (configs.database.dbtype==='pg') {
              await syncUserSessionsRedis(userId,{
                fio:resCheckParams.val.fio,
                login:resCheckParams.val.login,
                email:resCheckParams.val.email,
                phone:resCheckParams.val.phone,
                birthday:resCheckParams.val.birthday,
                sex:resCheckParams.val.sex
              });
            }
            result={res:'ok'}; 
          }
          //console.log('context',context);
          //common.setParamsForSQL(params,context);
        }
      } catch (err) {
        console.error('Ошибка сохранения пользователя',err.message);
        return {err:'srv.unexpected'};
      }
    }
    else {
      return {err:msgErrParams};
    }
    return result;
}
