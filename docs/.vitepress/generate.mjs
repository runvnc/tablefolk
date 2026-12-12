// Writes the pages that are made from the repository as real files before VitePress reads the
// site (the local search indexes only files on disk: pages from dynamic routes were left out of
// it). Each *.paths.mjs module says what goes where; the files are git-ignored (../.gitignore
// lists them) and rewritten on every build or dev start.
//
//   guide/reference/<chapter>.md     the scenario skill's chapters
//   dev/reference/<chapter>.md       the developer skill's chapters
//   play/worlds.md                   every world in scenarios/
//   build/catalogue.md               skills/, roles/, jobs/
//   develop/libs/<name>.md           libs/<name>/README.md
//   develop/packages/<id>.md         packages/<id>/ (README, manifest, worlds)
import fs from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const docs = fileURLToPath(new URL('../', import.meta.url))
const SOURCES = [
  ['guide/reference/', 'guide/reference/chapter.paths.mjs', 'chapter'],
  ['dev/reference/', 'dev/reference/chapter.paths.mjs', 'chapter'],
  ['play/', 'play/list.paths.mjs', 'list'],
  ['build/', 'build/cat.paths.mjs', 'cat'],
  ['develop/libs/', 'develop/libs/lib.paths.mjs', 'lib'],
  ['develop/packages/', 'develop/packages/pkg.paths.mjs', 'pkg'],
]
const MARK = '<!-- made by docs/.vitepress/generate.mjs from the repository: edit the source, not this file -->\n'

export async function generate() {
  let n = 0
  for (const [dir, mod, param] of SOURCES) {
    // the previous run's files go first (a removed chapter must not linger)
    for (const f of fs.readdirSync(docs + dir)) if (f.endsWith('.md') && fs.readFileSync(docs + dir + f, 'utf8').startsWith(MARK)) fs.rmSync(docs + dir + f)
    const m = await import(pathToFileURL(docs + mod).href + '?t=' + Date.now())
    for (const p of await m.default.paths()) { fs.writeFileSync(`${docs}${dir}${p.params[param]}.md`, MARK + p.content); n++ }
  }
  return n
}
