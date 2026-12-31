// Portable inference for trained Tag Lab policies. No WebGPU or Python dependency.
const half=b=>{
  const bits=atob(b), out=new Float32Array(bits.length/2);
  for(let i=0;i<out.length;i++){
    const v=bits.charCodeAt(i*2)|(bits.charCodeAt(i*2+1)<<8);
    const e=(v>>10)&31,m=v&1023;
    if(e===31)throw Error('Nonfinite weight');
    out[i]=(v&32768?-1:1)*(e?(1+m/1024)*2**(e-15):m*2**-24);
  }
  return out;
};
export function brain(weights,name){
  const w=weights.policies[name].map(half);
  const h1=new Float32Array(128),h2=new Float32Array(128);
  function layer(x,y,m,b,last){
    for(let j=0;j<y.length;j++){
      let z=b[j];
      for(let i=0;i<x.length;i++)z+=x[i]*m[i*y.length+j];
      y[j]=last?z:Math.tanh(z);
    }
    return y;
  }
  return x=>{
    if(x.length!==64)throw Error('Expected 64 inputs');
    layer(x,h1,w[0],w[1],false);layer(h1,h2,w[2],w[3],false);
    return layer(h2,new Float32Array(6),w[4],w[5],true);
  };
}
export function action(y,rand=Math.random){
  const r=.57*Math.sqrt(-2*Math.log(Math.max(1e-15,rand()))), theta=rand()*Math.PI*2;
  return [1.65*Math.tanh(y[0])+r*Math.cos(theta),1.65*Math.tanh(y[1])+r*Math.sin(theta),
    ...Array.from(y.slice(2),z=>Number(rand()<1/(1+Math.exp(3.75-2.5*z/(1+Math.abs(z))))))];
}
export function sensors(arena){
  const half=arena.halfW, shapes=[];
  for(const q of arena.obstacles){
    if(q.kind==='ramp')continue;
    const w=q.w/2||0,d=q.d/2||0;
    shapes.push([q.x,q.z,w,d,q.h,q.r||0,q.clearance||0]);
    if(q.kind==='underbar')for(const s of [-1,1])
      shapes.push([q.x+(w>=d?s*w:0),q.z+(w<d?s*d:0),0,0,q.h,.12,0]);
  }
  const dirs=Array.from({length:16},(_,i)=>[Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8)]
      .map(x=>Math.abs(x)<1e-7?0:Math.fround(x)));
  function ray(a,x,z,y){
    const ix=1/(x||1e-7),iz=1/(z||1e-7);
    let best=Math.min(6,((ix<0?-half:half)-a.x)*ix,((iz<0?-half:half)-a.z)*iz);
    for(const [ox,oz,w,d,h,r,low] of shapes){
      if(y>=h||y<low)continue;
      const dx=ox-a.x,dz=oz-a.z;
      if(r){
        const dot=dx*x+dz*z,k=r*r-(dx*z-dz*x)**2;
        if(k>=0&&dot>=0)best=Math.min(best,dot-Math.sqrt(k));
      }else{
        const cx=dx*ix,cz=dz*iz,sx=w*Math.abs(ix),sz=d*Math.abs(iz);
        const near=Math.max(cx-sx,cz-sz),far=Math.min(cx+sx,cz+sz);
        if(far>=Math.max(0,near))best=Math.min(best,near);
      }
    }
    return Math.max(0,1-best/6);
  }
  return (a,b,tick,blind=false)=>{
    const dx=b.x-a.x,dz=b.z-a.z,dist=Math.max(.001,Math.hypot(dx,dz)),v=blind?0:.125;
    const o=new Float32Array(64);
    o.set([dx/dist,dz/dist,dx/10,dz/10,dist/10,a.x/half,a.z/half,a.y/2,a.vx/8,a.vz/8,
      a.vy/8,b.y/2,b.vx*v,b.vz*v,b.vy*v,b.pvx*v,b.pvz*v,a.ax/8,a.az/8,a.scd/51,a.hcd/63,
      a.dcd/111,a.pose/6,0,0,0,0,0,0,1-tick/1200,half/10,1/(1+dist)]);
    if(b.pose)o[22+b.pose]=1;
    for(let j=0;j<16;j++){
      const [x,z]=dirs[j];
      o[32+j]=ray(a,x,z,a.y+.5);o[48+j]=ray(a,x,z,a.y+1.2);
    }
    return o;
  };
}
export function readAgent(a,previous={vx:0,vz:0}){
  const pose=a.diveT>0?5:a.diveRecT>0?6:a.hesiPhase||(
    a.slideT>0?4:a.vaultT>0||a.airborne?3:0);
  return {x:a.x,y:a.y,z:a.z,vx:a.vx,vy:a.vy,vz:a.vz,pvx:previous.vx,pvz:previous.vz,
    ax:a.vx-previous.vx,az:a.vz-previous.vz,pose,scd:a.slideCd*60,hcd:a.hesiCd*60,dcd:a.diveCd*60};
}

// WASM is generated from the identical arena.cu source, including contact fixes.
// Frame buffers are live views, valid until the next decision; slice to retain.
export async function environment(bytes) {
  let buffer;
  const env={sinf:Math.sin,cosf:Math.cos,atan2f:Math.atan2,
    memcpy(dst,src,n){new Uint8Array(buffer).copyWithin(dst,src,src+n);return dst;},
    memset(dst,c,n){new Uint8Array(buffer).fill(c,dst,dst+n);return dst;}};
  const {instance}=await WebAssembly.instantiate(bytes,{env});
  const m=instance.exports;
  buffer=m.memory.buffer;
  const view=(addr,n)=>new Float32Array(buffer,addr,n);
  const state=view(m.game(),68),inputs=view(m.obs_data(),128),u=view(m.act_data(),12);
  return {
    state, start:(x,z,rx,rz)=>m.start(x,z,rx,rz),
    observe(blind=false){m.eyes(Number(blind));return [inputs.subarray(0,64),inputs.subarray(64)];},
    step(tagger,runner){
      if(tagger.length!==6||runner.length!==6)throw Error('Expected six action components per agent');
      u.set(tagger);u.set(runner,6);
      const frames=view(m.physics(),136);
      return [frames.subarray(0,68),frames.subarray(68)];
    }
  };
}
