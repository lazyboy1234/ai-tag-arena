// 1v1 matches on the compiled training physics, driven by the trained policies.
// Exposes the same surface as TagMatch so the renderer and HUD can read either.
import { brain, action, environment } from '../weights/browser.mjs';
import { COURTS } from './arenas.js';

const TICKS = 60;
const LEAD_S = 0.20;
const BUFFER_TICKS = 8;

export const TAGGERS = {
  naive: { name: 'Straight Line', net: null },
  g1: { name: 'G1 Rookie', net: 'G1_rookie' },
  g3: { name: 'G3 Hunter', net: 'G3_hunter' },
  g5: { name: 'G5 Champion', net: 'G5_champ_tagger' },
  g6: { name: 'G6 Park Specialist', net: 'G6_playground_tagger' },
};
const RUNNERS = {
  g5: { name: 'G5 Runner', net: 'G5_champ_runner' },
  g6: { name: 'G6 Runner', net: 'G6_playground_runner' },
};
export const runnerFor = (arenaId) => RUNNERS[arenaId === 'playground' ? 'g6' : 'g5'];

export async function loadTrained(base = new URL('../weights/', import.meta.url)) {
  const get = async (file) => {
    const res = await fetch(new URL(file, base));
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
    return res;
  };
  const world = async (id) => [id, await environment(await (await get(`${id}.wasm`)).arrayBuffer())];
  const [weights, ...worlds] = await Promise.all([
    get('browser_weights.json').then((r) => r.json()),
    ...Object.keys(COURTS).map(world),
  ]);
  return prepare(weights, Object.fromEntries(worlds));
}

export function prepare(weights, worlds) {
  const nets = Object.fromEntries(Object.keys(weights.policies).map((k) => [k, brain(weights, k)]));
  return { nets, worlds };
}

function uniform(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const clamp = (v, m) => Math.max(-m, Math.min(m, v));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export class NeuralMatch {
  constructor(trained) {
    this.trained = trained;
    this.events = [];
  }

  configure({ arena, tagger, demo, seed }) {
    this.arenaId = arena;
    this.arena = COURTS[arena];
    this.world = this.trained.worlds[arena];
    this.taggerId = tagger;
    this.taggerNet = this.trained.nets[TAGGERS[tagger].net] ?? null;
    this.runnerNet = demo ? this.trained.nets[runnerFor(arena).net] : null;
    this.seed = seed;
    this.round = 0;
    this.reset();
  }

  reset() {
    this.random = uniform(this.seed + this.round++);
    this.time = 0;
    this.maxTime = 20;
    this.finished = this.won = false;
    this.reason = '';
    this.jukes = this.moves = 0;
    this.events.length = 0;
    this.pending = [];
    this.want = { vault: 0, slide: 0, hesi: 0 };
    const { taggers: [t], runner: r } = this.arena.spawns;
    this.world.start(t.x, t.z, r.x, r.z);
    this.agents = ['runner', 'tagger'].map((role, id) => ({
      id, role, isPlayer: id === 0 && !this.runnerNet, leanRoll: 0, stridePhase: id * 1.7, trail: [],
    }));
    [this.player, this.tagger] = this.agents;
    this.read(this.world.state);
  }

  nearestOpponent(a) { return a === this.player ? this.tagger : this.player; }

  read(frame) {
    for (const a of this.agents) {
      const s = frame.subarray(a === this.tagger ? 0 : 32);
      const turn = a.yaw === undefined ? 0 : wrap(s[6] - a.yaw);
      [a.x, a.y, a.z, a.vx, a.vy, a.vz, a.yaw, a.pose] = s;
      a.vaultT = s[8] / TICKS;
      a.slideT = s[10] / TICKS;
      a.slideCd = s[11] / TICKS;
      a.hesiPhase = s[12] > 0 ? 1 : s[13] > 0 ? 2 : 0;
      a.hesiCd = s[14] / TICKS;
      a.diveT = s[15] / TICKS;
      a.diveRecT = s[16] / TICKS;
      a.leanRoll += (clamp(turn * 9, 0.55) - a.leanRoll) * 0.2;
      a.stridePhase += Math.hypot(a.vx, a.vz) / TICKS * 2.55;
    }
    // Velocity projection drawn for the viewer. The networks never receive it.
    const lead = this.taggerNet ? LEAD_S : 0;
    this.tagger.predX = clamp(this.player.x + this.player.vx * lead, this.arena.halfW - 0.36);
    this.tagger.predZ = clamp(this.player.z + this.player.vz * lead, this.arena.halfD - 0.36);
  }

  decide(input) {
    const [seenByTagger, seenByRunner] = this.world.observe();
    const chase = this.taggerNet
      ? action(this.taggerNet(seenByTagger), this.random)
      : [seenByTagger[0], seenByTagger[1], 0, 0, 0, 0];
    const run = this.runnerNet
      ? action(this.runnerNet(seenByRunner), this.random)
      : [input.ix, input.iz, +(this.want.vault > 0), +(this.want.slide > 0), +(this.want.hesi > 0), 0];
    const [first, second] = this.world.step(chase, run);
    this.pending = first[65] ? [first] : [first, second];
  }

  step(input) {
    if (this.finished) return;
    for (const k of Object.keys(this.want)) {
      this.want[k] = input[k] ? BUFFER_TICKS : Math.max(0, this.want[k] - 1);
    }
    if (!this.pending.length) this.decide(input);
    const frame = this.pending.shift();
    this.read(frame);
    this.time = frame[64] / TICKS;

    for (const a of this.agents) {
      const flag = frame[(a === this.tagger ? 0 : 32) + 29];
      const move = { 1: 'hesi', 3: 'vault', 4: 'slide', 5: 'dive', 7: 'vault' }[flag];
      if (move) {
        const color = a === this.tagger ? 'red' : move === 'slide' ? 'amber' : 'cyan';
        this.events.push({ type: 'dust', x: a.x, y: a.y + 0.08, z: a.z, color });
        if (a === this.player) { this.moves++; this.want[move] = 0; }
      }
      if (frame[64] % 2 === 0) {
        a.trail.push({ x: a.x, y: a.y + 0.07, z: a.z });
        if (a.trail.length > 30) a.trail.shift();
      }
    }
    if (frame[63] === frame[64]) {
      this.jukes++;
      this.events.push({ type: 'callout', text: 'ANKLE BREAKER', tone: 'breaker' });
    }

    if (frame[65]) {
      this.finished = true;
      this.won = frame[65] < 0;
      const tally = `${plural(this.jukes, 'ankle breaker')}, ${plural(this.moves, 'parkour move')}.`;
      this.reason = this.won ? `Survived all 20 seconds. ${tally}` : `Caught at ${this.time.toFixed(2)}s. ${tally}`;
      this.events.push(this.won
        ? { type: 'callout', text: 'ESCAPED', tone: 'gold' }
        : { type: 'callout', text: 'TAGGED!', tone: 'danger' });
    }
  }
}
