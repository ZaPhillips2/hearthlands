# Hearthlands

A browser real-time strategy game: gather resources, build a village, advance through three ages and battle a rival. 15 civilizations with their own soldiers and heroes (including Canada, led by the very tall David and his laser-eyed cat Victoria), online matches for 2 to 8 players with optional Regicide, story campaigns (Troy, Thermopylae, Plataea, the Third Crusade), monks and diplomats, walls and gates, and an original procedural soundtrack.

## Play locally

The game is a single `index.html` that loads its art from `art/`. Serve the folder so the art can load:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Host it (free)

It's a fully static site: no build step, no server code. Point any static host at the repo root on `main`:

- **Cloudflare Pages:** Create project → Connect to Git → this repo → Framework preset *None*, build command empty, output directory `/`.
- **Netlify:** Add new site → Import from Git → this repo → build command empty, publish directory `.`.
- **GitHub Pages** (needs a public repo or a paid plan): Settings → Pages → Deploy from branch → `main` / root.

## Multiplayer

Open **Head to head**, type your name, pick your people and click **Host a match**. Share the 4-letter code or the link it gives you; friends open the link (or enter the code) and click **Join**. When everyone's in, the host clicks **Start match**. Up to 8 players in total, each with a different civilization; the host can fill empty seats with **computer players** (Easy, Normal or Hard). Free-for-all by default: last one standing wins. The host can put players (and computers) on teams 1 to 8; teammates share vision, can't hurt each other, and get an empire name made from their civilizations (Austria-Hungary + Canada = the Austro-Canadian Dual Monarchy). Last team standing wins. Tick **Regicide** to give everyone a King named after them; lose yours and you're out.

Players connect browser-to-browser (WebRTC via [PeerJS](https://peerjs.com)), using PeerJS's free public signalling server. The host's browser runs the battle, so the host should have the steadiest connection. On claude.ai the game uses Claude's own player connection instead.

To test against your own PeerJS server, add `?peerhost=HOST&peerport=PORT` to the URL.

## Controls

Click or drag to select, click to give orders (right-click also works), two-finger swipe to scroll, pinch or +/- to zoom. Press **Controls** in-game for the full list.

## Art credits

Building, tree and terrain art is derived from [0 A.D.](https://play0ad.com) by Wildfire Games, licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The rendered sprites and resized textures in `art/` are shared under the same licence. See `art/CREDITS.txt`.
