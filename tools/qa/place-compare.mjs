// place-compare.mjs: two readings of the same orders (place-eval.mjs outputs), square by square. A first look, not a judge: the second is no truth.
//   node tools/qa/place-compare.mjs mine.json reference.json [--show]
import fs from 'node:fs';
const [a, b] = process.argv.slice(2).filter(x => !x.startsWith('--')).map(f => JSON.parse(fs.readFileSync(f))), show = process.argv.includes('--show'), n = { same: 0, near: 0, apart: 0, 'only one works': 0, 'both ask': 0 }, apart = []; let sure = 0;
const set = o => new Set(o.plans.flatMap(p => p.cells.map(c => c.x + ',' + c.z)));
for (const [i, o] of a.entries()) {
  const r = b[i]; if (r.text !== o.text) throw new Error('not the same orders'); const A = set(o), B = set(r), both = [...A].filter(k => B.has(k)).length, iou = both / Math.max(1, A.size + B.size - both);
  const k = !A.size && !B.size ? 'both ask' : !A.size || !B.size ? 'only one works' : iou >= .6 ? 'same' : iou >= .25 ? 'near' : 'apart'; n[k]++; if (k === 'apart' && o.fits) sure++; if (/apart|only/.test(k)) apart.push(`${k}${o.fits ? ' and SURE of it' : ''}: [${o.d}] ${o.text}\n     ${o.said.join(' + ') || 'asks: ' + o.asked}\n     ${r.said.join(' + ') || 'asks: ' + r.asked}`);
}
if (show) console.log(apart.join('\n')); console.log(JSON.stringify(n), `apart and not waiting for a yes: ${sure}`);
