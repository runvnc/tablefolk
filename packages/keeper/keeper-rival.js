// ?rival=0 or window.tablefolkRivalOn = false leaves her out.
// keeper-rival.js: Hester Crabbe in the game (design/apprentice-rival.md; her head is rival-core.js). She leads every visit of the term.
// Code keeps the record of what she saw and was told; between visits a plan is made in the background (by the model where
// tablefolkAgency.acting() is 'strong', else by code, with the model only wording her lines), checked, and carried out here:
// the way in, planks, umbrellas, a packed lunch, a nurse, the target, the weakness. Every thing that happens has its line, and
// the line is said when it happened. Nothing waits for the model: calls are of the kind 'rival', called off when the player types.
//   createRival(game) -> { lead(spec, visit), over(), tick(), trap(hero, t), soak(hero), right(), goal(hero), eating(hero), fell(hero),
//     heard(hero, text), mail(), open(), where(), out(), data(), load(x), clear(), dispose(), state }
import { mind, moment, truth, clash, HESTER, facts, check, complete, codePlan, prompt, letterPrompt, letterText, reword, gossip, readClaims, honest, arriveLine, LINES, niceName, clip, has, spoken } from './rival-core.js';
const W = window, RETURNS = 3;   // (beaten on her third return, she can be caught)
export function createRival(G) {
  const { api, B, R, KINDS, heroes, creatures, kobolds, roomsOf, posOf, dist, placeNamed, heart, portalOpen, openLine, narrate, toast, badge, tell, talk, piles, prisoners, despawn, freeze, daze, hp, hurt, heal, visitIn, traps, save, acting, brainUsable, hiring, shelf } = G;
  let S, live, plan0, retryAt, tries, seq = 0, card = null, busy = false, typedAt = -1e9, meshes = [], sayAt = 0, queue = [];
  let lastLetter = '';
  const fresh = () => ({ led: 0, history: [], plan: null, letter: null, caught: false, gossip: 0, said: [], stats: { asked: 0, firstTry: 0, dropped: 0, untrue: 0, replies: [], late: 0, tricked: 0 }, log: [] });
  const clear = () => { seq++; S = fresh(); live = null; plan0 = false; retryAt = 0; tries = 0; queue = []; busy = false; card?.remove(); card = null; gone(); };
  const gone = () => { for (const m of meshes) try { m.dispose(); } catch {} meshes = []; };
  const pick = a => a[Math.floor(Math.random() * a.length)], cut = (k, v) => { S.log.push({ k, v }); while (S.log.length > 60) S.log.shift(); };
  const enabled = () => W.tablefolkRivalOn !== false && !/[?&]rival=0\b/.test(location.search);
  const her = () => api.state.characters.find(g => g.id === HESTER.id && !g.defeated && g._threat);
  const staffNow = () => { const m = new Map(); for (const r of S.history) for (const s of r.staff) if (R.get(s.id)) m.set(s.id, s); return [...m.values()]; };
  const world = () => ({ staff: staffNow(), portal: !!portalOpen() }), strong = () => acting() === 'strong' && brainUsable();

  // ---------------------------------------------------------------- the visit: what the plan changes in it
  function lead(spec, visit) {
    if (S.caught || !enabled()) return spec; seq++; try { W.tablefolkModelCalls?.cancel?.('rival'); } catch {} busy = false;
    const names = (W.tablefolkThreats?.KINDS?.heroes?.names || []).filter(n => !api.state.characters.some(c => c.id === n)), off = (visit * 3) % Math.max(1, names.length);
    spec.names = [HESTER.id, ...names.slice(off), ...names.slice(0, off)]; spec.who = ['adventurer', ...[].concat(spec.who).slice(1)];
    const total = spec.count + (spec.round ? 1 : 0); S.led++;
    if (S.led === 1 || !S.history.length) { live = record(spec, 'gate', null); return spec; }
    if (!S.plan) { S.stats.late++; S.plan = complete(codePlan(facts(S.history), world()), facts(S.history), world()); cut('plan', 'none was ready: the code\'s choice'); }
    const p = S.plan; if (p.route !== 'gate' && !portalOpen()) p.route = 'gate';
    spec.count = total; delete spec.round; delete spec.from;
    if (p.route === 'portal') spec.from = 'portal';
    if (p.route === 'both' && total > 1) { spec.count = total - 1; spec.round = { round2: true, count: 1, who: [[].concat(spec.who)[total - 1] || 'mage'], hp: spec.hp, names: [spec.names[total - 1]].filter(Boolean), from: 'portal', announce: 'One of them has come round the back, by the portal!' }; }
    const party = partyOf(spec); spec.warning = `${party ? cap(party) + ' is' : 'They are'} on the way, and Hester Crabbe is leading. She has been writing things down.`; spec.announce = `Hester Crabbe is back${party ? `, with ${party}` : ''}!`;
    live = record(spec, p.route, p); closeCard(); return spec;
  }
  const cap = t => t.replace(/^\w/, c => c.toUpperCase());
  const partyOf = s => { const t = [s.say, s.warning, s.announce].join(' '); return /hockey/i.test(t) ? 'the hockey team' : /drama/i.test(t) ? 'the Drama Society' : /parent/i.test(t) ? 'the Parents\' Association' : /old boys/i.test(t) ? 'the Old Boys\' choir' : /nature/i.test(t) ? 'the Nature Club' : ''; };
  const record = (spec, route, plan) => ({ r: { visit: S.led, route, party: partyOf(spec), traps: [], planked: 0, buckets: 0, right: 0, fell: [], caught: [], portal: { near: false, staff: 0, trap: false }, staff: [], gold: null, freed: [], stole: 0, told: [], fooled: [], worked: [], failed: [] }, plan, used: new Set(), done: new Set(), dry: 3, planks: 2, hers: spec.names, t: performance.now(), arrived: 0, came: 0, stole: 0, whole: 0 });
  // (a line of hers that says how it went, and is wrong, is not said: the written one is)
  const fits = (event, l = live) => { const t = l.plan?.lines?.[event], why = t && event !== 'arrive' && clash(t, l.r, l.dry, event); if (why) { cut('not said', `${event}: ${t} (${why})`); S.stats.untrue++; return ''; } return t; };
  // her lines, one after the other: the plan's own, or the written one
  function speak(event) {
    if (!live || live.done.has('say:' + event)) return; if (event !== 'arrive') speak('arrive'); live.done.add('say:' + event);
    if (event === 'tricked' && live.plan && strong()) { const q = { event, text: fits(event) || pick(LINES[event]), by: 'model', wait: performance.now() + 3000 }; queue.push(q); now(`You have just found out that you were tricked. ${truth(live.r.fooled.at(-1))}`, event).then(t => { if (t) { q.text = t; q.by = 'model, then and there'; } q.wait = 0; }); return; }
    const p = live.plan, own = fits(event), t = own || (event === 'arrive' ? (p ? arriveLine(p) : 'Crabbe, Upper Fifth. Do not mind me. I am only here to take notes.') : pick(LINES[event])); queue.push({ event, text: t, by: own ? p.linesBy || 'model' : 'code' });
  }
  // (asked at the moment itself; nothing waits longer than its three seconds, and what is not true of the plan and of the visit is not said)
  async function now(what, event, how = '', ms = 0) {
    const l = live, plan = l.plan || { brings: [], route: l.r.route }; try { W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: HESTER.id, kind: 'rivalsay' } }));
      const call = W.tablefolkLLM.chat.completions.create({ messages: moment(facts([...S.history.slice(-1), event === 'answer' ? { ...l.r, told: l.r.told.slice(0, -1) } : l.r]), l.plan, what, how, strong()), max_tokens: 60, temperature: .8, agentId: HESTER.id, kind: 'rivalsay', thinking: false, priority: ms ? 3 : 1 }), o = ms ? await Promise.race([call, new Promise(r => setTimeout(r, ms))]) : await call;
      const t = spoken(o?.choices?.[0]?.message?.content).replace(/\n+/g, ' ').replace(/([.!?])\s+[^.!?"”]*$/, '$1'), why = !t ? 'nothing' : honest(t, plan, event) || clash(t, l.r, l.dry, event); if (why) { cut('not said', `${event}: ${t} (${why})`); S.stats.untrue++; return ''; } return t; } catch { return ''; }
  }
  function voice() {
    if (!queue.length || performance.now() < Math.max(sayAt, queue[0].wait || 0)) return; const q = queue.shift(), g = her(); if (!g) { queue.length = 0; return; }   // (nobody says her lines for her)
    sayAt = performance.now() + 3200; try { api.say(g, q.text, true); } catch {} talk.add({ who: HESTER.id, text: q.text }); S.said.push({ visit: S.led, ...q, untrue: live?.plan ? honest(q.text, live.plan, q.event) : '' }); while (S.said.length > 40) S.said.shift();
  }
  function tricked(key, text) {
    if (!live || live.done.has('trick:' + key)) return; live.done.add('trick:' + key); live.r.fooled.push({ key, text }); S.stats.tricked++; cut('tricked', text);
    for (const h of heroes()) { daze(h, 3500); badge(h, 'but...!'); } speak('tricked'); toast(`🎭 She fell for it: ${text}`, 'success'); api.sound('keeper_bell');
  }
  const rests = key => live?.plan?.rests?.some(r => r.key === key);
  function tick() {
    voice(); const H = heroes(); if (!live || !H.length) return; const r = live.r, p = live.plan, h0 = her(), now = performance.now(); live.heroes = heroes;
    if (!live.arrived) { live.arrived = now; live.whole = 0; dress(H); } if (now - live.arrived > 3800) speak('arrive');   // (after the banner that says she is back, which is drawn over it)
    if (p && live.dressed < H.length) dress(H);
    const pp = placeNamed('portal'), pc = pp && { x: (pp.x0 + pp.x1) / 2, z: (pp.z0 + pp.z1) / 2 };
    // (what only happened to them is no reason for a turn of their own: asked what she does about a blow, she broke a crystal off the wall)
    for (const h of H) { const q = api.getBrainConfig(h.id)?.pendingChat; if (q?.length && q.some(l => /^\s*[\[(]/.test(l))) api.setBrainConfig(h.id, { pendingChat: q.filter(l => !/^\s*[\[(]/.test(l)) }); }
    for (const h of H) live.whole = Math.max(live.whole, H.reduce((a, x) => a + hp(x).max, 0));
    if (h0) {
      const at = posOf(h0);
      if (pc && dist(at, pc) < 9) { r.portal.near = true; r.portal.staff = Math.max(r.portal.staff, creatures().filter(o => !o.defeated && dist(posOf(o), pc) < 4).length); }
      for (const o of creatures()) if (dist(posOf(o), at) < 6 && openLine(posOf(o), at) && !r.staff.some(s => s.id === o.id)) r.staff.push({ id: o.id, kind: KINDS[R.get(o.id)?.kind]?.label || 'monster', happy: Math.round(R.happy(o.id)) });
      const tr = roomsOf('treasury').flatMap(q => q.cells); if (r.gold == null && tr.some(c => dist(c, at) < 8)) r.gold = Math.floor(api.resource('gold'));
    }
    if (!p) return;
    // (what she rested on, against what is there)
    if (p.route !== 'gate' && rests('portal') && pc && now - live.arrived < (p.route === 'both' ? 14000 : 4000) && H.some(h => dist(posOf(h), pc) < 2.5) && creatures().filter(o => !o.defeated && dist(posOf(o), pc) < 4.5).length >= 2) tricked('portal', 'the portal was supposed to be unguarded.');
    const hurtNow = H.reduce((a, x) => a + hp(x).hp, 0) / Math.max(1, live.whole);
    const lunch = p.brings.find(b => b.item === 'lunch');
    if (lunch && !live.used.has('lunch')) { const o = creatures().find(o => o.id === lunch.for && !o.defeated), h = o && H.find(h => dist(posOf(h), posOf(o)) < 4 && openLine(posOf(h), posOf(o)));
      if (h) { live.used.add('lunch'); if (R.happy(o.id) < 55) { r.worked.push('lunch'); freeze(o, 14000); badge(o, 'eats a sandwich'); speak('lunch'); toast(`${niceName(o.id)} has sat down to a packed lunch! 🪣 Cold water, or they will finish it.`, 'warn'); }
        else { r.failed.push('lunch'); badge(o, 'no, thank you'); if (rests('staff')) tricked('staff', `${niceName(o.id)} was supposed to be unhappy, and would not touch the sandwich.`); else speak('lunch_no'); } } }
    if (p.brings.some(b => b.item === 'nurse') && !live.used.has('nurse') && hurtNow < .5) { live.used.add('nurse'); r.worked.push('nurse'); for (const h of H) { heal(h, Math.ceil(hp(h).max * .18)); badge(h, 'plaster!'); } speak('nurse'); narrate('The nurse goes round with the big bag. They feel better.'); }
    if (p.brings.some(b => b.item === 'planks') && !r.planked && !live.used.has('planks') && hurtNow < .45 && h0) { live.used.add('planks'); speak('idle'); }
    if (p.weakness === 'hunger' && !live.ate) { const c = roomsOf('hatchery').flatMap(q => q.cells).find(c => H.some(h => dist(posOf(h), c) < 5)); if (c) { live.ate = now + 8000 / (W.tablefolkModes?.speed || 1); live.halt = live.ate; for (const h of H) { daze(h, 8000); badge(h, 'lunch!'); } narrate('They have had no lunch, and they have smelt the canteen. Everybody stops.'); } }
  }
  // (talked to face to face, she knows her own notebook and plan)
  const h0Of = H => H.find(h => h.id === HESTER.id), learnHer = id => { try { api.setBrainConfig(id, { personality: mind(facts(S.history), live?.plan || null, acting() === 'strong') }); } catch {} };
  // what they carry is seen on them
  function dress(H) {
    live.dressed = H.length; if (h0Of(H)) learnHer(HESTER.id); for (const h of H) try { api.setBrainConfig(h.id, { autonomy: 'rails' }); } catch {}   // (their turns are the keeper's: one with a free hand broke crystals off the wall in the middle of the fight)
    const p = live.plan; if (!p) return; const mat = (n, c) => { const m = new (B().StandardMaterial)(n, api.scene); m.diffuseColor = B().Color3.FromHexString(c); m.emissiveColor = m.diffuseColor.scale(.35); m.backFaceCulling = false; return m; };
    for (const [i, h] of H.entries()) { if (h._rivalGear) continue; h._rivalGear = true;
      if (p.brings.some(b => b.item === 'umbrellas')) { const u = B().MeshBuilder.CreateCylinder('rival_umbrella', { height: .34, diameterTop: 0, diameterBottom: 1.25, tessellation: 8, cap: 0 }, api.scene); u.material = mat('rival_umb', ['#a33a4a', '#2f5a8a', '#c9a13a', '#4a7a4a'][i % 4]); u.parent = h.root; u.position.y = (h.height || 1.6) + .22; u.isPickable = false; meshes.push(u); }
      if (p.brings.some(b => b.item === 'planks') && i < 2) { const q = B().MeshBuilder.CreateBox('rival_plank', { width: .22, height: 1.5, depth: .07 }, api.scene); q.material = mat('rival_wood', '#a9743c'); q.parent = h.root; q.position.set(0, .95, -.3); q.rotation.z = .35; q.isPickable = false; meshes.push(q); } }
  }
  // ---- the hooks of the fight
  function trap(h, t) {
    if (!live) return ''; const r = live.r, p = live.plan, pp = placeNamed('portal'), back = pp && dist(t, { x: (pp.x0 + pp.x1) / 2, z: (pp.z0 + pp.z1) / 2 }) < 6;
    if (t.planked === S.led) return 'covered';
    if (p?.brings.some(b => b.item === 'planks') && live.planks > 0) { live.planks--; live.used.add('planks'); t.planked = S.led; r.planked++; if (!r.worked.includes('planks')) r.worked.push('planks'); if (back && p.route !== 'gate' && rests('portal')) tricked('portal', 'there was a trap by the portal that nobody was supposed to be guarding.'); const q = B().MeshBuilder.CreateBox('rival_plank_down', { width: .95, height: .07, depth: .5 }, api.scene); const m = new (B().StandardMaterial)('rival_wood2', api.scene); m.diffuseColor = B().Color3.FromHexString('#a9743c'); m.emissiveColor = m.diffuseColor.scale(.35); q.material = m; q.position.set(t.x, .3, t.z); q.isPickable = false; meshes.push(q); badge(h, 'plank!'); speak('planks'); return 'covered'; }
    r.traps.push(h.id); if (back) r.portal.trap = true;
    if (p && p.route !== 'gate' && back && rests('portal')) tricked('portal', 'there was a trap by the portal that nobody was supposed to be guarding.'); else if (p && rests('traps')) tricked('traps', 'there were supposed to be no traps left.');
    return p?.weakness === 'traps' ? 'double' : '';
  }
  function soak(h) {
    if (!live || !h._threat) return ''; live.r.buckets++; const p = live.plan;
    if (p?.brings.some(b => b.item === 'umbrellas') && live.dry > 0) { live.dry--; if (!live.r.worked.includes('umbrellas')) live.r.worked.push('umbrellas'); badge(h, 'stays dry'); speak('umbrellas'); if (!live.dry) narrate('The umbrellas have turned inside out. The next bucket will tell.'); return 'dry'; }
    if (p && rests('water')) tricked('water', 'there was supposed to be no water left.');
    return p?.weakness === 'water' ? 'long' : '';
  }
  function right() { if (!live) return ''; live.r.right++; const p = live.plan; if (p?.brings.some(b => b.item === 'coaching') && !live.used.has('coaching')) { live.used.add('coaching'); live.r.worked.push('coaching'); speak('coaching'); return 'coached'; } return p?.weakness === 'talk' ? 'more' : ''; }
  const halted = () => (live?.halt || 0) > performance.now();
  // where this one is going, when there is nobody to fight: null = the furnace
  function goal(h) {
    const p = live?.plan; if (!p || p.target === 'furnace' || live.done.has('goal')) return null;
    if (p.target === 'treasury') { const c = roomsOf('treasury').flatMap(q => q.cells).sort((a, b) => dist(a, posOf(h)) - dist(b, posOf(h)))[0], gold = Math.floor(api.resource('gold')); if (!c) { live.done.add('goal'); return null; }
      return { x: c.x, z: c.z, act() { if (!live.stole && rests('gold') && gold < 25) { live.done.add('goal'); tricked('gold', 'the treasury was supposed to be full.'); return; } const n = Math.min(8, gold); if (!n || live.stole >= 48) { live.done.add('goal'); return; } live.stole += n; live.r.stole = live.stole; api.resource('gold', -n); piles(); badge(h, `takes ${n} gold`); api.sound('keeper_gold', h); if (live.stole === n) toast('They are at the treasury!', 'warn'); } }; }
    const id = [...prisoners().keys()].find(id => id !== HESTER.id && api.state.characters.some(c => c.id === id)), g = id && api.state.characters.find(c => c.id === id); if (!g) { live.done.add('goal'); return null; }
    return { x: Math.round(posOf(g).x), z: Math.round(posOf(g).z), act() { live.r.freed.push(id); prisoners().delete(id); try { despawn(g); } catch {} narrate(`${niceName(id)} is let out of the lost property office, and runs for it.`); toast(`${niceName(id)} has been let out!`, 'warn'); } };
  }
  // struck down. She gets away, until her third return
  function fell(h, by) {
    if (!live) return false; live.r.fell.push(h.id); { const w = String(by?.id || by || '').toLowerCase().replace(/ /g, '_'), s = creatures().find(o => o.id === w); if (s) ((live.r.struck ||= {})[s.id] ||= []).push(h.id); } if (h.id !== HESTER.id) return false;
    if (S.led > RETURNS) { S.caught = true; cut('caught', 'visit ' + S.led); setTimeout(() => learnHer(HESTER.id), 3500); setTimeout(() => toast('📓 You have caught Hester Crabbe, notebook and all.', 'success'), 2500); return false; }
    const quick = live.plan && strong() && !live.done.has('say:beaten'); if (!quick) speakNow(h, 'beaten');
    else { live.done.add('say:beaten'); let said = false; const l = live, go = t => { if (said) return; said = true; speakNow(h, 'beaten', t, l); }; now(`You have just been struck down, and are about to slip away. ${l.r.fooled.length ? `You were tricked today. ${l.r.fooled.map(truth).join(' ')}` : ''}`, 'beaten').then(go); setTimeout(go, 2500); }
    setTimeout(() => { try { despawn(h); } catch {} narrate('Hester Crabbe is not where she fell. There is a gap under the gate, and one sensible shoe.'); }, quick ? 5600 : 2600); return true;
  }
  function speakNow(h, event, fresh = '', l = live) { const own = fresh || fits(event, l), text = own || pick(LINES[event]); l.done.add('say:' + event); queue.length = 0; sayAt = performance.now() + 3000; const d = h.defeated; try { h.defeated = false; api.say(h, text, true); } catch {} h.defeated = d; talk.add({ who: HESTER.id, text }); S.said.push({ visit: S.led, event, text, by: fresh ? 'model, then and there' : own ? l.plan.linesBy || 'model' : 'code', untrue: l.plan ? honest(text, l.plan, event) : '' }); }
  function over() {
    if (!live) return; const r = live.r, p = live.plan, h = api.state.characters.find(g => g.id === HESTER.id && !g.defeated && g._threat); if (h && !live.done.has('say:beaten')) speakNow(h, 'beaten'); for (const id of live.hers || []) if (id !== HESTER.id && (prisoners().has(id))) r.caught.push(id);
    if (p) for (const b of p.brings) if (!r.worked.includes(b.item) && !r.failed.includes(b.item)) r.failed.push(b.item);
    S.history.push(r); while (S.history.length > 4) S.history.shift(); cut('record', r); live = null; queue = []; gone(); S.plan = null; S.letter = null; S.gossip = 0; S.rethought = false; plan0 = false; tries = 0; retryAt = performance.now() + 4000; save();
  }
  // what is said to them in the fight, she hears
  function heard(h, text) { if (!live || !h?._threat) return; live.r.told.push({ text: clip(text, 200), via: 'aloud', claims: readClaims(text, creatures().map(c => ({ id: c.id }))) }); if (h.id !== HESTER.id || h.defeated || !brainUsable()) return false; answer(h, text); return true; }
  // spoken to in the fight: she answers at once, out of her own notes, and not in her turn among two dozen
  function answer(h, text) { const l = live; badge(h, '…'); now(`The apprentice says to you, in the middle of the fight: "${clip(text, 200).replace(/"/g, "'")}"`, 'answer', 'Answer them: ', 5000).then(t => { if (live !== l || h.defeated) return; speakLine(h, t || 'I shall write that down. I shall not answer it.', t ? 'model, then and there' : 'code'); }); }
  const speakLine = (h, text, by) => { try { api.say(h, text, true); } catch {} talk.add({ who: HESTER.id, text }); sayAt = performance.now() + 3200; S.said.push({ visit: S.led, event: 'answer', text, by, untrue: live?.plan ? honest(text, live.plan, 'answer') : '' }); while (S.said.length > 40) S.said.shift(); };

  // ---------------------------------------------------------------- between visits: the plan, in the background
  let madeWay = false;   // (a plan called off for the player's sake is not one of her four tries)
  const typing = e => { if (!e.target?.matches?.('input,textarea')) return; typedAt = performance.now(); if (busy) { madeWay = true; try { W.tablefolkModelCalls?.cancel?.('rival'); } catch {} } };
  document.addEventListener('input', typing, true);
  async function ask(messages, max, thinking, temperature) {
    const t = performance.now(); W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: HESTER.id, kind: 'rival' } }));
    const o = await W.tablefolkLLM.chat.completions.create({ messages, max_tokens: max, temperature, agentId: HESTER.id, kind: 'rival', thinking, priority: 0 }); S.stats.replies.push(Math.round(performance.now() - t)); while (S.stats.replies.length > 30) S.stats.replies.shift();
    return String(o?.choices?.[0]?.message?.content || '');
  }
  // the letters before this visit: hers and the player's
  const thread = () => !S.letter?.reply && !S.letter?.thread ? [] : [...(S.letter.thread || []), ...(S.letter.reply ? [{ from: 'her', text: S.letter.text }, { from: 'you', text: S.letter.reply }] : [])];
  // (a letter that came when she had packed already is answered the next time)
  const talk0 = () => { const L = thread(); if (L.length) return L; const t = S.history.flatMap(r => r.told || []).filter(t => t.via === 'letter' && !t.taken).at(-1); return t ? [...(lastLetter ? [{ from: 'her', text: lastLetter }] : []), { from: 'you', text: t.text }] : []; };
  const quiet = () => !heroes().length && !hiring() && performance.now() - typedAt > 6000;
  async function think() {
    const my = seq, F = facts(S.history), w = world(), mine = () => my === seq; busy = true; madeWay = false;
    try {
      let p = null;
      if (strong() && tries < 4) {
        tries++; S.stats.asked++; const party = partyOf(nextSpec() || {}), T = W.TablefolkSchemes;
        // (she thinks in the answer itself, in a field of at most 120 words: with the brain's own thinking on she took 27 to 85 s, and all the others waited)
        const raw = await ask(prompt(F, w, { round: S.led + 1, party, letters: talk0() }), 2000, false, .8); let got = check(T.parse(raw), F, w); if (!mine()) return; if (!T.parse(raw)) got.errors = ['it was not one whole JSON object'], cut('raw', raw.slice(0, 200) || 'nothing');
        if (!got.errors.length) S.stats.firstTry++; else { cut('errors', got.errors); const raw2 = await ask(prompt(F, w, { round: S.led + 1, party, letters: talk0(), again: got.errors.join('; ') }), 2000, false, .6), again = check(T.parse(raw2), F, w); if (!T.parse(raw2)) cut('raw', raw2.slice(0, 90) + ' … ' + raw2.slice(-90)), again.errors = [...got.errors, 'again']; else if (!T.parse(raw)) got = { plan: {}, errors: Array(99) };
           if (!mine()) return; if (again.errors.length < got.errors.length) got = again; S.stats.dropped += got.errors.length; }
        if (got.plan.untrue && (got.plan.brings.length || got.plan.letter)) { S.stats.untrue += got.plan.untrue.length; p = complete(got.plan, F, w); if (p.lines.arrive && honestMention(p)) delete p.lines.arrive; }   // (no whole answer twice: the code's own plan)
      }
      p ||= complete(codePlan(F, w), F, w);
      S.plan = p; plan0 = true; tries = 0; cut('plan', { ...p }); const was = S.letter;
      // (what they wrote last, if she has not taken it up in a letter yet: an answer that came too late for the last visit too)
      const open1 = () => S.history.flatMap(r => r.told || []).filter(t => t.via === 'letter' && !t.taken), todo = open1().at(-1); let own = '';
      if (p.by === 'code' && brainUsable() && visitIn() > 20 && (!was || was.reply)) { for (let k = 0; k < 2 && !own; k++) { try { own = letterText(await ask(letterPrompt(F, { told: todo?.text || '', mine: was?.text || lastLetter }), 110, false, .8), p); } catch {} if (!mine()) return; } cut('letter', own || 'the written one'); if (own) { p.letter = own; p.lie = false; } }
      if (own || p.by === 'model') for (const t of open1()) t.taken = true; if (p.letter) lastLetter = p.letter;
      if (was?.reply && (own || p.by === 'model') && p.letter) { S.letter = { text: p.letter, lie: p.lie, read: false, reply: '', at: performance.now(), thread: [...thread()] }; toast('✉ Hester Crabbe has written back.', 'info'); api.sound('keeper_pin'); S.letter.told = true; }
      else if (!was) S.letter = { text: p.letter, lie: p.lie, read: false, reply: S.letter?.reply || '', at: performance.now(), }; save();
      if (p.by === 'code' && brainUsable()) { p.linesBy = 'model'; const L = { arrive: arriveLine(p) }; for (const b of p.brings) L[b.item] = pick(LINES[b.item]); for (const k of ['tricked', 'beaten', ...(p.brings.some(b => b.item === 'lunch') ? ['lunch_no'] : [])]) L[k] = pick(LINES[k]);
        for (const [k, t] of Object.entries(L)) { while (mine() && !quiet() && S.plan === p && visitIn() > 14) await new Promise(r => setTimeout(r, 1500)); if (!mine() || S.plan !== p || visitIn() <= 14) return; let q = ''; try { q = spoken((await ask(reword(t, k, p), 70, false, .8)).replace(/\n+/g, ' ')); } catch { continue; }
          if (q.length > 8 && !honest(q, p, k) && !(k === 'arrive' && honestMention({ ...p, lines: { arrive: q } }, true))) { if (mine() && S.plan === p) p.lines[k] = q; } else S.stats.untrue++; } }
    } catch (e) { if (mine()) { if (madeWay && tries > 0) { tries--; S.stats.madeWay = (S.stats.madeWay || 0) + 1; } retryAt = performance.now() + 7000; cut('called off', String(e?.message || e).slice(0, 80)); } } finally { if (mine()) busy = false; }
  }
  // (the first line must say what she has brought: all of it for a reworded one)
  const honestMention = (p, all = false) => { const t = p.lines.arrive, n = p.brings.filter(b => !honest(t, { ...p, brings: p.brings.filter(x => x !== b) })).length; return p.brings.length > 0 && (all ? n > 0 : n === p.brings.length); };
  const nextSpec = () => G.nextVisit?.();
  // (words spoken into the microphone, or any other talk with the player, go first: her call makes way)
  const makeWay = () => { try { if (busy && W.tablefolkModelCalls?.calls?.().some(c => c.prio >= 2 && c.startedAt == null && c.endedAt == null)) { typedAt = performance.now(); madeWay = true; W.tablefolkModelCalls.cancel('rival'); } } catch {} };
  function slow() {
    makeWay();
    if (S.caught || !enabled() || live || !S.history.length || heroes().length || G.phase() === 'exam') return; const left = visitIn(), now = performance.now();
    // (a brain measured as strong only now: she thinks for herself after all, if there is time and nothing of the plan is known yet)
    if (S.plan?.by === 'code' && !S.plan.late && !busy && strong() && left > 75 && !S.gossip && !S.rethought) { S.rethought = true; S.plan = null; if (!S.letter?.read) S.letter = null; tries = 0; retryAt = now; }
    if (!S.plan && !busy && now > retryAt && (quiet() || left < 20)) { if (left < 12 || tries >= 4 && strong()) { S.plan = complete(codePlan(facts(S.history), world()), facts(S.history), world()); S.stats.late++; cut('plan', 'late: the code\'s choice'); S.letter ||= { text: S.plan.letter, lie: S.plan.lie, read: false, reply: '', at: now }; } else think(); }
    if (S.letter?.text && !S.letter.told && !S.letter.shown) { S.letter.told = true; toast('✉ There is a letter from Hester Crabbe.', 'info'); api.sound('keeper_pin'); }
    if (S.plan && !S.revise && (S.gossip === 0 && left < 72 || S.gossip === 1 && left < 42)) { const all = gossip(S.plan), g = S.gossip === 0 ? all[Math.floor(Math.random() * (all.length - 1))] : all.at(-1), k = kobolds().find(o => !o.defeated); S.gossip++; if (k && g) { tell(k, g.text); cut('gossip', g.text); } }
  }
  // ---- the letter, and the answer to it
  const mail = () => enabled() && S.letter?.text && !live && !S.caught ? { unread: !S.letter.read, answered: !!S.letter.reply } : null;
  const closeCard = () => { card?.remove(); card = null; };
  function open() {
    if (!S.letter) return; if (card) return closeCard(); S.letter.read = true;
    if (!document.getElementById('kRivalCss')) { const c = document.createElement('style'); c.id = 'kRivalCss'; c.textContent = '#kLetter{position:fixed;left:50%;top:150px;transform:translateX(-50%);width:min(430px,92vw);z-index:60;background:#efe3c4;color:#2c2014;border:1px solid #8a6a3a;border-radius:4px;box-shadow:0 10px 34px #000b;padding:16px 18px;font:15px/1.45 Georgia,serif}#kLetter p{margin:0 0 10px;white-space:pre-line}#kLetter .row{display:flex;gap:6px}#kLetter input{flex:1;min-width:0;padding:7px 9px;border:1px solid #a98a55;border-radius:6px;background:#fffaf0;color:#2c2014;font:14px Georgia,serif}#kLetter button{width:auto;flex:0 0 auto;padding:6px 11px;border-radius:6px;border:1px solid #8a6a3a;background:#5a3c14;color:#ffe2a0;cursor:pointer;font:600 13px Georgia,serif}#kLetter small{display:block;opacity:.75;margin-top:8px}'; document.head.appendChild(c); }
    card = document.createElement('div'); card.id = 'kLetter'; const last = S.letter.thread?.at(-1); if (last) { const q = document.createElement('p'); q.style.fontStyle = 'italic'; q.textContent = `You wrote: "${last.text}"`; card.append(q); } const p = document.createElement('p'); p.textContent = S.letter.text; card.append(p);
    if (S.letter.reply) { const q = document.createElement('p'); q.style.fontStyle = 'italic'; q.textContent = `You wrote back: "${S.letter.reply}"`; card.append(q); }
    const row = document.createElement('div'); row.className = 'row'; const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.onclick = closeCard;
    if (!S.letter.reply) { const i = document.createElement('input'); i.maxLength = 200; i.placeholder = 'Write back, if you like. Anything. It need not be true.'; const s = document.createElement('button'); s.type = 'button'; s.textContent = 'Send'; s.onclick = () => reply(i.value); i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') reply(i.value); if (e.key === 'Escape') closeCard(); }); row.append(i, s); setTimeout(() => i.focus(), 30); }
    row.append(x); card.append(row); const n = document.createElement('small'); n.textContent = S.letter.reply ? 'She has your answer.' : 'You need not answer. She believes what she has seen with her own eyes, and some of what she is told.'; card.append(n); document.body.append(card);
  }
  function reply(text) {
    text = clip(text, 200); if (text.length < 2 || !S.letter || S.letter.reply) return; const r = S.history.at(-1); if (!r) return closeCard();
    S.letter.reply = text; r.told.push({ text, via: 'letter', claims: readClaims(text, creatures().map(c => ({ id: c.id }))) }); cut('reply', text); closeCard(); api.sound('keeper_pin');
    const late = visitIn() < 75 || S.gossip > 0; narrate(late ? 'Your answer goes up the hill with a bat. She has packed already, but she will keep it.' : 'Your answer goes up the hill with a bat.'); if (late) { save(); return; }
    // (she thinks again, once; the letter that came stays the letter)
    seq++; try { W.tablefolkModelCalls?.cancel?.('rival'); } catch {} busy = false; S.plan = null; S.letter.shown = true; retryAt = performance.now() + 1500; typedAt = -1e9; tries = 0; save();
  }
  // a line meant for her that was typed somewhere else ("Hester, come alone by the portal"): it goes up the hill all the same
  function write(text) {
    if (S.caught || !enabled() || live) return false; if (S.letter && !S.letter.reply) { reply(text); return true; } const r = S.history.at(-1); if (!r) return false;
    text = clip(text, 200); r.told.push({ text, via: 'letter', claims: readClaims(text, creatures().map(c => ({ id: c.id }))) }); cut('reply', text); api.sound('keeper_pin'); narrate('Your note to Hester Crabbe goes up the hill with a bat.'); save(); return true;
  }
  clear();
  // caught, she is still herself: what she knows, and after she has changed sides too
  const hers = id => id === HESTER.id && S.caught, mindNow = () => mind(facts(S.history), null, acting() === 'strong') + (S.letter?.text ? ` The last letter you wrote to them: "${S.letter.text}"${S.letter.reply ? ` They answered: "${S.letter.reply}"` : ''}` : '');
  function joined(id) { try { api.setBrainConfig(id, { personality: `${mindNow()} They caught you, and you have changed sides: you work in their dungeon now, for wages, with the same notebook and the same dry voice. You know the school from the inside, and you still ask better questions than anybody here.` }); } catch {} }
  return { hers, mindNow, joined, write, lead, over, tick, slow, trap, soak, right, goal, halted, fell, heard, mail, open, out: () => S.caught || !enabled(), clear, reply, state: () => S, live: () => live, think, facts: () => facts(S.history),
    where: () => S.led >= 1 && !S.caught ? 'nobody has seen which way' : '',
    // (the visit she is on is saved with her: after a reload in the middle of it she goes on from there)
    data: () => ({ ...S, log: S.log.slice(-20), live: live && { r: live.r, planned: !!live.plan, dry: live.dry, planks: live.planks, stole: live.stole, hers: live.hers, done: [...live.done], used: [...live.used] } }),
    load: x => { clear(); if (x) { const { live: l, ...s } = x; S = { ...fresh(), ...s, stats: { ...fresh().stats, ...s.stats } }; if (l) live = { ...l, plan: l.planned ? S.plan : null, done: new Set(l.done), used: new Set(l.used), t: performance.now(), arrived: 0, came: 0, whole: 0 }; } if (S.plan) plan0 = true; retryAt = performance.now() + 6000; },
    dispose() { document.removeEventListener('input', typing, true); clear(); } };
}
