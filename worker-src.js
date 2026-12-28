// Stash — Cloudflare Worker + Durable Object room server.
// HTML is injected at build time (build.py replaces __HTML__).
const HTML = __HTML__;
const THREE_JS = __THREE__;
const OG_B64 = __OG__;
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
  constructor(state){ this.state=state; }
  async load(){ return await this.state.storage.get('g'); }
  async save(g){ g.version=(g.version||0)+1; g.updated=Date.now(); await this.state.storage.put('g',g); }
  view(g,token){
    const me=g.players.find(p=>p.token===token);
    return { code:g.code, phase:g.phase, maxPlayers:g.maxPlayers, host:g.host,
      players:g.players.map(p=>({id:p.id,name:p.name,bot:!!p.bot,count:p.hand.length})),
      you: me?{id:me.id,name:me.name,hand:me.hand}:null,
      current:g.current, direction:g.direction, top:g.discard[g.discard.length-1]||null,
      activeColor:g.activeColor, deckCount:g.deck.length, drewThisTurn:!!g.drew,
      winner:g.winner||null, lastMove:g.lastMove||'', version:g.version||0, topSeq:g.topSeq||0 };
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
      if(url.pathname==='/state'){
        const cur=g.players.find(p=>p.id===g.current);
        if(g.phase==='play'&&cur&&cur.bot&&Date.now()>=(g.botAt||0)){ this.botMove(g); await this.save(g); }
        return json({state:this.view(g,body.token)});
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
        return json({state:this.view(g,body.token)});
      }
      return json({error:'Not found'},404);
    }catch(e){ return json({error:e.message},400); }
  }
}

export default {
  async fetch(req,env){
    const url=new URL(req.url);
    const etag='"'+VER+'"';
    if(req.headers.get('if-none-match')===etag&&(url.pathname==='/'||url.pathname.startsWith('/g/')||url.pathname==='/og.png'||url.pathname==='/three.js'))
      return new Response(null,{status:304,headers:{etag,'cache-control':url.pathname==='/'||url.pathname.startsWith('/g/')?'no-store':'public, max-age=31536000, immutable'}});
    if(url.pathname==='/og.png'){const bin=atob(OG_B64);const bytes=new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
      return new Response(bytes,{headers:{'content-type':'image/png',etag,'cache-control':'public, max-age=31536000, immutable'}})}
    if(url.pathname==='/three.js')return new Response(THREE_JS,{headers:{'content-type':'text/javascript; charset=utf-8',etag,'cache-control':'public, max-age=31536000, immutable'}});
    if(url.pathname==='/api/health')return json({ok:true,service:'stash',version:VER,time:Date.now()});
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
      if(req.method==='POST')return stub.fetch('https://room'+inner,{method:'POST',body:JSON.stringify({...body,code})});
      return stub.fetch('https://room'+inner+'?'+url.searchParams.toString());
    }
    // SPA + share links: / and /g/CODE both serve the app (client reads the code)
    let html=HTML;
    const m=url.pathname.match(/^\/g\/([A-Za-z0-9]+)/);
    if(m)html=html.replace('Stash — join my game',`Stash — join game ${m[1].toUpperCase()}`)
                 .replace('og:url" content="https://stash.reold.top/"',`og:url" content="https://stash.reold.top/g/${m[1].toUpperCase()}"`);
    return new Response(html,{headers:{'content-type':'text/html; charset=utf-8',etag,'cache-control':'no-store'}});
  }
};
