// anim-measure — frame-by-frame animation measurement for Stash (snapbolt/CDP based)
// Serves index.html locally, drives a ?demo= state in headless Chromium, records every
// card mesh transform per rAF, and reports: frame dt p50/p95/max, long frames, snap
// events (position jump in one frame), peak velocity/acceleration/jerk, overshoot past
// hand targets, and settle time (last moment anything moved faster than eps).
// usage: node anim-measure.mjs [demo ...]   e.g. node anim-measure.mjs play reflow botplay
import {spawn} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';
const dir=path.dirname(new URL(import.meta.url).pathname);
const html=fs.readFileSync(path.join(dir,'index.html'),'utf8').replaceAll('__VER__','measure');
const three=fs.readFileSync(path.join(dir,'three.js'));
const srv=http.createServer((req,res)=>{const u=req.url.split('?')[0];
 if(u==='/three.js'){res.setHeader('content-type','text/javascript');res.end(three)}
 else if(u==='/og.png'){res.setHeader('content-type','image/png');res.end(fs.readFileSync(path.join(dir,'og.png')))}
 else{res.setHeader('content-type','text/html');res.end(html)}});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${srv.address().port}`;
const shell=fs.readdirSync(path.join(os.homedir(),'.cache/ms-playwright')).filter(d=>d.startsWith('chromium_headless_shell')).sort().pop();
const bin=path.join(os.homedir(),'.cache/ms-playwright',shell,'chrome-headless-shell-linux64','chrome-headless-shell');
const port=9400+Math.floor(Math.random()*400);
const chrome=spawn(bin,['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
 '--window-size=390,844',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let wsUrl;for(let i=0;i<60;i++){try{const j=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();wsUrl=j[0].webSocketDebuggerUrl;break}catch{await sleep(250)}}
const ws=new WebSocket(wsUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pending=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m.result);pending.delete(m.id)}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
await send('Page.enable');await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.__vnow=0;window.__rafQ=[];
 const _pn=performance.now.bind(performance);performance.now=()=>window.__vnow;
 window.requestAnimationFrame=cb=>{window.__rafQ.push(cb);return window.__rafQ.length};
 window.__pump=(ms,step=16.7)=>{const end=window.__vnow+ms;while(window.__vnow<end){window.__vnow=Math.min(end,window.__vnow+step);
  const q=window.__rafQ.splice(0);for(const cb of q)cb(window.__vnow)}};`});
const RECORDER=`(dur)=>{const frames=[];let last=window.__vnow;const t0=last;
 for(let elapsed=0;elapsed<dur;elapsed+=16.7){window.__pump(16.7);
  const objs=[];const seen=new Map();
  if(window.__scene)window.__scene.scene.traverse(o=>{
   if(o.isGroup&&(o.userData.card||o.userData.key||o.userData.index!==undefined||o.userData.pid)){
    let k=(o.userData.pid||'')+'|'+(o.userData.key||'')+'|'+(o.userData.index??'');
    const n=seen.get(k)||0;seen.set(k,n+1);k+='#'+n;
    objs.push({k,x:o.position.x,y:o.position.y,z:o.position.z,rx:o.rotation.x,ry:o.rotation.y,rz:o.rotation.z,s:o.scale.x,
     tx:o.userData.target?o.userData.target.x:null,ty:o.userData.target?o.userData.target.y:null})}});
  const fx=document.querySelector('.fxPop');
  frames.push({t:window.__vnow-t0,dt:window.__vnow-last,objs,fx:fx?getComputedStyle(fx).transform:null});
  last=window.__vnow}
 return frames}`;
