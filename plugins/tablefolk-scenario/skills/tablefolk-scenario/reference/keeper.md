# Apprentice of Malice (`packages/keeper`)

A dungeon management game made only of content on the God and dungeon
foundations ([api.md](api.md#powers-resources-designations-demands-weather),
[living.md](living.md#marks-orders-and-demands-the-players-say)), the dungeon
twin of the God game ([god.md](god.md)). `scenarios/keeper-lair.json`
("Apprentice of Malice") plays it: you are a pupil of the Academy of Malice,
and the dungeon is your graded examination.

**Names on the screen and in the code.** The code, scenario fields and saves
keep their first names; `packages/keeper/keeper-words.js` has what players and
models read. Orders and promises understand both.

| in the code | on the screen |
|---|---|
| `heart` | the furnace |
| `lair` | dormitory |
| `hatchery` | canteen |
| `training` | gym |
| `prison` | lost property office |
| `torture` | detention room |
| `hero_gate` | front gate |
| `call_to_arms` | Assembly (🔔) |
| `mistress` | the Matron |
| the council | the staff meeting |
| the Lord | the Inspector, from St Merrimoor's School for Heroes |

## How it plays

The keeper has no body (`"player": { "avatar": false }`): the camera starts
high over the furnace (drag slides it, right-drag turns it, the wheel zooms, W A S D or
the arrows move; the compass turns north up; a click on rock does nothing:
`keeper-camera.js`), and the player acts through the power bar at the bottom left,
where a button appears once its lesson has come:

- **⏸ Pause / ▶ Go on** and **×1 / ×2 / ×4** (time, as in the God game).
- **👹 Staff**: everyone in your service (kind, level, wage, a happiness
  bar, on strike or leaving, what it is doing; 👁💬 looks at it and makes it the one you
  talk to), the kobolds, and a
  line for the dungeon: the rooms and their sizes, gold and how much the furnace
  and treasury hold, the wages a pay day, the next pay day (or what is owed),
  research, traps ready, the furnace's health. ✕ beside a room takes the room away and
  gives back the gold it cost.
- **▦ Mark**: the core Mark tool with the package's kinds: **dig** (drag over
  rock: the glittering squares are gold veins) and the seven rooms (drag over
  open floor), and **trap**.
- **💰 Pay wages** (while a pay day is open), **👇 Drop** (while the hand
  holds someone), **🏳 Call off** (while a assembly stands).
- **The powers** (below), paid in gold.

### Job notices: `"keeper": { "adverts": true }`

With `adverts` on, rooms no longer bring creatures by themselves: a notice by the portal does, and each applicant is interviewed.
Without it (the default) creatures arrive hired, as before.

- **📌 Notice** (the button needs `"unlock": ["notice"]` in a lesson, or no lessons): free words or a ready-made one. Kinds named
  or hinted at ("big brave fighters", "clever"), a sum of gold and promises (good food, a bed of their own, no cold water, wages on
  time, a gym, a library, a workshop, no heroes) are read by code; a model reads a notice code finds nobody in. "No goblins" bars
  them. The Headmaster's dull notice hangs there at the start and brings whom the rooms attract.
- **Who comes:** someone the notice asks for, if the gold is enough for their kind, now and then whom a new room attracts; only
  with a free bed, a canteen and no raid. More gold brings experienced, sturdy, loyal staff; little gold brings grumblers and big eaters.
- **The interview:** a card (or talk to them): offers, questions ("why did you leave your last job?" lets their trait slip), promises
  (each lowers the price and is remembered; a question promises nothing, and "no promises" takes them back, with the price), manners (each kind likes one tone and hates another). Three dots of patience.
- **Afterwards:** the agreed wage is owed every pay day. Promises are settled within half a day: kept +8 happiness, broken -18, and they
  say so. 👹 Staff shows each one's trait and promises.
- Lesson counts: `{notices}`, `{hired}`, `{interviews}`, `{promisesKept}`, `{promisesBroken}`.

The furnace (`keeper-furnace.js`) shows its health in its face: a grin and orange embers when whole, drooping lids, a
sullen red fire, soot and a wheeze when hurt; it chews when a kobold brings it gold.

The HUD shows **Gold** and the **Furnace** (its health; at 0 the dungeon falls:
the flag `keeper_fallen`).

## The rock and digging

Every wall of the map is rock, drawn as solid blocks (the walls the game keeps
for paths and sight are inside them). The grid letter `g` (with `"legend":
{ "g": "wall" }`) is a **gold vein**, drawn glittering; the grid's outer ring
is the edge of the world, drawn darker, and cannot be marked. Mark **dig** over
rock (the Mark tool leaves out what is not rock and the edge); the kobolds take
the squares nearest first, but only ones with an open side to stand on (the
kind's `ready`), so a deep tunnel is dug from the mouth in. Rock takes three
blows, a vein four; a vein gives the kobold 30 gold, which it carries to the
nearest treasury square, else to the furnace. The heart holds 100 gold, every
treasury square 40 more; gold that does not fit is lost (a toast says so).

**The kobolds' turns are the keeper's own** (`koboldTurns`, about two seconds each, `live.js` only asks `impTurn`): in the world's round each waited for
everybody else. `tablefolkKeeper.marksNow()` has `still`: seconds since anything really moved at a mark.

**Marks are watched** (`watchMarks`, each second): the square of a kobold who died or hangs on the crane goes free at once, and a mark with free
hands and no progress for 12 s is handed out again. What keeps a mark waiting for a reason (no gold, no trap ready, rock nobody can get at,
a raid, all hands at something more urgent) is left, and said when asked. `tablefolkKeeper.marksNow()` lists each mark, who is at it, why not, and for
how long nothing moved; `tablefolkKeeper.stalls()` the times it had to step in.

## Rooms

Mark a room over open floor (dug squares, the cavern; not rock, another room,
the furnace, the portal or the gate). The kobolds claim it square by square (its
floor laid); when the last square is done the room is a place (`dormitory`,
`canteen 2`...; its kind stays `lair`, `hatchery`), lit, and furnished on every other square so the paths stay
open:

| room | furniture | what it does | draws (squares) |
|---|---|---|---|
| dormitory | beds (two squares long) down every other column | a bed for each creature; no free bed, no newcomers | goblins (9) |
| canteen | crates and barrels of food | a meal for every 2 squares, one back an hour for every 3 squares | (needed by all) |
| treasury | gold piles as it fills | 40 gold a square | gnolls (9) |
| gym | dummies | training: a session every game hour at a dummy, 1 gold and 1 xp; levels 2-5 at 4, 10, 18, 30 xp (+3 health, +25% wage each) | orc warriors (9) |
| library | bookcases, lecterns | research: a session every 45 game minutes, 2 points per level; 20 unlocks ⚡ Lightning | warlocks (9) |
| workshop | anvils, workbenches | crafting: a session every game hour, 1 point per level; a trap every 6 | dark dwarves (9) |
| lost property office | cages, chains | a hero struck down is dragged here (one per square) and, collected by nobody for half a game day, is enrolled as a pupil (Enrolment, below) | spiders (6) |
| detention room | chains; a device beside each captive | questioning prisoners (below) | the Matron (9) |

Rooms cost gold a square as the kobolds claim them (dormitory 3, canteen 3, treasury 2,
gym 4, library 5, workshop 5, lost property 4, detention 6); short of gold, the kobolds
wait and a toast says so.

## Orders in words

Type to a kobold (or into the Mark box) what to dig or build: "dig out the gold
east of the furnace", "a 3 by 3 library next to the dormitory", "dig a tunnel to the
portal", "a big treasury west of the furnace". Code reads it first
(`readOrder` in `packages/keeper/keeper-plan.js`), and a model only when code can't. A room
may be told by what it is for ("somewhere to keep the gold"), a place by how it looks
("the purple swirly thing") or what is done there ("next to where we eat"):
`keeper-words.js`. Tunnels and rooms start only from ground joined to the furnace.

- **What you type goes to whoever the box names.** Only a name at the start of the line changes that: "Headmaster, ...", "Hester, ...", or staff ("Grub and Yip, hide in the canteen and
  ambush them", "tell Webb and Mogg: guard the treasury"), and then each of them hears it. A box that opens by itself takes neither the keyboard nor the line.
- **A place is shown before it is marked** (`keeper-show.js`): an order that names a place or a size glows on the map with its size and price, and the camera goes there. ✓, a click on
  it or "yes" takes it; dragging it, clicking other squares, "further north", "two to the left", "bigger", "other side" move it; ✕ drops it. Left alone for 9 s it is taken, but only
  when it keeps everything that was said; else it waits. An order without a place goes ahead at once. The kobold's words are made from the squares (`describe`).
- **Who reads the place** (`keeper-place.js`): with `acting()` `strong` the model gets a text map (rooms, rock, gold, what is cut off, the passages and what they join, marks) and answers
  with jobs in columns and rows, or a question; code checks that they can be built and reached, and sends them back once with the reason. Otherwise the word rules (`rulesOrder`) read it, and
  any word they do not know makes it wait for a yes. `keeper-spot.js` finds the spot for them: the words give wishes (a part of a place: "the top right bit of the cavern"; a side of
  another: "left of the portal"; a size), and of all the rectangles that can be built the nearest to them is taken; it also puts misspelt names right, says "it" by its name, splits a line
  into its jobs, and finds the gold that touches what is named. Tests: `node tools/keeper-spot-test.mjs`, `tools/browser-test/keeper-place-game-test.mjs`. The orders of strangers: `tools/qa/orders/`. Measure: `tools/qa/place-eval.mjs` (`--rules` or `--url=`), pictures for a judge with `place-dump.mjs`, `place-draw.py`, `place-sheets.py`; `place-compare.mjs` holds two readings against each other without a judge.
- **The whole line is read first** (`keeper-ask.js` `readLine`): two orders in one line (both are done), a trap ("something nasty in the
  corridor by the gate": set on the way from there to the furnace, by the workshop's stock), a nudge ("what are you waiting for?", "how is
  the library coming along?": answered from the marks), and whether the line *may* be an order. If it may and nothing was understood, the
  kobold says that nothing is marked and offers the likeliest work as one click: what the nouns say, else what the Headmaster's question
  asks for. Only plain talk is answered by the model, and a reply that sounds like a yes to work (`agrees`) is not said.
- **A yes is spoken only after the marks exist.** A reading that is not certain gets a
  question back ("I don't know the flumph down here. Where do you want the treasury?") or a
  proposal with its price and Yes / No buttons. What a kobold cannot read as work, and the
  model answers with a promise, is owned up to instead.
- **Saved at once**: a hire, an arrival, a death, a promise, a prisoner freed, turned or talking, and a defeat; the rest within 15 s. A visit on its way or in full swing is in the
  save (`raid`) and goes on after a reload, with everybody's health.
- Where the player runs a decision model ([living.md](living.md), "Quick decisions"), staff with a hero within 7 steps choose for themselves: attack one,
  help a colleague, go to the furnace, run, take no notice; the unhappy ones do not die for the boss. The assembly bell and what somebody promised come first.
- **What cannot be kept is said first**: "nine beds right below the dormitory" with no room there gets what does fit, where, for
  how much, and Yes / No; nothing is marked before the yes. "Wherever it fits" is a place. A moat, a tower or anything with custard in it is refused.
- **Undo**: "undo that", "wrong room", "never mind" within a minute, or the "Take it back"
  button: the marks go, and the gold paid comes back.
- **Taken back, put first, meant otherwise** (`keeper-change.js` `readChange`): "forget the library", "only gold", "drop everything and...",
  "a canteen instead of the library", "the library can wait, gold first", "no, the other one", "I said the top left corner", "make it bigger".
  The marks change first, and the answer tells what came off, what gold came back and what was marked instead. A room that stands is taken down after a yes.
  A bare "no" gets a question. The Mark box reads them too.
- **Is it being done?** is answered from the marks at that moment: who is at it, how far it is, or why nobody is; a free kobold then goes itself.
  "We are on it" is never said of work that nobody does.
- **After something was struck off**: "put it back", "finish it then", "carry on, but not the gold" mark it again (`struckOff`). "Just Snag on it, the others can
  finish the library" hands the kobolds out (`readHands`, `handsMany`); "make the library 4 by 4" resizes what is marked; "move the canteen next to the dormitory"
  asks, builds the new one first and takes the old one down after. "Who is on what?", "how much gold?", "which traps have we got?", "what does a library do?" are
  answered by code from the marks (`facts`). When part of a line was not understood, the kobold says which part.
- **Not there, and against what** (`keeper-where.js`, `node tools/keeper-where-test.mjs`): "not next to my gold", "far from the beds" keep two squares between; "up
  against the north wall" is a room along that side of the cave. Said after a proposal ("no, not next to ...") they change that proposal. "Build one there"
  is the room last spoken of, else the one the Headmaster's question is about.
- **A question beside an order** ("who are you, anyway? oh, and dig to the portal") is answered as well, after the order.
- **Corners and middles**: "in the top left corner of the cave" is that corner, or the nearest to it that fits (the cave is round), or the kobold says what stands there and what would fit. The
  squares a kobold asks about are drawn until it is answered.
- **Who is spoken to**: the one picked, or the one a line starts with ("Grub, ...", "Prudence, ..." for Prudence Pike). An order for
  picks given to one of the staff is passed on to the nearest kobold. The
  talk log over the chat box keeps the last lines, your own too (`keeper-talk.js`).

## Asking a creature: promises it keeps

Type to any creature (or a kobold, for work that is not digging or building) in
your own words. What it agrees to it does, and goes on doing until it is done
or you call it off; asked for what it cannot or will not do, it says so and
promises nothing.

| ask for | e.g. |
|---|---|
| guard a place or someone | "keep an eye on the portal", "don't let anyone near my gold", "protect mogg": stands there, fights heroes who come within 7 squares |
| follow | "stick with grub", "follow me" (where you look: the keeper has no body) |
| go and wait | "wait by the portal until I say" |
| patrol | "walk back and forth between the treasury and the dormitory", "patrol the dungeon" |
| fetch, carry | "bring grub something to eat", "take the skull to the furnace" |
| train, study, craft, sleep, eat, dance, take it easy | study is for warlocks, crafting for dark dwarves |
| heroes | "if a hero comes, protect the furnace", "attack them when they come", "stay out of the fighting" |
| one after the other, for how long | "eat, then guard the furnace", "for two hours", "until the heroes are gone" |
| carry words | "go and tell Grub a joke", "say sorry to Yip", "tell Gorza that supper is ready": goes there, says it, and is answered |
| leaving off | "stop", "never mind", "don't guard the furnace", "go back to work" |

- The words become a small task record (`packages/keeper/promise-core.js`): code
  reads clear words, the model the rest, code checks that it can be done (a way
  there, a room built, food in the canteen), and the answer follows from that.
  With no model the clear phrases work, with written answers.
- A promise made in free talk ("The heart looks lonely." "I'll guard it!") is kept too.
- Hunger, sleep, the staff meeting and a assembly come first; it goes back to its
  task afterwards. A raid interrupts tasks that are not about heroes.
- A creature on strike, badly unhappy, or unpaid and sour says no, or asks for its wages.
- The label under a creature (point at it, or select it) and the 👹 Staff
  panel show the promise, with a button to call it off. Promises are saved.

## Plans of their own (a brain that acts)

**Switched off for now** (`window.tablefolkSchemesOn = true` or `?schemes=1` turns it on, for work on it).

With a brain measured to do what it says (the This device pane's "acting": middle or strong; Gemma 4 12B, Bonsai 2.5 27B),
the staff, the prisoners and now and then a kobold want things for themselves. With a smaller brain, or none, the game
plays without this.

- At a quiet moment one of them makes a plan out of something that happened to it: a bucket of cold water, wages not
  paid, a broken promise, what you said to it. It has an aim and two to five steps: take (pies, gold, your bucket, the
  wage book...), put, give, say, talk somebody into helping, ask you for something, pin up a note, balance the bucket
  over a path, spill custard, dig a hole, stand guard, make a show of it, refuse to work, a shoving match, let a prisoner
  out; a prisoner may try to escape.
- You see it: a purple line under the objective ("👀 Grub: carrying 4 pies under one arm"; click it to go there), eyes over
  its head, the things themselves lying about.
- Talk to it. It answers knowing what it is really up to, and may own up or lie badly. "Stop that and put it back" always
  works. Offer gold and it may drop the plan. What it asks you to your face is answered with Yes or No, typed or clicked.
- Limits: one plan at a time; none in a raid, a staff meeting or while you talk; at most 12 gold and never more than a
  tenth of what you have; one pie always stays; everything taken is found by a kobold some minutes later and put back; the
  bucket is back on its hook when heroes come; nobody is hurt. While the bucket is gone, so is the cold-water power.
- A plan that came off, or that you stopped, is mentioned at prize-giving.

## The Headmaster: lessons

`"keeper": { "realm": "St Merrimoor's", "unlocked": ["dig"], "lord": { "name": "Sir Pleasance" }, "lessons": [...] }`
turns a realm into a guided one (`packages/keeper/keeper-mentor.js`). The
Headmaster of the Academy of Malice gives one lesson at a time. The lesson line
is at the top (click it to read the lesson again), with his message at the
bottom and "👁 Show me". With voices on he speaks his lines (`keeper.voice`, a voice id such as `"pack:wizard_m"`; the library's `pack:villain_m` by default; the Keeper's Lair carries its own, `pack:headmaster`, in its `voices`). Rooms and powers unlock as lessons name them, and all
of them unlock when the last lesson is done. A lesson:

- `id`, `say` (his words), `goal` (the line; `{veinsDug}`, `{rooms.lair}` fill in), `done` (a condition), `praise`, `hint` (after `hintAfter` seconds, default 150), `show` (a place id, `vein`, `creature`, `heroes`, or `[x, z]`), `unlock` (room kinds and powers: `hand`, `slap`, `heal`, `call_to_arms`, `lightning`).
- `after` (seconds to wait first); `start: { "raid": { count, who, name, names, hp, announce, lord, warn, warning } }` sends heroes as it begins (`hpEach`: health per creature in your service, from 60 up to `hp`; `names`: an id for each; `warn` seconds of countdown first, with the camera at their gate and `warning` as the line; the Headmaster keeps his messages until the raid is over; `lord: true` marks the realm's Lord: he blows a whistle at two thirds and one third of his health, and creatures within 6 squares stand to attention for 8 s, and `warn` is 90 s at least: time to lay a trap, heal and place guards; `warning` is said in the last 12 s).
- `lend`: the gold is made up to this much as the lesson begins, when there is less. `{captive}` in `say` and `goal` is the prisoner's name.
- `skip` (a condition) with `skipSay`: passed over when it can't be done (no prisoner to question); `skipFreed` is said instead when the player let one go.
- Conditions: a stat, a comparison, `&&` and `||`, e.g. `"rooms.treasury >= 9 && creatures >= 1"`. No code runs. The stats: `veinsDug`, `goldDug`, `dug`, `rooms.<kind>`, `creatures`, `gold`, `heart`, `portalOpen`, `arrived`, `left`, `slaps`, `drops`, `lifts`, `paid`, `missed`, `councils`, `heroesDown`, `lordDown`, `secrets`, `converts`, `ghosts`, `captives`, `prisoners`.

**After the exam: the term** (`"keeper": { "term": {...} }`). With it the dungeon has a next goal after the last lesson; without it play is free.

- `say`, `aims` (tasks, written like lessons; `gift: { gold, say }` pays for one), `end` (`title`, `say`: the closing card), `free` (the banner afterwards).
- `visits` (raids as in `start.raid`, with `say`, the Headmaster's word about them), `first` and `every` (seconds at ×1 until the
  first and between them), `warn`. They grow with their number, then repeat; none come to a dungeon with fewer than two creatures (`empty` is said).
  Each one seen off pays hat money. If the furnace goes out, it is lit again for a price.
- More stats: `visits`, `freed`, `turned` (converted or freed), `bossDown`.

With a model, he also answers "Ask the Headmaster…", seeing the dungeon, the
lesson and the rules. His asides about events (at most one a minute) and
the report card are written lines: code picks two or three things that happened in this game (`keeper-mentor.js` CARD, from the
diary in `keeper.js`). With no model, the lessons
and hints still run, and a question gets the lesson's hint.

## The detention room

PG-13 and comic: the devices are the Tickle Desk, the Feather Wheel and the
Bard. Lift a prisoner with 🪝 and drop them in the chamber. A device wears them
down each game quarter hour.

- **Where.** A captive can be questioned in the lost property office too, on the shelf: it wears them down much
  slower than a device. Anyone spoken to shows "…" at once, and what is said meanwhile waits its turn.
- **Questioning.** Type to the captive: your words are a tactic (threaten,
  bribe (an offer of anything, gold or a pie), flatter, reason, mock, kindness, or a plain question). Each kind of hero
  has a weakness that works three times as well and a dislike that hardens them
  (adventurers: bribes, they hate flattery; knights: reason or flattery, they hate
  mockery; mages: mockery or reason, they hate threats). A spoken turn counts
  for about half a device turn, at most one every 8 seconds.
- **Breaking.** Broken, a hero tells a secret that code chose and code
  applies: the Inspector's armour is on back to front (the Inspector comes at half
  health), a walled-up seam of gold (gold veins appear), or the school pays
  its heroes in house points (prisoners are easier to win over). The model only puts it
  into words. It is told not to give anything away before the code says the
  hero broke.
- **Afterwards.** A broken hero with weak faith, worn down further, changes
  sides as a renegade, and keeps their name. One whose stamina runs out on the desk gives up the ghost
  and serves you as a ghost.
- **Your own creatures.** They can go in too: they lose happiness, and the
  rest work faster for an hour out of fear.
- **Guards.** A model's line that refuses the role or turns gory is replaced by
  a written one.

## Creatures

They come through the **portal** (a turning purple ring) when a room big
enough for their kind is finished, a bed is free in a dormitory and there is a
canteen: at once after the room is done, then at most one a game hour, the
first a goblin, then the specialists (orc, warlock, dark dwarf, gnoll, spider), then more goblins. Each
kind's limit is one per its room's size (9 squares: one, 18: two) up to 3
goblins, 2 orcs, 2 warlocks, 2 dark dwarves, 2 gnolls, 2 spiders.

| kind | body | wage | health | work |
|---|---|---|---|---|
| goblin | goblin | 4 | 10 | trains |
| orc warrior | orc | 8 | 14 | trains |
| warlock | cultist | 10 | 9 | studies in the library |
| dark dwarf | dwarf | 7 | 14 | crafts in the workshop |
| gnoll | gnoll | 6 | 8 | guards the treasury |
| spider | spider | 3 | 8 | minds lost property |
| pupil | the hero's own | 2 | 10 | trains (enrolled from lost property, `keeper-enrol.js`; skeletons are only in saves from before 2026-12-22) |
| skeleton | skeleton | 2 | 10 | trains |

On rails (code, no model) a creature's day is: the staff meeting or a assembly
first (each to its own square: bodies never stack in a one-square tunnel); then heroes
(it musters at the furnace, then goes for the nearest with the others and strikes: code closes in itself, since the
core's fighters wait for a line of sight a tunnel's corner hides); on strike, it
sulks in the dormitory; hungry (0.55), it eats in the canteen; tired (0.7), it
sleeps in a dormitory bed until rested; else its work. Kobolds are always on rails (in a raid they flee: see Heroes):
gold in hand to the treasury, then marked work (digging, claiming, traps),
else back to the furnace. Above rails (a brain loaded; the scenario's
`creatures` group is `"guided"`) only the urgent needs (hunger 0.85,
tiredness 0.9) are taken by code; their work, eating, sleeping, complaining
and going on strike are activities they choose among the others.

## Happiness, loyalty, wages

Every creature has happiness (0-100, starts 70) and loyalty (starts 50).

| what happens | happiness | loyalty |
|---|---|---|
| wages paid / paid within half an hour of the demand | +12 / +15 | +5 |
| wages paid late, after the demand ran out | -8, then +8 | -3 |
| a pay day missed (not paid by the next one) | -18 | -12 |
| soaked / picked up by the crane | -6 / -2 | |
| healed / ate / slept / a work session | +3 / +2 / +2 / +2 | |
| a level gained | +6 | +5 |
| an hour hungry with an empty canteen / tired with no bed | -4 / -4 | |
| a comrade killed / a hero struck down near it | -5 / +3 | |

Below 45 it complains now and then (a templated line by its grievance: wages,
food, a bed, cold water; above rails its own words); below 30 it may go on strike;
below 18 it may leave each hour (a chance of (1 - loyalty/100) x 0.5), and
leaves through the portal. **Pay day** comes 8 game hours after the first
of the staff is hired, then every 16: a button at the top counts down two game hours. It pays from the treasury (each creature gets its wage
in its purse); "always pay" beside it pays by itself while there is gold. After the two hours the wages are late: they can still be
paid, with a grumble, until the next pay day, which is then owed as well. Not paid by then, it is missed: happiness and loyalty fall
and the **staff meeting** gathers at the furnace: up to five speak (the unhappiest
first), each for waiting, a strike or leaving (on rails by its mood; above
rails its own words, read by `stanceOf`). The most votes win (a tie goes to
the milder): wait (those who said leave may still go, one at most), strike
(everyone stops work for two game hours, or until paid), or leave (those who
said so go). Nobody leaves over a first missed pay day.

**Envelopes** (✉ beside the pay button; `keeper-envelope.js`, rules in `envelope-core.js`). The pay button is the usual: one click, everybody's wage.
Whoever likes opens the envelopes first: a row for each of the staff with their gold (− and +, from nothing to four times the wage), room for a
note, and what they really did since the last pay day (struck down whom, hurt in a fight, trained, studied, crafted, an errand done). Nobody has to
write; an envelope left alone is the wage. The clock of the pay day stands still while the card is open, the card goes when heroes come, and the pay button
takes whatever is in the envelopes.

- **Gold**: more than the wage adds up to 8 happiness; less takes some away (nothing at all: -14). Envelopes that hold less than half of all the wages
  do not count as a pay day kept.
- **A note, with a brain that acts** (`acting()` `strong`): each one reads their own, knowing what they and the others really did, and decides how they
  take it, in their own words. It stays in their memory, beside what it gave them a mind to do, so it can become a plan of their own (schemes).
  Nothing about what a note may say or lead to is fixed.
- **With a smaller brain, or none**, word rules see whether the note names something true: that is worth half the wage in happiness (once for each deed). Thanks for
  somebody else's deed vex the reader, and the one who did it; a scolding hurts; anything else is a nice piece of paper.
- **Afterwards** up to four with something unusual open theirs aloud, and two of the staff compare. Talked to later, they know what was in it. Asked about pay or the note, it is put at the very end of what the brain reads, where a 2B model heeds it (`reminder`). The report card may quote a note.
- Tests: `node tools/keeper-envelope-test.mjs` (rules), `tools/browser-test/keeper-envelope-test.mjs` (the game; `--brain` with Qwen 4), `tools/qa/envelope-eval.mjs` (how a brain takes twelve envelopes).

**Letting someone go**: "you're free to go, and here's ten gold", to a prisoner or one of the staff, is kept: the gold is paid and they
walk out by the front gate. A hero set free is one fewer at the next visit. A prisoner nobody
collects is enrolled:

**Enrolment** (`keeper-enrol.js`, rules in `enrol-core.js`, 2026-12-22): after half a game day on the shelf (`prisonMinutes`) a card offers
two old school coats, "Let them choose" and "Send them home". Nothing is written, and nothing has to be clicked: after 3 game hours
the pupil picks one. They join the staff in their own body and under their own name as a `pupil`. The coat brings its old owner's habit (into the
pupil's character) and one thing done by code: gold, health, a level, no wages, a cheer for all, or a secret about the heroes. How loyal they start
comes from what really happened to them: detention devices, kind or harsh words, a promise of freedom not kept. When a party from their old
school comes within 6 squares, one hero calls them by their old name (once a visit): they stay (loyal at 55 or more), go home (under 25) or either in between. A
brain that acts (`acting() === 'strong'`) picks its own coat, says what it means to do here, and decides for itself whether to go. One prisoner at a time, never during a raid,
an envelope day or the lesson about prisoners.

Above rails the words decide the stance (`stanceOf`): the first of leave / strike / wait a speech takes; a "no"
before the word turns it ("I will not wait" takes no side and the mood decides, "I won't leave" waits, "I won't
stay" leaves); a threat ("...or I leave") leaves, or strikes when it also says so. Checked with Gemma 4 E2B
(`tools/browser-test/keeper-speech-check.mjs`, two councils twice, 2026-11-28): every speech read as it says
after the fix (two had been misread as wait). Note the brain's own cap: E2B on "auto" runs the creatures on
rails (templated lines); `?autonomy=guided` (or the scenario's guided group on a stronger brain) gives their own
words: complaints in 0.4-3 s each with E2B.

## Heroes

The `heroes` threat kind (knights with swords, adventurers with daggers and mages with staves, in turn) comes
from the place `hero_gate` at 21:00 every night (`"threats": [{ "kind": "heroes" }]`;
`tablefolkThreats.now('heroes')` at once). The party is sized to the dungeon (keeper-core's `heroParty`): its
strength (health x damage) is 42% of the creatures' on day 1, 6% more each day (at most 80%), 2 to 6 heroes
of 6 health on day 1 and 1 more each day (at most 14); it is set on the threat kind every quarter hour while no
raid is on.

- **The creatures muster at the furnace** and go in together: once most of them (60%) stand there, or a hero comes
  within 5 squares of the furnace, they all fall on the nearest hero (the charge holds for the rest of the raid).
  A creature a hero reaches on its way fights back. A assembly overrides the muster (they fight at the flag).
- **The kobolds flee**: behind the furnace while the heroes are far from it, else to the open square farthest from
  them; one a hero catches strikes back.
- **Nobody on the staff falls at once**: a blow that may be the last waits ten seconds (`BRINK`), with their button flashing at the top and a cry for
  help; healing them starts it afresh.
- **A visit always ends** (`keeper-wayon.js` `decide`, `node tools/keeper-wayon-test.mjs`): somebody with 6% of their health or less gives up after 5 s in which nothing
  happens. With no fighter left for 3 s the kobolds fight. A visitor whose way is blocked climbs over the furniture after 10 s, or digs; after 45 s of nothing at all
  they come out beside the furnace, which is defended or goes out. The times are game seconds. New nonsense or a new boss needs no rule of its own here, as long
  as its end moves somebody's health, place or `visits.active()`.
- **The furnace goes out**: in the term it is lit again for half the gold. In the examination too, and the question is asked again once there is staff (or after four minutes).
- **Set down by the crane in a fight**, one of the staff is not hit for eight seconds.
- **A death**: when the fight is over the camera goes to where they fell, and somebody who worked with them says a few words.
- **Room to breathe**: 150 s at least (120 s before a boss) between the end of one fight and the next party, the two bosses included.
- **Who comes**: raiders of the term have names of their own; whoever is in lost property, was enrolled or was let go does not come again.
- **At the top, a button for everyone in the fight**, each in one place from then on (your own once they are hurt; grey when nothing can be done, ☠ when down): a hero's throws cold water over them, one of yours heals them, and 🪣 in blue frees one frozen by a whistle.
- **Their nonsense** (`keeper-visits.js`): twice in a fight (a party that returns does the two things it has done least often; the first at the first blows, and at half their health; the Inspector once) a party begins
  something, chosen by its name or announcement (`TRICKS`; any other party compares its homework). No blow lands on either side while it
  lasts. Two buttons at the top: the right one takes 22% of their health and leaves them dazed, the wrong one, or none for 16 s, gives
  12% back; a bucket just ends it. What it did is said at the top in numbers, and their bars flash. A term visit has 1.7 times the health it had, and from the second one on a hero comes in by the portal.
- **The rival who learns** (`keeper-rival.js`, `rival-core.js`; `design/apprentice-rival.md`): Hester Crabbe leads every visit of the term. Beaten,
  she slips away, until her third return: then she can be caught.
  - Code keeps the record of what she saw and was told: the way in, traps trodden on, buckets, nonsense ended well, who fell to whom or was caught, the
    staff she met and how they looked, who stood by the portal, the gold in sight, words said or written to her.
  - Between visits she makes a plan from it out of what the game can do: way in (gate, portal, both); two of planks (the first two traps
    are covered), umbrellas (three buckets run off), coaching (the first right answer fails), a packed lunch for one of the staff (one under 55 happy sits
    down to it, any other refuses) and a nurse; a target (furnace, treasury, prisoners); and one weakness, which is real.
  - You hear of it: the ✉ button holds her letter, which may lie. Two kobolds bring gossip, at 72 and at 42 seconds before; gossip is always true.
  - You can fool her. Leave the portal empty while she looks, hide the gold, or write back something untrue (over 75 s before the visit she
    plans again with it). When she finds out, the whole party stands dazed, she says so, and her next plan knows who lied.
  - A small brain (Gemma 4 E2B) does not plan, but it writes her letters: shown your last words, it takes them up as it likes (`letterPrompt`, `letterText` in
    `rival-core.js`; the written letters are for when it gives nothing usable). An answer sent too late for this visit is taken up in the next letter.
  - Nobody has to read or answer a letter. With a strong brain she writes back, and what she makes of your words (an offer, a joke, a lie) is up to her:
    she names herself which of five things she counts on (nobody at the portal, no water, no traps, gold, an unhappy one), and those are what code looks at on the day.
  - Where `tablefolkAgency.acting()` is `strong` the model makes the plan and writes her lines, in the background; code checks every part, asks again
    once, and replaces what cannot be done. What she says on finding a trick, and on losing, is asked for at that moment (3 s at most, else the line
    written before). Spoken to, she knows her notebook and her plan. Otherwise code picks the counters, and the model only rewords the lines. A line that names
    a thing or a way that is not in the plan is not said. Her calls are of the kind `rival`, and stop when you type. `?rival=0` leaves her out.
- **The Inspector's secret** is a button, "Go for the buckles!": three times, a fifth of his health each.
- **Heroes** go for the creatures within 6.5 squares (kobolds only when no creature is near, or one is in reach),
  else for the furnace, striking it for 2 (a blow every 1.5 s). They retreat when half are down.

A spike trap does 5 to the first hero on it. A hero struck down goes to lost property if there is room, else the
kobolds take 15 gold from it. `node tools/keeper-raid-sim.mjs` simulates raids with no game;
`tools/browser-test/keeper-raid-test.mjs` measures them in the game.

## The powers

| power | cost | target | what it does |
|---|---|---|---|
| 🪝 Crane (id `hand`) | free | a creature, kobold or prisoner | the claw lifts it and it dangles under the pointer (up to 8, -2 happiness); click a square to drop, or 👇 Drop later |
| 🪣 Cold water (id `slap`) | free | anyone but prisoners | the soaked one works about twice as fast for a game hour, a creature -6 happiness (and may say so); those within 1.6 squares half of both; wakes sleepers, frees those the Inspector's whistle froze, a hero's next blow comes 2.5 s later. A bucket meant for a hero, or for somebody frozen, costs no happiness |
| ✚ Heal | 10 | a creature or kobold | full health, +3 happiness |
| 🔔 Assembly | 5 | a square | every creature goes to the flag and holds it: it fights what comes within 3.5 squares (and any hero at the furnace), for two game hours or until 🏳 Call off |
| ⚡ Lightning | 20 | anyone | researched first (20 points): lightning from the sky, 5 damage |

Possession is not built.

## For authors

- `"packages": ["keeper"]`, a grid of rock (`#`) with open floor (`:` `^`),
  gold veins `g` with `"legend": { "g": "wall" }`, `"places"` of the kinds `heart`,
  `portal` and `hero_gate` (their ids are their names on the screen) (an exact layout keeps its places), kobolds as agents
  (`"model": "kobold", "hostile": false, "job": "keeper_imp"`), a group
  `creatures` (its `"autonomy"` is theirs) and `"threats": [{ "kind": "heroes" }]`.
- `"flags": { "keeper_rooms": [{ "kind": "lair", "x0": -13, "x1": -9, "z0": -7, "z1": -2 }] }`:
  rooms finished at the start.
- `"resources": { "gold": { "start": 80 } }`; `"wallHeight": 1.5` for low rock.
- Events: `tablefolk-keeper` `{ what: 'dug' | 'room' | 'arrived' | 'left' | 'payday' | 'paid' | 'missed' | 'council' | 'research' | 'dropped' | 'fallen' | 'order' | 'asked' | 'torture' | 'confessed' | 'converted' | 'died' | 'won', ... }`.
- `window.tablefolkKeeper` (tests): `rules` (the keeper-core state), `isRock`,
  `veins()`, `makeRoom(kind, cells)`, `payday()`, `payWages()`, `missedPay()`,
  `holdCouncil()`, `lastCouncil()`, `arrive(kind)`, `attract()`, `drop(x, z)`,
  `held()`, `rally()`, `callOff()`, `hatch()`, `capacity()`, `traps()`,
  `prisoners()`, `prisonTick()`, `showPanel()`, `quarter()`, `order(text)`,
  `planMap()`, `mentor` (`index()`, `lesson()`, `done()`, `ask(q)`, `history()`),
  `stats()`, `tally`, `chamber`, `turn(g, words)`, `interrogate(g, words)`,
  `tortureLog`.
- `tablefolkKeeper.promises`: `give(g, { act: 'guard', place: 'heart' })` (null, or why not), `of(g)`, `label(g)`,
  `callOff(id)`, `history`; event `tablefolk-promise`.
- `tablefolkKeeper.schemes`: `core.make(id)` (a plan now), `core.live()`, `core.plans`, `core.log`, `core.stats`, `undo(plan)`, `happened(g)`,
  `quiet()` (why none is made now); event `tablefolk-scheme` `{ id, what: 'begun' | 'finished' | 'stopped' | 'failed', want }`.
- Tests: `tools/promise-test.mjs` (words to tasks), `tools/schemes-test.mjs` (plans of their own), `tools/keeper-ask-test.mjs` (whole lines; with `tools/browser-test/keeper-lines4.json` a set to
  count), `tools/keeper-change-test.mjs` (work called off or corrected), `tools/keeper-visits-test.mjs` (the parties' nonsense), `tools/keeper-rival-test.mjs` (the rival's notes, plans and honest lines), `tools/browser-test/keeper-promise-test.mjs` (asked in the game and
  watched), `tools/keeper-rules-test.mjs`, `tools/keeper-plan-test.mjs`,
  `tools/keeper-torture-test.mjs`, `tools/keeper-words-test.mjs` (orders in a player's own words; with
  `tools/browser-test/keeper-heldout.json`, the set that was never tuned on) (Node); `tools/browser-test/keeper-lessons-test.mjs`
  (realm one played through), `tools/browser-test/keeper-torture-ai-test.mjs`
  (the chamber with a model).
- The numbers are `RULES` and `KINDS` in `packages/keeper/keeper-core.js`.
