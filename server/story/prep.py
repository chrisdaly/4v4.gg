"""Turn a w3gjs dump + W3C match JSON into compact mock data for the replay-report artboards.
Costs are approximate patch values, good enough for a mockup."""
import json, sys, math, collections

S = sys.argv[1]
MID = sys.argv[2] if len(sys.argv) > 2 else "6b1c16be29a47ff1bf532b57"
d = json.load(open(f"{S}/out/{MID}.json"))
m = json.load(open(f"{S}/out/match-{MID}.json" if MID != "6b1c16be29a47ff1bf532b57" else f"{S}/out/match.json"))

# gold, wood (approximate)
COST = {
 # undead
 'uaco':(75,0),'ugho':(120,0),'ufro':(385,120),'ucry':(215,40),'uobs':(200,35),'umtw':(230,50),
 'usep':(200,50),'uaod':(180,50),'uzig':(150,0),'utom':(130,30),'ugol':(255,220),'unpl':(255,0),
 'uzg2':(100,20),'unp1':(320,210),'uzg1':(145,40),'unp2':(325,230),'ubon':(175,200),'ugrv':(215,0),'uslh':(140,135),
 'Rume':(125,100),'Ruar':(150,75),'Rugf':(100,150),'Rucr':(150,200),'Rura':(150,50),'Rusp':(100,250),
 # orc
 'opeo':(75,0),'ogru':(200,0),'ospm':(195,35),'orai':(180,40),'okod':(255,60),'otbr':(160,40),'oshm':(130,20),
 'otau':(280,80),'owyv':(265,40),'ohun':(135,20),'otbk':(135,20),
 'oalt':(180,50),'otrb':(160,40),'obar':(180,50),'ovln':(130,30),'ofor':(205,0),'ogre':(385,185),'ostr':(315,190),
 'owtw':(110,80),'obea':(145,140),'otto':(135,155),'ofrt':(325,190),'osld':(150,150),
 'Ropg':(75,25),'Rosp':(25,75),'Rorb':(50,150),'Roen':(50,75),'Rowt':(100,150),'Rost':(100,50),'Robs':(50,150),
 'Rome':(100,150),'Roar':(150,75),'Rovs':(100,150),'Rwdm':(150,150),'Rolf':(75,125),'Rows':(100,250),
 'Rotr':(100,100),'Robk':(75,175),'Rora':(100,150),
 # human
 'hpea':(75,0),'hfoo':(135,0),'hrif':(205,30),'hspt':(215,30),'hmtm':(180,70),'hgyr':(90,30),'hmpr':(135,10),
 'hkni':(245,60),'hmtt':(230,50),'hsor':(155,20),
 'halt':(180,50),'hhou':(80,20),'hbar':(160,60),'hwtw':(30,20),'hatw':(70,50),'hlum':(120,0),'hkee':(320,210),
 'hbla':(140,60),'hgtw':(70,50),'hvlt':(130,30),'harm':(140,140),'hars':(150,140),'htow':(385,205),'hcas':(360,210),
 'Rhri':(75,125),'Rhan':(125,125),'Rhfs':(100,175),'Rhfl':(50,50),'Rhlh':(100,0),'Rhme':(100,50),'Rhrt':(50,150),
 'Rhar':(125,75),'Rhac':(100,25),'Rhra':(100,150),'Rhpt':(100,50),
 # night elf + extras
 'ewsp':(60,0),'earc':(130,10),'edry':(145,60),'edoc':(255,80),'emtg':(350,100),
 'etol':(340,185),'etoa':(320,180),'etoe':(330,200),'eaom':(150,60),'eaoe':(155,145),'eate':(180,50),
 'eden':(90,30),'edob':(210,100),'emow':(180,40),
 'Redc':(100,150),'Reeb':(100,50),'Rehs':(150,175),'Reib':(100,50),'Rerh':(100,100),'Rers':(150,175),
 'Resi':(50,75),'Resw':(125,175),'Reuv':(50,50),'Rews':(75,150),
 'Rhde':(150,100),'Rhhb':(125,225),'Rhla':(125,75),'Rhpm':(50,25),'Rhst':(100,50),
 'Rowd':(100,50),'Ruba':(100,50),'Ruex':(100,50),'Rune':(100,50),'Rupc':(100,200),'Rusm':(75,125),'Ruwb':(150,150),
 'hgra':(140,150),'hgry':(280,70),'ngir':(375,100),'ngsp':(215,100),'nmsn':(155,20),'nzep':(240,60),
 'odoc':(145,25),'uban':(155,30),'unec':(145,20),'usap':(75,150),'utod':(155,140),
 'ckng':(1200,0),'modt':(1200,0),'moon':(250,0),'oven':(325,0),'pams':(100,0),'pinv':(100,0),
 'rst1':(400,0),'spre':(250,0),'stel':(100,0),'tret':(300,0),
 # night elf + extras
 'ewsp':(60,0),'earc':(130,10),'edry':(145,60),'edoc':(255,80),'emtg':(350,100),
 'etol':(340,185),'etoa':(320,180),'etoe':(330,200),'eaom':(150,60),'eaoe':(155,145),'eate':(180,50),
 'eden':(90,30),'edob':(210,100),'emow':(180,40),
 'Redc':(100,150),'Reeb':(100,50),'Rehs':(150,175),'Reib':(100,50),'Rerh':(100,100),'Rers':(150,175),
 'Resi':(50,75),'Resw':(125,175),'Reuv':(50,50),'Rews':(75,150),
 'Rhde':(150,100),'Rhhb':(125,225),'Rhla':(125,75),'Rhpm':(50,25),'Rhst':(100,50),
 'Rowd':(100,50),'Ruba':(100,50),'Ruex':(100,50),'Rune':(100,50),'Rupc':(100,200),'Rusm':(75,125),'Ruwb':(150,150),
 'hgra':(140,150),'hgry':(280,70),'ngir':(375,100),'ngsp':(215,100),'nmsn':(155,20),'nzep':(240,60),
 'odoc':(145,25),'uban':(155,30),'unec':(145,20),'usap':(75,150),'utod':(155,140),
 'ckng':(1200,0),'modt':(1200,0),'moon':(250,0),'oven':(325,0),'pams':(100,0),'pinv':(100,0),
 'rst1':(400,0),'spre':(250,0),'stel':(100,0),'tret':(300,0),
 # items
 'rnec':(150,0),'skul':(25,0),'plcl':(70,0),'pman':(150,0),'phea':(150,0),'ocor':(375,0),'stwp':(350,0),
 'hslv':(100,0),'shas':(50,0),'sreg':(150,0),'bspd':(150,0),'pnvl':(150,0),'shea':(250,0),'cnob':(175,0),
 'prvt':(175,0),'ssan':(250,0),'spro':(150,0),'oli2':(375,0),'tgrh':(450,0),'oslo':(375,0),
}
TIER2 = {'unp1','ostr','hkee','etoa'}
TIER3 = {'unp2','ofrt','hcas','etoe'}
NAMES = {}
mp = json.load(open(f"{S}/out/names.json"))
for k, v in mp.items():
    NAMES[k] = v.split('_', 1)[-1] if '_' in v[:2] else v

