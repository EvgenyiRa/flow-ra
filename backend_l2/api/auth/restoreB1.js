'use strict';
const common=require('../../services/common.js'),
      {sessionRedis}=common,
      {activateSession}=require('../../forApi/userSessions.js'),
      {verifySignature}=require('../../forApi/sessionCrypto.js'),
      {normLang}=require('../../forApi/i18n.js');

//Восстановление сессии по криптографической подписи одноразового запроса (ECDSA P-256).
//Только для backend_l1 (проверка по b1Key). Привязка к IP не требуется: владение
//закрытым ключом доказывается подписью одноразового запроса конкретного соединения.
module.exports=async (keyAuth,challengePayload,signature,visContacts,pwaEndpoint,langIn,ip,userAgent,b1Key)=>{
  const result={res:false};
  if ((typeof keyAuth==='string') && (keyAuth.length>0) && (keyAuth.length<=200)
      && (typeof challengePayload==='string') && (challengePayload.length>0) && (challengePayload.length<=1024)
      && (typeof signature==='string') && (signature.length>=64) && (signature.length<=200)
      && (typeof visContacts==='boolean') && ((typeof pwaEndpoint==='string') || (pwaEndpoint===null))
      && (typeof ip==='string')
      && (typeof b1Key==='string') && (b1Key.length>0)) {
    try {
      if ((await sessionRedis(client=>client.get('b1Key')))!==b1Key) {
        result.authMessage='srv.authUnavailable';
        return result;
      }
      const user=await common.getUserRedis(keyAuth,true);
      if (user) {
        const obj=JSON.parse(user.json);
        if ((typeof obj?.pubKey==='string') && (verifySignature(obj.pubKey,challengePayload,signature))) {
          const current=await activateSession(keyAuth,obj,visContacts,pwaEndpoint,normLang(langIn),ip,userAgent);
          if (current) {
            const safeUser={...current};
            delete safeUser.pubKey;
            result.user=safeUser;
            result.res=true;
          }
        }
      }
    } catch (err) {
      result.authMessage='srv.authUnavailable';
      console.error('Ошибка сервиса при восстановлении сессии',err.message);
    }
  }
  return result;
};
