"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { listenServerClock } from '@/app/lib/battlePlay/battleServerClock';
import { listenAllianceXpLeaderboardEntries, listenXpLeaderboardEntries } from '@/app/lib/leaderboard/xpLeaderboardService';
import { PlayerProfile, AllianceData } from './types';
import { EMPTY_BATTLE_CARDS } from './battleCardsConfig';
import AllianceMapRoundBtn from './AllianceMapRoundBtn';
import AllianceMapSheet from './AllianceMapSheet';
import { IconMapCrown, IconMapRank, IconMapShield } from './AllianceMapIcons';
import { useAllianceBrain } from './AllianceBrainContext';
import styles from './alliance.module.css';
import AllianceLeaderboardShowcase from './AllianceLeaderboardShowcase';
import AllianceIconAvatar from './AllianceIconAvatar';

export interface RankRow {
  id: string;
  rank: number;
  name: string;
  score: number;
  subtitle?: string;
  allianceIconId?: AllianceData['iconId'];
}

interface RankTableContentProps {
  rows: RankRow[];
  userRankRow: RankRow | null;
  userRankLabel: string;
  emptyMessage?: string;
  scoreSuffix?: string;
  sheetMode?: boolean;
  onRowClick?: (row: RankRow) => void;
}

export function RankTableContent({
  rows,
  userRankRow,
  userRankLabel,
  emptyMessage = 'Hələ məlumat yoxdur.',
  scoreSuffix = 'xal',
  sheetMode = false,
  onRowClick,
}: RankTableContentProps) {
  const top100 = rows.slice(0, 100);

  return (
    <div className={`${styles.rankTableContent} ${sheetMode ? styles.rankTableContentSheet : ''}`}>
      <div className={styles.rankTableScroll}>
        {top100.length === 0 ? (
          <p className={styles.rankTableEmpty}>{emptyMessage}</p>
        ) : (
          top100.map((row) => (
            <div
              key={`${row.id}-${row.rank}`}
              className={`${styles.rankTableRow} ${row.rank <= 3 ? styles.rankTableRowTop : ''} ${userRankRow?.id === row.id ? styles.rankTableRowMe : ''} ${onRowClick ? styles.rankTableRowClickable : ''}`}
              role={onRowClick ? 'button' : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
            >
              <span className={styles.rankTableRank}>#{row.rank}</span>
              {row.allianceIconId ? <AllianceIconAvatar iconId={row.allianceIconId} size={38} /> : null}
              <div className={styles.rankTableInfo}>
                <span className={styles.rankTableName}>{row.name}</span>
                {row.subtitle && <span className={styles.rankTableSub}>{row.subtitle}</span>}
              </div>
              <span className={styles.rankTableScore}>{row.score} {scoreSuffix}</span>
            </div>
          ))
        )}
      </div>

      <div className={styles.rankTableFooter}>
        {userRankRow ? (
          <>
            <span className={styles.rankTableFooterLabel}>{userRankLabel}</span>
            <div className={`${styles.rankTableRow} ${styles.rankTableRowMe}`}>
              <span className={styles.rankTableRank}>#{userRankRow.rank}</span>
              {userRankRow.allianceIconId ? <AllianceIconAvatar iconId={userRankRow.allianceIconId} size={38} /> : null}
              <div className={styles.rankTableInfo}>
                <span className={styles.rankTableName}>{userRankRow.name}</span>
                {userRankRow.subtitle && (
                  <span className={styles.rankTableSub}>{userRankRow.subtitle}</span>
                )}
              </div>
              <span className={styles.rankTableScore}>{userRankRow.score} {scoreSuffix}</span>
            </div>
          </>
        ) : (
          <p className={styles.rankTableFooterEmpty}>{userRankLabel}</p>
        )}
      </div>
    </div>
  );
}

interface CollapsibleRankTableProps {
  title: string;
  icon: React.ReactNode;
  shortLabel?: string;
  rows: RankRow[];
  userRankRow: RankRow | null;
  userRankLabel: string;
  emptyMessage?: string;
  scoreSuffix?: string;
  defaultOpen?: boolean;
  variant?: 'inline' | 'sheet';
  onRowClick?: (row: RankRow) => void;
}

function CollapsibleRankTable({
  title,
  icon,
  shortLabel,
  rows,
  userRankRow,
  userRankLabel,
  emptyMessage = 'Hələ məlumat yoxdur.',
  scoreSuffix = 'xal',
  defaultOpen = false,
  variant = 'inline',
  onRowClick,
}: CollapsibleRankTableProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [sheetOpen, setSheetOpen] = useState(false);

  if (variant === 'sheet') {
    return (
      <>
        <AllianceMapRoundBtn
          icon={icon}
          label={shortLabel ?? title}
          onClick={() => setSheetOpen(true)}
          active={sheetOpen}
        />
        <AllianceMapSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title={title}
          icon={icon}
        >
          <RankTableContent
            rows={rows}
            userRankRow={userRankRow}
            userRankLabel={userRankLabel}
            emptyMessage={emptyMessage}
            scoreSuffix={scoreSuffix}
            sheetMode
            onRowClick={onRowClick}
          />
        </AllianceMapSheet>
      </>
    );
  }

  return (
    <div className={`${styles.rankTable} ${styles.glass} ${open ? styles.rankTableOpen : ''}`}>
      <button
        type="button"
        className={styles.rankTableToggle}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span>{icon} {title}</span>
        <span className={styles.rankTableChevron}>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <RankTableContent
          rows={rows}
          userRankRow={userRankRow}
          userRankLabel={userRankLabel}
          emptyMessage={emptyMessage}
          scoreSuffix={scoreSuffix}
          onRowClick={onRowClick}
        />
      )}
    </div>
  );
}

