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
New: `packages/dragon-midnight/dragon-plans.js` (the kit, the prompts, the ledger; no game in it, tested in Node) and its stage in `dragon.js`.

## Calls

One at supper (about 500 tokens out; people chew meanwhile), one when a step fails in front of you, one at midnight for each thing he meets
(three at most), one for the reckoning. No answer in time, or an unreadable one: asked once more, then the written supper, without a word about it.

## First version

Five very different plans played on Qwen 4 35B A3B (UD-IQ2_XXS): the ditch of beer; selling him the village; hiding and playing dead; a feast in his
honour; everybody sings on the hill. For each: the plan as said, the ledger, every line, and the count of lines that do not match the ledger.
