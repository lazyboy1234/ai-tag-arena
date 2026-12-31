// Real obstacle tag arenas modeled after World Chase Tag (WCT Quad) and Urban Parkour Playgrounds.
// Coordinates: X right, Z forward/down-screen, Y up (metres).

export const ARENAS = {
  quad: {
    id: 'quad',
    name: 'WCT Quad Arena',
    note: '12m pro obstacle court: vault boxes, duck-under bars, Mountain deck.',
    halfW: 6.4,
    halfD: 6.4,
    floorColor: 0x1a2230,
    lineColor: 0xdbe7f5,
    spawns: {
      runner: { x: 0, z: 4.9 },
      taggers: [
        { x: 0, z: -4.9 },
        { x: -4.8, z: -3.2 },
        { x: 4.8, z: -3.2 },
      ],
      crowd: [
        { x: -4.6, z: 4.5 },
        { x: 4.6, z: 4.5 },
        { x: -4.9, z: 0.4 },
        { x: 4.9, z: 0.4 },
      ],
    },
    obstacles: [
      // Central signature platform: The Mountain (two-tier step + elevated perch)
      { id: 'mountain_base', name: 'The Mountain', kind: 'box', x: 0, z: 0, w: 2.3, d: 2.1, h: 0.95, top: 'ply' },
      { id: 'mountain_peak', name: 'Mountain Peak', kind: 'box', x: 0, z: -0.25, w: 1.35, d: 1.1, h: 1.55, top: 'ply' },

      // The Sisters: twin tall blind-corner walls on left & right of center for feints/loops
      { id: 'sister_l', name: 'The Sisters', kind: 'wall', x: -3.25, z: -0.5, w: 0.34, d: 2.5, h: 1.95 },
      { id: 'sister_r', name: 'The Sisters', kind: 'wall', x: 3.25, z: 0.5, w: 0.34, d: 2.5, h: 1.95 },

      // The Ridge: steel overhead crossbars you can SLIDE UNDER (h < 1.12m) or VAULT OVER
      { id: 'ridge_north', name: 'The Ridge', kind: 'underbar', x: 0, z: -2.65, w: 2.6, d: 0.24, clearance: 1.12, h: 1.28 },
      { id: 'ridge_south', name: 'The Ridge', kind: 'underbar', x: 0, z: 2.65, w: 2.6, d: 0.24, clearance: 1.12, h: 1.28 },
      { id: 'ridge_west', name: 'Side Rail', kind: 'underbar', x: -4.75, z: 1.65, w: 0.24, d: 2.1, clearance: 1.12, h: 1.28 },
      { id: 'ridge_east', name: 'Side Rail', kind: 'underbar', x: 4.75, z: -1.65, w: 0.24, d: 2.1, clearance: 1.12, h: 1.28 },

      // The Lazy Boy & Tilted Vault Boxes: low-mid blocks for speed vaults & hard cuts
      { id: 'lazyboy_sw', name: 'The Lazy Boy', kind: 'box', x: -2.75, z: 3.35, w: 1.65, d: 1.0, h: 0.88, top: 'ply' },
      { id: 'lazyboy_ne', name: 'Tilted Cube', kind: 'box', x: 2.75, z: -3.35, w: 1.65, d: 1.0, h: 0.88, top: 'ply' },
      { id: 'loading_nw', name: 'Loading Bay', kind: 'box', x: -3.55, z: -3.55, w: 1.5, d: 1.35, h: 1.05, top: 'slate' },
      { id: 'loading_se', name: 'Loading Bay', kind: 'box', x: 3.55, z: 3.55, w: 1.5, d: 1.35, h: 1.05, top: 'slate' },

      // Corner speed-pivot pillars
      { id: 'pillar_nw', name: 'Pivot Post', kind: 'pillar', x: -1.85, z: -4.4, r: 0.34, h: 2.0 },
      { id: 'pillar_se', name: 'Pivot Post', kind: 'pillar', x: 1.85, z: 4.4, r: 0.34, h: 2.0 },
    ],
  },

  playground: {
    id: 'playground',
    name: 'Playground Park',
    note: '18m multi-level climber tower, ramps, monkey bars, tunnel arches & boxes.',
    halfW: 9.2,
    halfD: 9.2,
    floorColor: 0x16242c,
    lineColor: 0x7dd3fc,
    spawns: {
      runner: { x: 0, z: 7.2 },
      taggers: [
        { x: 0, z: -7.2 },
        { x: -6.8, z: -5.2 },
        { x: 6.8, z: -5.2 },
      ],
      crowd: [
        { x: -6.8, z: 6.4 },
        { x: 6.8, z: 6.4 },
        { x: -7.2, z: 0.0 },
        { x: 7.2, z: 0.0 },
      ],
    },
    obstacles: [
      // Central Playground Climber Deck + twin sloped ramps up & down
      { id: 'deck_center', name: 'Climber Deck', kind: 'box', x: 0, z: 0, w: 3.4, d: 2.8, h: 1.35, top: 'ply' },
      { id: 'ramp_west', name: 'West Ramp', kind: 'ramp', x: -3.2, z: 0, w: 3.0, d: 1.6, h: 1.35, dir: '+x' },
      { id: 'ramp_east', name: 'East Ramp', kind: 'ramp', x: 3.2, z: 0, w: 3.0, d: 1.6, h: 1.35, dir: '-x' },

      // Monkey-Bar Underbar Tunnels (slide underneath or vault over)
      { id: 'monkey_n', name: 'Monkey Bar', kind: 'underbar', x: 0, z: -4.2, w: 3.4, d: 0.26, clearance: 1.12, h: 1.30 },
      { id: 'monkey_s', name: 'Monkey Bar', kind: 'underbar', x: 0, z: 4.2, w: 3.4, d: 0.26, clearance: 1.12, h: 1.30 },
      { id: 'monkey_nw', name: 'Side Bar', kind: 'underbar', x: -5.8, z: -3.2, w: 2.4, d: 0.24, clearance: 1.12, h: 1.28 },
      { id: 'monkey_se', name: 'Side Bar', kind: 'underbar', x: 5.8, z: 3.2, w: 2.4, d: 0.24, clearance: 1.12, h: 1.28 },

      // Playground Vault Benches & Boxes
      { id: 'bench_sw', name: 'Vault Bench', kind: 'box', x: -4.6, z: 4.6, w: 2.2, d: 0.95, h: 0.85, top: 'ply' },
      { id: 'bench_ne', name: 'Vault Bench', kind: 'box', x: 4.6, z: -4.6, w: 2.2, d: 0.95, h: 0.85, top: 'ply' },
      { id: 'step_nw', name: 'Jump Block', kind: 'box', x: -3.6, z: -5.8, w: 1.7, d: 1.4, h: 1.0, top: 'slate' },
      { id: 'step_se', name: 'Jump Block', kind: 'box', x: 3.6, z: 5.8, w: 1.7, d: 1.4, h: 1.0, top: 'slate' },
      { id: 'box_w', name: 'Side Box', kind: 'box', x: -6.8, z: 2.1, w: 1.4, d: 1.9, h: 0.92, top: 'ply' },
      { id: 'box_e', name: 'Side Box', kind: 'box', x: 6.8, z: -2.1, w: 1.4, d: 1.9, h: 0.92, top: 'ply' },

      // Tall Playground Wall Panels (line-of-sight juke walls)
      { id: 'wall_nw', name: 'Slide Wall', kind: 'wall', x: -6.2, z: -6.0, w: 0.36, d: 2.4, h: 2.0 },
      { id: 'wall_se', name: 'Slide Wall', kind: 'wall', x: 6.2, z: 6.0, w: 0.36, d: 2.4, h: 2.0 },
      { id: 'wall_sw', name: 'Corner Wall', kind: 'wall', x: -1.8, z: 6.6, w: 2.2, d: 0.34, h: 1.85 },
      { id: 'wall_ne', name: 'Corner Wall', kind: 'wall', x: 1.8, z: -6.6, w: 2.2, d: 0.34, h: 1.85 },

      // Concrete Pillars for 360 ankle-breaker loops
      { id: 'p1', name: 'Pillar', kind: 'pillar', x: -3.2, z: 2.6, r: 0.42, h: 2.1 },
      { id: 'p2', name: 'Pillar', kind: 'pillar', x: 3.2, z: -2.6, r: 0.42, h: 2.1 },
      { id: 'p3', name: 'Pillar', kind: 'pillar', x: -6.8, z: -0.6, r: 0.40, h: 2.1 },
      { id: 'p4', name: 'Pillar', kind: 'pillar', x: 6.8, z: 0.6, r: 0.40, h: 2.1 },
    ],
  },
};

