"use client";

import React, { useEffect, useState } from 'react';
import { useUser } from '@/context/UserContext';
import { getLocalProfileDisplayName } from '@/app/lib/userId';
import { useAllianceBrain } from './AllianceBrainContext';
import AllianceMapEmbeddedChat from './AllianceMapEmbeddedChat';
import { useAllianceScreenBusy } from './AllianceScreenBusy';
import AllianceMapRoundBtn from './AllianceMapRoundBtn';
import { IconMapChat } from './AllianceMapIcons';
import styles from './alliance.module.css';

export default function AllianceChatDock() {
  const { user } = useUser();
  const userName = user?.displayName || user?.email || getLocalProfileDisplayName();
  const busy = useAllianceScreenBusy();
  const [open, setOpen] = useState(false);
  const { activeAlliance, globalMessages, allianceMessages, handleSendMessage } = useAllianceBrain();
  const latestAllianceMessages = allianceMessages.slice(-2);

  useEffect(() => {
    if (busy) setOpen(false);
  }, [busy]);

  return (
    <div
      className={`${styles.allianceChatStay} ${open ? '' : styles.allianceChatStayCollapsed} ${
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
                <b>{message.user}:</b> {message.text}
              </span>
            )) : <span className={styles.allianceChatPreviewEmpty}>Hələ mesaj yoxdur</span>}
          </span>
        </button>
      )}
    </div>
  );
}
