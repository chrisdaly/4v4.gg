import os
import os as _os_code; CODE = _os_code.path.dirname(_os_code.path.abspath(__file__))
"""Add tracks, expansions and rule-generated story steps to the replay-insights fixture.

Rules:
- lanes: each team's two northern spawns are the top lane, the two southern the bottom lane
- raid: a player at an enemy base with at most one ally nearby; same lane = raid, other lane = cross-map
- fight roster: who had orders near the fight in its first 30s; everyone else is missing, with where they were
- expansions: hall build orders (with coordinates) snapped to the nearest gold mine; re-ordered = contested
"""
import json, math, sys
from collections import Counter
M = sys.argv[1]; F = os.environ.get('STORY_OUT') or f'out/insights-{M}.json'
ins = json.load(open(F)); track = json.load(open(f'out/track-{M}.json'))
halls = json.load(open(f'out/halls-{M}.json')); dump = json.load(open(f'out/{M}.json')); mk = json.load(open(f'out/mock-{M}.json'))
_end = max(p['timePlayed'] for p in dump['players']) / 1000
LEFT_AT = {p['name'].split('#')[0]: p['timePlayed'] / 1000 for p in dump['players'] if _end - p['timePlayed'] / 1000 > 60}  # quit early
# w3gjs leaves some heroes without an id (seen with AHpa/ANcp/AHcr/AUa2 abilities); skip them rather than guess
NHERO = {_p['name'].split('#')[0]: sum(1 for h in _p['heroes'] if any(o.get('type') == 'ability' for o in h['order'])) for _p in dump['players']}
for _p in dump['players']: _p['heroes'] = [h for h in _p['heroes'] if h.get('id')]
sp = {s['name']: s for s in ins['spawns']}
team = {p['name']: p['team'] for p in ins['players']}
names = list(sp)
mm = lambda s: f"{int(s) // 60}:{int(s) % 60:02d}"
dist = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])
def plural(n, u): return u if n == 1 else (u[:-3] + 'men' if u.endswith('man') and u != 'Shaman' else u + 's')
def join(ns): return ns[0] if len(ns) == 1 else ', '.join(ns[:-1]) + ' and ' + ns[-1]
def nn(k, one, many=None): return f"{k} {one if k == 1 else (many or one + 's')}"
def verb(ns, one='was', many='were'): return one if len(ns) == 1 else many
def every(k): return 'both' if k == 2 else 'all'
RACEPL = {'Night Elf': 'Night Elves'}
HN0 = {'Ucrl': 'Crypt Lord', 'Udea': 'Death Knight', 'Ulic': 'Lich', 'Udre': 'Dreadlord', 'Nplh': 'Pit Lord', 'Hamg': 'Archmage', 'Hmkg': 'Mountain King', 'Hpal': 'Paladin', 'Hblm': 'Blood Mage', 'Obla': 'Blademaster', 'Oshd': 'Shadow Hunter', 'Otch': 'Tauren Chieftain', 'Ofar': 'Far Seer', 'Ekee': 'Keeper of the Grove', 'Edem': 'Demon Hunter', 'Emoo': 'Priestess of the Moon', 'Ewar': 'Warden', 'Nbrn': 'Dark Ranger', 'Npbm': 'Pandaren Brewmaster', 'Nbst': 'Beastmaster', 'Ntin': 'Tinker', 'Nalc': 'Goblin Alchemist', 'Nfir': 'Firelord', 'Nngs': 'Naga Sea Witch'}
N = len(next(iter(track.values())))
def pos(n, i):
    q = track[n][i] if i < len(track[n]) else None
    return q or [sp[n]['x'], sp[n]['y']]

# lanes: pair each team's spawns into the two closest pairs, then match each ally pair to the nearest enemy pair.
# The lane is named by where its line sits: top/bottom when the teams face left-right, left/right when they face top-bottom.
from itertools import combinations
def pairs(t):
    ps = [s for s in sp.values() if s['team'] == t]
    a = ps[0]; best = None
    for b in ps[1:]:
        rest = [p for p in ps if p is not a and p is not b]
        d = dist((a['x'], a['y']), (b['x'], b['y'])) + (dist((rest[0]['x'], rest[0]['y']), (rest[1]['x'], rest[1]['y'])) if len(rest) == 2 else 0)
        if best is None or d < best[0]: best = (d, [[a, b], rest])
    return best[1] if best else [ps]
mid = lambda pr: (sum(p['x'] for p in pr) / len(pr), sum(p['y'] for p in pr) / len(pr))
P1, P2 = pairs(1), pairs(2)
if len(P1) == 2 and len(P2) == 2:
    if dist(mid(P1[0]), mid(P2[0])) + dist(mid(P1[1]), mid(P2[1])) > dist(mid(P1[0]), mid(P2[1])) + dist(mid(P1[1]), mid(P2[0])): P2 = P2[::-1]
LANE_PAIRS = list(zip(P1, P2))
cm = [((mid(a)[0] + mid(b)[0]) / 2, (mid(a)[1] + mid(b)[1]) / 2) for a, b in LANE_PAIRS]
if len(cm) == 2 and abs(cm[0][1] - cm[1][1]) >= abs(cm[0][0] - cm[1][0]): LN = ['top', 'bottom'] if cm[0][1] < cm[1][1] else ['bottom', 'top']
elif len(cm) == 2: LN = ['left', 'right'] if cm[0][0] < cm[1][0] else ['right', 'left']
else: LN = ['main'] * len(cm)
LANES = {}
for ln, (a, b) in sorted(zip(LN, LANE_PAIRS), key=lambda z: ['top', 'left', 'bottom', 'right', 'main'].index(z[0])):
    LANES[ln] = [p['name'] for p in a] + [p['name'] for p in b]
lane = {n: ln for ln, ns in LANES.items() for n in ns}
LANE_TXT = ' '.join(f"{ln.capitalize()} lane: {join(ns[:len(ns) // 2])} against {join(ns[len(ns) // 2:])}." for ln, ns in LANES.items())

