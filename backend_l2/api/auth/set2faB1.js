'use strict';
const {sessionRedis}=require('../../services/common.js'),
      auth2fa=require('../../forApi/auth2fa.js'),
      {parsePubKey}=require('../../forApi/sessionCrypto.js'),
      {normLang,msg}=require('../../forApi/i18n.js');

//второй шаг входа (двухфакторная аутентификация): проверка кода из email по token из auth.set.
//только для backend_l1 (проверка по b1Key): браузер присылает код и pubKey в сообщении auth, а не вызовом метода
module.exports=async (token,code,visContacts,pwaEndpoint,langIn,ip,keySocket,pubKey,userAgent,b1Key)=> {
  const unavailable={res:false,twoFactorStep:true,message:'srv.authUnavailable'};
  const result={
    res:false,
    twoFactorStep:true,
    twoFactorExpired:true,
    message:'srv.codeCheckError'
  };
  if ((typeof token==='string') && (/^[0-9a-f]{32}$/.test(token)) && (typeof code==='string')
      && (typeof visContacts==='boolean') && ((typeof pwaEndpoint==='string') || (pwaEndpoint===null))
      && (typeof ip==='string') && (typeof keySocket==='string') && (keySocket.length>0)
      && (!!parsePubKey(pubKey))
      && (typeof b1Key==='string') && (b1Key.length>0)) {
    try {
      //ключ, который backend_l1 сохраняет в redis при запуске
      if ((await sessionRedis(client=>client.get('b1Key')))!==b1Key) {
        return unavailable;
      }
      const resCheck=await auth2fa.check(token,code.trim().substring(0,32));
      if (resCheck.state==='ok') {
        const user=await auth2fa.finish(resCheck.userId,ip,visContacts,pwaEndpoint,normLang(langIn),keySocket,resCheck.version,pubKey,userAgent);
        if (user!==false) {
          const safeUser={...user};
          delete safeUser.pubKey;
          return {res:true,user:safeUser};
        }
        result.message='srv.accountNotFound';
      }
      else if (resCheck.state==='wrong') {
        //код остаётся действующим - окно ввода кода не закрывается
        return {
          res:false,
          twoFactorStep:true,
          twoFactor:{token,triesLeft:resCheck.triesLeft},
          message:msg('srv.wrongCodeTries',{n:resCheck.triesLeft})
        };
      }
      else if (resCheck.state==='tries') {
        result.message='srv.codeTriesExceeded';
      }
      else {
        result.message='srv.codeExpired';
      }
    } catch (err) {
      console.error('Ошибка сервиса при подтверждении входа',err.message);
      return unavailable;
    }
  }
  return result;
}
