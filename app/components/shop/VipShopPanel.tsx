"use client";

import type { PlayerCosmetics } from "@/app/components/alliance/types";

interface VipShopPanelProps {
  userId: string;
  manat: number;
  cosmetics: PlayerCosmetics | undefined | null;
  avatarUrl?: string;
  displayName: string;
  onNotify: (text: string) => void;
  onSpend?: (amount: number) => void;
  onRefund?: (amount: number) => void;
}

/** VIP mağaza paneli hazırda boş saxlanılır. Qala paneli ayrıca işləyir. */
const VipShopPanel: React.FC<VipShopPanelProps> = () => {
  return null;
}

export default VipShopPanel;
