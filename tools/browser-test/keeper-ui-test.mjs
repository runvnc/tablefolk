// keeper-ui-test.mjs: The Keeper's Lair's player-facing fixes of 2026-12-14, checked in the game (no model):
//   each new lesson told once; a drag with Mark marks at once; the Headmaster's message off the Mark and power bars;
//   "dig the wall in front of you" digs beside the kobold told; the heartbeat faint far off and loud close up;
//   and what the orbit / zoom pivot (the pick under the pointer) hits, against what is drawn there.
//   CDP_PORT=9231 node tools/browser-test/keeper-ui-test.mjs [--shots=dir] [--base=http://localhost:8000]
import { chromium } from 'playwright-core';
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const SHOTS = arg('shots', ''), BASE = arg('base', 'http://localhost:8000');
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const page = b.contexts()[0].pages()[0] || await b.contexts()[0].newPage();
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
const ev = (f, a) => page.evaluate(f, a);
const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
let fails = 0; const ok = (n, c, i = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, i ? '- ' + String(i).slice(0, 600) : ''); return c; };
const shot = async n => { if (SHOTS) { await page.screenshot({ path: `${SHOTS}/${n}.png` }); console.log('     shot', n); } };
const tell = async (who, text) => {
  for (let i = 0; i < 4; i++) {
    const n0 = await ev(() => (window.__says || []).length);
    await ev(([w, t]) => { const g = state.characters.find(c => c.id === w); tablefolk.selectCharacter(g); document.getElementById('chatTo').value = w; document.getElementById('chatInput').value = t; }, [who, text]);
    await page.click('#chatSend');
    for (let k = 0; k < 8; k++) { await page.waitForTimeout(500); if (await ev(n => (window.__says || []).length > n, n0)) return ev(() => (window.__says || []).slice(-1).join(' | ')); }
  }
  return ev(() => (window.__says || []).slice(-1).join(' | '));
};

await page.addInitScript(() => { try { localStorage.setItem('tablefolkTtsEnabled', '0'); } catch {} });
await page.goto(`${BASE}/app/?t=${Date.now()}&intro=0&model=none&scenario=/scenarios/keeper-lair.json`);
await page.waitForFunction(() => window.tablefolkScenario?.active && window.tablefolkKeeper?.mentor && state.characters?.length >= 3, null, { timeout: 90000 });
await page.waitForTimeout(3000);
await ev(() => { window.__says = []; addEventListener('tablefolk-say', e => __says.push(e.detail.agentId + ': ' + e.detail.text)); tablefolkLive?.start?.(); });
await page.mouse.click(5, 450);   // a gesture: the audio context may start

// ---- 1. a new lesson is told once
const said0 = await tell('kobold1', 'dig out the gold east of the heart');
ok('lesson 1 ordered', /gold/i.test(said0), said0);
const end = Date.now() + 150000; while (Date.now() < end && await ev(() => tablefolkKeeper.mentor.index()) < 1) await page.waitForTimeout(1000);
const told = await ev(() => { const m = tablefolkKeeper.mentor, l = m.lesson(), key = String(l?.say || '').replace(/\{[^}]*\}/g, '').slice(0, 40); return { id: l?.id, n: m.history().filter(h => h.text.includes(key)).length, hist: m.history().slice(-3).map(h => h.text.slice(0, 90)) }; });
ok(`lesson 2 (${told.id}) told once`, told.n === 1, `${told.n} times: ${JSON.stringify(told.hist)}`);

