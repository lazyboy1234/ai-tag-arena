import { Match, HZ, LIMIT } from './match.js';
import { Ladder, Session, commas } from './elo.js';
import { ArenaRenderer } from './render3d.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const flag = (name, fallback) => (params.has(name) ? params.get(name) !== '0' : fallback);

const MODES = [
  { id: 'runner', name: 'Play as Runner' },
  { id: 'tagger', name: 'Play as Tagger' },
  { id: 'watch', name: 'Watch AI vs AI' },
];
const ARENAS = [
  { id: 'mega_chase', name: 'Mega Chase', size: '24m' },
  { id: 'rooftop_park', name: 'Rooftop Park', size: '28m' },
  { id: 'pro_compound', name: 'Pro Compound', size: '26m' },
  { id: 'empty_24m', name: 'Empty', size: '24m' },
];
// Completed 60 Hz training decisions behind each saved head.
const TRAINED = {
  L0: 'No training', NAIVE: 'No training', L1: '5M decisions', L2: '25M decisions', L3: '75M decisions',
  L4: '140M decisions', L5_FINAL: '200M decisions', L6_PARK: '+70M on Rooftop',
};
const RUNNER_NOTE = { NAIVE: '', L0: 'No training' };
const SUB = {
  runner: 'Stay untagged for 20 seconds. Beat a level to face the next one.',
  tagger: 'Catch the runner inside 20 seconds. Same body, same physics.',
  watch: 'Both sides are trained bots. Pick the tagger and the runner.',
};

const state = {
  screen: 'menu', mode: MODES.some((m) => m.id === params.get('mode')) ? params.get('mode') : 'runner',
  arena: ARENAS.some((a) => a.id === params.get('arena')) ? params.get('arena') : 'mega_chase',
  bot: 'L1', rival: 'L5_FINAL',
};
const session = new Session();
let ladder, weights, arenas, view, match = null, wanted = 0;
const matches = new Map();
const side = () => (state.mode === 'tagger' ? 'runner' : 'tagger');
const arenaOf = (id) => ARENAS.find((a) => a.id === id);
const seedParam = params.has('seed') ? Number(params.get('seed')) >>> 0 : 0;
const spawnParam = params.has('spawn') ? params.get('spawn').split(',').map(Number) : null;
const freshSeed = () => 1 + Math.floor(Math.random() * 4294967294);

const keys = new Set();
const queued = { vault: 0, slide: 0, hesi: 0, dive: 0 };
const press = (move) => { queued[move] = 9; };
const touch = { ix: 0, iz: 0, id: null };
let hold = 0, ready = 0, readyTotal = 0;

// ---------- Menu ----------
function radios(el, list, name, current, draw, change) {
  el.replaceChildren(...list.map((item) => {
    const label = document.createElement('label');
    label.innerHTML = `<input type="radio" name="${name}" value="${item.id}"${item.id === current ? ' checked' : ''}>${draw(item)}`;
    label.dataset.id = item.id;
    label.firstChild.addEventListener('change', () => change(item.id));
    return label;
  }));
}

