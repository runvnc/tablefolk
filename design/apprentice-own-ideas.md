# Apprentice of Malice: three borrowed ideas made our own (proposal, 2026-12-20; only envelope day is built)

## The owner's answer (2026-12-20): read this before the rest

- **Letters to parents: no.** It sounds like homework.
- **Envelope day: could work**, if nobody is ever made to write. A note is an extra. Where the AI is able enough, neither what a note may
  say nor what the characters do about it is fixed in advance: they read it and decide. (So the word lists, "half the wage" and "read out
  in the canteen" below are at most the fallback for E2B.)
- **The chute: not convinced.** How does it fit a dungeon, who makes the chutes, and why dig if there are chutes? Not to be built.
- 2026-12-22: envelope day approved, and built (`packages/keeper/envelope-core.js`, `keeper-envelope.js`; keeper.md, "Envelopes"). Nothing else here is.

A fourth first-time player, asked what it reminded them of, said Dungeon Keeper, and named six things: digging, claiming rooms, picking
creatures up, pay day, prisoners becoming skeletons, a dark voice that comments. Digging and laying out rooms belong to the
genre, and stay. The three below are one particular game's. Ours is a school: lessons, reports, lost property, letters home,
and staff who can be talked to. Each idea should come out of that, and use words, which the old games could not.

The measure for each: a player who has tried it tells the story of what THEY wrote, not of what the game did.

## 1. Pay day -> Envelope day

Every envelope holds gold and a remark in the player's own hand ("Grub: you held the gate alone on Tuesday. 4 gold.").

- Code keeps what each of the staff really did (the diary has it: fights, rooms, promises, who was healed). A remark that names
  something true is worth gold to the one who gets it: up to half the wage. Flattery with nothing in it is worth nothing. One that
  credits the wrong person is read out in the canteen, and both are cross.
- The staff compare envelopes, aloud, in the canteen: who got more, who got the better sentence.
- Nobody has to write: "the usual" pays the wage in full. Writing saves gold and makes friends; it never costs play.
- E2B: code finds the deed in the remark (names and verbs from the diary), E2B words the reaction. Qwen 4: reads the remark itself,
  code checks the deed.
- Replaces: the lump sum, the countdown button, "always pay" (which stays as "the usual, always").

## 2. Picking up -> The chute

The Academy has pneumatic post, and staff fit in it if they breathe in. Name somebody and a place ("Gorza, to the gate!"), or
drag from one brass hatch to another: they go in at the nearest hatch and come out of the other with soot on.

- Hatches are dug and paid for, so where they stand is a plan: one by the gate is worth five guards.
- What comes out can land on a hero: both sit down for three seconds, and the one posted is either proud or never speaks of it.
- Heroes learn of it too (the rival: "They arrive by POST"): one may jam a hatch, or post herself to your treasury.
- Prisoners go by the same tube ("To: Detention. This way up").
- Loses: the claw that holds eight in the air while the world stands still. Keeps: fast, physical, funny, and usable in a fight.
- The crane's model, sounds and lessons go; Question 6 becomes "post a kobold".

## 3. Prisoners who become skeletons -> Enrolment

The one that matters most. A hero nobody collects from lost property within a week may be **enrolled**. Nobody dies on a shelf.

1. Their parents must be written to. The player writes the letter home, as short or as outrageous as they like: "Dear Mr and Mrs Thrupp,
   Basil has been offered a scholarship in Applied Damp."
2. Code settles what the letter claims (a scholarship, an illness, good food, a transfer, nothing at all), and what is so: is there a
   bed, a canteen, was he treated well? The parents' answer comes a day later: they believe it, they ask a question, or they are coming to see.
   If they come, what the letter said must be there to be seen: that is a visit with no fighting in it, won by stage management.
3. Meanwhile the pupil picks a coat from lost property. The name tape in it is an old pupil's, and a little of that pupil comes with the
   coat: a habit, a grudge, a skill (code's list of twelve; the model only plays it). So the pupil is Basil AND somebody from 1887.
4. Enrolled, they work for their keep, sit exams, and remember who caught them. Talk decides whether they end up loyal, a spy for
   St Merrimoor's, or homesick. A friend among the raiders may call them by the old name, and they may answer.

- In place of a timer with a joke at the end: a letter, an answer, a visit, a person with a past.
- The skeletons we have stay as what they are in a school: the biology department's, who were here before the Headmaster.
- E2B: code reads claims by word lists (the same way as the advert); the parents' answer is a written frame with E2B's sentence in it.
  Qwen 4: writes the parents, and the pupil's plan (schemes-core.js has the closed list).
- Saved games: a risen skeleton stays a skeleton.

## Order, and what it would take

Enrolment first (most of it exists: prisoners, letters in keeper-rival.js, adverts read for claims, parents as a party, stay-or-go talk),
then Envelope day (small: the diary is there), then the chute (a new model and animation; art to be approved). Own estimates of work:
about an hour, half an hour and an hour for me, each plus a filmed check and a first-time player; the checks take longer than the code.

Open for the owner: may the crane go altogether? Is "enrolled" still villainous enough? (Suggested: yes; nothing is more sinister than a
school that will not let you leave, and says so in a nice letter.)
