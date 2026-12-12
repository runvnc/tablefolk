// The worlds in scenarios/, for the world builder's "Edit a world" list
// (GET /api/worlds): the Bun server reads the folder on each request
// (server.js); the Worker gets the list baked in at build (cloud/build.mjs
// -> cloud/data.js "worlds", cloud/worker.js).
//
//   listWorlds(dir) -> [{ file, title, subtitle?, packages?, showcase?, test? }]
//     showcase: its place in scenarios/showcase.json (the "Worlds to try",
//     package games first); test: a test or demo world (door-test, skills-demo)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function listWorlds(dir) {
  let show = [];
  try { show = JSON.parse(readFileSync(join(dir, 'showcase.json'), 'utf8')).map(w => w.file); } catch {}
  const out = [];
  for (const file of readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'showcase.json').sort()) {
    let s; try { s = JSON.parse(readFileSync(join(dir, file), 'utf8')); } catch { continue; }
    if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
    const i = show.indexOf(file);
    out.push({
      file, title: String(s.title || file.replace(/\.json$/, '')),
      ...(s.subtitle ? { subtitle: String(s.subtitle).slice(0, 140) } : {}),
      ...(Array.isArray(s.packages) && s.packages.length ? { packages: s.packages.map(String) } : {}),
      ...(i >= 0 ? { showcase: i } : {}),
      ...(/(^|-)(test|eval|demo|probe)(-|\.)/.test(file) ? { test: true } : {}),
    });
  }
  return out;
}
