// node packages/dragon-midnight/core-test.mjs : the rules alone
import assert from 'node:assert/strict';
import * as C from './dragon-core.js';
import * as T from './dragon-talk.js';
const K = C.newKeep(); K.n = 2; K.preds = { tray: true, cow: true };
const L = C.newLoop(2, K), jobs = [];
const G = { L, K, player: { egg: false, crate: true }, aloneWith: () => true, learn: f => { K.facts[f] ||= 1; }, touch: () => 't', giveCrate() { L.crate = 'farthing'; }, assign: (i, j) => { L.jobs[i][j] = true; jobs.push(i + j); }, unassign: (i, j) => { L.jobs[i][j] = false; }, reveal() {}, count: () => 0 };
const say = (id, iid) => { const i = T.items(id, G).find(x => x.id === iid); assert(i, `${id}: no ${iid} among ${T.items(id, G).map(x => x.id)}`); const r = i.run(); assert.equal(typeof r, 'string'); return r; };
say('pike', 'haul'); assert(!L.jobs.pike.haul, 'a stranger is refused');
say('pike', 'pred_tray'); say('pike', 'pred_cow'); L.done.tray = true; assert.deepEqual(C.cameTrue(L, 'tray'), ['pike']); L.done.cow = true; C.cameTrue(L, 'cow'); assert.equal(L.belief.pike, 2);
say('pike', 'haul'); say('pike', 'aim'); assert(L.jobs.pike.haul && L.jobs.pike.aim); say('pike', 'midge'); assert(!L.pikeKnows);
say('midge', 'count'); say('pike', 'midge'); assert(L.pikeKnows); say('pike', 'again'); assert(K.secrets.pike);
say('midge', 'hodge'); say('hodge', 'hands'); assert(L.key.hodge); say('hodge', 'bolt'); say('hodge', 'haul');
assert(C.haulRate(1) === 0 && C.haulRate(3) > C.haulRate(2)); for (const id of Object.keys(T.SHRUG)) { assert(T.opening(id, G)); for (const i of T.items(id, G)) assert(i.label && i.keywords); }
// the next evening nobody remembers; the secret opens the door at once
const L2 = C.newLoop(3, K); assert.equal(L2.belief.pike, 0); G.L = L2; say('pike', 'secret'); assert.equal(L2.belief.pike, 3);
K.awake.rusk = true; assert.equal(C.newLoop(4, K).belief.rusk, 3);
// endings
const v = o => C.verdict({ ...C.newLoop(5, K), ...o }).end;
assert.equal(v({}), 'burned'); assert.equal(v({ dead: true }), 'killed'); assert.equal(v({ given: { warm: .2 } }), 'cold'); assert.equal(v({ given: { warm: .8 } }), 'morning'); assert.equal(v({ given: { warm: .8 }, shots: [1] }), 'weapon'); assert.equal(v({ given: { warm: .8 }, burned: ['goose'] }), 'late');
// two hours by the fire is enough from where it starts, and the day is long enough to do it
assert(.3 + C.warmRate('hearth') * 120 >= C.WARM);
for (const [t, a] of [['Marigold', 'name'], ['here, take it', 'here'], ['farthing has it', 'tell'], ['we will kill you', 'threat'], ['what do you want?', 'question'], ['please do not', 'plea'], ['no idea', 'deny'], ["I don't know", 'deny'], ["please don't kill us", 'plea']]) assert.equal(C.answer(t), a, t);
for (const h of Object.values(C.HIDES)) assert(h.where);
console.log('core: all assertions passed');
