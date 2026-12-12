# For developers

Tablefolk is open source ([GitHub](https://github.com/runvnc/tablefolk)): a
Babylon.js game on WebGPU, characters run by language models in the browser
(LiteRT-LM for Gemma, llama.cpp builds through wllama, WebGPU kernels for
Bonsai) or on any OpenAI-compatible server, a small Bun server, and a
Cloudflare Worker for the public site. There is no build step for the game:
the files in `app/` and `libs/` are what the browser loads.

## Run it

```bash
git clone --depth 1 https://github.com/runvnc/tablefolk.git
cd tablefolk
bun server/server.js 8000        # http://localhost:8000/  (the app: /app/, the builder: /builder/)
```

Or with Docker: `docker run --rm -p 127.0.0.1:8000:8000 runvnc/tablefolk`.
Useful addresses: `/app/?dev=1` (developer mode: every pane, the brain
loop, the command box), `/app/?art=1` (no model: for looking at the world),
`/app/?debug=1` (the debug window). Server settings, the admin page and keys
for the server's own models: [Running the server](/guide/reference/server).

## Where things are

| | |
|---|---|
| `app/` | the game: `app.js` (scene, board, characters, commands), one file per system (`scenario.js`, `jobs.js`, `mind.js`, `live.js`...), the world builder (`builder.js`, `map-editor.js`) |
| `libs/` | standalone `@tablefolk/*` packages the game is built on: [Libraries](./libs/) |
| `server/` | the Bun server, the world generator (`worldgen-core.js`, shared with the Worker) |
| `cloud/` | the Cloudflare Worker for tablefolk.world |
| `packages/`, `skills/`, `roles/`, `jobs/` | content: [Packages](./packages/), [Built-in skills, roles and jobs](/build/catalogue) |
| `scenarios/` | the worlds that ship ([All the worlds](/play/worlds)) |
| `assets/` | models, tiles, sounds, the asset pack list (`assets/pack.json`) |
| `plugins/`, `.claude/skills/` | the agent skills, which are also this documentation |
| `tools/` | tests, asset pipelines, `bump.py`, `docs.py` |

The full map and every file's job: [Architecture](/dev/reference/architecture).

## Rules for every change

1. **Bump versions** after editing a file under `app/`: `python3 tools/bump.py <files>`
   (the `?v=` cache busting; [Conventions](/dev/reference/conventions)).
2. **Document in the same commit**: what users see in the scenario skill's
   chapter, internals in the developer skill, a line in `CHANGELOG.md`, the
   file's header comment.
3. **Test in a real browser** ([Test tools](./test-tools)), never approving a
   model download in a test.
4. **Public repository**: no secrets, only redistributable assets.
5. New scenario fields go through `normalizeScenario` in `app/scenario.js`.
6. **Libraries** read no game globals and carry no `?v=`: `node tools/libs.mjs check`.

## Tests

- Browser tests drive a real Chrome over the DevTools protocol, with the
  real in-browser models: [Test tools](./test-tools) (how to run them) and
  [Testing](/dev/reference/testing) (the kit, evals, traps).
- Node tests for the parts without a page: `node libs/script/test.mjs`,
  `node tools/worldgen-tools-test.mjs`, `node tools/keeper-rules-test.mjs`.

## Going deeper

| topic | chapter |
|---|---|
| how the page starts, globals, events, coordinates, saves | [Architecture](/dev/reference/architecture) |
| the board, walls, roofs, darkness, cameras, the tabletop view | [Rendering](/dev/reference/rendering) |
| model engines, downloads, how a turn's prompt is built and read, sight, speech | [Brains](/dev/reference/brains) |
| characters that behave on tiny models: state card, memory, roles, director | [Minds](/dev/reference/minds) |
| the server, the world generator and its checks | [Server](/dev/reference/server) |
| adding objects and bodies, model pipelines, hosting | [Assets](/dev/reference/assets) |
| lessons learned | [Gotchas](/dev/reference/gotchas) |
| extending the game without touching the engine | [Packages](/guide/reference/packages), [Package API](/guide/reference/api) |

## This documentation

The site is built from the agent skills' chapters (nothing is copied) plus
a few pages of its own in `docs/`: `cd docs && bun install && bun run dev`.
It is published at `tablefolk.world/docs/` with the rest of the site
(`bun cloud/build.mjs --deploy` builds it). How it is put together:
[Conventions](/dev/reference/conventions), "Docs site".

## Contributing

Bug reports and ideas: [GitHub issues](https://github.com/runvnc/tablefolk/issues);
the Settings → This device report (*copy this report*) helps with anything
about models, voices or graphics. Pull requests follow the rules above.
What changed lately: the [Changelog](/changelog).
