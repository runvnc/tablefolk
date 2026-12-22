// keeper-promise.js: what the player asks of a creature, done (2026-12-19). "I will guard the heart", said a goblin, and
// then nothing: a model's words had no hold on what the body did. Now the words become a task (promise-core.js: code
// where they are clear, the model where not), code checks it can be done, the creature keeps it through its day, and
// what it answers follows from the task taken or refused: speech and action cannot disagree.
//
//   const P = createPromises({ api, game })   game: what keeper.js lends (see the destructuring below)
//   P.hear(g, text) -> true when the words are its business (the chat claims them); false: talk, the model answers as ever
//   P.turn(g, s)    -> { ms } | null   its task now, after danger, the council, food and sleep (keeper.js urgent)
//   P.fight(g, s, raid) -> { ms } | null   its task while heroes are in the dungeon (null: it musters with the rest)
//   P.away(g)       it fights or hides somewhere of its own in a raid (not counted at the muster)
//   P.row(g, on)    the Creatures panel: the promise and "call off";  P.card(g): the model's card line
//   P.give(g, task) -> null | why not;  P.drop(g);  P.of(g) -> the tasks;  P.label(g)
// Saved with the world (tablefolkSaveHooks.keeper_promises). The label under a creature (pointed at, or selected with a
// promise) says who it is, what it does and what it has promised, with a ✕ to call it off.
import { readTask, readPromise, modelPrompt, parseModel, mayAsk, describe, refuses, mention, placeLabel } from './promise-core.js';
import { PLACE_WORDS as NAMES, placeName, unstage } from './keeper-words.js';

const SAY = {   // {do}: "guard the heart when heroes come"
  cheerful: ["Heh, right you are, boss! I'll {do}.", "I'll {do}, boss! Easy.", "Me? Ooh, yes! I'll {do}."],
  gruff: ["Hmph. I'll {do}.", "Fine. I'll {do}, boss.", "Aye. I'll {do}."],
  greedy: ["I'll {do}. I trust that counts towards my wages.", "Yes, yes, I'll {do}."],
  plain: ["As you wish, boss. I will {do}.", "I will {do}, boss."],
  kobold: ["Yes, boss! I'll {do}!", "Yip! I'll {do}, boss!"],
};
const J0 = id => (window.tablefolkJobs?.places?.placeNamed?.(id)?.kind) || id;   // a place's kind, from its id
const FIGHT_R = 7;   // how far from its post a guard goes for a hero

