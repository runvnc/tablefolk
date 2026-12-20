// keeper-visits.js: what every party from St Merrimoor's gets up to in the fight, and the player's answer (2026-12-20). A wave was over in
// ten seconds with Assembly at the gate, and nobody had anything to do. Now every party has its own nonsense: twice in a
// fight it begins (a scrum, a curtain speech, a petition), nothing gets through to them while it lasts, and two buttons
// stand under the question at the top. The right one hurts them all and leaves them gaping; the wrong one, or none for
// 16 seconds, does them good, and the fight goes on. It can be put off, never lost by it: a first-timer still wins.
// A bucket of cold water over any of them ends it too, with no more said. The clue is in the line that announces it.
//   TRICKS, trickOf(spec) -> a party's two turns        (no game in it: tools/keeper-visits-test.mjs)
//   createVisits(ctx) -> { tick(), active(), blocks(hero), buttons(), answer(i), soaked(hero), buckles(), line(), clear(), stats() }
const T = (say, what, good, bad, hit, miss) => ({ say, what, good, bad, hit, miss });
export const TRICKS = {
  hockey: { match: /hockey/i, turns: [
    T('Scrum! Heads down, St Merrimoor\'s!', 'are in a scrum, heads down: nothing gets through. They only came for the ball.', '🏑 Roll a ball down the corridor', '📣 Tell them to play nicely', 'All of them run after it, into one another.', 'They do play nicely. It makes them stronger.'),
    T('Half time! Who has the oranges?', 'are having half time, and nobody may hit anybody in half time. A referee could end it.', '🥅 Blow a whistle: second half!', '🍊 Pass them the oranges', 'They charge off the wrong way, and into a wall.', 'Vitamins. They are much better now.'),
    T('TEAM TALK! Gather in! Who are we?', 'are having a team talk, and cannot hear a thing outside it. Nobody has told them who is captain.', '🧢 Throw in one captain\'s cap', '👐 Join the huddle', 'Six hands on one cap. It is the end of the team.', 'You are very warm, and they are very much better.'),
    T('Photograph! Everybody hold still and say "Cheese"!', 'are posing for the team photograph, and will not be hit in it. The one who takes it could keep them waiting.', '📷 "One more. Somebody blinked."', '😁 Say "Cheese"', 'Forty photographs later they cannot feel their faces.', 'It is a lovely one. They each want a copy.')] },
  drama: { match: /drama|stage/i, turns: [
    T('Friends! Romans! Goblins! Lend me your ears!', 'are giving a speech, and grow with every look. Whatever you do, do not applaud.', '🍅 Boo, and throw a turnip', '👏 Applaud', 'Nobody has ever booed them before. It goes very deep.', 'An encore! They swell visibly.'),
    T('I die! I die! ...I am still dying.', 'are all dying at great length, and cannot be hit until somebody ends the scene.', '🎭 Drop the curtain', '💐 Throw flowers', 'The curtain is a carpet, and it is heavy.', 'They rise for the flowers, quite recovered.'),
    T('This is my SOLO. Nobody move.', 'are lit from above and singing, and no blow gets past the high note. They have forgotten to learn the second half.', '📖 Prompt them with the wrong line', '🌹 Weep openly', '"To be or not to bee-keep." They never find the way back.', 'Real tears! They can live on that for a month.'),
    T('An interval! Ices in the foyer!', 'have gone for the interval, and one does not strike the audience. They would believe anything about the second act.', '📰 Read them the review: "Wooden"', '🍨 Sell them an ice', 'One star. They read it again, hoping for another.', 'Strawberry. It restores them completely.')] },
  parents: { match: /parent|petition/i, turns: [
    T('We have a PETITION. Forty signatures. Who is in charge here?', 'are waving a petition, and nobody dares touch it. It wants a signature: any signature.', '✍ Sign it "The Headmaster"', '📜 Ask to hear all of it', 'He has been sent forty letters by the time they look up.', 'All forty pages. They are refreshed by it.'),
    T('And another thing! The CANTEEN!', 'have found something else to complain of. They might be sent to wait somewhere.', '🪑 Show them to the waiting room', '🙇 Say that you are sorry', 'There is no waiting room. It takes them some time to be sure.', 'They knew it! They are delighted.'),
    T('We should like to see the KITCHENS.', 'are inspecting, with one white glove, and nobody may touch them. They have not asked what is in the pot.', '🍲 Tell them what is in the pot', '🧽 Offer to clean it', 'They ask to sit down. There is nowhere that they are willing to sit.', 'Very proper. They have hope for you, and it agrees with them.'),
    T('My Nigel is GIFTED.', 'are comparing their children, and nothing gets through. It would only take one better child.', '🎻 Mention a child who plays the violin', '🥇 Agree that Nigel is gifted', 'Every one of them remembers an urgent lesson at home.', 'He is! He IS! They glow.')] },
  oldboys: { match: /old boys|school song/i, turns: [
    T('Merri-MOOR! Merri-MOOR! Forever and a day!', 'are singing the school song, arm in arm, and your staff have tears in their eyes. Somebody should drown it out.', '🪕 Have the kobolds sing louder', '🎵 Hum along', 'Two verses of "Ode to a Damp Sock", and they have to sit down.', 'They had forgotten the third verse. Now they have it back.'),
    T('Who is for a nap? Just five minutes...', 'have sat down for a nap after their lunch, and it would do them good. Wake them!', '🔔 Ring the bell for lessons', '🛏 Fetch them a blanket', 'Forty years on, they still run. Into the rock, mostly.', 'Out like lamps, and up like lions.'),
    T('In MY day this was all rock.', 'are remembering, all at once, and cannot be reached. One wrong date would do it.', '📅 "That was the year after, surely"', '🪑 Ask to hear more', 'They will never agree on it. Two are no longer speaking.', 'Nobody has asked in years. They are boys again.'),
    T('A toast! To absent friends!', 'are drinking a toast, and nobody is hit during a toast. They have not looked at who is paying.', '🧾 Bring them the bill', '🥂 Raise a glass', 'It is itemised. They go through it twice, and go pale twice.', 'Absent friends! And present ones! They feel marvellous.')] },
  nature: { match: /nature|pencils/i, turns: [
    T('Hold still! I am doing the EARS.', 'are drawing your staff, who are holding still for it. A model who will not hold still spoils everything.', '💃 Have everyone dance', '🖼 Pose in profile', 'Fourteen ears on one goblin. They give up art.', 'A lovely likeness. They have never been so happy.'),
    T('A rare one! Nobody move!', 'are creeping up on something rare with a net. They love an animal with a sad story.', '🐻 Say there is a bear behind them', '🥕 Offer them a carrot for it', 'There is no bear. They will not know that until Thursday.', 'So kind! They take heart.'),
    T('Shh. It is NESTING.', 'are whispering round Fidget, who has been sitting down. Something might hatch.', '🥚 Roll an egg into the middle', '🤫 Whisper too', 'It is a rock, painted. They guard it from each other.', 'Such respect for nature. It gives them strength.'),
    T('We have made you all little HOUSES.', 'are putting up nesting boxes, and have the hammers. They have not asked how big a troll is.', '📏 Ask for one in troll', '🏠 Move in at once', 'They measure. They sit down among the planks.', 'It fits! They have never been so proud.')] },
  inspector: { match: /sir_pleasance|inspector of dungeons/i, turns: [
    T('One moment. I must write this DOWN.', 'is writing a report, and no blow reaches him behind that clipboard. He cannot stand a form with a mistake in it.', '🖋 Tell him he has spelt "dungeon" wrong', '📋 Tell him to take his time', 'He has. He has to start again, in tears, from page one.', 'He does. Page nine is a tonic to him.')] },
  head: { match: /honoria/i, turns: [
    T('I shall wait. I have ALL day.', 'is waiting for silence, and nobody can strike a Headmistress who is waiting. She was engaged once, for a fortnight.', '💍 Say the Headmaster still has the ring', '🤫 Be silent', 'She sits down for a moment. The Headmaster says nothing at all.', 'Silence. It does her a world of good.'),
    T('And WHOSE hockey ball is this?', 'has found the ball, and wants a name. Any name but yours.', '👉 "The Headmaster\'s, miss"', '🙋 "Mine, miss"', 'She writes to him there and then, with her back to you.', 'Honesty! She is moved, and feels far better.')] },
  pupils: { match: /./, turns: [
    T('Extra credit! This one is worth extra credit!', 'are comparing their homework, and blows bounce off the satchels. A wrong answer would spoil it.', '✏️ Shout a wrong answer', '📚 Wish them luck', 'Now neither of them is sure of anything.', 'How kind. They revise, and are the better for it.')] },
};
export function trickOf(spec = {}) { const t = [spec.name, spec.title, spec.announce, spec.warning].filter(Boolean).join(' '); return [TRICKS.head, TRICKS.inspector, ...Object.values(TRICKS)].find(q => q.match.test(t)); }
export const VISIT = { waits: 16, dazed: 4500, hurt: .22, heals: .12, at: [.97, .5], health: [1.25, 1.4, 1.5, 1.6], lordHealth: 1.25, buckle: .2, buckles: 3 };

