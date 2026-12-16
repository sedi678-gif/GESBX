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
    <svg className={styles.navIcon} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="9.2" r="5.2" className={styles.iconSolid} />
      <path d="M4.2 27c.8-6.4 5.2-10 11.8-10s11 3.6 11.8 10c.1 1-.7 1.8-1.7 1.8H5.9c-1 0-1.8-.8-1.7-1.8Z" className={styles.iconSolid} />
    </svg>
  ),
  Shop: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M4.1 12.2 7.3 5.7c.4-.9 1.3-1.5 2.3-1.5h12.8c1 0 1.9.6 2.3 1.5l3.2 6.5v14.1c0 1.2-1 2.2-2.2 2.2H6.3c-1.2 0-2.2-1-2.2-2.2V12.2Z" className={styles.iconSolid} />
      <path d="M3.2 11.8h25.6c0 3-1.7 4.8-4.3 4.8-2.1 0-3.5-1.1-4-2.9-.6 1.8-2.1 2.9-4.5 2.9s-3.9-1.1-4.5-2.9c-.5 1.8-1.9 2.9-4 2.9-2.6 0-4.3-1.8-4.3-4.8Z" className={styles.iconAwning} />
      <path d="M10.5 18v4.3h3.1V18m4.8 0v4.3h3.1V18" className={styles.iconDarkCut} />
      <path d="M10.2 29v-5.4h11.6V29" className={styles.iconDarkCut} />
    </svg>
  ),
  Explore: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="13.8" cy="13.8" r="8.3" className={styles.searchStroke} />
      <path d="m20 20 7 7" className={styles.searchStroke} />
    </svg>
  ),
  Messages: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M4.1 9.1c0-3 2.4-5.4 5.4-5.4h13c3 0 5.4 2.4 5.4 5.4v9.2c0 3-2.4 5.4-5.4 5.4h-7.1l-7.2 5.1v-5.9c-2.4-.6-4.1-2.8-4.1-5.2V9.1Z" className={styles.iconSolid} />
      <circle cx="11" cy="14" r="1.65" className={styles.messageDots} />
      <circle cx="16" cy="14" r="1.65" className={styles.messageDots} />
      <circle cx="21" cy="14" r="1.65" className={styles.messageDots} />
    </svg>
  ),
  Alliance: ({ active }: IconProps) => (
    <svg className={styles.navIcon} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="m16 2.3 12 4.8v8.5c0 7-4.8 12.3-12 14.6C8.8 27.9 4 22.6 4 15.6V7.1l12-4.8Z" className={styles.shieldStroke} />
      <circle cx="16" cy="12.1" r="3" className={styles.iconSolid} />
      <circle cx="9.8" cy="14.3" r="2.3" className={styles.iconSolid} />
      <circle cx="22.2" cy="14.3" r="2.3" className={styles.iconSolid} />
      <path d="M10.2 23c.4-3.8 2.5-5.8 5.8-5.8s5.4 2 5.8 5.8M5.8 21.8c.3-2.4 1.7-3.8 4-4m16.4 4c-.3-2.4-1.7-3.8-4-4" className={styles.peopleStroke} />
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
