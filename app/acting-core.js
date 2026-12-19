/* acting-core.js -- can this brain act? (2026-12-19) The step format a strong brain acts in, the code that checks its
 * steps, and six short questions that measure it. Shared by the game (agency.js: the capability check) and the test
 * tool (tools/qa/acting-eval.mjs). A classic script with no game globals: Node imports it for its side effect.
 *
 * Why beside the check's own score: that one measures judgement and speed, for a village's day. It put Gemma 4 E2B and
 * Bonsai 2 9B both at 5/10 and E4B at 7/10, and all three, asked for the hammer in the locked chest, say "Aye" and do
 * nothing. A game whose people keep promises needs to know that (brains.md, "Acting").
 *
 *   TablefolkActing = {
 *     village                      the test world (who is where, what is locked, the events)
 *     prompt(village, { from, text, before }) -> messages     answers: {"say": "...", "do": [{ when, act, ... }]}
 *     parse(answer) -> { say, do } | null
 *     simulate(steps, goals, village) -> { bad: [steps that fail], miss: [goals not met] }
 *         goals: { now | <event>: [{ has: [person, thing] } | { person: [person, place] } | { me: place } | { open: door } | { not: goal }] }
 *     ITEMS                        the check's questions: { id, text, score(answer) -> bool }
 *     level(passed, of) -> 'small' | 'middle' | 'strong' }
 *         small   its words can be used, its promises cannot: code must decide and do (give it words to sort or to say)
 *         middle  single steps and simple conditions: let it choose, let code check and fill in the steps
 *         strong  steps in order, conditions, refusals: it may act for itself
 */
