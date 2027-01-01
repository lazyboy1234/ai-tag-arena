import * as T from '../vendor/three.module.min.js';

const RED=0xff394f, BLUE=0x00efff, SKY=0x28acff, GOLD=0xffba45;
const OFFSETS=[-1,-.42,-.13,.13,.42,1], ALPHA=[0,.32,1,1,.32,0];
const dynamic=(count,size)=>new T.BufferAttribute(new Float32Array(count*size),size).setUsage(T.DynamicDrawUsage);
function add(scene,mesh,order) {
  mesh.renderOrder=order;
  mesh.frustumCulled=false;
  scene.add(mesh);
  return mesh;
}
// A path that passes right by the camera fades out, or it would fill the whole view.
function fade(mat) {
  mat.onBeforeCompile=s=>{
    s.vertexShader='varying vec3 vFromEye;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvFromEye=mvPosition.xyz;');
    s.fragmentShader='varying vec3 vFromEye;\n'+s.fragmentShader.replace('#include <opaque_fragment>','#include <opaque_fragment>\ngl_FragColor.a*=smoothstep(.8,2.4,length(vFromEye));');
  };
  return mat;
}
function overlay() {
  const mat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,toneMapped:false,
    depthWrite:false,side:T.DoubleSide});
  mat.forceSinglePass=true;
  return fade(mat);
}

// Up to 160 graph points. The first forty steep transfers get eight segments each.
// Reuse both the expanded spine and the six-wide indexed strip.
class Ribbon {
  constructor(scene,tint,core,maxPoints) {
    this.steep=Math.min(maxPoints-1,40);
    const size=maxPoints+7*this.steep, g=new T.BufferGeometry(), idx=[];
    this.spine=new Float32Array(size*3);
    this.xyz=dynamic(size*6,3);
    this.core=new T.Color(core);
    const colors=new Float32Array(size*6*4), base=new T.Color(tint);
    for (let i=0;i<size;i++) for (let k=0;k<6;k++) {
      const c=k===2||k===3 ? this.core : base, j=i*6+k;
      c.toArray(colors,j*4); colors[j*4+3]=ALPHA[k];
      if (i && k) idx.push(j-7,j-6,j-1,j-6,j,j-1);
    }
    g.setIndex(idx);g.setAttribute('position',this.xyz);
    g.setAttribute('color',new T.BufferAttribute(colors,4));
    this.strip=add(scene,new T.Mesh(g,overlay()),5);
    this.range={start:0,count:0};
  }

  expand(path,from,to) {
    // Keep the two moving ends attached to the interpolated athletes; never
    // write into the immutable native waypoint samples shared by the map.
    const p=this.spine;
    let bends=this.steep;
    let n=3,x=p[0]=from.x,y=p[1]=from.y,z=p[2]=from.z;
    for(let j=1;j<path.length;j++) {
      const end=to && j===path.length-1, b=path[j];
      const u=end?to.x:b[0], v=end?to.y:b[1], w=end?to.z:b[2];
      const dx=u-x,dz=w-z,rise=v-y,span=Math.hypot(dx,dz);
      if(bends && span>.1 && Math.abs(rise)>Math.max(.22,.36*span)) {
        bends--;
        for(let k=1;k<8;k++) {
          const f=k/8;
          p[n++]=x+dx*f;p[n++]=y+rise*f+4*f*(1-f)*(.17+Math.abs(rise)*.57);p[n++]=z+dz*f;
        }
      }
      p[n++]=x=u;p[n++]=y=v;p[n++]=z=w;
    }
    return n;
  }

  update(path,from,to,clock,width,pool) {
    const n=this.expand(path,from,to), p=this.spine;
    const matrix=pool.matrix, dots=pool.dots;
    let travel=0;
    for(let i=0;i<n;i+=3) {
      const a=Math.max(0,i-3), b=Math.min(n-3,i+3);
      const x=p[i],y=p[i+1],z=p[i+2], dx=p[b]-p[a],dz=p[b+2]-p[a+2];
      const w=width/(Math.hypot(dx,dz)||1);
      for(let k=0;k<6;k++) {
        const offset=OFFSETS[k]*w;
        this.xyz.setXYZ(i*2+k,x-dz*offset,y+.052,z+dx*offset);
      }
      if(!i) continue;
      const span=Math.hypot(x-p[a],z-p[a+2],y-p[a+1]);
      for(let d=.7-(travel%.7);d<=span && dots.count<dots.instanceMatrix.count;d+=.7) {
        const f=d/span, s=.43+.47*Math.max(0,Math.cos((d+travel)*3.9-clock*7));
        matrix.makeScale(s,s*.52,s).setPosition(p[a]+(x-p[a])*f,p[a+1]+(y-p[a+1])*f+.067,p[a+2]+(z-p[a+2])*f);
        dots.setColorAt(dots.count,this.core);
        dots.setMatrixAt(dots.count++,matrix);
      }
      travel+=span;
    }
    this.range.count=n*6;
    this.xyz.clearUpdateRanges();
    this.xyz.updateRanges.push(this.range);
    this.xyz.needsUpdate=true;
    this.strip.geometry.setDrawRange(0,30*(n/3-1));
    pool.markers.place(pool.beacon,this.core,p[n-3],p[n-2]+.069,p[n-1]);
  }
}

