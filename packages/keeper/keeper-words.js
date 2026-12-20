// keeper-words.js: what things are called in the player's dungeon, the Academy of Malice's examination hall. The code's own
// names (kinds: heart, lair, hatchery, torture...) stay as they were, for links, saves and other packages; everything a
// player or a model reads goes through here, and the parsers know the new words and the old ones.
export const ROOM_LABEL = { lair: 'dormitory', hatchery: 'canteen', treasury: 'treasury', training: 'gym', library: 'library', workshop: 'workshop', prison: 'lost property office', torture: 'detention room' };
export const PLACE_LABEL = { heart: 'furnace', portal: 'portal', cavern: 'cavern', gate: 'front gate', hero_gate: 'front gate', board: 'notice board' };
// the words for each kind of room in a player's order (keeper-plan.js)
export const ROOM_WORDS = {
  lair: /\b(bunk ?beds?|bunk ?houses?|sleeping (spot|area|den|hall|corner)|dormitor(y|ies)|dorms?|lairs?|bed ?rooms?|beds|barracks|bunk(s| ?rooms?)?|sleeping (room|quarters|place)|(somewhere|(a )?place|room) (for [\w ]{1,20} )?to sleep)\b/,
  hatchery: /\b(cafes?|diners?|restaurants?|pantr(y|ies)|eater(y|ies)|food (hall|court|room|store|place)|canteens?|cafeterias?|refector(y|ies)|mess ?halls?|dining (halls?|rooms?)|hatcher(y|ies)|chickens?|kitchens?|food|larder|farm|feeding|(somewhere|(a )?place|room) (for [\w ]{1,20} )?to eat)\b/,
  treasury: /\b(strong ?rooms?|chest rooms?|(gold|money|coins?|cash|loot|treasure)[ -]?(rooms?|stores?|storage|stash|hoard|pit|house|cellar|chamber|vault)|treasur(y|ies)|treasure ?rooms?|vaults?|gold ?rooms?|bank|bursar(y|ies))\b/,
  training: /\b(boxing (ring|club|room)|work ?out (room|place|area)|fitness (room|centre|center|suite)|training( rooms?| grounds?)?|gymnasiums?|gyms?|dojo|arena|drill ?(hall|room)?)\b/,
  library: /\b(librar(y|ies)|book rooms?|reading (rooms?|nook|corner|place)|study|studies|research( room)?|archives?|books?)\b/,
  workshop: /\b(workshops?|work ?rooms?|tool ?(sheds?|rooms?)|trap (rooms?|factory|shop)|tinker\w* (rooms?|shed|den|place)|forges?|smithy|smithies|crafting|factory)\b/,
  prison: /\b(lost (and|&|n) found|cages?|slammer|cell ?blocks?|lock ?ups?|holding (cells?|pens?|rooms?|area)|lost[ -]property( offices?| rooms?)?|prisons?|jails?|cells|dungeon cells|brig|gaol)\b/,
  torture: /\b((tickl\w+|interrogation|questioning|confession) (chambers?|rooms?|places?|parlou?rs?|dens?|booths?|cells?)|detentions?( rooms?| halls?| chambers?)?|torture( chamber| room)?|persuasion( chamber| room)?|interrogation( room)?|questioning room)\b/,
};
export const HEART = /\b(furnace|boiler|(dungeon )?heart)\b/;
// what a creature asked to go somewhere may hear the place called (promise-core.js: the first is the one it says)
export const PLACE_WORDS = {
  heart: ['furnace', 'academy furnace', 'boiler', 'dungeon heart', 'heart', 'core'], portal: ['portal', 'purple ring'],
  gate: ['front gate', 'heroes gate', "heroes' gate", 'hero gate', 'gate', 'entrance', 'front door', 'way in'], cavern: ['cavern', 'cave'],
  lair: ['dormitory', 'dorm', 'lair', 'beds', 'bedroom', 'sleeping quarters', 'sleep', 'sleeps', 'sleeping'], hatchery: ['canteen', 'cafeteria', 'mess hall', 'refectory', 'hatchery', 'kitchen', 'larder', 'food store', 'food', 'chickens'],
  treasury: ['treasury', 'treasure room', 'vault', 'bursary'], training: ['gym', 'gymnasium', 'training room', 'training', 'dummies'], library: ['library', 'books', 'bookcases'], workshop: ['workshop', 'forge', 'anvil'],
  prison: ['lost property office', 'lost property', 'prison', 'jail', 'cells'], torture: ['detention room', 'detention', 'torture chamber', 'torture room', 'chamber'],
};
PLACE_WORDS.hero_gate = PLACE_WORDS.gate;
// a room kind from any word for it ("dormitory", "lair"), or null
export const roomKindOf = w => { const t = String(w || '').toLowerCase().replace(/_/g, ' '); return ROOM_LABEL[t] ? t : Object.keys(ROOM_WORDS).find(k => ROOM_LABEL[k] === t) || Object.keys(ROOM_WORDS).find(k => ROOM_WORDS[k].test(t)) || null; };
// a place's name on the screen, from its id or kind: "heart" -> "furnace", "lair 2" -> "dormitory 2"
export const placeName = (id, kind = '') => { const s = String(id || ''), m = s.match(/^(.*?)( \d+)?$/), n = m[2] || ''; return (ROOM_LABEL[m[1]] || PLACE_LABEL[m[1]] || (PLACE_LABEL[kind] && m[1] === kind ? PLACE_LABEL[kind] : m[1].replace(/_/g, ' '))) + n; };