interface AllianceRankTablesProps {
  alliances: AllianceData[];
  players: PlayerProfile[];
  currentUserId: string;
  currentUserName: string;
  activeAlliance: AllianceData | null;
  sections?: ('leaders' | 'alliances')[];
  stackClassName?: string;
  defaultOpen?: boolean;
  allianceTitle?: string;
  variant?: 'inline' | 'sheet';
  allianceShortLabel?: string;
}

export default function AllianceRankTables({
  alliances,
  players,
  currentUserId,
  currentUserName,
  activeAlliance,
  sections = ['leaders', 'alliances'],
  stackClassName,
  defaultOpen = false,
  allianceTitle = 'İttifaqlar cədvəli',
  variant = 'inline',
  allianceShortLabel = 'Reytinq',
}: AllianceRankTablesProps) {
  const { notifyAllianceInfoViewed } = useAllianceBrain();
  const { leaderRows, allianceRows, userLeaderRank, userAllianceRank } = useMemo(() => {
    const sortedAlliances = [...alliances].sort((a, b) => (b.score || 0) - (a.score || 0));

    const allianceRows: RankRow[] = sortedAlliances.map((item, index) => ({
      id: item.id,
      rank: index + 1,
      name: item.name,
      score: item.score || 50,
      subtitle: `📍 ${item.region} · ${item.members?.length || 0} üzv`,
    }));

    // Liderlər: Firebase players kolleksiyasından (mərkəzi beyin)
    let leaderSource: PlayerProfile[] = players
      .filter((p) => p.isLeader && p.score > 0)
      .sort((a, b) => b.score - a.score);

    if (leaderSource.length === 0) {
      leaderSource = sortedAlliances.map((item) => ({
        odId: item.leaderId,
        displayName: item.leader,
        allianceId: item.id,
        allianceName: item.name,
        isLeader: true,
        score: item.score || 50,
        manat: 0,
        battleCards: { ...EMPTY_BATTLE_CARDS },
        activeShields: [],
        updatedAt: 0,
      }));
    }

    const leaderRows: RankRow[] = leaderSource.slice(0, 100).map((p, index) => ({
      id: p.odId,
      rank: index + 1,
      name: p.displayName,
      score: p.score,
      subtitle: p.allianceName ? `🛡️ ${p.allianceName}` : undefined,
      allianceIconId: alliances.find((item) => item.id === p.allianceId)?.iconId,
    }));

    let userAllianceRank: RankRow | null = null;
    if (activeAlliance) {
      userAllianceRank = allianceRows.find((r) => r.id === activeAlliance.id) ?? null;
    }

    let userLeaderRank: RankRow | null = null;
    userLeaderRank = leaderRows.find((r) => r.id === currentUserId) ?? null;

    return { leaderRows, allianceRows, userLeaderRank, userAllianceRank };
  }, [alliances, players, activeAlliance, currentUserId]);

  if (variant === 'sheet') {
    return (
      <>
        {sections.includes('leaders') && (
          <CollapsibleRankTable
            title="Liderlər cədvəli"
            icon={<IconMapCrown />}
            shortLabel="Lider"
            rows={leaderRows}
            userRankRow={userLeaderRank}
            userRankLabel={
              userLeaderRank
                ? 'Sizin lider sıranız'
                : `${currentUserName} — hələ lider sırasında deyilsiniz`
            }
            emptyMessage="Hələ heç bir lider yoxdur."
            defaultOpen={defaultOpen}
            variant={variant}
          />
        )}
        {sections.includes('alliances') && (
          <CollapsibleRankTable
            title={allianceTitle}
            icon={<IconMapShield />}
            shortLabel={allianceShortLabel}
            rows={allianceRows}
            userRankRow={userAllianceRank}
            userRankLabel={
              userAllianceRank
                ? 'Sizin ittifaq sıranız'
                : 'Hələ heç bir ittifaqda deyilsiniz'
            }
            emptyMessage="Hələ heç bir ittifaq yoxdur."
            defaultOpen={defaultOpen}
            variant={variant}
          />
        )}
      </>
    );
  }

  const stackClass = stackClassName ?? styles.leftRankStack;

  return (
    <div className={stackClass}>
      {sections.includes('leaders') && (
        <CollapsibleRankTable
          title="Liderlər cədvəli"
          icon={<IconMapCrown />}
          shortLabel="Lider"
          rows={leaderRows}
          userRankRow={userLeaderRank}
          userRankLabel={
            userLeaderRank
              ? 'Sizin lider sıranız'
              : `${currentUserName} — hələ lider sırasında deyilsiniz`
          }
          emptyMessage="Hələ heç bir lider yoxdur."
          defaultOpen={defaultOpen}
          variant={variant}
        />
      )}
      {sections.includes('alliances') && (
        <CollapsibleRankTable
          title={allianceTitle}
          icon={<IconMapShield />}
          shortLabel={allianceShortLabel}
          rows={allianceRows}
          userRankRow={userAllianceRank}
          userRankLabel={
            userAllianceRank
              ? 'Sizin ittifaq sıranız'
              : 'Hələ heç bir ittifaqda deyilsiniz'
          }
          emptyMessage="Hələ heç bir ittifaq yoxdur."
          defaultOpen={defaultOpen}
          variant={variant}
          onRowClick={(row) => {
            const alliance = alliances.find((item) => item.id === row.id);
            if (alliance) notifyAllianceInfoViewed(alliance);
          }}
        />
      )}
    </div>
  );
}

