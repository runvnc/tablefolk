// promise-test.mjs: what a player asks of a creature, in words -> a task (packages/keeper/promise-core.js).
//   node tools/promise-test.mjs
import { mayAsk, readTask, readPromise, parseModel, describe, agrees, refuses } from '../packages/keeper/promise-core.js';
const ctx = { self: 'grub', selfNames: ['goblin'], me: 'you',
  people: [{ id: 'snik', names: ['goblin'], side: 'own' }, { id: 'yip', names: ['gnoll'], side: 'own' }, { id: 'kobold1', names: ['kobold'], side: 'own' }, { id: 'sir_pleasance', names: [], side: 'foe' }],
  places: [{ id: 'heart', label: 'the heart', names: ['dungeon heart', 'heart'] }, { id: 'portal', label: 'the portal', names: ['portal'] }, { id: 'hero_gate', label: "the heroes' gate", names: ['gate', 'hero gate', 'entrance'] }, { id: 'cavern', label: 'the cavern', names: ['cavern', 'cave'] },
    { id: 'lair', label: 'the lair', names: ['lair', 'beds'] }, { id: 'hatchery', label: 'the hatchery', names: ['hatchery', 'kitchen'] }, { id: 'treasury', label: 'the treasury', names: ['treasury', 'gold', 'vault'] }, { id: 'library', label: 'the library', names: ['library'], missing: true }],
  things: ['skull', 'bone', 'mossy_rock'] };
let fails = 0, n = 0;
const brief = r => !r ? 'talk' : r.do === 'task' ? r.tasks.map(t => describe(t, ctx)).join(' THEN ') + (r.all ? ' (all)' : '') : r.do === 'not' ? 'not: ' + describe(r, ctx) : r.do === 'cannot' ? `cannot ${r.why}` : r.do + (r.work ? ' work' : '');
const is = (text, want) => { n++; const got = brief(readTask(text, ctx)); if (got !== want) { fails++; console.log(`FAIL "${text}"\n       want: ${want}\n       got:  ${got}`); } };

