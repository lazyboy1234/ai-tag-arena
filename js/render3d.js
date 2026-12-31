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
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.22;
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060910);
    scene.fog = new THREE.Fog(0x060910, 26, 62);
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(lightRoom(), 0.02).texture;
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
    this.lead = this.leadMarker(scene);
    this.sparks = this.sparkPool(scene);
    this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.3, 140);
    this.cam = null; this.ground = null; this.clock = 0; this.shake = 0;
    this.resize();
  }

  backdrop(scene) {
    const c = document.createElement('canvas'); c.width = c.height = 1024;
    const g = c.getContext('2d');
    g.fillStyle = '#0a0f18'; g.fillRect(0, 0, 1024, 1024);
    for (let k = 0; k <= 64; k++) {
      g.fillStyle = k % 8 ? 'rgba(120,160,200,0.055)' : 'rgba(120,170,215,0.14)';
      g.fillRect(k * 16, 0, 1, 1024); g.fillRect(0, k * 16, 1024, 1);
    }
    const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(10.5, 10.5);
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

  leadMarker(scene) {
    const mat = (opacity) => new THREE.MeshBasicMaterial({ color: 0xff6a83, transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.012, 1), mat(0.9));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.32, 20).rotateX(Math.PI / 2), mat(0.95));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.27, 0.335, 40).rotateX(-Math.PI / 2), mat(0.95));
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.075, 24).rotateX(-Math.PI / 2), mat(0.95));
    const group = new THREE.Group(); group.add(line, cone, ring, dot);
    for (const m of group.children) m.renderOrder = 6;
    scene.add(group);
    return { group, line, cone, ring, dot };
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
    const w = window.innerWidth, h = window.innerHeight;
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
    const w = window.innerWidth, h = window.innerHeight;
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
    this.cam = null; this.aimLead = null;
  }

  // Direction from the look point to the camera, unit length.
  frameCamera(match, t, r, dt, menu) {
    const half = Math.max(this.arena.halfW, this.arena.halfD);
    let look, offset, rate = 2.6;
    if (menu) {
      const a = 0.62 + Math.sin(this.clock * 0.09) * 0.55, free = (window.innerWidth - Math.max(0, this.inset)) / window.innerHeight;
      const d = half * (this.portrait ? 3.3 : this.inset > 0 ? 3.5 * Math.max(1, 1.24 / free) : 2.9);
      look = new THREE.Vector3(0, 0.4, 0);
      offset = new THREE.Vector3(Math.sin(a) * 0.80, 0.56, Math.cos(a) * 0.80).multiplyScalar(d);
      rate = 9;
    } else {
      const me = match.human === 'tagger' ? t : r, other = me === t ? r : t;
      const own = match.human ? 0.70 : 0.5;
      const sep = Math.hypot(t.x - r.x, t.z - r.z);
      look = new THREE.Vector3(me.x * own + other.x * (1 - own), 0.75 + (me.y * own + other.y * (1 - own)) * 0.75, me.z * own + other.z * (1 - own));
      // Fixed court heading for players so the controls never rotate; a slow drift for viewers.
      const a = match.human ? 0 : 0.30 + Math.sin(this.clock * 0.16 + (match.cameraPhase ?? 0)) * 0.34;
      const lift = match.human ? (this.portrait ? 1.02 : 0.90) : 0.50;
      const fit = this.portrait ? 1.36 : 1;
      const d = clamp((match.human ? 13.2 : 9.4) + Math.max(0, sep - 3.2) * (match.human ? 0.62 : 0.98), 9, 25) * fit;
      offset = new THREE.Vector3(Math.sin(a), lift, Math.cos(a)).normalize().multiplyScalar(d);
      const lim = half * 0.80;
      look.x = clamp(look.x, -lim, lim); look.z = clamp(look.z, -lim, lim);
    }
    if (!this.cam) this.cam = { look: look.clone(), offset: offset.clone() };
    const k = 1 - Math.exp(-rate * dt), k2 = 1 - Math.exp(-rate * 0.55 * dt);
    this.cam.look.lerp(look, menu ? 1 : k); this.cam.offset.lerp(offset, menu ? 1 : k2);
    this.camera.position.copy(this.cam.look).add(this.cam.offset);
    this.camera.lookAt(this.cam.look);
    const away = this.cam.offset.length();
    this.scene.fog.near = 12 + away; this.scene.fog.far = 48 + away;
  }

  render(match, view, dt, opts, menu) {
    if (this.arena !== match.arena) this.setArena(match.arena);
    if (match.bout !== this.bout) { this.bout = match.bout; this.restart(); }
    this.clock += dt;
    const { tagger: t, runner: r } = view;
    const live = match.frozen ? 0 : dt;
    this.athletes.tagger.update(t, live, { opp: r, ground: this.ground });
    this.athletes.runner.update(r, live, { opp: t, ground: this.ground });

    for (const ev of match.fx.splice(0)) this.burst(ev.x, ev.y, ev.z, ev.color, ev.count, ev.power);
    this.stepSparks(dt);
    this.dust.rotation.y = this.clock * 0.006;

    for (const [role, a] of [['tagger', t], ['runner', r]]) {
      const g = this.ground(a.x, a.z, a.y), trail = this.trails[role], ring = this.rings[role];
      if (!match.frozen) trail.push([a.x, Math.max(a.y, 0) + 0.035, a.z, this.clock]);
      trail.mesh.visible = opts.trails; trail.draw(this.clock, 1.35, 0.8);
      ring.position.set(a.x, Math.max(g.h, 0) + 0.022, a.z);
      ring.rotation.set(-Math.PI / 2 - Math.atan(g.slope), 0, 0);
      ring.material.opacity = match.human === role ? 0.95 : 0.42;
      ring.visible = Math.abs(g.h - a.surface) < 0.4;
    }

    // The aim itself switches in one tick when the runner's speed does; only the drawn marker glides between them.
    const lead = this.lead, off = { x: view.aim.x - r.x, z: view.aim.z - r.z }, glide = 1 - Math.exp(-live / 0.07);
    if (!this.aimLead) this.aimLead = { ...off };
    this.aimLead.x += (off.x - this.aimLead.x) * glide; this.aimLead.z += (off.z - this.aimLead.z) * glide;
    const aim = { x: r.x + this.aimLead.x, z: r.z + this.aimLead.z };
    lead.group.visible = opts.predict && !match.finished && !menu;
    if (lead.group.visible) {
      const y1 = this.ground(aim.x, aim.z, r.y).h + 0.05, from = new THREE.Vector3(t.x, t.y + 0.10, t.z), to = new THREE.Vector3(aim.x, y1, aim.z);
      const span = from.distanceTo(to), dir = to.clone().sub(from).normalize();
      from.addScaledVector(dir, Math.min(0.55, span * 0.3)); to.addScaledVector(dir, -Math.min(0.5, span * 0.3));
      lead.line.position.copy(from).lerp(to, 0.5); lead.line.scale.z = Math.max(0.01, from.distanceTo(to));
      lead.line.lookAt(to); lead.cone.position.copy(to); lead.cone.lookAt(to.clone().add(dir));
      lead.ring.position.set(aim.x, y1, aim.z); lead.dot.position.copy(lead.ring.position);
    }
    this.frameCamera(match, t, r, dt, menu);
    this.renderer.render(this.scene, this.camera);
  }
}
