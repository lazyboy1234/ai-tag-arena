import {Match,HZ,LIMIT} from './match.js';
import {Planner} from './pathviz.js';
import {Minimap} from './routes.js';
import {Court,MODES,VIEWS,motion,animate,interpolate} from './camera.js';
import {touchControls} from './input.js';
import {read,save,beaten,beat} from './progress.js';
import {mind,wake} from './brains.js';
import {Pace} from './pace.js';
import {Recorder,count,download} from './record.js';

const $=id=>document.getElementById(id);
const show=(id,value)=>{const el=$(id); if (el.textContent!==value) el.textContent=value;};
const step=1/HZ, PITCH_LIMIT=82*Math.PI/180;
const arenas=[
  ['mega_chase','Mega Chase','54 m'], ['rooftop_park','Rooftop Park','56 m'], ['pro_compound','Pro Compound','52 m']
];
const roles=[
  ['runner','Runner','Last 30 seconds. Hesi split when they get close, dash to pull away, and save stamina when clear.'],
  ['tagger','Tagger','Tag them in 30 seconds. If they slow down in front of you, ease off or you will slip.'],
  ['watch','Watch AI vs AI','Watch both agents play the selected level.']
];
// Measured with the hesi split and dash over 360 rounds a side (600 for the last level). `time` is mean seconds: how soon the tagger catches practice runners, how long the runner lasts.
// `dodges`: this runner looks half a second ahead when a tag is about to land and picks the best way out.
// `caught` is the share of those rounds that ended in a tag, `hours` the play time each side was trained on.
const levels=[
  {id:'1',name:'Rookie',heat:{tagger:4,runner:0},hours:{tagger:137,runner:137},time:{tagger:22,runner:12},caught:{tagger:59,runner:99}},
  {id:'2',name:'Chaser',heat:{tagger:2.5,runner:0},hours:{tagger:137,runner:580},time:{tagger:16,runner:14},caught:{tagger:81,runner:94}},
  {id:'3',name:'Hunter',heat:{tagger:2.5,runner:1.5},hours:{tagger:580,runner:990},time:{tagger:10,runner:18},caught:{tagger:97,runner:87}},
  {id:'4',name:'Expert',heat:{tagger:0,runner:0},hours:{tagger:990,runner:990},time:{tagger:8,runner:27},caught:{tagger:99,runner:33}},
  {id:'5',name:'Final',heat:{tagger:0,runner:.35},dodges:true,hours:{tagger:12840,runner:20820},time:{tagger:6,runner:30},caught:{tagger:99,runner:2}}
];
const facts=level=>{
  if(state.role==='watch')return ['','Trained on '+level.hours.tagger.toLocaleString('en-US')+' hours of play.'];
  const bot=state.role==='runner'?'tagger':'runner',hours='Trained on '+level.hours[bot].toLocaleString('en-US')+' hours of play. ';
  return bot==='tagger'?['tags in '+level.time.tagger+' s',hours+'It caught practice runners in '+level.caught.tagger+'% of rounds.']
    :['lasts '+level.time.runner+' s',hours+'Practice taggers caught it in '+level.caught.runner+'% of rounds.'];
};
const state={arena:0,level:0,role:'runner',screen:'menu'};
const matches={}, planners={};
const keys=new Set(), queue=new Map();
const map=new Minimap($('minimap')), stage=$('stage');
let court, match, shot, dragging=false;
let last=0,acc=0,previousYaw=0;
const recorder=new Recorder(), version=new URL(import.meta.url).search.slice(3);
const pace=new Pace();
let idle=0;
const touchUI=matchMedia('(pointer:coarse)');
const arena=()=>arenas[state.arena][0];
const level=()=>levels[state.level].id;
const bot=()=>{const {id,heat,dodges}=levels[state.level];return {file:id,heat,dodges};};
const mode=()=>roles.find(r=>r[0]===state.role);
const digits=t=>t.toFixed(2).padStart(5,'0');
const left=tick=>((LIMIT-tick)/HZ).toFixed(1);
const clamp=(a,lo,hi)=>Math.max(lo,Math.min(a,hi));
const delta=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));

