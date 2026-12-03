// movement-test.mjs: how the player walks with the keys, measured (no model: ?art=1).
// For the follow camera (third person) and first person: squares a second while W is held, the
// direction of W+D (a diagonal on screen), a quick tap, frames a second; then the same with the CPU
// throttled (CDP Emulation.setCPUThrottlingRate) to check the speed is time-based, not per frame.
//   HEADLESS=1 ./launch-chrome.sh "about:blank"; node movement-test.mjs [--base=http://localhost:8001] [--throttle=6]
import { chromium } from 'playwright-core';
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const BASE = arg('base', 'http://localhost:8000'), THROTTLE = +arg('throttle', 6), SCN = arg('scenario', '/tools/browser-test/scenarios/movement.json');
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const page = b.contexts()[0].pages()[0];
const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
const ev = (fn, a) => page.evaluate(fn, a);
const t0 = Date.now(), say = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
await page.goto(`${BASE}/app/?art=1&intro=0&t=${Date.now()}&scenario=${SCN}`);
await page.waitForFunction(() => typeof state !== 'undefined' && state.playerAvatar && state.scene?.getPhysicsEngine?.() && window.TABLEFOLK_SCENE_READY, null, { timeout: 90000 });
await page.waitForTimeout(3000);
say('loaded', SCN);
await page.mouse.click(5, 5).catch(() => {});   // focus the page (no pick: the corner)

const spot = [0, 8];   // the scenario's lane: open to z = -7, barrels across it at z = -9
say('open patch at', spot);

async function run(label, keys, ms, view) {
  await ev(([x, z, view]) => { tablefolk.setCameraView(view); const g = state.playerAvatar; delete g.turnMove; setCharacterLogicalPosition(g, new BABYLON.Vector3(x, 0, z)); setCharacterFacing(g, new BABYLON.Vector3(0, 0, -1)); if (view === 'first') state.fpYaw = Math.PI; window.TABLEFOLK_FRAMES = 0; }, [...spot, view]);
  await page.waitForTimeout(400);
  const a = await ev(() => { const p = state.playerAvatar.root.position; return { x: p.x, z: p.z, f: window.TABLEFOLK_FRAMES, t: performance.now() }; });
  for (const k of keys) await page.keyboard.down(k);
  const tk = Date.now(); await page.waitForTimeout(ms);
  for (const k of keys) await page.keyboard.up(k);
  const held = Date.now() - tk;
  await page.waitForTimeout(700);   // let a step under way finish
  const z = await ev(() => { const p = state.playerAvatar.root.position, l = state.playerAvatar.logicalPos; return { x: p.x, z: p.z, lx: l.x, lz: l.z, f: window.TABLEFOLK_FRAMES, t: performance.now() }; });
  const dx = z.x - a.x, dz = z.z - a.z, d = Math.hypot(dx, dz);
  // the direction on screen: Babylon's left-handed screen-right of forward f is (f.z, -f.x)
  const cam = await ev(() => { const c = state.scene.activeCamera, f = c.getForwardRay ? c.getForwardRay().direction : c.getDirection(BABYLON.Axis.Z); return { x: f.x, z: f.z }; });
  const fl = Math.hypot(cam.x, cam.z) || 1, fx = cam.x / fl, fz = cam.z / fl, fwd = dx * fx + dz * fz, right = dx * fz - dz * fx;
  const ang = d > .05 ? Math.atan2(right, fwd) * 180 / Math.PI : NaN;
  const fps = (z.f - a.f) / ((z.t - a.t) / 1000);
  const r = { label, view, keys: keys.join('+'), heldMs: held, dist: +d.toFixed(2), sqPerS: +(d / (held / 1000)).toFixed(2), screenAngle: isNaN(ang) ? null : Math.round(ang), fps: +fps.toFixed(1), end: [+z.lx.toFixed(2), +z.lz.toFixed(2)] };
  say(JSON.stringify(r));
  return r;
}

const out = [];
for (const view of ['follow', 'first']) {
  out.push(await run('hold W', ['w'], 2000, view));
  out.push(await run('tap W', ['w'], 90, view));
  if (view === 'follow') { out.push(await run('hold W+D', ['w', 'd'], 1500, view)); out.push(await run('hold Shift+W', ['Shift', 'w'], 1500, view)); }
}
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
say('CPU throttled x' + THROTTLE);
for (const view of ['follow', 'first']) out.push(await run(`hold W (cpu x${THROTTLE})`, ['w'], 2000, view));
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
// a model answering (world-integration.js raises TABLEFOLK_PAUSE_RENDER) with the Graphics pane's
// render while thinking set to paused (0) or 5 fps: the walk still goes at its speed
for (const fps of ['0', '5']) {
  await ev(f => { localStorage.setItem('tablefolkThinkFps', f); window.TABLEFOLK_PAUSE_RENDER = true; }, fps);
  out.push(await run(`hold W (model answering, render ${fps} fps)`, ['w'], 2000, 'follow'));
}
await ev(() => { localStorage.removeItem('tablefolkThinkFps'); window.TABLEFOLK_PAUSE_RENDER = false; });

