#!/bin/bash
# Full story pipeline for one match: run.sh <matchId>
#   STORY_WORK    working folder for replays/ and out/ (default: current folder)
#   STORY_REPLAY  an already-downloaded .w3g to use instead of downloading it
#   STORY_OUT     where to write the story JSON (default: $STORY_WORK/out/insights-<id>.json)
# The code (this folder) and the work folder are separate, so the relay can run it from its image
# and local runs keep their replays and intermediate files out of git.
set -e
M=$1
CODE="$(cd "$(dirname "$0")" && pwd)"
cd "${STORY_WORK:-.}"; mkdir -p replays out
export STORY_OUT="${STORY_OUT:-$PWD/out/insights-$M.json}"
W3C=https://website-backend.w3champions.com/api
if [ -n "$STORY_REPLAY" ]; then cp "$STORY_REPLAY" replays/$M.w3g; fi
[ -s replays/$M.w3g ] || { curl -sf -o replays/$M.w3g "$W3C/replays/$M"; sleep 2; }
[ -s out/match-$M.json ] || curl -sf -o out/match-$M.json "$W3C/matches/$M"
[ -s out/names.json ] || CODE="$CODE" node -e "
const {createRequire}=require('module');const path=require('path');const fs=require('fs');
const r=createRequire(path.join(process.env.CODE,'..','package.json'));
const m=require(path.join(path.dirname(r.resolve('w3gjs')),'mappings.js'));
fs.writeFileSync('out/names.json',JSON.stringify({...m.units,...m.buildings,...m.upgrades,...m.items}));
const o={};for(const[k,v] of Object.entries(m.heroAbilities))o[k]=v.replace(/^a_/,'');fs.writeFileSync('out/abil.json',JSON.stringify(o))"
node "$CODE/dump.mjs" replays/$M.w3g out/$M.json
python3 "$CODE/prep.py" . $M
node "$CODE/halls.mjs" replays/$M.w3g out/halls-$M.json
node "$CODE/towers.mjs" replays/$M.w3g out/towers-$M.json
node "$CODE/startmines.mjs" replays/$M.w3g out/startmines-$M.json
MAP=$(python3 -c "import json;print(json.load(open('out/match-$M.json'))['match']['mapName'].replace(' ','').replace(\"'\",''))")
if [ "$MAP" = "SanctuaryLV" ]; then cp "$CODE/mapdata/cal-SanctuaryLV.json" out/cal-$M.json   # hand-checked
else
  # map data built from the W3C map pack by mapdata.py (mines, start locations, camps, minimap fit)
  [ -s "$CODE/mapdata/$MAP.json" ] || { echo "no map data for $MAP"; exit 3; }
  cp "$CODE/mapdata/$MAP.json" out/mapdata-$M.json
  python3 -c "import json;d=json.load(open('out/mapdata-$M.json'));json.dump(d['cal'],open('out/cal-$M.json','w'));json.dump(d['camps'],open('out/camps-$M.json','w'))"
fi
python3 "$CODE/fill_starts.py" $M
python3 "$CODE/gen_insights.py" $M "$STORY_OUT"
python3 "$CODE/positions.py" $M
python3 "$CODE/openings.py" $M
python3 "$CODE/story.py" $M
