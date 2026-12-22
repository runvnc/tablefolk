// keeper-place.js: where an order goes (2026-12-20). A player gave 24 orders in plain words and 6 were done as said: the words were
// matched against rules, squares that could not be used were dropped without a word, and the answer repeated the request.
// Now a brain that acts sees the dungeon as a small map and answers with a kind and a rectangle of squares; code only checks that it can
// be built and reached and that it lies where the plain words say, and sends the reason back once. What is said afterwards is written
// from the squares (describe), for every brain. keeper.js shows the place before it is marked; shift() moves it by word.
//   No game in it: tools/keeper-place-test.mjs, and with a model tools/qa/place-eval.mjs.
// map: keeper.js planMap() { bounds, places, isRock, isVein, isEdge, isOpen, isFloor, reserved, isTrap } + { roomKind(x, z), marks: [{ name, cells, done }], things: [{ name, x, z }] }
//   drawMap(map, { me, ghost }) -> { text, toCell(c, r), toCR(x, z) }        facts(map, M) -> lines      veinsOf(map) -> [[cells]]
//   placePrompt({ map, text, kinds: [{ id, label, cost }], gold, me, past, ghost, dig }) -> messages
//   readPlace(raw, map, kinds) -> { jobs: [{ act, ... }], ask, say } | null       (numbers of the map turned into squares)
//   solve(job, map) -> { dig, room, trap } | { error }                            (what there is to do, rock and the way to it included)
//   against(job, plan, map, text) -> '' | why it is not what the words say
//   describe(plan, map, ref) -> "a 3×3 library just east of the treasury (2 squares to dig first)"
//   shift(plan, text, map, ref) -> { plan } | { error } | null (the words move nothing)
//   mentionsPlace(text, map) -> bool
import { ROOM_LABEL } from './keeper-words.js';
import { unpraised, nearIn, sideOf, sizeOf, cornerOf, kindIn, digWay, planNear } from './keeper-plan.js';
import { readLine } from './keeper-ask.js';
import { whereIn } from './keeper-where.js';
import { tidy, clauses, roomSpot, trapSpot, trapOnWay, goldSpot, endsIn } from './keeper-spot.js';

