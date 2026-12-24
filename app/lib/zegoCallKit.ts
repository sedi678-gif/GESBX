'use client';

import { unlockCallAudio } from '@/app/lib/audioUnlock';
import { resetNativeCallAudio, setNativeCallSpeakerEnabled } from '@/app/lib/callAudioRoute';
import { auth, apiBaseUrl } from '@/firebase';
import { getUserProfile } from '@/app/lib/socialService';
import { primeCallMedia, releaseMediaStream } from '@/app/lib/mediaPermissions';
import {
  ensureZegoConfig,
  getZegoAppId,
} from '@/app/lib/zegoConfig';
import {
  requestCallNotificationPermission,
  showIncomingCallNotification,
} from '@/app/lib/callNotifications';
import { toZegoRoomId, toZegoUserId, toZegoUserName } from '@/app/lib/zegoUserId';
import type { CallType } from '@/app/lib/callService';
import { listenCallSession, updateCallSession } from '@/app/lib/callService';
import {
  releaseCallMedia,
  releaseMicForZego,
  startMediaHarvest,
  muteLocalAudio,
  muteLocalVideo,
} from '@/app/lib/callMediaBridge';
import { stopRingtone } from '@/app/lib/callRingtone';
import { getCallUiState, patchCallUiState, setCallUiState } from '@/app/lib/callUiBridge';
import { sendPushNotification, dismissIncomingCallNotification, clearIncomingCallWindow } from '@/app/lib/pushNotifications';

type ZegoUIKitModule = typeof import('@zegocloud/zego-uikit-prebuilt');
type ZegoInstance = ReturnType<ZegoUIKitModule['ZegoUIKitPrebuilt']['create']>;

export interface ZegoCallKitOptions {
  canReceiveFrom?: (callerId: string, callType: CallType, conferenceInvite?: boolean) => boolean;
  onCallInvitationEnded?: (reason: string) => void;
  onOutgoingAccepted?: (calleeId: string) => void;
}

const optionsRef: { current: ZegoCallKitOptions } = { current: {} };

let zpInstance: ZegoInstance | null = null;
let mediaZp: ZegoInstance | null = null;
let mediaRoomId: string | null = null;
let mediaJoinPromise: Promise<void> | null = null;
let mediaJoinRoomId: string | null = null;

let activeUserId: string | null = null;
let activeAppProfileId = '';
let activeUserName: string | null = null;
let initPromise: Promise<ZegoInstance | null> | null = null;
let lastInitError: string | null = null;
let tableVoiceActive = false;
let joinWithCamera = false;
let zimBound = false;
let zimRef: ZimLike | null = null;
let pendingZimCallId = '';
let pendingCalleeZegoId = '';
let pendingRoomId = '';
let pendingSessionId = '';
let pendingCallType: CallType = 'voice';
let sessionUnsub: (() => void) | null = null;
let hangupInFlight = false;
let remoteZimUsers = new Set<string>();
let remoteRoomPeers = 0;
let callSpeakerEnabled = true;

function applyCallSpeakerRoute(retries = 0): void {
  void setNativeCallSpeakerEnabled(callSpeakerEnabled).then((routed) => {
    if (!routed && retries < 2 && mediaZp) {
      window.setTimeout(() => applyCallSpeakerRoute(retries + 1), 350);
    }
  });
}


// Zəng dəvəti gedərkən otaq tokenini əvvəlcədən alırıq ki, qəbul ediləndə gözləmə olmasın.
const mediaTokenCache = new Map<string, { promise: Promise<string>; expiresAt: number }>();

// ZEGO ZIM user registration is persistent. Cache successful registrations so
// every call does not wait for another Firebase -> Vercel -> ZEGO round trip.
const inviteeRegistrationPromises = new Map<string, Promise<void>>();
const ZEGO_SERVER_API = `${apiBaseUrl}/api/zego`;

function inviteeRegistrationCacheKey(appUserId: string): string {
  return `gesbx_zego_registered_v1:${getZegoAppId()}:${toZegoUserId(appUserId)}`;
}

function hasCachedInviteeRegistration(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function cacheInviteeRegistration(key: string, registered: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (registered) window.localStorage.setItem(key, '1');
    else window.localStorage.removeItem(key);
  } catch {
    // Private browsing/storage restrictions must not block calling.
  }
}


type ZimUser = { userID: string; userName?: string; userAvatar?: string; avatar?: string };
type ZimLike = {
  login: (userID: string, config: { userName: string; token: string; isOfflineLogin: boolean }) => Promise<void>;
  callInvite: (
    invitees: string[],
    config: {
      timeout: number;
      extendedData: string;
      mode?: number;
      enableNotReceivedCheck?: boolean;
      pushConfig?: { title: string; content: string; payload: string; resourcesID?: string };
    }
  ) => Promise<{ callID: string; errorUserList?: ZimUser[]; errorInvitees?: ZimUser[] }>;
  callCancel: (callID: string, invitees: string[], config: { extendedData: string }) => Promise<unknown>;
  callAccept: (callID: string, config: { extendedData: string }) => Promise<unknown>;
  callReject: (callID: string, config: { extendedData: string }) => Promise<unknown>;
  callEnd?: (callID: string, config?: { extendedData: string }) => Promise<unknown>;
  callQuit?: (callID: string, config?: { extendedData: string }) => Promise<unknown>;
  callingInvite?: (
    invitees: string[],
    callID: string | { callID?: string; extendedData?: string; timeout?: number },
    config?: { extendedData: string }
  ) => Promise<{ errorUserList?: ZimUser[] }>;
  on: (event: string, cb: (zim: unknown, info: Record<string, unknown>) => void) => void;
};

type InvitePayload = {
  roomId: string;
  sessionId?: string;
  callType: CallType;
  peerName?: string;
  peerAvatar?: string;
  conferenceInvite?: boolean;
};

/**
 * Zəng tokeni.
 *
 * TƏHLÜKƏSİZLİK: token YALNIZ serverdə imzalanır. Brauzerdə serverSecret saxlanılmır,
 * ona görə bu funksiya əvvəlcə Cloud Function-dan hazır token istəyir; funksiya əlçatan deyilsə
 * xəta atılır (sessiyaya secret yazmaq qadağandır).
 */
function encodeUtf8Base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function generateTestKitToken(
  _ZegoUIKitPrebuilt: ZegoUIKitModule['ZegoUIKitPrebuilt'],
  roomID: string,
  userID: string,
  userName: string,
  profileId: string,
  roomAccess?: { matchId: string; allianceId: string; voiceOwnerPlayerId: string }
): Promise<string> {
  const appID = Number(getZegoAppId());
  const rid = String(roomID ?? '');
  const uid = String(userID ?? '');
  const name = String(userName || uid);
  if (!Number.isInteger(appID) || appID <= 0 || appID > 0xffffffff) {
    throw new Error('ZEGO App ID düzgün qurulmayıb.');
  }
  if (!rid || !uid) {
    throw new Error('Zəng otağının və ya istifadəçinin ID-si boşdur.');
  }

  // Server Token04-ü artıq ZEGO Server Secret ilə imzalayıb.
  // UIKit-in gözlədiyi əlavə metadata hissəsini düzəldirik; Token04-ü
  // yenidən appSign kimi imzalamaq olmaz.
  const serverToken = await prefetchZegoToken({
    roomId: rid,
    userId: uid,
    userName: name,
    profileId,
    ...(roomAccess ? { matchId: roomAccess.matchId, allianceId: roomAccess.allianceId, voiceOwnerPlayerId: roomAccess.voiceOwnerPlayerId, purpose: 'arena' } : {}),
  });
  const metadata = encodeUtf8Base64(JSON.stringify({
    appID,
    roomID: rid,
    userID: uid,
    userName: name,
  }));
  return `${serverToken}#${metadata}`;
}

