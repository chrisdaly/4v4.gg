"""Map data for the story pipeline, read from the W3C map file itself.
python3 -I mapdata.py <map.w3x> <out.json>
Writes {cal, mapCrop, starts, mines, camps:{green,orange,red}} in minimap coordinates (0-1, y down).

Minimap fit: the minimap image is a square covering the playable area's longer side, centred on it
(checked against the hand fit for Sanctuary LV: within ~1-2%). Playable area = full terrain minus the
w3i boundary complements.

Camp colour: creeps are grouped within 700 world units. A camp beside a non-start gold mine is an
expansion camp (orange). Otherwise the sum of its random-item drop levels (YiI5 = level-5 item) sets
the colour: <=2 green, 3-5 orange, >=6 red. Checked against the hand-coloured Sanctuary camps: 54 of 56."""
import sys, os, json, math, struct, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mpq import MPQ
import w3units

def w3e(b):
    o = 4 + 4 + 1 + 4
    n = struct.unpack_from('<i', b, o)[0]; o += 4 + 4 * n
    n = struct.unpack_from('<i', b, o)[0]; o += 4 + 4 * n
    w, h = struct.unpack_from('<ii', b, o); o += 8
    cx, cy = struct.unpack_from('<ff', b, o)
    return w, h, cx, cy

def build(path):
    m = MPQ(path)
    w, h, ox, oy = w3e(m.read('war3map.w3e'))
    info = w3units.w3i(m.read('war3map.w3i'))
    units = w3units.parse(m.read('war3mapUnits.doo'))
    left, right, bottom, top = info['complements']
    x0, x1 = ox + left * 128, ox + (w - 1 - right) * 128
    y0, y1 = oy + bottom * 128, oy + (h - 1 - top) * 128
    side = max(x1 - x0, y1 - y0); cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    cal = {'kx': 1 / side, 'bx': 0.5 - cx / side, 'ky': -1 / side, 'by': 0.5 + cy / side,
           'source': 'map file: square over the playable area'}
    crop = round((1 - (y1 - y0) / side) / 2, 3)
    P = lambda x, y: (round(cal['kx'] * x + cal['bx'], 3), round(cal['ky'] * y + cal['by'], 3))
    starts = [P(u['x'], u['y']) for u in units if u['id'] == 'sloc']
    mines = [P(u['x'], u['y']) for u in units if u['id'] == 'ngol']
    start_mines = {min(mines, key=lambda q: math.dist(q, s)) for s in starts}
    creeps = [u for u in units if u['player'] == 24]
    groups = []
    for u in creeps:
        near = [g for g in groups if any(math.dist((u['x'], u['y']), (v['x'], v['y'])) < 700 for v in g)]
        for g in near[1:]: near[0].extend(g); groups.remove(g)
        (near[0].append(u) if near else groups.append([u]))
    camps = {'green': [], 'orange': [], 'red': []}
    for g in groups:
        p = P(sum(u['x'] for u in g) / len(g), sum(u['y'] for u in g) / len(g))
        score = sum(int(it[0][3]) for u in g for ds in u.get('drops', []) for it in ds if it[0][:1] == 'Y' and it[0][3:4].isdigit())
        guard = any(math.dist(p, q) < 0.06 for q in mines if q not in start_mines)
        col = 'orange' if guard else 'green' if score <= 2 else 'orange' if score <= 5 else 'red'
        camps[col].append(list(p))
    return {'cal': cal, 'mapCrop': [crop, round(1 - crop, 3)], 'starts': starts, 'mines': mines, 'camps': camps}

if __name__ == '__main__':
    d = build(sys.argv[1])
    json.dump(d, open(sys.argv[2], 'w'))
    print({k: len(v) for k, v in d['camps'].items()}, 'mines', len(d['mines']), 'crop', d['mapCrop'])
