// keeper-rival-test.mjs: what Hester Crabbe knows, plans and says (packages/keeper/rival-core.js), with no game and no model.
import * as C from '../packages/keeper/rival-core.js';
let n = 0, bad = 0; const ok = (c, t) => { n++; if (!c) { bad++; console.log('FAIL', t); } };
const rec = { visit: 1, route: 'gate', party: 'the hockey team', traps: ['sir_rupert'], buckets: 4, right: 2, caught: ['prudence_pike'], portal: { near: true, staff: 0 }, staff: [{ id: 'gorza', kind: 'orc', happy: 30 }, { id: 'grub', kind: 'goblin', happy: 90 }], gold: 163, told: [] };
const W = { staff: rec.staff, portal: true }, F = C.facts([rec]);
for (const k of ['traps', 'water', 'talk', 'caught', 'portal.open', 'sad.gorza', 'happy.grub', 'gold.much']) ok(C.has(F, k).length === 1, 'fact ' + k);
ok(F.every((f, i) => f.n === i + 1), 'numbered');
// code's plan: always legal, for many dice
for (let i = 0; i < 300; i++) { const p = C.complete(C.codePlan(F, W), F, W), r = C.check({ ...p, because: p.because }, F, W); ok(!r.errors.length, 'code plan ' + r.errors); ok(p.brings.length === 2 && !C.honest(C.arriveLine(p), p), 'its first line is true: ' + C.arriveLine(p) + JSON.stringify(p.brings)); if (p.route === 'portal') ok(p.rests.some(x => x.key === 'portal'), 'rests on the open portal'); }
// told a lie, then tricked: believed once
const told = C.facts([{ visit: 1, route: 'gate', buckets: 5, told: [{ text: 'We have run out of water, honestly.', via: 'letter', claims: C.readClaims('We have run out of water, honestly.') }] }]);
ok(C.codePlan(told, W, () => .5).brings.every(b => b.item !== 'umbrellas'), 'believes that the water is gone'); ok(C.complete(C.codePlan(told, W, () => .5), told, W).rests.some(r => r.key === 'water'), 'and rests on it');
const burnt = C.facts([{ ...rec, fooled: [{ key: 'portal', text: 'the portal was guarded after all.' }] }]); for (let i = 0; i < 50; i++) ok(C.codePlan(burnt, W).route !== 'portal', 'not by the portal twice');
// the check
const P0 = () => ({ route: 'gate', target: 'furnace', weakness: 'water', brings: [] });
const good = { learnt: 'Pits.', because: [2], route: 'portal', brings: [{ item: 'planks' }, { item: 'lunch', for: 'Gorza' }], target: 'treasury', weakness: 'water', hopes: 'gold', letter: 'We shall come by the front gate, at tea time.', lines: { arrive: 'I brought planks for your pits.', planks: 'Plank.', tricked: 'My umbrella!', beaten: 'We go.' } };
{ const { plan, errors } = C.check(good, F, W); ok(!errors.length, 'good plan: ' + errors); ok(plan.untrue.length === 1 && !plan.lines.tricked, 'a line about an umbrella she has not got is dropped'); ok(C.complete(plan, F, W).lie, 'the letter is a lie, and marked'); }
for (const [x, w] of [[{ weakness: 'traps' }, /no weakness/], [{ brings: ['cannon'] }, /not on the list/], [{ brings: [{ item: 'lunch', for: 'Bob' }] }, /staff you have met/], [{ brings: ['planks', 'nurse', 'umbrellas'] }, /only two/], [{ route: 'chimney' }, /route/], [{ because: [99] }, /because/]]) ok(C.check({ ...good, ...x }, F, W).errors.some(e => w.test(e)), 'refuses ' + JSON.stringify(x));
ok(C.check({ ...good, target: 'prisoners' }, C.facts([{ visit: 1, route: 'gate' }]), W).errors.some(e => /shelf/.test(e)), 'no friends to free');
// what she counts on is hers to say: the closed list only names what code can look at on the day
{ const c = C.complete(C.check({ ...good, counts_on: [{ what: 'portal', note: 1 }, { what: 'the moon', note: 1 }, { what: 'water', note: 99 }] }, F, W).plan, F, W); ok(c.rests.length === 1 && c.rests[0].key === 'portal' && c.rests[0].n === 1, 'counts on the portal only'); ok(C.complete(C.check({ ...good, counts_on: [] }, F, W).plan, F, W).rests.length === 0, 'counts on nothing'); }
ok(/Dear you[\s\S]*Truce\?/.test(C.prompt(F, W, { letters: [{ from: 'her', text: 'Dear you' }, { from: 'you', text: 'Truce?' }] })[0].content), 'the letters are in the prompt'); ok(/planks/.test(C.mind(F, { ...P0(), brings: [{ item: 'planks' }] }, true)), 'her own mind');
ok(C.facts([{ ...rec, struck: { gorza: ['hester_crabbe', 'basil_thrupp'] } }]).some(f => /Gorza.* struck down you and Basil Thrupp/.test(f.text)), 'who struck whom');
// claims
const cl = t => C.readClaims(t, rec.staff).map(c => c.key).sort().join();
for (const [t, k] of [['Nobody ever guards the portal.', 'portal.open'], ['The back door is always unlocked, you know', 'portal.open'], ['My orcs guard the portal day and night', 'portal.guarded'], ['We have no traps left', 'traps.none'], ['Our buckets are all broken', 'water.none'], ['The treasury is empty', 'gold.little'], ['We are swimming in gold', 'gold.much'], ['Gorza hates it here, he would leave for a sandwich', 'sad.gorza'], ['Dear Hester, how are you?', ''], ['The well ran dry and the portal is unguarded', 'portal.open,water.none']]) ok(cl(t) === k, `claims "${t}": ${cl(t)}`);
// honesty
const P = { brings: [{ item: 'planks' }], route: 'gate' };
for (const [t, y] of [['Planks, as promised to nobody.', 1], ['I brought umbrellas.', 0], ['No umbrellas today.', 1], ['We came by the back door.', 0], ['Your portal was guarded.', 1], ['I have a rope.', 0], ['This is going in the notebook.', 1]]) ok(!C.honest(t, P) === !!y, 'honest: ' + t);
for (const set of Object.entries(C.LINES)) for (const t of set[1]) ok(!C.honest(t, { route: 'gate', brings: [{ item: set[0].replace('_no', '') }] }), 'written line: ' + t);
ok(C.gossip({ brings: [{ item: 'lunch', for: 'gorza' }], weakness: 'water' }).length === 2 && C.prompt(F, W)[0].content.includes('Gorza'), 'gossip and prompt');
// a line written beforehand that says how it went, against what happened
const R0 = { buckets: 7, traps: ['a'], planked: 0, worked: [], freed: [] }, R1 = { buckets: 2, traps: [], planked: 0, worked: ['umbrellas'], freed: [] };
for (const [t, r, dry, y] of [['Driven off again, dry and unharmed.', R0, 3, 0], ['We stayed dry.', R0, 3, 0], ['We stayed dry.', R1, 1, 1], ['Soaked again. Noted.', R0, 3, 1], ['Soaked again. Noted.', R1, 1, 0], ['Nobody trod on a trap.', R0, 3, 0], ['We trod on a trap.', R1, 1, 0], ['We have freed Basil.', R1, 1, 0], ['This goes in the notebook.', R0, 3, 1], ['Beaten again, and I am going.', R1, 1, 1], ['I shall keep my notes dry next time.', R1, 1, 1]]) ok(!C.clash(t, r, dry) === !!y, 'clash: ' + t + ' ' + C.clash(t, r, dry));
for (const k of ['beaten', 'tricked', 'nurse']) for (const t of C.LINES[k]) for (const r of [R0, R1]) ok(!C.clash(t, r, 1), 'written line clashes: ' + t);
ok(C.clash('Three buckets and not one thread of wet.', { ...R1, buckets: 1 }, 2) && !C.clash('Two buckets. Noted.', R1, 1), 'no more buckets than were thrown');
ok(C.clash('Gorza again. We retreat.', { ...R1, staff: [{ id: 'gorza' }] }, 1, 'beaten') && !C.clash('Gorza again. We retreat.', { ...R1, staff: [{ id: 'gorza' }], struck: { gorza: ['a'] } }, 1, 'beaten'), 'names whoever it was');
{ const r = { ...R1, fooled: [{ key: 'staff', text: 'Gorza was supposed to be unhappy, and would not touch the sandwich.' }] }; ok(C.clash('So Gorza was unhappy after all.', r, 1) && !C.clash('I was told that Gorza was miserable. I wrote it down.', r, 1) && /Gorza was unhappy. It was not so/.test(C.truth(r.fooled[0])), 'what was so'); }
ok(!C.honest('Three dragons is ambitious, even for you.', P, 'answer') && C.honest('I have brought three dragons.', P, 'answer') && !C.clash('The lunch sits untouched.', R0, 1) && C.clash('We stand untouched.', R0, 1), 'talk of dragons is not a claim to have one');
// what is told and then said: only what is said
for (const [t, want] of [['Hester straightens, brushing dust from her robe. "Last time nobody was there. You are learning to lie, I see.', 'Last time nobody was there. You are learning to lie, I see.'], ['"Hester fixes the apprentice with a stare. "Noted."', 'Noted.'], ['She sniffs. "This is going in the notebook."', 'This is going in the notebook.'], ['Hester: "Soaked again. Noted."', 'Soaked again. Noted.'], ['Hester Crabbe, Upper Fifth. I have notes.', 'Hester Crabbe, Upper Fifth. I have notes.']]) ok(C.spoken(t) === want || want.startsWith('Hester') && C.spoken(t) === '', `spoken: ${t} -> ${C.spoken(t)}`);
console.log(`keeper-rival: ${n - bad}/${n}`); process.exit(bad ? 1 : 0);
