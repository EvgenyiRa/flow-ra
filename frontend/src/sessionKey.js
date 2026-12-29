//Криптографическая привязка сессии к браузеру (Web Crypto API, ECDSA P-256 + IndexedDB).
//Закрытый ключ создаётся с extractable: false и хранится только в IndexedDB браузера.
const DB_NAME='flow-ra-session',
      DB_VERSION=1,
      STORE_NAME='keys',
      KEY_ALGO={name:'ECDSA',namedCurve:'P-256'},
      SIGN_ALGO={name:'ECDSA',hash:'SHA-256'};

const bytesToBase64=(bytes)=>{
  let binary='';
  for (let i=0;i<bytes.length;i++) {
    binary+=String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
};

const bytesToBase64Url=(bytes)=>bytesToBase64(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');

export const isSessionCryptoSupported=()=>Boolean(
  (typeof window!=='undefined') &&
  (typeof window.crypto?.subtle?.generateKey==='function') &&
  (typeof window.crypto?.subtle?.sign==='function') &&
  (typeof window.crypto?.subtle?.exportKey==='function') &&
  (typeof window.indexedDB!=='undefined')
);

const openDb=()=>new Promise((resolve,reject)=>{
  if (typeof window?.indexedDB==='undefined') {
    reject(new Error('IndexedDB недоступен'));
    return;
  }
  const req=window.indexedDB.open(DB_NAME,DB_VERSION);
  req.onupgradeneeded=()=>{
    const db=req.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME,{keyPath:'id'});
    }
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error || new Error('Ошибка открытия IndexedDB'));
});

//Каноническая строка подписи одноразового запроса (совпадает с backend_l1 и backend_l2)
export const buildRestoreChallengePayload=({keyAuth,connId,nonce,ts,exp})=>
  `flow-ra-session-restore:v1\n${keyAuth}\n${connId}\n${nonce}\n${ts}\n${exp}`;

//Генерация пары ключей ECDSA P-256: закрытый ключ неэкспортируемый (extractable: false)
export const generateSessionKeyPair=async ()=>{
  if (!isSessionCryptoSupported()) {
    throw new Error('Web Crypto API недоступен');
  }
  const keyPair=await window.crypto.subtle.generateKey(KEY_ALGO,false,['sign','verify']);
  const spki=await window.crypto.subtle.exportKey('spki',keyPair.publicKey);
  return {
    privateKey:keyPair.privateKey,
    pubKey:bytesToBase64(new Uint8Array(spki))
  };
};

//Сохранение неэкспортируемого закрытого ключа в IndexedDB с привязкой к keyAuth;
//старые ключи предыдущих сессий этого профиля удаляются
export const saveSessionPrivateKey=async (keyAuth,privateKey)=>{
  if ((typeof keyAuth!=='string') || (keyAuth.length===0) || (!privateKey)) {
    throw new Error('Некорректные параметры ключа сессии');
  }
  const db=await openDb();
  try {
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(STORE_NAME,'readwrite');
      const store=tx.objectStore(STORE_NAME);
      store.clear();
      store.put({id:keyAuth,privateKey,createdAt:Date.now()});
      tx.oncomplete=()=>resolve();
      tx.onerror=()=>reject(tx.error || new Error('Ошибка записи ключа сессии'));
      tx.onabort=()=>reject(tx.error || new Error('Транзакция записи ключа отменена'));
    });
  } finally {
    db.close();
  }
};

export const getSessionPrivateKey=async (keyAuth)=>{
  if ((typeof keyAuth!=='string') || (keyAuth.length===0) || (!isSessionCryptoSupported())) {
    return null;
  }
  try {
    const db=await openDb();
    try {
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction(STORE_NAME,'readonly');
        const req=tx.objectStore(STORE_NAME).get(keyAuth);
        req.onsuccess=()=>resolve(req.result?.privateKey || null);
        req.onerror=()=>reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch (err) {
    console.warn('Не удалось прочитать ключ сессии из IndexedDB',err);
    return null;
  }
};

export const hasSessionPrivateKey=async (keyAuth)=>Boolean(await getSessionPrivateKey(keyAuth));

export const clearSessionKeys=async ()=>{
  if (typeof window?.indexedDB==='undefined') {
    return;
  }
  try {
    const db=await openDb();
    try {
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(STORE_NAME,'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete=()=>resolve();
        tx.onerror=()=>reject(tx.error);
        tx.onabort=()=>resolve();
      });
    } finally {
      db.close();
    }
  } catch (err) {
    console.warn('Не удалось очистить ключи сессии в IndexedDB',err);
  }
};

//Подписание одноразового запроса сервера закрытым ключом из IndexedDB
export const signRestoreChallenge=async (keyAuth,challenge)=>{
  if ((typeof keyAuth!=='string') || (typeof challenge!=='object') || (challenge===null)
      || (challenge.keyAuth!==keyAuth)
      || (typeof challenge.connId!=='string') || (typeof challenge.nonce!=='string')
      || (typeof challenge.ts!=='number') || (typeof challenge.exp!=='number')) {
    return null;
  }
  const privateKey=await getSessionPrivateKey(keyAuth);
  if (!privateKey) {
    return null;
  }
  try {
    const payload=buildRestoreChallengePayload(challenge);
    const data=new TextEncoder().encode(payload);
    const sigBuf=await window.crypto.subtle.sign(SIGN_ALGO,privateKey,data);
    return bytesToBase64Url(new Uint8Array(sigBuf));
  } catch (err) {
    console.warn('Ошибка подписания запроса восстановления сессии',err);
    return null;
  }
};
