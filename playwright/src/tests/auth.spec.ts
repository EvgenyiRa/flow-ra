import { test, expect, BrowserContext, Page, Locator, WebSocket as PwWebSocket } from '@playwright/test';
import { performance } from 'perf_hooks';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  getReceivedPushes,
  clearReceivedPushes,
  generateValidPassword,
  fillRegistrationForm,
  getUserByLogin,
  loadGen,
  logOut,
  logIn,
  navigateToMenuItem,
  blurPage,
  focusPage,
  getChatGroupByName,
  getGroupMember,
  getGroupAdmin,
  getChatMsgById,
  getLastChatMsgByType,
  getUserBlock,
  clearBlocks,
  timeoutAsync,
  AUTH2FA_MAX_TRIES,
  get2faEntry,
  wait2faEntry,
  auth2faModal,
  wrong2faCode,
  gotoSafe,
  submitRegistrationForm,
  waitForCaptcha,
  getCaptchaText,
  cleanupUser,
  isRegistrationOff,
} from './utils/helpers';
import {
  isLdapMode,
  ldapCreateUser,
  ldapModifyUser,
  ldapDeleteUser,
  ldapBindError,
  LDAP_OFF_MESSAGE,
} from './utils/ldap';
import {
  TestEnv,
  makeTestUsers,
  setupTestEnv,
  teardownTestEnv,
  registerTestUsers,
  revivePage,
  openAppLoggedIn,
  openAppFreshLogin,
  createUserContext,
  clearImitatedPushes,
  expectImitatedPush,
  expectNoImitatedPush,
  getImitatedPushes,
} from './utils/testEnv';
import {
  openAddContactModal,
  searchContactByLogin,
  searchContactByLoginThrottled,
  addFoundContact,
  handleContactInvitation,
  openUserInfoFromChatMsg,
  addToContactsButton,
  openChatWithContact,
  sendMessage,
  goToContacts,
  closeModals,
  dismissAlert,
  unblockUser,
  waitForIncomingMessage,
  createGroup,
  addUserToGroup,
  handleGroupInvitation,
  openChatWithGroup,
  sendMsgCheck,
  groupInvitationCheck,
  addUserToGroupFromOtherTab,
  expectPrivateGroupNotFoundByName,
  getGroupInviteLink,
  joinGroupByInviteLink,
  expectJoinRequestInChatOnlyForAdmin,
  approveJoinRequestInGroupChat,
  expectGroupActiveInContacts,
  leaveGroup,
  rejectJoinRequestInGroupChat,
  editMessage,
  deleteMessage,
  expectMessageDeleted,
  expectServiceMessage,
  expectAlertPlus,
  chatMessage,
  getMsgIdByText,
  openMsgActionsModal,
  expectFileMessage,
  addReactionToMessage,
  expectReactionOnMessage,
  removeReactionFromMessage,
  expectReactionAuthor,
  sendFileMessage,
  sendMediaRecordMessage,
  expectAudioMessage,
  expectVideoMessage,
  sendPlaceMessage,
  addAdminToGroup,
  handleAdminInvitation,
  removeAdminFromGroup,
  removeMemberFromGroup,
  expectUserInGroupAdmins,
  deleteContact,
  cancelContactRequest,
  deleteOwnGroup,
  joinGroupBySearch,
  joinPublicChannelByInviteLink,
  openChannelAsReader,
  submitNewGroupForm,
  pwaPushCheckbox,
  openChatInfoFromHeader,
  setPwaPushInModal,
} from './utils/contacts';
import {
  installCallNoticeRecorder,
  isRtcH264Off,
  expectCallNotice,
  clearCallNotices,
  openRoomLink,
  getRoomKey,
  waitMediaReady,
  expectCallActive,
  expectNoCall,
  hangup,
} from './utils/videoCall';
import query from '../db_apis/query';
// копия backend_l2/configs (run_pw.sh), env - тот же, что у backend_l2 в configs.json
import configs from '../configs/configs';

//ответ l1/l2 для пользователя - ключ frontend/src/messages.js (srv.*), параметры - JSON после "|" (как msg() в backend)
const srvMsg = (id: string, values?: Record<string, unknown>): string =>
  (values === undefined) ? id : `${id}|${JSON.stringify(values)}`;

const TIMESTAMP = Date.now();
const USERS = makeTestUsers(
  'user',
  ['Тестовый Первый', 'Тестовый Второй', 'Тестовый Третий'],
  TIMESTAMP
);

// эмодзи "Большой палец вверх (лайк)"
const EMOJI_TITLE = 'Большой палец вверх (лайк)';
const EMOJI = '👍';

// идентификаторы пользователей, заполняются после регистрации
const IDS: { 1?: number; 2?: number; 3?: number } = {};

test('Повторный focusPage сохраняет нативную видимость вкладки',async ({page,context})=>{
  const getter=await page.evaluateHandle(()=>Object.getOwnPropertyDescriptor(Document.prototype,'visibilityState')!.get);
  const blank=await blurPage(page,context);
  expect(await page.evaluate(()=>document.visibilityState)).toBe('hidden');
  await focusPage(page,blank);
  await focusPage(page,null);
  expect(blank.isClosed()).toBe(true);
  expect(await page.evaluate(nativeGetter=>({
    visible:document.visibilityState,
    own:Object.prototype.hasOwnProperty.call(document,'visibilityState'),
    native:Object.getOwnPropertyDescriptor(Document.prototype,'visibilityState')?.get===nativeGetter
  }),getter)).toEqual({visible:'visible',own:false,native:true});
});

