// kit-floors-test.mjs: a kit house's room floors stay hidden under its whole roof when the walls are rebuilt
// (2026-12-22). A rebuild (a wall dug, a door placed, a texture arrived) makes new floor meshes, drawn by default;
// roofs.js kitHide touched them only when its own hidden/shown state changed, so a house whose state did not change
// had its floors drawn from everywhere until the player next came near its door.
// For each walk-in house: the player far from every door, floors counted; the walls rebuilt, counted again; then the
// player beside its door (they must be drawn there), and away again.
//   CDP_PORT=9223 QA_BASE=http://localhost:8001 node tools/qa/kit-floors-test.mjs [world ...]
import { connect, openWorld, positional } from './lib.mjs';

const worlds = positional().length ? positional() : ['dragon-midnight', 'hearthvale'];
const { page, close } = await connect({ width: 640, height: 360 });
let bad = 0;
for (const world of worlds) {
  await openWorld(page, world, { model: 'none', params: 'gfx=light' });
  const r = await page.evaluate(async () => {
    window.tablefolkLive?.stop?.();
    for (const b of document.querySelectorAll('button')) if (/^\s*(Begin|Start|Play)\s*$/i.test(b.innerText) && b.offsetParent) b.click();
    const wait = ms => new Promise(r => setTimeout(r, ms)), g = state.playerAvatar;
    const houses = tablefolkBuildings.list().map(b => ({ key: b.key, I: new Set([...b.sp.inside, ...b.sp.doors]), D: [...b.sp.doors].map(k => k.split(',').map(Number)) }));
    const doors = houses.flatMap(h => h.D);
    // [drawn, all] floor meshes of a house
    const floors = h => { const f = state.scene.meshes.filter(m => /^tt_floor_room/.test(m.name) && !m.isDisposed() && (() => { const c = m.getBoundingInfo().boundingBox.centerWorld; return h.I.has(Math.round(c.x) + ',' + Math.round(c.z)); })()); return [f.filter(m => m.isEnabled()).length, f.length]; };
    // moved, then until the house's floors are as wanted (all or none drawn), at most 2 s
    const put = async (x, z, h, want) => { tablefolk.setCharacterLogicalPosition(g, { x, z }); for (let t = 0; t < 20; t++) { await wait(100); if (h && (floors(h)[0] > 0) === want) break; } };
    // a standable square at least 6 from every door
    let far = null;
    for (let d = 6; d < 30 && !far; d++) for (let x = -d; x <= d && !far; x++) for (let z = -d; z <= d && !far; z++)
      if (hasGroundAt(x, z) && !isBlocked(x, z) && !houses.some(h => h.I.has(x + ',' + z)) && doors.every(([a, b]) => Math.hypot(a - x, b - z) > 6)) far = [x, z];
    if (!far) return { error: 'no square far from the doors' };
    const out = [];
    await put(...far); const before = houses.map(floors);
    rebuildWallVisuals(); await wait(600); const rebuilt = houses.map(floors);
    for (const [i, h] of houses.entries()) {
      const [x, z] = h.D[0] || [];
      if (x != null) await put(x, z, h, true); const near = floors(h);
      await put(...far, h, false); out.push({ house: h.key, open: (state.doorLeaves || []).filter(l => h.D.some(([a, b]) => l.x === a && l.z === b) && Math.abs(l.angle || 0) > .02).map(l => [l.x, l.z, +l.angle.toFixed(2), (state.characters || []).filter(c => c !== g).map(c => [c.name, Math.hypot((c.logicalPos || c.root.position).x - l.x, (c.logicalPos || c.root.position).z - l.z)]).filter(c => c[1] < 2).map(c => c[0]).join(' ')]), before: before[i], rebuilt: rebuilt[i], atDoor: near, away: floors(h) });
    }
    return { far, out };
  });
  if (r.error) { console.log(world, 'ERROR', r.error); bad++; continue; }
  for (const h of r.out) {
    // (a door somebody else stands in is open, and its room shows through it: only that the floors come back is asked)
    const ok = h.before[1] > 0 && h.atDoor[0] > 0 && (h.open.length ? h.open.every(d => d[3]) : h.before[0] === 0 && h.rebuilt[0] === 0 && h.away[0] === 0); if (!ok) bad++;
    console.log(ok ? 'ok  ' : 'FAIL', world, h.house, 'floors drawn/all: far', h.before.join('/'), '| walls rebuilt', h.rebuilt.join('/'), '| at its door', h.atDoor.join('/'), '| away', h.away.join('/'), h.open.length ? 'doors open ' + JSON.stringify(h.open) : '');
  }
}
await close();
console.log(bad ? bad + ' failed' : 'all passed');
process.exit(bad ? 1 : 0);
