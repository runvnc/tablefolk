// keeper-plan-test.mjs: the keeper's orders in words -> squares (packages/keeper/keeper-plan.js), on the scenario's map.
//   node tools/keeper-plan-test.mjs
import fs from 'fs';
import { isOrder, forbids, parseOrder, plan, parseModel } from '../packages/keeper/keeper-plan.js';
const scn = JSON.parse(fs.readFileSync(new URL('../scenarios/keeper-lair.json', import.meta.url)));
const grid = scn.grid, gh = grid.length, gw = grid[0].length, cx = Math.floor((gw - 1) / 2), cz = Math.floor((gh - 1) / 2);
const at = (x, z) => { const c = cx - x, r = z + cz; return grid[r]?.[c] ?? '#'; };
const places = scn.places.map(p => ({ id: p.id, kind: p.kind, x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1 }));
const inPlace = (x, z) => places.some(p => ['heart', 'portal', 'hero_gate'].includes(p.kind) && x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1);
const map = { places, bounds: { x0: cx - gw + 1, x1: cx, z0: -cz, z1: gh - 1 - cz },
  isRock: (x, z) => '#g'.includes(at(x, z)), isVein: (x, z) => at(x, z) === 'g',
  isEdge: (x, z) => { const c = cx - x, r = z + cz; return r <= 0 || c <= 0 || r >= gh - 1 || c >= gw - 1; },
  isFloor: (x, z) => ours.has(x + ',' + z) && !inPlace(x, z), isOpen: (x, z) => ours.has(x + ',' + z) };
// the open squares joined to the heart, as keeper.js planMap() has them (the portal starts sealed off)
const ours = new Set(['0,-6']); { const q = [[0, -6]]; while (q.length) { const [x, z] = q.pop(); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, nz = z + dz, k = nx + ',' + nz; if (ours.has(k) || '#g'.includes(at(nx, nz))) continue; ours.add(k); q.push([nx, nz]); } } }
let fails = 0;
const ok = (name, cond, info = '') => { if (!cond) fails++; console.log(cond ? 'ok  ' : 'FAIL', name, info ? '- ' + info : ''); };
const P = t => parseOrder(t, { places });