test.describe.serial('Сценарии взаимодействия пользователей', () => {
  let hasFailedReg = false;// флаг падения регистрации
  // Инициализация соединений ВНУТРИ worker-процесса, где и выполняются тесты
  let context1: BrowserContext;
  let context2: BrowserContext;
  let context3: BrowserContext;
  let page1: Page;
  let page2: Page;
  let page3: Page;

  // окружение запуска (браузер, контексты, mock push) - общее для всех spec-файлов, см. utils/testEnv.ts
  let env: TestEnv;

  test.beforeAll(async () => {
    env = await setupTestEnv();
    [context1, context2, context3] = env.contexts;
    [page1, page2, page3] = env.pages;
  });
  
  // Перед каждым тестом проверяем, нужно ли пропустить
  /*test.beforeEach(async ({}, testInfo) => {
    if (
      hasFailedReg &&
      (testInfo.title.startsWith('Сценарий 2') || testInfo.title.startsWith('Сценарий 3'))
    ) {
      test.skip();
    }
  });*/

  test.afterAll(async () => {
    // Очистка пользователей, закрытие контекстов, браузера и соединений
    await teardownTestEnv(env, [USERS[1], USERS[2], USERS[3]]);
  });

  test.afterEach(async ({}, testInfo) => {
    if (testInfo.title.startsWith('Регистрация') && testInfo.status !== 'passed') {
      hasFailedReg = true;
    }
  });

  // ═══════════════════════════════════════════════════════════════════════
  // СУЩЕСТВУЮЩИЕ ТЕСТЫ
  // ═══════════════════════════════════════════════════════════════════════

  test('Форма входа стабильна при ошибке получения push-ключа', async () => {
    let pwaKeyRequests = 0;
    await page1.route('**/auth/getpwapubkey', async (route) => {
      pwaKeyRequests++;
      await route.fulfill({ status: 502, contentType: 'text/plain', body: 'push unavailable' });
    });
    await page1.route('**/auth/getconfig', async (route) => {
      await route.fulfill({ json: { registrationOff: false } });
    });

    try {
      await loadGen(page1);
      const userInput = page1.locator('#user');
      await expect(userInput).toBeVisible();
      await userInput.evaluate((el) => {
        (el as any).__enterFormNode = true;
      });
      // ответ getconfig меняет состояние Enter, но не должен перемонтировать поле ввода
      await expect(page1.locator('a[title="Перейти к регистрации"]')).toBeVisible();
      expect(await userInput.evaluate((el) => (el as any).__enterFormNode === true)).toBe(true);
      await userInput.fill('stable_login');
      await expect(userInput).toHaveValue('stable_login');
      await expect.poll(()=>pwaKeyRequests).toBe(1);
      await expect(page1.locator('#push-prompt-title')).toHaveCount(0);
      await page1.waitForTimeout(500);
      expect(pwaKeyRequests, 'Ошибка push-ключа не должна запускать бесконечные повторные запросы').toBe(1);
    } finally {
      await page1.unroute('**/auth/getpwapubkey');
      await page1.unroute('**/auth/getconfig');
    }
  });

  test('Регистрация и проверка авторизации', async () => {
    // регистрация всех пользователей и сохранение их ID для последующих тестов
    await registerTestUsers([page1, page2, page3], USERS, IDS);
  });

  test('Сценарий 1: Второй отказывается добавлять первого', async () => {
    try {    
      // Переиспользуем уже зарегистрированных пользователей
      // Открываем заново приложения (т.к. предыдущий тест мог оставить состояние)
      await test.step('Повторный вход User1 и User2', async () => {
        // User1
        await loadGen(page1);
        await logIn(page1,USERS[1]);
        // User2
        await loadGen(page2);
        await logIn(page2,USERS[2]);
      });

      await test.step('User1 снова добавляет User2 в контакты', async () => {
        await openAddContactModal(page1);
        await searchContactByLogin(page1, USERS[2].login);
        await addFoundContact(page1);
        
        await expect(page1.locator('table#aside-contacts').getByText(USERS[2].fio).first())
          .toBeVisible({ timeout: 10_000 });
      });

      await test.step('User2 отказывается от приглашения', async () => {
        await handleContactInvitation(page2, 'reject');
        
        // User2 НЕ должен видеть User1 в своих контактах
        const user1InList = page2.locator('table#aside-contacts').getByText(USERS[1].fio);
        await expect(user1InList).not.toBeVisible({ timeout: 5_000 });
      });

      await test.step('User1 получает chatBroadcastContactAgreementCallback', async () => {
        await expectAlertPlus(
          page1,
          new RegExp(`Пользователь ${USERS[2].fio} .*отказался от Вашего приглашения в контакты`)
        );
        await expect(
          page1.locator('table#aside-contacts').getByText(USERS[2].fio).first()
        ).not.toBeVisible({ timeout: 10_000 });
      });

      await test.step('Проверка БД: связь contact удалена', async () => {
        await expect
          .poll(
            async () => {
              const rows = await query.find0({
                sql: `SELECT count(1)::int cnt
                        FROM chat_groups g
                        JOIN chat_groups_members m1 ON m1.chat_groups_id=g.id AND m1.user_id=$1
                        JOIN chat_groups_members m2 ON m2.chat_groups_id=g.id AND m2.user_id=$2
                      WHERE g.type=1`,
                params: [IDS[1], IDS[2]],
              });
              return rows[0].cnt;
            },
            { message: 'Группа типа 1 между User1 и User2 должна быть удалена', timeout: 10_000 }
          )
          .toBe(0);
      });
    } finally {
      await test.step('Выход', async () => {
        await logOut(page1);
        await logOut(page2);
      });
    }  
  });

  test('Сценарий 2: Второй отказывается и блокирует первого', async () => {
    try {
      await test.step('Повторный вход User1 и User2', async () => {
        await loadGen(page1);
        await logIn(page1, USERS[1]);
        await loadGen(page2);
        await logIn(page2, USERS[2]);
      });

      await test.step('User1 снова пытается добавить User2 в контакты', async () => {
        await openAddContactModal(page1);
        await searchContactByLogin(page1, USERS[2].login);
        await addFoundContact(page1);
        
        await expect(page1.locator('table#aside-contacts').getByText(USERS[2].fio).first())
          .toBeVisible({ timeout: 10_000 });
      });

      await test.step('User2 блокирует User1', async () => {
        await handleContactInvitation(page2, 'block');      
        // User2 НЕ должен видеть User1 в своих контактах
        const user1InList = page2.locator('table#aside-contacts').getByText(USERS[1].fio);
        await expect(user1InList).not.toBeVisible({ timeout: 5_000 });
      });

      await test.step('User1 получает callback с текстом о блокировке, проверяем контакты', async () => {
        await expectAlertPlus(
          page1,
          /отказался от Вашего приглашения в контакты и заблокировал Вас от дальнейших попыток добавления/
        );
        const user2Contact = page1.locator('table#aside-contacts').getByText(USERS[2].fio);
        // Либо контакта нет, либо он в статусе "отклонён"
        const isVisible = await user2Contact.isVisible({ timeout: 3_000 }).catch(() => false);
        if (isVisible) {
          const text = await user2Contact.textContent();
          expect(text).not.toContain('на подтверждении');
        }
      });

      await test.step('Проверка БД: запись в chat_users_block', async () => {
        await expect
          .poll(async () => (await getUserBlock(IDS[2]!, IDS[1]!)) !== null, {
            message: 'В chat_users_block должна появиться запись (User2 заблокировал User1)',
            timeout: 10_000,
          })
          .toBe(true);
      });

      await test.step('User1 снова пытается добавить User2 (после блокировки)', async () => {
        await openAddContactModal(page1);
        await timeoutAsync();//поиск не чаще 1 раз в 3 секунды        
        await searchContactByLogin(page1, USERS[2].login);
        // После блокировки кнопка "Добавить" либо недоступна, либо возвращает ошибку
        const addButton = page1.locator('.modal.show button').filter({ hasText: /^Добавить$/i }).first();      
        if (await addButton.isVisible({ timeout: 3_000 }).catch(() => false)) {
          throw new Error('Кнопка "Добавить" видна, хотя User2 должен быть заблокирован User1. Блокировка не работает.');  
        }
      });

      await test.step('User2 переходит в форму заблокированных пользователей и разблокирует User1', async () => {
        await navigateToMenuItem(page2,/Заблокированные пользователи/i);
        // 4. Ждём появления заголовка страницы и загрузки списка
        await expect(page2.locator('h1').filter({ hasText: /Заблокированные|Заблокирован/i }).first())
          .toBeVisible({ timeout: 10_000 });
        await page2.waitForTimeout(1000);
        await unblockUser(page2, USERS[1].fio);
      });

      await test.step('Проверка разблокировки в БД', async () => {
        const user1 = await getUserByLogin(USERS[1].login);
        const user2 = await getUserByLogin(USERS[2].login);
        
        expect(user1).not.toBeNull();
        expect(user2).not.toBeNull();
        
        // Запись в chat_users_block должна быть удалена
        await expect(async () => {
          const res = await query.find0({
            sql:`SELECT * FROM chat_users_block 
                  WHERE creator_id = $1 AND user_id = $2`,
            params:[user2!.user_id, user1!.user_id]
          });
          expect(res.length, 'Запись о блокировке должна быть удалена из chat_users_block после разблокировки')
            .toBe(0);
        }).toPass({ timeout: 10_000 });
      });  
    } finally {
      await test.step('Выход', async () => {
        await logOut(page1);
        await logOut(page2);
      });
    }  
  });

  test('Сценарий 3: Первый добавляет второго, второй соглашается', async () => {
    try {
      await test.step(`Авторизация`, async () => {
        await loadGen(page1);
        await logIn(page1, USERS[1]);
        await loadGen(page2);
        await logIn(page2, USERS[2]);
      });

      await test.step('User1 добавляет User2 в контакты', async () => {
        await openAddContactModal(page1);
        await searchContactByLogin(page1, USERS[2].login);
        await addFoundContact(page1);
        await expect(
          page1.locator('table#aside-contacts').getByText(USERS[2].fio).first()
        ).toBeVisible({ timeout: 15_000 });
      });

      await test.step('User2 принимает приглашение от User1', async () => {
        await handleContactInvitation(page2, 'accept');
        await goToContacts(page2);
        await expect(
          page2.locator('table#aside-contacts').getByText(USERS[1].fio).first()
        ).toBeVisible({ timeout: 15_000 });
      });
    } finally {
      await test.step('Выход', async () => {
        await logOut(page1);
        await logOut(page2);
      });
    }
  });

  test('Доступность контакта: онлайн/офлайн в боковом меню и рассылка смены состояния контактам', async () => {
    // строка личного контакта в боковом меню
    const contactRow = (page: Page, fio: string) =>
      page.locator('table#aside-contacts tbody tr').filter({ hasText: fio }).first();

    // число активных сессий пользователя (rep_users_auth.state=true);
    // меняется асинхронно (l1 не ждёт ответа l2) - ждём фиксации в БД
    const activeSessions = async (userId: number): Promise<number> => {
      const rows = await query.find0({
        params: [userId],
        sql: `SELECT count(*)::int cnt FROM rep_users_auth WHERE user_id = $1 AND state = true`
      });
      return +rows[0].cnt;
    };
    const waitActiveSessions = async (userId: number, cnt: number) => {
      await expect.poll(() => activeSessions(userId), {
        timeout: 15_000,
        message: `rep_users_auth (user_id=${userId}): ожидалось активных сессий ${cnt}`
      }).toBe(cnt);
    };

    // события доступности, полученные страницей User1 по веб-сокету: methodFront,1,chatBroadcastContactPresence,{userId,online}
    const presencePrefix = 'methodFront,1,chatBroadcastContactPresence,';
    const presenceEvents: { userId: number; online: boolean }[] = [];
    const onWebSocket = (ws: PwWebSocket) => {
      ws.on('framereceived', (frame) => {
        const payload = (typeof frame.payload === 'string') ? frame.payload : '';
        if (payload.startsWith(presencePrefix)) {
          try {
            presenceEvents.push(JSON.parse(payload.substring(presencePrefix.length)));
          } catch (err) {
            console.log('[presence] разбор события', err);
          }
        }
      });
    };
    const user2Events = () => presenceEvents.filter((ev) => ev.userId === user2Id).map((ev) => ev.online);
    // User1 получил о User2 ровно эти события (по порядку)
    const expectUser2Events = async (expected: boolean[]) => {
      await expect.poll(() => user2Events(), { timeout: 15_000 }).toEqual(expected);
    };
    // задержка рассылки "офлайн" на сервере (presenceOfflineDelay в backend_l1/services/webSocket.js)
    const PRESENCE_OFFLINE_DELAY_MS = 3_000;
    // за паузу новых событий о User2 не пришло (у него осталось другое подключение);
    // пауза больше задержки офлайна - иначе ошибочное событие могло бы прийти уже после проверки
    const expectNoNewUser2Events = async (expected: boolean[], pauseMs = PRESENCE_OFFLINE_DELAY_MS + 2_000) => {
      await page1.waitForTimeout(pauseMs);
      expect(user2Events(), 'контактам не должно рассылаться событие доступности').toEqual(expected);
    };

    // Индикатор на аватаре должен оставаться видимым и у выбранного контакта.
    const hasOnlineDot = (page: Page, fio: string) => contactRow(page, fio).locator('.userIco').evaluate((avatar) => {
      const dot = getComputedStyle(avatar, '::after');
      return (dot.content !== 'none') && (parseFloat(dot.width) > 0) && (parseFloat(dot.height) > 0);
    });

    // Статус после события сервера или загрузки списка
    const expectPresence = async (page: Page, fio: string, online: boolean) => {
      await goToContacts(page);
      const row = contactRow(page, fio);
      await expect(row).toBeVisible({ timeout: 15_000 });
      await expect(row).toHaveClass(online ? /\bcontact-online\b/ : /\bcontact-offline\b/, { timeout: 15_000 });
      await expect(row).not.toHaveClass(online ? /\bcontact-offline\b/ : /\bcontact-online\b/);
      // оттенок действительно применён: онлайн - зелёный градиент, офлайн - серый фон без градиента
      const cell = row.locator('td').first();
      await expect(cell).toHaveAttribute('title', online ? 'В сети' : 'Не в сети');
      expect(await hasOnlineDot(page, fio)).toBe(online);
      if (online) {
        await expect(cell).toHaveCSS('background-image', /linear-gradient/);
      } else {
        await expect(cell).toHaveCSS('background-image', 'none');
        await expect(cell).toHaveCSS('background-color', 'rgba(120, 130, 155, 0.18)');
      }
    };

    // выход только если страница авторизована (или закрыта about:blank с сохранённым ключом)
    const logOutIfLoggedIn = async (page: Page) => {
      const loggedIn = (page.url() === 'about:blank')
        || await page.locator('.pro-sidebar').first().isVisible().catch(() => false);
      if (loggedIn) {
        await logOut(page).catch((err) => console.log('[presence] logOut', err));
      }
    };

    const user1Id = +(await getUserByLogin(USERS[1].login)).user_id;
    const user2Id = +(await getUserByLogin(USERS[2].login)).user_id;
    const expected: boolean[] = [];// ожидаемые события о User2 у User1
    let tab2: Page | undefined;// вторая вкладка User2 (та же сессия)
    let device2: Page | undefined;// второе устройство User2 (отдельная сессия)

    page1.on('websocket', onWebSocket);
    try {
      await test.step('User2 не в сети -> у User1 после загрузки списка контакт офлайн', async () => {
        await waitActiveSessions(user2Id, 0);
        // предыдущий тест закончился выходом User2: сервер рассылает его "офлайн" с задержкой -
        // даём рассылке пройти, пока User1 не в сети, иначе это событие попадёт в проверяемые
        await page1.waitForTimeout(PRESENCE_OFFLINE_DELAY_MS + 2_000);
        await openAppFreshLogin(page1, USERS[1]);
        await expectPresence(page1, USERS[2].fio, false);
        expect(user2Events()).toEqual(expected);
      });

      await test.step('User2 входит -> User1 получает "онлайн" без перезагрузки, User2 видит User1 онлайн', async () => {
        await loadGen(page2);
        await logIn(page2, USERS[2]);
        await waitActiveSessions(user2Id, 1);
        expected.push(true);
        await expectUser2Events(expected);
        await expectPresence(page1, USERS[2].fio, true);
        // список User2 загружен при входе, когда у User1 уже было активное соединение
        await waitActiveSessions(user1Id, 1);
        await expectPresence(page2, USERS[1].fio, true);
        const selected = contactRow(page2, USERS[1].fio);
        const cell = selected.locator('td').first();
        const onlineBackground = await cell.evaluate((el) => getComputedStyle(el).backgroundImage);
        await selected.locator('.name').click();
        await expect(selected).toHaveClass(/\bchecked\b/);
        await expect(cell).toHaveCSS('background-image', /linear-gradient/);
        await expect(cell).not.toHaveCSS('background-image', onlineBackground);
        expect(await hasOnlineDot(page2, USERS[1].fio)).toBe(true);
      });

      await test.step('User2 перезагружает страницу -> "офлайн" сглажен задержкой, контактам ничего не приходит', async () => {
        const t0 = Date.now();
        await openAppLoggedIn(page2, USERS[2]);// перезагрузка: вход по сохранённому ключу
        const reloadMs = Date.now() - t0;
        if (reloadMs < PRESENCE_OFFLINE_DELAY_MS - 1_000) {
          await expectNoNewUser2Events(expected);
        } else {
          // перезагрузка дольше задержки - контакты могут честно увидеть обрыв: "офлайн", затем "онлайн"
          test.info().annotations.push({
            type: 'note',
            description: `перезагрузка ${reloadMs} мс не короче задержки офлайна - сглаживание не проверено`
          });
          await page1.waitForTimeout(PRESENCE_OFFLINE_DELAY_MS + 2_000);
          const got = user2Events().slice(expected.length);
          expect([[], [false, true]], `события после перезагрузки: ${JSON.stringify(got)}`).toContainEqual(got);
          expected.push(...got);
        }
        await waitActiveSessions(user2Id, 1);
        await expectPresence(page1, USERS[2].fio, true);
      });

      await test.step('Вторая вкладка User2 (та же сессия) открыта и закрыта -> контактам ничего не приходит', async () => {
        tab2 = await context2.newPage();
        await openAppLoggedIn(tab2, USERS[2]);
        await tab2.close();
        tab2 = undefined;
        await expectNoNewUser2Events(expected);
        await waitActiveSessions(user2Id, 1);
        await expectPresence(page1, USERS[2].fio, true);
      });

      await test.step('Второе устройство User2, первая сессия закрыта -> User2 остаётся онлайн, событий нет', async () => {
        device2 = await (await createUserContext(env.browser, 2)).newPage();
        await openAppLoggedIn(device2, USERS[2]);
        await waitActiveSessions(user2Id, 2);
        await gotoSafe(page2, 'about:blank');
        await waitActiveSessions(user2Id, 1);
        await expectNoNewUser2Events(expected);
        await expectPresence(page1, USERS[2].fio, true);
        // и после загрузки списка заново (из rep_users_auth) - онлайн
        await openAppFreshLogin(page1, USERS[1]);
        await expectPresence(page1, USERS[2].fio, true);
        expect(user2Events()).toEqual(expected);
      });

      await test.step('Второе устройство (последняя сессия) выходит -> User1 получает "офлайн" без перезагрузки', async () => {
        await logOut(device2!);
        await device2!.context().close();
        device2 = undefined;
        await waitActiveSessions(user2Id, 0);
        expected.push(false);
        await expectUser2Events(expected);
        await expectPresence(page1, USERS[2].fio, false);
      });

      await test.step('User2 возвращается (вход по сохранённому ключу) -> "онлайн"', async () => {
        await openAppLoggedIn(page2, USERS[2]);
        await waitActiveSessions(user2Id, 1);
        expected.push(true);
        await expectUser2Events(expected);
        await expectPresence(page1, USERS[2].fio, true);
      });

      await test.step('User2 выходит через меню -> "офлайн", после загрузки списка заново - тоже офлайн', async () => {
        await logOut(page2);
        await waitActiveSessions(user2Id, 0);
        expected.push(false);
        await expectUser2Events(expected);
        await expectPresence(page1, USERS[2].fio, false);
        await openAppFreshLogin(page1, USERS[1]);
        await expectPresence(page1, USERS[2].fio, false);
      });
    } finally {
      page1.off('websocket', onWebSocket);
      await test.step('Выход', async () => {
        await tab2?.close().catch(() => {});
        if (device2) {
          await logOutIfLoggedIn(device2);
          await device2.context().close().catch(() => {});
        }
        await logOutIfLoggedIn(page1);
        await logOutIfLoggedIn(page2);
      });
    }
  });

  test('chatSendMsgTxt: в фоне приходят личное сообщение и уведомление', async () => {
    try {      
      await test.step('Авторизация и подготовка', async () => {
        await loadGen(page1);
        await logIn(page1, USERS[1]);
        await loadGen(page2);
        await logIn(page2, USERS[2]);                      
        // Открываем чат у обоих
        await openChatWithContact(page1, USERS[2].fio);
        await openChatWithContact(page2, USERS[1].fio);
      });
      await sendMsgCheck(
        'visHid',
        page1, 
        page2, 
        context2,
        USERS[1].fio
      );
    } finally {
      await logOut(page1);
      await logOut(page2);
    }
  });

  //let groupId: number;  
  test('chatSendMsgTxt: личное сообщение - Push 2 - Окно открыто и активно (visibility visible)', async () => {
    try {
      await test.step('Авторизация и подготовка', async () => {
        await loadGen(page1);
        await logIn(page1, USERS[1]);
        await loadGen(page2);
        await logIn(page2, USERS[2]);        
        await openChatWithContact(page1, USERS[2].fio);
        await openChatWithContact(page2, USERS[1].fio);
      });
      await sendMsgCheck(
        'visVis',
        page1, 
        page2, 
        context2,
        USERS[1].fio
      );
    } finally {
      await logOut(page1);
      await logOut(page2);
    }
  });

  test('chatSendMsgTxt: личное сообщение - Push 3 - Вкладка закрыта (проверка реальной отправки бэкендом)', async () => {
    try {      
        const user1 = await getUserByLogin(USERS[1].login);
        const user2 = await getUserByLogin(USERS[2].login);                
        await test.step('Авторизация и подготовка', async () => {
            await loadGen(page1);
            await logIn(page1, USERS[1]);
            await openChatWithContact(page1, USERS[2].fio);            
            await loadGen(page2);
            await logIn(page2, USERS[2]);
        });
        await sendMsgCheck(
          'pwaPush',
          page1, 
          page2, 
          context2,
          USERS[1].fio
        );
    } finally {
        await logOut(page1);
        await logOut(page2);
    }
  });

  test('chatSendMsgTxt: редактирование сообщения (edit>0)', async () => {
    const oldText = `До правки ${Date.now()}`;
    const newText = `После правки ${Date.now()}`;

    await test.step('Авторизация и подготовка', async () => {
        await loadGen(page1);
        await logIn(page1, USERS[1]);
        await openChatWithContact(page1, USERS[2].fio);            
        await loadGen(page2);
        await logIn(page2, USERS[2]);
        await openChatWithContact(page2, USERS[1].fio);
    });

    await test.step('User1 отправляет сообщение', async () => {
      await sendMessage(page1, oldText);
      await waitForIncomingMessage(page2, oldText);
    });

    await test.step('User1 редактирует своё сообщение', async () => {
      const msgId = await getMsgIdByText(page1, oldText);
      await editMessage(page1, oldText, newText);

      await test.step('Проверка БД: chat_msgs.txt обновлён', async () => {
        await expect
          .poll(async () => (await getChatMsgById(Number(msgId)))?.txt, {
            message: 'Текст сообщения в БД должен обновиться',
            timeout: 10_000,
          })
          .toBe(newText);
      });
    });

    await test.step('User2 видит обновлённый текст (chatBroadcastMsg c edit)', async () => {
      await expect(chatMessage(page2, newText)).toBeVisible({ timeout: 20_000 });
      await expect(chatMessage(page2, oldText)).toBeHidden({ timeout: 5_000 });
    });
  });
 
  test('chatDelMsgs: удаление сообщения', async () => {
    const msgText = `На удаление ${Date.now()}`;
    let msgId = '';

    await test.step('User1 отправляет сообщение', async () => {
      await sendMessage(page1, msgText);
      await waitForIncomingMessage(page2, msgText);
      await clearImitatedPushes(page2);
      msgId = await getMsgIdByText(page1, msgText);
    });

    await test.step('Удаление у отправителя', async () => {
      await deleteMessage(page1, msgText);
      await expectMessageDeleted(page1, msgId);
    });

    await test.step('Проверка БД: chat_msgs.stage=2', async () => {
      await expect
        .poll(async () => Number((await getChatMsgById(Number(msgId)))?.stage), {
          message: 'Сообщение в БД должно получить stage=2',
          timeout: 10_000,
        })
        .toBe(2);
    });

    await test.step('User2 видит "Сообщение удалено" (событие chatBroadcastMsgsDel)', async () => {
      await expectMessageDeleted(page2, msgId);
    });
  });

  test('chatSendMsgTxt: аудиосообщение (type=3) -> pwaMsg "Аудиосообщение"', async () => {
    let blankPage: Page | null = null;

    try {
      await test.step('Окно User2 неактивно', async () => {
        blankPage = await blurPage(page2, context2);
        await clearImitatedPushes(page2);
      });

      await test.step('User1 записывает и отправляет аудиосообщение', async () => {
        await sendMediaRecordMessage(page1, 'audio');
        await expectAudioMessage(page1);
      });

      await test.step('Проверка pwaMsg: ветка type===3', async () => {
        await expectImitatedPush(
          page2,
          new RegExp(`^Новое сообщение от "${USERS[1].fio}"$`),
          /^Аудиосообщение$/
        );
      });
    } finally {
      await focusPage(page2, blankPage);
      await openChatWithContact(page2, USERS[1].fio);
      await expectAudioMessage(page2);
    }
  });

  test('chatSendMsgTxt: видеосообщение (type=2) -> pwaMsg "Видеосообщение"', async () => {
    let blankPage: Page | null = null;

    try {
      await test.step('Окно User2 неактивно', async () => {
        blankPage = await blurPage(page2, context2);
        await clearImitatedPushes(page2);
      });

      await test.step('User1 записывает и отправляет видеосообщение', async () => {
        await sendMediaRecordMessage(page1, 'video');
        await expectVideoMessage(page1);
      });

      await test.step('Видеосообщение доступно по частям и воспроизводится в разрешённом формате', async () => {
        const h264Off = await isRtcH264Off(page1);
        const video = page1.locator('.chat-message video').last();
        const header = await video.evaluate(async (el: HTMLVideoElement) => {
          const r = await fetch(el.src, { headers: { Range: 'bytes=0-31' } });
          const bytes = new Uint8Array(await r.arrayBuffer());
          el.preload = 'auto';
          el.load();
          return {
            status: r.status, type: r.headers.get('content-type'), range: r.headers.get('content-range'),
            size: bytes.length, mp4: new TextDecoder().decode(bytes.subarray(4, 8)) === 'ftyp'
          };
        });
        expect(header.status).toBe(206);
        expect(header.size).toBe(32);
        expect(header.range).toMatch(/^bytes 0-31\/\d+$/);
        expect(header.type).toBe(header.mp4 ? 'video/mp4' : 'video/webm');
        if (h264Off) expect(header.mp4).toBe(false);
        await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth), { timeout: 15_000 }).toBeGreaterThan(0);
      });

      await test.step('Проверка pwaMsg: ветка type===2', async () => {
        await expectImitatedPush(
          page2,
          new RegExp(`^Новое сообщение от "${USERS[1].fio}"$`),
          /^Видеосообщение$/
        );
      });
    } finally {
      await focusPage(page2, blankPage);
      await openChatWithContact(page2, USERS[1].fio);
      await expectVideoMessage(page2);
    }
  });

  test('chatSendMsgTxt: файл (type=6) -> pwaMsg "Файл \\"...\\""', async () => {
    const fileName = `pw_chat_${TIMESTAMP}.txt`;
    const caption = `Подпись к файлу ${Date.now()}`;
    const filePath = path.join(os.tmpdir(), fileName);
    let blankPage: Page | null = null;

    fs.writeFileSync(filePath, 'Содержимое тестового файла для сценария type=6');

    try {
      await test.step('Окно User2 неактивно', async () => {
        blankPage = await blurPage(page2, context2);
        await clearImitatedPushes(page2);
      });

      await test.step('User1 отправляет файл с подписью', async () => {
        await openChatWithContact(page1, USERS[2].fio);
        await sendFileMessage(page1, [filePath], [fileName], caption);
      });

      await test.step('Проверка pwaMsg: ветка type===6', async () => {
        await expectImitatedPush(
          page2,
          new RegExp(`^Новое сообщение от "${USERS[1].fio}"$`),
          new RegExp(`^Файл "${fileName}"`)
        );
      });

      await test.step('Проверка БД: chat_msgs.type=6', async () => {
        const rows = await query.find0({
          sql: `SELECT g.id FROM chat_groups g
                  JOIN chat_groups_members m1 ON m1.chat_groups_id=g.id AND m1.user_id=$1
                  JOIN chat_groups_members m2 ON m2.chat_groups_id=g.id AND m2.user_id=$2
                 WHERE g.type=1`,
          params: [IDS[1], IDS[2]],
        });
        expect(rows.length, 'Личная группа User1-User2 должна существовать').toBeGreaterThan(0);
        const msg = await getLastChatMsgByType(Number(rows[0].id), 6);
        expect(msg, 'Сообщение типа 6 должно быть создано').not.toBeNull();
        const txtObj = JSON.parse(msg!.txt);
        expect(Array.isArray(txtObj.files)).toBe(true);
        expect(txtObj.files[0].n).toBe(fileName);
        expect(txtObj.txt).toBe(caption);
      });
    } finally {
      await focusPage(page2, blankPage);
      try {
        await test.step('User2 возвращается в приложение', async () => {
          await openChatWithContact(page2, USERS[1].fio);
          await expect(chatMessage(page2, /./).first()).toBeVisible({ timeout: 15_000 });
        });
      } finally {
        fs.rmSync(filePath, { force: true });
      }
    }
  });

  test('chatSendMsgTxt: точка на карте (type=7) -> pwaMsg "Точка на карте"', async () => {
    const caption = `Метка ${Date.now()}`;
    let blankPage: Page | null = null;
    let externalMapRequests = 0;
    const png1x1 = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
      'base64'
    );

    await page2.route('https://static-maps.yandex.ru/**', async (route) => {
      externalMapRequests++;
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: png1x1,
      });
    });

    try {
      blankPage = await blurPage(page2, context2);
      await clearImitatedPushes(page2);
      await sendPlaceMessage(page1, caption);
      await expectImitatedPush(
        page2,
        new RegExp(`^Новое сообщение от "${USERS[1].fio}"$`),
        /^Точка на карте/
      );
      await focusPage(page2, blankPage);
      blankPage = null;

      // Проверяем защиту приватности YandexMapEmbed: без клика внешняя карта не запрашивается
      const mapMsg = chatMessage(page2, caption);
      await expect(mapMsg).toBeVisible({ timeout: 15_000 });
      const mapRoot = mapMsg.locator('.yandexMapRoot');
      await expect(mapRoot.locator('img')).toHaveCount(0);
      expect(externalMapRequests, 'До нажатия кнопки запросов к static-maps.yandex.ru быть не должно').toBe(0);

      const loadMapBtn = mapRoot.getByRole('button', { name: 'Загрузить карту с Яндекса' });
      await expect(loadMapBtn).toBeVisible();
      await loadMapBtn.click();

      const mapImg = mapRoot.locator('img');
      await expect(mapImg).toBeVisible({ timeout: 10_000 });
      await expect(mapImg).toHaveAttribute('referrerpolicy', 'no-referrer');
      expect(externalMapRequests, 'После нажатия кнопки внешняя карта должна загрузиться').toBeGreaterThanOrEqual(1);
    } finally {
      try {
        if (blankPage) {
          await focusPage(page2,blankPage);
        }
      } finally {
        await page2.unroute('https://static-maps.yandex.ru/**');
      }
    }
  });

  // ── chatSendMsgReact ─────────────────────────────────────────────────
  test('chatSendMsgReact: реакция на сообщение и её снятие', async () => {
    const msgText = `Сообщение для реакции ${Date.now()}`;
    let msgId = '';

    await test.step('User1 отправляет сообщение', async () => {
      await openChatWithContact(page1, USERS[2].fio);
      await sendMessage(page1, msgText);
      msgId = await getMsgIdByText(page1, msgText);
      await waitForIncomingMessage(page2, msgText);
    });

    await test.step('User2 ставит реакцию', async () => {
      await openChatWithContact(page2, USERS[1].fio);
      await addReactionToMessage(page2, msgText, EMOJI_TITLE, EMOJI);
      await expectReactionOnMessage(page2, msgText, EMOJI, 1);
    });

    await test.step('User1 получает chatBroadcastMsgReact', async () => {
      await expectReactionOnMessage(page1, msgText, EMOJI, 1);
    });

    await test.step('Проверка БД: chat_msgs.reacts', async () => {
      await expect
        .poll(
          async () => {
            const msg = await getChatMsgById(Number(msgId));
            return JSON.stringify(msg?.reacts ?? null);
          },
          { message: 'В chat_msgs.reacts должна появиться запись', timeout: 10_000 }
        )
        .toBe(JSON.stringify({ [EMOJI]: [IDS[2]] }));
    });

    await test.step('Статистика реакций у автора содержит ФИО User2', async () => {
      await expectReactionAuthor(page1, msgText, EMOJI, USERS[2].fio);
    });

    await test.step('User2 снимает реакцию (toggle)', async () => {
      await removeReactionFromMessage(page2, msgText, EMOJI);
      await expect
        .poll(
          async () => {
            const msg = await getChatMsgById(Number(msgId));
            return msg?.reacts === null;
          },
          { message: 'После снятия реакции chat_msgs.reacts должен стать NULL', timeout: 10_000 }
        )
        .toBe(true);
      await expect(
        chatMessage(page1, msgText).locator('div.oneEmojiBlock').first()
      ).toBeHidden({ timeout: 15_000 });
    });
  });

  // ── Групповое выделение сообщений (forms/Chat.jsx) ───────────────────
  // Последний тест блока личного чата User1-User2: следующий тест начинает с выхода обоих,
  // поэтому состояние чата (сообщения, режим выделения) на него не влияет
  test('Групповое выделение сообщений: вход/выход, удаление (chatDelMsgs) и пересылка с комментарием (chatForwardMsgs)', async () => {
    test.setTimeout(240_000);
    const ts = Date.now();
    const txtA = `Выделение A ${ts}`;
    const txtB = `Выделение B ${ts}`;
    const txtC = `Выделение C ${ts}`;
    const txtD = `Выделение D от второго ${ts}`;
    const comment = `Комментарий к пересылке ${ts}`;
    const fileName = `pw_fwd_${ts}.txt`;
    const fileContent = `Файл для проверки пересылки ${ts}`;
    const caption = `Файл для пересылки ${ts}`;
    const filePath = path.join(os.tmpdir(), fileName);
    const pushTitleRe = new RegExp(`^Новое сообщение от "${USERS[1].fio}"$`);
    const ids = { A: 0, B: 0, C: 0, D: 0, file: 0 };
    let forwardedIds:number[]=[];
    let groupId = 0;
    let blankPage: Page | null = null;

    // режим выделения: класс корня чата, панель действий вместо поля ввода, отмеченные строки - tr.msg-selected
    const selectMode = (page: Page) => page.locator('div.chat-app.chat-select-mode');
    const selectBar = (page: Page) => page.locator('div.chat-select-bar');
    const barButton = (page: Page, text: RegExp) =>
      selectBar(page).locator('button.csb-btn').filter({ hasText: text }).first();
    const headerToggle = (page: Page) => page.locator('div.chat-app header .chat-select-toggle a').first();
    const msgBubble = (page: Page, msgId: number) => page.locator(`div.chat-message[data-msgid="${msgId}"]`).first();
    const selectedIds = (page: Page) =>
      page
        .locator('table#chatMessages tr.msg-selected div.chat-message[data-msgid]')
        .evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-msgid'))));
    const actionsModal = (page: Page) => page.locator('.modal.show').filter({ hasText: 'Действия для сообщения' });
    // долгое нажатие мышью (Chat.jsx: longPressMs=500): удержание без сдвига, отпускание не снимает галочку
    const longPress = async (page: Page, target: Locator) => {
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      expect(box, 'Элемент сообщения для долгого нажатия должен быть видим').not.toBeNull();
      await page.mouse.move(box!.x + Math.min(box!.width / 2, 40), box!.y + box!.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(900);
      await page.mouse.up();
    };

    fs.writeFileSync(filePath, fileContent);

    try {
      await test.step('Подготовка: User1 - A, B, C; User2 - D; User1 - файл с подписью', async () => {
        await openChatWithContact(page1, USERS[2].fio);
        await openChatWithContact(page2, USERS[1].fio);
        for (const txt of [txtA, txtB, txtC]) {
          await sendMessage(page1, txt);
          await waitForIncomingMessage(page2, txt);
        }
        await sendMessage(page2, txtD);
        await waitForIncomingMessage(page1, txtD);
        await sendFileMessage(page1, [filePath], [fileName], caption);
        await expectFileMessage(page1, fileName, caption);
        await expectFileMessage(page2, fileName, caption);
        ids.A = Number(await getMsgIdByText(page1, txtA));
        ids.B = Number(await getMsgIdByText(page1, txtB));
        ids.C = Number(await getMsgIdByText(page1, txtC));
        ids.D = Number(await getMsgIdByText(page1, txtD));
        ids.file = Number(await getMsgIdByText(page1, caption));
        expect(
          ids.A < ids.B && ids.B < ids.C && ids.C < ids.D && ids.D < ids.file,
          `Сообщения должны идти по порядку: ${JSON.stringify(ids)}`
        ).toBe(true);
        groupId = Number((await getChatMsgById(ids.A))?.chat_groups_id);
        expect(groupId, 'Личная группа User1-User2').toBeGreaterThan(0);
        await closeModals(page1);
      });

      await test.step('Кнопка в шапке чата: режим без отметок, поле ввода закрыто панелью; Esc - выход', async () => {
        await headerToggle(page1).click();
        await expect(selectMode(page1)).toBeVisible({ timeout: 5_000 });
        await expect(page1.locator('div.chat-app header .chat-select-toggle.active')).toBeVisible();
        await expect(selectBar(page1)).toContainText('Отметьте сообщения');
        await expect(page1.locator('#chat-input')).toBeHidden();
        await page1.keyboard.press('Escape');
        await expect(selectMode(page1)).toHaveCount(0, { timeout: 5_000 });
        await expect(page1.locator('#chat-input')).toBeVisible();
      });

      await test.step('"Выбрать" в окне действий: отмечено чужое сообщение D, доступно "Ответить"; выход крестиком', async () => {
        const modal = await openMsgActionsModal(page1, txtD);
        await modal.locator('button').filter({ hasText: /^Выбрать$/ }).first().click();
        await expect(modal).toBeHidden({ timeout: 10_000 });
        await expect(selectMode(page1)).toBeVisible({ timeout: 5_000 });
        await expect.poll(() => selectedIds(page1)).toEqual([ids.D]);
        await expect(selectBar(page1)).toContainText('Выбрано: 1');
        await expect(barButton(page1, /^Ответить$/)).toBeVisible();
        await selectBar(page1).locator('button.csb-close').click();
        await expect(selectMode(page1)).toHaveCount(0, { timeout: 5_000 });
      });

      await test.step('Окно User2 неактивно (уведомления - имитация push)', async () => {
        blankPage = await blurPage(page2, context2);
        await clearImitatedPushes(page2);
      });

      await test.step('Удаление: долгое нажатие на A, клики по B и D; удаляются только свои, одним запросом', async () => {
        await longPress(page1, msgBubble(page1, ids.A).locator('p').first());
        await expect(selectMode(page1)).toBeVisible({ timeout: 5_000 });
        // клик, завершающий удержание, галочку не снимает
        await expect.poll(() => selectedIds(page1)).toEqual([ids.A]);
        await expect(selectBar(page1)).toContainText('Выбрано: 1');

        await msgBubble(page1, ids.B).locator('p').first().click();
        await msgBubble(page1, ids.D).locator('p').first().click();
        await expect.poll(() => selectedIds(page1)).toEqual([ids.A, ids.B, ids.D]);
        await expect(selectBar(page1)).toContainText('Выбрано: 3');
        // в режиме выделения клик по сообщению не открывает окно действий
        await expect(actionsModal(page1)).toHaveCount(0);
        // удалять можно только свои: 2 из 3
        await expect(barButton(page1, /^Удалить/)).toHaveText('Удалить (2)');

        await barButton(page1, /^Удалить/).click();
        const confirm = page1.locator('.modal.show').filter({ hasText: 'Удалить выбранные сообщения (2)?' }).first();
        await expect(confirm).toBeVisible({ timeout: 10_000 });
        await expect(confirm).toContainText('Сообщения других участников (1) не будут удалены');
        await confirm.locator('button').filter({ hasText: /^OK$/ }).first().click();
        await expect(confirm).toBeHidden({ timeout: 10_000 });

        await expect(selectMode(page1)).toHaveCount(0, { timeout: 15_000 });
        await expectMessageDeleted(page1, String(ids.A));
        await expectMessageDeleted(page1, String(ids.B));
        await expect(msgBubble(page1, ids.D)).toContainText(txtD);
      });

      await test.step('Проверка БД: A и B удалены (stage=2, непрочитанные сняты), D - нет', async () => {
        await expect
          .poll(async () => [
            Number((await getChatMsgById(ids.A))?.stage),
            Number((await getChatMsgById(ids.B))?.stage),
            Number((await getChatMsgById(ids.D))?.stage),
          ], { message: 'stage сообщений A, B, D', timeout: 10_000 })
          .toEqual([2, 2, 1]);
        const states = await query.find0({
          sql: `SELECT count(*) cnt FROM chat_msgs_state WHERE msg_id IN ($1,$2)`,
          params: [ids.A, ids.B],
        });
        expect(Number(states[0].cnt), 'Удалённые сообщения не числятся непрочитанными').toBe(0);
      });

      await test.step('User2: уведомлений об удалении нет', async () => {
        await expectNoImitatedPush(page2, pushTitleRe, 3_000);
      });

      await test.step('Пересылка: долгое нажатие на C, Shift+клик по файлу (диапазон C..файл), "Переслать"', async () => {
        await longPress(page1, msgBubble(page1, ids.C).locator('p').first());
        await expect(selectMode(page1)).toBeVisible({ timeout: 5_000 });
        await expect.poll(() => selectedIds(page1)).toEqual([ids.C]);
        await msgBubble(page1, ids.file).locator('p').filter({ hasText: caption }).first().click({ modifiers: ['Shift'] });
        await expect.poll(() => selectedIds(page1)).toEqual([ids.C, ids.D, ids.file]);
        await expect(selectBar(page1)).toContainText('Выбрано: 3');

        await barButton(page1, /^Переслать$/).click();
        await expect(selectMode(page1)).toHaveCount(0, { timeout: 5_000 });
        await expect(
          page1.locator('div.chat-send-group > div.chat-send-group-parent')
        ).toContainText('Переотправка сообщений: 3');
      });

      await test.step('Отправка с комментарием: один запрос, комментарий и копии по порядку', async () => {
        await clearImitatedPushes(page2);
        // текст из поля ввода уходит комментарием в том же запросе
        await sendMessage(page1, comment);
        await expect(page1.locator('div.chat-send-group > div.chat-send-group-parent')).toHaveCount(0, { timeout: 10_000 });
        const fwdC = page1.locator('.chat-message').filter({ hasText: 'Переслано от' }).filter({ hasText: txtC }).last();
        const fwdD = page1.locator('.chat-message').filter({ hasText: 'Переслано от' }).filter({ hasText: txtD }).last();
        const fwdFile = page1.locator('.chat-message').filter({ hasText: 'Переслано от' }).filter({ hasText: caption }).last();
        await expect(fwdC).toContainText(`Переслано от ${USERS[1].fio}`, { timeout: 15_000 });
        await expect(fwdD).toContainText(`Переслано от ${USERS[2].fio}`);
        await expect(fwdFile).toContainText(`Переслано от ${USERS[1].fio}`);
        await expect(fwdFile.locator('a.downFileO').first()).toBeVisible();
      });

      await test.step('Проверка БД: комментарий, затем копии C, D, файла (parent_type=2, у файла - те же ключи)', async () => {
        let rows: any[] = [];
        await expect
          .poll(async () => {
            rows = await query.find0({
              sql: `SELECT id, txt, type, parent_id, parent_type, autor_id
                      FROM chat_msgs
                     WHERE chat_groups_id=$1
                       AND id>$2
                     ORDER BY id`,
              params: [groupId, ids.file],
            });
            return rows.map((r) => [Number(r.parent_id) || null, Number(r.parent_type) || null, Number(r.type)]);
          }, { message: 'Комментарий и три копии', timeout: 10_000 })
          .toEqual([
            [null, null, 1],
            [ids.C, 2, 1],
            [ids.D, 2, 1],
            [ids.file, 2, 6],
          ]);
        expect(rows[0].txt).toBe(comment);
        forwardedIds=rows.map(row=>Number(row.id));
        expect(rows.every((r) => Number(r.autor_id) === IDS[1]), 'Автор копий - пересылающий').toBe(true);
        const fileOrig = await getChatMsgById(ids.file);
        expect(rows[3].txt, 'Копия файла ссылается на те же файлы').toBe(fileOrig?.txt);
      });

      await test.step('Пересланный файл скачивается (файл исходного сообщения)', async () => {
        const href = await page1
          .locator('.chat-message')
          .filter({ hasText: 'Переслано от' })
          .filter({ hasText: caption })
          .last()
          .locator('a.downFileO')
          .first()
          .getAttribute('href');
        expect(href, 'Ссылка на скачивание пересланного файла').toBeTruthy();
        const res = await page1.evaluate(async (url) => {
          const r = await fetch(url, { credentials: 'same-origin' });
          return { status: r.status, text: await r.text() };
        }, href!);
        expect(res.status, `GET ${href}`).toBe(200);
        expect(res.text).toBe(fileContent);
      });

      await test.step('User2: одна имитация push на всю пересылку ("Прочитано" - для всех сообщений)', async () => {
        await expectImitatedPush(page2, pushTitleRe, /Переслано сообщений: 3$/);
        // другие push по этой пересылке не придут
        await page2.waitForTimeout(2_000);
        const pushes = (await getImitatedPushes(page2)).filter((p: any) => pushTitleRe.test(p.title || ''));
        expect(pushes.length, 'Одно уведомление на комментарий и три копии').toBe(1);
        expect(pushes[0].options?.body).toBe(`${comment}\nПереслано сообщений: 3`);
        expect(pushes[0].options?.data?.msgIds).toEqual(forwardedIds);
        await expect.poll(()=>page2.evaluate(ids=>ids.map(id=>
          document.querySelector(`#chatMessages .other-message[data-msgid="${id}"]`)?.getAttribute('data-msgstate')
        ),forwardedIds)).toEqual(['2','2','2','2']);
      });

      await test.step('User2 видит удалённые A, B и пересланные сообщения', async () => {
        await focusPage(page2, blankPage);
        blankPage = null;
        await expectMessageDeleted(page2, String(ids.A));
        await expectMessageDeleted(page2, String(ids.B));
        await expect(chatMessage(page2, comment)).toBeVisible({ timeout: 15_000 });
        await expect(
          page2.locator('.chat-message').filter({ hasText: 'Переслано от' }).filter({ hasText: txtC }).last()
        ).toContainText(`Переслано от ${USERS[1].fio}`, { timeout: 15_000 });
        await expect(
          page2.locator('.chat-message').filter({ hasText: 'Переслано от' }).filter({ hasText: caption }).last()
            .locator('a.downFileO').first()
        ).toBeVisible();
        for (const id of forwardedIds) {
          const bubble=msgBubble(page2,id);
          await bubble.scrollIntoViewIfNeeded();
          await expect(bubble).toHaveAttribute('data-msgstate','-1',{timeout:10_000});
        }
      });
    } finally {
      if (blankPage) {
        await focusPage(page2, blankPage);
      }
      // режим выделения и окна не оставляем
      for (const page of [page1, page2]) {
        await closeModals(page).catch(() => {});
        if ((await selectMode(page).count().catch(() => 0)) > 0) {
          await page.keyboard.press('Escape').catch(() => {});
        }
      }
      fs.rmSync(filePath, { force: true });
    }
  });

  test('Негативный сценарий: неверный пароль при авторизации', async () => {
    await logOut(page1);
    await logOut(page2);

    const page=page1;
    await loadGen(page1);
    const pN=performance.now();
    const TEST_DATA={
      login:'neg_test_user'+pN,
      fio: USERS[1].fio,
      email:`neg${pN}@example.com`,
      pwd:'neghash123'
    };
    // Создаём тестового пользователя напрямую в БД (для изоляции)
    await query.find0({
      sql: `INSERT INTO rep_users (fio, login, password, email, status, hash)
            VALUES ($1, $2, $3, $4, 1, $5)
            ON CONFLICT DO NOTHING`,
      params: [
        TEST_DATA.fio,
        TEST_DATA.login,
        'some_hash_password',
        TEST_DATA.email,
        'neghash123'
      ]
    });
    await page.locator('#user').fill(TEST_DATA.login);
    await page.locator('#password').fill('WrongPassword1!');
    await page.locator('.but_enter, input[type="submit"][value="Войти"]').first().click();
    await expect(page.locator('#user')).toBeVisible({ timeout: 10_000 });
    // при неверном пароле код двухфакторной аутентификации не отправляется
    await expect(auth2faModal(page)).toHaveCount(0);
    expect(await get2faEntry(TEST_DATA.login), 'Код входа не должен создаваться при неверном пароле').toBeNull();
    // Очистка
    await query.find0({
      sql: `DELETE FROM rep_users WHERE login = $1`,
      params: [TEST_DATA.login]
    });
  });

  test('Негативный сценарий: неверный код двухфакторной аутентификации', async () => {
    test.skip(isLdapMode(), 'Вход через LDAP: кода подтверждения на email нет, пароль проверяет домен');
    const page = page1;
    const user = USERS[1];
    const userId = IDS[1] ?? Number((await getUserByLogin(user.login)).user_id);
    // количество сессий пользователя: при неверном коде новая не должна появиться
    const countAuth = async () => Number((await query.find0({
      sql: `SELECT count(1) cnt FROM rep_users_auth WHERE user_id = $1`,
      params: [userId]
    }))[0].cnt);
    const modal = auth2faModal(page);
    const codeInput = modal.locator('#auth2faCode');
    const submitBtn = modal.locator('#auth2faSubmit');
    const errorText = modal.locator('#auth2faError');
    let firstEntry: Awaited<ReturnType<typeof wait2faEntry>>;

    await test.step('Верный пароль -> окно ввода кода из email', async () => {
      await loadGen(page);
      await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
      await page.locator('#user').fill(user.login);
      await page.locator('#password').fill(user.password);
      await page.locator('.but_enter, input[type="submit"][value="Войти"]').first().click();
      await expect(modal).toBeVisible({ timeout: 30_000 });
      // email показан частично
      await expect(modal.locator('#auth2faEmail')).toContainText('***@');
      firstEntry = await wait2faEntry(user.login);
      expect(firstEntry.code).toMatch(/^\d{6}$/);
      expect(firstEntry.tries).toBe(0);
      // до ввода кода вход не выполнен
      expect(await page.evaluate(() => localStorage.getItem('keyAuth'))).toBeNull();
    });

    const authCountBefore = await countAuth();

    await test.step('Неверный код: ошибка, окно остаётся открытым, вход не выполнен', async () => {
      await codeInput.fill(wrong2faCode(firstEntry.code));
      await submitBtn.click();
      await expect(errorText).toBeVisible({ timeout: 15_000 });
      await expect(errorText).toContainText('Неверный код подтверждения');
      await expect(errorText).toContainText(`осталось попыток: ${AUTH2FA_MAX_TRIES - 1}`);
      await expect(modal).toBeVisible();
      await expect(page.locator('#user')).toBeAttached();
      expect(await page.evaluate(() => localStorage.getItem('keyAuth'))).toBeNull();
      expect(await countAuth(), 'Неверный код не должен создавать сессию').toBe(authCountBefore);
      // код в Redis тот же, попытка учтена
      const entry = await get2faEntry(user.login, firstEntry.token);
      expect(entry, 'Код должен оставаться действующим после одной ошибки').not.toBeNull();
      expect(entry!.code).toBe(firstEntry.code);
      expect(entry!.tries).toBe(1);
    });

    await test.step('Исчерпание попыток: код удаляется из Redis, ввод блокируется', async () => {
      for (let attempt = 2; attempt <= AUTH2FA_MAX_TRIES; attempt++) {
        await codeInput.fill(wrong2faCode(firstEntry.code));
        await submitBtn.click();
        if (attempt < AUTH2FA_MAX_TRIES) {
          await expect(errorText).toContainText(`осталось попыток: ${AUTH2FA_MAX_TRIES - attempt}`, { timeout: 15_000 });
        }
      }
      await expect(errorText).toContainText('Превышено количество попыток', { timeout: 15_000 });
      await expect(codeInput).toBeDisabled();
      await expect(submitBtn).toBeDisabled();
      await expect(modal.locator('#auth2faResend')).toBeVisible();
      // даже верный код больше не действует
      expect(await get2faEntry(user.login, firstEntry.token), 'Код должен быть удалён после исчерпания попыток').toBeNull();
      expect(await page.evaluate(() => localStorage.getItem('keyAuth'))).toBeNull();
      expect(await countAuth()).toBe(authCountBefore);
    });

    await test.step('Повторная отправка кода и вход с верным кодом', async () => {
      await modal.locator('#auth2faResend').click();
      const newEntry = await wait2faEntry(user.login, firstEntry.token);
      await expect(codeInput).toBeEnabled({ timeout: 30_000 });
      await expect(errorText).toBeHidden();
      await codeInput.fill(newEntry.code);
      await submitBtn.click();
      await expect(modal).toBeHidden({ timeout: 15_000 });
      await expect(page.locator('#user')).toBeHidden({ timeout: 15_000 });
      expect(await page.evaluate(() => localStorage.getItem('keyAuth')), 'keyAuth не установлен после входа').toBeTruthy();
      // код одноразовый - после входа удалён
      expect(await get2faEntry(user.login, newEntry.token)).toBeNull();
      expect(await countAuth()).toBe(authCountBefore + 1);
    });

    await test.step('Выход', async () => {
      await logOut(page);
    });
  });

  test('Негативный сценарий: неверная капча при регистрации', async () => {
    const page=page1;
    // регистрация выключена (REGISTRATION_OFF=1 в backend_l1): формы регистрации нет - та же капча (компонент Captcha,
    // проверка /auth/gen checkCaptcha) в форме «Забыли пароль?»
    const regOff = await isRegistrationOff(page);
    await loadGen(page1);
    const testLogin = `badcap_${Date.now()}`;
    const testEmail = `badcap_${Date.now()}@example.com`;
    // запросы кода восстановления: с неверной капчей форма их отправлять не должна
    const regenRequests: string[] = [];
    const onRequest = (req: any) => {
      if ((req.url().includes('/auth/gen')) && (/"funcName":"regenAuthCode"/.test(req.postData() || ''))) {
        regenRequests.push(req.postData() || '');
      }
    };
    let regModal: Locator;
    if (regOff) {
      await expect(page.locator('a[title="Перейти к регистрации"]'), 'REGISTRATION_OFF=1: ссылки «Регистрация» быть не должно').toHaveCount(0);
      await page.locator('a[title="Перейти к восстановлению пароля"]').click();
      regModal = page.locator('.modal.show').filter({ has: page.locator('.captcha-block') }).last();
      await expect(regModal).toBeVisible({ timeout: 10_000 });
      await setInputValue(regModal.locator('#inputPhone'), USERS[1].email);
      await setInputValue(regModal.locator('#inputPassword'), generateValidPassword());
      page.on('request', onRequest);
    }
    else {
      const regLink = page.locator('a[title="Перейти к регистрации"]');
      await regLink.click();
      regModal = page.locator('.modal.show').filter({ has: page.locator('.captcha-block') }).last();
      await expect(regModal).toBeVisible({ timeout: 10_000 });
      await fillRegistrationForm(regModal, {
        fio: 'Тест Неверной Капчи',
        login: testLogin,
        email: testEmail,
        password: generateValidPassword(),
      });
    }
    // Ждем появления капчи (SVG-картинки)
    const captchaBlock = regModal.locator('.captcha-block');
    await expect(captchaBlock).toBeVisible({ timeout: 15_000 });
    await expect(captchaBlock.locator('svg').first()).toBeVisible({ timeout: 10_000 });
    // Вводим заведомо неверную капчу
    const captchaInput = regModal.locator('#captcha');
    await captchaInput.fill('WRONG');
    // Кликаем кнопку отправки формы
    const nextButton = regModal.locator('button')
      .filter({ hasText: /Далее|Сохранить|Отправить|Зарегистрироваться/i })
      .first();
    await expect(nextButton).toBeVisible();
    await nextButton.click();
    // === ИСПРАВЛЕНИЕ: Ищем ошибку внутри самого блока капчи ===
    // Компонент Captcha рендерит ошибку в div с классом .err
    const captchaError = captchaBlock.locator('.err');
    await expect(captchaError.first()).toBeVisible({ timeout: 10_000 });    
    // Дополнительно проверяем, что текст содержит ожидаемое сообщение
    await expect(captchaError.first()).toContainText(/не правильно|неверн|ошибк/i);
    if (regOff) {
      // запрос мог бы уйти сразу после проверки капчи - даём ему время
      await page.waitForTimeout(1_000);
      page.off('request', onRequest);
      expect(regenRequests, 'С неверной капчей запрос кода восстановления (regenAuthCode) отправляться не должен').toEqual([]);
      await closeModals(page);
    }
    else {
      // Проверяем, что пользователь НЕ был создан в БД
      const user = await getUserByLogin(testLogin);
      expect(user, 'Пользователь не должен быть создан при неверной капче').toBeNull();
    }
  });

  // ═══════════════════════════════════════════════════════════════════════
  // ВХОД ЧЕРЕЗ LDAP (backend_l2 LDAP_RUN=1, тестовый каталог d-ldap - run_docker_ldap_dev.sh).
  // Выполняются только в этом режиме; пользователи - в каталоге (utils/ldap.ts), страница 1 в конце - на форме входа
  // ═══════════════════════════════════════════════════════════════════════

  const ldapOnly = 'Только при входе через LDAP (backend_l2 LDAP_RUN=1)';
  const loginLabel = (page: Page) => page.locator('.divUsrPwd label');

  // ввод в поле React-формы (BootstrapInput)
  const setInputValue = async (input: Locator, value: string) => {
    await input.evaluate((el: HTMLInputElement, v: string) => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
    }, value);
  };

  // попытка входа логином/паролем с формы (без ожидания результата)
  const submitLogin = async (page: Page, login: string, password: string) => {
    await loadGen(page);
    await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
    await page.locator('#user').fill(login);
    await page.locator('#password').fill(password);
    await page.locator('.but_enter, input[type="submit"][value="Войти"]').first().click();
  };

  // метод api страницы (ws.js) - как webRtc в тесте защиты создателя группы: адрес модуля из кода system.js
  const pageApi = async (page: Page, group: string, method: string, args: any[]): Promise<any> => {
    return await page.evaluate(`(async () => {
      const code = await (await fetch('/src/system.js', { cache: 'no-store' })).text();
      const m = code.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
      const ws = await import((m) ? m[1] : '/src/ws.js');
      const fn = ws.api?.[${JSON.stringify(group)}]?.[${JSON.stringify(method)}];
      if (typeof fn !== 'function') {
        throw new Error('Нет метода api.${group}.${method} (не тот экземпляр ws.js или нет авторизации)');
      }
      return await fn(...${JSON.stringify(args)});
    })()`);
  };

  test('LDAP: регистрация и восстановление пароля в приложении отключены', async () => {
    test.skip(!isLdapMode(), ldapOnly);
    const page = page1;
    const stamp = Date.now().toString(36);
    const regData = {
      fio: 'Регистрация Через Форму',
      login: `ldreg_${stamp}`,
      email: `ldreg_${stamp}@example.com`,
      password: generateValidPassword(),
    };

    await test.step('Регистрация с верной капчей: отказ с пояснением, пользователь не создан', async () => {
      await loadGen(page);
      if (await isRegistrationOff(page)) {
        // REGISTRATION_OFF=1: отказывает уже backend_l1 (до backend_l2) - проверяет registrationOff.spec.ts
        await expect(page.locator('#user')).toBeVisible({ timeout: 15_000 });
        await expect(page.locator('a[title="Перейти к регистрации"]'), 'REGISTRATION_OFF=1: ссылки «Регистрация» быть не должно').toHaveCount(0);
        return;
      }
      await submitRegistrationForm(page, regData);
      await expectAlertPlus(page, new RegExp(LDAP_OFF_MESSAGE));
      expect(await getUserByLogin(regData.login), 'При входе через LDAP регистрация не создаёт пользователя').toBeNull();
      await closeModals(page);
    });

    await test.step('Восстановление пароля с верной капчей: отказ с пояснением', async () => {
      // капча генерируется не чаще раза в 3 секунды
      await page.waitForTimeout(3_500);
      await page.locator('a[title="Перейти к восстановлению пароля"]').click();
      const modal = page.locator('.modal.show').filter({ has: page.locator('.captcha-block') }).last();
      await expect(modal.locator('.captcha-block svg').first()).toBeVisible({ timeout: 15_000 });
      await setInputValue(modal.locator('#inputPhone'), USERS[1].email);
      await setInputValue(modal.locator('#inputPassword'), generateValidPassword());
      const captchaKey = await waitForCaptcha(page);
      let captchaText: string | null = null;
      await expect.poll(async () => (captchaText = await getCaptchaText(captchaKey)), { timeout: 5_000 }).toBeTruthy();
      await modal.locator('#captcha').fill(captchaText!.toUpperCase());
      await modal.locator('button').filter({ hasText: /Далее/ }).first().click();
      await expect(modal).toContainText(LDAP_OFF_MESSAGE, { timeout: 15_000 });
      await closeModals(page);
    });
  });

  test('LDAP: неверный пароль домена и отключённая учетная запись - вход не выполняется', async () => {
    test.skip(!isLdapMode(), ldapOnly);
    const page = page1;
    const stamp = Date.now().toString(36);
    const disabledUser = {
      fio: 'Отключённый Пользователь',
      login: `lddis_${stamp}`,
      email: `lddis_${stamp}@example.com`,
      password: generateValidPassword(),
    };
    const countAuth = async (userId: number) => Number((await query.find0({
      sql: `SELECT count(1) cnt FROM rep_users_auth WHERE user_id = $1`,
      params: [userId]
    }))[0].cnt);
    try {
      await test.step('Неверный пароль домена: стандартное сообщение, без кода на email, сессия не создана', async () => {
        const userId = IDS[1] ?? Number((await getUserByLogin(USERS[1].login)).user_id);
        const before = await countAuth(userId);
        await submitLogin(page, USERS[1].login, `${USERS[1].password}x`);
        await expect(loginLabel(page)).toContainText('Неправильное сочетание логин/пароль', { timeout: 15_000 });
        await expect(page.locator('#user')).toBeVisible();
        await expect(auth2faModal(page)).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('keyAuth'))).toBeNull();
        expect(await countAuth(userId)).toBe(before);
      });

      await test.step('Учетная запись отключена в домене: причина из домена, пользователь приложения не создан', async () => {
        await ldapCreateUser(disabledUser, { disabled: true });
        // сначала ответ самого каталога (минуя приложение): AD/Samba на верный пароль отключённой записи - "data 533"
        const domainErr = await ldapBindError(disabledUser.login, disabledUser.password);
        console.log(`[LDAP] Ответ каталога на вход отключённой учетной записи: ${domainErr}`);
        expect(domainErr, 'Каталог должен отклонять вход отключённой учетной записи с кодом "data 533"').toMatch(/data 533/i);
        await submitLogin(page, disabledUser.login, disabledUser.password);
        await expect(
          loginLabel(page),
          'Каталог ответил "data 533", но приложение не показало причину: перезапущен ли backend_l1 после обновления ' +
          '(services/webSocket.js передаёт authMessage от backend_l2)? В журнале backend_l2 - строка "LDAP: домен отклонил вход"'
        ).toContainText('Учетная запись домена отключена', { timeout: 15_000 });
        expect(await page.evaluate(() => localStorage.getItem('keyAuth'))).toBeNull();
        expect(await getUserByLogin(disabledUser.login)).toBeNull();
      });
    } finally {
      await ldapDeleteUser(disabledUser.login).catch((err) => console.log('Удаление пользователя каталога:', err));
    }
  });

  test('LDAP: вход в существующую запись приложения, ФИО/email из каталога, смена пароля и блокировка в приложении', async () => {
    test.skip(!isLdapMode(), ldapOnly);
    const page = page1;
    const stamp = Date.now().toString(36);
    const user = {
      fio: 'Связанный Каталогом',
      login: `ldlnk_${stamp}`,
      email: `ldlnk_${stamp}@example.com`,
      password: generateValidPassword(),
    };
    const rowsByLogin = async () => await query.find0({
      sql: `SELECT user_id, fio, email, status FROM rep_users WHERE lower(login) = lower($1)`,
      params: [user.login]
    });
    let userId = 0;
    try {
      await test.step('Пользователь приложения с тем же логином уже есть (заведён до включения LDAP)', async () => {
        userId = Number((await query.find0({
          sql: `INSERT INTO rep_users (fio, login, password, email, status, hash)
                VALUES ('Локальный Пользователь', $1, 'local', $2, 4, md5(random()::text) || md5(random()::text))
                RETURNING user_id`,
          params: [user.login, `old_${stamp}@example.com`]
        }))[0].user_id);
        await ldapCreateUser(user);
      });

      await test.step('Вход паролем домена - в существующую запись, ФИО и email обновлены из каталога', async () => {
        await loadGen(page);
        await logIn(page, user);
        const rows = await rowsByLogin();
        expect(rows.length, 'Второй пользователь приложения с тем же логином создаваться не должен').toBe(1);
        expect(Number(rows[0].user_id)).toBe(userId);
        expect(rows[0].fio).toBe(user.fio);
        expect(rows[0].email).toBe(user.email);
        const logs = await query.find0({
          sql: `SELECT params_old FROM rep_users_logs WHERE user_id = $1 AND action = 'updLdap'`,
          params: [userId]
        });
        expect(logs.length, 'Обновление из каталога должно быть в rep_users_logs (updLdap)').toBe(1);
        expect(logs[0].params_old.fio).toBe('Локальный Пользователь');
      });

      await test.step('Смена пароля в приложении недоступна: пароль меняется в домене', async () => {
        const res = await pageApi(page, 'auth', 'updPwd', [user.password, generateValidPassword()]);
        expect(res?.err, `Ответ: ${JSON.stringify(res)}`).toBe(srvMsg('srv.ldapPwdInDomain'));
      });

      await test.step('ФИО изменено в каталоге - обновляется при следующем входе', async () => {
        await logOut(page);
        await ldapModifyUser(user.login, { displayName: 'Связанный Изменённый' });
        await loadGen(page);
        await logIn(page, user);
        expect((await rowsByLogin())[0].fio).toBe('Связанный Изменённый');
        await logOut(page);
      });

      for (const status of [5,6]) {
        await test.step(`LDAP при status=${status} отклоняет вход и сохраняет исходную запись`,async ()=>{
          await query.find0({sql:'UPDATE rep_users SET status=$1 WHERE user_id=$2',params:[status,userId]});
          await submitLogin(page,user.login,user.password);
          await expect(loginLabel(page)).toContainText('Учетная запись заблокирована в приложении',{timeout:15_000});
          expect(await page.evaluate(()=>localStorage.getItem('keyAuth'))).toBeNull();
          const rows=await rowsByLogin();
          expect(rows).toHaveLength(1);
          expect(Number(rows[0].user_id)).toBe(userId);
          expect(Number(rows[0].status)).toBe(status);
        });
      }

      await test.step('После отказа с длинной причиной сервер продолжает принимать входы', async () => {
        // причина длиннее 123 байт (лимит причины закрытия WebSocket): раньше ws.close бросал RangeError и процесс
        // backend_l1 падал уже после ответа - падали следующие входы, а не этот тест
        await query.find0({ sql: `UPDATE rep_users SET status = 4 WHERE user_id = $1`, params: [userId] });
        await loadGen(page);
        await logIn(page, user);
        await logOut(page);
      });
    } finally {
      // удаляет и пользователя каталога
      await cleanupUser(user.login).catch((err) => console.log('Чистка пользователя теста LDAP:', err));
    }
  });

  const groupName = `Тест ПВ ${TIMESTAMP}`;
  const groupSysname = `tg_${TIMESTAMP}`;
  let groupId: number;

  test('Сценарий 4: Создание приватной группы и отказ второго пользователя', async () => {
    await test.step('Повторный вход User1 и User2', async () => {
      await loadGen(page1);
      await logIn(page1, USERS[1]);
      await loadGen(page2);
      await logIn(page2, USERS[2]);
    });

    await test.step('User1 создает группу приватную', async () => {
      await createGroup(page1, groupName);
      const g = await getChatGroupByName(groupName);
      expect(g, 'Группа должна быть создана').not.toBeNull();
      groupId = Number(g!.id);
    });

    await test.step('User1 добавляет User2 в группу созданную приватную', async () => {
      await addUserToGroup(page1, groupName, USERS[2].fio);
    });

    await test.step('User2 отказывается от приглашения в группу', async () => {
      await handleGroupInvitation(page2, 'reject');
    });

    await test.step('Проверка: User2 не состоит в группе', async () => {
      await goToContacts(page2);
      const groupInList = page2.locator('table#aside-contacts').getByText(groupName);
      await expect(groupInList).not.toBeVisible({ timeout: 5_000 });
    });
  });

  test('Сценарий 5: отказ и блокировка после приглашения в группу', async () => {
    await test.step('User1 добавляет User2 в группу', async () => {
      await addUserToGroup(page1, groupName, USERS[2].fio);
    });

    await test.step('User2 блокирует User1 и группу', async () => {
      await handleGroupInvitation(page2, 'blockUserAndGroup');
    });

    await test.step('Проверка блокировки в БД', async () => {
      const user1 = await getUserByLogin(USERS[1].login);
      const user2 = await getUserByLogin(USERS[2].login);

      await expect(async () => {
        const userBlock = await query.find0({
          sql: `SELECT * FROM chat_users_block WHERE creator_id = $1 AND user_id = $2`,
          params: [user2!.user_id, user1!.user_id],
        });
        expect(userBlock.length, 'Запись о блокировке пользователя должна существовать').toBeGreaterThan(0);

        const groupBlock = await query.find0({
          sql: `SELECT * FROM chat_groups_block WHERE creator_id = $1 AND group_id = $2`,
          params: [user2!.user_id, groupId],
        });
        expect(groupBlock.length, 'Запись о блокировке группы должна существовать').toBeGreaterThan(0);
      }).toPass({ timeout: 10_000 });

      //удаляем блокировку
      await query.find0({
        sql: `Delete FROM chat_users_block WHERE creator_id = $1 AND user_id = $2`,
        params: [user2!.user_id, user1!.user_id],
      });
      await query.find0({
        sql: `Delete FROM chat_groups_block WHERE creator_id = $1 AND group_id = $2`,
        params: [user2!.user_id, groupId],
      });
    });
  });

  test('Push Приглашение в группу: Окно открыто, но не активно (visibility hidden) -> Отказ', async () => {
    await groupInvitationCheck(
      'visHid',
      page1,
      page2,
      context2,
      groupName,
      USERS[2].fio
    );
  });

  test('Push Приглашение в группу: Вкладка закрыта (проверка реальной отправки бэкендом) -> Отказ', async () => {
    await groupInvitationCheck(
      'pwaPush',
      page1,
      page2,
      context2,
      groupName,
      USERS[2].fio
    );
  });

  test('Push Приглашение в группу: Окно открыто и активно (visibility visible) -> Согласие', async () => {
    await groupInvitationCheck(
      'visVis',
      page1,
      page2,
      context2,
      groupName,
      USERS[2].fio
    );
  });

  test('Сценарий: добавление User3 через вкладку "Остальные" и обмен сообщениями', async () => {
    const msgText = `Привет от User3 ${Date.now()}`;
    let groupLink = '';

    await test.step('Авторизация User3 (User1 и User2 уже залогинены)', async () => {
      await loadGen(page3);
      await logIn(page3, USERS[3]);
    });

    await test.step('User3 не может найти приватную группу по названию', async () => {
      await expectPrivateGroupNotFoundByName(page3, groupName);
    });

    await test.step('User1 получает специальную ссылку группы из просмотра группы', async () => {
      groupLink = await getGroupInviteLink(page1, groupName);
      expect(groupLink).toContain('/#/g/');
    });

    await test.step('User3 подаёт заявку на вступление по специальной ссылке', async () => {
      //'В рамках одного пользователя допускается поиск групп/каналов не чаще 1 раза в 3 секунды'
      await timeoutAsync(3000);
      await joinGroupByInviteLink(page3, groupLink, groupName);
    });

    await test.step('Заявка на вступление приходит только админу группы', async () => {
      await openChatWithGroup(page1, groupName);
      await openChatWithGroup(page2, groupName);
      await expectJoinRequestInChatOnlyForAdmin(
        page1,
        page2,
        USERS[3].fio
      );
    });

    await test.step('Админ одобряет заявку, после чего User3 становится участником', async () => {
      await approveJoinRequestInGroupChat(page1, USERS[3].fio);
      await expectGroupActiveInContacts(page3, groupName);
      const request=await getLastChatMsgByType(groupId,12);
      const joined=await getLastChatMsgByType(groupId,8);
      expect(request).toMatchObject({txt:String(IDS[3]),stage:3});
      expect(joined).toMatchObject({txt:String(IDS[3]),autor_id:IDS[1]});
      expect(joined.id).toBeGreaterThan(request.id);

      // Админ видит решение по заявке. Участнику в открытый чат приходит отдельное событие типа 8.
      const message=(page:Page,id:number)=>page.locator(`table#chatMessages .chat-message[data-msgid="${id}"]`);
      await expect(message(page1,request.id)).toContainText('на вступление одобрена');
      await expect(message(page2,joined.id)).toBeVisible({timeout:30_000});
      await expect(message(page2,joined.id)).toContainText(`Новый пользователь ${USERS[3].fio}`);
      await expect(message(page2,request.id)).toHaveCount(0);

      // В истории событие доступно и автору одобрения. Сама заявка доступна только админам.
      const history=(page:Page)=>pageApi(page,'chat','getMsgs',[{groupId}]);
      const [admin,member]=await Promise.all([history(page1),history(page2)]);
      const event=expect.objectContaining({id:joined.id,type:8,txt:String(IDS[3])});
      expect(admin.rows).toContainEqual(event);
      expect(admin.rows).toContainEqual(expect.objectContaining({id:request.id,type:12,stage:3}));
      expect(member.rows).toContainEqual(event);
      expect(member.rows).not.toContainEqual(expect.objectContaining({type:12}));
    });

    await test.step('User3 покидает группу', async () => {
      await leaveGroup(page3, groupName);
    });

    await test.step('User1 добавляет User3 в группу через вкладку "Остальные"', async () => {
      await addUserToGroupFromOtherTab(page1, groupName, USERS[3]);
    });

    await test.step('User3 принимает приглашение в группу', async () => {
      await handleGroupInvitation(page3, 'accept');

      // Проверяем, что группа появилась в списке контактов User3

      // Проверяем, что группа появилась в списке контактов User3
      await goToContacts(page3);
      await expect(
        page3.locator('table#aside-contacts').getByText(groupName).first()
      ).toBeVisible({ timeout: 15000 });
    });

    await test.step('User3 отправляет сообщение в группу', async () => {
      await openChatWithGroup(page3, groupName);
      await sendMessage(page3, msgText);
    });

    await test.step('User1 получает сообщение от User3', async () => {
      // User1 уже находится в чате группы после addUserToGroupFromOtherTab
      await waitForIncomingMessage(page1, msgText);
    });

    await test.step('User2 получает сообщение от User3', async () => {
      await openChatWithGroup(page2, groupName);
      await waitForIncomingMessage(page2, msgText);
    });
  });

  test('Сценарий: обмен сообщениями в группе', async () => {
    await test.step('Обмен сообщениями в группе', async () => {
      const msg1 = 'Привет от User1 в группе!';
      await openChatWithGroup(page1, groupName);
      await sendMessage(page1, msg1);

      await openChatWithGroup(page2, groupName);
      await waitForIncomingMessage(page2, msg1);
      await waitForIncomingMessage(page3, msg1);

      const msg2 = 'Привет от User2 в группе!';
      await sendMessage(page2, msg2);

      await waitForIncomingMessage(page1, msg2);
      await waitForIncomingMessage(page3, msg2);
    });
  });

  // Кнопка "Добавить в контакты" в окне информации о пользователе (клик по аватару автора в чате группы).
  // В конце User2 отказывает → контакт User3-User2 не создаётся, состояние для следующих тестов не меняется.
  test('Информация о пользователе из чата группы: "Добавить в контакты" -> приглашение получателю', async () => {
    const msgUser1 = `User1 перед карточкой ${Date.now()}`;
    const msgUser2 = `User2 для карточки ${Date.now()}`;
    // личный контакт (группа типа 1) между двумя пользователями
    const contactSql = `SELECT g.creator_id, g.status
                          FROM chat_groups g
                          JOIN chat_groups_members m1 ON m1.chat_groups_id=g.id AND m1.user_id=$1
                          JOIN chat_groups_members m2 ON m2.chat_groups_id=g.id AND m2.user_id=$2
                         WHERE g.type=1`;

    await test.step('Предусловие (БД): User3 и User2 не в контактах, User1 и User2 в контактах', async () => {
      const rows32 = await query.find0({ sql: contactSql, params: [IDS[3], IDS[2]] });
      expect(rows32.length, 'User3 и User2 не должны быть в контактах до начала теста').toBe(0);
      const rows12 = await query.find0({ sql: contactSql, params: [IDS[1], IDS[2]] });
      expect(rows12.length, 'User1 и User2 должны быть в контактах (Сценарий 3)').toBe(1);
    });

    await test.step('User1 и User2 пишут в группу (у сообщения User2 выводится аватар автора)', async () => {
      await openChatWithGroup(page1, groupName);
      await sendMessage(page1, msgUser1);
      await openChatWithGroup(page2, groupName);
      await waitForIncomingMessage(page2, msgUser1);
      await sendMessage(page2, msgUser2);
      await waitForIncomingMessage(page1, msgUser2);
      await openChatWithGroup(page3, groupName);
      await waitForIncomingMessage(page3, msgUser2);
    });

    await test.step('User1: User2 уже в контактах → кнопки "Добавить в контакты" нет', async () => {
      const modal = await openUserInfoFromChatMsg(page1, msgUser2, USERS[2].fio);
      await expect(modal.getByText(USERS[2].login, { exact: true })).toBeVisible({ timeout: 5_000 });
      await expect(addToContactsButton(modal)).toHaveCount(0);
      await closeModals(page1);
    });

    await test.step('User3: User2 не в контактах → нажимает "Добавить в контакты"', async () => {
      const modal = await openUserInfoFromChatMsg(page3, msgUser2, USERS[2].fio);
      const addBtn = addToContactsButton(modal);
      await expect(
        addBtn,
        'Для пользователя не из контактов должна отображаться кнопка "Добавить в контакты"'
      ).toBeVisible({ timeout: 5_000 });
      await addBtn.click();
      // после отправки приглашения кнопка исчезает (пользователь уже на подтверждении)
      await expect(addBtn).toBeHidden({ timeout: 15_000 });
      await closeModals(page3);
    });

    await test.step('Проверка БД: создана заявка в контакты (type=1, status=2) от User3', async () => {
      await expect
        .poll(
          async () => {
            const rows = await query.find0({ sql: contactSql, params: [IDS[3], IDS[2]] });
            return (rows.length === 1) ? `${+rows[0].creator_id}:${+rows[0].status}` : `rows:${rows.length}`;
          },
          { message: 'Должна появиться заявка в контакты User3 → User2', timeout: 10_000 }
        )
        .toBe(`${IDS[3]}:2`);
    });

    await test.step('У User3 заявка в боковом меню "на подтверждении" и считается своей (не входящей)', async () => {
      await goToContacts(page3);
      const row = page3
        .locator('table#aside-contacts tbody tr')
        .filter({ hasText: USERS[2].fio })
        .first();
      await expect(row).toContainText('на подтверждении', { timeout: 10_000 });
      // своя заявка: при выборе доступно удаление (отмена), а не окно подтверждения входящего приглашения
      await row.click();
      await expect(page3.locator('li#aside-contacts.tableSQLdeleteRow').first()).toBeVisible({ timeout: 10_000 });
      await expect(
        page3.locator('.modal.show').filter({ hasText: /Подтверждение добавления/i })
      ).toHaveCount(0);
    });

    await test.step('User2 получает приглашение в контакты от User3 и отказывается', async () => {
      await expect(
        page2
          .locator('.modal.show')
          .filter({ hasText: /Подтверждение добавления/i })
          .filter({ hasText: USERS[3].fio })
          .first(),
        'User2 должен получить окно подтверждения добавления в контакты от User3'
      ).toBeVisible({ timeout: 30_000 });
      await handleContactInvitation(page2, 'reject');
      await expect(
        page2.locator('table#aside-contacts').getByText(USERS[3].fio).first()
      ).not.toBeVisible({ timeout: 10_000 });
    });

    await test.step('User3 получает уведомление об отказе, заявка удалена', async () => {
      await expectAlertPlus(
        page3,
        new RegExp(`Пользователь ${USERS[2].fio} .*отказался от Вашего приглашения в контакты`)
      );
      await expect(
        page3.locator('table#aside-contacts').getByText(USERS[2].fio).first()
      ).not.toBeVisible({ timeout: 10_000 });
      await expect
        .poll(
          async () => (await query.find0({ sql: contactSql, params: [IDS[3], IDS[2]] })).length,
          { message: 'Заявка в контакты User3 → User2 должна быть удалена', timeout: 10_000 }
        )
        .toBe(0);
    });

    await test.step('Возврат User3 в чат группы', async () => {
      await openChatWithGroup(page3, groupName);
    });
  });

  test('В фоне приходят сообщение в группу и уведомление', async () => {
    await sendMsgCheck(
      'visHid',
      page1, 
      page2, 
      context2,
      groupName
    );      
  });

  test('Группа открыта в фоновой вкладке, вторая вкладка той же сессии показывает другой чат', async ()=>{
    const sibling=await context2.newPage();
    let blank: Page|null=null;
    const text=`Группа в первой вкладке ${Date.now()}`;
    let id:string;
    const unread=()=>query.find0({
      sql:'SELECT state FROM chat_msgs_state WHERE msg_id=$1 AND user_id=$2',
      params:[Number(id),IDS[2]]
    });
    try {
      await openAppLoggedIn(sibling,USERS[2]);
      await openChatWithContact(sibling,USERS[1].fio);
      expect(sibling.url()).not.toBe(page2.url());
      blank=await blurPage(page2,context2);
      await sendMessage(page1,text);
      id=await getMsgIdByText(page1,text);
      const selector=`#chatMessages .other-message[data-msgid="${id}"]`;
      await expectImitatedPush(sibling,/Новое сообщение/,new RegExp(text));
      await expect.poll(()=>page2.evaluate(selector=>{
        const rows=document.querySelectorAll(selector);
        return [document.visibilityState,rows.length,rows[0]?.getAttribute('data-msgstate')];
      },selector),{timeout:15_000}).toEqual(['hidden',1,'2']);
      await expect(sibling.locator(selector)).toHaveCount(0);
      expect((await getImitatedPushes(page2)).filter(p=>p.options?.body?.includes(text))).toHaveLength(0);

      // В первую (не primary) фоновую вкладку доходят и реакции (chatBroadcastMsgReact), и удаления (chatBroadcastMsgsDel).
      await addReactionToMessage(page3,text,EMOJI_TITLE,EMOJI);
      await expect.poll(()=>page2.evaluate(({selector,emoji})=>{
        const row=document.querySelector(selector);
        const block=Array.from(row?.querySelectorAll('div.oneEmojiBlock') || []).find(el=>el.textContent?.includes(emoji));
        return [document.visibilityState,block?.querySelector('a.maEmojiLength')?.textContent?.trim() ?? null];
      },{selector,emoji:EMOJI}),{timeout:15_000}).toEqual(['hidden','1']);

      const delText=`Удаление в первой вкладке ${Date.now()}`;
      await sendMessage(page1,delText);
      const delId=await getMsgIdByText(page1,delText);
      const delSelector=`#chatMessages .other-message[data-msgid="${delId}"]`;
      await expect.poll(()=>page2.evaluate(s=>document.querySelector(s)?.getAttribute('data-msgstate') ?? null,delSelector),{timeout:15_000}).toBe('2');
      await deleteMessage(page1,delText);
      await expect.poll(()=>page2.evaluate(s=>[
        document.visibilityState,
        /Сообщение удалено/i.test(document.querySelector(s)?.textContent || '')
      ],delSelector),{timeout:15_000}).toEqual(['hidden',true]);
      // За время реакции и удаления исходное сообщение могло ошибочно
      // прочитаться в фоне. Проверяем до возвращения фокуса обе стороны.
      await expect(page2.locator(selector)).toHaveAttribute('data-msgstate','2');
      await expect.poll(unread).toEqual([{state:2}]);
      const pushIds=async (page:Page)=>(await getImitatedPushes(page))
        .map(p=>String(p.options?.data?.msgId)).filter(msgId=>[id,delId].includes(msgId));
      await expect.poll(()=>pushIds(sibling)).toEqual([id,delId]);
      expect(await pushIds(page2)).toEqual([]);
    } finally {
      await sibling.close();
      await focusPage(page2,blank);
    }
    const bubble=page2.locator(`#chatMessages .other-message[data-msgid="${id}"]`);
    await bubble.scrollIntoViewIfNeeded();
    await expect(bubble).toHaveAttribute('data-msgstate','-1',{timeout:10_000});
    await expect.poll(unread).toHaveLength(0);
  });

  test('Push сообщение в группе: Окно открыто и активно (visibility visible)', async () => {                
    await sendMsgCheck(
      'visVis',
      page1, 
      page2, 
      context2,
      groupName
    );
  });

  test('Push сообщение в группе: Вкладка закрыта (проверка реальной отправки бэкендом)', async () => {
    await sendMsgCheck(
      'pwaPush',
      page1,
      page2,
      context2,
      groupName
    );
  });

  // Настройка "Получать уведомления" (GroupUserSettings, chat_groups_user_settings.pwa_push) у User2:
  // для контакта User1 - в окне "Информация о контакте", для группы - в окне просмотра группы (оба из шапки чата).
  // Выключена: сообщения доходят, но нет уведомления в фоновой вкладке (ws.js) и web-push бэкенда при закрытой;
  // значение сохраняется в БД, при повторном открытии окна и после перезагрузки. Включена - уведомления снова есть.
  // В конце уведомления User2 включены (записи настроек удалены): следующие тесты ждут push для User2.
  test('Настройка "Получать уведомления": выключение и включение для контакта и группы', async () => {
    let contactGroupId = 0;
    let blankPage: Page | null = null;
    // true - тест дошёл до конца, страницу User2 в finally перезагружать не нужно
    let isDone = false;

    // настройка User2 в БД: null - записи нет (по умолчанию уведомления включены)
    const getPwaPushDb = async (gid: number): Promise<boolean | null> => {
      const rows = await query.find0({
        sql: `SELECT pwa_push FROM chat_groups_user_settings WHERE chat_groups_id=$1 AND user_id=$2`,
        params: [gid, IDS[2]],
      });
      return (rows.length > 0) ? rows[0].pwa_push : null;
    };
    const expectPwaPushDb = async (gid: number, val: boolean): Promise<void> => {
      await expect
        .poll(() => getPwaPushDb(gid), {
          message: `chat_groups_user_settings.pwa_push (чат ${gid}, User2) должно стать ${val}`,
          timeout: 10_000,
        })
        .toBe(val);
    };
    // User1 пишет в открытый у User2 чат при фоновой вкладке User2: сообщение доходит по вебсокету,
    // уведомление (ws.js sendPwaPush -> SW) - только при включённой настройке
    const checkBackgroundPush = async (msgText: string, expectPush: boolean): Promise<void> => {
      blankPage = await blurPage(page2, context2);
      expect(await page2.evaluate(() => document.visibilityState)).toBe('hidden');
      await clearImitatedPushes(page2);
      await sendMessage(page1, msgText);
      await waitForIncomingMessage(page2, msgText);
      if (expectPush) {
        await expectImitatedPush(page2, /Новое сообщение/, new RegExp(msgText));
      }
      else {
        // уведомление показывается сразу после отрисовки сообщения - пауза с запасом
        await page2.waitForTimeout(2_000);
        const pushes = (await getImitatedPushes(page2))
          .filter((p: any) => (p.options?.body || '').includes(msgText));
        expect(
          pushes.length,
          `При выключенной настройке не ожидалось уведомление о "${msgText}": ${JSON.stringify(pushes)}`
        ).toBe(0);
      }
      await focusPage(page2, blankPage);
      blankPage = null;
    };
    // User1 пишет в группу при закрытой вкладке User2: web-push бэкенда (mock-сервер, /push/2) -
    // только при включённой настройке. Рассылка выполнена, когда сообщение дошло до User3 (чат группы открыт).
    const checkClosedTabPush = async (msgText: string, expectPush: boolean): Promise<void> => {
      await page2.goto('about:blank');
      await page2.waitForTimeout(2_000);
      clearReceivedPushes();
      await sendMessage(page1, msgText);
      const user2Pushes = () => getReceivedPushes().filter((p) => p.endpoint.includes('/push/2')).length;
      if (expectPush) {
        await expect
          .poll(user2Pushes, { message: 'Бэкенд Л1 должен отправить web-push для User2', timeout: 20_000 })
          .toBeGreaterThan(0);
      }
      else {
        await waitForIncomingMessage(page3, msgText);
        await page2.waitForTimeout(3_000);
        expect(user2Pushes(), 'При выключенной настройке web-push для User2 не ожидался').toBe(0);
      }
      await page2.goto('/');
      await expect(page2.locator('.pro-sidebar').first()).toBeVisible({ timeout: 15_000 });
      await openChatWithGroup(page2, groupName);
    };

    try {
      await test.step('Предусловие (БД): контакт User1-User2 есть, уведомления User2 не выключены', async () => {
        const rows = await query.find0({
          sql: `SELECT g.id
                  FROM chat_groups g
                  JOIN chat_groups_members m1 ON m1.chat_groups_id=g.id AND m1.user_id=$1
                  JOIN chat_groups_members m2 ON m2.chat_groups_id=g.id AND m2.user_id=$2
                 WHERE g.type=1 AND g.status=1`,
          params: [IDS[1], IDS[2]],
        });
        expect(rows.length, 'User1 и User2 должны быть в контактах (Сценарий 3)').toBe(1);
        contactGroupId = Number(rows[0].id);
        expect(await getPwaPushDb(contactGroupId)).not.toBe(false);
        expect(await getPwaPushDb(groupId)).not.toBe(false);
      });

      // ── контакт ──
      await test.step('User2: в "Информации о контакте" User1 уведомления включены, выключает -> pwa_push=false в БД', async () => {
        await openChatWithContact(page2, USERS[1].fio);
        const modal = await openChatInfoFromHeader(page2, USERS[1].fio, false);
        await expect(pwaPushCheckbox(modal, 'пользователя')).toBeChecked({ timeout: 5_000 });
        await setPwaPushInModal(modal, 'пользователя', false);
        await expectPwaPushDb(contactGroupId, false);
        await closeModals(page2);
      });

      await test.step('Повторное открытие окна: уведомления от контакта выключены', async () => {
        const modal = await openChatInfoFromHeader(page2, USERS[1].fio, false);
        await expect(pwaPushCheckbox(modal, 'пользователя')).not.toBeChecked({ timeout: 5_000 });
        await closeModals(page2);
      });

      await test.step('Фоновая вкладка User2: сообщение от User1 дошло, уведомления нет', async () => {
        await openChatWithContact(page1, USERS[2].fio);
        await checkBackgroundPush(`Уведомления контакт выкл ${Date.now()}`, false);
      });

      await test.step('User2 включает уведомления от контакта -> pwa_push=true в БД', async () => {
        const modal = await openChatInfoFromHeader(page2, USERS[1].fio, false);
        await setPwaPushInModal(modal, 'пользователя', true);
        await expectPwaPushDb(contactGroupId, true);
        await closeModals(page2);
      });

      await test.step('Фоновая вкладка User2: уведомление от контакта снова показывается', async () => {
        await checkBackgroundPush(`Уведомления контакт вкл ${Date.now()}`, true);
      });

      // ── группа ──
      await test.step('User2: в окне просмотра группы уведомления включены, выключает -> pwa_push=false в БД', async () => {
        await openChatWithGroup(page1, groupName);
        await openChatWithGroup(page3, groupName);
        await openChatWithGroup(page2, groupName);
        const modal = await openChatInfoFromHeader(page2, groupName, true);
        await expect(pwaPushCheckbox(modal, 'группы')).toBeChecked({ timeout: 5_000 });
        await setPwaPushInModal(modal, 'группы', false);
        await expectPwaPushDb(groupId, false);
        await closeModals(page2);
      });

      await test.step('Фоновая вкладка User2: сообщение в группе дошло, уведомления нет', async () => {
        await checkBackgroundPush(`Уведомления группа выкл ${Date.now()}`, false);
      });

      await test.step('Вкладка User2 закрыта: бэкенд не отправляет web-push от группы', async () => {
        await checkClosedTabPush(`Уведомления группа закрыта выкл ${Date.now()}`, false);
      });

      await test.step('После перезагрузки (chat.getContacts) выключено -> User2 включает, pwa_push=true в БД', async () => {
        const modal = await openChatInfoFromHeader(page2, groupName, true);
        await expect(pwaPushCheckbox(modal, 'группы')).not.toBeChecked({ timeout: 5_000 });
        await setPwaPushInModal(modal, 'группы', true);
        await expectPwaPushDb(groupId, true);
        await closeModals(page2);
      });

      await test.step('Вкладка User2 закрыта: web-push от группы снова отправляется', async () => {
        await checkClosedTabPush(`Уведомления группа закрыта вкл ${Date.now()}`, true);
      });
      isDone = true;
    } finally {
      if (blankPage) {
        await focusPage(page2, blankPage).catch(() => {});
      }
      // состояние по умолчанию (как до теста): записей нет - уведомления включены
      await query.find0({
        sql: `DELETE FROM chat_groups_user_settings WHERE user_id=$1 AND chat_groups_id = ANY($2)`,
        params: [IDS[2], [groupId, contactGroupId].filter((el) => (el > 0))],
      }).catch((err: any) => console.error('Ошибка восстановления настроек уведомлений:', err));
      if (!isDone) {
        // тест прерван: в памяти страницы могла остаться выключенная настройка - перечитываем контакты
        await closeModals(page2).catch(() => {});
        await page2.goto('/').catch(() => {});
        await expect(page2.locator('.pro-sidebar').first()).toBeVisible({ timeout: 15_000 }).catch(() => {});
      }
    }
  });

  // ── chatGroupMemberAdminAgreement ────────────────────────────────────
  test('chatGroupMemberAdminAgreement: админ отклоняет заявку на вступление (agree=4)', async () => {
    let groupLink = '';

    await test.step('User1 берёт ссылку-приглашение', async () => {
      groupLink = await getGroupInviteLink(page1, groupName);
      expect(groupLink).toContain('/#/g/');
    });

    //на текущий момент пользователь уже в группе надо сначала покинуть приватный канал
    await test.step('User3 покидает группу', async () => {
      await leaveGroup(page3, groupName);
    });

    await test.step('User3 подаёт заявку по ссылке', async () => {
      await joinGroupByInviteLink(page3, groupLink, groupName);
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[3]!))?.status), {
          message: 'Заявка User3 должна получить status=3',
          timeout: 15_000,
        })
        .toBe(3);
    });

    await test.step('Заявка видна только админу (тип 12)', async () => {
      await openChatWithGroup(page1, groupName);
      await expectServiceMessage(page1, /Заявка на вступление от пользователя/);
      await openChatWithGroup(page2, groupName);
      await expect(
        page2
          .locator('.chat-message')
          .filter({ hasText: 'Заявка на вступление от пользователя' })
          .first()
      ).not.toBeVisible({ timeout: 5_000 });
    });

    await test.step('Админ отклоняет заявку (agree=4)', async () => {
      await rejectJoinRequestInGroupChat(page1, USERS[3].fio, 'reject');
    });

    await test.step('User3 получает chatBroadcastGroupMemberAdminAgreementCallback', async () => {
      await expectAlertPlus(
        page3,
        new RegExp(`Администрация группы "${groupName}" отказала вам в членстве`)
      );
      await goToContacts(page3);
      await expect(
        page3.locator('table#aside-contacts').getByText(groupName).first()
      ).not.toBeVisible({ timeout: 10_000 });
    });

    await test.step('Проверка БД: заявка удалена, chat_msgs.stage=4', async () => {
      await expect
        .poll(async () => (await getGroupMember(groupId, IDS[3]!)) === null, {
          message: 'Запись chat_groups_members для User3 должна быть удалена',
          timeout: 10_000,
        })
        .toBe(true);
      const msg = await getLastChatMsgByType(groupId, 12);
      expect(msg, 'Сообщение типа 12 должно существовать').not.toBeNull();
      expect(Number(msg!.stage)).toBe(4);
    });
  });

  test('chatGroupMemberAdminAgreement: отклонение с блокировкой заявителя (agree=5)', async () => {
    let groupLink = '';

    await test.step('User3 повторно подаёт заявку по ссылке', async () => {
      groupLink = await getGroupInviteLink(page1, groupName);
      await joinGroupByInviteLink(page3, groupLink, groupName);
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[3]!))?.status), {
          message: 'Заявка User3 должна получить status=3',
          timeout: 15_000,
        })
        .toBe(3);
    });

    await test.step('Админ блокирует заявителя (agree=5)', async () => {
      await openChatWithGroup(page1, groupName);
      await rejectJoinRequestInGroupChat(page1, USERS[3].fio, 'block');
    });

    await test.step('Оживляем страницу админа после краха фронтенда', async () => {
      page1 = await revivePage(page1, context1, USERS[1]);
    });

    await test.step('User3 получает callback с текстом о блокировке', async () => {
      await expectAlertPlus(
        page3,
        new RegExp(
          `Администрация группы "${groupName}" отказала вам в членстве и заблокировала Вас от дальнейших попыток вступления`
        )
      );
    });

    await test.step('Проверка БД: chat_groups_members.status=8, chat_msgs.stage=5', async () => {
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[3]!))?.status), {
          message: 'Заявитель должен получить статус 8 (заблокирован)',
          timeout: 10_000,
        })
        .toBe(8);
      const msg = await getLastChatMsgByType(groupId, 12);
      expect(Number(msg!.stage)).toBe(5);
    });

    await test.step('Чистка: убираем блокировку заявителя', async () => {
      await query.find0({
        sql: `DELETE FROM chat_groups_members WHERE chat_groups_id = $1 AND user_id = $2`,
        params: [groupId, IDS[3]],
      });
      await clearBlocks(IDS[3]!, IDS[1], groupId);
    });
  });

  // ── chatGroupAdminsAdd / chatGroupAdminAgreement / chatGroupAdminsDel ─
  test('chatGroupAdminsAdd: приглашение (окно неактивно) -> chatGroupAdminAgreement отказ (agree=2)', async () => {
    let blankPage: Page | null = null;

    try {
      await test.step('Окно User2 неактивно', async () => {
        await page2.bringToFront();
        blankPage = await blurPage(page2, context2);
        await clearImitatedPushes(page2);
      });

      await test.step('User1 приглашает User2 в администраторы', async () => {
        await addAdminToGroup(page1, groupName, USERS[2].fio);
      });

      await test.step('Проверка pwaTitle/pwaMsg (chatBroadcastGroupAdminAgreement)', async () => {
        await expectImitatedPush(
          page2,
          /^Подтверждение стать администратором$/,
          new RegExp(`^Группы "${groupName}" от пользователя "${USERS[1].fio}"$`)
        );
      });

      await test.step('Проверка БД: chat_groups_admin.status=2, chat_groups_members.status=6', async () => {
        await expect
          .poll(async () => Number((await getGroupAdmin(groupId, IDS[2]!))?.status), {
            message: 'Приглашение в админы должно получить status=2',
            timeout: 15_000,
          })
          .toBe(2);
        await expect
          .poll(async () => Number((await getGroupMember(groupId, IDS[2]!))?.status), {
            message: 'Участнику, которому предложили стать админом, ставится status=6',
            timeout: 15_000,
          })
          .toBe(6);
      });

      await test.step('User2 отклоняет приглашение (agree=2)', async () => {
        await focusPage(page2, blankPage);
        blankPage = null;
        await handleAdminInvitation(page2, 'reject');
      });

      await test.step('Проверка БД: приглашение удалено, участник снова status=1', async () => {
        await expect
          .poll(async () => (await getGroupAdmin(groupId, IDS[2]!)) === null, {
            message: 'Запись chat_groups_admin должна быть удалена после отказа',
            timeout: 10_000,
          })
          .toBe(true);
        await expect
          .poll(async () => Number((await getGroupMember(groupId, IDS[2]!))?.status), {
            message: 'Статус участника должен вернуться к 1',
            timeout: 10_000,
          })
          .toBe(1);
      });
    } finally {
      if (blankPage) await focusPage(page2, blankPage);
    }
  });

  test('chatGroupAdminsAdd: вкладка получателя закрыта -> согласие (agree=1), тип 10', async () => {
    await test.step('Закрываем вкладку User2', async () => {
      await page2.goto('about:blank');
      await page2.waitForTimeout(2000);
      clearReceivedPushes();
    });

    await test.step('User1 повторно приглашает User2 в администраторы', async () => {
      await addAdminToGroup(page1, groupName, USERS[2].fio);
    });

    await test.step('User2 возвращается и принимает приглашение', async () => {
      await page2.goto('/');
      await expect(page2.locator('.pro-sidebar').first()).toBeVisible({ timeout: 15_000 });
      await handleAdminInvitation(page2, 'accept');
    });

    await test.step('Проверка БД: chat_groups_admin.status=1', async () => {
      await expect
        .poll(async () => Number((await getGroupAdmin(groupId, IDS[2]!))?.status), {
          message: 'После согласия админ должен получить status=1',
          timeout: 15_000,
        })
        .toBe(1);
    });

    let msgAdmin;
    await test.step('В чате группы появилось сообщение типа 10 (msgGA)', async () => {
      await openChatWithGroup(page1, groupName);
      const service = await expectServiceMessage(page1, /Новый администратор/);
      await expect(service).toContainText(USERS[2].fio);
      msgAdmin = await getLastChatMsgByType(groupId, 10);
      expect(msgAdmin, 'Сообщение типа 10 должно быть создано').not.toBeNull();
      expect(msgAdmin!.txt).toBe(String(IDS[2]));
    });
    
    await test.step('Сообщение типа 8 при этом НЕ создаётся (User2 уже был участником)', async () => {
      const msgs = await query.find0({
        sql: `SELECT count(1)::int cnt 
                FROM chat_msgs
               WHERE chat_groups_id=$1 
                 AND type=8 AND txt=$2
                 AND insdate>=$3`,
        params: [groupId, String(IDS[2]),msgAdmin.insdate],
      });
      expect(msgs[0].cnt, 'msgGM не должен создаваться для действующего участника').toBe(0);
    });
  });

  test('chatGroupAdminsDel: снятие полномочий действующего администратора (тип 11)', async () => {
    await test.step('User1 снимает полномочия с User2', async () => {
      await removeAdminFromGroup(page1, groupName, USERS[2].fio);
    });

    await test.step('Проверка БД: запись chat_groups_admin удалена', async () => {
      await expect
        .poll(async () => (await getGroupAdmin(groupId, IDS[2]!)) === null, {
          message: 'Администратор должен быть удалён из chat_groups_admin',
          timeout: 15_000,
        })
        .toBe(true);
    });

    await test.step('В чате группы появилось сообщение типа 11', async () => {
      await openChatWithGroup(page1, groupName);
      const service = await expectServiceMessage(page1, /удален из списка администраторов/);
      await expect(service).toContainText(USERS[2].fio);
      const msg = await getLastChatMsgByType(groupId, 11);
      expect(msg, 'Сообщение типа 11 должно быть создано').not.toBeNull();
      expect(msg!.txt).toBe(String(IDS[2]));
    });

    await test.step('User2 остался участником группы', async () => {
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[2]!))?.status), {
          timeout: 10_000,
        })
        .toBe(1);
      await expectUserInGroupAdmins(page1, groupName, USERS[2].fio, false);
    });
  });

  //можно пригласить в админы только или члена группы или пользователя из контактов
  //3 пользователь не добавлен в контакты для тестирования других сценариев
  test('chatGroupAdminAgreement: согласие не-участника (msgGA тип 10 + msgGM тип 8)', async () => {
    await test.step('User1 исключает User2 из участников группы', async () => {
      await removeMemberFromGroup(page1, groupName, USERS[2].fio);
    });
    await test.step('User2 получает chatBroadcastGroupMemberDel и теряет группу', async () => {
      await expectAlertPlus(
        page2,
        new RegExp(`Администрация группы "${groupName}" удалила вас из своих членов`)
      );
      await expect(
        page2.locator('table#aside-contacts').getByText(groupName).first()
      ).not.toBeVisible({ timeout: 15_000 });
    });

    await test.step('User1 приглашает в админы User2, который теперь не состоит в группе', async () => {
      await addAdminToGroup(page1, groupName, USERS[2].fio);
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[2]!))?.status), {
          message: 'Не-участнику при приглашении в админы ставится status=5',
          timeout: 15_000,
        })
        .toBe(5);
    });

    await test.step('User2 принимает приглашение', async () => {
      await handleAdminInvitation(page2, 'accept');
      await goToContacts(page2);
      await expect(
        page2.locator('table#aside-contacts').getByText(groupName).first()
      ).toBeVisible({ timeout: 15_000 });
    });

    await test.step('Проверка БД: User2 стал админом и участником', async () => {
      await expect
        .poll(async () => Number((await getGroupAdmin(groupId, IDS[2]!))?.status), {
          timeout: 15_000,
        })
        .toBe(1);
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[2]!))?.status), {
          timeout: 15_000,
        })
        .toBe(1);
    });

    await test.step('В чате появились оба сервисных сообщения: тип 10 и тип 8', async () => {
      await openChatWithGroup(page1, groupName);
      await expectServiceMessage(page1, /Новый администратор/);
      await expectServiceMessage(page1, /Новый пользователь/);
      const msgGA = await getLastChatMsgByType(groupId, 10);
      const msgGM = await getLastChatMsgByType(groupId, 8);
      expect(msgGA?.txt).toBe(String(IDS[2]));
      expect(msgGM?.txt, 'msgGM (тип 8) должен быть создан для нового участника').toBe(
        String(IDS[2])
      );
    });
  });  

  test('chatGroupAdminsDel: отзыв приглашения стать администратором (status 5/6)', async () => {
    await test.step('User1 снимает полномочия с User2', async () => {
      await removeAdminFromGroup(page1, groupName, USERS[2].fio);
    });

    await test.step('User1 приглашает User2 в админы и не дожидается ответа', async () => {
      await addAdminToGroup(page1, groupName, USERS[2].fio);
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[2]!))?.status), {
          timeout: 15_000,
        })
        .toBe(6);
    });

    await test.step('User1 отзывает приглашение из списка администраторов', async () => {
      await removeAdminFromGroup(page1, groupName, USERS[2].fio);
    });

    await test.step('User2 получает chatBroadcastGroupMemberDel с typeDel=3', async () => {
      await expectAlertPlus(
        page2,
        new RegExp(
          `Администрация группы "${groupName}" отозвала приглашение стать администратором`
        )
      );
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[2]!))?.status), {
          message: 'Статус участника должен вернуться к 1',
          timeout: 15_000,
        })
        .toBe(1);
    });

    await test.step('User2 закрывает окно с отозванным приглашением стать администратором', async () => {
      // фронт не закрывает окно приглашения при отзыве, иначе следующий тест увидит два окна
      const invModals = page2
        .locator('.modal.show')
        .filter({ hasText: /Подтверждение стать администратором/i });
      for (let i = 0; i < 5 && (await invModals.count()) > 0; i++) {
        const countBefore = await invModals.count();
        await invModals.last().locator('button.close').first().click({ timeout: 5_000 });
        await expect(invModals).toHaveCount(countBefore - 1, { timeout: 5_000 });
      }
      await expect(invModals, 'Окно приглашения стать администратором должно быть закрыто').toHaveCount(0);
    });
  });

  // ── chatGroupAdminsAdd / chatGroupAdminAgreement / chatGroupAdminsDel ─
  test('chatGroupAdminsAdd: приглашение -> отказ (agree=2)', async () => {
    let blankPage: Page | null = null;

    try {
      await test.step('Скрываем окно User2', async () => {
        await page2.bringToFront();
        blankPage = await blurPage(page2, context2);
        await clearImitatedPushes(page2);
      });

      await test.step('User1 приглашает User2 в администраторы', async () => {
        await addAdminToGroup(page1, groupName, USERS[2].fio);
      });

      await test.step('Проверка имитации пуш: "Подтверждение стать администратором"', async () => {
        await expectImitatedPush(page2,/^Подтверждение стать администратором$/,
          new RegExp(`^Группы "${groupName}" от пользователя "${USERS[1].fio}"$`));
      });

      await test.step('Проверка БД: chat_groups_admin.status=2, chat_groups_members.status=6', async () => {
        await expect
          .poll(async () => Number((await getGroupAdmin(groupId, IDS[2]!))?.status), {
            message: 'Приглашение в админы должно получить status=2',
            timeout: 15_000,
          })
          .toBe(2);
        await expect
          .poll(async () => Number((await getGroupMember(groupId, IDS[2]!))?.status), {
            message: 'Участнику, которому предложили стать админом, ставится status=6',
            timeout: 15_000,
          })
          .toBe(6);
      });

      await test.step('User2 отклоняет приглашение (agree=2)', async () => {
        await focusPage(page2, blankPage);
        blankPage = null;
        await handleAdminInvitation(page2, 'reject');
      });

      await test.step('Проверка БД: приглашение удалено, участник снова status=1', async () => {
        await expect
          .poll(async () => (await getGroupAdmin(groupId, IDS[2]!)) === null, {
            message: 'Запись chat_groups_admin должна быть удалена после отказа',
            timeout: 10_000,
          })
          .toBe(true);
        await expect
          .poll(async () => Number((await getGroupMember(groupId, IDS[2]!))?.status), {
            message: 'Статус участника должен вернуться к 1',
            timeout: 10_000,
          })
          .toBe(1);
      });
    } finally {
      if (blankPage) await focusPage(page2, blankPage);
    }
  });
  
  // ── chatGroupMembersDel ──────────────────────────────────────────────
  test('chatGroupMembersDel: админ исключает участника (тип 9)', async () => {
    await test.step('User2 находится в приложении (онлайн)', async () => {
      await page2.bringToFront();
      await goToContacts(page2);
      await clearImitatedPushes(page2);
    });

    await test.step('User1 исключает User2 из группы', async () => {
      await removeMemberFromGroup(page1, groupName, USERS[2].fio);
    });

    await test.step('Проверка БД: участник удалён, сообщение типа 9 создано', async () => {
      await expect
        .poll(async () => (await getGroupMember(groupId, IDS[2]!)) === null, {
          message: 'User2 должен быть удалён из chat_groups_members',
          timeout: 15_000,
        })
        .toBe(true);
      const msg = await getLastChatMsgByType(groupId, 9);
      expect(msg, 'Сообщение типа 9 должно быть создано').not.toBeNull();
      expect(msg!.txt).toBe(String(IDS[2]));
    });

    await test.step('В чате User1 появилось сообщение об исключении', async () => {
      await openChatWithGroup(page1, groupName);
      const service = await expectServiceMessage(page1, /удален из группы/);
      await expect(service).toContainText(USERS[2].fio);
    });

    await test.step('User2 получает chatBroadcastGroupMemberDel и теряет группу', async () => {
      await expectAlertPlus(
        page2,
        new RegExp(`Администрация группы "${groupName}" удалила вас из своих членов`)
      );
      await expect(
        page2.locator('table#aside-contacts').getByText(groupName).first()
      ).not.toBeVisible({ timeout: 15_000 });
    });
  });

  test('chatGroupMembersDel: исключение участника, вкладка которого закрыта (web-push)', async () => {
    await test.step('User2 снова участник группы', async () => {
      await addUserToGroup(page1, groupName, USERS[2].fio);
      await page2.goto('/');
      await expect(page2.locator('.pro-sidebar').first()).toBeVisible({ timeout: 15_000 });
      await handleGroupInvitation(page2, 'accept');
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[2]!))?.status), {
          timeout: 15_000,
        })
        .toBe(1);
    });

    await test.step('Закрываем вкладку User2', async () => {
      await page2.goto('about:blank');
      await page2.waitForTimeout(2000);
      clearReceivedPushes();
    });

    await test.step('User1 исключает офлайн-участника', async () => {
      await removeMemberFromGroup(page1, groupName, USERS[2].fio);
    });

    await test.step('Бэкенд Л1 отправил web-push на mock-сервер', async () => {
      await expect
        .poll(() => getReceivedPushes().filter((p) => p.endpoint.includes(`/push/2`)).length, {
          message: 'Бэкенд Л1 должен отправить push для user2',
          timeout: 20_000,
        })
        .toBeGreaterThan(0);
    });
  });

  test('chatGroupMembersDel: участник покидает группу сам (тип 9 "покинул")', async () => {
    await test.step('User3 снова участник группы', async () => {
      await addUserToGroupFromOtherTab(page1, groupName, USERS[3]);
      await handleGroupInvitation(page3, 'accept');
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[3]!))?.status), {
          message: 'User3 должен стать участником группы (status=1)',
          timeout: 15_000,
        })
        .toBe(1);
    });
    await test.step('User3 выходит из группы', async () => {
      await leaveGroup(page3, groupName);
      await expect
        .poll(async () => (await getGroupMember(groupId, IDS[3]!)) === null, {
          message: 'User3 должен быть удалён из chat_groups_members',
          timeout: 15_000,
        })
        .toBe(true);
    });

    await test.step('В чате User1 сообщение "покинул группу"', async () => {
      await openChatWithGroup(page1, groupName);
      const service = await expectServiceMessage(page1, /покинул группу/);
      await expect(service).toContainText(USERS[3].fio);
      const msg = await getLastChatMsgByType(groupId, 9);
      expect(msg!.txt).toBe(String(IDS[3]));
      expect(Number(msg!.autor_id)).toBe(IDS[3]);
    });

    await test.step('Полномочия администратора у User3 сняты (type_del=2)', async () => {
      await expect
        .poll(async () => (await getGroupAdmin(groupId, IDS[3]!)) === null, {
          timeout: 10_000,
        })
        .toBe(true);
    });
  });

  const channelName = `Тест ЧК ${TIMESTAMP}`;
  let channelId: number;

  // ── chatContactDel ───────────────────────────────────────────────────
  test('chatContactDel: создатель удаляет канал (type=3)', async () => {
    //блок для пропуска остальных тестов
    await test.step('Повторный вход User1 и User2 User3', async () => {
      // User1
      await openAppLoggedIn(page1, USERS[1]);
      // User2
      await openAppLoggedIn(page2, USERS[2]);
      // User3
      await openAppLoggedIn(page3, USERS[3]);
    });

    await test.step('User1 создаёт канал', async () => {
      await createGroup(page1, channelName, '', 'channel');
      const g = await getChatGroupByName(channelName);
      expect(g, 'Канал должен быть создан').not.toBeNull();
      channelId = Number(g!.id);
      expect(Number(g!.type)).toBe(3);
    });

    await test.step('User1 добавляет User2 в канал, User2 соглашается', async () => {
      await addUserToGroup(page1, channelName, USERS[2].fio);
      await page2.goto('/');
      await expect(page2.locator('.pro-sidebar').first()).toBeVisible({ timeout: 15_000 });
      await handleGroupInvitation(page2, 'accept');
      await expect
        .poll(async () => Number((await getGroupMember(channelId, IDS[2]!))?.status), {
          timeout: 15_000,
        })
        .toBe(1);
    });

    await test.step('User1 удаляет канал', async () => {
      await clearImitatedPushes(page2);
      await deleteOwnGroup(page1, channelName, 'channel');
      page1 = await revivePage(page1, context1, USERS[1]);
    });

    await test.step('User2 получает chatBroadcastContactDel "удалил канал"', async () => {
      await expectAlertPlus(
        page2,
        new RegExp(
          `Пользователь "${USERS[1].fio}" \\(логин: "${USERS[1].login}"\\) удалил канал "${channelName}"`
        )
      );
    });

    await test.step('Проверка pwaMsg (канал) и удаления в БД', async () => {
      await expectImitatedPush(
        page2,
        /^Событие в контактах$/,
        new RegExp(`удалил канал "${channelName}"`)
      );
      await expect
        .poll(async () => (await getChatGroupByName(channelName)) === null, {
          message: 'Запись chat_groups должна быть удалена',
          timeout: 10_000,
        })
        .toBe(true);
    });
  });

  test('chatGroupMemberAdminAgreement: блокировка заявителя (agree=5)', async () => {
    let groupLink = '';

    await test.step('User3 повторно подаёт заявку по ссылке', async () => {
      groupLink = await getGroupInviteLink(page1, groupName);
      await joinGroupByInviteLink(page3, groupLink, groupName);
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[3]!))?.status), {
          message: 'Заявка User3 должна получить status=3',
          timeout: 15_000,
        })
        .toBe(3);
    });

    await test.step('Админ блокирует заявителя (agree=5)', async () => {
      await openChatWithGroup(page1, groupName);
      await rejectJoinRequestInGroupChat(page1, USERS[3].fio, 'block');
    });

    await test.step('User3 получает callback с текстом о блокировке', async () => {
      await expectAlertPlus(
        page3,
        new RegExp(
          `Администрация группы "${groupName}" отказала вам в членстве и заблокировала Вас от дальнейших попыток вступления`
        )
      );
    });

    await test.step('Проверка БД: chat_groups_members.status=8, chat_msgs.stage=5', async () => {
      await expect
        .poll(async () => Number((await getGroupMember(groupId, IDS[3]!))?.status), {
          message: 'Заявитель должен получить статус 8 (заблокирован)',
          timeout: 10_000,
        })
        .toBe(8);
      const msg = await getLastChatMsgByType(groupId, 12);
      expect(Number(msg!.stage)).toBe(5);
    });

    await test.step('Чистка: убираем блокировку заявителя', async () => {
      await query.find0({
        sql: `DELETE FROM chat_groups_members WHERE chat_groups_id = $1 AND user_id = $2`,
        params: [groupId, IDS[3]],
      });
      await clearBlocks(IDS[3]!, IDS[1], groupId);
    });
  });

  // ── chatContactDel ───────────────────────────────────────────────────  
  test('chatContactDel: создатель удаляет группу (type=2)', async () => {
    // Пересоздаём группу для удаления
    const groupName2 = `Тест ПВ2 ${TIMESTAMP}`;
    let groupId2: number;

    await test.step('User1 создаёт новую группу', async () => {
      await createGroup(page1, groupName2, '','group');
      const g = await getChatGroupByName(groupName2);
      expect(g, 'Группа должна быть создана').not.toBeNull();
      groupId2 = Number(g!.id);
    });

    await test.step('User1 добавляет User2 в группу, User2 соглашается', async () => {
      await addUserToGroup(page1, groupName2, USERS[2].fio);
      await page2.goto('/');
      await expect(page2.locator('.pro-sidebar').first()).toBeVisible({ timeout: 15_000 });
      await handleGroupInvitation(page2, 'accept');
      await expect
        .poll(async () => Number((await getGroupMember(groupId2, IDS[2]!))?.status), {
          timeout: 15_000,
        })
        .toBe(1);
    });

    await test.step('User1 удаляет группу', async () => {
      await clearImitatedPushes(page2);
      await deleteOwnGroup(page1, groupName2, 'group');
    });

    await test.step('User2 получает chatBroadcastContactDel "удалил группу"', async () => {
      await expectAlertPlus(
        page2,
        new RegExp(
          `Пользователь "${USERS[1].fio}" \\(логин: "${USERS[1].login}"\\) удалил группу "${groupName2}"`
        )
      );
      await expectImitatedPush(page2,/^Событие в контактах$/,/удалил группу/);
    });
  });

  test('chatContactDel: отмена своей заявки на добавление в контакты (type=1, status=2)', async () => {
    await test.step('User1 добавляет User3 и отменяет заявку', async () => {
      await openAddContactModal(page1);
      await searchContactByLoginThrottled(page1, USERS[3].login);
      await addFoundContact(page1);
      await expect(
        page1.locator('table#aside-contacts').getByText(USERS[3].fio).first()
      ).toBeVisible({ timeout: 15_000 });

      await clearImitatedPushes(page3);
      await cancelContactRequest(page1, USERS[3].fio);
    });

    await test.step('User3 получает "отменил заявку на добавление в контакты"', async () => {
      await expectAlertPlus(
        page3,
        new RegExp(
          `Пользователь "${USERS[1].fio}" \\(логин: "${USERS[1].login}"\\) отменил заявку на добавление в контакты`
        )
      );
      await goToContacts(page3);
      await expect(
        page3.locator('table#aside-contacts').getByText(USERS[1].fio).first()
      ).not.toBeVisible({ timeout: 10_000 });
    });
  });

  test('chatContactDel: удаление контакта (type=1, status=1)', async () => {    
    await test.step('User1 удаляет User2 из контактов', async () => {
      await clearImitatedPushes(page2);
      await deleteContact(page1, USERS[2].fio);
    });

    await test.step('User2 получает "удалил Вас из своих контактов"', async () => {
      await expectAlertPlus(
        page2,
        new RegExp(
          `Пользователь "${USERS[1].fio}" \\(логин: "${USERS[1].login}"\\) удалил Вас из своих контактов`
        )
      );
      await expectImitatedPush(page2,/^Событие в контактах$/,/удалил Вас из своих контактов/);
      await expect(
        page2.locator('table#aside-contacts').getByText(USERS[1].fio).first()
      ).not.toBeVisible({ timeout: 15_000 });
    });
  });

  // ── Публичный канал: вступление без подтверждения администратора ─────
  const pubChannelName = `Тест ПубличныйК ${TIMESTAMP}`;
  const pubChannelSysname = `pubch${TIMESTAMP}`;
  let pubChannelId: number;

  test('Публичный канал: вступление через поиск (User2) и по ссылке (User3) без подтверждения админа', async () => {
    const postText = `Пост в публичном канале ${Date.now()}`;
    let channelLink = '';

    await test.step('Повторный вход User1, User2, User3', async () => {
      await openAppLoggedIn(page1, USERS[1]);
      await openAppLoggedIn(page2, USERS[2]);
      await openAppLoggedIn(page3, USERS[3]);
    });

    await test.step('User1 создаёт публичный канал', async () => {
      await createGroup(page1, pubChannelName, pubChannelSysname, 'channel', false);
      const g = await getChatGroupByName(pubChannelName);
      expect(g, 'Публичный канал должен быть создан').not.toBeNull();
      pubChannelId = Number(g!.id);
      expect(Number(g!.type)).toBe(3);
      expect(g!.is_public, 'Канал должен быть публичным').toBe(true);
    });

    await test.step('User2 находит канал через поиск и сразу вступает', async () => {
      await joinGroupBySearch(page2, pubChannelName, pubChannelSysname, 'channel');
      await expect
        .poll(async () => Number((await getGroupMember(pubChannelId, IDS[2]!))?.status), {
          message: 'User2 должен сразу стать участником публичного канала (status=1)',
          timeout: 15_000,
        })
        .toBe(1);
      await expect(
        page2.locator('table#aside-contacts tbody tr').filter({ hasText: pubChannelName }).first()
      ).not.toContainText(/на подтверждении/i);
    });

    await test.step('User1 получает ссылку на канал', async () => {
      channelLink = await getGroupInviteLink(page1, pubChannelName);
      expect(channelLink).toContain('/#/c/');
    });

    await test.step('User3 переходит по ссылке и сразу вступает в канал', async () => {
      await joinPublicChannelByInviteLink(page3, channelLink, pubChannelName);
      await expect
        .poll(async () => Number((await getGroupMember(pubChannelId, IDS[3]!))?.status), {
          message: 'User3 должен сразу стать участником публичного канала (status=1)',
          timeout: 15_000,
        })
        .toBe(1);
    });

    await test.step('Заявок на вступление нет: подтверждение админа не требуется', async () => {
      const joinRequest = await getLastChatMsgByType(pubChannelId, 12);
      expect(joinRequest, 'В публичном канале не должно быть заявок на вступление (тип 12)').toBeNull();
      await openChatWithGroup(page1, pubChannelName);
      await expect(
        page1.locator('.chat-message').filter({ hasText: 'Заявка на вступление от пользователя' }).first()
      ).not.toBeVisible({ timeout: 3_000 });
    });

    await test.step('Обмен сообщениями: User1 публикует, User2 и User3 получают', async () => {
      await openChannelAsReader(page2, pubChannelName);
      await openChannelAsReader(page3, pubChannelName);
      // в канале пишут только администраторы
      await expect(page2.locator('#chat-input')).toHaveCount(0);
      await expect(page3.locator('#chat-input')).toHaveCount(0);
      await sendMessage(page1, postText);
      await waitForIncomingMessage(page2, postText);
      await waitForIncomingMessage(page3, postText);
    });
  });

  // ── Публичная группа: вступление с подтверждением администратора ─────
  const pubGroupName = `Тест ПГ ${TIMESTAMP}`;
  const pubGroupSysname = `pubgr${TIMESTAMP}`;
  let pubGroupId: number;

  test('Публичная группа: вступление через поиск (User2) и по ссылке (User3) с подтверждением админа', async () => {
    const msg1 = `Привет от User1 ${Date.now()}`;
    const msg2 = `Ответ от User2 ${Date.now()}`;
    const msg3 = `Ответ от User3 ${Date.now()}`;
    let groupLink = '';

    await test.step('User1 создаёт публичную группу', async () => {
      await createGroup(page1, pubGroupName, pubGroupSysname, 'group', false);
      const g = await getChatGroupByName(pubGroupName);
      expect(g, 'Публичная группа должна быть создана').not.toBeNull();
      pubGroupId = Number(g!.id);
      expect(Number(g!.type)).toBe(2);
      expect(g!.is_public, 'Группа должна быть публичной').toBe(true);
    });

    await test.step('User2 находит группу через поиск и подаёт заявку', async () => {
      await joinGroupBySearch(page2, pubGroupName, pubGroupSysname, 'group');
      await expect
        .poll(async () => Number((await getGroupMember(pubGroupId, IDS[2]!))?.status), {
          message: 'Заявка User2 должна ожидать подтверждения (status=3)',
          timeout: 15_000,
        })
        .toBe(3);
      await expect(
        page2.locator('table#aside-contacts tbody tr').filter({ hasText: pubGroupName }).first()
      ).toContainText(/на подтверждении/i);
    });

    await test.step('Админ одобряет заявку User2', async () => {
      await openChatWithGroup(page1, pubGroupName);
      await approveJoinRequestInGroupChat(page1, USERS[2].fio);
      await expectGroupActiveInContacts(page2, pubGroupName);
      await expect
        .poll(async () => Number((await getGroupMember(pubGroupId, IDS[2]!))?.status), {
          message: 'После одобрения User2 должен стать участником (status=1)',
          timeout: 15_000,
        })
        .toBe(1);
    });

    await test.step('User1 получает ссылку на группу', async () => {
      groupLink = await getGroupInviteLink(page1, pubGroupName);
      expect(groupLink).toContain('/#/g/');
    });

    await test.step('User3 переходит по ссылке и подаёт заявку', async () => {
      await joinGroupByInviteLink(page3, groupLink, pubGroupName);
      await expect
        .poll(async () => Number((await getGroupMember(pubGroupId, IDS[3]!))?.status), {
          message: 'Заявка User3 должна ожидать подтверждения (status=3)',
          timeout: 15_000,
        })
        .toBe(3);
    });

    await test.step('Админ одобряет заявку User3', async () => {
      await openChatWithGroup(page1, pubGroupName);
      await approveJoinRequestInGroupChat(page1, USERS[3].fio);
      await expectGroupActiveInContacts(page3, pubGroupName);
      await expect
        .poll(async () => Number((await getGroupMember(pubGroupId, IDS[3]!))?.status), {
          message: 'После одобрения User3 должен стать участником (status=1)',
          timeout: 15_000,
        })
        .toBe(1);
    });

    await test.step('Обмен сообщениями между User1, User2 и User3', async () => {
      await openChatWithGroup(page1, pubGroupName);
      await openChatWithGroup(page2, pubGroupName);
      await openChatWithGroup(page3, pubGroupName);

      await sendMessage(page1, msg1);
      await waitForIncomingMessage(page2, msg1);
      await waitForIncomingMessage(page3, msg1);

      await sendMessage(page2, msg2);
      await waitForIncomingMessage(page1, msg2);
      await waitForIncomingMessage(page3, msg2);

      await sendMessage(page3, msg3);
      await waitForIncomingMessage(page1, msg3);
      await waitForIncomingMessage(page2, msg3);
    });
  });

  // ── Лимит групп и каналов на пользователя (chat.setGroup) ────────────
  // заполняет лимит User1 и в конце освобождает его (finally - и при падении), чтобы не мешать тестам после
  test('Лимит групп и каналов: сверх MAX_GROUPS_PER_USER создание запрещено, удаление освобождает место', async () => {
    // значение то же, что у backend_l2 (по умолчанию 10, 0 - без ограничения)
    const maxGroups = Number((configs as any).maxGroupsPerUser ?? 10);
    test.skip(maxGroups === 0, 'MAX_GROUPS_PER_USER=0: лимит отключён');

    const limitTxt = `Достигнут лимит созданных групп и каналов \\(${maxGroups}\\)`;
    const lastGroupName = `Тест Лимит Последняя ${TIMESTAMP}`;
    const overGroupName = `Тест Лимит Лишняя ${TIMESTAMP}`;
    const overChannelName = `Тест Лимит Лишний канал ${TIMESTAMP}`;
    const fillerIds: number[] = [];
    let before = 0;

    // активные группы и каналы, созданные User1 (то же условие, что в chat.setGroup)
    const countOwn = async (): Promise<number> =>
      Number(
        (
          await query.find0({
            sql: `SELECT count(*)::int cnt
                    FROM chat_groups
                   WHERE creator_id = $1
                     AND type IN (2,3)
                     AND status = 1`,
            params: [IDS[1]],
          })
        )[0].cnt
      );

    // удаление групп теста из БД вместе с зависимыми записями
    const dbDeleteGroups = async () => {
      const ids = (
        await query.find0({
          sql: `SELECT id
                  FROM chat_groups
                 WHERE creator_id = $1
                   AND (id = ANY($2::numeric[]) OR name = ANY($3::text[]))`,
          params: [IDS[1], fillerIds, [lastGroupName, overGroupName, overChannelName]],
        })
      ).map((r: any) => r.id);
      if (ids.length === 0) return;
      for (const sql of [
        `DELETE FROM chat_msgs_state WHERE msg_id IN (SELECT id FROM chat_msgs WHERE chat_groups_id = ANY($1::numeric[]))`,
        `DELETE FROM chat_msgs WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups_photo WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups_admin WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups_members WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups_user_settings WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups_block WHERE group_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups WHERE id = ANY($1::numeric[])`,
      ]) {
        await query.find0({ sql, params: [ids] });
      }
    };

    try {
      await test.step('Вход User1', async () => {
        await openAppLoggedIn(page1, USERS[1]);
      });

      await test.step('Заполнение до лимита без одного места (напрямую в БД, группы и каналы вперемешку)', async () => {
        before = await countOwn();
        expect(
          before,
          `У User1 уже ${before} групп/каналов при лимите ${maxGroups} - не остаётся места для проверки`
        ).toBeLessThan(maxGroups);
        // без участников: в списке контактов заполнители не появляются, но в лимите учитываются
        const rows = await query.find0({
          sql: `INSERT INTO chat_groups (name, insdate, type, status, creator_id, sysname, is_public)
                SELECT $2::text || ' ' || g,
                       CURRENT_TIMESTAMP,
                       CASE WHEN g % 2 = 0 THEN 2 ELSE 3 END,
                       1,
                       $1,
                       $3::text || g,
                       false
                  FROM generate_series(1, $4::int) g
                RETURNING id`,
          params: [IDS[1], `Тест Лимит Заполнитель ${TIMESTAMP}`, `lim${TIMESTAMP}_`, maxGroups - 1 - before],
        });
        fillerIds.push(...rows.map((r: any) => Number(r.id)));
        expect(await countOwn()).toBe(maxGroups - 1);
      });

      await test.step('Последнее свободное место: группа создаётся через интерфейс', async () => {
        await createGroup(page1, lastGroupName);
        expect(await getChatGroupByName(lastGroupName), 'Группа в пределах лимита должна быть создана').not.toBeNull();
        expect(await countOwn()).toBe(maxGroups);
      });

      await test.step('Сверх лимита: группа не создаётся, показана причина', async () => {
        await submitNewGroupForm(page1, overGroupName, '', 'group');
        await expectAlertPlus(page1, new RegExp(`Ошибка при создании группы\\. ${limitTxt}`), 15_000);
        await closeModals(page1);
        expect(await getChatGroupByName(overGroupName), 'Группа сверх лимита не должна быть создана').toBeNull();
      });

      await test.step('Сверх лимита: канал тоже не создаётся (лимит общий для групп и каналов)', async () => {
        await submitNewGroupForm(page1, overChannelName, '', 'channel');
        await expectAlertPlus(page1, new RegExp(`Ошибка при создании канала\\. ${limitTxt}`), 15_000);
        await closeModals(page1);
        expect(await getChatGroupByName(overChannelName), 'Канал сверх лимита не должен быть создан').toBeNull();
        expect(await countOwn()).toBe(maxGroups);
      });

      await test.step('Удаление своей группы освобождает место: новая группа создаётся', async () => {
        await deleteOwnGroup(page1, lastGroupName, 'group');
        await expect
          .poll(async () => await getChatGroupByName(lastGroupName), {
            message: 'Удалённая группа должна исчезнуть из chat_groups',
            timeout: 10_000,
          })
          .toBeNull();
        await createGroup(page1, overGroupName);
        expect(await getChatGroupByName(overGroupName), 'После удаления группа должна создаваться').not.toBeNull();
        expect(await countOwn()).toBe(maxGroups);
      });

      await test.step('Чистка: удаление группы через интерфейс и заполнителей из БД', async () => {
        await deleteOwnGroup(page1, overGroupName, 'group');
        await dbDeleteGroups();
        expect(await countOwn(), 'Количество групп/каналов User1 должно вернуться к исходному').toBe(before);
      });
    } finally {
      // страховка при падении: лимит User1 не должен остаться заполненным
      await dbDeleteGroups().catch((err) => console.log('Чистка групп теста лимита:', err));
    }
  });

  // ── Зарезервированные популярные имена (chat_groups_reserved_names, chat.setGroup) ──
  // проверка в l2 идёт раньше лимита групп - тест не зависит от того, сколько групп у User1
  test('Зарезервированные имена: группу/канал с названием или системным именем из списка создать нельзя', async () => {
    const own = `Тест Резерв ${TIMESTAMP}`;
    let reservedSysname = '';
    let reservedUpper = '';

    // удаление групп, если блокировка не сработала и они создались (на другие тесты не влияет)
    const dbDeleteGroups = async () => {
      const ids = (
        await query.find0({
          sql: `SELECT id FROM chat_groups WHERE creator_id = $1 AND name = ANY($2::text[])`,
          params: [IDS[1], [reservedUpper, own].filter((el) => el !== '')],
        })
      ).map((r: any) => r.id);
      if (ids.length === 0) return;
      for (const sql of [
        `DELETE FROM chat_groups_admin WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups_members WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups WHERE id = ANY($1::numeric[])`,
      ]) {
        await query.find0({ sql, params: [ids] });
      }
    };

    try {
      await test.step('Список в БД (миграция 05_chat_groups_reserved_names.sql)', async () => {
        const rows = await query.find0({
          sql: `SELECT name, sysname
                  FROM chat_groups_reserved_names
                 WHERE name IS NOT NULL
                   AND sysname IS NOT NULL
                 ORDER BY pos
                 LIMIT 1`,
          params: [],
        });
        expect(rows.length, 'Список зарезервированных имён пуст').toBe(1);
        reservedSysname = rows[0].sysname;
        reservedUpper = rows[0].name.toUpperCase();
      });

      await test.step('Вход User1', async () => {
        await openAppLoggedIn(page1, USERS[1]);
      });

      await test.step('Группа с названием из списка (другой регистр) не создаётся', async () => {
        await submitNewGroupForm(page1, reservedUpper, '', 'group');
        await expectAlertPlus(
          page1,
          new RegExp(`Ошибка при создании группы\\. Название «${reservedUpper}» зарезервировано`),
          15_000
        );
        await closeModals(page1);
        expect(await getChatGroupByName(reservedUpper), 'Группа с зарезервированным названием не должна быть создана').toBeNull();
      });

      await test.step('Публичный канал с системным именем из списка (другой регистр) не создаётся', async () => {
        const sysUpper = reservedSysname.toUpperCase();
        await submitNewGroupForm(page1, own, sysUpper, 'channel', false);
        await expectAlertPlus(
          page1,
          new RegExp(`Ошибка при создании канала\\. Системное имя «${sysUpper}» зарезервировано`),
          15_000
        );
        await closeModals(page1);
        expect(await getChatGroupByName(own), 'Канал с зарезервированным системным именем не должен быть создан').toBeNull();
      });
    } finally {
      await dbDeleteGroups().catch((err) => console.log('Чистка групп теста зарезервированных имён:', err));
    }
  });

  // ── Защита создателя и админов при удалении (chat.groupMemberDel / chat.groupAdminDel) ──
  // интерфейс такие запросы не отправляет (проверяет сам), поэтому api.webRtc вызывается в обход него;
  // группа создаётся в БД и удаляется в finally - на другие тесты не влияет
  test('Удаление из группы: создателя и админов нельзя исключить (понятная ошибка), свой id строкой не исключает себя', async () => {
    const protName = `Тест Защита ${TIMESTAMP}`;
    let protId = 0;

    // api.webRtc через модуль ws.js страницы (Vite dev отдаёт исходники: тот же модуль и то же соединение).
    // После правки ws.js при запущенном Vite (HMR) приложение импортирует его как /src/ws.js?t=<метка> - это
    // другой экземпляр модуля, чем /src/ws.js (без соединения и методов), поэтому адрес берём из кода system.js,
    // где Vite уже переписал импорт. Выражение строкой - чтобы транспиляция теста не заменила import() на require()
    const webRtc = async (page: Page, type: string, params: any): Promise<any> => {
      let opened = 0;
      const onWs = () => { opened++; };
      page.on('websocket', onWs);
      let res: any;
      try {
        res = await page.evaluate(`(async () => {
          const code = await (await fetch('/src/system.js', { cache: 'no-store' })).text();
          const m = code.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
          const url = (m) ? m[1] : '/src/ws.js';
          const ws = await import(url);
          if (typeof ws.api?.webRtc !== 'function') {
            throw new Error('В модуле ' + url + ' нет api.webRtc (не тот экземпляр ws.js или нет авторизации)');
          }
          return await ws.api.webRtc(${JSON.stringify({ type, params })});
        })()`);
      } finally {
        page.off('websocket', onWs);
      }
      expect(opened, 'Запрос должен идти через уже открытое соединение страницы').toBe(0);
      return res;
    };
    const memberStatus = async (userId: number): Promise<number> =>
      Number((await getGroupMember(protId, userId))?.status ?? 0);
    const adminStatus = async (userId: number): Promise<number> =>
      Number((await getGroupAdmin(protId, userId))?.status ?? 0);

    // удаление группы теста из БД вместе с зависимыми записями
    const dbDeleteGroup = async () => {
      const ids = (
        await query.find0({
          sql: `SELECT id FROM chat_groups WHERE name = $1`,
          params: [protName],
        })
      ).map((r: any) => r.id);
      if (ids.length === 0) return;
      for (const sql of [
        `DELETE FROM chat_msgs_state WHERE msg_id IN (SELECT id FROM chat_msgs WHERE chat_groups_id = ANY($1::numeric[]))`,
        `DELETE FROM chat_msgs WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups_admin WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups_members WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups_user_settings WHERE chat_groups_id = ANY($1::numeric[])`,
        `DELETE FROM chat_groups WHERE id = ANY($1::numeric[])`,
      ]) {
        await query.find0({ sql, params: [ids] });
      }
    };

    try {
      await test.step('Вход User1, User2, User3', async () => {
        await openAppLoggedIn(page1, USERS[1]);
        await openAppLoggedIn(page2, USERS[2]);
        await openAppLoggedIn(page3, USERS[3]);
      });

      await test.step('Группа в БД: User1 - создатель и админ, User2 - админ, User3 - участник', async () => {
        expect(await getChatGroupByName(protName), 'Группа теста не должна существовать заранее').toBeNull();
        const rows = await query.find0({
          sql: `INSERT INTO chat_groups (name, insdate, type, status, creator_id, is_public)
                VALUES ($1, CURRENT_TIMESTAMP, 2, 1, $2, false)
                RETURNING id`,
          params: [protName, IDS[1]],
        });
        protId = Number(rows[0].id);
        await query.find0({
          sql: `INSERT INTO chat_groups_members (chat_groups_id, user_id, insdate, status, creator_id)
                SELECT $1, u, CURRENT_TIMESTAMP, 1, $2 FROM unnest($3::int[]) u`,
          params: [protId, IDS[1], [IDS[1], IDS[2], IDS[3]]],
        });
        await query.find0({
          sql: `INSERT INTO chat_groups_admin (chat_groups_id, user_id, insdate, status, creator_id)
                SELECT $1, u, CURRENT_TIMESTAMP, 1, $2 FROM unnest($3::int[]) u`,
          params: [protId, IDS[1], [IDS[1], IDS[2]]],
        });
      });

      await test.step('Админ не может исключить создателя', async () => {
        const res = await webRtc(page2, 'chatGroupMembersDel', { chatGroupsId: protId, usersIds: [IDS[1]] });
        expect(res?.err, `Ответ: ${JSON.stringify(res)}`).toBe(srvMsg('srv.cantRemoveCreator', { kind: 'group' }));
        expect(await memberStatus(IDS[1]!)).toBe(1);
      });

      await test.step('Создатель в общем списке: запрос отклоняется целиком, User3 остаётся', async () => {
        const res = await webRtc(page2, 'chatGroupMembersDel', { chatGroupsId: protId, usersIds: [IDS[3], IDS[1]] });
        expect(res?.err, `Ответ: ${JSON.stringify(res)}`).toBe(srvMsg('srv.cantRemoveCreator', { kind: 'group' }));
        expect(await memberStatus(IDS[3]!)).toBe(1);
      });

      await test.step('Админ не может снять создателя с администраторов', async () => {
        const res = await webRtc(page2, 'chatGroupAdminsDel', { chatGroupsId: protId, usersIds: [IDS[1]] });
        expect(res?.err, `Ответ: ${JSON.stringify(res)}`).toBe(srvMsg('srv.cantUnadminCreator', { kind: 'group' }));
        expect(await adminStatus(IDS[1]!)).toBe(1);
      });

      await test.step('Админа нельзя исключить из участников, пока он в администраторах', async () => {
        const res = await webRtc(page1, 'chatGroupMembersDel', { chatGroupsId: protId, usersIds: [IDS[2]] });
        expect(res?.err, `Ответ: ${JSON.stringify(res)}`).toBe(
          srvMsg('srv.membersAreAdmins', { kind: 'group', n: 1, names: `"${USERS[2].fio}"` })
        );
        expect(await memberStatus(IDS[2]!)).toBe(1);
      });

      await test.step('Не админ не может исключать других', async () => {
        const res = await webRtc(page3, 'chatGroupMembersDel', { chatGroupsId: protId, usersIds: [IDS[2]] });
        expect(res?.err, `Ответ: ${JSON.stringify(res)}`).toBe(srvMsg('srv.onlyAdminRemoves', { kind: 'group' }));
        expect(await memberStatus(IDS[2]!)).toBe(1);
      });

      await test.step('Свой id строкой вместе с чужим: исключён только User3, User2 остался участником и админом', async () => {
        const res = await webRtc(page2, 'chatGroupMembersDel', {
          chatGroupsId: protId,
          usersIds: [String(IDS[2]), IDS[3]],
        });
        expect(typeof res?.msgId, `Ответ: ${JSON.stringify(res)}`).toBe('number');
        expect(await getGroupMember(protId, IDS[3]!), 'User3 должен быть исключён').toBeNull();
        expect(await memberStatus(IDS[2]!), 'User2 должен остаться участником').toBe(1);
        expect(await adminStatus(IDS[2]!), 'User2 должен остаться администратором').toBe(1);
        const msg = await getLastChatMsgByType(protId, 9);
        expect(msg?.txt, 'Сообщение типа 9 - только об исключении User3').toBe(String(IDS[3]));
      });
    } finally {
      await dbDeleteGroup().catch((err) => console.log('Чистка группы теста защиты создателя:', err));
    }
  });

  // ── Форма администрирования пользователей (/#/admin): поиск ФИО/логин/email, TableOLAP с подгрузкой страниц ──
  // право Admin (rep_rights 1004) User1 получает на время теста; временные пользователи (логины PREFIX...) - напрямую в БД
  test('Администрирование пользователей: поиск по ФИО/логину/email, постраничная подгрузка, закреплённая шапка', async () => {
    const ADMIN_RIGHT_ID = 1004;
    // как pageSize в forms/admin/Users.jsx
    const PAGE_SIZE = 50;
    const TMP_COUNT = 60;
    const PREFIX = `pwadm${TIMESTAMP}_`;
    const FIO_BASE = `Админпоиск${TIMESTAMP}`;
    const tmpLogin = (n: number) => `${PREFIX}${String(n).padStart(3, '0')}`;
    let hadAdmin = false;
    const pageErrors: string[] = [];
    const onPageError = (err: Error) => pageErrors.push(err.message);

    // удаление временных пользователей и выданного права (страховка в finally)
    const dbCleanup = async () => {
      const ids = (
        await query.find0({
          sql: `SELECT user_id FROM rep_users WHERE left(login, length($1)) = $1`,
          params: [PREFIX],
        })
      ).map((r: any) => Number(r.user_id));
      if (ids.length > 0) {
        for (const sql of [
          `DELETE FROM rep_users_rights WHERE user_id = ANY($1::numeric[])`,
          `DELETE FROM rep_users_logs WHERE user_id = ANY($1::numeric[])`,
          `DELETE FROM rep_users_auth WHERE user_id = ANY($1::numeric[])`,
          `DELETE FROM rep_users WHERE user_id = ANY($1::numeric[])`,
        ]) {
          await query.find0({ sql, params: [ids] });
        }
      }
      if (!hadAdmin) {
        await query.find0({
          sql: `DELETE FROM rep_users_rights WHERE user_id = $1 AND right_id = $2`,
          params: [IDS[1], ADMIN_RIGHT_ID],
        });
      }
    };

    const main = page1.locator('main');
    const table = page1.locator('table#tabUsers');
    const rows = table.locator('tr.tr_tab');
    const scrollDiv = page1.locator('div.divTableOLAPScroll').filter({ has: table });
    const pager = page1.locator('div.divTableOLAPPager');
    const findBtn = main.getByRole('button', { name: 'Найти', exact: true });
    const inputFio = page1.locator('#searchUserFio');
    const inputLogin = page1.locator('#searchUserLogin');
    const inputEmail = page1.locator('#searchUserEmail');
    const loadMoreBtn = pager.getByRole('button', { name: 'Загрузить ещё', exact: true });
    const logins = async (): Promise<string[]> =>
      (await rows.locator('td.td_str_val#LOGIN').allTextContents()).map((s) => s.trim());
    const rowByLogin = (login: string) =>
      rows.filter({ has: page1.locator('td.td_str_val#LOGIN', { hasText: new RegExp(`^\\s*${login}\\s*$`) }) });
    // прокрутка области таблицы до низа: подгрузка следующей страницы
    const scrollTableToBottom = async () => {
      await scrollDiv.evaluate((el: HTMLElement) => {
        el.scrollTop = el.scrollHeight;
      });
    };
    const search = async (vals: { fio?: string; login?: string; email?: string }, byEnter = false) => {
      await inputFio.fill(vals.fio ?? '');
      await inputLogin.fill(vals.login ?? '');
      await inputEmail.fill(vals.email ?? '');
      if (byEnter) {
        await inputFio.press('Enter');
      } else {
        await findBtn.click();
      }
    };
    const expectPager = async (loaded: number, total: number) => {
      await expect(pager).toContainText(`Показано строк: ${loaded} из ${total}`, { timeout: 15_000 });
      await expect(rows).toHaveCount(loaded);
    };

    try {
      await test.step('БД: временные пользователи и право Admin для User1', async () => {
        hadAdmin =
          (
            await query.find0({
              sql: `SELECT 1 FROM rep_users_rights WHERE user_id = $1 AND right_id = $2`,
              params: [IDS[1], ADMIN_RIGHT_ID],
            })
          ).length > 0;
        await dbCleanup();
        const created = await query.find0({
          sql: `INSERT INTO rep_users (fio, login, password, email, status, hash)
                SELECT CASE WHEN g = $3::int THEN $1::text || ' Ёжиков' ELSE $1::text || ' Номер' || lpad(g::text, 3, '0') END,
                       $2::text || lpad(g::text, 3, '0'),
                       'x',
                       $2::text || lpad(g::text, 3, '0') || '@test.local',
                       4,
                       md5(random()::text || clock_timestamp()::text || g::text)
                  FROM generate_series(1, $3::int) g
                RETURNING user_id`,
          params: [FIO_BASE, PREFIX, TMP_COUNT],
        });
        expect(created.length).toBe(TMP_COUNT);
        if (!hadAdmin) {
          await query.find0({
            sql: `INSERT INTO rep_users_rights (user_id, right_id) VALUES ($1, $2)`,
            params: [IDS[1], ADMIN_RIGHT_ID],
          });
        }
      });

      await test.step('Вход User1 заново (права читаются при входе) и переход в "Администрирование"', async () => {
        await openAppFreshLogin(page1, USERS[1]);
        page1.on('pageerror', onPageError);
        await navigateToMenuItem(page1, 'Администрирование', { exact: true });
        await expect(page1).toHaveURL(/#\/admin/);
        await expect(table).toBeVisible({ timeout: 20_000 });
      });

      await test.step('Форма: три поля поиска и "Найти" вместо списка всех пользователей', async () => {
        await expect(inputFio).toBeVisible();
        await expect(inputLogin).toBeVisible();
        await expect(inputEmail).toBeVisible();
        for (const label of ['ФИО', 'Логин', 'Email']) {
          await expect(main.locator('label.labelBeforeBootstrapInput', { hasText: new RegExp(`^${label}$`) })).toHaveCount(1);
        }
        await expect(findBtn).toBeVisible();
        await expect(main.locator('label.labelForBootstrapMultiselect', { hasText: /^Пользователи$/ })).toHaveCount(0);
        await expect(main.locator('label.labelForBootstrapMultiselect', { hasText: /^Права$/ })).toHaveCount(1);
      });

      let total = 0;
      await test.step('По умолчанию - первая страница (не более 50 строк) из всех пользователей', async () => {
        // то же условие, что в forms.admin.users.getTableOLAP (удалённые - status 6 - не показываются)
        total = Number(
          (await query.find0({ sql: `SELECT count(*)::int cnt FROM rep_users WHERE status <> 6`, params: [] }))[0].cnt
        );
        expect(total, 'Временных пользователей хватает больше чем на страницу').toBeGreaterThan(PAGE_SIZE);
        await expectPager(PAGE_SIZE, total);
        await expect(loadMoreBtn).toBeVisible();
      });

      await test.step('Высота области таблицы не больше 90% экрана, шапка закреплена при прокрутке', async () => {
        const box = await scrollDiv.evaluate((el: HTMLElement) => ({
          height: el.getBoundingClientRect().height,
          vh: window.innerHeight,
          overflowY: getComputedStyle(el).overflowY,
          scrollable: el.scrollHeight > el.clientHeight,
        }));
        expect(box.height, `Высота ${box.height} при окне ${box.vh}`).toBeLessThanOrEqual(box.vh * 0.9 + 1);
        expect(box.overflowY).toBe('auto');
        expect(box.scrollable, 'Строк первой страницы больше, чем помещается в область').toBe(true);
        const head = table.locator('tr.tr_name_col td.td_str_name#LOGIN');
        await expect(head).toHaveCSS('position', 'sticky');
        // смещения шапки и первой строки данных относительно верха области прокрутки
        const pos = async () =>
          scrollDiv.evaluate((el: HTMLElement) => {
            const top = el.getBoundingClientRect().top;
            const th = el.querySelector('table#tabUsers tr.tr_name_col td#LOGIN') as HTMLElement;
            const tr = el.querySelector('table#tabUsers tr.tr_tab') as HTMLElement;
            return {
              head: th.getBoundingClientRect().top - top,
              row: tr.getBoundingClientRect().top - top,
              scrollTop: el.scrollTop,
            };
          });
        const p0 = await pos();
        await scrollDiv.evaluate((el: HTMLElement) => {
          el.scrollTop = 200;
        });
        await expect.poll(async () => (await pos()).scrollTop).toBe(200);
        const p1 = await pos();
        expect(p0.row - p1.row, 'Строки данных прокрутились').toBeGreaterThan(150);
        expect(Math.abs(p1.head - p0.head), 'Шапка осталась на месте').toBeLessThanOrEqual(2);
        // вдали от низа следующая страница не подгружается
        await page1.waitForTimeout(500);
        await expect(rows).toHaveCount(PAGE_SIZE);
      });

      await test.step('Кнопка "Загрузить ещё" дописывает следующую страницу', async () => {
        await loadMoreBtn.click();
        await expectPager(Math.min(PAGE_SIZE * 2, total), total);
        expect(new Set(await logins()).size, 'Строки без повторов').toBe(Math.min(PAGE_SIZE * 2, total));
        await expect(table.locator('tr.tr_name_col'), 'Шапка не дублируется').toHaveCount(1);
      });

      let adminColIdx = -1;
      await test.step('Поиск по части логина (без учёта регистра): первая страница найденных, прокрутка в начало', async () => {
        await search({ login: PREFIX.toUpperCase() });
        await expectPager(PAGE_SIZE, TMP_COUNT);
        const found = await logins();
        expect(found.every((l) => l.startsWith(PREFIX)), `Найдены только временные пользователи: ${found.join(',')}`).toBe(true);
        expect(found[0]).toBe(tmpLogin(1));
        expect(await scrollDiv.evaluate((el: HTMLElement) => el.scrollTop)).toBe(0);
        // столбец права "Администрирование пользователей"
        adminColIdx = await table
          .locator('tr.tr_pok[id="RIGHTS_NAME"] td.td_pok')
          .evaluateAll((tds) => tds.findIndex((td) => (td.textContent || '').trim() === 'Администрирование пользователей'));
        expect(adminColIdx, 'Столбец права Admin в шапке').toBeGreaterThanOrEqual(0);
      });

      await test.step('Изменение права в строке и подгрузка при прокрутке: изменение не сбрасывается', async () => {
        const tmp1Id = Number((await getUserByLogin(tmpLogin(1))).user_id);
        const cb = rowByLogin(tmpLogin(1)).locator('td.td_val_val').nth(adminColIdx).locator('input.usr_right_value');
        await expect(cb).not.toBeChecked();
        await cb.click();
        await expect
          .poll(
            async () =>
              (
                await query.find0({
                  sql: `SELECT 1 FROM rep_users_rights WHERE user_id = $1 AND right_id = $2`,
                  params: [tmp1Id, ADMIN_RIGHT_ID],
                })
              ).length,
            { message: 'Право сохранено в rep_users_rights', timeout: 10_000 }
          )
          .toBe(1);
        await scrollTableToBottom();
        await expectPager(TMP_COUNT, TMP_COUNT);
        expect(new Set(await logins()).size, 'Все временные пользователи без повторов').toBe(TMP_COUNT);
        await expect(cb, 'Отметка права после подгрузки страницы').toBeChecked();
        await expect(loadMoreBtn, 'Все строки загружены').toHaveCount(0);
      });

      await test.step('Сортировка по логину по убыванию - на сервере, заново с первой страницы', async () => {
        await table.locator('tr.tr_name_col td.td_str_name#LOGIN a.tab_sort_unup').click();
        await expectPager(PAGE_SIZE, TMP_COUNT);
        expect((await logins())[0]).toBe(tmpLogin(TMP_COUNT));
        await expect(table.locator('tr.tr_name_col td.td_str_name#LOGIN a.tab_sort_unup')).toHaveClass(/olapSortActive/);
        await scrollTableToBottom();
        await expectPager(TMP_COUNT, TMP_COUNT);
        const all = await logins();
        expect(all[all.length - 1]).toBe(tmpLogin(1));
        expect(all, 'Порядок по убыванию логина').toEqual([...all].sort().reverse());
      });

      await test.step('Поиск по ФИО (Enter, ё = е, без учёта регистра), сочетание полей, % - обычный символ', async () => {
        await search({ fio: `${FIO_BASE.toLowerCase()} ежик` }, true);
        await expectPager(1, 1);
        await expect(rows.first().locator('td.td_str_val#FIO')).toContainText(`${FIO_BASE} Ёжиков`);

        await search({ fio: `${FIO_BASE} номер00`, email: '@TEST.local' });
        await expectPager(9, 9);
        expect((await logins()).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(tmpLogin));

        await search({ fio: FIO_BASE, login: '%' });
        await expect(pager).toContainText('Показано строк: 0 из 0');
        await expect(table).toContainText('Набор данных пуст');
      });

      await test.step('Удаление пользователя: таблица перезагружается с сохранением загруженных строк и прокрутки', async () => {
        // сортировка по убыванию сохраняется: 005 - внизу, клик по строке не прокручивает область
        const delLogin = tmpLogin(5);
        await search({ login: PREFIX });
        await expectPager(PAGE_SIZE, TMP_COUNT);
        await scrollTableToBottom();
        await expectPager(TMP_COUNT, TMP_COUNT);
        await rowByLogin(delLogin).locator('td.td_str_val#EMAIL').click();
        await expect(rowByLogin(delLogin)).toHaveClass(/checked/);
        const scrollBefore = await scrollDiv.evaluate((el: HTMLElement) => el.scrollTop);
        expect(scrollBefore).toBeGreaterThan(0);
        await table.locator('li.tableDBdeleteRow').click();
        const confirm = page1.locator('.modal.show').filter({ hasText: 'Вы действительно хотите удалить пользователя' });
        await expect(confirm).toBeVisible();
        await confirm.getByRole('button', { name: 'OK', exact: true }).click();
        await expect
          .poll(async () => Number((await getUserByLogin(delLogin))?.status), {
            message: 'Пользователь помечен удалённым (status 6)',
            timeout: 10_000,
          })
          .toBe(6);
        await expectPager(TMP_COUNT - 1, TMP_COUNT - 1);
        await expect(rowByLogin(delLogin)).toHaveCount(0);
        expect(await scrollDiv.evaluate((el: HTMLElement) => el.scrollTop), 'Прокрутка сохранена').toBeGreaterThan(0);
      });

      await test.step('Без ошибок JavaScript на странице', async () => {
        expect(pageErrors, pageErrors.join('\n')).toEqual([]);
      });
    } finally {
      page1.off('pageerror', onPageError);
      await dbCleanup().catch((err) => console.log('Чистка теста администрирования:', err));
      // права в сессии User1 остались бы до следующего входа - выходим
      await logOut(page1).catch((err) => console.log('Выход после теста администрирования:', err));
    }
  });

  // ── Выгрузка переписки в CSV (форма администрирования): l2 forms.admin.users.exportMsgs -> поток воркера l2 ->
  // процесс export l1 -> скачивание браузером по разовой ссылке /export/get. Данные теста - напрямую в БД.
  // Там же - отключение/включение аудио/видео чата: l1 webRtc callBanSet/callBansClear -> l2 (chat_call_bans) -> идущие звонки
  test('Администрирование: выгрузка переписки в CSV, отключение/включение аудио/видео чата, права', async () => {
    const ADMIN_RIGHT_ID = 1004;
    // больше одной порции воркера выгрузки (2000 строк)
    const BULK = 2500;
    const PREFIX = `pwexp${TIMESTAMP}_`;
    const loginA = `${PREFIX}a`;
    const loginB = `${PREFIX}b`;
    const fioA = 'Выгрузкин Первый';
    const fioB = 'Выгрузкин Второй';
    const contactName = `${PREFIX}c1`;
    const groupName = `Выгрузка группа ${TIMESTAMP}`;
    const txt1 = 'Привет; "друг"\nкак дела 😀';
    let hadAdmin = false;
    let idA = 0;
    let groupId = 0;
    const msg: { [k: string]: number } = {};
    const pageErrors: string[] = [];
    const onPageError = (err: Error) => pageErrors.push(err.message);
    // запреты аудио/видео чата, которые были до теста (общее состояние стенда): восстанавливаются в finally
    let savedCallBans: any[] | null = null;

    // запреты аудио/видео чата в БД: "тип:id" (id NULL - "все"), по порядку
    const callBansDb = async (): Promise<string[]> =>
      (
        await query.find0({
          sql: `SELECT target_type, target_id FROM chat_call_bans ORDER BY target_type, target_id NULLS FIRST`,
          params: [],
        })
      ).map((r: any) => `${Number(r.target_type)}:${(r.target_id === null) ? 'all' : Number(r.target_id)}`);
    const callBanLogs = async (action: string): Promise<number> =>
      Number(
        (
          await query.find0({
            sql: `SELECT count(*)::int cnt FROM chat_logs WHERE user_id = $1 AND action = $2`,
            params: [IDS[1], action],
          })
        )[0].cnt
      );
    const restoreCallBans = async () => {
      if (savedCallBans === null) {
        return;
      }
      await query.find0({ sql: `DELETE FROM chat_call_bans`, params: [] });
      for (const r of savedCallBans) {
        await query.find0({
          sql: `INSERT INTO chat_call_bans (target_type, target_id, creator_id, insdate) VALUES ($1, $2, $3, $4)`,
          params: [r.target_type, r.target_id, r.creator_id, r.insdate],
        });
      }
    };

    // удаление данных теста и выданного права (страховка в finally)
    const dbCleanup = async () => {
      const groupIds = (
        await query.find0({ sql: `SELECT id FROM chat_groups WHERE name = ANY($1::text[])`, params: [[contactName, groupName]] })
      ).map((r: any) => Number(r.id));
      if (groupIds.length > 0) {
        for (const sql of [
          `DELETE FROM chat_msgs_state WHERE msg_id IN (SELECT id FROM chat_msgs WHERE chat_groups_id = ANY($1::numeric[]))`,
          `DELETE FROM chat_msgs WHERE chat_groups_id = ANY($1::numeric[])`,
          `DELETE FROM chat_groups_members WHERE chat_groups_id = ANY($1::numeric[])`,
          `DELETE FROM chat_groups WHERE id = ANY($1::numeric[])`,
        ]) {
          await query.find0({ sql, params: [groupIds] });
        }
      }
      const userIds = (
        await query.find0({ sql: `SELECT user_id FROM rep_users WHERE left(login, length($1)) = $1`, params: [PREFIX] })
      ).map((r: any) => Number(r.user_id));
      if (userIds.length > 0) {
        for (const sql of [
          `DELETE FROM rep_users_rights WHERE user_id = ANY($1::numeric[])`,
          `DELETE FROM rep_users_logs WHERE user_id = ANY($1::numeric[])`,
          `DELETE FROM rep_users_auth WHERE user_id = ANY($1::numeric[])`,
          `DELETE FROM rep_users WHERE user_id = ANY($1::numeric[])`,
        ]) {
          await query.find0({ sql, params: [userIds] });
        }
      }
      if (!hadAdmin) {
        await query.find0({
          sql: `DELETE FROM rep_users_rights WHERE user_id = $1 AND right_id = $2`,
          params: [IDS[1], ADMIN_RIGHT_ID],
        });
      }
    };
    const exportLogs = async (): Promise<number> =>
      Number(
        (
          await query.find0({
            sql: `SELECT count(*)::int cnt FROM chat_logs WHERE user_id = $1 AND action = 'exportMsgs'`,
            params: [IDS[1]],
          })
        )[0].cnt
      );

    // CSV (RFC 4180, разделитель ";", строки \r\n)
    const parseCsv = (text: string): string[][] => {
      const res: string[][] = [];
      let row: string[] = [];
      let cell = '';
      let quoted = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
          if (ch === '"') {
            if (text[i + 1] === '"') {
              cell += '"';
              i++;
            } else {
              quoted = false;
            }
          } else {
            cell += ch;
          }
        } else if (ch === '"') {
          quoted = true;
        } else if (ch === ';') {
          row.push(cell);
          cell = '';
        } else if ((ch === '\r') && (text[i + 1] === '\n')) {
          row.push(cell);
          res.push(row);
          row = [];
          cell = '';
          i++;
        } else {
          cell += ch;
        }
      }
      if ((cell !== '') || (row.length > 0)) {
        row.push(cell);
        res.push(row);
      }
      return res;
    };
    // метод api.forms.admin.users.* страницы (как pageApi: адрес модуля ws.js из кода system.js)
    const adminApi = async (page: Page, method: string, args: any[]): Promise<any> =>
      await page.evaluate(`(async () => {
        const code = await (await fetch('/src/system.js', { cache: 'no-store' })).text();
        const m = code.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
        const ws = await import((m) ? m[1] : '/src/ws.js');
        const fn = ws.api?.forms?.admin?.users?.[${JSON.stringify(method)}];
        if (typeof fn !== 'function') {
          throw new Error('Нет метода api.forms.admin.users.${method} (не тот экземпляр ws.js или нет авторизации)');
        }
        return await fn(...${JSON.stringify(args)});
      })()`);
    // запрос l1 webRtc страницы в обход интерфейса (звонки, запреты аудио/видео чата)
    const pageWebRtc = async (page: Page, data: any): Promise<any> =>
      await page.evaluate(`(async () => {
        const code = await (await fetch('/src/system.js', { cache: 'no-store' })).text();
        const m = code.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
        const ws = await import((m) ? m[1] : '/src/ws.js');
        return await ws.api.webRtc(${JSON.stringify(data)});
      })()`);

    const main = page1.locator('main');
    const table = page1.locator('table#tabUsers');
    const form = page1.locator('.modal.show .exportMsgsForm');
    // окно "Отключить аудио/видео чат": кнопка "Отключить" - в подвале
    const banForm = page1.locator('.modal.show .callBanForm');
    const banRunBtn = page1.locator('.modal.show .modal-footer #callBanRun');
    const openCallBan = async () => {
      await main.getByRole('button', { name: 'Отключить аудио/видео чат', exact: true }).click();
      await expect(banForm).toBeVisible();
      // список действующих запретов загружен
      await expect(banForm.locator('.callBanList')).not.toContainText('Загрузка');
      await expect(banRunBtn).toHaveText('Отключить');
    };
    // отключение по выбранному варианту: окно закрывается, сообщение - в AlertPlus
    const runCallBan = async (alertText: RegExp) => {
      await banRunBtn.click();
      await expectAlertPlus(page1, alertText);
      await expect(banForm).toBeHidden();
    };
    // звонок User2 в группу теста (в обход интерфейса): текст отказа l1
    const groupCallErr = async (): Promise<string> => {
      const res = await pageWebRtc(page2, { type: 'callStart', groupId, video: false });
      expect(res?.type, `callStart без звонка: ${JSON.stringify(res)}`).toBe('callErr');
      return res.msg;
    };
    // "Выгрузить" - в подвале окна рядом с "Закрыть"
    const footer = page1.locator('.modal.show .modal-footer').filter({ has: page1.locator('#exportMsgsRun') });
    const runBtn = footer.locator('#exportMsgsRun');
    const openExport = async () => {
      await main.getByRole('button', { name: 'Выгрузить переписку', exact: true }).click();
      await expect(form).toBeVisible();
      await expect(runBtn).toHaveText('Выгрузить');
      await expect(runBtn).toBeEnabled();
    };
    // группа теста в окне выгрузки: поиск по части названия и выбор
    const chooseGroup = async () => {
      await form.locator('#exportMsgsScope_group').click();
      await form.locator('#exportMsgsChatText').fill(`выгрузка группа ${TIMESTAMP}`);
      await form.getByRole('button', { name: 'Найти', exact: true }).click();
      const item = form.locator(`#exportMsgsChat_${groupId}`);
      await expect(item).toBeVisible();
      await expect(form.locator('input[name="exportMsgsChat"]'), 'Найдена только группа теста').toHaveCount(1);
      await item.click();
      await expect(item).toBeChecked();
    };
    // запуск выгрузки: файл скачивается браузером; содержимое - уже распакованный CSV (сжатие только при передаче)
    const runExport = async () => {
      const [download] = await Promise.all([page1.waitForEvent('download', { timeout: 60_000 }), runBtn.click()]);
      expect(await download.failure(), 'Скачивание без ошибки').toBeNull();
      const text = fs.readFileSync(await download.path(), 'utf8');
      // имя файла (части через пробел) переносится по словам и не выходит за окно сообщения
      const alertBody = page1.locator('.modal.show .modal-body').filter({ hasText: /Выгрузка «.+\.csv» началась/ });
      await expect(alertBody).toBeVisible();
      await expect
        .poll(async () => await alertBody.evaluate((el) => el.scrollWidth <= el.clientWidth), { message: 'Текст сообщения без горизонтальной прокрутки' })
        .toBe(true);
      await expectAlertPlus(page1, /Выгрузка «.+\.csv» началась/);
      return { download, text, rows: parseCsv(text.replace(/^﻿/, '')) };
    };

    try {
      await test.step('БД: пользователи, личный чат, группа и сообщения; право Admin для User1', async () => {
        hadAdmin =
          (
            await query.find0({
              sql: `SELECT 1 FROM rep_users_rights WHERE user_id = $1 AND right_id = $2`,
              params: [IDS[1], ADMIN_RIGHT_ID],
            })
          ).length > 0;
        await dbCleanup();
        const addUser = async (login: string, fio: string): Promise<number> =>
          Number(
            (
              await query.find0({
                sql: `INSERT INTO rep_users (fio, login, password, email, status, hash)
                      VALUES ($1, $2::text, 'x', $2::text || '@test.local', 4, md5(random()::text || clock_timestamp()::text))
                      RETURNING user_id`,
                params: [fio, login],
              })
            )[0].user_id
          );
        idA = await addUser(loginA, fioA);
        const idB = await addUser(loginB, fioB);
        const addChat = async (name: string, type: number): Promise<number> =>
          Number(
            (
              await query.find0({
                sql: `INSERT INTO chat_groups (name, insdate, type, status, creator_id, is_public)
                      VALUES ($1, CURRENT_TIMESTAMP, $2, 1, $3, false)
                      RETURNING id`,
                params: [name, type, idA],
              })
            )[0].id
          );
        const contactId = await addChat(contactName, 1);
        groupId = await addChat(groupName, 2);
        // личный чат: участники без статуса (status NULL - как chat.contactAdd); B вышел из группы (status 4) -
        // в выгрузке пользователя B её сообщения тоже были бы; User2 - участник группы (звонок в группу при запретах)
        await query.find0({
          sql: `INSERT INTO chat_groups_members (chat_groups_id, user_id, insdate, status, creator_id)
                VALUES ($1, $3, CURRENT_TIMESTAMP, NULL, $3), ($1, $4, CURRENT_TIMESTAMP, NULL, $3),
                       ($2, $3, CURRENT_TIMESTAMP, 1, $3), ($2, $4, CURRENT_TIMESTAMP, 4, $3),
                       ($2, $5, CURRENT_TIMESTAMP, 1, $3)`,
          params: [contactId, groupId, idA, idB, IDS[2]],
        });
        const addMsg = async (gid: number, autor: number, date: string, txt: string, stage = 1,
                              parentId: number | null = null, parentType: number | null = null): Promise<number> =>
          Number(
            (
              await query.find0({
                sql: `INSERT INTO chat_msgs (chat_groups_id, autor_id, insdate, txt, stage, type, parent_id, parent_type)
                      VALUES ($1, $2, $3::timestamptz, $4, $5, 1, $6, $7)
                      RETURNING id`,
                params: [gid, autor, date, txt, stage, parentId, parentType],
              })
            )[0].id
          );
        msg.m1 = await addMsg(contactId, idA, '2026-01-10 10:00:00+03', txt1);
        msg.m2 = await addMsg(contactId, idB, '2026-01-11 10:00:00+03', '=SUM(1;2)');
        msg.m3 = await addMsg(contactId, idA, '2026-01-12 10:00:00+03', 'Удалённое сообщение', 2);
        msg.m4 = await addMsg(groupId, idB, '2026-02-01 10:00:00+03', 'Сообщение в группе');
        msg.m5 = await addMsg(groupId, idA, '2026-02-02 10:00:00+03', 'Ответ в группе', 1, msg.m4, 1);
        await query.find0({
          sql: `INSERT INTO chat_msgs (chat_groups_id, autor_id, insdate, txt, stage, type)
                SELECT $1, $2, '2026-03-01 12:00:00+03'::timestamptz + (g || ' seconds')::interval, 'Пакет ' || g, 1, 1
                  FROM generate_series(1, $3::int) g`,
          params: [groupId, idA, BULK],
        });
        if (!hadAdmin) {
          await query.find0({
            sql: `INSERT INTO rep_users_rights (user_id, right_id) VALUES ($1, $2)`,
            params: [IDS[1], ADMIN_RIGHT_ID],
          });
        }
      });

      const logsBefore = await exportLogs();

      await test.step('Вход User1 заново (права читаются при входе) и переход в "Администрирование"', async () => {
        await openAppFreshLogin(page1, USERS[1]);
        page1.on('pageerror', onPageError);
        await navigateToMenuItem(page1, 'Администрирование', { exact: true });
        await expect(table).toBeVisible({ timeout: 20_000 });
      });

      let firstUrl = '';
      await test.step('Группа: без выбора - подсказка; поиск, выбор и скачивание CSV (несколько порций)', async () => {
        await expect(
          main.getByRole('button', { name: 'Выгрузить переписку', exact: true }),
          'Кнопка "Выгрузить переписку" не прозрачная'
        ).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await openExport();
        await expect(footer.getByRole('button', { name: 'Закрыть', exact: true }), '"Выгрузить" рядом с "Закрыть"').toBeVisible();
        await expect(form.locator('button', { hasText: 'Выгрузить' }), 'В теле окна кнопки "Выгрузить" нет').toHaveCount(0);
        await expect(form.locator('#exportMsgsScope_user'), 'Строка таблицы не выбрана - пользователь недоступен').toBeDisabled();
        await form.locator('#exportMsgsScope_group').click();
        await runBtn.click();
        await expect(form.locator('.text-danger')).toHaveText('Найдите и выберите группу или канал');
        await chooseGroup();
        const res = await runExport();
        firstUrl = res.download.url();
        expect(firstUrl).toMatch(/\/export\/get\?key=[0-9a-f]{48}$/);
        // части имени - через пробелы: "Переписка группа <название> <дата> <время>.csv"
        expect(res.download.suggestedFilename()).toMatch(
          new RegExp(`^Переписка группа Выгрузка группа ${TIMESTAMP} \\d{4}-\\d{2}-\\d{2} \\d{2}-\\d{2}\\.csv$`)
        );
        expect(res.text.startsWith('﻿'), 'UTF-8 с BOM').toBe(true);
        expect(res.rows[0].slice(0, 5)).toEqual(['ID сообщения', 'Дата', 'Тип чата', 'ID чата', 'Чат']);
        expect(res.rows.length - 1, 'Все сообщения группы').toBe(BULK + 2);
        const ids = res.rows.slice(1).map((r) => Number(r[0]));
        expect(new Set(ids).size, 'Без повторов').toBe(BULK + 2);
        expect(ids.every((v, i) => (i === 0) || (v > ids[i - 1])), 'По возрастанию id').toBe(true);
        const r4 = res.rows[1];
        expect(r4[0]).toBe(String(msg.m4));
        expect([r4[2], r4[3], r4[4], r4[6], r4[7], r4[9]]).toEqual(['Группа', String(groupId), groupName, loginB, fioB, 'Сообщение в группе']);
        const r5 = res.rows[2];
        expect([r5[0], r5[12], r5[13]]).toEqual([String(msg.m5), 'Ответ', String(msg.m4)]);
      });

      await test.step('Ссылка разовая: повторное скачивание - 404', async () => {
        const again = await page1.request.get(firstUrl);
        expect(again.status()).toBe(404);
        expect(await again.text()).toContain('ссылка устарела или уже использована');
      });

      await test.step('Период: только сообщения за выбранные дни, период в имени файла', async () => {
        await openExport();
        await chooseGroup();
        await form.locator('#exportMsgsDateFrom').fill('2026-02-02');
        await form.locator('#exportMsgsDateTo').fill('2026-02-02');
        const res = await runExport();
        expect(res.download.suggestedFilename()).toContain(' с 2026-02-02 по 2026-02-02 ');
        expect(res.rows.length - 1).toBe(1);
        expect(res.rows[1][0]).toBe(String(msg.m5));
      });

      await test.step('Пользователь (строка таблицы): личный чат и группы, экранирование, удалённое', async () => {
        await page1.locator('#searchUserLogin').fill(loginA);
        await main.getByRole('button', { name: 'Найти', exact: true }).click();
        const row = table.locator('tr.tr_tab').filter({ has: page1.locator('td.td_str_val#LOGIN', { hasText: loginA }) });
        await expect(table.locator('tr.tr_tab')).toHaveCount(1, { timeout: 15_000 });
        await row.locator('td.td_str_val#EMAIL').click();
        await expect(row).toHaveClass(/checked/);
        await openExport();
        await expect(form.locator('#exportMsgsScope_user')).toBeChecked();
        await expect(form.locator('label[for="exportMsgsScope_user"]')).toContainText(`${fioA} (${loginA})`);
        const res = await runExport();
        expect(res.download.suggestedFilename()).toMatch(new RegExp(`^Переписка пользователь ${loginA} \\d{4}-\\d{2}-\\d{2} \\d{2}-\\d{2}\\.csv$`));
        expect(res.rows.length - 1, 'Личный чат (3, участники со status NULL) и группа (все её сообщения)').toBe(3 + BULK + 2);
        expect(res.rows.some((r) => r[0] === String(msg.m2)), 'Сообщение собеседника в личном чате').toBe(true);
        const byId = (id: number) => res.rows.find((r) => r[0] === String(id))!;
        const r1 = byId(msg.m1);
        expect([r1[2], r1[4], r1[6], r1[9]]).toEqual(['Личный чат', `${fioA} (${loginA}) - ${fioB} (${loginB})`, loginA, txt1]);
        expect(byId(msg.m2)[9], 'Ячейка-формула экранирована апострофом').toBe("'=SUM(1;2)");
        expect(byId(msg.m3)[11], 'Удалённое сообщение выгружается с отметкой').toBe('Удалено');
      });

      await test.step('Журнал выгрузок: три записи администратора', async () => {
        expect(await exportLogs()).toBe(logsBefore + 3);
      });

      // ── отключение/включение аудио/видео чата ──
      let roomKey2 = '';
      const banLogsBefore = { set: 0, clear: 0 };
      await test.step('Аудио/видео чат: запреты стенда сохранены и сняты, звонок User2 в группу проходит проверку', async () => {
        savedCallBans = await query.find0({
          sql: `SELECT target_type, target_id, creator_id, insdate FROM chat_call_bans`,
          params: [],
        });
        await query.find0({ sql: `DELETE FROM chat_call_bans`, params: [] });
        banLogsBefore.set = await callBanLogs('callBanSet');
        banLogsBefore.clear = await callBanLogs('callBansClear');
        roomKey2 = await getRoomKey(IDS[2]!);
        // уведомления окна звонка User2 записываются с загрузки страницы (openAppLoggedIn открывает приложение заново)
        await installCallNoticeRecorder(context2);
        await openAppLoggedIn(page2, USERS[2]);
        // единственный другой участник группы (A) не в сети - звонок не начинается, но проверку запретов прошёл
        expect(await groupCallErr()).toBe(srvMsg('srv.usersOffline'));
      });

      await test.step('Отключить: группа (выбор поиском) - звонок в ней запрещён, повторный запрет без дубля', async () => {
        await openCallBan();
        await expect(banForm.locator('.callBanList')).toContainText('Запретов нет');
        // в таблице выбран пользователь A (шаг выгрузки) - вариант "Пользователь" доступен
        await expect(banForm.locator('label[for="callBanScope_user"]')).toContainText(`${fioA} (${loginA})`);
        await expect(banForm.locator('#callBanScope_user')).toBeChecked();
        const chooseBanGroup = async () => {
          await banForm.locator('#callBanScope_group').click();
          await banForm.locator('#callBanChatText').fill(`выгрузка группа ${TIMESTAMP}`);
          await banForm.getByRole('button', { name: 'Найти', exact: true }).click();
          await banForm.locator(`#callBanChat_${groupId}`).click();
          await expect(banForm.locator(`#callBanChat_${groupId}`)).toBeChecked();
        };
        await banForm.locator('#callBanScope_group').click();
        await banRunBtn.click();
        await expect(banForm.locator('.text-danger')).toHaveText('Найдите и выберите группу или канал');
        await chooseBanGroup();
        await runCallBan(new RegExp(`Аудио/видео чат отключён: группа «${groupName}»`));
        expect(await callBansDb()).toEqual([`2:${groupId}`]);
        expect(await groupCallErr()).toBe(srvMsg('srv.callBanGroup'));
        await openCallBan();
        await expect(banForm.locator('.callBanList li')).toHaveText([`Группа «${groupName}»`]);
        await chooseBanGroup();
        await runCallBan(/такой запрет уже был/);
        expect(await callBansDb(), 'Повторный запрет не создаёт запись').toEqual([`2:${groupId}`]);
      });

      await test.step('Отключить пользователю (строка таблицы): его идущий звонок завершается, вход в комнату запрещён', async () => {
        // запрет группы личной комнаты не касается: User2 открывает свою комнату
        await clearCallNotices(page2);
        await openRoomLink(page2, roomKey2);
        await expectCallActive(page2);
        await waitMediaReady(page2);
        await page1.locator('#searchUserLogin').fill(USERS[2].login);
        await main.getByRole('button', { name: 'Найти', exact: true }).click();
        const loginRe = new RegExp(`^${USERS[2].login.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
        const row2 = table.locator('tr.tr_tab').filter({ has: page1.locator('td.td_str_val#LOGIN', { hasText: loginRe }) });
        await expect(row2).toHaveCount(1, { timeout: 15_000 });
        await row2.locator('td.td_str_val#EMAIL').click();
        await expect(row2).toHaveClass(/checked/);
        await openCallBan();
        await expect(banForm.locator('#callBanScope_user')).toBeChecked();
        await expect(banForm.locator('label[for="callBanScope_user"]')).toContainText(`(${USERS[2].login})`);
        await runCallBan(/Аудио\/видео чат отключён: пользователь .+; исключений из звонков: 1/);
        await expectNoCall(page2);
        await expectCallNotice(page2, /^Аудио\/видео чат отключён администратором$/);
        expect(await callBansDb()).toEqual([`1:${IDS[2]}`, `2:${groupId}`]);
        await clearCallNotices(page2);
        await openRoomLink(page2, roomKey2);
        await expectCallNotice(page2, /^Аудио\/видео чат для вас отключён администратором$/);
        await expectNoCall(page2);
      });

      await test.step('Отключить: все группы, все каналы, все пользователи - в БД только признаки, список в окне', async () => {
        const allScopes: [string, RegExp][] = [
          ['allGroups', /Аудио\/видео чат отключён: все группы/],
          ['allChannels', /Аудио\/видео чат отключён: все каналы/],
          ['allUsers', /Аудио\/видео чат отключён: все пользователи \(полностью\)/],
        ];
        for (const [scope, re] of allScopes) {
          await openCallBan();
          await banForm.locator(`#callBanScope_${scope}`).click();
          await runCallBan(re);
        }
        expect(await callBansDb(), '"Все" - одна запись-признак, без идентификаторов').toEqual(['1:all', `1:${IDS[2]}`, '2:all', `2:${groupId}`, '3:all']);
        await openCallBan();
        await expect(banForm.locator('.callBanList li')).toHaveText([
          'Все пользователи (полностью)',
          `Пользователь ${USERS[2].fio} (${USERS[2].login})`,
          'Все группы',
          `Группа «${groupName}»`,
          'Все каналы',
        ]);
        await page1.locator('.modal.show .modal-footer').getByRole('button', { name: 'Закрыть', exact: true }).click();
        await expect(banForm).toBeHidden();
        expect(await groupCallErr()).toBe(srvMsg('srv.callBanAll'));
      });

      await test.step('Без права Admin: выгрузка, поиск групп и запреты аудио/видео чата недоступны', async () => {
        await openAppLoggedIn(page2, USERS[2]);
        expect(await adminApi(page2, 'exportMsgs', [{ scope: 'all' }])).toEqual({ err: srvMsg('srv.noRights') });
        expect(await adminApi(page2, 'findChats', ['группа'])).toEqual({ err: srvMsg('srv.noRights') });
        expect(await exportLogs()).toBe(logsBefore + 3);
        expect(await adminApi(page2, 'callBansGet', [])).toEqual({ err: srvMsg('srv.noRights') });
        // запись запретов - только через l1 (сразу применяется к звонкам): методы l2 браузеру не отдаются
        await expect(adminApi(page2, 'callBanSet', [{ scope: 'allUsers' }])).rejects.toThrow(/Нет метода/);
        await expect(adminApi(page2, 'callBansClear', [])).rejects.toThrow(/Нет метода/);
        expect(await pageWebRtc(page2, { type: 'callBanSet', scope: 'allGroups' })).toEqual({ err: srvMsg('srv.noRights') });
        expect(await pageWebRtc(page2, { type: 'callBansClear' })).toEqual({ err: srvMsg('srv.noRights') });
        expect(await callBansDb(), 'Запреты не изменились').toHaveLength(5);
      });

      await test.step('Включить аудио/видео чат: все запреты сняты (журнал), звонки снова доступны', async () => {
        await main.getByRole('button', { name: 'Включить аудио/видео чат', exact: true }).click();
        const confirm = page1.locator('.modal.show').filter({ hasText: 'снять все запреты' });
        await expect(confirm).toBeVisible();
        await confirm.getByRole('button', { name: 'OK', exact: true }).click();
        await expectAlertPlus(page1, /Аудио\/видео чат включён: снято запретов - 5/);
        expect(await callBansDb()).toEqual([]);
        // повторный запрет группы в журнал не пишется
        expect(await callBanLogs('callBanSet')).toBe(banLogsBefore.set + 5);
        expect(await callBanLogs('callBansClear')).toBe(banLogsBefore.clear + 1);
        expect(await groupCallErr()).toBe(srvMsg('srv.usersOffline'));
        await clearCallNotices(page2);
        await openRoomLink(page2, roomKey2);
        await expectCallActive(page2);
        await waitMediaReady(page2);
        await hangup(page2);
        await expectNoCall(page2);
      });

      await test.step('Без ошибок JavaScript на странице', async () => {
        expect(pageErrors, pageErrors.join('\n')).toEqual([]);
      });
    } finally {
      page1.off('pageerror', onPageError);
      // запреты аудио/видео чата - как до теста (иначе "все пользователи" отключили бы звонки следующим тестам)
      await restoreCallBans().catch((err) => console.log('Восстановление запретов аудио/видео чата:', err));
      await dbCleanup().catch((err) => console.log('Чистка теста выгрузки переписки:', err));
      // права в сессии User1 остались бы до следующего входа - выходим
      await logOut(page1).catch((err) => console.log('Выход после теста выгрузки переписки:', err));
    }
  });

  // язык интерфейса (frontend/src/i18n.js): выбор хранится в localStorage `lang` и в сессии rep_users_auth.lang
  // (передаётся при входе в сообщении auth, из настроек - api.auth.setLang). Каждый сценарий - в отдельном
  // свежем контексте браузера (локаль ru-RU, выбора языка нет): общие страницы других тестов не меняются
  test('Смена языка интерфейса RU -> EN: на странице входа и в настройках', async () => {
    const user = USERS[1];
    const contexts: BrowserContext[] = [];
    const pageErrors: string[] = [];
    // новая страница в отдельном контексте, ошибки JavaScript собираются
    const newPage = async (): Promise<Page> => {
      const ctx = await createUserContext(env.browser, 1);
      contexts.push(ctx);
      const p = await ctx.newPage();
      p.on('pageerror', (err) => pageErrors.push(err.message));
      return p;
    };
    const lsLang = (p: Page) => p.evaluate(() => localStorage.getItem('lang'));
    // язык сессии страницы: запись rep_users_auth по ключу сессии (localStorage keyAuth = key_socket)
    const sessionLang = async (p: Page): Promise<string | null> => {
      const keyAuth = await p.evaluate(() => localStorage.getItem('keyAuth'));
      expect(keyAuth, 'keyAuth не установлен').toBeTruthy();
      const rows = await query.find0({
        sql: `SELECT lang FROM rep_users_auth WHERE key_socket = $1 ORDER BY id DESC LIMIT 1`,
        params: [keyAuth],
      });
      return rows[0]?.lang ?? null;
    };
    const langButton = (p: Page, scope: string, name: string) =>
      p.locator(scope).getByRole('button', { name, exact: true });
    // боковое меню на языке интерфейса
    const expectSidebarLang = async (p: Page, lang: 'ru' | 'en') => {
      const sidebar = p.locator('.pro-sidebar').first();
      await expect(sidebar).toBeVisible({ timeout: 20_000 });
      for (const txt of (lang === 'en') ? ['Contacts', 'Settings', 'Exit'] : ['Контакты', 'Настройки', 'Выход']) {
        await expect(sidebar).toContainText(txt);
      }
    };

    try {
      await test.step('Страница входа: по языку браузера (ru-RU) - русский, выбора в localStorage нет', async () => {
        const page = await newPage();
        await loadGen(page);
        await expect(page.locator('#login h2')).toHaveText('Авторизация');
        await expect(page.locator('.but_enter')).toHaveValue('Войти');
        await expect(page.locator('label[for="user"]')).toHaveText('Email/логин');
        await expect(langButton(page, '.lang-select-enter', 'RU')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
        expect(await lsLang(page)).toBeNull();

        await test.step('Выбор EN: форма входа на английском, выбор сохранён и переживает перезагрузку', async () => {
          await langButton(page, '.lang-select-enter', 'EN').click();
          await expect(page.locator('#login h2')).toHaveText('Sign in');
          await expect(page.locator('.but_enter')).toHaveValue('Sign in');
          await expect(page.locator('label[for="user"]')).toHaveText('Email/login');
          await expect(page.locator('#login')).toContainText('Forgot password?');
          // ссылка «Регистрация» - только если она не выключена (REGISTRATION_OFF=1 в backend_l1)
          if (await isRegistrationOff(page)) {
            await expect(page.locator('#login')).not.toContainText('Sign up');
          }
          else {
            await expect(page.locator('#login')).toContainText('Sign up');
          }
          await expect(langButton(page, '.lang-select-enter', 'EN')).toHaveAttribute('aria-pressed', 'true');
          await expect(page.locator('html')).toHaveAttribute('lang', 'en');
          expect(await lsLang(page)).toBe('en');
          await page.reload();
          await expect(page.locator('#login h2')).toHaveText('Sign in');
        });

        await test.step('Вход: приложение на английском, язык записан в сессию (rep_users_auth.lang)', async () => {
          await logIn(page, user);
          await expectSidebarLang(page, 'en');
          await expect.poll(() => sessionLang(page), { timeout: 15_000 }).toBe('en');
          expect(await lsLang(page)).toBe('en');
        });
      });

      await test.step('Настройки: вход на русском, выбор EN - интерфейс на английском после перезагрузки', async () => {
        const page = await newPage();
        await loadGen(page);
        await expect(page.locator('#login h2')).toHaveText('Авторизация');
        await logIn(page, user);
        await expectSidebarLang(page, 'ru');
        await expect.poll(() => sessionLang(page), { timeout: 15_000 }).toBe('ru');

        const appMain = page.locator('#root main');
        await navigateToMenuItem(page, 'Настройки');
        await expect(appMain.locator('h1').first()).toHaveText('Настройки', { timeout: 15_000 });
        const langSelect = page.locator('.lang-select.light');
        await expect(langSelect).toBeVisible({ timeout: 15_000 });
        await expect(langButton(page, '.lang-select.light', 'RU')).toHaveAttribute('aria-pressed', 'true');
        await expect(appMain).toContainText('Язык интерфейса');

        // выбор языка сохраняется в сессию (api.auth.setLang) и перезагружает страницу
        const reloaded = page.waitForEvent('load', { timeout: 20_000 });
        await langButton(page, '.lang-select.light', 'EN').click();
        await reloaded;

        // после перезагрузки сессия восстанавливается по ключу, открыты те же настройки - уже на английском
        await expectSidebarLang(page, 'en');
        await expect(appMain.locator('h1').first()).toHaveText('Settings', { timeout: 15_000 });
        await expect(appMain).toContainText('Interface language');
        await expect(appMain).toContainText('Security');
        await expect(langButton(page, '.lang-select.light', 'EN')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        expect(await lsLang(page)).toBe('en');
        await expect.poll(() => sessionLang(page), { timeout: 15_000 }).toBe('en');
      });

      await test.step('Без ошибок JavaScript на страницах', async () => {
        expect(pageErrors, pageErrors.join('\n')).toEqual([]);
      });
    } finally {
      // сессии отдельных контекстов закрываются вместе с соединениями; общие страницы тест не менял
      for (const ctx of contexts) {
        await ctx.close().catch((err) => console.log('Закрытие контекста теста смены языка:', err));
      }
    }
  });
});
