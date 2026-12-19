// sculta.mjs: make a prop from Sculta code, with no browser and no graphics card (the world builder's 3D Prop Studio
// uses the same module, libs/sculta). About 0.1 s a model.
//   node tools/sculta.mjs prop.sculta [out.glb] [--strict]   writes out.glb and out.png (four views) beside it, prints each part,
//                                                 the lint and the size
//   node tools/sculta.mjs --help-lang             the language, from the module itself
// The language is Z up, in metres; the GLB comes out Y up. Keep the .sculta beside the GLB (the studio does too).
import fs from 'node:fs';
import { loadSculta } from '../libs/sculta/edge.mjs';
const a = process.argv.slice(2), files = a.filter(x => !x.startsWith('--'));
const engine = await loadSculta(fs.readFileSync(new URL('../libs/sculta/sculta.wasm', import.meta.url)));
if (a.includes('--help-lang')) {
  const ses = engine.createSession(), seen = o => [...new Set([...Object.keys(o), ...Object.getOwnPropertyNames(Object.getPrototypeOf(o))])];
  console.log('engine:', seen(engine).join(' '), '\nsession:', seen(ses).join(' ')); try { console.log(engine.spec?.() ?? engine.guide?.() ?? engine.help?.() ?? ''); } catch (e) { console.log(e.message); }
  process.exit(0);
}
if (!files[0]) { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 7).join('\n')); process.exit(1); }
const out = (files[1] || files[0].replace(/\.\w+$/, '') + '.glb'), ses = engine.createSession();
let obs; try { obs = ses.eval(fs.readFileSync(files[0], 'utf8'), { strict: a.includes('--strict') }); } catch (e) { console.log('ERROR', e.message); process.exit(1); }
console.log(obs.text || obs.error || JSON.stringify(obs).slice(0, 2000));
if (obs.ok === false || obs.error) process.exit(1);
const lint = ses.lint(); if (lint) console.log('lint:', typeof lint === 'string' ? lint : lint.text || JSON.stringify(lint).slice(0, 1500));
fs.writeFileSync(out, ses.exportSceneBytes('glb')); fs.writeFileSync(out.replace(/\.glb$/, '.png'), ses.exportScenePngBytes(1024, 'quad'));
console.log(`${out}: ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
