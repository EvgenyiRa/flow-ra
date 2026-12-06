import { Page, expect, BrowserContext, Worker, test } from '@playwright/test';
import query from '../../db_apis/query';
import redis from '../../services/redis';
import database from '../../services/database';
//import configs from '../../configs/configs';
import {
  closeModals,
} from './contacts';
import {
  isLdapMode,
  ldapCreateUser,
  ldapDeleteUser,
} from './ldap';
import * as http from 'http';
import { AddressInfo } from 'net';

declare global {
  interface Window {
    __originalVisibilityDescriptor?: PropertyDescriptor;
  }
}

interface PushRequest {
    endpoint: string;
    headers: Record<string, string>;
    body: string;
    timestamp: number;
}

let pushServer: http.Server | null = null;
let receivedPushes: PushRequest[] = [];
let pushServerPort = 0;

export function getPushServerPort(): number {
  return pushServerPort; 
}

/**
 * Запускает локальный HTTP-сервер для приема push-запросов от бэкенда
 */
export async function startMockPushServer(): Promise<number> {
    if (pushServer) return pushServerPort;
    
    receivedPushes = [];
    
    pushServer = http.createServer((req, res) => {
        // web-push отправляет POST с зашифрованным телом
        if (req.method === 'POST') {
            const chunks: Buffer[] = [];
            req.on('data', chunk => chunks.push(chunk));
            req.on('end', () => {
                const bodyBuffer = Buffer.concat(chunks);                
                // 🔧 Конвертируем Buffer в строку
                // Для web-push это будет зашифрованный payload (выглядит как "мусор"),
                // но для тестов нам важно хотя бы иметь строковое представление
                const bodyString = bodyBuffer.toString('utf-8');                
                const headers: Record<string, string> = {};
                for (const [key, value] of Object.entries(req.headers)) {
                    headers[key] = Array.isArray(value) ? value.join(', ') : (value || '');
                }
                
                receivedPushes.push({
                    endpoint: req.url || '',
                    headers,
                    body:bodyString,
                    timestamp: Date.now()
                });
                
                console.log(`[MockPush] Получен push-запрос: ${req.url}`);
                
                // web-push ожидает 201 Created при успешной доставке
                res.writeHead(201, { 'Content-Type': 'text/plain' });
                res.end('OK');
            });
        } else {
            res.writeHead(405);
            res.end('Method Not Allowed');
        }
    });
    
    return new Promise((resolve) => {
        pushServer!.listen(0, '0.0.0.0', () => {
            const addr = pushServer!.address() as AddressInfo;
            pushServerPort = addr.port;
            console.log(`[MockPush] Сервер запущен на порту ${pushServerPort}`);
            resolve(pushServerPort);
        });
    });
}

/**
 * Возвращает все полученные push-запросы
 */
export function getReceivedPushes(): PushRequest[] {
    return [...receivedPushes];
}

/**
 * Очищает список полученных push-запросов
 */
export function clearReceivedPushes(): void {
    receivedPushes = [];
}

/**
 * Останавливает mock push server
 */
export async function stopMockPushServer(): Promise<void> {
    if (pushServer) {
        await new Promise<void>((resolve) => {
            pushServer!.close(() => resolve());
        });
        pushServer = null;
        pushServerPort = 0;
    }
}

/**
 * Singleton-флаги состояния соединений.
 * Каждый worker-процесс Playwright имеет свою копию этих переменных,
 * поэтому инициализация происходит один раз на worker.
 */
let dbInitialized = false;
let dbInitPromise: Promise<boolean> | null = null;

/**
 * Ленивая инициализация соединения с БД.
 * Вызывается автоматически при первом запросе к БД.
 * Использует Promise-кэш, чтобы параллельные вызовы не создавали несколько пулов.
 */
export async function ensureDbConnection(): Promise<void> {
  if (dbInitialized) return;
  
  if (dbInitPromise) {
    await dbInitPromise;
    return;
  }
  
  dbInitPromise = (async () => {
    try {
      // getPoolPromise() возвращает undefined если пул не создан;
      // пул, закрытый closeAllConnections() предыдущего spec-файла в этом же воркере, не годится - создаём заново
      const existingPool: any = database.getPoolPromise?.();
      if ((existingPool) && (!existingPool.ended) && (!existingPool.ending)) {
        dbInitialized = true;
        return true;
      }
      
      console.log('[Test Worker] Инициализация соединения с БД...');
      const result = await database.initialize();
      if (!result) {
        throw new Error('Не удалось инициализировать пул БД');
      }
      dbInitialized = true;
      console.log('[Test Worker] Соединение с БД установлено');
      return true;
    } catch (err) {
      console.error('[Test Worker] Ошибка инициализации БД:', err);
      dbInitPromise = null;
      throw err;
    }
  })();
  
  await dbInitPromise;
}

/**
 * Проверка соединения с Redis.
 * Redis-клиент в redis.js подключается автоматически при require
 * через client.connect().then(...), поэтому здесь только проверяем доступность.
 */
export async function ensureRedisConnection(): Promise<void> {
  try {
    // клиент закрыт closeAllConnections() предыдущего spec-файла в этом же воркере - подключаемся снова
    if (!redis.client.isOpen) {
      await redis.client.connect().catch((err: any) => {
        console.error('[Test Worker] Повторное подключение к Redis не удалось:', err);
      });
    }
    // redis.client уже создан при импорте redis.js, но мог не успеть подключиться
    // Делаем ping для проверки готовности
    let attempts = 0;
    const maxAttempts = 10;
    while (attempts < maxAttempts) {
      try {
        await redis.client.ping();
        return;
      } catch {
        attempts++;
        await new Promise(r => setTimeout(r, 500));
      }
    }
    throw new Error('Redis не отвечает после попыток ожидания');
  } catch (err) {
    console.error('[Test Worker] Ошибка соединения с Redis:', err);
    throw err;
  }
}

/**
 * Единая точка входа для проверки всех соединений.
 * Вызывается в beforeAll каждого тестового describe-блока.
 */
export async function ensureAllConnections(): Promise<void> {
  await ensureDbConnection();
  await ensureRedisConnection();
}

/**
 * Закрытие соединений в конце всего тестового прогона (для данного worker-процесса).
 * Вызывается в afterAll.
 */
export async function closeAllConnections(): Promise<void> {
  try {
    if (dbInitialized) {
      await database.close();
      dbInitialized = false;
      dbInitPromise = null;
      console.log('[Test Worker] Соединение с БД закрыто');
    }
  } catch (err) {
    console.error('[Test Worker] Ошибка закрытия БД:', err);
  }
  
  try {
    if (redis.client?.isOpen) {
      await redis.client.quit();
      console.log('[Test Worker] Соединение с Redis закрыто');
    }
  } catch (err) {
    console.error('[Test Worker] Ошибка закрытия Redis:', err);
  }
}

