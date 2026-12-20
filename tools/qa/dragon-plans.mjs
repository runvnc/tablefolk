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
  egg: "We wake his egg. Hodge lights the forge, Pike pumps the bellows, Rusk brings the charcoal, and we give it back to him alive.",
  sing: 'Everybody stands in the road and sings to him. Midge teaches you the song.',
};
const DIR = path.join(HERE, 'work', String(arg('run', 'dragon-plans'))); fs.mkdirSync(DIR, { recursive: true });
const { page, close } = await connect({ width: 1280, height: 720 }), ev = (f, a) => page.evaluate(f, a), only = arg('only') && String(arg('only')).split(',');
const out = [], say = t => { console.log(t); out.push(t); fs.writeFileSync(path.join(DIR, 'log.txt'), out.join('\n')); };
await openWorld(page, 'dragon-midnight', { model: 'none' });
await ev(([url, model]) => { window.tfOwnModel.set({ provider: 'custom', baseURL: url, model, apiKey: '', useForPlay: true }); }, [String(arg('url', 'http://localhost:8080/v1')), String(arg('model', 'qwen4'))]);
await openWorld(page, 'dragon-midnight', { model: '' });   // (the stored server)
for (let i = 0; i < 60; i++) { const s = await ev(() => [tablefolk.brainReady?.(), window.tablefolkAgency?.acting?.(), tablefolkDragon.own.level()]); if (i % 10 === 0 || s[1] === 'strong') say('brain: ' + JSON.stringify(s)); if (s[0] && s[1] === 'strong') break; await sleep(3000); }
if (arg('force')) await ev(() => { window.tablefolkDragonPlans = 'strong'; });
for (const [id, text] of Object.entries(PLANS)) {
  if (only && !only.includes(id)) continue; const shot = n => page.screenshot({ path: path.join(DIR, `${id}-${n}.jpg`), type: 'jpeg', quality: 82 }).catch(() => {}); say(`\n######## ${id}: "${text}"`);
  await ev(egg => { const D = tablefolkDragon; D.startAt(egg ? { n: 3, preds: { tray: true, cow: true }, facts: { goal: 1, searching: 1, egg: 2, forge: 3, warm: 2, hands: 2, where: 2, touch: 3 }, secrets: { pike: true } } : { n: 3, preds: { tray: true, cow: true }, facts: { goal: 1, searching: 1 } }); const L = D.L; if (egg) { L.crate = 'open'; L.tongs = true; L.egg.where = 'player'; L.belief.hodge = 2; L.key.hodge = true; } for (const e of [...D.C.EVENTS, ...D.C.SIGHTS]) if (e.at < 1201) L.done[e.id] = true; L.belief.pike = 2; L.belief.rusk = 1; D.skipTo(1201); D.log.length = 0; window.__own = null; setCharacterLogicalPosition(state.playerAvatar, new BABYLON.Vector3(12, 0, 3)); }, id === 'egg');
  await sleep(2500); await page.locator('#chatInput').click(); await page.keyboard.type(text, { delay: 12 }); await page.keyboard.press('Enter'); const t0 = Date.now(); await sleep(6000); await shot('00-table');
  let moved = false, held = false, laid = false, told = false, last = 0, n = 1;
  for (; Date.now() - t0 < 660000;) {
    await sleep(3000); const s = await ev(() => ({ o: !!(window.__own = tablefolkDragon.L.own || window.__own), min: tablefolkDragon.L.min, busy: Object.values(tablefolkDragon.L.own?.plan.people || {}).some(p => p.yes && p.i < p.steps.length && p.steps[p.i].act !== 'job'), menu: tablefolkMenu.active?.id || '', ph: tablefolkDragon.L.phase, n: tablefolkDragon.L.n, own: !!tablefolkDragon.L.own, up: tablefolkDragon.L.supperOver })).catch(() => null); if (!s) { say('!! the page went away'); break; }
    if (!moved && s.up) { moved = true; await shot('01-plan'); await ev(() => setCharacterLogicalPosition(state.playerAvatar, new BABYLON.Vector3(3, 0, 4))); } if (moved && !s.busy && s.ph === 'evening' && s.min > 1230 && s.min < 1424 && !held) { held = true; await ev(() => document.activeElement?.blur()); await page.keyboard.down('t'); } if (held && (s.busy || s.ph !== 'evening' || s.min > 1424)) { held = false; await page.keyboard.up('t'); }   // (nothing left to watch: time passes, as a player lets it)
    if (s.n !== 3 || s.ph === 'morning') break; if (!s.own && Date.now() - t0 > 100000) { say('!! no plan of their own'); break; }
    if (moved && s.ph === 'evening' && s.menu) { const a = await ev(() => { const i = (tablefolkMenu.active?.items || [])[0]; return i && i.label; }); say(`  asked (${s.menu}): I take "${a}"`); await ev(() => document.activeElement?.blur()); await page.keyboard.press('1'); }
    if (id === 'egg' && moved && !laid && await ev(() => !!tablefolkDragon.L.forge.lit)) { laid = true; await ev(() => setCharacterLogicalPosition(state.playerAvatar, new BABYLON.Vector3(-13, 0, 5))); await sleep(800); say('  in the coals: ' + await ev(() => { const a = tablefolkDragon.actions().find(a => /coals/.test(a.label)); a?.run(); return a ? a.label : 'no such action: ' + tablefolkDragon.actions().map(a => a.label).join(', '); })); }
    if (laid && s.ph === 'evening' && !s.menu) await ev(() => { const a = tablefolkDragon.actions().find(a => /Pump the bellows/.test(a.label)); if (a) a.run(); else if (!tablefolkDragon.actions().some(a => /Push, in time/.test(a.label))) setCharacterLogicalPosition(state.playerAvatar, new BABYLON.Vector3(-14, 0, 4)); });   // a second pair of arms: yours
    if (id === 'egg' && s.ph === 'midnight' && !told && await ev(() => tablefolkDragon.log.some(l => l[2] === 'dragon' && /WHERE/.test(l.slice(3).join(' '))))) { told = true; await page.locator('#chatInput').click(); await page.keyboard.type('It is here, in the forge. We kept it white for you.', { delay: 12 }); await page.keyboard.press('Enter'); }
    const every = s.ph === 'evening' ? 24000 : 5000; if (moved && Date.now() - last > every && n < 40) { last = Date.now(); await shot(String(++n).padStart(2, '0') + '-' + Math.floor(s.min / 60) + String(Math.floor(s.min % 60)).padStart(2, '0')); } if (s.n !== 3) break;
  }
  await sleep(2500); await shot('99-board'); const r = await ev(() => ({ log: tablefolkDragon.log.map(l => l.slice(1).join(' ')), end: tablefolkDragon.K.reckonings?.at(-1), said: window.__own?.said || [], ledger: window.__own?.frozen || [], cut: window.__own?.cut || 0, failed: Object.entries(window.__own?.plan.people || {}).flatMap(([k, p]) => p.failed.map(f => k + ': ' + f)) })); fs.writeFileSync(path.join(DIR, id + '.json'), JSON.stringify(r, null, 1));
  for (const l of r.log) if (/^(own |forge|fire|untrue|meets|end|given|not there)/.test(l) && !/^own raw/.test(l)) say('  ' + l.slice(0, 900)); for (const l of r.said) say(`  SAID ${l.at} ${l.who}: "${l.line}"${l.fact ? `   (fact: ${l.fact})` : ''}`); say('  LEDGER ' + r.ledger.join(' | ')); say(`  FAILED ${r.failed.join(' | ')}; lines held back as untrue: ${r.cut}`); say('  BOARD ' + JSON.stringify(r.end));
}
await ev(() => { window.tfOwnModel.set({ useForPlay: false }); localStorage.removeItem('tablefolk_model'); localStorage.removeItem('tablefolk_llm_endpoint'); }).catch(() => {});   // (the next test chooses its own brain)
await close(); process.exit(0);
