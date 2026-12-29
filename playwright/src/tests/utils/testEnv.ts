import { test, expect, chromium, Browser, BrowserContext, Page } from '@playwright/test';
import {
  startMockPushServer,
  stopMockPushServer,
  ensureAllConnections,
  closeAllConnections,
  cleanupUser,
  getPushServerPort,
  generateValidPassword,
  gotoSafe,
  loadGen,
  logIn,
  registerAndLogin,
  getUserByLogin,
  timeoutAsync,
  TestUserData,
} from './helpers';
import { isLdapMode, LDAP_MAX_LOGIN } from './ldap';

// ═══════════════════════════════════════════════════════════════════════════
// Общая инфраструктура запуска e2e-тестов (единая для всех *.spec.ts):
// браузер, контексты пользователей, моки push, регистрация и очистка пользователей.
// ═══════════════════════════════════════════════════════════════════════════

export type UserNum = 1 | 2 | 3;
export type TestUsers = Record<UserNum, TestUserData>;
export type TestUserIds = Partial<Record<UserNum, number>>;

/**
 * Данные трёх тестовых пользователей: логин/email `<prefix><N>_<timestamp>`, валидный пароль.
 * Вход через LDAP: логин - sAMAccountName (не длиннее 20 символов), длинный - с меткой времени в base36.
 */
export function makeTestUsers(
  prefix: string,
  fios: [string, string, string],
  timestamp: number = Date.now()
): TestUsers {
  const suffix = ((isLdapMode()) && (`${prefix}3_${timestamp}`.length > LDAP_MAX_LOGIN))
    ? timestamp.toString(36)
    : String(timestamp);
  const user = (n: UserNum): TestUserData => ({
    fio: fios[n - 1],
    login: `${prefix}${n}_${suffix}`,
    email: `${prefix}${n}_${suffix}@example.com`,
    password: generateValidPassword(),
  });
  return { 1: user(1), 2: user(2), 3: user(3) };
}

export interface TestEnv {
  browser: Browser;
  // contexts[0]/pages[0] - пользователь 1 и т.д.
  contexts: BrowserContext[];
  pages: Page[];
}

export interface TestEnvOptions {
  // количество пользователей (контекстов/страниц), по умолчанию 3
  usersCount?: number;
  // дополнительные аргументы запуска Chromium
  extraLaunchArgs?: string[];
}

/**
 * Скрипт, внедряемый во все страницы контекста:
 * подавление шумных ошибок SW/медиа, перехват postMessage в SW (имитация push на фронте),
 * мок pushManager.subscribe с endpoint на локальный mock push server.
 */