// All rings, velocity arrows and clearance ticks share one transparent pass.
// Bake the tiny source shapes once, then only transform their vertices.
class Markers {
  constructor(scene) {
    const g=new T.BufferGeometry();
    this.xyz=dynamic(1024,3);this.rgba=dynamic(1024,4);
    g.setAttribute('position',this.xyz);g.setAttribute('color',this.rgba);
    g.setIndex(new T.BufferAttribute(new Uint16Array(4096),1).setUsage(T.DynamicDrawUsage));
    this.mesh=add(scene,new T.Mesh(g,overlay()),7);
    this.transform=new T.Object3D();
    this.vertex=new T.Vector3();
    this.target=new T.Vector3();
    this.up=new T.Vector3(0,0,1);
    this.clear();
  }
  clear(){this.count=0;this.vertices=0;}
  place(shape,color,x,y,z,scale=1,yaw=0,opacity=1) {
    const t=this.transform;
    t.position.set(x,y,z);t.scale.setScalar(scale);t.rotation.set(0,yaw,0);
    this.append(shape,color,opacity);
  }
  append(shape,color,opacity) {
    const t=this.transform,v=this.vertex,src=shape.attributes.position;
    t.updateMatrix();
    const index=this.mesh.geometry.index.array, ids=shape.index.array;
    for(let j=0;j<ids.length;j++) index[this.count++]=ids[j]+this.vertices;
    for(let j=0;j<src.count;j++) {
      v.fromBufferAttribute(src,j).applyMatrix4(t.matrix);
      this.xyz.setXYZ(this.vertices,v.x,v.y,v.z);
      this.rgba.setXYZW(this.vertices++,color.r,color.g,color.b,opacity);
    }
  }
  arrow(a,color,ground,shaft,tip) {
    const dx=a.vx*.28,dz=a.vz*.28;
    if(dx*dx+dz*dz<.15*.15)return;
    const x=a.x+dx,z=a.z+dz,y=ground(x,z,a.y+.74).h+.14;
    const dir=this.target.set(dx,y-a.y-.14,dz),t=this.transform;
    t.position.set(x-dx*.5,(a.y+.14+y)*.5,z-dz*.5);
    t.scale.set(1,1,dir.length());
    t.quaternion.setFromUnitVectors(this.up,dir.normalize());
    this.append(shaft,color,1);
    this.place(tip,color,x,y,z,1,Math.atan2(dx,dz));
  }
  finish() {
    const g=this.mesh.geometry;
    g.setDrawRange(0,this.count);
    this.xyz.needsUpdate=this.rgba.needsUpdate=g.index.needsUpdate=true;
  }
}

