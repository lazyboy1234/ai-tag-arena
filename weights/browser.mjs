// Map, contact, action inference and simulation run inside the same build of the engine.
// No animation code or hand-authored paths are needed for policy decisions.
export function brain(weights,level,role='tagger'){
  if(level==='NAIVE'&&role==='tagger')return new Float32Array(32);
  const raw=weights?.policies?.[level]?.[role];
  if(!raw)throw new RangeError('Unknown policy: '+level+' / '+role);
  const bytes=atob(raw),out=new Float32Array(32);
  if(bytes.length!==64)throw new RangeError('Expected 32 half weights');
  for(let i=0;i<32;i++){
    const u=bytes.charCodeAt(2*i)|(bytes.charCodeAt(2*i+1)<<8);
    const e=(u>>10)&31,f=u&1023;
    if(e===31)throw new TypeError('Invalid half');
    out[i]=(u&32768?-1:1)*(e?(1+f/1024)*2**(e-15):f*2**-24);
  }
  return out;
}
export async function environment(bytes,weights,tagger='L5_FINAL',runner='L5_FINAL'){
  let heap;
  const env={
    atan2f:Math.atan2,
    memcpy(dst,src,n){heap.copyWithin(dst,src,src+n);return dst;},
    memset(dst,x,n){heap.fill(x,dst,dst+n);return dst;}
  };
  const module=bytes instanceof WebAssembly.Module?bytes:await WebAssembly.compile(bytes);
  const {exports:m}=await WebAssembly.instantiate(module,{env});
  heap=new Uint8Array(m.memory.buffer);
  const [packed]=WebAssembly.Module.customSections(module,'routes');
  if(!packed)throw new TypeError('Missing route table');
  const stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate'));
  const routes=new Uint8Array(await new Response(stream).arrayBuffer());
  if(routes.length!==m.route_size())throw new RangeError('Invalid map size');
  heap.set(routes,m.routes());
  const view=(addr,n)=>new Float32Array(heap.buffer,addr,n);
  const state=view(m.game(),68),moves=view(m.act_data(),12),teams=view(m.weights(),64);
  let planned=false,active=false;
  function setTeams(t,r){
    const first=brain(weights,t),second=brain(weights,r,'runner');
    if(planned)throw new Error('Finish this decision before switching teams');
    teams.set(first);teams.set(second,32);m.configure(Number(t==='L5_NOVEL'),Number(t==='NAIVE'));
  }
  function checkSeed(seed){
    if(!Number.isInteger(seed)||seed<1||seed>0xffffffff)throw new RangeError('Expected a nonzero 32-bit seed');
  }
  function start(x,z,rx,rz,seed=1){
    checkSeed(seed);
    if(![x,z,rx,rz].every(Number.isFinite)||!m.legal_start(x,z)||!m.legal_start(rx,rz)||Math.hypot(rx-x,rz-z)<=.94)
      throw new RangeError('Invalid spawn');
    m.reset(x,z,rx,rz,seed);planned=false;active=true;return state;
  }
  function spawn(seed){
    checkSeed(seed);m.draw(seed);
    return start(...view(m.starts(),4),seed);
  }
  function decide(){
    if(!active||state[65])throw new Error('Start a live bout first');
    if(!planned){m.think();planned=true;}
    return [moves.slice(0,6),moves.slice(6)];
  }
  function step(t=null,r=null){
    if(!active)throw new Error('Start a bout first');
    if(state[65])return state;
    if(!planned){m.think();planned=true;}
    for(const a of [t,r]){
      if(a==null)continue;
      if(a.length!==6||!Array.from(a).every(v=>Number.isFinite(v)&&Math.abs(v)<=1))
        throw new RangeError('Expected six finite inputs from -1 to 1');
    }
    if(t!=null)moves.set(t,0);
    if(r!=null)moves.set(r,6);
    m.physics();planned=false;return state;
  }
  setTeams(tagger,runner);
  return {state,spawn,start,step,decide,setTeams};
}
