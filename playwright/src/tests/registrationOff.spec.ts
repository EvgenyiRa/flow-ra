import { test, expect, Page, Locator } from '@playwright/test';
import {
  generateValidPassword,
  getUserByLogin,
  submitRegistrationForm,
  restorePasswordAndLogin,
  loadGen,
  logIn,
  logOut,
  navigateToMenuItem,
  TestUserData,
} from './utils/helpers';
import { closeModals, expectAlertPlus } from './utils/contacts';
import { isLdapMode, ldapCreateUser } from './utils/ldap';
import { TestEnv, setupTestEnv, teardownTestEnv, openAppFreshLogin } from './utils/testEnv';
import query from '../db_apis/query';

// ═══════════════════════════════════════════════════════════════════════════
// Регистрация на странице входа выключена: REGISTRATION_OFF=1 в env backend_l1 (configs.json).
// Тесты идут, только если стенд запущен с этим ключом (иначе пропускаются): после смены ключа контейнер
// backend_l1 надо пересоздать (run_docker_dev.sh). Работают и при входе через LDAP (backend_l2 LDAP_RUN=1).
// Остальные spec-файлы в этом режиме без LDAP создают пользователей в БД и назначают пароль через восстановление доступа:
//   npm run test:regoff  (= npx playwright test tests/registrationOff.spec.ts --project=chromium)
// ═══════════════════════════════════════════════════════════════════════════

const SKIP_MSG =
  'Стенд запущен без REGISTRATION_OFF=1: задайте его в env backend_l1 (configs.json) и пересоздайте контейнер backend_l1';
// право Admin (rep_rights)
const ADMIN_RIGHT_ID = 1004;
// текст srv.regDisabled (frontend/src/messages.js, ru)
const REG_DISABLED_TXT = /Регистрация новых пользователей отключена/;

const STAMP = Date.now().toString(36);
// администратор - создаётся в БД (регистрации нет), пароль задаётся через «Забыли пароль?»
const ADMIN: TestUserData = {
  fio: 'Тестовый Администратор',
  login: `regoffadm_${STAMP}`,
  email: `regoffadm_${STAMP}@example.com`,
  password: generateValidPassword(),
};
// пользователь, которого добавляет администратор (пароль генерирует форма)
const ADDED: TestUserData = {
  fio: 'Тестовый Добавленный',
  login: `regoffnew_${STAMP}`,
  email: `regoffnew_${STAMP}@example.com`,
  password: '',
};
// попытки самостоятельной регистрации - пользователь создаваться не должен
const REG_FORM: TestUserData = {
  fio: 'Регистрация Через Форму',
  login: `regoffreg_${STAMP}`,
  email: `regoffreg_${STAMP}@example.com`,
  password: generateValidPassword(),
};
const REG_DIRECT: TestUserData = {
  fio: 'Регистрация Без Формы',
  login: `regoffdir_${STAMP}`,
  email: `regoffdir_${STAMP}@example.com`,
  password: generateValidPassword(),
};

const regLink = (page: Page) => page.locator('a[title="Перейти к регистрации"]');
const restoreLink = (page: Page) => page.locator('a[title="Перейти к восстановлению пароля"]');

// ввод в поле React-формы (BootstrapInput) - как в fillRegistrationForm
const setInputValue = async (input: Locator, value: string) => {
  await input.evaluate((el: HTMLInputElement, v: string) => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }, value);
};

// право Admin и пометка тестового пользователя (как registerAndLogin)
const grantAdmin = async (userId: number) => {
  await query.find0({
    sql: `INSERT INTO rep_users_rights (user_id, right_id) VALUES ($1, $2)`,
    params: [userId, ADMIN_RIGHT_ID],
  });
  await query.find0({
    sql: `INSERT INTO rep_users_test (user_id, insdate) VALUES ($1, CURRENT_TIMESTAMP)`,
    params: [userId],
  });
};

// публичные настройки страницы входа (backend_l1 /auth/getconfig); null - не получены
const fetchEnterConfig = async (page: Page): Promise<any> => {
  return await page.evaluate(async () => {
    try {
      const r = await fetch('/auth/getconfig', { cache: 'no-store' });
      return (r.ok) ? (await r.json()) : null;
    } catch (e) {
      return null;
    }
  });
};

