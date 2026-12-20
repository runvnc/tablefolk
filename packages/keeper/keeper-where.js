// keeper-where.js: the finer half of "where" in an order, and what is said beside one (2026-12-20). "No, not next to my gold! up
// against the north wall" was offered the same spot again, and the second half of "build the bedrooms south of the treasury.
// And tell me your name story" was never answered.    (no game in it: tools/keeper-where-test.mjs)
//   whereIn(text, places, always) -> { text: without those words, notNear: place id | null, wall: 'n' | 's' | 'e' | 'w' | null }
//       always: take "far from ..." out too (else only beside a corner or a wall: alone, keeper-ask.js has its own rule for it)
//   oneOf(text, label) -> text with "one" said by its name ("ok build one in the corner")   | null: there is none in it
//   asideIn(text, isOrder) -> the personal questions in it, '' for none
import { nearIn, cornerOf, kindIn } from './keeper-plan.js';
const SIDE = { north: 'n', top: 'n', upper: 'n', back: 'n', south: 's', bottom: 's', lower: 's', front: 's', east: 'e', right: 'e', west: 'w', left: 'w' };
const WALL = /[,;]?\s*(?:but |and |right |hard |just |up |back |put it |over )*(?:against|along|on|by|at|to|touching|next to|near|beside) (?:the |its |that )?(?:far )?(north|south|east|west|top|bottom|left|right|upper|lower|back)(?:ern)?(?:[- ]?hand)? wall\b/i;
const AWAY = /[,;]?\s*(?:but |and |please )*(?:(not|never|nowhere|don'?t (?:build|put) (?:it|that))(?: too| right| so)? (?:next to|near|close to|beside|by|against)|(?:well |as )?(?:far|away|far away|well away) from) (?:the |my |our |your |all (?:the |my ))?([a-z' -]{3,24}?)(?=$|[,.;!?]| (?:please|and|but|up|in|on|at|so|if|as|this)\b)/i;
const PLACE = (t, places) => nearIn(t, places) || (/\b(?:gold|treasure|money|loot|coins?)\b/.test(t) ? places.find(p => p.kind === 'treasury')?.id : null) || null;
export function whereIn(text, places = [], always = false) {
  let t = String(text || ''), notNear = null, wall = null; const w = WALL.exec(t); if (w) { wall = SIDE[w[1].toLowerCase()]; t = t.slice(0, w.index) + ' ' + t.slice(w.index + w[0].length); }
  const a = AWAY.exec(t); if (a && (a[1] || always || wall || cornerOf(t.toLowerCase()))) { const p = PLACE(a[2].toLowerCase(), places); if (p || /\b(?:door|entrance|way in|exit)\b/i.test(a[2])) { notNear = p; t = t.slice(0, a.index) + ' ' + t.slice(a.index + a[0].length); } }
  return { text: t.replace(/\s+/g, ' ').replace(/^\s*[!.,;]+\s*/, '').trim(), notNear, wall };
}
export function oneOf(text, label) {
  if (!label || kindIn(String(text).toLowerCase())) return null; const m = /\b(?:build|make|put|set up|dig|mark|want|need|have|get|place|do)\b(?: (?:me|us|just|up))? (one)\b(?! (?:more|of|side|by one))/i.exec(text) || /^\W*(?:(?:ha|ok|okay|right|yes|good|fine|then|well|and)\W+)*(one) (?:in|by|near|next|on|at|beside)\b/i.exec(text); if (!m) return null;
  const i = m.index + m[0].lastIndexOf(m[1]) ; return `${text.slice(0, i)}${/^[aeiou]/.test(label) ? 'an' : 'a'} ${label}${text.slice(i + 3)}`;
}
const ASIDE = /\b(?:who|what|why|how|where|when|do|did|are|have|were|was|is)(?:'s|'re)? (?:[a-z']+ ){0,4}?(?:you|your|yourself|ya)\b|\btell (?:me|us) (?:about|your|a|why|how|what|the story)\b/i;
export function asideIn(text, isOrder = () => false) {
  return String(text || '').split(/(?<=[.?!])\s+|[,;]?\s+(?:and|oh and|also|but)\s+(?=tell (?:me|us)\b|(?:what|who|how|why) )/i).map(s => s.replace(/^(?:and|oh|also|but)\s+/i, '').trim()).filter(s => s && ASIDE.test(s) && !isOrder(s)).join(' ').slice(0, 200);
}
