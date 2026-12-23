/* reflex.js -- quick decisions for characters ("System 1"), in every world. Optional: nothing here runs without a decision
 * model (app/decider-server.js: the player's own llama.cpp; app/decider.js), and a character it does not lead acts as before.
 *
 * Two speeds. The slow one ("System 2": the characters' brain, a package, the scenario) gives a character a DIRECTIVE now and
 * then: two or three sentences saying what it is about and what it does when something happens. The fast one ("System 1") reads
 * the directive and the moment, in words made by code (who is near, how far, who is under attack, its health and hunger), and
 * picks one core action and its target from a list, up to two or three times a second in danger. Code carries it out: the way
 * there, blows, doors. Unsure (< .7 in danger, < .55 else), the character goes on
 * as it would have without it (?reflex=map: it first looks at the map from above, sight.js, which holds the picture up for a moment).
 *
 *   in danger   (an enemy in sight within 8 steps, a raid within 10) every character with a mind: attack one of them, help
 *               someone under attack, get away, run home, keep still, carry on. Its own loop runs it, not live.js's round,
 *               so nobody waits for the brain.
 *   otherwise   a character with a directive somebody WROTE (not the one made by code) picks among the agency's activities
 *               (agency.js options: work, food, bed, people, places, a package's own), and breaks one off when something changes.
 *
 * The directive: set(g, text, { by, minutes }) > the scenario's agent "directive" > one the brain wrote (think(), a brain that
 * acts "middle" or "strong", in quiet moments) > one made by code from its personality, job and temper.
 *
 *   window.tablefolkReflex = { on, using, use(bool), directive(g) -> { text, by }, set(g, text|null, { by, minutes }),
 *     add(hook), remove(hook), leads(g), holds(g), carriesOn(g), pick(g, s, j, options), think(g, why), log(), stats() }
 *   hook (a package's; all parts optional): { mine(g) -> false: hands off, foes(g) -> [characters] instead of the engine's,
 *     lines(g, { foes }) -> [sentences], directive(g) -> text for the code-made one, options(g, { foes, s, j }) ->
 *     [{ key, label, doing, run(g, s, j) -> { ms } }] in danger, only: true -> its options replace the engine's }
 *   the scenario: "reflex": false (the world), an agent's "reflex": false or "directive": "..."; ?reflex=off for a page
 *   event tablefolk-reflex { agentId, key, label, confidence, ms, by, danger }
 * Loaded after agency.js, threats.js and decider-server.js; uses app.js globals.
 */
