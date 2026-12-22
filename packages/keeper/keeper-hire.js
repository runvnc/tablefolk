// keeper-hire.js: job notices and interviews, the rules with no game in them (keeper-jobs.js puts them in the game;
// tools/keeper-hire-test.mjs runs them in Node). A notice in the player's words decides who reads it and what they expect:
//   readNotice(text) -> { text, kinds: [ids], wage, promises: [ids], drawn: 'what it asked for' }
//   whoComes(notice, { drawn, count, rand }) -> kind | null      (drawn: the kind a room would draw; count(kind): on the staff)
//   makeApplicant(kind, notice, { rand }) -> { kind, ask, floor, patience, trait, wish, promised: [ids], asked: {} }
//   haggle(applicant, words) -> { act: 'hired' | 'counter' | 'answer' | 'promise' | 'unpromise' | 'walk' | 'away', ask, why }
// A model only words what an applicant says; every number and every yes or no is decided here.
import { KINDS } from './keeper-core.js';
import { ROOM_LABEL } from './keeper-words.js';

// what a notice or an interviewer can promise. The words; what it says on the card; how it is kept (keeper-jobs.js checks)
export const PROMISES = {
  food:    { label: 'good food', re: /\b(pies?|food|meals?|lunch(es)?|dinners?|breakfasts?|feasts?|eat|fed|canteen|snacks?|cheeses?|soups?|bread|sausages?|stews?|beer|ale|grub|bacon|biscuits?|cookies?|sweets|chocolate|jam|porridge|buns?|tea|coffee|curry|pizza|sandwich(es)?|toast|fruit|cakes?|puddings?|stew|chickens?)\b/i },
  bed:     { label: 'a bed of their own', re: /\b(beds?|bunks?|dormitor(y|ies)|dorms?|lodgings?|a room|rooms? (and|&) board|accommodation|sleep|naps?|pillows?)\b/i },
  kind:    { label: 'no cold water', re: /\b((no|never|without|not be|don'?t|won'?t|nobody( gets| is)?) (any )?(more )?(slap\w*|soak\w*|hit\w*|beat\w*|violence|bucket\w*|cold water|wet)|slap[- ]free|kind(ly)? (boss|master|management)|gentle|nice boss|friendly (boss|management|atmosphere)|respect(ful)?)\b/i },
  bonus:   { label: 'wages on time', re: /\b(on time|punctual\w*|always paid|paid (promptly|every|on)|regular (pay|wages)|reliable (pay|wages)|never late)\b/i },
  gym:     { label: 'a gym', room: 'training', re: /\b(gym\w*|training|dojo|punch ?bags?)\b/i },
  library: { label: 'a library', room: 'library', re: /\b(librar(y|ies)|books?|research|study|studies)\b/i },
  workshop:{ label: 'a workshop', room: 'workshop', re: /\b(workshops?|tools|forge|smithy|anvils?)\b/i },
  safe:    { label: 'no heroes', re: /\b(safe(ty)?|peaceful|quiet|no (heroes|fighting|danger|raids?)|danger[- ]free|risk[- ]free|never (attacked|raided))\b/i },
};
const KIND_WORDS = {
  goblin: /\b(goblins?|cheap|anyone|anybody|cheerful|small|no experience|unskilled|beginners?|trainees?|interns?)\b/i,
  orc: /\b(orcs?|warriors?|fighters?|strong|big|brave|muscles?|guards?|soldiers?|bouncers?|violen(t|ce)|brutes?|thugs?|smash\w*|fight(ing)?|tough)\b/i,
  warlock: /\b(warlocks?|wizards?|clever|smart|scholars?|magic(al)?|spells?|sorcer\w+|librarians?|researchers?|lightning|brains?|educated|cultists?)\b/i,
  dwarf: /\b(dwar(f|ves|fs)|smiths?|craft\w*|builders?|engineers?|traps?|hammers?|handy\w*|carpenters?|mechanics?|beards?)\b/i,
  gnoll: /\b(gnolls?|accountants?|treasur(y|er)|bookkeepers?|count(ing)?|cashiers?|bankers?|suspicious|watch(man|men)?|security)\b/i,
  spider: /\b(spiders?|jailers?|lost property|webs?|silent|creepy|legs|prison (guards?|wardens?)|wardens?|quiet types?)\b/i,
  mistress: /\b(matrons?|nurses?|vampires?|detention|discipline|strict|teachers?|porridge|questioning)\b/i,
};
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };
// the gold a sentence offers, or null ("6 gold", "I'll give you seven", "how about 5?"): not "2 goblins", "9 squares", "24 hours"
export function goldIn(text) {
  // ("I have 15 gold in total, so 5": what is in the purse is no offer, when another sum follows)
  const rest = String(text || '').replace(/\b(?:i|we)(?:'ve| have| has| only have| got| own)+(?: only| just| about| got)* [\w-]+ ?(?:gold|coins?|pieces)?(?: (?:in total|in all|left|altogether|to my name|in the (?:purse|treasury|furnace|box)))?[,.;:]?/i, ' '), many = /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i;
  const t = (many.test(rest) ? rest : String(text || '')).toLowerCase().replace(new RegExp(`\\b(${Object.keys(NUM).join('|')})\\b`, 'g'), m => NUM[m]);
  const m = t.match(/\b(\d{1,3})\s*(gold|coins?|g\b|gp|pieces?|a (pay ?)?day|per (pay ?)?day|wages?)/) || t.match(/\b(?:wages?|pay|salary|offer|give you|say|about|for|at|take|best is|make it|deal|so|then)\D{0,12}?\b(\d{1,3})\b(?!\s*(goblins?|orcs?|dwar|gnolls?|spiders?|warlocks?|squares?|hours?|days?|beds?|meals?|pies?|years?))/);
  if (m) return +m[1];
  const only = t.trim().split(/\s+/).length <= 5 && t.match(/^\D*\b(\d{1,3})\b(?!\s*(goblins?|orcs?|dwar|gnolls?|spiders?|warlocks?|squares?|hours?|days?|beds?|meals?|pies?|years?))\D*$/); return only ? +only[1] : null;
}
// ("or" in what they refuse is not here: "no food" promises nothing)
const promisesIn = t => { const u = String(t).replace(/\bno (food|meals?|beds?|pies?|canteen|gym|library|lunch(es)?)\b/gi, ' '); return Object.keys(PROMISES).filter(k => PROMISES[k].re.test(u)); };
// what an interviewer promises, sentence by sentence: a plain question promises nothing, nor does a story about oneself, nor
// the applicant's own name ("Why did you leave your last job, Grub?" was good food, promised; 2026-12-19)
const OFFER = /\b(?:i|we)(?:'ll| will| can| could| promise| offer| guarantee| have| throw in|'ve got| got)\b|\byou(?:'ll| will| get| can have|'d get| would get| may have)\b|\bthere(?:'s| is| are| will)\b|\b(?:how|what) about\b|\bwhat if\b|\bplus\b|\bcomes? with\b|\bincluded\b|\bfree\b/i;
const ASKS = /\?\s*$|^\W*(?:(?:and|so|but|ok|now|well|tell me|say),? )*(?:why|what|how|where|who|when|do|did|does|are|is|was|were|can you|could you|have you|had you|would you)\b/i, STORY = /\b(?:i|we) (?:had|ate|like|love|hate|was|were|am|used|once|never|heard|hear|saw|want|need)\b|\byou (?:look|smell|seem|sound|ate|eat|are|were|had)\b/i;
export function promised(words, name = '') {
  const t = String(words || '').replace(/[’‘]/g, "'").replace(name ? new RegExp(`\\b${String(name).replace(/[^a-z0-9]+/gi, '[ _]')}\\b`, 'gi') : /$^/, ' ');
  return [...new Set((t.match(/[^.!?;]+[.!?;]*/g) || []).filter(s => OFFER.test(s) || !ASKS.test(s) && !STORY.test(s)).flatMap(promisesIn))];
}
// "no promises", "I never promised you good food": taken back
const UNSAID = /\bno promises\b|\b(?:i|we) (?:(?:have|had) )?(?:never|not|didn'?t|did not|haven'?t|don'?t|do not|can'?t|cannot|won'?t) (?:actually |really |ever )*(?:promis\w*|said|say|offer\w*)\b|\b(?:i )?take (?:that|it|the promise|my promise) back\b|\b(?:that|it) (?:was|is|wasn'?t|isn'?t)(?: not)? (?:a|no) promise\b|\bnot promising\b|\bwithout (?:any )?promises\b|\bforget (?:about )?(?:the|that|what i said|my) (?:promis\w*|food|bed|gym|library|workshop)?/i;
export function readNotice(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  // ("no orcs", "orcs need not apply": not them)
  const barred = Object.keys(KIND_WORDS).filter(k => new RegExp(`\\b(no|not|except|never)\\s+(${KIND_WORDS[k].source.replace(/\\b/g, '')})\\b|\\b(${KIND_WORDS[k].source.replace(/\\b/g, '')}) (need not|should not|can'?t|cannot|may not)\\b`, 'i').test(t));
  const clean = t.replace(/\bno (experience|heroes|fighting|violence|danger|raids?|slap\w*)\b/gi, m => /experience/i.test(m) ? m : ' ');
  return { text: t, kinds: Object.keys(KIND_WORDS).filter(k => !barred.includes(k) && KIND_WORDS[k].test(clean)), barred, wage: goldIn(t), promises: promisesIn(t) };
}
// a model's reading of a notice code found nobody in ("someone to hit things"): only known kinds pass
export function checkReading(out) {
  let x = out; if (typeof out === 'string') { const m = out.match(/\{[\s\S]*\}/); try { x = JSON.parse(m?.[0] || 'null'); } catch { x = null; } }
  return [].concat(x?.kinds || []).map(k => String(k).toLowerCase().replace(/ warrior|dark /g, '').replace('matron', 'mistress')).filter(k => KIND_WORDS[k]).slice(0, 2);
}
const baseAsk = kind => Math.max(2, Math.round(KINDS[kind].wage * 1.35)), floorOf = kind => Math.max(1, Math.round(KINDS[kind].wage * .8));
export function whoComes(n, { drawn = null, count = () => 0, rand = Math.random } = {}) {
  const ok = k => count(k) < KINDS[k].limit && !n.barred?.includes(k) && (n.wage == null || n.wage >= floorOf(k));
  const asked = (n.kinds || []).filter(ok);
  if (asked.length && (!drawn || rand() < .85)) return asked[Math.floor(rand() * asked.length) % asked.length];
  if (drawn && ok(drawn)) return drawn;
  // good money or good promises bring anybody; a notice with nothing in it brings only whom a room draws
  if (n.kinds?.length || n.wage != null || n.promises?.length) return ok('goblin') ? 'goblin' : ok('spider') ? 'spider' : null;
  return null;
}

// what is true of an applicant and only comes out when asked (why did you leave your last place? any weaknesses?)
export const TRAITS = {
  veteran:  { label: 'experienced', boast: 'I have done this before', truth: 'six years with a dark lord, until he was defeated by a boy with a sling', level: 2, ask: 1.3 },
  sturdy:   { label: 'sturdy', boast: 'I never call in sick', truth: 'a wall fell on me once, and the wall complained', hp: 5, ask: 1.1 },
  loyal:    { label: 'loyal', boast: 'I stay where I am put', truth: 'my last boss has been dead for nine years and I only left on Tuesday', loyal: 25, ask: 1 },
  grumbler: { label: 'a grumbler', boast: 'I have strong opinions', truth: 'I was let go for writing complaints about the complaints box', happy: -15, ask: .85 },
  glutton:  { label: 'a big eater', boast: 'I have a healthy appetite', truth: 'I ate the last canteen. Not the food. The canteen', glutton: true, ask: .85 },
};
// more of the same for the next one with that trait: nobody tells the last applicant's joke (Grub and Gorza did, 2026-12-20)
const TRUTHS = {
  veteran: ['I held a bridge for eleven years. Nobody ever told me the war was over', 'I have served under four villains, and two of them were the same man in a hat'],
  sturdy: ['I was shot from a catapult at my last place. I walked back and asked for another go', 'they dropped a portcullis on me for a joke. They had to buy a new portcullis'],
  loyal: ['I was told to guard a door until relieved, and they had taken the house away', 'I still send my old boss a card every year, and he still sends it back'],
  grumbler: ['they asked me what I thought, and by Thursday I had finished telling them', 'I went on strike, alone, and it was the busiest week they ever had'],
  glutton: ['there was a wedding cake, and then there was a misunderstanding', 'they weighed me, then the larder, and did the sum'],
};
// what each kind likes to hear at an interview, and what puts it off
export const MANNERS = {
  goblin: { likes: 'flattery', hates: 'threat' }, orc: { likes: 'threat', hates: 'flattery' }, warlock: { likes: 'flattery', hates: 'threat' }, dwarf: { likes: 'polite', hates: 'flattery' },
  gnoll: { likes: 'polite', hates: 'threat' }, spider: { likes: 'polite', hates: 'threat' }, mistress: { likes: 'polite', hates: 'threat' },
};
const WISH = { goblin: 'food', orc: 'gym', warlock: 'library', dwarf: 'workshop', gnoll: 'bonus', spider: 'bed', mistress: 'kind' };
const FLATTER = /\b(clever|brilliant|handsome|beautiful|lovely|impress\w*|genius|talented|magnificent|wonderful|best .{0,20}(i have|i've|ever)|perfect|amazing|splendid|charming|great|smart|famous)\b/i;
const THREAT = /\b(or else|slap you|hit you|kill|throw you|feed you|regret|detention|take it or leave it|final offer|last offer|don'?t waste my time|obey|weakling|coward|prove it|dare)\b/i;
const POLITE = /\b(please|thank(s| you)|sir|madam|welcome|pleased|pleasure|good (day|morning|evening)|sorry|kindly|honou?red?)\b/i;
const HIRE = /\b(you'?re hired|you are hired|hired|deal(?!\s*\?)|agreed|it'?s a deal|you('ve| have) got the job|you start|start (today|now|tomorrow)|i accept|done|when can you start|welcome aboard)\b/i;
const AWAY = /\b(go away|not (hiring|interested|suitable)|no thank(s| you)|get (out|lost)|leave(?! it)|reject(ed)?|we'?ll (call|write)|goodbye|shoo)\b|^\s*next\b\W*$/i;
const ASKING = /\?|^\s*(why|what|how|where|who|when|do|did|are|can|have|tell me|describe|any)\b/i;

const BROKE = /\b(no (money|gold|coins?|cash|wages?|pay|budget|salary)|(can'?t|cannot|could not|couldn'?t|can not) (afford|pay)|(have|got|for) (nothing|none|zero)|(am|i'?m|we'?re|are|is) (broke|poor|skint|penniless)|for free|unpaid|without (pay|wages|gold|money)|zero gold|work for (food|cheese|soup|free|nothing|me for nothing)|volunteer\w*|(haven'?t|don'?t have|have not|do not have) (got )?(any|a) (money|gold|coins?|cash|penny))\b/i;
export function makeApplicant(kind, notice = {}, { rand = Math.random, told = null } = {}) {
  // (good money brings good staff, poor money the rest)
  const w = notice.wage, ids = w == null ? Object.keys(TRAITS) : w > baseAsk(kind) ? ['veteran', 'sturdy', 'loyal'] : w < KINDS[kind].wage ? ['grumbler', 'glutton', 'loyal'] : Object.keys(TRAITS), trait = ids[Math.floor(rand() * ids.length) % ids.length], T = TRAITS[trait];
  const floor = Math.max(1, Math.round(floorOf(kind) * T.ask)), base = Math.max(floor + 1, Math.round(baseAsk(kind) * T.ask));
  // what the notice offers is what they come for: more gold than usual is asked for in full
  // (each thing promised is worth a gold, what this kind wants most two)
  const worth = (notice.promises || []).reduce((s, p) => s + (p === WISH[kind] ? 2 : 1), 0), low = Math.max(1, floor - worth);
  const ask = notice.wage != null ? Math.max(floor, notice.wage) : Math.max(low + 1, base - worth);
  const all = [T.truth, ...TRUTHS[trait]], truth = all.find(t => !told?.has(t)) || all[Math.floor(rand() * all.length) % all.length]; told?.add(truth);
  return { kind, trait, truth, floor: low, ask, first: ask, patience: 3, wish: WISH[kind], promised: [...(notice.promises || [])], noticeWage: notice.wage ?? null, odd: notice.kinds?.length && !notice.kinds.includes(kind) ? KINDS[notice.kinds[0]].label : null, asked: {}, said: 0 };
}
// their own price said back to them ("9 gold for a spoon?? are you brave?", "9 gold is far too much"): no offer. It hired a gnoll at full
// price, and the interview was over (a first-time player, 2026-12-22)
const THEIRS = /\b(?:too (?:much|high|dear|expensive|steep)|robbery|a lot|outrageous|ridiculous|(?:are|r) you (?:mad|joking|serious)|seriously|really|for (?:a|an|one|that|what|who|you)\b)/i, MINE = /\b(?:(?:i|we)(?:'ll| will| can| could| would)?(?: only)? (?:offer|pay|give)|how about|what about|would you|will you|offer|deal|ok|okay|fine|yes|agreed|hired|take it|here(?:'s| is| are)|you (?:can|may) have|you get|it is|i accept)\b/i;
export const echoes = (a, words) => { const t = String(words || ''), S = t.split(/(?<=[.!?])\s+/).filter(s => goldIn(s) === a.ask); return S.length > 0 && S.every(s => !MINE.test(s) && (/\?/.test(s) || THEIRS.test(s))) && !HIRE.test(t); };
// the interviewer says something; the applicant is changed in place
// (given: the sum a stronger brain read in the words; null when it read none, undefined when nobody was asked)
export function haggle(a, words, given) {
  // no money at all, or work for nothing: an offer of 0, whatever it is wrapped in ("I have no money, but free cheese...
  // deal?" hired a goblin at its full price, 2026-12-19). What is promised with it counts first
  const t = String(words || '').trim(), broke = BROKE.test(t), n = (given === undefined ? echoes(a, t) ? null : goldIn(t) : given) ?? (broke ? 0 : null), why = [], M = MANNERS[a.kind] || {}; a.said++; let fresh = [];
  if (AWAY.test(t) && n == null && !ASKING.test(t) && !HIRE.test(t)) return { act: 'away', ask: a.ask, why: ['sent away'] };
  // manners, once each: the right tone takes a coin off, the wrong one costs patience
  const tone = THREAT.test(t) ? 'threat' : FLATTER.test(t) ? 'flattery' : POLITE.test(t) ? 'polite' : null;
  if (tone && !a.asked[tone]) { a.asked[tone] = 1; if (tone === M.likes) { a.ask = Math.max(a.floor, a.ask - 1); a.floor = Math.max(1, a.floor - 1); why.push('liked your tone'); } else if (tone === M.hates) { a.patience--; why.push('did not like your tone'); } }
  // a promise taken back, or one never made: it comes off, and the price it bought goes up again
  if (UNSAID.test(t.replace(/[’‘]/g, "'"))) {
    const some = promisesIn(t).filter(p => a.promised.includes(p)), off = some.length ? some : a.promised.slice();
    for (const p of off) { a.promised.splice(a.promised.indexOf(p), 1); const worth = p === a.wish ? 2 : 1; a.ask += worth; a.floor += worth; why.push(`no promise of ${PROMISES[p].label}`); }
    if (off.length && n == null) return { act: 'unpromise', ask: a.ask, off, why };
  } else
  // something new promised is worth gold, and will be remembered
  for (const p of fresh = promised(t, a.id).filter(p => !a.promised.includes(p))) { a.promised.push(p); const worth = p === a.wish ? 2 : 1; a.ask = Math.max(1, a.ask - worth); a.floor = Math.max(1, Math.min(a.ask, a.floor - worth)); why.push(`you promised ${PROMISES[p].label}`); }
  if (a.patience <= 0) return { act: 'walk', ask: a.ask, why };
  if (broke && n === 0) {
    // (promises, and a price already down to a coin: some will do it for the love of cheese)
    if (fresh.length && a.ask <= 1) { a.wage = 1; return { act: 'hired', ask: 1, why }; }
    if (!fresh.length) { a.patience--; why.push('cannot eat promises'); if (a.patience <= 0) return { act: 'walk', ask: a.ask, why }; }
    return { act: 'counter', ask: a.ask, offered: 0, broke: true, why };
  }
  if (n != null) {
    a.offers = (a.offers || 0) + 1;
    if (n >= a.ask) { a.wage = n; return { act: 'hired', ask: n, generous: n > a.ask + 1, why }; }
    if (n >= a.floor && (a.offers > 1 || n >= (a.floor + a.ask) / 2)) { a.wage = n; return { act: 'hired', ask: n, why }; }
    a.patience -= n < a.floor * .6 ? 2 : 1; if (n < a.floor * .6) why.push('insulted by the offer');
    if (a.patience <= 0) return { act: 'walk', ask: a.ask, why };
    a.ask = Math.max(a.floor, n + 1, Math.min(a.ask - 1, Math.ceil((a.ask + n) / 2)));
    return { act: 'counter', ask: a.ask, offered: n, why };
  }
  if (HIRE.test(t)) { a.wage = a.ask; return { act: 'hired', ask: a.ask, why }; }
  if (fresh.length) return { act: 'promise', ask: a.ask, why };
  // a question: what is true comes out (once asked about itself)
  if (ASKING.test(t)) {
    if (/\b(less|cheaper|lower|down|discount)\b/i.test(t)) { a.patience--; if (a.patience <= 0) return { act: 'walk', ask: a.ask, why }; a.ask = Math.max(a.floor, a.ask - 1); return { act: 'counter', ask: a.ask, why }; }
    if (/\b(want|need|like|expect|looking for|hope)\b/i.test(t) && !/\blike (this|that)\b/i.test(t)) { a.asked.wish = 1; return { act: 'answer', about: 'wish', ask: a.ask, why }; }
    a.asked.truth = 1; return { act: 'answer', about: 'truth', ask: a.ask, why };
  }
  return { act: 'answer', about: 'boast', ask: a.ask, why };
}

// the lines code says (no model, or its line got a number wrong)
const pick = (l, rand = Math.random) => l[Math.floor(rand() * l.length)];
export function lineFor(a, r, rand = Math.random) {
  const g = n => `${n} gold`, T = TRAITS[a.trait], list = a.promised.map(p => PROMISES[p].label), W = PROMISES[a.wish].label;
  switch (r.act) {
    case 'greet': return a.odd ? `It says ${a.odd}. I am not strictly ${/^[aeiou]/i.test(a.odd) ? 'an' : 'a'} ${a.odd}. But I am here, and the ${a.odd} is not. ${g(a.ask)}.` : list.length ? pick([`I came about the notice. It said ${list[0]}. I have it in writing. ${g(a.ask)} a pay day.`, `"${list[0].replace(/^\w/, c => c.toUpperCase())}", it says. I cut it out and kept it. ${T.boast}. ${g(a.ask)}.`], rand) : pick([`I came about the notice. ${T.boast}. I ask ${g(a.ask)} a pay day.`, `Is this the place with the job? ${g(a.ask)} a pay day, and ${T.boast.replace(/^I /, 'I ')}.`, `Good evening. The hole in the wall said to come in. ${T.boast}, and I cost ${g(a.ask)} a pay day.`, `You the boss? You look shorter on the notice. ${g(a.ask)} a pay day. ${T.boast}.`, `Do not get up. ${T.boast}. ${g(a.ask)} a pay day, and I start when the soup does.`].filter((l, i, all) => !a.not?.length || !a.not.some(w => l.startsWith(w)) || all.every(x => a.not.some(w => x.startsWith(w)))), rand);
    case 'hired': return r.generous ? `${g(r.ask)}? I would have taken less. I mean: yes.` : pick([`${g(r.ask)}. Done. Where do I put my bag?`, `${g(r.ask)} it is. My mother will not believe this.`], rand);
    case 'counter': return r.broke ? (list.length ? pick([`${list.at(-1).replace(/^\w/, c => c.toUpperCase())} is very nice. It is not money. ${g(a.ask)} as well.`, `I will take that, and ${g(a.ask)}. A goblin cannot live on kindness; I tried.`.replace('A goblin', 'One')], rand) : pick([`No money? Then I have no arms or legs either. ${g(a.ask)}.`], rand)) : r.why.includes('insulted by the offer') ? `${r.offered ? g(r.offered) : 'That'}? I have been robbed by kinder people. ${g(a.ask)}.` : pick([`Make it ${g(a.ask)} and I'll wipe my feet.`, `I have a family of nine and six are me. ${g(a.ask)}.`], rand);
    case 'promise': return `You promise? I shall remember that. Then I could do it for ${g(a.ask)}.`;
    case 'unpromise': return pick([`No ${PROMISES[r.off[0]].label}. I had told my mother. Then it is ${g(a.ask)}.`, `I see. I will cross it out. ${g(a.ask)}, and I am keeping the pencil.`], rand);
    case 'walk': return pick(['I have never been so insulted, and I have worked for my uncle. Good day.', 'No. There is a swamp hiring two caves over. Good day.'], rand);
    case 'away': return 'Fine. Keep the pen, I only stole it on the way in.';
    default: return r.about === 'wish' ? `What I really want is ${W}. Promise me that and we can talk about the ${g(a.ask)}.` : r.about === 'truth' ? `Since you ask: ${a.truth || T.truth}. Still ${g(a.ask)}.` : `${T.boast}. ${g(a.ask)} a pay day.`;
  }
}
// what the model is told to say; and a check that its line names no other sum and no other answer
export function briefFor(a, r) {
  const T = TRAITS[a.trait], list = a.promised.map(p => PROMISES[p].label).join(', ');
  const must = { greet: `You have just come in.${a.odd ? ` They asked for a ${a.odd} and you are plainly not one: brazen it out.` : ''} Say why you came (the notice${list ? `, which promised ${list}` : ''}), make one absurd boast, and ask for ${a.ask} gold a pay day.${a.not?.length ? ` Others came before you: do not begin with ${a.not.map(w => `"${w}"`).join(' or ')}.` : ''}`, hired: `You accept the job for ${r.ask} gold a pay day. Say yes, happily or grudgingly.`, counter: r.broke ? `They say they have no money${list ? ` but promise you ${list}` : ''}. That is not enough: you still want ${a.ask} gold a pay day. Say so, and say how you feel about what they offered instead.` : `You refuse that and ask for ${a.ask} gold a pay day instead. Haggle.`,
    promise: `They promised you something. Say you will hold them to it, and that you would now take ${a.ask} gold.`, unpromise: r.off ? `They say they do not promise you ${r.off.map(p => PROMISES[p].label).join(' or ')}. Be let down about it, and say you now want ${a.ask} gold a pay day.` : '', walk: 'You are insulted and walk out. Refuse the job and leave.', away: 'They turned you down. Say one wounded parting line.' }[r.act]
    || (r.about === 'wish' ? `They asked what you want. Say that above all you want ${PROMISES[a.wish].label}.` : r.about === 'truth' ? `Answer, letting slip this truth about you: ${a.truth || T.truth}.` : `Answer, and mention that ${T.boast.replace(/^I\b/, 'you')}. You still want ${a.ask} gold.`);
  return must;
}
export function lineOk(line, a, r) {
  const t = String(line || ''); if (t.length < 4 || t.length > 320) return false;
  const nums = (t.toLowerCase().replace(new RegExp(`\\b(${Object.keys(NUM).join('|')})\\b(?=\\s+(gold|coins?))`, 'g'), m => NUM[m]).match(/\b\d+(?=\s*(gold|coins?))/g) || []).map(Number), right = r.act === 'hired' ? r.ask : a.ask;
  if (nums.some(x => x !== right && x !== r.offered)) return false;
  if ((r.act === 'counter' || r.act === 'greet' || r.act === 'unpromise') && !nums.includes(right)) return false;
  return true;
}
// a hire's record beside the core's (R.get(id).job): the promises, to be kept or broken
//   due(job, facts) -> [{ p, kept }] newly settled. facts: { hours, food, bed, rooms: {kind: n}, slapped, missedPay, paid, raid }
export function settlePromises(job, f) {
  const out = [], done = (job.settled ||= {});
  for (const p of job.promised || []) {
    if (done[p]) continue;
    const room = PROMISES[p].room; let k = null;
    if (room) k = f.rooms[room] >= 9 ? true : f.hours >= 10 ? false : null;
    else if (p === 'food') k = f.hungry ? false : f.hours >= 8 ? f.food : null;
    else if (p === 'bed') k = f.sleepless ? false : f.hours >= 8 ? f.bed : null;
    else if (p === 'kind') k = f.slapped ? false : f.hours >= 12 ? true : null;
    else if (p === 'bonus') k = f.missedPay ? false : f.paid ? true : null;
    else if (p === 'safe') k = f.raid ? false : f.hours >= 12 ? true : null;
    if (k != null) { done[p] = k ? 'kept' : 'broken'; out.push({ p, kept: !!k, label: PROMISES[p].label }); }
  }
  return out;
}
// notices ready to pin up: each a real choice (cheap, strong, clever, comfortable)
export const READY = [
  { label: 'Cheap', text: 'WANTED: anyone. No experience needed. 3 gold.' },
  { label: 'Muscle', text: 'WANTED: big brave fighters. 11 gold and a gym.' },
  { label: 'Brains', text: 'WANTED: clever warlock who likes books. Library promised. 12 gold.' },
  { label: 'Comfort', text: 'WANTED: nice staff. Good pies, your own bed, nobody gets soaked.' },
];
export const DEFAULT_NOTICE = 'STAFF WANTED. Apply within. By order of the Headmaster.';
// what a notice will do, for the composer, in one line
export function preview(n) {
  const who = n.kinds.length ? n.kinds.map(k => KINDS[k].label).join(', ') : 'whoever your rooms attract';
  const low = n.wage != null ? n.kinds.filter(k => n.wage < floorOf(k)) : [];
  return `Reads it: ${who}. ${n.wage != null ? `Offers ${n.wage} gold` : 'No wage named: they will name theirs'}. ${n.promises.length ? `Promises ${n.promises.map(p => PROMISES[p].label).join(', ')}: they will hold you to it` : 'Promises nothing'}.${low.length ? ` Too little gold for ${low.map(k => `${/^[aeiou]/i.test(KINDS[k].label) ? 'an' : 'a'} ${KINDS[k].label}`).join(' or ')}.` : ''}`;
}
export const roomName = k => ROOM_LABEL[k] || k;
