# The Keeper's Lair: a study of Dungeon Keeper and a plan

Written 2026-12-13. Sources:
- the Dungeon Keeper manual (UK, 1998, 76 pages)
- the level scripts as the Dungeon Keeper wiki transcribes them
- reviews and retrospectives
- a play test of our scenario on a rented RTX 3090, with Strata serving Qwen 4 35B A3B (3-bit), a model that also reads images

Local reference material, not in git (the images are not ours to publish):
- `research/dungeon-keeper/screens/`: 22 screenshots of the original, listed in `INDEX.md`
- `research/dungeon-keeper/ONBOARDING.md`: how the original teaches, with sources and quotes
- `research/keeper-look/`: screenshots of our scenario as it is today

The goal: a game that people can fairly call "a lot like Dungeon Keeper", built on what AI does well. Its art should be at least as good as the original's, and anything we drop or change from the original needs a reason.

---

## Part 1. Dungeon Keeper, broken down

### The premise

You are an evil keeper with no body. You plan and dig a dungeon, attract creatures who work only for gold, food and a bed, and destroy the heroes who come to loot it.

Each realm has a Lord of the Land to defeat. Later realms have rival keepers. The overworld map is a cheerful land that turns dark, realm by realm, as you conquer it.

The manual's own summary of the design: "Everything interacts with everything else… if you have an idea, no matter how outlandish, try it."

### The core loop

1. **Dig.** You tag rock with the pickaxe cursor; dragging paints many squares. Imps dig what you tagged, in an order they choose. Dug ground is not yours until an imp claims it: the floor gets tiles in your colour.
2. **Claim and reinforce.** With nothing else to do, imps reinforce the walls next to your floor. Reinforced walls can't be tunnelled into (only the Destroy Walls spell undoes them).
3. **Gold.** Veins glitter. Imps carry the gold to a Treasure Room; without one, it is left on the floor and doesn't count. Gem blocks never run out but are slow to mine. Gold is the only currency: rooms, spells, wages and training all cost it.
4. **Rooms.** You lay rooms on claimed floor, paying per tile; selling a room returns half. A room works better when bigger and squarer: a lone tile has negative efficiency, and a tile surrounded by its own kind works best. Each room shows a flag with three bars: health, capacity and efficiency. A flame runs around the room's edge, taller when the room is more efficient.
5. **The portal attracts creatures** according to which rooms you have and how big they are. For example:
   - beetle: a Lair of 1 tile
   - spider: Lair and Hatchery, 9 tiles each
   - warlock: a Library of 9
   - troll: a Workshop of 1
   - bile demon: Lair and Hatchery, 25 tiles each
   - dragon: a Treasure Room of 25 and a Lair of 15

   You must dig through to a portal to claim it, and more portals bring more creatures.
6. **Creatures look after themselves.** They eat chickens in the Hatchery, sleep in a Lair tile they claim, and collect wages on pay day (the payday bar). Each kind has a primary job: warlocks research, trolls manufacture, orcs guard. Creatures have likes and dislikes: spiders and flies fight if they share a Lair, researchers attack non-researchers who walk through the Library, and walking past corpses upsets them. Anger rises until they sulk, then leave.
7. **Your hand.** You pick creatures up (up to 8) and drop them on your own land. A creature dropped in a room starts that room's work. A slap does a little damage but makes the creature work faster. You can give a creature a lump of gold as a bonus, and you can sack one by dropping it into the portal.
8. **Research and manufacture.** The Library produces spells and rooms; the Workshop produces traps and doors. Each needs a minimum Workshop size, and imps carry the crates out to where you placed them. Doors can be locked.
9. **Heroes arrive** once your dungeon is famous. Tunnellers dig them in; thieves and dwarves steal gold; wizards, monks and fairies cast spells. Each carries gold that it drops when killed.
10. **Fights.**
    - Battles pop up a window listing "your creatures vs them". You can heal or pick up creatures from their portraits there.
    - Call to Arms rallies creatures to a banner. It is free on your own land and drains gold anywhere else.
    - Your stance can be set to imprison (knock enemies out and drag them to the Prison) and to flee when badly hurt.
