// watch.mjs: the visual reviewer. Gemini Helium watches a tour's clips with NO hints about what may be wrong.
//   node tools/qa/watch.mjs --run=k1 [--only=walls-1,idle] [--again]
// Writes work/<run>/findings.json and a strip of frames for every finding (evidence/*.png). A finding is only a
// claim: someone must look at its strip and mark it real or not before it counts.
import fs from 'node:fs';
import path from 'node:path';
import { HERE, arg, forReviewer, review, spent, strip } from './lib.mjs';
const run = arg('run', 'run'), DIR = path.join(HERE, 'work', run), only = arg('only', '') ? String(arg('only')).split(',') : null;
// how much each kind is slowed (the model sees about a frame a second)
const SLOW = { ui: 2, behaviour: 1.5, world: 3, surfaces: 6, character: 3, movement: 4 };
export const SYSTEM = `You are a demanding quality reviewer for a 3D video game, watching footage before players see it. Report everything that looks, moves or reads wrong: anything a player would notice, be confused by, or find ugly, broken or unfinished. Judge for yourself what matters; nobody has told you what to look for and the clip may be perfectly fine. Say what you actually see and where. Do not guess at causes you cannot see. Do not report deliberate style, the review camera's own path, or the yellow time in the corner. If nothing is wrong, return an empty list: an invented problem costs as much as a missed one.`;
const SCHEMA = { type: 'object', additionalProperties: false, required: ['seen', 'findings'], properties: {
  seen: { type: 'string', description: 'What happens in the clip, in two or three sentences' },
  findings: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['t', 'where', 'what', 'severity', 'sure'], properties: {
    t: { type: 'number', description: 'The yellow t= value when it is clearest' }, where: { type: 'string', description: 'Where on the screen, and on what' }, what: { type: 'string' },
    severity: { type: 'string', enum: ['broken', 'ugly', 'minor'] }, sure: { type: 'number', description: '0 to 1' } } } } } };
export async function watch(dir, clip) {
  const src = path.join(dir, clip.file), out = path.join(dir, clip.name + '.review.mp4'), slow = SLOW[clip.kind] || 2;
  forReviewer(src, out, { slow, width: 960 });
  const { out: r, cost } = await review({ system: SYSTEM, text: `${clip.about}\nThe footage is slowed ${slow} times. The yellow t= is the real time in seconds (clip length ${clip.secs} s).`, files: [out], schema: SCHEMA, tool: 'watch' });
  fs.rmSync(out, { force: true });
  return { ...r, cost };
}
if (process.argv[1].endsWith('watch.mjs')) {
  const man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'))), EV = path.join(DIR, 'evidence'); fs.mkdirSync(EV, { recursive: true });
  const F = path.join(DIR, 'findings.json'), all = fs.existsSync(F) && !arg('again') ? JSON.parse(fs.readFileSync(F)) : {};
  const todo = man.clips.filter(c => !c.error && !all[c.name] && (!only || only.includes(c.name)));
  await Promise.all([0, 1, 2].map(async () => { for (let c; (c = todo.shift());) {
    try { const r = all[c.name] = await watch(DIR, c);
      for (const [i, f] of r.findings.entries()) { f.evidence = `evidence/${c.name}-${i + 1}.png`; strip(path.join(DIR, c.file), path.join(DIR, f.evidence), Math.min(f.t, c.secs), { span: c.kind === 'surfaces' ? .4 : 1.2, n: 6, cols: 3, width: 640 }); }
      fs.writeFileSync(F, JSON.stringify(all, null, 1));
      console.log(`\n${c.name}: ${r.seen}`); for (const f of r.findings) console.log(`  [${f.severity} ${f.sure}] t=${f.t} ${f.where}: ${f.what}`);
    } catch (e) { console.log(c.name, 'FAILED', e.message); process.exitCode = 1; } } }));
  console.log(`\nspent so far: $${spent().total.toFixed(3)}`);
}
