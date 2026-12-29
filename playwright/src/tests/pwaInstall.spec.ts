import {test,expect,Page} from '@playwright/test';

test.use({locale:'ru-RU',ignoreHTTPSErrors:true});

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
    // Реальное событие установки Chromium не должно вмешиваться в сценарий Safari.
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

test('Chrome на Mac сохраняет исходный блик и вызывает установку по событию один раз',async ({page})=>{
  await openSignIn(page,'Chrome');
  expect((await shimmer(page)).animation).toBe('lip-iridescence');
  await expect(install(page)).toHaveCount(0);
  await page.evaluate(()=>{
    (window as any).__installCalls=0;
    const event=new Event('beforeinstallprompt',{cancelable:true});
    Object.assign(event,{prompt:async ()=>{(window as any).__installCalls++}});
    window.dispatchEvent(event);
  });
  await install(page).click();
  await expect(install(page)).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).__installCalls)).toBe(1);
});
