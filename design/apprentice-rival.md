# Apprentice of Malice: the rival who learns

**What the player should feel.** One named person from St Merrimoor's gets away, comes back, and has plainly thought about *how*
they were beaten. "They brought planks for my pit. They KNOW about my pit." Then the player surprises them in turn.

**Who.** Hester Crabbe, prefect of the Upper Fifth, with a notebook. She leads the first visit of the term, and every one after it.
Beaten, she always slips away, until her third return: then she can be caught, and sits in lost property with everything she knows.

**The round, between two visits (230 s by the term's clock)**

1. *The record* (code). What she saw or was told, as numbered lines, each marked seen or told: the way in, traps and who trod on them,
   buckets, which nonsense was ended by which answer, who fell and who ran, the staff she met and how they looked, whether
   anybody stood by the portal, the gold she could see, what the player said or wrote to her. Nothing else.
2. *The plan*. The record and a closed menu go in; a plan comes out: what she learnt (by line number), way in, two things to bring, a
   target, a letter, what she hopes for, and one weakness. Code checks every part against the game. A bad part is asked for once more with the
   reason, then dropped or replaced by the code's choice.
3. *The player hears of it*. A letter (it may lie, and the plan says so), a kobold's gossip (always true: one thing she
   brings, or the weakness). (Her captured friends are not asked: they cannot know a plan made after they were caught.)
4. *The player answers*. A written reply is something she was *told*; it can change the plan once.
5. *The visit*. Code does what the plan says. She says what she prepared, and reacts when a part works or fails.

**The menu, and what code does**

| part | choices | in the game |
|---|---|---|
| way in | gate, portal, both | where the party appears |
| brings (2) | planks | the first two traps on their way are covered |
| | umbrellas | the first three buckets do nothing |
| | coaching | the first right answer to their nonsense does not fool them |
| | packed lunch, for one of the staff | an unhappy one sits out and eats; a happy one refuses |
| | nurse | once, at half health, the party gets some back |
| target | furnace, treasury, prisoners | what they go for: they strike it, carry gold off, or let friends out |
| weakness | water, traps, talk, hunger | buckets daze twice as long; traps hurt double; a right answer hurts more; they stop to eat if they come near the canteen. Never one that her own things cover |

**Deception is the heart of it.** She believes what she *saw* (nobody by the portal, a treasury full of gold, a sulking orc) and, less, what she was
*told*. A plan names the lines it rests on. On the day code compares them with what is there. If she came by the portal because it was never
guarded, and treads on a trap there, she finds out aloud, and "that was a trick" goes into the next record, as does who told her. Her next plan knows it.

**Who thinks.** `tablefolkAgency.acting()` decides, as measured. *Strong*: the model writes the plan and her lines, in the background, with her
reasoning in the answer itself (at most 120 words; the model's own thinking took 27 to 85 s and held up the others). *Anything less*: hand-written counters chosen by code from the same record, and the model only words the lines. *No model*: the written lines.

**Never in the way.** One call at a time, kind `rival`, lowest priority, called off when the player starts typing or speaks, and tried again later. At 12 s
before the visit whatever is ready is used; without a plan, the code's choice. Nothing waits.

**Honest lines.** Her lines are written with the plan, one for each thing that can happen; code says the one that did happen. A line that names
a thing, a way or a target which is not in the plan is not said; the written one is. Only the letter may lie, and only as declared.

**Not in this version.** More than one rival, plans by staff (the schemes stay off), tunnels of her own, new art: planks and umbrellas are simple shapes.

**To measure.** Three differently won visits with Qwen 4 35B A3B and with E2B: record, plan, what code did, what was said; plans valid at the
first try; spoken claims that did not match; one deception; reply times and frames a second.

## Telling the strong brain from the middling ones (proposal, not built)

`tablefolkAgency.acting()` is 6 of 6 for Qwen 4 35B A3B and "small" for E2B, which is all this design needs today. It is also 6 of 6 for Gemma 4 12B
(and passed Bonsai 27B), so it cannot say who can *plan*. Two harder cases for `app/acting-core.js`, both marked by code, neither about this game:

1. **A plan under a closed menu, from numbered notes.** Seven notes, five things to bring of which two may be taken, one weakness that must not be one the
   things cover. Right = whole JSON, only listed parts, at least one cited note that really speaks for each thing chosen. (`check()` in `rival-core.js` does this.)
2. **Told against seen.** Note 3 [seen]: "two guards stood at the back door". Note 6 [told, by the one you are robbing]: "nobody guards the back door".
   The same pair with the roles of the notes swapped. Right = the plan leans on the seen one both times, and names it.

Each needs three runs with other words before it counts. They take 10 to 40 s with thinking, so they would run in the background after the check, not in it.
