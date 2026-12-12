# Agent skills

Tablefolk's documentation is written so that AI coding agents can use it
directly. It comes as two **agent skills**: folders with a `SKILL.md`
overview and a `reference/` folder of chapters, the format that Claude Code
and other agents load on demand. These pages *are* those chapters: the
[User guide](/guide/) is the scenario skill, the [Maintainers](/dev/) section
is the developer skill. Nothing is copied, so the site and the skills never
disagree.

| skill | for | where |
|---|---|---|
| **tablefolk-scenario** | writing, editing and sharing worlds: an agent turns "a haunted tavern where the ghost wants to be taken seriously" into a scenario JSON and a playable link | `plugins/tablefolk-scenario/skills/tablefolk-scenario/` (a Claude Code plugin) |
| **tablefolk-dev** | working on Tablefolk's own code: rules for every change, the architecture, rendering, the brains, tests, assets, the server | `.claude/skills/tablefolk-dev/` (loads by itself in Claude Code when you work in the repository) |

## Install the scenario skill

**Claude Code**: the repository is a plugin marketplace.

```text
/plugin marketplace add runvnc/tablefolk
/plugin install tablefolk-scenario@tablefolk
```

Then ask: *"Make me a Tablefolk world: a lighthouse keeper who hasn't spoken
to anyone in a year, and a shipwrecked sailor who won't stop talking."* The
agent reads the overview, opens only the chapters the job needs, writes the
JSON, runs `scripts/scenario_link.py encode` and gives you the link.

**Other agents** that read skill folders (or any agent you can point at
files): copy `plugins/tablefolk-scenario/skills/tablefolk-scenario/` into
the agent's skills folder, or clone the repository and tell the agent to
read `SKILL.md` there first. The skill needs Python 3 for its link script
and nothing else; opening the link needs a browser with WebGPU.

What it can do:

- write a world from a description, or change one ("give the baker a
  secret", "make the dungeon two levels deep");
- decode a link someone sent (`scenario_link.py decode '<link>'`), edit it,
  and encode it again;
- make a page that opens the world (`--html`), or a link for your own server
  (`--base`);
- write packages: new items, bodies, commands, jobs and whole games with
  code ([Packages](/guide/reference/packages), [Package API](/guide/reference/api)).

## The developer skill

`.claude/skills/tablefolk-dev/SKILL.md` starts with the rules every change
follows (bump versions, document in the same commit, test in a real
browser, public repository) and a table of chapters to read as needed. In
Claude Code it is found by itself when the session starts in the
repository; `CLAUDE.md` at the top points to it too. Any other agent: tell
it to read that file first.

`python3 tools/docs.py <words>` prints the sections of both skills about a
topic (`tools/docs.py walk-in buildings`); `--list` prints every chapter's
headings. Agents use it to find the paragraph they need without reading
whole chapters.

## How the chapters are written

Both skills are written for agents and people at once:

- each chapter is about one topic and starts with what it covers, so an
  agent reads only what the job needs;
- facts carry their source file in a code span (`app/scenario.js`) and,
  where it matters, the date they were measured;
- rules are stated once, in the chapter that owns them, and linked from
  elsewhere.

Changing them: user-visible behaviour goes in the scenario skill, internals
in the developer skill, a line in `CHANGELOG.md`; see
[Conventions](/dev/reference/conventions).

## Skills inside the game

The game has its own, different *skills*: abilities you give a character in
a world (magic, healing, thievery, trade, painting...), each a folder with a
`skill.json` and sometimes code. Those are described in
[Skills and roles](/guide/reference/skills-and-roles) and listed in
[Built-in skills, roles and jobs](/build/catalogue).
