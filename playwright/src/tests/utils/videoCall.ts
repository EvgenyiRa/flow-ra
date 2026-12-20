import { Page, Browser, BrowserContext, Locator, expect, test } from '@playwright/test';
import query from '../../db_apis/query';
import redis from '../../services/redis';
import { ensureDbConnection, ensureRedisConnection, TestUserData } from './helpers';
import { goToContacts } from './contacts';
import { openAppLoggedIn, openAppFreshLogin, createUserContext } from './testEnv';

// ═══════════════════════════════════════════════════════════════════════════
// Хелперы формы аудио/видео звонка:
// окно звонка VideoCallWindow (frontend/src/forms/VideoChat.jsx)
// и компонент разговора VideoChat (frontend/src/components/VideoChat.jsx)
// ═══════════════════════════════════════════════════════════════════════════

export type CallKind = 'audio' | 'video' | 'screen';

// подсказки (title) кнопок звонка у контакта/группы (Aside.jsx, ButtonsVideoChat)
export const CALL_BUTTON_TITLES: Record<CallKind, string> = {
  audio: 'Аудиозвонок',
  video: 'Видеозвонок (с возможностью демонстрации экрана)',
  screen: 'Звонок с демонстрацией экрана (сначала выбор экрана, без камеры)',
};

// ---------- локаторы ----------

export const callOverlay = (page: Page): Locator => page.locator('.vcw-overlay');
export const incomingWindow = (page: Page): Locator => page.locator('.vcw-incoming');
export const callTitle = (page: Page): Locator => callOverlay(page).locator('.vcw-name');
export const callStatus = (page: Page): Locator => callOverlay(page).locator('.vcw-status');
export const controlButton = (page: Page, title: string): Locator =>
  callOverlay(page).locator(`.vc-controls button[title="${title}"]`);
export const micButton = (page: Page): Locator =>
  callOverlay(page).locator('.vc-controls button[title="Выключить микрофон"], .vc-controls button[title="Включить микрофон"]');
// "Выключить камеру" | "Включить камеру" | "Включить камеру (демонстрация экрана будет остановлена)"
export const cameraButton = (page: Page): Locator => callOverlay(page).locator('.vc-controls button[title*="камеру"]');
// "Остановить демонстрацию экрана" | "Начать демонстрацию экрана..."
export const screenButton = (page: Page): Locator =>
  callOverlay(page).locator('.vc-controls button[title*="демонстрацию экрана"]');
export const hangupButton = (page: Page): Locator => controlButton(page, 'Завершить звонок');
export const peopleButton = (page: Page): Locator => controlButton(page, 'Участники');
export const chatButton = (page: Page): Locator => controlButton(page, 'Текстовый чат');
export const settingsButton = (page: Page): Locator => controlButton(page, 'Настройки микрофона и камеры');
export const peoplePanel = (page: Page): Locator => callOverlay(page).locator('.vc-people:not(.vc-chat)');
export const chatPanel = (page: Page): Locator => callOverlay(page).locator('.vc-people.vc-chat');
export const localTile = (page: Page): Locator => callOverlay(page).locator('.vc-tile-local');
// плитки собеседников (без своей и без заглушки ожидания)
export const remoteTiles = (page: Page): Locator =>
  callOverlay(page).locator('.vc-grid .vc-tile:not(.vc-tile-local):not(.vc-waiting)');
export const remoteTile = (page: Page, fio: string): Locator =>
  remoteTiles(page).filter({ has: page.locator('.vc-name', { hasText: fio }) });
export const waitingTile = (page: Page): Locator => callOverlay(page).locator('.vc-grid .vc-waiting');
export const peopleRow = (page: Page, fio: string): Locator =>
  peoplePanel(page).locator('.vc-pp-row').filter({ hasText: fio });
export const joinRequest = (page: Page, fio: string): Locator =>
  page.locator('.vcw-requests .vcw-request').filter({ hasText: fio });
export const contactRow = (page: Page, name: string): Locator =>
  page.locator('table#aside-contacts tbody tr').filter({ hasText: name }).first();
export const callChatMessage = (page: Page, text: string | RegExp): Locator =>
  chatPanel(page).locator('.vc-chat-msg').filter({ has: page.locator('.vc-chat-text', { hasText: text }) });

// ---------- запись уведомлений окна звонка (.vcw-notice живёт 4 секунды и может смениться следующим) ----------

/**
 * Внедряет во все страницы контекста запись текстов уведомлений окна звонка в window.__vcNotices.
 * Вызывать до первой навигации страниц.
 */
export async function installCallNoticeRecorder(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const w = window as any;
    if (w.__vcNoticesInstalled) {
      return;
    }
    w.__vcNoticesInstalled = true;
    w.__vcNotices = [];
    const scan = () => {
      document.querySelectorAll('.vcw-notice').forEach((el: any) => {
        const text = (el.textContent || '').trim();
        if ((text !== '') && (el.__vcLast !== text)) {
          el.__vcLast = text;
          w.__vcNotices.push({ text, time: Date.now() });
        }
      });
    };
    const start = () => {
      new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    };
    if (document.documentElement) {
      start();
    } else {
      document.addEventListener('readystatechange', start, { once: true });
    }
  });
}

