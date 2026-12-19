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
  shelf: { x: 11, z: -1 }, backDoor: { x: 14, z: -4 }, smithy: { x: -12, z: 4 }, smithyBack: { x: -15, z: 3 }, tongs: { x: -13, z: 6 },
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
export const eventBy = id => EVENTS.find(e => e.id === id);

// Kept from one evening to the next (the notebook): nothing else is.
export const newKeep = () => ({ v: 1, n: 1, facts: {}, preds: {}, secrets: {}, awake: {}, reckonings: [], plan: {}, pages: 0, killed: 0, seen: {} });
// One evening: forgotten at midnight.
export const newLoop = (n, keep) => {
  const L = { n, min: START, phase: 'evening', done: {}, told: {}, belief: { pike: 0, hodge: 0, rusk: 0 }, key: {}, jobs: { pike: {}, hodge: {}, rusk: {}, midge: {} }, pikeKnows: false, lied: false,
    sheets: true, haul: 0, bolts: { straight: 0, bent: 0 }, boltWork: 0, crate: n === 1 ? 'none' : 'player', egg: { where: 'crate', warm: .12 }, tongs: false, plate: 0, supper: null, stops: [], pagesLeft: 3, learned: [], shots: [], burned: [], cause: '', farthing: {} };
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

// ---- who says yes to what. Returns { yes, why } : `why` picks the line (dragon-talk.js). Models never overrule it.
export function ask(L, id, job, { alone = true, keep = null } = {}) {
  const b = L.belief[id] ?? 3, awake = !!keep?.awake?.[id];
  if (id === 'midge') return job === 'count' || job === 'hands' ? { yes: true, why: job } : { yes: false, why: 'no' };
  if (id === 'pike') {
    if (b < 2) return { yes: false, why: b ? 'nearly' : 'lunatic' };
    if (L.lied) return { yes: false, why: 'lied' };
    return job === 'haul' || job === 'aim' ? { yes: true, why: job === 'aim' && !L.pikeKnows ? 'aimIf' : job } : { yes: false, why: 'no' };
  }
  if (id === 'hodge') {
    if (job === 'bolt') return L.key.hodge ? { yes: true, why: 'bolt' } : b >= 2 ? { yes: true, why: 'boltAlone' } : { yes: false, why: 'cant' };
    if (job === 'haul' || job === 'wind') return b >= 2 || L.key.hodge ? { yes: true, why: job } : { yes: false, why: b ? 'nearly' : 'lunatic' };
  }
  if (id === 'rusk') {
    if (b < 1 && !awake) return { yes: false, why: 'lunatic' };
    if (job === 'haul' || job === 'wind') return L.key.rusk || awake ? { yes: true, why: job } : { yes: false, why: 'alone' };
  }
  return { yes: false, why: 'no' };
}
// Hodge's key: you know about his hands, said with nobody listening
export const hands = (L, alone) => L.hodgeShut ? 'shut' : alone ? (L.key.hodge = true, 'open') : (L.hodgeShut = true, 'shut');

// ---- work
export const haulRate = n => n >= 3 ? 1 / 30 : n === 2 ? 1 / 60 : 0;      // of the way, a game minute
export const BOLT_MIN = 45;
export const boltRate = helped => 1 / (helped ? BOLT_MIN : BOLT_MIN * 1.6);
// the egg: warm by a good fire in two hours, cold in five shut in a crate; warm enough at .6
export const WARM = .6;
export const warmRate = where => where === 'hearth' ? 1 / 200 : where === 'player' ? -1 / 420 : where === 'crate' ? -1 / 260 : -1 / 300;
export const warmth = w => w >= WARM ? 'warm' : w >= .25 ? 'lukewarm' : 'cold';

// ---- Marigold. He walks where you stopped with the crate, then looks in where people are.
export const ARENA = { x0: -7, x1: 6, z0: -9, z1: 15 };
const clampA = (p) => ({ x: Math.max(ARENA.x0, Math.min(ARENA.x1, p.x)), z: Math.max(ARENA.z0, Math.min(ARENA.z1, p.z)) });
export function route(L) {
  if (L.egg.where === 'player') return [];                         // he can smell it: straight to it
  if (L.egg.where === 'hearth' || L.egg.where === 'given') return [{ kind: 'look', b: 'goose', egg: true }];
  const out = [];
  if (L.supper) out.push({ kind: 'supper', ...clampA(L.supper) });
  out.push({ kind: 'stop', ...clampA(L.stops.at(-1) || { x: -2, z: 6 }) }, { kind: 'look', b: 'goose' }, { kind: 'look', b: 'smithy' });
  return out;
}
export const PATIENCE = n => n === 1 ? 1 : 4;
// what the player says to "WHERE?": code reads it, whoever the player is talking to
export function answer(text, { name = false } = {}) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9?' ]+/g, ' ') + ' ';
  if (/\bmar[iy]gold\b/.test(t)) return 'name';
  if (/\b(farthing|merchant|thief|stole|took it|he has it|crate|back room|tent|bell tower|behind)\b/.test(t)) return 'tell';
  if (/\b(here|take it|this is yours|your egg|i have it|i've got it|your (child|baby|little one)|brought)\b/.test(t)) return 'here';
  if (/\b(please|sorry|mercy|spare|don'?t (burn|hurt|kill|eat))\b/.test(t)) return 'plea';
  if (/\b(kill|die|fight|leave or|get out|go away|beast|monster|stab)\b/.test(t)) return 'threat';
  if (/\?|\bwho\b|\bwhat\b|\bwhy\b/.test(t)) return 'question';
  return 'deny';
}
export const SOFTER = { name: 1, tell: 0, here: 0, threat: -2, question: 0, plea: 0, deny: -1 };

// ---- the verdict, from facts only
export function verdict(L) {
  if (L.given) {
    if (L.given.warm < WARM) return { end: 'cold', win: false };
    if (L.shots.length) return { end: 'weapon', win: false };
    if (L.burned.length) return { end: 'late', win: false };
    return { end: 'morning', win: true };
  }
  if (L.dead) return { end: 'killed', win: false };
  return { end: 'burned', win: false };
}
// one honest cause, the first that holds
export function cause(L, v) {
  if (v.end === 'cold') return 'You gave him what he came for. It was cold. He curled round it and waited for it to move, and it was still six o\'clock afterwards.';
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
  if (L.haul > 0 && L.haul < 1) return `Auntie got ${Math.round(L.haul * 100)}% of the way to the green.`;
  if (L.lastAnswer === 'threat') return 'You threatened something three hundred years old, with nothing in your hands.';
  if (L.belief.pike >= 2) return 'She believed you. There was no plan for her to believe in.';
  if (Object.values(L.told).some(t => Object.keys(t).length)) return 'One right guess is luck. They were not sure of you yet.';
  return 'Nobody knew he was coming but you, and nobody had anything to tell him.';
}
// the one thing worth trying next: always something the player has not done
export function lead(K, L) {
  const f = K.facts;
  if (K.n === 1) return 'You know what Rusk will drop, and when. Tell somebody before it happens.';
  if (f.egg && f.warm && f.searching) return 'Keep it at a good fire for two hours. Raise no weapon. And when he asks, answer him.';
  if (f.egg && f.searching && !f.warm) return f.coldGift ? 'It was cold. What does an egg want? Somebody here must have written it down: there is a book in the Goose.' : 'He is looking for that egg. You could simply give it to him.';
  if (f.kill && !f.egg) return 'Something cried when he died. Ask Midge what she heard, and where Farthing put your crate.';
  if (!Object.keys(K.secrets).length && !Object.keys(K.awake).length) return 'Tell Captain Pike two things before they happen. She keeps a log.';
  if (!f.egg) return 'Farthing paid you too much for cheese. Midge sees where he puts things. There are tongs on Hodge\'s bench.';
  if (K.pages < 9) return 'There is a book on the shelf in the Goose. You have not finished it.';
  return 'Everyone has one thing that moves them. Ask them about the others.';
}
export const inArena = p => { const c = clampA(p); return [c.x, c.z]; };
