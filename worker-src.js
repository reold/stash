// Stash — Cloudflare Worker + Durable Object room server.
// HTML is injected at build time (build.py replaces __HTML__).
const HTML = __HTML__;
const ASSETS = __ASSETS__;
const BINASSETS = __BINASSETS__;
const VER = '__VER__';
const COLORS = ['red','green','blue','yellow'];
const json = (o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json','cache-control':'no-store'}});
const rnd = n => { const a=new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b=>b.toString(16).padStart(2,'0')).join(''); };
const code5 = () => { const abc='ABCDEFGHJKMNPQRSTUVWXYZ23456789'; const a=new Uint8Array(5); crypto.getRandomValues(a); return [...a].map(b=>abc[b%abc.length]).join(''); };

function deck(){
  const d=[];
  for(const c of COLORS){
    d.push({c,k:'num',v:0});
    for(let v=1;v<=9;v++){d.push({c,k:'num',v});d.push({c,k:'num',v});}
    for(const k of ['skip','rev','plus2']){d.push({c,k});d.push({c,k});}
  }
  for(let i=0;i<4;i++){d.push({c:null,k:'wild'});d.push({c:null,k:'plus4'});}
  for(let i=d.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[d[i],d[j]]=[d[j],d[i]];}
  return d;
}
const playable=(card,top,active)=> card.k==='wild'||card.k==='plus4'||card.c===active||
  (card.k==='num'&&top.k==='num'&&card.v===top.v)||(card.k!=='num'&&card.k===top.k);
const label=c=> c.k==='num'?`${c.c} ${c.v}`:c.k==='plus2'?`${c.c} +2`:c.k==='plus4'?'+4':c.k==='wild'?'wild':`${c.c} ${c.k==='rev'?'reverse':'skip'}`;

export class Room {
  constructor(state,env){ this.state=state; this.env=env||{}; }
  async load(){ return await this.state.storage.get('g'); }
  async save(g){ g.version=(g.version||0)+1; g.updated=Date.now(); await this.state.storage.put('g',g); await this.ensureAlarm(g); }

  // ---- Room TTL ----
  // Ephemeral rooms must not persist forever: the DO deletes itself
  // after 7 days idle (24h once the game is done). Idle means no
  // touch: save() refreshes the alarm on every game change, and
  // fetch() re-checks at most hourly per isolate so rooms created
  // before this existed (and lobby/poll-only rooms) get an alarm on
  // their next touch. setAlarm counts as a storage write, so only
  // reset it when the desired time drifts >1h from the current one
  // (phase change done<->play drifts days, so it always resets).
  // Best-effort: a retention failure must never break a game.
  async ensureAlarm(g){
    try{
      const ttl=g.phase==='done'?24*3600e3:7*24*3600e3;
      const due=Date.now()+ttl;
      const cur=await this.state.storage.getAlarm();
      if(!cur||Math.abs(cur-due)>3600e3){ await this.state.storage.setAlarm(due); this._alarmDue=due; }
      else this._alarmDue=cur;
    }catch(e){}
  }
  async alarm(){
    const g=await this.load().catch(()=>null);
    if(g){
      // Throttled resets can leave the alarm up to 1h early relative
      // to the last save; never delete before the save-based due.
      const ttl=g.phase==='done'?24*3600e3:7*24*3600e3;
      const due=(g.updated||0)+ttl;
      if(Date.now()<due-60e3){ await this.state.storage.setAlarm(due); this._alarmDue=due; return; }
    }
    await this.state.storage.deleteAll();
    await this.state.storage.deleteAlarm();
    this._v=null; this._vp=null; this._alarmDue=null; this._alarmCheck=0;
  }

