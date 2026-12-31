// Voice signaling unit tests: runs worker-src.js in Node with a mock
// Durable Object state (storage + hibernating websockets).
// Usage: node voice-test.mjs
import fs from 'node:fs';
import assert from 'node:assert';

let src = fs.readFileSync(new URL('./worker-src.js', import.meta.url), 'utf8');
src = src.split('__HTML__').join('""').split('__ASSETS__').join('{}')
         .split('__BINASSETS__').join('{}').split('__VER__').join('test');
fs.writeFileSync('/tmp/stash-worker-test.mjs', src);

// Mock WebSocketPair: [client, server]; server side gets attachment+send log.
globalThis.WebSocketPair = class {
  constructor() {
    const mk = () => ({ sent: [], attachment: null,
      send(m) { this.sent.push(JSON.parse(m)); },
      serializeAttachment(a) { this.attachment = a; },
      deserializeAttachment() { return this.attachment; } });
    return [mk(), mk()];
  }
};
const { Room } = await import('/tmp/stash-worker-test.mjs');

function mockState() {
  const store = new Map(); const sockets = [];
  return { sockets,
    storage: { get: async k => store.get(k), put: async (k, v) => store.set(k, structuredClone(v)) },
    acceptWebSocket(ws) { sockets.push(ws); },
    getWebSockets() { return sockets; } };
}
const req = (path, body) => new Request('https://room' + path,
  body ? { method: 'POST', body: JSON.stringify(body) } : {});
