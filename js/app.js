import { Engine } from "./engine.js";
import { contactView, projectsView, readingView, workView, writingView } from "./sections.js?v=3";
import { initGuy } from "./guy.js";

const BASE = window.SITE_BASE || "";
const $ = (s) => document.querySelector(s);
const root = document.documentElement;
const [stage, world, canvas, hits, caption, hint, detail, backBtn, srStatus, note, noteLine, noteTitle, noteText, nameEl, guyEl] =
  ["#stage", "#world", "#scene", "#hits", "#caption", "#hint", "#detail", "#back", "#sr-status", "#note", "#note-line", ".note-title", ".note-text", ".name", "#guy"].map($);

const reducedQuery = matchMedia("(prefers-reduced-motion: reduce)");
const touchQuery = matchMedia("(hover: none)");
const VIEWS = { projects: projectsView, work: workView, writing: writingView, reading: readingView, contact: contactView };

let site, scene, engine, state, imgs, guy;
let zoomed, closing, remount, armed, lastPointer, openView, noteId, leader;
const view = {}, viewState = {}, anims = {};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const snap = (v) => Math.round(v * view.dpr) / view.dpr;
const busy = () => stage.classList.contains("zoomed");
const target = (id) => engine.targetById.get(id);
const hitEl = (id) => hits.querySelector(`[data-target="${id}"]`);
const setBox = (el, r, u = 1) => Object.assign(el.style, { left: `${r.x * u}px`, top: `${r.y * u}px`, width: `${r.w * u}px`, height: `${r.h * u}px` });

function syncMedia() {
  state.reduced = reducedQuery.matches;
  state.markers.touch = touchQuery.matches;
}

function store(key, value) {
  try {
    return value === undefined ? localStorage.getItem(key) : localStorage.setItem(key, value);
  } catch {}
}

async function boot() {
  try {
    const sheet = new Image();
    sheet.src = `${BASE}/assets/atlas.png?v=1`;
    let rects;
    [site, scene, rects] = await Promise.all([
      ...["content/site", "assets/scene", "assets/atlas"].map((n) => fetch(`${BASE}/${n}.json`).then((r) => r.json())),
      sheet.decode(),
    ]);
    const sprite = (n) => {
      const [x, y, w, h] = rects[n], c = Object.assign(document.createElement("canvas"), { width: w, height: h });
      c.getContext("2d").drawImage(sheet, x, y, w, h, 0, 0, w, h);
      return c;
    };
    imgs = ["guy", "husky", "guy-bed", "husky-bed", "husky-tricks"].map(sprite);
    engine = new Engine(canvas, scene);
    state = engine.state;
    syncMedia();
    try { state.markers.visited = new Set(JSON.parse(localStorage.getItem("visited") || "[]")); } catch {}
    engine.load(sprite);
  } catch (err) {
    console.error(err);
    root.classList.add("scene-failed");
    return;
  }
  engine.setProjects(site.sections.projects.items);
  engine.setTheme(root.dataset.theme === "dark", true);
  buildHits();
  guy = initGuy(guyEl, imgs, site, state);
  root.classList.add("scene-ready");
  backBtn.textContent = site.back;
  layout();
  wireInput();
  requestAnimationFrame(frame);

  const route = routeFromPath();
  if (route) {
    if (location.pathname !== `${BASE}/${route}`) history.replaceState({ id: route }, "", `${BASE}/${route}`);
    openSection(route, true);
  } else if (!new RegExp(`^${BASE}/(index\\.html)?$`).test(location.pathname)) {
    history.replaceState({}, "", `${BASE}/`);
    srStatus.textContent = hint.textContent = site.notFound;
    hint.hidden = false;
    setTimeout(() => hint.classList.add("gone"), 5000);
  }
}