// Same court and spawns with the obstacles removed, as used in the lab's flat-court control.
export const COURTS = {
  ...ARENAS,
  empty: { ...ARENAS.quad, id: 'empty', name: 'Empty Court', note: 'Same 12m court, nothing to hide behind.', obstacles: [] },
};

export function rampHeightAt(obs, x, z) {
  const hw = obs.w * 0.5, hd = obs.d * 0.5;
  if (x < obs.x - hw || x > obs.x + hw || z < obs.z - hd || z > obs.z + hd) return null;
  let t = 0;
  if (obs.dir === '+x') t = (x - (obs.x - hw)) / obs.w;
  else if (obs.dir === '-x') t = ((obs.x + hw) - x) / obs.w;
  else if (obs.dir === '+z') t = (z - (obs.z - hd)) / obs.d;
  else t = ((obs.z + hd) - z) / obs.d;
  return Math.max(0, Math.min(1, t)) * obs.h;
}

export function supportHeightAt(arena, x, z, feetY) {
  let best = 0;
  for (const o of arena.obstacles) {
    if (o.kind === 'box') {
      const hw = o.w * 0.5 + 0.16, hd = o.d * 0.5 + 0.16;
      if (Math.abs(x - o.x) <= hw && Math.abs(z - o.z) <= hd && feetY >= o.h - 0.34) {
        if (o.h > best) best = o.h;
      }
    } else if (o.kind === 'ramp') {
      const rh = rampHeightAt(o, x, z);
      if (rh !== null && feetY >= rh - 0.45 && rh > best) best = rh;
    }
  }
  return best;
}

