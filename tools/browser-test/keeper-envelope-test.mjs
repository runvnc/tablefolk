// keeper-envelope-test.mjs: pay day's envelopes in the game (packages/keeper/keeper-envelope.js), played with the mouse and the keyboard.
//   OUT=<folder> CDP_PORT=9231 QA_BASE=http://localhost:8000 node tools/browser-test/keeper-envelope-test.mjs [--brain]
// No model: the usual with one click; the card, a note, less gold, more gold; the pay button takes what is in the envelopes; the lines said; a
// reload; the card goes when heroes come. --brain: Qwen 4 on OpenRouter answers (OPENROUTER_API_KEY in the environment; it is set in the page only).
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { CAPTURE, mirror } from '../qa/lib.mjs';
const BASE = process.env.QA_BASE || 'http://localhost:8000', OUT = process.env.OUT || '/tmp', brain = process.argv.includes('--brain'); fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9231)), p = await b.contexts()[0].newPage(), errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 200)));
let fails = 0; const ok = (n, c, i = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, i === '' ? '' : '- ' + JSON.stringify(i).slice(0, 500)); }, ev = (f, a) => p.evaluate(f, a), shot = n => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 85 });
await p.setViewportSize({ width: 1280, height: 720 }); await p.addInitScript(CAPTURE); await p.addInitScript(() => { try { localStorage.setItem('tablefolkTtsEnabled', '0'); } catch {} });
await p.goto(`${BASE}/app/?model=none&intro=0&fresh=1&scenario=/scenarios/keeper-lair.json`);
const ready = () => p.waitForFunction(() => window.tablefolkScenario?.active && state.characters?.length >= 3 && window.tablefolkKeeper && !document.documentElement.classList.contains('world-loading'), null, { timeout: 90000 }); await ready(); await p.waitForTimeout(2000); await mirror(p).catch(() => {});
await p.locator('button', { hasText: /^\s*(start|begin)\s*$/i }).locator('visible=true').first().click({ timeout: 3000 }).catch(() => {});
const setup = () => ev(async () => {
  window.__says = []; addEventListener('tablefolk-say', e => __says.push(e.detail.agentId + ': ' + e.detail.text)); const c = (x0, x1, z0, z1) => { const o = []; for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) o.push({ x, z }); return o; }, K = tablefolkKeeper;
  for (const [k, r] of Object.entries({ treasury: [-8, -5, -4, -2], lair: [-13, -9, -7, -2], hatchery: [-8, -5, -7, -5] })) K.makeRoom(k, c(...r), { quiet: true });
  for (const k of ['goblin', 'orc', 'gnoll', 'warlock']) await K.arrive(k); K.deposit(200); return K.rules.list().map(c => ({ id: c.id, kind: c.kind, wage: K.rules.wageOf(c.id) }));
});
const staff = await setup(); ok('four on the staff', staff.length === 4, staff); const [A, B, C, D] = staff.map(s => s.id), gold = () => ev(() => tablefolkResources.get('gold')), happy = () => ev(() => Object.fromEntries(tablefolkKeeper.rules.list().map(c => [c.id, Math.round(c.happy)])));
const btn = re => p.locator('#kStrip button', { hasText: re }), row = id => p.locator(`#kPay .r[data-id="${id}"]`), name = id => id[0].toUpperCase() + id.slice(1);
if (brain) { await ev(() => { window.tablefolkAgency.acting = () => 'strong'; window.tablefolk.brainReady = () => true; }); await ev(async ({ key }) => {   // (the game's own way to a model, answered by OpenRouter)
  const create = async o => { const r = await fetch('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ model: 'qwen/qwen4-35b-a3b', messages: o.messages, max_tokens: o.max_tokens, temperature: o.temperature, reasoning: { enabled: false } }) }); return r.json(); };
  window.tablefolkLLM = { chat: { completions: { create } } }; const i = window.tablefolkBrainInfo; window.tablefolkBrainInfo = () => ({ ...(i?.() || {}), engine: 'endpoint' }); tablefolkScenario.active.scn.brain = undefined; }, { key: process.env.OPENROUTER_API_KEY }); }

if (!brain) {   // ---- the usual, one click
  await ev(() => tablefolkKeeper.payday()); await p.waitForTimeout(1200); const g0 = await gold(), owed = staff.reduce((a, s) => a + s.wage, 0); await btn(/Pay day: pay/).click(); await p.waitForTimeout(600);
  ok('the usual: one click, every wage', g0 - await gold() === owed && !(await ev(() => !!tablefolkKeeper.rules.pending())), [g0, await gold(), owed]); ok('...and nobody reads anything out', !(await ev(() => __says.some(s => /envelope|note/i.test(s))))); }
await ev(([a, b]) => { const R = tablefolkKeeper.rules; for (const c of R.list()) c.happy = 40; R.deed(a, 'struck', { whom: 'Sir Basil' }); R.deed(b, 'fought'); R.deed(b, 'train'); }, [A, B]);
await ev(() => tablefolkKeeper.payday()); await p.waitForTimeout(1200); await btn(/Envelopes/).click(); await p.waitForTimeout(500); ok('the card has a row for each', await p.locator('#kPay .r').count() === 4); ok('...with what they did', /struck down Sir Basil/.test(await row(A).innerText()), await row(A).innerText()); await shot('1-card');
await row(A).locator('input').click(); await p.keyboard.type('You beat Basil on your own. I saw it.', { delay: 15 }); await row(B).locator('input').click(); await p.keyboard.type('Thank you for beating Sir Basil!', { delay: 15 });
for (let i = 0; i < 2; i++) await row(A).locator('.dn').click(); for (let i = 0; i < 5; i++) await row(C).locator('.up').click(); await p.waitForTimeout(300); await shot('2-written');
const by0 = await ev(() => tablefolkKeeper.rules.pending().by), sum = staff.reduce((a, s) => a + s.wage, 0) + 3; ok('the sum is right on both buttons', new RegExp(`\\b${sum} gold`).test(await p.locator('#kPay .ok').innerText()) && new RegExp(`pay ${sum} gold`).test(await btn(/Pay day/).innerText()), [await p.locator('#kPay .ok').innerText(), await btn(/Pay day/).innerText()]);
await p.locator('#kPay .x').click(); await btn(/Envelopes/).click(); await p.waitForTimeout(200); ok('closed and opened again, the notes are still there', await row(A).locator('input').inputValue() === 'You beat Basil on your own. I saw it.');
await p.locator('#kPay .x').click(); const g1 = await gold(), h1 = await happy(); await btn(/Pay day/).click(); await p.waitForTimeout(500); ok('the pay button beside a closed card takes what is in the envelopes', g1 - await gold() === sum, [g1, await gold(), sum]);
await ev(() => { __says.length = 0; }); await p.waitForTimeout(brain ? 2500 : 900); await shot('3-first'); await p.waitForTimeout(6000); await shot('4-next'); for (let i = 0; i < 20 && !(await ev(() => tablefolkKeeper.envelopes.stats().compared)); i++) await p.waitForTimeout(1000); await p.waitForTimeout(2500); await shot('5-compared'); await p.waitForTimeout(9000);
const h2 = await happy(), st = await ev(() => tablefolkKeeper.envelopes.stats()); console.log((await ev(() => __says)).join('\n')); console.log('happiness', JSON.stringify(h1), '->', JSON.stringify(h2), JSON.stringify(st));
ok('they were read, and compared', st.handed === 1 && st.notes === 2 && (brain ? st.model === 3 && st.compared === 'model' : st.code === 3 && st.compared === 'code'), st); if (!brain) ok('a true word made up for half the wage; the wrong thanks did not please', h2[A] - h1[A] > h2[B] - h1[B] + 8, [h2[A] - h1[A], h2[B] - h1[B]]);
ok('they remember it when talked to', /note from the boss/.test(await ev(id => tablefolkKeeper.envelopes.known(tablefolkKeeper.rules.get(id)), A)), await ev(id => tablefolkKeeper.envelopes.known(tablefolkKeeper.rules.get(id)), A));
if (!brain) { await ev(() => tablefolkKeeper.payday()); await p.waitForTimeout(1200); await btn(/Envelopes/).click(); await p.waitForTimeout(300); await ev(() => tablefolkThreats.now('heroes')); let gone = false; for (let i = 0; i < 12 && !gone; i++) { await p.waitForTimeout(1000); gone = !(await p.locator('#kPay').count()); } ok('the card goes when the heroes come', gone); await shot('6-raid'); }
ok('no page errors', !errs.length, errs); await p.close(); console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
