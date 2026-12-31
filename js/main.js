import { COURTS } from './arenas.js';
import { TagMatch, FPS } from './sim.js';
import { NeuralMatch, TAGGERS, loadTrained, runnerFor } from './neural.js';
import { ArenaRenderer } from './render3d.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const flag = (name, fallback) => (params.has(name) ? params.get(name) !== '0' : fallback);

const MODES = [
  { id: '1v1', name: '1v1 Chase', note: 'Trained networks' },
  { id: '2v1', name: '2v1 Pincer', note: 'Bonus, hand-coded' },
  { id: '3v1', name: '3v1 Chaos', note: 'Bonus, hand-coded' },
  { id: 'playground_tag', name: '6P Tag-Back', note: 'Bonus, hand-coded' },
];
// Catch rates come from the lab's 96 matched starts per pairing, against the newest runner for that court.
const NOTES = {
  naive: 'No network, runs right at you. Caught the G5 runner 57% on the Quad.',
  g1: '2M decisions of practice. Caught the G5 runner 5% on the Quad.',
  g3: '40M decisions of practice. Caught the G5 runner 77% on the Quad.',
  g5: '100M decisions of practice. Caught the G5 runner 98% on the Quad.',
  g6: 'G5 plus 25M decisions in the park. Caught the G6 runner 84% there.',
};
const HAND_CODED = [
  { id: 'rookie', name: 'Direct Chase', note: 'Hand-coded. Follows you and bites on hesi fakes.' },
  { id: 'pro', name: 'Interceptor', note: 'Hand-coded. Leads your velocity and cuts off exits.' },
];
const champion = (arena) => (arena === 'playground' ? 'g6' : 'g5');

const arenaParam = COURTS[params.get('arena')] ? params.get('arena') : 'quad';
const seedParam = params.has('seed') ? Number.parseInt(params.get('seed'), 10) : NaN;
const state = {
  arena: arenaParam,
  mode: MODES.some((m) => m.id === params.get('mode')) ? params.get('mode') : '1v1',
  tagger: TAGGERS[params.get('ai')] ? params.get('ai') : params.get('ai') === 'rookie' ? 'g1' : champion(arenaParam),
  brain: params.get('ai') === 'rookie' ? 'rookie' : 'pro',
  screen: 'menu',
  demo: false,
  best: {},
};
const isNeural = () => state.mode === '1v1';
const newSeed = () => (Number.isFinite(seedParam) ? seedParam : Math.floor(Math.random() * 2 ** 31));
const bestKey = () => `${state.arena}:${state.mode}:${isNeural() ? state.tagger : state.brain}`;

const bonus = new TagMatch();
const view = new ArenaRenderer($('stage'));
let neural = null;
let match = null;

const keys = new Set();
const queued = { vault: false, slide: false, hesi: false };
const touch = { ix: 0, iz: 0, id: null };

function buildCards(el, list, name, cur, onChange) {
  el.innerHTML = '';
  for (const item of list) {
    const lab = document.createElement('label');
    lab.className = 'card';
    lab.innerHTML = `<input type="radio" name="${name}" value="${item.id}"${item.id === cur ? ' checked' : ''}><b>${item.name}</b><span>${item.note}</span>`;
    lab.firstChild.addEventListener('change', () => onChange(item.id));
    el.append(lab);
  }
}

function buildTaggerCards() {
  if (isNeural()) {
    const list = Object.keys(TAGGERS)
      .filter((id) => id !== 'g6' || state.arena === 'playground' || state.tagger === 'g6')
      .map((id) => ({ id, name: TAGGERS[id].name, note: NOTES[id] }));
    buildCards($('pick-brain'), list, 'brain', state.tagger, (v) => { state.tagger = v; preview(); });
  } else {
    buildCards($('pick-brain'), HAND_CODED, 'brain', state.brain, (v) => { state.brain = v; preview(); });
  }
}

function weightsBadge(demo) {
  if (!isNeural()) return ['BONUS MODE: HAND-CODED TAGGERS', false];
  if (TAGGERS[state.tagger].net) return ['REAL TRAINED NEURAL WEIGHTS (410 KB)', true];
  return [demo ? 'TRAINED RUNNER VS STRAIGHT-LINE BASELINE' : 'STRAIGHT-LINE BASELINE, NO NETWORK', false];
}

