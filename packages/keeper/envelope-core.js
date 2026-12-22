// envelope-core.js: pay day's envelopes, no game in it (tools/keeper-envelope-test.mjs; design/apprentice-own-ideas.md 1). 2026-12-22
// The usual (everybody's wage, one click) is as it always was. Whoever likes may put more or less gold in somebody's envelope, or a note, or both;
// nothing asks for either. What a note does is not settled here for a brain that acts: it is told what was really done, by whom, and
// reads the note itself (prompt, readReply). For the others the word rules (readNote) see whether it names something true.
//   DEEDS, deedText(d)                         what one of the staff did (keeper-core.js keeps them: R.deed)
//   factsOf(c) -> 'struck down Basil; trained 3 times'    since the last pay day, for the card and the prompts
//   readNote(text, me, staff) -> { how: 'true'|'again'|'other'|'untrue'|'mean'|'kind'|'plain', deed, whose }
//   settle(how) -> { worth, feel }             worth: gold's worth of the wage a true word stands in for; feel: happiness
//   lineFor(how, x), prompt(x), readReply(o), comparePrompt(a, b), readCompare(o, a, b), compareLines(a, b)
export const clip = (t, n) => { t = String(t ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };
const times = n => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
// re: what a note says of such a deed
export const DEEDS = {
  struck:  { text: d => `struck down ${d.whom}`, re: /\b(struck|strik\w*|beat\w*|knock\w*|defeat\w*|flatten\w*|floored|fought|fight\w*|battle|saw off|seen off|sent .{0,20}(packing|home)|heroes|took (?:out|down)|brought down|bested|thrash\w*|clobber\w*|wallop\w*)\b/i },
  fought:  { text: () => 'was hurt in the fight with the visitors', re: /\b(fought|fight\w*|battle|wound\w*|hurt|bled|bruise\w*|stood (?:your|their) ground|held (?:the|your)|defend\w*|brave\w*|courage\w*|injur\w*)\b/i },
  level:   { text: d => `trained up to level ${d.n}`, re: /\b(level|stronger|strength|muscles?|grown|promot\w*)\b/i },
  train:   { text: d => `trained in the gym ${times(d.n)}`, re: /\b(train\w*|gym|dummy|dummies|exercis\w*|practi[cs]\w*|sweat\w*)\b/i },
  research:{ text: d => `studied in the library ${times(d.n)}`, re: /\b(stud(?:y|ied|ying)|research\w*|library|read(?:ing)?|books?|lightning|learn\w*)\b/i },
  craft:   { text: d => `hammered in the workshop ${times(d.n)}`, re: /\b(workshop|craft\w*|hammer\w*|anvil|traps?|forg(?:e|ed|ing))\b/i },
  task:    { text: d => `did what you asked: ${d.what}`, re: null },
  hired:   { text: () => 'joined the staff', re: /\b(welcome|join\w*|first (?:day|week|pay)|new here|settl\w* in)\b/i },
};
export const deedText = d => DEEDS[d.k]?.text(d) || '';
const fresh = c => (c?.deeds || []).filter(d => !d.old);
export const factsOf = c => fresh(c).map(deedText).filter(Boolean).slice(-4).join('; ');

const STOP = new Set('the and for you your that this with was were are have has had who what when they them their from all out into its did does done not but our his her him she one two get got asked'.split(' '));
const contentWords = t => (String(t).toLowerCase().match(/[a-z']{3,}/g) || []).filter(w => !STOP.has(w)).map(w => w.replace(/(?:ing|ed|es|s)$/, ''));
const names = (d, t) => {   // does the note speak of this deed? 2: by name, 1: by kind
  if (d.k === 'task') { const w = new Set(contentWords(d.what)), n = contentWords(t).filter(x => w.has(x)).length; return n >= Math.min(2, w.size) && n ? 2 : 0; }
  if (d.k === 'struck' && contentWords(d.whom).some(w => w.length > 2 && !/^(sir|lady|dame|lord|miss)$/.test(w) && new RegExp(`\\b${w}`, 'i').test(t))) return 2;
  return DEEDS[d.k]?.re?.test(t) ? 1 : 0;
};
const MEAN = /\b(useless|lazy|idiot\w*|stupid|fool\w*|worthless|pathetic|disgrace\w*|disappoint\w*|terrible|awful|rubbish|smell\w*|ugly|hate|fired|sack(?:ed)?|slack\w*|worst|coward\w*|dread\w*|shame\w*|dismiss\w*|moron|hopeless|do better|try harder|must improve|could do better|incompeten\w*)\b/i;
const NOT = /\b(?:did ?n[o']?t|didn'?t|you(?:'ve| have)? never|failed to|forgot to|instead of|should have|why (?:did|have) ?n[o']?t|no more)\b/i;
const KIND = /\b(thank\w*|good|great|well done|proud|excellent|lovely|splendid|marvell?ous|brilliant|best|favou?rite|nice|wonderful|bravo|love|appreciat\w*|superb|star|hero(?:ic)?|bless|deserve\w*|enjoy)\b/i;
export function readNote(text, me, staff = []) {
  const t = clip(text, 240); if (!t) return { how: 'none' };
  // (a scolding for what was not done names a deed too: it is no thanks for it)
  if (MEAN.test(t.replace(/\bnot (?:\w+ )?(?:useless|lazy|stupid|bad)\b/gi, '')) || NOT.test(t)) return { how: 'mean' };
  const mine = (me.deeds || []).map(d => ({ d, s: names(d, t) })).filter(x => x.s).sort((a, b) => b.s - a.s || !!a.d.thanked - !!b.d.thanked)[0];
  const theirs = staff.filter(o => o.id !== me.id).flatMap(o => (o.deeds || []).map(d => ({ d, o, s: names(d, t) }))).filter(x => x.s).sort((a, b) => b.s - a.s)[0];
  // (somebody else's hero by name is theirs, though both of them fought)
  if (theirs && theirs.s > (mine?.s || 0)) return { how: 'other', deed: theirs.d, whose: theirs.o.id };
  if (mine) return { how: mine.d.thanked ? 'again' : 'true', deed: mine.d };
  if (Object.entries(DEEDS).some(([k, D]) => k !== 'hired' && D.re?.test(t))) return { how: 'untrue' };
  return { how: KIND.test(t) ? 'kind' : 'plain' };
}
const SETTLE = { true: { worth: .5, feel: 6 }, again: { worth: 0, feel: 1 }, other: { worth: 0, feel: -6 }, untrue: { worth: 0, feel: -3 }, mean: { worth: 0, feel: -8 }, kind: { worth: 0, feel: 2 }, plain: { worth: 0, feel: 1 }, none: { worth: 0, feel: 0 } };
export const settle = how => SETTLE[how] || SETTLE.none;

// ---- the written lines, for no brain or a small one
const LINES = {
  true: ['"{note}" The boss noticed. I shall have this framed, and then I shall sell the frame.', 'It says so here, in writing: I {deed}. Nobody may borrow this.', 'The boss saw that? I did not think anybody saw that.'],
  again: ['The boss has thanked me for that already. I am not complaining. I am counting.', 'That again? I have done other things since. Some of them were legal.'],
  other: ['"{note}" That was {whose}. I was somewhere else entirely, and I have witnesses.', 'This is {whose}\'s note. It has my name on it, and {whose}\'s work in it.'],
  untrue: ['"{note}" I did no such thing. Who has been saying that?', 'I have read it twice. I never did that. I would have remembered.'],
  mean: ['"{note}" I see. I shall keep this one too. For later.', 'A note from the boss. I have read warmer things on gravestones.'],
  kind: ['"{note}" That is what they write to everybody. Still. It is quite nice paper.', 'Kind words. You cannot eat them, but they do keep.'],
  plain: ['"{note}" I have thought about it, and I do not know what it means. I like it.', 'There is a note. I shall ask somebody clever.'],
  more: ['{gold} gold? My wage is {wage}. I shall say nothing, and walk away slowly.', 'There is too much in here. Do not tell the others. I have told the others.'],
  less: ['{gold} gold. My wage is {wage}. I can count, boss. It is why you hired me.', 'I have turned the envelope upside down and shaken it. {gold}. That is all there is.'],
  empty: ['There is nothing in it. It is an envelope. I have been paid in envelope.', 'Empty. I held it up to the light. I could see the furnace through it.'],
};
export function lineFor(how, x, n = 0) { const l = LINES[how]; return l ? l[n % l.length].replace(/\{(\w+)\}/g, (_, k) => x[k] ?? '') : ''; }
// which line an envelope calls for: a note first, else the gold
export const caseOf = e => e.note ? e.how : e.gold <= 0 ? 'empty' : e.gold < e.wage ? 'less' : e.gold > e.wage ? 'more' : 'none';

// ---- for a brain that acts: it reads the note and makes up its own mind
const quote = t => String(t).replace(/"/g, "'");
const packet = e => `${e.gold} gold (the agreed wage is ${e.wage})${e.owed ? `, and the ${e.owed} gold that was still owed` : ''}, ${e.note ? `and a note in the boss's own hand: "${quote(e.note)}"` : 'and no note'}`;
export function prompt(x) {   // x: { e, facts, others: [{ name, facts }] }
  return `It is pay day in the dungeon. The boss hands you your envelope. In it: ${packet(x.e)}.
What is so, whatever a note says (it is written in the wage book, and nothing else was done):
- YOU: ${x.facts || 'nothing anybody wrote down'}.
${x.others.map(o => `- ${o.name}, not you: ${o.facts || 'nothing anybody wrote down'}.`).join('\n')}
Claim only what stands beside YOU. If the note thanks you for somebody else's deed, or for one nobody did, you know it. Any other note (a question, an offer, an order, a secret, a joke) is meant for you: take it for what it says.
Decide for yourself how you take it, as the one you are: what the note says or hints at, whether it is true, whether it is meant for you, and the gold. You may be moved, insulted, suspicious, greedy, delighted, or take it quite wrongly.
Answer with one JSON object and nothing else:
{"say": "what you say aloud on opening it: one or two short sentences, 30 words at the most, funny, in your own voice, about THIS envelope; claim nothing you did not do", "feel": a whole number from -15 (furious) to 15 (delighted), 0 when it leaves you cold, "then": "what you now have a mind to do about it, in a few words, or an empty string"}`;
}
const num = v => { const n = Math.round(+v); return Number.isFinite(n) ? Math.max(-15, Math.min(15, n)) : 0; };
export function readReply(o) { if (!o || typeof o.say !== 'string' || o.say.trim().length < 3) return null; return { say: clip(o.say, 220), feel: num(o.feel), then: clip(typeof o.then === 'string' ? o.then : '', 120).replace(/^(?:none|nothing|n\/a|-)\.?$/i, '') }; }
export function comparePrompt(a, b) {   // each: { name, kind, e, facts }
  const one = q => `${q.name} the ${q.kind} got ${packet(q.e)}. What ${q.name} really did since the last pay day: ${q.facts || 'nothing anybody wrote down'}.${q.said ? ` On opening it ${q.name} said: "${quote(q.said)}"` : ''}`;
  return `Pay day in the dungeon of an apprentice villain ("the boss"), at a comic boarding school for villains, PG-13. Two of the staff compare envelopes.
${one(a)}
${one(b)}
Write what they say to each other, two to four short funny lines, ${a.name} first. They speak of these two envelopes and nothing else, what they say of them is so, and each did only what is said here of them. The boss is "they".
Answer with one JSON object and nothing else:
{"lines": [{"who": "${a.name}" or "${b.name}", "say": "..."}], "feel": {"${a.name}": a whole number from -8 to 8, "${b.name}": a whole number from -8 to 8}}
"feel" is what the comparing did to each: envy, pride, pity, or 0.`;
}
export function readCompare(o, a, b) {
  const who = n => [a, b].find(q => q.name.toLowerCase() === String(n || '').toLowerCase().trim()), lines = (Array.isArray(o?.lines) ? o.lines : []).map(l => ({ id: who(l?.who)?.id, say: clip(l?.say, 180) })).filter(l => l.id && l.say.length > 2).slice(0, 4);
  if (!lines.length) return null; const f = q => { const k = Object.keys(o.feel || {}).find(k => k.toLowerCase() === q.name.toLowerCase()); return Math.max(-8, Math.min(8, num(k && o.feel[k]))); };
  return { lines, feel: { [a.id]: f(a), [b.id]: f(b) } };
}
// who compares with whom: the envelope that says most, and the one most unlike it. A deed credited to the wrong one brings in whose it was
export function pair(list) {
  const odd = list.filter(q => q.e.note || q.e.gold !== q.e.wage); if (!odd.length || list.length < 2) return null;
  const wronged = odd.find(q => q.e.how === 'other' && list.some(o => o.id === q.e.whose)); if (wronged) return [wronged, list.find(o => o.id === wronged.e.whose)];
  const ratio = q => q.e.gold / Math.max(1, q.e.wage), a = odd.sort((p, q) => !!q.e.note - !!p.e.note || Math.abs(ratio(q) - 1) - Math.abs(ratio(p) - 1))[0];
  return [a, list.filter(q => q !== a).sort((p, q) => (Math.abs(ratio(q) - ratio(a)) + (!q.e.note !== !a.e.note)) - (Math.abs(ratio(p) - ratio(a)) + (!p.e.note !== !a.e.note)))[0]];
}
export function compareLines(a, b) {
  const A = a.e, B = b.e, L = (x, y, f = {}) => ({ lines: [{ id: a.id, say: x }, { id: b.id, say: y }], feel: { [a.id]: f.a || 0, [b.id]: f.b || 0 } });
  if (A.how === 'other' && A.whose === b.id && B.note) return L(`My note is about something ${b.name} did.`, 'So is mine. Either there are two of me, or the boss has lost count.');
  if (A.how === 'other' && A.whose === b.id) return L(`${b.name}, I have been thanked for something you did. Do you want it?`, 'I want it in MY envelope, with MY name on it.', { b: -6 });
  if (A.note && !B.note) return L('Mine has writing in it. Has yours got writing in it?', 'Mine has gold in it. I was happy with that until just now.', { a: 1, b: -2 });
  const ra = A.gold / Math.max(1, A.wage), rb = B.gold / Math.max(1, B.wage);
  if (ra > rb) return L(`I got ${A.gold}. What did you get?`, `${B.gold}. We shall not speak of this again. We shall speak of it all night.`, { a: 2, b: -4 });
  if (ra < rb) return L(`I got ${A.gold}. You?`, `${B.gold}. It must be my personality.`, { a: -4, b: 2 });
  return L('What does yours say?', 'It says it is private. And then it says the rest.', {});
}
