// walking-position-test.mjs: somebody on a long walk is talked to where the body is, not where the walk ends (app.js bodyPos).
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
  // a long step, set by hand: 14 squares over 14 s
  W.setCharacterLogicalPosition(me, V(start.x + 1, start.z)); c.turnMove = null;
  const s = V(start.x, start.z), e = V(start.x, start.z + 14); c.turnMove = { start: s, end: e, t: 0, dur: 14, engagedOk: true }; c.logicalPos = e.clone();
  await wait(700);
  const at = W.bodyPos(c), seen = c.root.position, r = { who: c.id, walking: !!c.turnMove, logical: c.logicalPos.z - start.z, body: at.z - start.z, root: seen.z - start.z };
  r.nearMe = Math.hypot(at.x - me.logicalPos.x, at.z - me.logicalPos.z);
  c.turnMove = null; W.setCharacterLogicalPosition(c, V(start.x, start.z)); r.after = W.bodyPos(c).z - start.z; return r;
});
console.log(JSON.stringify(out));
ok('on a walk the end is far ahead', out.walking && out.logical > 10); ok('the body is where it is drawn', Math.abs(out.body - out.root) < .01 && out.body < 4);
ok('and within reach of who stands beside it', out.nearMe < 5); ok('standing again, both agree', Math.abs(out.after) < .01);
await p.close(); process.exit(bad ? 1 : 0);
