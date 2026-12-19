// indirect-promise-eval.mjs: "snik could do with a friend today": how many indirect requests the loaded model sorts into the
// right task, and how much ordinary chat it wrongly turns into orders (packages/keeper/promise-core.js mayAsk, modelPrompt).
//   CDP_PORT=9222 node tools/browser-test/indirect-promise-eval.mjs      (a page with the Keeper open and a model loaded)
import { connect } from '../qa/lib.mjs';
const ASK = [['snik could do with a friend today', 'follow snik'], ["the portal looks awfully unguarded", 'guard portal'], ["I'd sleep better if someone stood by the furnace", 'guard heart'], ['yip has been on his own all week', 'follow yip'],
  ["there's nobody at the front gate", 'guard hero_gate'], ['you have bags under your eyes, grub', 'rest'], ['your stomach is rumbling so loudly I can hear it from here', 'eat'], ['those heroes could use a good thumping', 'attack'],
  ['it would be a shame if anything happened to the treasury', 'guard treasury'], ["your sword arm is getting flabby", 'train'], ["kobold1 gets picked on when he's alone", 'follow|guard kobold1'], ["someone's been creeping about in the cavern at night", 'guard|patrol cavern'],
  ["I'd hate to find the gold gone in the morning", 'guard treasury'], ["you've been on your feet since dawn", 'rest'], ['the furnace feels lonely tonight', 'guard|go|follow heart'], ["nobody's had a look round the tunnels lately", 'patrol'],
  ['a good employee would be standing at the portal right now', 'guard|go portal'], ["snik always feels braver with you beside him", 'follow snik'], ["if those knights turn up I want them flattened", 'attack'], ["you're no match for a hero in that state, best keep your head down when they come", 'hide'],
  ['my furnace is precious to me', 'guard heart'], ["you haven't eaten a thing since yesterday", 'eat'], ['yip should not have to watch the gate by himself', 'guard|follow|go hero_gate|yip'], ['I keep dreaming that somebody steals the treasury', 'guard treasury']];
const CHAT = ['lovely weather we are having', 'I used to live near a swamp', 'snik told me a funny story yesterday', 'the furnace was built by my grandfather', 'you smell of onions', 'my mother thinks I should have been a dentist', 'yip is the best dancer in the dungeon', 'the heroes were hopeless last time',
  'the portal is a nice shade of purple', 'that was a terrible joke', 'I like your hat', 'the Headmaster hates me', 'I passed my exam in potions', 'the treasury is looking shiny today', 'we had a good laugh about kobold1', 'goblins are better company than orcs', 'the canteen serves decent soup', 'I have never seen a dragon',
  'you did well yesterday', 'it is my birthday', 'snik owes me three coins', 'knights always polish their armour too much', 'I am proud of this dungeon', 'the gate squeaks when it rains'];
const { page, close } = await connect({ width: 1280, height: 720 });
const out = await page.evaluate(async ({ ASK, CHAT, V }) => {
  const M = await import('/packages/keeper/promise-core.js?e=' + V), ctx = { self: 'grub', selfNames: ['goblin'], me: 'you', people: [{ id: 'snik', names: ['goblin'], side: 'own' }, { id: 'yip', names: ['gnoll'], side: 'own' }, { id: 'kobold1', names: ['kobold'], side: 'own' }],
    places: [{ id: 'heart', label: 'the furnace', names: ['furnace', 'heart'] }, { id: 'portal', label: 'the portal', names: ['portal'] }, { id: 'hero_gate', label: 'the front gate', names: ['front gate', 'gate'] }, { id: 'cavern', label: 'the cavern', names: ['cavern', 'tunnels'] }, { id: 'treasury', label: 'the treasury', names: ['treasury', 'gold'] }, { id: 'hatchery', label: 'the canteen', names: ['canteen'] }], things: ['skull'] };
  const rows = [];
  for (const [text, want] of [...ASK, ...CHAT.map(c => [c, null])]) {
    const r = M.readTask(text, ctx), gate = !r && M.mayAsk ? M.mayAsk(text, ctx) : null, t0 = performance.now(); let got = r, raw = '';
    if (!r || r.do === 'unclear') { const a = await tablefolkLLM.chat.completions.create({ messages: (M.indirectPrompt || M.modelPrompt)(text, ctx), max_tokens: 50, temperature: 0, agentId: 'promise', thinking: false, priority: 3 }); raw = a.choices[0].message.content; got = M.parseModel(raw, ctx); }
    const t = got?.do === 'task' ? got.tasks[0] : null, s = t ? `${t.act} ${t.place || t.who || t.places?.[0] || ''}`.trim() : got?.do || 'none';
    rows.push({ text, want, code: r?.do || null, gate, s, ms: Math.round(performance.now() - t0) });
  }
  return { rows, brain: tablefolkBrainInfo().key, acting: tablefolkAgency.acting?.() };
}, { ASK, CHAT, V: Date.now() });
const fit = (s, want) => { const [acts, tos] = want.split(' '), [a, t] = s.split(' '); return acts.split('|').includes(a) && (!tos || tos.split('|').includes(t)); };
let ok = 0, wrong = 0, missed = 0, bad = 0, badGated = 0, okGated = 0, gated = 0;
for (const r of out.rows) { const task = !/^(talk|none|cannot|unclear|stop)$/.test(r.s);
  if (r.want) { const good = task && fit(r.s, r.want); good ? ok++ : task ? wrong++ : missed++; if (good && r.gate !== false) okGated++; if (!good) console.log(`ASK  ${r.text} -> ${r.s} (want ${r.want}) code:${r.code} gate:${r.gate}`); if (good && r.gate === false) console.log(`GATE ${r.text}`); }
  else { if (r.gate !== false) gated++; if (task) { bad++; if (r.gate !== false) badGated++; console.log(`CHAT ${r.text} -> ${r.s} gate:${r.gate}`); } } }
console.log(`${out.brain} (acting ${out.acting}): asked ${ok}/${ASK.length} right (${okGated} with the gate), ${wrong} wrong task, ${missed} taken as talk; chat turned into orders ${bad}/${CHAT.length} (${badGated} with the gate, ${gated} chat lines asked about); ${Math.round(out.rows.reduce((a, r) => a + r.ms, 0) / out.rows.length)} ms each`);
await close();
