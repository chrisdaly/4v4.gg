"""Parse war3mapUnits.doo (v8, TFT/Reforged) and war3map.w3i bounds.
python3 -I w3units.py <dir with war3mapUnits.doo and war3map.w3i> -> prints JSON {bounds, units:[{id,x,y,player}]}"""
import struct, sys, json, os

class R:
    def __init__(s, b): s.b, s.p = b, 0
    def i(s): v = struct.unpack_from('<i', s.b, s.p)[0]; s.p += 4; return v
    def f(s): v = struct.unpack_from('<f', s.b, s.p)[0]; s.p += 4; return v
    def c(s): v = s.b[s.p:s.p + 4].decode('latin1'); s.p += 4; return v
    def u8(s): v = s.b[s.p]; s.p += 1; return v
    def sz(s): e = s.b.index(b'\0', s.p); v = s.b[s.p:e].decode('utf8', 'replace'); s.p = e + 1; return v

def units(b):
    r = R(b); assert r.c() == 'W3do'
    ver, sub, n = r.i(), r.i(), r.i()
    out = []
    for _ in range(n):
        u = {'id': r.c()}; r.i()
        u['x'], u['y'], _z = r.f(), r.f(), r.f(); r.f(); r.f(); r.f(); r.f()
        if ver >= 8 and sub >= 11 and _has_skin: r.c()
        r.u8(); u['player'] = r.i(); r.u8(); r.u8(); r.i(); r.i()
        u['table'] = r.i() if sub >= 11 else -1  # item table pointer
        u['drops'] = []
        for _ in range(r.i()):  # dropped item sets
            u['drops'].append([(r.c(), r.i()) for _ in range(r.i())])
        r.i(); r.f()  # gold, acquisition range
        u['heroLevel'] = r.i()
        if sub >= 11: r.i(); r.i(); r.i()
        for _ in range(r.i()): r.i(); r.c()  # inventory
        for _ in range(r.i()): r.c(); r.i(); r.i()  # abilities
        rf = r.i()
        if rf == 0: r.u8(); r.u8(); r.u8(); r.u8()
        elif rf == 1: r.i(); r.i()
        elif rf == 2:
            for _ in range(r.i()): r.c(); r.i()
        r.i(); r.i(); r.i()  # colour, waygate, creation number
        out.append(u)
    return out

_has_skin = False
def parse(b):
    global _has_skin
    for skin in (False, True):
        _has_skin = skin
        try:
            us = units(b)
            if all(u['id'].isprintable() and -40000 < u['x'] < 40000 for u in us): return us
        except Exception: pass
    raise ValueError('could not parse units')

def w3i(b):
    r = R(b); ver = r.i(); r.i(); r.i()
    if ver >= 28: r.i(); r.i(); r.i(); r.i()  # game version
    r.sz(); r.sz(); r.sz(); r.sz()  # name, author, desc, players rec
    cam = [r.f() for _ in range(8)]
    comp = [r.i() for _ in range(4)]
    pw, ph = r.i(), r.i()
    return {'camera': cam, 'complements': comp, 'playable': [pw, ph]}

if __name__ == '__main__':
    d = sys.argv[1]
    print(json.dumps({'info': w3i(open(os.path.join(d, 'war3map.w3i'), 'rb').read()),
                      'units': parse(open(os.path.join(d, 'war3mapUnits.doo'), 'rb').read())}))
