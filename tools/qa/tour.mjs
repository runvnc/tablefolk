// tour.mjs: films a world for the reviewers. No knowledge of any one world: it finds the places, characters and
// walls itself. Run on the box: tools/qa/qa.sh tour.mjs <scenario> --run=<name> [--only=a,b] [--gfx=light|medium|high] [--plant=<bug>]
// Clips (mp4, 30 fps) and manifest.json: { clips: [{ name, file, kind, about, secs, fps }], problems }
import fs from 'node:fs';
import path from 'node:path';
import { connect, contrast, openWorld, screencast, arg, positional, sleep, HERE } from './lib.mjs';
import { plant } from './plants.mjs';

const world = positional()[0] || 'keeper-lair', run = arg('run', 'run'), only = arg('only', '') ? String(arg('only')).split(',') : null;
const OUT = path.join(HERE, 'work', run); fs.mkdirSync(OUT, { recursive: true });
const { page, cdp, close } = await connect({ width: 1280, height: 720 });
const gfx = arg('gfx', ''), model = arg('model', 'none');
const problems = await openWorld(page, world, { model, params: gfx ? 'gfx=' + gfx : '' });
const ev = (f, a) => page.evaluate(f, a);
const clips = [];
const film = async (name, kind, about, secs, go) => {
  if (only && !only.includes(name.replace(/-\d+$/, '')) && !only.includes(name)) return;
  try { const r = await screencast(cdp, path.join(OUT, name + '.mp4'), async () => { const t = Date.now(); await go?.(secs); const left = secs * 1000 - (Date.now() - t); if (left > 0) await sleep(left); });
    const c = contrast(r.out); if (c < 4) throw new Error('a blank picture (contrast ' + c.toFixed(1) + ')');
    clips.push({ name, file: name + '.mp4', kind, about, secs: r.secs, fps: r.fps, worstGapMs: r.worstGapMs }); console.log('filmed', name, r.secs + ' s', r.fps + ' fps', 'worst gap', r.worstGapMs + ' ms'); }
  catch (e) { console.log('FAILED', name, e.message); clips.push({ name, kind, about, error: e.message }); }
};
// the HUD out of the way for 3D-only clips (it stays for the "ui" ones)
const hud = on => ev(on => { let s = document.getElementById('qaHideHud'); if (on) return s?.remove(); if (!s) { s = document.createElement('style'); s.id = 'qaHideHud'; s.textContent = 'body > *:not(#renderCanvas):not(#qaMirror):not(:has(#renderCanvas)), #renderCanvas ~ *:not(#qaMirror) { visibility: hidden !important }'; document.head.append(s); } }, on);
// one free camera of our own, moved per rendered frame so a pass is smooth whatever the frame rate
const camera = path => ev(p => new Promise(done => {
  const sc = state.scene, B = BABYLON;
  if (!window.__qaCam) { window.__qaCam = new B.FreeCamera('qaCam', new B.Vector3(0, 5, 5), sc); __qaCam.minZ = .05; __qaCam.maxZ = 400; }
  if (sc.activeCamera !== __qaCam) { window.__qaPrev = sc.activeCamera; __qaCam.fov = sc.activeCamera.fov; sc.activeCamera = __qaCam; }
  const t0 = performance.now(), mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const ob = sc.onBeforeRenderObservable.add(() => {
    const k = Math.min(1, (performance.now() - t0) / (p.secs * 1000)), seg = Math.min(p.eye.length - 2, Math.floor(k * (p.eye.length - 1))), f = k * (p.eye.length - 1) - seg;
    let at; if (p.follow) { const g = state.characters.find(c => c.id === p.follow), r = g?.root.position || { x: 0, y: 0, z: 0 }, a = p.turn ? p.turn * k : 0, e = mix(p.eye[seg], p.eye[seg + 1], f);
        __qaCam.position.set(r.x + e[0] * Math.cos(a) - e[2] * Math.sin(a), r.y + e[1], r.z + e[0] * Math.sin(a) + e[2] * Math.cos(a)); at = [r.x, r.y + (p.h || .6), r.z]; }
    else { __qaCam.position.set(...mix(p.eye[seg], p.eye[seg + 1], f)); at = mix(p.at[seg], p.at[seg + 1], f); }
    __qaCam.setTarget(new B.Vector3(...at)); if (k >= 1) { sc.onBeforeRenderObservable.remove(ob); done(); } });
}), path);
const freeCamera = () => ev(() => { if (window.__qaPrev && !__qaPrev.isDisposed()) state.scene.activeCamera = __qaPrev; });

