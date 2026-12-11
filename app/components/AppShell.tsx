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
  const threshold = 75;
  const maxVerticalDrift = 75;

  const onStart = (event: TouchEvent) => {
    if (event.touches.length !== 1) {
      tracking = false;
      return;
    }
    const touch = event.touches[0];
    const target = event.target as HTMLElement | null;
    const blocked = !!target?.closest(
      'input, textarea, select, [contenteditable="true"], video, canvas, [role="slider"], [data-no-swipe-back], [data-horizontal-scroll], .swiper, .carousel, [class*="carousel"], [class*="Carousel"]'
    );
    const horizontalScroller = target?.closest<HTMLElement>(
      '[data-horizontal-scroll], .swiper, .carousel, [class*="carousel"], [class*="Carousel"]'
    );
    const canScrollHorizontally = !!horizontalScroller &&
      horizontalScroller.scrollWidth > horizontalScroller.clientWidth + 4;

    tracking = !blocked && !canScrollHorizontally;
    startX = touch.clientX;
    startY = touch.clientY;
  };

  const onEnd = (event: TouchEvent) => {
    if (!tracking || event.changedTouches.length !== 1) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    const horizontalSwipe = Math.abs(dx) >= threshold &&
      Math.abs(dx) > Math.abs(dy) * 1.35 &&
      Math.abs(dy) <= maxVerticalDrift;

    if (horizontalSwipe) onBack();
    tracking = false;
  };

  const onCancel = () => {
    tracking = false;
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
        router.push(previousRoute);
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
    // Warm common destinations only after Explore has rendered and only when
    // the connection is not marked as data-saver/2G. This keeps startup media
    // requests ahead of secondary route chunks.
    if (pathname !== '/explore') return;
    const connection = (navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }).connection;
    if (connection?.saveData || connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g') return;

    const routes = ['/messages', '/profile', '/notifications', '/alliance', '/settings'];
    let index = 0;
    let cancelled = false;
    let timer: number | undefined;
    let idleHandle: number | undefined;
    const idleWindow = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const prefetchNext = () => {
      if (cancelled || index >= routes.length) return;
      router.prefetch(routes[index++]);
      timer = window.setTimeout(prefetchNext, 1100);
    };
    if (typeof idleWindow.requestIdleCallback === 'function') {
      idleHandle = idleWindow.requestIdleCallback(prefetchNext, { timeout: 5000 });
    } else {
      timer = window.setTimeout(prefetchNext, 4200);
    }
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      if (idleHandle !== undefined) idleWindow.cancelIdleCallback?.(idleHandle);
    };
  }, [pathname, router]);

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
