// place-eval.mjs: orders that name a place, read against three dungeons (place-lib.mjs), with no game.   Orders: [{ d: 'early|middle|late', text }]
//   node tools/qa/place-eval.mjs orders.json out.json --url=http://localhost:8080/v1 --model=x     a brain that acts: placePrompt, the check, one more go
//   node tools/qa/place-eval.mjs orders.json out.json --rules                                      the word rules alone, as with Gemma 4 E2B
// out: [{ d, text, plans: [cells], said, asked, ms, tries, notes }]; somebody else judges them on the map (tools/qa/place-draw.py)
import fs from 'node:fs';
import { dungeon } from './place-lib.mjs';
import { placeOrder } from '../../packages/keeper/keeper-place.js';
import { readLine } from '../../packages/keeper/keeper-ask.js';
import { planNear, nearIn } from '../../packages/keeper/keeper-plan.js';
import { describe, cellsOf } from '../../packages/keeper/keeper-place.js';
const arg = k => process.argv.find(x => x.startsWith('--' + k + '='))?.split('=').slice(1).join('='), [file, out] = process.argv.slice(2).filter(x => !x.startsWith('--')), list = JSON.parse(fs.readFileSync(file)), res = [];
const ask = async messages => { const r = await fetch(arg('url') + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: arg('model') || 'x', messages, temperature: +(arg('temp') || .1), max_tokens: 700, chat_template_kwargs: { enable_thinking: false } }) }); return (await r.json()).choices?.[0]?.message?.content || ''; };
for (const o of list) {
  const map = dungeon(o.d), t0 = Date.now(); let r;
  if (process.argv.includes('--rules')) { const L = readLine(o.text, { places: map.places }), O = L.orders.filter(x => x.intent && !x.intent.error && x.sure), plans = [], notes = []; for (const x of O) { const p = planNear(x.intent, map); if (p.error) notes.push(p.error); else { if (p.instead) notes.push('instead: ' + p.instead); plans.push(p); } } r = { plans, notes, ask: O.length ? notes[0] || '' : 'asks', tries: 0 }; }
  else r = await placeOrder({ text: o.text, map, kinds: Object.entries(map.labels).map(([id, label]) => ({ id, label, cost: map.cost[id] })), gold: 300, ask });
  const ref = nearIn(o.text, map.places), one = { ...o, plans: (r.plans || []).map(p => ({ kind: p.room?.kind || (p.trap ? 'trap' : p.cancel ? 'cancel' : 'dig'), cells: p.cancel ? p.cancel.flatMap(m => m.cells) : cellsOf(p), dig: p.dig })), said: (r.plans || []).map(p => describe(p, map, ref)), asked: r.ask || '', say: r.say || '', fits: r.fits, notes: r.notes || [], tries: r.tries, ms: Date.now() - t0 };
  res.push(one); console.log(`[${o.d}] ${o.text}\n    ${one.said.join(' + ') || 'ASKS: ' + one.asked}${one.notes.length ? '   {' + one.notes.join(' | ') + '}' : ''} ${one.ms} ms`);
}
fs.writeFileSync(out, JSON.stringify(res, null, 1)); const ms = res.map(r => r.ms).sort((a, b) => a - b); console.log(`${res.length} orders, ${res.filter(r => r.plans.length).length} with work, ${res.filter(r => r.tries > 1).length} sent back once, median ${ms[ms.length >> 1]} ms, slowest ${ms.at(-1)} ms`);
