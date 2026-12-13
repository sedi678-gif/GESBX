"use client";

import React, { useId } from 'react';
import {
  Axe, Castle, CircleDot, Crown, Flame, Gem, Mountain, Moon, Rose, Orbit, Hand, Compass, Sword, PawPrint, Bird, Anchor, Flower2, ShieldCheck,
  Shield, Skull, Snowflake, Sparkles, Star, Sun, Swords, Target, Trees,
  Waves, Zap, Compass, Flower2, TreePine, Anchor, Trophy,
} from 'lucide-react';

type Props = { emblem: string; size?: number; animated?: boolean; className?: string };

const CREST_ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number; color?: string }>> = {
  'crest-lion': Crown, 'crest-celestial': Orbit, 'crest-fist': Hand,
  'crest-compass': Compass, 'crest-winged-sword': Sword, 'crest-wolf': PawPrint,
  'crest-eagle': Bird, 'crest-dragon': Flame, 'crest-crown': Crown,
  'crest-tower': Castle, 'crest-crossed-swords': Swords, 'crest-trident': Anchor,
  'crest-phoenix': Flame, 'crest-scorpion': Axe, 'crest-fleur': Flower2,
};

const ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number; color?: string }>> = {
  '⚔️': Swords, '🛡️': Shield, '🏰': Castle, '👑': Crown, '🪓': Axe,
  '🔥': Flame, '❄️': Snowflake, '⚡': Zap, '🌙': Moon, '☀️': Sun,
  '⭐': Star, '💎': Gem, '🌹': Rose, '🌲': TreePine, '🌊': Waves,
  '🏔️': Mountain, '🎯': Target, '🧿': CircleDot, '💀': Skull,
  '🔮': Sparkles, '⚜️': Flower2, '🌳': Trees, '🧭': Compass,
  '⚓': Anchor, '🏆': Trophy,
};

const ANIMAL_KIND: Record<string, string> = {
  '🐺': 'wolf', '🦁': 'lion', '🦅': 'eagle', '🐉': 'dragon',
  '🦊': 'fox', '🐻': 'bear', '🦂': 'scorpion', '🐗': 'boar',
};

