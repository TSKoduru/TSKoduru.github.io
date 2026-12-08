// A view is { cls, mount(root, env), stop() }; env.state persists across re-mounts.

import {
  artPixel, blit, circle, createArt, curve, disc, dpr, el, esc, inset, line, mix, place, poly, px, rect, rgb, rng,
  roundRect, roundRectOutline, shade, speckle,
} from "./pixelart.js";
import { bayer, drawText, makeCanvas, textWidth } from "./pixel.js";
import { loadMedia, mediaFrame, mediaSpec } from "./pixelate.js";

const DIAG = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

const link = (href, html) => `<a href="${esc(href)}"${/^https?:/.test(href) ? ' target="_blank" rel="noopener"' : ""}>${html}</a>`;

const vars = (node, o) => {
  for (const k in o) node.style.setProperty(`--${k}`, typeof o[k] == "number" ? `${o[k]}px` : o[k]);
  return node;
};

const fadeOnScroll = (node) => node.addEventListener("scroll", () => node.classList.toggle("scrolled", node.scrollTop > 0), { passive: true });

const fontPx = (size, grid, round = Math.round) => (grid * Math.max(1, round((size / grid) * dpr()))) / dpr();

function silkMax(min, max, fits) {
  if (!document.fonts.check("16px Silkscreen")) return min;
  const mc = makeCanvas(1, 1).getContext("2d");
  for (let size = fontPx(max, 8, Math.floor); size > min; size = fontPx(size - 1, 8, Math.floor)) {
    mc.font = `${size}px Silkscreen`;
    if (fits((t) => mc.measureText(t).width, size)) return size;
  }
  return min;
}

const silkFit = (texts, w, lines, min, max) => silkMax(min, max, (measure, size) => texts.every((text) => {
  const width = (t) => measure(t) + size * 0.03 * t.length;
  let n = 1, cur = "";
  for (const word of text.toUpperCase().split(/\s+/)) {
    if (width(word) > w) return false;
    const next = cur ? `${cur} ${word}` : word;
    if (width(next) <= w) cur = next; else { n++; cur = word; }
  }
  return n <= lines;
}));

function viewRoot(root, cls, env, P, narrow, fsMax = Infinity) {
  const fs = Math.min(fsMax, Math.max(14.5, Math.min(19, env.w / (env.narrow ? 40 : 56))));
  const floor = fsMax === Infinity ? 12 : 0;
  const silk = fontPx(Math.max(fs * 0.75, floor), 8), head = fontPx(fs * 1.55, 11);
  const v = vars(el("div", { class: `pv ${cls}${narrow ? " narrow" : ""}` }), {
    P, fs: `${fs.toFixed(2)}px`, silk, "silk-s": fontPx(Math.max(fs * 0.55, floor), 8), head,
  });
  root.replaceChildren(v);
  return Object.assign(v, { size: { fs: +fs.toFixed(2), silk, head } });
}

function canvasView(root, cls, env, cols, narrow) {
  const P = artPixel(env.w / cols);
  const art = createArt(env.w, env.h, P);
  const v = viewRoot(root, cls, env, P, narrow);
  v.append(art.canvas);
  return { ...art, v };
}

const tone = (dark, k = 0.45) => (hex) => (dark ? mix(hex, "#0E1522", k) : hex);

function faces(node, btn, front, back, reduced, o, key, redraw) {
  let busy;
  const show = () => {
    front.hidden = !!o[key];
    back.hidden = !o[key];
    btn.setAttribute("aria-pressed", String(!!o[key]));
    redraw?.();
  };
  const swap = () => { o[key] = !o[key]; show(); };
  const run = (a, b) => node.animate([{ transform: `scaleX(${a})` }, { transform: `scaleX(${b})` }], { duration: 150, easing: "steps(3, end)", fill: "forwards" }).finished;
  show();
  return () => {
    if (reduced) return swap();
    if (busy) return;
    busy = 1;
    run(1, 0)
      .then((a) => { a.cancel(); swap(); return run(0, 1); })
      .then((a) => { a.cancel(); busy = 0; });
  };
}

function picker(buttons, st, attr, roving, show) {
  const select = (i, focus) => {
    st.sel = i;
    buttons.forEach((b, j) => {
      b.setAttribute(attr, String(i === j));
      if (roving) b.tabIndex = i === j ? 0 : -1;
    });
    show(i);
    if (focus) buttons[i].focus();
  };
  buttons.forEach((b, i) => {
    b.onclick = () => select(i);
    b.addEventListener("keydown", (e) => {
      const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!dir) return;
      e.preventDefault();
      select((i + dir + buttons.length) % buttons.length, true);
    });
  });
  select(Math.max(0, Math.min(st.sel ?? 0, buttons.length - 1)));
}

const CARD = [
  { edge: "#0B0C0E", mask: "#17191C", hi: "#2C3036", tex: "#1F2226", silk: "#E8F2F3", silkDim: "#6F7B80", coil: "#25292E", pad: "#B7BDC3", shadow: "rgba(70,45,25,0.30)", cu: "#272B31", via: "#3A3F46" },
  { edge: "#050607", mask: "#111316", hi: "#22262C", tex: "#181B1F", silk: "#B4C2C8", silkDim: "#4E585E", coil: "#1C1F23", pad: "#868D94", shadow: "rgba(0,0,0,0.5)", cu: "#1C1F23", via: "#2C3036" },
];

function cardBody(art, C) {
  const { g, W, H } = art;
  const cw = W - 2, ch = H - 2;
  const r = Math.max(3, Math.round(Math.min(cw, ch) * 0.05));
  g.clearRect(0, 0, W, H);
  roundRect(g, 2, 2, cw, ch, r, C.shadow);
  roundRect(g, 0, 0, cw, ch, r, C.edge);
  roundRect(g, 1, 1, cw - 2, ch - 2, r - 1, C.mask);
  rect(g, r, 1, cw - 2 * r, 1, C.hi);
  g.fillStyle = C.tex;
  for (let y = 3; y < ch - 3; y++) for (let x = 3; x < cw - 3; x++) {
    const d = (x + y * 1.3) / (cw + ch * 1.3);
    const lv = 0.24 * Math.exp(-(((d - 0.33) / 0.09) ** 2)) + 0.14 * Math.exp(-(((d - 0.72) / 0.05) ** 2));
    if (bayer(x, y) < lv) g.fillRect(x, y, 1, 1);
  }
  speckle(g, 3, 3, cw - 6, ch - 6, C.tex, 0.025, 11);
  return { g, cw, ch, X: (u) => Math.round(u * (cw - 1)), Y: (v) => Math.round(v * (ch - 1)) };
}

const ring = (g, x, y, color, hole) => {
  rect(g, x - 1, y - 1, 3, 3, color);
  px(g, x, y, hole);
};

const via = (g, x, y, C) => ring(g, x, y, C.via, C.edge);

const fiducial = (g, x, y, C) => {
  disc(g, x, y, 3, C.edge);
  disc(g, x, y, 1, C.pad);
};

const outline = (g, x0, y0, x1, y1, c) => poly(g, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], c, true);

function qfn(g, cx, cy, C, n = 3) {
  const half = n + 1;
  for (let i = 0; i < n; i++) {
    const o = -n + 1 + i * 2;
    rect(g, cx + o, cy - half - 1, 1, 2, C.pad); rect(g, cx + o, cy + half, 1, 2, C.pad);
    rect(g, cx - half - 1, cy + o, 2, 1, C.pad); rect(g, cx + half, cy + o, 2, 1, C.pad);
  }
  rect(g, cx - 1, cy - 1, 3, 3, C.via);
  for (const [sx, sy] of DIAG) {
    const x = cx + sx * (half + 2), y = cy + sy * (half + 2);
    px(g, x, y, C.silkDim); px(g, x - sx, y, C.silkDim); px(g, x, y - sy, C.silkDim);
  }
  px(g, cx - half - 3, cy - half - 3, C.silk);
}

function cardChip({ g, cw, ch, Y }, C, ux, uy, [x0, y0], xr, cap, fence, fid) {
  for (let k = 0; k < 3; k++) {
    const yc = uy - 2 + 2 * k, x = x0 + 3 * k, y = y0 + 3 * k, xe = xr - 3 * k;
    poly(g, [[ux - 6, yc], [x, yc], [x, y + 8], [x + 8, y], [xe, y], [xe + 5, y + 5]], C.cu);
    via(g, xe + 6, y + 6, C);
  }
  poly(g, [[ux + 6, uy], [ux + 11, uy]], C.cu);
  rect(g, ux + 11, uy - 2, 2, 2, C.pad);
  rect(g, ux + 11, uy + 1, 2, 2, C.pad);
  poly(g, [[ux + 12, uy + 3], [ux + 12, uy + cap]], C.cu);
  via(g, ux + 12, uy + cap + 1, C);
  for (let y = Y(fence); y < Y(0.86); y += 8) via(g, cw - 6, y, C);
  fiducial(g, cw - 10, 9, C);
  fiducial(g, ...fid, C);
  qfn(g, ux, uy, C);
  drawText(g, "U1", ux - 3, uy + 8, C.silkDim);
  drawText(g, "C1", ux + 15, uy - 2, C.silkDim);
  drawText(g, "REV A", cw - 8 - textWidth("REV A"), ch - 9, C.silkDim);
}

function nfcMark(g, C, phase, cx, cy, s, div, br) {
  const radii = [0.032, 0.054, 0.076].map((f) => Math.max(3 + f * 30, f * s));
  const th = Math.max(1, s * 0.008), R = Math.ceil(radii[2] + th);
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= 1; dx++) {
    const d = Math.hypot(dx, dy);
    let col = d <= Math.max(1, s * 0.013) + 0.2 && C.silk;
    if (!col && Math.abs(Math.atan2(dy, -dx)) < 0.85) radii.forEach((ri, i) => {
      if (Math.abs(d - ri) < th / 2 + 0.2) col = phase >= 0 && phase < 4 && i >= phase ? C.silkDim : C.silk;
    });
    if (col) px(g, cx + dx, cy + dy, col);
  }
  line(g, ...div, C.silk);
  line(g, ...br, C.silk);
  ring(g, br[0], br[1], C.silk, C.mask);
  ring(g, br[2], br[3], C.silk, C.mask);
}

function drawCardFront(art, C, phase) {
  const b = cardBody(art, C), { g, ch, X, Y } = b;
  const ux = X(0.13), uy = Y(0.8);
  cardChip(b, C, ux, uy, [Math.max(6, X(0.04)), Math.max(6, Y(0.06))], X(0.74), 8, 0.24, [9, ch - 10]);
  poly(g, [[ux - 2, uy - 6], [ux - 2, Y(0.62)]], C.cu);
  poly(g, [[ux + 2, uy - 6], [ux + 2, Y(0.64)], [ux + 6, Y(0.6)]], C.cu);
  via(g, ux - 2, Y(0.62) - 1, C);
  via(g, ux + 6, Y(0.6) - 1, C);
  const dx = X(0.262), dy = Y(0.47);
  nfcMark(g, C, phase, X(0.15), Y(0.49), ch, [dx, Y(0.105), dx, Y(0.875)], [dx, dy, X(0.3), dy]);
}

