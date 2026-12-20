// keeper-change.js: the words that change work already asked for (2026-12-20). keeper-ask.js reads what is to be done; this reads what is
// NOT to be done any more, what comes first, and what was meant instead. "Forget the library for now" marked a second
// library, "Cancel the library. Only gold." was "already on the list" (a fourth first-time player).
// No game in it: tools/keeper-change-test.mjs.
//   readChange(text, { places, last }) -> null | { off: [target], only, first, down: [target], fix, ask, rest }
//     last: the intent of the last order, when it is fresh (else null)
//     target: { what: 'room' | 'gold' | 'dig' | 'trap' | 'all' | 'last', kind, near, side }
//     off: marks to come off · only: everything but this comes off · first: this before the rest · down: a room that may stand already
//     fix: the last intent, corrected · ask: something is wrong with the last order and nobody said what · rest: the other words, to be read as orders
import { nearIn, kindIn, sizeOf, sideOf, cornerOf } from './keeper-plan.js';

const norm = s => String(s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”"]/g, ' ').replace(/\s+/g, ' ').trim();
const FILL = /^(?:\W|(?:and|but|then|so|ok|okay|oh|ah|argh|ugh|hey|oi|well|right|now|please|pls|just|boss|lads|lad|guys|boys|everyone|everybody|all of you|you lot|you|wait|hang on|hold on|sorry|actually|yes|yeah|listen|look|tibb|snag|mook|fidget|grot|scrap|wick|kobolds?|on second thoughts?|changed my mind|i changed my mind|i'?ve changed my mind|can you|could you|would you|let'?s|maybe|better|for now|also)\b[\s,.!:;-]*)+/;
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

export function readChange(text, { places = [], last = null } = {}) {
  let t = norm(text); if (!t) return null;
  if (/\b(?:don'?t|do not|never|didn'?t|did you|have you|you) forget\b/.test(t) || /^why\b.*\bstop/.test(t)) t = t.replace(/\b(?:(?:don'?t|do not|never) forget(?: (?:about|to))?)\b/g, ' ').trim();
  const out = { off: [], only: null, first: null, down: [], fix: null, ask: false, rest: '' }, rest = [];
  // "a canteen instead of the library", "gold rather than rooms"
  t = t.replace(/[\s,]*\b(?:instead of|rather than|not|in place of) (?:the |a |an |that |digging |building |making )*([a-z][a-z' ]{2,24}?)(?=$|[,.;!?]|\b(?:and|but|then)\b)/g, (m, what) => { if (/^[\s,]*not\b/.test(m) && !/^\s*,/.test(m)) return m; const q = targetOf(what, places); if (!q || q.what === 'last' || /\b(?:north|south|east|west|left|right)\b/.test(what)) return m; out.off.push({ ...q, soft: true }); return ' '; });
  const parts = t.split(/(?<=[.!?;:])\s+|,\s*|\s+-+\s+|\s+(?=(?:and|but|then|so|just|only)\s)/).filter(x => /[a-z]/.test(x));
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
  out.rest = rest.join(', ').replace(/^(?:and|but|then|so)\s+/, '');
  if (out.off.length || out.only || out.first || out.down.length) { out.off = out.off.filter((q, i) => !out.off.slice(0, i).some(p => p.what === q.what && p.kind === q.kind)); return out; }
  if (out.lost && !out.rest) return { ...out, unknown: out.lost };
  // ---- the last order, corrected
  if (!last) return null;
  const u = t.replace(FILL, '').trim(), said = u.match(/\bi (?:said|meant|mean|asked for|told you|wanted|did say|want it)\b\s*(.*)$/), neg = NO.test(u) || out.no, it = /\b(?:make|move|put|shift|have|build|turn) (?:it|that|this|them)\b|\b(?:it|that) (?:should|must|needs to|has to|was supposed to|ought to) (?:be|go)\b/.test(u), wrong = /\b(?:wrong|not (?:there|here|that one|this one|that)|other (?:one|side|corner|end|way|gold|vein|wall|spot|bit)|too (?:big|small|far|close|wide|narrow|large))\b/.test(u), size1 = /^(?:(?:a )?(?:bit |little |lot |much )*(?:bigger|smaller|larger|wider)|\d+ ?(?:x|by) ?\d+)\b/.test(u);
  if (!(said || neg || it || wrong || size1 || /\binstead\b/.test(u) || /^(?:oops|actually|sorry|i mean)\b/.test(t))) return null;
  if (MORE.test(u) && !said && !it) return null;
  const body = said ? said[1] : u.replace(NO, ''), kind = kindIn(body.replace(/\b(?:near|next to|by|beside|of|under|below|above|behind|from) (?:the |my |our )?[a-z ]+$/, ' ')), other = /\b(?:the )?other (?:one|side|corner|end|way|gold|vein|wall|spot|bit)\b|\bopposite side\b/.test(u);
  if (kind && last.act === 'room' && kind !== last.kind && ORDERVERB.test(body) && !said && !/\binstead\b/.test(u)) return null;   // (a new order, not a correction)
  const fix = { ...last }; let n = 0; delete fix.avoid;
  const size = sizeOf(body), up = /\b(?:bigger|larger|wider|too small|too narrow)\b/.test(u), less = /\b(?:smaller|too big|too large|too wide)\b/.test(u), corner = cornerOf(body), side = sideOf(body.replace(/\bright (?:away|now|there|here)\b/g, ' ')), near = nearIn(kind ? body.replace(/^\W*(?:the |a |an )?\w+(?: \w+)? (?=(?:in|at|by|near|next|beside|to|on)\b)/, '') : body, places);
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
