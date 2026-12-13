import { AllianceFlagConfig, AllianceFlagPattern, AllianceFlagShape } from './types';

export const DEFAULT_ALLIANCE_FLAG: AllianceFlagConfig = {
  backgroundColor: '#312e81',
  accentColor: '#8b5cf6',
  thirdColor: '#38bdf8',
  emblem: '🐺',
  pattern: 'gradient',
  shape: 'rect',
};

export const FLAG_BG_PRESETS = [
  '#111827', '#172554', '#1e3a8a', '#1d4ed8',
  '#312e81', '#4338ca', '#4c1d95', '#581c87',
  '#701a75', '#0f172a', '#164e63', '#334155',
] as const;

export const FLAG_ACCENT_PRESETS = [
  '#38bdf8', '#60a5fa', '#818cf8', '#8b5cf6',
  '#a78bfa', '#c084fc', '#d8b4fe', '#22d3ee',
  '#67e8f9', '#e0e7ff', '#f8fafc', '#f472b6',
] as const;

export const FLAG_THIRD_PRESETS = [
  '#0f172a', '#1e40af', '#4f46e5', '#7c3aed',
  '#a855f7', '#0ea5e9', '#22d3ee', '#e0e7ff',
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
  };

  // Only persist shareable HTTPS URLs. Legacy data:/blob: previews are local-only and
  // are replaced by a real Firebase Storage URL when a new image is uploaded.
  if (typeof flag?.imageUrl === 'string' && /^https?:\\/\\/[^\\s]+$/i.test(flag.imageUrl.trim())) {
    normalized.imageUrl = flag.imageUrl.trim();
    if (typeof flag.imageUpdatedAt === 'number') normalized.imageUpdatedAt = flag.imageUpdatedAt;
  }
  return normalized;
}
