// peek-sweep.mjs: can a player outside a house see into it? (2026-12-20; the owner: "I should not be able to peek inside
// buildings by walking near but outside their walls ... I zoom in and out and look at things ... it doesn't always happen")
// For each walk-in kit house: the player on every square touching its walls from outside and on every third square
// a step further out; at each, the follow camera turned all the way round (8 directions), tilted (3) and zoomed
// (closest, middle, far), and first person in 8 directions. A view is bad when, with the player outside that house:
//   eye   the camera's eye is inside the house (within 12 cm of its walls' outer faces, or under its roof)
//   cut   one of its wall squares is cut down by the cutaway
//   roof  its room shows (its floors drawn: the roof faded, its contents not hidden) with no door of it within 3.3 m
//         and every door of it shut
// Run on the box: CDP_PORT=9471 node tools/qa/peek-sweep.mjs dragon-midnight --run=peek-before [--houses=3] [--shots=6]
//   --every=11 a sample: every 11th square (about a minute); --rebuild rebuilds the walls before each house's squares
//   (new floor meshes: the 3,512 'roof' views of 2026-12-20 were those, left drawn)
// Writes work/<run>/peek.json (counts, every bad view) and bad-<n>.jpg for the first bad views of each kind.
import fs from 'node:fs';
import path from 'node:path';
import { connect, openWorld, arg, positional, sleep, HERE } from './lib.mjs';

const world = positional()[0] || 'dragon-midnight', OUT = path.join(HERE, 'work', arg('run', 'peek')); fs.mkdirSync(OUT, { recursive: true });
const { page, close } = await connect({ width: 1280, height: 720 });
await openWorld(page, world, { model: 'none', params: arg('params', '') });
const ev = (f, a) => page.evaluate(f, a);
// the world's own opening card ("Begin") answered, the interface hidden for the pictures
await ev(() => { document.querySelector('#welcome')?.remove(); document.querySelectorAll('.scn-intro, #scenarioIntro').forEach(e => e.remove());
  for (const b of document.querySelectorAll('button')) if (/^\s*(Begin|Start|Play)\s*$/i.test(b.innerText) && b.offsetParent) b.click(); });
await sleep(800);
await ev(() => tablefolkLive?.stop?.());   // (nobody walks about and opens doors while the views are judged)
await sleep(800);
await ev(() => { let s = document.getElementById('qaHideHud'); if (!s) { s = document.createElement('style'); s.id = 'qaHideHud'; s.textContent = 'body > *:not(#renderCanvas):not(#qaMirror):not(:has(#renderCanvas)), #renderCanvas ~ *:not(#qaMirror) { visibility: hidden !important }'; document.head.append(s); } });

// the houses: walls, doors and inside squares, and a box like buildings.js houseBox (the walls' outer faces + 12 cm,
// the ground to the ridge)
const houses = await ev(n => (window.tablefolkBuildings?.list?.() || []).slice(0, n).map(b => { const [x0, z0, x1, z1] = b.A.bbox;
  return { key: b.key, walls: [...b.sp.walls], doors: [...b.sp.doors], inside: [...b.sp.inside], box: { x0: x0 + 1 - .12 - .09, z0: z0 + 1 - .12 - .09, x1: x1 - 1 + .12 + .09, z1: z1 - 1 + .12 + .09, y0: b.top, y1: b.top + b.A.zr + .3 } }; }), +arg('houses', 3));
console.log(houses.length, 'houses:', houses.map(h => h.key).join(' '));

