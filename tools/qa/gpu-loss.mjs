// gpu-loss.mjs: the browser's graphics process dies in mid-game. Does the page come back, does the WORLD draw again, how soon, and does the game wait?
//   CDP_PORT=9241 node tools/qa/gpu-loss.mjs dragon-midnight [--times=3] [--early] [--run=gpu-loss]     (each time a fresh start; restart Chrome between runs: it gives up on the card after a few crashes)
// The picture is measured twice: the scene drawn into a texture of its own (needs nothing of this harness) and the canvas itself (the mirror in lib.mjs).
import fs from 'node:fs'; import path from 'node:path'; import { HERE, connect, openWorld, arg, positional, sleep } from './lib.mjs';
const DIR = path.join(HERE, 'work', String(arg('run', 'gpu-loss'))), world = positional()[0] || 'dragon-midnight', times = +arg('times', 3); fs.mkdirSync(DIR, { recursive: true });
const { page, close } = await connect({ width: 1280, height: 720 }), cdp = await page.context().browser().newBrowserCDPSession(); let good = 0;
page.on('console', m => { const t = m.text(); if (/device lost|the card|opening it again|auto-switching|createEngine|context lost/i.test(t)) console.log('    console:', t.slice(0, 160)); });
// how much picture there is: the spread of brightness of the scene in a texture, and of the canvas
export const look = p => p.evaluate(async () => {
  const s = typeof state !== 'undefined' ? state.scene : null, e = s?.getEngine?.(); if (!e) return { scene: -1 }; const f0 = window.TABLEFOLK_FRAMES || 0; await new Promise(r => setTimeout(r, 500)); const spread = d => { let a = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4 * 37) { const v = d[i] * .3 + d[i + 1] * .6 + d[i + 2] * .1; a += v; b += v * v; n++; } a /= n; return Math.round(Math.sqrt(Math.max(0, b / n - a * a))); };
  let scene = -1; try { const t = new BABYLON.RenderTargetTexture('qaLook', { width: 256, height: 144 }, s, false); t.activeCamera = s.activeCamera; t.renderList = null; for (let i = 0; i < 40 && !t.isReadyForRendering(); i++) await new Promise(r => setTimeout(r, 100)); t.render(); scene = spread(await t.readPixels()); t.dispose(); } catch (x) { scene = 'ERR ' + x.message.slice(0, 60); }
  let canvas = -1; const m = document.getElementById('qaMirror'); if (m?.width) canvas = spread(m.getContext('2d').getImageData(0, 0, m.width, m.height).data);
  return { scene, canvas, frames: (window.TABLEFOLK_FRAMES || 0) - f0, kind: e._device ? 'WebGPU' : e._gl ? 'WebGL' : '?', at: Math.round(performance.now() / 100) / 10, clock: (document.querySelector('#dmClock')?.innerText || '').replace(/\s+/g, ' ').slice(0, 24), why: sessionStorage.getItem('tablefolk_fallback_why') || '' };
}).catch(x => ({ scene: 'ERR ' + x.message.slice(0, 80) }));
for (let k = 1; k <= times; k++) {
  await openWorld(page, world, { model: 'none' }); const wait = 63000 - await page.evaluate(() => performance.now()); if (!arg('early') && wait > 0) await sleep(wait);
  // the Dragon: a real evening, saved, to come back to
  if (/dragon/.test(world)) { await page.evaluate(() => { tablefolkDragon.startAt({ n: 3, preds: { tray: true, cow: true }, facts: { goal: 1, searching: 1, egg: 2 }, seen: { midgeRoad: true } }); tablefolkDragon.skipTo(1240); }); await sleep(6000); }
  const before = await look(page); await page.evaluate(() => { window.__old = 1; }); const t0 = Date.now(); await cdp.send('Browser.crashGpuProcess').catch(e => console.log('    crash:', e.message));
  let reload = 0, ready = 0, drawn = 0, after = {};
  while (Date.now() - t0 < 60000) { await sleep(400); const st = await page.evaluate(() => ({ old: !!window.__old, ready: !!window.tablefolk?.ready && !document.documentElement.classList.contains('world-loading') })).catch(() => null); if (!st) continue; if (!st.old && !reload) reload = Date.now() - t0; if (reload && st.ready && !ready) ready = Date.now() - t0; if (ready) { after = await look(page); if (after.scene > 5 && (after.canvas > 5 || after.kind !== 'WebGPU')) { drawn = Date.now() - t0; break; } } }
  await sleep(3000); after = await look(page); await page.screenshot({ path: path.join(DIR, `${world}-${k}.jpg`), type: 'jpeg', quality: 80, timeout: 15000 }).catch(e => console.log('    picture:', e.message.slice(0, 60)));
  if (drawn) good++; console.log(`${drawn ? 'ok  ' : 'FAIL'} ${world} ${k}: reload ${(reload / 1000).toFixed(1)} s, ready ${(ready / 1000).toFixed(1)} s, drawn ${(drawn / 1000).toFixed(1)} s\n    before ${JSON.stringify(before)}\n    after  ${JSON.stringify(after)}`);
}
console.log(`${good} of ${times} drew again`); await close(); process.exit(good === times ? 0 : 1);
