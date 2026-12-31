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
    //подтверждённое пользователем обновление: активируем ожидающий SW по кнопке «Обновить»
    if (event.data?.type==='SKIP_WAITING') {
        event.waitUntil(self.skipWaiting());
        return;
    }
    //игнорируем прочие служебные сообщения Workbox/расширений, принимаем только уведомления от страницы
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
// В сборке список и ревизии статических файлов подставляет Vite. В режиме
// разработки сохраняем точные URL модулей, включая параметры импорта.
const manifest=self.__precacheManifest;
const dev=!Array.isArray(manifest);
const entryUrl=(entry)=>new URL((typeof entry==='string')?entry:entry.url,self.location.origin);
const shellUrls=new Set([new URL('/index.html',self.location.origin).href]);
if (!dev) {
  for (const entry of manifest) {
    const url=entryUrl(entry);
    if ((url.origin===self.location.origin) && (!url.pathname.startsWith('/book'))
        && (!/^\/(?:auth|api|files|export|gateway)(?:\/|$)/.test(url.pathname))) {
      shellUrls.add(url.href);
    }
  }
}
// Хэшируем все записи манифеста (URL + ревизия), чтобы обновление любого чанка или ресурса
// создавало отдельный SHELL_CACHE и не трогало кэш активного Service Worker до activate.
const manifestRevision=(items)=>{
  const parts=items
    .map((entry)=>((typeof entry==='string')?entry:`${entry.url}:${entry.revision ?? ''}`))
    .sort();
  let h1=0x811c9dc5,h2=0x9e3779b1;
  for (const part of parts) {
    for (let i=0;i<part.length;i++) {
      const ch=part.charCodeAt(i);
      h1=Math.imul(h1^ch,0x01000193);
      h2=Math.imul(h2^(ch+(i&255)),0x85ebca6b);
    }
    h1=Math.imul(h1^10,0x01000193);
    h2=Math.imul(h2^10,0x85ebca6b);
  }
  return `${(h1>>>0).toString(16).padStart(8,'0')}${(h2>>>0).toString(16).padStart(8,'0')}`;
};
const revision=(dev)?'dev':manifestRevision(manifest);
const SHELL_CACHE='flow-ra-shell-v2-'+revision,
      RUNTIME_CACHE='flow-ra-runtime-v2-dev',
      shellOwners='/__flow_ra_shell_clients__';

const isDevAsset=(url)=>{
  if ((!dev) || (url.origin!==self.location.origin)) {
    return false;
  }
  return /^\/(?:src\/|node_modules\/|@vite\/|@id\/|@fs\/|@react-refresh$|img\/|fonts\/)/.test(url.pathname);
};
const cacheable=(res)=>((res.status===200) && (!res.redirected) && (res.type==='basic')
  && (!/text\/html/i.test(res.headers.get('content-type') || '')));

// Ограничиваем число параллельных запросов к Vite при первом открытии.
let warming=Promise.resolve();
const warmRuntimeCache=(rawUrls)=>{
  if (!dev) {
    return Promise.resolve();
  }
  warming=warming.catch(()=>{}).then(async ()=>{
    const cache=await caches.open(RUNTIME_CACHE);
    const urls=new Set();
    for (const raw of rawUrls) {
      try {
        const url=new URL(raw,self.location.origin);
        if (isDevAsset(url)) {
          urls.add(url.href);
        }
      } catch (err) {}
    }
    const list=[...urls];
    for (let i=0;i<list.length;i+=16) {
      await Promise.allSettled(list.slice(i,i+16).map(async href=>{
        if (!(await cache.match(href,{ignoreVary:true}))) {
          const res=await fetch(href);
          if (cacheable(res)) {
            await cache.put(href,res);
          }
        }
      }));
    }
  });
  return warming;
};

