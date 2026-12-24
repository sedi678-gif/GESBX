"use client";

import React from 'react';
import { MessageData } from '@/app/components/alliance/types';
import styles from './chatUi.module.css';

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
}: {
  msg: MessageData;
  currentUserName: string;
  avatarUrl?: string;
  conversationStyle?: boolean;
}) {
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

  const mine = msg.user === currentUserName;

  return (
    <div className={`${styles.hubRow} ${conversationStyle ? styles.hubConversationRow : ''}`}>
      <div className={styles.hubAvatar} aria-hidden="true">
        {avatarUrl ? <img className={styles.hubAvatarImage} src={avatarUrl} alt="" /> : msg.user.charAt(0).toUpperCase()}
      </div>
      <div className={`${styles.hubBody} ${conversationStyle ? styles.hubConversationBody : ''}`}>
        <div className={styles.hubHead}>
          <span className={`${styles.hubAuthor} ${mine ? styles.hubAuthorMine : ''} ${conversationStyle ? styles.hubConversationText : ''}`}>{msg.user}</span>
          <span className={`${styles.hubTime} ${conversationStyle ? styles.hubConversationText : ''}`}>{msg.time}</span>
        </div>
        <span className={`${styles.hubText} ${conversationStyle ? styles.hubConversationText : ''}`}>{msg.text}</span>
      </div>
    </div>
  );
}
