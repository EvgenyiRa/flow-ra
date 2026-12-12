'use strict';
const query = require('../../db_apis/query.js'),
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
          if ((pwdType) && (typeof login==='string') && (login.length>0) && (login.length<=200)) {
            const user=await common.getUserRedis(login,true);
            if (user) {
              const obj=JSON.parse(user.json);
              if (obj.ip===ip) {
                const rows=await query.find0({
                  params:[obj.authId,visContacts,pwaEndpoint,lang,login,obj.id],
                  sql:`UPDATE rep_users_auth a
                          SET state=true,updstate=CURRENT_TIMESTAMP,is_system=false,
                              vis_contacts=$2,pwa_endpoint=$3,lang=COALESCE($4,a.lang)
                         FROM rep_users u
                        WHERE a.id=$1 AND a.key_socket=$5 AND a.user_id=$6
                          AND u.user_id=a.user_id AND u.status=4
                    RETURNING u.fio,u.login,u.email,u.phone,u.hash,a.lang,
                              (SELECT json_agg(json_build_object('RIGHT_ID',r.rights_id,'RIGHT_NAME',r.name,'RIGHT_SYSNAME',r.sysname))
                                 FROM rep_users_rights ur
                                 JOIN rep_rights r ON r.rights_id=ur.right_id
                                WHERE ur.user_id=u.user_id) rights`
                });
                if (rows.length) {
                  const patch={
                    fio:rows[0].fio,
                    login:rows[0].login,
                    email:rows[0].email,
                    phone:rows[0].phone,
                    hash:rows[0].hash,
                    lang:rows[0].lang,
                    rights:rows[0].rights || false
                  };
                  if (await common.patchSession(login,patch)) {
                    result.user={...obj,...patch};
                    result.res=true;
                  }
                }
                else {
                  await require('../../services/redis.js').client.del('usr_'+login);
                }
              }
            }
          }
        }
      } catch (err) {
        if (pwd===true) {
          result.authMessage='srv.authUnavailable';
        }
        console.log(err);
      }
    }
    return result;
}