let fails = 0;
const check = (name, ok, info) => { if (!ok) fails++; console.log(ok ? 'ok  ' : 'FAIL', name, info ? '- ' + info : ''); };
const R = Object.fromEntries(out.map(r => [r.view + ':' + r.label, r]));
const free = !process.argv.includes('--baseline');
if (free) {
  check('third person: W walks 2.6-3.4 squares/s', R['follow:hold W'].sqPerS >= 2.6 && R['follow:hold W'].sqPerS <= 3.4, R['follow:hold W'].sqPerS);
  check('third person: W+D goes 45 degrees on screen', Math.abs(R['follow:hold W+D'].screenAngle - 45) <= 8, R['follow:hold W+D'].screenAngle);
  check('third person: Shift runs faster', R['follow:hold Shift+W'].sqPerS > R['follow:hold W'].sqPerS * 1.4, R['follow:hold Shift+W'].sqPerS);
  check('third person: a tap is a short move, not a square', R['follow:tap W'].dist < .6, R['follow:tap W'].dist);
  for (const r of out.filter(r => /cpu|model/.test(r.label))) check(`time-based: ${r.view} ${r.label} within 15% of full speed`, Math.abs(r.sqPerS / R[r.view + ':hold W'].sqPerS - 1) < .15, `${r.sqPerS} at ${r.fps} fps`);
}
// walls and things: W held into the barrel row never lands on a blocked square; W+D slides along it
const wall = await ev(async () => {
  const g = state.playerAvatar, sleep = ms => new Promise(r => setTimeout(r, ms)); tablefolk.setCameraView('follow'); delete g.turnMove;
  setCharacterLogicalPosition(g, new BABYLON.Vector3(0, 0, -6)); await sleep(200);
  let bad = 0; const on = () => { const p = g.logicalPos; if (isBlocked(p.x, p.z)) bad++; };
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' })); for (let i = 0; i < 20; i++) { await sleep(60); on(); }
  const stopZ = g.logicalPos.z;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' })); for (let i = 0; i < 12; i++) { await sleep(60); on(); }
  window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' })); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'd' })); await sleep(300);
  return { bad, stopZ, slidX: g.logicalPos.x, endZ: g.logicalPos.z };
});
check('a row of barrels stops the walk short of it, never on a blocked square', wall.bad === 0 && wall.stopZ > -8.4 && wall.stopZ < -7.9, JSON.stringify(wall));
if (free) check('pressed against it, W+D slides along it', wall.slidX < -1.0 && Math.abs(wall.endZ - wall.stopZ) < .1, JSON.stringify(wall));
// people: walking at Mira stops beside her, she becomes who you talk to
const person = await ev(async () => {
  const g = state.playerAvatar, m = state.characters.find(c => c.id === 'mira'), sleep = ms => new Promise(r => setTimeout(r, ms)); delete g.turnMove;
  const q = m.logicalPos; setCharacterLogicalPosition(g, new BABYLON.Vector3(q.x, 0, q.z + 3)); state.manualSelectAt = 0; await sleep(200);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' })); let min = 9; for (let i = 0; i < 25; i++) { await sleep(60); min = Math.min(min, Math.hypot(g.logicalPos.x - q.x, g.logicalPos.z - q.z)); }
  window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' })); await sleep(700);
  return { min: +min.toFixed(2), target: state.selected?.id || null };
});
check('walking into a person stops beside them', !free || (person.min >= .5 && person.min < 1), JSON.stringify(person));
check('walking up to a person makes them the one you talk to', person.target === 'mira', JSON.stringify(person));
// the chest: walk up, E opens it
const chest = await ev(async () => {
  const g = state.playerAvatar, sleep = ms => new Promise(r => setTimeout(r, ms)), c = state.props.find(m => meta(m)?.type === 'chest'); delete g.turnMove;
  const q = c.getAbsolutePosition(); setCharacterLogicalPosition(g, new BABYLON.Vector3(Math.round(q.x), 0, Math.round(q.z) + 3)); await sleep(200);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' })); await sleep(900); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' })); await sleep(300);
  const d = Math.hypot(g.logicalPos.x - q.x, g.logicalPos.z - q.z);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' })); await sleep(400);
  return { d: +d.toFixed(2), state: meta(c).state || null };
});
check('walk up to the chest and E opens it', chest.state === 'open', JSON.stringify(chest));
if (errs.length) say('page errors:', errs.slice(0, 5));
console.log(JSON.stringify(out));
console.log(fails ? `${fails} FAILED` : 'all passed');

process.exit(0);