11. **What prisoners become.**
    - Prisoners can starve and rise as skeletons.
    - Torture can make a prisoner reveal the enemy's layout, or convert it to your side. A creature that dies under torture becomes a ghost.
    - Bodies in the Graveyard eventually raise a vampire.
    - Sacrifices in the Temple please or anger the gods.
    - The Scavenger Room lures enemy creatures over.
12. **Possession.** You see through one creature's eyes and play it directly: fighting, digging, or training on the posts. Through the Barracks, a group follows the creature you possess.

### The numbers

- **15 rooms:** Treasure, Lair, Hatchery, Library, Training, Bridge, Guard Post, Workshop, Barracks, Prison, Torture, Temple, Graveyard, Scavenger, and the Portal and Heart as fixtures.
- **16 keeper spells:** Possess, Create Imp, Sight of Evil, Speed, Must Obey, Call to Arms, Conceal, Hold Audience, Heal, Lightning, Protect, Chicken, Cave-In, Disease, Armageddon, Destroy Walls. Many can be powered up by holding the button: a stronger effect for more gold.
- **6 traps:** boulder, alarm, poison gas, lightning, word of power, lava.
- **4 doors:** wooden, braced, iron, magic.
- **17 creature kinds**, each with up to 10 abilities gained by training. Level 10 is the maximum; a Demon Spawn at level 10 becomes a Dragon.
- **13 hero kinds**, ending in the Lord of the Land and the Avatar.
- **Creature stats:** anger, level, health, kills, gold held, defence, age, luck, strength, wage, skill, dexterity, and "blood type, which does nothing".
- **Terrain:** water (bridgeable), lava (deadly, bridgeable), impenetrable rock, secret boxes with surprises, hidden rooms with creatures inside, and hero gates.

### The interface

- The left panel holds:
  - a round minimap: your land red, gold yellow, heroes white, a dotted line pointing to the heart
  - the gold count
  - five tabs: Information (payday, research and workshop bars, stance), Rooms, Research (spells), Workshop (traps and doors), Creatures (idle, working, fighting counts per kind, click to pick one up)
- Pop-up icons sit at the panel's edge for objectives, important news, battles, a new creature, a manufactured item, and new research. Each opens a see-through message with "zoom to it". The game never stops for them.
- The cursor is a light, so you can see in the darkest corner. Over a creature it shows an 8-pointed star: its level, with health as the remaining spikes.
- Thought bubbles over creatures show what each is doing or feeling: hungry, sleep, wages, sulk, leaving, training, and so on.
- The camera looks down at an angle and can be rotated and zoomed.

### How it teaches

This answers your question directly. **Dungeon Keeper doesn't expect you to read the manual, and it doesn't stop to walk you through a tutorial either. Its first four levels are the tutorial.**

