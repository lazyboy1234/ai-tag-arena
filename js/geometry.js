// Small mesh builder shared by the arena and the athletes.
import * as THREE from '../vendor/three.module.min.js';

// The GPU owns a still mesh after its first upload, so the page lets go of its copy.
const release = function () { this.array = null; };

const sgnPow = (v, p) => Math.sign(v) * Math.abs(v) ** p;

function catmull(a, b, c, d, t) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

const WIDTH = 11; // position 3, normal 3, color 3, uv 2
const grown = (array, length) => { const next = new array.constructor(length); next.set(array); return next; };

// Vertices of one material. Corners equal in every stored bit share one vertex.
class Bucket {
  constructor() {
    this.count = this.corners = 0;
    this.data = new Float32Array(1024 * WIDTH); this.bits = new Uint32Array(this.data.buffer);
    this.bone = new Uint8Array(1024); this.index = new Uint32Array(4096);
    this.table = new Int32Array(4096).fill(-1);
  }

  slot(k) {
    const { bits, bone, table } = this, mask = table.length - 1, at = k * WIDTH;
    let h = bone[k] + 1;
    for (let j = 0; j < WIDTH; j++) { h = Math.imul(h ^ bits[at + j], 0x9e3779b1); h ^= h >>> 15; }
    for (let s = h & mask; ; s = (s + 1) & mask) {
      const o = table[s];
      if (o < 0) return s;
      let j = bone[o] === bone[k] ? 0 : WIDTH + 1;
      while (j < WIDTH && bits[o * WIDTH + j] === bits[at + j]) j++;
      if (j === WIDTH) return s;
    }
  }

  // The caller has written the corner at `count`. Returns the vertex that holds it.
  commit() {
    const s = this.slot(this.count);
    if (this.table[s] >= 0) return this.table[s];
    const k = this.table[s] = this.count++;
    if (this.count === this.bone.length) {
      const size = this.count * 2;
      this.data = grown(this.data, size * WIDTH); this.bits = new Uint32Array(this.data.buffer);
      this.bone = grown(this.bone, size);
      this.table = new Int32Array(size * 4).fill(-1);
      for (let o = 0; o < this.count; o++) this.table[this.slot(o)] = o;
    }
    return k;
  }

  corner(k) {
    if (this.corners === this.index.length) this.index = grown(this.index, this.corners * 2);
    this.index[this.corners++] = k;
  }
}

export class Builder {
  constructor() { this.groups = new Map(); this.bone = 0; this.flip = false; }

  bucket(material) {
    if (!this.groups.has(material)) this.groups.set(material, new Bucket());
    return this.groups.get(material);
  }

  // Appends any indexed or plain BufferGeometry, with UVs measured in metres.
  add(material, geometry, { color = 0xffffff, bone = this.bone, matrix = null } = {}) {
    const g = this.bucket(material);
    const { position, normal } = geometry.attributes;
    const c = new THREE.Color(color), v = new THREE.Vector3(), n = new THREE.Vector3();
    const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    const remap = new Uint32Array(position.count);
    for (let k = 0; k < position.count; k++) {
      v.fromBufferAttribute(position, k);
      n.fromBufferAttribute(normal, k);
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      const top = ay >= ax && ay >= az, side = !top && ax >= az;
      const s = side ? v.z : v.x, t = top ? v.z : v.y;
      if (matrix) { v.applyMatrix4(matrix); n.applyMatrix3(nm).normalize(); }
      const d = g.data, at = g.count * WIDTH;
      d[at] = v.x; d[at + 1] = v.y; d[at + 2] = v.z;
      d[at + 3] = n.x; d[at + 4] = n.y; d[at + 5] = n.z;
      d[at + 6] = c.r; d[at + 7] = c.g; d[at + 8] = c.b;
      d[at + 9] = s; d[at + 10] = t;
      g.bone[g.count] = bone;
      remap[k] = g.commit();
    }
    const list = geometry.index?.array, corners = list ? list.length : remap.length;
    for (let k = 0; k < corners; k++) {
      const o = this.flip && k % 3 ? k + (k % 3 === 1 ? 1 : -1) : k; // mirrored parts turn each triangle around
      g.corner(remap[list ? list[o] : o]);
    }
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

  // Hands the finished mesh over and lets go of the working copy.
  geometry(material, skinned = false) {
    const g = this.groups.get(material), { count, data } = g, out = new THREE.BufferGeometry();
    let from = 0;
    for (const [name, width] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]]) {
      const list = new Float32Array(count * width);
      for (let k = 0; k < count; k++) for (let j = 0; j < width; j++) list[k * width + j] = data[k * WIDTH + from + j];
      out.setAttribute(name, new THREE.BufferAttribute(list, width));
      from += width;
    }
    if (skinned) {
      const index = new Uint8Array(count * 4), weight = new Uint8Array(count * 4);
      for (let k = 0; k < count; k++) { index[k * 4] = g.bone[k]; weight[k * 4] = 255; }
      out.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
      out.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4, true));
    }
    out.setIndex(new THREE.BufferAttribute(new (count > 65535 ? Uint32Array : Uint16Array)(g.index.subarray(0, g.corners)), 1));
    out.computeBoundingSphere();
    for (const a of [out.index, ...Object.values(out.attributes)]) a.onUpload(release);
    this.groups.set(material, null);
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
    let h = 0, gx = 0, gz = 0;
    for (const p of pads) {
      const dx = x - p.x, dz = z - p.z;
      const u = dx * p.c + dz * p.s, v = -dx * p.s + dz * p.c;
      if (Math.abs(u) > p.w || Math.abs(v) > p.d) continue;
      const y = p.dir ? p.low + (p.top - p.low) * (0.5 + p.dir * v / (2 * p.d)) : p.top;
      if (y > level + 0.4 || y <= h) continue;
      h = y;
      const slope = p.dir * (p.top - p.low) / (2 * p.d);
      gx = -p.s * slope; gz = p.c * slope;
    }
    return { h, gx, gz };   // height and how fast it rises along x and z
  };
}
