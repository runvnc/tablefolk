// checks.mjs: what can be measured is measured, not watched (the video reviewer missed a body walking backwards, 2026-12-18).
//   tools/qa/qa.sh checks.mjs keeper-lair --run=c1 [--plant=backwards-body]     -> work/<run>/checks.json
// Every finding carries its numbers. "checked" says how much was really looked at: nothing checked is not a pass.
import fs from 'node:fs';
import path from 'node:path';
import { connect, openWorld, arg, positional, sleep, HERE } from './lib.mjs';
import { plant } from './plants.mjs';
const world = positional()[0] || 'keeper-lair', OUT = path.join(HERE, 'work', arg('run', 'run')); fs.mkdirSync(OUT, { recursive: true });
const { page, close } = await connect({ width: 1280, height: 720 });
const problems = await openWorld(page, world, { model: arg('model', 'none'), params: arg('gfx') ? 'gfx=' + arg('gfx') : '' });
if (arg('plant')) { console.log('planted:', await plant(page, String(arg('plant')))); await sleep(800); }
const findings = [], checked = {}, add = (check, what, data) => findings.push({ check, what, data });

// --- the interface: buttons and text under something else, words cut off
const ui = await page.evaluate(() => {
  const vis = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && +s.opacity > .3 && e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false; };
  const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : '')) + ' "' + (e.innerText || e.placeholder || e.title || '').trim().slice(0, 40) + '"';
  const out = []; let n = 0;
  const els = [...document.querySelectorAll('button,input,select,textarea,a,p,span,label,h1,h2,h3,div')].filter(e => vis(e) && (/BUTTON|INPUT|SELECT|TEXTAREA|A/.test(e.tagName) || [...e.childNodes].some(c => c.nodeType === 3 && c.data.trim().length > 1)));
  for (const e of els) { n++; const r = e.getBoundingClientRect(); let hid = 0, all = 0, by = null;
    if (r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
    if (getComputedStyle(e).pointerEvents !== 'none') for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) { const x = r.left + r.width * (i + .5) / 9, y = r.top + r.height * (j + .5) / 3; if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) { all++; hid++; by ||= 'the edge of the screen'; continue; }
      const t = document.elementFromPoint(x, y); all++; if (t && t !== e && !e.contains(t) && !t.contains(e)) { hid++; by = name(t); } }
    if (hid / (all || 1) > .12) out.push({ check: 'ui-covered', what: `${name(e)} is ${Math.round(hid / all * 100)}% covered by ${by}` });
    const s = getComputedStyle(e); if (e.scrollWidth > e.clientWidth + 3 && /hidden|clip/.test(s.overflowX)) out.push({ check: 'ui-cut', what: `${name(e)} is cut off (${e.scrollWidth} px of text in ${e.clientWidth})` });
    if (e.tagName === 'INPUT' && e.placeholder && !e.value) { const c = document.createElement('canvas').getContext('2d'); c.font = s.font; const w = c.measureText(e.placeholder).width, room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); if (w > room + 3) out.push({ check: 'ui-cut', what: `${name(e)}: its hint needs ${Math.round(w)} px and has ${Math.round(room)}` }); } }
  return { out, n };
});
checked.ui = ui.n; findings.push(...ui.out);