function layout() {
  const dpr = devicePixelRatio, vw = innerWidth, vh = innerHeight, f = desk.frame;
  const narrow = vw < 720, short = vh < 520;
  view.dpr = dpr;
  const u = (view.u = desk.unit());
  canvas.style.width = `${scene.base.w * u}px`;
  canvas.style.height = `${scene.base.h * u}px`;
  const px = (min) => desk.px(min, u);
  root.style.setProperty("--name", `${11 * px(1.8)}px`);
  guy.resize(px(2));
  const g = narrow || touchQuery.matches ? Math.max(2, Math.round(1.5 * dpr)) / dpr
    : u <= 3 || (u * dpr) % 2 ? u : u / 2;
  caption.style.setProperty("--g", `${g}px`);
  noteTitle.style.setProperty("--tg", `${Math.round(1.5 * dpr) / dpr}px`);
  const home = (view.home = {
    tx: snap(vw / 2 - u * (f.x + f.w / 2)),
    ty: snap(vh / 2 + (narrow ? 6 : -6) - u * (f.y + f.h / 2)),
    k: 1,
  });
  positionHits();
  stop("cam")?.end();
  if (zoomed) {
    setCamera(zoomCamera(zoomed));
    placeDetail(zoomed, 1);
    scheduleRemount();
  } else setCamera(home);
  const nb = nameEl.getBoundingClientRect(), sideW = home.tx + u * f.x - nb.left - 16;
  const side = short && sideW >= 120;
  hint.classList.toggle("side", side);
  Object.assign(hint.style, side
    ? { top: `${textBtn.getBoundingClientRect().bottom + 10}px`, left: `${nb.left}px`, width: `${sideW}px` }
    : { top: `${Math.min(vh - 40, home.ty + u * (f.y + f.h) + 6)}px`, left: "", width: "" });
  placeNote();
}

function setCamera(c) {
  Object.assign(view, c);
  world.style.transform = `translate(${c.tx}px, ${c.ty}px) scale(${c.k})`;
}

const toBase = (x, y) => ({ x: (x - view.tx) / (view.u * view.k), y: (y - view.ty) / (view.u * view.k) });
const toScreen = (x, y) => ({ x: view.tx + x * view.u * view.k, y: view.ty + y * view.u * view.k });

function labelHit(el, t) {
  const lamp = t.action === "theme", dark = state.themeTo === 1;
  el.textContent = lamp ? site.lamp[dark ? "toLight" : "toDark"] : t.label || captionText(t.id);
  el.setAttribute("aria-label", el.textContent);
  if (lamp) el.setAttribute("aria-pressed", dark);
}

function buildHits() {
  for (const t of [...scene.targets].sort((a, b) => a.order - b.order)) {
    const el = document.createElement(t.route ? "a" : "button");
    Object.assign(el, t.route ? { href: t.route } : { type: "button" }, { className: "hit" });
    el.dataset.target = t.id;
    labelHit(el, t);
    if (t.action === "drawer") el.setAttribute("aria-expanded", false);
    if (t.inDrawer || t.quiet) Object.assign(el, { tabIndex: -1, hidden: true });
    el.onfocus = () => {
      if (noteId && noteId !== t.id) hideNote();
      state.focus = t.id;
      showCaption(t.id);
    };
    el.onblur = () => {
      if (state.focus === t.id) state.focus = null;
      hideCaption();
    };
    el.onclick = (e) => {
      e.preventDefault();
      activate(t.id, e.detail === 0);
    };
    hits.append(el);
  }
}

function positionHits() {
  for (const el of hits.children) setBox(el, engine.targetBox(el.dataset.target), view.u);
}

const entry = (id) => site[id] || site.sections[id] || site.drawer.items[id] || site.notes[id];
const captionText = (id) => withTime(entry(id)?.caption || id);

function withTime(text) {
  const d = new Date();
  return text.replace("{time}", `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`);
}

function showCaption(id, armedNow) {
  if (zoomed || !id || id === noteId) return hideCaption();
  const box = engine.targetBox(id), t = target(id), text = captionText(id);
  caption.classList.toggle("quiet", !!t.quiet);
  caption.textContent = t.quiet ? `(${text})` : armedNow ? `${text} · ${site.tapAgain}` : text;
  const under = t.inDrawer && engine.targetBox("drawer");
  const w = caption.offsetWidth, h = caption.offsetHeight, m = 8;
  const [ax, ay, dx, dy] = under ? [under.x + under.w / 2, under.y + under.h + 4, -w / 2, 0]
    : t.captionAt === "left" ? [box.x - 4, box.y + box.h / 2, -w - 6, -h / 2]
    : t.captionAt === "below" ? [box.x + box.w / 2, box.y + box.h, -w / 2, 6]
    : [box.x + box.w / 2, box.y, -w / 2, -h - 6];
  const p = toScreen(ax, ay);
  let y = p.y + dy;
  if (y < m && !under && !t.captionAt) y = toScreen(0, box.y + box.h).y + 6;
  caption.style.left = `${snap(clamp(p.x + dx, m, innerWidth - w - m))}px`;
  caption.style.top = `${snap(clamp(y, m, innerHeight - h - m))}px`;
  caption.classList.add("on");
}

