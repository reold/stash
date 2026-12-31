import pathlib, re
p = pathlib.Path.home()/'workspace/stash-revamp/index.html'
s = p.read_text()

css = r'''/* interactive tutorial: teach by doing on a mini table, real card art, WAAPI physics */
.tutStage{height:min(54dvh,348px);min-height:300px;position:relative;overflow:hidden;border-radius:26px;margin:10px 0 4px;
 background:radial-gradient(120% 90% at 50% 38%,#1d7a52 0%,#145c3e 52%,#0a3a28 78%,#06231a 100%);
 border:6px solid #5a3418;box-shadow:inset 0 0 0 2px rgba(255,201,77,.55),inset 0 -34px 54px rgba(0,0,0,.5),inset 0 24px 40px rgba(255,255,255,.07),0 18px 40px rgba(0,0,0,.45)}
.tutStage:before{content:"";position:absolute;left:7%;right:7%;top:16%;bottom:9%;border:2px solid rgba(255,231,170,.28);border-radius:50%}
.tutStage:after{content:"STASH";position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);font-weight:950;letter-spacing:.34em;font-size:15px;color:rgba(255,255,255,.10)}
.tutPrompt{min-height:30px;text-align:center;font-size:clamp(19px,5.4vw,24px);font-weight:950;margin:2px 0 0;color:#fff7e0}
.tutPrompt b{color:var(--gold)}
.tutSub{min-height:20px;text-align:center;font-size:13.5px;font-weight:750;color:var(--muted);margin:0}
.tutWrap{position:absolute;width:70px;height:110px;margin:-55px 0 0 -35px;z-index:5;perspective:700px}
.tutWrap .card{width:70px;height:110px;margin:0;border-width:4px;border-radius:11px;box-shadow:0 16px 26px rgba(0,0,0,.5)}
.tutWrap.small{width:46px;height:72px;margin:-36px 0 0 -23px}
.tutWrap.small .card{width:46px;height:72px;border-width:3px;border-radius:8px}
.tutWrap.deck{cursor:pointer}
.tutWrap .card.back .mid{font-size:15cqw}
.tutGlow{filter:drop-shadow(0 0 14px rgba(255,209,102,.95))}
.tutGlow .card{outline:3px solid #ffd166;outline-offset:2px}
.tutDim{filter:brightness(.62) saturate(.55)}
.tutPlaque{position:absolute;left:50%;top:12px;transform:translateX(-50%);z-index:8;display:flex;gap:8px;align-items:center;
 background:rgba(4,20,15,.82);border:1.5px solid rgba(255,201,77,.55);border-radius:999px;padding:5px 14px 5px 6px;font-weight:950;font-size:14px;color:#fff7e0;transition:opacity .35s,filter .35s}
.tutPlaque i{width:24px;height:24px;border-radius:8px;background:#3e8ef7;display:grid;place-items:center;font-style:normal;color:#fff}
.tutPlaque.dim{opacity:.45;filter:grayscale(.8)}
.tutTap{position:absolute;z-index:9;width:44px;height:44px;margin:-22px;border-radius:50%;border:3px solid #ffd166;pointer-events:none;
 animation:tutTap 1.15s ease-out infinite}
.tutTap:after{content:"";position:absolute;left:50%;top:50%;width:12px;height:12px;margin:-6px;border-radius:50%;background:#ffd166}
@keyframes tutTap{0%{transform:scale(.45);opacity:1}70%{transform:scale(1.25);opacity:0}100%{transform:scale(1.25);opacity:0}}
.tutPop{position:absolute;left:50%;top:38%;z-index:12;transform:translate(-50%,-50%);font-size:34px;font-weight:950;color:#ffe9b8;
 text-shadow:0 3px 0 rgba(0,0,0,.5),0 0 26px rgba(255,201,77,.85);pointer-events:none;white-space:nowrap}
.tutWave{position:absolute;left:50%;top:44%;width:90px;height:90px;margin:-45px;border-radius:50%;z-index:3;pointer-events:none;border:7px solid var(--wc,#3e8ef7)}
.tutColors{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);z-index:12;display:flex;gap:12px}
.tutColors button{width:56px;height:56px;border-radius:50%;border:4px solid #fff;box-shadow:0 10px 22px rgba(0,0,0,.5);cursor:pointer}
.tutDir{position:absolute;right:14px;top:52px;z-index:8;width:46px;height:46px;border-radius:50%;display:grid;place-items:center;
 background:rgba(4,20,15,.8);border:1.5px solid rgba(255,201,77,.55);color:#ffd166}
.tutDir svg{width:28px;height:28px;fill:currentColor}
.tutDots{display:flex;gap:8px;justify-content:center;margin:8px 0}
.tutDots i{width:9px;height:9px;border-radius:50%;background:rgba(255,255,255,.25);transition:transform .25s,background .25s}
.tutDots i.on{background:var(--gold);transform:scale(1.35)}
.tutNav{display:flex;gap:10px}.tutNav .btn{flex:1;min-height:56px}
.tutNav .btn:disabled{opacity:.45}
@media(prefers-reduced-motion:reduce){.tutTap{animation:none;opacity:.7}}
'''
s = re.sub(r'/\* interactive tutorial \*/.*?/\* sheet/toast \*/', css + '/* sheet/toast */', s, flags=re.S)
assert '.tutPlaque' in s

