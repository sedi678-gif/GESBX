"use client";

import React, { useEffect, useState } from 'react';
import { useUser } from '@/context/UserContext';
import { getLocalProfileDisplayName } from '@/app/lib/userId';
import { useAllianceBrain } from './AllianceBrainContext';
import AllianceMapEmbeddedChat from './AllianceMapEmbeddedChat';
import { useAllianceScreenBusy } from './AllianceScreenBusy';
import { IconMapChat } from './AllianceMapIcons';
import styles from './alliance.module.css';

export default function AllianceChatDock() {
  const { user } = useUser();
  const busy = useAllianceScreenBusy();
  const [open, setOpen] = useState(false);
  const { activeAlliance, myProfile, players, globalMessages, allianceMessages, handleSendMessage } = useAllianceBrain();
  const localProfileName = getLocalProfileDisplayName();
  const userName = (localProfileName !== 'İstifadəçi' ? localProfileName : '') || myProfile?.displayName || user?.displayName || 'Oyunçu';
  const latestAllianceMessages = allianceMessages.slice(-2);

  const getMessageAuthor = (message: (typeof latestAllianceMessages)[number]) => {
    if (message.userId && message.userId === myProfile?.odId) return userName;
    const profileName = message.userId
      ? players.find((player) => player.odId === message.userId)?.displayName
      : undefined;
    return profileName || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(message.user) ? 'Oyunçu' : message.user);
  };

  useEffect(() => {
    if (busy) setOpen(false);
  }, [busy]);

  return (
    <div
      className={`${styles.allianceChatStay} ${open ? styles.allianceChatStayExpanded : styles.allianceChatStayCollapsed} ${
        busy ? styles.allianceChatStayHidden : ''
      }`}
      aria-hidden={busy}
    >
      {open ? (
        <AllianceMapEmbeddedChat
          globalMessages={globalMessages}
          allianceMessages={allianceMessages}
          activeAlliance={activeAlliance}
          currentUserName={userName}
          currentUserId={myProfile?.odId}
          players={players}
          onSendMessage={(text, channel) => void handleSendMessage(text, channel)}
          onCollapse={() => setOpen(false)}
        />
      ) : (
        <button
          type="button"
          className={styles.allianceChatPreviewButton}
          onClick={() => setOpen(true)}
          title="İttifaq söhbətini aç"
          aria-label="İttifaq söhbətini aç"
        >
          <span className={styles.allianceChatPreviewHead}>
            <span className={styles.allianceChatPreviewIcon}><IconMapChat /></span>
            <strong>İTTİFAQ SÖHBƏTİ</strong>
            <span className={styles.allianceChatLive}>CANLI</span>
          </span>
          <span className={styles.allianceChatPreviewMessages}>
            {latestAllianceMessages.length ? latestAllianceMessages.map((message) => (
              <span className={styles.allianceChatPreviewMessage} key={message.id}>
                <b>{getMessageAuthor(message)}:</b> {message.text}
              </span>
            )) : <span className={styles.allianceChatPreviewEmpty}>Hələ mesaj yoxdur</span>}
          </span>
        </button>
      )}
    </div>
  );
}
