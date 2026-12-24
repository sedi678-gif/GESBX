"use client";

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useUser } from '@/context/UserContext';
import {
  acceptSoloArenaInvite,
  listenIncomingSoloArenaInvite,
  rejectSoloArenaInvite,
  type IncomingSoloArenaInvite,
} from '@/app/lib/soloArenaQueueService';
import styles from './ArenaInviteBanner.module.css';

export default function ArenaInviteBanner() {
  const { user, userId } = useUser();
  if (!user?.uid || !/^\d{1,20}$/.test(userId)) return null;
  return <AccountArenaInviteBanner key={user.uid + ":" + userId} uid={user.uid} userId={userId} />;
}

function AccountArenaInviteBanner({ uid, userId }: { uid: string; userId: string }) {
  const router = useRouter();
  const [invite, setInvite] = useState<IncomingSoloArenaInvite | null>(null);
  const [now, setNow] = useState(0);
  const remaining = invite ? Math.max(0, Math.ceil((invite.expiresAt - now) / 1000)) : 0;
  const [busy, setBusy] = useState(false);
  const touchStartY = useRef<number | null>(null);

  useEffect(() => {
    return listenIncomingSoloArenaInvite(uid, next => { setNow(Date.now()); setInvite(next); }, (error) => {
      console.warn('[Arena invite] listener failed:', error);
    });
  }, [uid]);

  useEffect(() => {
    if (!invite) return;
    const timer = window.setInterval(() => setNow(Date.now()), 150);
    return () => window.clearInterval(timer);
  }, [invite]);

  async function accept() {
    if (!invite || busy || remaining <= 0) return;
    setBusy(true);
    try {
      await acceptSoloArenaInvite(userId, invite.inviteId);
      setInvite(null);
      router.push('/alliance');
    } catch (error) {
      console.warn('[Arena invite] accept failed:', error);
      setInvite(null);
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    if (!invite || busy) return;
    setBusy(true);
    try {
      await rejectSoloArenaInvite(userId, invite.inviteId);
    } catch (error) {
      console.warn('[Arena invite] reject failed:', error);
    } finally {
      setInvite(null);
      setBusy(false);
    }
  }

  if (!invite || remaining <= 0) return null;

  return (
    <div
      className={styles.host}
      role="dialog"
      aria-live="assertive"
      aria-label="1v1 döyüş dəvəti"
      onTouchStart={(event) => { touchStartY.current = event.touches[0]?.clientY ?? null; }}
      onTouchEnd={(event) => {
        const start = touchStartY.current;
        const end = event.changedTouches[0]?.clientY;
        touchStartY.current = null;
        if (start !== null && typeof end === 'number' && start - end > 42) void reject();
      }}
    >
      <div className={styles.panel}>
        <div className={styles.topline}>
          <span className={styles.kicker}>XP ARENA · DƏVƏT</span>
          <span className={styles.timer}>{remaining}s</span>
        </div>
        <strong className={styles.title}>{invite.inviterName} səni döyüşə çağırır</strong>
        <p className={styles.subtitle}>1v1 XP döyüşünə qoşulmaq üçün 7 saniyən var. Yuxarı sürüşdürərək rədd et.</p>
        <div className={styles.actions}>
          <button type="button" className={styles.reject} disabled={busy} onClick={() => void reject()}>
            RƏDD ET
          </button>
          <button type="button" className={styles.accept} disabled={busy || remaining <= 0} onClick={() => void accept()}>
            {busy ? 'GÖZLƏ…' : 'QƏBUL ET'}
          </button>
        </div>
      </div>
    </div>
  );
}
