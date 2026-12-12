# Homestead: living off the land, as a package

Thirst and water, foraging, planting, game animals for hunters, and a little
crafting and brewing, for living worlds with an outside.
`scenarios/thornfield.json` ("Thornfield") plays it. The full description
(rules, recipes, numbers, flags) is the scenario skill's
`reference/homestead.md`.

| file | what |
|---|---|
| `tablefolk.json` | the manifest: three forage items (`berry_bush`, `herb_patch`, `mushroom_patch`: `stock` and `gather`) and the `spring` (a use: drink); the `forager` and `herbalist` jobs and a `hunter` that replaces the built-in one; the `homestead` skill (its `thirst` card); the module; and a `"homestead"` section the module reads: water sources, game kinds, recipes, brews, plants |
| `homestead.js` | the module: thirst (brain config `thirst`, 0..1, on the clock), its card, `drink_water()` and the urgent hook on rails; `craft`, `brew`, `plant`; the game spawner, skittishness and kill loot; the `hunt_game` job step |

What it uses from the game: the module contract (`commands`, `cards`,
`steps`, `dispose`), `api.place`, `api.floorAt`, `api.spawn`, `api.despawn`,
`api.combat.attack`, `api.give` / `take` / `inventory`, `api.runAs`,
`api.flag`, `api.clock`; `tablefolkJobs.addUrgent` (and its `remove...` on
dispose), `tablefolkMind.tier` and `tablefolkAgency.level`; the events
`tablefolk-clock`, `tablefolk-say` (drinking it narrates) and
`tablefolk-defeated` (loot).

Test: `node tools/browser-test/homestead-test.mjs` (Thornfield with no
model: items placed, the skill and commands, thirst and its card,
drink_water at a spring and from a waterskin, the way to water from
indoors, craft / brew / plant, game spawned and its loot).
