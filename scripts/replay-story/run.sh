#!/bin/bash
# Local runs: build one match's story into the frontend's bundled fixtures, using the relay's pipeline
# (server/story). Replays and intermediate files stay in this folder (gitignored).
M=$1; HERE="$(cd "$(dirname "$0")" && pwd)"
STORY_WORK="$HERE" STORY_OUT="$HERE/../../src/lib/data/replayInsights/$M.json" exec "$HERE/../../server/story/run.sh" "$M"
