# Playing: the app, controls, brains and voices

The app is `/app/` (`app/index.html`). It needs WebGPU (see "Browsers"
below; desktop Chrome or Edge works best). Opened without a scenario it shows the welcome screen (a few worlds,
"build your own", and at the top **Open a world file** for a world shared as a picture, a .zip or a .json,
which can also be dropped on that screen); the "worlds" button brings it back.

## Browsers

Everything runs in Chrome or Edge 137 or newer, Safari 27 or newer, and
Firefox 153 or newer on Windows or an Apple Silicon Mac. The 3D world and the
characters need only WebGPU (Safari 26 has it; Firefox has none yet on Linux,
Android or Intel Macs). Two things need more:

| needs | for | without it |
|---|---|---|
| WebGPU | the 3D world, the characters (Gemma) | the page stops at a screen that says which browsers work and what it detected |
| JSPI (`WebAssembly.Suspending`): Chrome/Edge 137, Safari 27, Firefox 153 | Breeze in the browser; Qwen and other wllama models on the GPU | Breeze in the browser is greyed out with the reason; Qwen runs on the CPU |
| WebGPU `shader-f16` (the graphics card) | Breeze in the browser; speech input on the GPU | Breeze is greyed out; speech input runs on the CPU |

The Graphics pane's **This browser** section shows what was detected (browser,
operating system, graphics adapter, `shader-f16`, JSPI, threads, buffer
limits, memory), with ✓/✗ and what each enables, and lists what runs here.
A browser with WebGPU but no JSPI (Safari 26, older Chrome or Firefox) gets
one short toast after the world has loaded, once per browser version, with a
"details" button to that section; start-up is never held up. Scripts and
tests read the same values from `window.tablefolkBrowser`.

## Opening a world

A loading screen with the world's title (and `subtitle`), a progress bar and
the current step ("Planting the trees around", "Dressing the characters")
covers the page until the world is completely built: ground, walls, roofs,
trees, things and the characters' own bodies. Nothing half-built shows. Then
the world appears (with its intro card, if it has one), and only then does
the characters' model load, with the small status under the top bar: walk and
look around meanwhile; characters keep to their routines until it is ready.
Going to another section shows the same screen with the destination's name;
the model stays loaded. After 45 s the world shows anyway, and Settings → This
device says what was still loading.

## First visit

The first time a character speaks, the page asks before downloading the
model, cached in the browser afterwards. A first visit starts with the best
model the graphics card holds (`libs/device/index.js`: the card is found by
name and its memory looked up in a table, since browsers never report free
memory): Gemma 4 E2B (about 2 GB) below 6 GB, E4B from 6 GB, Bonsai 2.5 27B from
10 GB. The menu marks that one "best fit for this device"; a model the player
picked is kept. The
question waits behind the welcome screen and the world's intro card. Never
approve the download on a user's behalf.

## Controls