/**
 * Запоминает все RTCPeerConnection страницы в window.__pcs (для чтения статистики: реальные кодеки потоков).
 * Вызывать до первой навигации страниц.
 */
export async function installPeerConnectionTracker(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const w = window as any;
    if ((w.__pcsInstalled) || (typeof w.RTCPeerConnection !== 'function')) {
      return;
    }
    w.__pcsInstalled = true;
    w.__pcs = [];
    const Orig = w.RTCPeerConnection;
    const Wrapped: any = function (...args: any[]) {
      const pc = new Orig(...args);
      w.__pcs.push(pc);
      return pc;
    };
    // instanceof и статические методы (generateCertificate) - как у оригинала
    Wrapped.prototype = Orig.prototype;
    Object.setPrototypeOf(Wrapped, Orig);
    w.RTCPeerConnection = Wrapped;
  });
}

export interface RtcCodecs {
  videoOut: string[];
  videoIn: string[];
  audioOut: string[];
  audioIn: string[];
}

/**
 * Кодеки, которыми реально идут потоки. Только активные трансиверы (закрытый продюсер/потребитель
 * не учитывается - например, старый поток VP9 после перехода комнаты на VP8): sender/receiver.getStats ->
 * outbound-rtp/inbound-rtp -> codec.mimeType.
 */
export async function getRtcCodecs(page: Page): Promise<RtcCodecs> {
  return await page.evaluate(async () => {
    const res: any = { videoOut: [] as string[], videoIn: [] as string[], audioOut: [] as string[], audioIn: [] as string[] };
    for (const pc of ((window as any).__pcs || [])) {
      if ((pc.connectionState === 'closed') || (pc.signalingState === 'closed')) {
        continue;
      }
      for (const t of pc.getTransceivers()) {
        const dir = t.currentDirection;
        if ((!dir) || (dir === 'stopped') || (dir === 'inactive')) {
          continue;
        }
        const parts: [string, any][] = [];
        if ((t.sender?.track) && (t.sender.track.readyState === 'live') && ((dir === 'sendonly') || (dir === 'sendrecv'))) {
          parts.push(['Out', t.sender]);
        }
        if ((t.receiver?.track) && ((dir === 'recvonly') || (dir === 'sendrecv'))) {
          parts.push(['In', t.receiver]);
        }
        for (const [suffix, obj] of parts) {
          const stats = await obj.getStats();
          const codecs = new Map<string, string>();
          stats.forEach((s: any) => {
            if (s.type === 'codec') {
              codecs.set(s.id, s.mimeType);
            }
          });
          stats.forEach((s: any) => {
            if ((s.codecId) && ((s.type === 'outbound-rtp') || (s.type === 'inbound-rtp'))) {
              res[`${obj.track.kind}${suffix}`]?.push(codecs.get(s.codecId) || '?');
            }
          });
        }
      }
    }
    return res;
  }).catch(() => ({ videoOut: [], videoIn: [], audioOut: [], audioIn: [] }));
}

// Используем тот же экземпляр ws.js, что и открытая страница, включая версию Vite HMR.
export async function isRtcH264Off(page: Page): Promise<boolean> {
  return await page.evaluate(`(async () => {
    const code = await (await fetch('/src/system.js', { cache: 'no-store' })).text();
    const m = code.match(/["']([^"']*\\/src\\/ws\\.js(?:\\?[^"']*)?)["']/);
    const ws = await import((m) ? m[1] : '/src/ws.js');
    if (typeof ws.api.webRtc !== 'function') throw new Error('Нет активной сессии ws.js');
    return ws.isRtcH264Off();
  })()`);
}

// Проверяем профили для обоих направлений независимо от выбора приложения.
export async function getExpectedDefaultVideoCodec(page: Page): Promise<string> {
  return await page.evaluate((h264Off) => {
    const caps = [RTCRtpSender.getCapabilities('video'), RTCRtpReceiver.getCapabilities('video')];
    for (const mime of (h264Off ? ['video/vp9', 'video/vp8'] : ['video/h264', 'video/vp9', 'video/vp8'])) {
      if (caps.every((list) => list?.codecs.some((codec) => {
        if (codec.mimeType.toLowerCase() !== mime) return false;
        const fmtp = codec.sdpFmtpLine || '';
        if (mime === 'video/h264') {
          return /packetization-mode=1/i.test(fmtp)
            && (!/profile-level-id=/i.test(fmtp) || /profile-level-id=(?:42[4-7c-f]|4d[8-9a-f]|58[c-f])0[0-9a-f]{2}/i.test(fmtp));
        }
        return (mime !== 'video/vp9') || !/profile-id=[1-9]/i.test(fmtp);
      }))) return mime;
    }
    throw new Error('Нет доступного видеокодека для проверки звонка');
  }, await isRtcH264Off(page));
}

