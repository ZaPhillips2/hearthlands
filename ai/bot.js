// Hearthlands scripted bot ("warlord"). Plays one side through window.HL (see index.html, "AI hook").
// It sees only what its own side can see (fog of war) and acts only through doCmd commands.
// Every tunable number is in DEFAULTS so the arena can search over them.
(function () {
'use strict';
const HL = window.HL, T = HL.T, N = HL.N, UN = HL.UN, BD = HL.BD;

const DEFAULTS = {
  name: 'warlord',
  vilTarget: 34,        // stop making villagers at this many
  ageUpVils: 16,        // villagers wanted before saving for the Banner Age
  age3Vils: 26,         // villagers wanted before saving for the Crown Age
  barracks1At: 12,      // build the first barracks at this many villagers
  milStartVils: 14,     // no soldiers until this many villagers (unless attacked)
  vilFoodReserve: 60,   // keep this much food back for villagers while below vilTarget
  attackSize: 16,       // army size that launches the first attack
  attackGrow: 4,        // each later wave needs this many more
  retreatRatio: 0.45,   // pull back when local strength falls below this share of the enemy's
  foodW: 0.42, woodW: 0.33, goldW: 0.20, stoneW: 0.05, // desired share of villagers
  wSpear: 1, wSword: 1, wPike: 0.6, wHsword: 1, wArcher: 1, wSkirm: 0.4, wCrossbow: 1, wScout: 0.15, wKnight: 0.9, wHlancer: 1, wUU: 1.2,
  rangeAt: 2, stableAt: 2, barracksMax: 2, // building counts (age gated)
  // early-army controls; the defaults switch them off so older settings files behave as before
  floorStart: 180,      // game seconds after which a minimum army is kept up
  floorBase: 0,         // minimum soldiers at floorStart (0 = off)
  floorRate: 0,         // extra minimum soldiers per game minute after floorStart
  queueDepth: 2,        // soldiers queued per military building
  barracksPerVils: 1e9, // one more barracks per this many villagers past barracks1At (1e9 = old rule)
  parallelBuild: 0,     // 1 = allow two military buildings under construction at once when wood is plentiful
  // micro-management; all off by default
  focus: 0,             // 1 = focus fire: groups in a fight are pointed at one priority enemy (archers and monks first, weakest first)
  focusEvery: 1.5,      // seconds between focus-fire orders
  focusRange: 7,        // only units within this many tiles of the chosen target are redirected
  heroRetreat: 0,       // pull the hero back when its health falls below this share (0 = off); it returns once healed
  vilFlee: 0,           // 1 = villagers near enemy soldiers run to the town hall
  counter: 1.6          // how strongly the mix shifts toward counters of what it sees
};

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const costSum = t => { const c = UN[t] ? UN[t].cost : {}; return (c.f || 0) + (c.w || 0) + (c.g || 0) + (c.s || 0); };
const power = u => (UN[u.type].hero ? 260 : Math.max(30, costSum(u.type))) * Math.max(.15, u.hp / u.mhp);
const cen = b => ({ x: (b.tx + b.w / 2) * T, y: (b.ty + b.h / 2) * T });

function makeBot(over) {
  const p = Object.assign({}, DEFAULTS, over || {});
  let me = 0, rnd = Math.random, S;
  const fresh = () => ({ rallied: new Set(), state: 'mass', wave: 0, nextCmd: 0, noAttackUntil: 0, lastBuild: 0, enemyTC: null, search: 0, retreats: 0, lastOrder: 0, saving: false, focusNext: 0, vilFleeNext: 0, heroAway: false, fled: new Map() });

  function think(ob, act) {
    S.busy = new Set(); // villagers given a job this tick; their snapshot state is stale
    const t = ob.t, P = ob.res;
    const vils = ob.units.filter(u => u.base === 'vil');
    const army = ob.units.filter(u => u.base !== 'vil');
    const B = ty => ob.blds.filter(b => b.type === ty);
    const done = ty => B(ty).filter(b => b.built);
    const tc = done('tc')[0] || B('tc')[0];
    if (!S.enemyTC && tc) S.enemyTC = { x: (N - 1 - tc.tx - 2 + 1.5) * T, y: (N - 1 - tc.ty - 2 + 1.5) * T };
    const ctr = tc ? cen(tc) : (army[0] || vils[0] || { x: N * T / 2, y: N * T / 2 });

    // ---------------- economy ----------------
    if (tc) economy(ob, act, vils, tc, ctr, B, done);
    // ---------------- production ----------------
    production(ob, act, vils, army, tc, ctr, B, done);
    // ---------------- army ----------------
    armyControl(ob, act, army, vils, ctr, B);
  }

  function nearestDrop(ob, x, y) {
    let best = 1e9;
    for (const b of ob.blds) if (b.built && BD[b.type].drop) best = Math.min(best, Math.hypot(cen(b).x - x, cen(b).y - y));
    return best;
  }

  function fits(type, x, y) {
    const d = BD[type], m = d.flat ? 0 : 1;
    if (!HL.canPlace(type, x, y, me)) return false;
    for (let yy = y - m; yy < y + d.h + m; yy++) for (let xx = x - m; xx < x + d.w + m; xx++) if (!HL.free(xx, yy)) return false;
    return true;
  }
  function spot(type, anchor, rmin, rmax, awayFrom) {
    const d = BD[type], ax = Math.floor(anchor.x / T), ay = Math.floor(anchor.y / T);
    for (let r = rmin; r <= rmax; r++) {
      let best = null, bs = 1e9;
      for (let y = ay - r; y <= ay + r; y++) for (let x = ax - r; x <= ax + r; x++) {
        if (Math.max(Math.abs(x - ax), Math.abs(y - ay)) !== r) continue;
        if (!fits(type, x, y)) continue;
        let sc = rnd();
        if (awayFrom) sc -= Math.hypot((x + d.w / 2) * T - awayFrom.x, (y + d.h / 2) * T - awayFrom.y) / (T * 30);
        if (sc < bs) { bs = sc; best = { tx: x, ty: y }; }
      }
      if (best) return best;
    }
    return null;
  }
  function builders(vils, pt, n) {
    const c = vils.filter(v => v.carry < 6 && !S.busy.has(v.id)).sort((a, b) => (a.st === 'build') - (b.st === 'build') || dist(a, pt) - dist(b, pt));
    const ids = c.slice(0, n).map(v => v.id); ids.forEach(i => S.busy.add(i)); return ids;
  }
  const afford = (P, c) => Object.keys(c).every(k => P[k] >= c[k]);
  const spend = (P, c) => { for (const k in c) P[k] -= c[k]; };

  function build(ob, act, vils, type, anchor, rmin, rmax, away, nb) {
    const c = BD[type].cost; if (!afford(ob.res, c)) return false;
    const s = spot(type, anchor, rmin, rmax, away); if (!s) return false;
    const pt = { x: (s.tx + 1) * T, y: (s.ty + 1) * T }; const ids = builders(vils, pt, nb || 1); if (!ids.length) return false;
    if (act({ c: 'place', type, tx: s.tx, ty: s.ty, ids })) { spend(ob.res, c); return true; }
    return false;
  }

  function economy(ob, act, vils, tc, ctr, B, done) {
    const P = ob.res, age = ob.age;
    const unbuilt = ob.blds.filter(b => !b.built);
    const houseUp = unbuilt.filter(b => b.type === 'house').length;
    // pop cap
    const queuedPop = ob.blds.reduce((n, b) => n + b.q.filter(q => q.u).length, 0);
    if (ob.cap < 200 && ob.cap - ob.pop - 0 <= 3 + Math.floor(vils.length / 7) + (age >= 2 ? 3 : 0) && houseUp < (vils.length > 24 ? 2 : 1))
      build(ob, act, vils, 'house', ctr, 3, 14, S.enemyTC);
    // villagers
    const tcb = done('tc')[0];
    if (tcb && tcb.q.length < 2 && vils.length + tcb.q.filter(q => q.u).length < p.vilTarget && P.f >= 50 && ob.pop < ob.cap && (!S.saving || vils.length < 14)) {
      if (act({ c: 'train', b: tcb.id, ut: 'vil' })) P.f -= 50;
    }
    // age up
    const nA = age + 1, aging = ob.blds.some(b => b.q.some(q => q.age));
    const needV = nA === 2 ? p.ageUpVils : p.age3Vils;
    const haveMil = nA === 2 ? done('barracks').length >= 1 : (done('range').length >= 1 || done('stable').length >= 1);
    S.saving = false;
    if (tcb && nA <= 3 && !aging && vils.length >= needV && haveMil) {
      const c = HL.AGEUP[nA].cost;
      if (afford(P, c) && tcb.q.length < 5) { if (act({ c: 'age', b: tcb.id })) spend(P, c); }
      else S.saving = true;
    }
    // military buildings
    const nb = ty => B(ty).length;
    const wantBarr = p.barracksPerVils < 1e8
      ? Math.max(1, Math.min(p.barracksMax, 1 + Math.floor(Math.max(0, vils.length - p.barracks1At) / p.barracksPerVils)))
      : Math.min(p.barracksMax, age >= 2 && vils.length >= 14 ? 2 : 1);
    const milBuilding = b => BD[b.type].train && b.type !== 'tc';
    if (unbuilt.filter(milBuilding).length < (p.parallelBuild && P.w >= 300 ? 2 : 1)) {
      if (nb('barracks') < 1 && vils.length >= p.barracks1At) build(ob, act, vils, 'barracks', ctr, 4, 14, S.enemyTC, 2);
      else if (age >= p.rangeAt && nb('range') < 1) build(ob, act, vils, 'range', ctr, 4, 14, S.enemyTC, 2);
      else if (age >= p.stableAt && nb('stable') < 1 && vils.length >= 14) build(ob, act, vils, 'stable', ctr, 4, 14, S.enemyTC, 2);
      else if (nb('barracks') >= 1 && nb('barracks') < wantBarr && P.w > 220) build(ob, act, vils, 'barracks', ctr, 4, 14, S.enemyTC, 2);
      else if (age >= 3 && nb('keep') < 1 && P.s >= 400 && P.w >= 200) build(ob, act, vils, 'keep', ctr, 5, 16, S.enemyTC, 3);
    }
    // storehouses near far resource clusters
    if (!unbuilt.some(b => b.type === 'store') && ob.resNodes && P.w >= 100) {
      for (const rt of ['w', 'g', 's']) {
        let near = null, nd = 1e9;
        for (const r of ob.resNodes) if (r.rt === rt) { const d = Math.hypot((r.tx + .5) * T - ctr.x, (r.ty + .5) * T - ctr.y); if (d < nd) { nd = d; near = r; } }
        if (near && nearestDrop(ob, (near.tx + .5) * T, (near.ty + .5) * T) > 6 * T) { if (build(ob, act, vils, 'store', { x: (near.tx + .5) * T, y: (near.ty + .5) * T }, 1, 4, null, 1)) break; }
      }
    }
    // desired gatherer shares; wood/stone boosts when short
    const want = { f: p.foodW, w: p.woodW, g: p.goldW, s: p.stoneW };
    if (P.w < 80) want.w += .12;
    if (age >= 2 && P.g < 100) want.g += .1;
    if (age >= 3 && nb('keep') < 1 && P.s < 400) want.s += .1;
    const sum = want.f + want.w + want.g + want.s; for (const k in want) want[k] /= sum;
    const cnt = { f: 0, w: 0, g: 0, s: 0 };
    for (const v of vils) if ((v.st === 'gather' || v.st === 'ret') && cnt[v.ct] != null) cnt[v.ct]++;
    // farms when berries are scarce near the hall
    const farms = B('farm'), farmsBuilt = farms.filter(f => f.built);
    const berries = ob.resNodes ? ob.resNodes.filter(r => r.rt === 'f' && Math.hypot((r.tx + .5) * T - ctr.x, (r.ty + .5) * T - ctr.y) < 14 * T) : [];
    const foodVils = Math.max(cnt.f, Math.round(want.f * vils.length));
    if (ob.resNodes && farms.filter(f => !f.built).length === 0 && foodVils > berries.length * 2 + farms.length && P.w >= 60 && vils.length >= 8 && farms.length < 14)
      build(ob, act, vils, 'farm', ctr, 2, 9, null, 1);
    // assign idle villagers (one order per resource target)
    const idle = vils.filter(v => v.st === 'idle' && !S.busy.has(v.id) && !((S.fled.get(v.id) || 0) > ob.t));
    const groups = new Map();
    for (const v of idle) {
      let bt = 'f', bd = -1e9;
      for (const k in want) { const def = want[k] * vils.length - cnt[k]; if (def > bd) { bd = def; bt = k; } }
      let target = null;
      if (bt === 'f') {
        const free = farmsBuilt.filter(f => !ob.units.some(u => u.tgt === f.id && (u.st === 'gather' || u.st === 'ret')) && !(groups.get('b' + f.id)));
        let bestD = 1e9;
        for (const f of free) { const d = dist(v, cen(f)); if (d < bestD) { bestD = d; target = { id: f.id, x: cen(f).x, y: cen(f).y, key: 'b' + f.id }; } }
        if (!target && ob.resNodes) for (const r of berries) { const d = Math.hypot((r.tx + .5) * T - v.x, (r.ty + .5) * T - v.y); if (d < bestD) { bestD = d; target = { id: r.id, x: (r.tx + .5) * T, y: (r.ty + .5) * T, key: 'r' + r.id }; } }
        if (!target) bt = 'w';
      }
      if (!target && ob.resNodes) {
        let bestD = 1e9;
        for (const r of ob.resNodes) { if (r.rt !== bt) continue; const dd = Math.hypot((r.tx + .5) * T - ctr.x, (r.ty + .5) * T - ctr.y) * .6 + Math.hypot((r.tx + .5) * T - v.x, (r.ty + .5) * T - v.y) * .4; if (dd < bestD) { bestD = dd; target = { id: r.id, x: (r.tx + .5) * T, y: (r.ty + .5) * T, key: 'r' + r.id }; } }
      }
      if (!target) continue;
      cnt[bt]++;
      let g = groups.get(target.key); if (!g) groups.set(target.key, g = { t: target, ids: [] }); g.ids.push(v.id);
    }
    for (const g of groups.values()) act({ c: 'order', ids: g.ids, t: g.t.id, x: Math.round(g.t.x), y: Math.round(g.t.y) });
  }

  // ---------------- production ----------------
  function mixWeights(ob, avail) {
    const f = ob.foes.filter(u => u.base !== 'vil');
    const n = f.length || 1;
    const share = c => f.filter(u => u.cls === c).length / n;
    const cav = share('cav'), rng = share('rng'), inf = share('inf');
    const W = {
      spear: p.wSpear, sword: p.wSword, pike: p.wPike, hsword: p.wHsword, archer: p.wArcher, skirm: p.wSkirm, crossbow: p.wCrossbow,
      scout: p.wScout, knight: p.wKnight, hlancer: p.wHlancer, UU: p.wUU
    };
    const k = p.counter;
    // counters from the unit bonus table: spears/pikes beat cavalry; cavalry and skirmishers beat archers; archers/swords beat infantry
    for (const b of ['spear', 'pike']) W[b] *= 1 + k * cav * 2.5;
    for (const b of ['knight', 'hlancer', 'scout', 'skirm']) W[b] *= 1 + k * rng * 2;
    for (const b of ['archer', 'crossbow', 'sword', 'hsword']) W[b] *= 1 + k * inf * 1.2;
    for (const b of ['archer', 'crossbow']) W[b] *= 1 - Math.min(.6, cav * .6);
    return W;
  }
  function production(ob, act, vils, army, tc, ctr, B, done) {
    const P = ob.res, age = ob.age;
    const W = mixWeights(ob);
    const counts = {}; for (const u of army) counts[u.base] = (counts[u.base] || 0) + 1;
    const floor = ob.t < p.floorStart ? 0 : Math.round(p.floorBase + p.floorRate * (ob.t - p.floorStart) / 60);
    const queuedMil = ob.blds.reduce((n, b) => n + b.q.filter(q => q.u && (UN[q.u].base || q.u) !== 'vil').length, 0);
    const below = army.length + queuedMil < floor;
    const staging = stagingPoint(ctr);
    for (const b of done('barracks').concat(done('range'), done('stable'), done('keep'))) {
      if (!S.rallied.has(b.id)) { act({ c: 'rally', b: b.id, x: Math.round(staging.x), y: Math.round(staging.y) }); S.rallied.add(b.id); }
      const maxQ = vils.length < 12 && !below ? 1 : p.queueDepth;
      if (b.q.length >= maxQ || ob.pop >= ob.cap) continue;
      const attacked = ob.foes.some(f => f.base !== 'vil' && ob.blds.some(bb => Math.hypot(f.x - cen(bb).x, f.y - cen(bb).y) < 10 * T));
      if (!attacked && !below && (vils.length < p.milStartVils || (S.saving && ob.foes.length === 0))) continue;
      const foodKeep = vils.length < p.vilTarget && !attacked && !below ? p.vilFoodReserve : 0;
      const opts = HL.trainList(me, b.type).filter(u => (UN[u].age || 1) <= age && !UN[u].hero);
      const scored = [];
      for (const u of opts) {
        const base = UN[u].base || u; const cost = UN[u].cost || {};
        if (!afford(P, cost) || P.f - (cost.f || 0) < foodKeep) continue;
        let w = W[base]; if (w == null) w = W.UU; // unique units
        if (b.type === 'keep') w = W.UU;
        if (UN[u].cls === 'monk' || UN[u].cls === 'siege') continue;
        w /= 1 + (counts[base] || 0) * .06; // keep the mix varied
        scored.push([u, Math.max(.01, w)]);
      }
      if (!scored.length) continue;
      let tot = scored.reduce((a, x) => a + x[1], 0), r = rnd() * tot, pick = scored[0][0];
      for (const [u, w] of scored) { r -= w; if (r <= 0) { pick = u; break; } }
      if (act({ c: 'train', b: b.id, ut: pick })) { spend(P, UN[pick].cost); counts[UN[pick].base || pick] = (counts[UN[pick].base || pick] || 0) + 1; }
    }
  }

  function stagingPoint(ctr) {
    const e = S.enemyTC || { x: N * T / 2, y: N * T / 2 };
    const d = dist(ctr, e) || 1;
    return { x: ctr.x + (e.x - ctr.x) / d * 7 * T, y: ctr.y + (e.y - ctr.y) / d * 7 * T };
  }

  // ---------------- army ----------------
  // wraps the macro army logic with the optional micro behaviours
  function armyControl(ob, act, army, vils, ctr, B) {
    if (p.heroRetreat > 0) {
      const hero = army.find(u => u.hero);
      if (hero) {
        const f = hero.hp / hero.mhp;
        if (!S.heroAway && f < p.heroRetreat) { S.heroAway = true; act({ c: 'order', ids: [hero.id], x: Math.round(ctr.x), y: Math.round(ctr.y) }); }
        else if (S.heroAway && f > 0.85) S.heroAway = false;
        if (S.heroAway) army = army.filter(u => u !== hero);
      } else S.heroAway = false;
    }
    armyMain(ob, act, army, vils, ctr, B);
    micro(ob, act, army, vils, ctr);
  }

  const FOCUS_W = { monk: 3, rng: 2.2, siege: 2, cav: 1.3, inf: 1, vil: 0.4 };
  function micro(ob, act, army, vils, ctr) {
    const t = ob.t;
    if (p.vilFlee && t >= S.vilFleeNext) {
      S.vilFleeNext = t + 1.5;
      const raiders = ob.foes.filter(f => f.base !== 'vil' && f.cls !== 'siege');
      const scared = raiders.length ? vils.filter(v => raiders.some(f => dist(f, v) < 5 * T)) : [];
      if (scared.length) { act({ c: 'order', ids: scared.map(v => v.id), x: Math.round(ctr.x), y: Math.round(ctr.y) }); scared.forEach(v => S.fled.set(v.id, t + 6)); }
    }
    if (p.focus && t >= S.focusNext) {
      S.focusNext = t + p.focusEvery;
      const fighting = army.filter(u => u.st === 'attack');
      if (fighting.length < 3) return;
      const cx = fighting.reduce((a, u) => a + u.x, 0) / fighting.length, cy = fighting.reduce((a, u) => a + u.y, 0) / fighting.length;
      let best = null, bs = 0;
      for (const f of ob.foes) {
        if (Math.hypot(f.x - cx, f.y - cy) > 9 * T) continue;
        const w = (f.hero ? 1.5 : FOCUS_W[f.base === 'vil' ? 'vil' : f.cls] || 1), sc = w / (f.hp + 10);
        if (sc > bs) { bs = sc; best = f; }
      }
      if (!best) return;
      const group = army.filter(u => u.tgt !== best.id && u.st !== 'idle' && dist(u, best) < p.focusRange * T);
      if (group.length >= 3) act({ c: 'order', ids: group.map(u => u.id), t: best.id, x: Math.round(best.x), y: Math.round(best.y) });
    }
  }

  function armyMain(ob, act, army, vils, ctr, B) {
    const t = ob.t;
    if (!army.length) { S.state = 'mass'; return; }
    const cx = army.reduce((a, u) => a + u.x, 0) / army.length, cy = army.reduce((a, u) => a + u.y, 0) / army.length, cc = { x: cx, y: cy };
    const myP = army.reduce((a, u) => a + power(u), 0);
    const foeMil = ob.foes.filter(u => u.base !== 'vil');
    const myB = ob.blds, near = (o, pt, r) => Math.hypot(o.x - pt.x, o.y - pt.y) < r * T;
    // threats to my base
    const threats = ob.foes.filter(f => myB.some(b => Math.hypot(f.x - cen(b).x, f.y - cen(b).y) < 9 * T) || vils.some(v => near(f, v, 6)));
    const thr = threats.filter(f => f.base !== 'vil');
    if (thr.length && (S.state !== 'attack' || dist(cc, ctr) > 22 * T || army.filter(u => dist(u, ctr) < 14 * T).length > army.length * .4)) {
      if (t >= S.nextCmd) {
        const tp = { x: thr.reduce((a, f) => a + f.x, 0) / thr.length, y: thr.reduce((a, f) => a + f.y, 0) / thr.length };
        const home = army.filter(u => dist(u, tp) < 40 * T || S.state !== 'attack');
        if (home.length) act({ c: 'order', ids: home.map(u => u.id), x: Math.round(tp.x), y: Math.round(tp.y), am: 1 });
        S.nextCmd = t + 2;
      }
      if (S.state === 'attack' && dist(cc, ctr) > 22 * T) S.state = 'mass';
      return;
    }
    const need = p.attackSize + S.wave * p.attackGrow;
    if (S.state === 'mass') {
      if (army.length >= need && t >= S.noAttackUntil) { S.state = 'attack'; S.wave++; S.nextCmd = 0; }
      else {
        // gather stragglers at the staging point
        if (t >= S.nextCmd) {
          const sp = stagingPoint(ctr);
          const far = army.filter(u => u.st === 'idle' && dist(u, sp) > 7 * T);
          if (far.length) act({ c: 'order', ids: far.map(u => u.id), x: Math.round(sp.x), y: Math.round(sp.y), am: 1 });
          S.nextCmd = t + 4;
        }
        return;
      }
    }
    if (S.state === 'attack') {
      // local strength (units plus towers/halls that shoot) around the army
      const loc = foeMil.filter(f => near(f, cc, 11)).reduce((a, f) => a + power({ type: f.type, hp: f.hp, mhp: f.mhp }), 0)
        + ob.foeBlds.filter(b => BD[b.type].shoot && near(cen(b), cc, 9)).length * 220;
      const myLoc = army.filter(u => near(u, cc, 12)).reduce((a, u) => a + power(u), 0);
      if (loc > 150 && myLoc / (loc + 1) < p.retreatRatio) {
        S.state = 'mass'; S.noAttackUntil = t + 40; S.retreats++; S.wave = Math.max(0, S.wave - 1);
        const sp = stagingPoint(ctr); act({ c: 'order', ids: army.map(u => u.id), x: Math.round(ctr.x + (sp.x - ctr.x) * .5), y: Math.round(ctr.y + (sp.y - ctr.y) * .5) });
        S.nextCmd = t + 6; return;
      }
      if (t < S.nextCmd) return;
      S.nextCmd = t + 2.5;
      const idle = army.filter(u => u.st === 'idle');
      // pick a target: visible enemy near the army first, then the nearest remembered building, then search
      const buildings = ob.foeBlds.slice().sort((a, b) => dist(cc, cen(a)) - dist(cc, cen(b)));
      const solid = buildings.filter(b => b.type !== 'farm');
      const vis = ob.foes.slice().sort((a, b) => dist(cc, a) - dist(cc, b));
      if (vis.length && dist(cc, vis[0]) < 16 * T) {
        const tg = vis[0];
        const lazy = army.filter(u => u.st !== 'attack');
        if (lazy.length) act({ c: 'order', ids: lazy.map(u => u.id), x: Math.round(tg.x), y: Math.round(tg.y), am: 1 });
      } else if (solid.length || buildings.length) {
        const tg = (solid[0] || buildings[0]);
        const go = idle.length ? idle : army.filter(u => u.st !== 'attack');
        if (go.length) { const c = cen(tg); if (dist(go[0], c) > 9 * T) act({ c: 'order', ids: go.map(u => u.id), x: Math.round(c.x), y: Math.round(c.y), am: 1 }); else act({ c: 'order', ids: go.map(u => u.id), t: tg.id, x: Math.round(c.x), y: Math.round(c.y) }); }
      } else if (S.enemyTC && dist(cc, S.enemyTC) > 6 * T && !(S.searching)) {
        if (idle.length) act({ c: 'order', ids: idle.map(u => u.id), x: Math.round(S.enemyTC.x), y: Math.round(S.enemyTC.y), am: 1 });
      } else if (idle.length) {
        // nothing known: sweep unexplored ground, starting nearest the enemy's side of the map
        S.searching = true;
        let best = null, bd = 1e9;
        for (let gy = 3; gy < N; gy += 7) for (let gx = 3; gx < N; gx += 7) {
          if (ob.explored[gy * N + gx]) continue;
          const d = Math.hypot(gx * T - cx, gy * T - cy); if (d < bd) { bd = d; best = { x: gx * T, y: gy * T }; }
        }
        if (best) act({ c: 'order', ids: idle.map(u => u.id), x: Math.round(best.x), y: Math.round(best.y), am: 1 });
      }
      // reinforcements parked near home join the front
      const home = army.filter(u => u.st === 'idle' && dist(u, ctr) < 12 * T);
      if (home.length >= 4 && dist(cc, ctr) > 18 * T) act({ c: 'order', ids: home.map(u => u.id), x: Math.round(cx), y: Math.round(cy), am: 1 });
    }
  }

  return {
    name: p.name, params: p,
    init(o, seed) { me = o; rnd = mulberry((seed || 1) * 7919 + o * 104729 + 17); S = fresh(); },
    think(ob, act) { if (!S) { S = fresh(); } think(ob, act); },
    state() { return S; }
  };
}

window.HLBots = { warlord: makeBot, DEFAULTS };
})();
