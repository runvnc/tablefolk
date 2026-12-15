// Orders to a kobold read by a strong model (OpenRouter, the player's own key): the whole map, where the kobold
// stands and faces, what was said before. Checks the squares marked, not the words.
//   CDP_PORT=9231 OPENROUTER_API_KEY=... node tools/browser-test/keeper-orders-ai-test.mjs [--model=<openrouter id>]
import { chromium } from 'playwright-core';
const arg = (k, d) => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const base = process.env.BASE || 'http://localhost:8000', key = process.env.OPENROUTER_API_KEY;
if (!key) { console.log('needs OPENROUTER_API_KEY'); process.exit(2); }
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9231));
const page = b.contexts()[0].pages()[0] || await b.contexts()[0].newPage();
const errors = []; page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
page.on('console', m => { if (/\[keeper\]/.test(m.text())) console.log('  console:', m.text().slice(0, 240)); });
let fails = 0; const ok = (name, cond, info = '') => { if (!cond) fails++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${info ? ' - ' + (typeof info === 'string' ? info : JSON.stringify(info)) : ''}`); };
const url = `${base}/app/?intro=0&t=${Date.now()}&scenario=/scenarios/keeper-lair.json`;
await page.addInitScript(() => { try { localStorage.setItem('tablefolkTtsEnabled', '0'); } catch {} });
await page.goto(url);
await page.waitForFunction(() => !!window.tfOwnModel, null, { timeout: 60000 });
await page.evaluate(([k, m]) => window.tfOwnModel.set({ provider: 'openrouter', apiKey: k, useForPlay: true, ...(m ? { model: m } : {}) }), [key, arg('model', '')]);
await page.goto(url);
await page.waitForFunction(() => window.tablefolk?.brainReady?.() && window.tablefolkKeeper && state.characters?.length >= 3, null, { timeout: 90000 });
const info = await page.evaluate(() => ({ brain: tablefolkBrainInfo?.()?.key, model: JSON.parse(localStorage.getItem('tablefolk_llm_endpoint') || '{}').model, level: tablefolkAgency?.level?.(state.characters.find(c => c.id === 'kobold3')) }));
console.log('brain', JSON.stringify(info));
const ev = (f, a) => page.evaluate(f, a);
// the first lesson teaches digging
await page.mouse.click(5, 450);
await page.waitForFunction(() => tablefolkKeeper.mentor.unlocked('dig'), null, { timeout: 150000 });
// a floor square with rock on one side (west if it can), kobold3 put there facing it
const spot = await ev(() => { const pm = tablefolkKeeper.planMap(), b = pm.bounds;
  for (let z = b.z0 + 2; z <= b.z1 - 2; z++) for (let x = b.x1 - 2; x >= b.x0 + 2; x--) { if (!pm.isFloor(x, z)) continue; for (const [dx, dz] of [[1, 0], [0, -1], [-1, 0], [0, 1]]) if (pm.isRock(x + dx, z + dz) && pm.isRock(x + 2 * dx, z + 2 * dz) && !pm.isEdge(x + dx, z + dz)) return { x, z, fx: dx, fz: dz }; }
  return null; });
ok('a floor square facing rock', !!spot, spot);
const hold = s => ev(s => { const g = state.characters.find(c => c.id === 'kobold3'); clearInterval(window.__hold); window.__hold = setInterval(() => { setCharacterLogicalPosition(g, new BABYLON.Vector3(s.x, 0, s.z)); g.dir = { x: s.fx, z: s.fz }; delete g.turnMove; }, 50); }, s);
const tell = async text => {
  const n0 = await ev(() => tablefolkDesignate.list().length);
  const said = await ev(async text => { const g = state.characters.find(c => c.id === 'kobold3'); let line = null; const f = e => { if (e.detail?.agentId === 'kobold3' || e.detail?.agent?.id === 'kobold3') line = e.detail.text; };
    addEventListener('tablefolk-say', f); const t0 = performance.now(); dispatchEvent(new CustomEvent('tablefolk-player-chat', { detail: { agentId: 'kobold3', text } }));
    for (let i = 0; i < 400 && !line; i++) { await new Promise(r => setTimeout(r, 100)); line ||= (g.lastSaid && g.lastSaidAt > t0 ? g.lastSaid : null); }
    removeEventListener('tablefolk-say', f); return { line, ms: Math.round(performance.now() - t0) }; }, text);
  await page.waitForTimeout(500);
  const made = await ev(n0 => tablefolkDesignate.list().slice(n0).map(d => ({ kind: d.kind, who: d.who, text: d.text, cells: d.cells.map(c => [c.x, c.z]) })), n0);
  console.log(`  "${text}" -> ${JSON.stringify(said)} ${JSON.stringify(made)}`);
  return { said, made };
};
if (spot) {
  await hold(spot); await page.waitForTimeout(300);
  const fx = spot.fx, fz = spot.fz, ahead = (c, i) => c[0] === spot.x + fx * i && c[1] === spot.z + fz * i;
  let r = await tell('dig into the wall in front of you');
  const d1 = r.made.find(d => d.kind === 'dig');
  ok('"in front of you": the square ahead of it, for it', !!d1 && d1.cells.some(c => ahead(c, 1)) && d1.cells.every(c => Math.abs(c[0] - spot.x) + Math.abs(c[1] - spot.z) <= 6), d1);
  // a turn the other way, and an order relative to that
  const back = { ...spot, fx: -fx, fz: -fz };
  r = await tell('now go the opposite way: dig a tunnel 4 squares long straight behind you');
  const d2 = r.made.find(d => d.kind === 'dig');
  ok('"behind you": squares on its other side', !d2 ? /rock|wall|where|no /i.test(r.said.line || '') : d2.cells.every(c => (c[0] - spot.x) * fx + (c[1] - spot.z) * fz < 0), { d2, said: r.said.line });
  r = await tell('dig out the gold nearest the heart');
  const d3 = r.made.find(d => d.kind === 'dig');
  const veins = await ev(() => { const pm = tablefolkKeeper.planMap(), b = pm.bounds, out = []; for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) if (pm.isVein(x, z) && pm.isRock(x, z)) out.push([x, z]); return out; });
  ok('"the gold nearest the heart": a vein among the squares', !!d3 && d3.cells.some(c => veins.some(v => v[0] === c[0] && v[1] === c[1])), d3);
  r = await tell('what do you think of the Headmaster?');
  ok('a question is talk, not digging', !r.made.length, r.said);
  await ev(() => clearInterval(window.__hold));
}
ok('no page errors', !errors.length, errors);
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exit(fails ? 1 : 0);