/** Zəng qəbul edilməmişdən əvvəl tokeni paralel hazırlayırıq. */
function prefetchZegoToken(input: {
  roomId: string;
  userId: string;
  userName: string;
  profileId: string;
  matchId?: string;
  allianceId?: string;
  voiceOwnerPlayerId?: string;
  purpose?: 'arena';
}): Promise<string> {
  const key = `${input.userId}:${input.roomId}`;
  const cached = mediaTokenCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.promise;

  const promise = fetchZegoTokenFromServer(input).then((token) => {
    if (!token) throw new Error('Zəng tokeni boş qaytarıldı.');
    return token;
  }).catch((error) => {
    mediaTokenCache.delete(key);
    throw error;
  });
  mediaTokenCache.set(key, { promise, expiresAt: Date.now() + 50 * 60 * 1000 });
  return promise;
}

/** Render API-dən Firebase Auth ilə təsdiqlənmiş Zego tokeni. */
async function fetchZegoTokenFromServer(input: {
  roomId: string;
  userId: string;
  userName: string;
  profileId: string;
  matchId?: string;
  allianceId?: string;
  voiceOwnerPlayerId?: string;
  purpose?: 'arena';
}): Promise<string | null> {
  try {
    const user = auth.currentUser;
    if (!user) throw new Error('Firebase istifadəçi sessiyası tapılmadı.');
    const idToken = await user.getIdToken();
    const zimLogin = !input.roomId;
    const response = await fetch(`${ZEGO_SERVER_API}/token`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ roomId: input.roomId, userId: input.userId, profileId: input.profileId, ...(zimLogin ? { purpose: 'zim' } : {}), ...(input.purpose === 'arena' ? { purpose: 'arena', matchId: input.matchId, allianceId: input.allianceId, voiceOwnerPlayerId: input.voiceOwnerPlayerId } : {}) }),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = typeof data?.error === 'string' ? data.error : `HTTP ${response.status}`;
      throw new Error(reason);
    }
    const token = String(data?.token ?? '').trim();
    return token || null;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Render token API əlçatan deyil.';
    throw new Error(`Zego tokeni alına bilmədi: ${message}`);
  }
}

/**
 * Token API üçün public konfiqurasiya mövcuddurmu?
 *
 * Bu yoxlama vacibdir: brauzerdə `serverSecret` saxlanılmadığı üçün token yalnız
 * serverdə imzalana bilər. Funksiya yoxdursa zəng başlamaz — istifadəçi səbəbi görsün,
 * "sonsuz yüklənir" vəziyyətinə düşməsin.
 */
let tokenServiceState: boolean | null = null;

async function isZegoTokenServiceAvailable(): Promise<boolean> {
  if (tokenServiceState != null) return tokenServiceState;
  // Avoid a separate health request on every call; the authenticated token request
  // itself is the authoritative check and avoids adding a network round trip.
  tokenServiceState = getZegoAppId() > 0;
  return tokenServiceState;
}

/** Server yenidən işə düşdükdən sonra yoxlamanı sıfırlamaq üçün. */
export function resetZegoTokenServiceState(): void {
  tokenServiceState = null;
}

function destroyPrebuilt(instance: ZegoInstance | null): void {
  if (!instance) return;
  try {
    instance.destroy();
  } catch {
    /* ignore */
  }
}

function parseInvitePayload(raw: unknown): InvitePayload | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const data = JSON.parse(raw) as InvitePayload;
    if (!data?.roomId) return null;
    return {
      roomId: String(data.roomId),
      sessionId: data.sessionId ? String(data.sessionId) : undefined,
      callType: data.callType === 'video' ? 'video' : 'voice',
      peerName: data.peerName,
      peerAvatar: data.peerAvatar,
      conferenceInvite: data.conferenceInvite === true,
    };
  } catch {
    return null;
  }
}

/** Next.js 16 body-ni React root kimi istifadə edir — Zego-nu html altına, body-dən kənar qoy. */
function getOrCreateZegoStage(): HTMLElement {
  let el = document.getElementById('zego-call-stage');
  if (!el) {
    el = document.createElement('div');
    el.id = 'zego-call-stage';
    el.setAttribute('aria-hidden', 'true');
  }
  if (el.parentElement !== document.documentElement) {
    document.documentElement.appendChild(el);
  }
  applyLiveStageStyle(el);
  return el;
}

function applyLiveStageStyle(el: HTMLElement): void {
  el.style.cssText =
    'position:fixed;inset:0;width:100vw;height:100dvh;opacity:0;overflow:visible;pointer-events:none;z-index:2;display:block;';
}

function patchJoinRoom(zp: ZegoInstance): void {
  const kit = zp as ZegoInstance & { __gesbxJoinPatched?: boolean };
  if (kit.__gesbxJoinPatched) return;
  kit.__gesbxJoinPatched = true;
  const original = zp.joinRoom.bind(zp);
  zp.joinRoom = ((config: Record<string, unknown> = {}) => {
    const stage = getOrCreateZegoStage();
    const given = config.container;
    const container =
      given instanceof HTMLElement && given !== document.body && given !== document.documentElement
        ? given
        : stage;
    if (container.parentElement === document.body) {
      stage.appendChild(container);
    }
    return original({
      ...config,
      container,
      showPreJoinView: false,
      showLeavingView: false,
      sharedLinks: [],
    });
  }) as typeof zp.joinRoom;
}

let zegoDomGuarded = false;
let zegoImportGuard = false;

function installZegoBodyGuard(): void {
  if (zegoDomGuarded || typeof document === 'undefined' || !document.body) return;
  zegoDomGuarded = true;
  const body = document.body;
  const insertBefore = body.insertBefore.bind(body);
  const appendChild = body.appendChild.bind(body);

  body.insertBefore = function (node, child) {
    if (
      zegoImportGuard &&
      node instanceof HTMLElement &&
      node.tagName === 'DIV' &&
      !node.id &&
      (child === body.firstChild || child === body.firstElementChild)
    ) {
      node.id = 'zego-invite-host';
      return getOrCreateZegoStage().appendChild(node);
    }
    return insertBefore(node, child);
  } as typeof body.insertBefore;

  body.appendChild = function (node) {
    if (node instanceof HTMLElement && node.id === 'zego-container') {
      return getOrCreateZegoStage().appendChild(node);
    }
    return appendChild(node);
  } as typeof body.appendChild;
}

async function patchSharedReactRoot(): Promise<void> {
  try {
    const rd = await import('react-dom/client');
    const patched = rd as typeof rd & { __gesbxCreateRootPatched?: boolean };
    if (patched.__gesbxCreateRootPatched) return;
    patched.__gesbxCreateRootPatched = true;
    const original = rd.createRoot.bind(rd);
    rd.createRoot = ((container: Element | DocumentFragment, options?: Parameters<typeof rd.createRoot>[1]) => {
      let host = container;
      if (host === document.body || host === document.documentElement) {
        host = getOrCreateZegoStage();
      }
      return original(host as Element, options);
    }) as typeof rd.createRoot;
  } catch {
    /* Zego öz React-ını bundle edirsə bu patch toxunmur — ona görə invitation UI-ni çağırmırıq */
  }
}

