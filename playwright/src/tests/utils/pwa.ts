import {BrowserContext,chromium,expect,Page} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// Загрузка должна завершиться для всех модулей стартовой страницы, включая импорты Vite.
export async function waitForOfflineShell(page:Page) {
  await expect.poll(()=>page.evaluate(async ()=>{
    if (!navigator.serviceWorker?.controller) {
      return false;
    }
    const names=await caches.keys();
    const shellName=names.find(name=>name.startsWith('flow-ra-shell-v2-'));
    if (!shellName) {
      return false;
    }
    const shell=await caches.open(shellName);
    if (!(await shell.match('/index.html',{ignoreVary:true}))) {
      return false;
    }
    const modules=performance.getEntriesByType('resource').filter(entry=>{
      const u=new URL(entry.name);
      return (u.origin===location.origin) && (['script','link'].includes((entry as PerformanceResourceTiming).initiatorType))
        && (/^\/(?:assets|src|@vite|@fs|@id|node_modules)\//.test(u.pathname));
    });
    const stored=new Set((await shell.keys()).map(req=>req.url));
    if (names.includes('flow-ra-runtime-v2-dev')) {
      for (const req of await (await caches.open('flow-ra-runtime-v2-dev')).keys()) {
        stored.add(req.url);
      }
    }
    return (modules.length>0) && modules.every(entry=>stored.has(entry.name));
  }),{timeout:35_000}).toBe(true);
}

// Установка недоступна в инкогнито. Отделяем профиль и каталоги интеграции Linux
// от других запусков. HOME сохраняем для доверенного dev-CA в ~/.pki/nssdb.
export async function withPwaProfile(baseURL:string,run:(context:BrowserContext)=>Promise<void>) {
  const dir=await mkdtemp(join(tmpdir(),'flow-ra-pwa-'));
  try {
    const context=await chromium.launchPersistentContext(join(dir,'profile'),{
      channel:'chromium',
      headless:true,
      baseURL,
      locale:'ru-RU',
      ignoreHTTPSErrors:false,
      env:{
        ...process.env,
        XDG_DATA_HOME:join(dir,'data'),
        XDG_CONFIG_HOME:join(dir,'config'),
        XDG_CACHE_HOME:join(dir,'cache')
      },
      // Не ждём накопления статистики посещений. Событие и решение об установке даёт Chrome.
      args:['--bypass-app-banner-engagement-checks']
    });
    try {
      await run(context);
    } finally {
      await context.close();
    }
  } finally {
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  }
}
