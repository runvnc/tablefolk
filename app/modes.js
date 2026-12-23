/* modes.js -- the game modes: how time and the model are shared between the player and the world.
 * The rules are in modes-core.js (Node tests them); this wires them to the game.
 *
 *   living     (the default) the world runs in real time, as before. The player's conversation goes to
 *              the front of the model queue (world-integration.js), replies stream into a bubble while
 *              the player walks on, and only characters within "modeRadius" squares (default 12; 0:
 *              everyone) use the model: the others run on rails, with no model, until they come near.
 *   adventure  the world runs on rails (code only) while the player explores. Engaging a character
 *              (talking to it, giving it something, opening its menu, or being spoken to by it) opens an
 *              encounter: it, and whoever it was talking with nearby, use the model at their autonomy
 *              level; others who speak to them join. The world around goes slower ("encounterWorld":
 *              "slow", a quarter speed, the default), stands still ("pause") or runs on ("run"). The
 *              encounter ends when the player walks away (every member farther than earshot + 2) or the
 *              talk has been idle for 90 s; each member then keeps a memory of it (mind.js) and goes back
 *              to rails, with what it learnt of the player (wants, promises, trust) carried over.
 *   turns      time moves only when the player ends a turn (the End turn button, Space or N). In a turn
 *              the player walks up to "turnMoves" squares (default 6) and may talk, give and use freely;
 *              the one spoken to answers on its turn. Then everyone within "modeRadius" takes exactly
 *              one turn, nearest first (live.js turnOf: its autonomy level decides how), each with a
 *              "thinking…" marker, and the clock jumps "turnMinutes" (default 10). Works in the tabletop
 *              view too (?tabletop=1: click a square to walk there). While the player decides, the
 *              first character's model call starts early only when nothing the player can do this turn
 *              can reach it (modes-core.js independent); at its turn it is used only if its prompt is
 *              still the same, else the model is asked again (world-integration.js).
 * Set by: the scenario's "mode", a section's own "mode", switches ("mode" in a trigger's, menu's or
 * workflow's "do", a director event's "mode", tablefolkModes.set), the situation ("modeWhen": {"fight":
 * "turns", "talk": "adventure", "indoors": "turns"}), the player's choice in Settings ("How the game
 * runs"), and ?mode= in the link (tests). modes-core.js resolve() has the order.
 * Walk-in worlds (2026-12-03): a living world with the player's avatar and no God / command play
 * (powers.js commandWorld) that sets no mode runs as adventure ("walk-in": the day on rails, the model only
 * for whoever the player engages, no mode line, the world around at full speed) until the player presses
 * "let them live" (live.js: letLive(true), living; again: back). A character the player engages (talks to,
 * gives to, opens a menu on, attacks) stops where it is and faces the player while the exchange lasts.
 * Engaged (2026-12-04, every mode and world: engaged(g), the one test every mover asks): the avatar within 3
 * squares and the chat box focused on it, or it selected / faced with the player standing, or a line or deed in
 * the last 25 s or its reply on the way (then out to 5 squares). No job, routine, idle step or wander (live.js),
 * walks refused unless toward the player or asked for (mayWalkTo: app.js walk and the walk primitives), a walk
 * under way stopped. "live": "wait" worlds (waiting()): nobody acts or thinks until engaged.
 * Pause while the player is busy (living worlds, observer or opted in): typing in a text box, a menu open
 * (menus.js), a tool or the pick strip of the power bar (Mark, Orders, a power), holdFor(reason, on) from
 * other code, or the player's own pause (live.js P / the pause buttons). Paused: the live loop and the
 * clock stand, and no background model call starts (world-integration.js passes holdQueue to the model
 * queue; the player's own calls, priority 2, go on); it resumes 3 s after the interaction ends and the
 * addressed character's reply is done. The pill under the top bar says why, with Resume.
 *
 *   window.tablefolkModes = { mode(), source, set(mode, why), setting(), setSetting(v), mayThink(g),
 *     whyNot(g), inEncounter(g), encounter: { open, members, end(reason) }, engage(id, why), clockRate(), speed, setSpeed(k) (1, 2, 4: the
 *     clock that much faster, turns that much sooner; a God game's fast-forward),
 *     holdLive(), holdReplies(), mayAct(c), paceFactor(c), blockStep(), stepTaken(), endTurn(),
 *     walkIn(), letLive(on?), engaged(c), mayWalkTo(c, {x,z}|null), waiting(), holdStill(c) (= engaged), engagedAt(id), paused, pauseWhy, holdQueue(), holdFor(reason, on), resume(),
 *     turn: { round, busy, actor, left }, options, diagRow(), noteEarly(g, used) }
 * Events: tablefolk-mode { mode, was, source }; tablefolk-encounter { phase: open|end, members, why,
 *   reason, lines, seconds }; tablefolk-turn { agentId, round } (a character's turn in a round begins);
 *   tablefolk-round { round, order, early } (a round is over)
 * Loaded after agency.js (and live.js, clock.js, play.js); uses app.js globals (state, getBrainConfig).
 */
