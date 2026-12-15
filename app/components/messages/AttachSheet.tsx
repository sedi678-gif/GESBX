"use client";

import React from 'react';
import styles from '../social/social.module.css';

interface AttachSheetProps {
  onGallery: () => void;
  onCameraPhoto: () => void;
  onCameraVideo: () => void;
  onDocument: () => void;
  onLocation: () => void;
  onClose: () => void;
}

const OPTIONS = [
  { key: 'gallery', label: 'Qalereya' },
  { key: 'cameraPhoto', label: 'Foto çək' },
  { key: 'cameraVideo', label: 'Video çək' },
  { key: 'document', label: 'Sənəd' },
  { key: 'location', label: 'Konum' },
] as const;

function AttachIcon({ kind }: { kind: (typeof OPTIONS)[number]['key'] }) {
  const gradientId = `attach-${kind}-gradient`;
  const common = { fill: 'none', stroke: `url(#${gradientId})`, strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg className={styles.waAttachSvg} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop stopColor="#70C8FF" />
          <stop offset="1" stopColor="#B58BFF" />
        </linearGradient>
      </defs>
      {kind === 'gallery' && <g {...common}>
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <circle cx="8.5" cy="9" r="1.5" />
        <path d="m4 17 5-5 3.5 3 2.5-2 5 4" />
      </g>}
      {kind === 'cameraPhoto' && <g {...common}>
        <path d="M4 8.5h3l1.5-2h7L17 8.5h3a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5Z" />
        <circle cx="12" cy="13.5" r="3.2" />
      </g>}
      {kind === 'cameraVideo' && <g {...common}>
        <rect x="2.5" y="6" width="13" height="12" rx="2.5" />
        <path d="m15.5 10 6-3v10l-6-3" />
      </g>}
      {kind === 'document' && <g {...common}>
        <path d="M6 2.8h8l4 4V21H6a2 2 0 0 1-2-2V4.8a2 2 0 0 1 2-2Z" />
        <path d="M14 3v4h4M8 12h8M8 16h8" />
      </g>}
      {kind === 'location' && <g {...common}>
        <path d="M20 10c0 5.2-8 11-8 11S4 15.2 4 10a8 8 0 1 1 16 0Z" />
        <circle cx="12" cy="10" r="2.6" />
      </g>}
    </svg>
  );
}

export default function AttachSheet({ onGallery, onCameraPhoto, onCameraVideo, onDocument, onLocation, onClose }: AttachSheetProps) {
  const handlers: Record<string, () => void> = {
    gallery: onGallery,
    cameraPhoto: onCameraPhoto,
    cameraVideo: onCameraVideo,
    document: onDocument,
    location: onLocation,
  };

  return (
    <div className={styles.waAttachOverlay} onClick={onClose}>
      <div className={styles.waAttachSheet} onClick={(e) => e.stopPropagation()}>
        <div className={styles.waAttachGrid}>
          {OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={styles.waAttachItem}
              onClick={() => {
                handlers[opt.key]();
                onClose();
              }}
            >
              <span className={styles.waAttachIcon}>
                <AttachIcon kind={opt.key} />
              </span>
              <span className={styles.waAttachLabel}>{opt.label}</span>
            </button>
          ))}
        </div>
        <button type="button" className={styles.waAttachCancel} onClick={onClose}>
          Ləğv et
        </button>
      </div>
    </div>
  );
}
