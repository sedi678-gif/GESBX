"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { MODEL_CARD_DEFS, MODEL_CARD_INFO_DEFS, modelCardImageUrl } from './modelCardsCatalog';
import { useAllianceBrain } from './AllianceBrainContext';
import { useAllianceScreenHold } from './AllianceScreenBusy';
import styles from './alliance.module.css';
import cardInfoStyles from './match3CardInfo.module.css';
import { getMatch3CardRule, match3RuleStats, MATCH3_RULES_NOTE } from './match3CardRules';

type CardId = 'smoke' | 'earthquake' | 'tsunami' | 'fire' | 'ice' | 'thief' | 'joker' | 'wizard' | 'wire' | 'double' | 'mirror' | 'spy';
type Gem = { id: number; type: CardId; fallRows?: number; fresh?: boolean };
type Board = Array<Gem | null>;
type Side = 'player' | 'ai';
type CardDef = { id: CardId; name: string; icon: string; color: string; hint: string; image: string };
const CARD_MODEL_MAP: Array<{ modelId: string; id: CardId; hint: string }> = [
  { modelId: 'duman', id: 'smoke', hint: 'Rəqib sahəsinin bir hissəsini qısa müddət örtür.' },
  { modelId: 'felaket', id: 'earthquake', hint: 'XP və ya rəqibin vaxtına təsir edir.' },
  { modelId: 'qutb', id: 'fire', hint: 'Od və buz təsirlərindən istifadə edir.' },
  { modelId: 'ogru', id: 'thief', hint: 'Rəqibin XP-sinin bir hissəsini özünə keçirir.' },
  { modelId: 'joker', id: 'joker', hint: 'Rəqibin dolmuş kart gücünü öz kartına ötürür.' },
  { modelId: 'sehrbaz', id: 'wizard', hint: 'Rəqibin daşlarını yenidən qarışdırır.' },
  { modelId: 'tikanli', id: 'wire', hint: 'Rəqibin gedişini müvəqqəti dayandırır.' },
  { modelId: '2x', id: 'double', hint: '15 saniyə XP-ni ikiqat hesablayır.' },
  { modelId: 'guzgu', id: 'mirror', hint: 'Sənə əlavə 5 saniyə verir.' },
  { modelId: 'casus', id: 'spy', hint: 'Rəqibin kart barlarının doluluğunu göstərir.' },
];
const CARDS: CardDef[] = CARD_MODEL_MAP.flatMap((mapping) => {
  const model = MODEL_CARD_DEFS.find((item) => item.id === mapping.modelId);
  return model ? [{ id: mapping.id, name: model.title, icon: model.emoji, color: model.accent, hint: mapping.hint, image: modelCardImageUrl(model) }] : [];
});
const SIZE = 6; // columns
const ROWS = 5; // rows
const CHARGE = 6;
const GEM_FOCAL_Y: Partial<Record<CardId, string>> = {
  thief: '27%',
  joker: '26%',
  spy: '27%',
  wizard: '25%',
  mirror: '31%',
};
const makeBoard = (ids: CardId[]): Board => {
  const board: Board = [];
  for (let i = 0; i < SIZE * ROWS; i++) {
    let type = ids[Math.floor(Math.random() * ids.length)];
    let guard = 0;
    while (guard++ < 12) {
      const row = Math.floor(i / SIZE), col = i % SIZE;
      if (col >= 2 && board[i - 1]?.type === type && board[i - 2]?.type === type) {
        type = ids[(ids.indexOf(type) + 1 + Math.floor(Math.random() * (ids.length - 1))) % ids.length];
        continue;
      }
      if (row >= 2 && board[i - SIZE]?.type === type && board[i - SIZE * 2]?.type === type) {
        type = ids[(ids.indexOf(type) + 1 + Math.floor(Math.random() * (ids.length - 1))) % ids.length];
        continue;
      }
      break;
    }
    board.push({ id: i + Math.random(), type });
  }
  return board;
};
const matchedIndexes = (board: Board): Set<number> => {
  const found = new Set<number>();
  const visited = new Set<number>();
  // Match any orthogonally connected cluster of 3+ identical tiles.
  // This supports straight lines, L, T, U, zig-zag and larger 4/5/6+ groups.
  for (let start = 0; start < board.length; start++) {
    const first = board[start];
    if (!first || visited.has(start)) continue;
    const type = first.type;
    const stack = [start];
    const component: number[] = [];
    visited.add(start);
    while (stack.length) {
      const index = stack.pop()!;
      component.push(index);
      const row = Math.floor(index / SIZE);
      const col = index % SIZE;
      const neighbours = [
        col > 0 ? index - 1 : -1,
        col < SIZE - 1 ? index + 1 : -1,
        row > 0 ? index - SIZE : -1,
        row < ROWS - 1 ? index + SIZE : -1,
      ];
      for (const neighbour of neighbours) {
        if (neighbour < 0 || visited.has(neighbour)) continue;
        if (board[neighbour]?.type !== type) continue;
        visited.add(neighbour);
        stack.push(neighbour);
      }
    }
    if (component.length >= 3) component.forEach((index) => found.add(index));
  }
  return found;
};
const collapse = (board: Board): Board => {
  const next = [...board];
  for (let col = 0; col < SIZE; col++) {
    const kept: Array<{ gem: Gem; from: number }> = [];
    for (let row = ROWS - 1; row >= 0; row--) {
      const from = row * SIZE + col;
      const gem = next[from];
      if (gem) kept.push({ gem, from });
    }
    for (let row = ROWS - 1; row >= 0; row--) {
      const target = row * SIZE + col;
      const item = kept[ROWS - 1 - row];
      next[target] = item ? { ...item.gem, fallRows: Math.max(0, item.from / SIZE - row), fresh: false } : null;
    }
  }
  return next;
};
const fill = (board: Board, ids: CardId[]): Board => board.map((gem) => gem ?? {
  id: Math.random(), type: ids[Math.floor(Math.random() * ids.length)], fresh: true,
});
const swap = (board: Board, a: number, b: number): Board => {
  const next = [...board]; [next[a], next[b]] = [next[b], next[a]]; return next;
};
const emptyBars = (ids: CardId[]) => Object.fromEntries(ids.map((id) => [id, 0])) as Record<CardId, number>;
const fmt = (n: number) => String(Math.max(0, n)).padStart(2, '0');

