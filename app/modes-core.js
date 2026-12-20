/* modes-core.js -- the game modes' rules without the game: which mode runs, who may use the
 * model, the turn order, the encounter's open and close, when a turn may be started early, and
 * the model queue's order. A classic script with no game globals (Node imports it for
 * tools/browser-test/modes-test.mjs); modes.js wires it to the world.
 *
 * Modes (a scenario's "mode", a section's own, switched by triggers and events, Settings, ?mode=):
 *   living     the world runs in real time and characters use the model as their autonomy says
 *              (only those within "modeRadius" of the player; the rest run on rails, no model)
 *   adventure  the world runs on rails (code, no model) while the player explores; talking to a
 *              character opens an encounter: it and the others in the conversation use the model
 *              until the player walks away or the talk ends; the world around slows or pauses
 *   turns      time moves only when the player ends their turn; then each character in the
 *              active area takes one turn, in order, and the clock jumps "turnMinutes"
 *
 *   tablefolkModesCore = { MODES, normalize, normalizeWhen, options, situational, resolve, mayThink,
 *     turnOrder, createEncounter, independent, createQueue, createModelCalls, createLock, createBudget }
 */
(function (root) {
  const MODES = ['living', 'adventure', 'turns'];
  const normalize = v => MODES.includes(v) ? v : null;
  const WHEN = ['fight', 'talk', 'indoors'];   // the order they win in
  // "modeWhen": { "fight": "turns", "talk": "adventure", "indoors": "turns" }
  function normalizeWhen(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const o = {}; for (const k of WHEN) if (normalize(v[k])) o[k] = v[k];
    return Object.keys(o).length ? o : null;
  }
  const num = (v, lo, hi, d) => Number.isFinite(+v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, +v)) : d;
  // the fields with their defaults (a section's own over the world's: pass them merged)
  function options(s = {}) {
    return {
      radius: num(s.modeRadius, 0, 999, 12),                  // living, turns: who uses the model (0: everyone)
      encounterWorld: ['slow', 'pause', 'run'].includes(s.encounterWorld) ? s.encounterWorld : 'slow',
      slowRate: .25,                                         // the world's speed beside an open encounter, "slow"
      turnMoves: Math.round(num(s.turnMoves, 1, 30, 6)),     // squares the player may walk in a turn
      turnMinutes: num(s.turnMinutes, 0, 240, 10),           // game minutes a round takes
    };
  }
  // the situation's mode: the first of fight, talk, indoors that holds and is named
  function situational(when, sit) {
    if (!when) return null;
    for (const k of WHEN) if (sit?.[k] && normalize(when[k])) return { mode: when[k], why: k };
    return null;
  }
  // highest first: the link, the player's setting, the situation, a switch (trigger, event), the section, the world
  // walkIn: a living world the player walks around in (an avatar, no God/command play) that sets no mode: the
  //   characters use the model only when the player engages them (adventure), unless the player let them live
  //   (letLive: the "let them live" button) (2026-12-03: a living village's background turns fought the player's
  //   conversation for a 6 GB card, and the characters walked off mid-talk)
  // brain: the brain's own default when the world sets none (modes.js: adventure for Bonsai 2.5 27B on a ~12 GB card)
  function resolve({ url, setting, when, situation, switched, section, world, walkIn, letLive, brain } = {}) {
    if (normalize(url)) return { mode: url, source: 'link' };
    if (normalize(setting)) return { mode: setting, source: 'setting' };
    const s = situational(when, situation); if (s) return { mode: s.mode, source: 'when ' + s.why };
    if (normalize(switched)) return { mode: switched, source: 'switched' };
    if (normalize(section)) return { mode: section, source: 'section' };
    if (normalize(world)) return { mode: world, source: 'world' };
    if (walkIn) return letLive ? { mode: 'living', source: 'let them live' } : { mode: 'adventure', source: 'walk-in' };
    if (normalize(brain)) return { mode: brain, source: 'brain' };
    return { mode: 'living', source: 'default' };
  }
  // may a character use the model now? d: its distance from the player (Infinity: no player)
  //   adventure: only in the open encounter; living, turns: within the radius (0: everyone), or in the encounter;
  //   always when the player has just spoken to it (spokenTo: its answer, wherever the player is)
  function mayThink(mode, { member = false, d = 0, radius = 12, spokenTo = false } = {}) {
    if (member || spokenTo) return true;
    if (mode === 'adventure') return false;
    return radius <= 0 || !(d > radius);
  }
  // who takes a turn in a round, in order: the characters within the radius (0: all), nearest first, then by name
  // list: [{ id, x, z }], player: { x, z } | null
  function turnOrder(list, player, radius = 12) {
    const d = c => player ? Math.hypot(c.x - player.x, c.z - player.z) : 0;
    return list.filter(c => radius <= 0 || !player || d(c) <= radius).map(c => ({ c, d: d(c) }))
      .sort((a, b) => a.d - b.d || String(a.c.id).localeCompare(String(b.c.id))).map(x => x.c);
  }
  // An encounter: the player and the characters in the conversation.
  //   start(id, others, why)  opens one (or adds to the open one)
  //   join(id), line(id)      a member joins; a line was said (keeps it open)
  //   check({ dist: { id: d }, leave, idleMs, busy }) -> null | 'walked away' | 'the talk ended'
  //   end(reason) -> { members, lines, seconds, reason, why }
  function createEncounter({ now = () => Date.now() } = {}) {
    let cur = null;
    return {
      get open() { return !!cur; },
      get members() { return cur ? [...cur.members] : []; },
      get why() { return cur?.why || ''; },
      has: id => !!cur?.members.has(id),
      start(id, others = [], why = 'talk') {
        if (!cur) cur = { members: new Set(), since: now(), lastAt: now(), lines: 0, why };
        for (const x of [id, ...others]) if (x) cur.members.add(x);
        cur.lastAt = now();
        return cur;
      },
      join(id) { if (cur && id) { cur.members.add(id); cur.lastAt = now(); } },
      line(id) { if (cur && (!id || cur.members.has(id) || id === 'player')) { cur.lines++; cur.lastAt = now(); } },
      // (never while a member's reply is on the way: it ends after it)
      check({ dist = {}, leave = 6, idleMs = 90000, busy = false } = {}) {
        if (!cur || busy) return null;
        const ds = [...cur.members].map(id => dist[id]).filter(d => d != null);
        if (!ds.length || ds.every(d => d > leave)) return 'walked away';
        if (!busy && now() - cur.lastAt > idleMs) return 'the talk ended';
        return null;
      },
      end(reason = '') { const c = cur; cur = null; return c ? { members: [...c.members], lines: c.lines, seconds: Math.round((now() - c.since) / 1000), reason, why: c.why } : null; },
    };
  }
  // A character's turn may start before the player ends theirs only when nothing the player can
  // still do this turn reaches it: not spoken to by the player, not in the encounter, and further
  // than the player can walk this turn plus what it sees and hears. (world-integration.js also
  // checks that its prompt at its turn is the one it was started with, else asks again.)
  function independent({ d, moves = 6, sight = 12, earshot = 6, spokenTo = false, member = false } = {}) {
    return !spokenTo && !member && Number.isFinite(d) && d > moves + Math.max(sight, earshot) + 1;
  }
  // One model call at a time; the highest priority first, then in order of arrival. A call
  // already running is never stopped. push(fn, prio) -> fn's promise; prio(job) may be raised.
  // slots: how many jobs may run at once (a number, or a function read each time: the brain's parallel calls,
  // world-integration.js); with more than one, a job of priority 2 or more (the player's conversation) runs beside
  // nothing new: no background job starts while one is running, so the player's answer shares the model with at
  // most the one call that was already running
  // hold: a function; while it returns true, no job under priority 2 starts (they wait; the player's own go on):
  // a living world paused while the player types, uses a tool or a menu (modes.js); kick() when it lets go
  function createQueue({ slots = 1, hold = null } = {}) {
    const waiting = [], running = new Set(); let seq = 0;
    const max = () => Math.max(1, Math.floor(+(typeof slots === 'function' ? slots() : slots)) || 1);
    function pump() {
      while (waiting.length && running.size < max()) {
        let best = 0; for (let i = 1; i < waiting.length; i++) { const a = waiting[i], b = waiting[best]; if (a.prio > b.prio || (a.prio === b.prio && a.seq < b.seq)) best = i; }
        if (running.size && waiting[best].prio < 2 && [...running].some(j => j.prio >= 2)) return;
        if (waiting[best].prio < 2 && hold?.()) return;
        const job = waiting.splice(best, 1)[0]; running.add(job);
        Promise.resolve().then(job.fn).then(job.resolve, job.reject).finally(() => { running.delete(job); pump(); });
      }
    }
    return {
      push(fn, prio = 0, tag = null) { return new Promise((resolve, reject) => { waiting.push({ fn, prio, seq: seq++, tag, resolve, reject }); pump(); }); },
      // raise the queued calls whose tag passes (a turn the player is waiting on)
      raise(test, prio) { for (const j of waiting) if (test(j.tag) && j.prio < prio) j.prio = prio; },
      kick: () => pump(),
      get waiting() { return waiting.length; }, get busy() { return running.size > 0; }, get running() { return running.size; },
      get order() { return waiting.slice().sort((a, b) => b.prio - a.prio || a.seq - b.seq).map(j => j.tag); },
    };
  }
  // The model calls (world-integration.js wraps manager.decide in this): the queue above, a call given up after
  // giveUpMs, and a timeline of the last `keep` calls for the debug panel's Calls tab (debug-panel.js).
  //   decide(agent) -> the engine's answer; agent: { agentId, priority, kind (what the call is for), onToken, ... }
  //   The engine gets agent.signal (an AbortSignal, aborted when the call is given up: litert.js cancels the
  //   generation in its worker). The call's slot is held until the engine has really let go of it (or graceMs
  //   more): the next call used to start, on its own clock, while the engine still wrote the given-up one, and
  //   waited behind it until it was given up in turn (kestrel's reply behind a pick, Gemma E2B, 2026-12-02).
  //   calls() -> [{ n, agentId, kind, prio, queuedAt, startedAt, firstTokenAt, endedAt, engineDoneAt, outcome,
  //     ahead: [what was running or queued before it when it was queued], busyAtStart: [given-up calls the engine
  //     was still on when it started], error }]
  //   cancel(kind, why) -> how many: the calls of that kind, waiting or running, called off at once ("called off": a
  //     character's own planning, schemes-core.js, when the player speaks); a running one is aborted in its engine
  //   onGiveUp(call, line): the line names what was ahead of it and what the engine is still on
  function createModelCalls({ decide, slots = 1, hold = null, giveUpMs = 120000, graceMs = 10000, keep = 40, now = () => Date.now(), onChange = () => {}, onGiveUp = () => {} } = {}) {
    const Q = createQueue({ slots, hold }), list = [], open = new Set(); let n = 0;
    const secs = ms => (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + ' s';
    const label = c => `${c.agentId} (${c.kind}${c.prio ? ', priority ' + c.prio : ''}, ` + (c.startedAt == null ? `queued ${secs(now() - c.queuedAt)} ago` : c.outcome === 'running' ? `running ${secs(now() - c.startedAt)}` : `${c.outcome} ${secs(now() - c.endedAt)} ago, the engine still on it after ${secs(now() - c.startedAt)}`) + ')';
    const changed = () => { try { onChange(); } catch {} };
    function decideQueued(agent = {}) {
      const c = { n: ++n, agentId: String(agent.agentId || 'default'), kind: String(agent.kind || (agent.raw ? 'raw' : 'turn')), prio: +agent.priority || 0,
        queuedAt: now(), startedAt: null, firstTokenAt: null, endedAt: null, engineDoneAt: null, outcome: 'queued', error: null, ahead: [], busyAtStart: [] };
      c.ahead = [...open].filter(o => o.startedAt != null || o.prio >= c.prio).map(label);
      list.push(c); if (list.length > keep) list.shift();
      open.add(c); changed();
      return new Promise((resolve, reject) => {
        c.stop = why => { if (c.outcome !== 'queued') return false; c.outcome = 'called off'; c.endedAt = now(); open.delete(c); reject(new Error(why)); changed(); return true; };
        Q.push(() => new Promise(slotDone => {
          if (c.outcome === 'called off') { slotDone(); return; }
          c.startedAt = now(); c.outcome = 'running';
          c.busyAtStart = [...open].filter(o => o !== c && o.startedAt != null && o.endedAt != null).map(label);
          changed();
          const ac = typeof AbortController === 'function' ? new AbortController() : null;
          let answered = false, grace = 0;
          const onToken = agent.onToken ? (...a) => { if (c.firstTokenAt == null) { c.firstTokenAt = now(); changed(); } return agent.onToken(...a); } : agent.onToken;
          const engineDone = () => { c.engineDoneAt = now(); open.delete(c); clearTimeout(timer); clearTimeout(grace); slotDone(); changed(); };
          c.stop = why => { if (answered) return false; answered = true; c.endedAt = now(); c.outcome = 'called off'; clearTimeout(timer); try { ac?.abort(); } catch {} reject(new Error(why)); grace = setTimeout(() => { slotDone(); changed(); }, graceMs); changed(); return true; };
          const timer = setTimeout(() => {
            if (answered) return;
            answered = true; c.endedAt = now(); c.outcome = 'gave up';
            const busy = [...open].filter(o => o !== c && o.startedAt != null).map(label);
            const line = `gave up on ${c.agentId}'s ${c.kind} call after ${secs(c.endedAt - c.startedAt)} (queued ${secs(c.startedAt - c.queuedAt)} before it started)`
              + (c.ahead.length ? `; ahead of it when queued: ${c.ahead.join(', ')}` : '; nothing was ahead of it when queued')
              + (c.busyAtStart.length ? `; the engine was still on ${c.busyAtStart.join(', ')} when it started` : '')
              + (busy.length ? `; still in the engine: ${busy.join(', ')}` : '')
              + (c.firstTokenAt != null ? `; its first words came after ${secs(c.firstTokenAt - c.startedAt)}` : agent.onToken ? '; no words from it yet' : '');
            try { onGiveUp(c, line); } catch {}
            try { ac?.abort(); } catch {}
            reject(new Error('the model did not answer in ' + (giveUpMs % 60000 ? Math.round(giveUpMs / 1000) + ' s' : giveUpMs / 60000 + ' minutes')));
            // the engine did not let go (an engine with no cancel, or one that hangs): the queue goes on anyway
            grace = setTimeout(() => { c.outcome = 'gave up (the engine kept it)'; slotDone(); changed(); }, graceMs);
            changed();
          }, giveUpMs);
          Promise.resolve().then(() => decide({ ...agent, onToken, signal: ac?.signal })).then(v => {
            engineDone();
            if (!answered) { answered = true; c.endedAt = now(); c.outcome = 'done'; resolve(v); }
            else if (c.outcome !== 'called off') c.outcome = 'gave up (the engine finished it later)';
          }, e => {
            engineDone();
            if (!answered) { answered = true; c.endedAt = now(); c.outcome = 'error'; c.error = String(e?.message || e); reject(e); }
            else if (c.outcome !== 'called off') c.outcome = 'gave up' + (/cancel/i.test(String(e?.message || e)) ? ' (cancelled in the engine)' : ' (then failed)');
          });
        }), c.prio, agent.agentId || null);
      });
    }
    const cancel = (kind, why = 'called off') => [...open].filter(c => c.kind === kind && c.stop?.(why)).length;
    return { decide: decideQueued, cancel, queue: Q, calls: () => list.slice(), get open() { return [...open].map(label); } };
  }
  // A lock with the same order: acquire(prio) -> release()
  function createLock() {
    const q = createQueue();
    return {
      acquire(prio = 0, tag = null) { let release; const held = new Promise(r => { release = r; }); return new Promise(got => { q.push(() => { got(release); return held; }, prio, tag); }); },
      raise: (test, prio) => q.raise(test, prio),
      get held() { return q.busy; }, get waiting() { return q.waiting; },
    };
  }
  // the player's squares this turn
  function createBudget(moves = 6) {
    let left = moves;
    return { get left() { return left; }, get moves() { return moves; }, step() { if (left <= 0) return false; left--; return true; }, reset(n = moves) { moves = n; left = n; } };
  }
  root.tablefolkModesCore = { MODES, normalize, normalizeWhen, options, situational, resolve, mayThink, turnOrder, createEncounter, independent, createQueue, createModelCalls, createLock, createBudget };
})(typeof window !== 'undefined' ? window : globalThis);