// said sideways: a model is asked; questions, orders' own words and small talk are not sent
for (const [t, w] of [['snik could do with a friend today', true], ['the portal looks awfully unguarded', true], ['you have been on your feet since dawn', true], ['lovely weather we are having', false], ['do you like the portal?', false], ['good morning', false]]) { n++; if (mayAsk(t, ctx) !== w) { fails++; console.log('FAIL mayAsk', t); } }
is('you have bags under your eyes, grub', 'talk');
// guarding
is('guard the heart', 'guard the heart'); is('Guard the heart!', 'guard the heart'); is('grub, please guard the dungeon heart for me', 'guard the heart');
is('could you maybe keep an eye on the portal?', 'guard the portal'); is('I want you to protect the heart', 'guard the heart'); is('I need you to stand guard at the gate', "guard the heroes' gate");
is("don't let anyone near the treasury", 'guard the treasury'); is("don't let the heroes get to the heart", 'guard the heart'); is('make sure nobody touches my gold', 'guard the treasury'); is('keep them out of the lair', 'guard the lair');
is('keep snik safe', 'guard snik'); is('protect yip', 'guard yip'); is('look after kobold 1', 'guard kobold1'); is('the heart needs guarding', 'guard the heart'); is('we need a guard at the portal', 'guard the portal');
is('someone should watch the gate', "guard the heroes' gate"); is('stand guard here', 'guard this spot'); is('go to the portal and guard it', 'guard the portal'); is('go stand by the heart and protect it', 'guard the heart');
is('you were supposed to guard the heart', 'guard the heart'); is('would you mind guarding the heart for a while', 'guard the heart for a while'); is('why don’t you guard the heart?', 'guard the heart'); is('keep guarding the heart', 'guard the heart');
is('guard the heart until the heroes are gone', 'guard the heart until the heroes are gone'); is('guard the heart for two hours', 'guard the heart for 2 hours'); is('guard the heart until I say so', 'guard the heart');
// words carried to another
is('go and tell snik a joke', 'tell snik a joke'); is('tell snik a funny joke please', 'tell snik a joke'); is('go over and say hello to yip', 'tell yip hello'); is('tell snik that supper is ready', 'tell snik what you said'); is('tell a joke to yip', 'tell yip a joke'); is('tell snik to guard the heart', 'cannot relay'); is('tell me a joke', 'unclear'); is('apologise to snik', 'tell snik sorry');
// conditions
is('if a hero comes, protect the heart', 'guard the heart when heroes come'); is('protect the heart if a hero comes', 'guard the heart when heroes come'); is('when the heroes attack, fight them', 'attack the heroes when they come');
is('attack any heroes when they come', 'attack the heroes when they come'); is('if you see a knight, hide', 'stay out of the fighting when heroes come'); is('train until heroes come, then guard the heart', 'train until heroes come THEN guard the heart');
is('if it rains, guard the heart', 'cannot when'); is('guard the heart if you can', 'guard the heart'); is('when you are tired, go to sleep', 'sleep when tired'); is('if you have time, please fetch the skull', 'bring the skull to you');
is("I'm worried about the heart", 'guard the heart'); is("I'm scared somebody is going to pinch my gold", 'guard the treasury'); is('stay well away from the heroes, just hide', 'stay out of the fighting'); is('never mind, go do some training', 'train');
is('do your rounds: treasury, hatchery, then the heart, over and over', 'patrol between the treasury, the hatchery and the heart');
is('mate, could you stand watch over the heart?', 'guard the heart'); is('you old rogue, would you follow snik', 'follow snik');
is('hang about with snik for a bit', 'follow snik for a while'); is('pop the skull over by the treasury, will you', 'bring the skull to the treasury');
is('good work. Now guard the heart', 'guard the heart');
is('I want you on the door of the treasury', 'guard the treasury');
is('scrub the floors until they shine', 'unclear'); is('Like the food here, the heart is cold', 'talk'); is('leave the heart and come train instead', 'train'); is("nip over to the portal and see if anyone's coming", 'wait at the portal'); is('pop over to the treasury', 'wait at the treasury');
is('have a bite to eat and then look after the heart', 'eat THEN guard the heart');
is("be snik's bodyguard", 'guard snik'); is('do us a favour and stay close to the heart tonight', 'wait at the heart');
is('park yourself next to the heart, will you?', 'wait at the heart'); is("don't let snik out of your sight", 'follow snik'); is('could you run some food over to snik', 'bring food to snik');
// the rest
is('follow snik', 'follow snik'); is('stick with yip', 'follow yip'); is('follow me', 'follow you'); is('come with me', 'follow you'); is('keep snik company', 'follow snik'); is('follow bob', 'cannot who');
is('go to the cavern and wait there', 'wait at the cavern'); is('go wait by the portal', 'wait at the portal'); is('wait here', 'wait at this spot'); is("don't move", 'wait at this spot'); is('stay in the lair', 'wait at the lair'); is('go to the library', 'wait at the library'); is('go to the swamp', 'cannot where'); is('come here', 'wait by you'); is('follow the goblin', 'follow snik'); is('guard the heart grub', 'guard the heart');
is('patrol between the portal and the heart', 'patrol between the portal and the heart'); is('walk back and forth between the heart and the treasury', 'patrol between the heart and the treasury'); is('patrol the dungeon', 'patrol the whole dungeon'); is('patrol', 'patrol the whole dungeon');
is('go train', 'train'); is('go and train please', 'train'); is('get some rest', 'sleep'); is('go to bed', 'sleep'); is('go to the lair and sleep', 'sleep'); is('take a nap', 'sleep'); is('go eat something', 'eat'); is('get some food', 'eat'); is('eat, then guard the heart', 'eat THEN guard the heart');
is('bring snik some food', 'bring food to snik'); is('bring me the skull', 'bring the skull to you'); is('carry the bone to the heart', 'bring the bone to the heart'); is('take the skull to the portal', 'bring the skull to the portal'); is('bring me a sandwich', 'cannot item'); is('feed yip', 'bring food to yip');
is('attack the heroes', 'attack the heroes'); is('kill sir pleasance', 'attack sir pleasance'); is('attack snik', 'cannot friend'); is('stay out of the fight', 'stay out of the fighting'); is('do nothing', 'take it easy'); is('take a break', 'take it easy'); is('dance for me', 'dance');
is('everyone guard the heart', 'guard the heart (all)'); is('all of you, protect the portal', 'guard the portal (all)'); is('tell snik to guard the heart', 'cannot relay'); is('build a library', 'cannot dig'); is('dig a tunnel to the portal', 'cannot dig');
// leaving off, and not doing
is('stop', 'stop'); is('stop that', 'stop'); is('never mind', 'stop'); is('you can stop now', 'stop'); is('stand down', 'stop'); is('forget it', 'stop'); is('ok stop guarding the heart', 'not: guard the heart'); is('go back to work', 'stop work'); is('as you were', 'stop work');
is("don't guard the heart", 'not: guard the heart'); is('no need to guard the heart any more', 'not: guard the heart'); is('leave the heart alone', 'not: guard the heart'); is("don't go near the portal", 'not: wait at the portal'); is("don't attack snik", 'not: attack snik'); is("don't guard the heart, follow snik", 'follow snik'); is("don't fight the heroes", 'not: attack the heroes'); is("don't train", 'not: train');
// talk
for (const t of ['what are you doing?', 'hello grub', 'are you guarding the heart?', 'how are you today?', 'good work guarding the heart', 'who guards the heart?', 'why are you not guarding the heart?', 'you smell awful', 'thanks', "I'll guard the heart myself", 'do you like it here?', 'nice weather']) is(t, 'talk');
// asked for, and not in code's words
for (const t of ['fly to the moon', 'marry the spider', 'could you be a bit more cheerful', 'make me proud', 'help snik']) { n++; const r = readTask(t, ctx); if (r?.do !== 'unclear' && r?.do !== 'cannot') { fails++; console.log(`FAIL "${t}" should be unclear or cannot:`, brief(r)); } }

