import * as T from '../vendor/three.module.min.js';
import {Builder} from './geometry.js';

const BLACK=0x101c2a, RUBBER=0x273749, TITANIUM=0x9baabb;
const matrix=(x,y,z)=>new T.Matrix4().makeTranslation(x,y,z);

// Wrist-local modelling coordinates: knuckles face +Y, fingers extend along -Z.
// Both hands share the same geometry and flex through independent finger joints.
const CURL=[.57,1.04,.65], THUMB=[.03,.62,.37];

function handModel(batch,bones,side) {
  function part(build) {
    // Each rigid part uses one bone. Left wrist is reflected, so reverse
    // its winding here (the batched mesh itself has positive determinant).
    const group=new T.Bone(), b=batch;
    b.bone=bones.push(group)-1;b.flip=side<0;
    const shell=(mat,stations,color=0xffffff,power=.76)=>
      b.loft(mat,stations,{axis:'z',color,power,seg:18,sub:3});
    const pad=(mat,x,y,z,w,h,d,color=0xffffff)=>
      b.box(mat,w,h,d,{matrix:matrix(x,y,z),color,bevel:Math.min(.004,h*.3)});
    build(b,shell,pad);
    return group;
  }
  const wrist=new T.Group();
  const sleeve=part((b,shell,pad)=>{
    shell('grip',[[-.02,.036,.028],[.018,.039,.034],[.12,.050,.046],[.24,.058,.054],[.31,.054,.050]],BLACK);
    shell('paint',[[.046,.04,.033],[.057,.046,.041],[.16,.055,.051],[.22,.061,.056],[.232,.055,.050]]);
    shell('steel',[[.016,.038,.034],[.023,.044,.039],[.035,.045,.040],[.041,.039,.034]],RUBBER);
    shell('light',[[.038,.044,.039],[.043,.044,.039]]);
    shell('grip',[[.18,.058,.054],[.187,.060,.056],[.197,.059,.055]],BLACK);
    for (const s of [-1,1]) {
      b.rod('steel',[s*.032,.028,.055],[s*.044,.041,.181],.003,{color:TITANIUM});
      b.rod('light',[s*.029,.032,.06],[s*.036,.042,.117],.0019);
    }
    shell('grip',[[.056,.019,.004,.039],[.076,.024,.006,.042],[.13,.019,.006,.048],[.17,.012,.004,.052]],BLACK);
    for (let i=0;i<3;i++) pad('light',0,.047+i*.0015,.076+i*.012,.026-i*.003,.004,.004);
  });
  const palm=part((b,shell,pad)=>{
    shell('grip',[[-.112,.041,.018],[-.092,.049,.025],[-.048,.048,.031],[-.01,.038,.029],[.015,.034,.025]],BLACK);
    shell('paint',[[-.091,.035,.008,.021],[-.077,.043,.013,.022],[-.05,.039,.012,.024],[-.029,.026,.009,.024]]);
    for (let k=0;k<4;k++) {
      const x=(k-1.5)*.022;
      pad('steel',x,.021,-.098+Math.max(0,k-1)*.004,.018,.014,.022,TITANIUM);
      pad('light',x,.028,-.098+Math.max(0,k-1)*.004,.011,.002,.004);
    }
    pad('grip',0,.036,-.058,.044,.005,.016,BLACK);
    pad('light',0,.039,-.058,.029,.002,.003);
  });
  wrist.add(sleeve,palm);
  const fingers=[];
  for (let k=0;k<5;k++) {
    const thumb=k===4, scale=[.98,1.06,.98,.81,1.13][k];
    const root=new T.Group(); palm.add(root);
    if (thumb) { root.position.set(-.031,-.006,-.031); root.rotation.set(-.4,.79,.9,'YXZ'); }
    else { root.position.set((k-1.5)*.0224,0,-.096+Math.max(0,k-1)*.005); }
    const joints=[];
    let joint=root;
    for (let j=0;j<3;j++) {
      const l=[.04,.026,.022][j]*scale, r=[.0116,.0106,.0098][j]*(thumb?1.25:1);
      const digit=part((b,shell,pad)=>{
        shell('grip',[[-l-.004,r*.56,r*.58],[-l*.8,r*.91,r],[-.006,r,r*1.08],[.004,r*.86,r*.77]],j===2?BLACK:RUBBER);
        pad(j===0?'paint':'steel',0,r*.93,-l*.51,r*1.53,.006,l*.62,j===0?0xffffff:0x49596a);
      });
      if (j) digit.position.z=-[.04,.026][j-1]*scale;
      joint.add(digit); joints.push(digit); joint=digit;
    }
    fingers.push({root,joints});
  }
  return {wrist,sleeve,palm,fingers};
}

