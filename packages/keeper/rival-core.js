// rival-core.js: Hester Crabbe, who learns from every visit (2026-12-20; design/apprentice-rival.md). The part with no game in it: what she saw or
// was told, as numbered facts; the closed menu of what a plan can be made of; the check of a plan; the counters code picks for a
// brain that cannot plan; what she says, and whether a line is true of the plan. The game's side is keeper-rival.js.
//   facts(history) -> [{ n, key, text, how: 'seen' | 'told', visit }]      history: one record a visit, oldest first
//   check(raw, facts, world) -> { plan, errors }       world: { staff: [{ id, name }], portal: bool }
//   codePlan(facts, world, rand), complete(plan, facts, world), prompt(facts, world, notes), reword(line, event, plan)
//   honest(text, plan) -> '' or what is untrue in it,  readClaims(text, staff) -> [{ key, text }]
//   Tests: tools/keeper-rival-test.mjs
import { unstage } from './keeper-words.js';
export const HESTER = { id: 'hester_crabbe', name: 'Hester Crabbe', who: 'prefect of the Upper Fifth at St Merrimoor\'s School for Heroes: dry, exact, proud of her notebook, never cruel. She hates to be surprised, and respects whoever manages it.' };
export const ITEMS = {
  planks: 'planks: the first two traps on your way are covered and do nothing',
  umbrellas: 'umbrellas: the first three buckets of cold water do nothing',
  coaching: 'coaching: your party has practised not being fooled, so the first right answer to its nonsense does nothing',
  lunch: 'a packed lunch for one of the dungeon\'s staff ("for": their name): an unhappy one sits out and eats, a happy one refuses',
  nurse: 'a nurse: once, when the party is half beaten, everyone gets some strength back',
};
export const ROUTES = { gate: 'the front gate', portal: 'the portal, which is the back door', both: 'most by the front gate, one by the portal' };
export const TARGETS = { furnace: 'strike the furnace', treasury: 'carry gold off from the treasury', prisoners: 'let your friends out of the lost property office' };
export const WEAK = { water: 'no defence against cold water: a bucket stops you for twice as long', traps: 'you run, and do not look down: a trap hurts twice as much', talk: 'your party believes what it is told: a right answer to its nonsense hurts more', hunger: 'nobody has had lunch: you all stop to eat when you come near the canteen' };
// what she may count on in the dungeon: the things code can hold against what is there on the day. What she makes of a note is hers alone
export const COUNTS = { portal: 'nobody is guarding the portal', water: 'there is no cold water to fear', traps: 'there are no traps in your way', gold: 'the treasury is full', staff: 'the one you bring lunch for is unhappy' };
const COVERS = { umbrellas: 'water', planks: 'traps', coaching: 'talk' };
const clip = (t, n) => { t = String(t ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
// spoken words only: a small model writes what she does in brackets, or tells of her ("She straightens her spine")
// ('Hester straightens, brushing dust from her robe. "Last time nobody was there.' is told, then said: what is said stays, 2026-12-20)
const saidIn = t => { const m = /^\s*["“]?\s*(?:hester(?: crabbe)?|crabbe|she)\b(?!\s*:)[^"“”]*["“]([^"“”]{4,})/i.exec(t); return m ? m[1] : t; };
export const spoken = t => { t = clip(unstage(saidIn(String(t ?? ''))).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/^\s*(?:hester crabbe|hester|crabbe)\s*:\s*/i, '').replace(/^[\s"“]+|[\s"”]+$/g, ''), 220); if ((t.match(/["“”]/g) || []).length % 2) t = /["”]/.test(t) ? '"' + t : t + '"'; return t.length < 4 || /^(?:she|her|hester)\b/i.test(t) || /\bas an ai\b/i.test(t) ? '' : t; };
export const niceName = id => String(id).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

// ---- what she saw or was told. r: { visit, route, traps: [who], plankedTraps, buckets, right, wrong, fell: [], caught: [], ran, portal: { near, staff, trap }, staff: [{ id, kind, happy }], gold, told: [{ text, claims, via }], fooled: [{ key, text }], worked: [], failed: [] }
export function facts(history = []) {
  const out = [], add = (visit, key, text, how = 'seen') => out.push({ n: out.length + 1, key, text, how, visit });
  for (const r of history.slice(-3)) {
    const v = r.visit, at = `Visit ${v}: `;
    add(v, 'came.' + r.route, `${at}you came by ${ROUTES[r.route] || r.route}${r.party ? ` with ${r.party}` : ''}, and were driven off.`);
    if (r.traps?.length) add(v, 'traps', `${at}${list([...new Set(r.traps)].map(x => x === HESTER.id ? 'you' : niceName(x)))} trod on ${r.traps.length > 1 ? 'spike traps' : 'a spike trap'} on the way in.`); else if (r.planked) add(v, 'traps', `${at}your planks covered ${r.planked} trap${r.planked > 1 ? 's' : ''}.`); else add(v, 'traps.none', `${at}nobody trod on a trap.`);
    if (r.buckets) add(v, 'water', `${at}the apprentice threw ${r.buckets} bucket${r.buckets > 1 ? 's' : ''} of cold water.`); else add(v, 'water.none', `${at}no cold water was thrown.`);
    if (r.right) add(v, 'talk', `${at}your party was fooled ${r.right === 1 ? 'once' : r.right + ' times'} in the middle of its own nonsense.`);
    for (const [id, down] of Object.entries(r.struck || {})) { const s = (r.staff || []).find(s => s.id === id); add(v, 'struck.' + id, `${at}${niceName(id)}${s ? ` the ${s.kind}` : ''} struck down ${list(down.map(d => d === HESTER.id ? 'you' : niceName(d)))}.`); }
    if (r.caught?.length) add(v, 'caught', `${at}${list(r.caught.map(niceName))} ${r.caught.length > 1 ? 'were' : 'was'} put on the shelf in the lost property office.`);
    if (r.portal?.near) add(v, r.portal.staff >= 2 || r.portal.trap ? 'portal.guarded' : 'portal.open', r.portal.trap ? `${at}there was a trap by the portal.` : r.portal.staff >= 2 ? `${at}${r.portal.staff} of the staff stood by the portal.` : `${at}you passed the portal, the back door, and ${r.portal.staff ? 'only one of the staff was near it' : 'nobody was guarding it'}.`);
    for (const s of r.staff || []) if (s.happy < 50) add(v, 'sad.' + s.id, `${at}${niceName(s.id)} the ${s.kind} looked unhappy at work.`); else if (s.happy >= 75) add(v, 'happy.' + s.id, `${at}${niceName(s.id)} the ${s.kind} looked happy at work.`);
    if (r.gold != null) add(v, r.gold >= 60 ? 'gold.much' : 'gold.little', `${at}you saw the treasury: about ${Math.round(r.gold / 10) * 10} gold.`);
    if (r.stole) add(v, 'stole', `${at}your party carried off ${r.stole} gold.`); if (r.freed?.length) add(v, 'freed', `${at}your party let ${list(r.freed.map(niceName))} out of the lost property office.`);
    for (const w of r.worked || []) add(v, 'worked.' + w, `${at}your ${w} worked.`);
    for (const w of r.failed || []) add(v, 'failed.' + w, `${at}your ${w} ${w === 'lunch' ? 'was refused' : 'came to nothing'}.`);
    for (const t of r.told || []) { const c = t.claims?.[0]?.key; add(v, 'told' + (c ? '.' + c : ''), `After visit ${v} the apprentice ${t.via === 'letter' ? 'wrote to you' : 'told you'}: "${clip(t.text, 160)}"`, 'told'); for (const x of (t.claims || []).slice(1)) out.at(-1).more = [...(out.at(-1).more || []), x.key]; }
    for (const f of r.fooled || []) add(v, 'fooled.' + f.key, `${at}you were tricked: ${f.text}`);
  }
  return out;
}
const keysOf = f => [f.key.replace(/^told\./, ''), ...(f.more || [])];
export const has = (F, key, last = false) => { const v = Math.max(0, ...F.map(f => f.visit)); return F.filter(f => (!last || f.visit === v) && keysOf(f).includes(key)); };

// ---- what the player says to her, or writes: which of the things that she can act on it claims
export function readClaims(text, staff = []) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[’‘]/g, "'") + ' ', out = [], add = key => { if (!out.some(c => c.key === key)) out.push({ key, text }); };
  const parts = t.split(/[.!?;]+|,? (?:but|and) /);
  const NONE = /\b(?:no|not|never|nobody|no ?one|none|without|un(?:guarded|watched|locked|attended)|empty|isn'?t|aren'?t|haven'?t|don'?t|won'?t|ran out|run out|out of|lost|broken?|gone|dry|asleep|forgot\w*|wide open)\b/;
  for (const p of parts) {
    const no = NONE.test(p), back = /\b(?:portal|back ?door|back way|round the back|purple)\b/.test(p), front = /\b(?:front (?:gate|door|way)|the gate)\b/.test(p);
    if (back && /\b(?:guard\w*|watch\w*|unguarded|unwatched|open|lock\w*|unlocked|attended|unattended|sleep|asleep|empty|there|trap\w*|stand\w*|look\w*|mind\w*|clear|safe)\b/.test(p)) add(no || /\b(?:open|clear|safe|unlocked)\b/.test(p) ? 'portal.open' : 'portal.guarded');
    if (front && /\b(?:guard\w*|trap\w*|watch\w*)\b/.test(p) && !no) add('gate.guarded');
    if (/\b(?:traps?|spikes|pits?)\b/.test(p) && !back) add(no ? 'traps.none' : 'traps');
    if (/\b(?:water|buckets?|well|wet)\b/.test(p)) add(no ? 'water.none' : 'water');
    if (/\b(?:gold|treasury|treasure|coins?|money|rich|poor|broke)\b/.test(p)) add(no || /\b(?:poor|broke)\b/.test(p) ? 'gold.little' : 'gold.much');
    for (const s of staff) if (new RegExp(`\\b${s.id.split('_')[0]}\\b`).test(p)) { if (/\b(?:sad|unhappy|hates?|sulk\w*|miserable|leav\w*|quit\w*|underpaid|unpaid|hungry|starv\w*|sell|betray|turn|fed up|angry|never fed)\b/.test(p)) add('sad.' + s.id); else if (/\b(?:happy|loyal|loves?|content|adores?)\b/.test(p)) add('happy.' + s.id); }
  }
  return out;
}

// ---- is a line of hers true of the plan? Things, ways and targets named must be in it ("no umbrellas" is fine when there are none)
const TERMS = { planks: /\bplanks?\b|\bboards?\b/, umbrellas: /\bumbrellas?\b|\bbroll(?:y|ies)\b|\bparasols?\b/, coaching: /\bcoach(?:ed|ing)\b|\b(?:we|i|they|us|them|have|all|been)(?:'ve)? (?:\w+ )?(?:practised|rehearsed|drilled)\b/, lunch: /\blunch(?:es|box)?\b|\bsandwich\w*\b/, nurse: /\bnurses?\b|\bbandag\w*\b|\bfirst[- ]aid\b/ };
const OTHER = /\b(?:ropes?|ladders?|nets?|cannons?|catapults?|dogs?|hounds?|horses?|dragons?|shovels?|spades?|picklocks?|crowbars?|lanterns?|earplugs?|goggles|wellingtons|gal+oshes|raincoats?|mackintosh\w*|towels?|helmets?|shields?|decoys?|spy|spies|tunnel(?:l?ed|s)?|explosives?|gunpowder|potions?|spells?|maps?|army|reinforcements|policem[ae]n)\b/;
// (on arrival nothing has been done yet: "I have laid planks over the first two traps" is a claim too)
const EARLY = /\b(?:i|we|they|have|has|'ve|already)\s+(?:\w+\s+)?(?:laid|covered|planked|bridged|crossed|freed|rescued|released|emptied|robbed|disarmed|fed)\b/;
// (a line for a thing that happens must not say that it did not: "Somebody might have refused it. Nobody did")
const AGAINST = { lunch: /\brefus\w+|\bdeclin\w+|\bwould not (?:eat|touch)/, lunch_no: /\bnobody did\b|\bmight have\b|\b(?:ate|eats|eating|sat|sits)\b(?![^.!?]{0,20}\bnot\b)/, coaching: /\bfooled us\b|\bwe were fooled\b/, planks: /\b(?:not|never|no)\b[^.!?]{0,20}\b(?:needed|wanted|used)\b|\bwas wanted\b/, umbrellas: /\b(?:not|never|no|nothing)\b[^.!?]{0,20}\b(?:needed|wanted|used|came up|buckets?)\b/, nurse: /\bnobody (?:was|is)\b|\bnot needed\b/, idle: /\bworked\b/ };
export function honest(text, plan, event = '') {
  const t = String(text || '').toLowerCase().replace(/[’‘]/g, "'"), not = w => new RegExp(`\\b(?:no|not|never|without|forg\\w+|left|nor|any)\\b[^.!?]{0,24}$`).test(t.slice(0, t.search(w)));
  for (const [k, re] of Object.entries(TERMS)) if (re.test(t) && !plan.brings.some(b => b.item === k) && !not(re)) return k;
  if (AGAINST[event]?.test(t)) return 'the opposite of what it is for';
  if (event === 'arrive' && EARLY.test(t) && !not(EARLY)) return 'a deed not done yet';
  if (OTHER.test(t) && !not(OTHER) && (event !== 'answer' || new RegExp(`\\b(?:i|we)(?:'ve| have)? (?:brought|bring|carry|got|packed)\\b[^.!?]{0,40}${t.match(OTHER)[0]}`).test(t))) return t.match(OTHER)[0];
  const back = /\b(?:portal|back ?door|back way|round the back)\b/, front = /\bfront (?:gate|door)\b|\bby the gate\b/, me = /\b(?:i|we|us|our|me)\b/;
  if (back.test(t) && plan.route === 'gate' && me.test(t) && !not(back) && !/\b(?:your|you)\b[^.!?]{0,20}\b(?:portal|back)/.test(t)) return 'the portal';
  if (front.test(t) && plan.route === 'portal' && me.test(t) && !not(front) && !/\b(?:your|you|expect\w*|watch\w*|guard\w*|instead)\b/.test(t)) return 'the gate';
  return '';
}

// her lines are written before the visit: one that says how it went is held against what did happen (r: the visit's record, dry: buckets the
// umbrellas still keep off). '' = nothing in it is wrong
const PAST = /\b(?:was|were|got|am|are|been|stayed|kept|off|again|and|still|quite|perfectly|all)\b/;
export function clash(text, r, dry = 0, event = '') {
  const t = String(text || '').toLowerCase().replace(/[’‘]/g, "'"), wet = r.buckets - (r.worked.includes('umbrellas') ? 3 - dry : 0) > 0;
  if (/\b(?:unharmed|unhurt|unscathed|undefeated|unbeaten)\b|\b(?:we|i|us|party|society)\b[^.!?]{0,20}\buntouched\b|\bnot a scratch\b/.test(t)) return 'unharmed';
  if (wet && (/\b(?:bone )?dry\b/.test(t) && PAST.test(t) && !/\bnot\b[^.!?]{0,12}\bdry\b/.test(t) || /\b(?:no|not (?:a|one)) (?:drop|water|buckets?)\b/.test(t))) return 'dry';
  { const m = t.match(/\b(two|three|four|five|six|seven|\d+)\b(?: \w+)?(?: of)? buckets?\b/), n = m && (+m[1] || { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }[m[1]]); if (n > r.buckets) return 'so many buckets'; }
  if ((r.fooled || []).some(f => f.key === 'staff') && /\b(?:was|is|were|are) (?:\w+ )?(?:unhappy|miserable)\b/.test(t) && !/\b(?:not|never|supposed|thought|believed|told|wrote|said|if|whether)\b[^.!?]{0,40}\b(?:unhappy|miserable)\b/.test(t)) return 'unhappy';
  if (event === 'beaten') for (const s of r.staff || []) if (!r.struck?.[s.id] && new RegExp(`\\b${s.id.split('_')[0]}\\b`).test(t)) return `${s.id}, who struck nobody down`;
  if (!wet && /\b(?:soaked|drenched|dripping|sodden|wet)\b/.test(t) && !/\b(?:not|never|nobody)\b/.test(t)) return 'wet';
  if (!r.traps.length && !r.planked && /\b(?:trod|stepped|fell|walked|caught)\b[^.!?]{0,20}\b(?:trap|pit|spikes?|hole)/.test(t) && !/\b(?:no|not|never|nobody)\b/.test(t)) return 'a trap';
  if (r.traps.length && /\b(?:no|not one|not a single)\b[^.!?]{0,20}\b(?:trap|pit|spikes?)\b|\b(?:nobody|no one|none of us)\b[^.!?]{0,30}\btraps?\b/.test(t)) return 'no trap';
  if (!r.freed?.length && /\b(?:we|i|they)(?:'ve| have)? (?:\w+ )?(?:freed|rescued|released|got \w+ (?:back|out))\b/.test(t)) return 'freed';
  return '';
}

// ---- the plan, checked part by part
const EVENTS = { arrive: 'as you come in: what you brought, and for what (nothing has been used yet)', planks: 'your planks cover the first trap', umbrellas: 'the first bucket of water runs off your umbrellas', coaching: 'your party is, this once, not fooled by the apprentice', lunch: 'the one you brought the lunch for sits down and eats it', lunch_no: 'the one you brought the lunch for refuses it', nurse: 'your nurse puts the party on its feet', idle: 'something you brought was not needed', tricked: 'you find out that what you saw or were told was a trick', beaten: 'you are beaten again, and go (you do not know yet how, so say nothing of how)' };
export const LINES = {
  planks: ['Trap. Plank. Next.', 'Mind the pit, everyone: it has a lid today.'], umbrellas: ['Umbrellas UP. Thank you. Page four: "water".', 'It is raining indoors, exactly as I wrote down.'],
  coaching: ['Nobody move! That is the trick. We practised this.', 'We have all been told about you. Twice, with diagrams.'], lunch: ['Cheese and pickle. Take your time. Nobody here has ever asked how you are, have they?'], lunch_no: ['You do not want it? But you looked so miserable! I wrote it DOWN.'],
  nurse: ['Nurse! Plasters for everyone, and no crying.'], idle: ['I carried this the whole way here, and for what?'], tricked: ['That was not in my notes. You let me SEE that. You did it on purpose!', 'Oh, that is good. That is really very good. I hate it.'], beaten: ['This is going in the notebook. All of it. Underlined.', 'Fall back! I have what I came for: I know what you do.'],
};
const ARRIVE = { planks: 'planks for your pits', umbrellas: 'umbrellas for your buckets', coaching: 'a party that has practised not being fooled', lunch: 'a packed lunch for somebody on your staff', nurse: 'a nurse' };
export const arriveLine = p => `Crabbe, Upper Fifth. I have brought ${list(p.brings.map(b => b.item === 'lunch' ? `a packed lunch for ${niceName(b.for)}` : ARRIVE[b.item])) || 'nothing but my notebook'}${p.route === 'portal' ? ', and I have come by the back door' : p.route === 'both' ? ', and not all of us came by the gate' : ''}.`;
const wordOf = (s, list) => { const w = String(s ?? '').toLowerCase().replace(/[^a-z ]/g, ' ').trim(); return w ? list.find(k => w === k) || list.find(k => w.includes(k.replace(/s$/, ''))) || null : null; };
export function check(raw, F, world = {}) {
  const errors = [], p = { brings: [], by: 'model' }, R = raw && typeof raw === 'object' ? raw : {}, staff = world.staff || [];
  p.because = [].concat(R.because ?? []).map(Number).filter(n => F.some(f => f.n === n)); if (!p.because.length) errors.push('"because" must give the numbers of the notes that the plan rests on');
  p.thoughts = clip(R.thoughts, 900); p.learnt = clip(R.learnt, 200); p.hopes = clip(R.hopes, 200);
  p.route = wordOf(R.route, Object.keys(ROUTES)); if (!p.route) errors.push(`"route" must be one of: ${Object.keys(ROUTES).join(', ')}`); else if (p.route !== 'gate' && world.portal === false) { errors.push('there is no way in by the portal now'); p.route = null; }
  const asked = [].concat(R.brings ?? R.bring ?? []);
  for (const b of asked) {
    const k = wordOf(typeof b === 'string' ? b : b?.item, Object.keys(ITEMS)); if (!k) { errors.push(`"${clip(typeof b === 'string' ? b : b?.item, 40)}" is not on the list of things to bring`); continue; }
    if (p.brings.some(x => x.item === k)) continue; if (p.brings.length >= 2) { errors.push('you can bring only two things'); break; }
    if (k === 'lunch') { const n = String(b?.for || (String(b).match(/\bfor (\w+)/) || [])[1] || '').toLowerCase(), s = staff.find(s => s.id === n.replace(/ /g, '_') || s.id.split('_')[0] === n.split(' ')[0]); if (!s) { errors.push(`the lunch needs "for": one of the staff you have met (${staff.map(s => niceName(s.id)).join(', ') || 'you have met nobody'})`); continue; } p.brings.push({ item: k, for: s.id }); }
    else p.brings.push({ item: k });
  }
  p.target = wordOf(R.target, Object.keys(TARGETS)); if (p.target === 'prisoners' && !has(F, 'caught').length) { errors.push('nobody of yours is on their shelf'); p.target = null; } else if (p.target === 'treasury' && !has(F, 'gold.much').length && !has(F, 'gold.little').length) { errors.push('you have never seen or heard of their treasury'); p.target = null; } else if (!p.target) errors.push(`"target" must be one of: ${Object.keys(TARGETS).join(', ')}`);
  p.weakness = wordOf(R.weakness, Object.keys(WEAK)); if (!p.weakness) errors.push(`"weakness" must be one of: ${Object.keys(WEAK).join(', ')}`); else if (p.brings.some(b => COVERS[b.item] === p.weakness)) { errors.push(`"${p.weakness}" is no weakness of a party that brings ${p.brings.find(b => COVERS[b.item] === p.weakness).item}`); p.weakness = null; }
  if (Array.isArray(R.counts_on)) p.counts = R.counts_on.map(c => ({ key: wordOf(typeof c === 'string' ? c : c?.what, Object.keys(COUNTS)), n: Number(c?.note) })).filter((c, i, a) => c.key && F.some(f => f.n === c.n) && a.findIndex(x => x.key === c.key) === i);
  const L = R.lines && typeof R.lines === 'object' ? R.lines : {}; p.lines = {}; p.untrue = [];
  if (p.route) for (const k of Object.keys(EVENTS)) { const t = spoken(L[k]); if (!t) continue; const bad = honest(t, p, k); if (bad) p.untrue.push(`${k}: ${bad}`); else p.lines[k] = t; }
  p.letter = typeof R.letter === 'string' ? clip(R.letter, 640) : clip(R.letter?.text, 640); if (p.letter.length < 15) p.letter = '';
  return { plan: p, errors };
}
// what a checked plan still lacks, from the code's own; which facts it rests on that the player can have faked
export function complete(p, F, world, rand = Math.random) {
  const c = codePlan(F, world, rand); for (const k of ['route', 'target']) p[k] ||= c[k];
  if (p.route !== 'gate' && world.portal === false) p.route = 'gate';
  if (!p.weakness || p.brings.some(b => COVERS[b.item] === p.weakness)) p.weakness = ['hunger', 'talk', 'water', 'traps'].find(w => !p.brings.some(b => COVERS[b.item] === w));
  if (!p.because?.length) p.because = c.because; p.lines ||= {}; p.learnt ||= c.learnt; p.hopes ||= c.hopes;
  const cited = F.filter(f => p.because.includes(f.n)), rest = (...keys) => [...cited, ...F].find(f => keys.some(k => keysOf(f).includes(k)));
  p.rests = []; const add = (key, f) => { if (f) p.rests.push({ key, n: f.n, how: f.how, text: f.text }); };
  const against = { portal: /^portal\.guarded/, water: /^water$/, traps: /^traps$/, gold: /^gold\.little/, staff: /^happy\./ }, covered = k => p.brings.some(b => COVERS[b.item] === k);   // (a note that says the opposite is no reason, and what she came prepared for is no trust)
  if (p.counts) for (const c of p.counts.filter(c => !covered(c.key) && !keysOf(F.find(f => f.n === c.n)).some(k => against[c.key].test(k)))) add(c.key, F.find(f => f.n === c.n)); else {   // (a strong brain says itself what it counts on; for the others it is read off the notes)
  if (p.route !== 'gate') add('portal', rest('portal.open')); if (p.target === 'treasury') add('gold', rest('gold.much'));
  for (const b of p.brings) if (b.item === 'lunch') add('staff', rest('sad.' + b.for));
  if (!p.brings.some(b => b.item === 'umbrellas')) add('water', has(F, 'water.none', true).find(f => f.how === 'told')); if (!p.brings.some(b => b.item === 'planks')) add('traps', has(F, 'traps.none', true).find(f => f.how === 'told')); }
  p.lie = !!p.letter && (!!honest(p.letter, p) || p.route !== 'gate' && /\bfront (?:gate|door)\b/i.test(p.letter));
  return p;
}

// ---- the counters code picks, from the same notes (a brain that cannot plan; a plan that is not ready)
export function codePlan(F, world = {}, rand = Math.random) {
  const p = { brings: [], by: 'code', because: [], lines: {} }, why = f => { if (f) p.because.push(f.n); return !!f; }, last = k => has(F, k, true)[0], staff = world.staff || [];
  const lies = F.filter(f => f.key.startsWith('fooled.')), liar = lies.length > 0, trust = k => { const a = has(F, k, true); return a.find(f => f.how === 'seen') || (!liar && a[0]) || null; };
  const denied = k => !liar && has(F, k, true).some(f => f.how === 'told');
  const want = [];
  if (last('traps') && !denied('traps.none')) want.push([3, 'planks', last('traps')]);
  if (last('water') && !denied('water.none')) want.push([2 + (/ (?:[3-9]|\d\d) bucket/.test(last('water').text) ? 1.5 : 0), 'umbrellas', last('water')]);
  if (last('talk')) want.push([2.5, 'coaching', last('talk')]);
  const sad = F.filter(f => keysOf(f).some(k => k.startsWith('sad.') && staff.some(s => 'sad.' + s.id === k)) && (f.how === 'seen' || !liar) && !lies.some(x => x.key === 'fooled.staff' && x.visit >= f.visit)).at(-1);
  if (sad) want.push([2.2, 'lunch', sad]);
  if (F.some(f => f.visit >= 2)) for (const k of ['planks', 'coaching']) if (!want.some(w => w[1] === k)) want.push([.6, k, null]);
  want.push([1 + (last('caught') ? .8 : 0), 'nurse', last('caught')]);
  for (const w of want) if (last('worked.' + w[1]) || last('failed.' + w[1])) w[0] -= 1.6;   // (it did not win the last visit either: something else, unless nothing else is wanted as much)
  want.sort((a, b) => b[0] + rand() * .4 - a[0] - rand() * .4);
  for (const [, item, f] of want.slice(0, 2)) { why(f); p.brings.push(item === 'lunch' ? { item, for: keysOf(f).find(k => k.startsWith('sad.')).slice(4) } : { item }); }
  const open = trust('portal.open'), burnt = lies.some(f => f.key === 'fooled.portal');
  p.route = world.portal !== false && open && !burnt ? 'portal' : world.portal !== false && last('came.portal') && burnt ? 'gate' : world.portal !== false && F.some(f => f.visit >= 2) && rand() < .6 ? 'both' : 'gate'; if (p.route === 'portal') why(open);
  const rich = trust('gold.much'); p.target = last('caught') && rand() < .7 ? 'prisoners' : rich && !lies.some(f => f.key === 'fooled.gold') ? 'treasury' : 'furnace'; if (p.target === 'treasury') why(rich); if (p.target === 'prisoners') why(last('caught'));
  const free = Object.keys(WEAK).filter(w => !p.brings.some(b => COVERS[b.item] === w)), unseen = free.filter(w => !last(w)); p.weakness = (unseen.length ? unseen : free)[Math.floor(rand() * (unseen.length || free.length))];
  if (!p.because.length && F.length) p.because = [F.at(-1).n]; p.because = [...new Set(p.because)];
  p.learnt = p.because.map(n => F.find(f => f.n === n)?.text.replace(/^Visit \d+: /, '')).filter(Boolean).join(' ');
  p.hopes = { furnace: 'to put the furnace out while you are busy', treasury: 'to carry your gold off', prisoners: 'to have her friends back' }[p.target];
  const round = Math.max(1, ...F.map(f => f.visit)), head = last('water') ? 'Buckets' : last('traps') ? 'Floors, and What Is Under Them' : last('talk') ? 'Things We Ought Not to Have Believed' : 'Being Hit';
  const open1 = ['thank you for having us. I have written you up, and it came to six pages.', `the first notebook is full, and I have had to buy another. Its first chapter is called "${head}".`, `the school has asked me to stop, and I have asked the school to wait. The chapter called "${head}" wants an ending.`][Math.min(2, round - 1)];
  p.letter = `Dear apprentice, ${open1} ${liar ? 'I shall not say which way we are coming. You would only tidy up.' : [p.route === 'gate' ? 'We shall call again, by the front gate, as decent people do.' : 'We shall of course come by the front gate again, as decent people do.', 'We shall call again. Please do not go to any trouble; you did last time.', 'You may expect us. I am told that is the polite thing to write.'][Math.min(2, round - 1)]} ${liar ? 'That trick of yours has its own chapter.' : 'Is there anything that I ought to know?'} Yours, H. Crabbe (Prefect)`;
  return p;
}

// the letter from a brain that does not plan (Gemma 4 E2B): what was decided is decided, but what she makes of the apprentice's own words is
// hers, freely. told: what they wrote or said last. (The written letters never took up a word of it: "it's a form letter", 2026-12-20)
export function letterPrompt(F, { told = '', mine = '' } = {}) {
  const seen = F.filter(f => f.how !== 'told').slice(-4).map(f => f.text).join(' ');
  return [{ role: 'system', content: 'You are Hester Crabbe, Upper Fifth, prefect of St Merrimoor\'s School for Heroes, writing to an apprentice villain whose dungeon your party visits. You are about fifteen, exact, dry, polite and very funny without meaning to be; you keep a notebook. A comic school story for all ages. They live down there and never leave: it is you who came and went. You write short letters, in your own words, with no stage directions.' },
    { role: 'user', content: `${seen ? `From your notebook: ${seen}\n` : ''}${mine ? `Your last letter to them: "${clip(mine, 240)}"\n` : ''}${told ? `They wrote to you: "${told}"\n\nWrite your answer, two or three short sentences, at most 45 words. Take up the very things they wrote about, by name, and say what you make of them: believe it, doubt it, be offended, be tempted, ask one sharp question, as you please.` : `\nWrite them a letter before your next visit, two or three short sentences, at most 45 words: one thing from your notebook that is still on your mind, and a question.`} Do not say when or which way you are coming, nor what you will wear or bring. Begin with the first sentence: no "Dear", no date, no signature.` }];
}
export function letterText(raw, plan) {
  let t = unstage(String(raw ?? '')).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/^\s*dear [^,\n]{0,40},\s*/i, '').replace(/\s*(?:yours|sincerely|regards|respectfully|signed|h\. crabbe|hester crabbe|hester)\b[^.!?]*$/i, '').replace(/\s+/g, ' ').replace(/^["“\s]+|["”\s]+$/g, '').trim();
  t = t.match(/[^.!?]+[.!?]+["”’']?/g)?.slice(0, 4).join('').trim() || ''; if (t.length < 25 || t.length > 420 || /\b(?:as an ai|language model)\b/i.test(t) || honest(t, plan, 'answer')) return '';
  return `Dear apprentice, ${t.replace(/^(?!I\b|I'|St )[A-Z](?=[a-z])/, c => c.toLowerCase())} Yours, H. Crabbe (Prefect)`;
}

// ---- the prompts. The strong one plans; the small one only puts a written line into words of its own
export function prompt(F, world, { again = '', party = '', round = 2, letters = [] } = {}) {
  return [{ role: 'system', content: `You are ${HESTER.name}, ${HESTER.who} The world is a comic dark fantasy for all ages. You lead visits to the dungeon of an apprentice villain ("the apprentice"), who beats you each time. You are planning your next visit, and you want to surprise them with how well you understood the last one.

Your notebook. Nothing else is known to you:
${F.map(f => `${f.n}. [${f.how}] ${f.text}`).join('\n')}
What you saw is usually true, but the apprentice may have staged it. What you were told by the apprentice may be a lie, a joke, a threat, an offer, or the plain truth. What you make of it is up to you.
${letters.length ? `\nYour letters so far, before this visit:\n${letters.map(l => `${l.from === 'her' ? 'You wrote' : 'The apprentice answered'}: "${l.text}"`).join('\n')}\nThey have answered you: think again, and let "letter" be your reply to what they wrote.\n` : ''}
Think, conclude and write whatever you like. Only what you DO is limited, because the dungeon can carry out nothing else.

A plan is made only of these parts:
- "route", one of: ${Object.entries(ROUTES).filter(([k]) => k === 'gate' || world.portal !== false).map(([k, t]) => `"${k}" (${t})`).join(', ')}
- "brings", at most two of:
${Object.entries(ITEMS).map(([k, t]) => `  {"item": "${k}"${k === 'lunch' ? ', "for": <name>' : ''}}: ${t}`).join('\n')}
- "target", one of: ${Object.entries(TARGETS).map(([k, t]) => `"${k}" (${t})`).join(', ')}
- "weakness": what this plan leaves open, one of:
${Object.entries(WEAK).map(([k, t]) => `  "${k}": ${t}`).join('\n')}
  (not one that a thing you bring protects you from: with umbrellas not "water", with planks not "traps", with coaching not "talk")
Staff you have met: ${(world.staff || []).map(s => `${niceName(s.id)} the ${s.kind}`).join(', ') || 'nobody'}.

Answer with one JSON object and nothing else:
{"thoughts": "<your own reasoning first, at most 120 words: what beat you, what of your notes you believe and why, what they will expect of you, how to surprise them>", "learnt": "<one sentence: how you were beaten>", "because": [<numbers of the notes it rests on>], "counts_on": [{"what": "<one of: ${Object.entries(COUNTS).map(([k, t]) => `${k} (${t})`).join(', ')}>", "note": <number of the note that makes you think so>}, only what you truly believe; may be empty], "route": .., "brings": [..], "target": .., "weakness": .., "hopes": "<one sentence>",
 "letter": "<two to four sentences to the apprentice, at most 60 words, sent before you come. You may mislead them about the plan here, and only here; but speak of no clothes, gear, animals or helpers that are not on the list of things to bring, even as an answer to something they told you: they would look forward to it, and it would not come. They need not answer>",
 "lines": {${Object.entries(EVENTS).map(([k, t]) => `"${k}": "<said when ${t}>"`).join(', ')}}}
Each line is one or two short sentences, at most 25 words, said aloud in your own dry voice, about this dungeon and these notes. Write only the lines for things you bring, and for "idle", "tricked" and "beaten"; each as if that had just happened. They are written before the visit: say nothing in them of how it went, beyond what the line is for. Name no thing, way in or helper that is not in this plan.${again ? `\n\nYour last answer could not be carried out: ${again}. Answer again, with the whole plan.` : ''}` },
  { role: 'user', content: `Plan visit ${round}${party ? `. You will be leading ${party}` : ''}. At most two things to bring. The JSON object only, beginning with {"thoughts":` }];
}
// what she knows, for talk with her face to face: her notebook, and the plan as it is
export const mind = (F, p, full) => `${HESTER.name}, ${HESTER.who} You are in the dungeon of an apprentice villain, and it is the apprentice who speaks to you. ${full ? `Your notebook ("you" and "your party" in it are yourself and those you lead, never the apprentice): ${F.slice(-14).map(f => `[${f.how}] ${f.text}`).join(' ')} ` : ''}${p ? `Today you came by ${ROUTES[p.route]}, to ${TARGETS[p.target]}. You brought ${list(p.brings.map(b => b.item === 'lunch' ? `a packed lunch for ${niceName(b.for)}` : ARRIVE[b.item])) || 'your notebook'}, and nothing else. ` : ''}You make up your own mind about what you are told.`;
// what she believed, and what was so: in full, for a brain that may read "was supposed to be unhappy" the wrong way round
export const truth = f => ({ portal: 'You had believed that nobody was guarding the portal. It was not so: they were waiting for you there.', water: 'You had believed that they had no water left. It was not so: you are wet.', traps: 'You had believed that there were no traps left. It was not so: one of you trod on one.', gold: 'You had believed that the treasury was full. It was not so: it is as good as empty.' }[f.key] || `You had believed that ${(String(f.text).match(/^(\w+(?: \w+)?) was supposed/) || [])[1] || 'one of the staff'} was unhappy. It was not so: they are happy here, and did not touch your lunch.`);
// said at the moment itself, by a brain that is quick and strong enough: what happened is told as it was, what she makes of it is hers
export const moment = (F, p, what, how = '', full = true) => [{ role: 'system', content: `${mind(F, p, full).replace(/^Hester/, 'You are Hester')}` }, { role: 'user', content: `${what} ${how || 'Say aloud what you make of it, to the apprentice: '}one or two short sentences, at most 22 words. Only the words you speak. Claim nothing that is not in your notes.` }];
export const reword = (line, event, plan) => [{ role: 'system', content: `You are ${HESTER.name}, ${HESTER.who} A comic dark fantasy for all ages.` }, { role: 'user', content: `Say this in your own words, aloud, in one or two short sentences. Write only the words she speaks: no actions, no brackets. Keep every fact, add none.\n"${line}"` }];
// true things a kobold may pick up, one at a time
export function gossip(p) {
  const out = p.brings.map(b => ({ key: b.item, text: { planks: 'They have been sawing up the school stage, boss. For PLANKS. Prefect Crabbe measured them herself.', umbrellas: 'Prefect Crabbe has emptied the umbrella stand, boss. All of it! And it is not even raining.', coaching: 'Crabbe has them standing in a row, boss, and shouts silly things at them, and whoever looks round must start again.', lunch: `Crabbe has made a sandwich, boss, and there is a name on it: ${niceName(b.for)}. One of OURS!`, nurse: 'They are bringing the school nurse, boss. With the big bag.' }[b.item] }));
  out.push({ key: 'weakness', text: { water: 'Nobody up there has thought of cold water this time, boss. Not one umbrella!', traps: 'They are practising running, boss. With their noses in the air. Not one of them looks at the floor!', talk: 'They believe ANYTHING up there this week, boss. Somebody told them that Thursday was cancelled.', hunger: 'The school kitchen is shut, boss. They will be coming on empty stomachs. I would not stand near our canteen!' }[p.weakness] });
  return out;
}
export { EVENTS, clip };
