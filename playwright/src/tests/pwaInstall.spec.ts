import {test,expect,Page} from '@playwright/test';
import {loadGen,logIn,navigateToMenuItem,registerAndLogin} from './utils/helpers';
import {makeTestUsers,setupTestEnv,teardownTestEnv,TestEnv} from './utils/testEnv';
import {goToContacts} from './utils/contacts';
import {waitForOfflineShell,withPwaProfile} from './utils/pwa';
import query from '../db_apis/query';

test.use({locale:'ru-RU',ignoreHTTPSErrors:true});

// Блокируем реальное событие установки Chromium, чтобы тесты управляли им детерминированно.
const blockTrustedInstallPrompt=()=>{
  window.addEventListener('beforeinstallprompt',(event)=>{
    if (event.isTrusted) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });
};

// Chromium проверяет выбор интерфейса и CSS по признакам Safari. Рисует страницу сам Chromium.
type Device='Mac'|'iPhone'|'iPad'|'Chrome';
const openSignIn=async (page:Page,device:Device,standalone=false)=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(blockTrustedInstallPrompt);
  await page.addInitScript(({device,standalone})=>{
    const platform=(device==='iPhone')?'iPhone; CPU iPhone OS 27_0 like Mac OS X':'Macintosh; Intel Mac OS X 10_15_7';
    const browser=(device==='Chrome')?'Chrome/145.0.0.0 Safari/537.36':'Version/27.0 Safari/605.1.15';
    Object.defineProperty(navigator,'userAgent',{value:`Mozilla/5.0 (${platform}) AppleWebKit/605.1.15 ${browser}`});
    Object.defineProperty(navigator,'maxTouchPoints',{value:((device==='iPad') || (device==='iPhone'))?5:0});
    if (((device==='Mac') || (device==='Chrome')) && (standalone)) {
      const matchMedia=window.matchMedia.bind(window);
      window.matchMedia=(query)=>matchMedia((query==='(display-mode: standalone)')?'all':query);
    } else if ((device==='iPhone') || (device==='iPad')) {
      Object.defineProperty(navigator,'standalone',{value:standalone});
    }
    Object.defineProperty(Notification,'permission',{value:'denied'});
  },{device,standalone});
  await page.goto('/');
  await expect(page.locator('#user')).toBeVisible();
};

const install=(page:Page)=>page.getByRole('button',{name:'Установить приложение'});
const sidebarButton=(page:Page)=>page.locator('.pro-sidebar .sidebar-btn-wrapper').getByRole('button',{name:'Установить приложение'});
const shimmer=(page:Page)=>page.locator('.sign-in-lips').evaluate((el)=>{
  const css=getComputedStyle(el,'::after');
  return {animation:css.animationName,mask:css.maskImage};
});

const dispatchInstallPrompt=(page:Page,counterKey='__installCalls',pending=false)=>page.evaluate(({key,pending})=>{
  (window as any)[key]=0;
  const event=new Event('beforeinstallprompt',{cancelable:true});
  const userChoice=new Promise((resolve,reject)=>{
    if (pending) {
      (window as any).__answerInstall=(outcome:string)=>{
        if (outcome==='error') {
          reject(new DOMException('Install failed','InvalidStateError'));
        } else {
          resolve({outcome,platform:(outcome==='accepted')?'web':''});
        }
      };
    } else {
      resolve({outcome:'dismissed',platform:''});
    }
  });
  Object.assign(event,{userChoice,prompt:()=>{
    (window as any)[key]++;
    (window as any).__installGesture=navigator.userActivation.isActive;
    return userChoice;
  }});
  window.dispatchEvent(event);
  return {
    defaultPrevented:event.defaultPrevented,
    stored:((window as any).__flowRaPwa?.prompt===event)
  };
},{key:counterKey,pending});

for (const device of ['Mac','iPhone','iPad'] as const) {
  test('Safari на '+device+' показывает инструкцию установки и блик без маски',async ({page})=>{
    await openSignIn(page,device);
    expect(await shimmer(page)).toEqual({animation:'lip-shimmer-slide',mask:'none'});
    await install(page).click();
    const guide=page.getByRole('dialog',{name:'Установить приложение'});
    await expect(guide.getByRole('listitem')).toHaveCount(3);
    await expect(guide).toContainText((device==='Mac')?'Добавить в Dock':'На экран');
    await guide.getByRole('button',{name:'Закрыть',exact:true}).click();
    await expect(guide).toBeHidden();
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect.poll(async ()=>(await shimmer(page)).animation).toBe('none');
  });
}

