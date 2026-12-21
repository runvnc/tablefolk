// walls-shots.mjs: houses' frames and walls up close, for flicker (faces in one plane) and for seeing into a house from
// outside (2026-12-20; the owner: "still seeing z-fighting in window frames and door frames", "I should not be able to
// peek inside buildings by walking near but outside their walls"). Run on the box (tablefolk-qa skill):
//   CDP_PORT=9471 node tools/qa/walls-shots.mjs dragon-midnight --run=walls-before [--houses=4]
// Writes work/<run>/: frames-<spot>.png (8 frames of a 2 mm-a-frame camera move, cropped), peek-<spot>.jpg (the game's
// own follow camera, or first person), and report.json: frame rate, flicker per spot (pixels that change a lot between
// frames while the camera barely moves: a still picture changes little, faces in one plane swap), faces in one plane
// measured on the drawn meshes (kit structure, roofs and pieces, the same material included), what showed inside.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { connect, openWorld, arg, positional, sleep, HERE } from './lib.mjs';

const world = positional()[0] || 'dragon-midnight', OUT = path.join(HERE, 'work', arg('run', 'walls')); fs.mkdirSync(OUT, { recursive: true });
const { page, close } = await connect({ width: 1280, height: 720 });
const problems = await openWorld(page, world, { model: 'none', params: arg('gfx') ? 'gfx=' + arg('gfx') : '' });
const ev = (f, a) => page.evaluate(f, a);
await ev(() => { document.querySelector('#welcome')?.remove(); document.querySelectorAll('.scn-intro, #scenarioIntro').forEach(e => e.remove());
  let s = document.getElementById('qaHideHud'); if (!s) { s = document.createElement('style'); s.id = 'qaHideHud'; s.textContent = 'body > *:not(#renderCanvas):not(#qaMirror):not(:has(#renderCanvas)), #renderCanvas ~ *:not(#qaMirror) { visibility: hidden !important }'; document.head.append(s); } });
const report = { world, problems: [], fps: {}, flicker: [], samePlane: null, peek: [] };
const frames = () => ev(() => new Promise(r => { let n = 0; const o = state.scene.onAfterRenderObservable.add(() => { if (++n >= 3) { state.scene.onAfterRenderObservable.remove(o); setTimeout(r, 120); } }); }));
const shot = async (file, clip) => { await frames(); return page.screenshot({ path: file, type: file.endsWith('.png') ? 'png' : 'jpeg', ...(file.endsWith('.png') ? {} : { quality: 85 }), clip }); };

// ---- frame rate with the game's own follow camera (6 s, after 3 s to settle)
await ev(() => tablefolk.setCameraView?.('follow')); await sleep(3000);
report.fps.follow = await ev(() => new Promise(r => { const t = [], o = state.scene.getEngine().onEndFrameObservable.add(() => t.push(performance.now()));
  setTimeout(() => { state.scene.getEngine().onEndFrameObservable.remove(o); const d = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
    r({ frames: t.length, fps: +((t.length - 1) / ((t.at(-1) - t[0]) / 1000)).toFixed(1), p50ms: +d[d.length >> 1].toFixed(1), p95ms: +d[Math.floor(d.length * .95)].toFixed(1) }); }, 6000); }));
console.log('fps', JSON.stringify(report.fps.follow));

// ---- the kit houses and their windows and doors (the reference frame: X = x, Y = z, Z up; emitted as (X, Z + top, Y))
const houses = await ev(() => (window.tablefolkBuildings?.list?.() || []).concat(window.tablefolkBuildings?.closedList?.() || []).map(b => ({ key: b.key, top: b.top, bbox: b.A.bbox, H: b.A.H,
  spots: b.A.placed.filter(p => p.name === 'window' || p.name === 'window_shut' || p.name === 'door').map(p => ({ name: p.name, loc: p.loc, ang: p.ang })) })));
console.log(houses.length, 'houses');
const nHouses = +arg('houses', 4);
const picked = houses.filter(h => h.spots.length).slice(0, nHouses);