function drawMenu() {
  const s = side(), who = state.mode === 'tagger' ? 'tagger' : 'runner', mega = state.arena === 'mega_chase';
  document.body.dataset.mode = state.mode;
  $('sub').textContent = SUB[state.mode];
  radios($('pick-mode'), MODES, 'mode', state.mode, (m) => `<span>${m.name}</span>`, (id) => { state.mode = id; fixBot(); drawMenu(); preview(); });
  radios($('pick-arena'), ARENAS, 'arena', state.arena, (a) => `<b>${a.name}</b><span class="mono">${a.size}</span>`, (id) => {
    state.arena = id;
    if (id !== 'rooftop_park') { if (state.bot === 'L6_PARK') state.bot = 'L5_FINAL'; if (state.rival === 'L6_PARK') state.rival = 'L5_FINAL'; }
    drawMenu(); preview();
  });
  $('ladder-title').textContent = s === 'tagger' ? 'Tagger ladder' : 'Runner ladder';
  const rows = ladder.rows('rooftop_park', s), top = 1600;
  radios($('pick-bot'), rows, 'bot', state.bot, (r) => {
    const cleared = state.mode !== 'watch' && session.cleared[who].has(r.id);
    const note = s === 'runner' ? (RUNNER_NOTE[r.id] ?? TRAINED[r.id]) : TRAINED[r.id];
    return `<span class="row"><b>${r.name}<small> · ${commas(r.elo)} Elo</small></b><span class="bar"><i style="width:${(r.elo / top * 100).toFixed(1)}%"></i></span><em>${cleared ? 'Beaten' : note}</em></span>`;
  }, (id) => {
    state.bot = id;
    if (id === 'L6_PARK') state.arena = 'rooftop_park';
    drawMenu(); preview();
  });
  const runners = ladder.rows(state.arena, 'runner').filter((r) => r.id !== 'L0');
  radios($('pick-runner'), runners, 'rival', state.rival, (r) => `<span>${r.name === 'Final Bot' ? 'Final' : r.name.replace(' Specialist', '')} <small>${commas(r.elo)}</small></span>`, (id) => { state.rival = id; drawMenu(); preview(); });
  $('ladder-note').textContent = noteFor(s, mega);
  const name = ladder.name(state.bot);
  $('btn-play').textContent = state.mode === 'watch' ? `Watch ${name}` : state.mode === 'tagger' ? `Chase ${name}` : `Run from ${name}`;
  $('my-elo').textContent = commas(session[who].elo);
}

function noteFor(s, mega) {
  const measured = s === 'tagger' ? ladder.opponent(state.bot, state.arena, s) : null;
  if (state.bot === 'L6_PARK') return 'Park Specialist was rated on Rooftop Park. All other scores come from Mega Chase.';
  if (!mega && measured !== null && measured !== ladder.rating(state.bot, s)) return `Scores come from Mega Chase. On this court ${ladder.name(state.bot)} measured ${commas(measured)}.`;
  if (s === 'runner') return 'Scores come from Mega Chase. The Level 3 runner is the hardest to catch there.';
  if (state.bot === 'L1' || state.bot === 'NAIVE') return 'Scores come from Mega Chase. Level 1 and Straight Line are too close to call.';
  return 'Scores come from Mega Chase.';
}

function fixBot() {
  if (state.mode === 'tagger' && state.bot === 'NAIVE') state.bot = 'L1';
}

const screen = (s) => { state.screen = s; document.body.dataset.state = s; };

// ---------- Bouts ----------
async function arenaMatch(id) {
  if (!matches.has(id)) matches.set(id, Match.load(arenas[id], weights, 'L5_FINAL', 'L5_FINAL').catch((e) => { matches.delete(id); throw e; }));
  return matches.get(id);
}

async function begin(human, exact = false) {
  const ticket = ++wanted, m = await arenaMatch(state.arena);
  if (ticket !== wanted) return false;
  const watch = !human;
  m.begin({
    tagger: human === 'tagger' ? 'L5_FINAL' : state.bot,
    runner: watch ? (state.mode === 'tagger' ? (state.bot === 'NAIVE' ? 'L1' : state.bot) : state.rival) : human === 'tagger' ? state.bot : 'L5_FINAL',
    human, seed: exact && seedParam ? seedParam : freshSeed(), room: human && !exact ? 9 : 0, spawn: exact ? spawnParam : null, skip: exact ? Number(params.get('skip')) || 0 : 0,
  });
  match = m; hold = 0; acc = 0;
  ready = readyTotal = human ? 48 : 0;
  for (const k in queued) queued[k] = 0;
  return true;
}

function preview() { return begin(null).catch(fail); }

