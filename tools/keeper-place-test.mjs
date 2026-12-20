// keeper-place-test.mjs: where an order goes (packages/keeper/keeper-place.js), on the three dungeons of tools/qa/place-lib.mjs.   node tools/keeper-place-test.mjs
import { dungeon } from './qa/place-lib.mjs';
import * as P from '../packages/keeper/keeper-place.js';
let n = 0, bad = 0; const ok = (what, c, got = '') => { n++; if (!c) { bad++; console.log('FAIL', what, got); } };
const E = dungeon('early'), M = dungeon('middle'), L = dungeon('late'), rect = (x, z, w, h) => Array.from({ length: w * h }, (_, i) => ({ x: x + i % w, z: z + Math.floor(i / w) })), box = p => P.boxOf(P.cellsOf(p)), kinds = m => Object.entries(m.labels).map(([id, label]) => ({ id, label, cost: 4 }));
// the map and back
{ const D = P.drawMap(E), c = D.toCell(23, 5); ok('column and row', D.toCR(c.x, c.z).join() === '23,5'); ok('the treasury is drawn there', D.text.split('\n')[2 + 5][5 + 23] === 'T', D.text.split('\n')[7]); }
// built and reached
ok('a room on a room', /treasury is in the way/.test(P.solve({ act: 'room', kind: 'lair', cells: rect(-10, -6, 3, 3) }, E).error));
ok('a room on the furnace', /furnace is in the way/.test(P.solve({ act: 'room', kind: 'lair', cells: rect(-1, -6, 3, 3) }, E).error));
ok('far in the rock', /nobody can get there/.test(P.solve({ act: 'room', kind: 'lair', cells: rect(10, 8, 3, 3) }, E).error));
ok('free floor', !P.solve({ act: 'room', kind: 'lair', cells: rect(-9, -2, 3, 3) }, E).error);
ok('a tunnel out of the furnace', (p => p.dig?.length === 2 && p.dig.every(c => c.z === -3 || c.z === -2))(P.solve({ act: 'tunnel', to: 'portal', from: 'furnace' }, E)));
ok('a trap in a sealed corridor is refused', P.solve({ act: 'trap', cells: [{ x: 0, z: 2 }] }, E).hard);
// held against the words
{ const j = { act: 'room', kind: 'lair', cells: rect(-9, -2, 3, 3) }, p = P.solve(j, E); ok('north of it is not south of it', /north of the treasury/.test(P.against(j, p, E, 'a dormitory north of the treasury'))); ok('south it is', !P.against(j, p, E, 'a dormitory south of the treasury'), P.against(j, p, E, 'a dormitory south of the treasury')); ok('size', /4 by 4/.test(P.against(j, p, E, 'a 4 by 4 dormitory south of the treasury'))); }
// the words come from the squares
{ const p = P.solve({ act: 'room', kind: 'library', cells: rect(-12, 0, 3, 3) }, E), t = P.describe(p, E, 'treasury'); ok('says what is marked', /^a 3×3 library .*south/.test(t), t); ok('no gold where none is', /no gold in it/.test(P.describe(P.solve({ act: 'dig', cells: rect(-4, -5, 2, 1) }, E), E))); }
// moved by a word
{ const p = P.solve({ act: 'room', kind: 'library', cells: rect(-10, -3, 3, 3) }, E), at = t => { const r = P.shift(p, t, E, 'treasury'); return r?.plan ? box(r.plan) : r; };
  ok('further south', at('a bit further south').z0 === -2); ok('left is west', at('two to the left')?.x0 === -8 || at('two to the left')?.error, JSON.stringify(at('two to the left'))); ok('bigger', (b => b.x1 - b.x0 === 3 && b.z1 - b.z0 === 3)(at('bigger'))); ok('south and bigger', (b => b.z0 > -3 && b.x1 - b.x0 === 3)(at('further south please, and bigger'))); ok('other side', at('other side').z1 === -7);
  for (const t of ['what is for dinner?', 'build a gym', 'yes', 'dig out the gold north of the furnace']) ok('moves nothing: ' + t, P.shift(p, t, E, 'treasury') === null); ok('dragged', box(P.slide(p, { x: 1, z: 1 }, E).plan).x0 === -9); ok('not onto the treasury', P.moveTo(p, { x: -9, z: -5 }, E).error); }
