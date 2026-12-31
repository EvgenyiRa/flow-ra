import {test,expect,Page} from '@playwright/test';
import {loadGen,registerAndLogin} from './utils/helpers';
import {makeTestUsers,setupTestEnv,teardownTestEnv,TestEnv} from './utils/testEnv';
import {goToContacts} from './utils/contacts';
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
  await page.addInitScript(({device,standalone})=>{
    const platform=(device==='iPhone')?'iPhone; CPU iPhone OS 27_0 like Mac OS X':'Macintosh; Intel Mac OS X 10_15_7';
    const browser=(device==='Chrome')?'Chrome/145.0.0.0 Safari/537.36':'Version/27.0 Safari/605.1.15';
    Object.defineProperty(navigator,'userAgent',{value:`Mozilla/5.0 (${platform}) AppleWebKit/605.1.15 ${browser}`});
    Object.defineProperty(navigator,'maxTouchPoints',{value:((device==='iPad') || (device==='iPhone'))?5:0});
    if ((device==='Mac') && (standalone)) {
      const matchMedia=window.matchMedia.bind(window);
      window.matchMedia=(query)=>matchMedia((query==='(display-mode: standalone)')?'all':query);
    } else if ((device==='iPhone') || (device==='iPad')) {
      Object.defineProperty(navigator,'standalone',{value:standalone});
    }
    Object.defineProperty(Notification,'permission',{value:'denied'});
    window.addEventListener('beforeinstallprompt',(event)=>{
      if (event.isTrusted) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    });
  },{device,standalone});
  await page.goto('/');
  await expect(page.locator('#user')).toBeVisible();
};

const install=(page:Page)=>page.getByRole('button',{name:'Установить приложение'});
const shimmer=(page:Page)=>page.locator('.sign-in-lips').evaluate((el)=>{
  const css=getComputedStyle(el,'::after');
  return {animation:css.animationName,mask:css.maskImage};
});

