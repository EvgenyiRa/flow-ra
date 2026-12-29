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
const enable=()=>page.locator('.sign-in-actions').getByRole('button',{name:'Получать уведомления',exact:true});
const confirm=()=>prompt().getByRole('button',{name:'Получать уведомления'}).click();
const calls=()=>page.evaluate(()=>(window as any).__pushPermissionCalls);

// Подменяем ответ системного окна. Разрешение меняется только по запросу приложения.
type Answer=NotificationPermission|'pending'|'error';
const openFirstVisit=async (answer:Answer)=>{
  await page.addInitScript((result:Answer)=>{
    let permission:NotificationPermission='default';
    const clicks:boolean[]=[];
    (window as any).__pushPermissionCalls=clicks;
    Object.defineProperty(Notification,'permission',{get:()=>permission});
    Notification.requestPermission=async ()=>{
      clicks.push(navigator.userActivation.isActive);
      if (result==='pending') {
        return new Promise<NotificationPermission>((resolve)=>{
          (window as any).__allowNotifications=()=>{
            permission='granted';
            resolve(permission);
          };
        });
      }
      if (result==='error') {
        throw new Error('Ошибка запроса');
      }
      permission=result;
      return result;
    };
  },answer);
  await loadGen(page);
  await expect(prompt()).toBeVisible();
  expect(await calls()).toEqual([]);
  expect(keyRequests).toBe(0);
};

const checkLogin=async (subscribed:boolean,expectedRequests=(subscribed)?1:0)=>{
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
  expect(keyRequests).toBe(expectedRequests);
};

for (const answer of ['granted','denied','default','error'] as const) {
  test('Первый вход и ответ на запрос уведомлений — '+answer,async ()=>{
    await openFirstVisit(answer);
    await confirm();
    if (answer==='denied') {
      await expect(prompt()).toContainText('Браузер заблокировал уведомления');
      await prompt().getByRole('button',{name:'Закрыть',exact:true}).click();
    } else if (answer!=='granted') {
      await expect(prompt()).toContainText((answer==='default')?'колокольчик':'Не удалось запросить разрешение');
      await expect(prompt().getByRole('button',{name:'Попробовать снова'})).toBeEnabled();
      await prompt().getByRole('button',{name:'Не сейчас'}).click();
    }
    await expect(prompt()).toBeHidden();
    if ((answer==='default') || (answer==='error')) {
      await expect(enable()).toBeEnabled();
    } else {
      await expect(enable()).toHaveCount(0);
    }
    await checkLogin(answer==='granted');
    expect(await calls()).toEqual([true]);
  });
}

test('Тихий запрос показывает подсказку и принимает позднее разрешение без второго запроса',async ()=>{
  await openFirstVisit('pending');
  await confirm();
  await expect(prompt()).toContainText('колокольчик');
  await prompt().getByRole('button',{name:'Не сейчас'}).click();
  await expect(prompt()).toBeHidden();
  await enable().click();
  await expect(prompt()).toContainText('колокольчик');
  expect(keyRequests).toBe(0);
  await page.evaluate(()=>(window as any).__allowNotifications());
  await expect(prompt()).toBeHidden();
  await checkLogin(true);
  expect(await calls()).toEqual([true]);
});

test('Неотвеченный запрос браузера не блокирует вход',async ()=>{
  await openFirstVisit('pending');
  await confirm();
  await prompt().getByRole('button',{name:'Не сейчас'}).click();
  await checkLogin(false);
  expect(await calls()).toEqual([true]);
});

test('После ошибки подписки можно повторить попытку без нового запроса разрешения',async ()=>{
  await page.route('**/auth/getpwapubkey',route=>route.fulfill({status:502}),{times:1});
  await openFirstVisit('granted');
  await confirm();
  await expect(prompt()).toContainText('подключить уведомления не удалось');
  await prompt().getByRole('button',{name:'Попробовать снова'}).click();
  await expect(prompt()).toBeHidden();
  await checkLogin(true,2);
  expect(await calls()).toEqual([true]);
});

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
