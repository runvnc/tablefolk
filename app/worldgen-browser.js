/* worldgen-browser.js -- the world builder's "step by step, in this browser"
 * run: the scenario is written by a model in this browser (Gemma 4 E4B or
 * E2B on LiteRT-LM, or Bonsai 2 27B: the builder's menu picks) in small steps, each checked and put together by code,
 * instead of one big JSON answer from the server's model.
 *
 *   1. plan        plain text: title, kind (dungeon, village, outdoor), the
 *                  places, the pressure (wolves, raids, rats, hunger, a
 *                  deadline), the characters each with a job, the treasure,
 *                  the goal. A request that is not a talk scene (TALK_ONLY)
 *                  becomes a living world: pressure() turns the PRESSURE line
 *                  into threats, low stores and a checkable goal in code, and
 *                  the server's checks (server/worldgen-living.js) add jobs,
 *                  homes, workplaces, stations, beds and food it left out
 *   2. map         a little JSON: title, intro, light, how many rooms, what
 *                  lies where. Code builds the map (procgen.js, or layout
 *                  lines outdoors).
 *   3. review      the model sees the map that was built (its rooms and what
 *                  is in them, and the map as text) and may add things or
 *                  change the room count
 *   4. characters  JSON for the people and monsters, placed in the rooms built
 *   5. fixes       the server checks the whole scenario (POST /api/finish, the
 *                  same checks as a generated one); problems go back to the
 *                  model, at most twice
 *
 *   window.tfWorldgen.run(prompt, emit)   emit(event, data) like the server's
 *       stream: 'progress' {stage, label, chars, preview}, then 'done'
 *       {scenario, code, link, ms, model} or 'failed' {error}
 *   window.tfWorldgen.run(prompt, emit, { sections: 3, shape: 'levels' })
 *       a world in sections (runSections): one plan (plain lines: the world,
 *       then a SECTION line each), then per section only the characters (the
 *       map is procgen's, from the section's kind), each checked by the
 *       server (POST /api/finish); put together and checked by
 *       app/worldgen-plan.js (links, reachability, the goal). stop() ends it
 *       between steps.
 */