function screen(name) {
  state.screen=document.body.dataset.screen=name;
  touch.reset();keys.clear();queue.clear();dragging=false;
  if(name!=='paused')acc=0;
  frameCount=0;fpsStart=0;pace.reset();
  if (name!=='play' && document.pointerLockElement) document.exitPointerLock();
  document.activeElement?.blur();
}
function select(id,list,selected,draw,choose) {
  $(id).replaceChildren(...list.map((item,index)=>{
    const b=document.createElement('button');
    b.dataset.id=item.id||item[0]; b.setAttribute('aria-pressed',String(selected===index)); b.innerHTML=draw(item,index);
    b.onclick=()=>{
      choose(item,index);
      menuText();
      preview();
      $(id).children[index].focus({preventScroll:true});
    };
    return b;
  }));
}
function menuText() {
  document.body.dataset.role=state.role;
  const wins=levels.map(({id})=>state.role!=='watch' && beaten(arena(),state.role,id));
  const {name}=levels[state.level],[,explanation]=facts(levels[state.level]);
  show('intel','Level '+(state.level+1)+' / '+name);
  show('explain',explanation);
  controls();
  select('modes',roles,roles.indexOf(mode()),r=>r[1],r=>state.role=r[0]);
  select('arenas',arenas,state.arena,a=>'<span>'+a[1]+'</span><small>'+a[2]+'</small>',(_,i)=>state.arena=i);
  select('levels',levels,state.level,(level,i)=>{
    return '<b>Level '+(i+1)+'</b><span>'+level.name+'</span><small>'+facts(level)[0]+'</small><i class="'+(wins[i]?'won':'')+'" aria-label="'+(wins[i]?'Beaten':'Unlocked')+'">'+(wins[i]?'✓':'')+'</i>';
  },(_,i)=>state.level=i);
  show('cleared',state.role==='watch'?'AI vs AI':wins.filter(Boolean).length+' / 5 beaten');
  show('objective',mode()[2]);show('size',arenas[state.arena][2]);show('court',arenas[state.arena][1]);
  startLabel();
}
// What each key does for this role, on the menu and the pause screen.
const split=()=>state.role==='tagger'?['Juke','Dive']:['Hesi split','Dash'];
function controls() {
  const [e,f]=split(),list=state.role==='watch'?[['V','Camera'],['P','Pause']]:
    [['WASD','Run'],['Space','Jump'],['Shift','Slide'],['E',e],['F',f],['Q','Look back'],['V','Camera'],['R','Restart']];
  for(const el of document.querySelectorAll('.controls'))el.innerHTML=list.map(([k,what])=>'<span><kbd>'+k+'</kbd>'+what+'</span>').join('');
}
function startLabel() {
  $('start').innerHTML=(state.role==='watch'?'Watch round':'Play Level '+(state.level+1))+' <kbd>Enter</kbd>';
}
const settings=['','-pause'];
const storedSens=Number(read('parkour-sens'));
let sensitivity=storedSens>0 ? clamp(storedSens,25,300) : 100;
function showSensitivity() {
  for(const suffix of settings) {
    $('sens'+suffix).value=sensitivity;
    show('sensvalue'+suffix,sensitivity+'%');
  }
}
for(const suffix of settings) {
  $('sens'+suffix).oninput=e=>{
    sensitivity=Number(e.target.value);
    showSensitivity();
    save('parkour-sens',String(sensitivity));
  };
}
showSensitivity();
const storedFov=Number(read('parkour-fov'));
let fov=Number.isInteger(storedFov) && storedFov>=72 && storedFov<=105?storedFov:86;
let crisp=read('parkour-graphics')==='crisp';
function displaySettings() {
  for(const suffix of settings) {
    $('fov'+suffix).value=fov;
    show('fovvalue'+suffix,fov+'°');
    $('graphics'+suffix).value=crisp?'crisp':'fps';
  }
  if(court)court.baseFov=fov;
  if(state.screen==='paused')court.draw(match,shot.renderView,0,shot,false);
}
for(const suffix of settings) {
  $('fov'+suffix).oninput=e=>{
    fov=Number(e.target.value);
    save('parkour-fov',String(fov));displaySettings();
  };
  $('graphics'+suffix).onchange=e=>{
    crisp=e.target.value==='crisp';
    save('parkour-graphics',e.target.value);
    if(court)resize();
    displaySettings();
  };
}
displaySettings();

