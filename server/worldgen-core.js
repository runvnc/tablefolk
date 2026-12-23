// The world builder's portable core: what the Bun server (server/generate.js)
// and the Cloudflare Worker (cloud/worker.js) share. No file system, no
// settings: the system prompt text, voices and the like come in as arguments.
//
//   checkScenario(s, packVoices)   problems the model can fix (and harmless fixes in place)
//   parseJSON(text)                the first complete {...} in a reply
//   encodeScenario(obj)            the #s= link code
//   systemPrompt(skill, voices)    the generator's system message
//   generateUser(prompt, mode)     its request for a new world
//   reviseRequest(scenario, req)   its request for a change ({ user, maxTokens, kept })
//   mergeKept(s, kept)             a big map's change merged into the kept layout
//   finishScenario(body, packVoices)  POST /api/finish's work: { problems } or { scenario, code }
//   worldPage(url, opts)           the /builder/ page (builder or loading view), HTML
import { deflateRawSync } from 'node:zlib';
import '../app/procgen.js';
import '../app/autonomy-profile.js';
import { validate as validateScript } from '../libs/script/validate.js';
import { livingWorld } from './worldgen-living.js';
const Procgen = globalThis.TablefolkProcgen;

export function encodeScenario(obj) {
  return Buffer.from(deflateRawSync(Buffer.from(JSON.stringify(obj)), { level: 9 })).toString('base64url');
}
export const systemPrompt = (skill, voices) => skill + `\n\nVoices (ttsVoiceId as written here; match the character's age, gender and manner, and give different characters different voices): ${voices}.`;
// POST /api/finish's work: a scenario made by a model in the browser or the
// visitor's own model, merged (a big map's change) and checked.
// (a new world, with its request: the living-world rules apply, worldgen-living.js; repairs lists what code filled in)
export function finishScenario(body, packVoices = []) {
  let { scenario, kept = null, prompt = '' } = body || {}, problems;
  const repairs = [];
  try {
    if (scenario && typeof scenario === 'object') scenario = mergeKept(scenario, kept && Array.isArray(kept.objects) && Array.isArray(kept.paint) ? kept : null);
    problems = checkScenario(scenario, packVoices, { prompt, fresh: !!prompt && !kept, notes: repairs });
  } catch (e) { problems = [e.message]; }
  if (problems.length) return { problems, repairs };
  return { scenario, code: encodeScenario(scenario), repairs };
}

export const COMMANDS = new Set(['say', 'whisper', 'walk', 'face', 'look', 'touch', 'push', 'pull', 'carry', 'drop', 'throw', 'dig', 'build', 'repair',
  'panic', 'emote', 'note', 'give', 'give_quest', 'sell', 'inventory', 'goal', 'spell.push', 'spell.spark', 'spell.fireball', 'attack', 'wield', 'workflow', 'cast', 'steal', 'bandage', 'sing',
  // the mind commands (every character has them; listing them is harmless)
  'eat', 'drink', 'use', 'put', 'take', 'close', 'remember', 'feel']);
export const VOICES = new Set(['alba', 'azelma', 'cosette', 'eponine', 'fantine', 'javert', 'jean', 'marius']);
// ZONOS3-Mini's built-in voices (libs/voice/zonos-web-worker.js); other engines speak them as a Pocket-TTS one
export const ZONOS_VOICES = new Set(['cillian', 'imogen', 'jett', 'morgana', 'rupert', 'sakura', 'savannah', 'thaddeus', 'willow', 'wyatt']);
// app.js AVATAR_MODELS + FIGURES; MINDLESS as in play.js (hostile by default)
export const MINDLESS = new Set(['skeleton', 'skeleton_warrior', 'zombie', 'rat', 'spider', 'wolf', 'bat', 'slime', 'ghost', 'giant', 'demon', 'dragon', 'wyrmling', 'imp', 'mushroom_warrior', 'bunny', 'snake', 'wasp', 'frog', 'minotaur', 'lizardman', 'werewolf', 'mummy', 'bear', 'gnoll', 'gargoyle', 'dark_knight']);
export const ANIMALS = new Set(['cow', 'bull', 'horse', 'white_horse', 'donkey', 'deer', 'stag', 'fox', 'dog', 'husky', 'alpaca', 'pig', 'sheep']);
export const MODELS = new Set(['critter', 'woman', 'rogue', 'knight', 'mage', 'ranger', 'barbarian',
  'woodsman', 'huntress', 'peasant', 'peasant_woman', 'adventurer', 'adventurer_woman', 'hooded', 'king', 'farmer', 'villager', 'witch', 'wizard', 'swordswoman', 'sorceress', 'swordsman', 'wanderer', 'villager_woman', 'dwarf', 'elf', 'priest', 'guard', 'merchant',
  'skeleton', 'skeleton_warrior', 'skeleton_farmer', 'zombie', 'goblin', 'kobold', 'orc', 'troll', 'demon', 'giant', 'rat', 'spider', 'wolf', 'bat', 'dragon', 'ghost', 'slime', 'wyrmling', 'imp', 'mushroom_warrior', 'bunny', 'snake', 'wasp', 'frog', 'minotaur', 'lizardman', 'werewolf', 'mummy', 'ogre', 'gnoll', 'lich', 'vampire', 'bear', 'bandit', 'cultist', 'gargoyle', 'dark_knight', 'red_dragon', 'cow', 'bull', 'horse', 'white_horse', 'donkey', 'deer', 'stag', 'fox', 'dog', 'husky', 'alpaca', 'pig', 'sheep']);
// what picking up an object gives (app/play.js PICKUPS)
export const PICKUPS = { potion: 'healing potion', scroll: 'scroll', axe: 'axe', pickaxe: 'pickaxe', bag: 'bag', bucket: 'bucket', key: 'key', chalice: 'gold chalice', rope: 'rope', torch: 'torch', sword: 'sword', greatsword: 'greatsword', dagger: 'dagger', spear: 'spear', war_hammer: 'war hammer', hunting_bow: 'hunting bow', shield: 'shield', round_shield: 'round shield', leather_armor: 'leather armor', plate_armor: 'plate armor', crown: 'golden crown', necklace: 'necklace', gold_bars: 'gold bars', crystals: 'crystals', book: 'book', open_book: 'spellbook', skull: 'skull', bone: 'bone', shovel: 'shovel', scythe: 'scythe', backpack: 'backpack', frying_pan: 'frying pan', log: 'firewood', sacks: 'sack of grain', bear_trap: 'bear trap' };
export const MODES = { generate: 'A ("generate")', grid: 'B ("grid")', map: 'C ("map")' };


// The first complete {...} in the reply (models sometimes add fences or chat).
export function parseJSON(text) {
  const t = String(text).replace(/^﻿/, '');
  const start = t.indexOf('{');
  if (start < 0) throw new Error('no JSON object in the reply');
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return JSON.parse(t.slice(start, i + 1));
  }
  throw new Error('the JSON object is incomplete (reply cut off?)');
}

// Problems the model can fix (returned as text for a repair round), plus
// harmless fixes applied in place.
// opts { prompt, fresh, notes, section, otherIds, world }: (otherIds: character ids of the
// world's other sections, known to the goal; world: the top of a world in sections, whose
// goal's items may lie in another section: app/worldgen-plan.js checkWorld checks those) a new world from a request gets the living-world
// rules (worldgen-living.js: jobs, homes, stations, food, a pressure, a goal,
// reachability), each repair told in notes; an edit keeps a living world so.
export function checkScenario(s, packVoices = [], opts = {}) {
  const problems = [];
  if (!s || typeof s !== 'object' || Array.isArray(s)) return ['the answer must be one JSON object'];
  s.v = 1;
  // (a section of a world in sections may have nobody in it: a vault, an empty level)
  if (!Array.isArray(s.agents) || (!s.agents.length && !opts.section)) problems.push('"agents" must list at least one character');
  const ids = (s.agents || []).map(a => a?.id);
  // bodies and commands a scenario's packs and packages bring cannot be fetched
  // here: a body is kept when the scenario lists it in "bodies" (its hint), a
  // command in "allowed" when the scenario loads any package (packages.md)
  const pkgBodies = new Set(Array.isArray(s.bodies) ? s.bodies.map(String) : []);
  const knownBody = m => MODELS.has(m) || pkgBodies.has(m);
  const knownCommand = c => COMMANDS.has(c) || (Array.isArray(s.packages) && s.packages.length > 0 && /^[a-z][a-z0-9_]{0,31}$/.test(c));
  for (const a of s.agents || []) {
    if (!a || typeof a !== 'object') { problems.push('every agent must be an object'); continue; }
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(String(a.id || ''))) problems.push(`agent id ${JSON.stringify(a.id)}: use 1-24 letters, digits, _ or -`);
    if (a.model && !knownBody(a.model)) a.model = 'critter';
    // monsters that only fight need no brief
    if (!a.personality && (a.hostile || (a.hostile == null && MINDLESS.has(a.model)))) a.personality = `A hostile ${String(a.model).replace(/_/g, ' ')}.`;
    if (!a.personality && ANIMALS.has(a.model)) a.personality = `A ${String(a.model).replace(/_/g, ' ')}.`;   // animals never talk
    if (!a.personality) problems.push(`agent ${a.id}: needs a "personality"`);
    // a voice of the world's own ("voices", made in the builder) keeps its exact id
    if (a.ttsVoiceId && Array.isArray(s.voices) && s.voices.some(v => 'pack:' + v?.id === String(a.ttsVoiceId))) {}
    else if (a.ttsVoiceId) { const raw = String(a.ttsVoiceId).toLowerCase(), v = raw.replace(/^builtin:/, ''); if (packVoices.some(p => p.id === raw)) a.ttsVoiceId = raw; else if (VOICES.has(v) || ZONOS_VOICES.has(v)) a.ttsVoiceId = 'builtin:' + v; else delete a.ttsVoiceId; }
    for (const c of a.allowed || []) if (!knownCommand(c)) problems.push(`agent ${a.id} "allowed": unknown command ${c}`);
  }
  if (new Set(ids).size !== ids.length) problems.push('agent ids must be unique');
  if (s.player?.model && !knownBody(s.player.model)) delete s.player.model;
  // "autonomy" (scenario and characters): a preset or an object of decisions; anything else is dropped (Auto)
  const autonomyOk = v => globalThis.tablefolkProfile.normalize(v);
  if (s.autonomy != null) { const v = autonomyOk(s.autonomy); if (v) s.autonomy = v; else delete s.autonomy; }
  for (const a of s.agents || []) if (a && typeof a === 'object' && a.autonomy != null) { const v = autonomyOk(a.autonomy); if (v) a.autonomy = v; else delete a.autonomy; }
  for (const c of s.allowed || []) if (!knownCommand(c)) problems.push(`"allowed": unknown command ${c}`);
  if (!Array.isArray(s.allowed)) s.allowed = ['say', 'walk', 'face', 'emote'];
  // Person-height doors and first person need the tall walls (twice the
  // tabletop height); lower ones put the player's head through the lintel.
  if (!(+s.wallHeight >= 2)) s.wallHeight = 2;
  const methods = ['generate', 'grid', 'map'].filter(k => s[k] && (!Array.isArray(s[k]) || s[k].length));
  if (methods.length > 1 && methods.includes('generate')) problems.push(`use one map method, not ${methods.join(' + ')}`);
  if (s.generate) {
    try {
      const r = Procgen.applyToScenario(JSON.parse(JSON.stringify(s)));
      problems.push(...r.warnings);
      for (const l of Array.isArray(s.locked) ? s.locked : []) if (l?.in && !r.places.some(p => p.id.replace(/\s+\d+$/, '') === String(l.in).toLowerCase().replace(/\s+\d+$/, ''))) problems.push(`"locked": no place "${l.in}" (places: ${r.places.map(p => p.id).join(', ')})`);
    } catch (e) { problems.push('"generate": ' + e.message); }
  }
  if (s.grid) {
    const g = Array.isArray(s.grid) ? s.grid : String(s.grid).split('\n');
    const w = Math.max(...g.map(r => [...r].length));
    if (g.length > 63 || w > 63) problems.push(`"grid" is ${w} x ${g.length}; at most 63 x 63`);
    const digits = new Set(g.join('').match(/[1-9]/g) || []);
    for (const d of digits) if (+d > ids.length && !(s.legend || {})[d]) problems.push(`"grid": digit ${d} but only ${ids.length} agents (digits are agents in order)`);
  }
  if (s.map && !Array.isArray(s.map)) problems.push('"map" must be a list of lines');
  // menus, workflows, triggers, conditions (@tablefolk/script): errors go back to the model to fix
  // (a workflow a package brings is not known here: with packages loaded, a missing one is not an error)
  try { for (const x of validateScript(s)) if (x.level === 'error' && !(s.packages?.length && /workflow "[^"]+" does not exist/.test(x.message))) problems.push(`${x.where}: ${x.message}`); } catch (e) { problems.push('scripted parts: ' + e.message); }
  // goal ids
  const walk = n => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== 'object') return;
    for (const [k, v] of Object.entries(n)) {
      if (['agent_has', 'agent_gold', 'agent_near', 'said'].includes(k) && Array.isArray(v) && !ids.includes(v[0]) && !(opts.otherIds || []).includes(v[0]) && !(k === 'said' && v[0] === 'any')) problems.push(`goal ${k}: ${v[0]} is not an agent id`);
      walk(v);
    }
  };
  walk(s.goal);
  // a locked door's key must be somewhere: carried, in a chest, or lying about
  const keyNames = [...new Set([...(s.objects || []).flatMap(o => [...(Array.isArray(o?.items) ? o.items.map(i => i?.name || i) : []), PICKUPS[o?.type]]), ...(s.agents || []).flatMap(a => (a?.inventory?.items || []).map(i => i?.name || i)), ...(s.player?.items || []).map(i => i?.name || i)].filter(Boolean).map(i => String(i).toLowerCase()))];
  for (const l of Array.isArray(s.locked) ? s.locked : []) {
    const k = String(l?.key || 'key').toLowerCase();
    if (!keyNames.some(n => n === k || (/key/.test(n) && (n.includes(k) || k.includes(n))))) problems.push(`"locked": nobody has the "${k}" and it lies nowhere: put it in a chest or give it to a character`);
  }
  // the player gets things from characters (give/sell), chests, or the floor
  const lying = new Set((s.objects || []).flatMap(o => [...(Array.isArray(o?.items) ? o.items.map(i => i?.name || i) : []), PICKUPS[o?.type]]).filter(Boolean).map(i => String(i).toLowerCase()));
  const want = String(s.goal?.win?.player_has || '').toLowerCase();
  if (want && !opts.world && !lying.has(want) && !(s.allowed || []).concat(...(s.agents || []).map(a => a.allowed || [])).some(c => c === 'give' || c === 'sell')) problems.push('a player_has goal needs some character allowed "give" or "sell" (or the item in a chest)');
  if (!problems.length) try { problems.push(...livingWorld(s, opts)); } catch (e) { (opts.notes || []).push('living-world checks failed: ' + e.message); }
  return problems;
}