const initScript = (
  pushServerConfig: { port: number; host: string, userNum: number }
) => {
  try {
    // Массив для хранения перехваченных push-уведомлений
    (window as any).__receivedPushes = [];
    // Подавляем специфичные ошибки Service Worker, медиа и push в консоли
    const originalError = console.error;
    console.error = (...args: any[]) => {
      const firstArg = args[0];
      if (
        typeof firstArg === 'string' &&
        (firstArg.includes('ServiceWorker') ||
          firstArg.includes('MediaDevices') ||
          firstArg.includes('getUserMedia') ||
          firstArg.includes('push') ||
          firstArg.includes('Push'))
      ) {
        return;
      }
      if (
        firstArg instanceof Error &&
        (firstArg.message.includes('ServiceWorker') ||
          firstArg.message.includes('push') ||
          firstArg.message.includes('Push') ||
          firstArg.message.includes('subscription'))
      ) {
        return;
      }
      originalError.apply(console, args);
    };

    // ПЕРЕХВАТ postMessage на уровне ServiceWorker.prototype
    // Это ловит ВСЕ вызовы postMessage, включая registration.active.postMessage() из ws.js
    if (typeof ServiceWorker !== 'undefined') {
      const originalPostMessage = ServiceWorker.prototype.postMessage;
      (ServiceWorker.prototype as any).postMessage = function(this: ServiceWorker, message: any, ...rest: any[]) {
        // Если это push-уведомление от sendPwaPush (имеет title и body)
        if (message && message.title && message.body) {
          console.log('[Mock SW] Перехвачен postMessage:', message.title);
          (window as any).__receivedPushes.push({
            title: message.title,
            options: {
              body: message.body,
              icon: message.icon || '/logo192.png',
              badge: message.badge || '/favicon.ico',
              actions: message.actions || [],
              data: message.data || {},
            },
            timestamp: Date.now(),
          });
        }
        // Вызываем оригинальный метод с теми же аргументами
        return originalPostMessage.apply(this, [message, ...rest]);
      };
    }

    // Мокаем pushManager.subscribe для работы с Mock Push Server
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(async registration => {
        if (registration.pushManager) {
          (registration.pushManager as any).subscribe = async function(options: any) {
            console.log('[Mock] pushManager.subscribe вызван, генерируем валидную мок-подписку');
            // ВАЛИДНЫЙ ECDH P-256 ключ для p256dh (web-push шифрует payload через ECDH)
            let p256dhBuffer: ArrayBuffer;
            try {
              const keyPair = await crypto.subtle.generateKey(
                { name: 'ECDH', namedCurve: 'P-256' },
                true,
                ['deriveBits']
              );
              p256dhBuffer = await crypto.subtle.exportKey('raw', keyPair.publicKey);
            } catch (e) {
              // Фоллбэк: статический валидный ключ (если WebCrypto недоступен)
              console.warn('[Mock] Не удалось сгенерировать ECDH ключ, используем статический');
              p256dhBuffer = new Uint8Array([
                4, 158, 90, 181, 115, 48, 76, 75, 33, 214, 194, 104,
                88, 167, 38, 119, 242, 40, 75, 139, 138, 168, 204, 185,
                136, 126, 186, 148, 76, 209, 160, 87, 22, 109, 86, 250,
                81, 205, 93, 140, 148, 141, 210, 164, 75, 200, 117, 18,
                209, 197, 119, 244, 67, 226, 153, 142, 133, 211, 129, 39,
                115, 183, 237, 211, 95
              ]).buffer;
            }
            // 16-байтный auth ключ (случайный)
            const authBuffer = crypto.getRandomValues(new Uint8Array(16)).buffer;
            // endpoint на Mock Push Server (должен быть доступен ИЗ контейнера бэкенда)
            const endpoint = `http://${pushServerConfig.host}:${pushServerConfig.port}/push/${pushServerConfig.userNum}`;
            // ArrayBuffer -> base64url (как требует Web Push spec)
            const arrayBufferToBase64Url = (buffer: ArrayBuffer): string => {
              const bytes = new Uint8Array(buffer);
              let binary = '';
              for (let i = 0; i < bytes.byteLength; i++) {
                binary += String.fromCharCode(bytes[i]);
              }
              return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            };
            const mockSubscription = {
              endpoint: endpoint,
              expirationTime: null,
              options: options || { userVisibleOnly: true },
              getKey: function(name: string) {
                if (name === 'p256dh') return p256dhBuffer;
                if (name === 'auth') return authBuffer;
                return null;
              },
              unsubscribe: function() {
                return Promise.resolve(true);
              },
              toJSON: function() {
                return {
                  endpoint: this.endpoint,
                  expirationTime: this.expirationTime,
                  keys: {
                    p256dh: arrayBufferToBase64Url(p256dhBuffer),
                    auth: arrayBufferToBase64Url(authBuffer)
                  }
                };
              }
            };
            console.log(`[Mock] Сгенерирована подписка с endpoint: ${endpoint}`);
            return Promise.resolve(mockSubscription);
          };
        }
      }).catch((e) => {
        console.warn('[Mock] Ошибка инициализации pushManager:', e);
      });
    }
  } catch (e) {
    console.warn('[InitScript] Error:', e);
  }
};

/**
 * Запуск окружения (вызывать в beforeAll): соединения с БД/Redis, mock push server,
 * Chromium с фейковыми камерой/микрофоном, по контексту и странице на пользователя.
 */
