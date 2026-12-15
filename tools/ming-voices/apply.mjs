// Writes each voice's Ming clone data (prep.py's ming-voices.json) into a world's "voices" as "ming".
//   node tools/ming-voices/apply.mjs <ming-voices.json> scenarios/keeper-lair.json
import fs from 'node:fs';
const [data, file] = process.argv.slice(2);
const made = JSON.parse(fs.readFileSync(data, 'utf8')), world = JSON.parse(fs.readFileSync(file, 'utf8'));
for (const v of world.voices || []) {
  const m = made[v.id]; if (!m) continue;
  if (m.text !== v.text) { console.error(`${v.id}: the transcript differs from the world's; skipped`); continue; }
  v.ming = { text: m.text, frames: m.frames, latents: m.latents, speaker: m.speaker };
  console.log(`${v.id}: ${m.frames} frames, ${Math.round(JSON.stringify(v.ming).length / 1024)} KB`);
}
fs.writeFileSync(file, JSON.stringify(world, null, 1) + '\n');
