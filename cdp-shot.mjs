// CDP screenshots in one browser session (snapbolt alternative for sequences)
// usage: node cdp-shot.mjs <url> <w> <h> <out1:delayMs> [out2:delayMs...]
import {spawn} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
const shell=fs.readdirSync(path.join(os.homedir(),'.cache/ms-playwright')).filter(d=>d.startsWith('chromium_headless_shell')).sort().pop();
const bin=path.join(os.homedir(),'.cache/ms-playwright',shell,'chrome-headless-shell-linux64','chrome-headless-shell');
const [url,w,h,...shots]=process.argv.slice(2);
const port=9333+Math.floor(Math.random()*400);
const chrome=spawn(bin,['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
 `--window-size=${w},${h}`,`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let wsUrl;
for(let i=0;i<60;i++){try{const j=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();
 wsUrl=j[0].webSocketDebuggerUrl;break}catch{await sleep(250)}}
const ws=new WebSocket(wsUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pending=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m.result);pending.delete(m.id)}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:+w,height:+h,deviceScaleFactor:1,mobile:+w<600});
await send('Page.navigate',{url});
for(const s of shots){const [out,delay]=s.split(':');await sleep(+delay);
 const r=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync(out,Buffer.from(r.data,'base64'));console.log('shot',out)}
ws.close();chrome.kill();
