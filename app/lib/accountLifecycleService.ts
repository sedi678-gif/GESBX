import { EmailAuthProvider, reauthenticateWithCredential, signOut } from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '@/firebase';
import { SUPER_ADMIN_ID } from './adminConfig';
import { notifyUserIdChanged } from './userId';
import { callSecureApi } from './secureFunctions';

export type AccountStatus = {
  exists: boolean;
  frozen: boolean;
  banned: boolean;
};

const GUEST_IDS = new Set(['', 'anonim_user_id', 'guest']);

export function isRealAccountId(userId: string | null | undefined): boolean {
  const id = String(userId || '').trim();
  if (!id || GUEST_IDS.has(id)) return false;
  return /^\d+$/.test(id);
}

export async function getAccountStatus(userId: string): Promise<AccountStatus> {
  if (!isRealAccountId(userId)) {
    return { exists: false, frozen: false, banned: false };
  }
  const snap = await getDoc(doc(db, 'users', userId));
  if (!snap.exists()) return { exists: false, frozen: false, banned: false };
  const data = snap.data() as Record<string, unknown>;
  return {
    exists: true,
    frozen: Boolean(data.frozen),
    banned: Boolean(data.banned),
  };
}

export function listenAccountStatus(
  userId: string,
  callback: (status: AccountStatus) => void
): Unsubscribe {
  if (!isRealAccountId(userId)) {
    callback({ exists: false, frozen: false, banned: false });
    return () => {};
  }

  return onSnapshot(
    doc(db, 'users', userId),
    (snap) => {
      if (!snap.exists()) {
        callback({ exists: false, frozen: false, banned: false });
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      callback({
        exists: true,
        frozen: Boolean(data.frozen),
        banned: Boolean(data.banned),
      });
    },
    (error) => console.warn('Account status unavailable', error.code)
  );
}

export async function freezeOwnAccount(userId: string): Promise<void> {
  if (!isRealAccountId(userId)) throw new Error('Hesab tapılmadı');
  await callSecureApi<{ action: string }, { frozen: boolean }>('/api/account-lifecycle', 'accountLifecycle', { action: 'freeze' });
}

export async function unfreezeOwnAccount(userId: string): Promise<void> {
  if (!isRealAccountId(userId)) throw new Error('Hesab tapılmadı');
  await callSecureApi<{ action: string }, { frozen: boolean }>('/api/account-lifecycle', 'accountLifecycle', { action: 'unfreeze' });
}

export function clearLocalAccountSession(userId?: string) {
  if (typeof window === 'undefined') return;
  try {
    for (const key of ['app_current_user_v6', 'app_user_alliance_name', 'app_user_alliance_fortress_level', 'gesbx_call_settings_v1', ...(userId ? [`gesbx_user_settings_v1_${userId}`] : [])]) localStorage.removeItem(key);
  } catch { /* restricted device storage */ }
  notifyUserIdChanged();
}

export async function deleteOwnAccount(userId: string, password: string): Promise<void> {
  if (!isRealAccountId(userId)) throw new Error('Hesab tapılmadı');
  if (String(userId).trim() === SUPER_ADMIN_ID) {
    throw new Error('Admin hesabı silinə bilməz');
  }

  if (!auth.currentUser || auth.currentUser.isAnonymous) {
    throw new Error('Hesab silmək üçün e-poçt hesabına daxil olun.');
  }
  const current = auth.currentUser;
  if (!current.email || !current.providerData.some(p => p.providerId === 'password')) throw new Error('Hesabı silmək üçün e-poçt və şifrə ilə daxil olun.');
  await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, password));
  await current.getIdToken(true);
  const result = await callSecureApi<{ action: string }, { deleted: boolean; reviewPending?: boolean }>('/api/account-lifecycle', 'accountLifecycle', { action: 'delete' });
  if (result.reviewPending) throw new Error('Sorğun adminə göndərildi. Balans yoxlanana qədər hesabın və pulun qorunacaq.');
  if (!result.deleted) throw new Error('Hesab hələ silinməyib.');
  await signOut(auth).catch(() => undefined);
  try { localStorage.removeItem('explore-v1:' + userId); } catch { /* storage restricted */ }
  clearLocalAccountSession(userId);
}
