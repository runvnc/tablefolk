// keeper-place-game-test.mjs: orders that name a place, typed into the game with no model (the word rules decide): what the kobold offers or marks.
//   OUT=<folder> CDP_PORT=9223 QA_BASE=http://localhost:8001 node tools/browser-test/keeper-place-game-test.mjs
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { CAPTURE, mirror } from '../qa/lib.mjs';
const BASE = process.env.QA_BASE || 'http://localhost:8000', OUT = process.env.OUT || '/tmp'; fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9231)), p = await b.contexts()[0].newPage(), errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 200))); let fails = 0;
await p.setViewportSize({ width: 1280, height: 720 }); await p.addInitScript(CAPTURE); await p.addInitScript(() => { try { localStorage.setItem('tablefolkTtsEnabled', '0'); } catch {} });
const TRY = [   // [words, what the reply has to say]
  ['put a dormitory in the top right bit of the cavern, 3x3', /dormitory/i, /north-east/], ['a 3x3 canteen at the very bottom of the cavern', /canteen/i, /south/], ['put a tresury left of the portal, 3x3', /treasury/i, /west/], ['dig a tunnel from the furnace down to the portal', /tunnel/i, /portal/]];
await p.goto(`${BASE}/app/?model=none&intro=0&fresh=1&scenario=/scenarios/keeper-lair.json`);
await p.waitForFunction(() => window.tablefolkScenario?.active && state.characters?.length >= 3 && window.tablefolkKeeper && !document.documentElement.classList.contains('world-loading'), null, { timeout: 60000 }); await p.waitForTimeout(2000); await mirror(p).catch(() => {});
await p.locator('button', { hasText: /^\s*(start|begin)\s*$/i }).locator('visible=true').first().click({ timeout: 3000 }).catch(() => {});
await p.evaluate(() => { window.__says = []; addEventListener('tablefolk-say', e => __says.push(e.detail.text)); tablefolkKeeper.deposit(400); });
// (every lesson learned, so that no room is refused for that)
await p.evaluate(() => { tablefolkKeeper.mentor.unlocked = () => true; });
for (const [i, [t, a, w]] of TRY.entries()) {
  await p.evaluate(() => { __says.length = 0; }); const box = p.locator('#chatInput'); await p.evaluate(() => { const g = state.characters.find(c => c.keeperHand || /snag|kobold|tibb|mook/i.test(c.name + c.id)); tablefolk.selectCharacter(g); }); await box.fill(t, { timeout: 4000 }); await box.press('Enter');
  await p.waitForFunction(() => __says.length > 0, null, { timeout: 9000 }).catch(() => {}); await p.waitForTimeout(900); const said = await p.evaluate(() => __says.join(' | ')), good = a.test(said) && w.test(said); if (!good) fails++; console.log(good ? 'ok  ' : 'FAIL', t, '->', said); await p.screenshot({ path: `${OUT}/order-${i + 1}.jpg`, type: 'jpeg', quality: 85 });
  await box.fill(/\?/.test(said) ? 'no, never mind' : 'cancel that'); await box.press('Enter'); await p.waitForTimeout(1500);
}
if (errs.length) { fails++; console.log('FAIL page errors', errs); } console.log(fails ? `${fails} FAILED` : 'all passed'); await p.close(); process.exit(fails ? 1 : 0);