  // ---- Voice chat signaling ----
  // WebRTC mesh (<=4 players) with signaling relayed through this room.
  // Two transports, same protocol: a WebSocket for low latency, and a
  // polling mailbox (stored queues) that delivers anything the socket
  // missed. Every relayed message gets a room-wide seq so clients can
  // dedupe across transports. Members list is the source of truth;
  // clients reconcile peer connections against it, so a lost join/leave
  // event self-heals on the next sync. Voice state lives under its own
  // storage key and never bumps the game version.
  async voiceState(){
    if(!this._v)this._v=(async()=>{
      const v=await this.state.storage.get('voice');
      return (v&&v.members&&v.queues)?v:{seq:0,members:{},queues:{}};
    })();
    return this._v;
  }
  saveVoice(v){
    this._vp=(this._vp||Promise.resolve()).then(()=>this.state.storage.put('voice',v)).catch(()=>{});
    return this._vp;
  }
  voiceList(v,g){
    return Object.keys(v.members)
      .map(pid=>{const p=g.players.find(x=>x.id===pid&&!x.bot);if(!p)return null;
        return {id:pid,name:p.name,muted:!!v.members[pid].muted,epoch:v.members[pid].epoch};})
      .filter(Boolean);
  }
  voiceSig(v){ return Object.keys(v.members).sort().map(pid=>pid+':'+(v.members[pid].muted?1:0)+':'+v.members[pid].epoch).join(','); }
  voiceDeliver(v,to,msg){
    msg.seq=++v.seq; msg.ts=Date.now();
    try{ for(const ws of this.state.getWebSockets()){
      try{ const a=ws.deserializeAttachment();
        if(a&&a.pid===to){ ws.send(JSON.stringify(msg)); } }catch(e){}
    } }catch(e){}
    // Always queue as well: a half-open socket can swallow a send, and
    // the mailbox poll is the guarantee. Clients dedupe by seq and ack
    // by sending since=<last seq>, which trims the queue.
    const q=v.queues[to]||(v.queues[to]=[]);
    q.push(msg);
    const cut=Date.now()-45000;
    while(q.length&&(q.length>120||q[0].ts<cut))q.shift();
  }
  voiceBroadcast(v,g,msg,except){
    for(const pid of Object.keys(v.members)) if(pid!==except) this.voiceDeliver(v,pid,{...msg});
  }
  // Drop members whose heartbeat stopped (tab closed, phone died).
  // A live socket counts as presence even between heartbeats.
  voicePrune(v,g){
    const now=Date.now(); let changed=false;
    const live=new Set();
    try{ for(const ws of this.state.getWebSockets()){
      try{ const a=ws.deserializeAttachment(); if(a)live.add(a.pid); }catch(e){}
    } }catch(e){}
    for(const pid of Object.keys(v.members)){
      const inGame=g.players.some(p=>p.id===pid&&!p.bot);
      if(!inGame||(!live.has(pid)&&now-(v.members[pid].seen||0)>25000)){
        delete v.members[pid]; delete v.queues[pid]; changed=true;
        this.voiceBroadcast(v,g,{kind:'peer-left',from:pid},pid);
      }
    }
    if(changed)this.voiceBroadcast(v,g,{kind:'members',members:this.voiceList(v,g)},null);
    return changed;
  }
  async handleVoice(g,me,body){
    const v=await this.voiceState();
    const now=Date.now(), epoch=String(body.epoch||'').slice(0,40);
    const pruned=this.voicePrune(v,g);
    let dirty=pruned;
    const action=body.action||'poll';
    if(action==='join'){
      const prev=v.members[me.id];
      if(!prev||prev.epoch!==epoch){ v.queues[me.id]=[]; }
      v.members[me.id]={muted:!!body.muted,epoch,seen:now};
      dirty=true;
      this.voiceBroadcast(v,g,{kind:'members',members:this.voiceList(v,g)},me.id);
    }else if(action==='leave'){
      if(v.members[me.id]&&(!epoch||v.members[me.id].epoch===epoch)){
        delete v.members[me.id]; delete v.queues[me.id]; dirty=true;
        this.voiceBroadcast(v,g,{kind:'peer-left',from:me.id},me.id);
        this.voiceBroadcast(v,g,{kind:'members',members:this.voiceList(v,g)},me.id);
      }
    }else if(action==='muted'){
      const m=v.members[me.id];
      if(m&&m.epoch===epoch){ m.muted=!!body.muted; m.seen=now; dirty=true;
        this.voiceBroadcast(v,g,{kind:'members',members:this.voiceList(v,g)},me.id); }
    }else if(action==='signal'){
      const m=v.members[me.id];
      const to=String(body.to||''), kind=String(body.kind||'');
      const target=g.players.find(p=>p.id===to&&!p.bot);
      if(m&&m.epoch===epoch&&target&&v.members[to]&&
         ['offer','answer','ice','hello','bye'].includes(kind)){
        m.seen=now;
        const data=body.data===undefined?null:body.data;
        if(JSON.stringify(data).length<=65536){
          this.voiceDeliver(v,to,{kind,from:me.id,epoch,data});
          dirty=true;
        }
      }
    }else{ // poll / ping heartbeat
      const m=v.members[me.id];
      if(m&&(!epoch||m.epoch===epoch))m.seen=now;
    }
    // Drain my mailbox: everything after the client's acked seq.
    const since=+body.since||0;
    const q=v.queues[me.id]||[];
    const msgs=q.filter(m=>m.seq>since).slice(0,100);
    const rest=q.filter(m=>m.seq>since);
    if(rest.length!==q.length){ v.queues[me.id]=rest; dirty=true; }
    if(dirty)await this.saveVoice(v);
    return {members:this.voiceList(v,g),msgs,seq:v.seq,
            member:!!(v.members[me.id]&&v.members[me.id].epoch===epoch)};
  }
  async iceServers(){
    const env=this.env||{};
    if(env.ICE_SERVERS_JSON){ try{ const a=JSON.parse(env.ICE_SERVERS_JSON);
      if(Array.isArray(a)&&a.length)return a; }catch(e){} }
    const servers=[
      {urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']}
    ];
    // Cloudflare Realtime TURN relay fallback: short-lived credentials
    // generated server-side from TURN_KEY_ID/TURN_KEY_SECRET secrets,
    // cached in-isolate. Direct P2P is tried first by ICE; relay only
    // carries media when NAT/firewall blocks direct paths.
    if(env.TURN_KEY_ID&&env.TURN_KEY_SECRET){
      if(this._turn&&this._turn.exp>Date.now())servers.push(this._turn.server);
      else{
        try{
          const r=await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/'+
            encodeURIComponent(env.TURN_KEY_ID)+'/credentials/generate-ice-servers',
            {method:'POST',headers:{Authorization:'Bearer '+env.TURN_KEY_SECRET,
             'content-type':'application/json','user-agent':'Mozilla/5.0 (compatible; StashVoice/1.0)'},body:JSON.stringify({ttl:86400})});
          if(r.ok){ const d=await r.json();
            const list=Array.isArray(d.iceServers)?d.iceServers:[d.iceServers||d];
            for(const is of list){ if(!is)continue;
              const urls=(Array.isArray(is.urls)?is.urls:[is.urls]).filter(u=>u&&!u.includes(':53'));
              if(urls.length&&is.username&&is.credential){
                this._turn={exp:Date.now()+12*3600e3,
                  server:{urls,username:is.username,credential:is.credential}};
                servers.push(this._turn.server); break;
              } } }
        }catch(e){}
      }
    }
    if(env.TURN_URLS&&env.TURN_USERNAME&&env.TURN_CREDENTIAL){
      servers.push({urls:String(env.TURN_URLS).split(',').map(u=>u.trim()).filter(Boolean),
                    username:env.TURN_USERNAME,credential:env.TURN_CREDENTIAL});
    }
    return servers;
  }
  view(g,token,voice){
    const me=g.players.find(p=>p.token===token);
    return { code:g.code, phase:g.phase, maxPlayers:g.maxPlayers, host:g.host,
      players:g.players.map(p=>({id:p.id,name:p.name,bot:!!p.bot,count:p.hand.length})),
      you: me?{id:me.id,name:me.name,hand:me.hand}:null,
      current:g.current, direction:g.direction, top:g.discard[g.discard.length-1]||null,
      activeColor:g.activeColor, deckCount:g.deck.length, drewThisTurn:!!g.drew,
      winner:g.winner||null, lastMove:g.lastMove||'', version:g.version||0, topSeq:g.topSeq||0,
      expiresAt:this._alarmDue||null, voice:voice||[] };
  }
  start(g){
    g.deck=deck(); g.discard=[]; g.direction=1; g.winner=null; g.drew=false; g.topSeq=(g.topSeq||0)+1;
    for(const p of g.players){ p.hand=g.deck.splice(0,g.cardsEach); }
    let top; do{ top=g.deck.pop(); if(top.k==='wild'||top.k==='plus4') g.deck.unshift(top); }while(top.k==='wild'||top.k==='plus4');
    g.discard=[top]; g.activeColor=top.c; g.current=g.players[0].id; g.phase='play';
    g.lastMove=`${g.players[0].name} starts. ${label(top)} is on the pile.`;
    g.botAt=Date.now()+1200;
  }
  nextId(g,steps=1){
    const i=g.players.findIndex(p=>p.id===g.current);
    return g.players[(i+g.direction*steps+g.players.length*4)%g.players.length].id;
  }
  drawCards(g,p,n){
    for(let i=0;i<n;i++){
      if(!g.deck.length){ const top=g.discard.pop(); g.deck=g.discard; g.discard=[top];
        for(let j=g.deck.length-1;j>0;j--){const k=Math.floor(Math.random()*(j+1));[g.deck[j],g.deck[k]]=[g.deck[k],g.deck[j]];} }
      if(g.deck.length)p.hand.push(g.deck.pop());
    }
  }
  play(g,p,index,color){
    const card=p.hand[index]; if(!card)throw new Error('That card is gone.');
    const top=g.discard[g.discard.length-1];
    if(!playable(card,top,g.activeColor))throw new Error('That card does not match. Match the colour, number or symbol.');
    if((card.k==='wild'||card.k==='plus4')&&!COLORS.includes(color))throw new Error('Pick a colour.');
    p.hand.splice(index,1); g.discard.push(card); g.drew=false; g.topSeq=(g.topSeq||0)+1;
    g.activeColor=(card.k==='wild'||card.k==='plus4')?color:card.c;
    g.lastMove=`${p.name} played ${label(card)}${(card.k==='wild'||card.k==='plus4')?' and picked '+color:''}.`;
    if(!p.hand.length){ g.phase='done'; g.winner=p.id; g.lastMove=`${p.name} emptied their hand.`; return; }
    if(card.k==='rev'){ g.direction*=-1; g.current=g.players.length===2?p.id:this.nextId(g,1); }
    else if(card.k==='skip'){ g.current=this.nextId(g,2); }
    else if(card.k==='plus2'||card.k==='plus4'){
      const victim=g.players.find(x=>x.id===this.nextId(g,1));
      this.drawCards(g,victim,card.k==='plus2'?2:4);
      g.lastMove+=` ${victim.name} draws ${card.k==='plus2'?2:4} and misses a turn.`;
      g.current=this.nextId(g,2);
    } else g.current=this.nextId(g,1);
    g.botAt=Date.now()+1100;
  }
  botMove(g){
    const p=g.players.find(x=>x.id===g.current); if(!p||!p.bot||g.phase!=='play')return;
    const top=g.discard[g.discard.length-1];
    let idx=p.hand.findIndex(c=>playable(c,top,g.activeColor)&&c.k!=='wild'&&c.k!=='plus4');
    if(idx<0)idx=p.hand.findIndex(c=>playable(c,top,g.activeColor));
    if(idx>=0){
      const counts={}; p.hand.forEach(c=>{if(c.c)counts[c.c]=(counts[c.c]||0)+1});
      const color=COLORS.sort((a,b)=>(counts[b]||0)-(counts[a]||0))[0];
      this.play(g,p,idx,color);
    }else{
      this.drawCards(g,p,1);
      const drawn=p.hand[p.hand.length-1];
      if(drawn&&playable(drawn,top,g.activeColor)){
        const counts={}; p.hand.forEach(c=>{if(c.c)counts[c.c]=(counts[c.c]||0)+1});
        this.play(g,p,p.hand.length-1,COLORS.sort((a,b)=>(counts[b]||0)-(counts[a]||0))[0]);
      }else{ g.lastMove=`${p.name} drew a card.`; g.current=this.nextId(g,1); g.botAt=Date.now()+1100; }
    }
  }
  async webSocketMessage(ws,raw){
    try{
      const a=ws.deserializeAttachment(); if(!a)return;
      const g=await this.load(); if(!g)return;
      const me=g.players.find(p=>p.id===a.pid&&!p.bot); if(!me)return;
      const body=JSON.parse(String(raw));
      body.epoch=a.epoch;
      const r=await this.handleVoice(g,me,body);
      if(body.action==='ping'||body.action==='poll'||body.action==='join')
        try{ ws.send(JSON.stringify({kind:'members',members:r.members,msgs:r.msgs,seq:r.seq})); }catch(e){}
    }catch(e){}
  }
  async webSocketClose(ws){
    try{
      const a=ws.deserializeAttachment(); if(!a)return;
      const v=await this.voiceState();
      // Short grace for a reconnect (same epoch rejoins seamlessly),
      // then presence expiry removes the member and tells the room.
      const m=v.members[a.pid];
      if(m&&m.epoch===a.epoch){ m.seen=Math.min(m.seen||0,Date.now()-15000); await this.saveVoice(v); }
    }catch(e){}
  }
  async webSocketError(ws){ return this.webSocketClose(ws); }

