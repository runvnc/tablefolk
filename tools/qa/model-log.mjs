// model-log.mjs: what the game asks its model and what comes back, beside a playthrough (drive.mjs plays, this only listens). It changes nothing.
//   node tools/qa/model-log.mjs --run=first1 [--every=5] [--for=60]     work/<run>/model.jsonl; put again after a reload; says when the brain is ready
import fs from 'node:fs'; import path from 'node:path'; import { HERE, arg, connect, sleep } from './lib.mjs';
const DIR = path.join(HERE, 'work', String(arg('run', 'play'))), OUT = path.join(DIR, 'model.jsonl'), end = Date.now() + 1000 * +arg('for', 60); fs.mkdirSync(DIR, { recursive: true });
const { page, close } = await connect({ width: 1280, height: 720 }); let n = 0, last = '';
while (Date.now() < end) {
  const r = await page.evaluate(() => { const C = window.tablefolkLLM?.chat?.completions;
    if (C && !C.create.__log) { const old = C.create, f = async function (o) { const t = performance.now(), e = { at: new Date().toISOString(), who: o.agentId, max: o.max_tokens, prompt: o.messages }; try { const r = await old.apply(this, arguments); if (r?.choices) e.reply = r.choices[0]?.message?.content; else e.reply = '(stream)'; return r; } catch (x) { e.error = String(x?.message || x).slice(0, 200); throw x; } finally { e.ms = Math.round(performance.now() - t); (window.__llm ||= []).push(e); } }; f.__log = true; C.create = f; }
    if (!window.__saysOn) { window.__saysOn = true; addEventListener('tablefolk-say', e => (window.__llm ||= []).push({ at: new Date().toISOString(), say: e.detail.agentId, text: e.detail.text })); }
    return { L: (window.__llm || []).splice(0), ready: !!window.tablefolk?.brainReady?.(), goal: document.querySelector('#kMentor .kObj')?.textContent || '', text: [...document.querySelectorAll('*')].find(e => !e.children.length && /MB|GB/.test(e.textContent) && /\d+%/.test(e.textContent))?.textContent || '' }; }).catch(e => ({ L: [], err: e.message }));
  for (const l of r.L) { fs.appendFileSync(OUT, JSON.stringify(l) + '\n'); n++; } const s = `${r.ready ? 'brain ready' : 'no brain yet'} | ${r.goal} | ${r.text}`.slice(0, 160); if (s !== last) { console.log(new Date().toISOString().slice(11, 19), s, r.err || ''); last = s; } if (arg('until') && r.ready) break; await sleep(1000 * +arg('every', 5));
}
console.log(n, 'entries'); await close();
