#!/bin/sh
# Deploy the chat relay to Fly. Run from anywhere: ./server/deploy.sh
#
# Uses an app-scoped deploy token from ~/.fly/4v4gg-chat-relay.deploy-token if
# one exists, so a deploy does not depend on the flyctl login session, which
# expires and cannot be renewed from a non-interactive shell. Create it once,
# in a real terminal (see OPERATIONS.md):
#
#   (umask 077 && fly tokens create deploy -a 4v4gg-chat-relay -x 8760h \
#      > ~/.fly/4v4gg-chat-relay.deploy-token)
#
# The token lives outside the repo on purpose. Do not put it in a shell
# profile: exporting it globally would point every fly command at this app.
set -e
cd "$(dirname "$0")"

TOKEN_FILE="$HOME/.fly/4v4gg-chat-relay.deploy-token"
if [ -z "$FLY_API_TOKEN" ] && [ -s "$TOKEN_FILE" ]; then
  FLY_API_TOKEN="$(cat "$TOKEN_FILE")"
  export FLY_API_TOKEN
fi

# Only origin/main ships. fly deploy uploads whatever is in this folder, so a
# deploy from a feature branch or a worktree with local edits silently rolls
# back relay changes other sessions merged. The daily GitHub Action
# (.github/workflows/deploy-relay.yml) is the normal way to deploy; this
# check keeps a hand-run deploy honest too. ALLOW_UNMERGED_DEPLOY=1 skips it
# for an emergency, and says so.
git fetch -q origin main
SHA="$(git rev-parse origin/main)"
if [ "$ALLOW_UNMERGED_DEPLOY" = "1" ]; then
  echo "[deploy] ALLOW_UNMERGED_DEPLOY=1: shipping this folder as it is, not origin/main" >&2
  SHA="$(git rev-parse HEAD)-unmerged"
else
  if ! git diff --quiet origin/main -- . || [ -n "$(git ls-files --others --exclude-standard -- .)" ]; then
    echo "[deploy] refused: server/ here differs from origin/main (local edits, untracked files or an unmerged branch)." >&2
    echo "[deploy] Merge to main and deploy from a clean checkout of it, or run the Deploy relay workflow." >&2
    git diff --stat origin/main -- . >&2
    git ls-files --others --exclude-standard -- . >&2
    exit 1
  fi
fi

# A local install provides both names; superfly/flyctl-actions/setup-flyctl
# only puts `flyctl` on PATH, so the Action failed on a bare `fly`.
FLY="$(command -v fly || command -v flyctl)" || {
  echo "[deploy] neither fly nor flyctl is on PATH" >&2
  exit 127
}

# --ha=false is not optional: a second machine forks the database.
exec "$FLY" deploy . --config fly.toml -a 4v4gg-chat-relay --ha=false \
  --env GIT_SHA="$SHA" "$@"