const BATTLE = /\b(?:get|hit|fight|attack|strike|stop|charge|beat|smash|thump|clobber) (?:him|her|them|the|that|those|for)\b/, FOE = /\b(?:inspector|hero(?:es)?|visitors?|knights?|raiders?|party|pleasance|honoria|crabbe|hester|buckles)\b/, PICKS = /\b(?:build|dig|tunnel|corridor|carve|claim|excavate|room for|rock)\b/;
export function createPromises({ api, game }) {
  const { R, KINDS, ROOM, creatures, kobolds, heroes, heart, roomsOf, isRock, isImp, byId, posOf, dist, gm, m0, hatch, kit, brainUsable, isOrder, work, eat, rest, flee, strike, capacity, busyElsewhere, changed, captives = () => [], captiveNote = () => '' } = game;
  const W = window, BAB = () => W.BABYLON, V3 = (x, z) => new (BAB().Vector3)(x, 0, z);
  const book = new Map();     // character id -> [task, ...] (the first is the one it is on)
  const talked = new Map();   // character id -> when the player last just talked to it
  const speaking = new Set(); // its own decided line is being said: not read as a new promise
  const of = g => book.get(typeof g === 'string' ? g : g?.id) || [];
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const badge = (g, t) => { try { api.badge(g, t); } catch {} };
  const kindOf = g => KINDS[R.get(g.id)?.kind] || null;
  const temper = g => isImp(g) ? 'kobold' : kindOf(g)?.temper || 'plain';
  const log = (g, what, detail) => { const e = { at: Date.now(), gm: Math.round(gm()), id: g.id, what, ...detail }; history.push(e); if (history.length > 200) history.shift(); console.info('[promise]', g.id, what, JSON.stringify(detail || {})); W.dispatchEvent(new CustomEvent('tablefolk-promise', { detail: e })); };
  const history = [];

  // ---------------------------------------------------------------- the places, people and things its words can name
  const places = () => {
    const out = (api.state.places || []).filter(p => p.x0 != null && !p.keeper).map(p => ({ id: p.id, kind: p.kind, label: 'the ' + placeName(p.id, p.kind), names: NAMES[p.kind] || NAMES[p.id] || [], rect: p }));
    for (const [kind, spec] of Object.entries(ROOM)) {
      const rs = roomsOf(kind); rs.forEach((r, i) => out.push({ id: r.id, kind, label: 'the ' + (i ? r.id : spec.label), names: i ? [] : [spec.label, ...(NAMES[kind] || [])], cells: r.cells }));
      if (!rs.length) out.push({ id: kind, kind, label: 'the ' + spec.label, names: [spec.label, ...(NAMES[kind] || [])], missing: true });
    }
    // "my gold": where it lies
    (out.find(p => p.kind === 'treasury' && !p.missing) || out.find(p => p.kind === 'heart'))?.names.push('gold', 'treasure', 'money');
    return out;
  };
  const FIXED = /^(wall|door|torch|light|crystals?|tile|hole|bed|hay|chest|dummy|target|bookcase|lectern|anvil|workbench|cage|chains|coin_pile|bear_trap|.*_crate|.*_barrel|note)$/;
  const things = () => api.things().filter(o => o.mesh && !o.mesh.isDisposed?.() && !o.rim && !FIXED.test(o.type) && !W.meta?.(o.mesh)?.decor);
  function ctxFor(g) {
    const by = (a, b) => dist(posOf(a), posOf(g)) - dist(posOf(b), posOf(g)), own = creatures().concat(kobolds()).filter(o => o !== g).sort(by), foes = heroes().sort(by);
    return { self: g.id, selfNames: [isImp(g) ? 'kobold' : kindOf(g)?.label].filter(Boolean), me: 'you', places: places(), things: [...new Set(things().map(o => o.type))],
      people: own.map(o => ({ id: o.id, names: isImp(o) ? ['kobold', 'imp', 'digger'] : [R.get(o.id)?.kind, kindOf(o)?.label].filter(Boolean), side: 'own' })).concat(foes.map(o => ({ id: o.id, names: [], side: 'foe' }))) };
  }

  // ---------------------------------------------------------------- squares
  const passable = (x, z) => !isRock(x, z) && !!W.cellPassable?.(x, z);
  function route(g, c) { const p = posOf(g); if (dist(p, c) < 1.2) return true; try { return !!W.findRoute?.(V3(Math.round(p.x), Math.round(p.z)), V3(c.x, c.z))?.length; } catch { return true; } }
  function cellsOf(id) {
    const p = places().find(p => p.id === id); if (!p || p.missing) return [];
    if (p.cells) return p.cells.filter(c => passable(c.x, c.z));
    const out = []; for (let x = Math.ceil(p.rect.x0); x <= p.rect.x1; x++) for (let z = Math.ceil(p.rect.z0); z <= p.rect.z1; z++) if (passable(x, z)) out.push({ x, z });
    return out;
  }
  const middle = cs => cs.length ? { x: cs.reduce((a, c) => a + c.x, 0) / cs.length, z: cs.reduce((a, c) => a + c.z, 0) / cs.length } : null;
  const around = (c, r) => { const out = []; for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) if ((dx || dz) && passable(Math.round(c.x) + dx, Math.round(c.z) + dz)) out.push({ x: Math.round(c.x) + dx, z: Math.round(c.z) + dz }); return out; };
  // where the keeper looks (the keeper has no body: "come here", "follow me")
  function lookAt() { const c = api.state.camera?.target, h = heart(); return c ? { x: Math.round(c.x), z: Math.round(c.z) } : { x: Math.round(h.x), z: Math.round(h.z) }; }
  function free(g, cells, near = null, tries = 10) {
    const list = cells.filter(c => !W.occupantAt?.(c.x, c.z, g)).map(c => ({ c, s: (near ? dist(c, near) : 0) + Math.random() * (near ? .8 : 1) })).sort((a, b) => a.s - b.s).map(x => x.c);
    for (const c of list.slice(0, tries)) if (route(g, c)) return c;
    return null;
  }
  // (someone on the way somewhere: where they are going, or a follower only ever reaches where they were)
  const bound = o => { const e = o.turnMove?.end; return e ? { x: e.x, z: e.z } : posOf(o); };
  // the square to stand on for a task, or null: no way there
  function postFor(g, t) {
    if (t.who) { const c = t.who === 'me' ? lookAt() : bound(byId(t.who) || g); return free(g, t.who === 'me' ? [{ x: c.x, z: c.z }, ...around(c, 3)] : around(c, 1).concat(around(c, 2)), c); }
    if (t.at) return free(g, [t.at, ...around(t.at, 2)], t.at);
    const cs = cellsOf(t.place); return cs.length ? free(g, cs) : null;
  }
  const centreOf = t => t.who && t.who !== 'me' ? (byId(t.who) ? bound(byId(t.who)) : heart()) : t.at || (t.who === 'me' ? lookAt() : middle(cellsOf(t.place)) || heart());

  // ---------------------------------------------------------------- can it, and will it
  // -> null (yes) or the reason, as words the creature can say after "I can't" ("there is no library yet")
  function impossible(g, t, ctx) {
    const label = id => placeLabel(id, ctx), reach = id => { const p = ctx.places.find(p => p.id === id); return !p ? `I know of no ${String(id).replace(/_/g, ' ')} here` : p.missing ? `there is no ${p.label.replace(/^the /, '')} yet: it has to be built first` : free(g, cellsOf(id), null, 6) ? null : `there is no way to ${p.label} from here: rock stands between, and only kobolds dig`; };
    const need = (kind, what) => roomsOf(kind).length ? null : `there is no ${ROOM[kind].label} ${what} yet`;
    if (t.place && t.place !== 'here') { const why = reach(t.place); if (why) return why; }
    if (t.to && t.to !== 'here') { const why = reach(t.to); if (why) return why; }
    for (const w of [t.who, t.toWho]) if (w && w !== 'me') { const o = byId(w); if (!o || o.defeated) return `${w.replace(/_/g, ' ')} is not here`; if (!postFor(g, { who: w })) return `I can find no way to ${w.replace(/_/g, ' ')}`; }
    if (t.act === 'patrol' && t.places[0] !== 'dungeon') for (const p of t.places) { const why = reach(p); if (why) return why; }
    if (t.act === 'train') return isImp(g) ? 'kobolds dig and carry, we are no good with the dummies' : need('training', 'to train in');
    if (t.act === 'study') return R.get(g.id)?.kind !== 'warlock' ? 'I cannot read: that is warlock work' : need('library', 'to study in');
    if (t.act === 'craft') return R.get(g.id)?.kind !== 'dwarf' ? 'that is dark dwarf work, I would only hit my thumb' : need('workshop', 'to work in');
    if (t.act === 'rest') return need('lair', 'with a bed in it');
    if (t.act === 'eat' || t.item === 'food') return need('hatchery', 'to eat from') || (roomsOf('hatchery').some(r => (hatch().get(r.id)?.food || 0) > 0) ? null : 'the canteen is empty just now');
    if (t.item === 'gold') return isImp(g) ? 'all the gold we dig goes to the hoard by itself: tell me where to dig for more' : 'carrying gold is kobold work, and the hoard is counted';
    if (t.act === 'fetch') { const o = things().filter(o => o.type === t.item).sort((a, b) => dist(a, posOf(g)) - dist(b, posOf(g))).find(o => free(g, around(o, 1), null, 8)); return o ? null : `I can get to no ${String(t.item).replace(/_/g, ' ')}`; }
    return null;
  }
  // its own mind: a creature badly used says no, or names its price (and then nothing is promised)
  function unwilling(g, t) {
    const c = R.get(g.id); if (!c || ['rest', 'eat', 'idle', 'hide'].includes(t?.act)) return null;
    if (c.leaving) return 'you are leaving this dungeon for good';
    if (R.striking(g.id)) return 'you are on strike until you are paid';
    if (R.pending() && c.happy < 45) return `you want your ${R.wageOf(g.id)} gold wages paid first; then you might`;
    if (R.lastPay()?.how === 'missed' && c.happy < 50) return 'the boss did not pay you last pay day; you do no favours until you are paid';
    if (c.happy < 28) return 'you are too unhappy here to do the boss any favours';
    return null;
  }

  // ---------------------------------------------------------------- what it says: from the decision, in its own words when a model can
  async function line(g, said, { ok, tasks = null, about = null, task = null, why = '', plain = false, fallback }) {
    let text = fallback, by = 'code';
    if (!plain && brainUsable()) {
      const c = R.get(g.id), cfg = api.getBrainConfig(g.id) || {}, ctx = ctxFor(g), K = kindOf(g);
      const sys = `You are ${g.id}, a ${isImp(g) ? 'kobold digger' : K?.label || 'creature'} on the staff of an apprentice villain, your boss. ${String(cfg.personality || '').slice(0, 200)}${c ? ` Happiness ${Math.round(c.happy)} of 100.` : ''} Comic dark fantasy.`;
      const user = `Your boss says to you: "${String(said).slice(0, 200).replace(/"/g, "'")}"\n` + (ok
        ? `You agree. What you will do, exactly: ${task}. Answer in one short sentence that says you will ${task}. Promise nothing else.`
        : `You will NOT do it, because ${why}. Answer in one short sentence: say no, and why. Do not offer to do it or anything else.`);
      try {
        W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: g.id, kind: 'promise' } }));
        const ask = W.tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], max_tokens: 50, temperature: .7, agentId: g.id, thinking: false, priority: 3 });
        const out = await Promise.race([ask, new Promise(r => setTimeout(() => r(null), 9000))]);
        let t = unstage(out?.choices?.[0]?.message?.content).replace(/\([^)]*\)/g, ' ').split('\n').map(s => s.trim()).filter(Boolean)[0] || '';
        t = t.replace(/^(\w+\s*:|say\(|")+/i, '').replace(/["')]+\s*$/, '').replace(/^["“]|["”]$/g, '').trim().slice(0, 220);
        // the line must say what was decided: no "yes" to a refusal, no "no" to a task, no other promise
        const p = t && readPromise(t, ctx), list = tasks || (about ? [about] : []), low = ' ' + t.toLowerCase().replace(/[^a-z0-9']+/g, ' ') + ' ';
        const named = id => { const q = ctx.places.find(q => q.id === id); return q ? q.names.some(n => low.includes(` ${n} `)) : low.includes(` ${String(id).replace(/_/g, ' ').toLowerCase()} `); };
        const mine = list.flatMap(x => [x.place, x.to, x.who, x.toWho, x.item, ...(x.places || [])]).filter(x => x && !['here', 'me', 'dungeon', 'food'].includes(x));
        // (a refusal gives the true reason: a word of it at least)
        const because = t => (why.toLowerCase().match(/[a-z]{4,}/g) || []).some(w => !/^(that|this|here|there|have|with|from|your|they|just|only|until|keeper|boss|like|know|first|want|them|then|what)$/.test(w) && t.toLowerCase().includes(w.slice(0, 5)));
        // (every place, person and thing of the task is in it, and no place that is not)
        const right = (!tasks || mine.every(named) && (tasks[0].when !== 'heroes' || /hero|intruder|\b(they|them|anyone|come|comes)\b/i.test(t))) && (!list.length || !ctx.places.some(q => named(q.id) && !mine.includes(q.id) && !list.some(x => x.places?.[0] === 'dungeon')));
        const fits = t.length > 3 && (tasks ? !refuses(t) && right && (!p || tasks.some(x => x.act === p.act)) : ok ? !p && right : !p && because(t) && !/\b(yes|aye|of course|right away|at once|gladly|as you (wish|command))\b/i.test(t));
        if (fits) { text = t; by = 'model'; } else if (t) console.info('[promise] line not used:', t);
      } catch (e) { console.warn('[promise] line', e); }
    }
    speaking.add(g.id); try { api.say(g, text, true); } catch {} setTimeout(() => speaking.delete(g.id), 50);
    log(g, 'says', { said, text, by });
    return text;
  }
  const refuse = (g, said, why, { own = false } = {}) => {
    const me = own ? why.replace(/\byou are\b/g, "I'm").replace(/\byou want your\b/g, 'I want my').replace(/\byou might\b/g, 'I might').replace(/\byou do\b/g, 'I do').replace(/\bthe boss did not pay you\b/g, 'you did not pay me').replace(/\buntil you are\b/g, "until I'm").replace(/\bthe (keeper|boss)\b/g, 'you') : why;
    log(g, 'refuses', { said, why });
    // (what cannot be done is said plainly: the small model made "rocks are stubborn" of "there is no way there", 2026-12-19)
    return line(g, said, { ok: false, why, plain: !own, fallback: `${pick(own ? ['No, boss:', 'Not now, boss:'] : ["Can't, boss:", "No good, boss:"])} ${me}.` });
  };

  // ---------------------------------------------------------------- taking a task on, finishing it, calling it off
  function begin(g, t) { t.since = gm(); t.fails = 0; t.seen = false; t.post = null; if (t.mins) t.ends = gm() + t.mins; }
  function take(g, tasks, said) {
    for (const t of tasks) {
      if (t.place === 'here') { const p = posOf(g); t.at = { x: Math.round(p.x), z: Math.round(p.z) }; delete t.place; t.place = 'here'; }
      if (t.to === 'here' || t.toWho === 'me') { delete t.toWho; t.at = null; t.to = t.to || 'me'; t.drop = t.to === 'me' ? lookAt() : { x: Math.round(posOf(g).x), z: Math.round(posOf(g).z) }; }
    }
    let_go(g); book.set(g.id, tasks); begin(g, tasks[0]);
    // it drops what it was at, and gets up
    const s = kit().S(g); if (g.pose?.mode === 'lie' && tasks[0].act !== 'rest') kit().wake(g, s);
    s.sub = {}; s.dz = null; try { W.tablefolkDesignate?.board?.release?.(g.id); } catch {}
    try { const cfg = api.getBrainConfig(g.id); if (cfg) W.tablefolkMind?.addMemory?.(g, `I promised the boss to ${describe(tasks[0], ctxFor(g))}.`, 2); } catch {}
    badge(g, '📌 ' + describe(tasks[0], ctxFor(g))); log(g, 'takes', { said, tasks: tasks.map(t => describe(t, ctxFor(g))) }); redraw();
  }
  function let_go(g) { const s = kit()?.S(g); if (s) s.sub = {}; if (api.state.held?.get?.(g.id)) try { W.drop(g, false); } catch {} const had = of(g); book.delete(g.id); redraw(); return had; }
  function next(g, t, text = '') {
    const list = of(g); if (list[0] !== t) return;
    { const what = describe(t, ctxFor(g)); log(g, 'done', { task: what }); game.did?.(g, what); } list.shift();
    if (list.length) { begin(g, list[0]); badge(g, '📌 ' + describe(list[0], ctxFor(g))); } else { book.delete(g.id); const s = kit()?.S(g); if (s) { s.sub = {}; doing(g, s, ''); } }
    if (text) { speaking.add(g.id); try { api.say(g, text, true); } catch {} setTimeout(() => speaking.delete(g.id), 50); }
    redraw();
  }
  function giveUp(g, t, why) {
    log(g, 'gives up', { task: describe(t, ctxFor(g)), why }); book.delete(g.id); redraw();
    speaking.add(g.id); try { api.say(g, `I can't ${describe({ ...t, when: null, until: null, mins: 0 }, ctxFor(g))} any more, boss: ${why}.`, true); } catch {} setTimeout(() => speaking.delete(g.id), 50);
  }
  function callOff(id) { const g = byId(id); if (!g || !of(g).length) return; const t = of(g)[0]; let_go(g); log(g, 'called off', { task: describe(t, ctxFor(g)) }); badge(g, 'called off'); }

  // ---------------------------------------------------------------- the player speaks
  function hear(g, text) {
    if (!g || g.defeated || g._threat || !(R.get(g.id) || isImp(g))) return false;
    // ("hide in the canteen and ambush them": lying in wait is keeping watch there, not staying out of the fight, 2026-12-20)
    { const m = String(text).match(/\b(?:hide|wait|lurk|crouch|sneak|lie (?:low|in wait)) (?:in|at|by|behind|near|inside) (.{3,30}?),? (?:and|then|to)(?: then)? (?:ambush|jump|surprise|pounce|attack|get|hit|catch|grab|scare|bite|trip)\b/i) || String(text).match(/\bambush (?:them|him|her|the heroes|anyone|anybody|whoever comes|the visitors) (?:in|at|by|from|near) (.{3,30}?)(?=$|[,.!])/i); if (m) text = `Guard ${m[1]}`; }
    const ctx = ctxFor(g), imp = isImp(g), low = String(text).toLowerCase(); let r = readTask(text, ctx);
    // "the Inspector is coming, hit the buckles, go get him, and tell the goblins": a battle order, in whatever words, with nothing to dig in it
    if (!imp && (!r || r.do === 'unclear' || r.do === 'cannot') && BATTLE.test(low) && FOE.test(low) && !PICKS.test(low) && !/\?\s*$/.test(low)) r = { do: 'task', tasks: [{ act: 'attack', when: heroes().length ? null : 'heroes' }] };
    if (imp && game.isWork?.(text)) { if (of(g).length) { let_go(g); badge(g, 'back to digging'); } return false; }
    if (imp) {
      // digging and building are read elsewhere (keeper.js orderFrom); a new order there ends a promise made here
      const ours = r && (r.do === 'stop' && of(g).length || r.do === 'not' && r.act !== 'dig' || r.do === 'task' && !(r.tasks.some(t => t.item === 'gold')) && !/\b(dig|digs|mine|tunnel|excavate|carve|hollow|build|claim)\b/.test(low) || r.do === 'cannot' && !['dig', 'item'].includes(r.why) && !isOrder(text));
      if (!ours) { if (isOrder(text) && of(g).length && r?.do !== 'not') { let_go(g); badge(g, 'back to digging'); } if (!r) talk(g, text); return false; }
    }
    // digging or building asked of one of the staff: passed on to a kobold ("a lost property office next to the canteen", said to
    // Grub, was Grub waiting at the canteen; 2026-12-19)
    if (!imp && (!r || r.do === 'unclear' || r.do === 'cannot' && ['dig', 'where', 'item'].includes(r.why) || r.do === 'task' && r.tasks.some(t => t.item === 'gold')) && game.isWork?.(text) && game.relay?.(g, text)) return true;
    // said sideways ("snik could do with a friend today"): the model says whether it asks for something; else it is talk
    if (!r && !imp && brainUsable() && mayAsk(text, ctx)) { sideways(g, text, ctx).catch(e => console.warn('[promise]', e)); return true; }
    if (!r) { talk(g, text); return false; }
    talked.delete(g.id);
    answer(g, text, r, ctx).catch(e => console.warn('[promise]', e));
    return true;
  }
  async function sideways(g, text, ctx) {
    const m = await askModel(g, text, ctx); if (m?.do !== 'task') return chat(g, text);
    // (what it cannot do was only a remark: no refusal for something nobody asked)
    if (unwilling(g, m.tasks[0]) || m.tasks.some(t => impossible(g, t, ctx))) return chat(g, text);
    talked.delete(g.id); return accept(g, text, m.tasks, ctx);
  }
  async function answer(g, text, r, ctx) {
    log(g, 'hears', { text, read: r.do === 'task' ? r.tasks.map(t => describe(t, ctx)) : r.do + (r.why ? ': ' + r.why : '') });
    const imp = isImp(g);
    // not in code's words: the model reads it into the same record
    if ((r.do === 'unclear' || r.do === 'cannot' && ['where', 'who', 'item', 'when'].includes(r.why)) && !(r.do === 'unclear' && isOrder(text)) && brainUsable()) {
      badge(g, '…');
      const m = await askModel(g, text, ctx);
      if (m?.do === 'talk') { if (r.do === 'unclear') return chat(g, text); }
      else if (m && !(r.do === 'cannot' && (r.why === 'when' || m.do === 'stop'))) r = m.do === 'cannot' && r.do === 'cannot' ? r : { ...m, by: 'model' };
    }
    if (r.do === 'unclear') {
      if (isOrder(text)) return refuse(g, text, 'digging and building is kobold work: tell a kobold');
      return refuse(g, text, "I don't know how to do that. I can guard, patrol, follow, fetch, train, rest or fight");
    }
    if (r.do === 'cannot') {
      const w = r.word || 'that';
      return refuse(g, text, { dig: 'digging and building is kobold work: tell a kobold', where: `I know of no ${w} in this dungeon`, who: `I know of nobody called ${w} here`, friend: `${w.replace(/_/g, ' ')} is on our side`, foe: 'the heroes are no friends of ours', item: `I have seen no ${w} down here to bring`,
        when: `I can't keep watch for that (${w}); I can watch for heroes, nightfall, or my own belly`, relay: `${w} has ears: tell ${w} yourself`, leave: 'I signed on for wages, and I am staying' }[r.why] || "that is nothing a creature like me can do. I can guard, patrol, follow, fetch, train, rest or fight");
    }
    const cur = of(g)[0];
    if (r.do === 'stop' || r.do === 'not') {
      // "don't guard the heart": the promise that fits it ends; a thing it does by nature it leaves off
      const hits = cur && (r.do === 'stop' || cur.act === r.act && (!r.place || r.place === 'here' || cur.place === r.place) && (!r.who || cur.who === r.who) || (r.act === 'go' && (cur.place === r.place || cur.places?.includes(r.place))) || (r.act === 'guard' && cur.act === 'go' && cur.place === r.place));
      if (hits) { const was = describe({ ...cur, when: null, until: null, mins: 0 }, ctx, 'ing'); let_go(g); log(g, 'stops', { text, was }); return line(g, text, { ok: true, about: cur, task: `stop ${was} and go back to your own business`, fallback: pick([`Right, boss: no more ${was}.`, `As you say. I'll stop ${was}.`]) }); }
      if (r.do === 'not' && r.act === 'attack' && !r.who) return accept(g, text, [{ act: 'hide', when: null }], ctx);
      const nat = kindOf(g), room = nat?.wants && roomsOf(nat.wants)[0];
      const natural = imp ? r.act === 'dig' || r.do === 'stop' : r.do === 'stop' && !r.work ? false : r.act === { train: 'train', research: 'study', craft: 'craft', guard: 'guard' }[nat?.work] && (nat?.work !== 'guard' || !r.place || r.place === room?.id);
      if (natural) return accept(g, text, [{ act: 'idle' }], ctx);
      const ow = r.do === 'not' ? describe(r, ctx, 'ing') : '';
      return line(g, text, { ok: true, task: ow ? `not be ${ow}: you were not doing it anyway` : 'go on with your own work: you had promised the boss nothing', fallback: ow ? `I wasn't ${ow}, boss, and I won't be.` : pick(["I'd promised you nothing, boss. Back to my own work.", 'Nothing to stop, boss. I was only at my own work.']) });
    }
    return accept(g, text, r.tasks, ctx, r.all);
  }
  async function accept(g, text, tasks, ctx, all = false) {
    const no = unwilling(g, tasks[0]); if (no) return refuse(g, text, no, { own: true });
    for (const t of tasks) { const why = impossible(g, t, ctx); if (why) return refuse(g, text, why); }
    let note = '';
    const t0 = tasks[0], m = m0(g);
    // none of them here: it will when they come (and says so)
    if (t0.act === 'attack' && !t0.when && !t0.who && !heroes().length) t0.when = 'heroes';
    if (!['rest', 'eat'].includes(t0.act) && !t0.when && (m?.tired ?? 0) >= .7) note = ", once I've slept"; else if (t0.act !== 'eat' && !t0.when && (m?.hunger ?? 0) >= .55 && roomsOf('hatchery').length) note = ", once I've eaten";
    const what = tasks.map(t => describe(t, ctx)).join(', then ') + note, copy = JSON.stringify(tasks);
    take(g, tasks, text);
    if (all) for (const o of creatures()) if (o !== g && !unwilling(o, t0) && tasks.every(t => !impossible(o, t, ctxFor(o)))) take(o, JSON.parse(copy), text);
    return line(g, text, { ok: true, tasks, task: what, fallback: pick(SAY[temper(g)] || SAY.plain).replace('{do}', what) });
  }
  async function askModel(g, text, ctx) {
    try {
      W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: g.id, kind: 'promise' } }));
      const ask = W.tablefolkLLM.chat.completions.create({ messages: modelPrompt(text, ctx), max_tokens: 50, temperature: 0, agentId: 'promise', thinking: false, priority: 3 });
      const out = await Promise.race([ask, new Promise(r => setTimeout(() => r(null), 12000))]), raw = out?.choices?.[0]?.message?.content, r = parseModel(raw, ctx);
      log(g, 'model reads', { text, raw: String(raw || '').slice(0, 160) }); return r;
    } catch (e) { console.warn('[promise] model', e); return null; }
  }
  // it was talk after all: the words go to the character's own turn, as the chat box sends them
  async function chat(g, text) {
    const w = W.tablefolk, cfg = api.getBrainConfig(g.id) || {}, name = document.getElementById('chatName')?.value || 'the Apprentice';
    talk(g, text, true); g._heard = { who: null, at: performance.now() };
    w.setBrainConfig(g.id, { pendingChat: (cfg.pendingChat || []).concat([`${name} says: ${text}`]).slice(-5) });
    try { await w.runAgentTurn?.(g); } catch (e) { console.warn('[promise] chat', e); }
  }
  const own = (g, text) => { speaking.add(g.id); try { api.say(g, text, true); } catch {} setTimeout(() => speaking.delete(g.id), 50); };
  const HOLLOW = /\b(i can do that|can do|on it|i'?ll (?:do|handle|see to|sort) (?:it|that)|i do it|you got it|no problem|consider it done|will do|right away|at once|as you (?:wish|command|say))\b/i;
  const talk = (g, text, asked = false) => talked.set(g.id, { at: performance.now(), text, asked: asked || /\b(can|could|will|would) you\b|\bplease\b/i.test(text) });
  // what it promises in free talk binds it too ("The heart looks lonely." "I'll guard it, boss!")
  api.on('tablefolk-say', e => {
    const d = e.detail || {}; if (!d.voiced || speaking.has(d.agentId) || !(performance.now() - (talked.get(d.agentId)?.at ?? -1e9) < 60000)) return;
    const g = byId(d.agentId); if (!g || of(g).length || !(R.get(g.id) || isImp(g))) return;
    const ctx = ctxFor(g), was = talked.get(g.id), it = mention(was.text, ctx);
    const t = readPromise(d.text, ctx) || it && readPromise(d.text.replace(/\b(it|him|her|them|there)\b/i, it), ctx) || null;   // ("The portal? I'll watch it.")
    // "yeah, I can do that", to something asked that came to no task: it owns up
    if (!t) { if ((was.asked && HOLLOW.test(d.text) || /\bi'?ll (fix|handle|see to|sort(?: out)?|take care of) (it|that)\b/i.test(d.text)) && d.text.length < 160 && !refuses(d.text)) { talked.delete(g.id); setTimeout(() => { if (!of(g).length) { log(g, 'owns up', { text: d.text }); own(g, "Only... I'm not sure what you want done, boss. Say it like \"guard the furnace\" or \"follow snik\"."); } }, 2200); } return; }
    talked.delete(g.id);
    const why = unwilling(g, t) || impossible(g, t, ctx); if (why) { log(g, 'cannot keep its word', { text: d.text, why }); if (!unwilling(g, t)) setTimeout(() => { speaking.add(g.id); try { api.say(g, `Wait, boss, I spoke too soon: ${why}.`, true); } catch {} setTimeout(() => speaking.delete(g.id), 50); }, 2500); return; }
    if (t.act === 'attack' && !heroes().length) t.when = 'heroes';
    take(g, [t], d.text);
  });

  // ---------------------------------------------------------------- doing it
  const hour = () => Math.floor(gm() / 60) % 24, dark = () => hour() >= 20 || hour() < 6;
  const due = (g, t, raid) => !t.when || (t.when === 'heroes' ? raid.length > 0 : t.when === 'night' ? dark() : t.when === 'day' ? !dark() : t.when === 'hungry' ? (m0(g)?.hunger ?? 0) >= .35 : (m0(g)?.tired ?? 0) >= .4);
  // the task in hand, the ended ones put away
  function current(g, raid) {
    for (let i = 0; i < 5; i++) {
      const t = of(g)[0]; if (!t) return null;
      if (raid.length) t.seen = true;
      const over = t.ends && gm() >= t.ends || t.until === 'heroes' && raid.length || t.until === 'clear' && t.seen && !raid.length || t.until === 'night' && dark() && gm() - t.since > 10 || t.until === 'day' && !dark() && gm() - t.since > 60;
      if (!over) return due(g, t, raid) ? t : null;
      next(g, t, of(g).length > 1 ? '' : `That's ${describe({ ...t, until: null, mins: 0, when: null }, ctxFor(g), 'ing')} done, boss.`);
    }
    return null;
  }
  const doing = (g, s, text) => kit().setDoing(g, s, text);
  async function walk(g, s, t, c, label, near = 1.2) {
    if (dist(posOf(g), c) <= near && !g.turnMove) { t.fails = 0; return null; }
    const r = await kit().goTo(g, s, c.x, c.z, label);
    if (r.done) { t.fails = 0; return null; }
    if (r.fail) { t.post = null; s.sub = {}; if (++t.fails >= 5) { giveUp(g, t, `I can't get to ${label}`); return { ms: 1500 }; } return { ms: 1800 }; }
    return { ms: Math.min(2500, r.ms || 1500) };
  }
  function face(g, from) { try { const p = posOf(g), dx = p.x - from.x, dz = p.z - from.z; if (Math.abs(dx) + Math.abs(dz) > .3) W.setCharacterFacing?.(g, new (BAB().Vector3)(Math.abs(dx) >= Math.abs(dz) ? Math.sign(dx) : 0, 0, Math.abs(dz) > Math.abs(dx) ? Math.sign(dz) : 0)); } catch {} }
  const foeNear = (raid, c, r) => raid.filter(h => dist(posOf(h), c) <= r).sort((a, b) => dist(posOf(a), c) - dist(posOf(b), c))[0] || null;
  async function hit(g, s, foe, why) { doing(g, s, `fighting ${foe.id.replace(/\d+$/, '').replace(/_/g, ' ')}${why}`); return { ms: await strike(g, foe) }; }

  async function stand(g, s, t, raid, ctx) {   // guard, follow, go and wait
    const label = t.who ? (t.who === 'me' ? 'where you look' : t.who) : placeLabel(t.place, ctx), moving = t.who && t.act !== 'go', text = describe(t, ctx, 'ing');
    if (t.who && t.who !== 'me') { const o = byId(t.who); if (!o || o.defeated) { next(g, t, `${t.who.replace(/_/g, ' ')} is gone, boss. I've nobody to ${t.act === 'follow' ? 'follow' : 'guard'}.`); return { ms: 1500 }; } if (busyElsewhere(o)) return { ms: 1500 }; }
    const c = centreOf(t);
    if (raid.length && t.act !== 'go') { const foe = foeNear(raid, posOf(g), 2) || foeNear(raid, c, t.act === 'follow' ? 4.5 : FIGHT_R); if (foe) return hit(g, s, foe, `, ${text}`); }
    if (moving) {
      const far = dist(posOf(g), c); if (far > 2.4 || !t.post && far > 1.6) { t.post = postFor(g, t); if (!t.post) { if (++t.fails >= 6) giveUp(g, t, `I can find no way to ${label}`); return { ms: 2000 }; } doing(g, s, text); const w = await walk(g, s, t, t.post, label); return { ms: Math.min(900, w?.ms || 900) }; }
      doing(g, s, text); if (!g.turnMove) face(g, t.act === 'guard' ? c : { x: 2 * posOf(g).x - c.x, z: 2 * posOf(g).z - c.z }); return { ms: 1100 };
    }
    // (a guard walks its post now and then; one told to wait stands still)
    if (!t.post || t.act === 'guard' && !t.at && gm() - (t.moved ?? -99) > 45 && !g.turnMove) { t.post = postFor(g, t); t.moved = gm(); if (!t.post) { if (++t.fails >= 6) giveUp(g, t, `I can find no way to ${label}`); return { ms: 2000 }; } }
    doing(g, s, dist(posOf(g), t.post) > 1.6 ? `going to ${t.act === 'guard' ? 'guard ' : ''}${label}` : text);
    const w = await walk(g, s, t, t.post, label); if (w) return w;
    if (t.act === 'go' && of(g).length > 1) { next(g, t); return { ms: 600 }; }
    t.there ||= gm(); if (!g.turnMove) face(g, c);
    return { ms: 1800 };
  }
  async function patrol(g, s, t, raid, ctx) {
    const foe = raid.length && foeNear(raid, posOf(g), FIGHT_R); if (foe) return hit(g, s, foe, ', on patrol');
    if (raid.length) return null;
    const all = t.places[0] === 'dungeon' ? ctx.places.filter(p => !p.missing).map(p => p.id) : t.places;
    if (!t.post) { for (let i = 0; i < all.length && !t.post; i++) { t.leg = ((t.leg ?? -1) + 1) % all.length; const cs = cellsOf(all[t.leg]); t.post = cs.length ? free(g, all.length > 1 ? cs : cs.filter(c => dist(c, posOf(g)) > 2).concat(cs.slice(0, 1)), null, 4) : null; } if (!t.post) { if (++t.fails >= 4) giveUp(g, t, 'every way is shut'); return { ms: 2500 }; } }
    doing(g, s, describe(t, ctx, 'ing'));
    const w = await walk(g, s, t, t.post, placeLabel(all[t.leg], ctx), 1.5); if (w) return w;
    t.post = null; t.legs = (t.legs || 0) + 1; return { ms: 1600 };
  }
  async function fetch1(g, s, t, ctx) {
    const item = t.item === 'food' ? 'food' : 'the ' + t.item.replace(/_/g, ' '), to = t.toWho ? t.toWho.replace(/_/g, ' ') : t.drop ? 'you' : placeLabel(t.to, ctx), label = `bringing ${item} to ${to}`;
    if (!t.got) {
      if (t.item === 'food') {
        const room = roomsOf('hatchery').find(r => (hatch().get(r.id)?.food || 0) > 0); if (!room) { giveUp(g, t, 'the canteen is empty'); return { ms: 1500 }; }
        doing(g, s, `${label}: off to the canteen`); t.post ||= free(g, cellsOf(room.id)); if (!t.post) { giveUp(g, t, 'I can find no way into the canteen'); return { ms: 1500 }; }
        const w = await walk(g, s, t, t.post, 'the canteen'); if (w) return w;
        hatch().get(room.id).food--; try { api.playClip(g, 'pickup', { loop: false }); api.sound('pickup', g); } catch {} badge(g, 'takes food'); t.got = true; t.post = null; return { ms: 1600 };
      }
      const o = things().filter(o => o.type === t.item && ![...(api.state.held?.values?.() || [])].includes(o.mesh)).sort((a, b) => dist(a, posOf(g)) - dist(b, posOf(g))).find(o => dist(o, posOf(g)) < 1.7 || free(g, around(o, 1), null, 8));
      if (!o) { giveUp(g, t, `I can get to no ${t.item.replace(/_/g, ' ')}`); return { ms: 1500 }; }
      doing(g, s, label);
      if (dist(posOf(g), o) > 1.7) { const r = await kit().goDo(g, s, o, null); if (r.fail && ++t.fails >= 4) giveUp(g, t, `I can't get to ${item}`); return { ms: r.ms || 1500 }; }
      // (the game's own hands, not a command line: a world's "allowed" list is about what a model may choose)
      g._carryOk = true; try { W.carryMesh(g, o.mesh); } catch (e) { console.warn('[promise] carry', e); } finally { g._carryOk = false; }
      if (api.state.held?.get?.(g.id)) { t.got = true; t.post = null; } else if (++t.fails >= 4) giveUp(g, t, `${item} will not come loose`);
      return { ms: 1500 };
    }
    // (put down in between, by a fight or a nap: it goes back for it)
    if (t.item !== 'food' && !api.state.held?.get?.(g.id)) { t.got = false; return { ms: 500 }; }
    doing(g, s, label);
    const o = t.toWho && byId(t.toWho); if (t.toWho && (!o || o.defeated)) { next(g, t, `${to} is gone, boss.`); return { ms: 1500 }; }
    if (o ? dist(posOf(g), posOf(o)) > 1.9 : true) {
      if (!t.post || o && dist(t.post, posOf(o)) > 2) t.post = o ? free(g, around(posOf(o), 1), posOf(o)) : t.drop ? free(g, [t.drop, ...around(t.drop, 3)], t.drop) : free(g, cellsOf(t.to));
      if (!t.post) { if (++t.fails >= 5) giveUp(g, t, `I can find no way to ${to}`); return { ms: 1800 }; }
      const w = await walk(g, s, t, t.post, to); if (w) return w;
    }
    if (t.item === 'food') { try { api.playClip(g, 'pickup', { loop: false }); } catch {} if (o) { const m = m0(o); if (m) m.hunger = 0; R.adjust(o.id, R.rules.ate, 'ate'); badge(o, 'eats'); } else badge(g, 'leaves the food'); }
    else try { W.drop(g, false); } catch (e) { console.warn('[promise] drop', e); }
    next(g, t, o ? `Here, ${to}: ${item}.` : `${item.replace(/^./, c => c.toUpperCase())}, boss, as you asked.`); return { ms: 1800 };
  }
  const TELL = {   // [what is said, what the other says back]
    joke: [['Why did the hero cross the portal? To get to the other scythe.', 'Scythe. I see. I shall laugh on Friday, when there is time.'], ['What do you call a knight in a chest? Lost property.', 'Ha! Oh. I sat on one of those.'], ['My dad dug for forty years. Never found it.', 'Found what? ... Oh, that is sad. Is that the joke?'], ['How many goblins does it take to light a torch? Nobody knows. We are out of goblins.', 'I have cousins in that joke.'], ['What has four legs and no manners? The canteen table, after you.', 'That is fair. It is fair, and I am not laughing.'], ['Knock knock.', 'We have a portal. Nobody knocks. Is this a trap?']],
    story: [['Once upon a time there was a rock. I dug it. The end.', 'I did not see that coming. Poor rock.'], ['A hero, a warlock and a bucket went into a dungeon. The bucket came out.', 'I like the ones with the bucket.']],
    hello: [['The boss says hello.', 'Hello? Just hello? What have I done?']], sorry: [['The boss says sorry.', 'In writing?']], thanks: [['The boss says thank you.', 'Say it again, slower. I want to remember it.']],
    nice: [['The boss says you are the best of us. I was standing right there.', 'Me? I must sit down.']], rude: [['The boss says you smell of soup. Old soup.', 'I have worked hard on this smell.']],
  };
  async function run(g, s, t, raid) {
    const ctx = ctxFor(g);
    switch (t.act) {
      case 'guard': case 'follow': case 'go': return stand(g, s, t, raid, ctx);
      case 'patrol': return patrol(g, s, t, raid, ctx);
      case 'fetch': return fetch1(g, s, t, ctx);
      case 'train': return work(g, s, { kind: 'goblin' });
      case 'study': return work(g, s, { kind: 'warlock' });
      case 'craft': return work(g, s, { kind: 'dwarf' });
      case 'attack': {
        const foe = t.who ? raid.find(h => h.id === t.who) : raid.slice().sort((a, b) => dist(posOf(a), posOf(g)) - dist(posOf(b), posOf(g)))[0];
        if (foe) { t.fought = true; return hit(g, s, foe, ', as you asked'); }
        if (t.when) return null;
        if (t.who || t.fought) { next(g, t, t.fought ? "That's the last of them, boss." : `I can't find ${t.who.replace(/_/g, ' ')}, boss.`); return { ms: 1500 }; }
        t.when = 'heroes'; return null;
      }
      case 'tell': {   // words carried to another: there, the words, and what the other makes of them
        const o = byId(t.who), nm = t.who.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase()); if (!o || o.defeated) { next(g, t, `${nm} is gone, boss.`); return { ms: 1500 }; }
        doing(g, s, describe(t, ctx, 'ing'));
        if (dist(posOf(g), posOf(o)) > 2) { if (!t.post || dist(t.post, bound(o)) > 2) t.post = postFor(g, { who: t.who }); if (!t.post) { if (++t.fails >= 5) giveUp(g, t, `I can find no way to ${nm}`); return { ms: 1800 }; } const w = await walk(g, s, t, t.post, nm, .6); return { ms: Math.min(900, w?.ms || 900) }; }
        face(g, posOf(o)); const [a, b] = TELL[t.say] ? pick(TELL[t.say]) : [`The boss says: ${t.say.replace(/^\w/, c => c.toUpperCase())}.`, 'Did they? In those words? Right.'];
        own(g, `${nm}! ${a}`); try { await kit().runLine(g, 'emote(wave)'); } catch {}
        setTimeout(() => { if (!byId(t.who) || o.defeated) return; face(o, posOf(g)); own(o, b); if (R.get(o.id)) R.adjust(o.id, t.say === 'rude' ? -3 : 4, t.say === 'rude' ? 'insulted on your orders' : t.say === 'joke' ? 'heard a joke' : 'a kind word'); badge(o, t.say === 'rude' ? '😠' : '😄'); }, 3800);
        next(g, t); return { ms: 5500 };
      }
      case 'hide': return raid.length ? flee(g, s) : null;
      case 'rest': {
        const m = m0(g); if (!t.lay && m) m.tired = Math.max(m.tired || 0, .4);
        if (t.lay && g.pose?.mode !== 'lie') { if (t.when) { t.lay = false; return null; } next(g, t); return { ms: 800 }; }
        const r = await rest(g, s); if (!r) { giveUp(g, t, 'there is no bed for me'); return { ms: 1500 }; }
        if (g.pose?.mode === 'lie') t.lay = true; else if (++t.fails > 25) giveUp(g, t, 'I can find no free bed'); return r;
      }
      case 'eat': { const m = m0(g); const r = await eat(g, s); if (!r) { giveUp(g, t, 'there is nothing in the canteen'); return { ms: 1500 }; } if (/^eating/.test(s.doing || '')) { if (!t.when) next(g, t); } return r; }
      case 'idle': {
        const lair = roomsOf('lair')[0]; doing(g, s, 'taking it easy, as you said');
        if (!t.post) { t.post = free(g, lair ? lair.cells.filter(c => passable(c.x, c.z)) : around(heart(), 2)); if (!t.post) return { ms: 4000 }; }
        return (await walk(g, s, t, t.post, lair ? 'the dormitory' : 'the furnace')) || { ms: 3500 };
      }
      case 'show': {
        doing(g, s, `${t.show === 'jig' ? 'dance' : t.show} for you`); t.times = (t.times || 0) + 1;
        if (t.times > 3) { next(g, t); return { ms: 600 }; }
        await kit().runLine(g, `emote(${{ jig: 'dance', jump: 'cheer', sing: 'cheer', spin: 'dance', kneel: 'bow', curtsy: 'bow', salute: 'wave' }[t.show] || t.show})`); return { ms: 3300 };
      }
    }
    return null;
  }
  async function turn(g, s) { const t = current(g, []); if (!t) return null; if (g.pose?.mode === 'lie' && t.act !== 'rest') kit().wake(g, s); return run(g, s, t, []); }
  const OWN = new Set(['guard', 'follow', 'attack', 'hide', 'patrol']);   // the rest wait for the raid to end, and are gone back to
  async function fight(g, s, raid) { const t = current(g, raid); if (!t || !OWN.has(t.act)) return null; if (g.pose?.mode === 'lie') kit().wake(g, s); return run(g, s, t, raid); }
  const away = g => { const t = of(g)[0]; return !!t && OWN.has(t.act) && t.act !== 'patrol' && J0(t.place) !== 'heart' && (!t.when || t.when === 'heroes'); };

  // ---------------------------------------------------------------- where the player sees it
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const label = g => { const ctx = ctxFor(g); return of(g).map(t => describe(t, ctx)).join(', then '); };
  let dirty = 0; function redraw() { dirty++; try { changed?.(); } catch {} }
  function row(g, on) { if (!of(g).length) return ''; on['promise:' + g.id] = () => { callOff(g.id); }; return ` <small class="promised">📌 promised: <b>${esc(label(g))}</b></small><button type="button" data-pick="promise:${esc(g.id)}" title="call it off">call off</button>`; }
  const card = g => of(g).length ? `!You have promised the boss: ${label(g)}. Now: ${g._job?.doing || 'on your way'}.` : 'You have promised the boss nothing at present: do not claim that you are guarding, following or fetching anything.';
  const tags = new Map();   // character id -> its label
  const mouse = { x: -1, y: -1, on: false };
  const move = e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.on = e.target?.id === 'renderCanvas' && !e.buttons; };
  addEventListener('pointermove', move, true);
  let frame = 0, hover = null;
  function drawTags() {
    if (++frame % 3) return;
    const S = api.scene, cam = S?.activeCamera, eng = S?.getEngine?.(), canvas = eng?.getRenderingCanvas?.(); if (!cam || !canvas) return;
    const box = canvas.getBoundingClientRect(), sx = box.width / eng.getRenderWidth(), sy = box.height / eng.getRenderHeight(), vp = cam.viewport.toGlobal(eng.getRenderWidth(), eng.getRenderHeight()), tm = S.getTransformMatrix();
    const at = (g, dy) => { const p = BAB().Vector3.Project(g.root.getAbsolutePosition().add(new (BAB().Vector3)(0, dy, 0)), BAB().Matrix.IdentityReadOnly, tm, vp); return { x: box.left + p.x * sx, y: box.top + p.y * sy, z: p.z }; };
    const locked = captives(), all = creatures().concat(kobolds(), locked).filter(g => g.root?.isEnabled?.() !== false), seen = new Set();
    if (mouse.on) { hover = null; let bz = Infinity; for (const g of all) { const f = at(g, 0), h = at(g, g.height || 1.2); if (f.z < 0 || f.z > 1) continue; const w = Math.max(14, (f.y - h.y) * .4); if (Math.abs(mouse.x - f.x) <= w && mouse.y >= h.y - 8 && mouse.y <= f.y + 8 && f.z < bz) { bz = f.z; hover = g; } } }
    else if (hover && !tags.get(hover.id)?.matches(':hover')) hover = null;
    for (const g of all) {
      const has = of(g).length > 0; if (g !== hover && !((has || locked.includes(g)) && api.state.selected === g)) continue;
      seen.add(g.id); let el = tags.get(g.id);
      if (!el) { el = document.createElement('div'); el.className = 'kpTag'; el.addEventListener('click', e => { e.stopPropagation(); if (e.target.closest('button')) callOff(g.id); }); document.body.appendChild(el); tags.set(g.id, el); }
      const c = R.get(g.id), html = locked.includes(g) ? `<b>${esc(g.id.replace(/\d+$/, '').replace(/_/g, ' '))}</b><br><span>${esc(captiveNote(g))}</span>` : `<b>${esc(g.id)}</b> <i>${esc(isImp(g) ? 'kobold' : `${KINDS[c?.kind]?.label || ''} · level ${c?.level || 1}`)}</i><br>` + (has && g._job?.doing === describe(of(g)[0], ctxFor(g), 'ing') && of(g).length < 2 ? '' : `<span>${esc(g._job?.doing || 'idle')}</span>${has ? '<br>' : ''}`) + (has ? `<span class="p">📌 promised: ${esc(label(g))}</span> <button type="button" title="call it off">✕</button>` : '');
      if (el._html !== html) el.innerHTML = el._html = html;
      const p = at(g, 0); el.hidden = p.z < 0 || p.z > 1 || p.x < -20 || p.x > innerWidth + 20 || p.y < 0 || p.y > innerHeight + 40; // (clear of the chat box and the screen's edges: above the creature when there is no room under it)
      const w = el.offsetWidth / 2, h = el.offsetHeight, d = document.getElementById('chatDock')?.getBoundingClientRect(), x = Math.max(w + 4, Math.min(innerWidth - w - 4, p.x)); let y = p.y + 10;
      if (y + h > innerHeight - 4 || d?.width && x + w > d.left && x - w < d.right && y + h > d.top && y < d.bottom) y = at(g, g.height || 1.2).y - h - 34;
      // (and clear of what is being said: under the bubble, 2026-12-20)
      for (const q of api.state.bubbles || []) { const r = q.div?.getBoundingClientRect?.(); if (r?.width && x + w > r.left && x - w < r.right && y + h > r.top && y < r.bottom && r.bottom + 4 + h < innerHeight) y = r.bottom + 4; }
      el.style.left = Math.round(x) + 'px'; el.style.top = Math.round(Math.max(54, y)) + 'px';
    }
    for (const [id, el] of tags) if (!seen.has(id)) { el.remove(); tags.delete(id); }
  }
  if (!document.getElementById('tfPromiseCss')) { const css = document.createElement('style'); css.id = 'tfPromiseCss'; css.textContent = `.kpTag{position:fixed;transform:translateX(-50%);z-index:24;padding:4px 9px;border-radius:9px;background:rgba(18,14,22,.86);color:#f3ead7;font:500 12px/1.35 system-ui,sans-serif;text-align:center;max-width:260px;pointer-events:none;border:1px solid rgba(255,211,138,.28)}
.kpTag i{opacity:.75;font-style:normal;font-size:11px}.kpTag .p{color:#ffd38a}.kpTag button{pointer-events:auto;border:1px solid rgba(255,211,138,.4);background:rgba(255,255,255,.1);color:#ffd38a;border-radius:6px;font:600 11px system-ui,sans-serif;padding:0 5px;margin-left:3px;cursor:pointer}
#tfPickBar .kp .promised{color:#ffd38a;opacity:1}`; document.head.appendChild(css); }
  let obs = null; const watch = () => { if (!obs && api.scene) obs = api.scene.onAfterRenderObservable.add(() => { try { drawTags(); } catch (e) { if (frame < 10) console.warn('[promise] label', e); } }); };
  watch();

  (W.tablefolkSaveHooks ||= {}).keeper_promises = { save: () => [...book], restore: x => { book.clear(); for (const [id, list] of x || []) if (byId(id) && Array.isArray(list) && list.length) book.set(id, list.map(t => ({ ...t, post: null, fails: 0, lay: false }))); redraw(); } };
  const P = { hear, aside(g, f) { talked.delete(g.id); speaking.add(g.id); try { f(); } finally { setTimeout(() => speaking.delete(g.id), 50); } }, turn, fight, away, row, card, label, of, history, callOff, drop: let_go, redrawn: () => dirty,
    give: (g, t) => { const ctx = ctxFor(g), why = unwilling(g, t) || impossible(g, t, ctx); if (!why) take(g, [t], ''); return why; },
    clear: () => { book.clear(); talked.clear(); history.length = 0; watch(); },
    dispose: () => { try { api.scene?.onAfterRenderObservable.remove(obs); } catch {} removeEventListener('pointermove', move, true); for (const el of tags.values()) el.remove(); tags.clear(); if (W.tablefolkSaveHooks?.keeper_promises) delete W.tablefolkSaveHooks.keeper_promises; } };
  return P;
}
