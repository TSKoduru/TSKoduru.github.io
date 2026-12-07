# python scripts/atlas.py: packs assets/sprites/*.png into assets/atlas.png + atlas.json ({name: [x, y, w, h]}). Re-run after editing a sprite.
import json, pathlib
from PIL import Image

root = pathlib.Path(__file__).parent.parent / "assets"
imgs = {p.stem: Image.open(p).convert("RGBA") for p in sorted((root / "sprites").glob("*.png"))}
W, x, y, row, rects = 256, 0, 0, 0, {}
for n, im in sorted(imgs.items(), key=lambda kv: -kv[1].height):
    if x + im.width > W: x, y, row = 0, y + row + 1, 0
    rects[n] = [x, y, im.width, im.height]
    x, row = x + im.width + 1, max(row, im.height)
sheet = Image.new("RGBA", (W, y + row))
for n, (x, y, w, h) in rects.items(): sheet.paste(imgs[n], (x, y))
sheet.save(root / "atlas.png", optimize=True)
(root / "atlas.json").write_text(json.dumps(rects, separators=(",", ":")) + "\n")
print(f"{len(rects)} sprites -> atlas.png {sheet.size}, {(root / 'atlas.png').stat().st_size} bytes")
