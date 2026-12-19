// keeper-plan.js: the keeper's orders in words -> squares to dig and rooms to claim, with no game in it
// (keeper.js wires it to the chat and the Mark tool; tools/keeper-plan-test.mjs runs it in Node).
//
//   isOrder(text)                      -> true when the words ask for work (dig, mine, build a room...)
//   parseOrder(text, { places })       -> intent | null   (code: no model)
//     intent: { act: 'gold' | 'dig' | 'tunnel' | 'room', kind?, w?, h?, near?, side?, to?, n? }
//   modelPrompt(text, places) / parseModel(answer)  the same intent from a model's JSON, for words code cannot read
//   plan(intent, map)                  -> { dig: [{x,z}], room: { kind, cells } | null, text, error }
//     map: { isRock(x,z), isVein(x,z), isEdge(x,z), isFloor(x,z) (open, no room, no fixture), isOpen(x,z) (not rock), places: [{ id, kind, x0, x1, z0, z1 }] }
//
// Board directions (the game's): north is -z, south +z, east -x, west +x.
import { ROOM_LABEL, ROOM_WORDS, HEART, PLACE_WORDS, placeName, roomKindOf } from './keeper-words.js';
export { ROOM_WORDS };
const roomWord = k => ROOM_LABEL[k] || k;
const DIG = /\b(dig|digs|digging|mine|mining|tunnel|excavate|clear (out|away)|carve|hollow|break through|open up|(open|make|clear|cut|find|get us) (up )?(me |us )?(the |a |your |our )?(way|path|passage|road|route)|connect)\b/;
const BUILD = /\b(build|make|lay|put|place|set up|create|claim|turn .{0,20} into|want|need|give me|i'?d like)\b/;
const SIDES = { north: 'n', south: 's', east: 'e', west: 'w', n: 'n', s: 's', e: 'e', w: 'w', up: 'n', down: 's' };
const NEAR = /\b(next to|near|beside|by|alongside|close to|off|behind|in front of|around|at|from|toward|towards|to)\b/;
const DIR = { n: [0, -1], s: [0, 1], e: [-1, 0], w: [1, 0] };
const norm = s => String(s || '').toLowerCase().replace(/[’']/g, "'");

// "don't dig the gold", "do not build a lair", "stop digging": the part of the words that forbids work. { rest, not }:
// the words without it, and the forbidden work in plain words (QA 2026-12-19: "do not dig a tunnel" was dug)
const WORK = 'dig|digs|digging|mine|mining|tunnel(?:ing|ling)?|excavat(?:e|ing)|carv(?:e|ing)|build(?:ing)?|mak(?:e|ing)|claim(?:ing)?|break(?:ing)? through';
const NOT = new RegExp(`(?<!\\bwhy )\\b(?:do not|don'?t|dont|never|stop|quit|no more|cease|not to|must not|mustn'?t|should not|shouldn'?t)\\s+(?:(?:you|ever|please|now|to|even|just|start|keep)\\s+){0,3}((?:${WORK})\\b[^,.;!?]*?)(?=[,.;!?]|\\b(?:and|but|then|instead|just|until)\\b|$)`, 'g');
export function forbids(text) {
  let not = ''; const rest = norm(text).replace(NOT, (m, w) => { not ||= w.trim(); return ' '; });
  return { rest, not: not.replace(/^digging\b/, 'dig').replace(/^mining\b/, 'mine').replace(/^building\b/, 'build') };
}
export function isOrder(text) {
  const t = forbids(text).rest;
  if (/\?\s*$/.test(t) && !/\b(can|could|would|will) you\b/.test(t)) return false;   // a question, not an order
  const room = Object.values(ROOM_WORDS).some(re => re.test(t));
  // a room with a size or a place and no verb ("a 3 by 3 treasury in the cavern") is an order too
  return DIG.test(t) || (room && (BUILD.test(t) || /\b\d{1,2}\s*(?:x|by|×|\*)\s*\d{1,2}\b|\b(in|next to|near|by|beside|east|west|north|south) (of )?the\b/.test(t)));
}
// which room kind the words ask to build: the first room word that is not the anchor ("a library next to the treasury")
function roomKind(t) {
  const hits = [], u = t.replace(/\b\d{1,2}\s*(?:x|by|×|\*)\s*\d{1,2}\b/g, m => ' '.repeat(m.length));
  for (const [k, re] of Object.entries(ROOM_WORDS)) { const g = new RegExp(re.source, 'g'); let m; while ((m = g.exec(u))) hits.push({ k, i: m.index }); }
  hits.sort((a, b) => a.i - b.i);
  // an anchor is a room word right after "next to / near / by / beside ... (the)"
  const anchored = h => new RegExp(NEAR.source + '\\s+(?:the\\s+|my\\s+|our\\s+|a\\s+|an\\s+)?(?:new\\s+|old\\s+|big\\s+)?$').test(u.slice(0, h.i));
  return (hits.find(h => !anchored(h)) || hits[0])?.k || null;
}
function sizeOf(t) {
  const m = t.match(/\b(\d{1,2})\s*(?:x|by|×|\*)\s*(\d{1,2})\b/); if (m) return +m[1] > 9 || +m[2] > 9 ? { w: 9, h: 9, error: `${+m[1]} by ${+m[2]} is too big, 9 by 9 is the most we can do` } : { w: Math.max(1, +m[1]), h: Math.max(1, +m[2]) };
  const n = t.match(/\b(\d{1,2}|nine|twelve|sixteen|twenty[- ]?five)\s+(squares|tiles)\b/);
  if (n) { const v = { nine: 9, twelve: 12, sixteen: 16, 'twenty five': 25, 'twenty-five': 25, twentyfive: 25 }[n[1]] || +n[1]; const s = Math.max(1, Math.round(Math.sqrt(v))); return { w: s, h: Math.max(1, Math.round(v / s)) }; }
  if (/\b(huge|massive|enormous)\b/.test(t)) return { w: 5, h: 5 };
  if (/\b(big|large|bigger|larger|wide)\b/.test(t)) return { w: 4, h: 4 };
  if (/\b(small|little|tiny)\b/.test(t)) return { w: 2, h: 2 };
  return null;
}
// ("dig up the gold to the east": that "up" is no side)
function sideOf(t) { const m = t.match(/\b(north|south|east|west)(?:ward|wards|ern)?\b/) || t.replace(/\b(dig|digging|open|clear|set|hurry|go|come|get) up\b(?! from)/g, ' ').match(/\b(up|down)(?:wards?)?\b/); return m ? SIDES[m[1]] : null; }
// the place the words name (its id, its kind, or "the heart"), the longest match
function placeIn(t, places, not = null) {
  let best = null;
  for (const p of places) for (const lab of [p.id, String(p.id).replace(/_/g, ' '), p.kind, p.label, placeName(p.id, p.kind), ...(/ \d+$/.test(p.id) ? [] : PLACE_WORDS[p.kind] || [])].filter(Boolean).map(norm)) {
    if (not && (lab === not || roomKindOf(lab) === not)) continue;
    const re = new RegExp(`\\b${lab.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')}s?\\b`);
    const m = t.match(re); if (m && (!best || lab.length > best.len)) best = { id: p.id, len: lab.length, i: m.index };
  }
  if (!best && HEART.test(t)) return places.find(p => p.kind === 'heart')?.id || 'heart';
  return best?.id || null;
}

export function parseOrder(text, { places = [] } = {}) {
  const t = forbids(text).rest; if (!t.trim()) return null;
  if (DIG.test(t) && /\b(bed ?rock|(edge|end|border) of the (map|world))\b/.test(t)) return { act: 'dig', near: 'heart', error: 'bedrock cannot be dug, the edge of the map is as far as picks go' };
  const side = sideOf(t), size = sizeOf(t);
  const kind = BUILD.test(t) || !DIG.test(t) || Object.values(ROOM_WORDS).some(re => re.test(t)) ? roomKind(t) : null;
  // the anchor: a place named after "near/next to/by...", else any place named that is not the room itself
  const anchorText = (t.match(new RegExp(NEAR.source + '\\s+(?:the\\s+|my\\s+|our\\s+|a\\s+)?(.{1,40})')) || [])[0] || t;
  let near = placeIn(anchorText, places, kind) || null;
  if (kind && near && places.find(p => p.id === near)?.kind === kind && !/\b(next to|near|beside|by)\b/.test(t)) near = null;
  const gold = /\b(gold|veins?|seams?|glitter\w*|shiny|ore|nuggets?)\b/.test(t);
  const toPlace = (t.match(/\b(?:to|toward|towards|through to|as far as|reach)\s+(?:the\s+)?([a-z ]{3,30})/) || [])[1];
  if (kind && !/\b(dig|mine|tunnel)\b.*\b(to|toward)\b/.test(t)) return { act: 'room', kind, ...(size || { w: 3, h: 3 }), near: near || (gold ? null : null), side };
  if (DIG.test(t) && toPlace && !gold) { const to = placeIn(toPlace, places); if (to) return { act: 'tunnel', to }; }
  if (DIG.test(t) && gold) return { act: 'gold', near: near || 'heart', side };
  if (DIG.test(t)) return { act: 'dig', near: near || 'heart', side, ...(size || { w: 3, h: 3 }) };
  if (kind) return { act: 'room', kind, ...(size || { w: 3, h: 3 }), near, side };
  return null;
}

// a model reads what code could not: the same intent as JSON
export function modelPrompt(text, places) {
  return [
    { role: 'system', content: 'You turn an apprentice villain\'s order to the kobolds into JSON. Answer with one JSON object only.' },
    { role: 'user', content: `Places in the dungeon:\n${places.map(p => `- ${placeName(p.id, p.kind)}`).join('\n')}\n\nRoom kinds: ${Object.values(ROOM_LABEL).join(', ')}.\nDirections: north, south, east, west.\n\nOrder: "${String(text).slice(0, 300)}"\n\nAnswer with one of:\n{"act":"gold","near":"<place>","side":"<direction or null>"}  (dig out gold veins)\n{"act":"dig","near":"<place>","side":"<direction>","w":3,"h":3}  (dig out an area of rock)\n{"act":"tunnel","to":"<place>"}  (dig a passage to a place)\n{"act":"room","kind":"<room kind>","w":3,"h":3,"near":"<place or null>","side":"<direction or null>"}\n{"act":"none"}  (not an order for digging or building)` },
  ];
}
export function parseModel(answer) {
  const m = String(answer || '').match(/\{[\s\S]*\}/); if (!m) return null;
  let o; try { o = JSON.parse(m[0]); } catch { return null; }
  if (!o || !['gold', 'dig', 'tunnel', 'room'].includes(o.act)) return null;
  const side = SIDES[norm(o.side)] || null, w = Math.max(1, Math.min(9, +o.w || 3)), h = Math.max(1, Math.min(9, +o.h || 3));
  if (o.act === 'room') return roomKindOf(o.kind) ? { act: 'room', kind: roomKindOf(o.kind), w, h, near: o.near || null, side } : null;
  if (o.act === 'tunnel') return o.to ? { act: 'tunnel', to: o.to } : null;
  if (o.act === 'dig') return { act: 'dig', near: o.near || 'heart', side, w, h };
  return { act: 'gold', near: o.near || 'heart', side };
}

// ---------------------------------------------------------------- intent -> squares
const centreOf = p => ({ x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 });
const K = (x, z) => x + ',' + z;
// (by its id, its kind, or any word for it: a model answers "furnace" or "the dormitory")
function anchor(map, id) { const t = norm(id).replace(/^the /, ''), p = map.places.find(q => q.id === id) || map.places.find(q => q.kind === id) || map.places.find(q => q.id === placeIn(t, map.places)) || (roomKindOf(t) && map.places.find(q => q.kind === roomKindOf(t))); return p ? { ...centreOf(p), p } : null; }
// is (x, z) on the given side of the anchor place (beyond its edge, within a cone)?
function onSide(a, side, x, z) {
  if (!side) return true;
  const [dx, dz] = DIR[side], rx = x - a.x, rz = z - a.z, along = rx * dx + rz * dz, across = Math.abs(rx * dz - rz * dx);
  return along > 0 && across <= along + 1.5;
}
// the open floor next to the dungeon you own: where a tunnel starts
function dugFrom(map, x, z) { return map.isOpen ? map.isOpen(x, z) : map.isFloor(x, z); }
// cheapest path through rock from any open square to a goal (the squares of rock to dig), 4-way
function tunnel(map, goals, bounds) {
  const goal = new Set(goals.map(c => K(c.x, c.z))), dist = new Map(), q = [];
  for (let x = bounds.x0; x <= bounds.x1; x++) for (let z = bounds.z0; z <= bounds.z1; z++) if (dugFrom(map, x, z)) { dist.set(K(x, z), 0); q.push([0, x, z, null]); }
  const prev = new Map();
  while (q.length) {
    q.sort((a, b) => a[0] - b[0]); const [d, x, z] = q.shift();
    if (goal.has(K(x, z))) { const out = []; let k = K(x, z); while (k && map.isRock(...k.split(',').map(Number))) { const [cx, cz] = k.split(',').map(Number); out.push({ x: cx, z: cz }); k = prev.get(k); } return out.reverse(); }
    for (const [ex, ez] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + ex, nz = z + ez; if (nx < bounds.x0 || nx > bounds.x1 || nz < bounds.z0 || nz > bounds.z1) continue;
      const rock = map.isRock(nx, nz); if (rock && map.isEdge(nx, nz)) continue;
      if (!rock && !goal.has(K(nx, nz)) && !dugFrom(map, nx, nz)) continue;
      const nd = d + (rock ? 1 : .01); if (nd < (dist.get(K(nx, nz)) ?? 1e9)) { dist.set(K(nx, nz), nd); prev.set(K(nx, nz), K(x, z)); q.push([nd, nx, nz]); }
    }
  }
  return null;
}
function boundsOf(map) { const b = map.bounds; if (b) return b; const xs = map.places.flatMap(p => [p.x0, p.x1]), zs = map.places.flatMap(p => [p.z0, p.z1]); return { x0: Math.min(...xs) - 20, x1: Math.max(...xs) + 20, z0: Math.min(...zs) - 20, z1: Math.max(...zs) + 20 }; }
const sideName = s => ({ n: 'north', s: 'south', e: 'east', w: 'west' }[s] || '');

export function plan(intent, map) {
  if (!intent) return { dig: [], room: null, error: 'no order' };
  if (intent.error) return { dig: [], room: null, error: intent.error };
  const B = boundsOf(map), inB = (x, z) => x >= B.x0 && x <= B.x1 && z >= B.z0 && z <= B.z1;
  const a = intent.near ? anchor(map, intent.near) : null, near = placeName(a?.p.id || intent.near || 'heart', a?.p.kind);
  if (intent.near && !a && intent.act !== 'room') return { dig: [], room: null, error: `there is no place called "${placeName(intent.near)}"` };
  if (intent.act === 'gold') {
    // the vein squares, grouped; the group nearest the anchor on that side; with the tunnel to it
    const veins = []; for (let x = B.x0; x <= B.x1; x++) for (let z = B.z0; z <= B.z1; z++) if (map.isVein(x, z)) veins.push({ x, z });
    const groups = [], seen = new Set();
    for (const v of veins) { if (seen.has(K(v.x, v.z))) continue; const g = [], st = [v]; seen.add(K(v.x, v.z)); while (st.length) { const c = st.pop(); g.push(c); for (const [ex, ez] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const k = K(c.x + ex, c.z + ez); if (!seen.has(k) && map.isVein(c.x + ex, c.z + ez)) { seen.add(k); st.push({ x: c.x + ex, z: c.z + ez }); } } } groups.push(g); }
    const at = a || { x: 0, z: 0 };
    const cand = groups.filter(g => g.some(c => onSide(at, intent.side, c.x, c.z))).map(g => ({ g, d: Math.min(...g.map(c => Math.hypot(c.x - at.x, c.z - at.z))) })).sort((p, q) => p.d - q.d);
    if (!cand.length) return { dig: [], room: null, error: intent.side ? `no gold to the ${sideName(intent.side)} of the ${near}` : 'no gold left to dig' };
    const g = cand[0].g, path = tunnel(map, g, B);
    if (!path) return { dig: [], room: null, error: 'the gold cannot be reached' };
    const dig = [...new Map([...path, ...g].map(c => [K(c.x, c.z), c])).values()];
    return { dig, room: null, text: `dig out ${g.length} square${g.length > 1 ? 's' : ''} of gold${intent.side ? ` ${sideName(intent.side)} of the ${near}` : ''}${path.length > g.length ? ` (with a tunnel of ${dig.length - g.length})` : ''}` };
  }
  if (intent.act === 'tunnel') {
    const to = anchor(map, intent.to); if (!to) return { dig: [], room: null, error: `there is no place called "${placeName(intent.to)}"` };
    const goals = []; for (let x = Math.floor(to.p.x0); x <= Math.ceil(to.p.x1); x++) for (let z = Math.floor(to.p.z0); z <= Math.ceil(to.p.z1); z++) goals.push({ x, z });
    // the squares around the place (rock) are the goal: the place itself is open floor
    const ring = []; for (const c of goals) for (const [ex, ez] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (map.isRock(c.x + ex, c.z + ez)) ring.push({ x: c.x + ex, z: c.z + ez });
    if (goals.some(c => map.isFloor(c.x, c.z)) && !ring.length) return { dig: [], room: null, error: `the ${placeName(intent.to)} is already open to the dungeon` };
    const path = tunnel(map, ring.length ? ring : goals, B);
    if (!path || !path.length) return { dig: [], room: null, error: `the ${placeName(intent.to)} is already reachable` };
    return { dig: path, room: null, text: `dig a tunnel to the ${placeName(intent.to)} (${path.length} squares)` };
  }
  // a rectangle w x h: on open floor if one fits near the anchor, else dug out of the rock beside the dungeon
  const w = intent.w || 3, h = intent.h || 3, at = a || anchor(map, 'heart') || { x: 0, z: 0 };
  const rects = [];
  for (let x = B.x0; x <= B.x1 - w + 1; x++) for (let z = B.z0; z <= B.z1 - h + 1; z++) {
    const cells = []; let floor = 0, rock = 0, bad = false;
    for (let i = 0; i < w && !bad; i++) for (let j = 0; j < h; j++) { const cx = x + i, cz = z + j; if (!inB(cx, cz) || map.isEdge(cx, cz)) { bad = true; break; } if (map.isFloor(cx, cz)) floor++; else if (map.isRock(cx, cz)) rock++; else { bad = true; break; } cells.push({ x: cx, z: cz }); }
    if (bad) continue;
    const c = { x: x + (w - 1) / 2, z: z + (h - 1) / 2 };
    if (a && intent.side && !onSide(at, intent.side, c.x, c.z)) continue;
    // touching the dungeon (a rock rectangle must border open floor to be dug)
    const touches = cells.some(q => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ex, ez]) => dugFrom(map, q.x + ex, q.z + ez) && !cells.some(r => r.x === q.x + ex && r.z === q.z + ez)));
    if (!floor && !touches) continue;
    const d = Math.hypot(c.x - at.x, c.z - at.z);
    rects.push({ cells, floor, rock, score: d + rock * (intent.act === 'room' ? 1.2 : 0) - (intent.act === 'dig' ? rock * .2 : 0), c });
  }
  if (intent.act === 'dig') {
    const r = rects.filter(q => q.rock === w * h).sort((p, q) => p.score - q.score)[0];
    if (!r) return { dig: [], room: null, error: `no solid rock ${w}×${h} there to dig` };
    return { dig: r.cells, room: null, text: `dig out a ${w}×${h} space${intent.side ? ` ${sideName(intent.side)} of the ${near}` : ''}` };
  }
  const r = rects.sort((p, q) => p.score - q.score)[0];
  // "in the cavern" means there or right beside it, not solid rock on the far side of the dungeon
  const gap = r && a ? Math.max(0, Math.min(...r.cells.map(c => Math.max(a.p.x0 - c.x, c.x - a.p.x1, a.p.z0 - c.z, c.z - a.p.z1)))) : 0;
  if (!r || gap > 3) return { dig: [], room: null, error: `no room for a ${w}×${h} ${roomWord(intent.kind)} ${a ? `by the ${near}` : 'there'}, try a smaller one` };
  const dig = r.cells.filter(c => map.isRock(c.x, c.z));
  return { dig, room: { kind: intent.kind, cells: r.cells }, text: `a ${w}×${h} ${roomWord(intent.kind)}${a && intent.near ? `${intent.side ? ` ${sideName(intent.side)} of` : ' by'} the ${near}` : ''}${dig.length ? ` (${dig.length} squares to dig first)` : ''}` };
}
