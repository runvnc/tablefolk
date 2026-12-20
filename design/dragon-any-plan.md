# Any plan you can describe

2026-12-20. For *The Dragon Comes at Midnight*, with a brain that can act (`tablefolkAgency.acting()` says `strong`; never a name or a
memory size). With anything less, and with none, supper stays as it is: the written plans, by button or by sentence.

## What the player meets

You stand up at supper and say what you want to do, whatever it is. "We dig a ditch across the road and fill it with Rusk's beer." Five
people answer as themselves: who does it, who refuses and why, who does it their own way. Then they get up and you watch them do it. At
midnight he comes, and meets what is really there. Nobody ever says "you can't": a thing that cannot be done is tried, or done smaller, and
you see why it fails. The buttons stay (nobody has to write), and the plan can be changed by speaking again.

## Who decides what

| The model | The code |
| --- | --- |
| What the plan is called, who agrees, who refuses and why, in their words | What each of them knows and feels tonight (belief, hands, secrets, yesterday) and that nothing else is known |
| Who does which steps, in what order, with which things | What steps exist, what things exist, where and how many; hands, distance, hours until midnight |
| What they say when a step goes well, goes wrong, or is not finished | Whether it did: every result is measured, then told to the model as a fact |
| What the dragon does about what he finds (from a short list) and how people take it | Where he walks, what he finds there, what burns, whether the egg is warm: the rules of every evening |

**Steps** (the closed list; everything else is made out of them): `fetch` a thing, `put` it somewhere, `pour`, `dig`, `build` something out of
what was brought (a wall, a decoy, a sign: the model names it), `ring`, `tell` somebody something, `wait` at a place; the old jobs `forge`,
`bellows`, `charcoal`, `water`, `auntie`, `egg to the fire`; and one thing each for midnight: `stand` somewhere and say, sing, offer, throw or hide.
**Things** are real and countable: two barrels of beer in the Goose, three shovels at the watch house, one cart, Farthing's cash box.

## Honest to what happened

- A **ledger** holds every step with its measured result ("Rusk poured 1 of 2 barrels; the ditch is 40% dug at 23:50"). The people's lines,
  the dragon's reaction, the reckoning and tomorrow's memory are written from the ledger, and each line is checked against it; a line that
  claims a thing not in it is asked for once more, then left out.
- The **end** is still `verdict(L)`. A plan can win time, keep houses, make him laugh, lose the cart; only the egg, awake, brings Friday.
- **The way out stays open.** The old jobs are steps too, so any plan may contain the forge; the egg, the book, Hodge and Midge are where they were,
  and the dragon still asks WHERE.

## Reused, not written again

`app/schemes-core.js` (from the Keeper): `parse`, `one` (names to things), `check` (each step against a simulated world, with the reason it
cannot be done). From `packages/keeper/rival-core.js` the idea that a line is held against the facts before it is said (`honest`, `clash`).
New: `packages/dragon-midnight/dragon-plans.js` (the kit, the prompts, the ledger; no game in it, tested in Node by `plans-test.mjs`) and the stage,
`dragon-own.js` (who walks where, what stands on the green, the meeting at midnight), which `dragon.js` calls.

## Calls

One at supper (about 500 tokens out; people chew meanwhile), one when a step fails in front of you, one at midnight for each thing he meets
(three at most), one for the reckoning. No answer in time, or an unreadable one: asked once more, then the written supper, without a word about it.

## First version

Five very different plans played on Qwen 4 35B A3B (UD-IQ2_XXS): the ditch of beer; selling him the village; hiding and playing dead; a feast in his
honour; everybody sings on the hill. For each: the plan as said, the ledger, every line, and the count of lines that do not match the ledger.

## What the first version taught (2026-12-20)

- **A secret is a thing the model must not be given.** Told that his hands shake and that he never says so, Hodge told the whole table, two
  evenings in five. Now he is given what he will and will not do, not why; `untold` and the game's own `unknown` hold the rest back.
- **The way out must be tried, not assumed.** The player's own words for the true plan warmed the egg to the full, and then Captain Pike rang
  the bell, because only the written plan told her not to. Whoever joins a plan now stands with it (`quietPike`).
- **He does only what can be done to what is there**: he drinks where something is wet, eats where there is food (`readMeet`). At a forge with the
  egg in it there is no meeting at all: that scene has its own words.
- **Never list to the model what would please him**: he read the list out.
- Put down and then poured out, in one place, is pouring; what somebody means to hold at midnight, they fetch first.
- The board's sentence is cut at whole sentences; when the egg was given, the hand-written truth leads.
- The smallest quant (UD-IQ2_XXS) writes good plans and bad brackets: `mend` reads them. Its answers are told to begin with `{`.

Played to the end on Qwen 4 35B A3B UD-IQ2_XXS (RTX 3090, beside the game; 11.5 GB; a plan in 6 to 8 seconds), evening three each time:

| The plan, as said | What code did | Said, and not so |
| --- | --- | --- |
| A ditch of Rusk's beer | Pike dug it right across, Rusk waited beside it with a barrel and then poured four; by midnight the earth had drunk all but a puddle | 10 lines, 2 |
| Farthing sells him the village | Papers held out, Midge with a light; Hodge and Rusk refused | 8 lines, 1 |
| Everybody hides and plays dead | One lantern at the watch house, a hot goose and blankets on the road ("THE GOOSE IS NOT MINE. THANK YOU.") | 7 lines, 0 |
| A feast on the green | Goose, bread, mugs, blankets, a lantern; he picked the goose up and put it down | 10 lines, 2 |
| Everybody sings to him | Three stood in the road; a barrel of beer was poured on the ground on the way | 8 lines, 2 |
| We wake his egg | The forge lit and kept white, the egg warm by 23:13, no bell: it hatched | not counted |

The five ended with houses burned, because nobody in them could answer WHERE. Lines counted by hand by the agent that wrote the code, against the
ledger. What is not so is small: who did the digging, "last year", a father Midge does not have.