// ---- 2. Mark: a drag marks at once
await ev(() => { const c = state.scene.activeCamera, h = tablefolkKeeper.heart(); c.setTarget(new BABYLON.Vector3(h.x, 0, h.z)); c.radius = 16; });
await page.waitForTimeout(800);
const target = await ev(() => {
  // a run of 3 rock squares (not the edge) next to dug floor, near the heart, drawn on screen
  const K = tablefolkKeeper, h = K.heart(), sc = state.scene, cam = sc.activeCamera, eng = sc.getEngine();
  // (render pixels to CSS pixels: the canvas may render at a fraction of its size, Retro 3D's 800 x 450)
  const cv = eng.getRenderingCanvas(), k = cv.clientWidth / eng.getRenderWidth(), r0 = cv.getBoundingClientRect();
  const proj = (x, y, z) => { const v = BABYLON.Vector3.Project(new BABYLON.Vector3(x, y, z), BABYLON.Matrix.Identity(), sc.getTransformMatrix(), cam.viewport.toGlobal(eng.getRenderWidth(), eng.getRenderHeight())); return { x: v.x * k + r0.left, y: v.y * k + r0.top }; };
  const top = (window.tablefolkCellTop?.max || 1.3);
  for (let r = 2; r < 9; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    const x = Math.round(h.x) + dx, z = Math.round(h.z) + dz;
    if (![0, 1, 2].every(i => K.isRock(x + i, z)) || [0, 1, 2].some(i => K.planMap().isEdge(x + i, z))) continue;
    const a = proj(x, top, z), c = proj(x + 2, top, z);
    if (a.x > 200 && a.x < 1400 && a.y > 150 && a.y < 650 && c.x > 200 && c.x < 1400) return { x, z, a: { x: a.x, y: a.y }, c: { x: c.x, y: c.y } };
  }
  return null;
});
ok('a rock run on screen to mark', !!target, JSON.stringify(target));
if (target) {
  const n0 = await ev(() => tablefolkDesignate.list().filter(d => d.kind === 'dig').length);
  await ev(() => { const btn = [...document.querySelectorAll('#powerBar button')].find(b => /Mark/.test(b.textContent)); btn?.click(); });
  await page.waitForTimeout(600);
  await shot('mark-bar');
  await page.mouse.move(target.a.x, target.a.y); await page.mouse.down(); await page.mouse.move((target.a.x + target.c.x) / 2, (target.a.y + target.c.y) / 2, { steps: 4 }); await page.mouse.move(target.c.x, target.c.y, { steps: 4 }); await page.mouse.up();
  await page.waitForTimeout(800);
  const after = await ev(() => ({ n: tablefolkDesignate.list().filter(d => d.kind === 'dig').length, last: tablefolkDesignate.list().slice(-1).map(d => ({ text: d.text, cells: d.cells.map(c => c.x + ',' + c.z) }))[0], bar: document.getElementById('tfPickBar')?.textContent?.slice(0, 200) }));
  ok('one drag marked the rock (no "Mark it" to press)', after.n === n0 + 1, JSON.stringify(after));
  ok('the bar offers ✕ to take it back', /✕/.test(after.bar || ''), after.bar);
  // ---- 3. the Headmaster's message clear of the bars
  await ev(() => tablefolkKeeper.mentor.say('A long word from the Headmaster, apprentice, so that the box is tall: your kobolds are idle, the rock is unmarked, the gold lies where it lay, and I am losing what little patience the Academy left me. Mark the rock. Mark it now.'));
  await page.waitForTimeout(600);
  const over = await ev(() => { const r = e => e && !e.hidden ? e.getBoundingClientRect() : null, m = r(document.querySelector('#kMentor .kMsg')); const hit = q => q && m && q.left < m.right && q.right > m.left && q.top < m.bottom && q.bottom > m.top; return { pick: hit(r(document.getElementById('tfPickBar'))), power: hit(r(document.getElementById('powerBar'))), msg: m && { top: Math.round(m.top), bottom: Math.round(m.bottom) } }; });
  ok('the message covers neither the Mark bar nor the powers', !over.pick && !over.power, JSON.stringify(over));
  await shot('message-over-bars');
  await ev(() => document.querySelector('#tfPickBar [data-pick="close"]')?.click());
}

