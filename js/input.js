// Each pointer has one job so a jump never lets go of the movement stick.
export function touchControls(stage, look, press, release) {
  const stick=document.getElementById('stick');
  const thumb=stick.firstElementChild;
  const axis={forward:0,side:0};
  const active=new Map();
  let steering=null, aiming=null;

  function moveStick(e) {
    const b=stick.getBoundingClientRect(), radius=b.width*.36;
    const x=e.clientX-b.x-b.width/2,y=e.clientY-b.y-b.height/2;
    const length=Math.hypot(x,y), scale=1/Math.max(length,radius);
    axis.side=length<radius*.12?0:x*scale;
    axis.forward=length<radius*.12?0:-y*scale;
    thumb.style.transform='translate('+axis.side*radius+'px,'+(-axis.forward*radius)+'px)';
  }
  function end(e) {
    const p=active.get(e.pointerId);
    if(!p)return;
    if(p===steering) {
      steering=null;
      axis.side=axis.forward=0;
      thumb.style.transform='';
    }
    if(p===aiming)aiming=null;
    if(p.code)release(p.code);
    active.delete(e.pointerId);
  }
  function begin(e) {
    if(e.pointerType==='mouse')return;
    e.preventDefault();
    const el=e.currentTarget;
    const p={pointerId:e.pointerId,x:e.clientX,y:e.clientY,code:el.dataset.code};
    if(el===stick) {
      if(steering)return;
      steering=p;moveStick(e);
    } else if(el===stage) {
      if(aiming)return;
      aiming=p;
      document.getElementById('swipe').hidden=true;
    } else press(p.code);
    active.set(e.pointerId,p);
    el.setPointerCapture(e.pointerId);
  }
  for(const el of [stage,stick,...document.querySelectorAll('#moves button')]) {
    el.addEventListener('pointerdown',begin);
    el.addEventListener('pointermove',e=>{
      const p=active.get(e.pointerId);
      if(!p)return;
      if(p===steering)moveStick(e);
      if(p===aiming) {
        look(e.clientX-p.x,e.clientY-p.y);
        p.x=e.clientX;p.y=e.clientY;
      }
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(event,end);
  }
  return {axis,reset(){for(const p of active.values())end(p);}};
}
