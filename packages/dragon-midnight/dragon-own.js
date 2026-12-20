// dragon-own.js: a plan in your own words, carried out in front of you (design/dragon-any-plan.md). dragon-plans.js has the rules and the
// questions to the model; this is the stage: people who walk, dig, carry and pour, what stands on the green because of it, what the
// dragon does when he comes to it, and the sentence about it afterwards. Only with a brain that can act. dragon.js calls in:
//   able(), supper(text) -> true when it was answered here, target(id), post(id), work(dm), freeze(), meet(t), cause(v), rows(), knows(id)
import * as Q from './dragon-plans.js';

const OK = { pike: 'Right. I\'ll write it down.', hodge: 'Hm. Aye.', rusk: 'I\'m in! What am I in?', farthing: 'If I must.', midge: 'I\'m coming.' };
const NO = { pike: 'No. Not tonight, and not on my watch.', hodge: 'No.', rusk: 'I\'d rather not, if it\'s all the same!', farthing: 'I have an appointment. Elsewhere.', midge: 'I want to do something else.' };
const SIDE = { pike: [-1.2, .6], hodge: [1.3, .8], rusk: [.2, 1.5], farthing: [-1.8, 1.7], midge: [1, -.4] };   // nobody stands in anybody
const THINK = ['It goes quiet. Rusk stops chewing. They look at you, and then at each other.', 'Captain Pike gets out a pencil. She puts it away. She gets it out again.', 'Nobody has ever said that at supper before. You can see them going through it, one end to the other.', 'Midge has come out from under the table to hear this properly.'];
const cap = s => s[0].toUpperCase() + s.slice(1);