// --- surfaces: two faces in the same plane, over the same spot (they flicker as the camera moves), and props with nothing under them
const geo = await page.evaluate(() => {
  const sc = state.scene, B = BABYLON, bodies = new Set(state.characters.flatMap(c => c.root.getChildMeshes())), cells = new Map(), hits = new Map(), skipped = new Set(); let tris = 0;
  const v = [new B.Vector3(), new B.Vector3(), new B.Vector3()], STEP = .25;
  for (const m of sc.meshes) { if (bodies.has(m) || !m.isEnabled() || !m.isVisible || m.visibility < .5 || m.skeleton || m.infiniteDistance || m.billboardMode) continue;
    const mat = m.material; if (!mat || mat.alpha < .5 || mat.disableDepthWrite || (mat.zOffset || 0) !== 0 || (mat.zOffsetUnits || 0) !== 0) continue;
    const p = m.getVerticesData('position'), ix = m.getIndices(); if (!p || !ix) continue; if (ix.length * (m.thinInstanceCount || 1) > 1500000) { skipped.add(m.name); continue; }
    const wms = m.hasThinInstances ? m.thinInstanceGetWorldMatrices().map(w => w.multiply(m.computeWorldMatrix(true))) : [m.computeWorldMatrix(true)];
    for (const w of wms) for (let i = 0; i < ix.length; i += 3) {
      for (let k = 0; k < 3; k++) B.Vector3.TransformCoordinatesFromFloatsToRef(p[ix[i + k] * 3], p[ix[i + k] * 3 + 1], p[ix[i + k] * 3 + 2], w, v[k]);
      const n = v[1].subtract(v[0]).cross(v[2].subtract(v[0])), len = n.length(); if (len < .02) continue; n.scaleInPlace(1 / len);
      const ax = ['x', 'y', 'z'].find(a => Math.abs(n[a]) > .999); if (!ax || (ax === 'y' && (n.y > 0) !== (w.determinant() < 0))) continue; tris++;   // undersides are never seen
      const [a, b] = ax === 'x' ? ['y', 'z'] : ax === 'y' ? ['x', 'z'] : ['x', 'y'], h = v[0][ax], up = (n[ax] > 0) !== (w.determinant() < 0);
      const lo = q => Math.ceil(Math.min(v[0][q], v[1][q], v[2][q]) / STEP - .5), hi = q => Math.floor(Math.max(v[0][q], v[1][q], v[2][q]) / STEP - .5);
      if ((hi(a) - lo(a)) * (hi(b) - lo(b)) > 40000) { skipped.add(m.name + ' (a very large face)'); continue; }
      const side = (x, y, P, Q) => (x - Q[a]) * (P[b] - Q[b]) - (P[a] - Q[a]) * (y - Q[b]);
      for (let s = lo(a); s <= hi(a); s++) for (let t = lo(b); t <= hi(b); t++) { const x = (s + .5) * STEP, y = (t + .5) * STEP, d1 = side(x, y, v[0], v[1]), d2 = side(x, y, v[1], v[2]), d3 = side(x, y, v[2], v[0]);
        if ((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)) continue;
        const key = ax + '|' + s + '|' + t + '|' + Math.round(h / .02), list = cells.get(key) || cells.set(key, []).get(key);
        for (const o of list) if (o.m !== m && o.up === up && Math.abs(o.h - h) < .003 && o.mat !== mat) { const k = [o.m.name, m.name].map(q => q.replace(/[\d_.-]+$/, '')).sort().join(' + ') + ' (' + ax + ')', e = hits.get(k) || { n: 0, gapMm: +(Math.abs(o.h - h) * 1000).toFixed(2), at: ax === 'y' ? [x, h, y] : ax === 'x' ? [h, x, y] : [x, y, h] }; e.n++; hits.set(k, e); }
        if (!list.some(o => o.m === m)) list.push({ m, mat, h, up }); } } }
  const float = []; let props = 0;
  for (const q of state.props || []) { if (q.isDisposed?.() || !q.isEnabled() || !q.getChildMeshes().concat(q).some(m => m.getTotalVertices?.() && m.isVisible && m.visibility > .1)) continue; const own = new Set([q, ...q.getChildMeshes()]), bb = q.getHierarchyBoundingVectors(true, m => m.isVisible && m.visibility > .1); if (!isFinite(bb.min.y)) continue; props++;
    let best = Infinity; for (const [fx, fz] of [[.5, .5], [.2, .2], [.8, .2], [.2, .8], [.8, .8]]) { const r = new B.Ray(new B.Vector3(bb.min.x + (bb.max.x - bb.min.x) * fx, bb.min.y + .25, bb.min.z + (bb.max.z - bb.min.z) * fz), new B.Vector3(0, -1, 0), 6), h = sc.pickWithRay(r, m => !own.has(m) && !bodies.has(m) && m.isEnabled() && m.isVisible && m.visibility > .3); if (h?.hit) best = Math.min(best, h.distance - .25); }
    if (best > .12) float.push({ type: q.metadata?.type || q.name, gap: isFinite(best) ? +best.toFixed(2) : 'nothing below', at: q.getAbsolutePosition().asArray().map(n => +n.toFixed(1)) }); }
  return { tris, skipped: [...skipped], hits: [...hits], float, props };
});
checked.flatTriangles = geo.tris; checked.props = geo.props; if (geo.skipped.length) add('not-checked', 'surfaces NOT checked, too big: ' + geo.skipped.join(', '));
for (const [k, e] of geo.hits) if (e.n >= 2) add('same-plane', `${k}: ${e.n} spots ${e.gapMm} mm apart`, e);
for (const f of geo.float) add('floating', `${f.type} has ${f.gap} m of air under it`, f);