let uikitPromise: Promise<ZegoUIKitModule> | null = null;

function loadZegoUIKit(): Promise<ZegoUIKitModule> {
  if (!uikitPromise) {
    uikitPromise = (async () => {
      installZegoBodyGuard();
      await patchSharedReactRoot();

      // Express Engine brauzer SDK-sıdır: statik import SSR zamanı document xətası yaradır.
      // Ona görə yalnız bu client-side funksiya çağırılanda yükləyirik.
      if (typeof window === 'undefined' || typeof document === 'undefined') {
        throw new Error('ZEGO zəng SDK-sı yalnız brauzerdə başladılır.');
      }
      const expressModule = await import('zego-express-engine-webrtc');
      const expressExports = expressModule as unknown as {
        ZegoExpressEngine?: { version?: string; getVersion?: () => string };
        default?: { ZegoExpressEngine?: { version?: string; getVersion?: () => string }; version?: string; getVersion?: () => string };
      };
      const ExpressEngineCompat =
        expressExports.ZegoExpressEngine ||
        expressExports.default?.ZegoExpressEngine ||
        expressExports.default;
      if (!ExpressEngineCompat) {
        throw new Error('ZEGO Express Engine konstruktoru tapılmadı.');
      }
      // Bu SDK versiyasında versiya məlumatı "version" property-sindədir.
      // UIKit getVersion gözlədiyi üçün yalnız uyğun adapter əlavə edirik.
      if (typeof ExpressEngineCompat.getVersion !== 'function') {
        // ZEGO Express WebRTC package.json bu repoda 3.10.0-a pin olunub.
        // Bəzi bundler/Capacitor kombinasiyalarında static version export itir,
        // amma UIKit yenə də getVersion() çağırır. SDK versiyasını package pinindən ver.
        const sdkVersion = String(
          ExpressEngineCompat.version ||
          expressExports.default?.version ||
          '3.10.0'
        );
        ExpressEngineCompat.getVersion = () => sdkVersion;
      }

      const runtime = globalThis as typeof globalThis & {
        ZegoExpressEngine?: unknown;
      };
      runtime.ZegoExpressEngine = ExpressEngineCompat;

      zegoImportGuard = true;
      try {
        return await import('@zegocloud/zego-uikit-prebuilt');
      } finally {
        zegoImportGuard = false;
      }
    })().catch((error) => {
      // A failed lazy import must be retryable after a transient chunk failure.
      uikitPromise = null;
      throw error;
    });
  }
  return uikitPromise;
}

export function hideZegoStage(): void {
  const el = document.getElementById('zego-call-stage');
  if (!el) return;
  el.style.cssText =
    'position:fixed;left:0;bottom:0;width:12px;height:12px;opacity:0.02;overflow:hidden;pointer-events:none;z-index:1;display:block;';
}

export function setJoinWithCamera(on: boolean): void {
  joinWithCamera = on;
}

function isZimLike(value: unknown): value is ZimLike {
  return Boolean(value && typeof (value as ZimLike).callInvite === 'function' && typeof (value as ZimLike).login === 'function');
}

function pickZimFromKit(zp: unknown): ZimLike | null {
  if (!zp || typeof zp !== 'object') return null;
  const bag = zp as Record<string, unknown>;
  const nested = bag.express as Record<string, unknown> | undefined;
  const candidates = [bag.zim, bag._zim, nested?.zim, nested?._zim];
  for (const candidate of candidates) {
    if (isZimLike(candidate)) return candidate;
  }
  return null;
}