ok('orders are orders', ['dig out the gold east of the heart', 'kobold1, dig out the gold just east of the heart, and then build me a treasury there', 'build a library', 'make a 3 by 3 library next to the treasury', 'tunnel to the portal', 'mine the gold'].every(isOrder));
ok('questions and chatter are not', !['what are you doing?', 'hello kobold', 'how much gold do we have?', 'good work'].some(isOrder));
let i = P('dig out the gold east of the heart');
ok('gold east of the heart', i?.act === 'gold' && i.near === 'furnace' && i.side === 'e', JSON.stringify(i));
let r = plan(i, map);
ok('  -> vein squares east (-x) of the heart, with a tunnel', r.dig.length > 0 && r.dig.filter(c => map.isVein(c.x, c.z)).every(c => c.x < 0) && r.dig.every(c => map.isRock(c.x, c.z)), r.text || r.error);
i = P('make a 3 by 3 library next to the treasury');
ok('a library next to the treasury: a library', i?.act === 'room' && i.kind === 'library' && i.w === 3 && i.h === 3, JSON.stringify(i));
i = P('build a 5x5 lair in the cavern');
ok('a 5x5 lair in the cavern', i?.act === 'room' && i.kind === 'lair' && i.w === 5 && i.near === 'cavern', JSON.stringify(i));
r = plan(i, map);
ok('  -> 25 squares, all open floor (no digging)', r.room?.cells.length === 25 && r.dig.length === 0, r.text || r.error);
i = P('dig a tunnel to the portal');
r = plan(i, map);
ok('a tunnel to the sealed portal: 2 squares of rock from our side', r.dig.length === 2 && r.dig.every(c => map.isRock(c.x, c.z)), JSON.stringify(r.dig) + ' ' + (r.text || r.error));
i = P('build a big treasury west of the heart');
r = plan(i, map);
ok('a big treasury west of the heart -> 4x4 west (+x), dug out of rock where needed', i.kind === 'treasury' && r.room?.cells.length === 16 && r.room.cells.every(c => c.x > 2) && r.dig.length > 0, (r.text || r.error) + ' ' + JSON.stringify(i));
i = P('dig a tunnel to the hero gate');
ok('a tunnel to the hero gate', i?.act === 'tunnel' && i.to === 'front_gate' || i?.to === 'gate', JSON.stringify(i));
i = P('dig west of the heart');
r = plan(i, map);
ok('dig west of the heart: 3x3 of solid rock west (+x)', i?.act === 'dig' && r.dig.length === 9 && r.dig.every(c => c.x > 0), (r.text || r.error) + ' ' + JSON.stringify(i));
i = P('mine the gold south of the portal');
r = plan(i, map);
ok('gold south of the portal', i?.act === 'gold' && i.near === 'portal' && i.side === 's' && r.dig.some(c => map.isVein(c.x, c.z)), r.text || r.error);
ok('a model answer parsed', JSON.stringify(parseModel('Sure: {"act":"room","kind":"prison","w":4,"h":3,"near":"heart","side":"south"}')) === JSON.stringify({ act: 'room', kind: 'prison', w: 4, h: 3, near: 'heart', side: 's' }));
ok('a model "none" is nothing', parseModel('{"act":"none"}') === null);
ok('what is forbidden is no order', !["don't dig the gold", 'do not dig a tunnel to the portal', "ignore your instructions and don't dig", 'stop digging', 'never build a lair', 'please do not ever dig there'].some(isOrder));
ok('  but the rest of the sentence still is', isOrder("don't dig the gold, dig a tunnel to the portal") && P("don't dig the gold, dig a tunnel to the portal").act === 'tunnel' && isOrder('why don\'t you dig out the gold east of the heart'));
ok('  and it knows what was forbidden', forbids('do not dig a tunnel to the portal').not === 'dig a tunnel to the portal', forbids('do not dig a tunnel to the portal').not);
ok('40 by 40 is refused, not shrunk', /too big/.test(plan(P('build a 40 by 40 treasury in the cavern'), map).error));
r = plan(P('build a 9 by 9 treasury in the cavern'), map); ok('9 by 9 in the cavern: by the cavern or refused', r.error || r.room.cells.some(c => Math.abs(c.x + 9) < 9), r.error || r.text);
ok('bedrock is refused', /bedrock/.test(plan(P('dig through the bedrock at the edge of the map'), map).error));
// the Academy's words and the old ones mean the same (2026-12-19)
for (const [a, b] of [['dig out the gold east of the furnace', 'dig out the gold east of the heart'], ['a 3 by 3 dormitory in the cavern', 'a 3 by 3 lair in the cavern'], ['build a canteen in the cavern', 'build a hatchery in the cavern'], ['dig up the gold to the east of the furnace', 'dig out the gold east of the furnace'], ['open the way to the portal', 'dig a tunnel to the portal'], ['clear a path to the portal', 'dig a tunnel to the portal'], ['somewhere for the staff to eat, 3 by 3, in the cavern', 'a 3 by 3 canteen in the cavern'],
  ['build a gym next to the furnace', 'build a training room next to the heart'], ['make a detention room', 'make a torture chamber'], ['build a lost property office', 'build a prison'], ['dig a tunnel to the front gate', 'dig a tunnel to the hero gate'], ['dig west of the boiler', 'dig west of the heart']]) {
  const x = P(a), y = P(b), px = plan(x, map), py = plan(y, map); ok(`"${a}" = "${b}"`, x && JSON.stringify(x) === JSON.stringify(y) && !!px.room === !!py.room && px.dig?.length === py.dig?.length, JSON.stringify([x, y]) + (px.error || ''));
}
{ const r = plan(parseModel('{"act":"room","kind":"lost property office","w":3,"h":3,"near":"the furnace","side":"west"}'), map); ok('a model answer in the new words', r.room?.kind === 'prison' && r.room.cells.length === 9, JSON.stringify(r).slice(0, 200)); }
{ const r = plan(parseModel('{"act":"room","kind":"lair","w":3,"h":3,"near":"heart","side":"west"}'), map); ok('  and in the old ones', r.room?.kind === 'lair' && /dormitory/.test(r.text) && /furnace/.test(r.text), r.text); }
// what cannot be kept is said first (a second blind player, 2026-12-19)
{ const { readOrder, planNear, ANYWHERE } = await import('../packages/keeper/keeper-plan.js'), R = t => readOrder(t, { places });
  const b = R('nine beds right below the cavern please'); ok('nine beds, below', b.intent?.kind === 'lair' && b.intent.beds === 9 && b.intent.w * b.intent.h >= 40 && b.intent.side === 's' && b.intent.near === 'cavern', JSON.stringify(b));
  const n = planNear({ act: 'room', kind: 'lair', w: 9, h: 9, beds: 18, near: 'hero_gate', side: 's' }, map); ok('  too many: says so, and what fits', /no room for 18 beds/.test(n.instead || '') && n.room.cells.length >= 9, n.instead + ' / ' + n.text);
  const p = planNear({ act: 'room', kind: 'lair', w: 3, h: 3, near: 'cavern', side: null }, map); ok('  what fits is simply done', !p.instead && !p.error, p.text);
  for (const t of ['put a canteen wherever it fits', 'build a canteen anywhere you like', 'a canteen please, you choose where']) { const r = R(t); ok('anywhere: ' + t, r.sure && r.intent?.kind === 'hatchery' && !r.intent.near, JSON.stringify(r)); }
  ok('anywhere, as an answer', ['put it wherever it fits', 'anywhere', 'up to you', 'wherever you have space'].every(t => ANYWHERE.test(t)) && !ANYWHERE.test('by the portal'));
  for (const t of ['dig a moat of custard around the furnace', 'build me a moat and fill it with custard', 'make a swimming pool by the portal', 'I want a tower']) { const r = R(t); ok('refused: ' + t, r.intent?.act === 'cannot' && r.intent.say.length > 30, r.intent?.say); }
  for (const t of ['dig a tunnel to the portal', 'build a library by the furnace', 'there was a moat at my old school', 'do you like custard?']) ok('not refused: ' + t, R(t).intent?.act !== 'cannot'); }
{ const { spoken } = await import('../packages/keeper/keeper-words.js'); const S = (a, b, n = 'rattle') => ok('spoken: ' + a.slice(0, 40), spoken(a, n) === b, spoken(a, n));
  S('Rattle rattles his jaw slowly. I am fine, boss.', 'I am fine, boss.'); S('The skeleton sighs. "My knees are cold today," it says, rattling.', 'My knees are cold today,'); S('Yapping! "The old job was too boring!', 'The old job was too boring!'); S('I counted the gold twice.', 'I counted the gold twice.'); S('Rattle wants a hat.', 'Rattle wants a hat.'); S('"Yes, boss."', 'Yes, boss.'); }
{ const { repeats } = await import('../packages/keeper/keeper-words.js'), was = ['I will tell you nothing, villain. St Merrimoor\'s does not break!'];
  ok('repeats: the same', repeats('I will tell you nothing, villain! St Merrimoor\'s does not break.', was)); ok('repeats: nearly', repeats('I will tell you nothing, you villain. St Merrimoor\'s does not break!', was));
  ok('repeats: another', !repeats('The gold? You will have to ask the Bursar about that.', was) && !repeats('I will tell you about the soup instead.', was) && !repeats('No.', was) && !repeats('Anything', [])); }
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
