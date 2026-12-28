// snapbolt — fast headless screenshots via chromium headless shell (no Playwright install)
// usage: node snapbolt.mjs <url> <out.png> <w> <h> [waitMs]
import {execFile} from 'node:child_process';import {promisify} from 'node:util';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
const run=promisify(execFile);
const shell=fs.readdirSync(path.join(os.homedir(),'.cache/ms-playwright')).filter(d=>d.startsWith('chromium_headless_shell')).sort().pop();
const bin=path.join(os.homedir(),'.cache/ms-playwright',shell,'chrome-headless-shell-linux64','chrome-headless-shell');
const [url,out,w=1280,h=800,wait=600]=process.argv.slice(2);
const t=Date.now();
await run(bin,['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars','--no-proxy-server',`--window-size=${w},${h}`,`--virtual-time-budget=${wait}`,`--screenshot=${out}`,url],{timeout:30000});
console.log(`snapbolt ${out} ${w}x${h} in ${Date.now()-t}ms`);
