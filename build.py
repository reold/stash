import json,pathlib
d=pathlib.Path.home()/'workspace/stash-revamp'
html=(d/'index.html').read_text()
src=(d/'worker-src.js').read_text()
(d/'worker.js').write_text(src.replace('__HTML__',json.dumps(html)))
print('worker.js', (d/'worker.js').stat().st_size)
