// The page canvas holds finished pixels only. Depth, stencil and the smoothing samples live in one
// buffer of our own, sized for the quality in use and emptied after every frame.
import * as T from '../vendor/three.module.min.js';

export class Screen {
  constructor(renderer) {
    this.renderer=renderer;this.gl=renderer.getContext();
    this.target=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
    // Three.js then applies the same tone and colour steps it uses for the page canvas.
    this.target.isXRRenderTarget=true;
    this.target.texture.colorSpace=T.SRGBColorSpace;
    this.parts=[];this.key='';
  }

  samples(wanted) {
    const gl=this.gl,offered=new Set(gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA8,gl.SAMPLES));
    const depth=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.DEPTH24_STENCIL8,gl.SAMPLES);
    const both=[...depth].filter(n=>offered.has(n)).sort((a,b)=>a-b);
    return both.find(n=>n>=wanted) ?? both.at(-1) ?? 0;
  }

  fit(wanted) {
    const {gl,renderer,target}=this, {width,height}=renderer.domElement, key=[width,height,wanted].join();
    if(key===this.key)return;
    this.key=key;
    this.release();
    const count=this.samples(wanted),frame=gl.createFramebuffer();
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER,frame);
    const parts=[[gl.COLOR_ATTACHMENT0,gl.RGBA8],[gl.DEPTH_STENCIL_ATTACHMENT,gl.DEPTH24_STENCIL8]].map(([slot,format])=>{
      const store=gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER,store);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER,count,format,width,height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,slot,gl.RENDERBUFFER,store);
      return store;
    });
    gl.bindRenderbuffer(gl.RENDERBUFFER,null);
    this.parts=[frame,...parts];
    target.width=width;target.height=height;
    target.viewport.set(0,0,width,height);target.scissor.set(0,0,width,height);
    renderer.setRenderTargetFramebuffer(target,frame);
  }

  release() {
    const {gl,parts:[frame,...stores]}=this;
    if(frame)gl.deleteFramebuffer(frame);
    for(const store of stores)gl.deleteRenderbuffer(store);
    this.parts=[];
  }

  begin() {this.renderer.setRenderTarget(this.target);}

  show() {
    const {gl,renderer,target:{width:w,height:h},parts:[frame]}=this;
    renderer.setRenderTarget(null);
    const {state}=renderer;
    state.setScissorTest(false);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER,frame);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
    gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST);
    // Nothing reads these again, so the GPU never has to store them.
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER,[gl.COLOR_ATTACHMENT0,gl.DEPTH_STENCIL_ATTACHMENT]);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
  }
}
