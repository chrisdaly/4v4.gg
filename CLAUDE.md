# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

4v4.gg is a React-based real-time spectator and analytics web application for Warcraft III 4v4 competitive matches. It consumes data from the W3Champions API to display live ongoing matches, finished game statistics, player MMR trends, and ladder rankings.

## Feature tracking

Features are tracked in the Notion database **4v4.gg Backlog** (https://app.notion.com/p/436127f7d7d681a9b6f6f1f881a2d21c, data source `collection://436127f7-d7d6-815c-b3d0-000bc0a9c6a9`): one row per feature with Status (Idea / Next / In progress / Shipped / Dropped), Area, a "Needs relay deploy" checkbox, PR and plan links. Add a row when you start a feature, set the PR when you open one, and set Shipped once it is live (for relay changes: once the relay is deployed, not when merged). Plan detail stays in plan pages under the 4v4.gg Notion project page.

## Development Commands

```bash
# Start development server (port 3001; 3000 is conventionally tgr's)
npm run dev

# Production build (outputs to /build)
npm run build

# Preview production build locally
npm run preview
```

## Chat Relay

The frontend connects to a chat relay server that bridges the W3Champions SignalR chat service via SSE.

| Environment | URL | Notes |
|-------------|-----|-------|
| **Production** | `https://4v4gg-chat-relay.fly.dev` | Fly.io, persistent SQLite, always-on |
| **Dev (default)** | `https://4v4gg-chat-relay.fly.dev` | Uses fly.io relay - more stable than local |
| **Dev (local relay)** | `http://localhost:3002` | Only for developing the relay server itself |

Controlled by `VITE_CHAT_RELAY_URL` in `.env.local`. The fly.io relay is preferred for dev because the local server can crash or serve stale data.

To switch to local relay for server development:
```bash
# in .env.local
VITE_CHAT_RELAY_URL=http://localhost:3002
```

The relay server source is in `server/`. Token is injected via `POST /api/admin/token` with `X-API-Key` header.

**Relay-side feature switches** (`BLURB_ENABLED`, `BOT_ENABLED`, `ANNOUNCE_ENABLED`) and what each costs: see `server/OPERATIONS.md`. Match blurb generation is off by default.

**CORS:** the relay only allows `https://4v4.gg`, `localhost:3000` and `localhost:3001`. A dev server or preview on any other port gets no data back.

**Deploying the relay:** do not run `fly deploy` from a session. Merge to main; the Deploy relay GitHub Action ships `server/` daily at 12:00 UTC when it changed (or on a manual run). `server/deploy.sh` refuses anything that is not `origin/main`. Details in `server/OPERATIONS.md`, Deploying.

**Before pushing to main, say when it goes live and ask.** The frontend (Amplify) is live a few minutes after a push; relay changes (`server/`) only at the next 12:00 UTC run (16:00 Dubai). When a push includes `server/`, tell Chris how many hours until that run (or offer a manual "Run workflow" from the Actions tab, ~15 min downtime) and ask whether to push now. New frontend code must cope with the relay not having its matching change yet.

**Operations:** see `server/OPERATIONS.md` for the production runbook - backups (Litestream), DB corruption recovery, disk management, token refresh, and the June 2026 data-loss incident. Key rules: never scale the relay above 1 machine (volume split-brain), and the server intentionally exits rather than auto-repairing a corrupt DB.

## Architecture

### Data Flow
1. **W3Champions API** (`website-backend.w3champions.com`) provides all match and player data
2. **utils.js** contains 80+ functions for processing raw API responses (MMR calculations, percentiles, data enrichment)
3. Components consume processed data with 30-second polling intervals for live updates

### Key Files
- `src/lib/params.js` - API configuration (gameMode, gateway, season, map name mappings)
- `src/lib/utils.js` - Core data processing functions:
  - `processOngoingGameData()` - Live match formatting
  - `preprocessPlayerScores()` - Game stats percentile calculation
- `src/lib/api.js` - W3C API calls: `getPlayerTimelineMerged()` (season MMR timeline), `getPlayerTimelineAllTime()` (all seasons)
- `src/lib/formatters.js` - `geometricMean()` / `stdDev()` - Team MMR calculations

### MMR Chart Components

One component per MMR visualization - reuse these, don't hand-roll new ones:
- `src/components/MmrComparison.jsx` - Team-vs-team dot chart (D3). Fixed 700–2700 y-scale everywhere. Use the `variant` prop: `card` (home hero, news cards), `scorecard` (match tables), `micro` (chat/mini cards), `overlay` (OBS)
- `src/components/MmrSparkline.jsx` - MMR-over-time trend line (ladder rows, player profile)
- `src/components/MmrRangeBar.jsx` - Low/current/peak gradient bar (profile thermometer, player overlay)
- `src/components/OnlineMmrStrip.jsx` - Online-population beeswarm strip (Observatory, Replay)
- `src/lib/useATGroupIds.js` - Hook: arranged-team detection → AT group-ID arrays for MmrComparison

### Routing (React Router v5)
Main user-facing routes (see `src/Router.jsx` for the full list, including internal tooling pages):

| Route | Component | Purpose |
|-------|-----------|---------|
| `/` | Home | Homepage |
| `/live` | OngoingGames | All live matches |
| `/finished` | RecentlyFinished | Recently completed games |
| `/ladder` | Ladder | Player rankings by MMR |
| `/stats` | Stats | Ladder statistics (league/race/country distribution) |
| `/player` | PlayerProfile | Specific player's profile and ongoing game |
| `/match` | FinishedGamePage | Finished game by ID |
| `/observatory` | Observatory | Spectator dashboard |
| `/news` | News | News/digest feed |
| `/blog`, `/blog/:slug` | Blog, BlogPost | Blog listing and articles |
| `/chat` | Chat | W3C chat (via relay) |
| `/search` | ChatSearch | Retired: redirects to `/chat?q=` (search lives in /chat's field) |
| `/clips` | Clips | Video clips |
| `/hotkeys` | Hotkeys | Hotkey editor, exports CustomKeys.txt (data: `scripts/hotkeys/`, neutrals cut to the 4v4 pool) |
| `/replay`, `/replay-lab` | Replay, ReplayLab | Replay analysis tools |
| `/stream`, `/mystream` | PlayerStream, MyStreamPage | Stream-optimized views |
| `/overlay/*` | OverlayIndex etc. | OBS overlays |
| `/style` | StyleReference | Visual design-token reference |

### Component Patterns
- **Functional components with hooks** for newer code (OnGoingGames, Game, PlayerProfile)
- **Class components** for legacy code (Queue, Ladder, Navbar, Team)
- Container/presenter pattern: OngoingGame (fetches/processes) → Game (renders)

### Styling Stack
- Shared components in `src/components/ui.jsx` (styled-components); no third-party UI kit
- Styled Components for dynamic CSS-in-JS
- Custom CSS variables in `src/styles/App.css` (see Design System below)
- Custom fonts: Friz Quadrata (headings), Inconsolata (numbers)

## Design System

**Single source of truth:** `src/lib/design-tokens.js`

All design tokens (colors, fonts, spacing, etc.) are defined in `design-tokens.js`. This file is imported by:
- `StyleReference.jsx` - Visual reference at `/style`
- Components that need token values directly (e.g. d3 charts import `chartColors`/`chartSeries` instead of hardcoding hex)

**Validate consistency:** `npm run validate-tokens` - Checks that App.css matches design-tokens.js

### Pages outside the app (artifacts, demos, mockups)

The same design system applies to anything made about 4v4.gg that is not app code: claude.ai artifacts, demo boards, design canvases, decks, screenshots boards. Do not pick generic fonts or palettes for these.

- Fonts: Friz Quadrata for headings, Inconsolata for text and numbers, Libre Baskerville for body serif. Friz is not on Google Fonts: embed `src/assets/fonts/friz-quadrata-std-bold-587034a220f9f-webfont.woff` as a `data:font/woff;base64,...` `@font-face` (artifact pages block other font hosts). Inconsolata and Libre Baskerville load from Google Fonts.
- Colours: copy the values from the tokens in `src/styles/App.css` (`--gold`, `--parchment`, `--surface-*`, `--grey-*` and so on) into the page's own `:root`; dark navy ground, gold for the brand and active states.
- Patterns: follow Usage Patterns below (player names in Friz on parchment, labels as uppercase mono, wins green, losses red).
- When showing real UI, prefer screenshots of the app itself (dev server or production) over re-drawing it.

### Quick Reference

| Category | Tokens |
|----------|--------|
| Colors | `--gold` `--brass` `--parchment` `--ink` `--hairline` `--hairline-strong` `--green` `--red` `--blue` `--cyan` `--amber` `--at-purple` `--team-blue` `--team-red` `--grey-light` `--grey-mid` `--grey-dark` |
| Fonts | `--font-display` (Friz Quadrata) `--font-mono` (Inconsolata) `--font-body` (Libre Baskerville) |
| Type scale | `--text-xxxs` (11px) `--text-xxs` (12px) `--text-xs` (14px) `--text-sm` (16px) `--text-base` (18px) `--text-lg` (24px) `--text-xl` (34px) |
| Spacing | `--space-1` (4px) `--space-2` (8px) `--space-3` (12px) `--space-4` (16px) `--space-6` (24px) `--space-8` (32px) `--space-12` (48px) |
| Borders | `--radius-sm` (2px) `--radius-md` (4px) `--radius-lg` (8px) `--radius-full` `--border-thin` `--border-thick` |
| Overlays | `--overlay-heavy` `--overlay-medium` `--overlay-light` |
| Surfaces | `--surface-1` `--surface-2` `--surface-3` `--panel-bg` `--panel-border` |
| Tints | `--gold-tint` `--green-tint` `--red-tint` (`-subtle` variants) `--gold-muted-rgb` (use as `rgba(var(--gold-muted-rgb), alpha)`) |
| League/race bars | `--league-grandmaster` … `--league-bronze`, `--race-human` … `--race-random` (gradients; same league = same color on every page) |
| Charts (JS) | `chartColors` / `chartSeries` exports - import for d3/SVG attribute values |

### Usage Patterns

Defined in `design-tokens.js` under `patterns`:

| Element | CSS |
|---------|-----|
| Player names | `font-family: var(--font-display); color: var(--parchment)` (all of them; gold is for the brand, primary button and active tab) |
| List item names | `font-family: var(--font-display); font-size: var(--text-base); color: #fff` |
| List item values | `font-family: var(--font-mono); font-size: var(--text-base); color: #fff` |
| Stats/MMR | `font-family: var(--font-mono); color: #fff` |
| Labels | `font: var(--text-xxs) var(--font-mono); text-transform: uppercase; letter-spacing: 0.1em; color: var(--grey-light)` (14px `labelLarge` for form fields) |
| Win values | `color: var(--green)` |
| Loss values | `color: var(--red)` |
| Live indicator | `width: 10px; height: 10px; background: var(--red); border-radius: 50%; animation: pulse 1.5s infinite` |
| Primary cards | `border: var(--border-thick) solid var(--gold); border-radius: var(--radius-md)` |
| Secondary cards | `border: 1px solid var(--grey-mid); border-radius: var(--radius-md)` |

### Shared Components

Import from `src/components/ui.jsx` (full list with variants: `components` in `design-tokens.js`, rendered on `/style`):
- `Button` - `$primary` / `$secondary` / `$ghost` / `$pill` variants
- `ResultBadge` - WIN / LOSS / W chip (`$won`, `$lost`, `$winner`)
- `Card`, `CardSubtle`, `ThemedCard` - gold / grey / border-theme containers
- `Dot` - Win/loss form indicator
- `Delta` - Signed MMR change chip
- `TeamBar` - Blue/red team indicator
- `PageNav`, `PageHero` - sibling tabs (no back links: the navbar does that); page eyebrow + title
- `Skeleton`, `SkeletonCircle` - loading placeholders
- `Select`, `Input`, `ConfirmModal`, `RaceIcon`, `CountryFlag`
- `PlayerSearch` - the one player-name search field (navbar, ladder, profile filter, overlay setup, replay-lab). Underline, Friz Quadrata gold text. Do not hand-roll another search input

Chat components live in `src/components/chat/`:
- `ChatMessage` - one message group (author + consecutive lines) in three variants: `feed` (/chat stream), `transcript` (profile recent conversations, digest pickers), `quote` (digest pull-quotes). Reuse it instead of hand-rolling message rows.
- `QuoteBlock` - "Speaker: text" strings grouped by speaker, rendered through the quote variant
- `GamesPanel` - live games and recent finishes in the /chat middle column. Game events are deliberately NOT in the message stream: it carries messages only, so it stays readable. Rows open the existing game card.

Reading the stream is the point of /chat, so: message lines are serif (`--font-body`), the "new" marker is seeded from `lib/chat/lastRead.js` (per-browser localStorage), and the stream's search field searches the archive (`components/chat/ChatArchiveSearch`, relay `/api/chat/search`): its results replace the stream while a query is set, and the stream stays mounted underneath. The field takes search syntax (`server/src/chatQuery.js`: words as prefixes, `"phrase"`, `-exclude`, `from:`, `before:`/`after:`), run on an FTS5 index (`server/OPERATIONS.md`, "Chat search index"). Public search only reaches back 24h; 7d / 30d / all need the admin key, and the relay enforces that (403 without it). The home page's quote link uses `/api/chat/locate` instead, which returns only an id.

**The stream is deliberately not virtualized.** react-virtuoso was removed because a virtual list has to guess the height of rows it has not rendered, then correct a paint later, and that correction is the jumpy scrolling. Two pieces replace it:
- `src/lib/chat/useStreamScroll.js` - records the row at the top of the viewport and its `offsetTop`, then after any change (older history above, a link card landing, an image decoding) moves `scrollTop` by exactly how far that row moved. Day dividers are excluded from anchoring: they belong ahead of the first row of their day, so older history from that day moves them up on purpose.
- `src/lib/chat/useStreamRows.js` - the rows pipeline, which keeps a row object referentially stable while its content is unchanged so the memoized row skips its render.

`ChatContext` (the digest/quote-browser transcript) shares `useStreamScroll` with `followTail: false`: newer messages page in at the *top* of that list, so it needs the same hold, but a transcript opens at the top and stays where the reader put it rather than chasing the newest line. Tests for both get their geometry from `src/test/helpers/layout.js`, because happy-dom reports every box as 0px and without it "at the end" and "at the top" look identical.

Two things break this by accident: spreading a row object anywhere in the pipeline (`{...item}` gives every row a new identity and the whole visible stream re-renders on each message), and keying an effect on an object rebuilt every render (`detectUnfurl` returns a fresh object, so an effect on it blanked every link card on every re-render). Do not reintroduce a virtual list to make /chat faster - at 429 rows the scroll handler costs 0.03ms per tick.

## API Integration

All data from W3Champions API:
- `GET /api/matches/ongoing` - Live games
- `GET /api/matches` - Finished games (global feed; `playerId` param is **ignored** - do NOT use this to get a player's matches)
- `GET /api/matches/search?playerId={tag}&gameMode=4&season={n}&gateway=20&pageSize={n}` - **Player match history** (the only endpoint that filters by player). Requires `season` param; omitting it returns 0 results. Current seasons: 24 (ended ~June 15 2026), 25 (started June 16 2026).
- `GET /api/matches/{id}` - Specific game details
- `GET /api/ladder/{race}` - Player rankings
- `GET /api/players/{battleTag}/mmr-rp-timeline` - MMR history
- `GET /api/personal-settings/{battleTag}` - Player profile (avatar, country)

## Assets

- `src/icons/` - Race icons (human, orc, elf, undead), league tier icons
- `public/heroes/` - 28 hero character images
- `public/backgrounds/` - Race backgrounds (human, orc, nightelf, undead)
- `public/backgrounds/themes/` - Theme background images (25+ files)
- `public/maps/` - Minimap images for each map

### Theme System

Themes are defined in `src/lib/borderThemes.js`. Each theme has: border style, background image, panel colors, blur, and shadow. The system is managed by:
- `src/lib/borderThemes.js` - Theme definitions (28 themes)
- `src/lib/ThemeContext.jsx` - React context, applies CSS custom properties to `<body>`
- `src/components/Navbar.jsx` - Theme picker dropdown in navbar

### Theme Background Sources

Best source: **warcraft.wiki.gg** - direct download, high-res, no authentication.

**Finding clean backgrounds (no logos/watermarks):**

1. Search for "No_text" login screens - these are the cleanest:
   - Pattern: `https://warcraft.wiki.gg/images/{Expansion}_Login_No_text.jpg`
   - Examples: `Wrath_Login_No_Text.jpg`, `Cataclysm_Login_No_text.jpg`, `Burning_Crusade_Login_No_Text.jpg`
   - Usually 1920x1080, sometimes 3840x2160 (4K)

2. Search for Chronicle/concept art by known artists:
   - Peter Lee (Chronicle volumes) - massive res (3000-5000px), stunning paintings
   - Astri Lohne, Bayard Wu, Glenn Rane - WC3 Reforged key art
   - Pattern: `https://warcraft.wiki.gg/images/Chronicle3_{Subject}.jpg`

3. Search for WC3 Reforged wallpapers/key art:
   - Pattern: `https://warcraft.wiki.gg/images/Warcraft_III_Reforged_-_{Subject}.jpg`
   - Pattern: `https://warcraft.wiki.gg/images/WCIIIR_Key_Art.png`
   - Usually 1920x1080 to 4096x2160

4. Verify before downloading:
   ```bash
   curl -sI "https://warcraft.wiki.gg/images/{filename}" | head -5
   ```
   Look for HTTP 200 and `content-type: image/jpeg` or `image/png`.

5. Download:
   ```bash
   curl -sL -o public/backgrounds/themes/{local-name}.jpg "https://warcraft.wiki.gg/images/{filename}"
   ```

6. Add to `borderThemes.js` with a matching theme entry and to the Assets.jsx theme-backgrounds section.

**Avoid:** Regular loading screens (have expansion logos baked in), fan art with watermarks, overhead map views.

**Rate limits:** warcraft.wiki.gg returns 429 if you hit it too fast. Add `sleep 2` between downloads.

### Map Images

Map minimap images are stored in `public/maps/` as PNG files. The filename is derived from the API's `mapId` by:

1. Stripping the `(4)` prefix (e.g., `(4)Ekrezem's Maze` → `Ekrezem's Maze`)
2. Removing all spaces (`Ekrezem's Maze` → `Ekrezem'sMaze`)
3. Removing apostrophes (`Ekrezem'sMaze` → `EkrezemsMaze`)

**If a map image is missing:**

1. Check the browser console/network tab for the 404'd filename (e.g., `/maps/SomeNewMap.png`)
2. Find the map ID on wc3maps **via their API, not the site search**. The site
   search 404s, and the API ranks ladder maps below mods and custom maps, so a
   plain name lookup for a common melee map returns everything except the one
   you want.
   ```bash
   # The parameter is `query`. q / search / name / term are silently ignored
   # and return the same default list.
   curl -s "https://wc3maps.com/api/search?query=Tidehunters" | python3 -m json.tool
   ```
3. Confirm you have the W3C ladder version, not an edit or a winter re-skin, by
   checking the `path` field:
   ```bash
   curl -s "https://wc3maps.com/api/map/446664"
   # -> "path": "54_w3c_260615_2308_Tidehunters_v1.2.w3x"
   ```
   A `w3c_` prefix means it is W3Champions' own upload. If search cannot find
   the map at all, W3C's uploads cluster by batch (the June 2026 pool sits
   around id 446200-446900), so scanning that band for `w3c_` in the path
   works. Scan serially with a short sleep and retries: concurrent requests get
   rate limited and return nothing, which looks identical to "no results".
4. Download the minimap image:
   ```bash
   curl -sL -o public/maps/{CleanName}.png "https://wc3maps.com/static/maps/{MAP_ID}/archive/war3mapMap.jpg"
   ```
   Example for Deadlock LV:
   ```bash
   curl -sL -o public/maps/DeadlockLV.png "https://wc3maps.com/static/maps/248157/archive/war3mapMap.jpg"
   ```
5. Check what you downloaded before committing. Several candidates with the
   right name turned out to be the wrong map; a contact sheet of the new files
   side by side catches it in seconds.
6. The `getMapImageUrl()` function in `Game.jsx` handles the name transformation

**Current 4v4 maps:** Ferocity, EkrezemsMaze, Snowblind, NorthshireLV, OrdealGround, GoldRush, RoyalGardens, NerubianPassage, PaintedWorld, Nightopia, IndigoKeeper, Deadlock, TwilightRuinsLV, WellspringTemple, SanctuaryLV, BloodvenomFallsv2, Lilious, NorthmarshRuin, RuinsofAlterac

**Current 1v1 maps** (the profile's solo match history renders these): AutumnLeavesv2, EchoIslesv2, FadingAutumn, Hammerfall, LastRefuge, NorthernIsles, Scrimmage, ShallowGrave, Springtime, Tidehunters, TurtleRockv2, TwistedMeadows