export async function setupTestEnv(options: TestEnvOptions = {}): Promise<TestEnv> {
  const usersCount = options.usersCount ?? 3;
  console.log('[Test] beforeAll: инициализация');
  await ensureAllConnections();

  // Запускаем mock push server
  await startMockPushServer();

  const launchArgs = [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-blink-features=AutomationControlled',// Скрывает признаки автоматизации
    '--disable-features=IsolateOrigins,site-per-process',// Помогает с iframe/CORS
    '--disable-web-security',// На случай проблем с CORS в SW
    '--no-sandbox',// Обязательно для headless в Docker/CI
    '--disable-setuid-sandbox',
    ...(options.extraLaunchArgs || []),
  ];

  const browser = await chromium.launch({
    headless: !!process.env.CI,
    args: launchArgs,
  });

  // Слушатель краша браузера/страницы - поможет увидеть реальную причину падения
  browser.on('disconnected', () => {
    console.error('[FATAL] Browser disconnected/crashed!');
  });

  console.log('containerName', process.env.CONTAINER_NAME);

  const contexts: BrowserContext[] = [];
  const pages: Page[] = [];
  for (let i = 1; i <= usersCount; i++) {
    contexts.push(await createUserContext(browser, i));
  }
  for (const context of contexts) {
    pages.push(await context.newPage());
  }
  return { browser, contexts, pages };
}

/**
 * Контекст браузера пользователя userNum (отдельный профиль: свои localStorage/cookies/SW):
 * разрешения, локаль, моки push, слушатели крашей страниц.
 * Отдельно - например, для второго "устройства" пользователя со своим входом.
 */
export async function createUserContext(
  browser: Browser,
  userNum: number,
  options: { grantPermissions?: boolean } = {}
): Promise<BrowserContext> {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    permissions: (options.grantPermissions===false)?undefined:['notifications', 'camera', 'microphone', 'geolocation'],
    geolocation: {
      longitude: 37.6173, // Москва
      latitude: 55.7558
    },
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    viewport: { width: 1280, height: 720 },
    isMobile: false,
    serviceWorkers: 'allow',
    // Явно указываем user agent, чтобы SW не вел себя как в боте
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });
  const containerName = process.env.CONTAINER_NAME || '';
  await context.addInitScript(initScript, { port: getPushServerPort(), host: containerName, userNum });
  // Слушатели краша страниц
  context.on('page', (page) => {
    page.on('crash', () => console.error(`[FATAL] Page${userNum} crashed!`));
    page.on('pageerror', (err) => console.error(`[Page${userNum} Error]`, err.message));
  });
  return context;
}

/**
 * Остановка окружения (вызывать в afterAll): удаление пользователей из БД,
 * закрытие контекстов/браузера, соединений и mock push server.
 */
export async function teardownTestEnv(
  env: TestEnv | undefined,
  users: TestUserData[]
): Promise<void> {
  try {
    for (const user of users) {
      await cleanupUser(user.login);
    }
  } catch (err) {
    console.error('Ошибка очистки:', err);
  }
  for (const context of (env?.contexts || [])) {
    await context.close().catch(() => {});
  }
  await env?.browser?.close().catch(() => {});
  await closeAllConnections();
  await stopMockPushServer();
}

/**
 * Регистрация и активация всех тестовых пользователей (каждый на своей странице),
 * после чего в ids сохраняются их user_id. По окончании пользователи разлогинены.
 * Вход через LDAP - пользователи создаются в каталоге и входят паролем домена (registerAndLogin).
 */
export async function registerTestUsers(
  pages: Page[],
  users: TestUsers,
  ids: TestUserIds
): Promise<void> {
  const nums = (Object.keys(users).map(Number) as UserNum[]).sort();
  for (let i=0;i<nums.length;i++) {
    const n=nums[i];
    await test.step(`Регистрация и авторизация User${n}`, async () => {
      const page = pages[n - 1];
      await loadGen(page);
      //регистрация с одного ip: капча не чаще одной в 3 секунды
      //(registerAndLogin при отказе повторяет попытку, пауза снижает число повторов); через LDAP капчи нет
      if ((i > 0) && (!isLdapMode())) {
        await timeoutAsync();
      }
      await registerAndLogin(page, users[n]);
    });
  }
  await test.step('Сохранение идентификаторов пользователей', async () => {
    for (const n of nums) {
      const u = await getUserByLogin(users[n].login);
      expect(u, `Пользователь ${users[n].login} должен существовать`).not.toBeNull();
      ids[n] = Number(u!.user_id);
    }
  });
}