interface AlliancePlayerRankTableProps {
  players?: PlayerProfile[];
  currentUserId: string;
  currentUserName: string;
  defaultOpen?: boolean;
  variant?: 'inline' | 'sheet';
}

export function useServerLeaderboards() {
  const [attempt, setAttempt] = useState(0);
  const [timeoutAttempt, setTimeoutAttempt] = useState(-1);
  const [period, setPeriod] = useState<{ dayKey: string; weekKey: string } | null>(null);
  type Snapshot<T> = { key: string; rows: T[]; status: 'ready' | 'error' };
  type AllianceRow = { id: string; rank: number; name: string; score: number; activeUsers?: number };
  const [daily, setDaily] = useState<Snapshot<RankRow> | null>(null);
  const [weekly, setWeekly] = useState<Snapshot<AllianceRow> | null>(null);
  const dailyCurrent = daily?.key === period?.dayKey ? daily : null;
  const weeklyCurrent = weekly?.key === period?.weekKey ? weekly : null;

  useEffect(() => {
    const timer = setTimeout(() => setTimeoutAttempt(attempt), 12000);
    const stop = listenServerClock(now => {
      if (!now) return;
      const date = new Date(now + 4 * 60 * 60 * 1000);
      const dayKey = date.toISOString().slice(0, 10);
      date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
      const weekKey = date.toISOString().slice(0, 10);
      setPeriod(previous => previous?.dayKey === dayKey && previous?.weekKey === weekKey ? previous : { dayKey, weekKey });
    });
    return () => { clearTimeout(timer); stop(); };
  }, [attempt]);

  useEffect(() => {
    if (!period?.dayKey) return;
    const key = period.dayKey;
    return listenXpLeaderboardEntries(key, rows => setDaily({ key, rows, status: 'ready' }), () => setDaily({ key, rows: [], status: 'error' }));
  }, [period?.dayKey, attempt]);

  useEffect(() => {
    if (!period?.weekKey) return;
    const key = period.weekKey;
    return listenAllianceXpLeaderboardEntries(key, rows => setWeekly({ key, rows, status: 'ready' }), () => setWeekly({ key, rows: [], status: 'error' }));
  }, [period?.weekKey, attempt]);

  const waiting = timeoutAttempt === attempt ? 'error' as const : 'loading' as const;
  const retry = () => {
    setDaily(value => value?.status === 'error' ? null : value);
    setWeekly(value => value?.status === 'error' ? null : value);
    setAttempt(value => value + 1);
  };
  return { period, xpPlayers: dailyCurrent?.rows ?? [], xpAlliances: weeklyCurrent?.rows ?? [],
    dailyStatus: dailyCurrent?.status ?? waiting, weeklyStatus: weeklyCurrent?.status ?? waiting, retry };
}

