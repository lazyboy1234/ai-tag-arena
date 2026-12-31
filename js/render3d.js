// Three.js 3D Stadium Renderer for World Chase Tag Quad & Playground Park.
import * as THREE from '../vendor/three.module.min.js';

function makeRobotMesh(role, isPlayer) {
  const g = new THREE.Group();
  const bodyColor = role === 'tagger' ? 0xe11d48 : isPlayer ? 0x06b6d4 : 0x38bdf8;
  const darkColor = role === 'tagger' ? 0x7f1d1d : 0x0e4f63;
  const glowColor = role === 'tagger' ? 0xff4d6d : 0x67e8f9;

  const matBody = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.34, metalness: 0.25 });
  const matDark = new THREE.MeshStandardMaterial({ color: darkColor, roughness: 0.5, metalness: 0.35 });
  const matJoint = new THREE.MeshStandardMaterial({ color: 0x161b26, roughness: 0.55, metalness: 0.4 });
  const matVisor = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: glowColor, emissiveIntensity: 1.9, roughness: 0.1 });

  const bodyPivot = new THREE.Group();
  g.add(bodyPivot);

  // Pelvis & Torso
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.22), matDark);
  hips.position.y = 0.86; hips.castShadow = true;
  bodyPivot.add(hips);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.26), matBody);
  torso.position.y = 1.18; torso.castShadow = true;
  bodyPivot.add(torso);

  // Head + Glowing Visor
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), matBody);
  head.position.y = 1.58; head.castShadow = true;
  bodyPivot.add(head);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.065, 0.09), matVisor);
  visor.position.set(0, 1.59, 0.14);
  bodyPivot.add(visor);

  // Limbs with shoulder/hip pivots
  const mkLimb = (w, h, x, y, mat) => {
    const p = new THREE.Group();
    p.position.set(x, y, 0);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(w, h, 4, 8), mat);
    m.position.y = -h * 0.5 - w * 0.5;
    m.castShadow = true;
    p.add(m);
    return p;
  };
  const armL = mkLimb(0.065, 0.42, -0.27, 1.38, matBody);
  const armR = mkLimb(0.065, 0.42, 0.27, 1.38, matBody);
  const legL = mkLimb(0.075, 0.56, -0.12, 0.84, matJoint);
  const legR = mkLimb(0.075, 0.56, 0.12, 0.84, matJoint);
  bodyPivot.add(armL, armR, legL, legR);

  // Ground indicator ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.54, 24),
    new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: isPlayer ? 0.85 : 0.55, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  g.add(ring);

  return { group: g, bodyPivot, armL, armR, legL, legR, ring, matBody, matDark, matVisor };
}

// Flat ribbon on the ground that fades toward its tail.
class Ribbon {
  constructor(max, width) {
    this.max = max; this.half = width / 2;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 6), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(max * 8), 4));
    const index = [];
    for (let i = 0; i < max - 1; i++) { const k = i * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
    }));
    this.mesh.frustumCulled = false;
    this.color = new THREE.Color();
  }

  set(points, hex, alpha) {
    const { position, color } = this.mesh.geometry.attributes;
    const n = Math.min(points.length, this.max);
    const c = this.color.set(hex);
    let nx = 0, nz = 1;
    for (let i = 0; i < n; i++) {
      const p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz);
      if (l > 1e-4) { nx = -dz / l; nz = dx / l; }
      const t = n > 1 ? i / (n - 1) : 1, w = this.half * (0.35 + 0.65 * t);
      position.setXYZ(i * 2, p.x + nx * w, p.y, p.z + nz * w);
      position.setXYZ(i * 2 + 1, p.x - nx * w, p.y, p.z - nz * w);
      color.setXYZW(i * 2, c.r, c.g, c.b, alpha * t * t);
      color.setXYZW(i * 2 + 1, c.r, c.g, c.b, alpha * t * t);
    }
    this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
    position.needsUpdate = color.needsUpdate = true;
  }
}

const POSE_KEYS = ['bodyPivot', 'armL', 'armR', 'legL', 'legR'];
function easePose(rec, ease) {
  POSE_KEYS.forEach((key, i) => {
    const o = rec[key];
    const was = rec.shown?.[i];
    if (was) {
      o.rotation.set(...['x', 'y', 'z'].map((k, j) => was[j] + (o.rotation[k] - was[j]) * ease));
      o.position.y = was[3] + (o.position.y - was[3]) * ease;
    }
  });
  rec.shown = POSE_KEYS.map((key) => {
    const { rotation: q, position } = rec[key];
    return [q.x, q.y, q.z, position.y];
  });
}

