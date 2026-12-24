'use client';

import { useState } from 'react';
import { useBrowserReady } from '@/app/lib/useBrowserReady';
import AppBottomNav from '@/app/components/AppBottomNav';
import AppLink from '@/app/components/AppLink';
import CastleShopPanel from '@/app/components/shop/CastleShopPanel';
import VipShopPanel from '@/app/components/shop/VipShopPanel';
import { useUser } from '@/context/UserContext';
import styles from './shopPage.module.css';

export default function ShopPageClient() {
  const { user, userId, manat, manatReady, playerProfile, applyManatDelta } = useUser();
  const [notice, setNotice] = useState<string | null>(null);
  const ready = useBrowserReady();
  const [chosenTab, setShopTab] = useState<'cosmetics' | 'fortress' | null>(null);
  const shopTab = chosenTab ?? (ready && new URLSearchParams(window.location.search).get('tab') === 'fortress' ? 'fortress' : 'cosmetics');
  const canUseShop = Boolean(userId && userId !== 'anonim_user_id');

  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <header className={styles.hero}>
          <aside className={styles.wallet} aria-label="Manat balansı">
            <strong className={styles.walletAmount}>
              {manatReady ? manat.toLocaleString('az-AZ') : '…'}
            </strong>
            <span className={styles.walletIcon} aria-hidden="true">₼</span>
          </aside>
        </header>

        {notice && (
          <div className={styles.notice} role="status" aria-live="polite">
            <span>{notice}</span>
            <button
              type="button"
              className={styles.noticeClose}
              aria-label="Bildirişi bağla"
              onClick={() => setNotice(null)}
            >
              ×
            </button>
          </div>
        )}

        <section className={styles.store} aria-labelledby="shop-cosmetics-title">
          

          <div className={styles.shopTabs} role="tablist" aria-label="Mağaza bölmələri">
            <button
              type="button"
              role="tab"
              aria-selected={shopTab === 'cosmetics'}
              className={`${styles.shopTab} ${styles.shopTabVip} ${shopTab === 'cosmetics' ? styles.shopTabActive : ''}`}
              onClick={() => setShopTab('cosmetics')}
            >
              <span className={styles.vipCrown} aria-hidden="true">👑</span> <span className={styles.shopTabLabel}>VIP</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={shopTab === 'fortress'}
              className={`${styles.shopTab} ${styles.shopTabFortress} ${shopTab === 'fortress' ? styles.shopTabActive : ''}`}
              onClick={() => setShopTab('fortress')}
            >
              <span className={styles.castleIcon} aria-hidden="true">🏰</span> <span className={styles.shopTabLabel}>Qala</span>
            </button>
          </div>

          {!manatReady ? (
            <div className={styles.loading} role="status">Balans və məhsullar yüklənir…</div>
          ) : !canUseShop ? (
            <div className={styles.loginCard}>
              <p>Alış etmək və məhsulları saxlamaq üçün hesabına daxil ol.</p>
              <AppLink href="/login" className={styles.loginLink}>Daxil ol</AppLink>
            </div>
          ) : (
            shopTab === 'fortress' ? (
              <CastleShopPanel
                userId={userId}
                manat={manat}
                onNotify={setNotice}
                onSpend={(amount) => applyManatDelta(-amount)}
                onRefund={(amount) => applyManatDelta(amount)}
              />
            ) : (
              <VipShopPanel
                userId={userId}
                manat={manat}
                cosmetics={playerProfile?.cosmetics}
                avatarUrl={user?.photoURL ?? undefined}
                displayName={playerProfile?.displayName || user?.displayName || 'Döyüşçü'}
                onNotify={setNotice}
                onSpend={(amount) => applyManatDelta(-amount)}
                onRefund={(amount) => applyManatDelta(amount)}
              />
            )
          )}
        </section>
      </main>

      <AppBottomNav activeTab="shop" />
    </div>
  );
}
