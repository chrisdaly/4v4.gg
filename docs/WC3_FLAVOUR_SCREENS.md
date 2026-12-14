# WC3 flavour screens

Ten concepts for empty, error and loading states, mocked up for the player gate
(Dec 2026): https://claude.ai/artifact/EWrGsGoALYgUWB1frrfkQ5

Unit and hero lines were written from memory. Check them against the game's
sound set before shipping any new one.

## In use (player gate, `src/components/profile/PlayerGate.jsx`)

| Concept | State |
|---|---|
| Who Do You Voodoo: Shadow Hunter, account rows with a season strip | Several accounts share the name |
| Hero Portrait: Demon Hunter, "I'm blind, not deaf." | No such player |

## Saved for elsewhere

| Concept | What it is | Where it could go |
|---|---|---|
| Fog of War | 4v4 minimap under fog with a ping (tried as the search screen; radar sweep plus ping plus zoom was nauseating, keep any reuse still) | A loading state that lasts long enough to read, e.g. replay parsing |
| Peon on Strike | Big "Me not that kind of orc!" over a background | Any not-found or refused action. Blocked on peon art: `public/heroes/` has heroes only |
| Has Left the Game | In-game chat log ending "X has left the game." | Player who has gone quiet (profile "away" state), dead chat stream, a relay disconnect |
| Red Error Text | Center-screen yellow order-failed text plus a command card | Form validation and failed actions (search with no results, bad replay upload) |
| The Tavern | Greyed hero row with one empty "?" slot | Empty states that list people: no allies yet, empty compare picker |
| Stuck Loading Screen | Theme background, green bar stalling near 87%, a loading tip | Slow page loads (replay parse, Truesight), a real place for loading tips |
| Quest Failed | Quest log with requirements ticked and crossed, "alternate quests" | Smurf / alt checks that find nothing, failed replay imports, site-wide 404 |
| Defeat Screen | Red DEFEAT over a scoreboard row of zeros | Site-wide 404, or a fun "your worst game" card |
