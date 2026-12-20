---
description: 4v4.gg dev workflow - Backlog dashboard, start a feature, ship it, wrap up
---

# /flow - 4v4.gg dev workflow

A co-pilot for Chris's rhythm on 4v4.gg: show what is in flight, start a feature, ship it, clean up. Show the dashboard, then ask what he wants to do. Modelled on tgr's `/flow`, with the Notion Backlog in place of ClickUp and no reviewer: Chris is the only person on this project.

**Output style: minimal and structured, no emoji.** Plain uppercase section labels, short markers (`unpushed`, `dirty`, `quiet since Dec 10`), tables where they help.

## Rule: confirm before anything that goes live or cannot be undone

Ask for a yes in chat, per action, before: pushing or merging to `main` (it deploys), running the Deploy relay workflow by hand (~15 min relay downtime), deleting branches or worktrees, force pushes. Say what goes live and when (see Shipping). Notion Backlog edits need no confirmation; they are bookkeeping.

## Fixed ids

- Backlog: [4v4.gg Backlog](https://app.notion.com/p/436127f7d7d681a9b6f6f1f881a2d21c), data source `collection://436127f7-d7d6-815c-b3d0-000bc0a9c6a9`. Columns: Feature, Status (Idea / Next / In progress / Shipped / Dropped), Area, Needs relay deploy, PR (branch or PR URL), Plan, Notes
- GitHub: `chrisdaly/4v4.gg`. Frontend: Amplify deploys `main` within minutes. Relay: `.github/workflows/deploy-relay.yml`, daily 12:00 UTC (16:00 Dubai) when `server/` changed, or "Run workflow"
- Relay health: `https://4v4gg-chat-relay.fly.dev/api/health` (`.commit` is the live SHA)
- Herdr space `4v4.gg` (folder `~/Github/4v4.gg`); one tab per feature session
- Worktrees: next to the repo as `~/Github/4v4-<slug>` or under `.claude/worktrees/`

## Phase 1 - Dashboard

Run in parallel, silently:

```bash
cd ~/Github/4v4.gg && git fetch -q --prune origin
curl -fsS --max-time 20 https://4v4gg-chat-relay.fly.dev/api/health          # status, commit, signalr, diskFreePct
curl -s -o /dev/null -w '%{http_code}' https://4v4.gg                          # frontend up
gh run list --workflow deploy-relay.yml -L 3                                   # last relay deploys
live=$(curl -fsS https://4v4gg-chat-relay.fly.dev/api/health | jq -r .commit)
git log --oneline "$live..origin/main" -- server                               # relay changes waiting for the next deploy
git worktree list --porcelain | awk '/^worktree/{print $2}' | while read w; do echo "$w $(git -C $w branch --show-current) $(git -C $w status --porcelain | grep -v node_modules | wc -l)"; done
for b in $(git for-each-ref --format='%(refname:short)' refs/heads); do n=$(git cherry origin/main $b | grep -c '^+'); [ $n -gt 0 ] && echo "$b $n $(git log -1 --format=%cs $b) remote:$(git ls-remote --heads origin $b | wc -l)"; done
gh pr list --state open
```

Backlog rows not Shipped or Dropped (SQL mode on the data source): `SELECT "userDefined:ID", Feature, Status, Area, PR, Notes, "Needs relay deploy" ... WHERE Status NOT IN ('Shipped','Dropped')`.

`git cherry` (patch ids) decides whether a branch is really unshipped: commit counts lie after cherry-picks and squashes.

**Format.** Plain markdown so links stay clickable. One numbering across all sections; `[n]` maps to a Backlog row or branch for this render only.

4V4 FLOW · 2026-12-20

CHECKS  site ok · relay ok (163971c, signalr up, disk 34%) · deploy relay green 12-20  
RELAY   2 server/ commits wait for the 12:00 UTC run (in 16h)

IN PROGRESS  
 [1] Strat names: race standard plus variation chips · Profile  
     session "Strategy names and inputs" · worktree 4v4-builds dirty · waiting on Chris: band hover question  
 [2] Blog: Greed, Safe, Aggression · News  
     branch blog/gsa-stories unpushed · draft: true

NEXT  
 [3] Relay: split analysis tables into analysis.db · Relay

LOOSE ENDS  
 [4] feat/foo · 2 commits, no Backlog row  
 [5] ~/Github/4v4-bar · 3 uncommitted files, branch merged

PARKED  19 ideas (7 with a saved branch)

What do you want to do?

**Rules**
- Keep rows apart: a blank line between sections and two trailing spaces at the end of each row line.
- CHECKS is one line when all pass; a failure gets its own line and goes first (`relay: DOWN`, `deploy relay: failed 3 days running`).
- Each In progress row says where the work lives (session, worktree, branch) and its state: `unpushed`, `dirty`, `merged, not deployed`, `waiting on Chris: <question>`.
- To find a row's session: `grep -lis "<keyword>" ~/.claude/projects/*4v4*/*.jsonl`, then read its last assistant message. `herdr-app ls` shows whether its tab is running Claude.
- LOOSE ENDS: unmerged branches with no Backlog row, worktrees with uncommitted files, Shipped rows whose relay part is not live yet. This is the section that stops work getting lost.
- PARKED: a count only, unless Chris asks.

## Phase 2 - Ask what's next

Ask "What do you want to do?" and map the answer to an action. Accept row numbers (`start 3`, `2`). If more than ~10 minutes have passed or another list was shown since, reconfirm the mapping first.

### Action: start a feature

1. Backlog row: find it or create it (Feature, Area, Status `In progress`, Needs relay deploy if it touches `server/`).
2. Branch from `origin/main`: `feat/<slug>`, `fix/<slug>` or `blog/<slug>`. Other sessions often run in parallel, so default to a worktree:
   ```bash
   git -C ~/Github/4v4.gg worktree add -b "$BRANCH" ~/Github/4v4-<slug> origin/main
   ln -s ~/Github/4v4.gg/node_modules ~/Github/4v4-<slug>/node_modules
   ```
   See auto-memory "Worktree before/after recipe" for the shared Vite cache trap.
3. If Chris wants it in its own session, use the `herdr-spawn` skill (tab in the `4v4.gg` space) with a standalone brief that names the Backlog row.
4. Put the branch URL and the session name in the row (PR and Notes).

### Action: resume a session

Find it by keyword (see Rules), show its last message and open question, then reopen it in its Herdr tab with `claude --resume <id> -n "<name>"` (herdr-spawn skill, "Resuming an old session").

### Action: ship

1. Check the branch against main: `git cherry -v origin/main $BRANCH`. Rebase if behind; run `npm test` and `npm run build` if it touches `src/`.
2. Say when it goes live and ask: frontend a few minutes after the push; `server/` only at the next 12:00 UTC run (give the hours) or a manual run with ~15 min downtime. New frontend code must cope with the relay lacking its change until then.
3. On yes: merge to `main` and push. Chris said PRs are not needed on this project (2026-11-15); open one only when he asks for it.
4. Verify live: frontend loads the changed page; for the relay, `/api/health` `.commit` is the new main SHA, then probe the changed endpoint with read-only requests. Never load Truesight from automation against prod (it froze the relay once).
5. Backlog: Shipped once live (relay rows: only after the relay deploy, not at merge), PR set.

### Action: refresh

Re-run Phase 1.

## Wrap-up

When Chris says done / wrap up / that's it:

1. **Cleanup, one question.** One table of branches and worktrees: what, state, suggestion. Shipped and clean = remove. Uncommitted, unpushed or not shipped = keep, and say why. Before deleting, print each branch's SHA so it can be restored. Uncommitted work worth keeping goes to a `backup/<slug>` branch first, verified with `git diff --quiet HEAD -- <paths>`.
2. **Backlog in sync.** Every live piece of work has a row with its branch and session in Notes; Status matches reality.
3. **What was learned.** Facts about the project go in CLAUDE.md or `server/OPERATIONS.md`; how Chris wants Claude to work goes in auto-memory; changes to these steps go in this file. Nothing learned: say nothing.