async function start(exact = false) {
  const human = state.mode === 'watch' ? null : state.mode;
  try { if (!await begin(human, exact)) return; } catch (e) { fail(e); return; }
  document.activeElement?.blur();
  document.body.dataset.role = human ?? 'watch';
  $('hud-arena').textContent = `${arenaOf(state.arena).name} ${arenaOf(state.arena).size}`;
  const bot = ladder.name(state.bot), elo = commas(human ? ladder.opponent(state.bot, state.arena, side()) : ladder.rating(state.bot, side()));
  $('hud-versus').innerHTML = human ? `<b>${bot}</b> <span class="mono">${elo} Elo</span>`
    : `<b class="red">${bot}</b> <span class="mono">${elo}</span> vs <b class="cyan">${state.rival === 'L5_FINAL' ? 'Final Runner' : `${ladder.name(state.rival)} Runner`}</b>`;
  $('btn-swap').textContent = human ? 'Watch AI vs AI' : 'Play as Runner';
  $('hud-elo').textContent = commas(session[human ?? 'runner'].elo);
  $('callout').className = '';
  screen('play');
  if (human) callout(human === 'runner' ? 'Run' : 'Catch the runner', '', 700);
}

function openMenu() { screen('menu'); fixBot(); drawMenu(); preview(); }

function finishHuman() {
  const role = match.human, won = match.won, bot = { id: state.bot, name: ladder.name(state.bot) };
  const foe = ladder.opponent(state.bot, state.arena, side());
  const r = session.record(role, won, bot, foe), next = won ? ladder.next(state.bot) : null;
  document.body.dataset.result = won ? 'win' : 'loss';
  $('over-kicker').textContent = `${bot.name} · ${commas(foe)} Elo`;
  $('over-title').textContent = role === 'runner' ? (won ? 'You got away' : 'Tagged') : won ? 'Caught' : 'They got away';
  $('over-detail').textContent = role === 'runner'
    ? (won ? 'Full 20 seconds, untouched.' : `You lasted ${match.time.toFixed(2)} seconds.`)
    : (won ? `You needed ${match.time.toFixed(2)} seconds.` : `The gap was ${match.distance.toFixed(1)} m at the buzzer.`);
  $('over-elo').textContent = commas(r.after);
  $('over-delta').textContent = `${r.delta >= 0 ? '+' : '−'}${Math.abs(r.delta)}`;
  drawScale(r.after, side());
  $('btn-next').hidden = !next;
  if (next) $('btn-next').textContent = `Climb to ${next.name} · ${commas(ladder.rating(next.id, side()))} Elo`;
  $('btn-next').dataset.next = next?.id ?? '';
  $('btn-again').textContent = won ? 'Run it back' : 'Try again';
  $('btn-again').classList.toggle('primary', !next);
  $('btn-again').classList.toggle('ghost', Boolean(next));
  screen('over');
}

// A one-line ladder with every rated bot and the visitor's marker.
function drawScale(elo, s) {
  const at = (v) => Math.max(0, Math.min(100, (v - 850) / (1550 - 850) * 100));
  $('over-scale').innerHTML = ladder.rows(state.arena, s).filter((r) => r.elo > 850)
    .map((r) => `<s style="left:${at(r.elo)}%"${r.id === state.bot ? ' class="foe"' : ''}></s>`).join('') + `<u style="left:${at(elo)}%"></u>`;
}

let calloutTimer = 0;
function callout(text, tone = '', ms = 900) {
  const el = $('callout');
  el.textContent = text; el.className = `show ${tone}`;
  $('flash').className = tone;
  clearTimeout(calloutTimer);
  calloutTimer = setTimeout(() => { el.classList.remove('show'); $('flash').className = ''; }, ms);
}

function fail(error) {
  console.error(error);
  $('proof').textContent = 'The trained bots did not load. Check your connection and reload.';
  $('proof').classList.add('bad');
}

async function copyCard(button) {
  const text = session.card(state.mode === 'tagger' ? 'tagger' : 'runner'), label = 'Copy Elo Card';
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const area = document.createElement('textarea');
    area.value = text; area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.append(area); area.select();
    ok = document.execCommand('copy'); area.remove();
  }
  button.textContent = ok ? 'Copied' : 'Copy blocked';
  setTimeout(() => { button.textContent = label; }, 1400);
}

