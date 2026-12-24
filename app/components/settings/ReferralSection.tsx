"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { useUser } from '@/context/UserContext';
import { callSecureApi } from '@/app/lib/secureFunctions';

interface ReferralRecord {
  id: string;
  isActive: boolean;
  createdAtMillis?: number;
  referredPlayerId: string;
  code: string;
  progressPercent: number;
  referredXp: number;
  rewardEarned: number;
  rewardPending?: boolean;
}

interface ReferralSectionProps {
  className?: string;
}

export default function ReferralSection({ className }: ReferralSectionProps) {
  const { userId } = useUser();
  return <ReferralContent key={userId} userId={userId} className={className} />;
}

function ReferralContent({userId, className}: ReferralSectionProps & {userId: string}) {
  const [myReferralCode, setMyReferralCode] = useState<string>('');
  const [referralCodeLoading, setReferralCodeLoading] = useState(true);
  const [referralCodeError, setReferralCodeError] = useState('');
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [referralsLoading, setReferralsLoading] = useState(false);
  const [totalEarnings, setTotalEarnings] = useState(0);
  const [activeCount, setActiveCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [xpThreshold, setXpThreshold] = useState(8000);
  const [applyCode, setApplyCode] = useState('');
  const [applyBusy, setApplyBusy] = useState(false);
  const [applyMessage, setApplyMessage] = useState('');

  const loadMyReferrals = useCallback(async () => {
    if (!userId || userId === 'anonim_user_id') return;
    setReferralsLoading(true);
    try {
      const result = await callSecureApi<
        { userId: string },
        { referrals: ReferralRecord[]; totalEarnings: number; activeCount: number; pendingCount: number; xpThreshold: number }
      >('/api/referrals?action=getMyReferrals', 'getMyReferrals', { userId });
      setReferrals(result.referrals || []);
      setTotalEarnings(result.totalEarnings || 0);
      setActiveCount(result.activeCount || 0);
      setPendingCount(result.pendingCount || 0);
      setXpThreshold(Number(result.xpThreshold) || 8000);
    } catch (err) {
      console.error('Referrals load error:', err);
    } finally {
      setReferralsLoading(false);
    }
  }, [userId]);

  const checkReferralActivation = async (referralId: string) => {
    try {
      const result = await callSecureApi<
        { referralId: string },
        { status: string; rewardXp: number; alreadyActive?: boolean; notActive?: boolean; rewardPending?: boolean; currentXp?: number; progressPercent?: number; xpThreshold?: number }
      >('/api/referrals?action=checkReferralActivation', 'checkReferralActivation', { referralId });
      if (result.status === 'active') {
        await loadMyReferrals();
      } else if (result.notActive) {
        alert(`Hələ aktiv deyil: ${result.currentXp}/${result.xpThreshold} XP (${result.progressPercent}%)`);
      } else if (result.rewardPending) {
        alert('Dəvət etdiyin şəxs 8 000 XP həddinə çatıb. XP rejimini aktiv etdikdə 1 000 XP avtomatik balansına köçəcək.');
        await loadMyReferrals();
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Aktivləşdirmək mümkün olmadı.');
    }
  };

  const handleApplyReferralCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyCode.trim()) return;
    setApplyBusy(true);
    setApplyMessage('');
    try {
      const result = await callSecureApi<
        { userId: string; code: string },
        { status: string; xpThreshold: number }
      >('/api/referrals?action=applyReferral', 'applyReferral', { userId, code: applyCode.trim().toUpperCase() });
      setApplyMessage(`Dəvət uğurla qeydə alındı. Status: ${result.status}`);
      setApplyCode('');
      void loadMyReferrals();
    } catch (err) {
      setApplyMessage(err instanceof Error ? err.message : 'Dəvət kodu tətbiq edilmədi.');
    } finally {
      setApplyBusy(false);
    }
  };

  const copyReferralCode = async () => {
    if (!myReferralCode) return;
    try {
      await navigator.clipboard.writeText(myReferralCode);
      alert('Kodu kopyaladınız!');
    } catch {
      alert('Kopyalama mümkün olmadı.');
    }
  };

  const shareReferral = () => {
    if (!myReferralCode) return;
    const url = `${window.location.origin}/register?ref=${myReferralCode}`;
    if (navigator.share) {
      navigator.share({ title: 'Dəvət edildiniz!', text: `Mənə qoşulun və mənim dəvət kodumla qeydiyyatdan keçin: ${myReferralCode}`, url });
    } else {
      navigator.clipboard.writeText(url).then(() => alert('Link kopyalandı!'));
    }
  };

  const loadMyReferralCode = useCallback(() => {
    return callSecureApi<{userId: string}, {code: string}>(
      '/api/referrals?action=getMyReferralCode', 'getMyReferralCode', {userId}
    ).then(result => {
      setMyReferralCode(result.code);
      setReferralCodeError('');
      void loadMyReferrals();
    }).catch(err => {
      setReferralCodeError(err instanceof Error ? err.message : 'Dəvət kodu yüklənmədi.');
    }).finally(() => setReferralCodeLoading(false));
  }, [userId, loadMyReferrals]);

  useEffect(() => {
    if (userId && userId !== 'anonim_user_id') void loadMyReferralCode();
  }, [userId, loadMyReferralCode]);

  if (!userId || userId === 'anonim_user_id') {
    return null;
  }

  return (
    <section className={className} style={{ marginBottom: 20, display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Referral Header & Code */}
      <section style={{ background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', borderRadius: 20, padding: 0, overflow: 'hidden', border: 'none' }}>
        <div style={{ padding: '20px 24px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
            <div style={{ width: 44, height: 44, background: 'rgba(255,255,255,0.2)', borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>🎁</div>
            <div>
              <h2 style={{ margin: 0, color: '#fff', fontSize: 18, fontWeight: 800, letterSpacing: 0.5 }}>Dəvət Sistemi</h2>
              <p style={{ margin: '4px 0 0', color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>Dostlarınızı dəvət edin. Onlar 8 000 XP qazandıqda siz 1 000 XP qazanın.</p>
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.12)', borderRadius: 16, padding: 18, marginBottom: 16, border: '1px solid rgba(255,255,255,0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <span style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 }}>Sizin Dəvət Kodunuz</span>
              {myReferralCode ? (
                <button type="button" onClick={copyReferralCode} style={{ background: 'rgba(255,255,255,0.2)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', padding: '6px 14px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  Kopyala
                </button>
              ) : (
                <button type="button" onClick={() => { setReferralCodeLoading(true); void loadMyReferralCode(); }} disabled={referralCodeLoading} style={{ background: 'rgba(255,255,255,0.2)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', padding: '6px 14px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: referralCodeLoading ? 'default' : 'pointer', opacity: referralCodeLoading ? 0.7 : 1 }}>
                  {referralCodeLoading ? 'Gözləyin…' : 'Göstər'}
                </button>
              )}
            </div>
            {myReferralCode ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', background: '#fff', borderRadius: 10, padding: '10px 14px', fontSize: 18, fontWeight: 800, letterSpacing: 2, color: '#1a1a1a', fontFamily: 'monospace' }}>
                {myReferralCode}
                <span style={{ color: '#667eea', fontWeight: 800 }}>✓</span>
              </div>
            ) : (
              <div style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>{referralCodeLoading ? 'Dəvət kodu yüklənir…' : (referralCodeError || 'Dəvət kodunuz hələ göstərilməyib.')}</div>
            )}
          </div>

          <button type="button" onClick={shareReferral} disabled={!myReferralCode} style={{ width: '100%', background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.25)', color: '#fff', padding: '12px', borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: !myReferralCode ? 'not-allowed' : 'pointer', marginBottom: 16 }}>
            {myReferralCode ? 'Dəvət Linkini Paylaş / Kopyala' : 'Dəvət kodunu gözləyin'}
          </button>

          <div style={{ marginTop: 8 }}>
            <h3 style={{ margin: '0 0 10px', color: '#fff', fontSize: 14, fontWeight: 800 }}>Başqasının dəvət kodunu daxil edin</h3>
            <form onSubmit={handleApplyReferralCode} style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                value={applyCode}
                onChange={(e) => setApplyCode(e.target.value.toUpperCase())}
                placeholder="Dəvət kodu daxil edin"
                maxLength={20}
                disabled={applyBusy}
                style={{ flex: 1, background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.25)', color: '#fff', padding: '10px 14px', borderRadius: 10, fontSize: 14 }}
              />
              <button type="submit" disabled={applyBusy || !applyCode.trim()} style={{ background: applyBusy || !applyCode.trim() ? 'rgba(255,255,255,0.2)' : '#34d399', border: 'none', color: '#fff', padding: '10px 18px', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: applyBusy || !applyCode.trim() ? 'not-allowed' : 'pointer' }}>
                {applyBusy ? 'Gözləyin…' : 'Tətbiq et'}
              </button>
            </form>
            {applyMessage ? <p style={{ margin: '8px 0 0', color: '#fbbf24', fontSize: 12, fontWeight: 600 }}>{applyMessage}</p> : null}
          </div>
        </div>
      </section>
      {/* Earnings & List */}
      <section style={{ borderRadius: 20, padding: 0, overflow: 'hidden', margin: 0, border: '1px solid rgba(34,197,94,0.15)', background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)' }}>
        <div style={{ padding: '20px 24px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
            <div>
              <h2 style={{ margin: 0, color: '#0f172a', fontSize: 18, fontWeight: 800, letterSpacing: 0.5 }}>Dəvətlərdən qazanılan gəlir</h2>
              <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 13 }}>Yalnız dəvət olunan şəxs 8 000 XP həddinə çatdıqdan sonra aktivləşən dəvətlər üzrə qazanc göstərilir</p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 26, fontWeight: 900, color: '#15803d', lineHeight: 1 }}>{totalEarnings.toLocaleString('az-AZ')}</div>
              <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 12 }}>Cəmi aktiv gəlir</p>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 16, marginBottom: 24, paddingTop: 4 }}>
            <div style={{ flex: 1, background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.15)', borderRadius: 14, padding: 16, minHeight: 72, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6 }}>
              <div style={{ fontSize: 11, color: '#15803d', fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5 }}>{activeCount}</div>
              <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>Aktiv</div>
            </div>
            <div style={{ flex: 1, background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.15)', borderRadius: 14, padding: 14 }}>
              <div style={{ fontSize: 11, color: '#b45309', fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5 }}>{pendingCount}</div>
              <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>Gözləyir</div>
            </div>
          </div>

        </div>
      </section>
      {/* Invited users is a separate section, not nested inside the earnings panel. */}
      <section style={{ margin: 0, padding: '22px 18px', border: '1px solid #e2e8f0', borderRadius: 16, background: '#fff', boxShadow: '0 4px 14px rgba(15,23,42,0.04)' }}>
            <h3 style={{ margin: '0 0 14px', color: '#0f172a', fontSize: 15, fontWeight: 800, textTransform: 'none', letterSpacing: 0 }}>Dəvət olunmuş istifadəçilər</h3>
            {referralsLoading ? (
              <div style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>Yüklənir…</div>
            ) : referrals.length === 0 ? (
              <div style={{ padding: 32, textAlign: 'center', color: '#94a3b8' }}>
                <div style={{ fontSize: 24, marginBottom: 8 }}>🤝</div>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#64748b' }}>Hələ heç kimi dəvət etməmisiniz</div>
                <p style={{ margin: '6px 0 0', fontSize: 12, color: '#94a3b8' }}>Dəvət kodunuzu paylaşın. Dostlarınız kodla qeydiyyatdan keçərək sizə qoşula bilərlər.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {referrals.map((ref) => (
                  <div key={ref.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderRadius: 14, border: `1px solid ${ref.isActive ? 'rgba(34,197,94,0.2)' : 'rgba(245,158,11,0.2)'}`, background: ref.isActive ? 'rgba(34,197,94,0.05)' : 'rgba(245,158,11,0.05)' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                        <span style={{ fontSize: 12, fontWeight: 800, color: ref.isActive ? '#15803d' : '#b45309' }}>{ref.isActive ? '✓ Aktiv' : '⏳ Gözləyir'}</span>
                        <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, marginLeft: 'auto' }}>{ref.createdAtMillis ? new Date(ref.createdAtMillis).toLocaleDateString('az-AZ') : ''}</span>
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>İstifadəçi #{ref.referredPlayerId}</div>
                      <div style={{ fontSize: 11, color: '#64748b', marginBottom: 8 }}>Kod: {ref.code}</div>
                      <div style={{ width: '100%', height: 6, background: 'rgba(0,0,0,0.08)', borderRadius: 3, overflow: 'hidden', marginBottom: 6 }}>
                        <div style={{ width: Math.min(ref.progressPercent || 0, 100), height: '100%', background: ref.isActive ? '#22c55e' : '#f59e0b', borderRadius: 3, transition: 'width 0.5s ease' }}></div>
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b', display: 'flex', justifyContent: 'space-between' }}>
                        <span>{Number(ref.referredXp || 0).toLocaleString('az-AZ')} / {xpThreshold.toLocaleString('az-AZ')} XP</span>
                        <span>{ref.isActive ? ref.rewardEarned + ' XP qazandınız' : (ref.rewardPending && Number(ref.referredXp || 0) >= xpThreshold ? 'Hədd tamamlandı — XP rejimini aktiv et, 1 000 XP avtomatik köçəcək' : `${xpThreshold.toLocaleString('az-AZ')} XP tamamlananda 1 000 XP qazanacaqsan`)}</span>
                      </div>
                    </div>
                    {!ref.isActive && (
                      <button
                        type="button"
                        onClick={() => checkReferralActivation(ref.id)}
                        disabled={referralsLoading}
                        style={{ background: '#f59e0b', border: 'none', color: '#fff', padding: '8px 16px', borderRadius: 10, fontSize: 12, fontWeight: 800, cursor: referralsLoading ? 'default' : 'pointer', opacity: referralsLoading ? 0.6 : 1 }}
                      >
                        {referralsLoading ? '…' : 'Aktivləşdir'}
                      </button>
                    )}
                    {ref.isActive && (
                      <span style={{ fontSize: 12, fontWeight: 800, color: '#15803d' }}>{ref.rewardEarned} XP qazandınız</span>
                    )}
                  </div>
                ))}
              </div>
            )}
      </section>
    </section>
  );
}
