"use client";

import React, { useEffect, useRef, useState } from 'react';
import { AllianceData, MessageData } from './types';
import { AllianceHubMessage } from '@/app/components/chat/ChatUiParts';
import { IconSend } from '@/app/components/messages/MessageHubIcons';
import styles from './alliance.module.css';

interface AllianceMapEmbeddedChatProps {
  allianceMessages: MessageData[];
  activeAlliance: AllianceData | null;
  currentUserName: string;
  onSendMessage: (text: string, channel: 'alliance') => void;
  onCollapse?: () => void;
}

export default function AllianceMapEmbeddedChat({
  allianceMessages,
  activeAlliance,
  currentUserName,
  onSendMessage,
  onCollapse,
}: AllianceMapEmbeddedChatProps) {
  const [chatMessage, setChatMessage] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const canChat = Boolean(activeAlliance?.id);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [allianceMessages]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const message = chatMessage.trim();
    if (!message || !canChat) return;
    onSendMessage(message, 'alliance');
    setChatMessage('');
  };

  return (
    <section className={styles.mapChatPanel} aria-label="İttifaq söhbəti">
      <header className={styles.epChatHeader}>
        <div className={styles.epChatTitleGroup}>
          <span className={styles.epChatTitleIcon} aria-hidden="true">✦</span>
          <div>
            <strong>İTTİFAQ SÖHBƏTİ</strong>
            <span className={styles.epChatSubtitle}>
              {activeAlliance ? activeAlliance.name : 'Üzvlər üçün məxfi kanal'}
            </span>
          </div>
        </div>
        <span className={styles.epChatMembersOnly}>YALNIZ ÜZVLƏR</span>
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

      {!canChat ? (
        <div className={styles.epChatAccessNotice} role="status">
          <span className={styles.epChatLock} aria-hidden="true">♙</span>
          <strong>Bu söhbət yalnız ittifaq üzvləri üçündür</strong>
          <p>Mesajları görmək və yazmaq üçün əvvəlcə bir ittifaqa qoşul.</p>
        </div>
      ) : (
        <>
          <div className={styles.epChatPrivacyLine}>
            <span className={styles.epChatPrivacyDot} />
            Bu kanal yalnız {activeAlliance?.name ?? 'ittifaqınız'} ittifaqının üzvlərinə açıqdır
          </div>

          <div ref={scrollRef} className={styles.epChatMessages}>
            {allianceMessages.length === 0 ? (
              <p className={styles.epChatEmpty}>Hələ mesaj yoxdur. İlk mesajı sən yaz!</p>
            ) : (
              allianceMessages.map((message) => (
                <AllianceHubMessage
                  key={message.id}
                  msg={message}
                  currentUserName={currentUserName}
                />
              ))
            )}
          </div>

          <form onSubmit={handleSubmit} className={styles.epChatForm}>
            <input
              type="text"
              placeholder="İttifaq üzvlərinə mesaj yaz..."
              value={chatMessage}
              onChange={(event) => setChatMessage(event.target.value)}
              maxLength={1000}
              aria-label="İttifaq mesajı"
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
