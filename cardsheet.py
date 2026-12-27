import pathlib,re
d=pathlib.Path(__file__).parent
html=(d/'index.html').read_text()
style=re.search(r'<style>(.*?)</style>',html,re.S).group(1)
icons=re.search(r'const ICONS=\{.*?\n\};',html,re.S).group(0)
funcs=re.search(r"const ic=.*?function backEl.*?return d\}",html,re.S).group(0)
# strip $ helpers dependency: funcs includes const $ etc, fine
sheet=f"""<!doctype html><meta charset=utf-8><style>{style}
body{{padding:24px}} .sheetgrid{{display:flex;flex-wrap:wrap;gap:28px 22px}} figure{{margin:0;text-align:center}} figcaption{{color:#cdd6f4;font:600 13px system-ui;margin-top:8px}}
</style><div class=sheetgrid id=g></div><script>{icons}\n{funcs}
const items=[['red 0',{{c:'red',k:'num',v:0}}],['red 6',{{c:'red',k:'num',v:6}}],['blue 9',{{c:'blue',k:'num',v:9}}],['green 7',{{c:'green',k:'num',v:7}}],['yellow 2',{{c:'yellow',k:'num',v:2}}],
['red reverse',{{c:'red',k:'rev'}}],['blue reverse',{{c:'blue',k:'rev'}}],['green skip',{{c:'green',k:'skip'}}],['yellow skip',{{c:'yellow',k:'skip'}}],
['red +2',{{c:'red',k:'plus2'}}],['yellow +2',{{c:'yellow',k:'plus2'}}],['wild',{{c:null,k:'wild'}}],['+4',{{c:null,k:'plus4'}}],['back',null],
['small rev',{{c:'blue',k:'rev'}},'small'],['mini back',null,'mini'],['hand-size +2',{{c:'green',k:'plus2'}},'handcard']];
for(const [label,c,cls] of items){{const f=document.createElement('figure');f.append(c?cardEl(c,cls||''):backEl(cls||''));const cap=document.createElement('figcaption');cap.textContent=label;f.append(cap);document.querySelector('#g').append(f)}}
</script>"""
pathlib.Path('/tmp/cardsheet.html').write_text(sheet)
print('/tmp/cardsheet.html')
