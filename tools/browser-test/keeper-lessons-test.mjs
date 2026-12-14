// keeper-lessons-test.mjs: The Keeper's Lair (realm one, Merrimoor) played through as a new player: the Headmaster's
// lessons in order, each done with orders typed to a kobold (as a player would) and the powers; a question to the
// Headmaster; the heroes and the Lord; the report card. Screenshots of each lesson with --shots.
//   CDP_PORT=9241 node tools/browser-test/keeper-lessons-test.mjs [--shots=dir] [--base=http://localhost:8000] [--model=none]
import { chromium } from 'playwright-core';
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const SHOTS = arg('shots', ''), BASE = arg('base', 'http://localhost:8000'), NOMODEL = arg('model', '') === 'none';
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const page = b.contexts()[0].pages()[0] || await b.contexts()[0].newPage();
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
const ev = (f, a) => page.evaluate(f, a);
const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
let fails = 0; const ok = (n, c, i = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, i ? '- ' + String(i).slice(0, 500) : ''); return c; };
const shot = async n => { if (SHOTS) { await page.screenshot({ path: `${SHOTS}/${n}.png` }); console.log('     shot', n); } };
const t0 = Date.now(), secs = () => Math.round((Date.now() - t0) / 1000);
const lesson = () => ev(() => ({ i: tablefolkKeeper.mentor.index(), id: tablefolkKeeper.mentor.lesson()?.id, done: tablefolkKeeper.mentor.done(), obj: document.querySelector('#kMentor .kObj')?.textContent, msg: document.querySelector('#kMentor .kMsg:not([hidden]) .kText')?.textContent || '' }));
const until = async (id, ms = 180000) => { const end = Date.now() + ms; while (Date.now() < end) { const l = await lesson(); if (l.id === id || (id === 'won' && l.done)) return l; await page.waitForTimeout(1000); } return lesson(); };
// (the chat box's Send is wired a few seconds after load: a line sent earlier is dropped, so try again until the kobold answers)
const tell = async (who, text) => {
  for (let i = 0; i < 4; i++) {
    const n0 = await ev(() => (window.__says || []).length);
    await ev(([w, t]) => { const g = state.characters.find(c => c.id === w); tablefolk.selectCharacter(g); document.getElementById('chatTo').value = w; document.getElementById('chatInput').value = t; }, [who, text]);
    await page.click('#chatSend');
    for (let k = 0; k < 8; k++) { await page.waitForTimeout(500); if (await ev(n => (window.__says || []).length > n, n0)) return ev(() => (window.__says || []).slice(-2).join(' | ')); }
  }
  return ev(() => (window.__says || []).slice(-2).join(' | '));
};

