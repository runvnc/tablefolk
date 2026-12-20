// keeper-where-test.mjs: "not next to my gold", "against the north wall", corners of a round cave, "build one", and a question
// beside an order (packages/keeper/keeper-where.js, keeper-plan.js).   node tools/keeper-where-test.mjs
import fs from 'fs';
import { planNear } from '../packages/keeper/keeper-plan.js';
import { readChange } from '../packages/keeper/keeper-change.js';
import { readLine } from '../packages/keeper/keeper-ask.js';
import { oneOf, asideIn } from '../packages/keeper/keeper-where.js';
const scn = JSON.parse(fs.readFileSync(new URL('../scenarios/keeper-lair.json', import.meta.url))), grid = scn.grid, gh = grid.length, gw = grid[0].length, cx = Math.floor((gw - 1) / 2), cz = Math.floor((gh - 1) / 2), at = (x, z) => grid[z + cz]?.[cx - x] ?? '#';
const rooms = [{ id: 'treasury', kind: 'treasury', x0: -7, x1: -5, z0: -5, z1: -3 }, { id: 'dormitory', kind: 'lair', x0: -7, x1: -5, z0: -2, z1: 1 }, { id: 'canteen', kind: 'hatchery', x0: -10, x1: -8, z0: -2, z1: 0 }];
const places = scn.places.map(p => ({ id: p.id, kind: p.kind, x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1 })).concat(rooms), cave = places.find(p => p.kind === 'cavern'), inR = (x, z) => rooms.some(p => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1), rockAt = (x, z) => '#g'.includes(at(x, z));
const map = { places, bounds: { x0: cx - gw + 1, x1: cx, z0: -cz, z1: gh - 1 - cz }, isRock: rockAt, isVein: (x, z) => at(x, z) === 'g', isEdge: (x, z) => { const c = cx - x, r = z + cz; return r <= 0 || c <= 0 || r >= gh - 1 || c >= gw - 1; }, isFloor: (x, z) => at(x, z) === ':' && !inR(x, z), isOpen: (x, z) => !rockAt(x, z) };
let n = 0, bad = 0; const ok = (c, t, more = '') => { n++; if (!c) { bad++; console.log('FAIL', t, more); } };
const last = { act: 'room', kind: 'prison', w: 3, h: 3, near: 'cavern', side: null }, cells = i => { const r = planNear(i, map); return { r, c: r.room?.cells || [] }; };
const gap = (c, p) => Math.min(...c.map(q => Math.max(p.x0 - q.x, q.x - p.x1, p.z0 - q.z, q.z - p.z1)));
const gold = rooms[0];
for (const [t, side] of [['no, not next to my gold! up against the north wall', [0, -1]], ['not by the treasury, against the east wall please', [-1, 0]]]) { const f = readChange(t, { places, last })?.fix, { r, c } = cells(f || last); ok(f && c.length === 9 && !r.instead, t, r.error || r.instead); ok(gap(c, gold) > 2, t + ': away from the gold'); ok(c.filter(q => rockAt(q.x + side[0], q.z + side[1])).length >= 1, t + ': along the wall'); }
for (const t of ['a lost property office in the top right corner of the cave', 'build a lost property office in the top right corner, far from my treasure']) { const i = readLine(t, { places }).orders[0]?.intent, { r, c } = cells(i); ok(i?.act === 'room' && i.kind === 'prison' && i.corner?.x === 'e' && i.corner?.z === 'n', t, JSON.stringify(i)); ok(c.length === 9 && !r.instead && c.every(q => q.x < (cave.x0 + cave.x1) / 2 + 1 && q.z < (cave.z0 + cave.z1) / 2 + 1), t + ': in that corner', r.instead || r.error); }
{ const i = readLine('a library, not next to the treasury', { places }).orders[0]?.intent; ok(i?.kind === 'library' && gap(cells(i).c, gold) > 2, 'a library, not next to the treasury', JSON.stringify(i)); }
{ const i = readLine('a library next to the treasury', { places }).orders[0]?.intent; ok(i?.near === 'treasury' && !i.notNear, 'next to stays next to'); }
ok(oneOf('ok build one in the top right corner', 'lost property office') === 'ok build a lost property office in the top right corner', 'one, by its name'); ok(oneOf('build a gym', 'library') === null, 'a room named: no "one"'); ok(oneOf('which one of you is lazy?', 'library') === null, 'one of you');
const isO = s => readLine(s, { places }).work;
for (const [t, q] of [['who are you anyway? do you like digging? oh and tunnel down to that purple swirly thing', 'who are you anyway? do you like digging?'], ['Build the bedrooms just south of the treasury. And tell me your name story', 'tell me your name story'], ['Hey Grub, guard the treasure. What did your old boss die of?', 'What did your old boss die of?'], ['make me a treasury in the cave, 3 by 3', ''], ['dig to the portal please', '']]) ok(asideIn(t, isO) === q, 'aside: ' + t, asideIn(t, isO));
console.log(bad ? `${bad} of ${n} failed` : `all ${n} passed`); process.exit(bad ? 1 : 0);