const dispatchInstallPrompt=(page:Page,counterKey='__installCalls')=>page.evaluate((key)=>{
  (window as any)[key]=0;
  const event=new Event('beforeinstallprompt',{cancelable:true});
  Object.assign(event,{prompt:async ()=>{(window as any)[key]++;}});
  window.dispatchEvent(event);
  return {
    defaultPrevented:event.defaultPrevented,
    stored:((window as any).__flowRaPwa?.prompt===event)
  };
},counterKey);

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
  });
  await page.goto('/');
  await expect(page.locator('#user')).toBeVisible();

  const manifestCheck=await page.evaluate(async ()=>{
    const links=Array.from(document.querySelectorAll('link[rel="manifest"]'));
    const href=links[0]?.getAttribute('href') || '';
    const res=await fetch(href,{cache:'no-store'});
    const contentType=res.headers.get('content-type') || '';
    const json=await res.json();
    const icons:Array<{src:string;sizes:string;status:number;type:string}>=[];
    for (const icon of (Array.isArray(json.icons))?json.icons:[]) {
      const iconUrl=new URL(icon.src,res.url).href;
      const iconRes=await fetch(iconUrl,{cache:'no-store'});
      icons.push({
        src:icon.src,
        sizes:icon.sizes,
        status:iconRes.status,
        type:iconRes.headers.get('content-type') || ''
      });
    }
    return {
      linkCount:links.length,
      href,
      status:res.status,
      contentType,
      name:json.name,
      shortName:json.short_name,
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
  expect(manifestCheck.startUrl).toBe('/');
  expect(manifestCheck.scope).toBe('/');
  expect(manifestCheck.display).toBe('standalone');
  expect(manifestCheck.icons.map(i=>i.sizes)).toEqual(expect.arrayContaining(['192x192','512x512']));
  for (const icon of manifestCheck.icons) {
    expect(icon.status).toBe(200);
    expect(icon.type).toMatch(/image\/png/i);
  }

  // Service Worker зарегистрирован один раз на /sw.js (без dev-sw.js от VitePWA).
  await expect.poll(()=>page.evaluate(async ()=>{
    const regs=await navigator.serviceWorker.getRegistrations();
    return regs.map((r)=>{
      const worker=r.active || r.waiting || r.installing;
      return (worker)?new URL(worker.scriptURL).pathname:'';
    });
  }),{timeout:15_000}).toEqual(['/sw.js']);
});

test.describe.serial('Установка PWA для авторизованного пользователя',()=>{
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

  test('beforeinstallprompt во время автовосстановления сессии показывает кнопку в меню контактов и скрывает по appinstalled',async ()=>{
    const page=env.pages[0];
    await goToContacts(page);
    // Ждём сохранения last_menu в БД, чтобы после reload сразу открылось меню контактов.
    await expect.poll(async ()=>{
      const rows=await query.find0({
        sql:'SELECT last_menu FROM rep_users WHERE LOWER(login)=LOWER($1)',
        params:[user.login]
      });
      return rows[0]?.last_menu || '';
    },{timeout:10_000}).toBe('videochatgen');
    const sidebarInstall=page.locator('.pro-sidebar .sidebar-btn-wrapper').getByRole('button',{name:'Установить приложение'});
    await expect(sidebarInstall).toHaveCount(0);

    // При перезагрузке удерживаем authChallenge, чтобы гарантированно поймать numAuth===-1 (ни Enter, ни Aside не смонтированы).
    let held=false;
    let onAuthStarted:()=>void=()=>{};
    const authStarted=new Promise<void>((resolve)=>{onAuthStarted=resolve;});
    let releaseAuth:()=>void=()=>{};
    const authGate=new Promise<void>((resolve)=>{releaseAuth=resolve;});

    await page.routeWebSocket(/\/api(?:$|\?)/,(ws)=>{
      const server=ws.connectToServer();
      if (!held) {
        held=true;
        let firstChallenge=true;
        ws.onMessage(async (msg)=>{
          if ((firstChallenge) && (typeof msg==='string') && (msg.startsWith('authChallenge,'))) {
            firstChallenge=false;
            onAuthStarted();
            await authGate;
          }
          server.send(msg);
        });
      }
    });

    try {
      const reloadPromise=page.reload({waitUntil:'domcontentloaded'});
      await authStarted;
      // В момент восстановления сессии форма входа и сайдбар ещё не смонтированы, но store уже подключён.
      await expect(page.locator('#user')).toHaveCount(0);
      await expect(page.locator('.pro-sidebar')).toHaveCount(0);
      await expect.poll(()=>page.evaluate(()=>typeof (window as any).__flowRaPwa?.onPrompt==='function')).toBe(true);

      expect(await dispatchInstallPrompt(page,'__restoreInstallCalls')).toEqual({
        defaultPrevented:true,
        stored:true
      });
      releaseAuth();
      await reloadPromise;

      // После восстановления авторизации открыто меню контактов и кнопка видна внизу сайдбара.
      await expect(page.locator('table#aside-contacts')).toBeVisible({timeout:20_000});
      await expect(sidebarInstall).toBeVisible();

      // Событие appinstalled сразу убирает кнопку из меню контактов.
      await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
      await expect(sidebarInstall).toHaveCount(0);
      expect(await page.evaluate(()=>(window as any).__flowRaPwa?.prompt)).toBeNull();

      // Повторное событие -> однократный вызов prompt() по клику в меню контактов.
      expect(await dispatchInstallPrompt(page,'__sidebarInstallCalls')).toEqual({
        defaultPrevented:true,
        stored:true
      });
      await expect(sidebarInstall).toBeVisible();
      await sidebarInstall.click();
      await expect(sidebarInstall).toHaveCount(0);
      expect(await page.evaluate(()=>({
        calls:(window as any).__sidebarInstallCalls,
        prompt:(window as any).__flowRaPwa?.prompt
      }))).toEqual({calls:1,prompt:null});
    } finally {
      releaseAuth();
      await page.unrouteAll({behavior:'ignoreErrors'}).catch(()=>{});
    }
  });
});