(function () {
  const LOADER = '/libs/brain/engines/litert.js';
  const PEOPLE = 'woodsman huntress peasant peasant_woman adventurer adventurer_woman hooded king farmer villager witch wizard swordswoman sorceress swordsman wanderer villager_woman dwarf elf priest guard merchant'.split(' ');
  const MONSTERS = 'skeleton skeleton_warrior skeleton_farmer zombie goblin kobold orc troll rat spider wolf bat ghost slime demon giant dragon wyrmling imp mushroom_warrior bunny snake wasp frog minotaur lizardman werewolf mummy ogre gnoll lich vampire bear bandit cultist gargoyle dark_knight red_dragon'.split(' ');
  const ANIMALS = 'cow bull horse white_horse donkey deer stag fox dog husky alpaca pig sheep'.split(' ');
  const MINDLESS = new Set('skeleton skeleton_warrior skeleton_farmer zombie rat spider wolf bat ghost slime demon giant dragon wyrmling imp mushroom_warrior bunny snake wasp frog minotaur lizardman werewolf mummy bear gnoll gargoyle dark_knight'.split(' '));
  const DUNGEON = 'entrance throne lair treasure library shrine barracks storage kitchen prison crypt alchemy'.split(' ');
  const VILLAGE = 'square tavern smithy shop temple alchemist guardhouse library stable house pond garden'.split(' ');
  // procgen.js forest, farm and cave (2026-11-13)
  const FOREST = 'clearing camp ruins grove shrine pond hut cave meadow'.split(' ');
  const FARM = 'yard farmhouse barn pasture field orchard coop'.split(' ');
  const CAVE = 'entrance lair crystals grotto pool treasure bones camp mine chamber'.split(' ');
  const GENERATED = { dungeon: DUNGEON, village: VILLAGE, forest: FOREST, farm: FARM, cave: CAVE };
  const placesOf = kind => kind === 'room' ? ['room'] : GENERATED[kind] || DUNGEON;
  // a single room's furniture, beside the story's things (roomMap places them all)
  const ROOM_THINGS = 'table bench stool chair bed nightstand desk armchair sofa coffee_table workbench anvil cauldron plant floor_lamp bucket'.split(' ');
  const THINGS = 'chest coin_pile note potion scroll key chalice rope torch barrel crate candles candelabra cage chains statue bookcase lectern cabinet well market_stand cart tent logs campfire banner sword shield crown book coin_pouch gold_bars crystals bear_trap hunting_bow dagger necklace skull hay sacks picture'.split(' ');
  const OUTDOOR_THINGS = 'campfire tree boulder tent cart logs crate barrel chest well fence signpost flowers lantern bench table mushroom coin_pile note'.split(' ');
  const ENEMY = /\b(villain|necromancer|evil|cultist|cult leader|bandit|brigand|captor|kidnapp\w*|warlord|tyrant|dark lord|lich|enemy|boss|raider|marauder|assassin|monster|warlock)\b/i;
  const HOSTILE_INTENT = /\b(attacks? (anyone|intruders|strangers|the player|on sight)|kills? (anyone|intruders|strangers|the player)|despises (the living|intruders|strangers)|wants (the player|intruders|them) dead)\b/i;
  const COMMANDS = 'say whisper walk face emote give sell inventory look carry drop attack wield'.split(' ');
  // living worlds (server/worldgen-living.js does the rest): the built-in jobs, and the requests that stay talk scenes
  const JOBS = 'farmer baker innkeeper cook smith woodcutter miner hunter fisher herder merchant guard healer ratcatcher scholar child labourer idler'.split(' ');
  const TALK_ONLY = /\b(interview|trial|court ?room|hearing|conversation|dialogue|chat|talk(?:ing)?[ -]only|just talk|negotiat\w*|interrogat\w*|audition|first date|a date\b|debate|confession|tea party|dinner party|no combat|no fighting|without (?:combat|fighting)|therapy|tavern (?:chat|talk|conversation))\b/i;

  // ---- the model ----
  // Gemma 4 E2B/E4B on LiteRT-LM, or Bonsai 2 27B on its WebGPU kernels
  // (libs/brain/engines/bonsai2.js; a 10 GB+ card): the one the builder's menu chose
  // (stored as 'tablefolk_model'), downloaded now if this browser has not got
  // it yet (the menu says how big; it is kept for the game too).
  const BONSAI2 = '/libs/brain/engines/bonsai2.js';
  const WLLAMA_FAST = /^(inkling2-mini-wllama|inkling2-mini-small-wllama|sensenova-loop-9b-wllama)$/;
  let L = null, modelKey = '';
  async function model(emit, { context } = {}) {
    if (L) return L;
    emit('progress', { stage: 'loading', label: 'loading the model in this browser…' });
    let key = 'gemma4-e4b-litert';
    try { const k = localStorage.getItem('tablefolk_model'); if (/litert$/.test(k || '') || /^bonsai2-(27b|27b-v2|9b)$/.test(k || '') || WLLAMA_FAST.test(k || '')) key = k; } catch {}
    const status = p => emit('progress', { stage: 'loading', label: typeof p === 'string' ? p : p?.text || 'loading…' });
    if (/^bonsai2-/.test(key)) {
      if (!navigator.gpu) throw new Error('Bonsai 2 needs WebGPU (Chrome or Edge on a recent graphics card)');
      const b = await import(BONSAI2), size = { 'bonsai2-9b': '9B' }[key] || '27B';
      // the builder's window: as large as the card holds beside the model (no game is drawn
      // on this page; 0.8 GB kept free), up to 32768, never less than the caller asked for
      let ctx = context || 0;
      try { const dev = await import('/libs/device/index.js'), hw = await dev.detectHardware(); ctx = Math.max(ctx, b.contextFor((dev.usableGB(hw) || 0) - (size === '9B' ? 3.4 : 9.4) - .8, size, { max: 32768 })); } catch {}
      const engine = await b.loadBonsai2(status, { size, ...(ctx ? { context: ctx } : {}) });
      L = { generate: (messages, opts, onToken) => b.generateBonsai2(engine, '', { messages, maxTokens: opts.maxTokens || 2048, temperature: opts.temperature, enableThinking: !!opts.enableThinking, onToken }), clear: () => {}, sees: !!engine.sees, context: engine.context || ctx || 8192, engine, bonsai: b, unload: () => engine.unload?.() };
    } else if (WLLAMA_FAST.test(key)) {
      // Inkling 2 Mini, SenseNova-Loop-9B on the fast llama.cpp build (agent mode only):
      // a 32k window (their caches are small: 112 MB at 8k for SenseNova)
      if (!navigator.gpu) throw new Error('this model needs WebGPU (Chrome or Edge on a recent graphics card)');
      const w = await import('/libs/brain/engines/wllama.js'), run = await import('/libs/brain/engines/wllama-runner.js');
      const ctx = Math.max(context || 0, 32768);
      const eng = run.createWllama3Engine(await w.loadModel(key, status, { ctx }));
      const gen = (opts, onToken) => run.generate(eng, '', { maxTokens: opts.maxTokens || 2048, temperature: opts.temperature, onToken: onToken ? t => onToken(t) : null, ...opts });
      L = { generate: (messages, opts, onToken) => gen({ ...opts, messages }, onToken), raw: (prompt, opts, onToken) => gen({ ...opts, rawPrompt: prompt, messages: [{ role: 'user', content: '' }] }, onToken), clear: () => {}, context: ctx, unload: () => w.unloadModel() };
    } else {
      const mod = await import(LOADER);
      const has = await mod.hasModelCached?.(key).catch(() => null);
      if (has === false) status(`downloading ${key.replace(/-litert$/, '')} (once; kept for the game too)…`);
      await mod.loadModel(key, status);
      // shared (litert.js isShared): the game's tab uses this same engine, no second copy. Not shared
      // (the first download, or no SharedWorker): this tab holds its own, which release() frees
      L = { generate: (messages, opts, onToken) => mod.litertClient.generate(messages, opts, onToken), clear: id => mod.litertClient.clearConversations(id).catch(() => {}), shared: !!mod.isShared?.(), unload: () => mod.unloadModel() };
    }
    modelKey = key;
    return L;
  }
  // ?think=1 (the builder's "think first" box): the model reasons before each
  // answer; slower, better plans. Off by default.
  const THINK = (() => { try { return new URLSearchParams(location.search).has('think') || !!window.TF_WORLDGEN_THINK; } catch { return false; } })();
  let n = 0; const log = [];
  async function ask(emit, stage, label, system, user) {
    const agentId = 'worldgen-' + stage + '-' + (++n) + '-' + Date.now();
    emit('progress', { stage, label, chars: 0 });
    let last = 0;
    const text = await L.generate([{ role: 'system', content: system }, { role: 'user', content: user }], { agentId, temperature: stage === 'plan' ? .85 : .5, ...(THINK ? { enableThinking: true, maxTokens: 6144 } : {}) }, t => {
      if (t.length - last > 24) { last = t.length; emit('progress', { stage, label, chars: t.length, preview: t.slice(-220) }); }
    });
    L.clear(agentId);
    log.push({ stage, text });   // window.tfWorldgen.log: every answer, for tests
    emit('progress', { stage, label, chars: text.length, preview: text.slice(-220) });
    return text;
  }

  // ---- JSON from a small model: the first {...}, forgiving trailing commas and comments ----
  function json(text) {
    const t = String(text).replace(/```(json)?/g, ''), start = t.indexOf('{'); if (start < 0) throw new Error('no JSON object');
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let i = start; i < t.length; i++) {
      const ch = t[i];
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) { end = i; break; }
    }
    let s = t.slice(start, end < 0 ? undefined : end + 1);
    if (end < 0) s += '}'.repeat(Math.max(1, depth));   // cut off: close it
    s = s.replace(/\/\/[^\n"]*$/gm, '').replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(s);
  }
  const words = s => String(s || '').toLowerCase();
  const pickFrom = (list, s) => list.find(w => new RegExp('\\b' + w.replace('_', '[ _]') + '\\b').test(words(s)));
  const id = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20) || 'someone';

  // ---- 1. plan ----
  function parsePlan(text, prompt) {
    const line = k => (text.match(new RegExp('^\\s*\\**' + k + '\\**\\s*:\\s*(.+)$', 'im')) || [])[1]?.trim() || '';
    const kindText = line('KIND') + ' ' + prompt;
    // the KIND line first, then the request
    // one room (2026-12-05): asked for in so many words ("a single room", "one-room", "just one room"),
    // or the plan's KIND line says room. Procgen makes 3 rooms at least: this one is drawn by code (roomMap)
    const kindOf = t => /\b(single|one|1|just a|only one|just one)[- ]room\b|\broom only\b|^\s*room\b/i.test(t) ? 'room' : /\b(cave|caves|cavern|grotto|mine|mines)\b/i.test(t) ? 'cave' : /\b(farm|farmstead|ranch|pasture|barn|orchard|homestead)\b/i.test(t) ? 'farm'
      : /\b(forest|woods?|woodland|grove|glade|wilds?|wilderness|camp|clearing|thicket)\b/i.test(t) ? 'forest' : /\b(dungeon|crypt|castle|tomb|keep|lair|catacombs?|tower|ruin(ed|s)? fortress)\b/i.test(t) ? 'dungeon'
      : /\b(village|town|hamlet|market|city)\b/i.test(t) ? 'village' : /\b(outdoor|field|road|beach|coast|desert)\b/i.test(t) ? 'outdoor' : '';
    const talk = TALK_ONLY.test(prompt);
    // the plan's KIND line may choose one room itself ("room", "a single room", "Room: the study")
    let kind = (/^\W*(a |one |single |a single |just one )?room\b/i.test(line('KIND')) ? 'room' : kindOf(line('KIND'))) || kindOf(prompt) || 'dungeon';
    // a living world needs several places: a loose outdoor scene becomes a forest
    if (kind === 'outdoor' && !talk) kind = 'forest';
    if (kind === 'room' && /\b(single|one|1|just a|only one|just one)[- ]room\b|\broom only\b/i.test(prompt)) kind = 'room';
    const placeList = placesOf(kind);
    const places = [...new Set(line('PLACES').split(/[,;]/).map(p => pickFrom(placeList, p)).filter(Boolean))];
    const chars = [];
    const block = text.split(/^\s*\**CHARACTERS\**\s*:/im)[1] || '';
    for (const l of block.split('\n')) {
      if (/^\s*\**[A-Z]+\**\s*:/.test(l) && chars.length) break;
      const parts = l.replace(/^\s*[-*\d.)]+\s*/, '').split('|').map(s => s.trim());
      if (parts.length < 3 || !parts[0]) continue;
      const body = pickFrom(PEOPLE.concat(MONSTERS, ANIMALS), parts[1]) || (/goblin/i.test(l) ? 'goblin' : /skelet/i.test(l) ? 'skeleton' : 'villager');
      // name | body | job | role | want | opinion or secret (older plans: no job column)
      const job = pickFrom(JOBS, parts[2]); if (job || /^(none|-|monster|animal)$/i.test(parts[2] || '')) parts.splice(2, 1);
      chars.push({ name: parts[0].replace(/\*+/g, ''), body, job: job || '', role: parts[2] || '', want: parts[3] || '', know: parts[4] || '' });
    }
    return { title: line('TITLE').replace(/\*+/g, '') || prompt, kind, talk: talk || kind === 'room', mood: line('MOOD'), places, chars: chars.slice(0, 6), treasure: line('TREASURE'), goal: line('GOAL'), pressure: line('PRESSURE'), text };
  }

  // ---- 2./3. the map ----
  function buildMap(plan, m) {
    const scn = {
      v: 1, title: String(m.title || plan.title).slice(0, 60), subtitle: String(m.subtitle || '').slice(0, 120), intro: String(m.intro || '').slice(0, 400),
      seed: 1 + Math.floor(Math.random() * 9999), lighting: /bright|day/i.test(m.lighting || plan.mood) ? 'bright' : 'night', walls: 'stone', wallHeight: 2,
      player: { name: 'Traveller', gold: 10, items: [] }, allowed: ['say', 'walk', 'face', 'emote'], agents: [], goal: null,
    };
    const things = plan.kind === 'outdoor' ? OUTDOOR_THINGS : plan.kind === 'room' ? THINGS.concat(ROOM_THINGS) : THINGS;
    const places = placesOf(plan.kind);
    // models like to write the rooms out: [{name, objects: [...]}]
    for (const k of ['rooms', 'buildings']) if (Array.isArray(m[k])) {
      const rooms = m[k];
      m.objects = [...(m.objects || []), ...rooms.flatMap(r => (Array.isArray(r?.objects) ? r.objects : []).map(o => ({ ...o, in: o.in || r.name || r.id })))];
      plan.places = [...new Set([...plan.places, ...rooms.map(r => pickFrom(places, r?.name || r?.id || r)).filter(Boolean)])];
      m[k] = rooms.length;
    }
    const seen = new Set();
    const objects = (Array.isArray(m.objects) ? m.objects : []).filter(o => o && things.includes(o.type) && !seen.has(o.type + '|' + o.in + '|' + (o.text || '')) && seen.add(o.type + '|' + o.in + '|' + (o.text || ''))).slice(0, 16).map(o => {
      const out = { type: o.type };
      if (plan.kind !== 'outdoor') out.in = pickFrom(places, o.in) || plan.places[0] || places[1];
      if (o.gold != null && /chest|coin/.test(o.type)) out.gold = Math.max(0, Math.min(500, Math.round(+o.gold) || 0));
      if (Array.isArray(o.items) && o.type === 'chest') out.items = o.items.map(String).slice(0, 4);
      if (o.type === 'note' && o.text) out.text = String(o.text).slice(0, 200);
      // a picture (a sign, a painting, a tapestry): the builder paints its prompt
      if (o.type === 'picture') { out.style = ['sign', 'painting', 'tapestry'].includes(o.style) ? o.style : 'painting'; if (o.title) out.title = String(o.title).slice(0, 40); out.prompt = String(o.prompt || o.text || o.title || 'an old portrait').slice(0, 160); }
      return out;
    });
    if (plan.kind === 'room') return roomMap(scn, plan, objects);
    if (plan.kind === 'outdoor') {
      scn.floor = /sand|beach|desert/i.test(plan.text) ? 'sand' : 'grass'; scn.size = [21, 21];
      scn.map = (Array.isArray(m.map) ? m.map : []).map(String).filter(l => /^(place|paint|\w+ path)\b/.test(l.trim())).slice(0, 30);
      for (const o of objects) scn.map.push(`place ${o.type} at random`);
      if (!scn.map.some(l => /player/.test(l))) scn.map.push('place player at south');
      scn.objectsOutdoor = objects.filter(o => o.gold != null || o.items || o.text);
      return { scn, places: [] };
    }
    const n = Math.max(3, Math.min(plan.kind === 'village' ? 12 : 12, Math.round(+(m.rooms ?? m.buildings) || plan.places.length + 2)));
    scn.generate = plan.kind === 'village' ? { kind: 'village', buildings: n, places: plan.places } : { kind: plan.kind, rooms: n, places: plan.places };
    if (plan.kind === 'forest' && /spooky|haunted|cursed|dark|dead/i.test(plan.text)) scn.generate.style = 'spooky';
    if (plan.kind === 'cave' && /\bmine|miners?\b/i.test(plan.text)) scn.generate.style = 'mine';
    if (plan.kind === 'dungeon') { const t = plan.text + ' ' + plan.title; if (/\b(castle|keep|fortress|palace|citadel)\b/i.test(t)) scn.generate.style = 'castle'; else if (/\b(crypt|tomb|catacombs?|mausoleum|barrow)\b/i.test(t)) scn.generate.style = 'crypt'; }
    scn.dark = (plan.kind === 'dungeon' && scn.generate.style !== 'castle') || plan.kind === 'cave' ? m.dark !== false : false;
    if (plan.kind === 'forest' || plan.kind === 'farm') scn.lighting = /night/i.test(m.lighting || '') ? 'night' : 'bright';
    scn.objects = objects;
    let built = globalThis.TablefolkProcgen.applyToScenario(JSON.parse(JSON.stringify(scn)));
    // a thing put in a place that was not built goes to a like one that was
    const ids = built.places.map(p => p.id.replace(/\s+\d+$/, ''));
    if (scn.objects.some(o => !ids.includes(o.in))) {
      const alt = { garden: 'square', pond: 'square', square: 'house', crypt: 'shrine', treasure: 'lair', throne: 'lair' };
      for (const o of scn.objects) if (!ids.includes(o.in)) o.in = ids.includes(alt[o.in]) ? alt[o.in] : ids.find(i => i !== 'entrance' && i !== 'square') || ids[0];
      scn.generate.places = scn.generate.places.filter(p => ids.includes(p));
      built = globalThis.TablefolkProcgen.applyToScenario(JSON.parse(JSON.stringify(scn)));
    }
    return { scn, places: built.places, grid: built.scenario.grid, objects: built.scenario.objects };
  }
  // One room, drawn by code: a ring of wall with a door in the south wall, the player just inside it,
  // the things against the walls first (then the floor), and the characters' squares kept free in the
  // middle (placeInRoom gives them out after the characters are written). North is up (-z).
  function roomMap(scn, plan, objects) {
    const furnished = objects.length < 4 ? objects.concat(['table', 'bench', 'barrel', 'chest'].filter(t => !objects.some(o => o.type === t)).slice(0, 4 - objects.length).map(type => ({ type }))) : objects;
    const W = furnished.length > 9 ? 13 : 11, H = furnished.length > 9 ? 11 : 9, hx = (W - 1) / 2, hz = (H - 1) / 2;
    let seed = scn.seed; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const grid = []; for (let r = 0; r < H; r++) grid.push([...Array(W)].map((_, c) => r === 0 || c === 0 || r === H - 1 || c === W - 1 ? '#' : '.').join(''));
    grid[H - 1] = grid[H - 1].slice(0, hx) + '+' + grid[H - 1].slice(hx + 1);
    const inside = []; for (let z = -hz + 1; z <= hz - 1; z++) for (let x = -hx + 1; x <= hx - 1; x++) inside.push([x, z]);
    const key = ([x, z]) => x + ',' + z, used = new Set();
    // the door's way in stays clear, and the player stands on it
    for (let z = hz - 2; z <= hz - 1; z++) for (const x of [-1, 0, 1]) used.add(key([x, z]));
    // the characters: up to 6 squares around the middle, a step apart
    const agentCells = shuffle(inside.filter(([x, z]) => Math.abs(x) <= 2 && Math.abs(z) <= 1 && (x + z) % 2 === 0));
    agentCells.forEach(c => used.add(key(c)));
    const edge = shuffle(inside.filter(([x, z]) => Math.abs(x) === hx - 1 || Math.abs(z) === hz - 1)), floor = shuffle(inside.filter(c => !edge.includes(c)));
    scn.objects = [];
    for (const o of furnished) {
      const at = [...edge, ...floor].find(c => !used.has(key(c))); if (!at) break;
      used.add(key(at)); scn.objects.push({ ...o, x: at[0], z: at[1] });
      delete scn.objects[scn.objects.length - 1].in;
    }
    Object.assign(scn, { grid, size: [W, H], floor: 'wood', walls: 'stone', wallHeight: 2, dark: false });
    scn.player.at = [0, hz - 1];
    return { scn, places: [{ id: 'room', x0: -hx + 1, x1: hx - 1, z0: -hz + 1, z1: hz - 1 }], objects: scn.objects, grid, agentCells };
  }
  // after buildAgents: each character on one of the room's middle squares
  function placeInRoom(scn, built) {
    if (!built.agentCells) return;
    scn.agents.forEach((a, i) => { delete a.in; delete a.near; const c = built.agentCells[i]; if (c) a.at = [c[0], c[1]]; });
  }
  function describeMap(built) {
    const lines = built.places.map(p => {
      const inside = (built.objects || []).filter(o => o.x >= p.x0 && o.x <= p.x1 && o.z >= p.z0 && o.z <= p.z1 && !['wall', 'door', 'light', 'torch'].includes(o.type));
      const count = inside.reduce((m, o) => (m[o.type] = (m[o.type] || 0) + 1, m), {});
      return `- ${p.id}: ${Object.entries(count).map(([t, k]) => k > 1 ? `${k} ${t}s` : t).join(', ') || 'empty'}`;
    });
    const grid = (built.grid || []).length <= 41 ? '\nThe map from above (# walls, + doors, . floor):\n' + built.grid.join('\n') : '';
    return lines.join('\n') + grid;
  }

  // ---- 4. characters ----
  function buildAgents(plan, out, built, scn) {
    const list = (Array.isArray(out.agents) ? out.agents : []).slice(0, 6), ids = new Set();
    const placeIds = built.places.map(p => p.id);
    const agents = list.map((a, i) => {
      let aid = id(a.id || a.name || plan.chars[i]?.name || 'npc' + i); while (ids.has(aid)) aid += '2'; ids.add(aid);
      const BODIES = PEOPLE.concat(MONSTERS, ANIMALS);
      const model = BODIES.includes(a.model) ? a.model : pickFrom(BODIES, a.model) || plan.chars[i]?.body || 'villager';
      const ag = { id: aid, model };
      // a monster body given a real part (a ghost who guards and talks) talks
      const talks = MINDLESS.has(model) && a.hostile !== true && String(a.personality || '').length > 80 && (!a.allowed || a.allowed.includes('say'));
      // the story's enemies fight (and, with a personality, still talk)
      // (a monster body allowed to attack is an enemy with a mind)
      // (words about others in a personality mislead: "an escapee from the bandits"; intent doesn't)
      const villain = a.hostile !== false && (ENEMY.test([a.style, a.id, plan.chars[i]?.role].join(' ')) || HOSTILE_INTENT.test(String(a.personality || ''))
        || (MINDLESS.has(model) || ['goblin', 'kobold', 'orc', 'troll'].includes(model)) && (a.allowed || []).includes('attack'));
      const hostile = villain || (!talks && (a.hostile === true || (a.hostile == null && MINDLESS.has(model))));
      if (villain) ag.hostile = true; else if (talks) ag.hostile = false; else if (a.hostile === true || a.hostile === false) ag.hostile = a.hostile;
      if (a.hp) ag.hp = Math.max(1, Math.min(30, Math.round(+a.hp) || 10));
      ag.style = String(a.style || plan.chars[i]?.role || model).slice(0, 60);
      ag.personality = String(a.personality || '').slice(0, 900) || (hostile ? `A hostile ${model.replace(/_/g, ' ')}.` : `${aid}, ${ag.style}. ${plan.chars[i]?.want || ''} ${plan.chars[i]?.know || ''}`.trim());
      const allowed = (Array.isArray(a.allowed) ? a.allowed : []).map(String).filter(c => COMMANDS.includes(c));
      if (!hostile) ag.allowed = [...new Set(['say', 'walk', 'emote', ...allowed])];
      const inv = a.inventory || {}, items = (Array.isArray(inv.items) ? inv.items : Array.isArray(a.items) ? a.items : []).map(String).slice(0, 5);
      if (items.length || inv.gold) ag.inventory = { gold: Math.max(0, Math.round(+inv.gold || 0)), items };
      if (a.wield) ag.wield = String(a.wield);
      // a living world's work (server/worldgen-living.js fills what is missing)
      if (!hostile && !ANIMALS.includes(model)) {
        const job = pickFrom(JOBS, a.job) || plan.chars.find(c => id(c.name) === aid)?.job || plan.chars[i]?.job;
        if (job) ag.job = job;
        for (const k of ['home', 'workplace']) if (a[k] && scn.generate) { const p = pickFrom(placeIds.map(x => x.replace(/\s+\d+$/, '')), a[k]); if (p) ag[k] = placeIds.includes(String(a[k]).toLowerCase()) ? String(a[k]).toLowerCase() : p; }
        if (['short', 'normal', 'long'].includes(a.temper)) ag.temper = a.temper;
      }
      if (scn.generate) { const p = pickFrom(placeIds.map(x => x.replace(/\s+\d+$/, '')), a.in); if (p) ag.in = p; }
      else ag.near = OUTDOOR_THINGS.includes(a.near) ? a.near : 'campfire';
      return ag;
    });
    scn.agents = agents.filter(a => !scn.map || true).map(a => { const { near, ...rest } = a; return rest; });
    if (scn.map) for (const a of agents) scn.map.push(`place ${a.id} near ${a.near || 'player'}`);
    if (scn.map && scn.objectsOutdoor) { delete scn.objectsOutdoor; }
    // a goal the game can check, or none
    const g = out.goal || (out.agents || []).map(a => a?.goal).find(x => x?.player_has || x?.agent_defeated), holder = item => agents.find(a => a.inventory?.items?.some(i => i.toLowerCase() === String(item).toLowerCase()));
    // small models copy the prompt's example goal ("silver key"): when the plan
    // never mentions one, the goal is the story's own thing (named in its
    // TREASURE or GOAL line) that someone carries or a chest holds
    if (g?.player_has && /^silver key$/i.test(String(g.player_has).trim()) && !/silver key/i.test(plan.text)) {
      const t = (plan.treasure + ' ' + plan.goal).toLowerCase();
      const names = [...agents.flatMap(a => a.inventory?.items || []), ...(scn.objects || []).flatMap(o => o.items || [])].map(i => String(i?.name || i));
      const own = names.find(n => n && !/silver key/i.test(n) && t.includes(n.toLowerCase().split(' ').pop()));
      if (own) { g.player_has = own; g.text = plan.goal && plan.goal.length < 140 ? plan.goal : `Find the ${own}.`; }
    }
    // a thing picked up from the floor goes by its kind ("key"), so "silver key" is the key
    const PICK = { key: 'key', chalice: 'gold chalice', potion: 'healing potion', scroll: 'scroll', rope: 'rope', torch: 'torch' };
    if (g?.player_has && !holder(g.player_has)) {
      const pick = (scn.objects || []).find(o => PICK[o.type] && new RegExp('\\b' + o.type + '\\b', 'i').test(g.player_has));
      if (pick) g.player_has = PICK[pick.type];
    }
    if (g?.player_has && holder(g.player_has)) {
      const h = holder(g.player_has); h.allowed = [...new Set([...(h.allowed || []), 'give'])];
      scn.goal = { text: String(g.text || `Get the ${g.player_has}.`).slice(0, 160), win: { player_has: String(g.player_has) } };
    } else if (g?.agent_defeated && agents.some(a => a.id === id(g.agent_defeated))) {
      scn.goal = { text: String(g.text || `Defeat ${id(g.agent_defeated)}.`).slice(0, 160), win: { agent_defeated: id(g.agent_defeated) }, lose: { player_defeated: true } };
    } else if (g?.player_has && (scn.objects || []).some(o => o.items?.some(i => i.toLowerCase() === String(g.player_has).toLowerCase()) || PICK[o.type] === g.player_has)) {
      scn.goal = { text: String(g.text || `Find the ${g.player_has}.`).slice(0, 160), win: { player_has: String(g.player_has) } };
    }
    if (scn.goal?.win?.player_has && !agents.some(a => a.allowed?.includes('give') || a.allowed?.includes('sell'))) {
      // the chest has it: the game's check wants someone able to hand things over
      const p = agents.find(a => !MINDLESS.has(a.model)); if (p) p.allowed = [...new Set([...(p.allowed || []), 'give'])]; else scn.goal = null;
    }
    return scn;
  }

  // The plan's PRESSURE line made real, in code (no extra model call): threats on
  // the clock, low stores, and a goal the game can check when the model gave
  // none tied to it. The server's checks (worldgen-living.js) add the rest.
  const THREAT_WORDS = [[/\bwol(f|ves)\b/i, { kind: 'raid', who: 'wolf' }], [/\bgoblins?\b/i, { kind: 'raid', who: 'goblin', name: 'goblin' }], [/\b(orcs?)\b/i, { kind: 'raid', who: 'orc' }],
    [/\b(skeletons?|undead|dead rise)\b/i, { kind: 'raid', who: 'skeleton' }], [/\bspiders?\b/i, { kind: 'raid', who: 'spider' }], [/\b(bandits?|brigands?|raiders?|thieves)\b/i, { kind: 'bandits' }],
    [/\brats?\b/i, { kind: 'rats' }], [/\b(bears?)\b/i, { kind: 'raid', who: 'bear', count: 1 }], [/\b(ghosts?|spirits?)\b/i, { kind: 'raid', who: 'ghost' }]];
  // "autonomy" only when the request asks how much the characters decide (else Auto: the player's brain decides)
  function autonomyAsked(p) {
    const t = String(p || '');
    const named = t.match(/\bautonomy\b[\s:=("']*(rails|assisted|guided|free)\b/i) || t.match(/\b(rails|assisted|guided|free)\b[\s-]*autonomy\b/i);
    if (named) return named[1].toLowerCase();
    if (/\bon rails\b/i.test(t)) return 'rails';
    if (/\b(decide|act|choose)\w* (everything |all )?(for|on) their own\b|\bdecide\w* (everything )?for themselves\b|\bfully autonomous\b/i.test(t)) return 'free';
    return null;
  }
  const WAIT_ASKED = /\b(wait (until|till|for) (i|you|the player)|interact[- ]only|(don'?t|do not|never) (move|act|do anything) until|only (act|move) when (i|you|the player))/i;
  function pressure(plan, scn) {
    if (plan.talk) { scn.talk = true; return; }
    scn.time = '07:00'; scn.dayMinutes = 12;   // "live" is the server's (worldgen-living.js: "wait" unless asked for)
    const t = plan.pressure + ' ' + plan.goal;
    const hit = THREAT_WORDS.find(([re]) => re.test(t));
    if (hit && !scn.agents.some(a => a.model === hit[1].who && a.hostile !== false && hit[1].count === 1)) {
      const day = /\b(by day|daylight|road|caravan|market)\b/i.test(t) || hit[1].kind === 'bandits';
      scn.threats = [{ count: 2, when: day ? 'day' : 'night', every: 1, ...hit[1] }];
    }
    const scarce = /\b(food|grain|wheat|harvest|stores?|granary|hunger|starv\w*|famine|winter|supplies|run(s|ning)? (out|short|low))\b/i.test(t);
    if (scarce) {
      // low stores: the granary chest holds little
      const where = (scn.generate?.places || [])[0] || null;
      scn.objects = [...(scn.objects || []), { type: 'chest', ...(where ? { in: where } : {}), items: [{ name: /\bmeat|hunt/i.test(t) ? 'meat' : 'wheat', qty: 2 }] }];
    }
    const g = scn.goal?.win ? JSON.stringify(scn.goal) : '';
    if (!/survived_days|stock_at_least|threat_defeated|agent_defeated|player_has/.test(g)) {
      const n = Math.max(1, scn.agents.filter(a => !a.hostile && !MINDLESS.has(a.model) && !ANIMALS.includes(a.model)).length - 1);
      if (scn.threats?.length && /\b(drive|stop|kill|hunt|defeat|end|destroy)\b/i.test(plan.goal)) scn.goal = { text: plan.goal.slice(0, 160) || 'Stop the raids.', win: { threat_defeated: [scn.threats[0].who || scn.threats[0].kind, 2] }, lose: { not: { agents_alive: n } } };
      else if (scarce && /\b(fill|restock|gather|bring|harvest|store)\b/i.test(plan.goal)) scn.goal = { text: plan.goal.slice(0, 160), win: { stock_at_least: [/\bmeat/i.test(t) ? 'meat' : 'wheat', 8] }, lose: { not: { agents_alive: n } } };
      else if (!scn.goal) scn.goal = { text: plan.goal && plan.goal.length < 160 ? plan.goal : 'See them through two nights.', win: { survived_days: 2 }, lose: { not: { agents_alive: n } } };
    }
  }

  // A key in the story opens something: lock a room it is not in (locks.js).
  function autoLock(scn, built) {
    if (!scn.generate) return;
    const ids = built.places.map(p => p.id.replace(/\s+\d+$/, ''));
    const keys = [
      ...(scn.objects || []).filter(o => o.type === 'key').map(o => ({ name: 'key', in: o.in })),
      ...(scn.objects || []).flatMap(o => (o.items || []).filter(i => /\bkey\b/i.test(i)).map(i => ({ name: i, in: o.in }))),
      ...(scn.agents || []).flatMap(a => (a.inventory?.items || []).filter(i => /\bkey\b/i.test(i)).map(i => ({ name: i, in: a.in, holder: a }))),
    ];
    const k = keys[0]; if (!k) return;
    const room = ['treasure', 'prison', 'throne', 'crypt', 'library', 'shrine', 'storage', 'smithy', 'shop', 'temple'].find(r => ids.includes(r) && r !== k.in);
    if (!room) return;
    scn.locked = [{ in: room, key: k.name }];
    // whoever carries it can hand it over
    if (k.holder && !MINDLESS.has(k.holder.model)) k.holder.allowed = [...new Set([...(k.holder.allowed || []), 'give'])];
    if (scn.intro && !/locked/i.test(scn.intro)) scn.intro += ` The ${room} is locked.`;
  }

  async function finish(scn, prompt, t0) {
    const r = await fetch('/api/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenario: scn, prompt, model: modelKey + ' (browser, steps)', ms: Date.now() - t0 }) });
    return r.json();
  }

  // ---- a world in sections ----
  let stopping = false;
  const WP = () => globalThis.TablefolkWorldPlan;
  function parseSectionPlan(text, prompt, n, shape) {
    const line = k => (text.match(new RegExp('^\\s*\\**' + k + '\\**\\s*:\\s*(.+)$', 'im')) || [])[1]?.trim() || '';
    const sections = [];
    for (const l of text.split('\n')) {
      const m = l.match(/^\s*[-*\d.)]*\s*\**SECTION\s*\d*\**\s*:\s*(.+)$/i); if (!m) continue;
      const [title, kind, about, who] = m[1].split('|').map(x => x.trim());
      const people = String(who || '').replace(/^\s*who\s*:\s*/i, '').split(/[;,]/).map(x => x.trim()).filter(Boolean).slice(0, 5).map(w => {
        const [name, body, job] = w.split('/').map(x => x.trim());
        const model = pickFrom(PEOPLE.concat(MONSTERS, ANIMALS), body || name) || 'villager';
        return { id: id(name), model, job: pickFrom(JOBS, job) || '', role: job && !pickFrom(JOBS, job) ? job : '', ...(MINDLESS.has(model) ? { hostile: true } : {}) };
      });
      sections.push({ title: (title || '').replace(/\*+/g, ''), kind: (kind || '').toLowerCase(), about: about || '', who: people });
    }
    const plan = WP().readPlan({ title: line('TITLE').replace(/\*+/g, '') || prompt, intro: line('INTRO'), pressure: line('PRESSURE'), sections }, n, shape, prompt);
    plan.goalText = line('GOAL'); plan.text = text;
    return plan;
  }
  // the plan's GOAL line as a goal the game can check (who it names, in which section)
  function sectionGoal(plan, world) {
    const t = String(plan.goalText || '');
    for (const x of WP().allSections(world).slice(1)) for (const a of x.s.agents || []) {
      if (!new RegExp('\\b' + a.id.replace(/_/g, '[ _]') + '\\b', 'i').test(t)) continue;
      if (a.hostile || /\b(kill|slay|defeat|destroy|stop|end)\b/i.test(t)) return { text: t.slice(0, 160), win: { agent_defeated: a.id }, lose: { player_defeated: true } };
      return { text: t.slice(0, 160), win: { agent_near: [a.id, 'player', 2] }, lose: { player_defeated: true } };
    }
    return null;
  }
  async function encode(obj) {
    const cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter(); w.write(new TextEncoder().encode(JSON.stringify(obj))); w.close();
    const b = new Uint8Array(await new Response(cs.readable).arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(t).split('+').join('-').split('/').join('_').replace(/=+$/, '');
  }
  async function runSections(prompt, emit, n, shape) {
    const t0 = Date.now(); stopping = false;
    const stopIf = () => { if (stopping) throw new Error('stopped'); };
    try {
      await model(emit);
      const shapeLine = shape === 'levels' ? 'The first section is the surface where the player starts; each next one is a level further down (dungeon, cave, crypt or mine), joined by stairs.'
        : shape === 'region' ? 'The first section is the hub where the player starts (a village, a camp, a farm); the others lie around it (forest, farm, cave, ruins).'
        : 'Either levels going down (dungeon, cave, crypt, mine) or a hub with places around it, whichever fits.';
      const planText = await ask(emit, 'plan', `step 1/${n + 1}: planning the world`, 'You design small adventure worlds for a 3D tabletop game whose characters are played by a small AI. Be concrete and brief.',
        `Request: "${prompt}"\n\nThe world has ${n} sections: separate maps the player walks between. ${shapeLine} The danger lives in one section and threatens another; what the player must find is beyond the first.\nWrite a plan, under 220 words, with exactly these lines:\nTITLE: a short title\nINTRO: 2 sentences for the player\nPRESSURE: what threatens the world, and where it lives\nGOAL: one thing the player tries to do, naming the person or monster it is about\n${Array.from({ length: n }, () => 'SECTION: name | kind | what is there | who: Name/body/job; Name/body/job').join('\n')}\n(${n} SECTION lines, the first where the player starts. Kinds: village, forest, farm, cave, mine, dungeon, castle, crypt. Bodies: ${PEOPLE.join(', ')}; monsters: ${MONSTERS.join(', ')}. Jobs: ${JOBS.join(', ')} (none for monsters).)`);
      const plan = parseSectionPlan(planText, prompt, n, shape);
      const list = [], repairs = [];
      for (let i = 0; i < n; i++) {
        stopIf();
        const sec = plan.sections[i], g = WP().GEN[sec.kind] || WP().GEN.dungeon;
        const kind = g.kind, planLike = { title: sec.title, kind, talk: false, mood: sec.light, places: [...(g.places || [])], chars: sec.who.map(a => ({ name: a.id, body: a.model, job: a.job || '', role: a.role || '', want: '', know: '' })), treasure: '', goal: '', pressure: plan.pressure, text: sec.about + ' ' + planText };
        const built = buildMap(planLike, { title: sec.title, subtitle: sec.about.slice(0, 120), intro: i ? '' : plan.intro, lighting: sec.light });
        if (g.style) built.scn.generate.style = g.style;
        const scn = built.scn;
        const where = `"in": one of ${[...new Set(built.places.map(p => p.id.replace(/\s+\d+$/, '')))].join(', ')}`;
        let chars = {};
        try {
          chars = json(await ask(emit, 'characters', `step ${i + 2}/${n + 1}: the people of ${sec.title}`, 'You write game characters as data. Answer with one JSON object, nothing else.',
            `The world:\n${planText}\n\nWrite the characters of the section "${sec.title}" (${sec.kind}: ${sec.about}) as JSON only:\n{"agents": [{"id": "vexa", "model": "witch", "in": "...", "job": "healer", "home": "house", "workplace": "temple", "style": "a few words", "personality": "Vexa, a witch who ... 2-4 plain sentences: who they are, one want, one opinion of a neighbour", "allowed": ["say", "give"], "inventory": {"gold": 0, "items": []}}]}\nWrite exactly: ${sec.who.map(a => a.id + ' (' + a.model + ')').join(', ') || 'the 1-3 who live or lurk here'}. ${where}. Monsters that only fight need just id, model, in and "hp". Jobs: ${JOBS.join(', ')}. Commands for "allowed": ${COMMANDS.join(', ')}.`));
        } catch (e) { emit('progress', { stage: 'characters', label: sec.title + ': the answer was not JSON; the plan\'s people are used' }); }
        buildAgents(planLike, { agents: chars.agents || [] }, built, scn);
        scn.goal = null;
        let s = WP().shapeSection(plan, i, scn);
        if (i === 0) pressure(planLike, s);
        let r = await finish(s, prompt, t0);
        if (r.problems?.length) {
          repairs.push(`${sec.title}: ${r.problems.join('; ').slice(0, 200)}; built from the plan by procgen instead`);
          s = WP().shapeSection(plan, i, WP().fallbackSection(plan, i)); r = await finish(s, prompt, t0);
        }
        const done = r.scenario || s;
        if (i > 0) { delete done.goal; if (!(done.agents || []).some(a => !a.hostile && a.job)) delete done.threats; }
        list.push(done);
      }
      stopIf();
      const world = WP().assemble(plan, list);
      const g = sectionGoal(plan, world); if (g) world.goal = g;
      const chk = WP().checkWorld(world);
      emit('progress', { stage: 'checks', label: 'the world: ' + chk.report.join('; '), problems: chk.problems });
      const code = await encode(world);
      emit('done', { scenario: world, code, link: '/app/#s=' + code, warnings: chk.problems, repairs: [...repairs, ...chk.repairs], report: chk.report, ms: Date.now() - t0, model: modelKey + ' (in this browser, ' + n + ' sections)' });
    } catch (e) { console.error('[worldgen]', e); emit('failed', { error: e.message || String(e) }); }
  }

  async function run(prompt, emit, opts = {}) {
    if (+opts.sections > 1) {
      if (!WP()) await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = '/app/worldgen-plan.js?v=20261206a'; sc.onload = res; sc.onerror = () => rej(new Error('could not load worldgen-plan.js')); document.head.appendChild(sc); }).catch(e => emit('failed', { error: e.message }));
      if (WP()) return runSections(prompt, emit, Math.min(5, +opts.sections), ['levels', 'region'].includes(opts.shape) ? opts.shape : 'auto');
      return;
    }
    const t0 = Date.now();
    try {
      await model(emit);
      // 1. plan
      const planText = await ask(emit, 'plan', 'step 1/5: planning the world', 'You design small adventure scenes for a 3D tabletop game whose characters are played by a small AI. Be concrete and brief.',
        `Request: "${prompt}"\n\nWrite a plan, under 200 words, with exactly these lines:\nTITLE: a short title\nKIND: dungeon, village, forest, farm, cave, outdoor, or room (one single room and nothing outside it: a study, a shop, a cell, a cottage, an inn's common room; choose it when the whole story happens in one room or one small indoor place)\nMOOD: bright or night, and the feeling\nPLACES: 3-7 places, comma separated. Dungeon places: ${DUNGEON.join(', ')}. Village places: ${VILLAGE.join(', ')}. Forest places: ${FOREST.join(', ')}. Farm places: ${FARM.join(', ')}. Cave places: ${CAVE.join(', ')}.\nPRESSURE: what threatens them (wolves at night, goblin raids, bandits on the road, rats in the stores, food running out, a deadline)${TALK_ONLY.test(prompt) ? ' or none (a talk scene)' : ''}\nCHARACTERS:\n- name | body | job | role | what they want | what they think of a neighbour, or hide\n(3-5 lines: people who live and work here, and monsters if there is danger. Example: - Brann | woodsman | woodcutter | keeps the fires going | wants the wolves gone | thinks Odo is lazy. Jobs: ${JOBS.join(', ')} (none for monsters). Bodies: ${PEOPLE.join(', ')}; monsters: ${MONSTERS.join(', ')}; animals (they do not talk): ${ANIMALS.join(', ')})\nTREASURE: what is worth finding, or the stores that matter\nGOAL: one thing the player tries to do about the pressure`);
      const plan = parsePlan(planText, prompt);
      // 2. map
      const things = plan.kind === 'outdoor' ? OUTDOOR_THINGS : THINGS;
      const mapAsk = plan.kind === 'room'
        ? `Write the room as JSON only:\n{"title": "...", "subtitle": "one line hook", "intro": "2-3 sentences for the player", "lighting": "bright or night", "objects": [{"type": "table"}, {"type": "chest", "gold": 30, "items": ["silver key"]}, {"type": "note", "text": "..."}]}\nIt is one single room, nothing outside it. List its furniture and what matters to the story (4-12 objects). Object types: ${things.join(', ')}. A picture is painted for the world: {"type": "picture", "style": "sign" or "painting" or "tapestry", "title": "words on a sign", "prompt": "what it shows, 5-15 words"}. No characters yet.`
        : plan.kind === 'outdoor'
        ? `Write the outdoor map as JSON only:\n{"title": "...", "subtitle": "one line hook", "intro": "2-3 sentences for the player", "lighting": "bright or night", "map": ["place campfire at center", "place tree x6 scattered at north", "paint water x8 cluster at east", "place player at south"], "objects": [{"type": "chest", "gold": 30, "items": ["silver key"]}]}\nMap lines: place <thing> [xN] [scattered|cluster|row] at center|north|south|east|west|random, or near/beside <thing>. Things: ${OUTDOOR_THINGS.join(', ')}. No characters yet.`
        : `Write the map as JSON only:\n{"title": "...", "subtitle": "one line hook", "intro": "2-3 sentences for the player", "lighting": "bright or night", "${plan.kind === 'village' ? 'buildings' : 'rooms'}": ${plan.places.length + 2} (a number), "objects": [{"type": "chest", "in": "treasure", "gold": 30, "items": ["silver key"]}, {"type": "note", "in": "library", "text": "..."}]}\nPlaces for "in": ${placesOf(plan.kind).join(', ')}. Object types: ${things.join(', ')}. Rooms are furnished on their own: list only what matters to the story (2-8 objects). A picture is painted for the world: {"type": "picture", "in": "tavern", "style": "sign" or "painting" or "tapestry", "title": "words on a sign", "prompt": "what it shows, 5-15 words"}. No characters yet.`;
      let mapOut = {};
      try { mapOut = json(await ask(emit, 'map', 'step 2/5: drawing the map', 'You turn adventure plans into game data. Answer with one JSON object, nothing else.', `The plan:\n${planText}\n\n${mapAsk}`)); }
      catch (e) { emit('progress', { stage: 'map', label: 'the map answer was not JSON; using the plan' }); }
      let built = buildMap(plan, mapOut);
      // 3. review (not for an open field or one room: nothing to miss between places)
      if (plan.kind !== 'outdoor' && plan.kind !== 'room') {
        try {
          const rev = json(await ask(emit, 'review', 'step 3/5: looking at the map', 'You check game maps against their plan. Answer with one JSON object, nothing else.',
            `The plan:\n${planText}\n\nThe map that was built has these places and things:\n${describeMap(built)}\n\nIs anything from the plan missing (a treasure, a clue, a place)? Answer JSON only: {"add": [{"type": "...", "in": "...", ...}], "${plan.kind === 'village' ? 'buildings' : 'rooms'}": number or null, "intro": "better intro or null"}. "add" may be empty. Object types: ${things.join(', ')}.`));
          if (Array.isArray(rev.add) && rev.add.length) mapOut.objects = [...(mapOut.objects || []), ...rev.add.slice(0, 6)];
          const key = plan.kind === 'village' ? 'buildings' : 'rooms';
          if (+rev[key] >= 3 && +rev[key] <= 14) mapOut[key] = +rev[key];
          if (typeof rev.intro === 'string' && rev.intro.length > 20) mapOut.intro = rev.intro;
          built = buildMap(plan, mapOut);
        } catch (e) { console.warn('[worldgen] review skipped:', e.message); log.push({ stage: 'review', error: e.message }); }
      }
      const scn = built.scn;
      // 4. characters
      const where = plan.kind === 'outdoor' ? `"near": one of ${OUTDOOR_THINGS.join(', ')}` : `"in": one of ${[...new Set(built.places.map(p => p.id.replace(/\s+\d+$/, '')))].join(', ')}`;
      const charAsk = `Write the characters as JSON only:\n{"agents": [{"id": "vexa", "model": "witch", "${plan.kind === 'outdoor' ? 'near' : 'in'}": "...", "job": "healer", "home": "house", "workplace": "temple", "temper": "short or normal or long", "style": "a few words", "personality": "Vexa, a witch who ... 2-4 plain sentences: who they are, one want, one opinion of a neighbour, maybe a secret", "allowed": ["say", "give"], "inventory": {"gold": 0, "items": ["silver key"]}}], "goal": {"text": "Get the silver key.", "player_has": "silver key"}}\nJobs: ${JOBS.join(', ')}; home and workplace: places on the map.\n${where}. Bodies: ${PEOPLE.join(', ')}; monsters: ${MONSTERS.join(', ')}; animals (no talking: just id, model and where): ${ANIMALS.join(', ')}. Enemies who attack the player on sight get "hostile": true (with a personality they still talk when spoken to). Monsters that only fight need just id, model, ${plan.kind === 'outdoor' ? 'near' : 'in'} and "hp". Commands for "allowed": ${COMMANDS.join(', ')} (give/sell to hand things over, attack for fighters). Write everyone in the plan (2-5 characters), and add monsters if the place is dangerous. Goal: {"player_has": item} or {"agent_defeated": id}, or null.`;
      const chars = json(await ask(emit, 'characters', 'step 4/5: casting the characters', 'You write game characters as data. Answer with one JSON object, nothing else.', `The plan:\n${planText}\n\n${charAsk}`));
      buildAgents(plan, chars, built, scn); placeInRoom(scn, built);
      if (!scn.agents.length) throw new Error('the model wrote no characters');
      autoLock(scn, built);
      pressure(plan, scn);
      const auto = autonomyAsked(prompt); if (auto) scn.autonomy = auto;
      // 5. what happens now and then (director.js), and the world lives on its own (or, asked for, waits for the
      // player: "live": "wait", nobody acts until engaged)
      // (left out: the server makes it "wait" unless the request asks for characters living on their own)
      if (WAIT_ASKED.test(String(prompt))) scn.live = 'wait';
      try {
        const names = scn.agents.filter(a => !MINDLESS.has(a.model)).map(a => a.id);
        const evText = await ask(emit, 'events', 'step 5/5: what happens now and then', 'You write little events for a game scene. Plain lines only.',
          `The plan:\n${planText}\n\nWrite 5 short things that could happen in this scene, one per line, each under 20 words, that the characters (${names.join(', ')}) would react to: a clue, a noise, a rival's move, something lost or found. The last one is the big turning point of the story.`);
        const lines = evText.split('\n').map(l => l.replace(/^[\s\-*\d.)]+/, '').trim()).filter(l => l.length > 10 && l.length < 180).slice(0, 5);
        if (lines.length >= 2) {
          const turn = lines.pop();
          scn.events = [...lines, { text: turn, round: 8, ...(names[0] ? { to: names[0] } : {}) }];
        }
      } catch (e) { console.warn('[worldgen] events skipped:', e.message); }
      // 6. the server's checks, and fixes
      let r = await finish(scn, prompt, t0);
      for (let round = 1; r.problems?.length && round <= 2; round++) {
        emit('progress', { stage: 'problems', problems: r.problems });
        const fixed = json(await ask(emit, 'repairing', `fixing ${r.problems.length} problem${r.problems.length > 1 ? 's' : ''}`, 'You fix game data. Answer with one JSON object, nothing else.',
          `These characters:\n${JSON.stringify({ agents: scn.agents, goal: scn.goal })}\n\nhave problems:\n- ${r.problems.join('\n- ')}\n\nReply with the corrected {"agents": [...], "goal": ...} only.`));
        if (Array.isArray(fixed.agents)) { buildAgents(plan, { agents: fixed.agents.map(a => ({ ...a, in: a.in })), goal: fixed.goal?.win ? { ...fixed.goal.win, text: fixed.goal.text } : fixed.goal }, built, scn); placeInRoom(scn, built); }
        r = await finish(scn, prompt, t0);
      }
      if (r.problems?.length) throw new Error('the scenario still has problems: ' + r.problems.join('; '));
      emit('done', { ...r, ms: Date.now() - t0, model: modelKey + ' (in this browser, step by step)' });
    } catch (e) {
      console.error('[worldgen]', e);
      emit('failed', { error: e.message || String(e) });
    }
  }
  // ---- one answer: the model gets the generator's whole guide (the same prompt the
  // server's model and "your own key" get: POST /api/worldgen/messages) and writes
  // the whole scenario JSON at once; the server checks it (POST /api/finish) and its
  // problems go back to the model, at most twice. For capable in-browser models
  // (Bonsai 2 27B, loaded with at least a 12288-token window for this, more where the card has room); ?oneanswer=1.
  async function runOne(prompt, mode, emit) {
    const t0 = Date.now();
    try {
      await model(emit, { context: 12288 });
      const spec = await fetch('/api/worldgen/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, mode: mode || 'auto' }) }).then(r => r.json());
      if (!spec.messages) throw new Error(spec.error || 'no prompt from the server');
      const messages = spec.messages.map(m => ({ role: m.role, content: String(m.content) }));
      for (let round = 0; round < 3; round++) {
        const agentId = 'worldgen-one-' + round + '-' + Date.now();
        emit('progress', { stage: round ? 'repairing' : 'writing', label: round ? 'fixing the problems the checks found…' : 'writing the whole world…', chars: 0 });
        let last = 0;
        // the answer may use what the window leaves after the prompt (about 3.2 characters a token)
        const room = L.context ? L.context - Math.ceil(messages.reduce((n, m) => n + String(m.content).length, 0) / 3.2) - 256 : 0;
        const text = await L.generate(messages, { agentId, temperature: spec.temperature ?? 0.7, maxTokens: Math.max(THINK ? 10240 : 4096, room), ...(THINK ? { enableThinking: true } : {}) }, t => {
          if (t.length - last > 120) { last = t.length; emit('progress', { stage: round ? 'repairing' : 'writing', chars: t.length, preview: t.slice(-200) }); }
        });
        L.clear(agentId);
        log.push({ stage: 'one-answer-' + round, text });
        let scenario = null, problems = [];
        try { scenario = json(text); } catch (e) { problems = [e.message]; }
        if (scenario) {
          const d = await fetch('/api/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenario, prompt, model: modelKey, ms: Date.now() - t0, mode: 'own' }) }).then(r => r.json());
          if (!d.problems) return emit('done', { ...d, ms: Date.now() - t0, model: modelKey + ' (in this browser, one answer)', rounds: round + 1 });
          problems = d.problems;
        }
        emit('progress', { stage: 'problems', problems });
        // keep the window small: the guide, the last answer and the problems
        messages.splice(spec.messages.length);
        messages.push({ role: 'assistant', content: text }, { role: 'user', content: `Fix these problems and reply with the whole corrected JSON object only:\n- ${problems.join('\n- ')}` });
      }
      throw new Error('the model did not produce a usable world in three tries');
    } catch (e) { emit('failed', { error: String(e.message || e) }); }
  }

  // ---- agent mode (app/worldgen-agent.js): the model in this browser calls the builder's tools ----
  // in its own chat template's format (Bonsai and SenseNova: Qwen 3.5's <tool_call>; Inkling: its
  // invoke blocks). The window: as large as the card allows (Bonsai: model(); at least 16k).
  async function agentBackend(emit) {
    const A = window.tfWorldAgent; if (!A) throw new Error('the agent script is not loaded');
    await model(emit, { context: 16384 });
    const can = A.canAgent(modelKey);
    if (!can.ok) throw new Error(`agent mode cannot run ${modelKey}: ${can.why}`);
    return A.localBackend({ name: modelKey + ' (in this browser)', format: can.format, context: L.context || 8192, sees: !!L.sees,
      generate: (messages, opts, onToken) => L.generate(messages, { agentId: 'worldgen-agent', temperature: opts.temperature, maxTokens: opts.maxTokens }, onToken),
      raw: L.raw ? (prompt, opts, onToken) => L.raw(prompt, opts, onToken) : null });
  }
  // opts {sections, shape}: a world in sections (the agent plans them with plan_sections)
  async function runAgent(prompt, emit, opts = {}) {
    try { const b = await agentBackend(emit); await window.tfWorldAgent.build(prompt, b, emit, opts); }
    catch (e) { emit('failed', { error: e.message || String(e) }); }
    finally { try { L?.clear?.('worldgen-agent'); } catch {} }   // the agent's conversation (its cached prompt) is not kept after the build
  }
  // The game opens in another tab, which loads its own model: a copy this tab holds (Bonsai 2, the
  // llama.cpp models, LiteRT outside the shared worker) would double the memory. held() names it
  // (null when there is none, or it is the shared LiteRT engine the game will use too); release() frees it.
  const held = () => L && !L.shared ? { key: modelKey } : null;
  function release() { const l = L; L = null; modelKey = ''; try { l?.unload?.(); } catch (e) { console.warn('[worldgen] unload', e); } }
  // books.js, the graphics card full while indexing a book: unload this tab's chat model, the shared
  // LiteRT engine too when no other tab holds it (a game tab would lose its model). The key, or null.
  async function freeForBooks() {
    if (!L) return null;
    if (L.shared) { let n = 2; try { n = ((await navigator.locks.query()).held || []).filter(l => String(l.name).startsWith('tablefolk-litert-page-')).length; } catch {} if (n > 1) return null; }
    const k = modelKey.replace(/-litert$/, ''); release(); return k;
  }
  window.tfWorldgen = { held, release, freeForBooks, buildMap, buildAgents, placeInRoom, run, runOne, runSections, runAgent, agentBackend, parsePlan, parseSectionPlan, pressure, json, log, stop: () => { stopping = true; } };
})();
