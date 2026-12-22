// keeper-plan.js: the keeper's orders in words -> squares to dig and rooms to claim, with no game in it
// (keeper.js wires it to the chat and the Mark tool; tools/keeper-plan-test.mjs runs it in Node).
//
//   isOrder(text)                      -> true when the words ask for work (dig, mine, build a room...)
//   parseOrder(text, { places })       -> intent | null   (code: no model)
//     intent: { act: 'gold' | 'dig' | 'tunnel' | 'room', kind?, w?, h?, near?, side?, to?, n? }
//   modelPrompt(text, places) / parseModel(answer)  the same intent from a model's JSON, for words code cannot read
//   plan(intent, map)                  -> { dig: [{x,z}], room: { kind, cells } | null, text, error }
//     map: { isRock(x,z), isVein(x,z), isEdge(x,z), isFloor(x,z) (open, no room, no fixture), isOpen(x,z) (not rock), places: [{ id, kind, x0, x1, z0, z1 }] }
//
// Board directions (the game's): north is -z, south +z, east -x, west +x.
import { ROOM_LABEL, ROOM_WORDS, HEART, PLACE_WORDS, placeName, roomKindOf, PURPOSE, LOOKS, ROOM_NOUN } from './keeper-words.js';
export { ROOM_WORDS };
const roomWord = k => ROOM_LABEL[k] || k;
const DIG = /\b(dig|digs|digging|mine|mining|tunnel|excavate|clear (out|away)|carve|hollow|break through|open up|(open|make|clear|cut|find|get us) (up )?(me |us )?(the |a |your |our )?(way|path|passage|road|route)|connect)\b/;
const BUILD = /\b(build|make|lay|put|place|set up|create|claim|turn .{0,20} into|want|need|give me|i'?d like)\b/;
const SIDES = { north: 'n', south: 's', east: 'e', west: 'w', n: 'n', s: 's', e: 'e', w: 'w', up: 'n', down: 's' };
const NEAR = /\b(next to|near|beside|by|alongside|close to|off|behind|in front of|around|at|from|toward|towards|to)\b/;
const DIR = { n: [0, -1], s: [0, 1], e: [-1, 0], w: [1, 0] };
const norm = s => String(s || '').toLowerCase().replace(/[’']/g, "'");

// "don't dig the gold", "do not build a lair", "stop digging": the part of the words that forbids work. { rest, not }:
// the words without it, and the forbidden work in plain words (QA 2026-12-19: "do not dig a tunnel" was dug)
const WORK = 'dig|digs|digging|mine|mining|tunnel(?:ing|ling)?|excavat(?:e|ing)|carv(?:e|ing)|build(?:ing)?|mak(?:e|ing)|claim(?:ing)?|break(?:ing)? through';
const NOT = new RegExp(`(?<!\\bwhy )\\b(?:do not|don'?t|dont|never|stop|quit|no more|cease|not to|must not|mustn'?t|should not|shouldn'?t)\\s+(?:(?:you|ever|please|now|to|even|just|start|keep)\\s+){0,3}((?:${WORK})\\b[^,.;!?]*?)(?=[,.;!?]|\\b(?:and|but|then|instead|just|until)\\b|$)`, 'g');
export function forbids(text) {
  let not = ''; const rest = norm(text).replace(NOT, (m, w) => { not ||= w.trim(); return ' '; });
  return { rest, not: not.replace(/^digging\b/, 'dig').replace(/^mining\b/, 'mine').replace(/^building\b/, 'build') };
}
export function isOrder(text) {
  const t = forbids(text).rest;
  if (/\?\s*$/.test(t) && !/\b(can|could|would|will) you\b/.test(t)) return false;   // a question, not an order
  const room = Object.values(ROOM_WORDS).some(re => re.test(t));
  // a room with a size or a place and no verb ("a 3 by 3 treasury in the cavern") is an order too
  return DIG.test(t) || (room && (BUILD.test(t) || /\b\d{1,2}\s*(?:x|by|×|\*)\s*\d{1,2}\b|\b(in|next to|near|by|beside|east|west|north|south) (of )?the\b/.test(t)));
}
// which room kind the words ask to build: the first room word that is not the anchor ("a library next to the treasury")
function roomKind(t) {
  const hits = [], u = t.replace(/\b\d{1,2}\s*(?:x|by|×|\*)\s*\d{1,2}\b/g, m => ' '.repeat(m.length));
  for (const [k, re] of Object.entries(ROOM_WORDS)) { const g = new RegExp(re.source, 'g'); let m; while ((m = g.exec(u))) hits.push({ k, i: m.index }); }
  hits.sort((a, b) => a.i - b.i);
  // an anchor is a room word right after "next to / near / by / beside ... (the)"
  const anchored = h => new RegExp(NEAR.source + '\\s+(?:the\\s+|my\\s+|our\\s+|a\\s+|an\\s+)?(?:new\\s+|old\\s+|big\\s+)?$').test(u.slice(0, h.i));
  return (hits.find(h => !anchored(h)) || hits[0])?.k || null;
}
const COUNT = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NS = { top: 'n', upper: 'n', north: 'n', northern: 'n', bottom: 's', lower: 's', south: 's', southern: 's' }, EW = { left: 'w', west: 'w', western: 'w', right: 'e', east: 'e', eastern: 'e' };
// "the top left corner", "north-east corner", "the corner, bottom right", "the middle of" -> { x: 'e' | 'w' | null, z: 'n' | 's' | null } | { mid } | null
export function cornerOf(text) {
  const t = norm(text).replace(/[-\/]/g, ' ').replace(/\b(north|south)(east|west)\b/g, '$1 $2'); let m;
  if (/\bcorner\b/.test(t)) {
    const v = Object.keys(NS).join('|'), h = Object.keys(EW).join('|');
    if ((m = t.match(new RegExp(`\\b(${v})(?: hand)? (?:and )?(${h})(?: hand)?(?: side)?(?: \\w+)? corner\\b`)))) return { x: EW[m[2]], z: NS[m[1]] };
    if ((m = t.match(new RegExp(`\\b(${h})(?: hand)? (?:and )?(${v})(?: hand)?(?: side)?(?: \\w+)? corner\\b`)))) return { x: EW[m[1]], z: NS[m[2]] };
    if ((m = t.match(new RegExp(`\\bcorner\\b[^.!?]{0,12}?\\b(${v})(?: hand)? (?:and )?(${h})\\b`)))) return { x: EW[m[2]], z: NS[m[1]] };
    if ((m = t.match(new RegExp(`\\b(${v}|${h})(?: hand)?(?: side)?(?: \\w+)? corner\\b`)))) return { x: EW[m[1]] || null, z: NS[m[1]] || null };
    return { x: null, z: null };
  }
  return /\b(?:middle|centre|center) of\b|\b(?:in|at) the (?:very |exact |dead )?(?:middle|centre|center)\b/.test(t) ? { mid: true } : null;
}
export const bedsIn = n => Math.floor((n || 0) / 4.5);   // (what keeper.js finds room for, about)
export function sizeOf(t) {
  const b = t.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:\w+ )?(?:beds?|bunks?)\b/), nb = b && (COUNT[b[1]] || +b[1]);
  if (nb > 2) { const s = Math.ceil(nb * 4.5), w = Math.min(9, Math.ceil(Math.sqrt(s))); return { w, h: Math.min(9, Math.ceil(s / w)), beds: nb }; }
  const m = t.match(/\b(\d{1,2})\s*(?:x|by|×|\*)\s*(\d{1,2})\b/); if (m) return +m[1] > 9 || +m[2] > 9 ? { w: 9, h: 9, error: `${+m[1]} by ${+m[2]} is too big, 9 by 9 is the most we can do` } : { w: Math.max(1, +m[1]), h: Math.max(1, +m[2]) };
  const n = t.match(/\b(\d{1,2}|nine|twelve|sixteen|twenty[- ]?five)\s+(squares|tiles)\b/);
  if (n) { const v = { nine: 9, twelve: 12, sixteen: 16, 'twenty five': 25, 'twenty-five': 25, twentyfive: 25 }[n[1]] || +n[1]; const s = Math.max(1, Math.round(Math.sqrt(v))); return { w: s, h: Math.max(1, Math.round(v / s)) }; }
  { const num = '(\\d{1,2}|two|three|four|five|six|seven|eight|nine)(?: (?:squares?|tiles?))?', a = t.match(new RegExp(`\\b${num} (?:wide|across|broad)\\b`)), b = t.match(new RegExp(`\\b${num} (?:long|deep|high|tall|down)\\b`)), v = m => m && Math.min(9, COUNT[m[1]] || +m[1]); if (a && b) return { w: v(a), h: v(b) }; }
  if (/\b(huge|massive|enormous)\b/.test(t)) return { w: 5, h: 5 };
  if (/\b(big|large|bigger|larger|wide)\b/.test(t)) return { w: 4, h: 4 };
  if (/\b(small|little|tiny)\b/.test(t)) return { w: 2, h: 2 };
  return null;
}
// ("dig up the gold to the east": that "up" is no side)
export function sideOf(t) { const r = t.match(/\b(?:right )?(below|under|underneath|beneath|above|left of|right of)\b(?= )/); if (r) return { above: 'n', 'left of': 'w', 'right of': 'e' }[r[1]] || 's'; const m = t.match(/\b(north|south|east|west)(?:ward|wards|ern)?\b/) || t.replace(/\b(dig|digging|open|clear|set|hurry|go|come|get) up\b(?! from)/g, ' ').match(/\b(up|down)(?:wards?)?\b/); return m ? SIDES[m[1]] : null; }
// the place the words name (its id, its kind, or "the heart"), the longest match
function placeIn(t, places, not = null) {
  let best = null;
  for (const p of places) for (const lab of [p.id, String(p.id).replace(/_/g, ' '), p.kind, p.label, placeName(p.id, p.kind), ...(/ \d+$/.test(p.id) ? [] : PLACE_WORDS[p.kind] || [])].filter(Boolean).map(norm)) {
    if (not && (lab === not || roomKindOf(lab) === not)) continue;
    const re = new RegExp(`\\b${lab.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')}s?\\b`);
    const m = t.match(re); if (m && (!best || lab.length > best.len)) best = { id: p.id, len: lab.length, i: m.index };
  }
  if (!best && HEART.test(t)) return places.find(p => p.kind === 'heart')?.id || 'heart';
  return best?.id || null;
}

export function parseOrder(text, { places = [] } = {}) {
  const t = forbids(text).rest; if (!t.trim()) return null;
  if (DIG.test(t) && /\b(bed ?rock|(edge|end|border) of the (map|world))\b/.test(t)) return { act: 'dig', near: 'heart', error: 'bedrock cannot be dug, the edge of the map is as far as picks go' };
  const side = sideOf(t), size = sizeOf(t);
  const kind = BUILD.test(t) || !DIG.test(t) || Object.values(ROOM_WORDS).some(re => re.test(t)) ? roomKind(t) : null;
  // the anchor: a place named after "near/next to/by...", else any place named that is not the room itself
  const anchorText = (t.match(new RegExp(NEAR.source + '\\s+(?:the\\s+|my\\s+|our\\s+|a\\s+)?(.{1,40})')) || [])[0] || t;
  let near = placeIn(anchorText, places, kind) || null;
  if (kind && near && places.find(p => p.id === near)?.kind === kind && !/\b(next to|near|beside|by)\b/.test(t)) near = null;
  const gold = /\b(gold|veins?|seams?|glitter\w*|shiny|ore|nuggets?)\b/.test(t);
  const toPlace = (t.match(/\b(?:to|toward|towards|through to|as far as|reach)\s+(?:the\s+)?([a-z ]{3,30})/) || [])[1];
  if (kind && !/\b(dig|mine|tunnel)\b.*\b(to|toward)\b/.test(t)) return { act: 'room', kind, ...(size || { w: 3, h: 3 }), near: near || (gold ? null : null), side };
  if (DIG.test(t) && toPlace && !gold) { const to = placeIn(toPlace, places); if (to) return { act: 'tunnel', to }; }
  if (DIG.test(t) && gold) return { act: 'gold', near: near || 'heart', side };
  if (DIG.test(t)) return { act: 'dig', near: near || 'heart', side, ...(size || { w: 3, h: 3 }) };
  if (kind) return { act: 'room', kind, ...(size || { w: 3, h: 3 }), near, side };
  return null;
}

// "wherever it fits", "you choose": any place will do
export const ANYWHERE = /\b(?:any(?:where|place)(?: at all)?(?: (?:(?:you|it|that|there'?s)[ '\w]{0,24}|with space|free|suitable|sensible|that fits))?|where ?e?ver(?: (?:it|you|there|is|they|that)[ '\w]{0,28})?|(?:you|your) (?:choose|decide|pick|choice)|up to you|i don'?t (?:care|mind) where)\b/;
// what nobody down there can build: refused, and funnily (a custard moat was a hole far to the west, 2026-12-19)
const WILD = /\b(moats?|rivers?|lakes?|ponds?|(?:swimming )?pools?|fountains?|waterfalls?|bridges?|drawbridges?|towers?|windows?|gardens?|balcon(?:y|ies)|chimneys?|elevators?|helipads?|statues?|railways?|roller ?coasters?|catapults?|custard|jelly|chocolate)\b/;
const NO_WILD = { moat: 'A moat, boss? We are kobolds: the last thing we dug that held water was Uncle Pim. Dry rooms and dry tunnels only.', custard: 'Custard is not a building material, boss. We asked, after the last time. Rock we can do.', jelly: 'We tried jelly, boss. It would not hold a torch.', chocolate: 'Chocolate walls, boss? With US in here? They would not see teatime.', window: 'A window, boss? It would look out on rock. We can save you the glass.', bridge: 'A bridge over what, boss? We would have to dig the hole first, and then you would only want a bridge.', tower: 'A tower, boss? There is a roof. It is the whole idea of a dungeon.', garden: 'A garden, boss? The only thing that grows down here is Gorza.', statue: 'We did a statue once, boss. It looked like you. We were asked to stop.' };
function wild(t) { const m = t.match(WILD)?.[1]; if (!m) return null; const w = m.replace(/ies$/, 'y').replace(/s$/, ''), k = /custard|jelly|chocolate/.test(t) && !/moat/.test(t) ? t.match(/custard|jelly|chocolate/)[0] : w; return { act: 'cannot', what: w, say: /moat/.test(t) && /custard/.test(t) ? 'A custard moat, boss? Lovely on Tuesday. By Friday it is a floor, and the heroes walk in over it with spoons. We dig rock: rooms, tunnels, holes. Nothing with a skin on.' : NO_WILD[k] || `A ${w}, boss? We have picks. We do rooms, tunnels and holes, and the holes are the good ones.` }; }

// ---------------------------------------------------------------- the player's own words, and how sure the reading is
// readOrder(text, { places }) -> { work, intent, sure, why, known: { kind, near, to } }
//   work:   the words may ask for digging or building (false: plain talk; nobody has to ask a model)
//   sure:   every part that matters was understood: code may do it at once. Not sure: a model reads it, or the kobold asks
//   why:    what was not understood, for the question back: 'what' | 'where' (with .said: the words) | 'to' | 'talk?' | 'both'
// Rule (2026-12-19): nothing is guessed. A room named as a landmark is no room to build; a place nobody knows is asked about.
const DET = "(?:(?:the|my|our|your|that|this|those|these|a|an|some|all|where|whatever|big|old|new|nice|little|other|same|just|right|there|is|it|its|very|lovely|first|existing)\\s+){0,5}";
const PREP = "(?:next to|near to|near|nearby|beside|besides|by|alongside|along|adjacent to|adjoining|close to|closest to|right by|off of|off|behind|in front of|around|round|at|from|towards?|opposite|facing|past|beyond|between|against|touching|across from|over by|over at|over in|over to|down by|down at|up by|up at|out by|inside|within|into|in|on|onto|to|under|above|below|(?:(?:to|on|at) )?(?:the )?(?:north|south|east|west|left|right|far|other|near)(?:ern)?(?: ?(?:side|edge|end))?(?: hand side)? (?:of|from)|(?:north|south|east|west)|(?:edge|side|end|corner|middle|back|front|top|bottom) of|where|beneath|bordering|attached to|connected to|joined to|joining|and)";
const ANCHOR = new RegExp(`\\b${PREP}\\s+${DET}$`);
// (and any adjectives at all after an article: "beside the laughing iron furnace" had no landmark, and the room went anywhere)
const DESC = "(?:the|that|this|those|my|our|your|a|an)\\s+(?:(?!(?:and|or|so|for|with|to|of|in|on|by|at|near|from|is|are|where|that|which|who|build|make|dig|put|place|need|want|we|i|you|they|please|then|can|could|clear|mine)\\b)[a-z'-]+\\s+){0,4}", ANCHOR2 = new RegExp(`\\b${PREP}\\s+${DESC}$`), BESIDE = new RegExp(`\\b(?:near|next to|beside|besides|by|around|round|alongside|along|behind|off|outside|close to|in front of|hugging|against)\\s+(?:${DESC}|${DET})$`);
const DIG2 = /\b(dig|digs|mine|tunnel|excavate|carve|hollow|burrow|bore|drill|chisel|hack|smash|bash|break|knock|chip|cut|clear|open|pick(?:axe)?|scoop|shovel|demolish|remove|claw|scrape|gouge|punch|blast|chop|crack|plough|plow|widen|expand|enlarge|extend|quarry|hew|whack down|take (?:out|down)|bring down|level|work your way|get digging|start digging|keep digging|digging)\b/;
const WAYWORD = /\b(tunnel|passage\w*|path|pathway|way|route|road|corridor|hallway|connection|link|opening|shortcut|short cut|burrow|doorway|access|entrance|hole)\b/;
const GET = /\b(get|fetch|grab|collect|gather|bring|take|harvest|loot|nab|snatch|nick|pinch|extract|pull|pry|prise|chip|free|fish|haul|retrieve|scoop|secure|want|need|have|go for|go after|help yourself to|relieve)\b/;
const GOLD2 = /\b(gold(?:en)?|veins?|seams?|glitter\w*|sparkl\w*|shin(?:y|ies)|glint\w*|gleam\w*|ore|nuggets?|(?:bright|glow(?:y|ing)) (?:yellow|stuff|rocks?|stones?|bits?|squares?|cracks)|yellow (?:\w+ )?(?:rocks?|stones?|bits?|squares?|stuff|cracks|streaks|lines|veins?|patches)|lava|treasure)\b/;
const BUILD2 = /\b(build|make|lay|put|place|set up|set (?:me |us )?up|create|claim|turn|want|need|give (?:me|us)|like|construct|sort (?:me |us )?out|rustle up|knock up|throw up|throw together|add|arrange|prepare|stick|whip up|fix up|got to have|have|get|furnish|erect|install|start|organi[sz]e|found|establish|pop|convert|designate|plonk|bung|chuck|carve|dig|require|deserve|could (?:do with|use)|designed|fit out|see to)\b/;
// is somebody being asked? A verb at the head, "can you", "I want", "we need", "let's"... (and not "I dug", "you said you would")
const HEAD = "^(?:(?:oi|hey|hi|hello|yo|ok(?:ay)?|right|now|so|and|well|good|great|nice|job|work|done|thanks|thank you|please|pls|plz|kindly|then|next|also|listen(?: up)?|quick(?:ly)?|hurry|you lot|you|lads?|boys|guys|team|everyone|everybody|all of you|kobolds?|my|dear|little|friend|friends|minions?|servants?|slaves?|diggers?|just|go(?: and)?|come on|get (?:to work|going|busy|moving|up)|start|chop|up|first|today|time|to|your|task|is|orders?|of|business|the|a|big|one)[\\s,.!:;-]+)*";
const VERB = '(?:widen|expand|enlarge|extend|quarry|hew|whack|level|dig|mine|tunnel|excavate|carve|hollow|burrow|bore|drill|chisel|hack|smash|bash|break|knock|chip|cut|clear|open|scoop|shovel|remove|build|make|lay|put|place|set|create|claim|turn|give|construct|sort|rustle|throw|add|arrange|prepare|stick|whip|fix|furnish|erect|install|organi[sz]e|establish|pop|convert|plonk|bung|chuck|connect|link|join|get|fetch|grab|collect|gather|bring|take|harvest|loot|nab|snatch|extract|head|reach|find|work|push|punch|blast|run|let|expand|extend|widen|continue|carry on|keep|see|mark|start|begin|pry|prise|haul|free|pull|chop|crack|claw|crack on|go|fill|hang|locate|plough|plow|lead|force|gouge|scrape|pick|unblock|unseal|uncover|expose|bridge|shape|fashion|raise|craft|provide|supply|ready|designate|assemble|want|need|require)';
const ASKS = new RegExp(`${HEAD}${VERB}\\b|\\b(?:can|could|would|will|wld|cud) (?:you|u|ya|one of you|somebody|someone|we)\\b|\\b(?:i|we|they|staff|everyone|everybody|(?:the|our|my) [\\w ]{2,24}|monsters|goblins|this (?:dungeon|place|lair)|you (?:lot|all|guys)?) ?(?:really |still |also |just |badly |do |will |would |shall |desperately )*(?:want|wants|need|needs|require|requires|demand|demands|command|order|wish|deserve|deserves|must|should|shall|'?d like|would like|'?d love|would love|could (?:really )?(?:do with|use)|ought to|have to|has to|gotta|got to|fancy)\\b|\\blet'?s\\b|\\blet us\\b|\\bplease\\b|\\bpls\\b|\\bplz\\b|\\bhow about\\b|\\bwhat about\\b|\\bwhy (?:don'?t|not)\\b|\\bi'?ll have\\b|\\b(?:time|wanna) (?:to|for)\\b|\\bit'?s time\\b|\\bi'?d like\\b|\\byour (?:job|task|orders?)\\b|\\bsee (?:if you can|to it|about)\\b|\\bmake sure\\b|\\bmind (?:if|digging|making|building)\\b|\\bany chance\\b|\\bbe (?:a dear|so kind)\\b|\\bget (?:me|us|to|on|that|the|some|going)\\b|\\bi need you\\b|\\bgo (?:and |on |ahead |dig|get|fetch|grab|through)\\b|\\bwe'?(?:re| are) (?:going to|gonna) (?:need|want)\\b`);
// talk about work that asks for none: what was done, what was said, what a thing is
const TELLS = /^(?:\W|so|well|ha|oh|hey|hi|haha|lol|wow)*(?:why (?!don'?t|not)|what(?!'?s needed| we need| i want| i need| about)|who|when(?! the| they| you| it)|where(?= (?:is|are|did|do|does|were|was)\b)|how (?!about)|is |are |was |were |did |do (?:you|the|they|we|i) |does |have you|has |i (?:heard|saw|think|thought|dreamt|dreamed|remember|love|like (?!a|some|to have)|hate|bet|know|was|am|used|once|never|always|wonder|hope|can'?t believe)|you(?:'?ve| have|'?re| are| did| said| told| dug| built| look| smell| seem| must be)|my (?:mother|mum|father|dad|uncle|aunt|brother|sister|cousin|gran\w*|back|feet|friend)|that(?:'?s| was| is)|this is|it(?:'?s| was| is)(?! time)|the \w+ (?:is|are|was|were|looks?|seems?|smells?)\b|those|there(?:'?s| is| are| was)(?! (?:to be|gold)))/;
const esc2 = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
function mentions(t, places) {
  const all = [], add = (re, o) => { const g = new RegExp(re.source, 'g'); let m; while ((m = g.exec(t))) { if (!m[0]) { g.lastIndex++; continue; } all.push({ ...o, i: m.index, len: m[0].length, text: m[0] }); } };
  const has = k => places.find(p => p.kind === k);
  for (const p of places) {
    const room = ROOM_LABEL[p.kind];
    for (const lab of [p.id, String(p.id).replace(/_/g, ' '), p.label, placeName(p.id, p.kind), ...(room ? [] : PLACE_WORDS[p.kind] || [])].filter(Boolean).map(norm)) if (!/^(me|in)$/.test(lab)) add(new RegExp(`\\b${esc2(lab)}s?\\b`), room ? { room: p.kind, place: p.id } : { place: p.id });
  }
  for (const [k, look] of Object.entries(LOOKS)) { const p = has(k === 'gate' ? 'hero_gate' : k) || has(k); if (p) add(look, { place: p.id, look: true }); }
  for (const [k, re] of Object.entries(ROOM_WORDS)) add(re, { room: k });
  for (const [k, re] of Object.entries(PURPOSE)) add(re, { room: k, purpose: true });
  return all;
}
// of mentions over the same words the longest stays (one by name before one by purpose)
function settle(all) {
  const out = []; for (const m of all.slice().sort((a, b) => (a.purpose ? 1 : 0) - (b.purpose ? 1 : 0) || b.len - a.len || (b.place ? 1 : 0) - (a.place ? 1 : 0))) if (!out.some(o => m.i < o.i + o.len && o.i < m.i + m.len)) out.push(m);
  return out.sort((a, b) => a.i - b.i);
}
// a place or a room kind in an answer of a few words ("by the swirly thing", "a canteen")
export const nearIn = (text, places) => { const m = settle(mentions(norm(text), places)).find(m => m.place || m.room && places.some(p => p.kind === m.room)); return m ? m.place || places.find(p => p.kind === m.room).id : null; };
export const kindIn = text => settle(mentions(norm(text), [])).find(m => m.room)?.room || null;
// the slips of a quick hand, and "more room by the stove": a space to dig
export const TYPOS = [[/\b(?:portl|protal|portla|potal|porta)\b/g, 'portal'], [/\b(?:tunel|tunnle|tunnell|tunl|tunne)\b/g, 'tunnel'], [/\b(?:furnce|furnance|furnase|furnac|funace)\b/g, 'furnace'], [/\bhart\b/g, 'heart'], [/\b(?:cavren|cavrn|caven|cavarn)\b/g, 'cavern'], [/\b(?:treasurey|tresury|treasary|tresure room)\b/g, 'treasury'], [/\b(?:libary|libray|librery)\b/g, 'library'], [/\b(?:dormatory|dormitry|dormitary|dormetory)\b/g, 'dormitory'], [/\b(?:cantean|canteeen|cantene|cateen)\b/g, 'canteen'], [/\b(?:biuld|buld|bulid|buidl)\b/g, 'build'],
  [/\b(?:make|clear|open(?: up)?|give (?:me|us)|want|need)(?: (?:me|us|up))? (?:some |a bit |a |a lot )?(?:more|bigger|extra|free|larger)(?: (?:free|open))? (?:room|space|area)\b(?! for)/g, 'dig a space'], [/\b(?:the )?(rocks?|walls?|stone)\b(.{0,40}?)\bneeds? (?:clearing|digging(?: out)?|to go|removing|clearing out)\b/g, 'dig out the $1 $2'], [/\bloosen(?: up)?\b/g, 'dig out']];
const EVERY = /\b(?:all(?: of)? (?:the |that |our |this )?(?:gold\w*|veins?|seams?|shinies|ore)|every(?: last| single)? (?:(?:bit|scrap|piece|vein|seam|nugget) of )?(?:gold|veins?|seams?|nugget)|(?:gold )?veins? that (?:are|is) left|(?:both|the rest of the|the remaining|the other) (?:gold |golden )?(?:veins|seams|gold)|all (?:gold |golden )?veins)\b/;
// praise before an order names things that the order is not about ("Nice work on the vault. Now dig me a tunnel to that purple portal" was read
// as a tunnel to the vault, 2026-12-20): those sentences are left out, as long as something stays and nothing in it points back ("I love the library. Make it bigger")
const PRAISE = /^\W*(?:(?:hey|hi|oh|ah|ok|well|right)\b[\s,!]*)*(?:\w+[,!]\s*)?(?:(?:very |really |that was |what )?(?:nice|good|great|lovely|excellent|fine|brilliant|splendid|super|well)(?: \w+)? (?:work|job|done|going|effort|digging)\b|well done\b|thank(?:s| you)\b|i (?:really )?(?:like|love) (?:the|that|this|your|how)\b)[^.!?]*$/i;
export function unpraised(text) { const S = String(text || '').split(/(?<=[.!?])\s+/), K = S.filter(s => !PRAISE.test(s.replace(/[.!?]+$/, ''))); return K.length && K.length < S.length && !/\b(?:it|its|it's|them|there|another|same|that one|this one)\b/i.test(K.join(' ')) ? K.join(' ') : String(text || ''); }
export function readOrder(text, opt = {}) { text = unpraised(text); const r = readOrder1(text, opt); if (r.intent?.act === 'gold' && !r.intent.error && EVERY.test(norm(text))) r.intent = { ...r.intent, all: true }; return r; }
function readOrder1(text, { places = [] } = {}) {
  text = TYPOS.reduce((t, [re, to]) => t.replace(re, to), norm(text));
  if (/^\W*(?:your|his|her|their|that|this) [\w' -]{2,30} (?:is|are|looks?|was|were) (?!needed|wanted)[\w' -]+[.!]?$/.test(text) && !/\b(?:needs?|too small|full)\b/.test(text)) return { work: false, intent: null, sure: false, why: '' };   // ("your pickaxe is shiny")
  const none = { work: false, intent: null, sure: false, why: '' }, f = forbids(text);
  let t = f.rest.replace(/[“”"]/g, ' ').replace(/\b(?:rock|stone) face\b|\bbed ?rock\b(?=.*\b(?:near|next to|beside|by|around|behind)\b)/g, 'rock').replace(/\btrea?sury\b/g, 'treasury').replace(/\s+/g, ' ').trim(); if (!t) return none;
  if (/\b(bed ?rock|(edge|end|border) of the (map|world))\b/.test(t) && DIG2.test(t) && !(/\bbed ?rock\b/.test(t) && /\b(?:near|next to|beside|by|around|behind) (?:the|that|our|my)\b/.test(t))) return { work: true, sure: true, intent: parseOrder(text, { places }), why: '' };
  // a place told by what is done there: "next to where we keep the gold", "beside the place they eat": the room's name then,
  // and when no purpose is known, a place nobody knows (asked about, not guessed: it costs gold)
  let vague = '';
  t = t.replace(/\b(next to|near|beside|by|close to|behind|opposite|(?:north|south|east|west|left|right) of) (?:(?:the |that )?(?:place|room|spot|bit) )?(?:where |that |which )?((?:we|they|you|the \w+|our \w+|everyone|everybody|monsters|goblins|heroes|staff) [^,.;!?]{2,40})/g, (m, prep, what) => {
    if (!/\b(?:where|place|room|spot|bit)\b/.test(m.slice(prep.length, m.length - what.length))) return m;
    const hit = Object.entries(PURPOSE).find(([, re]) => re.test(what)); if (hit) return `${prep} the ${ROOM_LABEL[hit[0]]}`;
    vague = `where ${what}`; return m; });
  // (sentence by sentence: "the goblins are yawning all day. give them somewhere to crash")
  const anywhere = ANYWHERE.test(t); if (anywhere) t = t.replace(ANYWHERE, ' ').replace(/\s+/g, ' ').trim();   // ("put it wherever it fits")
  const parts = t.split(/[.!;:?]+\s+|,\s+|\s-+\s/).filter(x => x.trim());
  const wh = /^(?:\W|so|well|hey|and)*(?:what (?!about)|who|when|how (?!about)|why (?!don'?t|not)|is |are |do |did |does |have you)/.test(parts.at(-1) || '') && /\?\s*$/.test(t);
  // what is asked of their feet or eyes, not their picks: keeper-promise.js reads it
  if (/^(?:\W|please |now |and |ok(?:ay)? |hey |you |can you |could you |just )*(?:go (?:and |to |over |back |stand|wait|sit|hide)(?!.*\b(?:dig|tunnel|mine|open|clear|build|make|break|bash|smash|cut|gold|connect|knock|carve)\b)|stand|wait|sit|sleep|rest|guard|watch|protect|defend|patrol|follow|hide|run (?:to|away)|come|stay|keep (?:an eye|watch|quiet|guard)|look (?:after|at|out)|(?:take|have) a (?:break|rest|nap|seat|look|bath|walk)|eat|fight|attack|carry|deliver)\b/.test(t) && !/\b(?:room|somewhere)\b/.test(t)) return none;
  // an offer or small talk put as a question ("would you like some soup?", "can you smell the gold?") is no order
  if (/\b(?:can|could|would|will|do|did) (?:you|u|ya) (?:ever |really |still |even )?(?:like|love|care|fancy|enjoy|prefer|want|mind (?:if i|my)|tell|say|believe|see|hear|smell|remember|guess|explain|forgive|sing|eat|taste|share|imagine|feel|think|know|swim|read|count|cook|trust|keep a secret)\b/.test(t) && !/\b(?:build|make|mark|lay|put|set up|create|claim|construct|sort out|turn|get (?:me|us|it|the))\b/.test(t) && !DIG2.test(t)) return none;
  const asks = !wh && (ASKS.test(t) || parts.some(x => ASKS.test(x))), question = wh || /\?\s*$/.test(t) && !/\b(can|could|would|will|wld|cud) (you|u|ya|one of|someone|somebody|we)\b|\bhow about\b|\bwhat about\b|\bwhy (don'?t|not)\b|\bany chance\b|\bmind\b|\blet'?s\b|\bplease\b/.test(t), tells = parts.every(x => TELLS.test(x)) || parts.length < 3 && TELLS.test(t);
  if (asks && !question && wild(t) && (DIG2.test(t) || BUILD2.test(t) || /\bfill\b/.test(t)) && ![...Object.values(ROOM_WORDS), ...Object.values(PURPOSE)].some(re => re.test(wild(t.replace(/ (?:in|by|near|beside|next to|behind|under|at) (?:the|our|my) .*$/, '')) ? t.replace(/ (?:in|by|near|beside|next to|behind|under|at) (?:the|our|my) .*$/, '') : t))) return { ...none, work: true, sure: true, intent: wild(t) };
  let size = sizeOf(t); const noSize = t.replace(/\b\d{1,2}\s*(?:x|by|×|\*)\s*\d{1,2}\b/g, m => '#'.repeat(m.length));
  // two goes at what is named: first everything, to find the landmarks (after a preposition); then, with the landmarks' words
  // blanked out, what is to be made
  const first = settle(mentions(noSize, places));
  const isAnchor = m => (ANCHOR.test(noSize.slice(0, m.i)) || ANCHOR2.test(noSize.slice(0, m.i)) && !first.some(x => x !== m && x.i < m.i && noSize.slice(x.i, m.i).split(' ').length < 4 && ANCHOR2.test(noSize.slice(0, x.i)))) && !(m.room && !m.place && /\b(?:to|for|and|into|as)\s+(?:(?:a|an|some|one|more)\s+)?$/.test(noSize.slice(0, m.i)));
  const anchors = first.filter(m => (m.place || m.room) && (!m.purpose) && isAnchor(m));
  let rest = noSize; for (const m of anchors) rest = rest.slice(0, m.i) + '_'.repeat(m.len) + rest.slice(m.i + m.len);
  const dig0 = DIG2.test(rest) && !ROOM_NOUN.test(rest);
  if (size && !/\d/.test(t)) size = sizeOf(rest);   // ("over in that big cave": the cave is big, not the room)
  if (size?.w === 2 && !/\d/.test(t) && !dig0) size = null;   // ("a little cafe": under nine squares a room draws nobody)
  const gold = GOLD2.test(rest);
  const left = settle(mentions(rest, places).filter(m => m.room)).filter(m => !/_/.test(m.text));
  const named = left.filter(m => !m.purpose), purposes = left.filter(m => m.purpose);
  // (a kind said by name; else by what it is for, beside a word for a room or a place)
  const roomNoun = ROOM_NOUN.test(rest) || /\bwhere (?:we|they|the|my|our|i|you|everyone|everybody|it|monsters|goblins|heroes|prisoners|staff|all)\b/.test(rest);
  const kinds = [...new Set((named.length ? named : purposes).map(m => m.room))], dig = DIG2.test(rest), build = BUILD2.test(rest);
  const way = WAYWORD.test(rest) || /\b(connect|link|join|reach|walk (?:\w+ )?(?:to|into|through)|get (?:us |me |you |yourselves |yourself )?(?:through|over|across|into|to)|(?:break|bash|smash|cut|hack|push|burst|work|punch|blast|knock|drill|bore|burrow|chew|plough|plow|head|go|carve|force|crack|dig|tunnel|clear|bust|carry on|keep going|keep digging) (?:\w+ ){0,3}?(?:through|to|towards?|into|until|till|as far as)|let .{2,30} (?:in|through|out)|open (?:up )?|unblock|unseal|free up|opened|uncover)\b/.test(rest);
  // a landmark nobody knows: a preposition, an article and words that name no place ("by the flumph")
  const unknown = (() => {
    const re = new RegExp(`\\b(next to|near|beside|by|close to|behind|in front of|opposite|past|beyond|towards?|through to|into|inside|in|at|to|(?:north|south|east|west|left|right)(?: side)? of) (?:the|that|this|my|our|those) ([a-z' -]{2,40}?)(?=$|[,.;!?]|\\b(?:and|so|because|for|where|with|which|please|now|then|as|is|are|but|we|i|you|to|of|by|near|next|in|on|at|from)\\b)`, 'g'); let m;
    while ((m = re.exec(noSize))) { const a = m.index, b = a + m[0].length; if (first.some(x => x.i < b && x.i + x.len > a) || GOLD2.test(m[2]) || /^(?:very |far )?(north|south|east|west|left|right|top|bottom|middle|centre|center|side|end|rock|rocks|wall|walls|stone|ground|floor|dark|dungeon|place|way|open|corner|edge|same|other|first|last|meantime|morning|evening|night|moment|back|boss|lads?|kobolds?|name|work|job|max|time|future|near|far|solid|mountain|hill|dirt|earth|map|lair of|space|room|rooms|stuff|thing|things|academy|underground|event|end)\b/.test(m[2].trim())) continue; return m[2].trim(); }
    return '';
  })();
  const anchorPlace = anchors.filter(m => m.place || m.room).map(m => m.place || places.find(p => p.kind === m.room)?.id || null), missing = anchors.find(m => !m.place && !places.some(p => p.kind === m.room));
  const side = sideOf(t.replace(/\bright (?=by|next|beside|near|in|at|now|away|there|here|through|to|away|beside|behind|on|over|up|down|into|inside|under|where|off|against|after)/g, ' ')), any = first.find(m => m.place && !m.purpose);
  const near = anchorPlace.find(Boolean) || null, K1 = kinds[0];
  const roomWanted = kinds.length && (named.length ? (build || roomNoun || size || asks || dig || /^\W*(?:a|an|one|some|another|more|new)?\s*\S+(?:\s+\S+){0,2}(?: for .{2,30})?\W*$/.test(t) || anchors.length) : roomNoun || /\b(?:somewhere|someplace)\b/.test(rest) || (build && asks && purposes.length));
  const out = (intent, sure, why = '', extra = {}) => ({ work: true, intent, sure, why, known: { kind: K1 || null, near, side }, ...extra });
  const talky = (tells || question) && !asks;
  if (talky && !/\b(?:needs?|wants?|should|must|could do with)\b/.test(t)) return { ...none, work: false };
  const corner = cornerOf(t), mk = kind => corner ? { act: 'room', kind, ...(size || { w: 3, h: 3 }), near, side: null, corner } : { act: 'room', kind, ...(size || { w: 3, h: 3 }), near, side: near ? side : null };
  // a way to somewhere: no room is named, and the place is the end of it
  const target = first.map(m => m.room && !m.place && anchors.includes(m) ? { ...m, place: places.find(p => p.kind === m.room)?.id } : m).filter(m => m.place && !m.purpose), toM = (() => {
    const re = new RegExp(`\\b(?:to|into|towards?|through to|as far as|reach|reaches|until|till|at|with|and|through|out to|over to|up to|onto|for|open(?: up)?|unblock|unseal|free(?: up)?|uncover|find|meets?|hit|hits|touch(?:es)?|from|get|between|join|link|connect|connects|near|by|beside|in|access|expose|see|behind|where|leads?|beyond|out|off|round)\\s+${DET}$`);
    const good = target.filter(m => re.test(noSize.slice(0, m.i))); const pool = good.length ? good : target; if (!pool.length) return null;
    const from = m => /\b(?:from|off|out of|behind|beside|between)\s+(?:\w+\s+){0,3}$/.test(noSize.slice(0, m.i)), home = m => places.find(p => p.id === m.place)?.kind === 'heart';
    return pool.find(m => !from(m) && !home(m)) || pool.find(m => !from(m)) || pool.find(m => !home(m)) || pool[0];
  })();
  const toward = /\b(?:to|into|towards?|through|reach|until|till|as far as|connect|link|join|open|unblock|unseal|with|access|lead|leads|between|uncover|expose|get (?:at|in)|let)\b/.test(rest);
  // ("clear out the rocks next to the gate": room beside it, no way to it)
  const beside = toM && BESIDE.test(noSize.slice(0, toM.i)) && dig && !/\b(?:tunnel|passage\w*|path\w*|way|route|road|corridor|connect|link|join|reach|through|access)\b/.test(rest);
  if (way && toward && !beside && !(gold && !WAYWORD.test(rest)) && !(named.length && build && !/\b(?:tunnel|passage|path|way|route|corridor|connect|link)\b/.test(rest)) && !(roomWanted && roomNoun && !/\b(?:tunnel|passage|path|way|route|corridor|connect|link|join)\b/.test(rest))) {
    if (toM) { const sure = asks || dig || !tells && !question; return out({ act: 'tunnel', to: toM.place }, sure, sure ? '' : 'talk?', { known: { to: toM.place } }); }
    if (unknown) return out(null, false, 'to', { said: unknown });
    if (dig && !kinds.length) return out(null, false, 'to');
  }
  if (roomWanted) {
    if (kinds.length > 1) return out(mk(K1), false, 'both', { kinds });
    if (missing) return out(mk(K1), false, 'where', { said: roomWord(missing.room) });
    if (unknown || vague && !near) return out(mk(K1), false, 'where', { said: unknown || vague });
    return out(mk(K1), !!(asks || (size && !tells) || (!tells && !question)), asks ? '' : 'talk?');
  }
  if (gold && (dig || GET.test(rest) || asks)) {
    if (missing || unknown) return out({ act: 'gold', near: near || 'heart', side }, false, 'where', { said: unknown || roomWord(missing.room) });
    const at = near || any?.place || 'heart';
    return out({ act: 'gold', near: at, side }, !!(asks || dig), '');
  }
  if (dig && /\b(rubble|debris|dirt|earth|soil|granite|limestone|boulders?|pillars?|area|boundary|bounds|edges?|dig|digs|mine|tunnel|excavate|carve|hollow|burrow|rock|rocks|wall|stone|space|hole|room|chamber|deeper|digging|shovel|scoop)\b/.test(rest)) {
    const at = near || any?.place || null;
    if (missing || unknown) return out({ act: 'dig', near: at || 'heart', side, ...(size || { w: 3, h: 3 }) }, false, 'where', { said: unknown || roomWord(missing.room) });
    if (at || side || size) return out({ act: 'dig', near: at || 'heart', side, ...(size || { w: 3, h: 3 }) }, asks || !tells, '');
    return asks ? out(null, false, 'where') : none;
  }
  // a room is wanted, and nobody can tell which
  if ((build || asks) && (roomNoun && asks) && !/\b(?:your|my) (?:room|place|house|office|corner)\b/.test(rest)) return out(null, false, 'what');
  if (asks && /\b(?:build|construct|erect|install|set up) (?:me |us |yourselves )?(?:an? |the |some |another )?[a-z]{3,}/.test(rest) && !/\b(?:trust|team|character|confidence|your|muscles?)\b/.test(rest)) return out(null, false, 'what');
  if (asks && (dig || way || (build && (near || unknown)))) return out(null, false, 'what');
  return none;
}

// a small model reads what code was not sure of: one line of JSON, the rooms by what they are for, the places by their looks
const FOR = { treasury: 'keeps gold', lair: 'beds, sleep', hatchery: 'food, eating', training: 'exercise, fighting practice', library: 'books, magic study', workshop: 'making traps and tools', prison: 'locking up captured heroes', torture: 'making prisoners talk' };
const LOOK = { heart: 'the iron stove with a face, the middle of the dungeon', portal: 'the purple swirling ring the monsters come out of', cavern: 'the big empty cave', hero_gate: 'the front door the heroes come in by', board: 'the wooden notice board' };
export function sortPrompt(text, { places = [], kinds = Object.keys(FOR) } = {}) {
  const ids = places.map(p => p.id), portal = places.find(p => p.kind === 'portal')?.id || ids[0], cave = places.find(p => p.kind === 'cavern')?.id || ids[0];
  return [{ role: 'system', content: 'You sort what a boss says to a digger into one JSON object. Answer with the JSON only.' },
    { role: 'user', content: `"work" is one of:
room (build a room), dig (clear rock), gold (dig out gold), tunnel (dig a way to a place), unclear (some digging or building, but which is not said), none (chat, a question, a remark, a complaint: no work asked).
"room" is one of: ${kinds.map(k => `${ROOM_LABEL[k]} (${FOR[k]})`).join(', ')}.
"place" is one of: ${places.map(p => p.id + (LOOK[p.kind] ? ` (${LOOK[p.kind]})` : '')).join(', ')}; or null if none is named; or "unknown" if the boss names a place that is not in this list.

"somewhere for the goblins to lie down, by the purple ring" -> {"work":"room","room":"${ROOM_LABEL.lair}","place":"${portal}"}
"could you open up a path to that cave" -> {"work":"tunnel","room":null,"place":"${cave}"}
"build me a bathroom" -> {"work":"unclear","room":null,"place":null}
"you dug that well" -> {"work":"none","room":null,"place":null}
"how deep does the gold go?" -> {"work":"none","room":null,"place":null}

"${String(text).replace(/"/g, "'").slice(0, 300)}" ->` }];
}
export function parseSort(answer, places = []) {
  const m = String(answer || '').match(/\{[\s\S]*?\}/); if (!m) return null; let o; try { o = JSON.parse(m[0]); } catch { return null; }
  const act = String(o.work || '').toLowerCase(); if (act === 'none') return { act: 'none' };
  const at = norm(o.place || ''), p = places.find(q => norm(q.id) === at || norm(q.id).replace(/_/g, ' ') === at.replace(/_/g, ' ')), lost = !!at && at !== 'null' && !p, kind = o.room ? roomKindOf(norm(o.room)) || (ROOM_LABEL[norm(o.room)] ? norm(o.room) : null) : null;
  if (act === 'unclear' || lost) return { act: 'unclear', kind, lost };
  if (act === 'room') return kind ? { act, kind, w: 3, h: 3, near: p?.id || null, side: null } : { act: 'unclear' };
  if (act === 'tunnel') return p ? { act, to: p.id } : { act: 'unclear' };
  if (act === 'gold') return { act, near: p?.id || 'heart', side: null };
  if (act === 'dig') return p ? { act, near: p.id, side: null, w: 3, h: 3 } : { act: 'unclear' };
  return null;
}

// a model reads what code could not: the same intent as JSON
export function modelPrompt(text, places) {
  return [
    { role: 'system', content: 'You turn an apprentice villain\'s order to the kobolds into JSON. Answer with one JSON object only.' },
    { role: 'user', content: `Places in the dungeon:\n${places.map(p => `- ${placeName(p.id, p.kind)}`).join('\n')}\n\nRoom kinds: ${Object.values(ROOM_LABEL).join(', ')}.\nDirections: north, south, east, west.\n\nOrder: "${String(text).slice(0, 300)}"\n\nAnswer with one of:\n{"act":"gold","near":"<place>","side":"<direction or null>"}  (dig out gold veins)\n{"act":"dig","near":"<place>","side":"<direction>","w":3,"h":3}  (dig out an area of rock)\n{"act":"tunnel","to":"<place>"}  (dig a passage to a place)\n{"act":"room","kind":"<room kind>","w":3,"h":3,"near":"<place or null>","side":"<direction or null>"}\n{"act":"none"}  (not an order for digging or building)` },
  ];
}
export function parseModel(answer) {
  const m = String(answer || '').match(/\{[\s\S]*\}/); if (!m) return null;
  let o; try { o = JSON.parse(m[0]); } catch { return null; }
  if (!o || !['gold', 'dig', 'tunnel', 'room'].includes(o.act)) return null;
  const side = SIDES[norm(o.side)] || null, w = Math.max(1, Math.min(9, +o.w || 3)), h = Math.max(1, Math.min(9, +o.h || 3));
  if (o.act === 'room') return roomKindOf(o.kind) ? { act: 'room', kind: roomKindOf(o.kind), w, h, near: o.near || null, side } : null;
  if (o.act === 'tunnel') return o.to ? { act: 'tunnel', to: o.to } : null;
  if (o.act === 'dig') return { act: 'dig', near: o.near || 'heart', side, w, h };
  return { act: 'gold', near: o.near || 'heart', side };
}

// ---------------------------------------------------------------- intent -> squares
const centreOf = p => ({ x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 });
const K = (x, z) => x + ',' + z;
// (by its id, its kind, or any word for it: a model answers "furnace" or "the dormitory")
function anchor(map, id) { const t = norm(id).replace(/^the /, ''), p = map.places.find(q => q.id === id) || map.places.find(q => q.kind === id) || map.places.find(q => q.id === placeIn(t, map.places)) || (roomKindOf(t) && map.places.find(q => q.kind === roomKindOf(t))); return p ? { ...centreOf(p), p } : null; }
// is (x, z) on the given side of the anchor place (beyond its edge, within a cone)?
function onSide(a, side, x, z) {
  if (!side) return true;
  const [dx, dz] = DIR[side], rx = x - a.x, rz = z - a.z, along = rx * dx + rz * dz, across = Math.abs(rx * dz - rz * dx);
  return along > 0 && across <= along + 1.5;
}
// the open floor next to the dungeon you own: where a tunnel starts
function dugFrom(map, x, z) { return map.isOpen ? map.isOpen(x, z) : map.isFloor(x, z); }
// cheapest path through rock from any open square to a goal (the squares of rock to dig), 4-way
// (keeper-place.js: the cheapest way through the rock to any of these squares; from a place, when one is named and reached)
export function digWay(map, goals, from = null) {
  goals = goals.flatMap(c => map.isRock(c.x, c.z) ? [c] : [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => ({ x: c.x + x, z: c.z + z })).filter(q => map.isRock(q.x, q.z)));   // (a sealed place: the rock round it)
  const p = from && { ...map, isOpen: (x, z) => map.isOpen(x, z) && x >= from.x0 - 1 && x <= from.x1 + 1 && z >= from.z0 - 1 && z <= from.z1 + 1 }; return (p && tunnel(p, goals, boundsOf(map))) || tunnel(map, goals, boundsOf(map));
}
function tunnel(map, goals, bounds) {
  const goal = new Set(goals.map(c => K(c.x, c.z))), dist = new Map(), q = [];
  for (let x = bounds.x0; x <= bounds.x1; x++) for (let z = bounds.z0; z <= bounds.z1; z++) if (dugFrom(map, x, z)) { dist.set(K(x, z), 0); q.push([0, x, z, null]); }
  const prev = new Map();
  while (q.length) {
    q.sort((a, b) => a[0] - b[0]); const [d, x, z] = q.shift();
    if (goal.has(K(x, z))) { const out = []; let k = K(x, z); while (k && map.isRock(...k.split(',').map(Number))) { const [cx, cz] = k.split(',').map(Number); out.push({ x: cx, z: cz }); k = prev.get(k); } return out.reverse(); }
    for (const [ex, ez] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + ex, nz = z + ez; if (nx < bounds.x0 || nx > bounds.x1 || nz < bounds.z0 || nz > bounds.z1) continue;
      const rock = map.isRock(nx, nz); if (rock && map.isEdge(nx, nz)) continue;
      if (!rock && !goal.has(K(nx, nz)) && !dugFrom(map, nx, nz)) continue;
      const nd = d + (rock ? 1 : .01); if (nd < (dist.get(K(nx, nz)) ?? 1e9)) { dist.set(K(nx, nz), nd); prev.set(K(nx, nz), K(x, z)); q.push([nd, nx, nz]); }
    }
  }
  return null;
}
function boundsOf(map) { const b = map.bounds; if (b) return b; const xs = map.places.flatMap(p => [p.x0, p.x1]), zs = map.places.flatMap(p => [p.z0, p.z1]); return { x0: Math.min(...xs) - 20, x1: Math.max(...xs) + 20, z0: Math.min(...zs) - 20, z1: Math.max(...zs) + 20 }; }
const sideName = s => ({ n: 'north', s: 'south', e: 'east', w: 'west' }[s] || '');

// what the words ask for, or the nearest thing that can be kept: smaller, or on another side. `instead` says what could not be
// done, and then nobody starts before a yes ("nine beds right below the vault" was two beds to the east, 2026-12-19)
// (where a room with no landmark would stand: ", west of the furnace")
function beside(cells, map) {
  const c = cells.reduce((a, q) => ({ x: a.x + q.x / cells.length, z: a.z + q.z / cells.length }), { x: 0, z: 0 });
  const [p, o] = map.places.filter(p => p.kind !== 'board').map(p => [p, centreOf(p)]).sort((a, b) => Math.hypot(a[1].x - c.x, a[1].z - c.z) - Math.hypot(b[1].x - c.x, b[1].z - c.z))[0] || []; if (!p) return '';
  const dx = c.x - o.x, dz = c.z - o.z; return `, ${Math.abs(dx) > Math.abs(dz) ? dx < 0 ? 'east' : 'west' : dz < 0 ? 'north' : 'south'} of the ${placeName(p.id, p.kind)}`;
}
export function planNear(intent, map) {
  const r = plan(intent, map); if (intent?.act !== 'room' || intent.error || !r.error) return r;
  const { w = 3, h = 3 } = intent, label = roomWord(intent.kind), smaller = [[4, 4], [4, 3], [3, 3]].filter(([a, b]) => a * b < w * h);
  const at = intent.near && placeName(intent.near, map.places.find(p => p.id === intent.near)?.kind), where = at ? `${intent.side ? sideName(intent.side) + ' of' : 'by'} the ${at}` : 'there', size = intent.beds ? `${intent.beds} beds` : `a ${w}×${h} ${label}`;
  if (intent.wall) for (const t of [...smaller.map(([a, b]) => ({ w: a, h: b })), { wall: null }, ...smaller.map(([a, b]) => ({ w: a, h: b, wall: null }))]) { const i = { ...intent, ...t }, q = plan(i, map); if (!q.error) return { ...q, text: q.text + (i.wall ? '' : beside(q.room.cells, map)), instead: r.error, intent: i }; }
  if (intent.corner) for (const t of [...smaller.map(([a, b]) => ({ w: a, h: b })), { corner: null, side: null }, ...smaller.map(([a, b]) => ({ w: a, h: b, corner: null, side: null }))]) { const i = { ...intent, ...t, near: intent.near || map.places.find(p => p.kind === 'cavern')?.id || null }, q = plan(i, map); if (!q.error) return { ...q, text: q.text + (i.corner ? '' : beside(q.room.cells, map)), instead: r.error, intent: i }; }
  const tries = [...smaller.map(([a, b]) => ({ w: a, h: b })), ...(intent.side ? [{ side: null }, ...smaller.map(([a, b]) => ({ w: a, h: b, side: null }))] : []), ...(intent.near ? [{ near: null, side: null }, ...smaller.map(([a, b]) => ({ w: a, h: b, near: null, side: null }))] : [])];
  for (const t of tries) { const i = { ...intent, ...t }, q = plan(i, map); if (!q.error) return { ...q, text: q.text + (i.near ? '' : beside(q.room.cells, map)), instead: `there is no room for ${size} ${where}`, intent: i }; }
  return r;
}
// "in the top left corner of the big cave": the corner of the place named (else of the cave), or its middle
function cornerSpot(intent, map) {
  const c = intent.corner; if (!c) return null; const a = intent.near && anchor(map, intent.near), p = a?.p || map.places.find(q => q.kind === 'cavern') || map.places.find(q => q.kind === 'heart'); if (!p) return null;
  return { p, x: c.mid || !c.x ? (p.x0 + p.x1) / 2 : c.x === 'e' ? p.x0 : p.x1, z: c.mid || !c.z ? (p.z0 + p.z1) / 2 : c.z === 'n' ? p.z0 : p.z1, any: !c.mid && !c.x && !c.z, name: c.mid ? 'middle' : `${c.z ? sideName(c.z) : ''}${c.x && c.z ? '-' : ''}${c.x ? sideName(c.x) : ''} corner`.trim() };
}
export function plan(intent, map) {
  if (!intent) return { dig: [], room: null, error: 'no order' };
  if (intent.error) return { dig: [], room: null, error: intent.error };
  const B = boundsOf(map), inB = (x, z) => x >= B.x0 && x <= B.x1 && z >= B.z0 && z <= B.z1;
  const a = intent.near ? anchor(map, intent.near) : null, near = placeName(a?.p.id || intent.near || 'heart', a?.p.kind);
  if (intent.near && !a && intent.act !== 'room') return { dig: [], room: null, error: `there is no place called "${placeName(intent.near)}"` };
  if (intent.act === 'gold') {
    // the vein squares, grouped; the group nearest the anchor on that side; with the tunnel to it
    const veins = []; for (let x = B.x0; x <= B.x1; x++) for (let z = B.z0; z <= B.z1; z++) if (map.isVein(x, z)) veins.push({ x, z });
    const groups = [], seen = new Set();
    for (const v of veins) { if (seen.has(K(v.x, v.z))) continue; const g = [], st = [v]; seen.add(K(v.x, v.z)); while (st.length) { const c = st.pop(); g.push(c); for (const [ex, ez] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const k = K(c.x + ex, c.z + ez); if (!seen.has(k) && map.isVein(c.x + ex, c.z + ez)) { seen.add(k); st.push({ x: c.x + ex, z: c.z + ez }); } } } groups.push(g); }
    const at = a || { x: 0, z: 0 };
    const not = new Set((intent.avoid || []).map(c => K(c.x, c.z)));   // ("no, the other one")
    const cand = groups.filter(g => !g.some(c => not.has(K(c.x, c.z)))).filter(g => g.some(c => onSide(at, intent.side, c.x, c.z))).map(g => ({ g, d: Math.min(...g.map(c => Math.hypot(c.x - at.x, c.z - at.z))) })).sort((p, q) => p.d - q.d);
    if (!cand.length) return { dig: [], room: null, error: intent.side ? `no gold to the ${sideName(intent.side)} of the ${near}` : 'no gold left to dig' };
    // "all the gold": every vein that can be got at, one tunnel after another
    if (intent.all && cand.length > 1) {
      const dug = new Map(); let n = 0, v = 0; const later = { ...map, isRock: (x, z) => map.isRock(x, z) && !dug.has(K(x, z)), isFloor: (x, z) => map.isFloor(x, z) || dug.has(K(x, z)), isOpen: map.isOpen ? (x, z) => map.isOpen(x, z) || dug.has(K(x, z)) : undefined };
      for (const { g } of cand.slice(0, 8)) { const p = tunnel(later, g, B); if (!p) continue; v++; n += g.length; for (const c of [...p, ...g]) dug.set(K(c.x, c.z), c); if (dug.size > 70) break; }
      if (v) return { dig: [...dug.values()], room: null, text: `dig out ${n} squares of gold in ${v} vein${v > 1 ? 's' : ''}${dug.size > n ? ` (with tunnels of ${dug.size - n})` : ''}` };
    }
    const g = cand[0].g, path = tunnel(map, g, B);
    if (!path) return { dig: [], room: null, error: 'the gold cannot be reached' };
    const dig = [...new Map([...path, ...g].map(c => [K(c.x, c.z), c])).values()];
    return { dig, room: null, text: `dig out ${g.length} square${g.length > 1 ? 's' : ''} of gold${intent.side ? ` ${sideName(intent.side)} of the ${near}` : ''}${path.length > g.length ? ` (with a tunnel of ${dig.length - g.length})` : ''}` };
  }
  if (intent.act === 'trap') {   // on the way the heroes take: from the gate (or the place named) to the furnace, open floor, no room on it
    const h = anchor(map, 'heart'), from = a || anchor(map, 'hero_gate'), open = (x, z) => map.isOpen ? map.isOpen(x, z) : map.isFloor(x, z); if (!from || !h) return { dig: [], room: null, error: 'there is nowhere to put it' };
    const st = []; for (let x = Math.floor(from.p.x0); x <= Math.ceil(from.p.x1); x++) for (let z = Math.floor(from.p.z0); z <= Math.ceil(from.p.z1); z++) st.push({ x, z });
    const came = new Map(st.map(c => [K(c.x, c.z), null])), q = st.slice(); let end = null; const atHeart = c => c.x >= h.p.x0 - 2 && c.x <= h.p.x1 + 2 && c.z >= h.p.z0 - 2 && c.z <= h.p.z1 + 2;
    while (q.length && !end) { const c = q.shift(); if (atHeart(c)) { end = c; break; } for (const [ex, ez] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = { x: c.x + ex, z: c.z + ez }, k = K(n.x, n.z); if (came.has(k) || !inB(n.x, n.z) || !open(n.x, n.z)) continue; came.set(k, c); q.push(n); } }
    let way = []; for (let c = end; c; c = came.get(K(c.x, c.z))) way.unshift(c); if (!way.length) way = [...came.keys()].map(k => ({ x: +k.split(',')[0], z: +k.split(',')[1] }));
    const inside = c => c.x >= from.p.x0 && c.x <= from.p.x1 && c.z >= from.p.z0 && c.z <= from.p.z1, cells = way.filter(c => map.isFloor(c.x, c.z) && !inside(c) && !map.isTrap?.(c.x, c.z)).filter((c, i, all) => all.length < 3 || i % 2 === 1).slice(0, intent.n || 1);
    if (!cells.length) return { dig: [], room: null, error: `there is no open floor by the ${near} to put a trap on` };
    return { dig: [], room: null, trap: cells, text: `${cells.length > 1 ? cells.length + ' traps' : 'a trap'} by the ${placeName(from.p.id, from.p.kind)}, on the way to the furnace` };
  }
  if (intent.act === 'tunnel') {
    const to = anchor(map, intent.to); if (!to) return { dig: [], room: null, error: `there is no place called "${placeName(intent.to)}"` };
    const goals = []; for (let x = Math.floor(to.p.x0); x <= Math.ceil(to.p.x1); x++) for (let z = Math.floor(to.p.z0); z <= Math.ceil(to.p.z1); z++) goals.push({ x, z });
    // the squares around the place (rock) are the goal: the place itself is open floor
    const ring = []; for (const c of goals) for (const [ex, ez] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (map.isRock(c.x + ex, c.z + ez)) ring.push({ x: c.x + ex, z: c.z + ez });
    if (goals.some(c => map.isFloor(c.x, c.z)) && !ring.length) return { dig: [], room: null, error: `the ${placeName(intent.to)} is already open to the dungeon` };
    const path = tunnel(map, ring.length ? ring : goals, B);
    if (!path || !path.length) return { dig: [], room: null, error: `the ${placeName(intent.to)} is already reachable` };
    return { dig: path, room: null, text: `dig a tunnel to the ${placeName(intent.to)} (${path.length} square${path.length > 1 ? 's' : ''})` };
  }
  // a rectangle w x h: on open floor if one fits near the anchor, else dug out of the rock beside the dungeon
  const w = intent.w || 3, h = intent.h || 3, at = a || anchor(map, 'heart') || { x: 0, z: 0 };
  const rects = [], spot = intent.act === 'room' ? cornerSpot(intent, map) : null, shun = intent.notNear && map.places.find(q => q.id === intent.notNear), wall = intent.act === 'room' && intent.wall && a ? intent.wall : null,
    // (a cave's corner is round: the nearest to it that fits is in it, unless another room has it)
    cornered = spot && !spot.any && spot.name !== 'middle' && !map.places.some(q => q !== spot.p && q.x0 != null && ROOM_LABEL[q.kind] && (!intent.corner.x || (intent.corner.x === 'e' ? q.x0 <= spot.p.x0 + 1 : q.x1 >= spot.p.x1 - 1)) && (!intent.corner.z || (intent.corner.z === 'n' ? q.z0 <= spot.p.z0 + 1 : q.z1 >= spot.p.z1 - 1))), reach1 = cornered ? 4.5 : 1.5, off = new Set((intent.avoid || []).map(c => K(c.x, c.z)));
  for (let x = B.x0; x <= B.x1 - w + 1; x++) for (let z = B.z0; z <= B.z1 - h + 1; z++) {
    const cells = []; let floor = 0, rock = 0, bad = false;
    for (let i = 0; i < w && !bad; i++) for (let j = 0; j < h; j++) { const cx = x + i, cz = z + j; if (!inB(cx, cz) || map.isEdge(cx, cz) || map.reserved?.(cx, cz, intent.kind)) { bad = true; break; } if (map.isFloor(cx, cz)) floor++; else if (map.isRock(cx, cz)) rock++; else { bad = true; break; } cells.push({ x: cx, z: cz }); }
    if (bad) continue;
    const c = { x: x + (w - 1) / 2, z: z + (h - 1) / 2 };
    if (off.size && cells.some(q => off.has(K(q.x, q.z)))) continue;
    if (shun && cells.some(q => q.x >= shun.x0 - 2 && q.x <= shun.x1 + 2 && q.z >= shun.z0 - 2 && q.z <= shun.z1 + 2)) continue;   // ("not next to my gold")
    if (wall) {   // ("up against the north wall" of a place: open floor, with rock all along that side of it)
      const p = a.p, [ex, ez] = DIR[wall], rim = cells.filter(q => !cells.some(r => r.x === q.x + ex && r.z === q.z + ez)), on = rim.filter(q => map.isRock(q.x + ex, q.z + ez)).length; if (rock || !on || !cells.every(q => q.x >= p.x0 && q.x <= p.x1 && q.z >= p.z0 && q.z <= p.z1)) continue;
      rects.push({ cells, floor, rock, score: (rim.length - on) * 6 + Math.abs((ex ? c.x - (ex < 0 ? p.x0 : p.x1) : c.z - (ez < 0 ? p.z0 : p.z1))) * 2 + Math.hypot(c.x - at.x, c.z - at.z) * .1, c }); continue;
    }
    if (spot) {   // (inside the place, its own corner on that corner; "a corner": any of the four)
      const p = spot.p, fits = cells.every(q => q.x >= p.x0 && q.x <= p.x1 && q.z >= p.z0 && q.z <= p.z1), xs = [x, x + w - 1], zs = [z, z + h - 1]; if (!fits) continue;
      const gap = spot.any ? Math.min(...[p.x0, p.x1].flatMap(X => [p.z0, p.z1].map(Z => Math.min(...xs.map(q => Math.abs(q - X))) + Math.min(...zs.map(q => Math.abs(q - Z)))))) : spot.name === 'middle' ? Math.max(Math.abs(c.x - spot.x), Math.abs(c.z - spot.z)) : (intent.corner.x ? Math.min(...xs.map(q => Math.abs(q - spot.x))) : 0) + (intent.corner.z ? Math.min(...zs.map(q => Math.abs(q - spot.z))) : 0);
      if (gap > reach1 || cornered && ((intent.corner.x && (c.x - (p.x0 + p.x1) / 2) * (spot.x - (p.x0 + p.x1) / 2) <= 0) || (intent.corner.z && (c.z - (p.z0 + p.z1) / 2) * (spot.z - (p.z0 + p.z1) / 2) <= 0))) continue; rects.push({ cells, floor, rock, score: gap * 3 + rock, c }); continue;
    }
    if (a && intent.side && !onSide(at, intent.side, c.x, c.z)) continue;
    // touching the dungeon (a rock rectangle must border open floor to be dug)
    const touches = cells.some(q => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ex, ez]) => dugFrom(map, q.x + ex, q.z + ez) && !cells.some(r => r.x === q.x + ex && r.z === q.z + ez)));
    if (!floor && !touches) continue;
    const d = Math.hypot(c.x - at.x, c.z - at.z);
    rects.push({ cells, floor, rock, score: d + rock * (intent.act === 'room' ? 1.2 : 0) - (intent.act === 'dig' ? rock * .2 : 0), c });
  }
  if (intent.act === 'dig') {
    const r = rects.filter(q => q.rock === w * h).sort((p, q) => p.score - q.score)[0];
    if (!r) return { dig: [], room: null, error: `no solid rock ${w}×${h} there to dig` };
    return { dig: r.cells, room: null, text: `dig out a ${w}×${h} space${intent.side ? ` ${sideName(intent.side)} of the ${near}` : ''}` };
  }
  // (as far as can be from a place: inside the one named)
  const away = intent.far && anchor(map, intent.far); if (away && a) { const f = rects.filter(q => q.cells.every(c => c.x >= a.p.x0 && c.x <= a.p.x1 && c.z >= a.p.z0 && c.z <= a.p.z1)); if (f.length) { for (const q of f) q.score = -Math.hypot(q.c.x - away.x, q.c.z - away.z); rects.length = 0; rects.push(...f); } }
  const r = rects.sort((p, q) => p.score - q.score)[0];
  // "in the cavern" means there or right beside it, not solid rock on the far side of the dungeon
  const gap = r && a ? Math.max(0, Math.min(...r.cells.map(c => Math.max(a.p.x0 - c.x, c.x - a.p.x1, a.p.z0 - c.z, c.z - a.p.z1)))) : 0;
  if (!r && spot) { const p = spot.p, taken = map.places.find(q => q !== p && q.x0 != null && ROOM_LABEL[q.kind] && (!intent.corner.x || (intent.corner.x === 'e' ? q.x0 <= p.x0 + 1 : q.x1 >= p.x1 - 1)) && (!intent.corner.z || (intent.corner.z === 'n' ? q.z0 <= p.z0 + 1 : q.z1 >= p.z1 - 1))); return { dig: [], room: null, error: taken && !spot.any && spot.name !== 'middle' ? `the ${spot.name} of the ${placeName(p.id, p.kind)} is taken: the ${placeName(taken.id, taken.kind)} stands there` : `a ${w}×${h} ${roomWord(intent.kind)} does not fit in ${spot.any ? 'any corner' : `the ${spot.name}`} of the ${placeName(p.id, p.kind)}` }; }
  if (!r && wall) return { dig: [], room: null, error: `there is no free ${w}×${h} along the ${sideName(wall)} wall of the ${near}${shun ? ` that is not beside the ${placeName(shun.id, shun.kind)}` : ''}` };
  if (!r || gap > 3) return { dig: [], room: null, error: `no room for a ${w}×${h} ${roomWord(intent.kind)} ${a ? `by the ${near}` : 'there'}, try a smaller one` };
  const dig = r.cells.filter(c => map.isRock(c.x, c.z));
  return { dig, room: { kind: intent.kind, cells: r.cells }, text: `${w === 8 ? 'an' : 'a'} ${w}×${h} ${roomWord(intent.kind)}${spot ? ` in ${spot.any ? 'a corner' : `the ${spot.name}`} of the ${placeName(spot.p.id, spot.p.kind)}` : wall ? ` against the ${sideName(wall)} wall of the ${near}` : away ? ` in the ${near}, far from the ${placeName(away.p.id, away.p.kind)}` : a && intent.near ? `${intent.side ? ` ${sideName(intent.side)} of` : ' by'} the ${near}` : ''}${shun ? `, away from the ${placeName(shun.id, shun.kind)}` : ''}${dig.length ? ` (${dig.length} square${dig.length > 1 ? 's' : ''} to dig first)` : ''}` };
}
