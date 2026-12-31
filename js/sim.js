// Hand-coded bonus modes (2v1, 3v1, tag-back). 1v1 runs in neural.js on trained policies.
// 60 Hz Obstacle Tag Physics: true turning inertia, hesi/ankle-breaker cuts,
// box speed-vaults, underbar slides, dive-tags, predictive AI interceptors & pincer packs.

import { COURTS, supportHeightAt, resolveArenaCollisions, findVaultableAhead, findUnderbarAhead, segmentHitsSolid } from './arenas.js';

export const FPS = 60;
const DT = 1 / FPS;
const GRAVITY = 23.0;
const TAG_DIST = 0.96;

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function normAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

function makeAgent(id, role, x, z, isPlayer = false) {
  return {
    id, role, isPlayer,
    x, y: 0, z,
    vx: 0, vy: 0, vz: 0,
    yaw: role === 'tagger' ? Math.PI * 0.5 : -Math.PI * 0.5,
    radius: 0.36,
    maxSpeed: role === 'tagger' ? 7.65 : 7.35,
    // Parkour & juke states
    vaultT: 0, vaultDur: 0.34, vaultPeak: 1.25,
    slideT: 0, slideCd: 0,
    hesiPhase: 0, // 0 none, 1 feint-plant, 2 cut-burst
    hesiT: 0, hesiCd: 0,
    hesiFakeX: 0, hesiFakeZ: 0,
    hesiCutX: 0, hesiCutZ: 0,
    hesiOriginX: 0, hesiOriginZ: 0,
    hesiTrackT: 0,
    diveT: 0, diveRecT: 0, diveCd: 0,
    immuneT: 0,
    leanRoll: 0,
    stridePhase: Math.random() * Math.PI * 2,
    // AI telemetry
    predX: x, predZ: z,
    aiDecisionT: 0,
    aiJukeBias: Math.random() < 0.5 ? 1 : -1,
    trail: [],
  };
}

export class TagMatch {
  constructor() {
    this.arenaId = 'quad';
    this.modeId = '1v1';
    this.brainId = 'pro';
    this.demo = false;
    this.reset();
  }

  configure(arenaId, modeId, brainId, demo = false) {
    this.arenaId = COURTS[arenaId] ? arenaId : 'quad';
    this.modeId = modeId;
    this.brainId = brainId;
    this.demo = demo;
    this.reset();
  }

  reset() {
    this.arena = COURTS[this.arenaId];
    this.time = 0;
    this.maxTime = this.modeId === 'playground_tag' ? 45.0 : 20.0;
    this.finished = false;
    this.won = false;
    this.reason = '';
    this.jukes = 0;
    this.moves = 0;
    this.events = []; // dust, skid, callouts consumed by renderer/HUD
    this.agents = [];

    const sp = this.arena.spawns;
    const player = makeAgent(0, 'runner', sp.runner.x, sp.runner.z, !this.demo);
    this.agents.push(player);
    this.player = player;

    const taggerCount = this.modeId === '3v1' ? 3 : this.modeId === '2v1' ? 2 : 1;
    for (let i = 0; i < taggerCount; i++) {
      const p = sp.taggers[i % sp.taggers.length];
      this.agents.push(makeAgent(this.agents.length, 'tagger', p.x, p.z, false));
    }

    if (this.modeId === 'playground_tag') {
      for (let i = 0; i < 4; i++) {
        const p = sp.crowd[i % sp.crowd.length];
        this.agents.push(makeAgent(this.agents.length, 'runner', p.x, p.z, false));
      }
    }
  }