const hideCaption = () => caption.classList.remove("on");

function showNote(id) {
  const item = entry(id), text = item.text && withTime(item.text);
  hideCaption();
  noteId = id;
  noteTitle.textContent = item.title;
  noteText.textContent = text || "";
  noteText.hidden = !text;
  note.hidden = noteLine.hidden = false;
  placeNote();
  if (!state.reduced) {
    note.classList.remove("popping");
    void note.offsetWidth;
    note.classList.add("popping");
    animate("leader", 260, (p) => drawLeader(Math.ceil(p * 8) / 8));
  }
  srStatus.textContent = text ? `${item.title}. ${text}` : item.title;
}

function hideNote() {
  noteId = leader = null;
  stop("leader");
  note.hidden = noteLine.hidden = true;
  guyEl.classList.remove("under-note");
}

function placeNote() {
  if (!noteId) return;
  const b = engine.targetBox(noteId), u = view.u * view.k, m = 12, f = desk.frame;
  const grid = (v, o) => o + Math.round((v - o) / u) * u;
  const at = toScreen(...(target(noteId).noteAt || [b.x + b.w / 2, b.y + b.h / 2]));
  const ax = grid(at.x, view.tx), ay = grid(at.y, view.ty);
  const left = toScreen(f.x, 0).x, { x: right, y: bottom } = toScreen(f.x + f.w, f.y + f.h);
  const fit = (w) => {
    note.style.width = w ? `${w}px` : "";
    return [note.offsetWidth, note.offsetHeight];
  };
  const [w0] = fit();
  const room = (s) => (s > 0 ? innerWidth - right : left) - 2 * m;
  const near = ax > (left + right) / 2 ? 1 : -1;
  const sides = [near, -near].filter((s) => room(s) >= Math.min(w0, 180));
  const guyR = guyEl.getBoundingClientRect(), nameR = nameEl.getBoundingClientRect();
  const over = (r, x, y, w, h) => r.width > 0 && x < r.right + m && x + w > r.left - m && y < r.bottom + m && y + h > r.top - m;
  let side = 0, nx, ny, nw, nh;
  search: for (const strict of [true, false]) for (const s of sides) {
    const [w, h] = fit(Math.min(w0, room(s)));
    const x = Math.round(s > 0 ? right + m : left - m - w);
    let y = Math.round(clamp(ay - 18 * u, m, innerHeight - h - m));
    if (over(nameR, x, y, w, h)) y = Math.round(nameR.bottom + m);
    if (over(guyR, x, y, w, h)) {
      const up = Math.floor(guyR.top - m - h);
      if (up >= m && !over(nameR, x, up, w, h)) y = up;
    }
    if (strict && (y + h > innerHeight - m || over(guyR, x, y, w, h))) continue;
    [side, nx, ny, nw, nh] = [s, x, y, w, h];
    break search;
  }
  if (!side) {
    const place = (w, maxX) => {
      [nw, nh] = fit(w);
      nx = Math.round(clamp(ax - nw / 2, m, maxX - nw));
      ny = Math.round(Math.min(innerHeight - nh - m, bottom + m));
    };
    place(0, innerWidth - m);
    if (over(guyR, nx, ny, nw, nh) && guyR.left - 2 * m >= 180) place(Math.min(w0, guyR.left - 2 * m), guyR.left - m);
    if (over(guyR, nx, ny, nw, nh)) {
      const up = Math.floor(guyR.top - m - nh);
      if (up >= Math.max(m, ay + 4 * u)) ny = up;
    }
  }
  const ty = grid(ny + Math.min(nh / 2, 6 * u), view.ty);
  let pts = [[ax, ay], [ax, ny]];
  if (side) {
    const edge = side > 0 ? nx : nx + nw;
    const run = Math.min(Math.abs(ay - ty), Math.max(0, side * (edge - ax) - 4 * u));
    const kx = ax + side * run, ky = ay + Math.sign(ty - ay) * run;
    pts = [[ax, ay], [kx, ky], [kx, ty], [edge, ty]];
  } else if (ax > nx + nw - 2 * u) pts = [[ax, ay], [ax, ty], [nx + nw, ty]];
  Object.assign(note.style, { left: `${nx}px`, top: `${ny}px` });
  guyEl.classList.toggle("under-note", over(guyR, nx, ny, nw, nh));
  const cells = [];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / u));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) cells.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }
  leader = { cells, ax, ay, u };
  if (!anims.leader) drawLeader(1);
  note.style.setProperty("--nb", `${u}px`);
}

