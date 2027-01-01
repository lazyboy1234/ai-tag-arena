// Keeps the last rounds a person played, in this browser only. Nothing is sent anywhere.
const LIST='tag-rounds', KEEP=80, WIDE=6;
const read=key=>{try {return localStorage.getItem(key);} catch {return null;}};
const list=()=>{try {return JSON.parse(read(LIST))||[];} catch {return [];}};
const pack=bytes=>{let s='';for(const b of bytes)s+=String.fromCharCode(b);return btoa(s);};
const unpack=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));

export class Recorder {
  // `about` holds the court, side, level, page version and the exact start.
  begin(about) {this.about=about;this.ticks=[];this.places=[];}
  // One row per step: two directions, four buttons, and where the player was looking.
  push(act,yaw,pitch,cur) {
    if(!this.about)return;
    const turn=Math.round((yaw/(2*Math.PI)%1+1)%1*65535);
    const buttons=act.slice(2).reduce((n,v,i)=>n|(v>0?1<<i:0),0);
    this.ticks.push(Math.round(act[0]*127)&255,Math.round(act[1]*127)&255,buttons,turn&255,turn>>8,Math.round(pitch*60)&255);
    // Both places ten times a second in centimetres: readable without replaying anything.
    if(this.ticks.length/WIDE%6===1)for(const k of [0,1,4,32,33,36])this.places.push(Math.round(cur[k]*100));
  }
  end(result) {
    if(!this.about || !this.ticks.length)return;
    const id='tag-round:'+Date.now(), places=new Uint8Array(new Int16Array(this.places).buffer);
    const text=JSON.stringify({...this.about,result,ticks:this.ticks.length/WIDE,input:pack(this.ticks),places:pack(places)});
    this.about=null;
    let rounds=[...list(),id];
    // Oldest rounds make way when the browser runs out of room.
    while(rounds.length) {
      try {
        while(rounds.length>KEEP)localStorage.removeItem(rounds.shift());
        localStorage.setItem(id,text);localStorage.setItem(LIST,JSON.stringify(rounds));return;
      } catch {
        if(rounds.length<2)return;
        try {localStorage.removeItem(rounds.shift());} catch {return;}
      }
    }
  }
}
export const count=()=>list().length;
export const rounds=()=>list().map(read).filter(Boolean).map(JSON.parse);
// The controls of a saved round, one array of six per step.
export function controls(round) {
  const b=unpack(round.input),sign=v=>(v>127?v-256:v)/127;
  return Array.from({length:round.ticks},(_,k)=>{
    const at=k*WIDE;
    return [sign(b[at]),sign(b[at+1]),...[0,1,2,3].map(i=>b[at+2]>>i&1?1:-1)];
  });
}
export function download() {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(rounds())],{type:'application/json'}));
  a.download='my-tag-rounds.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
