# GESBX XP leaderboard

## Implemented rules

- A valid reel view awards 1 XP, with a separate daily view-reward cap of 500 XP.
- Solo random 1v1 awards 50 XP for a win, 10 XP for a loss, and 20 XP for a draw, with a separate daily battle cap of 100 XP.
- A referral qualifies when the invited player reaches 6,500 XP; the inviter receives 1,000 XP once.
- XP mode is enabled when `players/{playerId}.proPanelActive` is `false`. The profile toggle stores the inverse value.

## Leaderboards

- The player ranking shown in the app is daily XP earned, stored in `xp_leaderboard_daily/{Baku-day}/entries/{playerId}`.
- XP ranking is written from the server-side XP ledger, only for positive XP awards.
- The alliance weekly ranking remains on its existing battle-score calculation.
- The existing `leaderboard_daily` battle-score board remains separate so game-ad payout weights are not silently changed.

## Not included

Post/share XP has no confirmed reward amount or daily limit in the existing implementation, so no speculative post reward is issued.