export function segmentHitsSolid(arena, x1, z1, x2, z2, includeLow = false) {
  const steps = 14;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const z = z1 + (z2 - z1) * t;
    for (const o of arena.obstacles) {
      if (o.kind === 'wall' || (includeLow && o.kind === 'box')) {
        if (Math.abs(x - o.x) < o.w * 0.5 + 0.15 && Math.abs(z - o.z) < o.d * 0.5 + 0.15) return true;
      } else if (o.kind === 'pillar') {
        if (Math.hypot(x - o.x, z - o.z) < o.r + 0.15) return true;
      }
    }
  }
  return false;
}

export function resolveArenaCollisions(a, arena) {
  const r = a.radius;
  // Arena perimeter boundary walls
  const limX = arena.halfW - r, limZ = arena.halfD - r;
  if (a.x < -limX) { a.x = -limX; if (a.vx < 0) a.vx *= -0.15; }
  if (a.x > limX) { a.x = limX; if (a.vx > 0) a.vx *= -0.15; }
  if (a.z < -limZ) { a.z = -limZ; if (a.vz < 0) a.vz *= -0.15; }
  if (a.z > limZ) { a.z = limZ; if (a.vz > 0) a.vz *= -0.15; }

  const headH = a.slideT > 0 ? 0.68 : 1.70;
  for (const o of arena.obstacles) {
    if (o.kind === 'ramp') continue;
    if (o.kind === 'pillar') {
      const dx = a.x - o.x, dz = a.z - o.z;
      const dist = Math.hypot(dx, dz), minD = o.r + r;
      if (dist < minD && a.y < o.h - 0.1) {
        const nx = dist > 1e-4 ? dx / dist : 1, nz = dist > 1e-4 ? dz / dist : 0;
        a.x = o.x + nx * minD;
        a.z = o.z + nz * minD;
        const vn = a.vx * nx + a.vz * nz;
        if (vn < 0) { a.vx -= vn * nx; a.vz -= vn * nz; }
      }
      continue;
    }

    if (o.kind === 'underbar') {
      // Posts at both ends are always solid; center crossbar blocks standing runners (y + headH > clearance && y < h - 0.12)
      const isHoriz = o.w >= o.d;
      const posts = isHoriz
        ? [[o.x - o.w * 0.5, o.z], [o.x + o.w * 0.5, o.z]]
        : [[o.x, o.z - o.d * 0.5], [o.x, o.z + o.d * 0.5]];
      for (const [px, pz] of posts) {
        const dx = a.x - px, dz = a.z - pz, dist = Math.hypot(dx, dz), minD = 0.12 + r;
        if (dist < minD && a.y < o.h + 0.1) {
          const nx = dist > 1e-4 ? dx / dist : 1, nz = dist > 1e-4 ? dz / dist : 0;
          a.x = px + nx * minD; a.z = pz + nz * minD;
          const vn = a.vx * nx + a.vz * nz;
          if (vn < 0) { a.vx -= vn * nx; a.vz -= vn * nz; }
        }
      }
      // Sliding lets you pass cleanly under clearance; jumping/vaulting lets you pass cleanly over o.h!
      const fitsUnder = (a.y + headH) <= o.clearance;
      const clearsOver = a.y >= o.h - 0.18 || a.vaultT > 0;
      if (fitsUnder || clearsOver) continue;
    } else if (o.kind === 'box') {
      if (a.y >= o.h - 0.25 || a.vaultT > 0) continue;
    }

    // AABB vs circle pushout
    const hw = o.w * 0.5, hd = o.d * 0.5;
    const cx = Math.max(o.x - hw, Math.min(a.x, o.x + hw));
    const cz = Math.max(o.z - hd, Math.min(a.z, o.z + hd));
    const dx = a.x - cx, dz = a.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
        a.x = cx + nx * r; a.z = cz + nz * r;
        const vn = a.vx * nx + a.vz * nz;
        if (vn < 0) { a.vx -= vn * nx; a.vz -= vn * nz; }
      } else {
        const penX = hw + r - Math.abs(a.x - o.x);
        const penZ = hd + r - Math.abs(a.z - o.z);
        if (penX < penZ) {
          a.x = o.x + Math.sign(a.x - o.x || 1) * (hw + r);
          a.vx = 0;
        } else {
          a.z = o.z + Math.sign(a.z - o.z || 1) * (hd + r);
          a.vz = 0;
        }
      }
    }
  }
}