| key | does |
|---|---|
| W A S D / arrows | walk, relative to the camera: up is away from you on screen, two keys together go diagonally, the avatar turns to face where it goes and slides along walls (in first person: W/S walk where you look, A/D turn); hold Shift to run; a gamepad's left stick walks too (pressed in, or the right trigger, runs). In turn-by-turn play and the tabletop view the keys step a square at a time. The arrows also walk while the chat box is empty, so you can say something and walk on while the answer comes |
| click | attack, like F: a foe you click, or the nearest one in reach (a swing at the air, turned towards the click, with nobody there); in first person too. A click on a thing or on a character who is not a foe does what it did (below) |
| Ctrl-click the ground (⌘ on a Mac) | walk there (not in first person: there only the keys walk). In turn-by-turn play a plain click walks, square by square |
| click a thing | what E does on it: pick up a book or an item, open a chest, sit, lie down, read a note; out of reach the avatar walks there first and then uses it (in first person it says "too far"). Clicking a character still selects it; a drag never counts as a click |
| mouse wheel | zoom towards what the pointer is over, close enough to read a face, in every camera (the follow camera keeps following you while zoomed; in first person it narrows the view towards what the pointer is on: point and scroll, no dragging) |
| drag | turn the free camera about what the pointer is over when you start dragging: that point first slides to the middle of the screen, then the view turns about it (right-drag slides the camera); in the follow camera, turn the view around you (it keeps that angle while it follows you); in first person, look around |
| right-drag in first person | orbit like the free camera: the view leaves your eyes and turns about what the pointer is over (it slides to the middle of the screen first; the wheel moves in and out from it, and your body shows). Walking, turning, a look-drag or Esc bring the view back to your eyes, looking where you looked before |
| E | use what is in front of you: open a chest (take everything; E on an open, empty one closes it), sit on a seat, lie on a bed, hammer at an anvil, chop a tree, pick up, read a note, search a body, open a locked door with its key, talk; an animal's menu (milk, shear, pet, feed...) |
| F | attack the nearest foe (a click does too) |
| C | camera: the free camera, the follow camera and first person in turn (in first person your hands show the weapon and torch) |
| V | first person and back (C reaches it too) |
| H | window view: the webcam follows your head and the screen becomes a window onto the board: move your head and the board slides behind the frame; lean in to bring it closer (or, with the Graphics pane's "leaning in", to see more as through a real window) (face tracking in the browser; a small preview shows while it runs; hold still for half a second at the start) |
| P | the Characters button in the top bar: let them live on their own, and back (to waiting for you, thinking when you talk, or paused); the button shows which |
| Space, N | turn mode: end your turn (everyone near takes one; living.md, "How the game runs") |
| Tab, I | the Adventurer pane (Tab is not taken while you type in the chat or a box) |
| ` | the debug window (also Ctrl+Shift+D, or `?debug=1`): the selected character's last prompt and reply, model calls, book look-ups, the log, this device |
| Enter | chat |
| \ | open / close the side panel |
| Esc | close the panel or a dialog; in first person, end an orbit (back to your eyes); undo a zoom (back to the view before you zoomed in) |

Chat commands: `/attack grub`, `/wield sword`, `/cast heal me`, `/steal
rook` (skills); with animals `/milk cow`, `/shear sheep`, `/pet dog`,
`/feed horse`, `/groom horse`, `/fetch dog`, `/follow dog`, `/stay dog`
(`/milk(daisy)` works too). Walk up to someone and face them and they
become who you talk to (the chat's "to:"), unless you picked someone
yourself in the last few seconds. The 🎤 button is hold-to-talk: hold it down (mouse, finger, or
Space on the focused button) while you speak and let go to send; the words
go like typed chat (a tap under a third of a second is dropped with a hint). By default the browser's own recognition listens: Chrome's on-device one when
it has it (it installs a language pack of about 300 MB on the first click),
else its makers' servers. A browser without one uses this Tablefolk server's
Gemma or your own AI server when they can hear; else the 🎤 opens its
settings.

The **cog** beside the 🎤 has "Use a model on this computer": your voice then
stays there. It starts with TinyASR (Telegram, free software under the
GPL-3.0, downloaded from its makers): 36 MB once, on the processor, no
graphics memory. It hears the browser's language (75 of them, else English)
and is told the names of the characters around you, the nearest first. Press
the 🎤 before it has loaded and it records; the words follow. The other one
is Underdog Bark 3.0 (English, fewer mistakes): it asks before its download of
0.9-1.3 GB, loads after the characters' model on later visits (the 🎤 is
greyed out with its progress until then) and runs on the graphics card when
there is room, else on the processor. Untick the box to go back and free the
memory.

The 🎤 names the recogniser it is using (TinyASR, Bark GPU, Bark CPU, Chrome
on-device, Chrome cloud, Gemma, or your own server's model), and its tooltip
how long the last one took. The Voice pane's "Speech input" has these and
the rest: Bark on the processor, the Tablefolk server's Gemma (when its
operator set one up), or your own AI server when you use one for the
characters and its model takes audio.

**Cameras.** The follow camera is the default with an avatar (2026-11-14). The free camera orbits (drag) and
zooms freely and stays where you put it; every wall stands at half height
there, so no one is hidden behind one. The follow camera (C from the free
camera) starts as a high Diablo-style view behind the player and stays
centred on you; drag to turn it around you (from any side, tilted within the
free camera's limits) and it keeps that angle as you walk. Seen from behind,
walls between it and the player drop to a stub; turned elsewhere, every wall
stands at half height; a roof in the way turns see-through, and trees and
tall things between the camera and you fade away (the treetops fully, trunks
to a faint ghost) and come back as the view clears. C from first
person goes to the free camera. First person (C from the follow camera, or V)
looks through the avatar's eyes, with walls at full height; drag looks
around, right-drag orbits out of your head about what you point at (walking
brings you back). A world can start
in any of them (`"view"`: `overview`, `follow` or `first`); a door into a
subworld and back keeps the view you had.

**Giving.** Drag an item (or the gold) from the Adventurer pane onto a
character close by, or press its "give" button (the nearest one). The
character gets it and is told. Every hand-over shows: the two face each
other, the giver reaches out with the thing (its picture, coins for gold, a
little parcel for anything else) and it passes into the other's hand.

**Animals.** E near an animal (or `/milk cow` and the like) does things
with it: cows give milk, sheep and alpacas wool (each takes a while to come
back), you can pet, groom or scratch them, throw a stick for a dog, and feed
them anything they eat that you carry (an apple, a carrot, bread, hay; meat
or bread for a dog). A fed animal follows you for two minutes; a dog follows
when called (`/follow dog`, `/stay dog`). Deer, stags and foxes shy away from
a hand unless fed first. An animal makes its sound when you do something with
it, and one with a mind (`"talks": true`) is told what you did and answers.

**Talking.** A character turns to whoever it speaks to: someone near it names,
else whoever spoke to it last, else the player when close. The listener turns
back. It speaks softly to someone beside it and louder across a room.

## Panes and modes

User mode (the default) keeps the screen for the world. The left rail has
three icons: **Adventurer** (Tab or `I`: health, gold, wielded weapon, goal, items
with give / drink / read / wield / drop, then the view buttons, pace and
"living world", then the controls) and **Settings** (your chat name;
**Running now**: the characters' model, the voice, the speech input and the
graphics, each with its state and why it was chosen, and **Characters decide** (on rails, guided or free, and why), and **Game mode** (living, adventure or turn by turn, and why); **How the game runs**: as the world says (the default), Living world, Adventure or Turn by turn, for every world (living.md, "How the game runs"); **How much do characters decide for themselves?**: Auto (recommended: by what the brain loaded can do here, measured by a short capability check the first time; it may keep some decisions in code, shown as "guided (danger and needs in code)"), On rails, Assisted, Guided or Free, with what each costs (living.md); **The characters' AI**: where the characters think. **In this browser** (the in-browser models, free once downloaded), **Local server** (an OpenAI-compatible server you already run: its address, a key if it needs one, **Detect** to find one on this computer, then its model from the list) or **OpenRouter** (sign in or paste a key, then the model from a list: Qwen 4 35B A3B is the default and first, any OpenRouter model id can be typed). The top line says what is in use now; **Use this for the characters** switches without reloading the page and the line says when the new one answers. The key and the server address are shared with the world builder; the characters keep their own model. Offered by itself when the model fails to load; links to the **Voice**
and **Graphics** panes, **This device** and **Messages**; and the switch to
developer mode) and **This device** (its own icon, also linked from
Settings). **This device** starts with the **Memory budget**: the graphics
memory detected and how (the card's name, a measurement, what you said, or
a share of shared memory), then what the characters' model and the graphics
take, in that order, what is left for a voice, each voice that runs on the
graphics card against it ("ZONOS3-Mini wants 2 GB, 0 GB left: no") and the
one chosen with why; then speech input and the decision model with their
own sums, and what the budget does not count. The numbers are the ones the
game used when it decided. Below that: what was detected (the graphics card
and its memory, the browser's abilities, storage), what runs now, and every
choice of model and every fallback with its time; "copy this report" puts it
on the clipboard. The chat box at the bottom right is just the
conversation: the messages button (the last 300 lines), the message, the 🎤
and send. The "to:" picker shows only when there is more than one character
to talk to (the box says who listens: "Talk to Oracle…"), and a slim health
bar only while you are hurt. All the keys work as before.

**Downloads on screen.** While ZONOS3-Mini or Breeze TTS 2 (the voice), TinyASR or Underdog
Bark (speech input) downloads or loads, a small card under the top bar on the
right shows what it is doing with a progress bar; it says "ready" for a few
seconds and goes (an error stays a little longer; click to dismiss). The
Voice pane has the details.

**Speech bubbles.** A line shows in full up to 256 characters, wrapped. A
voiced line's bubble stays until its voice has finished (it waits its turn
while others speak); an unvoiced one stays for a reading time by its length.
**What they said before**: for 45 seconds after a character speaks, a small
💬 floats over its head (hovering the character shows it again later).
Hover the 💬 itself and a card above its head lists its last lines (newest at the bottom, with how long ago, and
▶ to hear one again); tap the 💬 to keep the card open (tap again, Esc or a
click elsewhere closes it). The messages button has the whole conversation.
Breeze in the browser shares the graphics card with the picture, so the picture drops to 15 fps while it speaks (Graphics pane, "While Breeze speaks").

**Dev mode** (Settings → "Turn on developer mode", or `?dev=1`, remembered in the browser; the DEV button on the rail turns it off again, as does `?dev=0`;
`?play=1` shows user mode for that page only) puts every pane on the rail
(Messages, World, Character, Scenario, Library, Voice, Graphics, Debug) and
adds the brain loop buttons, turn controls and the command box; the chat
box keeps the chat name, gold, pace, view buttons and controls line as
before.

## The Spawn tool

To watch what everyone does with a monster or an animal among them: a
**Spawn** button (🐺) on the bar at the bottom, in any world, when the game
was opened from the world builder's **Play** (`?spawn=1` in the address) or
with Settings' **Spawn tool** ticked. It opens a strip: the body (the game's
monsters and animals, the world's own and library bodies the world has
loaded, people), **hit points** (blank: the body's usual, as a character of
that body gets in a world), and whether it is **hostile** (its own way:
mindless monsters fight, animals wander, people talk; or hostile: attacks;
or peaceful). Each click on the ground puts one there (the nearest free
square). They are real characters: hostile ones go for the player and the
others, animals graze and wander, anyone can fight them, and they are
defeated at 0. A world that was not living starts living on the first one,
so they move (P pauses). The strip lists everyone spawned with their health
(`12/15 hp`, `defeated`); a click on one removes it, **remove all** removes
them all, **Done** or Esc stops the clicking. Spawned characters are never
saved: not in the saved game, not in the world.

## Brains (the model menu)

| choice | what |
|---|---|
| Gemma 4 E2B (LiteRT-LM) | the default, ~2 GB, in the browser on WebGPU |
| Gemma 4 E4B | larger (~3 GB), better at following rules |
| Gemma 4 E2B with sight | the full multimodal model (~2.6 GB, needs a 6 GB graphics card): characters see when they `look` |
| Bonsai 2.5 27B | Prism ML's ternary 27B (~6 GB; Bonsai 2.5 since 2026-11-27, the same size and speed as Bonsai 2, at least as good in the tests), much smarter; needs a 10 GB+ graphics card (or an Apple Pro/Max chip); runs on the webml-community WebGPU kernels |
| Raon-1 nano | KRAFTON's 3B model (~1.8 GB download), Korean and English: smarter than Gemma 4 E2B in the tests (it haggles, keeps prices, sells in Korean) but its turns take 3-4 times as long, and it needs a graphics card with 8 GB or more (about 4.8 GB with the game). Loading takes 1.5-3 minutes each time the page starts it; a 4,096-token window, so characters remember less of the conversation |
| Qwen1.5 0.5B | the older 0.5B chat model (Q4_0 GGUF, ~395 MB, on wllama) people laugh at: "10 + 10 = 11", "The Earth has 46,942 moons". Simple mode by default; The Oracle runs on it. If the graphics card is too full it loads on the CPU, about 3x slower |
| Qwen2.5 0.5B | Alibaba's smallest chat model (Q4_K_M GGUF, ~490 MB, on wllama), about 50 tokens a second: gets facts wrong with confidence. Simple mode by default (see "Very small brains" in [characters.md](characters.md)) |
| OpenAI-compatible endpoint | for a player who already has an AI server or an OpenRouter key: paste its address (an OpenAI-compatible one ends in `/v1`, e.g. `http://localhost:8080/v1`; a server on your own computer must allow this page's requests, CORS) or the key. Blank uses this Tablefolk server's proxy where the server runs one (never on tablefolk.world: there it asks for an address). It is set in Settings, **The characters' AI** (Local server or OpenRouter; see above), and **Use this for the characters** connects without a reload. It is called ready only once the model has answered; when it does not, a notice says why in plain words ("Your AI server at … did not answer (404)…", "OpenRouter … refused the request (401 …)") with **Change the AI setting** and **Try again**, and Running now has a **change** link; the ⚙ endpoint button in the top bar opens the setting. Vision sends pictures |

Hidden test engines (MiniCPM, Transformers.js) are listed in
`app/llm_js/agent-brain.js`. One model runs for all characters, in one shared
worker that stays loaded two minutes after the last tab closes, so a reload
is fast.

## Voices

Speech is on by default (unless the player turned it off). Engines (Voice
pane; the server's admin page sets the default): **ZONOS3-Mini** (Zyphra;
natural and expressive, 43 languages, clones a voice from its sample; about a
1 GB download once, asked first; runs on the graphics card through WebGPU in
about 1.5 GB, with no special browser flags; on an RTX 2060 beside the
characters' model it speaks about ten times faster than real time, its first
sound in under a second). It is the first choice: offered when the graphics
card has 2 GB left beside the characters' model, and picked by itself once
downloaded, but only when the graphics card has room for it beside the
characters' model and the graphics (a heavier graphics quality leaves less:
at high quality on a 6 GB card it is left out, and "Running now" says why).
If a voice crashes, loses the graphics card or runs out of memory (or its
lines stop sounding), it is not tried again this session: the next lighter
voice takes over at once (ZONOS3-Mini or Breeze to Pocket-TTS small, Pocket-TTS
to the browser's own speech) with a one-time message saying which voice now
speaks and why, and Settings' "Running now" and "This device" show the
reason. Picking it again in the Voice pane tries it again. Running out of
graphics memory also keeps ZONOS3-Mini out for a day. The library's voices are cloned for it ahead of time.
Its language is in the Voice pane: Automatic (the default) speaks English,
and tells languages with their own script (Russian, Japanese, Chinese,
Korean, Arabic, Hindi...) by their letters; pick French, German or any of
the others to have Latin-script lines read in that language. Android phones
with 8 GB of memory or more are offered it too; iPhones and smaller phones
keep Pocket-TTS.
Pocket-TTS small (18M
parameters, about 40 MB, English) and the 100M one (about 120 MB, five
languages), and **Breeze TTS 2 in this browser** (3B, much more natural
and acted; used only when you pick it under Engine, never by itself; its
weights are for non-commercial use): a 2.5 GB download once (asked
first), on the graphics card through WebGPU (it needs JSPI (see "Browsers") and the `shader-f16`
feature, which Chrome on Linux with NVIDIA hides unless it is started with
`--enable-dawn-features=vulkan_enable_f16_on_nvidia`; without either the option is greyed
out and says which is missing, and the worker checks both before the download; about 0.6x realtime on an RTX 2060, so best on bigger cards). Voices are placed in space. The slider beside the speaker
button in the top bar (and the Voice pane) sets their volume. The Voice pane
can clone a voice from a sample. "The browser's own speech" is in the Engine
list too (no download; not placed in space).

**Sound effects** are placed in the world: a door, a blow, coins or a chest
sound from where they happen, panned by where that is in your view and
fainter with distance from you (half as loud at 3 m, silent past 20 m), so
other people's doors across the village are faint or silent. Doors are about
as loud as a footstep. Settings → "Sound and bubbles" has the effects'
volume (voices have their own slider).

**Activity bubbles**: besides speech, characters show what they are doing
("Bram eats the bread") in small, quiet bubbles. By default (Settings →
"Activity bubbles: nearby") only for the one you talk to or have selected,
or someone within about 6 m and on screen, at most one every few seconds
each (a newer one replaces it); routine work you can see in their clips
(making bread at the oven, sitting, lying down, getting up) shows nothing
unless it is the one you talk to. A fight, a theft, a raid or anything to or
about you always shows. "all" shows every one, "off" only those that always
show. Speech is never hidden, and the Messages pane keeps everything.

## Graphics

The Graphics pane sets quality, shadows, the sea and "smart memory" (the
embedding model). Light is the default; every quality uses the simple sea and
sky (the detailed ocean and island only come with `?island=1`). The 🔊/🔇
button at the top turns speech on and off; its tooltip names the voice in
use. The voice is the one picked in the Voice pane, else **Breeze TTS 2 in the browser** when it was downloaded
and the graphics card has room beside the characters' model (3.5 GB), else
the site's default (Pocket-TTS). When Breeze would fit but isn't downloaded,
the game offers it once (twice at most) after the characters' model is
ready, also from Settings; it downloads (2.5 GB) and starts in the
background while the current voice keeps talking, then takes over. The ⏺ button beside it records a video of the 3D view with
the voices and sound effects (about 30 fps; MP4 with H.264, or WebM where
MP4 isn't available); click it again to stop, and the file downloads. Panels
and the chat box are not in the picture. The Debug pane's APNG recorder is
the older debugging one (4 fps, no sound, the world's state inside the file). URL flags for weak machines and
testing:

| flag | effect |
|---|---|
| `?gfx=light\|medium\|high` | quality for this page (shadows and moving sea off below high). Light is for small graphics cards: the simple island, no shadow maps or post effects, one pixel per screen point, lighter wall stones and floor tiles, 1024 px character textures (about 280 MB of graphics memory for the tavern scene, against 620 MB at medium) |
| `?fps=N` | cap the frame rate |
| `?norender=1` | no 3D drawing at all (the model gets the GPU) |
| `?art=1` | no model, no voices, no intro card: art review |
| `?nofog=1` | no fog of war |
| `?webgl=1` | WebGL2 instead of WebGPU |
| `?tabletop=1` | the top-down tabletop view ([world-builder.md](world-builder.md)) |
| `?assets=<url>` | load assets (the core pack) from elsewhere |
| `?trustSkills=1` | run skill and package code from anywhere |
| `?embed=wasm` | smart memory on the CPU |
| `?nowelcome` | skip the welcome screen |
| `?island=1` | the old fixed HD island |

## Tabletop view

`/app/?tabletop=1#s=...`: the board from straight above for a tabletop
role-playing game, printed or shown on a screen laid flat. Name labels, a
square grid, a list to show or hide each character (a game master can keep
monsters hidden), save PNG (100/150/300 px a square), print at one inch per
square (tiled over pages) or fitted to one page, full screen. Wheel zooms
about the pointer, drag pans, double-click / 0 / "fit" fits, +/- and arrows.
In edit mode drag things to move them, R turns, Delete removes; "use this
layout" sends the fixed layout back to the world builder (`app/tabletop.js`). In
turn mode (`?mode=turns` or a world's `"mode": "turns"`) the table plays:
click a square to walk there (up to the squares left), Space, N or End turn
ends the turn, and a ring with "thinking…" marks whose turn it is.
