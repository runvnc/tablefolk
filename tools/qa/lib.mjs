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
export async function openWorld(page, name, { model = 'none', params = '', voices = false, timeout = 120000 } = {}) {
  const problems = [];
  page.on('pageerror', e => problems.push({ kind: 'pageerror', text: String(e.stack || e).slice(0, 500) }));
  page.on('console', m => { if (m.type() === 'error') problems.push({ kind: 'console', text: m.text().slice(0, 300) }); });
  page.on('requestfailed', r => problems.push({ kind: 'request', text: `${r.failure()?.errorText} ${r.url().slice(0, 200)}` }));
  page.on('response', r => { if (r.status() >= 400) problems.push({ kind: 'request', text: `${r.status()} ${r.url().slice(0, 200)}` }); });
  await page.addInitScript(v => { try { localStorage.setItem('tablefolkTtsEnabled', v); } catch {} }, voices ? '1' : '0');
  const file = /\//.test(name) ? name : `/scenarios/${name.replace(/\.json$/, '')}.json`;
  await page.goto(`${BASE}/app/?t=${Date.now()}&fresh=1&intro=0${model ? '&model=' + model : ''}${params ? '&' + params : ''}&scenario=${file}`);
  await page.waitForFunction(() => window.tablefolkScenario?.active && window.tablefolk?.ready && !document.documentElement.classList.contains('world-loading'), null, { timeout });
  await sleep(4000);   // walls are rebuilt, models still arrive
  return problems;
}

// The whole page as seen (the HUD too), by CDP screencast: a constant 30 fps mp4, each shown frame held until the next.
// fn runs while it records; the clip ends when fn does (at least `min` seconds).
export async function screencast(cdp, out, fn, { min = 1, quality = 80 } = {}) {
  const dir = out.replace(/\.mp4$/, '') + '.frames'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const frames = [], writes = [];
  const on = f => { const i = frames.length, file = `${String(i).padStart(5, '0')}.jpg`; frames.push({ file, t: f.metadata.timestamp });
    writes.push(fs.promises.writeFile(path.join(dir, file), Buffer.from(f.data, 'base64'))); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); };
  cdp.on('Page.screencastFrame', on);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality, everyNthFrame: 1 });
  const t0 = Date.now(); let err = null;
  try { await fn(); } catch (e) { err = e; }
  if (Date.now() - t0 < min * 1000) await sleep(min * 1000 - (Date.now() - t0));
  await cdp.send('Page.stopScreencast'); cdp.off('Page.screencastFrame', on); await Promise.all(writes);
  if (err) throw err;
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
export async function review({ system, text, files = [], schema, tool = 'review', maxTokens = 6000, model = MODEL }) {
  const L = spent(); if (L.total >= BUDGET) throw new Error(`QA budget spent: $${L.total.toFixed(2)} of $${BUDGET} (tools/qa/work/spend.json)`);
  const content = [{ type: 'text', text }, ...files.map(f => { const url = `data:${mime(f)};base64,${fs.readFileSync(f).toString('base64')}`; return /mp4/.test(mime(f)) ? { type: 'video_url', video_url: { url } } : { type: 'image_url', image_url: { url } }; })];
  const body = { model, messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content }], temperature: 0.2, max_tokens: maxTokens, usage: { include: true }, ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'review', strict: true, schema } } } : {}) };
  for (let i = 0; ; i++) {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + envKey('OPENROUTER_API_KEY'), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    const cost = +(j.usage?.cost || 0);
    if (cost) { const l = spent(); l.total += cost; l.calls.push({ at: new Date().toISOString(), tool, model, cost, tokens: j.usage.total_tokens }); fs.mkdirSync(path.dirname(LEDGER), { recursive: true }); fs.writeFileSync(LEDGER, JSON.stringify(l, null, 1)); }
    const out = j.choices?.[0]?.message?.content;
    if (out) { if (!schema) return { out, cost }; try { return { out: JSON.parse(out.replace(/^```(json)?|```$/g, '').trim()), cost }; } catch { if (i >= 1) throw new Error('not JSON: ' + out.slice(0, 200)); continue; } }
    if (i >= 2 || (r.status >= 400 && r.status < 500 && r.status !== 429)) throw new Error(`reviewer ${r.status}: ${JSON.stringify(j.error || j).slice(0, 400)}`);
    await sleep(3000 * (i + 1));
  }
}
