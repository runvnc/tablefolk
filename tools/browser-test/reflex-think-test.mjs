// reflex-think-test.mjs: the two speeds together (app/reflex.js): a chat model on llama.cpp writes each character its directive, the decision model beside it acts
// by it while the chat model is kept busy, and what each was told is set against what it does with a wolf beside it.
//   CDP_PORT=9241 QA_BASE=http://localhost:8000 node tools/browser-test/reflex-think-test.mjs [--llm=http://localhost:9931/v1] [--model=<id>] [--world=deepdelve-camp] [--log=<file>]
import { chromium } from 'playwright-core'; import fs from 'node:fs';
const BASE = process.env.QA_BASE || 'http://localhost:8001', arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d, LLM = arg('llm', 'http://localhost:9931/v1');
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223)), p = await (await b.newContext()).newPage(); p.setDefaultTimeout(20000); await p.setViewportSize({ width: 1280, height: 860 });
let fails = 0; const ok = (n, c, i = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, typeof i === 'string' ? i : JSON.stringify(i)); }, ev = (f, a) => p.evaluate(f, a), wait = ms => p.waitForTimeout(ms);
p.on('console', m => /directive ->/.test(m.text()) && console.log('    ', m.text().slice(0, 300))); p.on('pageerror', e => { fails++; console.log('page error', e.message.slice(0, 200)); });
await p.addInitScript(() => localStorage.setItem('tablefolkTtsEnabled', '0')); const home = `${BASE}/app/?model=none&art=1`; await p.goto(home);
const model = arg('model') || await ev(async u => (await (await fetch(u + '/models')).json()).data.find(m => !/decider/.test(m.id)).id, LLM); console.log('chat model', model);
await p.goto(`${BASE}/app/?model=endpoint&probe=0&llm=${encodeURIComponent(LLM)}&llmModel=${encodeURIComponent(model)}&intro=0&fresh=1&scenario=/scenarios/${arg('world', 'deepdelve-camp')}.json`);
await p.waitForFunction(() => window.tablefolkReflex && window.tablefolkScenario?.active && state.characters?.length > 2 && window.tablefolk?.brainReady?.() && !document.documentElement.classList.contains('world-loading'), null, { timeout: 90000 }); await wait(1500);
ok('the decision model is there', await ev(async () => { const x = await tfDeciderServer.find({ ask: true }); if (x) tfDeciderServer.connect(x); await new Promise(r => setTimeout(r, 1500)); return tablefolkReflex.on; }));
// (the capability check is skipped here: the test says what it would)
await ev(() => { tablefolkAgency.acting = () => 'strong'; window.__ev = []; addEventListener('tablefolk-reflex', e => __ev.push({ t: performance.now(), ...e.detail })); tablefolkModes?.letLive?.(true); tablefolkLive.start(); });
console.log('one word from the chat model:', await ev(async () => { const t = performance.now(); return await Promise.race([tablefolkLLM.chat.completions.create({ messages: [{ role: 'user', content: 'Say hi.' }], max_tokens: 10, agentId: 'agency', priority: 2 }).then(r => JSON.stringify(r?.choices?.[0]?.message?.content), e => 'ERROR ' + e.message), new Promise(r => setTimeout(() => r('nothing in 20 s'), 20000))]) + ' ' + Math.round(performance.now() - t) + ' ms'; }));
const ids = await ev(() => state.characters.filter(g => tablefolkJobs.handles(g)).slice(0, 3).map(g => g.id)), said = {};
for (const id of ids) { said[id] = await ev(async id => { const g = state.characters.find(c => c.id === id), t = performance.now(); let last = null; const run = async () => { for (;;) { const d = await tablefolkReflex.think(g) || (tablefolkReflex.directive(g).by === 'brain' ? tablefolkReflex.directive(g) : null); if (d) return d; await new Promise(r => setTimeout(r, 300)); } }; last = await Promise.race([run(), new Promise(r => setTimeout(r, 18000))]); return { text: last?.text || null, ms: Math.round(performance.now() - t) }; }, id); }
for (const [id, d] of Object.entries(said)) console.log('    ', id, d.ms + ' ms:', d.text); ok('the chat model wrote directives', Object.keys(said).length && Object.values(said).every(d => d.text));
for (const id of Object.keys(said)) {
  const r = await ev(async id => { const api = tablefolkPackages.api(), g = state.characters.find(c => c.id === id), P = c => (c.turnMove ? c.root.position : c.logicalPos) || c.root.position; __ev.length = 0; if (g.pose) tablefolkUses.standUp(g, true);
    // the chat model is writing something long the whole time
    const busy = tablefolkLLM.chat.completions.create({ messages: [{ role: 'user', content: 'Write a long story about a mill.' }], max_tokens: 500, agentId: 'agency' }).catch(() => {}); void busy;
    const n = 'xwolf_' + id, c = api.freeCell(Math.round(P(g).x) + 2, Math.round(P(g).z), 2), t0 = performance.now(), w = await api.spawn(n, 'wolf', c.x, c.z, { hostile: true, hp: 30, enabled: false }); void w; const t1 = performance.now(); let first = null; const acts = [];
    while (performance.now() - t1 < 6000) { await new Promise(r => setTimeout(r, 100)); const e = __ev.filter(e => e.agentId === id && e.danger); if (e.length && !first) first = Math.round(e[0].t - t0); } for (const e of __ev.filter(e => e.agentId === id)) acts.push(`${e.key} ${e.confidence.toFixed(2)} ${e.ms}ms`);
    const w2 = state.characters.find(c => c.id === n), d = Math.hypot(P(g).x - P(w2).x, P(g).z - P(w2).z).toFixed(1); api.despawn(w2); return { first, acts, d, unsure: tablefolkReflex.log().filter(l => l.id === id && l.sure < .7).slice(-3).map(l => `${l.key} ${l.sure}`) }; }, id);
  console.log('    ', id, JSON.stringify(r)); ok(`${id} acted while the chat model wrote`, r.first != null && r.first < 3000 || r.unsure.length > 0, r.first + ' ms');
}
console.log(JSON.stringify(await ev(() => tablefolkReflex.stats()))); if (arg('log')) fs.writeFileSync(arg('log'), JSON.stringify(await ev(() => tablefolkReflex.log()), null, 1));
console.log(fails ? `${fails} FAILED` : 'all passed'); await p.close(); process.exit(fails ? 1 : 0);
