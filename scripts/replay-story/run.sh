#!/bin/bash
# Full story pipeline for one match: ./run.sh <matchId>
set -e
M=$1; cd "$(dirname "$0")"; mkdir -p replays out
[ -s replays/$M.w3g ] || { curl -sf -o replays/$M.w3g "https://website-backend.w3champions.com/api/replays/$M"; sleep 2; }
[ -s out/match-$M.json ] || curl -sf -o out/match-$M.json "https://website-backend.w3champions.com/api/matches/$M"
[ -s out/names.json ] || node -e "
const {createRequire}=require('module');const r=createRequire('/Users/chrisdaly/Github/4v4.gg/server/package.json');const m=require('/Users/chrisdaly/Github/4v4.gg/server/node_modules/w3gjs/dist/cjs/mappings.js');const fs=require('fs');
fs.writeFileSync('out/names.json',JSON.stringify({...m.units,...m.buildings,...m.upgrades,...m.items}));
const o={};for(const[k,v] of Object.entries(m.heroAbilities))o[k]=v.replace(/^a_/,'');fs.writeFileSync('out/abil.json',JSON.stringify(o))"
node dump.mjs replays/$M.w3g out/$M.json
python3 prep.py . $M
node halls.mjs replays/$M.w3g out/halls-$M.json
node towers.mjs replays/$M.w3g out/towers-$M.json
node startmines.mjs replays/$M.w3g out/startmines-$M.json
MAP=$(python3 -c "import json;print(json.load(open('out/match-$M.json'))['match']['mapName'].replace(' ','').replace(\"'\",''))")
if [ "$MAP" = "SanctuaryLV" ]; then cp mapdata/cal-SanctuaryLV.json out/cal-$M.json   # hand-checked
else
  # map data built from the W3C map pack by mapdata.py (mines, start locations, camps, minimap fit)
  [ -s mapdata/$MAP.json ] || { echo "no map data for $MAP"; exit 1; }
  cp mapdata/$MAP.json out/mapdata-$M.json
  python3 -c "import json;d=json.load(open('out/mapdata-$M.json'));json.dump(d['cal'],open('out/cal-$M.json','w'));json.dump(d['camps'],open('out/camps-$M.json','w'))"
fi
python3 fill_starts.py $M
python3 gen_insights.py $M ../../src/lib/data/replayInsights/$M.json
python3 positions.py $M
python3 openings.py $M
python3 story.py $M