function drawCardFrontTall(art, C, phase) {
  const b = cardBody(art, C), { g, cw, ch, X, Y } = b;
  const uy = ch - 16, mx = X(0.17), dy = Y(0.205), top = Y(0.245);
  cardChip(b, C, X(0.2), uy, [5, 5], X(0.62), 7, 0.3, [cw - 10, ch - 22]);
  nfcMark(g, C, phase, mx, Y(0.105), cw, [X(0.09), dy, X(0.91), dy], [mx, dy, mx, dy - 9]);
  return { x: X(0.09), y: top, w: X(0.91) - X(0.09), h: uy - 10 - top };
}

function drawCardBack(art, C, tick, motto) {
  const { g, cw, ch, X, Y } = cardBody(art, C);
  const S = C.silk;
  for (let y = Y(0.07); y < Y(0.62); y += 8) { via(g, 5, y, C); via(g, cw - 6, y, C); }
  for (const [u, side] of [[0.36, -1], [0.64, 1]]) {
    const x0 = X(u) + (side > 0 ? 1 : 0), y0 = Y(0.585), x1 = side < 0 ? 9 : cw - 10;
    poly(g, [[x0, y0 + 2], [x0 + side * 4, y0 + 6], [x1, y0 + 6], [x1, Y(0.5)]], C.cu);
  }
  poly(g, [[X(0.5) - 2, Y(0.36)], [X(0.5) - 2, Y(0.1)], [X(0.5) - 12, Y(0.1) - 10]], C.cu);
  via(g, X(0.5) - 13, Y(0.1) - 11, C);
  fiducial(g, 9, 9, C);
  fiducial(g, cw - 10, Y(0.64), C);
  const L = (u0, v0, u1, v1, c = S) => line(g, X(u0), Y(v0), X(u1), Y(v1), c);
  const M = (u0, v0, u1, v1, c = S) => { L(u0, v0, u1, v1, c); L(1 - u0, v0, 1 - u1, v1, c); };

  px(g, X(0.5), Y(0.02), S);
  M(0.496, 0.025, 0.462, 0.42);
  L(0.5, 0.08, 0.5, 0.36, C.silkDim);
  M(0.49, 0.2, 0.478, 0.4, C.silkDim);
  M(0.462, 0.42, 0.43, 0.455);
  L(0.5, 0.425, 0.476, 0.468); L(0.5, 0.425, 0.524, 0.468); L(0.476, 0.468, 0.524, 0.468);
  const wing = [[0.445, 0.405], [0.335, 0.55], [0.312, 0.605], [0.345, 0.612], [0.405, 0.55], [0.43, 0.5], [0.43, 0.455]];
  for (const m of [0, 1]) poly(g, wing.map(([u, v]) => [X(m ? 1 - u : u), Y(v)]), S);
  M(0.425, 0.445, 0.345, 0.58, C.silkDim);
  circle(g, X(0.5), Y(0.565), Math.max(5, Math.round(cw * 0.085)), S);
  outline(g, X(0.488), Y(0.47), X(0.512), Y(0.595), S);
  rect(g, X(0.455), Y(0.575), 2, 2, C.pad);
  rect(g, X(0.545) - 1, Y(0.575), 2, 2, C.pad);
  rect(g, X(0.36), Y(0.585), 2, 2, C.pad);
  rect(g, X(0.64) - 1, Y(0.585), 2, 2, C.pad);

  const fy = Y(0.675);
  curve(g, [X(0.415), Y(0.595)], [X(0.4), fy], [X(0.29), fy], S);
  curve(g, [X(0.585), Y(0.595)], [X(0.6), fy], [X(0.71), fy], S);
  for (let k = 0; k < 4; k++) {
    rect(g, X(0.415), Y(0.612) + k * 2, X(0.445) - X(0.415), 1, C.pad);
    rect(g, X(0.555), Y(0.612) + k * 2, X(0.585) - X(0.555), 1, C.pad);
  }
  outline(g, X(0.485), Y(0.607), X(0.515), Y(0.648), S);
  ring(g, X(0.5), Y(0.665), C.pad, C.mask);

  const fx0 = X(0.035), fw = X(0.965) - fx0 + 1, fh = Y(0.985) - fy + 1;
  for (let k = 1; k <= 4; k++) roundRectOutline(g, fx0 + 2 * k, fy + 2 * k, fw - 4 * k, fh - 4 * k, 2, C.coil);
  roundRectOutline(g, fx0, fy, fw, fh, 3, S);
  rect(g, X(0.29) + 1, fy, X(0.71) - X(0.29) - 1, 1, C.mask);
  ring(g, X(0.5), fy + 6, C.pad, C.mask);
  const qy = fy + 14;
  line(g, X(0.5), fy + 8, X(0.5), qy - 6, C.cu);
  qfn(g, X(0.5), qy, C, 2);
  drawText(g, "U1", X(0.5) + 7, qy - 2, C.silkDim);

  drawText(g, motto, Math.round((cw - textWidth(motto)) / 2), Y(0.83), S);
  [[0.62, 0.06], [0.21, 0.3], [0.76, 0.52]].forEach(([u, v], i) => {
    const x = X(u), y = Y(v), arm = tick >= 0 && (tick + i * 7) % 21 < 3 ? 4 : 3;
    px(g, x, y, S);
    for (let k = 1; k <= arm; k++) for (const [a, b] of [[-k, 0], [k, 0], [0, -k], [0, k]]) px(g, x + a, y + b, S);
    if (arm > 3) for (const [a, b] of DIAG) px(g, x + a, y + b, S);
  });
}

export function contactView(sec, name) {
  let timer = 0;
  return {
    cls: "d-contact",
    stop() { clearInterval(timer); },
    mount(root, env) {
      clearInterval(timer);
      const { state: st, narrow, reduced } = env;
      const { card, email, resume } = sec;
      const C = CARD[+env.dark];
      const aw = env.w, ah = env.h - 46;
      const fw = narrow ? Math.min(aw * 0.94, ah / 1.586) : Math.min(aw * 0.97, ah * 1.586);
      const P = artPixel((narrow ? fw * 1.586 : fw) / 240);
      const front = createArt(fw, narrow ? fw * 1.586 : fw / 1.586, P);
      const bh = narrow ? fw * 1.586 : Math.min(ah, aw * 1.586 * 0.97);
      const back = createArt(bh / 1.586, bh, P);
      const v = viewRoot(root, "pv-contact", env, P, narrow);

      const stage = el("div", { class: "card-stage", style: { height: narrow ? "auto" : `${ah}px` } });
      const flipper = el("div", { class: "card-flip" });
      const [fFace, bFace] = [["front", front], ["back", back]].map(([side, a]) => {
        const f = el("div", { class: `card-face ${side}`, style: { width: a.canvas.style.width, height: a.canvas.style.height } });
        f.append(a.canvas);
        return f;
      });

      const cw = front.W - 2, ch = front.H - 2;
      const head = `
        <h2 id="detail-title" class="card-name detail-focus" tabindex="-1">${esc(name)}</h2>
        <p class="card-sub">${esc(card.subtitle)}</p>
        <p class="card-mail"><a href="mailto:${esc(email)}">${esc(email)}</a></p>`;
      const cv = `<a class="pad" href="${esc((window.SITE_BASE || "") + resume.href)}" download>${esc(resume.label)}</a>`;
      const box = narrow ? drawCardFrontTall(front, C, -1) : { x: Math.round(0.36 * cw), y: Math.round(0.3 * ch), w: Math.round(0.61 * cw), h: Math.round(0.64 * ch) };
      const info = place(el("div", { class: `card-info${narrow ? " tall" : ""}` }), front, box.x, box.y, box.w, box.h);
      if (narrow) {
        const bw = box.w * P;
        const rows = sec.links.map(({ label, href }) => {
          const u = new URL(href, location.href);
          return { label: label.toLowerCase(), href, addr: u.pathname.length > 1 ? u.pathname.replace(/\/$/, "") : u.host.replace(/^www\./, "") };
        });
        const sub = (lines) => silkFit([card.subtitle], bw, lines, 8, fw * 0.04), subPx = sub(1);
        vars(info, {
          name: fontPx(fw * 0.085, 11),
          sub: subPx >= 10 ? subPx : sub(2),
          mail: Math.max(13, fontPx(fw * 0.052, 11)),
          row: silkMax(8, fw * 0.05, (m, size) => rows.every((r) => m(r.label) + m(r.addr) + size * 1.2 <= bw - P * 7)),
          pad: C.pad, dim: C.silkDim, mask: C.mask,
        });
        info.innerHTML = `${head}
          <ul class="card-rows">${rows.map((r) => `<li>${link(r.href, `<span class="lbl">${esc(r.label)}</span><span class="lead" aria-hidden="true"></span><span class="addr">${esc(r.addr)}</span>`)}</li>`).join("")}</ul>
          <p class="card-cv">${cv}</p>`;
      } else {
        vars(info, { name: fontPx(fw * 0.062, 11), sub: fontPx(fw * 0.021, 8), mail: Math.max(12, fontPx(fw * 0.029, 11)) });
        info.innerHTML = `${head}
          <p class="card-links">${sec.links.map((l) => link(l.href, esc(l.label.toLowerCase()))).join('<span aria-hidden="true"> · </span>')}</p>
          <p class="card-links">${cv}</p>`;
      }
      fFace.append(info);
      bFace.append(el("p", { class: "visually-hidden" }, `Back of the card: a spaceplane drawn in silkscreen above the NFC antenna, and the words "${esc(card.motto)}".`));
      flipper.append(fFace, bFace);
      stage.append(flipper);
      const btn = el("button", { class: "px-btn flip-btn", type: "button" }, esc(card.flip));
      v.append(stage, btn);

      const draw = (tick) => {
        if (st.back) drawCardBack(back, C, tick, card.motto.toUpperCase());
        else (narrow ? drawCardFrontTall : drawCardFront)(front, C, tick % 22);
      };
      const flip = faces(flipper, btn, fFace, bFace, reduced, st, "back", () => draw(-1));
      btn.onclick = flip;
      flipper.onclick = (e) => { if (!e.target.closest("a")) flip(); };
      let tick = 0;
      if (!reduced) timer = setInterval(() => draw(++tick), 150);
    },
  };
}

