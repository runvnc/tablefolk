# Homestead (`packages/homestead`)

A package for living worlds that have an outside: people get thirsty and
need water, the land gives berries, herbs and mushrooms, anyone can plant
what they harvest, game animals wander in for hunters, and there is a
little crafting and brewing. Add it to a scenario:

```json
"packages": ["homestead"],
"flags": { "homestead_game": 3 }
```

`scenarios/thornfield.json` plays it: a forager, a herbalist, a hunter, a
farmer and an innkeeper in a village with a pond and a garden spring.

## Thirst and water

Every character with a mind (not monsters, animals or raiders) grows
thirsty over the day: thirsty about six game hours after a drink, parched
after ten. Nothing shows until then; after that the state card says so and
where the nearest water is ("Nearest water: the spring, 10 steps east
(walk("-18,9"), then drink_water())"); parched, it is the last line of the
prompt. In a `"harsh": true` world a parched character (thirst past
0.95, about 13 game hours after a drink) loses a point of health each game
hour, and a character starving for 8 game hours does too (mind.js); at 0
hit points it is defeated: it dies and stays down. The world builder sets
both from Story → Threats & Rules ([world-builder.md](world-builder.md)),
with a warning when the map has no water.

- **Water**: a `well`, `well_classic`, `spring` (this package's), `fountain`
  or `scrying_pool`, and any square of `water` or `sea` floor (a pond, a
  stream, the shore).
- `drink_water()`: drinks at water next to it (and fills a `waterskin` it
  carries: it becomes a `full waterskin`), or from a full waterskin
  anywhere. Away from water it fails with the way to the nearest.
- Any other drinking counts: `use(well)` ("draws water and drinks"),
  `drink(ale)` (less), a potion.
- On rails (small brains) a thirsty worker goes and drinks by itself
  before its next job step; above rails the model has the card and decides,
  and code steps in only when it is parched.
- The player does not get thirsty.

## Forage

| thing | gives | count | grows back (game hours a unit) |
|---|---|---|---|
| `berry_bush` | berries (food) | 4 | 4 |
| `herb_patch` | healing herb | 3 | 6 |
| `mushroom_patch` | mushroom (food) | 3 | 8 |

`use(berry_bush)` picks one; jobs gather them; "stock" on the scenario
object sets the count, as for trees and fields ([things.md](things.md#stock-and-stores)).

## Planting

`plant(crop)` takes one of what the character carries and plants it in the
ground in front of it: `wheat` and `carrot` (a field), `pumpkin`,
`berries` (a berry bush), `healing herb` (a herb patch), `mushroom`. The
new plant starts bare and grows on the clock (sown and tended, so twice
as fast as a wild field); not on stone, wooden or tiled floors.

## Game and hunting

Now and then (about one game hour in four, at most `homestead_game` at a
time, 3 by default) a deer, a stag or a fox wanders in from the edge of the
map. They shy away from anyone who comes close, but tire: after two dashes
in half a minute one stands winded for a while. Whoever brings one down
(a character's `attack`, or the player) gets its meat and hide: a deer 2
meat and a hide, a stag 3 and a hide, a fox 1 and a hide. The body is
taken away after a while. Not in dungeons, caves, mines or dark worlds.

The package's `hunter` job (it replaces the built-in one while the world
plays) stalks the nearest game, checks snares, stores meat and hides and
sells them.

## Crafting and brewing

`craft(thing)` from what the character carries:

| thing | needs | |
|---|---|---|
| `waterskin` | a hide | carry water (above) |
| `bandage` | a healing herb | two bandages |
| `torch` | firewood | |
| `hunting bow` | 2 firewood and a hide | at a workbench or anvil |
| `snare` | firewood and a hide | set down in front of it: a `bear_trap` that catches meat |
| `campfire` | 3 firewood and a stone | set down in front of it |

`brew(thing)` at a cauldron, campfire or fire pit:

| brew | needs |
|---|---|
| `healing potion` | 2 healing herb (drunk: heals) |
| `tonic` | 2 berries and a healing herb |
| `stew` | 2 mushroom (two portions) |

`craft`, `brew` and `plant` are offered to characters whose brain can carry
more than the basics (Gemma 4 E4B, Raon-1 nano, the bigger in-browser brains, an online model), and to anyone whose job, role or
`allowed` names them; the player can always use them (`/craft waterskin`).
Failures say what is missing ("making a snare needs 1 firewood and 1 hide:
you lack 1 hide").

## Jobs

| job | does |
|---|---|
| `forager` | picks berry bushes, herb patches and mushrooms; stores and sells them; may `plant` |
| `herbalist` | gathers herbs, brews healing potions (and tonics) at its cauldron, sells them; may `brew`, `craft`, `plant` |
| `hunter` | stalks game, checks snares, stores and sells meat and hides; may `craft` |

Name them as an agent's `"job"`, or let the match find them ("herbalist",
"apothecary", "forager", "trapper").

## Flags

| flag | default | |
|---|---|---|
| `homestead_thirst` | true | `false`: nobody gets thirsty |
| `homestead_game` | 3 | most game animals at once; `0`: none come |
| `homestead_skittish` | true | `false`: game does not shy away |
| `homestead_everyone` | true | `false`: thirst only for characters given the `homestead` skill |

The recipes, brews, plants, game kinds and water sources are data: the
`"homestead"` section of `packages/homestead/tablefolk.json`. A package of
your own can require this one and add items with `stock` and `gather` the
same way.
