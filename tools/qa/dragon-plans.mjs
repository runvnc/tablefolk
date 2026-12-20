// dragon-plans.mjs: plans in the player's own words, at the Dragon's supper, with a brain that can act (design/dragon-any-plan.md). Each
// is typed at table, the evening runs by itself, and the log keeps the plan as said, what code did, and what people said about it.
//   CDP_PORT=9241 node tools/qa/dragon-plans.mjs --url=http://localhost:8080/v1 --model=qwen4 [--only=beer,sell] [--run=dragon-plans]
import fs from 'node:fs';
import path from 'node:path';
import { HERE, arg, connect, openWorld, sleep } from './lib.mjs';
const PLANS = {
  beer: "We dig a ditch across the south road and fill it with Rusk's beer. He falls in, or he stops for a drink.",
  sell: 'Mr. Farthing sells him the village. He gets papers and everything, and then it is his own village and he will not burn it.',
  dead: 'We all hide and play dead. Put the lights out, lie down, and when he comes there is nobody here worth burning.',
  feast: 'We give him a feast on the green. Everything Rusk has, on a big table, and we bow to him and ask what is wrong.',
  sing: 'Everybody stands in the road and sings to him. Midge teaches you the song.',
};
const DIR = path.join(HERE, 'work', String(arg('run', 'dragon-plans'))); fs.mkdirSync(DIR, { recursive: true });
const { page, close } = await connect({ width: 1280, height: 720 }), ev = (f, a) => page.evaluate(f, a), only = arg('only') && String(arg('only')).split(',');
const out = [], say = t => { console.log(t); out.push(t); fs.writeFileSync(path.join(DIR, 'log.txt'), out.join('\n')); };
await openWorld(page, 'dragon-midnight', { model: 'none' });
await ev(([url, model]) => { window.tfOwnModel.set({ provider: 'custom', baseURL: url, model, apiKey: '', useForPlay: true }); }, [String(arg('url', 'http://localhost:8080/v1')), String(arg('model', 'qwen4'))]);
await openWorld(page, 'dragon-midnight', { model: 'none' });
for (let i = 0; i < 60; i++) { const s = await ev(() => [tablefolk.brainReady?.(), window.tablefolkAgency?.acting?.(), tablefolkDragon.own.level()]); if (i % 10 === 0 || s[1] === 'strong') say('brain: ' + JSON.stringify(s)); if (s[0] && s[1] === 'strong') break; await sleep(3000); }
if (arg('force')) await ev(() => { window.tablefolkDragonPlans = 'strong'; });
for (const [id, text] of Object.entries(PLANS)) {
  if (only && !only.includes(id)) continue; const shot = n => page.screenshot({ path: path.join(DIR, `${id}-${n}.jpg`), type: 'jpeg', quality: 82 }).catch(() => {}); say(`\n######## ${id}: "${text}"`);
  await ev(() => { const D = tablefolkDragon; D.startAt({ n: 3, preds: { tray: true, cow: true }, facts: { goal: 1, searching: 1 } }); const L = D.L; for (const e of [...D.C.EVENTS, ...D.C.SIGHTS]) if (e.at < 1201) L.done[e.id] = true; L.belief.pike = 2; L.belief.rusk = 1; D.skipTo(1201); D.log.length = 0; window.__own = null; setCharacterLogicalPosition(state.playerAvatar, new BABYLON.Vector3(12, 0, 3)); });
  await sleep(2500); await page.locator('#chatInput').click(); await page.keyboard.type(text, { delay: 12 }); await page.keyboard.press('Enter'); const t0 = Date.now(); await sleep(6000); await shot('00-table');
  let moved = false, last = 0, n = 1;
  for (; Date.now() - t0 < 560000;) {
    await sleep(3000); const s = await ev(() => ({ o: !!(window.__own = tablefolkDragon.L.own || window.__own), min: tablefolkDragon.L.min, ph: tablefolkDragon.L.phase, n: tablefolkDragon.L.n, own: !!tablefolkDragon.L.own, up: tablefolkDragon.L.supperOver })).catch(() => null); if (!s) { say('!! the page went away'); break; }
    if (!moved && s.up) { moved = true; await shot('01-plan'); await ev(() => setCharacterLogicalPosition(state.playerAvatar, new BABYLON.Vector3(3, 0, 4))); } if (!s.own && Date.now() - t0 > 100000) { say('!! no plan of their own'); break; }
    const every = s.ph === 'evening' ? 24000 : 5000; if (moved && Date.now() - last > every && n < 40) { last = Date.now(); await shot(String(++n).padStart(2, '0') + '-' + Math.floor(s.min / 60) + String(Math.floor(s.min % 60)).padStart(2, '0')); } if (s.n !== 3) break;
  }
  await sleep(2500); await shot('99-board'); const r = await ev(() => ({ log: tablefolkDragon.log.map(l => l.slice(1).join(' ')), end: tablefolkDragon.K.reckonings?.at(-1), said: window.__own?.said || [], ledger: window.__own?.frozen || [], cut: window.__own?.cut || 0, failed: Object.entries(window.__own?.plan.people || {}).flatMap(([k, p]) => p.failed.map(f => k + ': ' + f)) })); fs.writeFileSync(path.join(DIR, id + '.json'), JSON.stringify(r, null, 1));
  for (const l of r.log) if (/^(own |untrue|meets|end|given|not there)/.test(l) && !/^own raw/.test(l)) say('  ' + l.slice(0, 900)); for (const l of r.said) say(`  SAID ${l.at} ${l.who}: "${l.line}"${l.fact ? `   (fact: ${l.fact})` : ''}`); say('  LEDGER ' + r.ledger.join(' | ')); say(`  FAILED ${r.failed.join(' | ')}; lines held back as untrue: ${r.cut}`); say('  BOARD ' + JSON.stringify(r.end));
}
await ev(() => window.tfOwnModel.set({ useForPlay: false })).catch(() => {}); await close(); process.exit(0);