wl = {p['battleTag']: (t['won'], p['oldMmr'], p['mmrGain']) for t in m['match']['teams'] for p in t['players']}
scores = {s['battleTag']: s for s in m['playerScores']}
RACE = {'U': 'undead', 'O': 'orc', 'H': 'human', 'N': 'nightelf'}
dur_min = math.ceil(d['duration'] / 60000)

def kind(i, cat):
    if cat == 'items': return 'item'
    if cat == 'buildings': return 'building'
    return 'upgrade' if i[0] == 'R' else 'unit'

players = []
for p in d['players']:
    ev = []
    for cat in ('units', 'buildings', 'upgrades', 'items'):
        for o in p[cat]:
            g, w = COST.get(o['id'], (0, 0))
            ev.append({'ms': o['ms'], 'id': o['id'], 'k': kind(o['id'], cat), 'g': g, 'w': w,
                       'name': NAMES.get(o['id'], o['id'])})
    ev.sort(key=lambda e: e['ms'])
    # dedupe: w3gjs puts upgrades into units.order too
    # and spam-clicks: same building/upgrade/tier order within 3s counts once
    last = {}; evd = []
    for e in ev:
        spammy = e['k'] in ('building', 'upgrade', 'item') or e['id'][0] == 'n'
        if spammy and e['id'] in last and e['ms'] - last[e['id']] < 3000:
            continue
        if (e['ms'], e['id']) in {(x['ms'], x['id']) for x in evd[-5:]}:
            continue
        last[e['id']] = e['ms']; evd.append(e)
    ev = evd
    spend = [0] * (dur_min + 1)
    for e in ev:
        spend[min(e['ms'] // 60000 + 1, dur_min)] += e['g'] + e['w']
    cum = []; c = 0
    for v in spend:
        c += v; cum.append(c)
    t2 = next((e['ms'] for e in ev if e['id'] in TIER2), None)
    t3 = next((e['ms'] for e in ev if e['id'] in TIER3), None)
    won, mmr, gain = wl[p['name']]
    sc = scores[p['name']]
    players.append({
        'tag': p['name'], 'name': p['name'].split('#')[0], 'team': p['team'], 'race': RACE.get(p['race'], 'random'),
        'mmr': mmr, 'gain': gain, 'won': won, 'apm': p['apm'], 'timed': p['timed'],
        'heroes': [{'id': h['id'], 'level': h['level'],
                    'order': [(a['time'], a.get('value')) for a in h['order'] if a.get('type') == 'ability']} for h in p['heroes'] if h.get('id')],
        'events': ev, 'cumSpend': cum, 't2': t2, 't3': t3,
        'transfers': [{'to': t['playerName'].split('#')[0], 'g': t['gold'], 'w': t['lumber'], 'ms': t['msElapsed']} for t in p['transfers']],
        'kills': sc['unitScore']['unitsKilled'], 'produced': sc['unitScore']['unitsProduced'],
        'largestArmy': sc['unitScore']['largestArmy'], 'heroKills': sc['heroScore']['heroesKilled'],
        'goldMined': sc['resourceScore']['goldCollected'], 'woodMined': sc['resourceScore']['lumberCollected'],
        'upkeepLost': sc['resourceScore']['goldUpkeepLost'], 'xp': sc['heroScore']['expGained'],
        'pts': d['pts'].get(str(p['id']), []),
    })

# heatmap bounds from all points (trim outliers)
allp = [pt for pl in players for pt in pl['pts']]
xs = sorted(pt[1] for pt in allp); ys = sorted(pt[2] for pt in allp)
q = lambda a, f: a[int(len(a) * f)]
x0, x1, y0, y1 = q(xs, .005), q(xs, .995), q(ys, .005), q(ys, .995)
G = 28
def cell(pt):
    cx = int((pt[1] - x0) / (x1 - x0 + 1) * G); cy = int((y1 - pt[2]) / (y1 - y0 + 1) * G)
    return (min(max(cx, 0), G - 1), min(max(cy, 0), G - 1))

windows = [(0, 5), (5, 12), (12, 99)]
heat = {}
for wi, (a, b) in enumerate(windows):
    for team in (0, 1):
        cnt = collections.Counter()
        for pl in players:
            if pl['team'] != team: continue
            for pt in pl['pts']:
                if a * 60000 <= pt[0] < b * 60000: cnt[cell(pt)] += 1
        heat[f"{wi}-{team}"] = cnt

# clashes: minute + cell where both teams have >= N clicks (rough fight detection)
clash = collections.Counter()
per = collections.defaultdict(lambda: [0, 0])
for pl in players:
    for pt in pl['pts']:
        c = cell(pt); c2 = (c[0] // 4, c[1] // 4)
        per[(pt[0] // 60000, c2)][pl['team']] += 1
clashes = sorted([(k[0], k[1], v[0], v[1]) for k, v in per.items() if min(v) >= 12], key=lambda x: -min(x[2], x[3]))[:8]

# spawns: median of each player's first-90s order targets, in 0-512 minimap px
def px(x, y):
    return (round((x - x0) / (x1 - x0) * 512), round((y1 - y) / (y1 - y0) * 512))
spawns = []
for pl in players:
    early = [pt for pt in pl['pts'] if pt[0] < 90000]
    if not early: continue
    mx = sorted(p[1] for p in early)[len(early)//2]; my = sorted(p[2] for p in early)[len(early)//2]
    sx, sy = px(mx, my)
    spawns.append({'n': pl['name'], 't': pl['team'], 'r': pl['race'], 'x': sx, 'y': sy})
missing = sorted({e['id'] for pl in players for e in pl['events'] if e['g'] + e['w'] == 0})
print('NO COST', missing)
for pl in players:
    del pl['pts']

out = {'durationMs': d['duration'], 'matchId': MID, 'players': players, 'spawns': spawns, 'bounds': [x0, x1, y0, y1],
       'grid': G, 'heat': {k: [[c[0], c[1], n] for c, n in v.items()] for k, v in heat.items()},
       'clashes': [{'min': c[0], 'cx': c[1][0], 'cy': c[1][1], 'a': c[2], 'b': c[3]} for c in clashes]}
json.dump(out, open(f"{S}/out/mock-{MID}.json", 'w'))

for pl in players:
    print(pl['team'], pl['name'], pl['race'], pl['mmr'], 'spend', pl['cumSpend'][-1], 't2', pl['t2'] and round(pl['t2']/1000), 't3', pl['t3'] and round(pl['t3']/1000),
          'xfer', [(t['to'], t['g'], t['w'], round(t['ms']/1000)) for t in pl['transfers']])
print('clashes', out['clashes'])
print('timed len', len(players[0]['timed']), players[0]['timed'][:5])
print('hero order sample', players[0]['heroes'][0]['order'][:6])
