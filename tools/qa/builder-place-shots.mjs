// builder-place-shots.mjs: the world builder puts every character on the map while building
// (map-editor.js placeEveryone, 2026-12-21), seen in a real browser, then Play: do they stand
// where the builder put them?   CDP_PORT=9231 node tools/qa/builder-place-shots.mjs [--out=dir]
// Worlds: a village frozen to fixed positions (the builder's form after a map edit) with four
// characters added the way the world agent adds them ("in" a place, or no position), and a grid
// world with characters past its digits. For each: the builder's map (screenshot), its note
// about characters with no square, the "at" written, then the game (screenshot) and each
// character's square there.
import fs from 'node:fs';
import path from 'node:path';
import { connect, BASE, ROOT, arg, sleep, CAPTURE, mirror } from './lib.mjs';
const G = globalThis;
G.window = G; G.addEventListener = () => {}; G.fetch = async () => ({ ok: false, json: async () => ({}) }); G.localStorage = { getItem: () => null };
await import('../../app/procgen.js'); await import('../../app/map-editor.js');
const ME = G.tfMapEditor, clone = o => JSON.parse(JSON.stringify(o));
delete G.fetch;   // playwright's own

const OUT = path.resolve(arg('out', path.join(ROOT, 'tools/qa/work/builder-place')));
fs.mkdirSync(OUT, { recursive: true });
const village = { title: 'Placing test: a frozen village', generate: { kind: 'village', seed: 7 }, allowed: ['say', 'walk', 'face'],
  agents: [{ id: 'mira', model: 'villager_woman', personality: 'an innkeeper', in: 'tavern' }, { id: 'tom', model: 'farmer', personality: 'a farmer' }] };
const frozen = ME.writeBack(clone(village), ME.layout(village));
const house = 'house';   // a walk-in house of the village (it is no place in "places")
frozen.agents.push({ id: 'bram', model: 'dwarf', personality: 'a regular at the tavern', in: 'tavern' }, { id: 'nell', model: 'peasant_woman', personality: 'lives here', in: house },
  { id: 'odo', model: 'guard', personality: 'a guard' }, { id: 'pip', model: 'dog', personality: 'a dog' });
const grid = { title: 'Placing test: a grid room', grid: ['#############', '#...........#', '#..1....h...#', '#.....~~....#', '#.....~~....#', '#...........#', '#.....+.....#', '#...........#', '######+######'],
  allowed: ['say', 'walk', 'face'], agents: ['a1', 'a2', 'a3', 'a4'].map((id, i) => ({ id, model: ['wizard', 'elf', 'dwarf', 'merchant'][i], personality: 'x' })) };

const { page, close } = await connect({ width: 1400, height: 900 });
await page.addInitScript(CAPTURE);   // headless WebGPU pictures are blank without the mirror (lib.mjs)
for (const s of [frozen, grid]) s.view = 'overview';
// a character "in" a place the map has not got: no square, and the note over its chip says why
const missing = clone(frozen); missing.title = 'Placing test: a place the map has not got'; missing.agents.push({ id: 'keeper', model: 'wizard', personality: 'x', in: 'lighthouse' });
const report = [];
try {
  for (const [name, scn] of [['village', frozen], ['grid', grid], ['missing', missing]]) {
    const before = Object.fromEntries(scn.agents.map(a => [a.id, a.at || null]));
    await page.goto(`${BASE}/builder/?t=${Date.now()}`);
    await page.waitForFunction(() => window.tfBuilder && window.tfMapEditor, null, { timeout: 30000 });
    await page.evaluate(s => window.tfBuilder.show({ scenario: s, model: 'test', ms: 0 }, { opened: true }), scn);
    await page.waitForFunction(() => window.tfBuilder.editor?.layout, null, { timeout: 15000 });
    await sleep(2500);   // tiles
    const st = await page.evaluate(() => {
      const s = window.tfBuilder.scenario, L = window.tfBuilder.editor.layout;
      return { agents: s.agents.map(a => ({ id: a.id, at: a.at || null, in: a.in || null, facing: a.facing || null })), player: s.player?.at || null,
        drawn: L.agents.map(a => ({ id: a.id, at: a.at || null })), unplaced: L.unplaced, note: document.querySelector('.tfme-note')?.textContent || '' };
    });
    const ed = await page.$('#mapEditor'); await ed.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.tfBuilder.editor.fit());
    await sleep(800);
    const shot1 = path.join(OUT, name + '-builder.png'); await ed.screenshot({ path: shot1 });
    if (name === 'missing') { report.push({ name, unplaced: st.unplaced, note: st.note, shots: [shot1] }); console.log(`\n== ${name}: unplaced ${JSON.stringify(st.unplaced)} note "${st.note}"`); continue; }
    // Play: the game opened on the builder's world
    const code = await page.evaluate(() => window.tfBuilder.encode(window.tfBuilder.scenario));
    await page.goto(`${BASE}/app/?t=${Date.now()}&fresh=1&intro=0&model=none&play=1#s=${code}`);
    await page.waitForFunction(() => window.tablefolkScenario?.active && window.tablefolk?.ready && !document.documentElement.classList.contains('world-loading'), null, { timeout: 120000 });
    await page.waitForFunction(() => window.tablefolkLiveVRAM, null, { timeout: 40000 }).catch(() => {});
    await sleep(1500); await mirror(page); await sleep(5000);
    const game = await page.evaluate(() => ({ agents: window.tablefolk.getAgents().map(g => { const p = g.logicalPos || g.root.position; return { id: g.id, at: [Math.round(p.x), Math.round(p.z)] }; }),
      player: (() => { const av = window.tablefolk.getPlayerAvatar?.(), p = av && (av.logicalPos || av.root.position); return p ? [Math.round(p.x), Math.round(p.z)] : null; })() }));
    const shot2 = path.join(OUT, name + '-game.png'); await page.screenshot({ path: shot2 });
    const rows = st.agents.map(a => { const g = game.agents.find(x => x.id === a.id), d = st.drawn.find(x => x.id === a.id);
      return { id: a.id, before: before[a.id], builder: a.at || d?.at, in: a.in, facing: a.facing, game: g?.at || null, same: !!g && JSON.stringify(g.at) === JSON.stringify(a.at || d?.at) }; });
    report.push({ name, unplaced: st.unplaced, note: st.note, rows, player: { builder: st.player, game: game.player }, shots: [shot1, shot2] });
    console.log(`\n== ${name}: unplaced ${JSON.stringify(st.unplaced)} note "${st.note}"`);
    for (const r of rows) console.log(`  ${r.id.padEnd(6)} before ${JSON.stringify(r.before)} builder ${JSON.stringify(r.builder)}${r.in ? ' in ' + r.in : ''} ${r.facing || ''}  game ${JSON.stringify(r.game)}  ${r.same ? 'same' : 'DIFFERENT'}`);
    console.log(`  player builder ${JSON.stringify(st.player)} game ${JSON.stringify(game.player)}`);
  }
} finally {
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  await close();
}
