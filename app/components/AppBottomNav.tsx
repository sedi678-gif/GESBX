"use client";

import { useAppStrings } from '@/app/lib/useAppStrings';
import AppLink from '@/app/components/AppLink';
import styles from './AppBottomNav.module.css';
import { useEffect, useState } from 'react';
import { useUser } from '@/context/UserContext';
import { getAppUserId } from '@/app/lib/userId';
import { listenUserChats } from '@/app/lib/messageService';

export type AppNavTab = 'profile' | 'shop' | 'explore' | 'messages' | 'alliance';

type IconProps = { active?: boolean };

const Icons = {
  Profile: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="8.2" r="4.2" className={`${active ? styles.iconActiveFill : styles.iconFillSoft} ${styles.searchCircle}`} />
      <path d="M4.1 23.2c.6-5.1 4.3-8 9.9-8s9.3 2.9 9.9 8c.1.8-.5 1.4-1.3 1.4H5.4c-.8 0-1.4-.6-1.3-1.4Z" className={`${active ? styles.iconActiveFill : styles.iconFillSoft} ${styles.searchCircle}`} />
    </svg>
  ),
  Shop: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M4.8 10.4 6 22.8c.1 1 .9 1.7 1.9 1.7h12.2c1 0 1.8-.7 1.9-1.7l1.2-12.4H4.8Z" className={active ? styles.iconActive : styles.searchCircle} />
      <path d="M9 10.8V7.7a5 5 0 0 1 10 0v3.1" className={active ? styles.iconActive : styles.searchCircle} />
      <path d="M9.1 14.2c.7 1.2 2.3 1.9 4.9 1.9s4.2-.7 4.9-1.9" className={active ? styles.iconActive : styles.searchCircle} />
    </svg>
  ),
  Explore: () => (
    <svg className={styles.navIcon} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="12.2" cy="12.2" r="7.3" fill="none" className={`${styles.searchCircle} ${styles.exploreOutline}`} />
      <path d="m17.6 17.6 6 6" className={`${styles.searchCircle} ${styles.exploreOutline}`} />
    </svg>
  ),
  Messages: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M8 5.2h12a4.1 4.1 0 0 1 4.1 4.1v7.1a4.1 4.1 0 0 1-4.1 4.1h-5.2l-5.2 3.8v-3.8H8a4.1 4.1 0 0 1-4.1-4.1V9.3A4.1 4.1 0 0 1 8 5.2Z" className={`${active ? styles.iconActiveFill : styles.iconFillSoft} ${styles.searchCircle}`} />
      <circle cx="9.5" cy="12.9" r="1.15" className={styles.iconDot} />
      <circle cx="14" cy="12.9" r="1.15" className={styles.iconDot} />
      <circle cx="18.5" cy="12.9" r="1.15" className={styles.iconDot} />
    </svg>
  ),
  Alliance: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="m14 2.5 10 4v7.1c0 5.7-4 10.2-10 12.1-6-1.9-10-6.4-10-12.1V6.5l10-4Z" className={styles.searchCircle} />
      <circle cx="14" cy="10.2" r="2.5" className={active ? styles.iconActiveFill : styles.iconFillSoft} />
      <circle cx="8.8" cy="12.1" r="1.9" className={active ? styles.iconActiveFill : styles.iconFillSoft} />
      <circle cx="19.2" cy="12.1" r="1.9" className={active ? styles.iconActiveFill : styles.iconFillSoft} />
      <path d="M9.2 19.1c.3-3 2-4.6 4.8-4.6s4.5 1.6 4.8 4.6M5.9 18.2c.2-2 1.3-3.1 3.1-3.3m13.1 3.3c-.2-2-1.3-3.1-3.1-3.3" className={styles.searchCircle} />
    </svg>
  ),
};

interface AppBottomNavProps {
  activeTab: AppNavTab;
}

export default function AppBottomNav({ activeTab }: AppBottomNavProps) {
  const t = useAppStrings();
  const { userId } = useUser();
  const myId = getAppUserId(userId);
  const [unreadSnapshot, setUnreadSnapshot] = useState<{ userId: string; count: number } | null>(null);
  const unreadMessages = activeTab !== 'messages' && unreadSnapshot?.userId === myId ? unreadSnapshot.count : 0;

  useEffect(() => {
    // The messages screen owns its list subscription; elsewhere the bottom nav
    // reads the same server-reconciled unread total for the badge.
    if (!myId || activeTab === 'messages') {
      return;
    }
    return listenUserChats(myId, (chats) => {
      const total = chats.filter((chat) => Math.max(0, Number(chat.unreadCount) || 0) > 0).length;
      setUnreadSnapshot({ userId: myId, count: total });
    }, (error) => {
      console.warn('[Message badge] Oxunmamış mesaj sayı yüklənmədi:', error);
    });
  }, [myId, activeTab]);

  return (
    <nav className={styles.bottomNav} aria-label={t.nav.main}>
      <AppLink href="/profile" className={`${styles.navItem} ${activeTab === 'profile' ? styles.navItemActive : ''}`} title={t.nav.profile} aria-current={activeTab === 'profile' ? 'page' : undefined}>
        <span className={styles.iconWrap}><Icons.Profile active={activeTab === 'profile'} /></span>
        <span className={styles.navLabel}>{t.nav.profile}</span>
      </AppLink>
      <AppLink href="/shop" className={`${styles.navItem} ${activeTab === 'shop' ? styles.navItemActive : ''}`} title={t.nav.shop} aria-current={activeTab === 'shop' ? 'page' : undefined}>
        <span className={styles.iconWrap}><Icons.Shop active={activeTab === 'shop'} /></span>
        <span className={styles.navLabel}>{t.nav.shop}</span>
      </AppLink>
      <AppLink href="/explore" className={`${styles.navItem} ${styles.navItemCenter} ${activeTab === 'explore' ? styles.navItemCenterActive : ''}`} title={t.nav.explore} aria-current={activeTab === 'explore' ? 'page' : undefined}>
        <span className={styles.centerIconWrap}><Icons.Explore /></span>
        <span className={styles.navLabel}>{t.nav.explore}</span>
      </AppLink>
      <AppLink href="/messages" className={`${styles.navItem} ${activeTab === 'messages' ? styles.navItemActive : ''}`} title={t.nav.messages} aria-current={activeTab === 'messages' ? 'page' : undefined}>
        <span className={styles.iconWrap}><Icons.Messages active={activeTab === 'messages'} />{unreadMessages > 0 && <span className={styles.messageBadge} aria-label="Oxunmamış mesajlar"><span className={styles.messageBadgeText}>{unreadMessages > 99 ? '99+' : unreadMessages}</span></span>}</span>
        <span className={styles.navLabel}>{t.nav.messages}</span>
      </AppLink>
      <AppLink href="/alliance" className={`${styles.navItem} ${activeTab === 'alliance' ? styles.navItemActive : ''}`} title={t.nav.alliance} aria-current={activeTab === 'alliance' ? 'page' : undefined}>
        <span className={styles.iconWrap}><Icons.Alliance active={activeTab === 'alliance'} /></span>
        <span className={styles.navLabel}>{t.nav.alliance}</span>
      </AppLink>
    </nav>
  );
}
