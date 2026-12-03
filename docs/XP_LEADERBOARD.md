# GESBX XP leaderboard

## Implemented rules

- The first 10 successfully published posts award 450 XP each (4,500 XP maximum per profile). The server records one reward per post ID, so retries cannot duplicate it. Posts 11+ award 0 XP.
- Reel view rewards currently remain 1 XP per valid completed view, with a separate daily view-reward cap of 500 XP; the requested first-500-view tier schedule is not yet implemented.
- Solo random 1v1 awards 50 XP for a win, 10 XP for a loss, and 20 XP for a draw, with a separate daily battle cap of 100 XP.
- A referral qualifies when the invited player reaches 6,500 XP; the inviter receives 1,000 XP once.
- XP mode is enabled when `players/{playerId}.proPanelActive` is `false`. The profile toggle stores the inverse value.

## Leaderboards

- The player ranking shown in the app is daily XP earned, stored in `xp_leaderboard_daily/{Baku-day}/entries/{playerId}`.
- XP ranking is written from the server-side XP ledger, only for positive XP awards.
- The alliance weekly ranking remains on its existing battle-score calculation.
- The existing `leaderboard_daily` battle-score board remains separate so game-ad payout weights are not silently changed.

## Not included

- XP for likes received/given and comments is not enabled because their exact reward amounts and caps have not been confirmed from the user's instructions.
- The requested first-500-view tier schedule (1–100: 10 XP/view; 101–200: 9; 201–300: 8; 301–400: 7; 401–500: 6; 501+: 0) still needs to replace the legacy 1-XP-per-view daily-cap logic. The tier schedule totals 4,000 XP.
