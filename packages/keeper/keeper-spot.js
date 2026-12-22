// keeper-spot.js: where plain words put a room, a trap or a tunnel, for the small brains (2026-12-22). The rules knew a side and a "corner"; of
// 60 orders by strangers 18 went elsewhere, mostly for four reasons: a part of a cave without the word corner ("the top right bit", "the very bottom",
// "right hand side"), "from the canteen down to the gate" read as a new canteen, a misspelt name, and "to the right of it". So: the words give
// wishes (a part of a place, a side of another, a size), and of all the rectangles that can be built the one that meets them best is taken.
// null whenever the words do not settle it: keeper-place.js goes on by its older rules.     (no game in it: tools/keeper-spot-test.mjs)
//   tidy(text, map) -> the text with misspelt names put right and "it" said by its name
//   partIn(text, map) -> { p, x: 'e'|'w'|null, z: 'n'|'s'|null } | null         besideIn(text, map, not) -> [{ p, side }]
//   roomSpot(clause, intent, map, solve) -> plan | null      trapSpot(clause, map, solve) -> plan | null      endsIn(text, map) -> { a, z } | null
//   clauses(text) -> [text], a job each
import { ROOM_LABEL } from './keeper-words.js';
import { nearIn, kindIn, sizeOf, TYPOS } from './keeper-plan.js';
const X = { left: 'w', west: 'w', western: 'w', right: 'e', east: 'e', eastern: 'e' }, Z = { top: 'n', upper: 'n', north: 'n', northern: 'n', bottom: 's', lower: 's', south: 's', southern: 's' };
const V0 = Object.keys(Z).join('|'), H = Object.keys(X).join('|'), PART = '(?:corner|bit|part|end|side|edge|half|wall|area)', NB = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const rect = (x0, z0, w, h) => Array.from({ length: w * h }, (_, i) => ({ x: x0 + i % w, z: z0 + Math.floor(i / w) }));
const off = (a, b) => { if (Math.abs(a.length - b.length) > 1) return 9; const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); } return d[a.length][b.length]; };
const NAMES = [...new Set(Object.values(ROOM_LABEL).join(' ').toLowerCase().split(/[^a-z]+/).concat('furnace', 'portal', 'cavern', 'tunnel').filter(w => w.length > 5))];
export function tidy(text, map) {
  let t = TYPOS.reduce((s, [re, to]) => s.replace(re, to), String(text).toLowerCase().replace(/[’`]/g, "'")); t = t.replace(/[a-z]{6,}/g, w => NAMES.includes(w) || NAMES.includes(w.replace(/s$/, '')) ? w : NAMES.find(n => off(w, n) === 1 && w[0] === n[0]) || w);
  t = t.replace(/\b(north ?|south ?)(east|west)\b/g, (m, a, b) => a.trim() + ' ' + b);
  t = t.replace(/\b(?:in|inside) the (?:cave|room|cavern) with the (mushrooms?|boulder)\b/g, 'near the $1').replace(/\bin the (mushroom)s? (?:cave|room)\b/g, 'near the $1s').replace(/,? ?\b(?:you can |just )?dig (?:it|that) out(?: of the rock)? if you (?:have|need) to\b/g, '').replace(/\bup (?=top\b)/g, '');
  // ("on the right side of the treasury and a dormitory on the left side"; "right of the one we've got")
  t = t.replace(/(\b(?:left|right|top|bottom|north|south|east|west)(?:[- ]hand)?(?: side)? of (the [a-z ]{4,24}?)\b(?=,| and| then).*?\bon the (?:left|right|top|bottom|north|south|east|west)(?:[- ]hand)?(?: side)?)(?=$|[.,!?])/, '$1 of $2');
  t = t.replace(/\bthe (?:other |existing |old )?one (?:(?:that )?(?:we'?ve|weve|we have|i'?ve|ive|you'?ve|we)(?: already)?(?: got| made| built| have)?|there|that stands)\b/g, (m, i) => { const k = kindIn(t.slice(0, i)); return k && map.places.some(p => p.kind === k) ? `the existing ${ROOM_LABEL[k]}` : m; });
  // ("leave one empty square between it and the dormitory", "with a gap between them", "leaving a little space to walk")
  t = t.replace(/,? ?\b(?:please |and |but )*(?:leave|leaving|with|keep|keeping) (?:a|an|one|1|some|two|2)(?: (?:little|small|empty|free|single|bit of))* (?:gap|space|squares?|room|path)(?: (?:free|empty|to walk))?(?: between (?:it and (the [a-z ]{4,22}?)|them|the two|both))?(?=$|[,.!?]| (?:on|to|so|please|and)\b)/g, (m, p) => ` gap${/\b(?:two|2)\b/.test(m) ? 2 : 1}${p ? ` next to ${p}` : ''}`);
  { const c = /\b(?:corridor|passage|tunnel) (between (?:the )?[a-z ]{3,24}? and (?:the )?[a-z]+(?: gate)?)/.exec(t); if (c) t = t.slice(0, c.index + c[0].length) + t.slice(c.index + c[0].length).replace(/\b(?:in|on|along) (?:that|the same) (?:corridor|passage|tunnel)\b/, `in the ${c[0]}`); }
  // ("a dormitory left of the treasury and a canteen to the right of it": of the treasury)
  return t.replace(/\b((?:left|right|north|south|east|west|side) of|next to|beside|above|below|under) (?:it|that)\b(?! \w+ing)/g, (m, prep, i) => { const p = map.places.find(q => q.id === nearIn(t.slice(0, i), map.places) && besideIn(t.slice(0, i), map).some(b => b.p === q)); return p ? `${prep} the ${wordOf(p)}` : m; });
}
const wordOf = p => ROOM_LABEL[p.kind] || ({ heart: 'furnace', portal: 'portal', hero_gate: 'front gate', cavern: 'cavern' })[p.kind] || String(p.id).replace(/_/g, ' ');
// a job for each piece: "a gym in the corner, and a trap by the gate"
export const clauses = t => String(t).split(/[.!?;]+\s+|,?\s+(?:and then|and also|and|then|plus)\s+(?=(?:(?:please|also|then|stick|put|build|make|dig|mine|get|set|lay|place|add|a|an|another|some|the|one|two) )+(?:\w+ ){0,3}?(?:trap|gold|tunnel|gym|library|canteen|dormitory|treasury|workshop|detention|torture|lost property|beds?|room|passage))/).filter(s => /[a-z]/.test(s));
// the place that is named at the start of these words ("the front gate caves": the gate, not a cave)
function placeAt(s, map) { const w = s.replace(/^\s*(?:the |my |our |that |this |very |big |little |small |old )*/, '').replace(/^((?:\w+ )?(?:gate|furnace|portal|mushrooms?|boulder)) (?:rooms?|caves?|caverns?|chambers?|area)\b/, '$1').split(/[,.;!?]|\b(?:and|so|with|but|where|please|pls|then|down|up|straight|to|from)\b/)[0]; if (!w.trim()) return null;
  const spot = map.places.find(p => p.kind === 'spot' && w.includes(String(p.id).replace(/s$/, '').split(' ').at(-1))); return spot || map.places.find(p => p.id === nearIn(w, map.places)) || null; }
export function partIn(text, map) {
  const t = ' ' + text + ' '; let m, x = null, z = null, at = null;
  const two = new RegExp(`\\b(?:(${V0})(?:[- ]hand)?(?: and|,)?[- ]?(${H})|(${H})(?:[- ]hand)?(?: and|,)?[- ]?(${V0}))\\b(?:[- ]hand)?(?: ${PART})?(?: (?:of|in|inside|on)( .{3,40}))?`), one = new RegExp(`\\b(?:at|in|on|to|along|against|by|up|down|near|over)?(?: at| in| on)? ?(?:the )?(?:very |far |whole )?(${V0}|${H})\\b(?:[- ]hand)?(?: ${PART})?(?: of( .{3,40}))`), hand = new RegExp(`(?<!\\b(?:its|their|on) (?:the )?)\\b(${V0}|${H})(?:[- ]hand)? ${PART}\\b(?! of)`);
  if ((m = two.exec(t))) { z = Z[m[1] || m[4]]; x = X[m[2] || m[3]]; at = m[5]; }
  else if ((m = one.exec(t))) { z = Z[m[1]] || null; x = X[m[1]] || null; at = m[2]; }
  else if ((m = hand.exec(t))) { z = Z[m[1]] || null; x = X[m[1]] || null; }
  else return null;
  let p = at && placeAt(at, map); if (at && !p) return null;
  if (p && p.kind !== 'cavern' && !new RegExp(`\\b${PART}\\b`).test(m[0].slice(0, m[0].length - at.length))) return null;   // ("north of the furnace": beside it, no part of it)
  // ("in the furnace room, top left corner", "inside the portal room on the right")
  if (!p) { const q = /\b(?:in|inside|into) (the .{3,30})/.exec(t.replace(m[0], ' , ')); p = q && placeAt(q[1], map) || null; if (p && !/^(?:cavern|heart|portal|hero_gate)$/.test(p.kind)) p = null; p ||= besideIn(t.replace(m[0], ' , '), map).map(o => o.p).find(q => /^(?:heart|portal|hero_gate)$/.test(q.kind)) || map.places.find(q => q.kind === 'cavern'); }
  return p && /^(?:cavern|heart|portal|hero_gate)$/.test(p.kind) ? { p, x, z, said: m[0] } : null;
}
const SIDED = /\b(?:to the |on the |just |right |directly |straight |up |down |out )*(left|right|north|south|east|west|above|below|under|underneath|beneath|over)(?:[- ]hand)?(?: side)?(?: (?:of|from))? (the|my|our|that) (.{3,40})/g, NEXT = /\b(?:next to|right by|beside|near|by|close to|touching|against|along) ((?:the|my|our|that) .{3,40})/g;
const DIR = { above: 'n', over: 'n', north: 'n', below: 's', under: 's', underneath: 's', beneath: 's', south: 's', left: 'w', west: 'w', right: 'e', east: 'e' };
export function besideIn(text, map, not = null) {
  const out = [], add = (p, side) => { if (p && p !== not && p.kind !== 'cavern' && !out.some(o => o.p === p)) out.push({ p, side }); }; let m;
  SIDED.lastIndex = NEXT.lastIndex = 0; while ((m = SIDED.exec(text))) { if (/^(?:left|right|north|south|east|west)$/.test(m[1]) && !/ (?:of|from) /.test(m[0].slice(0, m[0].length - m[3].length))) { SIDED.lastIndex = m.index + m[1].length; continue; } add(placeAt(m[3], map), DIR[m[1]]); SIDED.lastIndex = m.index + m[0].length - m[3].length; }
  { const f = /\b(?:in|inside|into)(?: the (?:middle|centre|center) of)? (the .{3,30})/.exec(text), p = f && placeAt(f[1], map); if (p && /^(?:heart|portal|hero_gate)$/.test(p.kind) && !out.length) add(p, null); }
  while ((m = NEXT.exec(text))) { const s = /\bon (?:its|the) (left|right|north|south|east|west|top|bottom)(?:ern)?(?:[- ]hand)?(?: side)?\b/.exec(text.slice(m.index)); add(placeAt(m[1], map), s ? X[s[1]] || Z[s[1]] : null); NEXT.lastIndex = m.index + 4; }
  return out;
}
const box = p => ({ x0: Math.ceil(p.x0), x1: Math.floor(p.x1), z0: Math.ceil(p.z0), z1: Math.floor(p.z1) });
// how far this rectangle is from what was wished: 0 is just as said, null is not it at all
function miss(b, part, by, map, gap = 0) {
  let s = 0; const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  if (part) { const P = box(part.p); if (part.p.kind === 'cavern') { if (b.x0 < P.x0 || b.x1 > P.x1 || b.z0 < P.z0 || b.z1 > P.z1) return null; const mx = (P.x0 + P.x1) / 2, mz = (P.z0 + P.z1) / 2; if (part.x === 'e' && cx > mx || part.x === 'w' && cx < mx || part.z === 'n' && cz > mz || part.z === 's' && cz < mz) return null; s += part.x === 'e' ? b.x0 - P.x0 : part.x === 'w' ? P.x1 - b.x1 : by.length ? 0 : Math.abs(cx - (P.x0 + P.x1) / 2) * .4; s += part.z === 'n' ? b.z0 - P.z0 : part.z === 's' ? P.z1 - b.z1 : by.length ? 0 : Math.abs(cz - (P.z0 + P.z1) / 2) * .4; }
    else { const dx = Math.max(P.x0 - b.x1, b.x0 - P.x1, 0), dz = Math.max(P.z0 - b.z1, b.z0 - P.z1, 0); if (dx + dz > 4) return null; s += dx + dz; const mx = (P.x0 + P.x1) / 2, mz = (P.z0 + P.z1) / 2; if (part.x) { if ((part.x === 'e' ? mx - cx : cx - mx) < 1) return null; } else s += Math.abs(cx - mx); if (part.z) { if ((part.z === 'n' ? mz - cz : cz - mz) < 1) return null; } else s += Math.abs(cz - mz); } }
  for (const { p, side } of by) { const P = box(p), dx = Math.max(P.x0 - b.x1, b.x0 - P.x1, 0), dz = Math.max(P.z0 - b.z1, b.z0 - P.z1, 0), on = !side || (side === 'n' ? b.z1 < P.z0 : side === 's' ? b.z0 > P.z1 : side === 'e' ? b.x1 < P.x0 : b.x0 > P.x1); if (!on) return null; const along = side === 'n' || side === 's' ? dx : dz; if (side && along > 0) return null; if (dx + dz > (part ? 12 : 4)) return null; s += Math.abs(Math.max(0, dx + dz - 1) - gap) * (part ? .8 : 1.5); s += side ? .8 * Math.abs(side === 'n' || side === 's' ? cx - (P.x0 + P.x1) / 2 : cz - (P.z0 + P.z1) / 2) : dx && dz ? 1 : 0; }
  return s;
}
export function roomSpot(text, intent, map, solve) {
  text = text.replace(/,? ?\b(?:that way|so that|so (?:the|they|we|i|he|nobody|it)|because|then (?:the|they|we)|or (?:the|they)|they (?:can|will))\b.*$/, '');   // (the reason for it is not the place)
  const gap = +(/\bgap(\d)/.exec(text)?.[1] || 0); text = text.replace(/\bgap\d\b/g, ' ');
  const own = map.places.filter(p => p.kind === intent.kind), part = partIn(text, map), t = part ? text.replace(part.said, ' , ') : text;
  const by = besideIn(t, map).filter(o => !(own.includes(o.p) && !/\b(?:second|another|existing|other|one we(?:'ve)? (?:have|got)|more|number two|number 2|2nd)\b/.test(text))); if (!part && !by.length || /\bbetween\b|\bfar from\b|\baway from\b|\bnot\b|\bdon'?t\b/.test(text)) return null;
  const said = /\d|\b(?:two|three|four|five|six|seven)\b/.test(text) && sizeOf(text), size = said || sizeOf(text) || { w: intent.w || 3, h: intent.h || 3 }; if (size.error) return null;
  const rocky = /\b(?:rock|dig|solid|carve|hollow|excavate|clear out)\b/.test(text), B = map.bounds, dims = [[size.w, size.h]]; if (size.w !== size.h && !said) dims.push([size.h, size.w]);
  // (both a part and a neighbour, and no place has both: the part)
  for (const By of part && by.length ? [by, []] : [by]) { const got = search(By); if (got) return got; }
  if (part && size.w * size.h > 9) for (const [a, b] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [2, 2], [3, 3]]) if (size.w - a > 1 && size.h - b > 1) { dims.splice(0, dims.length, [size.w - a, size.h - b]); const got = search(by); if (got) return { ...got, miss: 9, smaller: true, why: `${size.w} by ${size.h} does not fit there` }; }
  return null;
  function search(by) { let best = null, bs = part && !by.length ? 12 : 6; for (const [w, h] of dims) for (let x = B.x0; x <= B.x1 - w + 1; x++) for (let z = B.z0; z <= B.z1 - h + 1; z++) {
    const m = miss({ x0: x, x1: x + w - 1, z0: z, z1: z + h - 1 }, part, by, map, gap); if (m === null || m >= bs) continue; const cells = rect(x, z, w, h), rock = cells.filter(c => map.isRock(c.x, c.z)).length, s = m + (rocky ? .5 * (cells.length - rock) : rock * (part?.p.kind === 'cavern' ? 1 : .25)); if (s >= bs) continue;
    const r = solve(intent.act === 'dig' ? { act: 'dig', cells } : { act: 'room', kind: intent.kind, cells }, map); if (r.error) continue; const s2 = s + (r.way || 0) * .4; if (s2 < bs) { bs = s2; best = { ...r, off: m }; } }
  if (best && gap && by[0]) { const P = box(by[0].p), C = best.room?.cells || best.area, xs = C.map(c => c.x), zs = C.map(c => c.z), d = Math.max(P.x0 - Math.max(...xs), Math.min(...xs) - P.x1, 0) + Math.max(P.z0 - Math.max(...zs), Math.min(...zs) - P.z1, 0) - 1; if (d !== gap) return { ...best, miss: 9, why: 'there is no room to leave a gap there' }; }
  return best && { ...best, miss: best.off }; }   // (no place for that size: a smaller one there, and it is said)

}
// a way through floor from one place to another, and the trap in its narrow part, the middle of it
export function trapOnWay({ a, z }, map, solve) {
  const A = box(a), G = box(z), near = (P, c, d) => c.x >= P.x0 - d && c.x <= P.x1 + d && c.z >= P.z0 - d && c.z <= P.z1 + d, floor = (x, y) => !map.isRock(x, y) && !map.isEdge(x, y), q = rect(A.x0 - 1, A.z0 - 1, A.x1 - A.x0 + 3, A.z1 - A.z0 + 3).filter(c => floor(c.x, c.z)).map(c => ({ ...c, up: null })), seen = new Set(q.map(c => c.x + ',' + c.z));
  while (q.length) { const c = q.shift(); if (near(G, c, 1)) { const W = []; for (let u = c; u; u = u.up) W.push(u); const thin = W.filter(u => map.isFloor(u.x, u.z) && !map.isTrap?.(u.x, u.z) && !(near(A, u, 0) || near(G, u, 0)) && (!floor(u.x - 1, u.z) && !floor(u.x + 1, u.z) || !floor(u.x, u.z - 1) && !floor(u.x, u.z + 1))); if (!thin.length) return null; const r = solve({ act: 'trap', cells: [{ x: thin[thin.length >> 1].x, z: thin[thin.length >> 1].z }] }, map); return r.error ? null : r; }
    for (const [x, y] of NB) { const k = (c.x + x) + ',' + (c.z + y); if (!seen.has(k) && floor(c.x + x, c.z + y)) { seen.add(k); q.push({ x: c.x + x, z: c.z + y, up: c }); } } }
  return null;
}
// the gold that touches what is named, on the side or the wall that was said; or the gold at the end of a tunnel ("from the portal west to the
// nearest gold", "to the gold furthest down on the left"). V: the veins
export function goldSpot(text, map, V, solve) {
  const mids = V.map(g => { const xs = g.map(c => c.x), zs = g.map(c => c.z); return { g, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 }; }), dig = L => { const r = L.length ? solve({ act: 'gold', cells: L.flatMap(q => q.g) }, map) : null; return r && !r.error ? r : null; }; let m;
  const gap = (q, P) => Math.max(P.x0 - q.x1, q.x0 - P.x1, 0) + Math.max(P.z0 - q.z1, q.z0 - P.z1, 0);
  if ((m = /\b(?:on|at|along|in|against) the (?:far )?(left|right|top|bottom|north|south|east|west)(?:ern)?(?:[- ]hand)? (?:wall|edge|side) of (the .{3,30})/.exec(text)) && !/\b(?:tunnel|from)\b/.test(text)) { const p = placeAt(m[2], map); if (p) { const P = box(p), s = X[m[1]] || Z[m[1]], got = dig(mids.filter(q => gap(q, P) <= 1 && (s === 'e' ? q.x1 <= P.x0 : s === 'w' ? q.x0 >= P.x1 : s === 'n' ? q.z1 <= P.z0 : q.z0 >= P.z1))); if (got) return got; } }
  // ("the 2 gold on top of the canteen", "that gold up by the top left corner of the furnace")
  if ((m = /\bgold\b[^.!?]{0,24}?\b(?:on (top) of|(above|over|below|under|underneath|beneath)|(left|right|north|south|east|west) of|(top|bottom|north|south)[ -]?(left|right|east|west)(?: corner)? of) (the .{3,30})/.exec(text)) && !/\b(?:tunnel|from|closest|nearest|furthest|farthest)\b/.test(text)) { const p = placeAt(m[6], map); if (p && p.kind !== 'cavern') { const P = box(p), S = [m[1] ? 'n' : null, DIR[m[2]], DIR[m[3]], Z[m[4]], X[m[5]]].filter(Boolean), on = (q, d) => d === 'n' ? q.z0 < P.z0 : d === 's' ? q.z1 > P.z1 : d === 'e' ? q.x0 < P.x0 : q.x1 > P.x1, L = mids.filter(q => S.every(d => on(q, d)) && gap(q, P) < (S.length > 1 ? 5 : 4)).sort((a, b) => gap(a, P) - gap(b, P)); const got = dig(L.slice(0, 1)); if (got) return got; } }
  if ((m = /\b(?:touching|next to|beside|right by|around|against|closest to|nearest(?: to)?) (the .{3,40})/.exec(text)) && !/\b(?:tunnel|from)\b/.test(text)) { const p = placeAt(m[1], map); if (!p) return null; const P = box(p), w = /\b(?:on|at|in|to|along) (?:its|the) (left|right|top|bottom|north|south|east|west)\b/.exec(text.replace(m[0].slice(0, 14), ' ')), s = w && (X[w[1]] || Z[w[1]]), L = mids.filter(q => gap(q, P) <= 1 && (!s || (s === 'e' ? q.x1 < P.x0 + 1 : s === 'w' ? q.x0 > P.x1 - 1 : s === 'n' ? q.z1 < P.z0 + 1 : q.z0 > P.z1 - 1))); return dig(L); }
  if ((m = /\b(?:tunnel|dig|passage|way)\b.*?\bfrom (the .{3,40}?)\b(?=(?: out| going| straight| back)*(?: (?:north|south|east|west|left|right|up|down))* to (?:the|that|some) (?:\w+ ){0,2}?gold)/.exec(text) || /\b(?:tunnel|passage)\b.*\bfrom (the .{3,30}?) to (?:the |that )?(?:bit of |piece of )?gold/.exec(text))) {
    const p = placeAt(m[1], map); if (!p) return null; const P = box(p), rest = text.replace(m[1], ' '), dirs = [...new Set([...rest.matchAll(new RegExp(`\\b(${V0}|${H}|up|down)\\b`, 'g'))].map(w => X[w[1]] || Z[w[1]] || (w[1] === 'up' ? 'n' : 's')))], cx = (P.x0 + P.x1) / 2, cz = (P.z0 + P.z1) / 2;
    const L = mids.filter(q => dirs.every(d => d === 'e' ? q.x < cx : d === 'w' ? q.x > cx : d === 'n' ? q.z < cz : q.z > cz)), far = /\b(?:furthest|farthest|far|corner|way out)\b/.test(rest), d = q => gap(q, P), out = q => dirs.reduce((s, k) => s + (k === 'e' ? cx - q.x : k === 'w' ? q.x - cx : k === 'n' ? cz - q.z : q.z - cz), 0); L.sort((a, b) => far ? out(b) - out(a) : d(a) - d(b)); return dig(L.slice(0, 1)); }
  return null;
}
// a trap on free floor beside what was named, on the side that was said
export function trapSpot(text, map, solve) {
  // (told by one place and a side: "the corridor east of the furnace", "at the south exit of the cavern, in the narrow bit")
  const n = /\b(?:corridor|passage|tunnel|narrow (?:bit|part)|exit|entrance|way (?:in|out))\b/.test(text) && !/\bbetween\b/.test(text) && (/\b(left|right|north|south|east|west|top|bottom)(?:ern)? (?:exit|entrance|way out|way in|door|end) (?:of|from) (the .{3,30})/.exec(text) || /\b(?:corridor|passage|tunnel)\b[^.,]{0,14}?\b(left|right|north|south|east|west|above|below|under)(?: of)? (the .{3,30})/.exec(text)), P1 = n && placeAt(n[2], map);
  if (P1) { const P = box(P1), side = DIR[n[1]] || Z[n[1]], floor = (x, z) => !map.isRock(x, z) && !map.isEdge(x, z), L = []; for (let x = map.bounds.x0; x <= map.bounds.x1; x++) for (let z = map.bounds.z0; z <= map.bounds.z1; z++) { if (!map.isFloor(x, z) || map.isTrap?.(x, z) || !(!floor(x - 1, z) && !floor(x + 1, z) || !floor(x, z - 1) && !floor(x, z + 1))) continue; const dx = Math.max(P.x0 - x, x - P.x1, 0), dz = Math.max(P.z0 - z, z - P.z1, 0), ok = side === 'n' ? z < P.z0 : side === 's' ? z > P.z1 : side === 'e' ? x < P.x0 : x > P.x1; if (ok && dx + dz < 7) L.push({ x, z, d: dx + dz }); } L.sort((a, b) => a.d - b.d); if (L.length) { const g = solve({ act: 'trap', cells: [{ x: L[0].x, z: L[0].z }] }, map); if (!g.error) return g; } }
  if (/\b(?:between|bend|corridor|passage|tunnel|halfway|path|front of)\b/.test(text)) return null; const by = besideIn(text.replace(/\boutside\b(?: of)?/g, 'next to').replace(/\bdoor\b/g, ' '), map)[0]; if (!by) return null; const P = box(by.p); let best = null, bs = 3;
  for (let x = P.x0 - 4; x <= P.x1 + 4; x++) for (let z = P.z0 - 4; z <= P.z1 + 4; z++) { if (!map.isFloor(x, z) || map.isTrap?.(x, z)) continue; const m = miss({ x0: x, x1: x, z0: z, z1: z }, null, [by], map); if (m !== null && m < bs) { bs = m; best = { x, z }; } }
  if (!best) return null; const r = solve({ act: 'trap', cells: [best] }, map); return r.error ? null : r;
}
// "from the canteen DOWN to the detention room", "between the cavern and the front gate caves", "connect the gate to the portal"
export function endsIn(text, map) {
  const m = /\b(?:from|between|connect(?:s|ing)?|join(?:s|ing)?|link(?:s|ing)?) (.{3,45}?),? (?:(?:straight |right |back |all the way |out |over |across )*(?:down |up |east |west |north |south |left |right )?(?:to|into|towards?|and|with)) (.{3,45})/.exec(text); if (!m) return null; const a = placeAt(m[1], map), z = placeAt(m[2], map); return a && z && a !== z ? { a, z } : null;
}
