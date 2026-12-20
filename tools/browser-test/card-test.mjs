// card-test.mjs: a visitor clicks a game's card on /app; does the game open? Keeps pictures of the page and of the game.
//   OUT=<folder> CDP_PORT=9231 [SITE=https://tablefolk.world] node tools/browser-test/card-test.mjs "The Dragon Comes at Midnight"
import { chromium } from 'playwright-core';
import { CAPTURE, mirror } from '../qa/lib.mjs';
const B = process.env.SITE || 'https://tablefolk.world', b = await chromium.connectOverCDP('http://localhost:' + (process.env.CDP_PORT || 9231)); let bad = 0;
for (const [i, title] of process.argv.slice(2).entries()) {
  const p = await b.contexts()[0].newPage(), errs = []; await p.setViewportSize({ width: 1280, height: 720 }); p.on('pageerror', e => errs.push(e.message.slice(0, 200)));
  await p.addInitScript(CAPTURE); await p.goto(B + '/app/', { waitUntil: 'domcontentloaded' });
  const card = p.locator('.wl-world', { hasText: title }); await card.waitFor({ timeout: 60000 }); await p.waitForTimeout(1500);
  await p.screenshot({ path: `${process.env.OUT}/cards${i}.jpg`, type: 'jpeg' }); await card.click(); const t0 = Date.now(); let r;
  while (Date.now() - t0 < 240000) { r = await p.evaluate(() => ({ title: window.tablefolkScenario?.active?.scn?.title, brain: document.getElementById('brainStatus')?.textContent, n: state?.characters?.length })).catch(() => ({})); await p.locator('#approveModelDownload').locator('visible=true').click({ timeout: 300 }).catch(() => {}); if (r.title === title && /ready|fail/i.test(r.brain || '')) break; await p.waitForTimeout(1500); }
  await mirror(p).catch(() => {}); await p.waitForTimeout(6000); await p.screenshot({ path: `${process.env.OUT}/game${i}.jpg`, type: 'jpeg' });
  console.log(r.title === title ? 'ok  ' : 'FAIL', title, Math.round((Date.now() - t0) / 1000) + 's', JSON.stringify(r), p.url().slice(0, 120), errs.slice(0, 5).join(' | ')); if (r.title !== title) bad++; await p.close();
}
process.exit(bad ? 1 : 0);
