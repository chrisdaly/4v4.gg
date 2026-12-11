#!/usr/bin/env python3
"""Which neutral buildings (merc camps, taverns, goblin shops, roosts) and
which creeps each map in the current 4v4 pool has, for the /hotkeys neutral
list. Creeps matter because Charm, Dominate and Possession can make one yours.

The pool comes from W3C's /api/ladder/active-modes. The map files come from
W3C's public repo w3champions/map-updater-scripts (maps/w3c_maps/clean_maps,
named <mode>_<Name>@<w3c map id>.w3x), which tracks the live versions.
wc3maps.com sits behind a Cloudflare challenge, so it is not used.

    python3 -m venv /tmp/venv && /tmp/venv/bin/pip install mpyq
    /tmp/venv/bin/python scripts/hotkeys/map_neutrals.py

Run build-data.mjs first: building ids are read from src/lib/hotkeys/data.json.
Writes src/lib/hotkeys/mapNeutrals.json. Rerun when the map pool changes.
"""
import io
import json
import os
import subprocess
import urllib.request

import mpyq

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
API = "https://website-backend.w3champions.com/api/ladder/active-modes"
REPO = "w3champions/map-updater-scripts"
RAW = f"https://raw.githubusercontent.com/{REPO}/HEAD/"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "4v4gg-hotkeys"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def units_doo(blob):
    # .w3x files carry a 512-byte HM3W header before the MPQ archive
    start = blob.find(b"MPQ\x1a")
    archive = mpyq.MPQArchive.__new__(mpyq.MPQArchive)
    archive.file = io.BytesIO(blob[start:])
    archive.header = archive.read_header()
    archive.hash_table = archive.read_table("hash")
    archive.block_table = archive.read_table("block")
    archive.files = None
    return archive.read_file("war3mapUnits.doo")


def main():
    data = json.load(open(os.path.join(ROOT, "src/lib/hotkeys/data.json")))
    buildings = [
        uid for uid, u in data["units"].items()
        if u.get("race") == "neutral" and u.get("type") == 5 and len(uid) == 4
    ]
    creeps = [
        uid for uid, u in data["units"].items()
        if u.get("race") == "neutral" and u.get("type") == 1 and len(uid) == 4
    ]

    modes = json.loads(fetch(API))
    pool = next(m for m in modes if m["teamSize"] == 4 and m["teamCount"] == 2 and m["type"] == "MELEE")

    tree = subprocess.run(
        ["gh", "api", f"repos/{REPO}/git/trees/HEAD?recursive=1", "--jq", ".tree[].path"],
        capture_output=True, text=True, check=True,
    ).stdout.split()
    clean = [p for p in tree if p.startswith("maps/w3c_maps/clean_maps/")]

    maps = []
    for m in pool["maps"]:
        path = next((p for p in clean if p.rsplit("@", 1)[-1].split(".")[0] == str(m["id"])), None)
        if not path:
            print(f"no file for {m['name']} ({m['id']})")
            continue
        doo = units_doo(fetch(RAW + urllib.request.quote(path)))
        found = sorted(b for b in buildings if b.encode() in doo)
        units = sorted(c for c in creeps if c.encode() in doo)
        maps.append({"id": m["id"], "name": m["name"], "buildings": found, "creeps": units})
        print(f"{m['name']:24} {', '.join(data['units'][b]['name'] + (' (' + data['units'][b]['suffix'] + ')' if data['units'][b].get('suffix') else '') for b in found)}  +{len(units)} creeps")

    out = os.path.join(ROOT, "src/lib/hotkeys/mapNeutrals.json")
    json.dump({"pool": pool["name"], "maps": maps}, open(out, "w"), indent=1)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
