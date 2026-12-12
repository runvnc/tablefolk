// One page per library (libs/<name>/README.md); the overview is ./index.md (libs/README.md).
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const dir = fileURLToPath(new URL('../../../libs/', import.meta.url))
export default {
  paths: () => fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(`${dir}${d.name}/README.md`)).map(d => ({
    params: { lib: d.name },
    content: fs.readFileSync(`${dir}${d.name}/README.md`, 'utf8') + `\n\n---\n\nSource: \`libs/${d.name}/\` ([on GitHub](https://github.com/runvnc/tablefolk/tree/main/libs/${d.name})).\n`,
  })),
}
