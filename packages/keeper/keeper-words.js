// keeper-words.js: what things are called in the player's dungeon, the Academy of Malice's examination hall. The code's own
// names (kinds: heart, lair, hatchery, torture...) stay as they were, for links, saves and other packages; everything a
// player or a model reads goes through here, and the parsers know the new words and the old ones.
export const ROOM_LABEL = { lair: 'dormitory', hatchery: 'canteen', treasury: 'treasury', training: 'gym', library: 'library', workshop: 'workshop', prison: 'lost property office', torture: 'detention room' };
export const PLACE_LABEL = { heart: 'furnace', portal: 'portal', cavern: 'cavern', gate: 'front gate', hero_gate: 'front gate' };
// the words for each kind of room in a player's order (keeper-plan.js)
export const ROOM_WORDS = {
  lair: /\b(dormitor(y|ies)|dorms?|lairs?|bed ?rooms?|beds|barracks|bunk(s| ?rooms?)?|sleeping (room|quarters|place)|(somewhere|(a )?place|room) (for [\w ]{1,20} )?to sleep)\b/,
  hatchery: /\b(canteens?|cafeterias?|refector(y|ies)|mess ?halls?|dining (halls?|rooms?)|hatcher(y|ies)|chickens?|kitchens?|food|larder|farm|feeding|(somewhere|(a )?place|room) (for [\w ]{1,20} )?to eat)\b/,
  treasury: /\b(treasur(y|ies)|treasure ?rooms?|vaults?|gold ?rooms?|bank|bursar(y|ies))\b/,
  training: /\b(training( rooms?| grounds?)?|gymnasiums?|gyms?|dojo|arena|drill ?(hall|room)?)\b/,
  library: /\b(librar(y|ies)|study|studies|research( room)?|archives?|books?)\b/,
  workshop: /\b(workshops?|forges?|smithy|smithies|crafting|factory)\b/,
  prison: /\b(lost[ -]property( offices?| rooms?)?|prisons?|jails?|cells|dungeon cells|brig|gaol)\b/,
  torture: /\b(detentions?( rooms?| halls?| chambers?)?|torture( chamber| room)?|persuasion( chamber| room)?|interrogation( room)?|questioning room)\b/,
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
