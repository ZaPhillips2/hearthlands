#!/usr/bin/env node
// Renders a recorded game (from `arena.mjs --replay`) to a sped-up video file. Needs only Chrome (it records its own canvas).
// Usage: node tools/video.mjs --in rep.json --title "Champion (blue) vs built-in Hard (red)" --out game.mp4 [--index 0] [--fight 12 --calm 90]
// Speed is slow (--fight, default 12x) while soldiers are dying and fast (--calm, default 90x) otherwise.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startArena } from './lib/arena-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => x.startsWith('--') ? a.concat([[x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]]) : a, []));
if (!args.in) { console.error('usage: node tools/video.mjs --in rep.json --out game.mp4'); process.exit(1); }
const tmp = path.join(os.tmpdir(), `hl-video-${process.pid}.html`);
const r = spawnSync('node', [path.join(root, 'tools/report.mjs'), '--replays', `Game=${args.in}`, '--out', tmp], { encoding: 'utf8' });
if (r.status) { console.error(r.stderr); process.exit(1); }

const arena = await startArena({ query: 'x', noWait: true });
await arena.send('Page.navigate', { url: 'file://' + tmp });
for (let i = 0; ; i++) { if (await arena.eval('typeof R!=="undefined"&&!!R.cur', false).catch(() => false)) break; if (i > 120) throw new Error('replay never loaded'); await new Promise(r => setTimeout(r, 250)); }
await arena.eval(`(()=>{const i=${+args.index || 0};document.getElementById('rsel').value=i;})()`);
const script = `(async()=>{
 const TITLE=${JSON.stringify(args.title || 'Hearthlands AI')},FIGHT=${+args.fight || 12},CALM=${+args.calm || 90};
 const W=1280,H=720,c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d');
 const mimes=['video/mp4;codecs=avc1.42E01E','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'];
 const mime=mimes.find(m=>MediaRecorder.isTypeSupported(m));if(!mime)throw new Error('no video recorder available');
 const rec=new MediaRecorder(c.captureStream(30),{mimeType:mime,videoBitsPerSecond:5e6}),chunks=[];rec.ondataavailable=e=>e.data.size&&chunks.push(e.data);
 const S=R.cur.series,end=+document.getElementById('scrub').max,$=id=>document.getElementById(id);
 const fighting=t=>{const i=Math.max(0,Math.min(S.length-2,Math.floor(t/30)));const f=p=>p[0].kills+p[0].lost+p[1].kills+p[1].lost;return f(S[i+1].p)-f(S[i].p)>=3||(i>0&&f(S[i].p)-f(S[i-1].p)>=3&&false)};
 const info=R.cur.info.replace(/<br>/g,'\\n').replace(/<[^>]+>/g,'').split('\\n');
 R.t=0;R.playing=false;draw();rec.start(250);
 let last=performance.now(),hold=0,done=false;
 await new Promise(res=>{function step(now){const dt=Math.min(.1,(now-last)/1000);last=now;let sp=0;
  if(R.t<end){sp=fighting(R.t)?FIGHT:CALM;R.t=Math.min(end,R.t+dt*sp)}else hold+=dt;
  draw();g.fillStyle='#14110c';g.fillRect(0,0,W,H);g.drawImage($('map'),10,10,700,700);
  g.fillStyle='#ffd36b';let fs=26;do{g.font='700 '+fs+'px Georgia,serif';fs--}while(g.measureText(TITLE).width>540&&fs>12);g.fillText(TITLE,730,44);
  g.fillStyle='#efe4c8';g.font='700 40px Georgia,serif';g.fillText(Math.floor(R.t/60)+':'+String(Math.floor(R.t%60)).padStart(2,'0'),730,96);
  g.fillStyle=sp===FIGHT?'#e0523f':'#a99a76';g.font='600 20px system-ui,sans-serif';g.fillText(sp===FIGHT?'fighting  '+FIGHT+'x':sp?'building up  '+CALM+'x':'finished',860,92);
  [['ch1',130],['ch2',350]].forEach(([id,y])=>{g.fillStyle='#1e1a12';g.fillRect(730,y,540,205);g.drawImage($(id),730,y,540,205)});
  g.fillStyle='#a99a76';g.font='16px system-ui,sans-serif';info.slice(1).forEach((l,i)=>g.fillText(l,730,590+i*24));
  g.fillStyle='#4f8df0';g.fillText('● left side',730,H-14);g.fillStyle='#e0523f';g.fillText('● right side',830,H-14);
  if(hold>2.5)return res();requestAnimationFrame(step)}requestAnimationFrame(step)});
 const stopped=new Promise(r=>rec.onstop=r);rec.stop();await stopped;
 const blob=new Blob(chunks,{type:mime.split(';')[0]});
 const b64=await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.readAsDataURL(blob)});
 return {mime,b64};
})()`;
const t0 = Date.now();
const prog = setInterval(async () => { try { console.log('  at game time', Math.round(await arena.eval('R.t', false)), 's of', await arena.eval('+document.getElementById("scrub").max', false)); } catch {} }, 10000);
const out = await arena.eval(script);
clearInterval(prog);
const ext = out.mime.includes('mp4') ? 'mp4' : 'webm';
let file = args.out || `game.${ext}`; if (!file.endsWith('.' + ext)) file = file.replace(/\.[^.]+$/, '') + '.' + ext;
fs.writeFileSync(file, Buffer.from(out.b64, 'base64'));
console.log(`wrote ${file} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB, ${out.mime}, rendered in ${Math.round((Date.now() - t0) / 1000)}s)`);
fs.rmSync(tmp, { force: true }); arena.close(); process.exit(0);