  triggerVault(a) {
    if (a.vaultT > 0 || a.slideT > 0 || a.diveT > 0 || a.diveRecT > 0) return false;
    const obs = findVaultableAhead(a, this.arena);
    if (obs) {
      a.vaultT = a.vaultDur;
      a.vaultPeak = obs.h + 0.36;
      const spd = Math.max(5.6, Math.hypot(a.vx, a.vz) * 0.96);
      const fx = Math.hypot(a.vx, a.vz) > 0.4 ? a.vx / Math.hypot(a.vx, a.vz) : Math.cos(a.yaw);
      const fz = Math.hypot(a.vx, a.vz) > 0.4 ? a.vz / Math.hypot(a.vx, a.vz) : Math.sin(a.yaw);
      a.vx = fx * spd; a.vz = fz * spd;
      a.vy = 4.6;
      if (a === this.player) this.moves++;
      this.events.push({ type: 'dust', x: a.x, y: a.y + 0.1, z: a.z, color: a.role === 'tagger' ? 'red' : 'cyan' });
      return true;
    }
    const ground = supportHeightAt(this.arena, a.x, a.z, a.y);
    if (a.y <= ground + 0.06) {
      a.vy = 7.2;
      if (a === this.player) this.moves++;
      return true;
    }
    return false;
  }

  triggerSlide(a) {
    if (a.slideT > 0 || a.slideCd > 0 || a.vaultT > 0 || a.diveT > 0 || a.diveRecT > 0) return false;
    const ground = supportHeightAt(this.arena, a.x, a.z, a.y);
    if (a.y > ground + 0.18) return false;
    a.slideT = 0.48;
    a.slideCd = 0.85;
    const spd = Math.hypot(a.vx, a.vz);
    const fx = spd > 0.35 ? a.vx / spd : Math.cos(a.yaw);
    const fz = spd > 0.35 ? a.vz / spd : Math.sin(a.yaw);
    const boost = Math.max(spd + 1.35, a.maxSpeed * 1.06);
    a.vx = fx * boost;
    a.vz = fz * boost;
    if (a === this.player) this.moves++;
    this.events.push({ type: 'dust', x: a.x, y: a.y + 0.08, z: a.z, color: 'amber' });
    return true;
  }

  triggerHesi(a, ix, iz) {
    if (a.hesiCd > 0 || a.hesiPhase !== 0 || a.slideT > 0 || a.vaultT > 0 || a.diveT > 0) return false;
    const ground = supportHeightAt(this.arena, a.x, a.z, a.y);
    if (a.y > ground + 0.25) return false;
    const spd = Math.hypot(a.vx, a.vz);
    const curX = spd > 0.5 ? a.vx / spd : Math.cos(a.yaw);
    const curZ = spd > 0.5 ? a.vz / spd : Math.sin(a.yaw);

    // Real cut direction: player's current desired input if distinct, otherwise perpendicular away from nearest tagger!
    let cutX = ix, cutZ = iz;
    const iLen = Math.hypot(cutX, cutZ);
    const nearest = this.nearestOpponent(a);
    if (iLen > 0.3 && (cutX * curX + cutZ * curZ) / iLen < 0.72) {
      cutX /= iLen; cutZ /= iLen;
    } else {
      // Pick perpendicular cut away from nearest opponent & center walls
      const lx = -curZ, lz = curX;
      const rx = curZ, rz = -curX;
      if (nearest) {
        const dl = Math.hypot((a.x + lx * 2) - nearest.x, (a.z + lz * 2) - nearest.z);
        const dr = Math.hypot((a.x + rx * 2) - nearest.x, (a.z + rz * 2) - nearest.z);
        if (dl >= dr) { cutX = lx; cutZ = lz; } else { cutX = rx; cutZ = rz; }
      } else {
        cutX = lx; cutZ = lz;
      }
    }

    // Fake step throws opposite lateral direction for 0.13s, then explodes into cutDir!
    a.hesiFakeX = -cutX * 0.75 + curX * 0.66;
    a.hesiFakeZ = -cutZ * 0.75 + curZ * 0.66;
    const fl = Math.hypot(a.hesiFakeX, a.hesiFakeZ) || 1;
    a.hesiFakeX /= fl; a.hesiFakeZ /= fl;

    a.hesiCutX = cutX;
    a.hesiCutZ = cutZ;
    a.hesiOriginX = a.x;
    a.hesiOriginZ = a.z;
    a.hesiPhase = 1;
    a.hesiT = 0.13;
    a.hesiCd = 1.05;
    a.hesiTrackT = 0.55;
    a.hesiScored = false;
    if (a === this.player) this.moves++;
    this.events.push({ type: 'dust', x: a.x, y: a.y + 0.08, z: a.z, color: 'cyan' });
    return true;
  }

