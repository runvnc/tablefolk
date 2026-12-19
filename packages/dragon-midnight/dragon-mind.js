// dragon-mind.js -- what a typed sentence asks for, and what comes of it. No page, no model in here (Node tests: core-test.mjs,
// words-test.mjs). read() finds the request in the player's own words; respond() gives the job, or says truly why not and what
// would change it. A model is only asked to sort a sentence read() could not place (sortPrompt, parseSort): what is then done
// about it is decided here in either case.
import { willJoin, assign, JOBS_OF, CAN, PLANS } from './dragon-core.js';
import * as T from './dragon-talk.js';

// ---------------------------------------------------------------- who is spoken to, and who is spoken of
export const PEOPLE = ['pike', 'hodge', 'rusk', 'farthing', 'midge'];
const NAME = { pike: '(?:captain pike|captain|pike|ysolde)', hodge: '(?:hodge|smith)', rusk: '(?:rusk|innkeeper)', farthing: '(?:mr\\.? farthing|mister farthing|farthing)', midge: '(?:midge)' };
const named = Object.fromEntries(PEOPLE.map(p => [p, new RegExp(`\\b${NAME[p]}\\b`, 'i')]));
const VERB = '(?:come|go|run|light|pump|fetch|get|bring|carry|help|take|put|hold|sit|stay|look|listen|make|heat|stoke|keep|work|touch|give|tell|stand|stop|start|please|can|could|will|would|do|did|don\'t|you|we|i|let|lend|have|are|is it|what|why|how|where|when|remember|wake|grab|fire|man|mind|watch|sing|lay|feel|just|place|press|fancy|if|get|send|work|blow|grab|your)';
export function calledBy(text) {
  const t = String(text || '').toLowerCase().replace(/[’]/g, "'").trim(), hello = t.match(/^(?:(?:oi|hey|hi|hello|good evening|evening|please|listen|right|ok|okay|so|now|well|again tonight|quick|psst|ah|oh|thank you|thanks)\b[\s,!.]*)+/)?.[0] || '', rest = t.slice(hello.length);
  for (const p of PEOPLE) { const n = NAME[p];
    if (new RegExp(`^${n}\\s*(?:[,:!.?-]|$)`).test(rest) && !new RegExp(`^${n},? (?:and|or) (?:${Object.values(NAME).join('|')})`).test(rest)) return p;
    if (new RegExp(`^${n}\\s+${VERB}\\b`).test(rest) && !new RegExp(`^${n}\\s+(?:can|could|will|would|is|did|has) (?:be|watch|look|mind|help you|hold it|do it|come too)\\b`).test(rest)) return p;
    if (hello && new RegExp(`^${n}\\b`).test(rest)) return p;
    if (new RegExp(`[,!.]\\s*${n}\\s*[.!?:,]`).test(t + '.') && !new RegExp(`${n}\\s*,\\s*(?:${Object.values(NAME).join('|')})`).test(t)) return p; }
  return null;
}
export const toAll = text => /\b(everyone|everybody|all of you|you all(?! (?:night|evening|the|of it))|you lot|friends|folks|people|neighbours|villagers|ladies and|listen up|listen to me)\b/i.test(text);

