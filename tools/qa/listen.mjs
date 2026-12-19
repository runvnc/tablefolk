// listen.mjs: sound effects heard by Gemini Helium (OpenRouter), since nobody in the QA team has ears.
//   node tools/qa/listen.mjs <list.json> [--out=report.json]      list: [{ "file": "x.mp3", "meant": "a goblin's splash...", "loop": false }]
// Each clip is heard blind three times (what is this? faults?), then against what it is meant to be. Trust the blind
// answers where they agree: told what a sound is for, the listener is easily led (2026-12-19: both splashes were "breaking
// glass" blind and "exactly a splash" when told; pure silence was "a bell", then "a gate slamming"). So silence is
// measured (ffmpeg), never asked. --blind: the blind rounds only. Put a plant or two in the list (silence, a wrong file: "plant": true) to see whether the listener notices.
// It can tell what a sound is and gross faults; it is no judge of taste, mix, or where a sound sits in the game.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { arg, positional, review, spent } from './lib.mjs';
const listFile = positional()[0]; if (!listFile) { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 5).join('\n')); process.exit(1); }
const list = JSON.parse(fs.readFileSync(listFile, 'utf8')), base = path.dirname(path.resolve(listFile)), t0 = spent().total, out = [];
const S = (p, req = Object.keys(p)) => ({ type: 'object', properties: p, required: req, additionalProperties: false }), str = { type: 'string' }, int = { type: 'integer' };
const blind = S({ heard: str, source: str, faults: { type: 'array', items: str }, quality: int });
const fit = S({ fits: int, why: str, change: str });
for (const it of list) {
  const f = path.resolve(base, it.file), vol = spawnSync('ffmpeg', ['-hide_banner', '-i', f, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const mean = +(vol.match(/mean_volume: (\S+)/)?.[1] ?? NaN), peak = +(vol.match(/max_volume: (\S+)/)?.[1] ?? NaN), secs = +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString();
  const r = { file: it.file, meant: it.meant, plant: it.plant, secs: +secs.toFixed(2), mean, peak };
  if (!(peak > -45)) { r.error = 'silent'; out.push(r); console.log(`${it.plant ? 'PLANT ' : ''}${it.file}  SILENT (peak ${peak} dB)`); continue; }
  try {
    const once = async () => (await review({ tool: 'listen', schema: blind, maxTokens: 3000, files: [f], text: 'Listen to this short sound effect. heard: exactly what you hear, start to end. source: the one thing most likely making it. faults: anything wrong as a recording (clicks, a cut-off start or end, hiss, distortion, speech, music that should not be there, silence); empty if none. quality: 1 (unusable) to 5 (clean and convincing). If there is nothing to hear, say so.' })).out;
    r.votes = await Promise.all([once(), once(), once()]); r.blind = r.votes[0];
    if (!arg('blind')) r.fit = (await review({ tool: 'listen', schema: fit, maxTokens: 3000, files: [f], text: `This sound plays in a game for: ${it.meant}${it.loop ? ' It repeats without a break.' : ''}\nfits: 1 (wrong) to 5 (a player would know at once). Be strict: many are poor. why: from what you hear. change: what to change, or "nothing".` })).out;
  } catch (e) { r.error = e.message.slice(0, 200); }
  out.push(r);
  console.log(`${it.plant ? 'PLANT ' : ''}${it.file}  ${r.secs}s mean ${mean} dB peak ${peak}  quality ${r.blind?.quality}${r.fit ? ` fits ${r.fit.fits}` : ''}\n   heard: ${r.blind?.heard}\n   source: ${(r.votes || []).map(v => v.source).join(' | ')}${r.blind?.faults?.length ? '\n   faults: ' + r.blind.faults.join('; ') : ''}${r.fit ? `\n   why: ${r.fit.why}\n   change: ${r.fit.change}` : ''}${r.error ? '\n   ERROR ' + r.error : ''}`);
}
const o = String(arg('out', '')); if (o) fs.writeFileSync(o, JSON.stringify(out, null, 1));
console.log(`\n${out.length} sounds, $${(spent().total - t0).toFixed(3)}`);
