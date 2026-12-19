# The Dragon Comes at Midnight

A village, one evening, a dragon at midnight, and six o'clock again. The design is `design/dragon-at-midnight.md`;
the scenario is `scenarios/dragon-midnight.json` (open it with `/app/?scenario=/scenarios/dragon-midnight.json`; it is
not listed on /app yet). This is the grey-box version: Auntie, the crate, the egg, the fires and the fence-and-beam
window of the Goose are built in code.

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
| `make-scenario.py`, `people.json` | the map and the people; run the script after changing either |

Code decides belief, jobs, clues, memory and endings. With a model loaded, words typed to a person are matched to the
same choices, and the model says the decided answer its own way; words that match nothing are answered freely from
what that person knows. With no model the written lines are used, and the game can be won the same way.

Going round is not a reload: `resetWorld()` puts the same world back behind the white. Only the notebook, who has
touched the egg, and the plans they remember are kept (in this browser, `localStorage`).

For tests: `window.tablefolkDragon` (`L` this evening, `K` what is kept, `startAt(keep)`, `skipTo(minutes)`, `resetMs`, `log`).
