# GESBX XP system

## Confirmed XP rules

- Shorts publishing: the first 10 successfully published posts per Baku day award 450 XP each (4,500 XP/day maximum). Post 11 and later award 0 XP. A post ID can be rewarded only once.
- Valid completed reel views: the first 500 per Baku day use these tiers:
  - Views 1–100: 10 XP each.
  - Views 101–200: 9 XP each.
  - Views 201–300: 8 XP each.
  - Views 301–400: 7 XP each.
  - Views 401–500: 6 XP each.
  - View 501 onward: 0 XP.
  - Maximum from 500 views: 4,000 XP/day.
- Referral: the invited user qualifies at 6,000 lifetime XP; the inviter receives 1,000 XP once for that referral. Existing pending referrals with the old 6,500 threshold are evaluated against the final 6,000 threshold.
- Referral rewards are one-time rewards and are not counted as daily Shorts/view activity.
- XP rewards are recorded server-side and must be idempotent. Repeated requests, duplicate views, or re-publishing the same post must not grant duplicate XP.

## Daily maximum clarification

The notes state a planned daily maximum of 9,500 XP. The confirmed Shorts maximum (4,500) plus confirmed view maximum (4,000) equals 8,500 XP, leaving 1,000 XP unexplained. No rule in the supplied specification assigns that remaining 1,000 XP to a daily reward. Do not invent a reward or enforce a 9,500 cap until its composition is confirmed. Referral XP is a one-time milestone reward, not a daily recurring reward.

## Battle systems

- 1v1: energy-based, maximum 35 energy; participants choose 5 cards; each card may be used up to 3 times. Click challenges are disabled in 1v1; click-triggered card effects resolve through their normal energy cost.
- Alliance battle: team-based clicker, maximum 30 energy, 5 participants on each side, connected to the weekly alliance competition.
- Alliance battle: team-based clicker, 5 participants on each side, connected to the weekly alliance competition.
- Card energy costs:
  - 5 energy: Wizard, 2X, Stone Man, Spy, Zeus.
  - 4 energy: Fog, Joker, Mirror, Enslaver, Barbed Fence, Rebellion.
  - 3 energy: Thief, Earthquake, Tsunami, Fire, Ice.
- Approximate damage threshold: 500.
- Alliance points are intended to be divided by member count; active players on the winning side receive rewards; weekly alliance prize distribution is weighted by each member's individual XP contribution.
- The supplied specification does not confirm XP amounts for wins, losses, damage, or alliance participation. Do not change battle XP values based on guesses.

## Other XP and ranking

- Likes and comments: no exact reward amounts or caps are specified in the supplied rules; do not invent them.
- Daily player leaderboard: XP earned during the Baku day.
- Alliance leaderboard: weekly alliance competition, kept separate from the individual daily XP board.
- XP can be used for Boost, individual leaderboard, alliance leaderboard, and battles.

## Hosting and billing

- XP reward endpoints run as Vercel server APIs; no Firebase Cloud Functions deployment is required for Shorts views, post publishing XP, or referral activation.
- Firebase Authentication, App Check, and Firestore remain the identity/security/database services. This does not require enabling Firebase Blaze solely to run the XP API routes on Vercel.
- Do not deploy Firebase Functions or enable billing as part of the current testing phase.

## Implementation notes

- Reel view eligibility remains protected by server-verified watch sessions and completion checks; self-views are not rewarded.
- Daily view accounting uses a separate completed-view counter, with legacy daily records falling back to the old earnedXp count during migration.
- The current profile XP-mode toggle continues to control whether view/post rewards are enabled; this document does not redefine that toggle.
