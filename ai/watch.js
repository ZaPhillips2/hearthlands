// Spectator mode: ?ai&watch  — bots play each other in the real game view, whole map visible, with a stats panel and speed control.
// Options (query string): civ0, civ1 (default civ0), seed, p0, p1 = bot | champion | bot:{json} | builtin:N, speed (1-64).
//   e.g. index.html?ai&watch&civ0=romans&seed=3&p0=champion&p1=builtin:3&speed=16
(function () {
'use strict';
const q = new URLSearchParams(location.search);
if (!q.has('watch')) return;
const HL = window.HL, $ = id => document.getElementById(id);

async function spec(s) {
  if (!s || s === 'bot') return { bot: {} };
  if (s === 'champion') { try { return { bot: await (await fetch('ai/champion.json')).json() }; } catch (e) { console.warn('no ai/champion.json, using defaults'); return { bot: {} }; } }
  if (s.startsWith('builtin:')) return { builtin: +s.slice(8) };
  if (s.startsWith('bot:')) return { bot: JSON.parse(s.slice(4)) };
  return { bot: {} };
}

let cfg, speed = +q.get('speed') || 8, S0, S1;
const css = document.createElement('style');
css.textContent = `#wv{position:fixed;top:54px;right:8px;z-index:50;width:290px;background:rgba(18,16,12,.88);color:#f1e6c9;font:12px/1.35 system-ui,sans-serif;border:1px solid #6b5a3a;border-radius:8px;padding:8px;pointer-events:auto}
#wv h4{margin:0 0 4px;font:600 12px Cinzel,serif;letter-spacing:.04em;color:#ffd36b}#wv .row{display:grid;grid-template-columns:70px 1fr 1fr;gap:2px 6px}#wv .row b{font-weight:600}
#wv .p0{color:#7fb2ff}#wv .p1{color:#ff8a74}#wv button{background:#3a3020;color:#f1e6c9;border:1px solid #6b5a3a;border-radius:5px;padding:2px 7px;margin:2px 2px 2px 0;cursor:pointer}#wv button.on{background:#7a5f24}
#wv canvas{width:100%;height:60px;background:#0d0c0a;border-radius:4px;margin-top:4px}#wv .win{margin-top:6px;font:600 13px system-ui;color:#ffd36b}`;
document.head.appendChild(css);
const box = document.createElement('div'); box.id = 'wv';
box.innerHTML = `<h4>AI SPECTATOR</h4><div id="wvb"></div><div class="row" id="wvr"></div><canvas id="wvg" width="270" height="60"></canvas><div class="win" id="wvw"></div><div><button id="wvn">New match</button></div>`;
document.body.appendChild(box);
const spd = [0, 1, 4, 16, 32, 64];
$('wvb').innerHTML = spd.map(s => `<button data-s="${s}">${s ? s + '×' : '❚❚'}</button>`).join('');
$('wvb').onclick = e => { const s = e.target.dataset && e.target.dataset.s; if (s == null) return; setSpeed(+s); };
function setSpeed(s) { speed = s; HL.setSpeed(s || 1); HL.setPaused(s === 0); [...$('wvb').children].forEach(b => b.classList.toggle('on', +b.dataset.s === s)); }
$('wvn').onclick = () => { q.set('seed', String((+q.get('seed') || 1) + 1)); location.search = q.toString(); };

const hist = []; let nextSample = 0;
function tickPanel() {
  const G = HL.G; if (!G) return;
  $('end').hidden = true;
  const snap = [0, 1].map(o => { let v = 0, a = 0, av = 0, b = 0; for (const e of G.ents.values()) { if (e.owner !== o) continue; if (e.k === 'u') { if (e.type === 'vil') v++; else { a++; const c = HL.UN[e.type].cost || {}; av += (c.f || 0) + (c.w || 0) + (c.g || 0) + (c.s || 0) || 250; } } else if (e.k === 'b' && !HL.BD[e.type].flat) b++; } return { v, a, av, b, P: G.P[o] }; });
  const nm = o => (o ? (S1.builtin != null ? 'built-in ' + S1.builtin : 'bot') : 'bot') + ' · ' + HL.CULT[G.P[o].cult].n;
  const r = (l, f) => `<b>${l}</b><span class="p0">${f(0)}</span><span class="p1">${f(1)}</span>`;
  $('wvr').innerHTML = r('', o => nm(o)) + r('time', o => o ? '' : Math.floor(G.time / 60) + ':' + String(Math.floor(G.time % 60)).padStart(2, '0')) +
    r('age', o => G.P[o].age) + r('villagers', o => snap[o].v) + r('army', o => snap[o].a + ' (' + snap[o].av + ')') + r('buildings', o => snap[o].b) +
    r('food/wood', o => Math.floor(G.P[o].res.f) + ' / ' + Math.floor(G.P[o].res.w)) + r('gold/stone', o => Math.floor(G.P[o].res.g) + ' / ' + Math.floor(G.P[o].res.s)) +
    r('kills/lost', o => G.P[o].stats.kills + ' / ' + G.P[o].stats.lost) + r('gathered', o => G.P[o].stats.gathered);
  if (G.time >= nextSample) { nextSample = G.time + 10; hist.push([snap[0].av, snap[1].av]); }
  const c = $('wvg'), g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
  const mx = Math.max(500, ...hist.map(h => Math.max(h[0], h[1])));
  [['#7fb2ff', 0], ['#ff8a74', 1]].forEach(([col, k]) => { g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); hist.forEach((h, i) => { const x = i / Math.max(60, hist.length - 1) * c.width, y = c.height - 3 - h[k] / mx * (c.height - 8); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); });
  g.fillStyle = '#9b8a62'; g.font = '9px system-ui'; g.fillText('army value over time', 4, 10);
  if (G.over) $('wvw').textContent = 'Winner: ' + (G.win ? 'left side (blue), ' + nm(0) : 'right side (red), ' + nm(1)) + ' at ' + Math.floor(G.time / 60) + ':' + String(Math.floor(G.time % 60)).padStart(2, '0');
}

(async function start() {
  S0 = await spec(q.get('p0')); S1 = await spec(q.get('p1'));
  const civ0 = q.get('civ0') || q.get('civ') || 'romans', civ1 = q.get('civ1') || civ0, seed = +q.get('seed') || 1;
  HL.newMatch({ civ0, civ1, seed, builtin: S1.builtin });
  HL.attach([S0.bot ? HLBots.warlord(S0.bot) : null, S1.builtin != null ? null : (S1.bot ? HLBots.warlord(S1.bot) : null)], { thinkEvery: .5, seed });
  HL.spectate(); setSpeed(speed);
  setInterval(tickPanel, 250);
})();
})();
