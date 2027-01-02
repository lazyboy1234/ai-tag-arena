// The compiled 60 Hz court. Physics, route search and the bots run inside WASM.
const BRAIN = 107422, EYES = 275, LOG = 622;
export const PATH = 160, FORK = 16;

// Half floats keep a brain at 215 KB. WASM works in full floats.
const scratch = new DataView(new ArrayBuffer(4));
function half(h) {
  const sign = (h & 0x8000) << 16, power = h >> 10 & 31, rest = h & 1023;
  if (!power) return (sign ? -1 : 1) * rest * 2 ** -24;
  scratch.setUint32(0, sign | power + 112 << 23 | rest << 13);
  return scratch.getFloat32(0);
}
export function brain(bytes, heat = 0, dodges = 0) {
  if (bytes.byteLength !== 2 * BRAIN) throw new RangeError('Bad brain file');
  const view = new DataView(bytes), data = Float32Array.from({ length: BRAIN }, (_, i) => half(view.getUint16(i * 2, true)));
  if (!data.every(Number.isFinite)) throw new TypeError('Bad brain file');
  return { data, heat, dodges };
}

// `routes` is the court's deflated route file: a fetch body or plain bytes.
export async function environment(bytes, routes) {
  let heap;
  const env = {
    memcpy(d, s, n) { heap.copyWithin(d, s, s + n); return d; },
    memset(d, c, n) { heap.fill(c, d, d + n); return d; },
  };
  const { module, instance: { exports: m } } = await WebAssembly.instantiate(bytes, { env });
  heap = new Uint8Array(m.memory.buffer);
  const [map] = WebAssembly.Module.customSections(module, 'arena');
  if (!map) throw new TypeError('Missing arena geometry');
  const arena = JSON.parse(new TextDecoder().decode(map));
  // A ramp that climbs along its own x is the same ramp turned a quarter, so the page only ever draws z ramps.
  for (const o of arena.obstacles) if (o.ramp_dir?.endsWith('x')) {
    o.ramp_dir = o.ramp_dir[0] + 'z'; o.yaw -= Math.PI / 2; [o.sx, o.sz] = [o.sz, o.sx];
  }
  if (m.net_size() !== BRAIN || m.obs_size() !== EYES || m.telemetry_size() !== LOG) throw new TypeError('ABI mismatch');
  const table = (routes instanceof ReadableStream ? routes : new Blob([routes]).stream())
    .pipeThrough(new DecompressionStream('deflate')).getReader();
  let at = m.routes();
  const end = at + m.route_size();
  for (let part; !(part = await table.read()).done; at += part.value.length) {
    if (at + part.value.length > end) throw new RangeError('Wrong route table');
    heap.set(part.value, at);
  }
  if (at !== end) throw new RangeError('Wrong route table');
  m.unpack();
  const view = (a, n) => new Float32Array(heap.buffer, a, n);
  const state = view(m.game(), 68), moves = view(m.act_data(), 12), log = view(m.paths(), LOG);
  const nets = view(m.net(), 2 * BRAIN), loaded = [null, null];
  let active = false;
  // null leaves that side to a person, and its brain is never run.
  function setBrains(...pair) {
    pair.forEach((b, i) => {
      if (!b || loaded[i] === b.data) return;
      nets.set(b.data, i * BRAIN); loaded[i] = b.data;
    });
    m.configure(...pair.map((b) => (b ? 1 : 0)), ...pair.map((b) => b?.heat ?? 0), pair[1]?.dodges ?? 0);
  }
  function start(x, z, rx, rz) {
    if (![x, z, rx, rz].every(Number.isFinite) || !m.legal_start(x, z) || !m.legal_start(rx, rz)
        || Math.hypot(x - rx, z - rz) <= 0.94) throw new RangeError('Invalid spawn');
    m.reset(x, z, rx, rz); active = true; return state;
  }
  function spawn(seed, near = 6, far = 16) {
    if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) throw new RangeError('Invalid seed');
    m.draw(seed, near, far); active = true; return state;
  }
  // `act` steers the side without a brain: two directions, then jump, slide, juke, dive.
  function step(act = null, side = 0) {
    if (!active) throw new Error('No live round');
    if (state[65]) return state;
    m.decide();
    if (act) for (let i = 0; i < 6; i++) {
      if (!(Math.abs(act[i]) <= 1)) throw new RangeError('Expected six finite controls in [-1,1]');
      moves[side * 6 + i] = act[i];
    }
    m.physics(); return state;
  }
  const points = (from, count) => Array.from({ length: count }, (_, i) => [...log.subarray(from + 3 * i, from + 3 * i + 3)]);
  function telemetry() {
    if (!active) throw new Error('No round');
    m.update();
    const ways = 14 + 3 * PATH;
    return { path_dist: log[0], tagger_path_wps: points(14, log[3]), intercept_pt: points(8, 2),
      runner_escape_wps: [points(ways, log[4]), points(ways + 3 * FORK, log[5])] };
  }
  return { arena, state, moves, start, spawn, step, setBrains, telemetry, raw: m };
}
