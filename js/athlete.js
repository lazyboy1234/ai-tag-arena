// Articulated athletes. Joint targets come from the live physics state, then every
// limb is solved with two-bone IK so feet stay planted and hands meet the box.
import * as THREE from '../vendor/three.module.min.js';
import { Builder } from './geometry.js';

const PELVIS = 0, ABDOMEN = 1, CHEST = 2, NECK = 3, HEAD = 4, LIMB = 5;
const UPPER = 0, FORE = 1, HAND = 2, THIGH = 3, SHIN = 4, FOOT = 5, TOE = 6;
export const BONES = 19;
const SIDES = [1, -1];
const LEG = [0.438, 0.437], ARM = [0.300, 0.272];
const ANKLE = 0.09, BALL = 0.115, BALL_Y = 0.074;
const TAU = Math.PI * 2;

// Vectors are plain arrays; matrices are column triples [x, y, z].
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.sqrt(dot(a, a));
const unit = (a) => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : [0, 1, 0]; };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ease = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const frac = (v) => v - Math.floor(v);
const put = (m, v) => add(add(mul(m[0], v[0]), mul(m[1], v[1])), mul(m[2], v[2]));
const compose = (a, b) => [put(a, b[0]), put(a, b[1]), put(a, b[2])];

// Y runs down the bone, Z faces the way the joint bends.
function frame(dir, front) {
  const y = unit(dir);
  let x = cross(y, front);
  if (dot(x, x) < 1e-8) x = cross(y, Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]);
  x = unit(x);
  return [x, y, cross(x, y)];
}
function euler(pitch, yaw, roll) {
  const [cp, sp, cy, sy, cr, sr] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw), Math.cos(roll), Math.sin(roll)];
  const rx = [[1, 0, 0], [0, cp, sp], [0, -sp, cp]];
  const ry = [[cy, 0, -sy], [0, 1, 0], [sy, 0, cy]];
  const rz = [[cr, sr, 0], [-sr, cr, 0], [0, 0, 1]];
  return compose(rz, compose(rx, ry));
}
// `hold` keeps each joint's last bend direction, so it can only swing round, never snap across.
function solve(root, target, pole, [a, b], hold, most) {
  const ray = sub(target, root);
  const d = clamp(len(ray), Math.abs(a - b) + 0.05, a + b - 0.0015);
  let u = unit(ray);
  // A limb folding past its own root sweeps round at a human rate.
  if (hold.ray) {
    const cap = most * 1.75, angle = Math.acos(clamp(dot(hold.ray, u), -1, 1));
    if (angle > cap) {
      let side = sub(u, mul(hold.ray, dot(hold.ray, u)));
      if (dot(side, side) < 1e-6) side = hold.dir;
      u = unit(add(mul(hold.ray, Math.cos(cap)), mul(unit(side), Math.sin(cap))));
    }
  }
  let bend = sub(pole, mul(u, dot(pole, u)));
  if (dot(bend, bend) < 1e-7) bend = [u[1], -u[0], 0.01];
  bend = unit(bend);
  if (hold.dir) {
    // Carry the old bend along with the limb, then turn it toward the new one.
    const k = dot(hold.ray, u);
    if (k > -0.98) {
      const moved = sub(hold.dir, mul(add(hold.ray, u), dot(hold.dir, u) / (1 + k)));
      const from = unit(sub(moved, mul(u, dot(moved, u)))), side = cross(u, from);
      const turn = clamp(Math.atan2(dot(bend, side), dot(bend, from)), -most, most);
      bend = add(mul(from, Math.cos(turn)), mul(side, Math.sin(turn)));
    }
  }
  hold.dir = bend; hold.ray = u;
  const along = (d * d + a * a - b * b) / (2 * d);
  const mid = add(add(root, mul(u, along)), mul(bend, Math.sqrt(Math.max(0, a * a - along * along))));
  return [mid, add(root, mul(u, d)), bend];
}

// Caps how fast a hand or foot can travel around the body, and eases out what is left.
class Limit {
  constructor() { this.out = null; this.off = [0, 0, 0]; }
  to(target, most, dt) {
    this.off = mul(this.off, Math.exp(-15 * dt));
    let out = add(target, this.off);
    if (this.out) {
      const d = sub(out, this.out), l = len(d);
      if (l > most * dt) { out = add(this.out, mul(d, most * dt / l)); this.off = sub(out, target); }
    }
    this.out = out;
    return out;
  }
}

// Critically damped follow with an exact step, so any frame rate gives the same path.
class Spring {
  constructor(hz, size) { this.w = TAU * hz; this.x = new Array(size).fill(0); this.v = new Array(size).fill(0); }
  set(x) { x.forEach((k, i) => { this.x[i] = k; this.v[i] = 0; }); }
  to(target, dt) {
    const e = Math.exp(-this.w * dt);
    for (let i = 0; i < this.x.length; i++) {
      const d = this.x[i] - target[i], c = (this.v[i] + this.w * d) * dt;
      this.x[i] = target[i] + (d + c) * e;
      this.v[i] = (this.v[i] - this.w * c) * e;
    }
    return this.x;
  }
}

// Swing keys: share of the step, ankle z (share of stride), ankle height, foot pitch.
const SWING = [
  [0.00, -0.165, 0.17, 0.95], [0.18, -0.175, 0.40, 1.42], [0.38, -0.105, 0.60, 1.10],
  [0.58, 0.020, 0.545, 0.35], [0.78, 0.115, 0.34, -0.12], [0.92, 0.095, 0.155, -0.04], [1.00, 0.060, 0.09, 0.0],
];
function swing(u, j) {
  let k = 0;
  while (k < SWING.length - 2 && u > SWING[k + 1][0]) k++;
  const at = (o) => SWING[clamp(k + o, 0, SWING.length - 1)];
  const [a, b, c, d] = [at(-1), at(0), at(1), at(2)], h = c[0] - b[0], t = clamp((u - b[0]) / h, 0, 1);
  const m0 = (c[j] - a[j]) / (c[0] - a[0] || 1) * h, m1 = (d[j] - b[j]) / (d[0] - b[0] || 1) * h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * b[j] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * c[j] + (t3 - t2) * m1;
}

