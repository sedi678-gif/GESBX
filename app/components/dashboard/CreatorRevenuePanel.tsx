'use client';

import { useClock } from '@/app/lib/useClock';
import { useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db } from '@/firebase';
import styles from './studioDashboard.module.css';
import type { ChannelStudioData } from './useChannelStudio';

const fmt = (v: number) => v.toLocaleString('az-AZ');
const num = (v: unknown) => Math.max(0, Number(v) || 0);
type VideoStats = { id: string; title: string; verifiedViews: number; sessions: number; watchedSeconds: number; durationSeconds: number; fullViews: number; exitEarly: number; exitQuarter: number; exitHalf: number; exitLate: number };

type CreatorRevenueProps = {
  data: ChannelStudioData; vip: boolean; active: boolean; balance: number; analytics?: boolean;
};

export default function CreatorRevenuePanel(props: CreatorRevenueProps) {
  const now = useClock();
  const month = new Date(now + 4 * 3600000).toISOString().slice(0, 7);
  return <CreatorRevenueContent key={JSON.stringify([props.data.userId, month, props.vip, props.active, props.analytics])} {...props} month={month} />;
}

function CreatorRevenueContent({ data, vip, active, balance, analytics = false, month }: CreatorRevenueProps & { month: string }) {
  const [stats, setStats] = useState<{ standard: number; vip: number; videos: VideoStats[] } | null>(null);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState('');
  const [remainder, setRemainder] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    if (!data.userId || !active) return;
    const ref = doc(db, 'creator_monthly_views', month, 'creators', data.userId);
    Promise.all([
      getDoc(ref),
      vip && analytics ? getDocs(query(collection(ref, 'videos'), orderBy('verifiedViews', 'desc'), limit(50))) : Promise.resolve(null),
    ]).then(([monthly, videos]) => {
      if (!alive) return;
      const d = monthly.data();
      setStats({ standard: num(d?.verifiedStandardViews), vip: num(d?.verifiedVipViews),
        videos: videos?.docs.map(item => {
          const row = item.data();
          return { id: item.id, title: String(row.title || 'Adsız video'), verifiedViews: num(row.verifiedViews), sessions: num(row.sessions),
            watchedSeconds: num(row.watchedSeconds), durationSeconds: num(row.durationSeconds), fullViews: num(row.fullViews),
            exitEarly: num(row.exitEarly), exitQuarter: num(row.exitQuarter), exitHalf: num(row.exitHalf), exitLate: num(row.exitLate) };
        }) || [] });
    }).catch(() => { if (alive) setError(true); });
    getDoc(doc(db, 'ad_wallet_remainders', data.userId)).then(snap => {
      if (alive) setRemainder(num(snap.data()?.units) / 10000);
    }).catch(() => { if (alive) setRemainder(null); });
    return () => { alive = false; };
  }, [data.userId, month, vip, active, analytics]);

  const total = stats ? stats.standard + stats.vip : null;
  const selectedVideo = stats?.videos.find(video => video.id === selected) ?? stats?.videos[0];
  const percent = (v: number, all: number) => all > 0 ? Math.round(v / all * 100) : 0;
  if (analytics && vip) {
    return <div className={styles.creatorGrid}>
      <section className={styles.creatorHero}>
        <div className={styles.creatorEyebrow}>VIP CREATOR • {month}</div>
        <h2>Video analitikası</h2>
        <p>Serverdə qeydə alınan baxış sessiyaları üzrə göstəricilər.</p>
      </section>
      {error ? <p role="alert" className={styles.error}>Statistikanı yükləmək mümkün olmadı.</p> : !stats ? <p className={styles.empty}>Yüklənir…</p> : !selectedVideo ? <p className={styles.empty}>Hələ təsdiqlənmiş video statistikası yoxdur.</p> : <>
        <section className={styles.creatorTile}>
          <h3>Ən çox baxılan videolar</h3>
          {stats.videos.map(video => <button key={video.id} type="button" aria-pressed={selectedVideo.id === video.id}
            className={styles.creatorVideoRow} onClick={() => setSelected(video.id)}>
            <span>{video.title}</span><b>{fmt(video.verifiedViews)}</b>
          </button>)}
        </section>
        <section className={styles.creatorTile}>
          <h3>{selectedVideo.title}</h3>
          <div className={styles.creatorMetrics}>
            <div><small>Təsdiqlənmiş baxış</small><strong>{fmt(selectedVideo.verifiedViews)}</strong></div>
            <div><small>Orta izləmə müddəti</small><strong>{selectedVideo.sessions ? (selectedVideo.watchedSeconds / selectedVideo.sessions).toFixed(1) : '—'} san.</strong></div>
            <div><small>Orta izlənən hissə</small><strong>{percent(selectedVideo.watchedSeconds, selectedVideo.durationSeconds)}%</strong></div>
            <div><small>95%+ izlənmə</small><strong>{percent(selectedVideo.fullViews, selectedVideo.sessions)}%</strong></div>
          </div>
          <h3>İzləyicilər harada çıxıb?</h3>
          {([['0–25%', selectedVideo.exitEarly], ['25–50%', selectedVideo.exitQuarter], ['50–75%', selectedVideo.exitHalf], ['75–95%', selectedVideo.exitLate], ['95–100%', selectedVideo.fullViews]] as const).map(([label, count]) =>
            <div className={styles.creatorBarRow} key={label}><span>{label}</span><div className={styles.creatorTrack}><i style={{ width: percent(count, selectedVideo.sessions) + '%' }} /></div><b>{percent(count, selectedVideo.sessions)}%</b></div>)}
          <p className={styles.cardMeta}>Məlumat göndərilmiş sessiyalar üzrədir; qəfil bağlantı kəsiləndə çıxış qeydə düşməyə bilər. Alqoritmin səbəbini birbaşa göstərmir.</p>
        </section>
      </>}
    </div>;
  }
  return <div className={styles.creatorGrid}>
    <section className={styles.creatorHero}>
      <div className={styles.creatorEyebrow}>{vip ? 'VIP CREATOR' : 'ADİ CREATOR'} • {active ? 'AKTİV' : 'AKTİVLƏŞDİRİLMƏYİB'}</div>
      <h2>{vip ? 'Kreator studiyası' : 'Kreator paneli'}</h2>
      <div className={styles.creatorBalance}><small>Cüzdan balansı</small><strong>{fmt(num(balance))} ₼</strong></div>
      <p>{remainder !== null && remainder > 0 ? `Yığılan kəsr gəliri: ${remainder.toFixed(4)} ₼. ` : ''}Reklam ödənişi təsdiqləndikdən sonra gəlir cüzdana yazılır.</p>
    </section>
    <section className={styles.creatorTile}>
      <h3>Aylıq monetizasiya</h3>
      {error ? <p role="alert" className={styles.error}>Baxış məlumatı alınmadı.</p> : <strong className={styles.creatorBig}>{total === null ? '—' : fmt(vip ? total : stats!.standard)} {vip ? 'baxış' : '/ 30 000'}</strong>}
      {vip ? <p>VIP üçün minimum baxış şərti yoxdur. Shorts reklam hovuzunun 50%-i VIP kreatorlar arasında bölünür.</p> : <>
        <div className={styles.creatorTrack}><i style={{width: Math.min(100, (stats?.standard ?? 0) / 300) + '%'}} /></div>
        <p>{!active ? 'Əvvəlcə pulsuz kreator panelini aktivləşdir.' : stats && stats.standard >= 30000 ? 'Aylıq baxış şərti tamamlandı.' : 'Gəlir üçün ay ərzində 30 000 təsdiqlənmiş baxış tələb olunur.'} Adi kreatorların hovuzu 30%-dir.</p>
      </>}
    </section>
    <section className={styles.creatorTile}>
      <h3>Kontent</h3>
      <div className={styles.creatorMetrics}><div><small>Paylaşımlar</small><strong>{data.ready ? fmt(data.posts.length) : '—'}</strong></div><div><small>İzləyicilər</small><strong>{fmt(data.followers)}</strong></div></div>
    </section>
    <section className={styles.creatorTile}><h3>Ödəniş vəziyyəti</h3><p>Gözlənilən dövr: ayın 26-sı – növbəti ayın 1-i. Faktiki ödəniş alınmayıbsa köçürmə gözləmədə qalır. Cüzdana özün pul əlavə edə bilməzsən.</p></section>
  </div>;
}
