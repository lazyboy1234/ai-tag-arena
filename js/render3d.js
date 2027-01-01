// Studio, cameras and match graphics. Reads interpolated physics state only.
import * as THREE from '../vendor/three.module.min.js';
import { Stage } from './arena.js';
import { Athlete } from './athlete.js';
import { makeGround } from './geometry.js';

const RED = 0xff4d6d, CYAN = 0x22d3ee;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Soft light boxes for the metal to reflect.
function lightRoom() {
  const room = new THREE.Scene();
  const panel = (color, power, w, h, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m);
  };
  room.add(new THREE.Mesh(new THREE.SphereGeometry(30, 24, 16), new THREE.MeshBasicMaterial({ color: 0x0b111b, side: THREE.BackSide })));
  const ground = new THREE.Mesh(new THREE.CircleGeometry(29, 32), new THREE.MeshBasicMaterial({ color: 0x141c28 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -6; room.add(ground);
  panel(0xfff4e4, 9, 9, 5, 7, 13, 8);
  panel(0xdcecff, 5, 14, 3, -12, 8, 5);
  panel(0x5fd8ff, 5, 5, 9, -13, 3, -11);
  panel(0xffc79a, 3, 4, 8, 15, 3, -7);
  panel(0xffffff, 4, 12, 1.2, 0, 15, -6);
  return room;
}

// Flat ribbon that fades toward its tail.
class Ribbon {
  constructor(max, width, color) {
    this.max = max; this.half = width / 2; this.points = [];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 6), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(max * 8), 4));
    const index = [];
    for (let i = 0; i < max - 1; i++) { const k = i * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    this.color = new THREE.Color(color);
  }

  push(p) {
    const last = this.points[this.points.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[2] - last[2]) < 0.06) last[3] = p[3];
    else this.points.push(p);
  }

  draw(now, life, alpha) {
    while (this.points.length && now - this.points[0][3] > life) this.points.shift();
    while (this.points.length > this.max) this.points.shift();
    const { position, color } = this.mesh.geometry.attributes, c = this.color, pts = this.points, n = pts.length;
    let nx = 0, nz = 1;
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz);
      if (l > 1e-4) { nx = -dz / l; nz = dx / l; }
      const t = clamp(1 - (now - p[3]) / life, 0, 1), w = this.half * (0.25 + 0.75 * t), k = alpha * t * t;
      position.setXYZ(i * 2, p[0] + nx * w, p[1], p[2] + nz * w);
      position.setXYZ(i * 2 + 1, p[0] - nx * w, p[1], p[2] - nz * w);
      color.setXYZW(i * 2, c.r, c.g, c.b, k); color.setXYZW(i * 2 + 1, c.r, c.g, c.b, k);
    }
    this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
    position.needsUpdate = color.needsUpdate = true;
  }
}