const ORGS = {
  michigan: {
    band: "#00274C", fit: [0.5, 0.74], vb: [0, 0, 100, 72],
    paths: [["M0 0H34L50 26L66 0H100V16H92V56H100V72H62V56H68V36L50 62L32 36V56H38V72H0V56H8V16H0Z", "#FFCB05"]],
  },
  xai: {
    band: "#0E0E10", fit: [0.5, 0.8], vb: [2, 1, 20, 22],
    paths: [["M6.469 8.776L16.512 23h-4.464L2.005 8.776H6.47zm-.004 7.9l2.233 3.164L6.467 23H2l4.465-6.324zM22 2.582V23h-3.659V7.764L22 2.582zM22 1l-9.952 14.095-2.233-3.163L17.533 1H22z"]],
  },
  mitll: {
    band: "#00305C", fit: [0.5, 0.74], vb: [0, 0.351, 52.993, 52.221], rule: "evenodd",
    paths: [
      ["M0 0.351L12.42 0.351L9.105 5.606L9.105 47.064L36.089 47.064L42.384 42.563L37.084 52.572L0 52.572L3.142 47.064L3.142 5.606L0 0.351ZM52.993 52.572L40.573 52.572L43.889 47.315L43.889 5.859L16.902 5.859L10.609 10.361L15.907 0.351L52.993 0.351L49.85 5.859L49.85 47.315L52.993 52.572Z"],
      ["M33.578,11.807C34.525,12.412 35.368,13.162 36.101,14.047C36.242,13.788 36.338,13.572 36.438,13.354C36.506,13.203 36.573,13.054 36.653,12.891C36.963,12.282 37.052,11.764 36.894,11.503C36.737,11.242 36.286,11.201 36.032,11.201C35.866,11.201 35.686,11.216 35.493,11.246C34.936,11.338 34.294,11.525 33.578,11.807ZM16.944,11.201C16.69,11.201 16.237,11.242 16.078,11.505C15.922,11.766 16.011,12.282 16.316,12.889C16.397,13.052 16.464,13.203 16.534,13.352C16.634,13.576 16.734,13.792 16.879,14.061C17.61,13.191 18.458,12.449 19.415,11.839C18.665,11.532 18.017,11.334 17.479,11.246C17.29,11.216 17.11,11.201 16.944,11.201ZM22.514,11.852C23.81,12.559 25.195,13.421 26.491,14.326C27.862,13.354 29.204,12.504 30.45,11.819C28.067,11.077 24.965,11.057 22.514,11.852ZM27.625,15.164C29.037,16.277 30.653,17.798 32.091,19.369C32.936,18.405 33.607,17.598 34.13,16.917C34.656,16.232 35.052,15.688 35.355,15.246C34.46,14.069 33.357,13.14 32.072,12.481C30.716,13.152 29.199,14.069 27.625,15.164ZM17.623,15.254C17.926,15.696 18.32,16.236 18.844,16.917C19.372,17.606 20.051,18.422 20.908,19.402C22.352,17.808 23.966,16.275 25.361,15.17C23.874,14.155 22.302,13.217 20.91,12.522C19.614,13.193 18.51,14.108 17.623,15.254ZM32.982,20.374C34.032,21.598 35.241,23.167 36.114,24.761C36.938,22.366 37.601,18.998 36.141,16.436C35.877,16.807 35.559,17.239 35.171,17.745C34.61,18.473 33.893,19.337 32.984,20.37L32.986,20.372L32.982,20.374ZM16.833,16.438C15.296,19.133 16.165,22.696 16.927,24.792C17.787,23.202 18.985,21.634 20.022,20.411L20.02,20.407C19.099,19.357 18.37,18.483 17.805,17.745C17.417,17.241 17.099,16.809 16.833,16.438ZM21.797,20.403C23.006,21.748 24.261,23.088 25.266,24.162C25.737,24.663 26.151,25.108 26.483,25.467L26.489,25.46L26.495,25.467C26.826,25.106 27.243,24.659 27.715,24.156C28.726,23.077 29.989,21.722 31.204,20.37C29.675,18.691 27.937,17.07 26.495,15.977C25.062,17.068 23.33,18.701 21.797,20.403ZM27.386,26.463C27.717,26.824 28.148,27.285 28.641,27.811C29.617,28.854 30.838,30.157 32.022,31.474C33.63,29.558 34.834,27.794 35.461,26.427C34.834,24.977 33.677,23.245 32.09,21.377C30.898,22.702 29.661,24.023 28.672,25.081C28.165,25.623 27.725,26.094 27.386,26.463ZM17.608,26.412C18.379,28.01 19.521,29.739 20.944,31.48C22.134,30.161 23.359,28.852 24.34,27.805C24.832,27.281 25.26,26.822 25.592,26.463C25.253,26.096 24.813,25.626 24.31,25.087C23.326,24.036 22.101,22.731 20.917,21.414C19.376,23.249 18.221,24.994 17.608,26.412ZM16.985,28.082C15.733,31.778 15.697,34.403 16.834,36.484C17.099,36.113 17.417,35.683 17.803,35.178C18.375,34.434 19.112,33.553 20.047,32.489L20.046,32.489L20.049,32.485C18.815,30.991 17.778,29.497 16.985,28.082ZM32.917,32.479C33.856,33.547 34.595,34.432 35.169,35.178C35.559,35.685 35.877,36.117 36.141,36.488C37.291,34.472 37.27,31.653 36.082,28.094C35.333,29.399 34.249,30.897 32.917,32.475L32.919,32.479L32.917,32.479ZM21.814,32.505C23.32,34.216 25.015,35.828 26.491,36.949C27.839,35.916 29.555,34.271 31.145,32.489C29.935,31.142 28.684,29.806 27.685,28.738C27.226,28.247 26.821,27.813 26.497,27.46L26.489,27.47L26.481,27.46C26.157,27.811 25.754,28.243 25.297,28.732C24.292,29.806 23.029,31.152 21.814,32.505ZM17.612,37.687C18.48,38.827 19.579,39.744 20.892,40.415C22.287,39.719 23.866,38.778 25.357,37.758C23.932,36.629 22.346,35.112 20.923,33.506C20.059,34.491 19.374,35.314 18.842,36.007C18.314,36.696 17.916,37.243 17.612,37.687ZM27.619,37.76C29.201,38.859 30.722,39.777 32.07,40.445C33.357,39.787 34.46,38.859 35.355,37.679C35.052,37.235 34.656,36.692 34.13,36.007C33.594,35.31 32.905,34.481 32.034,33.49C30.529,35.17 28.954,36.694 27.619,37.76ZM22.506,41.081C24.956,41.864 28.063,41.848 30.448,41.106C29.206,40.423 27.864,39.573 26.489,38.6C25.189,39.511 23.804,40.37 22.506,41.081ZM16.867,38.886C16.728,39.145 16.632,39.359 16.534,39.577C16.466,39.726 16.397,39.876 16.318,40.039C16.011,40.645 15.922,41.159 16.078,41.419C16.237,41.682 16.69,41.723 16.944,41.723C17.11,41.723 17.29,41.707 17.483,41.676C18.011,41.591 18.651,41.399 19.39,41.099C18.429,40.49 17.587,39.752 16.867,38.886ZM33.578,41.12C34.294,41.401 34.936,41.587 35.495,41.676C35.686,41.707 35.866,41.723 36.032,41.723C36.286,41.723 36.737,41.682 36.895,41.42C37.052,41.161 36.961,40.647 36.656,40.044C36.573,39.876 36.506,39.726 36.438,39.575C36.338,39.355 36.242,39.14 36.101,38.878C35.368,39.764 34.525,40.514 33.578,41.12ZM36.032,43.065C35.804,43.065 35.557,43.046 35.291,43.003C34.373,42.857 33.291,42.496 32.068,41.929C30.437,42.649 28.562,43.01 26.489,43.01C24.443,43.01 22.564,42.639 20.896,41.901C19.631,42.496 18.551,42.865 17.687,43.003C16.345,43.213 15.407,42.881 14.95,42.117C14.663,41.634 14.46,40.777 15.141,39.43L15.334,39.016C15.49,38.668 15.664,38.286 16.015,37.71C15.909,37.54 15.807,37.367 15.71,37.19C14.216,34.507 14.356,31.188 16.167,26.451C15.357,24.608 13.506,19.528 15.716,15.721C15.812,15.553 15.915,15.388 16.021,15.223C15.668,14.646 15.492,14.263 15.336,13.915L15.139,13.497C14.46,12.147 14.663,11.287 14.952,10.804C15.409,10.043 16.347,9.705 17.685,9.921C18.557,10.062 19.641,10.435 20.912,11.034C22.578,10.29 24.452,9.913 26.489,9.913C28.56,9.913 30.437,10.276 32.068,10.997C33.289,10.431 34.371,10.07 35.287,9.921C36.633,9.711 37.565,10.041 38.022,10.804C38.311,11.287 38.514,12.147 37.829,13.501L37.636,13.915C37.48,14.261 37.306,14.644 36.955,15.219C37.059,15.384 37.164,15.553 37.26,15.721C39.293,19.235 37.96,23.846 36.894,26.445C38.647,30.993 38.766,34.603 37.26,37.202C37.164,37.373 37.059,37.54 36.955,37.705C37.306,38.284 37.482,38.668 37.638,39.016L37.833,39.436C38.514,40.777 38.311,41.636 38.022,42.119C37.657,42.73 36.95,43.065 36.032,43.065L36.032,43.065Z"],
    ],
  },
  spacex: {
    band: "#0F1114", fit: [0.88, 0.7], vb: [394.847, 1264.878, 2478.014, 305.642],
    paths: [
      ["M972.503 1377.719H763.261l-7.474 5.979v186.075h57.542v-70.246l5.23-5.23h153.942c38.858 0 56.794-10.461 56.794-37.363v-42.596c.002-26.157-17.934-36.619-56.792-36.619m0 68.75c0 12.703-8.221 14.945-26.903 14.945H819.308l-5.979-5.23v-39.606l5.23-5.231h127.039c17.936 0 26.902 2.242 26.902 14.945l.003 20.177zM1135.412 1412.841l50.068 73.234-2.989 6.726h-110.599l-28.397 35.123h164.403l11.957 6.725 25.408 35.123h66.509l-145.721-194.295M1795.268 1532.407v-52.309l5.979-5.232h111.347v-32.881h-176.362v127.787h260.058v-32.881h-194.296M1736.232 1377.719h262.299v35.87h-262.299zM1444.043 1412.094h211.482c-2.989-26.902-20.177-34.375-62.025-34.375h-151.699c-47.826 0-62.772 8.968-62.772 45.584v101.631c0 35.871 14.946 45.586 62.772 45.586H1593.5c42.596 0 59.036-8.221 60.531-35.871h-209.988l-5.979-5.979v-112.092M613.803 1452.448H460.609l-4.484-5.23v-32.881l4.484-3.736h206.999l2.989-6.726c-6.726-17.936-25.408-26.902-59.036-26.902H467.334c-47.826 0-62.772 8.967-62.772 45.583v21.672c0 35.871 14.946 45.586 62.772 45.586h153.195l4.483 4.482v34.375l-3.736 5.232H400.078s-5.23 2.988-5.23 3.736c3.736 25.408 20.924 32.133 62.024 32.133h156.932c47.826 0 63.52-8.967 63.52-45.584v-26.156c-.001-35.869-15.694-45.584-63.521-45.584M2163.682 1376.972h-86.686l-4.483 8.967 95.652 70.246c17.936-10.463 38.112-20.924 59.036-31.387M2241.4 1508.495l84.444 61.277h86.686l3.736-8.221-125.545-91.916c-16.44 12.703-33.627 25.408-49.321 38.86"],
      ["M2150.978 1569.772h-78.465l-6.727-10.463c53.059-51.562 290.696-271.265 807.074-294.431.001 0-432.681 14.945-721.882 304.894", "#A7A9AC"],
    ],
  },
  kitware: {
    band: "#FFFFFF", fit: [0.9, 0.7], vb: [68.8, 49.5, 656.9, 144],
    paths: [
      ["M104.6 52.1L68.8 92.6L77.5 102.7L124.5 49.5H110.4C108.2 49.5 106.1 50.4 104.6 52.1ZM132.1 52.1L82.4 108.3L91.1 118.4L152 49.5H137.9C135.7 49.5 133.5 50.4 132.1 52.1ZM179.4 49.5H165.4C163.2 49.5 161 50.5 159.5 52.1L95.9 124.1L153.3 190.8C154.8 192.5 156.9 193.5 159.2 193.5H173L113.3 124.2L179.4 49.5Z", "#3EAE2B"],
      ["M118.7 193.5L68.8 135.6V155.8L99 190.8C100.5 192.5 102.6 193.5 104.9 193.5H118.7ZM145.9 193.5L68.8 104V124.2L126.2 190.8C127.7 192.5 129.8 193.5 132.1 193.5H145.9ZM203.8 60H216.9V182.8H203.8V60ZM256.9 96H273.6L237.6 137L277.2 182.7H260.5L220.9 137L256.9 96ZM294 57.7C298.7 57.7 302.5 61.7 302.5 66.3C302.5 71 298.7 74.8 294 74.8C289.1 74.8 285.4 71 285.4 66.3C285.4 61.5 289.2 57.7 294 57.7ZM287.4 96H300.5V182.8H287.4V96ZM320.4 72.6H333.5V96H368.2V108.4H333.5V152.3C333.5 167.2 340.2 171.7 350.2 171.7C357.4 171.7 365 169.9 370 167.6L372 180C366.2 182.5 358.3 184.1 350.2 184.1C332.7 184.1 320.3 176 320.3 152.2V72.6H320.4ZM414.9 165L438.5 96H451.8L475.4 164.9L498.9 96H512.4L482.2 182.8H468.7L445.1 116.4L421.5 182.8H408L377.8 96H391.3L414.9 165ZM583.5 179.2C575.4 182.1 562.6 184.2 550.6 184.2C529.7 184.2 515.9 177.2 515.9 157.6C515.9 138.2 529.8 130.8 553.3 130.8H570.4V122.3C570.4 110.4 562.1 106.6 548.4 106.6C538.3 106.6 530 108.4 524.6 110.4L522.6 98.3C529.6 96.3 538.4 94.5 548.9 94.5C568.7 94.5 583.5 101.7 583.5 123.3V179.2ZM570.4 141.2H553.5C537.5 141.2 529 145.2 529 157.4C529 169.6 537.5 172.9 550.2 172.9C556.5 172.9 564.8 172.2 570.4 170.4V141.2ZM603.6 99.6C609.4 96.9 620.2 94.7 630.8 94.7C637.6 94.7 643.4 95.4 648.1 96.9L645.6 109.1C642.9 108 637.5 107.1 631.2 107.1C623.8 107.1 619.9 108 616.8 109.4V182.7H603.7V99.6H603.6ZM724.3 144.6H665V145.3C665 163.7 675.6 171.8 693.6 171.8C703.7 171.8 714.3 169.3 720.8 165.9L722.8 178.3C714.3 182.1 704.1 184.2 693.5 184.2C665.8 184.2 651.7 170.3 651.7 139.6C651.7 114.6 660.9 94.6 689.3 94.6C712.2 94.6 725.7 107.4 725.7 132.6C725.7 136.2 725.3 140.8 724.3 144.6ZM665 133.5H713.1V132.4C713.1 113.9 703.7 106.3 689 106.3C674.4 106.3 665.1 113.7 665.1 132.4V133.5H665Z", "#0068C7"],
    ],
  },
  mitre: {
    band: "#0B2D52", fit: [0.8, 0.62], vb: [8.504, 70.835, 175.748, 51.087], rule: "evenodd",
    paths: [
      ["M8.504 121.922l9.17-51.087h9.606l12.008 34.495 12.007-34.495h9.606l9.17 51.087h-9.17l-6.113-34.058-11.789 34.058h-7.423L23.787 87.864l-6.113 34.058h-9.17zM80.987 121.922V70.835h-9.388v51.087h9.388zM83.825 70.835v8.951h11.789v42.136h9.388V79.786h11.789v-8.951H83.825zM157.18 70.835v51.087h27.072v-8.951h-17.684v-13.1h17.684v-8.514h-17.684V79.786h17.684v-8.951H157.18z"],
      ["M140.043 70.906c8.1 0 14.666 6.566 14.666 14.666 0 7.771-6.045 13.126-13.689 13.546l16.16 21.932V70.835h27.072v8.951h-17.684v11.571h17.684v8.514h-17.684v13.1h17.684v8.951h-37.988l-14.846-20.74v-9.744h8.625a5.867 5.867 0 0 0 0-11.733h-11.244v42.217h-9.389V70.835l20.633.071z"],
    ],
  },
};

