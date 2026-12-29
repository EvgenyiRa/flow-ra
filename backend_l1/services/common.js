const {createHmac,timingSafeEqual}=require('node:crypto'),
      redis=require('./redis.js'),
      configs = require('../configs/configs.js');

//адрес без префикса ::ffff: (IPv4, принятый на IPv6-сокете)
const normIp=(ipIn)=>{
  const ip=String(ipIn || '').trim();
  return (ip.startsWith('::ffff:'))?ip.substring(7):ip;
}

//адрес внутренней сети (configs.webClientIP - начало адресов контейнеров/хостов микросервисов),
//кроме шлюза docker (...1): через него приходят соединения с проброшенных портов хоста
const isInternalIp=(ip)=>((ip.startsWith(configs.webClientIP)) && (ip!==`${configs.webClientIP}1`));

//прокси, которому верим в X-Forwarded-For: nginx на этом же хосте, во внутренней сети или из TRUSTED_PROXY_IPS
const isTrustedProxy=(ip)=>((ip==='127.0.0.1') || (ip==='::1') || (isInternalIp(ip))
  || (configs.trustedProxies.some(el=>((ip===el) || ((el.endsWith('.')) && (ip.startsWith(el)))))));

//IP клиента. X-Forwarded-For учитываем только от своего прокси: иначе любой, кто достучался до порта напрямую,
//подставил бы чужой адрес (обход блокировки входа по IP, привязки сессии к IP, доверия микросервисам).
//Берём последний адрес: его добавил наш прокси (первые мог прислать сам клиент)
module.exports.getIP=(req)=>{
  const peerIp=normIp(req.socket?.remoteAddress);
  if (isTrustedProxy(peerIp)) {
    const fwd=String(req.headers['x-forwarded-for'] || '').split(',').map(el=>el.trim()).filter(el=>el!=='');
    if (fwd.length>0) {
      return normIp(fwd[fwd.length-1]);
    }
  }
  return peerIp;
}

//соединение микросервиса (l2) с /gateway: напрямую (без прокси - нет X-Forwarded-For) из внутренней сети.
//Проверяется настоящий адрес соединения, а не заголовки
module.exports.isGatewayPeer=(req)=>{
  if (req.headers['x-forwarded-for']!==undefined) {
    return false;
  }
  return isInternalIp(normIp(req.socket?.remoteAddress));
}

//cookie с ключом сессии для скачивания файлов (/files/get, getphotouser, getphotogroup): <img>/<video>/<a> не передают
//заголовков, а в адресе ключ попадал в журналы, историю и пересланные ссылки. Ставит фронтенд (system.js setFilesKeyCookie),
const filesKeyCookie='fkey';

//значение cookie запроса; null - нет такой cookie
const getCookie=(req,name)=>{
  for (const item of String(req.headers?.cookie || '').split(';')) {
    const eq=item.indexOf('=');
    if ((eq>-1) && (item.substring(0,eq).trim()===name)) {
      try {
        return decodeURIComponent(item.substring(eq+1).trim());
      } catch (err) {
        return null;
      }
    }
  }
  return null;
}
module.exports.getCookie=getCookie;

// Отдельный секрет всех воркеров L1. После рестарта новое подтверждение выдаст authRes.
// При каждом запросе контроллер дополнительно проверяет действующую сессию и права.
const filesTag=(key)=>{
  const secret=process.env.L1_FILES_SECRET;
  if ((typeof secret!=='string') || (secret.length===0) || (typeof key!=='string') || (key.length===0)) {
    return null;
  }
  return createHmac('sha256',secret).update(key).digest('base64url');
};
module.exports.issueFilesKey=(key)=>{
  const tag=filesTag(key);
  return (tag)?`${key}.${tag}`:null;
};
module.exports.getFilesKey=(req)=>{
  const cookie=getCookie(req,filesKeyCookie);
  if ((!cookie) || (cookie.length>133)) {
    return null;
  }
  const split=cookie.lastIndexOf('.'),
        key=cookie.slice(0,split),
        tag=cookie.slice(split+1);
  if ((split<=0) || (split>=90) || (!/^[A-Za-z0-9_-]{43}$/.test(tag))) {
    return null;
  }
  const expected=filesTag(key);
  if ((!expected) || (expected.length!==tag.length)) {
    return null;
  }
  return (timingSafeEqual(Buffer.from(tag),Buffer.from(expected)))?key:null;
}

