"use client";

import NextImage from 'next/image';
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { signOut, EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { auth } from '@/firebase';
import { registerNativePushDevice, unregisterNativePushDevice } from '@/app/lib/pushNotifications';
import { Capacitor } from '@capacitor/core';
import AppLink from '@/app/components/AppLink';
import AppBottomNav from '@/app/components/AppBottomNav';
import { useSettings } from '@/context/SettingsContext';
import { useUser } from '@/context/UserContext';
import { getSettingsStrings } from '@/app/lib/settingsI18n';
import { submitFeedback } from '@/app/lib/settingsService';
import { AppLanguage } from '@/app/lib/settingsTypes';
import { getUserProfile, listenBlockedUsers, unblockUser } from '@/app/lib/socialService';
import type { AppUserProfile } from '@/app/lib/socialTypes';
import { SUPER_ADMIN_ID } from '@/app/lib/adminConfig';
import {
  deleteOwnAccount,
  clearLocalAccountSession,
  freezeOwnAccount,
  isRealAccountId,
  listenAccountStatus,
  unfreezeOwnAccount,
} from '@/app/lib/accountLifecycleService';

import ReferralSection from './ReferralSection';
import styles from '../social/social.module.css';

const subscribeNative = () => () => {};
const isAndroid = () => Capacitor.getPlatform() === 'android';
const notNative = () => false;

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className={styles.settingsRow}>
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export default function SettingsPageClient() {
  const { userId } = useUser();
  return <AccountSettings key={userId} userId={userId} />;
}

function AccountSettings({ userId }: { userId: string }) {
  const { settings, language, setLanguage, updateSettings, saveError } = useSettings();
  const router = useRouter();
  const t = getSettingsStrings(language);

  const [toast, setToast] = useState('');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState('');
  const android = useSyncExternalStore(subscribeNative, isAndroid, notNative);
  const [feedback, setFeedback] = useState('');
  const [oldPass, setOldPass] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [newPass, setNewPass] = useState('');
  const [frozen, setFrozen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'freeze' | 'delete' | null>(null);
  const [deleteWord, setDeleteWord] = useState('');
  const [accountBusy, setAccountBusy] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<AppUserProfile[]>([]);
  const [blockedLoading, setBlockedLoading] = useState(Boolean(userId));
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const canManageAccount = isRealAccountId(userId);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 6000);
  };

  useEffect(() => {
    if (!canManageAccount) return;
    return listenAccountStatus(userId, (status) => {
      setFrozen(status.frozen);
    });
  }, [canManageAccount, userId]);


  useEffect(() => {
    if (!userId) return;
    let active = true;
    let generation = 0;
    const unsubscribe = listenBlockedUsers(userId, (ids) => {
      const request = ++generation;
      if (!ids.length) {
        setBlockedUsers([]);
        setBlockedLoading(false);
        return;
      }
      void Promise.all(ids.map((id) => getUserProfile(id)))
        .then((profiles) => {
          if (active && request === generation) setBlockedUsers(profiles.filter((profile): profile is AppUserProfile => Boolean(profile)));
        })
        .catch(() => { if (active && request === generation) notify('Əngəllənmiş hesabları yükləmək mümkün olmadı.'); })
        .finally(() => { if (active && request === generation) setBlockedLoading(false); });
    });
    return () => { active = false; unsubscribe(); };
  }, [userId]);

  const handleUnblock = async (blockedId: string) => {
    setUnblockingId(blockedId);
    try {
      await unblockUser(userId, blockedId);
      setBlockedUsers((current) => current.filter((profile) => profile.id !== blockedId));
      notify('İstifadəçi blokdan çıxarıldı.');
    } catch {
      notify('Blokdan çıxarmaq mümkün olmadı. Yenidən cəhd et.');
    } finally {
      setUnblockingId(null);
    }
  };

  const closeConfirm = () => {
    if (accountBusy) return;
    setConfirmAction(null);
    setDeleteWord('');
    setDeletePassword('');
  };

  const handleFreeze = async () => {
    setAccountBusy(true);
    try {
      await freezeOwnAccount(userId);
      setConfirmAction(null);
      notify(t.freezeDone);
    } catch (error) {
      notify(error instanceof Error ? error.message : t.accountActionError);
    } finally {
      setAccountBusy(false);
    }
  };

  const handleUnfreeze = async () => {
    setAccountBusy(true);
    try {
      await unfreezeOwnAccount(userId);
      notify(t.unfreezeDone);
    } catch (error) {
      notify(error instanceof Error ? error.message : t.accountActionError);
    } finally {
      setAccountBusy(false);
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      try { await unregisterNativePushDevice(userId); } catch { notify('Cihaz bildiriş qeydiyyatı silinmədi.'); }
      await signOut(auth);
      clearLocalAccountSession(userId);
      router.replace('/login');
      router.refresh();
    } catch (error) {
      console.error('Hesabdan çıxış xətası:', error);
      notify('Hesabdan çıxış alınmadı. Yenidən cəhd edin.');
      setLoggingOut(false);
    }
  };

  const handleDelete = async () => {
    if ((deleteWord.trim() !== t.deleteConfirmWord || !deletePassword)) return;
    if (String(userId).trim() === SUPER_ADMIN_ID) {
      notify(t.adminDeleteBlocked);
      return;
    }
    setAccountBusy(true);
    try {
      await deleteOwnAccount(userId, deletePassword);
      notify(t.deleteDone);
      router.replace('/login');
    } catch (error) {
      notify(error instanceof Error ? error.message : t.accountActionError);
      setAccountBusy(false);
    }
  };

  if (!settings) {
    return (
      <div className={styles.socialPage} style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: '#94a3b8' }}>...</span>
      </div>
    );
  }

  const langs: { id: AppLanguage; label: string }[] = [
    { id: 'az', label: 'AZ' },
    { id: 'en', label: 'EN' },
    { id: 'ru', label: 'RU' },
    { id: 'tr', label: 'TR' },
  ];

  return (
    <div className={styles.socialPage}>
      <header className={styles.glassHeader}>
        <AppLink href="/profile" className={styles.iconBtn} aria-label="Profilə qayıt" style={{ textDecoration: 'none', display: 'grid', placeItems: 'center', width: 36, height: 36, padding: 0, border: '1px solid rgba(167,139,250,.72)', borderRadius: 12, background: 'linear-gradient(145deg, rgba(91,33,182,.96), rgba(49,46,129,.97))', color: '#fff', boxShadow: '0 4px 16px rgba(76,29,149,.38), inset 0 1px 0 rgba(255,255,255,.16)' }}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5" /><path d="m12 5-7 7 7 7" /></svg></AppLink>
        <h1 className={styles.glassTitle}>⚙️ {t.title}</h1>
        <div style={{ width: 36 }} />
      </header>

      {toast && <div className={styles.settingsToast} role="status">{toast}</div>}
      {saveError && <p role="alert" className={styles.settingsHint}>{saveError}</p>}

      <div className={styles.settingsScroll}>
        <p className={styles.settingsSubtitle}>{t.subtitle}</p>

        <section className={styles.settingsSection}><h2>🎬 Creator</h2><AppLink href="/dashboard/" className={styles.primaryBtn} style={{ display: 'block', textAlign: 'center', textDecoration: 'none' }}>Creator panelini aç</AppLink></section>

        <section className={styles.settingsSection}>
          <h2>🌐 {t.language}</h2>
          <div className={styles.langRow}>
            {langs.map((l) => (
              <button
                key={l.id}
                type="button"
                className={`${styles.langBtn} ${language === l.id ? styles.langBtnActive : ''}`}
                onClick={() => setLanguage(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
        </section>

        <section className={styles.settingsSection}>
          <h2>🔔 {t.notifications}</h2>
          {android && canManageAccount && (
            <div className={styles.settingsRow} style={{ flexWrap: 'wrap', gap: 8 }}>
              <button type="button" disabled={pushBusy} onClick={async () => {
                setPushBusy(true);
                setPushStatus('');
                try {
                  const enabled = await registerNativePushDevice(userId, { requestPermission: true, forceRefresh: true });
                  setPushStatus(enabled ? 'Cihaz bildiriş serverində qeydiyyatdan keçdi.' : 'Android bildiriş icazəsini sistem ayarlarında açın.');
                } catch (error) {
                  const message = error instanceof Error ? error.message : 'Naməlum xəta';
                  setPushStatus('Bildiriş qeydiyyatı alınmadı: ' + message);
                } finally {
                  setPushBusy(false);
                }
              }}>{pushBusy ? 'Yoxlanılır…' : 'Zəng bildirişlərini yenilə'}</button>
              {pushStatus && <small role="status">{pushStatus}</small>}
            </div>
          )}

          <Toggle
            label={t.notifMessages}
            checked={settings.notifications.messages}
            onChange={(v) => void updateSettings({ notifications: { messages: v } })}
          />
          <Toggle
            label={t.notifLikes}
            checked={settings.notifications.likes}
            onChange={(v) => void updateSettings({ notifications: { likes: v } })}
          />
          <Toggle
            label={t.notifFollowers}
            checked={settings.notifications.followers}
            onChange={(v) => void updateSettings({ notifications: { followers: v } })}
          />
          <Toggle
            label={t.notifAlliance}
            checked={settings.notifications.alliance}
            onChange={(v) => void updateSettings({ notifications: { alliance: v } })}
          />
          <Toggle
            label={t.notifMarketing}
            checked={settings.notifications.marketing}
            onChange={(v) => void updateSettings({ notifications: { marketing: v } })}
          />
        </section>

        <section className={styles.settingsSection}>
          <h2>🔒 {t.privacy}</h2>
          <Toggle
            label={t.profilePublic}
            checked={settings.privacy.profilePublic}
            onChange={(v) => void updateSettings({ privacy: { profilePublic: v } })}
          />
          <Toggle
            label={t.showOnline}
            checked={settings.privacy.showOnlineStatus}
            onChange={(v) => void updateSettings({ privacy: { showOnlineStatus: v } })}
          />
          <Toggle
            label={t.showActivity}
            checked={settings.privacy.showActivity}
            onChange={(v) => void updateSettings({ privacy: { showActivity: v } })}
          />
          <label className={styles.settingsRow}>
            <span>{t.allowMessages}</span>
            <select
              className={styles.settingsSelect}
              value={settings.privacy.allowMessagesFrom}
              onChange={(e) =>
                void updateSettings({
                  privacy: {
                    allowMessagesFrom: e.target.value as 'everyone' | 'followers' | 'none',
                  },
                })              }
            >
              <option value="everyone">{t.everyone}</option>
              <option value="followers">{t.followersOnly}</option>
              <option value="none">{t.nobody}</option>
            </select>
          </label>
        </section>

        <section className={styles.settingsSection}>
          <h2>🎨 {t.appearance}</h2>
          <label className={styles.settingsRow}>
            <span>{t.theme}</span>
            <select
              className={styles.settingsSelect}
              value={settings.appearance.theme}
              onChange={(e) =>
                void updateSettings({
                  appearance: {
                    theme: e.target.value as 'dark' | 'light' | 'system',
                  },
                })              }
            >
              <option value="dark">{t.dark}</option>
              <option value="light">{t.light}</option>
              <option value="system">{t.system}</option>
            </select>
          </label>
          <Toggle
            label={t.reduceMotion}
            checked={settings.appearance.reduceMotion}
            onChange={(v) => void updateSettings({ appearance: { reduceMotion: v } })}
          />
        </section>

        <section className={styles.settingsSection}>
          <h2>👤 {t.account}</h2>
          <Toggle
            label={t.readReceipts}
            checked={settings.account.readReceipts}
            onChange={(v) => void updateSettings({ account: { readReceipts: v } })}
          />
          <Toggle
            label={t.autoPlay}
            checked={settings.account.autoPlayVideos}
            onChange={(v) => void updateSettings({ account: { autoPlayVideos: v } })}
          />

          <div className={styles.dangerZone}>
            <h3 className={styles.dangerZoneTitle}>⚠️ {t.dangerZone}</h3>
            <p className={styles.settingsHint}>{t.dangerHint}</p>
            {!canManageAccount ? (
              <p className={styles.settingsHint}>{t.guestAccountHint}</p>
            ) : (
              <>
                {frozen && <p className={styles.frozenBanner}>{t.frozenBanner}</p>}
                {frozen ? (
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={accountBusy}
                    onClick={() => void handleUnfreeze()}
                  >
                    {accountBusy ? t.accountBusy : t.unfreezeAccount}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.warnBtn}
                    disabled={accountBusy || String(userId).trim() === SUPER_ADMIN_ID}
                    onClick={() => setConfirmAction('freeze')}
                  >
                    {t.freezeAccount}
                  </button>
                )}
                <button
                  type="button"
                  className={styles.dangerBtn}
                  disabled={accountBusy || String(userId).trim() === SUPER_ADMIN_ID}
                  onClick={() => {
                    if (String(userId).trim() === SUPER_ADMIN_ID) {
                      notify(t.adminDeleteBlocked);
                      return;
                    }
                    setConfirmAction('delete');
                  }}
                >
                  {t.deleteAccount}
                </button>
              </>
            )}
          </div>
        </section>

        <section className={styles.settingsSection}>
          <h2>🔐 {t.security}</h2>
          <p className={styles.settingsHint}>{t.passNote}</p>
          <input className={styles.input} type="password" autoComplete="current-password" placeholder={t.oldPass} value={oldPass} onChange={(e) => setOldPass(e.target.value)} />
          <input className={styles.input} type="password" autoComplete="new-password" placeholder={t.newPass} value={newPass} onChange={(e) => setNewPass(e.target.value)} />
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={!canManageAccount || passwordBusy || !oldPass || newPass.length < 6}
            onClick={async () => {
              const current = auth.currentUser;
              if (!current?.email || !current.providerData.some((p) => p.providerId === 'password')) {
                notify('Şifrəni dəyişmək üçün e-poçt və şifrə ilə daxil olun.'); return;
              }
              setPasswordBusy(true);
              try {
                await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, oldPass));
                await updatePassword(current, newPass);
                setOldPass(''); setNewPass('');
                notify('Şifrə uğurla dəyişdirildi.');
              } catch { notify('Şifrə dəyişdirilmədi. Cari şifrəni və yeni şifrənin tələblərini yoxlayın.'); }
              finally { setPasswordBusy(false); }
            }}
          >
            {t.savePass}
          </button>
        </section>

        <ReferralSection />

        <section className={styles.settingsSection}>
          <h2>🚫 {t.blocked}</h2>
          <p className={styles.settingsHint}>{t.blockedHint}</p>
          {blockedLoading ? (
            <p className={styles.settingsHint}>Yüklənir...</p>
          ) : blockedUsers.length === 0 ? (
            <p className={styles.settingsHint}>Əngəllənmiş hesab yoxdur.</p>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {blockedUsers.map((profile) => (
                <div key={profile.id} className={styles.settingsRow} style={{ gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                    {profile.avatar ? (
                      <NextImage unoptimized width={42} height={42} src={profile.avatar} alt="" style={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'cover' }} />
                    ) : (
                      <div style={{ width: 42, height: 42, borderRadius: '50%', background: '#334155', display: 'grid', placeItems: 'center' }}>👤</div>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{[profile.name, profile.surname].filter(Boolean).join(' ') || ('İstifadəçi #' + profile.id)}</div>
                      {profile.handle && <div className={styles.settingsHint}>@{profile.handle}</div>}
                    </div>
                  </div>
                  <button type="button" className={styles.secondaryBtn} disabled={unblockingId === profile.id} onClick={() => void handleUnblock(profile.id)}>
                    {unblockingId === profile.id ? 'Gözlə...' : 'Blokdan çıxar'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={styles.settingsSection}>
          <h2>📞 {t.support}</h2>
          <p className={styles.settingsHint}>{t.supportText}</p>
          <a className={styles.settingsContact} href={'tel:' + t.phone.replace(/\s/g, '')}>{t.phone}</a>
          <a className={styles.settingsContact} href={'mailto:' + t.email}>{t.email}</a>
          <AppLink href="/privacy">Məxfilik siyasəti</AppLink>
          <AppLink href="/terms">İstifadə şərtləri</AppLink>
        </section>

        <section className={styles.settingsSection}>
          <h2>💬 {t.feedback}</h2>
          <textarea
            className={styles.input}
            rows={4}
            maxLength={5000}
            placeholder={t.feedbackPlaceholder}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
          />
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={feedbackBusy || !canManageAccount || !feedback.trim()}
            onClick={async () => {
              setFeedbackBusy(true);
              try {
                await submitFeedback({ userId, text: feedback.trim(), category: 'general' });
                notify(t.savedSync); setFeedback('');
              } catch { notify('Rəyi göndərmək mümkün olmadı. Yenidən cəhd edin.'); }
              finally { setFeedbackBusy(false); }
            }}
          >
            {t.send}
          </button>
        </section>

        <section className={styles.settingsSection}>
          <button
            type="button"
            className={styles.settingsRow}
            onClick={() => setAboutOpen(true)}
            style={{ width: '100%', cursor: 'pointer', textAlign: 'left', border: 0, background: 'transparent', color: 'inherit', font: 'inherit' }}
          >
            <span>ℹ️ {t.about}</span>
            <span aria-hidden="true">›</span>
          </button>
        </section>

        <section className={styles.settingsSection} style={{ paddingBottom: 28 }}>
          <button
            type="button"
            className={styles.dangerBtn}
            disabled={loggingOut || accountBusy}
            onClick={() => void handleLogout()}
            style={{ width: '100%', minHeight: 50, marginTop: 4, background: '#dc2626', border: '1px solid #b91c1c', color: '#fff', fontWeight: 800 }}
          >
            {loggingOut ? 'Çıxış edilir…' : '↪ Hesabdan çıxış'}
          </button>
        </section>
      </div>

      <AppBottomNav activeTab="profile" />

      {aboutOpen && (
        <div className={styles.confirmOverlay} onClick={() => setAboutOpen(false)} role="presentation">
          <div className={styles.confirmSheet} role="dialog" aria-modal="true" aria-labelledby="gesbx-about-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="gesbx-about-title" className={styles.modalTitle}>GESBX — Rəqəmsal sosial platforma</h2>
            <p className={styles.settingsHint}>
              GESBX insanları bir araya gətirən, ünsiyyət və yaradıcılığı bir platformada birləşdirən sosial tətbiqdir.
            </p>
            <div style={{ display: 'grid', gap: 10, margin: '16px 0' }}>
              <div><strong>💬 Ünsiyyət:</strong> şəxsi mesajlar və media paylaşımı.</div>
              <div><strong>👥 İcma:</strong> profillər, izləmə, dostluq və istifadəçiləri kəşf etmə.</div>
              <div><strong>🎬 Paylaşımlar:</strong> foto, video və qısa məzmunlarla qarşılıqlı əlaqə.</div>
              <div><strong>🎮 Aktivlik:</strong> XP, nailiyyətlər və dəvət sistemi.</div>
              <div><strong>🔐 Nəzarət:</strong> məxfilik, bildirişlər və hesab təhlükəsizliyi ayarları.</div>
            </div>
            <p className={styles.settingsHint}>Məqsədimiz ünsiyyəti, paylaşmağı və icma qurmağı bir yerdə rahat və təhlükəsiz etməkdir.</p>
            <p className={styles.settingsHint}>Versiya: GESBX v0.1.0</p>
            <button type="button" className={styles.primaryBtn} onClick={() => setAboutOpen(false)}>Bağla</button>
          </div>
        </div>
      )}

      {confirmAction && (
        <div className={styles.confirmOverlay} onClick={closeConfirm} role="presentation">
          <div
            className={styles.confirmSheet}
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className={styles.modalTitle}>
              {confirmAction === 'freeze' ? t.freezeTitle : t.deleteTitle}
            </h2>
            <p className={styles.settingsHint}>
              {confirmAction === 'freeze' ? t.freezeText : t.deleteText}
            </p>
            {confirmAction === 'delete' && (
              <input
                className={styles.input}
                value={deleteWord}
                onChange={(e) => setDeleteWord(e.target.value)}
                placeholder={t.deleteConfirmLabel}
                autoComplete="off"
              />
            )}
            {confirmAction === 'delete' && <input type="password" autoComplete="current-password" className={styles.input} value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} placeholder={t.oldPass} />}
            <button
              type="button"
              className={confirmAction === 'delete' ? styles.dangerBtn : styles.warnBtn} style={confirmAction === 'delete' ? { color: '#ff5b64', background: 'rgba(127,29,29,.22)', border: '1px solid rgba(248,113,113,.45)' } : undefined}
              disabled={
                accountBusy ||
                (confirmAction === 'delete' && (deleteWord.trim() !== t.deleteConfirmWord || !deletePassword))
              }
              onClick={() => void (confirmAction === 'freeze' ? handleFreeze() : handleDelete())}
            >
              {accountBusy
                ? t.accountBusy
                : confirmAction === 'freeze'
                  ? t.freezeConfirm
                  : t.deleteConfirm}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={accountBusy}
              onClick={closeConfirm}
            >
              {t.cancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
