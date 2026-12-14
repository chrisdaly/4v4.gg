import os
import json, statistics as st, math, sys
import os as _os_code; CODE = _os_code.path.dirname(_os_code.path.abspath(__file__))
M=sys.argv[1]
d=json.load(open(f'out/{M}.json')); mk=json.load(open(f'out/mock-{M}.json'))
x0,x1,y0,y1=mk['bounds']
ins=json.load(open(os.environ.get('STORY_OUT') or f'out/insights-{M}.json'))
sp={s['name']:s for s in ins['spawns']}
team={p['name']:p['team'] for p in ins['players']}
def norm(x,y):
    C=json.load(open(f'out/cal-{M}.json')); return C['kx']*x+C['bx'], C['ky']*y+C['by']
W=30000
dur=d['duration']
track={}
for p in d['players']:
    n=p['name'].split('#')[0]; pts=d['pts'].get(str(p['id']),[])
    home=sp[n]; out=[]
    for w in range(0, dur, W):
        win=[norm(x,y) for t,x,y in pts if w<=t<w+W]
        away=[q for q in win if math.hypot(q[0]-home['x'],q[1]-home['y'])>0.18]
        if len(win)>=5 and len(away)>=0.5*len(win):
            out.append([round(st.median(q[0] for q in away),3), round(st.median(q[1] for q in away),3)])
        else:
            out.append(None)  # at home / quiet
    track[n]=out
json.dump(track,open(f'out/track-{M}.json','w'))
def mm(i): s=i*30; return f"{s//60}:{s%60:02d}"
for n,tr in track.items():
    line=[]
    for i,q in enumerate(tr):
        if not q: continue
        en=min((s for s in sp.values() if s['team']!=team[n]), key=lambda s: math.hypot(s['x']-q[0],s['y']-q[1]))
        dist=math.hypot(en['x']-q[0],en['y']-q[1])
        tag=f"@{en['name']}" if dist<0.2 else f"({q[0]:.2f},{q[1]:.2f})"
        line.append(f"{mm(i)}{tag}")
    print(team[n], n, ' '.join(line))