  async fetch(req){
    const url=new URL(req.url); const body=req.method==='POST'?await req.json().catch(()=>({})):Object.fromEntries(url.searchParams);
    let g=await this.load();
    try{
      if(url.pathname==='/create'){
        if(g&&g.phase!=='done'&&Date.now()-g.updated<6*3600e3)throw new Error('code taken');
        const name=String(body.name||'Player').slice(0,16);
        const me={id:rnd(6),token:rnd(16),name,hand:[],bot:false};
        g={code:body.code,phase:'lobby',maxPlayers:Math.min(4,Math.max(2,+body.maxPlayers||2)),
           cardsEach:Math.min(10,Math.max(3,+body.cards||7)),host:me.id,players:[me],
           deck:[],discard:[],direction:1,current:null,activeColor:null,drew:false,winner:null,version:0,updated:Date.now()};
        if(body.bot){ g.players.push({id:rnd(6),token:rnd(16),name:'Satashi',hand:[],bot:true}); this.start(g); }
        await this.save(g);
        return json({code:g.code,token:me.token,state:this.view(g,me.token)});
      }
      if(!g)throw new Error('Game not found. Check the code.');
      // TTL touch: hourly per isolate, so pre-TTL rooms get an alarm
      // on next touch without a storage read on every ~1s poll.
      if(Date.now()-(this._alarmCheck||0)>3600e3){ this._alarmCheck=Date.now(); await this.ensureAlarm(g); }
      if(url.pathname==='/join'){
        const name=String(body.name||'Player').slice(0,16);
        const existing=g.players.find(p=>p.name.toLowerCase()===name.toLowerCase()&&!p.bot);
        if(g.phase!=='lobby')throw new Error('That game has already started.');
        if(g.players.length>=g.maxPlayers)throw new Error('That game is full.');
        if(existing)throw new Error('That name is taken in this game.');
        const me={id:rnd(6),token:rnd(16),name,hand:[],bot:false};
        g.players.push(me);
        if(g.players.length>=g.maxPlayers)this.start(g);
        await this.save(g);
        return json({code:g.code,token:me.token,state:this.view(g,me.token)});
      }
      const me=g.players.find(p=>p.token===body.token);
      if(url.pathname==='/voice-ws'){
        if(req.headers.get('upgrade')!=='websocket')return json({error:'Expected a websocket.'},426);
        if(!me||me.bot)return json({error:'You are not in this game.'},403);
        const epoch=String(url.searchParams.get('epoch')||'').slice(0,40);
        const pair=new WebSocketPair();
        this.state.acceptWebSocket(pair[1]);
        pair[1].serializeAttachment({pid:me.id,epoch});
        const r=await this.handleVoice(g,me,{action:'join',epoch,
          muted:url.searchParams.get('muted')==='1',since:+url.searchParams.get('since')||0});
        try{ pair[1].send(JSON.stringify({kind:'members',members:r.members,msgs:r.msgs,seq:r.seq})); }catch(e){}
        return new Response(null,{status:101,webSocket:pair[0]});
      }
      if(url.pathname==='/voice'){
        if(!me||me.bot)return json({error:'You are not in this game.'},403);
        return json(await this.handleVoice(g,me,body));
      }
      if(url.pathname==='/ice'){
        if(!me||me.bot)return json({error:'You are not in this game.'},403);
        const servers=await this.iceServers();
        return json({iceServers:servers,
          relay:servers.some(x=>JSON.stringify(x.urls).includes('turn'))});
      }
      if(url.pathname==='/state'){
        const cur=g.players.find(p=>p.id===g.current);
        const v=await this.voiceState();
        if(this.voicePrune(v,g))await this.saveVoice(v);
        const vsig=this.voiceSig(v);
        if(g.phase==='play'&&cur&&cur.bot&&Date.now()>=(g.botAt||0)){ this.botMove(g); await this.save(g); }
        else if(body.v!==undefined&&+body.v===(g.version||0)&&body.vs===vsig)
          return json({unchanged:1,version:g.version||0,vsig});
        const st=this.view(g,body.token,this.voiceList(v,g)); st.vsig=vsig;
        return json({state:st});
      }
      if(url.pathname==='/action'){
        if(!me)throw new Error('You are not in this game.');
        const t=body.type;
        if(t==='start'){ if(g.phase!=='lobby')throw new Error('That game has already started.'); if(me.id!==g.host)throw new Error('Only the host can start.'); if(g.players.length<2)throw new Error('Wait for at least one more player.'); this.start(g); }
        else if(t==='rematch'){ if(g.phase!=='done')throw new Error('Finish this game first.'); this.start(g); }
        else if(t==='leave'){
          if(g.phase==='lobby'){ g.players=g.players.filter(p=>p.id!==me.id); if(g.host===me.id&&g.players[0])g.host=g.players[0].id; }
          else if(g.phase==='play'){ me.bot=true; me.name=me.name+' (bot)'; g.botAt=Date.now()+800; g.lastMove=`${me.name} left — the bot takes over.`; }
        }
        else if(g.phase!=='play')throw new Error('The game has not started yet.');
        else if(g.current!==me.id)throw new Error('It is not your turn yet.');
        else if(t==='play')this.play(g,me,+body.index,body.color);
        else if(t==='draw'){
          if(g.drew)throw new Error('You already drew. Play it or pass.');
          this.drawCards(g,me,1); g.drew=true;
          const drawn=me.hand[me.hand.length-1];
          if(!drawn||!playable(drawn,g.discard[g.discard.length-1],g.activeColor)){
            g.drew=false; g.lastMove=`${me.name} drew a card.`; g.current=this.nextId(g,1); g.botAt=Date.now()+1100;
          } else g.lastMove=`${me.name} drew a card.`;
        }
        else if(t==='pass'){ if(!g.drew)throw new Error('Draw a card first.'); g.drew=false; g.lastMove=`${me.name} passed.`; g.current=this.nextId(g,1); g.botAt=Date.now()+1100; }
        else throw new Error('Unknown move.');
        await this.save(g);
        const v=await this.voiceState();
        if(body.type==='leave'&&v.members[me.id]){
          delete v.members[me.id]; delete v.queues[me.id];
          this.voiceBroadcast(v,g,{kind:'peer-left',from:me.id},me.id);
          this.voiceBroadcast(v,g,{kind:'members',members:this.voiceList(v,g)},me.id);
          await this.saveVoice(v);
        }
        const st=this.view(g,body.token,this.voiceList(v,g)); st.vsig=this.voiceSig(v);
        return json({state:st});
      }
      return json({error:'Not found'},404);
    }catch(e){ return json({error:e.message},400); }
  }
}

