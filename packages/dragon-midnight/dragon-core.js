// dragon-core.js -- the rules of "The Dragon Comes at Midnight", with no game, page or model in them
// (Node tests: node packages/dragon-midnight/core-test.mjs). Everything that decides something is here: belief, who
// says yes to what, the jobs' progress, the egg's warmth, where the dragon looks, his patience, the verdict.
// The words are in dragon-talk.js, the world in dragon.js.

export const START = 18 * 60, MIDNIGHT = 24 * 60, ARRIVES = 23 * 60 + 50;
export const PER_SECOND = 0.75;                 // game minutes a real second: six hours in eight minutes
export const TALK_RATE = 0.25;                  // time while you talk, read or choose
export const fmt = m => { const t = Math.max(0, Math.floor(m)); return String(Math.floor(t / 60) % 24).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
export const evening = n => 'Evening ' + (WORDS[n] || n);

// The squares the code relies on (the map: make-scenario.py). West is +x, north is -z.
export const PLACES = {
  road: { x: 0, z: 14 }, gate: { x: 0, z: 10 }, gatePost: { x: 3, z: 8 }, farthingWaits: { x: 2, z: 10 }, green: { x: 0, z: 0 },
  well: { x: -5, z: 6 }, gooseIn: { x: 14, z: 3 }, gooseBar: { x: 15, z: 0 }, hearth: { x: 16, z: 2 }, table: { x: 12, z: 2 }, backRoom: { x: 13, z: -5 },
  shelf: { x: 11, z: -1 }, backDoor: { x: 14, z: -4 }, smithy: { x: -12, z: 4 }, smithyBack: { x: -15, z: 6 }, tongs: { x: -13, z: 6 },
  forge: { x: -15.6, z: 1.6 }, forgeHodge: { x: -14, z: 2 }, bellows: { x: -15, z: 3 }, eggSeat: { x: -13, z: 2 }, coal: { x: -7, z: -6 }, wellFill: { x: -5, z: 6 },
  watchHouse: { x: 9, z: -11 }, bellTower: { x: -5, z: -9 }, tent: { x: -12, z: -7 }, auntieStart: { x: 5, z: -6 }, auntieGreen: { x: 0, z: -6 }, milestone: { x: 3, z: 12 },
};
export const BUILDINGS = { goose: { x: 13.5, z: 1, name: 'the Goose', look: { x: 5, z: 1, face: [1, 0] } }, smithy: { x: -13.5, z: 4, name: 'the smithy', look: { x: -6, z: 4, face: [-1, 0] } }, watch: { x: 10, z: -11.5, name: 'the watch house', look: { x: 3, z: -9, face: [1, 0] } } };
// where Mr. Farthing puts the crate, by the evening
export const HIDES = { backroom: { x: 11, z: -5, where: 'the back room of the Goose', hint: 'behind the barrels' }, tent: { x: -15, z: -6, where: "behind Farthing's tent", hint: 'under a blanket' }, tower: { x: -7, z: -11, where: 'behind the bell tower', hint: 'under the ivy' }, smithy: { x: -18, z: 4, where: 'behind the smithy', hint: 'in the nettles' } };
export const hideFor = n => n <= 2 ? 'backroom' : n === 3 ? 'tent' : n === 4 ? 'tower' : ['smithy', 'backroom', 'tent', 'tower'][(n - 5) % 4];

// What happens every evening, if nobody stops it
export const EVENTS = [
  { id: 'tray', at: 18 * 60 + 25, say: 'Rusk is about to drop a tray. Four mugs break. The fifth one bounces.', note: 'Rusk drops a tray. Four mugs break, the fifth bounces.', loc: PLACES.gooseBar },
  { id: 'cow', at: 18 * 60 + 50, say: 'At ten to seven a cow walks in at the front door of the Goose.', note: 'A cow walks in at the front door of the Goose.', loc: PLACES.gooseIn },
  { id: 'rope', at: 19 * 60 + 20, say: 'The bell rope breaks at twenty past seven.', note: 'The bell rings once: the rope breaks, with Midge on it.', loc: PLACES.bellTower, loud: true },
  { id: 'forge', at: 21 * 60 + 10, say: "Hodge's forge goes out at ten past nine. There's swearing.", note: "Hodge lights the forge, and it goes out. He sits looking at his hands.", loc: PLACES.smithy },
  { id: 'plate', at: 21 * 60 + 30, say: 'At half past nine Rusk puts a plate of cold supper by the back door, for a cat he hasn\'t got.', note: 'Rusk puts a plate of cold supper by the back door "for the cat". There is no cat.', loc: PLACES.backDoor },
];
// What else the evening does: not things to foretell, only things to see
export const SIGHTS = [
  { id: 'grace', at: 20 * 60 + 4 }, { id: 'search', at: 21 * 60 }, { id: 'cowway', at: 21 * 60 + 50 }, { id: 'dog', at: 22 * 60 + 30 }, { id: 'frogs', at: 23 * 60 + 30 },
];
export const SUPPER = 20 * 60, SUPPER_ENDS = 20 * 60 + 40;
// the Captain may call it early (L.supperAt): then it is early, by the clock too. With no plan made, eight o'clock is supper again
const early = (L, m, before) => L.supperAt != null && m >= L.supperAt - before && m < L.supperAt + 40;
export const supperOn = (L, before = 0) => !L.supperOver && (early(L, L.min, before) || L.min >= SUPPER - before && L.min < SUPPER_ENDS);

// ---- the three things a village can do about a dragon. Who does what in each, and the words for it.
export const PLANS = {
  keep: { name: 'Give it back warm', does: 'Keep the egg by the fire in the Goose, and give it to him at midnight.', jobs: { pike: ['gate'], rusk: ['tend'], midge: ['sit'], hodge: ['mind'] } },
  fight: { name: 'Fight him', does: 'Drag Auntie on to the green, forge a bolt, and shoot him.', jobs: { pike: ['haul', 'aim'], rusk: ['haul', 'wind'], hodge: ['bolt'], midge: ['hands'] } },
  water: { name: 'Soak the houses', does: 'Carry water from the well until nothing here will burn.', jobs: { pike: ['water'], rusk: ['water'], hodge: ['water'], midge: ['fill'] } },
  hatch: { name: 'Hatch the egg', does: "Keep Hodge's forge white until midnight, with the egg in it.", jobs: { hodge: ['forge'], rusk: ['bellows'], pike: ['coal', 'gate'], midge: ['sit'], farthing: ['coal'] } },
};
export const knowsHatch = K => !!(K.facts.egg && K.facts.forge);
// who gets up from the table when you say it. The Captain's word carries: she keeps a log.
export function willJoin(L, id, plan, { supper = false, keep = null } = {}) {
  if (id === 'midge' || L.pledge?.[id] === plan && !(id === 'pike' && L.lied)) return { yes: true, why: 'yes' };
  if (id === 'farthing') return { yes: plan === 'hatch' && !!L.farthingIn, why: 'no' };
  const b = L.belief[id], awake = !!keep?.awake?.[id], pikeIn = L.belief.pike >= 2 && id !== 'pike' && !L.lied;
  if (id === 'pike') return b >= 2 && !L.lied ? { yes: true, why: 'yes' } : { yes: false, why: L.lied ? 'lied' : b ? 'nearly' : 'lunatic' };
  if (id === 'rusk') return b >= 2 || awake || L.key.rusk || supper && pikeIn ? { yes: true, why: 'yes' } : { yes: false, why: b ? 'alone' : 'lunatic' };
  // Hodge: the forge is the one thing he cannot do in front of people, until somebody has said it kindly
  if (plan === 'keep') return b >= 1 || L.key.hodge || supper && pikeIn ? { yes: true, why: 'yes' } : { yes: false, why: 'cant' };
  if (plan === 'hatch') return L.key.hodge ? { yes: true, why: 'yes' } : { yes: false, why: L.hodgeShut ? 'shut' : 'forge' };
  return b >= 2 || L.key.hodge ? { yes: true, why: 'yes' } : { yes: false, why: b ? 'nearly' : 'cant' };
}
// At the table they look at each other: one grown person on their feet moves whoever was already half persuaded.
// -> [{ id, yes, why, moved }], those who need no persuading first
export function table(L, plan, keep = null) {
  const all = ['pike', 'hodge', 'rusk', 'midge'].map(id => ({ id, ...willJoin(L, id, plan, { supper: true, keep }) })), up = all.filter(r => r.yes && r.id !== 'midge').map(r => r.id);
  if (up.length) for (const r of all) if (!r.yes) { const b = L.belief[r.id] ?? 0; if (r.id === 'pike' && b >= 1 && !L.lied || r.id === 'rusk' || r.id === 'hodge' && plan !== 'hatch' && plan !== 'fight' && up.includes('pike')) { r.yes = true; r.why = 'yes'; r.moved = up.find(x => x !== r.id); } }
  return [...all.filter(r => r.yes && !r.moved && r.id !== 'midge'), ...all.filter(r => r.moved), ...all.filter(r => !r.yes), ...all.filter(r => r.yes && r.id === 'midge')];
}
// Somebody on the plan is asked for another job of it. -> { yes, why }
export const CAN = { coal: ['pike', 'rusk', 'farthing'], bellows: ['rusk', 'pike'], water: ['pike', 'rusk', 'hodge'], haul: ['pike', 'rusk', 'hodge'], fill: ['midge'], sit: ['midge'], forge: ['hodge'], bolt: ['hodge'], hands: ['midge'] };
export const JOBS_OF = { hatch: ['coal', 'bellows', 'sit', 'forge'], water: ['water', 'fill'], fight: ['haul', 'bolt', 'hands'], keep: ['sit'] };
export function assign(L, id, job) {
  if (!L.plan || !JOBS_OF[L.plan].includes(job)) return { yes: false, why: 'noplan' };
  if (L.jobs[id]?.[job]) return { yes: true, why: 'already' }; if (!L.crew[id]) return { yes: false, why: 'out' };
  if (!CAN[job]?.includes(id)) return { yes: false, why: 'cannot' }; if (job === 'haul' && L.haul >= 1) return { yes: false, why: 'done' };
  if (id === 'rusk' && job === 'coal' && L.min > 21 * 60 + 45 && !L.key.rusk) return { yes: false, why: 'dark' };
  const J = L.jobs[id]; if (job === 'coal') J.bellows = false; if (job === 'bellows') J.coal = false; J[job] = true; return { yes: true, why: 'yes' };
}
export function join(L, id, plan) { if (L.refused) delete L.refused[id]; for (const j of PLANS[plan].jobs[id] || []) (L.jobs[id] ||= {})[j] = true; (L.crew ||= {})[id] = true; }
export function setPlan(L, plan) { L.plan = plan; for (const id of Object.keys(L.jobs)) L.jobs[id] = {}; L.crew = {}; }

// ---- water: how wet each house is (0 to 1). Wet enough, it steams and does not catch.
export const SOAKED = .8, HOUSES = ['goose', 'smithy', 'watch'], THROW = { folk: 1 / 13, you: 1 / 8 };
export const driest = L => HOUSES.find(h => (L.wet[h] || 0) < SOAKED) || null;
export const THROW_AT = { goose: { x: 7, z: 4 }, smithy: { x: -8, z: 4 }, watch: { x: 6, z: -10 } };

// ---- the forge. Charcoal and air make heat; only white heat brings the egg on.
export const SACK_MIN = 26, WHITE = .75;
export function forgeStep(L, dm, pumpers) {
  const F = L.forge; if (!F.lit) { F.heat = Math.max(0, F.heat - dm / 90); return; }
  const burning = F.coal > 0; if (burning) F.coal = Math.max(0, F.coal - dm / SACK_MIN);
  const want = !burning ? .1 : Math.min(1, .34 + .33 * pumpers), up = want > F.heat;
  F.heat += (want - F.heat) * Math.min(1, dm / (up ? 14 : 22)); F.heat = Math.max(0, Math.min(1, F.heat));
  if (!burning) F.lostCoal = (F.lostCoal || 0) + dm; else if (pumpers < 1) F.lostAir = (F.lostAir || 0) + dm; else { F.aired = (F.aired || 0) + dm; if (F.heat < WHITE) F.lostArms = (F.lostArms || 0) + dm; }   // nobody on the bellows; or one pair of arms, which keeps it orange
  if (F.heat < .12 && !burning) F.lit = false;
}
export const fireColour = h => h >= WHITE ? 'white' : h >= .5 ? 'orange' : 'red';   // one word for it, on the slate, in the goal, in the reckoning and in the hearth
export const pump = L => { if (L.forge.lit && L.forge.coal > 0) L.forge.heat = Math.min(1, L.forge.heat + .07); };
export const HATCH = 1;

export const eventBy = id => EVENTS.find(e => e.id === id);

// Kept from one evening to the next (the notebook): nothing else is.
export const newKeep = () => ({ v: 1, n: 1, facts: {}, preds: {}, secrets: {}, awake: {}, reckonings: [], heard: {}, plan: {}, pages: 0, killed: 0, seen: {}, stats: {} });
// One evening: forgotten at midnight.
export const newLoop = (n, keep) => {
  const L = { n, min: START, phase: 'evening', done: {}, told: {}, belief: { pike: 0, hodge: 0, rusk: 0 }, key: {}, jobs: { pike: {}, hodge: {}, rusk: {}, midge: {}, farthing: {} }, pikeKnows: false, lied: false,
    plan: null, crew: {}, pledge: {}, asked: {}, lines: {}, sheets: true, haul: 0, wet: { goose: 0, smithy: 0, watch: 0 }, forge: { heat: 0, coal: 2, lit: false }, farthingIn: false, stuck: 0, bolts: { straight: 0, bent: 0 }, boltWork: 0, crate: n === 1 ? 'none' : 'player', egg: { where: 'crate', warm: .12 }, tongs: false, plate: 0, supper: null, stops: [], pagesLeft: 3, learned: [], shots: [], burned: [], cause: '', farthing: {} };
  // whoever has laid a bare hand on the egg remembers: no persuading
  for (const id of Object.keys(keep?.awake || {})) if (keep.awake[id]) { L.belief[id] = 3; L.key[id] = true; }
  return L;
};

// ---- belief: 0 you're a lunatic, 3 believes you
export const tell = (L, id, pred) => { const e = eventBy(pred); if (!e || L.done[pred] || L.told[id]?.[pred]) return false; (L.told[id] ||= {})[pred] = true; return true; };
// an event came true: everyone who was told believes a step more (two steps at most this way)
export function cameTrue(L, pred) {
  const out = [];
  for (const [id, t] of Object.entries(L.told)) if (t[pred] && L.belief[id] != null) {
    const right = Object.keys(t).filter(p => L.done[p]).length; if (right > 2) continue;
    L.belief[id] = Math.min(3, L.belief[id] + 1); out.push(id);
  }
  return out;
}
export const vouch = (L, id, by) => L.belief[by] >= 2 && L.belief[id] < 2 && !(L.vouched ||= {})[id] ? (L.vouched[id] = true, L.belief[id]++, true) : false;

// Hodge's key: you know about his hands, said with nobody listening
export const hands = (L, alone) => L.hodgeShut ? 'shut' : alone ? (L.key.hodge = true, 'open') : (L.hodgeShut = true, 'shut');

// ---- work
export const haulRate = n => n >= 3 ? 1 / 30 : n === 2 ? 1 / 60 : 0;      // of the way, a game minute
export const BOLT_MIN = 45;
export const boltRate = helped => 1 / (helped ? BOLT_MIN : BOLT_MIN * 1.6);
// the egg: a kitchen fire keeps it warm and does no more (it stops at .6); the forge at white heat brings it on (1 = it hatches)
export const WARM = .45, HEARTH_MAX = .6;
export const warmRate = (where, heat = 0, warm = 0) => where === 'hearth' ? (warm < HEARTH_MAX ? 1 / 200 : 0) : where === 'forge' ? (heat >= .5 ? Math.min(1, (heat - .4) / .5) / 150 : heat > .2 ? 0 : -1 / 400) : where === 'player' ? -1 / 420 : where === 'crate' ? -1 / 260 : -1 / 300;
export const warmth = w => w >= .97 ? 'almost too hot to touch' : w >= WARM ? 'warm' : w >= .25 ? 'lukewarm' : 'cold';

// ---- Marigold. He walks where you stopped with the crate, then looks in where people are.
export const ARENA = { x0: -7, x1: 6, z0: -9, z1: 15 };
const clampA = (p) => ({ x: Math.max(ARENA.x0, Math.min(ARENA.x1, p.x)), z: Math.max(ARENA.z0, Math.min(ARENA.z1, p.z)) });
export function route(L) {
  if (L.egg.where === 'player') return [];                         // he can smell it: straight to it
  if (L.egg.where === 'forge') return [{ kind: 'look', b: 'smithy', egg: true }];
  if (L.egg.where === 'midge') return [];
  if (L.egg.where === 'hearth' || L.egg.where === 'given') return [{ kind: 'look', b: 'goose', egg: true }];
  const out = [];
  if (L.supper) out.push({ kind: 'supper', ...clampA(L.supper) });
  out.push({ kind: 'stop', ...clampA(L.stops.at(-1) || { x: -2, z: 6 }) }, { kind: 'look', b: 'goose' }); if (L.plan === 'fight') out.push({ kind: 'look', b: 'smithy' });   // Auntie's crew need the time; nobody else does
  return out;
}
export const PATIENCE = n => n === 1 ? 1 : 4;
// what the player says to "WHERE?": code reads it, whoever the player is talking to
// Handing it over is heard first, however sorry the sentence is on its way there (QA 2026-12-20: "Here is your egg. I carried it, I'm
// sorry, I didn't know" was taken for begging, at the one moment the evening is about). have: it is in your arms, or warm in a fire
const THING = "(?:egg|child|baby|little one|young one|young|son|daughter|boy|girl|family|treasure|stone|little dragon|him|her|it|this|that|what (?:was|you|is)[a-z ]{0,24})";
const GIVES = new RegExp(`\\b(?:here(?:'s| is| it is| he is| she is| you (?:go|are)| take| have)|take (?:your |the |back )?${THING}|have (?:it|him|her) back|(?:this|it|that|he|she)(?:'s| is)? (?:is )?(?:yours|your (?:egg|child|baby|little one|young))|(?:it )?belongs (?:to|with) you|(?:give|giving|gave|return|returning|bring|bringing|brought|hand|handing|carried|keep|kept|saved|warmed|have|got|hold|holding)(?:ing)?(?: you| back| over)* (?:your |the |back |my )?${THING}(?: back| over| here| safe| warm| to you| for you)?|(?:your|the) (?:egg|child|baby|little one|young one) (?:is|lives|sleeps)|for you|(?:in|at|by|near|inside) (?:my|the|our|this|that) (?:\\w+ )?(?:arms|hands|feet|fire|forge|hearth|coals|smithy))\\b`), WONT = /\b(?:won't|will not|can't|cannot|never|not going to|don't want to|refuse to|shan't|not until|only if|unless) (?:\w+ ){0,3}(?:give|hand|let|return|tell|say|have|take|get)\b|\byou (?:can't|cannot|won't|will never|shall not|may not) (?:have|get|take)\b|\bmine\b/;
export const gives = text => { const t = ' ' + String(text || '').toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9?' ]+/g, ' ').replace(/\s+/g, ' ').replace(/\bnever (?:should|meant|wanted)(?: have| to)? \w+/g, ' ') + ' '; return !WONT.test(t) && /\b(?:this|it|that|he|she)(?:'s| is)? yours\b/.test(t) && !/\?\s*$/.test(t) || !WONT.test(t) && GIVES.test(t) && !/^ (?:but |so |and )*(?:what|who|why|how|where)\b/.test(t) && !/\b(?:don't|do not|didn't|haven't|never|not) (?:\w+ )?(?:have|got|carry|take|took|carried|here)\b(?! (?:know|mean))/.test(t.replace(/\b(?:didn't|did not|don't|never) (?:should|meant|know|mean|realise|realize|understand)\b[a-z ]*/g, ' ')); };
export function answer(text, { name = false, have = false } = {}) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9?' ]+/g, ' ') + ' ';
  if (/\bmar[iy]gold\b/.test(t)) return 'name'; if (have && gives(text)) return 'here';
  // "I lost it, somebody took it" tells him nothing: only a name or a place does
  const dunno = /\b(idk|dunno|(don'?t|do not|didn'?t) (even |really )?(know|have)|no (idea|clue)|(somebody|someone) (else )?(took|stole|must|has|moved)|i('ve)? lost it|(isn'?t|not) here)\b/.test(t) && !/\b(farthing|merchant|crate|back room|tent|bell tower|forge|coals|by the fire)\b/.test(t);
  if (dunno) return /\b(please|sorry|mercy|spare)\b/.test(t) ? 'plea' : 'deny';
  if (/\b(farthing|merchant|thief|stole|took it|he has it|crate|back room|tent|bell tower|behind)\b/.test(t)) return 'tell';
  const leave = /\b(get|go|stay|keep|far|away|out) (away |out )?(of |from )?here\b/.test(t), asks = /^ (but |so |um |uh |hey |sorry )*(what|who|why|where|how)\b/.test(t);
  if (/\b(don'?t|not|stop) (burn|hurt|touch|eat|smash)\w* (the |our |his |my )?(forge|smithy|inn|village|chimney|houses?|home|us|me)\b/.test(t) && !/\b(here|egg|child|baby|little one|safe|warm)\b/.test(t)) return 'plea';
  if (!leave && !asks && (/\b(here|take it|this is yours|your egg|i have it|i've got it|your (child|baby|little one)|brought|at my feet|beside me|next to me|in my (arms|hands))\b/.test(t)
    || /\b(hearth|fireplace|furnace|chimney|forge|smithy|coals|by (the|our|my|this) (\w+ )?fire|in(side)? (the|our|my|this) (\w+ )?fire|(safe|warm)\w* (in|by|beside|at|near))\b/.test(t))) return 'here';
  if (/\b(please|sorry|mercy|spare|don'?t (burn|hurt|kill|eat))\b/.test(t)) return 'plea';
  if (/\b(kill|die|fight|leave or|get out|go away|beast|monster|stab)\b/.test(t)) return 'threat';
  if (/\?|\bwho\b|\bwhat\b|\bwhy\b/.test(t)) return 'question';
  return 'deny';
}
// which of the evening's events a sentence speaks of
export const MENTION = { tray: /\b(tray|mugs?|crockery|tankards?|cups?)\b/, cow: /\b(cow|bishop|bovine|heifer|cattle)\b/, rope: /\b(bell ?rope|rope (breaks|will)|bell (breaks|rings|will))\b/, forge: /\b(forge|fire) (goes|will go|is going) out\b|\bswearing\b/, plate: /\bplate\b.*\b(door|cat)\b|\bcat\b.*\bplate\b/ };
export const mentions = text => { const t = String(text || '').toLowerCase(); return EVENTS.filter(e => MENTION[e.id].test(t)); };
export const SOFTER = { name: 1, tell: 0, here: 0, threat: -2, question: 0, plea: 0, deny: -1 };

// ---- the verdict, from facts only
export function verdict(L) {
  if (L.given) {
    if (L.given.warm < WARM) return { end: 'cold', win: false };
    if (L.shots.length) return { end: 'weapon', win: false };
    if (L.burned.length) return { end: 'late', win: false };
    return L.given.hatched ? { end: 'hatched', win: true } : { end: 'asleep', win: false };
  }
  if (L.dead) return { end: 'killed', win: false };
  return L.n > 1 && !L.burned.length ? { end: 'stood', win: false } : { end: 'burned', win: false };
}
// one honest cause, the first that holds
export function cause(L, v, K = null) {
  if (v.end === 'hatched') return 'It hatched.';
  if (v.end === 'asleep') {
    const F = L.forge;
    if (!L.given.forge) return 'He had his egg, and it was warm, and nothing burned. But it was asleep. A kitchen fire keeps an egg. It does not wake one.';
    if (L.bellRang) return 'It was so nearly ready. Then Captain Pike rang the bell, as anybody would, and something in the forge flinched.';
    if ((F.lostCoal || 0) > 12 && (F.lostCoal || 0) >= (F.lostAir || 0)) return 'It was in the forge, and it was nearly ready. The charcoal ran out, and nobody had gone for more.';
    const air = F.lostAir || 0, arms = F.lostArms || 0;
    if (air > 12 && air >= arms) return (F.aired || 0) < 8 ? 'It was in the forge, and it was nearly ready. But there was nobody on the bellows, and the fire went red.' : `It was in the forge, and it was nearly ready. But for ${Math.round(air / 5) * 5} minutes of the evening the bellows stood still, and every time the fire went red.`;
    if (arms > 12) return 'It was in the forge, and it was nearly ready. There was one pair of arms on the bellows, and one pair of arms makes it orange. It wants white, and white wants two.';
    const pct = Math.round(L.given.warm * 100); return `It was in the forge, and it was ${pct}% ready. ${pct >= 80 ? 'It had begun to knock on the shell.' : pct >= 60 ? 'It had turned right over, and then it was midnight.' : 'It had stopped shivering, and no more than that.'} ${air > 4 ? 'The fire went red more than once.' : 'It wanted to go in sooner.'}`;
  }
  if (v.end === 'stood') return 'Everything was wet and nothing burned. He asked until the last stroke, and nobody had an answer, and it was six o\'clock.';
  if (v.end === 'cold' && L.given?.forge) return `He had it out of the forge at ${Math.round(L.given.warm * 100)}%: not cold any more, and not warm. It had only just stopped shivering. That fire was never white for long.`;
  if (v.end === 'cold' && L.roadEnd) return 'He found Midge on the south road, holding it up in both arms. He burned nothing. It had been out in the cold for three hours, and it did not move.';
  if (v.end === 'cold' && L.thief) return 'Mr. Farthing ran for the road with it under his coat. He did not run fast enough, and it was cold.';
  if (v.end === 'cold' && K && K.reckonings?.some(r => r.end === 'cold')) return L.plan === 'fight' ? 'You gave it back while the village was getting ready to shoot him. He took it from you as if you were the only one there. It was cold.' : L.crate === 'open' || L.egg.where === 'given' ? 'He had it back, and it was cold again. He breathed on it, very carefully, and nothing in it moved. Nobody had lit it a fire.' : 'He opened the crate himself, and it was cold in there.';
  if (v.end === 'cold') return 'You gave him what he came for. It was cold. He lay down beside it and waited for it to move, and it was still six o\'clock afterwards.';
  if (v.end === 'weapon') return 'He had his egg, and it was warm. But you had shot at him in the dark with it listening, and it was afraid.';
  if (v.end === 'late') return 'He had his egg, and it was warm. But the village was already burning, and it could hear.';
  if (v.end === 'killed') return 'The dragon is dead. Under the Goose\'s floorboards, under the cheering, something small was crying.';
  if (L.n === 1) return 'He asked you one thing, and you did not know what he meant.';
  if (L.shots.length && L.shots.some(s => !s.straight)) return 'One bolt flew, and it was bent. Hodge made it by himself, with nobody to hold the iron.';
  if (L.shots.length === 1) return 'One bolt flew, and it was straight. There was no second bolt.';
  if (L.aimedByYou) return 'You aimed Auntie yourself. The statue will never be the same.';
  if (L.haul >= 1 && L.jobs.pike.aim && L.pikeLeft) return 'Auntie was ready. Captain Pike was not at her: she had gone to look for Midge.';
  if (L.haul >= 1 && !(L.bolts.straight + L.bolts.bent)) return 'Auntie stood on the green with nothing to throw.';
  if (L.haul >= 1 && !L.jobs.pike.aim) return 'Auntie was loaded, and nobody who could aim her had been asked.';
  if (L.plan === 'water') { const w = L.burned.map(b => ({ goose: 'The Goose', smithy: 'The smithy', watch: 'The watch house' }[b])).join(' and '); return `${w} burned: not wet enough. Every house needs about a dozen buckets, and there are three houses.`; }
  if (L.plan === 'hatch' && L.egg.where !== 'forge') return 'The forge was white all evening, and the egg was not in it.';
  if (L.haul > 0 && L.haul < 1) return `Auntie got ${Math.round(L.haul * 100)}% of the way to the green.`;
  if (L.lastAnswer === 'threat') return 'You threatened something three hundred years old, with nothing in your hands.';
  if (L.belief.pike >= 2) return 'She believed you. There was no plan for her to believe in.';
  if (Object.values(L.told).some(t => Object.keys(t).length)) return 'One right guess is luck. They were not sure of you yet.';
  return 'Nobody knew he was coming but you, and nobody had anything to tell him.';
}
// the one thing worth trying next: always something the player has not done
const lead0 = (K, L, v = {}) => {
  const f = K.facts, ends = K.reckonings.map(r => r.end);
  if (K.n === 1) return 'You know what happens this evening before it does. Nobody else can say that. Captain Pike keeps a log.';
  if (knowsHatch(K)) {
    const asked = Object.keys(L.asked || {}).filter(i => /hatch|forge|bellows|coal/.test(L.asked[i]) && !L.crew[i]), N = { pike: 'Captain Pike', hodge: 'Hodge', rusk: 'Rusk', midge: 'Midge', farthing: 'Mr. Farthing' };
    if (L.plan === 'hatch' && !L.given?.forge && L.egg.where !== 'forge') return L.crew.hodge ? 'The fire was lit, and the egg was not in it. It is nailed up in that crate, and the tongs are on Hodge\'s bench.' : 'The plan was right. Hodge is the one who can light it, and Hodge had a reason not to. Ask him when he is alone.';
    if (L.plan !== 'hatch' && asked.length) return `You asked ${asked.map(i => N[i]).join(' and ')}, and it was the right thing to ask. ${asked.includes('hodge') && !L.key.hodge ? 'A no from Hodge is about his hands, not about the egg. Let him touch it, or be kind about them, alone.' : 'At eight they are all in one room. One of them standing up moves the others.'}`;
    if (L.plan === 'hatch') return L.forge.lostCoal > 12 ? 'A white fire eats charcoal faster than you would think.' : !L.jobs.pike.gate ? 'It can hear. What was the loudest thing in the village tonight?' : L.egg.warm > .3 ? (L.given?.warm || L.egg.warm) > .75 ? ((L.forge.lostAir || 0) > 12 ? 'It was so close. Somebody on the bellows the whole evening would do it: Rusk, and you beside him.' : 'It was so close. Half an hour sooner would do it. Pike can call supper early, if she believes you.') : 'Two on the bellows make it white. One only makes it orange.' : 'It was not in the fire for long.';
    return K.facts.hands ? 'You know what it needs. You cannot do it on your own, and nobody has been asked.' : 'A smith\'s fire, the book says. There is a smith. Why is his forge always cold?';
  }
  if (f.egg && f.searching) return ends.includes('asleep') ? 'What fire is hotter than a kitchen\'s?' : f.coldGift || f.warm ? '"It is cold," he said. It need not be.' : 'You know what he is looking for, and you know where it is.';
  if (f.kill && !f.egg) return 'Something cried when he died. Ask Midge what she heard, and where Farthing put your crate.';
  if (v.end === 'stood') return 'Nothing burned, and it made no difference. What is he looking for? It is on your hands, he says. What did you carry here?';
  if (!Object.keys(K.secrets).length && !Object.keys(K.awake).length && L.belief.pike < 2) return 'One right guess is luck. Two is something else. And at eight they are all in one room.';
  if (L.plan === 'fight' && !L.jobs.hodge.bolt) return f.hands ? 'Auntie needs a bolt. Talk to Hodge about his hands, with nobody else near.' : 'Auntie needs a bolt, and Hodge hides his hands. Midge sees things: ask her about him.';
  if (!f.egg) return 'Farthing paid you too much for cheese. Midge sees where he puts things. There are tongs on Hodge\'s bench.';
  return 'There is a book on the shelf in the Goose. Somebody wrote all this down once.';
};
// (K is already the next evening's: what was learnt at midnight may be spoken of)
export const lead = (K, L, v = {}) => { const t = lead0(K, L, v); return plain(K, unknown(K, t) ? 'What was in that crate? Midge sees where Farthing puts things. There are tongs on Hodge\'s bench.' : t); };
// the next thing, in one line under the clock: never the whole answer, always something to do now
// nobody came: there is still an evening, and one thing in it worth doing
function alone(K, L, carry, is) {
  const hid = HIDES[hideFor(L.n)];
  const F = K.facts; if (carry) return F.forge ? is('It is cold. The fire in the Goose will only keep it, but that is something', PLACES.hearth) : is('It is cold, and there is a fire in the Goose', PLACES.hearth); if (L.egg.where === 'hearth') return L.egg.warm < WARM ? is('Let it get warm. (Hold T: time passes)') : F.forge ? is('It is keeping. It will not wake there. He will be here at midnight') : K.pages < 9 ? is('It is warm. There is a book on the shelf in the Goose', PLACES.shelf) : is('It is warm. He will be here at midnight');
  if (L.egg.where === 'open') return is('Pick it up', L.eggAt); if (!L.tongs) return is(F.egg ? (L.plan ? '' : 'On your own tonight. ') + 'The egg is nailed up in that crate. There are tongs on Hodge\'s bench' : 'On your own tonight. What was in that crate? There are tongs on Hodge\'s bench', PLACES.tongs);
  if (L.crate === 'player') return is('Put the crate down and prise it open (E)'); return L.whereKnown ? is(`The crate is ${/^behind/.test(hid.where) ? '' : 'in '}${hid.where}`, hid) : is('Midge sees where people put things. Ask her about the crate', 'midge');
}
// -> { text, at } : at is a person's id or a place ({ x, z }), marked in the world
function step(K, L, { carry = false, talked = true } = {}) {
  const m = L.min, told = Object.values(L.told).some(t => Object.keys(t).some(p => !L.done[p])), sure = ['pike', 'hodge', 'rusk'].filter(i => L.belief[i] >= 2).length, F = L.forge, is = (text, at = null) => ({ text, at });
  if (L.phase !== 'evening') return is('');
  if (L.egg.where === 'farthing') return is('Stop Mr. Farthing', 'farthing');
  if (L.egg.where === 'midge' && m > 21 * 60 + 5) return L.waiting ? is('Midge has the egg. Wait with her (hold T), and he will come') : L.foundMidge ? is('Midge has the egg. Ask her for it, or wait with her', { x: 1, z: 12 }) : is('There is a lantern on the south road', { x: 1, z: 12 });
  if (L.key.hodge && !L.plan && knowsHatch(K) && !L.hodgeShut) return is('Hodge will light his forge, if you ask him', 'hodge');
  if (m < SUPPER - 2 && !L.plan && !early(L, m, 2)) {
    const e = EVENTS.find(e => !L.done[e.id] && e.at < SUPPER && K.preds[e.id]);
    const more = !K.secrets.pike && L.belief.pike < 2 && told && EVENTS.find(x => !L.done[x.id] && x.at < SUPPER && K.preds[x.id] && !L.told.pike?.[x.id]); if (more) return is(`One guess is luck. Tell Captain Pike what happens at ${fmt(more.at)}, too`, 'pike');
    if (sure || told) {                                                                // she is seeing to it: time to find things out
      if (K.facts.kill && !K.facts.egg) return is('Midge heard what cried when he died. Ask her', 'midge');
      if (K.facts.egg && !K.facts.forge && L.pagesLeft) return is('What does an egg like that need? There is an old book on the shelf in the Goose', PLACES.shelf);
      if (knowsHatch(K) && K.facts.hands && !L.key.hodge && !L.hodgeShut) return is('Talk to Hodge about his hands, with nobody else near', 'hodge');
    }
    if (told && e) return is(`Be there at ${fmt(e.at)}, and see their faces. (Hold T: time passes)`, e.loc);
    if (K.secrets.pike && L.belief.pike < 2) return is('Captain Pike told you what to say to her', 'pike');
    if (sure < 1 && e) return is(`Tell Captain Pike what happens at ${fmt(e.at)}, before it does`, 'pike');
    if ((knowsHatch(K) || K.lastPlan === 'fight' && K.facts.hands && !K.killed) && !L.key.hodge && !L.hodgeShut) return K.facts.hands ? is('Talk to Hodge, with nobody else near', 'hodge') : is('Why is Hodge\'s forge cold? Ask Midge', 'midge');
    return is('Supper is at 20:00, in the Goose. Everyone will be there', { x: 12, z: 3 });
  }
  if (L.cow) return is('Bishop the cow is in the way', 'bishop');
  if (!L.plan) return m < SUPPER_ENDS && !L.spoke ? is('Stand up in the Goose, and say what you want to do', { x: 12, z: 3 }) : alone(K, L, carry, is);
  if (L.ruskHid) return is('Rusk is afraid of the dark. Keep him company', 'rusk'); if (L.pikeLooks) return is('Captain Pike cannot find Midge. Tell her where she is', 'pike');
  if (L.plan === 'fight') return L.sheets ? is('Take the washing off Auntie', PLACES.auntieStart) : L.stuck ? is("Auntie's wheel is stuck: give her a shove", 'auntie') : L.haul < 1 ? is('Stand by Auntie, and pull', 'auntie') : L.bolts.straight + L.bolts.bent < 2 && L.jobs.hodge.bolt ? (L.boltHelped ? is('Hodge is making a bolt. Stay by him', PLACES.smithy) : K.facts.hands ? is('Hodge\'s bolt will be bent, unless somebody is kind about his hands', 'hodge') : is('Hodge\'s bolt will be bent. Midge knows why: ask her', 'midge')) : !(L.bolts.straight + L.bolts.bent) && !L.jobs.hodge.bolt ? (L.hodgeShut ? is('Hodge has shut up like a box: somebody heard. No bolt tonight. Let it get late (hold T)') : K.facts.hands ? is('Auntie has no bolt. Talk to Hodge, with nobody else near', 'hodge') : is('Auntie has no bolt, and Hodge hides his hands. Midge sees things: ask her', 'midge')) : is('Ready. Let it get late (hold T)');
  if (L.plan === 'keep') return alone(K, L, carry, is);
  if (L.plan === 'water') { const d = driest(L); return d ? is(`${L.bucket ? 'Throw it on' : 'Carry water to'} ${BUILDINGS[d].name}: ${Math.round(Math.min(1, L.wet[d] / SOAKED) * 100)}% soaked`, L.bucket ? THROW_AT[d] : { x: -5, z: 6 }) : is('Every house is soaked'); }
  if (!L.crew.hodge) return L.hodgeShut ? is('Hodge will not light it tonight: you spoke of his hands in front of somebody. Tomorrow, alone. (hold T)') : K.facts.hands && !L.key.hodge ? is('Nobody can light that forge but Hodge. Talk to Hodge about his hands, with nobody else near', 'hodge') : is('Nobody can light that forge but Hodge', 'hodge');
  if (L.egg.where !== 'forge') return carry ? is("Lay the egg in Hodge's forge", PLACES.forge) : L.egg.where === 'hearth' ? is("Bring the egg to Hodge's forge", PLACES.hearth) : L.crate === 'player' || L.egg.where === 'open' ? (L.tongs || L.egg.where === 'open' ? (L.crate === 'player' ? is('Put the crate down and prise it open (E)') : is('Open the crate, and bring the egg to the forge', L.eggAt || null)) : is('Take the tongs from Hodge\'s bench', PLACES.tongs)) : !L.tongs ? is('Take the tongs from Hodge\'s bench', PLACES.tongs) : alone(K, { ...L, whereKnown: true }, carry, is);
  if (L.sack) return is('Empty the sack into the forge', PLACES.forge); if (F.coal < .7) return is(F.coal < .12 ? 'The charcoal is gone. The heap is by the bell tower' : 'The charcoal is running out: the heap is by the bell tower', PLACES.coal); if (F.heat < WHITE) return is(L.pumpers >= 1 && F.heat >= .4 ? `The fire is ${fireColour(F.heat)}. Two on the bellows make it white` : `The fire is only ${fireColour(F.heat)}: pump the bellows`, PLACES.bellows);
  if (L.egg.warm >= .97) return is('It is ready. Be here when he comes', PLACES.forge);
  return is(`White hot. The egg is ${Math.round(Math.min(1, L.egg.warm) * 100)}% ready`, PLACES.bellows);
}
// What nobody has been told yet is not said by the screen either: goals, choices, the slate and the hints are all read through
// this (QA 2026-12-19: "What does an egg like that need?" before anybody had seen one). -> the fact that is missing, or null
// A guess of the player's is not knowledge, and a name nobody has said is nobody's: what people said and what was shown is
// listened to (listen), and a word that may give something away stands on the screen only once it has been heard there.
const HEARD = { hatch: /\bhatch\w*/i, cold: /\b(?:egg|it|it's|that's)(?: is| was|'s)? (?:\w+ )?(?:cold|freezing|shivering|lukewarm)\b|\bstops? shivering\b|\bkeep (?:it|an egg|the egg|that) warm\b/i, watch: /\bwatch house\b/i, pike: /\bpike\b/i, hodge: /\bhodge\b/i, rusk: /\brusk\b/i, farthing: /\bfarthing\b/i, midge: /\bmidge\b/i };
export function listen(K, text) { const h = K.heard ||= {}, t = String(text || ''); let any = false; for (const k in HEARD) if (!h[k] && HEARD[k].test(t) && (k !== 'cold' || K.facts.egg || K.facts.crateOdd || /^[^a-z]+$/.test(t))) any = h[k] = true; return any; }
// somebody whose name you have not heard is called what he looks like
const LOOKS = { pike: [/\b(?:Captain )?Pike\b/g, 'the captain of the watch'], hodge: [/\bHodge\b/g, 'the smith'], rusk: [/\bRusk\b/g, 'the innkeeper'], farthing: [/\b(?:Mr\. )?Farthing\b/g, 'the man in the clean gloves'], midge: [/\bMidge\b/g, 'the girl who hides under tables'] };
export function plain(K, text) { let t = String(text || ''); for (const k in LOOKS) if (!K.heard?.[k]) t = t.replace(LOOKS[k][0], (m, at) => { const s = LOOKS[k][1]; return !at || /[.!?:"] ?"?$/.test(t.slice(0, at)) ? s[0].toUpperCase() + s.slice(1) : s; }); return t; }
const KNOW = { hatch: K => K.heard?.hatch, warm: K => K.facts.warm || K.facts.coldGift || K.heard?.cold, watch: K => K.heard?.watch, cheese: K => K.facts.crateOdd || K.facts.egg };
const SECRETS = [['hatch', /\bhatch\w*|\blittle one\b/i], ['warm', /\bkeep (?:the egg|it) (?:warm|by)\b|\bback warm\b|\b(?:get|let) it (?:get )?warm\b|\bit is (?:cold|warm|keeping)\b/i], ['watch', /\bwatch house\b.*\bcount|\bcount\w* heads\b/i], ['cheese', /\bnot cheese\b/i], ['egg', /\beggs?\b/i], ['hands', /\b(?:about|know about) (?:his|your) hands\b|\bhands shake\b/i], ['slate', /\bauntie\b/i], ['forge', /\bwhite[- ]hot\b|\bhotter than a kitchen|\bwill not wake there\b/i], ['name', /\bmarigold\b/i, 'grace'], ['kill', /\bwhen he died\b/i], ['where', /\b(?:back room of the Goose|farthing's tent|behind the bell tower|behind the smithy)\b/i, 'egg']];
export const unknown = (K, text, L = null) => SECRETS.find(([f, re, or]) => re.test(String(text || '')) && !(KNOW[f] ? KNOW[f](K) : K.facts[f]) && !(or && K.facts[or]) && !(f === 'where' && L?.whereKnown) && !(f === 'kill' && K.killed))?.[0] || null;
export const planName = (K, plan) => !unknown(K, PLANS[plan].name) ? PLANS[plan].name : (plan === 'hatch' && K.facts.forge && K.facts.egg ? 'The egg in a white fire' : plan === 'keep' && K.facts.egg ? 'Give the egg back' : { hatch: 'Light the forge', keep: 'Give him what is his' }[plan] || PLANS[plan].name);
export const planDoes = (K, plan) => !unknown(K, PLANS[plan].does) ? PLANS[plan].does : { hatch: 'Keep Hodge\'s forge burning until midnight.', keep: 'No bell and no sword. He is given what he came for.', fight: 'Forge a bolt, and shoot him.' }[plan] || '';
export const next = (K, L, o = {}) => { const r = next0(K, L, o); return { ...r, text: plain(K, r.text) }; };
const next0 = (K, L, o = {}) => { const r = step(K, L, o); return !unknown(K, r.text, L) ? r : L.tongs || L.whereKnown ? alone(K, L, o.carry, (text, at = null) => ({ text: unknown(K, text, L) ? 'What was in that crate? Open it and see' : text, at })) : { text: 'What was in that crate? Midge sees where people put things', at: 'midge' }; };
export const goalText = K => !K.facts.saved ? 'Stop the village burning at midnight.' : K.facts.egg ? 'Get to Friday: everybody, and the egg.' : 'The houses can be saved. Now get to Friday.';
export const inArena = p => { const c = clampA(p); return [c.x, c.z]; };
// stars in what a model writes: a stage direction goes ("*sighs*"), a stressed word stays ("I'm a *goblin*."). The rule of keeper-words.js
export function unstage(text) {
  return String(text ?? '').replace(/(\*+)([^*]+)\*+/g, (m, s, w, at, all) => { const before = all.slice(0, at).trimEnd(), after = all.slice(at + m.length).trimStart(), alone = (!before || /[.!?…"”:]$/.test(before)) && (!after || /^["“A-Z—.…'’]/.test(after)), act = /^[a-z]/.test(w) && (/\s/.test(w.trim()) || /(?:s|ing)\W*$/.test(w)) || /^(?:[A-Z][a-z]+ )?(?:he|she|they|[a-z]+s) /i.test(w) && w.trim().split(/\s+/).length > 2; return alone && act ? ' ' : w; }).replace(/\*/g, '');
}
