// One bout: the compiled 60 Hz simulation plus everything the page needs to draw it.
import { environment } from './sim.js';

export const HZ = 60, LIMIT = 1800;
const RUNNER = 32, TICK = 64, RESULT = 65, DISTANCE = 66, SLIP = 24;
const RED = 0xff4d6d, CYAN = 0x22d3ee, AMBER = 0xffb84d, DUST = 0x9fb4cc;
const POSE = { HESI: 1, CUT: 2, DASH: 3, SLIDE: 4, DIVE: 5, WALL: 8, CLIMB: 9 };
// Controls are stored as whole steps, so a saved round plays back exactly.
const whole = (v) => Math.round(v * 127) / 127 + 0;   // + 0 turns a negative zero into zero
const LERPED = ['x', 'z', 'vx', 'vz', 'y', 'vy', 'yaw'];

// Files carry the same version mark as the script, so a browser never mixes two releases.
const mark = new URL(import.meta.url).search;
const get = async (file) => {
  const r = await fetch(new URL(`../courts/${file}${mark}`, import.meta.url));
  if (!r.ok) throw new Error(`${file} returned ${r.status}`);
  return r;
};

// Every round starts with the two on opposite sides: this share of the court's width apart, or more.
const FAR = .82;
export class Match {
  constructor(env) {
    this.env = env; this.arena = env.arena;
    this.prev = new Float32Array(68); this.cur = new Float32Array(68);
    this.bout = 0; this.fx = []; this.events = [];
  }

  static async load(id) {
    const [code, routes] = await Promise.all([get(`${id}.wasm`).then((r) => r.arrayBuffer()), get(`${id}.routes`)]);
    return new Match(await environment(code, routes.body));
  }

  // human: null, 'runner' or 'tagger'. An explicit spawn replays an exact start.
  begin({ tagger = null, runner = null, human = null, seed, spawn = null }) {
    this.env.setBrains(human === 'tagger' ? null : tagger, human === 'runner' ? null : runner);
    this.human = human;
    if (spawn) this.env.start(...spawn);
    else this.env.spawn(seed, FAR * this.arena.size, 2 * this.arena.size);
    this.cur.set(this.env.state); this.prev.set(this.cur);
    this.bout = Match.count = (Match.count ?? 0) + 1;
    this.frozen = false; this.fx.length = this.events.length = 0;
    this.moves = 0; this.breaks = 0;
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
    if (this.finished) return null;
    let act = null;
    const s = this.env.state, before = [this.cur[7], this.cur[RUNNER + 7]], fell = [this.cur[5], this.cur[RUNNER + 5]], land = [this.cur[13], this.cur[RUNNER + 13]];
    if (input && this.human) {
      const on = (v) => (v ? 1 : -1);
      act = [whole(input.ix), whole(input.iz), on(input.vault), on(input.slide), on(input.hesi), on(input.dive)];
      this.env.step(act, this.human === 'runner' ? 1 : 0);
    } else this.env.step();
    this.prev.set(this.cur); this.cur.set(s);

    for (const [k, o] of [[0, 0], [1, RUNNER]]) {
      const pose = this.cur[o + 7], x = this.cur[o], z = this.cur[o + 1], y = this.cur[o + 4], tone = k ? CYAN : RED;
      if (pose !== before[k]) {
        if (pose === POSE.HESI || pose === POSE.DASH || pose === POSE.SLIDE || pose === POSE.DIVE) {
          if (this.human === (k ? 'runner' : 'tagger')) this.moves++;
        }
        if (pose === POSE.CLIMB) this.fx.push({ x: x - this.cur[o + 16] * 0.34, y: y + 0.15, z: z - this.cur[o + 17] * 0.34, color: DUST, count: 8, power: 0.5 });
        if (pose === POSE.DASH) this.fx.push({ x, y: y + 0.1, z, color: tone, count: 22, power: 1.3 });
        if (pose === POSE.HESI) this.fx.push({ x, y: y + 0.05, z, color: DUST, count: 12, power: 0.7 });
        if (pose === POSE.SLIDE) this.fx.push({ x, y: y + 0.05, z, color: DUST, count: 14, power: 0.8 });
        if (pose === POSE.CUT || pose === POSE.DIVE) this.fx.push({ x, y: y + 0.05, z, color: tone, count: 12, power: 0.9 });
      }
      if (this.cur[o + 13] > land[k]) this.fx.push({ x, y: y + 0.04, z, color: DUST, count: 8 + Math.round(-2 * Math.min(0, fell[k])), power: 0.6 - 0.05 * Math.min(0, fell[k]) });
      // Shoes throw sparks along a wall, and a jump pad fires a ring of light.
      if (pose === POSE.WALL && this.cur[TICK] % 4 === 0) this.fx.push({ x: x - this.cur[o + 16] * 0.34, y: y + 0.12, z: z - this.cur[o + 17] * 0.34, color: tone, count: 3, power: 0.7 });
      if (this.cur[o + 5] > 8 && fell[k] <= 0) this.fx.push({ x, y: y + 0.1, z, color: CYAN, count: 34, power: 1.9 });
    }
    // A hesi split just worked: the tagger bit and the feet went. Their shoes throw dust until they catch.
    if (this.cur[SLIP] > this.prev[SLIP]) {
      this.breaks++; this.events.push({ type: 'slip' });
      this.fx.push({ x: this.cur[0], y: this.cur[4] + 0.08, z: this.cur[1], color: AMBER, count: 26, power: 1.2 });
    } else if (this.cur[SLIP] > 0 && this.cur[TICK] % 3 === 0) this.fx.push({ x: this.cur[0], y: this.cur[4] + 0.04, z: this.cur[1], color: DUST, count: 4, power: 0.5 });
    if (this.finished) {
      this.events.push({ type: 'end' });
      if (this.tagged) this.fx.push({ x: this.cur[RUNNER], y: this.cur[RUNNER + 4] + 1.15, z: this.cur[RUNNER + 1], color: RED, count: 42, power: 1.7 });
    }
    return act;
  }

  actor(o, alpha) {
    const p = this.prev, c = this.cur, a = {};
    LERPED.forEach((k, i) => { a[k] = p[o + i] + (c[o + i] - p[o + i]) * alpha; });
    a.pose = c[o + 7];
    a.surface = p[o + 8] + (c[o + 8] - p[o + 8]) * alpha;
    a.bank = p[o + 9] + (c[o + 9] - p[o + 9]) * alpha;
    a.landing = c[o + 13];
    a.handX = c[o + 16]; a.handZ = c[o + 17]; a.handY = c[o + 18];   // on a wall: its outward side and ledge height
    a.flow = c[o + 15];
    a.slip = o ? 0 : Math.min(1, c[SLIP] / 10);   // the tagger after biting on a split
    // Stamina runs 1 to 0. Below zero the athlete is winded and the bar refills from -1.
    const gas = c[o + 28];
    a.winded = gas < 0; a.stamina = a.winded ? gas + 1 : gas;
    return a;
  }

  view(alpha) {
    const tagger = this.actor(0, alpha), runner = this.actor(RUNNER, alpha);
    return { tagger, runner };
  }
}
