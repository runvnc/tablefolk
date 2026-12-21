// The world builder puts every character on a square while building (2026-12-21): map-editor.js
// placeEveryone, no browser, no model:   node tools/builder-place-test.mjs
// Characters the world agent added with "in": "<place>" or no position at all were drawn as
// "Placed by the game when it starts" and only got a square at load. Checked here: a frozen
// village with new characters "in" its places and with none, a grid world (digits and agents past
// them), a fixed world with nobody placed, map lines (left to the 3D layout), a generated map (left
// to procgen), a place the map has not got (a warning, no square). Every placed character stands on
// a free square of the board (no wall, door, water, thing or other character), inside its place;
// a second pass changes nothing; the same world gives the same squares.
import assert from 'node:assert/strict';
const G = globalThis;
G.window = G; G.addEventListener = () => {}; G.fetch = async () => ({ ok: false, json: async () => ({}) });
G.localStorage = { getItem: () => null, setItem() {} };
await import('../app/procgen.js');
await import('../app/map-editor.js');
const ME = G.tfMapEditor, P = G.TablefolkProcgen;
const clone = o => JSON.parse(JSON.stringify(o));
let n = 0, failed = 0;
const t = (name, f) => { n++; try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n ', e.message); } };

const STAND_ON = new Set(['rug', 'light', 'tile', 'note', 'key', 'coin_pile', 'grass_tuft', 'tall_grass', 'heather', 'flower_patch', 'flowers', 'fern', 'lily_pad', 'wall_banner', 'picture', 'torch']);
// what stands where, read independently of placeEveryone: walls, doors, things, water
function board(scn) {
  const L = ME.layout(scn), bad = new Map();
  for (const [k, c] of L.cells) bad.set(k, c.type);
  for (const [k, m] of L.floor) if (/^(water|lava|sea)$/.test(m)) bad.set(k, m);
  for (const o of L.objects) if (!STAND_ON.has(o.type)) for (const x of new Set([Math.floor(o.x), Math.ceil(o.x)])) for (const z of new Set([Math.floor(o.z), Math.ceil(o.z)])) bad.set(x + ',' + z, o.type);
  // a walk-in building: its walls and its standard furniture (its free floor is a room to stand in)
  for (const o of L.objects) if (P.WALK_IN[o.type]) { const { spec, Wd, D, cell } = P.walkInFootprint(o); for (let i = 0; i < Wd; i++) for (let j = 0; j < D; j++) { const inner = i && j && i < Wd - 1 && j < D - 1; if (!inner || (spec.inside[j - 1]?.[i - 1] || '.') !== '.') bad.set(cell(i, j).join(','), o.type + (inner ? ' furniture' : ' wall')); else if (bad.get(cell(i, j).join(',')) === o.type) bad.delete(cell(i, j).join(',')); } }
  return { L, bad, x0: Math.floor((L.cols - 1) / 2), z0: Math.floor((L.rows - 1) / 2) };
}
function checkAll(scn, { expectAll = true } = {}) {
  const { L, bad, x0, z0 } = board(scn), seen = new Map();
  const who = [...L.agents.map(a => [a.id, a]), ...(Array.isArray(L.player.at) ? [['player', L.player]] : [])];
  for (const [id, a] of who) {
    if (!Array.isArray(a.at)) { if (expectAll) throw new Error(`${id} has no square`); continue; }
    const [x, z] = a.at, k = x + ',' + z, c = x0 - x, r = z + z0;
    assert.ok(Number.isInteger(x) && Number.isInteger(z), `${id} at ${a.at}: whole squares`);
    assert.ok(c >= 0 && c < L.cols && r >= 0 && r < L.rows, `${id} at ${a.at}: off the board`);
    assert.ok(!bad.has(k), `${id} at ${a.at}: on a ${bad.get(k)}`);
    assert.ok(!seen.has(k), `${id} at ${a.at}: same square as ${seen.get(k)}`);
    seen.set(k, id);
  }
  return L;
}
function stable(scn) {
  const before = clone(scn), r = ME.placeEveryone(scn);
  assert.equal(r.placed.length, 0, 'a second pass placed ' + r.placed.map(p => p.id).join(', '));
  assert.deepEqual(scn, before, 'a second pass changed the world');
}

// 1. a village frozen by the builder (the fixed form), then new characters added by the agent
const village = { title: 'v', generate: { kind: 'village', seed: 7 }, agents: [{ id: 'mira', personality: 'x', in: 'tavern' }, { id: 'tom', personality: 'x' }] };
const frozen = ME.writeBack(clone(village), ME.layout(village));
t('a frozen village keeps everyone the generator placed', () => { checkAll(frozen); assert.ok(frozen.places?.length > 2, 'places kept'); });
const placeIds = frozen.places.map(p => p.id);
const added = clone(frozen);
const shop = frozen.places.find(p => /shop|smithy|house/.test(p.id))?.id || placeIds[1];
added.agents.push({ id: 'bram', personality: 'x', in: 'tavern' }, { id: 'nell', personality: 'x', in: shop }, { id: 'odo', personality: 'x' }, { id: 'pip', personality: 'x' }, { id: 'quill', personality: 'x', in: shop });
let res;
t('new characters in a frozen village all get a square', () => {
  res = ME.placeEveryone(added);
  assert.deepEqual(res.placed.map(p => p.id).sort(), ['bram', 'nell', 'odo', 'pip', 'quill']);
  assert.equal(res.missing.length, 0);
  checkAll(added);
});
t('"in" a place: inside it, "in" kept (home and work), facing written', () => {
  for (const id of ['bram', 'nell', 'quill']) {
    const a = added.agents.find(x => x.id === id), p = frozen.places.find(q => q.id.toLowerCase() === a.in.toLowerCase() || q.kind === a.in || q.id.startsWith(a.in + ' '));
    assert.ok(p, 'place ' + a.in);
    assert.ok(a.at[0] >= Math.ceil(p.x0) && a.at[0] <= p.x1 && a.at[1] >= Math.ceil(p.z0) && a.at[1] <= p.z1, `${id} at ${a.at} not in ${p.id} [${p.x0}..${p.x1}, ${p.z0}..${p.z1}]`);
    assert.ok(a.in, 'in kept'); assert.match(a.facing, /^[nsew]$/);
  }
});
t('a frozen village: a second pass changes nothing', () => stable(added));
t('the same world gives the same squares', () => {
  const again = clone(frozen); again.agents.push(...clone(added.agents.slice(frozen.agents.length)).map(({ at, facing, ...a }) => a));
  ME.placeEveryone(again); assert.deepEqual(again.agents, added.agents);
});
t('the map editor draws nobody unplaced', () => assert.deepEqual(ME.layout(added).unplaced, []));

t('"in": "house" in a frozen village: inside a walk-in house, on its free floor', () => {
  const houses = frozen.objects.filter(o => P.WALK_IN[o.type] && o.type === 'house');
  assert.ok(houses.length >= 2, 'the village has walk-in houses: ' + houses.length);
  const f = clone(frozen); f.agents.push({ id: 'h1', personality: 'x', in: 'house' }, { id: 'h2', personality: 'x', in: 'house 2' }, { id: 'h3', personality: 'x', in: 'house' });
  const r = ME.placeEveryone(f); assert.equal(r.placed.length, 3, JSON.stringify(r)); checkAll(f); stable(f);
  const inside = (a, h) => { const { Wd, D, cell } = P.walkInFootprint(h); for (let i = 1; i < Wd - 1; i++) for (let j = 1; j < D - 1; j++) if (cell(i, j).join() === a.at.join()) return true; return false; };
  const [h1, h2, h3] = f.agents.slice(-3);
  assert.ok(inside(h1, houses[0]), `h1 ${h1.at} in the first house`); assert.ok(inside(h2, houses[1]), `h2 ${h2.at} in the second house`); assert.ok(inside(h3, houses[0]), `h3 ${h3.at} in the first house too`);
});

// 2. a grid world: digits are characters in order; the ones past them get a square
const grid = { title: 'g', grid: ['###########', '#.........#', '#..1..h...#', '#....~~...#', '#....~~...#', '#.........#', '#####+#####'], agents: [{ id: 'a1', personality: 'x' }, { id: 'a2', personality: 'x' }, { id: 'a3', personality: 'x' }] };
t('a grid world: the digit stays the digit, the rest are placed', () => {
  const g = clone(grid), r = ME.placeEveryone(g);
  assert.deepEqual(r.placed.map(p => p.id), ['a2', 'a3', 'player']);
  assert.ok(!g.agents[0].at, 'a1 stays on its digit');
  checkAll(g); stable(g);
  const L = ME.layout(g), a1 = L.agents[0].at, pl = L.player.at;
  assert.ok(Math.max(Math.abs(pl[0] - a1[0]), Math.abs(pl[1] - a1[1])) <= 2, `the player ${pl} in front of a1 ${a1}`);
});

// 3. a fixed world where nobody has a square: near the middle, apart, the player in front of the first
const fixed = { title: 'f', size: [13, 11], objects: [{ type: 'table', x: 0, z: 0 }, { type: 'chest', x: 1, z: 0 }, { type: 'wall', x: -1, z: 1 }, { type: 'barrel', x: 0, z: 1 }, { type: 'house', x: 4, z: -2 }, { type: 'well', x: -3, z: 2 }],
  paint: [{ x: 1, z: 1, mat: 'water' }, { x: 2, z: 1, mat: 'water' }], agents: ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id, personality: 'x' })) };