export const BROWSER_MODELS = [['gemma4-e4b-litert', 'Gemma 4 E4B (about 3 GB download)'], ['gemma4-e2b-litert', 'Gemma 4 E2B (about 2 GB, faster, simpler worlds)'], ['bonsai2-9b', 'Bonsai 2 9B (about 2 GB; fast, needs a 6 GB+ graphics card; best with "think first")'], ['gemma4-12b-litert', 'Gemma 4 12B (about 5.6 GB; needs a 10 GB+ graphics card)'], ['bonsai2-27b', 'Bonsai 2.5 27B (about 6 GB; the smartest; needs a 10 GB+ graphics card)'], ['sensenova-loop-9b-wllama', 'SenseNova-Loop-9B (about 6 GB; agent mode; needs a 10 GB+ graphics card)'], ['inkling2-mini-small-wllama', 'Inkling 2 Mini, smaller file (about 6.6 GB; agent mode; needs a 12 GB graphics card)'], ['inkling2-mini-wllama', 'Inkling 2 Mini (about 8.7 GB; agent mode; needs a 16 GB graphics card)']];
// The visitor's own model ("own"): presets for the builder's form; the page
// calls the provider itself, so the key never reaches this server.
export const OWN_MODELS = ['deepseek/deepseek-v4.1-flash-1017', 'google/gemma-4-26b-a4b-it', 'openai/gpt-6-luna', 'anthropic/claude-sonnet-5-5'];

export function generateUser(prompt, mode) {
  const how = MODES[mode] ? `Use map method ${MODES[mode]}.` : 'Choose the map method that fits best.';
  return `Scenario request: ${prompt}\n\n${how} Reply with the JSON object only.`;
}

export function reviseRequest(scenario, request) {
  // A frozen layout (moved in the tabletop view) lists every wall and floor
  // tile: those stay here, and the model sees the rest plus a way to add or
  // remove objects by square, instead of rewriting hundreds of lines.
  const big = (scenario.objects?.length || 0) > 40 || (scenario.paint?.length || 0) > 40;
  const kept = big ? { objects: scenario.objects || [], paint: scenario.paint || [] } : null;
  const shown = big ? { ...scenario, objects: undefined, paint: undefined } : scenario;
  const cmds = '"remove_objects": [[x, z], [x, z, "type"], {"from": [x, z], "to": [x, z]}] (everything, or only that type, on those squares or in that area); '
    + '"move_objects": [{"from": [x, z], "to": [x, z], "type": "chest"}] (moves what stands there, keeping all its settings; without "type" everything on the square but walls and doors); '
    + '"add_objects": [{"type": ..., "x": ..., "z": ..., ...}]; '
    + '"paint_area": [{"from": [x, z], "to": [x, z], "mat": "grass"}] (a whole patch of floor tiles, replacing what was there); "add_paint": [{"x", "z", "mat"}] (one tile); "remove_paint": [[x, z], {"from": [x, z], "to": [x, z]}] (back to the plain floor); '
    + '"update_agents": [{"id": "mog", ...only the fields to change}] (e.g. "personality", "quest", "agenda", "knows", "inventory", "model" for the body, "ttsVoiceId", "hostile", "at"); "remove_agents": ["id"]';
  const note = big ? `\n\nThis map has fixed positions: its ${kept.objects.length} objects and ${kept.paint.length} floor tiles are not shown and are kept as they are. `
    + `Do not write "objects" or "paint". To change the map, add these fields to the JSON: ${cmds}. `
    + `Characters and the player move with "at": [x, z]. The board is ${scenario.size?.join(' x ') || 'unknown'} squares, x from west to east is decreasing, z grows to the south. Rooms: ${(scenario.places || []).map(p => p.id + (p.center ? ' at ' + JSON.stringify(p.center) : '')).join(', ') || 'none'}.`
    + `\nObjects by type: ${Object.entries((kept.objects).reduce((m, o) => (m[o.type] = (m[o.type] || 0) + 1, m), {})).map(([t, n]) => t + ' ' + n).join(', ')}.`
    + `\nNon-wall objects: ${kept.objects.filter(o => !['wall', 'door', 'light'].includes(o.type)).slice(0, 120).map(o => `${o.type} [${Math.round(o.x)},${Math.round(o.z)}]`).join(', ')}.`
    : `\n\nYou may edit "objects", "paint" and "agents" directly, or add these fields for the edits (applied after your JSON is read): ${cmds}.`;
  // books (app/books.js) arrive as summaries from the builder; their text stays there
  const bookNote = shown.books && Object.keys(shown.books).length ? '\n\n"books" are knowledge bases shown as summaries: keep each entry as it is (you may change title, author, about). A character carries a book by having its title in inventory.items, and answers from the books it carries (unless "readsBooks": false); a book can lie on the floor as {"type": "book", "book": "<id>", "x", "z"}.' : '';
  // the world's own voices (app/tts/voice-sample.js) arrive without their samples
  const voiceNote = Array.isArray(shown.voices) && shown.voices.length ? '\n\n"voices" are this world\'s own voices (recorded samples, shown without their audio): keep each entry as it is (you may change name, gender, description); a character speaks with one as "ttsVoiceId": "pack:<id>".' : '';
  const json = JSON.stringify(shown);
  const maxTokens = Math.min(24000, Math.max(17000, Math.ceil(json.length / 2.5) + 8000));
  return { kept, maxTokens,
    user: `Here is a scenario:\n\n${json}${note}${bookNote}${voiceNote}\n\nChange it as asked, and keep everything that the request does not touch exactly as it is (ids, positions, map method):\n${request}\n\nReply with the whole updated JSON object only.` };
}

// The builder's "look it over and improve" agent (app/builder.js): one round
// of review. The model gets the scenario (pictures' data left out by the
// page), the whole map as text and, when it can see, as a picture
// (app/map-editor.js snapshot); it answers with what is wrong and one
// change request, which goes through the usual revision (reviseRequest).
export function critiqueRequest(b) {
  const scenario = b?.scenario && typeof b.scenario === 'object' ? b.scenario : {};
  const round = Math.max(1, +b.round || 1), rounds = Math.max(round, +b.rounds || round);
  const mapText = String(b.mapText || '').slice(0, 12000);
  const history = (Array.isArray(b.history) ? b.history : []).map(String).filter(Boolean).slice(-6);
  const big = (scenario.objects?.length || 0) > 40 || (scenario.paint?.length || 0) > 40;
  const shown = big ? { ...scenario, objects: (scenario.objects || []).filter(o => o && !['wall', 'door', 'light'].includes(o.type)).slice(0, 150), paint: undefined } : scenario;
  const user = `You are the designer of this world for a 3D tabletop game whose characters are played by small AI models, looking it over before players see it. Round ${round} of ${rounds}.
${b.withImage ? '\nThe picture shows the whole map from above, north up, with coordinates along the edges (x along the top, z down the left side). Look at it closely.\n' : ''}
The map as text:
${mapText || '(not available)'}

The scenario${big ? ' (walls, doors, lights and floor tiles left out; they are in the map above)' : ''}:
${JSON.stringify(shown)}
${history.length ? `\nEarlier rounds already changed:\n- ${history.join('\n- ')}\n` : ''}
Look for problems first, then for room for improvement:
- people, monsters, things or the player inside walls, off the board, or shut in with no door; rooms that cannot be reached; doors that open onto walls
- the goal: can it be reached with what exists (the item, the person who has it, the key to a locked door)?
- the story: characters with nothing to want or say, a villain without a reason, an intro that promises what the map does not have
- characters: thin or contradictory personalities, goals they cannot pursue here, the wrong body or voice for who they are, inventory that does not fit, someone standing where they would never be
- empty or samey rooms, things blocking doors or corridors, a floor that does not fit (grass in a cellar, stone in a meadow), a map much too big or too small for what happens in it, nothing to find
- atmosphere: light in dark places; a sign on an inn or shop, paintings or tapestries in halls and chapels, a wanted poster, covers for books
Use only the object types, bodies and fields the guide lists (no made-up types). A thing with "wall" hangs on that side of its own square: that is how pinned notes and pictures work, not a mistake. If an earlier round lost something that should stay (a chest, a floor, a character), ask for it back.
Pictures are painted for the world after you finish: {"type": "picture", "style": "painting" | "tapestry" | "sign", "title": "words on it (signs)", "prompt": "what it shows, 5-15 words"} on a free square beside a wall (it hangs on that wall), or standing on its own; a note with "prompt" carries a picture; a book gets a cover with "coverPrompt". Pictures that are already painted are kept.

Answer with one JSON object only:
{"verdict": "good" or "improve", "problems": ["short, specific, with squares [x, z] and names"], "ideas": ["..."], "request": "the changes to make now, as instructions for the editor: concrete, with squares and names (move the chest from [3, 4] to [5, 4]; floor from [0, 0] to [6, 4] becomes wood; give mog a reason to hate the miller), at most 5 changes; empty when good"}
The editor can remove, move and add things, replace a whole patch of floor tiles at once, and change any field of a character.
Say "good" when nothing real is wrong and what is left is a matter of taste.${round === rounds ? ' This is the last round: ask only for what matters most.' : ''}`;
  return { user, maxTokens: 6000 };
}
export function parseCritique(text) {
  const c = parseJSON(text);   // throws: no answer to act on
  const list = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => String(typeof x === 'object' ? JSON.stringify(x) : x).slice(0, 400)).slice(0, 12);
  const request = String(c.request || '').trim().slice(0, 2000);
  const verdict = /good/i.test(String(c.verdict || '')) || !request ? 'good' : 'improve';
  return { verdict, problems: list(c.problems), ideas: list(c.ideas), request: verdict === 'good' ? '' : request };
}

