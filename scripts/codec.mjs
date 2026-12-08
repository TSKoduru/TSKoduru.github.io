// Context-mixing compressor: hashed order-N, word, column and sparse contexts plus a match model, mixed by
// three logistic mixers and refined by two SSE stages. Integer-only maths, so every JS engine decodes alike.
const TBITS = 22, MASK = (1 << TBITS) - 1;
const ORDERS = [1, 2, 3, 4, 5, 6, 8];
const NC = ORDERS.length + 10, NI = NC * 2 + 2;

const SQ = new Int32Array(4096);
const KNOTS = [1, 2, 3, 6, 10, 16, 27, 45, 73, 120, 194, 310, 488, 747, 1101, 1546, 2047, 2549, 2994, 3348, 3607, 3785, 3901, 3975, 4024, 4050, 4068, 4079, 4085, 4089, 4092, 4093, 4094];
for (let i = 1; i < 4095; i++) {
  const d = i - 2048, w = d & 127, j = (d >> 7) + 16;
  SQ[i] = (KNOTS[j] * (128 - w) + KNOTS[j + 1] * w + 64) >> 7;
}
const squash = (d) => (d > 2046 ? 4095 : d < -2046 ? 1 : SQ[d + 2048]);
const ST = new Int16Array(4096).fill(2047);
for (let d = 2046, p = 4095; d >= -2047; d--) for (const v = squash(d); p > v; p--) ST[p] = d + 1;
ST.fill(-2047, 0, squash(-2047) + 1);
const clamp = (v) => Math.max(-2047, Math.min(2047, Math.trunc(v)));
const H = (a, b) => (Math.imul(a ^ (a >>> 15), 0x2c1b3c6d) + Math.imul(b + 1, 0x297a2d39)) | 0;
const isWord = (c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95;

function model() {
  const table = () => Array.from({ length: NC }, () => new Uint16Array(1 << TBITS).fill(32768));
  const fast = table(), slow = table();
  const cnt = Array.from({ length: NC }, () => new Uint8Array(1 << TBITS));
  const chk = Array.from({ length: NC }, () => new Uint8Array(1 << TBITS));
  const RATE = Int32Array.from({ length: 256 }, (_, n) => Math.floor(32768 / (n + 1.5)));
  const mixers = [256, 2048, 65536].map((n) => new Int32Array(n * NI).fill(4096));
  const FW = new Int32Array(256 * 3).fill(21845);
  const x = new Int32Array(NI), idx = new Int32Array(NC), hs = new Int32Array(NC);
  const sel = [0, 0, 0], s = [0, 0, 0], p = [0, 0, 0];
  const A1 = new Uint16Array(65536 * 33), A2 = new Uint16Array(65536 * 33);
  for (let i = 0; i < A1.length; i++) A1[i] = A2[i] = squash(((i % 33) - 16) * 128) * 16;
  const MM = new Uint16Array(128).fill(32768), MN = new Uint8Array(128);
  const hist = [], last = new Int32Array(1 << 20);
  let c0 = 1, c4 = 0, bp = 0, word = 0, word1 = 0, mptr = 0, mlen = 0, mbit = 0, mctx = -1, msel = 0;
  let lineStart = 0, prevLine = 0, indent = 0, lineWord = 0, fws = 0, pfin = 0, pf = 0, ai1 = 0, ai2 = 0, aw = 0;

  function byteDone(c) {
    const n = hist.push(c);
    c4 = (c4 << 8) | c;
    let k = 0;
    for (const o of ORDERS) {
      let h = o * 77;
      for (let j = 1; j <= o && j <= n; j++) h = H(h, hist[n - j]);
      hs[k++] = h;
    }
    const w = isWord(c);
    if (w) word = H(word, c);
    else if (word) (word1 = word), (word = 0);
    if (c === 10) (prevLine = lineStart), (lineStart = n);
    const col = n - lineStart, above = prevLine + col < lineStart ? hist[prevLine + col] : 0;
    if (c === 32 && col === indent + 1) indent = col;
    if (c === 10) (indent = 0), (lineWord = 0);
    else if (!lineWord && !w && word1 && col > indent) lineWord = word1;
    hs[k++] = H(word, 991);
    hs[k++] = H(H(word, word1), 997);
    hs[k++] = H(c, H(hist[n - 3] | 0, 1009));
    hs[k++] = H(H(above, Math.min(col, 40)), 1013 + c);
    hs[k++] = H(c4 & 0xffff00, 1019);
    hs[k++] = 1031;
    hs[k++] = H(H(indent, lineWord), 1049 + c);
    hs[k++] = H(c4 & 0xffff0000, 1039);
    hs[k++] = H(c4 & 0xff00, 1033);
    hs[k++] = H(H(word, c4 & 0xff), 1051);
    if (mlen && hist[mptr] === c) mlen++, mptr++;
    else mlen = 0;
    if (n >= 6) {
      let h = 0;
      for (let j = 1; j <= 6; j++) h = H(h, hist[n - j]);
      h &= (1 << 20) - 1;
      if (!mlen && last[h]) {
        mptr = last[h];
        while (mlen < n - mptr && mlen < 60 && hist[mptr - mlen - 1] === hist[n - mlen - 1]) mlen++;
        if (!mlen) mptr = 0;
      }
      last[h] = n;
    }
  }

  function predict() {
    for (let i = 0; i < NC; i++) {
      const j = (idx[i] = (hs[i] + Math.imul(c0, 0x9e3779b1)) & MASK);
      const k = (((hs[i] >>> 24) ^ c0 ^ (c0 >> 8)) & 255) | 1;
      if (chk[i][j] !== k) (chk[i][j] = k), (cnt[i][j] = 0), (fast[i][j] = slow[i][j] = 32768);
      const known = cnt[i][j] > 0;
      x[2 * i] = known ? ST[fast[i][j] >> 4] : 0;
      x[2 * i + 1] = known ? ST[slow[i][j] >> 4] : 0;
    }
    mctx = -1;
    msel = 0;
    x[NI - 2] = 0;
    if (mlen && (hist[mptr] + 256) >> (8 - bp) === c0) {
      mbit = (hist[mptr] >> (7 - bp)) & 1;
      mctx = Math.min(mlen, 63) * 2 + mbit;
      x[NI - 2] = mbit ? ST[MM[mctx] >> 4] : -ST[MM[mctx] >> 4];
      msel = Math.min(15, mlen);
    }
    x[NI - 1] = 256;
    sel[0] = c0 * NI;
    sel[1] = (msel * 8 + bp + 128 * Math.min(15, (c4 & 255) >> 4)) * NI;
    sel[2] = (c4 & 0xffff) * NI;
    for (let m = 0; m < 3; m++) {
      let d = 0;
      for (let i = 0; i < NI; i++) d += x[i] * mixers[m][sel[m] + i];
      s[m] = clamp(d / 65536);
      p[m] = squash(s[m]);
    }
    fws = c0 * 3;
    const sf = clamp((s[0] * FW[fws] + s[1] * FW[fws + 1] + s[2] * FW[fws + 2]) / 65536);
    pfin = squash(sf);
    const q = (sf + 2048) * 32, lo = q >> 12;
    aw = q & 4095;
    ai1 = (((c4 & 0xff) << 8) | c0) * 33 + lo;
    ai2 = ((H(c4 & 0xffff, c0) >>> 16) % 65536) * 33 + lo;
    const pa1 = (A1[ai1] * (4096 - aw) + A1[ai1 + 1] * aw) >> 16;
    const pa2 = (A2[ai2] * (4096 - aw) + A2[ai2 + 1] * aw) >> 16;
    pf = Math.max(1, Math.min(4095, (pfin * 2 + pa1 + pa2) >> 2));
    return pf;
  }

  function update(y) {
    const ef = Math.round(((y << 12) - pfin) * 0.2);
    for (let m = 0; m < 3; m++) FW[fws + m] += (s[m] * ef) >> 10;
    for (let m = 0; m < 3; m++) {
      const e = Math.round(((y << 12) - p[m]) * 0.5), w = mixers[m], o = sel[m];
      for (let i = 0; i < NI; i++) w[o + i] += (x[i] * e) >> 10;
    }
    const t = y ? 65535 : 0;
    for (let i = 0; i < NC; i++) {
      const j = idx[i], n = cnt[i][j];
      fast[i][j] += ((t - fast[i][j]) * RATE[Math.min(n, 2)]) >> 15;
      slow[i][j] += ((t - slow[i][j]) * RATE[n]) >> 15;
      if (n < 255) cnt[i][j] = n + 1;
    }
    if (mctx >= 0) {
      const n = MN[mctx];
      MM[mctx] += (((y === mbit ? 65535 : 0) - MM[mctx]) * RATE[n]) >> 15;
      if (n < 255) MN[mctx] = n + 1;
    }
    for (const [A, i] of [[A1, ai1], [A2, ai2]]) {
      A[i] += ((t - A[i]) * (4096 - aw)) >> 16;
      A[i + 1] += ((t - A[i + 1]) * aw) >> 16;
    }
    c0 = (c0 << 1) | y;
    if (++bp === 8) byteDone(c0 & 255), (c0 = 1), (bp = 0);
  }
  return { predict, update };
}

const split = (x1, x2, p) => x1 + (x2 - x1 >>> 12) * p + ((((x2 - x1) & 4095) * p) >>> 12);

export function compress(data) {
  const m = model(), out = [];
  let x1 = 0, x2 = 0xffffffff;
  for (const c of data)
    for (let b = 7; b >= 0; b--) {
      const y = (c >> b) & 1, xm = split(x1, x2, m.predict());
      y ? (x2 = xm) : (x1 = xm + 1);
      m.update(y);
      while (((x1 ^ x2) & 0xff000000) === 0) out.push(x2 >>> 24), (x1 = (x1 << 8) >>> 0), (x2 = ((x2 << 8) | 255) >>> 0);
    }
  out.push(x1 >>> 24, (x1 >>> 16) & 255, (x1 >>> 8) & 255, x1 & 255);
  return Uint8Array.from(out);
}

export function decompress(src, size) {
  const m = model(), out = new Uint8Array(size);
  let x1 = 0, x2 = 0xffffffff, x = 0, pos = 0;
  const next = () => src[pos++] | 0;
  for (let i = 0; i < 4; i++) x = ((x << 8) | next()) >>> 0;
  for (let i = 0; i < size; i++)
    for (let b = 0; b < 8; b++) {
      const xm = split(x1, x2, m.predict()), y = x <= xm ? 1 : 0;
      y ? (x2 = xm) : (x1 = xm + 1);
      m.update(y);
      out[i] = (out[i] << 1) | y;
      while (((x1 ^ x2) & 0xff000000) === 0) (x1 = (x1 << 8) >>> 0), (x2 = ((x2 << 8) | 255) >>> 0), (x = ((x << 8) | next()) >>> 0);
    }
  return out;
}
