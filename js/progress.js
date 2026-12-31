// Separate wins prevent two tabs or two different arenas from losing a clear.
const memory=new Map();
export function read(key) {
  if(memory.has(key))return memory.get(key);
  try {return localStorage.getItem(key);} catch {return null;}
}
export function save(key,value) {
  memory.set(key,String(value));
  try {localStorage.setItem(key,value);return true;} catch {return false;}
}
const winKey=(arena,role,level)=>['parkour-v3',arena,role,level].join(':');
export const beaten=(...args)=>read(winKey(...args))==='1';
export const beat=(...args)=>save(winKey(...args),'1');