export function createOwn(x) {   // x: the game's own hands (dragon.js)
  const { api, ui, things, drake, C, say, under, model, note, at, byId, posOf, dist, playerPos, voice, live, sleep, quiet } = x, W = window, NAME = Q.NAME;
  const L = () => x.L, K = () => x.K, O = () => x.L.own || null, part = id => O()?.plan.people[id];
  const level = () => { try { return W.tablefolkDragonPlans || W.tablefolkAgency?.acting?.() || 'none'; } catch { return 'none'; } };
  const able = () => x.brain() && level() === 'strong' && !!W.TablefolkSchemes;
  const world = () => ({ L: L(), K: K(), gone: id => !byId(id) || !!byId(id)._gone });
  const ask = (messages, max, ms, temperature = .7) => model(null, null, max, { messages, ms, temperature });
  // a line that is not so is not said (and is counted)
  const so = (t, when, o = O(), place = null, id = '') => { const u = C.unknown(K(), t, L()), bad = (id && new RegExp(`(?:^|,)\\s*${{ pike: '(?:captain|pike)', farthing: '(?:mr\\.? )?farthing' }[id] || id}\\s*[,.!?]`, 'i').test(t) ? 'speaks to itself by name: ' + t : '') || Q.untrue(t, o, { when, at: place }) || Q.untold(id, t, world()) || (u ? 'tells: ' + u : ''); if (bad) { note('untrue', t, bad); o.cut = (o.cut || 0) + 1; } return !bad; };
  const kept = (o, when, who, line, fact = '') => o.said.push({ at: when, who, line, ...(fact ? { fact } : {}) });

  // ---------------------------------------------------------------- at the table
  let thinkN = 0;
  async function supper(text) {
    const was = L(), w = world(); ui.talkingTo = 'supper'; for (const id of Q.FOLK) x.talkAt[id] = performance.now() + 130000;
    x.wait(1); let r = null; const t0 = performance.now(), hush = () => ui.caption(THINK[thinkN++ % THINK.length], 6000), think = setInterval(hush, 7000); hush();
    try {
      const q = Q.prompt(text, w); let raw = await ask(q, 1200, 60000); r = Q.read(raw || '', text, w); note('own raw', raw || '(no answer)');
      if (!r.plan && raw) { raw = await ask([...q, { role: 'assistant', content: raw.slice(0, 1500) }, { role: 'user', content: `That could not be read (${r.errors.slice(0, 3).join('; ')}). Give the whole JSON object again, shorter.` }], 1200, 60000); r = Q.read(raw || '', text, w); note('own raw', raw || '(no answer)'); }
    } finally { clearInterval(think); x.wait(-1); for (const id of Q.FOLK) x.talkAt[id] = performance.now() + 1500; }
    if (L() !== was || was.phase !== 'evening') return true;
    note('own took', Math.round(performance.now() - t0)); if (!r?.plan) { note('own none', (r?.errors || []).join('; ')); return false; }
    const p = r.plan, yes = Q.FOLK.filter(id => p.people[id]?.yes), grown = yes.filter(id => id !== 'midge'), o = Q.newOwn(p), before = was.own;
    was.speeches = (was.speeches || 0) + 1; for (const id of Q.FOLK) (was.asked ||= {})[id] = 'own'; note('own plan', JSON.stringify(p)); if (r.errors.length) note('own errors', r.errors.join('; '));
    if (grown.length) {
      C.PLANS.own.name = p.name; C.PLANS.own.does = p.does; C.setPlan(was, Q.base(p) || 'own'); was.refused = {}; was.slate = true; was.spoke = was.supperOver = true;
      if (before) { o.works = before.works; o.log = before.log; o.said = before.said; } was.own = o; for (const id of yes) was.crew[id] = true;
    }
    const order = [...Q.FOLK.filter(id => p.people[id] && id !== 'midge').sort((a, b) => p.people[b].yes - p.people[a].yes), ...(p.people.midge ? ['midge'] : [])];
    for (const id of order) x.talkAt[id] = performance.now() + 60000;   // nobody leaves the table before they have answered
    for (const id of order) {
      const a = p.people[id]; let line = a.answer; if (!line || !so(line, 'table', o, null, id)) line = (a.yes ? OK : NO)[id];
      await quiet(); if (L() !== was || was.phase !== 'evening') return true; x.eye(byId(id)); say(id, line); under(id, line, 2600 + line.length * 30); kept(o, 'table', id, line);
      if (!a.yes) (was.refused ||= {})[id] = 'own'; await sleep(1900 + line.length * 34); x.talkAt[id] = performance.now() + 400;
    }
    if (L() !== was) return true; ui.talkingTo = null; if (p.people.pike?.yes && p.people.midge?.yes) was.pikeKnows = true; was.jobs.pike.gate = Q.quietPike(p);
    if (grown.length) { ui.plan(p.name, p.does, yes.length); things.sound.bell(.35, true); note('supper', 'own', yes.join()); x.slate(); }
    else { was.spoke = was.speeches > 2; ui.caption('Nobody gets up. Somebody gives you more goose. But you have said it aloud, and supper is not over.', 6000); }
    return true;
  }

  // ---------------------------------------------------------------- who goes where
  const place = (k, id) => { const s = Q.SPOTS[k], [a, b] = SIDE[id]; return s.inside ? { x: s.x + a * .8, z: s.z + b * .6 } : { x: s.work.x + a * 1.2, z: s.work.z - b * .9 - .7 }; };
  const from = (t, id) => { const s = Q.SPOTS[Q.THINGS[t].at], [a, b] = SIDE[id]; return { x: s.x + a * .7, z: s.z + b * .5 }; };
  const step = id => { const p = part(id); return p?.yes ? p.steps[p.i] || null : null; };
  // null: the timetable and the old jobs have them
  function target(id) {
    const p = part(id); if (!p?.yes || L().phase !== 'evening') return null; const st = step(id);
    if (!st) return p.end ? { ...place(p.end.at, id), near: 1.1 } : null; if (st.act === 'job') return null;
    if (st.act === 'get' || st.act === 'carry' && !p.has) return { ...from(st.thing, id), near: 1.2 };
    if (st.act === 'tell') { const g = byId(st.who); return g && !g._gone ? { ...posOf(g), near: 1.8 } : null; }
    return { ...place(st.act === 'ring' ? 'tower' : st.at, id), near: 1.2 };
  }
  function post(id) {   // at midnight
    const p = part(id), e = p?.end; if (!p?.yes || !e || step(id)?.act === 'job' && e.do === 'wait') return null;
    return e.do === 'hide' && !Q.SPOTS[e.at].inside ? { x: 11, z: -5, near: 1.4 } : { ...place(e.at, id), near: 1 };
  }

  // ---------------------------------------------------------------- the work: hands and minutes
  const turnOver = p => { p.i++; p.t = 0; p.n = 0; p.has = p.begun = p.waits = false; };
  function next(id) { const p = part(id), l = Q.label(p.steps[p.i]); Q.note(O(), L().min, id, 'done: ' + l); note('own done', id, l); turnOver(p); x.slate(); }
  function fail(id, why) { const p = part(id), l = Q.label(p.steps[p.i]), key = 'fail' + p.i; p.failed.push(`${l} (${why})`); Q.note(O(), L().min, id, `failed: ${l} (${why})`); note('own failed', id, l, why); turnOver(p); remark(id, `You were ${l}. It did not work: ${why}.`, key); x.slate(); }
  // something has happened in front of somebody: what they say about it, held against the facts. Once for each thing
  async function remark(id, fact, key) {
    const o = O(), g = byId(id); if (!g || g._gone || (o.remarked ||= {})[id + key]) return; o.remarked[id + key] = true; note('own fact', id, fact);
    if (dist(posOf(g), playerPos()) > 15) { ui.toast(fact.replace(/\bYou were\b/g, `${NAME[id]} was`).replace(/\bYou have\b/g, `${NAME[id]} has`).replace(/\bYou\b/g, NAME[id])); return; }
    const t = await model(`${x.voiceOf(id)} The village is carrying out the porter's plan: "${o.plan.said}". Say one short, dry, funny sentence about what has just happened, at most 16 words, in your own voice. Say nothing that is not so, and promise nothing.`, `What has just happened: ${fact}`, 60, { ms: 9000 });
    if (O() !== o || L().phase !== 'evening' || !t || !so(t, 'after', o, null, id)) return; await quiet(); if (O() !== o) return; say(id, t); kept(o, C.fmt(L().min), id, t, fact);
  }
  const ahead = (o, test, but) => Q.FOLK.some(i => { const p = o.plan.people[i]; return i !== but && p?.yes && p.steps.slice(p.i).some(test); });
  const beside = g => dist(playerPos(), g.root.position) < 2.6;   // you lend a hand by standing there
  const mutter = (o, id, line) => { if (line && so(line, 'table', o, null, id)) { say(id, line); kept(o, C.fmt(L().min), id, line); } };
  const JOBS = { charcoal: 'coal', soak: 'water' };
  function job(o, id, st, p) {
    const l = L(), j = JOBS[st.job] || st.job; if (!p.begun) { p.begun = true; mutter(o, id, st.say); l.jobs[id][j] = true; if (j === 'haul' && id !== 'pike') l.jobs[id].wind = true; note('own job', id, j); x.slate(); }
    if (j === 'haul' && l.haul >= 1 || j === 'bolt' && l.bolts.straight + l.bolts.bent > 0 || j === 'water' && !C.driest(l)) { next(id); l.jobs[id][j] = false; }
  }
  function work(dm) {
    const o = O(); if (!o || L().phase !== 'evening') return; Q.leak(o, dm);
    for (const id of Q.FOLK) {
      const p = part(id), st = step(id), g = byId(id); if (!st || !g || g._gone) continue; if (st.act === 'job') { job(o, id, st, p); continue; }
      const t = target(id); if (!t || g.turnMove || dist(posOf(g), t) > 1.9 || performance.now() < (x.talkAt[id] || 0)) continue;
      if (!p.begun) { p.begun = true; p.t = 0; p.n = 0; if (st.act !== 'tell') mutter(o, id, st.say); }
      p.t += dm; DO[st.act](o, id, st, p, g, dm);
    }
    for (const w of o.works) { w.top = Math.max(w.top || 0, w.level); if (w.kind === 'ditch' && w.top > .5 && w.level < w.top * .55 && !w.told) { w.told = true; const id = w.by.filter(byId).sort((a, b) => dist(posOf(byId(a)), playerPos()) - dist(posOf(byId(b)), playerPos()))[0]; if (id) remark(id, 'The earth is drinking what was poured into the ditch: it has gone down by half.', 'leak'); } }
    if ((tickN = (tickN + 1) % 25) === 0) things.own(o);
  }
  let tickN = 0;
  function pick(o, id, st, p, g) {   // one load, if there is one left
    if (p.t < 1.5) return false; p.t = 0; const l = L(); if (Q.stock(l)[st.thing] <= 0) { if (p.n) next(id); else fail(id, `there was no ${Q.THINGS[st.thing].name} left`); return false; }
    (l.taken ||= {})[st.thing] = (l.taken[st.thing] || 0) + 1; if (st.thing === 'water') things.sound.dip(posOf(g)); else api.sound?.('pickup'); return true;
  }
  const DO = {
    get(o, id, st, p, g) { if (!pick(o, id, st, p, g)) return; p.hold.push(st.thing); next(id); },
    carry(o, id, st, p, g) {
      if (!p.has) { if (pick(o, id, st, p, g)) p.has = true; return; }
      const d = Q.workAt(o, 'ditch', st.at);
      if (st.pour && (!d || d.done < .95) && L().min < 23 * 60 + 25 && ahead(o, s => s.act === 'dig' && s.at === st.at)) { p.t = 0; if (!p.waits) { p.waits = true; remark(id, `You have brought ${st.thing} to pour into the ditch, and the ditch is not dug yet. You have to stand there and hold it.`, 'waits'); } return; }
      if (p.t < 1.2) return; p.t = 0; p.has = false; p.n++; const w = st.pour ? Q.pour(o, st.at, id, st.thing) : Q.put(o, st.at, id, st.thing); if (st.pour) things.sound.splash(posOf(g)); else things.sound.thump(.2);
      things.own(o); if (p.n >= st.n) { next(id); ui.toast(cap(Q.describe(w)) + '.'); }
    },
    dig(o, id, st, p, g, dm) {
      const w0 = Q.workAt(o, 'ditch', st.at)?.done || 0, you = beside(g), w = Q.dig(o, st.at, id, dm * (you ? 1.5 : 1), p.hold.includes('shovel') || Q.workAt(o, 'pile', st.at)?.has.shovel > 0);
      if (you && !o.youDug) { o.youDug = true; ui.toast(`You dig beside ${NAME[id]}. It goes faster with you.`); } if (Math.floor(w.done * 12) !== Math.floor(w0 * 12)) { things.own(o); things.sound.thump(.12); x.slate(); }
      if (w0 < .5 && w.done >= .5) remark(id, `The ditch at ${Q.SPOTS[st.at].name} is half dug. It is ${C.fmt(L().min)}.`, 'half'); if (w.done >= 1) { next(id); if (w0 < 1) ui.toast(cap(Q.describe(w)) + '.'); }
    },
    build(o, id, st, p, g, dm) {
      for (const h of p.hold.splice(0)) if (h === 'shovel') p.hold.push(h); else Q.put(o, st.at, id, h);
      const pile = Q.workAt(o, 'pile', st.at); if (!pile || !Object.keys(pile.has).length) { if (p.t < 60 && ahead(o, s => s.act === 'carry' && s.at === st.at && !s.pour, id)) return; Q.build(o, st.at, id, st.what, 0); fail(id, 'there was nothing there to build it out of'); return; }
      const w0 = Q.workAt(o, 'build', st.at, st.what)?.done || 0, w = Q.build(o, st.at, id, st.what, dm * (beside(g) ? 1.5 : 1)); if (Math.floor(w.done * 6) !== Math.floor(w0 * 6)) { things.own(o); things.sound.thump(.15); x.slate(); }
      if (w.done >= 1) { next(id); ui.toast(cap(Q.describe(w)) + '.'); remark(id, `You have finished building this: ${Q.describe(w)}.`, 'built' + st.what); }
    },
    ring(o, id) { things.sound.bell(.9); ui.caption(`${NAME[id]} rings the bell.`, 3000); next(id); },
    tell(o, id, st) { mutter(o, id, st.say); next(id); },
    stand(o, id) { next(id); }, take(o, id) { next(id); },
  };

  // ---------------------------------------------------------------- midnight: he comes to what is really there
  let coming = [];
  function freeze() { const o = O(); coming = []; if (!o) return; o.frozen = Q.ledger(o, { L: L() }); o.met = []; things.own(o); note('ledger', o.frozen.join(' | ')); coming = Q.meets(o, L().egg.where).map(m => ({ m, r: null, p: null })); if (coming[0]) begin(coming[0]); }
  const begin = c => c.p ||= ask(Q.meetPrompt(c.m, O(), world()), 240, 15000, .8).then(raw => { note('meet raw', raw); c.r = Q.readMeet(raw || '', c.m, O()); }).catch(() => {});
  async function meet(t) { try { await meets(t); } finally { x.shot?.(null); } }
  async function meets(t) {
    const o = O(); if (!o) return; const stopped = () => !live(t) || L().dead || L().given;
    for (const [i, c] of coming.entries()) {
      if (stopped()) return; const { work: w } = Q.SPOTS[c.m.at]; begin(c); await drake.walk(...C.inArena({ x: w.x, z: w.z + 3.2 }), .9, 1.6); if (stopped()) return; drake.face(w); x.shot?.({ x: w.x, z: w.z + .9, y: .9, alpha: w.x > 2 ? Math.PI - .12 : .12, beta: 1.2, radius: 9 }); if (coming[i + 1]) begin(coming[i + 1]);
      for (const id of [...c.m.folk]) { await act(o, c, id); if (stopped()) return; }
      await Promise.race([c.p, sleep(6000)]); if (stopped()) return;
      let r = c.r; if (!r || r.seen && !so(r.seen, 'after')) r = Q.plainMeet(c.m); o.met.push({ m: { at: c.m.at, folk: c.m.folk }, r }); note('meets', c.m.at, JSON.stringify(r));
      drake.patience = Math.min(6, drake.patience + (Q.DOES[r.does] || 0)); ui.caption(r.seen, 5200); await does(o, c.m, r.does); if (stopped()) return;
      if (r.voice) { voice(r.voice); await drake.wait(3400); if (stopped()) return; }
      if (r.who && r.line && byId(r.who) && !byId(r.who)._gone && so(r.line, 'after', o, c.m.at, r.who)) { say(r.who, r.line); under(r.who, r.line); kept(o, 'midnight', r.who, r.line, r.seen); await drake.wait(2600 + r.line.length * 18); }
    }
  }
  // what each of them does when he stands there
  async function act(o, c, id) {
    const e = part(id).end, g = byId(id); if (!g || g._gone || dist(posOf(g), place(e.at, id)) > 4) { c.m.folk = c.m.folk.filter(f => f !== id); note('not there', id); return; }
    W.faceToward?.(g, byId('dragon')); if (e.do === 'throw') { drake.patience--; things.sound.thump(.3); } const rig = { sing: 'cheer', dance: 'dance', 'make a noise': 'cheer', kneel: 'bow' }[e.do]; if (rig) W.playRig(g, rig, true);
    ui.caption(Q.deed(id, o).replace(/: ".*$/s, '') + '.', 3400); const line = e.say && so(e.say, 'after', o, e.at, id) ? e.say : ''; if (line) { say(id, line); kept(o, 'midnight', id, line); } await drake.wait(2600 + line.length * 22);
  }
  async function does(o, m, what) {
    const wet = m.works.find(w => w.level > .05), food = m.works.find(w => w.has?.food || w.has?.bread), gone = k => { for (const w of m.works) if (w.kind === 'build' || k && w.kind === 'pile') w.gone = what; things.own(o); };
    if (/drinks|eats/.test(what)) { await drake.eat(); if (wet && /drinks/.test(what)) { wet.level = 0; wet.drunk = true; } if (food && /eats/.test(what)) { delete food.has.food; delete food.has.bread; } things.own(o); }
    else if (/burns/.test(what)) { drake.breathe(); await sleep(1500); gone(true); } else if (/breaks|falls/.test(what)) { things.sound.thump(.9); gone(false); await drake.wait(1800); } else await drake.look(3600);
  }

  // ---------------------------------------------------------------- and what it came to
  async function cause(v) {
    const o = O(); if (!o) return ''; const met = o.met || []; if ((L().given || L().dead) && !o.works.length) { K().lastOwn = { name: o.plan.name, said: o.plan.said }; return ''; }   // (the old truth says it all)
    const q = Q.tellPrompt(o, world(), v, met); let t = Q.telling(await ask(q, 130, 7000, .6)); if (t.length < 25 || !so(t, 'after')) t = Q.telling(await ask(q, 130, 5000, .6)); note('own cause', t);
    if (t.length < 25 || !so(t, 'after')) t = Q.plainTell(o, L(), met); kept(o, 'reckoning', '', t); K().lastOwn = { name: o.plan.name, said: o.plan.said };
    return t + (L().given || L().dead ? ' ' + C.cause(L(), v, K()) : '');   // the egg's own truth is told by code, always
  }
  const rows = () => { const o = O(); return o && { name: o.plan.name, rows: [...Q.FOLK.filter(part).map(id => { const p = part(id), st = step(id); return [p.yes ? 'y' : 'bad', `${NAME[id].replace(/^Captain |^Mr\. /, '')}: ${!p.yes ? 'said no' : st ? Q.label(st) : p.end ? Q.label(p.end) : 'done'}`]; }),
    ...o.works.filter(w => w.kind !== 'pile').map(w => [w.done >= 1 ? 'y' : 'n', w.kind === 'ditch' ? `Ditch: ${w.done >= 1 ? 'dug' : Math.round(w.done * 100) + '%'}${w.level > .05 ? `, ${Math.round(w.level * 100)}% full` : ''}` : w.kind === 'build' ? `${cap(w.what)}: ${w.done >= 1 ? 'finished' : Math.round(w.done * 100) + '%'}` : 'Spilt on the ground: ' + Object.keys(w.poured).join(', ')])] }; };
  const knows = id => { const o = O(); if (!o) return ''; const p = part(id), st = step(id); return `Tonight's plan, which the porter gave at supper: "${o.plan.said}". ${p?.yes ? `You joined in. ${st ? `You are ${Q.label(st)} now.` : 'Your part is done.'}` : 'You said no to it.'} So far: ${Q.ledger(o, { L: L() }).filter(l => !/did not join|had not got/.test(l)).slice(0, 5).join('; ') || 'nothing has been done yet'}. Say nothing about it that is not so.`; };
  const back = () => { const o = O(); if (o) { C.PLANS.own.name = o.plan.name; C.PLANS.own.does = o.plan.does; setTimeout(() => things.own(O()), 1500); } };   // the page was opened again
  return { able, level, back, supper, target, post, work, freeze, meet, cause, rows, knows, get on() { return !!O(); }, Q };
}