function updateLabels() {
  document.body.dataset.demo = String(state.demo);
  const [text, real] = weightsBadge(state.demo || state.screen === 'menu');
  for (const el of document.querySelectorAll('.weights-badge')) {
    el.textContent = text;
    el.classList.toggle('real', real);
  }
  const court = COURTS[state.arena].name;
  const tagger = isNeural() ? TAGGERS[state.tagger].name : HAND_CODED.find((b) => b.id === state.brain).name;
  const versus = isNeural() && state.demo ? `${tagger} vs ${runnerFor(state.arena).name}` : `${MODES.find((m) => m.id === state.mode).name} / ${tagger}`;
  $('hud-mode').textContent = `${state.demo ? 'Demo: ' : ''}${court} / ${versus}`;
  $('hud-max').textContent = ` / ${match.maxTime.toFixed(1)}s`;
  $('btn-demo-toggle').textContent = state.demo ? 'Take Control' : 'Watch AI vs AI';
}

function setScreen(s) {
  state.screen = s;
  document.body.dataset.state = s;
}

function load(demo) {
  if (isNeural()) {
    neural.configure({ arena: state.arena, tagger: state.tagger, demo, seed: newSeed() });
    match = neural;
  } else {
    bonus.configure(state.arena, state.mode, state.brain, demo);
    match = bonus;
  }
  queued.vault = queued.slide = queued.hesi = false;
  holdTicks = 0;
}

// The menu sits over a live AI vs AI match on the selected court.
function preview() {
  state.demo = false;
  load(true);
  updateLabels();
}

function openMenu() {
  setScreen('menu');
  preview();
}

function startMatch(demo) {
  if (!match) return;
  state.demo = demo;
  load(demo);
  document.activeElement?.blur();
  setScreen('play');
  updateLabels();
}

const DEMO_HOLD_TICKS = 84;
let holdTicks = 0;
let calloutTimer = 0;
function showCallout(text, tone = '') {
  const el = $('callout');
  el.textContent = text;
  el.className = 'show ' + (tone === 'danger' ? 'danger' : tone === 'gold' ? 'gold' : '');
  const fl = $('flash');
  fl.className = tone === 'breaker' ? 'breaker' : '';
  fl.style.opacity = tone === 'danger' ? '0.85' : tone === 'breaker' ? '0.65' : '0';
  clearTimeout(calloutTimer);
  calloutTimer = setTimeout(() => {
    el.classList.remove('show');
    fl.style.opacity = '0';
  }, 750);
}

