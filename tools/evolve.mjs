#!/usr/bin/env node
// Self-play tuning of the Hearthlands bot. Each generation mutates the current champion's parameters, plays every
// candidate against the built-in Hard rival and against the champion (sides swapped), and promotes a candidate only if it
// clearly beats the champion on fresh seeds. Writes a full log so progress can be reviewed.
// Usage: node tools/evolve.mjs --gens 12 --cands 6 --workers 4 --out ai/reports/evolve.json [--start '{"attackSize":12}']
import fs from 'node:fs';
import { startArena } from './lib/arena-core.mjs';
import { matchConfigs, summarise, scoreSide, DEFAULT_CIVS } from './lib/matches.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => x.startsWith('--') ? a.concat([[x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]]) : a, []));
const GENS = +args.gens || 10, CANDS = +args.cands || 6, WORKERS = +args.workers || 4, MAX = +args.max || 1800, VS_BUILTIN = +(args.builtin ?? 3);
const NB = +args.nb || 6, NN = args.nn === undefined ? 6 : +args.nn, ND = +args.nd || 4, DT = +args.dt || 0.025; // games per candidate vs Hard with its bonus, vs Hard without it, and duels vs the champion
const RANGES = { // [min, max, integer?]
  vilTarget: [18, 46, 1], ageUpVils: [8, 30, 1], age3Vils: [16, 40, 1], barracks1At: [4, 24, 1], milStartVils: [0, 28, 1], vilFoodReserve: [0, 120, 1],
  attackSize: [6, 45, 1], attackGrow: [0, 10, 1], retreatRatio: [0.1, 0.9], foodW: [0.2, 0.6], woodW: [0.15, 0.5], goldW: [0.05, 0.35], stoneW: [0, 0.12],
  wSpear: [0, 2.5], wSword: [0, 2.5], wPike: [0, 2.5], wHsword: [0, 2.5], wArcher: [0, 2.5], wSkirm: [0, 2], wCrossbow: [0, 2.5], wScout: [0, 1.5], wKnight: [0, 2.5], wHlancer: [0, 2.5], wUU: [0, 3],
  rangeAt: [1, 3, 1], stableAt: [1, 3, 1], barracksMax: [1, 4, 1], counter: [0, 3],
  floorStart: [120, 360, 1], floorBase: [0, 10, 1], floorRate: [0, 6], queueDepth: [1, 4, 1], barracksPerVils: [4, 30, 1], parallelBuild: [0, 1, 1],
  focus: [0, 1, 1], focusEvery: [0.5, 3], focusRange: [4, 10], heroRetreat: [0, 0.5], vilFlee: [0, 1, 1]
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
function mutate(p, sigma) {
  const q = { ...p };
  for (const [k, [lo, hi, int]] of Object.entries(RANGES)) {
    if (rnd() > 0.35) continue;
    const base = q[k] ?? (lo + hi) / 2; let v = base + gauss() * sigma * (hi - lo);
    v = clamp(v, lo, hi); q[k] = int ? Math.round(v) : +v.toFixed(3);
  }
  return q;
}

const arenas = await Promise.all(Array.from({ length: WORKERS }, () => startArena()));
async function runAll(cfgs) { // spread configs over the workers, keep order
  const chunks = arenas.map(() => []); cfgs.forEach((c, i) => chunks[i % WORKERS].push([i, c]));
  const out = new Array(cfgs.length);
  await Promise.all(chunks.map(async (ch, w) => { if (!ch.length) return; const res = await arenas[w].run(ch.map(x => x[1])); res.forEach((r, j) => { out[ch[j][0]] = r; }); }));
  return out;
}
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;

let champ = { ...(args.start ? JSON.parse(args.start) : {}) };
const log = { started: new Date().toISOString(), settings: { GENS, CANDS, NB, ND, MAX, VS_BUILTIN }, gens: [] };
const save = () => { if (args.out) fs.writeFileSync(args.out, JSON.stringify(log)); };
console.log(`evolve: ${GENS} generations, ${CANDS} candidates each, ${WORKERS} workers`);

for (let g = 0; g < GENS; g++) {
  const t0 = Date.now(), sigma = Math.max(0.05, 0.18 * (1 - g / (GENS * 1.3))), seed0 = (+args.seedbase || 1000) + g * 100;
  const cands = [{ name: 'champion', p: champ }]; for (let i = 0; i < CANDS; i++) cands.push({ name: 'c' + i, p: mutate(champ, sigma) });
  if (g === 0 && args.extra) cands.push({ name: 'seed', p: JSON.parse(fs.readFileSync(args.extra, 'utf8')) }); // a hand-made starting variant
  const cfgs = [];
  cands.forEach((c, ci) => {
    // vs the built-in rival: same seeds/civs for every candidate so scores are comparable
    for (const cfg of matchConfigs({ games: NB, max: MAX, seed0, civs: DEFAULT_CIVS, p0: c.p, p1: 'builtin:' + VS_BUILTIN, dt: DT })) cfgs.push({ ...cfg, tag: { ci, kind: 'builtin' } });
    // vs the same rival with its 25% gathering bonus removed (a fairer rung)
    if (NN) for (const cfg of matchConfigs({ games: NN, max: MAX, seed0: seed0 + 25, civs: DEFAULT_CIVS, p0: c.p, p1: 'builtin:' + VS_BUILTIN, dt: DT, gm: 1 })) cfgs.push({ ...cfg, tag: { ci, kind: 'nobonus' } });
    // duels against the champion, two seeds each way (the champion row only needs the builtin games)
    if (ci > 0) for (const cfg of matchConfigs({ games: ND, max: MAX, seed0: seed0 + 50, civs: DEFAULT_CIVS, p0: c.p, p1: champ, dt: DT })) cfgs.push({ ...cfg, tag: { ci, kind: 'duel' } });
  });
  const res = await runAll(cfgs);
  const rows = cands.map(() => ({ b: [], n: [], d: [], bw: 0, bn: 0, nw: 0, nn: 0, dw: 0, dn: 0, bt: [] }));
  res.forEach(r => {
    const { ci, kind } = r.cfg.tag, side = r.cfg.contenders.indexOf('p0'), row = rows[ci], sc = scoreSide(r, side, MAX);
    if (kind === 'builtin') { row.b.push(sc); row.bn++; if (r.winner === side) { row.bw++; row.bt.push(r.time); } }
    else if (kind === 'nobonus') { row.n.push(sc); row.nn++; if (r.winner === side) row.nw++; }
    else { row.d.push(sc / 1.4); row.dn++; if (r.winner === side) row.dw++; }
  });
  // simple, auditable promotion rule: combined = 0.35 x score vs Hard + 0.35 x score vs Hard without its bonus + 0.30 x duel win share vs the champion
  // (the champion's duel share is taken as 0.55); a variant is promoted only if it beats the champion's combined score by 0.04 and does not lose the duel
  const ev = r => mean(r.b) * (NN ? .35 : .7) + (NN ? mean(r.n) * .35 : 0);
  const comb = rows.map((r, i) => i === 0 ? ev(r) + 0.3 * 0.55 : ev(r) + 0.3 * (r.dn ? r.dw / r.dn * 1.1 : .5));
  const champComb = comb[0];
  let bi = 1; for (let i = 2; i < cands.length; i++) if (comb[i] > comb[bi]) bi = i;
  const promote = comb[bi] > champComb + 0.04 && rows[bi].dw * 2 >= rows[bi].dn;
  const entry = {
    gen: g, sigma: +sigma.toFixed(3), seconds: Math.round((Date.now() - t0) / 1000), games: res.length,
    champion: { params: champ, noBonusWins: rows[0].nw, noBonusGames: rows[0].nn, builtinWins: rows[0].bw, builtinGames: rows[0].bn, builtinScore: +mean(rows[0].b).toFixed(3), medianWinMin: rows[0].bt.length ? +(rows[0].bt.sort((a, b) => a - b)[rows[0].bt.length >> 1] / 60).toFixed(1) : null },
    candidates: cands.slice(1).map((c, i) => ({ name: c.name, params: c.p, noBonusWins: rows[i + 1].nw, noBonusGames: rows[i + 1].nn, builtinWins: rows[i + 1].bw, builtinGames: rows[i + 1].bn, builtinScore: +mean(rows[i + 1].b).toFixed(3), duelWins: rows[i + 1].dw, duelGames: rows[i + 1].dn, combined: +comb[i + 1].toFixed(3) })),
    bestCandidate: cands[bi].name, promoted: promote, championCombined: +champComb.toFixed(3)
  };
  if (promote) champ = cands[bi].p;
  entry.newChampion = champ; log.gens.push(entry); log.champion = champ; save();
  console.log(`gen ${String(g).padStart(2)}  champion ${rows[0].bw}/${rows[0].bn} vs Hard, ${rows[0].nw}/${rows[0].nn} vs Hard-no-bonus  best cand ${cands[bi].name}: ${rows[bi].bw}/${rows[bi].bn}, ${rows[bi].nw}/${rows[bi].nn}, ${rows[bi].dw}/${rows[bi].dn} duel, combined ${comb[bi].toFixed(2)} vs ${champComb.toFixed(2)}  ${promote ? 'PROMOTED' : 'kept'}  (${entry.seconds}s)`);
}
arenas.forEach(a => a.close());
console.log('final champion params:', JSON.stringify(champ));
process.exit(0);
