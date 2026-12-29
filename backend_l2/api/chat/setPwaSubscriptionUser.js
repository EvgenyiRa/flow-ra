'use strict';
const net = require('net'),
      query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs = require('../../configs/configs.js');

//порты внутренних сервисов инфраструктуры, куда push-уведомления никогда не должны обращаться
const blockedPushPorts=new Set([22,25,389,636,1025,3000,3778,5432,5435,6379,7777,7778,7779,7900,8025]);

//Проверка двоичного адреса. Разрешаем только глобальные IPv6, включая проверку DNS при отправке.
const nonPublicV4=new net.BlockList(),
      globalV6=new net.BlockList(),
      reservedV6=new net.BlockList();
for (const [base,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
  ['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],
  ['203.0.113.0',24],['224.0.0.0',3]
]) {
  nonPublicV4.addSubnet(base,bits,'ipv4');
}
globalV6.addSubnet('2000::',3,'ipv6');
reservedV6.addSubnet('2001::',23,'ipv6');
reservedV6.addSubnet('2001:db8::',32,'ipv6');
reservedV6.addSubnet('2002::',16,'ipv6');
reservedV6.addSubnet('3fff::',20,'ipv6');
const isBlockedPushIp=(addr)=>{
  if (net.isIP(addr)===4) {
    return nonPublicV4.check(addr,'ipv4');
  }
  return ((net.isIP(addr)!==6) || (!globalV6.check(addr,'ipv6')) || (reservedV6.check(addr,'ipv6')));
};

//Единственное HTTP-исключение — тестовый сервер из run_pw.sh с фиксированным IP.
const mockPush=(url,isDev)=>((isDev) && (url.protocol==='http:') &&
  (['flow-ra_playwright','172.18.0.11'].includes(url.hostname)) &&
  (+url.port>1024) && (!blockedPushPorts.has(+url.port)) && (/^\/push\/\d+$/.test(url.pathname)));

const isAllowedPushUrl=(url,isDev)=>{
  if ((url.username!=='') || (url.password!=='')) {
    return false;
  }
  if (mockPush(url,isDev)) {
    return true;
  }
  if (url.protocol!=='https:') {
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
    return !isBlockedPushIp(host);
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
            params:[subscriptions.endpoint,subscriptions,userObj.authId,authKey],
            sql:`WITH active AS (
                     UPDATE rep_users_auth a SET pwa_endpoint=$1
                      WHERE a.id=$3 AND a.key_socket=$4 AND a.user_id=${userObj.id}
                        AND a.expires_at>CURRENT_TIMESTAMP
                      RETURNING a.user_id,a.pwa_endpoint
                   )
                   INSERT INTO rep_users_pwa_subscriptions (endpoint, user_id, subscription)
                   SELECT pwa_endpoint,user_id,$2 FROM active
                     ON CONFLICT (endpoint)
                     DO UPDATE SET subscription = $2, user_id=${userObj.id}, updated_at = CURRENT_TIMESTAMP RETURNING user_id`
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result={ok:(resultDB.length===1)};
        }
      } catch (err) {
        console.log('err chat.setPwaSubscriptionUser',err);
      }
    }
    return result;
}
