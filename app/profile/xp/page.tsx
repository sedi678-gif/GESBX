"use client";

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useUser } from '@/context/UserContext';
import { callSecureApi } from '@/app/lib/secureFunctions';
import { setProPanelActive } from '@/app/lib/userPlan';
import styles from './xp.module.css';

interface XpDay {
  date: string;
  xp: number;
}

interface XpStatistics {
  playerId: string;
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
  const [statistics, setStatistics] = useState<XpStatistics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modeBusy, setModeBusy] = useState(false);
  const xpModeOn = playerProfile?.proPanelActive !== true;

  const loadStatistics = useCallback(async () => {
    if (!/^\d{1,20}$/.test(userId)) {
      setLoading(false);
      setError('İstifadəçi profili tapılmadı. Hesaba yenidən daxil olun.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const result = await callSecureApi<{ userId: string }, XpStatistics>(
        '/api/referrals?action=getXpStatistics',
        'getXpStatistics',
        { userId },
      );
      setStatistics(result);
    } catch (loadError) {
      console.error('[XP statistics] Firebase request failed:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'XP statistikası yüklənmədi. Yenidən cəhd edin.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (authReady) void loadStatistics();
  }, [authReady, loadStatistics]);

  const orderedDays = statistics ? [...statistics.days].reverse() : [];

  const toggleXpMode = async () => {
    if (!/^\d{1,20}$/.test(userId) || modeBusy) return;
    setModeBusy(true);
    try {
      await setProPanelActive(userId, !xpModeOn);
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
        <button type="button" className={styles.refreshButton} onClick={() => void loadStatistics()} disabled={loading}>
          {loading ? '...' : 'Yenilə'}
        </button>
      </header>

      <section className={styles.summaryGrid} aria-label="XP ümumi göstəriciləri">
        <article className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Son 30 gündə qazanılan</span>
          <strong>{statistics ? numberFormat.format(statistics.periodEarnedXp) : '—'}</strong>
          <span className={styles.summaryUnit}>XP</span>
        </article>
        <article className={styles.summaryCard + ' ' + styles.monthlyCard}>
          <span className={styles.summaryLabel}>Bu ay qazanılan</span>
          <strong>{statistics ? numberFormat.format(statistics.monthEarnedXp) : '—'}</strong>
          <span className={styles.summaryUnit}>Ayın 1-dən bu günə qədər</span>
        </article>
        <article className={styles.summaryCard + ' ' + styles.lifetimeCard}>
          <span className={styles.summaryLabel}>Ümumi qazanılan XP</span>
          <strong>{statistics ? numberFormat.format(statistics.lifetimeEarnedXp) : '—'}</strong>
          <span className={styles.summaryUnit}>Bütün dövr üzrə</span>
        </article>
      </section>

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
            <button type="button" onClick={() => void loadStatistics()}>Yenidən yoxla</button>
          </div>
        ) : (
          <div className={styles.dayList}>
            {orderedDays.map((item) => (
              <div className={styles.dayRow} key={item.date}>
                <span className={styles.dayDate}>{formatDay(item.date)}</span>
                <span className={styles.dayValue}>{numberFormat.format(item.xp)} XP</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className={styles.note}>
        Yalnız qazanılmış XP hesablanır. Boost və digər əməliyyatlarda xərclənən XP ümumi qazanılmış XP-dən çıxılmır.
        Məlumatlar Firebase-dəki XP əməliyyat tarixçəsindən hesablanır.
      </p>
    </main>
  );
}
