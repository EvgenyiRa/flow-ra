'use strict';
const net = require('net'),
      query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs = require('../../configs/configs.js');

//порты внутренних сервисов инфраструктуры, куда push-уведомления никогда не должны обращаться
const blockedPushPorts=new Set([22,25,389,636,1025,3000,3778,5432,5435,6379,7777,7778,7779,7900,8025]);

const isBlockedPushIp=(ip,isDev)=>{
  let addr=String(ip || '').trim().toLowerCase();
  if (addr.startsWith('::ffff:')) {
    const v4=addr.slice(7);
    if (net.isIP(v4)===4) {
      addr=v4;
    }
  }
  const ver=net.isIP(addr);
  if (ver===4) {
    const [a,b]=addr.split('.').map(Number);
    //loopback, 0.0.0.0/8, link-local (cloud metadata 169.254.169.254), multicast/reserved запрещены всегда
    if ((a===0) || (a===127) || ((a===169) && (b===254)) || (a>=224)) {
      return true;
    }
    //в prod дополнительно запрещены приватные сети RFC1918 и CGNAT (в dev разрешён контейнер playwright 172.18.0.11)
    if (!isDev) {
      if ((a===10) || ((a===172) && (b>=16) && (b<=31)) || ((a===192) && (b===168)) || ((a===100) && (b>=64) && (b<=127))) {
        return true;
      }
    }
    return false;
  }
  if (ver===6) {
    if ((addr==='::') || (addr==='::1') || (/^fe[89ab][0-9a-f]:/i.test(addr)) || (addr.startsWith('ff'))) {
      return true;
    }
    if ((!isDev) && (/^f[cd][0-9a-f]{2}:/i.test(addr))) {
      return true;
    }
    return false;
  }
  return true;
};

const isAllowedPushUrl=(url,isDev)=>{
  if ((url.username!=='') || (url.password!=='')) {
    return false;
  }
  if ((url.protocol!=='https:') && (!((url.protocol==='http:') && (isDev)))) {
    return false;
  }
  if (url.port!=='') {
    const portNum=+url.port;
    if ((!Number.isInteger(portNum)) || (portNum<1) || (portNum>65535) || (blockedPushPorts.has(portNum))) {
      return false;
    }
  }
  const host=url.hostname.replace(/^\[|\]$/g,'').toLowerCase();
  if ((host==='') || (host==='localhost') || (host.endsWith('.localhost')) || (host.endsWith('.local')) || (host.endsWith('.internal'))) {
    return false;
  }
  const ipVer=net.isIP(host);
  if (ipVer!==0) {
    return !isBlockedPushIp(host,isDev);
  }
  //запрещаем короткие внутренние имена Docker-контейнеров без домена (files, d-redis, d-pg, backend_l1 и т.д.)
  if (!host.includes('.')) {
    return false;
  }
  return true;
};

//подписка браузера (PushSubscription.toJSON) -> только нужные web-push поля или null.
//На endpoint backend_l1 сам отправляет запросы (web-push), поэтому это должен быть адрес push-сервиса:
//произвольный адрес (http://files:3778/..., адреса внутренней сети) превращал бы сервер в прокси (SSRF).
//Только https; http - лишь при APPLICATION_ENV=dev (mock push server в e2e-тестах)
const getSubscription=(s)=>{
  if ((typeof s!=='object') || (s===null) || (typeof s.endpoint!=='string') || (s.endpoint.length>2048)
      || (typeof s.keys!=='object') || (s.keys===null)
      || (typeof s.keys.p256dh!=='string') || (s.keys.p256dh.length>200)
      || (typeof s.keys.auth!=='string') || (s.keys.auth.length>100)) {
    return null;
  }
  let url;
  try {
    url=new URL(s.endpoint);
  } catch (err) {
    return null;
  }
  if (!isAllowedPushUrl(url,configs.app_env==='dev')) {
    return null;
  }
  return {
    endpoint:s.endpoint,
    expirationTime:(typeof s.expirationTime==='number')?s.expirationTime:null,
    keys:{
      p256dh:s.keys.p256dh,
      auth:s.keys.auth
    }
  };
}

module.exports=async (subscriptionsIn,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpected'};
    const subscriptions=getSubscription(subscriptionsIn);
    if (subscriptions===null) {
      return {err:'srv.badPushSubscription'};
    }
    if (typeof authKey==='string') {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[subscriptions.endpoint,subscriptions],
            sql:`INSERT INTO rep_users_pwa_subscriptions (endpoint, user_id, subscription)
                 VALUES ($1, ${userObj.id}, $2)
                     ON CONFLICT (endpoint)
                     DO UPDATE SET subscription = $2, user_id=${userObj.id}, updated_at = CURRENT_TIMESTAMP`
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result={ok:true};
        }
      } catch (err) {
        console.log('err chat.setPwaSubscriptionUser',err);
      }
    }
    return result;
}