/**
 * Генерирует валидный пароль по правилам из system.js
 */
export function generateValidPassword(): string {
  const charsetS = '!@)#$%^-_*+=.,(';
  const charsetA = 'ABCDEFGHIJKLMNPQRSTUVWXYZ';
  const charsetN = '123456789';
  const charsetAll = charsetA + 'abcdefghijklmnpqrstuvwxyz' + charsetN;

  const rnd = (s: string) => s[Math.floor(Math.random() * s.length)];
  let password = rnd(charsetA) + rnd(charsetN);
  for (let i = 0; i < 6; i++) password += rnd(charsetAll);
  password += rnd(charsetS);
  return password;
}

/**
 * Получить код активации из rep_users_email для указанного email
 */
export async function getActivationCode(email: string): Promise<string | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT code FROM rep_users_email
          WHERE email = $1
          ORDER BY insdate DESC
          LIMIT 1`,
    params: [email]
  });
  
  return rows.length > 0 ? rows[0].code : null;
}

/**
 * Проверить, что пользователь создан в rep_users
 */
export async function getUserByLogin(login: string): Promise<any | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT * FROM rep_users WHERE login = $1`,
    params: [login]
  });
  
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Получить статус пользователя
 */
export async function getUserStatus(login: string): Promise<number | null> {
  const user = await getUserByLogin(login);
  return user ? Number(user.status) : null;
}

/**
 * Проверить запись авторизации в rep_users_auth
 */
