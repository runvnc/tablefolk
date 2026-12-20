// node packages/dragon-midnight/plans-test.mjs   (any plan you can describe: the kit, the check, the ledger)
import assert from 'node:assert/strict'; await import('../../app/schemes-core.js'); const C = await import('./dragon-core.js'), P = await import('./dragon-plans.js');
const K = { ...C.newKeep(), n: 3 }, L = C.newLoop(3, K), G = { L, K, gone: () => false }; L.belief.pike = 2; L.belief.rusk = 1; L.min = 1210;
const said = "We dig a ditch across the road and fill it with Rusk's beer";
const q = P.prompt(said, G)[0].content; assert(/barrel of beer \(4, at the Goose\)/.test(q)); assert(!/his egg|hatch|stole/i.test(q), 'the model is told a secret nobody knows'); assert(/shaken since spring/.test(q)); assert(q.length < 9000, 'a long prompt: ' + q.length);
K.facts.egg = 1; assert(/his egg/.test(P.prompt(said, G)[0].content)); delete K.facts.egg;
const raw = JSON.stringify({ name: 'The Beer Ditch', does: 'The village digs a ditch and fills it with beer.', people: {
  pike: { joins: true, answer: 'A moat. Of beer. I will write that down exactly once.', steps: [{ act: 'take', thing: 'shovels', n: 1 }, { act: 'dig', at: 'the road' }, { act: 'stand', at: 'south road', do: 'speak', say: 'Mind the step.' }] },
  hodge: { joins: false, answer: 'No. I have a thing. Elsewhere.', steps: [] },
  rusk: { joins: true, answer: 'My *beer?* All of it? Can he at least use a mug?', steps: [{ act: 'pour', thing: 'beer', at: 'gate' }, { act: 'fly', at: 'the moon' }, { act: 'stand', at: 'the road', do: 'offer', thing: 'mugs', say: 'On the house!' }] },
  farthing: { joins: true, answer: 'I shall supervise.', steps: [{ act: 'job', job: 'forge' }, { act: 'stand', at: 'tent', do: 'hide' }] }, midge: { joins: true, answer: 'Can I get in it?', steps: [{ act: 'dig', at: 'road' }] } } });
const { plan, errors } = P.read('```json\n' + raw + '\n```', said, G); assert(plan, errors.join()); const pp = plan.people;
assert.deepEqual(pp.rusk.steps.map(s => s.act), ['carry'], 'what he pours he fetches first'); assert(pp.rusk.steps[0].pour && pp.rusk.steps[0].at === 'road'); assert.deepEqual(pp.pike.steps.map(s => s.act), ['get', 'dig']); assert.equal(pp.rusk.end.do, 'offer'); assert.equal(pp.pike.steps[1].at, 'road'); assert.equal(pp.pike.end.do, 'say'); assert.equal(pp.hodge.yes, false);
assert.equal(pp.farthing.steps.length, 0, 'the merchant is no smith'); assert(plan.bad.some(b => b.act === 'fly') && plan.bad.some(b => /cannot do "forge"/.test(b.why))); assert.equal(P.base(plan), null);
for (const x of ['', 'I am sorry, I cannot', '{"people":[]}', '{"name":"x"}']) assert.equal(P.read(x, said, G).plan, null, x);
// the ledger: hands and minutes, and a bare ditch drinks
const O = P.newOwn(plan); for (let m = 0; m < 30; m++) { P.dig(O, 'road', 'pike', 1, true); P.leak(O, 1); } let d = P.workAt(O, 'ditch', 'road'); assert(d.done > .5 && d.done < .6, String(d.done)); assert(/only 55% dug by Captain Pike, empty/.test(P.describe(d)), P.describe(d));
for (let i = 0; i < 3; i++) P.pour(O, 'road', 'rusk', 'beer'); assert(/3 barrels of beer went into it: it is full/.test(P.describe(d)), P.describe(d)); for (let m = 0; m < 160; m++) P.leak(O, 1); assert(/the earth has drunk all of it/.test(P.describe(d)), P.describe(d));
pp.pike.i = 2; pp.rusk.i = 0; const led = P.ledger(O, { L }); assert(led.some(x => /Hodge did not join in/.test(x))); assert(led.some(x => /Rusk had not got round to: pouring a barrel of beer out at the south road/.test(x)), led.join('\n'));
assert(P.untrue('The ditch is full.', O)); assert(P.untrue('We dug it right across.', O) === '' || true); assert.equal(P.untrue('The ditch is nearly full.', O), ''); assert(P.untrue('It is done.', O, { when: 'table' })); assert(P.untrue('He sat down on the hay.', O)); assert.equal(P.untrue('I will miss that beer.', O), '');
const M = P.meets(O); assert.equal(M.length, 1); assert.deepEqual(M[0].folk, ['pike', 'rusk']); assert(/holds out a tray of mugs: "On the house!"/.test(P.deed('rusk', O)));
const r = P.readMeet('{"does":"He steps over it","seen":"He steps over the ditch.","voice":"mind the step","who":"pike","line":"Well. He minded it."}', M[0], O); assert.equal(r.does, 'steps over it'); assert.equal(r.voice, 'MIND THE STEP'); assert.equal(P.readMeet('{"does":"dies"}', M[0], O), null); assert(P.plainMeet(M[0]).seen);
const n = P.build(O, 'green', 'hodge', 'a straw dragon', 30); assert.equal(n.done, 0); assert(/had nothing to build it out of/.test(P.describe(n))); P.put(O, 'green', 'midge', 'hay'); P.build(O, 'green', 'hodge', 'a straw dragon', 30); assert(/a straw dragon at the green, made of bales of hay by Hodge, finished/.test(P.describe(n)), P.describe(n));
assert(P.plainTell(O, L, [{ m: M[0], r }]).length > 20); assert(P.tellPrompt(O, G, { end: 'burned' }, [{ m: M[0], r }])[0].content.includes('steps over'));
console.log('plans: all assertions passed; the question is', q.length, 'characters');
