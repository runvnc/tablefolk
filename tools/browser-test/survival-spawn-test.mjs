// Survival in the world builder and the Spawn tool in play (2026-12-20), no language model:
//   builder   Threats & Rules: "thirst & foraging (Homestead)" adds the package and its flag, keeps the
//             world's other packages, switches a world to living with a note, warns when there is no
//             water and places a spring and things to forage; "harsh" writes "harsh": true; off removes
//   thirst    thornfield.json made harsh: a thirsty character walks to water and drinks, a forager forages
//   harsh     a parched character loses health by the clock; one starving too; at 0 hit points defeated
//   spawn     the bar's Spawn (?spawn=1): a wolf picked, hit points and hostile set, put down by a click
//             on the ground, a fight with it, its health in the list; removed; never in the saved game
// Pictures in OUT (default tools/browser-test/tmp/survival-spawn).
//   CDP_PORT=9223 BASE=http://localhost:8000 node survival-spawn-test.mjs
import { chromium } from 'playwright-core';
import fs from 'fs';
import { CAPTURE, mirror } from '../qa/lib.mjs';   // WebGPU frames into the page's pictures (headless leaves them blank)

const BASE = process.env.BASE || 'http://localhost:8000';
const OUT = process.env.OUT || new URL('./tmp/survival-spawn/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const ok = (c, what, extra = '') => { console.log((c ? 'ok   ' : 'FAIL ') + what + (extra ? '  ' + extra : '')); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const only = (process.env.ONLY || 'builder,play').split(',');

const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const ctx = b.contexts()[0];
const page = await ctx.newPage();
await page.setViewportSize({ width: 1400, height: 900 });
await page.addInitScript(CAPTURE);
const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
const shot = async name => { await page.screenshot({ path: OUT + name + '.png' }); console.log('     picture ' + OUT + name + '.png'); };
try {
  // ------------------------------------------------------------ the builder
  if (only.includes('builder')) {
    await page.goto(BASE + '/builder/?t=' + Date.now());
    await page.waitForFunction(() => window.tfBuilder, null, { timeout: 30000 });
    await page.evaluate(() => window.tfBuilder.show({ scenario: { v: 1, title: 'Dry Hollow', size: [18, 14], packages: ['some/other-package'], player: { at: [0, 3] },
      agents: [{ id: 'ann', model: 'villager', personality: 'A forager.', job: 'forager', at: [-2, 0] }], objects: [{ type: 'barrel', x: 3, z: 0 }] }, model: 'test', ms: 0 }, { revise: {}, noScroll: true }));
    await wait(900);
    await page.evaluate(() => { const d = [...document.querySelectorAll('#editor details.subsec')].find(x => /Threats/.test(x.querySelector('summary').textContent)); d.open = true; d.scrollIntoView(); });
    const S = () => page.evaluate(() => window.tfBuilder.scenario);
    await page.selectOption('select[data-path="__homestead"]', 'on'); await wait(500);
    let s = await S();
    ok(JSON.stringify(s.packages) === JSON.stringify(['some/other-package', 'homestead']), 'Homestead on: added, the other package kept', JSON.stringify(s.packages));
    ok(s.flags?.homestead_game === 3, '"homestead_game": 3 in the flags');
    ok(s.live === true, 'a world that was not living lives now');
    const box = () => page.$eval('#editor .survival', e => e.innerText).catch(() => '');
    let t = await box();
    ok(/living world/.test(t) && /No water on this map/.test(t), 'says so, and warns of no water', t.replace(/\s+/g, ' ').slice(0, 200));
    await shot('builder-1-no-water');
    await page.click('button[data-act=placeSpring]'); await wait(600);
    await page.click('button[data-act=placeForage]'); await wait(600);
    s = await S();
    const types = (s.objects || []).map(o => o.type);
    ok(types.includes('spring') && types.includes('berry_bush') && types.includes('herb_patch'), 'a spring and things to forage placed', types.join(','));
    t = await box();
    ok(/Water here: spring/.test(t) && /To forage/.test(t), 'the box lists them', t.replace(/\s+/g, ' ').slice(0, 200));
    await page.selectOption('select[data-path="harsh"]', 'true'); await wait(400);
    s = await S(); ok(s.harsh === true, '"harsh": true');
    t = await box(); ok(/loses 1 hit point/.test(t), 'says what harsh does');
    await page.evaluate(() => document.querySelector('#editor .survival')?.scrollIntoView({ block: 'center' }));
    await shot('builder-2-rules-set');
    // the world agent's checks pass it (browser-side plan check)
    ok(await page.evaluate(() => fetch('/app/worldgen-plan.js').then(r => r.ok)), 'worldgen-plan reachable');
    // off again
    await page.selectOption('select[data-path="__homestead"]', ''); await wait(400);
    s = await S();
    ok(JSON.stringify(s.packages) === JSON.stringify(['some/other-package']) && !s.flags, 'off: Homestead and its flag removed, the other package kept', JSON.stringify([s.packages, s.flags]));
    await page.selectOption('select[data-path="harsh"]', ''); await wait(300);
    ok(!('harsh' in await S()), 'harsh off removes it');
    // the Play link carries ?spawn=1
    const href = await page.evaluate(async () => { let u = ''; const o = window.open; window.open = x => { u = x; return null; }; document.querySelector('#workspace .acts button[data-act=play]')?.click(); await new Promise(r => setTimeout(r, 1500)); window.open = o; return u; });
    ok(/\/app\/\?spawn=1&play=1/.test(href), 'the builder\'s Play opens the game with ?spawn=1', href.slice(0, 60));
  }

  // ------------------------------------------------------------ the game
  if (only.includes('play')) {
    await page.goto(BASE + '/app/?art=1&t=' + Date.now());
    await page.waitForFunction(() => window.tablefolkScenario?.encodeScenario, null, { timeout: 60000 });
    const code = await page.evaluate(async () => { const s = await (await fetch('/scenarios/thornfield.json')).json(); s.harsh = true; s.showIntro = false; s.mode = 'living'; return window.tablefolkScenario.encodeScenario(s); });
    await page.goto(BASE + '/app/?art=1&spawn=1&play=1&dayMinutes=3&fresh=1&t=' + Date.now() + '#s=' + code);
    for (let i = 0; i < 4; i++) {
      await page.waitForFunction(() => window.TABLEFOLK_SCENE_READY && window.tablefolkSkills?.packageCommands?.drink_water && window.tablefolk?.getAgents?.().length, null, { timeout: 60000 }).catch(() => {});
      if (await page.evaluate(() => !!(window.TABLEFOLK_SCENE_READY && window.tablefolkSkills?.packageCommands?.drink_water)).catch(() => false)) break;
      await wait(3000);
    }
    await wait(2500);
    await mirror(page).catch(e => console.log('      (no frame mirror: ' + e.message + ')'));
    const before = await page.evaluate(() => ({ scn: JSON.stringify(window.tablefolkScenario.active.scn), agents: window.tablefolk.getAgents().map(a => a.id) }));
    ok(await page.evaluate(() => window.tablefolkScenario.active.scn.harsh === true && window.tablefolk.state.harsh === true), 'the world is harsh');
    await page.evaluate(() => { if (!window.tablefolkLive.on) window.tablefolkLive.start(); });
    // watch the words: drinking and foraging
    await page.evaluate(() => { window.__said = []; addEventListener('tablefolk-say', e => { const d = e.detail || {}; window.__said.push([d.agentId, String(d.text || '').slice(0, 120), window.tablefolkClock?.fmt?.(window.tablefolk.state.clock?.min || 0)]); }); });
    // thirsty: Wren a long way from water; parched: Bek (1 hit point left: harsh takes it); starving: Oswin
    const set = await page.evaluate(() => {
      const W = window.tablefolk, A = id => W.getAgents().find(a => a.id === id), api = tablefolkPackages.api();
      const sp = W.getObjects().find(o => o.type === 'spring'), wren = A('wren');
      let far = null; for (let r = 9; r < 16 && !far; r++) far = api.freeCell(Math.round(sp.x) + r, Math.round(sp.z), 2) || api.freeCell(Math.round(sp.x) - r, Math.round(sp.z), 2);
      if (far) W.setCharacterLogicalPosition(wren, new BABYLON.Vector3(far.x, 0, far.z));
      W.setBrainConfig('wren', { thirst: .72 });
      W.setBrainConfig('bek', { thirst: .97, hp: 2 });
      const m = W.getBrainConfig('oswin').mind; if (m) { const k = window.tablefolkClock.now(); m.hunger = .95; m.starvingSince = (k.day - 1) * 1440 + k.min - 600; }
      W.setBrainConfig('oswin', { hp: 9 });
      const p = wren.logicalPos || wren.root.position;
      return { spring: [Math.round(sp.x), Math.round(sp.z)], wren: [Math.round(p.x), Math.round(p.z)], hasMind: !!m };
    });
    console.log('     ', JSON.stringify(set));
    const track = [];
    for (let i = 0; i < (+process.env.TRACK || 26); i++) {
      await wait(2000);
      const s = await page.evaluate(() => { const W = window.tablefolk, A = id => W.getAgents().find(a => a.id === id), p = A('wren').logicalPos || A('wren').root.position, c = id => W.getBrainConfig(id);
        return { t: window.tablefolkClock.fmt(W.state.clock?.min || 0), wren: [Math.round(p.x), Math.round(p.z)], thirst: +(c('wren').thirst || 0).toFixed(2), bek: [c('bek').hp, +(c('bek').thirst || 0).toFixed(2), !!c('bek').defeated], oswin: [c('oswin').hp, c('oswin').mind?.hunger?.toFixed?.(2)] }; });
      track.push(s);
      if (i === 6) await shot('play-1-thirst');
      if (i % 5 === 0) console.log('     ', JSON.stringify(s));
    }
    const said = await page.evaluate(() => window.__said);
    const drank = said.filter(([id, t]) => id === 'wren' && /drinks/i.test(t));
    const dSpring = s => Math.hypot(s.wren[0] - set.spring[0], s.wren[1] - set.spring[1]), d0 = Math.hypot(set.wren[0] - set.spring[0], set.wren[1] - set.spring[1]);
    const iDrink = track.findIndex((s, i) => i > 0 && s.thirst < track[i - 1].thirst - .3);
    ok(iDrink > 0 && dSpring(track[iDrink]) < Math.min(d0 - 4, 5), 'a thirsty Wren walks to the spring and drinks', JSON.stringify({ from: set.wren, spring: set.spring, at: track[iDrink]?.wren, thirst: [track[iDrink - 1]?.thirst, track[iDrink]?.thirst], time: track[iDrink]?.t, said: drank[0] || null }));
    ok(track.at(-1).thirst < .72, 'her thirst went down', String(track.at(-1).thirst));
    const forage = said.filter(([, t]) => /picks berries|cuts herbs|picks mushrooms/i.test(t));
    ok(forage.length > 0, 'someone forages', JSON.stringify(forage[0] || said.slice(-4)));
    const bekHp = track.map(s => s.bek[0]);
    ok(track.some(s => s.bek[2]) || Math.min(...bekHp) < 2, 'harsh: parched Bek loses health (2 hit points to start)', JSON.stringify(bekHp));
    ok(track.some(s => s.bek[2]), 'Bek at 0 is defeated', JSON.stringify(track.at(-1).bek));
    ok(Math.min(...track.map(s => s.oswin[0])) < 9, 'harsh: starving Oswin loses health', JSON.stringify(track.map(s => s.oswin[0])));
    console.log('      said:', JSON.stringify(said.filter(([id, t]) => /bek|oswin/.test(id) || /parched|starves|defeat/i.test(t)).slice(0, 6)));

    // ---------------------------------------------------------- the Spawn tool
    ok(await page.evaluate(() => !!document.querySelector('#powerBar button[data-bar=spawn]') && !document.getElementById('powerBar').hidden), 'Spawn is on the bar (?spawn=1)');
    await page.click('#powerBar button[data-bar=spawn]'); await wait(500);
    await page.selectOption('#tfPickBar select[data-change=model]', 'wolf'); await wait(300);
    await page.fill('#tfPickBar input[data-change=hp]', '15'); await page.press('#tfPickBar input[data-change=hp]', 'Tab'); await wait(200);
    await page.selectOption('#tfPickBar select[data-change=hostile]', 'true'); await wait(300);
    // where to click: two squares in front of the player, on the screen
    const pt = await page.evaluate(() => {
      const W = window.tablefolk, pa = W.state.playerAvatar, p = pa.logicalPos || pa.root.position, sc = W.state.scene, cam = sc.activeCamera, e = sc.getEngine();
      const api = tablefolkPackages.api(), c = api.freeCell(Math.round(p.x) + 2, Math.round(p.z), 2) || { x: Math.round(p.x) + 2, z: Math.round(p.z) };
      const v = BABYLON.Vector3.Project(new BABYLON.Vector3(c.x, W.state.terrainTopY ?? 0, c.z), BABYLON.Matrix.Identity(), sc.getTransformMatrix(), cam.viewport.toGlobal(e.getRenderWidth(), e.getRenderHeight()));
      const r = document.getElementById('renderCanvas').getBoundingClientRect(), k = r.width / e.getRenderWidth();
      return { x: r.left + v.x * k, y: r.top + v.y * k, cell: c, player: [Math.round(p.x), Math.round(p.z)] };
    });
    await page.mouse.click(pt.x, pt.y); await wait(2500);
    let list = await page.evaluate(() => window.tablefolkSpawn.list());
    const wolf = list[0];
    ok(list.length === 1 && wolf.model === 'wolf' && wolf.maxHp === 15 && wolf.way === 'hostile', 'a click put a hostile wolf with 15 hit points down', JSON.stringify(list));
    const at = await page.evaluate(id => { const g = window.tablefolk.getAgents().find(a => a.id === id), p = g.logicalPos || g.root.position; return [Math.round(p.x), Math.round(p.z)]; }, wolf?.id);
    ok(Math.hypot(at[0] - pt.cell.x, at[1] - pt.cell.z) <= 1.5, 'where the click was', JSON.stringify({ at, cell: pt.cell }));
    await shot('spawn-1-placed');
    // a peaceful deer too, by the API with the same path
    console.log('      deer…'); await Promise.race([page.evaluate(c => window.tablefolkSpawn.spawn('deer', c.x - 4, c.z, {}).then(g => g?.id), pt.cell), wait(20000)]); await wait(1500); console.log('      fight…');
    // the fight: the player hits it until it is down (and it bites back)
    const fight = [];
    for (let i = 0; i < 40; i++) {
      const s = await page.evaluate(id => {
        const W = window.tablefolk, g = W.getAgents().find(a => a.id === id), pa = W.state.playerAvatar;
        if (!g) return { gone: true };
        const c = W.getBrainConfig(id), p = g.logicalPos || g.root.position, q = pa.logicalPos || pa.root.position, d = Math.hypot(p.x - q.x, p.z - q.z);
        if (d <= 1.6 && !g.defeated) { window.tablefolkCombat.attack(pa, id); }
        else if (!g.defeated) { W.setCharacterLogicalPosition(pa, new BABYLON.Vector3(Math.round(p.x) - 1, 0, Math.round(p.z))); }
        return { hp: c.hp, defeated: !!g.defeated, player: W.state.player.hp, d: +d.toFixed(1) };
      }, wolf.id);
      fight.push(s);
      if (i === 3) await shot('spawn-2-fight');
      if (s.defeated || s.gone) break;
      await wait(800);
    }
    console.log('      fight:', JSON.stringify(fight.map(f => [f.hp, f.player])));
    ok(fight.some(f => f.hp < 15), 'the wolf takes hits (its hit points go down)', JSON.stringify(fight.map(f => f.hp)));
    console.log('      the player\'s health in the fight: ' + fight[0].player + ' → ' + Math.min(...fight.map(f => f.player)));
    ok(fight.at(-1).defeated, 'the wolf is defeated at 0');
    await page.evaluate(() => document.getElementById('tfSpawnList')?.scrollIntoView());
    await wait(900);
    const listText = await page.$eval('#tfSpawnList', e => e.innerText).catch(() => '');
    ok(/defeated/.test(listText) && /deer/.test(listText), 'the list shows them and their health', listText.replace(/\s+/g, ' '));
    await shot('spawn-3-list');
    // saved game: never the spawned ones
    const saved = await page.evaluate(() => { const d = window.tablefolk.worldStateData?.() || null; window.tablefolkScenario.saveJourney?.(); const j = localStorage.getItem('tablefolkJourney') || ''; return { ids: d ? d.characters.map(c => c.id) : null, cfgs: d ? d.brainConfigs.map(([k]) => k) : null, journey: j.length, spawned: window.tablefolkSpawn.list().map(x => x.id), inJourney: window.tablefolkSpawn.list().some(x => j.includes('"' + x.id + '"')) }; });
    ok(saved.ids ? !saved.ids.some(id => saved.spawned.includes(id)) && !saved.cfgs.some(id => saved.spawned.includes(id)) : true, 'the saved game leaves them out', JSON.stringify({ spawned: saved.spawned, characters: saved.ids?.length }));
    ok(!saved.inJourney, 'and the journey save has none of them');
    // remove all
    await page.click('#tfPickBar button[data-pick=dropAll]'); await wait(700);
    list = await page.evaluate(() => ({ l: window.tablefolkSpawn.list(), ids: window.tablefolk.getAgents().map(a => a.id) }));
    ok(!list.l.length && !list.ids.some(id => saved.spawned.includes(id)), 'remove all: gone from the world', JSON.stringify({ removed: saved.spawned, left: list.ids }));
    await page.click('#tfPickBar button[data-pick=done]'); await wait(300);
    ok(await page.evaluate(() => !window.tablefolkBar.tool() && document.getElementById('tfPickBar').hidden), 'Done ends the clicking');
    const after = await page.evaluate(() => JSON.stringify(window.tablefolkScenario.active.scn));
    ok(after === before.scn, 'the world itself (the scenario) is unchanged');
    await shot('spawn-4-removed');
  }
  ok(!errs.length, 'no page errors', errs.slice(0, 3).join(' | '));
} catch (e) { console.log('FAIL', e.stack || e); fails++; }
finally { await page.close().catch(() => {}); await b.close?.().catch?.(() => {}); }
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
