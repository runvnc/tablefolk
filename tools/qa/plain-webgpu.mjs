// plain-webgpu.mjs: a page that only clears a canvas to one colour, to tell a browser's fault from the game's.
//   CDP_PORT=9231 node tools/qa/plain-webgpu.mjs opaque|offscreen|webgl 60     (on the box: wc -l < /proc/<gpu process>/maps before and after)
import { chromium } from '../browser-test/node_modules/playwright-core/index.mjs';
const [mode, secs] = process.argv.slice(2), b = await chromium.connectOverCDP('http://127.0.0.1:' + process.env.CDP_PORT), p = await b.contexts()[0].newPage(); await p.bringToFront(); await p.setViewportSize({ width: 1280, height: 720 });
await p.goto('http://localhost:8000/scenarios/showcase.json');
await p.evaluate(async mode => { document.body.innerHTML = ''; const c = document.createElement('canvas'); c.width = 1280; c.height = 720; document.body.append(c); window.n = 0;
  if (mode === 'webgl') { const gl = c.getContext('webgl2'); const f = () => { gl.clearColor(Math.random(), 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); n++; requestAnimationFrame(f); }; f(); return; }
  const A = await navigator.gpu.requestAdapter(); window.who = A.info.vendor + ' ' + A.info.architecture; const d = await A.requestDevice(), x = c.getContext('webgpu'), format = navigator.gpu.getPreferredCanvasFormat(); if (mode !== 'offscreen') x.configure({ device: d, format, alphaMode: mode === 'premul' ? 'premultiplied' : 'opaque' });
  const own = mode === 'offscreen' && d.createTexture({ size: [1280, 720], format, usage: GPUTextureUsage.RENDER_ATTACHMENT });
  const f = () => { const e = d.createCommandEncoder(), r = e.beginRenderPass({ colorAttachments: [{ view: (own || x.getCurrentTexture()).createView(), loadOp: 'clear', storeOp: 'store', clearValue: [Math.random(), 0, 0, 1] }] }); r.end(); d.queue.submit([e.finish()]); n++; requestAnimationFrame(f); }; f(); }, mode);
await new Promise(r => setTimeout(r, secs * 1000)); console.log(mode, 'frames', await p.evaluate(() => n + ' on ' + window.who), 'in', secs, 's'); await p.close(); process.exit(0);
