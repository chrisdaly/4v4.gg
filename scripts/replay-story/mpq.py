"""Minimal MPQ (v1) reader for Warcraft III .w3x maps: enough to pull war3map.w3i / war3mapUnits.doo out.
Usage: python3 -I mpq.py <map.w3x> <name> [<name> ...] -> writes each file next to the script's cwd as <name>."""
import struct, sys, zlib, bz2

def _table():
    t, seed = [0] * 0x500, 0x00100001
    for i in range(0x100):
        j = i
        for _ in range(5):
            seed = (seed * 125 + 3) % 0x2AAAAB; hi = (seed & 0xFFFF) << 16
            seed = (seed * 125 + 3) % 0x2AAAAB; t[j] = hi | (seed & 0xFFFF)
            j += 0x100
    return t
T = _table()

def h(s, kind):
    s1, s2 = 0x7FED7FED, 0xEEEEEEEE
    for c in s.upper().replace('/', '\\').encode():
        s1 = (T[kind * 0x100 + c] ^ (s1 + s2)) & 0xFFFFFFFF
        s2 = (c + s1 + s2 + (s2 << 5) + 3) & 0xFFFFFFFF
    return s1

def decrypt(data, key):
    out, s2 = bytearray(), 0xEEEEEEEE
    for i in range(len(data) // 4):
        s2 = (s2 + T[0x400 + (key & 0xFF)]) & 0xFFFFFFFF
        v = struct.unpack_from('<I', data, i * 4)[0]
        v = (v ^ (key + s2)) & 0xFFFFFFFF
        key = ((~key << 0x15) + 0x11111111 | key >> 0x0B) & 0xFFFFFFFF
        s2 = (v + s2 + (s2 << 5) + 3) & 0xFFFFFFFF
        out += struct.pack('<I', v)
    return bytes(out) + data[len(data) // 4 * 4:]

def decompress(b):
    if not b: return b
    m, b = b[0], b[1:]
    if m == 0x02: return zlib.decompress(b)
    if m == 0x10: return bz2.decompress(b)
    raise ValueError(f'compression {m:#x} not supported')

class MPQ:
    def __init__(self, path):
        d = open(path, 'rb').read()
        off = d.find(b'MPQ\x1a')
        while off >= 0 and off % 512: off = d.find(b'MPQ\x1a', off + 1)
        self.d, self.o = d, off
        _, hsize, _, fmt, ssh, hto, bto, hn, bn = struct.unpack_from('<4sIIHHIIII', d, off)
        self.sector = 512 << ssh
        ht = decrypt(d[off + hto: off + hto + hn * 16], h('(hash table)', 3))
        bt = decrypt(d[off + bto: off + bto + bn * 16], h('(block table)', 3))
        self.hash = [struct.unpack_from('<IIHHI', ht, i * 16) for i in range(hn)]
        self.block = [struct.unpack_from('<IIII', bt, i * 16) for i in range(bn)]

    def read(self, name):
        a, b = h(name, 1), h(name, 2)
        n = len(self.hash); i = h(name, 0) % n
        for _ in range(n):
            ha, hb, _, _, bi = self.hash[i]
            if bi == 0xFFFFFFFF: break
            if ha == a and hb == b and bi < len(self.block): return self._block(name, *self.block[bi])
            i = (i + 1) % n
        raise KeyError(name)

    def _block(self, name, pos, csize, size, flags):
        raw = self.d[self.o + pos: self.o + pos + csize]
        enc = flags & 0x10000
        key = h(name.split('\\')[-1], 3)
        if flags & 0x20000: key = ((key + pos) ^ size) & 0xFFFFFFFF
        if flags & 0x1000000:  # single unit
            if enc: raw = decrypt(raw, key)
            return decompress(raw) if (flags & 0x200 and csize < size) else raw
        if not flags & 0x200:
            return decrypt(raw, key) if enc else raw
        ns = (size + self.sector - 1) // self.sector
        tab = raw[:(ns + 1) * 4]
        if enc: tab = decrypt(tab, (key - 1) & 0xFFFFFFFF)
        offs = struct.unpack(f'<{ns + 1}I', tab)
        out = b''
        for s in range(ns):
            chunk = raw[offs[s]:offs[s + 1]]
            if enc: chunk = decrypt(chunk, (key + s) & 0xFFFFFFFF)
            want = min(self.sector, size - s * self.sector)
            out += decompress(chunk) if len(chunk) < want else chunk
        return out

if __name__ == '__main__':
    m = MPQ(sys.argv[1])
    for n in sys.argv[2:]:
        try:
            data = m.read(n); open(n.replace('\\', '_'), 'wb').write(data); print(n, len(data))
        except Exception as e: print(n, 'ERR', e)