// Fetch only the chosen court and keep only that one. Ignore stale completions
// if the selection changes.
const loading=new Map();
async function loadCourt(id) {
  const m=await Match.load(id);
  if(m.arena?.id!==id)throw new Error('Wrong court: '+id);
  planners[id]=new Planner(m.arena,m.env);
  matches[id]=m;
}
async function preview() {
  const id=arena(),pick=bot(),current=()=>id===arena() && pick.file===bot().file;
  if(!matches[id] || !mind(pick,'tagger') || !mind(pick,'runner')) {
    $('start').disabled=true;
    show('start','Loading '+(matches[id]?'Level '+(state.level+1):arenas[state.arena][1]));
    document.body.dataset.ready='false';
    if(!matches[id] && !loading.has(id))loading.set(id,loadCourt(id));
    try {await Promise.all([loading.get(id),wake(pick)]);}
    catch {
      if(current())show('objective','Could not load this round. Select it again to retry.');
      return;
    } finally {loading.delete(id);}
    for(const other of Object.keys(matches))
      if(other!==arena()){delete matches[other];delete planners[other];}
  }
  if(!current() || state.screen!=='menu')return;
  prepare(true);
  startLabel();
  $('start').disabled=false;
  document.body.dataset.ready='true';
}

function prepare(menu) {
  const human=menu||state.role==='watch'?null:state.role;
  const role=human || 'runner', id=arena(), pick=bot();
  match=matches[id];
  const seed=crypto.getRandomValues(new Uint32Array(1))[0] || 1;
  match.begin({tagger:mind(pick,'tagger'),runner:mind(pick,'runner'),human,seed});
  if(human)recorder.begin({court:id,side:human,level:level(),page:version,seed,start:[0,1,32,33].map(i=>match.cur[i])});
  const v=match.view(1), me=v[role], planner=planners[id];
  const first=planner.sample(v,role,me.yaw,0);
  let yaw=me.yaw;
  if (human) {
    const route=human==='runner'?first.forks[0]:first.chase;
    const p=route.find(p=>Math.hypot(p[0]-me.x,p[2]-me.z)>1.6) || route.at(-1);
    yaw=Math.atan2(p[2]-me.z,p[0]-me.x);
  }
  if(first.yaw!==yaw) {
    first.yaw=yaw;Object.assign(first.features,planner.sensors(me,yaw));
  }
  shot={role,mode:human?'first_person':'chase',body:motion(),prevBody:motion(),display:motion(),
    planner,plan:first,view:v,prevView:v,renderView:match.view(1),
    look:{yaw,pitch:-.11,back:0,prevBack:0,held:false,yawStep:0,lastYaw:yaw}};
  interpolate(shot,1);
  map.lastDraw=-Infinity;
  if (menu) {
    court.setInset(menuInset());
  } else {
    court.setInset(0);
    show('fps','');show('ms','');
    show('badge','Level '+(state.level+1)+' '+levels[state.level].name);show('role',human==='runner'?'You run':human?'You chase':'AI vs AI');
    const words=split();
    for(const m of moves) {
      m.peak=1;m.state='';
      const name=m.el.dataset.code==='KeyE'?words[0]:m.el.dataset.code==='KeyF'?words[1]:'';
      if(name)m.el.children[1].textContent=name;
    }
    $('call').textContent='';$('timer').dataset.end='false';
    $('swipe').hidden=false;
  }
}
const menuInset=()=>innerWidth>760 && innerHeight>620?$('setup').getBoundingClientRect().right:0;
function canLook() {
  return state.screen==='play' && match?.human && shot.mode!=='overhead';
}
function lockHint() {
  $('lock').hidden=touchUI.matches || !canLook() || !!document.pointerLockElement;
}
function lock() {
  lockHint();
  if (touchUI.matches || !canLook() || document.pointerLockElement) return;
  // Keep system acceleration. A declined request never disables drag or
  // prevents the next press from trying again with fresh user activation.
  try {stage.requestPointerLock?.()?.catch(lockHint);} catch {lockHint();}
}
document.addEventListener('pointerlockchange',()=>{
  if (!canLook() && document.pointerLockElement===stage) document.exitPointerLock();
  lockHint();
});
function start() {
  if($('start').disabled || !matches[arena()] || !mind(bot(),'tagger') || !mind(bot(),'runner'))return;
  screen('play');prepare(false);lock();last=performance.now();
}
function menu() {screen('menu');menuText();preview();}
function pause() {
  if (state.screen!=='play') return;
  screen('paused');
  $('manual').hidden=!match.human;
  show('paused-time',digits(match.time)+' s');
  show('pause-info',arenas[state.arena][1]+' / Level '+(state.level+1)+' / '+mode()[1]);
}
function resume() {
  const phase=acc;screen('play');acc=phase;
  lock();last=performance.now();
}
function finish() {
  const win=!!match.human && match.won;
  const saved=win && beat(arena(),state.role,level());
  if(match.human)recorder.end(match.result);
  const kept=count();$('rounds').hidden=!kept;show('rounds','Save my '+(kept===1?'round':kept+' rounds'));
  screen('over');
  show('end-level',arenas[state.arena][1]+' / Level '+(state.level+1)+' / '+levels[state.level].name);
  show('result',(!match.human ? (match.tagged?'Tagger wins':'Runner wins') :
    state.role==='runner'?(win?'You escaped':'Tagged!'):(win?'You caught them':'They escaped')));
  // Three numbers, then the one thing to try next.
  const chasing=match.human==='tagger',slips=match.breaks,key='parkour-best-'+[arena(),state.role,level()].join('-');
  const before=Number(read(key)),counts=match.human && (!chasing || win);
  const best=counts?(before>0?(chasing?Math.min:Math.max)(before,match.time):match.time):before;
  if(counts && best!==before)save(key,best.toFixed(2));
  show('time-label',!match.human?'Time':chasing?(win?'Caught in':'Time'):'You lasted');
  show('slips-label',chasing?'You slipped':'Tagger slipped');
  show('end-time',match.time.toFixed(1)+' s');show('end-slips',slips+(slips===1?' time':' times'));
  $('end-best').parentElement.hidden=!match.human;show('end-best',best>0?best.toFixed(1)+' s':'None yet');
  show('result-detail',win?(saved?'Level beaten.':'Level beaten this session.'):!match.human?'':
    chasing?(slips?'Ease off as you get close. Rush in and the runner makes you slip.':'Cut across their path, then '+(touchUI.matches?'tap Dive.':'press F to dive.')):
    slips?'After a slip, run away from the tagger, not past them.':(touchUI.matches?'Tap Split':'Press E')+' when it turns gold. A rushing tagger slips.');
  $('next').hidden=(!win && !!match.human) || state.level===levels.length-1;
  $('again').innerHTML=(match.human?'Play again':'Watch again')+' <kbd>Space</kbd>';
}
$('start').onclick=$('again').onclick=start;
$('next').onclick=async()=>{
  state.level++;
  try {await wake(bot());} catch {menu();return;}
  if(state.screen==='over')start();
};
$('home').onclick=$('leave').onclick=menu;
$('resume').onclick=resume;
$('manual').onclick=start;
$('pause').onclick=pause;
$('rounds').onclick=download;
$('change-view').onclick=switchCamera;
function switchCamera() {
  const next=MODES[(MODES.indexOf(shot.mode)+1)%3];
  if (next==='overhead') {
    previousYaw=shot.look.yaw; shot.look.yaw=-Math.PI/2;
    document.exitPointerLock?.();
  } else if (shot.mode==='overhead') shot.look.yaw=match.human?previousYaw:match.view(1).runner.yaw;
  shot.mode=next;
  shot.look.lastYaw=shot.look.yaw;shot.look.yawStep=0;
  if (next==='first_person') lock();
}
const actions={Space:'vault',KeyC:'slide',ShiftLeft:'slide',ShiftRight:'slide',KeyE:'hesi',KeyF:'dive'};
function press(k) {
  keys.add(k);
  if(actions[k])queue.set(actions[k],k==='Space'?1:9);
  // These moves need breath. Shake the bar instead of doing nothing. A hesi split works without any.
  if((k==='KeyF' || k==='KeyE' && match?.human==='tagger') && match.human && shot.view[match.human].winded)
    $('gauge').animate([0,-7,7,-4,4,0].map(x=>({transform:'translateX('+x+'px)'})),220);
}
const touch=touchControls(stage,(x,y)=>{if(canLook())turn(x*2.2,y*2.2);},press,k=>keys.delete(k));
addEventListener('keydown',e=>{
  if (!match || e.metaKey || e.ctrlKey || e.altKey) return;
  const k=e.code;
  if (k==='KeyR' && state.screen!=='menu') {
    e.preventDefault();
    if (!e.repeat) start();
    return;
  }
  if (state.screen!=='play') {
    if (e.repeat || (k!=='Escape' && k!=='KeyP' && ['INPUT','SELECT'].includes(e.target.tagName))) return;
    if(e.target.tagName==='BUTTON' && ['Enter','Space'].includes(k))return;
    if (state.screen==='over' && (k==='Enter'||k==='Space')) {e.preventDefault();start();}
    else if (state.screen==='menu' && k==='Enter') {e.preventDefault();start();}
    else if (state.screen==='paused' && ['Escape','KeyP','Enter'].includes(k)) resume();
    else if (k==='Escape' && state.screen==='over') menu();
    return;
  }
  if (k.startsWith('Arrow') || k==='Space') e.preventDefault();
  if (e.repeat) return;
  press(k);
  if (k==='KeyP' || k==='Escape') pause();
  else if (k==='KeyV') switchCamera();
});
addEventListener('keyup',e=>keys.delete(e.code));
addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if (document.hidden) pause();});
addEventListener('mousedown',e=>{
  if (state.screen!=='play' || e.target.closest('button,a,input,select')) return;
  if (e.button===1) {e.preventDefault();keys.add('Middle');}
  if (e.button===0 && canLook()) {e.preventDefault();dragging=true;lock();}
});
addEventListener('mouseup',e=>{
  if (e.button===1) keys.delete('Middle');
  if (e.button===0) dragging=false;
});
addEventListener('mousemove',e=>{
  if (!canLook() || (!document.pointerLockElement && !(dragging && (e.buttons&1)))) return;
  turn(e.movementX,e.movementY);
});
function turn(x,y) {
  const speed=.0036*sensitivity/100;
  shot.look.yaw+=x*speed;
  shot.look.pitch=clamp(shot.look.pitch-y*speed,-PITCH_LIMIT,PITCH_LIMIT);
}
const down=(a,b)=>keys.has(a) || (b && keys.has(b))?1:0;
const actionKeys=Object.entries(actions);
function control(view) {
  const {look,mode}=shot;
  const before=look.yaw;
  const arrows=down('ArrowRight')-down('ArrowLeft');
  if (!match.human) {
    look.yaw+=delta(view.runner.yaw-look.yaw)*.155;
  } else if (mode!=='overhead') look.yaw+=arrows*step*4.2;
  look.yawStep=look.yaw-before;
  look.prevBack=look.back;
  look.held=mode!=='overhead' && !!down('KeyQ','Middle');
  look.back+=((look.held?Math.PI:0)-look.back)*.33;
  if (!match.human) return null;
  const dx=Math.cos(look.yaw),dz=Math.sin(look.yaw);
  const forward=touch.axis.forward+down('KeyW','ArrowUp')-down('KeyS','ArrowDown');
  const side=touch.axis.side+down('KeyD')-down('KeyA')+(mode==='overhead'?arrows:0);
  const length=Math.max(1,Math.hypot(side,forward));
  const input={ix:Math.fround((forward*dx-side*dz)/length),iz:Math.fround((forward*dz+side*dx)/length),side:side/length};
  for (const [move,ticks] of queue) {
    input[move]=ticks>0;
    if (ticks<=1) queue.delete(move); else queue.set(move,ticks-1);
  }
  for (const [code,move] of actionKeys) if (keys.has(code)) input[move]=true;
  return input;
}

