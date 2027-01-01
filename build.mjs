// Packs js/ and the parts of three.js it uses into app/game.js.
// npm i esbuild@0.24.2 three@0.170.0, then: node build.mjs [folder with node_modules]
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const here=path.dirname(fileURLToPath(import.meta.url)),modules=path.resolve(process.argv[2]??here);
const need=createRequire(pathToFileURL(modules+'/x.js'));
const {build}=need('esbuild'),three=path.join(path.dirname(need.resolve('three')),'three.module.js');
await build({entryPoints:[here+'/js/game.js'],outfile:here+'/app/game.js',bundle:true,minify:true,format:'esm',target:'es2022',legalComments:'none',
  banner:{js:'/* Built from js/ with build.mjs. Includes three.js r170, MIT licence, threejs.org */'},
  plugins:[{name:'three',setup(b){b.onResolve({filter:/three\.module\.min\.js$/},()=>({path:three,sideEffects:false}));}}]});
// One version mark for everything the page loads, so a cached file from an older release is never used with a new one.
const hash=createHash('sha256');
for(const f of ['app/game.js','styles.css',...['courts','brains'].flatMap(d=>fs.readdirSync(here+'/'+d).sort().map(n=>d+'/'+n))])hash.update(fs.readFileSync(here+'/'+f));
const v=hash.digest('hex').slice(0,8),page=here+'/index.html';
fs.writeFileSync(page,fs.readFileSync(page,'utf8').replace(/"((?:styles\.css|app\/game\.js|courts\/[\w.]+|brains\/[\w.-]+))(?:\?v=\w+)?"/g,`"$1?v=${v}"`));
console.log('version',v);
