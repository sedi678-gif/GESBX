'use client';

export interface GoogleAdButtonProps {
  onClick?: () => void;
  variant?: 'pill' | 'nav' | 'xp' | 'bolt';
  label?: string;
  className?: string;
  disabled?: boolean;
}

export default function GoogleAdButton({ onClick, variant = 'pill', label, className, disabled }: GoogleAdButtonProps) {
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      disabled={disabled}
      aria-label={label || 'Kəşf görünürlüğü artır'}
      title={label || 'Videonu Kəşfdə önə çıxar'}
      style={{
        width: variant === 'bolt' ? 34 : undefined,
        height: variant === 'bolt' ? 34 : undefined,
        border: 0,
        borderRadius: variant === 'bolt' ? 11 : 12,
        cursor: disabled ? 'not-allowed' : 'pointer',
        background: variant === 'bolt' ? 'linear-gradient(145deg,#fbbf24,#ea580c)' : '#f59e0b',
        color: '#111827',
        fontSize: variant === 'bolt' ? 18 : 14,
        fontWeight: 800,
        opacity: disabled ? 0.55 : 1,
        boxShadow: variant === 'bolt' ? '0 2px 8px rgba(249,115,22,.22)' : '0 4px 14px rgba(249,115,22,.3)',
      }}
    >
      {variant === 'bolt' ? '⚡' : label || 'Kəşfə çıxar'}
    </button>
  );
}