function AnimalCrest({ kind, size, animated }: { kind: string; size: number; animated: boolean }) {
  const uid = useId().replace(/:/g, '');
  const gold = kind === 'lion' || kind === 'eagle' ? '#fbbf24' : '#a5f3fc';
  const light = kind === 'lion' || kind === 'eagle' ? '#fde68a' : '#e0f2fe';
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" role="img" aria-label={kind}>
      <defs>
        <linearGradient id={`crest-${uid}`} x1="15" y1="5" x2="85" y2="95" gradientUnits="userSpaceOnUse">
          <stop stopColor={light} /><stop offset="1" stopColor={gold} />
        </linearGradient>
        <filter id={`crest-shadow-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="3" stdDeviation="2" floodColor="#020617" floodOpacity=".65" />
        </filter>
      </defs>
      <g filter={`url(#crest-shadow-${uid})`}>
        {kind === 'lion' ? (
          <>
            <path d="M50 5 61 14 75 12 78 27 91 37 84 52 90 67 75 75 69 91 50 86 31 91 25 75 10 67 16 52 9 37 22 27 25 12 39 14Z" fill={`url(#crest-${uid})`} stroke="#fff1b8" strokeWidth="2.5"/>
            <path d="M50 18 67 27 73 46 67 69 50 82 33 69 27 46 33 27Z" fill="#8b4a16" stroke="#fff0bd" strokeWidth="2"/>
            <path d="M34 43 45 39 50 45 55 39 66 43 63 61 50 73 37 61Z" fill="#f8d68b"/>
            <path d="M39 48h5m12 0h5" stroke="#422006" strokeWidth="4" strokeLinecap="round"/>
            <path d="M45 61q5-5 10 0l-5 5Z" fill="#422006"/>
            <path d="M50 66v5m-7-1q7 7 14 0" stroke="#713f12" strokeWidth="2.4" strokeLinecap="round"/>
            <path className={animated ? "flagCrestRoar" : ""} d="M43 65Q50 61 57 65Q55 76 50 77Q45 76 43 65Z" fill="#451a03" stroke="#fff1b8" strokeWidth="1.2"/>
          </>
        ) : kind === 'wolf' || kind === 'fox' || kind === 'bear' || kind === 'boar' ? (
          <>
            <path d={kind === 'bear' ? "M20 29Q17 8 37 15L50 23 63 15Q83 8 80 29L86 47 78 73 50 91 22 73 14 47Z" : kind === 'fox' ? "M12 18 38 29 50 20 62 29 88 18 78 58 50 88 22 58Z" : kind === 'boar' ? "M12 34 34 23 50 28 66 23 88 34 80 68 50 87 20 68Z" : "M12 12 37 27 50 21 63 27 88 12 82 54 69 78 50 91 31 78 18 54Z"} fill={`url(#crest-${kind})`} stroke="#e0f2fe" strokeWidth="2.5" strokeLinejoin="round"/>
            <path d="M28 43 43 39 50 47 57 39 72 43 67 64 50 78 33 64Z" fill={kind === 'fox' ? '#b45309' : '#334155'} stroke="#f8fafc" strokeOpacity=".55" strokeWidth="1.5"/>
            <path d="M34 49 43 47m14 0 9 2" stroke="#0f172a" strokeWidth="5" strokeLinecap="round"/>
            <path d="M45 62 50 66 55 62" stroke="#0f172a" strokeWidth="3" strokeLinecap="round"/>
            <path d="M50 65v7" stroke="#0f172a" strokeWidth="2.5"/>
            {kind === 'wolf' && <path d="M28 61 37 67 42 60m30 1-9 6-5-7" stroke="#fff" strokeWidth="3" strokeLinecap="round"/>}
            {kind === 'boar' && <path d="M34 66q16 18 32 0l-8 13H42Z" fill="#f8fafc"/>}
          </>
        ) : kind === 'eagle' ? (
          <>
            <path d="M12 18 42 28 50 15 58 28 88 18 75 54 61 67 50 91 39 67 25 54Z" fill={`url(#crest-${kind})`} stroke="#fff1b8" strokeWidth="2.5"/>
            <path d="M50 24 67 43 55 58 50 80 45 58 33 43Z" fill="#78350f"/>
            <path d="m51 40 26-4-16 17-10 4Z" fill="#f59e0b"/>
            <path d="m48 40-26-4 16 17 10 4Z" fill="#fcd34d"/>
            <circle cx="42" cy="47" r="3" fill="#0f172a"/><circle cx="58" cy="47" r="3" fill="#0f172a"/>
          </>
        ) : (
          <>
            <path d="M16 67 24 39 17 18 42 30 50 10 58 30 83 18 76 39 84 67 67 83 50 74 33 83Z" fill={`url(#crest-${kind})`} stroke="#e0f2fe" strokeWidth="2.5"/>
            <path d="M31 44 45 40 50 48 55 40 69 44 63 63 50 75 37 63Z" fill="#164e63"/>
            <path d="M37 50h6m14 0h6" stroke="#fff" strokeWidth="4" strokeLinecap="round"/>
            <path d="M42 64 50 69 58 64" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"/>
          </>
        )}
      </g>
    </svg>
  );
}

function FactionCrest({ kind, size }: { kind: string; size: number }) {
  const common = { width:size, height:size, viewBox:"0 0 100 100", fill:"none" as const };
  if (kind === 'faction-celestial') return <svg {...common} aria-label="Celestial crest">
    <defs><linearGradient id="celestial-metal" x1="10" y1="5" x2="90" y2="95"><stop stopColor="#fff"/><stop offset=".5" stopColor="#b9b8e8"/><stop offset="1" stopColor="#66658f"/></linearGradient></defs>
    <ellipse cx="50" cy="52" rx="38" ry="19" transform="rotate(-28 50 52)" stroke="url(#celestial-metal)" strokeWidth="7"/>
    <circle cx="50" cy="49" r="13" fill="#d8d6f5" stroke="#fff" strokeWidth="2"/><path d="M50 29 54 43 68 47 54 52 50 67 46 52 32 47 46 43Z" fill="#fff"/>
    <path d="m19 20 3 9 9 3-9 3-3 9-3-9-9-3 9-3Z M81 67l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill="#d9d7ff"/>
  </svg>;
  if (kind === 'faction-iron') return <svg {...common} aria-label="Iron coalition crest">
    <defs><linearGradient id="iron-metal" x1="15" y1="8" x2="85" y2="92"><stop stopColor="#f1f2f3"/><stop offset=".45" stopColor="#737b84"/><stop offset="1" stopColor="#242a30"/></linearGradient></defs>
    <path d="M50 5 88 19 83 62 50 94 17 62 12 19Z" fill="#171b20" stroke="#a94349" strokeWidth="5"/>
    <path d="M50 14 78 25 74 59 50 82 26 59 22 25Z" fill="url(#iron-metal)" stroke="#e2e5e8" strokeWidth="2"/>
    <path d="M34 38h32v12H34z M44 27h12v35H44z" fill="#262b31" stroke="#f1f5f9" strokeWidth="2"/><path d="m31 65 38-38" stroke="#a94349" strokeWidth="5"/>
  </svg>;
  if (kind === 'faction-star') return <svg {...common} aria-label="Syndicate star crest">
    <defs><linearGradient id="star-metal" x1="15" y1="5" x2="85" y2="95"><stop stopColor="#eaffff"/><stop offset=".5" stopColor="#67e6d8"/><stop offset="1" stopColor="#168c91"/></linearGradient></defs>
    <circle cx="50" cy="50" r="39" stroke="url(#star-metal)" strokeWidth="3"/><circle cx="50" cy="50" r="29" stroke="#b8fff5" strokeOpacity=".7" strokeWidth="1.5"/>
    <path d="m50 8 9 29 29 13-29 9-9 29-9-29-29-9 29-13Z" fill="url(#star-metal)" stroke="#eaffff" strokeWidth="2"/>
    <circle cx="50" cy="50" r="7" fill="#073c43" stroke="#eaffff" strokeWidth="2"/>
  </svg>;
  return <svg {...common} aria-label="Eternal vanguard crest">
    <defs><linearGradient id="vanguard-gold" x1="10" y1="5" x2="90" y2="95"><stop stopColor="#fff1bf"/><stop offset=".5" stopColor="#c69b51"/><stop offset="1" stopColor="#805321"/></linearGradient></defs>
    <path d="M48 17 22 10 31 37 12 51 38 55 47 80 50 91 53 80 62 55 88 51 69 37 78 10 52 17Z" fill="url(#vanguard-gold)" stroke="#fff0bd" strokeWidth="2"/>
    <path d="m50 18-7 24 7 37 7-37Z" fill="#6d263d" stroke="#fff1c9" strokeWidth="2"/><path d="m50 24-4 13 4 8 4-8Z" fill="#fff0bd"/>
    <path d="M17 32 34 43 42 52 28 49 14 43 M83 32 66 43 58 52 72 49 86 43" stroke="#fff0bd" strokeWidth="5" strokeLinecap="round"/>
  </svg>;
}

export default function AllianceFlagEmblem({ emblem, size = 24, animated = false, className }: Props) {
  const CrestIcon = CREST_ICONS[emblem];
  if (CrestIcon) return <span data-emblem={emblem} className={`flagCrestIcon ${className ?? ''}`}><span className="premiumHeraldicCrest"><CrestIcon size={size*0.68} strokeWidth={1.8}/></span></span>;
  if (emblem.startsWith('faction-')) return <span data-emblem={emblem} className={`flagCrestIcon ${className ?? ''}`}><FactionCrest kind={emblem} size={size}/></span>;
  const animal = ANIMAL_KIND[emblem];
  if (animal) return <span data-emblem={emblem} className={`flagCrestIcon ${className ?? ''}`}><AnimalCrest kind={animal} size={size} animated={animated} /></span>;
  const Icon = ICONS[emblem] ?? Sparkles;
  return <span className={`flagCrestIcon ${className ?? ''}`}><Icon size={size} strokeWidth={2.15} color="#f8fbff" /></span>;
}
