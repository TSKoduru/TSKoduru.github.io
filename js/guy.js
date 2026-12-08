const FW = 23, FH = 34, HW = 18, HH = 16, GX = 16, DOG_CX = 9, RUN_CX = DOG_CX - 3;
const STEAM_X = [2, 3, 2, 1, 2, 3];
const TW = 22, TH = 13, TRICK_W = [20, 20, 22, 22, 22];
const TRICK_MS = { zoomies: 4200, chase: 2200, roll: 2900 };

const DAY = { l: 64, b: 3, w: 39, h: 34, dog: [0, 18, 17, 1], guy: [18, 21, 0, 1] };
const NIGHT = { l: 0, b: 0, w: 66, h: 32, dog: [0, 24, 18, 5], guy: [26, 40, 14, 14] };

const BALL = [".KK.", "KYWK", "KYGK", ".KK."];
const BALL_C = { K: "#1E1B18", Y: "#C9DB46", W: "#F1F5C2", G: "#93A935" };
const Z_BIG = ["KKKK", "..K.", ".K..", "KKKK"];
const Z_SMALL = ["KKK", "..K", ".K.", "KKK"];
const WOOF = ["................K.K", "K...K..K...K...K..K", "K.K.K.K.K.K.K.KKK.K", "K.K.K.K.K.K.K..K...", ".K.K...K...K...K..K"];

const ease = (q) => (q < 0.5 ? 2 * q * q : 1 - 2 * (1 - q) * (1 - q));

const paint = (ctx, rows, x, y, colors, px = 1) => rows.forEach((r, yy) => [...r].forEach((ch, xx) => {
  if (!colors[ch]) return;
  ctx.fillStyle = colors[ch];
  ctx.fillRect(x + xx * px, y + yy * px, px, px);
}));

