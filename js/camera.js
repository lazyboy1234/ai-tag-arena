import * as T from '../vendor/three.module.min.js';
import {ArenaRenderer} from './render3d.js';
import {Hands} from './fps_hands.js';
import {WorldRoutes} from './routes.js';
import {Screen} from './screen.js';
import {SIZES} from './pace.js';
import {Wind} from './wind.js';
import {skyline} from './skyline.js';
import {Shade} from './shade.js';

const {clamp,lerp}=T.MathUtils;
const ease=(from,to,rate,dt)=>lerp(from,to,1-Math.exp(-rate*dt));
const FLAT=new T.Vector3(0,0,1), RAD=Math.PI/180, ROLES=['tagger','runner'];
export const MODES=['first_person','chase','overhead'];
export const VIEWS=['First person','Chase cam','Overhead'];

export function motion() {
  return {rush:0,wall:0,climb:0,ledge:0,slide:0,dash:0,hesi:0,slip:0,dive:0,roll:0,phase:0,run:0,eye:1.62,bob:0,air:0,lift:0,
    spring:0,velocity:0,prevY:0,prevVy:0,jump:0,kick:0,tired:0,breath:0,heave:0};
}

// Dynamics are integrated exactly once per 60 Hz action. The display samples
// the same two ticks as the athletes, including on 120 / 144 Hz displays.
export function animate(m,a,strafe,dt,turn=0,yaw=a.yaw) {
  const speed=Math.hypot(a.vx,a.vz), onWall=a.pose===8, climbing=a.pose===9;
  m.phase+=speed*dt*(onWall?2.1:1.85);
  // How far past a jog the player is going. Drives the wide view and the speed lines.
  m.rush=ease(m.rush,clamp((Math.hypot(a.vx,a.vy*.7,a.vz)-6)/3.6,0,1),speed>7?7:12,dt);
  // +1 with a wall on the right hand, -1 on the left.
  const right=a.handZ*Math.cos(yaw)-a.handX*Math.sin(yaw);
  m.wall=ease(m.wall,onWall?-Math.sign(right):0,onWall?13:9,dt);
  m.climb=ease(m.climb,Number(climbing),climbing?26:10,dt);
  if(climbing)m.ledge=a.handY-a.y;
  m.run=ease(m.run,clamp(speed/7.2,0,1),14,dt);
  m.slide=ease(m.slide,Number(a.pose===4),a.pose===4?32:17,dt);
  m.dash=ease(m.dash,Number(a.pose===3),a.pose===3?30:8,dt);
  m.hesi=ease(m.hesi,Number(a.pose===1),a.pose===1?30:14,dt);
  m.slip=ease(m.slip,a.slip,a.slip?20:8,dt);
  m.dive=ease(m.dive,Number(a.pose===5),22,dt);
  // In a hesi split the view tips with the body: one way on the fake, the other way on the burst.
  const split=a.pose===1 || a.pose===2,sway=(a.vz*Math.cos(yaw)-a.vx*Math.sin(yaw))/3;
  const cut=split?2.4*clamp(sway,-1,1):strafe*m.run;
  const bank=clamp(-1.5*cut-4*a.bank-.35*turn,split?-3.6:-1.5,split?3.6:1.5)+3.5*m.slip*Math.sin(m.phase*1.7);
  m.roll=ease(m.roll,RAD*(lerp(bank*(1-Math.abs(m.wall)),6,m.slide)+13*m.wall),onWall?11:18,dt);
  const airborne=a.y>a.surface+.006;
  m.air=ease(m.air,Number(airborne),19,dt);
  m.lift=ease(m.lift,clamp(a.vy/6.26,-1,1),18,dt);
  const launch=a.vy>5 && m.prevVy<=0;
  m.jump=launch?1:Math.max(0,m.jump-dt*3.7);
  m.kick=ease(m.kick,2*m.run+7*m.rush+3*m.slide+3*m.jump+2*m.dive+5*m.dash-5*m.hesi,launch?60:a.pose===3?22:10,dt);

  // Only a velocity discontinuity at real contact can compress the spring.
  if (!airborne && m.prevVy<-1.6 && a.vy===0) m.velocity-=Math.min(6.2,-m.prevVy*.62);
  if (launch) m.velocity-=.82;
  m.velocity+=(-410*m.spring-22*m.velocity)*dt;
  m.spring+=m.velocity*dt;
  // Heavy breathing, from the last quarter of the stamina bar on.
  m.tired=ease(m.tired,a.winded?1:.6*clamp(1-4*a.stamina,0,1),3,dt);
  m.breath+=dt*(5+3*m.tired);m.heave=m.tired*Math.sin(m.breath);
  const rise=a.y-m.prevY;
  if (rise>.17 && a.vy===0) m.spring-=Math.min(.31,rise-.1);
  m.prevY=a.y; m.prevVy=a.vy;
  m.bob=.024*m.run*Math.sin(m.phase*2)*(1-m.slide)*Math.max(1-m.air,Math.abs(m.wall))*(1-m.dive)+m.spring+.013*m.heave;
  m.eye=1.62-.94*m.slide-.10*m.dash-.17*m.hesi-.14*m.slip-.76*m.dive+m.bob;
}

