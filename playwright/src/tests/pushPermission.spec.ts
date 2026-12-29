import {test,expect,BrowserContext,Page} from '@playwright/test';
import {generateValidPassword,loadGen,logIn,registerAndLogin} from './utils/helpers';
import {createUserContext,setupTestEnv,teardownTestEnv,TestEnv} from './utils/testEnv';
import query from '../db_apis/query';

const login='push_'+Date.now().toString(36);
const user={login,fio:'Тест Уведомлений',email:login+'@example.com',password:generateValidPassword()};
let env:TestEnv, context:BrowserContext, page:Page, keyRequests:number;

test.beforeAll(async ()=>{
  env=await setupTestEnv({usersCount:1});
  await loadGen(env.pages[0]);
  await registerAndLogin(env.pages[0],user);
});

test.afterAll(async ()=>{
  await teardownTestEnv(env,[user]);
});

test.beforeEach(async ()=>{
  // Новый профиль без разрешений. Оставляем обычный мок pushManager.subscribe.
  context=await createUserContext(env.browser,2,{grantPermissions:false});
  page=await context.newPage();
  keyRequests=0;
  page.on('request',(req)=>{
    if (new URL(req.url()).pathname==='/auth/getpwapubkey') {
      keyRequests++;
    }
  });
});

test.afterEach(async ()=>{
  await context.close();
});

const prompt=()=>page.getByRole('dialog',{name:'Включить уведомления?'});
const enable=()=>page.getByRole('button',{name:'Получать уведомления',exact:true});
const calls=()=>page.evaluate(()=>(window as any).__pushPermissionCalls);

// Подменяем ответ системного окна. Разрешение меняется только по запросу приложения.
const openFirstVisit=async (answer:NotificationPermission)=>{
  await page.addInitScript((result:NotificationPermission)=>{
    let permission:NotificationPermission='default';
    const clicks:boolean[]=[];
    (window as any).__pushPermissionCalls=clicks;
    Object.defineProperty(Notification,'permission',{get:()=>permission});
    Notification.requestPermission=async ()=>{
      clicks.push(navigator.userActivation.isActive);
      permission=result;
      return result;
    };
  },answer);
  await loadGen(page);
  await expect(prompt()).toBeVisible();
  expect(await calls()).toEqual([]);
  expect(keyRequests).toBe(0);
};

const checkLogin=async (subscribed:boolean)=>{
  await logIn(page,user);
  const session=await page.evaluate(()=>localStorage.getItem('keyAuth'));
  const rows=await query.find0({
    sql:`SELECT a.pwa_endpoint, p.endpoint FROM rep_users_auth a
         LEFT JOIN rep_users_pwa_subscriptions p ON p.user_id=a.user_id AND p.endpoint=a.pwa_endpoint
         WHERE a.key_socket=$1`,
    params:[session]
  });
  const endpoint=(subscribed)?expect.stringMatching(/\/push\/2$/):null;
  expect(rows).toEqual([{pwa_endpoint:endpoint,endpoint}]);
  expect(keyRequests).toBe((subscribed)?1:0);
};

for (const answer of ['granted','denied','default'] as const) {
  test('Первый вход и ответ на запрос уведомлений — '+answer,async ()=>{
    await openFirstVisit(answer);
    await prompt().getByRole('button',{name:'Получать уведомления'}).click();
    await expect(prompt()).toBeHidden();
    if (answer==='default') {
      // Закрыли системное окно без ответа. Новый запрос возможен только вручную.
      await expect(enable()).toBeEnabled();
    } else {
      await expect(enable()).toHaveCount(0);
    }
    await checkLogin(answer==='granted');
    expect(await calls()).toEqual([true]);
  });
}

test('«Не сейчас» позволяет войти без запроса и подписки',async ()=>{
  await openFirstVisit('granted');
  await prompt().getByRole('button',{name:'Не сейчас'}).click();
  await expect(prompt()).toBeHidden();
  await expect(enable()).toBeEnabled();
  await checkLogin(false);
  expect(await calls()).toEqual([]);
});

test('После закрытия предложения можно включить уведомления вручную',async ()=>{
  await openFirstVisit('granted');
  await page.keyboard.press('Escape');
  await expect(prompt()).toBeHidden();
  expect(await calls()).toEqual([]);
  await page.reload();
  await expect(enable()).toBeVisible();
  await expect(prompt()).toBeHidden();
  await enable().click();
  await checkLogin(true);
  expect(await calls()).toEqual([true]);
});

test('Без Notification доступен вход без подписки',async ()=>{
  await page.addInitScript(()=>{Reflect.deleteProperty(window,'Notification')});
  await loadGen(page);
  expect(await page.evaluate(()=>typeof Notification)).toBe('undefined');
  await expect(prompt()).toBeHidden();
  await expect(enable()).toHaveCount(0);
  await checkLogin(false);
});
