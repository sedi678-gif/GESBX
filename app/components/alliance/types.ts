// components/alliance/types.ts
export interface MessageData {
  id: string;
  user: string;
  userId?: string;
  avatarUrl?: string;
  text: string;
  time: string;
  createdAt: number;
  allianceId?: string;
  kind?: 'system' | 'user';
}

export type ChatChannel = 'global' | 'alliance';

export type AllianceIconId = 'viking-01' | 'viking-02' | 'viking-03' | 'viking-04' | 'viking-05' | 'viking-06' | 'viking-07' | 'viking-08' | 'viking-09' | 'viking-10' | 'misir-01' | 'misir-02' | 'misir-03' | 'misir-04' | 'misir-05' | 'misir-06' | 'misir-07' | 'misir-08' | 'misir-09' | 'misir-10' | 'yunan-01' | 'yunan-02' | 'yunan-03' | 'yunan-04' | 'yunan-05' | 'yunan-06' | 'yunan-07' | 'yunan-08' | 'yunan-09' | 'yunan-10' | 'sparta-01' | 'sparta-02' | 'sparta-03' | 'sparta-04' | 'sparta-05' | 'sparta-06' | 'sparta-07' | 'sparta-08' | 'sparta-09' | 'sparta-10' | 'doyuscu-01' | 'doyuscu-02' | 'doyuscu-03' | 'doyuscu-04' | 'doyuscu-05' | 'doyuscu-06' | 'doyuscu-07' | 'doyuscu-08' | 'doyuscu-09' | 'doyuscu-10';

export interface AllianceData {
  id: string;
  name: string;
  /** İttifaqın profil ikonu; bayraq məlumatlarından ayrıdır. */
  iconId?: AllianceIconId;
  region: string;
  lat: number;
  lng: number;
  leaderId: string;
  leader: string;
  score: number;
  members: string[];
  /** Liderin döyüş başlatmaq səlahiyyəti verdiyi üzvlər. */
  assistantLeaderIds?: string[];
  createdAt: number;
  /** Qala binası səviyyəsi (1–6) */
  fortressLevel?: number;
  /** 5+ üzv eyni vaxtda onlayn olduqda yığılan millisaniyə */
  fortressQualifyingMs?: number;
  fortressLastTickAt?: number;
  fortressUpdatedAt?: number;
  fortressUpgradedAt?: number;
  fortressPurchasedAt?: number;
  previousName?: string;
  nameUpdatedAt?: number;
}

export type BattleCardId =
  | 'zombi'
  | 'yarasa'
  | 'duman'
  | 'mutant'
  | 'standing'
  | 'it';

export interface BattleCardsMap {
  zombi: number;
  yarasa: number;
  duman: number;
  mutant: number;
  standing: number;
  it: number;
}

export interface BattleCard {
  id: BattleCardId;
  name: string;
  count: number;
}

export interface ActiveShield {
  id: string;
  durationId: ShieldDurationId;
  name: string;
  expiresAt: number;
  protectsAgainst: DisasterType[];
  purchasedAt: number;
}

export type ShieldDurationId = '12h' | '1d' | '3d' | '7d';
export type DisasterType = 'earthquake' | 'tsunami' | 'fire';

export interface PlayerProfile {
  odId: string;
  displayName: string;
  avatarUrl?: string;
  allianceId: string | null;
  allianceName: string | null;
  isLeader: boolean;
  score: number;
  xp?: number;
  /** Oyun valyutası — manat (₼). Köhnə `coins` sahəsi migrate olunur. */
  manat: number;
  /** @deprecated Jeton — yalnız köhnə məlumat üçün */
  coins?: number;
  battleCards: BattleCardsMap;
  activeShields: ActiveShield[];
  cosmetics?: PlayerCosmetics;
  userPlan?: 'FREE' | 'PRO' | 'VIP_PRO';
  hasVipPass?: boolean;
  isVipLifetime?: boolean;
  proPanelActive?: boolean;
  creatorPanelExpiresAt?: number;
  adFreeUntil?: number;
  freeCreatorPanelClaimedAt?: number;
  walletActivatedAt?: number;
  updatedAt: number;
}

export interface AllianceWeeklyShop {
  weekId: string;
  cardPurchases: BattleCardsMap;
  updatedAt: number;
}

export interface HubStats {
  onlineCount: number;
  totalAlliances: number;
  totalPlayers: number;
}

/** Animasiyalı qala səhnəsi — mərkəzi beyin idarə edir */
export interface FortressHubState {
  level: number;
  markerUrl: string;
  onlineInAlliance: number;
  canManage: boolean;
  eligibilityProgressPct: number;
  nextLevelLabel: string | null;
}

export interface HubVisualState {
  sceneActive: boolean;
  animationsEnabled: boolean;
  allianceName: string;
  allianceLevel: number;
  fortressLevel: number;
  fortressMarkerUrl: string;
  hubOnline: boolean;
  dogCount: number;
  guardCount: number;
  workerCount: number;
}

export type VipTier = 'none' | 'gold' | 'platinum';

export interface EquippedCosmetics {
  frameId?: string;
  bannerId?: string;
  nameStyleId?: string;
  badgeId?: string;
}

export interface VipStatus {
  tier: VipTier;
  expiresAt: number;
}

export interface PlayerCosmetics {
  owned: string[];
  equipped: EquippedCosmetics;
  vip: VipStatus;
}

export const EMPTY_PLAYER_COSMETICS: PlayerCosmetics = {
  owned: [],
  equipped: {},
  vip: { tier: 'none', expiresAt: 0 },
};
