"use client";



import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';

import { verifyAndroidSession } from '@/app/lib/secureFunctions';
import { Capacitor } from '@capacitor/core';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';

import { collection, doc, getDocs, limit, onSnapshot, query, runTransaction, where } from 'firebase/firestore';

import { auth, db } from '@/firebase';

import { ensurePlayerProfile, reconcilePlayerIdentity } from '@/app/components/alliance/allianceService';

import { ensureFirebaseAuth } from '@/app/lib/firebaseAuth';

import { PlayerProfile } from '@/app/components/alliance/types';

import { getLocalProfileUserId, getLocalProfileDisplayName } from '@/app/lib/userId';

import {

  resolvePlayerManat,

  manatWritePatch,

  clearLegacyBalanceStorage,

} from '@/app/lib/manat';



interface UserContextType {

  user: User | null;

  userId: string;

  manat: number;

  manatReady: boolean;

  playerProfile: PlayerProfile | null;

  addManat: (amount: number) => Promise<void>;

  spendManat: (amount: number) => Promise<boolean>;

  applyManatDelta: (delta: number) => void;

  refreshUserId: () => void;

  authReady: boolean;

}



const UserContext = createContext<UserContextType | undefined>(undefined);

const profileIdRecoveryInFlight = new Map<string, Promise<string | null>>();

function resolveUserId(firebaseUser: User | null): string {

  const localId = firebaseUser?.uid ? getLocalProfileUserId(firebaseUser.uid) : null;

  if (localId && /^\d{1,20}$/.test(localId)) return localId;

  // A Firebase UID is not a public GESBX profile ID. Until a numeric
  // profile is restored or created, keep the app in the unregistered state.
  return 'anonim_user_id';

}

/**
 * Recover the numeric public profile ID if the local cache is missing or
 * belongs to a different Firebase account. Never substitute the Firebase UID.
 */
async function recoverProfileUserId(firebaseUser: User): Promise<string | null> {
  const pending = profileIdRecoveryInFlight.get(firebaseUser.uid);
  if (pending) return pending;
  const recovery = recoverProfileUserIdOnce(firebaseUser);
  profileIdRecoveryInFlight.set(firebaseUser.uid, recovery);
  try {
    return await recovery;
  } finally {
    if (profileIdRecoveryInFlight.get(firebaseUser.uid) === recovery) {
      profileIdRecoveryInFlight.delete(firebaseUser.uid);
    }
  }
}

async function recoverProfileUserIdOnce(firebaseUser: User): Promise<string | null> {
  const cached = getLocalProfileUserId(firebaseUser.uid);
  if (cached && /^\d{1,20}$/.test(cached)) return cached;

  const profiles = await getDocs(query(
    collection(db, 'users'),
    where('firebaseUid', '==', firebaseUser.uid),
    limit(1)
  ));
  const profile = profiles.docs.find((item) => /^\d{1,20}$/.test(item.id));
  if (!profile) return null;

  const profileId = profile.id;
  try {
    // Do not overwrite a fully restored profile with an ID-only placeholder.
    if (auth.currentUser?.uid !== firebaseUser.uid) return null;
    const current = JSON.parse(localStorage.getItem('app_current_user_v6') || 'null');
    if (current?.firebaseUid !== firebaseUser.uid || String(current?.id) !== profileId) {
      const data = profile.data();
      localStorage.setItem('app_current_user_v6', JSON.stringify({
        id: profileId, firebaseUid: firebaseUser.uid,
        name: data.name || data.displayName || '', surname: data.surname || '',
        profileNeedsHydration: true,
      }));
    }
  } catch {
    // The in-memory identity remains usable if browser storage is unavailable.
  }
  return profileId;
}



function resolveDisplayName(firebaseUser: User | null): string {

  if (firebaseUser?.displayName) return firebaseUser.displayName;

  if (firebaseUser?.email) return firebaseUser.email;

  return getLocalProfileDisplayName();

}



