# Fill start positions for players who sent no worker order in the first 20s (startmines.mjs misses them):
# give each the free map start location nearest where they first clicked.
import json, math, sys, os
M = sys.argv[1]
sm = json.load(open(f'out/startmines-{M}.json'))
d = json.load(open(f'out/{M}.json'))
md = f'out/mapdata-{M}.json'
if not os.path.exists(md): sys.exit(0)
starts = json.load(open(md)).get('starts') or []
C = json.load(open(f'out/cal-{M}.json'))
norm = lambda x, y: (C['kx'] * x + C['bx'], C['ky'] * y + C['by'])
raw = lambda nx, ny: [(nx - C['bx']) / C['kx'], (ny - C['by']) / C['ky']]
used = [norm(*v) for v in sm.values()]
free = [s for s in starts if all(math.dist(s, u) > 0.08 for u in used)]
for p in d['players']:
    n = p['name'].split('#')[0]
    if n in sm or not free: continue
    pts = d['pts'].get(str(p['id']), [])[:5]
    if not pts: continue
    q = norm(sum(x for _, x, _ in pts) / len(pts), sum(y for _, _, y in pts) / len(pts))
    s = min(free, key=lambda s: math.dist(s, q)); free.remove(s)
    sm[n] = raw(*s); print('filled start for', n)
json.dump(sm, open(f'out/startmines-{M}.json', 'w'))
