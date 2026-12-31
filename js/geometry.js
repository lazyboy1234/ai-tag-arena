// Small mesh builder shared by the arena and the athletes.
import * as THREE from '../vendor/three.module.min.js';

const sgnPow = (v, p) => Math.sign(v) * Math.abs(v) ** p;

function catmull(a, b, c, d, t) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

export class Builder {
  constructor() { this.groups = new Map(); }

  bucket(material) {
    if (!this.groups.has(material)) this.groups.set(material, { p: [], n: [], c: [], uv: [], b: [], i: [] });
    return this.groups.get(material);
  }

  // Appends any indexed or plain BufferGeometry, with UVs measured in metres.
  add(material, geometry, { color = 0xffffff, bone = 0, matrix = null } = {}) {
    const g = this.bucket(material);
    const { position, normal } = geometry.attributes;
    const base = g.p.length / 3;
    const c = new THREE.Color(color), v = new THREE.Vector3(), n = new THREE.Vector3();
    const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    for (let k = 0; k < position.count; k++) {
      v.fromBufferAttribute(position, k);
      n.fromBufferAttribute(normal, k);
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      if (ay >= ax && ay >= az) g.uv.push(v.x, v.z);
      else if (ax >= az) g.uv.push(v.z, v.y);
      else g.uv.push(v.x, v.y);
      if (matrix) { v.applyMatrix4(matrix); n.applyMatrix3(nm).normalize(); }
      g.p.push(v.x, v.y, v.z);
      g.n.push(n.x, n.y, n.z);
      g.c.push(c.r, c.g, c.b);
      g.b.push(bone);
    }
    if (geometry.index) for (const k of geometry.index.array) g.i.push(base + k);
    else for (let k = 0; k < position.count; k++) g.i.push(base + k);
    geometry.dispose();
    return this;
  }

  // Rounded-section loft. Stations are [along, rx, rz, cz, cx].
  loft(material, stations, { color, bone, power = 1, seg = 20, sub = 3, axis = 'y', matrix } = {}) {
    const rows = [];
    for (let k = 0; k < stations.length - 1; k++) {
      const at = (o) => stations[Math.max(0, Math.min(stations.length - 1, k + o))];
      for (let u = 0; u < sub; u++) {
        rows.push([0, 1, 2, 3, 4].map((j) => {
          const x = catmull(at(-1)[j] || 0, at(0)[j] || 0, at(1)[j] || 0, at(2)[j] || 0, u / sub);
          return j === 1 || j === 2 ? Math.max(0.0005, x) : x;
        }));
      }
    }
    rows.push([0, 1, 2, 3, 4].map((j) => stations[stations.length - 1][j] || 0));
    const p = [], index = [];
    const put = (x, along, z) => (axis === 'y' ? p.push(x, along, z) : p.push(x, z, along));
    for (const [y, rx, rz, cz, cx] of rows) {
      for (let s = 0; s < seg; s++) {
        const a = s / seg * Math.PI * 2;
        put(cx + rx * sgnPow(Math.cos(a), power), y, cz + rz * sgnPow(Math.sin(a), power));
      }
    }
    const quad = (a, b, c, d) => (axis === 'y' ? index.push(a, c, b, b, c, d) : index.push(a, b, c, b, d, c));
    for (let r = 0; r < rows.length - 1; r++) {
      for (let s = 0; s < seg; s++) quad(r * seg + s, r * seg + (s + 1) % seg, (r + 1) * seg + s, (r + 1) * seg + (s + 1) % seg);
    }
    for (const end of [0, rows.length - 1]) {
      const [y, , , cz, cx] = rows[end], first = p.length / 3;
      for (let s = 0; s < seg; s++) p.push(...p.slice((end * seg + s) * 3, (end * seg + s) * 3 + 3));
      put(cx, y, cz);
      for (let s = 0; s < seg; s++) {
        const a = first + s, b = first + (s + 1) % seg, m = first + seg;
        if ((end === 0) === (axis === 'y')) index.push(m, a, b); else index.push(m, b, a);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    return this.add(material, geo, { color, bone, matrix });
  }

  // Box with a real chamfer so edges catch the light.
  box(material, w, h, d, { bevel = 0.018, ...rest } = {}) {
    const b = Math.min(bevel, w * 0.45, h * 0.45, d * 0.45);
    // Long faces are split into cells of 1 m or less: software renderers misplace triangles that reach level with the camera.
    if (b < 0.004) return this.add(material, new THREE.BoxGeometry(w, h, d, ...[w, h, d].map((v) => Math.max(1, Math.ceil(v)))), rest);
    const x = w / 2 - b, y = h / 2 - b;
    const shape = new THREE.Shape([[-x, -y], [x, -y], [x, y], [-x, y]].map(([u, v]) => new THREE.Vector2(u, v)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: d - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 1, steps: 1 });
    geo.translate(0, 0, -(d / 2 - b));
    return this.add(material, geo, rest);
  }

  // Round bar between two points.
  rod(material, a, b, r, { seg = 14, ...rest } = {}) {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), len = from.distanceTo(to);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    const m = new THREE.Matrix4().compose(from.lerp(to, 0.5), q, new THREE.Vector3(1, 1, 1));
    if (rest.matrix) m.premultiply(rest.matrix);
    return this.add(material, new THREE.CylinderGeometry(r, r, len, seg), { ...rest, matrix: m });
  }

  geometry(material, skinned = false) {
    const g = this.groups.get(material);
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
    if (skinned) {
      const index = new Uint16Array(g.b.length * 4), weight = new Float32Array(g.b.length * 4);
      g.b.forEach((bone, k) => { index[k * 4] = bone; weight[k * 4] = 1; });
      out.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
      out.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    }
    out.setIndex(g.i);
    return out;
  }
}

// Walkable surfaces, read straight from the arena file.
export function makeGround(arena) {
  const pads = arena.obstacles.filter((o) => o.climbable).map((o) => ({
    x: o.x, z: o.z, w: o.sx / 2, d: o.sz / 2, top: o.y_top, c: Math.cos(o.yaw), s: Math.sin(o.yaw),
    low: o.kind === 'ramp' ? o.rise_from : o.y_top, dir: o.kind === 'ramp' ? (o.ramp_dir === '+z' ? 1 : -1) : 0,
  }));
  return (x, z, level) => {
    let h = 0, slope = 0;
    for (const p of pads) {
      const dx = x - p.x, dz = z - p.z;
      const u = dx * p.c + dz * p.s, v = -dx * p.s + dz * p.c;
      if (Math.abs(u) > p.w || Math.abs(v) > p.d) continue;
      const y = p.dir ? p.low + (p.top - p.low) * (0.5 + p.dir * v / (2 * p.d)) : p.top;
      if (y > level + 0.4 || y <= h) continue;
      h = y;
      slope = p.dir * (p.top - p.low) / (2 * p.d);
    }
    return { h, slope };
  };
}
