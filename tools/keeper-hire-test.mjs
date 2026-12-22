// keeper-hire-test.mjs: job notices and interviews (packages/keeper/keeper-hire.js).   node tools/keeper-hire-test.mjs
import * as H from '../packages/keeper/keeper-hire.js';
let n = 0, fails = 0; const is = (what, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; console.log(`FAIL ${what}\n  want ${JSON.stringify(want)}\n  got  ${JSON.stringify(got)}`); } };
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const rd = t => { const r = H.readNotice(t); return [r.kinds, r.wage, r.promises]; };
is('cheap', rd(H.READY[0].text), [['goblin'], 3, []]); is('muscle', rd(H.READY[1].text), [['orc'], 11, ['gym']]);
is('brains', rd(H.READY[2].text), [['warlock'], 12, ['library']]); is('comfort', rd(H.READY[3].text), [[], null, ['food', 'bed', 'kind']]);
is('default', rd(H.DEFAULT_NOTICE), [[], null, []]);
is('two goblins is not a wage', rd('Wanted: 2 goblins'), [['goblin'], null, []]);
is('wage in words', rd('Dwarf wanted to build traps, seven gold a day, paid on time'), [['dwarf'], 7, ['bonus']]);
is('barred', rd('Fighters wanted. No goblins.'), [['orc'], null, []]);
is('no fighting is not a fighter', rd('Quiet job for a spider, no fighting'), [['spider'], null, ['safe']]);
is('no slapping', rd('Accountant wanted. No slapping.')[2], ['kind']);
for (const [t, w] of [['how about 5?', 5], ["I'll give you six gold", 6], ['7', 7], ['ok 8 then', 8], ['I have 15 gold in total, so 5', 5], ['you get 3 meals a day', null], ['we have 9 beds', null], ['my best is 4', 4], ['what can you do?', null]]) is('gold in: ' + t, H.goldIn(t), w);
is('model reading', H.checkReading('Sure: {"kinds":["orc warrior","dragon"]}'), ['orc']); is('bad reading', H.checkReading('no idea'), []);
// who comes
const none = () => 0;
is('asked for', H.whoComes(H.readNotice('orc wanted'), { drawn: null, count: none }), 'orc');
is('too poor for an orc', H.whoComes(H.readNotice('orc wanted, 2 gold'), { count: none }), 'spider'); is('too poor for anyone', H.whoComes(H.readNotice('orc wanted, 1 gold'), { count: none }), null);
is('poor pay brings a goblin', H.whoComes(H.readNotice('orc wanted, 4 gold'), { count: none }), 'goblin');
is('default brings the room\'s', H.whoComes(H.readNotice(H.DEFAULT_NOTICE), { drawn: 'gnoll', count: none }), 'gnoll');
is('default brings nobody', H.whoComes(H.readNotice(H.DEFAULT_NOTICE), { count: none }), null);
is('full of orcs', H.whoComes(H.readNotice('orc wanted'), { drawn: 'gnoll', count: k => k === 'orc' ? 2 : 0 }), 'gnoll');
// the interview: a loyal goblin (wage 4: asks 5, floor 3)
const gob = (o = {}) => Object.assign(H.makeApplicant('goblin', H.readNotice(o.notice || ''), { rand: () => .5 }), o.a || {});
is('goblin', [gob().ask, gob().floor, gob().trait], [5, 3, 'loyal']);
{ const a = gob(); is('pay the ask', H.haggle(a, 'you are hired').act, 'hired'); is('wage', a.wage, 5); }
{ const a = gob(); is('half way', [H.haggle(a, '4 gold').act, a.wage], ['hired', 4]); }
{ const a = gob(); is('low first', [H.haggle(a, 'I offer 3 gold').act, a.ask], ['counter', 4]); is('low again', [H.haggle(a, '3 gold, last word').act, a.wage], ['hired', 3]); }
{ const a = gob(); is('insult', [H.haggle(a, '1 gold').act, a.patience], ['counter', 1]); is('insult twice', H.haggle(a, '1 gold').act, 'walk'); }
{ const a = gob(); const r = H.haggle(a, 'There will be pies every day'); is('promise', [r.act, a.ask, a.promised], ['promise', 3, ['food']]); is('promise once', H.haggle(a, 'So many pies').act !== 'promise', true); }
{ const a = gob(); is('question', H.haggle(a, 'Why did you leave your last job?').about, 'truth'); is('wish', H.haggle(a, 'What do you want from this job?').about, 'wish'); is('ask for less', [H.haggle(a, 'Could you do it for less?').act, a.ask], ['counter', 4]); }
{ const a = gob(); H.haggle(a, 'You look clever'); is('flattery', a.ask, 4); H.haggle(a, 'Take it or leave it, weakling'); is('threat', a.patience, 2); }
is('go away', H.haggle(gob(), 'Next!').act, 'away'); is('no thanks', H.haggle(gob(), 'no thank you').act, 'away');
is('asking about pies is no promise', H.haggle(gob(), 'Do pies matter?').act, 'answer');
is('notice wage', H.makeApplicant('goblin', H.readNotice('goblin, 9 gold'), { rand: () => .5 }).ask, 9);
// a first-time player's deal (2026-12-19): no money is not a yes to the full wage, and a question mark is not a handshake
{ const a = gob({ a: { ask: 7, floor: 4 } }), r = H.haggle(a, 'I have no money, but free cheese and I will tell everyone you are the scariest. deal?'); is('no money is not hired at 7', [r.act === 'hired' && a.wage >= 7, a.wage === 7], [false, false]); }
{ const a = gob({ a: { ask: 7, floor: 4 } }); is('deal? is a question', H.haggle(a, 'deal?').act === 'hired', false); }
is('free soup is a promise', H.readNotice('WANTED: something huge and grumpy. 4 gold. Free soup, no questions, bring your own club.').promises.includes('food'), true);
is('no food promises nothing', H.readNotice('Guard wanted. No food.').promises.includes('food'), false);
// a second blind player (2026-12-19): a question with the applicant's own name in it was "good food" promised, for good
{ const g = () => gob({ a: { id: 'grub', ask: 5, floor: 3 } });
  for (const t of ['Grub, why did you leave your last job?', 'Why did you leave your last job, Grub? Be honest with me.', 'Tell me, Grub: what went wrong at the last place?', 'Did they feed you? I had soup for lunch myself.', 'Nice to meet you Grub.', 'Can you cook a pie?']) { const a = g(); H.haggle(a, t); is('no promise: ' + t, a.promised, []); }
  for (const t of ['How about a hot dinner every day?', 'I will feed you pies, Grub', 'Good food, and lots of it.', 'You get your own bed and three meals', 'Why worry? There will be cake.']) { const a = g(); H.haggle(a, t); is('a promise: ' + t, a.promised.includes('food'), true); }
  const a = g(); H.haggle(a, 'There will be pies and a bed of your own'); const low = a.ask, r = H.haggle(a, 'No promises, though.'); is('no promises', [r.act, a.promised, a.ask, low], ['unpromise', [], 5, 2]); is('its line has the new price', H.lineOk(H.lineFor(a, r), a, r), true);
  const b = g(); H.haggle(b, 'There will be pies and a bed of your own'); H.haggle(b, 'I never promised you good food'); is('only that one', b.promised, ['bed']);
  const c = g(); is('nothing to take back', H.haggle(c, 'No promises.').act, 'answer'); }