// ctx: heroes(), hp(g) -> { hp, max }, engaged(hero), hurt(g, n, how), heal(g, n), daze(g, ms), say(g, text), toast(text, kind), narrate(text), badge(g, text), sound(id, g), speed(), paused(), knowsLord(), called(g)
export function createVisits(ctx, rand = Math.random) {
  let group = null, set = null, next = 0, on = null, used = 0, buckleAt = 0; const tally = { begun: 0, right: 0, wrong: 0, late: 0, soaked: 0 };
  const all = () => ctx.heroes().filter(h => !h.defeated), health = () => { const H = all(); let hp = 0, max = 0; for (const h of H) { const q = ctx.hp(h); hp += q.hp; max += q.max; } return hp / Math.max(1, whole || max); };
  const most = new Map(); let whole = 0;
  // a party that comes back does something else: the two turns it has used least (the Old Boys told the same jokes twice)
  const told = new Map();
  function turnsFor(spec) { const t = trickOf(spec), n = t.turns.map((x, i) => ({ x, i, n: told.get(x.say) || 0 })).sort((a, b) => a.n - b.n || a.i - b.i).slice(0, 2).map(q => q.x); for (const x of n) told.set(x.say, (told.get(x.say) || 0) + 1); ctx.keep?.([...told]); return { turns: n }; }
  const each = f => { for (const h of all()) f(h); };
  // what the button did, in plain numbers, where the question stood: nobody could tell whether the jokes mattered (2026-12-20)
  let shown = null; const show = (good, text) => { shown = { good, text, until: performance.now() + 6500 }; };
  function end(kind) {
    if (!on) return; const t = on.t, H = all(); on = null; tally[kind]++;
    const how = kind === 'right' ? ctx.right?.() : '';   // (a party that was warned of it, or one that believes anything: keeper-rival.js)
    if (how === 'coached') { each(h => ctx.badge(h, 'not fooled!')); ctx.narrate('Not one of them looks round. Somebody has been practising with them. It will not work a second time.'); show(false, 'They were not fooled: it did nothing this time.'); }
    else if (kind === 'right') { const before = H.reduce((n, h) => n + ctx.hp(h).hp, 0); each(h => { ctx.hurt(h, Math.max(1, Math.min(Math.round(ctx.hp(h).max * VISIT.hurt * (how === 'more' ? 1.5 : 1)), ctx.hp(h).hp - 1)), 'is taken in'); ctx.daze(h, VISIT.dazed); ctx.badge(h, 'dazed!'); }); ctx.sound('hit', H[0]); ctx.narrate(t.hit); const n = Math.max(0, Math.round(before - H.reduce((n, h) => n + ctx.hp(h).hp, 0))); show(true, `It worked! ${n ? `${n} health gone, and ` : ''}${H.length > 1 ? 'they all stand' : 'they stand'} dazed: hit them now.`); }
    else if (kind === 'soaked') { each(h => ctx.daze(h, VISIT.dazed / 2)); show(true, 'Cold water stopped it. They can be hit again.'); ctx.narrate('That is the end of that. Nobody keeps it up with wet socks.'); }
    else { const before = H.reduce((n, h) => n + ctx.hp(h).hp, 0); each(h => { ctx.heal(h, Math.ceil(ctx.hp(h).max * VISIT.heals)); ctx.badge(h, 'much better!'); }); const s = kind === 'late' ? 'Nobody stopped them, and it has done them a world of good.' : t.miss; ctx.narrate(s); const n = Math.max(0, Math.round(H.reduce((n, h) => n + ctx.hp(h).hp, 0) - before)); show(false, `${kind === 'late' ? 'Too late' : 'That was the wrong one'}: ${n ? `they got ${n} health back` : 'it did them good'}.`); }
  }
  function tick(dt = .6) {
    const H = all(); if (!H.length) { if (group) { group = null; on = null; } return; }
    const gr = H[0]._threat?.group; if (group && gr?.spec?.round2) group = gr;   // (the one by the back way is the same party)
    if (gr && gr !== group && !H.some(h => h._threat?.group === group)) { group = gr; set = turnsFor(gr.spec); next = 0; on = null; used = 0; buckleAt = 0; whole = 0; most.clear(); }
    for (const h of H) if (!most.has(h.id)) { most.set(h.id, ctx.hp(h).max); whole += ctx.hp(h).max; }   // (the one who comes round the back joins later)
    if (on) { if (!ctx.paused()) on.left -= dt * ctx.speed(); if (on.left <= 0) end('late'); return; }
    const t = set?.turns[next]; if (!t || health() > VISIT.at[next] || !H.some(ctx.engaged)) return;
    next++; tally.begun++; on = { t, left: VISIT.waits, swap: rand() < .5 }; const who = H[0];
    ctx.say(who, t.say); for (const h of H) ctx.badge(h, 'cannot be hit'); ctx.sound('keeper_bell', who);
  }
  return {
    tick, active: () => !!on, blocks: h => !!on && !!h?._threat, stats: () => ({ ...tally }), clear: (x = []) => { group = on = null; told.clear(); for (const [k, n] of x || []) told.set(k, n); }, told: () => [...told],
    line: () => on ? `${group.spec?.title || (group.spec?.lord ? 'The Inspector' : 'They')} ${on.t.what}` : '',
    // (for a few seconds after: what came of it)
    outcome: () => !on && shown && performance.now() < shown.until ? shown : null,
    left: () => on ? Math.ceil(on.left) : 0,
    buttons: () => on ? (on.swap ? [on.t.bad, on.t.good] : [on.t.good, on.t.bad]) : [],
    answer(i) { if (!on) return false; const right = on.swap ? i === 1 : i === 0; end(right ? 'right' : 'wrong'); return right; },
    soaked() { if (on) end('soaked'); },
    // the Inspector's secret, used by hand: three times, with a pause between
    buckles: () => ctx.knowsLord() && group?.spec?.lord && !group.spec.title && used < VISIT.buckles && !on ? { left: VISIT.buckles - used, near: all().some(ctx.engaged), ready: performance.now() > buckleAt && all().some(ctx.engaged) } : null,   // (somebody has to be there to do it: he lost a piece of armour to nobody, 2026-12-20)
    buckle() { const b = this.buckles(), h = all()[0]; if (!b?.ready || !h) return false; used++; buckleAt = performance.now() + 9000 / ctx.speed(); ctx.hurt(h, Math.max(1, Math.round(ctx.hp(h).max * VISIT.buckle)), 'loses a piece of armour'); ctx.daze(h, 2500); ctx.say(h, ['Who told you about the buckles?', 'That was my BACK plate. My front one. My back one!', 'I shall have to write this down in my vest.'][used - 1]); return true; },
  };
}
