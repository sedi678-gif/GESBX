import { AllianceFlagConfig, AllianceFlagPattern, AllianceFlagShape } from './types';

export const DEFAULT_ALLIANCE_FLAG: AllianceFlagConfig = {
  backgroundColor: '#075985',
  accentColor: '#22d3ee',
  thirdColor: '#a78bfa',
  emblem: '🐺',
  pattern: 'gradient',
  shape: 'rect',
};

export const FLAG_BG_PRESETS = [
  '#020617', '#082f49', '#075985', '#0369a1',
  '#1d4ed8', '#2563eb', '#4338ca', '#6d28d9',
  '#7e22ce', '#9d174d', '#0f766e', '#334155',
] as const;

export const FLAG_ACCENT_PRESETS = [
  '#22d3ee', '#38bdf8', '#60a5fa', '#93c5fd',
  '#818cf8', '#a78bfa', '#c084fc', '#e879f9',
  '#f0abfc', '#67e8f9', '#f8fafc', '#fb7185',
] as const;

export const FLAG_THIRD_PRESETS = [
  '#0f172a', '#0284c7', '#2563eb', '#4f46e5',
  '#7c3aed', '#c026d3', '#22d3ee', '#f0abfc',
] as const;

export const FLAG_EMBLEM_PRESETS = [
  '🐺', '🦅', '🐉', '🦁', '🦊', '🐻', '🦂', '🐗',
  '⚔️', '🛡️', '🏰', '👑', '🔱', '🏹', '🪓', '☠️',
  '🔥', '❄️', '⚡', '🌙', '☀️', '⭐', '💎', '🔮',
  '🌹', '🌲', '🌊', '🏔️', '⚜️', '🎯', '🧿', '💀',
] as const;

export const FLAG_PATTERN_OPTIONS: { id: AllianceFlagPattern; label: string }[] = [
  { id: 'solid', label: 'Sadə' },
  { id: 'split-h', label: 'İki hissə' },
  { id: 'split-v', label: 'Şaquli' },
  { id: 'stripes-h', label: 'Zolaqlar' },
  { id: 'stripes-v', label: 'Sütunlar' },
  { id: 'tricolor-h', label: 'Üç zolaq' },
  { id: 'tricolor-v', label: 'Üç sütun' },
  { id: 'diagonal', label: 'Diaqonal' },
  { id: 'cross', label: 'Xaç' },
  { id: 'saltire', label: 'Çarpaz' },
  { id: 'chevron', label: 'Ox ucu' },
  { id: 'canton', label: 'Kanton' },
  { id: 'border', label: 'Haşiyə' },
  { id: 'checkered', label: 'Şahmat' },
  { id: 'sunburst', label: 'Günəş' },
  { id: 'gradient', label: 'Qradient' },
  { id: 'triangle', label: 'Üçbucaq' },
  { id: 'fess', label: 'Kəmər' },
  { id: 'pale', label: 'Mərkəzi zolaq' },
];

export const FLAG_SHAPE_OPTIONS: { id: AllianceFlagShape; label: string }[] = [
  { id: 'rect', label: 'Klassik' },
  { id: 'swallowtail', label: 'Quyruqlu' },
  { id: 'banner', label: 'Banner' },
  { id: 'shield', label: 'Qalxan' },
];

const PATTERN_IDS = new Set(FLAG_PATTERN_OPTIONS.map((p) => p.id));
const SHAPE_IDS = new Set(FLAG_SHAPE_OPTIONS.map((s) => s.id));

export function normalizeAllianceFlag(flag?: Partial<AllianceFlagConfig> | null): AllianceFlagConfig {
  const pattern = flag?.pattern && PATTERN_IDS.has(flag.pattern) ? flag.pattern : DEFAULT_ALLIANCE_FLAG.pattern;
  const shape = flag?.shape && SHAPE_IDS.has(flag.shape) ? flag.shape : DEFAULT_ALLIANCE_FLAG.shape;

  const isLegacyStarterPalette = flag?.backgroundColor?.toLowerCase() === '#7f1d1d'
    && flag?.accentColor?.toLowerCase() === '#fbbf24'
    && (flag?.thirdColor || '#f8fafc').toLowerCase() === '#f8fafc'
    && (!flag?.emblem || flag.emblem === '🦁');

  const normalized: AllianceFlagConfig = {
    backgroundColor: isLegacyStarterPalette ? DEFAULT_ALLIANCE_FLAG.backgroundColor : (flag?.backgroundColor || DEFAULT_ALLIANCE_FLAG.backgroundColor),
    accentColor: isLegacyStarterPalette ? DEFAULT_ALLIANCE_FLAG.accentColor : (flag?.accentColor || DEFAULT_ALLIANCE_FLAG.accentColor),
    thirdColor: isLegacyStarterPalette ? DEFAULT_ALLIANCE_FLAG.thirdColor : (flag?.thirdColor || DEFAULT_ALLIANCE_FLAG.thirdColor),
    emblem: isLegacyStarterPalette ? DEFAULT_ALLIANCE_FLAG.emblem : (flag?.emblem || DEFAULT_ALLIANCE_FLAG.emblem),
    pattern: isLegacyStarterPalette ? DEFAULT_ALLIANCE_FLAG.pattern : pattern,
    shape,
    imageOffsetX: Math.max(-100, Math.min(100, Number.isFinite(flag?.imageOffsetX) ? Number(flag?.imageOffsetX) : 0)),
    imageOffsetY: Math.max(-100, Math.min(100, Number.isFinite(flag?.imageOffsetY) ? Number(flag?.imageOffsetY) : 0)),
    imageScale: Math.max(100, Math.min(220, Number.isFinite(flag?.imageScale) ? Number(flag?.imageScale) : 100)),
    imageTint: ['none', 'gold', 'ice', 'violet', 'crimson'].includes(String(flag?.imageTint)) ? flag!.imageTint! : 'none',
    imageFrame: ['none', 'gold', 'silver', 'obsidian'].includes(String(flag?.imageFrame)) ? flag!.imageFrame! : 'gold',
  };

  // Only persist shareable HTTPS URLs. Legacy data:/blob: previews are local-only and
  // are replaced by a real Firebase Storage URL when a new image is uploaded.
  if (typeof flag?.imageUrl === 'string' && /^https?:\/\/[^\s]+$/i.test(flag.imageUrl.trim())) {
    normalized.imageUrl = flag.imageUrl.trim();
    if (typeof flag.imageUpdatedAt === 'number') normalized.imageUpdatedAt = flag.imageUpdatedAt;
  }
  return normalized;
}