// ---- 4. "dig the wall in front of you"
const spot = await ev(() => {
  const K = tablefolkKeeper, h = K.heart(), pm = K.planMap();
  for (let r = 1; r < 10; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    const x = Math.round(h.x) + dx, z = Math.round(h.z) + dz;
    if (K.isRock(x, z) || !window.cellPassable?.(x, z) || window.occupantAt?.(x, z, null)) continue;
    for (const [fx, fz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (K.isRock(x + fx, z + fz) && !pm.isEdge(x + fx, z + fz) && K.isRock(x + 2 * fx, z + 2 * fz)) return { x, z, fx, fz };
  }
  return null;
});
ok('a floor square facing rock', !!spot, JSON.stringify(spot));
if (spot) {
  // (the dungeon goes on now while you mark: kobold3 is held where it is put until the order is in)
  await ev(s => { const g = state.characters.find(c => c.id === 'kobold3'); window.__hold = setInterval(() => { setCharacterLogicalPosition(g, new BABYLON.Vector3(s.x, 0, s.z)); g.dir = { x: s.fx, z: s.fz }; delete g.turnMove; }, 50); }, spot);
  await page.waitForTimeout(300);
  const said = await tell('kobold3', 'dig into the wall in front of you');
  await ev(() => clearInterval(window.__hold));
  const d = await ev(() => { const d = tablefolkDesignate.list().slice(-1)[0]; return d && { text: d.text, who: d.who, cells: d.cells.map(c => [c.x, c.z]) }; });
  const first = d?.cells?.[0];
  ok('"in front of you": dug from where kobold3 stands, the way it faces, for it', !!first && first[0] === spot.x + spot.fx && first[1] === spot.z + spot.fz && [].concat(d.who).includes('kobold3'), `${said} / ${JSON.stringify(d)}`);
  const s2 = await tell('kobold3', 'dig here');
  ok('"dig here" understood', /here|wall|rock/i.test(s2) && !/can't make that out/i.test(s2), s2);
  await page.waitForTimeout(20000);
  const dug = await ev(([x, z]) => !tablefolkKeeper.isRock(x, z), first || [0, 0]);
  ok('kobold3 dug the square in front of it within 20 s', dug, JSON.stringify(first));
}

// ---- 5. the heartbeat: faint at the usual view, loud close up
await ev(() => { const c = state.scene.activeCamera, h = tablefolkKeeper.heart(); c.setTarget(new BABYLON.Vector3(h.x, 0, h.z)); c.radius = 24; });   // the realm's usual view
await page.waitForTimeout(2500);
const far = await ev(() => ({ beat: tablefolkKeeper.heartbeat(), radius: state.scene.activeCamera.radius }));
await ev(() => { const c = state.scene.activeCamera, h = tablefolkKeeper.heart(); c.setTarget(new BABYLON.Vector3(h.x, 0, h.z)); c.radius = 4; });
await page.waitForTimeout(2500);
const near = await ev(() => tablefolkKeeper.heartbeat());
ok('the heartbeat is faint at the usual view', far.beat && far.beat.vol < .06, JSON.stringify(far));
ok('and loud zoomed onto the heart', near && near.vol > .3 && near.vol > far.beat.vol * 6, JSON.stringify(near));
await shot('heart-close');

// ---- 6. the orbit / zoom pivot (tablefolkPivotAt, app.js pivotUnderPointer): on the surface drawn under the pointer
await ev(() => { const c = state.scene.activeCamera, h = tablefolkKeeper.heart(); c.setTarget(new BABYLON.Vector3(h.x, 0, h.z)); c.radius = 22; c.beta = .9; });
await page.waitForTimeout(1500);
const piv = await ev(() => {
  const K = tablefolkKeeper, out = { rock: 0, rockTop: 0, floor: 0, floorLow: 0, bad: [] }, top = window.tablefolkCellTop?.max || 1.3;
  const cv = state.scene.getEngine().getRenderingCanvas();
  for (let i = 0; i < 60; i++) {
    const x = cv.clientWidth * (.2 + .6 * (i % 10) / 9), y = cv.clientHeight * (.2 + .55 * Math.floor(i / 10) / 5);
    const p = tablefolkPivotAt(x, y); if (!p) continue;
    const cx = Math.round(p.x), cz = Math.round(p.z);
    if (K.isRock(cx, cz)) { out.rock++; if (p.y > top - .15) out.rockTop++; else out.bad.push({ x: Math.round(x), y: Math.round(y), at: [cx, cz], py: +p.y.toFixed(2) }); }
    else { out.floor++; if (p.y < .6) out.floorLow++; }
  }
  return out;
});
ok('the pivot is on the rock where rock is drawn (its top, or its side), never the floor under it', piv.rock > 0 && piv.bad.every(b => b.py > .1), JSON.stringify(piv));
ok('and on the floor (or what stands on it) elsewhere', piv.floor > 0, JSON.stringify({ floor: piv.floor, low: piv.floorLow }));

ok('no page errors', !errs.length, errs.join(' | '));
console.log(fails ? `${fails} FAILED` : 'all ok');
await b.close?.().catch(() => {});
process.exit(fails ? 1 : 0);