export class ArenaRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070a10);
    this.scene.fog = new THREE.FogExp2(0x070a10, 0.019);

    this.camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.2, 120);
    this.camPos = new THREE.Vector3(0, 14, 13);
    this.camLook = new THREE.Vector3(0, 0.8, 0);

    // Stadium Lighting
    const hemi = new THREE.HemisphereLight(0x8ec5ff, 0x101826, 0.95);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff5e8, 2.2);
    key.position.set(8, 20, 10);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 2; key.shadow.camera.far = 45;
    const d = 14;
    key.shadow.camera.left = -d; key.shadow.camera.right = d;
    key.shadow.camera.top = d; key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x38bdf8, 0.9);
    rim.position.set(-12, 10, -10);
    this.scene.add(rim);

    this.arenaGroup = new THREE.Group();
    this.actorGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    this.scene.add(this.arenaGroup, this.actorGroup, this.fxGroup);

    this.actors = new Map();
    this.predLines = new Map();
    this.trails = new Map();
    this.particles = [];
    this.currentArenaId = null;
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.portrait = this.camera.aspect < 0.8;
    this.camera.fov = this.portrait ? 58 : 44;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  buildArena(arena) {
    if (this.currentArenaId === arena.id) return;
    this.currentArenaId = arena.id;
    while (this.arenaGroup.children.length) this.arenaGroup.remove(this.arenaGroup.children[0]);

    const W = arena.halfW * 2, D = arena.halfD * 2;
    // Outer dark arena studio floor
    const outer = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70),
      new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.9 })
    );
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02;
    this.arenaGroup.add(outer);

    // Court mat floor
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(W, 0.12, D),
      new THREE.MeshStandardMaterial({ color: arena.floorColor, roughness: 0.78, metalness: 0.08 })
    );
    floor.position.y = -0.06; floor.receiveShadow = true;
    this.arenaGroup.add(floor);

    // Subtle turf grid + bright boundary frame
    const grid = new THREE.GridHelper(Math.max(W, D), Math.round(Math.max(W, D)), 0x2c3b52, 0x1e293b);
    grid.position.y = 0.008;
    this.arenaGroup.add(grid);

    const lineMat = new THREE.MeshBasicMaterial({ color: arena.lineColor });
    const addBorder = (w, d, x, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), lineMat);
      m.position.set(x, 0.012, z);
      this.arenaGroup.add(m);
    };
    addBorder(W + 0.12, 0.1, 0, -arena.halfD);
    addBorder(W + 0.12, 0.1, 0, arena.halfD);
    addBorder(0.1, D, -arena.halfW, 0);
    addBorder(0.1, D, arena.halfW, 0);

    // Low perimeter truss rail (visual boundary like WCT)
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xaab8c8, metalness: 0.76, roughness: 0.28 });
    const plyMat = new THREE.MeshStandardMaterial({ color: 0xc2986b, roughness: 0.65, metalness: 0.05 });
    const slateMat = new THREE.MeshStandardMaterial({ color: 0x2b3648, roughness: 0.58, metalness: 0.18 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.52, metalness: 0.22 });
    const accentCyan = new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x0891b2, emissiveIntensity: 0.85 });
    const accentAmber = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xb45309, emissiveIntensity: 0.85 });

    for (const o of arena.obstacles) {
      if (o.kind === 'box') {
        const body = new THREE.Mesh(new THREE.BoxGeometry(o.w, o.h, o.d), slateMat);
        body.position.set(o.x, o.h * 0.5, o.z);
        body.castShadow = true; body.receiveShadow = true;
        this.arenaGroup.add(body);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(o.w + 0.03, 0.07, o.d + 0.03), o.top === 'ply' ? plyMat : accentCyan);
        cap.position.set(o.x, o.h - 0.02, o.z);
        cap.receiveShadow = true;
        this.arenaGroup.add(cap);
      } else if (o.kind === 'wall') {
        const wMesh = new THREE.Mesh(new THREE.BoxGeometry(o.w, o.h, o.d), wallMat);
        wMesh.position.set(o.x, o.h * 0.5, o.z);
        wMesh.castShadow = true; wMesh.receiveShadow = true;
        this.arenaGroup.add(wMesh);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(o.w + 0.04, 0.07, o.d + 0.04), accentCyan);
        strip.position.set(o.x, o.h, o.z);
        this.arenaGroup.add(strip);
      } else if (o.kind === 'pillar') {
        const pMesh = new THREE.Mesh(new THREE.CylinderGeometry(o.r, o.r, o.h, 18), wallMat);
        pMesh.position.set(o.x, o.h * 0.5, o.z);
        pMesh.castShadow = true; pMesh.receiveShadow = true;
        this.arenaGroup.add(pMesh);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(o.r + 0.02, o.r + 0.02, 0.09, 18), accentAmber);
        band.position.set(o.x, o.h - 0.14, o.z);
        this.arenaGroup.add(band);
      } else if (o.kind === 'underbar') {
        // Real galvanized steel WCT pipe gate (2 vertical legs + horizontal crossbar with bright amber warning band!)
        const horiz = o.w >= o.d;
        const len = horiz ? o.w : o.d;
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, len, 12), steelMat);
        bar.rotation.z = horiz ? Math.PI / 2 : 0;
        bar.rotation.x = horiz ? 0 : Math.PI / 2;
        bar.position.set(o.x, o.clearance + 0.06, o.z);
        bar.castShadow = true;
        this.arenaGroup.add(bar);

        const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, len * 0.35, 12), accentAmber);
        stripe.rotation.copy(bar.rotation);
        stripe.position.copy(bar.position);
        this.arenaGroup.add(stripe);

        const posts = horiz
          ? [[o.x - o.w * 0.5, o.z], [o.x + o.w * 0.5, o.z]]
          : [[o.x, o.z - o.d * 0.5], [o.x, o.z + o.d * 0.5]];
        for (const [px, pz] of posts) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, o.h + 0.12, 10), steelMat);
          post.position.set(px, (o.h + 0.12) * 0.5, pz);
          post.castShadow = true;
          this.arenaGroup.add(post);
        }
      } else if (o.kind === 'ramp') {
        // Extruded triangular wedge ramp
        const shape = new THREE.Shape();
        if (o.dir === '+x') {
          shape.moveTo(-o.w * 0.5, 0); shape.lineTo(o.w * 0.5, 0); shape.lineTo(o.w * 0.5, o.h); shape.closePath();
        } else {
          shape.moveTo(-o.w * 0.5, 0); shape.lineTo(o.w * 0.5, 0); shape.lineTo(-o.w * 0.5, o.h); shape.closePath();
        }
        const geo = new THREE.ExtrudeGeometry(shape, { depth: o.d, bevelEnabled: false });
        geo.translate(0, 0, -o.d * 0.5);
        const rMesh = new THREE.Mesh(geo, plyMat);
        rMesh.position.set(o.x, 0, o.z);
        rMesh.castShadow = true; rMesh.receiveShadow = true;
        this.arenaGroup.add(rMesh);
      }
    }
  }

  spawnDust(x, y, z, color) {
    const hex = color === 'red' ? 0xf43f5e : color === 'amber' ? 0xfbbf24 : 0x67e8f9;
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.08 + Math.random() * 0.06, 6, 6),
        new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.78 })
      );
      m.position.set(x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.3);
      this.fxGroup.add(m);
      this.particles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 2.8,
        vy: 1.0 + Math.random() * 1.6,
        vz: (Math.random() - 0.5) * 2.8,
        life: 0.34,
      });
    }
  }

  syncActors(match) {
    const liveIds = new Set(match.agents.map((a) => a.id));
    for (const [id, rec] of this.actors) {
      if (!liveIds.has(id)) {
        this.actorGroup.remove(rec.group);
        this.actors.delete(id);
      }
    }
    for (const [id, obj] of this.predLines) {
      if (!liveIds.has(id)) { this.fxGroup.remove(obj.line, obj.dot); this.predLines.delete(id); }
    }
    for (const [id, line] of this.trails) {
      if (!liveIds.has(id)) { this.fxGroup.remove(line.mesh); this.trails.delete(id); }
    }

    for (const a of match.agents) {
      let rec = this.actors.get(a.id);
      if (!rec) {
        rec = makeRobotMesh(a.role, a === match.player);
        this.actorGroup.add(rec.group);
        this.actors.set(a.id, rec);
      }
      // Update color if tag-back swapped role!
      const wantBody = a.role === 'tagger' ? 0xe11d48 : a === match.player ? 0x06b6d4 : 0x38bdf8;
      if (rec.matBody.color.getHex() !== wantBody) {
        rec.matBody.color.setHex(wantBody);
        rec.matVisor.emissive.setHex(a.role === 'tagger' ? 0xff4d6d : 0x67e8f9);
        rec.ring.material.color.setHex(a.role === 'tagger' ? 0xff4d6d : 0x67e8f9);
      }

      rec.group.position.set(a.x, a.y, a.z);
      // yaw in sim is atan2(vz, vx); Three.js +Z forward corresponds to rotation.y = PI/2 - yaw
      // Ease the drawn facing so a hard cut never flips the body in one frame.
      const face = Math.PI * 0.5 - a.yaw, off = face - (rec.face ?? face);
      rec.face = face - Math.atan2(Math.sin(off), Math.cos(off)) * 0.62;
      rec.group.rotation.y = rec.face;

      const spd = Math.hypot(a.vx, a.vz);
      const run = Math.min(1, spd / 6.5);
      const sw = Math.sin(a.stridePhase) * 0.85 * run;

      // Expressive parkour poses: dive, slide, vault, hesi-lean, sprint!
      if (a.diveT > 0) {
        rec.bodyPivot.position.y = -0.35;
        rec.bodyPivot.rotation.set(1.22, 0, 0);
        rec.armL.rotation.x = -2.4; rec.armR.rotation.x = -2.6;
        rec.legL.rotation.x = 0.35; rec.legR.rotation.x = -0.2;
      } else if (a.diveRecT > 0) {
        // Belly down after a missed dive, then push back up.
        const down = Math.min(1, a.diveRecT / 0.24);
        rec.bodyPivot.position.y = -0.62 * down;
        rec.bodyPivot.rotation.set(0.3 + 1.15 * down, 0, 0);
        rec.armL.rotation.x = -0.9 - 0.8 * down; rec.armR.rotation.x = -0.9 - 0.6 * down;
        rec.legL.rotation.x = 0.1; rec.legR.rotation.x = -0.6 * (1 - down);
      } else if (a.slideT > 0) {
        rec.bodyPivot.position.y = -0.64;
        rec.bodyPivot.rotation.set(-1.12, 0, 0.25);
        rec.legL.rotation.x = -0.3; rec.legR.rotation.x = 0.65;
        rec.armL.rotation.x = 0.7; rec.armR.rotation.x = -0.8;
      } else if (a.vaultT > 0) {
        rec.bodyPivot.position.y = 0.05;
        rec.bodyPivot.rotation.set(0.55, 0, 0.55);
        rec.legL.rotation.x = -1.1; rec.legR.rotation.x = -0.85;
        rec.armL.rotation.x = -1.35; rec.armR.rotation.x = 0.5;
      } else if (a.pose === 3) {
        rec.bodyPivot.position.y = 0;
        rec.bodyPivot.rotation.set(0.2, 0, 0);
        rec.legL.rotation.x = -1.0; rec.legR.rotation.x = 0.5;
        rec.armL.rotation.x = 0.7; rec.armR.rotation.x = -1.3;
      } else if (a.hesiPhase === 1) {
        // Low explosive basketball/WCT shoulder drop feint!
        rec.bodyPivot.position.y = -0.24;
        rec.bodyPivot.rotation.set(0.45, 0, 0.52);
        rec.legL.rotation.x = 0.45; rec.legR.rotation.x = -0.55;
        rec.armL.rotation.x = -0.6; rec.armR.rotation.x = 0.75;
      } else {
        rec.bodyPivot.position.y = Math.abs(Math.sin(a.stridePhase)) * 0.08 * run;
        rec.bodyPivot.rotation.set(0.18 + run * 0.24, 0, -a.leanRoll);
        rec.legL.rotation.x = sw;
        rec.legR.rotation.x = -sw;
        // Tagger reaches hands forward when closing in
        const opp = match.nearestOpponent(a);
        const reach = a.role === 'tagger' && opp ? Math.max(0, 1 - Math.hypot(opp.x - a.x, opp.z - a.z) / 2.6) : 0;
        rec.armL.rotation.x = -sw * 0.9 * (1 - reach) - 1.45 * reach;
        rec.armR.rotation.x = sw * 0.9 * (1 - reach) - 1.45 * reach;
      }
      easePose(rec, 0.38);
    }
  }

  render(match, opts, isMenu) {
    this.buildArena(match.arena);
    this.syncActors(match);

    // Consume dust events
    for (const ev of match.events) {
      if (ev.type === 'dust') this.spawnDust(ev.x, ev.y, ev.z, ev.color);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= 1 / 60;
      p.mesh.position.x += p.vx / 60;
      p.mesh.position.y += p.vy / 60;
      p.mesh.position.z += p.vz / 60;
      p.vy -= 5.0 / 60;
      p.mesh.material.opacity = Math.max(0, p.life * 2.2);
      if (p.life <= 0) { this.fxGroup.remove(p.mesh); this.particles.splice(i, 1); }
    }

    // Lead vectors (viewer telemetry) + target rings
    for (const a of match.agents) {
      const showPred = opts.predict && a.role === 'tagger';
      let obj = this.predLines.get(a.id);
      if (showPred) {
        if (!obj) {
          const line = new THREE.Mesh(
            new THREE.BoxGeometry(0.05, 0.02, 1),
            new THREE.MeshBasicMaterial({ color: 0xff5a76, transparent: true, opacity: 0.85, toneMapped: false })
          );
          const dot = new THREE.Mesh(
            new THREE.RingGeometry(0.24, 0.34, 18),
            new THREE.MeshBasicMaterial({ color: 0xf43f5e, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
          );
          dot.rotation.x = -Math.PI / 2;
          this.fxGroup.add(line, dot);
          obj = { line, dot };
          this.predLines.set(a.id, obj);
        }
        const from = new THREE.Vector3(a.x, a.y + 0.45, a.z), to = new THREE.Vector3(a.predX, 0.12, a.predZ);
        obj.line.position.copy(from).lerp(to, 0.5);
        obj.line.scale.z = Math.max(0.01, from.distanceTo(to));
        obj.line.lookAt(to);
        obj.dot.position.set(a.predX, 0.05, a.predZ);
        obj.line.visible = true; obj.dot.visible = true;
      } else if (obj) {
        obj.line.visible = false; obj.dot.visible = false;
      }

      // Trails
      let tr = this.trails.get(a.id);
      if (opts.trails && a.trail.length > 2) {
        if (!tr) {
          tr = new Ribbon(40, 0.2);
          this.fxGroup.add(tr.mesh);
          this.trails.set(a.id, tr);
        }
        tr.set(a.trail, a.role === 'tagger' ? 0xff4d6d : 0x22d3ee, 0.7);
        tr.mesh.visible = true;
      } else if (tr) {
        tr.mesh.visible = false;
      }
    }

    // Dynamic WCT broadcast camera
    if (isMenu) {
      const ang = performance.now() * 0.00022;
      const dist = match.arena.halfW * 2.15;
      this.camera.position.set(Math.sin(ang) * dist, match.arena.halfW * 1.42, Math.cos(ang) * dist);
      this.camera.lookAt(0, 0.5, 0);
    } else {
      const p = match.player;
      const near = match.nearestOpponent(p);
      // A player steers from their own body; a demo is watched, so it frames both agents.
      const own = p.isPlayer ? (this.portrait ? 0.62 : 0.72) : 0.52;
      const focusX = near ? p.x * own + near.x * (1 - own) : p.x;
      const focusZ = near ? p.z * own + near.z * (1 - own) : p.z;
      const sep = near ? Math.hypot(p.x - near.x, p.z - near.z) : 5;
      const wide = this.portrait && near ? Math.min(7, Math.abs(p.x - near.x) * 1.1) : 0;
      const lift = Math.min(14.5, Math.max(8.8, 7.6 + sep * 0.45) + wide);
      const back = lift * 0.86;
      // Hold the frame over the court when a chase runs along the boundary.
      const hold = (v, m) => Math.max(-m, Math.min(m, v));
      const lookX = hold(focusX, match.arena.halfW * (this.portrait ? 0.85 : 0.5));
      const lookZ = hold(focusZ, match.arena.halfD * 0.5);
      const wantPos = new THREE.Vector3(lookX * 0.85, lift, lookZ * 0.85 + back);
      const wantLook = new THREE.Vector3(lookX, 0.75 + p.y * 0.4, lookZ);
      this.camPos.lerp(wantPos, 0.085);
      this.camLook.lerp(wantLook, 0.12);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    }

    this.renderer.render(this.scene, this.camera);
  }
}