function drawLeader(frac) {
  const dpr = view.dpr, g = noteLine.getContext("2d"), cs = getComputedStyle(root);
  noteLine.width = Math.round(innerWidth * dpr);
  noteLine.height = Math.round(innerHeight * dpr);
  if (!leader) return;
  const { cells, ax, ay, u } = leader;
  for (const d of [1, 0]) {
    g.fillStyle = cs.getPropertyValue(d ? "--bg" : "--ink").trim();
    for (const [cx, cy, a = 0] of [[ax, ay, 1], ...cells.slice(0, Math.ceil(cells.length * frac))]) {
      const x = cx - (d + a) * u, y = cy - (d + a) * u, s = (2 * (d + a) + 1) * u;
      const x0 = Math.round(x * dpr), y0 = Math.round(y * dpr);
      g.fillRect(x0, y0, Math.round((x + s) * dpr) - x0, Math.round((y + s) * dpr) - y0);
    }
  }
}

function dismissHint() {
  if (hint.hidden || hint.classList.contains("gone")) return;
  hint.classList.add("gone");
  setTimeout(() => (hint.hidden = true), 1000);
}

function activate(id, keyboard) {
  const t = target(id), seen = state.markers.visited;
  dismissHint();
  if (t.marker && !seen.has(id)) {
    seen.add(id);
    store("visited", JSON.stringify([...seen]));
  }
  if (t.quiet) engine.poke(id);
  if (t.action === "theme") toggleTheme();
  else if (t.action === "drawer") setDrawer(!state.drawerOpen, keyboard);
  else if (t.action === "knick" || t.action === "note") noteId === id ? hideNote() : showNote(id);
  else if (t.route) {
    if (state.drawerOpen) setDrawer(false);
    openSection(id);
  }
}

function toggleTheme() {
  const dark = state.themeTo !== 1, el = hitEl("lamp");
  store("theme", (root.dataset.theme = dark ? "dark" : "light"));
  engine.setTheme(dark);
  labelHit(el, target("lamp"));
  srStatus.textContent = dark ? "Lamp on. Dark mode." : "Lamp off. Light mode.";
}

function setDrawer(open, focusFirst) {
  const ms = scene.drawer.durationMs;
  engine.setDrawer(open);
  hitEl("drawer").setAttribute("aria-expanded", open);
  for (const t of scene.targets) if (t.inDrawer) Object.assign(hitEl(t.id), { hidden: !open, tabIndex: open ? 0 : -1 });
  setTimeout(positionHits, ms + 20);
  srStatus.textContent = open ? "Drawer open." : "Drawer closed.";
  if (!open) {
    hideCaption();
    hideNote();
  } else if (focusFirst) setTimeout(() => hitEl("knick-watch").focus(), ms);
}

const narrowPanels = () => innerWidth < 720 || (innerHeight > innerWidth * 1.15 && innerWidth < 1100);

function panelRect(id) {
  let r = panelFit(id);
  const g = guyEl.getBoundingClientRect(), m = 8;
  if (!narrowPanels() && g.width && r.x + r.w > g.left - m && r.y + r.h > g.top - m) {
    const aspect = r.w / r.h;
    const hUp = Math.min(r.h, g.top - m - r.y), wLeft = Math.min(r.w, g.left - m - r.x);
    r = hUp * aspect >= wLeft
      ? { x: r.x + (r.w - hUp * aspect) / 2, y: r.y, w: hUp * aspect, h: hUp }
      : { x: r.x, y: r.y + (r.h - wLeft / aspect) / 2, w: wLeft, h: wLeft / aspect };
  }
  const x = snap(r.x), y = snap(r.y);
  return { x, y, w: snap(r.x + r.w) - x, h: snap(r.y + r.h) - y };
}