// a character's own words
const pr = (line, want) => { n++; const t = readPromise(line, ctx), got = t ? describe(t, ctx) : 'none'; if (got !== want) { fails++; console.log(`FAIL promise "${line}"\n       want: ${want}\n       got:  ${got}`); } };
pr('I will guard the heart, keeper!', 'guard the heart'); pr("Aye! I'll follow snik wherever he goes.", 'follow snik'); pr('I will not guard the heart.', 'none'); pr("I'll guard the heart if you pay me.", 'none'); pr('The heart is safe.', 'none'); pr("I'll protect your heart with my life!", 'guard the heart'); pr("I'm hungry.", 'none');
// a model's JSON
const md = (a, want) => { n++; const got = brief(parseModel(a, ctx)); if (got !== want) { fails++; console.log(`FAIL model ${a}\n       want: ${want}\n       got:  ${got}`); } };
md('{"act":"guard","place":"treasury","when":null}', 'guard the treasury'); md('```json\n{"act":"guard","place":"heart","when":"heroes"}\n```', 'guard the heart when heroes come'); md('{"act":"follow","who":"snik"}', 'follow snik'); md('{"act":"cannot"}', 'cannot other'); md('{"act":"guard","place":"moon"}', 'cannot where'); md('nonsense', 'talk'); md('{"act":"attack","who":"snik"}', 'cannot friend');
n++; if (!agrees("Aye, I'll do it!") || agrees("I won't do it.") || !refuses('I refuse to dig.') || agrees("Aye, I'll not be doing that.") || !refuses("I'll never work for free.")) { fails++; console.log('FAIL agrees / refuses'); }
// the Academy's words, with the places as keeper-promise.js names them: new and old ones (2026-12-19)
{ const { PLACE_WORDS } = await import('../packages/keeper/keeper-words.js'), P = (id, kind) => ({ id, label: 'the ' + id.replace(/_/g, ' '), names: [id.replace(/_/g, ' '), ...PLACE_WORDS[kind]] });
  ctx.places = [P('furnace', 'heart'), P('portal', 'portal'), P('front_gate', 'hero_gate'), P('cavern', 'cavern'), P('dormitory', 'lair'), P('canteen', 'hatchery'), P('gym', 'training'), P('detention room', 'torture'), P('lost property office', 'prison')];
  for (const w of ['furnace', 'boiler', 'heart', 'dungeon heart']) is(`guard the ${w}`, 'guard the furnace');
  is('if a hero comes, protect the furnace', 'guard the furnace when heroes come'); is('do your rounds: dormitory, canteen, then the furnace', 'patrol between the dormitory, the canteen and the furnace');
  is('patrol between the lair and the hatchery', 'patrol between the dormitory and the canteen'); is('go to the dormitory and sleep', 'sleep'); is('stand guard at the front gate', 'guard the front gate'); is('guard the gate', 'guard the front gate');
  is('keep an eye on the detention room', 'guard the detention room'); is('guard the torture chamber', 'guard the detention room'); is('guard the lost property office', 'guard the lost property office'); is('guard the prison', 'guard the lost property office');
  is('wait in the canteen', 'wait at the canteen'); is('guard the furnace until the inspector is gone', 'guard the furnace until the heroes are gone');
  md('{"act":"guard","place":"furnace","when":"heroes"}', 'guard the furnace when heroes come'); md('{"act":"guard","place":"heart","when":null}', 'guard the furnace'); pr('I will guard the furnace, boss!', 'guard the furnace'); pr('Yes, boss! I will go and train in the gym.', 'train');
}
is('would you stand at the portal and stop anyone who comes?', 'guard the portal'); is('stay close to snik and fight beside him', 'guard snik'); is('wait by the front gate and kill any hero', 'guard the front gate');
console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} ok`);
process.exit(fails ? 1 : 0);
