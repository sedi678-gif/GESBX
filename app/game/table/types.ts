export interface GameTableProps {
  open: boolean;
  onClose: () => void;
  matchId?: string | null;
  playerId?: string | null;
  /** Spectator's own alliance; grants voice only in that alliance's match room. */
  allianceId?: string | null;
  /** Selected fighter whose alliance voice room the spectator joins. */
  voiceOwnerPlayerId?: string | null;
  viewerName?: string | null;
}