/**
 * Открывает приложение (перезагрузка страницы) и гарантирует, что пользователь авторизован:
 * при сохранённом keyAuth ждём автоматического входа, иначе входим логином/паролем.
 */
export async function openAppLoggedIn(page: Page, user: TestUserData): Promise<void> {
  await loadGen(page);
  const sidebar = page.locator('.pro-sidebar').first();
  const hasKey = await page.evaluate(() => !!localStorage.getItem('keyAuth')).catch(() => false);
  if (hasKey) {
    //пока идёт авторизация по ключу, App показывает форму входа - ждём сайдбар
    const authorized = await sidebar.waitFor({ state: 'visible', timeout: 20_000 }).then(() => true).catch(() => false);
    if (authorized) {
      return;
    }
  }
  await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
  await logIn(page, user);
}

/**
 * Чистый вход логином/паролем (новый keyAuth) с закрытием прежнего соединения страницы.
 * Прежний keyAuth не используем: при входе с тем же ключом сервер привязывает его к новому соединению,
 * а если закрытие старого соединения обработано позже, привязка удаляется - страница перестаёт получать
 * события (входящие звонки, сообщения). С новым ключом такой гонки нет.
 */
export async function openAppFreshLogin(page: Page, user: TestUserData): Promise<void> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    // удалить можно только на странице приложения (about:blank - другой origin)
    await page.evaluate(() => localStorage.removeItem('keyAuth')).catch(() => {});
    // уход со страницы закрывает соединение: сервер завершает её звонки и запросы на вход
    await gotoSafe(page, 'about:blank');
    await loadGen(page);
    const hasKey = await page.evaluate(() => !!localStorage.getItem('keyAuth')).catch(() => false);
    if (!hasKey) {
      break;
    }
    //страница была не на приложении - ключ остался, удаляем его уже на приложении и повторяем
  }
  await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
  await logIn(page, user);
}

/**
 * Оживляет страницу после продуктового краха фронтенда (сайдбар пропал):
 * открывает новую вкладку в том же контексте и при необходимости входит заново.
 */
export async function revivePage(page: Page, context: BrowserContext, user: TestUserData): Promise<Page> {
  const sidebar = page.locator('.pro-sidebar').first();
  if (await sidebar.isVisible({ timeout: 3_000 }).catch(() => false)) {
    return page;
  }
  await page.close().catch(() => {});
  const fresh = await context.newPage();
  await loadGen(fresh);
  const loginInput = fresh.locator('#user');
  if (await loginInput.isVisible({ timeout: 15_000 }).catch(() => false)) {
    await fresh.waitForTimeout(3_000);
    await logIn(fresh, user);
  }
  return fresh;
}

// ═══════════════════════════════════════════════════════════════════════════
// Имитация push на фронте (массив window.__receivedPushes из initScript)
// ═══════════════════════════════════════════════════════════════════════════

export async function clearImitatedPushes(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as any).__receivedPushes = [];
  });
}

export async function getImitatedPushes(page: Page): Promise<any[]> {
  return await page.evaluate(() => (window as any).__receivedPushes || []);
}

export async function expectImitatedPush(
  page: Page,
  titleRe: RegExp,
  bodyRe: RegExp
): Promise<void> {
  await expect
    .poll(
      async () => {
        const pushes = await getImitatedPushes(page);
        return pushes.filter(
          (p: any) => titleRe.test(p.title || '') && bodyRe.test(p.options?.body || '')
        ).length;
      },
      {
        message: `Ожидалась имитация push: title~${titleRe}, body~${bodyRe}`,
        timeout: 25_000,
      }
    )
    .toBeGreaterThan(0);
}

export async function expectNoImitatedPush(
  page: Page,
  titleRe: RegExp,
  waitMs = 3_000
): Promise<void> {
  await page.waitForTimeout(waitMs);
  const pushes = await getImitatedPushes(page);
  const unwanted = pushes.filter((p: any) => titleRe.test(p.title || ''));
  if (unwanted.length > 0) {
    console.log('Найдены неожидавшиеся push:', JSON.stringify(unwanted, null, 2));
  }
  expect(
    unwanted.length,
    `Не ожидалась имитация push с title~${titleRe} (получено всего: ${pushes.length})`
  ).toBe(0);
}
