// The Homestead package with no language model (packages/homestead, scenarios/thornfield.json):
//   loading    forage items placed, the module's commands registered, the homestead skill granted
//   thirst     the card (thirsty, the way to water; parched from indoors with walk("x,z")),
//              drink_water at the spring fills a waterskin, the full waterskin drinks anywhere,
//              thirst rising with the clock
//   making     craft (waterskin; a snare set down as a bear_trap), brew (a healing potion at the
//              cauldron), plant (a field that starts bare and is tended; refused on stone)
//   game       an animal spawned at the edge, brought down: meat and hide to the killer
//
//   bun server/server.js 8000                       (or BASE=http://localhost:8001)
//   HEADLESS=1 ./launch-chrome.sh "http://localhost:8000/app/?art=1"
//   node homestead-test.mjs                         ok/FAIL lines; exits 1 on a failure
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:8000';
let fails = 0;
const ok = (c, what, extra = '') => { console.log((c ? 'ok   ' : 'FAIL ') + what + (extra ? '  ' + extra : '')); if (!c) fails++; };

const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const page = await b.contexts()[0].newPage();
try {
  await page.goto(`${BASE}/app/?art=1&scenario=/scenarios/thornfield.json&t=${Date.now()}`);
  for (let i = 0; i < 4; i++) {
    await page.waitForFunction(() => window.TABLEFOLK_SCENE_READY && window.tablefolkSkills?.packageCommands?.craft && window.tablefolk?.getAgents?.().length, null, { timeout: 60000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 3000));
    if (await page.evaluate(() => !!(window.TABLEFOLK_SCENE_READY && window.tablefolkSkills?.packageCommands?.craft)).catch(() => false)) break;
  }
  await new Promise(r => setTimeout(r, 1500));   // the skill is granted half a second in

  const r = await page.evaluate(async () => {
    const W = window.tablefolk, api = tablefolkPackages.api(), S = tablefolkSkills, A = id => W.getAgents().find(a => a.id === id);
    const items = id => W.getBrainConfig(id).inventory?.items || [];
    const n = (id, name) => items(id).filter(i => i.name === name).reduce((k, i) => k + (i.qty ?? 1), 0);
    const things = t => W.getObjects().filter(o => o.type === t);
    const put = (g, x, z) => { W.setCharacterLogicalPosition(g, new BABYLON.Vector3(x, 0, z)); };
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const o = {};
    o.items = ['berry_bush', 'herb_patch', 'mushroom_patch', 'spring'].map(t => things(t).length);
    o.cmds = ['drink_water', 'craft', 'brew', 'plant'].filter(c => S.packageCommands[c]);
    o.skill = [].concat(W.getBrainConfig('wren').skills || []).includes('homestead');
    o.monsterless = !W.getAgents().some(a => a._homesteadGame && [].concat(W.getBrainConfig(a.id).skills || []).includes('homestead'));

    // thirst: card and drink at the spring (Wren starts in the garden, by it)
    const wren = A('wren'), sp = things('spring')[0], c0 = api.freeCell(Math.round(sp.x), Math.round(sp.z), 2); put(wren, c0.x, c0.z); await wait(200);
    W.setBrainConfig('wren', { thirst: .6 });
    o.card = S.cardLines(wren).join(' ');
    W.setBrainConfig('wren', { thirst: .2 }); o.quiet = S.cardLines(wren).join(' ');
    W.setBrainConfig('wren', { thirst: .6 });
    o.drink = await S.run(wren, 'drink_water', []); o.after = W.getBrainConfig('wren').thirst; o.filled = n('wren', 'full waterskin');
    // the full waterskin anywhere
    put(wren, 0, 0); await wait(200); W.setBrainConfig('wren', { thirst: .7 });
    o.skin = await S.run(wren, 'drink_water', []); o.afterSkin = W.getBrainConfig('wren').thirst; o.empty = n('wren', 'waterskin');
    // from indoors: the way to water
    const bek = A('bek'); W.setBrainConfig('bek', { thirst: .85 });
    o.parched = S.urgentLines(bek).join(' ');   // parched: an urgent line, at the end of the prompt
    o.dry = await S.run(bek, 'drink_water', []);
    // the clock
    const t0 = W.getBrainConfig('oswin').thirst || 0; window.dispatchEvent(new CustomEvent('tablefolk-clock', { detail: { day: 1, min: 600 } })); o.rise = (W.getBrainConfig('oswin').thirst || 0) - t0;

    // making
    const tam = A('tamsin');
    o.craftSkin = await S.run(tam, 'craft', ['waterskin']); o.tamSkin = n('tamsin', 'waterskin'); o.tamHide = n('tamsin', 'hide');
    o.noHide = await S.run(tam, 'craft', ['snare']);
    api.give(tam, 'firewood', 2); api.give(tam, 'hide', 1); const b0 = things('bear_trap').length;
    o.snare = await S.run(tam, 'craft', ['snare']); o.traps = things('bear_trap').length - b0;
    const sela = A('sela'), cau = things('cauldron')[0], c1 = api.freeCell(Math.round(cau.x), Math.round(cau.z), 2); put(sela, c1.x, c1.z); await wait(200);
    api.give(sela, 'healing herb', 1);
    o.brew = await S.run(sela, 'brew', ['healing potion']); o.potions = n('sela', 'healing potion'); o.herbsLeft = n('sela', 'healing herb');
    const os = A('oswin');
    put(os, Math.round(cau.x), Math.round(cau.z) + 1); await wait(200);
    o.stoneFloor = api.floorAt(os.root.position.x, os.root.position.z);
    let spot = null;
    for (let x = -14; x <= 14 && !spot; x++) for (let z = -10; z <= 10 && !spot; z++) { const f = api.floorAt(x, z); if ((f === null || f === 'grass') && api.freeCell(x, z, 0) && api.freeCell(x, z + 1, 0)) spot = { x, z }; }
    put(os, spot.x, spot.z); os.dir = new BABYLON.Vector3(0, 0, 1); await wait(200);
    const f0 = things('tall_grass').length;
    o.plant = await S.run(os, 'plant', ['wheat']); const nf = things('tall_grass').at(-1);
    o.fields = things('tall_grass').length - f0; o.newField = nf && { stock: tablefolkUses.stockOf(nf)?.left, crop: api.meta(nf.mesh)?.opts?.crop, tended: api.meta(nf.mesh)?.opts?.tended };
    o.wheatLeft = n('oswin', 'wheat');
    o.noBerries = await S.run(wren, 'plant', ['berries']);

    // game: one has come in by now (4 s after start); bring it down
    let prey = W.getAgents().find(a => a._homesteadGame && !a.defeated);
    for (let i = 0; i < 20 && !prey; i++) { await wait(500); prey = W.getAgents().find(a => a._homesteadGame && !a.defeated); }
    o.game = prey?._homesteadGame || null;
    if (prey) {
      api.flag('homestead_skittish', false);
      const c2 = api.freeCell(Math.round(prey.root.position.x) + 1, Math.round(prey.root.position.z), 2); put(tam, c2.x, c2.z); await wait(300);
      const m0 = n('tamsin', 'meat'), h0 = n('tamsin', 'hide');
      for (let i = 0; i < 12 && !prey.defeated; i++) { await api.combat.attack(tam, prey.id); await wait(800); }
      await wait(500);
      o.down = !!prey.defeated; o.meat = n('tamsin', 'meat') - m0; o.hide = n('tamsin', 'hide') - h0;
    }
    o.log = [...document.querySelectorAll('#log > *')].slice(0, 30).map(d => d.textContent);
    return o;
  });

  ok(r.items.every(k => k > 0), 'forage items and the spring placed', r.items.join(','));
  ok(r.cmds.length === 4, 'drink_water, craft, brew, plant registered', r.cmds.join(','));
  ok(r.skill, 'the homestead skill granted to the villagers');
  ok(r.monsterless, 'not to the game animals');
  ok(/thirsty/.test(r.card) && /drink_water\(\)/.test(r.card), 'a thirsty card names the water', r.card);
  ok(!/thirst/i.test(r.quiet), 'no thirst line before it matters');
  ok(r.drink === true && r.after === 0 && r.filled === 1, 'drink_water at the spring: quenched, waterskin filled', `${r.drink} ${r.after} ${r.filled}`);
  ok(r.skin === true && r.afterSkin === 0 && r.empty === 1, 'the full waterskin drinks anywhere and is empty after', `${r.skin} ${r.afterSkin} ${r.empty}`);
  ok(/^You are parched/.test(r.parched) && /walk\("-?\d+,-?\d+"\)/.test(r.parched), 'parched indoors: the way to water as walk("x,z")', r.parched);
  ok(r.dry === false, 'drink_water away from water fails');
  ok(r.rise > .01 && r.rise < .03, 'thirst rises with the clock', r.rise.toFixed(4));
  ok(r.craftSkin === true && r.tamSkin === 1 && r.tamHide === 0, 'craft(waterskin) from a hide', `${r.craftSkin} ${r.tamSkin} ${r.tamHide}`);
  ok(r.noHide === false, 'craft(snare) with nothing refused');
  ok(r.snare === true && r.traps === 1, 'craft(snare) set down a bear_trap', `${r.snare} ${r.traps}`);
  ok(r.brew === true && r.potions === 1 && r.herbsLeft === 0, 'brew(healing potion) at the cauldron', `${r.brew} ${r.potions} ${r.herbsLeft}`);
  ok(r.plant === true && r.fields === 1 && r.newField?.stock === 0 && r.newField?.crop === 'wheat' && r.newField?.tended, 'plant(wheat): a bare, tended wheat field', JSON.stringify(r.newField));
  ok(r.wheatLeft === 1, 'planting used one wheat');
  ok(r.noBerries === false, 'plant(berries) with none refused');
  ok(!!r.game, 'a game animal came in', r.game || 'none');
  if (r.game) ok(r.down && r.meat >= 1 && r.hide === 1, `the ${r.game} brought down: meat and a hide`, `${r.down} meat ${r.meat} hide ${r.hide}`);
  const bad = r.log.filter(t => /\bfrom \(\+/.test(t) || /\[object Object\]/.test(t));
  ok(!bad.length, 'no broken lines in the log', bad.slice(0, 2).join(' | '));
} finally {
  await page.close().catch(() => {});
  await b.close().catch(() => {});
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
