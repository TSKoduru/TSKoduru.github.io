import { alphaMask, bayer, ditherField, drawText, hexToRgb, makeCanvas, pointInPoly, polyPath, tinted } from "./pixel.js";
import { loadMedia, mediaFrame, mediaSpec } from "./pixelate.js";

const DOCK_ROWS = 8;
const DOCK_ICONS = {
  finder: ["BBLBBLBBL", { B: "#1E7CF2", L: "#8ACBFF" }],
  safari: ["SSWSWSWSS", { S: "#1A8CFF", W: "#F4F6F8" }],
  messages: ["GGGGWGGGG", { G: "#34C759", W: "#F4F6F8" }],
  terminal: ["GKKKGKGKK", { K: "#2B2D31", G: "#5BE36B" }],
  trash: ["TTTTtTTtT", { T: "#E3E7EC", t: "#9AA3AE" }],
};
const RACK = { net: ["#7CF29A", "#FFB347"], pi: ["#FF5A4A"], disk: ["#6FB7FF"], power: ["#7CF29A"] };
const POKE_MS = { plant: 1500, homelab: 1700 };
const PUFF = [
  [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]],
  [[2, -1], [-2, -1], [0, -3], [1, 1], [-1, 1], [1, -2], [-1, -2]],
  [[3, -2], [-3, -2], [0, -4], [2, 0], [-2, 0], [2, -4], [-2, -4]],
  [[4, -3], [-4, -3], [1, -5], [-1, -5], [3, -1], [-3, -1]],
  [[4, -5], [-4, -5], [0, -6]],
];

const mixHex = (a, b, k) => {
  const pb = hexToRgb(b);
  return `#${hexToRgb(a).map((v, i) => Math.round(v + (pb[i] - v) * k).toString(16).padStart(2, "0")).join("")}`;
};
const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const imageData = (img) => {
  const g = makeCanvas(img.width, img.height).getContext("2d");
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, img.width, img.height);
};

const toCanvas = (data) => {
  const c = makeCanvas(data.width, data.height);
  c.getContext("2d").putImageData(data, 0, 0);
  return c;
};

const bounds = (pts) => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
  return [x0, y0, Math.max(...xs) - x0 + 1, Math.max(...ys) - y0 + 1];
};

const around = (i, w, n, x = i % w) => [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w < n ? i + w : -1];

function flood(start, w, ok, seen) {
  const found = [start], stack = [start];
  seen[start] = 1;
  while (stack.length) {
    for (const k of around(stack.pop(), w, seen.length)) {
      if (k >= 0 && !seen[k] && ok(k)) { seen[k] = 1; stack.push(k); found.push(k); }
    }
  }
  return found;
}

function solidMask(mask, w, h) {
  const out = new Uint8Array(w * h), empty = (k) => !mask[k];
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    if ((!x || x === w - 1 || i < w || i >= w * h - w) && empty(i) && !out[i]) flood(i, w, empty, out);
  }
  return out.map((v) => 1 - v);
}

function closedMask(mask, w, h) {
  const pw = w + 4, ph = h + 4, at = (i) => (((i / w) | 0) + 2) * pw + (i % w) + 2;
  let m = new Uint8Array(pw * ph);
  mask.forEach((v, i) => (m[at(i)] = v));
  for (const val of [1, 0]) {
    const src = m;
    m = src.map((_, i) => {
      const x = i % pw, y = (i / pw) | 0;
      for (let yy = Math.max(0, y - 2); yy <= Math.min(ph - 1, y + 2); yy++) {
        for (let xx = Math.max(0, x - 2); xx <= Math.min(pw - 1, x + 2); xx++) if (src[yy * pw + xx] === val) return val;
      }
      return 1 - val;
    });
  }
  return mask.map((_, i) => m[at(i)]);
}

export class Engine {
  constructor(canvas, scene) {
    this.scene = scene;
    this.W = canvas.width = scene.base.w;
    this.H = canvas.height = scene.base.h;
    this.ctx = canvas.getContext("2d");
    this.cache = new Map();
    this.state = {
      themeT: 0, drawerOpen: false, drawerInstant: true, hover: null,
      markers: { visited: new Set() },
      pokes: new Map(),
    };
  }

