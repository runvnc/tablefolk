// keeper-show.js: an order that names a place, shown on the map before anybody lifts a pick (2026-12-20). The squares glow, a small label
// over them has the size and the price, and the player takes it with a click or a word, drags it elsewhere, clicks another square, or goes
// on with something else: after some seconds it is taken as it stands, when it fits everything that was said. Otherwise it waits.
//   No pause and no tool: the world goes on, and a drag beside the squares still moves the view. keeper.js owns what is shown (pending).
//   createShow({ api, bar: () => tablefolkBar, ghost(cells), raised(x, z) -> height, busy: () => bool })
//     -> { open({ cells(), title(), note, fits, secs, yes(), no(), move(cell) }), refresh(), close(), on: () => bool, left: () => seconds | null, dispose() }
//   (make it before keeper-camera.js: a drag that starts on the squares is this one's, not the camera's)
const CSS = `#kShow{position:fixed;left:0;top:0;z-index:40;transform:translate(-50%,-100%);display:flex;align-items:center;gap:6px;padding:6px 7px 6px 11px;border-radius:11px;background:rgba(28,19,11,.94);border:1px solid #d9a94a;color:#ffe9bd;font:600 13px/1.25 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.5);max-width:min(380px,86vw)}
#kShow small{display:block;font-weight:400;font-size:11.5px;color:#d8c59c}#kShow button{position:relative;overflow:hidden;flex:0 0 auto;width:auto;min-width:34px;padding:6px 10px;border-radius:8px;border:1px solid #9a7a44;background:#3a2818;color:#ffe9bd;font:700 13px system-ui;cursor:pointer}
#kShow .y{background:#3c5a1c;border-color:#8fbf4d}#kShow .y i{position:absolute;left:0;bottom:0;height:3px;background:#c9f08a;width:0}#kShow.off{visibility:hidden}`;
export function createShow({ api, bar, ghost, raised = () => 0, busy = () => false }) {
  let o = null, el = null, raf = 0, left = 0, last = 0, drag = null, over = false; const off = [], BAB = () => globalThis.BABYLON;
  const listen = (t, n, f, c) => { t.addEventListener(n, f, c); off.push(() => t.removeEventListener(n, f, c)); };
  const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !!String(a.value || '').trim(); };
  const onMap = e => e.target === api.scene?.getEngine?.().getRenderingCanvas?.(), has = c => c && o?.cells().some(q => q.x === c.x && q.z === c.z);
  function paint() { ghost(o ? o.cells().map(c => ({ x: c.x, z: c.z, h: raised(c.x, c.z) + .1 })) : null); if (!o || !el) return; el.querySelector('b').textContent = o.title(); el.querySelector('small').textContent = o.note?.() || 'drag it, or say "further north", "bigger"'; }
  function place() {
    const C = o.cells(); if (!C.length) return; const z0 = Math.min(...C.map(c => c.z)), x = (Math.min(...C.map(c => c.x)) + Math.max(...C.map(c => c.x))) / 2;
    try { const S = api.scene, E = S.getEngine(), B = BAB(), vp = S.activeCamera.viewport.toGlobal(E.getRenderWidth(), E.getRenderHeight()), box = E.getRenderingCanvas().getBoundingClientRect(), k = box.width / E.getRenderWidth(), p = B.Vector3.Project(new B.Vector3(x, 1.7, z0 - .6), B.Matrix.IdentityReadOnly, S.getTransformMatrix(), vp), r = el.getBoundingClientRect();
      el.style.left = Math.max(r.width / 2 + 8, Math.min(innerWidth - r.width / 2 - 8, box.left + p.x * k)) + 'px'; el.style.top = Math.max(r.height + Math.max(64, (document.querySelector('#kMentor .kObj')?.getBoundingClientRect().bottom || 0) + 6), Math.min(innerHeight - 150, box.top + p.y * k)) + 'px'; el.classList.toggle('off', busy()); } catch {}
  }
  function step(now) {
    raf = 0; if (!o) return; const dt = Math.min(.25, (now - last) / 1000); last = now; place();
    if (o.fits() && !drag && !over && !typing() && !busy() && !document.hidden) { left -= dt; if (left <= 0) { const f = o.yes; return f('time'); } }
    const i = el?.querySelector('.y i'); if (i) i.style.width = o.fits() ? Math.min(100, 100 * (1 - left / o.secs)) + '%' : '0';
    raf = requestAnimationFrame(step);
  }
  function open(q) {
    close(); o = q; o.secs ||= 8; left = o.secs; over = false; last = performance.now();
    if (!document.getElementById('kShowCss')) { const s = document.createElement('style'); s.id = 'kShowCss'; s.textContent = CSS; document.head.appendChild(s); }
    el = document.createElement('div'); el.id = 'kShow'; el.innerHTML = '<span><b></b><small></small></span><button type="button" class="y" title="Yes, there">✓<i></i></button><button type="button" class="n" title="No, leave it">✕</button>';
    el.querySelector('.y').onclick = () => o?.yes('click'); el.querySelector('.n').onclick = () => o?.no(); el.onpointerenter = () => { over = true; }; el.onpointerleave = () => { over = false; left = Math.max(left, 4); };
    document.body.appendChild(el); paint(); place(); raf ||= requestAnimationFrame(step);
  }
  function refresh() { if (!o) return; left = o.secs; paint(); }
  function close() { if (!o && !el) return; o = null; drag = null; el?.remove(); el = null; ghost(null); }
  listen(window, 'pointerdown', e => {
    if (!o || e.button !== 0 || bar()?.tool?.() || !onMap(e)) return; const c = bar()?.cellAt?.(e), mine = has(c) && !bar()?.charAt?.(e);
    drag = { mine, x: e.clientX, y: e.clientY, at: c, moved: false, id: e.pointerId }; if (mine) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
  listen(window, 'pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return; if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.moved = true; if (!drag.mine) return; e.stopImmediatePropagation(); e.preventDefault();
    const c = drag.moved && bar()?.cellAt?.(e); if (c && (c.x !== drag.at.x || c.z !== drag.at.z) && o) { const d = { x: c.x - drag.at.x, z: c.z - drag.at.z }; drag.at = c; drag.sum = { x: (drag.sum?.x || 0) + d.x, z: (drag.sum?.z || 0) + d.z }; if (o.move(null, drag.sum)) { drag.sum = null; paint(); } }
  }, true);
  const up = e => {
    if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; if (!o) return; left = Math.max(left, 4);
    if (d.mine) { e.stopImmediatePropagation(); e.preventDefault(); if (!d.moved && e.type === 'pointerup') o.yes('click'); else { left = o.secs; o.dropped?.(); } return; }
    if (d.moved || e.type !== 'pointerup' || !d.at || bar()?.charAt?.(e)) return; if (o.move(d.at, null)) refresh(); else o.refused?.();
  };
  listen(window, 'pointerup', up, true); listen(window, 'pointercancel', up, true);
  return { open, refresh, close, on: () => !!o, left: () => o ? o.fits() ? left : null : null, dispose() { close(); for (const f of off) f(); cancelAnimationFrame(raf); } };
}
