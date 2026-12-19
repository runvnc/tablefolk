// dragon.js -- "The Dragon Comes at Midnight" in the world: the clock, the people's evening, the things you can do,
// midnight, and going round again. The rules are dragon-core.js, the words dragon-talk.js, the screen dragon-ui.js,
// the models built in code (Auntie, the crate, the egg, fire) dragon-things.js, the dragon's own movement dragon-marigold.js.
//
// Going round is not a rebuild: the same world is put back (resetWorld: people, things, light, what they remember),
// in a fraction of a second behind the white. Only the notebook (K) is kept, in this browser (localStorage).
// The world's own living-world code is off ("live": false): everyone moves by the timetable here, at every level of AI.
// A model is only asked to answer free words, and to say a decided answer in its own way (speak, freeTalk).
//   window.tablefolkDragon   { L, K, skipTo(min), resetMs, log }  for tests
import * as C from './dragon-core.js';
import * as T from './dragon-talk.js';
import { createUI } from './dragon-ui.js';
import { createThings } from './dragon-things.js';
import { createMarigold } from './dragon-marigold.js';

const SAVE = 'tablefolkDragonMidnight';
const P = C.PLACES, FOLK = ['pike', 'hodge', 'rusk', 'farthing', 'midge'];

export default function (api) {
  const W = window, B = api.BABYLON, V = (x, z) => new B.Vector3(x, 0, z);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const byId = id => api.state.characters.find(c => c.id === id) || null;
  const posOf = g => g.logicalPos || g.root.position, me = () => api.state.playerAvatar;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const playerPos = () => { const g = me(); return g ? posOf(g) : { x: 0, z: 14 }; };
  const inGoose = p => p.x > 9 && p.x < 18 && p.z > -7 && p.z < 7, taproom = p => inGoose(p) && p.z > -3;
  let K = C.newKeep(), L = C.newLoop(1, K), run = 0, warp = 1, warpTo = 0, ended = false, resetMs = [], baseline = null, countOf = {}, lastNear = null, talkAt = {}, started = false, rest = null;
  const log = [], note = (...a) => { log.push([Math.round(performance.now()), C.fmt(L.min), ...a]); if (log.length > 400) log.shift(); };
  const ui = createUI(api, { wait: () => toggleWait(), book: () => ui.notebook(K, L, T.FACTS, C), again: () => { try { localStorage.removeItem(SAVE); localStorage.removeItem(NOW); } catch {} location.reload(); } });
  const things = createThings(api), drake = createMarigold(api, { things, sound: things.sound });
  const fresh = new URLSearchParams(location.search).has('fresh') && performance.getEntriesByType('navigation')[0]?.type !== 'reload';   // forgotten once, not again at a reload
  // the evening itself, every few seconds: a reload (or a graphics crash) goes on from here
  const NOW = SAVE + 'Now', keepEvening = () => { try { const p = playerPos(); localStorage.setItem(NOW, JSON.stringify({ L, p: { x: p.x, z: p.z } })); } catch {} };
  const save = () => { try { localStorage.setItem(SAVE, JSON.stringify(K)); } catch {} };
  const load = () => { if (fresh) return; try { const k = JSON.parse(localStorage.getItem(SAVE) || 'null'); if (k?.v === 1) K = { ...C.newKeep(), ...k }; } catch {} };

  // ---------------------------------------------------------------- learning: the notebook fills itself in
  function learn(f) { if (K.facts[f] || !T.FACTS[f]) return false; K.facts[f] = L.n; L.learned.push(f); ui.learned(T.FACTS[f]); note('learn', f); save(); return true; }

  // ---------------------------------------------------------------- walking: everyone goes where code sends them
  const fails = {}, held = {};
  function go(g, to, near = .8) {
    if (!g || g.turnMove || g._gone) return false;
    const p = posOf(g); if (dist(p, to) <= near) { fails[g.id] = 0; return true; }
    let x = Math.round(to.x), z = Math.round(to.z);
    if (W.occupantAt(x, z, g)) { const c = api.freeCell(x, z, 2); if (c) { x = c.x; z = c.z; } if (dist(p, { x, z }) < .6) return true; }
    const route = W.findRoute(V(p.x, p.z), V(x, z));
    if (!route?.length) { if ((fails[g.id] = (fails[g.id] || 0) + 1) > 8) { fails[g.id] = 0; note('stuck', g.id, x, z); put(g, api.freeCell(x, z, 3) || { x, z }); } return false; }
    W.startTurnPath(g, route, { force: true }); if (!g.turnMove) return false;
    g.turnMove.engagedOk = true; g.anim = 'walk'; W.playRig(g, 'walk', true); g._faceAt = null;
    const tm = g.turnMove; setTimeout(() => { if (g.anim === 'walk' && (!g.turnMove || g.turnMove === tm)) { g.anim = 'idle'; W.playRig(g, 'idle', true); } }, tm.dur * 1000 + 90);
    return false;
  }
  function put(g, p, face) { if (!g) return; delete g.turnMove; W.setCharacterLogicalPosition(g, V(p.x, p.z)); if (face) { g.dir = new B.Vector3(face[0], 0, face[1]); g.root.rotation.y = W.yawForDir(g.dir); g._faceAt = null; g._walkYaw = null; } if (g.anim !== 'idle') { g.anim = 'idle'; W.playRig(g, 'idle', true); } }
  const stop = g => { if (g?.turnMove) { const p = g.root.position; delete g.turnMove; W.setCharacterLogicalPosition(g, V(p.x, p.z)); g.anim = 'idle'; W.playRig(g, 'idle', true); } };

  // ---------------------------------------------------------------- the timetable, and the jobs that beat it
  const patrol = [P.gatePost, { x: 2, z: 2 }, { x: -3, z: -8 }, { x: 5, z: -10 }, { x: 4, z: 5 }];
  const auntie = () => things.auntie.at(L.haul);
  function target(id) {
    const m = L.min, j = L.jobs[id] || {}, a = auntie(), late = m >= 23 * 60 + 20;
    if (L.phase === 'midnight') return midnightTarget(id);
    if (j.haul && L.haul < 1) return { x: a.x + { pike: -1.6, hodge: -1.6, rusk: -2.6 }[id], z: a.z + { pike: -1, hodge: 1, rusk: 0 }[id], near: .9, doing: 'hauling Auntie' };
    if (id === 'hodge' && j.bolt && L.bolts.straight + L.bolts.bent < 2) return { ...P.smithy, doing: 'at the forge' };
    if (id === 'midge' && j.hands && L.bolts.straight + L.bolts.bent < 2) return { x: P.smithy.x - 1, z: P.smithy.z + 1, doing: 'holding the iron' };
    if (late && id === 'pike' && j.aim && L.haul >= 1) return { x: a.x, z: a.z - 1.6, doing: 'at Auntie' };
    if (late && j.wind && L.haul >= 1) return { x: a.x + (id === 'rusk' ? 1.6 : -1.6), z: a.z - 1, doing: 'winding Auntie' };
    if (id === 'midge' && (j.count || j.hands) && m >= 23 * 60) return j.count ? { ...P.watchHouse, doing: 'counting heads' } : { x: P.smithy.x - 1, z: P.smithy.z + 1, doing: 'with Hodge' };
    if (id === 'pike') return m < 18 * 60 + 40 ? P.gatePost : (m > 19 * 60 && m < 19 * 60 + 15) || (m > 21 * 60 && m < 21 * 60 + 15) ? P.watchHouse : patrol[Math.floor(m / 22) % patrol.length];
    if (id === 'hodge') return (m > 21 * 60 && m < 21 * 60 + 25) ? P.smithy : P.smithyBack;
    if (id === 'rusk') return (m > 21 * 60 + 22 && m < 21 * 60 + 40) ? P.backDoor : (m > 18 * 60 + 45 && m < 19 * 60) ? { x: 13, z: 3 } : P.gooseBar;
    if (id === 'midge') return K.awake.midge && m < 18 * 60 + 12 ? P.milestone : m < 18 * 60 + 25 ? (L.crate === 'farthing' ? { ...posOf(byId('farthing')), near: 2.5 } : { x: 11, z: 5 }) : m < 19 * 60 + 25 ? P.bellTower : m < 21 * 60 ? { x: 13, z: 3 } : m < 22 * 60 ? { x: -3, z: -6 } : { x: 11, z: 5 };
    if (id === 'farthing') {
      if (L.crate === 'player') return m < 18 * 60 + 35 || L.crateKept ? (L.crateKept && m > 18 * 60 + 20 ? P.table : P.farthingWaits) : { ...playerPos(), near: 2 };
      if (L.crate === 'farthing') return { ...C.HIDES[C.hideFor(L.n)], near: 1.1 };
      if (L.n === 3 && m > 20 * 60) return m < 23 * 60 + 45 ? { x: 1, z: 15, away: true } : { x: 1, z: 8 };
      return P.table;
    }
    if (id === 'bishop') return m < 18 * 60 + 40 ? { x: 12, z: 9 } : m < 19 * 60 + 5 ? { x: 11, z: 4 } : { x: 17, z: 9 };
    return null;
  }
  function midnightTarget(id) {
    const j = L.jobs[id] || {}, a = auntie();
    if (id === 'pike') return j.aim && L.haul >= 1 && !L.pikeLeft ? { x: a.x, z: a.z - 1.6 } : L.pikeLeft ? [{ x: 8, z: -8 }, P.bellTower, { x: 8, z: 8 }][Math.floor(performance.now() / 9000) % 3] : { x: 4, z: -4 };
    if (j.wind && L.haul >= 1) return { x: a.x + (id === 'rusk' ? 1.6 : -1.6), z: a.z - 1 };
    if (id === 'midge') return j.count ? P.watchHouse : j.hands ? { x: -13, z: 5 } : { x: 3, z: -3 };
    if (id === 'rusk') return K.awake.rusk || L.key.rusk ? { x: 15, z: 1 } : P.backRoom;
    if (id === 'hodge') return P.smithyBack; if (id === 'farthing') return { x: -14, z: -5 }; return { x: 17, z: 9 };
  }
  function people() {
    for (const id of [...FOLK, 'bishop']) {
      const g = byId(id); if (!g || held[id] || performance.now() < (talkAt[id] || 0) || W.tablefolkMenu?.active?.agentId === id || ui.talkingTo === id) continue;
      const t = target(id); if (!t) continue;
      if (go(g, t, t.near || .9) && t.away && !g._gone) { g._gone = true; g.root.setEnabled(false); }
      if (g._gone && !t.away) { g._gone = false; g.root.setEnabled(true); }
    }
  }

  // ---------------------------------------------------------------- the clock
  const busy = () => !!W.tablefolkMenu?.active || ui.reading || (document.activeElement?.id === 'chatInput' && !!document.activeElement.value);
  let last = performance.now(), slateN = 0;
  function tick() {
    const t = performance.now(), dt = Math.min(1, (t - last) / 1000); last = t;
    if (!started || ended) return;
    if (W.tablefolkLive?.userPaused) return;
    const talking = busy(); if (talking && warp > 1) toggleWait(false);
    const rate = C.PER_SECOND * (talking ? C.TALK_RATE : 1) * warp, dm = dt * rate;
    if (L.phase === 'evening') {
      L.min += dm; work(dm, dt);
      for (const e of C.EVENTS) if (!L.done[e.id] && L.min >= e.at) happens(e);
      if (warp > 1 && L.min >= warpTo) toggleWait(false);
      if (L.min >= C.ARRIVES) { L.min = C.ARRIVES; toggleWait(false); midnight(run).catch(err => { console.error('[dragon]', err); }); }
    } else if (L.phase === 'midnight') L.min = Math.min(C.MIDNIGHT - 1, L.min + dt * .12);
    if (L.egg.where !== 'given') L.egg.warm = Math.max(0, Math.min(1, L.egg.warm + C.warmRate(L.egg.where) * dm));
    sky(); people(); crateWork(dt); nearby(); things.update(L, { player: me(), farthing: byId('farthing') });
    ui.clock(L, K, C, warp, talking); if ((slateN = (slateN + 1) % 5) === 0) ui.slate(L, C); if (slateN === 1 && L.phase === 'evening') keepEvening();
  }
  let skyAt = 0; const sky = () => { if (performance.now() - skyAt > 700 && L.phase !== 'morning') { skyAt = performance.now(); W.tablefolkSky?.setTimeOfDay(L.min / 60); } };
  function toggleWait(on) {
    if (on === false || warp > 1) { warp = 1; W.tablefolkModes?.setSpeed?.(1); return; }
    if (L.phase !== 'evening' || busy()) return;
    const next = [...C.EVENTS.map(e => e.at - 4), 20 * 60, 22 * 60, 23 * 60, 23 * 60 + 44].filter(t => t > L.min + 3)[0]; if (!next) return;
    warp = 8; warpTo = next; W.tablefolkModes?.setSpeed?.(4);
  }

  // ---------------------------------------------------------------- work: hauling, the bolt
  const at = (id, p, r) => { const g = byId(id); return !!g && !g._gone && dist(posOf(g), p) <= r; };
  function work(dm) {
    const a = auntie(), you = dist(playerPos(), a) < 3.4;
    if (L.haul < 1) {
      const hands = ['pike', 'hodge', 'rusk'].filter(id => L.jobs[id].haul && at(id, a, 3.6)), n = hands.length + (you && hands.length ? 1 : 0);
      L.haulers = n;
      if (hands.length && L.sheets && !L.saidSheets && you) { L.saidSheets = true; say(hands[0], 'The washing. Somebody take the washing off her first.'); }
      if (!L.sheets && n && C.haulRate(n)) { L.haul = Math.min(1, L.haul + C.haulRate(n) * dm); things.creak(); if (L.haul >= 1) { const g = hands[0]; say(g, { pike: 'There. Right there. She can see the whole road from there.', hodge: 'There. Nobody move her. Nobody move *me*.', rusk: 'We did it! We moved a war!' }[g]); ui.toast('Auntie is on the green.'); for (const id of ['pike', 'hodge', 'rusk']) L.jobs[id].haul = false; } }
      else if (n === 1 && you && !L.saidOne) { L.saidOne = true; say(hands[0], "Two can drag her. Three can drag her *well*. One can't."); }
    }
    const made = L.bolts.straight + L.bolts.bent;
    if (L.jobs.hodge.bolt && made < 2 && at('hodge', P.smithy, 1.6)) {
      const helped = L.key.hodge && (dist(playerPos(), P.smithy) < 3 || at('midge', P.smithy, 2.6)); L.boltHelped = helped;
      if (L.key.hodge && !helped) { if (!L.saidHold && performance.now() - (L.boltAt || 0) > 9000) { L.saidHold = true; say('hodge', 'I need somebody to hold the iron.'); } }
      else { L.boltAt = performance.now(); L.boltWork += C.boltRate(helped) * dm; things.forge(true); things.hammer();
        if (L.boltWork >= 1) { L.boltWork = 0; L.bolts[helped ? 'straight' : 'bent']++; things.bolts(L.bolts); if (helped) learn('straight');
          say('hodge', helped ? (L.bolts.straight > 1 ? 'Two. Two straight ones. Don\'t say anything.' : "It's straight. Look at it. Don't look at it. It's *straight*.") : 'It goes round corners, that one. I said it might.'); } }
    } else if (!(L.min > 21 * 60 && L.min < 21 * 60 + 10)) things.forge(false);
  }
  function crateWork(dt) {
    const f = byId('farthing');
    if (L.crate === 'farthing' && f && !f.turnMove && dist(posOf(f), C.HIDES[C.hideFor(L.n)]) < 1.7) { L.crate = 'hidden'; things.hideAt(C.hideFor(L.n)); note('hidden', C.hideFor(L.n)); }
    // where you stop with the crate on your back, he will stop
    if (L.crate === 'player' && L.phase === 'evening') { const p = playerPos(), s = L._stop ||= { x: p.x, z: p.z, t: 0 }; if (dist(p, s) < .6) { s.t += dt; if (s.t > 3 && !s.kept && p.z < 11) { s.kept = true; L.stops.push({ x: p.x, z: p.z }); } } else L._stop = { x: p.x, z: p.z, t: 0 }; }
  }

  // ---------------------------------------------------------------- what happens every evening
  function happens(e) {
    L.done[e.id] = true; note('event', e.id);
    const d = dist(playerPos(), e.loc), saw = d < 11 || e.loud || (e.id !== 'rope' && inGoose(e.loc) && inGoose(playerPos()));
    if (saw) { if (!K.preds[e.id]) { K.preds[e.id] = true; ui.learned(`${C.fmt(e.at)}. ${e.note}`); L.learned.push('pred_' + e.id); save(); } }
    if (e.id === 'tray') { things.mugs(posOf(byId('rusk') || me())); if (saw) { say('rusk', 'Four! And the fifth one *bounced*.');
      if (L.n >= 4 && at('farthing', P.gooseIn, 5)) { learn('farthingOdd'); ui.caption('Mr. Farthing puts out a hand and catches the fifth mug, without looking up from his soup.', 5000); } } }
    if (e.id === 'cow' && saw) { things.sound.moo(); ui.caption('A cow walks in at the front door.', 3500); say('rusk', 'Bishop! Not in the *front!*'); }
    if (e.id === 'rope') { things.sound.bell(.8, true); ui.caption('The bell rings once, and breaks off.', 3500); if (d < 11) say('midge', "It was like that. It was like that when I *got* here."); }
    if (e.id === 'forge' && !(L.jobs.hodge.bolt && L.key.hodge)) { things.forge(false); if (saw) { ui.caption("Hodge's forge goes out. There is swearing. He sits down and looks at his hands.", 4500); learn('hands'); } }
    if (e.id === 'plate' && saw) { ui.caption('Rusk puts a plate by the back door, and looks to see if anybody saw.', 4500); learn('supper'); say('rusk', "For the cat."); }
    const who = C.cameTrue(L, e.id);
    who.forEach((id, i) => setTimeout(() => { if (L.phase !== 'evening') return; const b = L.belief[id], line = T.TRUE_LINES[id][Math.min(b - 1, T.TRUE_LINES[id].length - 1)] || '...'; const g = byId(id); if (g && dist(posOf(g), playerPos()) < 13) say(id, line); else (L.pendingLine ||= {})[id] = line; ui.belief(T.NAMES[id], b); }, 1800 + i * 1800));
  }

  // ---------------------------------------------------------------- speech
  const brain = () => { try { return !!W.tablefolk?.brainReady?.() && W.tablefolkBrainInfo?.()?.engine !== 'none' && !new URLSearchParams(location.search).has('art') && !!W.tablefolkLLM; } catch { return false; } };
  const clean = t => String(t).replace(/\*/g, '');
  const aloud = t => clean(t).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();   // "(He looks round.)" is shown, not spoken
  function say(id, line) { const g = typeof id === 'string' ? byId(id) : id; if (!g || !line || g._gone) return; g._said = []; const sp = aloud(line); try { if (sp) api.say(g, sp, true); else W.showSpeechBubble?.(g, clean(line)); } catch (e) { console.warn('[dragon] say', e); } note('say', g.id, line); }
  async function model(sys, user, max = 60) {
    try { const call = W.tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], max_tokens: max, temperature: .8, agentId: 'dragon', thinking: false, priority: 3 });
      const out = await Promise.race([call, sleep(14000).then(() => null)]); let t = String(out?.choices?.[0]?.message?.content || '').replace(/\*[^*]*\*/g, ' ').split('\n').map(s => s.trim()).filter(Boolean)[0] || '';
      t = t.replace(/[,.]?["”]\s*(I|he|she|they) (reply|say|mutter|answer|whisper|replies|says|mutters|answers)\w*[^"“]*["“]?/gi, '. ').replace(/^(\w+\s*:|say\(|")+/i, '').replace(/["')]+\s*$/, '').replace(/^["“]|["”]$/g, '').trim(); note('model', t.slice(0, 120)); return t.length > 2 ? t.slice(0, 220) : null;
    } catch (e) { console.warn('[dragon] model', e); return null; }
  }
  // who they are, and only what they know now (a secret the model has not been given cannot slip out)
  function who(id) {
    const b = L.belief[id], know = [];
    if (b === 0) know.push('You do not believe in any dragon. Nothing ever happens here.'); if (b === 1) know.push('This porter said something would happen and it did. You are a little uneasy.'); if (b >= 2) know.push('You believe the porter: a dragon will come at midnight and burn the village unless you all stop it.');
    if (id === 'hodge' && L.key.hodge) know.push('Your hands shake, and the porter knows it and is being kind about it.');
    if (id === 'farthing') know.push(K.facts.farthing ? 'You remember every evening, and so does the porter. You stole an egg and you are ashamed.' : 'You are hiding something about the crate and you will not say what.');
    if (id === 'midge') know.push('You hide under tables and see where people put things.');
    const jobs = Object.keys(L.jobs[id] || {}).filter(j => L.jobs[id][j]).map(j => ({ haul: 'haul the siege engine', aim: 'aim the siege engine at midnight', wind: 'wind the siege engine', bolt: 'forge a bolt', count: 'count heads in the watch house', hands: 'hold the iron for Hodge' }[j])); if (jobs.length) know.push('You have promised to ' + jobs.join(' and ') + '.');
    return `${api.getBrainConfig(id)?.personality || ''} It is ${C.fmt(L.min)} on a Thursday evening in the village of Cold Supper. ${know.join(' ')} Answer the porter in one or two short, dry, funny sentences. Speak as yourself, plain words only. Never promise to do anything new, and never invent facts about the dragon.`;
  }
  async function freeTalk(id, text) {
    const g = byId(id); let line = null;
    if (brain()) line = await model(who(id), `The porter says to you: "${String(text).slice(0, 240)}"`);
    if (!line) { const s = T.SHRUG[id] || ['...']; line = s[count('shrug_' + id) % s.length]; }
    say(g, line); return line;
  }

  // ---------------------------------------------------------------- talking: menus over the rules
  const count = k => { countOf[k] = (countOf[k] || 0) + 1; return countOf[k] - 1; };
  const G = {
    get L() { return L; }, get K() { return K; }, player: { get egg() { return L.egg.where === 'player'; }, get crate() { return L.crate === 'player'; } },
    aloneWith: id => FOLK.every(o => o === id || !byId(o) || byId(o)._gone || dist(posOf(byId(o)), posOf(byId(id))) > 4.5),
    learn, count, reveal: () => things.reveal(true), assign(id, job) { L.jobs[id][job] = true; (K.plan[id] ||= {})[job] = true; note('job', id, job); ui.slate(L, C); save(); }, unassign(id, job) { L.jobs[id][job] = false; if (K.plan[id]) delete K.plan[id][job]; ui.slate(L, C); },
    giveCrate() { L.crate = 'farthing'; note('crate given'); },
    touch(id) { (L.touched ||= {})[id] = true; K.awake[id] = true; learn('egg'); learn('touch'); if (id === 'rusk') L.key.rusk = true; save(); things.sound.heart(); ui.toast(`${T.NAMES[id]} will remember tonight.`);
      return { pike: '(She takes her glove off. She puts her hand flat on it and goes very still.) ...It\'s got a pulse. Why has it got a *pulse?*', hodge: '(His hand stops shaking.) Huh. (He takes it away, and it starts again. He puts it back.)', rusk: 'It\'s lovely! It\'s like bread! Why am I crying?', midge: 'It\'s scared. It\'s not scared of *me*.' }[id]; },
  };
  const strip = s => s.replace(/\s*\(Worked before\.\)$/, '');
  let current = null;
  // "As yesterday": whoever is convinced takes back the jobs they had, in one line
  function withPlan(id, list) {
    const plan = Object.keys(K.plan[id] || {}).filter(j => !L.jobs[id]?.[j] && !(j === 'haul' && L.haul >= 1)), b = L.belief[id] ?? 3;
    if (plan.length && b >= 2 && L.n > 1 && !L.asYesterday?.[id] && (id !== 'hodge' || L.key.hodge || !plan.includes('bolt'))) list.unshift({ id: 'yesterday', label: 'The same as last night, please.  (' + plan.map(j => ({ haul: 'haul Auntie', aim: 'aim her', wind: 'wind her', bolt: 'make bolts', count: 'count heads', hands: 'hold the iron' }[j])).join(', ') + ')', keywords: ['same as', 'as yesterday', 'last night'], run: () => {
      (L.asYesterday ||= {})[id] = true; const yes = plan.filter(j => C.ask(L, id, j, { keep: K }).yes); yes.forEach(j => G.assign(id, j)); return yes.length ? { pike: 'Last night. Right. (She decides not to ask.) Yes.', hodge: 'Was it any good? ...Fine.', rusk: 'If I did it before, I can do it again! Did I do it before?', midge: 'Same job. Good. I had a system.' }[id] : 'Not yet, I won\'t.'; } });
    return list;
  }
  function talkTo(id, text) {
    const g = byId(id); if (!g || ended) return; if (warp > 1) toggleWait(false);
    stop(g); W.selectCharacter?.(g); W.faceToward?.(g, me()); W.faceToward?.(me(), g, 3000); ui.hush();
    const pend = L.pendingLine?.[id]; if (pend) delete L.pendingLine[id];
    const greet = text || pend || T.opening(id, G); if (!text) say(g, greet);
    const list = withPlan(id, T.items(id, G)).slice(0, 9); current = { id, list };
    ui.talkingTo = id; talkAt[id] = performance.now() + 5000;
    W.tablefolkMenu.open({ id: 'dm_' + id, title: T.NAMES[id], text: clean(greet), other: true, items: [...list.map(i => ({ id: i.id, label: i.label, keywords: i.keywords, say: strip(i.label), set: { dm_pick: i.id } })), { id: 'bye', label: 'Leave' }] }, { agentId: id }).then(r => { if (!r || r.item?.id === 'bye') { ui.talkingTo = null; talkAt[id] = performance.now() + 900; } }).catch(() => { ui.talkingTo = null; });
  }
  function choose(id, iid, { typed = false } = {}) {
    const it = (current?.id === id ? current.list : withPlan(id, T.items(id, G))).find(i => i.id === iid); if (!it) return false;
    const was = L, line = it.run(); note('pick', id, iid); ui.slate(L, C); talkAt[id] = performance.now() + 6000;
    (async () => {
      const out = line;   // the written answer, at once (Gemma 4 E2B saying it its own way took 5 to 10 s and was worse: 2026-12-19)
      await sleep(typed ? 100 : 650); if (L !== was) return; say(id, out); if (L.phase === 'evening' && dist(posOf(byId(id)), playerPos()) < 4) { await sleep(150); if (!W.tablefolkMenu.active && L === was) talkTo(id, out); } else ui.talkingTo = null;
    })();
    return true;
  }
  // A typed choice counts as said when a word of it was said. One found only by its meaning may be wrong (the small
  // model gave the crate away for "what are you hiding?"): it may open a subject, not commit you to anything
  const OPEN = /^(yesterday|crate|what|why|cold|tomorrow|where|hodge|cry|wants|grace|slate|again|truth|warn|pred_.*)$/, norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ');
  const said = (it, text) => { const t = ' ' + norm(text) + ' ', w = [...new Set(norm(it.label).split(' ').filter(x => x.length > 3))]; return (it.keywords || []).some(k => new RegExp('\\b' + norm(k).trim().replace(/ +/g, '\\s+')).test(t)) || (w.length > 0 && w.filter(x => t.includes(' ' + x)).length / w.length >= .6); };
  const loose = (it, text) => !!it && !said(it, text) && (!OPEN.test(it.id) || (/^(pred_|warn|truth)/.test(it.id) && /\?\s*$/.test(text)));
  api.on('tablefolk-menu', e => {
    const d = e.detail; if (!d?.agentId || !String(d.menu?.id || '').startsWith('dm_')) return;
    if (d.text) setTimeout(() => document.getElementById('chatInput')?.blur(), 30);   // the keys are for walking again
    if (d.menu.id === 'dm_marigold') return;
    const typed = !!d.text && !/^(click|key)$/.test(d.how) && !/^\d+$/.test(d.text);
    if (d.item && typed && loose(d.item, d.text)) { talkAt[d.agentId] = performance.now() + 15000; freeTalk(d.agentId, d.text).then(() => { ui.talkingTo = null; }); return; }
    if (d.item && d.item.id !== 'bye') choose(d.agentId, d.item.id, { typed });
  });
  api.on('tablefolk-player-chat', e => {
    const d = e.detail; if (!d || d.claimed || !started) return; d.claimed = true; setTimeout(() => document.getElementById('chatInput')?.blur(), 30);   // back to walking
    const id = d.agentId, g = byId(id), text = String(d.text || '');
    if (id === 'marigold' || L.phase === 'midnight') { drake.hear(text); return; }
    if (L.phase !== 'evening' || !g || g._gone) return;
    if (dist(posOf(g), playerPos()) > 9) { ui.toast(`${T.NAMES[id]} is too far away to hear you.`); return; }
    talkAt[id] = performance.now() + 12000; stop(g);
    (async () => {
      const list = withPlan(id, T.items(id, G)); current = { id, list };
      const m = await W.tablefolkMenu.match({ id: 'dm_' + id, title: '', items: list.map(i => ({ id: i.id, label: i.label, keywords: i.keywords })) }, text).catch(() => null);
      if (m?.item && list.some(i => i.id === m.item.id) && !loose(m.item, text)) { choose(id, m.item.id, { typed: true }); return; }
      await freeTalk(id, text); ui.talkingTo = null;
    })();
  });

  // ---------------------------------------------------------------- things you can do: E
  function actions() {
    const p = playerPos(), out = [], add = (label, at2, r, runIt, bias = 0) => { const d = dist(p, at2); if (d <= r) out.push({ label, d: d - bias, run: runIt }); };
    if (L.phase !== 'evening' && L.phase !== 'midnight') return out;
    const a = auntie(), carry = L.egg.where === 'player';
    if (L.sheets) add('Take the washing off Auntie', a, 2.6, () => { L.sheets = false; ui.toast('A siege engine. It says AUNTIE on the side.'); learn('slate'); ui.slate(L, C); });
    if (L.phase === 'midnight' && L.haul >= 1 && L.bolts.straight + L.bolts.bent && !at('pike', a, 3)) add('Aim Auntie yourself', a, 2.4, () => { L.aimedByYou = true; const s = L.bolts.straight ? 'straight' : 'bent'; L.bolts[s]--; things.bolts(L.bolts); things.shoot(a, { x: 0, z: -12 }, false); ui.caption('The bolt goes backwards. The statue loses its head.', 4000); });
    if (!L.tongs) add("Take Hodge's tongs", P.tongs, 2.6, () => { L.tongs = true; api.sound('pickup'); ui.toast('Smithy tongs. They would open most things.'); }, .2);
    if (L.crate === 'player') { if (L.tongs) add('Prise open the crate', p, 9, () => openCrate(p), -1.2); }
    if (L.crate === 'hidden') { const h = C.HIDES[C.hideFor(L.n)]; add(L.tongs ? 'Prise open the crate' : 'Look at the crate', h, 1.9, () => { if (L.tongs) openCrate(h); else { learn('crateOdd'); L.whereKnown = true; ui.caption('CHEESE, it says. It is nailed shut. The straw sticking out is scorched, and the floor underneath it is warm. You would need tongs.', 6000); } }, .6); }
    if (L.egg.where === 'open') add(L.eggTouched ? `Pick up the egg (${C.warmth(L.egg.warm)})` : 'Put your hand on it', L.eggAt, 1.9, () => {
      if (!L.eggTouched) { L.eggTouched = true; learn('egg'); things.sound.heart(); ui.caption('It is the size of a good cheese. It is ' + C.warmth(L.egg.warm) + '. Something inside it turns over and leans against your hand. You know that weight: you carried it here.', 8000); return; }
      L.egg.where = 'player'; ui.toast('You are carrying the egg. Whoever puts a bare hand on it will remember.'); }, .8);
    if (carry) add('Lay the egg by the fire', P.hearth, 2.6, () => { L.egg.where = 'hearth'; ui.caption('You bank the embers round it. After a while it stops shivering. You had not noticed it was shivering.', 5500); if (at('rusk', P.hearth, 5)) setTimeout(() => say('rusk', "Is that for breakfast? ...No. No, I can see that it isn't."), 1800); }, 1);
    if (L.egg.where === 'hearth') add(`Take the egg (${C.warmth(L.egg.warm)})`, P.hearth, 2.4, () => { L.egg.where = 'player'; things.sound.heart(); }, -.2);
    if (L.plate === 1 && !inGoose(p) && p.x < 7 && p.x > -8 && p.z < 14) add('Set out the cold supper here', p, 9, () => { L.plate = 2; L.supper = { x: p.x, z: p.z }; ui.toast('A goose on a plate, in the middle of a village, at night. Everyone thinks you are mad.'); }, -1.6);
    add(K.pages >= T.BOOK.length ? 'Read the book again' : 'Read the old book', P.shelf, 1.8, readBook, -.1);
    if (L.phase === 'evening') for (const id of FOLK) { const g = byId(id); if (g && !g._gone) add('Talk to ' + T.NAMES[id], posOf(g), 2.5, () => talkTo(id), .5); }
    return out.sort((x, y) => x.d - y.d);
  }
  function openCrate(p) {
    L.crate = 'open'; L.egg.where = 'open'; L.eggAt = { x: p.x, z: p.z }; things.open(L.eggAt); api.sound('chestOpen'); learn('crateOdd');
    ui.caption('Straw, scorched at the edges. And in the straw, an egg.', 5000); const f = byId('farthing'); if (f && !f._gone && dist(posOf(f), p) < 9) setTimeout(() => say('farthing', K.facts.farthing ? 'Well. There it is. I had hoped you would be a worse person than me.' : 'Oh, don\'t. Oh, you have.'), 2200);
  }
  function readBook() {
    if (K.pages >= T.BOOK.length) { ui.pages(T.BOOK, 'The Worm of Cold Supper'); return; }
    if (!L.pagesLeft) { ui.toast('The lamp is bad and the writing is worse. More tomorrow.'); return; }
    const from = K.pages, list = T.BOOK.slice(from, from + L.pagesLeft); K.pages = Math.min(T.BOOK.length, from + L.pagesLeft); L.pagesLeft = 0; save();
    ui.pages(list, 'The Worm of Cold Supper', K.pages < T.BOOK.length ? 'The lamp gutters. The rest will have to wait for another evening.' : '').then(() => { for (const [, , f] of list) for (const x of f) learn(x); });
  }
  function nearby() { const a = busy() || ui.covered ? null : actions()[0]; lastNear = a || null; ui.prompt(a?.label || ''); }
  const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  const onKey = e => {
    if (!started || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase();
    if (ui.covered) { if (/^(enter|e| |escape)$/.test(k)) { e.preventDefault(); e.stopImmediatePropagation(); ui.next(); } return; }
    // a letter while somebody waits for an answer begins a sentence: it goes to the chat box, not to the game's shortcuts
    if (!typing() && W.tablefolkMenu?.active && /^[a-z]$/.test(k)) { e.stopImmediatePropagation(); if (e.repeat) e.preventDefault(); else document.getElementById('chatInput')?.focus(); return; }   // (a walking key still held down is not a sentence)
    if (typing() || W.tablefolkMenu?.active) return;
    if (k === 'p') { e.stopImmediatePropagation(); return; }   // "living on their own" is not for this game: the timetable moves everyone
    if (k === 'e') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) act(); }
    else if (k === 't') { e.stopImmediatePropagation(); if (!e.repeat) toggleWait(); }
    else if (k === 'j') { e.stopImmediatePropagation(); if (!e.repeat) ui.notebook(K, L, T.FACTS, C); }
  };
  W.addEventListener('keydown', onKey, true);
  function act() { const a = actions()[0]; if (a) { if (warp > 1) toggleWait(false); a.run(); nearby(); } else ui.toast('Nothing to do here. Walk up to a person or a thing and press E. (T lets time pass.)'); }
  ui.onPrompt = act;

  // ---------------------------------------------------------------- midnight
  // The camera at midnight: behind you, looking at him. Dragging it yourself wins for six seconds.
  let turnedAt = -1e9; const onDrag = e => { if (e.buttons & 1) turnedAt = performance.now(); };
  W.addEventListener('pointermove', onDrag, true);
  const watch = api.scene.onBeforeRenderObservable.add(() => {
    const st = api.state, cam = st.camera, d = drake.pos; if (!cam || st.firstPerson || st.cameraMode !== 'follow') return;
    if (L.phase === 'morning' && started) {   // the ending: him going home, then the green with everyone on it
      const f = d.x > -17 ? { x: d.x, z: Math.min(12, d.z) } : { x: 0, z: 2.5 }, p = playerPos(), k = Math.min(.05, api.scene.getEngine().getDeltaTime() / 1000) * 1.2; st._dmCam = true; st.followOffset ||= new B.Vector3(0, 0, 0);
      st.followOffset.x += (f.x - p.x - st.followOffset.x) * k; st.followOffset.z += (f.z - p.z - st.followOffset.z) * k; st.followOffset.y += (1 - st.followOffset.y) * k; const a = -Math.PI / 2 + .5; cam.alpha += Math.atan2(Math.sin(a - cam.alpha), Math.cos(a - cam.alpha)) * k; cam.beta += (1.12 - cam.beta) * k; cam.radius += (15 - cam.radius) * k; return;
    }
    const on = started && !ended && L.phase === 'midnight' && d.x > -17 || L.phase === 'midnight' && L.dead; if (!on) { if (st.followOffset && st._dmCam) { st.followOffset = null; st._dmCam = false; } return; }
    const dt = Math.min(.05, api.scene.getEngine().getDeltaTime() / 1000), p = playerPos(), dx = d.x - p.x, dz = d.z - p.z, l = Math.hypot(dx, dz) || 1, k = 1 - Math.exp(-dt * 1.3), near = Math.min(5, l * .42); st._dmCam = true;
    st.followOffset ||= new B.Vector3(0, 0, 0); st.followOffset.x += (dx / l * near - st.followOffset.x) * k; st.followOffset.z += (dz / l * near - st.followOffset.z) * k; st.followOffset.y += (1 - st.followOffset.y) * k;
    if (performance.now() - turnedAt < 6000) return;
    const a = Math.atan2(-dz, -dx) + .32, da = Math.atan2(Math.sin(a - cam.alpha), Math.cos(a - cam.alpha)); cam.alpha += da * k; cam.beta += (1.12 - cam.beta) * k; cam.radius += (Math.min(19, 12 + l * .3) - cam.radius) * k;
  });
  const live = t => t === run && !ended;
  async function midnight(t) {
    L.phase = 'midnight'; note('midnight'); W.tablefolkMenu?.close?.(); ui.talkingTo = null; ui.hush();
    things.sound.chime(); ui.caption('The mugs begin to chime against each other. They stop. They chime. Something is walking.', 5000);
    await sleep(2600); if (!live(t)) return; things.sound.bell(.7); if (L.haul >= 1 && L.jobs.pike.aim) say('pike', L.pikeKnows ? 'Gate. Nobody looses until I say. Wind her.' : "He's at the gate. Wind her. ...Where's Midge?");
    const guns = setInterval(() => { if (!live(t) || L.given || L.dead) return clearInterval(guns); auntieTurn().catch(() => {}); }, 400);
    try { await searchVillage(t); } finally { clearInterval(guns); }
    if (live(t)) await finish(t);
  }
  let loading = 0;
  async function auntieTurn() {
    if (L.phase !== 'midnight' || L.haul < 1 || !L.jobs.pike.aim || L.pikeLeft) return;
    if (!L.pikeKnows && drake.there > 7) { L.pikeLeft = true; learn('pikeLeaves'); say('pike', T.PIKE_LEAVES[0]); ui.caption('Captain Pike leaves her post. She has gone to look for Midge.', 4500); return; }
    const a = auntie(), wound = ['hodge', 'rusk'].some(id => L.jobs[id].wind && at(id, a, 3.2)) || dist(playerPos(), a) < 3;
    if (!at('pike', a, 3) || !wound) { if (at('pike', a, 3) && !L.saidWind && drake.there > 4) { L.saidWind = true; say('pike', 'I need somebody on the winch!'); } return; }
    const left = L.bolts.straight + L.bolts.bent; if (!left || !drake.still || performance.now() < loading) return;
    loading = performance.now() + 11000; const straight = L.bolts.straight > 0; L.bolts[straight ? 'straight' : 'bent']--; things.bolts(L.bolts); say('pike', straight ? 'Loose!' : 'Loose! ...Oh, *Hodge*.');
    await sleep(500); const hit = await things.shoot(a, drake.pos, straight); L.shots.push({ straight }); L.hp = (L.hp ?? 30) - (straight ? 16 : 5); note('shot', straight, L.hp);
    drake.patience = Math.max(L.hp > 0 ? 1 : 0, drake.patience - 1); drake.hit(); things.sound.roar(); ui.caption(straight ? 'The bolt goes in under the wing.' : 'The bent bolt goes round him, thinks about it, and clips his tail.', 3500);
    if (L.hp <= 0) { L.dead = true; drake.interrupt('dead'); }
  }
  async function searchVillage(t) {
    drake.patience = C.PATIENCE(L.n); await drake.enter(); const stopped = () => !live(t) || L.dead || L.given;
    if (stopped()) return; const way = C.route(L); let saw = false;
    for (const s of way) {
      if (stopped()) return; if (L.egg.where === 'player') break;                     // he smells it in your hands
      if (s.kind === 'supper') { await drake.walk(s.x, s.z, 2.4); if (stopped()) return; drake.face(L.supper); await drake.eat(); if (stopped()) return; things.eaten(); drake.patience++; learn('supper'); voice('THAT IS A VERY SMALL PLATE.'); await drake.wait(3500); }
      else if (s.kind === 'stop') { await drake.walk(s.x, s.z, 1); if (stopped()) return; ui.caption('He stops exactly where you stopped, with his nose to the ground.', 3500); await drake.look(4500); if (L.egg.where !== 'player') drake.patience--; }
      else { const b = C.BUILDINGS[s.b]; await drake.walk(b.look.x, b.look.z, .6); if (stopped()) return; drake.face(b); if (!saw) { saw = true; learn('searching'); } ui.caption(`He puts his eye to ${s.b === 'goose' ? 'the window of the Goose' : 'the smithy door'}.`, 3500); await drake.look(5000); if (stopped()) return;
        if (s.egg) { voice('IT IS WARM.'); await drake.wait(2500); break; } drake.patience--; }
      if (drake.patience <= 0) break;
    }
    if (stopped()) return;
    const ok = await parley(t); if (!live(t) || L.dead || ok) return;
    // out of patience: he burns what is in front of him, then the next thing, then you
    const order = ['goose', 'smithy', 'watch'].sort((a, b) => dist(C.BUILDINGS[a].look, drake.pos) - dist(C.BUILDINGS[b].look, drake.pos)).slice(0, 2);
    for (const b of order) { const q = C.BUILDINGS[b]; await drake.walk(q.look.x, q.look.z, .8, 2.6); if (stopped()) return; drake.face(q); await drake.wait(500); drake.breathe(); await sleep(1300); if (!live(t)) return; L.burned.push(b); things.burn(b, q); ui.caption(`${q.name[0].toUpperCase() + q.name.slice(1)} is burning.`, 3000); const r = byId(b === 'goose' ? 'rusk' : b === 'smithy' ? 'hodge' : 'pike'); if (r) say(r, { goose: 'I think out, now.', smithy: 'My nails!', watch: 'My *log!*' }[b]); await drake.wait(2600); }
  }
  const voice = s => { ui.voice(s); things.sound.growl(); const g = byId('marigold'); if (g) { g._said = []; try { api.say(g, s[0] + s.slice(1).toLowerCase(), true); } catch {} } note('dragon', s); };
  // "WHERE?" A menu and a text box; the words are read by dragon-core.js answer(), at every level of AI
  async function parley(t) {
    await drake.toPlayer(playerPos); if (!live(t) || L.dead) return false;
    let named = false, asked = 0, pleaded = false, line = 'WHERE?';
    for (let turn = 0; turn < 6 && drake.patience > 0; turn++) {
      voice(line); L.asked = true; if (L.n > 1) learn('searching');
      const egg = L.egg.where === 'player', fire = L.egg.where === 'hearth', known = !egg && !fire && (L.whereKnown || K.facts.where || L.crate === 'player' && (K.facts.egg || K.facts.crateOdd));
      const items = [egg && { id: 'here', label: 'Here. (Give him the egg.)' }, fire && { id: 'here', label: "By the fire, in there. I kept it warm. (Bring it to him.)" }, known && { id: 'tell', label: L.crate === 'player' ? "It's on my back. Here." : `In a crate, ${C.HIDES[C.hideFor(L.n)].where}.` }, K.facts.name && !named && { id: 'name', label: 'Marigold.' }, { id: 'question', label: "Where's what?" }, { id: 'deny', label: "I don't know." }, { id: 'plea', label: 'Please.' }].filter(Boolean);
      const said = await Promise.race([hearAnswer(items, line), sleep(30000).then(() => 'deny')]); if (!live(t) || L.dead) return false; W.tablefolkMenu?.close?.(); note('answer', said); L.lastAnswer = said;
      if (said === 'here' && (egg || fire)) return give(t);
      if (said === 'here' || said === 'tell') { if (L.crate === 'hidden' || L.crate === 'farthing' || L.crate === 'player' || L.egg.where === 'open') return dig(t); line = 'THERE IS NOTHING THERE.'; drake.patience--; }
      else if (said === 'name') { if (!named) { named = true; drake.patience++; voice('WHO TOLD YOU THAT NAME?'); await drake.wait(3200); line = 'NOBODY HAS SAID IT FOR A LONG TIME. WHERE?'; learn('name'); } else { line = 'YES. WHERE?'; drake.patience--; } }
      else if (said === 'question') { line = L.n === 1 ? 'IT IS ON YOUR HANDS.' : asked++ ? 'IT IS ON YOUR HANDS. WHERE?' : 'WHAT WAS TAKEN. IT IS THE SIZE OF YOUR HEAD, AND IT IS COLD. WHERE?'; if (asked > 1 || L.n === 1) drake.patience--; }
      else if (said === 'plea') { line = L.n === 1 ? 'IT IS ON YOUR HANDS.' : 'I DID NOT COME FOR YOUR HOUSES. WHERE?'; if (pleaded || L.n === 1) drake.patience--; pleaded = true; }
      else if (said === 'threat') { line = 'YES. THEY SAID THAT ALSO.'; drake.patience -= 2; }
      else { line = 'IT IS ON YOUR HANDS.' + (drake.patience > 1 ? ' WHERE?' : ''); drake.patience--; }
    }
    if (live(t) && !L.dead) { voice(line.replace(/ WHERE\?$/, '')); await drake.wait(2200); } return false;
  }
  function hearAnswer(items, line) {
    return new Promise(done => {
      drake.onWords = text => { drake.onWords = null; done(C.answer(text)); };
      W.selectCharacter?.(byId('marigold'));
      W.tablefolkMenu.open({ id: 'dm_marigold', title: 'The dragon', text: line, other: true, items: items.map(i => ({ ...i, keywords: [], set: { dm_pick: i.id } })) }, { agentId: 'marigold' }).then(r => { if (r?.item) { drake.onWords = null; done(r.text && !/^(click|key)$/.test(r.how) && !/^\d+$/.test(r.text) ? C.answer(r.text) : r.item.id); } else if (!r?.other) setTimeout(() => { if (drake.onWords) { drake.onWords = null; done('deny'); } }, 400); });
    });
  }
  async function give(t) {
    const fire = L.egg.where === 'hearth', yours = L.egg.where === 'player'; L.given = { warm: L.egg.warm }; L.egg.where = 'given'; learn('searching'); learn('egg');
    ui.caption((fire ? 'You bring it out to him in both hands. ' : '') + (fire || yours ? 'He takes it from you as if it were glass.' : 'He takes it out of the straw as if it were glass.'), 5000); drake.take(); await sleep(4200); if (!live(t)) return true;
    if (L.given.warm >= C.WARM) voice('IT IS WARM.'); else { voice('IT IS COLD.'); learn('coldGift'); }
    await sleep(3200); return true;
  }
  async function dig(t) {
    const h = L.crate === 'player' || L.egg.where === 'open' ? (L.eggAt || playerPos()) : C.HIDES[C.hideFor(L.n)]; L.given = null;
    voice('SHOW ME.'); await sleep(1800); if (!live(t)) return true; await drake.walk(...C.inArena(h), 1, 2.2); if (!live(t) || L.dead) return false;
    ui.caption('He breaks the crate open with one claw, carefully. He puts his nose to what is inside.', 5000); L.crate = 'open'; things.open(h); await drake.eat(); return give(t);
  }
  async function finish(t) {
    const v = C.verdict(L); L.end = v.end; note('end', v.end);
    if (v.end === 'morning') return morning(t);
    if (v.end === 'killed') {
      drake.die(); ui.caption('He goes down across the green.', 3500); things.sound.roar(); await sleep(3800); say('rusk', 'WE DID IT!'); for (const id of ['pike', 'hodge', 'rusk']) { const g = byId(id); if (g) W.playRig(g, 'cheer', true); }
      await sleep(2600); say('hodge', 'It was straight! Did you see? It was *straight!*'); await sleep(3600); things.sound.cry(); ui.caption('Under the cheering, there is a small sound.', 4000); await sleep(3600); things.sound.cry(); ui.caption('One by one, they stop.', 3500); await sleep(3200); ui.caption('Midge is the first to go and see.', 3000); await sleep(2800);
      K.killed++; K.awake.midge = true; learn('kill');
    } else if (v.end === 'cold') { learn('warm_hint'); ui.caption('He curls round it, and closes his eyes. He burns nothing. He waits for it to move.', 6000); drake.rest(); await sleep(6500); }
    else if (v.end === 'burned') { drake.face(playerPos()); drake.breathe(); await sleep(1400); }
    else { ui.caption('In his mouth, very small, it begins to cry.', 4500); things.sound.cry(); await sleep(4500); }
    if (!live(t)) return; await round(v);
  }
  // the first morning in the game
  async function morning(t) {
    ended = true; L.phase = 'morning'; ui.prompt(''); ui.goal(''); if (api.state.firstPerson) W.tablefolk.setCameraView('follow'); ui.caption('He turns round, which takes some time, and walks home.', 5000); drake.leave();
    for (const id of FOLK) held[id] = true; const spots = { pike: [3, 1], hodge: [-3, 2], rusk: [4, 4], midge: [1, -1], farthing: [-3, 5] }; setTimeout(() => go(me(), { x: 0, z: 5 }, .6), 6000);
    for (const id of FOLK) { const g = byId(id); if (g) { if (g._gone) { g._gone = false; g.root.setEnabled(true); } go(g, { x: spots[id][0], z: spots[id][1] }, .6); } }
    const t0 = performance.now(), T0 = 24, T1 = 31.2, dur = 16000;
    while (performance.now() - t0 < dur) { const k = (performance.now() - t0) / dur; W.tablefolkSky?.setTimeOfDay((T0 + (T1 - T0) * k) % 24); L.min = (T0 + (T1 - T0) * k) * 60; ui.clock({ ...L, min: L.min }, K, C, 1, false); await sleep(250); }
    const lines = [['rusk', K.awake.rusk ? 'I was there. I was there every *time*. Is there any goose?' : 'You look dreadful. Sleep well?'], ['hodge', K.reckonings.length > 3 ? `${C.evening(K.n)}? That many? ...Don't tell me what I was like.` : 'Why\'s everyone up?'], ['pike', L.pikeKnows || K.awake.pike ? 'It\'s Friday. Nothing in the log for Friday. (She writes: "Friday.")' : "Was that... (She looks at the footprints.) I'll need a bigger log."], ['midge', K.awake.midge ? "I'm telling *everyone*." : 'It looked back. Did you see? It looked back at *me*.'], ['farthing', "Oh. (He is looking at the light.) It's tomorrow."]];
    for (const [id, l] of lines) { say(id, l); ui.caption(`${T.NAMES[id]}: ${clean(l)}`, 3600); await sleep(3700); }
    K.won = K.n; save(); note('won', K.n); await ui.credits(K, C); try { localStorage.removeItem(SAVE); } catch {} api.flag('dawn', true);
  }

  // ---------------------------------------------------------------- going round
  async function round(v) {
    const t = ++run; ended = true; ui.prompt(''); document.activeElement?.blur?.(); await ui.white(true);
    const c = C.cause(L, v), standing = Object.keys(C.BUILDINGS).filter(b => !L.burned.includes(b)).map(b => C.BUILDINGS[b].name);
    const r = { n: L.n, end: v.end, cause: c, standing, shots: L.shots.length, learned: (L.n === 1 ? 2 : 0) + L.learned.filter(f => T.FACTS[f]).length + L.learned.filter(f => /^pred_/.test(f)).length };
    K.reckonings.push(r); const hint = C.lead(K, L); K.n++; if (K.n >= 7) K.awake.midge = true; if (K.n === 2) { K.preds.tray = K.preds.cow = true; learn('goal'); learn('searching'); }
    save(); const t0 = performance.now(); resetWorld(); const ms = performance.now() - t0; resetMs.push(+ms.toFixed(1)); note('reset', ms.toFixed(1));
    await ui.reckoning(r, hint, C); if (t !== run) return;
    begin(); await ui.white(false);
  }
  // Put the same world back: people, what they remember, things, fire, light. Returns nothing; timed by its caller.
  function resetWorld() {
    toggleWait(false); W.tablefolkMenu?.close?.(); things.reset(); drake.reset(); for (const k of Object.keys(held)) delete held[k]; for (const k of Object.keys(talkAt)) delete talkAt[k];
    L = C.newLoop(K.n, K); countOf = {}; ui.talkingTo = null; ui.slate(L, C);
    const homes = { pike: [P.gatePost, [1, 0]], hodge: [P.smithyBack, [1, 0]], rusk: [P.gooseBar, [0, 1]], farthing: [P.farthingWaits, [0, 1]], midge: [K.awake.midge ? P.milestone : { x: 12, z: 5 }, [0, 1]], bishop: [{ x: 12, z: 9 }, [0, 1]] };
    for (const [id, [p, f]] of Object.entries(homes)) { const g = byId(id); if (!g) continue; if (g._gone) { g._gone = false; g.root.setEnabled(true); } g.defeated = false; g._lines = []; g._said = []; g._heard = g._spoke = null; put(g, p, f);
      if (id !== 'bishop') { const c = api.getBrainConfig(id); api.setBrainConfig(id, { messages: [], pendingChat: [], recent: [], mind: null, hp: c.maxHp || 20, defeated: false }); } }
    for (const b of api.state.bubbles || []) { b.ttl = 0; } api.state.globalHistory = []; api.state.player.items = []; api.state.player.gold = 0; if (me()) { me().defeated = false; put(me(), P.road, [0, -1]); } try { api.state.player.hp = 20; W.tablefolkCombat?.reset?.(); } catch {}
    // things his fire broke or burned: made again as they were
    if (baseline) { let n = 0; for (const b of baseline) { const gone = !b.mesh || b.mesh.isDisposed?.(), m = !gone && W.meta(b.mesh); if (gone || (m?.state && m.state !== b.state)) { if (!gone) W.disposeWorldObject(b.mesh); b.mesh = W.makeObject(b.type, b.x, b.z, b.opts); n++; } } if (n) { api.state.props = api.state.props.filter(x => !x.isDisposed?.()); note('remade', n); } }
    W.tablefolkSky?.setTimeOfDay(18); skyAt = 0;
  }
  function begin() {
    ui.goal('Stop the village burning at midnight.');
    ended = false; L.phase = 'evening'; last = performance.now(); things.give(L.crate); note('evening', L.n);
    if (api.state.firstPerson) W.tablefolk.setCameraView('follow'); api.state.followAlpha = Math.PI / 2; api.state.followBeta = .85; api.state.followRadius = 13; api.state.followOffset = null; if (api.state.cameraMode !== 'follow') W.tablefolk.setCameraView('follow'); else { const c = api.state.camera; c.alpha = Math.PI / 2; c.beta = .85; c.radius = 13; c.setTarget(new B.Vector3(0, .6, P.road.z), false, false, true); }
    for (const id of FOLK) if (K.awake[id] && Object.keys(K.plan[id] || {}).length) for (const j of Object.keys(K.plan[id])) if (C.ask(L, id, j, { keep: K }).yes) L.jobs[id][j] = true;
    ui.slate(L, C);
    const t = run;
    (async () => {
      await sleep(900); if (t !== run) return;
      if (L.n === 2) { ui.caption('The south road. Six in the evening. Birds. A crate on your back.', 5000); await sleep(5200); if (t !== run) return; ui.caption('It burned. You burned. It is six o\'clock, and nobody here knows but you.', 5500); ui.goal('Stop the village burning at midnight.'); }
      else if (K.awake.midge && !K.seen.midgeRoad) { K.seen.midgeRoad = true; save(); ui.caption('Somebody is sitting on the milestone, swinging her legs.', 4500); await sleep(2500); if (t !== run) return; say('midge', K.facts.kill ? 'You killed him and it *cried*.' : 'There\'s something humming in your crate. I put my hand on it.'); await sleep(4200); if (t !== run) return; say('midge', "You're late. You're not late, you're exactly the same. That's what I mean."); }
      else { const up = FOLK.filter(id => K.awake[id] && id !== 'midge'); ui.caption(up.length ? `The south road. Six o'clock. ${up.map(i => T.NAMES[i]).join(' and ')} ${up.length > 1 ? 'are' : 'is'} already looking this way.` : ['The south road. Six o\'clock. The same birds.', 'The south road. Six o\'clock. You know which bird is next.', 'Six o\'clock. Your back already hurts.'][L.n % 3], 4500); }
    })();
  }

  // ---------------------------------------------------------------- the first evening: 23:54, the Goose
  async function firstEvening() {
    const t = run; L = C.newLoop(1, K); L.min = 23 * 60 + 54; L.phase = 'opening'; L.crate = 'none'; W.tablefolkSky?.setTimeOfDay(23.9);
    put(me(), { x: 13, z: 0 }, [-1, 0]); put(byId('rusk'), { x: 11, z: -2 }, [1, 1]); put(byId('midge'), { x: 14, z: 2 }, [0, -1]); put(byId('farthing'), { x: 10, z: 2 }, [-1, 0]); put(byId('pike'), { x: 7, z: 4 }, [1, 0]); put(byId('hodge'), P.smithyBack, [1, 0]); for (const id of FOLK) held[id] = true;
    W.tablefolk.setCameraView('first'); api.state.fpYaw = -Math.PI / 2; api.state.fpPitch = 0; ui.slate(L, C); things.give('none'); drake.patience = 2;
    await ui.title(); if (t !== run) return; last = performance.now();
    say('rusk', 'Four mugs I dropped tonight. Four! And the fifth one bounced. And then a cow.'); ui.caption('Rusk: Four mugs I dropped tonight. Four! And the fifth one bounced. And then a cow.', 5000); await sleep(4600); if (t !== run) return;
    say('midge', "I'm not here."); await sleep(1500); things.sound.chime(); ui.caption('The mugs on the shelf begin to chime. They stop. They chime. Something is walking.', 4500); things.sound.thump(.5); drake.enterOpening(); drake.patience = 2; await sleep(2600); if (t !== run) return;
    things.sound.bell(.7, true); api.state.fpYaw = -Math.PI / 2 + .75; go(byId('pike'), { x: 10, z: 4 }, .6); await sleep(1500); if (t !== run) return; say('pike', 'Dragon. At the gate. If he gets past the green, we burn. Midnight, six minutes. Nobody goes outside.'); ui.caption('Pike: There is a dragon at the gate. If he gets past the green, we burn. Nobody goes outside.', 5000); ui.goal('Stop the village burning at midnight.'); L.goalAt = performance.now(); await sleep(4200); if (t !== run) return;
    held.pike = true; go(byId('pike'), { x: 6, z: 6 }, .6); ui.caption('(She goes outside.)', 2000); await turn(-Math.PI / 2, 900); go(byId('farthing'), { x: 10, z: 6 }, .6); await drake.atWindow(); if (t !== run) return;
    ui.caption('The window goes dark. Then it blinks.', 4200); api.state.fpPitch = -.08; things.sound.growl(); await drake.look(5200); if (t !== run) return;
    ui.caption('He is not looking at you. He is looking at your hands.', 3800); await drake.look(3400); if (t !== run) return;
    const left = parley(t); await left; if (t !== run) return;
    drake.breathe(); await sleep(1500); things.burn('goose', C.BUILDINGS.goose); say('rusk', 'I think out, now.'); await sleep(1500); if (t !== run) return;
    const w = { end: 'burned', win: false }; L.burned = ['goose', 'smithy', 'watch']; await round(w);
  }
  async function turn(to, ms) { const a = api.state.fpYaw, t0 = performance.now(); while (performance.now() - t0 < ms) { const k = (performance.now() - t0) / ms; api.state.fpYaw = a + (to - a) * k * k * (3 - 2 * k); await sleep(16); } api.state.fpYaw = to; }

  // ---------------------------------------------------------------- start
  api.on('tablefolk-scenario-started', async () => {
    load(); drake.hide(); for (let i = 0; i < 260 && (/world-loading|cover-up/.test(document.documentElement.className) || !me()); i++) await sleep(150);
    things.build(); baseline = api.things().filter(o => o.mesh && !['tile', 'light', 'wall', 'door'].includes(o.type)).map(o => ({ type: o.type, x: o.x, z: o.z, mesh: o.mesh, state: W.meta(o.mesh)?.state, opts: { ...(W.meta(o.mesh)?.opts || {}) } }));
    let was = null; try { was = JSON.parse(localStorage.getItem(NOW) || 'null'); } catch {}   // read before the clock starts: it writes the same key
    ended = K.n > 1; ui.mount(); started = true; last = performance.now();
    if (K.n > 1) { await ui.white(true); resetWorld();
      begin(); if (was?.L?.n === K.n && was.L.phase === 'evening' && was.L.min > C.START + 5) { L = { ...L, ...was.L }; run++; put(me(), was.p); for (const id of [...FOLK, 'bishop']) { const t = target(id), c = t && api.freeCell(Math.round(t.x), Math.round(t.z), 3); if (c) put(byId(id), c); } if (L.crate === 'hidden') things.hideAt(C.hideFor(L.n)); if (L.eggAt) things.open(L.eggAt); things.bolts(L.bolts); ui.slate(L, C); }
      await ui.white(false); } else firstEvening().catch(e => console.error('[dragon] opening', e));
  });
  api.every(200, tick);
  W.tablefolkDragon = { get L() { return L; }, get K() { return K; }, C, skipTo(m) { L.min = m; }, get resetMs() { return resetMs; }, get log() { return log; }, drake, things, talkTo, act, actions, resetWorld, startAt(keep) { run++; ui.next(); K = { ...C.newKeep(), ...keep }; save(); resetWorld(); begin(); }, get ended() { return ended; } };
  return { dispose() { run++; started = false; W.removeEventListener('keydown', onKey, true); W.removeEventListener('pointermove', onDrag, true); api.scene.onBeforeRenderObservable.remove(watch); api.state.followOffset = null; ui.dispose(); things.dispose(); drake.dispose(); delete W.tablefolkDragon; } };
}