const info = await ev(() => ({ chars: state.characters.map(c => ({ id: c.id, model: c.charModel, x: c.root.position.x, z: c.root.position.z })), size: [state.boardW || 30, state.boardD || 24], top: state.terrainTopY || 0,
  places: (tablefolkScenario.active.scn.places || []).map(p => ({ id: p.id, x: ((p.x0 + p.x1) / 2) || 0, z: ((p.z0 + p.z1) / 2) || 0, w: p.x1 - p.x0 + 1, d: p.z1 - p.z0 + 1 })), avatar: !!state.playerAvatar,
  graphics: { renderer: state.scene.getEngine()._device ? 'WebGPU' : 'WebGL', px: [canvas.width, canvas.height], quality: window.TABLEFOLK_GFX?.quality } }));
const places = info.places.length ? info.places : [{ id: 'the middle', x: 0, z: 0, w: 8, d: 8 }];
if (arg('plant')) { console.log('planted:', await plant(page, String(arg('plant')))); await sleep(1000); }

// 1. what a player first sees, HUD and all; then the world left alone
await film('opening', 'ui', 'The screen as a new player first sees it, with the interface.', 8);
await ev(() => tablefolkLive?.start?.());
await film('idle', 'behaviour', 'The world running with nobody playing, with the interface.', 25);
// 2. the 3D world by itself
await hud(false);
await camera({ secs: 1, eye: [[0, 9, 9], [0, 3, 6]], at: [[0, 0, 0], [0, 0, 0]] }); await sleep(6000);   // our camera's shaders compile now, not on film
const R = Math.max(info.size[0], info.size[1]) * .6;
await film('orbit', 'world', 'A slow circle over the whole map.', 16, s => camera({ secs: s, eye: Array.from({ length: 9 }, (_, i) => [R * Math.sin(i * Math.PI / 4), R * .75, R * Math.cos(i * Math.PI / 4)]), at: Array(9).fill([0, 0, 0]) }));
for (const [i, p] of places.slice(0, 6).entries()) {
  const r = Math.max(p.w, p.d) * .5 + 2.2;
  await film('place-' + (i + 1), 'world', `A close, low circle round "${p.id}".`, 12, s => camera({ secs: s, eye: Array.from({ length: 7 }, (_, k) => [p.x + r * Math.sin(k * Math.PI / 3), 2.6, p.z + r * Math.cos(k * Math.PI / 3)]), at: Array(7).fill([p.x, .6, p.z]) }));
  await film('walls-' + (i + 1), 'surfaces', `A very slow pass along the tops and faces of the walls by "${p.id}".`, 8, s => camera({ secs: s, eye: [[p.x - r, 2.5, p.z + r * .7], [p.x - r + 1.2, 2.5, p.z + r * .7]], at: [[p.x, 1.3, p.z - r * .5], [p.x + 1.2, 1.3, p.z - r * .5]] }));
}
// 3. the characters: each kind of body once, standing then walking a square
const kinds = [...new Map([...info.chars].reverse().map(c => [c.model, c])).values()].slice(0, 8);
for (const [i, c] of kinds.entries()) {
  await film('body-' + (i + 1), 'character', `"${c.id}" (${c.model}) from all round as it goes about its business.`, 10, s => camera({ secs: s, follow: c.id, eye: [[0, 3.4, 1.5], [0, 3.4, 1.5]], turn: Math.PI * 2 }));
  await film('walk-' + (i + 1), 'movement', `"${c.id}" (${c.model}) told to walk in several directions, seen from the side and a little above.`, 14, async s => {
    const pass = camera({ secs: s, follow: c.id, eye: [[.7, 4, 1.1], [.7, 4, 1.1]] });
    for (const d of ['east', 'south', 'west', 'north', 'southeast', 'northwest']) { await ev(([id, d]) => { try { tablefolk.runAs(id, `walk(${d})`); } catch {} }, [c.id, d]); await sleep(s * 1000 / 6.5); }
    await pass;
  });
}
await hud(true); await freeCamera();
// 4. night and day where the world has a sky
if (await ev(() => !tablefolkScenario.active.scn.dark && tablefolkScenario.active.scn.lighting !== 'dim' && !!window.tablefolkClock)) {
  await film('day-to-night', 'world', 'The light through a whole day, sped up.', 16, async s => { for (let h = 5; h <= 24; h += .5) { await ev(h => tablefolkClock.set(Math.round(h * 60) % 1440), h); await sleep(s * 1000 / 40); } });
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ world, at: new Date().toISOString(), plant: arg('plant', null), graphics: info.graphics, chars: info.chars, places, clips, problems }, null, 1));
const bad = clips.filter(c => c.error).length; if (bad) { console.log(bad + ' clips FAILED'); process.exitCode = 1; }
console.log(JSON.stringify(info.graphics), problems.length, 'page problems'); await close();
