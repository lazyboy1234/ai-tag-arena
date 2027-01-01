// High FPS mode: if the display falls behind, draw a smaller picture. A change stays only if it helped,
// so a busy computer or a capped browser never costs sharpness.
export const SIZES=[1.25,1,.8,.64];
export class Pace {
  constructor() {this.level=0;this.best=58;this.wait=0;this.patience=20;this.reset();}
  reset() {this.from=0;this.frames=0;this.slow=0;this.good=0;this.trial=null;}
  // Call once per drawn frame. Returns true when the picture size changed.
  frame(now) {
    if(!this.from || now<this.from) {if(!this.from)this.from=now+500;return false;}
    this.frames++;
    const span=now-this.from;
    if(span<1000)return false;
    const fps=(this.frames-1)*1000/span;
    this.from=0;this.frames=0;this.wait--;
    this.best=Math.max(this.best,Math.min(fps,240));
    const behind=fps<this.best*.87;
    if(this.trial) {
      const {level,was}=this.trial;this.trial=null;
      // Smaller has to be clearly faster. Larger has to keep up.
      if(this.level>level?fps<was*1.08:behind) {this.wait=this.patience;this.patience=Math.min(240,this.patience*2);return this.move(level);}
    }
    this.slow=behind?this.slow+1:0;this.good=behind?0:this.good+1;
    if(this.wait>0)return false;
    if(this.slow>1 && this.level<SIZES.length-1)return this.test(this.level+1,fps);
    if(this.good>14 && this.level)return this.test(this.level-1,fps);
    return false;
  }
  test(level,was) {this.trial={level:this.level,was};return this.move(level);}
  move(level) {this.level=level;this.slow=this.good=0;return true;}
}