js = r'''$('#helpBtn').onclick=()=>{
 // Teach by doing: one mechanic per scene, player taps the real card.
 // Motion: anticipation dip -> arc with rotateY -> squash land -> shadow/ring follow-through.
 const RED=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const scenes=[
  {prompt:'Tap a card that <b>matches</b>',sub:'Same colour, number or symbol as the pile.',
   pile:{c:'red',k:'num',v:5},hand:[{c:'blue',k:'num',v:2},{c:'red',k:'num',v:7},{c:'green',k:'num',v:9}],ok:1,
   wrong:'Needs <b>red</b> or <b>5</b> — try again',done:'Matched!'},
  {prompt:'No match? Tap the <b>deck</b>',sub:'Draw one card. Play it if it fits.',
   pile:{c:'yellow',k:'num',v:8},hand:[{c:'blue',k:'num',v:2},{c:'green',k:'num',v:3},{c:'red',k:'num',v:9}],ok:-1,draw:{c:'yellow',k:'num',v:4},
   wrong:'Nothing fits — tap the deck',done:'Now it fits!'},
  {prompt:'Play <b>+2</b> on Satashi',sub:'Next player draws 2 and misses a turn.',
   pile:{c:'blue',k:'num',v:2},hand:[{c:'red',k:'num',v:7},{c:'blue',k:'plus2'},{c:'green',k:'num',v:9}],ok:1,
   wrong:'Match <b>blue</b> or <b>2</b>',done:'Draw 2!'},
  {prompt:'Play <b>Skip</b>',sub:'Satashi misses a turn. Then reverse it.',
   pile:{c:'green',k:'num',v:3},hand:[{c:'red',k:'num',v:7},{c:'green',k:'skip'},{c:'yellow',k:'num',v:9}],ok:1,
   wrong:'Match <b>green</b> or <b>3</b>',done:'Skipped!',phase2:{prompt:'Now play <b>Reverse</b>',sub:'Direction flips. With 2 players it also skips.',
   card:{c:'green',k:'rev'},done:'Reversed!'}},
  {prompt:'<b>Wild</b> plays on anything',sub:'You pick the next colour.',
   pile:{c:'yellow',k:'num',v:8},hand:[{c:'red',k:'num',v:2},{c:null,k:'wild'},{c:'blue',k:'num',v:9}],ok:1,
   wrong:'Only the <b>Wild</b> fits here',done:'You pick the colour!'}];
 let i=0,timers=[];
 const later=(fn,ms)=>timers.push(setTimeout(fn,RED?Math.min(ms,200):ms));
 const clearTimers=()=>{timers.forEach(clearTimeout);timers=[]};
 function wrap(card,x,y,rot,cls=''){const w=document.createElement('div');w.className='tutWrap '+cls;
  w.style.left=x+'%';w.style.top=y+'%';w.style.transform=`rotate(${rot}deg)`;
  w.append(card?domCard(card):(()=>{const d=document.createElement('div');d.className='card back';d.innerHTML='<span class="mid">STASH</span>';return d})());
  return w}
 function fly(el,tx,ty,rot,dur,done){ // tx,ty in stage %
  const st=el.parentElement,sr=st.getBoundingClientRect(),r=el.getBoundingClientRect();
  const dx=(tx/100*sr.width)-(r.left-sr.left+r.width/2),dy=(ty/100*sr.height)-(r.top-sr.top+r.height/2);
  el.style.zIndex=20;const base=el.style.transform||'';
  const a=el.animate([
   {transform:`${base} translate(0,0) rotate(0deg) scale(1)`,offset:0},
   {transform:`${base} translate(${-dx*.04}px,14px) rotate(-4deg) scale(.95,1.03)`,offset:.16}, // anticipation
   {transform:`${base} translate(${dx*.45}px,${dy*.45-64}px) rotateY(38deg) rotate(9deg) scale(1.14)`,offset:.52,easing:'cubic-bezier(.22,1,.36,1)'},
   {transform:`${base} translate(${dx}px,${dy}px) rotateY(0deg) rotate(${rot}deg) scale(1.07,.9)`,offset:.86}, // squash land
   {transform:`${base} translate(${dx}px,${dy-5}px) rotate(${rot}deg) scale(.98,1.03)`,offset:.94},
   {transform:`${base} translate(${dx}px,${dy}px) rotate(${rot}deg) scale(1)`,offset:1}],
   {duration:RED?180:dur,easing:'cubic-bezier(.3,.7,.3,1)',fill:'forwards'});
  a.onfinish=()=>done&&done();return a}
 function pop(stage,txt,color){const d=document.createElement('div');d.className='tutPop';d.textContent=txt;
  if(color)d.style.color=color;stage.append(d);
  d.animate([{transform:'translate(-50%,-50%) scale(.4) rotate(-6deg)',opacity:0},
   {transform:'translate(-50%,-50%) scale(1.22) rotate(2deg)',opacity:1,offset:.45},
   {transform:'translate(-50%,-58%) scale(1) rotate(0deg)',opacity:1,offset:.75},
   {transform:'translate(-50%,-78%) scale(.96)',opacity:0}],{duration:RED?300:1050,easing:'cubic-bezier(.2,1.4,.35,1)',fill:'forwards'});
  later(()=>d.remove(),1100)}
 function ring(stage,x,y,color){const d=document.createElement('div');d.className='tutWave';
  d.style.left=x+'%';d.style.top=y+'%';d.style.setProperty('--wc',color);stage.append(d);
  d.animate([{transform:'scale(.35)',opacity:.95},{transform:'scale(3.4)',opacity:0}],
   {duration:RED?250:780,easing:'cubic-bezier(.16,.8,.3,1)',fill:'forwards'});later(()=>d.remove(),820)}
 function shake(el){el.animate([{transform:el.style.transform+' translateX(0)'},
   {transform:el.style.transform+' translateX(-9px) rotate(-3deg)'},
   {transform:el.style.transform+' translateX(8px) rotate(3deg)'},
   {transform:el.style.transform+' translateX(-5px)'},
   {transform:el.style.transform+' translateX(0)'}],{duration:340,easing:'ease-out'})}
 function bob(el,delay=0){if(RED)return;el.animate([
   {transform:el.style.transform+' translateY(0)'},
   {transform:el.style.transform+' translateY(-13px)'}],
   {duration:760,delay,direction:'alternate',iterations:Infinity,easing:'cubic-bezier(.37,0,.63,1)'})}
 function draw(){clearTimers();const sc=scenes[i];let busy=false,phase=1;
  sheet(`<h2>How to play</h2><p class="tutPrompt" id="tutPrompt">${sc.prompt}</p><p class="tutSub" id="tutSub">${sc.sub}</p>
   <div class="tutStage" id="tutStage"></div>
   <div class="tutDots">${scenes.map((_,j)=>`<i class="${j===i?'on':''}"></i>`).join('')}</div>
   <div class="tutNav"><button class="btn ghost" id="tutBack" ${i===0?'disabled':''}>Back</button>
   <button class="btn ghost" id="tutSkip">${i===scenes.length-1?'Close':'Skip'}</button></div>`);
  const stage=$('#tutStage'),prompt=$('#tutPrompt'),sub=$('#tutSub');
  const plaque=document.createElement('div');plaque.className='tutPlaque';
  plaque.innerHTML='<i>S</i>Satashi · <span id="tutCount">5</span>';stage.append(plaque);
  // opponent backs fan in with stagger
  for(let k=0;k<5;k++){const b=wrap(null,38+k*6,17,(k-2)*7,'small');b.style.zIndex=2;stage.append(b);
   b.animate([{transform:`translateY(-46px) rotate(${(k-2)*16}deg)`,opacity:0},
    {transform:`translateY(0) rotate(${(k-2)*7}deg)`,opacity:1}],
    {duration:RED?150:520,delay:RED?0:k*70,easing:'cubic-bezier(.2,1.35,.35,1)',fill:'backwards'})}
  if(i===3){const dir=document.createElement('div');dir.className='tutDir';dir.id='tutDir';dir.innerHTML=ic('swap_horiz');stage.append(dir)}
  // deck stack + pile
  const deckEls=[];
  for(let k=0;k<3;k++){const d=wrap(null,27-k*.7,44-k*1.2,-4+k*2,'deck');d.style.zIndex=3+k;stage.append(d);deckEls.push(d)}
  const deck=deckEls[2];
  const pile=wrap(sc.pile,64,44,5);pile.style.zIndex=6;stage.append(pile);
  pile.animate([{transform:'rotate(24deg) translateY(-38px) scale(1.12)',opacity:0},
   {transform:'rotate(5deg) translateY(0) scale(1)',opacity:1}],
   {duration:RED?150:560,easing:'cubic-bezier(.2,1.3,.35,1)',fill:'backwards'});
  const tap=document.createElement('div');tap.className='tutTap';stage.append(tap);
  const handEls=sc.hand.map((c,k)=>{const el=wrap(c,29+k*21,82,(k-1)*8);el.style.zIndex=10+k;stage.append(el);
   el.animate([{transform:`translateY(90px) rotate(${(k-1)*22}deg)`,opacity:0},
    {transform:`translateY(0) rotate(${(k-1)*8}deg)`,opacity:1}],
    {duration:RED?150:600,delay:RED?0:160+k*110,easing:'cubic-bezier(.2,1.35,.35,1)',fill:'backwards'});
   return el});
  const setTap=(x,y)=>{tap.style.left=x+'%';tap.style.top=y+'%';tap.style.display=''};
  const glowOnly=idx=>handEls.forEach((el,k)=>{el.classList.toggle('tutGlow',k===idx);
   el.classList.toggle('tutDim',idx>=0&&k!==idx)});
  if(sc.ok>=0){glowOnly(sc.ok);bob(handEls[sc.ok],700);setTap(29+sc.ok*21,82)}
  else{glowOnly(-1);handEls.forEach(el=>el.classList.add('tutDim'));deck.classList.add('tutGlow');bob(deck,700);setTap(27,44)}
  const finish=txt=>{pop(stage,txt);ring(stage,64,44,'#ffd166');sfx('confirm');haptic('play');
   if(i<scenes.length-1)later(()=>{i++;draw()},1250);
   else{prompt.innerHTML='Empty your hand to <b>win</b>';sub.textContent='That is the whole game. Go beat Satashi.';
    const nav=$('.tutNav');nav.innerHTML='<button class="btn" id="tutPlay">Play Satashi</button>';
    $('#tutPlay').onclick=()=>{closeSheet();$('#botBtn').click()}}};
  const playCard=(el,card,after)=>{busy=true;tap.style.display='none';
   el.classList.remove('tutGlow','tutDim');el.getAnimations().forEach(a=>a.cancel());
   sfx('play');haptic('play');
   fly(el,64,44,(Math.random()*14-7),660,()=>{el.style.zIndex=7;after&&after()})};
  handEls.forEach((el,k)=>{el.onclick=()=>{if(busy)return;
   if(k!==sc.ok||phase!==1){shake(el);sfx('error');haptic('tap');prompt.innerHTML=sc.wrong;return}
   playCard(el,sc.hand[k],()=>{
    if(i===2){sting('+2');pop(stage,'Draw 2!');ring(stage,64,44,'#3e8ef7');
     [0,1].forEach(n=>later(()=>{const b=wrap(null,27,44,-4,'small');b.style.zIndex=18;stage.append(b);
      sfx('deal');fly(b,44+n*7,17,(n-1)*7,620,()=>{$('#tutCount').textContent=5+n+1;b.remove();
       const nb=wrap(null,56+n*6,17,(3+n)*7-14,'small');nb.style.zIndex=2;stage.append(nb)})},n*240));
     later(()=>finish('Satashi draws 2'),1250)}
    else if(i===3&&phase===1){plaque.classList.add('dim');pop(stage,'Skipped!');ring(stage,64,44,'#30a46c');sting('skip');
     later(()=>{phase=2;busy=false;plaque.classList.remove('dim');
      prompt.innerHTML=sc.phase2.prompt;sub.textContent=sc.phase2.sub;
      const rev=wrap(sc.phase2.card,50,82,0);rev.style.zIndex=12;rev.classList.add('tutGlow');stage.append(rev);
      rev.animate([{transform:'translateY(90px) rotate(-18deg)',opacity:0},{transform:'translateY(0) rotate(0deg)',opacity:1}],
       {duration:RED?150:560,easing:'cubic-bezier(.2,1.35,.35,1)',fill:'backwards'});
      bob(rev,600);setTap(50,82);
      rev.onclick=()=>{if(busy)return;playCard(rev,sc.phase2.card,()=>{
       const dir=$('#tutDir');if(dir)dir.animate([{transform:'rotate(0) scale(1)'},
        {transform:'rotate(180deg) scale(1.3)'},{transform:'rotate(360deg) scaleX(-1)'}],
        {duration:RED?200:700,easing:'cubic-bezier(.2,1.4,.35,1)',fill:'forwards'});
       finish(sc.phase2.done)})}},1150)}
    else if(i===4){pop(stage,'Pick a colour');
     const row=document.createElement('div');row.className='tutColors';stage.append(row);
     Object.keys(COLORS).forEach((c,n)=>{const b=document.createElement('button');
      b.style.background=COLORS[c];b.setAttribute('aria-label',c);row.append(b);
      b.animate([{transform:'translateY(46px) scale(.4)',opacity:0},
       {transform:'translateY(-8px) scale(1.18)',opacity:1,offset:.65},
       {transform:'translateY(0) scale(1)',opacity:1}],
       {duration:RED?150:520,delay:RED?0:n*80,easing:'cubic-bezier(.2,1.5,.35,1)',fill:'backwards'});
      b.onclick=()=>{row.remove();ring(stage,64,44,COLORS[c]);ring(stage,50,52,COLORS[c]);
       prompt.innerHTML=`<b style="color:${COLORS[c]}">${c[0].toUpperCase()+c.slice(1)}</b> is next`;
       finish('Wild!')}})}
    else finish(sc.done)})}});
  deck.onclick=()=>{if(busy||sc.ok>=0)return;busy=true;tap.style.display='none';
   deck.classList.remove('tutGlow');deck.getAnimations().forEach(a=>a.cancel());sfx('draw');haptic('tap');
   const flyer=wrap(null,27,44,-4);flyer.style.zIndex=20;stage.append(flyer);
   fly(flyer,50,82,0,640,()=>{});
   later(()=>{flyer.firstChild.replaceWith(domCard(sc.draw));
    flyer.animate([{transform:'rotateY(88deg) scale(1.1)'},{transform:'rotateY(0deg) scale(1)'}],
     {duration:RED?120:300,easing:'cubic-bezier(.2,1.3,.35,1)'})},300);
   later(()=>{busy=false;sc.ok=3;handEls.push(flyer);flyer.classList.add('tutGlow');bob(flyer);
    prompt.innerHTML='Now play the <b>yellow 4</b>';setTap(50,82);
    flyer.onclick=()=>{if(busy)return;playCard(flyer,sc.draw,()=>finish(sc.done))}},700)};
  const bk=$('#tutBack');if(bk)bk.onclick=()=>{i=Math.max(0,i-1);draw()};
  $('#tutSkip').onclick=()=>{clearTimers();closeSheet()};
  window.__tut={go:n=>{i=Math.max(0,Math.min(scenes.length-1,n));draw()},
   auto:()=>{const t=sc.ok>=0?handEls[sc.ok]:deck;t&&t.click()}};
 }
 draw()};
'''
start = s.index("$('#helpBtn').onclick=()=>{")
end = s.index("$('#cancelBtn').innerHTML", start)
s = s[:start] + js + s[end:]

# demo hooks: tutN / tutauto
s = s.replace("if(kind==='help')setTimeout(()=>$('#helpBtn').click(),500);",
 "if(kind==='help'||kind.startsWith('tut'))setTimeout(()=>{$('#helpBtn').click();"
 "const n=parseInt(kind.slice(3));if(!isNaN(n)&&window.__tut)window.__tut.go(n);"
 "if(kind==='tutauto')setTimeout(()=>window.__tut&&window.__tut.auto(),1100)},500);")
assert '__tut' in s and 'tutPlaque' in s
p.write_text(s)
print('patched', len(s))
