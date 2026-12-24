'use client';
import { useEffect, useState } from 'react';

/** A stable render timestamp, refreshed while a screen is open. */
export function useClock(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, intervalMs);
    window.addEventListener('focus', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, [intervalMs]);
  return now;
}