// A change's edit commands (the model may use them on any map; a big map's
// objects and floor tiles are not shown to it, so there they are the only way):
//   remove_objects [[x, z(, type)] | {from, to(, type)}]   squares or an area
//   move_objects   [{from: [x, z], to: [x, z](, type)}]     keeps every setting
//   add_objects    [{type, x, z, ...}]
//   remove_paint   [[x, z] | {from, to}]                    back to the plain floor
//   paint_area     [{from: [x, z], to: [x, z], mat}]        a whole patch of tiles
//   add_paint      [{x, z, mat}]                            replaces that square's tile
//   update_agents  [{id, ...fields}]                        changes only those fields
//   remove_agents  [id]
// kept: the layout left out of a big map's prompt (null: the answer's own).
const num = v => Number.isFinite(+v);
const cell = v => Array.isArray(v) && num(v[0]) && num(v[1]) ? [Math.round(+v[0]), Math.round(+v[1])] : null;
function area(e) {   // [x, z(, type)] or {from, to(, type)} (or {x, z}) -> {x0, x1, z0, z1, type}
  const a = Array.isArray(e) ? cell(e) : cell(e?.from) || (e && num(e.x) && num(e.z) ? cell([e.x, e.z]) : null);
  if (!a) return null;
  const b = (!Array.isArray(e) && cell(e?.to)) || a, type = Array.isArray(e) ? e[2] : e.type;
  return { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]), type: typeof type === 'string' ? type : null };
}
const inArea = (r, x, z) => Math.round(x) >= r.x0 && Math.round(x) <= r.x1 && Math.round(z) >= r.z0 && Math.round(z) <= r.z1;
const list = v => Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : [];
export function mergeKept(s, kept) {
  if (!s || typeof s !== 'object') return s;
  let objects = (kept ? kept.objects : s.objects) || [], paint = (kept ? kept.paint : s.paint) || [];
  const rm = list(s.remove_objects).map(area).filter(Boolean);
  if (rm.length) objects = objects.filter(o => !rm.some(r => inArea(r, o.x, o.z) && (!r.type || r.type === o.type)));
  for (const m of list(s.move_objects)) {
    const from = cell(m?.from || m?.[0]), to = cell(m?.to || m?.[1]), type = m?.type || m?.[0]?.[2];
    if (!from || !to) continue;
    const dx = to[0] - from[0], dz = to[1] - from[1];
    // without a type, everything on the square but its walls and doors moves
    const moves = o => Math.round(o.x) === from[0] && Math.round(o.z) === from[1] && (type ? type === o.type : !['wall', 'door'].includes(o.type));
    objects = objects.map(o => moves(o) ? { ...o, x: o.x + dx, z: o.z + dz } : o);
  }
  objects = [...objects, ...list(s.add_objects).filter(o => o && o.type && num(o.x) && num(o.z))];
  // floor tiles: one per square, the newest wins
  const tiles = new Map(paint.filter(c => c && num(c.x) && num(c.z)).map(c => [Math.round(c.x) + ',' + Math.round(c.z), c]));
  for (const r of list(s.remove_paint).map(area).filter(Boolean)) for (const [k, c] of tiles) if (inArea(r, c.x, c.z)) tiles.delete(k);
  for (const e of list(s.paint_area)) {
    const r = area(e); if (!r || !e.mat) continue;
    if ((r.x1 - r.x0 + 1) * (r.z1 - r.z0 + 1) > 10000) continue;   // a slip, not a patch
    for (let x = r.x0; x <= r.x1; x++) for (let z = r.z0; z <= r.z1; z++) tiles.set(x + ',' + z, { ...(e.tint ? { tint: e.tint } : {}), x, z, mat: e.mat });
  }
  for (const c of list(s.add_paint)) if (c && c.mat && num(c.x) && num(c.z)) tiles.set(Math.round(c.x) + ',' + Math.round(c.z), c);
  if (kept || s.objects || objects.length) s.objects = objects;
  if (kept || s.paint || tiles.size) s.paint = [...tiles.values()];
  // characters: change only the fields named (nested objects such as inventory are merged one level down)
  if (Array.isArray(s.agents)) {
    const gone = new Set(list(s.remove_agents).map(String));
    s.agents = s.agents.filter(a => !gone.has(String(a?.id)));
    for (const u of list(s.update_agents)) {
      const a = s.agents.find(x => x && u && x.id === u.id); if (!a) continue;
      for (const [k, v] of Object.entries(u)) if (k !== 'id') a[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? { ...a[k], ...v } : v;
    }
  }
  for (const k of ['add_objects', 'remove_objects', 'move_objects', 'add_paint', 'remove_paint', 'paint_area', 'update_agents', 'remove_agents']) delete s[k];
  return s;
}

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Two views of the same run: "builder" (the prompt form, the stage and a
// preview of the JSON as it streams) and "loading" (just a progress bar with
// little made-up chores, for showing to players). The server's default is
// config.worldView (WORLD_VIEW=loading or --world-loading); ?view= overrides.
export function worldPage(url, { saved = null, admin = false, defaultView = 'builder' } = {}) {
  const words = decodeURIComponent(url.pathname.replace(/^\/(builder|world)\/?/, '').replace(/\+/g, ' ')).replace(/[/_]+/g, ' ').trim();
  const qs = new URLSearchParams(url.search);
  const view = words && (qs.get('view') || defaultView) === 'loading' ? 'loading' : 'builder';
  const builderBody = `<header class="top"><a class="brand" href="/builder/"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 22l12 7 12-7-12-7z" fill="var(--accent)" opacity=".35"/><path d="M4 16l12 7 12-7-12-7z" fill="var(--accent)" opacity=".6"/><path d="M4 10l12 7 12-7L16 3z" fill="var(--accent)"/></svg><b>Tablefolk</b><span>world builder</span></a>
<nav><a class="navpill" href="/app/?play=1">Play the world</a>${admin ? '<a href="/admin">Admin</a>' : ''}</nav></header>
${view === 'builder' ? `<section class="openbar" id="openBar" aria-label="edit a world">
  <span class="openbar-t"><b>Edit a world</b><span class="muted" id="openBarNote">a world of the game's, or one from a file</span></span>
  <select id="openBuiltinWorld" aria-label="a world to edit"><option value="">Choose a world…</option></select>
  <button type="button" id="openWorldFile" class="openfile"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6zm2 6v6m0-6l-2.5 2.5M12 10l2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Open a file…</button>
  <span class="muted openbar-drop">or drop a Tablefolk picture (.png), .zip or .json anywhere on the page</span>
</section>
<div class="dropveil" aria-hidden="true"><div><b>Drop to open this world</b><span>a Tablefolk picture (.png), .zip or .json</span></div></div>` : ''}
<section class="create${words || saved ? ' compact' : ''}">
<h1>${words || saved ? 'Build another world' : 'Describe a world, and it is built for you'}</h1>
<form id="f" autocomplete="off">
  <div class="prompt"><textarea name="p" rows="2" placeholder="a small dungeon with a sorceress, goblins and a locked treasure room" required>${esc(words)}</textarea>
  <button class="primary" title="Build (Ctrl+Enter)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.2 5.3L20 9l-4.5 3.8L17 19l-5-3-5 3 1.5-6.2L4 9l5.8-.7z"/></svg>Build</button></div>
  <div class="opts">
    <div class="field"><span class="lbl">Where the model runs</span><div class="seg" id="where" role="radiogroup" aria-label="where the model runs"><span class="muted">loading…</span></div></div>
    <label class="field"><span class="lbl">Model</span><select name="model" id="model"></select></label>
    <div class="toggles">
      <label class="pill" id="agentBox" title="The model builds the world with tools, step by step, checks its own work, and stays ready for more changes"><input type="checkbox" name="agent"><span>Agent mode</span></label>
      <label class="pill" id="thinkBox" title="Let reasoning models think before answering (uncheck for faster replies)"><input type="checkbox" name="think"><span>Thinking</span></label><select id="thinkEffort" class="effortsel" title="How long a thinking model may think each step (agent mode and the 3D prop modeller with your own key or server). A step that thinks past it is asked again with thinking off."><option value="low">think: low</option><option value="medium">think: medium</option><option value="high">think: high</option></select>
    </div>
  </div>
  <details class="moreopts" id="moreOpts">
    <summary><span class="more-l"><b>World options</b> <span class="muted" id="moreSummary">· normal · one map</span></span><span class="more-r"></span></summary>
    <div class="opts moregrid">
      <label class="field" id="sizeBox"><span class="lbl">Size</span><select name="size"><option value="">normal</option><option value="large">large</option><option value="huge">huge</option></select></label>
      <label class="field" id="sectionsBox" title="A bigger world in several maps joined by links: dungeon levels by stairs, or a village with the forest and the cave next to it; each part is built as its own map and they are joined for you"><span class="lbl">World</span><select name="sections"><option value="">one map</option><option value="2">in 2 sections</option><option value="3">in 3 sections</option><option value="4">in 4 sections</option><option value="5">in 5 sections</option></select></label>
      <label class="field" id="shapeBox" hidden><span class="lbl">Shape</span><select name="shape"><option value="auto">let the builder decide</option><option value="levels">levels (joined by stairs)</option><option value="region">a region (a hub and the land around it)</option></select></label>
      <label class="field" id="improveBox" title="After the world is built, the AI looks at the whole map, finds problems and things to improve, and changes it; then the pictures it asked for are painted in this browser"><span class="lbl">Look it over</span><select name="improve"><option value="">no</option><option value="2">2 rounds</option><option value="3">3 rounds</option><option value="5">5 rounds</option></select></label>
      <label class="field" id="modeBox"><span class="lbl">Map</span><select name="mode"><option value="auto">any kind</option><option value="generate">generated rooms</option><option value="grid">drawn grid</option><option value="map">layout lines</option></select></label>
      <label class="field" id="styleBox" hidden><span class="lbl">How</span><select name="style"><option value="steps">step by step</option><option value="one">whole world at once</option></select></label>
    </div>
  </details>
  <div class="hintbar"><span id="whereNote"></span><span id="agentNote"></span><span id="secNote" hidden>With a local server or OpenRouter, worlds in sections are built in agent mode.</span></div>
  <details id="ownBox" class="own" hidden>
    <summary id="ownSummary"><span class="ownsum-l"><span class="owndot" id="ownDot"></span><b id="ownSumTitle">Local server</b><span class="muted" id="ownSumDetail"></span></span><span class="ownsum-r"></span></summary>
    <div class="ownbody">
    <p id="byoNote" class="muted wide" hidden>This site does not pay for the AI that writes worlds: use a model in your browser (free, once downloaded), a local server, or your own <a href="https://openrouter.ai" target="_blank" rel="noopener">OpenRouter</a> key.</p>
    <div class="seg" id="ownProv" role="radiogroup" aria-label="whose model"><button type="button" role="radio" data-p="custom">Local server</button><button type="button" role="radio" data-p="openrouter">OpenRouter</button><button type="button" role="radio" data-p="tablefolk" disabled title="A model on the server this page comes from: not available yet">This Tablefolk server <small>(not available yet)</small></button></div>
    <div id="ownOR" class="ownrow">
      <span id="ownSigned" class="muted"></span>
      <button type="button" class="primary small2" id="ownSignIn">Sign in with OpenRouter</button>
      <label class="field grow"><span class="lbl">or paste a key</span><input type="password" id="ownKeyOR" placeholder="sk-or-…" autocomplete="off" spellcheck="false"></label>
      <a class="muted" href="https://openrouter.ai/keys" target="_blank" rel="noopener">get a key</a>
    </div>
    <div id="ownCustom" class="ownrow" hidden>
      <p class="wide ownhead"><b>OpenAI-compatible server (local or remote)</b></p>
      <label class="field grow"><span class="lbl">Server address</span><input id="ownURL" placeholder="http://localhost:8080/v1" spellcheck="false"></label>
      <label class="field"><span class="lbl">Key (if it needs one)</span><input type="password" id="ownKeyC" autocomplete="off" spellcheck="false"></label>
      <button type="button" class="small2 plain" id="ownDetect" title="Look for model servers on this computer: llama-server (8080, 9931), Strata (8791), vLLM (8000), LM Studio (1234), Ollama (11434), text-generation-webui (5000)">Detect</button>
      <p class="wide access" id="ownAccess" hidden></p>
      <div class="wide muted" id="ownFound" hidden></div>
      <p class="muted wide">The address of a server that speaks the OpenAI API (it ends in <code>/v1</code>): llama-server, Strata, vLLM, LM Studio, Ollama and others. It must allow requests from this site (CORS).</p>
      <div class="wide" id="ownDecider" style="padding-top:6px;border-top:1px solid var(--line)"></div>
    </div>
    <div class="ownrow">
      <label class="field grow"><span class="lbl">Model</span><input id="ownModel" list="ownModels" spellcheck="false" placeholder="deepseek/deepseek-v4.1-flash-1017"><datalist id="ownModels"></datalist></label>
      <label class="field" id="ownPickBox" hidden><span class="lbl">On this server</span><select id="ownPick"></select></label>
      <p class="muted wide" id="ownModelNote" hidden></p>
      <label class="check"><input type="checkbox" id="ownPlay"> also for the characters when I play</label>
    </div>
    <p class="muted wide">Kept in this browser only, and sent only to the provider you chose: never to this site's server.</p>
    </div>
  </details>
  ${view === 'builder' ? `<details id="paintBox" class="own">
    <summary><span class="ownsum-l"><span class="owndot" id="paintDot"></span><b id="paintSumTitle">Pictures</b><span class="muted" id="paintSumDetail">· In-browser (tiny-sd)</span></span><span class="ownsum-r"></span></summary>
    <div class="ownbody">
      <div class="seg" id="paintProv" role="radiogroup" aria-label="image generator">
        <button type="button" role="radio" data-p="browser">In-browser (tiny-sd)</button>
        <button type="button" role="radio" data-p="openai">OpenAI API (/v1/images)</button>
        <button type="button" role="radio" data-p="a1111">Forge / A1111 (/sdapi)</button>
        <button type="button" role="radio" data-p="openrouter">OpenRouter</button>
      </div>
      <div id="paintBrowser" class="ownrow">
        <p class="muted wide">Painted locally in this browser with <code>tiny-sd</code> (~0.9 GB one-time download). Nothing is sent anywhere.</p>
      </div>
      <div id="paintEndpoint" class="ownrow" hidden>
        <label class="field grow"><span class="lbl">Image server address</span><input id="paintURL" placeholder="http://localhost:8080/v1" spellcheck="false"></label>
        <label class="field"><span class="lbl">Key (optional)</span><input type="password" id="paintKey" autocomplete="off" spellcheck="false"></label>
        <button type="button" class="small2 plain" id="paintDetect" title="Look for Forge / Automatic1111 (7860, 7861), Draw Things (3000), or sd-server / LocalAI (8080, 8081)">Detect</button>
        <div class="wide muted" id="paintFound" hidden></div>
        <p class="muted wide" id="paintEndpointNote"></p>
      </div>
      <div id="paintOR" class="ownrow" hidden>
        <span id="paintORSigned" class="muted"></span>
        <label class="field grow"><span class="lbl">Key (optional — reuses OpenRouter sign-in)</span><input type="password" id="paintKeyOR" placeholder="sk-or-…" autocomplete="off" spellcheck="false"></label>
      </div>
      <div id="paintModelRow" class="ownrow" hidden>
        <label class="field grow"><span class="lbl">Model</span><select id="paintPick"></select><input type="hidden" id="paintModel"></label>
        <label class="field" id="paintStepsBox" hidden><span class="lbl">Steps</span><input type="number" id="paintSteps" min="1" max="80" placeholder="20" style="width:84px"></label>
      </div>
      <div id="paintSdHelper" class="ownrow" style="padding-top:6px;border-top:1px solid var(--line)">
        <span class="muted" style="flex:1;min-width:220px"><b>Quick local setup:</b> <code>sd-server</code> + Ternary Bonsai Image 4B (4-step FLUX.2 Klein, ~1.3 GB DiT)</span>
        <button type="button" class="small2 plain" id="paintCopySd" title="Copy a one-line docker run command to download Ternary Bonsai Image 4B and start sd-server on port 8081 (CUDA)">Copy Docker command</button>
        <button type="button" class="small2 plain" id="paintCopySdNative" title="Copy a one-line macOS/Linux command for native sd-server (Metal / CUDA / Vulkan) that downloads Ternary Bonsai Image 4B into ~/.cache/tablefolk-sd and starts on port 8081">Copy Native (Mac/Linux)</button>
        <button type="button" class="small2 primary" id="paintStartSd" hidden title="Launch sd-server via Docker on this computer">Start sd-server</button>
        <button type="button" class="small2 plain" id="paintStopSd" hidden title="Stop the local sd-server Docker container">Stop</button>
        <p class="muted wide" id="paintSdStatus" hidden></p>
      </div>
    </div>
  </details>` : ''}
</form></section>
<div class="card progress" id="card" ${words ? '' : 'hidden'}><div class="row1"><span class="spin" id="spin"></span><button type="button" id="stopBuild" hidden title="Stop building this world">■ Stop</button><span id="stage">${saved ? 'saved world' + (saved.prompt ? ': “' + esc(saved.prompt) + '”' : '') : 'starting…'}</span><span id="clock"></span></div><div id="problems"></div><div id="preview"></div><div id="result"></div></div>
<div id="workspace" hidden>
  <div class="wshead"><div><h2 id="wsTitle"></h2><p class="muted" id="wsSub"></p></div>
    <div class="acts"><button type="button" class="primary" data-act="play"><svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>Play</button><button type="button" data-act="dev">Play in dev mode</button><button type="button" data-act="table">Print / tabletop</button><button type="button" data-act="copy">Copy link</button><button type="button" data-act="sharePic" title="A picture of the world with the whole world inside it (voices and pictures too): send the file itself; the game opens it when it is dropped on the page">Share as a picture</button><button type="button" data-act="zip" title="The world as a .zip: world.json, its voices and pictures as files">.zip</button><button type="button" data-act="download" title="The world as one JSON file">.json</button><button type="button" data-act="openFile" title="Open a world from a picture, a .zip or a .json (or drop it on the page)">Open a file</button><span id="edmsg" class="muted"></span></div></div>
  <div id="mapEditor"></div>
  <div id="editor" hidden></div>
</div>`;
  const loadingBody = `<div class="load"><h1>Building your world</h1><p class="sub">“${esc(words)}”</p>
<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div id="fill"></div></div>
<div class="row"><span id="chore">Unrolling the map…</span><span id="clock"></span></div>
<div id="result"></div><span id="stage" hidden></span><div id="problems" hidden></div><div id="preview" hidden></div></div>`;
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${view === 'loading' ? 'Building your world' : 'Tablefolk world builder'}</title>
<style>
:root{--bg:#f3eee4;--fg:#2a251f;--muted:#7a6f62;--card:#fffbf3;--line:#e3d9c7;--accent:#7a5426;--accent2:#a8732f;--track:#e6dccb;--ok:#2f7a45;--bad:#b5442e;--shadow:0 1px 2px rgba(60,40,10,.06),0 8px 24px rgba(60,40,10,.08)}
@media (prefers-color-scheme:dark){:root{--bg:#191612;--fg:#ede6d9;--muted:#a39886;--card:#24201b;--line:#3a332b;--accent:#d9ae6f;--accent2:#e7c48e;--track:#3a332b;--ok:#7bc58f;--bad:#e08a66;--shadow:0 1px 2px rgba(0,0,0,.3),0 8px 24px rgba(0,0,0,.25)}}
*{box-sizing:border-box}@supports not selector(::-webkit-scrollbar){*{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--accent) 45%,transparent) transparent}}::-webkit-scrollbar{width:9px;height:9px}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--accent) 45%,transparent);border-radius:9px}::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--accent) 70%,transparent)}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(1500px,100%);margin:0 auto;padding:0 20px 60px}
a{color:var(--accent)}button,input,select,textarea{font:inherit;color:inherit}
.top{display:flex;align-items:center;gap:16px;padding:14px 0 12px;border-bottom:1px solid color-mix(in srgb,var(--line) 70%,transparent);margin-bottom:12px}.brand{display:flex;align-items:center;gap:9px;text-decoration:none;color:var(--fg);font-size:1.06rem;letter-spacing:-.01em}.brand svg{width:28px;height:28px}.brand span{color:var(--muted);font-weight:400}
.top nav{margin-left:auto;display:flex;gap:12px;align-items:center}.top nav a{text-decoration:none;font-weight:600;font-size:.88rem}.top nav a:hover{text-decoration:underline}.top nav a.navpill{padding:.38rem .85rem;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--fg);transition:border-color .15s,background .15s}.top nav a.navpill:hover{text-decoration:none;border-color:var(--accent);background:color-mix(in srgb,var(--accent) 8%,var(--card))}
.create{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:22px 24px 20px;box-shadow:var(--shadow);margin:8px 0 18px}
.create h1{font-size:1.45rem;margin:0 0 14px;letter-spacing:-.02em;font-weight:750}.create.compact{padding:14px 18px}.create.compact h1{font-size:1rem;color:var(--muted);margin:0 0 8px}
.prompt{display:flex;gap:10px;align-items:stretch}.prompt textarea{flex:1;resize:vertical;min-height:56px;padding:.75rem .95rem;border-radius:13px;border:1px solid var(--line);background:var(--bg);font-size:1.02rem;line-height:1.45;transition:border-color .15s,box-shadow .15s}
.prompt textarea:focus,select:focus,.seg button:focus-visible{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 20%,transparent)}
button.primary{display:inline-flex;align-items:center;justify-content:center;gap:7px;background:var(--accent);color:var(--bg);border:0;border-radius:13px;padding:.6rem 1.35rem;font-weight:700;cursor:pointer;box-shadow:0 2px 0 rgba(0,0,0,.15);transition:background .15s,transform .08s}button.primary:hover{background:var(--accent2)}button.primary:active{transform:translateY(1px)}button.primary svg{width:18px;height:18px;fill:currentColor}
.opts{display:flex;gap:12px 14px;flex-wrap:wrap;margin-top:12px;align-items:flex-end}.field{display:flex;flex-direction:column;gap:4px;min-width:0}.lbl{font-size:.72rem;font-weight:650;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}
.field select{padding:.45rem .65rem;border-radius:10px;border:1px solid var(--line);background:var(--bg);max-width:340px;cursor:pointer}
.seg{display:inline-flex;background:var(--bg);border:1px solid var(--line);border-radius:11px;padding:3px;gap:2px;flex-wrap:wrap}
.seg button{border:0;background:none;padding:.38rem .82rem;border-radius:8px;cursor:pointer;font-weight:600;font-size:.87rem;color:var(--muted);transition:background .15s,color .15s}.seg button[aria-checked=true]{background:var(--card);color:var(--fg);box-shadow:0 1px 3px rgba(0,0,0,.14)}.seg button:disabled{opacity:.45;cursor:not-allowed}
.toggles{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-left:auto}
.pill{display:inline-flex;align-items:center;gap:7px;padding:.42rem .8rem;border-radius:999px;border:1px solid var(--line);background:var(--bg);cursor:pointer;font-size:.86rem;font-weight:600;color:var(--muted);user-select:none;transition:border-color .15s,background .15s,color .15s}.pill:hover{border-color:color-mix(in srgb,var(--accent) 55%,var(--line))}.pill:has(input:checked){border-color:color-mix(in srgb,var(--accent) 60%,var(--line));background:color-mix(in srgb,var(--accent) 11%,var(--bg));color:var(--fg)}.pill:has(input:disabled){opacity:.48;cursor:not-allowed}.pill input{margin:0;accent-color:var(--accent);cursor:pointer}.pill[hidden]{display:none}
.effortsel{padding:.36rem .6rem;border-radius:999px;border:1px solid var(--line);background:var(--bg);font-size:.82rem;font-weight:600;color:inherit;cursor:pointer}.effortsel[hidden]{display:none}
.moreopts{margin-top:10px;border:1px solid color-mix(in srgb,var(--line) 85%,transparent);border-radius:11px;background:color-mix(in srgb,var(--bg) 65%,var(--card))}.moreopts>summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 12px;font-size:.86rem;user-select:none}.moreopts>summary::-webkit-details-marker{display:none}.moreopts>summary:hover{background:color-mix(in srgb,var(--accent) 5%,transparent);border-radius:10px}.moreopts[open]>summary{border-bottom:1px solid var(--line);border-radius:10px 10px 0 0}.more-r{font-size:.8rem;font-weight:600;color:var(--accent)}.more-r::before{content:'Adjust ▸'}.moreopts[open] .more-r::before{content:'Hide ▾'}.moregrid{margin:0;padding:10px 12px 12px}
.hintbar{margin-top:8px;display:flex;flex-wrap:wrap;gap:4px 12px;font-size:.82rem;color:var(--muted)}.hintbar:empty{display:none}.hintbar span:empty{display:none}.hintbar span[hidden]{display:none}
.note{margin:6px 0 0;color:var(--muted);font-size:.84rem}.note:empty{display:none}
.field[hidden]{display:none}#byoNote{margin:8px 0 0;font-size:.84rem;color:var(--muted)}
.own{margin-top:10px;border:1px solid var(--line);border-radius:12px;background:var(--bg);overflow:hidden}.own[hidden]{display:none}
.own>summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;user-select:none}.own>summary::-webkit-details-marker{display:none}.own>summary:hover{background:color-mix(in srgb,var(--accent) 6%,var(--bg))}.own[open]>summary{border-bottom:1px solid var(--line)}
.ownsum-l{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}.ownsum-l b{font-size:.9rem}.owndot{width:8px;height:8px;border-radius:50%;background:var(--muted);flex:none}.owndot.ok{background:var(--ok)}.owndot.warn{background:var(--bad)}
.ownsum-r{font-size:.82rem;font-weight:600;color:var(--accent);flex:none}.ownsum-r::before{content:'Configure ▸'}.own[open] .ownsum-r::before{content:'Hide ▾'}
.ownbody{padding:12px 14px;display:grid;gap:10px}
.ownrow{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap}.ownrow[hidden]{display:none}.own .grow{flex:1;min-width:200px}.own input:not([type=checkbox]){padding:.45rem .6rem;border-radius:10px;border:1px solid var(--line);background:var(--card);width:100%}.own .wide{margin:0;flex-basis:100%}.own .check{display:flex;gap:6px;align-items:center;font-size:.88rem}button.small2{padding:.45rem .9rem;font-size:.9rem}button.plain{border:1px solid var(--line);background:var(--card);border-radius:10px;cursor:pointer;font-weight:600}button.plain:disabled{opacity:.6;cursor:progress}.own .ownhead{margin:0;font-size:.9rem}.seg button small{font-weight:400}
.openbar{display:flex;align-items:center;gap:10px 12px;flex-wrap:wrap;margin:8px 0 12px;padding:12px 16px;border-radius:14px;border:1.5px dashed color-mix(in srgb,var(--accent) 45%,var(--line));background:color-mix(in srgb,var(--accent) 6%,var(--card))}
.openbar-t{display:flex;flex-direction:column;gap:1px;min-width:150px}.openbar-t b{font-size:1rem}.openbar-t .muted{font-size:.8rem}
.openbar select{flex:1;min-width:220px;max-width:460px;padding:.5rem .65rem;border-radius:10px;border:1px solid var(--line);background:var(--bg);font-weight:600;cursor:pointer}
.openfile{display:inline-flex;align-items:center;gap:7px;padding:.5rem .95rem;border-radius:10px;border:0;background:var(--accent);color:var(--bg);font-weight:700;cursor:pointer}.openfile svg{width:18px;height:18px}.openfile:hover{background:var(--accent2)}
.openbar-drop{font-size:.8rem;flex-basis:100%}
.dropveil{position:fixed;inset:0;z-index:50;display:none;place-items:center;background:color-mix(in srgb,var(--bg) 70%,transparent);backdrop-filter:blur(3px);pointer-events:none}.dropveil>div{display:flex;flex-direction:column;align-items:center;gap:6px;padding:34px 48px;border:3px dashed var(--accent);border-radius:22px;background:var(--card);box-shadow:var(--shadow)}.dropveil b{font-size:1.3rem}.dropveil span{color:var(--muted)}
html.tf-dragging .dropveil{display:grid}
.own .access{margin:0;padding:.55rem .75rem;border-radius:10px;font-size:.88rem;border:1px solid var(--line);background:var(--card)}.own .access.warn{border-color:var(--bad);color:var(--fg)}.own .access.warn::before{content:'⚠ ';color:var(--bad)}.own .access code{display:block;margin-top:6px;padding:.4rem .5rem;border-radius:7px;background:var(--bg);white-space:pre-wrap;word-break:break-all;user-select:all}
.corsHelp{margin-top:.7rem;border:1px solid color-mix(in srgb,var(--accent) 45%,var(--line));border-left:4px solid var(--accent);background:color-mix(in srgb,var(--accent) 9%,var(--card));border-radius:9px;padding:.6rem .8rem;color:var(--fg,inherit);box-shadow:0 1px 4px #0002}.corsHelp>b:first-child{color:var(--accent);font-size:.98rem}.corsHelp>b:first-child::before{content:"\\2139\\FE0F  "}.corsHelp details[open]>summary{color:var(--accent)}.corsHelp details{margin:.35rem 0}.corsHelp summary{cursor:pointer;font-weight:600}.corsHelp summary .muted{font-weight:400}.corsHelp ol{margin:.3rem 0 .2rem;padding-left:1.3rem}.corsHelp li{margin:.25rem 0}.corsHelp pre{margin:.3rem 0;padding:.35rem .5rem;background:var(--bg,#0001);border:1px solid var(--line);border-radius:6px;white-space:pre-wrap;word-break:break-all;font-size:.82em}#ownFound ul{margin:.3rem 0 0;padding-left:1.2rem}#ownFound li{margin:.15rem 0}#ownFound button{border:1px solid var(--line);background:var(--card);border-radius:7px;padding:.05rem .5rem;cursor:pointer;font-size:.8rem;margin-left:6px}.own .ok{color:var(--ok)}.own .badtxt{color:var(--bad)}.own code{font-size:.85em}.muted{color:var(--muted);font-size:.86rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 18px;box-shadow:var(--shadow);margin-bottom:18px}
.progress .row1{display:flex;align-items:center;gap:10px}#stopBuild{order:3;border:1px solid var(--line);background:var(--card);border-radius:9px;padding:.25rem .7rem;cursor:pointer;font-weight:600;font-size:.85rem}
.secbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:8px 12px;margin:0 0 8px;border-radius:12px;background:var(--card);border:1px solid var(--line)}.secbar[hidden]{display:none}.secbar .secsel{display:flex;gap:8px;align-items:center}.secbar select,.secbar input{padding:.35rem .55rem;border-radius:9px;border:1px solid var(--line);background:var(--bg)}
.secbar button{border:1px solid var(--line);background:var(--bg);border-radius:9px;padding:.3rem .7rem;cursor:pointer;font-weight:600;font-size:.85rem}.secbar button.danger{color:var(--bad)}.secbar .secinfo{flex:1;min-width:200px}.secbar details summary{cursor:pointer;font-weight:600;color:var(--accent)}.secbar .secform{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:6px}.secbar .secform label{display:flex;flex-direction:column;gap:2px}#stage{font-weight:600}#clock{margin-left:auto;color:var(--muted);font-variant-numeric:tabular-nums}
.spin{width:16px;height:16px;border-radius:50%;border:2px solid var(--track);border-top-color:var(--accent);animation:sp 1s linear infinite;flex:none}.spin.stop{animation:none;border-color:var(--ok)}.spin.fail{animation:none;border-color:var(--bad)}@keyframes sp{to{transform:rotate(1turn)}}
#preview{font:12px/1.45 ui-monospace,monospace;color:var(--muted);white-space:pre-wrap;word-break:break-all;max-height:7.5em;overflow:hidden;margin-top:.5rem;-webkit-mask-image:linear-gradient(transparent,#000 35%);mask-image:linear-gradient(transparent,#000 35%)}#preview:empty{display:none}
#problems{color:var(--bad);font-size:.88rem}#preview.thought{font-style:italic;font-family:inherit;word-break:normal}#result:empty{display:none}
.wshead{display:flex;align-items:flex-end;gap:16px;flex-wrap:wrap;margin:6px 0 12px}.wshead h2{margin:0;font-size:1.45rem;letter-spacing:-.01em}.wshead p{margin:2px 0 0}
.acts{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;align-items:center}.acts button{border:1px solid var(--line);background:var(--card);border-radius:10px;padding:.45rem .85rem;cursor:pointer;font-weight:600;font-size:.88rem}.acts button:hover{border-color:var(--accent)}.acts button.primary{border:0;background:var(--accent);color:var(--bg)}.acts button.primary:hover{background:var(--accent2)}.acts svg{width:15px;height:15px;fill:currentColor}
#editor{margin-top:18px;display:grid;gap:14px}
#editor .tabs{display:flex;gap:5px;flex-wrap:wrap;padding:5px;border-radius:14px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow)}
#editor .tabs button{border:0;background:none;padding:.46rem .9rem;border-radius:10px;font-weight:600;font-size:.89rem;color:var(--muted);cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:background .15s,color .15s}
#editor .tabs button:hover{color:var(--fg);background:color-mix(in srgb,var(--accent) 8%,transparent)}
#editor .tabs button.on{color:var(--bg);background:var(--accent);box-shadow:0 1px 3px rgba(0,0,0,.16)}
#editor .tabs .badge{font-size:.74rem;font-weight:700;padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--fg) 10%,transparent);color:inherit}
#editor .tabs button.on .badge{background:rgba(255,255,255,.22)}
#editor fieldset{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px 18px 18px;margin:0;box-shadow:var(--shadow)}
#editor legend{font-weight:750;font-size:.98rem;padding:0 8px;display:inline-flex;align-items:center;gap:8px}#editor .cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:11px 14px}
#editor label{display:flex;flex-direction:column;font-size:.76rem;font-weight:600;color:var(--muted);gap:4px}#editor label.wide{grid-column:1/-1}
#editor input,#editor select,#editor textarea{font-size:.92rem;font-weight:400;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:.44rem .6rem;width:100%;transition:border-color .15s,box-shadow .15s}
#editor input:focus,#editor select:focus,#editor textarea:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 18%,transparent)}
#editor .subsec{margin-top:14px;border:1px solid color-mix(in srgb,var(--line) 85%,transparent);border-radius:12px;background:color-mix(in srgb,var(--bg) 55%,var(--card));overflow:hidden}
#editor .subsec>summary{list-style:none;cursor:pointer;padding:9px 13px;font-weight:650;font-size:.87rem;color:var(--fg);display:flex;align-items:center;justify-content:space-between;user-select:none}
#editor .subsec>summary::-webkit-details-marker{display:none}
#editor .subsec>summary::after{content:'▸';color:var(--muted);font-size:.82rem}#editor .subsec[open]>summary::after{content:'▾'}
#editor .subsec[open]>summary{border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--accent) 5%,transparent)}
#editor .subsec>.cols{padding:12px 13px 14px}
#editor .charbar{display:flex;gap:7px;flex-wrap:wrap;margin:2px 0 14px;align-items:center}
#editor .charpill{display:inline-flex;align-items:center;gap:6px;padding:.4rem .8rem;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--fg);cursor:pointer;font-size:.86rem;transition:border-color .15s,background .15s}
#editor .charpill span{color:var(--muted);font-size:.78rem;font-weight:500}
#editor .charpill:hover{border-color:var(--accent)}
#editor .charpill.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 14%,var(--card));box-shadow:0 1px 3px rgba(0,0,0,.08)}
#editor .charpill.add{border-style:dashed;color:var(--accent);font-weight:650}
#editor .charpill.ghost{margin-left:auto;color:var(--muted);font-weight:600}
#editor .agtitle{font-size:1.02rem}#editor .agmeta{font-size:.78rem;font-weight:600;color:var(--muted);padding:2px 8px;border-radius:999px;background:var(--card);border:1px solid var(--line)}
#editor .autopick{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr);gap:4px;margin:0;border:0;padding:0}#editor .autopick>span{font-size:.78rem;color:var(--muted)}#editor .autopick label{display:grid;grid-template-columns:18px 1fr;gap:0 8px;padding:6px 9px;border-radius:9px;border:1px solid var(--line);cursor:pointer}#editor .autopick label.on{border-color:var(--accent)}#editor .autopick input{width:auto;margin:3px 0 0}#editor .autopick b{color:var(--fg);font-size:.9rem;font-weight:600}#editor .autopick label small{grid-column:2}
#editor textarea{resize:vertical}.mono{font:12.5px/1.35 ui-monospace,monospace!important;white-space:pre}.bad{border-color:var(--bad)!important}
#editor fieldset.agent{background:var(--bg);box-shadow:none;margin-bottom:10px}.toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:.4rem 0}
#editor button{border:1px solid var(--line);background:var(--card);border-radius:9px;padding:.35rem .8rem;cursor:pointer;font-weight:600;font-size:.86rem}#editor button:hover{border-color:var(--accent)}#editor button.go{background:var(--accent);color:var(--bg);border:0}
button.small{padding:.1rem .5rem!important;font-size:.78rem!important}
#editor details summary{cursor:pointer;color:var(--muted);font-weight:600}#editor details textarea{width:100%;margin-top:6px}
#editor fieldset.ask{border-color:color-mix(in srgb,var(--accent) 40%,var(--line))}#editor fieldset.ask textarea{width:100%}
#editor #aiStop{border-color:color-mix(in srgb,var(--bad) 55%,var(--line));color:var(--bad)}
#editor .agenthist{margin-top:10px;border:1px solid var(--line);border-radius:11px;background:var(--bg);overflow:hidden}
#editor .agenthist>summary{list-style:none;cursor:pointer;padding:8px 12px;font-size:.84rem;font-weight:650;color:var(--accent);display:flex;align-items:center;justify-content:space-between;user-select:none}
#editor .agenthist>summary::-webkit-details-marker{display:none}#editor .agenthist>summary::after{content:'▸'}#editor .agenthist[open]>summary::after{content:'▾'}#editor .agenthist[open]>summary{border-bottom:1px solid var(--line)}
#editor .ah-list{max-height:360px;overflow-y:auto;padding:10px 12px;display:grid;gap:8px;font-size:.84rem}
#editor .ah-msg{padding:8px 10px;border-radius:9px;border:1px solid var(--line);background:var(--card)}
#editor .ah-msg>b{display:block;font-size:.74rem;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin-bottom:3px}
#editor .ah-msg pre{margin:4px 0 0;padding:6px 8px;border-radius:7px;background:var(--bg);font:12px/1.4 ui-monospace,monospace;white-space:pre-wrap;word-break:break-word;max-height:180px;overflow-y:auto}
#editor .ah-user{border-left:3px solid var(--accent)}#editor .ah-tool{opacity:.85}
#editor .ah-think{margin:4px 0}#editor .ah-think>summary{font-size:.8rem;color:var(--muted);font-style:italic;cursor:pointer}#editor .ah-think pre{font-family:inherit;font-style:italic;color:var(--muted)}
#editor .agentlog{margin:.5rem 0 0;padding-left:1.4rem;font-size:.86rem;line-height:1.4}#editor .agentlog li{margin:.35rem 0}#editor .agentlog li.done{color:var(--muted)}#editor .agentlog li.bad{color:#b5442e}#editor .agentlog li.warn b{color:#b5442e}
#editor .survival{grid-column:1/-1;font-size:.86rem;line-height:1.45}#editor .survival>div{margin:.25rem 0}#editor .survival .warnline{color:#b5442e}#editor .survival .okline{color:#3d8a4f}
#editor .agentshot{float:right;width:96px;margin:0 0 .3rem .6rem;border-radius:6px;border:1px solid var(--line);cursor:zoom-in}#editor .agentshot.big{float:none;display:block;width:100%;max-width:900px;margin:.4rem 0;cursor:zoom-out}#editor .agentlog li::after{content:'';display:block;clear:both}
#editor .paintbar{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:.5rem .8rem;margin:0 0 10px;border-radius:10px;background:color-mix(in srgb,var(--accent) 12%,var(--bg));border:1px solid color-mix(in srgb,var(--accent) 40%,var(--line))}
#tableView{position:fixed;inset:0;z-index:11;background:var(--bg);display:flex;flex-direction:column}#tableView[hidden]{display:none}
#tableView .tvbar{display:flex;gap:10px;align-items:center;padding:8px 14px;border-bottom:1px solid var(--line)}#tableView iframe{flex:1;border:0;width:100%}
#tableView button{border:1px solid var(--line);background:var(--card);border-radius:9px;padding:.35rem .8rem;cursor:pointer;font-weight:600}
.load{margin:22vh auto 0;max-width:620px;text-align:center}.load h1{font-size:1.7rem}.sub{color:var(--muted)}
.load #stage{display:block;margin-top:1rem;font-weight:500;font-size:.85rem;color:var(--muted)}.load #preview{text-align:left;max-height:4.4em;opacity:.8}
.bar{height:14px;border-radius:7px;background:var(--track);overflow:hidden;margin:1.4rem 0 .7rem}#fill{height:100%;width:0;background:var(--accent);border-radius:7px}
.row{display:flex;justify-content:space-between;gap:12px;color:var(--muted);font-size:.95rem}#chore{transition:opacity .25s}
@media (max-width:700px){main{padding:0 12px 40px}.prompt{flex-direction:column}.create{padding:16px}.acts{margin-left:0}}
</style></head><body><main>
${view === 'loading' ? loadingBody : builderBody}
</main>${view === 'builder' ? '<script src="/app/procgen.js?v=20261128b"></script><script src="/app/map-editor.js?v=20261221b"></script><script src="/app/books.js?v=20261211r"></script><script src="/app/world-file.js?v=20261206a"></script><script src="/app/tts/voice-sample.js?v=20261115b"></script><script src="/app/builder-paint.js?v=20261212e"></script><script src="/app/builder-assets.js?v=20261220a"></script><script src="/app/builder.js?v=20261221a"></script><script src="/app/worldgen-own.js?v=20261222a"></script><script src="/app/decider-server.js?v=20261222e"></script>' : ''}<script src="/app/worldgen-agent.js?v=20261212h"></script><script>
const qs=new URLSearchParams(${JSON.stringify(qs.toString())}), f=document.getElementById('f'), view=${JSON.stringify(view)};
const SAVED=${JSON.stringify(saved).replace(/</g, '\\u003c')};
const $=id=>document.getElementById(id);
// where the model runs and which: the choices this visitor has (/api/worldgen/options)
let OPTS=null;
if(f){
  const remembered=(()=>{ try{ return JSON.parse(localStorage.getItem('tablefolk.worldgen')||'{}'); }catch{ return {}; } })();
  const want={ where: qs.get('where')||(qs.get('how')==='browser'?'browser':null)||remembered.where, model: qs.get('model')||remembered.model };
  f.mode.value=qs.get('mode')||'auto';
  f.sections.value=qs.get('sections')||remembered.sections||''; f.shape.value=qs.get('shape')||remembered.shape||'auto';
  const moreSummary=()=>{ const parts=[f.size.value||'normal', f.sections.value?f.sections.value+' sections':'one map']; if(f.improve.value) parts.push('review ×'+f.improve.value); if(f.mode.value&&f.mode.value!=='auto'&&!$('modeBox').hidden) parts.push(f.mode.value); $('moreSummary').textContent='· '+parts.join(' · '); };
  const secShow=()=>{ $('shapeBox').hidden=!f.sections.value; $('secNote').hidden=!(f.dataset.where==='own'&&f.sections.value&&!(f.agent.checked&&!f.agent.disabled)); moreSummary(); };
  for(const el of [f.size,f.sections,f.shape,f.improve,f.mode,f.style]) el.addEventListener('change',secShow);
  f.style.value=qs.has('oneanswer')?'one':(remembered.style||'steps');
  f.think.checked=qs.has('think')?qs.get('think')!=='0':(remembered.think!=null?!!remembered.think:want.where!=='browser');
  f.size.value=qs.get('size')||remembered.size||''; f.improve.value=qs.get('improve')||remembered.improve||''; secShow();
  const setWhere=id=>{
    const w=OPTS.where.find(x=>x.id===id)||OPTS.where[0]; if(!w) return;
    for(const b of $('where').querySelectorAll('button')) b.setAttribute('aria-checked',String(b.dataset.w===w.id));
    $('model').innerHTML=w.models.map(m=>'<option value="'+m.id+'">'+m.label+'</option>').join('')+(OPTS.custom&&w.id==='cloud'?'<option value="__custom">another model…</option>':'');
    if(want.model && w.models.some(m=>m.id===want.model)) $('model').value=want.model;
    else if(want.model && OPTS.custom && w.id==='cloud'){ $('model').insertAdjacentHTML('afterbegin','<option value="'+want.model+'">'+want.model+'</option>'); $('model').value=want.model; }
    $('whereNote').textContent=w.note+(w.id==='browser'?' · step by step suits the small models; Bonsai 2 and Gemma 4 12B can write the whole world at once':'');
    // the browser's step by step run picks its own kind of map
    $('modeBox').hidden=w.id==='browser';
    // the review rounds revise with the same model: in the browser only in agent mode (agentShow)
    $('improveBox').hidden=w.id==='browser';
    // in this browser: step by step (small models) or the whole world in one answer
    // (the larger ones); thinking toggle is available everywhere
    $('styleBox').hidden=w.id!=='browser';
    $('thinkBox').hidden=false;
    // worlds in sections: on this server, in the browser, and with your own key in agent mode
    secShow();
    // your own key: its own panel (the model is typed there)
    $('model').closest('.field').hidden=w.id==='own'; $('ownBox').hidden=w.id!=='own';
    if(w.id==='own') ownShow(w);
    f.dataset.where=w.id;
    agentShow();
  };
  // ---- agent mode (app/worldgen-agent.js): on by default for models that can call tools, remembered per model ----
  const AG='tablefolk.worldgen.agent';
  const agentPrefs=()=>{ try{ return JSON.parse(localStorage.getItem(AG)||'{}')||{}; }catch{ return {}; } };
  const agentKey=()=>f.dataset.where==='own'?'own:'+(own().get().model||''):f.dataset.where==='browser'?$('model').value:f.dataset.where+':'+$('model').value;
  let agentSeq=0;
  const agentShow=async()=>{ const w=f.dataset.where, A=window.tfWorldAgent, cb=f.agent, my=++agentSeq;
    let can={ok:false,why:'loading…'};
    if(A&&w==='browser') can=A.canAgent($('model').value);
    else if(A&&w==='own'){ const c=own().get(); const info=c.model?await own().modelInfo(c).catch(()=>null):null; if(my!==agentSeq) return; can=A.canAgent('own',info); }
    // the server's own model: what /api/worldgen/options says about its tools
    else if(A&&(w==='cloud'||w==='server')){ const m=(OPTS?.where.find(x=>x.id===w)?.models||[]).find(x=>x.id===$('model').value)||null; can=A.canAgent(w,m); }
    const pref=agentPrefs()[agentKey()];
    cb.disabled=!can.ok; cb.checked=can.ok&&(pref??can.dflt??true); $('agentBox').title=can.ok?'The model builds the world with tools, step by step, checks its own work, and stays ready for more changes':'Not available: '+can.why;
    $('agentNote').textContent=can.ok?(cb.checked?'Agent mode: builds step by step with tools.':'Agent mode off: one-shot JSON.'):'Agent mode unavailable: '+can.why+'.';
    if(w==='browser'){ $('styleBox').hidden=cb.checked; $('thinkBox').hidden=cb.checked; $('improveBox').hidden=true; }
    else { $('thinkBox').hidden=false; $('improveBox').hidden=cb.checked; }
    secShow(); };
  f.agent.onchange=()=>{ const p=agentPrefs(); p[agentKey()]=f.agent.checked; try{ localStorage.setItem(AG,JSON.stringify(p)); }catch{} agentShow(); };
  // the agent's thinking effort (worldgen-agent.js agentEffort), shown while Thinking is on
  { const te=$('thinkEffort'); if(te){ try{ te.value=localStorage.getItem('tablefolk.agentEffort')||'low'; }catch{} te.onchange=()=>{ try{ localStorage.setItem('tablefolk.agentEffort',te.value); }catch{} }; const sh=()=>{ te.hidden=!f.think.checked; }; sh(); f.think.addEventListener('change',sh); } }
  f.think.onchange=()=>{ try{ const m=JSON.parse(localStorage.getItem('tablefolk.worldgen')||'{}')||{}; m.think=f.think.checked; localStorage.setItem('tablefolk.worldgen',JSON.stringify(m)); }catch{} };
  // ---- your own key (app/worldgen-own.js keeps it in this browser) ----
  const own=()=>window.tfOwnModel;
  let ownInited=false;
  const ownSummaryUpdate=(state)=>{ const c=own().get(), ready=c.provider==='openrouter'?(!!c.apiKey&&!!c.model):(/^https?:[/][/]/.test(c.baseURL)&&!!c.model);
    $('ownSumTitle').textContent=c.provider==='openrouter'?'OpenRouter':'Local server';
    const parts=c.provider==='openrouter'?[c.apiKey?'key …'+c.apiKey.slice(-4):'no key yet',c.model||'no model']:[shortURL(c.baseURL)||'no address',c.model||'no model'];
    $('ownSumDetail').textContent='· '+parts.join(' · ');
    $('ownDot').className='owndot '+(state==='warn'?'warn':ready?'ok':'warn'); };
  // OpenRouter's model is a dropdown (2026-12-12), in place of the text field: the
  // field's suggestions (a datalist) filtered by the name in it and showed one model
  // or none. The suggested ones first, then every model OpenRouter lists, newest
  // first (its public /models, fetched once); "another model…" takes any name.
  let orAll=null;
  const orPick=async w=>{ const sug=(w||OPTS.where.find(x=>x.id==='own'))?.models||[], pick=$('ownPick');
    const e=s=>String(s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch])), opt=(id,l)=>'<option value="'+e(id)+'">'+e(l||id)+'</option>';
    const fill=()=>{ if(own().get().provider!=='openrouter') return;
      const cur=$('ownModel').value.trim(), seen=new Set(sug.map(m=>m.id)), rest=(orAll||[]).filter(id=>!seen.has(id));
      pick.innerHTML='<optgroup label="Suggested">'+sug.map(m=>opt(m.id,m.label)).join('')+'</optgroup>'+(rest.length?'<optgroup label="All OpenRouter models, newest first ('+rest.length+')">'+rest.map(id=>opt(id)).join('')+'</optgroup>':'')+opt('__other','another model…');
      if(cur && ![...pick.options].some(o=>o.value===cur)) pick.insertAdjacentHTML('afterbegin',opt(cur));
      pick.value=cur; $('ownPickBox').hidden=false; };
    fill();
    if(!orAll){ orAll=[]; try{ const j=await (await fetch('https://openrouter.ai/api/v1/models',{signal:AbortSignal.timeout(15000)})).json(); orAll=(j.data||[]).filter(m=>m.id).sort((a,b)=>(b.created||0)-(a.created||0)).map(m=>m.id); }catch{} fill(); } };
  const ownShow=w=>{ const c=own().get();
    for(const b of $('ownProv').querySelectorAll('button')) b.setAttribute('aria-checked',String(b.dataset.p===c.provider));
    $('ownOR').hidden=c.provider!=='openrouter'; $('ownCustom').hidden=c.provider!=='custom';
    $('ownSigned').textContent=c.provider==='openrouter'&&c.apiKey?'✓ key …'+c.apiKey.slice(-4):''; $('ownSignIn').textContent=c.apiKey?'Sign in again':'Sign in with OpenRouter';
    $('ownKeyOR').value=''; $('ownURL').value=c.provider==='custom'?c.baseURL:''; $('ownKeyC').value=c.provider==='custom'?c.apiKey:'';
    $('ownModels').innerHTML=(c.provider==='openrouter'?(w||OPTS.where.find(x=>x.id==='own')).models:[]).map(m=>'<option value="'+m.id+'">').join('');
    $('ownModel').value=c.model||(c.provider==='openrouter'?(w||OPTS.where.find(x=>x.id==='own')).models[0]?.id||'':'');
    $('ownModel').placeholder=c.provider==='openrouter'?'deepseek/deepseek-v4.1-flash-1017':'the server’s model name';
    $('ownPlay').checked=!!c.useForPlay;
    $('ownPickBox').hidden=true; $('ownModelNote').hidden=true; $('ownFound').hidden=true;
    $('ownPickBox').querySelector('.lbl').textContent=c.provider==='openrouter'?'Model':'On this server';
    $('ownModel').closest('.field').style.display=c.provider==='openrouter'?'none':'';   // OpenRouter: the dropdown is the model field
    if(c.provider==='openrouter') orPick(w);
    const ready=c.provider==='openrouter'?(!!c.apiKey&&!!c.model):(/^https?:[/][/]/.test(c.baseURL)&&!!c.model);
    if(!ownInited){ ownInited=true; $('ownBox').open=!ready && !words && !SAVED; }
    ownSummaryUpdate();
    // a local server: what stands between this page and it (checked each time it is shown, and live), and its models
    if(c.provider==='custom'){ ownAccessShow(c.baseURL); ownList('load'); } else ownAccessShow(''); };
  const escH=s=>String(s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  const shortURL=u=>String(u).replace(/^https?:[/][/]/,'').replace(/[/]v1$/,'');
  // a public site reaching this device: the browser's permission, Safari (worldgen-own.js access)
  const ownAccessShow=url=>own().watchAccess(url,a=>{ const el=$('ownAccess');
    if(own().get().provider!=='custom'||a.level==='ok'){ el.hidden=true; ownSummaryUpdate(); return; }
    el.hidden=false; el.className='wide access'+(a.level==='prompt'?'':' warn');
    el.innerHTML=escH(a.text)+(a.level==='prompt'?' Detect makes it ask.':'')+(a.cmd?'<code>'+escH(a.cmd)+'</code>':'');
    if(!words&&!SAVED) $('ownBox').open=true; ownSummaryUpdate('warn'); });
  // the server's models (GET <address>/models) into the model field; the model picked for this address stays
  let listSeq=0;
  const ownModelsFrom=(r,url)=>{ const note=$('ownModelNote'), pick=$('ownPick'); note.hidden=false;
    if(r.status!=='ok'){ $('ownPickBox').hidden=true; $('ownModels').innerHTML=''; note.innerHTML='<span class="badtxt">Could not read the server’s models: '+escH(own().why(r))+'.</span> You can still type the model’s name.'; if(!words&&!SAVED) $('ownBox').open=true; ownSummaryUpdate('warn'); return; }
    const ms=r.models, typed=$('ownModel').value.trim(), chosen=own().chosenModel(url);
    $('ownModels').innerHTML=ms.map(m=>'<option value="'+escH(m)+'">').join('');
    pick.innerHTML=ms.map(m=>'<option value="'+escH(m)+'">'+escH(m)+'</option>').join(''); $('ownPickBox').hidden=!ms.length;
    const m=chosen&&ms.includes(chosen)?chosen:!chosen&&typed&&ms.includes(typed)?typed:ms[0]||'';
    let say='';
    if(chosen&&!ms.includes(chosen)){ say=' “'+chosen+'” is not on this server any more'+(m?': picked '+m:'')+'.'; own().chooseModel(url,''); }
    if(m){ $('ownModel').value=m; pick.value=m; }
    note.innerHTML='<span class="ok">'+(ms.length?ms.length+' model'+(ms.length===1?'':'s'):'No models')+' on this server'+(r.kind?' ('+escH(r.kind)+')':'')+'.</span>'+escH(say);
    ownSave(); agentShow();
    // the list is readable: would a build get through too? (a POST needs the server's permission first)
    own().postAllowed?.(url,own().get().apiKey).then(ok=>{ if(ok!==false||own().get().baseURL!==String(url).replace(/[/]+$/,'')) return; note.innerHTML+=' <span class="badtxt">But a build will fail: '+escH(own().postBlocked(url))+'.</span>'; $('ownBox').open=true; ownSummaryUpdate('warn'); }); };
  const ownList=async when=>{ const c=own().get(), url=c.baseURL, my=++listSeq, note=$('ownModelNote');
    if(c.provider!=='custom'||!/^https?:[/][/]/.test(url)) return;
    // on opening, a browser that has not asked yet is not made to ask: Detect or a new address does
    if(when==='load'&&(await own().access(url)).level==='prompt'){ if(my!==listSeq) return; note.hidden=false; note.textContent='Press Detect, or change the address, to read this server’s models.'; return; }
    note.hidden=false; note.textContent='Reading the models on '+shortURL(url)+'…';
    const r=await own().listModels(url,c.apiKey); if(my!==listSeq) return;
    ownModelsFrom(r,url); };
  // Detect: the usual local servers and the address typed (worldgen-own.js detect)
  window.tfDeciderServer?.panel($('ownDecider'),{btn:'small2 plain',primary:'small2 primary',noteClass:'muted'});
  let found=[];
  const useServer=r=>{ $('ownURL').value=r.base; ownSave(); ownAccessShow(r.base); listSeq++; ownModelsFrom(r,r.base); };
  $('ownDetect').onclick=async()=>{ const b=$('ownDetect'), box=$('ownFound'); b.disabled=true; b.textContent='Detecting…'; box.hidden=false; box.textContent='Looking for model servers on this computer…';
    try{
      const d=await own().detect({url:$('ownURL').value.trim(),key:$('ownKeyC').value.trim(),onAsk:()=>{ box.textContent='Your browser is asking whether this site may reach apps on this device: choose Allow.'; }});
      ownAccessShow($('ownURL').value.trim()||own().LOCAL_URL);
      found=d.results.filter(r=>r.status==='ok');
      if(d.access.level==='denied'||d.access.level==='safari') box.innerHTML='<span class="badtxt">Your browser does not let this site reach servers on this computer: see above.</span>';
      else{
        const quietKinds=['none','unreachable','timeout'], other=d.results.filter(r=>r.status!=='ok'&&r.status!=='self'&&!quietKinds.includes(r.status)), quiet=d.results.filter(r=>quietKinds.includes(r.status));
        let h=found.length?'<b>Found:</b><ul>'+found.map((r,i)=>'<li><span class="ok">✓</span> '+escH(r.kind)+' at <code>'+escH(r.base)+'</code>: '+(r.models.length?r.models.length+' model'+(r.models.length===1?'':'s')+' ('+escH(r.models.slice(0,4).join(', '))+(r.models.length>4?', …':'')+')':'no models loaded')+(i?' <button type="button" data-use="'+i+'">use this one</button>':' (in use)')+'</li>').join('')+'</ul>':'<b>No model server found.</b>';
        if(other.length) h+='<ul>'+other.map(r=>'<li>'+escH(own().why(r))+'</li>').join('')+'</ul>';
        if(quiet.length){ const blind=quiet.some(r=>r.status==='unreachable'), where=quiet.length>6?'on '+quiet.length+' ports (the usual ones and a wider scan: '+escH(quiet.map(r=>(r.base.match(/:(\\d+)/)||[])[1]).filter(Boolean).join(', '))+')':'at '+quiet.map(r=>escH(shortURL(r.base))).join(', ');
          h+=blind?'<div>No model list could be read '+where+'.</div><div><b>If your server is running, it is probably refusing this page:</b> it must allow requests from <code>'+escH(d.origin)+'</code> (CORS). This page cannot tell a refusal from an empty port. The steps for each server are below.</div>':'<div>Nothing answered '+where+'.</div>'; }
        const refused=d.results.filter(r=>r.status==='cors'), PORTNAME={8791:'Strata',11434:'Ollama',1234:'LM Studio',8000:'vLLM',1337:'Jan',39281:'Jan',5000:'text-generation-webui'};
        if(refused.length||quiet.some(r=>r.status==='unreachable')) h+=own().corsHelp(refused.length?PORTNAME[(refused[0].base.match(/:(\\d+)/)||[])[1]]||'':'');
        box.innerHTML=h;
        if(found.length) useServer(found[0]);
      }
    }catch(e){ box.textContent='Detect failed: '+e.message; }
    b.disabled=false; b.textContent='Detect'; };
  $('ownFound').onclick=e=>{ const b=e.target.closest('button[data-use]'); if(!b) return; const r=found[+b.dataset.use]; if(!r) return; useServer(r);
    for(const x of $('ownFound').querySelectorAll('button[data-use]')) x.disabled=x===b; };
  $('ownPick').onchange=()=>{ if($('ownPick').value==='__other'){ const m=(prompt('Model id, as OpenRouter names it (e.g. vendor/model-name):',$('ownModel').value)||'').trim(); if(m) $('ownModel').value=m; ownSave(); ownShow(); return; }
    $('ownModel').value=$('ownPick').value; if(own().get().provider==='custom') own().chooseModel(own().get().baseURL,$('ownPick').value); ownSave(); ownSummaryUpdate(); agentShow(); };
  const ownSave=()=>{ const c=own().get(), p=$('ownProv').querySelector('[aria-checked=true]')?.dataset.p||c.provider;
    const key=p==='openrouter'?($('ownKeyOR').value.trim()||(c.provider==='openrouter'?c.apiKey:'')):$('ownKeyC').value.trim();
    const savedCfg=own().set({provider:p,baseURL:p==='custom'?$('ownURL').value.trim().replace(/[/]+$/,''):'',apiKey:key,model:$('ownModel').value.trim(),useForPlay:$('ownPlay').checked});
    ownSummaryUpdate(); return savedCfg; };
  // (each provider keeps its own key and model: worldgen-own.js set)
  $('ownProv').onclick=e=>{ const b=e.target.closest('button'); if(!b||b.disabled||b.dataset.p==='tablefolk') return; own().set({provider:b.dataset.p}); ownShow(); agentShow(); };
  $('ownSignIn').onclick=()=>{ ownSave(); own().signIn(); };
  for(const id of ['ownKeyOR','ownURL','ownKeyC','ownModel','ownPlay']) $(id).onchange=()=>{
    if(id==='ownModel'&&own().get().provider==='openrouter'&&[...$('ownPick').options].some(o=>o.value===$('ownModel').value.trim())) $('ownPick').value=$('ownModel').value.trim();
    if(id==='ownModel'&&own().get().provider==='custom'){ own().chooseModel(own().get().baseURL,$('ownModel').value.trim()); if([...$('ownPick').options].some(o=>o.value===$('ownModel').value.trim())) $('ownPick').value=$('ownModel').value.trim(); }
    ownSave(); if(id==='ownKeyOR') ownShow();
    // a new address or key: what stands in the way, and its models
    if(id==='ownURL'||id==='ownKeyC'){ ownAccessShow(own().get().baseURL); ownList('change'); }
    agentShow(); };
  // back from OpenRouter's sign-in with ?code=: trade it for a key, then the panel shows it
  const signedIn=window.tfOwnModel?.finishSignIn().then(ok=>{ if(ok){ want.where='own'; $('whereNote').textContent='Signed in with OpenRouter: your key is kept in this browser.'; } }).catch(e=>{ want.where='own'; setTimeout(()=>{ $('whereNote').textContent=e.message; },50); });
  // ---- Pictures / Image generator config (builder-paint.js) ----
  if($('paintBox')&&window.tfPaint){
    const P=window.tfPaint;
    let paintFoundList=[];
    const paintSummary=()=>{ const c=P.getConfig(), dot=$('paintDot'), det=$('paintSumDetail');
      const labels={browser:'In-browser (tiny-sd)',openai:'OpenAI API',a1111:'Forge / A1111',openrouter:'OpenRouter'};
      const extra=c.provider==='browser'?'':c.provider==='openrouter'?(c.model?' · '+c.model.split('/').pop():''):(c.baseURL?' · '+shortURL(c.baseURL):'')+(c.model?' · '+c.model:'');
      det.textContent='· '+labels[c.provider]+extra;
      const orKey=c.apiKey||window.tfOwnModel?.get?.('openrouter')?.apiKey;
      const ready=c.provider==='browser'||(c.provider==='openrouter'?!!orKey:!!c.baseURL);
      dot.className='owndot '+(ready?'ok':'warn');
    };
    const paintShow=()=>{ const c=P.getConfig();
      for(const b of $('paintProv').querySelectorAll('button')) b.setAttribute('aria-checked',b.dataset.p===c.provider?'true':'false');
      $('paintBrowser').hidden=c.provider!=='browser';
      $('paintEndpoint').hidden=!(c.provider==='openai'||c.provider==='a1111');
      $('paintOR').hidden=c.provider!=='openrouter';
      $('paintModelRow').hidden=c.provider==='browser';
      $('paintStepsBox').hidden=c.provider!=='a1111';
      if(c.provider==='openai'||c.provider==='a1111'){
        $('paintURL').value=c.baseURL;
        $('paintURL').placeholder=c.provider==='a1111'?'http://localhost:7860':'http://localhost:8080/v1';
        $('paintKey').value=c.apiKey;
        $('paintEndpointNote').innerHTML=c.provider==='a1111'
          ?'Automatic1111, Forge, reForge, or Draw Things (macOS) exposing <code>/sdapi/v1/txt2img</code>. Start with <code>--api --cors-allow-origins=*</code>.'
          :'Any server exposing <code>POST /v1/images/generations</code> (<code>sd-server</code> / stable-diffusion.cpp, LocalAI, LiteLLM, OpenAI, etc.). Must allow CORS from this site.';
      }
      if(c.provider==='openrouter'){
        const sharedKey=window.tfOwnModel?.get?.('openrouter')?.apiKey||'';
        $('paintORSigned').textContent=c.apiKey?'Using image key':sharedKey?'Using your OpenRouter sign-in key':'No OpenRouter key yet — sign in under Local server / OpenRouter above or paste a key.';
        $('paintKeyOR').value=c.apiKey;
      }
      $('paintModel').value=c.model;
      if(c.provider!=='browser') paintPickFill(c);
      $('paintSteps').value=c.steps||'';
      paintSummary();
    };
    const paintSave=()=>{ const p=$('paintProv').querySelector('[aria-checked=true]')?.dataset.p||'browser';
      const patch={provider:p};
      if(p==='openai'||p==='a1111'){ patch.baseURL=$('paintURL').value.trim(); patch.apiKey=$('paintKey').value.trim(); }
      if(p==='openrouter') patch.apiKey=$('paintKeyOR').value.trim();
      if(p!=='browser') patch.model=$('paintModel').value.trim();
      if(p==='a1111') patch.steps=$('paintSteps').value?+$('paintSteps').value:null;
      P.setConfig(patch); paintSummary();
    };
    const usePaintServer=r=>{ P.setConfig({provider:r.provider,baseURL:r.baseURL,model:r.models?.[0]||''});
      if(r.models) paintModelsSeen[r.provider+' '+r.baseURL]=r.models;
      paintShow(); };
    // The image model is a dropdown (2026-12-12; it was a text field whose suggestions filtered
    // themselves away): the server's models (or OpenRouter's that make images, newest first),
    // its default where it has one, and "another model…" to type a name
    const paintModelsSeen={};
    const paintPickFill=async c=>{ const key=c.provider+' '+(c.baseURL||''), pick=$('paintPick');
      const draw=()=>{ if(P.getConfig().provider!==c.provider) return;
        const cur=$('paintModel').value.trim(), ms=paintModelsSeen[key]||(c.provider==='openrouter'?P.OPENROUTER_MODELS||[]:[]);
        const dflt=c.provider==='a1111'?'(the checkpoint loaded now)':c.provider==='openai'?'(the server\u2019s default)':'';
        let h=(dflt?'<option value="">'+dflt+'</option>':'')+ms.map(m=>'<option value="'+escH(m)+'">'+escH(m)+'</option>').join('');
        if(cur && !ms.includes(cur)) h='<option value="'+escH(cur)+'">'+escH(cur)+'</option>'+h;
        if(paintModelsSeen[key]===undefined && c.provider!=='openrouter') h+='<option value="" disabled>'+(c.baseURL?'reading the server\u2019s models…':'set the server address (or Detect) to list its models')+'</option>';
        pick.innerHTML=h+'<option value="__other">another model…</option>';
        pick.value=cur||(dflt?'':ms[0]||''); if(!dflt && !cur && ms[0]){ $('paintModel').value=ms[0]; paintSave(); } };
      draw();
      if(paintModelsSeen[key]===undefined && (c.provider==='openrouter'||c.baseURL)){ paintModelsSeen[key]=null;
        try{ paintModelsSeen[key]=await P.listModels(c.provider,c.baseURL,c.apiKey); }catch{ paintModelsSeen[key]=[]; } draw(); } };
    $('paintPick').onchange=()=>{ let v=$('paintPick').value;
      if(v==='__other'){ v=(prompt('Model name, as the server or OpenRouter names it:',$('paintModel').value)||'').trim(); if(!v){ paintShow(); return; } }
      $('paintModel').value=v; paintSave(); paintShow(); };
    $('paintProv').onclick=e=>{ const b=e.target.closest('button'); if(!b) return; P.setConfig({provider:b.dataset.p}); paintShow(); };
    for(const id of ['paintURL','paintKey','paintKeyOR','paintModel','paintSteps']) $(id).onchange=()=>{ paintSave(); if(id==='paintURL'||id==='paintKey') paintShow(); };   // a new address: its models
    $('paintDetect').onclick=async()=>{ const btn=$('paintDetect'), box=$('paintFound');
      btn.disabled=true; btn.textContent='Detecting…'; box.hidden=false; box.textContent='Looking for local image servers (7860, 7861, 3000, 8080, 8081)…';
      try{
        const d=await P.detect({url:$('paintURL').value.trim(),apiKey:$('paintKey').value.trim()});
        paintFoundList=d.results||[];
        if(paintFoundList.length){
          box.innerHTML='<b>Found:</b><ul>'+paintFoundList.map((r,i)=>'<li><span class="ok">✓</span> '+escH(r.label)+' at <code>'+escH(r.baseURL)+'</code>'+(r.models.length?' ('+r.models.length+' model'+(r.models.length===1?'':'s')+')':'')+(i?' <button type="button" data-puse="'+i+'">use this one</button>':' (in use)')+'</li>').join('')+'</ul>';
          usePaintServer(paintFoundList[0]);
        }else{
          box.innerHTML='<b>No local image server found.</b> Make sure Forge / A1111 (<code>--api --cors-allow-origins=*</code>), Draw Things HTTP server, or <code>sd-server</code> is running, or type its URL above.';
        }
      }catch(e){ box.textContent='Detect failed: '+e.message; }
      btn.disabled=false; btn.textContent='Detect';
    };
    $('paintFound').onclick=e=>{ const b=e.target.closest('button[data-puse]'); if(!b) return; const r=paintFoundList[+b.dataset.puse]; if(!r) return; usePaintServer(r); };
    // Copy one-line commands for sd-server + Ternary Bonsai Image 4B (Docker or Native Mac/Linux)
    const copySdCmd=async(btn,cmd,doneHtml)=>{
      const orig=btn.textContent, st=$('paintSdStatus'); st.hidden=false;
      try{ await navigator.clipboard.writeText(cmd); btn.textContent='Copied!'; setTimeout(()=>{ btn.textContent=orig; },2000); st.innerHTML=doneHtml; }
      catch{ st.innerHTML='Copy manually:<pre style="white-space:pre-wrap;word-break:break-all;margin:4px 0">'+escH(cmd)+'</pre>'; }
    };
    $('paintCopySd').onclick=()=>copySdCmd($('paintCopySd'),P.SD_SERVER_CMD||'',
      'Copied! Paste into a terminal to start <code>sd-server</code> on <code>http://127.0.0.1:8081/v1</code> (first run downloads ~4 GB of Bonsai Image 4B + VAE + Qwen3-4B into Docker volume <code>tablefolk-sd-models</code>), then click <b>Detect</b>.');
    $('paintCopySdNative').onclick=()=>copySdCmd($('paintCopySdNative'),P.SD_SERVER_NATIVE_CMD||'',
      'Copied! Paste into a terminal on macOS (Metal) or Linux (CUDA/Vulkan). Needs <a href="https://github.com/leejet/stable-diffusion.cpp/releases" target="_blank" rel="noopener"><code>sd-server</code></a> on your PATH; caches Bonsai Image 4B in <code>~/.cache/tablefolk-sd</code> and serves on <code>http://127.0.0.1:8081/v1</code>, then click <b>Detect</b>.');
    // When running locally on localhost / 127.0.0.1, probe the local Bun backend for Docker sd-server control
    const isLocalHost=/^(localhost|127\\.0\\.0\\.1|\\[::1\\])$/i.test(location.hostname);
    let sdPoll=0;
    const renderSdStatus=(s,autoSelect=false)=>{
      const st=$('paintSdStatus'), startBtn=$('paintStartSd'), stopBtn=$('paintStopSd');
      if(!s||!s.available){ startBtn.hidden=true; stopBtn.hidden=true; return; }
      startBtn.hidden=!!s.running;
      stopBtn.hidden=!s.running;
      if(s.running&&s.ready&&s.baseURL){
        clearInterval(sdPoll); sdPoll=0;
        st.hidden=false;
        st.innerHTML='<span class="ok">✓ sd-server is running and ready</span> on <code>'+escH(s.baseURL)+'</code>'+(s.gpu?' (GPU)':' (CPU)')+'.';
        if(autoSelect){ P.setConfig({provider:'openai',baseURL:s.baseURL}); paintShow(); }
      }else if(s.running){
        st.hidden=false;
        st.innerHTML='sd-server is starting on port <code>'+escH(s.port||8081)+'</code>… '+(s.tail?'<span class="muted">'+escH(s.tail)+'</span>':'(first run downloads models)');
      }
    };
    const pollSd=(autoSelect=false)=>{
      clearInterval(sdPoll);
      sdPoll=setInterval(async()=>{
        try{ const r=await fetch('/api/sd-server/status'); if(!r.ok){ clearInterval(sdPoll); return; }
          const s=await r.json(); renderSdStatus(s,autoSelect); if(!s.running) clearInterval(sdPoll);
        }catch{ clearInterval(sdPoll); }
      },2500);
    };
    if(isLocalHost){
      fetch('/api/sd-server/status').then(r=>r.ok?r.json():null).then(s=>{ if(s&&s.available){ renderSdStatus(s,false); if(s.running&&!s.ready) pollSd(false); } }).catch(()=>{});
      $('paintStartSd').onclick=async()=>{
        const b=$('paintStartSd'), st=$('paintSdStatus');
        b.disabled=true; b.textContent='Starting…'; st.hidden=false; st.textContent='Launching sd-server Docker container…';
        try{
          const r=await fetch('/api/sd-server/start',{method:'POST'});
          const d=await r.json();
          if(!r.ok||!d.ok){ st.innerHTML='<span class="badtxt">Could not start sd-server: '+escH(d.error||'unknown error')+'</span>'; }
          else{
            renderSdStatus({available:true,...d},true);
            if(!d.ready) pollSd(true);
          }
        }catch(e){ st.innerHTML='<span class="badtxt">Failed to reach local backend: '+escH(e.message)+'</span>'; }
        b.disabled=false; b.textContent='Start sd-server';
      };
      $('paintStopSd').onclick=async()=>{
        clearInterval(sdPoll); sdPoll=0;
        const b=$('paintStopSd'), st=$('paintSdStatus'); b.disabled=true;
        try{ await fetch('/api/sd-server/stop',{method:'POST'}); $('paintStartSd').hidden=false; b.hidden=true; st.hidden=false; st.textContent='sd-server stopped.'; }
        catch(e){ st.textContent='Stop failed: '+e.message; }
        b.disabled=false;
      };
    }
    paintShow();
    Promise.resolve(signedIn).then(()=>paintShow());
  }
  Promise.resolve(signedIn).then(()=>fetch('/api/worldgen/options')).then(r=>r.json()).then(o=>{ OPTS=o;
    $('byoNote').hidden=!(o.byo&&!o.admin);
    if(!o.where.length){ $('where').innerHTML='<span class="muted">No model is open to visitors right now.</span>'; f.querySelector('button.primary').disabled=true; return; }
    $('where').innerHTML=o.where.map(w=>'<button type="button" role="radio" data-w="'+w.id+'" title="'+w.note+'"'+(w.down?' disabled':'')+'>'+w.label+'</button>').join('');
    $('where').onclick=e=>{ const b=e.target.closest('button'); if(b&&!b.disabled){ want.model=null; setWhere(b.dataset.w); } };
    setWhere(want.where&&o.where.some(w=>w.id===want.where&&!w.down)?want.where:o.default);
  }).catch(()=>{ $('where').innerHTML='<span class="muted">could not reach the server</span>'; });
  $('model').addEventListener('change',()=>agentShow());
  $('model').onchange=()=>{ if($('model').value==='__custom'){ const m=prompt('Model id (as the provider names it, e.g. vendor/model-name):'); if(m){ $('model').insertAdjacentHTML('afterbegin','<option value="'+m.replace(/"/g,'')+'">'+m.replace(/</g,'')+'</option>'); $('model').value=m.replace(/"/g,''); } else $('model').selectedIndex=0; } };
  f.p.addEventListener('keydown',e=>{ if(e.key==='Enter'&&(e.ctrlKey||e.metaKey||!e.shiftKey)){ e.preventDefault(); f.requestSubmit(); } });
  f.onsubmit=e=>{e.preventDefault(); const p=f.p.value.trim().replace(/\\s+/g,'+'); const say=t=>{ let n=$('buildNote'); if(!n){ n=document.createElement('div'); n.id='buildNote'; n.setAttribute('role','alert'); n.style.cssText='margin:.6rem 0 0;padding:.55rem .8rem;border-radius:10px;border:1px solid #c9803a;background:color-mix(in srgb,#c9803a 14%,var(--card));font-weight:600;font-size:.9rem'; f.querySelector('button.primary').parentElement.after(n); } n.textContent=t; n.hidden=!t; }; say('');
    if(!p){ say('Describe the world you want first (a few words are enough), then press Build.'); f.p.focus(); return; }
    const where=f.dataset.where||'cloud';
    if(where==='own'){ const c=ownSave(); const miss=c.provider==='openrouter'&&!c.apiKey?'Sign in with OpenRouter or paste a key first.':c.provider==='custom'&&!/^https?:[/][/]/.test(c.baseURL)?'Type your server’s address first (e.g. http://localhost:8080/v1).':!c.model?'Choose a model first.':''; if(miss){ $('ownBox').open=true; say(miss+($('ownAccess')&&!$('ownAccess').hidden?' '+$('ownAccess').textContent:c.provider==='custom'&&!c.model?' Press Detect in the Local server panel to find your server and its models.':'')); return; } }
    const model=where==='own'?own().get().model:$('model').value;
    try{ localStorage.setItem('tablefolk.worldgen',JSON.stringify({where,model,style:f.style.value,think:f.think.checked,size:f.size.value,improve:f.improve.value,sections:f.sections.value,shape:f.shape.value})); }catch{}
    const q=new URLSearchParams(); for(const k of ['art','brain','llm','view','go']) if(qs.has(k)) q.set(k,qs.get(k));
    q.set('where',where); if(model) q.set('model',model); if(where!=='browser') q.set('mode',f.mode.value);
    q.set('agent',f.agent.checked&&!f.agent.disabled?'1':'0');
    if(f.size.value) q.set('size',f.size.value); else q.delete('size');
    // a world in sections (server/generate.js, app/worldgen-browser.js; in agent mode plan_sections): how many and their shape
    if(f.sections.value&&(where!=='own'||q.get('agent')==='1')){ q.set('sections',f.sections.value); q.set('shape',f.shape.value||'auto'); }
    // review rounds: in the browser only in agent mode (the agent reviews its own world)
    if(f.improve.value&&(where!=='browser'||q.get('agent')==='1')) q.set('improve',f.improve.value);
    if(where==='browser'&&q.get('agent')!=='1'){ if(f.style.value==='one') q.set('oneanswer','1'); if(f.think.checked) q.set('think','1'); }
    else if(where==='own'){ q.set('think',f.think.checked?'1':'0'); }
    location.href='/builder/'+encodeURIComponent(p).replace(/%2B/g,'+')+'?'+q;}; }
const words=${JSON.stringify(words)};
// App options pass through: ?art=1 (no model), ?brain=<model key> (the app's ?model=), ?llm=<endpoint URL>.
const appLink=l=>{const a=new URLSearchParams(); a.set('play','1'); if(qs.has('art')) a.set('art','1'); if(qs.get('brain')) a.set('model',qs.get('brain')); if(qs.get('llm')) a.set('llm',qs.get('llm')); const s=a.toString(); return s? l.replace('/app/#','/app/?'+s+'#') : l;};
const reviseWith=()=>{ let mem={}; try{ mem=JSON.parse(localStorage.getItem('tablefolk.worldgen')||'{}')||{}; }catch{} const w=f?.dataset.where||qs.get('where')||(qs.get('how')==='browser'?'browser':mem.where||'own'), ag=f?(!f.agent.disabled&&f.agent.checked):qs.get('agent')==='1', th=f?!!f.think.checked:(qs.has('think')?qs.get('think')!=='0':mem.think!==false); if(w==='browser') return ag&&window.tfWorldAgent?.session?{where:'agent'}:{}; if(w==='own') return {where:'own',agent:ag,think:th}; return {where:w,model:(f?$('model')?.value:qs.get('model'))||mem.model||''}; };
if(SAVED && window.tfBuilder) window.tfBuilder.show(SAVED,{appLink,revise:reviseWith});
// nothing asked for: the world last edited in this browser comes back (builder.js keeps it)
else if(!words && !qs.get('open') && window.tfBuilder?.restoreLast) window.tfBuilder.restoreLast({appLink,revise:reviseWith});
if(words){
  const q=new URLSearchParams(qs); q.set('prompt',words); q.set('stream','1'); q.delete('view');
  const t0=Date.now();
  // The clock runs on its own: a reasoning model can think for seconds
  // before the first event with text in it.
  const clock=setInterval(()=>{ $('clock').textContent=((Date.now()-t0)/1000).toFixed(1)+'s'; },100);
  // Loading view: the bar never slows down (slowing reads as "this is slow").
  // It creeps at a steady pace (a lap in LAP seconds) and lurches ahead in
  // random fake bumps every fraction of a second (together about 40%/s), plus
  // a jump for every batch of tokens the model streams (thinking or
  // writing); it starts again from zero with a new made-up chore as many
  // times as it takes; when the world is ready it finishes and opens it.
  const LAP=6, PER_CHAR=.05, PER_THOUGHT=.03;
  let ended=false, pos=0, tPrev=performance.now(), seenChars=0, seenThought=0;
  const fakeBump=()=>{ if(ended) return; pos+=3+Math.random()*Math.random()*22; setTimeout(fakeBump,120+Math.random()*480); };
  const CHORES=['Unrolling the map','Laying flagstones','Stacking stones for the walls','Hanging doors on their hinges','Lighting the lanterns',
    'Waking the innkeeper','Counting the gold','Teaching goblins to haggle','Polishing the sorceress’s staff','Hiding a key somewhere',
    'Sweeping the tavern floor','Filling barrels','Writing secret notes','Feeding the ravens','Sharpening swords','Rehearsing villain monologues',
    'Arranging bookshelves','Planting mushrooms','Drawing the dungeon on a napkin','Giving everyone a name'];
  let ci=Math.floor(Math.random()*CHORES.length);
  const nextChore=()=>{ ci=(ci+1+Math.floor(Math.random()*3))%CHORES.length; $('chore').textContent=CHORES[ci]+'…'; };
  if(view==='loading'){
    $('chore').textContent=CHORES[ci]+'…';
    const tick=now=>{ if(ended) return; pos+=Math.min(.1,(now-tPrev)/1000)/LAP*100; tPrev=now;
      if(pos>=100){ pos%=100; nextChore(); }
      $('fill').style.width=pos.toFixed(1)+'%'; requestAnimationFrame(tick); };
    requestAnimationFrame(tick); setTimeout(fakeBump,200); }
  const stageText={waiting:'waiting for the model',thinking:'thinking',writing:'writing',repairing:'fixing problems',problems:'fixing problems'};
  // the same events from the server's stream or from the browser's own run
  const onProgress=d=>{
    if(d?.hist) return;
    if(d?.round && d?.scenario){ if(view==='builder') window.tfBuilder?.previewRound?.(d.scenario, d.step); return; }
    // about 4 characters a token
    const tok=n=>' · ~'+Math.round(n/4).toLocaleString()+' tokens';
    $('stage').textContent=(stageText[d.stage]||d.stage)+'…'+(d.model?' ('+d.model+')':'')+(d.chars?tok(d.chars):d.thought?tok(d.thought)+' of thought':'');
    if(view==='loading' && (d.thought||d.chars)){ $('stage').hidden=false; $('preview').hidden=false; }
    $('preview').classList.toggle('thought',d.stage==='thinking');
    if(d.chars>seenChars){ pos+=(d.chars-seenChars)*PER_CHAR; seenChars=d.chars; }
    if(d.thought>seenThought){ pos+=(d.thought-seenThought)*PER_THOUGHT; seenThought=d.thought; }
    if(d.stage==='repairing' && !d.chars) seenChars=0;
    if(d.label) $('stage').textContent=d.label+(d.chars?tok(d.chars):'');
    if(d.preview) $('preview').textContent=d.preview; if(d.problems) $('problems').textContent=d.problems.join(' · ');};
  const onDone=async d=>{ ended=true; clearInterval(clock); $('spin')?.classList.add('stop'); if($('stopBuild')) $('stopBuild').hidden=true;
    // Size: a generated map's cols and rows (procgen.js takes up to 63)
    const sz={large:[51,39],huge:[63,49]}[f.size?.value||qs.get('size')||''];
    if(sz && d.scenario?.generate){ d.scenario.generate.size=sz; try{ const cs=new CompressionStream('deflate-raw'), w=cs.writable.getWriter(); w.write(new TextEncoder().encode(JSON.stringify(d.scenario))); w.close(); const b=new Uint8Array(await new Response(cs.readable).arrayBuffer()); let t=''; for(let i=0;i<b.length;i+=0x8000) t+=String.fromCharCode(...b.subarray(i,i+0x8000)); d.code=btoa(t).split('+').join('-').split('/').join('_').replace(/=+$/,''); d.link='/app/#s='+d.code; }catch{} }
    $('stage').textContent='done in '+(d.ms/1000).toFixed(1)+'s: '+(d.scenario.title||'scenario')+' (opening…)'; $('clock').textContent='';
    // the loading view just goes there: nothing to click
    if(view==='loading'){ $('fill').style.transition='width .25s linear'; $('fill').style.width='100%'; $('chore').textContent=(d.scenario.title||'Your world')+' is ready'; setTimeout(()=>location.href=appLink(d.link),500); return; }
    // the builder stays: everything generated is below, to change and play
    $('stage').textContent='Built in '+(d.ms/1000).toFixed(1)+'s with '+d.model; $('preview').textContent='';
    window.tfBuilder?.show(d,{appLink,revise:d.agent?(qs.get('where')==='own'?reviseWith:{where:'agent'}):reviseWith,improve:+qs.get('improve')||0});
    if(d.ended) $('stage').textContent+=' · the agent '+d.ended+(d.summary&&/completed/.test(d.summary)?' (code completed the rest)':'');
    if(qs.has('go')) setTimeout(()=>location.href=appLink(d.link),700);};
  const fail=msg=>{ ended=true; clearInterval(clock); $('spin')?.classList.add('fail'); $('stage').textContent=msg; if($('stopBuild')) $('stopBuild').hidden=true;
    if(view==='loading'){ $('chore').textContent=msg; const b=new URLSearchParams(qs); b.set('view','builder'); $('result').innerHTML='<p><a href="?'+b+'">open the world builder</a></p>'; } };
  // a world in sections takes a while: it can be stopped
  let es=null; const nSec=+qs.get('sections')||0, whereRun=qs.get('where')||(qs.get('how')==='browser'?'browser':'cloud'), agentRun=qs.get('agent')==='1'&&['own','browser','cloud','server'].includes(whereRun);
  if(agentRun && $('stopBuild')){ $('stopBuild').hidden=false; $('stopBuild').title='Stop the agent: what it has built is checked and shown if it passes'; $('stopBuild').onclick=()=>{ if(ended) return; window.tfWorldAgent&&window.tfWorldAgent.stop(); $('stopBuild').disabled=true; $('stopBuild').textContent='stopping…'; }; }
  if(nSec>1 && !agentRun && $('stopBuild')){ $('stopBuild').hidden=false; $('stopBuild').onclick=()=>{ if(ended) return; try{ es&&es.close(); }catch{} try{ window.tfWorldgen&&window.tfWorldgen.stop&&window.tfWorldgen.stop(); }catch{} $('stopBuild').hidden=true; fail('stopped'); }; }
  if(qs.get('how')==='browser'||qs.get('where')==='browser'){
    // step by step with the model in this browser (app/worldgen-browser.js)
    try{ if(qs.get('model')) localStorage.setItem('tablefolk_model',qs.get('model')); }catch{}
    const load=src=>new Promise((res,rej)=>{ if(document.querySelector('script[src="'+src+'"]')) return res(); const s=document.createElement('script'); s.src=src; s.onload=res; s.onerror=()=>rej(new Error('could not load '+src)); document.head.appendChild(s); });
    load('/app/procgen.js?v=20261128b').then(()=>load('/app/worldgen-browser.js?v=20261212a')).then(()=>(agentRun?(cb=>window.tfWorldgen.runAgent(words,cb,{sections:nSec,shape:qs.get('shape')||'auto'})):qs.has('oneanswer')?(cb=>window.tfWorldgen.runOne(words,qs.get('mode')||'auto',cb)):(cb=>window.tfWorldgen.run(words,cb,nSec>1?{sections:nSec,shape:qs.get('shape')||'auto'}:undefined)))((ev,d)=>{ if(ev==='progress') onProgress(d); else if(ev==='done') onDone(d); else if(ev==='failed') fail('failed: '+d.error); })).catch(e=>fail('failed: '+e.message));
  } else if(qs.get('where')==='own'){
    // the visitor's own key or server, called from this page (app/worldgen-own.js)
    (window.tfOwnModel?Promise.resolve():new Promise((res,rej)=>{ const s=document.createElement('script'); s.src='/app/worldgen-own.js?v=20261222a'; s.onload=res; s.onerror=()=>rej(new Error('could not load the page script')); document.head.appendChild(s); }))
      .then(()=>window.tfOwnModel.run(words,qs.get('mode')||'auto',(ev,d)=>{ if(ev==='progress') onProgress(d); else if(ev==='done') onDone(d); else if(ev==='failed') fail('failed: '+d.error); },{agent:agentRun,think:qs.get('think')!=='0',sections:nSec,shape:qs.get('shape')||'auto'})).catch(e=>fail('failed: '+e.message));
  } else {
  // the server's own model writes the world as one answer (or a world in sections)
  const runJSON=()=>{
  es=new EventSource('/api/generate?'+q);
  es.addEventListener('progress',e=>onProgress(JSON.parse(e.data)));
  es.addEventListener('done',e=>{es.close(); onDone(JSON.parse(e.data));});
  es.addEventListener('failed',e=>{es.close(); fail('failed: '+JSON.parse(e.data).error);});
  es.onerror=()=>{ if(ended) return; es.close(); fail('connection lost (the server may have stopped)'); };
  };
  // ...or, in agent mode, builds it with the tools: the loop runs here (app/worldgen-agent.js), each
  // step on the server's model (POST /api/worldgen/step); a model whose tools are refused falls back to one answer
  if(agentRun&&window.tfWorldAgent){
    const A=window.tfWorldAgent; let fell=false;
    fetch('/api/worldgen/options').then(r=>r.json()).catch(()=>({})).then(o=>{ const w=(o.where||[]).find(x=>x.id===whereRun), m=(w?.models||[]).find(x=>x.id===qs.get('model'))||w?.models?.[0]||{};
      A.build(words,A.serverBackend({where:whereRun,model:qs.get('model')||m.id||''},{context:m.context}),(ev,d)=>{
        if(ev==='failed'&&!fell&&(d.noTools||A.toolsRefused(d.error))&&(A.session?.steps||0)<=1){ fell=true; A.reset(); onProgress({stage:'waiting',label:'this model takes no tools here: writing the world as one answer instead'}); return runJSON(); }
        if(ev==='progress') onProgress(d); else if(ev==='done') onDone(d); else if(ev==='failed') fail('failed: '+d.error); },{sections:nSec,shape:qs.get('shape')||'auto'}); });
  } else runJSON();
  }
}
</script></body></html>`;
  return page;
}
