# Assets

- `sprites/`: one PNG per object on the 288×288 base canvas, placed by top-left `x`/`y` and draw order `z` in `scene.json`. Keep edges hard: hit-testing and outlines use alpha. `name.dark.png` is the night version at the same size; without one (or with `"dark": false`) the engine tints the day sprite with `scene.darkTint`. The site loads them from `atlas.png` + `atlas.json`: run `python scripts/atlas.py` after changing any sprite.
- `projects/`: project photos or clips. Every project needs one: `"media": "/assets/projects/<slug>.webp"` in `content/site.json` (a file here, not an external URL); `js/pixelate.js` pixelates it for the monitor and the Projects view. Use short mp4 (H.264) clips for Safari.
- `fonts/`: Pixelify Sans (name, headings), Silkscreen (labels), IBM Plex Mono (body), Helvetipixel (writing).
- The sprites were sliced from mockups and hand-fixed by scripts in `tools/`, removed in the commit after 48021bdac3a1; check that commit out to regenerate them.