t('a fixed world with nobody placed', () => {
  const f = clone(fixed), r = ME.placeEveryone(f);
  assert.equal(r.placed.length, 7, r.placed.map(p => p.id).join());
  checkAll(f); stable(f);
  for (const a of f.agents) assert.ok(Math.hypot(...a.at) <= 4, `${a.id} at ${a.at}: near the middle`);
});
t('a fixed world without a player body: the player is not placed', () => {
  const f = clone(fixed); f.player = { avatar: false }; ME.placeEveryone(f); assert.ok(!f.player.at);
});

// 4. "map" lines alone: the builder lays them out in 3D (nothing placed here)
t('map lines: left to the 3D layout', () => {
  const m = { title: 'm', map: ['place counter against north_wall', 'place mog behind counter'], agents: [{ id: 'mog', personality: 'x' }, { id: 'zed', personality: 'x' }] };
  const r = ME.placeEveryone(m); assert.equal(r.placed.length, 0); assert.ok(!m.agents[1].at);
});
t('a grid with a map line naming a character: that one is left to the line', () => {
  const g = clone(grid); g.map = ['place a3 near h'];
  const r = ME.placeEveryone(g); assert.deepEqual(r.placed.map(p => p.id), ['a2', 'player']); assert.ok(!g.agents[2].at);
});

