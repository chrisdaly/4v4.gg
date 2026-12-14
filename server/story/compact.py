"""Print compact JS literals from mock.json for pasting into artboards."""
import json, sys
S = sys.argv[1]
d = json.load(open(f"{S}/out/mock.json"))
ab = json.load(open(f"{S}/out/abil.json"))
HERO = {'Udre': 'Dreadlord', 'Udea': 'Death Knight', 'Ulic': 'Lich', 'Ucrl': 'Crypt Lord', 'Obla': 'Blademaster',
        'Oshd': 'Shadow Hunter', 'Ofar': 'Far Seer', 'Otch': 'Tauren Chieftain', 'Hamg': 'Archmage',
        'Hmkg': 'Mountain King', 'Hpal': 'Paladin', 'Hblm': 'Blood Mage'}
KEYB = {'unp1': 'T2', 'ostr': 'T2', 'hkee': 'T2', 'unp2': 'T3', 'ofrt': 'T3', 'hcas': 'T3'}
mode = sys.argv[2]
P = d['players']
mm = lambda ms: round(ms / 1000)
if mode == 'players':
    out = []
    for p in P:
        split = {'unit': 0, 'building': 0, 'upgrade': 0, 'item': 0}
        for e in p['events']:
            split[e['k']] += e['g'] + e['w']
        fedOut = sum(t['g'] + t['w'] for t in p['transfers'])
        fedIn = sum(t['g'] + t['w'] for q in P for t in q['transfers'] if t['to'] == p['name'])
        out.append(dict(n=p['name'], t=p['team'], r=p['race'], mmr=p['mmr'], gain=p['gain'], apm=p['apm'],
                        spend=p['cumSpend'][-1], split=split, t2=p['t2'] and mm(p['t2']), t3=p['t3'] and mm(p['t3']),
                        kills=p['kills'], army=p['largestArmy'], hk=p['heroKills'], gold=p['goldMined'], wood=p['woodMined'],
                        upkeep=p['upkeepLost'], fedOut=fedOut, fedIn=fedIn,
                        heroes=[f"{HERO.get(h['id'], h['id'])} {h['level']}" for h in p['heroes']]))
    print(json.dumps(out, separators=(',', ':')))
elif mode == 'curves':
    print(json.dumps({p['name']: p['cumSpend'] for p in P}, separators=(',', ':')))
    print(json.dumps({p['name']: p['timed'] for p in P}, separators=(',', ':')))
elif mode == 'transfers':
    print(json.dumps([dict(f=p['name'], t=p['team'], to=t['to'], g=t['g'], w=t['w'], s=mm(t['ms'])) for p in P for t in p['transfers']], separators=(',', ':')))
elif mode == 'timeline':
    out = []
    for p in P:
        marks = []
        for e in p['events']:
            if e['id'] in KEYB: marks.append([mm(e['ms']), 'tier', KEYB[e['id']]])
            elif e['k'] == 'item' and e['g'] >= 150: marks.append([mm(e['ms']), 'item', e['name']])
            elif e['k'] == 'upgrade': marks.append([mm(e['ms']), 'upg', e['name']])
        for h in p['heroes']:
            for i, (t, a) in enumerate(h['order']):
                if i == 0: marks.append([mm(t), 'hero', HERO.get(h['id'], h['id'])])
                if (i + 1) == 6 or (ab.get(a, '').endswith(('Sleep', 'Inferno', 'Reincarnation', 'Avatar', 'Bladestorm', 'Big Bad Voodoo', 'Earthquake', 'Endurance Aura', 'Mass Teleport', 'Animate Dead', 'Locust Swarm', 'Death And Decay', 'Divine Shield')) and False):
                    pass
            # ultimate = first ability learned at hero level 6
            if len(h['order']) >= 6:
                t, a = h['order'][5]
                marks.append([mm(t), 'ult', ab.get(a, a).split(':')[-1]])
        marks.sort()
        out.append(dict(n=p['name'], t=p['team'], r=p['race'], m=marks))
    print(json.dumps(out, separators=(',', ':')))
elif mode == 'heat':
    print(json.dumps({'g': d['grid'], 'h': d['heat'], 'c': d['clashes']}, separators=(',', ':')))
