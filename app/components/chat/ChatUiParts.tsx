"use client";

import { useRouter } from 'next/navigation';
import { MembershipAction } from '@/app/components/alliance/MembershipActions';
import NextImage from 'next/image';
import { createPortal } from 'react-dom';
import React from 'react';
import { MessageData } from '@/app/components/alliance/types';
import styles from './chatUi.module.css';
import { useState } from 'react';
import { blockUser, reportContent } from '@/app/lib/socialService';

export function isSystemChatMessage(msg: MessageData): boolean {
  return msg.kind === 'system' || msg.user === 'Sistem' || msg.id.startsWith('welcome-');
}

export function ChatSystemPill({ children, time, className }: { children: React.ReactNode; time?: string; className?: string }) {
  return (
    <div className={styles.systemPillWrap}>
      <div className={`${styles.systemPill} ${className || ''}`}>
        <span className={styles.systemPillText}>{children}</span>
        {time ? <span className={styles.systemPillTime}>{time}</span> : null}
      </div>
    </div>
  );
}

export function AllianceHubMessage({
  msg,
  currentUserName,
  avatarUrl,
  conversationStyle = false,
  currentUserId,
}: {
  msg: MessageData;
  currentUserName: string;
  avatarUrl?: string;
  conversationStyle?: boolean;
  currentUserId?: string;
}) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [dialog, setDialog] = useState<'report' | 'block' | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [dialogMessage, setDialogMessage] = useState('');
  const liveWatchMatch = msg.text.match(/\[\[LIVE_ARENA_WATCH\|([^|]+)\|([^\]]+)\]\]/);
  const visibleSystemText = liveWatchMatch ? msg.text.replace(liveWatchMatch[0], '').trim() : msg.text;

  if (isSystemChatMessage(msg)) {
    return (
      <div className={styles.hubSystemRow}>
        <div className={styles.hubSystemPill}>
          <span className={styles.hubSystemText}>{visibleSystemText}</span>
          {liveWatchMatch ? (
            <button
              type="button"
              className={styles.hubLiveWatchButton}
              onClick={() => window.dispatchEvent(new CustomEvent('gesbx:watch-arena', {
                detail: {
                  matchId: liveWatchMatch[1],
                },
              }))}
            >
              ▶ Canlı izlə
            </button>
          ) : null}
          {msg.time ? <span className={styles.hubSystemTime}>{msg.time}</span> : null}
        </div>
      </div>
    );
  }

  const mine = msg.userId && currentUserId ? msg.userId === currentUserId : msg.user === currentUserName;
  const canOpenUserMenu = Boolean(conversationStyle && msg.userId && !mine && currentUserId && currentUserId !== msg.userId);

  const openProfile = () => {
    if (!msg.userId) return;
    router.push(`/profile?user=${encodeURIComponent(msg.userId)}`);
  };

  const handleReport = async () => {
    if (!msg.userId || !currentUserId || actionBusy || !reportReason.trim()) return;
    setActionBusy(true);
    setDialogMessage('');
    try {
      await reportContent({ reporterId: currentUserId, targetUserId: msg.userId, reason: reportReason.trim(), type: 'user' });
      setDialogMessage('Şikayət göndərildi.');
      setReportReason('');
      setTimeout(() => { setDialog(null); setDialogMessage(''); setMenuOpen(false); }, 900);
    } catch {
      setDialogMessage('Şikayət göndərilmədi. Bir daha cəhd edin.');
    } finally { setActionBusy(false); }
  };

  const handleBlock = async () => {
    if (!msg.userId || !currentUserId || actionBusy) return;
    setActionBusy(true);
    setDialogMessage('');
    try {
      await blockUser(currentUserId, msg.userId);
      setDialogMessage('İstifadəçi bloklandı.');
      setTimeout(() => { setDialog(null); setDialogMessage(''); setMenuOpen(false); }, 900);
    } catch {
      setDialogMessage('İstifadəçi bloklanmadı. Bir daha cəhd edin.');
    } finally { setActionBusy(false); }
  };

  return (
    <div className={`${styles.hubRow} ${conversationStyle ? styles.hubConversationRow : ''}`}>
      <button type="button" className={`${styles.hubAvatar} ${canOpenUserMenu ? styles.hubAvatarAction : ''}`} aria-label={`${msg.user} profil menyusunu aç`} onClick={() => canOpenUserMenu && setMenuOpen((open) => !open)} disabled={!canOpenUserMenu}>
        {avatarUrl ? <NextImage unoptimized width={40} height={40} className={styles.hubAvatarImage} src={avatarUrl} alt="" /> : msg.user.charAt(0).toUpperCase()}
      </button>
      <div className={`${styles.hubBody} ${conversationStyle ? styles.hubConversationBody : ''}`}>
        <div className={`${styles.hubHead} ${conversationStyle ? styles.hubConversationHead : ''}`}>
          <button type="button" className={`${styles.hubAuthor} ${mine ? styles.hubAuthorMine : ''} ${conversationStyle ? styles.hubConversationText : ''} ${canOpenUserMenu ? styles.hubAuthorAction : ''}`} onClick={() => canOpenUserMenu && setMenuOpen((open) => !open)} disabled={!canOpenUserMenu}>{msg.user}</button>
          <span className={`${styles.hubTime} ${conversationStyle ? styles.hubConversationText : ''}`}>{msg.time}</span>
        </div>
        <span className={`${styles.hubText} ${conversationStyle ? styles.hubConversationText : ''}`}>{msg.text}</span>
      </div>
      {menuOpen && canOpenUserMenu ? createPortal(
        <div className={styles.hubMenuBackdrop} onClick={() => setMenuOpen(false)}>
        <div className={styles.hubUserMenu} role="menu" onClick={event => event.stopPropagation()} aria-label={`${msg.user} üçün əməliyyatlar`}>
          <button type="button" className={styles.hubUserMenuClose} aria-label="Pəncərəni bağla" onClick={() => setMenuOpen(false)}>×</button>
          {msg.userId && <MembershipAction target={msg.userId} />}
          <button type="button" role="menuitem" onClick={openProfile}>👤 Profilə bax</button>
          <button type="button" role="menuitem" onClick={() => { setReportReason(''); setDialogMessage(''); setDialog('report'); }} disabled={actionBusy}>⚑ Şikayət et</button>
          <button type="button" role="menuitem" className={styles.hubUserMenuDanger} onClick={() => { setDialogMessage(''); setDialog('block'); }} disabled={actionBusy}>⊘ İstifadəçini blokla</button>
        </div>
        </div>, document.body
      ) : null}
      {dialog ? createPortal(
        <div className={styles.hubDialogBackdrop} onClick={() => !actionBusy && setDialog(null)}>
          <section className={styles.hubConfirmDialog} role="dialog" aria-modal="true" aria-labelledby="hub-dialog-title" onClick={event => event.stopPropagation()}>
            <h3 id="hub-dialog-title">{dialog === 'report' ? 'İstifadəçini şikayət et' : 'İstifadəçini blokla'}</h3>
            {dialog === 'report' ? (
              <textarea className={styles.hubDialogTextarea} value={reportReason} onChange={event => setReportReason(event.target.value)} placeholder="Şikayət səbəbini yazın..." maxLength={500} />
            ) : <p>“{msg.user}” istifadəçisini bloklamaq istəyirsiniz?</p>}
            {dialogMessage ? <p className={styles.hubDialogMessage}>{dialogMessage}</p> : null}
            <div className={styles.hubDialogActions}>
              <button type="button" className={styles.hubDialogCancel} onClick={() => { setDialog(null); setDialogMessage(''); }} disabled={actionBusy}>İmtina</button>
              {dialog === 'report' ? (
                <button type="button" className={styles.hubDialogPrimary} onClick={handleReport} disabled={actionBusy || !reportReason.trim()}>{actionBusy ? 'Göndərilir…' : 'Şikayət et və göndər'}</button>
              ) : (
                <button type="button" className={styles.hubDialogPrimary} onClick={handleBlock} disabled={actionBusy}>{actionBusy ? 'Bloklanır…' : 'Bəli'}</button>
              )}
            </div>
          </section>
        </div>, document.body
      ) : null}
    </div>
  );
}