export function UserProvider({ children }: { children: React.ReactNode }) {

  const [user, setUser] = useState<User | null>(null);

  const [userId, setUserId] = useState('anonim_user_id');

  const [manat, setManat] = useState(0);

  const [manatReady, setManatReady] = useState(false);

  const [playerProfile, setPlayerProfile] = useState<PlayerProfile | null>(null);

  const [profileReady, setProfileReady] = useState(false);
  const [deviceError, setDeviceError] = useState('');
  const [retryDevice, setRetryDevice] = useState(0);

  const [authInitialized, setAuthInitialized] = useState(false);

  const pendingManatDeltaRef = useRef(0);



  const refreshUserId = useCallback(() => {

    setUserId(resolveUserId(user));

  }, [user]);



  const applyManatDelta = useCallback((delta: number) => {

    if (!delta) return;

    pendingManatDeltaRef.current += delta;

    setManat((prev) => Math.max(0, prev + delta));

  }, []);



  useEffect(() => {

    let active = true;
    clearLegacyBalanceStorage();

    const applyId = () => {
      const currentUser = auth.currentUser;
      const localId = currentUser?.uid ? getLocalProfileUserId(currentUser.uid) : null;
      const validLocalId = localId && /^\d{1,20}$/.test(localId) ? localId : null;
      setUserId(validLocalId || 'anonim_user_id');
      if (currentUser?.uid && !validLocalId) {
        void recoverProfileUserId(currentUser).then((restoredId) => {
          if (active && auth.currentUser?.uid === currentUser.uid) {
            setUserId(restoredId || 'anonim_user_id');
          }
        }).catch((error) => {
          console.error('Profil ID-si bərpa edilmədi:', error);
        });
      }
    };

    applyId();
    window.addEventListener('gesbx_user_updated', applyId);
    window.addEventListener('storage', applyId);

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (!active) return;
      setUser(firebaseUser);
      const localId = firebaseUser?.uid ? getLocalProfileUserId(firebaseUser.uid) : null;
      const validLocalId = localId && /^\d{1,20}$/.test(localId) ? localId : null;
      setUserId(validLocalId || resolveUserId(firebaseUser));
      if (firebaseUser?.uid && !validLocalId) {
        void recoverProfileUserId(firebaseUser).then((restoredId) => {
          if (active && auth.currentUser?.uid === firebaseUser.uid) {
            setUserId(restoredId || 'anonim_user_id');
          }
        }).catch((error) => {
          console.error('Profil ID-si bərpa edilmədi:', error);
        });
      }
    });

    // Wait for persisted Gmail auth (or completed anonymous auth) before
    // allowing any Firestore player-profile read.
    void ensureFirebaseAuth()
      .then((firebaseUser) => {
        if (!active) return;
        setUser(firebaseUser);
        const localId = firebaseUser?.uid ? getLocalProfileUserId(firebaseUser.uid) : null;
        const validLocalId = localId && /^\d{1,20}$/.test(localId) ? localId : null;
        setUserId(validLocalId || resolveUserId(firebaseUser));
        setAuthInitialized(true);
        if (firebaseUser?.uid && !validLocalId) {
          void recoverProfileUserId(firebaseUser).then((restoredId) => {
            if (active && auth.currentUser?.uid === firebaseUser.uid) {
              setUserId(restoredId || 'anonim_user_id');
            }
          }).catch((error) => {
            console.error('Profil ID-si bərpa edilmədi:', error);
          });
        }
      })
      .catch((error) => {
        console.error('Firebase Auth ilkinləşdirilmədi:', error);
        if (active) setAuthInitialized(true);
      });

    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('gesbx_user_updated', applyId);
      window.removeEventListener('storage', applyId);
    };
  }, []);



  const accountKey = JSON.stringify([authInitialized, user?.uid, userId]);
  const [previousAccount, setPreviousAccount] = useState(accountKey);
  if (previousAccount !== accountKey) {
    const guest = authInitialized && (!user || !userId || userId === 'anonim_user_id');
    setPreviousAccount(accountKey);
    setDeviceError('');
    setManat(0); setPlayerProfile(null); setManatReady(guest); setProfileReady(guest);
  }
  useEffect(() => {
    if (!authInitialized || !user || !userId || userId === 'anonim_user_id') return;
    const displayName = resolveDisplayName(user);

    let cancelled = false;
    let unsub: (() => void) | undefined;

    const startPlayerProfile = async () => {
      try {
        if (!user.isAnonymous && Capacitor.getPlatform() === 'android') {
          try {
            await verifyAndroidSession(user.uid, userId);
          } catch (error) {
            if (!cancelled) setDeviceError(error instanceof Error && !error.message.includes('not implemented') ? error.message : 'Tətbiqi son versiyaya yeniləyin.');
            return;
          }
          if (cancelled) return;
        }
        // Device verification is complete. Independent profile reads can now start.
        setProfileReady(true);
        let provisionStarted = false;
        const ref = doc(db, 'players', userId);

        unsub = onSnapshot(
          ref,
          (snap) => {
            if (cancelled || auth.currentUser?.uid !== user.uid) return;
            if (!snap.exists() && snap.metadata.fromCache) return;
            if (!snap.exists() && !provisionStarted) {
              provisionStarted = true;
              void ensurePlayerProfile(userId, displayName, user.uid).catch(error => {
                console.error('Profilin hazırlanması alınmadı', error);
              });
            }
            if (snap.exists()) {
              const raw = snap.data() as Record<string, unknown>;
              const nextManat = resolvePlayerManat(raw);
              setPlayerProfile({ ...(raw as unknown as PlayerProfile), odId: userId, manat: nextManat });
              pendingManatDeltaRef.current = 0;
              setManat(nextManat);
            } else {
              setPlayerProfile(null);
              pendingManatDeltaRef.current = 0;
              setManat(0);
            }
            setManatReady(true);
          },
          (err) => {
            console.error('Firebase players dinləyicisi xətası:', err);
            setManatReady(true);
          }
        );
      } catch (err) {
        console.error('Firebase player profili yaradılmadı və ya oxunmadı:', err);
        if (!cancelled) {
          setPlayerProfile(null);
          setManatReady(true);
          setProfileReady(true);
        }
      }
    };

    void startPlayerProfile();

    return () => {
      cancelled = true;
      unsub?.();
    };

  }, [authInitialized, userId, user, retryDevice]);



  useEffect(() => {

    if (!userId || userId === 'anonim_user_id' || !/^\d+$/.test(userId)) return;

    if (!user?.uid || user.uid === userId) return;



    const reconcileKey = `player_reconciled_${userId}_${user.uid}`;

    if (typeof window !== 'undefined' && sessionStorage.getItem(reconcileKey) === '1') return;



    void reconcilePlayerIdentity(userId, user.uid, resolveDisplayName(user)).then(() => {

      if (typeof window !== 'undefined') sessionStorage.setItem(reconcileKey, '1');

    });

  }, [userId, user]);



  const addManat = useCallback(

    async (amount: number) => {

      if (amount <= 0 || !userId || userId === 'anonim_user_id') return;

      applyManatDelta(amount);

      const ref = doc(db, 'players', userId);

      try {

        await runTransaction(db, async (tx) => {

          const snap = await tx.get(ref);

          const current = snap.exists()

            ? resolvePlayerManat(snap.data() as Record<string, unknown>)

            : 0;

          tx.set(ref, { ...manatWritePatch(current + amount), updatedAt: Date.now() }, { merge: true });

        });

      } catch (err) {

        applyManatDelta(-amount);

        throw err;

      }

    },

    [userId, applyManatDelta]

  );



  const spendManat = useCallback(

    async (amount: number) => {

      if (amount <= 0 || !userId || userId === 'anonim_user_id') return false;

      applyManatDelta(-amount);

      const ref = doc(db, 'players', userId);

      try {

        await runTransaction(db, async (tx) => {

          const snap = await tx.get(ref);

          const current = snap.exists()

            ? resolvePlayerManat(snap.data() as Record<string, unknown>)

            : 0;

          if (current < amount) throw new Error('insufficient');

          tx.set(ref, { ...manatWritePatch(current - amount), updatedAt: Date.now() }, { merge: true });

        });

        return true;

      } catch {

        applyManatDelta(amount);

        return false;

      }

    },

    [userId, applyManatDelta]

  );



  const value: UserContextType = {

    user,

    userId,

    manat,

    manatReady,

    playerProfile,

    addManat,

    spendManat,

    applyManatDelta,

    refreshUserId,

    authReady: authInitialized,

  };



  if (user && !user.isAnonymous && userId !== 'anonim_user_id' && !profileReady && Capacitor.getPlatform() === 'android') {
    return <main style={{padding: '18vh 24px', textAlign: 'center', color: 'white', background: '#080c20', minHeight: '100dvh'}}>
      <p role="status">{deviceError || 'Cihaz yoxlanılır…'}</p>
      {deviceError && <>
        <button onClick={() => {setDeviceError(''); setRetryDevice(value => value + 1);}}>Yenidən yoxla</button>
        <button onClick={() => void signOut(auth)}>Çıxış</button>
      </>}
    </main>;
  }

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;

}



export function useUser() {

  const context = useContext(UserContext);

  if (!context) {

    throw new Error('useUser must be used within a UserProvider');

  }

  return context;

}