  triggerDive(a, tx, tz) {
    if (a.diveT > 0 || a.diveRecT > 0 || a.diveCd > 0 || a.slideT > 0) return false;
    const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz) || 1;
    a.diveT = 0.25;
    a.diveRecT = 0;
    a.diveCd = 1.85;
    a.vx = (dx / d) * (a.maxSpeed + 1.9);
    a.vz = (dz / d) * (a.maxSpeed + 1.9);
    a.vy = 2.6;
    a.yaw = Math.atan2(dz, dx);
    this.events.push({ type: 'dust', x: a.x, y: a.y + 0.1, z: a.z, color: 'red' });
    return true;
  }

  nearestOpponent(a) {
    let best = null, bestD = 1e9;
    for (const o of this.agents) {
      if (o === a || o.role === a.role) continue;
      const d = Math.hypot(o.x - a.x, o.z - a.z);
      if (d < bestD) { bestD = d; best = o; }
    }
    return best;
  }

  computeTaggerAI(a, taggerIndex) {
    const target = this.nearestOpponent(a);
    if (!target) return { ix: 0, iz: 0 };
    const dx = target.x - a.x, dz = target.z - a.z;
    const dist = Math.hypot(dx, dz);

    let aimX = target.x, aimZ = target.z;
    if (this.brainId === 'pro') {
      // Predictive intercept: lead target velocity, discount feint-phase fake, add pincer flank for multi-tagger!
      let tvx = target.vx, tvz = target.vz;
      // Pro AI learns to spot a blatant feint after 50ms, though still partly fooled if close!
      if (target.hesiPhase === 1 && target.hesiT < 0.06) { tvx *= 0.35; tvz *= 0.35; }
      const leadT = clamp(dist / 9.0, 0.06, 0.50);
      aimX = clamp(target.x + tvx * leadT, -this.arena.halfW + 0.6, this.arena.halfW - 0.6);
      aimZ = clamp(target.z + tvz * leadT, -this.arena.halfD + 0.6, this.arena.halfD - 0.6);

      // Multi-tagger pincer coordination: taggers #1 and #2 flank opposite exit lanes!
      if (taggerIndex > 0 && dist > 2.2) {
        const sign = taggerIndex % 2 === 1 ? 1 : -1;
        const tspd = Math.hypot(tvx, tvz);
        const hX = tspd > 0.5 ? tvx / tspd : Math.cos(target.yaw);
        const hZ = tspd > 0.5 ? tvz / tspd : Math.sin(target.yaw);
        const perpX = -hZ * sign, perpZ = hX * sign;
        aimX = clamp(aimX + (hX * 1.6 + perpX * 2.4), -this.arena.halfW + 0.7, this.arena.halfW - 0.7);
        aimZ = clamp(aimZ + (hZ * 1.6 + perpZ * 2.4), -this.arena.halfD + 0.7, this.arena.halfD - 0.7);
      }

      // If a tall wall blocks straight-line pursuit, steer around the shorter corner cut-off!
      if (segmentHitsSolid(this.arena, a.x, a.z, aimX, aimZ, false)) {
        let bestCorner = null, bestScore = 1e9;
        const baseAng = Math.atan2(aimZ - a.z, aimX - a.x);
        for (const deg of [-55, 55, -85, 85, -115, 115]) {
          const ang = baseAng + (deg * Math.PI) / 180;
          const cx = a.x + Math.cos(ang) * 2.8, cz = a.z + Math.sin(ang) * 2.8;
          if (Math.abs(cx) > this.arena.halfW - 0.5 || Math.abs(cz) > this.arena.halfD - 0.5) continue;
          if (!segmentHitsSolid(this.arena, a.x, a.z, cx, cz, false)) {
            const sc = Math.hypot(cx - aimX, cz - aimZ);
            if (sc < bestScore) { bestScore = sc; bestCorner = [cx, cz]; }
          }
        }
        if (bestCorner) { aimX = bestCorner[0]; aimZ = bestCorner[1]; }
      }

      // Pro AI slides under bars & vaults over boxes cleanly!
      if (findUnderbarAhead(a, this.arena) && dist > 1.6) this.triggerSlide(a);
      else if (findVaultableAhead(a, this.arena) && dist > 1.4) this.triggerVault(a);

      // WCT dive-tag when closing within 2.15m with clear line of sight
      if (dist < 2.15 && dist > 1.05 && !segmentHitsSolid(this.arena, a.x, a.z, target.x, target.z, true)) {
        const toward = (a.vx * dx + a.vz * dz) / Math.max(0.1, dist * Math.hypot(a.vx, a.vz));
        if (toward > 0.78) this.triggerDive(a, aimX, aimZ);
      }
    } else {
      // Rookie chaser: chases raw current spot + gets baited hard by hesi fake!
      if (target.hesiPhase === 1) {
        aimX = target.x + target.hesiFakeX * 2.2;
        aimZ = target.z + target.hesiFakeZ * 2.2;
      }
      if (findVaultableAhead(a, this.arena) && Math.random() < 0.03) this.triggerVault(a);
    }

    a.predX = aimX;
    a.predZ = aimZ;
    const vx = aimX - a.x, vz = aimZ - a.z, l = Math.hypot(vx, vz) || 1;
    return { ix: vx / l, iz: vz / l };
  }

  computeRunnerAI(a) {
    // Agile juking AI evader for Demo mode & Playground 6-Player mode
    let repX = 0, repZ = 0, minD = 99, closest = null;
    for (const o of this.agents) {
      if (o.role !== 'tagger') continue;
      const dx = a.x - o.x, dz = a.z - o.z, d = Math.hypot(dx, dz) + 0.001;
      if (d < minD) { minD = d; closest = o; }
      const w = 1 / (d * d + 0.4);
      repX += (dx / d) * w;
      repZ += (dz / d) * w;
    }
    // Pull gently away from corners/walls so it uses central obstacle loops
    const edgeX = -a.x / (this.arena.halfW * 1.45);
    const edgeZ = -a.z / (this.arena.halfD * 1.45);
    // Add lateral orbit weave so runner circles obstacles instead of backing into corners
    a.aiDecisionT -= DT;
    if (a.aiDecisionT <= 0) {
      a.aiDecisionT = 0.8 + Math.random() * 1.1;
      if (Math.random() < 0.55) a.aiJukeBias *= -1;
    }
    const rLen = Math.hypot(repX, repZ) || 1;
    const bx = repX / rLen, bz = repZ / rLen;
    let ix = bx * 0.72 + (-bz * a.aiJukeBias) * 0.52 + edgeX * 0.55;
    let iz = bz * 0.72 + (bx * a.aiJukeBias) * 0.52 + edgeZ * 0.55;
    const il = Math.hypot(ix, iz) || 1;
    ix /= il; iz /= il;

    // Trigger genuine step-left / go-right hesi fake when tagger closes in!
    if (closest && minD < 3.4 && minD > 1.25 && a.hesiCd <= 0) {
      const cutX = -bz * a.aiJukeBias, cutZ = bx * a.aiJukeBias;
      a.aiJukeBias *= -1;
      this.triggerHesi(a, cutX, cutZ);
    }
    if (findUnderbarAhead(a, this.arena) && minD < 5.5) this.triggerSlide(a);
    else if (findVaultableAhead(a, this.arena) && minD < 5.5) this.triggerVault(a);
    return { ix, iz };
  }

  step(input) {
    if (this.finished) return;
    this.time += DT;

    let taggerIdx = 0;
    for (const a of this.agents) {
      if (a.slideCd > 0) a.slideCd = Math.max(0, a.slideCd - DT);
      if (a.hesiCd > 0) a.hesiCd = Math.max(0, a.hesiCd - DT);
      if (a.diveCd > 0) a.diveCd = Math.max(0, a.diveCd - DT);
      if (a.immuneT > 0) a.immuneT = Math.max(0, a.immuneT - DT);
      if (a.hesiTrackT > 0) a.hesiTrackT = Math.max(0, a.hesiTrackT - DT);

      let ix = 0, iz = 0;
      if (a.isPlayer) {
        ix = input.ix; iz = input.iz;
        if (input.vault) this.triggerVault(a);
        if (input.slide) this.triggerSlide(a);
        if (input.hesi) this.triggerHesi(a, ix, iz);
        // Smart double-cut auto-hesi when player reverses sharply (>135 deg) at high sprint!
        const spd = Math.hypot(a.vx, a.vz), il = Math.hypot(ix, iz);
        if (spd > 5.4 && il > 0.7 && a.hesiCd <= 0 && (a.vx * ix + a.vz * iz) / (spd * il) < -0.68) {
          this.triggerHesi(a, ix, iz);
        }
      } else if (a.role === 'tagger') {
        ({ ix, iz } = this.computeTaggerAI(a, taggerIdx++));
      } else {
        ({ ix, iz } = this.computeRunnerAI(a));
      }

      // Movement physics with genuine turning inertia + hesi/slide/vault/dive states
      if (a.diveT > 0) {
        a.diveT -= DT;
        a.vx *= Math.pow(0.86, DT * 60);
        a.vz *= Math.pow(0.86, DT * 60);
        if (a.diveT <= 0) a.diveRecT = 0.36;
      } else if (a.diveRecT > 0) {
        a.diveRecT -= DT;
        a.vx *= Math.pow(0.75, DT * 60);
        a.vz *= Math.pow(0.75, DT * 60);
      } else if (a.hesiPhase === 1) {
        // Feint step (plant + shoulder drop in fake direction)
        a.hesiT -= DT;
        a.vx += (a.hesiFakeX * 3.8 - a.vx) * 0.38;
        a.vz += (a.hesiFakeZ * 3.8 - a.vz) * 0.38;
        if (a.hesiT <= 0) {
          a.hesiPhase = 2;
          a.hesiT = 0.20;
          a.vx = a.hesiCutX * (a.maxSpeed * 1.18);
          a.vz = a.hesiCutZ * (a.maxSpeed * 1.18);
          this.events.push({ type: 'skid', x: a.x, z: a.z, dx: a.hesiCutX, dz: a.hesiCutZ });
        }
      } else if (a.hesiPhase === 2) {
        a.hesiT -= DT;
        a.vx += (a.hesiCutX * a.maxSpeed * 1.12 - a.vx) * 0.22;
        a.vz += (a.hesiCutZ * a.maxSpeed * 1.12 - a.vz) * 0.22;
        if (a.hesiT <= 0) a.hesiPhase = 0;
      } else if (a.slideT > 0) {
        a.slideT -= DT;
        a.vx *= Math.pow(0.978, DT * 60);
        a.vz *= Math.pow(0.978, DT * 60);
      } else {
        // Standard running with realistic traction/turning radius (harder to reverse at top speed!)
        const il = Math.hypot(ix, iz);
        const dirX = il > 0.05 ? ix / il : 0;
        const dirZ = il > 0.05 ? iz / il : 0;
        const tvx = dirX * a.maxSpeed * Math.min(1, il);
        const tvz = dirZ * a.maxSpeed * Math.min(1, il);
        const spd = Math.hypot(a.vx, a.vz);
        const ground = supportHeightAt(this.arena, a.x, a.z, a.y);
        const inAir = a.y > ground + 0.12;
        // Turning inertia: high speed reduces instant redirect rate -> realistic overshoot if juked!
        const accel = inAir ? 8.0 : (a.role === 'tagger' ? 21.5 : 24.5);
        const stepA = accel * DT;
        const dvx = tvx - a.vx, dvz = tvz - a.vz;
        const dvl = Math.hypot(dvx, dvz);
        if (dvl <= stepA) { a.vx = tvx; a.vz = tvz; }
        else { a.vx += (dvx / dvl) * stepA; a.vz += (dvz / dvl) * stepA; }
        if (il <= 0.05 && !inAir) {
          a.vx *= Math.pow(0.84, DT * 60);
          a.vz *= Math.pow(0.84, DT * 60);
        }
        // Subtle lateral lean calculation
        const wantYaw = spd > 0.4 ? Math.atan2(a.vz, a.vx) : a.yaw;
        const dYaw = normAngle(wantYaw - a.yaw);
        a.leanRoll += (clamp(dYaw * 2.2, -0.55, 0.55) - a.leanRoll) * 0.2;
      }

      // Vertical physics (vault arc, ramp climb, gravity)
      a.x += a.vx * DT;
      a.z += a.vz * DT;
      if (a.vaultT > 0) {
        a.vaultT = Math.max(0, a.vaultT - DT);
        const p = 1 - a.vaultT / a.vaultDur;
        a.y = Math.max(supportHeightAt(this.arena, a.x, a.z, a.y), Math.sin(p * Math.PI) * a.vaultPeak);
      } else {
        a.vy -= GRAVITY * DT;
        a.y += a.vy * DT;
        const ground = supportHeightAt(this.arena, a.x, a.z, a.y);
        if (a.y <= ground) { a.y = ground; a.vy = 0; }
      }

      resolveArenaCollisions(a, this.arena);

      // Facing yaw & stride animation phase
      const spd = Math.hypot(a.vx, a.vz);
      if (spd > 0.35 && a.diveT <= 0) {
        const want = Math.atan2(a.vz, a.vx);
        a.yaw += normAngle(want - a.yaw) * 0.24;
      }
      a.stridePhase += spd * DT * 2.55;

      // Trail ring buffer
      if (this.time % 0.033 < DT) {
        a.trail.push({ x: a.x, y: a.y + 0.07, z: a.z, hesi: a.hesiPhase > 0 });
        if (a.trail.length > 26) a.trail.shift();
      }
    }

    // Check Ankle-Breaker detection for runner's recent hesi!
    if (this.player.hesiTrackT > 0 && !this.player.hesiScored && this.player.role === 'runner') {
      for (const t of this.agents) {
        if (t.role !== 'tagger') continue;
        const dOrig = Math.hypot(t.x - this.player.hesiOriginX, t.z - this.player.hesiOriginZ);
        const dNow = Math.hypot(t.x - this.player.x, t.z - this.player.z);
        const dotWrong = (t.vx * this.player.hesiCutX + t.vz * this.player.hesiCutZ);
        if (dOrig < 2.2 && dNow > 2.3 && dotWrong < 1.2) {
          this.player.hesiScored = true;
          this.jukes++;
          this.events.push({ type: 'callout', text: 'ANKLE BREAKER', tone: 'breaker' });
          break;
        }
      }
    }

    // Check Tag contacts (3D distance: vaulting cleanly OVER a low tagger or vice-versa requires vertical overlap!)
    for (const t of this.agents) {
      if (t.role !== 'tagger' || t.immuneT > 0) continue;
      for (const r of this.agents) {
        if (r.role !== 'runner' || r.immuneT > 0) continue;
        const horiz = Math.hypot(t.x - r.x, t.z - r.z);
        const vert = Math.abs(t.y - r.y);
        const reach = t.diveT > 0 ? TAG_DIST + 0.24 : TAG_DIST;
        if (horiz <= reach && vert <= 1.25) {
          if (this.modeId === 'playground_tag') {
            // Tag-back! Tagged runner becomes the new IT!
            t.role = 'runner';
            t.maxSpeed = 7.35;
            t.immuneT = 1.4;
            r.role = 'tagger';
            r.maxSpeed = 7.65;
            r.immuneT = 0.65;
            this.events.push({
              type: 'callout',
              text: r === this.player ? 'YOU ARE IT!' : t === this.player ? 'TAGGED! RUN!' : 'NEW TAGGER!',
              tone: r === this.player ? 'danger' : 'gold',
            });
          } else if (r === this.player) {
            this.finished = true;
            this.won = false;
            this.reason = `Caught at ${this.time.toFixed(2)}s after ${this.jukes} ankle breakers and ${this.moves} parkour moves.`;
            this.events.push({ type: 'callout', text: 'TAGGED!', tone: 'danger' });
            return;
          }
        }
      }
    }

    if (this.time >= this.maxTime) {
      this.finished = true;
      this.won = this.player.role === 'runner';
      this.reason = this.won
        ? `Survived all ${this.maxTime.toFixed(0)}s with ${this.jukes} ankle breakers and ${this.moves} parkour moves.`
        : `Time up while IT. ${this.jukes} jukes landed.`;
    }
  }
}
