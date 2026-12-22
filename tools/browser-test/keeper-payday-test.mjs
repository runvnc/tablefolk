// keeper-payday-test.mjs: the count to pay day goes on after a reload (each reload began it anew: a player with three restarts had the first one after 42 minutes, 2026-12-22)
//   CDP_PORT=9222 QA_BASE=http://localhost:8001 node tools/browser-test/keeper-payday-test.mjs
import { chromium } from 'playwright-core';
const BASE = process.env.QA_BASE || 'http://localhost:8001', b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9222)), p = await b.contexts()[0].newPage(); p.setDefaultTimeout(8000);
let fails = 0; const ok = (n, c, i = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, JSON.stringify(i)); }, ev = (f, a) => p.evaluate(f, a), url = f => `${BASE}/app/?model=none&intro=0${f}&scenario=/scenarios/keeper-lair.json`;
const ready = async () => { await p.waitForFunction(() => window.tablefolkScenario?.active && window.tablefolkKeeper && state.characters?.length >= 3 && state.clock && !document.documentElement.classList.contains('world-loading'), null, { timeout: 45000 }); await p.waitForTimeout(2500); };
const look = () => ev(() => { const k = tablefolkKeeper.payCount(); return { now: Math.floor(tablefolkJobs.gm() / 60), next: k.next / 60, start: k.start, pending: !!tablefolkKeeper.rules.pending(), staff: tablefolkKeeper.rules.list().length }; });
const to = h => ev(h => { const t = tablefolkJobs.gm(); tablefolkClock.advance(h * 60 + 1 - t); }, h);
await p.addInitScript(() => localStorage.setItem('tablefolkTtsEnabled', '0')); await p.goto(url('&fresh=1')); await ready();
await ev(async () => { await tablefolkKeeper.arrive('goblin'); });   // (nothing handed back: a character is a whole scene)
 const a = await look(); ok('pay day is 16 hours from the start', a.next - a.start === 16, a);
await to(a.start + 6); const c = await look(); ok('6 hours on, the same pay day', c.next === a.next, c); await ev(() => { tablefolkKeeper.saveNow(); }); await p.waitForTimeout(700);
await p.goto(url('')); await ready(); await to(c.now + 1); const d = await look(); ok('after a reload: still the same pay day', d.next === a.next && d.staff === c.staff, d);
await to(a.next - 1); ok('not before its hour', !(await look()).pending); await to(a.next); await p.waitForTimeout(500); const e = await look(); ok('it comes at its hour', e.pending, e);
console.log(fails ? `${fails} FAILED` : 'all passed'); await p.close(); process.exit(fails ? 1 : 0);
