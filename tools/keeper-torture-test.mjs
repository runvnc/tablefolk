// keeper-torture-test.mjs: the torture chamber's rules (packages/keeper/keeper-torture.js) in Node.
//   node tools/keeper-torture-test.mjs
import { tacticOf, makeSubject, session, secretsFor, TOO_DARK } from '../packages/keeper/keeper-torture.js';
let fails = 0; const ok = (n, c, i = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, i ? '- ' + i : ''); };
const seq = vals => { let i = 0; return () => vals[i++ % vals.length]; };
const T = { 'Talk, or another turn on the rack.': 'threaten', 'I will give you gold if you tell me.': 'bribe', 'You are the bravest knight I have seen.': 'flatter', 'Why die for a lord who left you here?': 'reason', 'Pathetic. Look at that moustache.': 'mock', 'Here, have some water.': 'kind', 'When is the next raid?': 'ask', 'hmm': null };
Object.assign(T, { 'Tell me where Sir Pleasance is hiding and you can have a warm bed and a pie.': 'bribe', 'The pie is here. Steak and ale, still warm. One little fact and it is yours.': 'bribe',
  'I will give you a good kick, again and again': 'threaten', 'Whose sword is this?': 'ask' });
for (const [w, t] of Object.entries(T)) ok(`tactic: "${w}" -> ${t}`, tacticOf(w) === t, String(tacticOf(w)));
// the weakness breaks a hero far sooner than the dislike
const runs = (weak, words) => { const s = makeSubject({ kind: 'adventurer', rand: seq([.5]) }); s.weak = weak; let n = 0; while (!s.broke && n < 40) { session(s, { words, rand: seq([.5]) }); n++; } return n; };
const byWeak = runs('bribe', 'I will give you gold'), byNothing = runs('bribe', ''), byDislike = runs('bribe', 'You are so brave');
ok('the weakness breaks a hero sooner than silence', byWeak < byNothing, `${byWeak} vs ${byNothing} sessions`);
ok('the dislike steels them (never breaks in 40)', byDislike >= 40, `${byDislike}`);
// broken, then won over (low faith); a knight's faith holds unless bribed or treated kindly at the end
const a = makeSubject({ kind: 'adventurer', rand: seq([.5]) }); let conv = false; for (let i = 0; i < 30 && !conv; i++) conv = session(a, { rand: seq([.5]) }).converted;
ok('an adventurer (faith 35) is won over once worn down', conv && a.broke, `resist ${a.resist}`);
const k = makeSubject({ kind: 'knight', rand: seq([.5]) }); let kc = false; for (let i = 0; i < 30; i++) kc = session(k, { rand: seq([.5]) }).converted || kc;
ok('a knight (faith 80) breaks but is not won over by the rack alone', k.broke && !kc);
let kk = false; for (let i = 0; i < 3 && !kk; i++) kk = session(k, { words: 'Here, rest, have some water', rand: seq([.5]) }).converted;
ok('...but kindness at the end wins him', kk);
const c = makeSubject({ kind: 'goblin', hero: false }); const r = session(c, {});
ok('your own creature never breaks or converts', !r.broke && !r.converted && c.resist === 999);
const sec = secretsFor({ raidHour: 21, raidCount: 3, gem: { where: 'the west wall', x: 9, z: -3 }, lordName: 'Sir Pleasance' });
ok('secrets: a gem seam, the next raid, the lord\'s weakness, each with its effect', sec.length === 3 && sec[0].effect.reveal && sec[1].effect.warn.hour === 21 && /Sir Pleasance/.test(sec[2].fact));
ok('PG-13 check catches gore and passes slapstick', TOO_DARK.test('blood everywhere') && !TOO_DARK.test('No! Not the lute! Anything but the lute!'));
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