// ---------- Input ----------
const MOVE_KEYS = { Space: 'vault', ShiftLeft: 'slide', ShiftRight: 'slide', KeyC: 'slide', KeyE: 'hesi', KeyQ: 'hesi', KeyF: 'dive' };
addEventListener('keydown', (e) => {
  if (!match) return;
  const k = e.code, inPlay = state.screen === 'play';
  if (inPlay && (k === 'Space' || k.startsWith('Arrow'))) e.preventDefault();
  keys.add(k);
  if (e.repeat) return;
  if (k === 'Escape' && state.screen !== 'menu') openMenu();
  else if (state.screen === 'over' && e.target.tagName !== 'BUTTON' && (k === 'Enter' || k === 'Space')) { e.preventDefault(); ($('btn-next').hidden ? $('btn-again') : $('btn-next')).click(); }
  else if (inPlay && k === 'KeyR') start();
  else if (inPlay && MOVE_KEYS[k]) press(MOVE_KEYS[k]);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); clearPad(); });
$('stage').addEventListener('contextmenu', (e) => { e.preventDefault(); if (state.screen === 'play') press('hesi'); });
addEventListener('resize', () => { view?.resize(); inset(); });

const pad = $('pad-base'), knob = $('pad-knob');
function movePad(e) {
  if (e.pointerId !== touch.id) return;
  const r = pad.getBoundingClientRect(), most = r.width * 0.36;
  const dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2, d = Math.hypot(dx, dy) || 1, l = Math.min(d, most);
  touch.ix = d < 7 ? 0 : dx / d * Math.min(1, l / most * 1.25); touch.iz = d < 7 ? 0 : dy / d * Math.min(1, l / most * 1.25);
  knob.style.transform = `translate(${dx / d * l}px, ${dy / d * l}px)`;
}
function clearPad() { touch.id = null; touch.ix = touch.iz = 0; knob.style.transform = ''; }
pad.addEventListener('pointerdown', (e) => { touch.id = e.pointerId; pad.setPointerCapture(e.pointerId); movePad(e); });
pad.addEventListener('pointermove', movePad);
for (const k of ['pointerup', 'pointercancel']) pad.addEventListener(k, clearPad);
for (const move of ['vault', 'slide', 'hesi', 'dive']) $(`t-${move}`).addEventListener('pointerdown', (e) => { e.preventDefault(); press(move); });

// A link with exact=1 opens on that recorded start; every later bout is fresh.
let replay = flag('exact', false);
$('setup').addEventListener('submit', (e) => { e.preventDefault(); if (match) { start(replay); replay = false; } });
$('btn-menu').addEventListener('click', openMenu);
$('btn-over-menu').addEventListener('click', openMenu);
$('btn-again').addEventListener('click', () => start());
$('btn-next').addEventListener('click', () => { state.bot = $('btn-next').dataset.next; start(); });
$('btn-swap').addEventListener('click', () => { state.mode = state.mode === 'watch' ? 'runner' : 'watch'; start(); });
for (const b of document.querySelectorAll('[data-copy]')) b.addEventListener('click', () => copyCard(b));

function readInput() {
  const on = (a, b) => (keys.has(a) || keys.has(b) ? 1 : 0);
  let ix = touch.ix + on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'), iz = touch.iz + on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp');
  const l = Math.hypot(ix, iz);
  if (l > 1) { ix /= l; iz /= l; }
  const input = { ix, iz };
  for (const k in queued) { input[k] = queued[k] > 0; if (queued[k]) queued[k]--; }
  return input;
}

// Points out the move that clears whatever is just ahead.
function promptFor(me) {
  if (me.pose !== 0) return '';
  const v = Math.hypot(me.vx, me.vz);
  if (v < 1.5) return '';
  for (const o of match.arena.obstacles) {
    if (!(o.vaultable || o.slide_under) || Math.abs(me.y - (o.kind === 'bar' ? 0 : me.y)) > 0.3) continue;
    const dx = o.x - me.x, dz = o.z - me.z, ahead = (dx * me.vx + dz * me.vz) / v, across = Math.abs(dx * me.vz - dz * me.vx) / v;
    if (ahead > 0.2 && ahead < 2.5 && across < Math.max(o.sx, o.sz) / 2) return o.slide_under ? 'slide' : 'vault';
  }
  return '';
}

