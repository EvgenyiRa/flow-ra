//перевод уведомлений: сервер (web push) присылает заголовок/текст ключом {k,v} (ключи push.* из src/messages.js и параметры),
//названия кнопок - ключами push.act*. Словарь языка интерфейса кладёт страница (src/i18n.js syncPushDict) в Cache Storage
const pushDictCache='i18n',
      pushDictUrl='/i18n-push.json';
const getPushDict=async ()=>{
    try {
        const store=await caches.open(pushDictCache),
              res=await store.match(pushDictUrl);
        if (res) {
            const obj=await res.json();
            if ((typeof obj?.dict==='object') && (obj.dict!==null)) {
                return obj.dict;
            }
        }
    } catch (err) {}
    return {};
}
//подстановка параметров {name} (в текстах push.* - только простые параметры)
const fmtPush=(tpl,v)=>String(tpl).replace(/\{(\w+)\}/g,(m,key)=>(((typeof v==='object') && (v!==null) && (v[key]!==undefined) && (v[key]!==null))?String(v[key]):''));
const pushTxt=(txt,dict)=>{
    if ((typeof txt==='object') && (txt!==null) && (typeof txt.k==='string')) {
        if (typeof dict[txt.k]==='string') {
            return fmtPush(dict[txt.k],txt.v);
        }
        //словаря нет (страница не открывалась после обновления) - хотя бы параметры (имя, текст)
        return ((typeof txt.v==='object') && (txt.v!==null))?Object.values(txt.v).filter(el=>((typeof el==='string') || (typeof el==='number'))).join(' '):'';
    }
    if ((typeof txt==='string') && (txt.startsWith('push.'))) {
        return (typeof dict[txt]==='string')?dict[txt]:'';
    }
    return (typeof txt==='string')?txt:'';
}
//кнопка без словаря - значок вместо ключа
const actionIcons={'mark-read':'✓','open-chat':'↗','close':'✕','dismiss':'✕'};

// Базовый обработчик push – без него никак
const selfShowNotification=(event,type) => {
    const data = (type==='push')?event.data.json():event.data;
    event.waitUntil((async ()=>{
        const dict=await getPushDict();
        const options = {
            body: pushTxt(data.body,dict),
            icon: '/logo192.png',
            badge: '/favicon.ico',
            data: data.data,
            vibrate: [200, 100, 200],
            requireInteraction: true,
            // 👈 кнопки, если они есть в payload
            actions: ((Array.isArray(data.actions))?data.actions:[]).map((el)=>({...el,title:pushTxt(el.title,dict) || actionIcons[el.action] || el.action}))
        };
        await self.registration.showNotification(pushTxt(data.title,dict) || 'Flow-Ra', options);
    })());
}
self.addEventListener('push', (event)=>{
    selfShowNotification(event,'push')
});

self.addEventListener('message', (event)=>{
    selfShowNotification(event,'message')
});

self.addEventListener('notificationclick', (event) => {
    const notification = event.notification;
    const action = event.action;
    const data = notification.data;

    notification.close();

    if (action === 'mark-read') {
        const url = '/auth/delmsgstateuser';
        const payloadObj = {
            groupId: data.groupId,
            msgId: data.msgId,
            //уведомление о нескольких сообщениях (пересылка) - отмечаются все (undefined в JSON не попадает)
            msgIds: (Array.isArray(data.msgIds)) ? data.msgIds : undefined,
            userHash: data.userHash,
        };
        const payload = JSON.stringify(payloadObj);
        event.waitUntil(
            fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: payload,
            })
            .then(async (res) => {
                if (res.ok) {
                    const text = await res.text();
                    if (text === 'ok') {
                        // Оповещаем открытые окна (опционально, для обновления UI)
                        const clientsList = await clients.matchAll({ type: 'window', includeUncontrolled: true });
                        for (const client of clientsList) {
                            client.postMessage({
                                type: 'MARK_MSG_READ',
                                groupId: data.groupId,
                                msgId: data.msgId,
                                msgIds: payloadObj.msgIds,
                                userHash: data.userHash,
                            });
                        }
                        /*// Показываем уведомление об успехе (можно убрать)
                        await self.registration.showNotification('Сообщение помечено как прочитанное', {
                            body: 'Вы больше не увидите его как непрочитанное',
                            icon: '/logo192.png',
                            requireInteraction: false,
                            silent: true,
                        });*/
                    }
                } else {
                    console.error('Ошибка сервера:', res.status);
                }
            })
            .catch(err => console.error('Fetch error:', err))
        );
    }
    else if (action === 'open-chat' || action === '') {
        // Открываем или фокусируем нужный чат
        const urlToOpen = (typeof data?.groupId==='number')?`/#/chat/${data.groupId}`:`/#/videochatgen`;
        event.waitUntil(
            clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
                for (const client of clientList) {
                    if (client.url.includes(urlToOpen) && 'focus' in client) {
                        return client.focus();
                    }
                }
                if (clients.openWindow) {
                    return clients.openWindow(urlToOpen);
                }
            })
        );
    }
    //остальные действия просто будут закрывать уведомление, т.к. выше notification.close();
});

//место для списка файлов сборки: vite-plugin-pwa (strategies: 'injectManifest') при vite build подставляет его сюда,
//без этой строки сборка падает ("Unable to find a place to inject the manifest").
//Предварительное кэширование файлов не используется - список только сохраняется; присваивание (а не просто
//выражение), чтобы сборщик не выбросил строку. В dev-режиме подстановки нет - здесь просто undefined
self.__precacheManifest=self.__WB_MANIFEST;

//базовой событие для работы pwa необходимо если нужен переход на полностью ручной управление
//pwa (без плагина)
/*self.addEventListener('fetch', (event) => {
    // Просто передаём запрос дальше – этого достаточно для признания SW валидным
    event.respondWith(fetch(event.request));
});*/