const POSE = { FEINT: 1, CUT: 2, VAULT: 3, SLIDE: 4, DIVE: 5, RECOVER: 6, AIR: 7, WALL: 8, CLIMB: 9 };
const LAYERS = [POSE.FEINT, POSE.CUT, POSE.AIR, POSE.VAULT, POSE.SLIDE, POSE.RECOVER, POSE.DIVE, POSE.WALL, POSE.CLIMB];
const RATE = { 1: 5.5, 2: 5.5, 3: 5, 4: 4.6, 5: 5.6, 6: 3.6, 7: 4.5, 8: 6, 9: 7 };

export class Rig {
  constructor(role) {
    this.role = role;
    this.world = Array.from({ length: BONES }, () => ({ p: [0, 0, 0], r: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }));
    this.fresh = true;
  }

  reset() { this.fresh = true; }

  start(s) {
    this.fresh = false;
    this.phase = this.role === 'tagger' ? 0.1 : 0.55;
    this.clock = this.role === 'tagger' ? 0 : 1.7;
    this.last = [s.x, s.y, s.z];
    this.heading = new Spring(6.5, 1); this.heading.set([s.yaw]);
    this.speed = new Spring(5, 1); this.speed.set([Math.hypot(s.vx, s.vz)]);
    this.velocity = new Spring(4.2, 2); this.velocity.set([s.vx, s.vz]);
    this.tilt = new Spring(4.5, 2);
    this.look = new Spring(3.2, 1);
    this.level = new Spring(7, 1); this.level.set([s.surface]);
    this.sink = new Spring(6, 1);
    this.puff = new Spring(1.6, 1);
    this.weight = Object.fromEntries(LAYERS.map((k) => [k, new Spring(RATE[k], 1)]));
    this.since = Object.fromEntries(LAYERS.map((k) => [k, 0]));
    this.land = 9; this.impact = 0; this.pose = 0; this.side = 1; this.vaultSide = 1; this.wallSide = 1;
    this.bends = Array.from({ length: 4 }, () => ({ dir: null }));
    this.lean = new Spring(5, 1);
    this.ankles = SIDES.map(() => new Limit()); this.wrists = SIDES.map(() => new Limit());
    this.grab = SIDES.map(() => new Spring(3.6, 1));
    this.legs = SIDES.map(() => ({ planted: false, ball: null, yaw: 0, off: null }));
  }

