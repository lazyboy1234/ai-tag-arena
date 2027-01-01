// The court never moves, so its shadow is drawn once and kept. Each time the players' shadows are
// due, the kept picture is copied in and only the two players are drawn on top.
import * as T from '../vendor/three.module.min.js';

export class Shade {
  constructor(renderer,light,scene) {
    this.renderer=renderer;this.light=light;this.kept=null;this.ready=false;this.still=[];this.moving=[];
    scene.traverse(o=>{if(o.isMesh && o.castShadow)this.moving.push(o);});
    const clear=renderer.clear;
    renderer.clear=(...what)=>{
      if(this.ready && renderer.getRenderTarget()===light.shadow.map)this.copy(this.kept,light.shadow.map);
      else clear.apply(renderer,what);
    };
  }
  // A new court, or a new sun: forget the kept shadow.
  court(group) {
    for(const o of group.children)if(o.castShadow)o.userData.casts=true;
    this.still=group.children.filter(o=>o.userData.casts);
    this.ready=false;
  }
  copy(from,to) {
    const {renderer}=this,gl=renderer.getContext(),{width:w,height:h}=from;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,renderer.properties.get(from).__webglFramebuffer);
    gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT,gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
  }
  // `draw` renders one frame; it is needed once per court, with the players' shadows left out.
  refresh(draw) {
    const {renderer,light}=this;
    if(!this.ready) {
      for(const o of this.still)o.castShadow=true;
      for(const o of this.moving)o.castShadow=false;
      renderer.shadowMap.needsUpdate=true;draw();
      const {width,height}=light.shadow.map;
      if(!this.kept)renderer.initRenderTarget(this.kept=new T.WebGLRenderTarget(width,height,{minFilter:T.NearestFilter,magFilter:T.NearestFilter}));
      renderer.setRenderTarget(this.kept);this.copy(light.shadow.map,this.kept);
      for(const o of this.still)o.castShadow=false;
      for(const o of this.moving)o.castShadow=true;
      this.ready=true;
    }
    renderer.shadowMap.needsUpdate=true;
  }
}
