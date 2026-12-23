"use client";

import React, { useMemo, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  MODEL_CARD_INFO_DEFS,
  ModelCardDef,
  modelCardImageUrl,
  modelCardInfoUrls,
  parseModelCardInfo,
} from './modelCardsCatalog';
import styles from './alliance.module.css';
import cardInfoStyles from './match3CardInfo.module.css';
import { getMatch3CardRule, match3RuleStats, MATCH3_RULES_NOTE } from './match3CardRules';

interface LoadedCard {
  def: ModelCardDef;
  title: string;
  body: string;
  image: string;
}

function ModelCardFace({ card }: { card: LoadedCard }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className={styles.modelCardFallback} style={{ ['--card-accent' as string]: card.def.accent }}>
        <span className={styles.modelCardFallbackEmoji}>{card.def.emoji}</span>
      </div>
    );
  }

  return (
    <img
      src={card.image}
      alt={card.title}
      className={styles.modelCardImg}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function ModelCardInfoModal({
  card,
  onClose,
}: {
  card: LoadedCard;
  onClose: () => void;
}) {
  const [target, setTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setTarget(document.body);
  }, []);

  if (!target) return null;
  const match3Rule = getMatch3CardRule(card.def.id);

  return createPortal(
    <div className={styles.modelCardInfoOverlay} onClick={onClose} role="presentation">
      <div
        className={styles.modelCardInfoSheet}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={card.title}
      >
        <div className={styles.modelCardInfoHead}>
          <h3>{card.title}</h3>
          <button type="button" className={styles.modelCardInfoClose} onClick={onClose} aria-label="Bağla">
            ✕
          </button>
        </div>
        <section className={cardInfoStyles.ruleSection} aria-label="Kart oyunu">
          <h4>Kart oyunu</h4>
          <p className={styles.modelCardInfoBody}>{card.body}</p>
        </section>
        <hr className={cardInfoStyles.ruleDivider} />
        <section className={cardInfoStyles.ruleSection} aria-label="Match-3 oyunu">
          <h4>Match-3 oyunu</h4>
          <p className={cardInfoStyles.statusNote}>Yeni 1v1 rejiminin qaydaları — hələ aktiv deyil</p>
          {match3Rule && <>
            <p className={cardInfoStyles.ruleStats}>{match3RuleStats(match3Rule)}</p>
            <p className={styles.modelCardInfoBody}>{match3Rule.description}</p>
            <p className={cardInfoStyles.generalNote}>{MATCH3_RULES_NOTE}</p>
          </>}
        </section>
      </div>
    </div>,
    target
  );
}

function toLoadedCard(def: ModelCardDef): LoadedCard {
  return {
    def,
    title: def.title,
    body: def.info,
    image: modelCardImageUrl(def),
  };
}

export default function ModelCardsGrid() {
  const initialCards = useMemo(() => MODEL_CARD_INFO_DEFS.map(toLoadedCard), []);
  const [cards, setCards] = useState<LoadedCard[]>(initialCards);
  const [infoId, setInfoId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all(initialCards.map(async (card) => {
      for (const url of modelCardInfoUrls(card.def)) {
        try {
          const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
          if (!response.ok) continue;
          const parsed = parseModelCardInfo(await response.text());
          if (!parsed.title && !parsed.body) continue;
          return {
            ...card,
            title: parsed.title || card.title,
            body: parsed.body || card.body,
          };
        } catch {
          if (controller.signal.aborted) return card;
        }
      }
      return card;
    })).then((loaded) => {
      if (!controller.signal.aborted) setCards(loaded);
    });
    return () => controller.abort();
  }, [initialCards]);
  const infoCard = infoId ? cards.find((card) => card.def.id === infoId) ?? null : null;

  return (
    <>
      <div className={styles.mapCardsGrid}>
        {cards.map((card) => (
          <div key={card.def.id} className={styles.mapCardItem}>
            <div className={styles.modelCardArtWrap}>
              <ModelCardFace card={card} />
              <button
                type="button"
                className={styles.modelCardInfoBtn}
                onClick={() => setInfoId(card.def.id)}
                title={`${card.title} məlumatı`}
                aria-label={`${card.title} məlumatı`}
              >
                i
              </button>
            </div>
            <span className={styles.mapCardName}>{card.title}</span>
          </div>
        ))}
      </div>
      {infoCard ? <ModelCardInfoModal card={infoCard} onClose={() => setInfoId(null)} /> : null}
    </>
  );
}
