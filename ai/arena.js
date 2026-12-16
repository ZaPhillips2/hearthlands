// Headless match runner. Plays whole games inside the page with no drawing, so a game of
// 30+ minutes of game time takes seconds. Driven by tools/arena.mjs, or call HL.runMatch from the console.
(function () {
'use strict';
const HL = window.HL, T = HL.T;
const value = u => { const c = HL.UN[u.type].cost || {}; return (c.f || 0) + (c.w || 0) + (c.g || 0) + (c.s || 0) || (HL.UN[u.type].hero ? 250 : 0); };

function snapshot(G) {
  const out = [];
  for (const o of [0, 1]) {
    const P = G.P[o]; let vils = 0, army = 0, armyValue = 0, blds = 0, mil = 0;
    for (const e of G.ents.values()) {
      if (e.owner !== o) continue;
      if (e.k === 'u') { if (e.type === 'vil' || HL.UN[e.type].base === 'vil') vils++; else { army++; armyValue += value(e); } }
      else if (e.k === 'b' && !HL.BD[e.type].flat && e.type !== 'wall') { blds++; if (e.built && HL.BD[e.type].train && e.type !== 'tc') mil++; }
    }
    out.push({ f: Math.floor(P.res.f), w: Math.floor(P.res.w), g: Math.floor(P.res.g), s: Math.floor(P.res.s), pop: G.pop[o], cap: G.cap[o], vils, army, armyValue, blds, mil, age: P.age,
      trained: P.stats.trained, lost: P.stats.lost, kills: P.stats.kills, razed: P.stats.razed, gathered: P.stats.gathered });
  }
  return out;
}

// cfg: { civ0, civ1, seed, bot0, bot1 (param objects or null), builtin (0-3, replaces bot1), maxTime (game seconds),
//        thinkEvery (s), apm (cap per side, 0 = none), dt (sim step), sampleEvery (s) }
const CLS = { vil: 0, inf: 1, rng: 2, cav: 3, siege: 4, monk: 5 };
const BIDX = Object.keys(HL.BD);
function replayMeta(G) {
  let terr = ''; for (let i = 0; i < HL.N * HL.N; i++) terr += HL.terr[i];
  const res = []; for (const e of G.ents.values()) if (e.k === 'r') res.push(e.rt, e.tx, e.ty);
  return { N: HL.N, terr, res, btypes: BIDX, civs: [G.P[0].cult, G.P[1].cult] };
}
function replayFrame(G, withB) {
  const u = [], f = { t: +G.time.toFixed(1), u };
  for (const e of G.ents.values()) if (e.k === 'u') u.push(e.id, HL.UN[e.type].hero ? 6 : (CLS[HL.UN[e.type].cls] ?? 1), e.owner, Math.round(e.x / HL.T * 10), Math.round(e.y / HL.T * 10), Math.max(1, Math.round(100 * e.hp / e.mhp)));
  if (withB) { const b = f.b = []; for (const e of G.ents.values()) if (e.k === 'b' && e.type !== 'wall') b.push(e.id, BIDX.indexOf(e.type), e.owner, e.tx, e.ty, e.w, e.h, Math.max(1, Math.round(100 * e.hp / e.mhp)), e.built ? 1 : 0); }
  return f;
}

HL.runMatch = function (cfg) {
  const t0 = performance.now();
  const dt = cfg.dt || 0.05, maxTime = cfg.maxTime || 2400, every = cfg.sampleEvery || 30;
  // cfg.gm overrides the built-in rival's gathering multiplier for this game only (1 = no bonus); other games get the game's own values back
  if (!HL._gm0) HL._gm0 = HL.DIFF.map(d => d.gm);
  HL.DIFF.forEach((d, i) => { d.gm = HL._gm0[i]; });
  if (cfg.gm != null && cfg.builtin != null) HL.DIFF[cfg.builtin].gm = cfg.gm;
  HL.newMatch({ civ0: cfg.civ0, civ1: cfg.civ1, seed: cfg.seed, builtin: cfg.builtin });
  const mk = (o, par) => par ? HLBots.warlord(par) : null;
  const agents = [mk(0, cfg.bot0), cfg.builtin != null ? null : mk(1, cfg.bot1)];
  HL.attach(agents, { thinkEvery: cfg.thinkEvery || 0.5, apm: cfg.apm || 0, seed: cfg.seed });
  const G = HL.G, series = []; let next = 0, steps = 0, nextRep = 0, repN = 0;
  const replay = cfg.replay ? { meta: replayMeta(G), frames: [] } : null, repEvery = cfg.replayEvery || 3;
  while (!G.over && G.time < maxTime) {
    if (G.time >= next) { series.push({ t: Math.round(G.time), p: snapshot(G) }); next += every; }
    if (replay && G.time >= nextRep) { replay.frames.push(replayFrame(G, repN++ % 2 === 0)); nextRep += repEvery; }
    HL.update(dt); steps++;
  }
  if (replay) replay.frames.push(replayFrame(G, true));
  const fin = snapshot(G); series.push({ t: Math.round(G.time), p: fin });
  const A = HL.agentState, mins = Math.max(1, G.time / 60);
  const lead = (fin[0].kills + 3 * fin[0].razed) - (fin[1].kills + 3 * fin[1].razed);
  return {
    cfg, winner: G.over ? (G.win ? 0 : 1) : -1, over: !!G.over, time: Math.round(G.time), leader: lead > 0 ? 0 : lead < 0 ? 1 : -1,
    final: fin, series, apm: [Math.round(A.log[0].length / mins), Math.round(A.log[1].length / mins)], errors: A.err || 0, lastError: A.lastErr || null,
    wallMs: Math.round(performance.now() - t0), steps, replay
  };
};

HL.runBatch = async function (cfgs, onProgress) {
  const out = [];
  for (let i = 0; i < cfgs.length; i++) {
    out.push(HL.runMatch(cfgs[i]));
    if (onProgress) onProgress(i + 1, cfgs.length);
    await new Promise(r => setTimeout(r, 0)); // let the page breathe between games
  }
  return out;
};
})();