const BODY_KEYS=['rush','wall','climb','ledge','slide','dash','hesi','slip','dive','roll','phase','run','eye','air','lift','spring','kick','heave'];
const ACTOR_KEYS=['x','y','z','vx','vy','vz','yaw','bank','surface','landing','handX','handY','handZ','flow'];
export function interpolate(shot,alpha) {
  const {view,prevView,renderView,body,prevBody,display,look}=shot;
  for(const role of ROLES) {
    const a=prevView[role],b=view[role],out=renderView[role];
    // The motor stores continuous (unwrapped) yaw.
    for(const key of ACTOR_KEYS) out[key]=lerp(a[key],b[key],alpha);
    out.pose=b.pose;out.stamina=b.stamina;out.winded=b.winded;out.slip=b.slip;
  }
  for(const key of BODY_KEYS) display[key]=lerp(prevBody[key],body[key],alpha);
  // Only fixed-step keyboard/AI heading and the Q glance are interpolated.
  // Pointer-lock deltas feed look.yaw directly, even between physics ticks.
  display.yaw=look.yaw-(1-alpha)*look.yawStep+lerp(look.prevBack,look.back,alpha);
  return renderView;
}

export class Court extends ArenaRenderer {
  constructor(canvas) {
    super(canvas);
    this.screen=new Screen(this.renderer);
    // The flat background plane needs no 96x96 tessellation.
    const floor=this.scene.children.find(o=>o.isMesh && o.geometry.type==='PlaneGeometry');
    if(floor) {
      const old=floor.geometry;
      floor.geometry=new T.PlaneGeometry(600,600,24,24);floor.renderOrder=2;
      old.dispose();
    }
    this.routes=new WorldRoutes(this.scene);
    this.wind=new Wind(this.scene);
    this.scene.add(this.city=skyline());
    this.hands=new Hands(this.scene.environment);
    this.target=new T.Vector3();
    this.back=new T.Vector3();
    this.probe=new T.Vector3();
    this.contexts={runner:{},tagger:{}};
    this.renderer.info.autoReset=false;
    this.renderer.shadowMap.type=T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate=false;
    const fine=Math.min(window.innerWidth,window.innerHeight)<600?1024:2048;
    this.key.shadow.mapSize.set(fine,fine);
    this.key.shadow.radius=1.25;
    this.nextShadow=0;
    this.shade=new Shade(this.renderer,this.key,this.scene);
    this.baseFov=86;
    for(const role of ROLES) {
      const trail=this.trails[role];
      this.rings[role].material.forceSinglePass=trail.mesh.material.forceSinglePass=true;
      const attrs=trail.mesh.geometry.attributes;
      attrs.position.setUsage(T.DynamicDrawUsage);attrs.color.setUsage(T.DynamicDrawUsage);
      trail.pool=Array.from({length:trail.max+1},()=>[0,0,0,0]);
      trail.cursor=0;
    }
    this.setGraphics(false);
    this.renderer.compile(this.hands.scene,this.hands.camera);
  }

