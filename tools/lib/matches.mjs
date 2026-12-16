// Builds match configs and summarises results. Side spec: bot | bot:{json params} | builtin:N
export const DEFAULT_CIVS = ['romans', 'greeks', 'mongols', 'norse', 'japanese', 'chinese', 'egyptians', 'english'];
import fs from 'node:fs';
export const parseSide = s => {
  if (typeof s === 'string' && s.startsWith('@')) return { bot: JSON.parse(fs.readFileSync(s.slice(1), 'utf8')) }; if (!s || s === 'bot') return { bot: {} }; if (typeof s === 'object') return s.builtin != null ? { builtin: s.builtin } : { bot: s }; if (s.startsWith('builtin:')) return { builtin: +s.slice(8) }; if (s.startsWith('bot:')) return { bot: JSON.parse(s.slice(4)) }; throw new Error('bad side spec ' + s); };

// Both sides play the same civilization each game (so civ balance cancels). Against a bot, sides swap on odd games
// so map position cancels too. "contenders" records which spec (p0 or p1) is on which side.
export function matchConfigs({ games, max = 2400, seed0 = 1, apm = 0, civs, p0, p1, replay = false, dt, gm }) {
  const A = parseSide(p0), B = parseSide(p1), civList = civs && civs.length ? civs : DEFAULT_CIVS, out = [];
  for (let g = 0; g < games; g++) {
    const swap = !A.builtin && !B.builtin && g % 2 === 1, s0 = swap ? B : A, s1 = swap ? A : B, civ = civList[Math.floor(g / (swap || (!A.builtin && !B.builtin) ? 2 : 1)) % civList.length];
    const c = { civ0: civ, civ1: civ, seed: seed0 + (swap ? g - 1 : g), maxTime: max, apm, replay, dt, gm, contenders: swap ? ['p1', 'p0'] : ['p0', 'p1'] };
    c.bot0 = s0.bot || null; if (s1.builtin != null) c.builtin = s1.builtin; else c.bot1 = s1.bot || null;
    out.push(c);
  }
  return out;
}
export function summarise(results, extra) {
  const wins = { p0: 0, p1: 0, draw: 0 };
  for (const r of results) { const w = r.winner < 0 ? 'draw' : r.cfg.contenders[r.winner]; r.contenderWinner = w; wins[w]++; }
  return { when: new Date().toISOString(), wins, ...extra, results };
}

// Smooth score for one side of a finished game: a win is worth 1 (plus up to 0.15 for finishing sooner),
// a draw 0.2, a loss 0; 0.25 x its share of the fighting (kills / (kills + losses)) breaks ties between near-equal games.
export function scoreSide(r, side, max) {
  const me = r.final[side], share = (me.kills + me.lost) ? me.kills / (me.kills + me.lost) : 0.5;
  const res = r.winner < 0 ? 0.2 : r.winner === side ? 1 + 0.15 * Math.max(0, 1 - r.time / max) : 0;
  return res + 0.25 * share;
}