export class Hands {
  constructor(environment) {
    const scene=this.scene=new T.Scene();
    this.camera=new T.PerspectiveCamera(73,1,.012,2);
    scene.environment=environment; scene.environmentIntensity=.72;
    scene.add(new T.HemisphereLight(0xbde8ff,0x2a3750,1.15));
    const key=new T.DirectionalLight(0xfff4ec,2.1); key.position.set(-3,6,2);scene.add(key);
    const rim=new T.DirectionalLight(0xb7dfff,2.7); rim.position.set(4,2,-5);scene.add(rim);
    const standard=(roughness,metalness)=>new T.MeshStandardMaterial({vertexColors:true,roughness,metalness});
    this.materials={grip:standard(.65,.19),steel:standard(.35,.75),paint:standard(.25,.64),
      light:new T.MeshBasicMaterial({toneMapped:false})};
    const batch=new Builder(), bones=[];
    this.arms=[-1,1].map(side=>{
      const arm=handModel(batch,bones,side);
      arm.wrist.scale.x=side; scene.add(arm.wrist); return {...arm,side};
    });
    const skeleton=new T.Skeleton(bones,bones.map(()=>new T.Matrix4()));
    for(const key of batch.groups.keys()) {
      const mesh=new T.SkinnedMesh(batch.geometry(key,true),this.materials[key]);
      mesh.bindMode=T.DetachedBindMode;
      mesh.bind(skeleton,new T.Matrix4());
      mesh.boundingSphere=mesh.geometry.boundingSphere;
      mesh.frustumCulled=false;
      scene.add(mesh);
    }
  }

  draw(renderer,aspect,role,motion,baseFov) {
    const {phase,run,slide,dash,hesi,slip,dive,roll,air,lift,spring,wall,climb,ledge,eye,heave}=motion;
    // An independent lens avoids fisheye stretch or pulsing when running.
    // Widen slightly at high settings, not in direct proportion to world FOV.
    // A tall phone screen needs a wider lens still, or the arms fill the middle of it.
    const base=73+T.MathUtils.clamp((baseFov-86)*.20,-2,4), tall=T.MathUtils.clamp((.95-aspect)/.45,0,1), lens=base+29*tall;
    const drop=Math.tan(lens*Math.PI/360)/Math.tan(base*Math.PI/360);
    if(this.camera.aspect!==aspect || this.camera.fov!==lens) {
      this.camera.aspect=aspect;this.camera.fov=lens;this.camera.updateProjectionMatrix();
    }
    this.materials.paint.color.setHex(role==='runner'?0x04bbeb:0xe01940);
    this.materials.light.color.setHex(role==='runner'?0x5cf6ff:0xff6570);
    const fit=Math.min(1.14,aspect/1.55)*Math.tan(lens*Math.PI/360)/Math.tan(73*Math.PI/360);
    for (const {side:s,wrist,sleeve,palm,fingers} of this.arms) {
      const swing=s*Math.sin(phase)*run*(1-slide)*(1-.8*hesi)*(1+.35*dash)*(1-dive);
      // The hand beside a wall skims it. Both hands take the ledge and push down as the body rises.
      const skim=Math.max(0,s*wall)*(1-climb), rise=T.MathUtils.clamp((ledge-eye)*.42+.16,-.16,.14);
      // A hesitation lifts both hands loose and wide. A dash drives the fists low and back. A slip throws the arms out.
      const loose=Math.max(hesi,slip), reach=s===1?dive:dive*.38;
      const float=air*(1-.6*dash)*(1-dive)*(1-climb)*(1-Math.abs(wall)*.7);
      const open=Math.max(.7*loose,reach,slide*.72,float*(.46-.24*lift),skim*.95,climb*.62);
      wrist.position.set(s*(.266-.026*swing-.116*reach+.05*loose-.018*dash+.018*slide+.022*float+.075*skim-.085*climb)*fit,
        (-.223+.027*swing-.053*slide+.05*loose-.035*dash+.082*reach+roll*.09*s+.032*float+.028*lift*(1-climb)-.22*spring+.011*heave+.135*skim+(.06+rise)*climb)*drop,
        -.394-.036*swing-.03*loose+.05*dash-.115*reach-.025*slide-.039*float-.11*skim-.10*climb);
      sleeve.rotation.set(.7+.09*swing+.12*loose+.25*skim,.44*s*fit,.02,'YXZ');
      palm.rotation.set(.27+.12*swing-.30*loose+.14*dash+.14*lift*(1-climb)-.23*reach+.05*slide+.55*skim-.55*climb,.28-.18*reach-.2*skim,-.80+.64*open-.75*skim,'YXZ');
      for (let k=0;k<fingers.length;k++) {
        const f=fingers[k];
        if (k===4) f.root.rotation.y=.64+.29*open;
        else f.root.rotation.y=(1.5-k)*(.052+.094*open);
        for(let j=0;j<f.joints.length;j++) {
          const curl=k===4?THUMB[j]:CURL[j]+.048*k;
          f.joints[j].rotation.x=-curl*(1-.90*open)-.025*swing;
        }
      }
    }
    renderer.autoClear=false;
    renderer.clearDepth();
    renderer.render(this.scene,this.camera);
    renderer.autoClear=true;
  }
}