function tick(menu) {
  if (match.finished) {if (menu && matches[arena()]) prepare(true); return;}
  const {view:v,look,role,body,prevBody,planner}=shot;
  const input=menu?null:control(v);
  const act=match.step(input);
  if(act)recorder.push(act,look.yaw,look.pitch,match.cur);
  for(const e of match.events)if(!menu && e.type==='slip'){
    call(match.human==='tagger'?'You slipped':'Tagger slipped');
    // A split that works gives the runner some breath back.
    if(match.human==='runner')$('gauge').animate([{boxShadow:'0 0 0 4px #7df2a0'},{boxShadow:'0 0 0 14px #7df2a000'}],600);
  }
  match.events.length=0;
  shot.prevView=v;
  shot.view=match.view(1);
  const a=shot.view[role];
  Object.assign(prevBody,body);
  animate(body,a,input?.side || 0,step,delta(look.yaw-look.lastYaw)/step,look.yaw);
  look.lastYaw=look.yaw;
  shot.plan=planner.sample(shot.view,role,look.yaw+look.back,match.tick);
}

const threatBox=$('threat'),threatArrow=threatBox.firstElementChild,threatText=threatBox.lastElementChild;
function threat(v,words) {
  const me=v[shot.role], other=me===v.runner?v.tagger:v.runner;
  const angle=delta(Math.atan2(other.z-me.z,other.x-me.x)-shot.look.yaw-shot.look.back);
  const half=Math.atan(Math.tan(court.viewFov*Math.PI/360)*court.camera.aspect);
  const el=threatBox;
  const hidden=shot.mode==='overhead' || Math.abs(angle)<half;
  if(el.hidden!==hidden)el.hidden=hidden;
  if(hidden)return;
  const side=Math.sin(angle), front=Math.cos(angle);
  if(words) {
    const behind=front<-.27, dir=Math.abs(side)<.20?'':side>0?'right':'left';
    const label=behind?'Behind '+dir:dir==='right'?'Right':'Left',gap=shot.plan.features.straight_dist;
    const text=label.trim()+' '+gap.toFixed(gap<10?1:0)+' m'+(other.winded?', winded':'');
    if(threatText.textContent!==text)threatText.textContent=text;
  }
  const x=court.width/2,y=court.height/2;
  if(touchUI.matches) {point(x,y*.64,angle);return;}
  const w=x-130,h=y-215;
  const radius=Math.min(Math.max(12,w)/Math.max(.01,Math.abs(side)),Math.max(12,h)/Math.max(.01,Math.abs(front)));
  // Clear of the map and the clock above, and of the move bar below.
  point(x+side*radius,Math.max(y-front*radius, Math.abs(side)>.6 ? Math.min(340,y) : 130),angle);
}
// The other athlete's stamina floats over their head.
const foe=$('foe'),foeFill=foe.firstElementChild,spot={x:0,y:0,away:0};
const gasState=a=>a.winded?'winded':a.stamina<.3?'low':'ok';
function rival(v,words) {
  const a=shot.role==='runner'?v.tagger:v.runner;
  const seen=shot.mode!=='overhead' && court.locate(a.x,a.y+(a.pose===4||a.pose===5?1.3:2.12),a.z,spot);
  if(foe.hidden===seen)foe.hidden=!seen;
  if(!seen)return;
  foe.style.transform='translate('+spot.x.toFixed(1)+'px,'+spot.y.toFixed(1)+'px) translate(-50%,-50%) scale('+clamp(8/spot.away,.6,1.2).toFixed(3)+')';
  if(!words)return;
  foe.dataset.gas=gasState(a);foeFill.style.transform='scaleX('+a.stamina.toFixed(3)+')';
}
// Moves finished layers only. Nothing is laid out or painted again.
function point(x,y,angle) {
  threatBox.style.transform='translate('+x.toFixed(1)+'px,'+y.toFixed(1)+'px) translate(-50%,-50%)';
  threatArrow.style.transform='rotate('+angle.toFixed(3)+'rad)';
}