/**
 * Все видеопотоки (исходящие и входящие) идут кодеком videoMime (по умолчанию - основной кодек окружения:
 * H.264 с резервом VP9/VP8 либо VP9/VP8 при RTC_H264_OFF=1), звук - Opus.
 * direction: какие видеопотоки должны быть (исходящие и/или входящие).
 */
export async function expectUnifiedCodecs(
  page: Page,
  direction: { videoOut?: boolean; videoIn?: boolean },
  videoMime?: string
): Promise<void> {
  const expectedVideo = (videoMime || (await getExpectedDefaultVideoCodec(page))).toLowerCase();
  const ok = (list: string[], mime: string) => (list.length > 0) && (list.every((m) => m.toLowerCase() === mime));
  const check = async () => {
    const c = await getRtcCodecs(page);
    return ((!direction.videoOut) || (ok(c.videoOut, expectedVideo)))
      && ((!direction.videoIn) || (ok(c.videoIn, expectedVideo)))
      && (c.videoOut.concat(c.videoIn).every((m) => m.toLowerCase() === expectedVideo))
      && (c.audioOut.concat(c.audioIn).every((m) => m.toLowerCase() === 'audio/opus'));
  };
  try {
    await expect.poll(check, { timeout: 20_000 }).toBe(true);
  } catch (err) {
    // в сообщении - фактические кодеки на момент ошибки
    throw new Error(`Видео должно идти в ${expectedVideo}, звук - в Opus. Фактические кодеки: ${JSON.stringify(await getRtcCodecs(page))}`);
  }
}

/**
 * Имитация браузера без указанных видеокодеков (например ['H264'] или ['H264','VP9']):
 * кодеки вырезаются из SDP (createOffer/createAnswer - по ним mediasoup-client определяет
 * возможности браузера) и из RTCRtpSender/Receiver.getCapabilities.
 * Вызывать до первой навигации страниц контекста.
 */
export async function disableVideoCodecs(context: BrowserContext, codecNames: string[]): Promise<void> {
  const names = codecNames.map((n) => n.toUpperCase());
  await context.addInitScript((blocked: string[]) => {
    const w = window as any;
    if (w.__disabledVideoCodecsInstalled) {
      return;
    }
    w.__disabledVideoCodecsInstalled = true;
    const rtpmapRe = new RegExp(`^a=rtpmap:(\\d+) (?:${blocked.join('|')})\\/`, 'i');
    const mimeRe = new RegExp(`^video\\/(?:${blocked.join('|')})$`, 'i');
    const strip = (sdp: string): string => {
      if (typeof sdp !== 'string') {
        return sdp;
      }
      const lines = sdp.split('\r\n');
      const pts = new Set<string>();
      for (const l of lines) {
        const m = l.match(rtpmapRe);
        if (m) {
          pts.add(m[1]);
        }
      }
      if (pts.size === 0) {
        return sdp;
      }
      // RTX-потоки вырезаемых кодеков (apt=<pt>)
      for (const l of lines) {
        const m = l.match(/^a=fmtp:(\d+) apt=(\d+)/);
        if ((m) && (pts.has(m[2]))) {
          pts.add(m[1]);
        }
      }
      return lines
        .filter((l) => {
          const m = l.match(/^a=(?:rtpmap|fmtp|rtcp-fb):(\d+)/);
          return !((m) && (pts.has(m[1])));
        })
        .map((l) => {
          if (!l.startsWith('m=video')) {
            return l;
          }
          const parts = l.split(' ');
          return parts.slice(0, 3).concat(parts.slice(3).filter((pt) => !pts.has(pt))).join(' ');
        })
        .join('\r\n');
    };
    const proto = w.RTCPeerConnection?.prototype;
    if (proto) {
      for (const name of ['createOffer', 'createAnswer']) {
        const orig = proto[name];
        proto[name] = async function (this: any, ...args: any[]) {
          const d = await orig.apply(this, args);
          return { type: d.type, sdp: strip(d.sdp) };
        };
      }
    }
    for (const C of [w.RTCRtpSender, w.RTCRtpReceiver]) {
      if (typeof C?.getCapabilities === 'function') {
        const orig = C.getCapabilities.bind(C);
        C.getCapabilities = (kind: string) => {
          const caps = orig(kind);
          if ((caps) && (kind === 'video')) {
            caps.codecs = caps.codecs.filter((c: any) => !mimeRe.test(c.mimeType));
          }
          return caps;
        };
      }
    }
  }, names);
}

export async function getCallNotices(page: Page): Promise<string[]> {
  return await page.evaluate(() => ((window as any).__vcNotices || []).map((n: any) => n.text)).catch(() => []);
}

export async function clearCallNotices(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as any).__vcNotices = [];
  }).catch(() => {});
}

/**
 * Ожидает уведомление окна звонка (с момента последней очистки/перезагрузки страницы).
 */
export async function expectCallNotice(page: Page, re: RegExp, timeout = 20_000): Promise<void> {
  await expect
    .poll(async () => (await getCallNotices(page)).some((t) => re.test(t)), {
      message: `Ожидалось уведомление окна звонка ~${re}`,
      timeout,
    })
    .toBe(true);
}

