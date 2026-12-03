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
        <linearGradient id={gradientId} x1="5" y1="8" x2="59" y2="56" gradientUnits="userSpaceOnUse">
          <stop stopColor="#20E7FF" />
          <stop offset="0.48" stopColor="#C43BFF" />
          <stop offset="1" stopColor="#FF9B45" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${gradientId})`} strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round">
        {isLike ? (
          <>
            <path d="M32 54 10.8 33.5C-1 21.8 15.2 5.2 27 16.8L32 22l5-5.2C48.8 5.2 65 21.8 53.2 33.5L32 54Z" />
            <path d="M23 30c1.4-3 5.5-3 7 0M34 30c1.4-3 5.5-3 7 0" />
            <path d="M24 38c4.8 5 11.2 5 16 0" />
          </>
        ) : isShare ? (
          <>
            <path d="M10 43c8-2 16-7 23-15L47 13" />
            <path d="m33 12 15-2-2 15" />
            <path d="M10 49c11-2 22-8 31-18" opacity=".8" />
            <path d="M14 20c-4 5-5 11-4 16M49 31c2 5 1 11-2 16" opacity=".8" />
          </>
        ) : isComment ? (
          <>
            <path d="M53 29c0 13-10 23-23 23-4 0-8-1-11-3L7 53l3-12c-2-3-3-7-3-12C7 16 17 6 30 6s23 10 23 23Z" />
            <path d="M21 29h.1M30 29h.1M39 29h.1" strokeWidth="5.5" />
          </>
        ) : (
          <>
            <path d="M32 5 59 53H5L32 5Z" />
            <path d="M32 22v14" />
            <path d="M22 47 27 40l5 4 5-15 5 18" />
          </>
        )}
      </g>
    </svg>
  );
}
