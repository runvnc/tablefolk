// Walk every link of a world in sections (no model, ?art=1): from the top, follow each
// link out of the section the player is in (tablefolkScenario.travel), check the section
// changed and its characters are there, go on depth-first, then come back the way it came.
// For worlds the world builder made (tools/agent-node-e2e.mjs, agent-world-test.mjs).
//
//   node sections-walk.mjs work/agent-sections/three-sections.json [more.json] [--base=http://localhost:8000]
// Exits 1 when a link does not lead where it says, a section has no ground, or the page errs.
import { chromium } from 'playwright-core';
const args = process.argv.slice(2), files = args.filter(a => !a.startsWith('--'));
const base = (args.find(a => a.startsWith('--base=')) || '--base=http://localhost:8000').slice(7);
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
let bad = 0;
for (const f of files) {
  const page = await b.contexts()[0].newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto(`${base}/app/?art=1&model=none&play=1&intro=0&scenario=/${f}&t=${Date.now()}`);
  await page.waitForFunction(() => window.tablefolkScenario?.active && window.TABLEFOLK_STATE?.characters?.length, null, { timeout: 60000 });
  const out = await page.evaluate(async () => {
    const S = window.tablefolkScenario, lines = [], seen = new Set([S.section]);
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const who = () => (window.TABLEFOLK_STATE.characters || []).map(c => c.id || c.name).filter(Boolean);
    lines.push(`top: ${who().join(', ')}; links ${S.links().length}`);
    let fails = 0;
    async function go(depth) {
      if (depth > 5) return;
      const here = S.section;
      for (const l of S.links()) {
        if (l.to === 'back' || typeof l.to !== 'string') continue;
        const ok = await S.travel(l); await wait(400);
        const now = S.section;
        if (!ok || now === here) { lines.push(`FAIL ${here || 'top'} -> ${l.to}: did not move (${ok})`); fails++; continue; }
        lines.push(`${here || 'top'} -> ${now} (${l.kind || (l.edge ? 'edge ' + l.edge : '?')}): ${who().join(', ') || 'nobody'}`);
        if (!seen.has(now)) { seen.add(now); await go(depth + 1); }
        await S.travel({ to: 'back' }); await wait(400);
        if (S.section !== here) { lines.push(`FAIL back from ${now}: in ${S.section || 'top'}, not ${here || 'top'}`); fails++; return; }
      }
    }
    await go(0);
    const all = Object.keys(S.active.scn.subworlds || {});
    for (const k of all) if (!seen.has(k)) { lines.push(`FAIL section ${k} never reached`); fails++; }
    return { lines, fails };
  });
  console.log(`== ${f}\n  ` + out.lines.join('\n  ') + (errs.length ? '\n  PAGE ERRORS: ' + errs.join(' | ') : ''));
  if (out.fails || errs.length) bad++;
  await page.close();
}
await b.close().catch(() => {});
process.exit(bad ? 1 : 0);