export function initGuy(root, imgs, site, state) {
  const [guyImg, dogImg, bedImg, dogBedImg, tricksImg] = imgs;
  const cv = root.querySelector("canvas"), g = cv.getContext("2d");
  const reduced = () => state.reduced;
  const who = {};
  for (const [k, c] of [["guy", site.guy], ["dog", site.husky]]) {
    const btn = root.querySelector(`[data-who="${k}"]`);
    who[k] = { btn, c, bubble: btn.querySelector(".guy-bubble") };
    btn.onclick = () => say(k);
  }
  const t0 = performance.now(), rand = (a, b) => a + Math.random() * (b - a);
  let day, L, scale = 3, frames = 0, up = 1, ticks = 0, steam = 0;
  let blinkUntil = 0, nextBlink = t0 + rand(1500, 4000), sipUntil = 0, nextSip = t0 + rand(5000, 9000);
  let dogBlinkUntil = 0, nextDogBlink = t0 + rand(2000, 5000), wagUntil = 0, nextWag = t0 + rand(3000, 6000);
  let tongueUntil = 0, nextTongue = t0 + rand(9000, 14000), trick = null, nextTrick = t0 + rand(7000, 12000), lastTrick;
  let fetching = null;
  const fly = document.body.appendChild(document.createElement("canvas")), fg = fly.getContext("2d");
  fly.className = "ball-fly";
  fly.setAttribute("aria-hidden", "true");

  const hide = (w) => { w.bubble.classList.remove("on"); w.hideAt = 0; };

  function setMode(d) {
    day = d;
    L = d ? DAY : NIGHT;
    trick = fetching = null;
    cv.width = L.w + L.l;
    cv.height = L.h + L.b;
    for (const w of Object.values(who)) {
      hide(w);
      w.said = -1;
      w.btn.setAttribute("aria-label", d ? w.c.label : w.c.sleepLabel);
    }
    resize(scale);
  }

  function resize(s) {
    scale = s;
    Object.assign(cv.style, {
      width: `${cv.width * s}px`, height: `${cv.height * s}px`,
      marginLeft: `${-L.l * s}px`, marginBottom: `${-L.b * s}px`,
    });
    root.style.setProperty("--gp", `${s}px`);
    for (const k in who) {
      const [x, w, top, tip] = L[k], b = who[k];
      Object.assign(b.btn.style, { left: `${x * s}px`, width: `${w * s}px`, top: `${top * s}px` });
      b.btn.style.setProperty("--tip", `${tip * s}px`);
      b.tip = tip * s;
    }
  }

  function sprite(f, cx, bottom, left) {
    const w = TRICK_W[f], x = Math.round(cx - w / 2);
    g.save();
    g.translate(left ? x : x + w, Math.round(bottom) - TH);
    if (!left) g.scale(-1, 1);
    g.drawImage(tricksImg, f * TW, 0, w, TH, 0, 0, w, TH);
    g.restore();
  }

  const gallop = (cx, left, dy = 0) => sprite(1 - up, cx, FH + dy - up, left);

  function drawTrick(now) {
    const t = now - trick.t0, p = Math.min(1, t / trick.ms);
    if (trick.kind === "roll") return sprite(t < 450 || t > trick.ms - 450 ? 2 : Math.floor(t / 240) % 2 ? 4 : 3, DOG_CX - 3, FH, true);
    if (trick.kind === "chase") {
      const th = 6 * Math.PI * (p - Math.sin(2 * Math.PI * p) / (2 * Math.PI));
      return gallop(RUN_CX - 3 + 3 * Math.cos(th), Math.sin(th) > 0, Math.sin(th));
    }
    const far = DOG_CX - 50, run = RUN_CX - far;
    if (p < 0.42) return gallop(RUN_CX - run * ease(p / 0.42), true);
    if (p < 0.5) return sprite(1, far, FH, p < 0.46);
    const q = (p - 0.5) / 0.5, x = RUN_CX - run * (1 - q) * (1 - q);
    const air = q > 0.22 && q < 0.48 ? Math.sin((Math.PI * (q - 0.22)) / 0.26) : 0;
    const lift = Math.round(air * 7);
    sprite(air || up ? 0 : 1, x, FH - lift - (air ? 0 : up), false);
    if (q > 0.06 && q < 0.66) woof(x + 5, FH - TH - 3 - lift);
  }

  function woof(tipX, tipY) {
    const css = getComputedStyle(document.documentElement), ink = css.getPropertyValue("--ink").trim();
    const w = 25, h = 9, x = Math.max(-DAY.l, Math.min(DAY.w - w, Math.round(tipX) - w + 4)), y = tipY - h - 2;
    g.fillStyle = ink;
    g.fillRect(x, y, w, h);
    g.fillRect(x + w - 4, y + h, 1, 1);
    g.fillRect(x + w - 3, y + h + 1, 1, 1);
    g.fillStyle = css.getPropertyValue("--bg").trim();
    g.fillRect(x + 1, y + 1, w - 2, h - 2);
    paint(g, WOOF, x + 3, y + 2, { K: ink });
  }

  function startTrick(now) {
    const kinds = Object.keys(TRICK_MS).filter((k) => k !== lastTrick);
    lastTrick = kinds[Math.floor(Math.random() * kinds.length)];
    trick = { kind: lastTrick, t0: now, ms: TRICK_MS[lastTrick] };
    nextTrick = now + trick.ms + rand(18000, 32000);
  }

  function endTrick(now) {
    if (trick?.kind === "roll") wagUntil = now + 1200;
    else if (trick) tongueUntil = now + 2600;
    trick = null;
  }

  function fetchBall(cx, cy) {
    if (!day || reduced() || fetching) return;
    const now = performance.now();
    endTrick(now);
    const r = cv.getBoundingClientRect();
    const at = (cx - r.left) / scale - DAY.l, lo = 12 - DAY.l;
    const rest = Math.round(at + 24 < lo ? lo + rand(0, 14) : Math.min(DOG_CX - 26, at + 24));
    const land = rest + (at < rest ? -8 : 8);
    const x0 = cx - 2 * scale, y0 = cy - 2 * scale;
    const x1 = r.left + (DAY.l + land) * scale, y1 = r.top + (FH - 4) * scale;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const ms = Math.min(1150, Math.max(550, 450 + 0.45 * dist));
    const run = (fetching = { rest, land, landAt: now + ms });
    wagUntil = now + ms + 160;
    nextTrick = Math.max(nextTrick, now + ms + 12000);
    const dpr = devicePixelRatio, lift = 30 + 0.22 * dist;
    fly.width = Math.round(innerWidth * dpr);
    fly.height = Math.round(innerHeight * dpr);
    const step = (t) => {
      fg.clearRect(0, 0, fly.width, fly.height);
      const q = (t - now) / ms;
      if (fetching !== run || q >= 1) return;
      const px = Math.max(1, Math.round(scale * dpr));
      const x = x0 + (x1 - x0) * q, y = y0 + (y1 - y0) * q - 4 * lift * q * (1 - q);
      paint(fg, BALL, Math.round((x * dpr) / px) * px, Math.round((y * dpr) / px) * px, BALL_C, px);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function drawFetch(now) {
    const f = fetching, t = now - f.landAt, run = t - 160;
    const stand = f.rest + 11, d = RUN_CX - stand, go = Math.max(450, d * 16), back = go * 1.1;
    const ball = (x, y) => paint(g, BALL, x, y, BALL_C);
    const mouth = (cx, left, lift) => {
      const x = Math.round(cx - 10);
      ball(left ? x - 1 : x + 17, FH - lift - TH + 4);
    };
    let bx = f.rest, by = FH - 4;
    if (t < 520) {
      const q = t / 520;
      bx = Math.round(f.land + (f.rest - f.land) * (1 - (1 - q) ** 2));
      by -= Math.round(q < 0.5 ? 4 * Math.sin((Math.PI * q) / 0.5) : q < 0.8 ? 1.5 * Math.sin((Math.PI * (q - 0.5)) / 0.3) : 0);
    }
    if (run < go + 190) ball(bx, by);
    if (run < 0) return false;
    if (run < go) {
      gallop(RUN_CX - d * ease(run / go), true);
      return true;
    }
    if (run < go + 380) {
      sprite(1, stand, FH, true);
      if (run >= go + 190) mouth(stand, true, 0);
      return true;
    }
    if (run < go + 380 + back) {
      const cx = stand + d * ease((run - go - 380) / back);
      gallop(cx, false);
      mouth(cx, false, up);
      return true;
    }
    const after = run - go - 380 - back;
    if (after > 3200) {
      fetching = null;
      tongueUntil = now + 2000;
      return false;
    }
    if (after < 40) wagUntil = now + 1600;
    ball(-5, FH - 4);
    f.woof = after < 1300;
    return false;
  }

  function zees(x0, y0, count, life, rise, phase, dark) {
    const still = reduced();
    for (let k = 0; k < count; k++) {
      const age = still ? (k + 1) / (count + 1) : ((ticks + phase) / life + k / count) % 1;
      const a = still ? 0.8 : Math.min(1, age * 4) * (1 - age) * 1.6;
      paint(g, age > 0.45 ? Z_BIG : Z_SMALL, x0 + Math.round(age * rise * 0.6), y0 - Math.round(age * rise),
        { K: dark ? `rgba(232,227,214,${a})` : `rgba(43,38,32,${a})` });
    }
  }

  function draw(now) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    const dark = document.documentElement.dataset.theme === "dark";
    if (!day) {
      g.drawImage(dogBedImg, 0, 18);
      g.drawImage(bedImg, 26, 9);
      zees(48, 10, 3, 26, 11, 0, dark);
      zees(10, 15, 2, 34, 7, 13, dark);
      return;
    }
    g.setTransform(1, 0, 0, 1, DAY.l, 0);
    const sip = now < sipUntil;
    if (!fetching || now < fetching.landAt || !drawFetch(now)) {
      if (trick) drawTrick(now);
      else g.drawImage(dogImg, (now < wagUntil ? (ticks % 2 ? 2 : 0) : now < dogBlinkUntil ? 1 : now < tongueUntil ? 3 : 0) * HW, 0, HW, HH, 0, FH - HH, HW, HH);
    }
    g.drawImage(guyImg, ((sip ? 2 : 0) + (now < blinkUntil)) * FW, 0, FW, FH, GX, 0, FW, FH);
    if (fetching?.woof) woof(DOG_CX + 4, FH - HH - 1);
    if (sip || reduced()) return;
    for (let k = 0; k < 3; k++) {
      const age = (steam + k * 2) % 6;
      g.fillStyle = dark ? `rgba(200,212,232,${0.45 - age * 0.06})` : `rgba(140,128,112,${0.55 - age * 0.07})`;
      g.fillRect(GX + STEAM_X[(age + k) % 6], 15 - age, 1, 1);
    }
  }

  function tick() {
    const now = performance.now(), still = reduced(), d = state.themeTo !== 1;
    if (d !== day) setMode(d);
    up = ++frames % 2 ? 0 : 1;
    if (trick && (still || now - trick.t0 >= trick.ms)) endTrick(now);
    if (still) fetching = null;
    else if (day && !trick && !fetching && now > nextTrick && now > who.dog.hideAt) startTrick(now);
    if (frames % 2) return draw(now);
    ticks++;
    if (!still && day) {
      if (now > nextBlink) { blinkUntil = now + 140; nextBlink = now + rand(3000, 6000); }
      if (now > nextSip && now > who.guy.hideAt) {
        sipUntil = now + 1800;
        nextSip = now + rand(12000, 17000);
        blinkUntil = now + 900;
      }
      if (now > nextDogBlink) { dogBlinkUntil = now + 160; nextDogBlink = now + rand(3500, 7000); }
      if (now > nextWag) { wagUntil = now + 1100; nextWag = now + rand(8000, 14000); }
      if (now > nextTongue) { tongueUntil = now + 2400; nextTongue = now + rand(15000, 24000); }
      steam++;
    }
    for (const k in who) if (who[k].hideAt && now > who[k].hideAt) hide(who[k]);
    draw(now);
  }

  function say(k) {
    const w = who[k], lines = day ? w.c.lines : w.c.sleepLines, now = performance.now();
    w.said = (w.said + 1) % lines.length;
    w.bubble.textContent = lines[w.said];
    w.bubble.style.maxWidth = `${Math.max(80, w.btn.getBoundingClientRect().left + w.tip - 8)}px`;
    w.bubble.classList.add("on");
    w.hideAt = now + 3200;
    hide(who[k === "guy" ? "dog" : "guy"]);
    if (day) {
      if (k === "dog") endTrick(now);
      else sipUntil = 0;
      if (!reduced()) wagUntil = now + (k === "dog" ? 2000 : 1600);
    }
    draw(now);
  }

  setMode(state.themeTo !== 1);
  draw(0);
  setInterval(tick, 80);
  root.hidden = false;
  return { resize, fetchBall };
}
