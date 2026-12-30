import { test, expect, BrowserContext, Page } from '@playwright/test';
import {
  logOut,
  blurPage,
  focusPage,
} from './utils/helpers';
import {
  openAddContactModal,
  searchContactByLoginThrottled,
  addFoundContact,
  handleContactInvitation,
  goToContacts,
  openChatWithGroup,
  sendMsgCheck,
  createGroup,
  addUserToGroup,
  handleGroupInvitation,
} from './utils/contacts';
import {
  TestEnv,
  UserNum,
  TestUserIds,
  makeTestUsers,
  setupTestEnv,
  teardownTestEnv,
  registerTestUsers,
  openAppFreshLogin,
  clearImitatedPushes,
  expectImitatedPush,
  expectNoImitatedPush,
} from './utils/testEnv';
import {
  CALL_BUTTON_TITLES,
  callOverlay,
  incomingWindow,
  callTitle,
  callStatus,
  controlButton,
  micButton,
  cameraButton,
  screenButton,
  peopleButton,
  chatButton,
  settingsButton,
  peoplePanel,
  chatPanel,
  localTile,
  remoteTiles,
  remoteTile,
  waitingTile,
  peopleRow,
  joinRequest,
  contactRow,
  callChatMessage,
  installCallNoticeRecorder,
  installPeerConnectionTracker,
  getExpectedDefaultVideoCodec,
  expectUnifiedCodecs,
  clearCallNotices,
  expectCallNotice,
  expectNoCallNotice,
  attachDialogRecorder,
  expectDialog,
  getDialogs,
  clearDialogs,
  clickCallButton,
  startCallFromContacts,
  inviteToCallFromContacts,
  expectIncomingCall,
  acceptCall,
  rejectCall,
  hangup,
  waitMediaReady,
  expectCallActive,
  expectNoCall,
  establishCall,
  getRemoteTileMedia,
  expectRemoteVideo,
  expectRemoteNoVideo,
  expectRemoteAudio,
  expectRemoteMutedBadge,
  getLocalTileState,
  setMic,
  setCamera,
  minimizeCall,
  expandCall,
  openPeoplePanel,
  closePeoplePanel,
  openCallChat,
  closeCallChat,
  sendCallChat,
  openOrganizerMenu,
  closeOrganizerMenu,
  organizerAction,
  getRoomKey,
  openRoomLink,
  getRoomBanRow,
  redisKeyExists,
  clearRoomBans,
  probeScreenCapture,
  openSecondDevice,
  openSecondTab,
  resetCallPages,
} from './utils/videoCall';

// ═══════════════════════════════════════════════════════════════════════════
// Форма аудио/видео звонка: окно звонка (VideoCallWindow) и разговор (компонент VideoChat).
// Запуск: npm run test:videocall
//
// Режим не serial: упавший тест не отменяет остальные (цель - найти как можно больше ошибок формы).
// После падения Playwright перезапускает воркер, beforeAll повторяется с новыми пользователями.
// После каждого теста страницы перезагружаются - сервер завершает звонки и запросы на вход.
// ═══════════════════════════════════════════════════════════════════════════

const TIMESTAMP = Date.now();
const USERS = makeTestUsers(
  'vcall',
  ['Звонящий Первый', 'Звонящий Второй', 'Звонящий Третий'],
  TIMESTAMP
);
const F1 = USERS[1].fio;
const F2 = USERS[2].fio;
const F3 = USERS[3].fio;
const GROUP_NAME = `Звонки группа ${TIMESTAMP}`;

async function expectCompactControls(page: Page): Promise<void> {
  const overlay=callOverlay(page);
  await expect(overlay).toHaveClass(/\bvcw-min\b/);
  const controls=overlay.locator('.vc-controls');
  await expect(controls).toBeVisible();
  const layout=await controls.evaluate(bar=>{
    const box=bar.getBoundingClientRect();
    const buttons=Array.from(bar.querySelectorAll<HTMLButtonElement>('button.vc-btn'));
    const broken=buttons.filter(btn=>{
      const r=btn.getBoundingClientRect();
      const icon=btn.querySelector('svg')?.getBoundingClientRect();
      // На скриншоте плитка закрывала верх кнопок, хотя они считались видимыми.
      const hit=(y: number)=>document.elementFromPoint(r.left+r.width/2,y)?.closest('button')===btn;
      return (r.width<32) || (Math.abs(r.width-r.height)>1) || (r.left<box.left) || (r.right>box.right) ||
        (!icon) || (icon.width<14) || (icon.height<14) || (icon.left<r.left) || (icon.right>r.right) ||
        (icon.top<r.top) || (icon.bottom>r.bottom) || (!hit(r.top+4)) || (!hit(r.bottom-4));
    });
    const canShare=typeof navigator.mediaDevices?.getDisplayMedia==='function';
    return {count:buttons.length,canShare,broken:broken.map(btn=>btn.title)};
  });
  expect(layout.count).toBe((layout.canShare)?7:6);
  expect(layout.broken,'Круглые кнопки со значками доступны по всей высоте').toEqual([]);
}

// идентификаторы пользователей и ключи их личных комнат (callId звонков, которые они начинают)
const IDS: TestUserIds = {};
const ROOM_KEYS: Partial<Record<UserNum, string>> = {};