self.addEventListener('install',event=>{
  event.waitUntil((async ()=>{
    const cache=await caches.open(SHELL_CACHE);
    // Ещё одна сборка может заменить waiting до активации. У такой версии
    // нет собственных вкладок. Существующий кэш при переустановке не помечаем.
    if ((!dev) && (!(await cache.match('/index.html')))) {
      await cache.put(shellOwners,new Response('[]'));
    }
    // addAll атомарен. Ошибка получения хотя бы одного ресурса оставляет прежний SW активным.
    await cache.addAll([...shellUrls].map(href=>new Request(href,{cache:'reload',redirect:'error'})));
    // При обновлении не вызываем skipWaiting() автоматически: старый SW и его кэш продолжают
    // отдавать ленивые чанки открытым вкладкам, пока пользователь не нажмёт «Обновить»
    // ({type:'SKIP_WAITING'}) или не закроет все вкладки. При первой установке SW активируется сразу.
  })());
});

// При SKIP_WAITING контроллер меняется сразу во всех вкладках. В соседней вкладке
// ещё может идти звонок, а её JS продолжает импортировать старые /assets/*.
// Сохраняем привязку к уже открытым окнам в Cache Storage на случай перезапуска SW.
const versionedShell=/^flow-ra-shell-v2-[a-f0-9]{16}$/;
const keepOldShell=async (name,windows)=>{
  if ((!versionedShell.test(name)) || (!windows.size)) {
    return false;
  }
  const cache=await caches.open(name);
  const owners=await cache.match(shellOwners);
  if (owners) {
    // Пережившие ещё одно обновление вкладки сохраняют доступ к своей версии.
    return (await owners.json()).some(id=>windows.has(id));
  }
  if (!(await cache.match('/index.html'))) {
    return false;
  }
  await cache.put(shellOwners,new Response(JSON.stringify([...windows])));
  return true;
};

self.addEventListener('activate',event=>{
  event.waitUntil((async ()=>{
    const keep=new Set([SHELL_CACHE]);
    if (dev) {
      keep.add(RUNTIME_CACHE);
    }
    const windows=new Set((await self.clients.matchAll({type:'window',includeUncontrolled:true})).map(client=>client.id));
    // При откате сборки прежняя версия снова становится активной.
    await (await caches.open(SHELL_CACHE)).delete(shellOwners);
    for (const name of await caches.keys()) {
      if ((/^flow-ra-(shell|runtime)-v/.test(name)) && (!keep.has(name)) && (!(await keepOldShell(name,windows)))) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch',event=>{
  const req=event.request;
  if ((req.method!=='GET') || (req.headers.has('authorization')) || (req.headers.has('token'))
      || (req.headers.has('range'))) {
    return;
  }
  const url=new URL(req.url);
  if (url.origin!==self.location.origin) {
    return;
  }
  if (req.mode==='navigate') {
    if ((url.pathname==='/') || (url.pathname==='/index.html')) {
      event.respondWith(fetch(req).catch(async err=>{
        const cache=await caches.open(SHELL_CACHE);
        const index=await cache.match('/index.html',{ignoreVary:true});
        if (!index) {
          throw err;
        }
        return index;
      }));
    }
    return;
  }
  if (shellUrls.has(url.href)) {
    event.respondWith((async ()=>{
      const cache=await caches.open(SHELL_CACHE);
      return (await cache.match(req,{ignoreVary:true})) || fetch(req);
    })());
  }
  else if ((event.clientId) && (url.pathname.startsWith('/assets/'))) {
    // Ищем только точный URL хешированного ресурса. Старые HTML, /auth и /files не выдаём.
    event.respondWith((async ()=>{
      for (const name of await caches.keys()) {
        if ((name===SHELL_CACHE) || (!versionedShell.test(name))) {
          continue;
        }
        const owners=await caches.match(shellOwners,{cacheName:name});
        if ((owners) && ((await owners.json()).includes(event.clientId))) {
          const asset=await caches.match(req,{cacheName:name,ignoreVary:true});
          if (asset) {
            return asset;
          }
        }
      }
      return fetch(req);
    })());
  }
  else if (isDevAsset(url)) {
    event.respondWith((async ()=>{
      const cache=await caches.open(RUNTIME_CACHE);
      try {
        const res=await fetch(req);
        if (cacheable(res)) {
          await cache.put(req,res.clone()).catch(()=>{});
        }
        return res;
      } catch (err) {
        const cached=await cache.match(req,{ignoreVary:true});
        if (!cached) {
          throw err;
        }
        return cached;
      }
    })());
  }
});