function badgeLogo(art, C, org, x, y, w, h) {
  const dev = Math.round(art.P * dpr());
  let n = 1;
  for (let d = 1; d <= dev; d++) if (dev % d === 0 && Math.abs(d - dev / 3) < Math.abs(n - dev / 3)) n = d;
  const k = dev / n;
  const c = el("canvas", { class: "art badge-logo", "aria-hidden": "true" });
  c.width = w * k;
  c.height = h * k;
  const g = c.getContext("2d");
  const [vx, vy, vw, vh] = org.vb;
  const s = Math.min((c.width * org.fit[0]) / vw, (c.height * org.fit[1]) / vh);
  g.translate(Math.round((c.width - vw * s) / 2), Math.round((c.height - vh * s) / 2));
  g.scale(s, s);
  g.translate(-vx, -vy);
  for (const [d, col = "#F4F4F2"] of org.paths) {
    g.fillStyle = C.t(col);
    g.fill(new Path2D(d), org.rule);
  }
  const img = g.getImageData(0, 0, c.width, c.height);
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = img.data[i] >= 120 ? 255 : 0;
  g.putImageData(img, 0, 0);
  return place(c, art, x, y, w, h);
}

const BADGE_W = 64, BADGE_H = 96;

function drawBadge({ g }, C, org, guyImg, seed) {
  const paper = org ? C.plastic : C.paper;
  roundRect(g, 2, 2, 62, 94, 4, C.shadow);
  roundRect(g, 0, 0, 62, 94, 4, C.line);
  roundRect(g, 1, 1, 60, 92, 3, paper);
  rect(g, 2, 92, 58, 1, shade(paper, -0.12));
  if (!org) {
    for (let y = 15; y < 90; y += 6) rect(g, 3, y, 56, 1, C.rule);
    return rect(g, 9, 8, 1, 83, C.margin);
  }
  rect(g, 1, 9, 60, 20, C.t(org.band));
  rect(g, 5, 33, 22, 24, C.photo);
  if (guyImg) {
    g.imageSmoothingEnabled = false;
    g.globalAlpha = C.dark ? 0.8 : 1;
    g.drawImage(guyImg, 0, 0, 22, 17, 5, 40, 22, 17);
    g.globalAlpha = 1;
  }
  outline(g, 4, 32, 27, 57, C.line);
  const r = rng(seed);
  for (let x = 6; x < 55;) {
    const w = r() < 0.35 ? 2 : 1;
    rect(g, x, 79, w, 8, C.line);
    x += w + 1 + (r() < 0.3 ? 1 : 0);
  }
}

