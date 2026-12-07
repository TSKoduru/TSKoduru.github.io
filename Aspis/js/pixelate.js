import { bayer, makeCanvas } from "./pixel.js";

const NIGHT = [14, 21, 34];
const loaded = new Map();

export const mediaSpec = (project) => (window.SITE_BASE || "") + project.media.replace(/^\/?/, "/");

// One shared element per file, so the monitor and the projects view show the same video frame.
export function loadMedia(src) {
  let entry = loaded.get(src);
  if (!entry) {
    const video = /\.(mp4|webm|mov|m4v)$/i.test(src);
    const el = document.createElement(video ? "video" : "img");
    loaded.set(src, (entry = { el, video, frames: new Map() }));
    if (video) Object.assign(el, { muted: true, loop: true, playsInline: true, preload: "auto" });
    else el.decoding = "async";
    el.addEventListener(video ? "loadeddata" : "load", () => (entry.ready = true));
    el.addEventListener("error", () => {
      entry.failed = true;
      console.warn(`media failed to load: ${src}`);
    }, { once: true });
    el.src = src;
  }
  return entry;
}

const nearest = (pal, r, g, b, wr = 1, wg = 1, wb = 1) => {
  let best = 0, bd = Infinity;
  pal.forEach((p, j) => {
    const dr = r - p[0], dg = g - p[1], db = b - p[2], d = wr * dr * dr + wg * dg * dg + wb * db * db;
    if (d < bd) { bd = d; best = j; }
  });
  return best;
};

export function mediaFrame(src, w, h, { dim = 0, now = performance.now(), bg = "#FFFFFF" } = {}) {
  const { el, video, frames, ready, failed } = loadMedia(src);
  if (!ready || failed) return null;
  const key = `${w}x${h}:${dim}:${bg}`;
  let f = frames.get(key);
  if (f && (!video || now - f.t < 100)) return f.canvas;
  if (!f) {
    frames.set(key, (f = { canvas: makeCanvas(w, h) }));
    for (const k of frames.keys()) if (frames.size > 4) frames.delete(k);
  }
  f.t = now;
  const g = f.canvas.getContext("2d", { willReadFrequently: true });
  const sw = el.videoWidth ?? el.naturalWidth, sh = el.videoHeight ?? el.naturalHeight, s = Math.max(w / sw, h / sh);
  let img = el, cw = w / s, ch = h / s, cx = (sw - cw) / 2, cy = (sh - ch) / 2;
  while (cw > w * 2) {
    const sg = makeCanvas(Math.ceil(cw / 2), Math.ceil(ch / 2)).getContext("2d");
    sg.imageSmoothingQuality = "high";
    sg.drawImage(img, cx, cy, cw, ch, 0, 0, sg.canvas.width, sg.canvas.height);
    img = sg.canvas;
    cx = cy = 0;
    cw = img.width;
    ch = img.height;
  }
  g.imageSmoothingQuality = "high";
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.drawImage(img, cx, cy, cw, ch, 0, 0, w, h);
  const data = g.getImageData(0, 0, w, h), d = data.data;
  if (!f.pal || (video && now - f.palT > 1500)) {
    const pts = [];
    const step = Math.max(1, Math.floor(d.length / 4 / 6000));
    for (let i = 0; i < d.length; i += 4 * step) pts.push([d[i], d[i + 1], d[i + 2]]);
    const boxes = [pts];
    while (boxes.length < 24) {
      let best = 0, bi = -1, bc = 0;
      boxes.forEach((b, i) => {
        for (let c = 0; c < 3; c++) {
          let lo = 255, hi = 0;
          for (const p of b) { lo = Math.min(lo, p[c]); hi = Math.max(hi, p[c]); }
          const score = (hi - lo) * Math.sqrt(b.length);
          if (score > best) { best = score; bi = i; bc = c; }
        }
      });
      if (bi < 0) break;
      const b = boxes[bi].sort((p, q) => p[bc] - q[bc]);
      boxes.splice(bi, 1, b.slice(0, b.length >> 1), b.slice(b.length >> 1));
    }
    const pal = boxes.map((b) => NIGHT.map((n, c) => {
      const v = b.reduce((s, p) => s + p[c], 0) / b.length;
      return Math.round(v + (n - v) * dim);
    }));
    if (f.pal?.length === pal.length) f.goal = f.pal.map((o) => pal.splice(nearest(pal, ...o), 1)[0]);
    else f.pal = pal;
    f.palT = now;
  }
  if (f.goal) f.pal = f.pal.map((c, i) => c.map((v, j) => v + (f.goal[i][j] - v) * 0.3));
  for (let i = 0; i < d.length; i += 4) {
    const k = i / 4, bias = (bayer(k % w, k / w) - 0.5) * 24;
    const tone = (c) => d[i + c] + (NIGHT[c] - d[i + c]) * dim + bias;
    const [r, gr, b] = f.pal[nearest(f.pal, tone(0), tone(1), tone(2), 2, 4, 3)];
    d[i] = r; d[i + 1] = gr; d[i + 2] = b; d[i + 3] = 255;
  }
  g.putImageData(data, 0, 0);
  return f.canvas;
}