// which orders are shown
for (const [t, w] of [['build a treasury', false], ['dig out some gold', false], ['a 3 by 3 gym', true], ['a gym next to the treasury', true], ['put a library in the corner', true], ['hey there, how are you', false]]) ok('a place named: ' + t, P.mentionsPlace(t, E) === w);
// the word rules
{ const g = t => P.rulesOrder({ text: t, map: L }).plans[0]; ok('gold on the side that was said', (b => b.x0 > 2 && b.z0 > 0)(box(g('dig out the gold southwest of the portal')))); ok('bigger to the left', (p => p.grow && box(p).x0 === 7)(g('make the canteen bigger, two more columns to the left')), JSON.stringify(g('make the canteen bigger, two more columns to the left'))); ok('between', (b => b.x0 > -11 && b.x1 < -7 || b.x1 <= -8)(box(g('gym between library and lost property office, 3x3')))); ok('by the mushrooms', P.rulesOrder({ text: 'a 3 by 3 canteen by the mushrooms', map: E }).plans.length === 1); }
// a brain's answer: sent back once with the reason, and what it was not asked for is left out
const said = list => { let i = 0; const f = async m => { f.last = m[1].content; return JSON.stringify(list[Math.min(i++, list.length - 1)]); }; f.n = () => i; return f; }, job = (c0, c1, r0, r1, kind = 'dormitory') => ({ job: 'room', kind, columns: [c0, c1], rows: [r0, r1] });
{ const a = said([{ jobs: [job(23, 25, 5, 7)] }, { jobs: [job(23, 25, 8, 10)] }]), r = await P.placeOrder({ text: 'a dormitory south of the treasury', map: E, kinds: kinds(E), ask: a }); ok('sent back once', a.n() === 2 && r.fits && /treasury is in the way/.test(a.last), a.last.slice(-300)); }
{ const a = said([{ jobs: [job(13, 15, 3, 5, 'gym')] }]), r = await P.placeOrder({ text: 'a gym in the furnace room', map: E, kinds: kinds(E), ask: a }); ok('a full room: right beside it, and said', a.n() === 1 && !r.fits && r.plans[0]?.why.includes('full'), JSON.stringify(r).slice(0, 200)); }
{ const a = said([{ jobs: [{ job: 'cancel', marks: [1] }, job(23, 25, 2, 4, 'gym')] }]), r = await P.placeOrder({ text: 'a gym at the top of the cavern', map: M, kinds: kinds(M), ask: a }); ok('no mark goes that nobody spoke of', r.plans.every(p => !p.cancel)); }
{ const a = said([{ jobs: [], ask: '', say: 'Porridge, boss.' }]), r = await P.placeOrder({ text: 'what did you eat?', map: M, kinds: kinds(M), ask: a }); ok('talk is talk', !r.plans.length && r.say === 'Porridge, boss.' && a.n() === 1); }
{ const a = async () => 'no idea', r = await P.placeOrder({ text: 'a gym', map: M, kinds: kinds(M), ask: a }); ok('no answer: the rules may read it', r.none); }
{ const W = P.passagesOf(M); ok('a passage knows what it leads to', W.some(p => p.ends.some(e => e.kind === 'heart') && p.ends.some(e => e.kind === 'portal')), JSON.stringify(W.map(p => p.ends.map(e => e.id)))); }
{ const r = P.rulesOrder({ text: 'trap in the passage between furnace and portal', map: M }); ok('a trap in the passage between two places', r.plans[0]?.trap?.length === 1 && P.passagesOf(M).some(p => p.cells.some(c => c.x === r.plans[0].trap[0].x && c.z === r.plans[0].trap[0].z)), JSON.stringify(r).slice(0, 200)); }
{ const r = P.rulesOrder({ text: 'dig a tunnel from the front gate to the cavern', map: M }); ok('a tunnel between two places joined the long way round', r.plans[0]?.to === 'cavern' && r.plans[0].dig.length > 0 && r.fits, JSON.stringify(r).slice(0, 200)); }
{ const r = P.rulesOrder({ text: 'a 3 by 3 gym in the cavern, away from those smelly carrots', map: M }); ok('words nobody has read: it waits', !r.fits); const q = P.rulesOrder({ text: 'a 3 by 3 gym right beside the treasury please', map: L }); ok('every word read: it goes by itself', q.fits, JSON.stringify(q.notes)); }
console.log(`keeper-place: ${n - bad}/${n}`); process.exit(bad ? 1 : 0);
