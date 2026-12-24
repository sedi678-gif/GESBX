import { httpsCallable } from 'firebase/functions';
import { getToken } from 'firebase/app-check';
import { getId, getInstallations } from 'firebase/installations';
import { Capacitor } from '@capacitor/core';
import { apiBaseUrl, app, appCheck, auth, functions, PlayIntegrity, requestPlayIntegrityToken, PLAY_INTEGRITY_ENABLED } from '@/firebase';
import { requireFirebaseAuth } from './firebaseAuth';

const androidProof = PlayIntegrity as {
  deviceKey(): Promise<{key: string}>;
  checkAccount(options: {uid: string; bind: boolean}): Promise<{allowed: boolean; bound: boolean; debug: boolean}>;
};
const deviceActions = new Set(['completeProfileRegistration', 'bindAndroidDevice', 'applyReferral', 'getMyReferralCode']);

export async function deviceHasAccount() {
  if (Capacitor.getPlatform() !== 'android') return false;
  return (await androidProof.checkAccount({uid: '', bind: false})).bound;
}

export async function verifyAndroidSession(uid: string, userId: string) {
  if (Capacitor.getPlatform() !== 'android') return;
  const state = await androidProof.checkAccount({uid, bind: false});
  if (!state.allowed) throw new Error('Bu telefonda yalnız əvvəlki hesabla giriş mümkündür.');
  // Debug builds can open existing profiles for testing. They cannot register
  // or earn referral rewards without a licensed Play verdict on the server.
  if (!state.debug) {
    await callSecureApi('/api/complete-profile-registration?operation=bindAndroidDevice', 'bindAndroidDevice', {userId});
  }
  if (auth.currentUser?.uid !== uid) throw new Error('Giriş sessiyası dəyişdi.');
  const paired = await androidProof.checkAccount({uid, bind: true});
  if (!paired.allowed) throw new Error('Bu telefon artıq başqa hesaba bağlıdır.');
}

type SecureEnvelope<T> = {
  operationId: string;
  payload: T;
  installationId: string;
  integrityToken?: string;
};

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => [key, stableValue((value as Record<string, unknown>)[key])]),
  );
}

function stableJson(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

function createOperationId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(20));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

async function hashRequest(value: unknown): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(stableJson(value)));
  const bytes = new Uint8Array(digest);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Server callable wrapper. Auth and App Check are attached by Firebase SDK;
 * Android additionally attaches a fresh Play Integrity token bound to this request.
 */
export async function callSecureFunction<TPayload extends Record<string, unknown>, TResult>(
  action: string,
  payload: TPayload,
  operationId = createOperationId(),
): Promise<TResult> {
  const user = await requireFirebaseAuth();
  if (!appCheck && process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR !== '1') {
    throw new Error('Firebase App Check qurulmayıb: Vercel Production mühitində NEXT_PUBLIC_FIREBASE_APP_CHECK_SITE_KEY adlı dəyişənə Google Cloud Fraud Defense-də yaradılmış reCAPTCHA Enterprise SITE KEY yazın, Firebase Console → App Check → Apps bölməsində Fraud Defense provider-i ilə qeydiyyatdan keçirin və yenidən deploy edin.');
  }
  if (appCheck) {
    try {
      await getToken(appCheck);
    } catch (error) {
      const reason = error instanceof Error ? ` (${error.message})` : '';
      throw new Error(`Firebase App Check tokeni alınmadı. Firebase Console-da Fraud Defense provider qeydiyyatında olan Enterprise site key-in Vercel Production-dakı NEXT_PUBLIC_FIREBASE_APP_CHECK_SITE_KEY ilə eyni olduğunu yoxlayın${reason}`);
    }
  }
  const uid = auth.currentUser?.uid || user.uid;
  const installationId = await getFirebaseInstallationId();
  const request: SecureEnvelope<TPayload> = { operationId, payload, installationId };

  if (Capacitor.isNativePlatform() && PLAY_INTEGRITY_ENABLED) {
    const requestHash = await hashRequest({ uid, action, operationId, payload, installationId });
    const integrityToken = await requestPlayIntegrityToken(requestHash);
    if (!integrityToken) throw new Error('Play Integrity bu cihazda aktiv deyil.');
    request.integrityToken = integrityToken;
  }

  const callable = httpsCallable<SecureEnvelope<TPayload>, TResult>(functions, action, {
    timeout: 30_000,
  });
  try {
    const result = await callable(request);
    return result.data;
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
    if (code === 'functions/internal') {
      console.error(`Secure Cloud Function ${action} failed internally:`, error);
      throw new Error('Serverdə müvəqqəti xəta baş verdi. Bir az sonra yenidən cəhd et.', { cause: error });
    }
    if (code === 'functions/not-found') {
      console.error(`Secure Cloud Function ${action} is not deployed:`, error);
      throw new Error('Bu funksiya hazırda əlçatan deyil. Bir az sonra yenidən cəhd et.', { cause: error });
    }
    const message = error instanceof Error ? error.message : String(error);
    const operation = code ? `${action} (${code})` : action;
    throw new Error(`${operation} uğursuz oldu: ${message}`, { cause: error });
  }
}

