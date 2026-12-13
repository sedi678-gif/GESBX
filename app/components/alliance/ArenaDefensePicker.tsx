"use client";

import { useEffect, useMemo, useState } from 'react';
import { ARENA_1V1_CARD_IDS, arenaCardMeta } from '@/app/game/arena/match/catalog';
import { ARENA_DEFENSE_DEFAULT, listenArenaDefenseLoadout, setArenaDefenseLoadout } from '@/app/lib/arenaDefense';

export default function ArenaDefensePicker({ playerId }: { playerId: string }) {
  const [selected, setSelected] = useState<string[]>([...ARENA_DEFENSE_DEFAULT]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => listenArenaDefenseLoadout(playerId, (ids) => {
    if (ids.length === 5) {
      setSelected(ids);
      setSaved(true);
    }
  }), [playerId]);

  const cards = useMemo(() => ARENA_1V1_CARD_IDS.map(arenaCardMeta), []);
  function toggle(id: string) {
    setSaved(false);
    setError('');
    setSelected((current) => current.includes(id)
      ? current.filter((item) => item !== id)
      : current.length < 5 ? [...current, id] : current);
  }

  async function save() {
    if (selected.length !== 5 || busy) return;
    setBusy(true);
    setError('');
    try {
      await setArenaDefenseLoadout(playerId, selected);
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Müdafiə kartları saxlanmadı.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ marginTop: 12, padding: 12, borderRadius: 12, background: 'rgba(15,23,42,.55)', border: '1px solid rgba(148,163,184,.22)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
        <strong>Offline müdafiə kartların</strong>
        <span style={{ fontSize: 12, opacity: .8 }}>{selected.length}/5</span>
      </div>
      <p style={{ fontSize: 12, opacity: .78, margin: '6px 0 10px' }}>
        Offline olanda rəqib səni bu 5 kartla idarə olunan süni rəqibə qarşı oynayacaq. Kartların döyüş başlamazdan əvvəl saxlanılır.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 7 }}>
        {cards.map((card) => {
          const active = selected.includes(card.id);
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => toggle(card.id)}
              aria-pressed={active}
              style={{
                minHeight: 64, padding: 7, borderRadius: 9, cursor: 'pointer',
                border: active ? '2px solid #38bdf8' : '1px solid rgba(148,163,184,.3)',
                background: active ? 'rgba(14,165,233,.18)' : 'rgba(30,41,59,.72)',
                color: 'inherit', display: 'flex', flexDirection: 'column',
                alignItems: 'center', justifyContent: 'center', gap: 3,
              }}
            >
              <span style={{ fontSize: 18 }}>{card.emoji}</span>
              <span style={{ fontSize: 11, fontWeight: 700 }}>{card.title}</span>
              <span style={{ fontSize: 10, opacity: .7 }}>{active ? 'Müdafiədədir' : 'Seç'}</span>
            </button>
          );
        })}
      </div>
      {error ? <p role="alert" style={{ color: '#fca5a5', fontSize: 12 }}>{error}</p> : null}
      {saved ? <p role="status" style={{ color: '#86efac', fontSize: 12 }}>5 müdafiə kartın saxlanıldı.</p> : null}
      <button
        type="button"
        onClick={() => void save()}
        disabled={busy || selected.length !== 5}
        style={{ marginTop: 10, width: '100%', padding: '10px 12px', borderRadius: 9, border: 0, fontWeight: 800, cursor: busy || selected.length !== 5 ? 'not-allowed' : 'pointer', opacity: busy || selected.length !== 5 ? .55 : 1 }}
      >
        {busy ? 'Saxlanılır…' : 'Müdafiə kartlarını saxla'}
      </button>
    </section>
  );
}