function softDot() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class ArenaRenderer {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.22;
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060910);
    scene.fog = new THREE.Fog(0x060910, 26, 62);
    const pmrem = new THREE.PMREMGenerator(r), room = lightRoom(), lit = pmrem.fromScene(room, 0.02);
    scene.environment = lit.texture;
    // Only the finished reflection map is ever read again.
    pmrem.dispose();
    room.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    const spent = r.properties.get(lit), gl = r.getContext();
    gl.deleteFramebuffer(spent.__webglFramebuffer); gl.deleteRenderbuffer(spent.__webglDepthbuffer);
    scene.environmentIntensity = 0.62;

    scene.add(new THREE.HemisphereLight(0xa9cdf5, 0x121a26, 0.75));
    const key = this.key = new THREE.DirectionalLight(0xfff1de, 2.7);
    key.castShadow = true;
    const phone = Math.min(window.innerWidth, window.innerHeight) < 600;
    key.shadow.mapSize.set(phone ? 2048 : 4096, phone ? 2048 : 4096);
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.025; key.shadow.radius = 3;
    scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(0x57c8ff, 1.15); rim.position.set(-14, 9, -12); scene.add(rim);
    const warm = new THREE.DirectionalLight(0xff9a6b, 0.35); warm.position.set(14, 6, -10); scene.add(warm);

    this.backdrop(scene);
    this.stage = new Stage(scene);
    this.athletes = { tagger: new Athlete('tagger'), runner: new Athlete('runner') };
    this.trails = { tagger: new Ribbon(110, 0.17, RED), runner: new Ribbon(110, 0.17, CYAN) };
    this.rings = {};
    for (const role of ['tagger', 'runner']) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.51, 48), new THREE.MeshBasicMaterial({
        color: role === 'tagger' ? RED : CYAN, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      ring.rotation.order = 'YXZ'; ring.renderOrder = 4;
      this.rings[role] = ring;
      scene.add(this.athletes[role].group, this.trails[role].mesh, ring);
    }
    this.sparks = this.sparkPool(scene);
    this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.3, 140);
    this.cam = null; this.ground = null; this.clock = 0; this.shake = 0;
    this.resize();
  }

  backdrop(scene) {
    const c = document.createElement('canvas'); c.width = c.height = 128;   // one repeat of the grid
    const g = c.getContext('2d');
    g.fillStyle = '#0a0f18'; g.fillRect(0, 0, 128, 128);
    for (let k = 0; k < 8; k++) {
      g.fillStyle = k % 8 ? 'rgba(120,160,200,0.055)' : 'rgba(120,170,215,0.14)';
      g.fillRect(k * 16, 0, 1, 128); g.fillRect(0, k * 16, 128, 1);
    }
    const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(84, 84);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(240, 240, 96, 96), new THREE.MeshStandardMaterial({ map, roughness: 0.85, envMapIntensity: 0.3 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.17; floor.receiveShadow = true;
    scene.add(floor);
    const dust = new Float32Array(420 * 3);
    let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let k = 0; k < 420; k++) { dust[k * 3] = (rnd() - 0.5) * 44; dust[k * 3 + 1] = rnd() * 9; dust[k * 3 + 2] = (rnd() - 0.5) * 44; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(dust, 3));
    this.dust = new THREE.Points(geo, new THREE.PointsMaterial({ map: softDot(), color: 0x9cc9ee, size: 0.075, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.dust.frustumCulled = false;
    scene.add(this.dust);
  }

  sparkPool(scene) {
    const n = 160, geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).fill(-50), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const points = new THREE.Points(geo, new THREE.PointsMaterial({ map: softDot(), size: 0.17, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    points.frustumCulled = false; points.renderOrder = 7; scene.add(points);
    return { points, live: Array.from({ length: n }, () => ({ life: 0 })), next: 0, seed: 11 };
  }

  burst(x, y, z, hex, count = 12, power = 1) {
    const s = this.sparks, c = new THREE.Color(hex);
    const rnd = () => { s.seed = (s.seed * 16807) % 2147483647; return s.seed / 2147483647; };
    for (let k = 0; k < count; k++) {
      const a = rnd() * 6.283, v = (0.6 + rnd() * 2.2) * power;
      s.live[s.next] = { p: [x, y, z], v: [Math.cos(a) * v, (0.6 + rnd() * 1.9) * power, Math.sin(a) * v], life: 0.5, c };
      s.next = (s.next + 1) % s.live.length;
    }
  }

  stepSparks(dt) {
    const { position, color } = this.sparks.points.geometry.attributes;
    this.sparks.live.forEach((q, k) => {
      if (q.life <= 0) { position.setXYZ(k, 0, -50, 0); return; }
      q.life -= dt; q.v[1] -= 6.5 * dt;
      for (let j = 0; j < 3; j++) q.p[j] += q.v[j] * dt;
      const a = clamp(q.life * 2, 0, 1) ** 1.5;
      position.setXYZ(k, ...q.p); color.setXYZ(k, q.c.r * a, q.c.g * a, q.c.b * a);
    });
    position.needsUpdate = color.needsUpdate = true;
  }

  resize() {
    const w = this.width = window.innerWidth, h = this.height = window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.portrait = this.camera.aspect < 0.8;
    this.camera.fov = this.portrait ? 52 : 38;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.inset = -1;
    this.cam = null;
  }

  // Keeps the court centred in the space the menu panel leaves free.
  setInset(left) {
    if (this.inset === left) return;
    this.inset = left;
    const w = this.width, h = this.height;
    if (left) this.camera.setViewOffset(w, h, -left / 2, 0, w, h); else this.camera.clearViewOffset();
  }

  setArena(arena) {
    this.arena = arena;
    this.stage.show(arena);
    this.ground = makeGround(arena);
    const key = this.key, half = Math.max(arena.halfW, arena.halfD) * 1.32;
    key.position.set(9, 22, 11);
    Object.assign(key.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 2, far: 52 });
    key.shadow.camera.updateProjectionMatrix();
    this.cam = null;
  }

  // Call on every new bout so no trail, pose or camera carries across the cut.
  restart() {
    for (const role of ['tagger', 'runner']) { this.athletes[role].rig.reset(); this.trails[role].points.length = 0; }
    for (const particle of this.sparks.live) particle.life = 0;
  }
}
