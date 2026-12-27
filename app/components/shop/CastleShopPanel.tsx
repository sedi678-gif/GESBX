'use client';

import NextImage from 'next/image';
import { useState } from 'react';
import { useAllianceBrain } from '@/app/components/alliance/AllianceBrainContext';
import AllianceMapSheet from '@/app/components/alliance/AllianceMapSheet';
import CastlePreviewScene from '@/app/components/alliance/CastlePreviewScene';
import { FORTRESS_SHOP_PRODUCTS, getFortressHubBgUrl } from '@/app/lib/allianceFortressConfig';
import { purchaseFortressLevel } from '@/app/lib/allianceFortressService';
import type { AllianceFortressLevel, FortressShopProduct } from '@/app/lib/allianceFortressConfig';
import styles from './shop.module.css';

interface CastleShopPanelProps {
  userId: string;
  manat: number;
  onNotify: (text: string) => void;
  onSpend: (amount: number) => void;
  onRefund: (amount: number) => void;
}

export default function CastleShopPanel({ userId, manat, onNotify, onSpend, onRefund }: CastleShopPanelProps) {
  const { activeAlliance, fortressHub } = useAllianceBrain();
  const [loadingLevel, setLoadingLevel] = useState<AllianceFortressLevel | null>(null);
  const [previewProduct, setPreviewProduct] = useState<FortressShopProduct | null>(null);
  const currentLevel = activeAlliance?.fortressLevel ?? 1;
  // Müvəqqəti test rejimi: yalnız açıq şəkildə söndürüləndə real ödəniş tələb et.
  const freeTestPurchases = process.env.NEXT_PUBLIC_GESBX_TEST_FREE_PURCHASES !== '0';

  const handleBuy = async (level: AllianceFortressLevel, price: number) => {
    if (!activeAlliance || (!freeTestPurchases && !fortressHub.canManage) || level !== currentLevel + 1 || (!freeTestPurchases && manat < price)) return;
    setLoadingLevel(level);
    if (!freeTestPurchases) onSpend(price);
    try {
      await purchaseFortressLevel(userId, activeAlliance.id, level);
      onNotify(`🏰 ${FORTRESS_SHOP_PRODUCTS.find((product) => product.level === level)?.name} alındı!`);
    } catch (error) {
      if (!freeTestPurchases) onRefund(price);
      onNotify(error instanceof Error ? error.message : 'Qala alınmadı. Yenidən cəhd et.');
    } finally {
      setLoadingLevel(null);
    }
  };

  return (
    <>
      {!activeAlliance ? (
        <div className={styles.castleShopNotice}>
          <strong>Qalaları görmək üçün ittifaqa qoşul</strong>
          <span>Səviyyə yüksəlişini ittifaqın lideri alır; alınan qala bütün üzvlər üçün açılır.</span>
        </div>
      ) : (
        <div className={styles.castleShopNotice}>
          <strong>{activeAlliance.name} · Hazırkı qala Lv.{currentLevel}</strong>
          <span>
            {(fortressHub.canManage || freeTestPurchases)
              ? (freeTestPurchases ? 'Test rejimi: növbəti qala səviyyəsini pulsuz aç.' : 'Növbəti qala görünüşünü aç və ittifaqının mərkəzini yüksəlt.')
              : 'Qala səviyyəsini yalnız ittifaq lideri yüksəldə bilər.'}
          </span>
        </div>
      )}

      <div className={styles.productGrid}>
        {FORTRESS_SHOP_PRODUCTS.map((product) => {
          const active = currentLevel >= product.level;
          const next = product.level === currentLevel + 1;
          const canBuy = Boolean(activeAlliance && (freeTestPurchases || fortressHub.canManage) && next && (freeTestPurchases || manat >= product.price) && !loadingLevel);

          return (
            <article key={product.level} className={`${styles.productCard} ${styles.vipProductCard}`}>
              <div className={styles.productArt}>
                <button
                  type="button"
                  className={styles.castlePreview}
                  onClick={() => setPreviewProduct(product)}
                  aria-label={`${product.name} — ön izləməni aç`}
                >
                  <NextImage unoptimized width={640} height={640} src={getFortressHubBgUrl(product.level)} alt="" loading="lazy" />
                  <span>Ön izləmə · Lv.{product.level}</span>
                </button>
              </div>
              <div className={styles.productBody}>
                <div className={styles.productName}>{product.name}</div>
                <div className={styles.productDesc}>{product.desc}</div>
                <div className={styles.productFooter}>
                  <div className={styles.productPrice}>{freeTestPurchases ? 'TEST · PULSUZ' : `₼ ${product.price.toLocaleString('az-AZ')}`}</div>
                  <button
                    type="button"
                    className={`${styles.buyBtn} ${active ? styles.equipBtnActive : ''}`}
                    disabled={!canBuy}
                    onClick={() => void handleBuy(product.level, product.price)}
                    title={active ? 'Bu qala artıq aktivdir' : !activeAlliance ? 'Əvvəl ittifaqa qoşul' : !freeTestPurchases && !fortressHub.canManage ? 'Yalnız ittifaq lideri ala bilər' : !next ? 'Əvvəlcə əvvəlki səviyyəni aç' : !freeTestPurchases && manat < product.price ? 'Balans kifayət etmir' : undefined}
                  >
                    {loadingLevel === product.level
                      ? '...'
                      : active
                        ? '✓ Aktivdir'
                        : canBuy
                          ? (freeTestPurchases ? 'Pulsuz al (test)' : 'Qalanı al')
                          : next && (fortressHub.canManage || freeTestPurchases) && activeAlliance
                            ? (freeTestPurchases ? 'Məhdudiyyət var' : 'Balans azdır')
                            : 'Kilidli'}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <AllianceMapSheet
        open={Boolean(previewProduct)}
        onClose={() => setPreviewProduct(null)}
        title={previewProduct ? `Qala ön izləməsi · ${previewProduct.name}` : 'Qala ön izləməsi'}
        wide
      >
        {previewProduct ? (
          <CastlePreviewScene
            level={previewProduct.level}
            allianceId={activeAlliance?.id ?? `preview-${previewProduct.level}`}
            allianceName={activeAlliance?.name ?? 'Sənin ittifaqın'}
            region={activeAlliance?.region ?? 'Azərbaycan'}
            memberCount={activeAlliance?.members?.length ?? 0}
            score={activeAlliance?.score ?? 0}
          />
        ) : null}
      </AllianceMapSheet>
    </>
  );
}