export async function getUserAuthRecord(userId: number): Promise<any | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT * FROM rep_users_auth 
          WHERE user_id = $1 AND state = true 
          ORDER BY insdate DESC LIMIT 1`,
    params: [userId]
  });
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Получить текст капчи из Redis по ключу captcha_<captchaKey>
 */
export async function getCaptchaText(captchaKey: string): Promise<string | null> {
  await ensureRedisConnection();
  try {
    const raw = await redis.client.get(`captcha_${captchaKey}`);
    if (!raw) return null;
    
    const obj = JSON.parse(raw);
    return obj.text ?? null;
  } catch (err) {
    console.error('Ошибка получения капчи из Redis:', err);
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Двухфакторная аутентификация: код входа уходит на email и хранится только в Redis
// (hash auth2fa_<token> {userId, code, tries, time}, живёт 3 минуты, см. backend_l2/forApi/auth2fa.js)
// ═══════════════════════════════════════════════════════════════════════════

export const AUTH2FA_MAX_TRIES = 5;

export interface Auth2faEntry {
  key: string;
  token: string;
  userId: number;
  code: string;
  tries: number;
  time: number;
}

/**
 * Последний ожидающий код входа пользователя из Redis (или конкретный - по token).
 * null - кода нет (не отправлен, истёк, использован или исчерпаны попытки).
 */
export async function get2faEntry(login: string, token?: string): Promise<Auth2faEntry | null> {
  await ensureRedisConnection();
  const user = await getUserByLogin(login);
  if (!user) return null;
  const userId = Number(user.user_id);
  const toEntry = (key: string, h: any): Auth2faEntry | null => {
    if ((!h) || (!h.code) || (Number(h.userId) !== userId)) return null;
    return {
      key,
      token: key.substring('auth2fa_'.length),
      userId,
      code: String(h.code),
      tries: Number(h.tries),
      time: Number(h.time),
    };
  };
  if (token) {
    const key = `auth2fa_${token}`;
    return toEntry(key, await redis.client.hGetAll(key));
  }
  let best: Auth2faEntry | null = null;
  for await (const chunk of redis.client.scanIterator({ MATCH: 'auth2fa_*', COUNT: 200 })) {
    // redis@6 отдаёт пачки ключей, старые версии - по одному
    const keys: string[] = Array.isArray(chunk) ? chunk : [chunk];
    for (const key of keys) {
      const entry = toEntry(key, await redis.client.hGetAll(key));
      if ((entry) && ((best === null) || (entry.time > best.time))) {
        best = entry;
      }
    }
  }
  return best;
}

/**
 * Ждёт появления кода входа пользователя в Redis (excludeToken - ждать именно нового кода, не этого).
 */
export async function wait2faEntry(login: string, excludeToken?: string): Promise<Auth2faEntry> {
  let entry = null as Auth2faEntry | null;
  await expect(async () => {
    entry = await get2faEntry(login);
    expect(entry, `Код двухфакторной аутентификации для ${login} не найден в Redis`).not.toBeNull();
    if (excludeToken) {
      expect(entry!.token, 'Ожидался новый код двухфакторной аутентификации').not.toBe(excludeToken);
    }
  }).toPass({ timeout: 20_000 });
  return entry!;
}

/** Окно ввода кода двухфакторной аутентификации */
export function auth2faModal(page: Page) {
  return page.locator('.modal.show').filter({ has: page.locator('#auth2faCode') });
}

/** Заведомо неверный код той же длины */
export function wrong2faCode(code: string): string {
  return String((Number(code) + 1) % (10 ** code.length)).padStart(code.length, '0');
}

/**
 * Второй шаг входа: окно ввода кода -> код из Redis -> "Войти" -> окно закрылось.
 */
export async function pass2fa(page: Page, login: string): Promise<void> {
  const modal = auth2faModal(page);
  // код отправляется по SMTP до ответа сервера - окно может появиться не сразу
  await expect(modal).toBeVisible({ timeout: 30_000 });
  const entry = await wait2faEntry(login);
  await modal.locator('#auth2faCode').fill(entry.code);
  await modal.locator('#auth2faSubmit').click();
  await expect(modal).toBeHidden({ timeout: 15_000 });
}

/**
 * Удалить тестового пользователя из БД (cleanup)
 */
export async function cleanupUser(login: string): Promise<void> {
  //debugger;
  await ensureDbConnection();
  // вход через LDAP: пользователь теста создан и в каталоге (registerAndLogin) - удаляем и там,
  // даже если до входа в приложение дело не дошло
  if (isLdapMode()) {
    await ldapDeleteUser(login).catch((err) => {
      console.error(`[Test] Ошибка удаления пользователя каталога ${login}:`, err);
    });
  }
  const user = await getUserByLogin(login);
  if (!user) return;

  const userId = user.user_id;

  try {
    // Удаляем связанные данные в правильном порядке (с учётом FK-связей)
    const deleteQueries = [
      { sql: `DELETE FROM rep_users_email WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM rep_users_rights WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM rep_users_settings WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM rep_users_logs WHERE user_id = $1 OR user_id_changer = $1`, params: [userId] },
      { sql: `DELETE FROM rep_users_photo WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM rep_users_auth WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM rep_users_pwa_subscriptions WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM chat_groups_user_settings WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM chat_groups_members WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM chat_groups_admin WHERE user_id = $1 OR creator_id = $1`, params: [userId] },
      { sql: `DELETE FROM chat_users_block WHERE user_id = $1 OR creator_id = $1`, params: [userId] },
      { sql: `DELETE FROM chat_logs WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM chat_msgs_state WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM chat_msgs WHERE autor_id = $1`, params: [userId] },
      // постоянные блокировки входа в личную комнату звонков (владелец, заблокированный или кто заблокировал)
      { sql: `DELETE FROM chat_room_bans WHERE owner_id = $1 OR user_id = $1 OR creator_id = $1`, params: [userId] },
      //{ sql: `DELETE FROM chat_groups WHERE creator_id = $1`, params: [userId] },
    ];
    
    for (const q of deleteQueries) {
      await query.find0(q);
    }

    //удаляем данные групп созданные тестовым пользователем
    const groupsU=await query.find0({
        sql:`SELECT array_agg(id) ids
               FROM chat_groups
              WHERE creator_id = $1`,
        params: [userId]      
    });
    if ((groupsU.length>0) && (Array.isArray(groupsU[0].ids))) {
        const v_group_ids=groupsU[0].ids; 
        const deleteQueries = [
            { sql: `DELETE FROM chat_msgs_state
                     WHERE msg_id IN (SELECT id FROM chat_msgs WHERE chat_groups_id = ANY($1))`, params: [v_group_ids] },
            { sql: `DELETE FROM chat_msgs
                     WHERE chat_groups_id = ANY($1)`, params: [v_group_ids] },
            { sql: `DELETE FROM chat_groups_photo WHERE chat_groups_id = ANY($1)`, params: [v_group_ids] },
            { sql: `DELETE FROM chat_groups_admin WHERE chat_groups_id = ANY($1)`, params: [v_group_ids] },
            { sql: `DELETE FROM chat_groups_members WHERE chat_groups_id = ANY($1)`, params: [v_group_ids] },
            { sql: `DELETE FROM chat_groups_user_settings  WHERE chat_groups_id = ANY($1)`, params: [v_group_ids] },
            { sql: `DELETE FROM chat_groups_block WHERE group_id = ANY($1)`, params: [v_group_ids] },
            { sql: `DELETE FROM chat_groups WHERE id = ANY($1)`, params: [v_group_ids] },            
        ];
        for (const q of deleteQueries) {
            await query.find0(q);
        }    
    }

    const deleteQueries2 = [
      { sql: `DELETE FROM rep_users WHERE user_id = $1`, params: [userId] },
      { sql: `DELETE FROM rep_users_test WHERE user_id = $1`, params: [userId] },
    ];
    for (const q of deleteQueries2) {
      await query.find0(q);
    }
    
    console.log(`[Test] Пользователь ${login} (ID: ${userId}) удалён из БД`);
  } catch (err) {
    console.error(`[Test] Ошибка при удалении пользователя ${login}:`, err);
    throw err;
  }
}

/**
 * Очистить тестовые ключи captcha_* и ipinfo_* в Redis
 */
/*export async function cleanupRedis(): Promise<void> {
  await ensureRedisConnection();
  try {
    const patterns = ['captcha_*', 'ipinfo_*', 'ipinfo_bk_*'];
    for (const pattern of patterns) {
      const keys: string[] = [];
      for await (const key of redis.client.scanIterator({ MATCH: pattern })) {
        keys.push(key);
      }
      if (keys.length > 0) {
        await redis.client.del(keys);
        console.log(`[Test] Удалено ${keys.length} ключей по маске ${pattern} из Redis`);
      }
    }
  } catch (err) {
    console.error('[Test] Ошибка очистки Redis:', err);
    throw err;
  }
}*/

/**
 * Ожидает появления капчи и возвращает captchaKey из React-state
 */
export async function waitForCaptcha(page: Page): Promise<string> {
  await page.waitForSelector('input#captcha', {
    timeout: 15_000,
  });

  //await page.waitForTimeout(500);
  // Ждём, пока в React-файбере появится captchaKey
  await page.waitForFunction(() => {
    const input = document.querySelector('input#captcha');
    if (!input) return false;
    const fiberKey = Object.keys(input).find((k) =>
      k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')
    );
    if (!fiberKey) return false;
    let fiber: any = (input as any)[fiberKey];
    let attempts = 0;
    while (fiber && attempts < 30) {
      if (fiber.memoizedState?.memoizedState?.key) return true;
      if (fiber.stateNode?.state?.key) return true;
      fiber = fiber.return;
      attempts++;
    }
    return false;
  }, { timeout: 10_000 });

  const captchaKey = await page.evaluate(() => {
    const input = document.querySelector('input#captcha');
    if (!input) return null;
    
    const fiberKey = Object.keys(input).find((k) => 
      k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')
    );
    if (!fiberKey) return null;
    
    let fiber: any = (input as any)[fiberKey];
    let attempts = 0;
    
    while (fiber && attempts < 30) {
      if (fiber.memoizedState?.memoizedState?.key) return fiber.memoizedState.memoizedState.key;
      if (fiber.stateNode?.state?.key) return fiber.stateNode.state.key;
      fiber = fiber.return;
      attempts++;
    }
    return null;
  });

  if (!captchaKey) {
    throw new Error('Не удалось извлечь captchaKey из компонента');
  }
  
  return captchaKey;
}

/**
 * Заполняет форму регистрации через DOM, обходя React-controlled input
 */
export async function fillRegistrationForm(
  page: Page,
  data: { fio: string; login: string; email: string; password: string }
): Promise<void> {
  await page.waitForSelector('.modal.show', { timeout: 10_000 });

  await page.evaluate((d) => {
    const setNativeValue = (el: HTMLInputElement, value: string) => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      valueSetter?.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
    };

    const findInputByLabel = (label: string): HTMLInputElement | null => {
      const labels = Array.from(document.querySelectorAll('label'));
      const lbl = labels.find((l) => 
        l.textContent?.trim().toLowerCase().includes(label.toLowerCase())
      );
      if (!lbl) return null;
      
      const htmlFor = lbl.getAttribute('for');
      if (htmlFor) {
        const inp = document.getElementById(htmlFor) as HTMLInputElement;
        if (inp) return inp;
      }
      
      const parent = lbl.closest('.form-group, .mb-3, div');
      return parent?.querySelector('input') as HTMLInputElement ?? null;
    };

    const fioInput = findInputByLabel('ФИО');
    const loginInput = findInputByLabel('Логин');
    const emailInput = findInputByLabel('Email');
    const pwdInput = findInputByLabel('Пароль');

    if (fioInput) setNativeValue(fioInput, d.fio);
    if (loginInput) setNativeValue(loginInput, d.login);
    if (emailInput) setNativeValue(emailInput, d.email);
    if (pwdInput) setNativeValue(pwdInput, d.password);
  }, data);
}

/**
 * page.goto с повтором, если переход прервала навигация самого приложения
 * (например, location.reload() после выхода) - дожидаемся её и переходим ещё раз.
 */
export async function gotoSafe(page: Page, url: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await page.goto(url);
      return;
    } catch (err: any) {
      if ((attempt >= 3) || (!/interrupted by another navigation/i.test(String(err?.message || err)))) {
        throw err;
      }
      console.log(`[gotoSafe] переход на ${url} прерван другой навигацией, повтор ${attempt}`);
      await page.waitForLoadState('load').catch(() => {});
    }
  }
}

export async function loadGen(page: Page) {
  await gotoSafe(page, '/');
  // Ждём, пока страница полностью загрузится (сеть успокоится)
  //await page.waitForLoadState('networkidle');если подключается serviceWorker то эта строка ломает все, т.к. никогда не будет завершения
  // 1. Проверяем, выдано ли уже разрешение на push-уведомления
  // Если permission === 'granted', модалка с запросом разрешения не появится,
  // и мы можем сразу продолжить, не тратя 5 секунд на ожидание.
  const notificationPermission = await page.evaluate(() => {
    return typeof Notification !== 'undefined' ? Notification.permission : 'default';
  });
  console.log(`[loadGen] Notification.permission: ${notificationPermission}`);
  // 2. Если разрешение уже выдано — пропускаем ожидание модалки
  if (notificationPermission === 'granted') {
    console.log('[loadGen] Разрешение на уведомления уже выдано, пропускаем ожидание модалки');
    // Ждём, пока отрисуется форма логина или сайдбар (страница готова)
    await expect(
      page.locator('#user, .pro-sidebar').first()
    ).toBeVisible({ timeout: 10_000 });
    return;
  }
  // Проверяем, есть ли модальное окно. Если есть — жмём OK, если нет — пропускаем.
  const modal = page.locator('.modal.show');
  try {
    await modal.waitFor({ state: 'visible', timeout: 5_000 });
    // Модалка появилась — ищем в ней кнопку OK
    const okButton = modal.getByRole('button', { name: 'OK' });
    await okButton.waitFor({ state: 'visible', timeout: 3_000 });
    await okButton.click();
  } catch {
    // Модалки нет — ничего страшного, просто продолжаем
    console.log('Модальное окно не появилось, продолжаем без клика');
  }
} 

export async function logOut(page: Page) {
  if (page.url() === 'about:blank') {
    console.log(`[logOut] Страница на about:blank, возвращаемся в приложение...`);
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(1000); // Даем React и WebSocket время на инициализацию
  }
  await closeModals(page);
  // "Выход" (delAuth) сразу показывает форму входа, а после ответа сервера перезагружает страницу:
  // дожидаемся перезагрузки, иначе она прервёт следующий page.goto
  const reloaded = page.waitForEvent('load', { timeout: 15_000 }).catch(() => {
    console.log('[logOut] перезагрузка страницы после выхода не дождалась');
  });
  await navigateToMenuItem(page,'Выход');
  await reloaded;
  await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
}

export async function logIn(page: Page, TEST_DATA: any) {
  await page.locator('#user').fill(TEST_DATA.login);
  await page.locator('#password').fill(TEST_DATA.password);

  const loginBtn = page.locator('.but_enter, input[type="submit"][value="Войти"]').first();
  await loginBtn.click();

  // двухфакторная аутентификация: код из email (в тестах - из Redis).
  // Вход через LDAP - без кода: пароль проверяет домен, сессия создаётся сразу
  if (!isLdapMode()) {
    await pass2fa(page, TEST_DATA.login);
  }

  try {
    await expect(page.locator('#user')).toBeHidden({ timeout: 10_000 });
  } catch (err) {
    // в ошибке - причина отказа с формы входа ("Вход заблокирован...", "Сервис авторизации недоступен..." и т.п.)
    const reason = ((await page.locator('.divUsrPwd label').first().textContent({ timeout: 1_000 }).catch(() => null)) || '').trim();
    throw new Error(
      `Вход "${TEST_DATA.login}" не выполнен: ` +
      ((reason !== '')
        ? `форма входа: "${reason}"`
        : 'форма входа без сообщения - сервер оборвал соединение или не ответил (журналы backend_l1 и backend_l2)') +
      `\n${String((err as any)?.message || err)}`
    );
  }

  const keyAuth = await page.evaluate(() => localStorage.getItem('keyAuth'));
  expect(keyAuth, 'keyAuth не установлен после входа').toBeTruthy();

  await expect(async () => {
    const user = await getUserByLogin(TEST_DATA.login);
    const authRecord = await getUserAuthRecord(user!.user_id);
    expect(authRecord, 'Запись авторизации не найдена в rep_users_auth').not.toBeNull();
  }).toPass({ timeout: 15_000 });
  await expect(
    page.locator('table#aside-contacts, .pro-sidebar').first()
  ).toBeVisible({ timeout: 15_000 });
}

interface NavigateOptions {
  exact?: boolean;           // Точное совпадение текста (по умолчанию false)
  waitForSelector?: string;  // Селектор, который должен появиться после клика (например, 'h1', 'table#aside-contacts')
  timeout?: number;          // Таймаут ожидания после клика
}

/**
 * Универсальный метод для перехода по любому пункту бокового меню (ProSidebar).
 * Автоматически разворачивает меню и возвращает на "Главную", если пункт скрыт в подменю.
 */
export async function navigateToMenuItem(
  page: Page, 
  menuItemName: string | RegExp, 
  options: NavigateOptions = {}
): Promise<void> {
  const { exact = false, waitForSelector, timeout = 10_000 } = options;
  const proSidebar = page.locator('.pro-sidebar');
  // 1. Гарантированно разворачиваем сайдбар, если он свёрнут
  const isCollapsed = await proSidebar.evaluate((el) => el.classList.contains('collapsed')).catch(() => false);
  if (isCollapsed) {
    const menuToggle = page.locator('.btn-toggle').first();
    if (await menuToggle.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await menuToggle.click();
      await expect(proSidebar).not.toHaveClass(/collapsed/, { timeout: 3_000 });
    } else {
      // Фоллбэк для десктопа, если .btn-toggle отсутствует
      const expandIcon = proSidebar.locator('.menu-close').first();
      if (await expandIcon.isVisible({ timeout: 1_000 }).catch(() => false)) {
         await expandIcon.click();
         await page.waitForTimeout(500);
      }
    }
  }
  // 2. Ищем целевой пункт меню
  let targetItem = proSidebar.getByText(menuItemName, { exact }).first();
  // 3. Если пункт не виден, значит мы в подменю (например, menuType === 'videoChat').
  // Возвращаемся на Главную, чтобы отобразилось корневое меню (menuType === 'home').
  if (!(await targetItem.isVisible({ timeout: 2_000 }).catch(() => false))) {
    const homeItem = proSidebar.locator('a[title="Перейти на Главную"]').first();
    if (await homeItem.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await homeItem.click();
      //await page.waitForTimeout(500); // Ждём перерисовки SidebarContent
    }
  }
  // 4. Убеждаемся, что пункт появился, и кликаем
  await expect(targetItem).toBeVisible({ timeout: 5_000 });
  await targetItem.click();
  // 5. Опциональное ожидание результата перехода (например, загрузка новой страницы)
  if (waitForSelector) {
    await page.locator(waitForSelector).first().waitFor({ state: 'visible', timeout });
  }
}

/**
 * Создает Push-подписку в браузере и сохраняет её в БД.
 * Вызывать СТРОГО ДО logIn(), чтобы при авторизации сервер увидел existPP=true.
 */
export async function ensurePushSubscription(
    page: Page, 
    userId: number
): Promise<any> {
    await page.waitForFunction(
        () => navigator.serviceWorker && navigator.serviceWorker.controller,
        null,
        { timeout: 15_000 }
    );
    // Создаем мок-подписку с endpoint, указывающим на наш локальный сервер
    const mockEndpoint = `http://${process.env.CONTAINER_NAME}:${pushServerPort}/push/${userId}`;    
    const subscription = await page.evaluate((endpoint) => {
        return {
            endpoint: endpoint,
            expirationTime: null,
            keys: {
                // Валидные мок-ключи в формате base64url
                p256dh: 'BN5atbcwMESVl5p4Wl8mF5F38iiJS5uqjLmouYzrZb6UXNWMlNam0KXIeRLSxXf0Q-JlZv3SR-JTl9vTb18_',
                auth: 'q-sTnmZOVtdcpzQhsq-b-w'
            }
        };
    }, mockEndpoint);

    // Сохраняем подписку в БД
    try {
        await query.find0({
            params: [subscription.endpoint, subscription],
            sql: `INSERT INTO rep_users_pwa_subscriptions (endpoint, user_id, subscription) 
                  VALUES ($1, ${userId}, $2) 
                  ON CONFLICT (endpoint) DO UPDATE SET subscription = $2, user_id=${userId}, updated_at = CURRENT_TIMESTAMP`
        });
        console.log(`[Push] Мок-подписка для user_id=${userId} сохранена с endpoint: ${mockEndpoint}`);
    } catch (dbError) {
        console.error('[Push] Ошибка записи в БД:', dbError);
        throw dbError;
    }

    return subscription;
}