// ---- orders in a player's own words (keeper-plan.js readOrder): what each room is FOR, how a place LOOKS
// (a first player never said "treasury" or "portal": "a room to keep the gold in", "the purple swirly thing", 2026-12-19)
const KEEP = '(?:keep|keeps|keeping|store|stores|storing|stash|stashing|stack|hoard|hoarding|save|saving|pile|put|puts|putting|hide|hiding|hold|holds|holding|lock(?: (?:up|away))?|locking(?: (?:up|away))?|guard|guarding|count|counting)';
const ROOMISH = '(?:room|rooms|place|space|spot|somewhere|someplace|hall|chamber|area|corner|nook|den|hole|house|office|store|storage|shed|cellar|closet|cupboard|pen|cage)';
export const ROOM_NOUN = new RegExp(`\\b${ROOMISH}\\b`);
export const PURPOSE = {
  treasury: new RegExp(`\\b${KEEP}\\b[^.!?]{0,24}\\b(?:gold|money|coins?|cash|loot|treasures?|riches|wealth|valuables|shinies|shiny (?:stuff|things?|bits)|savings)\\b|\\b(?:gold|money|coin|cash|loot|treasure)[ -]?(?:room|store|storage|stash|hoard|pit|house|box|cellar|place|hall|chamber|pile)s?\\b|\\b(?:strong ?rooms?|safes?|piggy ?banks?|coffers?|money ?box)\\b|(?:\\bfor|\\b(?:room|place|store|house|full|hall|pile|box|chamber)s? of) (?:all )?(?:the |our |my |your )?(?:gold|money|coins|cash|loot|riches|valuables)\\b`),
  lair: /\b(sleep\w*|slumber\w*|nap|naps|napping|snooz\w*|doz(?:e|ing)|kip|snor(?:e|es|ing)|bed down|lie down|lay down (?:their|your) heads?|(?:get|have|take) (?:some |a )?rest|rest(?:ing)? (?:up|at night|their)|for resting|pillows?|mattress\w*|blankets?|hammocks?|cots?|bunkhouse|shut ?eye|pyjamas|pajamas|(?:spend|for) the night|quarters|crash)\b/,
  hatchery: /\b(eat\w*|feed\w*|fed|meals?|dinners?|lunch\w*|breakfasts?|suppers?|snack\w*|cook\w*|grub hall|soups?|stews?|pies?|hungry|hunger|starv\w*|munch\w*|chow|nosh|scoff|dine|dining|fill (?:their|your) (?:bell\w+|stomachs?)|bellies|tables? and (?:benches|chairs)|restaurant|cafe|diner|pantry|buffet|chefs?)\b/,
  training: /\b(train(?:ing)?|practi[sc]e|practi[sc]ing|exercis\w*|work ?outs?|working out|work out|spar(?:ring)?|punch\w*|lift(?:ing)? (?:weights?|heavy)|weights|muscles?|get (?:stronger|fitter|tougher|fit|strong)|build up (?:strength|their)|toughen\w*|fitness|fight(?:ing)? (?:practi[sc]e|each other|dummies|lessons)|learn(?:ing)? (?:to|how to) fight|boxing|dumm(?:y|ies)|hit things|whack\w*|sweat)\b/,
  library: /\b(read(?:ing)?(?! (?:that|this|my|me))|books?|bookshel\w*|scrolls?|tomes?|spells?|spellbooks?|magic(?:al)? (?:research|studies|stuff|study|lessons|books?)|research\w*|stud(?:y|ies|ying)|learn(?:ing)?(?: (?:new )?(?:magic|spells|things|stuff))|scholars?|wizards?|warlocks?|knowledge|think(?:ing)? deep|lightning)\b/,
  workshop: /\b(traps?|tools?|tinker\w*|hammer\w*|craft\w*|build(?:ing)? (?:things|stuff|contraptions?|gadgets?|spikes)|mak(?:e|ing) (?:things|stuff|contraptions?|gadgets?|spikes?|spiky|nasty|weapons?)|contraptions?|gadgets?|gizmos?|invent\w*|anvils?|carpent\w*|assembl\w* (?:things|stuff|spikes))\b/,
  prison: /\b((?:lock|shut|keep|put|hold|stick|chuck|throw|store|stash|park|cage)\w*(?: up| in| away)?[^.!?]{0,24}\b(?:heroes|hero|prisoners?|captives?|captured|intruders?|knights?|adventurers?|do-?gooders?|pupils|goody|them when we (?:catch|get))|(?:heroes|prisoners?|captives?|intruders?|knights?|captured \w+|catch|caught|capture|captured)\b[^.!?]{0,30}\b(?:go|stay|kept|locked|held|keep|lock|wait|sit|rot)|lost (?:and|&|n) found|lock-?ups?|cages?|captives?|behind bars|slammer|clink|holding (?:cells?|pens?|area)|dungeon cells?|cells?|no escape|can'?t (?:escape|get out|run away))\b/,
  torture: /\b(question\w*|interrogat\w*|tickl\w*|feathers?|confess\w*|(?:make|making|get|getting|persuad\w*|convinc\w*)\b[^.!?]{0,24}\b(?:talk|talking|speak|sing|squeal|spill|confess|chatty|tell)|spill (?:the beans|their|secrets?)|secrets? out|naughty|punish\w*|discipline|squeal)\b/,
};
// how the fixed places look to somebody who does not know their names
export const LOOKS = {
  portal: /\b(?:(?:big |giant |glowing |shiny |weird |spinning |swirly |swirling |magic(?:al)? |spooky |round |bright |that |funny |strange |glowy )*(?:purple|violet|pink|lilac|mauve)(?: (?:\w+ ){0,2}(?:ring|swirl\w*|thing\w*|circle|hole|whirl\w*|vortex|spiral|glow\w*|light|door|gate|gateway|disc|disk|puddle|pool|portal|bit|stuff|spinny|magic|one))?|swirl(?:y|ing|ies|s)?(?: (?:\w+ ){0,2}(?:ring|thing\w*|circle|hole|door|light|gate|disc|pool|bit|stuff))?|whirl(?:pool|y|ing)\w*(?: (?:thing|ring))?|vortex|spinn(?:y|ing)(?: (?:\w+ )?(?:thing|ring|circle|hole|light|disc))|spiral|magic(?:al)? (?:door\w*|gate\w*|ring|circle|hole)|gateway|teleport\w*|(?:(?:purple|staff|monster|creature) )*(?:spawn\w*|arrivals?|summoning) (?:swirl\w*|vortex|point|ring|circle|door|gate|portal|hole|spot|place)|(?:where|from where|that|which) (?:the |our |my |all |new |your )*(?:monsters?|creatures?|staff|goblins?|recruits?|minions?|applicants?|workers?|helpers?)(?: \w+){0,2} (?:come|comes|arrive|arrives|appear|appears|turn up|pop|pops|show up|step)\w*(?: (?:in|out|from|through|up))*)\b/,
  cavern: /\b(?:(?:big|large|huge|giant|wide|great|natural|empty|open|enormous|massive|vast|roomy)(?: (?:big|large|huge|wide|open|empty|dark|old|natural|hollow|rocky))* (?:cave|caves|cavern|space|hall|hollow|hole|area|room|chamber|void|grotto|place|bit)|caves?|grotto|cavernous \w+|hollow)\b/,
  heart: /\b(?:(?:big |giant |iron |metal |old |hot |black |round |grinning |smiling |scary |ugly )*(?:stove|oven|kettle|cauldron|pot|burner|heater|fire(?:place)?|metal (?:thing|monster|beast|face)|iron (?:thing|monster|beast|face)|pot ?belly|grinning (?:thing|face|pot|\w+)|(?:thing|pot|stove|one|lump|machine|metal|iron)(?: \w+){0,2} (?:with|that has|has got) (?:a |the |that )?(?:\w+ ){0,2}(?:face|grin|teeth|smile|mouth|eyes)|face)|where (?:the |our )?fire (?:is|burns))\b/,
  gate: /\b(?:(?:front|main|way|big) ?(?:door\w*|entrance|gates?|way in)|entrance|way in|(?:where|which|that) (?:the |those |all )*(?:heroes|knights?|enem\w+|intruders?|good ?guys|do-?gooders?|adventurers?|baddies|goodies|visitors)(?: \w+){0,2} (?:come|comes|enter|enters|get|gets|arrive|arrives|walk|march|break|barge|show|turn|storm|burst)\w*(?: (?:in|from|through|up|down))*|(?:hero(?:es)?|raid(?:ers?)?|knights?|enem(?:y|ies)|main|wooden|castle|outer|entry|entrance)(?:'s|')? ?(?:(?:entry|entrance|wooden|front|iron|main|hero|raid) )?(?:doors?|gates?|entrance|entry)|portcullis|entry ?way)\b/,
  board: /\b(?:(?:wooden |big |little |job |jobs |notice ?|sign ?|bulletin |message |wanted )*(?:board|sign ?post|sign|signs|noticeboard|poster|placard|notice|billboard|advert)|two posts|posts)\b/,
};

// "you're free to go, and here's ten gold", "go home", "you're fired": is somebody let go by these words? ->
// { gold, word: a promise to do it later ("tell me and you walk out tonight") } | null. Not a question, a threat or a "not".
const NUMS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const LETGO = /\b(you(?:'re| are)(?: all| now| both)? (?:free|released|dismissed|fired|sacked|at liberty)(?! (?:labou?r|work|food|range|of charge))|you (?:can|may|could)(?: now| all| both)? (?:go(?: home| free| now| back)?(?=\s*(?:[,.!;]|$| and| to (?:your|school|st)| now| home))|leave(?= now|\s*[,.!;]|$| the dungeon| this place)|walk (?:out|free))|i(?:'m| am|'ll| will)?(?: now| hereby)? (?:let(?:ting)?|set(?:ting)?|releas\w+|free(?:ing)?) you(?: go| free| out)?\b(?! (?:have|eat|sleep|talk|speak|rest|work))|(?:please )?(?:go|walk|run|head|get) (?:(?:on |back )?home|back to (?:school|st\.? merrimoor)|free)\b|walk out (?:of )?(?:the|by the|through the)?\s*(?:front )?(?:gate|door)\b(?! and (?:wait|guard|stand|look|see|watch|fight|stay|come|fetch|bring))|you walk (?:out|free)\b|pack your (?:bags?|things)|your freedom\b|i release you)/i;
const LATER = /\b(if|when|once|after|unless|until|first|as soon as)\b|\b(?:tell|talk|speak|confess|answer|give|help|work|say|explain|spill|sing)\b[^.!?]{0,60}\b(?:and|then|,)\s*(?:then )?(?:you|i)(?:'ll| will| can| may|'re| are)?\b/i;
export function readFreedom(text) {
  const t = String(text || '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim(); if (!t) return null;
  const parts = t.split(/(?<=[.!?;])\s+/), i = parts.findIndex(q => LETGO.test(q)); if (i < 0) return null; const q = parts[i];
  if (/\?\s*$/.test(q) && !/^(?:ok|fine|right)/.test(q)) return null;
  if (/\b(?:not|never|won't|can't|cannot|don't|nobody|no one|let me|why|who said|wish)\b/.test(q)) return null;
  const m = t.match(/\b(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty)\s+(?:(?:shiny|whole|pieces? of|lovely) )?(?:gold|coins?)\b/), gold = m && !/\byou (?:owe|pay|give) me\b/.test(t) ? NUMS[m[1]] ?? +m[1] : 0;
  return { gold: gold || 0, later: LATER.test(q) };
}

// "*sighs* Fine." -> "Fine.", but "I'm a *goblin*." keeps its word: stars mark a word that is stressed as often as something done, and
// cutting both left holes in what people said ("I'm a . 3 gold", "because I was to the bit", 2026-12-20)
// a computer's name in what is said -> a person's ("sir_pleasance1" -> "Sir Pleasance")
export const niceNames = t => String(t ?? '').replace(/\b([A-Za-z]+(?:_[A-Za-z]+)+)(\d*)\b|\b([A-Z][a-z]{2,}|[a-z]{3,})(\d{1,2})(?=['’]?s?\b)/g, (m, a, n, b) => a ? a.split('_').map(w => /^(?:the|of)$/.test(w) ? w : w.replace(/^\w/, c => c.toUpperCase())).join(' ') : b.replace(/^\w/, c => c.toUpperCase()));
// a name in small letters that is an ordinary word as well ("bones", "rattle", "grub"): a name only where a name can stand, at the start
// or after a comma, with a comma or a full stop after it ("the Rattle emanates from my Bones", 2026-12-20)
const WORDY = /^(?:bones|rattle|marrow|knuckles|femur|tibia|skull|shin|rib|ribs|spine|grub|snag|scrap|wick|tangle|fidget|dust|silk|mook|clatter|clack|moss|thorn|ash|soot|bramble|nettle|pebble|cinder|spindle|chalky|dusty|creak|sternum|patella|coccyx|scapula|mandible|wishbone|quill|rags|crumpet)$/;
export const asName = (text, at, id) => !WORDY.test(String(id).toLowerCase()) || /(?:^|[.!?,:;"“]\s*)$/.test(text.slice(0, at)) && /^\s*(?:[,!?.:]|$)/.test(text.slice(at + id.length));
// who a line is for when it begins with names of the staff: "Grub and Yip, hide...", "tell Webb, Mogg and Snik to guard..." -> { ids, text } | null
export function addressed(text, ids) {
  const t = String(text || '').trim(), m = /^\W*(?:(?:hey|oi|ok|okay|right|now|please|and),? )*(tell|ask|order|send|have|get)?\s*/i.exec(t), verb = (m[1] || '').toLowerCase(); let rest = t.slice(m[0].length), sep = ''; const found = [];
  for (;;) { const w = /^(?:and |& |also )?([a-z][a-z' ]*?)(?=\s*(?:,|:|&|;|!|-|\band\b|\bto\b|\bthat\b|$))/i.exec(rest), n = w?.[1].trim().toLowerCase().replace(/ /g, '_'), id = n && ids.find(i => i.toLowerCase() === n || i.toLowerCase().replace(/\d+$/, '') === n); if (!id) break; found.push(id); rest = rest.slice(w[0].length).replace(/^\s*(?:,\s*and\b|,|&|and\b)\s*/i, s => { sep = s; return ''; }); }
  // ("Snag and Mook dig the gold")
  if (found.length && sep) { const w = /^([a-z]+)\s+(?=\S)/i.exec(rest), id = w && ids.find(i => i.toLowerCase() === w[1].toLowerCase()); if (id) { found.push(id); rest = rest.slice(w[0].length); } }
  if (!found.length) return null; const s = /^\s*(?::|;|!|-|to\b|that (?:they|he|she) (?:should|must|can)\b)?\s*/i.exec(rest)[0], words = rest.slice(s.length).trim();
  if (!words || words.split(/\s+/).length < 2 || !verb && !sep && !s.trim() || /^(?:is|are|was|were|has|have|said|says|and|will|can|do|does|did|look|looks|seem|seems)\b/i.test(words)) return null; return { ids: [...new Set(found)], text: words.replace(/^./, c => c.toUpperCase()) };
}
// a line that is our own list of things to do, read out ("Guard the furnace follow Snik"): nobody says that
export const isOrders = t => /^\W*(?:guard|follow|patrol|fetch|train|rest|fight|wait|eat|attack|work|study)\b[^.,;!?]*\b(?:guard|follow|patrol|fetch|train|rest|fight|wait|eat|attack|work|study)\b[^.,;!?]*\W*$/i.test(String(t || '')) && !/\b(?:i|we|me|my|you|your|and|or|to|will|then)\b/i.test(t);
export function unstage(text) {
  return String(text ?? '').replace(/(\*+)([^*]+)\*+/g, (m, s, w, at, all) => { const before = all.slice(0, at).trimEnd(), after = all.slice(at + m.length).trimStart(), alone = (!before || /[.!?…"”:]$/.test(before)) && (!after || /^["“A-Z—.…'’]/.test(after)), act = /^[a-z]/.test(w) && (/\s/.test(w.trim()) || /(?:s|ing)\W*$/.test(w)) || /^(?:[A-Z][a-z]+ )?(?:he|she|they|[a-z]+s) /i.test(w) && w.trim().split(/\s+/).length > 2; return alone && act ? ' ' : w; }).replace(/\*/g, '');
}

// what a model wrote for somebody to say -> the spoken words only: no narration around the quotes or in front ("Rattle
// rattles his jaw. 'I am fine.'"), and whole sentences
export function spoken(text, name = '', max = 220) {
  let t = niceNames(text).replace(/\s+/g, ' ').trim(); if (!t || isOrders(t)) return '';
  const q = [...t.matchAll(/["“]([^"“”]{3,})["”]/g)].map(m => m[1].trim()).filter(w => /[.!?…,]$/.test(w)), out = t.replace(/["“][^"“”]*["”]/g, ' ').trim();
  // (a name in quotes is no speech: 'they always hummed "The Thornback Waltz"' came out as the waltz alone)
  if (q.length && out.split(' ').length > 2 && q.join(' ').length > 12) t = q.join(' ');
  t = t.replace(/^["“]|["”]$/g, '').trim().replace(/^[A-Z][a-z]+[!.:,] ["“](?=[A-Z])/, '');   // ('Yapping! "The old job was too boring!')
  t = t.replace(/^(?:[A-Z][a-z]+, )?(?:a|an|the) [a-z, ]{3,40}(?:kobold|goblin|digger)[^.!?:"]{0,30}:\s*["“]?/, '').replace(/[^.!?]*\b(?:comic dark fantasy|language model|the prompt|as an ai)\b[^.!?]*[.!?]*\s*/gi, '').trim();   // (its own instructions, read out)
  const n = String(name).replace(/\d+$/, '').replace(/_/g, ' ').trim().replace(/[^a-z ]/gi, '');
  const tells = n && new RegExp(`^(?:the )?(?:${n}|${n.split(' ').pop()}|skeleton|goblin|kobold|he|she) (?:[a-z]+ly )?(?!is\\b|was\\b|has\\b|needs\\b|wants\\b|says no\\b)[a-z]+s\\b(?![^.!?]*\\b(?:i|me|my|you|your|boss)\\b)[^.!?]*[.!?]+\\s*`, 'i');
  if (tells) for (let i = 0; i < 2 && tells.test(t) && t.replace(tells, '').length > 8; i++) t = t.replace(tells, '');
  if (t.length > max) { const cut = t.slice(0, max), e = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), /[.!?]$/.test(cut) ? cut.length - 1 : -1); t = e > 30 ? cut.slice(0, e + 1) : cut.replace(/\s+\S*$/, '') + '...'; }
  return t.trim();
}
// is this nearly one of the lines said before? (four of five words of either are the other's)
export function repeats(text, lines = []) {
  const w = t => new Set((String(t).toLowerCase().match(/[a-z']+/g) || []).filter(x => x.length > 2)), a = w(text); if (a.size < 3) return false;
  return (lines || []).some(l => { const b = w(l), both = [...a].filter(x => b.has(x)).length; return b.size > 2 && both / Math.min(a.size, b.size) >= .8 && both / Math.max(a.size, b.size) >= .6; });
}
