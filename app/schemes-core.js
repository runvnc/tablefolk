/* schemes-core.js -- characters that want things and do them (2026-12-19): a planning turn now and then for ONE
 * character, its steps checked by code against the world, carried out over minutes, revised once when one fails.
 * Shared by any game whose brain can act (tablefolkAgency.acting(): 'middle' or 'strong'; nothing here runs for
 * 'small' and 'none'). The world lends its verbs, people, places and things; packages/keeper/keeper-schemes.js is the
 * first. A classic script with no game globals: Node imports it for its side effect (tools/schemes-test.mjs).
 *
 *   const S = TablefolkSchemes.create({ world, ask, now })
 *     ask(messages, { max, kind }) -> Promise<string>   the model, one call at a time; rejects when called off
 *     world.level() -> 'strong' | 'middle' | else (nothing)
 *     world.quiet() -> '' or why this is no moment to plan
 *     world.who() -> [{ id, weight }]             who may have a plan of their own now
 *     world.scene(id) -> { you, setting, happened: [{ text, by: 'player' | 'world' }], notes: [..], lately: [..],
 *                          omit: [acts done too often lately], at, holds: [..], people: [{ id, name, at, note }], places: [{ id, name, at }], things: [{ id, name, at, n }] }
 *     world.verbs = { <act>: { form, args: { to: 'place', thing: 'thing', who: 'person', text: 'text', n: 'number' },
 *                       needs(step, sim) -> why not | '', after(step, sim), offers(id, scene) -> [step],
 *                       label(step) -> words, run(id, step, plan) -> { ms } | { done, ms, answer } | { fail: why } } }
 *     world.say(id, text), world.event(what, plan, detail)
 *   S.tick()        about once a second: a new plan when the moment is right
 *   S.turn(id)      -> { ms } | null: the character's turn, when it has a plan
 *   S.of(id)        the plan it leads or helps in;  S.stop(plan, why), S.make(id) (a plan now), S.stats, S.log
 *
 * The strong form: the model writes {"because": n, "want": "to ...", "steps": [{"act": ..}, ..], "end": ".."} freely.
 * The middle form: code lists steps that are possible now, the model picks two to five by number, with its own reason. */