function getZim(): ZimLike | null {
  if (zimRef) return zimRef;
  const fromKit = pickZimFromKit(zpInstance);
  if (fromKit) {
    zimRef = fromKit;
    return fromKit;
  }
  try {
    const g = globalThis as unknown as { ZIM?: { getInstance?: () => ZimLike } };
    const zim = g.ZIM?.getInstance?.();
    if (isZimLike(zim)) {
      zimRef = zim;
      return zim;
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function waitForZim(zp: ZegoInstance, ms = 5000): Promise<ZimLike | null> {
  const started = Date.now();
  while (Date.now() - started < ms) {
    const zim = pickZimFromKit(zp) || getZim();
    if (zim) {
      zimRef = zim;
      bindZimListeners(zim);
      return zim;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return getZim();
}

function unwatchSession() {
  sessionUnsub?.();
  sessionUnsub = null;
}

function watchSession(sessionId: string) {
  unwatchSession();
  if (!sessionId) return;
  pendingSessionId = sessionId;
  sessionUnsub = listenCallSession(sessionId, (session) => {
    if (!session) return;
    if (session.status === 'ended' || session.status === 'rejected' || session.status === 'missed') {
      stopCallUi('session_' + session.status);
    }
  });
}

function markSessionEnded() {
  const id = pendingSessionId;
  if (!id) return;
  void updateCallSession(id, { status: 'ended', endedAt: Date.now() }).catch((err) => {
    console.warn('[Zego] failed to mark the call session ended:', err);
  });
}

function stopCallUi(reason: string) {
  if (hangupInFlight) return;
  hangupInFlight = true;
  markSessionEnded();
  if (pendingZimCallId) dismissIncomingCallNotification(pendingZimCallId);
  clearIncomingCallWindow();
  pendingZimCallId = '';
  pendingCalleeZegoId = '';
  pendingRoomId = '';
  pendingSessionId = '';
  remoteZimUsers = new Set();
  remoteRoomPeers = 0;
  unwatchSession();
  leaveMediaRoom(true, true);
  void resetNativeCallAudio();
  setCallUiState(null);
  optionsRef.current.onCallInvitationEnded?.(reason);
  hangupInFlight = false;
}

function bindZimListeners(zim: ZimLike) {
  if (zimBound) return;
  zimBound = true;

  zim.on('callInvitationReceived', (_z, info) => {
    const inviter = (info.inviter || {}) as ZimUser;
    const callID = String(info.callID || '');
    const payload = parseInvitePayload(info.extendedData);
    const callType = payload?.callType || 'voice';
    const isConferenceInvite = payload?.conferenceInvite === true;
    if (optionsRef.current.canReceiveFrom
      && !optionsRef.current.canReceiveFrom(inviter.userID, callType, isConferenceInvite)) {
      void zim.callReject(callID, { extendedData: '' });
      return;
    }
    pendingZimCallId = callID;
    pendingRoomId = payload?.roomId || toZegoRoomId(callID, 'c_');
    pendingSessionId = payload?.sessionId || '';
    pendingCallType = callType;
    // İstifadəçi qəbul düyməsinə basana qədər token hazır olsun.
    if (activeUserId) {
      void prefetchZegoToken({ roomId: pendingRoomId, userId: activeUserId, userName: activeUserName || activeUserId, profileId: activeAppProfileId })
        .catch((err) => console.warn('[Zego] incoming token prefetch:', err));
    }
    if (pendingSessionId) watchSession(pendingSessionId);
    showIncomingCallNotification(inviter.userName || inviter.userID, callType);
    setCallUiState({
      mode: 'incoming',
      callType,
      peerName: payload?.peerName || inviter.userName || inviter.userID || 'İstifadəçi',
      peerAvatar: payload?.peerAvatar || inviter.userAvatar || inviter.avatar,
      accept: () => {
        dismissIncomingCallNotification(callID);
        void (async () => {
          // Prepare camera BEFORE accepting: ZIM may emit the accepted event
          // immediately, and its listener can join the room before this promise resolves.
          // Set the camera flag first so the first joinRoom() is a video join.
          const acceptedCallType = pendingCallType;
          const acceptedRoomId = pendingRoomId;
          const acceptStartedAt = Date.now();
          const primed = await primeCallMedia(acceptedCallType === 'video');
          console.info('[Zego] accept media permission ms:', Date.now() - acceptStartedAt);
          joinWithCamera = acceptedCallType === 'video' && primed.video;
          releaseMediaStream(primed.stream);
          if (pendingZimCallId !== callID || pendingRoomId !== acceptedRoomId) return;
          if (!primed.audio) {
            throw new Error(primed.error || 'Mikrofon icazəsi verilməyib.');
          }
          // Media engine-i qəbul siqnalından əvvəl başladırıq. Beləliklə,
          // qarşı tərəf "accepted" hadisəsini alanadək bu cihazda ZEGO
          // joinRoom hazırlığı artıq başlamış olur.
          // Send acceptance immediately; both phones join media in parallel.
          // Waiting for this device's SDK startup here serializes the two joins
          // and adds several seconds before the caller can start connecting.
          patchCallUiState({ mode: 'connecting', hint: undefined });
          void joinMediaRoom(acceptedRoomId, acceptedCallType).catch((err) => {
            console.error('[ZIM] media room startup after accept failed:', err);
            patchCallUiState({ hint: 'Səs bağlantısı qurulur. Bir an gözləyin.' });
          });
          await zim.callAccept(callID, { extendedData: '' });
        })().catch((err) => {
          console.error('[ZIM] callAccept', err);
          stopCallUi('accept_failed');
        });
      },
      refuse: () => {
        void zim.callReject(callID, { extendedData: '' });
        stopCallUi('refused');
      },
    });

    // A native lock-screen action opens the app with an explicit accept/reject
    // command. Wait until ZIM has delivered the invitation and the UI callbacks
    // above exist, then consume the command exactly once.
    try {
      const params = new URLSearchParams(window.location.search);
      const nativeAction = params.get('gesbx_call_action');
      const nativeCallId = params.get('gesbx_call_id') || '';
      const matchesCall = !nativeCallId || nativeCallId === callID || nativeCallId === pendingSessionId;
      if ((nativeAction === 'accept' || nativeAction === 'reject') && matchesCall) {
        params.delete('gesbx_call_action');
        params.delete('gesbx_call_id');
        const cleanQuery = params.toString();
        window.history.replaceState(
          window.history.state,
          '',
          window.location.pathname + (cleanQuery ? '?' + cleanQuery : '') + window.location.hash
        );
        window.setTimeout(() => {
          const incoming = getCallUiState();
          if (incoming?.mode !== 'incoming' || pendingZimCallId !== callID) return;
          if (nativeAction === 'accept') incoming.accept?.();
          else incoming.refuse?.();
        }, 250);
      }
    } catch (error) {
      console.warn('[GESBX Calls] Native call action could not be consumed:', error);
    }

    // ZIM invitations may omit UserAvatar. Resolve the caller's public
    // GESBX profile by numeric app user ID so the real photo is displayed.
    const inviterProfileId = String(inviter.userID || '');
    if (/^\d{1,20}$/.test(inviterProfileId)) {
      void getUserProfile(inviterProfileId).then((profile) => {
        const current = getCallUiState();
        if (pendingZimCallId === callID && current?.mode === 'incoming' && profile?.avatar) {
          patchCallUiState({ peerAvatar: profile.avatar });
        }
      }).catch((error) => console.debug('[Call] caller profile photo lookup failed:', error));
    }
  });

  zim.on('callUserStateChanged', (_z, info) => {
    const list = (info.callUserList || []) as { userID?: string; state?: number }[];
    const uiMode = getCallUiState()?.mode;
    const inLive = uiMode === 'active' || uiMode === 'connecting';
    for (const user of list) {
      if (!user?.userID || user.userID === activeUserId) continue;
      if (user.state === 9) {
        const prev = getCallUiState();
        // ZEGO state 9 is a delivery state, not proof that the user's internet is offline.
        if (prev?.mode === 'outgoing') patchCallUiState({ hint: 'Zəng göndərilir…' });
      }
      if (user.state === 5) {
        const prev = getCallUiState();
        if (prev?.mode === 'outgoing' || prev?.mode === 'ringing') {
          setCallUiState({ ...prev, mode: 'ringing', hint: undefined });
        }
      }
      if (user.state === 1) {
        remoteZimUsers.add(user.userID);
        const prev = getCallUiState();
        if (prev && prev.mode !== 'active') setCallUiState({ ...prev, mode: 'connecting' });
        optionsRef.current.onOutgoingAccepted?.(user.userID);
        if (pendingRoomId) void joinMediaRoom(pendingRoomId, pendingCallType).catch(err => {
          console.error('[ZIM] outgoing media startup failed:', err);
          stopCallUi('media_join_failed');
        });
      }
      if (user.state === 2 || user.state === 6 || user.state === 10) {
        remoteZimUsers.delete(user.userID);
        if (!inLive) stopCallUi(`user_${user.state}`);
      }
      if (user.state === 3 || user.state === 7 || user.state === 8) {
        remoteZimUsers.delete(user.userID);
        if (inLive && remoteZimUsers.size === 0 && remoteRoomPeers <= 1) {
          stopCallUi('peer_quit');
        }
      }
    }
  });

  zim.on('callInvitationCancelled', () => stopCallUi('cancelled'));
  zim.on('callInvitationTimeout', () => stopCallUi('timeout'));
  zim.on('callInvitationEnded', () => stopCallUi('ended'));
}

function mediaRoomConfig(
  ZegoUIKitPrebuilt: ZegoUIKitModule['ZegoUIKitPrebuilt'],
  callType: CallType,
  onRoomJoined: () => void
) {
  return {
    container: getOrCreateZegoStage(),
    maxUsers: 12,
    scenario: {
      // Conference room: the default one-to-one mode silently rejects
      // the third participant even when ZIM's callingInvite succeeds.
      mode: ZegoUIKitPrebuilt.GroupCall,
      config: { role: ZegoUIKitPrebuilt.Host },
    },
    turnOnMicrophoneWhenJoining: true,
    turnOnCameraWhenJoining: callType === 'video' && joinWithCamera,
    useFrontFacingCamera: true,
    showMyCameraToggleButton: false,
    showMyMicrophoneToggleButton: false,
    showAudioVideoSettingsButton: false,
    showLeaveRoomButton: false,
    showMoreButton: false,
    showTextChat: false,
    showUserList: false,
    showScreenSharingButton: false,
    showLayoutButton: false,
    showPinButton: false,
    showPreJoinView: false,
    showLeavingView: false,
    showRoomTimer: false,
    sharedLinks: [],
    onJoinRoom: () => {
      unmuteKit(mediaZp);
      void unlockCallAudio();
      onRoomJoined();
    },
  };
}

async function joinMediaRoom(roomId: string, callType: CallType): Promise<void> {
  const rid = String(roomId || '');
  if (!rid) return;

  // ZIM-in callUserStateChanged və qəbul düyməsi eyni anda qoşulmanı başlada bilər.
  // Eyni otaq üçün yalnız bir ZEGO media join işləsin; paralel create/destroy
  // əməliyyatları mikrofonun gec açılmasına və səsin gec gəlməsinə səbəb olur.
  if (mediaZp && mediaRoomId === rid) {
    unmuteKit(mediaZp);
    return;
  }
  if (mediaJoinPromise) {
    if (mediaJoinRoomId === rid) return mediaJoinPromise;
    await mediaJoinPromise.catch(() => undefined);
    if (mediaZp && mediaRoomId === rid) {
      unmuteKit(mediaZp);
      return;
    }
  }

  const task = performJoinMediaRoom(rid, callType);
  mediaJoinPromise = task;
  mediaJoinRoomId = rid;
  try {
    await task;
  } finally {
    if (mediaJoinPromise === task) {
      mediaJoinPromise = null;
      mediaJoinRoomId = null;
    }
  }
}

async function performJoinMediaRoom(roomId: string, callType: CallType): Promise<void> {
  const rid = String(roomId || '');
  const uid = String(activeUserId || '');
  if (!rid || !uid || pendingRoomId !== rid) return;
  const startedAt = Date.now();
  if (mediaZp && mediaRoomId === rid) {
    unmuteKit(mediaZp);
    return;
  }

  stopRingtone();
  leaveMediaRoom(false, false);
  releaseMicForZego();
  void unlockCallAudio();

  /* Eyni user iki Express-ə login ola bilməz — siqnal instance-ı bağla, ZIM qalsın. */
  if (zpInstance) {
    destroyPrebuilt(zpInstance);
    zpInstance = null;
  }

  const { ZegoUIKitPrebuilt } = await loadZegoUIKit();
  const kitToken = await generateTestKitToken(
    ZegoUIKitPrebuilt,
    rid,
    uid,
    String(activeUserName || uid),
    activeAppProfileId
  );
  if (pendingRoomId !== rid || activeUserId !== uid) return;
  const zp = ZegoUIKitPrebuilt.create(kitToken);
  patchJoinRoom(zp);
  applyLiveStageStyle(getOrCreateZegoStage());
  mediaZp = zp;
  zpInstance = zp;
  mediaRoomId = rid;
  remoteRoomPeers = 0;
  const sdkJoinStartedAt = Date.now();
  patchCallUiState({ mode: 'connecting', hint: undefined });
  let joined = false;
  zp.joinRoom(mediaRoomConfig(ZegoUIKitPrebuilt, callType, () => {
    joined = true;
    if (mediaZp !== zp || pendingRoomId !== rid) return;
    console.info('[Zego] media join timing', { preparationMs: sdkJoinStartedAt - startedAt, sdkJoinMs: Date.now() - sdkJoinStartedAt });
    patchCallUiState({ mode: 'active', callType, hint: undefined });
  }));
  window.setTimeout(() => {
    if (!joined && mediaZp === zp && pendingRoomId === rid) {
      console.error('[Zego] Media room join timed out');
      stopCallUi('media_join_timeout');
    }
  }, 20_000);
  unmuteKit(zp);
  startMediaHarvest(pickExpress(zp));
  callSpeakerEnabled = true;
  applyCallSpeakerRoute();
  window.setTimeout(() => applyCallSpeakerRoute(), 350);
  window.setTimeout(() => applyCallSpeakerRoute(), 900);
  void (async () => {
    for (let i = 0; i < 20; i += 1) {
      if (mediaZp !== zp || pendingRoomId !== rid) return;
      unmuteKit(zp);
      const express = pickExpress(zp);
      if (express) {
        startMediaHarvest(express);
        express.on?.('roomUserUpdate', (...args: unknown[]) => {
          const updateType = args[1];
          const users = (Array.isArray(args[2]) ? args[2] : []) as { userID?: string }[];
          const n = users.filter((u) => u.userID && u.userID !== activeUserId).length;
          const left = updateType === 1 || String(updateType).toUpperCase() === 'DELETE';
          const added = updateType === 0 || String(updateType).toUpperCase() === 'ADD';
          if (added) remoteRoomPeers += n;
          if (left) remoteRoomPeers = Math.max(0, remoteRoomPeers - n);
          if (
            left &&
            remoteRoomPeers === 0 &&
            getCallUiState()?.mode === 'active' &&
            !hangupInFlight
          ) {
            stopCallUi('peer_left');
          }
        });
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  })();

  if (pendingSessionId) watchSession(pendingSessionId);

}

function leaveMediaRoom(releasePreview = true, restoreKit = false): void {
  const shared = Boolean(mediaZp && mediaZp === zpInstance);
  destroyPrebuilt(mediaZp);
  mediaZp = null;
  mediaRoomId = null;
  if (shared) zpInstance = null;
  hideZegoStage();
  if (releasePreview) releaseCallMedia();
  if (restoreKit && activeUserId && !mediaZp && !zpInstance) {
    const uid = activeUserId;
    const name = activeUserName || uid;
    window.setTimeout(() => {
      if (!zpInstance && !mediaZp && activeUserId === uid) {
        void initZegoCallKit(uid, name, optionsRef.current);
      }
    }, 200);
  }
}

export function getZegoLastInitError(): string | null {
  return lastInitError;
}

export async function initZegoCallKit(
  userId: string,
  userName: string,
  options: ZegoCallKitOptions = {}
): Promise<ZegoInstance | null> {
  optionsRef.current = { ...optionsRef.current, ...options };
  activeAppProfileId = String(userId || '').trim();

  const zegoUserId = String(toZegoUserId(userId));
  const zegoName = String(toZegoUserName(userName, userId));
  if (!zegoUserId) {
    lastInitError = 'Etibarlı istifadəçi ID-si yoxdur.';
    return null;
  }

  const configured = await ensureZegoConfig();
  if (!configured) {
    lastInitError = 'Zego konfiqurasiyası tapılmadı.';
    return null;
  }

  // Token Cloud Function-da imzalanır — public konfiqurasiya yoxdursa zəng başlamaz.
  if (!(await isZegoTokenServiceAvailable())) {
    lastInitError = 'Zego token Cloud Function konfiqurasiya edilməyib.';
    return null;
  }

  if (tableVoiceActive) {
    activeUserId = zegoUserId;
    activeUserName = zegoName;
    return zpInstance;
  }

  if (zpInstance && activeUserId === zegoUserId) {
    activeUserName = zegoName;
    return zpInstance;
  }

  if (zpInstance && activeUserId !== zegoUserId) {
    destroyZegoCallKit();
  }

  if (initPromise) return initPromise;

  initPromise = (async () => {
    lastInitError = null;
    try {
      const [uikitModule, zimModuleRaw] = await Promise.all([
        loadZegoUIKit(),
        import('zego-zim-web'),
      ]);
      const { ZegoUIKitPrebuilt } = uikitModule;
      // Next/Vercel dynamic-import interop can expose a package's named export
      // either on the module namespace or under default. Normalize both shapes.
      const zimModule = zimModuleRaw as unknown as {
        ZIM?: { getVersion?: () => string };
        default?: { ZIM?: { getVersion?: () => string }; getVersion?: () => string };
      };
      const ZIM =
        zimModule.ZIM ||
        zimModule.default?.ZIM ||
        zimModule.default;
      if (!ZIM || typeof ZIM.getVersion !== 'function') {
        throw new Error(
          'ZEGO ZIM modulu düzgün yüklənmədi (ZIM.getVersion tapılmadı). Tətbiqi yeniləyin və yenidən yoxlayın.'
        );
      }

      if (tableVoiceActive) {
        activeUserId = zegoUserId;
        activeUserName = zegoName;
        return zpInstance;
      }

      await requestCallNotificationPermission();

      const inviteRoomId = toZegoRoomId(zegoUserId, 'sig_');
      const [kitToken, zimToken] = await Promise.all([
        generateTestKitToken(ZegoUIKitPrebuilt, inviteRoomId, zegoUserId, zegoName, activeAppProfileId),
        fetchZegoTokenFromServer({ roomId: '', userId: zegoUserId, userName: zegoName, profileId: activeAppProfileId }),
      ]);
      if (!zimToken) throw new Error('ZEGO ZIM giriş tokeni alınmadı.');

      const zp = ZegoUIKitPrebuilt.create(kitToken);
      zp.addPlugins({ ZIM });
      patchJoinRoom(zp);

      const zim =
        (ZIM as unknown as { getInstance?: () => ZimLike }).getInstance?.() ||
        pickZimFromKit(zp);
      if (!zim) throw new Error('ZEGO ZIM bağlantısı yaradılmadı.');
      // Register invitation listeners BEFORE login. ZEGO can deliver an
      // offline call invitation immediately as login completes; binding after
      // login creates a race in which the first incoming-call event is lost.
      activeUserId = zegoUserId;
      activeUserName = zegoName;
      bindZimListeners(zim);
      await zim.login(zegoUserId, {
        userName: zegoName,
        token: zimToken,
        isOfflineLogin: false,
      });
      zimRef = zim;
      zpInstance = zp;
      return zp;
    } catch (err) {
      lastInitError = err instanceof Error ? err.message : 'Zego init xətası';
      console.error('[Zego] init failed:', err);
      zpInstance = null;
      zimRef = null;
      zimBound = false;
      activeUserId = '';
      activeUserName = '';
      return null;
    }
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

async function ensureZegoInviteeRegistered(
  appUserId: string,
  userName: string,
  userAvatar?: string
): Promise<void> {
  const cacheKey = inviteeRegistrationCacheKey(appUserId);
  if (hasCachedInviteeRegistration(cacheKey)) return;

  const pending = inviteeRegistrationPromises.get(cacheKey);
  if (pending) return pending;

  const task = (async () => {
    const user = auth.currentUser;
    if (!user) throw new Error('Firebase istifadəçi sessiyası tapılmadı.');
    const idToken = await user.getIdToken();
    const response = await fetch(`${ZEGO_SERVER_API}/register-user`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ userId: appUserId, callerProfileId: activeAppProfileId, userName, userAvatar: userAvatar || '' }),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.registered !== true) {
      const reason = String(data?.message || data?.error || `HTTP ${response.status}`);
      if (response.status === 404) {
        throw new Error('Zəng edilən şəxsin GESBX profili tapılmadı. Profil ID-sini yoxlayın.');
      }
      throw new Error(`Qarşı tərəfin ZEGO qeydiyyatı tamamlanmadı: ${reason}`);
    }
    cacheInviteeRegistration(cacheKey, true);
  })();

  inviteeRegistrationPromises.set(cacheKey, task);
  try {
    await task;
  } finally {
    if (inviteeRegistrationPromises.get(cacheKey) === task) {
      inviteeRegistrationPromises.delete(cacheKey);
    }
  }
}

/** Söhbət açılan kimi qarşı tərəfin ZIM qeydiyyatını arxa planda hazırlayır. */
export function prepareZegoCallInvitee(
  appUserId: string,
  userName: string,
  userAvatar?: string
): Promise<void> {
  return ensureZegoInviteeRegistered(appUserId, userName, userAvatar);
}

function isInviteeNotRegisteredError(error: unknown): boolean {
  let detail = '';
  try {
    detail = typeof error === 'string' ? error : JSON.stringify(error);
  } catch {
    detail = String(error);
  }
  detail += ` ${String(error)}`;
  return /107026|6000281|all called user not registered/i.test(detail);
}

export async function sendZegoCallInvitation(
  zp: ZegoInstance,
  params: {
    calleeId: string;
    calleeName: string;
    calleeAvatar?: string;
    callType: CallType;
    timeout?: number;
    joinCamera?: boolean;
    roomId?: string;
    callerAvatar?: string;
  }
): Promise<{ errorInvitees: { userID: string }[] }> {
  // Only enable camera when the caller explicitly obtained camera access.
  // A video-call invitation without camera permission must remain audio-only.
  setJoinWithCamera(params.callType === 'video' && Boolean(params.joinCamera));

  const calleeZegoId = toZegoUserId(params.calleeId);
  const roomId = toZegoRoomId(params.roomId || params.calleeId, 'c_');
  pendingZimCallId = '';
  pendingCalleeZegoId = calleeZegoId;
  pendingRoomId = roomId;
  pendingSessionId = params.roomId || '';
  pendingCallType = params.callType;
  if (pendingSessionId) watchSession(pendingSessionId);

  const payload: InvitePayload = {
    roomId,
    sessionId: pendingSessionId || undefined,
    callType: params.callType,
    peerName: activeUserName || undefined,
    peerAvatar: params.callerAvatar,
  };

  const hangupOutgoing = () => {
    const zimNow = getZim();
    if (zimNow && pendingZimCallId) {
      void zimNow.callCancel(pendingZimCallId, [calleeZegoId], { extendedData: '' });
    }
    stopCallUi('cancelled');
  };

  const ui = getCallUiState();
  if (!ui || ui.mode !== 'outgoing') {
    setCallUiState({
      mode: 'outgoing',
      callType: params.callType,
      peerName: params.calleeName,
      peerAvatar: params.calleeAvatar,
      cancel: hangupOutgoing,
    });
  } else {
    // Keep the resolved callee photo on the outgoing overlay even if the
    // overlay was opened a moment earlier with an empty chat-list avatar.
    patchCallUiState({
      cancel: hangupOutgoing,
      peerAvatar: params.calleeAvatar || ui.peerAvatar,
      hint: undefined,
    });
  }

  // Media tokeni zəng siqnalı ilə paralel alırıq; cavab gələnədək hazır olacaq.
  if (activeUserId) {
    void prefetchZegoToken({ roomId, userId: activeUserId, userName: activeUserName || activeUserId, profileId: activeAppProfileId })
      .catch((err) => patchCallUiState({ hint: err instanceof Error ? err.message : 'Zəng tokeni alınmadı.' }));
  }

  const zim = await waitForZim(zp);
  if (!zim) {
    throw new Error('Zəng siqnalı hazır deyil. Tətbiqi yenidən açıb cəhd edin.');
  }

  bindZimListeners(zim);

  // Registration is normally warmed up when the chat opens and cached locally.
  // Keep the server-side check as a safe fallback for first-time contacts.
  const registrationStartedAt = Date.now();
  await ensureZegoInviteeRegistered(params.calleeId, params.calleeName, params.calleeAvatar);
  const registrationMs = Date.now() - registrationStartedAt;

  const callTitle = params.callType === 'video' ? 'Gələn video zəng' : 'Gələn səsli zəng';
  const callBody = `${activeUserName || 'İstifadəçi'} sizə ${params.callType === 'video' ? 'video' : 'səsli'} zəng edir.`;
  const pushResourceId = String(process.env.NEXT_PUBLIC_ZEGO_PUSH_RESOURCE_ID || '').trim();
  const inviteConfig = {
    timeout: params.timeout ?? 180,
    mode: 1,
    enableNotReceivedCheck: true,
    extendedData: JSON.stringify(payload),
    // ZEGO ZIM offline push: resourceID must match a Data-message resource
    // configured for this ZEGO project in the Admin Console.
    pushConfig: {
      title: callTitle,
      content: callBody,
      payload: JSON.stringify({ type: 'call', callType: params.callType, callerId: activeUserId, callerName: activeUserName || 'İstifadəçi' }),
      ...(pushResourceId ? { resourcesID: pushResourceId } : {}),
    },
  };
  const inviteStartedAt = Date.now();
  let result: Awaited<ReturnType<typeof zim.callInvite>>;
  try {
    result = await zim.callInvite([calleeZegoId], inviteConfig);
  } catch (error) {
    // If ZEGO lost a previously registered account, repair registration once
    // and retry only for the known "user not registered" error.
    if (!isInviteeNotRegisteredError(error)) throw error;
    cacheInviteeRegistration(inviteeRegistrationCacheKey(params.calleeId), false);
    await ensureZegoInviteeRegistered(params.calleeId, params.calleeName, params.calleeAvatar);
    result = await zim.callInvite([calleeZegoId], inviteConfig);
  }
  console.info('[Zego] call invite timing', {
    zimReadyAndRegistrationMs: registrationMs,
    callInviteMs: Date.now() - inviteStartedAt,
  });

  let errors = result.errorUserList?.length ? result.errorUserList : result.errorInvitees || [];

  // ZIM may return failed invitees without including the numeric error code.
  // If any invitee failed, clear the persistent registration cache, repair the
  // server-side registration once, and retry the invitation once.
  if (errors.length) {
    cacheInviteeRegistration(inviteeRegistrationCacheKey(params.calleeId), false);
    await ensureZegoInviteeRegistered(params.calleeId, params.calleeName, params.calleeAvatar);
    result = await zim.callInvite([calleeZegoId], inviteConfig);
    errors = result.errorUserList?.length ? result.errorUserList : result.errorInvitees || [];
  }

  pendingZimCallId = result.callID;
  if (errors.length) {
    patchCallUiState({
      hint: isInviteeNotRegisteredError(errors)
        ? 'Qarşı tərəfin ZEGO qeydiyyatı yenilənmədi. Bir az sonra yenidən yoxlayın.'
        : 'Zəng dəvəti göndərildi; qarşı tərəfin tətbiqi oyadılır.',
    });
  }

  // ZIM can report the callee as offline when their app is closed. Still send
  // the authenticated FCM call alert so Android wakes the app and the user can
  // answer from the incoming-call screen after ZIM reconnects.
  // Never show a fallback FCM alert for a ZIM invitation that failed.
  // Otherwise the callee sees a ghost call with no invitation to accept.
  if (activeUserId && result.callID && errors.length === 0) {
    void sendPushNotification({
      senderId: activeAppProfileId || activeUserId,
      targetProfileId: params.calleeId,
      type: 'call',
      callType: params.callType,
      // Direct one-to-one calls may not have a Firestore call session ID.
      // The push API requires a non-empty targetId; use ZEGO's callID as the
      // stable fallback so the FCM alert is not rejected for direct calls.
      targetId: pendingSessionId || result.callID,
      eventId: `call_${result.callID}`,
      body: callBody,
    }).catch((error) => {
      console.warn('[Push] incoming call notification failed:', error);
      if (pendingZimCallId === result.callID && /NO_REGISTERED_DEVICE|NOTIFICATIONS_DISABLED/.test(String(error))) {
        patchCallUiState({ hint: 'Qarşı tərəfin fon zəng bildirişləri aktiv deyil.' });
      }
    });
  }
  return { errorInvitees: errors.map((u) => ({ userID: u.userID })) };
}

export function getZegoCallKitInstance(): ZegoInstance | null {
  return zpInstance;
}

export function isZegoCallKitReady(): boolean {
  return zpInstance !== null;
}

export function destroyZegoCallKit(): void {
  const hadInstance = zpInstance !== null || mediaZp !== null;
  leaveMediaRoom(true, false);
  destroyPrebuilt(zpInstance);
  zpInstance = null;
  zimRef = null;
  zimBound = false;
  activeUserId = null;
  activeAppProfileId = '';
  activeUserName = null;
  initPromise = null;
  pendingZimCallId = '';
  pendingSessionId = '';
  unwatchSession();
  if (hadInstance) setCallUiState(null);
}

type ZegoExpressLike = {
  muteMicrophone?: (mute: boolean) => void;
  muteSpeaker?: (mute: boolean) => void;
  enableCamera?: (enable: boolean) => void;
  mutePublishStreamVideo?: (mute: boolean) => void;
  on?: (ev: string, cb: (...args: unknown[]) => void) => void;
  startPlayingStream?: (id: string, opts?: Record<string, unknown>) => Promise<unknown>;
};

type ZegoKitAudio = ZegoInstance & {
  muteMicrophone?: (mute: boolean) => void;
  muteSpeaker?: (mute: boolean) => void;
};

function pickExpress(zp: unknown): ZegoExpressLike | null {
  if (!zp || typeof zp !== 'object') return null;
  const bag = zp as Record<string, unknown>;
  const nested = bag.core as Record<string, unknown> | undefined;
  const candidates = [bag.express, bag._express, bag.zg, bag.zego, nested?.express, nested?.zg];
  for (const candidate of candidates) {
    if (candidate && typeof candidate === 'object') return candidate as ZegoExpressLike;
  }
  return null;
}

function getExpress(): ZegoExpressLike | null {
  return pickExpress(mediaZp) || pickExpress(zpInstance);
}

function unmuteKit(zp: ZegoInstance | null): void {
  if (!zp) return;
  const kit = zp as ZegoKitAudio;
  try {
    kit.muteMicrophone?.(false);
  } catch {
    /* */
  }
  try {
    kit.muteSpeaker?.(false);
  } catch {
    /* */
  }
  const express = pickExpress(zp);
  try {
    express?.muteMicrophone?.(false);
  } catch {
    /* */
  }
  try {
    express?.muteSpeaker?.(false);
  } catch {
    /* */
  }
}

export function zegoHangUp() {
  const zim = getZim();
  const id = pendingZimCallId;
  const callee = pendingCalleeZegoId;
  const ringing = getCallUiState()?.mode === 'outgoing' || getCallUiState()?.mode === 'incoming';
  if (zim && id) {
    const cfg = { extendedData: '' };
    if (ringing) {
      const isIncoming = getCallUiState()?.mode === 'incoming';
      if (isIncoming) void zim.callReject(id, cfg).catch((err) => console.warn('[Zego] callReject failed:', err));
      else void zim.callCancel(id, callee ? [callee] : [], cfg).catch((err) => console.warn('[Zego] callCancel failed:', err));
    } else {
      const ender = zim.callEnd
        ? zim.callEnd(id, cfg)
        : zim.callQuit
          ? zim.callQuit(id, cfg)
          : Promise.resolve();
      void Promise.resolve(ender)
        .catch(() => zim.callQuit?.(id, cfg))
        .catch((err) => console.warn('[Zego] callEnd/callQuit failed:', err));
    }
  }
  try {
    mediaZp?.hangUp();
  } catch {
    /* ignore */
  }
  stopCallUi('hangup');
}

export function getActiveCallSessionId(): string {
  return pendingSessionId;
}

export async function inviteUserToActiveCall(
  appUserId: string,
  displayName: string,
  userAvatar?: string,
  callerAvatar?: string,
): Promise<void> {
  const zim = getZim();
  if (!zim) throw new Error('Zəng siqnalı hazır deyil.');
  const ui = getCallUiState();
  if (!ui || ui.mode !== 'active') {
    throw new Error('Üçüncü şəxsi əlavə etmək üçün əvvəlcə əsas zəng cavablandırılmalı və aktiv olmalıdır.');
  }
  const roomId = pendingRoomId || mediaRoomId;
  if (!roomId) throw new Error('Aktiv zəng otağı tapılmadı. Zəngi yenidən başladın.');
  const callId = pendingZimCallId;
  if (!callId || typeof zim.callingInvite !== 'function') {
    throw new Error('Bu zəng ZEGO konfrans rejimində açılmayıb. Üçüncü iştirakçı dəvəti mümkün olmadı.');
  }
  const zegoId = toZegoUserId(appUserId);
  if (!zegoId) throw new Error('İstifadəçi ID-si etibarsızdır.');
  if (zegoId === toZegoUserId(activeUserId || '')) {
    throw new Error('Özünüzü zəngə əlavə edə bilməzsiniz.');
  }
  // Newly invited users must be registered with ZIM before callingInvite;
  // direct calls already perform this warm-up, conference invites did not.
  await ensureZegoInviteeRegistered(appUserId, displayName, userAvatar);
  const payload: InvitePayload = {
    roomId,
    sessionId: pendingSessionId || undefined,
    callType: pendingCallType,
    peerName: activeUserName || displayName,
    peerAvatar: callerAvatar || undefined,
    conferenceInvite: true,
  };
  const result = await zim.callingInvite([zegoId], callId, { extendedData: JSON.stringify(payload) });
  if (result?.errorUserList?.length) {
    throw new Error('İstifadəçi onlayn deyil və ya dəvəti ala bilmədi.');
  }
}

export function zegoMuteMicrophone(muted: boolean) {
  muteLocalAudio(muted);
  getExpress()?.muteMicrophone?.(muted);
}

export function zegoMuteSpeaker(muted: boolean) {
  const el = document.getElementById('gesbx-remote-audio') as HTMLAudioElement | null;
  if (el) {
    // Do not mute the HTML audio element: Android's communication device
    // selection (earpiece/speaker) is responsible for physical routing.
    el.muted = false;
    el.volume = 1;
    void el.play().catch((error: unknown) => {
      console.debug('[zegoCallKit] Remote audio playback was blocked or interrupted.', error);
    });
  }
  callSpeakerEnabled = !muted;
  // Re-apply after ZEGO's audio engine has had time to change Android's route.
  applyCallSpeakerRoute();
  window.setTimeout(() => applyCallSpeakerRoute(), 300);
  getExpress()?.muteSpeaker?.(false);
}

export function zegoEnableCamera(on: boolean) {
  muteLocalVideo(!on);
  const express = getExpress();
  if (!express) return;
  if (express.enableCamera) {
    express.enableCamera(on);
    return;
  }
  express.mutePublishStreamVideo?.(!on);
}

let tableZp: ZegoInstance | null = null;
let tableRoomId: string | null = null;

function arenaVoiceRoomId(matchId: string, allianceId: string, voiceOwnerPlayerId: string): string {
  // Each combatant publishes to a private alliance-scoped room. Alliance
  // spectators join only their own fighter's room, so fighters never hear
  // one another, including friendly same-alliance sparring.
  return toZegoRoomId(`${String(matchId ?? '')}_${String(allianceId ?? '')}_${String(voiceOwnerPlayerId ?? '')}`, 'arena_');
}

function restoreCallKitAfterTable(): void {
  tableVoiceActive = false;
  const uid = activeUserId;
  const name = activeUserName;
  if (!uid) return;
  void initZegoCallKit(uid, name ?? uid, optionsRef.current);
}

export async function joinArenaVoiceRoom(input: {
  matchId: string;
  playerId: string;
  playerName: string;
  allianceId: string;
  voiceOwnerPlayerId: string;
  startMuted?: boolean;
  container: HTMLElement;
}): Promise<boolean> {
  const allianceId = String(input.allianceId || '').trim();
  const voiceOwnerPlayerId = String(input.voiceOwnerPlayerId || '').trim();
  if (!allianceId || !voiceOwnerPlayerId) return false;
  const configured = await ensureZegoConfig();
  if (!configured) return false;
  if (!(await isZegoTokenServiceAvailable())) return false;
  const primed = await primeCallMedia(false);
  releaseMediaStream(primed.stream);
  if (!primed.audio) return false;

  const roomId = String(arenaVoiceRoomId(input.matchId, allianceId, voiceOwnerPlayerId));
  const zegoUserId = String(toZegoUserId(input.playerId));
  const zegoName = String(toZegoUserName(input.playerName, input.playerId));
  if (!roomId || !zegoUserId) return false;

  if (tableZp && tableRoomId === roomId) return true;

  if (!activeUserId) {
    activeUserId = zegoUserId;
    activeUserName = zegoName;
  }

  tableVoiceActive = true;
  if (initPromise) {
    try {
      await initPromise;
    } catch {
      /* ignore */
    }
  }
  leaveArenaVoiceRoom({ restoreCallKit: false });
  destroyPrebuilt(zpInstance);
  zpInstance = null;
  initPromise = null;

  try {
    const { ZegoUIKitPrebuilt } = await loadZegoUIKit();
    const kitToken = await generateTestKitToken(
      ZegoUIKitPrebuilt,
      roomId,
      zegoUserId,
      zegoName,
      input.playerId,
      { matchId: input.matchId, allianceId, voiceOwnerPlayerId }
    );
    const zp = ZegoUIKitPrebuilt.create(kitToken);
    patchJoinRoom(zp);
    zp.joinRoom({
      container: input.container,
      showPreJoinView: false,
      turnOnMicrophoneWhenJoining: input.startMuted !== true,
      turnOnCameraWhenJoining: false,
      showMyCameraToggleButton: false,
      showMyMicrophoneToggleButton: true,
      showAudioVideoSettingsButton: false,
      showTextChat: false,
      showUserList: false,
      showScreenSharingButton: false,
      showLayoutButton: false,
      showPinButton: false,
      showRoomTimer: false,
      showLeavingView: false,
      maxUsers: 12,
      scenario: {
        mode: ZegoUIKitPrebuilt.GroupCall,
        config: { role: ZegoUIKitPrebuilt.Host },
      },
    });
    tableZp = zp;
    tableRoomId = roomId;
    return true;
  } catch (err) {
    console.error('[Zego] arena voice failed:', err);
    tableZp = null;
    tableRoomId = null;
    restoreCallKitAfterTable();
    return false;
  }
}

export function leaveArenaVoiceRoom(opts?: { restoreCallKit?: boolean }): void {
  const restore = opts?.restoreCallKit !== false;
  destroyPrebuilt(tableZp);
  tableZp = null;
  tableRoomId = null;
  if (restore) restoreCallKitAfterTable();
}

export function setArenaVoiceMuted(muted: boolean): void {
  const express = (tableZp as { express?: ZegoExpressLike } | null)?.express;
  express?.muteMicrophone?.(muted);
}