export async function expectNoCallNotice(page: Page, re: RegExp, waitMs = 3_000): Promise<void> {
  await page.waitForTimeout(waitMs);
  const notices = await getCallNotices(page);
  expect(
    notices.filter((t) => re.test(t)),
    `Не ожидалось уведомление ~${re} (все уведомления: ${JSON.stringify(notices)})`
  ).toEqual([]);
}

// ---------- запись диалогов браузера (alert/confirm): confirm подтверждается автоматически ----------

const dialogLog = new WeakMap<Page, string[]>();

/**
 * Перехват alert/confirm страницы: тексты сохраняются, диалог подтверждается
 * (без обработчика Playwright отклоняет confirm и действия организатора не выполнялись бы).
 */
export function attachDialogRecorder(page: Page): void {
  if (dialogLog.has(page)) {
    return;
  }
  dialogLog.set(page, []);
  page.on('dialog', async (dialog) => {
    dialogLog.get(page)!.push(`${dialog.type()}: ${dialog.message()}`);
    await dialog.accept().catch(() => {});
  });
}

export function getDialogs(page: Page): string[] {
  return [...(dialogLog.get(page) || [])];
}

export function clearDialogs(page: Page): void {
  dialogLog.set(page, []);
}

export async function expectDialog(page: Page, re: RegExp, timeout = 15_000): Promise<void> {
  await expect
    .poll(() => getDialogs(page).some((m) => re.test(m)), {
      message: `Ожидался диалог браузера ~${re}`,
      timeout,
    })
    .toBe(true);
}

// ---------- звонок: начало, входящий, ответ, завершение ----------

/**
 * Клик по кнопке звонка у контакта/группы в списке контактов (без ожидания результата).
 */
export async function clickCallButton(page: Page, contactName: string, kind: CallKind = 'audio'): Promise<void> {
  await goToContacts(page);
  const btn = contactRow(page, contactName).locator(`.actions a[title="${CALL_BUTTON_TITLES[kind]}"]`);
  await expect(btn, `Кнопка "${CALL_BUTTON_TITLES[kind]}" у "${contactName}"`).toBeVisible({ timeout: 10_000 });
  await btn.click();
}

/**
 * Звонок контакту/группе кнопкой в списке контактов (окно звонка должно появиться сразу).
 */
export async function startCallFromContacts(page: Page, contactName: string, kind: CallKind = 'audio'): Promise<void> {
  await clickCallButton(page, contactName, kind);
  await expect(callOverlay(page), 'Окно звонка должно открыться у звонящего').toBeVisible({ timeout: 15_000 });
}

/**
 * Пригласить в идущий звонок кнопкой "+" у контакта/группы: окно звонка сворачивается
 * (развёрнутое окно перекрывает список контактов), после клика разворачивается обратно.
 */
export async function inviteToCallFromContacts(page: Page, contactName: string): Promise<void> {
  if (!(await callOverlay(page).evaluate((el) => el.classList.contains('vcw-min')).catch(() => false))) {
    await minimizeCall(page);
  }
  await goToContacts(page);
  const plus = contactRow(page, contactName).locator('.actions a[title="Добавить в текущий звонок"], .actions a[title="Пригласить участников группы в текущий звонок"]');
  await expect(plus, `Кнопка "+" (пригласить в звонок) у "${contactName}"`).toBeVisible({ timeout: 10_000 });
  await plus.click();
  await expandCall(page);
}

/**
 * Проверка окна входящего звонка.
 */
export async function expectIncomingCall(
  page: Page,
  opts: { from: string; kind?: CallKind; invite?: boolean; groupName?: string; timeout?: number }
): Promise<void> {
  const win = incomingWindow(page);
  await expect(win, `Окно входящего звонка от ${opts.from}`).toBeVisible({ timeout: opts.timeout ?? 20_000 });
  await expect(win).toContainText(opts.from);
  // аватар - первая буква ФИО звонящего
  await expect(win.locator('.vcw-avatar')).toHaveText(opts.from.trim().charAt(0).toUpperCase());
  if (opts.kind) {
    const kindText = { audio: 'аудиозвонок', video: 'видеозвонок', screen: 'звонок с демонстрацией экрана' }[opts.kind];
    await expect(win).toContainText(`${(opts.invite) ? 'Приглашение в ' : 'Входящий '}${kindText}`);
    // ответить с видео можно только на видеозвонок (в т.ч. с демонстрацией экрана)
    const withVideo = win.locator('button[title="Ответить с видео"]');
    if (opts.kind === 'audio') {
      await expect(withVideo, 'На аудиозвонок не должно быть кнопки "Ответить с видео"').toHaveCount(0);
    } else {
      await expect(withVideo).toBeVisible();
    }
  }
  if (opts.invite) {
    await expect(win).toContainText('приглашает вас в идущий разговор');
  }
  if (opts.groupName) {
    await expect(win).toContainText(`в группе «${opts.groupName}»`);
  }
  await expect(win.locator('button[title="Отклонить"]')).toBeVisible();
  await expect(win.locator('button[title="Ответить без видео"]')).toBeVisible();
}

