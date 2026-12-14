// The Tablefolk documentation site (VitePress). The pages are the skills'
// own chapter files, written into the site by generate.mjs at build (and dev)
// time from their *.paths.mjs modules, so the repository keeps one copy.
//
//   /guide/            plugins/tablefolk-scenario/skills/tablefolk-scenario/SKILL.md
//   /guide/reference/x                                       .../reference/x.md
//   /dev/              .claude/skills/tablefolk-dev/SKILL.md
//   /dev/reference/x                                         .../reference/x.md
//   /changelog         CHANGELOG.md
//   /play/, /build/, /agents/, /develop/   pages of the site's own (docs/), for players,
//                      world makers, agent users and developers; /play/worlds and
//                      /build/catalogue are made from scenarios/, skills/, roles/ and jobs/;
//                      /develop/libs/<name> and /develop/packages/<id> from their READMEs
//                      and manifests
//
// Published at tablefolk.world/docs/ (base /docs/; cloud/build.mjs builds it).
//
// Sidebar order follows each SKILL.md's chapter table; a new chapter file
// shows up on its own (at the end until the table lists it).
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitepress'
import { generate } from './generate.mjs'

// the pages made from the repository, written as files first (generate.mjs: the search reads files)
await generate()

const root = fileURLToPath(new URL('../../', import.meta.url))
const SCENARIO = root + 'plugins/tablefolk-scenario/skills/tablefolk-scenario/'
const DEV = root + '.claude/skills/tablefolk-dev/'
const dirs = (path, file) => fs.readdirSync(root + path, { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(`${root}${path}/${d.name}/${file}`)).map(d => d.name).sort()
const pkgName = id => { try { return JSON.parse(fs.readFileSync(`${root}packages/${id}/tablefolk.json`, 'utf8')).name || id } catch { return id } }

function chapters(skillDir, base) {
  const index = fs.readFileSync(skillDir + 'SKILL.md', 'utf8')
  const all = fs.readdirSync(skillDir + 'reference').filter(f => f.endsWith('.md')).map(f => f.slice(0, -3))
  const order = [...index.matchAll(/\(reference\/([\w-]+)\.md\)/g)].map(m => m[1]).filter(n => all.includes(n))
  return [...new Set([...order, ...all])].map(n => {
    const head = fs.readFileSync(`${skillDir}reference/${n}.md`, 'utf8').match(/^#\s+(.+)$/m)
    return { text: (head ? head[1] : n).replace(/`/g, ''), link: `${base}reference/${n}` }
  })
}

export default defineConfig({
  title: 'Tablefolk',
  description: 'Little 3D worlds whose characters are small language models running in your browser.',
  base: '/docs/',
  cleanUrls: true,
  // internal planning notes stay in the repository
  srcExclude: ['README.md', 'LAUNCH-PLAN.md', 'REQUESTS.md', 'KEEPER-PLAN.md'],
  // chapters also link to repository files by name; they are not pages
  ignoreDeadLinks: true,
  markdown: {
    // {{var}} in inline code is workflow template syntax, not Vue
    config(md) {
      // the chapters are written for agents too: a tag in prose (<think>, <tool_call>) is text, not HTML
      md.set({ html: false })
      // libs/README.md links its libraries as folders ("brain/"): on the site they are pages
      const linkOpen = md.renderer.rules.link_open || ((t, i, o, e, self) => self.renderToken(t, i, o))
      md.renderer.rules.link_open = (tokens, i, opts, env, self) => {
        const a = tokens[i], href = a.attrGet('href') || ''
        if (/^develop\/libs\//.test(env.relativePath || '') && /^[a-z][\w-]*\/$/.test(href)) a.attrSet('href', href.slice(0, -1))
        return linkOpen(tokens, i, opts, env, self)
      }
      const inline = md.renderer.rules.code_inline
      md.renderer.rules.code_inline = (...args) => inline(...args).replace('<code', '<code v-pre')
    },
  },
  themeConfig: {
    nav: [
      { text: 'Play', link: '/play/', activeMatch: '^/play/' },
      { text: 'Make worlds', link: '/build/', activeMatch: '^/build/' },
      { text: 'Scenario guide', link: '/guide/', activeMatch: '^/guide/' },
      { text: 'Agent skills', link: '/agents/', activeMatch: '^/agents/' },
      { text: 'Developers', activeMatch: '^/(develop|dev)/', items: [
        { text: 'Start here', link: '/develop/' },
        { text: 'Maintainer manual', link: '/dev/' },
        { text: 'Libraries', link: '/develop/libs/' },
        { text: 'Packages', link: '/develop/packages/' },
        { text: 'Test tools', link: '/develop/test-tools' },
      ] },
      { text: 'Changelog', link: '/changelog' },
      { text: 'tablefolk.world', link: 'https://tablefolk.world/' },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/runvnc/tablefolk' }],
    sidebar: {
      '/play/': [{ text: 'Play', items: [
        { text: 'Start playing', link: '/play/' },
        { text: 'How a world plays', link: '/play/gameplay' },
        { text: 'All the worlds', link: '/play/worlds' },
        { text: 'Controls, brains, voices, graphics', link: '/guide/reference/playing' },
        { text: 'The God game', link: '/guide/reference/god' },
        { text: 'The Keeper game', link: '/guide/reference/keeper' },
        { text: 'Homestead', link: '/guide/reference/homestead' },
      ] }],
      '/build/': [{ text: 'Make worlds', items: [
        { text: 'Making worlds', link: '/build/' },
        { text: 'The world builder and map editor', link: '/guide/reference/world-builder' },
        { text: 'Built-in skills, roles and jobs', link: '/build/catalogue' },
        { text: 'Scenario guide', link: '/guide/' },
        { text: 'Sharing and testing', link: '/guide/reference/links-and-testing' },
        { text: 'Packages', link: '/guide/reference/packages' },
      ] }],
      '/agents/': [{ text: 'Agent skills', items: [
        { text: 'Agent skills', link: '/agents/' },
        { text: 'The scenario skill', link: '/guide/' },
        { text: 'The developer skill', link: '/dev/' },
      ] }],
      '/guide/': [{ text: 'Scenario guide', items: [{ text: 'Overview', link: '/guide/' }, ...chapters(SCENARIO, '/guide/')] }],
      '/dev/': [{ text: 'Maintainer manual', items: [{ text: 'Overview', link: '/dev/' }, ...chapters(DEV, '/dev/'), { text: 'Character AI: the field and the roadmap', link: '/CHARACTER-AI' }] }],
      '/develop/': [
        { text: 'Developers', items: [
          { text: 'Start here', link: '/develop/' },
          { text: 'Maintainer manual', link: '/dev/' },
          { text: 'Test tools', link: '/develop/test-tools' },
        ] },
        { text: 'Libraries', collapsed: false, items: [{ text: 'Overview', link: '/develop/libs/' }, ...dirs('libs', 'README.md').map(n => ({ text: '@tablefolk/' + n, link: '/develop/libs/' + n }))] },
        { text: 'Packages', collapsed: false, items: [{ text: 'Overview', link: '/develop/packages/' }, ...dirs('packages', 'tablefolk.json').map(n => ({ text: pkgName(n), link: '/develop/packages/' + n }))] },
      ],
    },
    footer: { message: 'Tablefolk: little worlds that live on their own.', copyright: 'Open source on GitHub' },
    outline: [2, 3],
    search: { provider: 'local' },
  },
})
