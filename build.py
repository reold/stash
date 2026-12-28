import json,pathlib,base64,hashlib
d=pathlib.Path.home()/'workspace/stash-revamp'
html=(d/'index.html').read_text()
three=(d/'three.js').read_text()
src=(d/'worker-src.js').read_text()
og=(d/'og.png').read_bytes()
ver=hashlib.sha256((html+three).encode()+og).hexdigest()[:12]
html=html.replace('__VER__',ver)
out=src.replace('__HTML__',json.dumps(html)).replace('__THREE__',json.dumps(three)).replace('__OG__',json.dumps(base64.b64encode(og).decode())).replace('__VER__',ver)
(d/'worker.js').write_text(out)
print('worker.js',(d/'worker.js').stat().st_size,'ver',ver)