  update(s, dt, ctx) {
    if (this.fresh) this.start(s);
    const pos = [s.x, s.y, s.z];
    const step = Math.hypot(pos[0] - this.last[0], pos[2] - this.last[2]);
    this.last = pos;
    this.clock += dt;

    const yaw = this.heading.to([s.yaw], dt)[0], c = Math.cos(yaw), n = Math.sin(yaw);
    const base = [[n, 0, -c], [0, 1, 0], [c, 0, n]];
    const local = (v) => [dot(v, base[0]), v[1], dot(v, base[2])];
    const speed = this.speed.to([dt > 0 ? Math.min(14, step / dt) : this.speed.x[0]], dt)[0];
    this.velocity.to([s.vx, s.vz], dt);
    const run = ease((speed - 0.25) / 2.6), fast = clamp(speed / 7.5, 0, 1.1);
    const stride = 1.12 + 0.345 * clamp(speed, 0, 9);
    const duty = mix(0.62, 0.27, ease(speed / 7.2));
    this.phase += step / stride;

    // Lean into the measured acceleration: that is the centrifugal bank in a turn.
    const accel = local([clamp(this.velocity.v[0], -13, 13), 0, clamp(this.velocity.v[1], -13, 13)]);
    const [roll, drive] = this.tilt.to([
      Math.atan(accel[0] / 9.81) * 0.82, clamp(accel[2] * 0.026, -0.2, 0.3)], dt);

    const airborne = s.y - s.surface > 0.05;
    const level = this.level.to([airborne ? s.surface : s.y], dt)[0];
    if (s.pose !== this.pose) {
      if (this.since[s.pose] !== undefined) this.since[s.pose] = 0;
      if (s.pose === POSE.FEINT || s.pose === POSE.CUT) this.side = Math.sign(local([s.vx, 0, s.vz])[0] + roll) || 1;
      if (s.pose === POSE.VAULT) this.vaultSide = local([s.handX - s.x, 0, s.handZ - s.z])[0] >= 0 ? 1 : -1;
      this.pose = s.pose;
    }
    const face = local([-s.handX, 0, -s.handZ]);   // toward the wall, on poses 8 and 9
    if (s.pose === POSE.WALL) this.wallSide = Math.sign(face[0]) || 1;
    const lean = this.lean.to([this.side], dt)[0];
    if (s.landing > 0 && !this.landed) { this.land = 0; this.impact = 1; }
    this.landed = s.landing > 0;
    this.land += dt;
    const weight = {};
    let still = 1;
    for (const k of LAYERS) {
      this.since[k] += dt;
      const on = s.pose === k && !(k === POSE.AIR && !airborne);
      weight[k] = clamp(this.weight[k].to([on ? 1 : 0], dt)[0], 0, 1);
    }
    const free = weight[POSE.VAULT] + weight[POSE.SLIDE] + weight[POSE.DIVE] + weight[POSE.RECOVER] + weight[POSE.AIR]
      + weight[POSE.WALL] + weight[POSE.CLIMB];
    still = 1 - clamp(free, 0, 1);

    const crouch = this.impact * 0.21 * (this.land * 11) * Math.exp(1 - this.land * 11);
    const swingAt = (offset) => frac(this.phase + offset);
    const p0 = swingAt(0), beat = Math.cos(TAU * (p0 - 0.95));
    const breathe = Math.sin(this.clock * 2.1);
    // Winded: bent over, shoulders heaving.
    const puff = this.puff.to([s.winded ? 1 : 0], dt)[0], heave = puff * (0.20 + 0.05 * Math.sin(this.clock * 7.5));
    const bob = -Math.cos(2 * TAU * (p0 - duty / 2)) * 0.032 * run;

    // Gait layer, in body space with the origin under the hips.
    const hipY = mix(0.905 + breathe * 0.006, 0.885, run) + bob - crouch - Math.abs(roll) * 0.10;
    let body = {
      hip: [Math.sin(roll) * 0.20, hipY, run * 0.02],
      pitch: 0.05 + 0.17 * Math.min(1, fast) + drive + crouch * 1.5 + heave, roll, yaw: 0,
      twist: 0.17 * beat * run, turn: 0.23 * beat * run,
    };
    const wide = Math.sin(roll) * 0.17;
    const feet = SIDES.map((side, i) => this.foot(i, side, {
      p: swingAt(i * 0.5), duty, stride, speed, run, fast, wide, yaw, base, pos, level, ground: ctx.ground, still, roll,
    }));
    const arms = SIDES.map((side) => {
      const swingArm = -0.10 - 0.82 * beat * side * run;
      const flex = mix(0.32, 1.62 + 0.28 * -beat * side, run);
      return { alpha: swingArm, flex, out: mix(0.15, 0.24, run) };
    });
    let hands = [null, null], poles = [null, null];
    let look = 0.1, knees = [null, null];

    // Action layers blend over the gait.
    const goals = [];
    const opp = local(sub([ctx.opp.x, ctx.opp.y, ctx.opp.z], pos));
    for (const k of LAYERS) {
      const w = weight[k], t = this.since[k];
      if (w < 1e-3) continue;
      if (k === POSE.FEINT || k === POSE.CUT) {
        const g = k === POSE.FEINT ? 1 : 0.7;
        body.hip[1] -= w * 0.135 * g; body.pitch += w * 0.20 * g; body.roll += w * 0.13 * lean * g;
        body.turn += w * 0.35 * lean * g; body.hip[0] += w * 0.05 * lean;
        continue;
      }
      if (k === POSE.AIR) {
        const open = Math.min(1, t * 5);
        goals.push([w, {
          hip: [0, 0.84, 0], pitch: 0.24, roll: roll * 0.5, yaw: 0,
          feet: [[0.12, 0.20 - 0.10 * open, 0.24, 0.1], [-0.12, 0.30 - 0.10 * open, -0.20, 0.7]],
          hands: [[0.52, 1.30, 0.16], [-0.52, 1.36, 0.10]], poles: [[0.5, -0.4, -0.5], [-0.5, -0.4, -0.5]],
        }]);
      } else if (k === POSE.WALL) {
        // Running along the wall: feet strike it in turn, the body leans out, the near hand skims it.
        const ws = this.wallSide, turn = TAU * this.phase;
        goals.push([w, {
          hip: [-ws * 0.06, 0.93 + 0.03 * Math.cos(2 * turn), 0], pitch: 0.26, roll: -ws * 0.46, yaw: 0,
          feet: SIDES.map((side, i) => {
            const a = turn + i * Math.PI, lift = Math.max(0, Math.sin(a));
            return [ws * (0.30 - 0.20 * lift), 0.16 + 0.30 * lift + (side === ws ? 0.10 : 0), 0.44 * Math.cos(a), 0.25 + 0.7 * lift];
          }),
          hands: SIDES.map((side) => (side === ws
            ? [ws * 0.36, 1.34, 0.30 + 0.06 * Math.sin(turn)] : [-ws * 0.72, 1.22, 0.06 - 0.22 * Math.cos(turn)])),
          poles: SIDES.map((side) => [side * 0.6, -0.6, -0.5]),
          knees: SIDES.map((side) => [side * 0.1 - ws * 0.35, 0.2, 1]),
        }]);
      } else if (k === POSE.CLIMB) {
        // Hands stay on the ledge while the body rises past them, feet scramble on the face.
        const top = clamp(s.handY - s.y, -0.2, 2.1), over = 1 - clamp((top - 0.3) / 1.1, 0, 1), turn = this.clock * 17;
        const out = unit([face[0], 0, face[2]]), reach = (side, far, h) => [out[0] * far + side * 0.20 * out[2], h, out[2] * far - side * 0.20 * out[0]];
        goals.push([w, {
          hip: [0, mix(0.92, 0.80, over), -0.04], pitch: mix(0.10, 0.75, over), roll: 0, yaw: 0,
          feet: SIDES.map((side, i) => {
            const q = Math.sin(turn + i * Math.PI);
            return [...reach(side * 0.6, 0.26, 0.26 + 0.20 * q + 0.20 * over), 0.5];
          }),
          hands: SIDES.map((side) => reach(side, 0.40, clamp(top + 0.05, 0.45, 2.0))),
          poles: SIDES.map((side) => [side * 0.8, -0.6, -0.3]),
          knees: SIDES.map((side) => [side * 0.5, 0.4, 0.9]),
        }]);
      } else if (k === POSE.VAULT) {
        const hs = this.vaultSide, top = s.handY - s.y;
        const hand = local(sub([s.handX, s.handY, s.handZ], pos));
        const near = ease((1.15 - Math.hypot(hand[0], hand[2])) / 0.55) * ease(t / 0.10);
        const hip = clamp(Math.max(top + 0.40, 0.42 + 0.35 * (1 - ease(t / 0.2))), 0.40, 0.95);
        const reach = [hs * 0.30, clamp(top + 0.03, hip - 0.35, hip + 0.4), clamp(hand[2], -0.35, 0.55)];
        goals.push([w, {
          hip: [-hs * 0.10, hip, 0], pitch: 0.80, roll: hs * 0.40, yaw: -hs * 0.22,
          feet: SIDES.map((side) => (side === hs
            ? [-hs * 0.16, hip - 0.13, 0.30, 0.5] : [-hs * 0.42, hip - 0.02, 0.10, 0.7])),
          hands: SIDES.map((side) => (side === hs
            ? mix3([hs * 0.34, hip + 0.18, 0.48], reach, near) : [-hs * 0.50, hip + 0.50, -0.12])),
          poles: SIDES.map((side) => [side * 0.8, 0.1, -0.5]),
          knees: SIDES.map(() => [-hs * 0.25, 0.75, 0.65]),
        }]);
      } else if (k === POSE.SLIDE) {
        goals.push([w, {
          hip: [0, 0.245, 0.10], pitch: -0.92, roll: 0.10, yaw: 0.12,
          feet: [[0.11, 0.125, 0.93, -0.75], [-0.13, 0.115, 0.42, -0.25]],
          hands: [[0.34, 0.60, 0.26], [-0.44, 0.055, -0.48]],
          poles: [[0.7, -0.5, -0.3], [-0.6, 0.4, -0.5]],
          knees: [[0.10, 0.9, 0.2], [-0.62, 0.75, 0.1]],
        }]);
      } else if (k === POSE.DIVE) {
        const aim = unit([clamp(opp[0], -0.8, 0.8), clamp(opp[1] + 0.35, -0.35, 0.5), Math.max(0.9, opp[2])]);
        const hipDive = [0, mix(0.80, 0.56, ease(t / 0.30)), 0.02];
        const from = add(hipDive, [0, 0.16, 0.46]);
        goals.push([w, {
          hip: hipDive, pitch: 1.18, roll: aim[0] * -0.15, yaw: 0,
          feet: [[0.10, mix(0.42, 0.50, ease(t * 4)), -0.72, 1.45], [-0.12, 0.34, -0.80, 1.5]],
          hands: SIDES.map((side) => add(from, add(mul(aim, 0.55), [side * 0.14, side * 0.05, 0]))),
          poles: SIDES.map((side) => [side * 0.7, -0.7, 0]),
          knees: SIDES.map((side) => [side * 0.1, -1, 0.15]),
        }]);
      } else {
        const up = ease((t - 0.26) / 0.34);
        goals.push([w, {
          hip: [0, mix(0.20, 0.52, up), mix(-0.05, 0, up)], pitch: mix(1.36, 0.98, up), roll: 0, yaw: 0,
          feet: [[0.12, mix(0.13, 0.10, up), mix(-0.78, 0.18, up), mix(1.5, 0.05, up)],
            [-0.13, mix(0.13, 0.17, up), mix(-0.80, -0.50, up), mix(1.5, 1.05, up)]],
          hands: SIDES.map((side) => [side * mix(0.26, 0.22, up), 0.065, mix(0.72, 0.50, up)]),
          poles: SIDES.map((side) => [side * 0.9, 0.3, -0.5]),
          knees: SIDES.map((side) => [side * 0.25, -0.4 + 0.6 * up, 0.9]),
        }]);
      }
    }

    // Tagger reaches with the near hand when the gap closes.
    const range = Math.hypot(opp[0], opp[2]);
    const grab = this.role === 'tagger' ? ease((2.5 - range) / 1.2) * still * ease(opp[2] + 0.6) : 0;
    const near = this.grabSide = Math.abs(opp[0]) > 0.15 || this.grabSide === undefined ? (opp[0] >= 0 ? 0 : 1) : this.grabSide;
    const grabs = SIDES.map((_, i) => this.grab[i].to([i === near ? grab : 0], dt)[0]);

    // World space from here down.
    const at = (v) => add(pos, put(base, v));
    let hipL = body.hip, pitch = body.pitch, bank = body.roll, turn = 0, twist = body.twist, counter = body.turn;
    let total = 1;
    const mixIn = [];
    for (const [w, g] of goals) {
      const u = w >= 0.999 ? 1 : w / (w + total * (1 - w));
      total = total * (1 - w) + w;
      hipL = mix3(hipL, g.hip, u); pitch = mix(pitch, g.pitch, u); bank = mix(bank, g.roll, u);
      turn = mix(turn, g.yaw, u); twist *= 1 - u; counter *= 1 - u;
      mixIn.push([u, g]);
    }

    let hip = at(hipL);
    const pelvisR = compose(base, euler(pitch * 0.62, turn - twist, -bank * 0.72));
    const joint = (side) => add(hip, put(pelvisR, [side * 0.094, -0.032, 0]));

    // Resolve feet first and let the hips drop until planted legs can reach.
    let drop = 0;
    feet.forEach((f, i) => {
      for (const [u, g] of mixIn) {
        const t = g.feet[i];
        let goal = at([t[0], t[1], t[2]]);
        if (!airborne) {
          const h = ctx.ground(goal[0], goal[2], s.y).h;
          if (Math.abs(h - s.y) < 0.4) goal[1] += h - s.y;
        }
        f.ankle = mix3(f.ankle, goal, u); f.pitch = mix(f.pitch, t[3], u); f.grip *= 1 - u;
        f.flat = mix(f.flat, 0, u); f.yaw = mix(f.yaw, yaw, u);
      }
      f.ankle = add(pos, this.ankles[i].to(sub(f.ankle, pos), 15.5, dt));
      if (f.grip > 0.01) {
        const d = sub(joint(SIDES[i]), f.ankle), flat = d[0] ** 2 + d[2] ** 2;
        const max = Math.sqrt(Math.max(0.05, 0.868 ** 2 - flat));
        drop = Math.max(drop, clamp(d[1] - max, 0, 0.14) * f.grip);
      }
    });
    hip = add(hip, [0, -this.sink.to([drop], dt)[0], 0]);

    const spine = (share, extra) => compose(base, euler(pitch * share, turn + extra, -bank * share));
    const waistR = spine(0.80, -twist * 0.3), chestR = spine(1.0, counter);
    const waist = add(hip, mul(pelvisR[1], 0.085));
    const chest = add(waist, mul(waistR[1], 0.165));
    const neck = add(chest, mul(chestR[1], 0.262));

    // Head keeps the horizon and looks where the athlete is going or at the rival.
    const want = this.role === 'tagger' ? Math.atan2(opp[0], Math.max(0.3, opp[2]))
      : Math.atan2(roll, 1) * 1.1 + 0.25 * Math.atan2(opp[0], Math.max(1.5, Math.abs(opp[2])));
    look = this.look.to([clamp(want, -0.95, 0.95)], dt)[0];
    const gaze = put(base, [Math.sin(look), clamp(-0.05 - pitch * 0.10, -0.3, 0.12), Math.cos(look)]);
    const headUp = unit(add(mul(chestR[1], 0.38), add([0, 0.72, 0], mul(gaze, pitch > 0 ? 0.18 * pitch : 0))));
    const headR = frame(headUp, gaze);
    const skull = add(neck, mul(unit(add(mul(chestR[1], 0.6), mul(headUp, 0.4))), 0.115));
    const set = (b, p, r) => { this.world[b].p = p; this.world[b].r = r; };
    set(PELVIS, hip, pelvisR); set(ABDOMEN, waist, waistR); set(CHEST, chest, chestR);
    set(NECK, neck, frame(sub(skull, neck), base[2])); set(HEAD, skull, headR);

    SIDES.forEach((side, i) => {
      const o = LIMB + i * 7;
      // Leg
      const f = feet[i], root = joint(side);
      const footYaw = compose(this.yawFrame(f.yaw), euler(f.pitch - f.slope * f.flat, 0, 0));
      let pole = put(base, [side * 0.10 + bank * 0.25, 0.10, 1]);
      for (const [u, g] of mixIn) if (g.knees) pole = mix3(pole, put(base, g.knees[i]), u);
      const [knee, ankle, fold] = solve(root, f.ankle, pole, LEG, this.bends[i], 13 * dt);
      const bend = add(sub(knee, mul(add(root, ankle), 0.5)), mul(fold, 0.04));
      set(o + THIGH, root, frame(sub(knee, root), bend));
      set(o + SHIN, knee, frame(sub(ankle, knee), bend));
      set(o + FOOT, ankle, footYaw);
      const ball = add(ankle, put(footYaw, [0, -BALL_Y, BALL]));
      const toes = f.pitch > 0 ? -f.pitch * mix(0.35, 0.94, f.grip) : 0;
      set(o + TOE, ball, compose(footYaw, euler(toes, 0, 0)));

      // Arm
      const shoulder = add(chest, put(chestR, [side * 0.186, 0.196, -0.006]));
      const { alpha, flex, out } = arms[i];
      const upper = unit([side * out, -Math.cos(alpha), Math.sin(alpha)]);
      const lower = unit([side * (out * 0.6 - 0.34 * Math.max(0, Math.sin(alpha + flex))), -Math.cos(alpha + flex), Math.sin(alpha + flex)]);
      let wrist = add(shoulder, put(chestR, add(mul(upper, ARM[0]), mul(lower, ARM[1]))));
      let hint = put(chestR, sub(upper, mul(lower, 0.45)));
      const pull = grabs[i];
      if (pull > 1e-3) {
        const aim = unit(sub(add([ctx.opp.x, ctx.opp.y + 1.1, ctx.opp.z], [0, 0, 0]), shoulder));
        wrist = mix3(wrist, add(shoulder, mul(aim, 0.53)), pull * 0.92);
        hint = mix3(hint, put(base, [side * 0.8, -0.8, -0.1]), pull);
      }
      for (const [u, g] of mixIn) {
        wrist = mix3(wrist, at(g.hands[i]), u);
        hint = mix3(hint, put(base, g.poles[i]), u);
      }
      wrist = add(pos, this.wrists[i].to(sub(wrist, pos), 13, dt));
      const [elbow, hand, crook] = solve(shoulder, wrist, hint, ARM, this.bends[2 + i], 13 * dt);
      const back = sub(mul(add(shoulder, hand), 0.5), elbow);
      const front = add(back, mul(crook, -0.05));
      set(o + UPPER, shoulder, frame(sub(elbow, shoulder), front));
      const foreR = frame(sub(hand, elbow), front);
      set(o + FORE, elbow, foreR); set(o + HAND, hand, foreR);
    });
    this.info = { run, roll, pitch, yaw, feet, weight, speed };
    return this.world;
  }

