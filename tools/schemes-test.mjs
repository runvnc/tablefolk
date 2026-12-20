// schemes-test.mjs: the general part of characters' own plans (app/schemes-core.js) and the called-off model call
// (app/modes-core.js cancel), with a small village and a made-up model. node tools/schemes-test.mjs
globalThis.window = globalThis;
await import('../app/schemes-core.js'); await import('../app/modes-core.js');
const C = TablefolkSchemes; let bad = 0, n = 0; const ok = (c, t) => { n++; if (!c) { bad++; console.log('FAIL', t); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const said = [], events = []; let level = 'strong', block = '', answers = [], asked = [], failPut = false;
const verbs = {
  take: { form: 'take', args: { thing: 'thing' }, needs: (s, m) => m.hold.has(s.thing) ? 'you have it already' : m.things.get(s.thing)?.n ? '' : 'there is none', after: (s, m) => m.hold.add(s.thing), offers: (id, sc) => sc.things.map(t => ({ act: 'take', thing: t.id })), label: s => 'take ' + s.thing, run: async () => ({ done: true, ms: 1 }) },
  put: { form: 'put', seen: true, args: { thing: 'thing', at: 'place' }, needs: (s, m) => m.hold.has(s.thing) ? '' : 'not held', after: (s, m) => m.hold.delete(s.thing), offers: () => [], label: s => `put ${s.thing} at ${s.at}`, run: async () => failPut ? { fail: 'the well is locked' } : { done: true, ms: 1 } },
  ask: { form: 'ask', seen: true, answers: true, args: { who: 'person' }, offers: () => [{ act: 'ask', who: 'odo' }], label: s => 'ask ' + s.who, run: async () => ({ done: true, ms: 1, answer: 'no' }) },
  show: { form: 'show', seen: true, args: { at: 'place?' }, offers: () => [{ act: 'show' }], label: () => 'dance', run: async () => ({ done: true, ms: 1 }) },
};
const scene = () => ({ you: 'Ada.', setting: 'A village.', happened: [{ text: 'Odo laughed.', by: 'world' }, { text: 'The player broke a promise.', by: 'player' }], at: 'inn', holds: [], people: [{ id: 'odo', name: 'Odo' }, { id: 'old_meg', name: 'Old Meg' }], places: [{ id: 'well', name: 'well' }, { id: 'lair1', name: 'lair1', names: ['dormitory'] }], things: [{ id: 'pie', name: 'pie', at: 'inn', n: 3 }, { id: 'key', name: 'lost property key', at: 'inn', n: 1 }] });
const make = () => C.create({ world: { level: () => level, quiet: () => block, who: () => [{ id: 'ada', weight: 1 }], scene, verbs, say: (id, t) => said.push(t), event: w => events.push(w) }, ask: async m => { asked.push(m); const a = answers.shift(); if (a instanceof Error) throw a; return a; }, first: 0, every: [1, 2] });
ok(C.one('the pies', scene().things)?.id === 'pie', 'plural and article'); ok(C.one('Dormitory', scene().places)?.id === 'lair1', 'another name'); ok(C.one('Meg', scene().people)?.id === 'old_meg', 'part of a name'); ok(!C.one('dragon', scene().people), 'nobody');
ok(C.parse('```json\n{"a":1,}\n```')?.a === 1, 'fences and comma'); ok(C.parse('{"want":"x","steps":[{"act":"take"},{"act":"pu')?.steps.length === 1, 'cut off');
{ const r = C.check([{ act: 'put', thing: 'pie', at: 'the well' }, { act: 'fly' }, { act: 'put', thing: 'pie', at: 'moon' }, { act: 'show', if: 'no' }], scene(), verbs);
  ok(r.steps.map(s => s.act).join() === 'take,put,show', 'takes it first: ' + r.steps.map(s => s.act)); ok(r.bad.length === 2, 'two refused'); ok(!r.steps[2].if, 'an if with nothing asked'); }
{ const r = C.check([{ act: 'ask', who: 'Odo' }, { act: 'if', yes: [{ act: 'show' }], no: [{ act: 'put', thing: 'key', at: 'well' }] }], scene(), verbs); ok(r.steps.map(s => s.act + (s.if || '')).join() === 'ask,showyes,takeno,putno', 'an if block: ' + r.steps.map(s => s.act + (s.if || ''))); }
const plan = (steps, x = {}) => JSON.stringify({ because: 2, want: 'to teach them', steps, end: 'There.', ...x });
{ const S = make(); answers = [plan([{ act: 'take', thing: 'pie' }, { act: 'ask', who: 'Odo' }, { act: 'show', if: 'yes' }, { act: 'put', thing: 'pie', at: 'well', say: 'Ha.' }])]; S.tick(); await sleep(5);
  const p = S.of('ada'); ok(p && p.by === 'player' && S.stats.firstTry === 1, 'a plan, from the player\'s deed'); for (let i = 0; i < 6; i++) await S.turn('ada'); await sleep(20);
  ok(p.state === 'finished' && p.did.length === 3, 'done, the "if yes" left out: ' + p.did); ok(said.includes('Ha.') && said.includes('There.'), 'said'); }
{ const S = make(); answers = ['I would like pies', plan([{ act: 'take', thing: 'pie' }, { act: 'show' }])]; await S.make('ada'); ok(S.stats.unreadable === 1 && S.stats.secondTry === 1, 'second try'); ok(/not one JSON/.test(asked.at(-1).at(-1).content), 'told why'); S.stop(S.of('ada')); ok(!S.of('ada'), 'stopped'); }
{ const S = make(); failPut = true; answers = [plan([{ act: 'take', thing: 'pie' }, { act: 'put', thing: 'pie', at: 'well' }]), plan([{ act: 'show' }])]; await S.make('ada'); const p = S.of('ada'); await S.turn('ada'); await S.turn('ada'); await sleep(5); ok(p.revised && p.steps.length === 2 && p.steps[1].act === 'show', 'changed its mind'); await S.turn('ada'); await sleep(20); ok(p.state === 'finished', 'and did that'); failPut = false; }
{ const S = make(); answers = [new Error('called off')]; ok(await S.make('ada') === null && S.stats.calledOff === 1, 'called off'); }
{ const S = make(); level = 'middle'; answers = [JSON.stringify({ because: 1, want: 'to eat', steps: [{ n: 1, say: 'Mine' }, { n: 4 }], end: 'Yum' })]; const p = await S.make('ada'); ok(p?.steps.map(s => s.act).join() === 'take,show' && p.by === 'world', 'the middle form: ' + p?.steps.map(s => s.act)); }
for (const l of ['small', 'none', null]) { level = l; const S = make(), k = asked.length; S.tick(); await sleep(3); ok(asked.length === k, 'nothing for ' + l); } level = 'strong';
{ block = 'the boss is talking'; const S = make(), k = asked.length; S.tick(); await sleep(3); ok(asked.length === k, 'not while talking'); block = ''; }
{ const M = tablefolkModesCore.createModelCalls({ graceMs: 30, decide: a => new Promise((res, rej) => { const t = setTimeout(() => res('ok'), 200); a.signal?.addEventListener('abort', () => { clearTimeout(t); rej(new Error('cancelled')); }); }) });
  const a = M.decide({ kind: 'scheme', agentId: 'scheme' }).catch(e => e.message); const b = M.decide({ kind: 'talk', priority: 3, agentId: 'x' }), c = M.decide({ kind: 'scheme', agentId: 'scheme' }).catch(e => e.message); await sleep(10); const t0 = Date.now(); ok(M.cancel('scheme') === 2, 'two called off'); ok(await a === 'called off' && await c === 'called off', 'told'); ok(await b === 'ok' && Date.now() - t0 < 300, 'the talk runs at once'); ok(!M.open.length, 'nothing left open'); }
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0);
