export const dpr = () => window.devicePixelRatio || 1;

export const artPixel = (css) => Math.max(2, Math.round(css * dpr())) / dpr();

export function createArt(wCss, hCss, P) {
  const W = Math.max(8, Math.floor(wCss / P));
  const H = Math.max(8, Math.floor(hCss / P));
  const canvas = el("canvas", { class: "art", "aria-hidden": "true", style: { width: `${W * P}px`, height: `${H * P}px` } });
  canvas.width = W;
  canvas.height = H;
  return { canvas, g: canvas.getContext("2d"), W, H, P };
}

export function rng(seed) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function rect(g, x, y, w, h, color) {
  if (w <= 0 || h <= 0) return;
  g.fillStyle = color;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export const px = (g, x, y, color) => rect(g, x, y, 1, 1, color);

export function line(g, x0, y0, x1, y1, color) {
  [x0, y0, x1, y1] = [x0, y0, x1, y1].map(Math.round);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  g.fillStyle = color;
  for (;;) {
    g.fillRect(x0, y0, 1, 1);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

export function inset(i, h, r) {
  const d = i < r ? r - i : i >= h - r ? i - (h - r - 1) : 0;
  return d && Math.round(r - Math.sqrt(r * r - (d - 0.5) ** 2));
}

export function roundRect(g, x, y, w, h, r, color) {
  g.fillStyle = color;
  for (let i = 0; i < h; i++) {
    const a = inset(i, h, r);
    g.fillRect(x + a, y + i, w - a * 2, 1);
  }
}

export function roundRectOutline(g, x, y, w, h, r, color) {
  g.fillStyle = color;
  for (let i = 0; i < h; i++) {
    const a = inset(i, h, r);
    if (!i || i === h - 1) { g.fillRect(x + a, y + i, w - 2 * a, 1); continue; }
    const s = Math.min(Math.max(1, Math.max(inset(i - 1, h, r), inset(i + 1, h, r)) - a), w);
    g.fillRect(x + a, y + i, s, 1);
    g.fillRect(x + w - a - s, y + i, s, 1);
  }
}

export function disc(g, cx, cy, r, color) {
  g.fillStyle = color;
  for (let y = -r; y <= r; y++) {
    const half = Math.floor(Math.sqrt(r * r - y * y + r * 0.8));
    g.fillRect(cx - half, cy + y, half * 2 + 1, 1);
  }
}

export function speckle(g, x, y, w, h, color, density, seed) {
  const r = rng(seed);
  g.fillStyle = color;
  for (let k = Math.round(w * h * density); k > 0; k--) g.fillRect(x + Math.floor(r() * w), y + Math.floor(r() * h), 1, 1);
}

export function place(node, art, x, y, w, h) {
  const p = art.P;
  Object.assign(node.style, { position: "absolute", left: `${x * p}px`, top: `${y * p}px`, width: `${w * p}px`, height: `${h * p}px` });
  return node;
}

export function el(tag, attrs = {}, html = "") {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k === "style") Object.assign(e.style, v);
    else e.setAttribute(k, v);
  }
  e.innerHTML = html;
  return e;
}

export const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function circle(g, cx, cy, r, color) {
  g.fillStyle = color;
  let x = r, y = 0, err = 1 - r;
  while (x >= y) {
    for (const [a, b] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) g.fillRect(cx + a, cy + b, 1, 1);
    y++;
    if (err < 0) err += 2 * y + 1;
    else { x--; err += 2 * (y - x) + 1; }
  }
}

export function poly(g, pts, color, closed) {
  pts.forEach((p, i) => i && line(g, ...pts[i - 1], ...p, color));
  if (closed) line(g, ...pts.at(-1), ...pts[0], color);
}

export function curve(g, p0, c, p1, color) {
  let prev = p0;
  for (let i = 1; i <= 16; i++) {
    const t = i / 16, u = 1 - t;
    const p = [0, 1].map((k) => u * u * p0[k] + 2 * u * t * c[k] + t * t * p1[k]);
    line(g, ...prev, ...p, color);
    prev = p;
  }
}

export function blit(g, map, x, y, colors) {
  map.forEach((row, j) => [...row].forEach((ch, i) => colors[ch] && px(g, x + i, y + j, colors[ch])));
}

export const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

export function mix(a, b, t) {
  const q = rgb(b);
  return hex(rgb(a).map((v, i) => v + (q[i] - v) * t));
}

export const shade = (h, f) => hex(rgb(h).map((v) => (f >= 0 ? v + (255 - v) * f : v * (1 + f))));
