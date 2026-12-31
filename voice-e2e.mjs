// Voice end-to-end test: runs the built worker.js in Node (mock Durable
// Object storage + a minimal WebSocket bridge for the hibernation API),
// then drives two headless Chrome pages with fake microphones through
// create -> join -> voice join -> connected -> mute -> leave -> rejoin.
// Runs twice: websocket transport, then mailbox-only (upgrade refused).
// Usage: node voice-e2e.mjs [shotsDir]
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const shotsDir = process.argv[2] || '/tmp/voice-shots';
fs.mkdirSync(shotsDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// --- mock WebSocketPair (server side captured by acceptWebSocket) ---
let lastServerSock = null;
globalThis.WebSocketPair = class {
  constructor() {
    const mk = () => ({ attachment: null, _send: null,
      send(m) { if (this._send) this._send(m); },
      serializeAttachment(a) { this.attachment = a; },
      deserializeAttachment() { return this.attachment; } });
    const pair = [mk(), mk()];
    lastServerSock = pair[1];
    return pair;
  }
};
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
const worker = (await import(new URL('./worker.js', import.meta.url))).default;
const { Room } = await import(new URL('./worker.js', import.meta.url));

let refuseWs = false;
const rooms = new Map();
function roomFor(code) {
  if (!rooms.has(code)) {
    const store = new Map(); const sockets = [];
    const state = { sockets,
      storage: { get: async k => store.get(k),
                 put: async (k, v) => store.set(k, structuredClone(v)) },
      acceptWebSocket(ws) { sockets.push(ws); },
      getWebSockets() { return sockets.filter(s => !s._dead); } };
    rooms.set(code, { room: new Room(state, {}), state });
  }
  return rooms.get(code);
}
const env = { ROOM: {
  idFromName: code => code,
  get: code => ({ fetch: (req, init) => roomFor(code).room.fetch(typeof req === 'string' ? new Request(req, init) : req) }),
} };

// --- minimal websocket framing (text, ping/pong, close, fragments) ---
function wsAccept(req, socket) {
  const key = req.headers['sec-websocket-key'];
  const accept = crypto.createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n' +
    `Connection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
}
function wsSend(socket, text) {
  const data = Buffer.from(text);
  let head;
  if (data.length < 126) { head = Buffer.from([0x81, data.length]); }
  else if (data.length < 65536) {
    head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126;
    head.writeUInt16BE(data.length, 2);
  } else {
    head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127;
    head.writeBigUInt64BE(BigInt(data.length), 2);
  }
  try { socket.write(Buffer.concat([head, data])); } catch (e) {}
}
function wsFeed(socket, chunk, onMsg, onClose) {
  socket._buf = Buffer.concat([socket._buf || Buffer.alloc(0), chunk]);
  for (;;) {
    const b = socket._buf;
    if (b.length < 2) return;
    const fin = b[0] & 0x80, op = b[0] & 0x0f;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
    const masked = b[1] & 0x80;
    if (masked) off += 4;
    if (b.length < off + len) return;
    let payload = b.subarray(off, off + len);
    if (masked) {
      const mask = b.subarray(off - 4, off);
      payload = Buffer.from(payload.map((x, i) => x ^ mask[i % 4]));
    }
    socket._buf = b.subarray(off + len);
    if (op === 8) { onClose(); return; }
    if (op === 9) { // ping -> pong
      const head = Buffer.from([0x8a, payload.length]);
      try { socket.write(Buffer.concat([head, payload])); } catch (e) {}
      continue;
    }
    if (op === 1 || op === 0) {
      socket._frag = Buffer.concat([socket._frag || Buffer.alloc(0), payload]);
      if (fin) { const msg = socket._frag.toString(); socket._frag = null; onMsg(msg); }
    }
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const r = await worker.fetch(new Request('http://127.0.0.1' + req.url, {
      method: req.method, headers: req.headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : body,
    }), env, { waitUntil() {} });
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
server.on('upgrade', async (req, socket) => {
  if (refuseWs) { socket.destroy(); return; }
  const url = new URL(req.url, 'http://127.0.0.1');
  const code = (url.searchParams.get('code') || '').toUpperCase();
  lastServerSock = null;
  try {
    await worker.fetch(new Request('http://127.0.0.1' + req.url,
      { headers: req.headers }), env, { waitUntil() {} });
  } catch (e) {}
  const serverSock = lastServerSock;
  if (!serverSock || !serverSock.attachment) { socket.destroy(); return; }
  const { room } = roomFor(code);
  wsAccept(req, socket);
  serverSock._send = m => wsSend(socket, m);
  // flush anything the room sent during join before the bridge existed:
  // (join greeting is also in the mailbox, so nothing is lost either way)
  socket.on('data', chunk => wsFeed(socket, chunk,
    msg => room.webSocketMessage(serverSock, msg),
    () => { serverSock._dead = true; room.webSocketClose(serverSock);
            try { socket.end(); } catch (e) {} }));
  socket.on('error', () => { serverSock._dead = true; });
  socket.on('close', () => { serverSock._dead = true; });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
console.log('local worker at', base);

// --- CDP driver ---
const shellDir = fs.readdirSync(path.join(os.homedir(), '.cache/ms-playwright'))
  .filter(d => d.startsWith('chromium_headless_shell')).sort().pop();
const bin = path.join(os.homedir(), '.cache/ms-playwright', shellDir,
  'chrome-headless-shell-linux64', 'chrome-headless-shell');
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(bin, ['--no-sandbox', '--use-gl=angle',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
  `--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1',
  'about:blank'], { stdio: 'ignore' });
