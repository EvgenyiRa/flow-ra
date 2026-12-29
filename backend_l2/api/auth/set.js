'use strict';
const query = require('../../db_apis/query.js'),
      auth2fa = require('../../forApi/auth2fa.js'),
      authLdap = require('../../forApi/authLdap.js'),
      checkPwd = require('../../forApi/checkPwd.js'),
      {normLang} = require('../../forApi/i18n.js');

//вход по логину/паролю (pwd - строка): при верном пароле сессия НЕ создаётся - на email уходит код
//(двухфакторная аутентификация, завершение входа - auth.set2faB1 по token из результата);
//включен LDAP (configs.ldap, forApi/authLdap.js) - пароль проверяет домен, сессия создаётся сразу с привязкой к pubKey;
//восстановление сессии выполняется только через криптографический challenge-response (auth.restoreB1).
//langIn - язык интерфейса (сессия rep_users_auth.lang, язык письма с кодом)
module.exports=async (login,pwd,visContacts,pwaEndpoint,langIn,ip,keySocket,pubKey,userAgent)=> {
    const lang=normLang(langIn);
    const result={res:false};
    if ((typeof login==='string') && (typeof pwd==='string')
        && (typeof visContacts==='boolean') && ((typeof pwaEndpoint==='string') || (pwaEndpoint===null))
        && (typeof keySocket==='string')) {
      try {
        login=login.trim();
        if ((login.length>0) && (authLdap.isOn())) {
          //вход по корпоративной учетной записи: пользователь создаётся/обновляется по данным домена
          return await authLdap.login(login,pwd,visContacts,pwaEndpoint,lang,ip,keySocket,pubKey,userAgent);
        }
        if (login.length>0) {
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
            if (checkPwd(pwd,rows[0]['PASSWORD'])) {
              //пароль верен - код подтверждения на email, вход завершится после его ввода (auth.set2faB1)
              return await auth2fa.create(rows[0],lang);
            }
          }
        }
      } catch (err) {
        result.authMessage='srv.authUnavailable';
        console.error('Ошибка сервиса при входе',err.message);
      }
    }
    return result;
}