module.exports.checkRequired=(valueIn)=> {
  let prOk=true,
      value=valueIn;
  if (!!!valueIn) {
      prOk=false;
      value='';
  }
  else {
    if (typeof valueIn==='string') {
      value=valueIn.trim();
      if (value==='') {
          prOk=false;
      }
    }
  }
  return [prOk,value];
}

module.exports.getRandomInRange=(min, max)=> {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

module.exports.checkErr=async (ipInfo,ipMac,text)=>{
  let resultErrNum=0;
  if (!!ipInfo) {
    if (ipInfo[0]==='1') {
      resultErrNum=+ipInfo.substring(1);
    }
  }
  ++resultErrNum;
  //console.log('resultErrNum',resultErrNum);
  let result;
  if (resultErrNum>=configs.auth.maxCountErrAuth) {
    ipInfo='2';
    console.log(`User is blocked for ${configs.auth.countSecondBlock} seconds: ${text}`);
    result=true;
  }
  else {
    ipInfo=`1${resultErrNum}`;
    console.log('Auth user error: '+text);
    result=false;
  }
  await redis.client.set('ipinfo_'+ipMac,ipInfo, {EX:configs.auth.countSecondBlock});
  return result;
}

module.exports.setGetParams=(req)=>{
  try {
    const searcheTxt='/'+req.controller+'?',
          begPar=req.url.indexOf(searcheTxt);
    if (begPar>-1) {
      let params=req.url.substring(begPar+searcheTxt.length);    
      params=params.split('&');
      if (params.length>0) {
        req.params={};
        for (const el of params) {
          const oneEl=el.split('=');
          req.params[oneEl[0]]=decodeURIComponent(oneEl[1]);  
        }
      }
    }
  } catch (err) {
    console.log('err setGetParams',err);
  }
}

//0.1 мегабайт
const maxByteBufferLength=1024*1024*0.1;
module.exports.getParamsHttp=async (req)=>{
  try {
    const buffers = [];
    let byteLengthV=0;
    for await (const chunk of req) {
      byteLengthV+=chunk.length;
      buffers.push(chunk);
      //если больше
      if (byteLengthV > maxByteBufferLength) {
        console.log('Превышение максимального размера параметров '+req.ip);
        req.destroy();
        return false;
      }
    }
    //console.log('buffers',Buffer.concat(buffers).toString());
    if (buffers.length>0) {
      return JSON.parse(Buffer.concat(buffers).toString());
    }
  } catch (err) {
    console.error('Err getParamsHttp',err);
  }  
  return false;
}

//текст для пользователя - ключ frontend/src/messages.js (раздел srv.*), перевод делает фронтенд (i18n.js txs);
//параметры - JSON после "|": msg('srv.x',{n:3}) -> 'srv.x|{"n":3}'
module.exports.msg=(id,values)=>((values===undefined)?id:`${id}|${JSON.stringify(values)}`);

//текст push-уведомления (ключ push.* из messages.js и параметры): переводят Service Worker (public/sw.js) и ws.js
module.exports.pushTxt=(k,v)=>((v===undefined)?{k}:{k,v});

//язык интерфейса из запроса браузера: код языка (ru, en, zh-TW...) или null; поддерживается ли он - решает l2 (forApi/langRules.js)
module.exports.normLang=(lang)=>(((typeof lang==='string') && (/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(lang)))?lang:null);

module.exports.secondstotime=(secs)=>
{
  var t = new Date(1970,0,1);
  t.setSeconds(secs);
  var s = t.toTimeString().substr(0,8);
  if(secs > 86399)
      s = Math.floor((t - Date.parse("1/1/70")) / 3600000) + s.substr(2);         
  return s;
}
