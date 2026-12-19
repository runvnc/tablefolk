// calibrate.mjs: how good is the reviewer? Films planted bugs (plants.mjs) on the box and the same clips clean,
// then has them reviewed blind and in mixed order.   node tools/qa/calibrate.mjs keeper-lair [--only=sunk-body] [--film=0]
// "matched" only means a finding's words fit the plant: read the findings and the strips before believing the score.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { HERE, arg, positional, spent } from './lib.mjs';
import { PLANTS } from './plants.mjs';
import { watch } from './watch.mjs';
const world = positional()[0] || 'keeper-lair', names = arg('only', '') ? String(arg('only')).split(',') : Object.keys(PLANTS);
const film = (run, clips, plant) => { const r = spawnSync(path.join(HERE, 'qa.sh'), ['tour.mjs', world, '--run=' + run, '--only=' + clips, ...(plant ? ['--plant=' + plant] : [])], { encoding: 'utf8', timeout: 180000 }); console.log(run, (r.stdout || '').split('\n').filter(l => /planted|filmed|FAILED/.test(l)).join(' | ') || r.stderr.slice(-300)); };
if (arg('film') !== '0') { film('cal-clean', [...new Set(names.map(n => PLANTS[n].clip))].join(',')); for (const n of names) film('cal-' + n, PLANTS[n].clip, n); }
const man = run => { const d = path.join(HERE, 'work', run); try { return JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'))).clips.filter(c => !c.error).map(c => ({ run, dir: d, clip: c })); } catch { return []; } };
const jobs = [...man('cal-clean'), ...names.flatMap(n => man('cal-' + n).map(j => ({ ...j, plant: n })))].sort(() => Math.random() - .5), out = [];
await Promise.all([0, 1, 2].map(async () => { for (let j; (j = jobs.shift());) try { const r = await watch(j.dir, j.clip); out.push({ plant: j.plant || null, clip: j.clip.name, findings: r.findings, matched: j.plant ? r.findings.some(f => PLANTS[j.plant].re.test(f.what + ' ' + f.where)) : null }); } catch (e) { out.push({ plant: j.plant || null, clip: j.clip.name, error: e.message }); } }));
fs.writeFileSync(path.join(HERE, 'work/calibration.json'), JSON.stringify(out, null, 1));
for (const o of out.sort((a, b) => !a.plant - !b.plant)) { console.log(`\n${o.plant ? 'PLANTED ' + o.plant : 'CLEAN'} (${o.clip}) ${o.error || (o.plant ? o.matched ? 'matched' : 'MISSED' : o.findings.length + ' findings')}`); for (const f of o.findings || []) console.log(`  [${f.severity} ${f.sure}] t=${f.t} ${f.where}: ${f.what}`); }
console.log(`\nspent so far: $${spent().total.toFixed(3)}`);