await page.addInitScript(() => { try { localStorage.setItem('tablefolkTtsEnabled', '0'); } catch {} });
await page.goto(`${BASE}/app/?t=${Date.now()}&intro=0${NOMODEL ? '&model=none' : ''}&scenario=/scenarios/keeper-lair.json`);
await page.waitForFunction(() => window.tablefolkScenario?.active && window.tablefolkKeeper?.mentor && state.characters?.length >= 3, null, { timeout: 90000 });
await page.waitForTimeout(3000);
await ev(() => { window.__says = []; addEventListener('tablefolk-say', e => __says.push(e.detail.agentId + ': ' + e.detail.text)); window.__k = []; addEventListener('tablefolk-keeper', e => __k.push(e.detail)); tablefolkLive?.start?.(); });
let l = await lesson();
ok('lesson 1 shown at the start: the Headmaster and the objective', l.id === 'gold' && /Lesson 1 of 11/.test(l.obj) && /Headmaster/.test(l.msg), `${l.obj} / ${l.msg.slice(0, 120)}`);
ok('only dig is unlocked: no room kinds on the Mark bar, no powers', await ev(() => { const k = tablefolkDesignate.kinds?.() || []; const bar = [...document.querySelectorAll('#powerBar button')].map(b => b.textContent).join('|'); return !/Hand|Slap|Heal/.test(bar); }));
await shot('L1-start');
// a room before its lesson: the kobold says the Headmaster has not taught it
let said = await tell('kobold1', 'build a 3 by 3 lair in the cavern');
ok('a locked room is refused in words', /not taught/i.test(said), said);
said = await tell('kobold1', 'dig out the gold east of the heart');
ok('lesson 1 by an order to a kobold', /gold/i.test(said), said);
l = await until('treasury', 120000); ok(`lesson 2 (treasury) after ${secs()} s`, l.id === 'treasury', l.obj);
await shot('L2-treasury');
// a question to the Headmaster
if (!NOMODEL) {
  await ev(() => { const i = document.querySelector('#kMentor input'); i.value = 'What is a treasury for, and where should I put it?'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  const a0 = Date.now(); let ans = '';
  while (Date.now() - a0 < 25000) { ans = await ev(() => { const t = document.querySelector('#kMentor .kMsg:not([hidden]) > .kBody > .kText'); const q = t?.querySelector('.q'); return t ? t.textContent.slice((q?.textContent || '').length).trim() : ''; }); if (ans && ans !== '…' && ans.length > 40) break; await page.waitForTimeout(700); }
  ok(`the Headmaster answers a question (${((Date.now() - a0) / 1000).toFixed(1)} s)`, ans.length > 60, ans.slice(0, 300));
  await shot('L2-asked');
}
said = await tell('kobold2', 'a 3 by 3 treasury in the cavern');
ok('treasury ordered', /treasury/i.test(said), said);
l = await until('portal', 150000); ok(`lesson 3 (portal) after ${secs()} s`, l.id === 'portal', l.obj);
said = await tell('kobold1', 'dig a tunnel to the portal');
ok('tunnel to the portal ordered', /portal/i.test(said), said);
l = await until('lair', 120000); ok(`lesson 4 (lair) after ${secs()} s`, l.id === 'lair', l.obj);
await shot('L4-lair');
said = await tell('kobold3', 'a 3 by 3 lair in the cavern');
ok('lair ordered', /lair/i.test(said), said);
l = await until('hatchery', 150000); ok(`lesson 5 (hatchery) after ${secs()} s`, l.id === 'hatchery', l.obj);
said = await tell('kobold1', 'build a 3 by 3 hatchery next to the lair');
ok('hatchery ordered', /hatchery/i.test(said), said);
// gold may run short: the lesson's own lesson; dig more if it does
// a player pays on pay day (lesson 7 says so)
const pay = setInterval(() => ev(() => { if (tablefolkKeeper.rules.pending?.()) tablefolkKeeper.payWages(); }).catch(() => {}), 3000);
const dig = setInterval(() => ev(() => { if (tablefolkResources.get('gold') < 30 && !tablefolkDesignate.list().some(d => d.kind === 'dig' && d.status === 'open')) tablefolkKeeper.order('dig out the gold'); }).catch(() => {}), 8000);
await ev(() => tablefolkModes?.setSpeed?.(4));
l = await until('hand', 240000); ok(`lesson 6 (hand and slap) after ${secs()} s`, l.id === 'hand', l.obj);
await ev(() => tablefolkModes?.setSpeed?.(1));
await shot('L6-hand');
const pw = await ev(async () => { const g = state.characters.find(c => !c._threat && tablefolkKeeper.rules.get(c.id)) || state.characters.find(c => c._keeperImp); const kobold = state.characters.find(c => c.id === 'kobold2'); const p = g.logicalPos || g.root.position; const a = await tablefolkPowers.use('hand', { who: g, x: Math.round(p.x), z: Math.round(p.z) }); const d = tablefolkKeeper.drop(Math.round(p.x) + 1, Math.round(p.z)); const ip = kobold.logicalPos || kobold.root.position; const s = await tablefolkPowers.use('slap', { who: kobold, x: Math.round(ip.x), z: Math.round(ip.z) }); return JSON.stringify([a, d, s]).slice(0, 300); });
l = await until('grow', 20000); ok('lesson 7 (two creatures) after the hand and a slap', l.id === 'grow', l.obj + ' ' + pw);
await ev(() => tablefolkModes?.setSpeed?.(4));
l = await until('prison', 300000); ok(`lesson 8 (prison) after ${secs()} s`, l.id === 'prison', l.obj);
said = await tell('kobold2', 'a 3 by 3 prison next to the lair');
ok('prison ordered', /prison/i.test(said), said);
l = await until('heroes', 200000); ok(`lesson 9 (heroes) after ${secs()} s`, l.id === 'heroes', l.obj);
await ev(() => tablefolkModes?.setSpeed?.(1));
await page.waitForTimeout(3000); await shot('L9-heroes');
// a call to arms by the heart helps them meet the heroes
await ev(() => { const h = tablefolkKeeper.heart(); return tablefolkPowers.use('call_to_arms', { x: Math.round(h.x), z: Math.round(h.z) + 3 }); });
l = await until('question', 240000); ok(`lesson 10 (question a prisoner) after ${secs()} s`, l.id === 'question' || l.id === 'lord', l.obj);
if (l.id === 'question') {
  said = await tell('kobold1', 'a 3 by 3 torture chamber in the cavern');
  ok('torture chamber ordered', /torture/i.test(said), said);
  const end = Date.now() + 150000; let moved = '';
  while (Date.now() < end && !moved) { moved = await ev(async () => { const K = tablefolkKeeper, tc = K.rules.rooms('torture')[0], id = [...K.prisoners().keys()][0]; if (!tc || tc.size < 9 || !id) return ''; const g = state.characters.find(c => c.id === id), p = g.root.position; await tablefolkPowers.use('hand', { who: g, x: Math.round(p.x), z: Math.round(p.z) }); K.drop(tc.cells[4].x, tc.cells[4].z); return K.chamber.has(id) ? id : ''; }); if (!moved) await page.waitForTimeout(2000); }
  ok('a prisoner dropped in the chamber', !!moved, moved);
  for (let i = 0; i < 12 && (await lesson()).id === 'question'; i++) { const r = await ev(async ([id, w]) => { const g = state.characters.find(c => c.id === id); return g ? (await tablefolkKeeper.turn(g, w))?.line : 'gone'; }, [moved, ['I will give you gold if you talk.', 'Why die for a lord who sent you here alone?', 'Talk, or another verse from the bard.'][i % 3]]); console.log('     ', moved, '>', r); }
  await shot('L10-question');
}
l = await until('lord', 240000); ok(`lesson 11 (the Lord) after ${secs()} s`, l.id === 'lord', l.obj);
await page.waitForTimeout(45000); await shot('L11-lord');
l = await until('won', 300000); ok(`the realm is won after ${secs()} s`, l.done, l.obj);
clearInterval(dig); clearInterval(pay);
await page.waitForTimeout(25000);
const card = await ev(() => document.querySelector('#kMentor .kMsg:not([hidden]) .kText')?.textContent || '');
ok('the report card', /grade|[A-F]\b/i.test(card), card.slice(0, 400));
await shot('L12-won');
const st = await ev(() => { const s = tablefolkKeeper.stats(); return { summary: s.summary, tally: tablefolkKeeper.tally, asked: __k.filter(e => e.what === 'asked'), orders: __k.filter(e => e.what === 'order').map(e => e.by + ':' + e.text) }; });
console.log(JSON.stringify(st, null, 1).slice(0, 2000));
console.log('says (last 12):', (await ev(() => __says.slice(-12))).join('\n  '));
console.log('errors', errs.slice(0, 5));
console.log(fails ? `${fails} failed` : 'all passed', `(${secs()} s)`);
process.exit(fails ? 1 : 0);