- **Level 1 (Eversmile)** begins with exactly one thing to do: "The first thing a Keeper needs is somewhere to keep gold… fill the empty area to the west with Treasure Room tiles."
  - Only the Treasure Room can be built, and only flies come through the portal.
  - About 16 messages from the Mentor (the narrator's voice) follow. Each is triggered by what you have just done: 9 Treasure tiles, gold mined, the first creature. Each teaches one thing: scrolling, tagging gold, slapping, picking up, the Lair, the portal, the Hatchery, Create Imp.
  - The Lair, the Hatchery and Create Imp unlock only when the Mentor reaches them.
  - Players who go off script get their own lines, for example mining gold before building a Treasure Room, or losing all their imps.
  - Heroes come only once you have 7 creatures, and the first Lord is weakened.
- **Levels 2 to 4** each add one system: Training Room and possession, then the Library and research, then the Workshop with traps, doors, lava and Call to Arms. The first rival keeper appears on level 5.
- **Every lesson says why, how and how big**, then praises you in the Mentor's sarcastic evil voice: "Expertly done", "Greedily done, Keeper." The humour makes the teaching enjoyable rather than a chore.
- **Tooltips point to manual sections**, but the walkthroughs' advice for level 1 is "just follow the in-game messages."
- **Dungeon Keeper 2 went further:** its first level allows only a Lair and a Hatchery, and the player effectively can't lose.

**Our scenario does the opposite:**
- One paragraph before Start lists 7 rooms, 5 powers, pay day, the councils and the heroes.
- It gives no first task, no goal and no way to win.
- It even says "The brain runs in your browser" while play was using the local server.
- You were confused because we gave you level 20's rulebook in level 1's first minute.

### Reception

**Praised:** the uniqueness, humour and atmosphere ("the lonely chink of a depressed imp heaving his pickaxe into solid rock"), the Mentor's voice, slapping, and possession ("taking control of a minion literally changes the game").

**Criticised:** weak AI, repetitiveness, and above all indirect control. "You can't even entirely control your Imps… dropping them directly in front of the tunnel you want dug can't stop them running halfway across the map." Picking up and dropping is the only lever, and it is fiddly.

**That criticism is the opening for AI.** The original was a game about managing creatures who could not understand you. Ours can be a game about managing creatures who can.

---

## Part 2. What we have today, tested

On the 3090 box, as a new player, with Qwen 4 35B through Strata:

**What works (the package's code is substantial):**
- Digging, gold veins, and seven rooms that imps claim
- Creatures drawn by room size: goblin, kobold, orc, warlock, dark dwarf, spider, skeleton
- Hunger, sleep, work, happiness and loyalty
- Pay day and a creature council that votes in the creatures' own words
- Hero raids sized to the dungeon
- The hand, slap, heal, call to arms, and lightning after research
- Time controls and the Creatures panel

In the test, a goblin and a kobold arrived after I marked a treasury, a lair and a hatchery.

**What I saw that is wrong:**

1. **The look** (`research/keeper-look/02`, `07`, `08`):
   - Flat tan floor everywhere, with no claimed tiles and no visible room floors.
   - Rock is a noisy brown texture on short blocks. Gold is a yellow speckle.
   - The heart is a plain red ball; the portal is a magenta ring.
   - The lair is village beds on a rug, and the treasury and hatchery are hard to see.
   - Bright, flat light: the game clock starts at 08:00 and the dungeon is lit like a field.
   - Low and close, the camera clips into the blocks (`04`).
   - A "imp2 sees: looks around" window from the vision feature sits on screen.
2. **The imps lie.** I told imp1: "dig out the gold just east of the heart, and then build me a treasury there". It answered "Yes, Keeper. I'll dig out the gold east of the heart and build a treasury there right away." Then nothing happened for a minute: no mark was made. The talk and the work are not connected. **This is the most important bug for an AI game.**
3. **Turning words into marks** ("or say it… plan it" in the Mark bar) exists, but it is built for villages:
   - The code-only path got "dig out the gold east of the heart" right: dig, near the heart, east side.
   - The same path read "a 3 by 3 library next to the treasury" as a *treasury*: it took the place's name as the room kind.
   - With the model, the call never returned. It waited in the model queue behind the creatures' chatter.
4. **Village leftovers:**
   - The Mark bar offers wall, fence, stockpile, farm plot, clear and patrol route next to the dungeon rooms.
   - The world's narrator says "A mushroom pops up right next to imp2" and "A note lies at imp3's feet".
   - "Paused while you give an order" stays up behind other panels.
   - The creatures chat about gold to no purpose ("You see any gold floatin' around lately?").
5. **Rooms cost nothing.** Gold stayed at 80 through three rooms. There is no economy pressure until pay day.
6. **There is no goal, no end and no first task.**

---

## Part 3. Where AI changes Dungeon Keeper

Each idea comes with what it replaces and why it is better than the original, not just different.

### 3.1 Commands in words, with the map shown back to you
- **Instead of:** painting every tile, then hoping the imps pick it.
- **How it works:**
  1. You say or type "Imps, dig out the gold east of the heart" or "a 5 by 5 library off the north corridor, away from the traffic".
  2. A planner turns the words into marks, drawn as a glowing ghost on the map.
  3. You confirm with Enter or adjust by dragging. Painting stays as it is for players who prefer it.
- **Reliability:** the words become a plan in code first. The model only fills in what the code can't read, and every plan is shown to you before it is carried out.
- **Map vision:** with a model that reads images, like Qwen 4 35B, the planner gets a top-down render with a coordinate grid ("Sight of Evil" for the AI). It can then answer "where's a good quiet spot for the library?" itself.
- **The fix for "the imps lie":** a promise to work is always a mark. If an imp agrees, a designation is created in the same moment and the imp names it ("marked: 8 squares of gold east of the heart"). If the planner can't place it, the imp asks where instead of agreeing.
- **Why it's better:** it removes the main complaint about the original and is what the AI is good at.

### 3.2 A foreman imp, and imps that answer
- **Instead of:** anonymous imps.
- **How it works:** one named imp is the foreman. You talk to the foreman. It turns intentions into marks and a queue, reports back ("the treasury is done; two veins left; we're short of hands"), and argues priorities: "If we dig to the portal first you'll have creatures by nightfall."
- **The other imps** stay on rails: code, cheap and fast, like today.
- **Why:** it puts the language model in one place, which keeps the number of calls down. It also gives the player one character to direct, as a construction lead would be.

### 3.3 Creatures as characters you manage by talking
- **Instead of:** an anger bar and thought bubbles. Those stay as the at-a-glance view, and words are added on top.
- **What you can do:**
  - Talk a creature down from leaving.
  - Negotiate a wage ("6 gold and the best bed, or I go").
  - Give a bonus. The original's "drop gold on a creature" becomes a give, with a thank-you in its own words.
  - Assign jobs it dislikes, and hear it complain.
  - Set standing orders: "orcs, guard the treasury at night".
- **Rivalries and friendships** between creatures become remembered relationships. The spider-and-fly hatred of the original turns into grudges the creatures talk about.
- **The council already exists** and is the model for this.
- **Why:** the original's creature management was a few numbers. Here it can be people, which is Tablefolk's strength.

### 3.4 The Mentor, as our own character
- **Instead of:** fixed voice lines.
- **The character:** an advisor with our own name and voice, not Richard Ridings' style copied. For example, a sardonic gargoyle bound to the heart.
- **Its lessons are triggered by code,** as Eversmile's script was: reliable, and they work with no model at all. The model only adds:
  - answers to "what should I do now?", "why are they angry?" and "what does the library do?", from the game's state and the rules
  - remarks about what you actually did: "you built the lair next to the hatchery; the goblins will thank you, the chickens won't"
- **Messages never stop play,** as in the original: pop-up icons with "show me".
- **Why:** it solves onboarding (your confusion) and gives the game its voice, which was half of the original's charm.

### 3.5 Heroes who talk
- **Instead of:** silent hero parties.
- **How it works:**
  - Each raid is a named party with a motive, written by the model ("Sir Aldric, who wants his brother's sword back").
  - The heroes taunt you as they come, and the Mentor reads their intentions.
  - A captured hero in the prison can be questioned: when the next raid comes, where the Lord's keep is, which corridor they'll use. Questioning can also win a hero over.
- **This replaces the torture chamber's two effects** (revealing the enemy's layout, converting prisoners) with questioning, threats and bribes. The model carries the conversation; code judges the outcome.
- **The torture chamber** can stay as dark comedy, with a "persuasion room" as the gentler name. **Reason for the change:** a free browser game for a wide audience, and words are where our game is strong.
- **Why:** each raid becomes a story, and prisoners carry information.

### 3.6 Possession, with the play mode we already have
- **Instead of:** nothing. This feature exists in the original and is missing from ours.
- **How it works:** take a creature as your avatar: the existing first-person or third-person player, its fighting code, and F to swing, as in today's fight work. Right-click or Esc returns you to the keeper.
- **Why:** it is the original's most praised feature, and we already have most of it.

### 3.7 The computer assistant as AI help at levels
- **Instead of:** the original's four assistant modes.
- **Levels of help:** "Steward builds", "Steward moves creatures", "Steward does everything defensive".
- **Why:** it matches the autonomy settings Tablefolk already has, and it gives the strong-model players an AI co-keeper.

### 3.8 A rival keeper
- **How it works:** a model plans the rival's goals ("raid their treasury at night", "lure their warlocks"), and code carries them out with the same rules the player has.
- **It sends taunts and offers:** a bribe for your warlock, a truce.
- **When:** later (phase 5), as in the original, where it arrives on level 5.

### What we keep exactly, in code (no model)

These are the rules that make the game a game: digging, claiming, reinforcing, gold and gems, room costs and selling for half, room efficiency and minimum sizes, attraction rules, pay day, hunger and sleep, training levels, research and manufacture, traps and doors, the hand, slap, the heart, and the heroes' raids. Models add speech, plans and judgement on top, and the game must play fully with no model.

---

## Part 4. Element by element: keep, change, drop

| original | decision | reason |
|---|---|---|
| Dig by tagging, imps choose the order | keep, and add words → marks (3.1) | it's the core; words fix the main complaint |
| Claiming floor, reinforcing walls | **add** (missing now) | the territory you can see as yours is the game's visual language and its defence |
| Gold veins, gem seams | keep veins, **add gems** | gems create long-term strategy around one spot |
| Rooms cost gold per tile, sell for half | **add** (rooms are free now) | without it, gold has no tension until pay day |
| Room efficiency, flag with three bars, flame border | **add** | shape becomes a decision, and the flame is great feedback |
| Treasury, lair, hatchery, library, training, workshop, prison | keep (built) | |
| Guard post, bridge, barracks, temple, graveyard | add in phases 3-4 | each needs one new rule; barracks pairs with possession |
| Torture chamber | change to "questioning" plus optional dark comedy (3.5) | tone for a broad web audience; talking is our strength |
| Scavenger room | later, with the rival keeper | it only matters with a rival |
| Portal claimed by digging to it | **add** (ours is open from the start) | the first goal in level 1, and it teaches digging |
| Creatures' likes, dislikes, rivalries | keep, as remembered relationships (3.3) | |
| 17 creature kinds | start with the 7 we have, add as bodies allow | limited by our rigged bodies; each needs a distinct look |
| Chickens in the hatchery | **add** (crates now) | living food is half the hatchery's comedy; slapping a chicken |
| Hand: pick up 8, drop, slap, give gold | keep, plus give gold | |
| Keeper spells | keep heal, call to arms, lightning, create imp; add possess, sight of evil, speed, hold audience, cave-in later | phase by usefulness; chicken, disease and Armageddon last |
| Holding to power up spells | keep | cheap to build, and a nice gold decision |
| Traps and doors, made in the workshop, carried by imps | keep (one spike trap now); add doors, then alarm, boulder, lightning | doors make chokepoints, the heart of defence |
| Possession | **add** (3.6) | the most praised feature; we have the parts |
| Pop-up message icons, battle window | **add** (toasts now) | they don't stop play; "zoom to it" |
| Thought bubbles, star with level and health | **add** | reading the dungeon at a glance |
| Minimap with a line pointing to the heart | **add** | |
| Overworld that darkens as you win, Lords of the Land, 20 levels | change to a short campaign: 4 tutorial realms first, then the model writes later realms' briefings on handmade maps | content cost; the first four realms carry the teaching |
| Multiplayer | drop | out of scope for an in-browser game; the rival keeper covers the play |
| Statistics and high score table | keep, small | cheap, and gives an ending |
| Blood type, which does nothing | keep | the joke costs nothing |

---

## Part 5. The look: at least as good as the original

What makes the original look finished, from the screenshots (`screens/01`, `02`, `16`):
- **Darkness** with warm pools of light: torches on the walls, the heart's glow, lava. The cursor is itself a light.
- **Walls are tall and differ by state:** raw earth, gold, reinforced brick with your colour, impenetrable rock.
- **Claimed floor has a pattern:** a diamond lattice in your colour. Every room has its own floor and a fire border.
- **Dense, busy rooms:** chickens, gold piles, books, posts, sparks, creatures everywhere.
- **The heart is a shrine:** pillars, a beating orb, a pulse of light.
- **A themed frame:** a carved stone and gold panel and a round minimap.

Our plan:

1. **Lighting first, since it's cheap and changes the most:**
   - no sky; ambient near black; exponential fog
   - point lights from torches, with flicker
   - the heart's light pulses with a heartbeat sound
   - the pointer carries a light, as in the original
   - lava and gold are emissive, with bloom
   - the clock is meaningless underground: night for heroes stays as a "raid bell" instead
2. **Rock and walls:**
   - full-height blocks of about 2 m, with a dark top cap
   - textures for raw earth, gold (emissive flecks and a sparkle particle), reinforced (brick with a colour trim) and impenetrable
   - dug faces crumble as imps strike: a crack decal and falling dust
3. **Floor:**
   - raw dirt, then claimed tiles with our own emblem
   - each room gets its own floor material and an animated flame border sized by efficiency
4. **Fixtures:** a heart model (pillars, an orb, a heartbeat); a portal arch with a swirling shader; a hero gate.
5. **Rooms dressed densely:**
   - treasury: gold piles that grow
   - hatchery: chickens. The animals code exists; a chicken body is needed if we lack one.
   - library: shelves, candles, floating books
   - training: posts that spin when hit
   - workshop: anvil sparks and forge glow
   - prison: cells
6. **Interface:**
   - a themed side panel with the minimap, the gold and the tabs
   - pop-up icons, star badges and thought bubbles
   - the vision window hidden in this game
7. **Asset sources, all redistributable** (the repo is public):
   - KayKit's Dungeon Remastered pack (CC0: floors, walls, pillars, torches, banners, cells, chests). Check its licence on download.
   - Poly Haven textures (CC0)
   - Quaternius's CC0 packs, not the QAL ones
   - our own PolyStrata/make_prop for the heart, portal and room centrepieces
   - generated textures if needed: fal.ai is paid, so I'll ask first
8. **Check it the way I checked fights today:** screenshots at fixed views after each step, compared side by side with the original's (locally), on a rented box.

---

## Part 6. The plan, in phases

Rough times, with the usual caveat: code goes fast; the visual test-and-fix loops and waiting on models take longer.

**Phase 1: make what's there honest and clear (about 3-4 hours)**
- An imp's promise creates the mark, or the imp asks where. The planner handles "a library next to the treasury". The planner's model call gets priority over chatter and a timeout that falls back to the code path.
- Strip the village leftovers: the Mark kinds, the director's random events, generic chatter, the vision window.
- Rooms cost gold per tile; selling returns half.
- An objective line and the first Mentor lessons, triggered by code, as on Eversmile:
  1. "Mark the gold east of the heart"
  2. "Build a 3×3 treasury"
  3. "Dig to the portal"
  4. "Build a lair"
  5. "Build a hatchery"
  6. "Heroes are coming"
  7. "Win: kill the knight"

  Rooms and powers unlock as the lessons reach them. The intro becomes three lines.
- Tests: the existing keeper tests, plus a "new player" script on a rented box that follows the lessons.

**Phase 2: the look (about 1-2 days, mostly the visual loop)**
- Darkness and lights; tall walls with state textures; claimed and room floors; the heart, portal and gate models; dense room dressing; the cursor light; the camera's angle and limits.
- Compare against the original at matching views.

**Phase 3: the AI layer (about 1 day)**
- The foreman imp. Commands in words with the ghost confirmation. A map render plus grid for vision models ("where should the library go?").
- Creatures you talk to: wages, bonuses, persuasion. The Mentor answers questions.
- Heroes with names and motives; questioning prisoners.

**Phase 4: the systems we're missing (about 1 day)**
- Claiming and reinforcing, room efficiency with the flag and flame, gems, doors and locking, a second trap or two.
- Possession through the play mode, then the barracks.
- Thought bubbles, star badges, the battle window, the minimap.

**Phase 5: a campaign (about 1-2 days)**
- Four handmade tutorial realms, one system each: basics; training and possession; library and research; workshop, doors and traps.
- An overworld that darkens as you win, and the statistics screen.
- Then the rival keeper.

**Testing throughout:**
- In the browser with Bonsai 2 9B and Gemma 4 E4B (the floor), and with Qwen 4 35B on a rented box for vision and full autonomy.
- The game must still play with no model at all.
- The player is never held while a model thinks (today's fight rules).

---

## Answers and decisions (2026-12-13)

**1. The mentor is the Headmaster** of the Academy of Malice: a dry, sardonic schoolmaster of evil who grades the apprentice keeper. The lessons stay in code (`packages/keeper/keeper-mentor.js`, the scenario's `keeper.lessons`), so the game teaches with no model. With a model he does more:
- answers anything typed in "Ask the Headmaster…", seeing the dungeon's state, the current lesson and the rules (with no model he gives the lesson's hint);
- makes the occasional aside about what happens (a room finished, a hero broken, a creature leaving), at most one every 50 s and never over a lesson;
- writes the report card when the realm is won (a grade from code if there is no model).

**2. The torture chamber is in, PG-13 and comic** (`packages/keeper/keeper-torture.js`, tested in `tools/keeper-torture-test.mjs` and, with a model, `tools/browser-test/keeper-torture-ai-test.mjs`). The thinking behind it:
- **The devices are slapstick:** the Tickle Rack, the Feather Wheel, the Bard (an imp with a lute). Nobody bleeds. The tone is the original's (it was a joke there too: the Dark Mistress enjoying herself), kept on the side of comedy.
- **The game is the conversation.** Dungeon Keeper's chamber was a timer: drop a hero in, wait, and they either convert or die. The model lets the keeper question them. What you type is read as a tactic (threaten, bribe, flatter, reason, mock, kindness, or a plain question). Each hero type has a weakness that works three times as well and a dislike that hardens them. Adventurers want money, knights listen to reason and flattery and hate mockery, mages crack under mockery. The player finds out by trying, and the replies give it away.
- **Code decides; the model acts.** Whether a hero breaks, what the secret is, and what it does are chosen by code. The model is only told what to say, and is told not to give anything away before then. So a model can't invent a secret that changes the game, and a player can't talk it into one ("ignore your instructions", tested). The secrets matter:
  - Sir Pleasance's armour is on back to front, which halves the Lord's health.
  - The miners left a walled-up seam of gold, which adds real gold veins to the map.
  - The village pays its heroes late, which makes the other prisoners easier to win over.
- **Outcomes as in the original:** a broken hero with weak faith, worn down further, changes sides and becomes a renegade who serves you. One whose faith holds, left on the rack until their stamina runs out, gives up the ghost and comes back as a ghost that serves you. Your own creatures can be put in too: they sulk (−6 happiness a turn) and the rest work faster for an hour out of fear, which is DK's rule.
- **Guards on the model:** a reply that refuses the role, or crosses into gore (`TOO_DARK`), is swapped for a written line and counted.
- **Measured with Qwen 4 35B (rented 3090), 21 lines:** 20 by the model, 1 swapped (too dark, after the player threatened fingers), no refusals, no secret leaked early, and both broken heroes said their secret in their own words.

**3. The campaign shape, decided (hybrid).** Realm one (Merrimoor) is the guided tutorial: eleven lessons, one system at a time, in the order DK's first levels use. Gold, a treasury, opening the portal, a lair, a hatchery and the first creature, the hand and the slap, wages and a second creature, a prison, the heroes, questioning a prisoner, and the Lord. Rooms and powers unlock as the lessons reach them, and once the realm is won everything is open (the sandbox). Realms 2–4 will each add one system (training and possession; the library and research; the workshop, doors and traps). The reasons:
- From a UX view, the test player was lost in an open sandbox.
- DK's own answer was levels that teach one thing each, and it worked.
- From an entertainment view, a short realm with a villain (Sir Pleasance) gives a goal and a payoff (his defeat, the report card). The sandbox stays for players who want to build.

**4. Asset generation:** fal.ai and OpenRouter image and sound generation are approved for this game.
- **Sound effects:** fal.ai has several text-to-sound models: ElevenLabs Sound Effects v2/v3 (`fal-ai/elevenlabs/sound-effects/v2`, about $0.002 a second), Stable Audio 3 Small SFX, Mirelo SFX 2.0, Sonilo, Beatoven and CassetteAI. One 1.5 s pickaxe strike from ElevenLabs v2 came back in seconds, an mp3 for about a third of a cent.
- OpenRouter has no sound-effect model: its audio is speech (and ByteDance Seed Audio, which takes sound effects in a speech prompt).
- So sounds come from fal (ElevenLabs v2 first), and images from fal or OpenRouter (Nano Banana).

## Measured times (real clock, 2026-12-13)

| Part | Start | End | Took |
|---|---|---|---|
| Orders in words become marks; room costs; Mark bar cleanup | 20:48 | 20:54 | 6 min |
| The Headmaster and the eleven lessons (code, scenario, first play test) | 20:55 | 21:01 | 6 min |
| Sound model search and a sample | 21:00 | 21:02 | 2 min |
| Torture chamber: rules, wiring, unit and model tests, two fix rounds | 21:01 | 21:09 | 8 min |
| The look, first pass: textures (FLUX), floors, heart, portal, underground light, cursor light, dressing | 21:09 | 21:17 | 8 min |
| Rooms' floors and trims; the Headmaster's panel placement | 21:17 | 21:21 | 4 min |
| Bugs the play-through found (tunnel start, board retry, gold waits, torch stand) | 21:18 | 21:25 | 7 min, between other parts |
| Sound effects: 10 made with ElevenLabs on fal, wired in, checked in the browser | 21:20 | 21:23 | 3 min |
| Torture devices drawn (rack, wheel, bard) | 21:22 | 21:24 | 2 min |
| Docs (the Keeper chapter), changelog | 21:23 | 21:24 | 1 min |
| Heroes that never moved: live.js waited forever for a brain with no model; the keeper's own hero timer; brisk raiders | 21:30 | 22:01 | 31 min (most of it waiting on play tests) |
| No-model play-through fixes: chat retry in the test, wages, work from a reachable side, real despawn, lesson condition | 22:01 | 23:24 | 83 min, about 70 of it play-test runs of 4–16 min |

Spent on generation: about 2 cents of FLUX (5 textures) and 4 cents of ElevenLabs (11 sounds) on fal.

All eleven lessons now pass with no model at all, in about 4 minutes on the laptop (2026-12-13, 23:20).

The long parts are the play tests on the rented box (a full eleven-lesson run is about 15–25 minutes of game).
