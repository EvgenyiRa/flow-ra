const webpush = require('web-push');
const configs = require('../configs/configs.js');
const {api} = require('./webSocket.js');
const {getB1Key} = require('./redis.js');

webpush.setVapidDetails(
    `mailto:${configs.pwa.subject}`,
    configs.pwa.pubKey,
    configs.pwa.privateKey
);

//адрес push-сервиса: https (http - только в dev, mock push в e2e). Подписку присылает браузер, и запрос
//на произвольный адрес (внутренние сервисы) был бы SSRF; l2 проверяет при сохранении, здесь - для старых записей
const isPushEndpoint=(endpoint)=>{
    try {
        const url=new URL(endpoint);
        return ((url.protocol==='https:') || ((url.protocol==='http:') && (configs.app_env==='dev')));
    } catch (err) {
        return false;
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
    if ((typeof subscription!=='object') || (subscription===null) || (!isPushEndpoint(subscription.endpoint))) {
        return false;
    }
    const payload = JSON.stringify({
        title,
        //title: `Новое сообщение от ${authorName}`,
        body: cutBody(body),
        icon: '/logo192.png',           // иконка уведомления
        badge: '/favicon.ico',          // значок в статус-баре
        actions,
        data                      // будет доступно в Service Worker
    });    
    try {
        await webpush.sendNotification(subscription, payload);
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
            console.log(`Push error for subscription ${subscription.endpoint}:`, err);        
        }
        return false;
    }
}

module.exports = { sendPushNotification };