import os
import os as _os_code; CODE = _os_code.path.dirname(_os_code.path.abspath(__file__))
import json, math, sys
M = sys.argv[1]
d = json.load(open(f'out/{M}.json')); mk = json.load(open(f'out/mock-{M}.json'))
ins = json.load(open(os.environ.get('STORY_OUT') or f'out/insights-{M}.json'))
camps = [(c, x, y) for c, l in json.load(open(f'out/camps-{M}.json' if os.path.exists(f'out/camps-{M}.json') else os.path.join(CODE, 'camps.json'))).items() for x, y in l]
x0, x1, y0, y1 = mk['bounds']
C = json.load(open(f'out/cal-{M}.json'))
norm = lambda x, y: (C['kx'] * x + C['bx'], C['ky'] * y + C['by'])  # fitted from hall placements to minimap mines
dist = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])
sp = {s['name']: s for s in ins['spawns']}; team = {p['name']: p['team'] for p in ins['players']}
mm = lambda s: f"{int(s)//60}:{int(s)%60:02d}"
HERO = {'Ucrl': 'Crypt Lord', 'Udea': 'Death Knight', 'Ulic': 'Lich', 'Nplh': 'Pit Lord', 'Hamg': 'Archmage', 'Hmkg': 'Mountain King', 'Hpal': 'Paladin', 'Obla': 'Blademaster', 'Oshd': 'Shadow Hunter', 'Otch': 'Tauren Chieftain'}
out = {}
for p in d['players']:
    n = p['name'].split('#')[0]; home = (sp[n]['x'], sp[n]['y'])
    h = p['heroes'][0]; ab = [o['time'] / 1000 for o in h['order'] if o.get('type') == 'ability']
    hero_t = ab[0]; lv3 = ab[2] if len(ab) >= 3 else None
    pts = [(ms / 1000, *norm(x, y)) for ms, x, y in d['pts'].get(str(p['id']), [])]
    # camps visited: >=4 orders within 0.045 of a camp inside 30s, after the hero is out, before 7:00
    visits = []
    for c, cx, cy in camps:
        if dist((cx, cy), home) < 0.08: continue
        near = [t for t, x, y in pts if hero_t - 5 <= t < 420 and dist((x, y), (cx, cy)) < 0.04 and dist((x, y), home) > 0.08]
        for i in range(len(near)):
            if len([u for u in near if near[i] <= u < near[i] + 30]) >= 4:
                visits.append((near[i], c, (cx, cy))); break
    visits.sort()
    enemy = [s for s in sp.values() if s['team'] != team[n]]
    har = [t for t, x, y in pts if t < 420 and any(dist((x, y), (e['x'], e['y'])) < 0.12 for e in enemy)]
    from collections import Counter
    tgt = Counter(min(enemy, key=lambda e: dist((x, y), (e['x'], e['y'])))['name'] for t, x, y in pts
                  if t < 420 and min(dist((x, y), (e['x'], e['y'])) for e in enemy) < 0.12).most_common(1)
    out[n] = {'hero': HERO.get(h['id'], h['id']), 'heroT': round(hero_t), 'lv3': round(lv3) if lv3 else None,
              'camps': [{'t': round(t), 'color': c, 'x': xy[0], 'y': xy[1]} for t, c, xy in visits],
              'harass': {'first': round(har[0]), 'orders': len(har), 'target': tgt[0][0], 'x': sp[tgt[0][0]]['x'], 'y': sp[tgt[0][0]]['y']} if len(har) >= 8 else None}
    print(n, team[n], out[n]['hero'], 'out', mm(hero_t), 'lv3', mm(lv3) if lv3 else '-', '| camps', [(mm(t), c) for t, c, _ in visits], '| harass', out[n]['harass'] and (mm(out[n]['harass']['first']), out[n]['harass']['orders']))
json.dump(out, open(f'out/openings-{M}.json', 'w'), ensure_ascii=False)