  yawFrame(yaw) {
    const c = Math.cos(yaw), n = Math.sin(yaw);
    return [[n, 0, -c], [0, 1, 0], [c, 0, n]];
  }

  // One leg: planted on a fixed world point through stance, then a recovery swing.
  foot(i, side, { p, duty, stride, speed, run, fast, wide, yaw, base, pos, level, ground, still }) {
    const leg = this.legs[i];
    const at = (v) => add([pos[0], 0, pos[2]], put(base, v));
    const lateral = side * mix(0.105, 0.062, run) - wide;
    const front = mix(0.03, 0.40 * duty * stride, run);
    const back = front - duty * stride;
    const stand = side * mix(0.05, 0, run);
    const stance = p < duty, q = p / duty;
    const plantHere = () => {
      const z = stance ? mix(stand + 0.06, front - q * duty * stride, run) : front;
      leg.ball = at([lateral, 0, z]); leg.yaw = yaw + side * -0.06;
    };
    const lift = (qq) => mix(0, 1.0, ease((qq - 0.52) / 0.48)) * run;
    const ankleFrom = (ball, pitch, facing, h) => {
      const f = compose(this.yawFrame(facing), euler(pitch, 0, 0));
      return add([ball[0], h + BALL_Y, ball[2]], put(f, [0, 0, -BALL])).map((v, k) => (k === 1 ? v + (ANKLE - BALL_Y) * Math.cos(pitch) : v));
    };
    const heightAt = (x, z) => { const g = ground(x, z, level); return Math.abs(g.h - level) < 0.36 ? g : { h: level, gx: 0, gz: 0 }; };

    if (still < 0.4) { leg.planted = false; leg.ball = null; leg.off = null; }
    if (stance) {
      if (!leg.planted || !leg.ball) {
        plantHere();
        if (leg.swingBall) { leg.ball = [leg.swingBall[0], 0, leg.swingBall[2]]; }
        leg.planted = true; leg.age = 0;
      }
      // Standing or turning hard: let the shoe follow rather than stretch the leg.
      const want = at([lateral, 0, mix(stand + 0.06, front - q * duty * stride, run)]);
      const gap = Math.hypot(want[0] - leg.ball[0], want[2] - leg.ball[2]);
      const loose = 0.30 + 0.10 * run;
      if (gap > loose) leg.ball = mix3(leg.ball, [want[0], 0, want[2]], 1 - loose / gap);
      leg.yaw = clamp(leg.yaw, yaw - 0.55, yaw + 0.55);
      leg.turn = leg.yaw - yaw;
      const g = heightAt(leg.ball[0], leg.ball[2]);
      const pitch = lift(q);
      const ankle = ankleFrom(leg.ball, pitch, leg.yaw, g.h);
      const incline = Math.atan(g.gx * base[2][0] + g.gz * base[2][2]);
      ankle[1] -= Math.sin(incline) * BALL * Math.cos(pitch);
      leg.off = { d: null }; leg.last = { ankle, pitch };
      return { ankle, pitch, yaw: leg.yaw, grip: 1, flat: 1 - ease(pitch * 2), slope: incline };
    }
    const u = (p - duty) / (1 - duty);
    const k = mix(0.30, 1, ease(fast)) * run;
    const nominal = (x) => {
      const start = back - 0.02, end = front - BALL;
      // Rescale the drawn keys onto this speed's real toe-off and touchdown points.
      const z = swing(x, 1) * stride, z0 = SWING[0][1] * stride, z1 = SWING[6][1] * stride;
      return [lateral, ANKLE + (swing(x, 2) - 0.09) * k, z + mix(start - z0, end - z1, ease(x))];
    };
    const body = nominal(u);
    let world = at([body[0], 0, body[2]]);
    if (leg.planted) {
      leg.planted = false;
      const n = nominal(0), w = at([n[0], 0, n[2]]);
      const from = leg.last ? leg.last.ankle : world;
      const h0 = heightAt(w[0], w[2]).h + n[1];
      leg.off = { d: [dot(sub(from, w), base[0]), from[1] - h0, dot(sub(from, w), base[2])], pitch: (leg.last?.pitch ?? 0) - swing(0, 3) * run };
    }
    const fade = 1 - ease(u / 0.7), d = leg.off?.d;
    if (d) world = add(world, put(base, [d[0] * fade, 0, d[2] * fade]));
    const g = heightAt(world[0], world[2]);
    const ankle = [world[0], g.h + body[1] + (d ? d[1] * fade : 0), world[2]];
    const pitch = swing(u, 3) * mix(0.55, 1, fast) * run + (leg.off?.pitch ?? 0) * fade * 0.5;
    const flat = ease((u - 0.8) / 0.2);
    const incline = Math.atan(g.gx * base[2][0] + g.gz * base[2][2]);
    const fwd = this.yawFrame(yaw)[2];
    leg.swingBall = u > 0.8 ? add(ankle, mul(fwd, BALL)) : null;
    leg.last = { ankle, pitch };
    return { ankle, pitch, yaw: yaw + (leg.turn ?? 0) * fade - side * 0.06 * (1 - fade), grip: ease((u - 0.93) / 0.07) * 0.6, flat, slope: incline };
  }
}