/**
 * Внедряет перехватчики в Service Worker для логирования push-уведомлений и кликов.
 * Также пробрасывает события showNotification на клиент (window) для проверки в тесте.
 */
/*export async function setupSWInterceptors(page: Page): Promise<void> {
  // Ждем регистрации Service Worker
  let sw: Worker | null = null;
  for (let i = 0; i < 30; i++) {
    const workers = page.context().serviceWorkers();
    if (workers.length > 0) {
      sw = workers[0];
      break;
    }
    await page.waitForTimeout(500);
  }
  if (!sw) throw new Error('Service Worker не зарегистрирован в течение 15 секунд');

  // 1. Внедряем логику в Service Worker
  // Используем (self as any), чтобы TypeScript не ругался на ServiceWorkerGlobalScope API
  await sw.evaluate(() => {
    const swSelf = self as any;
    
    swSelf.__swNotifications = [];
    swSelf.__swPushEvents = [];

    // Перехватываем showNotification (вызывается либо клиентом через postMessage, либо push event)
    const originalShow = swSelf.registration.showNotification.bind(swSelf.registration);
    swSelf.registration.showNotification = async (title: string, options: any) => {
      const record = { title, options, timestamp: Date.now() };
      swSelf.__swNotifications.push(record);
      
      // Пробрасываем на клиент, чтобы тест мог это прочитать
      const clients = await swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true });
      clients.forEach((client: any) => {
        client.postMessage({ type: 'sw-notification-shown', payload: record });
      });
      
      // В CI/Docker нативные уведомления могут не показываться или спамить, 
      // поэтому мы просто логируем их в наш массив и пробрасываем на клиент.
      // Если нужно реальное уведомление в OS, раскомментируйте строку ниже:
      // return originalShow(title, options); 
      return Promise.resolve(); 
    };

    // Перехватываем postMessage от клиента (ws.js sendPwaPush)
    swSelf.addEventListener('message', (event: any) => {
      if (event.data && event.data.title && event.data.body) {
        swSelf.__swPushEvents.push({ source: 'client-postMessage', data: event.data });
        // Симулируем то, что сделал бы реальный SW при получении push
        swSelf.registration.showNotification(event.data.title, {
          body: event.data.body,
          icon: event.data.icon,
          badge: event.data.badge,
          actions: event.data.actions,
          data: event.data.data
        });
      }
    });

    // Перехватываем push event (от сервера, если бы он дошел)
    swSelf.addEventListener('push', (event: any) => {
      const data = event.data?.json() || {};
      swSelf.__swPushEvents.push({ source: 'server-push', data });
      swSelf.registration.showNotification(data.title, {
        body: data.body,
        actions: data.actions,
        data: data.data
      });
    });

    // Перехватываем клики по уведомлениям
    swSelf.addEventListener('notificationclick', (event: any) => {
      swSelf.__swNotifications.push({ 
        type: 'click', 
        action: event.action, 
        timestamp: Date.now() 
      });
      event.notification.close();
      
      // Симулируем стандартную логику SW: фокус на окне или открытие нового
      event.waitUntil(
        swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList: any[]) => {
          for (const client of clientList) {
            if ('focus' in client) return client.focus();
          }
          if (swSelf.clients.openWindow) return swSelf.clients.openWindow('/');
        })
      );
    });
  });

  // 2. На клиенте (в окне) слушаем сообщения от SW
  await page.evaluate(() => {
    (window as any).__receivedPushes = [];
    navigator.serviceWorker.addEventListener('message', (event: any) => {
      if (event.data?.type === 'sw-notification-shown') {
        (window as any).__receivedPushes.push(event.data.payload);
      }
    });
  });
}*/