type Board = ReturnType<typeof useServerLeaderboards>;
export function AllianceRankingBoard() {
  const board = useServerLeaderboards();
  return <BoardView board={board} />;
}

function BoardView({board, onLocate}: {board: Board; onLocate?: (id: string) => void}) {
  const { period, xpPlayers, xpAlliances, dailyStatus, weeklyStatus, retry } = board;
  return (
    <AllianceLeaderboardShowcase
      weekly={{ rows: xpAlliances }}
      xpPlayers={xpPlayers}
      weekKey={period?.weekKey}
      dayKey={period?.dayKey}
      sheetMode={!!onLocate}
      onLocate={onLocate}
      retry={retry}
      dailyStatus={dailyStatus}
      weeklyStatus={weeklyStatus}
    />
  );
}

export function AllianceCombinedRankButton({board, onLocate}: {board: Board; onLocate: (id: string) => void}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <AllianceMapRoundBtn
        icon={<IconMapRank />}
        label="Reytinq"
        title="Reytinq"
        onClick={() => setOpen(true)}
        active={open}
      />
      <AllianceMapSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Reytinq"
        icon={<IconMapRank />}
        wide
      >
        <BoardView board={board} onLocate={id => { setOpen(false); onLocate(id); }} />
      </AllianceMapSheet>
    </>
  );
}

export function AlliancePlayerRankTable({
  currentUserId,
  currentUserName,
  defaultOpen = false,
  variant = 'inline',
}: AlliancePlayerRankTableProps) {
  const { xpPlayers } = useServerLeaderboards();
  const playerRows = xpPlayers;
  const userPlayerRank = playerRows.find((row) => row.id === currentUserId) ?? null;

  return (
    <CollapsibleRankTable
      title="İstifadəçilər XP reytinqi"
      icon={<IconMapRank />}
      shortLabel="Oyunçu"
      rows={playerRows}
      userRankRow={userPlayerRank}
      userRankLabel={
        userPlayerRank
          ? 'Sizin oyunçu sıranız'
          : `${currentUserName} — hələ reytinq cədvəlində deyilsiniz`
      }
      emptyMessage="Bu gün hələ XP qazanan oyunçu yoxdur."
      scoreSuffix="XP"
      defaultOpen={defaultOpen}
      variant={variant}
    />
  );
}
