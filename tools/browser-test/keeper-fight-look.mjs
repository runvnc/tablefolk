// keeper-fight-look.mjs: pictures of a fight's buttons and notes (1280x720), and which of them lie over each other.
//   OUT=<folder> CDP_PORT=9231 node tools/browser-test/keeper-fight-look.mjs
import { chromium } from 'playwright-core';
import { CAPTURE, mirror } from '../qa/lib.mjs';
const b = await chromium.connectOverCDP('http://localhost:' + (process.env.CDP_PORT || 9231)), p = await b.contexts()[0].newPage(), errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 200)));
await p.setViewportSize({ width: 1280, height: 720 }); await p.addInitScript(CAPTURE);
await p.goto('http://localhost:8000/app/?model=none&intro=0&fresh=1&scenario=/scenarios/keeper-lair.json');
await p.waitForFunction(() => window.tablefolkScenario?.active && state.characters?.length >= 3 && window.tablefolkKeeper, null, { timeout: 90000 }); await p.waitForTimeout(3000); await mirror(p).catch(() => {});
await p.locator('button', { hasText: /^\s*(start|begin)\s*$/i }).locator('visible=true').first().click({ timeout: 4000 }).catch(() => {});
await p.evaluate(async () => { const c = (x0, x1, z0, z1) => { const o = []; for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) o.push({ x, z }); return o; };
  for (const [k, r] of Object.entries({ treasury: [-8, -5, -4, -2], lair: [-13, -9, -7, -2], hatchery: [-8, -5, -7, -5] })) tablefolkKeeper.makeRoom(k, c(...r), { quiet: true });
  for (const k of ['goblin', 'orc', 'gnoll', 'warlock']) await tablefolkKeeper.arrive(k); await new Promise(r => setTimeout(r, 2000)); tablefolkThreats.now('heroes'); });
const pauseAt = 4;
for (let i = 0; i < 14; i++) { await p.waitForTimeout(3500); if (i === pauseAt || i === pauseAt + 1) await p.locator('button', { hasText: /Pause|Resume|Play/ }).locator('visible=true').first().click({ timeout: 1500 }).catch(e => console.log('no pause button')); await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.OUT}/f${String(i).padStart(2, '0')}.jpg`, type: 'jpeg' });
  console.log(i, await p.evaluate(() => { const B = [...document.querySelectorAll('button')].filter(e => e.offsetParent && e.innerText.trim() && e.getBoundingClientRect().width < 500).map(e => ({ t: e.innerText.trim().replace(/\s+/g, ' ').slice(0, 34), e, r: e.getBoundingClientRect() })).filter(x => x.r.width && getComputedStyle(x.e).visibility !== 'hidden');
    const bad = []; for (const x of B) { const cx = x.r.x + x.r.width / 2, cy = x.r.y + x.r.height / 2, top = document.elementFromPoint(cx, cy); if (top && top !== x.e && !x.e.contains(top) && !top.contains(x.e)) bad.push(x.t + ' UNDER ' + (top.id || top.className || top.tagName)); } return `heroes ${tablefolkThreats.active().length}; ${B.length} buttons; covered: ${bad.join(', ') || 'none'}`; })); }
console.log(errs.join('\n') || 'no page errors'); await p.close(); process.exit(0);
