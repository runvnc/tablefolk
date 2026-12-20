// lib.mjs: what the QA tools share: the test Chrome, opening a world, recording it, the OpenRouter
// reviewer with its ledger. Used by tour.mjs, checks.mjs, watch.mjs, drive.mjs, calibrate.mjs (README.md).
//   CDP_PORT   the Chrome to drive (default 9231: play-box.sh's tunnel to the rented box)
//   QA_BASE    the game's address as THAT Chrome sees it (default http://localhost:8000, the box's own server)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../..');
const { chromium } = createRequire(path.join(ROOT, 'tools/browser-test/package.json'))('playwright-core');
export const PORT = process.env.CDP_PORT || '9231', BASE = process.env.QA_BASE || 'http://localhost:8000';
export const arg = (k, d) => { const a = process.argv.find(s => s === '--' + k || s.startsWith(`--${k}=`)); return a == null ? d : a.includes('=') ? a.slice(k.length + 3) : true; };
export const positional = () => process.argv.slice(2).filter(a => !a.startsWith('--'));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function connect({ width = 1280, height = 720 } = {}) {
  const b = await chromium.connectOverCDP('http://127.0.0.1:' + PORT, { timeout: 15000 });
  const ctx = b.contexts()[0], page = ctx.pages()[0] || await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  return { b, page, cdp, close: () => b.close().catch(() => {}) };
}

// A world from scenarios/ (a name or a path). Voices are off unless asked: they load a model.
export async function openWorld(page, name, { model = 'none', params = '', voices = false, timeout = 120000, fresh = true } = {}) {
  const problems = [];
  page.on('pageerror', e => problems.push({ kind: 'pageerror', text: String(e.stack || e).slice(0, 500) }));
  page.on('console', m => { if (m.type() === 'error') problems.push({ kind: 'console', text: (m.text() + (/Failed to load/.test(m.text()) ? ' ' + (m.location()?.url || '') : '')).slice(0, 300) }); });
  page.on('requestfailed', r => problems.push({ kind: 'request', text: `${r.failure()?.errorText} ${r.url().slice(0, 200)}` }));
  page.on('response', r => { if (r.status() >= 400) problems.push({ kind: 'request', text: `${r.status()} ${r.url().slice(0, 200)}` }); });
  await page.addInitScript(CAPTURE);
  await page.addInitScript(v => { try { localStorage.setItem('tablefolkTtsEnabled', v); } catch {} }, voices ? '1' : '0');
  // a clean start: a fallback to Retro 3D in an earlier run stays in the tab's session (a whole tour was filmed in it unnoticed)
  await page.goto(`${BASE}/app/style.css`); await page.evaluate(() => { try { sessionStorage.clear(); localStorage.removeItem('tablefolkGfxSettings'); } catch {} });
  const file = /\//.test(name) ? name : `/scenarios/${name.replace(/\.json$/, '')}.json`;
  await page.goto(`${BASE}/app/?t=${Date.now()}${fresh ? '&fresh=1' : ''}&intro=0${model ? '&model=' + model : ''}${params ? '&' + params : ''}&scenario=${file}`);
  await page.waitForFunction(() => window.tablefolkScenario?.active && window.tablefolk?.ready && !document.documentElement.classList.contains('world-loading'), null, { timeout });
  if (!/gfx=(ultralow|2d)/.test(params)) {   // the memory probe may still reload the page into Retro 3D: wait for its verdict
    await page.waitForFunction(() => window.tablefolkLiveVRAM, null, { timeout: 40000 }).catch(() => {}); await sleep(1500);
    const g = await page.evaluate(() => ({ gpu: !!state.scene?.getEngine()._device, why: sessionStorage.getItem('tablefolk_fallback_why') || window.tablefolkGfxWhy }));
    if (!g.gpu) throw new Error('expected WebGPU, the game runs in a fallback: ' + g.why);
  }
  // from here on a reload is the game's own doing, and a finding
  page.on('load', async () => { const why = await page.evaluate(() => sessionStorage.getItem('tablefolk_fallback_why')).catch(() => '?'); problems.push({ kind: 'reload', text: 'the page RELOADED itself while playing; fallback reason: ' + why }); console.log('RELOADED', why); });
  // (a reload takes the mirror with it: every picture after one showed an empty map, and two testers reported it as a bug)
  page.on('load', () => remirror(page).catch(e => console.log('NO PICTURE after a reload:', e.message.slice(0, 120))));
  await mirror(page);
  await sleep(4000);   // walls are rebuilt, models still arrive
  return problems;
}

