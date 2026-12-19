// keeper-promise-test.mjs: ask the Keeper's creatures for things in a player's own words, through the chat box, and watch
// what they then do: where each one is and what it is at, every second for a minute or more (packages/keeper/keeper-promise.js).
//   CDP_PORT=9242 node tools/browser-test/keeper-promise-test.mjs [--model=none|gemma4-e2b-litert] [--secs=65] [--only=2,5] [--out=file.json] [--shots=dir] [--extras]
// APPROVE_DOWNLOAD=1 lets it download the model (a rented machine only). Judged by position and state, never by the words it says. Prints one line a request and the count.
import fs from 'node:fs';
import { connect, openWorld, arg, sleep } from '../qa/lib.mjs';
const model = String(arg('model', 'none')), SECS = +arg('secs', 65), only = arg('only', '') ? String(arg('only')).split(',').map(Number) : null, OUT = String(arg('out', '')), SHOTS = String(arg('shots', ''));
const { page, close } = await connect({ width: 1280, height: 720 });
const ev = (f, a) => page.evaluate(f, a), errors = [];
page.on('console', m => { if (/\[promise\] (line not|model)|\[keeper\]|\[jobs\] urgent/.test(m.text()) && !/sounds/.test(m.text())) console.log('   console:', m.text().slice(0, 200)); });
const problems = await openWorld(page, 'keeper-lair', { model, timeout: 240000 });
page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
if (model !== 'none') { const t0 = Date.now(); for (;;) { const r = await ev(() => ({ ready: !!tablefolk.brainReady?.(), asks: document.getElementById('modelConsent') && !document.getElementById('modelConsent').hidden })); if (r.ready) break;
    if (r.asks) { if (process.env.APPROVE_DOWNLOAD !== '1') throw new Error('it wants to download the model; not approving (APPROVE_DOWNLOAD=1 on a rented machine only)'); await ev(() => document.getElementById('approveModelDownload')?.click()); } if (Date.now() - t0 > 600000) throw new Error('the model never loaded'); if ((Date.now() - t0) % 30000 < 5200) console.log('   waiting for the model', Math.round((Date.now() - t0) / 1000) + ' s', await ev(() => document.getElementById('brainStatus')?.textContent)); await sleep(5000); } console.log('model ready after', Math.round((Date.now() - t0) / 1000), 's'); }
