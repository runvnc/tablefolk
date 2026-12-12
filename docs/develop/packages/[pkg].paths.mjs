// One page per package in packages/: its README when it has one, then what its manifest
// (tablefolk.json) holds and which worlds use it.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const dir = root + 'packages/'
const esc = t => String(t ?? '').replace(/\|/g, '\\|').replace(/[<>]/g, c => ({ '<': '&lt;', '>': '&gt;' }[c])).replace(/\s+/g, ' ').trim()
const keys = v => Array.isArray(v) ? v.map(x => typeof x === 'string' ? x : x?.id || x?.name || x?.type || '').filter(Boolean) : v && typeof v === 'object' ? Object.keys(v) : []
const worlds = () => fs.readdirSync(root + 'scenarios').filter(f => f.endsWith('.json')).flatMap(f => { try { const s = JSON.parse(fs.readFileSync(root + 'scenarios/' + f, 'utf8')); return s && s.title ? [{ name: f.slice(0, -5), s }] : [] } catch { return [] } })

export function list() {
  return fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(`${dir}${d.name}/tablefolk.json`)).map(d => {
    let m = {}; try { m = JSON.parse(fs.readFileSync(`${dir}${d.name}/tablefolk.json`, 'utf8')) } catch {}
    return { id: d.name, m }
  })
}
function page({ id, m }) {
  const readme = fs.existsSync(`${dir}${id}/README.md`) ? fs.readFileSync(`${dir}${id}/README.md`, 'utf8') : `# ${m.name || id}\n\n${m.description || ''}\n`
  const rows = ['items', 'bodies', 'jobs', 'skills', 'roles', 'threats', 'uses', 'lines', 'cards', 'powers', 'designations', 'resources', 'modules', 'requires']
    .map(k => [k, keys(m[k])]).filter(([, v]) => v.length).map(([k, v]) => `| ${k} | ${v.map(x => '`' + esc(x) + '`').join(', ')} |`)
  const used = worlds().filter(w => (w.s.packages || []).some(p => String(p).replace(/^.*\//, '') === id))
  return `${readme}

---

## In the manifest

\`packages/${id}/tablefolk.json\`${m.version ? ` (version ${m.version}` + (m.license ? `, ${m.license}` : '') + ')' : ''}: ${esc(m.description)}

| | |
|---|---|
${rows.join('\n')}

${used.length ? `Worlds that use it: ${used.map(w => `[${esc(w.s.title)}](https://tablefolk.world/${w.name})`).join(', ')}.` : 'No world in `scenarios/` uses it yet.'} Add it to a world with \`"packages": ["${id}"]\`; how packages work: [Packages](/guide/reference/packages), [Package API](/guide/reference/api).
`
}
export default { paths: () => list().map(p => ({ params: { pkg: p.id }, content: page(p) })) }
