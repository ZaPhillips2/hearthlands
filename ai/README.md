# Hearthlands AI player

A scripted AI that plays Hearthlands through the same command path a human click uses, plus the tools to let it play itself, tune itself and be reviewed at accelerated speed. Nothing here changes the game unless the page is opened with `?ai` in the address.

## What is where

| File | What it does |
|---|---|
| `index.html` (bottom of the script, "AI hook") | Exposes `window.HL` when the URL has `?ai`: start a match, read what one side can see, send commands. One other change: `endGame` records who won (`G.win`). |
| `ai/bot.js` | The bot ("warlord"). Sees only its own side's fog of war. Every tunable number is in `DEFAULTS`. |
| `ai/arena.js` | Plays whole games inside the page with no drawing (about 150-200x real time) and records economy and army every 30 game-seconds. |
| `ai/watch.js` | Spectator mode: `index.html?ai&watch&civ0=romans&seed=3&p0=champion&p1=builtin:3&speed=16`. Whole map visible, stats panel, 1x to 64x. `p0`/`p1` are `bot`, `champion`, `bot:{json}` or `builtin:0-3`. |
| `ai/champion.json` | The current best tuned settings. |
| `ai/reports/` | Logs of each tuning run. |
| `tools/arena.mjs` | Command line: run N games headlessly and print/save the results. |
| `tools/evolve.mjs` | Self-play tuning loop (vary settings, play, keep what clearly wins). |
| `tools/video.mjs` | Renders a recorded game (`arena.mjs --replay`) to an MP4: slower while soldiers are dying, faster while both sides build up. Needs only Chrome. |
| `tools/report.mjs` | Builds one self-contained HTML report with charts and a replay viewer (works on a phone). |

Needs Node 20+ and Google Chrome. No npm packages.

## Commands

```
node tools/arena.mjs --games 16 --p0 @ai/champion.json --p1 builtin:3 --out result.json   # built-in rival, level 0-3
node tools/arena.mjs --games 16 --p0 @ai/champion.json --p1 bot --out duel.json            # versus the untuned bot, sides swapped
node tools/arena.mjs --games 16 --p0 @ai/champion.json --p1 builtin:3 --apm 100            # cap actions per minute
node tools/arena.mjs --games 16 --p0 @ai/champion.json --p1 builtin:3 --pre "HL.DIFF[3].gm=1"    # remove Hard's 25% gathering bonus
node tools/arena.mjs --games 8 --p0 @ai/champion.json --p1 builtin:3 --dt 0.0083333              # step the simulation like the real game at 60 fps
node tools/arena.mjs --games 1 --p0 @ai/champion.json --p1 builtin:3 --replay --out rep.json && node tools/video.mjs --in rep.json --out game.mp4
node tools/evolve.mjs --gens 12 --cands 6 --workers 4 --out ai/reports/evolve.json
node tools/report.mjs --evolve ai/reports/evolve.json --champion ai/champion.json --val "Built-in Hard=hard.json" --replays "Game=rep.json" --out report.html
```

## What the bot is allowed to know

- Its own units and buildings in full.
- Enemy units only while one of its units or buildings can see them; enemy buildings are remembered where they were last seen.
- Terrain and resource positions it has explored.
- **One piece of map knowledge it does use:** the map is point-symmetric (the enemy hall is the mirror image of its own), so it knows where to send its first attack. A human who has played the map knows this too. Remove it by deleting `S.enemyTC` in `bot.js` if you want a pure scout-first bot; the army then sweeps unexplored ground.

## Fair play against a human

- The bot thinks twice per game-second (`thinkEvery` 0.5) and issues about 10-20 commands a minute. A command that orders a whole group counts as one.
- `--apm N` / `HL.attach(..., {apm: N})` caps commands per minute with a token bucket.
- The built-in rival cheats a little (a gathering bonus at levels 2 and 3, and it sees the whole map). The bot does not.

## Known limits

- Headless games step the simulation at 0.05 s; the real game steps at most 0.025 s. Results should match closely but are not identical (see the report).
- No walls, gates, monks, siege, towers or diplomats yet; only the first 3 buildings types of each military kind are used.
- The simulation uses `Math.random` in places, so the same seed does not replay identically.

## Letting the bot play your side of a head-to-head match

Zach's multiplayer runs the battle in the **host's** browser, and the host's own clicks go straight into the same
`doCmd(0, ...)` call the bot uses. So the bot can sit in the host's seat and the friend joins normally from any copy of the game.

1. Serve the folder (`python3 -m http.server 8000`) and open `http://localhost:8000/?ai&botme`.
2. Open **Head to head**, type a name, pick a people, **Host a match**, and send the 4-letter code to your friend.
   They open their own copy of the game (the public one is fine), click **Join** and enter the code.
3. When they have joined, press **Start match**. The bot takes over your seat on its own; the switch in the bottom-left
   corner ("AI is playing for you") turns it off, and you are in control again.

Notes: keep the host tab visible and in front (browsers slow hidden tabs, which slows the game for both players);
the bot only sees what the host seat could see (fog of war) and uses `ai/champion.json`.
It plays the host seat only, because the host is the only browser that holds the real game state.

### Playing as a guest in a match somebody else hosts

The same switch works when you **join** a match (`?ai&botme`, then Join and the host's code). A guest's page holds a mirror of the
host's game (units every 0.2 s, buildings every 0.8 s), so the bot reads that mirror and sends its commands to the host exactly as your
mouse clicks would. The host needs nothing from this branch: any copy of the game with the multiplayer code works, including `main`.
Expect the bot to be a little less sharp than as host, because it acts on information up to a fraction of a second old. This path has
not been tried against a real connection yet.