// Controls
window.addEventListener('keydown', (e) => {
  const k = e.code;
  if (state.screen !== 'menu' && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault();
  keys.add(k);
  if (e.repeat) return;
  if (state.screen === 'menu' && k === 'Enter' && e.target.id !== 'btn-watch') { startMatch(false); return; }
  if (state.screen === 'over' && (k === 'Space' || k === 'Enter')) { startMatch(false); return; }
  if (k === 'Escape' && state.screen !== 'menu') { openMenu(); return; }
  if (state.screen === 'play') {
    if (k === 'Space') queued.vault = true;
    if (k === 'ShiftLeft' || k === 'ShiftRight' || k === 'KeyC') queued.slide = true;
    if (k === 'KeyE' || k === 'KeyQ') queued.hesi = true;
    if (k === 'KeyR') startMatch(state.demo);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('contextmenu', (e) => {
  if (state.screen === 'play') { e.preventDefault(); queued.hesi = true; }
});
window.addEventListener('resize', () => view.resize());

// Touch joystick & buttons
const pad = $('pad-base'), knob = $('pad-knob');
pad.addEventListener('pointerdown', (e) => { touch.id = e.pointerId; pad.setPointerCapture(e.pointerId); });
pad.addEventListener('pointermove', (e) => {
  if (e.pointerId !== touch.id) return;
  const r = pad.getBoundingClientRect();
  const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const d = Math.hypot(dx, dy), max = 42, cl = Math.min(d, max);
  const nx = d > 1 ? dx / d : 0, ny = d > 1 ? dy / d : 0;
  touch.ix = nx * (cl / max); touch.iz = ny * (cl / max);
  knob.style.transform = `translate(${nx * cl}px, ${ny * cl}px)`;
});
const clearPad = () => { touch.id = null; touch.ix = 0; touch.iz = 0; knob.style.transform = ''; };
pad.addEventListener('pointerup', clearPad);
pad.addEventListener('pointercancel', clearPad);
$('t-hesi').addEventListener('pointerdown', () => { queued.hesi = true; });
$('t-vault').addEventListener('pointerdown', () => { queued.vault = true; });
$('t-slide').addEventListener('pointerdown', () => { queued.slide = true; });

// UI Buttons
$('setup').addEventListener('submit', (e) => { e.preventDefault(); startMatch(false); });
$('btn-watch').addEventListener('click', () => startMatch(true));
$('btn-again').addEventListener('click', () => startMatch(false));
$('btn-over-menu').addEventListener('click', openMenu);
$('btn-menu').addEventListener('click', openMenu);
$('btn-demo-toggle').addEventListener('click', () => startMatch(!state.demo));

let last = 0, acc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.08, (now - last) / 1000);
  last = now;
  acc += dt;

  while (acc >= 1 / FPS - 1e-6) {
    acc -= 1 / FPS;
    let ix = touch.ix, iz = touch.iz;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) iz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) iz += 1;
    const il = Math.hypot(ix, iz);
    if (il > 1) { ix /= il; iz /= il; }

    match.step({ ix, iz, vault: queued.vault, slide: queued.slide, hesi: queued.hesi });
    queued.vault = queued.slide = queued.hesi = false;

    for (const ev of match.events) {
      if (ev.type === 'callout' && state.screen === 'play') showCallout(ev.text, ev.tone);
    }

    // Loop demo & menu background seamlessly
    if (match.finished) {
      if (state.screen === 'menu' || state.demo) {
        // Hold the final pose long enough to read the result, then run the next round.
        if (++holdTicks > DEMO_HOLD_TICKS) { holdTicks = 0; match.reset(); }
      } else if (state.screen === 'play') {
        state.best[bestKey()] = Math.max(state.best[bestKey()] || 0, match.time);
        const box = $('over').firstElementChild;
        box.className = 'glass result' + (match.won ? ' win' : '');
        $('over-kicker').textContent = match.won ? 'CLEAN ESCAPE' : 'CAUGHT';
        $('over-title').textContent = match.won ? 'UNTOUCHED' : 'TAGGED';
        $('over-time').textContent = `${match.time.toFixed(2)} s`;
        $('over-detail').textContent = match.reason;
        setScreen('over');
      }
    }
  }

  // HUD updates
  $('hud-time').textContent = match.time.toFixed(2).padStart(5, '0');
  $('hud-jukes').textContent = String(match.jukes);
  $('hud-moves').textContent = String(match.moves);
  $('hud-best').textContent = `${(state.best[bestKey()] || 0).toFixed(1)}s`;
  $('bar-hesi').style.width = `${Math.round((1 - match.player.hesiCd / 1.05) * 100)}%`;
  $('bar-slide').style.width = `${Math.round((1 - match.player.slideCd / 0.85) * 100)}%`;

  view.render(match, {
    predict: $('opt-predict').checked,
    trails: $('opt-trails').checked,
  }, state.screen === 'menu');
  match.events.length = 0;
}

$('opt-predict').checked = flag('predict', true);
$('opt-trails').checked = flag('trails', true);
buildCards($('pick-arena'), Object.values(COURTS), 'arena', state.arena, (v) => {
  if (state.tagger === champion(state.arena)) state.tagger = champion(v);
  else if (state.tagger === 'g6') state.tagger = 'g5';
  state.arena = v;
  buildTaggerCards();
  preview();
});
buildCards($('pick-mode'), MODES, 'mode', state.mode, (v) => { state.mode = v; buildTaggerCards(); preview(); });
buildTaggerCards();

try {
  neural = new NeuralMatch(await loadTrained());
  openMenu();
  document.body.dataset.ready = 'true';
  if (flag('demo', false)) startMatch(true);
  else if (flag('play', false)) startMatch(false);
  window.__tagArena = { state, startMatch, get match() { return match; } };
  requestAnimationFrame((now) => { last = now; loop(now); });
} catch (err) {
  // Never swap in a hand-coded opponent under the trained-weights label.
  console.error(err);
  for (const el of document.querySelectorAll('.weights-badge')) el.textContent = 'TRAINED WEIGHTS DID NOT LOAD. RELOAD THE PAGE.';
}