// Headless Chrome's page pictures and recordings leave a WebGPU canvas blank, and so does drawImage of it (a whole
// tour was filmed blank on 2026-12-18, every clip "ok"). Each rendered frame is read back from the GPU and drawn on an
// ordinary 2D canvas laid exactly over it, under the HUD. CAPTURE must be in the page before its own scripts.
export const CAPTURE = () => {
  if (!window.GPUCanvasContext || window.__qaGpu) return;
  const g = window.__qaGpu = { tex: null, device: null, format: '' }, P = GPUCanvasContext.prototype, conf = P.configure, get = P.getCurrentTexture;
  P.configure = function (c) { if (this.canvas.id === 'renderCanvas') { c = { ...c, usage: (c.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) | GPUTextureUsage.COPY_SRC }; g.device = c.device; g.format = c.format; g.conf = c; } return conf.call(this, c); };
  // The world is drawn into a texture of our own, never into the canvas's: on the rented boxes every frame that Chrome shows from a
  // WebGPU canvas leaks a file handle and about 1.5 memory mappings in its graphics process, which dies at 65,530 of them, some 20
  // minutes after it started (2026-12-20; a page that only clears to one colour does it too: tools/qa/plain-webgpu.mjs).
  P.getCurrentTexture = function () {
    if (this.canvas.id !== 'renderCanvas' || !g.conf) return get.call(this); const c = this.canvas, o = g.own;
    if (!o || o.width !== c.width || o.height !== c.height || g.ownOf !== g.conf) { o?.destroy(); g.ownOf = g.conf; g.own = g.conf.device.createTexture({ label: 'qa', size: [c.width, c.height], format: g.conf.format, usage: g.conf.usage | GPUTextureUsage.RENDER_ATTACHMENT, viewFormats: g.conf.viewFormats || [] }); }
    return g.tex = g.own;
  };
};
// After a reload: the scripts of `openWorld` live only as long as the connection that put them there, and drive.mjs opens one
// for every command, so a page that reloaded itself had no capture and no mirror, and its pictures were black for as long as
// the tester looked ("the world stayed black", two games, 2026-12-19: the world was drawing all the time). Put them back late.
export async function remirror(page, timeout = 60000) {
  await page.waitForFunction(() => window.tablefolkScenario?.active && typeof state !== 'undefined' && state.scene?.getEngine(), null, { timeout });
  if (await page.evaluate(() => !!window.__qaMirror || !state.scene.getEngine()._device)) return;
  await page.evaluate(CAPTURE); await page.evaluate(() => { if (!__qaGpu.device) state.scene.getEngine()._configureContext(); }); await mirror(page);
}
export const mirror = page => page.evaluate(() => {
  if (window.__qaMirror || !state.scene.getEngine()._device) return !!window.__qaMirror;
  const g = window.__qaGpu; if (!g?.device) throw new Error('the frame capture was not in the page before its scripts');
  const src = document.getElementById('renderCanvas'), m = window.__qaMirror = document.createElement('canvas'), x = m.getContext('2d', { alpha: false }), st = getComputedStyle(src);
  m.id = 'qaMirror'; m.style.cssText = `position:${st.position === 'static' ? 'absolute' : st.position};z-index:${st.zIndex};pointer-events:none;margin:0`; src.after(m);
  const lay = () => { const r = src.getBoundingClientRect(), o = m.offsetParent?.getBoundingClientRect() || { left: 0, top: 0 }, fixed = m.style.position === 'fixed'; Object.assign(m.style, { left: r.left - (fixed ? 0 : o.left) + 'px', top: r.top - (fixed ? 0 : o.top) + 'px', width: r.width + 'px', height: r.height + 'px' }); };
  lay(); setInterval(lay, 500);
  const free = []; let out = 0, n = 0, shown = 0;
  state.scene.getEngine().onEndFrameObservable.add(() => {
    const t = g.tex, d = g.device; g.tex = null; if (!t || out >= 3) return;   // each frame's texture once: later it is destroyed
    const w = t.width, h = t.height, bpr = Math.ceil(w * 4 / 256) * 256, size = bpr * h, id = ++n;
    let b = free.pop(); if (b && b.size !== size) { b.destroy(); b = null; }
    b ||= d.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try { const e = d.createCommandEncoder(); e.copyTextureToBuffer({ texture: t }, { buffer: b, bytesPerRow: bpr }, [w, h]); d.queue.submit([e.finish()]); } catch { b.destroy(); return; }
    out++;
    b.mapAsync(GPUMapMode.READ).then(() => {
      if (id > shown) { shown = id; if (m.width !== w || m.height !== h) { m.width = w; m.height = h; }
        const f = new VideoFrame(b.getMappedRange(), { format: g.format.startsWith('bgra') ? 'BGRX' : 'RGBX', codedWidth: w, codedHeight: h, timestamp: id, layout: [{ offset: 0, stride: bpr }] }); x.drawImage(f, 0, 0); f.close(); }
      b.unmap(); free.push(b);
    }).catch(() => b.destroy()).finally(() => out--);
  });
  return true;
});
// How much picture there is in a clip: the spread of brightness over its frames. Under ~4 it is blank.
export const contrast = f => { const o = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', 'fps=1,scale=64:36,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 }); let a = 0, b = 0; for (const v of o) { a += v; b += v * v; } a /= o.length; return Math.sqrt(b / o.length - a * a); };