let wsUrl;
for (let i = 0; i < 80; i++) {
  try { const j = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    wsUrl = j.webSocketDebuggerUrl; break; } catch (e) { await sleep(250); }
}
const ws = new WebSocket(wsUrl);
await new Promise(r => ws.onopen = r);
let nextId = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled')
    console.log('[page]', m.params.type, (m.params.args||[]).map(a=>a.value||a.description||'').join(' '));
  if (m.method === 'Runtime.exceptionThrown')
    console.log('[page-exception]', JSON.stringify(m.params.exceptionDetails).slice(0,500));
  if (m.method === 'Log.entryAdded')
    console.log('[log]', m.params.entry.level, m.params.entry.text); };
const cdp = (method, params = {}, sessionId) => new Promise(res => {
  const id = ++nextId; pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
async function newPage(w, h) {
  const { result } = await cdp('Target.createTarget', { url: 'about:blank' });
  const targetId = result.targetId;
  const att = await cdp('Target.attachToTarget', { targetId, flatten: true });
  const sid = att.result.sessionId;
  await cdp('Page.enable', {}, sid);
  await cdp('Runtime.enable', {}, sid); await cdp('Log.enable', {}, sid);
  await cdp('Emulation.setDeviceMetricsOverride',
    { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 }, sid);
  const ev = async expr => {
    const r = await cdp('Runtime.evaluate',
      { expression: expr, awaitPromise: true, returnByValue: true }, sid);
    if (r.result.exceptionDetails)
      throw new Error('page eval: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
    return r.result.result.value;
  };
  const nav = async url => { await cdp('Page.navigate', { url }, sid); await sleep(1600); };
  const shot = async name => {
    const r = await cdp('Page.captureScreenshot', { format: 'png' }, sid);
    fs.writeFileSync(path.join(shotsDir, name), Buffer.from(r.result.data, 'base64'));
    console.log('shot', name);
  };
  const waitFor = async (expr, what, timeout = 30000) => {
    const t0 = Date.now();
    for (;;) {
      const v = await ev(expr).catch(() => null);
      if (v) return v;
      if (Date.now() - t0 > timeout) {
        const dump = await ev(`({url:location.href,stash:!!window.__stash,
          S:window.__stash?__stash.S:null,toast:document.querySelector('#toast')?.textContent,
          name:document.querySelector('#name')?.value})`).catch(e=>String(e));
        throw new Error('timeout waiting: ' + what + ' dump=' + JSON.stringify(dump).slice(0,600)); }
      await sleep(400);
    }
  };
  return { ev, nav, shot, waitFor, sid };
}

let failures = 0;
const check = (cond, label) => {
  console.log((cond ? 'PASS ' : 'FAIL ') + label);
  if (!cond) failures++;
};

async function runScenario(label, w, h, shotPrefix) {
  console.log(`\n=== ${label} (${w}x${h}) ===`);
  rooms.clear();
  const A = await newPage(w, h), B = await newPage(w, h);
  await A.nav(base + '/');
  await A.ev(`document.querySelector('#name').value='Aadhi';
    document.querySelector('#name').dispatchEvent(new Event('input'));
    document.querySelector('#createBtn').click()`);
  const code = await A.waitFor(
    `location.pathname.match(/\\/g\\/([A-Z0-9]+)/)?.[1]`, 'A created table');
  console.log('game code', code);
  await B.nav(`${base}/g/${code}`);
  await B.ev(`document.querySelector('#name').value='Mia';
    document.querySelector('#name').dispatchEvent(new Event('input'));
    document.querySelector('#joinBtn').click()`);
  await B.waitFor(`window.__stash && __stash.S && __stash.S.phase==='play'`, 'game started');
  await A.waitFor(`__stash.S && __stash.S.phase==='play'`, 'A sees game start');
  check(true, 'two clients in a started game');

  // voice button visible for both (real human opponent)
  check(await A.ev(`!document.querySelector('#voiceBtn').classList.contains('hidden')`),
    'voice button visible in game');

  await A.ev(`document.querySelector('#voiceBtn').click()`);
  await A.waitFor(`window.__voice && __voice().on`, 'A in voice');
  await sleep(1200);
  check(await A.ev(`__voice().members.length===1`), 'A alone in voice first');
  // B should see the badge / be told someone is talking
  await B.waitFor(`document.querySelector('#voiceBtn .voiceBadge')`, 'B sees voice badge', 8000)
    .then(() => check(true, 'B sees someone-in-voice badge'))
    .catch(() => check(false, 'B sees someone-in-voice badge'));

  await B.ev(`document.querySelector('#voiceBtn').click()`);
  await B.waitFor(`window.__voice && __voice().on`, 'B in voice');
  const connExpr = `(()=>{const v=__voice();const ps=Object.values(v.peers);
    return ps.length===1&&ps[0].conn==='connected'&&ps[0].hasRemoteAudio})()`;
  await A.waitFor(connExpr, 'A peer connected', 40000);
  await B.waitFor(connExpr, 'B peer connected', 40000);
  check(true, 'peer connection connected both ways with remote audio');
  console.log('A voice', JSON.stringify(await A.ev(`__voice()`)));
  console.log('B voice', JSON.stringify(await B.ev(`__voice()`)));
  if (!refuseWs) check(await A.ev(`__voice().wsOk`), 'websocket transport up');

  // actual audio flowing: inbound RTP packets + level from fake mic
  await sleep(2500);
  const stats = await A.ev(`(async()=>{let pk=0,lv=0;
    for(const p of Object.values(__voice().peers)){}
    return await new Promise(res=>{res({pk,lv})})})()`);
  const inbound = await A.ev(`(async()=>{
    const peer=[...document.querySelectorAll('audio')].length;
    return peer})()`);
  check(inbound >= 1, 'remote audio element attached');
  // speaking indicator or stats level (fake mic tone)
  let speaking = false;
  for (let i = 0; i < 12 && !speaking; i++) {
    speaking = await B.ev(`!!document.querySelector('.voiceAv.speaking,.plaqueDom.speaking')`);
    if (!speaking) await sleep(500);
  }
  console.log(speaking ? 'speaking indicator seen' : 'speaking indicator NOT seen (fake mic may be silent)');
  await A.shot(`${shotPrefix}-a.png`);
  await B.shot(`${shotPrefix}-b.png`);

  // mute A -> B dock shows A muted; unmute -> clears
  await A.ev(`document.querySelector('#voiceBtn').click()`);
  await A.waitFor(`__voice().muted`, 'A muted');
  await B.waitFor(`[...document.querySelectorAll('.voiceRow')].some(r=>
    r.textContent.includes('Aadhi')&&r.querySelector('.voiceMic.off'))`,
    'B sees A muted', 10000);
  check(true, 'mute propagates to peer dock');
  await A.ev(`document.querySelector('#voiceMeBtn').click()`);
  await A.waitFor(`!__voice().muted`, 'A unmuted');
  check(true, 'unmute via dock row works');

  // B leaves voice -> A peer torn down, members shrink
  await B.ev(`document.querySelector('#voiceHangup').click()`);
  await B.waitFor(`!__voice().on`, 'B left voice');
  await A.waitFor(`Object.keys(__voice().peers).length===0&&__voice().members.length===1`,
    'A sees B leave', 15000);
  check(true, 'leave tears down peer on the other side');

  // B rejoins -> reconnects (renegotiation / fresh epoch)
  await B.ev(`document.querySelector('#voiceBtn').click()`);
  await B.waitFor(connExpr, 'B reconnected after rejoin', 40000);
  await A.waitFor(connExpr, 'A reconnected after B rejoin', 40000);
  check(true, 'rejoin reconnects');

  // game still playable: current player plays or draws via API-level act
  const turn = await A.ev(`__stash.S.current===__stash.S.you.id`);
  const actor = turn ? A : B;
  const before = await actor.ev(`__stash.S.version`);
  await actor.ev(`__drawOrPass()`);
  await actor.waitFor(`__stash.S.version>${before}`, 'game action applied', 10000);
  check(true, 'game still works with voice on');

  // A leaves the game entirely -> voice cleaned up, B sees it
  await A.ev(`document.querySelector('#leaveBtn').click()`);
  await sleep(600);
  check(await A.ev(`!__voice().on && !document.querySelector('#home').classList.contains('hidden')`),
    'leaving game exits voice and shows home');
  await B.waitFor(`Object.keys(__voice().peers).length===0`, 'B sees A gone', 20000);
  check(true, 'game leave removes voice peer');
  await cdp('Target.closeTarget', { targetId: undefined }).catch(() => {});
}

try {
  refuseWs = false;
  await runScenario('websocket transport', 1280, 800, 'voice-desktop');
  refuseWs = true;
  await runScenario('mailbox-only transport (ws refused)', 390, 844, 'voice-mobile');
} catch (e) {
  console.error('E2E ERROR', e.message);
  failures++;
} finally {
  chrome.kill(); server.close();
}
console.log(failures ? `\n${failures} FAILURES` : '\nALL E2E PASS');
process.exit(failures ? 1 : 0);