const ring=(r,inner=0)=>new T.RingGeometry(inner,r,32).rotateX(-Math.PI/2);
export class WorldRoutes {
  constructor(scene) {
    this.group=new T.Group();scene.add(this.group);
    this.lines=[new Ribbon(this.group,RED,0xff485c,160),new Ribbon(this.group,BLUE,0x88ffff,16),
      new Ribbon(this.group,SKY,0x2cdfff,16)];
    this.dots=add(this.group,new T.InstancedMesh(new T.SphereGeometry(.072,8,5),
      fade(new T.MeshBasicMaterial({toneMapped:false,transparent:true,depthWrite:false})),384),6);
    this.dots.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.dots.setColorAt(0,this.lines[0].core);
    this.dots.instanceColor.setUsage(T.DynamicDrawUsage);
    this.matrix=new T.Matrix4();
    this.markers=new Markers(this.group);
    this.ring=ring(.42,.37);this.target=ring(.084);this.beacon=ring(.145,.098);
    this.shaft=new T.BoxGeometry(.04,.02,1);
    this.tip=new T.ConeGeometry(.085,.24,10).rotateX(Math.PI/2);
    this.tick=new T.BoxGeometry(.14,.011,.036);
    this.gold=new T.Color(GOLD);this.light=new T.Color(0xd1faff);
    this.red=new T.Color(RED);this.blue=new T.Color(BLUE);
  }
  update(view,plan,clock,ground,menu) {
    const {chase,forks,intercept:p,features,yaw}=plan, {tagger:t,runner:r}=view;
    const markers=this.markers,width=menu ? .56 : .29;
    markers.clear();
    this.dots.count=0;
    this.lines[0].update(chase,t,r,clock,width,this);
    this.lines[1].update(forks[0],r,null,clock,width,this);
    this.lines[2].update(forks[1],r,null,clock,width*.74,this);
    this.dots.instanceColor.needsUpdate=this.dots.instanceMatrix.needsUpdate=true;
    markers.place(this.ring,this.gold,p[0],p[1]+.084,p[2],.95+.21*Math.sin(clock*6));
    markers.place(this.target,this.gold,p[0],p[1]+.084,p[2]);
    markers.arrow(t,this.red,ground,this.shaft,this.tip);
    markers.arrow(r,this.blue,ground,this.shaft,this.tip);
    const me=view[plan.role];
    if(!menu)for(let i=0;i<8;i++){
      const a=yaw+i*Math.PI/4,d=features.clearance_rays_8[i];
      const x=me.x+Math.cos(a)*d*.965,z=me.z+Math.sin(a)*d*.965;
      markers.place(this.tick,d<1?this.gold:this.light,x,ground(x,z,me.y+.35*d).h+.044,z,1,Math.PI/2-a,.55);
    }
    markers.finish();
  }
}

const red='#ff526a', cyan='#42f3ff', gold='#ffc35b';
const REACH=18, HALF=110;   // metres from the player to the map's edge, and that distance on screen
export class Minimap {
  constructor(canvas) {
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d');
    canvas.width=canvas.height=480;
    this.base=document.createElement('canvas');
    this.scale=HALF/REACH;
    this.lastDraw=-Infinity;
  }

  // The whole court is painted once. Each frame copies the part around the player.
  terrain(arena) {
    this.arena=arena;
    const s=this.scale, g=this.base.getContext('2d'), w=arena.halfW*s,h=arena.halfD*s;
    this.base.width=Math.ceil(4*w)+8;this.base.height=Math.ceil(4*h)+8;
    g.setTransform(2,0,0,2,this.base.width/2,this.base.height/2);
    g.fillStyle='#0d1622';g.fillRect(-w,-h,2*w,2*h);
    g.lineWidth=1;g.strokeStyle='#1d2c3b';
    for(let i=-arena.halfW+4;i<arena.halfW;i+=4) {g.beginPath();g.moveTo(i*s,-h);g.lineTo(i*s,h);g.stroke();}
    for(let i=-arena.halfD+4;i<arena.halfD;i+=4) {g.beginPath();g.moveTo(-w,i*s);g.lineTo(w,i*s);g.stroke();}
    g.lineWidth=2;g.strokeStyle='#7fa3bd';g.strokeRect(-w,-h,2*w,2*h);g.lineWidth=1;
    // Low things first, so a bridge is drawn over what passes under it.
    for (const o of [...arena.obstacles].sort((a,b)=>a.y_top-b.y_top)) {
      const w=o.sx*s,h=Math.max(2,o.sz*s);
      g.save(); g.translate(o.x*s,o.z*s); g.rotate(o.yaw);
      g.fillStyle=({bar:'#ffc357',box:'#d6924a',wall:'#9fb4c8',pillar:'#adbfcd',
                    deck:'#527798',ramp:'#355776',bridge:'#3d617f',stair_block:'#456885'})[o.kind];
      g.strokeStyle=o.kind==='ramp'?'#93c9ed':'#82a6cc';
      if (o.radius) {
        g.beginPath(); g.arc(0,0,o.radius*s,0,Math.PI*2); g.fill();
      } else {
        g.fillRect(-w/2,-h/2,w,h);
        if (['ramp','deck','bridge','stair_block'].includes(o.kind)) {
          if (o.pass_under) g.setLineDash([4,3]);
          g.strokeRect(-w/2,-h/2,w,h);
          if (o.kind==='ramp') {
            g.strokeStyle='#e1f5ff';
            g.scale(1,o.ramp_dir==='+z'?1:-1);
            for (let y=-h*.32;y<h*.4;y+=10) {
              g.beginPath(); g.moveTo(-5,y-2);g.lineTo(0,y+2);g.lineTo(5,y-2);g.stroke();
            }
          }
        }
      }
      g.restore();
    }
    for (const [x,,z,r] of arena.pads) {
      g.lineWidth=2;g.strokeStyle=cyan;g.beginPath();g.arc(x*s,z*s,r*s,0,Math.PI*2);g.stroke();
      g.fillStyle=cyan;g.beginPath();g.arc(x*s,z*s,2,0,Math.PI*2);g.fill();
    }
  }

