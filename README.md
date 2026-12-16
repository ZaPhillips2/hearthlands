# Hearthlands

A browser real-time strategy game: gather resources, build a village, advance through three ages and battle a rival. 14 civilizations with their own soldiers and heroes, story campaigns (Troy, Thermopylae, Plataea, the Third Crusade), monks and diplomats, walls and gates, and an original procedural soundtrack.

## Play locally

The game is a single `index.html` that loads its art from `art/`. Serve the folder so the art can load:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Controls

Click or drag to select, click to give orders (right-click also works), two-finger swipe to scroll, pinch or +/- to zoom. Press **Controls** in-game for the full list.

## Art credits

Building, tree and terrain art is derived from [0 A.D.](https://play0ad.com) by Wildfire Games, licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The rendered sprites and resized textures in `art/` are shared under the same licence. See `art/CREDITS.txt`.
