// promise-core.js: what a player asks of a character, in words -> a small task record, with no game in it and no
// Keeper in it (keeper-promise.js carries the tasks out; tools/promise-test.mjs runs this in Node).
//
//   ctx = { self: 'grub', me: 'the keeper',
//           people: [{ id, names: ['goblin', ...], side: 'own' | 'foe' }],     (self left out)
//           places: [{ id, label, names: ['heart', ...], missing? }],          (missing: known, not built yet)
//           things: ['skull', 'bone'] }                                        (what lies about and can be carried)
//   readTask(text, ctx) -> what the words ask, read by code:
//       { do: 'task', tasks: [task, ...], all? }      (one after the other; all: "everyone, ...")
//       { do: 'stop', act?, place?, who? }            (leave off: everything, or that)
//       { do: 'not', act, ... }                       ("don't guard the heart")
//       { do: 'cannot', why, word }                   (why: 'dig' 'where' 'who' 'friend' 'when' 'relay' 'item' 'leave')
//       { do: 'unclear' }                             (it asks for something; a model may know what)
//       null                                          (talk)
//   task: { act, place?, who?, places?, item?, to?, toWho?, show?, when?, until?, mins? }
//       act: guard patrol follow go fetch train study craft rest eat attack hide idle show tell (who: to whom; say: 'joke' | 'hello' | 'sorry' | 'thanks' | the words)
//       when: 'heroes' | 'night' | 'day' | 'hungry' | 'tired'   (kept, and done each time it is so)
//       until: 'heroes' | 'clear' | 'night' | 'day'; mins: game minutes
//   readPromise(line, ctx) -> the task a character's own words promise ("I'll guard the heart!"), or null
//   modelPrompt(text, ctx) / parseModel(answer, ctx) -> the same shapes from a model's JSON
//   describe(task, ctx, 'do' | 'ing') -> "guard the heart when heroes come" | "guarding the heart"
//   mayAsk(text, ctx) -> plain talk a model should look at: it may be an indirect request
//   agrees(line) / refuses(line): does a spoken line say yes / no (a model's reply checked against the decision)
export const ACTS = ['guard', 'patrol', 'follow', 'go', 'fetch', 'train', 'study', 'craft', 'rest', 'eat', 'attack', 'hide', 'idle', 'show', 'tell'];
const norm = s => String(s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”"]/g, '').replace(/\bdont\b/g, "don't").replace(/\bcant\b/g, "can't").replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
const FOE = /\b(hero(?:es|s)?|knights?|adventurers?|mages?|enem(?:y|ies)|foes?|intruders?|invaders?|attackers?|raiders?|do-gooders?|inspectors?|prefects?)\b/;
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------- who and where the words name
// the longest name in the words (the first of equals): { place } | { who } | { me } | { here } | { foe } | null
function target(words, ctx) {
  const t = ' ' + norm(words).replace(/[.,!?;:]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  if (/^ (me|myself|my side|by my side|your (keeper|master|boss))( please)? $/.test(t)) return { me: true };
  if (/^ ?(right |over )?(here|there|this (spot|place|square)|that (spot|place|square)|where you (are|stand)|put|still)( please)? $/.test(t)) return { here: true };
  const hits = [];
  const add = (names, v) => { for (const n of names) { const w = norm(n); if (!w) continue; const m = t.match(new RegExp(`(?<![a-z0-9])${reEsc(w).replace(/ /g, ' ?')}(?:e?s)?(?![a-z0-9])`)); if (m) hits.push({ len: w.length, at: m.index, v }); } };
  for (const p of ctx.places || []) add([p.id, ...(p.names || [])], { place: p.id });
  for (const p of ctx.people || []) { add([p.id], { who: p.id }); add((p.names || []), { who: p.id, kind: true }); }
  const foe = t.match(FOE); if (foe) hits.push({ len: foe[1].length - .5, at: foe.index, v: { foe: true } });
  hits.sort((a, b) => b.len - a.len || a.at - b.at);
  return hits[0]?.v || (/\b(me|myself)\b/.test(t) ? { me: true } : /\b(here|there|it|this|that|him|her|them)\b/.test(t) && t.trim().split(' ').length <= 2 ? { here: /here|there/.test(t), it: true } : null);
}
const allTargets = (words, ctx) => norm(words).split(/\s*(?:,|\band\b|\bto\b|\bthen\b)\s*/).map(w => w.trim()).filter(Boolean).map(w => target(w, ctx)).filter(v => v?.place || v?.who);
const lastWord = s => norm(s).replace(/^(the|a|an|my|our|your|this|that|some|any|to|at|in)\s+/g, '').replace(/[.,!?;]/g, '').trim().split(' ').slice(0, 4).join(' ');

// ---------------------------------------------------------------- the wrapping of a request
const POLITE = [
  /^(please|pls|hey|hi|hello|ok(ay)?|right|now|so|well|oi|listen( up)?|look(?=,)|just|then|and|also|but|maybe|perhaps|alright|all right|good|great|fine|yes|quick(ly)?|hurry( up)?|from now on|first|next|instead|actually|kindly)\b[\s,.!:-]*/,
  /^(i|we)('d| would)? (want|need|like|love|order|command|ask|beg|expect)(ed)? (for )?(you|ya) to (please |kindly )?/, /^(i|we) (really )?(want|need|order|command) (you|ya) (to )?/,
  /^(can|could|would|will|won'?t|can'?t|couldn'?t) (you|ya|u)( be so (kind|good) as to| be able to| mind| kindly| maybe| perhaps| possibly| please| just| go and| like to)?\s+/,
  /^(do you think you (can|could)|are you able to|is it possible for you to|would it be possible for you to|it would be (nice|great|good) if you (could|would)?|i('d| would) (appreciate|like) it if you( would| could|'d)?|i('d| would) be (happy|grateful|glad) if you( would| could|'d)?|i was (wondering|hoping) (if )?you (could|would|might))\s*/,
  /^(you (should|must|need to|have to|ought to|might want to|are to|will|shall|can|could|were supposed to|are supposed to|were meant to|'re supposed to)|you'?d better|you'?re (going|supposed) to|your (job|task|duty|orders?)( now)? (is|are)( to)?|time (for you )?to|it'?s time (for you )?to|go ahead and|(?:go|come) and|(?:go|come) (?=(?:train|guard|protect|defend|watch|patrol|follow|rest|sleep|eat|fetch|bring|get|stand|wait|stay|study|attack|fight|kill|hide|check|help|dig|mine|build|do|lie|dance|take|find)\b)|feel free to|try to|try and|make sure (that )?(you |to )?|be sure (to|and) |see to it that you |remember to|do (?:me|us) a favou?r( and|,)|be a (dear|good \w+) and|how about (you )?|why don'?t you|what if you|let'?s( have you)?|i say,? |i said,? ?(to )?|start( by)?|begin|keep( on)?(?= \w+ing\b)|continue( to)?|get (on with|started|busy)( with)?)\s*/,
];
const COURTESY = /[\s,]*\b(if (you (can|could|don'?t mind|want( to)?|like|have (the )?time|please|would|are able|get (a|the) chance)|possible|it'?s (ok|okay|alright|not too much trouble)( with you)?)|when(ever)? you (can|get a (moment|chance|minute)|have (a )?(time|moment|minute|second)|are (ready|free|done( (here|with that|there))?)|'re (ready|free|done( (here|with that|there))?))|as (best|well|long) (as )?you can|for me|thank( you|s)|thx|please|pls|right (now|away)|at once|immediately|asap|now|quickly|will you|would you|ok(ay)?|got it|understood|at all costs|with your life|no matter what|mate|buddy|friend|my (friend|good \w+|loyal \w+|little \w+)|again|over and over|round and round|today|tonight|forever|always|carefully|closely|well)[\s.!?]*$/;
const FIRST = /^(if|when(ever)?) (you (can|could|don'?t mind|want( to)?|like|have (the |a )?(time|moment|minute|chance)|get (a|the) (chance|moment|minute)|are (free|done|ready)|would)|possible|it'?s (ok|okay|alright)( with you)?)\s*,?\s+(?=(?:please |could you |can you |go |\w+ ))/;
function unwrap(t, ctx) {
  let asked = false, all = false, before;
  const self = [ctx.self, ...(ctx.selfNames || [])].filter(Boolean).map(norm).map(reEsc).join('|');
  do {
    before = t;
    if (self) t = t.replace(new RegExp(`^(hey |oi |dear )?(${self})\\b[\\s,.!:-]+`), '').replace(new RegExp(`,\\s*(${self})[\\s.!?]*$`), '');
    if (ctx.self) t = t.replace(new RegExp(`\\s+${reEsc(norm(ctx.self))}[\\s.!?]*$`), '');
    const ev = t.match(/^(everyone|everybody|all of you|you all|you lot|the (whole )?lot of you|all creatures|creatures|(tell|have|get|make) (everyone|everybody|them all)( to)?)\b[\s,:!-]*/); if (ev) { all = true; asked = true; t = t.slice(ev[0].length); }
    t = t.replace(FIRST, '').replace(/^(?:my |old |you (?:\w+ )?)?(?:mate|buddy|pal|friend|lads?|boy|chum|chap|fellow|dear|love)\b[\s,.!:-]+/, '');
    { const v = t.match(/^[^,.!?]{2,40}[,!.]\s*(?=(?:please|(?:could|can|would|will) you)\b)/); if (v && v[0].split(' ').length <= 5) { t = t.slice(v[0].length); asked = true; } }   // "you old rogue, could you ..."
    for (const re of POLITE) { const m = t.match(re); if (m && m[0].length) { if (re !== POLITE[0] || /^please|^pls|^kindly/.test(m[0])) asked = true; t = t.slice(m[0].length); } }
    t = t.replace(/^(you|to)\s+(?=\w)/, '').replace(COURTESY, '').replace(/^[\s,.!:-]+|[\s,.!?:;-]+$/g, '');
  } while (t !== before && t);
  return { t, asked, all };
}

// ---------------------------------------------------------------- when, until, for how long
const ARRIVE = `(?:comes?|shows? up|attacks?|arrives?|appears?|(?:gets?|breaks?|walks?|wanders?|come|comes) in(?:side)?|enters?|invades?|turns? up|approach(?:es)?|is (?:here|near|coming|about|spotted|seen)|are (?:here|near|coming|about|spotted|seen)|gets? (?:close|near|here))`;
const FOES = `(?:(?:there (?:is|are) )?(?:(?:a|an|the|any|some|more|those|these|one|you see (?:a|any|the|some)?|we (?:are|get)|we're) )*(?:hero(?:es|s)?|knights?|adventurers?|mages?|enem(?:y|ies)|foes?|intruders?|invaders?|attackers?|raiders?|do-gooders?|inspectors?|prefects?|someone|anyone|anybody|somebody|attacked|raided|they))`;
const WHEN = [
  [new RegExp(`\\b(?:if|when|whenever|once|as soon as|in case|should|the (?:moment|next time)|next time|every time|any ?time)\\s+(?:ever\\s+)?${FOES}(?:\\s+(?:ever|do|does|should|try to|tries to|dares? to))?(?:\\s+${ARRIVE})?(?:\\s+(?:again|the dungeon|our dungeon|here|through the (?:gate|portal)|(?:near|to|at|for|into|close to) (?:the |my |our )?(?:\\w+)))?`), 'heroes'],
  [/\b(?:when|if|whenever|once) (?:you(?:'re| are| get| feel)|you) (?:feel |get )?(?:hungry|starving|peckish)\b/, 'hungry'],
  [/\b(?:when|if|whenever|once) (?:you(?:'re| are| get| feel)|you) (?:feel |get )?(?:too )?(?:tired|sleepy|exhausted|weary)\b/, 'tired'],
  [/\b(?:at night(?:time)?|every night|when it(?:'s| is| gets)? (?:night|dark|late)|after dark|once (?:night falls|it(?:'s| is) dark))\b/, 'night'],
  [/\b(?:in the mornings?|by day|during the day|every (?:day|morning))\b/, 'day'],
];
const UNTIL = [
  [new RegExp(`\\b(?:until|till|til|unless)\\s+${FOES}(?:\\s+(?:${ARRIVE}))`), 'heroes'],
  [/\b(?:until|till|til|while|as long as) (?:the |all |all the |every |those |any )*(?:hero(?:es)?|enem(?:y|ies)|knights?|intruders?|inspectors?|prefects?|raiders?|fight|raid|battle|danger|they)\w* (?:is|are|'re|has|have|goes?|leaves?|dead|gone|over|about|here)\b(?: (?:all )?(?:gone|dead|over|left|away|here|about|defeated|beaten|passed|in the dungeon))?/, 'clear'],
  [/\b(?:until|till|til) (?:it(?:'s| is) )?(?:the )?(?:morning|dawn|sunrise|daylight|tomorrow)\b|\b(?:for|all|through) (?:the )?night\b/, 'day'],
  [/\b(?:until|till|til) (?:it(?:'s| is) )?(?:the )?(?:night(?:fall)?|evening|dusk|dark|bedtime)\b|\ball day\b/, 'night'],
  [/\b(?:until|till|til) (?:i|we|you(?:'re| are)?|further|told|then)\b[^,.;]*/, null],
];
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10, few: 3, couple: 2, half: .5 };
function timing(t) {
  const o = {};
  for (const [re, v] of UNTIL) { const m = t.match(re); if (m) { if (v) o.until = v; t = t.replace(m[0], ' , '); break; } }
  for (const [re, v] of WHEN) { const m = t.match(re); if (m) { o.when = v; t = t.replace(m[0], ' , '); break; } }
  let m = t.match(/\bfor (?:about |another |the next |at least )?(half an|an?|one|two|three|four|five|six|eight|ten|\d+)(?: (few|couple))?(?: of)? (hours?|minutes?|mins?|days?)\b/);
  if (m) { const n = m[2] ? NUM[m[2]] : m[1] === 'half an' ? .5 : NUM[m[1]] ?? +m[1]; o.mins = Math.round(n * (/day/.test(m[3]) ? 1440 : /hour/.test(m[3]) ? 60 : 10)); t = t.replace(m[0], ' , '); }   // (a minute asked for is a few of the dungeon's: its hour passes in half a real minute)
  else if ((m = t.match(/\bfor (?:a (?:while|bit|moment|little( while)?|minute|spell)|some time)\b/))) { o.mins = 120; o.vague = true; t = t.replace(m[0], ' , '); }
  // a condition that is none of these ("if it rains")
  if (!o.when && (m = t.match(/(?:^|,\s*|\s(?!after|before))(if|when|whenever|once|as soon as|unless|after|before)\s+(?!you (can|could|please)\b)(.{3,60})/))) o.odd = m[3].replace(/,.*$/, '').trim();
  return { t: t.replace(/\s+,/g, ',').replace(/(,\s*)+/g, ', ').replace(/^[\s,]+|[\s,]+$/g, ''), o };
}

// ---------------------------------------------------------------- one clause -> one task
const ing = w => `${w}(?:ing)?`;
const R = {
  nolet: /^(?:don'?t|do not|never|not) (?:let|allow) (?:anyone|anybody|any|them|the|a|nobody|him|her|even)[\w\s']*? (?:near|into|in|at|touch|get (?:to|near|at|in|into|past|close to|through)|reach|take|steal|hurt|harm|come (?:near|in|into|close to|through)|go (?:near|in|into)|past|pass|through|close to|enter|attack|damage)\s*(.*)$/,
  keepout: /^(?:keep|keeping) (?:everyone|anyone|anybody|them|the \w+|\w+) (?:out of|away from|off|from)\s+(.+)$/,
  noone: /^(?:that )?(?:no one|nobody|nothing|no hero(?:es)?) (?:gets?|comes?|goes?|touch(?:es)?|enters?|reach(?:es)?|harms?|hurts?|happens)\s*(?:to|near|in|into|past|through|at|close to)?\s*(.+)$/,
  guard: /^(?:(?:guard|protect|defend|shield|secure|watch(?: over)?|look(?:ing)? after|block|hold|safeguard|mind)(?:ing)?|tak(?:e|ing) care of|keep(?:ing)? (?:an eye|watch|guard|your eyes?) (?:on|over|at|of|in)|(?:stand(?:ing)?|be|act as|acting as|on|do|doing|take|taking) (?:the |a )?(?:guard|watch|sentry|lookout|guard duty|sentry duty)(?: duty)?(?: (?:at|by|over|in|outside|near|beside|of|for|on|in front of))?)\b\s*(.*)$/,
  keepsafe: /^keep(?:ing)? (.+?) safe(?:ty)?\b/,
  post: /^(?:be|get|station yourself|post yourself|position yourself|plant yourself|take (?:up )?(?:a |your )?(?:post|position|place)) (?:at|by|near|in|beside|outside|in front of) (.+)$/,
  patrol: /^(?:patrol|patrolling|mak(?:e|ing) (?:the |your )?rounds|do(?:ing)? (?:the |your )?rounds|pac(?:e|ing)|march(?:ing)? (?:between|back and forth)|(?:walk|go|run|move|march)(?:ing)? (?:back and forth|up and down|to and fro|between|around|round|about|the rounds|the corridors|the halls))\b\s*(.*)$/,
  follow: /^(?:(?:follow|accompany|escort|shadow|tail)(?:ing)?|(?:stay|stick|keep|walk|go|travel|remain)(?:ing)? (?:close to|(?:close |near |right )?(?:with|by|near|beside|behind|alongside|next to|after)(?: the side of)?)|stick(?:ing)? to|keep(?:ing)? up with|com(?:e|ing) with)\s+(.+)$/,
  company: /^keep(?:ing)? (.+?) company\b/,
  rest: /^(?:(?:go |get |have |take |catch )?(?:(?:back )?to |some |a |your |in )*(?:rest|sleep|bed|nap|kip|shut-?eye|lie(?:-| )?down|z's)(?:ing)?|rest(?:ing)?|sleep(?:ing)?|nap(?:ping)?|lie down|lying down|turn in|get your head down)\b(.*)$/,
  eat: /^(?:(?:go |get |have |grab )?(?:(?:back )?to |some |a |your |something |yourself )*(?:bite(?: to eat)?|eat|food|meal|dinner|supper|lunch|breakfast|snack|(?<=\s)grub)|eat(?:ing)?|feed yourself|fill your belly)\b(.*)$/,
  train: /^(?:(?:train|practi[cs]e|spar|exercise|drill|toughen up)(?:ing)?|work(?:ing)? out|(?:get|become|grow)(?:ting|ing)? (?:stronger|tougher|better at fighting)|hit(?:ting)? the (?:dumm(?:y|ies)|gym)|(?:do|get) (?:some |a bit of )?(?:training|practice|exercise)|level(?:ing|ling)? up)\b(.*)$/,
  study: /^(?:(?:study|research|read)(?:ing)?|hit(?:ting)? the books|do (?:some |the )?(?:research|studying|reading))\b(.*)$/,
  craft: /^(?:(?:craft|forge|hammer|manufacture)(?:ing)?|(?:make|making|build|building) (?:me |us |some |a |more |another )*(?:spike )?traps?)\b(.*)$/,
  attack: /^(?:(?:attack|fight|kill|strike|charge|destroy|slay|hunt|smash|murder|beat|ambush|stab|eat up|repel|crush)(?:ing)?(?: (?:down|up|off|back|against|with|at))?|(?:drive|chase|fend|beat|see)(?:ing)? (?:off|away|out|back)|get rid of|deal with|take (?:on|out)|go after)\b\s*(.*)$/,
  hide: /^(?:hide|hiding|(?:run|flee|get|stay|keep)(?:ing)? (?:well |far |right )?(?:away|clear|back|out)(?! to\b)(?: (?:from|of))?(?: (?:the|any|all))?(?: (?:way of the|fight(?:ing)?|battle|trouble|danger|raid|hero(?:es)?|knights?|enem(?:y|ies)|combat))*|flee|save yourself|take cover)\b\s*(.*)$/,
  idle: /^(?:do(?:ing)? nothing|relax(?:ing)?|take it easy|chill( out)?|tak(?:e|ing) (?:a |the |some )?(?:break|time off|day off|breather|it slow)|have (?:a |the )?(?:break|day off)|loaf|laze about|put your feet up|idle)\b/,
  work: /^(?:(?:go |get )?(?:back )?(?:to )?(?:your )?(?:own )?(?:work|duties|duty|job|business)|work(?:ing)?|do your (?:job|work|duty|duties)|carry on|as you were|return to (?:your )?(?:work|duties|duty|normal|post)|do (?:what|whatever) you (?:like|want|please|were doing|usually do)(?: before)?|make yourself useful)$/,
  stay: /^(?:(?:wait|stay|stand|remain|hang (?:around|about)|sit|linger|stop)(?:ing)?|hold (?:your )?(?:position|ground|still)|don'?t (?:move|go anywhere|leave|budge))\b\s*(?:still|put)?\s*(?:at|in|by|near|beside|inside|next to|on|around|with|outside|in front of)?\s*(.*)$/,
  go: /^(?:(?:go|walk|run|head|move|get|come|return|travel|march|report|hurry|rush|proceed|sneak|stroll|crawl|fly|visit|check(?: on)?|inspect|scout|explore|investigate)(?:ing)?)\b\s*(?:(?:over|back|down|up|out|on|yourself|straight|off)\s+)*(?:(?:to|into|in|inside|by|near|towards?|at|beside|next to|on)\s+)?(.*)$/,
  fetch: /^(?:(?:fetch|bring|get|carry|take|deliver|grab|pick up|haul|collect|find|move|gather|steal|give|hand|serve|feed|put|pop|place|drop|stick|shift|lug|drag|chuck|plonk|lay|dump)(?:ing|ting|ping)?)\s+(.+)$/,
  show: /^(?:do (?:a |the |me a )?|show me (?:a |your )?|give (?:me |us )?(?:a |your )?|let me see (?:you |a )?)?(dance|jig|bow|curtsy|kneel|wave|clap|cheer|laugh|jump|sing|salute|spin)(?:ing)?\b/,
  dig: /^(?:(?:dig|mine|tunnel|excavate|carve|hollow|build|construct|claim|demolish|knock down|set up|erect|expand)(?:ing)?)\b\s*(.*)$/,
  leave: /^(?:leave|quit|get out|go home|get lost|go away|pack your (?:bags|things)|you(?:'re| are) (?:fired|sacked|dismissed from service))\b(.*)$/,
};
const FOOD = /\b(food|meal|dinner|supper|lunch|breakfast|snack|chicken|something to eat|grub|bread|meat|rations)\b/, GOLD = /\b(gold|coins?|money|treasure|loot|cash)\b/;
function clause(t, ctx) {
  let m;
  t = t.replace(/^(?:nip|pop|trot|dash|swing|drop|slip|scurry|scoot|hop|wander|amble|jog|sprint|skip) (?:(?:over|round|down|along|up|across|back|off) )?(?:to|by|into|round)\b/, 'go to');
  const place = v => v?.place ? { place: v.place } : null;
  const P = id => (ctx.places || []).find(p => p.id === id), person = id => (ctx.people || []).find(p => p.id === id);
  // at a place: { place } | { who } | { here } | { me }, or what it could not find
  const at = (w, act) => { const v = target(w, ctx); if (!v || (v.it && !v.here)) return lastWord(w) && !v?.it ? { cannot: { do: 'cannot', why: 'where', word: lastWord(w), act } } : { unclear: true }; return v; };
  const spot = (act, w, extra = {}) => { const v = at(w, act); if (v.cannot) return v.cannot; if (v.unclear) return { do: 'unclear' }; return v.foe ? { do: 'cannot', why: 'foe', word: 'heroes', act } : { act, ...extra, ...(v.place ? { place: v.place } : v.who ? { who: v.who } : v.me ? { who: 'me' } : { place: 'here' }) }; };
  if ((m = t.match(R.nolet)) || (m = t.match(R.noone))) return m[1].trim() ? spot('guard', m[1]) : { act: 'guard', place: 'here' };
  if ((m = t.match(R.keepout))) return spot('guard', m[1]);
  if ((m = t.match(/^(?:be|act as|play) (.+?)'s? (?:body ?)?(?:guard|protector|shadow|escort|minder)\b/))) return spot('guard', m[1]);
  if ((m = t.match(R.keepsafe))) return spot('guard', m[1]);
  if ((m = t.match(R.patrol))) {
    const v = allTargets(m[1], ctx).filter(x => x.place), known = [...new Set(v.map(x => x.place))];
    if (!known.length) { const w = lastWord(m[1]); if (w && !/\b(dungeon|halls?|corridors?|place|area|rooms?|everywhere|around|tunnels?|whole|entire|everything|perimeter|here)\b/.test(w) && !/^(back and forth|up and down|a bit)$/.test(w)) return { do: 'cannot', why: 'where', word: w, act: 'patrol' }; }
    return { act: 'patrol', places: known.length ? known : ['dungeon'] };
  }
  if ((m = t.match(R.company))) { const v = target(m[1], ctx); return v?.who ? { act: 'follow', who: v.who } : v?.me ? { act: 'follow', who: 'me' } : { do: 'unclear' }; }
  if ((m = t.match(R.guard)) && !/^(tak(e|ing) care of (it|yourself)|watch(ing)? (out|your|it|me|this|how)|mind(ing)? your|hold(ing)? (on|still|it|your|position|this|that)|look(ing)? after yourself)\b/.test(t)) return m[1].trim() ? spot('guard', m[1]) : { act: 'guard', place: 'here' };
  if ((m = t.match(/^(?:on|at|by|outside|near|in front of|over by|beside) (.+)$/)) && target(m[1], ctx)) return spot('guard', m[1]);   // "I want you on the door of the treasury"
  if ((m = t.match(R.post))) return spot('guard', m[1]);
  if ((m = t.match(R.idle))) return { act: 'idle' };
  if (R.work.test(t)) return { do: 'stop', work: true };
  if ((m = t.match(R.follow))) { const v = target(m[1], ctx); if (v?.who) return { act: 'follow', who: v.who }; if (v?.me) return { act: 'follow', who: 'me' }; if (v?.foe) return { do: 'cannot', why: 'foe', word: 'heroes', act: 'follow' }; if (v?.place) return { act: 'go', place: v.place }; if (!/^to\b/.test(m[1])) return { do: 'cannot', why: 'who', word: lastWord(m[1]), act: 'follow' }; }
  if ((m = t.match(R.hide))) { const v = target(m[1] || '', ctx); if (!/\bfrom\b|\bof\b/.test(t) || !v?.place) return { act: 'hide', ...(place(v) || {}) }; return { do: 'not', act: 'go', place: v.place }; }
  if ((m = t.match(R.rest))) return { act: 'rest' };
  if ((m = t.match(R.train))) return { act: 'train' };
  if ((m = t.match(R.study))) return { act: 'study' };
  if ((m = t.match(R.craft))) return { act: 'craft' };
  if ((m = t.match(R.show))) return { act: 'show', show: m[1] };
  // bring snik some food; take the skull to the prison; get me a bone
  if ((m = t.match(R.fetch))) {
    const w = m[1], thing = (ctx.things || []).map(x => [x, norm(x)]).sort((a, b) => b[1].length - a[1].length).find(([, n]) => new RegExp(`\\b${reEsc(n)}s?\\b|\\b${reEsc(n.split(' ').pop())}s?\\b`).test(w));
    const item = FOOD.test(w) ? 'food' : thing ? thing[0] : GOLD.test(w) && !/\bgold (vein|seam)/.test(w) ? 'gold' : null;
    if (item) {
      const toW = w.match(/\b(?:to|for|into|in|at|beside|next to|near|by|on|onto)\s+((?:the |my |our )?[\w ]+)$/)?.[1], first = w.split(/\b(?:some|a|an|the|food|gold|that|this|something)\b/)[0];
      const v = (toW && target(toW, ctx)) || (first.trim() && target(first, ctx)) || null;
      if (item === 'food' && !toW && !first.trim() && !/^(bring|deliver|carry|serve|give)/.test(t)) return { act: 'eat' };   // "get some food"
      return { act: 'fetch', item, ...(v?.who ? { toWho: v.who } : v?.place ? { to: v.place } : v?.here ? { to: 'here' } : { toWho: 'me' }) };
    }
    if (/^(fetch|bring|deliver|grab|pick up|haul|collect|gather|steal|give|hand|serve|find|carry|take|feed)/.test(t)) { if (/^(give|hand|find|take|feed|bring)/.test(t)) { const v = /^feed/.test(t) && target(w, ctx); if (v?.who) return { act: 'fetch', item: 'food', toWho: v.who }; } return { do: 'cannot', why: 'item', word: lastWord(w.replace(/^(me|us|him|her|them)\s+/, '')), act: 'fetch' }; }
  }
  if ((m = t.match(R.eat))) return { act: 'eat' };
  if ((m = t.match(R.attack))) {
    const v = target(m[1] || '', ctx);
    if (v?.who && person(v.who)?.side !== 'foe') return { do: 'cannot', why: 'friend', word: v.who, act: 'attack' };
    if (v?.me || v?.place && !v.foe) return { do: 'cannot', why: v.me ? 'friend' : 'item', word: v.me ? (ctx.me || 'you') : P(v.place)?.label || v.place, act: 'attack' };
    if (!v && m[1].trim() && !/\b(them|him|her|it|anyone|anybody|anything|everyone|off|hard|well|bravely|back|all|good)\b/.test(m[1])) return { do: 'cannot', why: 'who', word: lastWord(m[1]), act: 'attack' };
    return { act: 'attack', ...(v?.who ? { who: v.who } : {}) };
  }
  if ((m = t.match(R.dig))) return { do: 'cannot', why: 'dig', word: lastWord(m[1] || 'that') };
  if ((m = t.match(R.leave)) && !target(m[1] || '', ctx)?.place) return { do: 'cannot', why: 'leave', word: '' };
  if ((m = t.match(R.stay))) { const w = (m[1] || '').replace(/^(?:close|right|near)(?: to| by)? (?=(?:the|my|our) )/, '').replace(/^(for (me|us)|and wait|alert|ready|awake|quiet|sharp)\b/, '').trim(); if (/^(calm|strong|alive|close|quiet)\b/.test(w)) return { do: 'unclear' }; if (!w || /^(me|us)$/.test(w)) return { act: 'go', place: 'here' }; const k = spot('go', w); return k.act === 'go' && k.who && k.who !== 'me' && !k.do ? { ...k, act: 'follow' } : k; }   // (beside someone who walks about)
  if ((m = t.match(R.go)) && !/^get(ting)? (?!to\b|into\b|over\b|in\b|back\b|down\b)/.test(t)) {
    const w = m[1].replace(/\s*(and|,)?\s*(then )?(wait|stay|stand|stop)( there| here)?( for (me|us))?$/, '').trim();
    if (!w) return /^(come|go|move)\b/.test(t) ? { do: 'unclear' } : null;
    if (/^(come|get over|return)\b/.test(t) && target(w, ctx)?.here) return { act: 'go', who: 'me' };
    return spot('go', w);
  }
  return undefined;
}
const WORRY = /\b(worr(?:y|ied)|afraid|scared|nervous|frightened|fear(?:ful)?)\b/;
// "scrub the floors": some word, then a thing: an order in words not known here
const IMPERATIVE = /^(?!(?:the|an?|my|our|your|this|that|these|those|it|he|she|they|all|some|such|only|like|about|with|for|from|in|on|at|of|and|or|as|is|not|no|one|both|half|look|see|yes|no|hear|love|hate|there|because|since|maybe|even|still|poor|if|when|while|under|over|than|what)\b)[a-z]+ (?:the|my|an?|some|our|all the|those|these|every|your) \w/;
const VERBISH = /^(?:guard|protect|defend|watch|patrol|follow|go|walk|run|stay|wait|stand|fetch|bring|get|take|carry|train|rest|sleep|eat|attack|fight|kill|hide|stop|help|make|clean|cook|talk|tell|ask|find|open|close|light|paint|marry|jump|fly|swim|climb|teach|learn|sell|buy|steal|cast|summon|raise|pray|wash|sweep|tidy|check|look|listen|search|explore|join|lead|send|trade|play|write|draw|scare|surprise|cheer|impress|prove|pop|drop|place|stick|shift|lug|drag|serve|obey|behave|work|keep|hold|put|throw|push|pull|break|fix|repair|turn|use|be|do)\b/;

// ---------------------------------------------------------------- the whole line
const STOP = /^(?:(?:stop|quit|cease|halt|enough|that'?s enough|that will do|that'?ll do|never ?mind|forget (?:it|that|about (?:it|that))|stand down|at ease|you(?:'re| are) (?:off duty|relieved|dismissed|free(?: to go)?)|dismissed|cancel(?: (?:that|it|your orders?|the orders?|everything))?|no need(?: any ?more)?|leave it|drop it|call it off)(?: (?:that|it|now|this|at once|doing (?:that|this|it)|any ?more|what you'?re doing|everything|all of (?:that|it)|please|there|of that))*)$/;
// the place or person the words are about ("it", in the answer to them): its name, or ''
export function mention(text, ctx = {}) { const v = target(text, ctx); return v?.who || (v?.place && (ctx.places.find(p => p.id === v.place)?.names?.[0] || v.place)) || ''; }
export function readTask(text, ctx = {}) {
  let t = norm(text).replace(/\.\.+/g, '.'); if (!t) return null;
  const question = /\?\s*$/.test(t);
  // questions and talk about what was done are talk
  if (/^(what(?! if you)|why(?! don'?t you)|who|where|when(?! (?:a|the|any|heroes|hero|you|it|they|someone|knights?|enemies|we)\b)|how(?! about)|which|are you|do you (?!think you c)|did you|have you|is (?!it possible)|was|were|does|has|thank|thanks|well done|good (job|work|boy|girl|goblin|morning|evening|night|day)|nice (work|job)|i (guard|love|hate|think|know|see|like|am|was|have|had)\b|i'?m (?!ordering|asking|telling|worried|afraid|scared|nervous)|i'?ll|you (guard|did|do|are|have|look|were(?! (?:supposed|meant))|seem|smell)\b(?! not)|you'?re (?!going to|to\b|off|relieved|dismissed|free|supposed|fired|sacked))/.test(t.replace(/^(hey|hi|hello|oi|ok|okay|so|well)\b[\s,]*/, '')) ) {
    // "you're useless, get back to work"; "good work. Now guard the heart": talk, then an order
    const rest = t.match(/^[^,.!?;]+[,.!;]+\s+(.+)$/)?.[1], r = rest && readTask(rest, ctx);
    return r && ['task', 'stop', 'not'].includes(r.do) ? r : null;
  }
  let u = unwrap(t, ctx), asked = u.asked; t = u.t; if (!t) return null;
  // "go and tell grub a joke", "say hello to yip", "tell grub that supper is ready": words carried to another
  { const s = t.replace(/^(?:go|run|pop|walk|head)(?: over| round| down| up)?(?: to)? (?:and |over and |to )?(?=tell|say|sing|apologi|thank|greet|compliment|insult|cheer)/, ''), N = { joke: /\b(?:joke|funny|riddle|pun)\b/, story: /\b(?:story|tale|poem)\b/ };
    let q = s.match(/^tell (.+?) (?:a|an|the|your|some|another|something) ?(?:\w+ ){0,3}?(joke|jokes|riddle|pun|story|tale|poem|funny)\b/) || null, who = null, say = null;
    if (q) { who = q[1]; say = N.story.test(q[2]) ? 'story' : 'joke'; }
    else if ((q = s.match(/^(?:tell|say|sing) (?:a|an|the|your|some) (?:\w+ ){0,2}?(joke|jokes|riddle|story|tale|poem|song) to (.+)$/))) { who = q[2]; say = N.story.test(q[1]) || q[1] === 'song' ? 'story' : 'joke'; }
    else if ((q = s.match(/^say (hello|hi|good (?:morning|evening|night)|sorry|thank(?:s| you)) to (.+)$/))) { who = q[2]; say = /sorry/.test(q[1]) ? 'sorry' : /thank/.test(q[1]) ? 'thanks' : 'hello'; }
    else if ((q = s.match(/^(greet|thank|apologi[sz]e to|compliment|insult|cheer up) ([\w ]+)$/))) { who = q[2]; say = { greet: 'hello', thank: 'thanks', compliment: 'nice', insult: 'rude', 'cheer up': 'joke' }[q[1]] || 'sorry'; }
    else if ((q = s.match(/^tell (.+?) (?:that |how )(.{3,120})$/) || s.match(/^tell (\S+),? ((?:i|we|he|she|it|they|you|supper|dinner|the|there|pay|his|her|their|my|your)\b.{3,120})$/))) { who = q[1]; say = q[2]; }
    const v = who && target(who, ctx); if (v?.who) return { do: 'task', tasks: [{ act: 'tell', who: v.who, say }] }; }
  // "tell snik to guard the heart": to another
  let m = t.match(/^(?:tell|ask|order|have|get|make|send) (.+?) (?:to|should|must)\s+(.+)$/) || t.match(/^(?:have|make) (\S+) (.+)$/);
  if (m) { const v = target(m[1], ctx); if (v?.who && !v.kind) return { do: 'cannot', why: 'relay', word: v.who }; }
  if (STOP.test(t)) return { do: 'stop' };
  t = t.replace(/^(?:(?:don'?t|do not|never) (?:let|allow) (.+?) (?:get |go )?out of (?:your )?sight|(?:don'?t|do not|never) lose sight of (.+)|keep (.+?) in (?:your )?sight)$/, (_, a, b, c) => { const n = a || b || c; return (target(n, ctx)?.place ? 'guard ' : 'follow ') + n; });
  // "you can stop guarding the heart", "no need to guard the heart", "leave the heart alone", "don't guard the heart any more"
  m = t.match(/^(?:stop|quit|cease|no (?:more|need (?:to|for))|there(?:'s| is) no need (?:to|for)|you (?:don'?t|do not) (?:need|have) to|(?:you )?(?:needn'?t)|don'?t (?:bother|need to|have to)(?: to)?|enough(?: of)?|forget about|leave off|give up(?: on)?|no longer)\s+(.+?)(?: any ?(?:more|longer))?$/);
  let neg = !!m, body = m ? m[1].replace(/^(with|the|this)\s+(?=guarding|patrolling|following)/, '') : '';
  if (!m && !R.nolet.test(t) && !/^don'?t (move|go anywhere|budge|stop|wander off)\b/.test(t) && (m = t.match(/^(?:don'?t|do not|never|not|you (?:must|should) not|you (?:mustn'?t|shouldn'?t)|avoid|refrain from)(?: (?:ever|you|dare(?: to)?|go (?:and|near|to|into)))?\s+(.+?)(?: any ?(?:more|longer))?$/))) { neg = true; body = /go (near|to|into)/.test(m[0]) && !/^(near|to)\b/.test(m[1]) ? 'go to ' + m[1] : m[1].replace(/^near\b/, 'go to'); }
  if ((m = t.match(/^leave (.+?) (?:alone|be|unguarded)$/))) { neg = true; body = 'guard ' + m[1]; }
  if (neg) {
    // ("don't guard the heart, follow snik": the second half is the order)
    const split = body.match(/^(.+?)(?:,| but | instead,? | and (?=(?:go|follow|guard|patrol|stay|rest|train|eat|attack)\b)|; )\s*(.+)$/);
    if (split) { const r = readTask(split[2].replace(/^(instead|just|rather)\s+/, ''), ctx); if (r?.do === 'task') return r; body = split[1]; }
    if (/^leave\b/.test(body)) { const v = target(body.slice(5), ctx); return { do: 'task', tasks: [{ act: 'go', place: v?.place || 'here' }] }; }
    const c = clause(timing(body).t, ctx);
    if (c?.do === 'stop' || !c) return c ? { do: 'stop' } : { do: 'unclear' };
    if (c.act === 'hide') return { do: 'task', tasks: [{ act: 'attack', when: 'heroes' }] };   // "don't run away"
    if (c.act && !c.do) return { do: 'not', ...c };
    if (c.do === 'cannot' && c.why === 'friend') return { do: 'not', act: 'attack', who: c.word };
    if (c.do === 'cannot' && c.why === 'dig') return { do: 'not', act: 'dig' };
    return c.do === 'cannot' ? c : { do: 'unclear' };
  }
  t = t.replace(/^don'?t stop\s+/, '').replace(/^don'?t wander off.*/, 'stay here');
  // the heart needs guarding; we need a guard at the portal; someone should watch the gate
  if ((m = t.match(/^(?!i |we |you )(.+?) (?:needs?|wants?|could (?:use|do with)|requires?|must be|should be|has to be) (?:to be |a |some |more |an? )?(?:guard(?:ing|ed)?s?|protect(?:ing|ed|ion)|watch(?:ing|ed)|defend(?:ing|ed)|defen[cs]e|looking after|someone (?:to guard|watching|guarding)(?: it)?)\b/))) t = 'guard ' + m[1];
  else if ((m = t.match(/^(?:we|i) (?:need|want|could use) (?:a |some |someone |somebody |more )*(?:guards?|protection|sentry|lookout|eyes|someone|somebody)?\s*(?:standing |posted |to (?:be|stand) )?(?:at|by|on|for|to (?:guard|watch|protect|defend)|in|near) (.+)$/)) || (m = t.match(/^(?:some(?:one|body)|one of you) (?:should|must|has to|needs to|ought to) (.+)$/))) t = /^(some|one)/.test(t) ? m[1] : 'guard ' + m[1];
  // "I'm worried about the heart", "I'm scared somebody is going to pinch my gold": the place to watch
  if (WORRY.test(t)) { const v = target(t.replace(WORRY, ''), ctx); if (v?.place) t = 'guard ' + (ctx.places.find(p => p.id === v.place)?.id || v.place); }
  // "leave the heart and come train instead"; "go to the portal and see if anyone's coming"
  t = t.replace(/^leave (?:the |my |your )?[\w ]{2,24}? and (?=\w+)/, '').replace(/\s+instead$/, '').replace(/,?\s*(?:and |to )?(?:see|check|find out|tell me|let me know|report back?) (?:if|whether|what|who)\b.*$/, m => t.startsWith(m.trim()) ? m : '');
  t = t.replace(/^(?:park|plant|plonk|station|post|position|install) yourself\b/, 'stay').replace(/^(?:run|rush|hurry|send|pass) (?=(?:some|the|an?|my) )/, 'bring ').replace(/\bover (?=to )/, '');
  const tm = timing(t); t = tm.t;
  // one thing, then another
  // "do your rounds: lair, hatchery, then the heart": one round of all of them
  const round = R.patrol.test(t) && allTargets(t, ctx).filter(x => x.place).length > 1 && !/\b(?:then|and) (?:go|guard|rest|sleep|eat|train|fetch|bring|wait|stay|attack)\b/.test(t);
  const parts = round ? [t.replace(/:/g, ' ').replace(/[,;]|\bthen\b/g, ' and ').replace(/(\s+and)+\s+/g, ' and ')] : t.split(/\s*(?:,?\s*(?:and )?(?:then|after that|afterwards|after which|when (?:that'?s|you'?re|you are) done)\b,?|;|\.\s)\s*|\s*,\s*(?:and\s+)?(?=(?:go|come|guard|protect|defend|watch|patrol|follow|rest|sleep|eat|train|fetch|bring|wait|stay|attack|fight|hide|stand|study|report)\b)|\s+and\s+(?=(?:go|come|guard|protect|defend|watch|patrol|follow|rest|sleep|eat|train|fetch|bring|attack|fight|hide|stand guard|study|report|get some|protect|kill|stop (?:any|every|who|them|the)\w*|block|turn away|turn back|keep out)\b)/).map(x => x && x.replace(/^[\s,]+|[\s,]+$/g, '')).filter(Boolean).slice(0, 4);
  const tasks = []; let bad = null;
  for (const p0 of parts) {
    const w = unwrap(p0, ctx), c = clause(w.t, ctx); asked = asked || w.asked;
    // "stand at the portal and stop anyone who comes", "stay close to grub and fight beside him": guarding, in two halves
    { const last = tasks[tasks.length - 1];
      if (last && (last.act === 'go' && (last.place || last.who) && /^(?:stop|fight|attack|block|kill|catch|hit|turn (?:away|back)|keep out|beat)\b.*\b(?:any|anyone|anybody|whoever|who|them|hero|heroes|intruders?|every|everyone|what|whatever)\b/.test(w.t) || last.act === 'follow' && last.who && last.who !== 'me' && /^fight(?:ing)? (?:beside|alongside|with|next to|by|for) \S+/.test(w.t))) { last.act = 'guard'; continue; } }
    if (c?.do === 'stop') { if (!tasks.length && parts.length === 1) return c; continue; }
    if (c?.act && !c.do) {
      // "stand by the heart and protect it", "go to the portal and guard it": one thing in one place
      const last = tasks[tasks.length - 1];
      if (last && last.act === 'go' && c.act === 'guard' && (c.place === 'here' || c.place === last.place)) { tasks.pop(); c.place = last.place ?? c.place; if (last.who) { c.who = last.who; delete c.place; } }
      if (last && last.act === 'go' && ['train', 'study', 'craft', 'rest', 'eat'].includes(c.act)) tasks.pop();
      tasks.push(c);
    } else {
      const last = tasks[tasks.length - 1];
      if (last && /^(guard|protect|defend|watch|keep|stand|wait|stay)\b.*\b(it|there|him|her|them|safe)?$/.test(w.t) && c?.do !== 'cannot') { if (/^(guard|protect|defend|watch|keep)/.test(w.t) && last.act === 'go') last.act = 'guard'; continue; }
      if (last && !c) continue;   // ("guard the heart and be brave")
      bad ||= c || { do: 'unclear' };
    }
  }
  if (tasks.length) {
    if (bad?.do === 'cannot') return bad;
    if (tm.o.odd && !tm.o.when) return { do: 'cannot', why: 'when', word: tm.o.odd };
    const { odd, ...o } = tm.o;
    if (o.until && tasks.length > 1) Object.assign(tasks[0], { until: o.until }); else if (o.until) tasks[tasks.length - 1].until = o.until;
    if (o.mins) { tasks[0].mins = o.mins; if (o.vague) tasks[0].vague = true; }
    if (o.when) tasks.splice(0, tasks.length, { ...tasks[tasks.length - 1], when: o.when });   // (a standing promise is one thing)
    if (tasks[0].when && tasks[0].when === 'heroes' && tasks[0].act === 'go') tasks[0].act = 'guard';
    return { do: 'task', tasks, ...(u.all ? { all: true } : {}) };
  }
  if (bad?.do === 'cannot') return question && !asked ? null : bad;
  if (asked || (!question && (VERBISH.test(t) || IMPERATIVE.test(t) || WORRY.test(t)))) return { do: 'unclear' };
  return null;
}

// ---------------------------------------------------------------- a character's own words
const NOTYET = /\b(if you|unless|only if|when you pay|pay me|once you|but first|for (more|extra|double) (gold|pay)|maybe|perhaps|might)\b/;
export function readPromise(line, ctx = {}) {
  for (const s of norm(line).split(/[.!?;]+/)) {
    const m = s.match(/\b(?:i'?ll|i will|i shall|i'?m going to|i am going to|let me|i go to|i'?m off to|gonna|i promise to|i swear to|i'?m)\s+(?:now |go and |gladly |happily |always |just |be |go )*(.+)$/); if (!m) continue;
    if (NOTYET.test(s) || /^(not|never)\b/.test(m[1]) || /\b(won'?t|will not|can'?t|cannot)\b/.test(s)) continue;
    const r = readTask(m[1].replace(/\bmyself\b/g, '').replace(/\b(your|you)\b/g, w => w === 'you' ? 'me' : 'the'), ctx);
    if (r?.do === 'task') return r.tasks[0];
  }
  return null;
}
const YES = /\b(yes|aye|of course|certainly|right away|at once|consider it done|as you (wish|say|command)|i'?ll (?!not\b|never\b)|i will (?!not\b|never\b)|i shall (?!not\b)|gladly|i obey|on my way|sure)\b/i;
const NO = /\b(i won'?t|i will not|i shall not|i'?ll (?:not|never)|i (?:will|shall) never|i can'?t|i cannot|i refuse|i'?m not (going|gonna|doing)|not (going|gonna) to|no way|forget it|i don'?t (want|do|take)|i do not|nope|find someone else|do it yourself)\b/i;
export const agrees = line => YES.test(line) && !NO.test(line), refuses = line => NO.test(line);

// ---------------------------------------------------------------- a task in words
const VERB = { guard: ['guard', 'guarding'], patrol: ['patrol', 'patrolling'], follow: ['follow', 'following'], go: ['wait', 'waiting'], fetch: ['bring', 'bringing'], train: ['train', 'training'], study: ['study', 'studying'], craft: ['craft', 'crafting'], rest: ['sleep', 'going to sleep'], eat: ['eat', 'going to eat'], attack: ['attack', 'going for'], hide: ['stay out of the fighting', 'staying out of the fighting'], idle: ['take it easy', 'taking it easy'] };
export const placeLabel = (id, ctx = {}) => id === 'here' || !id ? 'this spot' : id === 'dungeon' ? 'the whole dungeon' : (ctx.places || []).find(p => p.id === id)?.label || 'the ' + String(id).replace(/_/g, ' ');
const nameOf = (id, ctx) => id === 'me' ? ctx.me || 'you' : String(id).replace(/_/g, ' ');
export function describe(task, ctx = {}, form = 'do') {
  if (!task) return '';
  const i = form === 'ing' ? 1 : 0, v = VERB[task.act]?.[i] || task.act, at = placeLabel(task.place, ctx), thing = w => w === 'food' || w === 'gold' ? w : 'the ' + String(w).replace(/_/g, ' ');
  const what = task.act === 'guard' ? `${v} ${task.who ? nameOf(task.who, ctx) : at}`
    : task.act === 'patrol' ? (task.places?.length > 1 ? `${v} between ${task.places.map(p => placeLabel(p, ctx)).join(', ').replace(/, (?=[^,]*$)/, ' and ')}` : `${v} ${placeLabel(task.places?.[0] || 'dungeon', ctx)}`)
    : task.act === 'follow' ? `${v} ${nameOf(task.who, ctx)}`
    : task.act === 'go' ? (task.who ? `${v} by ${nameOf(task.who, ctx)}` : `${v} at ${at}`)
    : task.act === 'fetch' ? `${v} ${thing(task.item)} to ${task.toWho ? nameOf(task.toWho, ctx) : placeLabel(task.to, ctx)}`
    : task.act === 'attack' ? `${v} ${task.who ? nameOf(task.who, ctx) : 'the heroes'}`
    : task.act === 'tell' ? `${i ? 'telling' : 'tell'} ${nameOf(task.who, ctx)} ${{ joke: 'a joke', story: 'a story', hello: 'hello', sorry: 'sorry', thanks: 'thank you', nice: 'something kind', rude: 'something rude' }[task.say] || 'what you said'}`
    : task.act === 'show' ? task.show : v;
  if (form === 'ing') return what;
  const when = { heroes: task.act === 'attack' && !task.who ? ' when they come' : ' when heroes come', night: ' at night', day: ' by day', hungry: ' when hungry', tired: ' when tired' }[task.when] || '';
  const until = { heroes: ' until heroes come', clear: ' until the heroes are gone', night: ' until nightfall', day: ' until morning' }[task.until] || (task.mins ? ` for ${task.mins >= 60 && !task.vague ? (task.mins / 60 === 1 ? 'an hour' : +(task.mins / 60).toFixed(1) + ' hours') : 'a while'}` : '');
  return what + when + until;
}
export const same = (a, b) => !!a && !!b && a.act === b.act && (a.place || '') === (b.place || '') && (a.who || '') === (b.who || '') && String(a.places || '') === String(b.places || '');

// ---------------------------------------------------------------- words code cannot read: a model fills the same record
// plain talk that may hide a request ("snik could do with a friend today"): a statement about someone, somewhere, the heroes
// or the listener. A model is asked whether it is one (modelPrompt; "talk" is an answer too); questions are never sent
export function mayAsk(text, ctx = {}) {
  const t = norm(text); if (/\?\s*$/.test(t) || t.split(' ').length < 4 || /^(who|what|why|where|when|how|do|did|does|are|is|have|has|was|were)\b/.test(t)) return false;
  return !!target(t, ctx)?.place || !!target(t, ctx)?.who || FOE.test(t) || /\b(you|your|yours|you'(?:re|ve|d|ll)|someone|somebody|nobody|no one|anyone|lonely|alone|tired|hungry|unguarded|my (?:gold|furnace|dungeon|treasure))\b/.test(t);
}
export function modelPrompt(text, ctx = {}) {
  const names = (ctx.places || []).filter(p => !p.missing).map(p => p.names?.[0] && p.id.replace(/ \d+$/, '') === p.id ? p.names[0] : p.id), core = names.find(n => /furnace|heart/.test(n)) || names[0], people = (ctx.people || []).map(p => p.id);
  return [{ role: 'system', content: 'You sort what an apprentice villain says to one of their creatures into one JSON object. Answer with the JSON only.' },
    { role: 'user', content: `Places: ${names.join(', ')}.\nPeople: ${people.join(', ') || 'nobody else'}.\nThings lying about: food, ${(ctx.things || []).join(', ') || 'nothing'}.

"act" is one of:
guard (a place or person), patrol (a place), follow (a person), go (to a place or person), fetch (an item to a place or person), train, study, craft, rest, eat, attack (heroes), hide (from heroes), idle, stop (leave off what it is doing), talk (chat, a question, a joke, an insult: nothing to do), cannot (asks for something that is none of these).
"when" is "heroes" if it should only be done when heroes come, else null.

"make sure nobody pinches my gold" -> {"act":"guard","place":"${names.includes('treasury') ? 'treasury' : core}","when":null}
"I am scared the heroes will put the ${core} out" -> {"act":"guard","place":"${core}","when":null}
"you look like you could use a lie-down" -> {"act":"rest"}
"poor ${people[0] || 'kobold1'} is all alone" -> {"act":"follow","who":"${people[0] || 'kobold1'}"}
"fly to the moon" -> {"act":"cannot"}
"paint the walls pink" -> {"act":"cannot"}
"be nicer to your friends" -> {"act":"talk"}
"do you like it here?" -> {"act":"talk"}

"${String(text).replace(/"/g, "'").slice(0, 300)}" ->` }];
}
export function parseModel(answer, ctx = {}) {
  const m = String(answer || '').match(/\{[\s\S]*?\}/); if (!m) return null;
  let o; try { o = JSON.parse(m[0]); } catch { return null; }
  const act = String(o.act || '').toLowerCase().trim();
  if (act === 'talk') return { do: 'talk' };
  if (act === 'stop') return { do: 'stop' };
  if (act === 'cannot') return { do: 'cannot', why: 'other', word: '' };
  if (!ACTS.includes(act) || act === 'show' || act === 'tell') return null;
  const str = v => typeof v === 'string' && v && v !== 'null' ? v : '', where = str(o.place) || str(o.who) || str(o.to) || str(o.target);
  const v = where ? target(where, ctx) : null, t = { act };
  if (['guard', 'go', 'follow', 'patrol'].includes(act)) {
    if (!v || v.foe) return act === 'patrol' ? { do: 'task', tasks: [{ act, places: ['dungeon'] }] } : { do: 'cannot', why: 'where', word: lastWord(where), act };
    if (act === 'patrol') t.places = [v.place || 'dungeon'];
    else if (act === 'follow') { if (v.place) { t.act = 'go'; t.place = v.place; } else t.who = v.who || 'me'; }
    else if (v.place) t.place = v.place; else if (v.who) t.who = v.who; else if (v.me) t.who = 'me'; else t.place = 'here';
  }
  if (act === 'fetch') { const it = norm(str(o.item)); t.item = FOOD.test(it) ? 'food' : GOLD.test(it) ? 'gold' : (ctx.things || []).find(x => it && (norm(x).includes(it) || it.includes(norm(x)))); if (!t.item) return { do: 'cannot', why: 'item', word: it || 'that', act }; if (v?.who) t.toWho = v.who; else if (v?.place) t.to = v.place; else t.toWho = 'me'; }
  if (act === 'attack' && v?.who) { if ((ctx.people || []).find(p => p.id === v.who)?.side !== 'foe') return { do: 'cannot', why: 'friend', word: v.who, act }; t.who = v.who; }
  if (/hero/i.test(str(o.when))) t.when = 'heroes';
  return { do: 'task', tasks: [t] };
}