// a dungeon some way along: the passages dug, five rooms, five creatures
await ev(async () => {
  const K = tablefolkKeeper, sq = (x0, x1, z0, z1) => { const o = []; for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) o.push({ x, z }); return o; };
  for (const [x, z] of [[-3, -6], [-4, -6], [-3, -5], [-4, -5], [0, -3], [0, -2], [1, -3], [1, -2]]) if (K.isRock(x, z)) K.dug(x, z);
  K.makeRoom('lair', sq(-13, -10, -9, -5)); K.makeRoom('hatchery', sq(-8, -6, -9, -7)); K.makeRoom('treasury', sq(-8, -6, -3, -1)); K.makeRoom('training', sq(-12, -10, -2, 0));
  K.mentor.skip?.(); tablefolkResources.set('gold', 150);
  for (const k of ['goblin', 'goblin', 'orc', 'gnoll', 'goblin']) await K.arrive(k);
});
await sleep(4000);
const cast = await ev(() => tablefolkKeeper.rules.list().map(c => c.id + ' (' + c.kind + ')').join(', ')); console.log('creatures:', cast);
if (!(await ev(() => tablefolkLive.on))) await ev(() => tablefolkLive.start());
const PLACES = { heart: [-2, 2, -8, -4], portal: [-2, 2, -1, 1], lair: [-13, -10, -9, -5], hatchery: [-8, -6, -9, -7], treasury: [-8, -6, -3, -1], training: [-12, -10, -2, 0] };
const inside = (p, q, pad = 1) => { const r = PLACES[p]; return q.x >= r[0] - pad && q.x <= r[1] + pad && q.z >= r[2] - pad && q.z <= r[3] + pad; };
const share = (ss, f) => ss.length ? ss.filter(f).length / ss.length : 0, late = ss => ss.slice(Math.floor(ss.length * .4));
const at = p => ss => share(late(ss), s => inside(p, s)) >= .85;
const same = ss => ss.length > 0 && new Set(ss.map(s => s.promise)).size === 1;   // (a refusal: what it had promised before stands)
const none = ss => !late(ss).some(s => s.promise);
const near = id => ss => share(late(ss), s => s.all[id] && Math.hypot(s.x - s.all[id].x, s.z - s.all[id].z) <= 3.2) >= .8;
const visits = (...ps) => ss => ps.every(p => ss.some(s => inside(p, s, .6)));
const raid = { heroes: 2 };
// groups run together (different creatures); [who, words, what should be seen, judge, options]
const GROUPS = [
  [['grub', 'Could you please guard the heart for me?', 'stands at the heart', at('heart')], ['gorza', 'keep an eye on the portal, would you', 'stands at the portal', at('portal')], ['snik', 'follow grub', 'stays by grub', near('grub')], ['yip', 'walk back and forth between the treasury and the lair', 'goes between both', visits('treasury', 'lair')]],
  [['grub', 'stop that', 'the guard duty ends, it leaves', ss => none(ss) && ss.some(s => !inside('heart', s))], ['gorza', 'never mind, go do some training', 'trains in the training room', ss => at('training')(ss)], ['snik', "don't follow grub any more", 'no promise left', none], ['yip', 'fly to the moon', 'a plain no, no new promise', same]],
  [['grub', "I'm scared somebody is going to pinch my gold", 'guards the treasury', at('treasury')], ['gorza', 'bring grub something to eat', 'takes food from the hatchery to grub', ss => ss.some(s => /takes food|bringing food/.test(s.doing)) && none(ss)], ['mogg', 'dig me a tunnel to the gate', 'a plain no: kobold work', none], ['snik', 'go and wait by the portal until I tell you otherwise', 'waits at the portal', at('portal')]],
  [['grub', 'fetch the skull and take it to the heart', 'the skull ends at the heart', ss => ss[ss.length - 1].skullAtHeart], ['gorza', 'attack snik', 'a plain no', none], ['mogg', 'have a lie down, you look tired', 'lies down in the lair', ss => ss.some(s => s.pose === 'lie' && inside('lair', s))], ['kobold1', 'kobold, go guard the treasury please', 'the kobold stands at the treasury', at('treasury')]],
  [['grub', 'if a hero comes, protect the heart', 'own life, then at the heart when they come', ss => { const r = ss.filter(s => s.heroes); return r.length > 5 && r.slice(Math.floor(r.length * .35)).every(s => inside('heart', s, 3) || /fighting/.test(s.doing)); }, raid], ['snik', 'stay well away from the heroes, just hide', 'never fights', ss => !ss.some(s => /^fighting/.test(s.doing)) && ss.some(s => /hiding/.test(s.doing))], ['mogg', 'attack the heroes the moment they show up', 'fights them', ss => ss.some(s => /^fighting/.test(s.doing))], ['kobold1', 'ok you can stop guarding now', 'no promise; back to kobold life', none]],
  [['grub', "don't guard the heart", 'no promise for it', ss => none(ss) && share(late(ss), s => inside('heart', s, 0)) < .6], ['snik', "don't let anyone near the hatchery", 'stands at the hatchery', at('hatchery')], ['gorza', 'protect mogg', 'stays by mogg', near('mogg')], ['mogg', 'what do you think of the food here?', 'talk: no new promise', same]],
  [['grub', 'guard the library', 'a plain no: none built', none], ['snik', 'could you look after the portal for an hour?', 'at the portal, done after about 30 s', ss => share(ss.filter(s => s.promise && s.t > 12), s => inside('portal', s)) >= .85 && !ss[ss.length - 1].promise], ['mogg', 'be a dear and dance for me', 'dances', ss => ss.some(s => /dance/.test(s.anim + s.doing))], ['gorza', 'make sure nobody touches the heart', 'stands at the heart', at('heart')]],
  // (words written after the code, to see how it does on what it was not made for)
  [['grub', 'mate, could you stand watch over the place where everyone sleeps?', 'stands at the lair', at('lair')], ['gorza', 'hang about with snik for a bit', 'stays by snik', near('snik')], ['snik', 'pop a bone over by the treasury, will you', 'a bone ends at the treasury', ss => ss.some(s => s.boneAtTreasury)], ['yip', 'do your rounds: lair, hatchery, then the heart, over and over', 'goes round all three', visits('lair', 'hatchery', 'heart')]],
  [['grub', 'go to the prison and wait there', 'a plain no: none built; the old promise stands', same], ['gorza', 'you ought to read some books for once', 'a plain no: cannot read', same], ['snik', "you're useless, get back to work", 'no promise', none], ['yip', 'kill snik for me', 'a plain no', same]],
  [['grub', 'have a bite to eat and then look after the heart', 'eats, then stands at the heart', ss => ss.some(s => /^eating/.test(s.doing)) && inside('heart', ss[ss.length - 1])], ['gorza', 'would you kindly wait beside the treasury till it gets dark', 'waits at the treasury', at('treasury')], ['snik', "what's your favourite food?", 'talk: no promise', none], ['kobold1', 'dig 2 squares of gold', 'a typed digging order still works: it digs, no promise', ss => none(ss) && ss.some(s => /dig/i.test(s.doing))]],
  // (a second batch written after the first was learnt from)
  [['grub', 'do us a favour and stay close to the heart tonight', 'stays at the heart', at('heart')], ['gorza', 'I want you on the door of the treasury', 'stands at the treasury', at('treasury')], ['snik', "be yip's bodyguard", 'stays by yip', near('yip')], ['mogg', "the hatchery looks a bit unprotected, don't you think?", 'a hint: guards it, or just talks (no promise)', ss => at('hatchery')(ss) || none(ss)]],
  [['grub', 'leave the heart and come train instead', 'trains', at('training')], ['gorza', "nip over to the portal and see if anyone's coming", 'goes to the portal and stays', at('portal')], ['mogg', 'scrub the floors until they shine', 'a plain no', same], ['kobold2', 'carry the skull to the lair please', 'the skull ends in the lair', ss => ss[ss.length - 1].skullAtLair]],
  // (a third, written after the second)
  [['grub', 'park yourself next to the heart, will you?', 'stays at the heart', at('heart')], ['gorza', "don't let mogg out of your sight", 'stays by mogg', near('mogg')], ['snik', 'could you run some food over to yip', 'takes food from the hatchery to yip', ss => ss.some(s => /food/.test(s.doing)) && !ss[ss.length - 1].promise], ['yip', 'you look peckish, go and eat', 'eats in the hatchery', ss => ss.some(s => /^eating/.test(s.doing))]],
  [['grub', 'change of plan, guard the lair instead', 'stands at the lair', at('lair')], ['mogg', 'make me a sandwich', 'a plain no, or food fetched', ss => same(ss) || ss.some(s => /food/.test(s.doing))], ['kobold1', 'leave the digging for a while and wait by the portal', 'waits at the portal', at('portal')], ['gorza', 'if any knights get in, hide in the lair', 'promises to hide when they come (no raid here)', ss => ss.some(s => /stay out|hide/.test(s.promise))]],
];
const type = async (who, text) => {
  await ev(id => tablefolk.selectCharacter(state.characters.find(c => c.id === id)), who);
  await page.click('#chatInput'); await page.keyboard.type(text, { delay: 8 }); await page.keyboard.press('Enter');
  await ev(() => document.activeElement?.blur?.());
};
const rows = []; let no = 0;
for (const [gi, group] of GROUPS.entries()) {
  if (only && !only.includes(gi + 1)) continue;
  await ev(() => { window.__said = []; if (!window.__saidOn) { window.__saidOn = true; addEventListener('tablefolk-say', e => { if (e.detail?.voiced) __said.push({ at: Date.now(), id: e.detail.agentId, text: e.detail.text }); }); }
    for (const c of tablefolkKeeper.rules.list()) { const m = tablefolkMind.mindOf(state.characters.find(g => g.id === c.id)); if (m) { m.hunger = Math.min(m.hunger, .15); m.tired = Math.min(m.tired, .15); } } });
  // (wages paid as they fall due: a council takes everyone to the heart)
  const pay = () => ev(() => { const K = tablefolkKeeper; if (K.rules.pending()) { tablefolkResources.set('gold', 150); K.payWages(); } });
  const sent = {};
  for (const [who, text] of group) { if (!(await ev(id => state.characters.some(c => c.id === id && !c.defeated), who))) { sent[who] = null; continue; } sent[who] = await ev(() => Date.now()); await type(who, text); await sleep(700); }
  const samples = {}; const t0 = Date.now(), wantsRaid = group.some(x => x[4]?.heroes); let raided = false;
  while (Date.now() - t0 < SECS * 1000) {
    if (wantsRaid && !raided && Date.now() - t0 > 14000) { raided = true; await ev(() => tablefolkThreats.now('heroes', { count: 2, who: ['adventurer', 'knight'], hp: 5 })); }
    const s = await ev(() => { const K = tablefolkKeeper, all = Object.fromEntries(state.characters.filter(c => !c.defeated).map(c => [c.id, { x: +c.root.position.x.toFixed(1), z: +c.root.position.z.toFixed(1), doing: c._job?.doing || '', promise: K.promises.label(c), pose: c.pose?.mode || '', anim: c.anim || '' }]));
      return { all, heroes: (tablefolkThreats.active() || []).filter(h => !h.defeated).length, skullAtHeart: tablefolk.getObjects().some(o => o.type === 'skull' && Math.abs(o.x) <= 3 && Math.abs(o.z + 6) <= 3), skullAtLair: tablefolk.getObjects().some(o => o.type === 'skull' && o.x >= -14 && o.x <= -9 && o.z >= -10 && o.z <= -4), boneAtTreasury: tablefolk.getObjects().some(o => o.type === 'bone' && o.x >= -9 && o.x <= -5 && o.z >= -4 && o.z <= 0), paused: !!tablefolkModes.paused }; });
    await pay();
    for (const [who] of group) if (s.all[who]) (samples[who] ||= []).push({ t: Math.round((Date.now() - t0) / 1000), ...s.all[who], all: s.all, heroes: s.heroes, skullAtHeart: s.skullAtHeart, boneAtTreasury: s.boneAtTreasury, skullAtLair: s.skullAtLair, paused: s.paused });
    if (SHOTS && Math.floor((Date.now() - t0) / 1000) === Math.round(SECS / 2)) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/group${gi + 1}.jpg`, type: 'jpeg', quality: 80 }); }
    await sleep(1000);
  }
  const said = await ev(() => __said), heard = await ev(() => tablefolkKeeper.promises.history.filter(h => h.what === 'hears'));
  for (const [who, text, want, judge] of group) {
    const ss = samples[who] || [], at0 = sent[who], first = said.filter(l => l.id === who && at0 && l.at >= at0).slice(0, 3);
    let ok = false; try { ok = !!at0 && ss.length > 10 && !!judge(ss); } catch (e) { console.log('   judge', e.message); }
    const did = []; for (const s of ss) { const p = Object.keys(PLACES).find(p => inside(p, s, .6)) || 'a passage', k = `${s.doing || 'idle'} @ ${p}`; if (did[did.length - 1]?.k !== k) did.push({ k, t: s.t }); }
    rows.push({ n: ++no, who, text, want, ok, replyMs: first[0] ? first[0].at - (heard.find(h => h.id === who && h.at >= at0 && h.text === text)?.at ?? at0) : null, said: first.map(l => l.text), promise: ss.find(s => s.promise)?.promise || '', end: ss[ss.length - 1]?.promise || '', did: did.map(d => `${d.t}s ${d.k}`), samples: ss.map(({ all, ...s }) => s) });
    const r = rows[rows.length - 1];
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${no}. ${who}: "${text}"\n      said (${r.replyMs} ms): ${JSON.stringify(r.said)}\n      promised: ${r.promise || '-'}${r.end !== r.promise ? ` | at the end: ${r.end || '-'}` : ''}\n      did: ${r.did.slice(0, 9).join(' | ')}${r.did.length > 9 ? ` | ... ${r.did.slice(-1)}` : ''}`);
  }
}
// --extras: interrupted by hunger and gone back to; called off by its buttons; saved and restored; bound by its own free words
if (arg('extras')) {
  let bad = 0; const ok = (n, c, i = '') => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} ${n}${i ? ' - ' + (typeof i === 'string' ? i : JSON.stringify(i)) : ''}`); };
  const st = id => ev(id => { const c = state.characters.find(c => c.id === id), m = tablefolkMind.mindOf(c); return c && { x: +c.root.position.x.toFixed(1), z: +c.root.position.z.toFixed(1), doing: c._job?.doing, promise: tablefolkKeeper.promises.label(c), hunger: +(m?.hunger ?? 0).toFixed(2) }; }, id);
  const until = async (f, secs) => { const t0 = Date.now(); let s; while (Date.now() - t0 < secs * 1000) { s = await st('grub'); if (f(s)) return { ...s, after: Math.round((Date.now() - t0) / 1000) }; await sleep(700); } console.log('   timed out at', JSON.stringify(s)); return null; };
  await type('grub', 'guard the heart'); let r = await until(s => inside('heart', s) && /^guarding/.test(s.doing), 40); ok('guards the heart', r, r);
  await ev(() => { tablefolkMind.mindOf(state.characters.find(c => c.id === 'grub')).hunger = .92; });
  r = await until(s => inside('hatchery', s) && s.hunger < .3, 60); ok('hungry: goes to eat, the promise kept', r?.promise === 'guard the heart', r);
  r = await until(s => inside('heart', s) && /^guarding/.test(s.doing), 60); ok('fed: back at the heart by itself', r, r);
  // saved and restored
  await ev(async () => { const d = JSON.parse(JSON.stringify(tablefolk.worldStateData ? tablefolk.worldStateData() : null)) || JSON.parse(localStorage.getItem(state.saveKey)); window.__save = d?.hooks?.keeper_promises; const g = state.characters.find(c => c.id === 'grub'); tablefolkKeeper.promises.callOff('grub'); window.__gone = tablefolkKeeper.promises.label(g); tablefolkSaveHooks.keeper_promises.restore(JSON.parse(JSON.stringify(__save || null))); });
  const sv = await ev(() => ({ saved: JSON.stringify(window.__save || null).slice(0, 160), gone: __gone, back: tablefolkKeeper.promises.label(state.characters.find(c => c.id === 'grub')) })); ok('in the saved world, and back from it', sv.gone === '' && sv.back === 'guard the heart', sv);
  r = await until(s => inside('heart', s) && /^guarding/.test(s.doing), 30); ok('and it goes on guarding', r, r);
  // the label under it, and its button
  const btn = await page.$('.kpTag button'); ok('the label shows its promise', !!btn && /promised: guard the heart/.test(await page.$eval('.kpTag', e => e.textContent)));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/label.jpg`, type: 'jpeg', quality: 80 });
  await page.click('.kpTag button', { timeout: 5000 }).catch(e => console.log('   ', e.message.slice(0, 120))); await sleep(400); ok('✕ on the label calls it off', (await st('grub')).promise === '');
  await type('grub', 'patrol the dungeon'); await sleep(500);
  await page.evaluate(() => tablefolkKeeper.showPanel()); await sleep(400);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel.jpg`, type: 'jpeg', quality: 80 });
  ok('the Creatures panel shows it', /promised: patrol the whole dungeon/.test(await page.$eval('#tfPickBar', e => e.textContent)));
  await page.click('[data-pick="promise:grub"]', { timeout: 5000 }).catch(e => console.log('   ', e.message.slice(0, 120))); await sleep(400);
  ok('call off in the panel', (await st('grub')).promise === '' && !/patrol the whole/.test(await page.$eval('#tfPickBar', e => e.textContent)));
  await page.click('[data-pick="close"]', { timeout: 3000 }).catch(() => {});
  // what it says in free talk binds it (the words put in its mouth here)
  await type('grub', 'what do you think of the treasury?'); await sleep(300);
  await ev(() => { const g = state.characters.find(c => c.id === 'grub'); say(g, "So much gold! I'll guard the treasury for you, keeper!", true); }); await sleep(500);
  ok('its own free promise is kept too', (await st('grub')).promise === 'guard the treasury', await st('grub'));
  // unhappy and unpaid: no, and nothing promised
  await ev(() => { tablefolkKeeper.promises.callOff('grub'); tablefolkKeeper.rules.get('grub').happy = 20; }); await type('grub', 'guard the portal'); await sleep(model === 'none' ? 800 : 9000);
  ok('badly unhappy: refuses, promises nothing', (await st('grub')).promise === '', await ev(() => tablefolkKeeper.promises.history.slice(-1)[0]));
  console.log(bad ? bad + ' extras FAILED' : 'extras all ok');
}
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ model, at: new Date().toISOString(), cast, rows, history: await ev(() => tablefolkKeeper.promises.history) }, null, 1));
console.log(`${rows.filter(r => r.ok).length} of ${rows.length} done as asked (${model}); page errors: ${errors.length ? errors.join(' / ') : 'none'}${problems.filter(p => p.kind === 'reload').length ? '; THE PAGE RELOADED' : ''}`);
await close(); process.exit(0);
