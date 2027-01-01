// The compiled 60 Hz court. Physics, route queries and both kinds of brain run inside WASM.
const SMALL=14278, BIG=93854;

// Half floats keep a big brain under 190 KB. WASM works in full floats.
const scratch=new DataView(new ArrayBuffer(4));
function half(h) {
  const sign=(h&0x8000)<<16, power=h>>10&31, rest=h&1023;
  if(!power)return (sign?-1:1)*rest*2**-24;
  scratch.setUint32(0,sign|power+112<<23|rest<<13);
  return scratch.getFloat32(0);
}
export function brain(bytes,visible=151) {
  const big=bytes.byteLength===2*BIG, view=new DataView(bytes);
  if(!big && bytes.byteLength!==4*SMALL)throw new RangeError('Bad brain file');
  const data=new Float32Array(big?BIG:SMALL);
  for(let i=0;i<data.length;i++)data[i]=big?half(view.getUint16(i*2,true)):view.getFloat32(i*4,true);
  if(!data.every(Number.isFinite))throw new TypeError('Bad brain file');
  return {data,visible,kind:big?2:1};
}
// `routes` is the court's deflated route file: a fetch body or plain bytes.
export async function environment(bytes,routes) {
  let heap;
  const env={atan2f:Math.atan2,
    memcpy(d,s,n){heap.copyWithin(d,s,s+n);return d;},
    memset(d,c,n){heap.fill(c,d,d+n);return d;}};
  const {module,instance:{exports:m}}=await WebAssembly.instantiate(bytes,{env});
  heap=new Uint8Array(m.memory.buffer);
  const [map]=WebAssembly.Module.customSections(module,'arena');
  if(!map)throw new TypeError('Missing arena geometry');
  const arena=JSON.parse(new TextDecoder().decode(map));
  if(m.weight_size()!==SMALL || m.big_size()!==BIG || m.observation_size()!==151 || m.telemetry_size()!==526)
    throw new TypeError('ABI mismatch');
  // Inflate straight into WASM memory. No second copy of the table ever exists.
  const table=(routes instanceof ReadableStream?routes:new Blob([routes]).stream())
    .pipeThrough(new DecompressionStream('deflate')).getReader();
  let at=m.routes();
  const end=at+m.route_size();
  for(let part;!(part=await table.read()).done;at+=part.value.length) {
    if(at+part.value.length>end)throw new RangeError('Wrong route table');
    heap.set(part.value,at);
  }
  if(at!==end)throw new RangeError('Wrong route table');
  m.unpack();
  const view=(a,n)=>new Float32Array(heap.buffer,a,n);
  const state=view(m.game(),68), moves=view(m.act_data(),12), log=view(m.paths(),526);
  const small=view(m.weights(),2*SMALL), big=view(m.big(),2*BIG), loaded=[null,null];
  let active=false;
  // null leaves that side to a person, and its brain is never run.
  function setBrains(...pair) {
    pair.forEach((b,i)=>{
      if(!b || loaded[i]===b)return;
      (b.kind===2?big:small).set(b.data,i*b.data.length);loaded[i]=b;
    });
    m.configure(...pair.map(b=>b?.visible ?? 151));
    m.brains(...pair.map(b=>b?.kind ?? 0));
  }
  function seedCheck(seed) {
    if(!Number.isInteger(seed)||seed<1||seed>0xffffffff)throw new RangeError('Invalid seed');
  }
  function start(x,z,rx,rz) {
    if(![x,z,rx,rz].every(Number.isFinite)||!m.legal_start(x,z)||!m.legal_start(rx,rz)
        ||Math.hypot(x-rx,z-rz)<=.94)throw new RangeError('Invalid spawn');
    m.reset(x,z,rx,rz);active=true;return state;
  }
  function spawn(seed) {
    seedCheck(seed);m.draw(seed);active=true;return state;
  }
  // `act` steers the side without a brain: two directions, then jump, slide, juke, dive.
  function step(act=null,side=0) {
    if(!active)throw new Error('No live round');
    if(state[65])return state;
    m.decide();
    if(act)for(let i=0;i<6;i++) {
      if(!(Math.abs(act[i])<=1))throw new RangeError('Expected six finite controls in [-1,1]');
      moves[side*6+i]=act[i];
    }
    m.physics();return state;
  }
  function telemetry() {
    if(!active)throw new Error('No round');
    m.update();
    const xyz=(offset,count)=>Array.from({length:count},(_,i)=>Array.from(log.subarray(offset+3*i,offset+3*i+3)));
    return {path_dist:log[0],tagger_path_wps:xyz(14,log[3]),
      runner_escape_wps:[xyz(398,log[4]),xyz(446,log[5])],intercept_pt:xyz(8,2)};
  }
  return {arena,state,moves,start,spawn,step,setBrains,telemetry,raw:m};
}