/**
 * Симулирует получение Push-уведомления от сервера (для сценария с закрытой вкладкой).
 */
export async function simulateServerPush(page: Page, payload: any): Promise<void> {
  const workers = page.context().serviceWorkers();
  if (workers.length === 0) throw new Error('Нет активного SW для симуляции push');
  
  await workers[0].evaluate((data) => {
    const swSelf = self as any;
    const event = new Event('push') as any;
    event.data = { 
      json: () => data, 
      text: () => JSON.stringify(data),
      arrayBuffer: () => new ArrayBuffer(0)
    };
    swSelf.dispatchEvent(event);
  }, payload);
}

/**
 * Симулирует клик по кнопке в Push-уведомлении.
 */
export async function simulateNotificationClick(page: Page, action: string): Promise<void> {
  const workers = page.context().serviceWorkers();
  if (workers.length === 0) throw new Error('Нет активного SW для симуляции клика');
  
  await workers[0].evaluate((actionName) => {
    const swSelf = self as any;
    const event = new Event('notificationclick') as any;
    event.action = actionName;
    event.notification = { close: () => {} };
    swSelf.dispatchEvent(event);
  }, action);
}

/**
 * Получает массив показанных уведомлений из SW.
 */
export async function getSWNotifications(page: Page): Promise<any[]> {
  const workers = page.context().serviceWorkers();
  if (workers.length === 0) return [];
  return await workers[0].evaluate(() => (self as any).__swNotifications || []);
}