// The whole page as seen (the HUD too), by CDP screencast: a constant 30 fps mp4, each shown frame held until the next.
// fn runs while it records; the clip ends when fn does (at least `min` seconds).
export async function screencast(cdp, out, fn, { min = 1, quality = 80 } = {}) {
  const dir = out.replace(/\.mp4$/, '') + '.frames'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const frames = [], writes = [];
  const on = f => { const i = frames.length, file = `${String(i).padStart(5, '0')}.jpg`; frames.push({ file, t: f.metadata.timestamp });
    writes.push(fs.promises.writeFile(path.join(dir, file), Buffer.from(f.data, 'base64'))); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); };
  cdp.on('Page.screencastFrame', on);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality, everyNthFrame: 1 });
  const t0 = Date.now(), began = (await cdp.send('Runtime.evaluate', { expression: 'Date.now()' })).result.value / 1000; let err = null;
  try { await fn(); } catch (e) { err = e; }
  if (Date.now() - t0 < min * 1000) await sleep(min * 1000 - (Date.now() - t0));
  await cdp.send('Page.stopScreencast'); cdp.off('Page.screencastFrame', on); await Promise.all(writes);
  if (err) throw err;
  // Chrome first sends the last frame it had, from before this clip (it read as a freeze of seconds): not ours
  const all = frames.splice(0); frames.push(...all.filter(f => f.t >= began - .02).sort((a, b) => a.t - b.t));
  if (frames.length < 2) throw new Error('screencast: ' + frames.length + ' frames');
  const list = frames.map((f, i) => `file '${f.file}'\nduration ${Math.max(.001, i + 1 < frames.length ? frames[i + 1].t - f.t : .033).toFixed(4)}`).join('\n') + `\nfile '${frames.at(-1).file}'\n`;
  fs.writeFileSync(path.join(dir, 'list.txt'), list);
  ff(['-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', out]);
  const secs = frames.at(-1).t - frames[0].t, gaps = frames.slice(1).map((f, i) => f.t - frames[i].t).sort((a, b) => a - b);
  fs.rmSync(dir, { recursive: true, force: true });
  return { out, secs: +secs.toFixed(2), frames: frames.length, fps: +(frames.length / secs).toFixed(1), worstGapMs: Math.round(gaps.at(-1) * 1000) };
}
export const ff = a => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: ['ignore', 'pipe', 'pipe'] });
export const seconds = f => +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString();

