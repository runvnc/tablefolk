// place-lib.mjs: three dungeons of Apprentice of Malice with no game, for orders that name a place (place-eval.mjs, keeper-place-test.mjs)
import fs from 'node:fs';
const scn = JSON.parse(fs.readFileSync(new URL('../../scenarios/keeper-lair.json', import.meta.url))), G = scn.grid, H = G.length, W = G[0].length, cx = Math.floor((W - 1) / 2), cz = Math.floor((H - 1) / 2);
export const COST = { treasury: 4, lair: 3, hatchery: 4, training: 4, library: 5, workshop: 5, prison: 4, torture: 6 };
// rooms [kind, x0, z0, w, h] (west is +x), dug: [x0, z0, w, h] rectangles of rock that is gone, marks: not built yet
const D = {
  early: { dug: [[-4, -6, 2, 1]], rooms: [['treasury', -10, -6, 3, 3]], things: [['some mushrooms', -12, -1], ['a boulder', -6, 1]] },
  middle: { dug: [[-4, -6, 2, 1], [0, -3, 1, 2], [3, -6, 2, 1], [0, -10, 3, 2]], rooms: [['treasury', -9, -5, 3, 3], ['lair', -7, -9, 3, 3], ['hatchery', -13, -5, 3, 3], ['prison', -10, -1, 3, 3], ['lair', 0, -10, 3, 2]], marks: [['torture', -13, 0, 3, 2]], things: [['some mushrooms', -13, -1], ['a boulder', -3, -6]] },
  late: { dug: [[-4, -6, 2, 1], [0, -3, 1, 2], [3, -8, 4, 4], [3, 0, 3, 1], [5, 1, 3, 4], [0, 2, 1, 3], [-9, 3, 1, 4], [-12, 5, 4, 4]], rooms: [['treasury', -7, -9, 3, 3], ['lair', -10, -5, 3, 3], ['hatchery', 4, -8, 3, 3], ['prison', -13, -1, 3, 3], ['torture', 5, 2, 3, 3], ['library', -7, -1, 3, 3]], marks: [['dig', 0, 5, 2, 1]], things: [['some mushrooms', -12, 8], ['a boulder', 3, -5]] },
};
export function dungeon(name) {
  const d = D[name], at = (x, z) => G[z + cz]?.[cx - x] ?? '#', inR = ([x0, z0, w, h], x, z) => x >= x0 && x < x0 + w && z >= z0 && z < z0 + h, dug = (x, z) => d.dug.some(r => inR(r, x, z)), edge = (x, z) => { const c = cx - x, r = z + cz; return c <= 0 || r <= 0 || c >= W - 1 || r >= H - 1; };
  const isRock = (x, z) => '#g'.includes(at(x, z)) && !dug(x, z), kindAt = (x, z) => d.rooms.find(([, ...r]) => inR(r, x, z))?.[0] || null, places0 = scn.places.map(p => ({ id: p.id, kind: p.kind, x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1 })), fixed = (x, z) => places0.some(p => p.kind !== 'cavern' && x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1);
  const ours = new Set(), q = [[0, -6]]; ours.add('0,-6'); while (q.length) { const [x, z] = q.pop(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (x + a) + ',' + (z + b); if (!ours.has(k) && !isRock(x + a, z + b) && !edge(x + a, z + b)) { ours.add(k); q.push([x + a, z + b]); } } }
  const cells = ([x0, z0, w, h]) => Array.from({ length: w * h }, (_, i) => ({ x: x0 + i % w, z: z0 + Math.floor(i / w) })), LABEL = { lair: 'dormitory', hatchery: 'canteen', treasury: 'treasury', training: 'gym', library: 'library', workshop: 'workshop', prison: 'lost property office', torture: 'detention room' };
  const marks = (d.marks || []).map(([kind, ...r]) => ({ kind, name: kind === 'dig' ? 'some rock to dig' : 'the ' + LABEL[kind], cells: cells(r) })), seen = {};
  const places = places0.concat(d.rooms.filter(r => r[3] * r[4] > 2).map(([kind, x0, z0, w, h]) => { const n = seen[kind] = (seen[kind] || 0) + 1; return { id: LABEL[kind] + (n > 1 ? ' ' + n : ''), kind, x0, x1: x0 + w - 1, z0, z1: z0 + h - 1 }; }));
  return { name, places, marks, things: d.things.map(([name, x, z]) => ({ name, x, z })), bounds: { x0: cx - W + 1, x1: cx, z0: -cz, z1: H - 1 - cz }, isRock, isVein: (x, z) => at(x, z) === 'g' && !dug(x, z), isEdge: edge, isOpen: (x, z) => ours.has(x + ',' + z) && !(x === 0 && z === -6), isFloor: (x, z) => ours.has(x + ',' + z) && !kindAt(x, z) && !fixed(x, z), isSealed: (x, z) => !isRock(x, z) && !edge(x, z) && !ours.has(x + ',' + z) && !fixed(x, z), roomKind: kindAt, reserved: (x, z, kind) => marks.some(m => m.kind !== 'dig' && m.kind !== kind && m.cells.some(c => c.x === x && c.z === z)), isTrap: () => false, cost: COST, labels: LABEL };
}
export const DUNGEONS = Object.keys(D);
