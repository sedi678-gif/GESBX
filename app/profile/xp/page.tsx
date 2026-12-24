"use client";

import React, { useCallback, useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useUser } from '@/context/UserContext';
import { readServerXp } from '@/app/lib/xpReadService';
import { setProPanelActive } from '@/app/lib/userPlan';
import styles from './xp.module.css';

interface XpDay {
  date: string;
  xp: number;
  earned: number;
  spent: number;
  battleLost: number;
}

interface XpStatistics {
  playerId: string;
  balanceXp: number;
  dailyXp: number;
  dailyEarnedXp: number;
  dailyLostXp: number;
  monthXp: number;
  monthLostXp: number;
  periodXp: number;
  periodLostXp: number;
  lifetimeSpentXp: number;
  lifetimeBattleLostXp: number;
  lifetimeSources: Record<string, { earned: number; spent: number }>;
  lifetimeEarnedXp: number;
  periodEarnedXp: number;
  monthEarnedXp: number;
  monthKey: string;
  periodDays: number;
  days: XpDay[];
  calculatedAt: number;
}

const numberFormat = new Intl.NumberFormat('az-AZ');

function formatDay(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat('az-AZ', {
    day: '2-digit',
    month: 'long',
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export default function XpStatisticsPage() {
  const { userId, authReady, playerProfile } = useUser();
  return <XpStatisticsContent key={userId + ":" + authReady} userId={userId} authReady={authReady} playerProfile={playerProfile} />;
}

function XpStatisticsContent({ userId, authReady, playerProfile }: Pick<ReturnType<typeof useUser>, "userId" | "authReady" | "playerProfile">) {
  const validUser = /^\d{1,20}$/.test(userId);
  const [statistics, setStatistics] = useState<XpStatistics | null>(null);
  const [loading, setLoading] = useState(!authReady || validUser);
  const [error, setError] = useState(authReady && !validUser ? 'İstifadəçi profili tapılmadı. Hesaba yenidən daxil olun.' : '');
  const [modeBusy, setModeBusy] = useState(false);
  const xpModeOn = playerProfile?.proPanelActive !== true;
  const requestState = useRef({ generation: 0, busy: false });

  const loadStatistics = useCallback(() => {
    if (!authReady || !validUser || requestState.current.busy) return;
    const state = requestState.current;
    state.busy = true;
    const request = ++state.generation;
    return readServerXp<{ userId: string }, XpStatistics>(
        'getXpStatistics',
        '/api/referrals?action=getXpStatistics',
        { userId },
      ).then(result => {
      if (request === state.generation) {
        if (!Array.isArray(result.days) || typeof result.dailyXp !== 'number') throw new Error('XP serverinin yeni versiyası hələ aktiv deyil.');
        setStatistics(result);
        setError('');
      }
    }).catch(loadError => {
      console.error('[XP statistics] Firebase request failed:', loadError);
      if (request === state.generation) setError(loadError instanceof Error ? loadError.message : 'XP statistikası yüklənmədi. Yenidən cəhd edin.');
    }).finally(() => {
      if (request === state.generation) { state.busy = false; setLoading(false); }
    });
  }, [userId, authReady, validUser]);

  const refreshStatistics = () => {
    if (!authReady || !validUser || requestState.current.busy) return;
    setLoading(true);
    setError('');
    void loadStatistics();
  };

  useEffect(() => {
    const state = requestState.current;
    void loadStatistics();
    return () => { state.generation++; state.busy = false; };
  }, [loadStatistics]);
  // Refresh once after a server balance change or returning to the app, not by polling.
  useEffect(() => {
    if (!authReady) return;
    const onVisible = () => { if (document.visibilityState === 'visible') void loadStatistics(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [authReady, loadStatistics]);

  const observedBalance = useRef<number | undefined>(undefined);
  useEffect(() => {
    const next = playerProfile?.xp;
    if (!authReady || next == null) return;
    const previous = observedBalance.current;
    observedBalance.current = next;
    if (previous == null || next === previous) return;
    const timer = setTimeout(() => void loadStatistics(), 3000);
    return () => clearTimeout(timer);
  }, [authReady, playerProfile?.xp, loadStatistics]);

  const orderedDays = statistics?.playerId === userId ? [...statistics.days].reverse() : [];

  const toggleXpMode = async () => {
    if (!/^\d{1,20}$/.test(userId) || modeBusy) return;
    setModeBusy(true);
    try {
      await setProPanelActive(userId, xpModeOn);
    } catch (modeError) {
      alert(modeError instanceof Error ? modeError.message : 'XP rejimi dəyişmədi. Yenidən cəhd edin.');
    } finally {
      setModeBusy(false);
    }
  };

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link href="/profile" className={styles.backLink} aria-label="Profilə qayıt" style={{ display: 'grid', placeItems: 'center', width: 40, height: 40, padding: 0, border: '1px solid rgba(167,139,250,.72)', borderRadius: 12, background: 'linear-gradient(145deg, rgba(91,33,182,.96), rgba(49,46,129,.97))', color: '#fff', boxShadow: '0 4px 16px rgba(76,29,149,.38), inset 0 1px 0 rgba(255,255,255,.16)' }}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5" /><path d="m12 5-7 7 7 7" /></svg></Link>
        <div>
          <p className={styles.eyebrow}>GESBX • STATİSTİKA</p>
          <h1>XP statistikası</h1>
        </div>
        <button type="button" className={styles.refreshButton} onClick={refreshStatistics} disabled={loading}>
          {loading ? '...' : 'Yenilə'}
        </button>
      </header>

      {statistics?.playerId === userId && <section className={styles.summaryGrid} aria-label="XP ümumi göstəriciləri">
        <article className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Bugünkü reytinq XP</span>
          <strong>{numberFormat.format(statistics.dailyXp)}</strong>
          <span className={styles.summaryUnit}>+{numberFormat.format(statistics.dailyEarnedXp)} / −{numberFormat.format(statistics.dailyLostXp)} XP</span>
        </article>
        <article className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Mövcud XP balansı</span>
          <strong>{numberFormat.format(statistics.balanceXp)}</strong>
          <span className={styles.summaryUnit}>Xərclənə bilən XP</span>
        </article>
        <article className={styles.summaryCard + ' ' + styles.monthlyCard}>
          <span className={styles.summaryLabel}>Bu ay reytinq XP</span>
          <strong>{numberFormat.format(statistics.monthXp)}</strong>
          <span className={styles.summaryUnit}>Qazanılan +{numberFormat.format(statistics.monthEarnedXp)} · itirilən −{numberFormat.format(statistics.monthLostXp)}</span>
        </article>
        <article className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Son 30 gün reytinq XP</span>
          <strong>{numberFormat.format(statistics.periodXp)}</strong>
          <span className={styles.summaryUnit}>+{numberFormat.format(statistics.periodEarnedXp)} / −{numberFormat.format(statistics.periodLostXp)}</span>
        </article>
        <article className={styles.summaryCard + ' ' + styles.lifetimeCard}>
          <span className={styles.summaryLabel}>Ümumi qazanılan XP</span>
          <strong>{numberFormat.format(statistics.lifetimeEarnedXp)}</strong>
          <span className={styles.summaryUnit}>Bütün dövr üzrə · oyun itkisi −{numberFormat.format(statistics.lifetimeBattleLostXp)}</span>
        </article>
      </section>}
      {statistics?.playerId === userId && <section className={styles.historySection}>
        <div className={styles.sectionHeading}><div><h2>XP mənbələri</h2><p>Bütün dövr üzrə</p></div></div>
        <div className={styles.dayList}>
          {Object.entries({ posts: 'Paylaşımlar', views: 'İzləmələr', referrals: 'Referallar', cards: 'Kart oyunu', match3: 'Match-3 oyunu', boost: 'Boost xərci', other: 'Digər' }).map(([key, label]) => {
            const source = statistics.lifetimeSources?.[key];
            return <div className={styles.dayRow} key={key}><span>{label}</span><span className={styles.dayValue}>+{numberFormat.format(source?.earned ?? 0)} / −{numberFormat.format(source?.spent ?? 0)} XP</span></div>;
          })}
        </div>
      </section>}

      <section className={styles.modeSection} aria-label="XP hesablanması rejimi">
        <div className={styles.modeCopy}>
          <h2>XP hesablanması</h2>
          <p>Aktiv olduqda fəaliyyətlərindən XP qazanırsan. Söndürdükdə XP hesablanmır. Yuxarıdakı statistikalar və tarixçə olduğu kimi saxlanılır.</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={xpModeOn}
          className={`${styles.modeSwitch} ${xpModeOn ? styles.modeSwitchActive : ''}`}
          onClick={() => void toggleXpMode()}
          disabled={modeBusy || !/^\d{1,20}$/.test(userId)}
        >
          <span className={styles.modeSwitchTrack} aria-hidden="true"><span /></span>
          <span>{modeBusy ? 'Yenilənir…' : xpModeOn ? 'XP rejimi aktivdir · ON' : 'XP rejimi söndürülüb · OFF'}</span>
        </button>
      </section>

      <section className={styles.historySection}>
        <div className={styles.sectionHeading}>
          <div>
            <h2>Gündəlik XP tarixçəsi</h2>
            <p>Son 30 gün • Bakı vaxtı ilə</p>
          </div>
          <span className={styles.daysBadge}>30 gün</span>
        </div>

        {loading ? (
          <div className={styles.stateMessage}>Firebase-dən XP məlumatları yüklənir…</div>
        ) : error ? (
          <div className={styles.errorState}>
            <p>{error}</p>
            <button type="button" onClick={refreshStatistics}>Yenidən yoxla</button>
          </div>
        ) : (
          <div className={styles.dayList}>
            {orderedDays.map((item) => (
              <div className={styles.dayRow} key={item.date}>
                <span className={styles.dayDate}>{formatDay(item.date)}</span>
                <span className={styles.dayValue}>{numberFormat.format(item.xp)} XP <small>(+{numberFormat.format(item.earned)} / −{numberFormat.format(item.battleLost)})</small></span>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className={styles.note}>
        Reytinq XP = qazanılan XP − oyunlarda itirilən XP. Boost xərci balansdan çıxılır, reytinqdən və ömürlük qazanılan XP-dən çıxılmır. Məlumatlar Firebase-də saxlanılan server əməliyyatlarından alınır.
      </p>
    </main>
  );
}