  // Shared Stage.build already combines every obstacle by material. Retain
  // those seven textured batches and freeze their transforms.
  setArena(arena) {
    super.setArena(arena);
    const group=this.stage.group;
    if(group.matrixAutoUpdate) {
      group.updateMatrixWorld(true);
      group.traverse(obj=>{obj.matrixAutoUpdate=obj.matrixWorldAutoUpdate=false;});
    }
    const key=this.key;
    key.target.position.set(0,1.8,0);key.position.set(18,45.8,22);
    const span=Math.hypot(18,22), distance=Math.hypot(span,44);
    const across=(22*arena.halfW+18*arena.halfD)/span+.5;
    const along=(18*arena.halfW+22*arena.halfD)/span;
    const up=(along*44+3*span)/distance+.5;
    const depth=(along*span+3*44)/distance+1;
    Object.assign(key.shadow.camera,{left:-across,right:across,top:up,bottom:-up,
      near:distance-depth,far:distance+depth});
    key.shadow.camera.updateProjectionMatrix();
    this.shade.court(group);
    this.nextShadow=0;
  }

  setGraphics(crisp,size=0) {
    this.crisp=crisp;
    const level=crisp?8:4,{properties,state,capabilities,extensions}=this.renderer;
    const gl=this.renderer.getContext(),filter=extensions.get('EXT_texture_filter_anisotropic');
    for(const {map} of Object.values(this.stage.materials)) {
      if(!map || map.anisotropy===level)continue;
      map.anisotropy=level;
      // An uploaded picture only needs its sampler changed, never a new copy.
      const texture=properties.get(map).__webglTexture;
      if(!texture || !filter)continue;
      state.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameterf(gl.TEXTURE_2D,filter.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(level,capabilities.getMaxAnisotropy()));
    }
    const ratio=Math.min(window.devicePixelRatio||1,crisp?2:SIZES[size]);
    if(this.renderer.getPixelRatio()!==ratio)this.renderer.setPixelRatio(ratio);
    this.resize();
    this.nextShadow=0;
  }

  frameCamera(t,r,dt,menu,mode) {
    const {role,look,display:body}=this.shot;
    const innerWidth=this.width,innerHeight=this.height;
    const c=this.camera,me=role==='runner'?r:t;
    const yaw=body.yaw,dx=Math.cos(yaw),dz=Math.sin(yaw);
    // At menu distance a 4 cm near plane would quantize away the ramp tread.
    c.near=menu || mode==='overhead'?4:.04;
    if(!menu){c.far=170;if(c.view?.enabled)c.clearViewOffset();}
    if (menu) {
      const angle=.64+.46*Math.sin(this.clock*.16),size=this.arena.halfW;
      const width=innerWidth-this.inset,height=innerHeight;
      c.fov=38;
      // Portrait menus reserve a shallow, full-width strip above the controls.
      const banner=innerWidth<=760 && height>620;
      if(banner)c.setViewOffset(innerWidth,height,0,(height-Math.min(210,height*.22))*.5,innerWidth,height);
      const distance=size*Math.max(height<900?4.4:4.12,3.9*height/Math.max(width,200),
        banner?2.92*height/Math.min(210,height*.22):0);
      c.far=Math.max(140,distance+size*3);
      c.position.set(Math.sin(angle)*.78,.625,Math.cos(angle)*.78).multiplyScalar(distance);
      c.lookAt(0,-.9,0);
    } else if (mode==='first_person') {
      c.position.set(me.x+dx*.12*body.dive,me.y+body.eye,me.z+dz*.12*body.dive);
      c.rotation.set(look.pitch,-yaw-Math.PI/2,body.roll,'YXZ');
      c.fov=this.baseFov+body.kick;
    } else if (mode==='overhead') {
      c.fov=48;
      const d=this.arena.halfW/Math.tan(c.fov*Math.PI/360);
      c.position.set(0,2.2+d*Math.max(1.09,1.65/c.aspect),0);
      c.rotation.set(-Math.PI/2,0,0,'YXZ');
    } else {
      c.fov=68;
      const lift=clamp(1.65-look.pitch*3,.5,4.5);
      const target=this.target.set(me.x,me.y+1.12-.47*body.slide,me.z);
      const back=this.back.set(-dx*3.6,lift,-dz*3.6);
      let f=1;
      cast:for(let i=1;i<=20;i++) {
        const p=this.probe.copy(target).addScaledVector(back,i/20);
        for(const o of this.shot.planner.objects) {
          if(o.gap(p.x,p.z)<.13 && p.y>o.y_bottom-.12 && p.y<o.top(p.x,p.z)+.12) {
            f=(i-1)/20;break cast;
          }
        }
      }
      this.follow=f<1?f:ease(this.follow,1,7,dt);
      c.position.copy(target).addScaledVector(back,this.follow);
      if(this.follow<.25) {
        this.athletes[role].group.visible=false;
        c.position.y+=.37;
      }
      c.lookAt(target.x+dx*1.65,target.y+.15+look.pitch,target.z+dz*1.65);
    }
    c.updateProjectionMatrix();
    const far=menu||mode==='overhead'?c.position.length():0;
    this.city.visible=!far;
    this.scene.fog.near=far+40;this.scene.fog.far=far+135;
  }

