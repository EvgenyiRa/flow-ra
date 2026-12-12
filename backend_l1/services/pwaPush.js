'use strict';
const net = require('net');
const dns = require('dns');
const https = require('https');
const webpush = require('web-push');
const configs = require('../configs/configs.js');
const {api} = require('./webSocket.js');
const {getB1Key} = require('./redis.js');

let vapidReady=false;
try {
    if ((configs.pwa?.pubKey) && (configs.pwa?.privateKey)) {
        webpush.setVapidDetails(
            `mailto:${configs.pwa.subject}`,
            configs.pwa.pubKey,
            configs.pwa.privateKey
        );
        vapidReady=true;
    }
    else {
        console.warn('Web Push отключён: не заданы ключи VAPID');
    }
} catch (err) {
    console.error('Ошибка инициализации VAPID (Web Push отключён):',err?.message || err);
}

const pushTimeoutMs=10000;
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

const pushHttpsAgent=new https.Agent({
    keepAlive:false,
    lookup:(hostname,options,callback)=>{
        dns.lookup(hostname,options,(err,address,family)=>{
            if (err) {
                callback(err);
                return;
            }
            if (Array.isArray(address)) {
                if ((address.length===0) || (address.some((el)=>isBlockedPushIp(el?.address)))) {
                    callback(new Error('Blocked private IP in push endpoint DNS'));
                    return;
                }
                callback(null,address);
                return;
            }
            if (isBlockedPushIp(address)) {
                callback(new Error('Blocked private IP in push endpoint DNS'));
                return;
            }
            callback(null,address,family);
        });
    }
});

//адрес push-сервиса: https (http - только в dev, mock push в e2e). Подписку присылает браузер, и запрос
//на произвольный адрес (внутренние сервисы) был бы SSRF; l2 проверяет при сохранении, здесь - при каждой отправке
const parsePushEndpoint=(endpoint)=>{
    try {
        if ((typeof endpoint!=='string') || (endpoint.length===0) || (endpoint.length>2048)) {
            return null;
        }
        const url=new URL(endpoint),
              isDev=(configs.app_env==='dev');
        if ((url.username!=='') || (url.password!=='')) {
            return null;
        }
        if (mockPush(url,isDev)) {
            url.hostname='172.18.0.11';
            return url;
        }
        if (url.protocol!=='https:') {
            return null;
        }
        if (url.port!=='') {
            const portNum=+url.port;
            if ((!Number.isInteger(portNum)) || (portNum<1) || (portNum>65535) || (blockedPushPorts.has(portNum))) {
                return null;
            }
        }
        const host=url.hostname.replace(/^\[|\]$/g,'').toLowerCase();
        if ((host==='') || (host==='localhost') || (host.endsWith('.localhost')) || (host.endsWith('.local')) || (host.endsWith('.internal'))) {
            return null;
        }
        if (net.isIP(host)!==0) {
            return (!isBlockedPushIp(host))?url:null;
        }
        if (!host.includes('.')) {
            return null;
        }
        return url;
    } catch (err) {
        return null;
    }
}

//длинный текст уведомления обрезается (в т.ч. параметры текста-ключа {k,v} - текст сообщения, комментарий)
const cutTxt=(txt)=>((typeof txt==='string') && (txt.length>100))?txt.substring(0, 100)+'…':txt;
const cutBody=(body)=>{
    if ((typeof body==='object') && (body!==null) && (typeof body.v==='object') && (body.v!==null)) {
        const v={};
        for (const key in body.v) {
            v[key]=cutTxt(body.v[key]);
        }
        return {...body,v};
    }
    return cutTxt(body);
}

//title, body - строка или текст-ключ {k,v} (common.pushTxt): переводит Service Worker (frontend/public/sw.js)
//на языке браузера; названия кнопок actions[].title - ключи push.act*
async function sendPushNotification(subscription, title, body, actions=[], data = {}) {
    if ((!vapidReady) || (typeof subscription!=='object') || (subscription===null)) {
        return false;
    }
    const url=parsePushEndpoint(subscription.endpoint);
    if (url===null) {
        return false;
    }
    const payload = JSON.stringify({
        title,
        body: cutBody(body),
        icon: '/logo192.png',           // иконка уведомления
        badge: '/favicon.ico',          // значок в статус-баре
        actions,
        data                      // будет доступно в Service Worker
    });
    const sendOpts={timeout:pushTimeoutMs};
    if (url.protocol==='https:') {
        sendOpts.agent=pushHttpsAgent;
    }
    try {
        await webpush.sendNotification({...subscription,endpoint:url.href},payload,sendOpts);
        return true;
    } catch (err) {
        // Если подписка недействительна - удаляем её
        if (err.statusCode === 410) {
            try {
                await api.chat.delPwaSubscriptionB1(subscription.endpoint,getB1Key());
            } catch (err2) {
                console.log('err api.chat.delPwaSubscriptionB1',err2);                
            }    
        }
        else {
            console.log(`Push error for subscription ${subscription.endpoint}:`, err?.message || err);        
        }
        return false;
    }
}

module.exports = { sendPushNotification };