  draw(arena,view,plan,clock) {
    if(this.arena!==arena)this.terrain(arena);
    else if(clock-this.lastDraw<1/30-1e-6)return;
    this.lastDraw=clock;
    const {chase,forks,intercept,features,yaw}=plan,me=view[plan.role],g=this.ctx,s=this.scale;
    const edge=2*HALF, ox=me.x*s,oz=me.z*s;
    g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,480,480);
    g.save();g.beginPath();g.rect(240-edge,240-edge,2*edge,2*edge);g.clip();
    g.drawImage(this.base,240-this.base.width/2-2*ox,240-this.base.height/2-2*oz);
    // From here on the player is the centre and one unit is half a pixel of the canvas.
    g.setTransform(2,0,0,2,240-2*ox,240-2*oz); g.lineCap=g.lineJoin='round';
    const dot=(x,z,r,color,fill=true)=>{
      g.beginPath(); g.arc(x,z,r,0,Math.PI*2);
      if (fill) {g.fillStyle=color; g.fill();}
      else { g.strokeStyle=color; g.lineWidth=1.6; g.stroke(); }
    };
    const line=(x,z,u,v,c,w=1)=>{
      g.strokeStyle=c; g.lineWidth=w; g.beginPath();g.moveTo(x,z);g.lineTo(u,v);g.stroke();
    };
    g.beginPath();g.moveTo(ox,oz);
    g.arc(ox,oz,52,yaw-.95,yaw+.95);
    g.fillStyle='#bcfaff20';g.fill();
    features.clearance_rays_8.forEach((v,i)=>{
      const a=yaw+i*Math.PI/4, x=(me.x+Math.cos(a)*v)*s,z=(me.z+Math.sin(a)*v)*s;
      line(ox,oz,x,z,'#cbf8ff55',.8);
      dot(x,z,1.4,v<1?gold:'#b7e9ff');
    });
    [forks[1],forks[0],chase].forEach((path,i)=>{
      const color=['#2bbcff',cyan,red][i];
      g.beginPath();
      for (const [x,,z] of path) g.lineTo(x*s,z*s);
      g.strokeStyle='#000a';g.lineWidth=4;g.stroke();
      if (!i) g.setLineDash([3,3]);
      g.strokeStyle=color;g.globalAlpha=.28;g.lineWidth=4.6;g.stroke();
      g.globalAlpha=1;g.lineWidth=2;g.stroke();g.setLineDash([]);
      for (let j=1;j<path.length;j++) {
        const [x,y,z]=path[j], prev=path[j-1];
        if (y-prev[1]>.4) dot(x*s,z*s,3.5,gold,false);
      }
    });
    dot(intercept[0]*s,intercept[2]*s,6+Math.sin(clock*6)*1.8,gold,false);
    dot(intercept[0]*s,intercept[2]*s,1.8,gold);
    for(const a of [view.tagger,view.runner]) {
      const color=a===view.runner?cyan:red, dx=a.x*s-ox,dz=a.z*s-oz;
      // Someone outside the map waits on its edge, in the right direction.
      const far=Math.max(Math.abs(dx),Math.abs(dz))/(HALF-9), x=ox+dx/Math.max(1,far), z=oz+dz/Math.max(1,far);
      if(far<=1)line(x,z,x+.3*a.vx*s,z+.3*a.vz*s,'#fff',1.5);
      dot(x,z,6.5,'#07101d'); dot(x,z,5,color);
      if(far>1) {
        g.save();g.translate(x,z);g.rotate(Math.atan2(dz,dx));
        g.beginPath();g.moveTo(9,0);g.lineTo(5,-4);g.lineTo(5,4);g.fillStyle=color;g.fill();g.restore();
      }
      if (a===me) {
        dot(x,z,8,'#fff',false);
        g.save();g.translate(x,z);g.rotate(yaw);
        g.beginPath();g.moveTo(15,0);g.lineTo(10,-3.6);g.lineTo(10,3.6);g.fillStyle='#fff';g.fill();g.restore();
      }
    }
    g.restore();
  }
}