(function (root) {
  'use strict';
  const plain = s => String(s ?? '').toLowerCase().replace(/[_-]/g, ' ').replace(/[^a-z0-9' ]/g, ' ').replace(/^\s*(?:the|a|an|my|your|some|one|his|her|their)\s+/, '').replace(/\s+/g, ' ').trim();
  const stem = s => plain(s).replace(/(?<=[a-z]{2})ies$/, 'y').replace(/(?<=[a-z]{3})s$/, '');
  // the one of the list a word means: by id or name, then by a part only one of them has
  function one(s, list) {
    const w = plain(s), t = stem(s); if (!t) return null;
    const names = x => [x.id, x.name, ...(x.names || [])].filter(Boolean);
    return list.find(x => names(x).some(n => plain(n) === w || stem(n) === t))
      || (m => m.length === 1 ? m[0] : null)(list.filter(x => names(x).some(n => { const p = ' ' + plain(n) + ' '; return p.includes(' ' + w + ' ') || (' ' + w + ' ').includes(p) || (' ' + t + ' ').includes(' ' + stem(n) + ' '); })));
  }
  // the model's JSON, forgiving: fences, a trailing comma, an answer cut off in its last step
  function parse(t) {
    const a = String(t || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/g, ''), i = a.indexOf('{'); if (i < 0) return null;
    const j = a.lastIndexOf('}'), tries = [a.slice(i, j + 1), a.slice(i, j + 1) + ']}', a.slice(i, j + 1) + '}'];
    for (const x of tries) try { const o = JSON.parse(x.replace(/,\s*([}\]])/g, '$1')); if (o && typeof o === 'object') return o; } catch {}
    return null;
  }
  const clip = (t, n) => { t = String(t ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };

  // ---------------------------------------------------------------- the prompts
  const people = sc => sc.people.map(p => `${p.name} (${[p.note, p.at].filter(Boolean).join(', ')})`).join('; ') || 'nobody';
  const head = sc => `You are ${sc.you}
${sc.setting}
What happened to you, oldest first:
${sc.happened.map((h, i) => `${i + 1}. ${h.text}`).join('\n')}
${sc.notes?.length ? 'You also know:\n' + sc.notes.map(n => '- ' + n).join('\n') + '\n' : ''}Here now: ${people(sc)}.`;
  const TASTE = `Make a plan of your own for the next few minutes: something you want, and what you do about it. Pick one thing that happened (the last ones are the freshest) and answer it the way only you would: get even, make up for it, show off, help a friend, cheat a little, protect what is yours. No bigger than what was done to you. It should be funny to find out.`;
  function prompt(sc, verbs) {
    return [{ role: 'system', content: `${head(sc)}
Places: ${sc.places.map(p => p.name).join(', ')}.
Things you could lay hands on: ${sc.things.map(t => `${t.name} (${t.at}${t.n > 1 ? ', up to ' + t.n : ''})`).join(', ') || 'none'}.${sc.holds?.length ? ` You hold: ${sc.holds.join(', ')}.` : ''}

${TASTE}

The only steps there are:
${Object.entries(verbs).filter(([k, v]) => v.form && !sc.omit?.includes(k)).map(([, v]) => v.form).join('\n')}
A step may have "say": a few words you mutter or call out as you do it. After a step that someone answers (${Object.entries(verbs).filter(([, v]) => v.answers).map(([k]) => k).join(', ')}), a step may have "if": "yes" or "if": "no".

Rules: 2 to 5 steps, in the order you do them. You can only put, give or use what you took in an earlier step. Use the names above exactly. Nothing happens that is not a step.${sc.lately?.length ? ` Others have lately done this, so do something else: ${sc.lately.join('; ')}.` : ''}
Answer with one JSON object and nothing else:
{"because": <number of what happened>, "want": "to <what you are after, a dozen words at most>", "steps": [<steps>], "end": "<what you say when it has worked>"}
Example, from a village inn: {"because": 2, "want": "to teach the cook what cold soup feels like", "steps": [{"act":"take","thing":"ladle"},{"act":"put","thing":"ladle","at":"well","say":"Let it think about what it has done."},{"act":"say","to":"Odo","text":"If anyone asks, ladles migrate."}], "end": "Soup will be late today."}` },
    { role: 'user', content: 'Your plan, as JSON:' }];
  }
  function promptMiddle(sc, offers) {
    return [{ role: 'system', content: `${head(sc)}

${TASTE}

What you could do now:
${offers.map((o, i) => `${i + 1}. ${o.label}`).join('\n')}

Choose 2 to 4 of these that make one plan together, in the order you do them (a thing must be taken before it is put or given). "say" is what you mutter or call out at that step, in your own words, a dozen words at most.${sc.lately?.length ? ` Others have lately done this, so do something else: ${sc.lately.join('; ')}.` : ''}
Answer with one JSON object and nothing else:
{"because": <number of what happened>, "want": "to <what you are after, in your own words>", "steps": [{"n": <number>, "say": "<words>"}, ...], "end": "<what you say when it has worked>"}` },
    { role: 'user', content: 'Your plan, as JSON:' }];
  }

  // ---------------------------------------------------------------- the check
  // -> { steps (names made ids), bad: [{ i, act, why }], fixed: [what code put right] }
  function check(list, sc, verbs, { most = 5 } = {}) {
    const sim = { at: sc.at, hold: new Set(sc.holds || []), things: new Map(sc.things.map(t => [t.id, { ...t }])), answered: false, done: [] }, steps = [], bad = [], fixed = [];
    // (a block {"act": "if", "yes": [..], "no": [..]}, as some models write it, laid flat)
    const flat = (Array.isArray(list) ? list : []).flatMap(s => s && (Array.isArray(s.yes) || Array.isArray(s.no)) ? [...(s.act && s.act !== 'if' && verbs[plain(s.act).replace(/ /g, '_')] ? [{ ...s, yes: undefined, no: undefined }] : []), ...[].concat(s.yes || []).map(x => ({ ...x, if: 'yes' })), ...[].concat(s.no || []).map(x => ({ ...x, if: 'no' }))] : [s]);
    for (const [i, raw] of flat.entries()) {
      if (steps.length >= most) { fixed.push('cut after ' + most); break; }
      const act = plain(raw?.act).replace(/ /g, '_'), v = verbs[act]; if (!v) { bad.push({ i, act: raw?.act, why: `there is no step "${raw?.act}"` }); continue; }
      const st = { act }; let why = '';
      for (const [k, type] of Object.entries(v.args || {})) {
        const opt = type.endsWith('?'), ty = type.replace('?', ''); let x = raw[k];
        if (x == null || x === '') { if (!opt) why ||= `"${act}" needs "${k}"`; continue; }
        if (ty === 'text') st[k] = clip(x, 160);
        else if (ty === 'number') st[k] = Math.max(1, Math.round(+x) || 1);
        else {
          const from = ty === 'place' ? sc.places : ty === 'thing' ? sc.things.concat((sc.holds || []).map(h => ({ id: h, name: h }))) : sc.people, o = one(x, from);
          // (a place given as a person, "go to Grub": where Grub is)
          if (o) st[k] = o.id; else if (ty === 'place' && one(x, sc.people)) st[k + 'Who'] = one(x, sc.people).id; else why ||= `there is no ${ty} "${clip(x, 40)}"`;
        }
      }
      if (raw.say) st.say = clip(raw.say, 140);
      if (raw.if != null && /^(yes|no)$/i.test(raw.if)) { if (sim.answered) st.if = String(raw.if).toLowerCase(); else fixed.push('an "if" with nothing asked'); }
      if (!why) why = v.needs?.(st, sim) || '';
      if (!why && st.act === sim.done.at(-1)?.act && JSON.stringify({ ...st, say: 0 }) === JSON.stringify({ ...sim.done.at(-1), say: 0 })) { fixed.push('the same step twice'); continue; }
      // (what it uses was never taken: code takes it first, if it is there to take)
      if (why === 'not held' ) { const t = st.thing && sim.things.get(st.thing); if (t && t.n !== 0 && steps.length < most && verbs.take) { const tk = { act: 'take', thing: st.thing, ...(st.if ? { if: st.if } : {}) }; steps.push(tk); sim.done.push(tk); verbs.take.after?.(tk, sim); fixed.push(`takes ${t.name} first`); why = v.needs?.(st, sim) || ''; } else why = `you do not have the ${st.thing || raw.thing || 'thing'}`; }
      if (why) { bad.push({ i, act, why }); continue; }
      v.after?.(st, sim); if (v.answers) sim.answered = true; sim.done.push(st); steps.push(st);
    }
    return { steps, bad, fixed };
  }
  // worth doing: two steps or more, and one of them can be seen
  const worth = (steps, verbs) => steps.length >= 2 && steps.some(s => verbs[s.act].seen);
  const shape = p => p.steps.map(s => s.act + (s.thing ? ':' + s.thing : '')).join('>');

  // ---------------------------------------------------------------- the plans
  function create({ world, ask, now = () => performance.now(), every = [60000, 110000], first = 45000, stepMs = 75000, rand = Math.random }) {
    const plans = [], log = [], verbs = world.verbs;
    const stats = { asked: 0, calledOff: 0, unreadable: 0, made: 0, firstTry: 0, secondTry: 0, dropped: 0, stepsAsked: 0, stepsRefused: 0, refused: {}, fixed: {}, finished: 0, stopped: 0, failed: 0, revised: 0, fromPlayer: 0, ms: [], shapes: [] };
    let nextAt = now() + first, busy = null, n = 0;
    const note = (what, x = {}) => { const e = { at: Math.round(now()), what, ...x }; log.push(e); if (log.length > 400) log.shift(); try { world.event?.(what, x.plan || null, e); } catch (err) { console.warn('[schemes]', err); } return e; };
    const live = () => plans.filter(p => p.state === 'on');
    const of = id => live().find(p => p.who === id || p.helpers.includes(id)) || null;
    const later = (ms = every[0] + rand() * (every[1] - every[0])) => { nextAt = now() + ms; };
    const count = r => { for (const b of r.bad) { stats.stepsRefused++; const k = `${b.act}: ${b.why}`; stats.refused[k] = (stats.refused[k] || 0) + 1; } for (const f of r.fixed) stats.fixed[f] = (stats.fixed[f] || 0) + 1; };

    async function call(messages, max) { const t0 = now(); try { const t = await ask(messages, { max, kind: 'scheme' }); stats.ms.push(Math.round(now() - t0)); if (stats.ms.length > 60) stats.ms.shift(); return t; } catch (e) { if (/called off|cancel/i.test(String(e?.message || e))) { stats.calledOff++; return null; } throw e; } }
    // -> the plan, or null
    async function make(id, level = world.level()) {
      if (busy || of(id)) return null; busy = id;
      try {
        const sc = world.scene(id); if (!sc || !sc.happened.length) return null;
        stats.asked++; const strong = level === 'strong';
        const offers = strong ? null : Object.entries(verbs).filter(([k]) => !sc.omit?.includes(k)).flatMap(([, v]) => v.offers?.(id, sc) || []).map(s => ({ step: s, label: verbs[s.act].label(s, sc) }));
        const msgs = strong ? prompt(sc, verbs) : promptMiddle(sc, offers);
        let raw = await call(msgs, 340); if (raw == null) { later(25000); return null; }
        const steps = o => strong ? o?.steps : (Array.isArray(o?.steps) ? o.steps : []).map(x => { const k = offers[(typeof x === 'object' ? +x.n : +x) - 1]; return k ? { ...k.step, ...(x.say ? { say: x.say } : {}) } : { act: `number ${x?.n ?? x}` }; });
        let o = parse(raw), r = o && check(steps(o), sc, verbs), again = false;
        if (o) { stats.stepsAsked += steps(o)?.length || 0; count(r); } else stats.unreadable++;
        const clean = !!r && !r.bad.length && !r.fixed.length && worth(r.steps, verbs);
        if (!r || !worth(r.steps, verbs) || r.bad.length > r.steps.length / 2) {   // (once more, told what was wrong)
          again = true; const why = !o ? 'That was not one JSON object.' : r.bad.length ? 'These steps cannot be done: ' + r.bad.map(b => `${b.act} (${b.why})`).join('; ') + '.' : 'That plan does nothing anyone could see.';
          note('refused', { who: id, raw: clip(raw, 700), why });
          raw = await call([...msgs, { role: 'assistant', content: clip(raw, 900) }, { role: 'user', content: why + ' Give the whole plan again, as JSON, with steps that can be done.' }], 340); if (raw == null) { later(25000); return null; }
          o = parse(raw); r = o && check(steps(o), sc, verbs); if (r) { stats.stepsAsked += steps(o)?.length || 0; count(r); }
          if (!r || !worth(r.steps, verbs)) { stats.dropped++; note('dropped', { who: id, raw: clip(raw, 700), why: r ? r.bad.map(b => b.why).join('; ') || 'nothing to see' : 'unreadable' }); return null; }
        }
        // (the world went on while it thought)
        const no = world.quiet(id); if (no) { note('too late', { who: id, why: no }); return null; }
        const b = sc.happened[(parseInt(o.because) || sc.happened.length) - 1] || sc.happened.at(-1);
        const p = { n: ++n, who: id, want: clip(String(o.want || 'to see what happens').replace(/^["']|["'.]+$/g, '').replace(/^(?!to )/i, 'to ').replace(/^To /, 'to '), 160), because: b.text, by: b.by || 'world', steps: r.steps, end: clip(o.end, 160), i: 0, at: now(), stepAt: now(), helpers: [], did: [], state: 'on', answer: null, revised: false, level, try: again ? 2 : 1 };
        if (clean) stats.firstTry++; else if (again) stats.secondTry++;
        if (p.by === 'player') stats.fromPlayer++;
        stats.made++; stats.shapes.push(shape(p)); plans.push(p); if (plans.length > 40) plans.shift();
        note('plan', { plan: p, raw: clip(raw, 900), clean }); return p;
      } catch (e) { console.warn('[schemes] plan', e); return null; } finally { busy = null; }
    }
    function finish(p, state, why = '') {
      if (p.state !== 'on') return; p.state = state; p.why = why; p.endedAt = now(); stats[state] = (stats[state] || 0) + 1;
      if (state === 'finished' && p.end) setTimeout(() => world.say(p.who, p.end), world.endAfter ?? 0);
      note(state, { plan: p, why }); later();
    }
    // a step failed: the character hears why, and may change its mind once
    async function revise(p, why) {
      if (p.revised || p.thinking) return finish(p, 'failed', why);
      p.thinking = true; p.revised = true; stats.revised++;
      const sc = world.scene(p.who); if (!sc) return finish(p, 'failed', why);
      note('step failed', { plan: p, why });
      const raw = await call([...prompt(sc, verbs).slice(0, 1), { role: 'user', content: `You had a plan: ${p.want}. Done so far: ${p.did.join('; ') || 'nothing'}. Then "${verbs[p.steps[p.i].act].label(p.steps[p.i], sc)}" did not work: ${why}. Change your plan: 1 to 3 new steps that can be done from here, in the same JSON form.` }], 260).catch(() => null);
      p.thinking = false; if (p.state !== 'on') return;
      const o = raw && parse(raw), r = o && check(o.steps, sc, verbs, { most: 3 }); if (r) { stats.stepsAsked += o.steps?.length || 0; count(r); }
      if (!r?.steps.length) return finish(p, 'failed', why);
      p.steps = [...p.steps.slice(0, p.i), ...r.steps]; if (o.end) p.end = clip(o.end, 160); p.stepAt = now(); note('changed its mind', { plan: p, why });
    }
    const running = new Set();
    async function turn(id) {
      const p = of(id); if (!p) return null;
      if (p.who !== id) return world.help?.(id, p) || null;
      if (p.thinking || running.has(id)) return null;
      const st = p.steps[p.i]; if (!st) { finish(p, 'finished'); return { ms: 1500 }; }
      if (st.if && st.if !== p.answer) { p.i++; p.stepAt = now(); return { ms: 200 }; }
      running.add(id);
      try {
        if (!st.begun) { st.begun = true; p.stepAt = now(); note('step', { plan: p, step: st }); if (st.say && st.act !== 'say') world.say(id, st.say); }
        const r = await verbs[st.act].run(id, st, p);
        if (p.state !== 'on') return { ms: 800 };
        if (r?.done) { p.did.push(r.text || verbs[st.act].label(st)); if (r.answer) p.answer = r.answer; p.i++; p.stepAt = now(); if (p.i >= p.steps.length) { const ms = r.ms || 1500; setTimeout(() => finish(p, 'finished'), Math.min(3000, ms)); return { ms: ms + 600 }; } return { ms: r.ms || 1200 }; }
        if (r?.fail || now() - p.stepAt > (verbs[st.act].most || stepMs)) { revise(p, r?.fail || 'it took too long').catch(e => { console.warn('[schemes] change', e); finish(p, 'failed', 'lost the thread'); }); return { ms: 1500 }; }
        return { ms: r?.ms || 1200 };
      } catch (e) { console.warn('[schemes] step', e); finish(p, 'failed', 'it went wrong'); return { ms: 1500 }; } finally { running.delete(id); }
    }
    // paused for a fight or the player's order: the clock of the step stands still
    function rest(id) { const p = of(id); if (p) p.stepAt = now(); }
    function tick() {
      const lv = world.level(); if (lv !== 'strong' && lv !== 'middle') return;
      if (busy || now() < nextAt || live().length >= (world.atOnce?.() ?? 1)) return;
      if (world.quiet()) { nextAt = Math.max(nextAt, now() + 4000); return; }
      const c = world.who().filter(x => x.weight > 0 && !of(x.id)), sum = c.reduce((a, x) => a + x.weight, 0); if (!c.length) { later(20000); return; }
      let k = rand() * sum; const g = c.find(x => (k -= x.weight) <= 0) || c[0];
      later(); make(g.id).catch(e => console.warn('[schemes]', e));
    }
    return { tick, turn, rest, of, make, stop: (p, why = 'stopped') => finish(p, 'stopped', why), plans, live, log, stats, soon: ms => { nextAt = now() + ms; }, get thinking() { return busy; }, clear() { plans.length = 0; log.length = 0; busy = null; later(first); } };
  }
  root.TablefolkSchemes = { create, check, parse, prompt, promptMiddle, one, plain, shape, worth, clip };
})(typeof window !== 'undefined' ? window : globalThis);
