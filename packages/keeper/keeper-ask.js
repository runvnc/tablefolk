// keeper-ask.js: what a whole line to a kobold asks for (2026-12-19). keeper-plan.js readOrder reads one order; this reads the line:
// two requests in it, a trap, a place named in one sentence and meant in the next, a nudge ("well? what are you waiting
// for?"), and above all whether the line MAY be an order. The rule: a kobold never sounds like a yes unless there is a
// mark. When a line may be an order and nothing was understood, it says so and offers the likeliest work as one click.
// No game in it: tools/keeper-ask-test.mjs.
//   readLine(text, { places }) -> { work, orders: [{ intent, sure, why, known, said }], maybe, nag: null | { kind }, likely: intent | null }
//   agrees(reply, line) -> true when a reply sounds like a yes to work (it is not said then)
import { whereIn } from './keeper-where.js';
import { unpraised, readOrder, nearIn, kindIn } from './keeper-plan.js';
import { ROOM_WORDS } from './keeper-words.js';

const norm = s => String(s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const N = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
export const same = (a, b) => !!a && !!b && a.act === b.act && (a.kind || '') === (b.kind || '') && (a.act === 'room' || (a.near || a.to || '') === (b.near || b.to || ''));

// "three squares each way" is a size, no way to anywhere
const sizes = t => t.replace(/\bbed-room/g, 'bedroom').replace(/\b(?:(?:a|one|tiny|quick|small|little|just|silly) )*questions?(?: for [^:,.?!]{2,30})?\s*[:,]\s*/g, '').replace(/\b(\d|one|two|three|four|five|six|seven|eight|nine) (?:squares?|tiles?|paces?|steps?)?\s*(?:on |in )?(?:each|every|both|either|a|all)\s*(?:ways?|sides?|directions?)\b/g, (_, n) => `${N[n] || n} by ${N[n] || n}`);
// "That purple thing is walled in. Can you knock through to it from the furnace?": it is the purple thing
function pronouns(t, places) {
  const m = t.match(/\b(to|through|into|towards?|reach|for|at|open)( to)? (it|there|that|them)\b(?! (?:is|was|way|place|big|\w+ing)\b)/); if (!m) return t;
  const near = nearIn(t.slice(0, m.index), places); if (!near) return t;
  return t.slice(0, m.index) + `${m[1]}${m[2] || ''} the ${String(near).replace(/_/g, ' ')}` + t.slice(m.index + m[0].length).replace(/\bfrom (?:the |our )?[a-z ]{3,20}?(?=$|[,.;!?])/, '');
}

// ---- traps: the workshop makes them, a kobold sets them where it is told
const TRAP = /\b(?:(?:bear |spike |man |booby )?traps?|snares?|spikes|(?:something|anything|a thing|a bit of something) (?:\w+ ){0,2}?(?:nasty|sharp|pointy|unpleasant|painful|spiky|horrid|horrible|snappy|bitey)|(?:nasty|sharp|spiky|pointy) (?:surprise|thing|something|pit|hole))\b/;
export function readTrap(t, places) {
  const m = t.match(TRAP); if (!m) return null;
  if (/\b(?:room|workshop|work ?room|factory|shop|den|shed|place|somewhere|space|corner)\b[^.!?]{0,20}\b(?:for|to|that|where)\b[^.!?]{0,14}\b(?:mak|build|craft|produc|invent|tinker|work on)\w*/.test(t) || /\b(?:mak(?:e|es|ing)|craft(?:s|ing)?|produc\w+|build(?:s|ing)?) (?:more |some |us |me |nasty |spike )*(?:traps|spikes)\b(?! (?:in|at|by|near|on|for|where|outside|along)\b)/.test(t) || /\btrap (?:room|factory|shop|workshop)\b/.test(t)) return null;
  if (/\btrap[- ]?mak\w+/.test(t) || ROOM_WORDS.workshop.test(t) && !/\btraps?\b (?:in|at|by|near|on|for|where|outside|along|inside|before|behind|just|right|next|close|under|between|across|after|beside)\b/.test(t)) return null;   // (a workshop, where traps are made)
  if (/^(?:\W|so|well|hey|and)*(?:how|what (?!about|we need)|who|when|why (?!don'?t|not)|is |are |do |did |does |have (?:you|we)|where (?:is|are|did)|it'?s a trap|that'?s a trap|i (?:hate|love|like|fell|stepped|heard))/.test(t)) return null;
  const n = (t.slice(0, m.index).match(/\b(\d|two|three|four|five|a few|some|several|lots of|a couple of)\s+(?:\w+ )?$/) || [])[1], count = n ? N[n] || +n || ({ 'a couple of': 2 })[n] || 3 : 1;
  const bare = x => x.replace(/\btraps?\b|\bspikes?\b/g, ' '), near = nearIn(bare(t.slice(m.index + m[0].length)), places) || nearIn(bare(t.slice(0, m.index)), places);   // ("traps" is also what a workshop is for: "two traps at the front gate" went to the workshop)
  return { intent: { act: 'trap', near: near || places.find(p => p.kind === 'hero_gate')?.id || 'hero_gate', n: Math.min(5, count) }, sure: true, why: '', known: { near }, work: true };
}

// ---- may this line be an order at all? Anything that asks, offers, wishes or sends; a question of fact or a remark does not
const REMARK = /^(?:\W|omg|lol|honestly|so|well|ha|oh|ah|hey|hi|hello|haha|lol|wow|and|but|snag|tibb|mook)*(?:(?:do|does|did|are|is|can|would) (?:kobolds?|goblins?|heroes|gnolls?|orcs?|dwarves|you lot|you guys|you|they)(?: (?:even|actually|really|ever|all))* (?:like|eat|sleep|love|hate|want|know|think|feel|mind|get|dream|drink|have (?:a|any)|believe|enjoy|care)|why (?!don'?t|not|is(?:n'?t)? (?:nothing|nobody)|are(?:n'?t)? (?:you|we))|what(?!'?s needed| we need| i want| i need| about| if| are you waiting)|who|whose|when(?! the| they| you| it)|where(?= (?:is|are|did|do|does|were|was)\b)|how (?!about)|is (?!there any (?:chance|way))|are |was |were |did |do (?:you|the|they|we|i) |does |have (?:you|we|they)|has |(?:can|could|may|should|shall|must) (?:i|kobolds|goblins)(?:n'?t)? (?!have|get|ask)|i (?:heard|saw|think|thought|dreamt|dreamed|dreamt|remember|love|hate|bet|know|was|am|used|once|never|always|wonder|had|can'?t believe)|i'?m (?!waiting|going to need|after)|(?:you|u)(?: guys| lot| all| two)? (?:are|r|were|is)\b|you(?:'?ve| have|'?re| are| did| said| told| dug| built| look| smell| seem| remind| must be)|my (?:mother|mum|father|dad|uncle|aunt|brother|sister|cousin|gran\w*|back|feet|friend)|good (?:morning|evening|night|work|job|digging|lad|boy|girl)|nice (?:work|job|digging|claws|scales|to meet)|well done|thank|thanks|cheers|that(?:'?s| was| is)|this is|it(?:'?s| was| is)(?! time)|those|these)/;
const CUES = /\b(?:if you|if one of you|for you if|in (?:it|this) for you|deal|promise|bargain|swap|trade|reward|bonus|raise|please|pls|plz|off you (?:go|pop|trot)|get (?:to work|going|on with|cracking|busy|digging|moving|me|us|the|that|those|rid)|go (?:and|get|on|fetch|for|dig|make)|how about|what about|fancy|would be (?:nice|lovely|good|great|grand|handy|useful)|wouldn'?t it|wish|if only|i'?d (?:like|love|kill|give|pay)|we(?:'?d| would| could| should| must| need| want| ought| lack| have no| are out of| haven'?t)|(?:we|i|they|you)(?:'?ll| will) (?:need|want|be wanting)|(?:i|they|everyone|somebody|someone) (?:need|want|needs|wants|require|demand|could (?:do with|use)|must have|deserves?)|should|must|ought|let'?s|can (?:you|we|somebody|someone|one of you)|could (?:you|we|somebody|someone|one of you)|would (?:you|somebody|one of you)|will (?:you|somebody|one of you)|why (?:don'?t|not)|time (?:to|for|we|you)|your (?:job|task|orders?|mission)|i (?:order|command|demand|expect|require|want|need)|don'?t just stand|make yourself|be a (?:dear|love|good|darling)|there'?s a good|see to|sort (?:out|it)|hop to|chop chop|quick|hurry|now then|next|first|right then|both (?:bits|of them)|all of (?:it|them)|start|begin|any chance|mind (?:dig|mak|build|clear|put|open|gett|do)\w*|missing|lacking|nowhere to)\b/;
const WORKISH = /\b(?:dig\w*|dug|mine|mining|tunnel\w*|build\w*|buil[dt]|mak(?:e|ing) (?:me|us|a|an|the|some|room|space)|put|place|bash|smash|break|knock|hack|carve|clear|open(?: up)?|hollow|burrow|chisel|pick(?:axe|s)?|shovel|excavat\w*|chip|construct|set up|knock up|rustle up|whip up|fetch|grab|collect|haul|bring|gold(?:en)?|shin(?:y|ies)|glitter\w*|sparkl\w*|glow\w*|glint\w*|nuggets?|veins?|ore|rock|rocks|wall|walls|stone|room|rooms|hole|way through|passage|path|corridor)\b/;
// ---- a nudge about what was asked before
const NAG = /\b(?:what(?:'?s| is| are| r) (?:\w+ ){0,3}?(?:waiting|the hold ?up|the delay|keeping you|taking so long|holding)|why (?:is|are|has|have)(?:n'?t| not)? (?:\w+ ){0,2}?(?:nothing|nobody|no ?one|you|we|it|that|this|anyone|anybody) (?:\w+ ){0,2}?(?:happen\w*|moving|mining|building|at (?:it|the|that|my)|on (?:it|the|that|my)|digging|started|working|standing|done|finished|begun|doing|still|ready|built)|still waiting|i'?m waiting|waiting (?:here|for you)|get on with it|get a move on|are you (?:\w+ )?(?:going to|gonna|even|actually|deaf|asleep|listening)|(?:how|hows|how'?s|how is|how are) (?:\w+ ){0,5}?(?:coming (?:along|on)|going|getting on|progress\w*|doing with)|any (?:progress|news|luck|update)|have (?:you|they|we) (?:\w+ )?(?:started|begun|finished|done|got|dug|built|made)|did you (?:\w+ )?(?:start|finish|do|dig|build|make|get|hear)|(?:is|are) (?:\w+ ){1,5}?(?:done|ready|finished|built|dug|started) ?(?:yet)?|(?:done|finished|ready|started|there) yet|nothing(?:'?s| is| has)? (?:happen\w*|moving|changed|moved)|where(?:'?s| is| are) (?:my|the|our) (?:\w+ ){1,4}?(?:i (?:asked|ordered|wanted)|you promised)|you (?:said|promised) you(?:'?d| would)|i (?:already )?(?:asked|told|said) (?:you|for|to)|as i (?:said|asked)|today,? please|this (?:week|century|year)|chop chop|hurry up|snap to it|look lively|stop (?:standing|staring|dawdling|slacking)|don'?t just stand|how (?:much )?long(?:er)?|when (?:will|is|are) (?:\w+ ){1,4}?(?:done|ready|finished|be|start)|just standing|supposed to (?:be|have)|should(?:'?ve| have) been|(?:hours?|ages|minutes|days?) ago|tak(?:ing|es|en) (?:so long|for ?ever|ages|too long))\b|^\W*(?:well|and|so|hello|oi|ahem|snag|tibb|mook)?\W*(?:well|so|and|now|go|go on(?: then)?|come on(?: then)?|move|today|anytime|any time|hello|get digging|start|quickly|hurry)\W*[.!?]*$/;

// ("a dorm, and also gold near the back wall": a part that is no order by itself, beside one that is)
function goldBit(b, places) {
  b = b.replace(/^\W*(?:(?:please|now|and|then|also|oh|you|lads|boys|somebody|someone|one of you|the (?:rest|others?)|(?:can|could) (?:you|someone|somebody)) )*(?:send|have|get|let|put|tell|set) (?:(?:some|any)(?:one|body)|one of (?:you|them|the kobolds|your lot)|a kobold|(?:the )?others?|the rest|two of you|snag|tibb|mook|fidget|grot|scrap|wick)(?: else)? (?:on |to |for |after |at |off to |out for |onto )?(?:get |fetch |dig |mine )?/, '');
  if (REMARK.test(b) || kindIn(b) || !/^\W*(?:(?:some|the|that|all the|more|any|dig|get|mine|fetch|grab) ){0,3}(?:gold|shinies|nuggets|ore)\b(?! (?:first|last|is|was|bed|one|in it|goes)\b)/.test(b)) return null;
  const s = (b.match(/\b(north|south|east|west)\b/) || [])[1];
  return { work: true, sure: true, why: '', known: {}, intent: { act: 'gold', near: nearIn(b, places) || 'heart', side: s ? s[0] : null } };
}

export function readLine(text, opt = {}) {
  text = unpraised(text);
  const W = whereIn(text, opt.places || []), r = readLine1(W.notNear || W.wall || W.text !== String(text).replace(/\s+/g, ' ').trim() ? W.text : text, opt);
  if (W.notNear || W.wall) { const cave = (opt.places || []).find(p => p.kind === 'cavern')?.id || null, put = i => i?.act !== 'room' || i.error ? i : { ...i, ...(W.notNear ? { notNear: W.notNear, near: i.near === W.notNear ? null : i.near } : {}), ...(W.wall ? { wall: W.wall, near: i.near && i.near !== W.notNear ? i.near : cave, side: null, corner: null } : {}) }; for (const o of r.orders) o.intent = put(o.intent); r.likely = put(r.likely); }
  return r;
}
function readLine1(text, { places = [] } = {}) {
  const t0 = norm(text).replace(/ (?:n|&|an|nd|\+) (?=(?:also|then|make|dig|build|put|get|mine|a |some |the |tell|send)\b)/g, ' and ').replace(/\bif (?:there'?s|theres|there is|we(?:'ve| have)(?: got)?|i(?:'ve| have)(?: got)?) (?:any |some |enough |still )*(?:money|gold|room|coins?|cash)(?: (?:left(?: over)?|over|still|for it))?,? ?/g, ''), t = pronouns(sizes(t0), places), none = { work: false, orders: [], maybe: false, nag: null, likely: null }; if (!t) return none;
  const TWO = /,?\s+(?:and then|and also|then also|oh and|as well as|and after that|after that|plus|\+|and|then|also)\s+(?!(?:a half|so on|out|up|down|over|through|the )\b)|,\s+/;
  // ("To the purple portal!", "Onwards to the portal": a way there is meant, or feet: asked, not cheered)
  const toward = t.match(/^\W*(?:(?:right|now|ok|okay|quick|quickly|lads|boys|onwards?|forward|off|straight|next|and|then|everyone|all|go|on|let's go)[\s,!]+)*(?:to|for|towards?) (?:the |that |our )?([a-z' -]{3,30})[!.\s]*$/), goal = toward && nearIn(toward[1], places); if (goal && ['portal', 'hero_gate', 'cavern'].includes(places.find(p => p.id === goal)?.kind)) return { ...none, work: true, maybe: true, orders: [{ work: true, sure: false, why: 'talk?', known: { to: goal }, intent: { act: 'tunnel', to: goal } }], likely: { act: 'tunnel', to: goal } };
  // ("another vein as well", "and more gold")
  const more = !kindIn(t) && /^\W*(?:(?:and|now|ok|okay|then|also|plus|right|good|great|well done|lads|boss)\W+)*(?:(?:some |even |a bit )?more gold|another (?:gold )?(?:vein|seam)|(?:the )?next (?:gold )?(?:vein|seam)|one more (?:vein|seam)|gold)\b/.test(t) && !/\?/.test(t) ? { act: 'gold', near: nearIn(t, places) || 'heart', side: null } : null; if (more && !readOrder(t, { places }).sure) return { ...none, work: true, maybe: true, orders: [{ work: true, sure: true, why: '', known: {}, intent: more }], likely: more };
  const trap = readTrap(t, places); if (trap && !t.split(TWO).some(b => !TRAP.test(b) && readOrder(b, { places }).intent)) return { ...none, work: true, orders: [trap], maybe: true };
  const read = x => readTrap(x, places) || readOrder(x, { places }), whole = read(t), got = [], sentences = t.split(/(?<=[.!?;])\s+|\s+-+\s+/).filter(x => /[a-z]/.test(x));
  // (each sentence by itself, and in it what "and", "then", "also", a comma part)
  let place = null;
  const usable = r => r.work && r.intent && !r.intent.error && r.intent.act !== 'cannot';
  for (const s of sentences) {
    const r = read(s), bits = s.split(TWO).filter(x => /[a-z]/.test(x));
    const own = bits.length > 1 ? bits.map(b => { const r = read(b); return { b, r: usable(r) ? r : goldBit(b, places) || r }; }).filter(x => usable(x.r) && x.r.intent.act !== 'dig') : [];
    const kinds = own.filter((x, i) => own.findIndex(y => same(y.r.intent, x.r.intent)) === i);
    if (kinds.length > 1 && (usable(r) || r.work || kinds.some(x => x.r.sure))) { for (const x of kinds) got.push({ ...x.r, sure: x.r.sure || r.sure || kinds.some(y => y.r.sure) }); }
    else if (usable(r)) got.push(r); else if (!r.work || !r.intent) { const n = /^\W*(?:in|by|near|next to|beside|over|on|at|inside|somewhere|both)\b/.test(s) && nearIn(s, places); if (n) place = n; }
  }
  const many = got.filter((x, i) => got.findIndex(y => same(y.intent, x.intent)) === i);
  if (place) for (const x of many) if (x.intent.act === 'room' && !x.intent.near) x.intent = { ...x.intent, near: place };
  let orders = many.length > 1 ? many.slice(0, 4) : whole.work && (whole.sure || !many.length) ? [whole] : many;
  // (two sentences of which one is a landmark or chatter: the whole line read surely wins over an unsure part)
  if (orders.length > 1 && whole.sure && orders.some(x => !x.sure) && usable(whole)) { const sure = orders.filter(x => x.sure); orders = sure.length > 1 ? sure : [whole, ...orders.filter(x => !same(x.intent, whole.intent))]; }
  if (!orders.some(o => o.sure) && sentences.every(x => REMARK.test(x))) orders = [];   // (questions and remarks, nothing sure: talk)
  // ("the glowy gold just right of the furnace. Both bits. Off you go": sent on their way, it is an order)
  if (orders.length === 1 && !orders[0].sure && usable(orders[0]) && orders[0].why === 'talk?' && /\b(?:off you (?:go|pop|trot)|get (?:to it|on with it|cracking|digging|going)|hop to it|chop chop|go on then|at once|right away|there'?s a good)\b/.test(t)) orders = [{ ...orders[0], sure: true, why: '' }];
  // ("hollow out a little room for the prisoners": a hole was understood, and a room was meant: offered as the room)
  if (orders.length === 1 && !orders[0].sure && orders[0].intent?.act === 'dig' && kindIn(t)) orders = [{ ...orders[0], intent: { act: 'room', kind: kindIn(t), w: 3, h: 3, near: null, side: null } }];
  // ("a treasury room on the east side": a side with no place is a side of the cave)
  { const m = t.match(/\b(?:on|to|in|at|by) the (?:far )?(north|south|east|west|left|right)(?:ern)?(?:[- ]?hand)?(?: side| end| part| wall)?\b(?! (?:of|corner|side of))/), cave = m && places.find(p => p.kind === 'cavern'); if (cave) for (const o of orders) if (o.intent?.act === 'room' && !o.intent.near && !o.intent.side && !o.intent.corner) { o.intent.near = cave.id; o.intent.side = { north: 'n', south: 's', east: 'e', west: 'w', left: 'w', right: 'e' }[m[1]]; } }
  // ("on the far side from the dormitory", "as far from the beds as you can")
  { const m = t.match(/\b(?:far(?:thest|ther|ther away)?|furthest|further|away|opposite)(?: (?:side|end|away|corner))? from (?:the |my |our )?([a-z ]{3,24})/), far = m && nearIn(m[1], places), cave = places.find(p => p.kind === 'cavern'); if (far && cave) for (const o of orders) if (o.intent?.act === 'room') o.intent = { ...o.intent, far, near: cave.id, side: null, corner: null }; }
  const work = orders.length > 0, nag = !orders.some(o => o.sure && usable(o)) && NAG.test(t) ? { kind: kindIn(t) } : null;
  // the likeliest thing meant, by its nouns alone (offered, never done unasked)
  const asking = sentences.filter(s => !REMARK.test(s)), cue = CUES.test(t) || asking.some(s => /^\W*(?:the|that|those|all|some|both|more|a|an|one|another)\b/.test(s) && WORKISH.test(s)), body = asking.join(' ');
  const maybe = work || !!nag || asking.length > 0 && (cue || WORKISH.test(body)) || /\b(?:if you|deal)\b/.test(t) && WORKISH.test(t);
  let likely = orders.find(o => o.intent && usable(o))?.intent || null;
  if (!likely && maybe) {
    const src = body || t, near = nearIn(src, places), side = (src.match(/\b(north|south|east|west|left|right|above|below|under)\b/) || [])[1], kind = kindIn(src), at = places.find(p => p.id === near);
    const S = { north: 'n', above: 'n', south: 's', below: 's', under: 's', east: 'e', right: 'e', west: 'w', left: 'w' };
    if (kind) likely = { act: 'room', kind, w: 3, h: 3, near: at && at.kind !== kind ? near : null, side: null };
    else if (/\b(?:gold(?:en)?|shin(?:y|ies)|glitter\w*|sparkl\w*|glint\w*|gleam\w*|glow(?:y|ing|s)?|nuggets?|veins?|ore|coins?|treasures?|riches|yellow|money|cash|loot)\b/.test(src)) likely = { act: 'gold', near: near || 'heart', side: side ? S[side] : null };
    else if (at && ['portal', 'cavern', 'hero_gate'].includes(at.kind)) likely = { act: 'tunnel', to: near };
  }
  return { work, orders, maybe, nag, likely };
}

// does a reply sound like a yes to work? Only a line with no work in it is answered by a model at all, and what it says must not
// sound like this ("Digging! Digging!", "sounds like a grand deal", 2026-12-19: three times in the first four minutes)
const YES = /^\W*(?:(?:oh|ooh|ah|heh|squeak\w*|yap\w*|yip)\W+)*(?:yes|yep|yeah|yup|aye|ok|okay|sure|of course|right(?: away| ho| you are)?|deal|done|certainly|absolutely|gladly|agreed|very well|at once|no problem|as you|for you, boss|you got it|consider it|say no more|on it|understood|will do)\b|^\W*work\b\W/i;
const DOES = /\b(?:deal|it'?s a deal|agreed|on (?:it|my way|our way|the job|the case)|right away|at once|will do|got it|you got it|straight away|immediately|consider it|as you (?:wish|command|say|like)|coming (?:right )?up|(?:i|we)(?:'?ll| will| shall|'?m going to| am going to|'?re going to| are going to| can| gonna|'?m gonna)\b(?! (?:never|not|always|remember|miss|eat|sleep|tell|say|think|be (?:happy|honest|sad|fine|good)|only))|(?:i'?m|we'?re|i am|we are|already|busy|start(?:ing)?|begin\w*|keep|back to) ?(?:\w+ )?(?:digging|building|working|starting|marking|mining|tunnell?ing|fetching|making|clearing|work)|digging[!.,]|dig,? dig|claws (?:are )?ready|ready to (?:dig|work|build|start)|let'?s (?:dig|build|go|get|make|start)|off (?:i|we) go|sounds (?:like a )?(?:\w+ )?(?:deal|good|great|grand|fair|fine|plan)|waiting for (?:the boss|you|orders) to|where (?:to|shall|should|do) (?:i |we )?(?:start|dig|begin))\b|\bdigging!/i;
export function agrees(reply, line = '') {
  const r = String(reply || ''), q = norm(line), opinion = /\b(?:do|are|did|is|was|were|have|has|would) (?:you|it|he|she|they|the|that|this|your)\b[^.!]*\?/.test(q) && !CUES.test(q);
  return DOES.test(r) || YES.test(r) && !opinion;
}
