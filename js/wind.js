// Speed lines: streaks of air fixed in the world that rush past as the player gets fast.
// One small mesh, moved entirely on the graphics card.
import * as T from '../vendor/three.module.min.js';
const COUNT=150, SPAN=30;

const vertex=`
attribute vec4 seed;
uniform vec3 along;
uniform float travel,rush;
varying float across,light;
void main() {
  vec3 side=normalize(cross(along,vec3(.0,1.,.001)));
  vec3 up=cross(side,along);
  float behind=6.;
  float far=mod(seed.z*${SPAN}.-travel*(.9+.2*seed.w),${SPAN}.)-behind;
  float reach=1.55+seed.y*seed.y*4.5;
  vec3 ring=(side*cos(seed.x)+up*sin(seed.x))*reach;
  float size=(.8+3.6*rush)*(.6+.8*seed.w);
  vec3 head=cameraPosition+ring+along*(far+position.y*size);
  // Face the strip to the eye and taper its tail.
  vec3 slim=normalize(cross(along,ring+along*far));
  float width=(.008+.014*rush)*(.5+seed.w)*(1.-.8*abs(position.y-.35));
  gl_Position=projectionMatrix*viewMatrix*vec4(head+slim*position.x*width,1.);
  across=position.x;
  // The middle of the picture stays clear: only lines well off the path show.
  float off=reach/max(.4,far);
  light=rush*smoothstep(.24,.75,off)*smoothstep(-behind,-behind+3.,far)*(1.-smoothstep(12.,${SPAN}.-behind,far))
    *(1.-abs(position.y*2.-1.)*.75)*(.35+.65*seed.w);
}`;
const fragment=`
uniform vec3 tint;
varying float across,light;
void main() {
  gl_FragColor=vec4(tint,light*(1.-across*across)*.85);
  #include <colorspace_fragment>
}`;

export class Wind {
  constructor(scene) {
    const g=new T.InstancedBufferGeometry(), xy=[], index=[];
    for(let k=0;k<4;k++) {
      xy.push(-1,k/3,0,1,k/3,0);
      if(k<3)index.push(k*2,k*2+1,k*2+2,k*2+1,k*2+3,k*2+2);
    }
    g.setAttribute('position',new T.Float32BufferAttribute(xy,3));g.setIndex(index);
    let s=41;const rnd=()=>(s=s*16807%2147483647)/2147483647;
    const seeds=new Float32Array(COUNT*4);
    for(let k=0;k<COUNT;k++)seeds.set([(k+rnd())*2.39996,rnd(),rnd(),rnd()],k*4);
    g.setAttribute('seed',new T.InstancedBufferAttribute(seeds,4));g.instanceCount=COUNT;
    this.uniforms={along:{value:new T.Vector3(1,0,0)},travel:{value:0},rush:{value:0},tint:{value:new T.Color(0xcfeeff)}};
    const mesh=this.mesh=new T.Mesh(g,new T.ShaderMaterial({uniforms:this.uniforms,vertexShader:vertex,fragmentShader:fragment,
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true,toneMapped:false}));
    mesh.frustumCulled=false;mesh.renderOrder=8;mesh.visible=false;
    scene.add(mesh);
    this.goal=new T.Vector3();
  }
  // `a` is the drawn player, `rush` runs from 0 at a jog to 1 at top speed.
  update(a,rush,dt,on) {
    const u=this.uniforms, speed=Math.hypot(a.vx,a.vy,a.vz);
    this.mesh.visible=on && rush>.02;
    if(!this.mesh.visible)return;
    u.rush.value=rush;
    u.travel.value=(u.travel.value+speed*dt)%1e5;
    if(speed>1)u.along.value.lerp(this.goal.set(a.vx,a.vy*.8,a.vz).divideScalar(speed),1-Math.exp(-14*dt)).normalize();
  }
}