// never below 1, always ends
for (let i = 0; i < 400; i++) { const a = H.makeApplicant(Object.keys(H.MANNERS)[i % 7], H.readNotice(H.READY[i % 4].text)); let r, k = 0; do { r = H.haggle(a, ['3 gold', 'pies and a bed', 'please', 'why?', '6 gold', 'less?'][Math.floor(Math.random() * 6)]); k++; } while (!/hired|walk/.test(r.act) && k < 60); if (k >= 60 || a.ask < 1 || a.floor > a.ask || (r.act === 'hired' && !(a.wage > 0))) { fails++; console.log('FAIL haggle', i, k, a, r); break; } if (!H.lineOk(H.lineFor(a, r), a, r)) { fails++; console.log('FAIL own line', H.lineFor(a, r), a, r); break; } } n++;
{ const a = gob(), r = { act: 'counter', ask: 5, offered: 3, why: [] }; is('line ok', H.lineOk('3 gold? No. Five gold.', a, r), true); is('line wrong sum', H.lineOk('I will take 4 gold.', a, r), false); is('line no sum', H.lineOk('Never!', a, r), false); }
// promises kept and broken
{ const j = { promised: ['food', 'kind', 'gym'] }, f = { hours: 1, rooms: {} }; is('too soon', H.settlePromises(j, f), []); is('slapped', H.settlePromises(j, { ...f, slapped: true }).map(x => [x.p, x.kept]), [['kind', false]]); is('later', H.settlePromises(j, { hours: 11, rooms: { training: 9 }, food: true }).map(x => [x.p, x.kept]), [['food', true], ['gym', true]]); is('settled once', H.settlePromises(j, { hours: 30, rooms: {}, hungry: true }), []); }
// their own price thrown back at them is no offer
for (const [t, w] of [['9 gold for a spoon?? are you brave? would you fight a hero for me?', 'answer'], ['9 gold is far too much', 'answer'], ['9 gold it is', 'hired'], ['how about 9 gold?', 'hired'], ["9 gold? you're hired", 'hired'], ['9 gold', 'hired']]) { const a = H.makeApplicant('gnoll', {}, { rand: () => .3 }); a.ask = 9; a.floor = 5; is(t, H.haggle(a, t).act, w); }
console.log(fails ? `${fails} of ${n} FAILED` : `keeper-hire: ${n} ok`); process.exit(fails ? 1 : 0);
