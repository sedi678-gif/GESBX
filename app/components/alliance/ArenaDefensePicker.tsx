"use client";

import { useEffect, useMemo, useState } from 'react';
import { ARENA_1V1_CARD_IDS, arenaCardMeta, ARENA_CARD_MAX_USES } from '@/app/game/arena/match/catalog';
import { ARENA_DEFENSE_DEFAULT, ARENA_DEFENSE_ENERGY_BUDGET, ARENA_DEFENSE_LOADOUT_SIZE, arenaDefenseEnergyCost, listenArenaDefenseLoadout, setArenaDefenseLoadout } from '@/app/lib/arenaDefense';
import AllianceMapRoundBtn from './AllianceMapRoundBtn';

export default function ArenaDefensePicker({ playerId }: { playerId: string }) {
  const [selected, setSelected] = useState<string[]>([...ARENA_DEFENSE_DEFAULT]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => listenArenaDefenseLoadout(playerId, (ids) => {
    if (ids.length > 0) {
      setSelected(ids);
      setSaved(true);
    }
  }), [playerId]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const cards = useMemo(() => ARENA_1V1_CARD_IDS.map(arenaCardMeta), []);

  function toggle(id: string) {
    setSaved(false);
    setError('');
    setSelected((current) => {
      const uses = current.filter((item) => item === id).length;
      const distinct = new Set(current);
      if (current.length >= ARENA_DEFENSE_LOADOUT_SIZE * ARENA_CARD_MAX_USES) return current;
      if (uses >= ARENA_CARD_MAX_USES) return current;
      if (!distinct.has(id) && distinct.size >= ARENA_DEFENSE_LOADOUT_SIZE) return current;
      if (arenaDefenseEnergyCost([...current, id]) > ARENA_DEFENSE_ENERGY_BUDGET) return current;
      return [...current, id];
    });
  }

  function removeStep(index: number) {
    setSaved(false);
    setSelected((current) => current.filter((_, i) => i !== index));
  }

  async function save() {
    if (selected.length < 1 || busy) return;
    setBusy(true);
    setError('');
    try {
      await setArenaDefenseLoadout(playerId, selected);
      setSaved(true);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Müdafiə kartları saxlanmadı.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div style={{ width: '100%', marginTop: 8 }}>
        <AllianceMapRoundBtn
          icon={
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, width: 44, height: 32, overflow: 'hidden' }}>
              {selected.slice(0, 3).map((id) => {
                const card = cards.find((item) => item.id === id);
                return card?.image ? <img key={id} src={card.image} alt="" style={{ width: 17, height: 27, objectFit: 'cover', borderRadius: 3, border: '1px solid rgba(255,255,255,.65)' }} /> : null;
              })}
            </span>
          }
          label={`OFFLINE MÜDAFİƏ · ${selected.length} GEDİŞ`}
          onClick={() => setOpen(true)}
          title={saved
            ? 'Saxlanmış kart ardıcıllığı offline olanda AI tərəfindən eyni sıra ilə oynanılır'
            : 'Offline müdafiə ardıcıllığını qur və saxla'}
        />
        <p style={{ margin: '5px 0 0', textAlign: 'center', fontSize: 10, lineHeight: 1.3, color: '#bae6fd' }}>
          {saved ? `${selected.length} gediş saxlanılıb · AI ardıcıllığı qoruyur` : 'Düyməyə toxun və müdafiə ardıcıllığını qur'}
        </p>
      </div>

      {open ? (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 10000, display: 'flex', alignItems: 'center',
            justifyContent: 'center', padding: 14, boxSizing: 'border-box',
            background: 'rgba(2,6,23,.82)', backdropFilter: 'blur(8px)',
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="offline-defense-title"
            style={{
              width: 'min(440px, 100%)', maxHeight: '92dvh',
              overflowY: 'auto', overscrollBehavior: 'contain', padding: 16, boxSizing: 'border-box',
              borderRadius: 18, border: '1px solid rgba(103,232,249,.5)',
              background: 'linear-gradient(160deg, #0c2035, #111827 70%, #1e1b35)',
              color: '#f8fafc', boxShadow: '0 24px 80px rgba(0,0,0,.6)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <strong id="offline-defense-title" style={{ display: 'block', fontSize: 17 }}>Offline müdafiə dəsti</strong>
                <span style={{ display: 'block', marginTop: 3, fontSize: 12, color: '#bae6fd' }}>Ardıcıllıq qur · {selected.length}/15 gediş</span>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Bağla" style={{
                flex: '0 0 36px', width: 36, height: 36, borderRadius: 10, border: '1px solid rgba(148,163,184,.35)',
                background: 'rgba(30,41,59,.9)', color: 'white', fontSize: 20, cursor: 'pointer',
              }}>×</button>
            </div>
            <p style={{ margin: '10px 0 14px', fontSize: 12, lineHeight: 1.5, color: '#cbd5e1' }}>
              Burada 1v1 döyüşünün rəsmi qaydaları tətbiq olunur: maksimum 5 fərqli kart növü, hər kart ən çox 3 dəfə, ümumi enerji xərci 35-dən çox deyil. Kartları istədiyin sıra ilə əlavə et. Offline olanda AI bu ardıcıllığı dəyişmədən izləyir.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              {cards.map((card) => {
                const uses = selected.filter((item) => item === card.id).length;
                const active = uses > 0;
                const canAdd = selected.length < ARENA_DEFENSE_LOADOUT_SIZE * ARENA_CARD_MAX_USES && uses < ARENA_CARD_MAX_USES && (active || new Set(selected).size < ARENA_DEFENSE_LOADOUT_SIZE) && arenaDefenseEnergyCost([...selected, card.id]) <= ARENA_DEFENSE_ENERGY_BUDGET;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => toggle(card.id)}
                    disabled={!canAdd}
                    aria-pressed={active}
                    style={{
                      minWidth: 0, minHeight: 76, padding: '8px 5px', borderRadius: 11, cursor: canAdd ? 'pointer' : 'not-allowed', opacity: canAdd ? 1 : .45,
                      border: active ? '2px solid #38bdf8' : '1px solid rgba(148,163,184,.3)',
                      background: active ? 'rgba(14,165,233,.24)' : 'rgba(30,41,59,.78)',
                      color: 'inherit', display: 'flex', flexDirection: 'column',
                      alignItems: 'center', justifyContent: 'center', gap: 4,
                      boxShadow: active ? '0 0 14px rgba(56,189,248,.2)' : 'none',
                    }}
                  >
                    {card.image ? (
                      <img src={card.image} alt={card.title} loading="lazy" style={{ width: '100%', height: 88, objectFit: 'contain', borderRadius: 7, background: 'rgba(2,6,23,.55)' }} />
                    ) : (
                      <span style={{ fontSize: 21 }}>{card.emoji}</span>
                    )}
                    <span style={{ maxWidth: '100%', fontSize: 11, fontWeight: 800, lineHeight: 1.15, overflowWrap: 'anywhere' }}>{card.title}</span>
                    <span style={{ fontSize: 10, color: active ? '#7dd3fc' : '#94a3b8' }}>{uses}/3 istifadə · {card.cost} enerji</span>
                  </button>
                );
              })}
            </div>
            <div style={{ marginTop: 12, padding: 10, borderRadius: 12, background: 'rgba(2,6,23,.55)', border: '1px solid rgba(103,232,249,.25)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 800 }}>
                <span>Seçilmiş ardıcıllıq: {selected.length} / 15</span>
                <span>Enerji: {arenaDefenseEnergyCost(selected)} / 35</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 9 }}>
                {selected.map((id, index) => {
                  const card = cards.find((item) => item.id === id);
                  return <button key={index} type="button" onClick={() => removeStep(index)} title="Bu gedişi sil"
                    style={{ border: '1px solid rgba(125,211,252,.5)', borderRadius: 8, padding: '5px 7px', color: '#e0f2fe', background: 'rgba(14,165,233,.18)', fontSize: 10 }}>
                    {index + 1}. {card?.title || id} ×
                  </button>;
                })}
              </div>
              <p style={{ margin: '8px 0 0', color: '#94a3b8', fontSize: 10 }}>Gedişi silmək üçün ardıcıllıqda onun üzərinə toxun.</p>
            </div>
            {error ? <p role="alert" style={{ margin: '10px 0 0', color: '#fca5a5', fontSize: 12 }}>{error}</p> : null}
            {saved ? <p role="status" style={{ margin: '10px 0 0', color: '#86efac', fontSize: 12 }}>Son saxlanmış müdafiə ardıcıllığın hazırdır.</p> : null}
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy || selected.length < 1}
              style={{
                marginTop: 14, width: '100%', minHeight: 46, padding: '10px 12px', borderRadius: 11,
                border: '1px solid rgba(103,232,249,.55)', background: selected.length > 0 ? 'linear-gradient(90deg,#0284c7,#4f46e5)' : '#334155',
                color: 'white', fontWeight: 900, cursor: busy || selected.length < 1 ? 'not-allowed' : 'pointer',
                opacity: busy || selected.length < 1 ? .55 : 1,
              }}
            >
              {busy ? 'Saxlanılır…' : 'Müdafiə ardıcıllığını saxla'}
            </button>
          </section>
        </div>
      ) : null}
    </>
  );
}
