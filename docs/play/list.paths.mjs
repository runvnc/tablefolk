// Generated pages under /play/: "worlds", every world in scenarios/ (see ../.vitepress/config.mjs).
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const dir = fileURLToPath(new URL('../../scenarios/', import.meta.url))
const SITE = 'https://tablefolk.world'
const esc = t => String(t ?? '').replace(/\|/g, '\\|').replace(/[<>]/g, c => ({ '<': '&lt;', '>': '&gt;' }[c])).replace(/\s+/g, ' ').trim()
const first = t => (String(t || '').match(/^[^.!?]*[.!?]/) || [t || ''])[0]

function worlds() {
  const showcase = (() => { try { return JSON.parse(fs.readFileSync(dir + 'showcase.json', 'utf8')) } catch { return [] } })()
  const all = fs.readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'showcase.json').flatMap(f => {
    try { const s = JSON.parse(fs.readFileSync(dir + f, 'utf8')); return s && !Array.isArray(s) && s.title ? [{ name: f.slice(0, -5), s }] : [] } catch { return [] }
  }).filter(w => !/test|eval/i.test(w.name))
  const row = ({ name, s }) => {
    const people = (s.agents || []).filter(a => a && !/^(cow|dog|cat|horse|sheep|goat|pig|chicken|deer|fox|alpaca)$/i.test(a.model || '')).length
    const kind = [s.live ? 'lives on its own' : '', s.goal ? 'has a goal' : '', s.sections || s.subworlds ? 'several maps' : '', (s.packages || []).length ? 'package: ' + s.packages.join(', ') : '', !(s.agents || []).length && !s.generate ? '' : ''].filter(Boolean).join('; ')
    return `| [${esc(s.title)}](${SITE}/${name}) | ${esc(s.subtitle || first(s.intro))} | ${people || ''} | ${esc(kind)} |`
  }
  const head = '| world | about | characters | |\n|---|---|---|---|'
  const shown = new Set(showcase.map(w => w.file.replace(/\.json$/, '')))
  const featured = showcase.map(w => all.find(x => x.name === w.file.replace(/\.json$/, ''))).filter(Boolean)
  const rest = all.filter(w => !shown.has(w.name)).sort((a, b) => a.s.title.localeCompare(b.s.title))
  return `# All the worlds

Every world that comes with Tablefolk (the \`scenarios/\` folder), each
opening straight into the game. A short link works for each:
\`tablefolk.world/<name>\` (on your own server, \`localhost:8000/<name>\`).
This page is made from the worlds themselves when the documentation is built.

## Worlds to try

The ones on the home page and the app's welcome screen.

${head}
${featured.map(row).join('\n')}

## Every other world

Smaller scenes, examples for authors, and worlds made to try one feature.

${head}
${rest.map(row).join('\n')}

Make your own: [Making worlds](/build/).
`
}

export default { paths: () => [{ params: { list: 'worlds' }, content: worlds() }] }