/**
 * Делает страницу неактивной (visibilityState: 'hidden') путем создания и фокусировки фоновой вкладки.
 */
export async function blurPage(page: Page, context: BrowserContext): Promise<Page> {
  const blankPage = await context.newPage();
  await blankPage.goto('about:blank');
  await blankPage.bringToFront();
  await page.waitForTimeout(1000);
  let isHidden = await page.evaluate(() => document.visibilityState === 'hidden');        
  if (!isHidden) {
    console.log('[Test] Headless mode: браузер не скрыл вкладку, форсируем visibilitychange вручную');    
    await page.evaluate(() => {
      // 💾 СОХРАНЯЕМ оригинальный descriptor ПЕРЕД переопределением
      const originalDescriptor = Object.getOwnPropertyDescriptor(
        Document.prototype, 
        'visibilityState'
      );    
      if (originalDescriptor) {
        (window as any).__originalVisibilityDescriptor = originalDescriptor;
        console.log('💾 [blurPage] Сохранён оригинальный descriptor:', originalDescriptor);
      }    
      // Переопределяем моком
      Object.defineProperty(Document.prototype, 'visibilityState', {
        get: function() { return 'hidden'; },
        configurable: true
      });
      
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(
      () => document.visibilityState === 'hidden',
      { timeout: 3_000 }
    );
  }    
  await page.waitForTimeout(500);
  return blankPage;
}

/**
 * Возвращает фокус странице (visibilityState: 'visible').
 */
export async function focusPage(page: Page, blankPage: Page | null): Promise<void> {
  await page.bringToFront();
  if (blankPage)
    await blankPage.close();
  const debugInfo = await page.evaluate(() => {
    const descriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
    const info = {
      descriptorExists: !!descriptor,
      hasGetter: !!(descriptor && descriptor.get),
      getterString: descriptor?.get ? descriptor.get.toString() : null,
      visibilityStateBefore: document.visibilityState,
      prototypeHasProperty: 'visibilityState' in Document.prototype,
      ownPropertyOnDocument: Object.getOwnPropertyDescriptor(document, 'visibilityState'),
      deleted: false,
      visibilityStateAfter: undefined
    };
    console.log('🔍 [focusPage] Старт восстановления');    
    // ✅ ВОССТАНАВЛИВАЕМ оригинальный descriptor
    const originalDescriptor = (window as any).__originalVisibilityDescriptor;    
    if (originalDescriptor) {
      console.log('✅ [focusPage] Восстанавливаем оригинальный descriptor');
      Object.defineProperty(
        Document.prototype, 
        'visibilityState', 
        originalDescriptor
      );      
      // Очищаем хранилище
      delete (window as any).__originalVisibilityDescriptor;
    } else {
      console.warn('⚠️ [focusPage] Оригинальный descriptor не найден!');
      // Фоллбэк: просто удаляем мок (но это вернёт undefined)
      delete (Document.prototype as any).visibilityState;
    }    
    info.visibilityStateAfter = document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
    return info;
  });
  
  console.log('🔍 Diagnostic from browser:', debugInfo);
  await page.waitForFunction(
    () => document.visibilityState === 'visible',
    { timeout: 5_000 }
  );
  await page.waitForTimeout(500); // Ждем срабатывания visibilitychange и IntersectionObserver
}

export interface TestUserData {
  fio: string;
  login: string;
  email: string;
  password: string;
}

// публичные настройки страницы входа (backend_l1 /auth/getconfig) не меняются за прогон: ключи env - при создании контейнера
let registrationOffCache: boolean | null = null;

/**
 * Регистрация на странице входа выключена (REGISTRATION_OFF=1 в env backend_l1): ответ /auth/getconfig.
 * Настройки не получены - считаем включённой (как страница входа: ссылку показывает, отказ проверяет сервер).
 */
export async function isRegistrationOff(page: Page): Promise<boolean> {
  if (registrationOffCache !== null) {
    return registrationOffCache;
  }
  const url = new URL('/auth/getconfig', process.env.TARGET_URL || 'https://nginx-dev').toString();
  try {
    const res = await page.request.get(url, { ignoreHTTPSErrors: true, failOnStatusCode: false, timeout: 10_000 });
    if (res.ok()) {
      registrationOffCache = ((await res.json())?.registrationOff === true);
      console.log(`[Test] /auth/getconfig: registrationOff=${registrationOffCache}`);
      return registrationOffCache;
    }
    console.log(`[Test] /auth/getconfig: HTTP ${res.status()} - считаем регистрацию включённой`);
  } catch (err) {
    console.log('[Test] /auth/getconfig недоступен - считаем регистрацию включённой:', err);
  }
  return false;
}

/**
 * Форма регистрации на странице входа: заполнение, верная капча (из Redis) и отправка.
 * Генерация капчи ограничена бэкендом: "не чаще 1 раза в 3 секунды" - при быстрых подряд регистрациях
 * капча не создаётся, поэтому весь блок "форма -> капча -> отправка" повторяем, каждый раз перезаходя в форму.
 */
export async function submitRegistrationForm(page: Page, TEST_DATA: TestUserData): Promise<void> {
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // гасим возможный алерт ограничения частоты и прочие модалки
    await closeModals(page);

    // isVisible не ждёт (его timeout игнорируется) - появления ждём через waitFor
    const regLink = page.locator('a[title="Перейти к регистрации"]');
    if (await regLink.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true).catch(() => false)) {
      await regLink.click();
    }
    else if ((await page.locator('.modal.show .captcha-block').count() === 0) && (await isRegistrationOff(page))) {
      // ссылки нет, форма не открыта: иначе - 4 попытки и непонятная ошибка про капчу
      throw new Error(
        `Регистрация ${TEST_DATA.login} невозможна: на странице входа она выключена (REGISTRATION_OFF=1 в env backend_l1). ` +
        'Без входа через LDAP тесты регистрируют пользователей через форму - задайте REGISTRATION_OFF=0 ' +
        'и пересоздайте контейнер backend_l1 (run_docker_dev.sh)'
      );
    }

    const regModal = page
      .locator('.modal.show')
      .filter({ has: page.locator('.captcha-block') })
      .last();
    const captchaBlock = regModal.locator('.captcha-block');
    // блок капчи появляется только после её загрузки по HTTP; при ограничении частоты вместо формы - сообщение
    const limitMsg = page.locator('.modal.show').filter({ hasText: /не чаще 1 раза в 3 секунды/ });
    await captchaBlock.or(limitMsg).first().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    const captchaVisible = await captchaBlock.isVisible();
    if (!captchaVisible) {
      // капча не сгенерировалась - ждём окно ограничения и пробуем заново
      await closeModals(page);
      await page.waitForTimeout(3_500);
      if (attempt === maxAttempts) {
        throw new Error(
          `Не удалось получить капчу для ${TEST_DATA.login} за ${maxAttempts} попытки`
        );
      }
      continue;
    }

    await fillRegistrationForm(page, TEST_DATA);
    await expect(captchaBlock.locator('svg').first()).toBeVisible({ timeout: 10_000 });
    const captchaKey = await waitForCaptcha(page);
    let captchaText: string | null = null;
    for (let i = 0; i < 10; i++) {
      captchaText = await getCaptchaText(captchaKey);
      if (captchaText) break;
      await page.waitForTimeout(500);
    }
    expect(captchaText, 'Код капчи не найден в Redis').toBeTruthy();
    const captchaInput = regModal.locator('#captcha');
    await expect(captchaInput).toBeVisible();
    await captchaInput.fill(captchaText!.toUpperCase());

    const nextButton = regModal
      .locator('button')
      .filter({ hasText: /Далее|Сохранить|Отправить/ })
      .first();
    await expect(nextButton).toBeVisible();
    await nextButton.click();
    return;
  }
}