// --replay=<run>: no sweep, pictures of the bad views of an earlier run (the same views, this build)
const replay = arg('replay', '') ? JSON.parse(fs.readFileSync(path.join(HERE, 'work', String(arg('replay')), 'peek.json'), 'utf8')) : null;
const sweep = replay ? { ...replay, list: replay.list.filter(b => !arg('kind') || b.why.some(w => w[0] === arg('kind'))) } : await ev(async ({ houses, every, rebuild }) => {
  const frames = n => new Promise(r => { let k = 0; const o = state.scene.onAfterRenderObservable.add(() => { if (++k >= n) { state.scene.onAfterRenderObservable.remove(o); r(); } }); });
  const K = (x, z) => x + ',' + z, g = state.playerAvatar, B = window.tablefolkBuildings, C = window.tablefolkCutaway;
  const sets = houses.map(h => ({ ...h, W: new Set(h.walls), I: new Set([...h.inside, ...h.doors]), D: h.doors.map(k => k.split(',').map(Number)) }));
  const floorsOf = h => state.scene.meshes.filter(m => /^tt_floor_room/.test(m.name) && m.isEnabled() && !m.isDisposed() && (() => { const c = m.getBoundingInfo().boundingBox.centerWorld; return h.I.has(K(Math.round(c.x), Math.round(c.z))); })()).length;
  const out = { views: 0, bad: { eye: 0, cut: 0, roof: 0 }, badViews: 0, list: [], byMode: { follow: 0, first: 0 }, badByMode: { follow: 0, first: 0 } };
  const judge = (spot, view) => {
    const cam = state.scene.activeCamera, e = cam.globalPosition || cam.position, me = g.logicalPos || g.root.position, mk = K(Math.round(me.x), Math.round(me.z)), why = [];
    for (const h of sets) {
      if (h.I.has(mk)) continue;   // the player is in this one
      const b = h.box;
      if (e.x > b.x0 && e.x < b.x1 && e.z > b.z0 && e.z < b.z1 && e.y > b.y0 && e.y < b.y1) why.push(['eye', h.key]);
      if (!state.firstPerson && C?.cutAt && h.walls.some(k => { const [x, z] = k.split(',').map(Number); return C.cutAt(x, z); })) why.push(['cut', h.key]);
      // (an open door is a real opening: its room may show through it)
      const open = h.D.some(([x, z]) => (state.doorLeaves || []).some(l => l.x === x && l.z === z && Math.abs(l.angle || 0) > .02));
      if (floorsOf(h) && !open && !h.D.some(([x, z]) => Math.hypot(me.x - x, me.z - z) < 3.3)) why.push(['roof', h.key]);
    }
    out.views++; out.byMode[view.mode]++;
    if (why.length) { out.badViews++; out.badByMode[view.mode]++; for (const [k] of why) out.bad[k]++; if (out.list.length < 4000) out.list.push({ spot, view, why, eye: [e.x, e.y, e.z].map(v => +v.toFixed(2)), cam: { r: +(cam.radius ?? 0).toFixed(2) } }); }
  };
  for (const h of sets) {
    // squares touching the walls from outside, and every third one a step further out
    const ring = (d) => { const s = new Set(); for (const k of h.W) { const [x, z] = k.split(',').map(Number); for (let dx = -d; dx <= d; dx++) for (let dz = -d; dz <= d; dz++) { const q = K(x + dx, z + dz); if (!h.W.has(q) && !h.I.has(q) && Math.max(Math.abs(dx), Math.abs(dz)) === d) s.add(q); } }
      for (const k of [...s]) { const [x, z] = k.split(',').map(Number); for (const o of sets) if (o.W.has(k) || o.I.has(k)) s.delete(k); if (d > 1) { let near = false; for (const w of h.W) { const [a, b] = w.split(',').map(Number); if (Math.max(Math.abs(a - x), Math.abs(b - z)) < d) near = true; } if (near) s.delete(k); } } return [...s]; };
    const spots = [...ring(1), ...ring(2).filter((_, i) => i % 3 === 0)].filter((_, i) => i % every === 0);
    if (rebuild) { rebuildWallVisuals(); await frames(5); }
    for (const sp of spots) {
      const [x, z] = sp.split(',').map(Number);
      if (state.firstPerson) tablefolk.setCameraView('follow');
      tablefolk.setCharacterLogicalPosition(g, { x, z }); state.followOffset = null; state.camera.setTarget(new BABYLON.Vector3(x, .6, z), false, false, true);
      await frames(8);
      for (let a = 0; a < 8; a++) for (const beta of [.5, .95, 1.42]) for (const r of [2.5, 6, 16]) {
        const cam = state.camera; cam.alpha = Math.PI / 2 + a * Math.PI / 4; cam.beta = beta; cam.radius = r; state.followOffset = null;
        await frames(5); judge(sp, { mode: 'follow', alpha: +(a * 45), beta, r });
      }
      tablefolk.setCameraView('first'); await frames(4);
      for (let a = 0; a < 8; a++) { state.fpYaw = a * Math.PI / 4; state.fpPitch = .05; await frames(3); judge(sp, { mode: 'first', yaw: a * 45 }); }
      tablefolk.setCameraView('follow');
    }
  }
  return out;
}, { houses, every: +arg('every', 1), rebuild: !!arg('rebuild', false) });
console.log('views', sweep.views, 'bad', sweep.badViews, JSON.stringify(sweep.bad), 'by mode', JSON.stringify(sweep.badByMode), 'of', JSON.stringify(sweep.byMode));

// pictures of the first bad views of each kind (the view set up again)
const shots = +arg('shots', 6), seen = {}, every = Math.max(1, Math.floor(sweep.list.length / (shots * 4))); let n = 0;
for (const [i, b] of sweep.list.entries()) {
  if (i % every) continue;   // (spread over the run: the first ones are all one spot)
  const kind = b.why[0][0]; if ((seen[kind] || 0) >= Math.ceil(shots / 3) || n >= shots) continue; seen[kind] = (seen[kind] || 0) + 1; n++;
  await ev(async b => { const [x, z] = b.spot.split(',').map(Number), g = state.playerAvatar; tablefolk.setCameraView('follow'); tablefolk.setCharacterLogicalPosition(g, { x, z }); state.followOffset = null;
    state.camera.setTarget(new BABYLON.Vector3(x, .6, z), false, false, true);
    if (b.view.mode === 'first') { tablefolk.setCameraView('first'); state.fpYaw = b.view.yaw * Math.PI / 180; state.fpPitch = .05; }
    else { const c = state.camera; c.alpha = Math.PI / 2 + b.view.alpha * Math.PI / 180; c.beta = b.view.beta; c.radius = b.view.r; } }, b);
  await sleep(900);
  await page.screenshot({ path: path.join(OUT, `bad-${n}-${kind}.jpg`), type: 'jpeg', quality: 85 });
  b.picture = `bad-${n}-${kind}.jpg`;
}
await ev(() => tablefolk.setCameraView('follow'));
if (!replay) fs.writeFileSync(path.join(OUT, 'peek.json'), JSON.stringify({ world, houses: houses.map(h => h.key), ...sweep }, null, 1));
console.log('wrote', OUT);
await close();
process.exit(0);