export async function acceptCall(page: Page, withVideo = false): Promise<void> {
  const win = incomingWindow(page);
  await expect(win).toBeVisible({ timeout: 20_000 });
  await win.locator(`button[title="${(withVideo) ? 'Ответить с видео' : 'Ответить без видео'}"]`).click();
  await expect(win).toBeHidden({ timeout: 15_000 });
  await expect(callOverlay(page), 'После ответа должно открыться окно разговора').toBeVisible({ timeout: 15_000 });
}

export async function rejectCall(page: Page): Promise<void> {
  const win = incomingWindow(page);
  await expect(win).toBeVisible({ timeout: 20_000 });
  await win.locator('button[title="Отклонить"]').click();
  await expect(win).toBeHidden({ timeout: 10_000 });
}

/**
 * Положить трубку (или отменить исходящий вызов до получения callId).
 */
export async function hangup(page: Page): Promise<void> {
  const overlay = callOverlay(page);
  await expect(overlay).toBeVisible();
  const cancel = overlay.locator('button[title="Отменить"]');
  if (await cancel.isVisible().catch(() => false)) {
    await cancel.click();
  } else {
    await hangupButton(page).click();
  }
  await expect(overlay, 'После завершения звонка окно должно закрыться').toBeHidden({ timeout: 10_000 });
}

/**
 * Окно разговора открыто, медиасоединение установлено (кнопки камеры/экрана доступны только после него).
 */
export async function waitMediaReady(page: Page, timeout = 30_000): Promise<void> {
  await expect(callOverlay(page)).toBeVisible();
  await expect(cameraButton(page), 'Кнопка камеры должна стать доступной после подключения к медиасерверу')
    .toBeEnabled({ timeout });
  // плашка об обрыве соединения с медиасервером не должна появляться
  await expect(callOverlay(page).locator('.vc-net-warn').filter({ hasText: /Нет соединения/ })).toHaveCount(0);
}

/**
 * Разговор идёт: в заголовке тикает таймер.
 */
export async function expectCallActive(page: Page): Promise<void> {
  await expect(callOverlay(page)).toBeVisible();
  await expect(callStatus(page), 'Во время разговора вместо статуса должен идти таймер')
    .toHaveText(/^(\d+:)?\d{2}:\d{2}$/, { timeout: 15_000 });
}

export async function expectNoCall(page: Page, timeout = 15_000): Promise<void> {
  await expect(callOverlay(page)).toBeHidden({ timeout });
  await expect(incomingWindow(page)).toBeHidden({ timeout });
}

/**
 * Полный цикл: caller звонит контакту, callee отвечает; оба ждут готовности медиа.
 */
export async function establishCall(
  caller: Page,
  callee: Page,
  opts: { calleeName: string; callerName: string; kind?: CallKind; acceptWithVideo?: boolean }
): Promise<void> {
  const kind = opts.kind ?? 'audio';
  await startCallFromContacts(caller, opts.calleeName, kind);
  await expectIncomingCall(callee, { from: opts.callerName, kind });
  await acceptCall(callee, opts.acceptWithVideo === true);
  await expectCallActive(caller);
  await expectCallActive(callee);
  await waitMediaReady(caller);
  await waitMediaReady(callee);
}

// ---------- медиа на плитках ----------

export interface TileMedia {
  videoTracks: number;
  // id видеодорожки: меняется, когда собеседник пересоздаёт видеопродюсер (камера <-> экран)
  videoTrackId: string;
  audioTracks: number;
  audioFlowing: boolean;
  videoWidth: number;
  currentTime: number;
  paused: boolean;
  avatar: boolean;
  mutedBadge: boolean;
  name: string;
}

/**
 * Состояние плитки собеседника: дорожки потока, декодированные кадры, аватар, значок выключенного микрофона.
 */
export async function getRemoteTileMedia(page: Page, fio: string): Promise<TileMedia | null> {
  return await page.evaluate((fioIn) => {
    const tiles = Array.from(document.querySelectorAll('.vcw-overlay .vc-grid .vc-tile:not(.vc-tile-local):not(.vc-waiting)'));
    const tile = tiles.find((t) => (t.querySelector('.vc-name')?.textContent || '').includes(fioIn));
    if (!tile) {
      return null;
    }
    const v = tile.querySelector('video') as HTMLVideoElement | null;
    const s = (v?.srcObject || null) as MediaStream | null;
    const vt = (s) ? s.getVideoTracks().filter((t) => t.readyState === 'live') : [];
    const at = (s) ? s.getAudioTracks().filter((t) => t.readyState === 'live') : [];
    return {
      videoTracks: vt.length,
      videoTrackId: (vt.length > 0) ? vt[0].id : '',
      audioTracks: at.length,
      // remote-дорожка снимается с mute, когда реально приходят RTP-пакеты
      audioFlowing: at.some((t) => !t.muted),
      videoWidth: (v) ? v.videoWidth : 0,
      currentTime: (v) ? v.currentTime : 0,
      paused: (v) ? v.paused : true,
      avatar: !!tile.querySelector('.vc-avatar'),
      mutedBadge: !!tile.querySelector('.vc-muted'),
      name: (tile.querySelector('.vc-name')?.textContent || '').trim(),
    };
  }, fio);
}

