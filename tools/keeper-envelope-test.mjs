// keeper-envelope-test.mjs: pay day's envelopes (packages/keeper/envelope-core.js, keeper-core.js pay) with no game.   node tools/keeper-envelope-test.mjs
import { createKeeper, RULES } from '../packages/keeper/keeper-core.js';
import * as E from '../packages/keeper/envelope-core.js';
let fails = 0, n = 0; const ok = (name, c, i = '') => { n++; if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', name, i === '' ? '' : '- ' + JSON.stringify(i)); };
const grub = { id: 'grub', deeds: [{ k: 'struck', whom: 'Sir Basil' }, { k: 'train', n: 3 }, { k: 'task', what: 'guard the treasury' }] }, webb = { id: 'webb', deeds: [{ k: 'research', n: 2 }, { k: 'struck', whom: 'Lady Honoria' }] }, yip = { id: 'yip', deeds: [] }, staff = [grub, webb, yip];
for (const [who, text, how, whose] of [
  [grub, 'You beat Basil. I saw it.', 'true'], [grub, 'For all that training', 'true'], [grub, 'the treasury was never safer: thank you for guarding it', 'true'],
  [grub, 'thanks for guarding the treasury', 'true'], [webb, 'All that reading is paying off', 'true'], [webb, 'You flattened Basil!', 'other', 'grub'], [yip, 'well done with the traps', 'untrue'],
  [yip, 'thanks for all your studying in the library', 'other', 'webb'], [grub, 'you lazy lump', 'mean'], [grub, "why haven't you trained?", 'mean'], [yip, 'You are a star', 'kind'], [yip, 'You are my hero', 'kind'], [yip, 'The moon is made of custard.', 'plain'], [yip, '', 'none'], [grub, "you're not lazy, whatever they say. Good fight.", 'true'],
]) { const r = E.readNote(text, who, staff); ok(`${who.id}: "${text}" -> ${how}`, r.how === how && (!whose || r.whose === whose), r.how + (r.whose ? ' ' + r.whose : '')); }
grub.deeds[1].thanked = true; ok('the same thanks twice is worth nothing', E.readNote('what training!', grub, staff).how === 'again' && !E.settle('again').worth);
ok('what they did, in words', E.factsOf(grub) === 'struck down Sir Basil; trained in the gym 3 times; did what you asked: guard the treasury', E.factsOf(grub));

let t = 480; const mk = () => { const R = createKeeper({ now: () => t }); R.add('a', 'goblin'); R.add('b', 'orc'); R.payday(); return R; };   // wages 4 and 8
const gain = f => { const R = mk(), h = R.happy('a'), r = R.pay(100, f); return { r, a: Math.round(R.happy('a') - h), R }; };
const usual = (() => { const R = mk(), h = R.happy('a'); const r = R.pay(100); return { a: R.happy('a') - h, paid: r.paid }; })();
ok('the usual is as it was', usual.a === RULES.paid + RULES.paidEarly && usual.paid === 12, usual);
let g = gain({ b: { gold: 8 } }); ok('the one whose envelope was left alone gets the wage and the usual joy', g.a === usual.a && g.r.paid === 12, [g.a, g.r.paid]);
g = gain({ a: { gold: 8 } }); ok('more gold: happier, and it costs it', g.a === usual.a + RULES.paidOver && g.r.paid === 16, [g.a, g.r.paid]);
g = gain({ a: { gold: 40 } }); ok('...but not without end', g.a === usual.a + RULES.paidOver, g.a);
g = gain({ a: { gold: 0 } }); ok('nothing: hurt, though less than no pay day at all', g.a === RULES.paidNothing && g.a > RULES.missed && g.r.paid === 8, g.a);
const half = gain({ a: { gold: 2 } }).a, thanked = gain({ a: { gold: 2, worth: .5 } }).a; ok('half the wage hurts; with a true word it is as good as the wage', half < 3 && thanked === usual.a, [half, thanked]);
{ const R = mk(), r = R.pay(5, { a: { gold: 1 } }); ok('no more than there is', !r.ok && R.pending(), r.why); }
{ const R = mk(); R.missPay(); R.payday(); const r = R.pay(100, { a: { gold: 4 } }); ok('what was owed is paid on top', r.paid === 24, r.paid); }
{ const R = mk(); R.missPay(); R.payday(); R.pay(100, { a: { gold: 0 }, b: { gold: 0 } }); t += 480; R.payday(); ok('empty envelopes are no pay day kept: the next miss is the second', (R.missPay(), R.mayLeave())); }
{ const R = mk(); R.deed('a', 'train'); R.deed('a', 'train'); R.deed('a', 'struck', { whom: 'X' }); R.deed('a', 'struck', { whom: 'Y' }); ok('deeds are counted', E.factsOf(R.get('a')) === 'trained in the gym twice; struck down X; struck down Y', E.factsOf(R.get('a'))); R.pay(100); ok('...from pay day to pay day', E.factsOf(R.get('a')) === ''); R.deed('a', 'train'); ok('...and start again', E.factsOf(R.get('a')) === 'trained in the gym once'); const S = createKeeper({ now: () => t }); S.load(JSON.parse(JSON.stringify(R.data()))); ok('...and are in the save', S.get('a').deeds.length === 4); for (let i = 0; i < 30; i++) R.deed('a', 'struck', { whom: 'Z' + i }); ok('...ten at most', R.get('a').deeds.length === 10); }

const q = (id, gold, wage, note = '', how = 'none', whose) => ({ id, name: id[0].toUpperCase() + id.slice(1), kind: 'goblin', facts: '', e: { gold, wage, note, how, whose } });
ok('nobody compares when all is as usual', !E.pair([q('a', 4, 4), q('b', 8, 8)]) && !E.pair([q('a', 9, 4)]));
{ const [x, y] = E.pair([q('ann', 4, 4), q('bob', 4, 4, 'you beat Basil', 'other', 'cat'), q('cat', 4, 4)]); ok('the one wrongly thanked goes to the one who did it', x.id === 'bob' && y.id === 'cat' && E.compareLines(x, y).feel.cat < 0); }
ok('a note meets no note', E.pair([q('ann', 4, 4), q('bob', 4, 4, 'hello', 'plain')]).map(x => x.id).join() === 'bob,ann');
ok('a reply is read, and kept in bounds', (r => r.feel === 15 && r.then === '' && r.say === 'Ha!')(E.readReply({ say: 'Ha!', feel: 99, then: 'nothing' })) && E.readReply({ feel: 3 }) === null && E.readReply(null) === null);
{ const a = q('ann', 9, 4), b = q('bob', 4, 4), c = E.readCompare({ lines: [{ who: 'ann', say: 'Nine.' }, { who: 'Zed', say: 'x!!' }, { who: 'Bob', say: 'Four.' }], feel: { Ann: 20, bob: '-3' } }, a, b); ok('a comparison is read: only the two of them speak', c.lines.length === 2 && c.feel.ann === 8 && c.feel.bob === -3); }
{ let bad = []; for (const how of ['true', 'again', 'other', 'untrue', 'mean', 'kind', 'plain', 'more', 'less', 'empty']) for (let i = 0; i < 3; i++) { const l = E.lineFor(how, { note: 'N', deed: 'D', whose: 'W', gold: 1, wage: 2 }, i); if (!l || /[{}]/.test(l)) bad.push(how + i); } ok('every written line is whole', !bad.length, bad); }
console.log(`${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
