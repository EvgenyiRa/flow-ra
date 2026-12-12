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
        if ((a===0) || (a===127) || ((a===169) && (b===254)) || (a>=224)) {
            return true;
        }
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

//в prod проверяем и результат DNS-резолвинга (защита от DNS rebinding во внутреннюю сеть)
const prodPushHttpsAgent=new https.Agent({
    keepAlive:false,
    lookup:(hostname,options,callback)=>{
        dns.lookup(hostname,options,(err,address,family)=>{
            if (err) {
                callback(err);
                return;
            }
            if (Array.isArray(address)) {
                if ((address.length===0) || (address.some((el)=>isBlockedPushIp(el?.address,false)))) {
                    callback(new Error('Blocked private IP in push endpoint DNS'));
                    return;
                }
                callback(null,address);
                return;
            }
            if (isBlockedPushIp(address,false)) {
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
        if ((url.protocol!=='https:') && (!((url.protocol==='http:') && (isDev)))) {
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
            return (!isBlockedPushIp(host,isDev))?url:null;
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
    if ((configs.app_env!=='dev') && (url.protocol==='https:')) {
        sendOpts.agent=prodPushHttpsAgent;
    }
    try {
        await webpush.sendNotification(subscription, payload, sendOpts);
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