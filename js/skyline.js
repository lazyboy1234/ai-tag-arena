// The night city around the court: a ring of towers and a glow on the horizon. Two draw calls, no lights, no shadows.
import * as T from '../vendor/three.module.min.js';

function windows(rnd) {
  const c=document.createElement('canvas');c.width=64;c.height=128;
  const g=c.getContext('2d');g.fillStyle='#22344b';g.fillRect(0,0,64,128);
  g.fillStyle='#1b2b40';for(let y=0;y<128;y+=8)g.fillRect(0,y+6,64,2);
  for(let y=0;y<16;y++)for(let x=0;x<8;x++) {
    const lit=rnd();
    g.fillStyle=lit>.84?'#ffd08a':lit>.74?'#7fdcff':'#172436';
    if(lit>.74)g.globalAlpha=.3+.6*rnd();
    g.fillRect(x*8+2,y*8+1,4,4);g.globalAlpha=1;
  }
  const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
  return t;
}
export function skyline() {
  let s=907;const rnd=()=>(s=s*16807%2147483647)/2147483647;
  const city=new T.Group(), at=[], uv=[], color=[], index=[], c=new T.Color();
  for(let k=0;k<84;k++) {
    const near=k%2, a=(k+rnd()*.7)/84*Math.PI*2, r=near?78+rnd()*12:98+rnd()*18;
    const w=6+rnd()*8, d=6+rnd()*8, h=(near?7+rnd()*13:14+rnd()*rnd()*44), ca=Math.cos(a), sa=Math.sin(a);
    const corner=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[ca*(r+v*d/2)-sa*u*w/2,sa*(r+v*d/2)+ca*u*w/2]);
    c.setScalar((near?1.05:.72)*(.8+.4*rnd()));
    // Three walls are enough: nobody ever sees the back or the roof.
    for(const [i,j,wide] of [[3,0,d],[0,1,w],[1,2,d]]) {
      const n=at.length/3, [x0,z0]=corner[i], [x1,z1]=corner[j], shade=wide===w?1:.66, u=Math.round(wide/1.6)/8, v=Math.round(h/1.6)/16, du=(rnd()*8|0)/8, dv=(rnd()*16|0)/16;
      at.push(x0,-1,z0,x1,-1,z1,x1,h,z1,x0,h,z0);uv.push(du,dv,du+u,dv,du+u,dv+v,du,dv+v);
      for(let q=0;q<4;q++) {const f=shade*(q<2?1.25:.85);color.push(c.r*f,c.g*f,c.b*f);}
      index.push(n,n+1,n+2,n,n+2,n+3);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(at,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new T.Float32BufferAttribute(color,3));g.setIndex(index);
  const towers=new T.Mesh(g,new T.MeshBasicMaterial({map:windows(rnd),vertexColors:true,side:T.DoubleSide,fog:false,toneMapped:false}));
  // Horizon glow, brightest at street level.
  const sky=new T.CylinderGeometry(135,135,70,40,4,true), p=sky.attributes.position, tint=[], low=new T.Color(0x1d3a58), high=new T.Color(0x060910);
  for(let k=0;k<p.count;k++) {const t=Math.min(1,Math.max(0,(p.getY(k)+35)/70));c.copy(low).lerp(high,Math.sqrt(t));tint.push(c.r,c.g,c.b);}
  sky.setAttribute('color',new T.Float32BufferAttribute(tint,3));
  const glow=new T.Mesh(sky,new T.MeshBasicMaterial({vertexColors:true,side:T.BackSide,fog:false,toneMapped:false,depthWrite:false}));
  glow.position.y=33;glow.renderOrder=4;towers.renderOrder=3;
  for(const m of [glow,towers]) {m.matrixAutoUpdate=false;m.updateMatrix();city.add(m);}
  return city;
}
