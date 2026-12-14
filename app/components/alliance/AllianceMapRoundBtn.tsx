"use client";

import React, { useState } from 'react';
import styles from './alliance.module.css';

interface AllianceMapRoundBtnProps {
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  title?: string;
  active?: boolean;
}

export default function AllianceMapRoundBtn({
  icon,
  label,
  onClick,
  href,
  disabled = false,
  title,
  active = false,
}: AllianceMapRoundBtnProps) {
  const [neonActive, setNeonActive] = useState(false);
  const [ripple, setRipple] = useState<{ x: number; y: number; key: number } | null>(null);
  const className = `${styles.mapRoundBtn} ${active ? styles.mapRoundBtnActive : ''} ${neonActive ? styles.mapRoundBtnGlowActive : ''}`;
  const pointerProps = {
    onPointerEnter: () => setNeonActive(true),
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      setNeonActive(true);
      const rect = event.currentTarget.getBoundingClientRect();
      setRipple({ x: event.clientX - rect.left, y: event.clientY - rect.top, key: Date.now() });
    },
    onPointerLeave: () => setNeonActive(false),
    onPointerUp: (event: React.PointerEvent) => { if (event.pointerType === 'touch') setNeonActive(false); },
    onPointerCancel: () => setNeonActive(false),
  };
  const inner = (
    <>
      {ripple ? <span key={ripple.key} className={styles.mapRoundBtnRipple} style={{ left: ripple.x, top: ripple.y }} aria-hidden="true" /> : null}
      <span className={styles.mapRoundBtnIcon} aria-hidden="true">
        {icon}
      </span>
      <span className={styles.mapRoundBtnLabel}>{label}</span>
    </>
  );

  if (href && !disabled) {
    return (
      <a
        className={className}
        {...pointerProps}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={title ?? label}
        aria-label={label}
      >
        {inner}
      </a>
    );
  }

  return (
    <button
      type="button"
      className={className}
      {...pointerProps}
      onClick={onClick}
      disabled={disabled}
      title={title ?? label}
      aria-label={label}
    >
      {inner}
    </button>
  );
}
