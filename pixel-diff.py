#!/usr/bin/env python3
"""pixel-diff — pixelmatch-style frame diff for animation strips (borrowed idea, own code).
usage: pixel-diff.py a.png b.png [threshold]  -> % changed pixels, mean delta, changed bbox
       pixel-diff.py --strip dir/prefix  -> consecutive diffs prefix-0.png, prefix-1.png, ..."""
import sys,glob
from PIL import Image
def diff(a,b,th=24):
 A=Image.open(a).convert('RGB');B=Image.open(b).convert('RGB')
 if A.size!=B.size:B=B.resize(A.size)
 pa,pb=list(A.getdata()),list(B.getdata());w,h=A.size
 changed=0;total=0;minx,miny,maxx,maxy=w,h,-1,-1
 for i,(x,y) in enumerate(zip(pa,pb)):
  d=max(abs(x[0]-y[0]),abs(x[1]-y[1]),abs(x[2]-y[2]));total+=d
  if d>th:
   changed+=1;px,py=i%w,i//w
   minx,miny=min(minx,px),min(miny,py);maxx,maxy=max(maxx,px),max(maxy,py)
 return {'pctChanged':round(100*changed/len(pa),2),'meanDelta':round(total/len(pa),2),
  'bbox':[minx,miny,maxx,maxy] if maxx>=0 else None}
if __name__=='__main__':
 if sys.argv[1]=='--strip':
  files=sorted(glob.glob(sys.argv[2]+'-*.png'))
  for a,b in zip(files,files[1:]):print(a.split('/')[-1],'->',b.split('/')[-1],diff(a,b))
 else:print(diff(sys.argv[1],sys.argv[2],int(sys.argv[3]) if len(sys.argv)>3 else 24))
