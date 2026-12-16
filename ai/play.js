// "AI plays for me": when this page HOSTS or JOINS a head-to-head match (opened with ?ai), the bot takes this page's seat.
// As host it acts through doCmd (like a mouse click); as a guest it sends the same commands to the host over the network (netCmd).
// The friend joins as usual from any copy of the game; nothing changes on their side. The bot sees only what the host's
// seat is allowed to see (fog of war) and acts through doCmd(0, ...) - exactly what the host's own mouse clicks do.
// Open with ?ai&botme to start with the bot on; the corner switch turns it on or off at any time (off = you play again).
(() => {
  const q = new URLSearchParams(location.search);
  if (!q.has('ai') || q.has('watch') || q.has('p0') || q.has('p1') || window.HL_NO_PLAY) return;
  let on = q.has('botme'), params = null, ready = false, attachedTo = null, bot = null;
  const el = document.createElement('label');
  el.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:99999;background:#1b1610cc;color:#e8d9b0;font:13px system-ui;padding:6px 10px;border:1px solid #6b5a38;border-radius:6px;cursor:pointer;user-select:none';
  el.innerHTML = '<input type="checkbox" style="vertical-align:middle;margin-right:6px"><span></span>';
  const box = el.firstChild, txt = el.lastChild;
  const paint = () => { box.checked = on; txt.textContent = on ? 'AI is playing for you' : 'AI plays for me'; el.style.borderColor = on ? '#d9a441' : '#6b5a38' };
  box.onchange = () => { on = box.checked; paint(); if (!on && window.HL.agentState) window.HL.agentState.agents[0] = null; attachedTo = null };
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(el)); if (document.body) document.body.appendChild(el);
  paint();
  fetch('ai/champion.json', { cache: 'no-store' }).then(r => r.json()).catch(() => ({})).then(j => { params = j; ready = true });
  setInterval(() => {
    const HL = window.HL; if (!HL || !ready || !on) return;
    const G = HL.G, n = HL.net;
    if (!G || !G.pvp || G.over || (n.role !== 'host' && n.role !== 'guest') || !n.ready || attachedTo === G) return;
    bot = window.HLBots.warlord(params);
    HL.attach([bot, null], { thinkEvery: .5, apm: 0, seed: Date.now() % 100000 });
    attachedTo = G;
    console.log('[ai] bot is playing as ' + n.role);
  }, 500);
})();
