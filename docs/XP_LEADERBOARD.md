# GESBX XP system

The authoritative XP specification is [XP_ENGINE.md](./XP_ENGINE.md). This file summarizes the current product rules and replaces the previous 6,000-referral / 10–6-view reward schedule.

## XP earning

- Posts: 450 XP for each of the first 10 successfully published eligible posts in a Baku day. Images, videos, Shorts, and Reels share the same daily post cap. Post expiration does not reverse earned XP.
- Views: one shared daily counter for images, videos, Shorts, and Reels. Views 1–500 earn 5 XP each; views 501–800 earn 0.1 XP each; view 801 onward earns 0 XP. The counter resets on the next Baku day.
- Referral: the invited user must earn 8,000 cumulative lifetime XP. The inviter then receives 1,000 XP once. Current wallet balance is not the threshold source. If the inviter's XP mode is OFF when the threshold is reached, the reward remains pending until XP mode is enabled.
- Discover boost: 100 XP buys 10 seconds for standard users and 15 seconds for active VIP users.

## 1v1 battle

- Players select 5 cards from the 13-card collection; each selected card can be used up to 3 times.
- Each player has 35 energy. Card energy costs are deducted by the battle engine. Each move has a 10-second turn window.
- Each validated damage tick transfers up to the damage amount from the defender's current XP wallet to the attacker. The defender cannot lose more XP than their available balance.
- The player with the higher total damage wins. Equal damage is a draw; no extra round is started.
- XP mode OFF players may initiate a match, but they are excluded from opponent search. If either participant has XP mode OFF, the match creates no XP gain or loss.

## Rankings

- Individual daily ranking uses the Baku-day XP score and reflects 1v1 transfers in/out. Boost purchases do not reduce leaderboard score.
- Alliance weekly ranking adds members' positive XP earnings and subtracts 1v1 battle losses. The weekly period starts Monday in Baku time; a new week uses a new period key.
- Existing XP history/statistics continue to report earned XP, not wallet balance after spending. Daily, monthly, and lifetime statistics remain separate from spendable XP.
- Likes and comments have no configured XP reward in the current specification; do not invent one.

## Server and Firestore architecture

- The shared rule functions and constants live in `functions/src/xpEngine.js`.
- Firebase Cloud Functions process image-view events and validated 1v1 damage updates. Firebase callable functions handle boost purchases/options and referral operations.
- Existing trusted server API handlers process post publication and completed video-view sessions. They use the same XP Engine module and write to Firestore.
- The client only requests actions and displays server-owned values. It must not calculate rewards, update XP balances, or write XP ledger/ranking documents.
- Wallet, immutable ledger, lifetime earned/spent counters, daily ranking, view counters, and weekly alliance ranking are stored in Firestore.
- All XP operations must be transactional and idempotent. Never award twice for a repeated post, view, referral, battle tick, or purchase.
