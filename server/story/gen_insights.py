"""Build the match-page replay fixture: spawns, fights, spend, feeding, tech, key moments (rule-based)."""
import json, sys, math
M = sys.argv[1]; OUT = sys.argv[2]
d = json.load(open(f'out/mock-{M}.json')); m = json.load(open(f'out/match-{M}.json'))['match']
TEAM = {}
for i, t in enumerate(m['teams']):
    for p in t['players']: TEAM[p['battleTag'].split('#')[0]] = i + 1
HALL = {'htow', 'ogre', 'unpl', 'etol'}
T2 = {'unp1', 'ostr', 'hkee', 'etoa'}; T3 = {'unp2', 'ofrt', 'hcas', 'etoe'}
ICON = {'Ucrl': 'cryptlord', 'Udea': 'deathknight', 'Ulic': 'lich', 'Udre': 'dreadlord', 'Nplh': 'pitlord', 'Hamg': 'archmage',
        'Hmkg': 'mountainking', 'Hpal': 'paladin', 'Hblm': 'bloodmage', 'Obla': 'blademaster', 'Oshd': 'shadowhunter',
        'Otch': 'taurenchieftain', 'Ofar': 'farseer', 'Ekee': 'keeperofthegrove', 'Edem': 'demonhunter', 'Emoo': 'priestessofthemoon',
        'Ewar': 'warden', 'Nbrn': 'bansheeranger', 'Nngs': 'seawitch', 'Npbm': 'pandarenbrewmaster', 'Nbst': 'beastmaster',
        'Ntin': 'tinker', 'Nalc': 'alchemist', 'Nfir': 'avatarofflame'}
sec = lambda ms: round(ms / 1000)
mmss = lambda s: f"{s // 60}:{s % 60:02d}"
P = d['players']
players = []
for p in P:
    ev = p['events']
    # undead expand by haunting a gold mine; their Necropolis orders are town halls or spares, not the expansion
    exp_ids = {'ugol'} if p['race'] == 'undead' else HALL
    halls = [sec(e['ms']) for e in ev if e['id'] in exp_ids]
    # an expansion order within 30s of the previous one is the same expansion re-clicked
    expos = []
    for s in halls:
        if not expos or s - expos[-1] > 30: expos.append(s)
    tech = [{'t': sec(h['order'][0][0]), 'kind': 'hero', 'icon': ICON.get(h['id'], 'unknown'), 'label': ICON.get(h['id'], h['id'])}
            for h in p['heroes'] if h['order']]
    tech += [{'t': s, 'kind': 'expo', 'label': 'Expansion'} for s in expos]
    if p['t2']: tech.append({'t': sec(p['t2']), 'kind': 'tier', 'label': 'Tier 2'})
    if p['t3']: tech.append({'t': sec(p['t3']), 'kind': 'tier', 'label': 'Tier 3'})
    tech.sort(key=lambda x: x['t'])
    players.append({'name': p['name'], 'tag': p['tag'], 'team': TEAM[p['name']], 'race': p['race'],
                    'spend': p['cumSpend'], 'tech': tech, 'expos': expos,
                    't2': sec(p['t2']) if p['t2'] else None, 't3': sec(p['t3']) if p['t3'] else None})
byName = {p['name']: p for p in players}
C = json.load(open(f'out/cal-{M}.json')); _b = d['bounds']
# prep's coords are normalised to the click spread; go back to world units, then to the minimap with the fitted calibration
cal = lambda x, y: (C['kx'] * (_b[0] + x * (_b[1] - _b[0])) + C['bx'], C['ky'] * (_b[3] - y * (_b[3] - _b[2])) + C['by'])
MINES = [(0.809,0.134),(0.214,0.137),(0.476,0.143),(0.035,0.164),(0.976,0.169),(0.638,0.219),(0.328,0.233),(0.046,0.338),(0.64,0.347),(0.735,0.349),(0.375,0.354),(0.965,0.358),(0.266,0.379),(0.067,0.471),(0.498,0.487),(0.93,0.499),(0.281,0.504),(0.629,0.62),(0.035,0.619),(0.266,0.625),(0.358,0.62),(0.727,0.646),(0.966,0.668),(0.672,0.766),(0.971,0.829),(0.036,0.842),(0.218,0.865),(0.781,0.864),(0.532,0.866)]

def snap(x, y):
    x, y = cal(x, y)
    return min(MINES, key=lambda m: math.hypot(m[0] - x, m[1] - y))
# spawns: each player's first right-click on their start mine (w3gjs action 0x12 in the first 20s)
SM = json.load(open(f'out/startmines-{M}.json'))
spawns = [{'name': n, 'team': TEAM[n], 'x': round(C['kx'] * x + C['bx'], 3), 'y': round(C['ky'] * y + C['by'], 3)} for n, (x, y) in SM.items()]
transfers = sorted([{'from': p['name'], 'to': t['to'], 'team': TEAM[p['name']], 'gold': t['g'], 'wood': t['w'], 't': sec(t['ms'])}
                    for p in P for t in p['transfers']], key=lambda x: x['t'])
n = len(P[0]['cumSpend'])
lead = [sum(p['spend'][i] for p in players if p['team'] == 1) - sum(p['spend'][i] for p in players if p['team'] == 2) for i in range(n)]