const SHELL = 'shell', CORE = 'core', GLOW = 'glow';

export function buildBody(role) {
  const b = new Builder();
  const red = role === 'tagger';
  const main = red ? 0xe3142f : 0x0fb4ea, deep = red ? 0x8c0f22 : 0x0a6f9e, pale = 0xe9eef4;
  const dark = 0x1b212c, mid = 0x343d4b, steel = 0x8b97a6, light = red ? 0xffb3a8 : 0xb8f6ff;
  const loft = (m, bone, color, stations, o = {}) => b.loft(m, stations, { bone, color, ...o });

  // Pelvis and waist
  loft(CORE, PELVIS, dark, [[-0.115, 0.05, 0.07, 0.01], [-0.07, 0.125, 0.105], [0, 0.152, 0.118], [0.06, 0.137, 0.105], [0.10, 0.118, 0.092]], { power: 0.9, seg: 28 });
  loft(SHELL, PELVIS, deep, [[0.015, 0.158, 0.124], [0.034, 0.163, 0.128], [0.062, 0.152, 0.118], [0.074, 0.140, 0.108]], { power: 0.86, seg: 28 });
  for (const s of SIDES) loft(SHELL, PELVIS, main, [[-0.085, 0.030, 0.045, 0.02, s * 0.118], [-0.03, 0.046, 0.080, 0.01, s * 0.122], [0.028, 0.040, 0.070, 0, s * 0.126], [0.05, 0.012, 0.03, 0, s * 0.126]]);
  loft(CORE, ABDOMEN, dark, [[-0.02, 0.118, 0.090], [0.06, 0.116, 0.090], [0.15, 0.140, 0.104], [0.19, 0.150, 0.106]], { power: 0.9, seg: 28 });
  for (const y of [0.018, 0.072, 0.126]) loft(SHELL, ABDOMEN, y > 0.1 ? main : mid, [[y - 0.020, 0.060, 0.030, 0.076], [y, 0.078 + y * 0.12, 0.036, 0.080], [y + 0.020, 0.064, 0.030, 0.078]], { power: 0.8, seg: 18 });

  // Chest: V taper, collar, back plate
  loft(CORE, CHEST, dark, [[-0.02, 0.146, 0.104], [0.09, 0.176, 0.118], [0.185, 0.178, 0.110], [0.24, 0.100, 0.078], [0.272, 0.060, 0.058]], { power: 0.88, seg: 30 });
  loft(SHELL, CHEST, main, [[0.028, 0.140, 0.060, 0.052], [0.07, 0.170, 0.084, 0.050], [0.135, 0.186, 0.092, 0.044], [0.190, 0.168, 0.078, 0.034], [0.224, 0.104, 0.050, 0.028]], { power: 0.80, seg: 30 });
  loft(SHELL, CHEST, deep, [[0.00, 0.110, 0.050, -0.066], [0.09, 0.160, 0.066, -0.066], [0.175, 0.168, 0.062, -0.058], [0.226, 0.098, 0.036, -0.046]], { power: 0.80, seg: 26 });
  loft(SHELL, CHEST, pale, [[0.226, 0.082, 0.070, 0.004], [0.246, 0.080, 0.070, 0.002], [0.262, 0.066, 0.060, 0]], { power: 0.95, seg: 24 });
  for (const s of SIDES) b.rod(GLOW, [s * 0.030, 0.105, 0.139], [s * 0.112, 0.158, 0.119], 0.0065, { bone: CHEST, color: light, seg: 8 });
  b.rod(GLOW, [0, 0.030, -0.128], [0, 0.176, -0.122], 0.008, { bone: CHEST, color: light, seg: 8 });

  // Neck and helmet
  loft(CORE, NECK, dark, [[-0.03, 0.058, 0.058], [0.05, 0.051, 0.053], [0.13, 0.049, 0.052]]);
  loft(CORE, HEAD, 0x0a0e15, [[-0.118, 0.034, 0.045, 0.040], [-0.085, 0.074, 0.088, 0.018], [-0.02, 0.095, 0.116, 0.008], [0.05, 0.097, 0.120, 0.002], [0.09, 0.080, 0.100, -0.002], [0.118, 0.02, 0.02, -0.006]], { power: 0.92, seg: 30 });
  loft(SHELL, HEAD, main, [[0.038, 0.1005, 0.124, 0.001], [0.062, 0.103, 0.127, 0], [0.098, 0.084, 0.104, -0.004], [0.128, 0.046, 0.058, -0.008], [0.140, 0.004, 0.004, -0.010]], { power: 0.93, seg: 30 });
  loft(SHELL, HEAD, main, [[-0.095, 0.052, 0.044, -0.034], [-0.03, 0.097, 0.092, -0.036], [0.045, 0.102, 0.100, -0.026]], { power: 0.92, seg: 26 });
  loft(SHELL, HEAD, pale, [[-0.126, 0.026, 0.030, 0.066], [-0.104, 0.050, 0.040, 0.062], [-0.076, 0.060, 0.038, 0.064], [-0.066, 0.052, 0.030, 0.066]], { power: 0.82, seg: 20 });
  loft(SHELL, HEAD, pale, [[0.060, 0.016, 0.128, 0], [0.105, 0.016, 0.106, -0.004], [0.140, 0.014, 0.056, -0.010], [0.150, 0.004, 0.010, -0.012]], { power: 0.8, seg: 14 });
  for (const s of SIDES) {
    let prev = null;
    for (let k = 0; k <= 7; k++) {
      const a = k / 7 * 1.12, y = 0.004 + (red ? 0.020 : 0.010) * (k / 7) ** 1.5;
      const now = [s * Math.sin(a) * 0.099, y, 0.008 + Math.cos(a) * 0.119];
      if (prev) b.rod(GLOW, prev, now, 0.0105 - 0.0052 * (k / 7), { bone: HEAD, color: light, seg: 8 });
      prev = now;
    }
    b.rod(CORE, [s * 0.088, -0.016, -0.014], [s * 0.112, -0.016, -0.014], 0.034, { bone: HEAD, color: steel, seg: 18 });
  }

  SIDES.forEach((s, i) => {
    const o = LIMB + i * 7;
    const ball = (bone, r, color, sy = 1) => loft(CORE, bone, color, [-1, -0.72, 0, 0.72, 1].map((t) => [t * r * sy, r * Math.sqrt(Math.max(0.0001, 1 - t * t)), r * Math.sqrt(Math.max(0.0001, 1 - t * t))]), { seg: 16 });
    // Upper arm with deltoid cap
    ball(o + UPPER, 0.062, dark);
    loft(CORE, o + UPPER, dark, [[0, 0.050, 0.052], [0.12, 0.047, 0.050, 0.004], [0.22, 0.041, 0.043], [0.30, 0.036, 0.037]]);
    loft(SHELL, o + UPPER, main, [[-0.066, 0.020, 0.022], [-0.048, 0.056, 0.060], [0.00, 0.074, 0.077], [0.055, 0.069, 0.071], [0.088, 0.055, 0.058], [0.096, 0.046, 0.050]], { power: 0.9, seg: 24 });
    loft(SHELL, o + UPPER, deep, [[0.112, 0.050, 0.053, 0.004], [0.150, 0.053, 0.056, 0.006], [0.222, 0.046, 0.048, 0.002], [0.236, 0.040, 0.042]], { power: 0.92 });
    // Forearm and glove
    ball(o + FORE, 0.042, steel);
    loft(CORE, o + FORE, dark, [[0, 0.036, 0.037], [0.07, 0.042, 0.043], [0.18, 0.032, 0.033], [0.27, 0.026, 0.027]]);
    loft(SHELL, o + FORE, main, [[0.040, 0.040, 0.042], [0.062, 0.050, 0.051], [0.110, 0.050, 0.050], [0.200, 0.038, 0.039], [0.226, 0.033, 0.035]], { power: 0.88 });
    b.rod(GLOW, [s * 0.046, 0.085, 0], [s * 0.036, 0.195, 0], 0.0045, { bone: o + FORE, color: light, seg: 6 });
    loft(CORE, o + HAND, mid, [[-0.012, 0.027, 0.027], [0.03, 0.022, 0.038], [0.075, 0.022, 0.044], [0.100, 0.019, 0.041]], { power: 0.8 });
    loft(SHELL, o + HAND, pale, [[0.012, 0.026, 0.036], [0.05, 0.027, 0.045], [0.078, 0.023, 0.044]], { power: 0.75 });
    for (let k = 0; k < 4; k++) {
      const z = (k - 1.5) * 0.021, l = [0.062, 0.076, 0.072, 0.056][k];
      b.rod(CORE, [0, 0.094, z], [-s * 0.010, 0.094 + l * 0.55, z * 1.08], 0.0100, { bone: o + HAND, color: mid, seg: 8 });
      b.rod(CORE, [-s * 0.010, 0.094 + l * 0.52, z * 1.08], [-s * 0.028, 0.094 + l, z * 1.08], 0.0090, { bone: o + HAND, color: dark, seg: 8 });
    }
    b.rod(CORE, [0, 0.030, 0.034], [-s * 0.014, 0.078, 0.066], 0.0115, { bone: o + HAND, color: mid, seg: 8 });
    // Thigh
    ball(o + THIGH, 0.080, dark);
    loft(CORE, o + THIGH, dark, [[0, 0.078, 0.086], [0.12, 0.080, 0.090, 0.004], [0.28, 0.062, 0.070, 0.004], [0.40, 0.050, 0.054], [0.438, 0.047, 0.050]], { seg: 24 });
    loft(SHELL, o + THIGH, main, [[0.075, 0.066, 0.050, 0.038], [0.13, 0.080, 0.066, 0.034], [0.22, 0.074, 0.064, 0.030], [0.32, 0.058, 0.050, 0.026], [0.352, 0.044, 0.038, 0.026]], { power: 0.86, seg: 24 });
    loft(SHELL, o + THIGH, deep, [[0.10, 0.056, 0.040, -0.052, s * 0.012], [0.19, 0.062, 0.046, -0.044, s * 0.012], [0.31, 0.046, 0.034, -0.030, s * 0.008]], { power: 0.88 });
    b.rod(GLOW, [s * 0.083, 0.135, 0.012], [s * 0.065, 0.300, 0.014], 0.005, { bone: o + THIGH, color: light, seg: 6 });
    // Shin with knee guard and calf
    ball(o + SHIN, 0.054, steel);
    loft(CORE, o + SHIN, dark, [[0, 0.048, 0.050], [0.10, 0.052, 0.060, -0.010], [0.20, 0.047, 0.054, -0.010], [0.34, 0.034, 0.037, -0.002], [0.437, 0.031, 0.034]], { seg: 22 });
    loft(SHELL, o + SHIN, pale, [[-0.058, 0.026, 0.016, 0.044], [-0.030, 0.048, 0.030, 0.040], [0.020, 0.052, 0.034, 0.038], [0.052, 0.034, 0.022, 0.040]], { power: 0.82 });
    loft(SHELL, o + SHIN, main, [[0.070, 0.044, 0.036, 0.022], [0.110, 0.055, 0.045, 0.016], [0.220, 0.049, 0.040, 0.014], [0.340, 0.037, 0.031, 0.010], [0.372, 0.032, 0.027, 0.010]], { power: 0.84, seg: 22 });
    loft(SHELL, o + SHIN, deep, [[0.090, 0.040, 0.030, -0.044], [0.150, 0.046, 0.034, -0.044], [0.250, 0.036, 0.024, -0.034]], { power: 0.9 });
    // Shoe: midsole, upper, heel tab, toe box
    ball(o + FOOT, 0.040, dark);
    loft(SHELL, o + FOOT, pale, [[-0.083, 0.028, 0.011, -0.074], [-0.066, 0.041, 0.016, -0.074], [0.00, 0.040, 0.016, -0.074], [0.07, 0.046, 0.016, -0.074], [0.122, 0.047, 0.015, -0.074]], { axis: 'z', power: 0.7, seg: 22 });
    loft(CORE, o + FOOT, dark, [[-0.076, 0.026, 0.026, -0.034], [-0.056, 0.038, 0.042, -0.022], [-0.01, 0.040, 0.050, -0.016], [0.045, 0.041, 0.036, -0.030], [0.095, 0.043, 0.023, -0.045], [0.124, 0.043, 0.018, -0.050]], { axis: 'z', power: 0.88, seg: 22 });
    loft(SHELL, o + FOOT, main, [[-0.082, 0.020, 0.024, -0.034], [-0.062, 0.041, 0.034, -0.032], [-0.025, 0.043, 0.026, -0.040], [0.03, 0.045, 0.018, -0.049], [0.09, 0.047, 0.012, -0.055]], { axis: 'z', power: 0.8, seg: 22 });
    for (let k = 0; k < 3; k++) b.rod(SHELL, [-0.028, -0.004 - k * 0.012, 0.030 + k * 0.022], [0.028, -0.004 - k * 0.012, 0.030 + k * 0.022], 0.0045, { bone: o + FOOT, color: pale, seg: 6 });
    loft(SHELL, o + TOE, pale, [[-0.004, 0.047, 0.015, 0], [0.04, 0.046, 0.015, 0.001], [0.078, 0.034, 0.013, 0.004], [0.093, 0.012, 0.007, 0.007]], { axis: 'z', power: 0.75, seg: 22 });
    loft(SHELL, o + TOE, main, [[-0.006, 0.044, 0.019, 0.022], [0.035, 0.042, 0.017, 0.021], [0.070, 0.031, 0.011, 0.018], [0.086, 0.010, 0.005, 0.014]], { axis: 'z', power: 0.85, seg: 22 });
  });
  return b;
}