  load(sprite) {
    const { darkTint, sprites, targets } = this.scene;
    const all = sprites.map((def) => {
      const img = sprite(def.id);
      const dark = def.kind === "shadow" ? null : def.dark === false ? tinted(img, darkTint) : sprite(`${def.id}.dark`);
      return { def, img, dark, w: img.width, h: img.height, mask: alphaMask(img) };
    });
    this.sprites = new Map(all.map((s) => [s.def.id, s]));
    this.order = all.sort((a, b) => a.def.z - b.def.z);
    this.targets = targets;
    this.targetById = new Map(targets.map((t) => [t.id, t]));
    this.spriteTarget = new Map(targets.flatMap((t) => [...t.sprites, ...(t.spritesOpen || [])].map((s) => [s, t])));
    const { w, h, mask } = this.sprites.get("floor-shadow");
    const shadow = (color, a1, a2) => ditherField(w, h, (x, y) => (mask[y * w + x] ? 0.72 : 0), color, a1, a2);
    this.shadows = [shadow([126, 92, 60], 0.2, 0.14), shadow([4, 7, 14], 0.3, 0.2)];
    const { W, H } = this, dr = this.scene.drawer;
    this.idBuffers = {};
    this.bboxes = {};
    for (const key of ["closed", "open"]) {
      const open = key === "open", buf = new Int16Array(W * H).fill(-1), boxes = {};
      for (const s of this.order) {
        const { def } = s, t = this.spriteTarget.get(def.id);
        if (def.kind === "shadow" || def.id === "window-view" || (def.drawer && (def.drawer === "closed") === open)) continue;
        let ti = t ? this.targets.indexOf(t) : def.stopsOutline ? -3 : -2, ox = def.x, oy = def.y;
        if (def.pushedBy && open) { ox += dr.chairPush[0]; oy += dr.chairPush[1]; ti = -3; }
        const clip = def.drawer === "open" ? dr.openHit : def.drawer === "closed" && dr.closedHit;
        const mask = t ? solidMask(s.mask, s.w, s.h) : def.stopsOutline ? closedMask(s.mask, s.w, s.h) : s.mask;
        mask.forEach((on, i) => {
          const bx = ox + (i % s.w), by = oy + ((i / s.w) | 0), k = by * W + bx;
          if (!on || bx < 0 || by < 0 || bx >= W || by >= H) return;
          if (!clip || pointInPoly(bx + 0.5, by + 0.5, clip)) buf[k] = ti;
          else if (def.drawer === "closed") buf[k] = -2;
        });
      }
      buf.forEach((ti, i) => {
        if (ti < 0) return;
        const x = i % W, y = (i / W) | 0, b = (boxes[ti] ||= [x, y, x, y]);
        b[0] = Math.min(b[0], x);
        b[2] = Math.max(b[2], x);
        b[3] = y;
      });
      this.idBuffers[key] = buf;
      this.bboxes[key] = boxes;
    }
  }

  memo(key, make) {
    if (!this.cache.has(key)) this.cache.set(key, make());
    return this.cache.get(key);
  }

  mapKey() {
    return this.state.drawerOpen && this.state.drawerP > 0.95 ? "open" : "closed";
  }

  targetBox(id) {
    const ti = this.targets.indexOf(this.targetById.get(id)), { open, closed } = this.bboxes;
    const b = (this.state.drawerOpen ? open : closed)[ti] || open[ti];
    return b && { x: b[0], y: b[1], w: b[2] - b[0] + 1, h: b[3] - b[1] + 1 };
  }

  hitTest(bx, by) {
    const x = Math.floor(bx), y = Math.floor(by);
    return (x >= 0 && y >= 0 && x < this.W && y < this.H && this.targets[this.idBuffers[this.mapKey()][y * this.W + x]])?.id ?? null;
  }

  outlineFor(id, key) {
    return this.memo(`o${id}${key}`, () => {
      const { W } = this, n = W * this.H, buf = this.idBuffers[key], ti = this.targets.indexOf(this.targetById.get(id));
      const own = new Set([ti]), xy = (i) => [i % W, (i / W) | 0];
      if (this.targets[ti].action === "drawer") this.targets.forEach((t, i) => t.inDrawer && own.add(i));
      const m = buf.map((v) => (own.has(v) ? 1 : 0)), seen = new Uint8Array(n);
      if (this.targets[ti].action === "drawer" && key === "closed") {
        const s = this.sprites.get("drawer-closed");
        solidMask(s.mask, s.w, s.h).forEach((on, i) => on && i % s.w < s.w - 3 && (m[(s.def.y + ((i / s.w) | 0)) * W + s.def.x + (i % s.w)] = 1));
      }
      m.forEach((v, i) => {
        if (!v || seen[i]) return;
        const part = flood(i, W, (k) => m[k], seen);
        if (part.length < 6) for (const j of part) m[j] = 0;
      });
      const inner = [];
      for (let i = 0; i < n; i++) if (!m[i] && buf[i] !== -3 && around(i, W, n).some((k) => m[k])) inner.push(i);
      const ring = new Set(inner), outer = [];
      for (const i of inner) {
        for (const k of around(i, W, n)) if (k >= 0 && !m[k] && buf[k] !== -3 && !ring.has(k)) { ring.add(k); outer.push(k); }
      }
      return { inner: inner.map(xy), outer: outer.map(xy) };
    });
  }

