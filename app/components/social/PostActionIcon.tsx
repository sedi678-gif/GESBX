"use client";

import React, { useId } from 'react';
import { PostActionIconKind } from '@/app/lib/postActionIcons';
import styles from './social.module.css';

interface PostActionIconProps {
  kind: PostActionIconKind;
  alt: string;
  className?: string;
  size?: 'sm' | 'md';
}

export default function PostActionIcon({ kind, alt, className = '', size = 'md' }: PostActionIconProps) {
  const gradientId = useId().replace(/:/g, '');
  const sizeClass = size === 'sm' ? styles.postActionIconSm : styles.postActionIconMd;
  const isLike = kind === 'like' || kind === 'like-active';
  const isComment = kind === 'comment';
  const isShare = kind === 'share';
  const activeOpacity = kind === 'like-active' ? 0.78 : 0.38;

  return (
    <svg
      className={`${styles.postActionSvg} ${sizeClass} ${isLike && kind === 'like-active' ? styles.postActionLikeActive : ''} ${className}`}
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label={alt}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={gradientId} x1="7" y1="8" x2="57" y2="56" gradientUnits="userSpaceOnUse">
          <stop stopColor="#38BDF8" />
          <stop offset="0.52" stopColor="#818CF8" />
          <stop offset="1" stopColor="#EC4899" />
          <animateTransform
            attributeName="gradientTransform"
            type="rotate"
            from="0 32 32"
            to="360 32 32"
            dur="3.2s"
            repeatCount="indefinite"
          />
        </linearGradient>
      </defs>
      <g
        stroke={`url(#${gradientId})`}
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {isLike ? (
          <path
            d="M32 54 10.8 33.5C-1 21.8 15.2 5.2 27 16.8L32 21.8l5-5C48.8 5.2 65 21.8 53.2 33.5L32 54Z"
            fill={`url(#${gradientId})`}
            fillOpacity={activeOpacity}
          />
        ) : isComment ? (
          <>
            <path
              d="M54 29c0 13-10 23-23 23-4.2 0-8.1-1.1-11.5-3.1L8 53l3.5-11.2A22.8 22.8 0 0 1 8 29C8 16.3 18.3 6 31 6s23 10.3 23 23Z"
              fill={`url(#${gradientId})`}
              fillOpacity="0.34"
            />
            <circle cx="21" cy="29" r="2.8" fill={`url(#${gradientId})`} stroke="none" />
            <circle cx="31" cy="29" r="2.8" fill={`url(#${gradientId})`} stroke="none" />
            <circle cx="41" cy="29" r="2.8" fill={`url(#${gradientId})`} stroke="none" />
          </>
        ) : isShare ? (
          <>
            <path d="m25 32 15-10M25 32l15 10" strokeWidth="4.5" />
            <circle cx="19" cy="32" r="7" fill={`url(#${gradientId})`} fillOpacity="0.58" />
            <circle cx="45" cy="15" r="7" fill={`url(#${gradientId})`} fillOpacity="0.58" />
            <circle cx="45" cy="49" r="7" fill={`url(#${gradientId})`} fillOpacity="0.58" />
          </>
        ) : (
          <path
            d="M32 5 59 53H5L32 5Z"
            fill={`url(#${gradientId})`}
            fillOpacity="0.38"
          />
        )}
      </g>
      {!isLike && !isComment && !isShare && (
        <path d="M32 22v14" stroke={`url(#${gradientId})`} strokeWidth="4" strokeLinecap="round" />
      )}
    </svg>
  );
}