// faces in one plane on the drawn kit meshes (the measured check of checks.mjs, narrowed to the houses and with the same
// material counted too: a corner of plaster on plaster flickers as well)
report.samePlane = await ev(() => {
  const B = BABYLON, cells = new Map(), hits = new Map(), v = [new B.Vector3(), new B.Vector3(), new B.Vector3()], STEP = .05; let tris = 0;
  const kit = state.scene.meshes.filter(m => /^(wall_kit|roof_kit|wall_kitpiece_(?!tpl))/.test(m.name) && !/_far$/.test(m.name) && m.isEnabled() && (m.isVisible || m.hasThinInstances));
  for (const m of kit) { const p = m.getVerticesData('position'), ix = m.getIndices(); if (!p || !ix) continue;
    const wms = m.hasThinInstances ? m.thinInstanceGetWorldMatrices().map(w => w.multiply(m.computeWorldMatrix(true))) : [m.computeWorldMatrix(true)];
    if (!wms.length) continue;
    for (const [wi, w] of wms.entries()) for (let i = 0; i < ix.length; i += 3) {
      for (let k = 0; k < 3; k++) B.Vector3.TransformCoordinatesFromFloatsToRef(p[ix[i + k] * 3], p[ix[i + k] * 3 + 1], p[ix[i + k] * 3 + 2], w, v[k]);
      const n = v[1].subtract(v[0]).cross(v[2].subtract(v[0])), len = n.length(); if (len < 1e-5) continue; n.scaleInPlace(1 / len);
      const ax = ['x', 'y', 'z'].find(a => Math.abs(n[a]) > .999); if (!ax) continue; tris++;
      const [a, b] = ax === 'x' ? ['y', 'z'] : ax === 'y' ? ['x', 'z'] : ['x', 'y'], h = v[0][ax];
      const lo = q => Math.ceil(Math.min(v[0][q], v[1][q], v[2][q]) / STEP - .5), hi = q => Math.floor(Math.max(v[0][q], v[1][q], v[2][q]) / STEP - .5);
      if ((hi(a) - lo(a)) * (hi(b) - lo(b)) > 20000) continue;
      const side = (x, y, P, Q) => (x - Q[a]) * (P[b] - Q[b]) - (P[a] - Q[a]) * (y - Q[b]);
      for (let s = lo(a); s <= hi(a); s++) for (let t = lo(b); t <= hi(b); t++) { const x = (s + .5) * STEP, y = (t + .5) * STEP, d1 = side(x, y, v[0], v[1]), d2 = side(x, y, v[1], v[2]), d3 = side(x, y, v[2], v[0]);
        if ((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)) continue;
        const key = ax + '|' + s + '|' + t + '|' + Math.round(h / .01), list = cells.get(key) || cells.set(key, []).get(key), me = m.name + '#' + wi + '#' + i;
        for (const o of list) if (o.id !== me && !(o.m === m && o.wi === wi && o.tri === i) && Math.abs(o.h - h) < .0005 && (o.m !== m || o.wi !== wi)) {
          const k = [o.m.name, m.name].sort().join(' + ') + ' (' + ax + ')', e = hits.get(k) || { n: 0, at: ax === 'y' ? [x, h, y] : ax === 'x' ? [h, x, y] : [x, y, h] }; e.n++; hits.set(k, e); }
        if (!list.some(o => o.m === m && o.wi === wi && o.tri === i)) list.push({ m, wi, tri: i, h, id: me }); } } }
  return { tris, meshes: kit.map(m => m.name), hits: [...hits].sort((a, b) => b[1].n - a[1].n).slice(0, 40).map(([k, e]) => ({ pair: k, spots: e.n, at: e.at.map(q => +q.toFixed(2)) })) };
});
console.log('same plane:', report.samePlane.tris, 'triangles;', report.samePlane.hits.slice(0, 12).map(h => h.pair + ' ' + h.spots).join('; '));

// ---- flicker: a free camera, moved 2 mm a frame across a window or a door, near and far. The game's free view
// meanwhile: with the follow view on, a house between our camera and the player is ghosted (buildings.js ghost)
await ev(() => tablefolk.setCameraView?.('overview'));
const cam = (eye, at) => ev(([e, a]) => { const sc = state.scene, B = BABYLON;
  if (!window.__qaCam) { window.__qaCam = new B.FreeCamera('qaCam', new B.Vector3(0, 5, 5), sc); __qaCam.minZ = .05; __qaCam.maxZ = 600; }
  if (sc.activeCamera !== __qaCam) { window.__qaPrev = sc.activeCamera; __qaCam.fov = .8; sc.activeCamera = __qaCam; }
  window.tablefolkCutaway?.clear?.(); __qaCam.position.set(...e); __qaCam.setTarget(new B.Vector3(...a)); }, [eye, at]);