const K = (x, z) => x + ',' + z, KINDS = Object.keys(ROOM_LABEL), CH = { lair: 'L', hatchery: 'F', treasury: 'T', training: 'R', library: 'B', workshop: 'W', prison: 'J', torture: 'Q' };
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1]], nameOf = p => ROOM_LABEL[p.kind] || ({ heart: 'furnace', hero_gate: 'front gate', board: 'notice board', cavern: 'cavern', portal: 'portal' }[p.kind]) || String(p.id).replace(/_/g, ' ');
export const boxOf = cells => ({ x0: Math.min(...cells.map(c => c.x)), x1: Math.max(...cells.map(c => c.x)), z0: Math.min(...cells.map(c => c.z)), z1: Math.max(...cells.map(c => c.z)) });
const mid = b => ({ x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 }), gapTo = (cells, p) => Math.min(...cells.map(c => Math.max(p.x0 - c.x, c.x - p.x1, p.z0 - c.z, c.z - p.z1, 0)));
const rect = (x0, z0, w, h) => { const out = []; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push({ x: x0 + i, z: z0 + j }); return out; };
const size = cells => { const b = boxOf(cells), w = b.x1 - b.x0 + 1, h = b.z1 - b.z0 + 1; return w * h === cells.length ? `${w}×${h}` : ''; };
const a = w => (/^(?:8|11|18)|^[aeiou]/i.test(w) ? 'an ' : 'a ') + w, plural = n => `${n} square${n === 1 ? '' : 's'}`;
// eight winds, as the player sees them: north is up (-z), east is right (-x)
export function wind(from, to, slack = .42) { const e = -(to.x - from.x), s = to.z - from.z, d = Math.hypot(e, s); if (d < .01) return ''; const ns = Math.abs(s) / d > slack ? (s < 0 ? 'north' : 'south') : '', ew = Math.abs(e) / d > slack ? (e > 0 ? 'east' : 'west') : ''; return ns && ew ? `${ns}-${ew}` : ns || ew; }
export function veinsOf(map) {
  const B = map.bounds, seen = new Set(), out = [];
  for (let z = B.z0; z <= B.z1; z++) for (let x = B.x1; x >= B.x0; x--) { if (!map.isVein(x, z) || !map.isRock(x, z) || map.isEdge(x, z) || seen.has(K(x, z))) continue; const g = [], q = [{ x, z }]; seen.add(K(x, z)); while (q.length) { const c = q.pop(); g.push(c); for (const [dx, dz] of NB) { const n = { x: c.x + dx, z: c.z + dz }; if (!seen.has(K(n.x, n.z)) && map.isVein(n.x, n.z) && map.isRock(n.x, n.z) && !map.isEdge(n.x, n.z)) { seen.add(K(n.x, n.z)); q.push(n); } } } out.push(g); }
  return out;
}
export function drawMap(map, { me = null, ghost = null } = {}) {
  const { x0, x1, z0, z1 } = map.bounds, n = x1 - x0 + 1, marked = new Map(), G = new Set((ghost || []).map(c => K(c.x, c.z)));
  for (const m of map.marks || []) for (const c of m.cells) marked.set(K(c.x, c.z), m.kind === 'dig' || !m.kind ? '*' : (CH[m.kind] || '*').toLowerCase());
  const at = (x, z) => map.places.find(p => ['heart', 'portal', 'hero_gate'].includes(p.kind) && x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1), out = [];
  out.push('     ' + Array.from({ length: n }, (_, c) => c >= 10 ? Math.floor(c / 10) : ' ').join('')); out.push('     ' + Array.from({ length: n }, (_, c) => c % 10).join(''));
  for (let z = z0; z <= z1; z++) { let r = ''; for (let x = x1; x >= x0; x--) { const k = K(x, z), rock = map.isRock(x, z), room = !rock && map.roomKind?.(x, z), f = !rock && !room && at(x, z);
    r += me && me.x === x && me.z === z ? '@' : G.has(k) ? '?' : rock ? map.isEdge(x, z) ? 'X' : marked.get(k) || (map.isVein(x, z) ? '$' : '#') : room ? CH[room] || 'r' : marked.get(k) || (f ? { heart: 'H', portal: 'P', hero_gate: 'G' }[f.kind] : map.isSealed?.(x, z) ? ',' : map.isFloor(x, z) ? '.' : 'o'); } out.push(String(z - z0).padStart(3) + '  ' + r); }
  return { text: out.join('\n'), toCell: (c, r) => ({ x: x1 - Math.round(c), z: z0 + Math.round(r) }), toCR: (x, z) => [x1 - Math.round(x), Math.round(z) - z0] };
}
// the passages: floor one square wide, and what it leads to ("a trap in the passage between the furnace and the cavern": a brain put it in
// the cavern, not knowing which dots are a corridor). -> [{ cells, ends: [place, ...] }]
export function passagesOf(map) {
  const B = map.bounds, at = (x, z) => map.places.find(p => ['heart', 'portal', 'hero_gate'].includes(p.kind) && x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1), shut = (x, z) => map.isRock(x, z) || map.isEdge(x, z), thin = (x, z) => !shut(x, z) && !map.roomKind?.(x, z) && !at(x, z) && (shut(x + 1, z) && shut(x - 1, z) || shut(x, z + 1) && shut(x, z - 1)), seen = new Set(), out = [];
  for (let z = B.z0; z <= B.z1; z++) for (let x = B.x1; x >= B.x0; x--) { if (seen.has(K(x, z)) || !thin(x, z)) continue; const g = [], q = [{ x, z }]; seen.add(K(x, z)); while (q.length) { const c = q.shift(); g.push(c);
    // (its corners, open on two sides that are not opposite, belong to it)
    for (const [dx, dz] of NB) { const n = { x: c.x + dx, z: c.z + dz }, k = K(n.x, n.z); if (seen.has(k) || shut(n.x, n.z) || map.roomKind?.(n.x, n.z) || at(n.x, n.z)) continue; const ways = NB.filter(([ex, ez]) => !shut(n.x + ex, n.z + ez)).length; if (thin(n.x, n.z) || ways === 2 && !map.places.some(p => p.kind === 'cavern' && n.x >= p.x0 && n.x <= p.x1 && n.z >= p.z0 && n.z <= p.z1)) { seen.add(k); q.push(n); } } }
    const ends = map.places.filter(p => p.kind !== 'spot' && p.kind !== 'board' && gapTo(g, p) <= 1); out.push({ cells: g, ends }); }
  return out;
}
const along = (b, p) => { const t = [b.z1 <= p.z0 + 1 ? 'top' : b.z0 >= p.z1 - 1 ? 'bottom' : '', b.x0 >= p.x1 - 1 ? 'left' : b.x1 <= p.x0 + 1 ? 'right' : ''].filter(Boolean); return t.length ? `at the ${t.join(' and ')} wall of the ${nameOf(p)}` : ''; };
const span = (M, b) => { const [c0, r0] = M.toCR(b.x1, b.z0), [c1, r1] = M.toCR(b.x0, b.z1); return `columns ${c0}-${c1}, rows ${r0}-${r1}`; };
export function facts(map, M) {
  const heart = map.places.find(p => p.kind === 'heart'), L = map.places.filter(p => p.kind !== 'spot').map(p => `- ${nameOf(p)}: ${span(M, p)}`);
  veinsOf(map).forEach((g, i) => L.push(`- gold vein ${i + 1}: ${plural(g.length)}, ${span(M, boxOf(g))}${heart ? `, ${wind(mid(heart), mid(boxOf(g)))} of the furnace, ${gapTo(g, heart)} squares from it` : ''}${(w => w ? `; ${w}` : '')(map.places.filter(p => p.kind === 'cavern' && gapTo(g, p) <= 2).map(p => along(boxOf(g), p))[0])}`));
  passagesOf(map).forEach(p => L.push(`- a passage, one square wide${p.ends.length > 1 ? `, between the ${p.ends.map(nameOf).join(' and the ')}` : p.ends.length ? `, from the ${nameOf(p.ends[0])}${p.cells.length > 1 ? ' to a dead end' : ''}` : ''}: ${p.cells.slice(0, 12).map(c => `[${M.toCR(c.x, c.z)}]`).join(' ')}`));
  (map.marks || []).forEach((m, i) => L.push(`- mark ${i + 1} (work not finished): ${m.name}, ${span(M, boxOf(m.cells))}`));
  for (const t of (map.things || []).slice(0, 14)) { const [c, r] = M.toCR(t.x, t.z); L.push(`- ${t.name}: column ${c}, row ${r}`); }
  return L;
}
export function placePrompt({ map, text, kinds, gold = 0, me = null, name = 'a kobold', past = [], ghost = null, dig = true, note = '' }) {
  const M = drawMap(map, { me, ghost: ghost?.cells });
  return [{ role: 'system', content: 'You read a boss\'s orders to the kobolds of a dungeon against a map, and say exactly where the work goes. You answer with one JSON object only.' }, { role: 'user', content: `The dungeon. Columns are numbered above, rows at the left. North is up (smaller rows), south is down, west is left (smaller columns), east is right.
${M.text}

# rock   $ rock with gold in it   X bedrock, never to be dug   * marked to be dug   . open floor of our dungeon, free   , open floor not joined to ours yet   o something stands there (a torch, mushrooms): no room on it   H furnace   P portal   G front gate${Object.entries(CH).map(([k, c]) => `   ${c} ${ROOM_LABEL[k]}`).join('')}   (small letter: marked, not built yet)${me ? '   @ the kobold spoken to' : ''}${ghost ? '   ? shown to the boss now, not agreed yet' : ''}
Where things are:
${facts(map, M).join('\n')}
${me ? `- you are ${name}, the kobold spoken to (@): column ${M.toCR(me.x, me.z)[0]}, row ${M.toCR(me.x, me.z)[1]}${me.facing ? `, facing ${me.facing}` : ''}\n` : ''}Rooms that can be built now: ${kinds.map(k => `${k.label} (${k.cost} gold a square)`).join(', ') || 'none'}. Gold: ${gold}.${dig ? '' : ' Digging is not allowed yet.'}
${ghost ? `Shown to the boss at this moment as "?", waiting for a yes: ${ghost.text}, ${span(M, boxOf(ghost.cells))}. If the boss now wants it elsewhere or of another size, give the whole job again in its new place.\n` : ''}${past.length ? `Before this:\n${past.map(p => `boss: "${p.order}"\nkobolds: "${p.reply}"`).join('\n')}\n` : ''}
The boss says: "${String(text).slice(0, 400)}"

Jobs you can give:
{"job": "room", "kind": "<room>", "columns": [first, last], "rows": [first, last]}   a rectangle. A room with no size said is 3 by 3. Put it on free floor (.) unless the words ask for rock; never on another room, nor on H, P or G: those rooms are full, so "in the furnace room" means right beside it.
{"job": "dig", "columns": [first, last], "rows": [first, last]}   rock to clear
{"job": "gold", "veins": [numbers]}   dig out those veins (the way to them is dug too)
{"job": "tunnel", "to": "<place>" or [column, row], "from": "<place>" or [column, row], or null}   a way through the rock, also where there is a longer way round already. Always give "from" when the words name a start
{"job": "trap", "at": [[column, row], ...]}   on free floor. "In the corridor", "on the path", "outside the gate": squares of the passage that is meant, from the list
{"job": "bigger", "kind": "<room>", "columns": [first, last], "rows": [first, last]}   a room that stands, with its new rectangle
{"job": "cancel", "marks": [numbers]}   take marks off
How to place: "east of the treasury" is a rectangle whose first column is just after the treasury's last column, in about the same rows; "in the east of the cavern" is inside the cavern's columns and rows, at their high end; "next to" touches or nearly touches. Work out the columns and rows from the numbers above, then check on the map that every square is free. "As far as possible from the gate" is the free floor with the biggest difference in columns and rows from it. Give only the jobs that were asked for: no digging of your own, the rock of a room and the way to it are dug anyway.

Answer: {"where": "<the columns and rows of the place named, and which side of it>", "jobs": [the jobs, in the order said; [] when no work is asked for], "ask": "<a question, only when you cannot tell what is wanted; when no place was said, choose a good free one yourself and do not ask; else empty>", "say": "<an answer to whatever else the boss said to you, in character, one short sentence; nothing about the work; empty if there was nothing else>"}${note ? `\n\nYour last answer was sent back: ${note}\nGive the whole answer again, put right. If the boss's words really mean what you gave, give it again as it was.` : ''}` }];
}
const placeAt = (c, map) => map.places.filter(p => p.kind !== 'spot' && c.x >= p.x0 - 1 && c.x <= p.x1 + 1 && c.z >= p.z0 - 1 && c.z <= p.z1 + 1).sort((p, q) => (p.x1 - p.x0) * (p.z1 - p.z0) - (q.x1 - q.x0) * (q.z1 - q.z0))[0] || null;
const kindOf = s => { const t = String(s || '').toLowerCase().replace(/_/g, ' ').trim(); return KINDS.includes(t) ? t : KINDS.find(k => ROOM_LABEL[k].toLowerCase() === t) || kindIn(t); };
export function readPlace(raw, map) {
  const m = String(raw || '').match(/\{[\s\S]*\}/); let o = null; try { o = m && JSON.parse(m[0]); } catch { try { o = JSON.parse(m[0].replace(/,\s*([\]}])/g, '$1')); } catch {} } if (!o || typeof o !== 'object') return null;
  const M = drawMap(map), V = veinsOf(map), num = v => Array.isArray(v) ? v.map(Number).filter(Number.isFinite) : Number.isFinite(+v) && v !== null ? [+v] : [], jobs = [];
  const area = j => { const c = num(j.columns), r = num(j.rows); if (!c.length || !r.length) return null; const A = M.toCell(Math.max(...c), Math.min(...r)), Z = M.toCell(Math.min(...c), Math.max(...r)), w = Z.x - A.x + 1, h = Z.z - A.z + 1; return w * h > 64 ? null : rect(A.x, A.z, w, h); };
  for (const j of (Array.isArray(o.jobs) ? o.jobs : o.jobs ? [o.jobs] : o.job ? [o] : []).slice(0, 5)) {
    const act = String(j?.job || '').toLowerCase();
    if (act === 'room' || act === 'bigger') { const cells = area(j), kind = kindOf(j.kind); jobs.push(cells && kind ? { act, kind, cells } : { act: 'bad', why: kind ? 'that rectangle is missing or far too big' : `there is no room called "${j.kind}"` }); }
    else if (act === 'dig') { const cells = area(j); jobs.push(cells ? { act, cells } : { act: 'bad', why: 'that rectangle is missing or far too big' }); }
    else if (act === 'gold') { const v = num(j.veins).filter(n => V[n - 1]); jobs.push(v.length ? { act, cells: v.flatMap(n => V[n - 1]), veins: v.length } : { act: 'bad', why: 'there is no gold vein with that number' }); }
    else if (act === 'tunnel') { const pt = Array.isArray(j.to) && j.to.length >= 2 ? M.toCell(+j.to[0], +j.to[1]) : null, at = pt && placeAt(pt, map), t = pt ? at && at.kind !== 'cavern' ? { to: at.id } : { cells: [pt] } : { to: nearIn(String(j.to || ''), map.places) }; jobs.push(t.cells || t.to ? { act, ...t, from: typeof j.from === 'string' ? nearIn(j.from, map.places) : Array.isArray(j.from) ? placeAt(M.toCell(+j.from[0], +j.from[1]), map)?.id || null : null } : { act: 'bad', why: `there is no place called "${j.to}"` }); }
    else if (act === 'trap') { const c = (Array.isArray(j.at) ? Array.isArray(j.at[0]) ? j.at : [j.at] : []).filter(q => Array.isArray(q) && q.length > 1).map(q => M.toCell(+q[0], +q[1])); jobs.push(c.length ? { act, cells: c.slice(0, 8) } : { act: 'bad', why: 'the squares for the trap are missing' }); }
    else if (act === 'cancel') { const v = num(j.marks).filter(n => (map.marks || [])[n - 1]); jobs.push(v.length ? { act, marks: v.map(n => map.marks[n - 1]) } : { act: 'bad', why: 'there is no mark with that number' }); }
  }
  const str = v => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 220) : '';
  return { jobs, ask: str(o.ask), say: str(o.say), where: str(o.where) };
}
// the rock of it, reached from our own floor: the way there is dug too when it is short
function dug(cells, map, most = 5) {
  const rock = cells.filter(c => map.isRock(c.x, c.z)), set = new Set(rock.map(c => K(c.x, c.z))), ours = c => map.isOpen(c.x, c.z), start = cells.filter(c => ours(c) || NB.some(([x, z]) => ours({ x: c.x + x, z: c.z + z })));
  if (!cells.length) return { dig: [] };
  const flood = from => { const seen = new Set(from.map(c => K(c.x, c.z))), q = from.slice(), all = new Set(cells.map(c => K(c.x, c.z))); while (q.length) { const c = q.shift(); for (const [x, z] of NB) { const k = K(c.x + x, c.z + z); if (all.has(k) && !seen.has(k)) { seen.add(k); q.push({ x: c.x + x, z: c.z + z }); } } } return seen; };
  if (start.length && cells.every(c => flood(start).has(K(c.x, c.z)))) return { dig: rock };
  const way = digWay(map, cells); if (!way) return { error: 'no kobold can get there' }; const extra = way.filter(c => !set.has(K(c.x, c.z)));
  return extra.length > most ? { error: `nobody can get there: it is inside solid rock, ${plural(extra.length)} from the nearest floor of ours` } : { dig: [...extra, ...rock], way: extra.length };
}
export function solve(job, map) {
  const fixedAt = c => map.places.find(p => /^(?:heart|portal|hero_gate|board)$/.test(p.kind) && c.x >= p.x0 && c.x <= p.x1 && c.z >= p.z0 && c.z <= p.z1);
  const fault = c => map.isEdge(c.x, c.z) ? 'bedrock' : map.reserved?.(c.x, c.z, job.kind) ? 'a room that is marked already' : map.isRock(c.x, c.z) ? '' : map.roomKind?.(c.x, c.z) ? `the ${ROOM_LABEL[map.roomKind(c.x, c.z)] || 'another room'}` : map.isFloor(c.x, c.z) || map.isSealed?.(c.x, c.z) ? '' : fixedAt(c) ? `the ${nameOf(fixedAt(c))}` : (map.things || []).find(t => Math.abs(t.x - c.x) + Math.abs(t.z - c.z) < 2)?.name || 'something that stands there';
  const inWay = (bad, of) => { const w = [...new Set(bad.map(([, f]) => f))]; return { error: `${w.join(' and ')} ${w.length > 1 ? 'are' : 'is'} in the way there (${bad.length} of its ${of} squares)`, bad: bad.map(([c]) => c) }; };
  if (job.act === 'bad') return { error: job.why };
  if (job.act === 'room') { const bad = job.cells.map(c => [c, fault(c)]).filter(([, f]) => f); if (bad.length) return inWay(bad, job.cells.length); const d = dug(job.cells, map); return d.error ? d : { dig: d.dig, way: d.way || 0, room: { kind: job.kind, cells: job.cells } }; }
  if (job.act === 'bigger') { const bad = job.cells.map(c => [c, map.roomKind?.(c.x, c.z) === job.kind ? '' : fault(c)]).filter(([, f]) => f); if (bad.length) return inWay(bad, job.cells.length); const more = job.cells.filter(c => map.roomKind?.(c.x, c.z) !== job.kind); if (!more.length) return { error: 'that is no bigger than it is now' }; if (more.length === job.cells.length) return { error: `it does not touch the ${ROOM_LABEL[job.kind]} that stands` }; const d = dug(more, map); return d.error ? d : { dig: d.dig, way: d.way || 0, room: { kind: job.kind, cells: more }, grow: true }; }
  if (job.act === 'dig' || job.act === 'gold') { const rock = job.cells.filter(c => map.isRock(c.x, c.z) && !map.isEdge(c.x, c.z)); if (!rock.length) return { error: 'there is no rock there to dig: it is open, or bedrock' }; const groups = job.act === 'gold' ? split(rock) : [rock], all = new Map(); let way = 0; for (const g of groups) { const d = dug(g, map, job.act === 'gold' ? 22 : 5); if (d.error) return d; way += d.way || 0; for (const c of d.dig) all.set(K(c.x, c.z), c); } return { dig: [...all.values()], way, room: null, ...(job.act === 'gold' ? { gold: rock } : { area: job.cells }) }; }
  if (job.act === 'tunnel' && job.from && job.from !== job.to && (job.to || map.isOpen(job.cells[0].x, job.cells[0].z))) { const A = map.places.find(q => q.id === job.from), c0 = job.cells?.[0], Z = job.to ? map.places.find(q => q.id === job.to) : { ...(placeAt(c0, map) || { id: 'the place you named' }), x0: c0.x, x1: c0.x, z0: c0.z, z1: c0.z }, s = A && Z && straight(A, Z, map); if (s?.length) return { dig: s, room: null, to: nameOf(Z), from: nameOf(A) }; if (s) return { error: `there is a straight way from the ${nameOf(A)} to the ${nameOf(Z)} already` }; }
  if (job.act === 'tunnel') { const p = job.to && map.places.find(q => q.id === job.to); let goals = job.cells || rect(Math.floor(p.x0), Math.floor(p.z0), Math.ceil(p.x1) - Math.floor(p.x0) + 1, Math.ceil(p.z1) - Math.floor(p.z0) + 1); if (job.cells) goals = region(goals, map); if (goals.some(c => map.isOpen(c.x, c.z))) return { error: `the ${p ? nameOf(p) : 'place'} is open to the dungeon already` }; const q0 = p || map.places.find(q => goals.some(c => c.x >= q.x0 - 1 && c.x <= q.x1 + 1 && c.z >= q.z0 - 1 && c.z <= q.z1 + 1)); const way = digWay(map, goals, job.from && map.places.find(q => q.id === job.from)); return way?.length ? { dig: way, room: null, to: q0 ? nameOf(q0) : 'the place you named' } : { error: 'no way can be dug there' }; }
  if (job.act === 'trap') { const ok = job.cells.filter(c => map.isFloor(c.x, c.z) && !map.isTrap?.(c.x, c.z)), c = job.cells[0]; if (ok.length) return { dig: [], room: null, trap: ok }; if (map.isSealed?.(c.x, c.z)) return { error: 'that floor is not joined to our dungeon yet, so nobody can carry a trap there. It wants a tunnel first', hard: true }; for (let d = 1; d < 3; d++) for (let x = -d; x <= d; x++) for (let z = -d; z <= d; z++) if (map.isFloor(c.x + x, c.z + z) && !map.isTrap?.(c.x + x, c.z + z)) return { dig: [], room: null, trap: [{ x: c.x + x, z: c.z + z }] }; return { error: 'a trap goes on free floor, and none of those squares is' }; }
  if (job.act === 'cancel') return { cancel: job.marks, dig: [], room: null };
  return { error: 'that is no job we know' };
}
// the shortest way from one place to another through rock and floor alike, with few turns: the rock on it (null: none)
function straight(A, Z, map) {
  const inside = (p, x, z) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1, other = (x, z) => map.roomKind?.(x, z) && !inside(A, x, z) && !inside(Z, x, z) || map.places.some(p => p !== A && p !== Z && ['heart', 'portal', 'hero_gate'].includes(p.kind) && inside(p, x, z));
  const q = [], best = new Map(); for (const c of rect(Math.ceil(A.x0), Math.ceil(A.z0), Math.floor(A.x1) - Math.ceil(A.x0) + 1, Math.floor(A.z1) - Math.ceil(A.z0) + 1)) if (!map.isRock(c.x, c.z)) for (let d = 0; d < 4; d++) { best.set(K(c.x, c.z) + '|' + d, 0); q.push({ ...c, d, n: 0, up: null }); }
  while (q.length) { let i = 0; for (let k = 1; k < q.length; k++) if (q[k].n < q[i].n) i = k; const c = q.splice(i, 1)[0]; if (c.n > (best.get(K(c.x, c.z) + '|' + c.d) ?? 1e9)) continue;
    if (inside(Z, c.x, c.z) && !map.isRock(c.x, c.z)) { const out = []; for (let u = c; u; u = u.up) if (map.isRock(u.x, u.z)) out.push({ x: u.x, z: u.z }); return out.reverse(); }
    for (let d = 0; d < 4; d++) { const x = c.x + NB[d][0], z = c.z + NB[d][1]; if (map.isEdge(x, z) || other(x, z) || map.reserved?.(x, z)) continue; const n = c.n + 1 + (d === c.d ? 0 : .4) + (map.isRock(x, z) && inside(Z, x, z) ? 1 : 0), k = K(x, z) + '|' + d; if (n < (best.get(k) ?? 1e9) - 1e-9 && n < 60) { best.set(k, n); q.push({ x, z, d, n, up: c }); } } }
  return null;
}
// (a square of a sealed cave stands for the whole of that cave)
function region(cells, map) { const c = cells[0]; if (map.isRock(c.x, c.z) || map.isOpen(c.x, c.z)) return cells; const seen = new Map([[K(c.x, c.z), c]]), q = [c]; while (q.length && seen.size < 200) { const a = q.pop(); for (const [x, z] of NB) { const n = { x: a.x + x, z: a.z + z }, k = K(n.x, n.z); if (!seen.has(k) && Math.abs(n.x - c.x) + Math.abs(n.z - c.z) < 4 && !map.isRock(n.x, n.z) && !map.isEdge(n.x, n.z)) { seen.set(k, n); q.push(n); } } } return [...seen.values()]; }
function split(cells) { const left = new Map(cells.map(c => [K(c.x, c.z), c])), out = []; while (left.size) { const q = [left.values().next().value], g = []; left.delete(K(q[0].x, q[0].z)); while (q.length) { const c = q.pop(); g.push(c); for (const [x, z] of NB) { const k = K(c.x + x, c.z + z); if (left.has(k)) { q.push(left.get(k)); left.delete(k); } } } out.push(g); } return out; }
export const cellsOf = plan => plan.room ? plan.room.cells : plan.trap || plan.gold || plan.dig;
// what plain words say about the place, held against the squares: the size, the side of a place, beside it, not beside it
let read0 = {};   // (the words of one order are read once, however many places are tried for it)
const reading = (text, map) => read0.text === text && read0.map === map ? read0 : read0 = { text, map, line: readLine(text, { places: map.places }), W: whereIn(text, map.places, true) };
export function against(job, plan, map, text) {
  if (!/^(?:room|dig|gold)$/.test(job.act)) return ''; const { line, W } = reading(text, map), same = line.orders.filter(o => o.intent && o.intent.act === job.act && (job.act !== 'room' || o.intent.kind === job.kind)), i = same.length === 1 ? same[0].intent : null, cells = job.act === 'gold' ? job.cells : cellsOf(plan), c = mid(boxOf(cells));
  if (job.act !== 'gold') { const t = String(text).toLowerCase(), s = /\d|\b(?:two|three|four|five|six|seven)\b.{0,8}\b(?:by|x)\b/.test(t) && line.orders.length < 2 ? sizeOf(t) : null, b = boxOf(cells); if (s && job.act === 'room' && !(b.x1 - b.x0 + 1 === s.w && b.z1 - b.z0 + 1 === s.h)) return `the boss said ${s.w} by ${s.h}, and this is ${b.x1 - b.x0 + 1} by ${b.z1 - b.z0 + 1}`; }
  const no = W.notNear && map.places.find(p => p.id === W.notNear); if (no && gapTo(cells, no) < 2) return `the boss does not want it beside the ${nameOf(no)}`;
  if (job.act === 'gold' && line.orders.length < 2 && !/\b(?:from|corner|wall|edge|cavern|cave)\b/i.test(text)) { const g = goldAt(String(text).toLowerCase(), i || { act: 'gold', near: nearIn(text, map.places) }, map); if (g?.gold && !g.gold.some(q => cells.some(c => c.x === q.x && c.z === q.z))) return `the boss's words mean the gold at ${span(drawMap(map), boxOf(g.gold))}`; }
  if (!i) return ''; const p = i.near && map.places.find(q => q.id === i.near); if (!p) return ''; const inside = p.kind === 'cavern', m = mid(p), dx = c.x - m.x, dz = c.z - m.z, half = (p.x1 - p.x0 + 1) / 2, tall = (p.z1 - p.z0 + 1) / 2;
  const on = { n: dz < (inside ? -tall * .2 : -tall * .8), s: dz > (inside ? tall * .2 : tall * .8), e: dx < (inside ? -half * .2 : -half * .8), w: dx > (inside ? half * .2 : half * .8) }, word = { n: 'north', s: 'south', e: 'east', w: 'west' };
  const M = drawMap(map), where = `the ${nameOf(p)} is at ${span(M, p)}, and this is at ${span(M, boxOf(cells))}`;
  if (i.side && word[i.side] && !on[i.side]) return `the boss said ${inside ? `the ${word[i.side]} of` : `${word[i.side]} of`} the ${nameOf(p)}; ${where}`;
  // (and beside its own columns or rows: "south of the library" was three squares to the west of it and a little lower; one column in common is not enough either, 2026-12-20)
  if (i.side && word[i.side] && !inside && job.act !== 'gold') { const b = boxOf(cells), off = i.side === 'n' || i.side === 's' ? Math.min(p.x1, b.x1) - Math.max(p.x0, b.x0) + 1 : Math.min(p.z1, b.z1) - Math.max(p.z0, b.z0) + 1; if (off < Math.min(2, b.x1 - b.x0 + 1, b.z1 - b.z0 + 1, p.x1 - p.x0 + 1, p.z1 - p.z0 + 1)) return `the boss said ${word[i.side]} of the ${nameOf(p)}, and this is off to one side; ${where}`; }
  if (i.corner) { const want = [i.corner.z, i.corner.x].filter(Boolean); if (want.some(s => !on[s])) return `the boss said the ${want.map(s => word[s]).join('-')} corner; ${where}`; }
  if (job.act !== 'gold' && inside && gapTo(cells, p) > 1) return `the boss said the ${nameOf(p)}; ${where}`;
  if (job.act !== 'gold' && !inside && gapTo(cells, p) > 4) return `the boss said ${i.side ? word[i.side] + ' of' : 'by'} the ${nameOf(p)}, and this is ${gapTo(cells, p)} squares away from it`;
  return '';
}
// a room put partly on rock with free floor beside it: there (the rounded corners of the cavern)
export function onFloor(job, plan, map, text) {
  if (job.act !== 'room' || !plan.dig.length || /\b(?:rock|dig|solid|carve|hollow)\b/i.test(text)) return plan; const c = mid(boxOf(job.cells));
  const free = freeLike(job, map, c, m => Math.hypot(m.x - c.x, m.z - c.z) < 2.3), q = free && solve({ ...job, cells: free }, map); return q && !q.error && !against({ ...job, cells: free }, q, map, text) ? q : plan;
}
function freeLike(job, map, c, ok) { const b = boxOf(job.cells), w = b.x1 - b.x0 + 1, h = b.z1 - b.z0 + 1; let best = null, bd = 4.5; for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) { const cells = rect(b.x0 + dx, b.z0 + dz, w, h), m = mid(boxOf(cells)), d = Math.hypot(m.x - c.x, m.z - c.z); if (d < bd && ok(m) && cells.every(q => map.isFloor(q.x, q.z) && !map.reserved?.(q.x, q.z, job.kind))) { best = cells; bd = d; } } return best; }
// the nearest place to the one wished for where it can be built, and lies where the words say; else a smaller one
export function nearestFit(job, map, text) {
  if (!/^(?:room|dig)$/.test(job.act)) return null; const b = boxOf(job.cells), W = b.x1 - b.x0 + 1, H = b.z1 - b.z0 + 1, c = mid(b), B = map.bounds, sizes = [[W, H]]; if (W !== H) sizes.push([H, W]); for (const [w, h] of [[W, H - 1], [W - 1, H], [W - 1, H - 1], [2, 2]]) if (w > 1 && h > 1) sizes.push([w, h]);
  for (const loose of [false, true]) for (const [w, h] of loose ? sizes.slice(0, 1) : sizes) { const list = []; for (let x = B.x0; x <= B.x1 - w + 1; x++) for (let z = B.z0; z <= B.z1 - h + 1; z++) { const d = Math.hypot(x + (w - 1) / 2 - c.x, z + (h - 1) / 2 - c.z); if (d < 9) list.push([d, x, z]); } list.sort((p, q) => p[0] - q[0]);
    for (const [, x, z] of list) { const j = { act: job.act, kind: job.kind, cells: rect(x, z, w, h) }, r = solve(j, map); if (r.error || r.way) continue; const why = loose || (w * h < W * H && W * H > 4) ? '' : against(j, r, map, text), strict = against({ ...j, act: j.act }, r, map, String(text).replace(/\b\d{1,2} ?(?:by|x|×) ?\d{1,2}\b/gi, ' ')); if (why || !loose && strict) continue; return { ...r, smaller: w * h < W * H }; } }
  return null;
}
// the words for what is marked, taken from the squares and the map, never from the request. ref: the place the boss named, when it is a fair one
export function describe(plan, map, ref = null) {
  if (plan.cancel) return `${plan.cancel.map(m => m.name).join(' and ')} called off`;
  const cells = cellsOf(plan), b = boxOf(cells), c = mid(b); { const p = ref && map.places.find(q => q.id === ref); if (!p || gapTo(cells, p) > 4 || plan.room && p.kind === plan.room.kind && !plan.grow) ref = null; }
  const gold = plan.room || plan.trap ? 0 : plan.dig.filter(q => map.isVein(q.x, q.z)).length;
  const where = (() => {
    if (plan.grow) { const r = cellsOf(plan), own = map.places.filter(p => p.kind === plan.room.kind).sort((p, q) => gapTo(r, p) - gapTo(r, q))[0]; return own ? `on its ${wind(mid(own), c)} side` : ''; }
    if (plan.to) return ''; const P = map.places.filter(p => p.kind !== 'spot' && !(plan.room && p.kind === plan.room.kind && !plan.grow)), near = P.filter(p => p.kind !== 'cavern').map(p => ({ p, d: gapTo(cells, p) })).sort((x, y) => (y.p.id === ref) - (x.p.id === ref) || x.d - y.d), cave = P.find(p => p.kind === 'cavern' && cells.every(q => q.x >= p.x0 && q.x <= p.x1 && q.z >= p.z0 && q.z <= p.z1)), part = p => { const m = mid(p), ew = (m.x - c.x) / (p.x1 - p.x0 + 1), ns = (c.z - m.z) / (p.z1 - p.z0 + 1), t = [ns < -.16 ? 'north' : ns > .16 ? 'south' : '', ew > .16 ? 'east' : ew < -.16 ? 'west' : ''].filter(Boolean).join('-'); return t ? `in the ${t} of the ${nameOf(p)}` : `in the middle of the ${nameOf(p)}`; };
    const N = near[0]; if (cave && (ref === cave.id || !N || N.d > 2 && N.p.id !== ref)) return part(cave); if (!N) return '';
    const w = wind(mid(N.p), c), far = N.d - 1; return N.d <= 1 ? `right beside the ${nameOf(N.p)}${w ? `, on its ${w} side` : ''}` : `${far > 1 ? `${far} squares ` : 'just '}${w} of the ${nameOf(N.p)}`;
  })();
  const first = plan.room && plan.dig.length ? ` (${plural(plan.dig.length)} to dig first)` : plan.way ? `, with a way of ${plural(plan.way)} to it` : '';
  if (plan.room) { const s = size(cells), l = ROOM_LABEL[plan.room.kind]; return `${plan.grow ? `${plural(cells.length)} more for the ${l}` : s ? `${a(s)} ${l}` : `a ${l} of ${plural(cells.length)}`} ${where}${first}`.replace(/\s+/g, ' ').trim(); }
  if (plan.trap) return `${cells.length > 1 ? `${cells.length} traps` : 'a trap'} ${where}`.trim();
  if (plan.to) return `a tunnel of ${plural(plan.dig.length)} ${plan.from ? `from the ${plan.from} ` : ''}to ${/^the /.test(plan.to) ? '' : 'the '}${plan.to}`;
  if (plan.gold) { const g = split(plan.gold), o = map.places.find(p => p.id === ref) || map.places.find(p => p.kind === 'heart'); return `dig ${plural(gold)} of gold ${g.length > 1 ? `in ${g.length} places, ${[...new Set(g.map(q => wind(mid(o), mid(boxOf(q)))))].join(' and ')} of the ${nameOf(o)}` : where}${plan.way ? `, with a way of ${plural(plan.way)} to it` : ''}`; }
  const rest = plan.dig.length - gold - (plan.way || 0); return `dig ${gold ? `${plural(gold)} of gold${rest > 0 && !plan.way ? ` and ${rest} of rock` : ''}` : `${plural(plan.dig.length)} of rock, no gold in it,`} ${where}${first}`.replace(/\s+/g, ' ').replace(/,$/, '').trim();
}
// the place an order speaks of, which is never the kind of room it wants built ("a dormitory beside the furnace": the furnace, not the
// dormitory that stands; what was shown was described by whatever lay nearest)
export const refIn = (text, map) => { const t = String(text).toLowerCase(), k = kindIn(t), l = k && ROOM_LABEL[k].split(' ')[0]; return nearIn(l ? t.replace(new RegExp(`\\b${l}\\w*`, 'i'), ' ') : t, map.places) || nearIn(t, map.places); };
export function mentionsPlace(text, map) {
  const t = String(text).toLowerCase(), k = kindIn(t), rest = k ? t.replace(new RegExp(ROOM_LABEL[k].split(' ')[0] + '\\w*', 'i'), ' ') : t;
  return !!(sizeOf(t) && /\d|\bby\b|\bsquares?\b/.test(t) || cornerOf(t) || sideOf(t) || nearIn(rest, map.places) || whereIn(t, map.places, true).wall || /\b(?:here|there|beside|next to|near|against|between|corner|middle|end|side|wall|opposite|behind)\b/.test(t) && !/^\W*(?:hey|hi) there\b/.test(t));
}
// "further north", "two to the left", "bigger", "4 by 3", "turn it", "other side of the treasury": the place that is shown, moved
export function shift(plan, text, map, ref = null) {
  const t = String(text).toLowerCase(), big = /\b(?:bigger|larger|wider|longer|taller|deeper|smaller|narrower|shorter)\b/, way = /\b(?:further |farther |more |bit |to the |over )*(?:north|south|east|west|left|right|up|down)(?:wards?)?\b/;
  if (big.test(t) && way.test(t.replace(big, ' ')) && !/ (?:on|at|to) the (?:left|right|north|south|east|west)(?: side)? (?:bigger|wider)/.test(t)) { const a = shift1(plan, t.replace(big, ' ').replace(/\band\b/g, ' '), map, ref); if (a?.plan) { const b = shift1(a.plan, 'make it ' + t.match(big)[0], map, ref); return b?.plan ? b : a; } }
  return shift1(plan, text, map, ref);
}
function shift1(plan, text, map, ref = null) {
  const job0 = plan.room ? { act: 'room', kind: plan.room.kind } : plan.trap || plan.to || plan.gold || plan.grow ? null : { act: 'dig' }; if (!job0) return null;
  const t = ' ' + String(text).toLowerCase().replace(/[^a-z0-9×' ]+/g, ' ').replace(/\s+/g, ' ') + ' ', N = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, couple: 2, few: 3 }, b = boxOf(plan.area || cellsOf(plan)), w = b.x1 - b.x0 + 1, h = b.z1 - b.z0 + 1;
  if (t.trim().split(' ').length > 14 || kindIn(t.replace(/ of the .*/, ' ')) && plan.room && kindIn(t.replace(/ of the .*/, ' ')) !== plan.room.kind) return null;
  const at = (x, z, w1, h1) => ({ ...job0, cells: rect(x, z, w1, h1) }), go = list => { let err = null; for (const j of list) { const r = solve(j, map); if (!r.error) return { plan: { ...r, dir: plan.dir } }; err ||= r.error; } return { error: err || 'it does not fit there' }; };
  const s = /\d|\bby\b/.test(t) ? sizeOf(t.replace(/\b(?:bigger|smaller|larger)\b/g, ' ')) : null, cx = Math.round((b.x0 + b.x1) / 2), cz = Math.round((b.z0 + b.z1) / 2);
  if (s && s.w && s.w < 11 && s.h < 11 && /\b(?:make|it|bigger|smaller|size|by|x)\b/.test(t) && !nearIn(t, map.places)) { const out = []; for (let i = 0; i < s.w; i++) for (let j = 0; j < s.h; j++) out.push(at(cx - i, cz - j, s.w, s.h)); out.sort((p, q) => Math.hypot(mid(boxOf(p.cells)).x - cx, mid(boxOf(p.cells)).z - cz) - Math.hypot(mid(boxOf(q.cells)).x - cx, mid(boxOf(q.cells)).z - cz)); return go(out); }
  if (/\b(?:bigger|larger|wider|longer|taller|deeper)\b/.test(t) || /\b(?:smaller|narrower|shorter)\b/.test(t)) { const d = /\b(?:smaller|narrower|shorter)\b/.test(t) ? -1 : 1, W = w + (/\b(?:longer|taller|deeper)\b/.test(t) ? 0 : d), H = h + (/\b(?:wider|narrower)\b/.test(t) ? 0 : d); if (W < 1 || H < 1) return { error: 'it cannot be smaller' }; const o = []; for (const x of d > 0 ? [b.x0, b.x0 - 1] : [b.x0]) for (const z of d > 0 ? [b.z0, b.z0 - 1] : [b.z0]) o.push(at(W === w ? b.x0 : x, H === h ? b.z0 : z, W, H)); if (d > 0 && W > w && H > h) o.push(at(b.x0, b.z0, W, h), at(b.x0 - 1, b.z0, W, h), at(b.x0, b.z0, w, H), at(b.x0, b.z0 - 1, w, H)); return go(o); }
  if (/\b(?:turn|rotate|sideways|other way round)\b/.test(t) && w !== h) return go([at(b.x0, b.z0, h, w), at(b.x1 - h + 1, b.z0, h, w), at(b.x0, b.z1 - w + 1, h, w)]);
  const P = ref && map.places.find(p => p.id === ref); if (/\b(?:other|opposite|wrong) side\b/.test(t) && P) { const m = mid(P), c = mid(b), x = Math.round(2 * m.x - c.x - (w - 1) / 2), z = Math.round(2 * m.z - c.z - (h - 1) / 2), o = []; if (Math.abs(c.x - m.x) >= Math.abs(c.z - m.z)) for (const k of [0, 1, -1, 2, -2]) for (const q of [0, 1, -1, 2, -2]) o.push(at(x + k, b.z0 + q, w, h)); else for (const k of [0, 1, -1, 2, -2]) for (const q of [0, 1, -1, 2, -2]) o.push(at(b.x0 + q, z + k, w, h)); return go(o); }
  const dirs = [...t.matchAll(/\b(north|south|east|west|left|right|up|down|higher|lower)(?:wards?)?\b/g)].map(m => m[1]), D = { north: [0, -1], up: [0, -1], higher: [0, -1], south: [0, 1], down: [0, 1], lower: [0, 1], east: [-1, 0], right: [-1, 0], west: [1, 0], left: [1, 0] };
  const moves = /\b(?:further|farther|more|bit|little|squares?|move|shift|push|put it|nudge|over|again|not far|up|down|too far|(?:one|two|three|four|five|\d) to the)\b/.test(t) || t.trim().split(' ').length < 4; if (!dirs.length || !moves || / of the /.test(t) || nearIn(t, map.places)) return null;
  const n = t.match(/\b(\d|one|two|three|four|five|six|couple|few)\b(?: of)?(?: squares?| more| further| to| tiles?|\b)/), back = /\btoo far\b/.test(t) ? -1 : 1, step = n ? N[n[1]] || +n[1] || 1 : /\b(?:bit|little|touch|nudge|tad)\b/.test(t) ? 1 : 2, v = dirs.reduce(([x, z], d) => [x + D[d][0], z + D[d][1]], [0, 0]).map(q => Math.sign(q) * back);
  const o = []; for (let k = step; k >= 1; k--) o.push(at(b.x0 + v[0] * k, b.z0 + v[1] * k, w, h)); if (!n) for (let k = step + 1; k <= step + 4; k++) o.push(at(b.x0 + v[0] * k, b.z0 + v[1] * k, w, h)); const r = go(o); return { ...r, dir: v };
}
// the same thing with its middle on a square (a click, a drag)
export function moveTo(plan, cell, map) { const b = boxOf(plan.area || cellsOf(plan)), w = b.x1 - b.x0 + 1, h = b.z1 - b.z0 + 1; if (plan.trap) { const r = solve({ act: 'trap', cells: [cell] }, map); return r.error ? r : { plan: r }; } if (plan.to || plan.grow || plan.gold || !plan.room && !plan.area && cellsOf(plan).length !== w * h) return null; const job = { act: plan.room ? 'room' : 'dig', kind: plan.room?.kind }, at = (x, z) => ({ ...job, cells: rect(x, z, w, h) }), x = cell.x - Math.floor((w - 1) / 2), z = cell.z - Math.floor((h - 1) / 2); const r = solve(at(x, z), map); return r.error ? { error: r.error } : { plan: r }; }
const OFF = /\b(?:cancel|stop|off|remove|forget|don'?t|do not|no more|never ?mind|undo|scrap|instead|leave|delete|drop|unmark|clear|not)\b/i;
// the whole of it: asked, checked, sent back once with the reason. -> { plans, ask, say, fits, notes, tries }
export async function placeOrder({ text, map, kinds, ask, gold, me, name, past, ghost, dig = true }) {
  let note = '', last = null; const notes = []; const base = { map, text, kinds, gold, me, name, past, ghost, dig };
  for (let k = 1; k <= 2; k++) {
    const r = readPlace(await ask(placePrompt({ ...base, note })), map); if (!r) { if (k > 1) break; note = 'it was no whole JSON object.'; notes.push(note); continue; }
    const faults = [], plans = [], soft = [];
    const T = String(text), rooms = r.jobs.filter(j => j.act === 'room'); let hard = '';
    for (const j of r.jobs) {
      if (j.act === 'tunnel' && !j.from) { const m = T.toLowerCase().match(/\bfrom (?:the )?(.{3,28}?)(?: (?:up|down|over|across|to|towards?|into)\b|[.,!?]|$)/); j.from = m && nearIn(m[1], map.places) || null; }   // (it left the start out, though it was said)
      if (j.act === 'cancel' && !OFF.test(T)) continue;   // (it took off a mark nobody had spoken of)
      if (j.act === 'dig' && rooms.some(q => j.cells.every(c => q.cells.some(d => Math.max(Math.abs(d.x - c.x), Math.abs(d.z - c.z)) < 2)))) continue;   // (a room's own rock is dug with it)
      if (j.act === 'trap' && j.cells.length > 1 && !/\btraps\b|\b(?:two|three|four|\d) trap/i.test(T)) j.cells = [j.cells[j.cells.length >> 1], ...j.cells.filter((c, n) => n !== j.cells.length >> 1)];
      let ok = j.kind && !kinds.some(q => q.id === j.kind) ? { error: `the ${ROOM_LABEL[j.kind]} cannot be built yet`, hard: true } : !dig && /^(?:dig|gold|tunnel)$/.test(j.act) ? { error: 'digging has not been taught yet', hard: true } : solve(j, map);
      if (ok.trap && !/\btraps\b|\b(?:two|three|four|\d) trap/i.test(T)) ok.trap = ok.trap.slice(0, 1);
      // (asked for inside the furnace, portal or gate room, which are full: right beside it, and said. Sent back, it went off to the far end of the cavern)
      const full = ok.error && j.act === 'room' && map.places.find(p => /^(?:heart|portal|hero_gate)$/.test(p.kind) && j.cells.filter(c => c.x >= p.x0 && c.x <= p.x1 && c.z >= p.z0 && c.z <= p.z1).length >= j.cells.length / 3);
      if (full) { const near = nearestFit(j, map, ''); if (near) { near.why = `no room can stand in the ${nameOf(full)} room: it is full`; plans.push(near); hard = near.why; continue; } }
      if (ok.error) { if (ok.hard) hard = ok.error; const near = (k > 1 || ok.hard) && nearestFit(j, map, text); if (near && !ok.hard) { near.why = ok.error; plans.push(near); } faults.push(`"${j.act}${j.kind ? ' ' + ROOM_LABEL[j.kind] : ''}": ${ok.error}`); continue; }
      const w = against(j, ok, map, text); if (w) soft.push(w); else ok = onFloor(j, ok, map, text); ok.why = w; plans.push(ok);
    }
    last = { plans, ask: r.ask || (faults.length && !plans.length ? faults[0].replace(/^"[^"]*": /, '') : ''), say: r.say, fits: !faults.length && !soft.length && !hard, notes, tries: k, faults };
    if (last.fits || hard || k > 1) break; note = [...faults, ...soft].join('; ') + '.'; notes.push(note);
  }
  return last || { plans: [], ask: '', say: '', fits: false, notes, tries: 2, none: true };
}

// the word rules, for a brain that does not place (Gemma 4 E2B) and when a stronger one gives no answer. -> the same as placeOrder
const COUNT = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
export function rulesOrder({ text, map, intents = null, kinds = null }) {
  text = unpraised(text);
  if (map.things?.length) map = { ...map, places: [...map.places, ...map.things.filter(q => !map.places.some(p => p.x0 <= q.x && p.x1 >= q.x && p.z0 <= q.z && p.z1 >= q.z && p.kind !== 'cavern')).map(q => ({ id: q.name.replace(/^(?:a|an|the|some) /, ''), kind: 'spot', x0: q.x, x1: q.x, z0: q.z, z1: q.z }))] };
  text = tidy(text, map);
  // two jobs of different sorts in one line are read one by one ("widen the treasury two to the left, and then dig out the gold west of the cavern")
  { const C = clauses(text), J = C.map(sortOf); if (C.length > 1 && C.length < 5 && J.filter(Boolean).length > 1 && (new Set(J.filter(Boolean)).size > 1 || J.includes('way') || J.filter(j => j === 'gold').length > 1) && J.some(j => /^(?:way|grow|gold)$/.test(j))) {
    const out = { plans: [], notes: [], ask: '', fits: true, tries: 0 }; for (const [k, c] of C.entries()) { if (!J[k] || J[k] === 'gold' && /\bthat gold\b/.test(c) && out.plans.some(p => p.gold)) continue; const q = rulesOrder({ text: c, map, kinds }); out.plans.push(...q.plans); out.notes.push(...q.notes); out.fits &&= q.fits && q.plans.length > 0; out.ask ||= q.ask; } if (out.plans.length) return { ...out, ask: '' }; } }
  const plans = [], notes = []; let fits = true; const t = text;
  // "make the canteen bigger, two more columns to the left", "one row further down"
  const kind = kindIn(t), stand = kind && /\b(?:bigger|larger|wider|widen|longer|extend|enlarge|expand|twice as big|double|too small|more (?:rows?|columns?|squares?))\b/.test(t) && map.places.filter(p => p.kind === kind).sort((p, q) => nearSaid(t, q, map) - nearSaid(t, p, map))[0];
  if (stand) {
    const n0 = +((t.match(/\b(\d|a|one|two|three|four|five)(?: more| extra)? (?:rows?|columns?|squares?|wider|longer|bigger)/)?.[1] || t.match(/\bby (\d|two|three|four|five)\b(?! ?\d)/)?.[1])?.replace(/^\D+$/, w => COUNT[w] || 1) || 1), D = [...new Set([...t.matchAll(/\b(left|right|up|down|below|above|north|south|east|west|top|bottom)\b(?! (?:the|of))/g)].map(m => ({ left: 'w', west: 'w', right: 'e', east: 'e', up: 'n', above: 'n', north: 'n', top: 'n' }[m[1]] || 's')))];
    for (const ds of D.length ? [D] : [['s'], ['n'], ['e'], ['w']]) { const b = { ...stand }; for (const d of ds) { const to = /\d ?(?:x|by|wide|tall|long|high)\b/.test(t) && sizeOf(t), W0 = b.x1 - b.x0 + 1, H0 = b.z1 - b.z0 + 1, twice = /\b(?:twice as big|double)\b/.test(t), n = d === 'w' || d === 'e' ? to?.w > W0 ? to.w - W0 : twice ? W0 : n0 : to?.h > H0 ? to.h - H0 : twice ? H0 : n0; if (d === 'w') b.x1 += n; if (d === 'e') b.x0 -= n; if (d === 's') b.z1 += n; if (d === 'n') b.z0 -= n; } const r = solve({ act: 'bigger', kind, cells: rect(b.x0, b.z0, b.x1 - b.x0 + 1, b.z1 - b.z0 + 1) }, map); if (!r.error) { plans.push(r); break; } if (!notes.length) notes.push(r.error); }
    return { plans, notes, ask: plans.length ? '' : `there is no room to make it bigger${D.length ? ' that way' : ''}`, fits: true, tries: 0 };
  }
  if (!intents) { const L = readLine(text, { places: map.places }); intents = L.orders.filter(o => o.sure && o.intent).map(o => o.intent); if (!intents.length && L.likely) { intents = [L.likely]; fits = false; } }
  const two = t.match(/\bbetween (.+?) and (.{3,40})/), A = two && map.places.find(p => p.id === nearIn(two[1], map.places)), Z = two && map.places.find(p => p.id === nearIn(two[2], map.places));
  if (A && Z && A !== Z) intents = intents.filter((i, n) => i.act !== 'room' || intents.findIndex(q => q.act === 'room') === n);   // ("between the library and the lost property office" orders no second office)
  // "a trap in the passage between the furnace and the portal", "a tunnel from the gate up to the cavern": the two places are named
  { const e = endsIn(t, map), a = e?.a, z = e?.z;
    if (e && (!kind || /\btraps?\b/.test(t) || /(?:^|[.!?]\s)\W*(?:\w+ ){0,6}?(?:tunnel|passage|corridor|connect|join|link)\b|\brocks? between\b/.test(t)) && !/\bgold\b/.test(t)) {
      if (/\btraps?\b/.test(t)) { const W = passagesOf(map).filter(p => p.ends.includes(a) && p.ends.includes(z)).sort((p, q) => p.ends.length - q.ends.length)[0]; if (!W) { const q = trapOnWay(e, map, solve); if (q) return { plans: [q], notes, ask: '', fits: !/\btrap\b.*\btrap\b/.test(t) && !unread(t, map, [q]).length, tries: 0 }; } if (W) { const free = W.cells.filter(c => map.isFloor(c.x, c.z)), r = free.length ? solve({ act: 'trap', cells: [free[free.length >> 1]] }, map) : {}; if (r.trap) return { plans: [r], notes, ask: '', fits: !/\btrap\b.*\btrap\b/.test(t) && !unread(t, map, [r]).length, tries: 0 }; } }
      else if (/\b(?:tunnel|dig|rocks?|passage|corridor|way through|connect|join)\w*\b/.test(t) && !/\bgold\b/.test(t)) { const r = solve({ act: 'tunnel', from: a.id, to: z.id }, map); if (!r.error) return { plans: [r], notes, ask: '', fits: !unread(t, map, [r]).length, tries: 0 }; } } }
  if (/\bgold\b/.test(t) && (!kind || /\b(?:tunnel|passage)\b|\bfrom\b.*\bto (?:the|that)\b.*\bgold\b|\bgold\b.*\b(?:wall|edge|side) of\b|\b(?:dig|mine|get|grab|take|fetch|want)\b.{0,24}\bgold\b/.test(t) && !/\b(?:build|put|place) (?:a|an|another)\b/.test(t)) && intents.length < 3) { const g = goldSpot(t, map, veinsOf(map), solve); if (g) { const u = unread(t, map, [g]); return { plans: [g], notes: u.length ? ['I may have the place wrong'] : notes, ask: '', fits: !u.length, tries: 0 }; } }
  // (a hall with a size, and no name yet: "a new room in the rock left of the portal, 4x4")
  if (!kindIn(t) && !/\b(?:gold|traps?)\b/.test(t) && /\b\d ?(?:x|by|×) ?\d\b/.test(t) && /\b(?:room|hall|chamber|space|rock|hole|cave)\b/.test(t)) { const g = roomSpot(`${t} rock`, { act: 'dig' }, map, solve); if (g) { const u = unread(t, map, [g]); return { plans: [g], notes: u.length ? ['I may have the place wrong'] : notes, ask: '', fits: !u.length && g.miss < 3, tries: 0 }; } }
  // ("a dormitory between the furnace and the portal, on the left of the passage that joins them": the passage is where, not what)
  if (kind && A && Z && A !== Z && A.kind !== kind && Z.kind !== kind && !intents.some(i => i.act === 'room') && !/\bgold\b|\btraps?\b/.test(t)) intents = [{ act: 'room', kind, w: 3, h: 3, ...(sizeOf(t) || {}), near: null, side: null }];
  for (const i of intents) {
    if (i.error) { notes.push(i.error); continue; } if (kinds && i.act === 'room' && !kinds.includes(i.kind)) continue;
    if (A && Z && A !== Z && i.act === 'room') { const b = { x: (Math.max(Math.min(A.x1, Z.x1), Math.min(A.x0, Z.x0)) + Math.min(Math.max(A.x0, Z.x0), Math.max(A.x1, Z.x1))) / 2, z: (mid(A).z + mid(Z).z) / 2 }, w = i.w || 3, h = i.h || 3, q = nearestFit({ act: 'room', kind: i.kind, cells: rect(Math.round(b.x - (w - 1) / 2), Math.round(b.z - (h - 1) / 2), w, h) }, map, ''); if (q) { if (q.smaller) fits = false; plans.push({ ...q, intent: i, why: q.smaller ? `${w} by ${h} does not fit between them` : '' }); continue; } }
    if (i.act === 'gold') { const g = goldAt(t, i, map); if (g) { if (g.error) { notes.push(g.error); fits = false; } else plans.push({ ...g, intent: i }); continue; } }
    { const C = clauses(t), c = i.act === 'room' ? C.filter(x => kindIn(x) === i.kind).sort((x, y) => y.length - x.length)[0] || (C.length === 1 ? t : '') : i.act === 'trap' ? C.find(x => /\btraps?\b/.test(x)) : '', q = c && (i.act === 'room' ? roomSpot(c, i, map, solve) : trapSpot(c, map, solve)) || c && i.act === 'room' && c !== t && C.length < 4 && intents.length === 1 && roomSpot(t, i, map, solve); if (q) { if (q.why) notes.push(q.why); plans.push({ ...q, intent: i }); if (q.miss > 3) { fits = false; notes.push('I may have the place wrong'); } continue; } }
    let p = planNear(i, map); if (p.error) { notes.push(p.error); fits = false; continue; } p.intent ||= i;
    const job = { act: i.act === 'room' ? 'room' : i.act, kind: i.kind, cells: cellsOf(p) }; if (/^(?:room|dig)$/.test(job.act)) { const why = p.instead || against(job, p, map, text); if (why) { const q = nearestFit(job, map, text); const near0 = map.places.find(o => o.id === i.near), wish = `${job.act === 'room' ? `a ${i.w || 3} by ${i.h || 3} ${ROOM_LABEL[i.kind]}` : 'that'} does not fit ${i.side ? `right ${{ n: 'north', s: 'south', e: 'east', w: 'west' }[i.side] || 'beside'} of` : near0?.kind === 'cavern' ? 'there in' : 'beside'} the ${near0 ? nameOf(near0) : 'place you said'}`, bad = q && against({ ...job, cells: cellsOf(q) }, q, map, text);
      if (q && !bad && !q.smaller) p = { ...q, intent: i }; else { if (q && !bad) p = { ...q, intent: i }; p.why = p.instead || wish; fits = false; notes.push(p.why); } } }
    plans.push(fits && i.act === 'room' ? Object.assign(onFloor(job, p, map, text), { intent: i }) : p);
  }
  if (fits && /\btraps?\b/.test(t) && /\b(?:path|corner|bend|end|before|way in)\b/.test(t)) { fits = false; notes.push('I may have the place wrong'); }
  // ("of two squares": a number of squares that is not what is shown)
  { const m = t.match(/\b(\d+|two|three|four|five|six|seven|eight|nine|ten|twelve) squares?\b(?! (?:away|from|of rock|to |north|south|east|west|left|right (?:of|from)|further))/), n = m && (+m[1] || { ...COUNT, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 }[m[1]]), r = plans.find(p => p.room); if (fits && n && r && plans.length === 1 && Math.abs(cellsOf(r).length - n) > 1) { fits = false; notes.push(`you said ${n} squares, and I would make it ${cellsOf(r).length}`); } }
  // (words the rules do not carry well: shown, and it waits for a yes)
  // (a spot found by keeper-spot.js close to every wish needs no yes for its words: "straight under the canteen" was exactly right, and doubted)
  if (fits && !(plans.length && plans.every(p => p.miss != null && p.miss < 2)) && !(A && Z && A !== Z) && /\b(?:between|as (?:far|close|near)|corridor|tunnel (?:on|between)|inside|in the (?:portal|furnace|front gate)|extend|short ?cut|straight|touching|outside|cave with|very|far (?:left|right)|against)\b/.test(t)) { fits = false; notes.push('I may have the place wrong'); }
  // (and any other word nobody here has read: it may be the one that matters, so it waits for a yes)
  if (fits) { const u = unread(t, map, plans); if (u.length) { fits = false; notes.push(u[0] ? `I am not sure about "${u[0]}"` : 'I may not have understood all of it'); } }
  return { plans, notes, ask: plans.length ? '' : notes[0] || '', fits, tries: 0 };
}
// what sort of job a piece of an order is
const sortOf = c => /\btraps?\b/.test(c) ? 'trap' : /\b(?:bigger|larger|wider|widen|longer|extend|enlarge|expand|twice as big|double)\b/.test(c) && kindIn(c) ? 'grow' : /\b(?:tunnel|passage|corridor|connect|join|link)\b/.test(c) && /\b(?:from|to|connect|join|link)\b/.test(c) && !/\bgold\b.*\b(?:tunnel|corridor|passage)\b/.test(c) ? 'way' : /\bgold\b/.test(c) && !/\b(?:build|put|place) (?:a|an|the|another)\b/.test(c) ? 'gold' : kindIn(c) ? 'room' : '';
// how many words of an order say something that the rules do not read
const PLAIN = new Set(('a an the some any this that these those it its is be are was i we you my our your me us them they he she and or so then now please plz pls ok okay right hey oi lads boys snag boss can could would will want need like lets let get got have has put place build make dig claim mark set give do go new another one two three four five six seven eight nine ten twelve by x squares square size small big room rooms of in on at to for with near next beside by just over there here up us quick quickly again also too first time good nice little ' +
  'north south east west left right above below under top bottom side corner northern southern eastern western wall middle hand northeast northwest southeast southwest end part around out from gold vein veins seam all rock trap traps tunnel passage corridor cavern cave furnace portal gate front treasury please thanks bed beds food place somewhere').split(' '));
export function left(text, map) { let t = String(text).toLowerCase().replace(/\b\d+(?:\s*(?:x|×|by)\s*\d+)?\b/g, ' '); for (const l of Object.values(ROOM_LABEL)) t = t.replaceAll(l, ' '); for (const p of map.places) for (const w of `${nameOf(p)} ${String(p.id).replace(/_/g, ' ')}`.toLowerCase().split(' ')) if (w.length > 2) t = t.replace(new RegExp(`\\b${w.replace(/[^a-z0-9]/g, '')}\\b`, 'g'), ' '); return t.split(/[^a-z']+/).filter(w => w.length > 1 && !PLAIN.has(w) && !kindIn(w)).length; }
// what of an order nobody has read and would change where it goes. The rest of a sentence is talk: "they will steal from me", "for two
// more staff". (Any unknown word made it wait for a yes: of 29 right ones 16 did, and so did "a lost property office north of the
// treasury" while there was no such office on the map to know its name from, 2026-12-20.)
const RISKY = /\b(?:where|not|don'?t|never|nowhere|away|far from|except|without|instead|cancel|off|forget|rows?|columns?|bigger|larger|wider|widen|longer|extend|expand|furthest|farthest|closest|nearest|level with|in line|halfway|opposite|behind|outside|inside|bend|same|other|second one)\b/,
  SPACE = /\b(?:of|by|near|beside|next to|at|in|on|under|above|over|below|behind|beyond|past|outside|inside|from|to|towards|around|along|against|across) (?:the|that|those|this|these|my|our|your|its|his|her|their)\s+((?:[a-z'-]+ ?){1,4})/g, STOP = /^(?:and|or|so|then|but|of|by|near|beside|next|at|in|on|under|above|over|below|from|to|with|for|where|please|that|which|who|is|are|it|they|we|you|i|because|as)$/;
const close = (a, b) => { if (Math.abs(a.length - b.length) > 1 || a === b) return false; let i = 0, j = 0, d = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; } else { if (++d > 1) return false; if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; } } } return d + (a.length - i) + (b.length - j) <= 1; };
export function unread(text, map, plans = []) {
  let t = String(text).toLowerCase().replace(/\b\d+(?:\s*(?:x|×|by)\s*\d+)?\b/g, ' '); const one = plans.length === 1 ? plans[0] : null;
  const named = new Set(map.places.filter(p => `${nameOf(p)} ${String(p.id).replace(/_/g, ' ')}`.toLowerCase().split(' ').some(w => w.length > 3 && new RegExp(`\\b${w.replace(/[^a-z0-9]/g, '')}\\b`).test(t))).map(p => p.kind)); if (one?.room) named.delete(one.room.kind);
  // ("not next to the gold", "away from the furnace": held against the squares, and then it is read)
  t = t.replace(/\b(?:not|nowhere|away|far)(?: too| anywhere)?(?: next to| near| beside| by| from| close to)+ (?:the |my |our )?([a-z ]{3,26}?)(?=$|[,.!?;]| (?:and|so|but|because|please)\b)/g, (m, w) => { if (!one) return m; const C = cellsOf(one), P = /\bgold\b/.test(w) ? null : map.places.find(p => p.id === nearIn(w, map.places)); if (P) return gapTo(C, P) > 2 ? ' ' : m; if (!/\bgold\b/.test(w)) return m; return C.some(c => { for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) if (map.isVein(c.x + x, c.z + z)) return true; return false; }) ? m : ' '; });
  const known = w => w.length < 2 || PLAIN.has(w) || kindIn(w) || map.places.some(p => `${nameOf(p)} ${String(p.id).replace(/_/g, ' ')}`.toLowerCase().split(' ').includes(w));
  { const rest = t.replace(/(^|[.!?]\s*)(?:(?:and|so|but|oh|also|by the way),? )?(?:where|what|why|how|who|which|is|are|do|does|did|have|has|can you)\b[^.!?]*\?+/g, (m, a) => kindIn(m) || nearIn(m, map.places) && !/^\W*(?:(?:and|so|but|oh|also|by the way),? )?(?:where|what|why|how|who) /.test(m) ? m : a); if (kindIn(rest) || nearIn(rest, map.places)) t = rest; }   // (a question beside the order)
  // plain digging has no room to judge it by, and two places in one order are easily mixed up: there every word has to be known
  if (!one || !one.room && !one.gold && !one.to && !one.trap || [...named].length > (one.to || one.trap ? 2 : 1)) { const of = plans.length > 1 && t.match(/\b(?:of|to|from|by|beside|next to) (?:it|them|that one|this one)\b/); return of ? [of[0]] : Array(left(t, map)).fill(''); }
  // (talk: a sentence with no place and no room in it; "so nobody walks so far", "because...")
  const S = t.split(/[.!?;]+/).map(s => s.replace(/(?:,| )\s*(?:so(?: that)?|because|cause|since|or) (?:the|they|we|i|he|she|it|nobody|everybody|people|you)\b.*$/, '').trim()).filter(s => s && (kindIn(s) || nearIn(s, map.places) || sideOf(s) || cornerOf(s) || RISKY.test(s) && !/^(?:do|don'?t) (?:worry|ask)\b/.test(s))), out = [];
  for (const s of S) {
    const risky = RISKY.exec(s); if (risky && !known(risky[0])) out.push(s.slice(risky.index).split(/,/)[0].trim().split(' ').slice(0, 5).join(' '));
    for (const m of s.matchAll(SPACE)) { const W = []; for (const w of m[1].trim().split(' ')) { if (STOP.test(w)) break; W.push(w); } if (W.length && !W.some(w => known(w) && !/^(?:big|small|little|nice|good|first|another)$/.test(w))) out.push('the ' + W.join(' ')); }
    const words = [...new Set(Object.values(ROOM_LABEL).concat(map.places.map(nameOf), 'tunnel').join(' ').toLowerCase().split(/[^a-z]+/).filter(w => w.length > 4))]; for (const w of s.split(/[^a-z']+/)) if (w.length > 4 && !known(w) && words.some(q => close(w, q))) out.push(w);
  }
  return out;
}
// (of two dormitories the one "above the furnace")
function nearSaid(t, p, map) { const i = nearIn(t.replace(new RegExp(ROOM_LABEL[p.kind].split(' ')[0] + '\\w*', 'g'), ' '), map.places), q = i && map.places.find(o => o.id === i); return q ? -Math.hypot(mid(q).x - mid(p).x, mid(q).z - mid(p).z) : 0; }
// (moved by so many squares: a drag)
export const slide = (plan, d, map) => { const b = boxOf(plan.area || cellsOf(plan)); return moveTo(plan, { x: b.x0 + d.x + Math.floor((b.x1 - b.x0) / 2), z: b.z0 + d.z + Math.floor((b.z1 - b.z0) / 2) }, map); };
// the gold on the side that was said, the nearest to the place that was said. null: no side in the words
function goldAt(t, i, map) {
  const m = t.match(/\b(north|south|east|west|left|right|above|below|under|up|down|top|bottom)(?:[- ]?(?:and |hand )?(north|south|east|west|left|right))?(?:ern|most)?\b/); if (!m) return null; const D = { north: [0, -1], above: [0, -1], up: [0, -1], top: [0, -1], south: [0, 1], below: [0, 1], under: [0, 1], down: [0, 1], bottom: [0, 1], east: [-1, 0], right: [-1, 0], west: [1, 0], left: [1, 0] }, v = [m[1], m[2]].filter(Boolean).map(w => D[w]).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
  const p = map.places.find(q => q.id === (i.near || i.to)) || map.places.find(q => q.kind === 'heart'); if (!p) return null; const c = mid(p), both = v[0] && v[1];
  const V = veinsOf(map).map(g => { const q = mid(boxOf(g)), dx = q.x - c.x, dz = q.z - c.z, along = dx * v[0] + dz * v[1], off = both ? Math.abs(Math.abs(dx) - Math.abs(dz)) : Math.abs(v[0] ? dz : dx); return { g, ok: both ? dx * v[0] > .5 && dz * v[1] > .5 : along > 0 && off <= along * 1.3 + 1, d: Math.hypot(dx, dz) }; }).filter(q => q.ok).sort((a, b) => a.d - b.d);
  if (!V.length) return { error: `there is no gold ${m[0]} of the ${nameOf(p)}` }; const all = /\b(?:all|both|every|each|veins|bits|patches)\b/.test(t) ? V : V.slice(0, 1); return solve({ act: 'gold', cells: all.flatMap(q => q.g) }, map);
}
