#!/usr/bin/env node
// Runs Hearthlands AI matches headlessly in Chrome and writes a JSON result file.
// Usage: node tools/arena.mjs --games 8 --p0 bot --p1 builtin:2 --max 2400 --out result.json
//   --gm 1 removes the built-in rival's gathering bonus; --dt sets the simulation step (default 0.05; the real game uses 0.0083 to 0.025)
//   --pre "js" runs in the page before the games (e.g. HL.DIFF[3].gm=1 removes Hard's gathering bonus)
//   side spec: bot | bot:{"attackSize":12} | @params.json | builtin:0..3   (--replay records each game for the report viewer)       (add --apm 150 to cap each side's actions per minute)
// Needs Google Chrome installed (CHROME env var overrides the path).
import fs from 'node:fs';
import { startArena } from './lib/arena-core.mjs';
import { matchConfigs, summarise } from './lib/matches.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => x.startsWith('--') ? a.concat([[x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]]) : a, []));
const cfgs = matchConfigs({ games: args.games === undefined ? 4 : +args.games, max: +args.max || 2400, seed0: +args.seed || 1, apm: +args.apm || 0, replay: !!args.replay, dt: args.dt ? +args.dt : undefined, gm: args.gm !== undefined ? +args.gm : undefined, civs: args.civs && args.civs.split(','), p0: args.p0, p1: args.p1 });
const arena = await startArena();
if (args.pre) await arena.eval(args.pre);
const t0 = Date.now();
const results = await arena.run(cfgs);
if (args.eval) console.log('eval ->', JSON.stringify(await arena.eval(args.eval)));
const out = summarise(results, { label: args.label || null, args: { p0: args.p0 || 'bot', p1: args.p1 || 'bot', max: +args.max || 2400 }, wallSeconds: Math.round((Date.now() - t0) / 1000) });
if (args.out) fs.writeFileSync(args.out, JSON.stringify(out));
for (const r of results) console.log(`${r.cfg.civ0.padEnd(9)} seed ${String(r.cfg.seed).padStart(3)}  winner ${String(r.contenderWinner).padEnd(5)} game-time ${String(Math.floor(r.time / 60)).padStart(2)}:${String(r.time % 60).padStart(2, '0')}  wall ${(r.wallMs / 1000).toFixed(1)}s  APM ${r.apm.join('/')}  errors ${r.errors}${r.lastError ? '\n  ' + r.lastError.split('\n').slice(0, 3).join('\n  ') : ''}`);
console.log(`\nwins: p0=${out.wins.p0}  p1=${out.wins.p1}  draws/timeouts=${out.wins.draw}  (${out.wallSeconds}s wall)`);
arena.close(); process.exit(0);