/**
 * От собеседника приходит видео: есть дорожка, кадры декодируются и воспроизводятся (время растёт).
 */
export async function expectRemoteVideo(page: Page, fio: string, timeout = 30_000): Promise<void> {
  await expect
    .poll(async () => {
      const m = await getRemoteTileMedia(page, fio);
      return (!!m) && (m.videoTracks > 0) && (m.videoWidth > 0) && (!m.avatar);
    }, { message: `Ожидалось видео от "${fio}" (дорожка + декодированные кадры)`, timeout })
    .toBe(true);
  const t1 = (await getRemoteTileMedia(page, fio))?.currentTime ?? 0;
  await expect
    .poll(async () => (await getRemoteTileMedia(page, fio))?.currentTime ?? 0, {
      message: `Видео от "${fio}" должно воспроизводиться (currentTime растёт)`,
      timeout: 10_000,
    })
    .toBeGreaterThan(t1);
}

/**
 * Видео от собеседника нет: дорожки нет, вместо видео - аватар с инициалами.
 */
export async function expectRemoteNoVideo(page: Page, fio: string, timeout = 20_000): Promise<void> {
  await expect
    .poll(async () => {
      const m = await getRemoteTileMedia(page, fio);
      return (!!m) && (m.videoTracks === 0) && (m.avatar);
    }, { message: `Ожидалась плитка "${fio}" без видео (с аватаром)`, timeout })
    .toBe(true);
}

/**
 * От собеседника приходит звук (remote audio-дорожка получает пакеты).
 */
export async function expectRemoteAudio(page: Page, fio: string, timeout = 30_000): Promise<void> {
  await expect
    .poll(async () => (await getRemoteTileMedia(page, fio))?.audioFlowing ?? false, {
      message: `Ожидался звук от "${fio}" (audio-дорожка получает пакеты)`,
      timeout,
    })
    .toBe(true);
}

export async function expectRemoteMutedBadge(page: Page, fio: string, muted: boolean, timeout = 15_000): Promise<void> {
  await expect
    .poll(async () => (await getRemoteTileMedia(page, fio))?.mutedBadge ?? null, {
      message: `Значок выключенного микрофона на плитке "${fio}" должен быть ${(muted) ? 'показан' : 'скрыт'}`,
      timeout,
    })
    .toBe(muted);
}

/**
 * Своя плитка: подпись, наличие видео, зеркалирование (только камера), значок выключенного микрофона.
 */
export async function getLocalTileState(page: Page): Promise<{ name: string; videoVisible: boolean; mirrored: boolean; mutedBadge: boolean; videoTracks: number } | null> {
  return await page.evaluate(() => {
    const tile = document.querySelector('.vcw-overlay .vc-tile-local');
    if (!tile) {
      return null;
    }
    const v = tile.querySelector('video') as HTMLVideoElement | null;
    const s = (v?.srcObject || null) as MediaStream | null;
    return {
      name: (tile.querySelector('.vc-name')?.textContent || '').trim(),
      videoVisible: (!!v) && (getComputedStyle(v).visibility === 'visible'),
      mirrored: (!!v) && (v.classList.contains('vc-mirror')),
      mutedBadge: !!tile.querySelector('.vc-muted'),
      videoTracks: (s) ? s.getVideoTracks().filter((t) => t.readyState === 'live').length : 0,
    };
  });
}

// ---------- кнопки управления ----------

export async function setMic(page: Page, on: boolean): Promise<void> {
  const btn = micButton(page);
  await expect(btn).toBeEnabled({ timeout: 15_000 });
  const isOn = (await btn.getAttribute('title')) === 'Выключить микрофон';
  if (isOn !== on) {
    await btn.click();
  }
  await expect(controlButton(page, (on) ? 'Выключить микрофон' : 'Включить микрофон')).toBeVisible();
}

export async function setCamera(page: Page, on: boolean): Promise<void> {
  const btn = cameraButton(page);
  await expect(btn).toBeEnabled({ timeout: 15_000 });
  const isOn = (await btn.getAttribute('title')) === 'Выключить камеру';
  if (isOn !== on) {
    await btn.click();
  }
  await expect(controlButton(page, (on) ? 'Выключить камеру' : 'Включить камеру')).toBeVisible({ timeout: 15_000 });
  // переключение завершено - кнопки снова доступны
  await expect(cameraButton(page)).toBeEnabled({ timeout: 15_000 });
}

export async function minimizeCall(page: Page): Promise<void> {
  await callOverlay(page).locator('.vcw-hbtn[title="Свернуть"]').click();
  await expect(callOverlay(page)).toHaveClass(/vcw-min/);
}

export async function expandCall(page: Page): Promise<void> {
  await callOverlay(page).locator('.vcw-hbtn[title="Развернуть"]').click();
  await expect(callOverlay(page)).not.toHaveClass(/vcw-min/);
}

