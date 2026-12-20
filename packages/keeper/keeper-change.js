// keeper-change.js: the words that change work already asked for (2026-12-20). keeper-ask.js reads what is to be done; this reads what is
// NOT to be done any more, what comes first, and what was meant instead. "Forget the library for now" marked a second
// library, "Cancel the library. Only gold." was "already on the list" (a fourth first-time player).
// No game in it: tools/keeper-change-test.mjs.
//   readChange(text, { places, last }) -> null | { off: [target], only, first, down: [target], fix, ask, rest }
//     last: the intent of the last order, when it is fresh (else null)
//     target: { what: 'room' | 'gold' | 'dig' | 'trap' | 'all' | 'last', kind, near, side }
//     off: marks to come off · only: everything but this comes off · first: this before the rest · down: a room that may stand already
//     fix: the last intent, corrected · ask: something is wrong with the last order and nobody said what · rest: the other words, to be read as orders
import { nearIn, kindIn, sizeOf, sideOf, cornerOf, TYPOS } from './keeper-plan.js';
import { whereIn } from './keeper-where.js';

const norm = s => String(s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”"]/g, ' ').replace(/\s+/g, ' ').trim();
const FILL = /^(?:\W|(?:and|but|then|so|ok|okay|oh|ah|argh|ugh|hey|oi|hm+|um+|er+m*|well|right|now|please|pls|just|boss|lads|lad|guys|boys|everyone|everybody|all of you|you lot|you|wait|hang on|hold on|sorry|actually|yes|yeah|listen|look|tibb|snag|mook|fidget|grot|scrap|wick|kobolds?|on second thoughts?|changed my mind|i changed my mind|i'?ve changed my mind|can you|could you|would you|let'?s|maybe|better|for now|also)\b[\s,.!:;-]*)+/;
const NO = /^(?:no|nope|nah|not|non)\b[\s,.!:;-]*/;
const VERBS = "cancel|call off|forget(?: about)?|scrap|scratch|drop|ditch|abandon|skip|leave(?: out| off)?|never ?mind(?: about)?|hold off(?: on| with)?|pause|postpone|put off|delay|shelve|stop|quit|halt|cease|bin|nix|no more|don'?t bother(?: with| about)?|do not bother(?: with| about)?|no need (?:for|of|to)|take (?:off|back)|without|(?:i|we) (?:really )?(?:don'?t|do not|no longer|dont) (?:want|need|care about)(?: (?:the|a|any|that))?|(?:don'?t|do not|dont|never) (?:build|dig|make|do|start|finish|touch|mine|want|need|continue|work on|go on with|waste time on)";
const OFF = new RegExp(`^(?:${VERBS})\\b\\s*(.*)$`), DOWN = /^(?:(?:tear|knock|pull|take|rip|bring|smash|break) (?:down|out|apart|away|up)|remove|get rid of|demolish|destroy|delete|bulldoze|undo|dismantle|clear away|unbuild|un-?build|close(?: down)?)\b\s*(.*)$/;
const DOWN2 = /^(?:tear|knock|pull|take|rip|bring|smash|break|close) (?:the |that |this |my |our )?(.+?) (?:down|out|apart|away|up)\b/;
const LATER = /^(?:the |that |your |our |my )?(.{3,30}?) (?:can wait|must wait|has to wait|will have to wait|is (?:off|cancell?ed|not needed|on hold|postponed)|(?:doesn'?t|does not|don'?t) matter(?: now)?|later(?: on)?|is not (?:needed|important)|isn'?t (?:needed|important))\b/;
const GOLD = /\b(?:gold\w*|veins?|shin(?:y|ies)|ore|nuggets?|seams?|glitter\w*|mining|coins?|money)\b/, DIG = /\b(?:dig\w*|tunnel\w*|holes?|passage|corridor|excavat\w*|rock|picks?)\b/, ALL = /\b(?:everything(?: else)?|it all|all (?:of )?(?:it|that|this|work|the (?:work|marks|jobs|orders))|the lot|all (?:work|marks|jobs|orders)|whatever (?:you'?re|you are) doing|what (?:you'?re|you are) doing|other (?:jobs|work|stuff|things)|the rest)\b/, LAST = /^(?:(?:it|that|this|them|those|that one|this one|the last (?:one|order|thing|bit)|that (?:last )?(?:order|job|mark|thing|idea)|the (?:order|job|mark|idea)|my last order|what i said|about it|about that)\b|$)/;
function targetOf(text, places) {
  const t = norm(text).replace(/\b(?:for now|for the moment|right now|just now|at once|please|boss|today|completely|entirely|at all|already|immediately)\b/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,.!]+|[\s,.!?]+$/g, '');
  const kind = kindIn(t.replace(/\b(?:spike |bear )?traps?\b/g, ' ')), trap = /\btraps?\b/.test(t), near = nearIn(t.replace(/\btraps?\b/g, ' '), places), side = sideOf(t);
  if (trap && !/\b(?:room|shop|workshop)\b/.test(t)) return { what: 'trap', kind: null, near: near || null, side };
  if (GOLD.test(t) && !(kind && kind !== 'treasury') && !/\btreasur/.test(t)) return { what: 'gold', kind: null, near: near || null, side: side || null };
  if (kind) return { what: 'room', kind, near: null, side: null };
  if (ALL.test(t)) return { what: 'all' };
  if (DIG.test(t)) return { what: 'dig', kind: null, near: near || null, side: side || null };
  if (LAST.test(t)) return { what: 'last' };
  if (/^(?:work|working|for a (?:bit|moment|while|sec)|a moment|everyone|everybody)\b/.test(t)) return { what: 'all' };
  return null;
}
const MORE = /\b(?:too|also|another|as well|one more|next|second|in addition|extra)\b/, ORDERVERB = /\b(?:build|make|dig|mine|put|claim|set up|construct|get|want|need)\b/;
const bigger = (n, up) => Math.max(2, Math.min(9, n + (up ? 1 : -1)));

// ---- who does it, and what was struck off taken up again
//   hands: { who: name | 'you' | 'all', on: target }   ("put Mook on the gold", "you two do the library", "everyone on the gold")
//   again: target | { what: 'last' }                   ("finish it then", "put the library back", "carry on with the library")
const NAMES = 'tibb|snag|mook|fidget|grot|scrap|wick|him|her|them|it|that one|this one|somebody|someone|everyone|everybody|all of (?:you|them)|all hands|the (?:other|others|rest)(?: of you)?|one of you|two of you|you two|you(?: lot)?|yourself';
const HANDS = new RegExp(`\\b(?:(?:put|set|send|get|stick|move|have|let|want) (${NAMES})(?: back)? (?:on|onto|to|at|do|doing|dig|digging|help(?: with| on)?|work(?:ing)? on|over to)|(${NAMES})\\W+(?:(?:can|should|must|go(?: and)?|please|just) )*(?:do|get on(?: with)?|work on|get on|help(?: with| on)?|switch to|go to|on)) (?:with )?(?:to |on )?(?:the |that |our |my )?(.{2,40})$`);
const AGAIN = /^(?:(?:go on|then|just|please|ok|fine|actually|no|ugh|well|so|and|but)[\s,.]+)*(?:finish|resume|restart|continue|carry on(?: with)?|go (?:on|back)(?: with)?|back(?= to\\b)|keep going(?: with)?|put|bring|do|build|start|get on with)\b(.*)$/;
function handsIn(d, places) { const m = d.match(HANDS); if (!m) return null; const on = targetOf(m[3], places); if (!on || on.what === 'all' || on.what === 'last' && !/^(?:it|that)\b/.test(m[3])) return null; const w = m[1] || m[2]; return { who: /^(?:you|yourself)$/.test(w) ? 'you' : /^(?:you lot|every|all)/.test(w) ? 'all' : w, on }; }
function againIn(d, places) {
  const m = d.match(AGAIN); if (!m) return null; const r = m[1].trim(), back = /\b(?:back(?: (?:on|up))?|again|after all|too after all|where (?:we|you) (?:left|stopped)|as (?:it was|before)|the same)\b/.test(r), verb = /^(?:\W|go on|then|just|please|ok|fine|actually|no|ugh|well|so|and|but)*(?:finish|resume|restart|continue|carry on|go back to|go on|keep going|back to)/.test(d);
  if (!back && !verb) return null; const q = r.replace(/\b(?:with|back(?: (?:on|up))?|again|after all|then|now|please|where (?:we|you) (?:left|stopped)(?: off)?|as (?:it was|before)|on the list)\b/g, ' ').replace(/\s+/g, ' ').trim(); if (/\b\d|\bfirst\b/.test(q)) return null;
  if (/^to (?:what|work|your work|it|normal|business)\b/.test(q) || /^(?:all|everything|the lot)$/.test(q)) return { what: 'all' }; if (!q) return { what: 'all' }; const t = targetOf(q, places); return !t || t.what === 'all' && !verb ? null : t;
}

// several hands in one line: "just Snag on it, the others can finish the library"
export function readHands(text, { places = [], struck = false } = {}) {
  const parts = norm(text).replace(/[.!?]+$/, '').split(/[,;.]\s+|\s+and (?=(?:the (?:others?|rest)|you|everyone|tibb|snag|mook|fidget|grot|scrap|wick)\b)/).filter(Boolean), out = [];
  for (const p of parts) { const only = /^(?:(?:no|ok|right|so|and|but),? )*(?:just|only)\b/.test(p), q = p.replace(/^(?:(?:no|ok|right|so|and|but|then|well),? )*(?:just |only )?/, ''), h = handsIn(q, places); if (h) { out.push({ ...h, only }); continue; }
    const m = q.match(new RegExp(`^(${NAMES}) (?:(?:can|should|must|may|will|to) )?((?:finish|resume|continue|carry on|go back to|keep|do|build|get on)\\b.*)$`)), a = m && (againIn(m[2], places) || targetOf(m[2].replace(/^\w+/, ''), places)); if (a) { out.push({ who: m[1], on: a, again: true }); continue; }
    const s = q.match(new RegExp(`^(${NAMES}) on (?:it|that|this)$`)); if (s) { out.push({ who: s[1], on: { what: 'last' }, only }); continue; } return null; }
  return out.length > 1 || out[0]?.only ? out : null;
}
// "Dig a library... wait no a canteen... put it north of the gate", "a canteen extension, a dormitory annex I mean, by the gate":
// somebody who corrects themselves in one breath. What counts is the second thing
export function selfFix(text) {
  const s = String(text || ''); let m = s.match(/^(.+?)[\s.,…-]+(?:(?:wait|no|sorry|hm+|um+|er+|actually|rather|or rather|i mean|scratch that|make that)[\s.,…!-]+)+(.+)$/i);
  if (m && !/^(?:no|not|wait)\b/i.test(m[1].trim())) { const a = kindIn(m[1]), b = kindIn(m[2].replace(/\b(?:near|next to|by|beside|of|under|below|above|behind) .*$/i, ' ')); if (a && b && a !== b) return `${/\b(?:build|make|put|dig|want)\b/i.test(m[2].split(/[.,…]/)[0]) ? '' : 'build '}${m[2].replace(/[.…]{2,}\s*(?:hm+ |um+ |and )?(?:put|make|have) (?:it|that) /i, ' ').replace(/[.…]{2,}/g, ' ')}`; }
  m = s.match(/^(.*?)([^,.;]+?),? i mean(?:t)?\b[,.]?(.*)$/i); if (m && m[1]) { const a = kindIn(m[1]), b = kindIn(m[2]); if (a && b && a !== b) return `build ${m[2].trim().replace(/ (?:annex|extension|thing|room)$/i, '')}${m[3]}`; }
  return s;
}
export function readChange(text, opt = {}) {
  const { places = [], last = null } = opt, W = last?.act === 'room' && whereIn(text, places, true);
  // ("no, not next to my gold! up against the north wall": the same room, elsewhere)
  if (W && (W.wall || W.notNear)) { const k = kindIn(W.text.toLowerCase()); if (!(k && ORDERVERB.test(W.text.toLowerCase()) && k !== last.kind)) { const r = /[a-z]{3}/i.test(W.text.replace(/\b(?:no|not|there|put|move|build|make|it|that|one|please|boss|ok|but|and|i|said|the|a)\b/gi, ' ')) ? readChange1(W.text, opt) : null; if (!r || r.fix || r.ask) { const f = { ...last, ...(r?.fix || {}) }; delete f.avoid;
    if (W.notNear) { f.notNear = W.notNear; if (f.near === W.notNear) { f.near = places.find(p => p.kind === 'cavern')?.id || null; f.side = null; } }
    if (W.wall) { f.wall = W.wall; f.side = null; f.corner = null; const at = places.find(p => p.id === f.near); if (!at || at.kind !== 'cavern') f.near = places.find(p => p.kind === 'cavern')?.id || null; }
    return { off: [], only: null, first: null, down: [], ask: false, ...(r || {}), fix: f, rest: '' }; } } }
  return readChange1(text, opt);
}
function readChange1(text, { places = [], last = null, struck = false } = {}) {
  let t = TYPOS.reduce((t, [re, to]) => t.replace(re, to), norm(text)); if (!t) return null;
  { const v = t.replace(/[.!?]+$/, '').replace(/^(?:\W|ok|okay|right|well|then|now|so|and|please|ugh|fine|no|yes|oi|hey)+\b\s*/, '').trim(), u = v.replace(FILL, '').trim(), h = handsIn(v, places), a = struck && againIn(v, places); if (h) return { off: [], down: [], rest: '', hands: h }; { const M = struck && v.match(/^(.*?)[,.;!]* ?\b(?:but|just|only|and) not (?:the |that |with )?(.+?)(?:,.*)?$/), y = M && againIn(M[1].replace(/[\s,.]+$/, ''), places), no = M && targetOf(M[2], places); if (y && no && no.what !== 'last') return { off: [], down: [], rest: '', again: { what: 'all' }, except: no }; }
    if (a) return { off: [], down: [], rest: '', again: a };
    if (struck && /^(?:wait |actually |hm+ )*(?:leave (?:it|them|that) (?:going|on|running|be)|let (?:it|them) (?:run|be|go on|carry on)|keep (?:it |them )?(?:going|running|at it))$/.test(v)) return { off: [], down: [], rest: '', again: { what: 'last' } };
    if (struck && /(?:^|[,.!] ?)(?:ok |now |everyone |everybody |all )*(?:go )?back to (?:what|work|your (?:work|jobs)|normal|business)\b/.test(v)) return { off: [], down: [], rest: '', again: { what: 'all' } };
    { const M = u.match(/^(?:and |plus |also )*(?:put |add |set |make )?(?:(?:one|a|two|three|another)(?: more)?|more)(?: (?:one|traps?|of (?:those|them|the same)))? (?:just |right )?((?:where|at|by|near|in|next to|beside|behind|on|outside|inside|before)\b.+)$/), k = M && /\b(?:more|another)\b/.test(u) && last; if (k && (last.act === 'trap' || last.act === 'room') && !kindIn(M[1].replace(/^.*?\b(?:at|by|near|in|to|beside|behind|on)\b/, ' '))) { const side = sideOf(M[1]), near = nearIn(M[1].replace(/^.*\b(?:comes? (?:in)?to|meets?|opens? (?:in)?to|leads? to)\b/, ' '), places) || nearIn(M[1], places); if (near) return { off: [], down: [], rest: '', more: { ...last, n: 1, near, side: side || null, corner: null } }; } }
    { const M = last && last.act === 'gold' && u.match(/\b(?:next|after (?:that|it|this)|also|too|as well|and the (?:one|other))\b|^the (?:one|other one)\b/), near = M && (nearIn(u.replace(/\b(?:and |then |the |one |next |after |that |also )+/g, ' '), places) || (/\b(?:north|south|east|west|left|right)(?:ern)? (?:one|vein)\b/.test(u) ? last.near : null)), side = M && (sideOf(u) || ({ north: 'n', south: 's', east: 'e', west: 'w', left: 'w', right: 'e' })[u.match(/\b(north|south|east|west|left|right)(?:ern)? (?:one|vein)\b/)?.[1]]); if (near && side && !/\b(?:room|build|not|no|instead)\b/.test(u) && !kindIn(u)) return { off: [], down: [], rest: '', more: { act: 'gold', near, side } }; }
    { const M = v.match(/^(?:and |so |then )*(?:use|put|send|get|have|want|with) (?:all|every ?one|every ?body)(?: (?:of|\d|two|three|four|five|you|them|kobolds?|the lads|hands|one))*(?: (?:on|at|to) (?:it|that|this))?$|^(?:and )?all (?:two|three|four|five|\d|hands|of you)(?: (?:of you|on it|on that|kobolds))*$/); if (M) return { off: [], down: [], rest: '', hands: { who: 'all', on: { what: 'last' } } }; }
    { const M = v.match(/^(?:and )?(?:go |come |all )*(?:and )?help (?:(?:out )?(?:with|w\/?|on|at) )?(?:the |that )?(.{3,30})$/), on = M && targetOf(M[1], places); if (on && on.what !== 'last' && on.what !== 'all') return { off: [], down: [], rest: '', hands: { who: 'you', on } }; }
    { const M = u.match(/^(?:can you |could you |please |let'?s |now )*(?:move|shift|relocate|transfer) (?:the |that |our |my )?([a-z ]{3,24}?) (?:(?:over |right )?(?:next to|near|beside|by|to|into|closer to|close to)) (.+)$/), k = M && kindIn(M[1]); if (k) { const near = nearIn(M[2], places), corner = cornerOf(M[2]); if (near || corner) return { off: [], down: [], rest: '', move: { act: 'room', kind: k, w: 0, h: 0, near: near || null, side: corner ? null : sideOf(M[2]) || null, ...(corner ? { corner } : {}) } }; } }
    { const M = u.match(/^(?:can you |could you |please |now |no,? |wait,? |and )*(?:make|enlarge|extend|expand|shrink|widen) (?:the |that |our |my )?(?:([a-z ]{3,24}?)(?= (?:a (?:bit|little)|bigger|larger|smaller|wider|to|into|by|\d)|[,.]|$))?/), k = M && M[1] && kindIn(M[1]), size = sizeOf(u.replace(/\b(?:big|large|bigger|larger|wide|small|little|tiny)\b/g, ' ')); if (k && (/\b(?:bigger|larger|smaller|wider|enlarge|extend|expand|shrink|widen)\b/.test(u))) return { off: [], down: [], rest: '', resize: { kind: k, w: size?.w || 0, h: size?.h || 0, up: !/\b(?:smaller|shrink)\b/.test(u) } }; }
    if (last && /^(?:hm+ |no |ok |actual+y |wait )*(?:put|move|have) (?:it|that|this) back(?: (?:where|to where|to the|in the|as|how) .*)?$/.test(u)) return { off: [], down: [], rest: '', back: true };
    if (last && /^(?:actual+y |no,? |well,? |oh |sorry,? |do |dig |i want |let'?s have |let'?s do )*(?:both|the two of them|all of them|that one (?:too|as well)|the other (?:one )?(?:too|as well))(?: of them| of those| then| please)*$/.test(u)) return { off: [], down: [], rest: '', both: true }; }
  if (/\b(?:don'?t|do not|never|didn'?t|did you|have you|you) forget\b/.test(t) || /^why\b.*\bstop/.test(t)) t = t.replace(/\b(?:(?:don'?t|do not|never) forget(?: (?:about|to))?)\b/g, ' ').trim();
  const out = { off: [], only: null, first: null, down: [], fix: null, ask: false, rest: '' }, rest = [];
  // "a canteen instead of the library", "gold rather than rooms"
  t = t.replace(/[\s,]*\b(?:instead of|rather than|not|in place of) (?:the |a |an |that |digging |building |making )*([a-z][a-z' ]{2,24}?)(?=$|[,.;!?]|\b(?:and|but|then|can|could|i|we|you|put|build|make|let|lets|have|dig|please)\b)/g, (m, what) => { if (/^[\s,]*not\b/.test(m) && !/^\s*,/.test(m)) return m; const q = targetOf(what, places); if (!q || q.what === 'last' || /\b(?:north|south|east|west|left|right)\b/.test(what)) return m; out.off.push({ ...q, soft: true }); return ' '; });
  const parts = t.split(/(?<=[.!?;:])\s+|,\s*|\s+-+\s+|\s+(?=(?:and|but|then|so|only)\s)/).filter(x => /[a-z]/.test(x));
  for (const raw of parts) {
    let c = raw.trim().replace(/[.!?;:,]+$/, ''), said = c; for (let k = 0; k < 2; k++) c = c.replace(FILL, '').trim();
    const no = NO.test(c); let d = no ? c.replace(NO, '').replace(NO, '').replace(FILL, '').trim() : c, m, q;
    if (!d) { if (no) out.no = true; continue; }
    // only this
    if ((m = (/\bonly\b/.test(said) ? said.replace(/^.*?\bonly\b\s*/, '') : /^(?:(?:and|but|so|no|then)\W+)*(?:just|nothing but) (?!dig|build|make|get|mine|do|put|go|stop|forget|cancel|leave|a |an )/.test(said) ? said.replace(/^.*?\b(?:just|nothing but)\b\s*/, '') : null)) && (q = targetOf(m, places)) && q.what !== 'last' && q.what !== 'all' && !(/\bonly\b/.test(said) && /\b(?:by|squares?|x)\b|\d/.test(m)) && !OFF.test(d)) { out.only = q; if (q.what === 'gold') rest.push(/\b(?:dig|mine|get)\b/.test(m) ? m : 'dig ' + m); else if (ORDERVERB.test(m)) rest.push(m); continue; }
    // what comes first
    if ((m = d.match(/^(?:(?:do|dig|get|finish|build|make|mine|start with|begin with|start on) )?(?:up |out )?(?:the |that |my |our |with )?(.+?) (?:comes |goes |is |has to be |must be |needs to be )?first\b/) || d.match(/^first(?:ly)?,? (?:do |dig |finish |build |get )?(?:the |that )?(.+)$/) || d.match(/^(?:all (?:hands|of you)|every(?:one|body)|focus|concentrate) (?:on|to) (?:the |that )?(.+)$/) || d.match(/^finish (?:off |up )?(?:the |that |my |our )?(.+)$/)) && (q = targetOf(m[1], places)) && !['last', 'all'].includes(q.what)) { out.first = q; out.firstText = d.replace(/\b(?:comes |goes |is )?first(?:ly)?\b/, ' ').trim(); if (ORDERVERB.test(d) || q.what === 'gold') out.firstOrder = /\b(?:dig|mine|get|build|make)\b/.test(out.firstText) ? out.firstText : `dig ${out.firstText}`; continue; }
    if ((m = d.match(OFF))) { q = targetOf(m[1], places); const v = d.slice(0, d.length - m[1].length); if (q && !(/^(?:leave|drop|stop|take|quit)/.test(v) && q.what === 'last' && m[1] && !LAST.test(m[1].trim()))) { if (/^(?:without)/.test(v) && rest.length) { rest.push(said); continue; } out.off.push(q); continue; } if (!/^(?:leave|drop|take|without|stop)/.test(v)) { out.lost = m[1].trim(); continue; } }
    if ((m = d.match(DOWN2) || d.match(DOWN)) && (q = targetOf(m[1], places)) && (q.what === 'room' || q.what === 'trap' || q.what === 'last') && !/\b(?:wall|rock|gold)\b/.test(m[1])) { out.down.push(q); continue; }
    if ((m = d.match(LATER)) && (q = targetOf(m[1], places)) && q.what !== 'last') { out.off.push(q); continue; }
    if (no && (q = targetOf(d, places)) && q.what !== 'last' && !last && d.split(' ').length < 4 && !ORDERVERB.test(d)) { out.off.push(q); continue; }   // ("no library")
    rest.push(said);
  }
  // ("forget the tunnel, heroes will just use it to nick my gold": a reason, no order)
  const WHY = /^(?:\W|and|but|so|because|cos|cause|since|as|or)*(?:(?:the |our |my |those |these )?(?:heroes?|they|it|he|she|that|this|goblins?|everyone|everybody|nobody|we|i|there|you|inspector|staff|gold|money|library|room|place)(?:'?ll|'?s|'?re|'?m|'?d|'?ve)?) (?!(?:need|want|should|must|could do with|would like|lot)\b)/;
  if (out.off.length || out.down.length || out.only) for (let i = rest.length - 1; i >= 0; i--) if (WHY.test(rest[i]) || /^(?:because|cos|cause|since|or)\b/.test(rest[i])) rest.splice(i, 1);
  out.rest = rest.join(', ').replace(/^(?:and|but|then|so)\s+/, '');
  if (out.off.length > 1 && out.off.some(q => q.what !== 'last')) out.off = out.off.filter(q => q.what !== 'last');   // ("cancel the library, I don't want it")
  if (out.off.length || out.only || out.first || out.down.length) { out.off = out.off.filter((q, i) => !out.off.slice(0, i).some(p => p.what === q.what && p.kind === q.kind)); return out; }
  if (out.lost && !out.rest) return { ...out, unknown: out.lost };
  // ---- the last order, corrected (a question why is none: "I said everybody. Why is Tibb still at the library?")
  if (!last || /\b(?:why|what|who|how (?:much|many|long))\b/.test(t)) return null;
  const u = t.replace(FILL, '').trim(), said = u.match(/\bi (?:said|meant|mean|asked for|told you|wanted|did say|want it)\b\s*(.*)$/), neg = NO.test(u) || out.no, it = /\b(?:make|move|put|shift|have|build|turn) (?:it|that|this|them)\b|\b(?:it|that) (?:should|must|needs to|has to|was supposed to|ought to) (?:be|go)\b/.test(u), wrong = /\b(?:wrong|not (?:there|here|that one|this one|that)|other (?:one|side|corner|end|way|gold|vein|wall|spot|bit)|too (?:big|small|far|close|wide|narrow|large))\b/.test(u), size1 = /^(?:(?:a )?(?:bit |little |lot |much )*(?:bigger|smaller|larger|wider)|\d+ ?(?:x|by) ?\d+)\b/.test(u);
  if (!(said || neg || it || wrong || size1 || /\binstead\b|\b(?:closer|nearer|further) (?:to|from)\b/.test(u) || /^(?:oops|actually|sorry|i mean)\b/.test(t))) return null;
  if (MORE.test(u.replace(/\b(?:more|too) (?:small|big|little|large|wide|narrow|close|far)\b/g, '')) && !said && !it) return null;
  const body = said ? said[1] : u.replace(NO, ''), kind = kindIn(body.replace(/\b(?:near|closer to|nearer to|nearer|further from|away from|next to|by|beside|of|under|below|above|behind|from) (?:the |my |our )?[a-z ]+(?=$|[,.;!?])/, ' ')), other = /\b(?:the )?other (?:one|side|corner|end|way|gold|vein|wall|spot|bit)\b|\bopposite side\b/.test(u);
  if (kind && last.act === 'room' && kind !== last.kind && ORDERVERB.test(body) && !said && !/\binstead\b/.test(u)) return null;   // (a new order, not a correction)
  const swap = body.match(/^(?:the |a )?([a-z ]{3,22}?),? not (?:the |a )?([a-z ]{3,22}?)(?:,\s*(.*))?$/);
  if (swap) { const to = nearIn(swap[1], places), from = nearIn(swap[2], places), k2 = kindIn(swap[3] || ''), k1 = kindIn(swap[1]); if (to && from && (last.act !== 'room' || last.near === from || k2)) return { ...out, off: [], fix: { ...last, near: to, side: null, corner: null, ...(k2 ? { act: 'room', kind: k2, w: last.w || 3, h: last.h || 3 } : {}) }, rest: '' }; if (k1 && last.act === 'room') return { ...out, off: [], fix: { ...last, kind: k1 }, rest: '' }; }
  const fix = { ...last }; let n = 0; delete fix.avoid;
  // ("I meant south WEST": with both named, or a corner named before, it is the corner)
  const two = body.replace(/[-\/]/g, ' ').match(/\b(north|south|top|bottom|upper|lower) ?(west|east|left|right)\b/), one = last.corner && !last.corner.mid && body.match(/\b(north|south|top|bottom|east|west|left|right)\b/), Z = { north: 'n', top: 'n', upper: 'n', south: 's', bottom: 's', lower: 's' }, X = { west: 'w', left: 'w', east: 'e', right: 'e' };
  const size = sizeOf(body.replace(/\b(?:big|large|bigger|larger|wide|small|little|tiny|huge)\b/g, ' ')), up = /\b(?:bigger|more big|larger|wider|too small|too narrow)\b/.test(u), less = /\b(?:smaller|more small|tinier|less big|too big|too large|too wide)\b/.test(u), corner = cornerOf(body) || (two && (last.corner || last.act === 'room') ? { z: Z[two[1]], x: X[two[2]] } : one ? { x: X[one[1]] || last.corner.x, z: Z[one[1]] || last.corner.z } : null), side = sideOf(body.replace(/\bright (?:away|now|there|here)\b/g, ' ')), near = nearIn(kind ? body.replace(/^\W*(?:the |a |an )?\w+(?: \w+)? (?=(?:in|at|by|near|next|beside|to|on)\b)/, '') : body, places);
  const rel = /\b(?:near|next to|by|beside|in|at|to|of|under|below|above|behind|over|from|around)\b/.test(body);
  if (kind && kind !== last.kind && last.act === 'room') { fix.kind = kind; n++; } else if (kind && last.act !== 'room') { fix.act = 'room'; fix.kind = kind; fix.w ||= 3; fix.h ||= 3; n++; }
  if (last.act !== 'room' && GOLD.test(body) && last.act !== 'gold') { fix.act = 'gold'; n++; }
  if (fix.act === 'room' || fix.act === 'dig') { if (size && !size.error) { fix.w = size.w; fix.h = size.h; n++; } else if (up || less) { fix.w = bigger(last.w || 3, up); fix.h = bigger(last.h || 3, up); n++; } }
  if (fix.act === 'trap') { const k = body.match(/\b(\d|one|two|three|four|five)\b/); if (k) { fix.n = +k[1] || { one: 1, two: 2, three: 3, four: 4, five: 5 }[k[1]]; n++; } }
  if (corner) { fix.corner = corner; if (near) fix.near = near; n++; }
  else if (near && (rel || near !== last.near)) { if (fix.act === 'tunnel') fix.to = near; else { fix.near = near; fix.corner = null; } fix.side = side || null; n++; }
  else if (side) { fix.side = side; fix.corner = null; if (!fix.near && fix.act !== 'tunnel') fix.near = 'heart'; n++; }
  if (other) { if (last.side && /\bside\b|\bopposite\b/.test(u)) fix.side = { n: 's', s: 'n', e: 'w', w: 'e' }[last.side]; else fix.other = true; n++; }
  if (!n && (wrong || neg) && u.split(' ').length < 9) return /\b(?:not (?:there|here)|somewhere else|elsewhere)\b/.test(u) ? { ...out, fix: { ...last, other: true }, rest: '' } : neg && !wrong && u.split(' ').length > 2 ? null : { ...out, ask: true, rest: '' };
  return n ? { ...out, fix, rest: '' } : null;
}
