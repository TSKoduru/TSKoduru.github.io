import * as THREE from 'three';
import { SKY } from './weather.js';

const DW = 2.32;
const DD = 1.08;
const TOP = 0.76;
const TH = 0.07;

const WATER = {
  clear: ['#6e98ae', '#163246'],
  overcast: ['#7e9096', '#182e38'],
  fog: ['#c9cbc4', '#3e4846'],
  rain: ['#4d6270', '#101820'],
};
const LAGOON = {
  clear: ['#7aa8a4', '#14383c'],
  overcast: ['#8aa29c', '#163438'],
  fog: ['#d0d2cb', '#45504c'],
  rain: ['#5d7874', '#102428'],
};

export function createWorld(site) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf3ecdd);

  const hemi = new THREE.HemisphereLight(0xfff6ea, 0xe4d5c0, 2.15);
  const sun = new THREE.DirectionalLight(0xfff1d8, 2.45);
  sun.position.set(-3.2, 6.2, 2.4);
  const fill = new THREE.DirectionalLight(0xf0d8b4, 0.55);
  fill.position.set(2.4, 3.2, -2);
  scene.add(hemi, sun, fill);

  const root = new THREE.Group();
  scene.add(root);

  const lit = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });
  const flat = (color) => new THREE.MeshBasicMaterial({ color });
  const wood = lit(0xb5793e);
  const woodSide = lit(0x8d552c);
  const woodDark = lit(0x6a3e22);
  const metal = lit(0x2a2724);
  const plaster = lit(0xe4d3b8);
  const brass = lit(0xc6a15e);
  const brassDark = lit(0x8c6a32);
  const leaf = lit(0x3e6b45);
  const leafDark = lit(0x2c4e34);
  const potMat = lit(0xd7c3a4);
  const silver = lit(0xd5d0c8);
  const silverDark = lit(0xb7b2a9);

  const chans = [];
  function track(mat, colorFor) {
    chans.push({ mat, colorFor, cur: mat.color.clone(), tgt: mat.color.clone() });
  }
  function palette(table) {
    return (state) => new THREE.Color(table[state.kind][state.night ? 1 : 0]);
  }
  function shade(day, night, amount = 0.84) {
    const base = new THREE.Color(day);
    const dark = new THREE.Color(night);
    return (state) => {
      const c = base.clone();
      if (state.kind === 'fog') c.lerp(new THREE.Color(0xd5d3cc), 0.72);
      else if (state.kind === 'rain') c.lerp(new THREE.Color(0x6a726e), 0.38);
      else if (state.kind === 'overcast') c.lerp(new THREE.Color(0xb7b3aa), 0.28);
      if (state.night) c.lerp(dark, amount);
      return c;
    };
  }

  function box(parent, w, h, d, x, y, z, mat) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  function cyl(parent, rt, rb, h, seg, x, y, z, mat) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  function cone(parent, r, h, seg, x, y, z, mat) {
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  const tex = (canvas, repeat) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    if (repeat) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeat[0], repeat[1]);
    }
    return t;
  };

  function woodGrain() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 32;
    const g = c.getContext('2d');
    g.fillStyle = '#c4844a';
    g.fillRect(0, 0, 64, 32);
    for (let y = 0; y < 32; y += 1) {
      g.fillStyle = y % 5 === 0 ? '#8d552c' : '#d39a5c';
      g.globalAlpha = y % 5 === 0 ? 0.55 : 0.28;
      g.fillRect(0, y, 64, 1);
    }
    return tex(c, [2.4, 1.2]);
  }
  const woodTop = new THREE.MeshLambertMaterial({ map: woodGrain(), color: 0xffffff, flatShading: true });

  function blob() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d');
    const rad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
    rad.addColorStop(0, 'rgba(48, 34, 22, 0.38)');
    rad.addColorStop(1, 'rgba(48, 34, 22, 0)');
    g.fillStyle = rad;
    g.fillRect(0, 0, 64, 64);
    return tex(c);
  }
  const blobMat = new THREE.MeshBasicMaterial({ map: blob(), transparent: true, depthWrite: false });
  function shadow(parent, x, z, sx, sz) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), blobMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.012, z);
    mesh.raycast = () => {};
    parent.add(mesh);
    return mesh;
  }

  const hullMat = new THREE.MeshBasicMaterial({ color: 0x1e4a31, side: THREE.BackSide });
  function hoverable(mesh, scale = 1.045) {
    const h = new THREE.Mesh(mesh.geometry, hullMat);
    h.scale.setScalar(scale);
    h.visible = false;
    h.raycast = () => {};
    mesh.add(h);
    mesh.userData.hull = h;
    if (mesh.material && mesh.material.emissive) {
      mesh.material = mesh.material.clone();
      mesh.material.emissive = new THREE.Color(0xffe6bf);
      mesh.material.emissiveIntensity = 0;
      mesh.userData.hoverLite = true;
    }
  }

  const picks = [];
  function tag(group, pick, yOff = 0) {
    group.userData.pick = pick;
    group.userData.baseY = group.position.y;
    group.userData.lift = 0;
    group.updateWorldMatrix(true, true);
    const focus = new THREE.Vector3();
    group.getWorldPosition(focus);
    focus.y += yOff;
    picks.push({ ...pick, group, focus, zoom: pick.zoom || 1.9 });
  }

  // Desk
  const topMats = [woodSide, woodSide, woodTop, woodDark, woodSide, woodSide];
  const top = new THREE.Mesh(new THREE.BoxGeometry(DW, TH, DD), topMats);
  top.position.set(0, TOP - TH / 2, 0);
  root.add(top);
  const legH = TOP - TH;
  const leg = (x, z) => box(root, 0.055, legH, 0.055, x, legH / 2, z, metal);
  const ix = DW / 2 - 0.1;
  const iz = DD / 2 - 0.09;
  leg(-ix, iz); leg(ix, iz); leg(-ix, -iz); leg(ix, -iz);
  box(root, DW - 0.22, 0.42, 0.035, 0, TOP - 0.28, DD / 2 - 0.04, woodDark);
  box(root, DW - 0.16, 0.74, 0.04, 0, 0.37, -DD / 2 + 0.03, woodDark);
  shadow(root, 0, 0.05, 2.5, 1.35);

  // Window fragment and Foster City
  const win = new THREE.Group();
  win.position.set(0.16, 1.26, -0.68);
  root.add(win);
  const OW = 1.02;
  const OH = 0.78;
  const FW = 2.15;
  const FH = 1.26;
  const sideW = (FW - OW) / 2;
  const bandH = (FH - OH) / 2;
  box(win, sideW, FH, 0.08, -(OW / 2 + sideW / 2), 0, 0, plaster);
  box(win, sideW, FH, 0.08, OW / 2 + sideW / 2, 0, 0, plaster);
  box(win, OW, bandH, 0.08, 0, OH / 2 + bandH / 2, 0, plaster);
  box(win, OW, bandH, 0.08, 0, -(OH / 2 + bandH / 2), 0, plaster);
  const frameMat = woodDark;
  box(win, OW + 0.08, 0.045, 0.05, 0, OH / 2 - 0.01, 0.05, frameMat);
  box(win, OW + 0.08, 0.045, 0.05, 0, -OH / 2 + 0.01, 0.05, frameMat);
  box(win, 0.045, OH, 0.05, -OW / 2 + 0.01, 0, 0.05, frameMat);
  box(win, 0.045, OH, 0.05, OW / 2 - 0.01, 0, 0.05, frameMat);
  box(win, 0.028, OH - 0.06, 0.04, 0, 0, 0.06, frameMat);
  box(win, OW - 0.08, 0.026, 0.04, 0, OH / 6, 0.06, frameMat);
  box(win, OW - 0.08, 0.026, 0.04, 0, -OH / 6, 0.06, frameMat);

  const skyMat = flat(0x8eb4d4);
  const bayMat = flat(0x6e98ae);
  const lagoonMat = flat(0x7aa8a4);
  const shoreMat = flat(0xc6b49a);
  const houseMat = flat(0xd2b394);
  const roofMat = flat(0x8c4636);
  const treeMat = flat(0x3e6b45);
  track(skyMat, palette(SKY));
  track(bayMat, palette(WATER));
  track(lagoonMat, palette(LAGOON));
  track(shoreMat, shade(0xc6b49a, 0x2a2622, 0.8));
  track(houseMat, shade(0xd2b394, 0x241e22));
  track(roofMat, shade(0x8c4636, 0x1a1214));
  track(treeMat, shade(0x3e6b45, 0x142018, 0.78));

  const dio = new THREE.Group();
  dio.position.set(0, -0.02, -0.16);
  dio.scale.set(0.82, 0.82, 1);
  win.add(dio);
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.64), skyMat);
  sky.position.set(0, 0.02, -0.28);
  dio.add(sky);
  box(dio, 1.2, 0.08, 0.02, 0, 0.16, -0.2, bayMat);
  box(dio, 1.2, 0.05, 0.02, 0, 0.2, -0.18, shoreMat);
  const houses = [
    [-0.36, 0.2, 0.18],
    [-0.14, 0.16, 0.13],
    [0.08, 0.24, 0.22],
    [0.32, 0.15, 0.12],
  ];
  const winLights = [];
  houses.forEach(([x, w, h], i) => {
    const y = -0.08 + h / 2;
    box(dio, w, h, 0.1, x, y, -0.12, houseMat);
    box(dio, w + 0.03, 0.035, 0.12, x, y + h / 2 + 0.015, -0.12, roofMat);
    const glass = box(dio, 0.035, 0.045, 0.012, x + (i % 2 ? 0.04 : -0.03), y + 0.02, -0.06, flat(0x2a333c));
    winLights.push(glass);
    if (i === 1) cone(dio, 0.06, 0.16, 5, x - 0.14, y + 0.05, -0.08, treeMat);
  });
  box(dio, 1.15, 0.2, 0.04, 0, -0.28, -0.02, lagoonMat);
  box(dio, 0.26, 0.03, 0.08, 0.02, -0.18, -0.01, woodDark);
  box(dio, 0.26, 0.02, 0.012, 0.02, -0.15, 0.02, metal);

  const clouds = new THREE.Group();
  dio.add(clouds);
  [[-0.28, 0.22, 0.34], [0.12, 0.28, 0.22], [0.34, 0.16, 0.2]].forEach(([x, w, y]) => {
    const c = box(clouds, w, 0.06, 0.02, x, y, -0.22, flat(0xe7e4dc));
    c.material = flat(0xd5d8dc);
    c.material.transparent = true;
    c.material.opacity = 0.92;
  });

  const fogSheets = new THREE.Group();
  dio.add(fogSheets);
  [0.08, -0.12].forEach((y) => {
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.28), flat(0xe4e0d6));
    sheet.material.transparent = true;
    sheet.material.opacity = 0.45;
    sheet.position.set(0, y, -0.05);
    fogSheets.add(sheet);
  });

  const rainGeo = new THREE.BoxGeometry(0.008, 0.07, 0.008);
  const rainMat = flat(0xd5dee8);
  const RAIN = 48;
  const rain = new THREE.InstancedMesh(rainGeo, rainMat, RAIN);
  rain.raycast = () => {};
  rain.position.set(0, 0, 0.02);
  win.add(rain);
  const drops = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < RAIN; i++) {
    drops.push({
      x: (Math.random() - 0.5) * (OW - 0.12),
      y: (Math.random() - 0.5) * OH,
      s: 0.55 + Math.random() * 0.9,
      v: 0.45 + Math.random() * 0.4,
    });
  }
  let rainOn = false;
  let rainFrozen = false;

  // Shelf and books
  const shelf = new THREE.Group();
  shelf.position.set(-0.62, 1.14, -0.56);
  root.add(shelf);
  box(shelf, 0.62, 0.04, 0.28, 0, 0, 0, wood);
  box(shelf, 0.04, 0.1, 0.04, -0.24, -0.06, 0, woodDark);
  box(shelf, 0.04, 0.1, 0.04, 0.24, -0.06, 0, woodDark);
  const spines = [0x1e4a31, 0x8c4a32, 0x6a3e22];
  spines.forEach((color, i) => {
    box(shelf, 0.06, 0.2, 0.16, -0.2 + i * 0.08, 0.12, -0.02, flat(color));
  });
  cyl(shelf, 0.045, 0.038, 0.05, 6, 0.22, 0.045, 0.02, potMat);
  cone(shelf, 0.05, 0.1, 5, 0.22, 0.12, 0.02, leaf);

  const book = new THREE.Group();
  book.position.set(-0.42, 1.3, -0.38);
  book.rotation.y = -0.7;
  root.add(book);
  const cover = box(book, 0.2, 0.26, 0.028, 0, 0, 0, flat(0x1e4a31));
  box(book, 0.012, 0.24, 0.03, 0.09, 0, 0, flat(0xf3ead6));
  box(book, 0.1, 0.16, 0.004, -0.02, 0.01, 0.016, brass);
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xfff6dd, transparent: true, opacity: 0, depthWrite: false });
  const glint = box(book, 0.035, 0.1, 0.004, -0.05, 0.04, 0.018, glintMat);
  glint.raycast = () => {};
  hoverable(cover, 1.06);
  tag(book, { id: 'book', label: 'Reading', page: 'reading', zoom: 2.15 });

  // Monitor — thin panel, separate stand, no chin
  const monitor = new THREE.Group();
  monitor.position.set(-0.28, TOP + 0.34, -0.16);
  root.add(monitor);
  const bezel = box(monitor, 0.86, 0.52, 0.026, 0, 0, 0, silver);
  box(monitor, 0.8, 0.46, 0.01, 0, 0, 0.012, silverDark);
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 192;
  screenCanvas.height = 112;
  const screenCtx = screenCanvas.getContext('2d');
  const screenMap = tex(screenCanvas);
  const screenMat = new THREE.MeshBasicMaterial({ map: screenMap });
  const screen = box(monitor, 0.76, 0.42, 0.012, 0, 0, 0.02, screenMat);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe6c2, transparent: true, opacity: 0.16, depthWrite: false });
  const screenGlow = box(monitor, 0.82, 0.48, 0.008, 0, 0, -0.02, glowMat);
  screenGlow.raycast = () => {};
  box(monitor, 0.05, 0.1, 0.04, 0, -0.26, 0, silverDark);
  box(monitor, 0.22, 0.018, 0.12, 0, -0.31, 0.02, silver);
  hoverable(bezel, 1.035);
  tag(monitor, { id: 'monitor', label: 'Projects', page: 'projects', zoom: 1.82 });

  const projects = site.projects;
  let slide = 0;
  let lastSlide = 0;
  function drawSlide(index) {
    const p = projects[index % projects.length];
    const g = screenCtx;
    g.fillStyle = '#efe8da';
    g.fillRect(0, 0, 192, 112);
    g.fillStyle = '#1e4a31';
    g.fillRect(0, 0, 28, 112);
    g.fillStyle = '#e7f0e4';
    g.fillRect(8, 10 + (index % projects.length) * 16, 12, 10);
    g.fillStyle = '#2a241c';
    g.font = '600 32px Fraunces, Palatino, serif';
    g.fillText(p.title, 38, 46);
    g.fillStyle = '#8c4a32';
    g.font = '600 13px Fraunces, Palatino, serif';
    g.fillText([p.meta, p.year].filter(Boolean).join('  ·  '), 40, 64);
    drawArt(g, p.slug);
    screenMap.needsUpdate = true;
  }
  function drawArt(g, slug) {
    if (slug === 'mispace') {
      g.fillStyle = '#6e98ae';
      g.fillRect(40, 64, 120, 36);
      g.fillStyle = '#f3ecdd';
      for (let i = 0; i < 8; i++) g.fillRect(48 + (i % 4) * 26, 70 + Math.floor(i / 4) * 14, 16, 8);
    } else if (slug === 'lifelink') {
      g.strokeStyle = '#1e4a31';
      g.lineWidth = 2;
      [[70, 78], [110, 70], [140, 90], [96, 96]].forEach(([x, y], i, arr) => {
        g.fillStyle = '#1e4a31';
        g.beginPath();
        g.arc(x, y, 4, 0, Math.PI * 2);
        g.fill();
        if (i) { g.beginPath(); g.moveTo(arr[i - 1][0], arr[i - 1][1]); g.lineTo(x, y); g.stroke(); }
      });
    } else if (slug === 'gamehawk') {
      g.strokeStyle = '#2a241c';
      g.strokeRect(78, 66, 46, 34);
      g.beginPath();
      g.moveTo(86, 66);
      g.lineTo(86, 52);
      g.lineTo(116, 52);
      g.stroke();
      g.fillStyle = '#8c4a32';
      g.fillRect(96, 78, 14, 8);
    } else if (slug === 'dialga') {
      g.fillStyle = '#1a1916';
      g.fillRect(86, 64, 40, 40);
      g.fillStyle = '#e7c56a';
      [0, 1, 4, 6, 9, 11].forEach((n) => g.fillRect(92 + (n % 3) * 10, 70 + Math.floor(n / 3) * 10, 6, 6));
    } else {
      g.strokeStyle = '#1e4a31';
      g.lineWidth = 2;
      g.strokeRect(86, 66, 36, 30);
      g.beginPath();
      g.moveTo(92, 82);
      g.lineTo(100, 90);
      g.lineTo(116, 72);
      g.stroke();
    }
  }
  drawSlide(0);

  // Lamp
  const lamp = new THREE.Group();
  lamp.position.set(0.86, TOP, -0.22);
  root.add(lamp);
  cyl(lamp, 0.09, 0.1, 0.03, 8, 0, 0.02, 0, brassDark);
  cyl(lamp, 0.016, 0.016, 0.28, 6, 0, 0.17, 0, brass);
  box(lamp, 0.26, 0.02, 0.02, -0.1, 0.3, 0, brass);
  const lampShade = cyl(lamp, 0.07, 0.12, 0.09, 8, -0.2, 0.26, 0, brass);
  lampShade.material = brass.clone();
  lampShade.material.emissive = new THREE.Color(0xffb45a);
  lampShade.material.emissiveIntensity = 0.18;
  const bulb = cyl(lamp, 0.03, 0.03, 0.03, 6, -0.2, 0.24, 0, flat(0xffe1a8));
  const lampLight = new THREE.PointLight(0xffb15a, 8, 2.6, 2);
  lampLight.position.set(-0.2, 0.24, 0);
  lamp.add(lampLight);
  const poolMat = new THREE.MeshBasicMaterial({ map: blob(), transparent: true, opacity: 0.28, depthWrite: false, color: 0xffc56a });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.45), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0.62, TOP + 0.001, -0.05);
  pool.raycast = () => {};
  root.add(pool);
  const glowSpriteMat = new THREE.SpriteMaterial({ map: blob(), color: 0xffc56a, transparent: true, opacity: 0.22, depthWrite: false });
  const glowSprite = new THREE.Sprite(glowSpriteMat);
  glowSprite.position.set(-0.2, 0.26, 0);
  glowSprite.scale.set(0.42, 0.42, 1);
  glowSprite.raycast = () => {};
  lamp.add(glowSprite);

  // PCB card
  const card = new THREE.Group();
  card.position.set(0.52, TOP + 0.08, 0.02);
  root.add(card);
  box(card, 0.2, 0.04, 0.12, 0, 0, 0, wood);
  box(card, 0.16, 0.09, 0.02, 0, 0.06, -0.04, woodDark);
  const pcbCanvas = document.createElement('canvas');
  pcbCanvas.width = 64;
  pcbCanvas.height = 40;
  {
    const g = pcbCanvas.getContext('2d');
    g.fillStyle = '#1e4a31';
    g.fillRect(0, 0, 64, 40);
    g.strokeStyle = '#e4c57a';
    g.lineWidth = 2;
    g.strokeRect(4, 4, 56, 32);
    g.beginPath();
    g.moveTo(8, 30);
    g.lineTo(24, 18);
    g.lineTo(44, 22);
    g.lineTo(56, 10);
    g.stroke();
    g.fillStyle = '#e4c57a';
    for (let i = 0; i < 5; i++) g.fillRect(10 + i * 9, 32, 5, 4);
  }
  const pcbMat = new THREE.MeshBasicMaterial({ map: tex(pcbCanvas) });
  const pcb = box(card, 0.16, 0.1, 0.012, 0, 0.12, 0.01, pcbMat);
  const ledMat = flat(0x244028);
  const led = box(card, 0.016, 0.016, 0.014, 0.055, 0.15, 0.012, ledMat);
  hoverable(pcb, 1.08);
  tag(card, { id: 'card', label: 'Contact', page: 'contact', zoom: 2.2 }, 0.04);

  // Mat, keyboard, mouse
  box(root, 0.78, 0.012, 0.4, 0.22, TOP + 0.006, 0.22, flat(0x1a1918));
  const keyCanvas = document.createElement('canvas');
  keyCanvas.width = 96;
  keyCanvas.height = 40;
  {
    const g = keyCanvas.getContext('2d');
    g.fillStyle = '#1c1b1a';
    g.fillRect(0, 0, 96, 40);
    g.fillStyle = '#3a3834';
    for (let row = 0; row < 4; row++) {
      const n = row === 3 ? 6 : 10;
      for (let i = 0; i < n; i++) g.fillRect(4 + i * 9, 3 + row * 9, 7, 7);
    }
  }
  const keyMat = new THREE.MeshLambertMaterial({ map: tex(keyCanvas), flatShading: true });
  box(root, 0.46, 0.028, 0.16, 0.12, TOP + 0.026, 0.22, keyMat);
  box(root, 0.055, 0.02, 0.09, 0.46, TOP + 0.02, 0.28, metal);

  // Sketchbook
  const sketch = new THREE.Group();
  sketch.position.set(-0.72, TOP + 0.02, 0.28);
  sketch.rotation.y = -0.15;
  root.add(sketch);
  const pageCanvas = document.createElement('canvas');
  pageCanvas.width = 128;
  pageCanvas.height = 96;
  {
    const g = pageCanvas.getContext('2d');
    g.fillStyle = '#f7f1e4';
    g.fillRect(0, 0, 128, 96);
    g.strokeStyle = '#6e6256';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(10, 70);
    g.lineTo(40, 48);
    g.lineTo(70, 58);
    g.lineTo(118, 30);
    g.stroke();
    g.strokeRect(48, 40, 28, 10);
    g.beginPath();
    g.moveTo(34, 44);
    g.lineTo(62, 44);
    g.lineTo(48, 32);
    g.closePath();
    g.stroke();
    g.beginPath();
    g.moveTo(18, 78);
    g.quadraticCurveTo(64, 88, 110, 74);
    g.stroke();
  }
  const paper = new THREE.MeshBasicMaterial({ map: tex(pageCanvas) });
  const leftPage = box(sketch, 0.22, 0.012, 0.28, -0.12, 0, 0, paper);
  box(sketch, 0.22, 0.012, 0.28, 0.12, 0, 0, paper.clone());
  box(sketch, 0.02, 0.016, 0.28, 0, 0, 0, woodDark);
  const liftGeo = new THREE.BoxGeometry(0.2, 0.008, 0.26);
  liftGeo.translate(0.1, 0, 0);
  const liftPage = new THREE.Mesh(liftGeo, paper);
  liftPage.position.set(0.01, 0.012, 0);
  sketch.add(liftPage);
  hoverable(leftPage, 1.04);
  tag(sketch, { id: 'sketch', label: 'Writing', page: 'writing', zoom: 1.95 });

  // Badges on one hook
  const badges = new THREE.Group();
  badges.position.set(-0.22, TOP - 0.01, DD / 2 + 0.06);
  root.add(badges);
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.013, 4, 12, Math.PI), brass);
  hook.rotation.z = Math.PI;
  hook.rotation.y = Math.PI / 2;
  hook.position.set(0, -0.02, 0);
  badges.add(hook);
  const straps = [];
  const badgeDraw = [];
  site.badges.forEach((b, i) => {
    const strap = new THREE.Group();
    strap.userData.baseZ = (i - 1) * 0.42;
    strap.userData.baseY = -0.35;
    strap.rotation.z = strap.userData.baseZ;
    strap.rotation.y = strap.userData.baseY;
    badges.add(strap);
    straps.push(strap);
    const cloth = flat(b.lanyard);
    box(strap, 0.028, 0.32, 0.01, 0, -0.16, 0, cloth);
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 176;
    const map = tex(canvas);
    const plate = new THREE.MeshBasicMaterial({ map });
    const mesh = box(strap, 0.2, 0.27, 0.016, 0, -0.38, 0.012, plate);
    hoverable(mesh, 1.05);
    badgeDraw.push(() => paintBadge(canvas, map, b));
    paintBadge(canvas, map, b);
  });
  tag(badges, { id: 'badges', label: 'Work', page: 'work', zoom: 2.05 }, -0.35);

  function paintBadge(canvas, map, b) {
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, 128, 176);
    g.fillStyle = b.plate;
    g.fillRect(0, 0, 128, 176);
    g.strokeStyle = b.ink;
    g.lineWidth = 6;
    g.strokeRect(5, 5, 118, 166);
    g.fillStyle = b.ink;
    g.beginPath();
    g.arc(64, 28, 6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = b.plate;
    g.beginPath();
    g.arc(64, 28, 3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = b.ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (b.mark.includes(' ')) {
      const [a, c] = b.mark.split(' ');
      g.font = '700 36px Fraunces, Palatino, serif';
      g.fillText(a, 64, 74);
      g.fillText(c, 64, 112);
    } else {
      g.font = '700 78px Fraunces, Palatino, serif';
      g.fillText(b.mark, 64, 96);
    }
    g.font = '700 22px Fraunces, Palatino, serif';
    g.fillText(b.caption.toUpperCase(), 64, 148);
    map.needsUpdate = true;
  }

  // Chair and floor plant
  const chair = new THREE.Group();
  chair.position.set(0.55, 0, 0.82);
  root.add(chair);
  box(chair, 0.42, 0.04, 0.4, 0, 0.46, 0, wood);
  [[-0.17, -0.16], [0.17, -0.16], [-0.17, 0.16], [0.17, 0.16]].forEach(([x, z]) => {
    box(chair, 0.04, 0.46, 0.04, x, 0.23, z, woodDark);
  });
  box(chair, 0.04, 0.58, 0.04, -0.17, 0.84, -0.16, wood);
  box(chair, 0.04, 0.58, 0.04, 0.17, 0.84, -0.16, wood);
  box(chair, 0.38, 0.22, 0.035, 0, 0.96, -0.16, wood);
  shadow(root, 0.55, 0.82, 0.55, 0.5);

  const plant = new THREE.Group();
  plant.position.set(1.28, 0, 0.72);
  root.add(plant);
  cyl(plant, 0.12, 0.09, 0.14, 7, 0, 0.08, 0, potMat);
  cyl(plant, 0.1, 0.1, 0.02, 7, 0, 0.15, 0, woodDark);
  cone(plant, 0.1, 0.22, 5, -0.04, 0.28, 0, leaf);
  cone(plant, 0.08, 0.18, 5, 0.07, 0.32, 0.02, leafDark);
  cone(plant, 0.07, 0.16, 5, 0, 0.36, -0.04, leaf);
  shadow(root, 1.28, 0.72, 0.32, 0.32);

  // Secrets — behind and under, out of the front view
  addSecrets(root, { box, cyl, cone, flat, lit, hoverable, tag, metal, brass, leaf });

  const anchor = new THREE.Vector3(0.05, 0.28, DD / 2 + 0.08);
  let nightMix = 0;
  let nightTarget = 0;
  const winOff = new THREE.Color(0x2a333c);
  const winOn = new THREE.Color(0xffd7a1);
  const winColor = new THREE.Color();
  const redraw = () => {
    drawSlide(slide);
    badgeDraw.forEach((fn) => fn());
  };
  if (document.fonts?.ready) document.fonts.ready.then(redraw);

  function update(dt, t, { reduced, hoverId }) {
    const k = 1 - Math.exp(-dt * 2.4);
    for (const c of chans) {
      c.cur.lerp(c.tgt, reduced ? 1 : k);
      c.mat.color.copy(c.cur);
    }
    nightMix += ((nightTarget - nightMix) * (reduced ? 1 : k));
    hemi.intensity = 2.15 - nightMix * 1.15;
    sun.intensity = 2.45 - nightMix * 2.05;
    lampLight.intensity = 6 + nightMix * 8;
    lampShade.material.emissiveIntensity = 0.16 + nightMix * 0.55;
    poolMat.opacity = 0.16 + nightMix * 0.22;
    glowSpriteMat.opacity = 0.12 + nightMix * 0.22;
    for (const w of winLights) w.material.color.copy(winColor.copy(winOff).lerp(winOn, nightMix));

    for (const p of picks) {
      const on = p.group.userData.pick.id === hoverId;
      const target = on ? 0.045 : 0;
      const lift = p.group.userData.lift;
      p.group.userData.lift = reduced ? target : THREE.MathUtils.damp(lift, target, 8, dt);
      p.group.position.y = p.group.userData.baseY + p.group.userData.lift;
      p.group.traverse((obj) => {
        if (obj.userData.hull) obj.userData.hull.visible = on;
        if (obj.userData.hoverLite) obj.material.emissiveIntensity = on ? 0.22 : 0;
      });
    }

    straps.forEach((s, i) => {
      const sway = reduced ? 0 : Math.sin(t * 1.25 + i * 0.8) * 0.045;
      s.rotation.z = s.userData.baseZ + sway;
      s.rotation.x = reduced ? 0 : Math.sin(t * 0.8 + i) * 0.02;
    });
    const pageLift = reduced ? 0.22 : 0.08 + 0.42 * (0.5 - 0.5 * Math.cos(t * 0.9));
    liftPage.rotation.z = -pageLift;
    if (reduced) ledMat.color.set(0xc6e06a);
    else ledMat.color.set(Math.sin(t * 5.2) > 0.15 ? 0xf4f0a4 : 0x1e3a24);
    glintMat.opacity = reduced ? 0 : Math.pow(Math.max(0, Math.sin(t * 1.15)), 12);
    glowMat.opacity = reduced ? 0.16 : 0.1 + Math.sin(t * 2.2) * 0.06;
    if (!reduced && t - lastSlide > 4.6) {
      lastSlide = t;
      slide = (slide + 1) % projects.length;
      drawSlide(slide);
    }

    rain.visible = rainOn;
    if (rainOn && (!reduced || !rainFrozen)) {
      drops.forEach((d, i) => {
        if (!reduced) {
          d.y -= dt * d.v;
          if (d.y < -OH / 2) d.y = OH / 2;
        }
        dummy.position.set(d.x, d.y, 0);
        dummy.scale.set(1, d.s, 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        rain.setMatrixAt(i, dummy.matrix);
      });
      rain.instanceMatrix.needsUpdate = true;
      rainFrozen = true;
    }
  }

  function setWeather(state, instant) {
    for (const c of chans) c.tgt.copy(c.colorFor(state));
    if (instant) {
      for (const c of chans) {
        c.cur.copy(c.tgt);
        c.mat.color.copy(c.cur);
      }
    }
    nightTarget = state.night ? 1 : 0;
    if (instant) nightMix = nightTarget;
    rainOn = state.kind === 'rain';
    rain.visible = rainOn;
    clouds.visible = state.kind === 'overcast' || state.kind === 'rain';
    fogSheets.visible = state.kind === 'fog';
    if (!rainOn) rainFrozen = false;
  }

  return { scene, picks, anchor, update, setWeather, redraw };
}

function addSecrets(root, { box, cyl, cone, flat, hoverable, tag, metal, brass, leaf }) {
  const watch = new THREE.Group();
  watch.position.set(0.18, 0.04, -0.22);
  root.add(watch);
  const strap = flat(0x3a342c);
  box(watch, 0.16, 0.02, 0.045, 0, 0, 0, strap);
  const face = box(watch, 0.07, 0.025, 0.07, 0, 0.02, 0, flat(0x141210));
  const dots = [1, 0, 1, 0, 0, 1, 1, 0, 1];
  dots.forEach((on, n) => {
    box(watch, 0.008, 0.01, 0.008, -0.016 + (n % 3) * 0.016, 0.036, -0.016 + Math.floor(n / 3) * 0.016, flat(on ? 0xe7c56a : 0x2a241c));
  });
  hoverable(face, 1.12);
  tag(watch, { id: 'watch', label: 'Binary watch', page: null, zoom: 1 });

  const printer = new THREE.Group();
  printer.position.set(0.05, 0, -1.48);
  root.add(printer);
  box(printer, 0.28, 0.02, 0.22, 0, 0.02, 0, metal);
  [[-0.12, -0.09], [0.12, -0.09], [-0.12, 0.09], [0.12, 0.09]].forEach(([x, z]) => box(printer, 0.015, 0.2, 0.015, x, 0.12, z, metal));
  box(printer, 0.26, 0.015, 0.015, 0, 0.2, -0.09, metal);
  box(printer, 0.26, 0.015, 0.015, 0, 0.2, 0.09, metal);
  box(printer, 0.2, 0.012, 0.14, 0, 0.05, 0, flat(0x6a3e22));
  const phone = box(printer, 0.08, 0.008, 0.14, 0, 0.06, 0, flat(0xd7d2c8));
  box(printer, 0.04, 0.05, 0.04, 0, 0.16, 0, brass);
  hoverable(phone, 1.15);
  tag(printer, { id: 'printer', label: 'Hacked printer', page: null, zoom: 1 });
  printer.scale.setScalar(1.45);

  const node = new THREE.Group();
  node.position.set(0.48, 0, -1.55);
  root.add(node);
  cyl(node, 0.012, 0.012, 0.22, 5, 0, 0.11, 0, metal);
  const panel = box(node, 0.16, 0.008, 0.1, 0, 0.24, 0, flat(0x1a3348));
  panel.rotation.x = -0.5;
  box(node, 0.06, 0.04, 0.04, 0.08, 0.06, 0, flat(0x1e4a31));
  cyl(node, 0.006, 0.006, 0.18, 4, 0.1, 0.16, 0, brass);
  hoverable(panel, 1.08);
  tag(node, { id: 'node', label: 'Mesh node', page: null, zoom: 1 });
  node.scale.setScalar(1.45);

  const plane = new THREE.Group();
  plane.position.set(0.78, 0.05, -1.62);
  plane.rotation.y = 0.4;
  root.add(plane);
  const body = box(plane, 0.28, 0.04, 0.04, 0, 0, 0, flat(0xf3ecdd));
  box(plane, 0.12, 0.012, 0.22, -0.02, 0.02, 0, flat(0x8c4a32));
  box(plane, 0.06, 0.05, 0.012, 0.1, 0.04, 0, flat(0x8c4a32));
  box(plane, 0.05, 0.012, 0.08, 0.1, 0.03, 0, flat(0xf3ecdd));
  hoverable(body, 1.06);
  tag(plane, { id: 'plane', label: 'Model airplane', page: null, zoom: 1 });
  plane.scale.setScalar(1.5);

  const bike = new THREE.Group();
  bike.position.set(0.95, 0, -1.42);
  root.add(bike);
  const wheel = (x) => {
    const w = cyl(bike, 0.07, 0.07, 0.02, 8, x, 0.07, 0, metal);
    w.rotation.x = Math.PI / 2;
    return w;
  };
  const w0 = wheel(-0.1);
  wheel(0.1);
  const tank = box(bike, 0.16, 0.04, 0.04, 0, 0.1, 0, flat(0x1e4a31));
  box(bike, 0.08, 0.02, 0.02, 0.08, 0.12, 0, metal);
  hoverable(tank, 1.1);
  tag(bike, { id: 'bike', label: 'Ninja 300', page: null, zoom: 1 });
  bike.scale.setScalar(1.55);
  w0.raycast = () => {};
}
