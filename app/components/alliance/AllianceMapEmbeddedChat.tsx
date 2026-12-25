"use client";

import NextImage from 'next/image';
import React, { useEffect, useRef, useState } from 'react';
import { AllianceData, ChatChannel, MessageData, PlayerProfile } from './types';
import { AllianceHubMessage } from '@/app/components/chat/ChatUiParts';
import { IconSend } from '@/app/components/messages/MessageHubIcons';
import { getAllianceIconSrc } from './iconCatalog';
import { getUserProfile } from '@/app/lib/socialService';
import styles from './alliance.module.css';

interface AllianceMapEmbeddedChatProps {
  globalMessages: MessageData[];
  allianceMessages: MessageData[];
  activeAlliance: AllianceData | null;
  currentUserName: string;
  currentUserId?: string;
  players: PlayerProfile[];
  onSendMessage: (text: string, channel: ChatChannel) => void;
  onCollapse?: () => void;
}

export default function AllianceMapEmbeddedChat({
  globalMessages,
  allianceMessages,
  activeAlliance,
  currentUserName,
  currentUserId,
  players,
  onSendMessage,
  onCollapse,
}: AllianceMapEmbeddedChatProps) {
  // Open on the private alliance channel by default; global remains one tap away.
  const [channel, setChannel] = useState<ChatChannel>('alliance');
  const [chatMessage, setChatMessage] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const avatarLookupStarted = useRef(new Set<string>());
  const [resolvedAvatars, setResolvedAvatars] = useState<Record<string, string>>({});
  const canChatAlliance = Boolean(activeAlliance?.id);
  const messages = channel === 'alliance' ? allianceMessages : globalMessages;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, channel]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const message = chatMessage.trim();
    if (!message || (channel === 'alliance' && !canChatAlliance)) return;
    onSendMessage(message, channel);
    setChatMessage('');
  };

  useEffect(() => {
    const missingIds = Array.from(new Set(messages
      .map((message) => message.userId)
      .filter((id): id is string => Boolean(id))))
       .filter((id) => !messages.some((message) => message.userId === id && message.avatarUrl)
        && !players.some((player) => player.odId === id && player.avatarUrl)
        && !resolvedAvatars[id]
        && !avatarLookupStarted.current.has(id));

    missingIds.forEach((id) => avatarLookupStarted.current.add(id));
    if (missingIds.length === 0) return;

    let cancelled = false;
    void Promise.all(missingIds.map(async (id) => {
      try {
        const profile = await getUserProfile(id);
        return [id, profile?.avatar || ''] as const;
      } catch {
        return [id, ''] as const;
      }
    })).then((entries) => {
      if (cancelled) return;
      setResolvedAvatars((current) => {
        const next = { ...current };
        entries.forEach(([id, avatar]) => {
          if (avatar) next[id] = avatar;
        });
        return next;
      });
    });

    return () => { cancelled = true; };
  }, [messages, players, resolvedAvatars]);

  const placeholder = channel === 'global'
    ? 'Qlobal mesaj yaz...'
    : canChatAlliance
      ? 'İttifaq üzvlərinə mesaj yaz...'
      : 'İttifaq söhbəti üçün ittifaqa qoşul';

  return (
    <section className={styles.mapChatPanel} aria-label="Söhbət">
      <header className={styles.epChatHeader}>
        <div className={`${styles.epChatTitleGroup} ${channel === 'global' ? styles.epChatGlobalTitleGroup : ''}`}>
          {channel === 'alliance' ? (
            <>
              <span className={styles.epChatAllianceEmblem} aria-hidden="true">
                <NextImage unoptimized width={40} height={40} src={getAllianceIconSrc(activeAlliance?.iconId ?? 'viking-01')} alt="" draggable={false} />
              </span>
              <div>
                <strong>{activeAlliance?.name ?? 'İttifaq söhbəti'}</strong>
              </div>
            </>
          ) : (
            <>
              <span className={styles.epChatTitleIcon} aria-hidden="true">
                <svg viewBox="0 0 24 24" role="img" focusable="false">
                  <defs>
                    <linearGradient id="globalShieldGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#3b82f6" />
                      <stop offset="52%" stopColor="#6366f1" />
                      <stop offset="100%" stopColor="#9333ea" />
                    </linearGradient>
                  </defs>
                  <path d="M12 2.5 20 5.5v5.7c0 5.1-3.4 8.5-8 10.3-4.6-1.8-8-5.2-8-10.3V5.5l8-3Z" fill="url(#globalShieldGradient)" stroke="url(#globalShieldGradient)" strokeWidth="1.4" strokeLinejoin="round" />
                </svg>
              </span>
              <div>
                <strong>QLOBAL SÖHBƏT</strong>
              </div>
            </>
          )}
        </div>
        {channel === 'alliance' ? (
          <span className={styles.epChatMembersOnly}>YALNIZ ÜZVLƏR</span>
        ) : (
          <span className={styles.epChatMembersOnly}>HAMI ÜÇÜN</span>
        )}
        {onCollapse ? (
          <button
            type="button"
            className={styles.epChatClose}
            onClick={onCollapse}
            aria-label="Söhbəti bağla"
          >
            ✕
          </button>
        ) : null}
      </header>

      <div className={styles.epChatTabs} role="tablist" aria-label="Söhbət kanalı">
        <button
          type="button"
          role="tab"
          aria-selected={channel === 'alliance'}
          className={channel === 'alliance' ? styles.epChatTabActive : styles.epChatTab}
          onClick={() => setChannel('alliance')}
        >
          <span className={styles.epChatTabIcon} aria-hidden="true">🛡️</span><span>İttifaq</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={channel === 'global'}
          className={channel === 'global' ? styles.epChatTabActive : styles.epChatTab}
          onClick={() => setChannel('global')}
        >
          <span className={styles.epChatTabIcon} aria-hidden="true">🌍</span><span>Qlobal</span>
        </button>
      </div>

      {channel === 'alliance' && !canChatAlliance ? (
        <div className={styles.epChatAccessNotice} role="status">
          <span className={styles.epChatLock} aria-hidden="true">♙</span>
          <strong>Bu söhbət yalnız ittifaq üzvləri üçündür</strong>
          <p>Mesajları görmək və yazmaq üçün əvvəlcə bir ittifaqa qoşul.</p>
        </div>
      ) : (
        <>

          <div ref={scrollRef} className={styles.epChatMessages}>
            {messages.length === 0 ? (
              <p className={styles.epChatEmpty}>Hələ mesaj yoxdur. İlk mesajı sən yaz!</p>
            ) : (
              messages.map((message) => {
                const profileName = message.userId === currentUserId
                  ? currentUserName
                  : message.userId
                    ? players.find((player) => player.odId === message.userId)?.displayName
                    : undefined;
                const safeName = profileName || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(message.user) ? 'Oyunçu' : message.user);
                const displayMessage = { ...message, user: safeName };
                const profile = message.userId
                  ? players.find((player) => player.odId === message.userId)
                  : undefined;
                const avatarUrl = message.avatarUrl || profile?.avatarUrl || (message.userId ? resolvedAvatars[message.userId] : undefined);
                return (
                  <AllianceHubMessage
                    key={message.id}
                    msg={displayMessage}
                    currentUserName={currentUserName}
                    avatarUrl={avatarUrl}
                    conversationStyle
                    currentUserId={currentUserId}
                  />
                );
              })
            )}
          </div>

          <form onSubmit={handleSubmit} className={styles.epChatForm}>
            <input
              type="text"
              placeholder={placeholder}
              value={chatMessage}
              onChange={(event) => setChatMessage(event.target.value)}
              maxLength={1000}
              aria-label={channel === 'alliance' ? 'İttifaq mesajı' : 'Qlobal mesaj'}
            />
            <button
              type="submit"
              className={styles.epChatSendBtn}
              disabled={!chatMessage.trim()}
              aria-label="Mesajı göndər"
            >
              <IconSend />
            </button>
          </form>
        </>
      )}
    </section>
  );
}
