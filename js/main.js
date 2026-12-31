import { ARENAS } from './arenas.js';
import { TagMatch, FPS } from './sim.js';
import { ArenaRenderer } from './render3d.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

const MODES = [
  { id: '1v1', name: '1v1 WCT Chase', note: '20s survival' },
  { id: '2v1', name: '2v1 Pincer', note: '2 taggers trap' },
  { id: '3v1', name: '3v1 Chaos', note: '3 taggers hunt' },
  { id: 'playground_tag', name: '6P Tag-Back', note: 'Tag & swap IT' },
];
const BRAINS = [
  { id: 'rookie', name: 'Rookie Chase', note: 'Follows you directly; bites hard on hesi fakes.' },
  { id: 'pro', name: 'Pro Predictor', note: 'Leads your velocity, cuts off exits, vaults & dives.' },
];

const state = {
  arena: ARENAS[params.get('arena')] ? params.get('arena') : 'quad',
  mode: MODES.some((m) => m.id === params.get('mode')) ? params.get('mode') : '1v1',
  brain: params.get('ai') === 'rookie' ? 'rookie' : 'pro',
  screen: 'menu',
  demo: false,
  best: {},
};

const match = new TagMatch();
const view = new ArenaRenderer($('stage'));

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

buildCards($('pick-arena'), Object.values(ARENAS), 'arena', state.arena, (v) => { state.arena = v; match.configure(state.arena, state.mode, state.brain, true); });
buildCards($('pick-mode'), MODES, 'mode', state.mode, (v) => { state.mode = v; match.configure(state.arena, state.mode, state.brain, true); });
buildCards($('pick-brain'), BRAINS, 'brain', state.brain, (v) => { state.brain = v; match.configure(state.arena, state.mode, state.brain, true); });

function setScreen(s) {
  state.screen = s;
  document.body.dataset.state = s;
}

function startMatch(demo) {
  state.demo = demo;
  match.configure(state.arena, state.mode, state.brain, demo);
  setScreen('play');
  updateHudLabels();
}

function updateHudLabels() {
  const m = MODES.find((x) => x.id === state.mode);
  const b = state.brain === 'pro' ? 'PRO PREDICTOR' : 'ROOKIE';
  $('hud-mode').textContent = `${state.demo ? 'DEMO: ' : ''}${ARENAS[state.arena].name.toUpperCase()} / ${m.name.toUpperCase()} (${b})`;
  $('hud-max').textContent = ` / ${match.maxTime.toFixed(1)}s`;
  $('btn-demo-toggle').textContent = state.demo ? 'Take Control (Play)' : 'Watch AI vs AI Demo';
}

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
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault();
  keys.add(k);
  if (state.screen === 'menu' && k === 'Enter') { startMatch(false); return; }
  if (state.screen === 'over' && (k === 'Space' || k === 'Enter')) { startMatch(false); return; }
  if (k === 'Escape') { match.configure(state.arena, state.mode, state.brain, true); setScreen('menu'); return; }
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
$('btn-over-menu').addEventListener('click', () => { match.configure(state.arena, state.mode, state.brain, true); setScreen('menu'); });
$('btn-menu').addEventListener('click', () => { match.configure(state.arena, state.mode, state.brain, true); setScreen('menu'); });
$('btn-demo-toggle').addEventListener('click', () => startMatch(!state.demo));

// Start live background preview on menu (or direct demo/play via URL param)
match.configure(state.arena, state.mode, state.brain, true);
if (params.has('demo')) startMatch(true);
else if (params.has('play')) startMatch(false);

let last = performance.now(), acc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.08, (now - last) / 1000);
  last = now;
  acc += dt;

  while (acc >= 1 / FPS) {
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
        match.reset();
      } else if (state.screen === 'play') {
        const key = `${state.arena}:${state.mode}:${state.brain}`;
        state.best[key] = Math.max(state.best[key] || 0, match.time);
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
  const key = `${state.arena}:${state.mode}:${state.brain}`;
  $('hud-time').textContent = match.time.toFixed(2).padStart(5, '0');
  $('hud-jukes').textContent = String(match.jukes);
  $('hud-moves').textContent = String(match.moves);
  $('hud-best').textContent = `${(state.best[key] || 0).toFixed(1)}s`;
  $('bar-hesi').style.width = `${Math.round((1 - match.player.hesiCd / 1.05) * 100)}%`;
  $('bar-slide').style.width = `${Math.round((1 - match.player.slideCd / 0.85) * 100)}%`;

  view.render(match, {
    predict: $('opt-predict').checked,
    trails: $('opt-trails').checked,
  }, state.screen === 'menu');
  match.events.length = 0;
}

window.__tagArena = { match, state, startMatch };
requestAnimationFrame(loop);