// ---------- панели "Участники" и "Текстовый чат" ----------

export async function openPeoplePanel(page: Page): Promise<Locator> {
  const panel = peoplePanel(page);
  if (!(await panel.isVisible().catch(() => false))) {
    await peopleButton(page).click();
  }
  await expect(panel).toBeVisible();
  return panel;
}

export async function closePeoplePanel(page: Page): Promise<void> {
  const panel = peoplePanel(page);
  if (await panel.isVisible().catch(() => false)) {
    await panel.locator('.vc-pp-head button[title="Закрыть"]').click();
  }
  await expect(panel).toBeHidden();
}

export async function openCallChat(page: Page): Promise<Locator> {
  const panel = chatPanel(page);
  if (!(await panel.isVisible().catch(() => false))) {
    await chatButton(page).click();
  }
  await expect(panel).toBeVisible();
  return panel;
}

export async function closeCallChat(page: Page): Promise<void> {
  const panel = chatPanel(page);
  if (await panel.isVisible().catch(() => false)) {
    await panel.locator('.vc-pp-head button[title="Закрыть"]').click();
  }
  await expect(panel).toBeHidden();
}

/**
 * Отправить сообщение в текстовый чат звонка (Enter).
 */
export async function sendCallChat(page: Page, text: string): Promise<void> {
  const panel = await openCallChat(page);
  const input = panel.locator('.vc-chat-input textarea');
  await input.fill(text);
  await input.press('Enter');
  await expect(panel.locator('.vc-chat-msg.vc-chat-own').filter({ hasText: text }).last()).toBeVisible({ timeout: 10_000 });
  await expect(input, 'После отправки поле ввода должно очищаться').toHaveValue('');
}

/**
 * Открыть меню действий организатора для участника (панель "Участники").
 */
export async function openOrganizerMenu(page: Page, fio: string): Promise<Locator> {
  await openPeoplePanel(page);
  const row = peopleRow(page, fio);
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.locator('button[title="Действия организатора"]').click();
  const menu = row.locator('.dropdown-menu.show');
  await expect(menu).toBeVisible();
  return menu;
}

export async function closeOrganizerMenu(page: Page, fio: string): Promise<void> {
  const row = peopleRow(page, fio);
  const menu = row.locator('.dropdown-menu.show');
  if (await menu.isVisible().catch(() => false)) {
    await row.locator('button[title="Действия организатора"]').click();
  }
  await expect(menu).toBeHidden();
}

/**
 * Выполнить пункт меню организатора (confirm подтверждается attachDialogRecorder).
 */
export async function organizerAction(page: Page, fio: string, item: string | RegExp): Promise<void> {
  const menu = await openOrganizerMenu(page, fio);
  const menuItem = menu.locator('.dropdown-item:not(.disabled)').filter({ hasText: item }).first();
  await expect(menuItem, `Пункт меню организатора "${item}" для ${fio}`).toBeVisible();
  await menuItem.click();
  await expect(menu).toBeHidden();
}

// ---------- личная комната ----------

export async function getRoomKey(userId: number): Promise<string> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT room_key FROM rep_users WHERE user_id = $1`,
    params: [userId],
  });
  expect(rows.length, `Пользователь ${userId} не найден`).toBe(1);
  expect(rows[0].room_key, 'У пользователя должен быть ключ личной комнаты (rep_users.room_key)').toMatch(/^[A-Za-z0-9_-]{22}$/);
  return rows[0].room_key;
}

/**
 * Переход по ссылке на комнату внутри SPA (без перезагрузки страницы - соединение сохраняется).
 */
export async function openRoomLink(page: Page, roomKey: string): Promise<void> {
  const target = `#/room/${roomKey}`;
  //тот же адрес не вызывает hashchange - сначала уходим на контакты
  if ((await page.evaluate(() => window.location.hash)) === target) {
    await page.evaluate(() => {
      window.location.hash = '/videochatgen';
    });
    await page.waitForFunction((t) => window.location.hash !== t, target);
    await page.waitForTimeout(300);
  }
  await page.evaluate((key) => {
    window.location.hash = `/room/${key}`;
  }, roomKey);
}

export async function getRoomBanRow(ownerId: number, userId: number): Promise<any | null> {
  await ensureDbConnection();
  const rows = await query.find0({
    sql: `SELECT * FROM chat_room_bans WHERE owner_id = $1 AND user_id = $2`,
    params: [ownerId, userId],
  });
  return (rows.length > 0) ? rows[0] : null;
}

export async function redisKeyExists(key: string): Promise<boolean> {
  await ensureRedisConnection();
  return (await redis.client.exists(key)) > 0;
}

/**
 * Снять все блокировки входа в личные комнаты между тестовыми пользователями (БД и redis).
 */