function panelFit(id) {
  const vw = innerWidth, vh = innerHeight;
  const back = !backBtn.hidden && backBtn.getBoundingClientRect();
  if (narrowPanels()) {
    const g = guyEl.getBoundingClientRect();
    const top = Math.max(104, back ? Math.ceil(back.bottom + 12) : 0);
    const bottom = Math.max(64, g.width ? Math.ceil(vh - g.top + 8) : 0);
    return { x: vw * 0.04, y: top, w: vw * 0.92, h: vh - top - bottom };
  }
  const aspect = target(id).detail.aspect;
  const maxW = Math.min(vw * 0.84, 1180), maxH = Math.min(vh * 0.76, 780);
  const w = Math.min(maxW, maxH * aspect), h = w / aspect;
  const x = (vw - w) / 2, y = (vh - h) / 2 + 12;
  if (!back || x >= back.right + 12 || y >= back.bottom + 12) return { x, y, w, h };
  if (back.bottom + 12 - y <= 24 && back.bottom + 12 + h <= vh - 8) return { x, y: back.bottom + 12, w, h };
  const top = Math.ceil(back.bottom + 12), left = Math.ceil(back.right + 12);
  const availH = vh - top - 16;
  const wBelow = Math.min(maxW, availH * aspect), wBeside = Math.min(vw - left - 16, maxH * aspect);
  if (wBelow >= wBeside) return { x: (vw - wBelow) / 2, y: top + (availH - wBelow / aspect) / 2, w: wBelow, h: wBelow / aspect };
  return { x: Math.max(left, (vw - wBeside) / 2), y: (vh - wBeside / aspect) / 2 + 12, w: wBeside, h: wBeside / aspect };
}

function zoomCamera(id) {
  const zb = target(id).zoom, r = panelRect(id), u = view.u, d = u * view.dpr;
  const k = Math.max(1, Math.floor(d * Math.min(r.w / (u * zb.w), r.h / (u * zb.h)))) / d;
  return {
    k,
    tx: snap(r.x + r.w / 2 - k * u * (zb.x + zb.w / 2)),
    ty: snap(r.y + r.h / 2 - k * u * (zb.y + zb.h / 2)),
  };
}

function animate(key, ms, fn) {
  stop(key);
  const start = performance.now();
  const step = (now) => {
    const p = ms > 1 ? Math.min(1, (now - start) / ms) : 1;
    anims[key] = p < 1 ? { id: requestAnimationFrame(step), end: () => fn(1) } : null;
    fn(p);
  };
  step(start);
}

function stop(key) {
  const a = anims[key];
  cancelAnimationFrame(a?.id);
  anims[key] = null;
  return a;
}

function animateCamera(to, ms, onStep) {
  const from = { ...view };
  animate("cam", ms, (p) => {
    const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    const k = from.k * Math.pow(to.k / from.k, e);
    const lin = (k - from.k) / (to.k - from.k || 1);
    setCamera(ms > 1 ? { tx: from.tx + (to.tx - from.tx) * lin, ty: from.ty + (to.ty - from.ty) * lin, k } : to);
    onStep(p);
  });
}

function placeDetail(id, settled) {
  setBox(detail, panelRect(id));
  detail.style.transition = settled === 1 ? "opacity 260ms ease, transform 520ms cubic-bezier(.2,.7,.2,1)" : "none";
  detail.style.transform = settled || narrowPanels() ? "none" : `skewY(${target(id).detail.skewY}deg) scale(0.97)`;
}

function mountDetail(id) {
  const r = panelRect(id);
  openView?.stop?.();
  openView = VIEWS[id](site.sections[id], site.name);
  detail.className = openView.cls + (detail.classList.contains("on") ? " on" : "");
  const back = backBtn.getBoundingClientRect();
  openView.mount(detail, {
    ...r,
    avoid: { x: back.left - r.x, y: back.top - r.y, w: back.width, h: back.height },
    dark: root.dataset.theme === "dark",
    reduced: state.reduced,
    narrow: narrowPanels(),
    touch: touchQuery.matches,
    engine, guyImg: imgs[0], name: site.name,
    state: (viewState[id] ??= {}),
  });
  detail.setAttribute("aria-labelledby", "detail-title");
}

