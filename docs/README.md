# The documentation site

A [VitePress](https://vitepress.dev) site (Vite-based, runs under Bun or
Node) built from the same Markdown files the agent skills use, so there is
one copy of every chapter:

| page | source |
|---|---|
| `/` | `index.md` (the audiences) |
| `/play/`, `/play/gameplay` | `play/*.md`: for players |
| `/play/worlds` | made from `scenarios/*.json` (`play/list.paths.mjs`) |
| `/build/` | `build/index.md`: making worlds, what to read for what |
| `/build/catalogue` | made from `skills/`, `roles/`, `jobs/` (`build/cat.paths.mjs`) |
| `/agents/` | `agents/index.md`: the agent skills and installing them |
| `/develop/`, `/develop/test-tools` | `develop/index.md`; `tools/browser-test/README.md` |
| `/develop/libs/`, `/develop/libs/<name>` | `libs/README.md`; `libs/<name>/README.md` |
| `/develop/packages/<id>` | `packages/<id>/README.md` (or its manifest's description) and what `tablefolk.json` holds, with the worlds that use it |
| `/guide/` | `plugins/tablefolk-scenario/skills/tablefolk-scenario/SKILL.md` (from line 5, after the skill's front matter) |
| `/guide/reference/<chapter>` | `plugins/tablefolk-scenario/skills/tablefolk-scenario/reference/<chapter>.md` |
| `/dev/` | `.claude/skills/tablefolk-dev/SKILL.md` |
| `/dev/reference/<chapter>` | `.claude/skills/tablefolk-dev/reference/<chapter>.md` |
| `/changelog` | `CHANGELOG.md` |
| `/CHARACTER-AI` | the file in this folder (`LAUNCH-PLAN.md` and `REQUESTS.md` stay out) |

The pages made from the repository (the chapters, the worlds, the catalogue,
the libraries, the packages) are written as files by `.vitepress/generate.mjs`
when the config loads, from the `*.paths.mjs` module beside each (git-ignored,
marked as made, rewritten on every build): VitePress's local search indexes
only files on disk, so dynamic routes left all of them out of the search. The
overview pages and the changelog use `<!--@include-->`. The scenario guide's
and the maintainer manual's sidebars follow each `SKILL.md`'s chapter table
(`.vitepress/config.mjs`); the libraries' and packages' list their folders.
Restart the dev server after adding a chapter. The site lives under
`/docs/` (`base`), with clean URLs.

```bash
cd docs
bun install          # or npm install
bun run dev          # http://localhost:5173/docs/
bun run build        # static site in docs/.vitepress/dist (the Bun server serves it at /docs/)
```

The default theme is extended in `.vitepress/theme/` (`custom.css`: the scrollbars).

Published with the rest of tablefolk.world: `bun cloud/build.mjs --deploy`
builds this site into `cloud/public/docs/`. The home page links it
(Documentation, in the header and its own section).

Writing chapters so they work in both places: link other chapters with
relative links (`[board.md](board.md)`), and name repository files in code
spans (`app/scenario.js`), not links.

