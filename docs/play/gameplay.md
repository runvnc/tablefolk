# How a world plays

A Tablefolk world is not a story on rails. Its characters have names, jobs,
moods, needs, memories and things they want, and a language model decides
what they say and, in the stronger brains, what they do. The game keeps the
facts (who has what, who is hurt, what time it is) so even a small model
can run a shop, hold a grudge or forget to feed the cow.

## Watching and joining in

Many worlds **live on their own**: the baker bakes, the guard walks the
wall at night, the village talks about yesterday's quarrel. You can just
watch, or walk in and become part of it. Everything you do is news: buy from
someone, give them food, insult them or wander into their house at night,
and they remember, and so does everyone they gossip with.

- **Talk** to anyone near you: Enter and type, or hold the 🎤. A character
  answers aloud, turns to face whoever it speaks to, and may act on what you
  said (fetch something, follow you, lock a door, refuse).
- **Give**: drag an item or your gold from the Adventurer pane (Tab) onto a
  character near you, or press its *give* button.
- **Trade**: ask what they sell and haggle. Shopkeepers know their prices and
  their lowest price; the game, not the model, makes sure the gold and the
  goods really change hands.
- **Use the world**: E opens chests and doors, sits, reads, chops wood,
  hammers at an anvil, milks a cow, throws a stick for the dog.
- **Fight**: a click or F attacks (a foe you click, or the nearest);
  Ctrl-click (⌘-click) walks somewhere; `/attack name` picks one; weapons
  are wielded from the Adventurer pane (`/wield sword`). Characters fight
  back, run home, hide or call the guard, each by its own temper.
- **Chat commands**: anything a character can do, you can do with a `/`:
  `/cast heal me`, `/steal rook`, `/milk cow`, `/follow dog`.

## Game modes

The world's author picks how time runs; you can override it in Settings →
**How the game runs**.

| mode | how it runs |
|---|---|
| **Living world** | Real time. Everyone near you uses the model; your conversation always goes first. |
| **Adventure** | The world runs in code while you explore; when you engage a character (talk, give, open its menu), it and whoever is with it think with the model, and the world around slows or pauses meanwhile. Best with a slow model. |
| **Turn by turn** | Nothing moves until you end your turn (Space or N); then everyone near takes one. Keys move you a square at a time. |

**How much characters decide for themselves** (Settings) runs from *on
rails* (routines in code, the model only talks; right for the smallest
models) to *free* (the model chooses every action). *Auto* measures what the
loaded brain can do and picks for you.

## Goals and endings

A world may have a **goal** ("Get the magic sword. You only have 20 gold.").
The banner at the top shows it; the game state decides whether you win or
lose, never the model. Worlds without a goal never end: they are places to
spend time in.

## Special kinds of world

Some worlds are whole games built from packages:

- **God of Ashford**: you have no body; you are the village's god. Answer
  prayers, send signs, make demands ([the God game](/guide/reference/god)).
- **Apprentice of Malice**: your villain school's final exam: dig a dungeon, build rooms, pay your creatures,
  send the heroes home ([the Keeper game](/guide/reference/keeper)).
- **Hearth Spirit**: you are the spirit of the hearth: mark work, give
  orders, make demands.
- **Thornfield**: living off the land: thirst and water, foraging, planting,
  hunting, crafting and brewing ([Homestead](/guide/reference/homestead)).
- **The Night Watch**: hold a hill fort through the night.

## Saving, sharing and recording

- A world is its **link**: send it and the other person gets the same world,
  fresh. Long worlds also travel as a **picture** (the whole world hidden in
  a PNG) or a **.zip**: drop either on the game.
- A world in **several maps** (a village with a forest and a dungeon below)
  remembers your journey in the browser: a reload brings you back where you
  were, with every map as you left it.
- The ⏺ button in the top bar records a **video** of the world with its
  voices and sounds (downloaded as MP4 or WebM; made in the browser).
- The **tabletop view** prints the map for a tabletop role-playing game at
  one inch a square.

## Voices, listening and seeing

Characters speak with voices that run in your browser (ZONOS3-Mini, natural
and expressive, where the graphics card has room for it; Pocket-TTS or
Breeze TTS 2 otherwise), and hear you
through the 🎤 (TinyASR in the browser, a small download; Underdog
Bark, bigger and more accurate, if you like; or your browser's own
recognition). With a brain that takes pictures, a character that looks
around really sees the world through its own eyes, and can read a map of
the land from above. The details: [Playing](/guide/reference/playing),
"Voices" and "Brains"; [Characters](/guide/reference/characters), "Sight".

## When something goes wrong

- **The page says the browser can't run it**: use desktop Chrome or Edge;
  the page lists what it found.
- **A character says nothing or talks nonsense**: the model may still be
  loading (the status under the top bar), or your card may be too small for
  the chosen model: Settings → **Running now** says what runs and why;
  pick a smaller model in the model menu, or use **Characters' brain online**.
- **Slow replies**: try Adventure mode, lighter graphics, or a smaller voice.
- **Something else**: Settings → **This device** → *copy this report* puts
  everything the game detected and chose on the clipboard, for a bug report
  on [GitHub](https://github.com/runvnc/tablefolk/issues).
