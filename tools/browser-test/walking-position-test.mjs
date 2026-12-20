// walking-position-test.mjs: somebody on a long walk is talked to where the body is, not where the walk began (app.js bodyPos).
//   CDP_PORT=9231 node tools/browser-test/walking-position-test.mjs
import { chromium } from 'playwright-core';
const b = await chromium.connectOverCDP('http://localhost:' + (process.env.CDP_PORT || 9231)), p = await b.contexts()[0].newPage(); let bad = 0;
const ok = (n, c, x = '') => { console.log(c ? 'ok  ' : 'FAIL', n, x); if (!c) bad++; };
await p.goto('http://localhost:8000/app/?scenario=/scenarios/market-village.json&model=none');
for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 1000)); if (await p.evaluate(() => !!window.tablefolkScenario?.active?.scn?.title && state.characters.length > 0 && !!state.playerAvatar).catch(() => false)) break; }
await new Promise(r => setTimeout(r, 4000));
const out = await p.evaluate(async () => {
  const W = window.tablefolk, me = state.playerAvatar, V = (x, z) => new BABYLON.Vector3(x, 0, z), wait = ms => new Promise(r => setTimeout(r, ms));
  const c = state.characters.find(c => !c.defeated && c.root), start = { x: c.root.position.x, z: c.root.position.z };
  // a real walk: the farthest square it has a way to; the player stands where it set out
  W.setCharacterLogicalPosition(me, V(start.x + 1, start.z)); delete c.turnMove; let cells = [];
  startTurnPath(c, [V(start.x, start.z + 7), V(start.x, start.z + 14)], { force: true });   // (forced: with the player beside it, it would stand and talk)
  const far = q => Math.hypot(q.x - start.x, q.z - start.z), path = [], T0 = performance.now(); let began = null, frames = 0; const ob = state.scene.onAfterRenderObservable.add(() => frames++);
  while (performance.now() - T0 < 12000 && far(c.root.position) < 2.5) { await wait(250); if (began == null && far(c.root.position) > 0) began = Math.round(performance.now() - T0); path.push([+far(c.root.position).toFixed(2), frames, +(c.turnMove?.t ?? -1).toFixed(2), !!c.turnMove?.held]); }
  cells = [far(c.logicalPos), far(W.bodyPos(c)), far(c.root.position), !!c.turnMove];
  const at = W.bodyPos(c), r = { who: c.id, walking: cells[3], logical: cells[0], body: cells[1], root: cells[2], began, path: path.slice(0, 12), fps: BABYLON.Engine.LastCreatedEngine?.getFps() };
  r.nearMe = cells[1] + 1;
  c.turnMove = null; W.setCharacterLogicalPosition(c, V(start.x, start.z)); r.after = far(W.bodyPos(c)); return r;
});
console.log(JSON.stringify(out));
ok('on a walk the old position stays behind', out.walking && out.body - out.logical > 1); ok('the body is where it is drawn', Math.abs(out.body - out.root) < .01 && out.body > 2);
ok('and within reach of who stands beside it', out.nearMe < 8); ok('standing again, both agree', Math.abs(out.after) < .01);
await p.close(); process.exit(bad ? 1 : 0);
