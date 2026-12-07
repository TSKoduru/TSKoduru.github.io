import * as THREE from 'three';

const HOME_YAW = -0.78;
const HOME_PITCH = 0.56;
const HOME_LOOK = new THREE.Vector3(0.04, 0.9, 0.04);
const PITCH_MIN = 0.28;
const PITCH_MAX = 1.05;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (u) => 1 - (1 - u) ** 3;

export function createControls(renderer, world, canvas, opts) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 50);
  const reduced = () => opts.reduced();
  const yawMin = HOME_YAW - 2.75;
  const yawMax = HOME_YAW + 2.75;

  const state = {
    yaw: Number.isFinite(opts.yaw) ? opts.yaw : HOME_YAW,
    pitch: Number.isFinite(opts.pitch) ? opts.pitch : HOME_PITCH,
    zoom: 1,
    look: HOME_LOOK.clone(),
  };
  let aspect = 1;
  let tween = null;
  let vel = { yaw: 0, pitch: 0 };
  let dragging = false;
  let down = null;
  let hovered = null;
  let armed = null;
  let pointerType = 'mouse';

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmp = new THREE.Vector3();

  function fit(nextAspect) {
    if (nextAspect < 0.8) return 0.58 + nextAspect * 0.28;
    if (nextAspect < 1.1) return 0.82;
    return 1;
  }

  function apply() {
    const dist = 12;
    const cp = Math.cos(state.pitch);
    const sp = Math.sin(state.pitch);
    camera.position.set(
      state.look.x + Math.sin(state.yaw) * cp * dist,
      state.look.y + sp * dist,
      state.look.z + Math.cos(state.yaw) * cp * dist,
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(state.look);
    const half = 1.92;
    camera.top = half;
    camera.bottom = -half;
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.zoom = state.zoom * fit(aspect);
    camera.updateProjectionMatrix();
  }

  function resize() {
    const cssW = canvas.clientWidth || window.innerWidth;
    const cssH = canvas.clientHeight || window.innerHeight;
    const block = cssW < 760 ? 2 : 2;
    const w = Math.max(200, Math.round(cssW / block));
    const h = Math.max(220, Math.round(cssH / block));
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    aspect = cssW / Math.max(1, cssH);
    apply();
  }

  function go(to, dur) {
    vel = { yaw: 0, pitch: 0 };
    if (dur <= 0 || reduced()) {
      state.yaw = to.yaw;
      state.pitch = to.pitch;
      state.zoom = to.zoom;
      state.look.copy(to.look);
      tween = null;
      apply();
      return;
    }
    tween = {
      from: { yaw: state.yaw, pitch: state.pitch, zoom: state.zoom, look: state.look.clone() },
      to,
      t0: performance.now(),
      dur,
    };
  }

  function focus(page, instant) {
    const pick = world.picks.find((item) => item.page === page);
    if (!pick) return;
    go({
      yaw: HOME_YAW,
      pitch: 0.48,
      zoom: pick.zoom,
      look: pick.focus.clone(),
    }, instant ? 0 : 720);
  }

  function home(instant) {
    go({
      yaw: Number.isFinite(opts.yaw) ? opts.yaw : HOME_YAW,
      pitch: Number.isFinite(opts.pitch) ? opts.pitch : HOME_PITCH,
      zoom: 1,
      look: HOME_LOOK.clone(),
    }, instant ? 0 : 720);
  }

  function playIntro() {
    state.yaw = HOME_YAW - 0.62;
    state.pitch = Math.min(PITCH_MAX, HOME_PITCH + 0.16);
    state.zoom = 0.92;
    state.look.copy(HOME_LOOK);
    go({
      yaw: HOME_YAW,
      pitch: HOME_PITCH,
      zoom: 1,
      look: HOME_LOOK.clone(),
    }, 2400);
  }

  function nudge(dyaw, dpitch) {
    if (document.body.classList.contains('page-open')) return;
    tween = null;
    state.yaw = clamp(state.yaw + dyaw, yawMin, yawMax);
    state.pitch = clamp(state.pitch + dpitch, PITCH_MIN, PITCH_MAX);
  }

  function pickAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(world.scene.children, true);
    if (!hits.length) return null;
    let obj = hits[0].object;
    while (obj) {
      if (obj.userData.pick) return obj;
      obj = obj.parent;
    }
    return null;
  }

  function setHover(next) {
    hovered = next;
    const pointing = !!(next && !dragging);
    canvas.classList.toggle('pointing', pointing && !dragging);
  }

    canvas.addEventListener('pointerdown', (e) => {
    if (document.body.classList.contains('page-open')) return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    pointerType = e.pointerType || 'mouse';
    down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
    dragging = false;
    vel = { yaw: 0, pitch: 0 };
    canvas.classList.add('grabbing');
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!down) {
      if (pointerType === 'touch') return;
      if (document.body.classList.contains('page-open')) return setHover(null);
      setHover(pickAt(e.clientX, e.clientY));
      return;
    }
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    if (!down.moved && Math.hypot(dx, dy) > 5) {
      down.moved = true;
      dragging = true;
      tween = null;
      setHover(null);
    }
    if (!dragging) return;
    const now = performance.now();
    const dtm = Math.max(0.016, (now - down.t) / 1000);
    const sens = 0.0052;
    const dyaw = -dx * sens;
    const dpitch = dy * sens * 0.72;
    state.yaw = clamp(state.yaw + dyaw, yawMin, yawMax);
    state.pitch = clamp(state.pitch + dpitch, PITCH_MIN, PITCH_MAX);
    if (!reduced()) {
      vel.yaw = clamp(dyaw / dtm * 0.35, -1.2, 1.2);
      vel.pitch = clamp(dpitch / dtm * 0.35, -0.8, 0.8);
    }
    down.x = e.clientX;
    down.y = e.clientY;
    down.t = now;
  });

  function endPointer(e) {
    if (!down) return;
    const moved = down.moved;
    down = null;
    dragging = false;
    canvas.classList.remove('grabbing');
    if (moved) return;
    if (!reduced()) vel = { yaw: 0, pitch: 0 };
    api.onQuietClick();
    const hit = pickAt(e.clientX, e.clientY);
    const touch = pointerType === 'touch';
    if (touch) {
      if (hit && armed && armed.userData.pick.id === hit.userData.pick.id) {
        armed = null;
        if (hit.userData.pick.page) api.onActivate(hit.userData.pick);
      } else {
        armed = hit;
      }
      setHover(armed);
      return;
    }
    setHover(hit);
    if (hit?.userData.pick.page) api.onActivate(hit.userData.pick);
  }

  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', () => {
    down = null;
    dragging = false;
    canvas.classList.remove('grabbing');
  });
  canvas.addEventListener('pointerleave', () => {
    if (!down && pointerType !== 'touch') setHover(null);
  });

  function toScreen(v) {
    tmp.copy(v).project(camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: (tmp.x * 0.5 + 0.5) * rect.width,
      y: (-tmp.y * 0.5 + 0.5) * rect.height,
      behind: tmp.z > 1,
    };
  }

  const api = {
    onActivate: () => {},
    onQuietClick: () => {},
    camera,
    resize,
    focus,
    home,
    playIntro,
    nudge,
    update(dt) {
      if (tween) {
        const u = Math.min(1, (performance.now() - tween.t0) / tween.dur);
        const e = ease(u);
        const { from, to } = tween;
        state.yaw = from.yaw + (to.yaw - from.yaw) * e;
        state.pitch = from.pitch + (to.pitch - from.pitch) * e;
        state.zoom = from.zoom + (to.zoom - from.zoom) * e;
        state.look.lerpVectors(from.look, to.look, e);
        if (u >= 1) tween = null;
      } else if (!dragging && !reduced() && (vel.yaw || vel.pitch)) {
        state.yaw = clamp(state.yaw + vel.yaw * dt, yawMin, yawMax);
        state.pitch = clamp(state.pitch + vel.pitch * dt, PITCH_MIN, PITCH_MAX);
        const decay = Math.exp(-dt * 3.4);
        vel.yaw *= decay;
        vel.pitch *= decay;
        if (Math.abs(vel.yaw) < 0.0004) vel.yaw = 0;
        if (Math.abs(vel.pitch) < 0.0004) vel.pitch = 0;
      }
      apply();
    },
    hoverId() {
      return (armed || hovered)?.userData.pick.id || null;
    },
    label() {
      const group = armed || hovered;
      if (!group) return null;
      const spot = toScreen(group.getWorldPosition(tmp).setY?.(tmp.y) || tmp);
      group.getWorldPosition(tmp);
      tmp.y += 0.16;
      const screen = toScreen(tmp);
      if (screen.behind) return null;
      return { ...screen, text: group.userData.pick.label };
    },
    hintPoint() {
      const screen = toScreen(world.anchor);
      if (screen.behind) return null;
      return screen;
    },
  };

  // getWorldPosition returns the vector; the line above is messy. label() is rewritten below if needed.
  api.label = () => {
    const group = armed || hovered;
    if (!group) return null;
    group.getWorldPosition(tmp);
    tmp.y += 0.16;
    const screen = toScreen(tmp);
    if (screen.behind) return null;
    return { ...screen, text: group.userData.pick.label };
  };

  apply();
  return api;
}
