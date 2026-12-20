// live-smoke.mjs: do the games open on the public site? Loads each with Gemma 4 E2B, keeps a picture and the page errors.
//   OUT=<folder> CDP_PORT=9295 [SITE=https://tablefolk.world] [MODEL=gemma4-e2b-litert] node tools/browser-test/live-smoke.mjs keeper-lair dragon-midnight
import { chromium } from 'playwright-core';
import { CAPTURE, mirror } from '../qa/lib.mjs';   // (a plain picture of a WebGPU page shows the world black)
const B = process.env.SITE || 'https://tablefolk.world', M = process.env.MODEL || 'gemma4-e2b-litert', b = await chromium.connectOverCDP('http://localhost:' + process.env.CDP_PORT);
for (const name of process.argv.slice(2)) {
  const p = await b.contexts()[0].newPage(), errs = []; await p.setViewportSize({ width: 1280, height: 720 });
  p.on('pageerror', e => errs.push('PAGE ' + e.message.slice(0, 160))); p.on('console', m => { if (m.type() === 'error' && !/^(INFO|WARNING):/.test(m.text())) errs.push(m.text().slice(0, 160)); }); p.on('response', r => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url().slice(0, 120)); });
  await p.addInitScript(CAPTURE); const t0 = Date.now(), s = () => ((Date.now() - t0) / 1000).toFixed(0) + 's'; await p.goto(`${B}/app/?scenario=/scenarios/${name}.json&model=${M}&fresh=1`, { waitUntil: 'domcontentloaded' });
  let r; while (Date.now() - t0 < 300000) {
    r = await p.evaluate(() => ({ card: !document.getElementById('compatibilityScreen')?.hidden, bar: !!document.getElementById('loadAgainBar'), brain: document.getElementById('brainStatus')?.textContent, ask: document.getElementById('modelConsent') && !document.getElementById('modelConsent').hidden })).catch(e => ({ err: e.message }));
    if (r.ask) await p.locator('#approveModelDownload').evaluate(e => e.click()).catch(() => {});
    if (r.card || r.bar || /ready|fail/i.test(r.brain || '')) break; await new Promise(x => setTimeout(x, 2000)); }
  console.log(name, s(), JSON.stringify(r)); await mirror(p).catch(e => console.log('no mirror', e.message.slice(0, 100)));
  await p.locator('button', { hasText: /^\s*(start|begin)\s*$/i }).locator('visible=true').first().click({ timeout: 5000 }).catch(() => console.log('no start button')); await new Promise(x => setTimeout(x, 9000));
  // one typed line, if asked for: SAY="Hello, who are you?"
  if (process.env.SAY) { const n = await p.evaluate(() => document.querySelectorAll('#chatTo option').length); await p.locator('#chatInput').fill(process.env.SAY).catch(() => {}); await p.locator('#chatInput').press('Enter').catch(() => {}); await new Promise(x => setTimeout(x, 14000));
    console.log('said it;', n, 'to pick from; heard:', JSON.stringify(await p.evaluate(() => (typeof state === 'undefined' ? null : state.characters)?.flatMap(c => (c._lines || []).slice(-2).map(l => c.id + ': ' + String(l.text ?? l.t ?? JSON.stringify(l)).slice(0, 120))).slice(-6)).catch(e => e.message.slice(0, 80)))); }
  await p.screenshot({ path: `${process.env.OUT}/${name}.jpg`, type: 'jpeg', timeout: 15000 }).catch(e => console.log('no picture', e.message.slice(0, 80)));
  console.log([...new Set(errs)].slice(0, 12).join('\n') || 'no errors'); await p.close();
}
process.exit(0);