for (const device of ['Mac','iPhone'] as const) {
  test('В отдельном окне приложения на '+device+' инструкция установки скрыта',async ({page})=>{
    await openSignIn(page,device,true);
    await expect(install(page)).toHaveCount(0);
  });
}

test('Chrome в отдельном окне приложения игнорирует событие установки',async ({page})=>{
  await openSignIn(page,'Chrome',true);
  expect(await dispatchInstallPrompt(page)).toEqual({defaultPrevented:false,stored:false});
  await expect(install(page)).toHaveCount(0);
});

test('Chrome на Mac сохраняет исходный блик, скрывает кнопку по appinstalled и вызывает prompt() один раз',async ({page})=>{
  await openSignIn(page,'Chrome');
  expect((await shimmer(page)).animation).toBe('lip-iridescence');
  await expect(install(page)).toHaveCount(0);

  // Событие appinstalled скрывает кнопку и очищает сохранённый запрос.
  expect(await dispatchInstallPrompt(page)).toEqual({defaultPrevented:true,stored:true});
  await expect(install(page)).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
  await expect(install(page)).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).__flowRaPwa?.prompt)).toBeNull();

  // Однократное использование prompt().
  expect(await dispatchInstallPrompt(page)).toEqual({defaultPrevented:true,stored:true});
  await install(page).click();
  await expect(install(page)).toHaveCount(0);
  expect(await page.evaluate(()=>({
    calls:(window as any).__installCalls,
    prompt:(window as any).__flowRaPwa?.prompt
  }))).toEqual({calls:1,prompt:null});
});

for (const outcome of ['accepted','dismissed','error'] as const) {
  test('Одноразовый запрос установки при результате '+outcome,async ({page})=>{
    await openSignIn(page,'Chrome');
    const errors:string[]=[];
    page.on('pageerror',err=>errors.push(err.message));
    const warnings:string[]=[];
    page.on('console',msg=>{
      if (msg.type()==='warning') warnings.push(msg.text());
    });
    await dispatchInstallPrompt(page,'__firstInstall',true);
    await install(page).click();
    // Пока системный диалог открыт, повторный клик уже невозможен.
    await expect(install(page)).toHaveCount(0);
    expect(await page.evaluate(()=>({
      gesture:(window as any).__installGesture,
      prompt:(window as any).__flowRaPwa.prompt
    }))).toEqual({gesture:true,prompt:null});
    await page.evaluate(result=>(window as any).__answerInstall(result),outcome);
    if (outcome==='error') {
      await expect.poll(()=>warnings.some(text=>text.includes('Не удалось открыть окно установки приложения'))).toBe(true);
    }
    await expect(install(page)).toHaveCount(0);
    if (outcome==='accepted') {
      await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
    } else {
      // Отмена и ошибка не блокируют новое предложение браузера.
      await dispatchInstallPrompt(page,'__nextInstall');
      await install(page).click();
      expect(await page.evaluate(()=>(window as any).__nextInstall)).toBe(1);
    }
    await expect(install(page)).toHaveCount(0);
    expect(await page.evaluate(()=>(window as any).__firstInstall)).toBe(1);
    expect(errors).toEqual([]);
  });
}