function panes() {
  const out = new Map(), seen = {};
  for (const el of detail.querySelectorAll("[class]")) {
    const cls = el.classList[0];
    if (!cls) continue;
    seen[cls] = (seen[cls] ?? -1) + 1;
    out.set(`${cls}#${seen[cls]}`, el);
  }
  return out;
}

function scheduleRemount() {
  clearTimeout(remount);
  remount = setTimeout(() => {
    if (!zoomed) return;
    const hadFocus = detail.contains(document.activeElement);
    const tops = new Map([...panes()].map(([key, el]) => [key, el.scrollTop]));
    mountDetail(zoomed);
    for (const [key, el] of panes()) if (tops.get(key) > 0) el.scrollTop = tops.get(key);
    if (hadFocus) detail.querySelector(".detail-focus")?.focus({ preventScroll: true });
  }, 120);
}

function openSection(id, instant) {
  if (zoomed === id) return;
  instant ||= state.reduced;
  clearTimeout(closing);
  zoomed = id;
  stage.classList.add("zoomed");
  root.classList.add("zoomed");
  hideCaption();
  hideNote();
  state.hover = null;
  state.markers.hidden = true;
  canvas.style.cursor = "";
  if (location.pathname !== `${BASE}/${id}`) history.pushState({ id }, "", `${BASE}/${id}`);
  document.title = `${site.sections[id].title} · ${site.name}`;
  backBtn.hidden = false;
  placeDetail(id, 0);
  detail.classList.remove("on");
  mountDetail(id);
  detail.hidden = false;
  let shown = false;
  animateCamera(zoomCamera(id), instant ? 0 : 780, (p) => {
    if (p <= 0.72 || shown || zoomed !== id) return;
    shown = true;
    requestAnimationFrame(() => {
      placeDetail(id, 1);
      detail.classList.add("on");
      (detail.querySelector(".detail-focus") || detail).focus({ preventScroll: true });
    });
  });
}

function closeSection(keyboard, fromHistory) {
  const id = zoomed, instant = state.reduced;
  if (!id) return;
  zoomed = null;
  root.classList.remove("zoomed");
  clearTimeout(remount);
  openView.stop?.();
  openView = null;
  engine.pinScreen(null);
  if (!fromHistory && location.pathname !== `${BASE}/`) history.pushState({}, "", `${BASE}/`);
  document.title = site.name;
  detail.classList.remove("on");
  placeDetail(id, 0.5);
  backBtn.hidden = true;
  stop("cam");
  clearTimeout(closing);
  closing = setTimeout(() => {
    detail.hidden = true;
    detail.innerHTML = "";
    animateCamera(view.home, instant ? 0 : 620, (p) => {
      if (p < 1) return;
      stage.classList.remove("zoomed");
      state.markers.hidden = false;
      if (keyboard) hitEl(id).focus({ preventScroll: true });
    });
  }, instant ? 0 : 160);
}

function routeFromPath() {
  const path = BASE && location.pathname.startsWith(`${BASE}/`) ? location.pathname.slice(BASE.length) : location.pathname;
  const seg = path.split("/").find(Boolean);
  return Object.keys(VIEWS).includes(seg) && seg;
}

function pickTarget(cx, cy, touch) {
  const p = toBase(cx, cy);
  let id = engine.hitTest(p.x, p.y);
  if (touch && id === "drawer" && state.drawerOpen) {
    let best = Infinity;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const near = engine.hitTest(p.x + dx, p.y + dy);
      if (near && target(near).inDrawer && dx * dx + dy * dy < best) {
        best = dx * dx + dy * dy;
        id = near;
      }
    }
  }
  if (touch && !id) id = scene.targets.find((t) => {
    if (!t.minTouch) return false;
    const b = engine.targetBox(t.id);
    const pad = Math.max(0, (t.minTouch / (view.u * view.k) - Math.min(b.w, b.h)) / 2);
    return p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
  })?.id;
  return id;
}