// The four moves in the bar. Each fills back up as it gets ready and lights up while it runs or when it is the move to make.
const moves=[...document.querySelectorAll('#moves button')].filter(el=>el.dataset.code!=='KeyQ').map(el=>({el,fill:el.lastElementChild,peak:1,state:'',at:-1}));
const during={Space:[7,8,9],KeyC:[4],KeyE:[1,2],KeyF:[3,5]};
// A tagger this close and closing this fast cannot stop: the moment to split.
function bite(v) {
  const {tagger:t,runner:r}=v,dx=r.x-t.x,dz=r.z-t.z,d=Math.hypot(dx,dz);
  return d<4.8 && d>1.9 && Math.abs(r.y-t.y)<1.1 && (t.vx*dx+t.vz*dz)/d>5.2;
}
function bar(v) {
  const me=v[shot.role],cool=match.cooldown(shot.role),free=!me.pose && !me.winded;
  const hot=match.human==='runner'?!me.pose && me.y<=me.surface+.006 && cool<=0 && bite(v) && 'KeyE':match.human==='tagger' && free && cool<=0 && match.distance<2.6 && 'KeyF';
  for(const m of moves) {
    const {code}=m.el.dataset,on=during[code].includes(me.pose) && !(code==='Space' && me.pose===7 && me.y<=me.surface+.006);
    const wait=code==='Space'?0:cool,tired=me.winded && (code==='KeyF' || code==='KeyE' && shot.role==='tagger');
    if(wait>m.peak || wait<=0)m.peak=Math.max(1,wait);
    const now=on?'on':wait>0||tired?'wait':hot===code?'hot':'ready';
    if(m.state!==now)m.el.dataset.state=m.state=now;
    const at=tired?0:1-wait/m.peak;
    if(m.at!==at){m.at=at;m.fill.style.transform='scaleX('+at.toFixed(3)+')';}
  }
  return hot;
}
function call(text) {
  const el=$('call');el.textContent=text;
  el.getAnimations().forEach(a=>a.cancel());
  el.animate([{opacity:0,transform:'translateX(-50%) scale(1.35)'},{opacity:1,transform:'translateX(-50%) scale(1)',offset:.12},
    {opacity:1,transform:'translateX(-50%) scale(1)',offset:.75},{opacity:0,transform:'translateX(-50%) translateY(-12px)'}],{duration:1100,easing:'ease-out'});
}
let frameCount=0,fpsStart=0;
function frameRate() {
  const now=performance.now();
  if(!fpsStart){fpsStart=now;return;}
  frameCount++;
  if(now-fpsStart<500)return;
  const ms=(now-fpsStart)/frameCount;
  const fps=1000/ms;
  show('fps',fps.toFixed(fps<10?1:0)+' FPS');
  show('ms',ms.toFixed(1)+' ms');
  frameCount=0;fpsStart=now;
}
function hud(v) {
  frameRate();
  map.draw(match.arena,v,shot.plan,court.clock);
  // The arrow follows every frame. Numbers change 15 times a second, as fast as anyone can read them.
  const words=!(match.tick-shot.hudTick<4) || shot.hudMode!==shot.mode || match.finished;
  threat(v,words);rival(v,words);
  if(!words)return;
  shot.hudTick=match.tick;shot.hudMode=shot.mode;
  const {tier,features:f,me}=shot.plan;
  show('clock',left(match.tick)); $('progress').style.transform='scaleX('+(1-match.tick/LIMIT).toFixed(4)+')';
  if(match.tick>LIMIT-5*HZ)$('timer').dataset.end='true';
  show('path',f.path_dist.toFixed(0)+' m');show('gap',f.straight_dist.toFixed(1)+' m');
  show('tier',tier);
  const hot=bar(v);
  const speed=Math.hypot(me.vx,me.vz);
  show('speed',speed.toFixed(1));
  const {stamina,winded}=v[shot.role];
  $('gas').style.transform='scaleX('+stamina.toFixed(3)+')';
  $('gauge').dataset.gas=gasState(v[shot.role]);show('breath',winded?'Winded':'Stamina');
  $('gauge').dataset.fast=String(speed>9);
  show('camera',VIEWS[MODES.indexOf(shot.mode)]);
  $('reticle').hidden=shot.mode==='overhead';
  lockHint();
  let prompt=match.human && winded?(speed<.4?'Catching your breath':'Winded  /  Stop to recover'):'';
  if (match.human && !winded && !me.pose && match.cooldown(match.human)<=0) {
    const dx=Math.cos(shot.look.yaw), dz=Math.sin(shot.look.yaw);
    for (const o of shot.planner.objects) {
      const up=o.y_top-me.y;
      if (o.kind==='ramp'||up<=.08) continue;
      if (up>1.69) {
        if (o.pass_under && o.y_bottom>me.y+1.81) continue;
        if (up<2.7 && o.hit(me.x,me.z,dx,dz)<2.2) prompt='Space  /  Climb up';
        else if (up>=2.7 && o.kind==='wall' && o.gap(me.x,me.z)<1.3 && speed>5 && o.hit(me.x,me.z,dx,dz)>1.5) prompt='Space  /  Wall run';
        continue;
      }
      if (o.hit(me.x,me.z,dx,dz)<2.5) prompt=o.slide_under?'Space  /  Hurdle     Shift  /  Slide':'Space  /  Jump onto '+o.kind.replace('stair_block','terrace');
    }
  }
  if(hot)prompt=hot==='KeyF'?'F  /  Dive now':'E  /  Hesi split now';
  show('tip',touchUI.matches?prompt.replace(/(Space|Shift|E|F)  \/  /g,''):prompt);
}

