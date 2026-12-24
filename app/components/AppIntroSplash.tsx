'use client';

import NextImage from 'next/image';
import { useEffect, useState } from 'react';

export default function AppIntroSplash() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 2300);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;

  return (
    <div className="gesbx-intro-splash" role="status" aria-label="GESBX açılır">
      <div className="gesbx-intro-mark">
        <span className="gesbx-intro-pulse gesbx-intro-pulse-one" />
        <span className="gesbx-intro-pulse gesbx-intro-pulse-two" />
        <NextImage unoptimized width={160} height={160} loading="eager" src="/gesbx-icon.png" alt="GESBX" />
      </div>
      <div className="gesbx-intro-wordmark">GESBX</div>
    </div>
  );
}
