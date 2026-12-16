#!/usr/bin/env node
// Builds one self-contained HTML report (charts + a replay viewer) from arena/evolve result files.
// Usage: node tools/report.mjs --evolve ai/reports/evolve.json --champion ai/champion.json \
//          --val "Built-in Hard=hard.json,Untuned bot=base.json" --replays "Champion vs Hard=rep1.json" --out report.html
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => x.startsWith('--') ? a.concat([[x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]]) : a, []));
const pairs = s => (s && s !== true ? s.split(',').map(x => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)]; }) : []);
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const mmss = t => Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');

const evolve = args.evolve ? read(args.evolve).gens : [];
const champion = args.champion ? read(args.champion) : (evolve.length ? evolve[evolve.length - 1].newChampion : {});
// defaults come from the bot file itself so they can never drift
const stub = { HL: { T: 32, N: 80, UN: {}, BD: {} } }; new Function('window', fs.readFileSync(path.join(root, 'ai/bot.js'), 'utf8'))(stub);
const DEF = stub.HLBots.DEFAULTS;
const WHAT = {
  vilTarget: 'villagers to stop at', ageUpVils: 'villagers wanted before the Banner Age', age3Vils: 'villagers wanted before the Crown Age', barracks1At: 'villagers when the first barracks goes up', milStartVils: 'villagers before any soldiers are trained',
  vilFoodReserve: 'food held back for villagers', attackSize: 'army size that launches the first attack', attackGrow: 'extra soldiers needed for each later attack', retreatRatio: 'pulls back when its local strength drops below this share of the enemy’s',
  foodW: 'share of villagers on food', woodW: 'share on wood', goldW: 'share on gold', stoneW: 'share on stone', counter: 'how strongly it counters what it sees', rangeAt: 'age to build an archery range', stableAt: 'age to build a stable', barracksMax: 'barracks to build'
};
const unitName = { wSpear: 'spearmen', wSword: 'swordsmen', wPike: 'pikemen', wHsword: 'heavy swordsmen', wArcher: 'archers', wSkirm: 'skirmishers', wCrossbow: 'crossbowmen', wScout: 'scouts', wKnight: 'knights', wHlancer: 'heavy lancers', wUU: 'unique unit' };
const params = Object.keys(champion).filter(k => k !== 'name' && champion[k] !== DEF[k]).map(k => ({ k, from: DEF[k], to: champion[k], what: WHAT[k] || (unitName[k] ? 'preference for ' + unitName[k] : '') }));

const validation = [], cards = [], replays = [];
let wall = 0, gameSecs = 0;
for (const [label, f] of pairs(args.val)) {
  const d = read(f), res = d.results, wins = res.filter(r => r.contenderWinner === 'p0').length, losses = res.filter(r => r.contenderWinner === 'p1').length, draws = res.length - wins - losses;
  const wt = res.filter(r => r.contenderWinner === 'p0').map(r => r.time).sort((a, b) => a - b);
  validation.push({ label, games: res.length, wins, losses, draws, medianWin: wt.length ? mmss(wt[wt.length >> 1]) : null, apm: Math.round(res.reduce((a, r) => a + r.apm[0], 0) / res.length) });
  res.forEach(r => { wall += r.wallMs; gameSecs += r.time; });
}
const find = s => validation.find(v => v.label.toLowerCase().includes(s));
const card = (v, l) => v && cards.push({ n: `${v.wins} / ${v.games}`, l, color: v.wins / v.games >= .75 ? 'var(--ok)' : v.wins / v.games >= .4 ? 'var(--gold)' : 'var(--bad)' });
card(find('hard'), 'games won against the built-in Hard rival'); card(find('without'), 'games won against Hard with its gathering bonus removed'); card(find('normal'), 'games won against the built-in Normal rival'); card(find('untuned'), 'games won against the untuned starting bot');
const hum = find('capped'); if (hum) cards.push({ n: `${hum.wins} / ${hum.games}`, l: `games won against Hard with actions capped at 100 a minute (the bot only uses about ${hum.apm})`, color: 'var(--gold)' });
if (wall) cards.push({ n: Math.round(gameSecs / (wall / 1000)) + '×', l: 'faster than real time (headless self-play)' });

for (const [label, f] of pairs(args.replays)) {
  const d = read(f);
  d.results.filter(r => r.replay).forEach((r, i) => {
    const side = ['left (blue)', 'right (red)'], who = r.winner < 0 ? 'no winner by ' + mmss(r.time) : side[r.winner] + ' won at ' + mmss(r.time);
    const lab = `${label}${d.results.length > 1 ? ' #' + (i + 1) : ''} — ${r.cfg.civ0}`;
    const info = `<b>${lab}</b><br>${who}<br>Actions per minute: left ${r.apm[0]}, right ${r.apm[1]}<br>Kills: ${r.final[0].kills} (left) · ${r.final[1].kills} (right)<br>Buildings razed: ${r.final[0].razed} · ${r.final[1].razed}<br>Made in ${(r.wallMs / 1000).toFixed(1)}s of computer time.`;
    replays.push({ label: lab, info, series: r.series, b64: zlib.gzipSync(JSON.stringify(r.replay)).toString('base64') });
  });
}
let commit = ''; try { commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim(); } catch {}
const data = {
  title: 'Hearthlands AI — progress report', subtitle: `${new Date().toISOString().slice(0, 10)} · code ${commit} · simulated games, no humans involved`,
  cards, valnote: args.valnote || 'Fresh games on maps the tuning never saw. Both sides play the same civilization; the bot plays the left side against the built-in rival, and sides alternate in bot-versus-bot games.',
  validation, evolve, params, replays, findings: args.findings ? read(args.findings) : [],
  videos: pairs(args.videos).map(([title, src]) => ({ title, src })),
  repro: args.repro || 'node tools/arena.mjs --games 16 --p0 @ai/champion.json --p1 builtin:3 --out result.json\nnode tools/evolve.mjs --gens 12 --out evolve.json\nopen index.html?ai&watch&p0=champion&p1=builtin:3&speed=16   (served from a local web server)'
};
const html = fs.readFileSync(path.join(root, 'tools/report-template.html'), 'utf8').replace('/*DATA*/null', () => JSON.stringify(data));
fs.writeFileSync(args.out || 'report.html', html);
console.log(`wrote ${args.out || 'report.html'}  (${(html.length / 1e6).toFixed(2)} MB, ${replays.length} replays, ${evolve.length} generations)`);
