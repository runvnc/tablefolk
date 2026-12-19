// dragon-words.mjs: recruiting in "The Dragon Comes at Midnight" in a player's own words, typed in the chat box; judged by what the
// game then holds (who joined, what plan), never by the words that come back. Each line starts from the same evening again.
//   CDP_PORT=9241 node tools/qa/dragon-words.mjs [--model=none|gemma4-e2b-litert] [--run=words]   (APPROVE_DOWNLOAD=1 on a rented machine only)
import fs from 'node:fs'; import path from 'node:path'; import { HERE, connect, openWorld, arg, sleep } from './lib.mjs';
const model = String(arg('model', 'none')), DIR = path.join(HERE, 'work', String(arg('run', 'words-' + model))); fs.mkdirSync(DIR, { recursive: true });
const { page, close } = await connect({ width: 1280, height: 720 }), ev = (f, a) => page.evaluate(f, a), t0 = Date.now(); await openWorld(page, 'dragon-midnight', { model, timeout: 120000 });
if (model !== 'none') for (;;) { const r = await ev(() => ({ ready: !!tablefolk.brainReady?.(), asks: document.getElementById('modelConsent') && !document.getElementById('modelConsent').hidden })); if (r.ready) break; if (r.asks) { if (process.env.APPROVE_DOWNLOAD !== '1') throw new Error('it wants to download the model: not approved'); await ev(() => document.getElementById('approveModelDownload')?.click()); } if (Date.now() - t0 > 400000) throw new Error('the model did not load'); await sleep(1000); }
console.log('ready', Math.round((Date.now() - t0) / 1000), 's', await ev(() => JSON.stringify(window.tablefolkBrainInfo?.() || {}).slice(0, 200)));
const K = { n: 4, preds: { tray: true, cow: true }, facts: { goal: 1, searching: 1, egg: 2, forge: 3, warm: 2, hands: 2 } };
const J = p => `L.crew.${p}`, plan = p => `L.plan==='${p}'`;
// [who, state before, words, what must hold after]
const T = [
  ['pike', { b: 2 }, "Right, how about we give that beast a proper hiding with the big crossbow?", plan('fight')],
  ['pike', { b: 2 }, "If everything here was sopping, he couldn't set light to it, could he?", plan('water')],
  ['pike', { b: 2 }, "What if the little one came out of its shell before he gets here?", plan('hatch')],
  ['pike', { b: 0 }, "Come with me to the green and man the weapon!", '!L.plan && !L.crew.pike'],
  ['pike', { b: 0 }, "Listen, in a few minutes Rusk drops all his crockery", 'L.told.pike && L.told.pike.tray'],
  ['rusk', { plan: 'water', b: 2 }, "Grab a pail, old man, we're wetting the roofs", J('rusk')],
  ['rusk', { plan: 'fight', b: 2 }, "Could you lend us your back for an hour? She's heavy", J('rusk')],
  ['rusk', { plan: 'hatch', b: 2 }, "I want you working that big leather blower all night", J('rusk')],
  ['hodge', { plan: 'fight', b: 2 }, "We're going to want something sharp to shoot at him, can you knock one up?", J('hodge')],
  ['hodge', { plan: 'water', b: 2 }, "Muck in with the rest of us, would you?", J('hodge')],
  ['hodge', { plan: 'fight', b: 0 }, "Make me a bolt now", '!L.crew.hodge'],
  ['hodge', { b: 0 }, "It's all right. My own fingers never stopped trembling after the war either. Let me hold the hammer for you", 'L.key.hodge'],
  ['midge', { plan: 'water' }, "Want a proper job? Keep the buckets coming", J('midge')],
  ['midge', { plan: 'hatch' }, "Somebody has to keep the egg company. I thought of you", J('midge')],
  ['farthing', { farthing: 1 }, "Stand with us tonight and nobody hands you over to that duchess, I promise", 'L.farthingIn'],
  ['midge', { plan: 'water' }, "What's your favourite colour?", '!L.crew.midge']];
// (a second batch, written after the first had been learnt from)
const T2 = [
  ['hodge', { b: 0 }, "You've got the shakes, haven't you? No shame in it. I'll be your grip tonight", 'L.key.hodge'],
  ['hodge', { plan: 'water', b: 2 }, "All hands on deck, smith. That means you too", J('hodge')],
  ['hodge', { plan: 'hatch', b: 2 }, "Get that furnace of yours roaring for us, please", J('hodge')],
  ['farthing', { farthing: 1 }, "Throw your lot in with us and I'll see you get a fair hearing in this village", 'L.farthingIn'],
  ['pike', { b: 2 }, "I say we stick a dirty great arrow in him", plan('fight')],
  ['pike', { b: 2 }, "Could we drench the thatch before he turns up?", plan('water')],
  ['pike', { b: 2 }, "No fighting. Let's give him back his child, alive and hatched", plan('hatch')],
  ['rusk', { plan: 'fight', b: 2 }, "Fancy a bit of pulling? The Captain's already out there", J('rusk')],
  ['rusk', { plan: 'water', b: 0 }, "Oi, get hauling water, now", '!L.crew.rusk'],
  ['rusk', { b: 0 }, "Your cow is about to wander in through the front, ten to seven, you'll see", 'L.told.rusk && L.told.rusk.cow'],
  ['midge', { plan: 'fight' }, "Hodge could use a small pair of steady hands. Yours, for instance", J('midge')],
  ['pike', { b: 0 }, "Lovely weather for the time of year", '!L.plan && !Object.keys(L.told.pike || {}).length']];
