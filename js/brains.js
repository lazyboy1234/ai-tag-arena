// Each bot is its own small file, fetched when its level is picked.
import {brain} from './sim.js';
const ready=new Map(),loading=new Map();
export const mind=(level,role)=>ready.get(level.file+'-'+role);
export async function wake(level) {
  await Promise.all(['tagger','runner'].map(role=>{
    const name=level.file+'-'+role;
    if(ready.has(name))return null;
    if(!loading.has(name))loading.set(name,(async()=>{
      try {
        const r=await fetch(new URL('../brains/'+name+'.bin'+new URL(import.meta.url).search,import.meta.url));
        if(!r.ok)throw new Error(name+' returned '+r.status);
        ready.set(name,brain(await r.arrayBuffer(),level.heat[role],role==='runner'&&level.dodges?1:0));
      } finally {loading.delete(name);}
    })());
    return loading.get(name);
  }));
}