// результат проверки захвата экрана в этом окружении ('ok' или причина)
let SCREEN_PROBE = 'не проверялось';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test.describe('Форма аудио/видео звонка', () => {
  let env: TestEnv;
  let context1: BrowserContext;
  let context2: BrowserContext;
  let context3: BrowserContext;
  let page1: Page;
  let page2: Page;
  let page3: Page;

  const allPages = () => [page1, page2, page3];
  const allUsers = () => [USERS[1], USERS[2], USERS[3]];
  const allIds = () => [IDS[1], IDS[2], IDS[3]].filter((v): v is number => typeof v === 'number');
  const allRoomKeys = () => [ROOM_KEYS[1], ROOM_KEYS[2], ROOM_KEYS[3]].filter((v): v is string => typeof v === 'string');

  test.beforeAll(async () => {
    // регистрация трёх пользователей, контакты и группа - дольше обычного таймаута теста
    test.setTimeout(600_000);
    env = await setupTestEnv({
      // захват экрана без системного диалога выбора (вместе с --use-fake-ui-for-media-stream)
      extraLaunchArgs: ['--auto-select-desktop-capture-source=Entire screen'],
    });
    [context1, context2, context3] = env.contexts;
    [page1, page2, page3] = env.pages;
    for (const context of env.contexts) {
      await installCallNoticeRecorder(context);
      // статистика WebRTC: какими кодеками реально идут потоки
      await installPeerConnectionTracker(context);
      // копирование ссылки на комнату (navigator.clipboard)
      await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch((err) => {
        console.warn('[videoCall] clipboard-разрешения не выданы:', err?.message);
      });
      context.on('page', attachDialogRecorder);
    }
    env.pages.forEach(attachDialogRecorder);

    await test.step('Регистрация пользователей', async () => {
      await registerTestUsers(env.pages, USERS, IDS);
    });

    await test.step('Вход всех пользователей', async () => {
      await resetCallPages(allPages(), allUsers());
    });

    const addContact = async (from: UserNum, to: UserNum) => {
      await test.step(`Контакт: User${from} -> User${to}`, async () => {
        const pFrom = env.pages[from - 1];
        const pTo = env.pages[to - 1];
        await openAddContactModal(pFrom);
        await searchContactByLoginThrottled(pFrom, USERS[to].login);
        await addFoundContact(pFrom);
        await handleContactInvitation(pTo, 'accept');
        await goToContacts(pTo);
        await expect(contactRow(pTo, USERS[from].fio)).toBeVisible({ timeout: 15_000 });
      });
    };
    await addContact(1, 2);
    await addContact(1, 3);
    await addContact(2, 3);

    await test.step(`Группа "${GROUP_NAME}" из трёх участников`, async () => {
      await createGroup(page1, GROUP_NAME);
      await addUserToGroup(page1, GROUP_NAME, F2);
      await handleGroupInvitation(page2, 'accept');
      await addUserToGroup(page1, GROUP_NAME, F3);
      await handleGroupInvitation(page3, 'accept');
    });

    await test.step('Проверка: у контактов и группы есть кнопки звонка', async () => {
      await resetCallPages(allPages(), allUsers());
      const expectButtons = async (page: Page, name: string) => {
        await goToContacts(page);
        const row = contactRow(page, name);
        await expect(row).toBeVisible({ timeout: 15_000 });
        for (const title of Object.values(CALL_BUTTON_TITLES)) {
          await expect(row.locator(`.actions a[title="${title}"]`), `Кнопка "${title}" у "${name}"`).toBeVisible();
        }
      };
      await expectButtons(page1, F2);
      await expectButtons(page1, F3);
      await expectButtons(page1, GROUP_NAME);
      await expectButtons(page2, F1);
      await expectButtons(page2, F3);
      await expectButtons(page3, F1);
      await expectButtons(page3, F2);
    });

    await test.step('Ключи личных комнат и проверка захвата экрана', async () => {
      for (const n of [1, 2, 3] as const) {
        ROOM_KEYS[n] = await getRoomKey(IDS[n]!);
      }
      SCREEN_PROBE = await probeScreenCapture(page1);
      console.log(`[videoCall] захват экрана: ${SCREEN_PROBE}`);
      if (SCREEN_PROBE !== 'ok') {
        await openAppFreshLogin(page1, USERS[1]);
      }
    });
  });

  test.afterEach(async () => {
    await clearRoomBans(allIds(), allRoomKeys()).catch((err) => console.error('[videoCall] clearRoomBans:', err));
    await resetCallPages(allPages(), allUsers());
  });

  test.afterAll(async () => {
    await clearRoomBans(allIds(), allRoomKeys()).catch(() => {});
    await teardownTestEnv(env, allUsers());
  });

  // ═══════════════════════════════════════════════════════════════════════
  // Личный аудиозвонок: вызов, отказ, отмена, разговор
  // ═══════════════════════════════════════════════════════════════════════

  test('Аудиозвонок: окно входящего звонка и отклонение вызываемым', async () => {
    await page2.bringToFront();
    await clearImitatedPushes(page2);
    await startCallFromContacts(page1, F2, 'audio');

    await test.step('У звонящего: окно исходящего вызова', async () => {
      await expect(callTitle(page1)).toHaveText(`Аудиозвонок: ${F2}`);
      await expect(callStatus(page1)).toHaveText('Вызов...', { timeout: 15_000 });
      await expect(waitingTile(page1)).toHaveText(`Вызов: ${F2}`);
      await waitMediaReady(page1);
    });

    await test.step('У вызываемого: окно входящего аудиозвонка', async () => {
      await expectIncomingCall(page2, { from: F1, kind: 'audio' });
      // окно активно - push-уведомление о звонке не нужно
      await expectNoImitatedPush(page2, /звонок/i, 1_500);
    });

    await test.step('Вызываемый отклоняет звонок', async () => {
      await rejectCall(page2);
      await expectNoCall(page1);
      await expectCallNotice(page1, /^Абонент отклонил звонок$/);
      await expectNoCall(page2);
    });

    await test.step('После звонка у контакта снова кнопки звонка', async () => {
      await goToContacts(page1);
      await expect(contactRow(page1, F2).locator(`.actions a[title="${CALL_BUTTON_TITLES.audio}"]`)).toBeVisible();
    });
  });

  test('Аудиозвонок: звонящий отменяет вызов до ответа', async () => {
    await startCallFromContacts(page1, F2, 'audio');
    await expect(callStatus(page1)).toHaveText('Вызов...', { timeout: 15_000 });
    await expectIncomingCall(page2, { from: F1, kind: 'audio' });
    await hangup(page1);
    await test.step('У вызываемого окно входящего звонка закрывается', async () => {
      await expectNoCall(page2);
      await expectCallNotice(page2, /^Звонок завершён$/);
    });
  });

  test('Аудиозвонок: ответ, таймер, звук в обе стороны, завершение собеседником', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });

    await test.step('Заголовки окна у обоих участников', async () => {
      await expect(callTitle(page1)).toHaveText(`Аудиозвонок: ${F2}`);
      await expect(callTitle(page2)).toHaveText(`Аудиозвонок: ${F1}`);
    });

    await test.step('Таймер разговора идёт', async () => {
      const first = await callStatus(page1).textContent();
      await expect.poll(async () => await callStatus(page1).textContent(), { timeout: 5_000 }).not.toBe(first);
    });

    await test.step('Плитки собеседников: аватар без видео, звук идёт', async () => {
      await expect(remoteTiles(page1)).toHaveCount(1);
      await expect(remoteTiles(page2)).toHaveCount(1);
      await expect(remoteTile(page1, F2).locator('.vc-avatar')).toHaveText('ЗВ');
      await expect(remoteTile(page2, F1).locator('.vc-avatar')).toHaveText('ЗП');
      await expectRemoteNoVideo(page1, F2);
      await expectRemoteNoVideo(page2, F1);
      await expectRemoteAudio(page1, F2);
      await expectRemoteAudio(page2, F1);
      await expect(waitingTile(page1)).toHaveCount(0);
    });

    await test.step('Своя плитка и кнопки аудиозвонка', async () => {
      await expect(localTile(page1).locator('.vc-name')).toHaveText('Вы');
      const local = await getLocalTileState(page1);
      expect(local?.videoVisible, 'В аудиозвонке своё видео не показывается').toBe(false);
      await expect(controlButton(page1, 'Включить камеру')).toBeVisible();
      await expect(controlButton(page1, 'Выключить микрофон')).toBeEnabled();
      await expect(peopleButton(page1)).toBeVisible();
      await expect(chatButton(page1)).toBeVisible();
    });

    await test.step('У ответившего активен чат звонящего', async () => {
      await expect(page2).toHaveURL(/#\/chat\/\d+/);
    });

    await test.step('Кнопки у контактов во время звонка (под окном звонка)', async () => {
      await expect(contactRow(page1, F2).locator('span[title="Уже в звонке"]')).toBeAttached();
      await expect(contactRow(page1, F3).locator('a[title="Добавить в текущий звонок"]')).toBeAttached();
      await expect(contactRow(page1, F2).locator(`a[title="${CALL_BUTTON_TITLES.audio}"]`)).toHaveCount(0);
    });

    await test.step('Собеседник завершает звонок', async () => {
      await hangup(page2);
      await expectNoCall(page1);
      await expectCallNotice(page1, /^Звонок завершён$/);
    });
  });

  test('Микрофон: выключение/включение и значки у себя и у собеседника', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    await expectRemoteMutedBadge(page2, F1, false);

    await test.step('Звонящий выключает микрофон', async () => {
      await setMic(page1, false);
      await expect(micButton(page1)).toHaveClass(/vc-btn-off/);
      await expect(localTile(page1).locator('.vc-muted[title="Ваш микрофон выключен"]')).toBeVisible();
      await expectRemoteMutedBadge(page2, F1, true);
      await expect(remoteTile(page2, F1).locator('.vc-muted')).toHaveAttribute('title', 'Микрофон участника выключен');
    });

    await test.step('Собеседник видит выключенный микрофон в панели "Участники"', async () => {
      await openPeoplePanel(page2);
      await expect(peopleRow(page2, F1).locator('svg:has(> title:text-is("Микрофон выключен"))')).toBeVisible();
    });

    await test.step('Звонящий включает микрофон', async () => {
      await setMic(page1, true);
      await expect(micButton(page1)).not.toHaveClass(/vc-btn-off/);
      await expect(localTile(page1).locator('.vc-muted')).toHaveCount(0);
      await expectRemoteMutedBadge(page2, F1, false);
      await expect(peopleRow(page2, F1).locator('svg:has(> title:text-is("Микрофон включён"))')).toBeVisible();
    });
  });

  test('Аудиозвонок: включение и выключение камеры во время разговора', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });

    await test.step('Звонящий включает камеру - собеседник получает видео', async () => {
      await setCamera(page1, true);
      await expect(cameraButton(page1)).toHaveClass(/vc-btn-active/);
      await expect.poll(async () => (await getLocalTileState(page1))?.videoVisible).toBe(true);
      expect((await getLocalTileState(page1))?.mirrored, 'Своё видео с камеры показывается зеркально').toBe(true);
      await expectRemoteVideo(page2, F1);
    });

    await test.step('Звонящий выключает камеру - у собеседника снова аватар, звук остаётся', async () => {
      await setCamera(page1, false);
      await expect.poll(async () => (await getLocalTileState(page1))?.videoVisible).toBe(false);
      await expectRemoteNoVideo(page2, F1);
      await expectRemoteAudio(page2, F1);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // Видеозвонок
  // ═══════════════════════════════════════════════════════════════════════

  test('Видеозвонок: ответ с видео - видео и звук в обе стороны', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'video', acceptWithVideo: true });
    await expect(callTitle(page1)).toHaveText(`Видеозвонок: ${F2}`);
    await expect(callTitle(page2)).toHaveText(`Видеозвонок: ${F1}`);
    await expectRemoteVideo(page1, F2);
    await expectRemoteVideo(page2, F1);
    await expectRemoteAudio(page1, F2);
    await expectRemoteAudio(page2, F1);
    for (const page of [page1, page2]) {
      await expect(controlButton(page, 'Выключить камеру')).toHaveClass(/vc-btn-active/);
      const local = await getLocalTileState(page);
      expect(local?.videoVisible, 'Своё видео показывается').toBe(true);
      expect(local?.mirrored, 'Своё видео с камеры показывается зеркально').toBe(true);
      expect(local?.videoTracks, 'В своей плитке живая видеодорожка камеры').toBeGreaterThan(0);
    }
    await test.step('Единые кодеки: видео основным кодеком комнаты (H.264, VP9 или VP8), звук Opus', async () => {
      await expectUnifiedCodecs(page1, { videoOut: true, videoIn: true });
      await expectUnifiedCodecs(page2, { videoOut: true, videoIn: true });
    });
  });

  test('Браузер без H.264: звонок переходит на запасной VP9, видео идёт в обе стороны', async () => {
    const defCodec = await getExpectedDefaultVideoCodec(page1);
    test.skip(defCodec !== 'video/h264', `Стенд/браузер использует ${defCodec} вместо H.264 (RTC_H264_OFF=1 или браузер без H.264)`);
    const page3b = await openSecondDevice(env.browser, 3, USERS[3], { disableCodecs: ['H264'] });
    try {
      test.skip((await getExpectedDefaultVideoCodec(page3b)) !== 'video/vp9', 'Для проверки перехода на VP9 требуется поддержка VP9');
      await test.step('На втором устройстве H.264 недоступен', async () => {
        const hasH264 = await page3b.evaluate(() =>
          (RTCRtpSender.getCapabilities('video')?.codecs || []).some((c) => /h264/i.test(c.mimeType)));
        expect(hasH264, 'Имитация браузера без H.264').toBe(false);
      });

      await test.step('User1 начинает видеозвонок (комната в H.264), отвечает устройство без H.264', async () => {
        await startCallFromContacts(page1, F3, 'video');
        await waitMediaReady(page1);
        await expectUnifiedCodecs(page1, { videoOut: true });
        await expectIncomingCall(page3b, { from: F1, kind: 'video' });
        await acceptCall(page3b, true);
        await expectCallActive(page1);
        await expectCallActive(page3b);
        await waitMediaReady(page3b);
      });

      await test.step('Комната перешла на VP9: оба видят видео друг друга', async () => {
        await expectRemoteVideo(page1, F3);
        await expectRemoteVideo(page3b, F1);
        await expectRemoteAudio(page1, F3);
        await expectRemoteAudio(page3b, F1);
        await expectUnifiedCodecs(page1, { videoOut: true, videoIn: true }, 'video/vp9');
        await expectUnifiedCodecs(page3b, { videoOut: true, videoIn: true }, 'video/vp9');
      });
    } finally {
      await page3b.context().close().catch(() => {});
    }
  });

  test('Браузер без H.264 и VP9: звонок переходит на запасной VP8, видео идёт в обе стороны', async () => {
    // второе устройство User3 - браузер без H.264 и VP9
    const page3b = await openSecondDevice(env.browser, 3, USERS[3], { disableCodecs: ['H264', 'VP9'] });
    try {
      await test.step('На втором устройстве H.264 и VP9 недоступны', async () => {
        const hasHigh = await page3b.evaluate(() =>
          (RTCRtpSender.getCapabilities('video')?.codecs || []).some((c) => /h264|vp9/i.test(c.mimeType)));
        expect(hasHigh, 'Имитация браузера без H.264 и VP9').toBe(false);
      });

      await test.step('User1 начинает видеозвонок, отвечает устройство без H.264 и VP9', async () => {
        await startCallFromContacts(page1, F3, 'video');
        await waitMediaReady(page1);
        await expectUnifiedCodecs(page1, { videoOut: true });
        await expectIncomingCall(page3b, { from: F1, kind: 'video' });
        await acceptCall(page3b, true);
        await expectCallActive(page1);
        await expectCallActive(page3b);
        await waitMediaReady(page3b);
      });

      await test.step('Комната перешла на VP8: оба видят видео друг друга', async () => {
        await expectRemoteVideo(page1, F3);
        await expectRemoteVideo(page3b, F1);
        await expectRemoteAudio(page1, F3);
        await expectRemoteAudio(page3b, F1);
        // звонивший пересоздал видеопоток в VP8 - иначе браузер без H.264 и VP9 его не принял бы
        await expectUnifiedCodecs(page1, { videoOut: true, videoIn: true }, 'video/vp8');
        await expectUnifiedCodecs(page3b, { videoOut: true, videoIn: true }, 'video/vp8');
      });
    } finally {
      await page3b.context().close().catch(() => {});
    }
  });

  test('Видеозвонок: ответ без видео - камера ответившего не включается', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'video', acceptWithVideo: false });

    await test.step('Звонящий видит собеседника без видео, но со звуком', async () => {
      await expectRemoteAudio(page1, F2);
      await expectRemoteNoVideo(page1, F2);
    });

    await test.step('Ответивший видит видео звонящего, его камера выключена', async () => {
      await expectRemoteVideo(page2, F1);
      await expect(controlButton(page2, 'Включить камеру'), 'После "Ответить без видео" камера должна быть выключена').toBeVisible();
      expect((await getLocalTileState(page2))?.videoVisible).toBe(false);
    });

    await test.step('Ответивший сам включает камеру', async () => {
      await setCamera(page2, true);
      await expectRemoteVideo(page1, F2);
    });
  });

  test('Видео собеседника: развернуть на весь экран и свернуть (кнопкой и двойным щелчком)', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'video', acceptWithVideo: true });
    await expectRemoteVideo(page2, F1);
    const tile = remoteTile(page2, F1);
    const isFullscreen = () => page2.evaluate(() => !!document.fullscreenElement);

    await test.step('Кнопка "Развернуть на весь экран"', async () => {
      await tile.hover();
      await tile.locator('.vc-full-btn[title="Развернуть на весь экран"]').click();
      await expect(tile).toHaveClass(/vc-tile-native-full|vc-tile-full/);
      await expect(tile.locator('.vc-full-btn')).toHaveAttribute('title', 'Свернуть');
    });

    await test.step('Кнопка "Свернуть"', async () => {
      await tile.locator('.vc-full-btn[title="Свернуть"]').click();
      await expect(tile).not.toHaveClass(/vc-tile-native-full|vc-tile-full/);
      await expect.poll(isFullscreen).toBe(false);
    });

    await test.step('Двойной щелчок по видео разворачивает и сворачивает', async () => {
      await tile.locator('video').dblclick();
      await expect(tile).toHaveClass(/vc-tile-native-full|vc-tile-full/);
      await tile.locator('video').dblclick();
      await expect(tile).not.toHaveClass(/vc-tile-native-full|vc-tile-full/);
      await expect.poll(isFullscreen).toBe(false);
    });

    await test.step('В свёрнутом окне видео не перекрывает кнопки', async ()=>{
      await minimizeCall(page2);
      await expectCompactControls(page2);
      await expandCall(page2);
    });

    await test.step('Разговор продолжается', async () => {
      await expectCallActive(page2);
      await expectRemoteVideo(page2, F1);
    });
  });

  test('Окно звонка: свернуть, работа с приложением, развернуть', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });

    await test.step('Свернуть окно звонка', async () => {
      await minimizeCall(page1);
      const box = await callOverlay(page1).boundingBox();
      expect(box, 'Свёрнутое окно звонка видно').not.toBeNull();
      expect(box!.width, 'Свёрнутое окно - маленькое').toBeLessThan(400);
      expect(box!.height).toBeLessThan(320);
      await expect(localTile(page1)).toBeHidden();
      await expectCompactControls(page1);
    });

    await test.step('Кнопки помещаются и на узком экране', async ()=>{
      const viewport=page1.viewportSize()!;
      try {
        await page1.setViewportSize({width:320,height:640});
        await expectCompactControls(page1);
      } finally {
        await page1.setViewportSize(viewport);
      }
    });

    await test.step('Под свёрнутым окном доступен список контактов', async () => {
      await goToContacts(page1);
      await expect(contactRow(page1, F3).locator('a[title="Добавить в текущий звонок"]')).toBeVisible();
      await expectCallActive(page1);
    });

    await test.step('Во время звонка сообщение группы приходит в фоновый чат и в уведомление', async ()=>{
      await openChatWithGroup(page1,GROUP_NAME);
      await openChatWithGroup(page3,GROUP_NAME);
      await sendMsgCheck('visHid',page3,page1,context1,GROUP_NAME);
      await expect(callOverlay(page1)).toHaveClass(/vcw-min/);
      await expectCallActive(page1);
    });

    await test.step('Развернуть окно звонка', async () => {
      await expandCall(page1);
      const box = await callOverlay(page1).boundingBox();
      expect(box!.width, 'Развёрнутое окно - на всю ширину').toBeGreaterThan(1000);
      await expect(localTile(page1)).toBeVisible();
      await expectRemoteAudio(page1, F2);
    });
  });

  test('Настройки устройств: окно открывается поверх окна звонка', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    await settingsButton(page1).click();
    const modal = page1.locator('.modal.mediaSettingsModal.show');
    await expect(modal).toBeVisible({ timeout: 10_000 });
    await expect(modal).toContainText('Настройки аудио и видео');

    await test.step('Окно настроек не перекрыто окном звонка', async () => {
      // класс .show появляется в начале fade-анимации Bootstrap: окно ещё прозрачное и сдвинуто
      // на -50px вверх (точка проверки уходит за верх экрана) → проверяем повторно до конца анимации
      await expect
        .poll(
          () => page1.evaluate(() => {
            const content = document.querySelector('.modal.mediaSettingsModal.show .modal-content');
            if (!content) {
              return false;
            }
            const r = content.getBoundingClientRect();
            const el = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(20, r.height / 2));
            return !!el?.closest('.mediaSettingsModal');
          }),
          { message: 'Окно настроек должно быть поверх окна звонка (z-index)', timeout: 5_000 }
        )
        .toBe(true);
    });

    await test.step('Закрытие настроек не прерывает звонок', async () => {
      await modal.locator('button.close').click();
      await expect(modal).toBeHidden();
      await expectCallActive(page1);
      await expectRemoteAudio(page2, F1);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // Демонстрация экрана
  // ═══════════════════════════════════════════════════════════════════════

  test('Демонстрация экрана во время видеозвонка, возврат к камере и остановка', async () => {
    test.skip(SCREEN_PROBE !== 'ok', `Захват экрана в этом окружении недоступен: ${SCREEN_PROBE}`);
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'video', acceptWithVideo: true });
    await expectRemoteVideo(page2, F1);
    const cameraTrackId = (await getRemoteTileMedia(page2, F1))!.videoTrackId;

    await test.step('Начать демонстрацию экрана (камера выключается)', async () => {
      await controlButton(page1, 'Начать демонстрацию экрана (камера будет выключена)').click();
      await expect(controlButton(page1, 'Остановить демонстрацию экрана')).toBeVisible({ timeout: 15_000 });
      await expect(controlButton(page1, 'Остановить демонстрацию экрана')).toHaveClass(/vc-btn-active/);
      await expect(controlButton(page1, 'Включить камеру (демонстрация экрана будет остановлена)')).toBeVisible();
      await expect(localTile(page1).locator('.vc-name')).toHaveText('Вы (экран)');
      expect((await getLocalTileState(page1))?.mirrored, 'Экран не зеркалится').toBe(false);
    });

    await test.step('Собеседник получает экран отдельным видеопотоком', async () => {
      // камера <-> экран всегда пересоздаёт видеопродюсер (replaceTrack в продюсере камеры собеседник не видел)
      await expect
        .poll(async () => (await getRemoteTileMedia(page2, F1))?.videoTrackId ?? '', { timeout: 20_000 })
        .not.toBe(cameraTrackId);
      await expectRemoteVideo(page2, F1);
      // экран - тем же кодеком комнаты, что и камера
      await expectUnifiedCodecs(page1, { videoOut: true });
      await expectUnifiedCodecs(page2, { videoIn: true });
    });

    await test.step('Включить камеру - демонстрация останавливается', async () => {
      await cameraButton(page1).click();
      await expect(controlButton(page1, 'Выключить камеру')).toBeVisible({ timeout: 15_000 });
      await expect(controlButton(page1, 'Начать демонстрацию экрана (камера будет выключена)')).toBeVisible();
      await expect(localTile(page1).locator('.vc-name')).toHaveText('Вы');
      await expect.poll(async () => (await getLocalTileState(page1))?.mirrored).toBe(true);
      await expectRemoteVideo(page2, F1);
    });

    await test.step('Снова экран и остановка - видео не остаётся, звук идёт', async () => {
      await screenButton(page1).click();
      await expect(controlButton(page1, 'Остановить демонстрацию экрана')).toBeVisible({ timeout: 15_000 });
      await expect(screenButton(page1)).toBeEnabled({ timeout: 15_000 });
      await controlButton(page1, 'Остановить демонстрацию экрана').click();
      await expect(controlButton(page1, 'Начать демонстрацию экрана')).toBeVisible({ timeout: 15_000 });
      await expect(controlButton(page1, 'Включить камеру')).toBeVisible();
      await expectRemoteNoVideo(page2, F1);
      await expectRemoteAudio(page2, F1);
    });
  });

  test('Звонок с демонстрацией экрана из списка контактов', async () => {
    test.skip(SCREEN_PROBE !== 'ok', `Захват экрана в этом окружении недоступен: ${SCREEN_PROBE}`);
    await startCallFromContacts(page1, F2, 'screen');
    await expectIncomingCall(page2, { from: F1, kind: 'screen' });
    await acceptCall(page2, false);
    await expectCallActive(page1);
    await waitMediaReady(page1);
    await waitMediaReady(page2);
    await expect(callTitle(page1)).toHaveText(`Демонстрация экрана: ${F2}`);
    await expect(localTile(page1).locator('.vc-name')).toHaveText('Вы (экран)');
    await expect(controlButton(page1, 'Остановить демонстрацию экрана')).toBeVisible();
    await expectRemoteVideo(page2, F1);
    await expectRemoteAudio(page2, F1);
    await expectUnifiedCodecs(page1, { videoOut: true });
    await expectUnifiedCodecs(page2, { videoIn: true });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // Текстовый чат звонка
  // ═══════════════════════════════════════════════════════════════════════

  test('Текстовый чат звонка: отправка, непрочитанные, многострочный текст, редактирование своего', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    const msg1 = `Привет из звонка ${Date.now()}`;
    const msg1Edited = `${msg1} (исправлено)`;

    await test.step('Пустой чат: подсказка, пустой список, кнопка отправки недоступна', async () => {
      const panel = await openCallChat(page1);
      await expect(panel.locator('.vc-chat-hint')).toContainText('после его завершения они не сохраняются');
      await expect(panel.locator('.vc-chat-empty')).toHaveText('Сообщений пока нет');
      const send = panel.locator('.vc-chat-send');
      await expect(send).toBeDisabled();
      await panel.locator('.vc-chat-input textarea').fill('   ');
      await expect(send, 'Сообщение из пробелов отправлять нельзя').toBeDisabled();
      await panel.locator('.vc-chat-input textarea').fill('');
    });

    await test.step('Отправка сообщения клавишей Enter', async () => {
      await sendCallChat(page1, msg1);
      await expect(callChatMessage(page1, msg1).locator('.vc-chat-meta b')).toHaveText('Вы');
    });

    await test.step('У собеседника - значок непрочитанного, после открытия чата он пропадает', async () => {
      await expect(chatButton(page2).locator('.vc-badge')).toHaveText('1', { timeout: 15_000 });
      await openCallChat(page2);
      const m = callChatMessage(page2, msg1);
      await expect(m).toBeVisible();
      await expect(m.locator('.vc-chat-meta b')).toHaveText(F1);
      await expect(m.locator('.vc-chat-editbtn'), 'Чужое сообщение редактировать нельзя').toHaveCount(0);
      await expect(chatButton(page2).locator('.vc-badge')).toHaveCount(0);
    });

    await test.step('Shift+Enter - перевод строки, отправка кнопкой', async () => {
      const input = chatPanel(page2).locator('.vc-chat-input textarea');
      await input.click();
      await input.pressSequentially('строка1');
      await input.press('Shift+Enter');
      await input.pressSequentially('строка2');
      await expect(input).toHaveValue('строка1\nстрока2');
      await chatPanel(page2).locator('.vc-chat-send[title="Отправить"]').click();
      await expect(input).toHaveValue('');
      const text = await callChatMessage(page1, 'строка2').locator('.vc-chat-text').innerText({ timeout: 15_000 });
      expect(text).toBe('строка1\nстрока2');
    });

    await test.step('Редактирование своего сообщения', async () => {
      const own = callChatMessage(page1, msg1);
      await own.locator('.vc-chat-editbtn[title="Изменить сообщение"]').click();
      const panel = chatPanel(page1);
      await expect(panel.locator('.vc-chat-editbar')).toContainText('Редактирование сообщения');
      await expect(own).toHaveClass(/vc-chat-editing/);
      const input = panel.locator('.vc-chat-input textarea');
      await expect(input).toHaveValue(msg1);
      await expect(panel.locator('.vc-chat-send')).toHaveAttribute('title', 'Сохранить изменение');
      await input.fill(msg1Edited);
      await input.press('Enter');
      await expect(panel.locator('.vc-chat-editbar')).toHaveCount(0);
      await expect(input).toHaveValue('');
      await expect(callChatMessage(page1, msg1Edited).locator('.vc-chat-edited')).toHaveText('изменено');
      await expect(callChatMessage(page2, msg1Edited).locator('.vc-chat-edited')).toHaveText('изменено', { timeout: 15_000 });
    });

    await test.step('Esc отменяет редактирование', async () => {
      const panel = chatPanel(page1);
      await callChatMessage(page1, msg1Edited).locator('.vc-chat-editbtn').click();
      await expect(panel.locator('.vc-chat-editbar')).toBeVisible();
      await panel.locator('.vc-chat-input textarea').press('Escape');
      await expect(panel.locator('.vc-chat-editbar')).toHaveCount(0);
      await expect(panel.locator('.vc-chat-input textarea')).toHaveValue('');
      // Esc в поле чата не должен закрывать звонок или панель
      await expect(panel).toBeVisible();
      await expectCallActive(page1);
    });
  });

  test('Боковые панели "Участники" и "Текстовый чат" открываются по одной', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    await openPeoplePanel(page1);
    await expect(peopleButton(page1)).toHaveClass(/vc-btn-active/);
    await openCallChat(page1);
    await expect(peoplePanel(page1), 'Открытие чата закрывает панель участников').toBeHidden();
    await expect(chatButton(page1)).toHaveClass(/vc-btn-active/);
    await expect(peopleButton(page1)).not.toHaveClass(/vc-btn-active/);
    await peopleButton(page1).click();
    await expect(peoplePanel(page1)).toBeVisible();
    await expect(chatPanel(page1), 'Открытие участников закрывает чат').toBeHidden();
    await closePeoplePanel(page1);
    await expect(chatPanel(page1)).toBeHidden();
    await openCallChat(page1);
    await closeCallChat(page1);
    await expectCallActive(page1);
  });

  // ═══════════════════════════════════════════════════════════════════════
  // Участники и действия организатора
  // ═══════════════════════════════════════════════════════════════════════

  test('Панель "Участники": состав, организатор, копирование ссылки на комнату', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    const link = `${new URL(page1.url()).origin}/#/room/${ROOM_KEYS[1]}`;

    await test.step('У организатора (звонящего)', async () => {
      const panel = await openPeoplePanel(page1);
      await expect(panel.locator('.vc-pp-head')).toContainText('Участники (2)');
      const self = peopleRow(page1, F1);
      await expect(self.locator('.vc-pp-tag').filter({ hasText: /^вы$/ })).toBeVisible();
      await expect(self.locator('.vc-pp-tag').filter({ hasText: /^организатор$/ })).toBeVisible();
      await expect(self.locator('svg:has(> title:text-is("Организатор звонка"))')).toBeVisible();
      await expect(self.locator('button[title="Действия организатора"]'), 'Меню действий над собой не показывается').toHaveCount(0);
      await expect(peopleRow(page1, F2).locator('button[title="Действия организатора"]')).toBeVisible();
      await expect(panel.locator('.vc-pp-section').filter({ hasText: 'Просят войти' })).toHaveCount(0);
    });

    await test.step('Ссылка на комнату - личная комната звонящего', async () => {
      const linkBtn = peoplePanel(page1).locator('.vc-pp-link');
      await expect(linkBtn).toContainText('Скопировать ссылку на комнату');
      await expect(linkBtn).toHaveAttribute('title', link);
      await page1.bringToFront();
      await linkBtn.click();
      await expectCallNotice(page1, /^Ссылка на комнату скопирована$/);
      const clip = await page1.evaluate(() => navigator.clipboard.readText()).catch(() => null);
      if (clip !== null) {
        expect(clip, 'В буфер обмена скопирована ссылка на комнату').toBe(link);
      }
    });

    await test.step('У участника (не организатора)', async () => {
      const panel = await openPeoplePanel(page2);
      await expect(panel.locator('.vc-pp-head')).toContainText('Участники (2)');
      await expect(panel.locator('button[title="Действия организатора"]'), 'Не организатору меню действий недоступно').toHaveCount(0);
      await expect(peopleRow(page2, F1).locator('.vc-pp-tag').filter({ hasText: /^организатор$/ })).toBeVisible();
      await expect(peopleRow(page2, F2).locator('.vc-pp-tag').filter({ hasText: /^вы$/ })).toBeVisible();
    });
  });

  test('Организатор выключает и включает микрофон участника', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    // пункт "Выключить микрофон" появляется, когда звук участника уже принимается
    await expectRemoteAudio(page1, F2);

    await test.step('Выключить микрофон участника', async () => {
      await organizerAction(page1, F2, /^Выключить микрофон$/);
      await expectCallNotice(page2, new RegExp(`^${esc(F1)} выключил\\(а\\) ваш микрофон$`));
      await expect(controlButton(page2, 'Включить микрофон')).toBeVisible();
      await expectRemoteMutedBadge(page1, F2, true);
    });

    await test.step('В меню организатора теперь "Включить микрофон"', async () => {
      const menu = await openOrganizerMenu(page1, F2);
      await expect(menu.locator('.dropdown-item').filter({ hasText: /^Включить микрофон$/ })).toBeVisible();
      await expect(menu.locator('.dropdown-item').filter({ hasText: /^Выключить микрофон$/ })).toHaveCount(0);
      await closeOrganizerMenu(page1, F2);
    });

    await test.step('Включить микрофон участника', async () => {
      await organizerAction(page1, F2, /^Включить микрофон$/);
      await expectCallNotice(page2, new RegExp(`^${esc(F1)} включил\\(а\\) ваш микрофон$`));
      await expect(controlButton(page2, 'Выключить микрофон')).toBeVisible();
      await expectRemoteMutedBadge(page1, F2, false);
    });

    await test.step('Микрофон, выключенный самим участником, организатор включить не может', async () => {
      await setMic(page2, false);
      await expectRemoteMutedBadge(page1, F2, true);
      const menu = await openOrganizerMenu(page1, F2);
      await expect(menu.locator('.dropdown-item.disabled').filter({ hasText: 'Микрофон выключен участником' })).toBeVisible();
      await expect(menu.locator('.dropdown-item').filter({ hasText: /^Включить микрофон$/ })).toHaveCount(0);
      await closeOrganizerMenu(page1, F2);
    });
  });

  test('Организатор выключает и включает видео участника', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'video', acceptWithVideo: true });
    await expectRemoteVideo(page1, F2);

    await test.step('Выключить видео участника', async () => {
      await organizerAction(page1, F2, /^Выключить видео$/);
      await expectCallNotice(page2, new RegExp(`^${esc(F1)} выключил\\(а\\) ваше видео$`));
      await expect(controlButton(page2, 'Включить камеру')).toBeVisible({ timeout: 15_000 });
      await expectRemoteNoVideo(page1, F2);
    });

    await test.step('Включить видео участника', async () => {
      const menu = await openOrganizerMenu(page1, F2);
      await expect(menu.locator('.dropdown-item').filter({ hasText: /^Выключить видео$/ })).toHaveCount(0);
      await closeOrganizerMenu(page1, F2);
      await organizerAction(page1, F2, /^Включить видео$/);
      await expectCallNotice(page2, new RegExp(`^${esc(F1)} включил\\(а\\) ваше видео$`));
      await expect(controlButton(page2, 'Выключить камеру')).toBeVisible({ timeout: 15_000 });
      await expectRemoteVideo(page1, F2);
    });

    await test.step('Видео, выключенное самим участником, организатор включить не может', async () => {
      await setCamera(page2, false);
      await expectRemoteNoVideo(page1, F2);
      const menu = await openOrganizerMenu(page1, F2);
      await expect(menu.locator('.dropdown-item.disabled').filter({ hasText: 'Видео выключено участником' })).toBeVisible();
      await expect(menu.locator('.dropdown-item').filter({ hasText: /^Включить видео$/ })).toHaveCount(0);
      await closeOrganizerMenu(page1, F2);
    });
  });

  test('Передача роли организатора; владельца комнаты исключить нельзя', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });

    await test.step('Сделать участника организатором (с подтверждением)', async () => {
      await organizerAction(page1, F2, 'Сделать организатором');
      await expectDialog(page1, new RegExp(`Сделать ${esc(F2)} организатором звонка\\?`));
      await expectCallNotice(page2, /^Вы стали организатором звонка$/);
      await expectCallNotice(page1, new RegExp(`^Организатор звонка: ${esc(F2)}$`));
    });

    await test.step('У прежнего организатора: роль у участника, меню действий нет', async () => {
      await openPeoplePanel(page1);
      await expect(peopleRow(page1, F2).locator('.vc-pp-tag').filter({ hasText: /^организатор$/ })).toBeVisible();
      await expect(peopleRow(page1, F1).locator('.vc-pp-tag').filter({ hasText: /^владелец комнаты$/ })).toBeVisible();
      await expect(peoplePanel(page1).locator('button[title="Действия организатора"]')).toHaveCount(0);
    });

    await test.step('Новый организатор: у владельца комнаты нет пунктов исключения', async () => {
      const menu = await openOrganizerMenu(page2, F1);
      await expect(menu.locator('.dropdown-item').filter({ hasText: 'Сделать организатором' })).toBeVisible();
      await expect(menu.locator('.dropdown-header').filter({ hasText: 'Исключить из звонка' })).toHaveCount(0);
      await expect(menu.locator('.dropdown-item').filter({ hasText: /запретом входа/ })).toHaveCount(0);
      await closeOrganizerMenu(page2, F1);
    });
  });

  test('Исключение единственного собеседника завершает звонок', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    await organizerAction(page1, F2, 'Без запрета входа');
    await expectDialog(page1, new RegExp(`Исключить ${esc(F2)} из звонка\\?`));
    await test.step('Исключённый: звонок закрыт, сообщение без запрета входа', async () => {
      await expectNoCall(page2);
      await expectCallNotice(page2, /^Организатор исключил вас из звонка$/);
    });
    await test.step('Организатор остался один - звонок завершён', async () => {
      await expectNoCall(page1);
      await expectCallNotice(page1, /^Звонок завершён$/);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // Приглашение в идущий звонок и групповые звонки
  // ═══════════════════════════════════════════════════════════════════════

  test('Приглашение третьего кнопкой "+": вызов, вход, история текстового чата', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    const msgBefore = `До приглашения ${Date.now()}`;
    await sendCallChat(page1, msgBefore);
    await closeCallChat(page1);

    await test.step('У контакта-собеседника - "Уже в звонке", у остальных "+"', async () => {
      await minimizeCall(page1);
      await goToContacts(page1);
      await expect(contactRow(page1, F2).locator('span[title="Уже в звонке"]')).toBeVisible();
    });

    await test.step('Пригласить User3', async () => {
      await inviteToCallFromContacts(page1, F3);
      await expectCallNotice(page1, new RegExp(`^Приглашение отправлено: ${esc(F3)}$`));
      await expectIncomingCall(page3, { from: F1, kind: 'audio', invite: true });
      await expect(contactRow(page1, F3).locator('span[title="Идёт вызов"]')).toBeAttached();
    });

    await test.step('У организатора приглашённый в разделе "Вызываются"', async () => {
      const panel = await openPeoplePanel(page1);
      await expect(panel.locator('.vc-pp-section').filter({ hasText: 'Вызываются' })).toBeVisible();
      await expect(peopleRow(page1, F3).locator('.vc-pp-ringing')).toHaveText('вызов...');
      // inviteToCallFromContacts разворачивает окно звонка — сворачиваем его для проверки компактной раскладки.
      await minimizeCall(page1);
      await expectCompactControls(page1);
      const panelLayout=await callOverlay(page1).evaluate(overlay=>{
        const o=overlay.getBoundingClientRect();
        const p=overlay.querySelector('.vc-people:not(.vc-chat)')?.getBoundingClientRect();
        const c=overlay.querySelector('.vc-controls')?.getBoundingClientRect();
        if ((!p) || (!c)) {
          return null;
        }
        return {
          insideTop:p.top>=o.top-1,
          gapToControls:c.top-p.bottom
        };
      });
      expect(panelLayout).not.toBeNull();
      expect(panelLayout!.insideTop,'Панель участников не выходит за верх свёрнутого окна').toBe(true);
      expect(panelLayout!.gapToControls,'Панель участников заканчивается прямо над панелью кнопок').toBeGreaterThanOrEqual(-1);
      expect(panelLayout!.gapToControls).toBeLessThanOrEqual(4);
    });

    await test.step('User3 принимает приглашение - разговор втроём', async () => {
      await acceptCall(page3);
      await expectCallActive(page3);
      await waitMediaReady(page3);
      await expect(remoteTiles(page3)).toHaveCount(2, { timeout: 20_000 });
      await expectRemoteAudio(page3, F1);
      await expectRemoteAudio(page3, F2);
      await expect(remoteTiles(page1)).toHaveCount(2, { timeout: 20_000 });
      await expectRemoteAudio(page1, F3);
      await expectRemoteAudio(page2, F3);
      await expect(callTitle(page1)).toHaveText(new RegExp(`^Аудиозвонок: (${esc(F2)}, ${esc(F3)}|${esc(F3)}, ${esc(F2)})$`));
      await expect(peoplePanel(page1).locator('.vc-pp-head')).toContainText('Участники (3)');
    });

    await test.step('Вошедший позже видит историю текстового чата', async () => {
      await openCallChat(page3);
      const m = callChatMessage(page3, msgBefore);
      await expect(m).toBeVisible({ timeout: 15_000 });
      await expect(m.locator('.vc-chat-meta b')).toHaveText(F1);
    });

    await test.step('В свёрнутом групповом аудиозвонке две плитки, аватары 64px и кнопки не перекрываются', async () => {
      await closePeoplePanel(page1);
      await expectCompactControls(page1);
      const gridLayout=await callOverlay(page1).evaluate(overlay=>{
        const c=overlay.querySelector('.vc-controls')?.getBoundingClientRect();
        const tiles=Array.from(overlay.querySelectorAll('.vc-grid .vc-tile:not(.vc-tile-local)'));
        if ((!c) || (tiles.length!==2)) {
          return null;
        }
        const boxes=tiles.map(t=>t.getBoundingClientRect());
        const avatars=tiles.map(t=>t.querySelector('.vc-avatar')?.getBoundingClientRect());
        return {
          sameRow:(Math.abs(boxes[0].top-boxes[1].top)<=2) && (boxes[0].right<=boxes[1].left+1),
          aboveControls:boxes.every(b=>b.bottom<=c.top+1),
          compactAvatars:avatars.every((a,i)=>(!!a) && (Math.abs(a.width-64)<=1) && (Math.abs(a.height-64)<=1) &&
            (a.left>=boxes[i].left) && (a.right<=boxes[i].right) && (a.top>=boxes[i].top) && (a.bottom<=boxes[i].bottom))
        };
      });
      expect(gridLayout).toEqual({sameRow:true,aboveControls:true,compactAvatars:true});
    });
  });

  test('Организатор отменяет вызов приглашённого', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    await inviteToCallFromContacts(page1, F3);
    await expectIncomingCall(page3, { from: F1, kind: 'audio', invite: true });
    await openPeoplePanel(page1);
    await peopleRow(page1, F3).locator('button[title="Отменить вызов"]').click();

    await test.step('У приглашённого вызов прекращается', async () => {
      await expectNoCall(page3);
      await expectCallNotice(page3, /^Организатор исключил вас из звонка/);
    });

    await test.step('Разговор вдвоём продолжается', async () => {
      await expect(peopleRow(page1, F3)).toHaveCount(0);
      await expectCallActive(page1);
      await expectCallActive(page2);
      await expectRemoteAudio(page1, F2);
      await expectRemoteAudio(page2, F1);
    });
  });

  test('Исключение с запретом до конца звонка: повторное приглашение и вход по ссылке запрещены', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    await inviteToCallFromContacts(page1, F3);
    await acceptCall(page3);
    await waitMediaReady(page3);
    await expect(remoteTiles(page1)).toHaveCount(2, { timeout: 20_000 });

    await test.step('Организатор исключает User3 до конца звонка', async () => {
      await organizerAction(page1, F3, 'С запретом входа до конца звонка');
      await expectDialog(page1, new RegExp(`Исключить ${esc(F3)} из звонка и запретить вход до конца звонка\\?`));
      await expectNoCall(page3);
      await expectCallNotice(page3, /^Организатор исключил вас из звонка\. Вход запрещён до окончания звонка\.$/);
      await expectCallNotice(page1, new RegExp(`^${esc(F3)} исключён\\(а\\) из звонка$`));
      await expectCallNotice(page2, new RegExp(`^${esc(F3)} исключён\\(а\\) из звонка$`));
      await expect(remoteTile(page1, F3)).toHaveCount(0, { timeout: 15_000 });
      await expect(remoteTile(page2, F3)).toHaveCount(0, { timeout: 15_000 });
      await expectCallActive(page1);
      await expectCallActive(page2);
      expect(await redisKeyExists(`roomBanC_${ROOM_KEYS[1]}_${IDS[3]}`), 'Блокировка "до конца звонка" в redis').toBe(true);
    });

    await test.step('Участник (не организатор) не может пригласить исключённого', async () => {
      await clearCallNotices(page2);
      await inviteToCallFromContacts(page2, F3);
      await expectCallNotice(page2, /^Организатор запретил вход в звонок этим пользователям$/);
      await expect(incomingWindow(page3)).toBeHidden();
    });

    await test.step('Исключённый не может войти по ссылке на комнату', async () => {
      await openRoomLink(page3, ROOM_KEYS[1]!);
      await expectCallNotice(page3, /^Организатор запретил вам вход в эту комнату до окончания звонка$/);
      await expectNoCall(page3);
    });

    await test.step('После завершения звонка блокировка снимается', async () => {
      await hangup(page1);
      await expectNoCall(page2);
      await expect
        .poll(() => redisKeyExists(`roomBanC_${ROOM_KEYS[1]}_${IDS[3]}`), { timeout: 15_000 })
        .toBe(false);
    });
  });

  test('Групповой звонок: вызов участников группы, отказ одного, завершение', async () => {
    await startCallFromContacts(page1, GROUP_NAME, 'audio');

    await test.step('Окно исходящего группового вызова', async () => {
      await expect(callTitle(page1)).toHaveText(`Аудиозвонок: ${GROUP_NAME}`);
      await expect(waitingTile(page1)).toHaveText(new RegExp(`^Вызов: (${esc(F2)}, ${esc(F3)}|${esc(F3)}, ${esc(F2)})$`));
    });

    await test.step('Входящий у обоих участников группы', async () => {
      await expectIncomingCall(page2, { from: F1, kind: 'audio', groupName: GROUP_NAME });
      await expectIncomingCall(page3, { from: F1, kind: 'audio', groupName: GROUP_NAME });
    });

    await test.step('User2 отвечает, User3 отклоняет - звонок продолжается', async () => {
      await acceptCall(page2);
      await expectCallActive(page1);
      await rejectCall(page3);
      await expectCallNotice(page1, new RegExp(`^${esc(F3)} отклонил\\(а\\) звонок$`));
      await expectCallNotice(page2, new RegExp(`^${esc(F3)} отклонил\\(а\\) звонок$`));
      await waitMediaReady(page1);
      await waitMediaReady(page2);
      await expectRemoteAudio(page1, F2);
      await expectRemoteAudio(page2, F1);
      await expect(callTitle(page2)).toHaveText(`Аудиозвонок: ${GROUP_NAME}`);
      await expectNoCall(page3);
    });

    await test.step('Звонящий уходит - у оставшегося одного звонок завершается', async () => {
      await hangup(page1);
      await expectNoCall(page2);
      await expectCallNotice(page2, /^Звонок завершён$/);
    });
  });

  test('Групповой звонок: при выходе организатора роль переходит участнику', async () => {
    await startCallFromContacts(page1, GROUP_NAME, 'audio');
    await acceptCall(page2);
    await expectCallActive(page1);
    await waitMediaReady(page2);
    await acceptCall(page3);
    await waitMediaReady(page3);
    await expect(remoteTiles(page1)).toHaveCount(2, { timeout: 20_000 });

    await hangup(page1);

    await test.step('Роль организатора у вошедшего раньше (User2)', async () => {
      await expectCallNotice(page2, /^Вы стали организатором звонка$/);
      await expectCallNotice(page3, new RegExp(`^Организатор звонка: ${esc(F2)}$`));
    });

    await test.step('Звонок продолжается вдвоём', async () => {
      await expectCallActive(page2);
      await expectCallActive(page3);
      await expect(remoteTile(page2, F1)).toHaveCount(0, { timeout: 15_000 });
      await expectRemoteAudio(page2, F3);
      await expectRemoteAudio(page3, F2);
      const panel = await openPeoplePanel(page2);
      await expect(panel.locator('.vc-pp-head')).toContainText('Участники (2)');
      await expect(peopleRow(page2, F3).locator('button[title="Действия организатора"]')).toBeVisible();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // Особые ситуации: занят, несколько устройств, не в сети, обрыв связи
  // ═══════════════════════════════════════════════════════════════════════

  test('Абонент занят другим звонком', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    // окно вызова у User3 может закрыться почти сразу (занятый клиент отклоняет автоматически)
    await clickCallButton(page3, F2, 'audio');

    await test.step('У занятого абонента входящее окно не появляется, разговор не прерывается', async () => {
      await page2.waitForTimeout(3_000);
      await expect(incomingWindow(page2)).toBeHidden();
      await expectCallActive(page2);
      await expectRemoteAudio(page2, F1);
    });

    await test.step('Звонящему сообщается о занятости', async () => {
      await expectNoCall(page3);
      // занятый клиент отклоняет вызов автоматически, остановка может прийти раньше ответа на callStart
      await expectCallNotice(page3, /^Абонент занят другим звонком$/);
      await expectNoCallNotice(page3, /Ошибка звонка|отклонил/, 0);
      expect(getDialogs(page3), 'Без диалогов об ошибках').toEqual([]);
    });

    await test.step('Исходный разговор продолжается', async () => {
      await expectCallActive(page1);
      await expectRemoteAudio(page1, F2);
    });
  });

  test('Ответ на другом устройстве: второе устройство перестаёт звонить', async () => {
    const page2b = await openSecondDevice(env.browser, 2, USERS[2]);
    try {
      await startCallFromContacts(page1, F2, 'audio');
      await expectIncomingCall(page2, { from: F1, kind: 'audio' });
      await expectIncomingCall(page2b, { from: F1, kind: 'audio' });
      await acceptCall(page2);
      await expectNoCall(page2b);
      await expectCallNotice(page2b, /^Звонок принят на другом устройстве$/);
      await expectCallActive(page1);
      await waitMediaReady(page2);
      await expectRemoteAudio(page1, F2);
    } finally {
      await page2b.context().close().catch(() => {});
    }
  });

  test('Отклонение на другом устройстве: второе устройство перестаёт звонить', async () => {
    const page2b = await openSecondDevice(env.browser, 2, USERS[2]);
    try {
      await startCallFromContacts(page1, F2, 'audio');
      await expectIncomingCall(page2, { from: F1, kind: 'audio' });
      await expectIncomingCall(page2b, { from: F1, kind: 'audio' });
      await rejectCall(page2);
      await expectNoCall(page2b);
      await expectCallNotice(page2b, /^Звонок отклонён на другом устройстве$/);
      await expectNoCall(page1);
      await expectCallNotice(page1, /^Абонент отклонил звонок$/);
    } finally {
      await page2b.context().close().catch(() => {});
    }
  });

  test('Две вкладки одного браузера: входящий звонок и закрытие второй вкладки', async () => {
    // обе вкладки входят с одним keyAuth из localStorage
    const page2b = await openSecondTab(context2, USERS[2]);
    try {
      await test.step('При двух открытых вкладках звонок приходит в каждую', async () => {
        await startCallFromContacts(page1, F2, 'audio');
        await expect
          .poll(async () => (await incomingWindow(page2).isVisible()) || (await incomingWindow(page2b).isVisible()), {
            message: 'Входящий звонок должен прийти хотя бы в одну вкладку',
            timeout: 20_000,
          })
          .toBe(true);
        await expect(incomingWindow(page2), 'Входящий звонок должен показываться и в первой вкладке').toBeVisible({ timeout: 5_000 });
        await expect(incomingWindow(page2b), 'Входящий звонок должен показываться и во второй вкладке').toBeVisible({ timeout: 5_000 });
        await hangup(page1);
        await expectNoCall(page2);
        await expectNoCall(page2b);
      });
    } finally {
      await page2b.close().catch(() => {});
    }

    await test.step('Вторую вкладку закрыли - первая продолжает принимать звонки', async () => {
      await page2.waitForTimeout(2_000);
      clearDialogs(page1);
      await clickCallButton(page1, F2, 'audio');
      const offline = () => getDialogs(page1).filter((m) => /не в сети/.test(m));
      await expect
        .poll(async () => (await incomingWindow(page2).isVisible()) || (offline().length > 0), { timeout: 20_000 })
        .toBe(true);
      expect(
        offline(),
        'После закрытия второй вкладки сервер не должен считать пользователя не в сети ' +
        '(закрытие соединения удаляет привязку общего keyAuth, которой пользуется и первая вкладка)'
      ).toEqual([]);
      await expectIncomingCall(page2, { from: F1, kind: 'audio' });
      await rejectCall(page2);
      await expectNoCall(page1);
    });
  });

  test('Звонок пользователю не в сети', async () => {
    await logOut(page3);
    await clickCallButton(page1, F3, 'audio');
    await expectDialog(page1, /Пользователи не в сети/);
    await expectNoCall(page1);
  });

  test('Обрыв связи у собеседника (перезагрузка вкладки) завершает звонок', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    await page2.reload();
    await test.step('У второго участника звонок завершается', async () => {
      await expectNoCall(page1);
      await expectCallNotice(page1, /^Звонок завершён$/);
    });
    await test.step('После перезагрузки окна звонка нет', async () => {
      await expect(page2.locator('.pro-sidebar, #user').first()).toBeVisible({ timeout: 20_000 });
      await expectNoCall(page2);
    });
  });

  test('Выход из системы во время звонка (окно свёрнуто) завершает звонок', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    await minimizeCall(page2);
    await logOut(page2);
    await expectNoCall(page1);
    await expectCallNotice(page1, /^Звонок завершён$/);
  });

  test('Входящий звонок в неактивной вкладке: push-уведомление', async () => {
    const blank = await blurPage(page2, context2);
    try {
      await clearImitatedPushes(page2);
      await startCallFromContacts(page1, F2, 'video');
      await expectImitatedPush(page2, /^Входящий видеозвонок$/, new RegExp(`^${esc(F1)}$`));
    } finally {
      await focusPage(page2, blank);
    }
    await expectIncomingCall(page2, { from: F1, kind: 'video' });
    await rejectCall(page2);
    await expectCallNotice(page1, /^Абонент отклонил звонок$/);
  });

  test('Нет ответа: вызов прекращается по таймауту', async () => {
    test.setTimeout(180_000);
    await startCallFromContacts(page1, F2, 'audio');
    await expectIncomingCall(page2, { from: F1, kind: 'audio' });
    await expect(callStatus(page1)).toHaveText('Вызов...');
    // таймаут ответа на сервере - 60 секунд (callNoAnswerTimeout)
    await expectCallNotice(page1, /^Абонент не отвечает$/, 90_000);
    await expectNoCall(page1);
    await expectNoCall(page2);
  });

  test('Повторный звонок сразу после завершения (ключ комнаты переиспользуется)', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    await hangup(page1);
    await expectNoCall(page2);
    await clearCallNotices(page1);
    await clearCallNotices(page2);

    await test.step('Новый звонок с тем же ключом комнаты', async () => {
      await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
      await expectRemoteAudio(page1, F2);
      await expectRemoteAudio(page2, F1);
      await expect(remoteTiles(page1)).toHaveCount(1);
    });

    await test.step('Отложенная очистка прошлого звонка (15 с) не трогает новый', async () => {
      await page1.waitForTimeout(17_000);
      await expectCallActive(page1);
      await expectCallActive(page2);
      await expect(remoteTiles(page1)).toHaveCount(1);
      await expect(remoteTiles(page2)).toHaveCount(1);
      await expectRemoteAudio(page1, F2);
      await expectRemoteAudio(page2, F1);
      // уведомления здесь не проверяются: "Звонок завершён" прошлого звонка ещё показывается (4 с)
      // и при смене окна (входящий/разговор) перемонтируется - регистратор видит его повторно
    });
  });

  test('Вход по ссылке на комнату во время другого звонка', async () => {
    await establishCall(page1, page2, { calleeName: F2, callerName: F1, kind: 'audio' });
    await openRoomLink(page2, ROOM_KEYS[3]!);
    await expectCallNotice(page2, /^Уже идёт звонок\. Завершите его, чтобы войти в комнату по ссылке$/);
    await expectCallActive(page2);
    await expectCallActive(page1);
    await expectRemoteAudio(page1, F2);
  });

  // ═══════════════════════════════════════════════════════════════════════
  // Личная комната (#/room/<ключ>)
  // ═══════════════════════════════════════════════════════════════════════

  test('Личная комната: недействительная ссылка', async () => {
    for (const badKey of ['AAAAAAAAAAAAAAAAAAAAAA', 'abc']) {
      await test.step(`Ключ "${badKey}"`, async () => {
        await clearCallNotices(page2);
        await openRoomLink(page2, badKey);
        await expectCallNotice(page2, /^Ссылка на комнату недействительна или устарела$/);
        await expectNoCall(page2);
        // после обработки ссылки - возврат к контактам
        await expect(page2).toHaveURL(/#\/?videochatgen$/);
      });
    }
  });

  test('Личная комната: вход, пока владельца нет в комнате', async () => {
    await openRoomLink(page2, ROOM_KEYS[1]!);
    await expectCallNotice(page2, /^Организатора сейчас нет в комнате\. Попробуйте позже$/);
    await expectNoCall(page2);
  });

  test('Личная комната: владелец открывает, гость просит вход, организатор принимает', async () => {
    await test.step('Владелец открывает свою комнату', async () => {
      await openRoomLink(page1, ROOM_KEYS[1]!);
      await expect(callTitle(page1)).toHaveText(`Видеозвонок: Комната: ${F1}`, { timeout: 15_000 });
      await expectCallActive(page1);
      await waitMediaReady(page1);
      await expect(waitingTile(page1)).toHaveText('Ожидание участников. Ссылку на комнату можно скопировать в панели «Участники»');
      await expect(page1).toHaveURL(/#\/?videochatgen$/);
      const panel = await openPeoplePanel(page1);
      await expect(panel.locator('.vc-pp-head')).toContainText('Участники (1)');
      await closePeoplePanel(page1);
    });

    await test.step('Гость отправляет запрос на вход', async () => {
      await openRoomLink(page2, ROOM_KEYS[1]!);
      const win = incomingWindow(page2);
      await expect(win).toBeVisible({ timeout: 15_000 });
      await expect(win).toContainText('Ожидание разрешения организатора на вход...');
      await expect(win).toContainText(`Комната: ${F1}`);
      await expect(win.locator('button[title="Отменить запрос"]')).toBeVisible();
    });

    await test.step('Организатор видит запрос: всплывающее окно, счётчик, раздел "Просят войти"', async () => {
      await expect(joinRequest(page1, F2)).toContainText('просит разрешения войти в звонок', { timeout: 15_000 });
      await expect(peopleButton(page1).locator('.vc-badge')).toHaveText('1');
      await openPeoplePanel(page1);
      await expect(peoplePanel(page1).locator('.vc-pp-section').filter({ hasText: 'Просят войти' })).toBeVisible();
      await expect(peopleRow(page1, F2).locator('button', { hasText: 'Принять' })).toBeVisible();
    });

    await test.step('Организатор принимает запрос', async () => {
      await joinRequest(page1, F2).locator('button', { hasText: 'Принять' }).click();
      await expectCallNotice(page2, /^Организатор разрешил вход$/);
      await expect(incomingWindow(page2)).toBeHidden();
      await expectCallActive(page2);
      await waitMediaReady(page2);
      await expect(joinRequest(page1, F2)).toHaveCount(0);
      await expect(peopleButton(page1).locator('.vc-badge')).toHaveCount(0);
      await expect(peoplePanel(page1).locator('.vc-pp-head')).toContainText('Участники (2)');
      await expectRemoteVideo(page1, F2);
      await expectRemoteVideo(page2, F1);
      await expectRemoteAudio(page1, F2);
      await expectRemoteAudio(page2, F1);
    });
  });

  test('Личная комната: организатор отклоняет запрос на вход', async () => {
    await openRoomLink(page1, ROOM_KEYS[1]!);
    await waitMediaReady(page1);
    await openRoomLink(page2, ROOM_KEYS[1]!);
    await expect(joinRequest(page1, F2)).toBeVisible({ timeout: 15_000 });
    await openPeoplePanel(page1);
    await peopleRow(page1, F2).locator('button', { hasText: 'Отклонить' }).click();
    await expectNoCall(page2);
    await expectCallNotice(page2, /^Организатор отклонил ваш запрос на вход$/);
    await expect(joinRequest(page1, F2)).toHaveCount(0);
    await expect(peopleButton(page1).locator('.vc-badge')).toHaveCount(0);
    await expectCallActive(page1);
  });

  test('Личная комната: гость отменяет свой запрос', async () => {
    await openRoomLink(page1, ROOM_KEYS[1]!);
    await waitMediaReady(page1);
    await openRoomLink(page2, ROOM_KEYS[1]!);
    await expect(joinRequest(page1, F2)).toBeVisible({ timeout: 15_000 });
    await incomingWindow(page2).locator('button[title="Отменить запрос"]').click();
    await expectNoCall(page2);
    await expect(joinRequest(page1, F2), 'Отменённый запрос пропадает у организатора').toHaveCount(0, { timeout: 15_000 });
    await expect(peopleButton(page1).locator('.vc-badge')).toHaveCount(0);
  });

  test('Личная комната: живёт без гостя, гость возвращается сразу, при выходе владельца роль у гостя', async () => {
    await openRoomLink(page1, ROOM_KEYS[1]!);
    await waitMediaReady(page1);
    await openRoomLink(page2, ROOM_KEYS[1]!);
    await joinRequest(page1, F2).locator('button', { hasText: 'Принять' }).click();
    await waitMediaReady(page2);
    await expectRemoteAudio(page1, F2);

    await test.step('Гость выходит - комната владельца остаётся открытой', async () => {
      await hangup(page2);
      await expect(remoteTile(page1, F2)).toHaveCount(0, { timeout: 15_000 });
      await expectCallActive(page1);
      await expect(waitingTile(page1)).toContainText('Ожидание участников');
    });

    await test.step('Гость возвращается без повторного одобрения', async () => {
      await openRoomLink(page2, ROOM_KEYS[1]!);
      await expectCallActive(page2);
      await expect(joinRequest(page1, F2)).toHaveCount(0);
      await waitMediaReady(page2);
      await expectRemoteAudio(page1, F2);
    });

    await test.step('Владелец выходит - гость остаётся и становится организатором', async () => {
      await hangup(page1);
      await expectCallNotice(page2, /^Вы стали организатором звонка$/);
      await expectCallActive(page2);
      await expect(remoteTile(page2, F1)).toHaveCount(0, { timeout: 15_000 });
    });

    await test.step('Владелец снова входит в свою комнату без одобрения', async () => {
      await openRoomLink(page1, ROOM_KEYS[1]!);
      await expectCallActive(page1);
      await waitMediaReady(page1);
      await expectRemoteAudio(page1, F2);
      await expectRemoteAudio(page2, F1);
    });
  });

  test('Личная комната: обрыв связи владельца (перезагрузка) и возвращение в комнату', async () => {
    await openRoomLink(page1, ROOM_KEYS[1]!);
    await waitMediaReady(page1);
    await openRoomLink(page2, ROOM_KEYS[1]!);
    await joinRequest(page1, F2).locator('button', { hasText: 'Принять' }).click();
    await waitMediaReady(page2);
    await expectRemoteAudio(page2, F1);

    await test.step('Владелец перезагружает вкладку - сервер выводит его из звонка', async () => {
      await page1.reload();
      await expect(page1.locator('.pro-sidebar')).toBeVisible({ timeout: 20_000 });
      await expectNoCall(page1);
      await expectCallNotice(page2, /^Вы стали организатором звонка$/);
      await expect(remoteTile(page2, F1)).toHaveCount(0, { timeout: 15_000 });
      await expectCallActive(page2);
    });

    await test.step('Владелец снова входит в свою комнату: медиа подключается, участники видят друг друга', async () => {
      // раньше после обрыва в комнате оставалась запись прежнего соединения - вход зависал, а backend_l1 падал
      await openRoomLink(page1, ROOM_KEYS[1]!);
      await expectCallActive(page1);
      await waitMediaReady(page1);
      await expectRemoteAudio(page1, F2);
      await expectRemoteAudio(page2, F1);
      await expect(remoteTiles(page1)).toHaveCount(1);
      await expect(remoteTiles(page2)).toHaveCount(1);
    });
  });

  test('Личная комната: исключение с запретом на час и навсегда', async () => {
    await openRoomLink(page1, ROOM_KEYS[1]!);
    await waitMediaReady(page1);

    await test.step('Исключение гостя с запретом на час', async () => {
      await openRoomLink(page2, ROOM_KEYS[1]!);
      await joinRequest(page1, F2).locator('button', { hasText: 'Принять' }).click();
      await waitMediaReady(page2);
      await organizerAction(page1, F2, 'С запретом входа на 1 час');
      await expectNoCall(page2);
      await expectCallNotice(page2, /^Организатор исключил вас из звонка\. Вход в комнату запрещён на час\.$/);
      await expectCallActive(page1);
      expect(await redisKeyExists(`roomBanH_${IDS[1]}_${IDS[2]}`), 'Блокировка "на час" в redis').toBe(true);
      await openRoomLink(page2, ROOM_KEYS[1]!);
      await expectCallNotice(page2, /^Организатор запретил вам вход в эту комнату на час$/);
      await expectNoCall(page2);
    });

    await test.step('Исключение гостя навсегда', async () => {
      await openRoomLink(page3, ROOM_KEYS[1]!);
      await joinRequest(page1, F3).locator('button', { hasText: 'Принять' }).click();
      await waitMediaReady(page3);
      await organizerAction(page1, F3, 'С запретом входа навсегда');
      await expectDialog(page1, new RegExp(`Исключить ${esc(F3)} из звонка и запретить вход в комнату навсегда\\?`));
      await expectNoCall(page3);
      await expectCallNotice(page3, /^Организатор исключил вас из звонка\. Вход в комнату запрещён\.$/);
      await expect
        .poll(async () => Number((await getRoomBanRow(IDS[1]!, IDS[3]!))?.creator_id ?? 0), {
          message: 'Постоянная блокировка в chat_room_bans (кто заблокировал - организатор)',
          timeout: 10_000,
        })
        .toBe(IDS[1]);
      await openRoomLink(page3, ROOM_KEYS[1]!);
      await expectCallNotice(page3, /^Организатор запретил вам вход в эту комнату$/);
    });

    await test.step('Постоянная блокировка действует и в новом звонке', async () => {
      await hangup(page1);
      await openRoomLink(page1, ROOM_KEYS[1]!);
      await waitMediaReady(page1);
      await clearCallNotices(page3);
      await openRoomLink(page3, ROOM_KEYS[1]!);
      await expectCallNotice(page3, /^Организатор запретил вам вход в эту комнату$/);
      await expectNoCall(page3);
    });
  });
});