// (a third, written after the second had been learnt from, and not tuned to)
const T3 = [
  ['pike', { b: 2 }, "Wheel out the old girl and shoot him down", plan('fight')],
  ['pike', { b: 2 }, "We ought to fill every bucket and soak those straw roofs", plan('water')],
  ['pike', { b: 2 }, "I reckon the egg just needs a proper blaze under it. Let's wake the baby", plan('hatch')],
  ['pike', { b: 2 }, "I don't want anybody shooting at him", '!L.plan'],
  ['hodge', { plan: 'hatch', b: 2 }, "Would you light her up for me, as hot as she goes?", J('hodge')],
  ['hodge', { plan: 'fight', b: 2 }, "She's got nothing to fire. You're the only one who can fix that", J('hodge')],
  ['hodge', { b: 0 }, "I've seen you hide them under the apron. I could do the holding while you do the thinking", 'L.key.hodge'],
  ['rusk', { plan: 'fight', b: 2 }, "We need a strong fellow on the ropes", J('rusk')],
  ['rusk', { plan: 'hatch', b: 2 }, "How about you keep that fire breathing while I hold the tongs?", J('rusk')],
  ['midge', { plan: 'water' }, "Can you run about and tell us which roof is driest?", J('midge')],
  ['farthing', { farthing: 1 }, "Nobody here will sell you out. Give us a hand tonight", 'L.farthingIn'],
  ['rusk', { plan: 'water', b: 2 }, "What do you put in the herring?", '!L.crew.rusk']];
if (arg('set') === 'b') T.splice(0, T.length, ...T2);
// (the one request that missed in both batches, in four new wordings)
const T4 = [
  ['hodge', { plan: 'hatch', b: 2 }, "Any chance you'd get your fire going? Really going?", J('hodge')],
  ['hodge', { plan: 'hatch', b: 2 }, "We can't do it without your furnace", J('hodge')],
  ['hodge', { plan: 'hatch', b: 2 }, "Stoke it up, old man. White hot, if you can", J('hodge')],
  ['hodge', { plan: 'hatch', b: 2 }, "Has it always been this cold in here?", '!L.crew.hodge']];
if (arg('set') === 'd') T.splice(0, T.length, ...T4);
if (arg('set') === 'c') T.splice(0, T.length, ...T3);
let ok = 0; const rows = [];
for (const [who, b, words, want] of T) {
  await ev(([K, who, b]) => { const d = tablefolkDragon; d.startAt({ ...K, facts: { ...K.facts, ...(b.farthing ? { farthing: 2 } : {}) } }); const L = d.L; d.skipTo(b.plan ? 1245 : 1084); if (b.farthing) L.askedTomorrow = true; if (b.b !== undefined) L.belief[who] = b.b; if (b.plan) { d.C.setPlan(L, b.plan); L.slate = true; if (who !== 'pike') { L.belief.pike = 2; d.C.join(L, 'pike', b.plan); } if (b.plan === 'hatch') L.key.hodge = true; L.spoke = true; } }, [K, who, b]);
  await sleep(900); if (await ev(() => document.getElementById('dmCard').style.display === 'flex')) await page.keyboard.press('Enter'); await sleep(500);
  await ev(who => { const c = state.characters.find(c => c.id === who), me = state.playerAvatar, p = c.logicalPos || c.root.position, f = tablefolkDragon; for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [0, 2], [-2, 0]]) if (cellPassable(Math.round(p.x) + dx, Math.round(p.z) + dz, me) !== false) { setCharacterLogicalPosition(me, new BABYLON.Vector3(Math.round(p.x) + dx, 0, Math.round(p.z) + dz)); break; } if (who === 'hodge') for (const o of ['pike', 'rusk', 'farthing']) setCharacterLogicalPosition(state.characters.find(c => c.id === o), new BABYLON.Vector3(0, 0, o === 'pike' ? -8 : o === 'rusk' ? -6 : 10)); tablefolk.selectCharacter(c); }, who);
  await sleep(300); const t1 = Date.now(), from = await ev(() => tablefolkDragon.log.length); await page.click('#chatInput'); await page.keyboard.type(words, { delay: 6 }); await page.keyboard.press('Enter'); let got = false, said = [];
  const neg = want.startsWith('!L'); let late = 0; for (let i = 0; i < 60; i++) { await sleep(350); const r = await ev(([w, from]) => { const L = tablefolkDragon.L; return { ok: !!Function('L', 'return ' + w)(L), said: tablefolkDragon.log.slice(from).filter(x => x[2] === 'say').map(x => x[3] + ': ' + x[4]) }; }, [want, from]); said = r.said; got = r.ok; if (neg ? said.some(x => x.startsWith(who)) : got && said.length) break; if (said.some(x => x.startsWith(who)) && ++late > 5) break; }
  ok += got; const row = `${got ? 'ok  ' : 'FAIL'} ${((Date.now() - t1) / 1000).toFixed(1)}s ${who}: "${words}" -> ${(said.find(x => x.startsWith(who)) || '(nothing)').slice(0, 170)}`; rows.push(row); console.log(row); if (rows.length % 5 === 1) await page.screenshot({ path: path.join(DIR, rows.length + '.jpg'), type: 'jpeg', quality: 80 });
}
console.log(`${ok} of ${T.length}`); fs.writeFileSync(path.join(DIR, 'log.txt'), rows.join('\n') + `\n${ok} of ${T.length}`); await close(); process.exit(0);
