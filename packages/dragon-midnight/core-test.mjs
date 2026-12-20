// node packages/dragon-midnight/core-test.mjs : the rules alone
import assert from 'node:assert/strict';
import * as C from './dragon-core.js';
import * as T from './dragon-talk.js';
const K = C.newKeep(); K.n = 2; K.preds = { tray: true, cow: true };
let L = C.newLoop(2, K);
const G = { get L() { return L; }, K, player: { egg: false, crate: true }, aloneWith: () => true, learn: f => { K.facts[f] ||= 1; }, touch: () => 't', giveCrate() { L.crate = 'farthing'; }, assign: (i, j) => { L.jobs[i][j] = true; }, reveal() {}, count: () => 0,
  enlist: id => C.join(L, id, L.plan), plan: (p, by) => { C.setPlan(L, p); if (by) C.join(L, by, p); }, unplan: () => C.setPlan(L, null) };
const has = (id, iid) => T.items(id, G).some(x => x.id === iid), shown = (id, iid) => T.items(id, G).slice(0, T.SHOWN).some(x => x.id === iid);
const say = (id, iid) => { const i = T.items(id, G).find(x => x.id === iid); assert(i, `${id}: no ${iid} among ${T.items(id, G).map(x => x.id)}`); const r = i.run(); assert.equal(typeof r, 'string'); assert(!/undefined/.test(r), id + ' ' + iid); return r; };
// a stranger is refused; two things that come true, and the Captain is not
assert(!has('pike', 'plan_fight')); say('pike', 'pred_tray'); say('pike', 'pred_cow'); L.done.tray = true; assert.deepEqual(C.cameTrue(L, 'tray'), ['pike']); L.done.cow = true; C.cameTrue(L, 'cow'); assert.equal(L.belief.pike, 2);
// supper: the Captain's word brings Rusk; Hodge has heard nothing yet
assert.deepEqual(T.supperLines(L, K, 'fight').map(l => l.yes), [true, true, false, true]); assert(T.supperLines(C.newLoop(2, K), K, 'fight').filter(l => l.id !== 'midge').every(l => !l.yes));
say('pike', 'plan_fight'); assert(L.jobs.pike.haul && L.jobs.pike.aim); assert(shown('rusk', 'join') && shown('midge', 'join')); say('midge', 'join'); assert(L.jobs.midge.hands); say('pike', 'midge'); assert(L.pikeKnows); say('pike', 'again'); assert(K.secrets.pike);
say('rusk', 'join'); assert(!L.jobs.rusk.haul, 'not alone in the dark'); L.belief.rusk = 1; say('rusk', 'company'); say('rusk', 'join'); assert(L.jobs.rusk.haul);
say('midge', 'hodge'); say('hodge', 'hands'); assert(L.key.hodge); say('hodge', 'join'); assert(L.jobs.hodge.bolt);
// the way to the true ending cannot be walked into: it needs the egg, the white fire, and Hodge
assert(!C.knowsHatch(K)); K.facts.egg = 1; say('hodge', 'hot'); assert(C.knowsHatch(K)); say('pike', 'change'); assert(!L.plan && has('pike', 'plan_hatch')); say('pike', 'plan_hatch'); say('hodge', 'join'); say('rusk', 'join'); assert(L.jobs.hodge.forge && L.jobs.rusk.bellows && L.jobs.pike.gate);
const shy = C.newLoop(3, K); shy.belief.hodge = 3; assert(!C.willJoin(shy, 'hodge', 'hatch').yes, 'belief is not enough for the forge');
for (const id of Object.keys(T.SHRUG)) { assert(T.opening(id, G)); for (const i of T.items(id, G)) assert(i.label && i.keywords); }
// the next evening nobody remembers; the secret opens the door at once
L = C.newLoop(3, K); assert.equal(L.belief.pike, 0); say('pike', 'secret'); assert.equal(L.belief.pike, 3); K.awake.rusk = true; assert.equal(C.newLoop(4, K).belief.rusk, 3);
// the forge: two on the air is enough, one is not, and it needs charcoal
const fire = (pumpers, sacks) => { const l = C.newLoop(5, K); l.forge.lit = true; let left = sacks; for (let m = 21 * 60 + 5; m < 23 * 60 + 50; m++) { if (l.forge.coal < 1 && left) { left--; l.forge.coal++; } C.forgeStep(l, 1, pumpers); l.egg.warm = Math.min(1, l.egg.warm + C.warmRate('forge', l.forge.heat, l.egg.warm)); } return l.egg.warm; };
assert(fire(2, 9) >= .97, 'two pumping ' + fire(2, 9)); assert(fire(1, 9) < .97, 'one pumping ' + fire(1, 9)); assert(fire(2, 1) < .9, 'no charcoal ' + fire(2, 1)); let h = .12; for (let i = 0; i < 400; i++) h += C.warmRate('hearth', 0, h); assert(h < .65, 'a kitchen fire never hatches it');
// endings
const v = o => C.verdict({ ...C.newLoop(5, K), ...o }), fireAll = { burned: ['goose'] };
assert.equal(v(fireAll).end, 'burned'); assert.equal(v({}).end, 'stood'); assert.equal(v({ dead: true }).end, 'killed'); assert.equal(v({ given: { warm: .2 } }).end, 'cold'); assert.equal(v({ given: { warm: .6 } }).end, 'asleep'); assert(!v({ given: { warm: .6 } }).win); assert(v({ given: { warm: 1, forge: true, hatched: true } }).win); assert.equal(v({ given: { warm: .8 }, shots: [1] }).end, 'weapon');
for (const o of [fireAll, {}, { dead: true }, { given: { warm: .2 } }, { given: { warm: .6 } }, { given: { warm: .7, forge: true }, forge: { lostCoal: 40 } }]) { const l = { ...C.newLoop(5, K), ...o }; assert(C.cause(l, C.verdict(l))); assert(C.lead({ ...K, reckonings: [] }, l, C.verdict(l))); }
for (const p of [null, 'fight', 'water', 'hatch']) for (const m of [1085, 1150, 1205, 1290, 1400]) { const l = C.newLoop(4, K); if (p) C.setPlan(l, p); l.min = m; assert.equal(typeof C.next(K, l).text, 'string'); }
for (const [t, a] of [['Marigold', 'name'], ['here, take it', 'here'], ['farthing has it', 'tell'], ['we will kill you', 'threat'], ['what do you want?', 'question'], ['please do not', 'plea'], ['no idea', 'deny'], ["I don't know", 'deny'], ["please don't kill us", 'plea'], ['in the forge, look', 'here'], ['Inside the forge fire.', 'here'], ["By the inn's fireplace!", 'here'], ['get out of here', 'threat'], ["please don't burn the smithy", 'plea'], ['I lost it, somebody took it', 'deny'], ['What are you doing here?', 'question']]) assert.equal(C.answer(t), a, t);
for (const x of Object.values(C.HIDES)) assert(x.where);
// ---- dragon-mind.js: the right request never falls through
{ const M = await import('./dragon-mind.js'), T = await import('./dragon-talk.js');
  const world = (o = {}) => { const K = C.newKeep ? C.newKeep() : { n: 2, facts: {}, awake: {}, preds: {}, secrets: {}, seen: {}, saidYes: {}, reckonings: [] }, L = C.newEvening ? C.newEvening(2) : C.newLoop(2); const c = {}, G = { L, K, player: { egg: !!o.egg }, count: k => (c[k] = (c[k] || 0) + 1) - 1, learn: f => { K.facts[f] = 1; }, aloneWith: () => !o.crowd, assign() {}, assigned() {}, enlist(id) { C.join(L, id, L.plan); }, plan(p, by) { if (L.plan !== p) C.setPlan(L, p); if (by) C.join(L, by, p); for (const id of ['pike', 'hodge', 'rusk', 'midge', 'farthing']) if (L.pledge?.[id] === p && !L.crew[id]) C.join(L, id, p); }, unplan() { C.setPlan(L, null); }, touch: id => 'touched ' + id, relay: (f, t, a) => M.ask(G, t, a), whereis: () => 'there' }; return G; };
  const say = (G, id, t) => M.respond(G, id, { ...M.read(t, { id }), text: t });
  let G = world(); let a = say(G, 'hodge', 'Will you make the fire white hot for me?'); assert.ok(a && a.why === 'work' && !G.L.plan, 'Hodge, before anybody asked him kindly: a reason');
  assert.notEqual(say(G, 'hodge', 'Will you make the fire white hot for me?').line, a.line, 'asked twice, answered twice');
  G = world(); say(G, 'hodge', 'I know your hands shake. Let me hold the iron for you.'); assert.ok(G.L.key.hodge); say(G, 'hodge', 'Will you make the fire white hot for me?'); assert.equal(G.L.plan, 'hatch', 'Hodge can begin it, without the Captain'); assert.ok(G.L.jobs.hodge.forge);
  G = world(); a = say(G, 'rusk', 'Rusk, will you pump the bellows in the smithy tonight?'); assert.ok(a); say(G, 'rusk', 'I will stay beside you all night'); say(G, 'rusk', 'So will you pump the bellows?'); assert.equal(G.L.pledge.rusk, 'hatch', 'his word, until there is a plan'); G.plan('hatch', 'hodge'); assert.ok(G.L.crew.rusk, 'and he keeps it');
  G = world(); M.whyNot(G, 'rusk'); assert.equal(M.meant(G.L, 'rusk', 'Yes, of course'), 'company'); assert.equal(M.meant(G.L, 'midge', 'Yes'), null);
  assert.equal(M.calledBy('Hello Hodge, how are you'), 'hodge'); assert.equal(M.calledBy('Mr Farthing can watch the goose'), null); assert.equal(M.calledBy('What does Hodge want?'), null);
  G = world(); assert.ok(say(G, 'midge', 'Run and pump the bellows')); }

console.log('core: all assertions passed');
