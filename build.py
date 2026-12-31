import json,pathlib,base64,hashlib,re
d=pathlib.Path.home()/'workspace/stash-revamp'
html=(d/'index.html').read_text(); three=(d/'three.js').read_text(); src=(d/'worker-src.js').read_text()
og=(d/'og.png').read_bytes(); font=(d/'fredoka.woff2').read_bytes(); fav=(d/'favicon.svg').read_bytes()
sfx={p.stem:p.read_bytes() for p in sorted((d/'sfx').glob('*.m4a'))}
H=lambda b:hashlib.sha256(b if isinstance(b,bytes) else b.encode()).hexdigest()[:12]
fontver,threever,ogver,favver=H(font),H(three),H(og),H(fav)
sfxver=H(b''.join(sfx[k] for k in sorted(sfx)))
# extract css (2nd style)
styles=list(re.finditer(r'<style[^>]*>(.*?)</style>',html,re.S)); assert len(styles)==2
css=styles[1].group(1)
css=re.sub(r'url\(data:font/woff2;base64,[^)]+\)',f'url(/fredoka.woff2?v={fontver})',css)
cssver=H(css)
# extract app script (classic, contains ICONS) and scene module
scripts=list(re.finditer(r'<script>(.*?)</script>',html,re.S))
app=[s for s in scripts if 'const ICONS' in s.group(1)][0]
appjs=app.group(1).replace('__SFXVER__',sfxver); appver=H(appjs)
scene_m=re.search(r'<script type="module">(.*?)</script>',html,re.S); scene=scene_m.group(1); scenever=H(scene)
# shell
shell=html[:styles[1].start()]+f'<link rel="preload" href="/fredoka.woff2?v={fontver}" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/app.css?v={cssver}"><link rel="preload" href="/app.js?v={appver}" as="script"><link rel="modulepreload" href="/scene.js?v={scenever}"><link rel="modulepreload" href="/three.js?v={threever}"><link rel="manifest" href="/manifest.webmanifest">'+html[styles[1].end():]
shell=re.sub(r'href="data:image/svg\+xml,[^"]+"',f'href="/favicon.svg?v={favver}"',shell)
shell=shell.replace(app.group(0),f'<script src="/app.js?v={appver}"></script>')
shell=shell.replace(scene_m.group(0),f'<script type="module" src="/scene.js?v={scenever}"></script>')
shell=shell.replace('/three.js?v=__VER__',f'/three.js?v={threever}').replace('/og.png?v=__VER__',f'/og.png?v={ogver}')
assert '__VER__' not in shell and 'data:font' not in shell
ver=H(shell+cssver+appver+scenever+threever+H(src))
precache=['/',f'/app.css?v={cssver}',f'/app.js?v={appver}',f'/scene.js?v={scenever}',f'/three.js?v={threever}',f'/fredoka.woff2?v={fontver}',f'/favicon.svg?v={favver}','/manifest.webmanifest']+[f'/sfx/{k}.m4a?v={sfxver}' for k in sorted(sfx)]
sw=f"""const C='stash-{ver}',P={json.dumps(precache)};
addEventListener('install',e=>{{e.waitUntil(caches.open(C).then(c=>c.addAll(P)).then(()=>skipWaiting()))}});
addEventListener('activate',e=>{{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>clients.claim()))}});
addEventListener('fetch',e=>{{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/'))return;
 if(e.request.mode==='navigate'){{e.respondWith(fetch(e.request).then(r=>{{const c=r.clone();caches.open(C).then(x=>x.put('/',c));return r}}).catch(()=>caches.match('/')));return}}
 e.respondWith(caches.match(e.request).then(m=>m||fetch(e.request).then(r=>{{if(r.ok){{const c=r.clone();caches.open(C).then(x=>x.put(e.request,c))}}return r}})))}});"""
manifest=json.dumps({"name":"Stash","short_name":"Stash","start_url":"/","display":"standalone","background_color":"#04120f","theme_color":"#04120f","icons":[{"src":f"/favicon.svg?v={favver}","sizes":"any","type":"image/svg+xml"}]})
assets={
 '/app.css':[css,'text/css; charset=utf-8',cssver],
 '/app.js':[appjs,'text/javascript; charset=utf-8',appver],
 '/scene.js':[scene,'text/javascript; charset=utf-8',scenever],
 '/three.js':[three,'text/javascript; charset=utf-8',threever],
 '/sw.js':[sw,'text/javascript; charset=utf-8',ver],
 '/manifest.webmanifest':[manifest,'application/manifest+json',H(manifest)],
 '/favicon.svg':[fav.decode(),'image/svg+xml',favver],
}
binassets={'/og.png':[base64.b64encode(og).decode(),'image/png',ogver],
 '/fredoka.woff2':[base64.b64encode(font).decode(),'font/woff2',fontver]}
for k,v in sfx.items(): binassets[f'/sfx/{k}.m4a']=[base64.b64encode(v).decode(),'audio/mp4',sfxver]
out=src.replace('__HTML__',json.dumps(shell)).replace('__ASSETS__',json.dumps(assets)).replace('__BINASSETS__',json.dumps(binassets)).replace('__VER__',ver)
(d/'worker.js').write_text(out)
print('shell',len(shell),'css',len(css),'app',len(appjs),'scene',len(scene),'worker',(d/'worker.js').stat().st_size,'ver',ver)
print('vers css/app/scene/three/font/sfx',cssver,appver,scenever,threever,fontver,sfxver)