export async function clearRoomBans(userIds: number[], roomKeys: string[]): Promise<void> {
  if (userIds.length === 0) {
    return;
  }
  await ensureDbConnection();
  await query.find0({
    sql: `DELETE FROM chat_room_bans WHERE owner_id = ANY($1) OR user_id = ANY($1)`,
    params: [userIds],
  });
  await ensureRedisConnection();
  const keys: string[] = [];
  for (const userId of userIds) {
    for (const ownerId of userIds) {
      keys.push(`roomBanH_${ownerId}_${userId}`);
    }
    for (const roomKey of roomKeys) {
      keys.push(`roomBanC_${roomKey}_${userId}`);
    }
  }
  await redis.client.del(keys);
}

// ---------- окружение ----------

/**
 * Проверка, что браузер умеет захватывать экран без диалога (фейковое устройство + авто-выбор).
 * getDisplayMedia требует действия пользователя - вызываем из клика по временной кнопке.
 * Возвращает 'ok' или описание причины отказа.
 */
export async function probeScreenCapture(page: Page): Promise<string> {
  await page.evaluate(() => {
    const w = window as any;
    w.__pwScreenProbe = 'pending';
    const b = document.createElement('button');
    b.id = '__pwScreenProbe';
    b.textContent = 'probe';
    b.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;width:60px;height:30px';
    b.onclick = async () => {
      try {
        const s = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const ok = s.getVideoTracks().some((t) => t.readyState === 'live');
        s.getTracks().forEach((t) => t.stop());
        w.__pwScreenProbe = (ok) ? 'ok' : 'нет видеодорожки';
      } catch (e: any) {
        w.__pwScreenProbe = `${e?.name}: ${e?.message}`;
      }
      b.remove();
    };
    document.body.appendChild(b);
  });
  await page.locator('#__pwScreenProbe').click();
  const done = await page
    .waitForFunction(() => (window as any).__pwScreenProbe !== 'pending', null, { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  if (!done) {
    return 'getDisplayMedia не ответил за 10 секунд (вероятно, открыт диалог выбора экрана)';
  }
  return await page.evaluate(() => (window as any).__pwScreenProbe);
}

/**
 * Второе "устройство" пользователя: отдельный контекст браузера (свой localStorage) и свой вход
 * логином/паролем => свой keyAuth и отдельное подключение к серверу.
 * Вторая вкладка в том же контексте для этого не подходит: она входит с тем же keyAuth,
 * а сервер привязывает ключ только к последнему подключению.
 * Закрывать вызывающему: page.context().close().
 */
export async function openSecondDevice(
  browser: Browser,
  userNum: number,
  user: TestUserData,
  opts: { disableCodecs?: string[] } = {}
): Promise<Page> {
  const context = await createUserContext(browser, userNum);
  await installCallNoticeRecorder(context);
  await installPeerConnectionTracker(context);
  const blocked = opts.disableCodecs || [];
  if (blocked.length > 0) {
    // имитация браузера без указанных видеокодеков - для проверки перехода комнаты на запасной кодек
    await disableVideoCodecs(context, blocked);
  }
  const page = await context.newPage();
  attachDialogRecorder(page);
  await openAppLoggedIn(page, user);
  return page;
}

/**
 * Вторая вкладка того же пользователя в том же контексте (тот же keyAuth).
 */
export async function openSecondTab(context: BrowserContext, user: TestUserData): Promise<Page> {
  const page = await context.newPage();
  attachDialogRecorder(page);
  await openAppLoggedIn(page, user);
  return page;
}

/**
 * Завершить звонок на странице через интерфейс, если он есть (входящий - отклонить, запрос на вход - отменить,
 * разговор/вызов - положить трубку). Ошибки не пробрасываются: это подготовка к следующему тесту.
 */
export async function endCallUi(page: Page): Promise<void> {
  try {
    const incoming = incomingWindow(page);
    if (await incoming.isVisible()) {
      const btn = incoming.locator('button[title="Отклонить"], button[title="Отменить запрос"]').first();
      if (await btn.isVisible()) {
        await btn.click({ timeout: 2_000 });
      }
    }
    const overlay = callOverlay(page);
    if (await overlay.isVisible()) {
      const btn = overlay.locator('.vc-controls button[title="Завершить звонок"], button[title="Отменить"]').first();
      if (await btn.isVisible()) {
        await btn.click({ timeout: 2_000 });
      }
      await expect(overlay).toBeHidden({ timeout: 5_000 });
    }
  } catch (err) {
    console.log('[endCallUi] не удалось завершить звонок через интерфейс:', (err as any)?.message);
  }
}

/**
 * Сброс состояния после теста: звонки завершаются через интерфейс (тесты не зависят от очистки по разрыву
 * соединения - её проверяют отдельные тесты), затем уход со страниц и чистый вход с новым keyAuth (openAppFreshLogin).
 */
export async function resetCallPages(pages: Page[], users: TestUserData[]): Promise<void> {
  await test.step('Сброс страниц пользователей (чистый вход)', async () => {
    for (const page of pages) {
      await endCallUi(page);
    }
    await Promise.all(pages.map((page, i) => openAppFreshLogin(page, users[i])));
    for (const page of pages) {
      clearDialogs(page);
      await clearCallNotices(page);
    }
  });
}
