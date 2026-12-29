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
    //прогрев кэша офлайн-оболочки PWA (например, в dev-режиме Vite, где __WB_MANIFEST не подставляется)
    if ((event.data?.type==='WARM_CACHE') && (Array.isArray(event.data.urls))) {
        event.waitUntil(warmRuntimeCache(event.data.urls));
        return;
    }
    //игнорируем служебные сообщения Workbox/расширений (например {type:'SKIP_WAITING'}), принимаем только уведомления от страницы
    if ((!event.data) || (typeof event.data!=='object') || (event.data.type) || ((!event.data.title) && (!event.data.body))) {
        return;
    }
    selfShowNotification(event,'message');
});

self.addEventListener('notificationclick', (event) => {
    const notification = event.notification;
    const action = event.action;
    const data = notification.data;

    notification.close();
    if ((!data) || (typeof data!=='object')) {
        return;
    }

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
                        // Оповещаем открытые окна (без передачи секретного userHash в скрипты страницы)
                        const clientsList = await clients.matchAll({ type: 'window', includeUncontrolled: true });
                        for (const client of clientsList) {
                            client.postMessage({
                                type: 'MARK_MSG_READ',
                                groupId: data.groupId,
                                msgId: data.msgId,
                                msgIds: payloadObj.msgIds,
                            });
                        }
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
        const urlToOpen = ((Number.isInteger(data.groupId)) && (data.groupId>0))?`/#/chat/${data.groupId}`:`/#/videochatgen`;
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
//В dev-режиме подстановки нет - здесь undefined (офлайн-кэш наполняется при загрузке страницы и по WARM_CACHE).
self.__precacheManifest=self.__WB_MANIFEST;

//---------- офлайн-загрузка интерфейса PWA (App Shell + статика) ----------
const SHELL_CACHE='flow-ra-shell-v1',
      RUNTIME_CACHE='flow-ra-runtime-v1',
      KEEP_CACHES=new Set([pushDictCache,SHELL_CACHE,RUNTIME_CACHE]);

//приватные и динамические маршруты сервера никогда не попадают в кэш Service Worker
const shouldBypassCache=(url)=>{
    if (url.origin!==self.location.origin) {
        return true;
    }
    const p=url.pathname;
    if ((p==='/sw.js') || (p==='/api') || (p.startsWith('/api/'))
        || (p==='/auth') || (p.startsWith('/auth/'))
        || (p==='/files') || (p.startsWith('/files/'))
        || (p==='/export') || (p.startsWith('/export/'))
        || (p==='/gateway') || (p.startsWith('/gateway/'))
        || (p.startsWith('/book'))) {
        return true;
    }
    return false;
};

const getPrecacheUrls=()=>{
    const urls=new Set(['/','/index.html']);
    if (Array.isArray(self.__precacheManifest)) {
        for (const entry of self.__precacheManifest) {
            const raw=(typeof entry==='string')?entry:entry?.url;
            if ((typeof raw==='string') && (raw.length>0)) {
                const normalized=(raw.startsWith('/'))?raw:`/${raw}`;
                try {
                    const u=new URL(normalized,self.location.origin);
                    if (!shouldBypassCache(u)) {
                        urls.add(u.pathname+u.search);
                    }
                } catch (err) {}
            }
        }
    }
    else {
        //базовые файлы оболочки для dev-режима (без сборочного манифеста)
        for (const path of [
            '/favicon.svg',
            '/apple-touch-icon.png',
            '/web-app-manifest-192x192.png',
            '/web-app-manifest-512x512.png',
            '/site.webmanifest',
            '/img/flow-horizon.webp',
            '/img/raVideoChat.webp',
            '/img/shore-wind.svg',
            '/img/wave-crests.svg'
        ]) {
            urls.add(path);
        }
    }
    return [...urls];
};

const isCacheableResponse=(res)=>Boolean((res) && (res.ok) && (res.status===200) && ((res.type==='basic') || (res.type==='default')));

const precacheAppShell=async ()=>{
    const cache=await caches.open(SHELL_CACHE);
    const urls=getPrecacheUrls();
    const reloadOpt=(Array.isArray(self.__precacheManifest))?{cache:'reload'}:{};
    await Promise.allSettled(urls.map(async (url)=>{
        try {
            const res=await fetch(url,reloadOpt);
            if (isCacheableResponse(res)) {
                await cache.put(url,res.clone());
            }
        } catch (err) {}
    }));
};

const cleanupStaleShell=async ()=>{
    if (!Array.isArray(self.__precacheManifest)) {
        return;
    }
    const expected=new Set(getPrecacheUrls().map((u)=>new URL(u,self.location.origin).href));
    const cache=await caches.open(SHELL_CACHE);
    const keys=await cache.keys();
    await Promise.all(keys.filter((req)=>!expected.has(req.url)).map((req)=>cache.delete(req)));
};

const warmRuntimeCache=async (rawUrls)=>{
    const cache=await caches.open(RUNTIME_CACHE);
    const list=[];
    for (const raw of rawUrls) {
        if (list.length>=400) {
            break;
        }
        try {
            const u=new URL(raw,self.location.origin);
            if (!shouldBypassCache(u)) {
                list.push(u.href);
            }
        } catch (err) {}
    }
    await Promise.allSettled(list.map(async (href)=>{
        try {
            if (await cache.match(href)) {
                return;
            }
            const res=await fetch(href,{credentials:'same-origin'});
            if (isCacheableResponse(res)) {
                await cache.put(href,res.clone());
            }
        } catch (err) {}
    }));
};

const matchOfflineNavigation=async (request)=>{
    const shell=await caches.open(SHELL_CACHE);
    return (await shell.match(request,{ignoreSearch:true,ignoreVary:true}))
        || (await shell.match('/index.html',{ignoreVary:true}))
        || (await shell.match('/',{ignoreVary:true}))
        || (await caches.match('/index.html',{ignoreVary:true}))
        || (await caches.match('/',{ignoreVary:true}));
};

self.addEventListener('install',(event)=>{
    event.waitUntil((async ()=>{
        await precacheAppShell();
        await self.skipWaiting();
    })());
});

self.addEventListener('activate',(event)=>{
    event.waitUntil((async ()=>{
        const names=await caches.keys();
        await Promise.all(names.filter((n)=>!KEEP_CACHES.has(n)).map((n)=>caches.delete(n)));
        await cleanupStaleShell();
        await self.clients.claim();
    })());
});

self.addEventListener('fetch',(event)=>{
    const req=event.request;
    if (req.method!=='GET') {
        return;
    }
    let url;
    try {
        url=new URL(req.url);
    } catch (err) {
        return;
    }
    if (shouldBypassCache(url)) {
        return;
    }
    //Навигация (открытие/перезагрузка SPA): Network-First с офлайн-откатом на кэшированный index.html
    if (req.mode==='navigate') {
        event.respondWith((async ()=>{
            try {
                const res=await fetch(req);
                if (isCacheableResponse(res)) {
                    const shell=await caches.open(SHELL_CACHE);
                    shell.put(req,res.clone()).catch(()=>{});
                    if ((url.pathname==='/') || (url.pathname==='/index.html')) {
                        shell.put('/',res.clone()).catch(()=>{});
                        shell.put('/index.html',res.clone()).catch(()=>{});
                    }
                }
                return res;
            } catch (err) {
                const cached=await matchOfflineNavigation(req);
                if (cached) {
                    return cached;
                }
                throw err;
            }
        })());
        return;
    }
    //Хэшированные бандлы production-сборки (/assets/*): Cache-First (мгновенный офлайн-старт)
    if (url.pathname.startsWith('/assets/')) {
        event.respondWith((async ()=>{
            const cached=await caches.match(req);
            if (cached) {
                return cached;
            }
            const res=await fetch(req);
            if (isCacheableResponse(res)) {
                const runtime=await caches.open(RUNTIME_CACHE);
                runtime.put(req,res.clone()).catch(()=>{});
            }
            return res;
        })());
        return;
    }
    //Остальные статические ресурсы интерфейса и модули dev-сервера: Network-First с офлайн-откатом в кэш
    event.respondWith((async ()=>{
        try {
            const res=await fetch(req);
            if (isCacheableResponse(res)) {
                const runtime=await caches.open(RUNTIME_CACHE);
                runtime.put(req,res.clone()).catch(()=>{});
            }
            return res;
        } catch (err) {
            const cached=(await caches.match(req,{ignoreVary:true})) || (await caches.match(req,{ignoreSearch:true,ignoreVary:true}));
            if (cached) {
                return cached;
            }
            throw err;
        }
    })());
});