test.describe.serial('Регистрация выключена (REGISTRATION_OFF=1 в backend_l1)', () => {
  let env: TestEnv;
  let page: Page;

  test.beforeAll(async () => {
    env = await setupTestEnv({ usersCount: 1 });
    page = env.pages[0];
    await loadGen(page);
    const cfg = await fetchEnterConfig(page);
    console.log('[regOff] /auth/getconfig:', JSON.stringify(cfg));
    test.skip(cfg?.registrationOff !== true, SKIP_MSG);
  });

  test.afterAll(async () => {
    // cleanupUser удаляет и права, коды email, журналы (в т.ч. где администратор - изменивший)
    await teardownTestEnv(env, [ADDED, ADMIN, REG_FORM, REG_DIRECT]);
  });

  test('Страница входа: ссылки «Регистрация» нет, «Забыли пароль?» есть', async () => {
    // ссылка скрыта до ответа /auth/getconfig - проверяем после него
    const cfgResponse = page.waitForResponse((r) => r.url().includes('/auth/getconfig'), { timeout: 20_000 });
    await loadGen(page);
    const resp = await cfgResponse;
    expect(resp.status()).toBe(200);
    expect(await resp.json()).toEqual({ registrationOff: true });
    await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
    await expect(restoreLink(page)).toBeVisible();
    // время на применение ответа (setState) - затем ссылки быть не должно
    await page.waitForTimeout(1_000);
    await expect(regLink(page)).toHaveCount(0);
  });

  test('Регистрация в обход скрытой ссылки: backend_l1 отказывает, пользователь не создан', async () => {
    await test.step('Прямой запрос /auth/gen setUser без капчи: отказ srv.regDisabled до проверки капчи', async () => {
      // с включённой регистрацией такой запрос получил бы 404 (нет капчи)
      const res = await page.evaluate(async (body) => {
        const r = await fetch('/auth/gen', { method: 'POST', body: JSON.stringify(body) });
        return { status: r.status, bytes: Array.from(new Uint8Array(await r.arrayBuffer())) };
      }, { funcName: 'setUser', typeAction: 'add', ...REG_DIRECT, lang: 'ru' });
      expect(res.status, 'Отказ - ответом 200 с ошибкой (страница покажет текст), не 404').toBe(200);
      // ответ - msgpack {data:{err:'srv.regDisabled'}}: строки в нём - как есть (UTF-8)
      expect(Buffer.from(res.bytes).toString('utf8')).toContain('srv.regDisabled');
      expect(await getUserByLogin(REG_DIRECT.login), 'Пользователь не должен быть создан').toBeNull();
    });

    await test.step('Страница, открытая до выключения регистрации (ссылка видна): форма с верной капчей - отказ с пояснением', async () => {
      // имитация старой страницы: /auth/getconfig отвечает «регистрация включена», сервер - настоящий
      await page.route('**/auth/getconfig', (route) => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ registrationOff: false }),
      }));
      try {
        await loadGen(page);
        // та же страница с ответом «включена» ссылку показывает - её отсутствие в первом тесте не случайно
        await expect(regLink(page), 'При registrationOff:false ссылка «Регистрация» должна быть видна').toBeVisible({ timeout: 15_000 });
        await submitRegistrationForm(page, REG_FORM);
        await expectAlertPlus(page, REG_DISABLED_TXT);
        expect(await getUserByLogin(REG_FORM.login), 'Регистрация через форму не должна создавать пользователя').toBeNull();
        await closeModals(page);
      } finally {
        await page.unroute('**/auth/getconfig');
      }
    });
  });

  test('Администрирование: администратор добавляет пользователя, тот входит', async () => {
    // вход через LDAP: пароль проверяет домен - администратор и добавленный пользователь входят учетными записями каталога
    const ldap = isLdapMode();
    let addedUserId = 0;

    if (ldap) {
      await test.step('LDAP: администратор - пользователь каталога, первый вход создаёт его в приложении; право Admin', async () => {
        await ldapCreateUser(ADMIN);
        await loadGen(page);
        await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
        await logIn(page, ADMIN);
        const admin = await getUserByLogin(ADMIN.login);
        expect(admin, 'Первый вход паролем домена должен создать пользователя приложения').not.toBeNull();
        await grantAdmin(Number(admin!.user_id));
        // права читаются при входе
        await openAppFreshLogin(page, ADMIN);
      });
    }
    else {
      await test.step('БД: администратор (статус 4, без пароля) и право Admin', async () => {
        const created = await query.find0({
          sql: `INSERT INTO rep_users (fio, login, password, email, status, hash)
                VALUES ($1, $2, 'x', $3, 4, md5(random()::text || clock_timestamp()::text))
                RETURNING user_id`,
          params: [ADMIN.fio, ADMIN.login, ADMIN.email],
        });
        expect(created.length).toBe(1);
        await grantAdmin(Number(created[0].user_id));
      });

      await test.step('«Забыли пароль?» работает: пароль администратора задан, вход выполнен', async () => {
        await loadGen(page);
        await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
        // капча генерируется не чаще раза в 3 секунды (предыдущий тест её получал)
        await page.waitForTimeout(3_500);
        await restorePasswordAndLogin(page, ADMIN);
      });
    }

    await test.step('«Администрирование» -> «Добавить строку»: форма добавления учетной записи', async () => {
      await navigateToMenuItem(page, 'Администрирование', { exact: true });
      await expect(page).toHaveURL(/#\/admin/);
      await expect(page.locator('table#tabUsers')).toBeVisible({ timeout: 20_000 });
      await page.locator('li.tableDBaddRow[id="tabUsers"] a.tableDBaddRow').first().click();
      const card = page.locator('.modal.show').filter({ hasText: 'Добавление учетной записи' });
      await expect(card).toBeVisible({ timeout: 10_000 });
      await setInputValue(card.locator('#inputName'), ADDED.fio);
      await setInputValue(card.locator('#inputLogin'), ADDED.login);
      await setInputValue(card.locator('#inputEmail'), ADDED.email);
      // пароль новой учетной записи генерирует форма (поле только для чтения)
      ADDED.password = await card.locator('#inputPassword').inputValue();
      expect(ADDED.password.length, 'Форма должна сгенерировать пароль').toBeGreaterThanOrEqual(8);
      await card.locator('button').filter({ hasText: /^\s*Добавить\s*$/ }).click();
      await expect(card, 'Форма закрывается после добавления').toBeHidden({ timeout: 15_000 });
    });

    await test.step('Пользователь создан: ФИО/email, статус 4 (активен)', async () => {
      await expect(async () => {
        const user = await getUserByLogin(ADDED.login);
        expect(user, 'Пользователь, добавленный администратором, не найден в rep_users').not.toBeNull();
        expect(user!.fio).toBe(ADDED.fio);
        expect(user!.email).toBe(ADDED.email.toLowerCase());
        expect(Number(user!.status)).toBe(4);
        addedUserId = Number(user!.user_id);
      }).toPass({ timeout: 15_000 });
    });

    if (ldap) {
      await test.step('LDAP: добавленный входит паролем домена - в запись, созданную администратором', async () => {
        // пароль приложения при входе через домен не используется: учетная запись каталога с тем же логином
        const domainUser: TestUserData = { ...ADDED, password: generateValidPassword() };
        await ldapCreateUser(domainUser);
        await logOut(page);
        await logIn(page, domainUser);
        const rows = await query.find0({
          sql: `SELECT user_id FROM rep_users WHERE lower(login) = lower($1)`,
          params: [ADDED.login],
        });
        expect(rows.length, 'Вход через домен не должен создавать вторую запись с тем же логином').toBe(1);
        expect(Number(rows[0].user_id)).toBe(addedUserId);
        await logOut(page);
      });
    }
    else {
      await test.step('Добавленный пользователь входит с выданным паролем', async () => {
        await logOut(page);
        await logIn(page, ADDED);
        await logOut(page);
      });
    }
  });
});
