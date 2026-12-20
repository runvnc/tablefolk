// words-test.mjs: what the reader in dragon-mind.js, with no model at all, makes of 1,330 ways of asking (tools/qa/dragon-words.json).
//   node packages/dragon-midnight/words-test.mjs [--misses]     "unseen": first score 397 of 450, and 429 with Gemma 4 E2B (2026-12-19); six misses seen afterwards were put right
import { read, planOf } from './dragon-mind.js';
import { readFileSync } from 'node:fs';
const all = JSON.parse(readFileSync(new URL('../../tools/qa/dragon-words.json', import.meta.url))), show = process.argv.includes('--misses');
const has = (r, p, j, w) => r.asks.some(a => (!p || a.plan === p) && (!j || a.job === j) && (w === undefined || (a.who || null) === w));
const OK = { hatch_pike: r => planOf(r) === 'hatch', forge_hodge: r => has(r, 'hatch', 'forge') || planOf(r) === 'hatch', bellows_rusk: r => has(r, 'hatch', 'bellows'), coal_rusk: r => has(r, 'hatch', 'coal'), sit_midge: r => has(r, null, 'sit'), touch_hodge: r => r.topic === 'touch', supper: r => planOf(r) === 'hatch', hands_hodge: r => r.topic === 'hands' || has(r, null, 'hands'), company_rusk: r => r.topic === 'company', remember_hodge: r => r.topic === 'remember', whynot_rusk: r => r.topic === 'whynot' || r.topic === 'goose', send_pike: r => has(r, 'hatch', 'bellows', 'rusk'), water_pike: r => planOf(r) === 'water', keep_pike: r => planOf(r) === 'keep', chat: r => !r.asks.length && !r.stop && !['touch','company','remember'].includes(r.topic) };
let bad = 0;
for (const [set, least] of [['learnt', .88], ['unseen', .85]]) {
  let n = 0, ok = 0; for (const k in all[set]) { const id = k === 'chat' ? 'rusk' : k === 'supper' ? null : k.split('_')[1]; for (const t of all[set][k]) { n++; if (OK[k](read(t, { id }))) ok++; else if (show && set === 'learnt') console.log(`  ${k}: ${t}`); } }
  console.log(`${set}: ${ok} of ${n}`); if (ok / n < least) bad++;
}
if (bad) { console.error('words: worse than it was'); process.exit(1); }
