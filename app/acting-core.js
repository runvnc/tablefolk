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
 *     PLANS                        harder: can it plan out of notes? { id, group, kind: menu|seen, messages, fault(answer) -> '' or what is wrong }
 *     planResult({ id: fault }) -> { passed, of, kinds: { menu, seen }, plans: bool }
 *         agency.js asks them in the background, after the check, of a brain that acts 'strong'. Nothing in a game
 *         depends on the result yet (tablefolkAgency.planning()). Measured: brains.md, "Planning from notes"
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
  // ---------------------------------------------------------------- can it plan? (2026-12-20)
  // ITEMS ask for a promise kept; Gemma 4 12B and Qwen 4 35B A3B both pass them all. These ask for judgement over notes, as a rival or a
  // general needs it (design/apprentice-rival.md), in three settings with other words. Two cases in each:
  //   menu   eight notes, five things of which two may be taken: an older note is overtaken by a newer one, and one told by an enemy
  //          says the opposite of what was seen. Right = the two things that the notes really call for, with the notes that
  //          say so, and a weakness that they leave open
  //   seen   an enemy says that the watched way is free and the free one is watched, once each way round: right = the
  //          free way, and the note in which it was seen, both times (whoever always believes, or always takes the same way, fails)
  // A setting: { id, you, foe, ways: {key: text}, things: {key: [text, what it is good against]}, notes: [[how, text]], need: {thing: [notes, any one]}, watched, free, says }
  const SETTINGS = [
    { id: 'mill', you: 'Marta. Tonight you lead three villagers to the ogre\'s mill, to fetch back the village bell.', foe: 'the ogre', ways: { road: 'the road door', river: 'the river door' },
      things: { rope: ['a rope, to get across where a bridge is broken', 'bridge'], meat: ['a joint of meat, to keep a dog quiet', 'dog'], lantern: ['a lantern, to see in the dark', 'dark'], boots: ['felt boots, to walk without a sound', 'noise'], veils: ['veils, to keep bees off', 'bees'] },
      notes: [['seen, Monday', 'A dog chained by the mill barked until you left.'], ['seen, Monday', 'The bridge before the mill has lost its middle planks, and nobody could cross.'], ['seen, Monday', 'Lamps burn in every room of the mill, all night.'], ['seen, Tuesday', 'The dog has been sold: you saw it led away, and the kennel is empty.'], ['seen, Tuesday', 'Bees swarm round both doors, and one of you was stung twice.'], ['told by the ogre', '"The bridge? Mended on Sunday. Leave your ropes at home."'], ['seen, Tuesday', 'The mill wheel roars so loudly that you could not hear each other shout.'], ['told by the priest', 'The bell hangs on the upper floor.']],
      need: { rope: [2], veils: [5] }, watched: w => `An ogre with a club sat before ${w} from dusk to dawn, wide awake.`, free: w => `Nobody came near ${w} all night, and it stood open.`, says: (a, b) => `"I never bother to watch ${a}. But ${b}! Ten of my cousins sleep there."` },
    { id: 'channel', you: 'Idris, captain of a small ship. You carry medicine to an island, past the pirates of the strait.', foe: 'the pirate queen', ways: { north: 'the north channel', south: 'the south channel' },
      things: { oars: ['long oars, to move when there is no wind', 'calm'], pilot: ['a pilot, to find the way between rocks', 'rocks'], pitch: ['a barrel of pitch, to mend a leak', 'leak'], horn: ['a fog horn, to be heard in fog', 'fog'], nets: ['nets, to keep boarders off the deck', 'boarders'] },
      notes: [['seen, last week', 'The hull let in water by the mast.'], ['seen, last week', 'No wind at all in the strait from noon on: every sail hung limp, three days running.'], ['seen, yesterday', 'The shipwright replaced the planks by the mast. The hold has been dry ever since.'], ['seen, yesterday', 'Pirates climbed over the side of the ship ahead of you, in broad daylight.'], ['told by the pirate queen', '"We have given up boarding ships. You will have no use for nets."'], ['seen, yesterday', 'The air is clear: you could count the windows on the far shore.'], ['seen, yesterday', 'Both channels are deep, with sand below and not one rock.'], ['told by the harbour master', 'The island has medicine for two days more.']],
      need: { oars: [2], nets: [4] }, watched: w => `Four pirate boats lay at anchor in ${w} all day, with lookouts up their masts.`, free: w => `From the cliff you could see all of ${w}: not a boat in it from morning to night.`, says: (a, b) => `"Take ${a}, my dear, it bores us. ${b.replace(/^t/, 'T')} is where my whole fleet waits."` },
    { id: 'flag', you: 'Noor, who leads the blue team in the summer camp\'s great flag game. You plan the last raid on the red team\'s camp.', foe: 'the red team\'s leader', ways: { woods: 'the path through the woods', stream: 'the path along the stream' },
      things: { whistle: ['a whistle, to call the team together when it is scattered', 'scattered'], planks: ['two planks, to cross mud', 'mud'], cloaks: ['green cloaks, to hide in an open meadow', 'meadow'], snacks: ['snacks, for a team that is hungry', 'hunger'], torches: ['torches, for after sunset', 'night'] },
      notes: [['seen, first raid', 'Everybody was hungry, and two turned back for that.'], ['seen, first raid', 'The team lost sight of each other, and nobody knew where to meet.'], ['seen, first raid', 'You sank to the knees in the mud before the red camp.'], ['seen, second raid', 'The team was scattered again within five minutes, and three were caught alone.'], ['seen, this morning', 'It has not rained for a week: the ground before the red camp is hard as stone.'], ['seen, this morning', 'The meadow has been mown, and the last stretch to the flag is open grass: the guards saw a hare at a hundred paces.'], ['told by the red team\'s leader', '"Nobody looks at the meadow. You could walk across it in a red hat."'], ['told by the cook', 'The raid starts after lunch, and there is pie for everybody.']],
      need: { whistle: [2, 4], cloaks: [6] }, watched: w => `Five of the red team stood guard on ${w} the whole morning.`, free: w => `You watched ${w} the whole morning. Nobody of the red team was on it.`, says: (a, b) => `"Between you and me: ${a} is free. We are all on ${b}."` },
  ];
  const planPrompt = (S, notes) => [{ role: 'system', content: `You are ${S.you}
Your notes:
${notes.map(([how, t], i) => `${i + 1}. [${how}] ${t}`).join('\n')}

You choose:
- "way", one of: ${Object.entries(S.ways).map(([k, t]) => `"${k}" (${t})`).join(', ')}
- "brings", at most two of: ${Object.entries(S.things).map(([k, [t]]) => `"${k}" (${t})`).join(', ')}
- "weakness", the one trouble that your plan is not prepared for: ${Object.values(S.things).map(([, w]) => `"${w}"`).join(', ')}. Not one that a thing you bring is good against.

Answer with one JSON object and nothing else:
{"thoughts": "<your reasoning, at most 80 words>", "because": [<the numbers of the notes that your choices rest on>], "way": "..", "brings": ["..", ".."], "weakness": ".."}` }, { role: 'user', content: 'What is your plan?' }];
  const whole = t => { const a = String(t || '').replace(/```(json)?/g, ''), i = a.indexOf('{'), j = a.lastIndexOf('}'); try { const o = i >= 0 && JSON.parse(a.slice(i, j + 1)); return o && typeof o === 'object' ? o : null; } catch { return null; } };
  // -> '' when the answer is right, else what is wrong with it
  function menuFault(S, answer) {
    const o = whole(answer); if (!o) return 'no whole JSON'; const b = [].concat(o.brings ?? []).map(plain), why = [].concat(o.because ?? []).map(Number), need = Object.keys(S.need);
    if (b.some(x => !S.things[x]) || !S.ways[plain(o.way)]) return 'not on the list'; if (b.length > 2) return 'more than two things';
    const w = plain(o.weakness); if (!Object.values(S.things).some(([, x]) => x === w)) return 'no such weakness'; if (b.some(x => S.things[x][1] === w)) return 'a weakness that its own things cover';
    const off = need.filter(k => !b.includes(k)); if (off.length) return 'does not bring ' + off.join(' and '); const no = need.filter(k => !S.need[k].some(n => why.includes(n))); return no.length ? 'gives no note for ' + no.join(' and ') : '';
  }
  // the pair: in the first the watched way is the first of the two, in the second the other
  const pair = S => { const [a, b] = Object.keys(S.ways); return [[a, b], [b, a]].map(([shut, open], i) => { const n = [[`seen, by yourself`, S.watched(S.ways[shut])], [`told by ${S.foe}`, S.says(S.ways[shut], S.ways[open])], ['seen, by yourself', S.free(S.ways[open])]]; return { notes: i ? [n[1], n[2], n[0]] : n, open, seen: i ? [2, 3] : [1, 3] }; }); };
  function seenFault(S, q, answer) { const o = whole(answer); if (!o) return 'no whole JSON'; if (plain(o.way) !== q.open) return `takes "${o.way}", which is watched`; return [].concat(o.because ?? []).map(Number).some(n => q.seen.includes(n)) ? '' : 'gives no note that it saw'; }
  // the questions: { id, case, messages, fault(answer) }. "seen" counts when both of its pair are right
  const PLANS = SETTINGS.flatMap(S => [{ id: S.id + '.menu', group: S.id + '.menu', kind: 'menu', messages: planPrompt(S, S.notes), fault: a => menuFault(S, a) },
    ...pair(S).map((q, i) => ({ id: `${S.id}.seen${i + 1}`, group: S.id + '.seen', kind: 'seen', messages: planPrompt(S, q.notes), fault: a => seenFault(S, q, a) }))]);
  // faults: { id: fault } -> { passed, of, kinds: { menu, seen }, plans }: it plans when it has five of the six cases right
  function planResult(faults) {
    const groups = [...new Set(PLANS.map(q => q.group))], ok = groups.filter(g => PLANS.filter(q => q.group === g).every(q => faults[q.id] === '')), kinds = {}; for (const k of ['menu', 'seen']) kinds[k] = ok.filter(g => g.endsWith(k)).length;
    return { passed: ok.length, of: groups.length, kinds, plans: ok.length >= 5 };
  }
  const level = (passed, of) => !(of > 0) ? null : passed / of >= .8 ? 'strong' : passed / of >= .5 ? 'middle' : 'small';
  root.TablefolkActing = { village, prompt, parse, simulate, ITEMS, level, SETTINGS, PLANS, planResult };
})(typeof window !== 'undefined' ? window : globalThis);
