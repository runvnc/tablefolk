// keeper-torture.js: the torture chamber's rules with no game in them (keeper.js wires them in; tools/keeper-torture-test.mjs
// runs them in Node). A comic chamber, PG-13: the devices are slapstick (the Tickle Desk, the Feather Wheel,
// the Bard), nobody bleeds, and what matters is what a prisoner says.
//
//   tacticOf(words)                       -> 'threaten' | 'bribe' | 'flatter' | 'reason' | 'mock' | 'kind' | 'ask' | null
//   makeSubject({ kind, id, hero, rand })   a hero or a creature put to the question: resistance, a weakness, a faith, a secret
//   session(subject, { device, words, rand })  -> { tactic, drop, hurt, broke, converted, died, mood, note }
//     one turn in the chamber: the device wears the subject down; the keeper's words (if any) help or hurt by tactic
//   secretsFor({ day, raidAt, gem, lordWeak }) -> the facts a hero may know, chosen by code (the model only tells them)
export const DEVICES = {
  shelf: { label: 'the shelf', wear: 7, hurt: 0, doing: 'waiting to be collected', line: 'sits on a damp shelf, labelled' },
  rack: { label: 'the Tickle Desk', wear: 9, hurt: 1, doing: 'being tickled', line: 'is sat at the Tickle Desk and tickled with goose feathers' },
  wheel: { label: 'the Feather Wheel', wear: 7, hurt: 0, doing: 'going round and round', line: 'spins on the Feather Wheel until the room swims' },
  bard: { label: 'the Bard', wear: 12, hurt: 0, doing: 'listening to the lute', line: 'must listen to a kobold play the lute and sing its own ballads' },
};
export const TACTICS = {
  threaten: /\b(or (else|i('?ll| will))|i('?ll| will) (make|have|feed|throw|drop|let)|you('?ll| will) (regret|suffer|wish)|threat\w*|more of (that|this)|again\b|the (rack|desk|feathers?|wheel|bard|lute|porridge)|another (song|verse|turn|spin)|talk or|last chance)\b/i,
  bribe: /\b(gold|coins?|pay(ment)?|reward|riches|treasure|bribe|offer|i('?ll| will) give|freedom|let you go|go free|spare you)\b/i,
  flatter: /\b(brave|bravest|noble|clever|smart|impressive|admire|respect|honou?rable|strong|famous|legend\w*|hero of)\b/i,
  reason: /\b(why|think about|nobody will|no one will|they left you|abandoned|for nothing|pointless|your lord|your (school|head ?master)|the inspector|sir pleasance|he would|merrimoor (forgot|left|sent)|be sensible|reasonable)\b/i,
  mock: /\b(pathetic|weak|coward|cry|crying|baby|whimper|laughable|ridiculous|loser|moustache|pitiful|useless)\b/i,
  kind: /\b(sorry|please|rest|water|food|blanket|kindly|friend|trust me|i understand|it'?s all right|calm)\b/i,
};
const ORDER = ['threaten', 'bribe', 'reason', 'mock', 'flatter', 'kind'];
// an offer said outright is a bribe, whatever else is in the sentence and whatever is offered ("tell me where Sir Pleasance
// is and you can have a pie"; QA 2026-12-19: a pie was nothing at all)
const OFFER = /\b(you (can|could|may|shall|will|'?ll) (have|get|keep|eat)|(it|that)'?s (all )?yours|(is|are) (all )?yours|in (exchange|return)|i('?ll| will| can) (give|get|bring|buy|pay) you)\b(?! (a (good )?(slap|kick|beating|hiding|taste|reason)|nothing|no |what you deserve|worse|more of))/i;
export function tacticOf(words) {
  const t = String(words || ''); if (!t.trim()) return null;
  if (/\b(give|have|get) (you )?(a (good )?(slap|kick|beating|hiding)|what you deserve|worse)\b/i.test(t)) return 'threaten';
  if (OFFER.test(t) && !/^\W*(or else|talk or)\b/i.test(t)) return 'bribe';
  const hits = ORDER.map(k => { const m = t.match(TACTICS[k]); return m ? { k, i: m.index } : null; }).filter(Boolean);
  if (hits.length) return hits.sort((a, b) => a.i - b.i)[0].k;
  return /\?\s*$|\b(where|when|who|what|how many|tell me)\b/i.test(t) ? 'ask' : null;
}
// heroes: each has a weakness (a tactic that works far better), a dislike (one that steels them), and faith (how
// hard they are to win over); creatures of your own only suffer and complain
const HERO_TYPES = {
  knight: { resist: 70, weak: ['reason', 'flatter'], dislike: 'mock', faith: 80, fear: 'disgrace' },
  adventurer: { resist: 50, weak: ['bribe'], dislike: 'flatter', faith: 35, fear: 'dying poor' },
  mage: { resist: 55, weak: ['mock', 'reason'], dislike: 'threaten', faith: 50, fear: 'looking foolish' },
};
const pickOf = (a, rand) => a[Math.floor(rand() * a.length)];
export function makeSubject({ kind = 'adventurer', id = 'hero', hero = true, rand = Math.random, secret = null } = {}) {
  const T = HERO_TYPES[kind] || HERO_TYPES.adventurer;
  return hero
    ? { id, kind, hero: true, resist: T.resist + Math.round(rand() * 20 - 10), weak: pickOf(T.weak, rand), dislike: T.dislike, faith: T.faith, fear: T.fear, secret, broke: false, converted: false, sessions: 0 }
    : { id, kind, hero: false, resist: 999, sessions: 0 };
}
// one turn: the device wears them down; words by tactic: the weakness x3, the dislike steels them, asking only asks
// scale: a turn the keeper's words start counts for less than the device's own (talk is quick; the rack is slow)
export function session(s, { device = 'rack', words = '', rand = Math.random, scale = 1 } = {}) {
  const D = DEVICES[device] || DEVICES.rack, tactic = tacticOf(words);
  s.sessions++;
  let drop = D.wear * (0.7 + rand() * 0.6) * scale, mood = 'defiant';
  if (s.hero && tactic) {
    if (tactic === s.weak) { drop *= 3; mood = 'shaken'; }
    else if (tactic === s.dislike) { drop = -6; mood = 'stubborn'; }
    else if (tactic === 'ask') drop *= 1;
    else if (tactic === 'kind') { drop *= s.resist < 30 ? 2.2 : 0.5; mood = s.resist < 30 ? 'tempted' : 'suspicious'; }
    else drop *= 1.4;
  }
  const out = { tactic, drop: Math.round(drop), hurt: D.hurt, broke: false, converted: false, mood, device: D.label, line: D.line };
  if (!s.hero) return out;
  s.resist = Math.max(0, s.resist - out.drop);
  if (s.resist <= 25 && mood !== 'stubborn') out.mood = 'wavering';
  if (!s.broke && s.resist <= 15) { s.broke = true; out.broke = true; out.mood = 'broken'; }
  // won over: broken, then worn to nothing, if their faith is weak enough (or bribed/kindness at the end)
  else if (s.broke && !s.converted && s.resist <= 0 && (s.faith < 60 || tactic === 'bribe' || tactic === 'kind')) { s.converted = true; out.converted = true; out.mood = 'converted'; }
  return out;
}
// what a hero may know: code picks the facts (and applies them); the model only says them in the hero's words
export function secretsFor({ raidHour = null, raidCount = 0, gem = null, lordWeak = 'lightning', lordName = 'the Lord' } = {}) {
  const out = [];
  if (gem) out.push({ id: 'gem', fact: `a seam of gems lies hidden in the rock near ${gem.where}`, effect: { reveal: gem } });
  if (raidHour != null) out.push({ id: 'raid', fact: `${raidCount || 'more'} heroes will come at ${raidHour}:00 by way of the portal tunnel`, effect: { warn: { hour: raidHour, count: raidCount } } });
  out.push({ id: 'lord', fact: `${lordName} cannot abide ${lordWeak === 'lightning' ? 'lightning: his armour draws it' : lordWeak}`, effect: { weak: lordWeak } });
  return out;
}
// the words a model must not use in the chamber (PG-13): a check on its lines, and the fallback if it slips
export const TOO_DARK = /\b(blood\w*|bleed\w*|gore|guts|entrails|flay\w*|skin(ned|ning)|dismember\w*|mutilat\w*|sever\w*|organs?|bones? (crack|snap|break)|broken bones|rape|sexual|naked|nude|kill myself|suicid\w*)\b/i;
