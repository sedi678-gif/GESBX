"use client";

import React, { useId } from 'react';
import {
  Axe, Castle, CircleDot, Crown, Flame, Gem, Mountain, Moon, Rose, Orbit, Hand, Sword, PawPrint, Bird, ShieldCheck,
  Shield, Skull, Snowflake, Sparkles, Star, Sun, Swords, Target, Trees,
  Waves, Zap, Compass, Flower2, TreePine, Anchor, Trophy,
} from 'lucide-react';

type Props = { emblem: string; size?: number; animated?: boolean; className?: string };

const CREST_ANIMALS: Record<string,string> = {
  'crest-lion':'lion','crest-wolf':'wolf','crest-eagle':'eagle','crest-dragon':'dragon','crest-scorpion':'scorpion'
};

function PremiumCrest({ emblem, size, animated }: { emblem:string; size:number; animated:boolean }) {
  const uid=useId().replace(/:/g,'');
  const animal=CREST_ANIMALS[emblem];
  if (animal && animal !== 'scorpion') return <AnimalCrest kind={animal} size={size} animated={animated}/>;
  const gold = emblem==='crest-lion'||emblem==='crest-crown'||emblem==='crest-phoenix'||emblem==='crest-fleur'||emblem==='crest-scorpion';
  const main = gold ? '#f5c86c' : emblem==='crest-celestial' ? '#d7d4ff' : emblem==='crest-compass' ? '#8cf3ee' : '#d8e5f3';
  const dark = gold ? '#70451c' : emblem==='crest-iron' ? '#252b34' : '#17304a';
  return <svg width={size} height={size} viewBox="0 0 120 120" fill="none" role="img" aria-label={emblem}>
    <defs>
      <linearGradient id={`metal-${uid}`} x1="18" y1="8" x2="100" y2="112"><stop stopColor="#fff8d9"/><stop offset=".28" stopColor={main}/><stop offset=".68" stopColor={dark}/><stop offset="1" stopColor={main}/></linearGradient>
      <linearGradient id={`silver-${uid}`} x1="10" y1="10" x2="105" y2="110"><stop stopColor="#fff"/><stop offset=".45" stopColor="#9fb4c9"/><stop offset="1" stopColor="#354b64"/></linearGradient>
      <filter id={`shadow-${uid}`} x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="4" stdDeviation="3" floodColor="#020617" floodOpacity=".8"/></filter>
    </defs>
    <g filter={`url(#shadow-${uid})`} strokeLinejoin="round">
      <path d="M60 5 103 21 98 75 60 111 22 75 17 21Z" fill="#0b1729" stroke={`url(#metal-${uid})`} strokeWidth="5"/>
      <path d="M60 13 95 26 91 70 60 100 29 70 25 26Z" fill="#14243a" stroke="#ffffff65" strokeWidth="1.5"/>
      {emblem==='crest-celestial' ? <g><ellipse cx="60" cy="58" rx="37" ry="17" transform="rotate(-28 60 58)" stroke={`url(#silver-${uid})`} strokeWidth="8"/><circle cx="60" cy="55" r="14" fill={`url(#metal-${uid})`} stroke="#fff" strokeWidth="2"/><path d="m60 32 6 17 17 6-17 6-6 17-6-17-17-6 17-6Z" fill="#fff"/><path d="m28 24 3 9 9 3-9 3-3 9-3-9-9-3 9-3Z M91 75l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill={main}/></g>
      : emblem==='crest-fist' ? <g><path d="M37 76 32 56q-2-8 5-10 5-2 8 5l-1-18q0-8 7-8 7 0 7 8v15-20q0-8 7-8 7 0 7 8v21l3-12q2-7 9-5 6 2 4 9l-6 29q-3 16-19 18H52Q40 94 37 76Z" fill={`url(#metal-${uid})`} stroke="#fff0c2" strokeWidth="3"/><path d="M43 58h10m3-4h10m4 4h9" stroke={dark} strokeWidth="4" strokeLinecap="round"/><path d="m34 82 12 4m40-4-12 5" stroke="#fff" strokeWidth="2"/></g>
      : emblem==='crest-compass' ? <g><circle cx="60" cy="58" r="34" stroke={`url(#metal-${uid})`} strokeWidth="5"/><circle cx="60" cy="58" r="24" stroke="#e8ffff" strokeWidth="1.5"/><path d="m60 22 9 27 27 9-27 9-9 27-9-27-27-9 27-9Z" fill={`url(#metal-${uid})`} stroke="#fff" strokeWidth="2"/><path d="m60 40 7 18-7 18-7-18Z" fill="#fff"/><circle cx="60" cy="58" r="5" fill="#0d2639" stroke="#fff" strokeWidth="2"/></g>
      : emblem==='crest-winged-sword' || emblem==='crest-crossed-swords' ? <g><path d="m60 20 7 13-3 42-4 13-4-13-3-42Z" fill={`url(#silver-${uid})`} stroke="#fff" strokeWidth="2"/><path d="m44 44 32 0m-27-5-8 11m40-11 8 11" stroke={main} strokeWidth="6" strokeLinecap="round"/><path d="m60 20 0-9m-8 77 8 12 8-12" stroke={main} strokeWidth="3"/>{emblem==='crest-crossed-swords'&&<path d="m33 32 54 56m0-56L33 88" stroke={`url(#silver-${uid})`} strokeWidth="7" strokeLinecap="round"/>}<path d="M20 56q18-17 33-10L40 60 20 56Zm80 0Q82 39 67 46l13 14 20-4Z" fill={`url(#metal-${uid})`} stroke="#fff" strokeWidth="2"/></g>
      : emblem==='crest-crown' ? <g><path d="m27 43 22 16 11-31 11 31 22-16-7 43H34Z" fill={`url(#metal-${uid})`} stroke="#fff0bd" strokeWidth="3"/><path d="M33 87h54v8H33Z" fill={main}/>{[27,49,60,71,93].map((x,i)=><circle key={i} cx={x} cy={i===2?27:43} r="5" fill="#fff2c5" stroke={dark} strokeWidth="1.5"/>)}<path d="M39 71h42" stroke="#fff4d0" strokeWidth="3"/></g>
      : emblem==='crest-tower' ? <g><path d="M36 91V39h48v52Z" fill={`url(#silver-${uid})`} stroke="#fff" strokeWidth="2"/><path d="M29 42V25h18v17m26 0V25h18v17M24 25l14-13 14 13m20 0 14-13 14 13" fill={`url(#metal-${uid})`} stroke="#fff0c2" strokeWidth="2"/><path d="M52 91V65q8-14 16 0v26" fill="#0b1729" stroke={main} strokeWidth="3"/><path d="M30 51h60M30 61h60" stroke="#fff" strokeOpacity=".55" strokeWidth="2"/></g>
      : emblem==='crest-trident' ? <g><path d="M60 26v70" stroke={`url(#silver-${uid})`} strokeWidth="8" strokeLinecap="round"/><path d="M60 26q-19 0-20-17-12 18 10 34m10-17q19 0 20-17 12 18-10 34" stroke={`url(#metal-${uid})`} strokeWidth="7" strokeLinecap="round"/><path d="M60 8v26" stroke="#fff" strokeWidth="3"/><path d="m43 92 17 13 17-13" stroke={main} strokeWidth="5" fill="none"/></g>
      : emblem==='crest-phoenix' ? <g><path d="M60 96Q20 76 29 40l18 14Q37 23 60 11q23 12 13 43l18-14q9 36-31 56Z" fill={`url(#metal-${uid})`} stroke="#fff0c2" strokeWidth="2.5"/><path d="M60 87Q47 62 60 37q13 25 0 50Z" fill="#fff1c2"/><path d="M43 54 20 37l25 7m32 10 23-17-25 7" stroke={main} strokeWidth="5" strokeLinecap="round"/><path d="m50 94-10 13m30-13 10 13" stroke="#fff0c2" strokeWidth="3"/></g>
      : emblem==='crest-scorpion' ? <g><path d="M42 71q-9-16 4-26 14-10 28 2 10 10 1 24l-15 8-18-8Z" fill={`url(#metal-${uid})`} stroke="#fff0c2" strokeWidth="3"/><path d="M44 65 26 58 18 43 26 31 38 35 31 44 38 53m39 15 16 4 8-13-7-13-12 5 7 8-7 6" stroke={main} strokeWidth="6" strokeLinecap="round"/><path d="M60 48q-7-18 6-27 12-8 5-16 22 13 4 30" stroke={`url(#metal-${uid})`} strokeWidth="7" strokeLinecap="round"/><path d="M48 75 35 91m30-12 12 14" stroke={main} strokeWidth="5" strokeLinecap="round"/></g>
      : <g><path d="M60 16 70 40 94 50 70 60 60 88 50 60 26 50 50 40Z" fill={`url(#metal-${uid})`} stroke="#fff0c2" strokeWidth="2"/><path d="M60 26 64 46 84 50 64 54 60 76 56 54 36 50 56 46Z" fill="#fff4d0"/><path d="M35 79q25 18 50 0" stroke={main} strokeWidth="5" strokeLinecap="round"/></g>}
      <path d="M60 8 60 2M60 118v-7" stroke="#fff0c2" strokeWidth="2"/>
    </g>
  </svg>;
}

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
  if (emblem.startsWith('crest-')) return <span data-emblem={emblem} className={`flagCrestIcon ${className ?? ''}`}><PremiumCrest emblem={emblem} size={size} animated={animated}/></span>;
  if (emblem.startsWith('faction-')) return <span data-emblem={emblem} className={`flagCrestIcon ${className ?? ''}`}><FactionCrest kind={emblem} size={size}/></span>;
  const animal = ANIMAL_KIND[emblem];
  if (animal) return <span data-emblem={emblem} className={`flagCrestIcon ${className ?? ''}`}><AnimalCrest kind={animal} size={size} animated={animated} /></span>;
  const Icon = ICONS[emblem] ?? Sparkles;
  return <span className={`flagCrestIcon ${className ?? ''}`}><Icon size={size} strokeWidth={2.15} color="#f8fbff" /></span>;
}