// ввод в поле React-формы восстановления доступа (BootstrapInput)
const setRestoreInputValue = async (input: import('@playwright/test').Locator, value: string) => {
  await input.evaluate((el: HTMLInputElement, v: string) => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }, value);
};

/**
 * «Забыли пароль?»: email, новый пароль, капча (из Redis) -> код из rep_users_email -> вход (с кодом 2FA).
 * Капча генерируется не чаще раза в 3 секунды с одного IP - при отказе повторяем.
 */
export async function restorePasswordAndLogin(page: Page, user: TestUserData): Promise<void> {
  const restoreLink = page.locator('a[title="Перейти к восстановлению пароля"]');
  const maxAttempts = 3;
  for (let attempt = 1; ; attempt++) {
    await closeModals(page);
    await restoreLink.click();
    const modal = page.locator('.modal.show').filter({ has: page.locator('.captcha-block') }).last();
    const captchaReady = await modal.locator('.captcha-block svg').first()
      .waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false);
    if (!captchaReady) {
      if (attempt >= maxAttempts) {
        throw new Error(`Не удалось получить капчу восстановления доступа за ${maxAttempts} попытки`);
      }
      await closeModals(page);
      await page.waitForTimeout(3_500);
      continue;
    }
    await setRestoreInputValue(modal.locator('#inputPhone'), user.email);
    await setRestoreInputValue(modal.locator('#inputPassword'), user.password);
    const captchaKey = await waitForCaptcha(page);
    let captchaText: string | null = null;
    await expect.poll(async () => (captchaText = await getCaptchaText(captchaKey)), { timeout: 5_000 }).toBeTruthy();
    await modal.locator('#captcha').fill(captchaText!.toUpperCase());
    await modal.locator('button').filter({ hasText: /Далее/ }).first().click();
    break;
  }
  const codeModal = page.locator('.modal.show').filter({ has: page.locator('#inputEmailCode') });
  await expect(codeModal, 'Окно ввода кода из письма не появилось').toBeVisible({ timeout: 30_000 });
  let code: string | null = null;
  await expect.poll(async () => (code = await getActivationCode(user.email)), { timeout: 15_000 }).toBeTruthy();
  await codeModal.locator('#inputEmailCode').fill(code!);
  await codeModal.locator('button').filter({ hasText: /Далее/ }).first().click();
  // после смены пароля страница входит по email/паролю - вход подтверждается кодом из письма
  await pass2fa(page, user.login);
  await expect(page.locator('#user')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('.pro-sidebar').first()).toBeVisible({ timeout: 15_000 });
}

/**
 * Вход через LDAP вместо регистрации: пользователь создаётся в каталоге, первый вход паролем домена
 * создаёт пользователя приложения (ФИО и email - из каталога). Затем те же проверки и выход, что у registerAndLogin.
 */
async function registerAndLoginLdap(page: Page, TEST_DATA: TestUserData): Promise<void> {
  await test.step(`1. Пользователь каталога LDAP вместо регистрации (${TEST_DATA.login})`, async () => {
    await ldapCreateUser(TEST_DATA);
    expect(await getUserByLogin(TEST_DATA.login), 'До первого входа пользователя приложения быть не должно').toBeNull();
  });

  await test.step(`2. Первый вход паролем домена, без кода на email (${TEST_DATA.login})`, async () => {
    await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
    await logIn(page, TEST_DATA);
  });

  await test.step(`3. Пользователь приложения создан по данным каталога (${TEST_DATA.login})`, async () => {
    const user = await getUserByLogin(TEST_DATA.login);
    expect(user, 'Пользователь приложения не создан при первом входе').not.toBeNull();
    expect(user!.fio).toBe(TEST_DATA.fio);
    expect(user!.email).toBe(TEST_DATA.email.toLowerCase());
    expect(Number(user!.status)).toBe(4);
    const logs = await query.find0({
      sql: `SELECT action FROM rep_users_logs WHERE user_id = $1 AND action = 'addLdap'`,
      params: [user!.user_id]
    });
    expect(logs.length, 'Создание из каталога должно быть в rep_users_logs (addLdap)').toBe(1);
    //помечаем пользователя как тестового, чтобы проще удалять и больше инфы
    await query.find0({
      sql: `INSERT INTO rep_users_test (user_id, insdate) VALUES ($1, CURRENT_TIMESTAMP)`,
      params: [user!.user_id]
    });
  });

  await test.step(`4. Выход из системы (${TEST_DATA.login})`, async () => {
    await logOut(page);
  });
}

/**
 * Полный цикл регистрации нового пользователя: форма -> капча -> код активации из БД -> вход.
 * Вход через LDAP (isLdapMode) - регистрации нет: пользователь создаётся в каталоге (registerAndLoginLdap).
 * REGISTRATION_OFF без LDAP - активный пользователь создаётся в БД, пароль назначается через восстановление доступа.
 * В конце выполняется logOut(), чтобы страницу можно было переиспользовать для другого пользователя.
 * Пользователь дополнительно помечается в rep_users_test для последующей очистки (cleanupUser).
 */