(function () {
  'use strict';
  const KEY = 'tablefolk.reflex', SURE = .7, CALM = .55, qs = new URLSearchParams(location.search), HOOKS = [], M = new Map(), LOG = [];
  const W = () => window.tablefolk, J = () => window.tablefolkJobs, X = () => J()?.kit, A = () => window.tablefolkAgency, P = () => window.tablefolkPlay, C = () => window.tablefolkCombat, D = () => window.tablefolkDecision;
  const cfgOf = g => W().getBrainConfig(g.id) || {}, now = () => performance.now(), gm = () => J()?.gm?.() ?? now() / 500, speed = () => window.tablefolkModes?.speed || 1;
  // (logicalPos stays at a walk's start until it ends)
  const posOf = g => (g.turnMove && g.root ? g.root.position : g.logicalPos) || g.root.position, dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), nice = t => String(t || '').replace(/_/g, ' ');
  const clip = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
  const nameOf = c => c === state.playerAvatar ? (document.getElementById('chatName')?.value.trim() || 'the traveller') : nice(window.tablefolkNameOf?.(c.id) || c.id);
  const agentOf = g => (window.tablefolkScenario?.active?.scn?.agents || []).find(a => a.id === g.id) || {};
  const alive = c => c && !c.defeated && !cfgOf(c).defeated;
  const R = g => { let r = M.get(g.id); if (!r || r.g !== g) M.set(g.id, r = { g, choice: null, at: 0, sig: '', asking: false, next: 0, busy: false, added: new Set(), lastFoe: 0 }); return r; };
  let use = (() => { if (qs.get('reflex') === 'off') return false; try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } })();
  const count = { asked: 0, acted: 0, unsure: 0, looked: 0, thought: 0, ms: 0 };
  let flying = 0, thinking = false, lastThink = -1e9, lastLook = -1e9;

  const hook = (g, k, ...a) => { for (const h of HOOKS) try { const v = typeof h[k] === 'function' ? h[k](g, ...a) : undefined; if (v != null) return v; } catch (e) { console.warn('[reflex] hook', k, e); } return null; };
  const slow = () => { const ms = window.tfDeciderServer?.state?.().ms; return ms > 1500; };   // (an answer that late is no reflex)
  const on = () => use && !!D()?.ready && !slow() && window.tablefolkScenario?.active?.scn?.reflex !== false && state.mind !== false;
  // whose body it may move: a character with a mind of its own, not the player's, an animal, a monster or a raider
  function mine(g) {
    if (!g || !g.root || g === state.playerAvatar || !alive(g) || g._threat || cfgOf(g).enabled === false) return false;
    if (P()?.isHostile?.(g) || P()?.isAnimal?.(g) || agentOf(g).reflex === false) return false;
    if (cfgOf(g).hostileTo?.player) return false;   // (a quarrel with the player: mind.js tempers)
    if (window.tablefolkModes?.mayAct?.(g) === false || window.tablefolkModes?.waiting?.() && !window.tablefolkModes?.engaged?.(g)) return false;
    return hook(g, 'mine') !== false;
  }
  const running = () => on() && window.tablefolkLive?.on && !window.tablefolkModes?.paused && !window.tablefolkModes?.holdLive?.() && !document.documentElement.classList.contains('world-loading');

  // ---------------------------------------------------------------- the directive
  function set(g, text, { by = 'package', minutes = 0 } = {}) {
    if (typeof g === 'string') g = state.characters.find(c => c.id === g); if (!g) return false; const r = R(g);
    r.said = text ? { text: clip(text, 420), by, until: minutes ? gm() + minutes : Infinity } : null; r.sig = ''; return true;
  }
  const written = g => { const r = R(g); if (r.said && r.said.until < gm()) r.said = null; const own = agentOf(g).directive; return r.said?.by !== 'brain' && r.said || (own ? { text: clip(own, 420), by: 'scenario' } : r.said || null); };
  function directive(g) {
    const w = written(g); if (w) return w;
    const h = hook(g, 'directive'); if (h) return { text: clip(h, 420), by: 'code' };
    const c = cfgOf(g), j = J()?.jobOf?.(g), fights = j && X()?.fighter?.(g, j);
    return { by: 'code', text: `${clip(c.personality, 220)} ${fights ? 'It is your job to fight whoever threatens this place; badly hurt, you get away.' : cfgOf(g).wielding ? 'If an enemy is close to you or to a friend, you attack it, unless you are timid by nature or badly hurt: then you run away. If no enemy is close, you go on with your day.' : 'You are no fighter and hold no weapon. If an enemy is close to you, you run away, unless you are fearless by nature. If no enemy is close, you go on with your day.'}` };
  }
  // the slow brain writes it: what this character means to do, and what it does when something happens
  async function think(g, why = '') {
    if (thinking || !A()?.ask) return null; thinking = true; lastThink = now(); const r = R(g), s = X().S(g), j = J().jobOf(g);
    try {
      const plan = s?.ag?.plan?.items?.filter(i => !i.done).map(i => i.label).slice(0, 4).join('; '), notes = window.tablefolkMind?.mindOf?.(g)?.notes;
      const text = await A().ask(g, `${A().situation(g, s, j)}${plan ? `\nYour plan: ${plan}.` : ''}${notes ? `\nYour notes: ${clip(notes, 300)}` : ''}${why ? `\n${why}` : ''}\n\nBetween the times you think, you act on instinct. Write your instinct its orders for the rest of the day, as yourself, by your own nature. They must hold for any enemy and any hour, not only for what is in front of you now. Exactly three short sentences:\n1. begins "You": what you are about today and whom you stand by.\n2. begins "If any enemy comes close to you, you": go at them, run away, run home, or take no notice (choose one), and what would change that.\n3. begins "If somebody is attacked near you, you": whom you help and whom you do not.\nOnly the three sentences, no speech.`, { max: 110, kind: 'directive', priority: 1 });
      const t = clip(String(text || '').replace(/^\s*[1-3][.)]\s*/gm, '').replace(/^["“]|["”]$/g, ''), 420); if (t.length < 25 || !/\b(you|if)\b/i.test(t)) return null;
      r.said = { text: t, by: 'brain', until: gm() + 240 }; r.stale = false; r.sig = ''; count.thought++; return r.said;
    } finally { thinking = false; r.thoughtAt = now(); }
  }
  const capable = () => /middle|strong/.test(A()?.acting?.() || '') && !!W()?.brainReady?.();
  function thinkTick() {
    if (thinking || !capable() || now() - lastThink < 15000 || window.tablefolkModes?.waiting?.() || !(window.tablefolkLive?.quiet?.() ?? true) || state.npcBusy || P()?.busy) return;
    const me = state.playerAvatar, all = state.characters.filter(g => mine(g) && J()?.handles?.(g) && !(written(g) && written(g).by !== 'brain') && (!R(g).said || R(g).stale) && now() - (R(g).thoughtAt || -1e9) > 60000 && !R(g).danger && g.pose?.mode !== 'lie');
    if (me) all.sort((a, b) => dist(posOf(a), posOf(me)) - dist(posOf(b), posOf(me))); if (all[0]) think(all[0]).catch(e => console.warn('[reflex] think', e));
  }

  // ---------------------------------------------------------------- the moment, in words
  // (north -z, south +z, east -x, west +x)
  function way(a, b) { const e = a.x - b.x, s = b.z - a.z, x = Math.abs(e) > Math.abs(s) * .4 ? (e > 0 ? 'east' : 'west') : '', z = Math.abs(s) > Math.abs(e) * .4 ? (s > 0 ? 'south' : 'north') : ''; return [z, x].filter(Boolean).join('-'); }
  const steps = d => d < 1.6 ? 'right beside' : `${Math.round(d)} steps`;
  const kindOf = c => { const t = c._threat && window.tablefolkThreats?.label?.(c); return nice(t || (String(c.charModel || '').toLowerCase() !== c.id.toLowerCase() ? c.charModel : '') || ''); };
  const called = c => { const k = kindOf(c), n = nameOf(c); return k && !n.toLowerCase().includes(k.toLowerCase()) ? `${n} (${k})` : n; };
  function foesOf(g) {
    const h = hook(g, 'foes'); if (h) return h.filter(alive);
    const p = posOf(g), out = new Set(window.tablefolkMind?.foes?.(g, 8) || []);
    for (const t of window.tablefolkThreats?.active?.() || []) if (alive(t) && dist(posOf(t), p) <= 10 && (window.tablefolkThreats.scares?.(t) || X()?.fighter?.(g, J()?.jobOf?.(g)))) out.add(t);
    return [...out].filter(alive).sort((a, b) => dist(posOf(a), p) - dist(posOf(b), p)).slice(0, 5);
  }
  const friendsOf = (g, foes) => [...state.characters, state.playerAvatar].filter(c => c && c !== g && alive(c) && !foes.includes(c) && !c._threat && !P()?.isHostile?.(c) && !P()?.isAnimal?.(c) && dist(posOf(c), posOf(g)) <= 9).sort((a, b) => dist(posOf(a), posOf(g)) - dist(posOf(b), posOf(g))).slice(0, 5);
  const hpOf = g => C()?.hpOf?.(g) || { hp: cfgOf(g).hp ?? 10, max: cfgOf(g).maxHp ?? 10 };
  const health = g => { const h = hpOf(g), q = h.hp / Math.max(1, h.max); return q > .85 ? 'unhurt' : q > .55 ? 'hurt' : q > .3 ? 'badly hurt' : 'close to falling'; };
  function moment(g, s, foes, friends) {
    const p = posOf(g), m = window.tablefolkMind?.mindOf?.(g) || {}, here = X()?.placeAt?.(p.x, p.z), held = cfgOf(g).wielding, out = [`You are ${nameOf(g)}. You are ${health(g)}${held ? `, with a ${nice(held)} in your hand` : ''}${here ? `, at the ${nice(here.id)}` : ''}.`];
    for (const f of foes.slice(0, 3)) out.push(`Enemy: ${called(f)}, ${steps(dist(p, posOf(f)))} ${dist(p, posOf(f)) < 1.6 ? 'you' : way(p, posOf(f)) + ' of you'}, ${health(f)}.`);
    if (foes.length > 3) out.push(`And ${foes.length - 3} more enemies.`); if (!foes.length) out.push('No enemy is near.');
    for (const c of friends) { const f = foes.find(f => dist(posOf(f), posOf(c)) < 1.9); out.push(`${nameOf(c)} is ${steps(dist(p, posOf(c)))} ${dist(p, posOf(c)) < 1.6 ? 'you' : 'away'}${f ? `, with ${nameOf(f)} at them, ${health(c)}` : ''}.`); }
    if ((m.hunger || 0) >= .55) out.push(m.hunger >= .8 ? 'You are starving.' : 'You are hungry.'); if ((m.tired || 0) >= .7) out.push('You are very tired.');
    for (const l of HOOKS.flatMap(h => { try { return h.lines?.(g, { foes, friends }) || []; } catch { return []; } })) out.push(l);
    const r = R(g); if (r.struck && now() - r.struck < 4000) out.push('You have just been struck.');
    out.push(`You are now: ${r.choice?.doing || s?.doing || 'standing about'}.`); return out.join(' ');
  }

  // ---------------------------------------------------------------- what it can do in danger; code carries it out
  const halt = g => { if (!g.turnMove) return; const p = g.root.position, x = p.x, z = p.z; delete g.turnMove; try { setCharacterLogicalPosition(g, new BABYLON.Vector3(x, 0, z)); } catch {} if (g.anim === 'walk') { g.anim = 'idle'; try { playRig(g, 'idle', true); } catch {} } };
  const RING = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
  function strike(g, foe) {
    const r = R(g), p = posOf(g), q = posOf(foe), d = dist(p, q), reach = (C()?.REACH ?? 1.6) - .05;
    if (d > reach) {
      if (g.turnMove && r.goal && dist(r.goal, q) < 2) return 250; halt(g);
      const cells = RING.map(([a, b]) => ({ x: Math.round(q.x) + a, z: Math.round(q.z) + b })).filter(c => cellPassable(c.x, c.z) && !occupantAt(c.x, c.z, g)).sort((a, b) => dist(a, p) - dist(b, p));
      for (const c of cells.slice(0, 4)) if (J().walkTo(g, c.x, c.z)) { r.goal = c; return 300; } return 900;
    }
    halt(g); if (now() - (r.blow || 0) < 1500 / speed()) return 200; r.blow = now() + Math.random() * 500;
    C()?.attack?.(g, foe === state.playerAvatar ? 'player' : foe.id); return 700;
  }
  // the open square nearby that is farthest from them all (a few tried: the way there may lead past them)
  function away(g, foes) {
    const r = R(g), p = posOf(g), far = c => Math.min(...foes.map(f => dist(posOf(f), c)));
    if (!foes.length) return 800; if (g.turnMove && r.goal && far(r.goal) > 4 && dist(r.goal, p) > .5) return 300; if (far(p) > 9) { halt(g); return 700; }
    const cells = []; for (let x = -7; x <= 7; x++) for (let z = -7; z <= 7; z++) { const c = { x: Math.round(p.x) + x, z: Math.round(p.z) + z }, d = Math.hypot(x, z); if (d < 2 || d > 7.5 || !cellPassable(c.x, c.z) || occupantAt(c.x, c.z, g)) continue; const f = foes[0], u = posOf(f), n = dist(u, p) || 1, back = ((p.x - u.x) * x + (p.z - u.z) * z) / n / d; cells.push({ ...c, v: far(c) + back * 2 - d * .1 }); }
    cells.sort((a, b) => b.v - a.v); halt(g); for (const c of cells.slice(0, 6)) if (J().walkTo(g, c.x, c.z)) { r.goal = c; return 300; } return 900;
  }
  function dangerOptions(g, s, j, foes, friends) {
    const own = [], add = h => { try { return h.options?.(g, { foes, friends, s, j }) || []; } catch (e) { console.warn('[reflex] options', e); return []; } };
    for (const h of HOOKS) { const o = add(h); if (h.only && o.length && hook(g, 'foes')) return [...o, carry(g)]; own.push(...o); }
    // (who is at a friend is one option with its reason: "attack it" and "help them" as two split the vote)
    const at = f => friends.find(c => dist(posOf(f), posOf(c)) < 1.9), near = f => dist(posOf(f), posOf(g)) < 1.6 ? 'right beside you' : steps(dist(posOf(f), posOf(g))) + ' away';
    const list3 = foes.slice(0, 3); for (const f of foes.slice(3)) if (at(f) && list3.length < 4) list3.push(f);
    const out = list3.map(f => { const c = at(f); return { key: 'fight:' + f.id, label: c ? `go and help ${nameOf(c)}: attack ${called(f)}, ${near(f)}` : `attack ${called(f)}, ${near(f)}`, doing: c ? `helping ${nameOf(c)}` : `fighting ${nameOf(f)}`, run: () => alive(f) ? { ms: strike(g, f) } : null }; });
    out.push({ key: 'away', label: `run away from ${foes.length > 1 ? 'them' : nameOf(foes[0])}`, doing: 'getting away', run: () => ({ ms: away(g, foesOf(g)) }) });
    if (s?.home && X()?.hideHome && !X().inPlace(s.home, posOf(g).x, posOf(g).z)) out.push({ key: 'home', label: 'run home and stay indoors', doing: 'running home', run: async () => ({ ms: Math.min(900, (await X().hideHome(g, s, j, false))?.ms || 900) }) });
    out.push({ key: 'still', label: 'keep still and do nothing', doing: 'keeping still', run: () => { halt(g); return { ms: 600 }; } }, ...own, carry(g)); return out;
  }
  // (what it was at before the danger: "go on with what you were doing" said to somebody running meant running)
  const carry = g => { const b = R(g).before; return { key: 'carry', label: `take no notice of the enemy and go on with your day${b ? ` (${clip(b, 50)})` : ''}`, doing: '' }; };

  // ---------------------------------------------------------------- asking
  async function ask(g, state, list, more = {}) {
    const ids = list.map((o, i) => 'o' + (i + 1)), t0 = now(), dir = directive(g), full = `${dir.text}\n${state}`;
    count.asked++; flying++;
    try {
      const a = (await D().decide(full, { q: { type: 'choice', instructions: `Following these orders to the letter, what does ${nameOf(g)} do now?`, criteria: Object.fromEntries(list.map((o, i) => [ids[i], o.label])) } }, more))?.q;
      const o = list[ids.indexOf(a?.choice)]; if (!o) return null; const ms = Math.round(now() - t0), P = a.probabilities || {}, sort = o => /^fight/.test(o.key) ? 'fight' : /^(away|home)$/.test(o.key) ? 'flee' : /^(step|routine)/.test(o.key) ? 'work' : o.key;
      // (two ways of the same thing, one enemy or the other, away or home, this step of its work or all of it, share their votes)
      const sure = Math.max(a.confidence ?? 0, list.reduce((n, x, i) => n + (sort(x) === sort(o) ? +P[ids[i]] || 0 : 0), 0)); count.ms += ms;
      LOG.push({ t: Math.round(gm()), id: g.id, by: dir.by, directive: dir.text, state, options: list.map(o => o.label), choice: o.label, key: o.key, sure: +sure.toFixed(2), ms, map: !!more.images }); if (LOG.length > 400) LOG.shift();
      return { o, sure, ms };
    } finally { flying--; }
  }
  // unsure: once more with the map from above, only with ?reflex=map: drawing it holds the picture up for 0.15-0.2 s, and for 5 s the
  // first time in a village (2026-12-22), and words alone did better (brains.md, "Deciders that see"). At most every 4 s in all
  async function look(g, words, list) {
    if (qs.get('reflex') !== 'map' || now() - lastLook < 4000 || !window.tfDeciderServer?.state?.().on || !window.tablefolkSight?.mapPicture) return null; lastLook = now();
    const pic = await window.tablefolkSight.mapPicture(g, { radius: 8, size: 512 }).catch(() => null); if (!pic?.url) return null; count.looked++;
    return ask(g, `${words}\nThe picture is the map from above, north at the top. ${[].concat(pic.legend || []).join(' ')}`, list, { images: [pic.url] });
  }
  async function decide(g, r, s, j, foes, friends) {
    r.asking = true; r.at = now(); const list = dangerOptions(g, s, j, foes, friends), words = moment(g, s, foes, friends);
    try {
      let a = await ask(g, words, list); if (a && a.sure < SURE) { const b = await look(g, words, list); if (b && b.sure > a.sure) a = b; }
      if (!a || !r.danger || !mine(g)) return;
      r.unsure = a.sure < SURE; if (r.unsure) { count.unsure++; if (r.choice && !list.some(o => o.key === r.choice.key)) release(g, r); return; }
      // (no dithering: within a second and a half of the last change only a surer answer, or a blow taken, turns it round)
      if (r.choice?.key === a.o.key) { r.choice = { ...a.o, since: r.choice.since }; return; }
      if (r.choice && now() - r.choice.since < 1500 && a.sure < .88 && now() - (r.struck || 0) > 1500) return;
      const kept = r.choice?.key.split(':')[0] === a.o.key.split(':')[0]; if (!a.o.run && r.choice?.run) release(g, r); halt(g); r.goal = null; r.choice = { ...a.o, since: now() }; r.next = 0; count.acted++;
      if (a.o.doing) { if (g.pose) try { g.pose.mode === 'lie' && X()?.wake ? X().wake(g, s) : window.tablefolkUses?.standUp?.(g, true); } catch {} if (!kept || a.o.key.includes(':')) X()?.setDoing?.(g, s, a.o.doing); }
      dispatchEvent(new CustomEvent('tablefolk-reflex', { detail: { agentId: g.id, key: a.o.key, label: a.o.label, confidence: a.sure, ms: a.ms, by: directive(g).by, danger: true } }));
    } catch (e) { console.warn('[reflex]', g.id, e); } finally { r.asking = false; }
  }
  function release(g, r) { if (!r.choice) return; const ran = !!r.choice.doing; r.choice = null; r.goal = null; if (ran) { halt(g); const s = g._job; if (s) { s.doing = ''; s.sub = {}; } } }
  async function carryOut(g, r, s, j) {
    if (r.busy || now() < r.next || !r.choice?.run) return; r.busy = true; const c = r.choice;
    try { const x = await c.run(g, s, j); if (r.choice !== c && r.choice?.key !== c.key) return; if (!x) { release(g, r); r.sig = ''; } r.next = now() + (x?.ms ?? 300) / speed(); }
    catch (e) { console.warn('[reflex]', c.key, e); r.next = now() + 1500; } finally { r.busy = false; }
  }
  // ---- the loop: danger only (calm choices are asked for where an activity ends: agency.js)
  function tick() {
    if (!running()) { for (const [id, r] of M) if (r.choice || r.danger) { r.danger = false; release(r.g, r); } return; }
    const list = []; for (const g of state.characters) {
      const r = R(g); if (!mine(g)) { if (r.danger) { r.danger = false; release(g, r); } continue; }
      const foes = foesOf(g); if (foes.length) { r.lastFoe = now(); if (g.pose?.mode === 'lie' && dist(posOf(foes[0]), posOf(g)) > 5) continue; if (!r.danger) r.before = g._job?.doing || ''; r.danger = true; list.push([g, r, foes, dist(posOf(foes[0]), posOf(g))]); }
      else if (r.danger && now() - r.lastFoe > 1500) { r.danger = false; r.sig = ''; release(g, r); r.stale = true; }
    }
    list.sort((a, b) => a[3] - b[3]);
    for (const [g, r, foes] of list) {
      const s = X()?.S?.(g), j = J()?.jobOf?.(g); if (!s) continue; carryOut(g, r, s, j);
      if (r.asking || flying >= 3) continue; const friends = friendsOf(g, foes), hp = hpOf(g); if (hp.hp < (r.hp ?? hp.hp)) r.struck = now(); r.hp = hp.hp;
      // asked again when the picture has changed, else every two seconds
      const near = d => d < 1.6 ? 0 : d < 3.5 ? 1 : d < 6 ? 2 : 3, sig = [foes.map(f => f.id + near(dist(posOf(f), posOf(g))) + health(f)), friends.map(c => c.id + foes.some(f => dist(posOf(f), posOf(c)) < 1.9)), health(g), directive(g).text].join();
      if (now() - r.at < (sig === r.sig ? r.unsure ? 2500 : 2000 : 350)) continue; r.sig = sig; decide(g, r, s, j, foes, friends);
    }
  }
  setInterval(() => { try { tick(); } catch (e) { console.warn('[reflex] tick', e); } }, 150);
  setInterval(() => { try { if (running()) thinkTick(); } catch (e) { console.warn('[reflex]', e); } }, 2000);
  addEventListener('tablefolk-scenario-started', e => { if (!e.detail?.sub) { M.clear(); lastThink = now(); } });

  // ---------------------------------------------------------------- calm: what next (agency.js asks), and a reason to break off
  const leads = g => on() && mine(g) && !!written(g);
  // options: agency.js options(); -> { opt, why, sure } | null (not led, or unsure: the brain or code chooses)
  async function pick(g, s, j, options, cur = null) {
    if (!leads(g) || flying >= 3) return null;
    const list = options.filter(o => !/^(other|agenda|goal)$/.test(o.kind) && o.key !== cur?.key).slice(0, 14); if (cur) list.unshift({ key: 'carry', label: `go on with what you are doing (${clip(cur.doing || cur.label, 60)})` }); if (!list.length) return null;
    const p = posOf(g), h = window.tablefolkClock?.now?.()?.hour ?? 12, a = await ask(g, `It is ${Math.floor(h)} o'clock. ${moment(g, s, [], friendsOf(g, []))}${s?.ag?.results?.length ? ` You last did: ${s.ag.results.slice(-2).map(r => `${r.label} (${r.outcome})`).join('; ')}.` : ''}`, list);
    if (!a) return null; if (a.sure < CALM) { count.unsure++; return null; } if (a.o.key === 'carry') return null; count.acted++;
    dispatchEvent(new CustomEvent('tablefolk-reflex', { detail: { agentId: g.id, key: a.o.key, label: a.o.label, confidence: a.sure, ms: a.ms, by: directive(g).by, danger: false } }));
    return { opt: a.o, why: clip(directive(g).text, 100), sure: a.sure };
  }
  // while it is at something: who is about, its hunger, its orders; a change is worth one question (at most every 10 s)
  async function turnAside(g, s, j, act) {
    if (!leads(g) || act.kind === 'eat' || act.kind === 'sleep') return null; const r = R(g), m = window.tablefolkMind?.mindOf?.(g) || {}, sig = [friendsOf(g, []).map(c => c.id).sort(), Math.floor((m.hunger || 0) * 4), Math.floor((m.tired || 0) * 4), directive(g).text].join();
    if (r.calm === undefined) { r.calm = sig; return null; } if (sig === r.calm || r.askingCalm || now() - (r.calmAt || 0) < 10000) return null; r.calm = sig; r.calmAt = now(); r.askingCalm = true;
    try { const x = await pick(g, s, j, A().options(g, s, j), act); return x && x.sure >= .8 ? x : null; } finally { r.askingCalm = false; }
  }

  const add = h => { if (h && !HOOKS.includes(h)) HOOKS.push(h); }, remove = h => { const i = HOOKS.indexOf(h); if (i >= 0) HOOKS.splice(i, 1); };
  window.tablefolkReflex = { get on() { return on(); }, get using() { return use; }, use(v) { use = !!v; try { localStorage.setItem(KEY, use ? 'on' : 'off'); } catch {} return use; }, directive, set, think, add, remove, leads, pick, turnAside,
    // it is being run here now: live.js leaves it alone. carriesOn: it takes no notice of the danger (jobs.js: no reflex of code's own)
    holds: g => { const r = M.get(g?.id); return !!(r?.g === g && r.choice?.run); }, carriesOn: g => { const r = M.get(g?.id); return !!(r?.g === g && r.choice?.key === 'carry'); }, choice: g => M.get(g?.id)?.choice || null,
    strike, away, halt, foes: foesOf, log: () => LOG.slice(), stats: () => ({ ...count, ms: count.asked ? Math.round(count.ms / count.asked) : null, leading: [...M.values()].filter(r => r.choice).map(r => `${r.g.id}: ${r.choice.key}`) }) };
})();