test('Событие beforeinstallprompt до загрузки React сохраняется, а appinstalled очищает буфер',async ({page})=>{
  await page.addInitScript(blockTrustedInstallPrompt);
  await page.addInitScript(()=>{
    Object.defineProperty(Notification,'permission',{value:'denied'});
  });
  const entryRe=/\/(?:src\/index\.jsx|assets\/index-[^/]+\.js)(?:\?|$)/;
  let releaseEntry:()=>void=()=>{};
  const entryGate=new Promise<void>((resolve)=>{releaseEntry=resolve;});
  let entryRequested=false;
  await page.route(entryRe,async (route)=>{
    entryRequested=true;
    await entryGate;
    await route.continue();
  });
  try {
    await page.goto('/',{waitUntil:'commit'});
    await expect.poll(()=>entryRequested).toBe(true);
    // В production браузер может запросить JS из <head> до разбора <body>.
    await expect(page.locator('#root')).toBeAttached();
    await expect.poll(()=>page.evaluate(()=>Boolean((window as any).__flowRaPwa))).toBe(true);

    // До загрузки React буфер <head> принимает beforeinstallprompt и очищается по appinstalled.
    const preReact=await page.evaluate(()=>{
      const pwa=(window as any).__flowRaPwa;
      const first=new Event('beforeinstallprompt',{cancelable:true});
      window.dispatchEvent(first);
      const afterFirst=(pwa.prompt===first);
      window.dispatchEvent(new Event('appinstalled'));
      const afterInstalled=(pwa.prompt===null);

      (window as any).__preReactCalls=0;
      const second=new Event('beforeinstallprompt',{cancelable:true});
      Object.assign(second,{prompt:async ()=>{(window as any).__preReactCalls++;}});
      window.dispatchEvent(second);
      return {
        rootChildren:document.getElementById('root')?.childElementCount ?? -1,
        hasStoreHandler:typeof pwa.onPrompt==='function',
        afterFirst,
        afterInstalled,
        defaultPrevented:second.defaultPrevented,
        storedSecond:(pwa.prompt===second)
      };
    });
    expect(preReact).toEqual({
      rootChildren:0,
      hasStoreHandler:false,
      afterFirst:true,
      afterInstalled:true,
      defaultPrevented:true,
      storedSecond:true
    });

    releaseEntry();
    await expect(page.locator('#user')).toBeVisible();
    await expect(install(page)).toBeVisible();
    await install(page).click();
    await expect(install(page)).toHaveCount(0);
    expect(await page.evaluate(()=>({
      calls:(window as any).__preReactCalls,
      prompt:(window as any).__flowRaPwa?.prompt
    }))).toEqual({calls:1,prompt:null});
  } finally {
    releaseEntry();
    await page.unroute(entryRe).catch(()=>{});
  }
});

test('Манифест PWA подключён, корректен и не дублирует регистрацию Service Worker',async ({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(Notification,'permission',{value:'denied'});
    // Повторный register() с тем же scope возвращает уже имеющуюся регистрацию.
    const calls:string[]=[];
    (window as any).__swRegisterCalls=calls;
    const register=navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register=(url,options)=>{
      calls.push(new URL(String(url),location.href).pathname);
      return register(url,options);
    };
  });
  await page.goto('/');
  await expect(page.locator('#user')).toBeVisible();

  const manifestCheck=await page.evaluate(async ()=>{
    const links=Array.from(document.querySelectorAll('link[rel="manifest"]'));
    const href=links[0]?.getAttribute('href') || '';
    const res=await fetch(href,{cache:'no-store'});
    const contentType=res.headers.get('content-type') || '';
    const json=await res.json();
    const icons:Array<{sizes:string;actual:string;status:number;type:string}>=[];
    for (const icon of (Array.isArray(json.icons))?json.icons:[]) {
      const iconUrl=new URL(icon.src,res.url).href;
      const iconRes=await fetch(iconUrl,{cache:'no-store'});
      const bitmap=await createImageBitmap(await iconRes.blob());
      icons.push({
        sizes:icon.sizes,
        actual:`${bitmap.width}x${bitmap.height}`,
        status:iconRes.status,
        type:iconRes.headers.get('content-type') || ''
      });
      bitmap.close();
    }
    return {
      linkCount:links.length,
      href,
      status:res.status,
      contentType,
      name:json.name,
      shortName:json.short_name,
      lang:json.lang,
      startUrl:json.start_url,
      scope:json.scope,
      display:json.display,
      icons
    };
  });
  expect(manifestCheck.linkCount).toBe(1);
  expect(manifestCheck.href).toMatch(/\/manifest\.webmanifest$/);
  expect(manifestCheck.status).toBe(200);
  expect(manifestCheck.contentType).toMatch(/manifest\+json|application\/json/i);
  expect(manifestCheck.name).toBe('Flow-Ra');
  expect(manifestCheck.shortName).toBe('FRa');
  expect(manifestCheck.lang).toBe('ru');
  expect(manifestCheck.startUrl).toBe('/');
  expect(manifestCheck.scope).toBe('/');
  expect(manifestCheck.display).toBe('standalone');
  expect(manifestCheck.icons.map(i=>i.sizes)).toEqual(expect.arrayContaining(['192x192','512x512']));
  for (const icon of manifestCheck.icons) {
    expect(icon.status).toBe(200);
    expect(icon.type).toMatch(/image\/png/i);
    expect(icon.actual).toBe(icon.sizes);
  }

  // Service Worker зарегистрирован один раз на /sw.js (без dev-sw.js от VitePWA).
  await expect.poll(()=>page.evaluate(async ()=>{
    const regs=await navigator.serviceWorker.getRegistrations();
    return regs.map(r=>(r.active?.state==='activated')?new URL(r.active.scriptURL).pathname:'');
  }),{timeout:15_000}).toEqual(['/sw.js']);
  expect(await page.evaluate(()=>(window as any).__swRegisterCalls)).toEqual(['/sw.js']);
});

