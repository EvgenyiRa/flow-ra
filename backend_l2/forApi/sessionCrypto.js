'use strict';
const crypto=require('crypto');

//Формат подписываемого одноразового запроса восстановления сессии:
//привязан к конкретной сессии (keyAuth), соединению (connId), случайному nonce и окну времени (ts, exp).
const buildRestoreChallengePayload=({keyAuth,connId,nonce,ts,exp})=>
  `flow-ra-session-restore:v1\n${keyAuth}\n${connId}\n${nonce}\n${ts}\n${exp}`;

const normalizeBase64=(value)=>{
  const raw=String(value).trim().replace(/-/g,'+').replace(/_/g,'/');
  const pad=(4-(raw.length%4))%4;
  return raw+'='.repeat(pad);
};

//Проверка и нормализация открытого ключа ECDSA P-256 (SPKI DER base64).
//Возвращает {keyObj, normalized} или null при неверном формате/кривой.
const parsePubKey=(pubKeyIn)=>{
  if ((typeof pubKeyIn!=='string') || (pubKeyIn.length<80) || (pubKeyIn.length>256)) {
    return null;
  }
  const trimmed=pubKeyIn.trim();
  if (!/^[A-Za-z0-9+/=_-]+$/.test(trimmed)) {
    return null;
  }
  try {
    const der=Buffer.from(normalizeBase64(trimmed),'base64');
    if ((der.length<60) || (der.length>160)) {
      return null;
    }
    const keyObj=crypto.createPublicKey({key:der,format:'der',type:'spki'});
    if ((keyObj.asymmetricKeyType!=='ec') || (keyObj.asymmetricKeyDetails?.namedCurve!=='prime256v1')) {
      return null;
    }
    const normalized=keyObj.export({format:'der',type:'spki'}).toString('base64');
    return {keyObj,normalized};
  } catch (err) {
    return null;
  }
};

//Проверка цифровой подписи ECDSA P-256 (SHA-256, IEEE P1363 - формат Web Crypto API, ровно 64 байта).
const verifySignature=(pubKeyIn,payload,signatureIn)=>{
  if ((typeof payload!=='string') || (payload.length===0) || (payload.length>1024)) {
    return false;
  }
  if ((typeof signatureIn!=='string') || (signatureIn.length<64) || (signatureIn.length>200)) {
    return false;
  }
  const trimmedSig=signatureIn.trim();
  if (!/^[A-Za-z0-9+/=_-]+$/.test(trimmedSig)) {
    return false;
  }
  const parsed=parsePubKey(pubKeyIn);
  if (!parsed) {
    return false;
  }
  try {
    const sigBuf=Buffer.from(normalizeBase64(trimmedSig),'base64');
    //P-256 IEEE P1363: r (32 байта) || s (32 байта)
    if (sigBuf.length!==64) {
      return false;
    }
    return crypto.verify(
      'sha256',
      Buffer.from(payload,'utf8'),
      {key:parsed.keyObj,dsaEncoding:'ieee-p1363'},
      sigBuf
    );
  } catch (err) {
    return false;
  }
};

//Очистка строки User-Agent перед сохранением в БД
const cleanUserAgent=(ua)=>((typeof ua==='string')?(ua.trim().replace(/[\r\n\t]+/g,' ').substring(0,300) || null):null);

module.exports={
  buildRestoreChallengePayload,
  parsePubKey,
  verifySignature,
  cleanUserAgent
};