function analyse(demo,frames){
 const dts=frames.slice(2).map(f=>f.dt).sort((a,b)=>a-b);
 const pct=p=>dts.length?+dts[Math.min(dts.length-1,Math.floor(p*dts.length))].toFixed(1):0;
 const prev=new Map(),vel=new Map();let snaps=[],peakV=0,peakA=0,peakJ=0,lastMove=0,overshoot=0;
 const initDir=new Map();
 for(const f of frames){
  for(const o of f.objs){
   const p=prev.get(o.k);
   if(p&&f.dt>0&&f.dt<100){
    const d=Math.hypot(o.x-p.x,o.y-p.y,o.z-p.z),v=d/(f.dt/1000);
    if(d>0.18&&f.dt<=25)snaps.push({t:Math.round(f.t),k:o.k,jump:+d.toFixed(2)});
    const pvO=vel.get(o.k);const pv=pvO?pvO.v:undefined;
    if(pv!==undefined){const a=Math.abs(v-pv)/(f.dt/1000);peakA=Math.max(peakA,a);
     if(pvO.a!==undefined)peakJ=Math.max(peakJ,Math.abs(a-pvO.a)/(f.dt/1000))}
    peakV=Math.max(peakV,v);vel.set(o.k,{v,a:typeof a!=='undefined'?a:undefined});
    if(v>0.18)lastMove=f.t;
   }
   if(o.tx!==null&&o.ty!==null){
    if(!initDir.has(o.k)){const dx=o.tx-o.x,dy=o.ty-o.y,l=Math.hypot(dx,dy);if(l>0.05)initDir.set(o.k,[dx/l,dy/l,o.tx,o.ty])}
    const d0=initDir.get(o.k);
    if(d0){const beyond=(o.x-d0[2])*d0[0]+(o.y-d0[3])*d0[1];if(beyond>0)overshoot=Math.max(overshoot,beyond)}}
   prev.set(o.k,o)}}
 return{demo,frames:frames.length,dtP50:pct(.5),dtP95:pct(.95),dtMax:dts.length?+dts[dts.length-1].toFixed(1):0,
  longFrames:dts.filter(d=>d>34).length,snaps:snaps.slice(0,8),snapCount:snaps.length,
  peakVel:+peakV.toFixed(2),peakAccel:+peakA.toFixed(1),peakJerk:Math.round(peakJ),
  overshoot:+overshoot.toFixed(3),settleMs:Math.round(lastMove),
  fxSeen:frames.some(f=>f.fx&&f.fx!=='none')}}
const strip=process.argv.includes('--strip');const demos=process.argv.slice(2).filter(a=>a!=='--strip').length?process.argv.slice(2).filter(a=>a!=='--strip'):['play','reflow','drawreflow','botplay','deal','fxplus4'];
const out=[];
for(const demo of demos){
 await send('Page.navigate',{url:`${base}/?demo=${demo}`});
 // wait for scene
 for(let i=0;i<40;i++){const r=await send('Runtime.evaluate',{expression:'!!window.__scene',returnByValue:true});
  if(r.result&&r.result.value)break;await sleep(200)}
 await send('Runtime.evaluate',{expression:`window.__scene.renderer.render=()=>{}`,returnByValue:true});
 await sleep(1600); // real timers fire demo triggers; virtual clock stands still until pumped
 const r=await send('Runtime.evaluate',{expression:`(${RECORDER})(4200)`,returnByValue:true,timeout:20000});
 const frames=r.result&&r.result.value;
 if(!frames){console.log(demo,'NO FRAMES',JSON.stringify(r).slice(0,300));continue}
 const a=analyse(demo,frames);out.push(a);console.log(JSON.stringify(a));
 if(!strip)continue;
 // frame strip: 6 screenshots over the demo timeline on a fresh load
 await send('Page.navigate',{url:`${base}/?demo=${demo}`});
 const shotsDir=path.join(dir,'shots','anim-measure');fs.mkdirSync(shotsDir,{recursive:true});
 for(let s=0;s<6;s++){await sleep(s===0?1000:450);
  const shot=await Promise.race([send('Page.captureScreenshot',{format:'png'}),sleep(4000).then(()=>({}))]);
  if(shot&&shot.data)fs.writeFileSync(path.join(shotsDir,`${demo}-${s}.png`),Buffer.from(shot.data,'base64'))}
}
fs.writeFileSync(path.join(dir,'shots','anim-measure','report.json'),JSON.stringify(out,null,1));
console.log('report shots/anim-measure/report.json + strips');
ws.close();chrome.kill();srv.close();