export function workView(sec) {
  return {
    cls: "d-work",
    mount(root, env) {
      const st = env.state;
      st.flipped ??= {};
      const { dark } = env, items = sec.items;
      const t = tone(dark), tp = tone(dark, 0.3);
      const C = {
        dark, t,
        line: t("#2B2620"), shadow: dark ? "rgba(0,0,0,0.45)" : "rgba(70,45,25,0.25)",
        plastic: tp("#F7F4EC"), paper: tp("#FBF7EA"), photo: t("#BCD2E4"),
        rule: tp("#C6D5E8"), margin: tp("#E3A49E"), pin: t("#C8402F"), pinHi: t("#EE8A72"),
      };
      const n = items.length, d = dpr();
      const devP = (r) => {
        const cols = Math.ceil(n / r), span = 1.5 * r + 0.16 * (r - 1);
        let p = Math.round((Math.min((env.w * 0.81) / cols, (env.h * 0.86) / span) / BADGE_W) * d);
        while (p > 1 && (cols * BADGE_W * p * 1.05 > env.w * d || span * BADGE_W * p > env.h * d)) p--;
        return p;
      };
      const tablet = env.narrow && env.w >= 600;
      let rows = 1;
      if (!env.narrow || tablet) for (const r of [2, 3]) if (r <= n && devP(r) > devP(rows)) rows = r;
      const cssP = devP(rows) / d;
      const narrow = env.narrow ? !(tablet && cssP >= 2.5) : cssP < 2;
      const P = narrow ? artPixel(Math.min(env.w * 0.74, Math.max(300, env.h * 0.4), env.narrow ? Infinity : (env.h * 0.92) / 1.5) / BADGE_W) : cssP;
      const bwCss = BADGE_W * P, bhCss = BADGE_H * P;
      const v = viewRoot(root, "pv-work", env, P, narrow, P * 4.5);
      vars(v, {
        note: fontPx(Math.max(12, narrow ? P * 2.4 : Math.min(19, env.w / 56) * 0.55), 8),
        "silk-s": fontPx(P * 2.6, 8),
        name: fontPx(P * 4.5, 11, Math.floor),
        org: silkFit(items.map((w) => w.org), 54 * P, 2, fontPx(P * 2.6, 8), P * 5.6),
      });
      const row = el("div", { class: "badge-row" });
      v.append(el("h2", { id: "detail-title", class: "visually-hidden detail-focus", tabindex: "-1" }, esc(sec.title)), row);
      const cols = Math.ceil(n / rows), rowGap = 10 * P;
      const top = narrow ? 0 : Math.max(0, (env.h - rows * bhCss - (rows - 1) * rowGap) / 2 - 8);
      const a = env.avoid;
      const lead = a.w && top < a.y + a.h ? a.x + a.w + 3 * P : 0;
      const snapP = (x) => Math.floor(x / P) * P;
      let gap = narrow ? 0 : snapP(Math.min((env.w - cols * bwCss) / (cols + 1), bwCss * 0.4));
      const left = snapP(Math.max((env.w - cols * bwCss - (cols - 1) * gap) / 2, lead));
      if (left + cols * bwCss + (cols - 1) * gap > env.w) gap = snapP(Math.max(0, (env.w - left - cols * bwCss) / cols));

      items.forEach((w, i) => {
        const org = ORGS[w.badge];
        const unit = el("div", { class: "badge-unit" });
        const pin = createArt(10 * P, 10 * P, P), pg = pin.g;
        disc(pg, 5, 6, 3, C.shadow);
        disc(pg, 4, 4, 3, shade(C.pin, -0.35));
        disc(pg, 4, 3, 3, C.pin);
        rect(pg, 2, 2, 2, 1, C.pinHi);
        px(pg, 2, 3, C.pinHi);
        pin.canvas.classList.add("pin");
        Object.assign(pin.canvas.style, { left: `${(BADGE_W / 2 - 5) * P}px`, top: `${2 * P}px` });
        const btn = el("button", { class: "badge", type: "button", "aria-pressed": "false", "aria-label": `${w.org} ID card: flip`, style: { width: `${bwCss}px`, height: `${bhCss}px` } });
        const front = el("span", { class: "face front" });
        const back = el("span", { class: "face back" });
        const fa = createArt(bwCss, bhCss, P), ba = createArt(bwCss, bhCss, P);
        drawBadge(fa, C, org, env.guyImg, 17 + i * 31);
        drawBadge(ba, C);
        front.append(
          fa.canvas,
          badgeLogo(fa, C, org, 1, 9, BADGE_W - 4, 20),
          place(el("span", { class: "who" }, `<b>${esc(env.name)}</b><i>${esc(w.role)}</i>`), fa, 30, 33, 30, 24),
          place(el("span", { class: "org" }, esc(w.org)), fa, 5, 61, 54, 14),
        );
        const pts = w.points.map((p) => `<li>${esc(p)}</li>`).join("");
        back.append(ba.canvas, place(el("span", { class: "notes" }, `<b>${esc(w.org)}</b><i>${esc(w.role)}${w.dates ? ` · ${esc(w.dates)}` : ""}</i><ul>${pts}</ul>`), ba, 11, 9, 46, 80));
        btn.append(front, back);
        unit.append(btn, pin.canvas);
        if (!narrow) {
          const r = Math.floor(i / cols), c = i % cols, inRow = Math.min(cols, n - r * cols);
          const x = left + snapP((c + (cols - inRow) / 2) * (bwCss + gap));
          Object.assign(unit.style, { position: "absolute", left: `${x}px`, top: `${snapP(top) + r * (bhCss + rowGap)}px`, width: `${bwCss}px` });
        }
        row.append(unit);
        btn.onclick = faces(btn, btn, front, back, env.reduced, st.flipped, w.id);
      });
      if (narrow) fadeOnScroll(row);
      const hint = sec.hint || "click a card to flip it";
      v.append(el("p", { class: "px-note" }, esc(env.touch ? hint.replace(/^click/, "tap") : hint)));
    },
  };
}

const SPINES = ["#7A2E2A", "#2F4A6B", "#3E6B4A", "#C9A54B", "#5B3F6E", "#B8643B", "#2E5B5B", "#8A8F98", "#E3D7BF", "#4A3A2E", "#9C3B4E", "#41597A"];

const PLANT = [
  "....g.g....",
  "..g.gGg.g..",
  ".gGg.G.gGg.",
  "..gGgGgGg..",
  "g..gGGGg..g",
  "Gg..gGg..gG",
  ".GgggGgggG.",
  "..ggGGGgg..",
];

function drawSpine(g, x, y, w, h, color, r, t) {
  const c = t(color);
  rect(g, x, y, w, h, c);
  rect(g, x, y, 1, h, shade(c, 0.18));
  rect(g, x + w - 1, y, 1, h, shade(c, -0.32));
  rect(g, x, y, w, 1, shade(c, -0.15));
  if (w < 3) return;
  const band = r() < 0.4 ? t("#D8B65A") : shade(c, -0.3);
  if (r() < 0.75) { rect(g, x + 1, y + 3, w - 2, 1, band); rect(g, x + 1, y + h - 4, w - 2, 1, band); }
  if (w >= 5 && r() < 0.6) rect(g, x + Math.floor(w / 2), y + 6, 1, Math.max(2, Math.floor(h * 0.32)), shade(c, 0.45));
}

function drawShelf(g, s, n, t) {
  const frame = t("#8B5A34"), hi = t("#A9713F"), lo = t("#5C3A21"), dark = t("#2A1D14");
  rect(g, s.x, s.y, s.w, s.h, frame);
  outline(g, s.x, s.y, s.x + s.w - 1, s.y + s.h - 1, lo);
  rect(g, s.x + 1, s.y + 1, s.w - 2, 1, hi);
  rect(g, s.x + 1, s.y + 3, s.w - 2, 1, lo);
  rect(g, s.x + 1, s.y + 1, 1, s.h - 2, hi);
  const x = s.x + 4, y = s.y + 5, w = s.w - 8, h = s.h - 10;
  rect(g, x, y, w, h, t("#3E2C20"));
  for (let i = x + 11; i < x + w; i += 12) rect(g, i, y, 1, h, t("#33241A"));
  speckle(g, x, y, w, h, t("#47332A"), 0.05, 5);
  rect(g, x, y, 1, h, dark);
  rect(g, x + w, y, 1, h, hi);
  const rowH = Math.floor((h - (n - 1) * 3) / n);
  return Array.from({ length: n }, (_, i) => {
    const top = y + i * (rowH + 3);
    rect(g, x, top, w, 1, dark);
    const yb = i === n - 1 ? y + h : top + rowH;
    if (i < n - 1) {
      rect(g, x, yb, w, 3, frame);
      rect(g, x, yb, w, 1, hi);
      rect(g, x, yb + 2, w, 1, lo);
    }
    return { x0: x + 1, x1: x + w - 1, yb, h: yb - top };
  });
}

function drawDecor(g, kind, x, yb, rowH, t) {
  if (kind === "plant") {
    blit(g, PLANT, x, yb - 15, { g: t("#3E6B3A"), G: t("#6E9E52") });
    rect(g, x + 1, yb - 8, 9, 2, t("#C9764A"));
    rect(g, x + 2, yb - 6, 7, 6, t("#B5603A"));
    rect(g, x + 7, yb - 6, 1, 6, t("#8E4428"));
  } else if (kind === "rocket") {
    const h = Math.min(rowH - 3, 18), top = yb - h, grey = t("#7D838A"), red = t("#C0452F");
    rect(g, x, yb - 1, 7, 1, grey);
    rect(g, x + 3, yb - 3, 1, 2, grey);
    rect(g, x + 2, top + 3, 3, h - 7, t("#EDEAE2"));
    rect(g, x + 4, top + 3, 1, h - 7, t("#C8C3B6"));
    px(g, x + 3, top, red); rect(g, x + 2, top + 1, 3, 2, red);
    px(g, x + 3, top + 5, t("#4E7FB0"));
    rect(g, x + 1, yb - 7, 1, 3, red); rect(g, x + 5, yb - 7, 1, 3, red);
  } else {
    [[0, 20, "#2F4A6B"], [2, 17, "#B8643B"], [1, 19, "#3E6B4A"]].forEach(([dx, w, c], i) => {
      const y = yb - 3 * (i + 1);
      rect(g, x + dx, y, w, 3, t(c));
      rect(g, x + dx, y, w, 1, shade(t(c), 0.2));
      rect(g, x + dx + w - 3, y, 1, 3, t("#E8DFC8"));
    });
  }
}

