'use client';

import { Zap } from 'lucide-react';

export interface GoogleAdButtonProps {
  onClick?: () => void;
  variant?: 'pill' | 'nav' | 'xp' | 'bolt';
  label?: string;
  className?: string;
  disabled?: boolean;
}

export default function GoogleAdButton({ onClick, variant = 'pill', label, className, disabled }: GoogleAdButtonProps) {
  const isBoost = variant === 'bolt';
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      disabled={disabled}
      aria-label={label || 'Kəşf Boostunu aç'}
      title={label || 'Kəşf Boostu'}
      style={isBoost ? {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        minWidth: 86,
        height: 34,
        padding: '0 11px',
        border: '1px solid rgba(103,232,249,.52)',
        borderRadius: 12,
        cursor: disabled ? 'not-allowed' : 'pointer',
        background: 'linear-gradient(115deg,rgba(8,145,178,.96) 0%,#4f46e5 55%,#7c3aed 100%)',
        color: '#f8fafc',
        fontSize: 11,
        fontWeight: 950,
        letterSpacing: '.07em',
        opacity: disabled ? .55 : 1,
        boxShadow: '0 4px 15px rgba(34,211,238,.18), 0 0 14px rgba(124,58,237,.2), inset 0 1px 0 rgba(255,255,255,.18)',
        whiteSpace: 'nowrap',
      } : {
        border: 0,
        borderRadius: 12,
        cursor: disabled ? 'not-allowed' : 'pointer',
        background: '#f59e0b',
        color: '#111827',
        fontSize: 14,
        fontWeight: 800,
        opacity: disabled ? .55 : 1,
        boxShadow: '0 4px 14px rgba(249,115,22,.3)',
      }}
    >
      {isBoost ? <><Zap size={15} strokeWidth={2.8} /><span>BOOST</span></> : label || 'Kəşfə çıxar'}
    </button>
  );
}