export default function GemMatchPractice({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { myProfile, activeAlliance } = useAllianceBrain();
  // Hide the floating alliance chat preview while this full-screen game page is open.
  useAllianceScreenHold(open);
  // Hide only the app's floating bottom tab bar while the full-screen Gem Match arena is open.
  useEffect(() => {
    document.body.classList.toggle('gem-match-open', open);
    return () => document.body.classList.remove('gem-match-open');
  }, [open]);
  const [selected, setSelected] = useState<CardId[]>([]);
  const [started, setStarted] = useState(false);
  const [playerBoard, setPlayerBoard] = useState<Board>([]);
  const [aiBoard, setAiBoard] = useState<Board>([]);
  const [playerBars, setPlayerBars] = useState<Record<string, number>>({});
  const [aiBars, setAiBars] = useState<Record<string, number>>({});
  const [playerXP, setPlayerXP] = useState(0);
  const [aiXP, setAiXP] = useState(0);
  const [playerSeconds, setPlayerSeconds] = useState(120);
  const [aiSeconds, setAiSeconds] = useState(120);
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [dragOffset, setDragOffset] = useState<{ index: number; x: number; y: number } | null>(null);
  const dragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const [aiBusyUntil, setAiBusyUntil] = useState(0);
  const [smokeUntil, setSmokeUntil] = useState(0);
  const [spyUntil, setSpyUntil] = useState(0);
  const [doubleUntil, setDoubleUntil] = useState(0);
  const [notice, setNotice] = useState('');
  const [choiceCard, setChoiceCard] = useState<CardId | null>(null);
  const [finished, setFinished] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const aiRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dragStartRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const resolvingRef = useRef(false);
  const aiIds = useMemo(() => CARDS.filter((card) => !selected.includes(card.id)).slice(0, 5).map((card) => card.id), [selected]);

  const reset = useCallback(() => {
    setStarted(false); setFinished(false); setPlayerSeconds(120); setAiSeconds(120); setPlayerXP(0); setAiXP(0);
    setPlayerBars({}); setAiBars({}); setPlayerBoard([]); setAiBoard([]); setSelectedCell(null);
    setAiBusyUntil(0); setSmokeUntil(0); setSpyUntil(0); setDoubleUntil(0);
    setNotice(''); setChoiceCard(null);
  }, []);

  useEffect(() => {
    if (!open) { if (timerRef.current) clearInterval(timerRef.current); if (aiRef.current) clearInterval(aiRef.current); reset(); }
    return () => { if (timerRef.current) clearInterval(timerRef.current); if (aiRef.current) clearInterval(aiRef.current); };
  }, [open, reset]);

  const start = () => {
    if (selected.length !== 5) return;
    setPlayerBoard(makeBoard(selected));
    setAiBoard(makeBoard(aiIds.length === 5 ? aiIds : CARDS.slice(0, 5).map((c) => c.id)));
    setPlayerBars(emptyBars(selected)); setAiBars(emptyBars(aiIds.length === 5 ? aiIds : CARDS.slice(0, 5).map((c) => c.id)));
    setPlayerSeconds(120); setAiSeconds(120); setPlayerXP(0); setAiXP(0); setFinished(false); setStarted(true); setNotice('İki dəqiqə başladı. Daşları sürüşdür və üç və daha çox eyni daşı birləşdir.');
  };

  useEffect(() => {
    if (!started || finished) return;
    timerRef.current = setInterval(() => {
      setPlayerSeconds((v) => Math.max(0, v - 1));
      setAiSeconds((v) => Math.max(0, v - 1));
    }, 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [started, finished]);

  useEffect(() => { if (started && (playerSeconds <= 0 || aiSeconds <= 0)) setFinished(true); }, [started, playerSeconds, aiSeconds]);

  const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
  const resolveAnimated = useCallback(async (side: Side, initial: Board, ids: CardId[]) => {
    if (resolvingRef.current) return;
    resolvingRef.current = true;
    const setBoard = side === 'player' ? setPlayerBoard : setAiBoard;
    let board = [...initial];
    let total = 0;
    const counts: Partial<Record<CardId, number>> = {};
    try {
      for (let step = 0; step < 20; step++) {
        const matches = matchedIndexes(board);
        if (!matches.size) break;
        matches.forEach((index) => {
          const type = board[index]?.type;
          if (type) counts[type] = (counts[type] ?? 0) + 1;
          board[index] = null;
        });
        total += matches.size;
        setBoard([...board]);
        await wait(150);
        board = collapse(board);
        setBoard([...board]);
        await wait(190);
        board = fill(board, ids);
        setBoard([...board]);
        await wait(230);
      }
      if (total) {
        const multiplier = side === 'player' && Date.now() < doubleUntil ? 2 : 1;
        if (side === 'player') setPlayerXP((v) => v + total * 10 * multiplier);
        else setAiXP((v) => v + total * 10);
        const setBars = side === 'player' ? setPlayerBars : setAiBars;
        setBars((old) => {
          const next = { ...old };
          Object.entries(counts).forEach(([id, amount]) => { next[id] = Math.min(CHARGE, (next[id] ?? 0) + (amount ?? 0)); });
          return next;
        });
      }
      setBoard(board.map((gem) => gem ? { ...gem, fallRows: 0, fresh: false } : gem));
    } finally {
      resolvingRef.current = false;
    }
  }, [doubleUntil]);

  const trySwap = (from: number, to: number) => {
    if (!started || finished || resolvingRef.current || from === to) return;
    const adjacent = Math.abs(Math.floor(from / SIZE) - Math.floor(to / SIZE)) + Math.abs((from % SIZE) - (to % SIZE)) === 1;
    if (!adjacent) return;
    const candidate = swap(playerBoard, from, to);
    if (!matchedIndexes(candidate).size) {
      setNotice('Ən azı 3 eyni rəng bir sırada düzülməlidir.');
      setSelectedCell(null);
      return;
    }
    setSelectedCell(null);
    setNotice('');
    void resolveAnimated('player', candidate, selected);
  };
  const finishBoardDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const from = dragStartRef.current;
    dragStartRef.current = null;
    setDragOffset(null);
    dragOriginRef.current = null;
    if (from === null) return;
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-gem-index]');
    const to = hit ? Number(hit.dataset.gemIndex) : from;
    if (to !== from) {
      trySwap(from, to);
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 180);
    }
  };

  const aiMove = useCallback(() => {
    if (!started || finished || resolvingRef.current || Date.now() < aiBusyUntil) return;
    let best: Board | null = null, bestScore = 0;
    for (let i = 0; i < aiBoard.length; i++) {
      const neighbours = [i % SIZE < SIZE - 1 ? i + 1 : -1, i + SIZE < SIZE * ROWS ? i + SIZE : -1].filter((v) => v >= 0);
      for (const n of neighbours) {
        const candidate = swap(aiBoard, i, n), score = matchedIndexes(candidate).size;
        if (score > bestScore) { best = candidate; bestScore = score; }
      }
    }
    if (best && bestScore) void resolveAnimated('ai', best, aiIds);
    else {
      const a = Math.floor(Math.random() * (SIZE * ROWS)); const neighbours = [a % SIZE < SIZE - 1 ? a + 1 : -1, a % SIZE > 0 ? a - 1 : -1, a + SIZE < SIZE * ROWS ? a + SIZE : -1, a - SIZE >= 0 ? a - SIZE : -1].filter((v) => v >= 0); const b = neighbours[Math.floor(Math.random() * neighbours.length)];
      const moved = swap(aiBoard, a, b);
      void resolveAnimated('ai', moved, aiIds);
    }
  }, [aiBoard, aiBusyUntil, aiIds, finished, resolveAnimated, started]);
  useEffect(() => {
    if (!started || finished) return;
    aiRef.current = setInterval(aiMove, 1450);
    return () => { if (aiRef.current) clearInterval(aiRef.current); };
  }, [started, finished, aiMove]);

  const activate = (id: CardId) => {
    if (!started || finished || (playerBars[id] ?? 0) < CHARGE) return;
    setPlayerBars((old) => ({ ...old, [id]: 0 }));
    switch (id) {
      case 'smoke': setSmokeUntil(Date.now() + 2000); setNotice('Duman: rəqib sahəsinin bir hissəsi 2 saniyə örtüldü.'); break;
      case 'earthquake': case 'tsunami': setChoiceCard(id); break;
      case 'fire': { const stolen = Math.max(25, Math.floor(aiXP * .08)); setAiXP((v) => Math.max(0, v - stolen)); setPlayerXP((v) => v + stolen); setNotice(`Yanğın: ${stolen} XP alındı.`); break; }
      case 'ice': setAiBusyUntil(Date.now() + 2500); setNotice('Buz: rəqibin gedişi 2,5 saniyə ləngidildi.'); break;
      case 'thief': {
        const stolen = Math.max(30, Math.floor(aiXP * .12)); setAiXP((v) => Math.max(0, v - stolen)); setPlayerXP((v) => v + stolen); setNotice(`Oğru: ${stolen} XP rəqibdən alındı.`); break;
      }
      case 'joker': {
        const full = Object.entries(aiBars).find(([, value]) => value >= CHARGE);
        if (full) { const [target] = full; setAiBars((old) => ({ ...old, [target]: 0 })); const next = selected.find((card) => card !== id) ?? selected[0]; setPlayerBars((old) => ({ ...old, [next]: CHARGE })); setNotice(`Joker: rəqibin ${CARDS.find((c) => c.id === target)?.name} barını oğurladı və ${CARDS.find((c) => c.id === next)?.name} kartını doldurdu.`); }
        else setNotice('Joker: rəqibdə dolmuş bar yoxdur.'); break;
      }
      case 'wizard': setAiBoard(makeBoard(aiIds)); setNotice('Sehrbaz: rəqibin daşları qarışdırıldı.'); break;
      case 'wire': setAiBusyUntil(Date.now() + 3000); setNotice('Tikanlı məftil: rəqibin bir zolağı 3 saniyə bağlandı.'); break;
      case 'double': setDoubleUntil(Date.now() + 15000); setNotice('2X aktivdir: növbəti 15 saniyə XP ikiqatdır.'); break;
      case 'mirror': setPlayerSeconds((v) => v + 5); setNotice('Güzgü: sənə 5 saniyə əlavə olundu.'); break;
      case 'spy': setSpyUntil(Date.now() + 7000); setNotice('Casus: rəqibin kart barları 7 saniyə görünür.'); break;
    }
  };

  const applyChoice = (choice: 'xp' | 'time') => {
    const id = choiceCard; setChoiceCard(null);
    if (choice === 'xp') {
      const stolen = Math.max(40, Math.floor(aiXP * .15));
      setAiXP((v) => Math.max(0, v - stolen)); setPlayerXP((v) => v + stolen);
      setNotice(`${id === 'earthquake' ? 'Zəlzələ' : 'Sunami'}: ${stolen} XP oğurlandı.`);
    } else {
      setAiSeconds((v) => Math.max(0, v - 4));
      if (id === 'earthquake') setAiBusyUntil(Date.now() + 2000);
      setNotice(`${id === 'earthquake' ? 'Zəlzələ' : 'Sunami'}: rəqibdən 4 saniyə vaxt oğurlandı.`);
    }
  };

  if (!open) return null;
  const playerName = myProfile?.displayName || 'Sən';
  const playerAvatar = myProfile?.avatarUrl;
  const aiName = 'GESBIX AI';
  const renderBoard = (board: Board, side: Side) => (
    <div className={styles.gemBoardWrap}>
      <div className={styles.gemBoard} aria-label={side === 'player' ? 'Sənin daşların' : 'AI daşları'} onPointerUp={side === 'player' ? finishBoardDrag : undefined}
        onPointerMove={side === 'player' ? (event) => {
          const from = dragStartRef.current;
          const origin = dragOriginRef.current;
          if (from === null || !origin) return;
          const dx = event.clientX - origin.x;
          const dy = event.clientY - origin.y;
          if (Math.hypot(dx, dy) > 5) setDragOffset({ index: from, x: dx, y: dy });
        } : undefined}
        onPointerCancel={side === 'player' ? () => { dragStartRef.current = null; dragOriginRef.current = null; setDragOffset(null); } : undefined}>
        {board.map((gem, index) => {
          const def = gem ? CARDS.find((card) => card.id === gem.type) : undefined;
          return <button type="button" key={gem?.id ?? index} className={styles.gemStone + (side === 'player' && selectedCell === index ? ' ' + styles.gemStoneSelected : '') + (gem?.fresh ? ' ' + styles.gemStoneFresh : '') + (gem?.fallRows ? ' ' + styles.gemStoneFalling : '')}
            data-gem-index={index}
            onPointerDown={side === 'player' ? (event) => {
              if (!started || finished || !gem) return;
              dragStartRef.current = index;
              dragOriginRef.current = { x: event.clientX, y: event.clientY };
              setDragOffset({ index, x: 0, y: 0 });
              event.currentTarget.parentElement?.setPointerCapture?.(event.pointerId);
              event.preventDefault();
            } : undefined}
            style={{ '--gem-color': def?.color ?? '#64748b', '--gem-focus-y': def?.id ? (GEM_FOCAL_Y[def.id] ?? '50%') : '50%', '--drag-x': dragOffset?.index === index ? `${dragOffset.x}px` : '0px', '--drag-y': dragOffset?.index === index ? `${dragOffset.y}px` : '0px', '--fall-y': `${(gem?.fallRows ?? 0) * -100}%` } as CSSProperties}
            onClick={() => {
              if (side !== 'player' || suppressClickRef.current) return;
              if (selectedCell === null) { setSelectedCell(index); return; }
              const from = selectedCell;
              if (from === index) { setSelectedCell(null); return; }
              trySwap(from, index);
            }} disabled={side === 'ai' || !started || finished}>
            <span className={styles.gemStoneArt}><img src={def?.image ?? ''} alt={def?.name ?? ''} draggable={false} /></span>
          </button>;
        })}
      </div>
      {side === 'ai' && Date.now() < smokeUntil ? <div className={styles.gemSmokeOverlay}>☁ DUMAN</div> : null}
      {side === 'ai' && Date.now() < spyUntil ? <div className={styles.gemSpyOverlay}>CASUS AKTİVDİR</div> : null}
    </div>
  );

  const renderCards = (ids: CardId[], bars: Record<string, number>, side: Side) => (
    <div className={styles.gemHand}>
      {ids.map((id) => {
        const card = CARDS.find((c) => c.id === id)!; const value = bars[id] ?? 0;
        return <button type="button" key={id} className={styles.gemHandCard + (side === 'player' && value >= CHARGE ? ' ' + styles.gemCardReady : '')}
          onClick={() => side === 'player' && activate(id)} disabled={side !== 'player' || !started || finished || value < CHARGE}>
          <span className={styles.gemHandIcon} style={{ '--gem-color': card.color } as CSSProperties}><img src={card.image} alt="" draggable={false} /></span>
          <b>{card.name}</b>
          <span className={styles.gemChargeTrack}><i style={{ width: `${Math.min(100, value / CHARGE * 100)}%` }} /></span>
          <small>{side === 'player' ? (value >= CHARGE ? 'İSTİFADƏ ET' : `${value}/${CHARGE}`) : Date.now() < spyUntil ? `${value}/${CHARGE}` : 'GİZLİ'}</small>
        </button>;
      })}
    </div>
  );

  return <div className={styles.gemMatchBackdrop} role="dialog" aria-modal="true" aria-label="Gesbix Gem Match">
    <section className={styles.gemMatchShell}>
      <header className={styles.gemMatchHeader}>
        <div><span>GESBIX ARCADE · GEM MATCH</span><h2>Daşları birləşdir</h2></div>
        <button type="button" onClick={onClose} aria-label="Oyunu bağla">×</button>
      </header>
      {!started ? <div className={styles.gemSelectScreen}>
        <div className={cardInfoStyles.selectionIntro}>
          <h3>5 kartını seç</h3>
          <p>Yeni 1v1 rejiminin kart qaydaları aşağıdadır. Hazırda AI sınaq rejimi əvvəlki mexanizmlə işləyir.</p>
          <p>{MATCH3_RULES_NOTE}</p>
        </div>
        <div className={styles.gemSelectGrid + ' ' + cardInfoStyles.selectionGrid}>
          {MODEL_CARD_INFO_DEFS.map((model) => {
            const mapping = CARD_MODEL_MAP.find((item) => item.modelId === model.id);
            const card = CARDS.find((item) => item.id === mapping?.id);
            const rule = getMatch3CardRule(model.id);
            if (!rule) return null;
            const isSelected = !!card && selected.includes(card.id);
            return (
              <button type="button" key={model.id} disabled={!card} aria-pressed={isSelected}
                onClick={() => {
                  if (!card) return;
                  setSelected((old) => old.includes(card.id) ? old.filter((id) => id !== card.id) : old.length < 5 ? [...old, card.id] : old);
                }}
                className={styles.gemSelectCard + ' ' + cardInfoStyles.selectionCard + (isSelected ? ' ' + styles.gemSelectCardActive : '')}
                style={{ '--gem-color': model.accent } as CSSProperties}>
                <span className={styles.gemSelectArt}><img src={modelCardImageUrl(model)} alt="" draggable={false} /></span>
                <b>{model.title}</b>
                <small><strong>{match3RuleStats(rule)}</strong>{rule.description}</small>
                <em>{!card ? 'YENİ REJİMDƏ AÇILACAQ' : isSelected ? 'SEÇİLİB' : 'SEÇ'}</em>
              </button>
            );
          })}
        </div>
        <button type="button" className={styles.gemStartButton} disabled={selected.length !== 5} onClick={start}>AI İLƏ OYNA · {selected.length}/5</button>
      </div> : <div className={styles.gemBattleScreen}>
        <div className={styles.gemBattleTop}>
          <div className={styles.gemPlayerIdentity}>
            <span className={styles.gemAvatar}>{aiName.slice(0, 1)}</span>
            <div><b>{aiName}</b><small>Süni rəqib · GESBIX</small><strong>{aiXP.toLocaleString('en-US')} XP</strong><small className={styles.gemPlayerTimer + (aiSeconds <= 10 ? ' ' + styles.gemClockUrgent : '')}>Vaxt: {fmt(Math.floor(aiSeconds / 60))}:{fmt(aiSeconds % 60)}</small></div>
          </div>
        </div>
        {renderCards(aiIds, aiBars, 'ai')}
        {renderBoard(aiBoard, 'ai')}
        <div className={styles.gemMidline}><span>VS</span><small>{notice}</small></div>
        {renderBoard(playerBoard, 'player')}
        {renderCards(selected, playerBars, 'player')}
        <div className={styles.gemBattleBottom}>
          <div className={styles.gemPlayerIdentity}>
            {playerAvatar ? <img src={playerAvatar} alt="" /> : <span className={styles.gemAvatar}>{playerName.slice(0, 1).toUpperCase()}</span>}
            <div><b>{playerName}</b><small>{activeAlliance?.name || 'İttifaqsız'}</small><strong>{playerXP.toLocaleString('en-US')} XP</strong><small className={styles.gemPlayerTimer + (playerSeconds <= 10 ? ' ' + styles.gemClockUrgent : '')}>Vaxt: {fmt(Math.floor(playerSeconds / 60))}:{fmt(playerSeconds % 60)}</small></div>
          </div>
          <span className={styles.gemLocalPractice}>AI MƏŞQİ · REAL XP-YƏ TƏSİR ETMİR</span>
        </div>
        {finished ? <div className={styles.gemResult}><h3>{playerXP > aiXP ? 'QƏLƏBƏ!' : playerXP < aiXP ? 'MƏĞLUBİYYƏT' : 'HEÇ-HEÇƏ'}</h3><p>{playerXP.toLocaleString('en-US')} XP — {aiXP.toLocaleString('en-US')} XP</p><button type="button" onClick={reset}>YENİDƏN BAŞLA</button></div> : null}
      </div>}
      {choiceCard ? <div className={styles.gemChoiceBackdrop}><div className={styles.gemChoicePanel}><h3>{CARDS.find((c) => c.id === choiceCard)?.name}</h3><p>Hansını etmək istəyirsən?</p><button type="button" onClick={() => applyChoice('xp')}>Rəqibin XP-sini oğurla</button><button type="button" onClick={() => applyChoice('time')}>4 saniyə vaxt əldə et</button></div></div> : null}
    </section>
  </div>;
}
