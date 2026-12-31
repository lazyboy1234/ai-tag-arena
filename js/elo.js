// Ladder data from elo_table.json and the visitor's own session rating.
const LEVELS = [
  { id: 'L1', name: 'Level 1' }, { id: 'L2', name: 'Level 2' }, { id: 'L3', name: 'Level 3' },
  { id: 'L4', name: 'Level 4' }, { id: 'L5_FINAL', name: 'Final Bot' },
];
export const START = 1000, K = 32;
const CONTEXT = { mega_chase: null, rooftop_park: 'rooftop', pro_compound: 'pro', empty_24m: 'empty' };

export const commas = (v) => Math.round(v).toLocaleString('en-US');
export const expected = (me, foe) => 1 / (1 + 10 ** ((foe - me) / 400));

export class Ladder {
  constructor(table) {
    this.table = table;
    for (const id of ['NAIVE', ...LEVELS.map((l) => l.id), 'L6_PARK']) if (!Number.isFinite(table.tagger[id])) throw new Error(`No tagger rating for ${id}`);
  }

  // side: which role the bot plays.
  rating(id, side = 'tagger') { return this.table[side][id]; }

  rows(arena, side = 'tagger') {
    const base = side === 'tagger'
      ? [{ id: 'L0', name: 'Untrained' }, { id: 'NAIVE', name: 'Straight Line' }, ...LEVELS]
      : [{ id: 'L0', name: 'Untrained' }, ...LEVELS];
    if (arena === 'rooftop_park') base.push({ id: 'L6_PARK', name: 'Park Specialist' });
    return base.map((r) => ({ ...r, elo: this.rating(r.id, side) }));
  }

  // Rating used for the visitor's update: the arena's own measurement when one exists.
  opponent(id, arena, side) {
    const measured = side === 'tagger' && this.table.contexts?.[CONTEXT[arena]]?.[id];
    return Number.isFinite(measured) ? measured : this.rating(id, side);
  }

  next(id) {
    const k = LEVELS.findIndex((l) => l.id === id);
    if (k < 0) return id === 'L6_PARK' ? null : LEVELS[0];
    return LEVELS[k + 1] ?? null;
  }

  name(id) {
    return { L0: 'Untrained', NAIVE: 'Straight Line', L6_PARK: 'Park Specialist' }[id] ?? LEVELS.find((l) => l.id === id).name;
  }
}

export class Session {
  constructor() {
    this.runner = { elo: START, wins: 0, losses: 0, best: null };
    this.tagger = { elo: START, wins: 0, losses: 0, best: null };
    this.cleared = { runner: new Set(), tagger: new Set() };
  }

  record(role, won, bot, foe) {
    const me = this[role], before = me.elo;
    me.elo = before + K * ((won ? 1 : 0) - expected(before, foe));
    me[won ? 'wins' : 'losses']++;
    if (won) {
      this.cleared[role].add(bot.id);
      if (!me.best || foe > me.best.elo) me.best = { name: bot.name, elo: foe };
    }
    return { before, after: me.elo, delta: Math.round(me.elo) - Math.round(before) };
  }

  card(role) {
    const me = this[role], runner = role === 'runner', games = me.wins + me.losses;
    const best = me.best ? `${me.best.name} (${commas(me.best.elo)} Elo)` : 'None yet';
    return [
      'AI Tag Arena.',
      `Your Training Elo: ${commas(me.elo)} as ${runner ? 'Runner' : 'Tagger'}.`,
      `${runner ? 'Best bot survived' : 'Best runner caught'}: ${best}.`,
      `Record: ${me.wins} won. ${me.losses} lost. ${games} played.`,
      'Real Trained Weights. 60 Hz WASM Physics. 21,504-Bout Training Elo.',
    ].join('\n');
  }
}
