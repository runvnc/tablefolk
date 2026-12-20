// frames-to-loss.mjs: how many frames does a world draw before the browser takes the graphics device away, and what does it say?
//   CDP_PORT=9231 node tools/qa/frames-to-loss.mjs [keeper-lair] [--model=none] [--minutes=50] [--mirror=1]
// (2026-12-20: players' pages reloaded themselves about 20 minutes after they were opened, several times to the half minute.)
import { CAPTURE, mirror } from './lib.mjs';
import { chromium } from '../browser-test/node_modules/playwright-core/index.mjs';
const arg = (k, d) => process.argv.find(s => s.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d, world = process.argv[2]?.startsWith('--') ? 'keeper-lair' : process.argv[2] || 'keeper-lair', model = arg('model', 'none'), min = +arg('minutes', 50);
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9231)), p = await b.contexts()[0].newPage(); await p.setViewportSize({ width: 1280, height: 720 });
const at = () => new Date().toISOString().slice(11, 19), t0 = Date.now(); let last = null;
p.on('console', m => { if (/WebGPU|lost|GPU|destroyed|out of memory/i.test(m.text())) console.log(at(), m.type(), m.text().slice(0, 400)); }); p.on('pageerror', e => console.log(at(), 'PAGE', e.message.slice(0, 200)));
await p.addInitScript(() => { const G = window.GPUAdapter?.prototype, rd = G?.requestDevice, n = window.__n = { raf: 0, submits: 0, textures: 0, buffers: 0, bind: 0, pipes: 0, enc: 0, born: performance.now(), lost: null }; if (!rd) return;
  const count = (P, f, k) => { const o = P[f]; P[f] = function (...a) { n[k]++; return o.apply(this, a); }; };
  count(GPUDevice.prototype, 'createTexture', 'textures'); count(GPUDevice.prototype, 'createBuffer', 'buffers'); count(GPUDevice.prototype, 'createBindGroup', 'bind'); count(GPUDevice.prototype, 'createRenderPipeline', 'pipes'); count(GPUDevice.prototype, 'createCommandEncoder', 'enc'); count(GPUQueue.prototype, 'submit', 'submits'); count(GPUCanvasContext.prototype, 'getCurrentTexture', 'raf');
  G.requestDevice = async function (...a) { const d = await rd.apply(this, a); d.lost.then(i => { n.lost = i.reason + ': ' + i.message; console.warn('[lost] ' + JSON.stringify({ ...n, secs: Math.round((performance.now() - n.born) / 1000) })); }); return d; }; });
await p.bringToFront(); if (arg('mirror', '0') !== '0') await p.addInitScript(CAPTURE);
await p.goto(`http://localhost:8000/app/?scenario=/scenarios/${world}.json&model=${model}&fresh=1&intro=0`, { waitUntil: 'domcontentloaded' });
for (let i = 0; Date.now() - t0 < min * 60000; i++) { await new Promise(r => setTimeout(r, 5000)); if (i < 24) await p.locator('#approveModelDownload').locator('visible=true').click({ timeout: 200 }).catch(() => {});
  if (i === 6) await p.locator('button', { hasText: /^\s*(start|begin)\s*$/i }).locator('visible=true').first().click({ timeout: 1000 }).catch(() => {});
  if (i === 5 && arg('mirror', '0') === '1') await mirror(p).then(() => console.log(at(), 'copying the picture from here on')).catch(e => console.log('no mirror', e.message));
  const n = await p.evaluate(() => window.__n && { ...window.__n, secs: Math.round((performance.now() - __n.born) / 1000) }).catch(() => null); if (!n) continue;
  if (last && n.secs < last.secs) { console.log(at(), 'RELOADED. Last seen before:', JSON.stringify(last)); if (arg('once', '1') === '1') break; } else if (i % 24 === 0) console.log(at(), JSON.stringify(n)); last = n; }
await p.close().catch(() => {}); process.exit(0);
