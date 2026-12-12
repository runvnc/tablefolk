# Start playing

Tablefolk is a toybox of little 3D worlds whose characters are played by
language models. Most run **in your own browser, on your own graphics card**:
nothing to install, nothing sent anywhere. You can watch a world go about its
day, walk in and talk to anyone, or build a world of your own.

## Open a world

1. Go to **[tablefolk.world](https://tablefolk.world)** and pick a world under
   *Worlds to try*, or open **[the app](https://tablefolk.world/app/?play=1)**
   and choose one on its welcome screen. Every world in the repository has a
   short link too: [tablefolk.world/hearthvale](https://tablefolk.world/hearthvale)
   ([all of them](./worlds)).
2. A loading screen with the world's title covers the page until everything
   is built; then the world appears with its intro card.
3. The first time a character speaks, the page asks before downloading the
   characters' model (about 2 GB for the smallest; kept in the browser
   afterwards). Say yes and wait for it once. Meanwhile you can walk about:
   the characters keep to their routines.

A world someone sent you as a **link** (`…/app/#s=…`) opens the same way.
One sent as a **picture, a .zip or a .json** file: drop it on the welcome
screen, or use **Open a world file** there.

## What you need

| | |
|---|---|
| Browser | Chrome or Edge 137+, Safari 27+ (26 without voices in the browser), Firefox 153+ on Windows or an Apple Silicon Mac. Desktop Chrome or Edge work best. |
| Graphics | Any card with WebGPU shows the world. For the characters' model the game starts with the best one the card holds: Gemma 4 E2B (about 2 GB to download) on smaller cards, E4B from 6 GB of graphics memory, Bonsai 2.5 27B (much the strongest) from 10 GB, marked "best fit for this device" in the model menu. |
| No graphics card to spare? | Settings → **Characters' brain online**: sign in with OpenRouter (your own account) and the characters think there. Or paste the address of an AI server you already run (any OpenAI-compatible one). |

If the browser can't run Tablefolk, the page says which browsers work and
what it found. Settings → **This device** shows what was detected and why
each model, voice and graphics level was chosen.

## Your first minutes

- **Walk**: W A S D or the arrow keys (Shift runs), or click the ground.
- **Look**: drag to turn the camera, the mouse wheel to zoom, **C** for the
  next camera (free, follow, first person), **V** for first person.
- **Talk**: walk up to someone and face them, then press **Enter** and type.
  Or hold the 🎤 button and speak. They answer aloud.
- **Use things**: **E** opens a chest, sits on a bench, reads a note, picks
  something up; click a thing to do the same.
- **Your things**: **Tab** opens the Adventurer pane: health, gold, the goal,
  your items (give, drink, read, wield, drop).
- **Fight**: a **click** or **F** attacks the nearest foe (or the one you click); **Ctrl-click** walks there; `/attack grub` in the chat names one.

All the keys, the cameras, the panes and the settings: [Playing: the app,
controls, brains and voices](/guide/reference/playing).

## Next

- [How a world plays](./gameplay): what the characters do on their own,
  the game modes, trading, giving, goals, fights, and saving.
- [All the worlds](./worlds), with what each is about.
- [Make your own world](/build/): from a sentence, in the map editor, or by hand.
