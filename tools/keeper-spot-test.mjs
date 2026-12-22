// keeper-spot-test.mjs: plain words to a spot, without a model (packages/keeper/keeper-spot.js by rulesOrder), on the dungeons of tools/qa/place-lib.mjs.   node tools/keeper-spot-test.mjs
import { dungeon } from './qa/place-lib.mjs';
import * as P from '../packages/keeper/keeper-place.js';
import { tidy, clauses } from '../packages/keeper/keeper-spot.js';
let n = 0, bad = 0; const ok = (what, c, got = '') => { n++; if (!c) { bad++; console.log('FAIL', what, got); } };
const E = dungeon('early'), M = dungeon('middle'), L = dungeon('late'), at = (m, id) => m.places.find(p => p.id === id || p.kind === id), go = (t, m) => P.rulesOrder({ text: t, map: m }), box = p => P.boxOf(P.cellsOf(p));
const is = (t, m, f) => { const r = go(t, m), b = r.plans.map(box); let c = false; try { c = f(b, r); } catch {} ok(t, c, JSON.stringify([b, r.ask])); };   // (west is +x, south is +z)
const cave = m => at(m, 'cavern'), wide = b => b.x1 - b.x0 + 1, tall = b => b.z1 - b.z0 + 1;
// a part of a place, with and without the word corner
is('Build a lost property office in the top right bit of the cavern, 2 by 2', E, ([b]) => b.x0 - cave(E).x0 < 3 && b.z0 - cave(E).z0 < 3);
is('dormitory at the very bottom of the cavern, 5 wide 2 deep', E, ([b]) => b.z1 === cave(E).z1 && wide(b) === 5 && tall(b) === 2);
is('a 3x3 library in the west of the cavern', E, ([b]) => cave(E).x1 - b.x1 < 2);
is('workshop in the furnace room right hand side, 2 wide 5 high', L, ([b]) => b.x1 < at(L, 'heart').x0 && wide(b) === 2 && tall(b) === 5);
// beside another, and "it"
is('a dormitory 3x3 to the left of the treasury and a canteen 3x3 to the right of it', E, ([a, b]) => a.x0 > at(E, 'treasury').x1 && b.x1 < at(E, 'treasury').x0);
is('I want books. A reading room, 3x3, right next to the dormitory in the big cave, on its east side', M, ([b]) => M.places.some(p => p.kind === 'lair' && b.x1 === p.x0 - 1));
// a way between two rooms is no new room; a trap in the passage to a cave
is('ok idiots listen. tunnel from the canteen DOWN to the detention room. straight line. got it?', L, (b, r) => r.plans.length === 1 && !r.plans[0].room && r.plans[0].to);
is('trap in the tunnel between the cavern and the mushroom cave', L, (b, r) => r.plans.length === 1 && r.plans[0].trap);
// two sorts of job in one line
is('widen the treasury two to the left, and then dig out the gold just west of the cavern', M, (b, r) => r.plans.length === 2 && r.plans[0].grow && r.plans[1].gold);
is('make the tresury bigger, one more row on the bottom', E, (b, r) => r.plans[0].grow);
// gold by what it touches; a hall with no name yet
is('dig out the gold next to the cavern, the 2 bits on the left wall', E, (b, r) => r.plans[0].gold && b[0].x0 >= cave(E).x1);
is('dig out a new room in the rock to the left of the portal, 4x4, with a way in from the portal', E, (_, r, b = P.boxOf(r.plans[0].area)) => b.x0 > at(E, 'portal').x1 && wide(b) === 4 && tall(b) === 4);
is('on the right side of the treasury a canteen, and a dormitory on the left side of the treasury', E, (b, r) => r.plans.length === 2);
is('put a 3x3 workshop in the middle of the portal room', L, (b, r) => r.plans.length === 1 && P.describe(r.plans[0], L, 'portal').includes('beside the portal'));
is('dig out the two gold bits on the left wall of the cavern', M, (b, r) => r.plans[0].gold && r.plans[0].gold.length < 8 && b[0].x0 >= cave(M).x1);
is('the canteen is too small!! make it 3 wide and 5 tall, going up', M, (b, r) => r.plans[0].grow && r.plans[0].room.cells.length === 6);
is('dig a 3x3 hole left of the portal and put a detention room in it, that way the screaming is far from the beds', M, ([b]) => b.x0 > at(M, 'portal').x1);
is('library north of the furnace', E, ([b]) => b.z1 < at(E, 'heart').z0 && b.x0 <= at(E, 'heart').x1 && b.x1 >= at(E, 'heart').x0);
is('gym to the right of the portal, in the rock before you get to the library', L, ([b]) => b.x1 < at(L, 'portal').x0 && b.z0 <= at(L, 'portal').z1 && b.z1 >= at(L, 'portal').z0);
is('dig out the 2 gold on top of the canteen and dont eat any this time', L, (b, r) => r.plans.length === 1 && r.plans[0].gold && b[0].z0 < at(L, 'hatchery').z0);
is('get me that gold up by the top left corner of the furnace!! all 5 of it', E, (b, r) => r.plans[0].gold && b[0].x1 > at(E, 'heart').x1);
is('trap at the south exit of the cavern, in the narrow bit going down to the mushrooms', L, (b, r) => r.plans[0].trap && b[0].z0 > cave(L).z1);
is('Dormitory between the furnace and the portal, on the left of the passage that joins them. Three by three will do.', M, (b, r) => r.plans.length === 1 && r.plans[0].room?.kind === 'lair');
is('Build a canteen, 3x3, right of the treasury with a gap between them', E, ([b]) => b.x1 === at(E, 'treasury').x0 - 2);
is('a canteen please, 3 by 3, leave one empty square between it and the treasury, on the right hand side of the treasury', E, ([b]) => b.x1 === at(E, 'treasury').x0 - 2);
is('another dormitory, 3x3, straight under the treasury', E, ([b], r) => b.z0 === at(E, 'treasury').z1 + 1 && r.fits);
ok('misspelt', tidy('a dormitry by the furnce', E) === 'a dormitory by the furnace', tidy('a dormitry by the furnce', E)); ok('left alone', tidy('a library for the portly orc', E) === 'a library for the portly orc');
ok('two jobs', clauses('put a gym in the corner, and a trap by the front gate').length === 2); ok('one job', clauses('dig between the furnace and the portal').length === 1);
console.log(`keeper-spot: ${n - bad}/${n}`); process.exit(bad ? 1 : 0);