export function readingView(sec) {
  return {
    cls: "d-reading",
    mount(root, env) {
      const { narrow, dark } = env;
      const t = tone(dark);
      const art = canvasView(root, "pv-reading", env, narrow ? 150 : 240);
      const { g, W, H, P, v } = art;

      const shelfPast = sec.past.slice(0, narrow ? 10 : 20);
      const books = [sec.goal, ...shelfPast];
      let shelf, card;
      if (narrow) {
        const sh = Math.round(H * 0.56);
        shelf = { x: 0, y: 0, w: W, h: sh };
        card = { x: 4, y: sh + 7, w: W - 8, h: H - sh - 10 };
      } else {
        const sw = Math.round(W * 0.63);
        shelf = { x: 1, y: 1, w: sw, h: H - 2 };
        card = { x: sw + 9, y: 9, w: W - sw - 14, h: H - 22 };
      }
      const rows = drawShelf(g, shelf, narrow ? 2 : 3, t);
      const r = rng(41);
      const realW = Math.max(9, Math.min(14, Math.ceil((v.size.silk * 1.8) / P)));
      const goal = { w: Math.min(24, Math.round(rows[0].h * 0.62)), i: 0 };
      const reals = shelfPast.map((b, i) => ({ w: realW, i: i + 1 }));
      const plant = { type: "plant", w: 11 }, rocket = { type: "rocket", w: 7 };
      const mid = Math.ceil(reals.length / 2);
      const plans = narrow
        ? [[goal, plant], [...reals, rocket]]
        : [[goal, plant], reals.slice(0, mid), reals.slice(mid)];

      const buttons = [];
      const addBook = ({ w, i }, x, row) => {
        const b = books[i];
        const h = i ? row.h - 2 : Math.min(row.h - 2, Math.round(w * 1.4));
        const a = createArt(w * P, h * P, P), { W, H } = a, ag = a.g;
        if (i) {
          drawSpine(ag, 0, 0, W, H, SPINES[((i - 1) * 5 + 1) % SPINES.length], rng(90 + i), t);
          rect(ag, 1, 4, W - 2, 1, t("#D8B65A"));
          rect(ag, 1, H - 5, W - 2, 1, t("#D8B65A"));
        } else {
          const c = t("#2F4A3A");
          rect(ag, 0, 0, W, H, shade(c, -0.4));
          rect(ag, 1, 0, W - 1, H - 1, c);
          rect(ag, 1, 0, 2, H - 1, shade(c, -0.25));
          rect(ag, 5, 4, W - 8, Math.round(H * 0.38), t("#EFE6CF"));
          drawText(ag, "?", Math.round(5 + (W - 8 - 3) / 2), 4 + Math.round(H * 0.19) - 2, c);
          rect(ag, W - 6, 0, 1, H - 1, shade(c, 0.12));
          rect(ag, W - 9, H - 4, 1, 4, t("#B5403A"));
        }
        const btn = el("button", { class: `book ${i ? "real" : "goal"}`, type: "button", "aria-pressed": "false" });
        btn.style.setProperty("--bw", `${w * P}px`);
        btn.append(a.canvas);
        if (i) btn.append(el("span", { class: "spine-title", "aria-hidden": "true" }, esc(b.title)));
        btn.setAttribute("aria-label", `${b.title}${b.author ? `, ${b.author}` : ""}`);
        v.append(place(btn, art, x, row.yb - h, w, h));
        buttons[i] = btn;
      };
      const filler = (x, x1, row) => {
        while (x1 - x >= 4) {
          let w = 3 + Math.floor(r() * 4);
          if (x1 - x - w < 3) w = x1 - x;
          w = Math.min(w, 8);
          const h = row.h - 2 - Math.floor(r() * row.h * 0.28);
          drawSpine(g, x, row.yb - h, w, h, SPINES[Math.floor(r() * SPINES.length)], r, t);
          x += w + (r() < 0.12 ? 1 : 0);
        }
      };
      rows.forEach((row, ri) => {
        const items = plans[ri], slot = (row.x1 - row.x0) / items.length;
        let cursor = row.x0;
        items.forEach((item, k) => {
          let x = Math.round(row.x0 + slot * (k + 0.5) - item.w / 2 + (r() - 0.5) * slot * 0.3);
          x = Math.max(cursor + (k ? 4 : 0), Math.min(row.x1 - item.w, x));
          filler(cursor, x, row);
          if (item.type) drawDecor(g, item.type, x, row.yb, row.h, t);
          else addBook(item, x, row);
          cursor = x + item.w;
        });
        filler(cursor, row.x1, row);
      });

      const paper = tone(dark, 0.3)("#F4EEDC");
      rect(g, card.x + 1, card.y + 1, card.w, card.h, dark ? "rgba(0,0,0,0.4)" : "rgba(70,45,25,0.18)");
      rect(g, card.x, card.y, card.w, card.h, paper);
      rect(g, card.x, card.y + card.h - 1, card.w, 1, shade(paper, -0.12));
      for (const tx of [card.x + 5, card.x + card.w - 17]) {
        rect(g, tx, card.y - 2, 12, 5, dark ? "rgba(150,140,110,0.7)" : "rgba(232,216,165,0.85)");
        for (let j = 0; j < 5; j += 2) { g.clearRect(tx, card.y - 2 + j, 1, 1); g.clearRect(tx + 11, card.y - 1 + j, 1, 1); }
      }

      const info = place(el("div", { class: "note-card" }, `<h2 id="detail-title" class="detail-focus" tabindex="-1">${esc(sec.title)}</h2><div class="sel" aria-live="polite"></div>`), art, card.x + 6, card.y + 6, card.w - 12, card.h - 10);
      art.canvas.after(info);
      const selEl = info.querySelector(".sel");
      picker(buttons, env.state, "aria-pressed", true, (i) => {
        const b = books[i];
        selEl.innerHTML = `<p class="kicker">${i ? "read" : "up next"}</p><h3>${esc(b.title)}</h3>${b.author ? `<p class="by">${esc(b.author)}</p>` : ""}${b.note ? `<p>${esc(b.note)}</p>` : ""}`;
      });
    },
  };
}

function drawPencil(g, x, y, len, t) {
  const parts = [[4, "#E59A9A", "#F2BDBD", "#B86C6C"], [2, "#B9BEC4", "#E2E5E8", "#868C93"], [len - 12, "#E8B634", "#F6D86A", "#B5851F"], [4, "#E6C8A0", "#F1DDBE", "#B89A72"], [2, "#3B3B3B", "#5A5A5A", "#222222"]];
  let k = 0;
  for (const [n, base, light, dark] of parts) {
    for (let i = 0; i < n; i++, k++) {
      const cx = x + k, cy = y - Math.floor(k / 2), tip = k >= len - 2;
      px(g, cx, cy - 1, t(light));
      if (!tip || k === len - 2) px(g, cx, cy, t(base));
      if (!tip) px(g, cx, cy + 1, t(dark));
    }
  }
}

export function writingView(sec) {
  let ro = null;
  return {
    cls: "d-writing",
    stop() { ro?.disconnect(); ro = null; },
    mount(root, env) {
      ro?.disconnect();
      const st = env.state;
      const { narrow, dark } = env;
      const t = tone(dark), tp = tone(dark, 0.3);
      const art = canvasView(root, "pv-writing", env, narrow ? 150 : 240, narrow);
      const { g, W, H, P, v } = art;
      vars(v, { hp: fontPx(v.size.fs * 1.3, 16) });

      const ink = tp("#3D5A8A"), pap = tp("#F5EEDF"), gut = tp("#ECE3D1"), gut2 = tp("#DFD3BC"), rib = t("#B5463F");
      const cw = W - 6, ch = H - 8, pw = Math.floor((cw - 14) / 2);
      const [L, R] = narrow ? [{ x: 5, y: 5, w: cw - 6, h: ch - 7 }] : [0, 1].map((i) => ({ x: 5 + i * (pw + 8), y: 5, w: pw, h: ch - 7 }));
      const lt = { x: L.x + (R ? 7 : 10), y: L.y + 5, w: L.w - (R ? 14 : 13), h: L.h - 12 }, rt = R && { x: R.x + 9, y: R.y + 5, w: R.w - 18, h: R.h - 19 };
      const x0 = L.x, x1 = (R || L).x + (R || L).w, y0 = L.y, h = L.h, gc = R ? Math.round((L.x + L.w + R.x) / 2) : x0;
      rect(g, 4, 5, cw, ch, dark ? "rgba(0,0,0,0.4)" : "rgba(70,45,25,0.22)");
      roundRect(g, 2, 2, cw, ch, 3, t("#2F2B28"));
      rect(g, 5, 3, cw - 6, 1, t("#46413C"));
      rect(g, x0 + 1, y0 + h, x1 - x0 - 2, 1, tp("#E2D6BF"));
      rect(g, x0 + 2, y0 + h + 1, x1 - x0 - 4, 1, tp("#C9BA9E"));
      rect(g, x0, y0, x1 - x0, h, pap);
      rect(g, Math.max(x0, gc - 7), y0, R ? 14 : 7, h, gut);
      rect(g, Math.max(x0, gc - 3), y0, R ? 6 : 3, h, gut2);
      rect(g, gc, y0, 1, h, shade(gut2, -0.15));
      rect(g, x0, y0, 1, h, gut); rect(g, x1 - 1, y0, 1, h, gut);
      rect(g, gc + 4, y0, 2, h + 9, rib);
      px(g, gc + 4, y0 + h + 9, rib);
      if (R) {
        const lead = tp("#9A9286"), sx = L.x + 14, sy = L.y + L.h - 6;
        for (let k = 0; k < 26; k++) {
          const x = sx + Math.round(Math.sin(k / 6) * 2), y = sy - k;
          px(g, x, y, lead);
          if (k > 3 && k % 5 === 0) { const d = k % 10 ? 1 : -1; px(g, x + d, y - 1, lead); px(g, x + 2 * d, y - 1, lead); px(g, x + 3 * d, y - 2, lead); px(g, x + 2 * d, y - 2, lead); }
        }
        drawPencil(g, R.x + R.w - 48, R.y + R.h + 5, 34, t);
      }

      const items = sec.items.filter((i) => i.title);
      const body = (e) => (e.body || []).map((para) => `<p>${esc(para)}</p>`).join("");
      const left = place(el("div", { class: "page-text" }), art, lt.x, lt.y, lt.w, lt.h);
      v.append(left);
      const list = items.length
        ? `<ul class="essays">${items.map((e, i) => {
          const inner = `${e.date ? `<span class="date">${esc(e.date)}</span>` : ""}${esc(e.title)}`;
          const title = narrow && !e.body ? `<p class="essay">${inner}</p>`
            : `<button type="button" class="essay" data-i="${i}" ${narrow ? `aria-expanded="false" aria-controls="essay-${i}"` : 'aria-pressed="false"'}>${inner}</button>`;
          return `<li>${title}<p class="dek">${esc(e.summary)}</p>${narrow ? `${e.body ? `<div class="essay-body" id="essay-${i}" hidden>${body(e)}</div>` : ""}${e.href ? `<p>${link(e.href, "read it")}</p>` : ""}` : ""}</li>`;
        }).join("")}</ul>`
        : `<p class="muted">${esc(sec.empty)}</p>`;
      left.innerHTML = `<h2 id="detail-title" class="detail-focus" tabindex="-1">${esc(sec.title)}</h2>${list}`;
      const sw = Math.min(lt.w - 6, 46);
      const sc = createArt(sw * P, 2 * P, P);
      for (let x = 0; x < sw; x++) px(sc.g, x, x % 7 < 3 ? 0 : 1, ink);
      Object.assign(sc.canvas.style, { position: "absolute", left: "0px", top: `${Math.ceil(v.size.head * 1.25 / P) * P}px`, pointerEvents: "none" });
      left.append(sc.canvas);

      if (R) {
        const right = place(el("article", { class: "page-text essay-view", "aria-live": "polite", tabindex: "0" }), art, rt.x, rt.y, rt.w, rt.h);
        v.append(right);
        const fades = () => {
          right.classList.toggle("scrolled", right.scrollTop > 2);
          right.classList.toggle("at-end", right.scrollTop + right.clientHeight >= right.scrollHeight - 2);
        };
        right.addEventListener("scroll", fades, { passive: true });
        ro = new ResizeObserver(fades);
        ro.observe(right);
        picker([...left.querySelectorAll(".essay")], st, "aria-pressed", false, (i) => {
          const e = items[i];
          right.innerHTML = e
            ? `${e.date ? `<p class="date">${esc(e.date)}</p>` : ""}<h3>${esc(e.title)}</h3><p class="dek">${esc(e.summary)}</p>${body(e)}${e.href ? `<p>${link(e.href, "read it →")}</p>` : ""}`
            : `<p class="muted">${esc(sec.empty)}</p>`;
          right.scrollTop = 0;
          fades();
        });
      } else {
        fadeOnScroll(left);
        st.open ??= {};
        const folds = [...left.querySelectorAll(".essay[aria-expanded]")];
        const snap = () => {
          for (const b of folds) {
            b.style.removeProperty("--snap");
            const y = (b.getBoundingClientRect().top + parseFloat(getComputedStyle(b, "::after").top)) * dpr();
            b.style.setProperty("--snap", `${(Math.round(y) - y) / dpr()}px`);
          }
        };
        folds.forEach((b) => {
          const panel = left.querySelector(`#essay-${b.dataset.i}`);
          const show = (on) => { panel.hidden = !on; b.setAttribute("aria-expanded", String(on)); };
          show(!!st.open[b.dataset.i]);
          b.onclick = () => { st.open[b.dataset.i] = panel.hidden; show(panel.hidden); snap(); };
        });
        ro = new ResizeObserver(snap);
        ro.observe(left);
      }
    },
  };
}

