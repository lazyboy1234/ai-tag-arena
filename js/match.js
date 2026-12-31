// One bout: the compiled 60 Hz simulation plus everything the page needs to draw it.
import { environment } from '../weights/browser.mjs';

export const HZ = 60, LIMIT = 1200;
const RUNNER = 32, TICK = 64, RESULT = 65, DISTANCE = 66;
const RED = 0xff4d6d, CYAN = 0x22d3ee, AMBER = 0xffb84d, DUST = 0x9fb4cc;
const POSE = { CUT: 2, VAULT: 3, SLIDE: 4, DIVE: 5 };
const LERPED = ['x', 'z', 'vx', 'vz', 'y', 'vy', 'yaw'];

const compiled = new Map();
const moduleFor = (arena) => {
  if (!compiled.has(arena)) {
    compiled.set(arena, fetch(new URL(`../weights/${arena}.wasm`, import.meta.url))
      .then((r) => { if (!r.ok) throw new Error(`${arena}.wasm returned ${r.status}`); return r.arrayBuffer(); })
      .then((b) => WebAssembly.compile(b))
      .catch((e) => { compiled.delete(arena); throw e; }));
  }
  return compiled.get(arena);
};

export class Match {
  constructor(env, arena, weights) {
    this.env = env; this.arena = arena; this.weights = weights;
    this.prev = new Float32Array(68); this.cur = new Float32Array(68);
    this.bout = 0; this.fx = []; this.events = [];
  }

  static async load(arena, weights, tagger, runner) {
    return new Match(await environment(await moduleFor(arena.id), weights, tagger, runner), arena, weights);
  }

  // human: null, 'runner' or 'tagger'. An explicit spawn replays an exact start.
  begin({ tagger, runner, human = null, seed, spawn = null, skip = 0, room = 0 }) {
    this.env.setTeams(tagger, runner);
    this.tagger = tagger; this.runner = runner; this.human = human;
    if (spawn) this.env.start(...spawn, seed);
    else {
      // People get a legal start with some room; bots keep the training starts.
      this.env.spawn(seed);
      for (let k = 0; k < 40 && this.env.state[DISTANCE] < room; k++) this.env.spawn(seed = (seed * 48271 + 11) >>> 0 || 1);
    }
    for (let k = 0; k < skip && !this.env.state[RESULT]; k++) this.env.step(null, null);
    this.cur.set(this.env.state); this.prev.set(this.cur);
    this.bout = Match.count = (Match.count ?? 0) + 1;
    this.frozen = false; this.fx.length = this.events.length = 0;
    this.moves = 0; this.breaks = 0; this.breakTick = this.cur[24];
    this.cameraPhase = (seed % 628) / 100;
  }

  get tick() { return this.cur[TICK]; }
  get time() { return this.cur[TICK] / HZ; }
  get result() { return this.cur[RESULT]; }
  get finished() { return this.cur[RESULT] !== 0; }
  get tagged() { return this.cur[RESULT] > 0; }
  get distance() { return this.cur[DISTANCE]; }
  get won() { return this.human === 'tagger' ? this.tagged : this.cur[RESULT] < 0; }
  get agents() { return [this.actor(0, 1), this.actor(RUNNER, 1)]; }
  cooldown(role) { return this.cur[(role === 'runner' ? RUNNER : 0) + 12]; }

  step(input) {
    if (this.finished) return;
    const s = this.env.state, before = [this.cur[7], this.cur[RUNNER + 7]], land = [this.cur[13], this.cur[RUNNER + 13]];
    if (input && this.human) {
      const on = (v) => (v ? 1 : -1);
      const act = [input.ix, input.iz, on(input.vault), on(input.slide), on(input.hesi), on(this.human === 'tagger' && input.dive)];
      this.env.step(this.human === 'tagger' ? act : null, this.human === 'runner' ? act : null);
    } else this.env.step(null, null);
    this.prev.set(this.cur); this.cur.set(s);

    for (const [k, o] of [[0, 0], [1, RUNNER]]) {
      const pose = this.cur[o + 7], x = this.cur[o], z = this.cur[o + 1], y = this.cur[o + 4], tone = k ? CYAN : RED;
      if (pose !== before[k]) {
        if (pose === 1 || pose === POSE.VAULT || pose === POSE.SLIDE || pose === POSE.DIVE) {
          if (this.human === (k ? 'runner' : 'tagger')) this.moves++;
        }
        if (pose === POSE.VAULT) this.fx.push({ x, y: y + 0.05, z, color: AMBER, count: 9, power: 0.7 });
        if (pose === POSE.SLIDE) this.fx.push({ x, y: y + 0.05, z, color: DUST, count: 14, power: 0.8 });
        if (pose === POSE.CUT || pose === POSE.DIVE) this.fx.push({ x, y: y + 0.05, z, color: tone, count: 12, power: 0.9 });
      }
      if (this.cur[o + 13] > land[k]) this.fx.push({ x, y: y + 0.04, z, color: DUST, count: 8, power: 0.6 });
    }
    if (this.cur[24] !== this.breakTick) {
      this.breakTick = this.cur[24]; this.breaks++;
      this.events.push({ type: 'break' });
    }
    if (this.finished) {
      this.events.push({ type: 'end' });
      if (this.tagged) this.fx.push({ x: this.cur[RUNNER], y: this.cur[RUNNER + 4] + 1.15, z: this.cur[RUNNER + 1], color: RED, count: 42, power: 1.7 });
    }
  }

  actor(o, alpha) {
    const p = this.prev, c = this.cur, a = {};
    LERPED.forEach((k, i) => { a[k] = p[o + i] + (c[o + i] - p[o + i]) * alpha; });
    a.pose = c[o + 7];
    a.surface = p[o + 8] + (c[o + 8] - p[o + 8]) * alpha;
    a.bank = p[o + 9] + (c[o + 9] - p[o + 9]) * alpha;
    a.landing = c[o + 13];
    a.handX = c[o + 16]; a.handZ = c[o + 17]; a.handY = c[o + 18];
    return a;
  }

  view(alpha) {
    const tagger = this.actor(0, alpha), runner = this.actor(RUNNER, alpha);
    const blind = this.tagger === 'NAIVE' || this.tagger === 'L5_NOVEL';
    // The same aim point the trained tagger steers by.
    const lead = blind ? 0 : Math.min(0.6, this.distance * 0.76 / 7.5);
    return { tagger, runner, aim: { x: runner.x + runner.vx * lead, z: runner.z + runner.vz * lead } };
  }
}
