'use client';

import React from 'react';
import styles from '@/app/components/social/social.module.css';
import type { StoredMessage } from '@/app/lib/messageService';

export interface MessageContextMenuProps {
  message: StoredMessage;
  anchor: DOMRect;
  myId: string;
  onEdit?: () => void;
  onPin?: () => void;
  onReply?: () => void;
  onForward?: () => void;
  onReact?: (emoji: string) => void;
  onDelete: () => void;
  onCopy: () => void;
  onClose: () => void;
}

const QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🔥'];

function ActionIcon({ type }: { type: 'pin' | 'reply' | 'forward' | 'copy' }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (type === 'pin') return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><path d="m16 3 5 5-4 1-4 4-1 5-2-2-6 5 5-6-2-2 5-1 4-4z" /><path d="m5 19 4-4" /></svg>;
  if (type === 'reply') return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><path d="M9 10 4 14l5 4" /><path d="M4 14h9a6 6 0 0 1 6 6" /><path d="M9 10h6a5 5 0 0 1 5 5" /></svg>;
  if (type === 'forward') return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><path d="M14 5 21 12l-7 7" /><path d="M21 12H9a5 5 0 0 0-5 5v2" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></svg>;
}

export default function MessageContextMenu({
  message,
  anchor,
  myId,
  onEdit,
  onPin,
  onReply,
  onForward,
  onReact,
  onDelete,
  onCopy,
  onClose,
}: MessageContextMenuProps) {
  const mine = message.senderId === myId;
  const canEdit = mine && message.type === 'text';
  const canCopy = Boolean(message.text?.trim());
  const top = Math.min(anchor.top - 8, window.innerHeight - 360);
  const left = Math.min(Math.max(12, anchor.left), window.innerWidth - 292);

  return (
    <>
      <div className={styles.contextMenuBackdrop} onClick={onClose} aria-hidden />
      <div
        className={styles.contextMenuPopup}
        style={{ top: `${Math.max(12, top)}px`, left: `${left}px` }}
        role="menu"
      >
        <div className={styles.messageQuickReactions} aria-label="Reaksiya seç">
          {QUICK_REACTIONS.map((emoji) => (
            <button key={emoji} type="button" aria-label={`Reaksiya ${emoji}`} onClick={() => onReact?.(emoji)}>
              {emoji}
            </button>
          ))}
        </div>
        <div className={styles.messageContextActions}>
          {onPin && (
            <button type="button" className={styles.messageContextAction} onClick={onPin}>
              <span className={styles.messageContextActionIcon}><ActionIcon type="pin" /></span>
              <span>{message.pinnedBy?.includes(myId) ? 'Sancaqdan çıxar' : 'Sabitlə'}</span>
            </button>
          )}
          {onReply && (
            <button type="button" className={styles.messageContextAction} onClick={onReply}>
              <span className={styles.messageContextActionIcon}><ActionIcon type="reply" /></span>
              <span>Cavabla</span>
            </button>
          )}
          {onForward && (
            <button type="button" className={styles.messageContextAction} onClick={onForward}>
              <span className={styles.messageContextActionIcon}><ActionIcon type="forward" /></span>
              <span>Yönləndir</span>
            </button>
          )}
          {canCopy && (
            <button type="button" className={styles.messageContextAction} onClick={onCopy}>
              <span className={styles.messageContextActionIcon}><ActionIcon type="copy" /></span>
              <span>Kopyala</span>
            </button>
          )}
        </div>
        {(canEdit || true) && (
          <div className={styles.messageContextMore}>
            {canEdit && onEdit && <button type="button" className={styles.contextMenuItem} onClick={onEdit}>Redaktə et</button>}
            <button type="button" className={`${styles.contextMenuItem} ${styles.contextMenuDanger}`} onClick={onDelete}>Sil</button>
          </div>
        )}
      </div>
    </>
  );
}