// ---------------------------------------------------------------- the words
const R = {
  bellows: /\b(bellows?|pump(?:s|ing)?|blower|puffer|wheez\w+)\b|\b(?:blow(?:ing)?|give|feed|keep|get|send|push|more|pull|work|crank|operate)\b.{0,24}\b(?:air|wind|draught|draft|breath(?:ing)?|blowing|ventilation|forge fan|fan|air lever|lever|handle)\b|\bblow (?:on|at|into) (?:the|that|his|those)\b|\bkeep (?:the|that|his|her) (?:fire|forge) breathing\b|\bbreathing thing\b|\b(?:strong|good|big) (?:pair of )?arms\b/,
  coal: /(?<!\b(?:in|into|on|onto|over|under|among|from|at|near|by) (?:the |those |these |hot |your |his |white |glowing )*)\b(?:char)?coals?\b|\bsacks?\b|\bfuel\b|\bblack (?:stuff|lumps|rocks)\b|\bburnt wood\b|\b(?:fire)?wood\b|\blogs\b|\bkindling\b|\b(?:something|anything|more|stuff|things) (?:to|for|that|we can|you can) (?:burn|burning|burns)\b|\bfeed the (?:fire|forge|furnace|flames)\b|\bkeep (?:the|that) (?:fire|forge|furnace) (?:fed|stocked|supplied)\b/,
  fireplace: /\b(?:forges?|furnace|smithy|fires?|coals|flames?|blaze|oven|hearth|embers)\b/,
  light: /\b(?:light|lit|relight|stoke|stoking|kindle|rekindle|fire up|firing up|fired up|ignite|heat up|heat|warm up|crank|burn|burning|blaze|roar|roaring|blazing|hot|hotter|hottest|heated|scorching|screaming|start up|start|wake|biggest|brighter|intense|full blast)\b|\bwhite heat\b|\b(?:get|make|keep|set|have)\b.{0,18}\b(?:going|lit|burning|white|alight|ready|up)\b/,
  white: /\bwhite[- ]?hot\b|\bwhite (?:heat|fire)\b|\b(?:as )?hot(?:ter)? (?:as|than) \w+|\bhottest\b|\bbreaking point\b|\bmelt (?:steel|stone|iron|rock)\b|\b(?:crank|turn up|more) (?:up )?(?:the|that)? ?heat\b/,
  egg: /\b(?:egg|eggs|baby|little one|little guy|unborn|chick|hatchling|youngling|young one|infant|babe|shell|orb|his child|her child|dragon'?s child|little dragon|small dragon|baby dragon|nesting rock|clutch)\b/,
  hatch: /\bhatch(?:es|ing|ed)?\b|\bincubat|\bout of (?:its|the|that|his|her) (?:shell|egg)\b|\b(?:wake|waken|awaken|bring|get|help)\b.{0,16}\b(?:egg|baby|little one|chick|little dragon|it)\b.{0,16}\b(?:up|alive|to life|born|out|awake|into the world)\b|\b(?:wake|waken|awaken) (?:the|this|that|our) (?:egg|baby|little one|chick|little dragon)\b|\bbe born\b|\bborn tonight\b|\bcrack (?:it|that|the) (?:egg|shell)? ?open\b/,
  inn: /\b(?:by|beside|near|at|next to|in|on) (?:the|this|your|that) (?:goose|inn|hearth|kitchen|fireplace|fire in the goose|goose fire|tavern|kitchen fire|fire here|warm side)\b|\bby (?:this|your|the) fire\b|\bkitchen fire\b/,
  giveback: /\bgive (?:it|him|the egg|that|his|her|back)\b.{0,24}\b(?:back|egg|to him|to the dragon|at midnight)\b|\b(?:return|hand(?:ing)?|giving)\b.{0,20}\b(?:it|egg|over|back|him)\b|\blet him (?:have|take) (?:it|his|the)\b|\bwants (?:his|the|that|its) (?:egg|baby|child|little one)\b|\begg back\b/,
  sit: /\b(?:sit|stay|wait|be|talk|sing|whisper|hum|read|hang|hang out|chill|remain|stick|stand|keep watch|company|stay put|stay close|babysit) (?:with|to|by|beside|next to|near|around|over) (?:the |this |that |our |my |a |its )?(?:\w+ )?(?:egg|it|baby|little one|little guy|shell|orb|infant|rock)\b|\bkeep (?:the egg|this egg|that egg|it|the baby|the little one|him|her|this little guy) (?:company|safe|calm|happy|cosy|cozy)\b|\b(?:watch|mind|guard|babysit|look after|care for|take care of|keep an eye on|watch over|vigilance|guardian|protect)\b.{0,20}\b(?:egg|baby|little one|it|treasure|bundle|orb|lump|shell)\b|\bsing to (?:it|the)\b|\bwith (?:the|that|our) (?:egg|baby|little one)\b|\b(?:company|friend)\b.{0,12}\b(?:egg|it)\b/,
  water: /\b(?:water|buckets?|pails?|soak(?:ed|ing)?|drench\w*|douse|dousing|wet|wetting|sopping|soggy|damp|dampen\w*|splash|hose|saturate|flood|shower)\b/,
  fill: /\bfill(?:ing)?\b.{0,20}\b(?:buckets?|pails?|them)\b/,
  fight: /\b(?:fight|kill|shoot|slay|attack|weapon|crossbow|siege|auntie|ballista|stab|arrow|shoot him|battle|war machine)\b/,
  bolt: /\b(?:bolts?|something (?:sharp|pointy) to (?:shoot|throw|fire))\b/,
  haul: /\b(?:haul|drag|tow|pull (?:auntie|her|the|on|with)|ropes?|push auntie|move auntie)\b/,
  iron: /\bhold (?:the|his|that) (?:iron|tongs|metal|other end)\b|\bbe (?:his|hodge's|your) (?:steady )?hands\b|\bsteady hands\b|\bhelp (?:hodge|the smith)\b/,
  count: /\bcount (?:heads|everyone|people)\b|\bwatch house\b/,
  stopit: /\b(?:call off|stand down|no (?:more )?(?:fight(?:ing)?|weapons?|swords?|bolts?|shooting|bell)|don't (?:fight|shoot|kill|attack|hurt|ring)|do not (?:fight|shoot|kill|attack|hurt|ring)|stop (?:the fight|fighting|making bolts?|that|making)|put (?:the|your|that) (?:sword|weapon|bolt)s? (?:down|away)|forget (?:the fight|auntie|the bolts?)|nobody (?:fights?|shoots?)|change (?:of|the) plan|instead of (?:fighting|shooting|bolts?))\b/,
  touch: /\b(?:touch|feel|stroke|pat)\b.{0,24}\b(?:it|egg|this|shell|that|here)\b|\b(?:put|lay|place|placing|rest|press|set|stick|slap|pop|drop|get|lend)\b.{0,34}\b(?:hands?|palm|fingers?|skin|paw|mitts?|knuckles)\b|\b(?:glove|gloves)\b.{0,20}\b(?:off|egg|hand)\b|\btake off (?:your|that) gloves?\b|\bhold (?:the egg|this|it) (?:a|for a|in your|with your|yourself)\b|\b(?:bare|naked|bared)[- ]?(?:hand(?:ed)?s?|skin|palms?)\b/,
  hands: /\b(?:your|those|the) (?:hands?|fingers|grip)\b.{0,30}\b(?:shak|trembl|steady|unsteady|quiver|wobbl|bad|trouble)|\b(?:shak(?:e|es|ing|y|iness)|trembl\w*|tremors?|the shakes|jitters|unsteady|dexterity)\b|\b(?:borrow|use|have|lend you|be) (?:mine|my hands|my steady hands|your hands|your grip)\b|\b(?:your|an extra|another|a second|steady|extra) (?:pair of |set of )?(?:steady )?hands\b|\bsteady (?:arms|hands?|grip)\b|\bi(?:'ll| will| can| could) (?:hold|steady|do the holding|be your)\b|\b(?:let me|allow me to|i'll|i can) (?:hold|bear|carry|steady|grip|shoulder|take) (?:the|your|that|things|it|stuff)\b/,
  company: /\b(?:beside|next to|with|behind) (?:you|ya|u)\b(?! (?:want|think|could|can|do)\b)|\b(?:by|at) (?:your|ur) side\b|\b(?:keep|give) you company\b|\b(?:leave|leaving|left|leaf) (?:you|u|ya|your side)\b|\b(?:not|never|won't|no need to) (?:be |feel )?alone\b|\bnot going (?:anywhere|nowhere)\b|\bain't going (?:anywhere|nowhere)\b|\b(?:i'll|i will|gonna|going to) (?:stick|be) (?:around|right here|here|there|close|near)\b|\bstay (?:with|by|near|close to|close) ?(?:you|u|to)?\b|\bgot (?:you|your back)\b|\bhave your back\b|\bgotchu\b|\b(?:hold|carry|bring) (?:a|the|my|your) (?:lantern|lamp|light|torch|candle|hand)\b|\b(?:we'll|we will|let's) (?:go|walk|do it|stand|face|stick)\b.{0,18}\btogether\b|\bi(?:'ll| will) (?:come|go|walk) (?:with|along)\b|\bnightlight\b|\b(?:until|till|til) (?:dawn|morning|sunrise|(?:the )?sun(?:'s| is| comes)? ?up)\b/,
  remember: /\bremember(?:s|ed)?\b|\brecall\b|\bmemor(?:y|ies)\b|\blast (?:night|nite|evening|time|eve)\b|\byesterday\b(?! morn)|\bpreceding evening\b|\bthe (?:night|evening) before\b|\bthe other (?:night|evening)\b|\byou (?:were|did)\b.{0,40}\b(?:brave|brilliant\w*|amazing|well|wonderful|good|great|so|it|incredible|fantastic)\b|\b(?:so|that|real|pretty|damn|very) (?:was )?(?:so )?close\b|\bnear thing\b|\b(?:nearly|almost)\b.{0,24}\b(?:hatched|woke|worked|moved|did it|had (?:it|that|the)|there|cooked|sang|got)\b|\b(?:had|did it) (?:nearly|almost)\b/,
  believe: /\b(?:believe|trust) (?:me|us|it|this|any|a word|what)\b|\bthink i(?:'m| am) (?:mad|crazy|lying|drunk|insane)\b|\bdo you believe\b/,
  whynot: /\b(?:what(?! if we| if you|ever)|how(?! about)|anything|something|nothing)\b.{0,40}\b(?:make you|it take|take for you|takes?\b|tak(?:e|ing) to|convince|persuade|sway|reconsider|change (?:your|ur) mind|changed? your mind|get you (?:to|out)|need (?:from me|to)|win you|bring you|prove|i offer|restore|gonna take)\b|\bwhy (?:not\b(?! (?:you|we|put|just|let))|won't|wouldn't|can't|don't you want|did you (?:say no|refuse)|(?:exactly )?did you refuse|are you (?:refusing|so against|saying no|not)|(?:do )?you (?:gotta|got to|have to) be|the (?:no|refusal))\b|\bwhat(?:'s| is| has| are)? (?:really |actually |got )?(?:stopping|keeping|holding|the matter|the problem|the issue|wrong|eating|behind|scaring|bothering|your reason)\b|\bhow (?:can|do) i (?:convince|persuade|prove|make you)\b|\bwhat (?:are you|is it you(?:'re| are)) (?:afraid|scared|worried|so scared) (?:of|about)\b|\bare you (?:afraid|scared|frightened)\b|\bis it the (?:dark|shadows|goose|night)\b|\b(?:name|state|say) (?:your|ur|the) (?:price|terms)\b|\bwhat (?:do|would|does|d'you|d) ?(?:you|u|it)? ?(?:want|need|take)\b(?! me to| us to| to eat)|\byour (?:refusal|reason)\b|\breconsider\b|\bchange (?:your|ur) mind\b|\bwhat if i (?:bring|give|buy|pay|paid|got)\b/,
  goose: /\b(?:watch|mind|look after|guard|keep|tend|see to|take care of)\b.{0,12}\b(?:goose|inn|bar|herring|stock|kitchen|beer)\b|\bgoose\b.{0,20}\b(?:can wait|won't (?:run|go|fly)|will keep|is dead|isn't going)\b/,
  whoare: /\bwho (?:are|r) (?:you|ya)\b|\bwhat(?:'s| is) your name\b|\bwhat do you do\b(?! (?:if|when|with))|\btell me about yourself\b|\bwho might you be\b|\bwhat(?:'s| is) your (?:job|trade)\b/,
  lend: /\b(?:borrow|lend|use|have|take|where (?:are|is|do you keep)|need|fetch me|give me|pass me)\b.{0,24}\b(?:tongs|pincers|crowbar|tools?|something to (?:open|prise|pry))\b|\btongs\b.{0,10}\b(?:please|\?)/,
  hottest: /\b(?:what|which|how|where)\b.{0,50}\b(?:hot|hottest|hotter|heat|fire|warm)\b.{0,40}|\bhot enough\b/,
  helpme: /\bhelp (?:me|us|out|the village)\b|\bneed (?:you|your help|a hand|help)\b|\b(?:lend|give) (?:me|us) (?:a|your) (?:hand|back|arm)\b|\bjoin (?:us|me|in)\b|\bcome (?:with|along|and help)\b|\bmuck in\b|\bare you (?:with|in)\b|\bon (?:our|my) side\b|\ball hands\b|\bwill you help\b|\bcan you help\b/,
  stole: /\b(?:stole|stolen|steal|thief|thieving|robbed|took (?:it|the egg) from)\b/,
  thanks: /^\s*(?:thank(?:s| you)|cheers|much obliged|bless you|well done|good (?:man|girl|work|job)|you're (?:kind|brave|wonderful))\b/,
  greet: /^\s*(?:good (?:evening|day|night)|hello|hi|hey|evening|greetings|how (?:are|do) you|nice to)\b/,
};
const FILLER = /^(?:(?:please|right|so|well|now|ok|okay|look|listen|and|but|then|again|tonight|also|hey|oi|oh|ah|yes|no|sorry|excuse me|i say|hello|hi|good evening|evening|everyone|everybody|all of you|friends|again tonight|quick|quickly)\b[\s,!.:;-]*)+/;
// a question that asks to be told something, not to have something done
const TELL = /^(?:what|why|where|when|how|who|which|whose|is|are|was|were|do|does|did|has|have|had|am|isn't|aren't|didn't|don't you (?:know|think|remember))\b/;
const ASK = /^(?:how about|what (?:if|about)|why (?:don't|not) (?:you|we)|why don't|how would you (?:feel|like)|what do you say|do you (?:think|reckon|fancy|suppose|mind|want to|feel like)|are you (?:able|willing|up for|free|any good|strong|ready|with)|is there any chance|is it possible|have you (?:got )?(?:time|a moment|the strength|arms)|do (?:me|us) a|do (?:please|your)|who(?:'s| is| will| wants| can| could| fancies| would)|how (?:quickly|soon|fast) can you|do you have it in you)\b/;
const PAST = /\b(?:last (?:night|evening)|yesterday|earlier tonight|the night before|the other night)\b/;
// slips of the finger, and the short ways of writing: put right against the words the game listens for, and only those
const WORDS = ['bellows', 'charcoal', 'forge', 'furnace', 'smithy', 'hatch', 'remember', 'please', 'water', 'bucket', 'buckets', 'houses', 'night', 'hands', 'shaking', 'alone', 'without', 'leave', 'would', 'change', 'dragon', 'midnight', 'knuckles', 'could', 'fetch', 'light'], SHORT = { u: 'you', ur: 'your', ya: 'you', yer: 'your', yr: 'your', r: 'are', wont: 'won\'t', dont: 'don\'t', cant: 'can\'t', lets: 'let\'s', ill: 'i\'ll', im: 'i\'m', whats: 'what\'s', plz: 'please', pls: 'please', pleez: 'please', teh: 'the', tha: 'the', nite: 'night', nites: 'night', tonite: 'tonight', thx: 'thanks', gonna: 'going to', wanna: 'want to', wht: 'what', sumtin: 'something', n: 'and', aint: 'ain\'t', wnt: 'won\'t', wi: 'with', swer: 'swear', rember: 'remember', wen: 'when', coud: 'could' }, KNOWN = new Set(['water', 'latch', 'match', 'catch', 'hutch', 'force', 'forget', 'forgot', 'forged', 'forges', 'might', 'right', 'sight', 'fight', 'eight', 'tight', 'nights', 'lights', 'house', 'horses', 'below', 'bellow', 'along', 'leaves', 'lease', 'chance', 'charge', 'changed', 'changes', 'world', 'cloud', 'hatched', 'hatches', 'sketch', 'flight', 'slight', 'later', 'wafer', 'sands', 'bands', 'lands', 'making', 'taking', 'sharing', 'shaping', 'baking', 'waking', 'wound', 'mould', 'weave', 'heave', 'pleased', 'wagon', 'dragons', 'basket', 'remembers', 'waters', 'handsy', 'handy', 'hand', 'mouth', 'month', 'plague', 'place', 'delight', 'watch', 'patch', 'batch', 'gorge']);
const near1 = (a, b) => { if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false; let i = 0, j = 0, d = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a[i] === b[j + 1] && a[i + 1] === b[j]) { i += 2; j += 2; } else if (a.length > b.length) i++; else if (b.length > a.length) j++; else { if (!/^(bellows|charcoal|remember|furnace|smithy|knuckles)$/.test(b)) return false; i++; j++; } } return d + (a.length - i) + (b.length - j) <= 1; };
export const tidy = text => String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\bmr\./g, 'mr').replace(/[a-z']+/g, w => SHORT[w] || (w.length < 5 || KNOWN.has(w) || WORDS.includes(w) ? w : WORDS.find(k => near1(w, k)) || (w.length > 6 && /^char?/.test(w) && /c[oa]+l$/.test(w) ? 'charcoal' : w))).replace(/\s+/g, ' ').trim();
// people by what they are, when they are spoken of: "send the innkeeper", "your daughter"
const BYTRADE = [[/\b(?:the |that |our )?(?:cheerful |jolly |friendly )?(?:inn ?(?:guy|man|lad|fellow)|landlord|barman|publican|innkeeper)\b/g, 'rusk'], [/\b(?:the|that|our) (?:black)?smith\b|\bthe (?:gruff )?(?:smith(?:y)? guy|forge man)\b/g, 'hodge'], [/\byour (?:daughter|girl|kid|little girl|child)\b/g, 'midge'], [/\b(?:the|that) (?:merchant|trader)\b/g, 'farthing'], [/\bthe captain\b/g, 'pike']];

// Everything the sentence asks for -> { asks: [{ who, plan, job }], stop, topic, about, name, all, q }
//   who: the person a clause gives the work to (null: whoever is spoken to)
export function read(text, { id = null } = {}) {
  let t0 = tidy(text); for (const [re, n] of BYTRADE) if (n !== id) t0 = t0.replace(re, n); const t = ' ' + t0 + ' ', name = calledBy(t0), all = toAll(t), out = { asks: [], stop: false, topic: null, about: null, name, all, q: false };
  let who = name && name !== id ? name : null; const whole = t.trim();
  const sentences = whole.split(/(?<=[.!;?])\s+/), CLAUSE = /[.!;?]+(?=\s|$)|,|\bthen\b|\bwhile\b|\band\b(?=\s+(?:hodge|rusk|midge|pike|the captain|captain|mr|farthing|you|i'll|i will|we|let|get|light|pump|fetch|keep|make|bring|carry|heat))|\bso (?:that )?(?=we|i|it|he)/, parts = [], fresh = new Set(); for (const one of sentences) { const cl = one.split(CLAUSE).map(s => s.trim()).filter(Boolean); if (cl.length && parts.length) fresh.add(parts.length); parts.push(...cl); }
  const bare = whole.replace(name ? new RegExp(`^(?:${FILLER.source.slice(1)})?${NAME[name]}\\b[\\s,:!.-]*`) : /^$/, '').replace(FILLER, '');
  const first = TELL.test(bare) && !ASK.test(bare), q = first || /\?\s*$/.test(whole) && !ASK.test(bare) && !/\b(?:can|could|will|would|won't|shall|may) (?:you|we|i|he|she|they|midge|rusk|hodge|pike)\b|\bplease\b/.test(bare) && TELL.test(parts.at(-1).replace(FILLER, '')); out.q = q;
  const egg = R.egg.test(t) || !!name && /\bit\b/.test(t) && R.hatch.test(t);
  if (R.stopit.test(t)) out.stop = true;
  // a question about somebody else: asked of the one person, about the other
  const other = PEOPLE.find(p => p !== (name || id) && named[p].test(whole)) || (/\bdragon\b|\bhim\b/.test(t) && first && !R.hatch.test(t) && !R.light.test(t) ? 'dragon' : null);
  let told = first;
  for (let k = 0; k < parts.length; k++) { const raw = parts[k]; if (fresh.has(k) && !(k && PEOPLE.some(p => new RegExp(`^${NAME[p]}$`).test(parts[k - 1])))) who = name && name !== id ? name : null;   // a new sentence is for the one spoken to, unless it names somebody
    let s = raw.replace(FILLER, ''); if (!s) continue; const c = ' ' + s + ' ';
    const mine = /^(?:i|i'll|i will|i can|i'm|i am|i could|let me|allow me|i've|i have)\b/.test(s), n = PEOPLE.filter(p => named[p].test(s));
    let clauseTells = TELL.test(s) && !ASK.test(s); if (first && (k === 0 || k === 1 && !fresh.has(1))) clauseTells = clauseTells || k === 0; if (clauseTells && n[0] && new RegExp(`^(?:is|are|was|do|does) `).test(s)) clauseTells = true;
    // who this clause is for: the name in it, or the one named before it
    let to = who; if (n.length) { to = n[0] === (name || id) ? (n[1] && n[1] !== n[0] && /\b(?:let|send|tell|ask|get|have|with|for|to)\b/.test(s) && !new RegExp(`\\b(?:with|for|to|help(?:ing)?|beside) ${NAME[n[1]]}`).test(s) ? n[1] : null) : new RegExp(`\\b(?:with|for|to|help(?:ing)?|beside|next to|and|in|at|from) (?:the |old |mr )?${NAME[n[0]]}`).test(s) && !/\b(?:send|tell|ask|get|have|let)\b/.test(s) || new RegExp(`${NAME[n[0]]}'s\\b`).test(s) ? (who || null) : n[0]; }
    if (/^you\b|\byou (?:light|pump|fetch|keep|make|get|do|carry|take|are on|work)\b/.test(s) && !n.length) to = name && name !== id ? name : null; else if (n.length) who = to;
    const over = /^(?:it|he|she|we|you|they|that|the \w+|i) (?:so |all |have |had )?(?:nearly|almost|was|were|had|did|went|stopped|hatched|put|lit|pumped|held|touched|burned)\b/.test(s);
    if (clauseTells || over || PAST.test(s) && !/\b(?:tonight|again|this time)\b/.test(t)) { told = told || clauseTells; continue; }
    if (mine && !/\b(?:need|want|would like|'d like|think we|say we|reckon|suggest|propose|appreciate|beg|require|request|ask|expect|allow me)\b/.test(s)) { if (R.hatch.test(c) || R.giveback.test(c) && egg) out.hint = R.hatch.test(c) ? 'hatch' : 'keep'; continue; }
    const neg = k => new RegExp(`\\b(?:no|not|don't|do not|never|stop|without|instead of|rather than|won't need|forget|nobody)\\b[^,]{0,18}`).test(c) && new RegExp(`\\b(?:no|not|don't|do not|never|stop|without|instead of|rather than|forget|nobody)\\b(?:\\s+\\w+){0,3}\\s+(?:${k.source})`).test(c);
    const add = (plan, job) => { if (!out.asks.some(a => a.plan === plan && a.job === job && a.who === to)) out.asks.push({ who: to, plan, job }); };
    const hatch = R.hatch.test(c) && !neg(R.hatch), fire = R.fireplace.test(c), hot = R.light.test(c), hotEgg = (R.egg.test(c) || egg || /\bit\b/.test(c)) && /\b(?:into|in|to|on|within|inside) (?:the|your|that|his|hodge's|some) (?:\w+ )?(?:forge|furnace|coals|smithy|smithy's|flames|oven)\b/.test(c);
    let got = false; const unless = c.match(/\b(?:can't|cannot|won't|couldn't|no)\b.{0,24}\bwithout (you|your|a|the|some)\b/);
    if (unless && to === null) { if (fire) add('hatch', 'forge'); else if (R.bellows.test(c)) add('hatch', 'bellows'); else if (R.coal.test(c)) add('hatch', 'coal'); else out.topic ||= 'help'; if (out.asks.length) continue; }
    if (R.goose.test(c) && !/\bfire|egg\b/.test(c)) { out.topic ||= 'goose'; continue; }
    if (R.bellows.test(c) && !neg(R.bellows)) { add('hatch', 'bellows'); got = true; }
    if (R.coal.test(c) && !neg(R.coal)) { add('hatch', 'coal'); got = true; }
    if (!got && R.inn.test(c) && (egg || /\b(?:warm|keep|it)\b/.test(c)) && !hatch && !R.white.test(c)) { add('keep', R.sit.test(c) ? 'sit' : null); got = true; }
    if (!got && !neg(R.light) && (fire && hot && !R.inn.test(c) || R.white.test(c) || hotEgg || /^(?:light|stoke|heat) (?:it|her|that)(?: up| again)?\b/.test(s))) { add('hatch', 'forge'); got = true; }
    if (R.sit.test(c) && !R.touch.test(c)) { add(out.asks.some(a => a.plan === 'keep') ? 'keep' : 'hatch', 'sit'); got = true; }
    if (hatch && !got) { add('hatch', null); got = true; }
    if (!got && (R.giveback.test(c) || egg && /\bkeep\b.{0,12}\bwarm\b/.test(c))) { add('keep', null); got = true; }
    if (!got && egg && /\b(?:warm|heat|help|hotter|save|fires?|hot)\b/.test(c) && !R.touch.test(c)) { add(fire ? 'hatch' : 'warm', null); got = true; }
    if (!got && R.iron.test(c) && to) { add(null, 'hands'); got = true; }
    if (!got && R.fill.test(c)) { add('water', 'fill'); got = true; }
    if (!got && (R.water.test(c) || /\bwater\b/.test(c) || /\b(?:hous\w+|roofs?|cottages?|thatch|village|walls)\b/.test(c) && /\b(?:wet|damp|water\w*|aqua|hydrat\w*)\b/.test(c)) && !neg(R.water)) { add('water', /\b(?:carry|fetch|bring|haul|throw|bucket|pail)/.test(c) ? 'water' : null); got = true; }
    if (!got && R.bolt.test(c) && !neg(R.bolt)) { add('fight', 'bolt'); got = true; }
    if (!got && /\b(?:auntie|siege|engine|crossbow|rope)/.test(t) && R.haul.test(c) && !neg(R.haul)) { add('fight', 'haul'); got = true; }
    if (!got && R.fight.test(c) && !neg(R.fight)) { add('fight', null); got = true; }
    if (!got && R.count.test(c)) { add(null, 'count'); got = true; }
  }
  // "Your forge. Hot. Now."
  if (!out.asks.length && !first && !out.stop && bare.split(' ').length < 9 && R.fireplace.test(t) && R.light.test(t) && !/\b(?:is|was|are|were|it's|that's)\b/.test(t) && !R.inn.test(t)) out.asks.push({ who: null, plan: 'hatch', job: 'forge' });
  if (R.giveback.test(t) && !hatching(t)) for (const a of out.asks) if (a.job === 'sit') Object.assign(a, { plan: 'keep', job: null });
  if (out.asks.some(a => a.plan === 'hatch')) out.asks = out.asks.filter(a => !(a.plan === 'keep' && !a.job) && a.plan !== 'warm' && !(out.stop && a.plan === 'fight'));
  if (out.asks.some(a => a.plan === 'hatch' && (a.job || a.who))) out.asks = out.asks.filter(a => !(a.plan === 'hatch' && !a.job && !a.who));
  if (out.stop) out.asks = out.asks.filter(a => a.plan !== 'fight');
  // subjects: only where no work was asked, or where they come first whatever else was said
  const s = t; const topic = R.stole.test(s) && (name || id) === 'farthing' ? 'stole' :
    R.touch.test(s) && !/\b(?:don't|do not|never|did|when|last|what if i|your hands? (?:shak|trembl))\b/.test(s) && !R.hands.test(s.replace(/\b(?:your|bare) hands?\b/g, '')) ? 'touch'
    : R.whynot.test(s) ? 'whynot' : R.remember.test(s) ? 'remember' : R.believe.test(s) ? 'believe' : R.lend.test(s) ? 'lend'
    : /\b(?:have you seen|seen)\b/.test(s) && other ? 'whereis' : R.hands.test(s) && !out.asks.length ? (other && first && (name || id) !== 'hodge' ? 'about' : 'hands') : R.company.test(s) && !out.asks.some(a => a.job === 'sit') ? 'company' : R.whoare.test(s) ? 'whoare'
    : first && /^(?:where)\b/.test(bare) && other ? 'whereis' : first && other ? 'about'
    : R.hottest.test(s) && first ? 'hottest' : out.topic || (R.helpme.test(s) ? 'help' : R.thanks.test(whole) ? 'thanks' : R.greet.test(whole) ? 'greet' : null);
  out.topic = topic; out.about = other;
  if (topic === 'touch' && out.asks.every(a => !a.job)) out.asks = [];
  if (topic === 'remember' && !/\b(?:tonight|again|this time|this evening)\b/.test(s)) out.asks = [];
  if (topic === 'whynot') out.asks = [];
  return out;
}
const hatching = t => R.hatch.test(t) || /\b(?:forge|furnace|smithy|bellows|charcoal)\b/.test(t);
export const planOf = r => { const n = {}; for (const a of r.asks) if (a.plan && a.plan !== 'warm') n[a.plan] = (n[a.plan] || 0) + 1; const s = Object.entries(n).sort((a, b) => b[1] - a[1]); return s.length && (s.length < 2 || s[0][1] > s[1][1]) ? s[0][0] : r.hint || (r.asks.some(a => a.plan === 'warm') ? 'keep' : null); };
export const concerns = text => [R.egg, R.hatch, R.bellows, R.coal, R.white].some(x => x.test(' ' + tidy(text) + ' ')) || /\b(?:forge|fire|dragon|midnight|burn)\b/i.test(text);

// ---------------------------------------------------------------- what comes of it
const pick = (list, n) => list[Math.abs(n) % list.length];
const DEFAULT = { hatch: { pike: 'coal', hodge: 'forge', rusk: 'bellows', midge: 'sit', farthing: 'coal' } };
const others = L => ['pike', 'hodge', 'rusk'].filter(p => L.crew[p]).length;
// would they, asked to their face? As at supper, once the Captain (or two others) are already doing it
export const willing = (G, id, plan) => { const { L, K } = G; if (L.pledge?.[id] === plan) return { yes: true, why: 'yes' }; const led = L.crew.pike || others(L) > 1 || id === 'rusk' && L.belief.pike >= 2; return willJoin(L, id, plan, { supper: !!led, keep: K }); };

// Asked for a plan, or for a job of one. -> what they say; everything it says they do, it has just given them
export function ask(G, id, { plan, job = null }) {
  const { L, K } = G, n = G.count('ask_' + id + '_' + (job || plan)); (L.asked ||= {})[id] = plan || job; if (plan === 'warm') plan = L.plan === 'hatch' || K.facts.forge ? 'hatch' : 'keep';
  if (!plan) plan = Object.keys(JOBS_OF).find(p => p === L.plan && JOBS_OF[p].includes(job)) || (job === 'hands' ? (L.plan === 'hatch' ? 'hatch' : 'fight') : null);
  if (job === 'count') { if (id !== 'midge') return pick(['Midge is the one who counts. She counts everything.', 'Ask Midge. She\'s been waiting all her life for somebody to ask.'], n); G.assign('midge', 'count'); return 'Out loud or in writing? ...Both. I\'ll do both. Nobody leaves until it adds up.'; }
  if (job === 'hands' && plan === 'hatch') { if (id !== 'midge') return 'Midge has the steadiest hands in the village. Ask her.'; job = 'sit'; }
  if (plan === 'hatch') G.learn('forge'); if (plan === 'hatch' || plan === 'keep') G.learn('egg');
  if (!plan) return pick(UNCLEAR[id], n);
  // somebody who cannot do that one: says so, and offers the one they can
  const able = !job || CAN[job]?.includes(id), w = willing(G, id, plan);
  if (L.plan === plan && L.crew[id]) { if (!job) return pick(ALREADY[id], n); const had = !!L.jobs[id][job], r = assign(L, id, job); if (r.yes && !had) G.assigned(id, job); return had ? pick(ON_IT[id], n) : T.taskLine(id, job, r); }
  if (!w.yes) return no(G, id, plan, w.why, n);
  if (!able) { join(G, id, plan); return CANNOT[id]?.[job] || pick(ALREADY[id], n); }
  const started = join(G, id, plan); let line = started === 'pledge' ? pick(PLEDGE[id][plan] || PLEDGE[id].any, n) : yes(G, id, plan, started);
  if (started !== 'pledge' && job && !L.jobs[id][job]) { const r = assign(L, id, job); if (r.yes) { G.assigned(id, job); line = T.taskLine(id, job, r); } }
  return line;
}
// in; or the plan begins with them; or, where they cannot begin it, their word for when somebody does
function join(G, id, plan) {
  const { L } = G; if (L.plan === plan) { G.enlist(id); return 'in'; }
  const can = id === 'pike' || id === 'hodge' && plan === 'hatch';
  if (!can && !(L.plan && L.belief[id] >= 2 && plan !== 'fight' && L.belief.pike >= 2)) { (L.pledge ||= {})[id] = plan; return 'pledge'; }
  const was = L.plan, crew = Object.keys(L.crew || {}).filter(p => L.crew[p] && p !== id); G.plan(plan, id); const came = []; for (const p of new Set([...crew, ...(L.belief.pike >= 2 ? ['pike'] : [])])) if (p !== id && !L.crew[p] && willJoin(L, p, plan, { supper: true, keep: G.K }).yes) { G.enlist(p); came.push(p); }
  G.began?.(plan, id, was, came); return was ? 'switch' : 'start';
}
export const yes = (G, id, plan, how = 'in') => { const k = G.K.saidYes ||= {}, key = id + '_' + plan, n = k[key] = (k[key] || 0) + 1; if (how === 'start' && START[plan]?.[id]) return pick(START[plan][id], n - 1); if (how === 'switch') return pick(SWITCH[id], n - 1); return n > 1 && AGAIN[plan]?.[id] ? pick(AGAIN[plan][id], n - 2) : T.YES[plan]?.[id] || 'All right.'; };

// A no is the true reason, and the way round it. The second time it is not the same sentence.
export function no(G, id, plan, why, n) {
  const { L, K } = G, late = L.min >= 20 * 60 + 40, holding = G.player.egg;
  if (id === 'pike') return why === 'lied' ? 'You told me she was somewhere she wasn\'t. No. Not tonight.' : why === 'nearly' ? pick(['You\'ve been right once. Be right twice and you can have me, the sword and the dog. What happens next?', 'One more. Tell me one more thing before it happens, and I\'ll do what you ask.'], n)
    : holding ? 'On your word? No. ...What *is* that you\'re holding? It moved. Let me put a hand on it.' : pick([`On a porter's word? No. Tell me two things before they happen, with times. Then ask me again, and I'll ${plan === 'hatch' ? 'carry the charcoal myself' : 'do it'}.`, 'I don\'t know you. Make me believe you first. Tell me what happens here tonight, before it does.', 'It isn\'t that it\'s stupid. It\'s that I can\'t check it. Give me something I can check.'], n);
  if (id === 'hodge') {
    if (plan === 'hatch') { if (L.hodgeShut) return pick(['Not tonight. You said it in front of people. (He won\'t look at you.) Tomorrow. On our own.', 'No. Ask me when there\'s nobody stood about.'], n);
      if (holding) return pick(['Light it? ...No. It\'s not the charcoal. (He is looking at what you\'ve got in your arms.) That\'s shivering. Give it here a minute. Let me put a hand on it.', 'I can\'t. Don\'t ask me why. (He can\'t stop looking at the egg.) ...Can I touch it?'], n);
      return pick([`Light the forge. (His hands go under his apron.) It would do it. White heat would do it. But it hasn't been lit since spring, and it isn't the charcoal that's the matter. ${K.facts.hands ? 'You know what is. Say it when there\'s nobody else here.' : 'Ask Midge, if you must know. She sees everything.'}`, `You're right about the fire. It's me that's wrong for it. ${K.facts.hands ? 'It\'s the hands. You know it\'s the hands. Talk to me about *them*, with nobody by.' : 'There\'s a reason, and Midge knows it.'}`, `Not on my own. And not with people *watching*. ${K.facts.touch || K.facts.egg ? 'Bring that egg here and let me feel if it\'s worth it.' : 'Find out why, and then come and ask me kindly.'}`], n); }
    if (plan === 'fight') return pick(['Make a bolt? With these? (His hands go under his apron.) It\'d go round corners. Somebody would have to hold the iron, and I\'d have to say why.', 'No. Ask Midge what\'s the matter with me. I shan\'t say it.'], n);
    return pick(['If the Captain goes, I\'ll go. I\'m not going to be the only one. Ask her. Or ask the lot of us, at supper.', 'One man with a bucket is a man being silly. Get the Captain, then come back.'], n);
  }
  if (id === 'rusk') return (why === 'alone' || L.belief.rusk) && late ? pick(['Out there? In the *dark?* On my own? ...If somebody stood next to me. All night. *Then* I would.', 'It\'s not the work! I love work! It\'s the dark bits in between. Say you\'ll stay with me.'], n) : pick(['Oh, I couldn\'t leave the goose. (He looks at the door.) If the *Captain* was going, that would be different. I\'d be next to the Captain.', 'It isn\'t really the goose. It\'s dark out there, later on, and I\'d be on my own in it. Would you be with me? All of it?', 'Ask me at supper, when they\'re all here! If one person stands up I always stand up. It\'s a weakness.'], n);
  if (id === 'farthing') return K.facts.farthing ? pick(['My dear friend, I should love to be useful. But tomorrow there is a duchess. Tell me I shan\'t be handed over to her, and I\'ll carry anything you like.', 'Promise me I\'d be tried *here*, by people who have seen me eat soup. Then ask me again.'], n) : pick(['I? With my *hands?* I have only just had these gloves cleaned. Do ask the Captain. She has such a capable air.', 'I\'m a visitor. One doesn\'t like to interfere. I believe they all meet at supper.'], n);
  return 'No. ...That was a joke. What\'s my job?';
}

// Why not, what are you afraid of, what would it take: the truth, once somebody asks for it
export function whyNot(G, id) {
  const { L, K } = G, n = G.count('why_' + id);
  if (id === 'pike') return L.belief.pike >= 2 ? 'Nothing\'s stopping me. Say what we\'re doing and I\'ll do it.' : 'You want me to take your word for something I can\'t see. So make me see it. Tell me two things before they happen. I\'ll write them down, and I\'ll look at the clock.';
  if (id === 'hodge') return L.key.hodge ? 'Nothing. I said I\'d do it. (He shows you his hands, quite openly.) They can shake all they like.' : K.facts.hands ? '(He looks round to see who\'s near.) You know what it is. If you\'ve something to say about it, say it quietly, and say it to me. Not to the room.' : pick(['(His hands go under his apron.) Nothing\'s the matter. Iron\'s gone off. Ask Midge, she\'s always *looking* at things.', 'It\'s not you. It\'s not the fire. (He keeps his hands where you can\'t see them.)'], n);
  if (id === 'rusk') return L.key.rusk ? 'Not a thing! Not with you here!' : pick(['(Very quietly.) It\'s the dark. Not the dark in *here*, I know where everything is in here. If somebody was beside me, the whole night... then I could.', 'I say it\'s the goose. It\'s never the goose. Say you\'ll stay by me and I\'ll pump till my arms come off.'], n);
  if (id === 'farthing') return K.facts.farthing ? 'Tomorrow. I owe a duchess four hundred gold, tomorrow. Say I\'ll be judged here and not there, and I\'m yours.' : 'Afraid? I? (He looks at your crate, and then very carefully at nothing.)';
  return 'I\'m not scared of anything except being sent to bed when it gets *good*.';
}

// ---------------------------------------------------------------- the evening before, as it really was (K.last, kept at midnight)
export const keepLast = (L, v) => ({ n: L.n, end: v.end, plan: L.plan, crew: Object.keys(L.crew || {}), egg: L.egg.where, warm: +(L.given?.warm ?? L.egg.warm).toFixed(2), forge: !!L.given?.forge, bell: !!L.bellRang, coal: (L.forge.lostCoal || 0) > 12, air: (L.forge.lostAir || 0) > 12, ran: !!L.ruskHid, sang: !!L.sung, hands: !!L.asks?.hands, asked: L.asked || {}, touched: Object.keys(L.touched || {}), burned: L.burned.length, buckets: L.plan === 'water' });
export function lastNight(G, id) {
  const { K } = G, l = K.last, n = G.count('last_' + id); if (!K.awake[id]) return pick(NOT_AWAKE[id], n); if (!l || l.n !== K.n - 1) return T.REMEMBERS[id];
  const pct = Math.round(l.warm * 100), was = (l.touched || []).includes(id), kind = l.forge && pct >= 60 ? 'near' : l.forge ? 'forge' : l.end === 'asleep' ? 'keep' : l.end === 'cold' ? 'cold' : l.end === 'killed' ? 'killed' : l.end === 'stood' ? 'stood' : 'burned';
  const why = l.bell ? 1 : l.coal ? 2 : l.air ? 3 : 0, next = l.forge ? { pike: ['What do we do sooner?', 'And I rang that bell. I won\'t touch it tonight.', 'We ran out of charcoal. I\'ll start carrying at eight.', 'Nobody was on that bellows. Tonight somebody is.'], hodge: ['It wants to go in earlier, that\'s all.', 'It was the bell. I felt it flinch from where I stood.', 'She went hungry. More charcoal, tonight.', 'No air. I can\'t hold her white with no air.'], rusk: ['I\'d do it again!', 'It was going so *well*, until the bell.', 'We ran out of sacks!', 'I should have been pumping.'], midge: ['It just needed longer.', 'It didn\'t like the bell. I *told* it it was only Mum.', 'It got hungry.', 'The fire went red. It went quiet when it went red.'] }[id]?.[why] || '' : '';
  const line = pick((was && n % 2 === 0 && LAST[id].touched) || LAST[id][kind] || [T.REMEMBERS[id]], n); return (line + (next && (kind === 'near' || kind === 'forge') ? ' ' + next : '')).replace('%', pct);
}

// ---------------------------------------------------------------- the words
export const UNCLEAR = { pike: ['Say what you want me to do, and where.', 'Is that an order or an idea? Try it as an order.'], hodge: ['If you want something doing, say what.', 'The forge, is it? Do you want it lit, or are you just talking about it?'], rusk: ['You want something doing! I can tell! What is it?', 'Is it the pumping or the carrying? I can do either. I can\'t do both.'], midge: ['Is that a job? Say it like a job.', 'Do you mean *me?* What do I do first?'], farthing: ['You would like something of me. Do say what.', 'I\'m listening, dear friend. I only don\'t follow.'] };
const ALREADY = { pike: ['I\'m in. I said so. It\'s on the slate.', 'You have me. Who haven\'t you got?'], hodge: ['I said I would. I\'m doing it.', 'You\'ve asked me. I\'ve said aye. Go and ask somebody else.'], rusk: ['I\'m *with* you! I\'ve been with you for ages!', 'Yes! Still yes!'], midge: ['I already *am*.', 'You asked me that. It was yes.'], farthing: ['I am quite committed, dear friend. It\'s a novel sensation.'] };
const ON_IT = { pike: ['I\'m on it. Look at me. This is me on it.', 'Already done. Next.'], hodge: ['What does it look like I\'m doing?', 'It\'s lit. It\'s as lit as it gets without more *air*.'], rusk: ['I am! I\'m doing it! Aren\'t I doing it?', 'Up, down, up, down! See?'], midge: ['I already *am*.', 'I\'m doing it *now*.'], farthing: ['I have the sack in my hand, dear friend.'] };
const CANNOT = { midge: { bellows: 'I weigh less than the handle. I tried. But I\'ll sit with the egg and sing to it. Get Rusk. He\'s all arms.', coal: 'The sacks are bigger than me. I checked. I\'ll sit with the egg instead. Mum can carry things.', forge: 'I\'m not allowed to light things *any more*. I\'ll mind the egg. Hodge does the fire.' }, hodge: { bellows: 'I light her and I watch her. Somebody *else* pumps. Rusk has the arms. But I\'m in.', coal: 'And who minds the fire? I\'m in, but I stay where I am. Send the Captain for charcoal.', sit: 'I\'ll be stood right over it. That\'s as near to sitting with it as I get.' }, pike: { forge: 'I\'d burn the place down. Hodge lights it. I\'ll fetch his charcoal, and I\'ll leave the bell alone.', sit: 'I\'m no good with babies. Ask Midge. I\'ll carry the charcoal.' }, rusk: { forge: 'Me? Light a *forge?* That\'s Hodge\'s. I\'ll pump, though! I\'ve got the arms!', sit: 'I\'d only cry on it. I\'ll do the bellows. It\'s only bread!' }, farthing: { bellows: 'My lungs, dear friend, are ornamental. But I can carry charcoal.', forge: 'I sell things that *don\'t* burn. I\'ll carry the charcoal.', sit: 'It has seen quite enough of me. I\'ll fetch charcoal.' } };
// a yes that waits for somebody to begin: kept in L.pledge, and honoured the moment the plan starts
const PLEDGE = {
  rusk: { hatch: ['On the bellows? Yes! I\'ve got the arms. But it\'s Hodge\'s forge. Get *him* to light it, and I\'ll come running.', 'I said yes! The minute Hodge lights that fire, I\'m there.'], any: ['Yes! I\'ll do it. Tell the Captain, so it\'s a *plan*, and I\'ll be next to her.', 'Still yes! Has the Captain said?'] },
  midge: { hatch: ['Yes. I\'ll sit with it and tell it things. You have to get Hodge first, though. It\'s no good me sitting by a *cold* fire.', 'I\'m *ready*. Is Hodge?'], any: ['Yes. What do I hold? You have to tell Mum, though. It isn\'t a plan until Mum writes it down.', 'I said yes. Have you told Mum?'] },
  hodge: { any: ['Aye. If the Captain writes it on that slate, I\'ll be there.', 'I\'ve said aye. It wants the Captain.'] },
  farthing: { any: ['I\'m at your disposal. Do tell the one who has the fire.', 'Yes, yes. When somebody begins, I shall be behind them.'] },
};
const START = { hatch: { pike: ['So when he asks where it is, we can say "here". (She thinks about it.) That\'s either very clever or the last thing in the log. I\'ll fetch charcoal. You get Hodge.', 'Again, then. And sooner. No bell, no sword, and I\'m on charcoal from now until it sneezes.', 'Third time I\'ve written this on the slate. (She underlines it.) I\'ve started bringing the sacks round the near side. Get Hodge.'], hodge: ['White hot, till midnight. (He looks at his hands. He doesn\'t hide them.) Aye. I\'ll light it. But I can\'t pump and I can\'t carry. Get Rusk on the bellows. Get somebody on charcoal.', 'Again. (He\'s already reaching for the flint.) Same as last night, only better. I want air and I want charcoal. Go and shout at people.', 'You needn\'t ask. I was going to light it anyway. (He was.) Arms, though. I need arms on that bellows.'] },
  keep: { pike: ['No bell, then. I\'ll put the sword down where he can see it. You had better be right.'] }, water: { pike: ['Three houses, one well. (She is already rolling her sleeves up.) I\'d sooner carry water than bury anybody.'] }, fight: { pike: ['That thing with the sheets on is Auntie. She throws a bolt the size of a fence post. Get Hodge to make the bolt, and I\'ll aim.'] } };
const SWITCH = { pike: ['Change of plan, then. (She wipes the slate with her sleeve.) Good. I never liked that one. I\'ll tell the others.', 'Off that, on to this. (Wipe.) You do know what you want. That\'s something.'], hodge: ['(He puts the hammer down.) Thank God. I never wanted to make something to *hurt* it. White hot, then. Get me air.', 'Leave the bolts. Aye. I\'ll have her white. Get Rusk on that handle.'], rusk: ['Oh, *good*. I didn\'t like the other one.'], midge: ['That\'s a better plan. I\'m crossing out the old one.'], farthing: ['Infinitely preferable.'] };
// the second evening of the same plan is not the first one again (T.YES holds the first)
export const AGAIN = {
  hatch: { pike: ['Charcoal. No bell. I know my part. I\'ve got the sacks by the door already.', 'I\'ll carry till I drop. I\'ve worked out it\'s nine sacks. I *counted*, last night.'], hodge: ['Again? (He looks at his hands.) They did it last night. They can do it again. Who\'s pumping?', 'I\'ve been thinking about that fire all day. I only had the one day. Come on.'], rusk: ['Bellows! My arms remember it even if I don\'t! In, out, in, out!', 'I\'ve had a pie ready. You pump better on pie.'], midge: ['I thought of some more things to tell it. I\'ve got a list.', 'I\'ll do the one about the dog again. It *moved* for that one.'] },
  keep: { pike: ['No bell. I know.'], hodge: ['It\'ll keep. That\'s all it\'ll do, mind.'], rusk: ['Warm side\'s ready!'], midge: ['I\'ve brought it a blanket.'] },
  water: { pike: ['Buckets again. My arms are still wet. How are my arms still wet?'], hodge: ['My back. My *same* back.'], rusk: ['I\'ve got the good pails out already!'], midge: ['I\'m aiming for forty-one an hour.'] },
  fight: { pike: ['I\'ll aim higher.'], hodge: ['Straighter, this time.'], rusk: ['I\'ll bring two pies.'], midge: ['I\'ve been practising holding still.'] },
};
const NOT_AWAKE = {
  pike: ['Last night was Wednesday. Nothing happened on Wednesday. I\'ve got it written down.', 'We hadn\'t met, last night. I\'d have written it in the log.'], hodge: ['Last night I had soup. You weren\'t there.', 'No. Was I meant to?'], rusk: ['Last night! We had the piper in! Were you there? You weren\'t there.', 'I remember the soup.'], midge: ['I don\'t remember you. And I remember *everybody*.', 'Was I good in it?'], farthing: ['Last night? One... travels. (He looks at you a little too long.)'] };
const LAST = {
  pike: { touched: ['I put my hand on that egg, and I thought: somebody\'s going to have to write this down. And then it was six o\'clock, and I still knew it.'],
    near: ['% parts in a hundred. I counted. It was knocking, at the end. I\'ve guarded this village eleven years and nothing in it ever knocked.', 'He lay down round it, on my green, and burned nothing. I stood there with no sword. I\'d do it again. I\'m *going* to do it again.'], forge: ['We got it into the fire, and not for long enough. I\'ve written "SOONER" on my hand.', 'I carried sacks in the dark for something I can\'t put in the log. It was the best Thursday I\'ve had.'],
    keep: ['He took it from us, and it was warm, and it didn\'t wake. He said nothing about the houses. He only looked at it.', 'A kitchen fire isn\'t enough. I saw his face. I didn\'t know they had faces.'], cold: ['He took it as if it was glass, and it was cold. I\'ve got the sound he made written down, and I can\'t spell it.', 'It didn\'t move. He just waited. I don\'t want to see him wait again.'], killed: ['We killed him. And then something cried under the floor. I\'ve not been able to write that one down.'], stood: ['We carried water till our arms gave out, and he burned nothing, and he asked the same thing until the last stroke. WHERE.'], burned: ['Every minute. I\'ve written it down twice, and tonight the page is blank. What do we do differently?', 'It burned. I was in it. I\'d rather not be in it again.'] },
  hodge: { touched: ['Aye. I remember it stopped. (He holds one hand up and looks at it. It shakes.) For as long as I was touching it, it stopped.'],
    near: ['I had her *white*. (He says it to his hands.) In front of everybody. It knocked on the shell, and I thought, that\'s me. I did that. Nearly.', 'Brave? I was sweating like a cheese. But it turned over in there. I felt it through the tongs. It *turned over*.'], forge: ['I lit it. First time since spring. (He looks at the forge, and nearly smiles.) We wanted another hour. One more hour.', 'It stopped shivering. You saw. It stopped shivering in *my* fire.'],
    keep: ['Kept it warm, and that\'s all. A kitchen fire\'s a kitchen fire. I stood there knowing what it wanted, and I didn\'t say.', 'He looked at it, and then he looked at my chimney. I swear he did.'], cold: ['He had it, and it was cold, and he curled round it. I\'ve a fire that could have... (He stops.) Well. I have.', 'I know what cold iron sounds like. That\'s what he sounded like.'], killed: ['I made that bolt. It was straight. I wish it hadn\'t been.'], stood: ['Wet boots. Wet everything. And he never wanted the houses.'], burned: ['My nails went. My roof went. Then it was six o\'clock and I had nails again.', 'I remember the heat. I\'m a smith. I shouldn\'t mind heat.'] },
  rusk: { touched: ['It was like bread! It was warm on the *inside!* I\'ve thought about nothing else, and I\'ve only had since six!'],
    near: ['I pumped! In the dark! And I didn\'t look at the dark *once*, because I was looking at that egg!', 'It was tapping along with me! In, out, tap! I nearly had it dancing!'], forge: ['I was there! I was in the smithy at night, with my sleeves up! My father won\'t believe it. He\'s dead. But he wouldn\'t.', 'It stopped shivering! We did that!'],
    keep: ['It sat by my fire all evening, as good as gold! And then he came, and it wouldn\'t wake. I\'ve got the wrong sort of fire.'], cold: ['He was so *careful* with it. I wanted to give him some goose.'], killed: ['We cheered. And then we stopped. I don\'t want to cheer that again.'], stood: ['We did it! Did we do it? I still don\'t know if we did it.'], burned: ['I remember the *goose!* I\'ve cooked that goose before! And then I remember the rest of it.', 'It was very warm. And then it was six.'] },
  midge: { touched: ['I\'ve got a yesterday now. I keep it in my pocket. Nobody else has got one. Well. *You* have.'],
    near: ['It knocked! I knocked back! It was going to come *out*, and then it was stupid six o\'clock.', 'I told it about the dog, and it went *round* in there. It likes the dog.'], forge: ['It stopped shivering when I was telling it about the cow. I think it was listening.', 'It was warmer. I could tell. I had my hand on it longer than anybody.'],
    keep: ['It was asleep. I said wake up, very quietly, and it didn\'t.', 'It\'s the wrong fire. I could have told you. I *did* tell the dog.'], cold: ['He kept looking at it to see if it would move. I do that with caterpillars.'], killed: ['You killed him and it *cried*.'], stood: ['I did forty-one buckets. And he only wanted to know where it was.'], burned: ['Everybody forgot except me. I checked. I asked every single one.', 'It was loud and then it was six.'] },
};
LAST.farthing = { burned: ['The same as you. Goose, dragon, goose. (He shuts his mouth, as if something had got out of it.)'], near: ['I watched from behind the cart. It tapped. I carried that thing a hundred miles, and it never once tapped for *me*.'], forge: ['You put it in a fire, and it was *pleased*. I have been doing everything wrong.'], keep: ['It looked so comfortable. I could have wept. I had another helping instead.'], cold: ['He took it so gently. I was not gentle. I put it in a box.'], killed: ['I stole it, and you killed for it. I hardly know who to apologise to.'], stood: ['Very damp. Very brave. Not, I think, the point.'] };
const WHO = { pike: 'Pike. Captain of the Watch. All of it. The girl under the table is mine, and the dog thinks he is.', hodge: 'Hodge. Smith. Nails, hinges, complaints.', rusk: 'Rusk! Innkeeper! The Patient Goose! The goose is the one on the sign. And the one in the pot.', farthing: 'Tobit Farthing. Merchant. I deal in... portable things. You have one of them on your back.', midge: 'I\'m Midge. I\'m nine. The Captain\'s my mum. I\'m not here.' };
// what each will say of the others, when asked
const ABOUT = {
  midge: { hodge: G => { G.learn('hands'); return 'His hands shake. He\'s not ill. He thinks nobody knows. Say you\'ll help, but say it when there\'s no one there, or he shuts up like a box.'; }, rusk: () => 'It\'s not the goose. It\'s the *dark*. He says "herring" when he means "scared". If somebody stands next to him he\'s all right. I\'ve tested it.', pike: () => 'She\'s my mum. She believes things when they\'re written down and then they happen. You have to do it in that order.', farthing: () => 'He puts things in places and then looks at the places. And he goes white if you say "yesterday".', dragon: () => 'He looks in at windows. If you\'ve lost something you look in all the windows.' },
  pike: { hodge: () => 'Best smith on this road, until spring. Something happened to him, and he won\'t say. I don\'t ask. Maybe somebody should.', rusk: () => 'He\'ll do anything for anybody, as long as somebody\'s standing next to him when it gets dark.', midge: () => 'She\'s mine. She won\'t stay where she\'s put. She\'ll stay where she\'s needed.', farthing: () => 'Merchant. Came in this week. Pays too much and eats too fast.', dragon: () => 'Two hundred years since the last one. Parish bought a siege engine afterwards. *After*.' },
  hodge: { rusk: () => 'Rusk? Good heart. Good arms. Don\'t leave him in the dark.', pike: () => 'She writes things down. If you want her, be right about something.', midge: () => 'That one sees everything. Better hands than mine, and all. (He stops.) Steadier, I mean. Never mind.', farthing: () => 'Never trust a man with clean gloves.', dragon: () => 'Big. Hot. What else do you want?' },
  rusk: { hodge: () => 'Poor Hodge! Not lit that forge since spring. Midge says she knows why, and she won\'t tell *me*.', pike: () => 'The Captain? If she stands up, I stand up. It\'s automatic.', midge: () => 'She\'s under a table. She\'s always under a table. Feed her, if you see her.', farthing: () => 'Lovely appetite! Never sleeps, though. Walks up and down.', dragon: () => 'Grandfather used to leave a plate out for one. Or for a cow. It was never clear.' },
  farthing: { hodge: () => 'The smith? Charming. Do ask him about his fire. Or rather, don\'t.', pike: () => 'The Captain alarms me. She has the look of somebody who *counts* things.', rusk: () => 'A saint. He has never once asked me to pay.', midge: () => 'That child has seen where I put everything I own.', dragon: () => 'I couldn\'t say. (He could.) Large, one hears. Punctual.' } };
const GREET = { pike: ['Evening. What is it?', 'You want something. People with crates always do.'], hodge: ['Hm. Evening.', 'If you\'re selling, no. If you\'re buying, also no.'], rusk: ['Good evening! Sit! Goose?', 'Come in, come in! You look like you\'ve carried something!'], farthing: ['Good evening, good evening. What a very *ordinary* evening.', 'Charmed.'], midge: ['Hello. I\'m not here.', 'Hello. You\'re the one with the box.'] };
const THANKS = { pike: ['Don\'t thank me. Do something.', 'Hm. (She nearly smiles. She writes down that she didn\'t.)'], hodge: ['Don\'t go on about it.', 'Aye, well.'], rusk: ['Oh, get away with you! Goose?', 'You\'ll set me off!'], farthing: ['You are too kind. Nobody has been, lately.'], midge: ['You\'re welcome. What next?', 'I *know*.'] };
const GOOSE = ['Would he? He\'d *eat* it! (He laughs, and then he doesn\'t.) It isn\'t the goose. It\'s dark out there later, and I\'d be on my own in it. If it was you beside me, all night, I\'d come.', 'The goose is all right. I\'m the one who isn\'t. Would you stay next to me?'];
// the same thing asked twice is answered twice, and not in the same breath
export const TOLD = { pike: ['I\'ve said.', 'Same answer.', 'Ask me something new.'], hodge: ['Told you.', 'It\'s not changed.', 'Third time of asking.'], rusk: ['Like I said!', 'I\'ll say it again, I don\'t mind!', 'Still the same, I\'m afraid!'], farthing: ['As I say.', 'I can only repeat myself, dear friend.', 'Once more, then.'], midge: ['I *said*.', 'You asked me that already.', 'It\'s the same as before.'] };

const PLACE_OF = { pike: 'Pike', hodge: 'Hodge', rusk: 'Rusk', farthing: 'Farthing', midge: 'Midge' };
// One sentence to one person. -> { line, why } or null when there is nothing here code knows (then: the menu's subjects, the model)
export function respond(G, id, r) {
  const { L, K } = G, n = k => G.count(k + '_' + id), work = r.asks;
  if (r.topic === 'whynot') return { line: whyNot(G, id), why: 'whynot' };
  if (r.topic === 'goose' && id === 'rusk') return L.key.rusk || L.crew.rusk ? null : { line: pick(GOOSE, n('goose')), why: 'goose' };
  if (r.topic === 'company' && id === 'rusk' && !L.key.rusk) { L.key.rusk = true; L.ruskHid = false; const then = work.find(a => !a.who); if (then) { const line = ask(G, id, then); return { line: 'With *you?* All night? Oh, well, then! ' + line, why: 'company' }; } return { line: 'Will you? All of it? (He takes his apron off. He puts it on again.) It\'s not cowardice, it\'s *stock-taking*. But with two of us it would just be... standing. I can stand.', why: 'company' }; }
  if (r.topic === 'touch' && id !== 'dragon') return G.player.egg ? (L.touched?.[id] ? { line: { pike: 'I have. I can still feel it.', hodge: '(He puts his hand on it again. The hand stops.) ...Aye.', rusk: 'Again? Can I? (He can.)', midge: 'I *have*. It knows me now.', farthing: 'Once was enough.' }[id], why: 'touched' } : id === 'farthing' ? { line: 'I have touched it once already, dear friend. With my bare hand. (He puts his gloves back on.) That is rather the trouble.', why: 'touch' } : { line: G.touch(id), why: 'touch' }) : work.length ? null : { line: { pike: 'Touch what? You\'re not holding anything.', hodge: 'Touch what? Bring it here, then.', rusk: 'Touch what? Is it hot?', midge: 'I would! You have to *bring* it.', farthing: 'I\'d rather not. And you haven\'t got it.' }[id], why: 'no egg' };
  // two people in one sentence: the one spoken to passes it on
  if (work.length) {
    const mine = work.filter(a => !a.who || a.who === id), theirs = work.filter(a => a.who && a.who !== id), lines = [];
    let first = mine.find(a => a.job) || mine[0]; if (first) lines.push(ask(G, id, first)); for (const a of mine.filter(a => a !== first && a.job && L.crew[id] && CAN[a.job]?.includes(id) && L.plan === a.plan)) ask(G, id, a);
    for (const a of theirs) { const done = G.relay(id, a.who, a); if (done) lines.push(done); }
    return { line: lines.join(' '), why: 'work' };
  }
  if (r.stop && (L.plan === 'fight' || /fight|shoot|weapon|bell/.test(r.text || ''))) { if (L.plan === 'fight') { G.unplan(); return { line: { pike: 'Not fighting, then. (She wipes the slate with her sleeve.) What instead? He\'ll be here at midnight either way.', hodge: '(He puts the hammer down at once.) Good. What are we making, then?', rusk: 'Oh, thank goodness. What do we do instead?', midge: 'Good. I didn\'t like it. What\'s the new one?', farthing: 'I do so agree.' }[id], why: 'stop' }; } return { line: { pike: 'I\'m not fighting anybody. I\'ve got one sword and a dog. What do you want *instead?*', hodge: 'I never said I would.', rusk: 'Fight! Me!', midge: 'I only bite.', farthing: 'Perish the thought.' }[id], why: 'stop' }; }
  if (r.topic === 'remember') return id === 'farthing' && !K.facts.farthing ? null : { line: lastNight(G, id), why: 'remember' };
  if (r.topic === 'believe' && T.BELIEVES[id]) return { line: T.BELIEVES[id][Math.min(2, L.belief[id])], why: 'believe' };
  if (r.topic === 'stole') return { line: pick(K.facts.farthing ? ['I did. It was on a hill, by itself, and I thought: nobody is looking. Somebody was looking. (He turns his hat round and round.) What can I carry?', 'Yes. You may say it as often as you like. I say it every night at about ten to twelve.'] : ['Stole? My dear porter. I *acquired* it. (He has gone white round the edges.) Is it warm? It isn\'t warm, is it.', 'One finds a thing on a hill. One picks it up. It is only afterwards that there turns out to be a word for it.'], n('stole')), why: 'stole' };
  if (r.topic === 'lend') return { line: id === 'hodge' ? (L.tongs ? 'You\'ve *got* them. They\'re in your hand.' : pick(['Tongs are on the bench. Take them. Bring them back. Nobody ever brings them back.', 'On the bench, by the wall. Go on.'], n('lend'))) : L.tongs ? 'You\'re holding some.' : { pike: 'Hodge has tongs. They\'re on his bench, at the smithy.', rusk: 'Not here! Hodge has tongs, on his bench!', midge: 'Hodge\'s bench. He won\'t mind. He\'ll say he minds.', farthing: 'What would you want with *tongs?* (He has gone rather pale.)' }[id], why: 'lend' };
  if (r.topic === 'whoare') return { line: WHO[id], why: 'who' };
  if (r.topic === 'whereis' && r.about && r.about !== 'dragon') return { line: G.whereis(id, r.about), why: 'where' };
  if (r.topic === 'about' && ABOUT[id]?.[r.about]) return { line: ABOUT[id][r.about](G), why: 'about' };
  if (r.topic === 'hottest' && (id === 'hodge')) { G.learn('forge'); return { line: L.forge.lit ? 'This one, when it\'s *white*. Not red: any fool can do red. Somebody on the bellows, somebody on charcoal, two hours of it, and you could bend the moon.' : 'Mine. When it\'s white. Not red: any fool can do red. Somebody on the bellows, somebody fetching charcoal, two hours, and you could bend the moon. (He looks at the cold forge.) Could.', why: 'hot' }; }
  if (r.topic === 'help') { if (L.plan && !L.crew[id]) return { line: ask(G, id, { plan: L.plan }), why: 'work' }; if (L.crew[id]) return { line: pick(ALREADY[id], n('already')), why: 'work' }; return { line: pick({ pike: ['Help you with what? Say it in one breath.'], hodge: ['With what? If it\'s heavy, no. If it\'s hot, say so.'], rusk: ['Of course! With what?'], midge: ['Yes! What\'s my job?'], farthing: ['In principle. With what, in practice?'] }[id], n('help')), why: 'help' }; }
  if (r.topic === 'thanks') return { line: pick(THANKS[id], n('thanks')), why: 'thanks' };
  if (r.topic === 'greet' && r.plain) return { line: pick(GREET[id], n('greet')), why: 'greet' };
  return null;
}
// "Can you send Rusk to the bellows?": a messenger, who tells you how it went
export function relayLine(G, from, to, a, ok) {
  const them = PLACE_OF[to]; if (from === 'hodge') return ok ? `${them}! You heard! (He has a voice, when he wants one.)` : `I'm no messenger. Ask ${them} yourself.`;
  return ok ? { pike: `${them}! ${{ bellows: 'Bellows! Now!', coal: 'Charcoal! Now!', sit: 'With the egg! Off you go!', forge: 'Get that fire lit!' }[a.job] || 'With us! Come on!'}`, rusk: `I'll shout! ${them.toUpperCase()}!`, midge: `I'll tell ${to === 'midge' ? 'me' : them}! I'm fast! (She is already shouting.)`, farthing: `${them}! One is *wanted*, I believe!` }[from]
    : { pike: `I've asked. ${them} says no. Try it yourself, and find out why.`, rusk: `I don't think ${them} will. You'd better ask.`, midge: `${them} won't, for me. You ask.`, farthing: `I fear ${them} takes no orders from me.` }[from];
}

// ---------------------------------------------------------------- a model sorts what code could not place
const KINDS = { hatch: 'hatch the egg, wake the baby, put the egg in the smith\'s fire', forge: 'light the smith\'s forge, make the fire very hot', bellows: 'pump the bellows, blow air on the fire', coal: 'fetch charcoal or anything to burn', sit: 'sit with the egg, sing to it, look after it', keep: 'keep the egg warm by the inn fire, give it back to the dragon', water: 'carry water, wet the roofs', fight: 'fight or shoot the dragon', touch: 'put a hand on the egg', hands: 'kind words or help for his shaking hands', company: 'promise to stay next to him so he is not alone', remember: 'about what happened last night', whynot: 'ask why not, or what would change their mind', help: 'ask for help without saying with what', stop: 'do not fight, stop the weapon', none: 'anything else: chat, a joke, a question, a remark' };
export function sortPrompt(text, id, { plan = null, lit = false } = {}) {
  return [{ role: 'system', content: 'You sort what a porter says to a villager. Answer with one JSON object only.' }, { role: 'user', content: `The villager is ${T.NAMES[id]}. ${plan ? `Tonight's plan: ${PLANS[plan].name}.` : 'There is no plan yet.'} The forge is ${lit ? 'burning' : 'cold'}.
"want" is one of:
${Object.entries(KINDS).map(([k, v]) => `${k} (${v})`).join('\n')}
"who" is the person who should do it: pike, hodge, rusk, midge, farthing, or null for the one spoken to.

"get that big leather thing wheezing" -> {"want":"bellows","who":null}
"have the innkeeper bring us something to burn" -> {"want":"coal","who":"rusk"}
"let's see that chimney smoke like it used to" -> {"want":"forge","who":null}
"she's only small, don't leave her on her own in there" -> {"want":"sit","who":null}
"nobody minds that they tremble" -> {"want":"hands","who":null}
"nice weather we are having" -> {"want":"none","who":null}
"how long have you had that fire?" -> {"want":"none","who":null}

"${String(text).replace(/"/g, "'").slice(0, 240)}" ->` }];
}
export function parseSort(answer, text) {
  const m = String(answer || '').match(/\{[\s\S]*?\}/); if (!m) return null; let o; try { o = JSON.parse(m[0]); } catch { return null; }
  const k = String(o.want || '').toLowerCase(), who = PEOPLE.includes(o.who) ? o.who : null; if (!KINDS[k] || k === 'none') return null;
  const r = { asks: [], stop: k === 'stop', topic: null, about: null, name: null, all: false, q: false, by: 'model' }, b = String(text).toLowerCase().replace(FILLER, '');
  if (['hatch', 'keep', 'water', 'fight'].includes(k)) { if (TELL.test(b) && !ASK.test(b)) return null; r.asks.push({ who, plan: k, job: null }); }
  else if (['forge', 'bellows', 'coal', 'sit'].includes(k)) { if (TELL.test(b) && !ASK.test(b)) return null; r.asks.push({ who, plan: 'hatch', job: k }); }
  else if (k !== 'stop') r.topic = k;
  return r;
}