export default {
  async fetch(req,env,ctx){
    const url=new URL(req.url);
    const asset=ASSETS[url.pathname], bin=BINASSETS[url.pathname];
    if(asset||bin){
      const [body,type,etagv]=asset||bin; const etag='"'+etagv+'"';
      const cc=url.pathname==='/sw.js'?'no-cache':'public, max-age=31536000, immutable';
      if(req.headers.get('if-none-match')===etag)return new Response(null,{status:304,headers:{etag,'cache-control':cc}});
      const cache=caches.default, key=new Request(url.origin+url.pathname+'?v='+etagv);
      const hit=await cache.match(key); if(hit)return hit;
      let bytes=body;
      if(bin){const raw=atob(body);bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)}
      const r=new Response(bytes,{headers:{'content-type':type,etag,'cache-control':cc}});
      if(ctx&&url.pathname!=='/sw.js')ctx.waitUntil(cache.put(key,r.clone()));
      return r;
    }
    if(url.pathname==='/api/health')return json({ok:true,service:'stash',version:VER,voice:1,time:Date.now()});
    if(url.pathname.startsWith('/api/')){
      let body={};
      if(req.method==='POST'){ body=await req.clone().json().catch(()=>({})); }
      let code=String(body.code||url.searchParams.get('code')||'').toUpperCase();
      if(url.pathname==='/api/create'){
        for(let i=0;i<6;i++){
          code=code5();
          const stub=env.ROOM.get(env.ROOM.idFromName(code));
          const r=await stub.fetch('https://room/create',{method:'POST',body:JSON.stringify({...body,code})});
          if(r.ok)return r;
        }
        return json({error:'Could not start a game. Try again.'},500);
      }
      if(!/^[A-Z0-9]{4,8}$/.test(code))return json({error:'Game not found. Check the code.'},404);
      const stub=env.ROOM.get(env.ROOM.idFromName(code));
      const inner=url.pathname.replace('/api','');
      if(inner==='/voice-ws')
        return stub.fetch(new Request('https://room/voice-ws?'+url.searchParams.toString(),
          {headers:req.headers}));
      if(req.method==='POST')return stub.fetch('https://room'+inner,{method:'POST',body:JSON.stringify({...body,code})});
      return stub.fetch('https://room'+inner+'?'+url.searchParams.toString());
    }
    let html=HTML;
    const m=url.pathname.match(/^\/g\/([A-Za-z0-9]+)/);
    if(m)html=html.replace('Stash — join my game',`Stash — join game ${m[1].toUpperCase()}`)
                 .replace('og:url" content="https://stash.reold.top/"',`og:url" content="https://stash.reold.top/g/${m[1].toUpperCase()}"`);
    return new Response(html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
  }
};