# expansions from hall build orders, snapped to mines
MINES = [(0.809,0.134),(0.214,0.137),(0.476,0.143),(0.035,0.164),(0.976,0.169),(0.638,0.219),(0.328,0.233),(0.046,0.338),(0.64,0.347),(0.735,0.349),(0.375,0.354),(0.965,0.358),(0.266,0.379),(0.067,0.471),(0.498,0.487),(0.93,0.499),(0.281,0.504),(0.629,0.62),(0.035,0.619),(0.266,0.625),(0.358,0.62),(0.727,0.646),(0.966,0.668),(0.672,0.766),(0.971,0.829),(0.036,0.842),(0.218,0.865),(0.781,0.864),(0.532,0.866)]
# the map mirrors left-right about the centre, so a mine missed on one side is filled in from the other
MINES += [m for m in [(round(2 * json.load(open(f'out/cal-{M}.json'))['bx'] - x, 3), y) for x, y in MINES] if min(dist(m, q) for q in MINES) > 0.04]
MAPD = f'out/mapdata-{M}.json'
if os.path.exists(MAPD): MINES = [tuple(m) for m in json.load(open(MAPD))['mines']]
x0, x1, y0, y1 = mk['bounds']
C = json.load(open(f'out/cal-{M}.json'))
pname = {p['id']: p['name'].split('#')[0] for p in dump['players']}
expos = []
spares = []
for pid, ms, hid, x, y in halls:
    nx, ny = C['kx'] * x + C['bx'], C['ky'] * y + C['by']
    if dist((nx, ny), (sp[pname[pid]]['x'], sp[pname[pid]]['y'])) < 0.12:
        # a hall beside the main is a spare (undead build a second Necropolis when short on wood or afraid of losing the main)
        if not any(x['name'] == pname[pid] for x in spares): spares.append({'name': pname[pid], 't': ms // 1000, 'id': hid})
        continue
    mine = min(MINES, key=lambda m: dist(m, (nx, ny)))
    n = pname[pid]; t = ms // 1000
    # undead: the Haunted Gold Mine (clicked on the mine itself) is the expansion; a Necropolis beside it is its town hall
    same = next((e for e in expos if dist(e['raw'], (nx, ny)) < 0.07), None)
    if same and same['name'] == n:
        if hid == same['id'] and t - same['times'][-1] > 30: same['times'].append(t)
        elif hid != same['id'] and hid == 'unpl': same['hallT'] = t
        continue
    if same and same['name'] != n and team[same['name']] != team[n]:
        same['contestedBy'] = n
    expos.append({'name': n, 'team': team[n], 't': t, 'times': [t], 'id': hid, 'tiny': hid == 'tiny', 'mine': mine, 'raw': (nx, ny), 'x': round(nx, 3), 'y': round(ny, 3)})
def crept(e):
    pid = next(p['id'] for p in dump['players'] if p['name'].split('#')[0] == e['name'])
    c = 0
    for ms, x, y in dump['pts'].get(str(pid), []):
        if ms < e['t'] * 1000:
            nx, ny = C['kx'] * x + C['bx'], C['ky'] * y + C['by']
            if dist((nx, ny), e['mine']) < 0.09: c += 1
    return c
def crept(e):
    pid = next(p['id'] for p in dump['players'] if p['name'].split('#')[0] == e['name'])
    c = 0
    for ms, x, y in dump['pts'].get(str(pid), []):
        if ms < e['t'] * 1000:
            nx, ny = C['kx'] * x + C['bx'], C['ky'] * y + C['by']
            if dist((nx, ny), e['mine']) < 0.09: c += 1
    return c
def expo_near(q, t):
    c = [e for e in expos if e['t'] <= t + 60 and dist((e['x'], e['y']), q) < 0.14]
    return min(c, key=lambda e: dist((e['x'], e['y']), q)) if c else None
def ordinal(e):
    k = [x for x in expos if x['name'] == e['name']].index(e)
    return ['2nd base', '3rd base', '4th base', '5th base', '6th base'][min(k, 4)]

def place(q, n=None, t=0):
    b = min(sp.values(), key=lambda s: dist(q, (s['x'], s['y'])))
    if dist(q, (b['x'], b['y'])) < 0.16: return 'home' if b['name'] == n else f"{b['name']}'s base"
    e = expo_near(q, t)
    if e and e['t'] > t + 15: return f"the mine {e['name']} took at {mm(e['t'])}"
    if e: return f"{e['name']}'s {ordinal(e)}"
    v = 'top' if q[1] < 0.36 else 'bottom' if q[1] > 0.64 else ''
    h = 'left' if q[0] < 0.36 else 'right' if q[0] > 0.64 else 'middle'  # left/right and top/bottom as on the minimap
    return 'the centre' if not v and h == 'middle' else f"{v} {h}".strip()

# fights, grouped, with rosters
groups = []
for f in ins['fights']:
    if groups and f['min'] - groups[-1][-1]['min'] <= 1 and dist((f['x'], f['y']), (groups[-1][-1]['x'], groups[-1][-1]['y'])) < 0.2: groups[-1].append(f)
    else: groups.append([f])
fights = []
for g in groups:
    f = g[0]; loc = (f['x'], f['y']); i0, i1 = f['min'] * 2, g[-1]['min'] * 2 + 1
    present, missing = {1: [], 2: []}, []
    for n in names:
        at_home_here = dist((sp[n]['x'], sp[n]['y']), loc) < 0.2 and track[n][i0] is None
        here = at_home_here or (track[n][i0] is not None and dist(track[n][i0], loc) < 0.28)
        if here: present[team[n]].append(n); continue
        back = next((i for i in range(i0 + 1, i1 + 1) if track[n][i] and dist(track[n][i], loc) < 0.28), None)
        w = place(pos(n, i0), n, f['min'] * 60).replace(f"{n}'s ", 'own '); w = 'at home' if w == 'home' else w
        if LEFT_AT.get(n, 1e9) < f['min'] * 60: w = 'had left the game'
        missing.append({'name': n, 'team': team[n], 'where': w, 'back': mm(back * 30) if back else None})
    where = place(loc, None, f['min'] * 60)
    fights.append({'t0': f['min'] * 60, 't1': g[-1]['min'] * 60 + 60, 'place': where, 'x': f['x'], 'y': f['y'],
                   'present': present, 'missing': missing, 'mins': [x['min'] for x in g]})

# raids and cross-maps
runs = []
for n in names:
    home = sp[n]; cur = None
    for i in range(N):
        q = track[n][i]; tgt = None
        if q:
            b = min((s for s in sp.values() if s['team'] != team[n]), key=lambda s: dist(q, (s['x'], s['y'])))
            allies = sum(1 for o in names if o != n and team[o] == team[n] and track[o][i] and dist(track[o][i], q) < 0.25)
            if dist(q, (b['x'], b['y'])) < 0.2 and allies <= 1: tgt = b['name']
        if tgt and cur and i - cur['end'] <= 2:
            cur['end'] = i
            if tgt not in cur['targets']: cur['targets'].append(tgt)
        elif tgt:
            cur = {'name': n, 'team': team[n], 'start': i, 'end': i, 'targets': [tgt]}; runs.append(cur)
for r in runs:
    r['t0'], r['t1'] = r['start'] * 30, r['end'] * 30 + 30
    r['cross'] = any(lane[t] != lane[r['name']] for t in r['targets'])
def fight_during(r): return next((f for f in fights if f['t0'] <= r['t0'] < f['t1'] and any(m['name'] == r['name'] for m in f['missing'])), None)
runs = [r for r in runs if r['end'] > r['start']]
merged = []
for r in sorted(runs, key=lambda r: r['t0']):
    m = next((x for x in merged if x['team'] == r['team'] and set(x['targets']) & set(r['targets']) and r['t0'] <= x['t1']), None)
    if m:
        m['names'].append(r['name']); m['t1'] = max(m['t1'], r['t1']); m['cross'] |= r['cross']
        m['targets'] += [t for t in r['targets'] if t not in m['targets']]
    else: merged.append({**r, 'names': [r['name']]})

steps = []
L = {t: sorted([s for s in sp.values() if s['team'] == t], key=lambda s: s['y']) for t in (1, 2)}
steps.append({'t0': 0, 't1': 60, 'kind': 'spawns', 'title': 'Spawns',
              'text': LANE_TXT})
first = sorted([e for e in expos if e['t'] < 420], key=lambda e: e['t'])
if first:
    fed = {k['text'].split(' expanded')[0]: k['text'].split('. ', 1)[1] for k in ins['keyMoments'] if k['kind'] == 'expo' and '. ' in k['text']}
    seenp = set(); first = [e for e in first if not (e['name'] in seenp or seenp.add(e['name']))]
    lines = [f"{e['name']} {mm(e['t'])}" for e in first]
    opn = json.load(open(f'out/openings-{M}.json'))
    def crept_own(e):  # creep orders around the mine, or a creep camp beside that mine visited before the hall went down
        return crept(e) >= 10 or any(c['t'] < e['t'] and dist((c['x'], c['y']), e['mine']) < 0.08 for c in opn[e['name']]['camps'])
    unc = [e['name'] for e in first if not crept_own(e)]
    missing_exp = [n for n in names if n not in seenp]
    fast = {t: [e['name'] for e in first if e['team'] == t and e['t'] < 240] for t in (1, 2)}
    TN = {1: 'Blue', 2: 'Red'}
    hi = 1 if len(fast[1]) > len(fast[2]) else 2 if len(fast[2]) > len(fast[1]) else None
    l10 = ins['lead'][min(10, len(ins['lead']) - 1)]
    paid = "spending was still level at 10:00" if abs(l10) < 1000 else f"{'Blue' if l10 > 0 else 'Red'} had spent {abs(l10):,} more by 10:00"
    conj = 'and' if hi and l10 and abs(l10) >= 1000 and (l10 > 0) == (hi == 1) else 'but'
    txt = (f"{TN[hi]} expanded faster: {nn(len(fast[hi]), 'fast expansion')} to {len(fast[3 - hi])}, {conj} {paid}." if hi
           else f"Both teams took {nn(len(fast[1]), 'fast expansion')}; {paid}.")
    if missing_exp: txt += f" {join(missing_exp)} stayed on one base early."
    # feeding: gold or wood an ally sent in the 90s before a hall order (transfers are recorded on the sender)
    fedx = []
    for p_ in dump['players']:
        for tr in p_['transfers']:
            to = tr['playerName'].split('#')[0]; t_ = tr['msElapsed'] / 1000
            e_ = next((e for e in first if e['name'] == to and 0 <= e['t'] - t_ <= 90), None) if tr['gold'] + tr['lumber'] >= 100 else None
            if e_: fedx.append(f"{p_['name'].split('#')[0]} sent {to} " + join([x for x in (f"{tr['gold']} gold" if tr['gold'] else '', f"{tr['lumber']} wood" if tr['lumber'] else '') if x]) + f" just before their hall at {mm(e_['t'])}")
    txt += (' ' + '. '.join(fedx) + '.') if fedx else " Nobody was fed to expand: every hall was paid for by its owner."
    steps.append({'t0': first[0]['t'] - 30, 't1': first[-1]['t'] + 30, 'kind': 'expo', 'title': 'Expansions', 'text': txt,
                  'race': [{'name': e['name'], 'team': e['team'], 't': e['t']} for e in first],
                  'focus': [e['name'] for e in first]})
for e in expos:
    if len(e['times']) > 1 or e.get('contestedBy'):
        txt = f"{e['name']} ordered a {['', 'Town Hall', 'Great Hall', 'Necropolis'][[None, 'H', 'O', 'U'].index(None) if False else 0] or 'hall'} at the {place((e['x'], e['y']), None, e['t']).replace(e['name'] + chr(39) + 's ', '')} mine"
        txt = f"{e['name']} took this mine as their {ordinal(e)} at {mm(e['t'])}."
        if len(e['times']) > 1: txt += f" Ordered {len(e['times'])} times ({', '.join(mm(x) for x in e['times'])}): rebuilt or cancelled, so it was under pressure."
        if e.get('contestedBy'): txt += f" Later {e['contestedBy']} built on the same mine."
        steps.append({'t0': e['t'], 't1': e['times'][-1] + 30, 'kind': 'expo', 'title': f"Contested {ordinal(e)}", 'text': txt, 'focus': [e['name']], 'fx': e['x'], 'fy': e['y']})
for r in merged:
    f = fight_during(r)
    if f:  # fold into the fight's missing list
        for m in f['missing']:
            if m['name'] in r['names']:
                m['where'] = (f"raiding {join(r['targets'])}'s base" if r['t0'] <= f['t0']
                              else f"{'at home' if m['where'] == 'home' else m['where']}, then raided {join(r['targets'])}'s base at {mm(r['t0'])}")
        continue
    word = 'crossed the map to' if r['cross'] else 'raided'
    steps.append({'t0': r['t0'], 't1': r['t1'], 'kind': 'cross' if r['cross'] else 'raid',
                  'title': 'Cross-map' if r['cross'] else 'Lane raid', 'focus': r['names'],
                  'text': f"{join(r['names'])} {word} {join([t + chr(39) + 's base' for t in r['targets']])}, {mm(r['t0'])} to {mm(r['t1'])}."})
for f in fights:
    n1, n2 = len(f['present'][1]), len(f['present'][2])
    head = f"{n1}v{n2}" + (f", minutes {', '.join(str(m) + ':00' for m in f['mins'])}" if len(f['mins']) > 1 else '')
    sw = next((k for k in ins['keyMoments'] if k['kind'] == 'swing' and f['t0'] <= k['t'] <= f['t1']), None)
    steps.append({'t0': f['t0'], 't1': f['t1'], 'kind': 'fight', 'title': f"Fight at {f['place']}", 'text': head + '.',
                  'roster': {'present': f['present'], 'missing': f['missing']}, 'focus': names, 'fx': f['x'], 'fy': f['y'],
                  'note': sw['text'].split(', during')[0].replace('Biggest swing,', 'Biggest swing of the game:') + '.' if sw else None})
steps.append({'t0': ins['durationSec'] - 60, 't1': ins['durationSec'], 'kind': 'end', 'title': 'The end',
              'text': next(k['text'] for k in ins['keyMoments'] if k['kind'] == 'end')})
steps.sort(key=lambda s: s['t0'])
for st in steps:
    k = st['kind']
    st['play'] = [max(0, st['t0'] - 60), st['t0']] if k == 'fight' else [max(0, st['t0'] - 30), max(st['t0'], st['t1'] - 30)] if k in ('cross', 'raid') else [st['t0'], st['t1']]
ins['tracks'] = track
ins['lanes'] = lane
ins['expos'] = [{k: e[k] for k in ('name', 'team', 't', 'times', 'x', 'y')} for e in expos]
ins['story'] = steps
ins['mapCrop'] = json.load(open(MAPD))['mapCrop'] if os.path.exists(MAPD) else [0.109, 0.891]  # black bands in the minimap image
json.dump(ins, open(F, 'w'), ensure_ascii=False, separators=(',', ':'))
for s in steps:
    print(mm(s['t0']), s['title'], '|', s['text'], '|', json.dumps(s.get('roster', {}).get('missing', []), ensure_ascii=False), s.get('note') or '')

# ---- big arc: openings, expansions, the turn, the mid fight, the end ----
op = json.load(open(f'out/openings-{M}.json'))
def first_camp(n):
    o = op[n]; c = o['camps'][0] if o['camps'] else None
    if not c: return None
    kind = {'green': 'a green camp', 'red': 'a red camp', 'orange': 'an expansion camp'}[c['color']]
    mine = min(MINES, key=lambda m: dist(m, (c['x'], c['y'])))
    own = next((e for e in expos if e['name'] == n), None)
    ally = next((e for e in expos if e['mine'] == mine and e['name'] != n and team[e['name']] == team[n]), None)
    if c['color'] == 'orange' and own and own['mine'] == mine: kind = 'their own expansion camp'
    elif c['color'] == 'orange' and ally: kind = f"{ally['name']}'s expansion camp"
    short = 'own expo' if kind == 'their own expansion camp' else f"{ally['name']}'s expo" if 'expansion camp' in kind and ally else {'green': 'green', 'red': 'red', 'orange': 'expo'}[c['color']]
    return {**c, 'kind': kind, 'short': short}
rows = []
for n in names:
    o = op[n]; fc = first_camp(n)
    har = o['harass'] if o['harass'] and (not fc or o['harass']['first'] < fc['t']) else None
    rows.append({'name': n, 'team': team[n], 'hero': HN0.get(o['hero'], o['hero']), 'heroT': o['heroT'], 'lv3': o['lv3'], 'first': fc, 'harass': har})
SHOPN = {'utom': 'Tomb of Relics', 'ovln': 'Voodoo Lounge', 'hvlt': 'Arcane Vault', 'eden': 'Ancient of Wonders', 'ngme': 'Goblin Merchant', 'nmrk': 'Marketplace'}
def sold(n, a, b):
    p = next(p for p in dump['players'] if p['name'].split('#')[0] == n)
    out = []
    for i, (ms, shop) in enumerate(p.get('sells', [])):
        t = round(ms / 1000)
        if a <= t < b:  # the first sale in the first 3 minutes is the hero's free Town Portal: nothing else is in the bag yet
            out.append({'t': t, 'shop': SHOPN.get(shop, shop), 'what': 'Town Portal' if i == 0 and t < 180 else 'item'})
    return out
def bought(n, a, b):
    es = [e for p in mk['players'] if p['name'] == n for e in p['events'] if e['k'] == 'item' and a <= e['ms'] / 1000 < b]
    seen = {}
    for e in es: seen.setdefault(e['id'], {'id': e['id'], 'name': e['name'], 'n': 0, 't': round(e['ms'] / 1000)})['n'] += 1
    return list(seen.values())
for r in rows:
    cut = r['harass']['first'] if r['harass'] else r['first']['t'] if r['first'] else 300
    r['items'] = bought(r['name'], 0, cut)
    r['sold'] = [x for x in sold(r['name'], 0, cut + 30) if x['what'] == 'Town Portal']
    shop = next((e['ms'] / 1000 for p in mk['players'] if p['name'] == r['name'] for e in p['events'] if e['k'] == 'building' and e['id'] == 'utom'), None)
    if shop is not None and shop < 240: r['shop'] = round(shop)
arc = []
lv = {t: sorted([r for r in rows if r['team'] == t and r['lv3']], key=lambda r: r['lv3']) for t in (1, 2)}
INF = 10 ** 9
first3 = {t: lv[t][0]['lv3'] if lv[t] else INF for t in (1, 2)}
lead_t = 1 if first3[1] < first3[2] else 2
early = [r for r in lv[lead_t] if r['lv3'] < first3[3 - lead_t]]
RACE = {p['name']: p['race'] for p in mk['players']}
RN = {'orc': 'Orc', 'human': 'Human', 'undead': 'Undead', 'nightelf': 'Night Elf'}
odd = [r for r in rows if r['harass']]
txt = ("Standard openings: everyone creeped their own expansion camp or a green camp" if len(odd) <= 1
       else "Everyone else creeped their own expansion camp or a green camp")
if odd:
    parts = []
    for r in odd:
        buys = sorted({it['name'] for it in r['items']})
        parts.append(f"{r['name']}, whose {r['hero']} " + (f"bought {join([b.lower() for b in buys])} and " if buys else '') +
                     f"went straight to harass {r['harass']['target']} at {mm(r['harass']['first'])}" + (f" (level 3 only at {mm(r['lv3'])})" if r['lv3'] else ''))
    txt = (txt + ", except " + '; '.join(parts)) if len(odd) <= 1 else (f"{len(odd)} players opened with harass: " + '; '.join(parts) + '. ' + txt)
duo = [(a, b) for i, a in enumerate(rows) for b in rows[i + 1:] if a['team'] == b['team'] and a['first'] and b['first']
       and dist((a['first']['x'], a['first']['y']), (b['first']['x'], b['first']['y'])) < 0.1 and abs(a['first']['t'] - b['first']['t']) < 60]
for a, b in duo:
    where = next((x['first']['short'] for x in (a, b) if "'s expo" in x['first']['short']), None)
    txt += f". {a['name']} and {b['name']} creeped together" + (f" around {where.replace(' expo', ' expansion')}" if where else '') + f" ({mm(min(a['first']['t'], b['first']['t']))})"
txt += f". {join([r['name'] for r in early])} hit level 3 first ({', '.join(mm(r['lv3']) for r in early)}); " + (f"Team {3 - lead_t}'s first was {mm(first3[3 - lead_t])}." if first3[3 - lead_t] < INF else f"Team {3 - lead_t} never got a hero to level 3.")
arc.append({'kind': 'spawns', 'title': 'Spawns', 't0': 0, 't1': 0,
            'text': ' '.join(f"Team {t}: " + ', '.join(f"{k} {RN[r]}" for r, k in Counter(RACE[n] for n in names if team[n] == t).most_common()) + '.' for t in (1, 2))
                    + ' ' + LANE_TXT,
            'races': {n: RACE[n] for n in names}, 'mmr': {p['name']: p['mmr'] for p in mk['players']},
            'lanes': LANES})
arc.append({'kind': 'openings', 'title': 'Openings', 't0': 120, 't1': 360, 'text': txt, 'openings': rows})
ex = next(s for s in steps if s['title'] == 'Expansions')
arc.append({**ex, 'kind': 'expos'})
# red camps (they drop the good items): who creeped each first, and which ones both teams went for
def at_enemy(n, t):  # hero sample at t sits inside an enemy base
    q = track[n][int(t // 30)] if int(t // 30) < len(track[n]) else None
    return bool(q) and any(dist(q, (s_['x'], s_['y'])) < 0.2 for s_ in sp.values() if s_['team'] != team[n])
CAMPS = json.load(open(f'out/camps-{M}.json' if os.path.exists(f'out/camps-{M}.json') else os.path.join(CODE, 'camps.json')))
P = {p['name'].split('#')[0]: [(t / 1000, C['kx'] * x + C['bx'], C['ky'] * y + C['by']) for t, x, y in dump['pts'][str(p['id'])]] for p in dump['players']}
reds = []
first_hero_early = {p['name'].split('#')[0]: HN0.get(p['heroes'][0]['id'], p['heroes'][0]['id']) for p in dump['players']}
for cx, cy in CAMPS['red']:
    if min(dist((cx, cy), (q['x'], q['y'])) for q in sp.values()) < 0.12: continue  # beside a base: clicks there are raids, not creeping
    v = []
    for n, pts in P.items():
        near = [t for t, x, y in pts if dist((x, y), (cx, cy)) < 0.035 and dist((x, y), (sp[n]['x'], sp[n]['y'])) > 0.08]
        for i in range(len(near)):
            if len([u for u in near if near[i] <= u < near[i] + 30]) >= 6 and not at_enemy(n, near[i]): v.append((near[i], n)); break
    v.sort()
    if not v or v[0][0] > 600: continue  # creeping is an early-game story; later visits are armies passing through
    first_t, first_n = v[0]
    rivals = [n for t, n in v if team[n] != team[first_n] and t - first_t < 60]
    reds.append({'x': cx, 'y': cy, 't': round(first_t), 'name': first_n, 'team': team[first_n],
                 'contested': [n for t, n in v if t - first_t < 60] if rivals else None})
reds.sort(key=lambda r: r['t'])
other_reds = []
for cx, cy in CAMPS['red']:
    if any(r['x'] == cx and r['y'] == cy for r in reds): continue
    owner = min(sp.values(), key=lambda q: dist((cx, cy), (q['x'], q['y'])))
    if dist((cx, cy), (owner['x'], owner['y'])) < 0.12:
        other_reds.append({'x': cx, 'y': cy, 't': None, 'name': None, 'team': None, 'beside': owner['name']}); continue
    v = []
    for n, pts in P.items():
        near = [t for t, x, y in pts if dist((x, y), (cx, cy)) < 0.035 and dist((x, y), (sp[n]['x'], sp[n]['y'])) > 0.08]
        for i in range(len(near)):
            if len([u for u in near if near[i] <= u < near[i] + 30]) >= 6 and not at_enemy(n, near[i]): v.append((near[i], n)); break
    v.sort()
    other_reds.append({'x': cx, 'y': cy, 't': round(v[0][0]) if v else None, 'name': v[0][1] if v else None, 'team': team[v[0][1]] if v else None})
took = {t: [r for r in reds if r['team'] == t and not r['contested']] for t in (1, 2)}
txt = f"These hard camps drop the best items. Team 1 cleared {len(took[1])} uncontested, Team 2 cleared {len(took[2])}."
side = lambda r: 1 if r['x'] < 0.5 else 2
steals = [r for r in reds if not r['contested'] and side(r) != r['team']]
for r in steals: txt += f" {r['name']} ({first_hero_early[r['name']]}) took one on Team {side(r)}'s side at {mm(r['t'])}."
for r in reds:
    if r['contested']: txt += f" Contested at {mm(r['t'])}: {join(r['contested'])} {every(len(r['contested']))} went for the same red camp within a minute."
never = [r for r in other_reds if not r['name'] and not r.get('beside')]
late = [r for r in other_reds if r['name']]
beside = [r for r in other_reds if r.get('beside')]
late_s = ', '.join(r['name'] + ' ' + mm(r['t']) for r in sorted(late, key=lambda r: r['t']))
txt = (f"The map has {len(CAMPS['red'])} red camps, the hardest creeps with the best item drops: {len(reds)} creeped before 10:00"
       + (f", {len(late)} later ({late_s})" if late else '')
       + (f", {len(never)} never" if never else '')
       + (f", and {len(beside)} beside a base, where creeping and defending look the same" if beside else '') + ". "
       + txt.replace('These hard camps drop the best items. ', ''))
tiny = []  # Tiny Great Halls come through halls.mjs as placed expansions
PL = {p['name']: p for p in ins['players']}
def tier(n, t):
    p = PL[n]; return 'T3' if p['t3'] and t >= p['t3'] else 'T2' if p['t2'] and t >= p['t2'] else 'T1'
def spot(e):
    own = e['x'] < 0.5 if e['team'] == 1 else e['x'] > 0.5
    edge = e['x'] < 0.2 if e['team'] == 1 else e['x'] > 0.8
    if edge: return 'pocket, own edge'
    if not own and abs(e['x'] - 0.5) > 0.08: return "on Team " + str(3 - e['team']) + "'s side"
    return 'in the middle' if abs(e['x'] - 0.5) < 0.15 else 'own side'
def gap(d): return f"{d}s" if d < 60 else f"{round(d / 60)} min"
def site(e):
    # where a later base sits: behind an ally (their natural, so the enemy has to go through that ally first) or out in the open
    o = min(sp.values(), key=lambda q: dist((e['x'], e['y']), (q['x'], q['y'])))
    d = dist((e['x'], e['y']), (o['x'], o['y']))
    if o['team'] == e['team'] and o['name'] != e['name'] and d < 0.22: return f"on {o['name']}'s natural", 'safe'
    if o['team'] != e['team'] and d < 0.3: return f"near {o['name']}'s base", 'exposed'
    if o['name'] == e['name'] and d < 0.22: return 'beside own base', 'safe'
    return ('in the middle' if abs(e['x'] - 0.5) < 0.12 else 'out on the edge' if min(e['x'], 1 - e['x']) < 0.2 else 'in the open'), 'exposed'
arc_later = []
firsts = {}
for e in sorted(expos, key=lambda e: e['t']): firsts.setdefault(e['name'], e)
rest = [e for e in expos if firsts[e['name']] is not e or e['t'] >= 420]  # late 2nd bases (often a Tiny Great Hall) belong here too
# split by base number, not by time: each player's 3rd (or a late 2nd) here, 4th and beyond in "Later bases"
for lo, title in ((0, 'Third bases'), (1, 'Later bases')):
    es = [e for e in rest if (ordinal(e) in ('2nd base', '3rd base')) == (lo == 0)]
    ti = []
    if not es and not ti: continue
    tiers = {tier(e['name'], e['t']) for e in es} | {tier(n, t) for n, t in ti}
    per = {}
    for e in es:
        tag = [spot(e)] if spot(e) != 'in the middle' else ['middle']
        if len(tiers) > 1: tag.insert(0, tier(e['name'], e['t']))
        if len(e['times']) > 1: tag.append(f"rebuilt {len(e['times']) - 1}x")
        if e.get('contestedBy'): tag.append(f"later taken by {e['contestedBy']}")
        per.setdefault(e['name'], []).append(f"{ordinal(e).replace(' base', '')} {mm(e['t'])} ({', '.join(tag)})")
    for n, t in ti: per.setdefault(n, []).append(f"Tiny Great Hall {mm(t)}")
    cnt = {tt: sum(1 for e in es if e['team'] == tt) + sum(1 for n, _ in ti if team[n] == tt) for tt in (1, 2)}
    lead_t = 1 if cnt[1] > cnt[2] else 2 if cnt[2] > cnt[1] else 0
    head = (f"Team {lead_t} took more: {nn(max(cnt.values()), 'new base')} to {min(cnt.values())}" if lead_t else f"Both teams added {cnt[1]}") + (f", all after Tier 3." if len(tiers) == 1 and tiers.pop() == 'T3' else ".")
    ice = [e for e in es if e.get('contestedBy')]
    for e in ice: head += f" {e['name']}'s {ordinal(e).replace(' base', '')} was later taken over by {e['contestedBy']}."
    chips = [{'name': e['name'], 'team': e['team'], 't': e['t'], 'label': ordinal(e).replace(' base', ''), 'tag': 'middle' if spot(e) == 'in the middle' else spot(e).replace('pocket, own edge', 'pocket').replace("Team 1's side", "Blue's side").replace("Team 2's side", "Red's side")} for e in es]
    chips += [{'name': n, 'team': team[n], 't': t, 'label': 'Tiny Hall', 'tag': ''} for n, t in ti]
    for c in chips:
        e = next(e for e in es if e['name'] == c['name'] and e['t'] == c['t'])
        c['site'], c['risk'] = site(e)
        if e.get('tiny'): c['label'] = 'Tiny Great Hall'
    race3 = [{'name': c['name'], 'team': c['team'], 't': c['t'], 'tag': ('tiny, ' if 'Tiny' in c['label'] else '') + c['site'].replace("'s natural", "'s nat").replace('on ', '')} for c in chips]
    body = ''
    t0 = min([e['t'] for e in es] + [t for _, t in ti]); t1 = max([e['t'] for e in es] + [t for _, t in ti])
    if lo == 0:
        firstb = {t: min((c for c in chips if c['team'] == t), key=lambda c: c['t'], default=None) for t in (1, 2)}
        live = [c for c in firstb.values() if c]
        if live:
            a = min(live, key=lambda c: c['t']); b = firstb[3 - a['team']]
            head = (f"First of these: {a['name']}'s {a['label']} base at {mm(a['t'])}" + (' with a Tiny Great Hall' if 'Tiny' in a['label'] else '') + f", {a['site']}"
                    + (": behind an ally, so safer than a base out in the open." if 'natural' in a['site'] else '.')
                    + (f" {TN[b['team']]}'s first new base came {gap(b['t'] - a['t'])} later ({b['name']}'s {b['label']} at {mm(b['t'])}, {b['site']})." if b else f" {TN[3 - a['team']]} took none before 15:00."))
            tinies = [c for c in chips if 'Tiny' in c['label'] and c is not a]
            for c in tinies: head += f" {c['name']} placed a Tiny Great Hall {c['site']} at {mm(c['t'])}."
        for t in (1, 2):
            none = [n for n in names if team[n] == t and not any(e['name'] == n for e in expos)]
            fast3 = [e for e in es if e['team'] == t and ordinal(e).startswith('3rd')]
            if False and none and fast3:
                tg = [n for n in none if any(x == n for x, _ in ti)]
                head += f" {fast3[0]['name']} took a 3rd at {mm(fast3[0]['t'])} while {join(none)} never expanded" + (f" ({join(tg)} only dropped a Tiny Great Hall)" if tg else '') + '.'
    arc_later.append({'kind': 'expos', 'title': title, 't0': t0, 't1': t1, 'from': t0, 'text': head, 'list': sorted(chips, key=lambda c: c['t']), 'race': race3, 'raceCut': None})
if reds: arc.append({'kind': 'reds', 'title': 'Hard creep camps', 't0': reds[0]['t'], 't1': reds[-1]['t'], 'text': txt, 'reds': reds, 'otherReds': other_reds})
fs = [s for s in steps if s['kind'] == 'fight']
def lead_after(t):
    i = t // 60 + 1
    return ins['lead'][i - 1], ins['lead'][i], all(v > 0 for v in ins['lead'][i:]) or all(v < 0 for v in ins['lead'][i:])
def attacker(f):
    b = next((n for n in names if f['title'].endswith(f"{n}'s base") or f"{n}'s " in f['title']), None)
    return 3 - team[b] if b else None
turn = fs[0]; att = attacker(turn); dfd = 3 - att if att else None
before, after, held = lead_after(turn['t0'])
note = ''
if held:
    win_t = 1 if after > 0 else 2
    note = f"From here Team {win_t} stayed ahead on gold and wood spent until the end."
again = [f for f in fs[1:] if f['title'] == turn['title']]
if again and att: note += f" Team {att} attacked the same base again at {join([mm(f['t0']) for f in again])}."
place_t = turn['title'].replace('Fight at ', '')
arc.append({**turn, 'title': f"Team {att} attacks {place_t}" if att else f"First big fight: {place_t}", 'note': note.strip()})
# the turning point: the fight with the biggest swing, not just the first or the last one.
# swing = hero levels one team gained over the other during the fight and the 90s after (hero kills feed XP),
# plus how far the spend lead moved from the minute before to two minutes after.
def team_lv(t_, at):
    return sum(sum(1 for o in h['order'] if o.get('type') == 'ability' and o['time'] / 1000 <= at)
               for p in dump['players'] if team.get(p['name'].split('#')[0]) == t_ for h in p['heroes'])
def swing(f):
    a, b = f['t0'], f['t1'] + 90
    g = {t_: team_lv(t_, b) - team_lv(t_, a) for t_ in (1, 2)}
    L = ins['lead']; li = lambda t: L[max(0, min(len(L) - 1, int(t // 60)))]
    dl = li(b + 60) - li(a - 60)
    return abs(g[1] - g[2]) + abs(dl) / 1500, g, dl
for f in fs: f['swing'] = round(swing(f)[0], 2)
key = max(fs, key=lambda f: f['swing']) if fs else None
if key is not None and key is not fs[0] and key is not fs[-1]:
    _, g, dl = swing(key)
    up = 1 if g[1] - g[2] + dl / 1500 > 0 else 2
    arc.append({**key, 'title': 'Turning point: ' + key['title'].replace('Fight at ', 'fight at '), 'decisive': True,
                'note': f"Picked as the turning point: the biggest swing of any fight, counting hero levels and spending over the fight and the 90 seconds after" + (f", and the spend lead moved {abs(round(dl / 100) * 100):,} their way over the next two minutes." if abs(dl) >= 500 and (dl > 0) == (up == 1) else '.')})
elif key is not None:
    key['decisive'] = True
last = fs[-1]; end = next(s for s in steps if s['kind'] == 'end')
if last is turn: arc[:] = [a for a in arc if a.get('t0') != turn['t0'] or a.get('kind') != 'fight']
import re as _re
_w3c = json.load(open(f'out/match-{M}.json'))['match'].get('durationInSeconds')
if _w3c: end['text'] = _re.sub(r'won at \d+:\d+', f"won at {mm(_w3c)}", end['text'])
end['text'] = _re.sub(r"fought into (?![^ ]+'s )", "fought at the ", end['text'])
arc.append({**last, 'title': (f"Final fight: Team {attacker(last)} pushes into {last['title'].replace('Fight at ', '')}" if attacker(last) else f"Final fight, {last['title'].replace('Fight at ', '')}"), 'note': end['text']})
shown_t = {a['t0'] for a in arc if a['kind'] == 'fight'}
other_f = [f for f in fs if f['t0'] not in shown_t and f is not last]
if other_f:
    def ftxt(f):
        p_ = f['roster']['present']; return f"{mm(f['t0'])} at {f['title'].replace('Fight at ', '')} ({len(p_[1])}v{len(p_[2])})"
    arc.append({'kind': 'fightlist', 'title': 'Other fights', 't0': other_f[0]['t0'] + 1, 't1': other_f[-1]['t1'],
                'text': 'Smaller fights the story skips: ' + '; '.join(ftxt(f) for f in other_f) + '.', 'span': [other_f[0]['t0'], other_f[-1]['t1']]})
HN = {'Ucrl': 'Crypt Lord', 'Udea': 'Death Knight', 'Ulic': 'Lich', 'Udre': 'Dreadlord', 'Nplh': 'Pit Lord', 'Hamg': 'Archmage', 'Hmkg': 'Mountain King', 'Hpal': 'Paladin', 'Hblm': 'Blood Mage', 'Obla': 'Blademaster', 'Oshd': 'Shadow Hunter', 'Otch': 'Tauren Chieftain', 'Ofar': 'Far Seer', 'Ekee': 'Keeper of the Grove', 'Edem': 'Demon Hunter', 'Emoo': 'Priestess of the Moon', 'Ewar': 'Warden', 'Nbrn': 'Dark Ranger', 'Npbm': 'Pandaren Brewmaster', 'Nbst': 'Beastmaster', 'Ntin': 'Tinker', 'Nalc': 'Goblin Alchemist', 'Nfir': 'Firelord', 'Nngs': 'Naga Sea Witch'}
def hero_levels(n, t):
    p = next(p for p in dump['players'] if p['name'].split('#')[0] == n)
    out = []
    for h in p['heroes']:
        lv = sum(1 for o in h['order'] if o.get('type') == 'ability' and o['time'] / 1000 <= t)
        if lv: out.append({'hero': HN.get(h['id'], h['id']), 'lv': lv})
    return out
def unit_spend(t, a, b):
    return sum(e['g'] + e['w'] for p in mk['players'] if team[p['name']] == t for e in p['events'] if e['k'] == 'unit' and a <= e['ms'] / 1000 < b)
for st in arc:
    if st['kind'] != 'fight': continue
    a, b = st['t0'], st['t1']
    st['heroes'] = {n: {'before': hero_levels(n, a), 'after': hero_levels(n, b)} for n in names}
    st['army'] = {t: {'before': unit_spend(t, a - 180, a), 'after': unit_spend(t, b, b + 120)} for t in (1, 2)}
    # hero ultimates cast from 20s before the fight to a minute after it
    ULT_NAME = {'AHmt': 'Mass Teleport', 'AHav': 'Avatar', 'AHre': 'Resurrection', 'AHpx': 'Phoenix', 'AOww': 'Bladestorm', 'AOeq': 'Earthquake',
                'AOvd': 'Big Bad Voodoo', 'AUan': 'Animate Dead', 'AUdd': 'Death and Decay', 'AUin': 'Inferno', 'AUls': 'Locust Swarm',
                'AEme': 'Metamorphosis', 'AEtq': 'Tranquility', 'AEsf': 'Starfall', 'ANdo': 'Doom'}
    here_ = set(st['roster']['present'][1] + st['roster']['present'][2] + [m['name'] for m in st['roster']['missing'] if m.get('back')])
    st['ults'] = sorted([{'name': p['name'].split('#')[0], 'team': team[p['name'].split('#')[0]], 'code': c, 'ult': ULT_NAME[c], 't': round(ms / 1000)}
                         for p in dump['players'] for ms, c in p.get('ults', []) if a - 20 <= ms / 1000 <= b + 60 and c in ULT_NAME and p['name'].split('#')[0] in here_], key=lambda u: u['t']) if not st['title'].startswith('Meanwhile') else []
ICON = {'Ucrl': 'cryptlord', 'Udea': 'deathknight', 'Ulic': 'lich', 'Udre': 'dreadlord', 'Nplh': 'pitlord', 'Hamg': 'archmage', 'Hmkg': 'mountainking',
        'Hpal': 'paladin', 'Hblm': 'bloodmage', 'Obla': 'blademaster', 'Oshd': 'shadowhunter', 'Otch': 'taurenchieftain', 'Ofar': 'farseer',
        'Ekee': 'keeperofthegrove', 'Edem': 'demonhunter', 'Emoo': 'priestessofthemoon', 'Ewar': 'warden', 'Nbrn': 'bansheeranger', 'Npbm': 'pandarenbrewmaster',
        'Nbst': 'beastmaster', 'Ntin': 'tinker', 'Nalc': 'alchemist', 'Nfir': 'avatarofflame', 'Nngs': 'seawitch'}
WORKER = {'Peon', 'Peasant', 'Acolyte', 'Wisp', 'Goblin Shredder', 'Militia'}
from collections import Counter
# unit forms: (from unit, to unit id, to name, orders that turn it, orders that turn it back, other units used up).
# Counted one per order, capped by units built: a floor, since one order can morph several selected units.
MORPHS = [('uobs', 'ubsp', 'Destroyer', {852531}, set(), []),
          ('ehip', 'ehpr', 'Hippogryph Rider', {852507, 852508}, {852509}, ['earc']),
          ('edot', 'edtm', 'Druid of the Talon (crow)', {852155}, {852156}, []),
          ('edoc', 'edcm', 'Druid of the Claw (bear)', {852138}, {852139}, [])]
def army_mix(n, t):  # unit types ordered in the 8 minutes before t (orders, not survivors)
    p = next(p for p in mk['players'] if p['name'] == n)
    c = Counter((e['id'], e['name'].split('/')[0]) for e in p['events'] if e['k'] == 'unit' and t - 480 <= e['ms'] / 1000 < t and e['id'][0].islower() and e['name'] not in WORKER)
    # Obsidian Statues morph into Destroyers (order 852531). The replay doesn't say how many statues each order
    # took, so count one per order, capped by the statues built so far: a floor, not an exact number.
    dp = next((q for q in dump['players'] if q['name'].split('#')[0] == n), {})
    mo = [(ms / 1000, o) for ms, o in (x if isinstance(x, list) else [x, 852531] for x in dp.get('morphs', [])) if ms / 1000 < t]
    built = lambda u: sum(1 for e in p['events'] if e['id'] == u and e['ms'] / 1000 < t)
    for frm, to_id, to_name, on, off, also in MORPHS:
        net = sum(1 for _, o in mo if o in on) - sum(1 for _, o in mo if o in off)
        cap = min([built(frm)] + [built(a) for a in also])
        d = max(0, min(net, cap))
        if not d: continue
        for src in [frm] + also:
            k_ = next((k for k in c if k[0] == src), None)
            if k_:
                c[k_] = max(0, c[k_] - d)
                if not c[k_]: del c[k_]
        c[(to_id, to_name)] = d
    return [{'id': i, 'unit': u, 'n': k} for (i, u), k in c.most_common(3)]
first_hero = {}
for p in dump['players']:
    h = p['heroes'][0]; first_hero[p['name'].split('#')[0]] = {'hero': HN.get(h['id'], h['id']), 'icon': ICON.get(h['id'])}
for st in arc:
    if st['kind'] == 'fight':
        for n in names:
            hs = st['heroes'][n]
            for k in ('before', 'after'):
                for x in hs[k]: x['icon'] = next((v for kk, v in ICON.items() if HN.get(kk) == x['hero']), None)
        st['army_mix'] = {n: army_mix(n, st['t0']) for n in names}
    if st['kind'] == 'openings':
        for r in st['openings']: r['icon'] = first_hero[r['name']]['icon']
    if st['kind'] == 'reds':
        for r in st['reds']: r['icon'] = first_hero[r['name']]['icon']
# Blue and Red, not Team 1 and Team 2
for st in arc:
    for k in ('title', 'text', 'note'):
        if st.get(k): st[k] = st[k].replace('Team 1', 'Blue').replace('Team 2', 'Red')
arc += arc_later
# heroes: 2nd and 3rd heroes, timed by their first skill point (roughly when they came out)
TAV = {'Nplh', 'Nbrn', 'Nngs', 'Npbm', 'Nbst', 'Ntin', 'Nalc', 'Nfir'}
hrows = []
for p in dump['players']:
    n = p['name'].split('#')[0]
    hs = []
    for h in p['heroes']:
        ab = [o['time'] / 1000 for o in h['order'] if o.get('type') == 'ability']
        if ab: hs.append({'hero': HN0.get(h['id'], h['id']), 'icon': ICON.get(h['id']), 't': round(ab[0]), 'tavern': h['id'] in TAV})
    hs.sort(key=lambda x: x['t'])
    pm = next(q for q in mk['players'] if q['name'] == n)
    UN = {'otbk': 'Troll Berserker', 'ohun': 'Troll Headhunter'}
    # the army that defined their game: spend in the first 15 minutes, before everyone converges on tier 3
    au = [{**e, 'id': 'ohun' if e['id'] == 'otbk' else e['id']} for e in pm['events'] if e['k'] == 'unit' and e['id'][0].islower() and e['name'] not in WORKER and e['ms'] < 900000]
    cu, cv = Counter(e['id'] for e in au), Counter()
    for e in au: cv[e['id']] += e['g'] + e['w']
    nm = {e['id']: UN.get(e['id'], e['name'].split('/')[0]) for e in au}
    top = cv.most_common(3)
    top = [x for x in top[:2] if x[1] >= 0.4 * top[0][1]] if top else []
    CASTER = {'odoc', 'oshm', 'ospm', 'hmpr', 'hsor', 'uban', 'unec', 'edoc', 'edot', 'nmed'}
    top += [(i, v) for i, v in cv.most_common() if i in CASTER and cu[i] >= 5 and i not in {x[0] for x in top}]
    hrows.append({'name': n, 'team': team[n], 'heroes': hs, 'army': [{'id': i, 'unit': nm[i], 'n': cu[i]} for i, _ in top]})
later_h = [(r['name'], h) for r in hrows for h in r['heroes'][1:]]
if later_h:
    one = [r['name'] for r in hrows if NHERO.get(r['name'], len(r['heroes'])) == 1]
    t3 = [r['name'] for r in hrows if NHERO.get(r['name'], len(r['heroes'])) >= 3]
    first2 = min(later_h, key=lambda x: x[1]['t'])
    txt = f"Second heroes from {mm(first2[1]['t'])} ({first2[0]}'s {first2[1]['hero']})."
    if t3: txt += f" {join(t3)} went to three heroes."
    if one: txt += f" {join(one)} stayed on one hero all game."
    tav = [f"{n} ({h['hero']})" for n, h in later_h if h['tavern']]
    if tav: txt += f" Tavern heroes: {join(tav)}."
    # armies: same-race players who did the same thing, or very different things
    plays = []
    for t in (1, 2):
        for rc, k in Counter(RACE[n] for n in names if team[n] == t).items():
            rr = [r for r in hrows if team[r['name']] == t and RACE[r['name']] == rc]
            if k < 2:  # the lone player of a race gets their own line
                r1 = rr[0] if rr else None
                if r1 and r1['heroes'] and r1['army']:
                    plays.append(f"{'Blue' if t == 1 else 'Red'}'s {RN[rc]}, {r1['name']}: {r1['heroes'][0]['hero']} + {join([plural(2, u['unit']) for u in r1['army']])}.")
                continue
            tops = [{u['id'] for u in r['army'][:2]} for r in rr]
            shared = set.intersection(*tops)
            tn = 'Blue' if t == 1 else 'Red'
            if shared:
                u = next(x['unit'] for x in rr[0]['army'] if x['id'] in shared)
                fe = all(any(e['name'] == r['name'] and e['t'] < 240 for e in expos) for r in rr)
                plays.append(f"{tn}'s {k} {RACEPL.get(RN[rc], RN[rc] + 's')} {every(k)} " + ('expanded fast and ' if fe else '') + f"went {plural(2, u)}.")
            elif len({frozenset(x) for x in tops}) == k:
                desc = [f"{r['name']} {r['heroes'][0]['hero']} + {join([plural(2, u['unit']) for u in r['army']])}" for r in rr if r['heroes'] and r['army']]
                plays.append(f"{tn}'s {k} {RACEPL.get(RN[rc], RN[rc] + 's')} played {k} different games: {'; '.join(desc)}.")
    txt = ' '.join(plays) + (f" {join(t3)} went to three heroes" if t3 else '') + (f"; {join(one)} stayed on one." if one else '.')
    arc.append({'kind': 'heroes', 'title': 'Heroes and armies', 't0': first2[1]['t'], 't1': max(h['t'] for _, h in later_h), 'text': txt, 'heroRows': hrows})
# shopping: everything each player bought, with the purchases that say something about the game called out
END = ins['durationSec']
shop_rows = []
for n in names:
    its = sorted(bought(n, 0, END + 1), key=lambda it: (-it['n'], it['t']))
    if its: shop_rows.append({'name': n, 'team': team[n], 'items': its, 'total': sum(it['n'] for it in its)})
def total(i, ns=names): return sum(it['n'] for r in shop_rows if r['name'] in ns for it in r['items'] if it['id'] == i)
def who(i): return [(r['name'], next(it for it in r['items'] if it['id'] == i)) for r in shop_rows if any(it['id'] == i for it in r['items'])]
sx = []
tp = {t_: total('stwp', [n for n in names if team[n] == t_]) for t_ in (1, 2)}
if tp[1] + tp[2]: sx.append(f"Town Portals: Blue {tp[1]}, Red {tp[2]}.")
if who('dust'): sx.append("Dust of Appearance: " + join([n + " (" + str(it['n']) + ", first " + mm(it['t']) + ")" for n, it in who('dust')]) + ".")
if who('skul'): sx.append("Sacrificial Skulls (blight to build on, usually for an expansion): " + join([n + " " + str(it['n']) for n, it in who('skul')]) + ".")
if who('tret'): sx.append(f"Tome of Retraining: {join([n for n, _ in who('tret')])}.")
fast_shop = sorted([(r['shop'], r['name']) for r in rows if r.get('shop') is not None])
if fast_shop: sx.append(f"Fast shop (Tomb of Relics before 4:00): {join([f'{n} {mm(t)}' for t, n in fast_shop])}.")
big = max(shop_rows, key=lambda r: r['total'], default=None)
if big: sx.append(f"{big['name']} bought the most: {big['total']} items.")
if False and shop_rows:
    h0 = next((a['t0'] for a in arc if a['kind'] == 'heroes'), 600)
    arc.append({'kind': 'shopping', 'title': 'Shopping', 't0': h0 + 1, 't1': END, 'text': ' '.join(sx), 'shopRows': shop_rows})
# harass impact: what the raids plausibly cost (replays have no damage, so only side effects)
WK = {'uaco', 'hpea', 'opeo', 'ewsp'}
# harassers: anyone who spent 3+ minutes alone (or with one ally) at enemy bases before 15:00, not just the
# ones who opened with it. The busiest one per team gets the full treatment; the others get a line.
def raid_visits(n):
    out = []
    for i, q in enumerate(track[n]):
        if not q: continue
        b = min((x for x in sp.values() if x['team'] != team[n]), key=lambda x: dist(q, (x['x'], x['y'])))
        alone = sum(1 for o in names if o != n and team[o] == team[n] and track[o][i] and dist(track[o][i], q) < 0.25) <= 1
        if dist(q, (b['x'], b['y'])) < 0.2 and alone and i * 30 < 900: out.append((i * 30, b['name']))
    return out
RV = {n: raid_visits(n) for n in names}
raid_cost = {}
raiders = sorted([n for n in names if len(RV[n]) >= 6 or (len(RV[n]) and next(r for r in rows if r['name'] == n)['harass'])], key=lambda n: -len(RV[n]))
lead_raider = {t_: next((n for n in raiders if team[n] == t_), None) for t_ in (1, 2)}
also = {t_: [n for n in raiders if team[n] == t_ and n != lead_raider[t_]] for t_ in (1, 2)}
for r in [r for r in rows if r['name'] in lead_raider.values()]:
    n = r['name']; visits = RV[n]
    if not visits: continue
    cost = {'workers': 0, 'rebuilt': [], 'chase': 0}
    signs = []
    for vt, vn in visits:
        pass
    victims = sorted({v for _, v in visits})
    for v in victims:
        vts = [t for t, x in visits if x == v]
        pv = next(p for p in mk['players'] if p['name'] == v)
        rebuilt = [round(e['ms'] / 1000) for e in pv['events'] if e['id'] in WK and any(0 <= e['ms'] / 1000 - t <= 120 for t in vts) and e['ms'] / 1000 > 240]
        # compare with unvisited teammates over the same windows: normal worker production is not damage
        mates = [p for p in mk['players'] if team.get(p['name']) == team[v] and p['name'] not in victims]
        base = sum(sum(1 for e in p['events'] if e['id'] in WK and any(0 <= e['ms'] / 1000 - t <= 120 for t in vts) and e['ms'] / 1000 > 240) for p in mates) / max(1, len(mates))
        if len(rebuilt) >= 3 and len(rebuilt) - base >= 3:
            cost['workers'] += len(rebuilt)
            signs.append(f"{v} re-made {len(rebuilt)} workers after visits ({mm(rebuilt[0])}-{mm(rebuilt[-1])}), unraided teammates {round(base)}")
    vcount = Counter(v for _, v in visits)
    lateLv = [x for x in rows if x['team'] != team[n] and x['lv3'] and vcount.get(x['name'], 0) >= 3 and x['lv3'] >= max(y['lv3'] or 0 for y in rows if y['team'] != team[n])]
    for x in lateLv: signs.append(f"{x['name']}'s {x['hero']} was {TN[3 - team[n]]}'s last hero to level 3 ({mm(x['lv3'])})")
    TOW = {'uzg1', 'uzg2', 'hgtw', 'hctw', 'hatw', 'owtw', 'etrp'}
    tw = {v: [e for e in next(p for p in mk['players'] if p['name'] == v)['events'] if e['id'] in TOW and visits[0][0] <= e['ms'] / 1000 <= visits[-1][0] + 60] for v in victims}
    tw = {v: es for v, es in tw.items() if es}
    if False:
        cost = sum(e['g'] + e['w'] for es in tw.values() for e in es)
        signs.append(f"{join(list(tw))} built {sum(len(es) for es in tw.values())} towers while he kept coming (about {round(cost, -2):,.0f} gold and wood not spent on army)")
    hk = next(p for p in mk['players'] if p['name'] == n)['heroKills']
    top_hk = max(p['heroKills'] for p in mk['players'])
    if hk == top_hk:
        # kills only come as a game total; hero levels show whether they happened during the raids
        p_ = next(p for p in dump['players'] if p['name'].split('#')[0] == n)
        lv_end = sum(1 for o_ in p_['heroes'][0]['order'] if o_.get('type') == 'ability' and o_['time'] / 1000 <= visits[-1][0] + 60)
        signs.append(f"{n} killed {hk} heroes, the most in the game" + (f", but was only level {lv_end} when the raids ended, so most of those kills came later" if lv_end <= 3 else ''))
    mix = army_mix(n, 720)
    vt = Counter(v for _, v in visits)
    order = []
    for _, v in visits:
        if not order or order[-1] != v: order.append(v)
    txt = (f"{n} spent the early game raiding instead of creeping:" if r['harass'] else f"{n} took the raiding role:") + f" {' → '.join(order)}, from {mm(visits[0][0])} to {mm(visits[-1][0])}."
    if mix: txt += f" By 12:00 {n} had ordered {mix[0]['n']} {plural(mix[0]['n'], mix[0]['unit'])}."
    vr = {RACE[v] for v in victims}
    if False and len(vr) == 1 and len(victims) > 1:
        txt += f" Every target was {'an' if RN[vr.pop()][0] in 'AEIOU' else 'a'} {RN[RACE[victims[0]]]} player."
    # the kit: gear bought for the raids (consumables are routine), and what they sold to pay for it
    CONSUM = {'plcl', 'hslv', 'phea', 'pman', 'stwp', 'shea', 'pnvl', 'skul', 'dust', 'sreg', 'rnec', 'tret', 'spro', 'mcri', 'pinv', 'rej1', 'rej2', 'oli2', 'sneg', 'tgrh'}
    gear = [it for it in bought(n, 0, visits[-1][0] + 60) if it['id'] not in CONSUM]
    sales = [x for x in sold(n, 0, visits[-1][0] + 60) if x['what'] == 'Town Portal']
    if gear: txt += f" Bought {join([it['name'] for it in gear])} for the raids."
    if sales:
        tp = [x for x in sales if x['what'] == 'Town Portal']
        rest_s = [x for x in sales if x['what'] != 'Town Portal']
        tp2 = next((it['t'] for it in bought(n, tp[0]['t'] + 1, 99999) if it['id'] == 'stwp'), None)
        txt += f" Sold the free Town Portal at {mm(tp[0]['t'])}" + ((f", so the Staff was the only way home until another TP at {mm(tp2)}." if tp2 else ", so the Staff was the only way home.") if any(it['id'] == 'stel' for it in gear) else ".")
    # expansions hit: a hall ordered again soon after means it died; no new order means it stood
    for e in [e for e in expos if e['name'] in victims and not e.get('tiny')]:
        hits = [t for t, x, y in P[n] if e['t'] - 10 <= t <= visits[-1][0] + 60 and dist((x, y), (e['x'], e['y'])) < 0.045]
        if len(hits) < 5: continue
        win = [[hits[0], hits[0]]]
        for t in hits[1:]:
            if t - win[-1][1] > 60: win.append([t, t])
            else: win[-1][1] = t
        h0, h1 = round(win[0][0]), round(win[0][1])
        again = [t for t in e['times'][1:] if h0 <= t <= h1 + 180]
        if again: cost['rebuilt'].append(f"{e['name']}'s {ordinal(e)}")
        if again: signs.append(f"{e['name']} had to re-order their {ordinal(e)} at {mm(again[0])} after {n} hit it ({mm(h0)}-{mm(h1)})")
        else: signs.append(f"{n} hit {e['name']}'s {ordinal(e)} at {mm(h0)}-{mm(h1)}" + (f" and {len(win) - 1} more time{'s' if len(win) > 2 else ''}" if len(win) > 1 else '') + (", while it was still going up" if h0 < e['t'] + 90 else '') + ", but it was never re-ordered, so it most likely stood")
    # route: where the raider was every 30s, so you can follow the hero between visits
    route = []
    for i in range(visits[0][0] // 30, visits[-1][0] // 30 + 3):  # a minute past the last raid: the way home
        q = track[n][i] if i < len(track[n]) else None
        if not q: continue
        w = place(q, n, i * 30)
        if w.startswith(TN[team[n]]) or w == 'home': pass
        if route and route[-1]['at'] == w: route[-1]['t1'] = i * 30 + 30; continue
        foes = [o for o in names if team[o] != team[n] and i < len(track[o]) and track[o][i] and dist(track[o][i], q) < 0.12]
        route.append({'t': i * 30, 't1': i * 30 + 30, 'at': w, 'met': foes})
    for i, r_ in enumerate(route):  # who came to meet the raider at each stop
        i0, i1 = r_['t'] // 30, r_['t1'] // 30
        q0 = track[n][i0]
        r_['met'] = sorted({o for j in range(i0, i1) for o in names if team[o] != team[n] and j < len(track[o]) and track[o][j] and track[n][j] and dist(track[o][j], track[n][j]) < 0.12})
    # the trip on the map: 30s positions, plus Staff of Teleportation jumps, shop stops and sales along the way
    i_a, i_b = visits[0][0] // 30 - 1, min(visits[-1][0] // 30 + 2, len(track[n]) - 1)
    path = [[i * 30, round(track[n][i][0], 3), round(track[n][i][1], 3)] for i in range(max(0, i_a), i_b + 1) if track[n][i]]
    pl = next(p for p in dump['players'] if p['name'].split('#')[0] == n)
    stel_t = next((it['t'] for it in bought(n, 0, 99999) if it['id'] == 'stel'), None)
    evs = []
    home_q = (sp[n]['x'], sp[n]['y'])
    for ms, slot, kind, ux, uy in pl.get('uses', []):
        t = ms / 1000
        if kind != 'unit' or ux is None or stel_t is None or t < stel_t or not (path[0][0] <= t <= path[-1][0] + 30): continue
        q = (C['kx'] * ux + C['bx'], C['ky'] * uy + C['by'])
        prev = next((track[n][j] for j in range(int(t // 30) - (0 if t % 30 >= 20 else 1), -1, -1) if j < len(track[n]) and track[n][j]), None)
        mine_side = min(sp.values(), key=lambda b: dist(q, (b['x'], b['y'])))
        # a unit-target item use far from the hero, landing on own team's ground, is the Staff carrying them there
        if prev and dist(prev, q) > 0.3 and mine_side['team'] == team[n] and not any(e_['kind'] == 'staff' and t - e_['t'] < 45 for e_ in evs):
            tps = sum(1 for it_ in (e for p_ in mk['players'] if p_['name'] == n for e in p_['events'] if e['k'] == 'item' and e['id'] == 'stwp') if it_['ms'] / 1000 < t)
            evs.append({'t': round(t), 'kind': 'staff', 'tp': tps > 0, 'fromAt': place(prev, n, t), 'x': round(q[0], 3), 'y': round(q[1], 3), 'from': [round(prev[0], 3), round(prev[1], 3)],
                        'to': 'home' if dist(q, home_q) < 0.16 else place(q, n, t)})
    for it in bought(n, path[0][0], path[-1][0] + 30):
        q = pos(n, it['t'] // 30)
        # only purchases made at a sale away from home: that pins the hero to a Goblin Merchant on the map
        if q and dist(q, home_q) > 0.16 and any(abs(x['t'] - it['t']) < 20 for x in sales): evs.append({'t': it['t'], 'kind': 'shop', 'x': round(q[0], 3), 'y': round(q[1], 3), 'id': it['id'], 'name': it['name']})
    for x in sales:
        q = pos(n, x['t'] // 30)
        if q and path[0][0] <= x['t'] <= path[-1][0] + 30: evs.append({'t': x['t'], 'kind': 'sell', 'x': round(q[0], 3), 'y': round(q[1], 3), 'shop': x['shop']})
    # stops in order, for the step text: where they went, who came to meet them, and the jumps
    stops = []
    staffs = [e_ for e_ in evs if e_['kind'] == 'staff']
    for r_ in route:
        if any(0 <= e_['t'] - r_['t'] <= 30 and r_['at'] in (e_['to'], 'home') for e_ in staffs): continue  # the Staff landing is the stop
        ally_ground = r_['at'] == 'home' or any(f"{x}'s" in r_['at'] for x in names if team[x] == team[n])
        hq0 = track[n][r_['t'] // 30]
        if ally_ground and not next((f for f in fights if f['t0'] <= r_['t'] < f['t1'] + 30 and hq0 and dist(hq0, (f['x'], f['y'])) < 0.28), None): continue
        lab = 'home' if r_['at'] == 'home' else r_['at']
        hq = track[n][r_['t'] // 30]
        enemy_ground = any(x in r_['at'] for x in names if team[x] != team[n])
        cr = [] if enemy_ground else [c for c in op[n]['camps'] if r_['t'] - 15 <= c['t'] < r_['t1'] + 30 and hq and dist(hq, (c['x'], c['y'])) < 0.15]
        # team fights he was part of, and hero levels gained here (the replay has no kill events; a level-up
        # on enemy ground with enemy heroes around is the nearest sign of a hero kill)
        fx = next((f for f in fights if f['t0'] <= r_['t'] < f['t1'] + 30 and hq and dist(hq, (f['x'], f['y'])) < 0.28), None)
        lv0 = sum(1 for h in pl['heroes'] for o_ in h['order'] if o_.get('type') == 'ability' and o_['time'] / 1000 <= r_['t'])
        lv1 = sum(1 for h in pl['heroes'] for o_ in h['order'] if o_.get('type') == 'ability' and o_['time'] / 1000 <= r_['t1'] + 15)
        r_['lv'] = lv1 - lv0
        bits = ([f"{join(r_['met'])} came"] if r_['met'] else []) + ([f"creeped {nn(len(cr), 'camp')}"] if cr else []) \
            + (["in the team fight"] if fx else []) + ([f"+{nn(lv1 - lv0, 'hero level')}"] if lv1 > lv0 else [])
        r_['note'] = ', '.join(bits)
        if hq: r_['x'], r_['y'] = round(hq[0], 3), round(hq[1], 3); r_['show'] = True
        own = next((x for x in names if r_['at'] == f"{x}'s base"), None)
        if own: r_['x'], r_['y'] = sp[own]['x'], sp[own]['y']
        ex_ = next((e for e in expos if r_['at'] == f"{e['name']}'s {ordinal(e)}"), None)
        if ex_: r_['x'], r_['y'] = ex_['x'], ex_['y']
        stops.append((r_['t'], f"{mm(r_['t'])} {lab}" + (f" ({r_['note']})" if bits else '')))
    for e_ in evs:
        if e_['kind'] == 'staff': stops.append((e_['t'], f"{mm(e_['t'])} Staff to {e_['to']}"))
    stops.sort()
    # camping: enemy heroes pulled into the raider's path, and what it did to their creeping
    held = Counter(o for r_ in route for o in r_['met'] for _ in range((r_['t1'] - r_['t']) // 30))
    cost['chase'] = sum(1 for r_ in route if r_.get('show') and r_['met']); cost['stops'] = sum(1 for r_ in route if r_.get('show'))
    if held:
        o, k = held.most_common(1)[0]
        signs.insert(0, f"{join([x for x, _ in held.most_common()])} came after him instead of creeping")
    lvl = lambda x, t: sum(1 for h in next(p for p in dump['players'] if p['name'].split('#')[0] == x)['heroes'][:1] for o_ in h['order'] if o_.get('type') == 'ability' and o_['time'] / 1000 <= t)
    cut_t = min(visits[-1][0], 720)
    opp = [x for x in names if team[x] != team[n]]
    lv_at = {x: lvl(x, cut_t) for x in opp}
    camps7 = {x: len(op[x]['camps']) for x in opp}
    low = min(opp, key=lambda x: (lv_at[x], camps7[x]))
    others = [x for x in opp if x != low]
    if lv_at[low] < min(lv_at[x] for x in others):
        signs.append(f"{low}'s first hero was level {lv_at[low]} at {mm(cut_t)}, behind every teammate ({', '.join(f'{x} {lv_at[x]}' for x in others)}), with {nn(camps7[low], 'camp')} creeped before 7:00")
    if also[team[n]]: txt += f" {join([f'{x} ({mm(len(RV[x]) * 30)})' for x in also[team[n]]])} also spent time raiding."
    txt += f" What it did to {TN[3 - team[n]]}:" if signs else f" No sign it cost {TN[3 - team[n]]} anything: no expansion had to be rebuilt."
    marks = sorted([{'kind': 'stop', 't': r_['t'], 'x': r_['x'], 'y': r_['y'], 'label': r_['at'], 'note': r_.get('note', '')} for r_ in route if r_.get('show')]
                   + [{'kind': 'staff', 't': e_['t'], 'x': e_['x'], 'y': e_['y'], 'from': e_['from'], 'note': '',
                       'label': ('Staff or TP' if e_['tp'] else 'Staff') + f" to {e_['to']}" + (f" from {e_['fromAt']}" if e_['fromAt'] != 'home' else '')} for e_ in evs if e_['kind'] == 'staff'], key=lambda m: m['t'])
    for k_, m in enumerate(marks): m['i'] = k_ + 1
    legs, cur_ = [], []
    for m in marks:
        if cur_ and m['t'] - cur_[-1]['t'] > 150: legs.append(cur_); cur_ = []
        cur_.append(m)
        if m['kind'] == 'staff': legs.append(cur_); cur_ = []
    if cur_: legs.append(cur_)
    leg_steps = []
    for k_, lg in enumerate(legs):
        a_, b_ = lg[0]['t'], lg[-1]['t'] + (0 if lg[-1]['kind'] == 'staff' else 30)
        met_ = sorted({o for m in lg for o in names if team[o] != team[n] and o in m['note']})
        hit = [m['label'] for m in lg if m['kind'] == 'stop' and any(x in m['label'] for x in names if team[x] != team[n])]
        lt = (f"Raided {join(list(dict.fromkeys(hit)))}." if hit else "Away from the enemy.") + (f" {join(met_)} came to meet him." if met_ else " Nobody came to meet him.")
        cr_ = [m for m in lg if 'creeped' in m['note']]
        if cr_: lt += f" Creeped on the way ({join(list(dict.fromkeys(m['label'] for m in cr_)))})."
        if lg[-1]['kind'] == 'staff': lt += f" Then {lg[-1]['label'].replace('Staff', 'the Staff', 1).replace(' to home', ' took him home', 1).replace(' to ', ' took him to ', 1)} at {mm(lg[-1]['t'])}."
        leg_steps.append({'kind': 'raids', 'sub': True, 'leg': k_, 'legT': [a_, b_], 'span': [a_, b_], 'title': f"{n}'s raids, trip {k_ + 1}", 'text': lt})
    raid_cost[n] = cost
    arc.append({'kind': 'raids', 'gear': gear, 'sales': sales, 'route': route, 'path': path, 'events': evs, 'marks': marks, 'title': f"{n}'s raids", 't0': visits[0][0] + 1, 't1': visits[-1][0], 'text': txt,
                'signs': signs, 'raider': n, 'visits': [{'t': t, 'target': v} for t, v in visits], 'icon': r['icon'], 'unit': mix[0] if mix else None})
    for ls in leg_steps: arc.append({**arc[-1], 'gear': [], 'sales': [], 'signs': [], **ls})
# towers: where and when. Towers at an expansion are normal; towers in the main early mean the main felt unsafe.
TW = json.load(open(f'out/towers-{M}.json'))
PID = {p['id']: p['name'].split('#')[0] for p in dump['players']}
towers, zigs = [], []
for pid_, ms, tid, x, y in TW:
    n = PID[pid_]; q = (C['kx'] * x + C['bx'], C['ky'] * y + C['by']); t = ms / 1000
    if tid in ('hhou', 'otrb'): continue
    if any(o['name'] == n and dist((o['x'], o['y']), q) < 0.015 and t - o['t'] < 20 for o in towers): continue
    home = (sp[n]['x'], sp[n]['y'])
    near_e = [e for e in expos if e['name'] == n and dist(q, (e['x'], e['y'])) < 0.08]
    where = 'main' if dist(q, home) < 0.08 else 'expo' if near_e else 'other'
    if tid == 'uzig' and t >= 120: zigs.append(where)
    if tid == 'uzig' and (where == 'main' or t < 120): continue  # undead farms in the main are supply, not towers
    towers.append({'name': n, 'team': team[n], 't': round(t), 'x': round(q[0], 3), 'y': round(q[1], 3), 'where': where, 'zig': tid == 'uzig'})
def raided(n, t):
    b = (sp[n]['x'], sp[n]['y']); i = int(t // 30)
    return [o for o in names if team[o] != team[n] and any(0 <= j < len(track[o]) and track[o][j] and dist(track[o][j], b) < 0.15 for j in (i - 2, i - 1, i, i + 1))]
tx = []
for n in names:
    early = [o for o in towers if o['name'] == n and o['where'] == 'main' and o['t'] < 480 and not o['zig']]
    if len(early) >= 3:
        who = sorted({r for o in early for r in raided(n, o['t'])})
        mate = next((m for m in LANES.get(lane.get(n), []) if m != n and team[m] == team[n]), None)
        away = mate and any(r['name'] == mate and r['t0'] <= early[-1]['t'] and r['t1'] >= early[0]['t'] - 60 for r in runs)
        why_t = (f", while {join(who)} was there." if who else
                 f": their lane partner {mate} was away raiding, so {n} held the lane alone." if away else ", before any attack came.")
        tx.append(f"{n} put {len(early)} towers in their main at {mm(early[0]['t'])}-{mm(early[-1]['t'])}" + why_t)
und = [n for n in names if RACE[n] == 'undead']
if und:
    z = [o for o in towers if o['zig'] and o['name'] in und]
    ze = [o for o in z if o['where'] == 'expo']
    up = sorted(round(e['ms'] / 1000) for p in mk['players'] if p['name'] in und for e in p['events'] if e['id'] in ('uzg1', 'uzg2'))
    if zigs and up and zigs.count('expo') > len(zigs) / 2:
        tx.append(f"The Undeads built most of their later Ziggurats (farms that can be upgraded to towers) at their expansions ({zigs.count('expo')} of {len(zigs)}), with the first tower upgrade at {mm(up[0])}: normal cover for a fast expansion, not a main under siege.")
for n in names:
    ex_t = [o for o in towers if o['name'] == n and o['where'] == 'expo' and not o['zig']]
    if len(ex_t) >= 8: tx.append(f"{n} put {len(ex_t)} towers at expansions.")
AURA_HERO = {'Archmage', 'Death Knight', 'Tauren Chieftain', 'Paladin', 'Priestess of the Moon', 'Keeper of the Grove', 'Dreadlord', 'Lich', 'Far Seer'}
# ganging up: 3+ enemy heroes in one player's base at once (from the 30s hero positions). Each episode records
# who came, who was already there to defend, and how fast the target's allies turned up.
gang = []
for n in names:
    home = (sp[n]['x'], sp[n]['y']); cur = None
    for i in range(N):
        foes = [o for o in names if team[o] != team[n] and i < len(track[o]) and track[o][i] and dist(track[o][i], home) < 0.2]
        if len(foes) >= 3 and LEFT_AT.get(n, 1e9) > i * 30:
            if cur and i - cur['i1'] <= 1: cur['i1'] = i; cur['foes'] |= set(foes)
            else: cur = {'target': n, 'i0': i, 'i1': i, 'foes': set(foes)}; gang.append(cur)
for g in gang:
    home = (sp[g['target']]['x'], sp[g['target']]['y'])
    mates = [o for o in names if team[o] == team[g['target']] and o != g['target']]
    near = lambda o, j: j < len(track[o]) and track[o][j] and dist(track[o][j], home) < 0.25
    g['there'] = [o for o in mates if near(o, g['i0'])]
    g['came'] = {o: next((j for j in range(g['i0'] + 1, g['i1'] + 3) if near(o, j)), None) for o in mates if o not in g['there']}
    g['t0'], g['t1'] = g['i0'] * 30, g['i1'] * 30 + 30
gang = [g for g in gang if g['t0'] >= 240]  # early pokes at a base are harass, covered by the raids step
if gang:
    lines = []
    for g in sorted(sorted(gang, key=lambda g: (-len(g['foes']), -(g['i1'] - g['i0'])))[:4], key=lambda g: g['t0']):
        came = [(o, j) for o, j in g['came'].items() if j is not None]; never = [o for o, j in g['came'].items() if j is None]
        txt_ = f"{mm(g['t0'])}: {len(g['foes'])} of {TN[3 - team[g['target']]]} on {g['target']}'s base ({join(sorted(g['foes']))})"
        txt_ += f"; {join(g['there'])} already there" if g['there'] else ''
        byj = {}
        for o, j in sorted(came, key=lambda x: x[1]): byj.setdefault(j, []).append(o)
        txt_ += "; " + '; '.join(f"{join(v)} arrived by {mm(j * 30)}" for j, v in byj.items()) if came else ''
        txt_ += f"; {join(never)} didn't come while it lasted" if never else ''
        lines.append(txt_ + '.')
    tally = Counter(g['target'] for g in gang)
    head = (f"{join([f'{n} ({c}x)' for n, c in tally.most_common(2)])} got ganged up on most. " if tally else '')
    arc.append({'kind': 'gang', 'title': 'Ganged up on', 't0': gang[0]['t0'], 't1': gang[-1]['t1'], 'text': head + ' '.join(lines),
                'gang': [{'target': g['target'], 'team': team[g['target']], 't0': g['t0'], 'foes': sorted(g['foes'])} for g in gang]})
# teamwork: who creeped together, who held while a lane partner lamed, whose armies overlapped, who fed whom
hst = next((a for a in arc if a['kind'] == 'heroes'), None)
if hst:
    tw_lines = []
    for t in (1, 2):
        bits = []
        for a, b in [(a, b) for a, b in duo if a['team'] == t]:
            bits.append(f"{a['name']} and {b['name']} creeped together early")
        rn = lead_raider.get(t)
        if rn:
            mate = next((m for m in LANES.get(lane.get(rn), []) if m != rn and team[m] == team[rn]), None)
            if mate:
                ex2 = [e for e in expos if e['name'] == mate]
                tw_ = [o for o in towers if o['name'] == mate and o['where'] == 'main' and not o['zig'] and o['t'] < 480]
                held = ([f"expanded at {mm(ex2[0]['t'])}"] if ex2 else []) + ([f"took a 3rd at {mm(ex2[1]['t'])}"] if len(ex2) > 1 and ex2[1]['t'] < 720 else []) \
                    + ([f"towered their main ({len(tw_)} towers)"] if len(tw_) >= 3 else [])
                if held: bits.append(f"while {rn} lamed, lane partner {mate} held the lane alone and " + join(held))
        rows_t = [r for r in hst['heroRows'] if r['team'] == t and r['army']]
        main_u = Counter(u['id'] for r in rows_t for u in r['army'][:2])
        BASIC = {'hfoo', 'hrif', 'ogru', 'ohun', 'otbk', 'ugho', 'ucry', 'earc', 'esen', 'edry'}
        shared = [i for i, c in main_u.items() if c >= 2 and i not in BASIC]
        for i in shared:
            who_ = [r['name'] for r in rows_t if any(u['id'] == i for u in r['army'][:2])]
            un = next(u['unit'] for r in rows_t for u in r['army'] if u['id'] == i)
            bits.append(f"{join(who_)} {every(len(who_))} built {plural(2, un)}, so their armies overlapped")
        if not shared and len(rows_t) >= 3: bits.append("no two players doubled up on the same specialist unit")
        # same hero twice on one side: auras don't stack and the two compete for the same items and role
        hc = Counter(h['hero'] for r in hst['heroRows'] if r['team'] == t for h in r['heroes'][:1])
        for h_, c in hc.items():
            if c >= 2:
                who_ = [r['name'] for r in hst['heroRows'] if r['team'] == t and r['heroes'] and r['heroes'][0]['hero'] == h_]
                # same hero is only a clash if they built it the same way; a different first skill means a different job
                ABIL = json.load(open('out/abil.json'))
                first_sk = {}
                for x in who_:
                    pp = next(p_ for p_ in dump['players'] if p_['name'].split('#')[0] == x)
                    ab = [o['value'] for o in pp['heroes'][0]['order'] if o.get('type') == 'ability']
                    first_sk[x] = ABIL.get(ab[0], ab[0]).split(':')[-1] if ab else '?'
                JOB = {'Mirror Image': 'creeping', 'Wind Walk': 'harass', 'Critical Strike': 'damage'}
                same_lane = len({lane.get(x) for x in who_}) == 1
                if len(set(first_sk.values())) > 1:
                    bits.append(f"{join(who_)} both opened {h_} but built it differently ("
                                + ', '.join(f"{x} {first_sk[x]}" + (f" for {JOB[first_sk[x]]}" if first_sk[x] in JOB else '') for x in who_) + ")")
                else:
                    bits.append(f"{join(who_)} both opened {h_} with {first_sk[who_[0]]}" + (" in the same lane" if same_lane else '')
                                + (f"; two {h_} auras don't stack" if h_ in AURA_HERO else '') + ", so they doubled up rather than covering for each other")
        sent = sum(tr['gold'] + tr['lumber'] for p_ in dump['players'] if team.get(p_['name'].split('#')[0]) == t for tr in p_['transfers'])
        if sent >= 500: bits.append(f"they sent each other {sent / 1000:.1f}k gold and wood")
        if bits: tw_lines.append(f"{TN[t]}: " + '; '.join(bits) + '.')
        for r in rows_t: r['overlap'] = [i for i in shared if any(u['id'] == i for u in r['army'])]
    if tw_lines:
        arc.append({'kind': 'team', 'title': 'Teamwork', 't0': hst['t0'] + 2, 't1': hst['t1'], 'text': ' '.join(tw_lines), 'heroRows': hst['heroRows']})
if towers:
    if tx: arc.append({'kind': 'towers', 'title': 'Towers', 't0': min(o['t'] for o in towers if o['t'] > 120), 't1': 720, 'text': ' '.join(tx), 'towers': [o for o in towers if o['t'] <= 720]})
arc.sort(key=lambda st: st['t0'])
# fights: group everyone by where they were when it started, so you can see who was fighting whom
for st in arc:
    if st['kind'] != 'fight': continue
    i0 = st['t0'] // 30
    at = {n: pos(n, i0) for n in names}
    here = set(st['roster']['present'][1] + st['roster']['present'][2])
    clusters = [{'fight': True, 'pts': [], 'names': sorted(here, key=lambda n: team[n])}]
    for n in sorted((n for n in names if n not in here), key=lambda n: team[n]):
        c = next((c for c in clusters[1:] if any(dist(at[n], at[m]) < 0.22 for m in c['names'])), None)
        if c: c['names'].append(n)
        else: clusters.append({'fight': False, 'names': [n]})
    def cname(c):
        q = (sum(at[n][0] for n in c['names']) / len(c['names']), sum(at[n][1] for n in c['names']) / len(c['names']))
        b = min(sp.values(), key=lambda s2: dist(q, (s2['x'], s2['y'])))
        if dist(q, (b['x'], b['y'])) < 0.25: return f"{b['name']}'s base"
        return place(q, None, st['t0'])
    st['groups'] = [{'place': 'At the fight' if c['fight'] else cname(c), 'fight': c['fight'],
                     'blue': [n for n in c['names'] if team[n] == 1], 'red': [n for n in c['names'] if team[n] == 2]} for c in clusters]
    for g in st['groups']:
        for k in ('place',): g[k] = g[k].replace('Team 1', 'Blue').replace('Team 2', 'Red')
subs = []
for st in arc:
    subs.append(st)
    if st['kind'] == 'fight' and len(st.get('groups', [])) > 1:
        for gi, g in enumerate(st['groups']):
            if g['fight']: continue
            ppl = g['blue'] + g['red']
            # skip groups with nothing to say: one side only, nobody raiding, everyone at the fight within 30s
            miss_ = {m['name']: m for m in st['roster']['missing']}
            def quick(n):
                m = miss_.get(n)
                if not m or not m.get('back') or 'raid' in (m.get('where') or ''): return False
                bm, bs = m['back'].split(':'); return int(bm) * 60 + int(bs) - st['t0'] <= 30
            if not (g['blue'] and g['red']) and all(quick(n) for n in ppl): continue
            parts = []
            for n in ppl:
                m = st['army_mix'].get(n) or []
                miss = next((x for x in st['roster']['missing'] if x['name'] == n), None)
                where = miss['where'] if miss else ''
                if where and not where.startswith(('raiding', 'at ', 'in ')): where = 'at ' + where
                ret = f", reached the fight at {miss['back']}" if miss and miss.get('back') else ", never joined the fight"
                AIR = {'ufro', 'ugar', 'ubsp', 'hgry', 'hdhw', 'owyv', 'otbr', 'ehip', 'echm', 'efdr'}
                AA = {'hgyr', 'hrif', 'ohun', 'otbk', 'ucry', 'earc', 'edry', 'ehip', 'otbr', 'owyv', 'ugar', 'hdhw', 'efdr'}
                if m and m[0]['id'] in AIR and not g['fight']:
                    foes = st['roster']['present'][3 - team[n]]
                    aa = [(f, u) for f in foes for u in st['army_mix'].get(f, []) if u['id'] in AA and u['n'] >= 5]
                    if aa:
                        f, u = max(aa, key=lambda x: x[1]['n'])
                        ret += f". {plural(2, m[0]['unit'])} are air, and the fight had {f}'s {u['n']} {plural(u['n'], u['unit'])}, which counter air: a likely reason to stay away"
                parts.append(f"{n}" + (f" ({m[0]['n']} {plural(m[0]['n'], m[0]['unit'])})" if m else '') + (f" {where}" if where else '') + ret + '.')
            casts = [u for p_ in dump['players'] if p_['name'].split('#')[0] in ppl for ms, c in p_.get('ults', []) if st['t0'] - 20 <= ms / 1000 <= st['t1'] + 60
                     for u in [{'name': p_['name'].split('#')[0], 'team': team[p_['name'].split('#')[0]], 'code': c, 'ult': ULT_NAME.get(c, c), 't': round(ms / 1000)}]]
            if g['blue'] and g['red']:
                parts = [f"A second fight at the same time: {join(g['blue'])} v {join(g['red'])}."] + [x.replace(', never joined the fight', '') for x in parts]
            subs.append({**st, 'title': f"Meanwhile at {g['place']}", 'text': ' '.join(parts), 'focusGroup': gi, 'sub': True, 'note': None, 'ults': casts})
arc = subs
# fight text: who came, who held, who turned up late, and who was elsewhere
def fight_text(st):
    pres, miss = st['roster']['present'], st['roster']['missing']
    owner = next((n for n in names if f"{n}'s base" in st['title']), None)
    att = 3 - team[owner] if owner else None
    def side(t, verb_):
        ps = pres[t] if isinstance(pres, dict) and t in pres else pres.get(str(t), [])
        k = sum(1 for n in names if team[n] == t)
        who_ = f"all {k}" if len(ps) == k else join(ps) if ps else 'nobody'
        late = [m for m in miss if m['team'] == t and m.get('back')]
        gone = [m for m in miss if m['team'] == t and not m.get('back')]
        out = f"{TN[t]} {verb_} with {who_}" if verb_ else f"{join(ps)} defended"
        byt = {}
        for m in late: byt.setdefault(m['back'], []).append(m['name'])
        if late: out += '; ' + '; '.join(f"{join(v)} joined at {k}" for k, v in byt.items())
        quit_ = [m for m in gone if m['where'] == 'had left the game']; away = [m for m in gone if m not in quit_]
        if away: out += '; ' + join([f"{m['name']} was {m['where'] if m['where'].startswith(('raiding', 'at ', 'in ')) else 'at ' + m['where']}" for m in away]) + ' and never came'
        if quit_: out += '; ' + join([m['name'] for m in quit_]) + (' had' if len(quit_) > 1 else ' had') + ' already left the game'
        return out
    n1, n2 = len(pres.get(1, pres.get('1', []))), len(pres.get(2, pres.get('2', [])))
    there = set(pres.get(1, []) + pres.get(2, []))
    lvsum = lambda hs: sum(h['lv'] for h in hs)
    gain = {t_: sum(lvsum(st['heroes'][x]['after']) - lvsum(st['heroes'][x]['before']) for x in there if team[x] == t_) for t_ in (1, 2)}
    sp_ = {t_: st['army'][t_]['after'] for t_ in (1, 2)}
    reb = [e for e in expos for t in e['times'][1:] if st['t0'] <= t <= st['t1'] + 180 and dist((e['x'], e['y']), (st['fx'], st['fy'])) < 0.3]
    res = f" Result: heroes there at the start gained {TN[1]} {gain[1]} levels, {TN[2]} {gain[2]}"
    pass  # spending after a fight reads as both 'stronger' and 'rebuilding losses'; left out
    if reb: res += '; ' + join([f"{e['name']} had to rebuild their {ordinal(e)}" for e in reb])
    res += '.'
    if n1 + n2 == len(names): return f"Everyone was there: {n1}v{n2}." + res
    if att:
        return f"{n1}v{n2} at the start. " + side(att, 'came') + '. ' + side(3 - att, '') + '.' + res
    return f"{n1}v{n2} at the start. " + side(1, 'fought') + '. ' + side(2, 'fought') + '.' + res
for st in arc:
    if st['kind'] == 'fight' and not st.get('sub'): st['text'] = fight_text(st)
for st in arc:
    for k in ('title', 'text', 'note'):
        if st.get(k): st[k] = st[k].replace('Team 1', 'Blue').replace('Team 2', 'Red')
TM = lambda t, k: sum(p[k] for p in mk['players'] if team[p['name']] == t)
W = next(t for t in (1, 2) if any(p['won'] for p in mk['players'] if team[p['name']] == t)); Lz = 3 - W
k_ = lambda v: f"{v / 1000:.1f}k"
rows_w = []
def row(label, a, b, fmt, better='high', even=0.05):
    d = (a - b) / max(a, b, 1)
    edge = 0 if abs(d) < even else (1 if (d > 0) == (better == 'high') else 2)
    rows_w.append({'label': label, 'v': {1: fmt(a), 2: fmt(b)}, 'edge': edge})
    return edge
gold = {t: TM(t, 'goldMined') + TM(t, 'woodMined') for t in (1, 2)}
row('Gold and wood mined', gold[1], gold[2], k_)
upk = {t: TM(t, 'upkeepLost') for t in (1, 2)}
row('Gold lost to upkeep', upk[1], upk[2], k_, 'low')
hk = {t: TM(t, 'heroKills') for t in (1, 2)}
row('Heroes killed', hk[1], hk[2], str, even=0.2)
xp = {t: TM(t, 'xp') for t in (1, 2)}
row('Hero XP', xp[1], xp[2], k_)
TOWERS = {'uzg1', 'uzg2', 'hgtw', 'hctw', 'hatw', 'hwtw', 'owtw', 'etrp'}
def spend(t, f): return sum(e['g'] + e['w'] for p in mk['players'] if team[p['name']] == t for e in p['events'] if f(e))
army_sp = {t: spend(t, lambda e: e['k'] == 'unit' and e['name'] not in WORKER) for t in (1, 2)}
row('Spent on army', army_sp[1], army_sp[2], k_, even=0.04)
tower_sp = {t: spend(t, lambda e: e['id'] in TOWERS) for t in (1, 2)}
row('Spent on towers', tower_sp[1], tower_sp[2], k_, 'low', even=0.1)
uk = {t: TM(t, 'kills') for t in (1, 2)}
row('Units killed', uk[1], uk[2], str)
lastf = [s for s in arc if s['kind'] == 'fight' and not s.get('sub')][-1]
row('At the final fight', len(lastf['roster']['present'][1]), len(lastf['roster']['present'][2]), str, even=0.01)
wn, ln = ('Blue', 'Red') if W == 1 else ('Red', 'Blue')
won = [r['label'].lower() for r in rows_w if r['edge'] == W]
lost = [r['label'].lower() for r in rows_w if r['edge'] == Lz]
evn = [r['label'].lower() for r in rows_w if r['edge'] == 0]
topk = max((p for p in mk['players'] if team[p['name']] == W), key=lambda p: p['heroKills'])
why = []
if hk[W] >= 2 * max(hk[Lz], 1): why.append(f"{wn} won the hero war: {hk[W]} hero kills to {hk[Lz]}, " + (f"and {round(100 * (xp[W] / xp[Lz] - 1))}% more hero XP." if xp[W] > xp[Lz] * 1.05 else "with about the same hero XP.") + f" {topk['name']} alone killed {topk['heroKills']}.")
if 'gold and wood mined' in evn: why.append(f"It wasn't the economy: both teams mined about {k_(TM(1, 'goldMined'))} gold and {k_(TM(1, 'woodMined'))} wood.")
if upk[Lz] > upk[W] * 1.2: why.append(f"{ln} lost {k_(upk[Lz] - upk[W])} more gold to upkeep, so the same mining bought them less.")
if uk[Lz] > uk[W]: why.append(f"{ln} actually killed more units ({uk[Lz]} to {uk[W]}), so they traded armies fine" + (" but kept losing heroes." if hk[W] > hk[Lz] else "."))
missing = [m['name'] for m in lastf['roster']['missing'] if team[m['name']] == Lz]
if missing and len(lastf['roster']['present'][W]) > len(lastf['roster']['present'][Lz]): why.append(f"In the final fight {join(missing)} {verb(missing)} elsewhere, so {wn} went in {len(lastf['roster']['present'][W])}v{len(lastf['roster']['present'][Lz])}.")
heroLv = {}
for n in names:
    heroLv[n] = hero_levels(n, ins['durationSec'])
# standouts: best and worst player on each line, as the scoreboard does
outs = []
for key, label, hi in (('heroKills', 'hero kills', True), ('goldMined', 'gold mined', True), ('upkeepLost', 'gold lost to upkeep', False), ('kills', 'units killed', True)):
    ps = sorted(mk['players'], key=lambda p: p[key], reverse=hi)
    fmt = (lambda v: f"{v / 1000:.1f}k") if key in ('goldMined', 'upkeepLost') else str
    outs.append({'name': ps[0]['name'], 'team': team[ps[0]['name']], 'good': True, 'text': f"{fmt(ps[0][key])} {label}, most" if hi else f"{fmt(ps[0][key])} {label}, least"})
    outs.append({'name': ps[-1]['name'], 'team': team[ps[-1]['name']], 'good': False, 'text': f"{fmt(ps[-1][key])} {label}, least" if hi else f"{fmt(ps[-1][key])} {label}, most"})
for m in lastf['roster']['missing']:
    outs.append({'name': m['name'], 'team': team[m['name']], 'good': False, 'text': 'missed the final fight'})
# why they won, told on the scoreboard: one step per line of the board, the rest dimmed
at_final = {n: n not in [m['name'] for m in lastf['roster']['missing']] for n in names}
ins['board'] = [{'name': p['name'], 'team': team[p['name']], 'race': p['race'], 'heroKills': p['heroKills'], 'xp': p['xp'],
                 'won': p['won'], 'goldMined': p['goldMined'], 'netGold': p['goldMined'] - p['upkeepLost'], 'woodMined': p['woodMined'], 'upkeepLost': p['upkeepLost'], 'kills': p['kills'],
                 'largestArmy': p['largestArmy'], 'final': at_final[p['name']],
                 'heroes': [{'icon': next((v for kk, v in ICON.items() if HN.get(kk) == h['hero']), None), 'hero': h['hero'], 'lv': h['lv']} for h in hero_levels(p['name'], ins['durationSec'])]} for p in mk['players']]
best = lambda k, hi=True: (max if hi else min)(mk['players'], key=lambda p: p[k])['name']
T_ = ins['durationSec']
B = []
EDGE0 = lambda a, b, tol: 0 if abs(a - b) < tol * max(a, b, 1) else (1 if a > b else 2)
hw = f"Hero kills were close: {hk[W]} to {hk[Lz]}." if EDGE0(hk[1], hk[2], 0.2) == 0 else f"{wn} won the hero war: {hk[W]} hero kills to {hk[Lz]}" + (f", and {round(100 * (xp[W] / xp[Lz] - 1))}% more hero XP." if xp[W] > xp[Lz] * 1.05 else ".") if hk[W] > hk[Lz] else (f"Hero kills were level: {hk[W]} each." if hk[W] == hk[Lz] else f"{ln} killed more heroes ({hk[Lz]} to {hk[W]}), so the heroes didn't decide it.")
kxp = best('heroKills'); mates_ = [p for p in mk['players'] if team[p['name']] == team[kxp]]
xp_note = (f" {kxp} killed the most ({max(p['heroKills'] for p in mk['players'])}) but had the least hero XP on {TN[team[kxp]]}: XP also comes from creeping" + (', and they spent the early game raiding instead.' if kxp in lead_raider.values() else '.') if min(mates_, key=lambda p: p['xp'])['name'] == kxp
           else f" Most hero kills: {join([p['name'] for p in mk['players'] if p['heroKills'] == max(q['heroKills'] for q in mk['players'])])} ({max(p['heroKills'] for p in mk['players'])}).")
# each step says who actually had the edge on it: only the winner's edges are titled "Why X won"
EDGE = lambda a, b, tol: 0 if abs(a - b) < tol * max(a, b, 1) else (1 if a > b else 2)
B.append({'title': 'Heroes', 'edge': EDGE(hk[1], hk[2], 0.2), 'rows': ['heroKills', 'xp'], 'focus': [kxp], 'text': hw + xp_note})
# gold decides most games; wood only gets a mention when one team was clearly short of it.
# Net gold = mined minus what upkeep took: the gold a team actually had to spend.
gm = {t: TM(t, 'goldMined') for t in (1, 2)}; wd = {t: TM(t, 'woodMined') for t in (1, 2)}
net = {t: gm[t] - upk[t] for t in (1, 2)}
hiG = 1 if gm[1] >= gm[2] else 2; hiN = 1 if net[1] >= net[2] else 2
eco = (f"Gold mined was even ({k_(gm[1])} to {k_(gm[2])})" if abs(gm[1] - gm[2]) < 0.05 * max(gm.values())
       else f"{TN[hiG]} mined more gold ({k_(gm[hiG])} to {k_(gm[3 - hiG])})")
if abs(upk[1] - upk[2]) >= 1500:
    hiU = 1 if upk[1] > upk[2] else 2
    eco += f", but {TN[hiU]} lost {k_(upk[hiU] - upk[3 - hiU])} more to upkeep, so " + (
        f"after upkeep both had about the same to spend ({k_(net[1])} to {k_(net[2])})." if abs(net[1] - net[2]) < 1000 else
        f"after upkeep {TN[hiN]} had {k_(net[hiN] - net[3 - hiN])} more gold to spend ({k_(net[hiN])} to {k_(net[3 - hiN])}).")
else:
    eco += '.'
wlo = 1 if wd[1] < wd[2] else 2
wood_big = wd[3 - wlo] > 1.25 * wd[wlo]
if wood_big:
    eco += f" Wood was lopsided: {TN[wlo]} cut {round(100 * (1 - wd[wlo] / wd[3 - wlo]))}% less ({k_(wd[wlo])} to {k_(wd[3 - wlo])})."
B.append({'title': 'Economy', 'edge': EDGE(net[1], net[2], 0.05), 'rows': ['goldMined', 'upkeepLost', 'netGold'] + (['woodMined'] if wood_big else []), 'focus': [best('goldMined'), best('upkeepLost')], 'text': eco + f" {best('goldMined')} mined the most gold; {best('upkeepLost')} lost the most to upkeep."})
arm = (f"{ln} actually killed more units ({uk[Lz]} to {uk[W]}), so they traded armies fine" + (" but kept losing heroes." if hk[W] > hk[Lz] else ".")) if uk[Lz] > uk[W] else f"{wn} also won the army trades: {uk[W]} units killed to {uk[Lz]}."
B.append({'title': 'Armies', 'edge': EDGE(uk[1], uk[2], 0.08), 'rows': ['kills', 'largestArmy'], 'focus': [best('kills'), best('largestArmy')], 'text': arm + f" Largest army: {best('largestArmy')} ({TN[team[best('largestArmy')]]})."})
# laming: what the raids cost the side being raided, and what each side spent on towers.
# The replay has no kill events, so these are the traces raids leave: workers re-made right after a visit,
# expansions re-ordered, enemy hero time spent chasing the raider instead of creeping.
TOWER = {'uzg1', 'uzg2', 'hgtw', 'hctw', 'hatw', 'owtw', 'etrp'}
tow = {t: sum(e['g'] + e['w'] for p in mk['players'] if team[p['name']] == t for e in p['events'] if e['id'] in TOWER) for t in (1, 2)}
if raid_cost:
    lame = {t: {'workers': 0, 'rebuilt': [], 'chase': 0} for t in (1, 2)}  # cost suffered BY team t
    for rn, c in raid_cost.items():
        v = 3 - team[rn]
        lame[v]['workers'] += c['workers']; lame[v]['rebuilt'] += c['rebuilt']; lame[v]['chase'] += c['chase']
    parts = []
    for rn, c in raid_cost.items():
        v = 3 - team[rn]
        bits = ([f"{nn(c['workers'], 'worker')} re-made"] if c['workers'] else []) + ([f"{join(c['rebuilt'])} rebuilt"] if c['rebuilt'] else []) \
            + ([f"{TN[v]} heroes came after him at {c['chase']} of his {c['stops']} stops instead of creeping"] if c['chase'] else [])
        parts.append(f"{rn}'s laming cost {TN[v]}: " + (join(bits) if bits else 'nothing the replay can show') + '.')
    # Town Portals bought (350 gold each, usually to get home to a lamed base) and repair orders (the replay has the
    # order but not what it cost)
    tpg = {t: sum(e['g'] for p in mk['players'] if team[p['name']] == t for e in p['events'] if e['id'] == 'stwp') for t in (1, 2)}
    rep_n = {t: sum(len(p_.get('repairs', [])) for p_ in dump['players'] if team.get(p_['name'].split('#')[0]) == t) for t in (1, 2)}
    if tpg[1] + tpg[2]:
        hiP = 1 if tpg[1] > tpg[2] else 2
        parts.append(f"Town Portals: {TN[1]} {k_(tpg[1])} ({tpg[1] // 350}), {TN[2]} {k_(tpg[2])} ({tpg[2] // 350})" + (f", {k_(tpg[hiP] - tpg[3 - hiP])} more gold on TPs for {TN[hiP]}." if abs(tpg[1] - tpg[2]) >= 1000 else '.'))
    if rep_n[1] + rep_n[2]:
        und_t = [TN[t] for t in (1, 2) if sum(1 for n in names if team[n] == t and RACE[n] == 'undead') >= 2]
        parts.append(f"Repair orders: {TN[1]} {rep_n[1]}, {TN[2]} {rep_n[2]}" + (f" (Undead can't repair, so {join(und_t)} had little to give)." if und_t else '.'))
    hiT = 1 if tow[1] > tow[2] else 2
    parts.append(f"Towers: {TN[1]} spent {k_(tow[1])}, {TN[2]} {k_(tow[2])}" + (f", {k_(tow[hiT] - tow[3 - hiT])} more gold {TN[hiT]} didn't put into army." if abs(tow[1] - tow[2]) >= 1000 else '.'))
    hurt = {t: lame[t]['chase'] + lame[t]['workers'] + 3 * len(lame[t]['rebuilt']) for t in (1, 2)}  # stops answered, workers, bases  # rough: minutes, workers, bases
    B.append({'title': 'Laming', 'edge': EDGE(hurt[2], hurt[1], 0.3) if max(hurt.values()) >= 3 else 0, 'rows': [], 'focus': list(raid_cost), 'text': ' '.join(parts),
              'lame': {'chase': [lame[1]['chase'], lame[2]['chase']], 'workers': [lame[1]['workers'], lame[2]['workers']],
                       'rebuilt': [len(lame[1]['rebuilt']), len(lame[2]['rebuilt'])], 'towers': [tow[1], tow[2]],
                       'tps': [tpg[1], tpg[2]], 'repairs': [rep_n[1], rep_n[2]]}})
allmiss = [m['name'] for m in lastf['roster']['missing']]
# was it over before the final fight? the spend lead stayed with the winner from some minute on
Ld = ins['lead']; sgn = 1 if W == 1 else -1
since = next((i for i in range(len(Ld)) if all(v * sgn > 0 for v in Ld[i:])), None)
decided_note = ''
if since is not None and lastf['t0'] / 60 - since >= 8:
    pk = max(range(len(Ld)), key=lambda i: Ld[i] * sgn)
    decided_note = (f" It was probably decided well before this: {wn} had led on gold and wood spent every minute since {since}:00,"
                    f" by up to {abs(Ld[pk]):,} at {pk}:00.")
pw, pl = len(lastf['roster']['present'][W]), len(lastf['roster']['present'][Lz])
if allmiss and pw != pl:
    B.append({'title': 'The final fight', 'edge': W if pw > pl else Lz if pl > pw else 0, 'rows': ['final'], 'focus': allmiss,
              'text': f"{join(allmiss)} {verb(allmiss)} elsewhere when it started, so it began {wn} {pw} v {ln} {pl}."
                      + (f" {wn} won it outnumbered." if pl > pw else '') + decided_note})
for k_i, b in enumerate(B):
    ed = b.get('edge', 0)
    lose_ph = f"{ln} had more players there" if b['title'] == 'The final fight' else f"{ln} came out ahead"
    if b['title'] == 'Laming' and ed == 0 and max(hurt.values()) < 3:
        arc.append({'kind': 'board', 't0': T_, 't1': T_, **b, 'title': 'Laming: little effect', 'sub': k_i > 0}); continue
    ttl = f"Why {wn} won: {b['title'].lower()}" if ed == W else f"{b['title']}: {lose_ph}" if ed == Lz else f"{b['title']}: even"
    arc.append({'kind': 'board', 't0': T_, 't1': T_, **b, 'title': ttl, 'sub': k_i > 0})
# spawns: lane matchups by MMR, and arranged teams (AT members share one team MMR)
MMR = {p['name']: p['mmr'] for p in mk['players']}
for st in arc:
    if st['kind'] != 'spawns': continue
    ats = []
    for t in (1, 2):
        c = Counter(MMR[n] for n in names if team[n] == t)
        for v, k in c.items():
            if k >= 2: ats.append({'team': t, 'names': [n for n in names if team[n] == t and MMR[n] == v], 'mmr': v})
    st['ats'] = ats
    lanes = []
    for ln, ps in st['lanes'].items():
        avg = lambda xs: round(sum(v for v in xs if v) / max(1, sum(1 for v in xs if v)))
        b, r = avg([MMR[n] for n in ps[:len(ps) // 2]]), avg([MMR[n] for n in ps[len(ps) // 2:]])
        lanes.append({'lane': ln, 'blue': b, 'red': r})
    st['laneMmr'] = {l['lane']: l for l in lanes}
    big = max(lanes, key=lambda l: abs(l['blue'] - l['red']))
    txt = ''
    if abs(big['blue'] - big['red']) >= 150:
        txt += f"The {big['lane']} lane was the mismatch: Blue {big['blue']} v Red {big['red']} average MMR."
    else:
        txt += "Both lanes were even on MMR: " + ', '.join(f"{l['lane']} {l['blue']} v {l['red']}" for l in lanes) + "."
    for a in ats:
        txt += f" {join(a['names'])} queued together as an arranged team."
    st['text'] = (st['text'].split(' ' + LANE_TXT)[0] + ' ' + txt.strip()).strip()
end_t = max(p['timePlayed'] for p in dump['players']) / 1000
leavers = sorted([(p['name'].split('#')[0], round(p['timePlayed'] / 1000)) for p in dump['players'] if end_t - p['timePlayed'] / 1000 > 60], key=lambda x: x[1])
ins['leavers'] = [{'name': n, 'team': team[n], 't': t, 'early': round(end_t - t)} for n, t in leavers]
if leavers:
    lt = []
    for t_ in (1, 2):
        ls = [(n, t) for n, t in leavers if team[n] == t_]
        if not ls: continue
        left_n = sum(1 for n in names if team[n] == t_) - len(ls)
        lt.append(f"{join([f'{n} at {mm(t)}' for n, t in ls])} left {TN[t_]} early" + (f", so {TN[t_]} played the last {gap(round(end_t - ls[-1][1]))} {left_n}v{sum(1 for n in names if team[n] != t_) - sum(1 for n, _ in leavers if team[n] != t_)}" if left_n else ''))
    lv_step = {'kind': 'leave', 'title': 'Leavers', 't0': leavers[0][1], 't1': round(end_t), 'text': '. '.join(lt) + '.'}
    arc.insert(next((i for i, a_ in enumerate(arc) if a_['kind'] == 'board' or a_['t0'] > lv_step['t0']), len(arc)), lv_step)
edges = {b['title']: b.get('edge', 0) for b in B}
why_s = []
if edges.get('Heroes') == W: why_s.append(f"{wn} killed {hk[W]} heroes to {hk[Lz]}")
if edges.get('Economy') == W: why_s.append(("" if why_s else f"{wn} ") + f"had {k_(net[W] - net[Lz])} more gold after upkeep")
if edges.get('Laming') == W and lead_raider.get(W): why_s.append(f"{lead_raider[W]}'s laming kept {TN[Lz]} busy")
arm_s = {0: 'while the armies traded about evenly', Lz: f"even though {TN[Lz]} killed more units", W: "and won the army trades too"}[edges.get('Armies', 0)]
if edges.get('Armies') == W and not why_s: why_s.append(f"{wn} won the army trades ({uk[W]} units killed to {uk[Lz]})"); arm_s = ''
against = ([f"{TN[Lz]} killing more heroes"] if edges.get('Heroes') == Lz else []) + ([f"{TN[Lz]} having more gold after upkeep"] if edges.get('Economy') == Lz else [])
short = f"In short: {wn} won. " + ((join(why_s) + (f", {arm_s}" if arm_s else '') + '.') if why_s else
                                    (f"{wn} won despite {join(against)}." if against else "No single stat on the board explains it."))
if against and why_s: short += f" That was despite {join(against)}." 
am_ = [n for n in allmiss if n not in LEFT_AT]
if allmiss and edges.get('The final fight') == W: short += (f" {join(am_)} {verb(am_)} missing from the final fight" if am_ else " The final fight") + (", and " + join([n for n in allmiss if n in LEFT_AT]) + " had already left" if len(am_) < len(allmiss) and am_ else (" came after " + join([n for n in allmiss if n in LEFT_AT]) + " had left" if not am_ else '')) + f", so it was {len(lastf['roster']['present'][W])}v{len(lastf['roster']['present'][Lz])}."
ls_lose = [n for n, _ in leavers if team[n] == Lz]
if ls_lose: short += f" {join(ls_lose)} left before the end." if any(n not in allmiss for n in ls_lose) else ''
if decided_note and since >= 5: short += f" {wn} led on spending every minute from {since}:00 on."
# MVP: the site's own rule (src/lib/matchNotes.js computeMvp: rank-sum over five stats, first player wins ties),
# so the badge on the scoreboard and the story agree; the reason is the stats they led and the fights they were in.
MVPK = [('heroKills', 'hero kills', lambda v: str(v)), ('xp', 'hero XP', lambda v: f"{v:,}"), ('goldMined', 'gold mined', lambda v: f"{v:,}"),
        ('kills', 'units killed', lambda v: str(v)), ('largestArmy', 'largest army', lambda v: str(v))]
ranksum = lambda p: sum(sum(1 for o in mk['players'] if o[k] <= p[k]) for k, _, _ in MVPK)
mvp = max(mk['players'], key=ranksum)
led = [f"most {lab} ({f(mvp[k])})" for k, lab, f in MVPK if mvp[k] == max(o[k] for o in mk['players']) and mvp[k] > 0]
bigf = [a_ for a_ in arc if a_['kind'] == 'fight' and not a_.get('sub')]
inf = sum(1 for a_ in bigf if mvp['name'] in a_['roster']['present'].get(team[mvp['name']], []) + [m['name'] for m in a_['roster']['missing'] if m.get('back')])
why_mvp = led[:2] + ([f"at {inf} of {len(bigf)} big fights"] if bigf else []) + ([f"the team's lamer"] if mvp['name'] in lead_raider.values() else [])
short += f" MVP: {mvp['name']} ({TN[team[mvp['name']]]}): {join(why_mvp)}." if why_mvp else f" MVP: {mvp['name']}."
ins['mvp'] = {'name': mvp['name'], 'team': team[mvp['name']], 'why': why_mvp}
arc.insert(0, {'kind': 'summary', 'title': 'In short', 't0': 0, 't1': ins['durationSec'], 'text': short.replace('In short: ', '')})
_m = json.load(open(f'out/match-{M}.json'))['match']
ins['mapName'] = _m.get('mapName'); ins['startTime'] = _m.get('startTime'); ins['endTime'] = _m.get('endTime')
# gold mines from the map file: some minimap images are bare terrain, so the page draws them
ins['mines'] = [[round(x, 3), round(y, 3)] for x, y in MINES]
# strength we can measure exactly: team hero levels (sum of every hero's level), Blue minus Red, per minute
ins['heroLead'] = [team_lv(1, m * 60) - team_lv(2, m * 60) for m in range(len(ins['lead']))]
ins['story'] = arc
json.dump(ins, open(F, 'w'), ensure_ascii=False, separators=(',', ':'))
print('\nARC')
for s in arc: print(s['title'], '|', s['text'], '|', s.get('note') or '')