export async function registerAndLogin(page: Page, TEST_DATA: TestUserData): Promise<void> {
  if (isLdapMode()) {
    await registerAndLoginLdap(page, TEST_DATA);
    return;
  }
  if (await isRegistrationOff(page)) {
    await test.step(`REGISTRATION_OFF: активный пользователь создан в БД (${TEST_DATA.login})`, async () => {
      const created = await query.find0({
        sql: `INSERT INTO rep_users (fio, login, password, email, status, hash)
              VALUES ($1, $2, 'x', $3, 4, md5(random()::text || clock_timestamp()::text))
              RETURNING user_id, fio, email, status`,
        params: [TEST_DATA.fio, TEST_DATA.login, TEST_DATA.email],
      });
      expect(created.length).toBe(1);
      expect(created[0].fio).toBe(TEST_DATA.fio);
      expect(created[0].email).toBe(TEST_DATA.email.toLowerCase());
      expect(Number(created[0].status)).toBe(4);
      await query.find0({
        sql: `INSERT INTO rep_users_test (user_id, insdate) VALUES ($1, CURRENT_TIMESTAMP)`,
        params: [created[0].user_id],
      });
    });
    await test.step(`REGISTRATION_OFF: пароль назначен через восстановление доступа, вход и 2FA (${TEST_DATA.login})`, async () => {
      await loadGen(page);
      await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
      await restorePasswordAndLogin(page, TEST_DATA);
    });
    await test.step(`Выход из системы (${TEST_DATA.login})`, async () => {
      await logOut(page);
    });
    return;
  }
  await test.step(`1-4. Форма регистрации, капча и отправка (${TEST_DATA.login})`, async () => {
    await submitRegistrationForm(page, TEST_DATA);
  });

  await test.step(`5. Проверка создания пользователя в БД (${TEST_DATA.login})`, async () => {
    let user;
    await expect(async () => {
      user = await getUserByLogin(TEST_DATA.login);
      expect(user).not.toBeNull();
      expect(user!.fio).toBe(TEST_DATA.fio);
      expect(user!.email).toBe(TEST_DATA.email);
    }).toPass({ timeout: 15_000 });
    //помечаем пользователя как тестового, чтобы проще удалять и больше инфы
    await query.find0({
      sql: `INSERT INTO rep_users_test
              (user_id, insdate)
            VALUES(${user.user_id}, CURRENT_TIMESTAMP)`
    });
  });

  await test.step(`6. Получение кода активации из rep_users_email (${TEST_DATA.login})`, async () => {
    let activationCode: string | null = null;
    for (let i = 0; i < 20; i++) {
      activationCode = await getActivationCode(TEST_DATA.email);
      if (activationCode) break;
      await page.waitForTimeout(500);
    }
    expect(activationCode, 'Код активации не найден в rep_users_email').toBeTruthy();

    const activationModal = page.locator('.modal.show');
    await expect(activationModal).toBeVisible({ timeout: 10_000 });
    const codeInput = activationModal.locator('input[type="text"], input[type="string"], input').last();
    await codeInput.fill(activationCode!);
    const confirmBtn = activationModal.locator('button')
      .filter({ hasText: /Подтвердить|Далее|Сохранить|OK/ })
      .first();
    await confirmBtn.click();
  });

  await test.step(`7. Двухфакторная аутентификация и проверка успешной авторизации (${TEST_DATA.login})`, async () => {
    // после подтверждения email приложение входит по логину/паролю - вход подтверждается кодом из письма
    await pass2fa(page, TEST_DATA.login);
    await expect(page.locator('#user')).toBeHidden({ timeout: 30_000 });
    const keyAuth = await page.evaluate(() => localStorage.getItem('keyAuth'));
    expect(keyAuth, 'keyAuth не установлен в localStorage').toBeTruthy();
    await expect(async () => {
      const status = await getUserStatus(TEST_DATA.login);
      expect(status).not.toBeNull();
      expect(Number(status)).toBeGreaterThan(0);
    }).toPass({ timeout: 15_000 });
  });

  await test.step(`8. Выход из системы (${TEST_DATA.login})`, async () => {
    await logOut(page);
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// Проверки состояния чата в БД (chat_groups / chat_groups_members /
// chat_groups_admin / chat_msgs / chat_users_block / chat_groups_block)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Возвращает запись chat_groups по названию (или null, если группа удалена).
 */
export async function getChatGroupByName(name: string): Promise<any | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT * FROM chat_groups WHERE name = $1`,
    params: [name]
  });
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Возвращает запись chat_groups_members (или null).
 */
export async function getGroupMember(
  groupId: number,
  userId: number
): Promise<any | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT * FROM chat_groups_members
           WHERE chat_groups_id = $1 AND user_id = $2`,
    params: [groupId, userId]
  });
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Возвращает запись chat_groups_admin (или null).
 * status: 1 - действующий админ, 2 - ожидает подтверждения пользователя
 */
export async function getGroupAdmin(
  groupId: number,
  userId: number
): Promise<any | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT * FROM chat_groups_admin
           WHERE chat_groups_id = $1 AND user_id = $2`,
    params: [groupId, userId]
  });
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Возвращает сообщение chat_msgs по id.
 */
export async function getChatMsgById(msgId: number | string): Promise<any | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT * FROM chat_msgs WHERE id = $1`,
    params: [msgId]
  });
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Возвращает последнее сообщение группы указанного типа.
 * type: 1-текст, 2-видео, 3-аудио, 6-файлы, 7-точка на карте,
 *       8-новый участник, 9-покинул/удалён, 10-новый админ,
 *       11-удаление админа, 12-заявка на вступление
 */
export async function getLastChatMsgByType(
  groupId: number,
  type: number
): Promise<any | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT * FROM chat_msgs
           WHERE chat_groups_id = $1 AND type = $2
           ORDER BY id DESC LIMIT 1`,
    params: [groupId, type]
  });
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Возвращает запись chat_users_block (creatorId заблокировал userId).
 */
export async function getUserBlock(
  creatorId: number,
  userId: number
): Promise<any | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT * FROM chat_users_block WHERE creator_id = $1 AND user_id = $2`,
    params: [creatorId, userId]
  });
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Возвращает запись chat_groups_block (creatorId заблокировал группу).
 */
export async function getGroupBlock(
  creatorId: number,
  groupId: number
): Promise<any | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT * FROM chat_groups_block WHERE creator_id = $1 AND group_id = $2`,
    params: [creatorId, groupId]
  });
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Удаляет блокировки, созданные в рамках теста, чтобы не мешать следующим сценариям.
 */
export async function clearBlocks(
  creatorId: number,
  userId?: number,
  groupId?: number
): Promise<void> {
  await ensureDbConnection();
  if (typeof userId === 'number') {
    await query.find0({
      sql: `DELETE FROM chat_users_block WHERE creator_id = $1 AND user_id = $2`,
      params: [creatorId, userId]
    });
  }
  if (typeof groupId === 'number') {
    await query.find0({
      sql: `DELETE FROM chat_groups_block WHERE creator_id = $1 AND group_id = $2`,
      params: [creatorId, groupId]
    });
  }
}

export function timeoutAsync(
  timeoutMs: number=2000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      resolve();
    }, timeoutMs);
  })
};