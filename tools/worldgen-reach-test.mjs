// Work targets a character can walk up to (2026-11-28): the world builder's checks and the
// generator, no browser, no model:   node tools/worldgen-reach-test.mjs
// scenario-smoke.mjs on agent-built villages printed "no way to the oak tree": the generator put
// trees, rocks and woodpiles under its closed buildings (the inn model covers 7 x 9 squares, the
// grid under it still grass), and objects "in" a full place (a garden all crops) all on its
// centre square. Checked here: no work target under a building on many seeds, a full place's
// things spread beside it, and the builder's reach check sees a building's squares and tells
// what is unreachable (worldgen-living.js reach / livingWorld); a bed's ends (the game blocks a
// square either side of it along z) are kept off a door: one sealed the mining town's tavern.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../app/procgen.js';
import { reach, livingWorld, BUILDING_HALF } from '../server/worldgen-living.js';
const P = globalThis.TablefolkProcgen;
let n = 0, failed = 0;
const t = (name, f) => { n++; try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n ', e.message); } };
// what yields firewood, stone or food (uses.js stock) and stations jobs walk to
const TARGET = /tree|pine|^logs?$|boulder|mossy_rock|crystals|pumpkin|tall_grass|apple_barrel|chest|barrel|crate|anvil|cauldron|workbench|target|dummy/;
const FLOOR = new Set([',', ':', '^', '=', '_', 'R', 'E', 'Q', 'U']);   // procgen.js FLOOR_GLYPHS
const GLYPH = { '%': 'tree', r: 'boulder', d: 'logs', g: 'pumpkin', k: 'target', J: 'dummy', '|': 'apple_barrel', h: 'chest', B: 'barrel', C: 'crate', a: 'anvil', o: 'cauldron', w: 'workbench' };
function underBuildings(scn) {
  const sc = P.applyToScenario(JSON.parse(JSON.stringify(scn))).scenario, W = sc.size[0], H = sc.size[1], x0 = Math.floor((W - 1) / 2), z0 = Math.floor((H - 1) / 2);
  const things = [];
  sc.grid.forEach((row, r) => [...row].forEach((ch, c) => { if (GLYPH[ch]) things.push({ type: GLYPH[ch], x: x0 - c, z: r - z0 }); }));
  for (const o of sc.objects) if (TARGET.test(o.type) && !BUILDING_HALF[o.type]) things.push(o);
  const bad = [];
  for (const b of sc.objects) { const h = BUILDING_HALF[b.type]; if (!h) continue; for (const o of things) if (Math.abs(Math.round(o.x) - Math.round(b.x)) <= h[0] && Math.abs(Math.round(o.z) - Math.round(b.z)) <= h[1]) bad.push(`${o.type}@${o.x},${o.z} under ${b.type}@${b.x},${b.z}`); }
  return bad;
}

// a walked square away from the start whose inn squares tested below, and one beside it, are walked too
const CHECK = [[0, 0], [3, 4], [-3, -4], [2, -1], [1, 2]];
function openSpot(open) {
  const spot = [...open].map(k => k.split(',').map(Number)).find(([x, z]) => Math.hypot(x, z) > 6 && [...CHECK, [4, 0]].every(([dx, dz]) => open.has((x + dx) + ',' + (z + dz))));
  assert.ok(spot, 'an open patch for an inn');
  return spot;
}

t('the agent-built mining town: nothing under its inn', () => {
  const w = JSON.parse(fs.readFileSync(new URL('./fixtures/mining-town-top.json', import.meta.url)));
  assert.deepEqual(underBuildings(w), []);
});
t('villages on 60 seeds: no work target under a closed building', () => {
  const bad = [];
  for (let seed = 1; seed <= 60; seed++) for (const buildings of [6, 9]) bad.push(...underBuildings({ generate: { kind: 'village', seed, buildings } }).map(b => `seed ${seed}/${buildings}: ${b}`));
  assert.deepEqual(bad.slice(0, 8), [], `${bad.length} under buildings`);
});
t('things "in" a full garden are not stacked on one square', () => {
  // three-sections.json: a windmill, the wheat and a chest "in" the garden (all crops): all three were on 15,-12
  const scn = { generate: { kind: 'village', buildings: 8, seed: 11, places: ['square', 'tavern', 'shop', 'guardhouse', 'pond', 'garden', 'temple', 'stable', 'house', 'house 2', 'house 3'] },
    objects: [{ in: 'garden', type: 'tall_grass', crop: 'wheat', stock: 3 }, { in: 'garden', type: 'windmill' }, { type: 'chest', in: 'garden', items: [] }] };
  const r = P.applyToScenario(JSON.parse(JSON.stringify(scn))), mine = r.scenario.objects.filter(o => o.in === 'garden');
  assert.equal(mine.length, 3);
  assert.equal(new Set(mine.map(o => o.x + ',' + o.z)).size, 3, mine.map(o => `${o.type}@${o.x},${o.z}`).join(' '));
  assert.ok(r.warnings.some(w => /no free square in garden/.test(w)), r.warnings.join(' | '));
});
t('a bed "in" a room keeps its ends off the door (the game blocks a square either side of it along z)', () => {
  // the mining town's bed "in" the tavern stood inside its door: the bed's foot end sealed the tavern
  const bad = [];
  const cases = [JSON.parse(fs.readFileSync(new URL('./fixtures/mining-town-top.json', import.meta.url)))];
  for (let seed = 1; seed <= 30; seed++) cases.push({ generate: { kind: 'village', seed, buildings: 7, places: ['tavern', 'house'] }, objects: [{ type: 'bed', in: 'tavern' }, { type: 'bed', in: 'tavern' }, { type: 'double_bed', in: 'house' }] });
  for (const scn of cases) {
    const sc = P.applyToScenario(JSON.parse(JSON.stringify(scn))).scenario, W = sc.size[0], H = sc.size[1], x0 = Math.floor((W - 1) / 2), z0 = Math.floor((H - 1) / 2);
    const ch = (x, z) => sc.grid[z + z0]?.[x0 - x];
    for (const o of sc.objects) if (/^(double_)?bed$/.test(o.type) && o.in) for (const dz of [-1, 0, 1]) if (!dz || FLOOR.has(ch(o.x, o.z + dz))) for (const [ax, az] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (ch(o.x + ax, o.z + dz + az) === '+') bad.push(`seed ${scn.generate.seed ?? 'town'}: ${o.type}@${o.x},${o.z} by the door at ${o.x + ax},${o.z + dz + az}`);
  }
  assert.deepEqual([...new Set(bad)].slice(0, 6), []);
});
t('reach: a building model blocks its squares, not only its centre', () => {
  const base = { generate: { kind: 'village', seed: 3, buildings: 6, extras: false, models: false }, player: { at: [0, 0] } };
  const open = reach(base).seen;
  // an inn by hand on open grass the player reaches
  const spot = openSpot(open);
  const R = reach({ ...base, objects: [{ type: 'inn', x: spot[0], z: spot[1] }] });
  for (const [dx, dz] of [[0, 0], [3, 4], [-3, -4], [2, -1]]) assert.ok(!R.seen.has((spot[0] + dx) + ',' + (spot[1] + dz)), `square ${dx},${dz} of the inn walked`);
  assert.ok(R.seen.has((spot[0] + 4) + ',' + spot[1]) || R.seen.has((spot[0]) + ',' + (spot[1] + 5)), 'beside the inn still walked');
});
t('livingWorld: a woodpile placed under an inn is told as unreachable', () => {
  const base = { generate: { kind: 'village', seed: 3, buildings: 6, extras: false, models: false }, player: { at: [0, 0] } };
  const open = reach(base).seen;
  const spot = openSpot(open);
  const s = { ...base, live: true, time: '07:00', dayMinutes: 12, agents: [{ id: 'bram', model: 'villager', job: 'woodcutter', personality: 'Bram, the woodcutter. You want dry wood.' }],
    objects: [{ type: 'inn', x: spot[0], z: spot[1] }, { type: 'logs', x: spot[0] + 1, z: spot[1] + 2 }] };
  const notes = []; livingWorld(s, { notes });
  assert.ok(notes.some(x => /unreachable: logs at/.test(x)), notes.join(' | '));
});
t('livingWorld: a repair moves the scenario\'s own object (not a copy)', () => {
  const base = { generate: { kind: 'village', seed: 3, buildings: 6, extras: false, models: false }, player: { at: [0, 0] } };
  const R0 = reach(base), place = R0.b.r.places.find(p => p.kind === 'house');
  // a chest walled in by four more inside a house: the middle one has no free side
  const cx = Math.round(place.center[0]), cz = Math.round(place.center[1]);
  const objects = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([dx, dz]) => ({ type: dx || dz ? 'barrel' : 'chest', x: cx + dx, z: cz + dz }));
  const s = { ...base, live: true, time: '07:00', dayMinutes: 12, agents: [{ id: 'mo', model: 'villager', job: 'merchant', personality: 'Mo, the merchant. You want coin.' }], objects };
  const R = reach(s), t0 = R.b.things.find(x => x.type === 'chest' && x.src);
  assert.equal(t0.src, s.objects[0], 'the thing knows its original');
  const notes = []; livingWorld(s, { notes });
  const moved = notes.filter(x => /moved to a free square in/.test(x));
  assert.ok(moved.length, notes.join(' | '));
  assert.ok(s.objects.some(o => o.in && o.x == null), 'an object now goes "in" a place');
});

console.log(`${n - failed}/${n} passed`);
process.exit(failed ? 1 : 0);