const MENU_MARK = ["...K...", "...K...", "..KKK..", "KKKKKKK", "..KKK..", "...K...", "...K..."];
const PIN = [".KKK.", "KKKKK", "KKWKK", "KKKKK", ".KKK.", "..K.."];
const DOCK_H = 22;

function dockIcon(kind, t, p) {
  const c = makeCanvas(16, 16), g = c.getContext("2d");
  const R = (x, y, w, h, col) => rect(g, x, y, w, h, t(col));
  const D = (pts, col) => pts.forEach(([x, y]) => px(g, x, y, t(col)));
  if (kind === "finder") {
    R(0, 0, 8, 16, "#1E7CF2"); R(8, 0, 8, 16, "#8ACBFF");
    R(8, 2, 1, 8, "#1E7CF2"); R(9, 6, 1, 1, "#1E7CF2");
    D([[4, 5], [4, 6], [11, 5], [11, 6], [3, 10], [12, 10]], "#10233F");
    R(4, 11, 8, 1, "#10233F");
  } else if (kind === "safari") {
    R(0, 0, 16, 16, "#F4F6F8");
    disc(g, 8, 8, 6, t("#1A8CFF"));
    line(g, 9, 7, 11, 5, t("#FF3B30"));
    line(g, 8, 8, 5, 11, t("#FFFFFF"));
  } else if (kind === "messages") {
    R(0, 0, 16, 8, "#5EE07A"); R(0, 8, 16, 8, "#34C759");
    roundRect(g, 3, 4, 10, 7, 3, t("#FFFFFF"));
    D([[4, 11], [3, 12]], "#FFFFFF");
  } else if (kind === "terminal") {
    R(0, 0, 16, 16, "#2B2D31"); R(0, 0, 16, 3, "#45484F");
    poly(g, [[3, 6], [5, 8], [3, 10]], t("#5BE36B"));
    R(7, 10, 4, 1, "#E9E9E9");
  } else if (kind === "trash") {
    R(6, 1, 4, 1, "#9AA3AE"); R(2, 2, 12, 2, "#E3E7EC"); R(2, 4, 12, 1, "#9AA3AE");
    R(3, 5, 10, 10, "#D2D8DF"); R(3, 14, 10, 1, "#9AA3AE");
    for (const x of [5, 8, 10]) R(x, 6, 1, 7, "#A9B1BB");
    return c;
  } else {
    const accent = t(p.screen.accent), letter = p.name[0].toUpperCase();
    R(0, 0, 16, 16, accent); R(0, 0, 16, 8, shade(accent, 0.15));
    const big = makeCanvas(textWidth(letter) + 1, 5);
    drawText(big.getContext("2d"), letter, 0, 0, t("#FFFFFF"));
    g.imageSmoothingEnabled = false;
    g.drawImage(big, Math.round((16 - textWidth(letter) * 2) / 2), 3, big.width * 2, 10);
  }
  for (let y = 0; y < 16; y++) {
    const a = inset(y, 16, 4);
    g.clearRect(0, y, a, 1);
    g.clearRect(16 - a, y, a, 1);
  }
  return c;
}

const dockWidth = (projects) => projects.length * 20 + 111;

function drawDock(g, x0, y0, projects, cur, C, t) {
  const w = dockWidth(projects);
  roundRect(g, x0, y0, w, DOCK_H, 6, C.dock);
  rect(g, x0 + 6, y0, w - 12, 1, C.dockHi);
  let x = x0 + 5;
  for (const k of ["finder", "safari", "messages", "terminal", ...projects.keys(), "sep", "trash"]) {
    if (k === "sep") { rect(g, x, y0 + 3, 1, 14, C.dockHi); x += 5; continue; }
    g.drawImage(dockIcon(k, t, projects[k]), x, y0 + 2);
    if (k === "finder" || k === cur) rect(g, x + 7, y0 + 19, 2, 2, C.ink);
    x += 20;
  }
}

function wallpaper(g, r, C) {
  const img = g.createImageData(r.w, r.h), d = img.data;
  const sky = C.sky.map(rgb), hills = C.hills.map(rgb), lit = C.hills.map((h) => rgb(shade(h, 0.16)));
  const tops = C.hills.map((_, k) => Array.from({ length: r.w }, (_, x) => Math.round(
    r.h * (0.72 + 0.08 * k) - r.h * 0.045 * (Math.sin(x * (0.011 + 0.006 * k) + k * 2.1) + 0.5 * Math.sin(x * (0.03 + 0.01 * k) + k)))));
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    let c = null;
    for (let k = hills.length - 1; k >= 0 && !c; k--) if (y >= tops[k][x]) c = y === tops[k][x] ? lit[k] : hills[k];
    if (!c) {
      const s = (y / r.h) * (sky.length - 1), i = Math.floor(s);
      c = sky[Math.min(sky.length - 1, i + (bayer(x, y) < s - i ? 1 : 0))];
    }
    const o = (y * r.w + x) * 4;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
  }
  g.putImageData(img, r.x, r.y);
  if (!C.star) return;
  const rnd = rng(7);
  for (let i = 0; i < (r.w * r.h) / 700; i++) px(g, r.x + Math.floor(rnd() * r.w), r.y + 16 + Math.floor(rnd() * r.h * 0.5), C.star);
}

const PREVIEW_UI = {
  map(g, r, { acc, white: street }, t) {
    rect(g, r.x, r.y, r.w, r.h, t("#DCE8DE"));
    roundRect(g, r.x + 14, r.y + 8, 36, 22, 2, t("#BCD6B2"));
    for (let x = 28; x < r.w; x += 40) rect(g, r.x + x, r.y, 2, r.h, street);
    for (let y = 20; y < r.h; y += 30) rect(g, r.x, r.y + y, r.w, 2, street);
    for (let o = 0; o < 3; o++) line(g, r.x, r.y + r.h * 0.85 + o, r.x + r.w * 0.75, r.y + o, street);
    for (let x = 0; x < r.w; x++) {
      const h = Math.min(r.h, Math.round(r.h * 0.1 + 4 * Math.sin(x * 0.05) + x * 0.09));
      rect(g, r.x + x, r.y + r.h - h, 1, h, t("#B9D0E6"));
      px(g, r.x + x, r.y + r.h - h, t("#A6C1DC"));
    }
    const a = [r.x + Math.round(r.w * 0.3), r.y + Math.round(r.h * 0.34)];
    const b = [r.x + Math.round(r.w * 0.62), r.y + Math.round(r.h * 0.5)];
    for (let i = 0; i <= 24; i += 2) px(g, a[0] + ((b[0] - a[0]) * i) / 24, a[1] + ((b[1] - a[1]) * i) / 24, acc);
    for (const [x, y] of [a, b]) {
      rect(g, x - 2, y + 1, 5, 1, t("#9DAFA3"));
      blit(g, PIN, x - 2, y - 6, { K: acc, W: street });
    }
  },
  chat(g, r, { acc, soft, mid, white }) {
    const lite = shade(acc, 0.45);
    const n = Math.max(1, Math.floor((r.h - 18) / 19));
    for (let i = 0; i < n; i++) {
      const right = i % 2, bw = Math.round(r.w * (0.36 + ((i * 7) % 5) * 0.06)), y = r.y + i * 19;
      const x = right ? r.x + r.w - bw : r.x + 12, ink = right ? lite : mid;
      if (!right) disc(g, r.x + 4, y + 10, 4, mid);
      roundRect(g, x, y, bw, 15, 3, right ? acc : soft);
      rect(g, x + 6, y + 5, bw - 14, 2, ink);
      rect(g, x + 6, y + 9, Math.round((bw - 14) * 0.6), 2, ink);
    }
    const x = r.x + r.w, y = r.y + r.h;
    roundRect(g, r.x, y - 12, r.w - 18, 12, 3, soft);
    roundRect(g, x - 14, y - 12, 14, 12, 3, acc);
    poly(g, [[x - 9, y - 9], [x - 5, y - 6], [x - 9, y - 3]], white);
  },
  grid(g, r, { acc, soft, mid, white }) {
    const cw = Math.floor((r.w - 18) / 4), ch = Math.floor((r.h - 6) / 2);
    for (let row = 0; row < 2; row++) for (let c = 0; c < 4; c++) {
      const x = r.x + c * (cw + 6), y = r.y + row * (ch + 6), ih = Math.round(ch * 0.58);
      roundRect(g, x, y, cw, ch, 2, mid);
      roundRect(g, x + 1, y + 1, cw - 2, ch - 2, 2, white);
      rect(g, x + 2, y + 2, cw - 4, ih, (row + c) % 3 ? soft : acc);
      rect(g, x + 4, y + ih + 6, cw - 10, 2, mid);
      rect(g, x + 4, y + ih + 11, Math.round((cw - 10) * 0.55), 2, soft);
    }
  },
  bars(g, r, { acc, soft, mid }, t) {
    const base = r.y + r.h - 4;
    for (let y = base - 18; y > r.y; y -= 18) for (let x = r.x + 10; x < r.x + r.w; x += 3) px(g, x, y, soft);
    rect(g, r.x + 8, r.y, 1, base - r.y + 1, mid);
    rect(g, r.x + 8, base, r.w - 8, 1, mid);
    const slot = Math.floor((r.w - 14) / 9);
    for (let i = 0; i < 9; i++) {
      const h = Math.round((base - r.y - 6) * (0.3 + (((i * 13) % 17) / 17) * 0.7));
      roundRect(g, r.x + 14 + i * slot, base - h, slot - 6, h + 2, 1, i === 6 ? acc : t("#98A0AC"));
    }
  },
  ballot(g, r, { acc, mid, white }) {
    const n = Math.max(1, Math.floor((r.h - 20) / 16));
    for (let i = 0; i < n; i++) {
      const y = r.y + i * 16, on = i === 1;
      rect(g, r.x, y, 10, 10, on ? acc : mid);
      rect(g, r.x + 1, y + 1, 8, 8, on ? acc : white);
      if (on) poly(g, [[r.x + 2, y + 5], [r.x + 4, y + 7], [r.x + 7, y + 4]], white);
      rect(g, r.x + 16, y + 4, Math.round(r.w * (0.4 + ((i * 5) % 4) * 0.1)), 2, mid);
    }
    roundRect(g, r.x, r.y + r.h - 13, 50, 13, 3, acc);
    drawText(g, "VOTE", r.x + 25 - Math.round(textWidth("VOTE") / 2), r.y + r.h - 9, white);
  },
};

function mediaAspect(media) {
  const el = media.el;
  const w = el.videoWidth || el.naturalWidth;
  const h = el.videoHeight || el.naturalHeight;
  return w && h ? w / h : null;
}

