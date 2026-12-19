#!/usr/bin/env node
// beside-test.mjs: the game's frames while a local AI server on the same graphics card is idle and while it writes
// (2026-12-19). A test machine only. Run it ON the box (frames and the server's clock without a tunnel):
//   node tools/qa/beside-test.mjs --run=off                                         the game alone (stop the server first)
//   node tools/qa/beside-test.mjs --run=on --url=http://127.0.0.1:8080/v1 --model=m the server idle, then writing
//   node tools/qa/beside-test.mjs --run=own --url=... --model=m                     the server IS the characters' brain (it must allow the page's origin)
//     [--effort=low]  (a model that always thinks)
//     [--cdp=9223] [--world=keeper-lair] [--gfx=high] [--seconds=20] [--size=1920x1080] [--shots=<dir>]
// Prints one JSON line a phase: frames a second, frame time p50 / p95 / worst, graphics memory (peak of the phase, MiB,
// the whole card), and for "writing": tokens a second, first token, over back-to-back game prompts.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAPTURE, mirror } from './lib.mjs';
const { chromium } = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../browser-test/x.js'))('playwright-core');
const arg = (k, d = null) => { const a = process.argv.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const SECONDS = +arg('seconds', 20), [W, H] = arg('size', '1920x1080').split('x').map(Number), URL0 = arg('url'), sleep = ms => new Promise(r => setTimeout(r, ms));
const vram = () => +execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString().trim().split('\n')[0];
const b = await chromium.connectOverCDP('http://127.0.0.1:' + arg('cdp', '9223')), ctx = b.contexts()[0], page = await ctx.newPage();
for (const p of ctx.pages()) if (p !== page) await p.close().catch(() => {});
await page.setViewportSize({ width: W, height: H });
const errors = []; page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
await page.addInitScript(CAPTURE); await page.addInitScript(() => { try { localStorage.setItem('tablefolkTtsEnabled', '0'); } catch {} });
// (the game has no brain of its own here: what is measured is the drawing beside the server, with the server's work set by this script)
await page.goto(`http://localhost:8000/app/?${arg('run') === 'own' ? `model=endpoint&probe=0&llm=${encodeURIComponent(URL0)}&llmModel=${encodeURIComponent(arg('model'))}` : 'model=none'}&play=1&intro=0&gfx=${arg('gfx', 'high')}&scenario=../scenarios/${arg('world', 'keeper-lair')}.json&t=${Date.now()}`);
await page.waitForFunction(() => window.TABLEFOLK_SCENE_READY && window.TABLEFOLK_STATE?.characters?.length, null, { timeout: 150000 });
await sleep(12000);
async function phase(name, work = null) {
  let peak = vram(), on = true; const watch = (async () => { while (on) { peak = Math.max(peak, vram()); await sleep(500); } })();
  const busy = work ? work(() => on) : null; if (work) await sleep(1500);
  const f = await page.evaluate(async S => { const a = []; let last = performance.now(); const end = last + S * 1000; await new Promise(done => { const t = n => { const now = performance.now(); a.push(now - last); last = now; now < end ? requestAnimationFrame(t) : done(); }; requestAnimationFrame(t); }); a.sort((x, y) => x - y); const q = p => +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1); return { fps: +(a.length / S).toFixed(1), p50: q(.5), p95: q(.95), worst: q(1), over50: a.filter(x => x > 50).length }; }, SECONDS);
  on = false; await watch; const w = await busy;
  // what is drawn, so a game that fell back to less is not taken for a fast one
  const drawn = await page.evaluate(() => { const e = window.engine || window.BABYLON?.Engine?.LastCreatedEngine || window.BABYLON?.EngineStore?.LastCreatedEngine, s = window.BABYLON?.EngineStore?.LastCreatedScene; return { mode: window.tablefolkGfxMode, why: String(window.tablefolkGfxWhy || '').slice(0, 160), engine: e?.name || e?.constructor?.name, px: e ? e.getRenderWidth() + 'x' + e.getRenderHeight() : null, meshes: s?.getActiveMeshes?.()?.length, quality: (() => { try { return JSON.parse(localStorage.getItem('tablefolkGfxSettings') || '{}').quality; } catch {} })(), url: location.search.slice(0, 60), dead: !document.getElementById('compatibilityScreen')?.hidden }; }).catch(e => ({ err: String(e).slice(0, 80) }));
  const lost = !!drawn.err || /lost|OOM/i.test(drawn.mode || '') || !drawn.meshes;   // (a lost device still "runs" at 60 frames of nothing: RTX 3080 10 GB, 2026-12-19)
  console.log(JSON.stringify({ ...(lost ? { NOT_DRAWN: 'the numbers are of an empty screen' } : {}), phase: name, world: arg('world', 'keeper-lair'), gfx: arg('gfx', 'high'), size: `${W}x${H}`, ...f, vramPeak: peak, ...(w || {}), drawn }));
}
const write = async on => {   // one answer after another, the length of a game turn's prompt, 160 tokens each
  const { readFileSync } = await import('node:fs'), m = readFileSync(new URL('../../app/agency.js', import.meta.url), 'utf8').match(/const BUSY_SYS = (\[[\s\S]*?\n  \])\.join/), rules = Function('return ' + m[1])().join('\n');
  const firsts = [], rates = []; let n = 0, bad = 0;
  while (on()) {
    const t0 = performance.now(); let first = null, last = null, count = 0, usage = null, own = null;   // own: the server's figure (llama.cpp), right for a model that thinks first
    try {
      const r = await fetch(URL0 + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60000), body: JSON.stringify({ model: arg('model'), stream: true, stream_options: { include_usage: true }, max_tokens: 160 + (arg('effort') ? 400 : 0), temperature: .7, chat_template_kwargs: { enable_thinking: false, ...(arg('effort') ? { reasoning_effort: arg('effort') } : {}) }, messages: [{ role: 'system', content: rules }, { role: 'user', content: `Day ${++n}. A traveller asks: "Tell me the whole story of number ${n * 37} on your list of troubles." Answer in eight sentences.` }] }) });
      const dec = new TextDecoder(); let buf = '';
      for await (const part of r.body) { buf += dec.decode(part, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l.startsWith('data:') || l.includes('[DONE]')) continue; const d = JSON.parse(l.slice(5)); if (d.usage) usage = d.usage; if (d.timings) own = d.timings.predicted_per_second; if (d.choices?.[0]?.delta?.content) { first ??= performance.now() - t0; last = performance.now() - t0; count++; } } }
      const toks = usage?.completion_tokens || count; if (first != null && last > first) { firsts.push(first); rates.push(own || toks / ((last - first) / 1000)); }
    } catch (e) { bad++; if (bad > 3) break; }
  }
  const med = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  return { answers: rates.length, failed: bad, tokS: +(med(rates) || 0).toFixed(1), firstMs: Math.round(med(firsts) || 0) };
};
if (arg('run') === 'off') await phase('game alone');
else if (arg('run') === 'own') {
  let calls = 0, failed = 0; const ms = [], chat = q => /chat\/completions/.test(q.url()) && q.method() === 'POST';
  page.on('requestfinished', q => { if (chat(q)) { calls++; ms.push(q.timing().responseEnd); } }); page.on('requestfailed', q => { if (chat(q)) failed++; });
  await page.waitForFunction(() => window.tablefolk?.brainReady?.(), null, { timeout: 40000 });
  // one after another through the game's own queue: the promises a game asks for (app/acting-core.js), and whatever the characters ask meanwhile
  await phase('the brain of this game', on => page.evaluate(async S => { const A = window.TablefolkActing, end = performance.now() + S * 1000; let n = 0, kept = 0; while (performance.now() < end) { const t = A.ITEMS[n++ % A.ITEMS.length]; const r = await window.tablefolkLLM.chat.completions.create({ messages: A.prompt(A.village, t), max_tokens: 300, temperature: 0, priority: 2, agentId: 'beside' }).catch(() => null); let ok = false; try { ok = !!t.score(r.choices[0].message.content); } catch {} if (ok) kept++; } return { asked: n, kept }; }, SECONDS)); ms.sort((a, b) => a - b);
  console.log(JSON.stringify({ calls, failed, medianMs: Math.round(ms[ms.length >> 1] || 0), seconds: SECONDS }));
}
else { await phase('server idle'); await phase('server writing', write); await phase('server idle again'); }
// one picture after the measuring, read back from the GPU (lib.mjs mirror: a plain screenshot leaves the world black)
if (arg('shots')) { await mirror(page).catch(e => console.log('no picture of the world: ' + e.message)); await sleep(2500); await page.screenshot({ path: `${arg('shots')}/${arg('world', 'keeper-lair')}-${arg('gfx', 'high')}.jpg`, type: 'jpeg', quality: 75 }).catch(() => {}); }
if (errors.length) console.log('page errors:', errors.slice(0, 5));
await page.close(); await b.close(); process.exit(0);