// The clip as the reviewer gets it: the source's own time burnt in (top left), slowed `slow` times, because
// a video model looks at about one frame a second. slow 1: behaviour and pace; 4: movement; 15-30: frame by frame.
export function forReviewer(src, out, { slow = 1, from = 0, secs = null, width = 1280 } = {}) {
  const font = ['/usr/share/fonts/TTF/DejaVuSansMono-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'].find(f => fs.existsSync(f));
  const label = `drawtext=${font ? `fontfile=${font}:` : ''}text='t=%{eif\\:trunc(t+${from})\\:d\\:3}.%{eif\\:mod(floor((t+${from})*100)\\,100)\\:d\\:2}':x=8:y=8:fontsize=26:fontcolor=yellow:box=1:boxcolor=black@0.75:boxborderw=6`;
  ff([...(from ? ['-ss', String(from)] : []), ...(secs ? ['-t', String(secs)] : []), '-i', src, '-vf', `scale=${width}:-2,${label},setpts=${slow}*PTS,fps=${slow >= 8 ? 4 : 15}`, '-an', '-c:v', 'libx264', '-crf', '23', '-pix_fmt', 'yuv420p', out]);
  return out;
}
// Frames of a clip round a moment, side by side with their times: the evidence a finding needs.
export function strip(src, out, at, { span = 1, n = 8, cols = 4, width = 480 } = {}) {
  const tmp = fs.mkdtempSync(out + '-'), from = Math.max(0, Math.min(at - span / 2, seconds(src) - span));
  for (let i = 0; i < n; i++) { const t = from + span * i / Math.max(1, n - 1);
    try { ff(['-ss', t.toFixed(3), '-i', src, '-frames:v', '1', '-vf', `scale=${width}:-2,drawtext=text='${t.toFixed(2)}':x=6:y=6:fontsize=20:fontcolor=yellow:box=1:boxcolor=black@0.7`, path.join(tmp, `${String(i).padStart(3, '0')}.png`)]); } catch {} }
  ff(['-framerate', '1', '-i', path.join(tmp, '%03d.png'), '-vf', `tile=${cols}x${Math.ceil(n / cols)}:padding=4`, '-frames:v', '1', out]);
  fs.rmSync(tmp, { recursive: true, force: true }); return out;
}

// ---- the reviewer (OpenRouter), with a spending limit: work/qa-spend.json, QA_BUDGET dollars (default 5, the owner's limit of 2026-12-18)
const LEDGER = path.join(ROOT, 'tools/qa/work/spend.json'), BUDGET = +(process.env.QA_BUDGET || 5);
export const MODEL = process.env.QA_MODEL || 'google/gemini-helium';
const envKey = k => (fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1] || '').trim().replace(/^["']|["']$/g, '');
export const spent = () => fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { total: 0, calls: [] };
const mime = f => /\.mp4$/.test(f) ? 'video/mp4' : /\.png$/.test(f) ? 'image/png' : 'image/jpeg';
export async function review({ system, text, files = [], schema, tool = 'review', maxTokens = 5000, effort = 'low', model = MODEL }) {
  const L = spent(); if (L.total >= BUDGET) throw new Error(`QA budget spent: $${L.total.toFixed(2)} of $${BUDGET} (tools/qa/work/spend.json)`);
  const content = [{ type: 'text', text }, ...files.map(f => {
    const url = `data:${mime(f)};base64,${fs.readFileSync(f).toString('base64')}`; if (/\.(mp3|wav)$/.test(f)) return { type: 'input_audio', input_audio: { data: fs.readFileSync(f).toString('base64'), format: f.slice(-3) } };
    return /mp4/.test(mime(f)) ? { type: 'video_url', video_url: { url } } : { type: 'image_url', image_url: { url } }; })];
  const body = { model, messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content }], temperature: 0.2, max_tokens: maxTokens, reasoning: { effort }, usage: { include: true }, ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'review', strict: true, schema } } } : {}) };
  for (let i = 0; ; i++) {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + envKey('OPENROUTER_API_KEY'), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    const cost = +(j.usage?.cost || 0);
    if (cost) { const l = spent(); l.total += cost; l.calls.push({ at: new Date().toISOString(), tool, model, cost, tokens: j.usage.total_tokens, thinking: j.usage.completion_tokens_details?.reasoning_tokens, finish: j.choices?.[0]?.finish_reason }); fs.mkdirSync(path.dirname(LEDGER), { recursive: true }); fs.writeFileSync(LEDGER, JSON.stringify(l, null, 1)); }
    const out = j.choices?.[0]?.message?.content;
    if (out) { if (!schema) return { out, cost }; try { return { out: JSON.parse(out.replace(/^```(json)?|```$/g, '').trim()), cost }; } catch { if (i >= 1) throw new Error('not JSON: ' + out.slice(0, 200)); continue; } }
    if (j.choices?.[0]?.finish_reason === 'length') throw new Error(`the reviewer ran out of tokens thinking (${j.usage?.completion_tokens}); not retried, it would cost the same again`);
    if (i >= 2 || (r.status >= 400 && r.status < 500 && r.status !== 429)) throw new Error(`reviewer ${r.status}: ${JSON.stringify(j.error || j).slice(0, 400)}`);
    await sleep(3000 * (i + 1));
  }
}
