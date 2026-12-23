// keeper-raid-test.mjs: hero raids on a built Keeper dungeon, in the game with no model (?art=1&model=none), to
// measure the raid's balance (tools/keeper-raid-sim.mjs is the same question with no game). Each trial loads
// scenarios/keeper-lair.json, makes every room at once, brings a scripted set of creatures (levels as given), sets
// the kobolds digging, lets everyone go about their work, then the heroes come (tablefolkThreats.now) and everyone's
// turns run (as keeper-test.mjs drives them) until the raid is over. Prints per trial: the party, heroes struck down
// and fled, creatures and kobolds left, the heart; then the totals.
//   HEADLESS=1 ./launch-chrome.sh "about:blank"; node keeper-raid-test.mjs [--base=http://localhost:8007] [--n=3]
//     [--build=reasonable|well|starting] [--day=1] [--rally=0|1] [--shots=dir]
//     [--quick=1: the staff act by a decision model at localhost:9931 (app/reflex.js); its own page, so that runs with and without can go side by side]
import { chromium } from 'playwright-core';
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const BASE = arg('base', 'http://localhost:8000'), N = +arg('n', 3), BUILD = arg('build', 'reasonable'), DAY = +arg('day', 1), RALLY = arg('rally', '0') === '1', SHOTS = arg('shots', '');
const BUILDS = {
  starting: [['goblin', 1], ['goblin', 1]],
  reasonable: [['goblin', 1], ['orc', 1], ['warlock', 1], ['dwarf', 1], ['gnoll', 1]],
  well: [['goblin', 2], ['goblin', 1], ['orc', 2], ['orc', 1], ['warlock', 1], ['dwarf', 1], ['gnoll', 1]],
};
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const QUICK = arg('quick', null); const page = QUICK != null ? await (await b.newContext()).newPage() : b.contexts()[0].pages()[0] || await b.contexts()[0].newPage();
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
const ev = (fn, a) => page.evaluate(fn, a);
const drive = (cond, secs) => ev(async ({ cond, secs }) => {
  const f = new Function('return (' + cond + ')'), end = performance.now() + secs * 1000, sleep = ms => new Promise(r => setTimeout(r, ms));
  const next = new Map(); window.__driving = true;
  try {
    while (performance.now() < end) {
      if (f()) return true;
      const due = state.characters.filter(c => !c.defeated && (next.get(c) || 0) <= performance.now());
      await Promise.all(due.map(async c => { next.set(c, performance.now() + 60000); let r = null; try { r = await tablefolkLive.turnOf(c); } catch (e) { console.warn('turn', c.id, e); } next.set(c, performance.now() + Math.min(2200, Math.max(250, (typeof r === 'number' ? r : 1500) / 3))); }));
      await sleep(150);
    }
    return f();
  } finally { window.__driving = false; }
}, { cond, secs });
const cells = (x0, x1, z0, z1) => { const o = []; for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) o.push({ x, z }); return o; };
const ROOMS = { treasury: [-8, -5, -4, -2], lair: [-13, -9, -7, -2], hatchery: [-8, -5, -7, -5], training: [-13, -11, -1, 1], library: [-10, -8, -1, 1], workshop: [-7, -5, -1, 1], prison: [-11, -6, -9, -8] };
const all = [];
for (let t = 1; t <= N; t++) {
  await page.goto(`${BASE}/app/?art=1&model=none&intro=0&pace=busy&t=${Date.now()}&scenario=/scenarios/keeper-lair.json`);
  await page.waitForFunction(() => window.tablefolkScenario?.active && state.characters?.length >= 3 && window.tablefolkKeeper && tablefolk.runAs, null, { timeout: 90000 });
  await page.waitForTimeout(3000);
  await ev(({ ROOMS, cells }) => { const c = (x0, x1, z0, z1) => { const o = []; for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) o.push({ x, z }); return o; }; for (const [k, r] of Object.entries(ROOMS)) tablefolkKeeper.makeRoom(k, c(...r), { quiet: true }); tablefolkResources.set('gold', 500); }, { ROOMS });
  for (const [kind, level] of BUILDS[BUILD]) await ev(async ({ kind, level }) => { const g = await tablefolkKeeper.arrive(kind); const c = tablefolkKeeper.rules.get(g.id); c.level = level; c.xp = tablefolkKeeper.rules.rules.xpLevels[level - 1]; const hp = tablefolk.getBrainConfig(g.id).maxHp + 3 * (level - 1); tablefolk.setBrainConfig(g.id, { maxHp: hp, hp }); }, { kind, level });
  // the kobolds dig (the gold west of the heart, the rock by the gate's tunnel), the day, everyone about their work
  await ev(({ cells, day }) => { tablefolkDesignate.add({ kind: 'dig', cells: [{ x: 2, z: -9 }, { x: 3, z: -9 }, { x: 4, z: -9 }, { x: 3, z: -7 }, { x: 4, z: -7 }, { x: 5, z: -7 }, { x: 1, z: 3 }, { x: 1, z: 4 }, { x: -1, z: 3 }], priority: 5, by: 'test' }); if (day > 1) { const k = tablefolkJobs.kit; try { tablefolkKeeper.__day = day; } catch {} } for (const c of state.characters) { const m = tablefolkMind.mindOf(c); if (m) { m.hunger = 0; m.tired = 0; } } }, { day: DAY });
  if (QUICK != null) { const on = await ev(async q => { tablefolkReflex.use(q); if (!q) return tablefolkReflex.on; const x = await tfDeciderServer.find({ ask: true }); if (x) tfDeciderServer.connect(x); await new Promise(r => setTimeout(r, 1500)); return tablefolkReflex.on; }, QUICK === '1'); if (on !== (QUICK === '1')) throw new Error('quick decisions: ' + on); }
  await ev(() => tablefolkLive.start());
  await drive('false', 25);
  if (RALLY) await ev(() => tablefolkPowers.use('call_to_arms', { x: 0, z: -5, place: 'heart' }));
  const party = await ev(async day => { if (day > 1) tablefolkKeeper.dayOverride = day; tablefolkKeeper.scaleRaid(); tablefolkThreats.now('heroes'); await new Promise(r => setTimeout(r, 1500)); return tablefolkThreats.active().map(c => `${c.id}(${tablefolk.getBrainConfig(c.id).hp})`).join(' '); }, DAY);
  await ev(() => { const C = tablefolkCombat, a0 = C.__a0 || C.attack; C.__a0 = a0; window.__blows = { hero: 0, ours: 0, far: 0, hit: 0 }; C.attack = (g, t) => { const v = state.characters.find(c => c.id === t); const side = g._threat ? 'hero' : 'ours'; __blows[side]++; if (v) { const gp = Math.hypot(g.root.position.x - v.root.position.x, g.root.position.z - v.root.position.z); if (gp > C.REACH) __blows.far++; } const hp0 = v ? tablefolk.getBrainConfig(v.id).hp : 0; const r = a0(g, t); if (v && tablefolk.getBrainConfig(v.id).hp < hp0) __blows.hit++; return r; }; });
  const t0 = Date.now();
  await drive('tablefolkThreats.active().length === 0 || tablefolkKeeper.rules.heart() <= 0', 150);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/raid-${BUILD}-${t}.png` });
  const r = await ev(() => { const H = state.characters.filter(c => c._threat); return { heroes: H.length, down: H.filter(c => c.defeated).length, left: tablefolkThreats.active().length, creatures: tablefolkKeeper.rules.count(), kobolds: state.characters.filter(c => c.charModel === 'kobold' && !c.defeated).length, heart: tablefolkKeeper.rules.heart(), blows: JSON.stringify(window.__blows), doing: state.characters.filter(c => !c._threat && !c.defeated).map(c => c.id + ': ' + (c._job?.doing || '')).join('; ') }; });
  r.secs = Math.round((Date.now() - t0) / 1000); r.party = party; all.push(r);
  console.log(`trial ${t}: party ${party} | heroes down ${r.down}/${r.heroes}${r.left ? `, ${r.left} still in` : ''} | creatures ${r.creatures}/${BUILDS[BUILD].length} | kobolds ${r.kobolds}/3 | heart ${r.heart} | ${r.secs} s | blows ${r.blows}`);
  console.log('     ', r.doing.slice(0, 300)); if (QUICK === '1') { console.log('      quick', await ev(() => { const c = {}; for (const l of tablefolkReflex.log()) if (l.sure >= .7) c[l.key.split(':')[0]] = (c[l.key.split(':')[0]] || 0) + 1; return JSON.stringify({ ...c, ...tablefolkReflex.stats() }); })); if (arg('log')) (await import('node:fs')).writeFileSync(`${arg('log')}-${t}.json`, JSON.stringify(await ev(() => tablefolkReflex.log()), null, 1)); }
}
const avg = f => (all.reduce((a, r) => a + f(r), 0) / all.length).toFixed(1);
console.log(`\n${BUILD}, day ${DAY}${RALLY ? ', call to arms at the heart' : ''}: won ${all.filter(r => r.down + 0 >= 0 && r.left === 0 && r.heart > 0).length}/${all.length}; heroes down ${avg(r => r.down)}/${avg(r => r.heroes)}; creatures left ${avg(r => r.creatures)}/${BUILDS[BUILD].length}; kobolds left ${avg(r => r.kobolds)}/3; heart ${avg(r => r.heart)}`);
if (errs.length) console.log('page errors:', errs.slice(0, 3).join(' / '));
await b.close().catch(() => {});
