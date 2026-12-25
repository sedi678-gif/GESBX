"use client";

import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSettings } from '@/context/SettingsContext';
import { titleForPath } from '@/app/lib/appI18n';
import { ensureFirebaseAuth } from '@/app/lib/firebaseAuth';
import AccountAccessGate from '@/app/components/AccountAccessGate';
import AppIntroSplash from '@/app/components/AppIntroSplash';
import AllianceNotifyToast from '@/app/components/alliance/AllianceNotifyToast';
import PushNotificationsBootstrap from '@/app/components/PushNotificationsBootstrap';
import ArenaInviteBanner from '@/app/components/notifications/ArenaInviteBanner';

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
  let editableFocused = false;

  const isEditable = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return target.matches('input, textarea, select, [contenteditable="true"], [role="textbox"]');
  };

  const sync = () => {
    const inset = viewport
      ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      : 0;
    const open = editableFocused || inset > 80;
    document.documentElement.classList.toggle('keyboard-open', open);
    document.documentElement.style.setProperty('--keyboard-inset', `${open ? inset : 0}px`);
    if (viewport) {
      document.documentElement.style.setProperty('--vv-height', `${viewport.height}px`);
    }
  };

  const onFocusIn = (event: FocusEvent) => {
    if (isEditable(event.target)) {
      editableFocused = true;
      sync();
    }
  };
  const onFocusOut = () => {
    window.setTimeout(() => {
      editableFocused = isEditable(document.activeElement);
      sync();
    }, 0);
  };

  sync();
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
  viewport?.addEventListener('resize', sync);
  viewport?.addEventListener('scroll', sync);
  return () => {
    document.removeEventListener('focusin', onFocusIn, true);
    document.removeEventListener('focusout', onFocusOut, true);
    viewport?.removeEventListener('resize', sync);
    viewport?.removeEventListener('scroll', sync);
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
    // Warm common destinations after Explore has rendered. Avoid prefetching on
    // data-saver/2G connections so first-video requests keep priority.
    if (pathname !== '/explore') return;
    const connection = (navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }).connection;
    if (connection?.saveData || connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g') return;
    const routes = ['/messages', '/profile', '/notifications', '/alliance', '/settings'];
    let index = 0;
    let cancelled = false;
    let timer: number | undefined;
    const prefetchNext = () => {
      if (cancelled || index >= routes.length) return;
      router.prefetch(routes[index++]);
      timer = window.setTimeout(prefetchNext, 1500);
    };
    timer = window.setTimeout(prefetchNext, 6000);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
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

    const applyTheme = (preference: 'dark' | 'light' | 'system') => {
      const resolved = resolveTheme(preference);
      const root = document.documentElement;
      root.setAttribute('data-theme', resolved);
      root.style.colorScheme = resolved;
      document.body.classList.toggle('theme-light', resolved === 'light');
      document.body.classList.toggle('theme-dark', resolved === 'dark');

      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', resolved === 'light' ? '#f1f5f9' : '#020617');
    };

    const preference = settings.appearance.theme;
    applyTheme(preference);

    if (preference !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [settings]);


  useEffect(() => {
    document.documentElement.toggleAttribute('data-reduce-motion', settings?.appearance.reduceMotion === true);
  }, [settings?.appearance.reduceMotion]);

  return (
    <div className="appViewport">
      {children}
      <AppIntroSplash />
      <AllianceNotifyToast />
      <PushNotificationsBootstrap />
      <ArenaInviteBanner />
      <AccountAccessGate />
    </div>
  );
}
