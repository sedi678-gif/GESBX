'use client';

import NextImage from 'next/image';
import React, { useRef } from 'react';
import { useLongPress } from '@/app/hooks/useLongPress';
import type { StoredMessage } from '@/app/lib/messageService';
import styles from '@/app/components/social/social.module.css';

interface ChatMessageRowProps {
  message: StoredMessage;
  myId: string;
  avatar?: string;
  selected: boolean;
  selectionMode: boolean;
  children: React.ReactNode;
  onBubbleLongPress: (message: StoredMessage, anchor: DOMRect) => void;
  onGutterLongPress: (message: StoredMessage) => void;
  onToggleSelect: (message: StoredMessage) => void;
  onOpenMedia?: (message: StoredMessage) => void;
}

export default function ChatMessageRow({
  message,
  myId,
  avatar,
  selected,
  selectionMode,
  children,
  onBubbleLongPress,
  onGutterLongPress,
  onToggleSelect,
}: ChatMessageRowProps) {
  const bubbleRef = useRef<HTMLDivElement>(null);
  const mine = message.senderId === myId;

  const gutterPress = useLongPress(() => onGutterLongPress(message));

  const bubblePress = useLongPress(
    () => {
      const el = bubbleRef.current;
      if (!el) return;
      onBubbleLongPress(message, el.getBoundingClientRect());
    },
    {
      onClick: () => {
        if (selectionMode) onToggleSelect(message);
      },
    }
  );

  return (
    <div
      data-message-id={message.id}
      className={`${styles.messageRow} ${mine ? styles.messageRowMine : styles.messageRowTheirs} ${
        selected ? styles.messageRowSelected : ''
      }`}
    >
      <div
        className={styles.messageSelectGutter}
        {...gutterPress}
        aria-label="Mesaj seç"
      >
        {(selectionMode || selected) && (
          <span className={`${styles.messageSelectCircle} ${selected ? styles.messageSelectCircleOn : ''}`}>
            {selected ? '✓' : ''}
          </span>
        )}
      </div>
      {message.type !== 'call' ? <NextImage unoptimized width={40} height={40} src={avatar || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='50' fill='%23334155'/%3E%3Ccircle cx='50' cy='37' r='18' fill='%2394a3b8'/%3E%3Cpath d='M18 91c3-20 15-30 32-30s29 10 32 30' fill='%2394a3b8'/%3E%3C/svg%3E"} alt="" className={styles.messageRowAvatar} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='50' fill='%23334155'/%3E%3Ccircle cx='50' cy='37' r='18' fill='%2394a3b8'/%3E%3Cpath d='M18 91c3-20 15-30 32-30s29 10 32 30' fill='%2394a3b8'/%3E%3C/svg%3E"; }} /> : null}
      <div ref={bubbleRef} className={styles.messageBubbleCol} {...bubblePress}>
        {children}
      </div>
    </div>
  );
}
