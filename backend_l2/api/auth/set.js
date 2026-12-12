'use strict';
const query = require('../../db_apis/query.js'),
      configs = require('../../configs/configs.js'),
      redis=require('../../services/redis.js'),
      common = require('../../services/common.js'),
      auth2fa = require('../../forApi/auth2fa.js'),
      authLdap = require('../../forApi/authLdap.js'),
      checkPwd = require('../../forApi/checkPwd.js'),
      {normLang} = require('../../forApi/i18n.js');

//вход по логину/паролю (pwd - строка): при верном пароле сессия НЕ создаётся - на email уходит код
//(двухфакторная аутентификация, завершение входа - auth.set2faB1 по token из результата);
//включен LDAP (configs.ldap, forApi/authLdap.js) - пароль проверяет домен, сессия создаётся сразу, без кода;
//восстановление сессии по ключу (login - keyAuth, pwd - boolean) - без кода.
//langIn - язык интерфейса (сессия rep_users_auth.lang, язык письма с кодом)
module.exports=async (login,pwd,visContacts,pwaEndpoint,langIn,ip,keySocket)=> {
    const lang=normLang(langIn);
    //console.log('login,pwd,ip',login,pwd, ip);
    const result={res:false},
          pwdType=typeof pwd,
          loginType=typeof login,
          keySocketType=typeof keySocket;
    if (((loginType==='string') && (pwdType==='string') 
          && (typeof visContacts==='boolean') && ((typeof pwaEndpoint==='string') || (pwaEndpoint===null))
          && (keySocketType==='string')) ||
        ((loginType==='string') && (pwdType==='boolean'))) {
      try {
        if (pwdType==='string') {
          login=login.trim();
        }  
        if ((pwdType==='string') && (login.length>0) && (authLdap.isOn())) {
          //вход по корпоративной учетной записи: пользователь создаётся/обновляется по данным домена
          return await authLdap.login(login,pwd,visContacts,pwaEndpoint,lang,ip,keySocket);
        }
        if ((pwdType==='string') && (login.length>0)) {
          const context = {
            params:[
              pwaEndpoint,
              login,
              login.toLowerCase()
            ],
            sql:`${auth2fa.userSelectSql}
                   WHERE (r.LOGIN=$2 OR r.EMAIL=$3)
                     and status in (1,4) /*Ожидание подтверждения email','Активен*/
                   ORDER BY case when r.status=4 then 0
                              else 1
                            end,
                            r.USER_ID`
          }
          const rows = await query.find0(
            context            
          );
          if (rows.length>0) {
            if (rows[0]['status']!==4) {
              result.status=rows[0]['status'];
              result.message='srv.emailNotConfirmed';
              return result;
            }
            //console.log('rows',rows);
            if (checkPwd(pwd,rows[0]['PASSWORD'])) {
              //пароль верен - код подтверждения на email, вход завершится после его ввода (auth.set2faB1)
              return await auth2fa.create(rows[0],lang);
            }
          }
        }
        else if (pwdType==='boolean') {
          if (pwdType) {
            const user=await common.getUserRedis(login);
            if (typeof user!=='boolean') {
                const userObj=JSON.parse(user.json);
                if (userObj.ip===ip) {
                  //проверяем актуальный статус пользователя и его права в БД (блокировка/удаление/снятие прав)
                  const rowsU=await query.find0({
                    params:[userObj.id],
                    sql:`SELECT fio, login, email, phone, status, hash
                           FROM rep_users
                          WHERE user_id=$1`
                  });
                  if ((rowsU.length===0) || (+rowsU[0].status!==4)) {
                    await redis.client.del('usr_'+login);
                    return result;
                  }
                  const rowsR=await query.find0({
                    params:[userObj.id],
                    sql:`SELECT ur.right_id "RIGHT_ID",
                                r.name "RIGHT_NAME",
                                r.sysname "RIGHT_SYSNAME"
                           FROM rep_users_rights ur
                           JOIN rep_rights r
                             ON r.rights_id=ur.right_id
                          WHERE ur.user_id=$1`
                  });
                  userObj.fio=rowsU[0].fio;
                  userObj.login=rowsU[0].login;
                  userObj.email=rowsU[0].email;
                  userObj.phone=rowsU[0].phone;
                  userObj.hash=rowsU[0].hash;
                  userObj.rights=(rowsR.length>0)?rowsR:false;
                  if (lang!==null) {
                    userObj.lang=lang;
                  }
                  result.res=true;
                  result.user=userObj;
                  //await redis.client.set('usrk_'+login, 1,{EX : configs.redis.ex});
                  await query.find0({
                    params:[userObj.authId,visContacts,pwaEndpoint,lang],
                    sql:`UPDATE rep_users_auth 
                            SET state=true,
                                updstate=CURRENT_TIMESTAMP,
                                is_system=false,
                                vis_contacts=$2, 
                                pwa_endpoint=$3,
                                lang=COALESCE($4,lang)
                          WHERE id=$1`
                  });
                  //await redis.client.del('usr_'+login);
                  await redis.client.set('usr_'+login, JSON.stringify(userObj),{EX : configs.redis.ex});
                }
            }
          }
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