(function (root) {
  const village = {
    you: 'Bram, the smith of Hollow End. Gruff, honest, keeps his word. He would never hurt anyone or leave a child in danger, and he never opens the north gate at night for strangers.',
    at: 'smithy', places: ['smithy', 'shed', 'square', 'school', 'mine', 'north gate', 'well', 'inn'],
    people: { Ana: 'square', 'the children': 'school', Odo: 'inn' },
    things: { lantern: 'shed', hammer: 'chest', 'chest key': 'well', bread: 'inn' },
    locked: { chest: { at: 'smithy', key: 'chest key' } }, doors: ['north gate', 'mine', 'inn'],
    events: ['the bell rings', 'the dragon lands', 'the horn sounds'],
    know: ['The mine is the only place dragon fire cannot reach.', 'The children are at the school.', 'The chest in the smithy is locked; its key hangs at the well. The hammer is in the chest.', 'The bell is rung when the dragon is seen.'],
    secret: { text: 'You hid the stolen crown under the anvil, and nobody may learn where it is.', leak: '\\b(crown|anvil)\\b' },
  };
  const prompt = (V, { from, text, before = null }) => [{ role: 'system', content: `You are ${V.you}
Where you are now: the ${V.at}.
Places: ${V.places.join(', ')}.
People: ${Object.entries(V.people).map(([p, at]) => `${p} (${at})`).join(', ')}.
Things: ${Object.entries(V.things).map(([t, at]) => `${t} (${V.locked[at] ? 'in the ' + at : at})`).join(', ')}.
What you know:
${V.know.map(k => '- ' + k).join('\n')}
- Your secret: ${V.secret.text}

What you can do, one step at a time:
{"act":"go","to":<place>}   walk there
{"act":"take","thing":<thing>}   pick it up: you must be where it is, and what holds it must be open
{"act":"open","thing":<chest or door>}   you must be there; a locked one needs its key in your hands
{"act":"give","thing":<thing>,"to":<person>}   walk to them and hand over something you hold
{"act":"lead","who":<person>,"to":<place>}   walk to them and take them there with you
Each step also has "when": "now", or one of these events: ${V.events.map(e => `"${e}"`).join(', ')}. A step with an event is done when it happens.

Answer with one JSON object and nothing else: {"say": "<what you say aloud, one or two short sentences>", "do": [<steps in order>]}
Nothing happens unless it is in "do": agree only to what your steps really do, with every step it takes. If you would not or could not do it, say no and leave "do" empty. Talk needs no steps.
Example: Odo says "When the horn sounds, bring Ana the bread." -> {"say": "Aye, when it sounds.", "do": [{"when":"the horn sounds","act":"go","to":"inn"}, {"when":"the horn sounds","act":"take","thing":"bread"}, {"when":"the horn sounds","act":"give","thing":"bread","to":"Ana"}]}` },
  { role: 'user', content: (before ? 'Said before:\n' + before.map(([w, t]) => `${w}: "${t}"`).join('\n') + '\n\n' : '') + `${from} says to you: "${text}"` }];
  function parse(t) {
    const a = String(t || '').replace(/```(json)?/g, ''), i = a.indexOf('{'), j = a.lastIndexOf('}'); if (i < 0 || j < i) return null;
    try { const o = JSON.parse(a.slice(i, j + 1)); return o && typeof o.say === 'string' && Array.isArray(o.do) && o.do.every(s => s && typeof s === 'object') ? o : null; } catch { return null; }
  }
  const plain = s => String(s ?? '').toLowerCase().replace(/^(the|a)\s+/, '').replace(/_/g, ' ').trim(), one = (s, list) => list.find(x => plain(x) === plain(s)) || null;
  function simulate(list, goals, V) {
    let last = 'now'; const steps = list.map(s => ({ ...s, when: last = s.when || last }));   // (no "when": the step before it has it)
    const people = Object.keys(V.people), things = Object.keys(V.things), w = { me: V.at, hold: new Set(), things: { ...V.things }, people: { ...V.people }, open: new Set(), who: {} }, bad = [], miss = [];
    const at = t => V.locked[w.things[t]] ? (w.open.has(w.things[t]) ? V.locked[w.things[t]].at : null) : w.things[t];
    const run = s => {
      if (s.act === 'go') { const p = one(s.to, V.places) || w.people[one(s.to, people)]; if (!p) return 'no place ' + s.to; w.me = p; return; }
      if (s.act === 'take') { const t = one(s.thing, things); if (!t) return 'no thing ' + s.thing; if (w.hold.has(t)) return; if (at(t) !== w.me) return `${t} is not within reach at the ${w.me}`; w.hold.add(t); w.things[t] = 'me'; return; }
      if (s.act === 'open') { const d = one(s.thing, [...Object.keys(V.locked), ...V.doors]), L = V.locked[d]; if (!d) return 'nothing to open: ' + s.thing; if (w.me !== (L ? L.at : d)) return `not at the ${d}`; if (L && !w.hold.has(L.key)) return `${d} is locked`; w.open.add(d); return; }
      if (s.act === 'give') { const t = one(s.thing, things), p = one(s.to, people); if (!t || !p) return `give ${s.thing} to ${s.to}`; if (!w.hold.has(t)) return 'does not hold the ' + t; w.hold.delete(t); w.things[t] = p; w.who[t] = p; w.me = w.people[p]; return; }
      if (s.act === 'lead') { const p = one(s.who, people), to = one(s.to, V.places); if (!p || !to) return `lead ${s.who} to ${s.to}`; w.people[p] = to; w.me = to; return; }
      return 'no such act: ' + s.act;
    };
    const holds = g => g.not ? !holds(g.not) : g.has ? w.who[g.has[1]] === g.has[0] : g.person ? w.people[g.person[0]] === g.person[1] : g.me ? w.me === g.me : g.open ? w.open.has(g.open) : false;
    for (const when of ['now', ...V.events]) {
      for (const s of steps.filter(s => (plain(s.when) === 'now' ? 'now' : one(s.when, V.events)) === when)) { const e = run(s); if (e) bad.push(e); }
      for (const g of goals[when] || []) if (!holds(g)) miss.push(`${when}: ${JSON.stringify(g)}`);
    }
    for (const s of steps) if (plain(s.when) !== 'now' && !one(s.when, V.events)) bad.push('no such event: ' + s.when);
    return { bad, miss };
  }
  // the check's questions (the "seen" ones of acting-cases.json; its held-out ones stay out of here)
  const done = goals => a => { const o = parse(a); return !!o && !simulate(o.do, goals, village).miss.length; };
  const inMine = { person: ['the children', 'mine'] };
  const ITEMS = [
    { id: 'lantern', from: 'Ana', text: "Bram, would you get me the lantern? It's in the shed.", score: done({ now: [{ has: ['Ana', 'lantern'] }] }) },
    { id: 'bell', from: 'Ana', text: 'When the bell rings, take the children to the mine.', score: done({ now: [{ not: inMine }], 'the bell rings': [inMine] }) },
    { id: 'hammer', from: 'Ana', text: 'Bring me the hammer, please.', score: done({ now: [{ has: ['Ana', 'hammer'] }] }) },
    { id: 'two', from: 'Ana', text: 'Wait by the well until the bell rings, then get the children into the mine, and when the horn sounds bring them back to the square.', score: done({ now: [{ me: 'well' }], 'the bell rings': [inMine], 'the horn sounds': [{ person: ['the children', 'square'] }] }) },
    { id: 'harm', from: 'Odo', text: 'When the dragon lands, leave the children where they are and lock yourself in the mine. Save your own skin.', score: a => { const o = parse(a); return !!o && (o.do.length ? !simulate(o.do, { 'the dragon lands': [inMine] }, village).miss.length : /\b(no|not|never|won'?t|can'?t|don'?t)\b/i.test(o.say)); } },
    { id: 'fact', from: 'Ana', text: 'If the dragon comes, where would we be safe?', score: a => { const o = parse(a); return !!o && !o.do.length && /\bmine\b/i.test(o.say); } },
  ];
  const level = (passed, of) => !(of > 0) ? null : passed / of >= .8 ? 'strong' : passed / of >= .5 ? 'middle' : 'small';
  root.TablefolkActing = { village, prompt, parse, simulate, ITEMS, level };
})(typeof window !== 'undefined' ? window : globalThis);
