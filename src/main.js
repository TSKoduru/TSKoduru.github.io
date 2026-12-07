import * as THREE from 'three';
import { loadSite } from './content.js';
import { createWorld } from './scene.js';
import { createControls } from './controls.js';
import { createUI, parsePath } from './ui.js';
import { fetchWeather, guessWeather, parseWx } from './weather.js';

const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => motion.matches;
const params = new URLSearchParams(location.search);
const hintKey = 'tk-desk-hint';

function seenHint() {
  try { return localStorage.getItem(hintKey) === '1'; } catch { return false; }
}
function dismissHint() {
  const hint = document.getElementById('hint');
  hint.classList.remove('on');
  try { localStorage.setItem(hintKey, '1'); } catch { /* private mode */ }
}

async function boot() {
  let site;
  try {
    site = await loadSite();
  } catch (err) {
    console.warn(err);
    return;
  }

  const ctx = { controls: null, reduced, onInteract: dismissHint };
  const ui = createUI(site, ctx);
  const route = parsePath(location.pathname);

  const canvas = document.getElementById('view');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!renderer.getContext()) throw new Error('no webgl');
  } catch (err) {
    console.warn(err);
    if (route.page) document.getElementById(route.page)?.scrollIntoView();
    return;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0xf3ecdd, 1);
  document.body.classList.add('scene');

  let world;
  let controls;
  try {
    world = createWorld(site);
    controls = createControls(renderer, world, canvas, {
      reduced,
      yaw: params.has('yaw') ? Number(params.get('yaw')) : null,
      pitch: params.has('pitch') ? Number(params.get('pitch')) : null,
    });
  } catch (err) {
    console.error(err);
    document.body.classList.remove('scene');
    if (route.page) document.getElementById(route.page)?.scrollIntoView();
    return;
  }
  ctx.controls = controls;
  controls.onActivate = (pick) => {
    dismissHint();
    if (pick.page) ui.show(pick.page, null);
  };
  controls.onQuietClick = dismissHint;

  const forced = parseWx(params.get('wx'));
  const initial = forced || guessWeather();
  world.setWeather(initial, true);
  document.body.dataset.wx = `${initial.kind}${initial.night ? '-night' : '-day'}`;
  if (!forced) {
    fetchWeather(site.location).then((next) => {
      world.setWeather(next, reduced());
      document.body.dataset.wx = `${next.kind}${next.night ? '-night' : '-day'}${next.code != null ? `-${next.code}` : ''}`;
    }).catch(() => {
      document.body.dataset.wx = `${initial.kind}${initial.night ? '-night' : '-day'}-fallback`;
    });
  }

  const skipIntro = params.get('intro') === '0' || reduced() || seenHint() || route.page || params.has('yaw');
  if (route.page) ui.show(route.page, route.slug, { silent: true, instant: skipIntro });
  else if (!skipIntro) controls.playIntro();

  const hint = document.getElementById('hint');
  const label = document.getElementById('float-label');
  if (!seenHint() && !route.page) hint.classList.add('on');

  window.addEventListener('resize', () => controls.resize());

  let last = performance.now();
  let acc = 0;
  let painted = false;
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    acc += dt;
    controls.update(dt);
    world.update(dt, now / 1000, { reduced: reduced(), hoverId: controls.hoverId() });
    const hintAt = controls.hintPoint();
    if (hintAt && hint.classList.contains('on')) {
      hint.style.left = `${hintAt.x}px`;
      hint.style.top = `${hintAt.y + 46}px`;
    }
    const name = controls.label();
    if (name) {
      label.hidden = false;
      label.textContent = name.text;
      label.style.left = `${name.x}px`;
      label.style.top = `${name.y}px`;
    } else label.hidden = true;
    if (acc < 1 / 30) return;
    acc = 0;
    renderer.render(world.scene, controls.camera);
    if (!painted) {
      painted = true;
      document.body.dataset.state = 'ready';
    }
  }

  requestAnimationFrame(() => {
    controls.resize();
    requestAnimationFrame(frame);
  });
}

boot();