export function findVaultableAhead(a, arena) {
  const spd = Math.hypot(a.vx, a.vz);
  const fx = spd > 0.4 ? a.vx / spd : Math.cos(a.yaw);
  const fz = spd > 0.4 ? a.vz / spd : Math.sin(a.yaw);
  const px = a.x + fx * 0.95, pz = a.z + fz * 0.95;
  for (const o of arena.obstacles) {
    if ((o.kind === 'box' && o.h <= 1.25) || o.kind === 'underbar') {
      if (Math.abs(px - o.x) <= o.w * 0.5 + 0.55 && Math.abs(pz - o.z) <= o.d * 0.5 + 0.55) {
        if (a.y < o.h - 0.15) return o;
      }
    }
  }
  return null;
}

export function findUnderbarAhead(a, arena) {
  const spd = Math.hypot(a.vx, a.vz);
  const fx = spd > 0.4 ? a.vx / spd : Math.cos(a.yaw);
  const fz = spd > 0.4 ? a.vz / spd : Math.sin(a.yaw);
  const px = a.x + fx * 1.15, pz = a.z + fz * 1.15;
  for (const o of arena.obstacles) {
    if (o.kind === 'underbar') {
      if (Math.abs(px - o.x) <= o.w * 0.5 + 0.5 && Math.abs(pz - o.z) <= o.d * 0.5 + 0.5) return o;
    }
  }
  return null;
}