(function () {
  const C = window.tablefolkModesCore;
  const qs = new URLSearchParams(location.search);
  const urlMode = C.normalize(qs.get('mode'));
  const urlRadius = qs.has('modeRadius') && Number.isFinite(+qs.get('modeRadius')) ? Math.max(0, +qs.get('modeRadius')) : null;
  const KEY = 'tablefolk.mode';
  const P = () => window.tablefolkPlay;
  const scn = () => window.tablefolkScenario?.active?.scn || null;
  const here = () => window.tablefolkScenario?.here?.() || scn();
  const me = () => state.playerAvatar;
  const posOf = g => g.logicalPos || g.root.position;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const byId = id => (state.characters || []).find(c => c.id === id);
  const pname = () => document.getElementById('chatName')?.value.trim() || 'the traveller';
  const ear = () => +state.earshot > 0 ? +state.earshot : 6;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (fn, ms) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await sleep(60); };
  const emit = (name, detail) => { try { dispatchEvent(new CustomEvent(name, { detail })); } catch {} };
  const toast = (t, type = 'info') => window.tablefolkToast?.(t, { type });
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LABEL = { living: 'Living world', adventure: 'Adventure', turns: 'Turn by turn' };

  // ---------------------------------------------------------------- which mode
  function setting() { try { return C.normalize(localStorage.getItem(KEY)) || 'world'; } catch { return 'world'; } }
  function setSetting(v) { try { if (C.normalize(v)) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch {} refresh(); renderPick(true); }
  let O = C.options({}), switched = null, situation = {}, current = 'living', source = 'default', lastFightAt = -1e9;
  function readOptions() {
    const h = here() || {}, w = scn() || {}, f = k => h[k] ?? w[k];
    O = C.options({ modeRadius: urlRadius ?? f('modeRadius'), encounterWorld: f('encounterWorld'), turnMoves: f('turnMoves'), turnMinutes: f('turnMinutes') });
    O.ewSet = !!f('encounterWorld');
  }
  // Fights (2026-12-13): "realtime" (the default: nobody waits on anybody, play.js) or "turns": a fight runs in
  // turn mode, the End turn bar until 6 s after the last foe in reach. The player's choice in Settings, else the
  // world's "fights", else its "modeWhen": { "fight": "turns" }. The link's ?mode= still wins.
  const FKEY = 'tablefolk.fights';
  function fightSetting() { try { const v = localStorage.getItem(FKEY); return v === 'turns' || v === 'realtime' ? v : 'world'; } catch { return 'world'; } }
  function setFightSetting(v) { try { if (v === 'turns' || v === 'realtime') localStorage.setItem(FKEY, v); else localStorage.removeItem(FKEY); } catch {} refresh(); renderPick(true); }
  function fightTurns() { const f = fightSetting(); return f === 'world' ? (here()?.fights ?? scn()?.fights) === 'turns' : f === 'turns'; }
  function whenOf() { const w = here()?.modeWhen || scn()?.modeWhen || null; return fightTurns() ? { ...(w || {}), fight: 'turns' } : w; }
  function compute() {
    const h = here(), w = scn();
    if (!urlMode && fightTurns() && situation.fight && me()) return { mode: 'turns', source: 'when fight' };
    return C.resolve({ url: urlMode, setting: setting() === 'world' ? null : setting(), when: whenOf(), situation, switched, section: h && h !== w ? h.mode : null, world: w?.mode,
      // a world with no mode on Bonsai 2.5 27B on a ~12 GB card: adventure (its replies take 8 s there against 16-26 s
      // in living, where the village's calls queue ahead: brains.md "Rented-card checks"); living elsewhere
      walkIn: walkIn(), letLive: letLiveOn,
      brain: window.tablefolkTightCard?.() ? 'adventure' : null });
  }
  // a living world the player walks around in, with no God / command play (powers.js commandWorld): interact-only
  // by default (modes-core.js resolve: adventure, source "walk-in"), living when the player lets them live
  let letLiveOn = false;
  function walkIn() { const w = scn(); return !!(w && w.live && me() && !(window.tablefolkBar?.commandWorld?.() ?? false)); }
  function letLive(on) { if (on === undefined) return letLiveOn; letLiveOn = !!on; window.tablefolkDiag?.note?.('mode', on ? 'let them live (the player)' : 'interact-only again (the player)'); refresh(); return letLiveOn; }
  function refresh(quiet = false) {
    const r = compute(), was = current, wasSource = source;
    current = r.mode; source = r.source;
    if (current !== was) changed(was, quiet);
    // a turn-based fight (2026-12-13): unmistakable as it starts and as it ends
    const fightNow = current === 'turns' && source === 'when fight', fightWas = was === 'turns' && wasSource === 'when fight';
    if (fightNow && !fightWas) fightCall(true); else if (fightWas && !fightNow) fightCall(false);
    hud();
  }
  function set(m, why = 'switched') {
    if (!C.normalize(m)) { console.warn('[modes] not a mode:', m); return false; }
    switched = m; window.tablefolkDiag?.note?.('mode', `switched to ${m} (${why})`);
    refresh(); return true;
  }
  function changed(was, quiet) {
    window.tablefolkDiag?.note?.('mode', `${LABEL[current]} (${describeSource()})`);
    if (was === 'turns' || current === 'turns') { budget.reset(O.turnMoves); turnBar(current === 'turns'); }
    if (current === 'turns') schedulePrefetch();
    if (!quiet) announce();
    emit('tablefolk-mode', { mode: current, was, source });
    renderPick();
  }
  // the big call in the middle of the screen as a turn-based fight starts or ends (the turn bar stays red meanwhile)
  let fightTimer = 0;
  function fightCall(on) {
    let el = document.getElementById('fightCall');
    if (!el) { el = document.createElement('div'); el.id = 'fightCall'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.className = on ? 'start' : 'end';
    el.innerHTML = on ? `<b>⚔ Turn-based encounter</b><span>Move up to ${O.turnMoves} squares and strike once, then End turn (Space). Then every foe and everyone near takes a turn.</span>`
      : `<b>The encounter is over</b><span>Back to real time.</span>`;
    el.classList.add('show'); clearTimeout(fightTimer); fightTimer = setTimeout(() => el.classList.remove('show'), on ? 3600 : 2200);
    window.tablefolkSfx?.play?.(on ? 'swingHeavy' : 'swing');
  }
  function announce() {
    if (source === 'walk-in') return;
    if (current === 'turns' && source === 'when fight') return;   // fightCall says it
    toast({
      living: 'Living world: everyone lives in real time.',
      adventure: 'Adventure: the world runs by itself while you explore. Talk to someone and they think for themselves until you walk away.',
      turns: `Turn by turn: walk up to ${O.turnMoves} squares, talk, give or use, then End turn (Space or N). Everyone near takes one turn.`,
    }[current]);
  }
  function describeSource() {
    return { link: 'set by the link (?mode=)', setting: 'your choice in Settings', switched: 'switched by the story', section: 'this place\'s own', world: 'this world\'s', default: 'the default', 'walk-in': 'a world you walk in: characters think when you engage them; "let them live" for more', 'let them live': 'you let them live' }[source] || (source.startsWith('when ') ? 'while ' + { fight: 'in a fight', talk: 'talking', indoors: 'indoors' }[source.slice(5)] : source);
  }
  // the situation, for "modeWhen" (checked every 400 ms)
  function sense() {
    const when = whenOf(), p = me();
    if (!when || !p || p.defeated) { situation = {}; return; }
    const pp = posOf(p), now = performance.now();
    if (when.fight && state.characters.some(c => !c.defeated && !getBrainConfig(c.id).defeated && (P()?.isHostile?.(c) || P()?.hostileTarget?.(c)) && dist(posOf(c), pp) <= 5 && (window.tablefolkDark?.visible?.(posOf(c).x, posOf(c).z) ?? true))) lastFightAt = now;
    const k = Math.round(pp.x) + ',' + Math.round(pp.z);
    situation = {
      fight: now - lastFightAt < 6000,   // a fight holds for 6 s after the last foe in reach (no flicker)
      talk: enc.open,
      indoors: !!when.indoors && (window.tablefolkRoofs?.rooms || []).some(r => r?.cells?.has?.(k)),
    };
  }
  setInterval(() => { sense(); refresh(); }, 400);

  // ---------------------------------------------------------------- the encounter (adventure mode; "talk" anywhere)
  const enc = C.createEncounter({ now: () => performance.now() });
  let lastWords = '';
  const talks = g => g && !g.defeated && !getBrainConfig(g.id).defeated && !P()?.isAnimal?.(g) && (!P()?.isHostile?.(g) || P()?.talksToo?.(g));
  function engage(id, why = 'talk') {
    const g = byId(id); if (!talks(g)) return false;
    const was = enc.open, pp = me() ? posOf(me()) : posOf(g);
    // the others in its conversation, within earshot of the player
    const others = (window.tablefolkTalk?.activeConvos?.() || []).filter(c => c.a === id || c.b === id).map(c => c.a === id ? c.b : c.a)
      .filter(o => { const x = byId(o); return talks(x) && dist(posOf(x), pp) <= ear(); });
    enc.start(id, others, why);
    if (!was) { lastWords = ''; emit('tablefolk-encounter', { phase: 'open', members: enc.members, why }); window.tablefolkDiag?.note?.('mode', `encounter with ${enc.members.join(', ')} (${why})`); }
    hud(); return true;
  }
  function endEncounter(reason) {
    const s = enc.end(reason); if (!s) return null;
    // each member remembers it (mind.js memories; what it learnt of the player, its wants and promises, is kept
    // there already and goes on into its rails prompts)
    if (s.lines > 0) for (const id of s.members) { const g = byId(id); if (g && !g.defeated) try { window.tablefolkMind?.addMemory?.(g, `You talked with ${pname()}${s.members.length > 1 ? ' (with ' + s.members.filter(x => x !== id).join(', ') + ')' : ''}${lastWords ? `; the last thing they said: "${lastWords.slice(0, 90)}"` : ''}.`, 1.8, 'event'); } catch {} }
    emit('tablefolk-encounter', { phase: 'end', ...s });
    window.tablefolkDiag?.note?.('mode', `encounter ended (${reason}): ${s.members.join(', ')}, ${s.lines} lines, ${s.seconds} s`);
    hud(); return s;
  }
  addEventListener('tablefolk-player-chat', e => { const id = e.detail?.agentId; if (!id) return; engage(id, 'talk'); enc.line('player'); lastWords = String(e.detail?.text || ''); });
  addEventListener('tablefolk-menu', e => { if (e.detail?.agentId) engage(e.detail.agentId, 'menu'); });
  addEventListener('tablefolk-player-turn', e => { if ((e.detail?.kind === 'give' || e.detail?.kind === 'attack') && e.detail.to) engage(e.detail.to, e.detail.kind); });
  addEventListener('tablefolk-say', e => {
    const d = e.detail || {}, g = byId(d.agentId); if (!g || !me()) return;
    if (enc.has(g.id)) { enc.line(g.id); return; }
    const to = g._spoke?.to, near = dist(posOf(g), posOf(me())) <= ear();
    // spoken to by a character (code may still have it greet the player): an encounter with it
    if (near && (to === 'player' || to === me() || (to && String(to?.id || to).toLowerCase() === pname().toLowerCase()))) { engage(g.id, 'addressed'); enc.line(g.id); return; }
    // someone who speaks to a member, near the player, joins
    if (enc.open && near && to && enc.has(String(to?.id || to))) { enc.join(g.id); enc.line(g.id); hud(); }
  });
  setInterval(() => {
    if (!enc.open) return;
    const p = me(); if (!p || p.defeated) { endEncounter('the player is gone'); return; }
    const pp = posOf(p), d = {};
    for (const id of enc.members) { const g = byId(id); if (g && !g.defeated) d[id] = dist(posOf(g), pp); }
    const busy = enc.members.some(id => { const g = byId(id); return g && (g._replying || g._turnRunning || g._needsFollowUp || g._followUpTurn || g.turnMove || (getBrainConfig(id).pendingChat || []).length); });
    const r = enc.check({ dist: d, leave: ear() + 2, idleMs: 90000, busy });
    if (r) endEncounter(r);
  }, 1000);

  // ---------------------------------------------------------------- who may use the model, and the world's speed
  const spokenToBy = g => { const pn = pname().toLowerCase(); return (getBrainConfig(g.id).pendingChat || []).some(l => String(l).toLowerCase().startsWith(pn + ' says')); };
  function mayThink(g) {
    if (!g) return true;
    // a "wait" world (live: "wait"): only the one the player engages (or that is in the encounter) thinks
    if (waiting() && !(P()?.isHostile?.(g) && !P()?.talksToo?.(g)) && !engaged(g) && !enc.has(g.id)) return false;
    const p = me(), d = p ? dist(posOf(g), posOf(p)) : 0;
    return C.mayThink(current, { member: enc.has(g.id), d, radius: O.radius, spokenTo: spokenToBy(g) });
  }
  function whyNot(g) { if (waiting() && !engaged(g)) return 'this world waits: characters act only when you engage them'; return current === 'adventure' ? 'adventure: on rails until the player talks with it' : `${current === 'turns' ? 'turn by turn' : 'living'}: more than ${O.radius} squares from the player, on rails until it comes near`; }
  const encSlow = () => current === 'adventure' && enc.open;
  // (a walk-in world's default runs on at full speed beside an encounter: its day is code, no model; a world's own
  // "encounterWorld" still counts)
  const EW = () => source === 'walk-in' && !O.ewSet ? 'run' : O.encounterWorld;
  // the world's speed (a god's time controls: 1, 2, 4): the clock runs that much faster and turns come that much sooner
  let speed = 1;
  const setSpeed = k => { speed = Math.max(.25, Math.min(8, +k || 1)); try { window.tablefolkDiag?.note?.('mode', `speed x${speed}`); } catch {} return speed; };
  function clockRate() { if (current === 'turns' || paused) return 0; if (encSlow()) return (EW() === 'pause' ? 0 : EW() === 'run' ? 1 : O.slowRate) * speed; return speed; }
  const mayAct = c => !(encSlow() && EW() === 'pause' && !enc.has(c.id));
  const paceFactor = c => (encSlow() && EW() === 'slow' && !enc.has(c.id) ? 1 / O.slowRate : 1) / speed;

  // ---------------------------------------------------------------- turn by turn
  const budget = C.createBudget(6);
  let roundBusy = false, roundNo = 0, actor = null, noteAt = 0, early = { used: 0, dropped: 0 };
  const note = t => { if (performance.now() - noteAt > 2500) { noteAt = performance.now(); toast(t); } };
  function blockStep() {
    if (current !== 'turns') return false;
    if (roundBusy) { note('Wait: the others are taking their turns.'); return true; }
    if (budget.left <= 0) { note(`No squares left this turn: End turn (Space or N).`); return true; }
    return false;
  }
  function stepTaken() { if (current !== 'turns') return; budget.step(); turnBar(true); }
  const alive = c => !c.defeated && !getBrainConfig(c.id).defeated && getBrainConfig(c.id).enabled !== false;
  // (and whoever the player spoke to this turn, wherever: its answer comes on its turn, after the others)
  function order() {
    const p = me(), pp = p ? posOf(p) : null, list = C.turnOrder(state.characters.filter(alive).map(c => ({ id: c.id, x: posOf(c).x, z: posOf(c).z, c })), pp, O.radius).map(x => x.c);
    return [...list, ...state.characters.filter(c => alive(c) && !list.includes(c) && spokenToBy(c))];
  }
  async function endTurn() {
    if (current !== 'turns' || roundBusy || !state.characters?.length) return;
    roundBusy = true; roundNo++; actor = null; turnBar(true);
    const list = order();
    try {
      await until(() => !me()?.turnMove, 4000);
      for (const c of list) {
        if (current !== 'turns') break;
        if (!alive(c)) continue;
        actor = c; turnBar(true); marker(c, true); emit('tablefolk-turn', { agentId: c.id, round: roundNo });
        try { await Promise.race([window.tablefolkLive?.turnOf?.(c, { wait: true }), sleep(150000)]); } catch (e) { console.warn('[modes] turn', c.id, e); }
        marker(c, false);
        // its walk plays out before the next one goes (at most 3 s)
        await until(() => !c.turnMove, 3000);
        try { window.tablefolkDirector?.tick?.(c); } catch {}
      }
      // the clock and the needs move on by the round's minutes
      if (O.turnMinutes > 0) {
        window.tablefolkClock?.advance?.(O.turnMinutes);
        const dm = window.tablefolkClock?.dayMinutes || 12;
        if (window.tablefolkLive?.on) try { window.tablefolkMind?.passTime?.(O.turnMinutes * dm * 60 / 1440); } catch {}
      }
      emit('tablefolk-round', { round: roundNo, order: list.map(c => c.id), early: { ...early } });
    } finally {
      actor = null; roundBusy = false; budget.reset(O.turnMoves); turnBar(current === 'turns');
      state.playerAttackLock = 0;   // one blow a turn (combat.js): the next turn may swing again
      schedulePrefetch();
    }
  }
  // the first character's model call, early: only when nothing the player can still do this turn reaches it
  // (modes-core.js independent; ?prefetch=0 turns it off)
  let prefetchTimer = 0;
  function schedulePrefetch() {
    clearTimeout(prefetchTimer);
    if (qs.get('prefetch') === '0') return;
    prefetchTimer = setTimeout(() => {
      if (current !== 'turns' || roundBusy || !window.tablefolk?.brainReady?.() || !window.tablefolk?.prefetchTurn) return;
      const c = order()[0], p = me(); if (!c || !p) return;
      const pn = pname().toLowerCase(), spokenTo = (getBrainConfig(c.id).pendingChat || []).some(l => String(l).toLowerCase().startsWith(pn + ' says'));
      const ok = C.independent({ d: dist(posOf(c), posOf(p)), moves: budget.left, sight: 12, earshot: ear(), spokenTo, member: enc.has(c.id) });
      // (only a turn that will ask the model: something waiting for it, or a turn above rails)
      const asks = (getBrainConfig(c.id).pendingChat || []).length || (window.tablefolkAgency?.level?.(c) || 'rails') === 'free';
      if (ok && asks && !c._prefetch) { console.info('[modes] early turn for', c.id); window.tablefolk.prefetchTurn(c); }
    }, 300);
  }
  function noteEarly(g, used) { if (used) early.used++; else early.dropped++; }
  // the marker on whose turn it is (a pending thought bubble, and the tabletop's ring)
  function marker(c, on) { try { if (on) window.tablefolk?.showThought?.(c.id, '', true); else window.tablefolk?.clearPendingThought?.(c.id); } catch {} if (window.TABLEFOLK_TABLETOP) window.tablefolkTabletop?.redraw?.(); }

  // ---------------------------------------------------------------- the HUD: the mode line, the turn bar
  const css = document.createElement('style');
  css.textContent = `#modeLine{position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:31;display:flex;gap:8px;align-items:center;padding:3px 6px 3px 12px;border-radius:14px;font:600 12.5px/1.4 system-ui,sans-serif;background:rgba(20,24,30,.66);color:#f3ead7;white-space:nowrap;max-width:94vw;overflow:hidden}
#modeLine[hidden]{display:none}#modeLine .m{opacity:.75;font-weight:500}#modeLine .who{color:#ffd98a}
#modeLine button{font:600 12.5px system-ui,sans-serif;padding:3px 12px;border-radius:10px;border:1px solid #e8c27a;background:#3b2f1a;color:#ffe2a6;cursor:pointer}
#modeLine button:disabled{opacity:.45;cursor:default}#modeLine .dots{letter-spacing:1px}
html.tabletop #modeLine{position:static;transform:none;max-width:none}
#modeLine.fight{background:rgba(110,18,18,.86);box-shadow:0 0 0 2px #e0533c,0 0 18px rgba(224,83,60,.55);font-size:14px;padding:5px 8px 5px 14px}#modeLine.fight .tag{color:#ffd0c4;letter-spacing:.5px}
#modeLine.fight button{border-color:#ffb199;background:#7a2416;color:#ffe9e1}
#fightCall{position:fixed;left:50%;top:32%;transform:translate(-50%,-50%) scale(.9);z-index:60;pointer-events:none;opacity:0;transition:opacity .25s,transform .25s;display:flex;flex-direction:column;align-items:center;gap:6px;padding:16px 26px;border-radius:14px;background:rgba(60,10,10,.88);border:2px solid #e0533c;color:#fff1ea;font:500 15px/1.4 system-ui,sans-serif;text-align:center;max-width:min(520px,90vw);box-shadow:0 8px 40px rgba(0,0,0,.5)}
#fightCall b{font:700 26px/1.2 system-ui,sans-serif;letter-spacing:.5px}#fightCall.end{background:rgba(20,40,28,.88);border-color:#6fbf73}
#fightCall.show{opacity:1;transform:translate(-50%,-50%) scale(1)}
html.tf-modeline:not(.tabletop) #narration,html.tf-modeline:not(.tabletop) #npcTurnBanner,html.tf-modeline:not(.tabletop) #npcThinking{top:92px}`;
  document.head.appendChild(css);
  // (written only when it changes: rewritten every 400 ms, the End turn button lost clicks)
  let lineHtml = '';
  const setLine = (el, html) => { if (html !== lineHtml) { el.innerHTML = html; lineHtml = html; } };
  // (the narrator's line and the turn banners move down below it while it shows)
  const shown = (el, on) => { el.hidden = !on; document.documentElement.classList.toggle('tf-modeline', on); };
  function line() {
    let el = document.getElementById('modeLine');
    // (in the tabletop view, in its toolbar: everything else on the page is hidden there)
    const home = window.TABLEFOLK_TABLETOP && document.getElementById('ttBar') || document.body;
    if (el && el.parentNode !== home) home.appendChild(el);
    if (!el) { el = document.createElement('div'); el.id = 'modeLine'; el.setAttribute('aria-live', 'polite'); home.appendChild(el);
      el.addEventListener('click', e => { if (e.target.closest('[data-end-turn]')) endTurn(); }); }
    return el;
  }
  function hud() {
    if (current === 'turns') return turnBar(true);
    const el = line();
    // (a walk-in world's interact-only default shows no line: it is how such a world plays, not a mode to mind)
    el.classList.remove('fight');
    if (current !== 'adventure' || !scn() || source === 'walk-in') { shown(el, false); return; }
    shown(el, true);
    setLine(el, enc.open ? `<span>Adventure</span><span class="m">talking with</span><span class="who">${esc(enc.members.join(', '))}</span>` : `<span>Adventure</span><span class="m">exploring · talk to someone to engage them</span>`);
  }
  // (a wolf or a skeleton takes its turn in code: it never "thinks")
  const mindless = c => !!(c?._threat || window.tablefolkBodies?.isMindless?.(c?.charModel));
  function turnBar(on) {
    const el = line();
    if (!on || !scn()) { if (current !== 'adventure' || source === 'walk-in') shown(el, false); return; }
    shown(el, true);
    const fight = source === 'when fight'; el.classList.toggle('fight', fight);
    const tag = fight ? `<span class="tag">⚔ Encounter</span>` : '';
    setLine(el, roundBusy
      ? `${tag}<span>Round ${roundNo}</span><span class="m">${actor ? `<span class="who">${esc(actor.id)}</span>${!mindless(actor) && ((window.tablefolkAgency?.level?.(actor) || 'rails') !== 'rails' || (getBrainConfig(actor.id).pendingChat || []).length) ? ' is thinking…' : '’s turn'}` : 'the others act…'}</span><button type="button" disabled>End turn</button>`
      : `${tag}<span>Your turn</span><span class="m">${budget.left} of ${budget.moves} squares left · ${fight ? 'strike once (F)' : 'talk, give, use'}</span><button type="button" data-end-turn title="End your turn: everyone near takes one turn (Space or N)">End turn</button>`);
  }
  addEventListener('keydown', e => {
    if (current !== 'turns' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = document.activeElement; if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(a?.tagName || '') || a?.isContentEditable) return;
    if (e.key === ' ' || e.key === 'n' || e.key === 'N') { e.preventDefault(); endTurn(); }
  });

  // ---------------------------------------------------------------- Settings: "How the game runs"
  const CHOICES = [
    ['world', 'As the world says', null],
    ['living', 'Living world', 'Everyone lives in real time; your conversation goes first.'],
    ['adventure', 'Adventure', 'The world runs by itself; whoever you talk to thinks for themselves until you walk away.'],
    ['turns', 'Turn by turn', 'Nothing moves until you end your turn; then everyone near takes one.'],
  ];
  let pickHtml = '';
  function renderPick(force = false) {
    let box = document.getElementById('modePick');
    if (!box) {
      const after = document.getElementById('autonomyPick'); if (!after) return;
      const t = document.createElement('div'); t.className = 'section-subtitle'; t.textContent = 'How the game runs';
      box = document.createElement('div'); box.id = 'modePick'; box.className = 'autonomy-pick';
      after.after(t, box);
    }
    const cur = setting(), w = C.normalize(here()?.mode) || C.normalize(scn()?.mode) || 'living';
    const html = CHOICES.map(([v, label, text]) => `<label class="${v === cur ? 'on' : ''}"><input type="radio" name="tfMode" value="${v}"${v === cur ? ' checked' : ''}${urlMode ? ' disabled' : ''}><b>${label}</b><small>${esc(text || `This world: ${LABEL[w]}. Now: ${LABEL[current]} (${describeSource()}).`)}</small></label>`).join('') + (urlMode ? `<small class="pane-note">Set by this page's link: ?mode=${esc(urlMode)}</small>` : '');
    const f = fightSetting(), wf = (here()?.fights ?? scn()?.fights) === 'turns' || (here()?.modeWhen || scn()?.modeWhen)?.fight === 'turns' ? 'turn by turn' : 'real time';
    const fights = `<div class="section-subtitle">Encounters with foes</div>` + [['world', 'As the world says', `This world: ${wf}.`], ['realtime', 'Real time', 'Keep moving and swinging; foes and the others act alongside you, nobody waits.'], ['turns', 'Turn by turn', 'When a foe comes near the game switches to a turn-based encounter: you move and strike, End turn, then everyone near takes one.']]
      .map(([v, label, text]) => `<label class="${v === f ? 'on' : ''}"><input type="radio" name="tfFights" value="${v}"${v === f ? ' checked' : ''}><b>${label}</b><small>${esc(text)}</small></label>`).join('');
    if (force || html + fights !== pickHtml) { box.innerHTML = html + fights; pickHtml = html + fights; }
  }
  addEventListener('change', e => { if (e.target?.name === 'tfMode') setSetting(e.target.value); else if (e.target?.name === 'tfFights') setFightSetting(e.target.value); });
  setInterval(() => { if (document.getElementById('pane-settings')?.classList.contains('active')) renderPick(); }, 1500);
  setTimeout(() => renderPick(true), 1500);
  function diagRow() {
    if (!scn()) return null;
    const what = { living: `real time; only characters within ${O.radius || 'any'} squares use the model${paused ? '; paused while you ' + pauseWhy : ''}`, adventure: enc.open ? `talking with ${enc.members.join(', ')}; the rest on rails${EW() === 'run' ? '' : ', the world ' + (EW() === 'pause' ? 'paused' : 'slowed')}` : 'exploring: the world on rails, no model until you talk to someone', turns: `round ${roundNo}; ${O.turnMoves} squares a turn, ${O.turnMinutes} game minutes a round` }[current];
    if (waiting()) return ['Game mode', LABEL[current], `the world waits ("live": "wait"): characters do nothing until you engage them${enc.open ? '; talking with ' + enc.members.join(', ') : ''}`, 'ok', describeSource() + (early.used + early.dropped ? ` · early turns used ${early.used}, dropped ${early.dropped}` : '')];
    return ['Game mode', LABEL[current], what, 'ok', describeSource() + (early.used + early.dropped ? ` · early turns used ${early.used}, dropped ${early.dropped}` : '')];
  }

  // ---------------------------------------------------------------- a new world, a new section
  addEventListener('tablefolk-scenario-started', e => {
    if (!e.detail?.sub) { switched = null; roundNo = 0; early = { used: 0, dropped: 0 }; letLiveOn = false; engagedAt.clear(); goAt.clear(); wasEngaged.clear(); holds.clear(); }
    // a section has its own mode; a switch made elsewhere does not follow the player in
    else switched = null;
    if (enc.open) endEncounter('left');
    readOptions(); sense();
    const was = current; refresh(true);
    if (current !== 'living' && (!e.detail?.sub || current !== was)) setTimeout(announce, 1600);
    budget.reset(O.turnMoves); turnBar(current === 'turns'); hud();
  });

  // ---------------------------------------------------------------- engaged with the player: it stays put, facing them
  // One test for every mover, in every mode and kind of world (2026-12-04: "I am standing right in front of a
  // character, typing, and it just goes somewhere"): engaged(g) is true while the player is with it, and then
  //   - live.js turnOf gives it no job step, routine, idle step or wander: it stands facing the player
  //   - app.js walk() and the walk primitives (startTurnPath, startTurnMove) refuse a walk that would take it
  //     away (mayWalkTo): toward the player is fine (come over, give, follow), and so is any walk for 90 s
  //     after the player asked it to go somewhere (follow me, show me, take me, go and get...)
  //   - a walk already under way stops at the square it is on (the 250 ms tick below)
  //   - its model turns still speak and act in place; mind.js cardLines tells it to stay
  // Engaged: the player's avatar within 3 squares and one of: the chat box focused or holding words with it as the
  // one addressed (the "to:" pick, @name, or the one in front), it selected or faced with the player standing,
  // a line or deed between them in the last 25 s (it lasts out to 5 squares), its reply on the way. Released 25 s
  // after the last exchange or when the player is more than 5 squares off. Fighters (hostile, or in a fight with
  // someone) and a character with danger beside it are never held.
  // "live": "wait" worlds (waiting()): nobody does anything until engaged; then only the engaged one acts.
  const engagedAt = new Map();   // id -> performance.now() of the last line or deed between it and the player
  const goAt = new Map();        // id -> performance.now() the player asked it to go somewhere
  const HOLD_MS = 25000, NEAR = 3, FAR = 5, GO_MS = 90000;
  const GO_WORDS = /\b(follow|come (with|along|here|over|on)|show me|take me|lead( me| the way)?|go (to|and|get|fetch|with|there|home)|walk (with|to|me)|bring|fetch|get me|run to|let'?s go|guide me)\b/i;
  const waiting = () => scn()?.live === 'wait' && !letLiveOn;
  function engageWith(id) {
    const g = byId(id); if (!g || g.defeated) return;
    const fresh = performance.now() - (engagedAt.get(id) || -1e9) > HOLD_MS;
    engagedAt.set(id, performance.now());
    if (!me()) return;
    if (fresh && !mayWalkTo(g, null)) halt(g);
    face(g);
  }
  // its walk cut short at the square it is on (jobs.js walks it on afterwards; the try is not counted)
  function halt(g) {
    const tm = g.turnMove; if (!tm || g === me()) return;
    tm.held = true;
    try {
      const k = Math.min(1, Math.max(0, tm.t)), q = typeof pathPoint === 'function' ? pathPoint(tm, k * k * (3 - 2 * k)).p : posOf(g);
      const x = Math.round(q.x), z = Math.round(q.z);
      if (Math.hypot(x - tm.end.x, z - tm.end.z) < 1.5) return;
      startTurnPath(g, [{ x, z }], { force: true });
      if (g.turnMove) g.turnMove.held = true;
      if (g._job?.sub) g._job.sub.walkTries = 0;
      setTimeout(() => { if (!g.turnMove && g.anim === 'walk') { g.anim = 'idle'; try { playRig(g, 'idle', true); } catch {} } face(g); }, (g.turnMove?.dur || .5) * 1000 + 100);
    } catch (e) { console.warn('[modes] halt', g.id, e); }
  }
  function face(g) {
    const p = me(); if (!p || !g || g.turnMove || g.pose) return;
    const a = posOf(g), b = posOf(p);
    if (Math.hypot(b.x - a.x, b.z - a.z) > 0.3) try { setCharacterFacing(g, new BABYLON.Vector3(b.x - a.x, 0, b.z - a.z)); } catch {}
  }
  // who the chat box speaks to: @name in it, else the "to:" pick, else the one selected
  function chatTarget() {
    const box = document.getElementById('chatInput'), t = String(box?.value || '').trim();
    const at = t.match(/^@([\w'-]+)/); if (at) { const n = at[1].toLowerCase(); const g = (state.characters || []).find(c => c.id.toLowerCase() === n); if (g) return g; }
    const to = document.getElementById('chatTo')?.value; if (to) { const g = byId(to); if (g) return g; }
    return state.selected || null;
  }
  const chatting = () => { const box = document.getElementById('chatInput'); return !!box && (document.activeElement === box || !!String(box.value || '').trim()); };
  // the avatar standing still (free walking moves it every frame: app.js tpWalk)
  let avLast = null, avMovedAt = 0;
  function watchAvatar() {
    const p = me(); if (!p) { avLast = null; return; }
    const q = posOf(p);
    if (!avLast || Math.hypot(q.x - avLast.x, q.z - avLast.z) > .05 || p.turnMove) avMovedAt = performance.now();
    avLast = { x: q.x, z: q.z };
  }
  const recent = g => performance.now() - (engagedAt.get(g.id) || -1e9) < HOLD_MS;
  function engaged(g) {
    if (typeof g === 'string') g = byId(g);
    if (!g || g === me() || g.defeated || getBrainConfig(g.id).defeated) return false;
    if (P()?.isHostile?.(g) && !P()?.talksToo?.(g)) return false;
    if (P()?.hostileTarget?.(g)) return false;
    try { if ((window.tablefolkMind?.foes?.(g, 4) || []).length) return false; } catch {}
    const p = me();
    // no avatar (an observer world): only a "wait" world holds, by the exchange alone
    if (!p || p.defeated) return !!(waiting() && (g._replying || spokenToBy(g) || recent(g)));
    const d = dist(posOf(g), posOf(p));
    // (a "wait" world: the one the player spoke to answers wherever it is)
    if (waiting() && (g._replying || g._needsFollowUp || g._followUpTurn || spokenToBy(g))) return true;
    if (d > FAR && !g._needsFollowUp && !g._followUpTurn) return false;
    if (g._replying || g._needsFollowUp || g._followUpTurn || spokenToBy(g) || recent(g)) return true;
    if (d > NEAR) return false;
    if (chatting() && chatTarget() === g) return true;
    if (state.selected === g && performance.now() - avMovedAt > 800) return true;
    return false;
  }
  // may it walk to (x, z) now? (null: anywhere) Not engaged: yes. Engaged: toward the player, or the player asked it
  // to go somewhere in the last 90 s
  function mayWalkTo(g, to) {
    if (!g || g === me() || !engaged(g)) return true;
    if (window.tablefolkReflex?.holds?.(g)) return true;   // (in danger it does what it chose: one beside the player could not go to a friend's help, 2026-12-22)
    if (performance.now() - (goAt.get(g.id) || -1e9) < GO_MS) return true;
    const p = me(); if (!p || !to) return false;
    const a = posOf(g), b = posOf(p);
    return dist(to, b) <= 2.5 && dist(to, b) < dist(a, b) + .01;
  }
  // (kept: live.js and older callers)
  const holdStill = g => engaged(g);
  // the tick: a walk under way stops when engagement begins; the one engaged keeps facing the player
  const wasEngaged = new Set();
  function engageTick() {
    watchAvatar();
    for (const g of state.characters || []) {
      const on = engaged(g);
      if (on && g.turnMove && !g.turnMove.held && !g.turnMove.engagedOk) halt(g);
      if (on && !wasEngaged.has(g.id)) { wasEngaged.add(g.id); face(g); window.tablefolkDiag?.note?.('mode', `${g.id} stays with you`); }
      else if (!on && wasEngaged.has(g.id)) wasEngaged.delete(g.id);
    }
  }
  setInterval(() => { try { engageTick(); } catch (e) { console.warn('[modes] engage', e); } }, 250);
  addEventListener('tablefolk-player-chat', e => {
    const id = e.detail?.agentId; if (!id) return;
    if (GO_WORDS.test(String(e.detail?.text || ''))) goAt.set(id, performance.now()); else goAt.delete(id);
    engageWith(id);
  });
  addEventListener('tablefolk-menu', e => { if (e.detail?.agentId) engageWith(e.detail.agentId); });
  addEventListener('tablefolk-player-turn', e => { if (e.detail?.to && /^(give|attack|trade|sell|buy)$/.test(e.detail.kind)) engageWith(e.detail.to); });
  // (its own words to the player, near, open or keep the exchange)
  addEventListener('tablefolk-say', e => { const g = byId(e.detail?.agentId), p = me(); if (g && p && (g._spoke?.to === 'player' || g._spoke?.to === p) && dist(posOf(g), posOf(p)) <= NEAR) engagedAt.set(g.id, performance.now()); });

  // ---------------------------------------------------------------- paused while the player is busy (living)
  // A living world (observer: God, Keeper, no avatar; or a walk-in world the player let live) stands still while
  // the player types, has a menu open, or uses a tool (the power bar's pick strip or pointer tool: Mark, Orders,
  // a power), or while code holds it (holdFor), and while the player paused it themselves (live.js). No new
  // background model call starts (holdQueue); the player's own calls (priority 2) go on, and the addressed
  // character answers. It goes on 3 s after the interaction ended and no reply to the player is on the way.
  let paused = false, pauseWhy = '', lastBusyAt = 0, lastKeyAt = 0, override = false;
  const holds = new Map();       // reason -> true (holdFor)
  const RESUME_MS = 3000;
  const textBox = el => !!el && ((/^(INPUT|TEXTAREA)$/.test(el.tagName) && !/^(checkbox|radio|range|button|submit|color|file)$/i.test(el.type || '')) || el.isContentEditable);
  // (only keys that write: the arrow keys walk the avatar while the chat box is empty, app.js)
  addEventListener('keydown', e => { if (textBox(document.activeElement) && !e.ctrlKey && !e.metaKey && (e.key?.length === 1 || /^(Backspace|Delete)$/.test(e.key))) lastKeyAt = performance.now(); }, true);
  function interaction() {
    const a = document.activeElement, now = performance.now();
    // typing: a text box with the focus and a key in the last 4 s (or words in it, 20 s)
    if (textBox(a) && (now - lastKeyAt < 4000 || (String(a.value || a.textContent || '').trim() && now - lastKeyAt < 20000))) return 'type';
    if (window.tablefolkMenu?.active) return 'choose from a menu';
    const B = window.tablefolkBar, t = B?.tool?.();
    // (a world whose marks are made at once, the Keeper's, goes on while the Mark tool is out: it stayed armed, the
    // world stood still, and the player's marks lit up with no kobold moving, 2026-12-14)
    if (t?.mark && window.tablefolkDesignate?.instant?.()) return '';
    // (the Spawn tool is for watching: the world goes on while it is out, spawn-tool.js)
    if (t?.spawn) return '';
    if (t) return t.power ? 'use a power' : t.mark ? 'mark work' : 'use a tool';
    const strip = document.getElementById('tfPickBar'); if (strip && !strip.hidden) return 'give an order';
    for (const [r] of holds) return r;
    return '';
  }
  // (a reply to the player on the way: its words waiting, or being answered; at most a minute, and only with a brain)
  const replyOnTheWay = () => !!window.tablefolk?.brainReady?.() && (state.characters || []).some(c => c._answersPlayer || spokenToBy(c));
  // (not any reply: one struck in a fight answers its attacker, the pause held that call back, and the pause then waited
  // for the answer: a power used in a raid with a model stood the fight still for a minute, 2026-12-19)
  const L = () => window.tablefolkLive;
  function pauseTick() {
    const applies = current === 'living' && !!scn();
    const userPaused = applies && !!L()?.userPaused;
    const why = applies && L()?.on ? interaction() : '';
    const now = performance.now();
    if (why) lastBusyAt = now; else override = false;
    let next = '', on = false;
    if (userPaused) { on = true; next = 'paused it'; }
    else if (why && !override) { on = true; next = why; }
    else if (applies && paused && !override && pauseWhy !== 'paused it' && (now - lastBusyAt < RESUME_MS || (replyOnTheWay() && now - lastBusyAt < 60000))) { on = true; next = pauseWhy; }
    const was = paused; paused = on; pauseWhy = on ? next : '';
    if (was !== paused) {
      window.tablefolkDiag?.note?.('mode', paused ? `paused while you ${pauseWhy}` : 'going on');
      console.info('[modes]', paused ? 'paused: ' + pauseWhy : 'going on');
      emit('tablefolk-pause', { paused, why: pauseWhy });
      if (!paused) try { window.tablefolkModelQueue?.kick?.(); } catch {}
    }
    pill();
  }
  setInterval(pauseTick, 250);
  function holdFor(reason, on = true) { if (on) holds.set(String(reason), true); else holds.delete(String(reason)); pauseTick(); }
  function resume() {
    if (L()?.userPaused) L().start();
    else if (paused) { override = true; lastBusyAt = 0; }
    pauseTick();
  }
  function pause() { if (L()?.on) L().stop({ user: true }); pauseTick(); }
  // the pill under the top bar: why it stands, and Resume
  css.textContent += `#holdPill{position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:31;display:flex;gap:8px;align-items:center;padding:3px 5px 3px 12px;border-radius:14px;font:600 12.5px/1.4 system-ui,sans-serif;background:rgba(20,24,30,.66);color:#f3ead7;white-space:nowrap;max-width:94vw}
#holdPill[hidden]{display:none}#holdPill .m{opacity:.8;font-weight:500}
#holdPill button{font:600 12px system-ui,sans-serif;padding:2px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.08);color:#f3ead7;cursor:pointer}
html.tf-modeline #holdPill{top:92px}html.tabletop #holdPill{top:auto;bottom:12px}`;
  let pillHtml = '';
  function pill() {
    let el = document.getElementById('holdPill');
    if (!el) { el = document.createElement('div'); el.id = 'holdPill'; el.hidden = true; el.setAttribute('aria-live', 'polite'); document.body.appendChild(el);
      el.addEventListener('mousedown', e => e.preventDefault());   // (the chat box keeps the focus)
      el.addEventListener('click', e => { if (e.target.closest('[data-resume]')) resume(); }); }
    el.hidden = !paused;
    // (below the resources of a God game, which run across the top)
    if (paused && !document.documentElement.classList.contains('tabletop')) { const r = document.getElementById('resourceHud'); const top = r && !r.hidden && r.getClientRects().length ? Math.round(r.getBoundingClientRect().bottom + 8) : null; el.style.top = top ? Math.max(60, top) + 'px' : ''; }
    const html = paused ? `<span>⏸</span><span class="m">${pauseWhy === 'paused it' ? 'Paused' : 'Paused while you ' + esc(pauseWhy)}</span><button type="button" data-resume title="${pauseWhy === 'paused it' ? 'Go on (P)' : 'Let the world go on now'}">Resume</button>` : '';
    if (html !== pillHtml) { el.innerHTML = html; pillHtml = html; }
  }

  window.tablefolkModes = {
    walkIn, letLive, holdStill, engaged, mayWalkTo, waiting, engagedAt: id => engagedAt.get(id) || 0, get paused() { return paused; }, get pauseWhy() { return pauseWhy; },
    holdQueue: () => paused, holdFor, resume, pause,
    mode: () => current, get source() { return source; }, set, setting, setSetting, mayThink, whyNot,
    inEncounter: g => !!g && enc.has(g.id), engage, encounter: { get open() { return enc.open; }, get members() { return enc.members; }, end: endEncounter },
    clockRate, holdLive: () => current === 'turns' || paused, holdReplies: () => current === 'turns', mayAct, paceFactor, get speed() { return speed; }, setSpeed,
    blockStep, stepTaken, endTurn, fightSetting, setFightSetting, fightTurns, holdsFights: () => current === 'turns', noteEarly, diagRow, get options() { return { ...O }; },
    turn: { get round() { return roundNo; }, get busy() { return roundBusy; }, get actor() { return actor?.id || null; }, get left() { return budget.left; }, get early() { return { ...early }; } },
  };
})();