/** Secure Vercel API wrapper for server operations moved off Firebase Functions. */
async function callSecureApiInternal<TPayload extends Record<string, unknown>, TResult>(
  path: string,
  action: string,
  payload: TPayload,
  operationId = createOperationId(),
): Promise<TResult> {
  const user = await requireFirebaseAuth();
  if (!appCheck) {
    throw new Error('Firebase App Check qurulmayıb. Qeydiyyat API-sinə təhlükəsiz qoşulmaq mümkün deyil.');
  }
  let appCheckToken: string;
  try {
    // Reuse the SDK-cached token. Forcing a fresh token on every request can
    // trigger Firebase App Check 429 rate_limited responses.
    appCheckToken = (await getToken(appCheck)).token;
  } catch (error) {
    const reason = error instanceof Error ? ` (${error.message})` : '';
    throw new Error(`Firebase App Check tokeni alınmadı${reason}`);
  }
  const uid = auth.currentUser?.uid || user.uid;
  const installationId = await getFirebaseInstallationId();
  const needsDevice = deviceActions.has(action);
  if (needsDevice) {
    if (Capacitor.getPlatform() !== 'android') throw new Error('Bu əməliyyat üçün Google Play-dən quraşdırılmış Android tətbiqi lazımdır.');
    const proof = await androidProof.deviceKey().catch(() => { throw new Error('Cihaz tanınmadı. Tətbiqi yeniləyin.'); });
    payload = { ...payload, deviceKey: proof.key };
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${await user.getIdToken()}`,
    'Content-Type': 'application/json',
    'X-Firebase-AppCheck': appCheckToken,
    'X-Firebase-Installation-Id': installationId,
    'Idempotency-Key': operationId,
  };
  if (needsDevice || (Capacitor.isNativePlatform() && PLAY_INTEGRITY_ENABLED)) {
    const requestHash = await hashRequest({ uid, action, operationId, payload, installationId });
    const integrityToken = await requestPlayIntegrityToken(requestHash);
    if (!integrityToken) throw new Error('Play Integrity bu cihazda aktiv deyil.');
    headers['X-Play-Integrity'] = integrityToken;
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  let response: Response;
  try {
    // Avoid AbortSignal.timeout(): it is missing in some Android WebViews.
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25_000);
    try {
      response = await fetch(`${apiBaseUrl}${normalizedPath}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (error) {
    const timedOut = error instanceof Error
      && (error.name === 'TimeoutError' || error.name === 'AbortError');
    if (timedOut) {
      throw new Error('Server 25 saniyə ərzində cavab vermədi. Sorğu tamamlanmadı; bir az sonra yenidən cəhd edin.');
    }
    throw new Error('Creator aktivləşdirmə sorğusu serverə çatmadı. İnternet bağlantısını yoxlayıb yenidən cəhd edin.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = result && typeof result.error === 'string' ? result.error : 'REQUEST_FAILED';
    if (code === 'DEVICE_ALREADY_BOUND') throw new Error('Bu telefon artıq başqa hesaba bağlıdır.');
    if (code === 'DEVICE_PROOF_REQUIRED' || code.startsWith('PLAY_INTEGRITY_')) throw new Error('Google Play cihazı və ya tətbiqi təsdiqləmədi. Rəsmi versiyanı yoxlayın.');
    if (code === 'APP_CHECK_PROJECT_MISMATCH') {
      throw new Error(
        'Firebase App Check layihəsi serverlə uyğun gəlmir. gesbx-c4312-dəki Web App üçün App Check-i aktiv edin, Vercel-də FIREBASE_SERVICE_ACCOUNT_JSON-u həmin layihəyə uyğunlaşdırın və yenidən deploy edin.',
      );
    }
    if (code === 'APP_CHECK_INVALID') {
      throw new Error(
        'Firebase App Check tokeni serverdə təsdiqlənmədi. Firebase App Check Web site key və Vercel server parametrlərini yoxlayın.',
      );
    }
    if (code === 'FIREBASE_SERVICE_ACCOUNT_MISSING') {
      throw new Error(
        'Qeydiyyat serveri qurulmayıb: Vercel Environment Variables bölməsində gesbx-c4312 layihəsinə aid FIREBASE_SERVICE_ACCOUNT_JSON əlavə edin və Vercel-i yenidən deploy edin.',
      );
    }
    if (code === 'FIREBASE_SERVICE_ACCOUNT_INVALID'
      || code === 'FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH') {
      throw new Error(
        'Qeydiyyat serverinin Firebase açarı etibarsızdır və ya başqa layihəyə aiddir. Vercel-də FIREBASE_SERVICE_ACCOUNT_JSON dəyərinin tam, düzgün JSON olduğunu və gesbx-c4312 layihəsindən yaradıldığını yoxlayın.',
      );
    }
    if (code === 'FIREBASE_AUTH_VERIFIER_UNAVAILABLE') {
      throw new Error(
        'Firebase serverində istifadəçi təsdiqlənmədi. Vercel deployment logs-da Firebase Auth yoxlama xətasını araşdırın.',
      );
    }
    const boostErrors: Record<string, string> = {
      BOOST_PRICE_CHANGED: 'Boost qiyməti dəyişib. Yenilənmiş qiyməti yoxla.',
      BOOST_DURATION_INVALID: 'Bu Boost müddəti artıq uyğun deyil.',
      BOOST_OPERATION_MISMATCH: 'Boost əməliyyatı uyğun gəlmir.',
      BOOST_VIDEO_INVALID: 'Seçilmiş video mövcud deyil və ya təsdiqlənməyib.',
      BOOST_VIDEO_EXPIRES: 'Videonun paylaşım müddəti bu Boost üçün kifayət etmir.',
      XP_MODE_DISABLED: 'XP rejimi söndürülüb.',
      INSUFFICIENT_XP: 'Kifayət qədər XP yoxdur.',
    };
    if (action === 'purchaseDiscoverBoost' && boostErrors[code]) throw Object.assign(new Error(boostErrors[code]), { code });
    if (code === 'ACCOUNT_FUNDS_PENDING') throw new Error('Hesabda balans və ya tamamlanmamış ödəniş var. Silməzdən əvvəl dəstəyə müraciət edin.');
    if (code === 'LEAVE_ALLIANCE_FIRST') throw new Error('Hesabı silməzdən əvvəl ittifaq üzvlüyünü dayandırın.');
    if (code === 'RECENT_LOGIN_REQUIRED') throw new Error('Təhlükəsizlik üçün şifrənizi yenidən təsdiqləyin.');
    if (code === 'ACCOUNT_RESTRICTED') throw new Error('Hesab məhdudlaşdırılıb. Dəstəyə müraciət edin.');
    if (code === 'ACCOUNT_MEDIA_CLEANUP_FAILED' || code === 'ACCOUNT_MEDIA_INVALID') throw new Error('Media silinməsi tamamlanmadı. Yenidən cəhd edin və ya dəstəyə müraciət edin.');
    if (code === 'REFERRALS_UNAVAILABLE') {
      throw new Error('Dəvət məlumatları hazırda yüklənmir. Bir az sonra yenidən cəhd et.');
    }
    if (code === 'EMAIL_VERIFICATION_REQUIRED') {
      throw new Error('Dəvət kodunu tətbiq etmək üçün əvvəlcə e-poçtunuzu təsdiqləyin.');
    }
    if (code === 'REFERRAL_CODE_NOT_FOUND') {
      throw new Error('Bu dəvət kodu tapılmadı. Kodu yoxlayıb yenidən daxil edin.');
    }
    if (code === 'REFERRAL_ALREADY_APPLIED') {
      throw new Error('Bu hesab artıq dəvət kodundan istifadə edib.');
    }
    if (code === 'REFERRAL_SELF_USE') {
      throw new Error('Öz dəvət kodunuzdan istifadə edə bilməzsiniz.');
    }
    if (code === 'REFERRAL_DAILY_LIMIT') {
      throw new Error('Bu dəvət kodu üçün gündəlik limit dolub.');
    }
    if (code === 'XP_STATISTICS_UNAVAILABLE' || code === 'FIRESTORE_QUOTA_EXCEEDED') {
      throw new Error(code === 'FIRESTORE_QUOTA_EXCEEDED' ? 'Firebase sorğu limiti dolub. Bir az sonra yenidən yoxlayın.' : 'XP statistikası hazırda yüklənmədi. Yenidən cəhd edin.');
    }
    if (code === 'PROFILE_OWNER_MISMATCH' || code === 'PROFILE_UNAVAILABLE') throw new Error('Bu profilin XP məlumatına giriş mümkün deyil.');
    if (code === 'XP_MODE_UPDATE_FAILED') {
      throw new Error('XP rejimini dəyişmək alınmadı. Yenidən cəhd et.');
    }
    if (code === 'INSUFFICIENT_BALANCE') {
      throw new Error('Balansınızda VIP Creator almaq üçün kifayət qədər məbləğ yoxdur. VIP Creator qiyməti 30 AZN-dir.');
    }
    if (code === 'PROFILE_NOT_VERIFIED') {
      throw new Error('Profiliniz serverdə təsdiqlənməyib. Əvvəlcə profil təsdiqini tamamlayın.');
    }
    if (code === 'PROFILE_NOT_BOUND') {
      throw new Error('Profil təhlükəsiz şəkildə bağlanmayıb. Hesabdan çıxıb yenidən daxil ol.');
    }
    if (code === 'PROFILE_NOT_FOUND') {
      throw Object.assign(
        new Error('Bu Firebase hesabına bağlı oyunçu profili tapılmadı. Profilin yaradıldığı hesabla yenidən daxil ol.'),
        { code },
      );
    }
    if (code === 'PROFILE_LINK_MISMATCH') {
      throw new Error('Firebase hesabı ilə oyunçu profilinin bağlantısı uyğun gəlmir. Profilin sahibi olan hesabla daxil ol.');
    }
    if (code === 'ADMIN_BOOTSTRAP_NOT_CONFIGURED') {
      throw new Error('Admin rolu hələ qurulmayıb. Vercel-də yalnız admin Firebase UID-si üçün ADMIN_FIREBASE_UIDS dəyişənini əlavə edib redeploy edin.');
    }
    if (code === 'ADMIN_PROFILE_NOT_BOUND' || code === 'ADMIN_REVIEW_FORBIDDEN') {
      throw new Error('Bu Firebase hesabının admin profilinə icazəsi yoxdur. Admin hesabı və ID 98 bağlantısını yoxlayın.');
    }
    if (code === 'POST_NOT_PENDING') {
      throw new Error('Bu paylaşım artıq yoxlama növbəsində deyil. Növbəni yeniləyin.');
    }
    if (code === 'MEDIA_INCOMPLETE' || code === 'MEDIA_INVALID' || code === 'MEDIA_TOO_LARGE') {
      throw new Error('Paylaşım mediası natamam və ya düzgün formatda deyil; onu təsdiqləmək mümkün olmadı.');
    }
    if (code === 'POST_MODERATION_UNAVAILABLE') {
      throw new Error('Paylaşım yoxlama xidməti hazırda əlçatan deyil. Vercel deployment loglarını yoxlayın.');
    }
    throw new Error(`${action} uğursuz oldu: ${code}`);
  }
  return result as TResult;
}

/**
 * Bound the entire secure-request preparation, not just fetch().
 * Firebase Auth, App Check (including native Play Integrity), and installation
 * ID acquisition can otherwise leave the Creator button spinning forever.
 */
export async function callSecureApi<TPayload extends Record<string, unknown>, TResult>(
  path: string,
  action: string,
  payload: TPayload,
  operationId = createOperationId(),
): Promise<TResult> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      callSecureApiInternal<TPayload, TResult>(path, action, payload, operationId),
      new Promise<TResult>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error(
          'Təhlükəsiz bağlantı 30 saniyə ərzində tamamlanmadı. Firebase App Check və ya server cavab vermir. Yenidən cəhd edin.',
        )), 30_000);
      }),
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export function createSecureOperationId(): string {
  return createOperationId();
}

export function getFirebaseInstallationId(): Promise<string> {
  return getId(getInstallations(app));
}
