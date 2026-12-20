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

// ---- nothing on the screen tells what nobody has been told: every goal, choice, hint and slate line, over every mixture of facts
{ const M = await import('./dragon-mind.js'), FACTS = ['egg', 'hands', 'slate', 'forge', 'grace', 'name', 'kill', 'warm', 'coldGift', 'searching', 'farthing', 'supper'], TELLS = { egg: /\begg|hatch/i, hands: /about (his|your) hands|hands shake/i, slate: /auntie/i, name: /marigold/i };
  let seed = 7, tried = 0, plain = 0; const rnd = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n, seen = new Set();
  for (let i = 0; i < 6000; i++) {
    const K = C.newKeep(); K.n = 2 + rnd(5); K.preds = { tray: true, cow: rnd(2) > 0, rope: rnd(2) > 0 }; for (const f of FACTS) if (rnd(3) === 0) K.facts[f] = 1; if (rnd(5) === 0) K.lastPlan = ['fight', 'water'][rnd(2)]; if (rnd(6) === 0) K.awake.midge = true;
    const L = C.newLoop(K.n, K); L.min = C.START + rnd(345); for (const p of ['pike', 'hodge', 'rusk']) L.belief[p] = rnd(4); L.crate = ['player', 'farthing', 'hidden', 'open'][rnd(4)]; if (L.crate === 'open') { L.egg.where = ['open', 'player', 'hearth', 'forge'][rnd(4)]; K.facts.egg = 1; L.eggAt = { x: 0, z: 0 }; } L.tongs = rnd(2) > 0; L.key.hodge = rnd(2) > 0; L.egg.warm = rnd(100) / 100; L.forge.lit = rnd(2) > 0; L.forge.heat = rnd(100) / 100; L.spoke = rnd(2) > 0;
    const plan = [null, 'fight', 'water', 'hatch', 'keep'][rnd(5)]; if (plan) { C.setPlan(L, plan); if (plan === 'fight') K.facts.slate = 1; for (const p of ['pike', 'hodge', 'rusk', 'midge']) if (rnd(2)) C.join(L, p, plan); }
    const G = { L, K, player: { egg: L.egg.where === 'player', crate: L.crate === 'player' }, aloneWith: () => true, learn() {}, count: () => 0 };
    const said = [['goal', C.next(K, L, { carry: L.egg.where === 'player' }).text], ['goal', C.goalText(K)], ['hint', C.lead({ ...K, reckonings: [] }, L, C.verdict(L))], ...T.speeches(K).map(x => ['supper', x.label]), ...['pike', 'hodge', 'rusk', 'farthing', 'midge'].flatMap(p => T.items(p, G).filter(x => !/^task_/.test(x.id)).map(x => [p, x.label]))]; if (plan) said.push(['slate', C.planName(K, plan)], ['slate', C.planDoes(K, plan)]);
    for (const [where, t] of said) { tried++; if (/What was in that crate/.test(t)) plain++; for (const [f, re] of Object.entries(TELLS)) assert(!re.test(t) || K.facts[f] || f === 'name' && K.facts.grace, `${where} tells of ${f} before it is known: "${t}"`); assert(!/undefined|NaN/.test(t), t); }
    // a choice typed as it stands, or nearly, is that choice
    if (i % 12 === 0) for (const p of ['pike', 'hodge', 'rusk', 'farthing', 'midge']) { const list = T.items(p, G).filter(x => !/^task_/.test(x.id)); for (const x of list) { const bare = x.label.replace(/\s*\(.*?\)/g, ''), same = y => y && (y.id === x.id || y.label === x.label); for (const t of [bare, bare.toLowerCase(), bare.replace(/[.,!?']/g, ''), `${T.NAMES[p]}, ${bare[0].toLowerCase()}${bare.slice(1)}`]) assert(same(M.offered(list, t)), `${p}: "${t}" is the choice ${x.id}, and was taken for ${M.offered(list, t)?.id}`); seen.add(p + x.id); } }
  }
  assert(seen.size > 30, 'choices seen: ' + seen.size); assert(!C.unknown({ facts: { egg: 1 } }, 'the egg') && C.unknown({ facts: {} }, 'the egg') === 'egg');
  for (const t of ['I like eggs on toast', 'Good evening', 'My hands are cold', 'Do you believe me?']) assert.equal(M.offered(T.items('hodge', { L: C.newLoop(3), K: { ...C.newKeep(), n: 3, facts: { hands: 1, egg: 1, forge: 1 } }, player: {}, count: () => 0 }), t), null, t);
  console.log(`spoilers: ${tried} lines read, ${seen.size} choices typed`);
}
// ---- what the third player typed
{ const M = await import('./dragon-mind.js'); const make = (o = {}) => { const K = C.newKeep(); K.n = 4; Object.assign(K.facts, o.facts || {}); const L = C.newLoop(4, K), c = {}; Object.assign(L.belief, o.belief || {}); const G = { L, K, player: { egg: false }, aloneWith: () => true, learn: f => { K.facts[f] ||= 1; }, count: k => { c[k] = (c[k] || 0) + 1; return c[k] - 1; }, enlist: p => C.join(L, p, L.plan), plan: (p, by) => { C.setPlan(L, p); if (by) C.join(L, by, p); }, unplan: () => C.setPlan(L, null), assign: (p, j) => { L.jobs[p][j] = true; }, relay: (f, p) => T.NAMES[p] + '!', whereis: () => 'There.', touch: () => 't' }; return G; }, say = (G, id, t) => M.respond(G, id, { ...M.read(t, { id }), text: t });
  for (const t of ["When you've seen it's true: please carry charcoal to Hodge's forge all night, and don't ring the bell. It frightens the egg.", "Carry charcoal from the heap to Hodge's forge. And don't ring the bell.", "Carry charcoal from the heap to Hodge's forge tonight, and don't ring the bell."]) { const G = make({ belief: { pike: 3 } }), a = say(G, 'pike', t); assert.equal(a?.why, 'work', t); assert(G.L.jobs.pike.coal && G.L.jobs.pike.gate, t); const no = say(make(), 'pike', t); assert(!/not fighting/.test(no.line), 'a no about the charcoal: ' + no.line); }
  let G = make({ belief: { pike: 1 } }); let a = say(G, 'pike', "Midge will be somewhere safe. She'll be with me at the forge the whole evening."); assert(G.L.pikeKnows && /At the forge/.test(a.line), a.line); G = make({ belief: { pike: 1 } }); say(G, 'pike', 'Where is Midge?'); assert(!G.L.pikeKnows);
  for (const id of ['pike', 'hodge', 'rusk', 'farthing', 'midge']) { for (const t of ["Before I hand it over, what's really in this crate? It's heavy for cheese and a dragon smelled it on my hands.", "What's really in this crate?", 'is there cheese in that box?']) { G = make(); a = say(G, id, t); assert(a && a.why === 'crate', id + ': ' + t + ' -> ' + a?.why); assert(!/crackers|egg/.test(a.line)); } a = say(make(), id, 'And who is Marigold, the one in your grace?'); assert(/cow|she/i.test(a.line) && !/goose/i.test(a.line), id); }
  a = say(make(), 'farthing', "there's a dragon egg in this crate and its father burns the village. Where did you get it?"); assert.equal(a.why, 'stole');
  G = make({ belief: { pike: 3, hodge: 3, rusk: 3 }, facts: { egg: 1, forge: 1 } }); G.L.key.hodge = G.L.key.rusk = true; G.plan('hatch', 'pike'); for (const p of ['hodge', 'rusk', 'midge']) G.enlist(p); G.L.forge.lit = true; a = say(G, 'hodge', 'Hodge, how do we get it white hot? The egg is too slow. Tell Rusk to pump faster!'); assert(/^faster/.test(a.why) && G.L.pushed > G.L.min, 'a yes with air behind it: ' + a.why);
  for (const t of ["What's really in this crate?", 'Who is Marigold?', 'Pump faster!', 'Midge will be at the forge with me']) assert(M.matters(t), 'reaches the answer: ' + t); assert(!M.matters('Lovely evening, is it not?'));
  // keeping the crate is no talk of eggs
  G = make(); M.respond(G, 'pike', { asks: [{ who: null, plan: 'keep', job: null }], text: "I'm keeping the crate tonight." }); assert(!G.K.facts.egg);
  // one colour for the fire, and the truth about the bellows
  const l = C.newLoop(5); l.plan = 'hatch'; l.given = { forge: true, warm: .8 }; l.forge = { lit: true, coal: 2, heat: .6, lostAir: 14, aired: 110, lostArms: 90 }; assert(/one pair of arms/.test(C.cause(l, { end: 'asleep' }))); l.forge = { lostAir: 60, aired: 40, lostArms: 5 }; assert(/stood still/.test(C.cause(l, { end: 'asleep' }))); l.forge = { lostAir: 90, aired: 0 }; assert(/nobody on the bellows/.test(C.cause(l, { end: 'asleep' })));
}
// ---- walking or writing (dragon-keys.js)
{ const { createRun, TAP } = await import('./dragon-keys.js'); const type = (s, ms = 110, o) => { const r = createRun(); let t = 0; for (let i = 0; i < s.length; i++) { const g = r.down(s[i], t, o); r.up(s[i], t + 60); if (g != null) return g + s.slice(i); t += ms; } return null; };
  for (const s of ['Rusk, Hodge is lighting the forge', 'we hatch it', 'Everyone listen', "I'm here", 'tell Hodge', 'to the forge', 'at the gate', 'just wait', 'see here', 'a goose']) for (const ms of [40, 110, 260]) assert.equal(type(s, ms), s, s + ' at ' + ms);
  for (const s of ['wasd', 'wwdd', 'e', 't', 'j', 'we', 'de', 'sdwe'.slice(1), 'r', 'h']) assert.equal(type(s), null, s + ' is no sentence'); assert.equal(type('wde', 110, { talking: true }), null); assert.equal(type('h', 110, { talking: true }), 'h');
  const r = createRun(); r.down('w', 0); r.up('w', 900); assert.equal(r.down('h', 1000), null, 'a step, then a letter'); assert.equal(r.down('i', 1100), 'h'); }

// the app's own rule for every other world
{ const { createRun } = await import('../../app/sentence-keys.js'), type = (s, ms) => { const r = createRun({ shy: true }); let t = 0; for (let i = 0; i < s.length; i++) { const g = r.down(s[i], t); r.up(s[i], t + 60); if (g != null) return g + s.slice(i); t += ms; } return null; };
  for (const s of ['Right you lazy lizards, who are you and what can you do for me?', 'dig out the gold', 'I am here', 'a goose', 'make a bed', 'hello', 'wake up', 'stop it', 'who are you', 'we need gold']) for (const ms of [40, 110, 260]) assert.equal(type(s, ms), s, 'app: ' + s);
  for (const s of ['m', 'mw', 'cd', 'ew', 'wasd', 'wwaad', 'v', ' ', 'e', 'we']) assert.equal(type(s, 150), null, 'app: ' + s + ' is play'); }

console.log('core: all assertions passed');