const call = async (room, path, body) => {
  const r = await room.fetch(req(path, body));
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

const state = mockState();
const room = new Room(state, {});
// create 3-player game, join two more
let r = await call(room, '/create', { code: 'TEST1', name: 'Aadhi', maxPlayers: 3, cards: 7 });
assert.equal(r.status, 200); const tA = r.body.token, idA = r.body.state.you.id;
r = await call(room, '/join', { code: 'TEST1', name: 'Mia' });
const tB = r.body.token, idB = r.body.state.you.id;
r = await call(room, '/join', { code: 'TEST1', name: 'Royce' }); // fills -> starts
const tC = r.body.token, idC = r.body.state.you.id;
assert.equal(r.body.state.phase, 'play');

// auth: bad token cannot use voice or ice
r = await call(room, '/voice', { token: 'nope', action: 'join', epoch: 'e1' });
assert.equal(r.status, 403, 'bad token rejected');
r = await call(room, '/ice', { token: 'nope' });
assert.equal(r.status, 403, 'ice needs a player token');
r = await call(room, '/ice', { token: tA });
assert.ok(r.body.iceServers[0].urls.some(u => u.startsWith('stun:')), 'STUN present');
assert.equal(r.body.relay, false, 'no TURN configured -> relay false, honestly');

// TURN config appears when env is set (relay-ready)
const room2 = new Room(mockState(), { TURN_URLS: 'turn:relay.example:3478,turns:relay.example:5349',
  TURN_USERNAME: 'u', TURN_CREDENTIAL: 'p' });
assert.equal((await room2.iceServers()).length, 2);
assert.equal((await room2.iceServers())[1].urls.length, 2);

// A and B join voice (mailbox transport)
r = await call(room, '/voice', { token: tA, action: 'join', epoch: 'a1', muted: false });
assert.equal(r.body.members.length, 1); assert.equal(r.body.member, true);
r = await call(room, '/voice', { token: tB, action: 'join', epoch: 'b1', muted: true });
assert.equal(r.body.members.length, 2);
assert.equal(r.body.members.find(m => m.id === idB).muted, true);

// A got a members broadcast in mailbox; ack trims it
r = await call(room, '/voice', { token: tA, action: 'poll', epoch: 'a1', since: 0 });
assert.ok(r.body.msgs.some(m => m.kind === 'members' && m.members.length === 2), 'A sees B join');
const lastSeq = Math.max(...r.body.msgs.map(m => m.seq));
r = await call(room, '/voice', { token: tA, action: 'poll', epoch: 'a1', since: lastSeq });
assert.equal(r.body.msgs.length, 0, 'acked messages trimmed, none redelivered');
// unacked redelivery: B polls since=0 twice, same msgs both times
const b1 = await call(room, '/voice', { token: tB, action: 'poll', epoch: 'b1', since: 0 });
const b2 = await call(room, '/voice', { token: tB, action: 'poll', epoch: 'b1', since: 0 });
assert.deepEqual(b1.body.msgs.map(m => m.seq), b2.body.msgs.map(m => m.seq), 'unacked redelivered');

// signal relay A -> B (offer), wrong-kind and non-member targets dropped
r = await call(room, '/voice', { token: tA, action: 'signal', epoch: 'a1', to: idB, kind: 'offer', data: { type: 'offer', sdp: 'x'.repeat(2000) } });
r = await call(room, '/voice', { token: tA, action: 'signal', epoch: 'a1', to: idB, kind: 'evil', data: {} });
r = await call(room, '/voice', { token: tA, action: 'signal', epoch: 'a1', to: idC, kind: 'offer', data: { type: 'offer', sdp: 'y' } }); // C not in voice
r = await call(room, '/voice', { token: tB, action: 'poll', epoch: 'b1', since: 0 });
const offers = r.body.msgs.filter(m => m.kind === 'offer');
assert.equal(offers.length, 1, 'exactly one offer delivered');
assert.equal(offers[0].from, idA); assert.equal(offers[0].epoch, 'a1');
assert.ok(!r.body.msgs.some(m => m.kind === 'evil'), 'unknown kind dropped');
// stale epoch cannot signal
await call(room, '/voice', { token: tA, action: 'signal', epoch: 'OLD', to: idB, kind: 'ice', data: [] });
r = await call(room, '/voice', { token: tB, action: 'poll', epoch: 'b1', since: 0 });
assert.ok(!r.body.msgs.some(m => m.kind === 'ice'), 'stale-epoch signal dropped');
// oversized payload dropped
await call(room, '/voice', { token: tA, action: 'signal', epoch: 'a1', to: idB, kind: 'ice', data: 'z'.repeat(70000) });
r = await call(room, '/voice', { token: tB, action: 'poll', epoch: 'b1', since: 0 });
assert.ok(!r.body.msgs.some(m => m.kind === 'ice'), 'oversized signal dropped');

// muted broadcast
await call(room, '/voice', { token: tB, action: 'muted', epoch: 'b1', muted: false });
r = await call(room, '/voice', { token: tA, action: 'poll', epoch: 'a1', since: 0 });
assert.ok(r.body.msgs.some(m => m.kind === 'members' && m.members.find(x => x.id === idB && !x.muted)), 'unmute broadcast');

// game state carries voice + vsig; unchanged only when vsig matches
r = await call(room, '/state?code=TEST1&token=' + tA);
assert.equal(r.body.state.voice.length, 2);
const vsig = r.body.state.vsig, ver = r.body.state.version;
r = await call(room, `/state?code=TEST1&token=${tA}&v=${ver}&vs=${encodeURIComponent(vsig)}`);
assert.equal(r.body.unchanged, 1, 'unchanged when version+vsig match');
await call(room, '/voice', { token: tC, action: 'join', epoch: 'c1' });
r = await call(room, `/state?code=TEST1&token=${tA}&v=${ver}&vs=${encodeURIComponent(vsig)}`);
assert.ok(r.body.state, 'voice change breaks unchanged shortcut');
assert.equal(r.body.state.voice.length, 3);
assert.equal(r.body.state.version, ver, 'voice does not bump game version');

// websocket join + signal fast path, mailbox still queues a copy
const wsReq = new Request(`https://room/voice-ws?token=${tC}&epoch=c1&muted=0`,
  { headers: { upgrade: 'websocket' } });
const wsRes = await room.fetch(wsReq);
// Node's Response rejects status 101 (Workers allows it); the socket
// being accepted + greeted is the real assertion here.
assert.ok(wsRes.status === 101 || state.sockets.length > 0, 'ws upgrade accepted');
const serverSock = state.sockets[state.sockets.length - 1];
assert.ok(serverSock.sent.some(m => m.kind === 'members'), 'ws join gets members');
await room.webSocketMessage(serverSock, JSON.stringify(
  { action: 'signal', to: idA, kind: 'answer', data: { type: 'answer', sdp: 's' } }));
r = await call(room, '/voice', { token: tA, action: 'poll', epoch: 'a1', since: 0 });
assert.ok(r.body.msgs.some(m => m.kind === 'answer' && m.from === idC), 'ws signal relayed + queued');
// signal to a ws-connected member arrives on the socket immediately
await call(room, '/voice', { token: tA, action: 'signal', epoch: 'a1', to: idC, kind: 'ice', data: [{ candidate: 'c' }] });
assert.ok(serverSock.sent.some(m => m.kind === 'ice' && m.from === idA), 'ice pushed over ws');
// ping heartbeat replies with members snapshot
await room.webSocketMessage(serverSock, JSON.stringify({ action: 'ping', since: 0 }));
assert.ok(serverSock.sent.filter(m => m.kind === 'members').length >= 2, 'ping answered');
// non-upgrade request rejected
r = await call(room, '/voice-ws?token=' + tA);
assert.equal(r.status, 426);

// leave: peer-left + members broadcast, member gone
await call(room, '/voice', { token: tB, action: 'leave', epoch: 'b1' });
r = await call(room, '/voice', { token: tA, action: 'poll', epoch: 'a1', since: 0 });
assert.ok(r.body.msgs.some(m => m.kind === 'peer-left' && m.from === idB), 'peer-left sent');
assert.ok(!r.body.members.some(m => m.id === idB), 'B removed from members');
// poll from non-member reports member:false so client rejoins
r = await call(room, '/voice', { token: tB, action: 'poll', epoch: 'b1', since: 0 });
assert.equal(r.body.member, false);

// presence expiry: stale heartbeat pruned + room told
const v = await room.voiceState();
v.members[idA].seen = Date.now() - 60000;
r = await call(room, '/voice', { token: tC, action: 'poll', epoch: 'c1', since: 0 });
assert.ok(!r.body.members.some(m => m.id === idA), 'stale member pruned');
assert.ok(r.body.msgs.some(m => m.kind === 'peer-left' && m.from === idA), 'prune notifies room');
// ...but a live socket counts as presence
v.members[idC].seen = Date.now() - 60000;
r = await call(room, '/state?code=TEST1&token=' + tC);
assert.ok(r.body.state.voice.some(m => m.id === idC), 'live ws keeps presence');

// game leave also leaves voice
await call(room, '/voice', { token: tA, action: 'join', epoch: 'a2' });
r = await call(room, '/action', { token: tA, type: 'leave' });
assert.ok(!r.body.state.voice.some(m => m.id === idA), 'leaving game leaves voice');

// bot game: bot cannot be signaled / join voice (no fake participant)
const room3 = new Room(mockState(), {});
r = await call(room3, '/create', { code: 'BOT1', name: 'Aadhi', bot: true });
const tBot = r.body.token;
r = await call(room3, '/voice', { token: tBot, action: 'join', epoch: 'x1' });
assert.equal(r.body.members.length, 1, 'only the human is in voice');

console.log('voice signaling tests: ALL PASS');
