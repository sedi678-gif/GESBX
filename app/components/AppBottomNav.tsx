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
      <circle cx="14" cy="8.2" r="4.2" className={active ? styles.iconActiveFill : styles.iconFillSoft} />
      <path d="M4.1 23.2c.6-5.1 4.3-8 9.9-8s9.3 2.9 9.9 8c.1.8-.5 1.4-1.3 1.4H5.4c-.8 0-1.4-.6-1.3-1.4Z" className={active ? styles.iconActiveFill : styles.iconFillSoft} />
    </svg>
  ),
  Shop: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M5.1 11.2 7.5 6.4c.3-.7 1-1.1 1.8-1.1h9.4c.8 0 1.5.4 1.8 1.1l2.4 4.8v10.1c0 .8-.6 1.4-1.4 1.4H6.5c-.8 0-1.4-.6-1.4-1.4V11.2Z" className={active ? styles.iconActiveFill : styles.iconFillSoft} />
      <path d="M4.4 10.8h19.2c0 2.1-1.2 3.5-3.2 3.5-1.5 0-2.5-.8-2.9-2.1-.4 1.3-1.5 2.1-3.5 2.1s-3.1-.8-3.5-2.1c-.4 1.3-1.4 2.1-2.9 2.1-2 0-3.2-1.4-3.2-3.5Z" className={active ? styles.iconActiveFill : styles.iconFillSoft} />
      <path d="M10.1 14.2v3.1h2.1v-3.1M15.8 14.2v3.1h2.1v-3.1" fill="#10102f" />
      <path d="M10.2 22.4v-4.1h7.6v4.1" fill="#10102f" />
    </svg>
  ),
  Explore: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="12.2" cy="12.2" r="7.3" className={styles.searchCircle} />
      <path d="m17.6 17.6 6 6" className={styles.searchCircle} />
    </svg>
  ),
  Messages: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M4 7.4A4.4 4.4 0 0 1 8.4 3h11.2A4.4 4.4 0 0 1 24 7.4v8.2a4.4 4.4 0 0 1-4.4 4.4h-6.1L6.3 25v-5.6A4.4 4.4 0 0 1 4 15.6V7.4Z" className={active ? styles.iconActiveFill : styles.iconFillSoft} />
      <circle cx="9.2" cy="11.7" r="1.25" className={styles.iconDot} />
      <circle cx="14" cy="11.7" r="1.25" className={styles.iconDot} />
      <circle cx="18.8" cy="11.7" r="1.25" className={styles.iconDot} />
    </svg>
  ),
  Alliance: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="m14 2.5 10 4v7.1c0 5.7-4 10.2-10 12.1-6-1.9-10-6.4-10-12.1V6.5l10-4Z" className={active ? styles.iconActive : styles.iconLine} />
      <circle cx="14" cy="10.2" r="2.5" className={styles.iconFillSoft} />
      <circle cx="8.8" cy="12.1" r="1.9" className={styles.iconFillSoft} />
      <circle cx="19.2" cy="12.1" r="1.9" className={styles.iconFillSoft} />
      <path d="M9.2 19.1c.3-3 2-4.6 4.8-4.6s4.5 1.6 4.8 4.6M5.9 18.2c.2-2 1.3-3.1 3.1-3.3m13.1 3.3c-.2-2-1.3-3.1-3.1-3.3" className={styles.iconAccent} />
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
  const [unreadMessages, setUnreadMessages] = useState(0);

  useEffect(() => {
    // The messages screen owns its list subscription; elsewhere the bottom nav
    // reads the same server-reconciled unread total for the badge.
    if (!myId || activeTab === 'messages') {
      setUnreadMessages(0);
      return;
    }
    return listenUserChats(myId, (chats) => {
      const total = chats.filter((chat) => Math.max(0, Number(chat.unreadCount) || 0) > 0).length;
      setUnreadMessages(total);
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
        <span className={styles.centerIconWrap}><Icons.Explore active={activeTab === 'explore'} /></span>
        <span className={styles.navLabel}>{t.nav.explore}</span>
      </AppLink>
      <AppLink href="/messages" className={`${styles.navItem} ${activeTab === 'messages' ? styles.navItemActive : ''}`} title={t.nav.messages} aria-current={activeTab === 'messages' ? 'page' : undefined}>
        <span className={styles.iconWrap}><Icons.Messages active={activeTab === 'messages'} />{unreadMessages > 0 && <span className={styles.messageBadge} aria-label="Oxunmamış mesajlar">{unreadMessages > 99 ? '99+' : unreadMessages}</span>}</span>
        <span className={styles.navLabel}>{t.nav.messages}</span>
      </AppLink>
      <AppLink href="/alliance" className={`${styles.navItem} ${activeTab === 'alliance' ? styles.navItemActive : ''}`} title={t.nav.alliance} aria-current={activeTab === 'alliance' ? 'page' : undefined}>
        <span className={styles.iconWrap}><Icons.Alliance active={activeTab === 'alliance'} /></span>
        <span className={styles.navLabel}>{t.nav.alliance}</span>
      </AppLink>
    </nav>
  );
}
