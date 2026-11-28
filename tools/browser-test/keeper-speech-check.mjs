// keeper-speech-check.mjs: the Keeper's creatures above rails with a real model (the default Gemma 4 E2B, or ?model=
// --model=<key>): complaints in their own words and a pay-day council; prints every line with who said it (model or
// code), the stance code read from it (stanceOf) and the one its mood gives (R.stance), so a reader can check that the
// stance matches the words. Never approves a model download (stops if the page asks). Run on the origin the model is
// cached for (:8000 on the maintainer's machine).
//   HEADLESS=1 ./launch-chrome.sh "about:blank"; node keeper-speech-check.mjs [--base=http://localhost:8000] [--councils=2]
import { chromium } from 'playwright-core';
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const BASE = arg('base', 'http://localhost:8000'), MODEL = arg('model', ''), COUNCILS = +arg('councils', 2);
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const page = b.contexts()[0].pages()[0] || await b.contexts()[0].newPage();
const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
const ev = (fn, a) => page.evaluate(fn, a);
await page.goto(`${BASE}/app/?norender=1&intro=0&pace=busy&autonomy=${arg('autonomy', 'guided')}${MODEL ? '&model=' + MODEL : ''}&t=${Date.now()}&scenario=/scenarios/keeper-lair.json`);
await page.waitForFunction(() => window.tablefolkScenario?.active && window.tablefolkKeeper && state.characters?.length >= 3, null, { timeout: 90000 });
// the brain: ready, or a download question (then stop)
const t0 = Date.now(); let ready = false;
while (Date.now() - t0 < 240000) {
  const st = await ev(() => ({ ready: !!window.tablefolk?.brainReady?.(), ask: !!document.getElementById('approveModelDownload') && document.getElementById('approveModelDownload').offsetParent !== null, info: window.tablefolkBrainInfo?.() }));
  if (st.ask) { console.log('the page asks to download the model: not cached here; stopping (no download approved)'); await b.close(); process.exit(2); }
  if (st.ready) { ready = true; console.log('brain ready:', JSON.stringify(st.info).slice(0, 160), `(${Math.round((Date.now() - t0) / 1000)} s)`); break; }
  await page.waitForTimeout(2000);
}
if (!ready) { console.log('the brain did not load in 4 minutes'); await b.close(); process.exit(3); }
await ev(() => { window.__says = []; addEventListener('tablefolk-say', e => __says.push({ who: e.detail.agentId, text: e.detail.text, at: Date.now() })); });
const ROOMS = { treasury: [-8, -5, -4, -2], lair: [-13, -9, -7, -2], hatchery: [-8, -5, -7, -5], training: [-13, -11, -1, 1], library: [-10, -8, -1, 1], workshop: [-7, -5, -1, 1] };
await ev(R0 => { const c = (x0, x1, z0, z1) => { const o = []; for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) o.push({ x, z }); return o; }; for (const [k, r] of Object.entries(R0)) tablefolkKeeper.makeRoom(k, c(...r), { quiet: true }); tablefolkResources.set('gold', 20); }, ROOMS);
for (const k of ['goblin', 'orc', 'warlock', 'dwarf', 'kobold']) await ev(async k => (await tablefolkKeeper.arrive(k))?.id, k);
console.log('creatures:', await ev(() => tablefolkKeeper.rules.list().map(c => `${c.id} (${c.kind}) above rails: ${tablefolkAgency.level(state.characters.find(g => g.id === c.id))}`).join(', ')));

// complaints: each grievance in turn (wages missed, an empty hatchery, slaps), at happiness 40
console.log('\n== complaints ==');
const grievances = [['goblin', 'hungry with nothing in the hatchery'], ['orc', 'slapped'], ['warlock', 'no bed to sleep in'], ['dwarf', 'slapped'], ['kobold', 'hungry with nothing in the hatchery']];
for (const [kind, why] of grievances) {
  const r = await ev(async ({ kind, why }) => { const R = tablefolkKeeper.rules, c = R.list().find(x => x.kind === kind), g = state.characters.find(x => x.id === c.id); c.happy = 40; R.adjust(c.id, -1, why); const n = __says.length, t = performance.now(); await tablefolkKeeper.grumble(g); const s = __says.slice(n).find(x => x.who === c.id); return { id: c.id, why, text: s?.text || '(nothing)', ms: Math.round(performance.now() - t) }; }, { kind, why });
  console.log(`${r.id} [${r.why}] (${r.ms} ms): ${r.text}`);
}

// councils: a pay day missed; happiness spread so the moods differ (wait / strike / leave by mood)
for (let n = 1; n <= COUNCILS; n++) {
  console.log(`\n== council ${n} ==`);
  await ev(n => { const R = tablefolkKeeper.rules, moods = n % 2 ? [60, 45, 30, 20, 40] : [50, 35, 25, 15, 55]; R.list().forEach((c, i) => { c.happy = moods[i % moods.length] + 25; c.loyal = i === 3 ? 30 : 50; c.leaving = false; c.strikeUntil = 0; }); }, n);
  await ev(() => tablefolkKeeper.payday());
  await page.waitForTimeout(1500);
  await ev(() => { const d = tablefolkDemands.list().slice(-1)[0]; d.by = tablefolkJobs.gm() - 1; });
  const tc = Date.now();
  await page.waitForFunction(n0 => { const c = tablefolkKeeper.lastCouncil(); return c && c.at > (window.__lastCouncilAt ?? -1); }, null, { timeout: 240000, polling: 1000 }).catch(() => {});
  const c = await ev(() => { const c = tablefolkKeeper.lastCouncil(); if (!c) return null; window.__lastCouncilAt = c.at; return { speeches: c.speeches.map(s => ({ ...s, read: tablefolkKeeper.stanceOf?.(s.text) ?? null, mood: tablefolkKeeper.rules.stance(s.who), happy: Math.round(tablefolkKeeper.rules.happy(s.who)) })), outcome: c.outcome }; });
  if (!c) { console.log('no council'); continue; }
  for (const s of c.speeches) console.log(`${s.who} (${s.by}, happiness ${s.happy}, by mood: ${s.mood}) -> ${s.stance}${s.read !== undefined && s.by === 'model' ? ` [read: ${s.read ?? 'nothing'}]` : ''}: ${s.text}`);
  console.log(`=> ${c.outcome.outcome} ${JSON.stringify(c.outcome.votes)} (${Math.round((Date.now() - tc) / 1000)} s)`);
}
if (errs.length) console.log('page errors:', errs.slice(0, 3).join(' / '));
await b.close().catch(() => {});
