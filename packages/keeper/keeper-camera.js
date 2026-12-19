// keeper-camera.js: the overhead camera of a dungeon game. Dragging slides the dungeon under the hand (the app's free
// camera turns about the point grabbed, which threw the view when a click on a button missed; QA 2026-12-19); the right
// button turns, the wheel zooms (the app's own), W A S D or the arrows slide, Q and E turn, the compass turns north.
//   createCamera({ api, busy: () => a tool holds the mouse, bounds: () -> { x0, x1, z0, z1 } }) -> { north(), dispose(), used() }
export function createCamera({ api, busy = () => false, bounds }) {
  const B = () => window.BABYLON, cam = () => api.state.camera, canvas = () => document.getElementById('renderCanvas') || document.querySelector('canvas');
  const typing = () => /^(input|textarea|select)$/i.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
  let drag = null, used = 0, raf = 0, last = 0, easing = null, hint = null; const keys = new Set(), off = [];
  const listen = (el, ev, f, opt) => { el.addEventListener(ev, f, opt); off.push(() => el.removeEventListener(ev, f, opt)); };
  const ground = (x, y) => { const S = api.state.scene, c = cam(), r = canvas().getBoundingClientRect(), ray = S.createPickingRay(x - r.left, y - r.top, B().Matrix.Identity(), c); if (ray.direction.y > -.05) return null; const t = -ray.origin.y / ray.direction.y; return { x: ray.origin.x + ray.direction.x * t, z: ray.origin.z + ray.direction.z * t }; };
  function moveTo(x, z) { const b = bounds(), c = cam(); api.state.followAvatar = false; c.target.copyFromFloats(Math.max(b.x0, Math.min(b.x1, x)), 0, Math.max(b.z0, Math.min(b.z1, z))); api.state.zoomFocus = c.target.clone(); }
  const did = () => { if (++used === 3) { hint?.remove(); hint = null; } };
  listen(window, 'pointerdown', e => {
    if (e.target !== canvas() || api.state.scene?.activeCamera !== cam()) return; easing = null;
    const turn = e.button === 2; if (e.button > 2 || e.button === 0 && busy()) return;
    drag = { id: e.pointerId, turn, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, at: turn ? null : ground(e.clientX, e.clientY), go: false };
  }, true);
  listen(window, 'pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return; if (!e.buttons) { drag = null; return; }
    if (!drag.turn && e.buttons === 1) e.stopPropagation();   // (the app's orbit does not see it)
    if (!drag.go) { if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 7) return; drag.go = true; drag.x = e.clientX; drag.y = e.clientY; did(); if (canvas()) canvas().style.cursor = 'grabbing'; }
    e.stopPropagation(); const c = cam();
    if (drag.turn) { c.alpha -= (e.clientX - drag.x) * .006; c.beta = Math.max(.12, Math.min(1.12, c.beta - (e.clientY - drag.y) * .005)); drag.x = e.clientX; drag.y = e.clientY; return; }
    const p = ground(e.clientX, e.clientY); if (!p || !drag.at) return;
    moveTo(c.target.x + drag.at.x - p.x, c.target.z + drag.at.z - p.z); c.computeWorldMatrix?.(true);
  }, true);
  const end = e => { if (!drag || e.pointerId !== drag.id) return; const went = drag.go; drag = null; if (canvas() && !busy()) canvas().style.cursor = ''; if (went) { const eat = q => { q.stopPropagation(); }; addEventListener('click', eat, true); setTimeout(() => removeEventListener('click', eat, true), 60); } };
  listen(window, 'pointerup', end, true); listen(window, 'pointercancel', end, true);
  listen(window, 'contextmenu', e => { if (e.target === canvas()) e.preventDefault(); });
  const KEY = { w: [0, -1], arrowup: [0, -1], s: [0, 1], arrowdown: [0, 1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0], q: 'left', e: 'right' };
  listen(window, 'keydown', e => { const k = e.key.toLowerCase(); if (!KEY[k] || e.ctrlKey || e.metaKey || e.altKey || typing()) return; e.stopPropagation(); e.preventDefault(); easing = null; if (!keys.has(k)) did(); keys.add(k); if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } }, true);
  listen(window, 'keyup', e => keys.delete(e.key.toLowerCase()), true); listen(window, 'blur', () => { keys.clear(); drag = null; });
  function step(now) {
    raf = 0; const dt = Math.min(.1, (now - last) / 1000), c = cam(); last = now; if (!c) return;
    if (easing) { const u = Math.min(1, (now - easing.t0) / 450), k = 1 - Math.pow(1 - u, 3); c.alpha = easing.from + (easing.to - easing.from) * k; if (u >= 1) easing = null; }
    let dx = 0, dy = 0; for (const k of keys) { const v = KEY[k]; if (v === 'left') c.alpha -= dt * 1.6; else if (v === 'right') c.alpha += dt * 1.6; else { dx += v[0]; dy += v[1]; } }
    if (dx || dy) {   // along the screen: up is away from the eye
      const f = c.target.subtract(c.position); f.y = 0; f.normalize(); const r = B().Vector3.Cross(B().Vector3.Up(), f).scale(api.state.scene.useRightHandedSystem ? -1 : 1), v = Math.max(6, c.radius * .5) * dt;
      moveTo(c.target.x + (f.x * -dy + r.x * dx) * v, c.target.z + (f.z * -dy + r.z * dx) * v);
    }
    if (keys.size || easing) raf = requestAnimationFrame(step);
  }
  function north() { const c = cam(), to = Math.PI / 2, d = Math.atan2(Math.sin(to - c.alpha), Math.cos(to - c.alpha)); easing = { from: c.alpha, to: c.alpha + d, t0: performance.now() }; if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } did(); }
  api.state.noClickPan = true; off.push(() => { api.state.noClickPan = false; });
  const rose = document.getElementById('compassHud');
  if (rose) { rose.style.pointerEvents = 'auto'; rose.style.cursor = 'pointer'; rose.title = 'Turn the view back to north'; listen(rose, 'click', e => { e.stopPropagation(); north(); }); off.push(() => { rose.style.pointerEvents = rose.style.cursor = rose.title = ''; }); }
  hint = document.createElement('div'); hint.id = 'kCamHint'; hint.innerHTML = '<b>Drag</b> to slide · <b>right-drag</b> to turn<br><b>wheel</b> to zoom · or <b>W A S D</b>'; hint.style.cssText = 'position:fixed;right:18px;top:146px;z-index:30;pointer-events:none;padding:6px 10px;border-radius:9px;background:rgba(20,13,9,.82);border:1px solid #7a5f38;color:#f3dca8;font:12px/1.5 system-ui;text-align:right';
  document.body.appendChild(hint); const bye = setTimeout(() => { hint?.remove(); hint = null; }, 240000); off.push(() => clearTimeout(bye));
  return { north, used: () => used, dispose() { for (const f of off) f(); cancelAnimationFrame(raf); hint?.remove(); hint = null; } };
}