test.describe('Установка PWA для авторизованного пользователя',()=>{
  let env:TestEnv;
  let user:ReturnType<typeof makeTestUsers>[1];

  test.beforeAll(async ()=>{
    env=await setupTestEnv({usersCount:1});
    user=makeTestUsers('pwa',['Тест ПВА Один','Тест ПВА Два','Тест ПВА Три'],Date.now())[1];
    await env.pages[0].addInitScript(blockTrustedInstallPrompt);
    await loadGen(env.pages[0]);
    await registerAndLogin(env.pages[0],user);
  });

  test.afterAll(async ()=>{
    if (env) {
      await teardownTestEnv(env,(user)?[user]:[]);
    }
  });

  test('Предложение с формы входа сохраняется в главном меню, настройках и контактах',async ({page,isMobile})=>{
    // Используем профиль проекта Playwright, включая сенсорный экран и размеры Pixel 5.
    await page.addInitScript(blockTrustedInstallPrompt);
    await page.addInitScript(()=>Object.defineProperty(Notification,'permission',{value:'denied'}));
    await loadGen(page);
    await expect(install(page)).toHaveCount(0);
    expect(await dispatchInstallPrompt(page)).toEqual({defaultPrevented:true,stored:true});
    await install(page).scrollIntoViewIfNeeded();
    await expect(install(page)).toBeInViewport({ratio:1});
    await logIn(page,user);

    const button=sidebarButton(page);
    const checkFooter=async ()=>{
      await expect(install(page)).toHaveCount(1);
      await expect(button).toBeInViewport({ratio:1});
      expect(await page.evaluate(()=>(window as any).__installCalls)).toBe(0);
    };
    if (isMobile) {
      await test.step('В портретном режиме губы видны целиком, кнопка «Контакты» выше системной панели',async ()=>{
        const contacts=page.locator('.messenger-home__contacts');
        await expect(contacts).toBeInViewport({ratio:1});
        const lips=await page.locator('.messenger-home__lips').boundingBox();
        const link=await contacts.boundingBox();
        const {width,height}=page.viewportSize();
        // В raVideoChat.webp сами губы занимают центральные 60% кадра.
        expect(Math.abs(lips.x+lips.width/2-width/2)).toBeLessThanOrEqual(1);
        expect(lips.width*0.6).toBeLessThanOrEqual(width);
        expect(height-link.y-link.height).toBeGreaterThanOrEqual(56);
        await contacts.tap();
        await expect(page.locator('table#aside-contacts')).toBeVisible();
        await checkFooter();
      });
    }
    await page.locator('.pro-sidebar a[href="#/"]').click();
    await expect(page.locator('.pro-sidebar').getByText('Настройки',{exact:true})).toBeVisible();
    await checkFooter();
    await navigateToMenuItem(page,'Настройки',{exact:true});
    await expect(page.getByTestId('active-sessions-block')).toBeVisible();
    await checkFooter();
    await goToContacts(page);
    await checkFooter();
    if (isMobile) {
      await page.locator('.pro-sidebar .menu-close').click();
      await expect(button).not.toBeInViewport();
      await page.locator('.btn-toggle').click();
      await checkFooter();
      await button.tap();
    } else {
      await button.click();
    }
    await expect(install(page)).toHaveCount(0);
    expect(await page.evaluate(()=>(window as any).__installCalls)).toBe(1);
  });

  test('beforeinstallprompt во время автовосстановления сессии показывает кнопку в меню контактов и скрывает по appinstalled',async ()=>{
    const page=env.pages[0];
    // registerAndLogin завершает сценарий выходом. Для reload нужна действующая сессия.
    await logIn(page,user);
    await goToContacts(page);
    // Ждём сохранения last_menu в БД, чтобы после reload сразу открылось меню контактов.
    await expect.poll(async ()=>{
      const rows=await query.find0({
        sql:'SELECT last_menu FROM rep_users WHERE LOWER(login)=LOWER($1)',
        params:[user.login]
      });
      return rows[0]?.last_menu || '';
    },{timeout:10_000}).toBe('videochatgen');
    const sidebarInstall=sidebarButton(page);
    await expect(sidebarInstall).toHaveCount(0);

    // При перезагрузке удерживаем authChallenge, чтобы гарантированно поймать numAuth===-1 (ни Enter, ни Aside не смонтированы).
    let held=false;
    let releaseAuth:()=>void=()=>{};
    const authGate=new Promise<void>((resolve)=>{releaseAuth=resolve;});

    await page.routeWebSocket(/\/api(?:$|\?)/,(ws)=>{
      const server=ws.connectToServer();
      ws.onMessage(async (msg)=>{
        if ((!held) && (typeof msg==='string') && (msg.startsWith('authChallenge,'))) {
          held=true;
          await authGate;
        }
        server.send(msg);
      });
    });

    try {
      await page.reload({waitUntil:'domcontentloaded'});
      await expect.poll(()=>held,{timeout:10_000,message:'Нет authChallenge при восстановлении сессии'}).toBe(true);
      // В момент восстановления сессии форма входа и сайдбар ещё не смонтированы, но store уже подключён.
      await expect(page.locator('#user, .pro-sidebar, [data-testid="offline-shell"]')).toHaveCount(0);
      await expect.poll(()=>page.evaluate(()=>typeof (window as any).__flowRaPwa?.onPrompt==='function')).toBe(true);

      expect(await dispatchInstallPrompt(page,'__restoreInstallCalls')).toEqual({
        defaultPrevented:true,
        stored:true
      });
      releaseAuth();

      // После восстановления авторизации открыто меню контактов и кнопка видна внизу сайдбара.
      await expect(page.locator('table#aside-contacts')).toBeVisible({timeout:20_000});
      await expect(sidebarInstall).toBeVisible();
      await expect(sidebarInstall).toBeInViewport();
      // Клик должен использовать именно тот запрос, который пришёл до монтирования Aside.
      await sidebarInstall.click();
      await expect(sidebarInstall).toHaveCount(0);
      expect(await page.evaluate(()=>({
        calls:(window as any).__restoreInstallCalls,
        prompt:(window as any).__flowRaPwa?.prompt
      }))).toEqual({calls:1,prompt:null});

      // Установка через меню браузера сбрасывает повторное предложение без вызова prompt().
      expect(await dispatchInstallPrompt(page,'__sidebarInstallCalls')).toEqual({
        defaultPrevented:true,
        stored:true
      });
      await expect(sidebarInstall).toBeVisible();
      await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
      await expect(sidebarInstall).toHaveCount(0);
      expect(await page.evaluate(()=>({
        calls:(window as any).__sidebarInstallCalls,
        prompt:(window as any).__flowRaPwa?.prompt
      }))).toEqual({calls:0,prompt:null});
    } finally {
      releaseAuth();
      await page.unrouteAll({behavior:'ignoreErrors'}).catch(()=>{});
    }
  });

  test('Chromium устанавливает PWA, запускает её с сохранённой сессией и без сети, удаляет и устанавливает заново',async ({baseURL,isMobile})=>{
    test.skip(isMobile,'Установка через DevTools требует отдельного профиля настольного Chromium');
    await withPwaProfile(baseURL,async context=>{
      const page=context.pages()[0];
      await page.addLocatorHandler(page.getByRole('dialog',{name:'Включить уведомления?'}),async dialog=>{
        await dialog.getByRole('button',{name:'Не сейчас'}).click();
      });
      await loadGen(page);
      const cdp=await context.newCDPSession(page);
      const startURL=new URL('/',baseURL);
      const manifestId=startURL.href;
      const app={manifestId};
      const expectOffer=async ()=>{
        await expect.poll(()=>page.evaluate(()=>{
          const event=(window as any).__flowRaPwa?.prompt;
          return (event?.isTrusted===true) && (event.defaultPrevented) && (typeof event.prompt==='function');
        }),{message:'Chrome должен выдать настоящий beforeinstallprompt'}).toBe(true);
        await expect(install(page)).toBeVisible();
      };
      const expectAbsent=async ()=>{
        // Ошибки транспорта или неподдерживаемую команду нельзя принять за успешное удаление.
        const result=await cdp.send('PWA.getOsAppState',app).catch(err=>String(err));
        expect(result).toMatch(/Unknown web-app manifest id/);
      };
      const launch=async ()=>{
        const [windowPage]=await Promise.all([
          context.waitForEvent('page',{timeout:20_000}),
          cdp.send('PWA.launch',app)
        ]);
        // Первым документом окна может быть about:blank. Маршрут в хэше зависит от сессии.
        await windowPage.waitForURL(url=>(url.origin===startURL.origin) && (url.pathname===startURL.pathname),
          {waitUntil:'domcontentloaded',timeout:20_000});
        expect(await windowPage.evaluate(()=>matchMedia('(display-mode: standalone)').matches)).toBe(true);
        return windowPage;
      };
      await test.step('Chrome проверяет манифест и предлагает установку до и после входа',async ()=>{
        await expectAbsent();
        await expect.poll(async ()=>({
          errors:(await cdp.send('Page.getInstallabilityErrors')).installabilityErrors,
          appId:(await cdp.send('Page.getAppId')).appId
        }),{message:'Chrome должен принять манифест без ошибок installability'}).toEqual({
          errors:[],
          appId:manifestId
        });
        await expectOffer();
        await logIn(page,user);
        await expectOffer();
        await expect(sidebarButton(page)).toBeInViewport();
      });
      const key=await page.evaluate(()=>localStorage.getItem('keyAuth'));
      const expectSession=async (p:Page)=>{
        await expect(p.locator('.pro-sidebar')).toBeVisible({timeout:25_000});
        await expect(p.locator('#user')).toHaveCount(0);
        await expect(install(p)).toHaveCount(0);
        expect(await p.evaluate(saved=>localStorage.getItem('keyAuth')===saved,key)).toBe(true);
      };

      for (const attempt of [1,2]) {
        await test.step((attempt===1)?'Установка и запуск PWA':'Повторная установка и запуск PWA',async ()=>{
          const existingPages=new Set(context.pages());
          await cdp.send('PWA.install',{...app,installUrlOrBundleUrl:manifestId});
          try {
            await cdp.send('PWA.getOsAppState',app);
            // CDP по умолчанию может открывать ссылку во вкладке. Выбираем окно в настройках Chrome.
            await cdp.send('PWA.changeAppUserSettings',{...app,displayMode:'standalone'});
            // Установка через CDP не гарантирует appinstalled в уже открытом документе.
            await page.reload({waitUntil:'domcontentloaded'});
            await expectSession(page);
            const online=await launch();
            await expectSession(online);
            if (attempt===1) {
              await waitForOfflineShell(online);
              await online.close();
              let offline:Page;
              try {
                await context.setOffline(true);
                offline=await launch();
                await expect(offline.getByTestId('offline-shell')).toBeVisible({timeout:20_000});
                await expect(offline.getByTestId('connection-status')).toHaveAttribute('data-status','offline');
                await expect(offline.locator('.pro-sidebar, #user')).toHaveCount(0);
                expect(await offline.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
              } finally {
                await context.setOffline(false);
              }
              await expectSession(offline);
              await expect(offline.getByTestId('connection-status')).toBeHidden();
            }
            // Проверяем ещё раз перед удалением, чтобы запоздалое событие во вкладке
            // не прошло за новое предложение установки после PWA.uninstall.
            await expect(install(page)).toHaveCount(0);
            expect(await page.evaluate(()=>(window as any).__flowRaPwa.prompt)).toBeNull();
          } finally {
            // Если проверка внутри launch() упала, окно уже открыто, но ссылка на него не вернулась.
            try {
              const opened=context.pages().filter(p=>!existingPages.has(p));
              await Promise.all(opened.map(p=>p.close()));
            } finally {
              await cdp.send('PWA.uninstall',app);
            }
          }
          await expectAbsent();
        });
        if (attempt===1) {
          await test.step('После удаления Chrome снова предлагает установку',expectOffer);
        }
      }
    });
  });
});
