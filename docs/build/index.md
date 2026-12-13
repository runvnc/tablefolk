# Making worlds

A world (a *scenario*) is a JSON object: the map, the things on it, the
characters with their personalities and jobs, what they may do, and
optionally a goal. The JSON is compressed into the link, so **the link is the
world**: nothing to upload, nothing to host. There are four ways to make one,
and they mix freely: start from a sentence, fix it in the map editor, polish
the JSON by hand.

## 1. From a sentence: the world builder

Open **[tablefolk.world/builder/](https://tablefolk.world/builder/)** and
describe the world: *"a smugglers' cove with a nervous harbourmaster and a
customs officer who can be bribed"*. An AI writes the whole world (map,
characters, their jobs, items, a goal if you want one), checks it, and opens
it in the editor. It can run on a model in your browser (Bonsai, Gemma),
your own OpenRouter key, or an AI server you already run.

- **Step by step** or **agent mode**: the agent builds with tools (lays out
  places, adds characters, previews and validates), and can build a world in
  several maps (a village, the forest beyond, the mine below).
- **Look it over and improve**: rounds where the AI reviews the map it built
  and fixes what it finds (a model that takes pictures looks at the map).
- **Ask the AI for changes** in plain words, with undo; follow-ups go to
  the same agent.
- **New 3D props**: the **3D Prop Studio** (Assets & Packs) is a modelling
  agent: it writes the prop in Sculta, compiles it in the browser, looks at
  its renders, fixes what is wrong, and can paint seamless textures on it.
  The world agent calls the same modeller as a sub-agent (`make_prop`) while
  it builds, and changes or retextures a prop when you ask.
- **Pictures**: signs, paintings and book covers, painted in the browser or
  by an image model you connect (OpenRouter, a local server).
- **Models and thinking**: the builder's agent runs on an in-browser model,
  your OpenRouter key, or an OpenAI-compatible server; a thinking setting
  (low, medium, high) for models that reason.
- **Open any world**: the worlds that come with the game, a file, or a
  shared picture; the builder remembers the world you were editing.
- **The game's library**: on your own server, props you make can be saved
  into the game itself (`assets/pack.json`) to commit or offer as a pull
  request.

Everything about it: [The world builder](/guide/reference/world-builder).

## 2. By hand: the map editor

The builder's workspace is also a full editor, drawn in 2D so even big maps
are instant:

- drag people, monsters and things from the palette onto the map, move
  them, select one to change its name, body, personality, hit points,
  weapon, gold and items;
- draw walls (W), doors and locked doors with their keys (D), paint floors
  (G), erase (X), turn (R), undo and redo, zoom and pan;
- add **sections** (more maps: a cellar, a forest, a dungeon level) and the
  **links** between them (doors, stairs, cave mouths, gates, map edges);
- write the story, the player, each character, and the raw JSON in forms;
- paint the pictures (signs, paintings, book covers) in the browser, and
  record or upload the world's own voices.

Then **Play**, **copy link**, or **Share as a picture / .zip / .json**.
The editor's keys and tools: [The world builder](/guide/reference/world-builder), "The workspace".

## 3. As JSON

The format is plain and documented field by field. A small world:

```json
{
  "v": 1, "title": "The Stubborn Shopkeeper", "seed": 7, "size": [15, 11],
  "agents": [{
    "id": "mog", "model": "villager", "role": "shopkeeper", "style": "grumpy old shopkeeper",
    "personality": "Mog, the grumpy shopkeeper. You complain about the weather. You never give discounts to people who are rude.",
    "inventory": { "gold": 0, "items": ["magic sword"] }
  }],
  "goal": { "text": "Get the magic sword. You only have 20 gold.", "win": { "player_has": "magic sword" } }
}
```

Turn it into a link with `python3 plugins/tablefolk-scenario/skills/tablefolk-scenario/scripts/scenario_link.py encode world.json`,
or paste it into the game's Scenario pane (developer mode).
Start with [the overview](/guide/), then the chapters as you need them.

## 4. With an AI agent

Give an agent such as Claude Code the **tablefolk-scenario skill** and ask it
for a world; it writes the JSON from the same chapters and hands you the
link. See [Agent skills](/agents/).

## What to read for what

| you want | read |
|---|---|
| every field of the JSON | [Scenario format](/guide/reference/format) |
| the map: size, floors, walls, light, roofs, islands | [Board](/guide/reference/board), [ASCII grid](/guide/reference/grid), [Map lines](/guide/reference/map-lines) |
| a generated dungeon or village | [Generated maps](/guide/reference/generated) |
| things, buildings to walk into, notes, loot, locks, several maps | [Things](/guide/reference/things) |
| characters, what they may do, menus, voices, sight | [Characters](/guide/reference/characters) |
| a village that lives by itself: jobs, the clock, threats, the director | [Living worlds](/guide/reference/living) |
| fights | [Combat](/guide/reference/combat) |
| a win or a loss | [Goals](/guide/reference/goals) |
| scripted scenes, flags, step-by-step routines with no model | [Story](/guide/reference/story), [Workflows](/guide/reference/workflows) |
| new abilities and jobs for characters | [Skills and roles](/guide/reference/skills-and-roles) |
| your own content: models, items, code, whole games | [Packages](/guide/reference/packages), [Package API](/guide/reference/api) |
| sharing, world files, testing a world | [Links and testing](/guide/reference/links-and-testing) |
| your own server | [Running the server](/guide/reference/server) |

The built-in skills, roles and jobs characters can be given are listed in
[Built-in skills, roles and jobs](/build/catalogue).
