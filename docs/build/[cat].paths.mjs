// Generated pages under /build/: "catalogue", the built-in skills, roles and jobs
// (skills/*/skill.json, roles/*/role.json, jobs/*/job.json), read when the site is built.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (dir, file) => fs.readdirSync(root + dir, { withFileTypes: true }).filter(d => d.isDirectory()).flatMap(d => {
  try { return [JSON.parse(fs.readFileSync(`${root}${dir}/${d.name}/${file}`, 'utf8'))] } catch { return [] }
}).sort((a, b) => String(a.id).localeCompare(String(b.id)))
const esc = t => String(t ?? '').replace(/\|/g, '\\|').replace(/[<>]/g, c => ({ '<': '&lt;', '>': '&gt;' }[c])).replace(/\s+/g, ' ').trim()
const code = a => a.map(x => '`' + x + '`').join(', ')

function stepWords(steps = []) {
  const out = []
  for (const s of steps) {
    const k = Object.keys(s).find(k => !['when', 'doing', 'n', 'keep', 'at', 'needs', 'gives', 'verb', 'time'].includes(k)); if (!k) continue
    const v = s[k], what = typeof v === 'string' ? v : Array.isArray(v) ? v.map(x => typeof x === 'string' ? x : x?.item || x?.name || Object.keys(x || {})[0] || '').join(', ') : typeof v === 'object' && v ? (v.item || v.gives || Object.keys(v)[0] || '') : ''
    const line = s.doing || (k + (what && what !== true ? ' ' + what : ''))
    if (!out.includes(line)) out.push(line)
  }
  return out.slice(0, 6).join('; ')
}

function catalogue() {
  const skills = read('skills', 'skill.json'), roles = read('roles', 'role.json'), jobs = read('jobs', 'job.json')
  return `# Built-in skills, roles and jobs

What comes with the game for any world to use, read from the \`skills/\`,
\`roles/\` and \`jobs/\` folders when this site is built. How to give them to a
character, and how to write your own: [Skills and roles](/guide/reference/skills-and-roles)
and [Living worlds](/guide/reference/living) (jobs). Packages add more
([Packages](/develop/packages/)).

## Skills

A skill gives a character new commands and the know-how to use them
(\`"skills": ["healing"]\` on a character).

| skill | what it does | commands |
|---|---|---|
${skills.map(s => `| \`${s.id}\` ${esc(s.name && s.name !== s.id ? s.name : '')} | ${esc(s.description)} | ${code(Object.keys(s.commands || {}))} |`).join('\n')}

## Roles

A role is a character's place in the world: what it does and says
(\`"role": "shopkeeper"\`).

| role | duty | commands |
|---|---|---|
${roles.map(r => `| \`${r.id}\` | ${esc(r.description || r.duty)} | ${code(r.commands || [])} |`).join('\n')}

## Jobs

A job is a working day in a living world: hours, a workplace, the steps of the
work, what it sells (\`"job": "baker"\`, or matched from the character's
description by the words in *matches*).

| job | matches | hours | the work | sells |
|---|---|---|---|---|
${jobs.map(j => `| \`${j.id}\` | ${esc(String(j.match || '').replace(/\\b|[()]/g, '').replace(/\|/g, ', '))} | ${j.hours ? j.hours.join('–') : ''} | ${esc(stepWords(j.steps))} | ${esc(Object.keys(j.prices || {}).join(', '))} |`).join('\n')}
`
}

export default { paths: () => [{ params: { cat: 'catalogue' }, content: catalogue() }] }
