'use strict';
const game = require('./gemDuel');
// 40% of the original turn rate means 2.5 times the delay.
const FIRST_TURN_MS = 3000;
const TURN_JITTER_MS = 1750;
const variants = { qutb: ['fire', 'ice'], felaket: ['quake', 'wave'] };
const clone = value => JSON.parse(JSON.stringify(value));

function createPractice(profile, now) {
  return {
    players: [
      game.player(profile, now),
      game.player({ name: 'Gespix AI', avatar: '', alliance: 'Sınaq rəqibi' }, now),
    ],
    state: 'pick', start: now + 12000, end: now + 102000,
    nextBotAt: now + 12000 + FIRST_TURN_MS, result: null,
  };
}

function botTurn(bot, me, now) {
  const ready = bot.deck.filter(id => bot.bars[id] >= game.energy[id] * 2);
  for (const card of ready) {
    const options = variants[card];
    const choice = options ? options[Math.floor(Math.random() * options.length)] : '';
    if (game.act(bot, me, { op: 'use', card, choice, seq: bot.seq + 1 }, now)) return;
  }
  const swaps = [];
  for (let a = 0; a < 30; a++) {
    if (a % 6 < 5) swaps.push([a, a + 1]);
    if (a < 24) swaps.push([a, a + 6]);
  }
  // Rotate the search order for varied, human-paced moves. All moves go
  // through the same validator and charge calculation as a real duel.
  const offset = Math.floor(Math.random() * swaps.length);
  for (let i = 0; i < swaps.length; i++) {
    const [a, b] = swaps[(offset + i) % swaps.length];
    if (game.act(bot, me, { op: 'move', a, b, rev: bot.rev, seq: bot.seq + 1 }, now)) return;
  }
}

function stepPractice(session, action, now) {
  const [me, other] = session.players;
  let accepted = true;
  if (session.state === 'pick') {
    if (now < session.start && action.op === 'pick' && Array.isArray(action.deck) &&
      action.deck.length <= 5 && new Set(action.deck).size === action.deck.length &&
      action.deck.every(id => game.ids.includes(id))) me.deck = [...action.deck];
    if (now >= session.start || (action.op === 'start' && me.deck.length === 5)) {
      if (now < session.start) {
        session.start = now;
        session.end = now + 90000;
      }
      game.start(me);
      game.start(other);
      session.state = 'play';
      session.nextBotAt = now + FIRST_TURN_MS;
    }
  }
  if (session.state === 'play') {
    me.seen = other.seen = now;
    if (now >= session.end) {
      const result = game.outcome(session, now);
      // Practice has no persistent XP balance, penalty, or leaderboard entry.
      session.result = {
        status: result.winner < 0 ? 'draw' : result.winner === 0 ? 'win' : 'loss',
        reason: 'time', delta: 0,
      };
      session.state = 'done';
    } else {
      if (action.op === 'move' || action.op === 'use') {
        accepted = game.act(me, other, { ...action, seq: me.seq + 1 }, now);
      }
      if (now >= session.nextBotAt) {
        botTurn(other, me, now);
        session.nextBotAt = now + FIRST_TURN_MS + Math.floor(Math.random() * TURN_JITTER_MS);
      }
    }
  }
  const visibleOpponent = clone(other);
  if (session.state === 'pick') visibleOpponent.deck = [];
  if (!(me.times.casus > now)) visibleOpponent.bars = {};
  return {
    state: session.state, id: 'local-practice', now,
    start: session.start, end: session.end, ranked: false, practice: true,
    me: clone(me), other: visibleOpponent, accepted,
    ...(session.result ? { result: clone(session.result) } : {}),
  };
}

module.exports = { createPractice, stepPractice };
