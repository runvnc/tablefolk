# The Dragon Comes at Midnight

A village, one evening, a dragon at midnight, and six o'clock again. The design is `design/dragon-at-midnight.md`;
the scenario is `scenarios/dragon-midnight.json` (open it with `/app/?scenario=/scenarios/dragon-midnight.json`; it is
not listed on /app yet). Auntie and the crate are our own models (`make-models.py`, Blender); the forge and the
fires are made in code.

An evening: before eight, show people that you know what is coming. At eight everybody is in the Goose: stand up and
choose what to do. Then the people who agreed do it, and it can go wrong in front of you.

| Plan | What people carry out | How it ends |
| --- | --- | --- |
| Fight | the washing off Auntie, haul her (a wheel sticks), Hodge forges a bolt if somebody has been kind about his hands | a straight bolt kills him, and that is not the way out |
| Soak the houses | buckets from the well on to three roofs | nothing burns, and the day still comes round |
| Give it back warm (once the egg is found) | no bell, the egg by the Goose's fire, you carry it out to him | he sleeps round it, nothing burns, and the day still comes round |
| Hatch the egg (once learned) | Hodge's forge kept white for two hours: bellows, charcoal, somebody by the egg | the way out |

Where to go and what to do next is one line under the clock, with a small gold mark over the place (at the edge of the picture when it is out of view). `next()` in the core decides it.

Keys: walk with W A S D, **E** does what is written by it, **T** lets time pass until the next thing happens,
**J** opens the notebook. You can type to anyone. Add `&fresh=1` to the address to forget every evening.

| File | What is in it |
| --- | --- |
| `dragon-core.js` | the rules, with no page in them: belief, who agrees to what, the egg's warmth, his route, the verdict, the causes and leads of the Reckoning |
| `core-test.mjs` | `node packages/dragon-midnight/core-test.mjs` |
| `dragon-talk.js` | what can be said to whom and what it does; the book; the notebook's facts |
| `dragon.js` | the clock, the timetable, jobs, menus, midnight, going round |
| `dragon-marigold.js` | his walk (his own path and turning, not the engine's routes) and what he does with his head |
| `dragon-things.js` | models and sounds made in code |
| `dragon-ui.js` | the screen: clock, prompt, slate, notebook, the Reckoning |
| `make-models.py`, `models/` | Auntie and the crate: `blender -b --factory-startup -P packages/dragon-midnight/make-models.py` |
| `sounds/` | his steps, voice and fire, the bell, the mugs and the rest (ElevenLabs sound effects through fal.ai, 2026-12-19); until one has arrived, or if it can't load, the synthesized one in `dragon-things.js` plays |
| `art/` | the book's cover, the last picture and the egg's scales (FLUX.2 pro through fal.ai) |
| `make-scenario.py`, `people.json` | the map and the people; run the script after changing either |

Code decides belief, jobs, clues, memory and endings. With a model loaded, words typed to a person are matched to the
same choices, and the model says the decided answer its own way; words that match nothing are answered freely from
what that person knows. With no model the written lines are used, and the game can be won the same way.

**A sentence is never cut.** While a draft stands in the chat box, or a key came in the last second or so, the clock stands, no scene
changes, and no key picks a choice (`writing()`, `quiet()` in `dragon.js`; `sentence()` in `app/menus.js`). Every new cut or card must
`await quiet()` first, and `tools/qa/dragon-keys.mjs` types through all of them.

**A yes is a job.** Only code gives work (`assign`, `table` in the core); a model's "I'll fetch it" in small talk is not said (`T.PROMISE`).

Going round is not a reload: `resetWorld()` puts the same world back behind the white. Only the notebook, who has
touched the egg, and the plans they remember are kept (in this browser, `localStorage`).

For tests: `window.tablefolkDragon` (`L` this evening, `K` what is kept, `startAt(keep)`, `skipTo(minutes)`, `resetMs`, `log`).

`tools/qa/dragon-play.mjs <plan>` plays an evening with real keys on a rented box's browser and leaves pictures and a log in
`tools/qa/work/<run>/`.
`tools/qa/dragon-play.mjs whole` is one game from Begin to a win at eye level with typed lines. `tools/qa/dragon-scenes.mjs` sets up
short scenes (supper, name, eye, promise, foretell, gap, burning, hearth, forge, night) and photographs them.
`tools/qa/dragon-words.mjs` types recruiting lines in a player's own words and counts who joined.