function frame(now) {
  const dt=clamp((now-last)/1000,0,.25); last=now;
  const menu=state.screen==='menu';
  if ((menu && match && document.body.dataset.ready==='true') || state.screen==='play') {
    acc+=dt;
    let moved=false;
    while (acc+1e-9>=step && (menu || state.screen==='play')) {
      acc-=step; tick(menu);moved=true;
      if (!menu && match.finished) break;
    }
    idle+=dt;
    // The menu court never needs more than one picture per step.
    if(moved || !menu) {
      if(!menu && !crisp && pace.frame(now))court.setGraphics(false,pace.level);
      const v=interpolate(shot,match.finished?1:clamp(acc/step,0,1));
      court.draw(match,v,idle,shot,menu);idle=0;
      if (!menu) hud(v);
    }
    if (!menu && match.finished) finish();
  }
  requestAnimationFrame(frame);
}
function resize() {
  court?.setGraphics(crisp,pace.level);
  court?.setInset(state.screen==='menu'?menuInset():0);
}
addEventListener('resize',()=>{resize();displaySettings();});
function openCourt() {
  court=new Court(stage);
  if(crisp||pace.level)court.setGraphics(crisp,pace.level);
  displaySettings();
}
// The page keeps no spare copy of meshes or pictures, so a lost GPU context
// rebuilds the court. The round itself lives in WASM and carries on.
stage.addEventListener('webglcontextrestored',()=>{
  court.renderer.dispose();
  openCourt();resize();
  if(match && state.screen!=='menu')court.draw(match,shot.renderView,0,shot,false);
});
try {
  // Come back to the level after the hardest one already beaten.
  state.level=Math.min(levels.length-1,1+Math.max(-1,...levels.map(({id},i)=>beaten(arena(),state.role,id)?i:-1)));
  // The court and its bots download while the graphics card gets ready.
  const first=preview();
  openCourt();
  menuText();
  await first;
  window.__parkour={state,matches,get match(){return match;},get shot(){return shot;},get court(){return court;}};
  requestAnimationFrame(now=>{last=now;frame(now);});
} catch(error) {
  show('start','Could not load arena');
  show('objective',error.message);
  console.error(error);
}
