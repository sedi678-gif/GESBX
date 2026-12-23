'use strict';
const { onDocumentUpdated } = require('firebase-functions/v2/firestore');
const { db, FieldValue } = require('./security');
const { processArenaMatchXp: settle } = require('./arenaSettlement');
function processArenaMatchXp(matchId) {
  return settle({ db, FieldValue, matchId, includeTotals: true });
}
const onArenaMatchUpdated = onDocumentUpdated(
  { document: 'arena_matches/{matchId}', retry: true },
  async event => {
    const before = event.data?.before?.data() || {};
    const after = event.data?.after?.data() || {};
    if (after.matchType !== 'solo_random' || after.gameMode !== '1v1') return;
    if (before.status === after.status && JSON.stringify(before.scoreHistory || []) === JSON.stringify(after.scoreHistory || [])) return;
    await settle({ db, FieldValue, matchId: event.params.matchId });
  },
);
module.exports = { onArenaMatchUpdated, processArenaMatchXp };