  skyCanvas(night) {
    return this.memo(`sky${night}`, () => {
      const [x0, y0, w, h] = bounds(this.scene.glass);
      const pal = (night ? ["#0C1430", "#131E42", "#1C2A54", "#283866"] : ["#8DB4D2", "#A6C6DC", "#C1D7E3", "#D9E4E5"]).map(hexToRgb);
      const data = new ImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const x = i % w, y = (i / w) | 0, mx = x - 54, my = y - 8;
        const f = Math.min(3, (y / (h * 0.62)) * 3 + (x / w) * 0.25), lo = Math.floor(f);
        const moon = night && mx * mx + my * my <= 17 && (mx - 2) ** 2 + (my + 1) ** 2 > 16;
        data.data.set([...(moon ? hexToRgb(mx < -2 ? "#D9D2B4" : "#F2EBCE") : pal[f - lo > bayer(x, y) && lo < 3 ? lo + 1 : lo]), 255], i * 4);
      }
      return { c: toCanvas(data), x0, y0, w };
    });
  }

  drawSky(t, nightT) {
    const { ctx, state: st } = this, { x0, y0, w: W, c } = this.skyCanvas(false);
    ctx.save();
    polyPath(ctx, this.scene.glass);
    ctx.clip();
    if (nightT < 1) ctx.drawImage(c, x0, y0);
    if (nightT > 0) {
      ctx.globalAlpha = nightT;
      ctx.drawImage(this.skyCanvas(true).c, x0, y0);
    }
    if (nightT < 1) {
      ctx.globalAlpha = 1 - nightT;
      for (const [x, y, len, speed] of [[6, 10, 11, 0.22], [41, 5, 9, 0.16]]) {
        const span = W + len + 4, cx = Math.round(x0 + ((((x + t * speed) % span) + span) % span) - len - 2), cy = y0 + y;
        ctx.fillStyle = "#F3F1EA";
        ctx.fillRect(cx + 2, cy, len - 4, 1);
        ctx.fillRect(cx, cy + 1, len, 2);
        ctx.fillStyle = "#D3DCE2";
        ctx.fillRect(cx + 1, cy + 3, len - 2, 1);
      }
      const ph = t % 23;
      if (!st.reduced && ph < 7) {
        const bx = Math.round(x0 + W + 2 - (ph / 7) * (W + 8));
        const by = Math.round(y0 + 8 + (Math.floor(t / 23) * 7) % 14 + Math.sin(ph * 2) * 1.2);
        const flap = Math.floor(t * 5) % 2;
        for (const [x, y] of [[bx, by], [bx + 5, by + 3]]) {
          this.dot(x, y + flap, "#4A4E55");
          this.dot(x + 1, y + 1);
          this.dot(x + 2, y + flap);
        }
      }
    }
    if (nightT > 0) {
      ctx.globalAlpha = nightT;
      [[5, 6], [14, 12], [24, 3], [31, 15], [9, 22], [47, 9], [38, 5], [20, 26], [3, 33], [59, 18], [44, 22]].forEach(([x, y], i) => {
        const tw = st.reduced ? 1 : Math.sin(t * (0.7 + (i % 4) * 0.23) + i * 1.9);
        this.dot(x0 + x, y0 + y, tw < -0.55 ? "#5D6890" : i % 3 ? "#9FA9C6" : "#ECE8D6");
      });
      const ph = t % 41;
      if (!st.reduced && ph < 26) {
        this.dot(Math.round(x0 - 2 + (ph / 26) * (W + 4)), Math.round(y0 + 14 - (ph / 26) * 6), t % 1.3 < 0.18 ? "#FF6A5A" : "#6B7290");
      }
    }
    ctx.restore();
  }

  drawWindowLights(s, t, nightT) {
    if (nightT < 0.5 || this.state.reduced) return;
    const { ctx } = this, { w, def } = s;
    if (!this.lit) {
      const d = imageData(s.dark).data, seen = new Uint8Array(w * s.h);
      const warm = (i) => d[i * 4 + 3] > 0 && d[i * 4] > 150 && d[i * 4] > d[i * 4 + 2] + 50;
      this.lit = [];
      for (let i = 0; i < w * s.h; i++) {
        if (seen[i] || !warm(i)) continue;
        const px = flood(i, w, warm, seen);
        if (px.length <= 12) this.lit.push(px);
      }
    }
    ctx.fillStyle = "#1A2236";
    ctx.globalAlpha = Math.min(1, (nightT - 0.5) * 2);
    this.lit.forEach((px, i) => {
      if ((t / (17 + (i * 7) % 13) + i * 0.37) % 1 >= 0.72) for (const j of px) this.dot(def.x + (j % w), def.y + ((j / w) | 0));
    });
    ctx.globalAlpha = 1;
  }

  glow(name, level) {
    const q = Math.round(Math.max(0, Math.min(1, level)) * 20);
    return this.memo(name + q, () => {
      const { lamp, monitor: l, moon } = this.scene.lights, lv = q / 20;
      const c = ditherField(this.W, this.H, ...{
        lamp: [(x, y) => {
          const v = this.lampField(x, y);
          return v * Math.max(0, 1 - v * 3) * 3.5 * lv;
        }, lamp.color, 0.14, 0.1],
        halo: [(x, y) => Math.max(0, 1 - Math.hypot(x - lamp.x, (y - lamp.y) * 1.15) / lamp.halo) ** 1.6 * lv, [255, 150, 70], 0.3, 0.18],
        moon: [(x, y) => (pointInPoly(x + 0.5, y + 0.5, moon.poly) ? (0.55 - (y - 90) / 220) * lv : 0), moon.color, 0.07, 0.06],
        monitor: [(x, y) => {
          const dx = (x - l.x) / l.rx, dy = (y - l.y) / l.ry, hx = (x - l.x) / 60, hy = (y - 104) / 52;
          return Math.max(Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy)) * 0.9, Math.max(0, 1 - Math.sqrt(hx * hx + hy * hy)) * 0.55) * lv;
        }, l.color, 0.1, 0.12],
      }[name]);
      if (name === "monitor") {
        const d = this.sprites.get("display"), g = c.getContext("2d");
        g.globalCompositeOperation = "destination-out";
        g.drawImage(d.img, d.def.x, d.def.y);
      }
      return c;
    });
  }

  lampField(x, y) {
    const l = this.scene.lights.lamp, dx = (x - l.x) / l.rx, dy = (y - l.y) / l.ry;
    return Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy)) ** l.falloff;
  }

  setTheme(dark, instant) {
    const st = this.state, quick = instant || st.reduced;
    Object.assign(st, {
      themeFrom: st.themeT, themeTo: dark ? 1 : 0, themeStart: performance.now(), themeDur: quick ? 1 : 750,
      lampFlicker: quick ? null : dark ? [0, 0.6, 0.1, 0.8, 0.4] : [1, 0.35, 1, 0.2, 0.7],
    });
  }

  setDrawer(open) {
    const st = this.state;
    if (st.drawerOpen !== open) Object.assign(st, { drawerOpen: open, drawerFrom: st.drawerP, drawerStart: performance.now(), drawerInstant: st.reduced });
  }

  chairPose(now) {
    const st = this.state, { chairPush: [cx, cy], chairKick: k } = this.scene.drawer, t = (now - st.drawerStart) / k.ms;
    const pose = (p, hop = 0, put) => [Math.round(cx * p), Math.round(cy * p) + hop, put];
    if (st.drawerInstant || t >= 1) return pose(+st.drawerOpen);
    const slide = 1 - (1 - Math.min(1, t / 0.45)) ** 3;
    const tilt = t < 0.3 ? Math.sin((t / 0.3) * Math.PI / 2)
      : t < 0.6 ? Math.cos(((t - 0.3) / 0.3) * Math.PI / 2)
      : t < 0.8 ? 0.2 * Math.sin(((t - 0.6) / 0.2) * Math.PI) : 0;
    const back = st.drawerOpen !== (t >= 0.6), [px, py] = back ? k.pivotBack : k.pivotFront;
    const deg = Math.round(((back ? 1 : -1) * tilt * k.tilt * Math.PI / 180) * 180 / Math.PI);
    return pose(st.drawerOpen ? slide : 1 - slide, t > 0.6 && t < 0.68 ? -1 : 0, deg ? (img, x, y) => {
      const g = this.ctx;
      g.save();
      g.imageSmoothingEnabled = false;
      g.translate(x + px, y + py);
      g.rotate((deg * Math.PI) / 180);
      g.drawImage(img, -px, -py);
      g.restore();
    } : undefined);
  }

  draw(now) {
    const { ctx, state: st } = this, t = st.reduced ? 0 : now / 1000;
    st.themeT = st.themeFrom + (st.themeTo - st.themeFrom) * inOut(Math.min(1, (now - st.themeStart) / st.themeDur));
    const dt = st.drawerInstant ? 1 : Math.min(1, (now - st.drawerStart) / this.scene.drawer.durationMs);
    st.drawerP = dt >= 1 ? +st.drawerOpen
      : st.drawerOpen ? st.drawerFrom + (1 - st.drawerFrom) * (1 + 2.2 * (dt - 1) ** 3 + 1.2 * (dt - 1) ** 2)
      : st.drawerFrom * (1 - inOut(dt));
    ctx.clearRect(0, 0, this.W, this.H);
    const nightT = st.themeT, key = this.mapKey();
    this.drawSprites(now, t, nightT);
    let lamp = st.themeT;
    const e = now - st.themeStart;
    if (st.lampFlicker) {
      if (e < 260) lamp = st.lampFlicker[Math.min(4, Math.floor(e / 52))];
      else if (e > 1000) st.lampFlicker = null;
    }
    if (!st.reduced) lamp *= 0.95 + 0.05 * Math.sin(t * 1.4);
    if (lamp > 0.02) {
      this.drawLampPool(now, t, lamp);
      ctx.globalCompositeOperation = "destination-over";
      ctx.drawImage(this.glow("halo", lamp), 0, 0);
    }
    ctx.globalCompositeOperation = "source-atop";
    if (lamp > 0.02) ctx.drawImage(this.glow("lamp", lamp), 0, 0);
    ctx.drawImage(this.glow("monitor", (0.18 + 0.82 * st.themeT) * (st.reduced ? 1 : 0.94 + 0.06 * Math.sin(t * 2.1))), 0, 0);
    if (st.themeT > 0.02) ctx.drawImage(this.glow("moon", st.themeT), 0, 0);
    ctx.globalCompositeOperation = "source-over";
    this.drawOutlines(key);
    this.drawReveal(now, key);
    this.drawMarkers(t);
  }

  drawSprites(now, t, mix, pool) {
    const g = this.ctx;
    for (const s of this.order) {
      const id = s.def.id;
      g.setTransform(1, 0, 0, 1, 0, -this.hopY(id, now));
      if (pool && ["lamp", "display", "window-view"].includes(id)) {
        const [solid, keep] = this.cutParts(s);
        g.drawImage(keep, s.def.x, s.def.y);
        g.globalCompositeOperation = "destination-out";
        g.drawImage(solid, s.def.x, s.def.y);
        g.globalCompositeOperation = "source-over";
      } else if (id === "window-view") {
        this.drawSky(t, mix);
        this.drawSprite(s, mix);
        this.drawWindowLights(s, t, mix);
      } else this.drawItem(s, now, t, mix);
      if (!pool && id === "display") this.drawScreen(now);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  drawMarkers(t) {
    const st = this.state, m = st.markers;
    if (m.hidden) return;
    const ink = st.themeT > 0.5 ? "#0B111C" : "#3A2A1E";
    for (const tg of this.targets) {
      if (!tg.marker || tg.id === st.hover || tg.id === st.focus || (tg.action === "drawer" && st.drawerOpen)) continue;
      const fresh = !m.visited.has(tg.id);
      let size = fresh || m.touch ? 1 : -1;
      if (!st.reduced) {
        const p = (t + tg.order * (fresh ? 0.37 : 1.9)) % (fresh ? 2.6 : m.touch ? 7 : 11);
        if (p < 0.5) size = [0, 1, 2, 2, 1][Math.floor(p / 0.1)];
      }
      if (size >= 0) this.drawSpark(...tg.marker, size, ink);
    }
  }

  drawSpark(x, y, size, ink) {
    const on = (a, b) => (!a || !b) && Math.abs(a + b) <= size;
    for (let a = -size - 1; a <= size + 1; a++) {
      for (let b = -size - 1; b <= size + 1; b++) {
        const r = Math.abs(a + b);
        if (on(a, b)) this.dot(x + a, y + b, r === 0 || (size === 2 && r === 1) ? "#FFF8E6" : "#F2C14E");
        else if (on(a + 1, b) || on(a - 1, b) || on(a, b + 1) || on(a, b - 1)) this.dot(x + a, y + b, ink);
      }
    }
  }

  drawItem(s, now, t, mix) {
    const { ctx, state: st } = this, { def } = s, id = def.id;
    if (def.kind === "shadow") {
      if (mix < 1) { ctx.globalAlpha = 1 - mix; ctx.drawImage(this.shadows[0], def.x, def.y); }
      if (mix > 0) { ctx.globalAlpha = mix; ctx.drawImage(this.shadows[1], def.x, def.y); }
      ctx.globalAlpha = 1;
      return;
    }
    if (def.drawer) return this.drawDrawer(s, t, mix);
    const e = now - st.pokes.get(id), poke = e <= POKE_MS[id] ? e / 1000 : null;
    if (poke === null) st.pokes.delete(id);
    if (id === "plant" && poke !== null) {
      const env = Math.sin((Math.PI * Math.min(poke, 1.5)) / 1.5);
      return this.drawSprite(s, mix, 0, 0, (img, x, y) => {
        for (let r = 0; r < s.h; r++) {
          const shift = r < 54 ? Math.round(2 * env * (1 - r / 54) ** 1.3 * Math.sin(2 * Math.PI * poke * 1.7 - r * 0.22)) : 0;
          this.ctx.drawImage(img, 0, r, s.w, 1, x + shift, y + r, s.w, 1);
        }
      });
    }
    let dx = 0, dy = 0, put;
    if (def.pushedBy) [dx, dy, put] = this.chairPose(now);
    this.drawSprite(s, mix, dx, dy, put);
    const dark = mix > 0.5;
    if (id === "homelab") this.drawRackLights(t, poke);
    if (st.reduced) return;
    if (id === "pcb-card" && t % 5 <= 0.3) {
      const { x, y } = this.scene.details.pcbLed;
      this.dot(x, y, dark ? "#9AA6B4" : "#F4FAFA");
      if (t % 5 > 0.1 && t % 5 < 0.2) { ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3); }
    }
    if (id === "shelf" && t % 7 <= 0.9) {
      const g = this.scene.details.bookGlint, pos = ((t % 7) / 0.9) * (g.w + g.h * 0.5 + 4) - 2;
      ctx.fillStyle = dark ? "rgba(190,205,240,0.45)" : "rgba(255,248,226,0.6)";
      for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
          const v = x + y * 0.5 - pos, sx = g.x + x - def.x, sy = g.y + y - def.y;
          if (v >= 0 && v < 1.6 && sx >= 0 && sy >= 0 && sx < s.w && sy < s.h && s.mask[sy * s.w + sx]) this.dot(g.x + x, g.y + y);
        }
      }
    }
    if (id === "sketchbook" && t % 6 <= 1.4) {
      const ph = t % 6, lift = ph < 0.25 || ph > 1.15 ? 1 : 2, { x, y } = this.scene.details.pageCorner;
      ctx.fillStyle = dark ? "rgba(0,0,0,0.35)" : "rgba(90,70,50,0.35)";
      ctx.fillRect(x - 2, y + 1, 3, 1);
      ctx.fillStyle = dark ? "#8F939C" : "#F1EADA";
      ctx.fillRect(x - 1, y - lift, 2, 1);
      if (lift > 1) this.dot(x, y - 3);
    }
  }

  drawLampPool(now, t, lamp) {
    if (!this.pool) {
      const { W, H } = this, mask = new ImageData(W, H);
      for (let i = 0; i < W * H; i++) {
        const x = i % W, y = (i / W) | 0, v = this.lampField(x, y), b = bayer(x, y);
        const a = v > 0.26 + 0.14 * b ? 1 : v > 0.1 + 0.12 * b ? 0.6 : v > 0.02 + 0.06 * b ? 0.28 : 0;
        mask.data[i * 4 + 3] = Math.round(a * 255);
      }
      this.pool = {
        g: makeCanvas(W, H).getContext("2d"),
        mask: toCanvas(mask),
      };
    }
    const pool = this.pool, main = this.ctx, g = pool.g;
    this.paintMasked(g, pool.mask, () => this.drawSprites(now, t, 0, true));
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = "rgba(255,184,104,0.14)";
    g.fillRect(0, 0, this.W, this.H);
    main.globalAlpha = Math.min(1, lamp) * 0.92;
    main.drawImage(g.canvas, 0, 0);
    main.globalAlpha = 1;
  }

  cutParts(s) {
    if (s.cut) return s.cut;
    const { w, h } = s, n = w * h, d = imageData(s.img), e = new ImageData(w, h), px = d.data, foot = new Uint8Array(n);
    const light = (k) => px[k * 4 + 3] === 255 && px[k * 4] + px[k * 4 + 1] + px[k * 4 + 2] >= 300;
    if (s.def.id === "display") {
      let k = n - 1;
      while (k && !light(k)) k--;
      flood(k, w, light, foot);
    }
    const src = new Uint32Array(px.buffer), dst = new Uint32Array(e.data.buffer);
    for (let k = 0; k < n; k++) {
      const a = px[k * 4 + 3];
      if (a && (a < 255 || foot[k])) { dst[k] = src[k]; px[k * 4 + 3] = 0; }
    }
    return (s.cut = [toCanvas(d), toCanvas(e)]);
  }

  poke(id) {
    if (POKE_MS[id] && !this.state.reduced) this.state.pokes.set(id, performance.now());
  }

  drawSprite(s, mix, dx = 0, dy = 0, put = (img, x, y) => this.ctx.drawImage(img, x, y)) {
    const x = s.def.x + dx, y = s.def.y + dy;
    if (mix < 1) put(s.img, x, y);
    if (mix > 0) {
      this.ctx.globalAlpha = mix;
      put(s.dark, x, y);
      this.ctx.globalAlpha = 1;
    }
  }

  hardMask(key, op, polys) {
    return this.memo(key, () => {
      const g = makeCanvas(this.W, this.H).getContext("2d"), fill = (poly) => { polyPath(g, poly); g.fill(); };
      fill(this.scene.drawer.clip);
      g.globalCompositeOperation = op;
      polys.forEach(fill);
      const id = g.getImageData(0, 0, this.W, this.H);
      for (let i = 3; i < id.data.length; i += 4) id.data[i] = id.data[i] >= 128 ? 255 : 0;
      return toCanvas(id);
    });
  }

  paintMasked(g, mask, paint) {
    const main = this.ctx;
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, this.W, this.H);
    this.ctx = g;
    paint();
    this.ctx = main;
    g.globalCompositeOperation = "destination-in";
    g.drawImage(mask, 0, 0);
  }

  masked(mask, paint) {
    const main = this.ctx, g = (this.layer ??= makeCanvas(this.W, this.H).getContext("2d"));
    this.paintMasked(g, mask, paint);
    main.drawImage(g.canvas, 0, 0);
  }

  drawDrawer(s, t, mix) {
    const st = this.state, { def } = s, p = st.drawerP, dr = this.scene.drawer;
    if (def.drawer === "closed") {
      if (!this.cav) {
        const g = makeCanvas(s.w, s.h).getContext("2d");
        g.drawImage(s.img, 0, 0);
        g.globalCompositeOperation = "source-in";
        g.fillStyle = dr.cavity;
        g.fillRect(0, 0, s.w, s.h);
        this.cav = { def, img: g.canvas, dark: tinted(g.canvas, this.scene.darkTint) };
      }
      return this.drawSprite(p > 0 ? this.cav : s, mix);
    }
    if (p <= 0) return;
    const [sx, sy] = dr.slide, ox = Math.round(-(1 - p) * sx), oy = Math.round(-(1 - p) * sy);
    if (def.drawer === "open") {
      this.masked(this.hardMask("drawer-static", "destination-in", dr.static), () => this.drawSprite(s, mix));
      this.masked(this.hardMask("drawer-moving", "destination-out", dr.static), () => {
        this.drawSprite(s, mix, ox, oy);
        if (p < 0.12) this.drawSprite(this.sprites.get("drawer-closed"), mix, Math.round(p * sx), Math.round(p * sy));
      });
      return;
    }
    const [[x1, y1], [x2, y2]] = dr.rim, m = (y2 - y1) / (x2 - x1), rim = (x) => y1 + oy + (x - x1 - ox) * m;
    const mask = this.hardMask(`drawer-rim:${ox},${oy}`, "destination-in", [[[0, -1], [this.W, -1], [this.W, rim(this.W)], [0, rim(0)]]]);
    let dx = ox, dy = oy;
    if (st.hover === def.id && p > 0.95 && !st.reduced) {
      const h = this.targetById.get(def.id).hover;
      if (h === "lift" || h === "tilt") dy--;
      if (h === "tilt" && Math.sin(t * 6) > 0) dx++;
    }
    this.masked(mask, () => {
      this.drawSprite(s, mix, dx, dy);
      if (def.id === "knick-watch") this.drawWatch(dx, dy, t);
      const led = { "knick-printer": "printerLed", "knick-node": "nodeLed" }[def.id];
      if (led) {
        const { x, y } = this.scene.details[led], on = st.reduced || Math.sin(t * (st.hover === def.id ? 14 : 3) + def.id.length) > 0.3;
        this.dot(x + dx, y + dy, on ? (led === "nodeLed" ? "#7CF29A" : "#FFB347") : "#3A2A20");
      }
    });
  }

  drawWatch(ox, oy, t) {
    const st = this.state, { x, y } = this.scene.details.watchLeds, d = new Date();
    const flicker = st.hover === "knick-watch" && !st.reduced;
    [[2, d.getHours() % 12 || 12, 4], [0, d.getMinutes(), 6]].forEach(([col, n, len], r) => {
      [...n.toString(2).padStart(len, "0")].forEach((b, i) => {
        this.dot(x + ox + (col + i) * 2, y + oy + r * 2, (b === "1") !== (flicker && Math.sin(t * 40 + i * 3 + r * 7) > 0.85) ? "#FF4A3A" : "#4A1A16");
      });
    });
  }

  drawRackLights(t, poke) {
    const reduced = this.state.reduced, lights = this.scene.details.rackLights;
    const rand = (n) => { const s = Math.sin(n * 78.233) * 43758.5453; return s - Math.floor(s); };
    lights.forEach(([x, y, kind], i) => {
      const p = (t * 1.1 + i * 0.31) % 1;
      const on = poke !== null
        ? poke < 0.9 ? Math.abs(Math.floor(poke * 22) % (lights.length + 4) - i) < 3 : Math.floor(poke * 7) % 2 === 0
        : reduced || kind === "power" ? true
        : kind === "net" ? rand(Math.floor(t * 9 + i * 0.37) + i * 13) > 0.35
        : kind === "pi" ? p < 0.1 || (p > 0.2 && p < 0.3)
        : rand(Math.floor(t * 6) + i * 7) > 0.8;
      if (on) this.dot(x, y, RACK[kind][i % RACK[kind].length]);
    });
  }

  setProjects(projects) {
    this.projects = projects;
    const w = 4 * projects.length + 25, x = Math.round((this.scene.screen.w - w) / 2);
    const kinds = [...Object.keys(DOCK_ICONS).slice(0, 4), ...projects.map((_, i) => i), "sep", "trash"];
    this.dock = { x, w, items: kinds.map((k, i) => ({ k, x: x + 4 * i + (k === "trash" ? 0 : 2) })) };
  }

  pinScreen(index) {
    this.state.screenPinned = index;
  }

  screenFrame(idx, dark, now) {
    const { w, h } = this.scene.screen, p = this.projects[idx], winH = h - DOCK_ROWS - 3, accent = p.screen.accent;
    const pic = mediaFrame(mediaSpec(p), w - 6, winH - 7, { dim: dark ? 0.15 : 0, now, bg: "#F4F1EA" });
    const c = this.memo(`f${idx}${dark}`, () => makeCanvas(w, h)), g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = dark ? "#26324C" : "#8FA5BD";
    g.fillRect(0, 0, w, h);
    g.fillStyle = dark ? "#D5DCE8" : "#F4F1EA";
    g.fillRect(3, 3, w - 6, winH);
    g.fillStyle = accent;
    g.fillRect(3, 3, w - 6, 7);
    g.fillStyle = "#F7F2E8";
    for (const x of [5, 8, 11]) g.fillRect(x, 6, 1, 1);
    if (pic) g.drawImage(pic, 3, 10);
    else {
      g.save();
      g.beginPath();
      g.rect(6, 13, w - 12, winH - 12);
      g.clip();
      this.drawMiniUi(g, p.screen.layout, accent, 6, 13, w - 12, winH - 12);
      g.restore();
    }
    g.fillStyle = dark ? "#3B4868" : "#B5C5D5";
    g.fillRect(this.dock.x + 1, h - 6, this.dock.w - 2, 5);
    g.fillRect(this.dock.x, h - 5, this.dock.w, 3);
    return c;
  }

  drawScreen(now) {
    const { ctx, state: st } = this, sc = this.scene.screen, n = this.projects.length, dark = st.themeT > 0.5;
    const auto = st.screenPinned == null, local = now % 12000;
    const idx = auto ? (st.reduced ? 0 : Math.floor(now / 12000) % n) : st.screenPinned;
    const g = (this.screenCanvas ??= makeCanvas(sc.w, sc.h)).getContext("2d", { willReadFrequently: true });
    let label = idx;
    const media = loadMedia(mediaSpec(this.projects[idx])), want = media.video && !st.reduced ? media : null;
    if (auto && !st.reduced && local > 6000) loadMedia(mediaSpec(this.projects[(idx + 1) % n]));
    if (this.playingMedia !== want) {
      this.playingMedia?.el.pause();
      (this.playingMedia = want)?.el.play().catch(() => {});
    }
    g.drawImage(this.screenFrame(idx, dark, now), 0, 0);
    if (auto && !st.reduced && local < 900) {
      const prev = (idx - 1 + n) % n;
      if (local < 450) label = prev;
      const pd = new Uint32Array(this.screenFrame(prev, dark, now).getContext("2d").getImageData(0, 0, sc.w, sc.h).data.buffer);
      const cur = g.getImageData(0, 0, sc.w, sc.h), cd = new Uint32Array(cur.data.buffer);
      for (let i = 0; i < cd.length; i++) if (bayer(i % sc.w, (i / sc.w) | 0) >= local / 900) cd[i] = pd[i];
      g.putImageData(cur, 0, 0);
    }
    for (let i = 0; i < sc.w; i++) {
      const top = sc.y + Math.round(i * sc.slope), keep = sc.h - DOCK_ROWS - this.screenCut(i);
      ctx.drawImage(this.screenCanvas, i, 0, 1, keep, sc.x + i, top, 1, keep);
      ctx.drawImage(this.screenCanvas, i, sc.h - DOCK_ROWS, 1, DOCK_ROWS, sc.x + i, top + keep, 1, DOCK_ROWS);
    }
    this.drawDockIcons(label, dark);
    [...this.projects[label].name.slice(0, 12)].forEach((ch, k) => {
      drawText(ctx, ch, sc.x + 15 + k * 4, sc.y + 4 + Math.round((16 + k * 4) * sc.slope), "#F7F2E8");
    });
  }

  screenCut(i) {
    const sc = this.scene.screen;
    return sc.y + Math.round(i * sc.slope) + sc.h - Math.floor(sc.y + sc.h + i * sc.bottomSlope);
  }

  drawDockIcons(cur, dark) {
    const sc = this.scene.screen, row = (col, r) => sc.y + Math.round(col * sc.slope) - this.screenCut(col) + r;
    for (const { k, x } of this.dock.items) {
      if (k === "sep") {
        this.ctx.fillStyle = dark ? "#56627E" : "#DCE3EA";
        this.ctx.fillRect(sc.x + x, row(x, sc.h - 5), 1, 3);
        continue;
      }
      const a = this.projects[k]?.screen.accent, [map, pal] = DOCK_ICONS[k] || ["HAAAAAAAA", { A: a, H: mixHex(a, "#FFFFFF", 0.45) }];
      const y = row(x + 1, sc.h - 5);
      [...map].forEach((ch, i) => this.dot(sc.x + x + (i % 3), y + ((i / 3) | 0), dark ? mixHex(pal[ch], "#0E1522", 0.15) : pal[ch]));
      if (k === "finder" || k === cur) this.dot(sc.x + x + 1, row(x + 1, sc.h - 2), dark ? "#D5DCE8" : "#3C4656");
    }
  }

  drawMiniUi(g, layout, accent, x, y, w, h) {
    const soft = "#C9CCD2", box = (color, ...rect) => { g.fillStyle = color; g.fillRect(...rect); };
    if (layout === "map") {
      box("#CFE0D6", x, y, w, h);
      box("#B8CCE0", x, y + h - 9, w, 9);
      g.fillStyle = "#E9E3D2";
      for (let i = 0; i < w; i += 7) g.fillRect(x + i, y, 1, h - 9);
      for (let j = 0; j < h - 9; j += 6) g.fillRect(x, y + j, w, 1);
      box(accent, x + 18, y + 8, 3, 3);
      g.fillRect(x + 36, y + 14, 3, 3);
      box("#FFFFFF", x + 19, y + 9, 1, 1);
    } else if (layout === "chat") {
      for (let i = 0; i < 4; i++) {
        const bw = 14 + ((i * 7) % 12);
        box(i % 2 ? accent : soft, i % 2 ? x + w - bw : x, y + i * 7, bw, 5);
      }
      box(soft, x, y + h - 4, w, 4);
    } else if (layout === "grid") {
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) box((r + c) % 3 ? soft : accent, x + c * 14, y + r * 10, 12, 8);
    } else if (layout === "bars") {
      box(soft, x, y + h - 1, w, 1);
      for (let i = 0; i < 9; i++) {
        const bh = 5 + ((i * 13) % 17);
        box(i === 6 ? accent : "#8A8E96", x + 2 + i * 6, y + h - 1 - bh, 4, bh);
      }
    } else {
      for (let i = 0; i < 4; i++) {
        box(soft, x, y + i * 7, w - 12, 5);
        box(i === 1 ? accent : "#FFFFFF", x + w - 9, y + i * 7, 5, 5);
      }
    }
  }

  inks() {
    return this.state.themeT > 0.5 ? ["#0B111C", "#D9A44E"] : ["#1E4A31", "#F3ECDD"];
  }

  dot(x, y, color) {
    if (color) this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, 1, 1);
  }

  dots(list, color) {
    this.ctx.fillStyle = color;
    for (const [x, y] of list) this.dot(x, y);
  }

  paintOutline(id, key, ink, ring) {
    const p = this.state.drawerP, t = this.targetById.get(id);
    if ((t.inDrawer && p < 0.95) || (t.action === "drawer" && p > 0.02 && p < 0.95)) return;
    const o = this.outlineFor(id, key);
    this.dots(o.inner, ink);
    this.dots(o.outer, ring);
  }

  drawOutlines(key) {
    const st = this.state, [ink, ring] = this.inks(), hover = st.hover;
    if (st.focus) this.paintOutline(st.focus, key, ink, "#F3ECDD");
    if (!hover || hover === st.focus) return;
    if (!this.targetById.get(hover).quiet) return this.paintOutline(hover, key, ink, ring);
    const pts = this.outlineFor(hover, key).inner.filter(([x, y]) => (x + y) % 2 === 0);
    if (st.themeT > 0.5) return this.dots(pts, "#AEB8CC");
    let split = this.cache.get(`d${hover}${key}`);
    if (!split) {
      const [x0, y0, w, h] = bounds(pts), d = this.ctx.getImageData(x0, y0, w, h).data;
      split = [[], []];
      for (const [x, y] of pts) {
        const k = ((y - y0) * w + x - x0) * 4;
        split[0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2] < 72 ? 1 : 0].push([x, y]);
      }
      if (st.themeT === 0) this.cache.set(`d${hover}${key}`, split);
    }
    this.dots(split[0], "#2B2620");
    this.dots(split[1], "#EFE4CF");
  }

  hopY(id, now) {
    const r = this.state.reveal;
    if (!r || this.state.reduced || !this.spriteTarget.get(id)?.quiet) return 0;
    return [1, 2, 3, 3, 2, 1][Math.floor((now - r.t0 - 340) / 30)] || 0;
  }

  reveal(x, y) {
    this.state.reveal = { x: Math.floor(x), y: Math.floor(y), t0: performance.now() };
  }

  drawReveal(now, key) {
    const st = this.state, r = st.reveal;
    if (!r) return;
    const t = now - r.t0;
    if (t > 1500) return (st.reveal = null);
    if (!st.reduced && t < PUFF.length * 90 && r.x >= 0 && r.y >= 0 && r.x < this.W && r.y < this.H) {
      this.dots(PUFF[Math.floor(t / 90)].map(([dx, dy]) => [r.x + dx, r.y + dy]), st.themeT > 0.5 ? "#AEB8CC" : "#9C8B70");
    }
    if (!st.reduced && !((t >= 0 && t < 320) || (t >= 520 && t < 1500))) return;
    const [ink, ring] = this.inks();
    for (const tg of this.targets) if (!tg.quiet && !tg.inDrawer && tg.id !== st.hover) this.paintOutline(tg.id, key, ink, ring);
  }
}