// 5. a generated map: procgen places everyone (nothing written)
t('a generated map: untouched', () => { const v = clone(village), r = ME.placeEveryone(v); assert.equal(r.placed.length, 0); assert.deepEqual(v, village); assert.deepEqual(ME.layout(v).unplaced, []); });

// 6. a place the map has not got: no square, and why
t('"in" a place the map has not got: missing, with the reason', () => {
  const f = clone(frozen); f.agents.push({ id: 'ghosty', personality: 'x', in: 'lighthouse' });
  const r = ME.placeEveryone(f);
  assert.equal(r.placed.length, 0); assert.equal(r.missing[0]?.id, 'ghosty'); assert.match(r.missing[0].why, /no place "lighthouse"/);
  assert.deepEqual(ME.layout(f).unplaced, ['ghosty']);
});

// 7. a dungeon frozen with its rooms, a monster "in" a room
t('a frozen dungeon: a monster in a room', () => {
  const d = { title: 'd', generate: { kind: 'dungeon', seed: 3 }, agents: [{ id: 'hero', personality: 'x' }] };
  const fz = ME.writeBack(clone(d), ME.layout(d)), room = fz.places.find(p => p.x1 - p.x0 >= 2);
  fz.agents.push({ id: 'rat1', model: 'rat', in: room.id }, { id: 'rat2', model: 'rat', in: room.id });
  const r = ME.placeEveryone(fz); assert.equal(r.placed.length, 2, JSON.stringify(r)); checkAll(fz); stable(fz);
});

console.log(`\n${n - failed}/${n} passed`);
process.exit(failed ? 1 : 0);
