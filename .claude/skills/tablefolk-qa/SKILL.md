---
name: tablefolk-qa
description: Test Tablefolk worlds the way players meet them - film them on a rented machine, measure what can be measured, have the footage reviewed blind, and play them through as a first-time player, a breaker or a story reviewer. Use before calling any visual, animation, interface or gameplay change done, before listing a world on /app, or when asked to QA or playtest.
---

# The QA department

The rule: **nothing is "checked" without evidence**. A pass names the clip, frame or numbers it rests on, and says
what was not looked at. "Looks fine" from one screenshot is how walls that flicker and animals that walk backwards
got through. The examples people give are examples, not the list: start open-ended, then go to targeted checks.

## Where it runs

On a rented box, never the maintainer's laptop: `tools/cloud-gpu/play-box.sh up 4` (destroys itself), `sync` after
every edit, `tunnel` for drive.mjs. Reviews cost money: the ledger is `tools/qa/work/spend.json` (`QA_BUDGET`, $5).

| Tool | What it does |
|---|---|
| `tools/qa/qa.sh checks.mjs <world> --run=<name>` | Measures: facing against travel, sliding, feet and floor, body size, surfaces in one plane, floating props, covered or cut-off interface, page errors and reloads |
| `tools/qa/qa.sh tour.mjs <world> --run=<name> [--only=opening,walk]` | Films the world (opening, idle, orbit, each place, walls, each body, each walk) |
| `node tools/qa/watch.mjs --run=<name>` | Gemini Helium reviews the clips with no hints; a strip of frames for every finding in `evidence/` |
| `node tools/qa/sheet.mjs clip.mp4 out.png --at=2.5 --span=1` | Frames of a moment, to look at yourself |
| `node tools/qa/listen.mjs list.json --blind` | Sound files heard blind by Gemini Helium, three times each. Trust answers that agree; told what a sound is for, it agrees with anything. Not a judge of taste or of the mix in the game |
| `node tools/qa/drive.mjs …` | Play by mouse, keyboard and screenshots only (its header lists the commands) |
| `node tools/qa/model-log.mjs --run=<name> --for=60` | Beside drive.mjs: every question the game puts to its model, the answer, the time, and all that is said. A player sees that a line is silly; this shows why |
| `node tools/qa/typed-anywhere.mjs <world>` | Sentences typed with no box open reach the chat box whole; single letters are still keys |
| `node tools/qa/gpu-loss.mjs <world> --times=2` | Kills the browser's graphics process in mid-game: does the world draw again, how soon, and is the evening the same one? Restart Chrome between runs |
| `node tools/qa/calibrate.mjs <world>` | Plants known bugs and scores the video reviewer |
| `node tools/qa/acting-eval.mjs --cdp=<port> --load=<model> --probe` | Does a brain do what it says: 40 requests scored in code (`--selftest` without a model; brains.md, "Acting") |
| `node tools/qa/beside-test.mjs` | On the box: frames, graphics memory and tokens/s with an AI server on the same card, and whether the world was drawn at all |

## What each can and cannot see (calibrated 2026-12-18, The Keeper's Lair)

- The video reviewer clearly caught 1 of 8 planted bugs (a magenta box); two of the eight were weak plants. It missed
  a body walking backwards and one sliding with no walk animation, and it reads "standing behind a wall" as "inside
  the wall". It is good at the interface: covered, cut-off and confusing text. Never take its silence as a pass.
- The measured checks caught all seven plants tried. They know nothing about taste, lighting, sound, story or fun.
- `calibrate.mjs` prints "matched" when the words fit: read the finding, it may be about something else.
- A clip can be a lie: the tools refuse blank pictures and fallback renderers because both happened.

## The team (one agent each; give it its brief, the world and a run name, not your own opinion of the world)

- **First-time player.** Knows nothing: no source, no docs, no scenario file. Only drive.mjs. Plays as a curious person
  would, says before each step what they think the game wants, and notes every moment of confusion, boredom,
  delight or distrust. Reports where they would have quit.
- **Breaker.** Does what nobody intended: spams buttons, drags off the edge, talks nonsense, reloads mid-fight,
  resizes, pauses, runs out of gold, orders the impossible. Steps to repeat for every break.
- **Story and character reviewer.** Talks to everyone. Do they answer what was asked, remember, stay in character,
  and do what they said they would? A promise with no action is a bug.
- **Visual reviewer.** Runs the checks and the tour, looks at the frames of every claim, marks it real or not.
- **Hardware tester.** Frame times, memory, loading, each graphics level and each tier of model.
- **Lead.** Removes duplicates, reproduces each finding, ranks them: broken, confusing, ugly, minor. Reports what was
  found, what was judged false and why, and what nobody looked at.

A bug the owner finds that QA missed becomes a plant in `tools/qa/plants.mjs` or a check, the same day.

## The report

For each finding: what a player sees, the evidence (file and time), steps to repeat, how sure, how bad. Then what was
covered and what was not. Fixes are checked again by the same test that found the problem.

## The rented browser dies after about 17 minutes (measured 2026-12-19)

Headless Chrome with Vulkan on the rented Linux boxes (NVIDIA 560) leaks one memory mapping per drawn frame, with any
page: a bare WebGPU page that only clears its canvas does it too. At 65,530 mappings its graphics process dies
("vkAllocateMemory failed", "Bad file descriptor"), and the game reloads itself or shows "WebGL not supported".
It is not a finding about the game. Restart the box's Chrome before each long run, at the latest after 12 minutes of
drawing; `wc -l /proc/<pid of type=gpu-process>/maps` shows how far it is.