// Size the preview window around the media's native aspect ratio instead of forcing a fixed rectangle.
function previewArt(media, pw, ph, P) {
  const availW = Math.max(16, pw - 4);
  const availH = Math.max(12, ph - 17);
  let iw, ih;
  const a = media.ready ? mediaAspect(media) : null;
  if (a) {
    iw = Math.min(availW, Math.round(availH * a));
    ih = Math.round(iw / a);
    if (iw > availW) { iw = availW; ih = Math.round(iw / a); }
    if (ih > availH) { ih = availH; iw = Math.round(ih * a); }
  } else {
    iw = availW;
    ih = Math.min(availH, Math.round(availW * 0.6));
  }
  return createArt((iw + 4) * P, (ih + 17) * P, P);
}

function drawPreview({ g, W, H }, p, spec, media, t, dim) {
  const acc = t(p.screen.accent), lite = t("#F7F2E8");
  roundRect(g, 0, 0, W, H, 3, t("#24211D"));
  roundRect(g, 1, 1, W - 2, H - 2, 2, t("#FFFFFF"));
  roundRect(g, 1, 1, W - 2, 13, 2, acc);
  rect(g, 1, 11, W - 2, 3, acc);
  rect(g, 1, 14, W - 2, 1, t(shade(p.screen.accent, -0.3)));
  for (let k = 0; k < 3; k++) { rect(g, 6 + k * 6, 6, 3, 1, lite); rect(g, 7 + k * 6, 5, 1, 3, lite); }
  drawText(g, p.name, 28, 5, lite);
  const pic = mediaFrame(spec, W - 4, H - 17, { dim });
  if (pic) g.drawImage(pic, 2, 15);
  if (!media.failed) return !pic || (media.video && !media.el.paused);
  PREVIEW_UI[p.screen.layout](g, { x: 8, y: 21, w: W - 16, h: H - 27 }, { acc, soft: t("#E3E6EA"), mid: t("#B7BCC5"), white: t("#FFFFFF") }, t);
}

export function projectsView(sec) {
  let timer = 0, raf = 0, shown = null;
  return {
    cls: "d-projects",
    stop() { clearInterval(timer); cancelAnimationFrame(raf); shown = null; },
    mount(root, env) {
      clearInterval(timer);
      const { items, title } = sec;
      const { dark, narrow } = env;
      const tp = tone(dark, 0.2);
      const art = canvasView(root, "pv-projects", env, narrow ? 260 : 520, narrow);
      const { g, W, H, P, v } = art;
      const C = dark
        ? {
          dock: "rgba(255,255,255,0.10)", dockHi: "rgba(255,255,255,0.18)",
          win: "#131B2A", side: "#0F1623", ink: "#DCE3EE", line: "#3A4660", bar: "#1A2232", stripe: "#2C3850", hi: "#222D42",
          sky: ["#33476A", "#273A5A", "#1C2C48", "#121E34"], hills: ["#1F2E4A", "#18263F", "#111B30"], star: "#C9D3E6",
        }
        : {
          dock: "rgba(255,255,255,0.32)", dockHi: "rgba(255,255,255,0.45)",
          win: "#FBF8F2", side: "#F0EAE0", ink: "#24211D", line: "#24211D", bar: "#EDE8DD", stripe: "#8C857A", hi: "#FFFFFF",
          sky: ["#C6D7E5", "#A8C0D6", "#8AA7C5", "#6C8BB0"], hills: ["#8DA7BF", "#7192AD", "#58789A"],
        };

      const b = narrow ? 6 : 11;
      roundRect(g, 0, 0, W, H, 6, "#0C0D0F");
      roundRect(g, 1, 1, W - 2, H - 2, 5, "#1D1E22");
      rect(g, 6, 1, W - 12, 1, "#3A3C42");
      rect(g, b - 1, b - 1, W - 2 * b + 2, H - 2 * b + 2, "#050506");
      const scr = { x: b, y: b, w: W - 2 * b, h: H - 2 * b };
      wallpaper(g, scr, C);

      const sx1 = b + scr.w;
      rect(g, b, b, scr.w, 13, C.bar);
      rect(g, b, b + 13, scr.w, 1, C.line);
      blit(g, MENU_MARK, b + 7, b + 3, { K: C.ink });
      drawText(g, narrow ? "FILE EDIT" : "FILE   EDIT   VIEW   GO", b + 20, b + 4, C.ink);
      rect(g, sx1 - 52, b + 4, 12, 5, C.ink);
      rect(g, sx1 - 51, b + 5, 10, 3, C.bar);
      rect(g, sx1 - 50, b + 6, 6, 1, C.ink);
      rect(g, sx1 - 40, b + 5, 1, 3, C.ink);
      const clock = () => {
        const d = new Date();
        const s = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`;
        rect(g, sx1 - 34, b + 3, 30, 7, C.bar);
        drawText(g, s, sx1 - 7 - textWidth(s), b + 4, C.ink);
      };
      clock();
      timer = setInterval(clock, 15000);

      const m = narrow ? 6 : 22, top = b + 13 + (narrow ? 6 : 14);
      const win = { x: b + m, y: top, w: scr.w - 2 * m, h: b + scr.h - top - (narrow ? 10 : 36) };
      const dw = dockWidth(items), dx = b + Math.round((scr.w - dw) / 2), dy = b + scr.h - DOCK_H - 2;
      const under = !narrow && g.getImageData(dx, dy, dw, DOCK_H);
      const shadow = dark ? "rgba(0,0,0,0.28)" : "rgba(20,30,50,0.16)";
      rect(g, win.x + 2, win.y + 5, win.w + 3, win.h, shadow);
      rect(g, win.x + 1, win.y + 3, win.w + 1, win.h, shadow);
      rect(g, win.x, win.y, win.w, win.h, C.line);
      rect(g, win.x + 1, win.y + 1, win.w - 2, win.h - 2, C.win);
      const tb = 17;
      rect(g, win.x + 1, win.y + 1, win.w - 2, tb - 1, C.bar);
      rect(g, win.x + 1, win.y + 1, win.w - 2, 1, C.hi);
      for (let y = win.y + 4; y <= win.y + tb - 4; y += 2) rect(g, win.x + 4, y, win.w - 8, 1, C.stripe);
      rect(g, win.x, win.y + tb, win.w, 1, C.line);
      for (const [x, inner] of [[win.x + 9], [win.x + win.w - 18, 1]]) {
        rect(g, x - 2, win.y + 3, 13, 11, C.bar);
        rect(g, x, win.y + 4, 9, 9, C.line);
        rect(g, x + 1, win.y + 5, 7, 7, C.bar);
        if (inner) { rect(g, x + 1, win.y + 5, 5, 5, C.line); rect(g, x + 1, win.y + 5, 4, 4, C.bar); }
      }
      const mc = makeCanvas(1, 1).getContext("2d");
      mc.font = `${v.size.silk}px Silkscreen`;
      const titleW = Math.min(win.w - 60, Math.max(110, Math.ceil(mc.measureText(title.toLowerCase()).width / P) + 16));
      const titleX = win.x + Math.round((win.w - titleW) / 2);
      rect(g, titleX, win.y + 2, titleW, tb - 3, C.bar);
      v.append(place(el("div", { class: "os-title", "aria-hidden": "true" }, esc(title)), art, titleX, win.y + 1, titleW, tb - 1));

      const body = { x: win.x + 1, y: win.y + tb + 1, w: win.w - 2, h: win.h - tb - 2 };
      const tabs = el("div", { class: "os-tabs" }, `<h2 id="detail-title" class="detail-focus" tabindex="-1">${esc(title)}</h2><div class="os-list" role="tablist" aria-labelledby="detail-title">${items.map((p) =>
        `<button role="tab" id="tab-${esc(p.id)}" aria-controls="proj-panel" aria-selected="false" tabindex="-1"><i style="background:${esc(p.screen.accent)}"></i>${esc(p.name)}</button>`).join("")}</div>`);
      const panel = el("div", { class: "os-main", id: "proj-panel", role: "tabpanel" });
      let main = body;
      if (narrow) {
        const wrap = place(el("div", { class: "os-stack" }), art, main.x + 6, main.y + 6, main.w - 12, main.h - 10);
        wrap.append(tabs, panel);
        v.append(wrap);
      } else {
        const sw = Math.round(body.w * 0.27);
        rect(g, body.x, body.y, sw, body.h, C.side);
        rect(g, body.x + sw, body.y, 1, body.h, C.line);
        main = { x: body.x + sw + 1, y: body.y, w: body.w - sw - 1, h: body.h };
        v.append(place(tabs, art, body.x + 7, body.y + 8, sw - 12, body.h - 12));
        v.append(place(panel, art, main.x + 14, main.y + 12, main.w - 24, main.h - 18));
      }

      const pw = Math.min(narrow ? main.w - 14 : main.w - 30, 230);
      const ph = Math.min(Math.round(pw * 1.25), Math.round(main.h * (narrow ? 0.62 : 0.75)));
      const buttons = [...tabs.querySelectorAll('[role="tab"]')];
      picker(buttons, env.state, "aria-selected", true, (i) => {
        const p = items[i];
        if (under) {
          g.putImageData(under, dx, dy);
          drawDock(g, dx, dy, items, i, C, tp);
        }
        panel.setAttribute("aria-labelledby", buttons[i].id);
        const sel = (shown = {});
        const spec = mediaSpec(p), media = loadMedia(spec);
        const tags = p.tags.map((x) => `<li>${esc(x)}</li>`).join("");
        const links = p.links.map((l) => link(l.href, esc(l.label))).join(" ");
        const text = `<h3>${esc(p.name)}</h3>${p.year ? `<p class="meta">${esc(p.year)}</p>` : ""}<p>${esc(p.summary)}</p>${tags ? `<ul class="tags">${tags}</ul>` : ""}${links ? `<p class="links">${links}</p>` : ""}`;
        const build = () => {
          if (shown !== sel) return;
          const pa = (shown = previewArt(media, pw, ph, P));
          const cv = pa.canvas;
          cv.className = "preview";
          cv.setAttribute("role", "img");
          cv.setAttribute("aria-label", `${p.name} preview`);
          const panelW = narrow ? main.w - 12 : main.w - 24;
          panel.classList.toggle("side", !narrow && pa.H > pa.W && pa.W * 2 <= panelW);
          panel.innerHTML = `<div class="proj-copy">${text}</div>`;
          panel.prepend(cv);
          const paint = () => {
            if (shown !== pa) return;
            cancelAnimationFrame(raf);
            if (drawPreview(pa, p, spec, media, tp, dark ? 0.2 : 0)) raf = requestAnimationFrame(paint);
          };
          paint();
          if (media.video) media.el.addEventListener("playing", paint, { once: true });
          env.engine.pinScreen(i);
        };
        if (media.ready || media.failed) build();
        else {
          media.el.addEventListener(media.video ? "loadeddata" : "load", build, { once: true });
          media.el.addEventListener("error", build, { once: true });
        }
      });
    },
  };
}