# fights: merge clash cells per minute, place them, name them by nearest base
G = d['grid'] if False else 7
def where(x, y):
    best = min(spawns, key=lambda s: math.hypot(s['x'] - x, s['y'] - y))
    if math.hypot(best['x'] - x, best['y'] - y) < 0.13: return best['name'] + "'s base", best
    return ('top' if y < 0.34 else 'bottom' if y > 0.66 else 'centre') + (' middle' if 0.3 < x < 0.7 and (y < 0.34 or y > 0.66) else ''), None
fights = {}
for c in d['clashes']:
    x, y = cal((c['cx'] + .5) / 7, (c['cy'] + .5) / 7)
    k = c['min']
    if k not in fights or c['a'] + c['b'] > fights[k]['size']:
        place, base = where(x, y)
        fights[k] = {'min': k, 'x': round(x, 3), 'y': round(y, 3), 'size': c['a'] + c['b'], 'place': place,
                     'baseOf': base['name'] if base else None, 'baseTeam': base['team'] if base else None}
fights = sorted(fights.values(), key=lambda f: f['min'])

# key moments, each from a rule
km = []
early = [(p['expos'][0], p) for p in players if p['expos'] and p['expos'][0] < 420]
for s, p in sorted(early, key=lambda x: x[0]):
    feed = [t for t in transfers if t['to'] == p['name'] and 0 <= t['t'] - s <= 120]
    txt = f"{p['name']} expanded at {mmss(s)}."
    if feed:
        f = feed[0]; amt = f"{f['wood']} wood" if f['wood'] else f"{f['gold']} gold"
        txt += f" {f['from']} sent {amt} {f['t'] - s}s later."
        km.append({'t': s, 'team': p['team'], 'kind': 'expo', 'text': txt})
for team in (1, 2):
    tp = [p for p in players if p['team'] == team and p['t2']]
    f = min(tp, key=lambda p: p['t2'])
    others = sorted(p['t2'] for p in tp if p is not f)
    km.append({'t': f['t2'], 'team': team, 'kind': 'tier',
               'text': f"{f['name']} hit Tier 2 at {mmss(f['t2'])}, {others[0] - f['t2']}s before anyone else on Team {team}."})
# lead changes (ignore noise under 500)
sign = 0
for i, v in enumerate(lead):
    s = 1 if v > 1000 else -1 if v < -1000 else 0
    if s and s != sign and sign:
        km.append({'t': i * 60, 'team': 1 if s > 0 else 2, 'kind': 'lead', 'text': f"Team {1 if s > 0 else 2} took the spend lead at {i}:00."})
    if s: sign = s
# biggest one-minute swing, with the fight that explains it
sw = max(range(1, n), key=lambda i: abs(lead[i] - lead[i - 1]))
delta = lead[sw] - lead[sw - 1]
f = next((f for f in fights if f['min'] in (sw - 1, sw)), None)
spent = {t: sum(p['spend'][sw] - p['spend'][sw - 1] for p in players if p['team'] == t) for t in (1, 2)}
txt = f"Biggest swing, minute to {sw}:00: Team 1 spent {spent[1]:,}, Team 2 {spent[2]:,}"
if f: txt += f", during the fight at {f['place']}"
km.append({'t': sw * 60, 'team': 1 if delta > 0 else 2, 'kind': 'swing', 'text': txt + '.'})
# repeated attacks on one base
bases = {}
for f in fights:
    if f['baseOf']: bases.setdefault(f['baseOf'], []).append(f)
for name, fs in bases.items():
    if len(fs) >= 2:
        att = 3 - fs[0]['baseTeam']
        km.append({'t': fs[0]['min'] * 60, 'team': att, 'kind': 'fight',
                   'text': f"Team {att} attacked {name}'s base {len(fs)} times ({', '.join(str(x['min']) + ':00' for x in fs)})."})
    elif fs[0] is not fights[-1]:
        km.append({'t': fs[0]['min'] * 60, 'team': 3 - fs[0]['baseTeam'], 'kind': 'fight',
                   'text': f"Fight in {name}'s base at {fs[0]['min']}:00."})
pk = max(range(n), key=lambda i: abs(lead[i]))
km.append({'t': pk * 60, 'team': 1 if lead[pk] > 0 else 2, 'kind': 'lead', 'text': f"Lead peaked at {abs(lead[pk]):,} for Team {1 if lead[pk] > 0 else 2} at {pk}:00."})
last = fights[-1]
win = 1 if m['teams'][0]['won'] else 2
km.append({'t': d['durationMs'] // 1000, 'team': win, 'kind': 'end',
           'text': f"Team {win} fought into {last['place']} at {last['min']}:00 and won at {mmss(d['durationMs'] // 1000)}."})
km.sort(key=lambda k: k['t'])
out = {'matchId': M, 'durationSec': d['durationMs'] // 1000, 'players': players, 'spawns': spawns, 'fights': fights,
       'transfers': transfers, 'lead': lead, 'keyMoments': km}
json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
for k in km: print(mmss(k['t']), k['team'], k['text'])
print([(f['min'], f['place']) for f in fights])
