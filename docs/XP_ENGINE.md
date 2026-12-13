# Unified XP Engine

This document is the source-of-truth specification for XP behavior. All reward eligibility, calculations, wallet mutations, daily limits, referral thresholds, battle transfers, and ranking aggregates must be enforced by trusted Firebase/Firestore server code. The client may request actions and display server-returned values; it must not calculate or award XP.

## Product rules

- Post creation: 450 XP for each of the first 10 eligible posts in a Baku day. Images, videos, Shorts, and Reels use the same reward. Expiring/deleting a post never reverses an already-earned reward.
- Views: one shared per-user daily counter across image and video post views plus verified Shorts/Reels sessions. Views 1–500 award 5 XP each; views 501–800 award 0.1 XP each; views 801+ award 0 XP. Counter period uses Asia/Baku day keys.
- Referral: the referred player's cumulative lifetime XP earned must reach 8,000 before the inviter receives 1,000 XP. Use cumulative earned XP, not the current spendable balance. Award at most once. If the inviter has XP/social mode disabled at threshold time, keep the reward pending until XP mode is enabled.
- 1v1: each validated damage tick transfers up to the damage amount from the defender's current XP balance to the attacker. The transfer is capped by the defender's available balance. Equal damage ends as a draw without another round. XP-disabled players may initiate a match but are excluded from opponent selection; while either participant has XP disabled, no XP transfer occurs.
- Discover boost: 100 XP buys 10 seconds for a standard account or 15 seconds for an active VIP account. Spending XP reduces the wallet but does not reduce earned-XP leaderboard totals or alliance contribution.
- Alliance weekly XP: positive XP earnings add to the member's alliance weekly score; 1v1 battle losses subtract the transferred amount. Weekly keys use Baku time and start on Monday.
- XP/social mode OFF: social features remain available; no XP is earned or lost. The player can initiate 1v1 but cannot be selected as an opponent.

## Server data model

- `players/{playerId}.xp`: spendable wallet balance.
- `players/{playerId}.lifetimeXpEarned`: cumulative positive XP earned; referral threshold source.
- `players/{playerId}.lifetimeXpSpent`: cumulative XP spent or transferred out.
- `xp_ledger/{operationId}`: immutable idempotent XP transaction record with signed amount.
- `xp_leaderboard_daily/{BakuDay}/entries/{playerId}`: daily net XP ranking; boost purchases do not reduce rank.
- `xp_view_counters/{playerId}_{BakuDay}`: unified daily image/video view counter.
- `xp_leaderboard_weekly/{BakuMonday}/entries/{allianceId}`: weekly alliance XP score.
- `xp_view_rewards/{eventId}`, `xp_post_rewards/{postId}`, `arena_xp_processed/{matchId}_{tickIndex}`: idempotency records.

## Referral UI and notification

When a user invites someone, show the pending-reward notice: “Dəvət etdiyin şəxs 8 000 XP qazandıqdan sonra sən 1 000 XP qazanacaqsan.” Show progress toward 8,000 XP. A Firestore player-update trigger awards the inviter once the threshold is reached, and creates a `user_notifications` inbox item. If the inviter has XP mode OFF, the reward remains pending and is automatically credited when XP mode is turned ON.

## Engineering constraints

- Keep all XP mutation in Firebase Admin / Cloud Functions / trusted server handlers.
- Do not trust XP amounts, view counters, post counters, battle damage, or referral progress supplied by the client.
- Use Firestore transactions and deterministic operation IDs to prevent duplicate rewards.
- Preserve the existing XP statistics and history UI; adapt its data source rather than replacing the screen.
- Use Asia/Baku for daily and weekly period boundaries.