// ---------- Loop ----------
let last = 0, acc = 0;
const STEP = 1 / HZ;
function tick() {
  if (ready > 0) { ready--; return; }
  if (match.finished) {
    if (match.human) { if (++hold === 36) finishHuman(); } else if (++hold > 100) begin(null).catch(fail);
    return;
  }
  const input = match.human ? readInput() : null;
  match.step(input);
  const live = state.screen === 'play';
  for (const e of match.events.splice(0)) {
    if (!live) continue;
    if (e.type === 'break') callout('Ankle breaker', 'gold');
    if (e.type === 'end') callout(match.tagged ? 'Tagged' : 'Escaped', match.tagged ? 'danger' : 'win', 1300);
  }
}

const text = (id, value) => { const el = $(id); if (el.textContent !== value) el.textContent = value; };
function drawHud(v) {
  text('hud-time', match.time.toFixed(2).padStart(5, '0'));
  $('hud-clock').style.transform = `scaleX(${(match.tick / LIMIT).toFixed(4)})`;
  text('hud-gap', `${match.distance.toFixed(1)} m`);
  if (!match.human) {
    text('hud-vt', `${Math.hypot(v.tagger.vx, v.tagger.vz).toFixed(1)} m/s`);
    text('hud-vr', `${Math.hypot(v.runner.vx, v.runner.vz).toFixed(1)} m/s`);
    text('prompt', '');
    return;
  }
  const wait = match.cooldown(match.human), move = match.finished ? '' : promptFor(v[match.human]);
  $('hud-move').style.transform = `scaleX(${Math.max(0, 1 - wait / 60).toFixed(3)})`;
  const usable = wait <= 0 ? move : '';
  if ($('prompt').dataset.move !== usable) {
    $('prompt').dataset.move = usable;
    $('prompt').innerHTML = usable === 'vault' ? '<kbd>Space</kbd> Vault' : usable === 'slide' ? '<kbd>Shift</kbd> Slide' : '';
    $('t-vault').classList.toggle('hot', usable === 'vault'); $('t-slide').classList.toggle('hot', usable === 'slide');
  }
}

function inset() {
  const wide = innerWidth > 1000;
  view.setInset(state.screen === 'menu' && wide ? $('setup').getBoundingClientRect().right : 0);
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now; acc += dt;
  while (acc >= STEP - 1e-6) { acc -= STEP; tick(); }
  match.frozen = match.finished;
  const v = match.view(match.finished || ready > 0 ? 1 : Math.max(0, Math.min(1, acc / STEP)));
  if (state.screen !== 'menu') drawHud(v);
  inset();
  view.render(match, v, dt, { predict: $('opt-predict').checked, trails: $('opt-trails').checked }, state.screen === 'menu');
}

$('opt-predict').checked = flag('predict', true);
$('opt-trails').checked = flag('trails', true);
document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);

try {
  const json = async (name) => {
    const r = await fetch(new URL(`../weights/${name}`, import.meta.url));
    if (!r.ok) throw new Error(`${name} returned ${r.status}`);
    return r.json();
  };
  let table;
  [weights, table, arenas] = await Promise.all([json('browser_weights.json'), json('elo_table.json'), json('arenas_v2.json')]);
  ladder = new Ladder(table);
  if (table.tagger[params.get('bot')]) state.bot = params.get('bot');
  if (table.runner[params.get('runner')]) state.rival = params.get('runner');
  if (state.bot === 'L6_PARK') state.arena = 'rooftop_park';
  fixBot();
  view = new ArenaRenderer($('stage'));
  drawMenu();
  await begin(null, flag('exact', false));
  if (flag('play', false)) await start(true);
  document.body.dataset.ready = 'true';
  window.__tagArena = { state, session, get match() { return match; } };
  requestAnimationFrame((now) => { last = now; frame(now); });
} catch (error) { fail(error); }
