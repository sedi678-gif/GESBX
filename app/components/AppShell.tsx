"use client";

import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSettings } from '@/context/SettingsContext';
import { titleForPath } from '@/app/lib/appI18n';
import { ensureFirebaseAuth } from '@/app/lib/firebaseAuth';
import AccountAccessGate from '@/app/components/AccountAccessGate';
import AllianceNotifyToast from '@/app/components/alliance/AllianceNotifyToast';
import PushNotificationsBootstrap from '@/app/components/PushNotificationsBootstrap';

function listenSwipeBack(onBack: () => void) {
  let startX = 0;
  let startY = 0;
  let tracking = false;
  let consumed = false;
  const edgeSize = 28;
  const threshold = 72;
  const maxVerticalDrift = 90;

  const onStart = (event: TouchEvent) => {
    if (event.touches.length !== 1) {
      tracking = false;
      return;
    }
    const touch = event.touches[0];
    const width = window.innerWidth;
    const fromLeft = touch.clientX <= edgeSize;
    const fromRight = touch.clientX >= width - edgeSize;
    const target = event.target as HTMLElement | null;
    const interactive = !!target?.closest(
      'input, textarea, select, button, a, [contenteditable="true"], video, canvas, [role="slider"], [data-no-swipe-back], .swiper, .carousel, [class*="carousel"], [class*="Carousel"]'
    );

    tracking = (fromLeft || fromRight) && !interactive;
    consumed = false;
    startX = touch.clientX;
    startY = touch.clientY;
  };

  const onEnd = (event: TouchEvent) => {
    if (!tracking || consumed || event.changedTouches.length !== 1) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    const startedLeft = startX <= edgeSize;
    const startedRight = startX >= window.innerWidth - edgeSize;
    const movedInward = (startedLeft && dx >= threshold) || (startedRight && dx <= -threshold);

    if (movedInward && Math.abs(dy) <= maxVerticalDrift && Math.abs(dx) > Math.abs(dy) * 1.2) {
      consumed = true;
      onBack();
    }
    tracking = false;
  };

  const onCancel = () => {
    tracking = false;
    consumed = false;
  };

  document.addEventListener('touchstart', onStart, { passive: true, capture: true });
  document.addEventListener('touchend', onEnd, { passive: true, capture: true });
  document.addEventListener('touchcancel', onCancel, { passive: true, capture: true });
  return () => {
    document.removeEventListener('touchstart', onStart, true);
    document.removeEventListener('touchend', onEnd, true);
    document.removeEventListener('touchcancel', onCancel, true);
  };
}

function resolveTheme(theme: 'dark' | 'light' | 'system'): 'dark' | 'light' {
  if (theme === 'system' && typeof window !== 'undefined') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return theme === 'light' ? 'light' : 'dark';
}

function isNativeShell() {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return typeof cap?.isNativePlatform === 'function' ? cap.isNativePlatform() : !!cap;
}

function detectPlatform() {
  if (typeof window === 'undefined') return;
  const ua = navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isCapacitor = isNativeShell();

  document.documentElement.classList.toggle('platform-ios', isIOS);
  document.documentElement.classList.toggle('platform-android', isAndroid);
  document.documentElement.classList.toggle('platform-capacitor', isCapacitor);

  if (isIOS || isCapacitor) {
    document.documentElement.style.setProperty('--app-touch-min', '44px');
  }
}

function syncViewportMetrics() {
  const root = document.documentElement;
  const visual = window.visualViewport;
  const sync = () => {
    const width = Math.max(1, visual?.width ?? window.innerWidth);
    const height = Math.max(1, visual?.height ?? window.innerHeight);
    root.style.setProperty('--app-viewport-width', `${width}px`);
    root.style.setProperty('--app-viewport-height', `${height}px`);
  };

  sync();
  window.addEventListener('resize', sync, { passive: true });
  visual?.addEventListener('resize', sync, { passive: true });
  return () => {
    window.removeEventListener('resize', sync);
    visual?.removeEventListener('resize', sync);
  };
}

function listenNativeKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};

  const sync = () => {
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    const open = inset > 80;
    document.documentElement.classList.toggle('keyboard-open', open);
    document.documentElement.style.setProperty('--keyboard-inset', `${open ? inset : 0}px`);
    document.documentElement.style.setProperty('--vv-height', `${viewport.height}px`);
  };

  sync();
  viewport.addEventListener('resize', sync);
  viewport.addEventListener('scroll', sync);
  return () => {
    viewport.removeEventListener('resize', sync);
    viewport.removeEventListener('scroll', sync);
  };
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { settings, language } = useSettings();
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const previousPathRef = useRef<string | null>(null);
  const routeStackRef = useRef<string[]>([]);
  const backInProgressRef = useRef(false);
  const navigatingBackRef = useRef(false);

  useEffect(() => {
    if (navigatingBackRef.current) {
      navigatingBackRef.current = false;
      previousPathRef.current = pathname;
      backInProgressRef.current = false;
      return;
    }
    const previous = previousPathRef.current;
    if (previous && previous !== pathname) {
      if (routeStackRef.current[routeStackRef.current.length - 1] !== pathname) {
        routeStackRef.current.push(previous);
      }
    }
    previousPathRef.current = pathname;
    backInProgressRef.current = false;
  }, [pathname]);

  useEffect(() => {
    return listenSwipeBack(() => {
      if (backInProgressRef.current) return;
      const previousRoute = routeStackRef.current.pop();
      if (previousRoute) {
        backInProgressRef.current = true;
        navigatingBackRef.current = true;
        router.back();
        return;
      }
      const historyIndex = (window.history.state as { idx?: number } | null)?.idx;
      if (typeof historyIndex === 'number' && historyIndex > 0) {
        backInProgressRef.current = true;
        router.back();
      }
    });
  }, [router]);

  useEffect(() => {
    detectPlatform();
    const stopViewport = syncViewportMetrics();
    const stopKeyboard = listenNativeKeyboard();
    void ensureFirebaseAuth().then((user) => {
      if (!user) {
        console.warn('Firebase Anonymous Auth aktiv deyil — Console-da yandırın.');
      }
    });
    return () => {
      stopKeyboard();
      stopViewport();
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = language;
    const title = titleForPath(language, window.location.pathname);
    if (title) document.title = title;
  }, [language]);

  useEffect(() => {
    if (typeof document === 'undefined' || !settings) return;

    const resolved = resolveTheme(settings.appearance.theme);
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.style.colorScheme = resolved;
    document.body.classList.toggle('theme-light', resolved === 'light');
    document.body.classList.toggle('theme-dark', resolved === 'dark');

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'light' ? '#f1f5f9' : '#020617');
  }, [settings?.appearance.theme]);

  useEffect(() => {
    if (!settings || settings.appearance.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      const resolved = mq.matches ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', resolved);
      document.documentElement.style.colorScheme = resolved;
      document.body.classList.toggle('theme-light', resolved === 'light');
      document.body.classList.toggle('theme-dark', resolved === 'dark');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings?.appearance.theme]);

  return (
    <div className="appViewport">
      {children}
      <AllianceNotifyToast />
      <PushNotificationsBootstrap />
      <AccountAccessGate />
    </div>
  );
}