const pgm = f => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
let spotN = 0;
for (const h of picked) {
  const byKind = {}; for (const s of h.spots) byKind[s.name === 'door' ? 'door' : 'window'] ||= s;
  for (const s of Object.values(byKind)) {
    const n = [Math.cos(s.ang - Math.PI / 2), Math.sin(s.ang - Math.PI / 2)], A = [-n[1], n[0]];   // the wall's outward normal and its run (reference x, y)
    const mid = s.name === 'door' ? .85 : .35, P = [s.loc[0], s.loc[2] + h.top + mid, s.loc[1]];
    // distances from 1.2 to 12 m, and from the left, the right, in front and from above (the flicker shows at some only)
    for (const dist of [1.2, 2.2, 4, 7, 12]) for (const [side, up, label] of [[.55, .15, 'left'], [-.55, .15, 'right'], [.05, .1, 'front'], [.3, .9, 'above']]) {
      const name = `${++spotN}-${s.name}-${dist}m-${label}`, dir = path.join(OUT, 'f-' + name); fs.mkdirSync(dir, { recursive: true });
      const eye0 = [P[0] + n[0] * dist + A[0] * dist * side, P[1] + .5 + dist * up, P[2] + n[1] * dist + A[1] * dist * side];
      const files = [];
      for (let i = 0; i < 8; i++) { const e = [eye0[0] + A[0] * .002 * i, eye0[1], eye0[2] + A[1] * .002 * i]; await cam(e, P); const f = path.join(dir, String(i).padStart(2, '0') + '.png'); await shot(f, { x: 400, y: 180, width: 480, height: 360 }); files.push(f); }
      // pixels that change by more than 40 of 255 between two frames 2 mm apart, the median over the 7 pairs
      const g = files.map(pgm), ch = []; for (let i = 1; i < g.length; i++) { let c = 0; for (let j = 0; j < g[i].length; j++) if (Math.abs(g[i][j] - g[i - 1][j]) > 40) c++; ch.push(c); }
      ch.sort((a, b) => a - b); const r = { spot: name, house: h.key, median: ch[3], max: ch.at(-1) }; report.flicker.push(r); console.log('flicker', JSON.stringify(r));
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(dir, '%02d.png'), '-vf', 'tile=4x2', '-frames:v', '1', path.join(OUT, 'frames-' + name + '.png')]);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}
await ev(() => { if (window.__qaPrev && !__qaPrev.isDisposed()) state.scene.activeCamera = __qaPrev; });

// ---- seeing in: the player outside a house (north of it: the house between the follow camera and them; beside a wall),
// and inside, with the game's own follow camera; first person up against a wall
const peekAt = async (name, x, z, view, yaw) => {
  const info = await ev(([x, z, view, yaw]) => { const s = state; tablefolk.setCharacterLogicalPosition(s.playerAvatar, { x, z });
    tablefolk.setCameraView?.(view); if (view === 'first' && yaw != null) { s.fpYaw = yaw * Math.PI / 180; s.fpPitch = .05; } return { fp: s.firstPerson, cam: s.scene.activeCamera?.name }; }, [x, z, view, yaw]);
  await sleep(1800);
  const seen = await ev(() => { const R = window.tablefolkRoofs?.shells?.() || [], kit = (window.tablefolkBuildings?.list?.() || []).length;
    const folkShown = state.characters.filter(c => c !== state.playerAvatar && c.root.isEnabled()).length, cut = window.tablefolkCutaway?.cutKey;
    const floors = state.scene.meshes.filter(m => /^tt_floor_room/.test(m.name) && m.isEnabled()).length;
    return { cutKey: cut, roomFloorsShown: floors, folkShown, kit }; });
  await shot(path.join(OUT, 'peek-' + name + '.jpg'));
  const r = { spot: name, x, z, view, ...info, ...seen }; report.peek.push(r); console.log('peek', JSON.stringify(r));
};
for (const [i, h] of picked.filter(h => !h.key.startsWith('closed:')).slice(0, 3).entries()) {
  const [x0, y0, x1, y1] = h.bbox, cx = Math.round((x0 + x1) / 2), cz = Math.round((y0 + y1) / 2);   // bbox: the walls' squares +- 1
  await peekAt(`${i + 1}-north-outside`, cx, y0, 'follow');
  await peekAt(`${i + 1}-west-outside`, x0, cz, 'follow');
  await peekAt(`${i + 1}-east-outside`, x1, cz + 1, 'follow');
  await peekAt(`${i + 1}-inside`, cx, cz, 'follow');
  await peekAt(`${i + 1}-fp-wall-outside`, cx, y0, 'first', 0);   // first person facing the house's north wall (+z), outside
}
await ev(() => tablefolk.setCameraView?.('follow'));
report.problems = problems.slice(0, 20);
{ const m = report.flicker.map(f => f.median).sort((a, b) => a - b); report.flickerSum = { views: m.length, total: m.reduce((a, b) => a + b, 0), over200: m.filter(v => v > 200).length, worst: report.flicker.slice().sort((a, b) => b.median - a.median).slice(0, 5) }; console.log('flicker sum', JSON.stringify(report.flickerSum)); }
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
console.log('wrote', OUT);
await close();
process.exit(0);