export class Athlete {
  constructor(role) {
    const build = buildBody(role);
    const red = role === 'tagger';
    this.rig = new Rig(role);
    this.group = new THREE.Group();
    const materials = {
      shell: new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.30, clearcoat: 0.7, clearcoatRoughness: 0.18, envMapIntensity: 1.15 }),
      core: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.58, envMapIntensity: 0.9 }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    };
    this.bones = Array.from({ length: BONES }, () => new THREE.Bone());
    this.skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()));
    const ghost = new THREE.MeshBasicMaterial({
      color: red ? 0x8c1f34 : 0x126682, depthFunc: THREE.GreaterDepth, depthWrite: false, fog: false, toneMapped: false,
      blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      // One layer per pixel, so overlapping limbs stay a flat silhouette.
      stencilWrite: true, stencilRef: red ? 1 : 2, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
    });
    const mesh = (geometry, material, order, shadow) => {
      const m = new THREE.SkinnedMesh(geometry, material);
      m.bindMode = THREE.DetachedBindMode;
      m.bind(this.skeleton, new THREE.Matrix4());
      m.boundingSphere = geometry.boundingSphere;
      m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = shadow; m.renderOrder = order;
      this.group.add(m);
      return m;
    };
    for (const key of ['shell', 'core']) {
      const geometry = build.geometry(key, true);
      // Drawn before the body, only where the arena hides it.
      mesh(geometry, ghost, 1, false);
      mesh(geometry, materials[key], 2, true);
    }
    mesh(build.geometry('glow', true), materials.glow, 2, false);
  }

  update(state, dt, ctx) {
    const world = this.rig.update(state, dt, ctx);
    world.forEach(({ p, r }, i) => {
      this.bones[i].matrixWorld.set(
        r[0][0], r[1][0], r[2][0], p[0], r[0][1], r[1][1], r[2][1], p[1], r[0][2], r[1][2], r[2][2], p[2], 0, 0, 0, 1);
    });
  }
}
