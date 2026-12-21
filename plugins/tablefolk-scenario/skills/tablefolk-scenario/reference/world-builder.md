# The world builder (`/builder/`)

A page on the Tablefolk server that writes a whole scenario from a prompt,
then lets you edit it by hand or by asking the AI, and play it.

```
http://localhost:8000/builder/a+small+dungeon+with+a+sorceress+and+goblins
```

## Writing a world

A built-in agent runs a condensed scenario skill (`server/fast-skill.md`) in
one pass, plus one repair round if the server's checks fail
(`server/generate.js`). Map methods: `?mode=generate` (procedural dungeon or
village, characters put in rooms by role), `?mode=grid` (ASCII map),
`?mode=map` (layout lines), or the default `auto`.

**What it makes**: unless the request is a talk-only scene (an interview, a
trial, a conversation, a date, "no combat": then `"talk": true` and one room
drawn as a grid, sized to the cast; a model that builds more is cut back to
that one room), a living world: a **place** (a generated village, farm, forest, cave
or dungeon with several buildings or rooms), **people with work** (each with
a `job`, a `home` and a `workplace` the map has), a **pressure** (threats on
the clock, low stores, a deadline, a rival) and a **goal** tied to it that
the game checks (`survived_days`, `stock_at_least`, `threat_defeated`,
`agents_alive`: [goals.md](goals.md)). The model is offered archetypes by
name (working village, frontier outpost under raids, dungeon delve with a
camp at the entrance, wilderness camp, mining camp, market town with bandits
on the road, farmstead, haunted manor or mystery); the request always wins.
**Who acts when** (2026-12-06): a new world's characters wait until you
interact with them (`"live": "wait"`: they answer and act once you engage
them). They live on their own (`"live": true`: jobs, meals, sleep on the
clock) only when the request asks for it ("a living village", "people go
about their day", "daily routines", "bustling", "a simulation"), or when the
model or the agent set `live` itself. The Story tab's "characters" select
changes it.
Each person gets one want, one opinion of a neighbour, maybe a secret or an
agenda. Then the server's checks make it true rather than hope: a missing job
is inferred from the role, a workplace and a home are picked from the map,
the job's station (anvil, cauldron, trees, rocks, a field), a store, a bed
per resident and food are added where missing and where they can be reached,
a world with no pressure gets a mild threat (wolves at night), a goal it can
check, and what fighters and sellers must be allowed. Each repair is listed
(`repairs` in the answer and the saved generation). Every path (cloud, your
own key, in this browser) goes through the same checks. Walls are
double-height.

**Where the model runs** (the form's menus; `GET /api/worldgen/options`):

- *in this browser*: Gemma 4 E4B (about 3 GB), E2B (2 GB, quicker, simpler
  worlds), Bonsai 2 9B (1.9 GB, fast, a 6 GB+ graphics card), Gemma 4 12B
  (5.6 GB) or Bonsai 2.5 27B (6 GB, the smartest; both 10 GB+ cards),
  SenseNova-Loop-9B (6 GB, 10 GB+) and Inkling 2 Mini (6.6 or 8.7 GB, 12 or
  16 GB cards; these two in agent mode),
  downloaded the first time and kept (the game uses the same copy). **How**:
  *step by step* (the default, for every model) or *whole world at once*
  (`?oneanswer=1`: the generator's whole guide in one prompt and the world as
  one JSON answer, checked and fixed up to twice; for Bonsai 2 and Gemma 4
  12B). **Think first** (`?think=1`, off by default): the model reasons
  before each answer; slower, better plans (Bonsai 2 9B gains the most).
  **Size** (every way of building; `?size=large|huge`): a generated map
  made bigger (large 51 by 39, huge 63 by 49; normal leaves it to the
  model). The map editor's generate panel takes any `[cols, rows]`.
  **World** (`?sections=2..5&shape=levels|region|auto`; on this server,
  in the browser, and with your own key in agent mode): one map, or a world **in sections**: several maps
  joined by links ([things.md](things.md#sections-worlds-bigger-than-one-map-subworlds-links)).
  **Shape**: *levels* (dungeon levels joined by stairs), *a region* (a hub
  such as a village with the forest, farmland or cave around it, joined by
  edges) or *let the builder decide*. The model plans the whole world
  first, then each section is built as its own map; progress names the
  section being built, and **■ Stop** on the progress card ends the build.
  In agent mode the agent plans the sections with its `plan_sections` tool
  and builds each in turn (below); with your own key and agent mode off the
  builder makes one map (a note says so).
  Step by step writes it in small steps
  (`app/worldgen-browser.js`): a plan (text), the map (a little JSON; code
  builds it with `procgen.js`, or layout lines outdoors), a review of the map
  that was built (its rooms and contents as text; it may add things), the
  characters, then the server's checks (`POST /api/finish`) with up to two
  fix rounds. 20-45 s with E2B on an RTX 2060.
  **One room**: a request that says so ("a single room", "one room",
  "one-room", "just one room", "room only"), or a plan whose KIND line says
  `room` (the model may choose it for a story set in one small indoor place:
  "a tense meeting in a wizard's study"), is drawn by code as one walled room (11 by 9, or 13 by 11 with
  more than 9 things) with a door in the south wall, the player just inside
  it, its furniture and the story's things against the walls, and the
  characters in the middle (`roomMap`). It is a talk scene (`"talk": true`:
  no jobs, threats or living-world rules). Generated maps (procgen) have 3
  rooms at least, so a single room needs these words.
  `tools/browser-test/worldgen-test.html?prompt=...` runs it on its own.
- *local server*: an AI server you already run (any OpenAI-compatible
  one, on this computer or elsewhere; the address ends in `/v1`, by default
  `http://localhost:8080/v1`), or your OpenRouter account (the **Sign in
  with OpenRouter** button makes a key for this site and brings you back;
  or paste one from openrouter.ai/keys). *This Tablefolk server* is shown
  greyed out: not available yet. Your browser calls the server
  directly and the key is kept only in this browser (one per provider); the
  Tablefolk server only hands out the same prompt its own model would get
  and checks the answer. **Detect** looks for llama-server (port 8080),
  vLLM (8000), LM Studio (1234), Ollama (11434) and text-generation-webui
  (5000) on this computer, and the address typed, and fills in the first it
  finds; the models of the server set are read from its `/v1/models` and
  offered in the model field ("n models on this server"; a model you picked
  for an address stays picked). With OpenRouter, the **Model**
  is a dropdown: the suggested models, then every model OpenRouter offers,
  newest first (read from its public model list), and **another model…**
  to type any model id. It says what went wrong: nothing answered,
  the browser blocks the site, or the server answered but does not allow
  requests from this site (CORS: llama-server allows them by default; a
  cross-origin isolated page cannot always tell this from "nothing
  answered", and says both). On a public website (tablefolk.world) the
  browser must allow the site to reach apps on this device: Chrome and
  Firefox ask once (choose Allow); when it was refused, the panel says how
  to allow it in that browser; Safari cannot reach a server on this
  computer from a website at all, so the panel suggests Chrome or Firefox,
  or running Tablefolk with Docker (README). Test switches in the address:
  `?hosted=1`, `?lna=prompt|granted|denied`, `?safari=1`. Type any model the provider has (presets for OpenRouter); a
  reasoning model like DeepSeek V4.1 Flash writes the best worlds. Tick
  "also for the characters when I play" to have the game's characters use
  the same key, with the characters' own model (Qwen 4 35B A3B unless one
  was chosen in the game). The game's Settings, **The characters' AI**,
  shares the key and the local server's address with the builder; the
  builder's model and the characters' model stay separate.
- *on this server*: a local model the server's operator runs beside it
  (`litert-lm serve`, Gemma 4 E4B; ~22 s on an RTX 2060), when there is one.
- *cloud*: the generator endpoint (OpenRouter by default, model
  `deepseek/deepseek-v4.1-flash-1017`; `gpt-6-luna` on OpenAI takes 6-14 s).
  Replies may run to 17000 tokens for models that think at length.

**Agent mode** (the form's *Agent mode* box; `?agent=1|0`; with your own
key, a model in this browser, or this server's own model, cloud or local): the model
builds the world with tools instead of writing it as one answer. It sets the
map (a generated village, dungeon, forest, farm or cave, a drawn room, or
layout lines), the title, intro, time and threats, adds each character, the
things, events and building styles, looks at the map as it will be built,
checks the world with the game's own checks, fixes what they find, and calls
*finish* with a short summary; the progress card lists each step ("added
character mara, the baker"), and **■ Stop** ends it (what was built is shown
if it passes the checks). After that, *Ask the AI for changes* goes to the
same session: "make the tavern bigger" changes only that, with the same
model and what it did before (old steps are summarised when its memory
fills). On by default for models that can call tools: with your own key
when the provider says the model takes tools (OpenRouter's list; a server's
`/props`), for this server's cloud model when OpenRouter's list says so
(OpenAI's models always; the local model server does not say, so the box is
there but off), and in this browser for Bonsai 2.5 27B, Bonsai 2 9B, Inkling 2
Mini and SenseNova-Loop-9B (each writes calls in its own format). Off for
Gemma 4 and Raon (the box is greyed with the reason): they build step by
step. The choice is remembered per model in this browser. A model the
provider refuses tools for falls back to one answer by itself (the progress
line says so). Measured 2026-11-27 with DeepSeek V4.1 Flash on OpenRouter: a
river village with five people in 18 steps, 22 s, $0.014; "make the tavern
bigger..." in 5 steps, 5 s, $0.002. Bonsai 2.5 27B in Chrome on a rented RTX
4080 Super: the same village in 15 steps, 78 s after the model loaded; the
same change in 7 steps, 23 s. Both worlds load and play. Inkling 2 Mini
works but is slow in agent mode for now (over a minute a step).

**Worlds in sections in agent mode**: when the request has distinct areas
(a village, the forest beyond it, a cave under the hill; dungeon levels; "a
big world"), or the form asks for sections, the agent first calls
`plan_sections`: 2-5 sections, the first the top map where the player
starts, each with its kind (village, forest, farm, cave, mine, dungeon,
castle, crypt), who lives there and how the sections connect. The planner's
own rules (the same as the server's multi-section build) set each map and
place the ways between them: a road off an edge between open maps, a cave
mouth or stairs down to what lies underground, a far place for a door; an
edge into a map with no walkable rim on that side becomes a cave mouth. The
agent then builds each section in turn with the usual tools and a
`"section"` (the key, or `"top"`). Character ids are unique in the whole
world; the goal, intro, time and threats belong to the top. *validate*,
*preview* and *finish* look at the whole world: every section's own checks,
each way's ends, every section reachable from the start, and what the goal
needs (a character, a thing) in a reachable section; the way back through
each link is made by the game. Measured 2026-11-27 with DeepSeek V4.1 Flash
as this server's cloud model: a river village, the old wood and a wolf cave
(3 sections, 10 characters, 2 ways) in 75 s and $0.012; "add a hunter in
the old wood who trades pelts, and a chest with a silver key in the wolf
cave" in 7 steps, $0.002; one review round in 7 steps, $0.003.

**When the model goes round in circles**: the same call with the same
arguments three times, a change repeated on a world that has not changed
(answered "already done" without running), the map set four times running,
one tool failing three times running, or six steps without a change: the
agent is told what it is doing, what the world looks like now and what to
do next. The third time, or when the model stops calling tools, fails
mid-run, or reaches the step or token cap, the run ends and what was built
is finished: code completes what is missing (a map from the request's
words, a title, a plain personality, a keeper for an empty world, a way to
an unreachable section) and drops what cannot work (an unknown command, a
goal nothing can reach, a lock with no key), and the progress line and the
summary say so. A model that built nothing ends with a plain message (or,
when its tools were refused, writes the world as one answer).

The tools (`server/worldgen-tools.js`): `get_scenario`, `get_catalog`
(bodies, objects, jobs, places, building fields, commands, goals),
`set_meta`, `set_map`, `draw_map` (a block of grid glyphs pasted at a
column and row of a drawn map: walls, doors, floors, things, characters; a
space leaves a square as it was), `place` (add, remove, style a building), `character`,
`object`, `event`, `plan_sections` (a world in sections, planned at once),
`section` (one section: add, link from any section, remove), `plan` (walls
and marked work by relation), `validate`, `preview`, `undo`, `finish`; the
map tools take `"section"` in a world of sections. One room: `set_map`
with `method: "grid"` and either the whole map as rows, or only `size` for an
empty walled room (a door in the south wall, the player by it) that
`draw_map` then fills in; a drawn map is a talk scene. Each change is checked as it is made (ids, bodies, jobs,
object types, places); a refused change goes back to the model with the
reason. Your own key: the answer may use what the model's window leaves
(the provider reports the window and the longest answer; a server that
does not say gets 32,768 tokens, or the context you set).

An admin can use all of them and type any model; guests get what the admin
page allows, and the server refuses the rest. A server run with "visitors
bring their own model" (admin page, `BYO_MODEL=1` or `--byo-model`) offers
visitors only *in this browser* and *your own key*, and its characters'
brain is closed to them too: nobody spends the owner's credit. Other URL options: `?model=`,
`?endpoint=local`, `?art=1` and `?brain=endpoint` (passed on to the app),
`?go` (open the world as soon as it is ready), `?view=builder|loading`.

The page shows the model's thoughts and a token count while it works. With
`--world-loading` (or `WORLD_VIEW=loading`) players see a plain loading screen
with a progress bar instead: it never slows down, laps and restarts with a new
status line, and jumps ahead as tokens arrive. Every result is saved in
`generated/` (git-ignored). `/api/generate?prompt=...` returns the JSON
(`&stream=1` for progress events).

The **Story** tab edits living (`live`: not living, *wait until you
interact*, or *live on their own*), the start time, the day length,
the temper, who monsters hunt, talk-only, and the threats (kind, body,
count, when, every, hit points each); the **Characters** tab each one's job (a list of the
jobs), home, workplace and temper.

**Survival** (Story → Threats & Rules):

- **thirst & foraging (the Homestead package)**: *on* adds `"homestead"` to
  `"packages"` (the world's other packages stay) and `"homestead_game": 3` to
  the flags (a value already there is kept); *off* takes both out again. It
  needs a living world: a world that was not living is switched to *live on
  their own*, and the box says so. The box then lists the water the map has
  (a well, spring or fountain, squares of water: a pond, a stream) and what
  there is to forage; with none it warns, and **+ place a spring near the
  start** / **+ place berry bushes and herbs near the start** put them on
  the free squares nearest the player's start (move them on the map after).
  What Homestead does: [homestead.md](homestead.md).
- **harsh: going without food or water hurts** writes `"harsh": true`. In a
  harsh world a character starving for 8 game hours (hungry, then weak), or
  parched (with Homestead: about 13 game hours without a drink), loses 1 hit
  point each game hour; at 0 it is defeated, which is death: it falls and
  stays down (nothing in the game brings it back). Without "harsh", hunger
  only makes it weak (slow, no work) and thirst only sends it to water.
  Hunger and thirst grow only while the world lives on its own; the player
  never starves or gets thirsty.

The world agent and the checks keep these fields (`packages`, `flags`,
`harsh` are world fields; a package's things such as `spring` and
`berry_bush` are allowed when a package is loaded). **Play** opens the
game with `?spawn=1`: the Spawn tool ([playing.md](playing.md#the-spawn-tool)).

## Editing a world you already have

The **Edit a world** bar at the top of the page opens a world into the
workspace below:

- **Choose a world…**: every world that comes with the game, grouped: the
  world you edited last in this browser, the worlds to try (the package
  games first: Thornfield, Apprentice of Malice, The Night Watch, God of
  Ashford, Hearth Spirit…), every other world, then tests and demos. A
  package world shows the packages it uses. `/builder/?open=keeper-lair`
  opens one from a link.
- **Open a file…**: a Tablefolk picture (.png), .zip or .json; or drop one
  anywhere on the page (the whole page shows where it goes).
- **The world you were editing comes back**: the builder keeps it in this
  browser (a few seconds after each change, and when you leave the page),
  and opening `/builder/` with nothing else asked for reopens it. It is kept
  in this browser only; save a file (**.zip**, **.json**, **Share as a
  picture**) to keep it anywhere else.

In **Assets & Packs**, the 3D Prop Studio builds a prop with Sculta from a
description: an agent that compiles, looks at the render and fixes the prop until it is right ("turns" sets the most it takes, "thinking" how hard a thinking model thinks each turn, "paint textures when done" to texture it without a click; a progress bar shows the model thinking, writing and compiling; **■ Stop**, and **↻ Keep improving** to go on from the code); **Transcript** shows each turn (what the model wrote and what
Sculta answered), and **🎨 Paint textures** paints a texture for each of its
materials with the Pictures panel's painter and wraps it onto the prop
("tile": how many metres one tile of a texture covers). A turning preview
shows the textured prop.

The **Pictures** panel's model is a dropdown too: OpenRouter's models that
make images (newest first), or the models your image server lists (Forge /
A1111 checkpoints, an OpenAI-style `/v1/models`), with **another model…** to
type a name.

## The workspace

When a world is ready the builder stays on the page (`app/builder.js`):

- **Map editor** (`app/map-editor.js`): the board drawn from 2D tiles on a
  canvas (no 3D, so it is instant even for big maps). A thing with no tile
  yet gets one drawn in a hidden 3D page; the world's own props (Prop Studio,
  make_prop, an imported GLB) get a tile rendered from their model, cut out
  and at the same scale as the game's things, also when made mid-run; a rug is a
  blue square. Drag monsters, people
  and things from the palette onto the map (or pick one and click), drag
  them around, select one to change it on the right (name, body, hostile or
  talking, hit points, weapon, gold, items, brief; a chest's gold and items,
  a note's text). Select (V), draw walls (W, drag; on a wall it removes),
  make doors and lock them with a named key (D), paint floors (G), erase
  (X); R turns the selected thing, Delete removes it, Esc deselects; undo and
  redo (Ctrl+Z / Ctrl+Shift+Z or Ctrl+Y); wheel or +/- to zoom, drag the
  floor (or hold space) to pan, F to fit. Hover shows a tooltip. Walk-in buildings show their walls,
  door, floor and a ghost of their standard furniture, so things can be
  placed inside ([things.md](things.md)).
  Every character is put on a square while you build, not when the game
  starts: one the AI adds with `"in": "<place>"` or with no position gets an
  `"at"` (and `"facing"`) at once, by the game's rules (a free square of that
  place, by a wall and not beside a door; `"in": "house"` or `"house 2"` is a
  walk-in house's free floor; else near the middle, facing it;
  the player in front of the first character). `"in"` is kept (it is also
  the character's home or workplace); nobody who has a square moves, and the
  same world gives the same squares. Left as they are: a generated map (it
  places everyone itself), a grid digit, a map line naming the character.
  One the builder cannot place (`"in"` a place the map has not got, or no
  free square) is listed over the map with the reason, to drag in by hand.
- **Sections**: the bar over the map picks the map being edited: the top
  map, each section and the sections inside them (a kept building's inside
  is one too). **+ add a section** makes one (a kind: dungeon, castle,
  crypt, cave, forest, village, farm, or an empty floor; a size; a title),
  **Rename** changes its title, **Delete this section** removes it and every
  way to it. The forms below (story, player, characters) stay the top
  map's: the world's.
- **Links** (L, the chain tool): the map's links are drawn on it (a round
  marker by kind: D door, ↓ stairs down, ↑ stairs up, C cave, G gate, T
  trapdoor, with its destination; dashed for a link "in" a place, whose
  square the game picks; a band along an edge that leads on). Click a
  square to add one: its kind, where it leads (a section of the world,
  **a new section…** made on the spot with a kind and size, or back where
  the player came from), its name and, if locked, the key it needs; or one
  of the **north / south / east / west edge** buttons for a whole edge. The
  way back is made by the game. Click a link (with this tool or Select) to
  change its name, kind or edge, where it leads (or another scenario's
  path, URL or `#s=` code), where the player arrives, or its key, or to
  remove it; the panel on the right lists every way out of the map.
- The first edit turns any layout (generated rooms, a drawn grid) into fixed
  positions (`size`, `objects` with walls and doors, `paint`, everyone's
  `at`, `locked` by position); a world laid out by map lines is laid out once
  by the app in a hidden frame first.
- **Ask the AI for changes** (`POST /api/revise` with the same model choice;
  **undo** steps back through 20). In a world of sections it changes the
  section shown: it gets that map (without the sections inside it) and a
  few lines about the whole world, and its answer goes back in that place;
  the other sections are never sent. **Look it over** works the same way,
  on the section shown. In agent mode the agent gets the whole world and
  reaches any section with its tools.
- **Look it over and improve** (beside Ask; on the build form, **Look it
  over**: 2, 3 or 5 rounds, `?improve=N`, for every way of building; in
  this browser in agent mode only): an agent. In agent mode each round is
  the building agent's own: it calls *preview* and *validate* on the whole
  world, looks for empty buildings, characters with no reason to be there,
  a goal nothing points to, a pressure that never reaches anyone, a section
  nobody needs, fixes what it finds with its tools and finishes with
  "GOOD:" (the rounds stop) or "CHANGED:" and what it changed; the log
  shows the summary and the changes. A model that takes images (the same
  check as the characters' brains: the server's `/props`, its model list,
  the name) also gets the tool **view_map**, during any build or change: the
  map editor's picture of the world as it is now (a section's with
  `section`) with the text grid; the picture goes to the model after that
  step's tool results, only the newest one stays in the conversation, and
  each review round asks it to look. The agent history shows the pictures it
  looked at. With your own key or local server set, the agent also gets
  **make_prop**, during a build or a later request ("add a dragon-skull
  throne"): the 3D Prop Studio's modeller runs as a sub-agent with its own
  conversation (the world agent gets back only the result: the new object
  type, its size and materials), textures it if "paint textures when done"
  is on, and adds the prop to the world's Custom Props pack; the agent then
  places it like any object. Asked to change one of the world's own props
  ("the desk's front panel is tilted up"), it gives that prop's id and the
  modeller starts from its current model (a textured prop is textured
  again); asked only for new textures, it keeps the model and repaints it
  (`only_textures`). By hand: **Edit** on the pack's item, then **Paint
  textures** and save it back.

  **The game's library** (on your own Tablefolk server, as its owner or
  admin; not on tablefolk.world): **📚 Add to the game's library** in the
  studio, **📚 game** on a pack's item, or "add new props to the game's
  library" for every new prop (the studio's and make_prop's) saves the prop
  into the game itself: `assets/models/props/made/<id>.glb` (and its Sculta
  program), an entry in `assets/pack.json` and its map tile. Commit those
  files (or open a pull request) to add it to the game for everyone; worlds
  then use it like any built-in thing, and the world agent lists it once the
  server restarts. The game's own things cannot be replaced.

  **Characters from a .glb** (Assets & Packs, "Import character (.glb)"):
  a rigged model with its own animations becomes a body of this world.
  The builder reads the clip names inside the file and guesses which one
  the game plays for each action (idle, walk, run, attack, hit, death,
  sit, sleep, work, talk, cast, pickup; KayKit, Mixamo, Quaternius and
  Meshy names are known); a select per action changes any guess. Give it
  an id, its height in metres (a person is about 1.3) and a kind (person
  talks, monster fights, animal has no words). It is said plainly when the
  file has no walk (the character slides on its idle when it moves), no
  animations or no skeleton: the game cannot put its own animations on
  another skeleton. Added, it appears as "★ this world: <id>" in every
  character's body and the player's (and in the map editor, a lettered
  token under "Imported & from packages"). The model travels inside the
  world (the GLB as a data URL in the world's own `customPacks`, its id in
  `"bodies"`), so the builder shows its size: up to 6 MB is taken (a world
  in a picture holds 8 MB); a world over about 2 MB is too long for a link
  and is shared as a picture or a .zip (Play in the builder still opens
  it, handing it to the game's tab directly). Use only .glb (a .gltf keeps
  its data in other files). **📚 Save to the game's library** (your own
  server, owner or admin) writes `assets/models/characters/made/<id>.glb`
  and the body into the `"bodies"` of `assets/pack.json`: every world on
  that server then offers it as "📚 library: <id>"; commit the files to
  add it to the game. A built-in body is never replaced; one saved here
  only after you agree.

  While it works, Assets & Packs shows the
  modeller's transcript turn by turn, and the agent's log a line per turn. Beside **Thinking**, "think: low / medium / high"
  sets how long a thinking model may think each step (the agent and the prop
  modeller alike); a step that thinks past it is asked again with thinking off. The studio (Assets & Packs) shows the last
  prop it made, with the modeller's transcript, to keep improving. Otherwise: Each round the map editor draws the whole map
  at once (2D tiles, coordinates along the edges) and writes it out as text
  (a glyph map, the rooms, who and what stands where); the model reviews it
  with the scenario (the picture goes along to models that can see; others
  read the text) and answers with problems, ideas and the changes to make,
  which go through the same revision as Ask. It stops when the model calls
  the world good or the rounds run out. The log shows each round's map
  (click to enlarge), what it found and what changed; what a change lost
  (a chest, a floor, a character) is marked and handed to the next round.
  Then, with **then paint the pictures** ticked, the pictures it asked for
  are painted. **always, after every change** keeps it on until unticked:
  every new world and every change asked for is looked over by itself (the
  rounds, painting and this choice are remembered in this browser).
  Its changes can move things (keeping their contents), remove or add them,
  repaint a whole patch of floor at once and change any field of a character
  (see [generated.md](generated.md)); the log says what moved, how many floor
  tiles changed and which character fields.
- **Pictures** ([things.md](things.md)): signs, paintings, tapestries, notes
  with a picture and book covers are painted in this browser by a small
  image model from their `prompt` (tiny-sd, 512 px, about 0.9 GB once; on a
  full graphics card Chitra Tiny, then the processor). A bar above the tabs
  counts the pictures still to paint and paints them all; in the map editor,
  select a picture or note to write what it shows, paint it, paint it again
  or upload a file; the Books tab paints a book's cover. The AI never sees
  the pictures' data, only their prompts.
- **Voices** (a tab): a world's own voices from a file or a recording (read
  the line shown; its words are kept for Breeze TTS), each with a name,
  gender, a few words on how it sounds, the sample to play, who it speaks
  for, and **try it** (a line in that voice by ZONOS3-Mini, when it is
  downloaded in this browser). **Save to my voices** keeps one in this
  browser for every world; voices made in the game's Voice pane are listed
  too. A character's voice list (Characters tab) has the world's voices, my
  voices, "a new voice from a sample", the library and the built-in ones of
  ZONOS3-Mini and Pocket-TTS. The AI sees each voice without its sample and
  may cast it ([characters.md](characters.md), "Voices").
- The story, player, characters, layout and raw JSON as forms.
- **Play**, **play in dev mode**, **print / tabletop** (the `?tabletop=1`
  view in a frame), **copy link** (a link over 8 KB, common for a world in
  sections or with voices and pictures, is copied with a warning that chat
  apps may cut it: share it as a picture or a .zip), **Share as a picture** (a PNG with the
  whole world inside), **.zip**, **.json**, and **Open a file** (a picture,
  .zip or .json; or drop one on the page, also before building anything):
  [links-and-testing.md](links-and-testing.md), "World files".

`/builder/?edit=<file>` (admin) edits a saved world from `generated/`.

## Tiles

`assets/tiles/`: a picture of every object, body and floor, seen from the
south about 58 degrees up (floors straight down), on a transparent
background, 128 pixels per square, rendered from the 3D models by the app
itself (`/app/?tabletop=1&tiles=1[&only=a,b]`, `app/tile-render.js`) and
saved by `tools/browser-test/render-tiles.mjs` (about 4 minutes for all).
`tiles.json` lists each one with its size and anchor (where the middle of its
square, on the floor, falls in the image). Anything without a tile (a new pack
item, a new body) is rendered on the spot by the map editor in a hidden frame,
kept in that browser, and for a logged-in admin saved on the server
(`POST /api/admin/tiles`).