  updateActor(role,a,other,dt,menu,visible) {
    const actor=this.athletes[role],trail=this.trails[role],ring=this.rings[role];
    actor.group.visible=visible;
    if(visible) {
      const ctx=this.contexts[role];
      ctx.opp=other;ctx.ground=this.ground;
      actor.update(a,dt,ctx);
    }
    trail.mesh.visible=menu;
    if(menu) {
      const p=trail.pool[trail.cursor],n=trail.points.length;
      p[0]=a.x;p[1]=Math.max(a.y,0)+.035;p[2]=a.z;p[3]=this.clock;
      trail.push(p);
      if(trail.points.length>n)trail.cursor=(trail.cursor+1)%trail.pool.length;
      trail.draw(this.clock,1.35,.8);
    }
    const g=this.ground(a.x,a.z,a.y);
    ring.position.set(a.x,Math.max(g.h,0)+.022,a.z);
    ring.quaternion.setFromUnitVectors(FLAT,this.probe.set(-g.gx,1,-g.gz).normalize());
    ring.material.opacity=!menu && this.shot.role===role ? .95 : .42;
    ring.visible=Math.abs(g.h-a.surface)<.4;
  }

  // Where a point of the court sits on the page, and how far away it is. False when it is behind the camera.
  locate(x,y,z,out) {
    const p=this.probe.set(x,y,z).applyMatrix4(this.camera.matrixWorldInverse);
    if(p.z>-.6)return false;
    out.away=-p.z;p.applyMatrix4(this.camera.projectionMatrix);
    out.x=(p.x+1)*this.width/2;out.y=(1-p.y)*this.height/2;
    return Math.abs(p.x)<1 && Math.abs(p.y)<1.1;
  }

  draw(match,view,dt,shot,menu) {
    this.shot=shot;
    if(this.arena!==match.arena)this.setArena(match.arena);
    if(this.bout!==match.bout) {
      this.bout=match.bout;this.follow=1;this.restart();this.nextShadow=0;
    }
    this.clock+=dt;
    const {tagger:t,runner:r}=view, {role,mode}=shot;
    const fp=!menu && mode==='first_person';
    this.renderer.info.reset();
    this.updateActor('tagger',t,r,dt,menu,!fp||role!=='tagger');
    this.updateActor('runner',r,t,dt,menu,!fp||role!=='runner');
    for(const ev of match.fx)this.burst(ev.x,ev.y,ev.z,ev.color,ev.count,ev.power);
    match.fx.length=0;
    this.stepSparks(dt);
    this.dust.rotation.y=this.clock*.006;
    this.routes.update(view,shot.plan,this.clock,this.ground,menu);
    const shadows=this.clock+1e-6>=this.nextShadow;
    if(shadows)this.nextShadow=this.clock+1/(this.crisp?60:30);
    this.frameCamera(t,r,dt,menu,mode);
    this.wind.update(view[role],shot.display.rush,dt,!menu && mode!=='overhead');
    this.viewFov=this.camera.fov;
    this.screen.fit(this.crisp?4:2);
    this.screen.begin();
    if(shadows) {
      this.shade.refresh(()=>this.renderer.render(this.scene,this.camera));
      this.screen.begin();
    }
    this.renderer.render(this.scene,this.camera);
    if(fp)this.hands.draw(this.renderer,this.camera.aspect,role,shot.display,this.baseFov);
    this.screen.show();
  }
}