function blankArt(t, e) {
  if (!t.matches(".pv > canvas.art")) return false;
  const r = t.getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) * t.width) / r.width), y = Math.floor(((e.clientY - r.top) * t.height) / r.height);
  return t.getContext("2d").getImageData(x, y, 1, 1).data[3] === 0;
}

const isTouch = (e) => (e.pointerType || lastPointer) === "touch";

function emptyTap(e) {
  if (e.detail === 0) return;
  if (isTouch(e) || touchQuery.matches) {
    const p = toBase(e.clientX, e.clientY);
    engine.reveal(p.x, p.y);
  } else guy.fetchBall(e.clientX, e.clientY);
}

function wireInput() {
  stage.addEventListener("pointermove", (e) => {
    if (zoomed || e.pointerType === "touch") return;
    const id = pickTarget(e.clientX, e.clientY);
    if (id === state.hover) return;
    state.hover = id;
    canvas.style.cursor = id ? "pointer" : "";
    if (id) showCaption(id);
    else hideCaption();
  });
  stage.addEventListener("pointerleave", () => {
    state.hover = null;
    hideCaption();
  });
  stage.addEventListener("pointerdown", (e) => (lastPointer = e.pointerType));
  document.addEventListener("click", (e) => {
    const el = e.target;
    if (zoomed) {
      if (backBtn.contains(el)) return closeSection(e.detail === 0);
      if (String(getSelection()) || (detail.contains(el)
        ? !detail.classList.contains("on") || !(el.matches("#detail, .pv, .badge-row, .badge-unit, .card-stage") || blankArt(el, e))
        : el.closest?.("a, button, .guy"))) return;
      return closeSection();
    }
    if (busy()) return;
    if (el === canvas) {
      const touch = isTouch(e), id = pickTarget(e.clientX, e.clientY, touch);
      if (!id) {
        if (noteId) return hideNote();
        const idle = !state.drawerOpen && !armed;
        if (state.drawerOpen) setDrawer(false);
        armed = null;
        hideCaption();
        if (idle) emptyTap(e);
        return;
      }
      const t = target(id);
      if (noteId && !t.inDrawer && noteId !== id) hideNote();
      if (state.drawerOpen && !t.inDrawer && t.action !== "drawer" && t.action !== "theme" && !t.route) setDrawer(false);
      if (touch && t.route && armed !== id) {
        armed = state.hover = id;
        showCaption(id, true);
        return dismissHint();
      }
      armed = null;
      return activate(id);
    }
    if (note.contains(el)) return;
    if ([stage, world, document.body, root].includes(el) && !armed && !noteId && !state.drawerOpen) emptyTap(e);
    const hit = el.closest?.(".hit");
    if (armed && !hit) {
      armed = state.hover = null;
      hideCaption();
    }
    if (noteId) {
      if (!hit || !(target(hit.dataset.target).inDrawer || hit.dataset.target === noteId)) hideNote();
    } else if (state.drawerOpen && !hit && !el.closest?.(".guy")) setDrawer(false);
  });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const id = noteId;
    if (zoomed) closeSection(true);
    else if (id) {
      hideNote();
      hitEl(id).focus();
    } else if (state.drawerOpen) {
      setDrawer(false);
      hitEl("drawer").focus();
    }
  });
  addEventListener("popstate", () => {
    const route = routeFromPath();
    if (route) openSection(route);
    else closeSection(false, true);
  });
  addEventListener("resize", layout);
  reducedQuery.onchange = touchQuery.onchange = syncMedia;
  matchMedia("(prefers-color-scheme: dark)").onchange = (e) => {
    if (store("theme")) return;
    root.dataset.theme = e.matches ? "dark" : "light";
    engine.setTheme(e.matches);
    if (zoomed) scheduleRemount();
  };
}

function frame() {
  requestAnimationFrame(frame);
  if (plain()) return;
  engine.draw(performance.now());
}

const textBtn = $("#text-toggle");
const plain = () => root.classList.contains("plain");
let booted = false;
const start = () => booted || ((booted = true), boot());
textBtn.onclick = () => {
  root.classList.toggle("plain");
  store("view", plain() ? "text" : "desk");
  scrollTo(0, 0);
  if (plain()) return;
  if (root.classList.contains("scene-ready")) layout();
  start();
};
if (!plain()) start();
else if (routeFromPath()) document.getElementById(routeFromPath())?.scrollIntoView();
