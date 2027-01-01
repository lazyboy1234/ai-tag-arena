// Builds each court from the embedded WASM map. Every solid keeps its physics size and place.
import * as THREE from '../vendor/three.module.min.js';
import { Builder } from './geometry.js';

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(size, metres, draw, { color = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'), size, random(size + metres * 97));
  const t = new THREE.CanvasTexture(canvas);
  t.onUpdate = () => { canvas.width = canvas.height = 0; };   // uploaded: free the source picture
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metres, 1 / metres);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const speckle = (g, n, rnd, count, lo, hi, alpha) => {
  for (let k = 0; k < count; k++) {
    const v = Math.round(lo + rnd() * (hi - lo));
    g.fillStyle = `rgba(${v},${v},${v},${alpha})`;
    g.fillRect(rnd() * n, rnd() * n, 1 + rnd() * 2, 1 + rnd() * 2);
  }
};

function materials() {
  const matFloor = canvasTexture(1024, 4, (g, n, rnd) => {
    g.fillStyle = '#262e3b'; g.fillRect(0, 0, n, n);
    speckle(g, n, rnd, 26000, 20, 120, 0.10);
    const cell = n / 16;
    for (let k = 0; k <= 16; k++) {
      const major = k % 4 === 0;
      g.fillStyle = major ? 'rgba(150,186,222,0.30)' : 'rgba(150,186,222,0.075)';
      const w = major ? 3 : 1.5;
      g.fillRect(k * cell - w / 2, 0, w, n); g.fillRect(0, k * cell - w / 2, n, w);
    }
    g.fillStyle = 'rgba(180,220,255,0.55)';
    for (let x = 0; x <= 4; x++) for (let y = 0; y <= 4; y++) {
      g.fillRect(x * n / 4 - 9, y * n / 4 - 1.5, 18, 3); g.fillRect(x * n / 4 - 1.5, y * n / 4 - 9, 3, 18);
    }
  });
  const ply = canvasTexture(1024, 1.2, (g, n, rnd) => {
    g.fillStyle = '#b98a58'; g.fillRect(0, 0, n, n);
    for (let k = 0; k < 420; k++) {
      const y = rnd() * n, amp = 3 + rnd() * 9, f = 1 + Math.floor(rnd() * 2), ph = rnd() * 6.28;
      g.strokeStyle = rnd() < 0.5 ? `rgba(92,58,28,${0.05 + rnd() * 0.13})` : `rgba(238,200,150,${0.04 + rnd() * 0.12})`;
      g.lineWidth = 0.8 + rnd() * 2.6;
      g.beginPath();
      for (let x = 0; x <= n; x += 32) g.lineTo(x, y + Math.sin(x / n * 6.283 * f + ph) * amp);
      g.stroke();
    }
    speckle(g, n, rnd, 5000, 40, 90, 0.10);
  });
  const steel = canvasTexture(512, 0.8, (g, n, rnd) => {
    g.fillStyle = '#c9d1da'; g.fillRect(0, 0, n, n);
    for (let k = 0; k < 900; k++) {
      const v = rnd() < 0.5 ? 255 : 70;
      g.fillStyle = `rgba(${v},${v},${v},${0.02 + rnd() * 0.05})`;
      g.fillRect(0, rnd() * n, n, 0.6 + rnd() * 1.6);
    }
  });
  const panel = canvasTexture(1024, 2, (g, n, rnd) => {
    g.fillStyle = '#aeb9c7'; g.fillRect(0, 0, n, n);
    speckle(g, n, rnd, 16000, 40, 235, 0.07);
    for (let k = 0; k < 60; k++) {
      g.strokeStyle = `rgba(30,36,46,${0.05 + rnd() * 0.10})`;
      g.lineWidth = 0.7 + rnd();
      const x = rnd() * n, y = rnd() * n, a = rnd() * 6.28, l = 20 + rnd() * 90;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  });
  const grip = canvasTexture(128, 0.125, (g, n) => {
    g.fillStyle = '#9aa6b6'; g.fillRect(0, 0, n, n);
    // Tread plate: alternating raised lozenges. Two by two is the whole pattern.
    for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) {
      g.save();
      g.translate((x + 0.5) * n / 2, (y + 0.5) * n / 2);
      g.rotate((x + y) % 2 ? Math.PI / 4 : -Math.PI / 4);
      g.fillStyle = 'rgba(20,26,36,0.55)'; g.beginPath(); g.ellipse(2, 3, 22, 6, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(240,246,255,0.75)'; g.beginPath(); g.ellipse(0, 0, 21, 5, 0, 0, 7); g.fill();
      g.restore();
    }
  });
  const hazard = canvasTexture(256, 0.56, (g, n) => {
    g.fillStyle = '#f5a312'; g.fillRect(0, 0, n, n);
    g.fillStyle = '#12161e';
    for (let k = -1; k < 3; k++) {
      g.beginPath(); g.moveTo(k * n, 0); g.lineTo((k + 0.5) * n, 0); g.lineTo((k - 0.5) * n, n); g.lineTo((k - 1) * n, n); g.fill();
    }
  });
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  return {
    floor: std({ map: matFloor, roughness: 0.74, metalness: 0.10, envMapIntensity: 0.5 }),
    ply: std({ map: ply, roughness: 0.56, metalness: 0.0, envMapIntensity: 0.6 }),
    steel: std({ map: steel, roughness: 0.34, metalness: 0.86, envMapIntensity: 1.1 }),
    panel: std({ map: panel, roughness: 0.62, metalness: 0.22, envMapIntensity: 0.7 }),
    grip: std({ map: grip, roughness: 0.48, metalness: 0.55, envMapIntensity: 0.9 }),
    hazard: std({ map: hazard, roughness: 0.5, metalness: 0.1 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  };
}

const CYAN = 0x22d3ee, AMBER = 0xffab2e, SLATE = 0x3c485a, DARK = 0x232b38, STEEL = 0xaeb8c4;

const local = (o) => new THREE.Matrix4().makeRotationY(-o.yaw).setPosition(o.x, 0, o.z);
const place = (m, x, y, z, rx = 0, ry = 0, rz = 0) => m.clone().multiply(
  new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));

// Solid tower or terrace: recessed panels behind steel posts, beams and diagonal braces.
function tower(b, o, terrace) {
  const m = local(o), w = o.sx, d = o.sz, h = o.y_top, t = 0.13;
  b.box('panel', w - 0.18, h - 0.10, d - 0.18, { color: DARK, matrix: place(m, 0, (h - 0.10) / 2, 0) });
  b.box('grip', w, 0.10, d, { color: terrace ? 0x8c97a6 : 0x7d899a, bevel: 0.012, matrix: place(m, 0, h - 0.05, 0) });
  const faces = [[w, d, 0], [w, d, Math.PI], [d, w, Math.PI / 2], [d, w, -Math.PI / 2]];
  for (const [span, depth, ry] of faces) {
    const f = m.clone().multiply(new THREE.Matrix4().makeRotationY(ry)), z = depth / 2;
    const bays = Math.max(2, Math.round(span / 1.25));
    for (const y of terrace ? [0.06, 0.42, 0.78, h - 0.16] : [0.06, h * 0.5, h - 0.16]) {
      b.box('steel', span - 0.02, 0.10, 0.07, { color: STEEL, bevel: 0.01, matrix: place(f, 0, y, z - 0.036) });
    }
    for (let k = 1; k < bays; k++) b.box('steel', 0.09, h - 0.12, 0.06, { color: STEEL, bevel: 0.01, matrix: place(f, -span / 2 + k * span / bays, (h - 0.12) / 2, z - 0.045) });
    if (!terrace) for (let k = 0; k < bays; k++) {
      const x0 = -span / 2 + k * span / bays + 0.08, x1 = x0 + span / bays - 0.16, up = k % 2 ? 1 : 0;
      for (const [lo, hi] of [[0.12, h * 0.5 - 0.06], [h * 0.5 + 0.06, h - 0.22]]) {
        b.rod('steel', [x0, up ? lo : hi, z - 0.062], [x1, up ? hi : lo, z - 0.062], 0.020, { color: 0x7e8a98, seg: 8, matrix: f });
      }
    }
    b.box('glow', span - 0.10, 0.026, 0.012, { color: terrace ? 0x0e8ea6 : CYAN, bevel: 0, matrix: place(f, 0, h - 0.115, z - 0.004) });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box('steel', t, h - 0.10, t, { color: STEEL, matrix: place(m, sx * (w / 2 - t / 2), (h - 0.10) / 2, sz * (d / 2 - t / 2)) });
  }
}

// Elevated span with open air below: tread plate, side trim and visible cross beams.
function bridge(b, o) {
  const m = local(o), w = o.sx, d = o.sz, h = o.y_top, low = o.y_bottom, deep = h - low;
  b.box('grip', w, 0.07, d - 0.16, { color: 0x8794a5, bevel: 0.006, matrix: place(m, 0, h - 0.035, 0) });
  for (const s of [-1, 1]) {
    b.box('steel', w, deep, 0.08, { color: STEEL, bevel: 0.012, matrix: place(m, 0, low + deep / 2, s * (d / 2 - 0.04)) });
    b.box('glow', w - 0.06, 0.036, 0.012, { color: AMBER, bevel: 0, matrix: place(m, 0, low + deep * 0.52, s * (d / 2 - 0.001)) });
  }
  const n = Math.max(3, Math.round(w / 0.62));
  for (let k = 0; k <= n; k++) b.box('steel', 0.08, deep - 0.075, d - 0.17, { color: 0x79859a, bevel: 0.01, matrix: place(m, -w / 2 + 0.06 + k * (w - 0.12) / n, low + (deep - 0.075) / 2, 0) });
  // Painted lane marks the clear run underneath.
  for (let k = 0; k < 4; k++) {
    const x = -w / 2 + (k + 0.5) * w / 4;
    for (const s of [-1, 1]) b.box('glow', 0.30, 0.004, 0.045, { color: 0x8a5c14, bevel: 0, matrix: place(m, x, 0.004, s * (d / 2)) });
  }
}

function ramp(b, o) {
  const m = local(o), w = o.sx, d = o.sz, dir = o.ramp_dir === '+z' ? 1 : -1, low = o.rise_from, top = o.y_top;
  const wedge = (width, y0, y1, mat, color, x = 0, inset = 0) => {
    // Profile in (z, y), extruded across x.
    const z0 = -dir * (d / 2 - inset), z1 = dir * (d / 2 - inset);
    const pts = [[z0, 0], [z1, 0], [z1, y1], [z0, Math.max(y0, 0.001)]].map(([z, y]) => new THREE.Vector2(-z, y));
    if (dir > 0) pts.reverse();
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: width, bevelEnabled: false });
    geo.translate(0, 0, -width / 2);
    geo.rotateY(Math.PI / 2);
    b.add(mat, geo.index ? geo.toNonIndexed() : geo, { color, matrix: place(m, x, 0, 0) });
  };
  const run = Math.hypot(d, top - low), angle = -dir * Math.atan((top - low) / d);
  const on = (u, lift) => [dir * (u - 0.5) * d, low + (top - low) * u + lift];
  wedge(w - 0.14, low - 0.05, top - 0.05, 'panel', DARK, 0, 0.02);
  const sheet = (x, width, thick, mat, color, lift, u = 0.5, length = run) => {
    const [z, y] = on(u, lift);
    b.box(mat, width, thick, length, { color, bevel: 0.004, matrix: place(m, x, y - thick / 2 / Math.cos(angle), z, angle) });
  };
  sheet(0, w - 0.16, 0.05, 'ply', 0xffffff, 0);
  for (const s of [-1, 1]) {
    sheet(s * (w / 2 - 0.04), 0.08, 0.13, 'steel', STEEL, 0);
    sheet(s * (w / 2 - 0.0005), 0.010, 0.022, 'glow', AMBER, -0.055);
    // Upright ribs down the open side of the wedge.
    for (let k = 1; k < 6; k++) {
      const [z, y] = on(k / 6, -0.12);
      if (y > 0.12) b.box('steel', 0.05, y, 0.07, { color: 0x8995a5, bevel: 0.008, matrix: place(m, s * (w / 2 - 0.045), y / 2, z) });
    }
    b.box('steel', 0.05, 0.08, d - 0.1, { color: 0x8995a5, bevel: 0.008, matrix: place(m, s * (w / 2 - 0.045), 0.04, 0) });
  }
  const rows = Math.max(4, Math.round(run / 0.5));
  for (let k = 1; k < rows; k++) sheet(0, w - 0.34, 0.012, 'panel', 0x2a303a, 0.004, k / rows, 0.055);
}

// Long tall walls carry a bright running band at chest height: the sign for a wall run.
function wall(b, o) {
  const m = local(o), w = o.sx, d = o.sz, h = o.y_top, run = w >= 1.8 && h > 2;
  b.box('panel', w - 0.05, h - 0.06, d - 0.08, { color: 0x4a586d, matrix: place(m, 0, h / 2, 0) });
  const bays = Math.max(1, Math.round(w / 2.6)), bay = (w - 0.18) / bays;
  for (let k = 0; k <= bays; k++) b.box('steel', 0.09, h - 0.07, d, { color: STEEL, matrix: place(m, -w / 2 + 0.045 + k * (w - 0.09) / bays, (h - 0.07) / 2, 0) });
  for (const s of [-1, 1]) for (let k = 0; k < bays; k++) {
    const x = -w / 2 + 0.09 + (k + 0.5) * bay, width = bay - 0.20, z = s * (d / 2 - 0.030);
    b.box('panel', width, 0.78, 0.03, { color: 0x33404f, matrix: place(m, x, 0.66, z) });
    b.box('panel', width, 0.62, 0.03, { color: run ? 0x2f8ea3 : 0x5d6d84, matrix: place(m, x, 1.56, z) });
    if (h > 2.6) b.box('panel', width, h - 2.34, 0.03, { color: 0x46556a, matrix: place(m, x, 2.06 + (h - 2.34) / 2, z) });
    for (const y of run ? [1.19, 1.93] : [1.15]) b.box('glow', width, 0.022, 0.012, { color: run ? CYAN : 0x1aa9c4, bevel: 0, matrix: place(m, x, y, s * (d / 2 - 0.022)) });
  }
  b.box('steel', w, 0.09, d, { color: 0xc4ccd6, matrix: place(m, 0, h - 0.045, 0) });
  b.box('steel', w, 0.08, d, { color: 0x7e8a99, matrix: place(m, 0, 0.04, 0) });
}

// Jump pad: a sprung disc with bright rings. Level with the floor, as in the physics.
function pad(b, [x, y, z, r]) {
  const m = new THREE.Matrix4().setPosition(x, y, z), disc = (kind, size, top, color) => b.rod(kind, [0, 0, 0], [0, top, 0], size, { color, seg: 40, matrix: m });
  disc('steel', r, 0.030, 0x5c6878); disc('glow', r - 0.05, 0.034, CYAN); disc('panel', r - 0.12, 0.038, 0x1b2532);
  disc('glow', r - 0.32, 0.042, 0x19a5bf); disc('panel', r - 0.38, 0.046, 0x1b2532); disc('glow', r - 0.68, 0.050, 0xbdf8ff);
}
// A soft column of light over every pad, so it can be found from across the court.
// Light adds up after the screen's brightness curve, so each ring is set in screen brightness.
function beams(pads) {
  const at = [], tint = [], index = [], c = new THREE.Color(), N = 24, ROWS = 5, H = 1.7;
  for (const [x, y, z, r] of pads) {
    const n = at.length / 3;
    for (let k = 0; k <= N; k++) for (let j = 0; j < ROWS; j++) {
      const w = k / N * Math.PI * 2, h = j / (ROWS - 1), size = (r - 0.08) * (1 + 0.12 * h), glow = 0.17 * (1 - h) ** 1.8;
      c.setRGB(0.15 * glow, 0.85 * glow, glow, THREE.SRGBColorSpace);
      at.push(x + Math.cos(w) * size, y + 0.05 + H * h, z + Math.sin(w) * size); tint.push(c.r, c.g, c.b);
      if (k < N && j < ROWS - 1) { const i = n + k * ROWS + j; index.push(i, i + ROWS, i + 1, i + 1, i + ROWS, i + ROWS + 1); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  return g;
}

function vault(b, o) {
  const m = local(o), w = o.sx, d = o.sz, h = o.y_top;
  b.box('ply', w - 0.08, h - 0.20, d - 0.08, { color: 0xc9b69c, matrix: place(m, 0, (h - 0.20) / 2 + 0.05, 0) });
  b.box('panel', w, 0.13, d, { color: 0x232a36, bevel: 0.035, matrix: place(m, 0, h - 0.065, 0) });
  b.box('glow', w - 0.02, 0.022, d + 0.0, { color: AMBER, bevel: 0, matrix: place(m, 0, h - 0.155, 0) });
  for (const s of [-1, 1]) {
    b.box('steel', 0.07, h - 0.13, d - 0.01, { color: STEEL, matrix: place(m, s * (w / 2 - 0.04), (h - 0.13) / 2, 0) });
    b.box('hazard', w - 0.36, 0.13, 0.012, { bevel: 0, matrix: place(m, 0, 0.42, s * (d / 2 - 0.036)) });
  }
}

function bar(b, o) {
  const m = local(o), r = o.post_radius, x = o.sx / 2 - 0.09, mid = (o.y_bottom + o.y_top) / 2;
  b.box('hazard', o.sx - 0.30, o.y_top - o.y_bottom, o.sz, { bevel: 0.03, matrix: place(m, 0, mid, 0) });
  b.box('glow', o.sx - 0.34, 0.016, 0.05, { color: AMBER, bevel: 0, matrix: place(m, 0, o.y_bottom + 0.001, 0) });
  for (const s of [-1, 1]) {
    b.rod('steel', [s * x, 0, 0], [s * x, o.y_top, 0], r * 0.82, { color: STEEL, seg: 20, matrix: m });
    b.rod('steel', [s * x, 0, 0], [s * x, 0.05, 0], r, { color: 0x6d7887, seg: 20, matrix: m });
    b.rod('steel', [s * x, o.y_bottom - 0.03, 0], [s * x, o.y_top, 0], r, { color: 0x8b96a5, seg: 20, matrix: m });
  }
}

function pillar(b, o) {
  const m = local(o), r = o.radius, h = o.y_top;
  b.rod('panel', [0, 0, 0], [0, h - 0.04, 0], r - 0.02, { color: 0x536279, seg: 36, matrix: m });
  for (const [y, t] of [[0.07, 0.14], [h - 0.06, 0.12]]) b.rod('steel', [0, y - t / 2, 0], [0, y + t / 2, 0], r, { color: STEEL, seg: 36, matrix: m });
  b.rod('hazard', [0, 0.92, 0], [0, 1.14, 0], r - 0.008, { seg: 36, matrix: m });
  b.rod('glow', [0, h - 0.17, 0], [0, h - 0.145, 0], r - 0.004, { color: CYAN, seg: 36, matrix: m });
}

const KIND = { deck: (b, o) => tower(b, o, false), stair_block: (b, o) => tower(b, o, true), bridge, ramp, wall, box: vault, bar, pillar };

export class Stage {
  constructor(scene) {
    this.scene = scene;
    this.materials = materials();
    this.group = null;
  }

  show(arena) {
    if (this.current === arena.id) return;
    this.current = arena.id;
    if (this.group) {
      this.scene.remove(this.group);
      for (const mesh of this.group.children) mesh.geometry.dispose();
    }
    this.group = this.build(arena);
    this.scene.add(this.group);
  }

  build(arena) {
    const b = new Builder(), W = arena.width, D = arena.depth, still = new THREE.Matrix4();
    // Obstacles are grouped into nine tiles, so tiles behind the camera are never drawn.
    const tiles = new Map(), third = (v, size) => Math.min(2, Math.max(0, Math.floor((v / size + 0.5) * 3)));
    const tile = (x, z) => { const k = third(x, W) * 3 + third(z, D); if (!tiles.has(k)) tiles.set(k, new Builder()); return tiles.get(k); };
    b.box('floor', W, 0.16, D, { bevel: 0.0, matrix: place(still, 0, -0.08, 0) });
    // Boundary light and kerb sit outside the playable edge.
    for (const s of [-1, 1]) {
      b.box('glow', W + 0.10, 0.02, 0.05, { color: 0xdff8ff, bevel: 0, matrix: place(still, 0, 0.012, s * (D / 2 + 0.025)) });
      b.box('glow', 0.05, 0.02, D, { color: 0xdff8ff, bevel: 0, matrix: place(still, s * (W / 2 + 0.025), 0.012, 0) });
      b.box('panel', W + 0.62, 0.20, 0.22, { color: 0x1f2733, bevel: 0, matrix: place(still, 0, 0.0, s * (D / 2 + 0.18)) });
      b.box('panel', 0.22, 0.20, D + 0.14, { color: 0x1f2733, bevel: 0, matrix: place(still, s * (W / 2 + 0.18), 0.0, 0) });
      b.box('glow', W + 0.56, 0.016, 0.010, { color: 0x0f7f95, bevel: 0, matrix: place(still, 0, 0.045, s * (D / 2 + 0.292)) });
      b.box('glow', 0.010, 0.016, D + 0.56, { color: 0x0f7f95, bevel: 0, matrix: place(still, s * (W / 2 + 0.292), 0.045, 0) });
    }
    for (const o of arena.obstacles) {
      if (!KIND[o.kind]) throw new Error(`Unknown obstacle kind: ${o.kind}`);
      KIND[o.kind](tile(o.x, o.z), o);
    }
    for (const p of arena.pads) pad(tile(p[0], p[2]), p);
    const group = new THREE.Group();
    for (const part of [...tiles.values(), b]) for (const key of part.groups.keys()) {
      const mesh = new THREE.Mesh(part.geometry(key), this.materials[key]);
      mesh.castShadow = key !== 'glow' && key !== 'floor';
      mesh.receiveShadow = key !== 'glow';
      // Floors last: most of the floor sits behind something.
      if (part === b) mesh.renderOrder = 1;
      group.add(mesh);
    }
    const light = new THREE.Mesh(beams(arena.pads), this.beam ??= new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false, toneMapped: false }));
    light.renderOrder = 3; group.add(light);
    return group;
  }
}
