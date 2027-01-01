// Local-only inference. All physics, 60 Hz histories, route queries and both MLPs live in WASM.
export function brain(weights, level, role='tagger') {
  const entry=weights?.policies?.[level];
  if (weights?.version!==3 || weights.head_length!==14278 || !entry?.[role])
    throw new RangeError('Expected a v3 checkpoint for '+level+' / '+role);
  const data=atob(entry[role]);
  if(data.length!==4*14278) throw new RangeError('Bad policy length');
  const bytes=Uint8Array.from(data, c=>c.charCodeAt(0));
  const values=new Float32Array(14278), view=new DataView(bytes.buffer);
  for(let i=0;i<values.length;i++) values[i]=view.getFloat32(i*4,true);
  if(!values.every(Number.isFinite)) throw new TypeError('Non-finite policy');
  return values;
}
// `routes` is the court's deflated route file: a fetch body or plain bytes.
export async function environment(bytes, weights, tagger='L5_FINAL', runner='L5_FINAL', routes) {
  let heap;
  const env={atan2f:Math.atan2,
    memcpy(d,s,n){heap.copyWithin(d,s,s+n);return d;},
    memset(d,c,n){heap.fill(c,d,d+n);return d;}};
  const {module,instance:{exports:m}}=await WebAssembly.instantiate(bytes,{env});
  heap=new Uint8Array(m.memory.buffer);
  const [map]=WebAssembly.Module.customSections(module,'arena');
  if(!map)throw new TypeError('Missing arena geometry');
  const arena=JSON.parse(new TextDecoder().decode(map));
  if(m.weight_size()!==14278 || m.observation_size()!==151 || m.telemetry_size()!==526)
    throw new TypeError('ABI mismatch');
  // Inflate straight into WASM memory. No second copy of the table ever exists.
  const table=(routes instanceof ReadableStream?routes:new Blob([routes]).stream())
    .pipeThrough(new DecompressionStream('deflate')).getReader();
  let at=m.routes();
  const end=at+m.route_size();
  for(let part;!(part=await table.read()).done;at+=part.value.length){
    if(at+part.value.length>end)throw new RangeError('Wrong route table');
    heap.set(part.value,at);
  }
  if(at!==end)throw new RangeError('Wrong route table');
  const view=(a,n)=>new Float32Array(heap.buffer,a,n);
  const state=view(m.game(),68), moves=view(m.act_data(),12), w=view(m.weights(),28556);
  const obs=view(m.observation(),302), log=view(m.paths(),526);
  let active=false, planned=false;
  // Capture uses the free controller. Explicit neural checkpoints keep their
  // original action ABI and run unmodified for training and parity checks.
  const free=weights==null || (weights.version===2 && weights.head_length===32);
  const levels=['L1','L2','L3','L4','L5_FINAL'];
  function setTeams(t,r){
    // W0 requests this legacy key only on Rooftop. V3 is one three-map L5,
    // not a sixth level or a separately trained specialist.
    if(t==='L6_PARK')t='L5_FINAL';
    if(r==='L6_PARK')r='L5_FINAL';
    if(planned)throw new Error('Finish this decision before changing teams');
    if(free){
      const ids=[t,r].map(key=>levels.indexOf(key)+1);
      if(ids.includes(0))throw new RangeError('Unknown level');
      m.set_levels(...ids);
      return;
    }
    const heads=[brain(weights,t),brain(weights,r,'runner')];
    const mask=[t,r].map(k=>weights.policies[k].visible);
    if(!mask.every(k=>[9,108,131,151].includes(k)))throw new RangeError('Unknown mask');
    w.set(heads[0]);w.set(heads[1],14278);
    m.configure(...mask);
  }
  function seedCheck(seed){
    if(!Number.isInteger(seed)||seed<1||seed>0xffffffff)throw new RangeError('Invalid seed');
  }
  function start(x,z,rx,rz,seed=1){
    seedCheck(seed);
    if(![x,z,rx,rz].every(Number.isFinite)||!m.legal_start(x,z)||!m.legal_start(rx,rz)
        ||Math.hypot(x-rx,z-rz)<=.94)throw new RangeError('Invalid spawn');
    m.reset(x,z,rx,rz);active=true;planned=false;return state;
  }
  function spawn(seed){
    seedCheck(seed);m.draw(seed);active=true;planned=false;return state;
  }
  function plan(){
    if(!active||state[65])throw new Error('No live round');
    if(!planned){if(free)m.free_think();else m.think();planned=true;}
  }
  function decide(){plan();return [moves.slice(0,6),moves.slice(6)];}
  function step(t=null,r=null){
    if(!active)throw new Error('No live round');
    if(state[65])return state;
    for(const a of [t,r])
      if(a!=null && (a.length!==6 || !Array.from(a).every(v=>Number.isFinite(v)&&Math.abs(v)<=1)))
        throw new RangeError('Expected six finite controls in [-1,1]');
    plan();
    if(t!=null)moves.set(t,0);
    if(r!=null)moves.set(r,6);
    m.physics();planned=false;return state;
  }
  function telemetry(){
    if(!active)throw new Error('No round');
    m.update();
    const xyz=(offset,count)=>Array.from({length:count},(_,i)=>Array.from(log.slice(offset+3*i,offset+3*i+3)));
    return {path_dist:log[0],straight_dist:log[1],path_ratio:log[2],
      tagger_path_wps:xyz(14,log[3]),runner_escape_wps:[xyz(398,log[4]),xyz(446,log[5])],
      runner_escape_dist:log.slice(6,8),intercept_pt:xyz(8,2),
      clearance_rays:[log.slice(494,502),log.slice(510,518)],
      clearance_kind:[log.slice(502,510),log.slice(518,526)],
      rich_obs:[obs.slice(0,151),obs.slice(151)]};
  }
  setTeams(tagger,runner);
  return {arena,state,start,spawn,step,decide,setTeams,telemetry};
}
