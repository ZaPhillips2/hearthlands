// Shared headless-Chrome driver for the Hearthlands arena. No npm packages needed (uses Chrome's DevTools protocol).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.txt': 'text/plain' };

// Starts a static server, a headless Chrome and one page with the game loaded in ?ai mode.
// Returns { run(cfgs) -> results[], eval(js), close() }.
export async function startArena(opts = {}) {
  const server = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port, dbg = 9300 + Math.floor(Math.random() * 600);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'hl-chrome-'));
  const chrome = spawn(process.env.CHROME || 'google-chrome', ['--headless=new', `--remote-debugging-port=${dbg}`, `--user-data-dir=${prof}`, '--no-sandbox', '--disable-gpu', '--mute-audio', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  const close = () => { try { chrome.kill(); } catch {} try { server.close(); } catch {} try { fs.rmSync(prof, { recursive: true, force: true }); } catch {} };
  process.on('exit', close);
  let wsUrl = null;
  for (let i = 0; i < 80 && !wsUrl; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${dbg}/json/list`)).json(); const t = l.find(x => x.type === 'page'); if (t) wsUrl = t.webSocketDebuggerUrl; } catch {}
    if (!wsUrl) await new Promise(r => setTimeout(r, 250));
  }
  if (!wsUrl) { close(); throw new Error('chrome did not start'); }
  const ws = new WebSocket(wsUrl); await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const pend = new Map();
  ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression, aw = true) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: aw, returnByValue: true, timeout: 3600000 }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800)); return r.result.result.value; };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/index.html?${opts.query || 'ai'}`, });
  if (!opts.noWait) for (let i = 0; ; i++) { if (await ev('!!(window.HL&&window.HLBots&&window.HL.runBatch)', false).catch(() => false)) break; if (i > 160) { close(); throw new Error('page never exposed HL'); } await new Promise(r => setTimeout(r, 250)); }
  const shot = async (file, w = 1280, h = 800) => { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.result.data, 'base64')); };
  return { send, shot, run: cfgs => ev(`HL.runBatch(${JSON.stringify(cfgs)})`), eval: ev, close };
}
