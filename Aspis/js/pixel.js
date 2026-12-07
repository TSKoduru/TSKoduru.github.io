const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export const bayer = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

export const makeCanvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height });

export const hexToRgb = (hex) => hex.match(/\w\w/g).map((h) => parseInt(h, 16));

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polyPath(ctx, poly) {
  ctx.beginPath();
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function pixels(img) {
  const g = makeCanvas(img.width, img.height).getContext("2d");
  g.drawImage(img, 0, 0);
  return [g, g.getImageData(0, 0, img.width, img.height)];
}

export function alphaMask(img) {
  const d = pixels(img)[1].data;
  return new Uint8Array(d.length / 4).map((_, i) => d[i * 4 + 3] > 127);
}

export function tinted(img, tint) {
  const [g, id] = pixels(img);
  const d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) * 0.25;
    [0.2, 0.25, 0.4].forEach((k, c) => (d[i + c] = d[i + c] * tint[c] + l * k));
  }
  g.putImageData(id, 0, 0);
  return g.canvas;
}

export function ditherField(w, h, intensity, color, a1, a2) {
  const g = makeCanvas(w, h).getContext("2d");
  const id = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = intensity(x, y), b = bayer(x, y);
      const a = v > 0.5 + b * 0.5 ? a1 + a2 : v > b ? a1 : 0;
      if (a) id.data.set([...color, Math.round(a * 255)], (y * w + x) * 4);
    }
  }
  g.putImageData(id, 0, 0);
  return g.canvas;
}

// 3x5 font: five octal digits per glyph, one per row.
const GLYPHS = Object.fromEntries(
  ("A25755 B65656 C34443 D65556 E74647 F74644 G34553 H55755 I72227 J11152 K55655 L44447 M57755 N65555 O25552 " +
    "P65644 Q25563 R65655 S34216 T72222 U55557 V55552 W55775 X55255 Y55222 Z71247 075557 126227 261247 361216 " +
    "455711 574616 634757 771222 875757 975716 -00700 :02020 .00002 +02720 /11244 ?61202 &25253 >42124 _00007")
    .split(" ").map((g) => [g[0], parseInt(g.slice(1), 8)]),
);

export const textWidth = (text) => Math.max(0, text.length * 4 - 1);

export function drawText(ctx, text, x, y, color) {
  ctx.fillStyle = color;
  let cx = x;
  for (const ch of text.toUpperCase()) {
    for (let i = 0; i < 15; i++) if ((GLYPHS[ch] >> (14 - i)) & 1) ctx.fillRect(cx + (i % 3), y + Math.floor(i / 3), 1, 1);
    cx += 4;
  }
  return cx - x;
}