// --- bodies: which way they visibly face against where they go, legs that do not move, jumps, feet and floor, size
// the propped height of everything, for a look when a plant is missed: --dump
const ids = await page.evaluate(() => [...new Map([...state.characters].reverse().map(c => [c.charModel, c.id])).values()]);
const bodies = []; let measuredBodies = 0;
for (const id of ids.slice(0, 12)) {
  await page.evaluate(id => { const c = state.characters.find(c => c.id === id), sk = c.root.getChildMeshes().find(m => m.skeleton)?.skeleton, find = re => sk?.bones.filter(b => re.test(b.name)).map(b => b.getTransformNode?.()).filter(Boolean) || [];
    const own = new Set(c.root.getChildMeshes()), feet = find(/foot|toe|paw|ankle|hoof/i), toe = find(/toe(?!.*end)/i), ankle = find(/foot|ankle/i), head = find(/^head$|head$/i)[0], face = find(/headfront|jaw|nose|snout|muzzle/i)[0], hips = find(/hips|pelvis/i)[0], S = window.__qaS = { f: [], feet: feet.length, by: toe.length && ankle.length ? 'toes' : face && head ? 'face' : head && hips ? 'head from hips' : null, height: c.height };
    const mean = l => l.reduce((s, n) => s.add(n.getAbsolutePosition()), BABYLON.Vector3.Zero()).scale(1 / l.length);
    S.ob = state.scene.onAfterRenderObservable.add(() => { const p = c.root.position, fw = S.by === 'toes' ? mean(toe).subtract(mean(ankle)) : S.by === 'face' ? face.getAbsolutePosition().subtract(head.getAbsolutePosition()) : S.by ? head.getAbsolutePosition().subtract(hips.getAbsolutePosition()) : null;
      const low = feet.length ? Math.min(...feet.map(n => n.getAbsolutePosition().y)) : null; let floor = null;
      if (S.f.length % 10 === 0 && low !== null) { const h = state.scene.pickWithRay(new BABYLON.Ray(new BABYLON.Vector3(p.x, p.y + .5, p.z), new BABYLON.Vector3(0, -1, 0), 4), m => !own.has(m) && m.isEnabled() && m.isVisible && m.visibility > .3 && !/ring|select|shadow|marker|decal/i.test(m.name)); floor = h?.hit ? h.pickedPoint.y : null; }
      S.f.push([performance.now(), p.x, p.z, fw && fw.x, fw && fw.z, feet.length && hips ? feet[0].getAbsolutePosition().subtract(hips.getAbsolutePosition()).length() : null, low, floor, head && low !== null ? head.getAbsolutePosition().y - low : null]); }); }, id);
  for (const d of ['east', 'south', 'west', 'north', 'southeast', 'northwest']) { await page.evaluate(([id, d]) => { try { tablefolk.runAs(id, `walk(${d})`); } catch {} }, [id, d]); await sleep(1700); }
  const S = await page.evaluate(() => { const S = window.__qaS; state.scene.onAfterRenderObservable.remove(S.ob); return { f: S.f, by: S.by, height: S.height }; });
  const dots = [], step = []; let moved = 0, jump = 0, i0 = 0;
  for (let i = 1; i < S.f.length; i++) { const a = S.f[i - 1], b = S.f[i], d = Math.hypot(b[1] - a[1], b[2] - a[2]), dt = (b[0] - a[0]) / 1000; if (d > .5 && d / dt > 8) jump = Math.max(jump, d); if (!(dt > 0) || d / dt < .3) continue; moved += d; if (b[5] !== null) step.push(b[5]);
    if (b[3] !== null) { const l = Math.hypot(b[3], b[4]); if (l > .01) dots.push((b[3] * (b[1] - a[1]) + b[4] * (b[2] - a[2])) / (l * d)); } }
  const med = l => l.length ? [...l].sort((a, b) => a - b)[l.length >> 1] : null, gap = med(S.f.filter(f => f[7] !== null).map(f => f[6] - f[7])), tall = med(S.f.map(f => f[8]).filter(n => n !== null)), facing = med(dots), legs = step.length ? Math.max(...step) - Math.min(...step) : null;
  const r = { id, moved: +moved.toFixed(2), facing: facing && +facing.toFixed(2), by: S.by, legSwing: legs && +legs.toFixed(3), feetAboveFloor: gap && +gap.toFixed(3), headHeight: tall && +tall.toFixed(2), height: S.height, samples: S.f.length }; bodies.push(r);
  if (moved < .8) { add('not-checked', `${id} walked only ${r.moved} m: its movement is NOT checked`, r); } else { measuredBodies++;
    if (facing === null) add('not-checked', `${id}: no bones to tell which way it faces`, r); else if (facing < .5) add('facing', `${id} moves ${facing < -.5 ? 'backwards' : 'sideways'} (its ${S.by} against its travel: ${r.facing}; 1 is forwards)`, r);
    if (legs !== null && legs < .015) add('sliding', `${id} slides: its legs move ${Math.round(legs * 1000)} mm over ${r.moved} m`, r); }
  if (jump) add('jump', `${id} jumps ${jump.toFixed(2)} m in one frame`, r);
  if (gap !== null && (gap < -.06 || gap > .25)) add('feet', `${id}'s feet are ${Math.abs(gap).toFixed(2)} m ${gap < 0 ? 'under' : 'above'} the floor`, r);
  if (tall && S.height && (tall / S.height < .5 || tall / S.height > 1.4)) add('size', `${id}: head ${tall.toFixed(2)} m above its feet, a body of ${S.height} m`, r);
}
checked.bodies = `${measuredBodies} of ${ids.length} kinds`;
for (const p of problems) add('page', p.text, p);
fs.writeFileSync(path.join(OUT, 'checks.json'), JSON.stringify({ world, plant: arg('plant', null), checked, bodies, findings }, null, 1));
console.log('checked', JSON.stringify(checked)); for (const b of bodies) console.log(' ', JSON.stringify(b)); for (const f of findings) console.log(`  [${f.check}] ${f.what}`);
await close();
