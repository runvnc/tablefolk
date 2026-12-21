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
import * as M from './dragon-mind.js';
import { createUI } from './dragon-ui.js';
import { createThings } from './dragon-things.js';
import { createMarigold } from './dragon-marigold.js';
import { createRun } from './dragon-keys.js';
import { createOwn } from './dragon-own.js';

const SAVE = 'tablefolkDragonMidnight', HOLD_T = 550;
const P = C.PLACES, FOLK = ['pike', 'hodge', 'rusk', 'farthing', 'midge'];

export default function (api) {
  const W = window, B = api.BABYLON, V = (x, z) => new B.Vector3(x, 0, z);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const byId = id => api.state.characters.find(c => c.id === id) || null;
  // where the body is: on a walk logicalPos is still where it set out, up to thirty metres from what you see
  const posOf = g => { const p = (g.turnMove ? g.root.position : g.logicalPos) || g.root.position; return { x: p.x, y: p.y, z: p.z }; }, me = () => api.state.playerAvatar;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const playerPos = () => { const g = me(); return g ? posOf(g) : { x: 0, z: 14 }; };
  const inGoose = p => p.x > 9 && p.x < 18 && p.z > -7 && p.z < 7, taproom = p => inGoose(p) && p.z > -3, inSmithy = p => p.x < -9 && p.x > -18 && p.z > -1 && p.z < 9;
  const ROOMS = { goose: [9, 18, -7, 7], smithy: [-17, -10, 0, 8], watch: [7, 13, -14, -9] };
  const nearHouse = p => C.HOUSES.find(h => { const [a, b, c, d] = ROOMS[h], x = Math.max(a, Math.min(b, p.x)), z = Math.max(c, Math.min(d, p.z)); return Math.hypot(p.x - x, p.z - z) < 1.9; }) || null;
  let K = C.newKeep(), L = C.newLoop(1, K), run = 0, warp = 1, warpTo = 0, ended = false, resetMs = [], baseline = null, countOf = {}, lastNear = null, lastNext = null, goalNow = '', talkAt = {}, started = false, rest = null;
  const log = [], note = (...a) => { log.push([Math.round(performance.now()), C.fmt(L.min), ...a]); if (log.length > 400) log.shift(); };
  const heard = t => { if (C.listen(K, t)) save(); };   // every word said or shown, so that no choice knows more than you have been told
  const ui = createUI(api, { shown: t => heard(t), wait: () => toggleWait(), book: () => ui.notebook(K, L, T, C), again: () => { try { localStorage.removeItem(SAVE); localStorage.removeItem(NOW); } catch {} location.reload(); } });
  const things = createThings(api), drake = createMarigold(api, { things, sound: things.sound });
  const fresh = new URLSearchParams(location.search).has('fresh') && performance.getEntriesByType('navigation')[0]?.type !== 'reload';   // forgotten once, not again at a reload
  // the evening itself, every few seconds: a reload (or a graphics crash) goes on from here
  const NOW = SAVE + 'Now', keepEvening = () => { try { const p = playerPos(); localStorage.setItem(NOW, JSON.stringify({ L: { ...L, causing: null }, p: { x: p.x, z: p.z } })); } catch {} };
  const save = () => { try { localStorage.setItem(SAVE, JSON.stringify(K)); } catch {} };
  const load = () => { if (fresh) return; try { const k = JSON.parse(localStorage.getItem(SAVE) || 'null'); if (k?.v === 1) K = known({ ...C.newKeep(), ...k }); } catch {} };
  // a notebook from before this was kept, or one made up by a test: what is written in it has been heard
  const known = k => { if (!Object.keys(k.heard ||= {}).length && Object.keys(k.facts).length) { for (const f of Object.keys(k.facts)) C.listen(k, T.FACTS[f]); for (const p of FOLK) k.heard[p] = true; } return k; };

  // ---------------------------------------------------------------- learning: the notebook fills itself in
  function learn(f) { if (K.facts[f] || !T.FACTS[f]) return false; K.facts[f] = L.n; L.learned.push(f); ui.learned(T.factText(K, f)); note('learn', f); save(); return true; }

  // ---------------------------------------------------------------- walking: everyone goes where code sends them
  const fails = {}, held = {}; let creepAt = 0;
  function go(g, to, near = .8) {
    if (!g || g.turnMove || g._gone) return false;
    const p = posOf(g); if (dist(p, to) <= near) { fails[g.id] = 0; return true; }
    let x = Math.round(to.x), z = Math.round(to.z); const you = g !== me() && L.phase !== 'opening' ? playerPos() : null;
    if (you && dist({ x, z }, you) < .95) { const c = beside(g, you, { x, z }); if (c) { x = c.x; z = c.z; } if (dist(p, { x, z }) < .6) return true; }   // not into you: the next square
    else if (W.occupantAt(x, z, g)) { const c = api.freeCell(x, z, 2); if (c) { x = c.x; z = c.z; } if (dist(p, { x, z }) < .6) return true; }
    const route = W.findRoute(V(p.x, p.z), V(x, z));
    if (!route?.length) { if ((fails[g.id] = (fails[g.id] || 0) + 1) > 8) { fails[g.id] = 0; note('stuck', g.id, x, z); put(g, api.freeCell(x, z, 3) || { x, z }); } return false; }
    W.startTurnPath(g, route, { force: true }); if (!g.turnMove) return false;
    g.turnMove.engagedOk = true; g.anim = 'walk'; W.playRig(g, 'walk', true); g._faceAt = null;
    const tm = g.turnMove; setTimeout(() => { if (g.anim === 'walk' && (!g.turnMove || g.turnMove === tm)) { g.anim = 'idle'; W.playRig(g, 'idle', true); } }, tm.dur * 1000 + 90);
    return false;
  }
  // a free square near `to` that is not on top of `you`
  function beside(g, you, to) { let best = null; for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { const c = { x: Math.round(to.x) + dx, z: Math.round(to.z) + dz }; if (dist(c, you) < 1 || W.cellPassable?.(c.x, c.z, g) === false || W.occupantAt(c.x, c.z, g)) continue; const s = dist(c, to) + dist(c, posOf(g)) * .2; if (!best || s < best.s) best = { ...c, s }; } return best; }
  function put(g, p, face) { if (!g) return; delete g.turnMove; W.setCharacterLogicalPosition(g, V(p.x, p.z)); if (face) { g.dir = new B.Vector3(face[0], 0, face[1]); g.root.rotation.y = W.yawForDir(g.dir); g._faceAt = null; g._walkYaw = null; } if (g.anim !== 'idle') { g.anim = 'idle'; W.playRig(g, 'idle', true); } }
  const stop = g => { if (g?.turnMove) { const p = g.root.position; delete g.turnMove; W.setCharacterLogicalPosition(g, V(p.x, p.z)); g.anim = 'idle'; W.playRig(g, 'idle', true); } };

  // ---------------------------------------------------------------- the timetable, and the jobs that beat it
  const patrol = [P.gatePost, { x: 2, z: 2 }, { x: -3, z: -8 }, { x: 5, z: -10 }, { x: 4, z: 5 }];
  const auntie = () => things.auntie.at(L.haul);
  const SEAT = { pike: { x: 11, z: 2 }, hodge: { x: 12, z: 4 }, rusk: { x: 14, z: 1 }, midge: { x: 14, z: 3 }, farthing: { x: 15, z: 5 } };
  const supperTime = () => L.phase === 'evening' && C.supperOn(L, 6);
  // carrying things, one load at a time: to where it is got, to where it goes, and back (water, charcoal)
  const loads = {}, LEG = { water: { from: { pike: { x: -4, z: 6 }, rusk: { x: -4, z: 7 }, hodge: { x: -6, z: 5 } }, get: 4, put: 1.5 }, coal: { from: { pike: P.coal, farthing: { x: -8, z: -6 } }, get: 5, put: 2 } }; LEG.coal.from.rusk = { x: -6, z: -5 };
  const burning = () => L.burned.find(b => L.fire?.[b] > 0) || null;
  function carry(id, what) {
    const c = loads[id] ||= { has: false, t: 0 }, leg = LEG[what]; c.what = what;
    if (!c.has) return { ...(leg.from[id] || Object.values(leg.from)[0]), near: 1, at: 'get' };
    if (what === 'coal') return { x: -11, z: 3, near: 1.1, at: 'put' };
    const h = burning() || C.driest(L); if (!h) return null; c.house = h; const q = C.THROW_AT[h]; return { x: q.x, z: q.z + ({ pike: -1, rusk: 0, hodge: 1 }[id] || 0), near: 1, at: 'put' };
  }
  function carryWork(id, dm) {
    const g = byId(id), c = loads[id], t = c && target(id); if (!g || !t?.at || L.cow && L.phase === 'evening') { return; } if (dist(posOf(g), t) > 1.35 || g.turnMove) { c.t = 0; return; }
    c.t += dm; const leg = LEG[c.what], need = t.at === 'get' ? leg.get * (c.what === 'water' && L.jobs.midge.fill ? .5 : 1) : leg.put; if (c.t < need) return; c.t = 0;
    if (t.at === 'get') { c.has = true; if (c.what === 'water') things.sound.dip(posOf(g)); return; }
    c.has = false; if (c.what === 'coal') { L.forge.coal = Math.min(4, L.forge.coal + 1); things.sound.coal(posOf(g)); (K.stats.sacks ||= 0); K.stats.sacks++; } else wetHouse(c.house, C.THROW.folk, posOf(g));
  }
  function wetHouse(h, k, from) {
    (K.stats.buckets ||= 0); K.stats.buckets++; things.splash(from, C.BUILDINGS[h]);
    if (L.fire?.[h] > 0) { L.fire[h] -= k * 2.2; if (L.fire[h] <= 0) { L.burned = L.burned.filter(b => b !== h); things.out(h); ui.caption(`The fire in ${C.BUILDINGS[h].name} goes out.`, 3500); } return; }
    const was = L.wet[h] || 0; L.wet[h] = Math.min(1, was + k); things.wet(L.wet); if (was < C.SOAKED && L.wet[h] >= C.SOAKED) { ui.toast(`${C.BUILDINGS[h].name[0].toUpperCase() + C.BUILDINGS[h].name.slice(1)} is soaked. It will not burn tonight.`); api.sound('chestOpen'); }
  }
  function target(id) {
    const m = L.min, j = L.jobs[id] || {}, a = auntie(), late = m >= 23 * 60 + 20, made = L.bolts.straight + L.bolts.bent;
    if (L.phase === 'midnight') return own.post(id) || midnightTarget(id);
    const er = L.errand?.[id], al = L.along?.[id];
    if (er) { const w = er.whom && byId(er.whom); return er.leg === 'back' ? (er.what === 'tongs' ? { ...playerPos(), near: 1.7 } : { ...er.to, near: 1.6 }) : er.what === 'tongs' ? { ...P.tongs, near: 1.6 } : er.what === 'cow' ? { ...posOf(byId('bishop')), near: 1.7 } : w && !w._gone ? { ...posOf(w), near: 1.7 } : { x: 1, z: 13, near: 1.2 }; }
    if (al && al.until > m && !(supperTime() && SEAT[id])) { if (!al.to) return { ...playerPos(), near: 1.9 }; const q = al.at || spotAt(al.to); return { x: q.x + ({ pike: -1, hodge: 1, rusk: 0, midge: -1, farthing: 1 }[id] || 0), z: q.z + ({ pike: 1, midge: -1 }[id] || 0), near: 1.3 }; }
    if (id === 'farthing' && L.egg.where === 'farthing') return { x: 1, z: 15, creep: true, away: true };
    if (id === 'farthing' && L.thief === 'going') return { ...P.hearth, near: 1.6 };
    if (id === 'midge' && L.egg.where === 'midge') return { x: 1, z: 13 };
    if (id === 'midge' && L.midgeRoad === 'going') return { ...C.HIDES[C.hideFor(L.n)], near: 1.4 };
    if (supperTime() && SEAT[id] && !(L.plan && L.crew[id] && Object.values(j).some(Boolean))) return SEAT[id];   // whoever has begun already eats standing up
    const see = L.told[id] && C.EVENTS.find(e => L.told[id][e.id] && m > e.at - 13 && m < e.at + 5); if (see && id !== 'rusk' && !L.crew[id]) return { x: see.loc.x + { pike: -2, hodge: -3 }[id], z: see.loc.z + 1, near: 1.2 };   // told that something will happen, they go and stand there
    { const t = own.on && own.target(id); if (t) return t; }   // a plan in your own words
    if (id === 'rusk' && L.ruskHid) return P.backRoom;
    if (id === 'pike' && L.pikeLooks) return [P.watchHouse, { x: -3, z: -8 }, { x: 4, z: 8 }][Math.floor(m / 9) % 3];
    if (j.haul && L.haul < 1) return { x: a.x + { pike: -1.6, hodge: -1.6, rusk: -2.6 }[id], z: a.z + { pike: -1, hodge: 1, rusk: 0 }[id], near: .9 };
    if (j.water) { const t = carry(id, 'water'); if (t) return t; }
    if (j.coal && !(id === 'pike' && late)) { if (L.forge.coal < 3 || loads[id]?.has) { const t = carry(id, 'coal'); if (t) return t; } else return id === 'pike' ? { x: -9, z: 2 } : { x: -9, z: 6 }; }
    if (id === 'pike' && j.gate && late) return { x: 2, z: 8 };
    if (j.forge) return { ...P.forgeHodge, near: .5 }; if (j.bellows) return id === 'pike' && L.jobs.rusk.bellows ? { x: -14, z: 3, near: .5 } : { ...P.bellows, near: .7 }; if (j.sit) return L.plan === 'keep' ? { x: 15, z: 3, near: .9 } : { ...P.eggSeat, near: .8 }; if (j.tend) return { x: 15, z: 1, near: .9 }; if (j.fill) return { x: -8, z: 6 }; if (j.mind) return { x: 16, z: 4, near: .9 };
    if (id === 'hodge' && j.bolt && made < 2) return P.smithy;
    if (id === 'midge' && j.hands && made < 2) return { x: P.smithy.x - 1, z: P.smithy.z + 1 };
    if (late && id === 'pike' && j.aim && L.haul >= 1) return { x: a.x, z: a.z - 1.6 };
    if (late && j.wind && L.haul >= 1) return { x: a.x + (id === 'rusk' ? 1.6 : -1.6), z: a.z - 1 };
    if (id === 'midge' && (j.count || j.hands) && m >= 23 * 60) return j.count ? P.watchHouse : { x: P.smithy.x - 1, z: P.smithy.z + 1 };
    if (id === 'pike') return m < 18 * 60 + 40 ? P.gatePost : m > 19 * 60 + 26 && m < 19 * 60 + 52 && L.belief.pike >= 2 && !L.pikeTold ? { ...posOf(byId('hodge')), near: 1.8 } : m > 19 * 60 && m < 19 * 60 + 15 ? P.watchHouse : patrol[Math.floor(m / 22) % patrol.length];
    if (id === 'hodge') return (m > 21 * 60 && m < 21 * 60 + 25) ? P.smithy : P.smithyBack;
    if (id === 'rusk') return (m > 21 * 60 + 22 && m < 21 * 60 + 40) ? P.backDoor : (m > 18 * 60 + 45 && m < 19 * 60) ? { x: 13, z: 3 } : P.gooseBar;
    if (id === 'midge') return K.awake.midge && m < 18 * 60 + 12 ? P.milestone : m < 18 * 60 + 25 ? (L.crate === 'farthing' ? { ...posOf(byId('farthing')), near: 2.5 } : { x: 11, z: 5 }) : m < 19 * 60 + 25 ? P.bellTower : m < 21 * 60 ? { x: 13, z: 3 } : m < 22 * 60 ? { x: -3, z: -6 } : { x: 11, z: 5 };
    if (id === 'farthing') {
      if (L.crate === 'player') return m < 18 * 60 + 35 || L.crateKept ? (L.crateKept && m > 18 * 60 + 20 ? P.table : P.farthingWaits) : (() => { const p = playerPos(), f = posOf(byId('farthing')), d = dist(p, f) || 1; if (d < 4.2) return { ...f }; const c = api.freeCell(Math.round(p.x + (f.x - p.x) / d * 3.4), Math.round(p.z + (f.z - p.z) / d * 3.4), 2); return c ? { ...c, near: 1 } : null; })();   // after the crate, at the distance of somebody who is only strolling (at your elbow he was in the way of everything, QA 2026-12-20)
      if (L.crate === 'farthing') return { ...C.HIDES[C.hideFor(L.n)], near: 1.1 };
      if (L.n === 3 && m > 20 * 60 + 40 && !L.farthingIn) return m < 23 * 60 + 45 ? { x: 1, z: 15, away: true } : { x: 1, z: 8 };
      return P.table;
    }
    if (id === 'bishop') return L.cow ? { ...L.cow, near: 1.2 } : m < 18 * 60 + 40 ? { x: 12, z: 9 } : m < 19 * 60 + 5 ? { x: 11, z: 4 } : { x: 17, z: 9 };
    if (id === 'corporal') { const p = byId('pike'); return L.dogSits ? { x: 1, z: 7 } : supperTime() ? { x: 10, z: 6 } : p ? { x: posOf(p).x + 1, z: posOf(p).z + 1, near: 1.9 } : null; }
    return null;
  }
  function midnightTarget(id) {
    const j = L.jobs[id] || {}, a = auntie();
    if (id === 'pike') return j.aim && L.haul >= 1 && !L.pikeLeft ? { x: a.x, z: a.z - 1.6 } : L.pikeLeft ? [{ x: 8, z: -8 }, P.bellTower, { x: 8, z: 8 }][Math.floor(performance.now() / 9000) % 3] : j.gate ? (drake.there > 6 ? { x: -8, z: 2 } : { x: 3, z: 8 }) : j.water ? carry(id, 'water') || { x: 4, z: -4 } : { x: 4, z: -4 };
    if (j.wind && L.haul >= 1) return { x: a.x + (id === 'rusk' ? 1.6 : -1.6), z: a.z - 1 };
    if (j.water && !(id === 'rusk' && L.ruskHid)) return carry(id, 'water') || (id === 'hodge' ? P.smithyBack : { x: 8, z: 8 });
    if (j.forge) return P.forgeHodge; if (j.bellows) return { ...P.bellows, near: .7 }; if (j.sit) return L.plan === 'keep' ? { x: 15, z: 3, near: .9 } : { ...P.eggSeat, near: .8 }; if (j.tend) return { x: 15, z: 1, near: .9 }; if (j.mind) return { x: 16, z: 4, near: .9 };
    if (id === 'midge') return L.egg.where === 'midge' ? { x: 1, z: 13 } : j.count ? P.watchHouse : j.hands ? { x: -13, z: 5 } : { x: 3, z: -3 };
    if (id === 'rusk') return K.awake.rusk || L.key.rusk ? { x: 15, z: 1 } : P.backRoom;
    if (id === 'hodge') return P.smithyBack; if (id === 'farthing') return L.farthingIn ? { x: -9, z: 7 } : { x: -14, z: -5 }; if (id === 'corporal') return { x: 8, z: -6 }; return { x: 17, z: 9 };
  }
  // Nobody is a wall: push against somebody for a moment and they step aside (the gap between the tables is one person wide)
  const KEYS = new Set(), WALK = /^(w|a|s|d|arrowup|arrowdown|arrowleft|arrowright)$/; let pushed = 0, stoodAt = null; const inYou = {};
  const keyDown = e => { const k = e.key.toLowerCase(); if (WALK.test(k) && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) KEYS.add(k); }, keyUp = e => KEYS.delete(e.key.toLowerCase()), keysOff = () => KEYS.clear();
  W.addEventListener('keydown', keyDown, true); W.addEventListener('keyup', keyUp, true); W.addEventListener('blur', keysOff);
  function squeeze(dt) {
    const p = playerPos(); if (L.phase !== 'opening') for (const id of [...FOLK, 'bishop', 'corporal']) { const g = byId(id); if (!g || g._gone || g.turnMove || held[id] || dist(posOf(g), p) > .5) { delete inYou[id]; continue; } if ((inYou[id] = (inYou[id] || 0) + dt) > .5) { inYou[id] = -1; const c = beside(g, p, posOf(g)); if (c) { go(g, c, .2); note('out of you', id); } } }
    if (!KEYS.size || me()?.turnMove || stoodAt && dist(p, stoodAt) > .12) { pushed = 0; stoodAt = { x: p.x, z: p.z }; return; }
    if ((pushed += dt) < .35) return; pushed = -.5;
    const g = [...FOLK, 'bishop', 'corporal'].map(byId).filter(g => g && !g._gone && !g.turnMove && dist(posOf(g), p) < 1.75).sort((a, b) => dist(posOf(a), p) - dist(posOf(b), p))[0]; if (!g) return;
    const q = posOf(g); let best = null; for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { const c = { x: Math.round(q.x) + dx, z: Math.round(q.z) + dz }; if (!dx && !dz || dist(c, p) < 1.9 || W.cellPassable?.(c.x, c.z, g) === false || W.occupantAt(c.x, c.z, g)) continue; const s = dist(c, q) - dist(c, p) * .3; if (!best || s < best.s) best = { ...c, s }; }
    if (best) { talkAt[g.id] = performance.now() + 4500; go(g, best, .2); note('aside', g.id); }
  }
  let hearing = null;   // whoever is thinking about what you said stands still for it
  function people() {
    for (const id of [...FOLK, 'bishop', 'corporal']) {
      const g = byId(id); if (!g || held[id] || hearing === id || performance.now() < (talkAt[id] || 0) || W.tablefolkMenu?.active?.agentId === id || ui.talkingTo === id) continue;
      const t = target(id); if (!t) continue;
      if (t.creep) { if (performance.now() < (creepAt || 0)) continue; const p = posOf(g), r = g.turnMove ? null : W.findRoute(V(p.x, p.z), V(t.x, t.z)); if (g.turnMove) continue; if (r?.length > 3) { go(g, r[2], .3); creepAt = performance.now() + 2100; continue; } }   // looking over his shoulder every few steps: he can be caught
      if (go(g, t, t.near || .9) && t.away && !g._gone) { g._gone = true; g.root.setEnabled(false); }
      if (g._gone && !t.away) { g._gone = false; g.root.setEnabled(true); }
    }
  }

  // ---------------------------------------------------------------- somebody is writing
  // A sentence is never cut: while a draft stands in the chat box, or a key came in the last second or so, the clock, the cuts and
  // the dragon wait, and the keys belong to the sentence (the menu box's side of it: app/menus.js).
  const chat = () => document.getElementById('chatInput'), draft = () => !!chat()?.value.trim(); let keyedAt = -1e9, waiting = 0, draftTo = null;
  const writing = () => draft() || performance.now() - keyedAt < 1200;
  const quiet = async () => { while (writing()) await sleep(120); };
  // whoever the sentence was begun to stays the one it is said to, whoever walks past
  function holdTarget() { if (!draft()) { draftTo = null; const s0 = api.state.selected;
      // the dog at her heel is not who you talk to when the Captain stands there
      if (L.phase === 'evening' && T.BEASTS[s0?.id] && toPicked !== s0.id) { const n = nearest(5); if (n) W.selectCharacter?.(byId(n)); } return; } const s = api.state.selected; if (!draftTo) draftTo = s; else if (document.activeElement?.id === 'chatTo') draftTo = s; else if (s !== draftTo && !draftTo._gone && !/^(SELECT|OPTION)$/.test(document.activeElement?.tagName || '')) W.selectCharacter?.(draftTo); }

  // ---------------------------------------------------------------- the clock
  const busy = () => !!W.tablefolkMenu?.active || ui.reading || waiting > 0;
  let aim = null, last = performance.now(), slateN = 0, pumpedAt = -1e9, pumping = null;
  let drawn = -1, drawnAt = 0;
  function tick() {
    const t = performance.now(), dt = Math.min(1, (t - last) / 1000); last = t;
    if (started) ui.settle();
    if (!started || ended) { ui.beat(null); return; }
    // no picture, no story: while nothing is drawn (the graphics card gone, a tab behind another) the clock stands
    if (W.TABLEFOLK_FRAMES !== drawn) { drawn = W.TABLEFOLK_FRAMES; drawnAt = t; } else if (W.tablefolkGraphicsLost || t - drawnAt > 1500) return;
    if (W.tablefolkLive?.userPaused) return;
    if (W.tablefolkMenu?.active !== boxSeen) { boxSeen = W.tablefolkMenu?.active; boxAt = t; }
    const still = writing(), talking = busy() || still; if (talking && warp > 1) toggleWait(false); holdTarget();
    // the second evening waits for you: nobody can be expected to find the Captain in half a minute
    const holding = L.n === 2 && L.phase === 'evening' && L.min < 18 * 60 + 21 && !Object.keys(L.told).length && warp === 1;
    const rate = C.PER_SECOND * (talking ? C.TALK_RATE : holding ? .12 : 1) * warp, dm = still || ui.reading ? 0 : dt * rate;
    if (L.phase === 'evening') {
      L.min += dm; work(dm, dt); own.work(dm);
      for (const e of C.EVENTS) if (!L.done[e.id] && L.min >= e.at) happens(e);
      if (L.supperAt != null && !L.done.grace && L.min >= L.supperAt + 3) { L.done.grace = true; sight('grace'); }   // he says it before the meal, whenever that is
      for (const e of C.SIGHTS) if (!L.done[e.id] && L.min >= e.at) { L.done[e.id] = true; sight(e.id); }
      troubles(dm);
      if (warp > 1 && L.min >= warpTo) toggleWait(false); if (warp > 1 && L.egg.where === 'forge' && L.forge.coal < .5 && !L.coalWarned) { L.coalWarned = true; toggleWait(false); ui.toast('The charcoal is nearly gone.'); } else if (L.forge.coal > 1) L.coalWarned = false;
      if (L.min >= C.ARRIVES) { L.min = C.ARRIVES; toggleWait(false); midnight(run).catch(err => { console.error('[dragon]', err); }); }
    } else if (L.phase === 'midnight') L.min += still ? 0 : dt * Math.max(0, C.MIDNIGHT - .05 - L.min) * .022;   // slower and slower: the last minute is never quite there until he is done
    // once started you go on pumping until you walk away, or the fire is out: the hours can pass (T) while you do
    if (pumping) { if (dist(playerPos(), pumping) > .6 || !L.forge.lit || L.phase === 'morning') { pumping = null; } else if (performance.now() - pumpedAt > 1900) { pumpedAt = performance.now(); things.pump(); beatAt = pumpedAt + 950; if (!struck && rhythm > 0) rhythm--; struck = false; } }
    ui.beat(pumping && L.phase === 'evening' && warp === 1 && !busy() && !ui.covered ? { at: beatAt, n: rhythm } : null); if (!pumping || warp > 1) rhythm = 0; forgeAsks();
    if (L.phase !== 'opening') { const pumpers = ['rusk', 'pike'].filter(i => L.jobs[i].bellows && at(i, P.bellows, 1.4)).length + (performance.now() - pumpedAt < 5200 ? 1 + Math.min(1, rhythm * .25) : 0) + (L.sung > L.min ? .25 : 0) + (L.pushed > L.min ? .5 : 0), was = L.forge.heat; C.forgeStep(L, dm, pumpers); L.pumpers = pumpers;
      if (L.egg.where === 'forge' && was < C.WHITE && L.forge.heat >= C.WHITE && !L.saidWhite) { L.saidWhite = true; say('hodge', "White. Look at that. That's *white*."); learn('forge'); } }
    if (L.egg.where !== 'given') { const was = L.egg.warm; L.egg.warm = Math.max(0, Math.min(1, was + C.warmRate(L.egg.where, L.forge.heat, was) * dm)); if (L.egg.where === 'forge') for (const [k, line] of [[.35, 'It has stopped shivering.'], [.6, 'Something in the coals turns over.'], [.97, 'A hairline crack, with light in it. It is ready. Now he only has to ask.']]) if (was < k && L.egg.warm >= k) { ui.caption(line, 4500); things.sound.heart(); } }
    if (L.phase === 'midnight' && api.state.firstPerson && !looking && !drake.onWords && performance.now() - eyeMine > 5000 && drake.pos.x > -17 && byId('dragon') && !byId('dragon')._gone) eye(byId('dragon'), 0, 900);   // nobody looks anywhere else while he walks about
    sky(); people(); squeeze(dt); crateWork(dt); nearby(); names(); mark(); dark(); things.update(L, { player: me(), farthing: byId('farthing'), midge: byId('midge'), pike: byId('pike'), loads, folk: byId, dragon: drake });
    const nx = L.phase === 'evening' && L.n > 1 ? C.next(K, L, { carry: L.egg.where === 'player' }) : { text: '' }; aim = nx.at; goalNow = nx.text || ''; ui.clock(L, K, C, warp, talking || holding, draft() && L.phase === 'evening' ? 'The evening waits while you write. (Enter says it, Esc drops it)' : L.plan === 'own' && L.phase === 'evening' ? 'They are at it. Lend a hand where they work, or hold T: time passes' : nx.text); if ((slateN = (slateN + 1) % 5) === 0) ui.slate(L, C, K, own.rows()); if (slateN === 1 && L.phase === 'evening') keepEvening();
  }
  // The bellows have a beat: E as the ring closes. In time, the fire takes more air than one pair of arms can give it, and Rusk is
  // free to fetch charcoal. Nothing is lost by missing it, and nobody has to.
  let beatAt = 0, struck = false, rhythm = 0, asking = 0;
  let pushedAt = -1e9;
  function push() { pushedAt = performance.now(); const off = Math.abs(performance.now() - beatAt); if (struck) return; struck = true; if (off < 330) { rhythm = Math.min(4, rhythm + 1); things.sound.bellows(); C.pump(L); if (rhythm === 4 && !L.saidBeat) { L.saidBeat = true; say('hodge', 'That\'s it. *That\'s* it. Don\'t think about it.'); } } else rhythm = Math.max(0, rhythm - 1); ui.hit(off < 330); }
  // and a fire that is watched for two hours asks things of the people watching it
  const by = id => at(id, P.forge, 5.5);   // (who is named must be standing there: Rusk sang from the Goose, QA 2026-12-20)
  const ASKS = [
    { id: 'tap', at: .2, text: () => 'Something in the coals has begun to tap. It is tapping in time with the bellows. ' + (by('midge') ? 'Midge looks at you. "It\'s *listening*."' : by('hodge') ? 'Hodge has stopped moving. "It\'s *listening*."' : 'It is listening.'), items: [['sing', 'Sing to it. Any tune.'], ['hush', 'Nobody speak. Let it listen to the fire.']] },
    { id: 'hands', at: .45, text: 'Hodge\'s hands have started. The tongs are rattling on the edge of the hearth. He has seen that you have seen.', if: () => by('hodge'), items: [['tongs', 'Take the tongs from him, and let the bellows wait.'], ['midge', 'Send Midge to hold the other end.'], ['talk', '"You\'ve got the fire. I\'ve got the air."']] },
    { id: 'hot', at: .7, if: () => by('hodge'), text: 'The fire has gone past white into something that hums. Hodge: "That\'s as hot as she\'s ever been. She\'ll take more. I don\'t know that the *chimney* will."', items: [['more', 'Give her more. All of it.'], ['ease', 'Ease off. It has waited this long.']] }];
  function forgeAsks() {
    if (L.phase !== 'evening' || L.egg.where !== 'forge' || asking || busy() || ui.covered || writing() || ui.talkingTo || !inSmithy(playerPos()) || L.min > C.ARRIVES - 4 || L.min < (L.askAfter || 0)) return; const q = ASKS.find(a => L.egg.warm >= a.at && !(L.asks ||= {})[a.id] && (!a.if || a.if())); if (!q) return;
    L.asks[q.id] = true; asking = 1; let took = false; const was = L, words = takes('hodge', t => { asking = 0; if (L === was) forgeDone(forgeWords(q.id, t)); }); toggleWait(false);
    W.tablefolkMenu.open({ id: 'forge_' + q.id, title: 'At the forge', text: clean(typeof q.text === 'function' ? q.text() : q.text), other: true, take: x => { if (forgeElse(q.id, x)) { W.dispatchEvent(new CustomEvent('tablefolk-player-chat', { detail: { agentId: api.state.selected?.id, text: x, claimed: false } })); return true; } const ok = words(x); if (ok) took = true; return ok; }, items: q.items.filter(([id]) => id !== 'midge' || by('midge')).map(([id, label]) => ({ id, label, set: { dm_pick: id } })) }).then(r => { asking = 0; if (L !== was) return; if (r?.item) forgeDone(r.item.id); else if (!took) { if ((L.askedAgain ||= {})[q.id]) return; L.askedAgain[q.id] = true; L.asks[q.id] = false; L.askAfter = L.min + 12; } }).catch(() => { asking = 0; });
  }
  // said to somebody, about something else: the cow is to be moved, whatever Hodge's hands are doing. The question still stands
  const forgeElse = (q, text) => { if (/^\s*\d\s*$/.test(text)) return false; const t = String(text); if (M.errand(t, M.calledBy(t))) return true; const r = M.read(t, {}); return r.asks.some(a => a.job && a.job !== 'hands' && a.job !== 'sit' && !(q === 'hot' && a.job === 'forge')) && !/\b(?:sing|song|tongs|iron|other end|ease|more|quiet)\b/i.test(t); };
  // an answer in your own words: singing is anything that is not a call for silence
  function forgeWords(q, text) {
    const t = ' ' + String(text).toLowerCase() + ' ';
    if (q === 'tap') return /\b(quiet|silen(ce|t)|nobody (speak|talk|move)s?|don't (speak|sing|talk|make a sound)|no singing|stop talking|shh+|just listen|let it listen|hold your breath)\b/.test(t) && !/\b(sing|song|la la|lullaby)\b/.test(t) ? 'hush' : /\b(story|stories|once|tale|tell (it|him|her|them)|i tell)\b/.test(t) && !/\b(sing|song)\b/.test(t) ? 'story' : /\b(sing\w*|song|hum\w*|tune|lullaby|la la|chorus|whistle)\b|\b(\w{2,})\b[ ,!]+\2\b|[♪♫]/.test(t) ? 'sing' : 'words';
    if (q === 'hands') return by('midge') && /\b(midge|somebody|someone)\b/.test(t) ? 'midge' : /\b(take|give me|i'll (hold|do)|let me|pass me|hand me|my hands|i can hold|i have (them|it))\b/.test(t) ? 'tongs' : 'talk';
    return /\b(ease|slow|slower|gently|gentle|careful|enough|stop|less|wait|steady|easy|hold (it|her|back)|no more|don't)\b/.test(t) ? 'ease' : /\b(more|all|everything|go on|keep|burn|yes|hotter|chimney|full|do it|let her)\b/.test(t) ? 'more' : 'ease';
  }
  function forgeDone(a) {
    note('forge choice', a); const warm = k => { L.egg.warm = Math.min(1, L.egg.warm + k); };
    if (a === 'sing') { L.sung = L.min + 45; warm(.03); const r = by('rusk'), h = by('hodge'); if (r) say('rusk', L.crew.rusk ? 'One for the table, and one for the door...' : 'I know one! It\'s about herring!'); ui.caption(`You sing. It is not good singing. ${r ? 'After a line or two Rusk comes in underneath, ' + (h ? 'and Hodge keeps time on the anvil, ' : '') + 'and the' : h ? 'After a line or two Hodge keeps time on the anvil, and the' : 'The'} tapping stops to listen.`, 7000); }
    else if (a === 'story') { L.sung = L.min + 45; warm(.03); ui.caption(`You tell it. ${by('midge') ? 'Midge corrects you, twice. ' : by('hodge') ? 'Hodge pretends that he is not listening. ' : ''}The tapping gets slower, and then it stops, so as not to miss any of it.`, 7000); }
    else if (a === 'words') { L.sung = L.min + 45; warm(.03); ui.caption('You say it to the fire. The tapping stops, the way somebody stops who has been spoken to. Then, once: tap.', 6500); }
    else if (a === 'hush') { warm(.03); ui.caption('Nobody speaks. The bellows breathe. After a while you notice that everybody is breathing with them.', 6000); }
    else if (a === 'tongs') { pumping = null; pumpedAt = -1e9; L.forge.heat = Math.max(.5, L.forge.heat - .2); (L.asks).steady = true; say('hodge', 'There. Like that. Higher. (He puts his hands in his armpits.) You\'d make a smith. You\'d make a bad smith.'); ui.caption('The fire drops a little while you hold the tongs. His hands stop. Then he takes them back.', 6000); }
    else if (a === 'midge') { say('midge', 'I\'m helping! Hodge, I\'m *helping!*'); ui.caption('Midge holds the far end with both hands. The rattling stops. Hodge says nothing at all, very loudly.', 6000); }
    else if (a === 'talk') { L.forge.heat = Math.min(1, L.forge.heat + .1); say('hodge', '(He looks at his hands. He looks at the fire.) That\'s about it, yes. That\'s about all there is to it.'); }
    else if (a === 'more') { warm(.08); L.forge.coal = Math.max(.1, L.forge.coal - 1); things.sound.whoosh(); ui.caption('The whole smithy roars. A slate goes off the roof. Whatever is in there turns right over, and the heap of charcoal sinks by a sack.', 6500); if (L.forge.coal < .6) setTimeout(() => say('hodge', 'Charcoal! Somebody! *Now!*'), 2500); }
    else if (a === 'ease') { L.sung = L.min + 30; say('hodge', 'Aye. Aye, that\'s right. (He lets out a breath he has had since spring.)'); }
  }
  // the next thing under the clock, shown in the world: a small gold mark over it, at the edge of the picture when it is out of view
  function project(x, y, z) { const cam = api.scene.activeCamera, eng = api.scene.getEngine(), vp = cam.viewport.toGlobal(eng.getRenderWidth(), eng.getRenderHeight()), k = eng.getHardwareScalingLevel(), v = B.Vector3.Project(new B.Vector3(x, y, z), B.Matrix.IdentityReadOnly, api.scene.getTransformMatrix(), vp), d = cam.getForwardRay(1).direction, o = cam.globalPosition; return { x: v.x * k, y: v.y * k, front: (x - o.x) * d.x + (y - o.y) * d.y + (z - o.z) * d.z > .2, side: (x - o.x) * d.z - (z - o.z) * d.x }; }
  function mark() {
    const g = typeof aim === 'string' && aim !== 'auntie' ? byId(aim) : null, p = !aim || g?._gone ? null : aim === 'auntie' ? auntie() : g ? g.root.position : typeof aim === 'string' ? null : aim;
    if (!p || ui.covered || busy() || L.phase !== 'evening' || dist(p, playerPos()) < 1.7) { ui.mark(null); return; }
    const f = api.state.terrainTopY || 0, q = project(p.x, f + (g ? 2.25 : 1.5), p.z), w = innerWidth, h = innerHeight, in2 = q.front && q.x > 30 && q.x < w - 30 && q.y > 70 && q.y < h - 190;
    ui.mark(in2 ? { x: q.x, y: q.y, at: 'down' } : { x: q.front ? Math.max(30, Math.min(w - 30, q.x)) : q.side > 0 ? w - 30 : 30, y: q.front ? Math.max(90, Math.min(h - 220, q.y)) : h * .45, at: q.front && q.x > 30 && q.x < w - 30 ? (q.y < h / 2 ? 'up' : 'down') : (q.front ? q.x > w / 2 : q.side > 0) ? 'right' : 'left' });
  }
  // after nine it is night, and looks it: less of the moon's and the sky's light on the grass, so that the lamps count
  let darkAt = 0; function dark() { document.body.classList.toggle('dm-eye', !!api.state.firstPerson); const S = W.tablefolkSky; if (!S?.hemi || darkAt === skyAt) return; darkAt = skyAt; const m = L.min, k = L.phase === 'morning' ? 0 : Math.max(0, Math.min(1, (m - 20 * 60 - 30) / 75)); if (!k) return; S.sun.intensity *= 1 - .5 * k; S.hemi.intensity *= 1 - .42 * k; api.scene.environmentIntensity *= 1 - .6 * k; for (const [o, at, to, w] of [[S.hemi, 'diffuse', [.34, .44, .95], .8], [S.hemi, 'groundColor', [.14, .18, .4], .6], [S.sun, 'diffuse', [.42, .55, 1], .8]]) o[at] = B.Color3.Lerp(o[at], new B.Color3(...to), w * k); }   // moonlight: blue takes the green out of the grass
  // who is who: a name over everyone near enough to speak to or see
  function names() { const cam = api.scene.activeCamera, eng = api.scene.getEngine(), on = !ui.covered && L.phase !== 'opening' && L.phase !== 'morning' && !L.shot && !api.state.firstPerson, vp = cam.viewport.toGlobal(eng.getRenderWidth(), eng.getRenderHeight()), k = eng.getHardwareScalingLevel(), out = []; if (on) for (const id of FOLK) { const g = byId(id); if (!g || g._gone || dist(posOf(g), playerPos()) > 15) continue; const q = g.root.position, v = B.Vector3.Project(new B.Vector3(q.x, q.y - .12, q.z), B.Matrix.IdentityReadOnly, api.scene.getTransformMatrix(), vp); if (v.z > 0 && v.z < 1) out.push([id, T.NAMES[id], v.x * k, v.y * k]); } ui.names(out); for (const [id] of out) if (!K.heard?.[id]) heard(T.NAMES[id]); }
  let skyAt = 0; const sky = () => { if (performance.now() - skyAt > 700 && L.phase !== 'morning') { skyAt = performance.now(); W.tablefolkSky?.setTimeOfDay(L.min / 60); } };
  function toggleWait(on) {
    if (on === false || warp > 1) { warp = 1; W.tablefolkModes?.setSpeed?.(1); return; }
    if (L.phase !== 'evening' || busy()) return; if (writing()) { ui.toast('Finish your sentence first: Enter says it, Esc drops it.'); return; }
    const sure = L.belief.pike >= 2, next = [...C.EVENTS.filter(e => !sure || e.at > C.SUPPER || Object.values(L.told).some(x => x[e.id])).map(e => e.at - 4), ...(L.plan && L.early ? [] : [C.SUPPER - 2]), 21 * 60 - 2, 21 * 60 + 48, 22 * 60 + 28, 23 * 60, 23 * 60 + 28, 23 * 60 + 44].sort((a, b) => a - b).filter(t => t > L.min + 3)[0]; if (!next) return;
    const e = aim && typeof aim === 'object' && !L.plan && L.min < C.SUPPER_ENDS ? aim : null; if (e && dist(playerPos(), e) > 4.5) { const c = api.freeCell(Math.round(e.x), Math.round(e.z), 3); if (c) go(me(), c, .8); }   // waiting is done where it is going to happen
    warp = 6; warpTo = next; W.tablefolkModes?.setSpeed?.(6);
  }

  // ---------------------------------------------------------------- work: hauling, the bolt
  const at = (id, p, r) => { const g = byId(id); return !!g && !g._gone && dist(posOf(g), p) <= r; };
  function work(dm) {
    for (const id of ['pike', 'hodge', 'rusk', 'farthing']) if (L.jobs[id].water || L.jobs[id].coal) carryWork(id, dm);
    if (L.jobs.hodge.forge && !L.forge.lit && L.forge.coal > 0 && at('hodge', P.forgeHodge, 1.5)) { L.forge.lit = true; L.forge.heat = Math.max(.2, L.forge.heat); things.sound.whoosh(); say('hodge', 'There. She\'s lit. Air! Somebody give her *air!*'); }
    if (L.jobs.hodge.forge && L.forge.lit) things.hammer();
    const a = auntie(), you = dist(playerPos(), a) < 3.4;
    if (L.haul < 1) {
      const hands = ['pike', 'hodge', 'rusk'].filter(id => L.jobs[id].haul && at(id, a, 3.6)), n = hands.length + (you && hands.length ? 1 : 0);
      L.haulers = n;
      if (hands.length && L.sheets && !L.saidSheets && you) { L.saidSheets = true; say(hands[0], 'The washing. Somebody take the washing off her first.'); }
      if (L.cow || L.stuck) { /* nobody is going anywhere */ }
      else if (!L.sheets && n && C.haulRate(n)) { if (L.haul < .45 && L.haul + C.haulRate(n) * dm >= .45) { L.stuck = 3; L.stuckFor = 0; things.sound.thump(.6); say(hands[0], { pike: 'Stop, stop. Wheel\'s in a rut. Somebody get behind her.', hodge: 'Wheel\'s stuck. Course it is.', rusk: 'She\'s sat down! Auntie\'s sat down!' }[hands[0]]); } L.haul = Math.min(1, L.haul + C.haulRate(n) * dm); things.creak(); if (L.haul >= 1) { const g = hands[0]; say(g, { pike: 'There. Right there. She can see the whole road from there.', hodge: 'There. Nobody move her. Nobody move *me*.', rusk: 'We did it! We moved a war!' }[g]); ui.toast('Auntie is on the green.'); for (const id of ['pike', 'hodge', 'rusk']) L.jobs[id].haul = false; } }
      if (L.sheets && hands.length) { L.sheetsFor = (L.sheetsFor || 0) + dm; if (L.sheetsFor > 22) { L.sheets = false; say(hands[0], 'I\'ll do it, then. (The washing goes on the fence.)'); ui.slate(L, C, K); } }
      if (n === 1 && you && !L.saidOne) { L.saidOne = true; say(hands[0], "Two can drag her. Three can drag her *well*. One can't."); }
    }
    const made = L.bolts.straight + L.bolts.bent;
    if (L.jobs.hodge.bolt && made < 2 && at('hodge', P.smithy, 1.6)) {
      const helped = L.key.hodge && (dist(playerPos(), P.smithy) < 3 || at('midge', P.smithy, 2.6)); L.boltHelped = helped;
      if (L.key.hodge && !helped) { if (!L.saidHold && performance.now() - (L.boltAt || 0) > 9000) { L.saidHold = true; say('hodge', 'I need somebody to hold the iron.'); } }
      else { L.boltAt = performance.now(); L.boltWork += C.boltRate(helped) * dm; things.forge(true); things.hammer();
        if (L.boltWork >= 1) { L.boltWork = 0; (K.stats.bolts ||= 0); K.stats.bolts++; L.bolts[helped ? 'straight' : 'bent']++; things.bolts(L.bolts); if (helped) learn('straight');
          say('hodge', helped ? (L.bolts.straight > 1 ? 'Two. Two straight ones. Don\'t say anything.' : "It's straight. Look at it. Don't look at it. It's *straight*.") : 'It goes round corners, that one. I said it might.'); } }
    } else if (!(L.min > 21 * 60 && L.min < 21 * 60 + 10) && !L.forge.lit) things.forge(false);
  }
  function crateWork(dt) {
    const f = byId('farthing');
    // he walks after his crate: he says so, now and then, and what he wants done with it (players followed by him never learned it)
    if (L.phase === 'evening' && L.crate === 'player' && !L.crateKept && f && !f._gone && !ui.talkingTo && !W.tablefolkMenu?.active && !writing() && dist(posOf(f), playerPos()) < 5 && performance.now() > (L.nagAt ||= performance.now() + 9000)) { L.nagAt = performance.now() + 40000; const k = (L.nags = (L.nags || 0) + 1); say(f, L.n <= 2 ? ['(He looks at the crate on your back.) My cheese, I think? Do set it down for me. Talk to me and say so. I pay on delivery.', '(Still the crate.) Whenever you are ready, porter. Just hand it over. Three gold.', 'The crate. Please.'][Math.min(k, 3) - 1] : ['My crate, porter. Hand it over, and you are paid and free.', 'The crate. Please. Before somebody looks inside.'][Math.min(k, 2) - 1]); }
    if (L.crate === 'farthing' && f && !f.turnMove && dist(posOf(f), C.HIDES[C.hideFor(L.n)]) < 1.7) { L.crate = 'hidden'; things.hideAt(C.hideFor(L.n)); note('hidden', C.hideFor(L.n)); }
    // where you stop with the crate on your back, he will stop
    if (L.crate === 'player' && L.phase === 'evening') { const p = playerPos(), s = L._stop ||= { x: p.x, z: p.z, t: 0 }; if (dist(p, s) < .6) { s.t += dt; if (s.t > 3 && !s.kept && p.z < 11) { s.kept = true; L.stops.push({ x: p.x, z: p.z }); } } else L._stop = { x: p.x, z: p.z, t: 0 }; }
  }

  // ---------------------------------------------------------------- what happens every evening
  function happens(e) {
    L.done[e.id] = true; note('event', e.id);
    // nothing happens by itself: whoever does it every evening has to be there to do it, and not at work on something else
    const by = { tray: ['rusk', P.gooseBar, 8], rope: ['midge', P.bellTower, 5], forge: ['hodge', P.smithyBack, 5], plate: ['rusk', P.backDoor, 5] }[e.id];
    if (by && !at(...by)) { note('event not', e.id); const near2 = dist(playerPos(), e.loc) < 9; if (e.id === 'tray') { if (near2) ui.caption('Twenty-five past six. No mugs break. Rusk is not there to drop them.', 4200); } else if (e.id === 'rope') ui.caption('Twenty past seven. The bell rope does not break. Midge is not on it.', 4600); else if (near2 && e.id === 'forge' && !L.forge.lit) ui.caption('Ten past nine. The forge does not go out. Nobody has lit it.', 4200); return; }
    const d = dist(playerPos(), e.loc), saw = d < 11 || e.loud || (e.id !== 'rope' && inGoose(e.loc) && inGoose(playerPos()));
    if (saw) { if (!K.preds[e.id]) { K.preds[e.id] = true; ui.learned(`${C.fmt(e.at)}. ${e.note}`); L.learned.push('pred_' + e.id); save(); } }
    if (e.id === 'tray') { things.mugs(posOf(byId('rusk') || me())); if (saw) { say('rusk', 'Four! And the fifth one *bounced*.');
      if (L.n >= 4 && at('farthing', P.gooseIn, 5)) { learn('farthingOdd'); ui.caption('Mr. Farthing puts out a hand and catches the fifth mug, without looking up from his soup.', 5000); } } }
    if (!saw && ['tray', 'cow'].includes(e.id)) {   // too far to see, not too far to hear: nobody should find out later that it has been
      if (e.id === 'tray') { things.mugs(posOf(byId('rusk') || me())); things.sound.clink?.(true); ui.caption('From the Goose, across the green: a crash. Four mugs, by the sound of it. Then one that goes on bouncing.', 5200); }
      else { things.sound.moo(); ui.caption(inGoose(posOf(byId('rusk'))) ? 'From the Goose: a moo, *indoors*. Then Rusk: "Not in the *front!*"' : 'From the Goose: a moo, *indoors*. Nobody is there to say anything about it.', 5000); }
      if (!K.preds[e.id]) { K.preds[e.id] = true; ui.learned(`${C.fmt(e.at)}. ${e.note}`); L.learned.push('pred_' + e.id); save(); }
    }
    if (e.id === 'cow' && saw) { things.sound.moo(); ui.caption('A cow walks in at the front door.', 3500); if (inGoose(posOf(byId('rusk')))) say('rusk', 'Bishop! Not in the *front!*'); }
    if (e.id === 'rope') { things.sound.bell(.8, true); ui.caption('The bell rings once, and breaks off.', 3500); if (d < 11) say('midge', "It was like that. It was like that when I *got* here."); }
    if (e.id === 'forge' && !(L.jobs.hodge.bolt && L.key.hodge) && !L.jobs.hodge.forge) { things.forge(false); if (saw) { ui.caption("Hodge's forge goes out. There is swearing. He sits down and looks at his hands.", 4500); learn('hands'); } }
    if (e.id === 'plate' && saw && at('rusk', P.backDoor, 5)) { ui.caption('Rusk puts a plate by the back door, and looks to see if anybody saw.', 4500); learn('supper'); say('rusk', "For the cat."); }
    const who = C.cameTrue(L, e.id);
    who.forEach((id, i) => setTimeout(() => { if (L.phase !== 'evening') return; const b = L.belief[id], line = T.TRUE_LINES[id][Math.min(b - 1, T.TRUE_LINES[id].length - 1)] || '...'; const g = byId(id), near = g && dist(posOf(g), playerPos()) < 13, word = id === 'pike' && b >= 2 && !K.secrets.pike; if (near) { say(id, line); if (word) setTimeout(() => { if (L.phase !== 'evening') return; say('pike', T.MARROW); marrow(); }, 3800); } else (L.pendingLine ||= {})[id] = word ? line + ' ' + T.MARROW : line; ui.belief(T.NAMES[id], b); }, 1800 + i * 1800));
  }

  let coldNext = 0;
  const marrow = () => { if (K.secrets.pike) return; K.secrets.pike = true; learn('secret_pike'); under('pike', T.MARROW, 8000); save(); };
  // what there is to see after dark, and what goes wrong with a plan: every one is said aloud, and can be put right
  function sight(id) {
    const p = playerPos(), working = L.plan && L.phase === 'evening';
    if (id === 'grace' && taproom(p) && !W.tablefolkMenu?.active) { say('rusk', 'One for the table and one for the door, and one for Marigold, up on the moor.'); ui.caption('Rusk says the family grace. He has always supposed that Marigold was a cow.', 5000); learn('grace'); }
    if (id === 'search') {
      if (K.awake.midge && !K.seen.road && L.egg.where !== 'player' && L.egg.where !== 'hearth' && L.egg.where !== 'forge' && (L.crate === 'hidden' || L.crate === 'open')) { L.midgeRoad = 'going'; note('midge road'); }
      else if (L.belief.pike >= 1 && !L.pikeKnows) { L.pikeLooks = L.min + 35; say('pike', 'Midge! ...Has anybody seen Midge?'); ui.caption('Captain Pike has stopped work. She is looking for Midge. Tell her where Midge will be.', 5000); }
    }
    if (id === 'cowway' && working) { L.cow = L.plan === 'water' ? { x: -1, z: 5 } : L.plan === 'fight' && L.haul < 1 ? { x: auntie().x - 2, z: auntie().z + 1 } : { x: -9, z: 3 }; L.cowFor = 0; setTimeout(() => { if (!L.cow) return; things.sound.moo(); ui.caption('Bishop the cow has come to see what everyone is doing. She is standing exactly in the way.', 4500); }, 2500); }
    if (id === 'dog') { L.dogSits = true; setTimeout(() => ui.caption('The Captain\'s dog has sat down facing south, and will not move.', 4500), 1500); }
    if (id === 'frogs') { things.ambience(false); ui.caption('The frogs stop.', 4000); if (L.egg.where === 'forge' && !L.jobs.pike.gate) say('pike', 'If I see him, I\'m ringing that bell.'); }
  }
  const COMES = { farthing: ['I was just on my way. (He was. The other way.)', 'One is *sent* for. How very like home.'], rusk: ['Coming! I\'m coming! Is it bad?'], hodge: ['What\'s on fire? ...Is anything on fire?'], pike: ['Somebody wanted me. This had better be a list.'], midge: ['I was coming *anyway*.'] };
  function errands() {
    for (const id of Object.keys(L.errand || {})) { const e = L.errand[id], g = byId(id); if (!g || g._gone || L.min > e.until) { delete L.errand[id]; continue; }
      if (e.what === 'tongs') { if (L.tongs) { delete L.errand[id]; continue; } if (e.leg === 'go' && at(id, P.tongs, 2.3)) { e.leg = 'back'; e.has = true; api.sound('pickup'); } else if (e.leg === 'back' && at(id, playerPos(), 2.6)) { delete L.errand[id]; L.tongs = true; api.sound('pickup'); say(id, { midge: 'Tongs. He said he minds. He said "mind my tongs".', rusk: 'Here! They\'re still warm! No, that\'s me.', pike: 'One pair of tongs. I\'ve signed for them.' }[id] || 'Here.'); ui.toast('Smithy tongs. They would open most things.'); } continue; }
      if (e.what === 'cow') { if (!L.cow) { delete L.errand[id]; continue; } if (at(id, posOf(byId('bishop')), 2.4)) { delete L.errand[id]; L.cow = null; things.sound.moo(); say(id, { midge: 'Please, Bishop. ...*See?*', hodge: 'There. She only wanted asking.', rusk: 'Off she goes! Mind the beans!', pike: 'And stay moved.' }[id] || 'There.'); } continue; }
      const w = byId(e.whom); if (!w) { delete L.errand[id]; continue; }
      if (e.leg === 'go') { if (w._gone && at(id, { x: 1, z: 13 }, 2.4)) { w._gone = false; w.root.setEnabled(true); put(w, api.freeCell(1, 14, 2) || { x: 1, z: 14 }); }
        if (!w._gone && at(id, posOf(w), 2.6)) { e.leg = 'back'; const fire = e.whom === 'hodge' && L.forge.lit && L.jobs.hodge.forge; if (fire) { say('hodge', 'I\'ve a fire on. Whoever wants me can come *here*.'); delete L.errand[id]; continue; } (L.along ||= {})[e.whom] = { at: e.to, to: 'green', until: L.min + 90 }; delete L.errand[e.whom]; say(e.whom, COMES[e.whom][count('comes_' + e.whom) % COMES[e.whom].length]); } }
      else if (at(id, e.to, 2.4)) { delete L.errand[id]; if (at(e.whom, e.to, 6)) say(id, { pike: `${T.NAMES[e.whom]}. As ordered.`, midge: 'I got him. I mean them. I got *somebody*.', rusk: 'Here we are! Here we both are!' }[id] || 'Here.'); } }
  }
  function troubles(dm) {
    errands();
    if (L.cow && (L.cowFor += dm) > 30) { L.cow = null; ui.caption('Bishop loses interest and wanders off.', 3000); }
    if (L.stuck && (L.stuckFor += dm) > 35) { L.stuck = 0; ui.caption('They get the wheel out at last.', 3000); }
    if (L.pikeLooks && !L.pikeKnows && byId('midge') && !byId('midge')._gone && at('pike', posOf(byId('midge')), 4)) { L.pikeLooks = 0; L.pikeKnows = true; say('pike', 'There you are. *Stay* where I can see you.'); ui.caption('Captain Pike has found Midge. She goes back to work.', 4000); }   // (she looked for a child who stood two steps from her)
    if (L.pikeLooks && (L.pikeKnows || L.min > L.pikeLooks)) L.pikeLooks = 0;
    if (L.plan === 'hatch' && !L.forge.lit && L.min > 20 * 60 + 50 && warp === 1 && !busy() && !writing() && inSmithy(playerPos()) && L.min > (L.coldAt || 0) && performance.now() > coldNext) { const k = L.cold = (L.cold || 0) + 1, l = [...T.COLD.slice(k - 1), ...T.COLD].find(([id]) => byId(id) && !byId(id)._gone && dist(posOf(byId(id)), playerPos()) < 7); L.coldAt = L.min + 11; coldNext = performance.now() + 11000; if (l) say(...l); }
    // supper ends when it is over: whoever said yes is already on the way to the door
    if (L.plan && L.spoke && L.min > (L.supperAt ?? C.SUPPER) + 8 && !L.supperOver) L.supperOver = true;
    if (!L.plan && !L.ownPlan && L.min > C.SUPPER_ENDS + 5 && L.belief.pike >= 2 && (K.awake.pike || L.asked && Object.keys(L.asked).length || K.facts.coldGift)) { if (at('pike', playerPos(), 9) && !busy() && !writing()) { L.ownPlan = true; say('pike', 'He\'ll be here at midnight, and there\'s nothing on my slate. Say what we\'re doing, and I\'ll do it.'); } }   // whoever has felt it move does not get the siege engine out by herself
    else if (!L.plan && !L.ownPlan && L.min > C.SUPPER_ENDS + 5 && L.belief.pike >= 2) { L.ownPlan = true; G.plan('fight', 'pike'); for (const id of ['rusk', 'hodge', 'midge']) if (C.willJoin(L, id, 'fight', { supper: true, keep: K }).yes) G.enlist(id); say('pike', 'Nobody\'s got a plan? Right. *I* have.'); ui.caption('Captain Pike is getting Auntie out, with or without you.', 5000); }
    // the Captain tells Hodge herself: belief walks about on its own legs
    if (L.min > 19 * 60 + 26 && L.min < 19 * 60 + 52 && L.belief.pike >= 2 && !L.pikeTold && at('pike', posOf(byId('hodge')), 2.6)) { L.pikeTold = true; if (L.belief.hodge < 2) { L.belief.hodge++; say('pike', 'Hodge. The porter\'s been right twice. Come to supper.'); setTimeout(() => say('hodge', 'Twice? ...Hm.'), 2600); ui.belief('Hodge', L.belief.hodge); } }
    // Rusk and the dark
    const r = byId('rusk'); if (L.crew.rusk && !L.key.rusk && !L.ruskHid && L.min > 21 * 60 + 45 && r && !supperTime()) { const p = posOf(r), company = dist(p, playerPos()) < 7 || ['pike', 'hodge'].some(o => at(o, p, 5)); L.ruskAlone = company ? 0 : (L.ruskAlone || 0) + dm; if (L.ruskAlone > 12) { L.ruskHid = true; (K.stats.ran ||= 0); K.stats.ran++; say('rusk', 'I\'ll just check on the herring!'); ui.caption('Rusk has gone indoors. He does not like the dark on his own.', 4500); } }
    // Midge, the evening after she first remembers: she takes it back to him herself
    if (L.midgeRoad === 'going' && at('midge', C.HIDES[C.hideFor(L.n)], 2)) { L.midgeRoad = 'road'; L.crate = 'open'; L.egg.where = 'midge'; L.egg.warm = Math.min(L.egg.warm, .1); things.open(C.HIDES[C.hideFor(L.n)]); if (L.belief.pike >= 1 || L.plan) { L.pikeKnows = false; L.pikeLooks = 24 * 60; } say('pike', 'Midge isn\'t at home. She isn\'t *anywhere*.'); ui.caption('There is a small lantern going up the south road.', 6000); things.lantern(true); }
    if (L.egg.where === 'midge' && !L.foundMidge && byId('midge') && dist(posOf(byId('midge')), playerPos()) < 4) L.foundMidge = true;
    if (L.midgeRoad === 'back') { L.midgeRoad = 'done'; L.pikeLooks = 0; K.seen.road = true; save(); things.lantern(false); }
    // Mr. Farthing, when an egg lies by the fire and nobody is looking
    if (!L.thief && L.n >= 3 && !L.farthingIn && L.egg.where === 'hearth' && L.min > 22 * 60 + 15 && byId('farthing') && !byId('farthing')._gone) { L.thief = 'going'; ui.caption('Mr. Farthing has put down his spoon. He is looking at the fire.', 4500); }
    if (L.thief === 'going') { if (L.egg.where !== 'hearth') L.thief = 'shy'; else if (at('farthing', P.hearth, 2.1)) { if (dist(playerPos(), P.hearth) < 5) { L.thief = 'shy'; say('farthing', 'I was only warming my hands.'); } else { L.thief = 'run'; L.egg.where = 'farthing'; say('midge', 'He\'s got it! He\'s GOT it!'); ui.caption('Mr. Farthing is walking out of the Goose with his coat round something. Stop him before he reaches the road.', 6000); } } }
  }

  // ---------------------------------------------------------------- speech
  // a brain that can carry a character's own answers (agency 'middle' or 'strong'): what code cannot place goes to it, in character,
  // with what that person knows, and no prepared "say that again" (the owner, Qwen 4 on OpenRouter, 2026-12-20)
  const capable = () => brain() && /^(middle|strong)$/.test(own.level());
  const brain = () => { try { return !!W.tablefolk?.brainReady?.() && W.tablefolkBrainInfo?.()?.engine !== 'none' && !new URLSearchParams(location.search).has('art') && !!W.tablefolkLLM; } catch { return false; } };
  const clean = t => String(t).replace(/\*/g, '');
  const aloud = t => clean(t).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();   // "(He looks round.)" is shown, not spoken
  function say(id, line) { const g = typeof id === 'string' ? byId(id) : id; if (!g || !line || g._gone) return; g._said = []; for (const b of api.state.bubbles || []) if (b.agent === g || ui.talkingTo === 'supper') { b.ttl = 0; b.waitVoice = false; } const sp = aloud(line); try { if (sp) api.say(g, sp, true); else W.showSpeechBubble?.(g, clean(line)); } catch (e) { console.warn('[dragon] say', e); } heard(line); if (FOLK.includes(g.id) && dist(posOf(g), playerPos()) < 16) lastSpoke = { id: g.id, at: performance.now() }; if (dist(posOf(g), playerPos()) < 16) ui.line(T.NAMES[g.id] || cap(g.id), line); if (dist(posOf(g), playerPos()) < 8 && L.phase !== 'morning' && !(L.phase === 'midnight' && drake.onWords)) eye(g); note('say', g.id, line); if (/who's (?:on the bellows|pumping)|i want air|on the bellows\?/i.test(line)) L.openQ = { who: g.id, q: 'bellows', at: L.min }; }
  // the same words once on the screen, not three times: under the picture only what the bubble cannot show (a gesture, somebody out of view)
  const under = (id, line, ms = 4200) => { const g = byId(id), q = g && project(g.root.position.x, (api.state.terrainTopY || 0) + 1.6, g.root.position.z), seen = q && q.front && q.x > 20 && q.x < innerWidth - 20 && q.y > 70 && q.y < innerHeight - 60 && !(api.state.firstPerson && dist(posOf(g), playerPos()) > 9); if (!seen || /\(/.test(line)) ui.caption(`${T.NAMES[id]}: ${clean(line)}`, ms, true); };
  async function model(sys, user, max = 60, { messages = null, temperature = .8, ms = 7000 } = {}) {
    try { const call = W.tablefolkLLM.chat.completions.create({ messages: messages || [{ role: 'system', content: sys }, { role: 'user', content: user }], max_tokens: max, temperature, agentId: 'dragon', thinking: false, priority: 3 });
      const out = await Promise.race([call, sleep(ms).then(() => null)]); if (messages) return String(out?.choices?.[0]?.message?.content || ''); let t = C.unstage(out?.choices?.[0]?.message?.content).split('\n').map(s => s.trim()).filter(Boolean)[0] || '';
      t = t.replace(/([,.?!]?)["”]\s*(I|he|she|they) \w+[^"“]*["“]?/g, (_, p) => (/[?!]/.test(p) ? p : '.') + ' ').replace(/^(\w+\s*:|say\(|")+/i, '').replace(/["')]+\s*$/, '').replace(/^["“]|["”]$/g, '').trim(); note('model', t.slice(0, 120)); return t.length > 2 ? t.slice(0, 220) : null;
    } catch (e) { console.warn('[dragon] model', e); return null; }
  }
  // who they are, and only what they know now (a secret the model has not been given cannot slip out)
  function who(id) {
    const b = L.belief[id], know = [];
    if (b === 0) know.push('You do not believe in any dragon. Nothing ever happens here.'); if (b === 1) know.push('This porter said something would happen and it did. You are a little uneasy.'); if (b >= 2) know.push('You believe the porter: a dragon will come at midnight and burn the village unless you all stop it.');
    if (id === 'hodge' && L.key.hodge) know.push('Your hands shake, and the porter knows it and is being kind about it.');
    if (id === 'farthing') know.push(K.facts.farthing ? 'You remember every evening, and so does the porter. You stole an egg and you are ashamed.' : 'You are hiding something about the crate and you will not say what.');
    know.push(L.egg.where === 'crate' ? 'The crate the porter came with is nailed shut. Nobody has seen inside it: you do not know what is in it, and you never say what is in it.' : ''); know.push('Marigold is a name in Rusk\'s family grace; people suppose she was a cow.');
    if (id === 'midge') know.push('You hide under tables and see where people put things.');
    const jobs = Object.keys(L.jobs[id] || {}).filter(j => L.jobs[id][j]).map(j => ({ haul: 'haul the siege engine', aim: 'aim the siege engine at midnight', wind: 'wind the siege engine', bolt: 'forge a bolt', count: 'count heads in the watch house', hands: 'hold the iron for Hodge', water: 'carry water and soak the houses', fill: 'fill buckets at the well', forge: 'keep the forge white hot', bellows: 'pump the bellows', coal: 'fetch charcoal', gate: 'meet the dragon with a lantern and no sword', sit: 'sit with the egg', tend: 'keep the fire in the inn', mind: 'watch the fire in the inn' }[j])).filter(Boolean); if (jobs.length) know.push('You have promised to ' + jobs.join(' and ') + '.'); if (own.on) know.push(own.knows(id));
    return `${api.getBrainConfig(id)?.personality || ''} ${T.VOICE[id][0]} You talk like this: ${T.VOICE[id][1].map(s => `"${s}"`).join(' ')} It is ${C.fmt(L.min)} on a Thursday evening in the village of Cold Supper. ${know.join(' ')} Answer the porter in one or two short, dry, funny sentences. Speak as yourself, plain words only. Do not repeat those examples. Never promise to do anything new. Never give advice about the egg, the fire or the dragon, and never invent facts about them.`;
  }
  // a model's line that is out of character, or advice it cannot know: the written ones are better
  const flat = (id, s) => /\b(crates?|box(es)?|cheeses?|crackers?)\b/i.test(s) && /\b(just|only|full|nothing|stale|zero|empty|inside|it's|it is|there's|there are)\b/i.test(s) || /\bmarigold\b/i.test(s) && !/\bcow\b/i.test(s) || id === 'hodge' && /\b(the|a|our) (black)?smith\b/i.test(s) || /\b(egg|forge|bellows|charcoal|steady|glow|temperature|embers?|hatch\w*|incubat\w*)\b/i.test(s) && !L.key[id] || /\b(as an ai|language model|friend[.!]$|adventurer|traveler)\b/i.test(s) || T.VOICE[id][1].some(v => C2(s).includes(C2(v)) || C2(s).startsWith(C2(v).slice(0, 18))) || s.split(/\s+/).length < 3;
  const C2 = s => String(s).toLowerCase().replace(/[^a-z]+/g, '');
  async function freeTalk(id, text, quietly = false) {
    const g = byId(id); let line = null;
    if (brain()) line = await model(who(id) + (T.REQUEST.test(text) ? ' The porter is asking you to do something. You will NOT do it. Say no, and give your own small, funny reason.' : ''), `The porter says to you: "${String(text).slice(0, 240)}"`);
    // a model says "I'll fetch the sacks" and stands there: only code gives work, so a promise in small talk is not said
    if (line) { const keep = line.split(/(?<=[.!?])\s+/).filter(s => !(T.PROMISE.test(s) && !T.HARMLESS.test(s))).join(' '); if (keep !== line) { note('promise cut', line); line = keep || T.NOTHING_DONE[id] || null; } }
    if (line && flat(id, line)) { note('flat', line); line = null; }
    if (!line) { const s = [...(T.VOICE[id]?.[1] || []), ...(T.SHRUG[id] || ['...'])]; line = s[count('shrug_' + id) % s.length]; }
    if (!quietly) say(g, line);
    return line;
  }

  // ---------------------------------------------------------------- talking: menus over the rules
  const count = k => { countOf[k] = (countOf[k] || 0) + 1; return countOf[k] - 1; };
  const coming = {}; const G = {
    ask: (id, a) => M.ask(G, id, a),
    get L() { return L; }, get K() { return K; },
    enlist(id) { if (!L.plan) return; C.join(L, id, L.plan); note('join', id, L.plan); ui.slate(L, C, K); },
    plan(p, by) { const same = L.plan === p; if (!same) { C.setPlan(L, p); for (const k of Object.keys(loads)) delete loads[k]; } if (by) C.join(L, by, p); for (const id of FOLK) if (L.pledge?.[id] === p && !L.crew[id]) { C.join(L, id, p); delete L.pledge[id]; note('pledge kept', id, p); if (id !== by) setTimeout(() => { if (L.plan === p) ui.toast(`${T.NAMES[id]} said yes before, and comes.`); }, 2500); } L.slate = true; K.lastPlan = p; if (p === 'fight') learn('slate'); note('plan', p); ui.slate(L, C, K); save(); },
    unplan() { C.setPlan(L, null); for (const k of Object.keys(loads)) delete loads[k]; ui.slate(L, C, K); },
    player: { get egg() { return L.egg.where === 'player'; }, get crate() { return L.crate === 'player'; } },
    aloneWith: id => FOLK.every(o => o === id || o === 'midge' || !byId(o) || byId(o)._gone || dist(posOf(byId(o)), posOf(byId(id))) > 4.5),   // Midge does not count: it was she who told you
    learn, count, reveal: () => things.reveal(true), assign(id, job) { L.jobs[id][job] = true; note('job', id, job); ui.slate(L, C, K); },
    assigned(id, job) { delete loads[id]; note('job', id, job); ui.slate(L, C, K); },
    // Pike believes: nobody need stand about for the cow. Supper is when the Captain says it is
    early() {
      const was = L; ui.talkingTo = null; setTimeout(async () => {
        await quiet(); if (L !== was || L.phase !== 'evening') return; W.tablefolkMenu?.close?.(); ui.talkingTo = null; await ui.white(true); if (L !== was) return;
        L.min += 4; L.supperAt = L.min; L.early = true;   // early, by the clock too: the hours it wins are what it is for (QA 2026-12-20: called at 18:22, it came at 20:04)
        if (L.crate === 'farthing') { L.crate = 'hidden'; things.hideAt(C.hideFor(L.n)); }
        for (const id of Object.keys(SEAT)) { const g = byId(id); if (g && !g._gone) put(g, SEAT[id], [1, 0]); } put(me(), { x: 11, z: 3 }, [-1, 0]); if (api.state.firstPerson) { api.state.fpYaw = Math.PI / 2; api.state.fpPitch = 0; }
        await ui.white(false); ui.caption('Two strokes on the watch-house triangle. They come, grumbling. It is the first time supper has ever been early.', 5500);
      }, 2600);
    },
    // who came along when a plan began, or changed
    began(p, by, was, came) { note('began', p, by, came.join()); const was2 = L; setTimeout(() => { if (L === was2 && L.plan === p && L.phase === 'evening') ui.plan(C.planName(K, p), C.planDoes(K, p), 1 + came.length); }, 6500); if (came.length) setTimeout(() => { if (L === was2 && L.plan === p) ui.caption(`${came.map(i => T.NAMES[i]).join(' and ')} ${came.length > 1 ? 'come' : 'comes'} too.`, 3600); }, 4500); },
    relayed(id, line) { const was = L; setTimeout(() => { if (L === was && L.phase === 'evening') say(id, line); }, 2600); return true; },
    relay(from, to, a) { const g = byId(to), p = a.plan === 'warm' || !a.plan ? L.plan || 'hatch' : a.plan; if (!g || g._gone) return `${T.NAMES[to]}'s gone.`; const ok = from !== to && (L.plan === p && L.crew[to] || C.willJoin(L, to, p, { supper: from === 'pike' || L.belief.pike >= 2, keep: K }).yes), was = L; if (ok) { if (L.plan !== p) (L.pledge ||= {})[to] = p; const line = M.ask(G, to, { ...a, plan: a.job === 'hands' ? a.plan : p }); if (dist(posOf(g), playerPos()) < 14) setTimeout(() => { if (L === was && L.phase === 'evening') { say(to, line); eye(g); } }, 3200); else ui.toast(`${T.NAMES[to]} is on the way.`); } return M.relayLine(G, from, to, a, ok); },
    whereis(id, who) { const g = byId(who), p = g && placeOf(posOf(g)); return !g || g._gone ? 'Gone. I don\'t know where.' : dist(posOf(g), posOf(byId(id))) < 5 ? ({ midge: `Right *there*. Look.` }[id] || 'There. You could touch them.') : { pike: `${cap(p)}. I keep track.`, hodge: `${cap(p)}, last I looked. I don't look much.`, rusk: `${cap(p)}, I should think!`, farthing: `${cap(p)}, I believe.`, midge: `${cap(p)}. I always know.` }[id]; },
    giveCrate() { L.crate = 'farthing'; note('crate given'); },
    // along with you, or to a place; sent for somebody, for the tongs, or to the cow
    come(id, to = null) { (L.along ||= {})[id] = { to, until: L.min + (to ? 40 : 60), fresh: true }; delete (L.errand ||= {})[id]; note('along', id, to); },
    send(id, e) { const p = playerPos(); (L.errand ||= {})[id] = { ...e, to: e.to ? spotAt(e.to) : { x: Math.round(p.x), z: Math.round(p.z) }, leg: 'go', until: L.min + 75 }; delete L.along?.[id]; note('sent', id, JSON.stringify(e)); },
    near: (id, who) => { const a = byId(id), b = byId(who); return !!a && !!b && !b._gone && dist(posOf(a), posOf(b)) < 4.5 && dist(posOf(b), playerPos()) < 6; },
    open() { const was = L; setTimeout(() => { if (L === was && L.crate === 'player' && L.tongs) openCrate(playerPos()); }, 1600); },
    pump() { const was = L; go(me(), [[1, 1], [0, 1], [1, 2], [1, 0]].map(([a, b]) => ({ x: P.bellows.x + a, z: P.bellows.z + b })).find(c => W.cellPassable?.(c.x, c.z, me()) !== false && !FOLK.some(i => at(i, c, .8))) || { x: P.bellows.x + 1, z: P.bellows.z + 1 }, .3); (async () => { for (let i = 0; i < 25 && L === was && me().turnMove; i++) await sleep(150); if (L !== was || !L.forge.lit) return; W.tablefolkMenu?.close?.(); const q = playerPos(); pumping = { x: q.x, z: q.z }; pumpedAt = performance.now(); things.pump(); })(); },
    eggBy: id => { const e = eggSpot(); return !!e && /^(open|hearth)$/.test(L.egg.where) && dist(e, posOf(byId(id))) < 7.5; },
    touch(id) { const g0 = byId(id), p0 = L.egg.where === 'player' ? playerPos() : eggSpot() || playerPos(); if (g0 && dist(posOf(g0), p0) > 1.5) { stop(g0); const c = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(([x, z]) => ({ x: Math.round(p0.x) + x, z: Math.round(p0.z) + z })).filter(c => W.cellPassable?.(c.x, c.z, g0) !== false && !W.occupantAt(c.x, c.z, g0)).sort((a, b) => dist(a, posOf(g0)) - dist(b, posOf(g0)))[0]; if (c) { coming[id] = performance.now() + 2500 + dist(posOf(g0), c) * 450; talkAt[id] = coming[id] + 1500; go(g0, c, .2); } }   // a hand on it is a hand on it: they come to you
      (L.touched ||= {})[id] = true; K.awake[id] = true; if (L.belief[id] != null) { L.belief[id] = 3; L.key[id] = true; } learn('egg'); learn('touch'); if (id === 'rusk') L.key.rusk = true; save(); things.sound.heart(); ui.toast(`${T.NAMES[id]} will remember tonight.`);
      const times = (K.touches ||= {})[id] = (K.touches[id] ?? (K.last?.touched?.includes(id) ? 1 : 0)) + 1; save(); if (times > 1) return M.TOUCHED_AGAIN[id][(times - 2) % M.TOUCHED_AGAIN[id].length];
      return { pike: '(She takes her glove off. She puts her hand flat on it and goes very still.) ...It\'s got a pulse. Why has it got a *pulse?*', hodge: '(His hand stops shaking.) Huh. (He takes it away, and it starts again. He puts it back.)', rusk: 'It\'s lovely! It\'s like bread! Why am I crying?', midge: 'It\'s scared. It\'s not scared of *me*.' }[id]; },
  };
  const eggSpot = () => L.egg.where === 'open' ? L.eggAt : L.egg.where === 'hearth' ? P.hearth : null, spotAt = s => ({ goose: { x: 12, z: 3 }, smithy: { x: -11, z: 4 }, gate: { x: 1, z: 9 } }[s] || P[s] || P.green);
  const cap = s => String(s || '')[0]?.toUpperCase() + String(s || '').slice(1);
  const strip = s => s.replace(/\s*\(Worked before\.\)$/, '');
  let current = null;
  const own = createOwn({ get L() { return L; }, get K() { return K; }, api, ui, things, drake, C, say, under, model, note, at, byId, posOf, dist, playerPos, talkAt, sleep, quiet, brain, live: t => live(t), voice: s => voice(s), eye: (...a) => eye(...a),
    shot: p => { if (!p) { L.shot = null; return; } if (api.state.firstPerson) return; const c = api.state.camera; back ||= { alpha: c.alpha, beta: c.beta, radius: c.radius }; L.shot = p; },
    wait: n => { waiting += n; }, slate: () => ui.slate(L, C, K, own.rows()), voiceOf: id => `${api.getBrainConfig(id)?.personality || ''} ${T.VOICE[id][0]} You talk like this: ${T.VOICE[id][1].map(s => `"${s}"`).join(' ')}` });
  // Supper: you stand up, and say it to everyone at once
  const tableYes = (l, plan) => {
    if (L.crew[l.id] && L.plan === plan && M.ONIT[l.id]) return M.ONIT[l.id];   // they began hours ago: not a decision, a report
    const n = M.evenings(K, l.id, plan); return n > 1 && M.AGAIN[plan]?.[l.id] ? M.AGAIN[plan][l.id][(n - 2) % M.AGAIN[plan][l.id].length] : l.line; };
  const planItems = (all = false) => T.speeches(K, all);
  function openSupper(line) {
    if (W.tablefolkMenu?.active) return; ui.hush(); if (warp > 1) toggleWait(false); ui.talkingTo = 'supper'; const items = planItems();
    W.tablefolkMenu.open({ id: 'dm_supper', title: 'Supper', text: line || 'You stand up. It goes quiet, except for Rusk, who is chewing. "A dragon is coming at midnight. This is what we do."', other: true, take: takes('pike', t => { ui.talkingTo = 'supper'; supperWords(t); }), items: [...items.map(i => ({ ...i, set: { dm_pick: i.id }, say: i.label.replace(/\s*\(As last night\.\)$/, '') })), ...(own.able() && K.lastOwn ? [{ id: 'own', label: `${K.lastOwn.name}. (Again.)`, say: K.lastOwn.said, set: { dm_pick: 'own' } }] : []), { id: 'bye', label: 'Sit down again' }] }, { agentId: 'pike' }).then(r => { if (!r || r.item?.id === 'bye') ui.talkingTo = null; }).catch(() => { ui.talkingTo = null; });
  }
  // the plan a sentence speaks of, by its own words; null when it speaks of none, or of two alike
  function planOf(text) { const t = ' ' + norm(text) + ' ', c = planItems(true).filter(i => !negated(i, text)).map(i => [i.id, i.keywords.filter(k => new RegExp('\\b' + norm(k).trim().replace(/ +/g, '\\s+')).test(t)).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]); return c.length && (c.length < 2 || c[0][1] > c[1][1]) ? c[0][0] : null; }
  // "Pike works the bellows, Rusk fetches charcoal": who was given what, in the speech itself
  function parts(text) { return M.read(text).asks.filter(a => (a.who || M.calledBy(text)) && a.job && C.JOBS_OF[L.plan]?.includes(a.job)).map(a => [a.who || M.calledBy(text), a.job]); }
  async function supperWords(text) {
    if (own.able() && text.trim().split(/\s+/).length > 2) { if (await own.supper(text)) return; if (!supperTime()) return; }   // any plan you can describe; no answer: the written supper
    const r = M.read(text), p = M.planOf(r) || planOf(text) || (r.asks.length && L.plan) || (/\b(same|again|as last|like last)\b/i.test(text) && K.lastPlan); if (p) return supperPlan(p, text);
    if (brain()) { waiting++; try { const r2 = M.parseSort(await model(null, null, 40, { messages: M.sortPrompt(text, 'pike', { plan: L.plan, lit: L.forge.lit }), temperature: 0, ms: 5000 }), text), q = r2 && M.planOf(r2); if (q) { supperPlan(q, text); return; } } finally { waiting--; } }
    waiting++; let it = null; try { it = await matchTyped('dm_supper', planItems(), text); } finally { waiting--; } if (it) return supperPlan(it.id, text);
    say('pike', 'That\'s a speech. What do you want us to *do?*'); await sleep(1500); if (supperTime() && !L.spoke) openSupper('Everybody is looking at you. Captain Pike: "What do you want us to do?"'); else ui.talkingTo = null;
  }
  async function supperPlan(plan, text = '') {
    if (L.phase !== 'evening') return; const was = L, lines = T.supperLines(L, K, plan), yes = lines.filter(l => l.yes && l.id !== 'midge'); L.speeches = (L.speeches || 0) + 1; L.spoke = yes.length > 0 || L.speeches > 2; for (const id of FOLK) (L.asked ||= {})[id] = plan; if (plan === 'hatch' && K.facts.egg && yes.some(l => l.id === 'hodge')) learn('forge'); note('supper', plan, yes.map(l => l.id).join(',')); ui.talkingTo = 'supper';
    for (const id of FOLK) talkAt[id] = performance.now() + 1200 + lines.reduce((a, l) => a + 2950 + l.line.length * 30, 0);   // nobody leaves the table while somebody is speaking
    if (yes.length) G.plan(plan); L.refused = {};
    for (const l of lines) { if (L !== was || L.phase !== 'evening') return; if (l.id === 'midge' && !yes.length) continue; await quiet(); eye(byId(l.id)); await sleep(api.state.firstPerson ? 500 : 0); if (l.yes && !l.moved) l.line = tableYes(l, plan); say(l.id, l.line); under(l.id, l.line, 2600 + l.line.length * 28); if (l.yes && yes.length) G.enlist(l.id); else if (!l.yes && l.id !== 'midge') { L.refused[l.id] = l.why; ui.slate(L, C, K); } await sleep(2400 + l.line.length * 30); }
    if (L === was && L.plan && text) for (const [id, job] of parts(text)) if (L.crew[id] && !L.jobs[id][job]) { const r = C.assign(L, id, job), line = T.taskLine(id, job, r); if (r.yes) G.assigned(id, job); eye(byId(id)); say(id, line); under(id, line); await sleep(3400); if (L !== was) return; }
    if (L !== was) return; ui.talkingTo = null; if (L.crew.pike && L.crew.midge) L.pikeKnows = true;   // she heard where Midge will be
    if (yes.length) { L.supperOver = true; ui.plan(C.planName(K, plan), C.planDoes(K, plan), yes.length); things.sound.bell(.35, true); } else ui.caption('Nobody gets up. Somebody gives you more goose. But they have told you what would change their minds, and supper is not over.', 6000);
  }
  // words typed while a menu is open are a sentence like any other: shown, heard, and answered (a number is still a choice)
  const takes = (id, to = null) => text => { if (/^\s*\d\s*$/.test(text)) return false; W.tablefolkMenu.close(); setTimeout(() => { if (to) { note('you', text); ui.line('You', text); W.showSpeechBubble?.(me(), text, { cls: 'player-bubble' }); letGo(); to(text); } else W.dispatchEvent(new CustomEvent('tablefolk-player-chat', { detail: { agentId: id, text, claimed: false } })); }, 0); return true; };
  function talkTo(id, text) {
    const g = byId(id); if (!g || ended) return; if (warp > 1) toggleWait(false);
    if (api.state.firstPerson && dist(posOf(g), playerPos()) < 1.25) {   // nose to nose there is nobody to see: half a step back
      const q = posOf(g), p = playerPos(); let best = null; for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { const c = { x: Math.round(q.x) + dx, z: Math.round(q.z) + dz }, d = dist(c, q); if (d < 1.3 || d > 2.3 || W.cellPassable?.(c.x, c.z, me()) === false || W.occupantAt(c.x, c.z, me())) continue; const s = dist(c, p); if (!best || s < best.s) best = { ...c, s }; }
      if (best) go(me(), best, .2);
    }
    if (performance.now() > (coming[id] || 0)) { stop(g); W.faceToward?.(g, me()); } eye(g); W.selectCharacter?.(g); W.faceToward?.(me(), g, 3000); ui.hush();
    const pend = L.pendingLine?.[id]; if (pend) { delete L.pendingLine[id]; if (pend.includes(T.MARROW)) marrow(); }
    const greet = text || pend || T.opening(id, G); if (!text) say(g, greet);
    const list = T.items(id, G); current = { id, list };
    ui.talkingTo = id; talkAt[id] = performance.now() + 5000;
    W.tablefolkMenu.open({ id: 'dm_' + id, title: T.NAMES[id], text: clean(greet), other: true, take: takes(id), items: [...list.filter(i => !/^task_/.test(i.id)).slice(0, T.SHOWN).map(i => ({ id: i.id, label: i.label, keywords: i.keywords, say: strip(i.label), set: { dm_pick: i.id } })), { id: 'bye', label: 'Leave' }] }, { agentId: id }).then(r => { if (!r || r.item?.id === 'bye') { ui.talkingTo = null; talkAt[id] = performance.now() + 900; } }).catch(() => { ui.talkingTo = null; });
  }
  function choose(id, iid, { typed = false } = {}) {
    const it = (current?.id === id ? current.list : T.items(id, G)).find(i => i.id === iid); if (!it) return false;
    const was = L, line = it.run(); note('pick', id, iid); ui.slate(L, C, K); talkAt[id] = performance.now() + 6000;
    (async () => {
      const out = line;   // the written answer, at once (Gemma 4 E2B saying it its own way took 5 to 10 s and was worse: 2026-12-19)
      await sleep(typed ? 100 : 650); if (L !== was) return; say(id, out); if (L.phase === 'evening' && dist(posOf(byId(id)), playerPos()) < 4) { await sleep(150); if (!W.tablefolkMenu.active && L === was) talkTo(id, out); } else ui.talkingTo = null;
    })();
    return true;
  }
  // A typed choice counts as said when a word of it was said. One found only by its meaning may be wrong (the small
  // model gave the crate away for "what are you hiding?"): it may open a subject, not commit you to anything
  const OPEN = /^(yesterday|crate|what|why|cold|tomorrow|where|hodge|cry|wants|grace|again|truth|warn|hot|mwhy|join|hands|help|plan_.*)$/, norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ');
  // "no fighting" is not a vote for the fight: a choice whose own word was said with a "no" before it is left out, and asked again without it
  const negated = (it, text) => { const parts = String(text).split(/[.,;:!?]+|\bbut\b/i).map(norm); return (it.keywords || []).some(k => new RegExp("\\b(no|nobody|no one|not|don't|dont|never|stop|without|instead of|rather than)\\s+(\\w+\\s+)?" + norm(k).trim().replace(/ +/g, '\\s+')).test(parts.find(p => p.includes(norm(k).trim())) || '')); };
  async function matchTyped(menu, items, text) {
    const who2 = menu.replace(/^dm_/, '');
    const list = items.filter(i => !negated(i, text)), m = list.length ? await W.tablefolkMenu.match({ id: menu, title: '', items: list.map(i => ({ id: i.id, label: (i.id === 'join' && T.JOB[L.plan]?.[who2]) || T.MEANS[i.id] || i.label, keywords: i.keywords })) }, text).catch(() => null) : null;
    const it = m?.item && list.find(i => i.id === m.item.id); return it && !loose(it, text) ? it : null;
  }
  const said = (it, text) => { const t = ' ' + norm(text) + ' ', w = [...new Set(norm(it.label).split(' ').filter(x => x.length > 3))]; return (it.keywords || []).some(k => new RegExp('\\b' + norm(k).trim().replace(/ +/g, '\\s+')).test(t)) || (w.length > 0 && w.filter(x => t.includes(' ' + x)).length / w.length >= .6); };
  const loose = (it, text) => !!it && !said(it, text) && (!OPEN.test(it.id) || (/^(warn|truth)/.test(it.id) && /\?\s*$/.test(text)));
  const letGo = () => setTimeout(() => { if (document.activeElement === chat() && !draft()) chat().blur(); }, 30);
  api.on('tablefolk-menu', e => {
    const d = e.detail; if (!d?.agentId || !String(d.menu?.id || '').startsWith('dm_')) return;
    if (d.menu.id === 'dm_dragon') { if (d.text) letGo(); return; }
    const typed = !!d.text && !/^(click|key)$/.test(d.how) && !/^\d+$/.test(d.text); if (d.text) letGo();
    if (d.menu.id === 'dm_supper') { if (d.item && typed) supperWords(d.text); else if (d.item?.id === 'own') supperWords(K.lastOwn.said); else if (d.item && d.item.id !== 'bye') supperPlan(d.item.id); return; }
    if (d.item && typed && d.item.id !== 'bye' && (loose(d.item, d.text) || negated(d.item, d.text) || addressed(d.text) || C.mentions(d.text).length)) { hear(d.agentId, d.text); return; }
    if (d.item && d.item.id !== 'bye') choose(d.agentId, d.item.id, { typed });
  });
  const NAMED = { pike: /\b(pike|captain)\b/i, hodge: /\bhodge\b/i, rusk: /\brusk\b/i, farthing: /\bfarthing\b/i, midge: /\bmidge\b/i };
  const addressed = text => { const m = String(text).match(/^\s*(?:oi|hey|please|listen)?[\s,]*(?:mr\.?\s+|captain\s+)?(pike|captain|hodge|rusk|farthing|midge)\s*[,:!.]/i); return m ? (/captain/i.test(m[1]) ? 'pike' : m[1].toLowerCase()) : null; };
  const placeOf = p => inGoose(p) ? 'in the Goose' : inSmithy(p) ? 'at the smithy' : p.x > 6 && p.z < -8 ? 'at the watch house' : p.z < -5 ? 'up by the bell tower' : p.z > 7 ? 'down by the gate' : 'across the green';
  // something said about the evening before it happens counts, however it is worded, and two in one breath are two;
  // said afterwards it proves nothing, and they say so
  const SOONER = /\b(will|going to|gonna|about to|at (half|ten|twenty|five|\d)|\d{1,2}[:.]\d\d|minutes|past|to seven|walks?|walked|drops?|dropped|breaks?|broke|bounce[sd]?|puts?|came|comes|happens?|happened)\b/i;
  function foretell(id, text) {
    if (L.belief[id] == null || L.belief[id] >= 2 || !SOONER.test(text)) return null; const ev = C.mentions(text).filter(e => !(id === 'rusk' && e.id === 'plate')); if (!ev.length) return null;
    const ahead = ev.filter(e => !L.done[e.id] && !L.told[id]?.[e.id]);
    if (ahead.length) { const it = ahead.length < 2 && T.items(id, G).find(i => i.id === 'pred_' + ahead[0].id); note('foretold', id, ahead.map(e => e.id).join()); if (it) return it.run(); for (const e of ahead) C.tell(L, id, e.id); return ahead.length > 1 ? T.TWO_OF_THEM[id] : 'We\'ll see, then, won\'t we.'; }
    note('too late', id); return ev.some(e => L.done[e.id]) ? T.TOO_LATE[id] : 'You\'ve said. I\'m waiting to see it.';
  }
  // after an answer, prepared or free, the same thing happens: the choices are there again, and the keys write
  function answered(id, line) { const was = L, g = byId(id); setTimeout(() => { if (L !== was || L.phase !== 'evening') return; if (g && !g._gone && dist(posOf(g), playerPos()) < 6 && !W.tablefolkMenu?.active && !ui.covered) talkTo(id, line); else { if (ui.talkingTo === id) ui.talkingTo = null; talkAt[id] = Math.min(talkAt[id] || 0, Math.max(coming[id] || 0, performance.now() + 2200)); } }, 250); }   // (called out to from across the green: off they go, and do not stand there)
  // the same words from the same person twice in an evening looked like no answer at all (QA 2026-12-19): the second time they say so
  function fresh2(id, line) { const said = (L.lines ||= {})[id] ||= {}, k = clean(line), n = said[k] = (said[k] || 0) + 1; return n > 1 && T.NAMES[id] && M.TOLD[id] ? M.TOLD[id][(n - 2) % M.TOLD[id].length] + ' ' + line : line; }
  const notice = t => { ui.caption(t, 4200, true); ui.toast(t); note('notice', t); };
  // the cow and the dog are spoken to by name, by what they are, by your own choice in the "to" list, or when nobody else is about
  const toBeast = (id, text) => toPicked === id || (id === 'bishop' ? /\b(bishop|cow|moo+|heifer)\b/i : /\b(corporal|dog|doggy|puppy|hound|woof|good boy)\b/i).test(text) || /^\W*(?:shoo|move|budge|sit|stay|fetch|go away|good (?:girl|boy))\b/i.test(text) || !spokeLast() && !nearest(reach(text));
  let toPicked = null, lastSpoke = null; const spokeLast = () => { const l = lastSpoke; return l && performance.now() - l.at < 30000 && byId(l.id) && !byId(l.id)._gone ? l.id : null; };
  const onPick = e => { if (e.target?.id === 'chatTo') toPicked = e.target.value; }; W.addEventListener('change', onPick, true);
  const reach = text => (/!/.test(text) ? 13 : 9.5);
  const nearest = r => FOLK.filter(i => byId(i) && !byId(i)._gone && dist(posOf(byId(i)), playerPos()) <= r).sort((a, b) => dist(posOf(byId(a)), playerPos()) - dist(posOf(byId(b)), playerPos()))[0] || null;
  const strict = (items, text) => items.map(i => [i, (i.keywords || []).filter(k => norm(k).trim().length > 3 && new RegExp('\\b' + norm(k).trim().replace(/ +/g, '\\s+')).test(' ' + norm(text) + ' ')).length]).filter(x => x[1] && !negated(x[0], text)).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  // the subjects respond() has better answers to than the menu's own words for them
  const OWN = /^(join|light|touch|hands|plan_.*|task_.*|small|warn|truth|hot|company|count)$/;
  // One sentence to one person, at every level of AI: what it asks for (dragon-mind.js), then the menu's subjects, then a model that
  // sorts it, then small talk. Something is always said, and within a moment something is always seen.
  async function hear(id, text, kept = null) {
    const called = M.calledBy(text); if (called) id = called; const off = FOLK.includes(id) && M.offered(T.items(id, G), text);   // (a name at the start decides, also when the words are somebody else's choice)
    const g = byId(id), was = L, close = playerPos(); if (!g || g._gone) { notice(`${T.NAMES[id]} is not here.`); ui.talkingTo = null; return; }
    if (dist(posOf(g), close) > Math.max(reach(text), kept === id ? 20 : 0)) { notice(`${T.NAMES[id]} is ${placeOf(posOf(g))}, and cannot hear you from here.`); ui.talkingTo = null; return; }
    talkAt[id] = performance.now() + 14000; stop(g); eye(g); W.faceToward?.(g, me()); if (api.state.selected !== g) W.selectCharacter?.(g); waiting++; hearing = id;
    const thinks = setTimeout(() => { if (L === was) { W.showSpeechBubble?.(g, '…'); note('thinks', id); } }, 900), there = () => dist(posOf(g), eggSpot() || playerPos()) < 2.2 || performance.now() > (coming[id] || 0), answer = line => { clearTimeout(thinks); if (L !== was) return; if (!there()) { const iv = setInterval(() => { if (there() || L !== was) { clearInterval(iv); answer(line); } }, 150); return; } /* the hand is on it when she says so, not eight metres off */ const out = fresh2(id, line); say(id, out); if (dist(posOf(g), playerPos()) > 5) under(id, out, 5200 + out.length * 30); ui.slate(L, C, K); if (L.errand?.[id] || L.along?.[id]?.fresh) { if (L.along?.[id]) L.along[id].fresh = false; ui.talkingTo = null; talkAt[id] = performance.now() + 2200; } else answered(id, out); };   // (whoever has just been sent goes: no more choices to stand there for)
    const doIt = it => { note('pick', id, it.id); answer(it.run()); };
    try {
      if (off) { current = { id, list: [off] }; return doIt(off); }   // the words of a choice are that choice
      const told = foretell(id, text); if (told) return answer(told);
      const list = T.items(id, G), r = { ...M.read(text, { id }), text, plain: norm(text).trim().split(/\s+/).length < 7 }; const yes = M.meant(L, id, text); if (yes && !r.asks.length) r.topic = yes; current = { id, list };
      const key = list.find(i => i.id === 'secret'); if (key && strict([key], text)) return doIt(key);
      const held = id === 'midge' && L.egg.where === 'midge' ? strict(list, text) : null; if (held) return doIt(held);
      // come along, fetch him, bring the tongs, move the cow, open it with me; "I'm on the bellows"; "where is the Goose?"
      const open2 = L.openQ?.who === id && L.min - L.openQ.at < 40 ? L.openQ.q : null, vol = L.crew.hodge || L.forge.lit ? M.volunteers(text, open2) : null; if (vol) { L.openQ = null; note('understood', id, 'volunteer', vol); return answer(M.volunteer(G, id, vol)); }
      const er = !(id === 'rusk' && r.topic === 'company') && !(r.topic === 'touch' && (G.player.egg || G.eggBy(id))) && M.errand(text, id); if (er && !(er.kind === 'who' && r.asks.some(a => a.job && a.who === er.whom)) && !(er.kind === 'come' && r.asks.some(a => a.job && a.job !== 'sit'))) { const line = M.doErrand(G, id, er); if (line) { note('understood', id, 'errand', JSON.stringify(er)); return answer(line); } }
      const spot = !r.asks.length && M.whereSpot(text); if (spot && M.placeLine(id, spot)) { note('understood', id, 'place', spot); return answer(M.placeLine(id, spot)); }
      const weak = /^(greet|thanks|help|whoare|company|hands)$/.test(r.topic || '') && !r.asks.length;
      if (r.asks.length || r.stop || r.topic && !weak || M.matters(text, id)) { const a = M.respond(G, id, r); if (a) { note('understood', id, a.why, r.asks.map(x => [x.who || id, x.plan, x.job].join('/')).join(' ')); return answer(a.line); } }
      const subject = strict(list.filter(i => !OWN.test(i.id) && i.id !== 'secret'), text); if (subject && !(subject.id === 'give' && r.q)) return doIt(subject);
      if (weak) { const a = M.respond(G, id, r); if (a) { note('understood', id, a.why); return answer(a.line); } }
      // "Evening, Hodge! Bit nippy without your coals, isn't it?" asks for nothing: no sorting it into a job
      if (r.topic === 'greet' && !/\b(?:can|could|will|would|please|pls|need|want|help|let's|lets|must|should|give|get|take|put|make|light|fetch|bring|carry|pump|hold|touch|tell|where|when|why|how do)\b/i.test(text)) return answer(brain() ? await freeTalk(id, text, true) : M.respond(G, id, { ...r, plain: true }).line);
      if (brain()) {   // a model sorts what code could not place; what comes of it is decided in the same way
        const raw = await model(null, null, 40, { messages: M.sortPrompt(text, id, { plan: L.plan, lit: L.forge.lit }), temperature: 0, ms: 5000 }); if (L !== was) return; const r2 = M.parseSort(raw, text); note('sorted', id, String(raw).slice(0, 80));
        if (r2) { const a = M.respond(G, id, { ...r2, text }); if (a) { note('understood', id, a.why, 'by the model'); return answer(a.line); } }
      } else { const it = await matchTyped('dm_' + id, list.filter(i => !OWN.test(i.id)), text); if (L !== was) return; if (it) return doIt(it); }
      const warn = list.find(i => /^(warn|truth)$/.test(i.id)); if (warn && /\b(dragon|burn(s|ed)?)\b/i.test(text) && !r.q) return doIt(warn);
      if (G.player.egg && !L.touched?.[id] && id !== 'farthing' && !r.q && M.concerns(text)) { note('understood', id, 'touch', 'by the moment'); return answer(G.touch(id)); }   // you are holding it out and talking about it
      if (L.asked?.[id] && !capable() && (!brain() || M.concerns(text)) && !L.crew[id] && !L.pledge?.[id] && count('plea_' + id + L.n) < 3) { note('understood', id, 'whynot', 'by the moment'); return answer(M.whyNot(G, id)); }   // you asked, they said no, and you are still there: what it would take, not a pleasantry
      if (M.concerns(text) && !r.q && !capable()) return answer(M.UNCLEAR[id][count('unclear_' + id) % M.UNCLEAR[id].length]);
      answer(await freeTalk(id, text, true));
    } catch (e) { console.warn('[dragon] hear', e); answer((T.SHRUG[id] || ['...'])[0]); } finally { clearTimeout(thinks); waiting--; if (hearing === id) hearing = null; }
  }
  // said to everyone, away from the table: each in turn, the ones who were named first
  async function hearAll(text, r) {
    const was = L, by = r.asks.filter(a => a.who).map(a => a.who), here = [...new Set([...by, ...FOLK])].filter(i => byId(i) && !byId(i)._gone && dist(posOf(byId(i)), playerPos()) <= 13), p = M.planOf(r); let any = 0;
    for (const id of here.slice(0, 5)) { const a = r.asks.find(x => x.who === id) || (p ? { plan: p, job: null } : null); if (!a || id === 'farthing' && !L.farthingIn && by.length) continue; if (any++) await sleep(2600); if (L !== was || L.phase !== 'evening') return; eye(byId(id)); const line = fresh2(id, M.ask(G, id, a)); say(id, line); under(id, line); ui.slate(L, C, K); }
    const far = by.filter(i => !here.includes(i)); if (far.length) notice(`${far.map(i => T.NAMES[i]).join(' and ')} cannot hear you from here.`);
    if (!any && !far.length) { const id = nearest(9.5); if (id) hear(id, text); else notice('There is nobody near enough to hear you.'); }
  }
  // at supper: in the room, or in the doorway with your hat still on
  const MOOR = /^\W*(?:oh,? |please,? |come,? |dear )?marigold\b(?!'s)[^?]*[,!.]/i, BREATHE = /\b(breathe|(your|thy) (own )?(fire|breath|flame)|(warm|heat|hatch) it yourself)\b/i;
  const atTable = () => { const p = playerPos(); return supperTime() && !L.spoke && (taproom(p) || p.x > 5.5 && p.x <= 9 && Math.abs(p.z - 4) < 3.5); };
  api.on('tablefolk-player-chat', e => {
    const d = e.detail; if (!d || d.claimed || !started) return; d.claimed = true; setTimeout(() => { const a = W.tablefolkMenu?.active; if (/^dm_/.test(a?.id || '')) W.tablefolkMenu.close(); }, 0); const begun = draftTo && !draftTo._gone ? draftTo.id : null; draftTo = null; letGo();
    const text = String(d.text || ''); note('you', text); ui.line('You', text); let id = begun || d.agentId; const called = M.calledBy(text), r = M.read(text, { id });
    { const b = !called && text.match(/^\W*(?:(?:hello|hey|hi|oi|good evening|evening|please|dear|good)\W+)*(bishop|corporal)\b\s*(?:[,.!?:]|$)/i)?.[1].toLowerCase(); if (b && byId(b) && dist(posOf(byId(b)), playerPos()) <= 13) id = b; }
    if (L.phase === 'midnight' && BREATHE.test(text)) L.plea = true;
    if (drake.onWords || L.phase === 'opening') { drake.hear(text); return; }
    if (L.phase === 'midnight' && (id === 'dragon' || !called && !FOLK.includes(id))) { drake.hear(text); if (!L.facing && !L.given) ui.caption('He has not turned to you yet. He will ask.', 3200, true); return; }
    if (L.phase === 'morning' || ended) { const who = called || nearest(20); if (who) say(who, T.FRIDAY[who][count('friday_' + who) % T.FRIDAY[who].length]); return; }
    if (T.BEASTS[id] && !called && !toBeast(id, text)) id = begun && FOLK.includes(begun) ? begun : spokeLast() || nearest(reach(text)) || id;   // it stood nearer than the Captain: a speech about a stolen egg was not for the cow
    if (T.BEASTS[id] && !called) {   // the cow and the dog are spoken to like anybody, and are no less polite
      const g = byId(id), near = g && dist(posOf(g), playerPos()) <= 13; if (near && id === 'bishop' && L.cow && /\b(?:move|shoo|go|away|budge|off|out|walk|come)\b/i.test(text)) { L.cow = null; things.sound.moo(); ui.caption('Bishop considers this. It was the tone, she seems to feel, that was missing before. She goes.', 4600, true); return; }
      if (near) { W.faceToward?.(g, me()); talkAt[id] = performance.now() + 5000; stop(g); if (id === 'bishop') things.sound.moo(); const t = T.BEASTS[id][count('beast_' + id) % T.BEASTS[id].length]; ui.caption(t, 4600, true); return; }
      notice(`${id === 'bishop' ? 'Bishop' : 'Corporal'} has wandered off before you finished.`); return; }
    if (!FOLK.includes(id) || !called && byId(id) && dist(posOf(byId(id)), playerPos()) > (begun === id ? 20 : reach(text))) id = called || nearest(reach(text)) || (FOLK.includes(id) ? id : null);   // whoever was last in the box may be a field away: the nearest hears it
    if (L.phase === 'evening' && MOOR.test(text) && !/\?/.test(text)) { (L.called ||= []).push(text); ui.caption(L.called.length < 2 ? 'Your voice goes out over the wall and up the moor. Nothing answers. The frogs stop for a moment, and then go on.' : 'A long way up in the dark, something turns its head.', 5200, true); note('to the moor'); return; }
    if (!id) { notice('There is nobody near enough to hear you.'); return; }   // the dog does not answer, and he is not here yet
    if (FOLK.includes(id) && (!called || called === id) && ui.talkingTo !== 'supper' && M.offered(T.items(id, G), text)) { hear(id, text, begun); return; }
    if (atTable() && (ui.talkingTo === 'supper' || r.all || r.asks.length || M.planOf(r) || own.able() && own.Q.sounds(text))) { ui.talkingTo = 'supper'; if (!taproom(playerPos())) go(me(), { x: 11, z: 4 }, .8); supperWords(text); return; }
    if (r.all && (r.asks.length || r.hint)) { hearAll(text, r); return; }
    hear(id, text, begun);
  });

  // ---------------------------------------------------------------- things you can do: E
  function actions() {
    const p = playerPos(), want = aim && typeof aim === 'object' ? aim : null, face = me()?.root.rotation.y || 0, ahead = (q, d) => d > .4 ? ((q.x - p.x) * -Math.sin(face) + (q.z - p.z) * -Math.cos(face)) / d : 0, out = [], add = (label, at2, r, runIt, bias = 0) => { const d = dist(p, at2), y = api.state.firstPerson && d > .6 ? api.state.fpYaw : null, seen = y == null ? 0 : ((at2.x - p.x) * Math.sin(y) + (at2.z - p.z) * Math.cos(y)) / d; const wanted = want && bias < 3 && dist(at2, want) < 1.3 ? 1.6 : 0; if (d <= r) out.push({ label, d: d - bias - wanted - (y == null ? ahead(at2, d) * .5 : seen * 1.4), run: runIt }); };   // what the line under the clock asks for, before what stands beside it; at eye level: what you are looking at, before what is at your elbow
    if (L.phase !== 'evening' && L.phase !== 'midnight' || L.egg.where === 'hatched' || L.shot) return out;
    const a = auntie(), carry = L.egg.where === 'player';
    const n2 = L.n > 1, hands2 = L.bucket || L.sack || carry, h = nearHouse(p);
    if (supperTime() && !L.spoke && C.supperOn(L, 2) && taproom(p)) add('Stand up and speak to everyone', p, 9, openSupper, 3);   // (before whoever sits beside you; the book with pages left and the hearth, with the egg in your arms, come before it)
    if (L.bucket) { if (h) add(L.fire?.[h] > 0 ? `Throw it on the fire` : `Throw it on ${C.BUILDINGS[h].name}${(L.wet[h] || 0) >= C.SOAKED ? ' (soaked already)' : ''}`, p, 9, () => { L.bucket = false; if (!L.plan && !(L.fire?.[h] > 0) && !L.thrown) { L.thrown = true; C.setPlan(L, 'water'); L.slate = true; K.lastPlan = 'water'; note('plan', 'water alone'); } wetHouse(h, C.THROW.you, playerPos()); }, 7); }
    else if (n2 && !hands2) add('Fill a bucket', { x: -6, z: 7 }, 3.5, () => { L.bucket = true; things.sound.dip(playerPos()); if (!L.saidBucket) { L.saidBucket = true; ui.toast('Throw it on a house: the Goose, the smithy or the watch house. Wet straw does not burn.'); } }, L.plan === 'water' ? (dist(p, { x: -6, z: 7 }) < 2.8 ? 5 : 2) : 0);
    if (L.cow && byId('bishop') && at('bishop', L.cow, 3)) add('Move Bishop along', posOf(byId('bishop')), 2.6, () => { L.cow = null; things.sound.moo(); ui.caption('You lean on the cow. After some thought, the cow moves.', 3500); }, 4);
    if (L.stuck) add(`Put your shoulder to the wheel${L.stuck < 3 ? ' again' : ''}`, a, 3.2, () => { L.stuck--; things.creak(true); if (!L.stuck) { ui.caption('She comes out of the rut all at once.', 3000); say('rusk', 'She\'s up! She\'s rolling!'); } }, 5);
    if (L.egg.where === 'farthing' && byId('farthing') && !byId('farthing')._gone) add('Stop Mr. Farthing', posOf(byId('farthing')), 3.2, () => { L.egg.where = 'player'; L.thief = 'caught'; stop(byId('farthing')); say('farthing', '...I wasn\'t going to sell it. I was going to keep *walking* with it. (He gives it to you, with both hands.)'); ui.toast('You are carrying the egg.'); }, 6);
    if (L.forge.lit || L.jobs.hodge.forge) {
      if (L.sack) add('Empty the sack into the forge', { x: -13, z: 3 }, 4.4, () => { L.sack = false; L.forge.coal = Math.min(4, L.forge.coal + 1); things.sound.coal(playerPos()); (K.stats.sacks ||= 0); K.stats.sacks++; }, 5);
      if (carry) add('Lay the egg in the coals', P.forge, 5.4, () => { L.egg.where = 'forge'; things.sound.heart(); ui.caption('You lay it in the coals with the tongs. Nothing bad happens. Then it hums.', 5500); setTimeout(() => say('midge', 'It *likes* it.'), 2500); }, 6);
      else if (L.forge.lit) add(pumping ? 'Push, in time' : 'Pump the bellows', P.bellows, 2.6, () => { if (pumping) { push(); return; } if (FOLK.some(i => at(i, playerPos(), .8)) || dist(playerPos(), P.forgeHodge) < .8) { G.pump(); return; } const p0 = playerPos(); pumping = { x: p0.x, z: p0.z }; pumpedAt = performance.now(); C.pump(L); things.pump(); if (!L.saidPump) { L.saidPump = true; ui.toast('You go on pumping until you walk away. Press E as the ring closes: in time, two can do the work of three. Hold T, and time passes.'); } }, 1.4);
    }
    if (!hands2 && (L.plan === 'hatch' || L.forge.lit)) add('Take a sack of charcoal', P.coal, 2.2, () => { L.sack = true; api.sound('pickup'); }, /charcoal/i.test(goalNow) ? 3 : .5);   // (asked for under the clock: before Rusk, who stands by the heap)
    if (L.sheets) add('Take the washing off Auntie', a, 2.6, () => { L.sheets = false; ui.toast('A siege engine. It says AUNTIE on the side.'); learn('slate'); ui.slate(L, C, K); });   // (her name is painted on)
    if (L.phase === 'midnight' && L.haul >= 1 && L.bolts.straight + L.bolts.bent && !at('pike', a, 3)) add('Aim Auntie yourself', a, 2.4, () => { L.aimedByYou = true; const s = L.bolts.straight ? 'straight' : 'bent'; L.bolts[s]--; things.bolts(L.bolts); things.shoot(a, { x: 0, z: -12 }, false); ui.caption('The bolt goes backwards. The statue loses its head.', 4000); });
    if (!L.tongs && L.crate === 'player' && knowsCrate()) add("Open the crate with Hodge's tongs", P.tongs, 3.4, () => { L.tongs = true; openCrate(p); }, 3.6);   // the third time, one thing to do and not three
    else if (!L.tongs) add("Take Hodge's tongs", P.tongs, 2.6, () => { L.tongs = true; api.sound('pickup'); ui.toast('Smithy tongs. They would open most things.'); }, dist(p, P.tongs) < 1.9 && (L.whereKnown || K.facts.egg) && L.crate !== 'open' ? 3.6 : .2);   // (Hodge stands at his bench: wanted tongs come before a word with him)
    if (L.crate === 'player') { if (L.tongs) add('Prise open the crate', p, 9, () => openCrate(p), /prise it open/i.test(goalNow) ? 3 : -1.2); }   // what the line under the clock asks for comes before whoever stands about
    if (L.crate === 'hidden') { const h = C.HIDES[C.hideFor(L.n)]; add(L.tongs ? 'Prise open the crate' : 'Look at the crate', h, 1.9, () => { if (L.tongs) openCrate(h); else { learn('crateOdd'); L.whereKnown = true; ui.caption('CHEESE, it says. It is nailed shut. The straw sticking out is scorched, and the floor underneath it is warm. You would need tongs.', 6000); } }, 2); }
    if (L.egg.where === 'open') add(L.eggTouched ? `Pick up the egg (${C.warmth(L.egg.warm)})` : 'Put your hand on it', L.eggAt, 1.9, () => {
      if (!L.eggTouched) { L.eggTouched = true; learn('egg'); things.sound.heart(); ui.caption('It is the size of a good cheese. It is ' + C.warmth(L.egg.warm) + '. Something inside it turns over and leans against your hand. You know that weight: you carried it here.', 8000); return; }
      L.egg.where = 'player'; ui.toast('You are carrying the egg. Whoever puts a bare hand on it will remember.'); }, 2.2);
    if (carry) add('Lay the egg by the fire', P.hearth, 2.6, () => { L.egg.where = 'hearth'; ui.caption('You bank the embers round it. After a while it stops shivering. You had not noticed it was shivering.', 5500); if (at('rusk', P.hearth, 5)) setTimeout(() => say('rusk', "Is that for breakfast? ...No. No, I can see that it isn't."), 1800); }, 4.6);
    if (L.egg.where === 'hearth') add(`Take the egg (${C.warmth(L.egg.warm)})`, P.hearth, 2.4, () => { L.egg.where = 'player'; things.sound.heart(); }, -.2);
    if (L.plate === 1 && !inGoose(p) && p.x < 7 && p.x > -8 && p.z < 14) add('Set out the cold supper here', p, 9, () => { L.plate = 2; L.supper = { x: p.x, z: p.z }; ui.toast('A goose on a plate, in the middle of a village, at night. Everyone thinks you are mad.'); }, -1.6);
    if (K.facts.egg && !K.facts.forge && L.pagesLeft) add('Look for eggs in the old book', P.shelf, 1.8, () => { const pg = T.BOOK.filter(b => b[0] === 'Of the Egg'); ui.pages(pg, 'The Worm of Cold Supper', 'So that is what it needs.').then(() => { for (const x of pg[0][2]) learn(x); }); }, .4);
    add(K.pages >= T.BOOK.length ? 'Read the book again' : 'Read the old book', P.shelf, 1.8, readBook, L.pagesLeft && K.pages < T.BOOK.length && dist(p, P.shelf) < 1.4 ? 4.4 : -.1);
    if (L.phase === 'evening') for (const id of FOLK) { const g = byId(id); if (g && !g._gone) add('Talk to ' + T.NAMES[id], posOf(g), 2.5, () => talkTo(id), id === aim ? 2 : .5); }
    return out.sort((x, y) => x.d - y.d);
  }
  const knowsCrate = () => L.n > 2 && !!K.facts.egg && !!K.seen.opened;
  function openCrate(p) {
    if (knowsCrate()) {   // you have seen this: the nails come up, and it is in your arms
      const q = playerPos(); p = L.crate === 'player' ? q : p; L.crate = 'open'; L.eggAt = { x: p.x, z: p.z }; L.eggTouched = true; L.egg.where = 'player'; things.open(L.eggAt); api.sound('chestOpen'); things.sound.heart(); learn('crateOdd'); note('opened again');
      ui.caption(['You know these nails by now. The lid comes up, and it is in your arms before you have thought about it. It leans.', 'Nails, lid, straw. It turns over when it feels your hand, like somebody finding the cool side of a pillow.'][L.n % 2], 4600); ui.toast(`You are carrying the egg. It is ${C.warmth(L.egg.warm)}.`);
      const f = byId('farthing'); if (f && !f._gone && dist(posOf(f), q) < 9) setTimeout(() => say('farthing', L.n % 2 ? 'There it is. Every evening I think: perhaps it will be cheese.' : '(He has taken his hat off.)'), 2200); return; }
    K.seen.opened = true; save();
    // off your back it goes on the ground in front of you; you stay where you are
    if (L.crate === 'player') { const q = playerPos(), y = me().root.rotation.y, c = [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(([x, z]) => ({ x: Math.round(q.x) + x, z: Math.round(q.z) + z })).filter(c => W.cellPassable?.(c.x, c.z, me()) !== false && !W.occupantAt(c.x, c.z, me())).sort((a, b) => ((a.x - q.x) * Math.sin(y) + (a.z - q.z) * Math.cos(y)) - ((b.x - q.x) * Math.sin(y) + (b.z - q.z) * Math.cos(y)))[0]; if (c) p = c; }
    L.crate = 'open'; L.egg.where = 'open'; L.eggAt = { x: p.x, z: p.z }; things.open(L.eggAt); api.sound('chestOpen'); learn('crateOdd'); reveal(p);
    if (dist(playerPos(), p) < .6) { const q = playerPos(), c = [[0, 1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, -1]].map(([x, z]) => ({ x: Math.round(p.x) + x, z: Math.round(p.z) + z })).find(c => W.cellPassable?.(c.x, c.z, me()) !== false && !W.occupantAt(c.x, c.z, me())); if (c && dist(q, p) < .9) go(me(), c, .2); }   // half a step back: you were standing on it
    const f = byId('farthing'); if (f && !f._gone && dist(posOf(f), p) < 9) setTimeout(() => say('farthing', K.facts.farthing ? 'Well. There it is. I had hoped you would be a worse person than me.' : 'Oh, don\'t. Oh, you have.'), 9600);
  }
  // what you have carried all this way: the evening stands still for it
  let back = null;
  async function reveal(p) {
    const was = L; waiting++; toggleWait(false); W.tablefolkMenu?.close?.(); ui.talkingTo = null; L.revealing = true; document.body.classList.add('dm-shot'); ui.prompt(''); things.sound.thump?.(.35);
    if (!api.state.firstPerson) { const q = playerPos(), far = dist(q, p) > .3, c = api.state.camera; back = { alpha: c.alpha, beta: c.beta, radius: c.radius }; L.shot = { x: p.x, z: p.z, y: -.05, alpha: (far ? Math.atan2(p.z - q.z, p.x - q.x) : Math.PI / 2) + .55, beta: .82, radius: 4.6 }; }
    try { ui.caption('The nails come up one at a time, shrieking. Then the lid, and a breath of warm air that smells of a snuffed candle.', 4200); await sleep(4600); if (L !== was) return;
      things.sound.heart(); ui.caption('Straw, scorched at the edges. And in the straw an egg, as big as a good cheese, the colour of a fire somebody has banked for the night.', 5200); await sleep(5600); if (L !== was) return;
      things.sound.heart(); ui.caption('It rocks. Nobody touched it.', 2600); await sleep(2600);
    } finally { waiting--; document.body.classList.remove('dm-shot'); if (L === was) { L.revealing = false; L.shot = null; } }
  }
  function readBook() {
    if (K.pages >= T.BOOK.length) { ui.pages(T.BOOK, 'The Worm of Cold Supper'); return; }
    if (!L.pagesLeft) { ui.toast('The lamp is bad and the writing is worse. More tomorrow.'); return; }
    const from = K.pages, list = T.BOOK.slice(from, from + L.pagesLeft); K.pages = Math.min(T.BOOK.length, from + L.pagesLeft); L.pagesLeft = 0; save();
    ui.pages(list, 'The Worm of Cold Supper', K.pages < T.BOOK.length ? 'The lamp gutters. The rest will have to wait for another evening.' : '').then(() => { for (const [, , f] of list) for (const x of f) learn(x); });
  }
  // E does the first of them, Q the second: both stand on the screen
  function nearby() { const l = busy() || ui.covered || ui.talkingTo === 'supper' || L.phase === 'midnight' && (L.facing || L.given) ? [] : actions(), a = l[0]; lastNear = a || null; lastNext = a && !pumping && l.find(x => x.label !== a.label) || null; ui.prompt(a?.label || '', lastNext?.label || ''); }
  const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  const onKey = e => {
    if (!started || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase();
    if (ui.covered) { if (/^[^ej]$/.test(k) && k !== ' ' || e.repeat) keyedAt = performance.now(); if (/^(enter|e| |escape|j)$/.test(k) || WALK.test(k)) { if (WALK.test(k)) { e.preventDefault(); e.stopImmediatePropagation(); KEYS.delete(k); return; } e.preventDefault(); e.stopImmediatePropagation(); if (!writing() && performance.now() - ui.cardAt > 700) ui.next(); } return; }
    const c = chat();
    if (document.activeElement === c && c) {
      // a key that was already down when the box took the cursor (walking, or the first letter of a sentence) repeats into it on its
      // own: "wasssssssswwww", "ffffffff" (the owner, 2026-12-20). Only a key pressed in the box may repeat there
      if (e.repeat && !((downAt[k] ?? -1e9) > chatAt)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (e.repeat && /^[wasd]$/.test(k) && c.value.trim().toLowerCase() === k) { e.preventDefault(); c.value = ''; keyedAt = -1e9; W.tablefolkMenu?.close?.(); c.blur(); return; }   // a walking key held down was never a sentence: he walks off
      // a menu opened under a walking hand, and the step went into the box: "w" and then "1" is a choice, not the sentence "w1"
      if (!e.repeat && /^[1-9]$/.test(k) && /^[wasd]{1,3}$/i.test(c.value) && +k <= (W.tablefolkMenu?.active?.items?.length || 0)) { e.preventDefault(); e.stopImmediatePropagation(); c.value = ''; keyedAt = -1e9; draftTo = null; c.blur(); W.tablefolkMenu.offer(k); return; }
      if (k === 'escape' && draft()) c.value = ''; else if (e.key.length === 1 || k === 'backspace') keyedAt = performance.now(); return;
    }
    if (!typing() && c?.offsetParent && e.key.length === 1 && !e.repeat && writing()) { e.stopImmediatePropagation(); c.focus(); keyedAt = performance.now(); return; }   // the rest of a sentence, or the next one
    if (!typing() && k === 'enter' && writing()) { e.preventDefault(); e.stopImmediatePropagation(); if (draft()) c.focus(); return; }
    if (!typing() && (/^forge_/.test(W.tablefolkMenu?.active?.id || '') && /^[et]$/.test(k) || k === 'e' && !draft() && performance.now() - pushedAt < 2500)) { e.preventDefault(); e.stopImmediatePropagation(); return; }   // the hand was still on the bellows
    // a letter while somebody waits for an answer begins a sentence: it goes to the chat box, not to the game's shortcuts
    if (typing()) return; const box = W.tablefolkMenu?.active, now = performance.now(); if (box !== boxSeen) { boxSeen = box; boxAt = now; }
    if (e.key.length === 1 && !e.repeat && c?.offsetParent) {
      const text = hand.down(e.key, now, { talking: !!box || waiting > 0 });
      if (text != null) { e.stopImmediatePropagation(); later(null); holdT(false); KEYS.clear(); c.value = text; c.focus(); c.setSelectionRange?.(text.length, text.length); keyedAt = now; hand.clear(); note('a sentence'); return; }   // (and this letter lands after it)
    }
    if (box && /^[a-z]$/.test(k)) {   // W A S D and E are no sentence yet: a box that opens under a walking hand does not write them down. Held, they walk away from a talk
      e.stopImmediatePropagation(); if (!WALK.test(k)) { e.preventDefault(); return; }
      if (e.repeat && downAt[k] > boxAt && now - boxAt > 500 && FOLK.some(i => box.id === 'dm_' + i)) W.tablefolkMenu.close(); return;
    }
    if (box) return;
    if (k === 'tab') { e.preventDefault(); e.stopImmediatePropagation(); return; }   // the engine's adventurer sheet (health, gold, attack) is another kind of game
    if (!/^[a-z]$/.test(k) || WALK.test(k)) return; e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat) return;   // and so are its other letters (camera, window view, attack, map)
    if (k === 'e') { const said = lastNear?.label; if (pumping) act(); else later(() => act(said), hand.alone(now) ? 150 : 400); }
    else if (k === 'q') { const said = lastNext?.label; if (said) later(() => act(said, true), hand.alone(now) ? 150 : 400); }
    else if (k === 't') { if (warp > 1) { toggleWait(false); hand.clear(); } else holdT(true); }
    else if (k === 'j') later(() => ui.notebook(K, L, T, C), 260);
    else if (k === 'v') later(() => W.tablefolk.setCameraView(api.state.firstPerson ? 'follow' : 'first'), 420);
  };
  // E, J and V wait a moment for the next letter: with one behind it, it was a word. T is held down, which no word does.
  const hand = createRun(), downAt = {}; let boxSeen = null, boxAt = 0, laterT = 0, holding = 0;
  const later = (f, ms) => { clearTimeout(laterT); const go = () => { if (started && !writing() && !typing() && !W.tablefolkMenu?.active && !ui.covered) f(); }; laterT = f ? setTimeout(() => { laterT = setTimeout(go, 40); }, ms - 40) : 0; };   // (in two steps: after a busy frame the timer would come before the letters that were typed in it)
  function holdT(on) {
    if (on) { if (L.phase !== 'evening' || holding) return; ui.holding(HOLD_T); holding = setTimeout(() => { holding = 0; ui.holding(0); hand.clear(); if (!writing() && !typing()) toggleWait(); }, HOLD_T); return; }
    if (!holding) return; clearTimeout(holding); holding = 0; ui.holding(0);
  }
  const onUp = e => { const k = (e.key || '').toLowerCase(), now = performance.now(); if (k.length === 1) hand.up(k, now); if (k === 't' && holding) { holdT(false); if (hand.alone(now)) setTimeout(() => { if (started && !writing() && !ui.covered && now - toldT > 6000) { toldT = now; ui.toast('Hold T down to let time pass.'); } }, 450); } };
  let toldT = -1e9, chatAt = -1e9; const onFocus = e => { if (e.target?.id === 'chatInput') chatAt = performance.now(); }; W.addEventListener('focusin', onFocus, true);
  const onDown = e => { const k = (e.key || '').toLowerCase(); if (!e.repeat) downAt[k] = performance.now(); };
  W.tablefolkOwnLetters = true;   // (app/sentence-keys.js leaves the letters to onKey)
  W.addEventListener('keydown', onDown, true); W.addEventListener('keydown', onKey, true); W.addEventListener('keyup', onUp, true);
  // said: what stood on the screen when the key went down. Somebody who walks by in the moment after does not take its place
  function act(said, only = false) { const l = actions(), a = typeof said === 'string' && l.find(x => x.label === said) || (only ? null : l[0]); if (!a && only) return; if (a) { if (warp > 1) toggleWait(false); a.run(); nearby(); } else ui.toast('Nothing to do here. Walk up to a person or a thing and press E. (Hold T: time passes.)'); }
  ui.onPrompt = second => second ? lastNext && act(lastNext.label, true) : act();

  // ---------------------------------------------------------------- midnight
  // The camera at midnight: behind you, looking at him. Dragging it yourself wins for six seconds.
  let morningAt = -1e9, turnedAt = -1e9; const onDrag = e => { if (e.buttons & 1) turnedAt = performance.now(); };
  W.addEventListener('pointermove', onDrag, true);
  const watch = api.scene.onBeforeRenderObservable.add(() => {
    const st = api.state, cam = st.camera, d = drake.pos; if (!cam || st.firstPerson || st.cameraMode !== 'follow') return;
    if (L.phase === 'morning' && started) {   // the ending: him going home, then the green with everyone on it
      const f = d.x > -17 && performance.now() - morningAt < 7800 ? { x: d.x, z: Math.min(12, d.z) } : { x: 0, z: 2.5 }, p = playerPos(), k = Math.min(.05, api.scene.getEngine().getDeltaTime() / 1000) * 1.2; st._dmCam = true; st.followOffset ||= new B.Vector3(0, 0, 0);
      st.followOffset.x += (f.x - p.x - st.followOffset.x) * k; st.followOffset.z += (f.z - p.z - st.followOffset.z) * k; st.followOffset.y += (1 - st.followOffset.y) * k; const a = -Math.PI / 2 + .5; cam.alpha += Math.atan2(Math.sin(a - cam.alpha), Math.cos(a - cam.alpha)) * k; cam.beta += (1.12 - cam.beta) * k; cam.radius += (15 - cam.radius) * k; return;
    }
    if (L.shot) {   // a moment nobody should miss: the camera goes in close to it
      const p = playerPos(), k = L.shot.cut ? 1 : 1 - Math.exp(-Math.min(.05, api.scene.getEngine().getDeltaTime() / 1000) * 1.8); if (L.shot.cut && cam.upperRadiusLimit < L.shot.radius) cam.upperRadiusLimit = L.shot.radius; st._dmCam = true; st.followOffset ||= new B.Vector3(0, 0, 0); st.followOffset.x += (L.shot.x - p.x - st.followOffset.x) * k; st.followOffset.z += (L.shot.z - p.z - st.followOffset.z) * k; st.followOffset.y += ((L.shot.y ?? .9) - st.followOffset.y) * k;
      cam.alpha += Math.atan2(Math.sin(L.shot.alpha - cam.alpha), Math.cos(L.shot.alpha - cam.alpha)) * k; cam.beta += ((L.shot.beta || 1.05) - cam.beta) * k; cam.radius += (L.shot.radius - cam.radius) * k; return;
    }
    if (st._dmCam && L.phase === 'evening') { const a = Math.PI / 2; st.followOffset = null; st._dmCam = false; const v = back || { alpha: a, beta: .92, radius: 16 }; back = null; cam.alpha = v.alpha; cam.beta = v.beta; cam.radius = v.radius; return; }
    const on = started && !ended && L.phase === 'midnight' && d.x > -17 || L.phase === 'midnight' && L.dead; if (!on) { if (st.followOffset && st._dmCam) { st.followOffset = null; st._dmCam = false; } return; }
    const dt = Math.min(.05, api.scene.getEngine().getDeltaTime() / 1000), p = playerPos(), dx = d.x - p.x, dz = d.z - p.z, l = Math.hypot(dx, dz) || 1, k = 1 - Math.exp(-dt * 1.3), box = !!W.tablefolkMenu?.active, near = Math.min(5, l * (box || inSmithy(p) ? .24 : .42)) - (box ? 1.2 : 0); st._dmCam = true;
    st.followOffset ||= new B.Vector3(0, 0, 0); st.followOffset.x += (dx / l * near - st.followOffset.x) * k; st.followOffset.z += (dz / l * near - st.followOffset.z) * k; st.followOffset.y += (1 - st.followOffset.y) * k;
    if (performance.now() - turnedAt < 6000) return;
    const a = Math.atan2(-dz, -dx) + .32, da = Math.atan2(Math.sin(a - cam.alpha), Math.cos(a - cam.alpha)); cam.alpha += da * k; const wide = box || inSmithy(p); cam.beta += ((wide ? .98 : 1.12) - cam.beta) * k; cam.radius += (Math.min(21, (wide ? 14.5 : 12) + l * (wide ? .42 : .3)) - cam.radius) * k;
  });
  const live = t => t === run && !ended;
  // At eye level the view turns to whoever speaks, unless the player has just turned it himself
  let looking = null, eyeYaw = null, eyeMine = -1e9;
  function eye(g, y = 0, ms = 2600) { if (!api.state.firstPerson || !g || L.phase === 'opening' || g._gone) return; looking = { g, y, until: performance.now() + ms }; }
  // a door is as wide as you are: walking at its frame, or at the wall beside it, slides you into it (QA 2026-12-19: an hour on a post)
  const DOORS = [[9, 4.5, 'z', .45], [15, -3, 'x', 0], [7, -11, 'z', 0]]; let jamAt = null, jam = 0;
  function doors() {
    const g = me(), w = g && { x: (g.logicalPos || g.root.position).x, z: (g.logicalPos || g.root.position).z }, dt = Math.min(.05, api.scene.getEngine().getDeltaTime() / 1000); if (!w || g.turnMove || !KEYS.size || typing()) { jamAt = null; jam = 0; return; }
    const y = api.state.fpYaw || 0, c = api.state.camera?.alpha || 0, f = api.state.firstPerson ? { x: Math.sin(y), z: Math.cos(y) } : { x: -Math.cos(c), z: -Math.sin(c) }, n = (...k) => k.some(x => KEYS.has(x)) ? 1 : 0, a = n('w', 'arrowup') - n('s', 'arrowdown'), b = api.state.firstPerson ? 0 : n('d', 'arrowright') - n('a', 'arrowleft'), v = { x: f.x * a + f.z * b, z: f.z * a - f.x * b };
    for (const [x, z, across, half] of DOORS) { const on = across === 'z' ? 'x' : 'z', along = { x, z }[on] - w[on], o = { x, z }[across] - w[across], off = Math.sign(o) * Math.max(0, Math.abs(o) - half); if (Math.abs(along) > 2.4 || Math.abs(off) > 1.6 || Math.abs(along) > .15 && Math.sign(v[on]) !== Math.sign(along) || Math.abs(v[on]) < .55) continue;
      if (jamAt != null && Math.abs(w[on] - jamAt) < dt * .7) jam += dt; else jam = 0; jamAt = w[on]; if (jam > .1 && Math.abs(off) > .03) { w[across] += Math.sign(off) * Math.min(Math.abs(off), dt * 2.2); W.setCharacterLogicalPosition?.(g, new W.BABYLON.Vector3(w.x, 0, w.z)); } return; }
    jamAt = null; jam = 0;
  }
  // the bellows are built in code, and no square of the map: you do not stand in them, and nor does whoever pumps
  const LUNG = { x: P.forge.x, z: P.forge.z + 1.15, r: .85 };
  function solid() { for (const g of [me(), byId('rusk'), byId('pike')]) { if (!g || g._gone || g.turnMove) continue; const p = g.logicalPos || g.root.position, dx = p.x - LUNG.x, dz = p.z - LUNG.z, d = Math.hypot(dx, dz); if (d >= LUNG.r - .01) continue;
      // and walking straight at them you go round, as round an anvil: by the south to the east, where the smithy is (the forge and the wall are on the other sides)
      const a = (d > .05 ? Math.atan2(dz, dx) : 0) + (dx > .5 ? 0 : dz > -.1 ? -.05 : .05), wall = Math.cos(a) * LUNG.r < -.67;   // (and not into the wall behind them: nobody walks out of a wall)
      W.setCharacterLogicalPosition(g, wall ? V(LUNG.x - .67, LUNG.z + .53) : V(LUNG.x + Math.cos(a) * LUNG.r, LUNG.z + Math.sin(a) * LUNG.r));
    }
  }
  const eyeObs = api.scene.onBeforeRenderObservable.add(() => {
    doors(); solid();
    const st = api.state; if (!st.firstPerson) { looking = null; eyeYaw = null; return; } const now = performance.now();
    if (eyeYaw != null && Math.abs(Math.atan2(Math.sin(st.fpYaw - eyeYaw), Math.cos(st.fpYaw - eyeYaw))) > .004) { eyeMine = now; if (looking && now - looking.until + 2600 > 250) looking = null; }
    if (looking && now < looking.until && now - eyeMine > 900) { const q = looking.g.root.position, p = playerPos(), a = Math.atan2(q.x - p.x, q.z - p.z), d = Math.hypot(q.x - p.x, q.z - p.z), da = Math.atan2(Math.sin(a - st.fpYaw), Math.cos(a - st.fpYaw)), k = 1 - Math.exp(-Math.min(.05, api.scene.getEngine().getDeltaTime() / 1000) * 5); if (Math.abs(da) > .12 || looking.on) { looking.on = Math.abs(da) > .02; st.fpYaw += da * k; } let y = looking.y + (d < 4 ? .13 + .16 / Math.max(.8, d) : 0);   // close to: the face above the box of choices, not behind it
      if (looking.g.id === 'dragon') { const h = drake.headTop(); y = -Math.max(-.1, Math.min(.5, Math.atan2(h.y - .35 - 1.5, Math.max(1, Math.hypot(h.x - p.x, h.z - p.z))))); } st.fpPitch += (y - (st.fpPitch || 0)) * k; }
    if (looking && now >= looking.until) looking = null;
    eyeYaw = st.fpYaw;
  });
  async function midnight(t) {
    L.phase = 'midnight'; note('midnight'); own.freeze(); W.tablefolkMenu?.close?.(); ui.talkingTo = null;
    things.sound.chime(); ui.caption(taproom(playerPos()) ? 'The mugs begin to chime against each other. They stop. They chime. Something is walking.' : 'The ground shakes a little. It stops. It shakes. Something is walking.', 5000);
    await sleep(2600); if (!live(t)) return;
    if (L.jobs.pike.gate) { say('pike', own.on && own.post('pike') ? 'No bell. (She puts her sword on the ground.) We said so.' : 'No bell. (She puts her sword on the ground, where he can see it.) I\'ll walk him in.'); things.lantern(true, 'pike'); } else if (!L.pikeLooks) { things.sound.bell(.9); if (L.egg.where === 'forge') { L.bellRang = true; L.egg.warm = Math.max(0, L.egg.warm - .25); learn('bell'); setTimeout(() => ui.caption('Captain Pike is ringing the bell. In the forge, something flinches.', 5000), 2500); } }
    if (L.haul >= 1 && L.jobs.pike.aim) say('pike', L.pikeKnows ? 'Gate. Nobody looses until I say. Wind her.' : "He's at the gate. Wind her. ...Where's Midge?");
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
  async function onTheRoad(t) {
    const id = L.egg.where, g = byId(id); L.roadEnd = id === 'midge'; if (g._gone) { g._gone = false; g.root.setEnabled(true); } stop(g); held[id] = true; put(g, id === 'midge' ? { x: 1, z: 7 } : { x: 1, z: 6 }, [0, 1]); const p = posOf(g); drake.face(p);
    ui.caption(id === 'midge' ? 'There is a very small lantern in the middle of the road. He stops in front of it.' : 'Mr. Farthing is coming back up the road, much faster than he left. He stops. He holds it out.', 5500); await drake.look(5600); if (!live(t)) return;
    say(id, id === 'midge' ? 'I gave it back. I said sorry and everything.' : 'Take it. Take it! I never even looked at it for long.'); await sleep(4200); if (!live(t)) return; learn('searching'); learn('egg'); L.given = { warm: Math.min(.2, L.egg.warm) }; L.egg.where = 'given'; drake.take(); await sleep(4200); if (!live(t)) return;
    voice('IT IS COLD.'); learn('coldGift'); learn('warm'); await sleep(3600); if (!live(t)) return; if (id === 'midge') { say('midge', 'Why isn\'t it moving?'); K.seen.road = true; save(); await sleep(3800); }
  }
  let heardIt = false;
  async function searchVillage(t) {
    heardIt = false;
    drake.patience = C.PATIENCE(L.n); await drake.enter(); const stopped = () => !live(t) || L.dead || L.given;
    if (stopped()) return; if (own.on) { await own.meet(t); if (stopped()) return; }   // what the village made of your plan
    // somebody is already standing in the road with it
    if (L.egg.where === 'midge' || L.egg.where === 'farthing') return onTheRoad(t);
    const way = C.route(L); let saw = false;
    for (const s of way) {
      if (stopped()) return; if (L.egg.where === 'player') break;                     // he smells it in your hands
      if (s.kind === 'supper') { await drake.walk(s.x, s.z, 2.4); if (stopped()) return; drake.face(L.supper); await drake.eat(); if (stopped()) return; things.eaten(); drake.patience++; learn('supper'); voice('THAT IS A VERY SMALL PLATE.'); await drake.wait(3500); }
      else if (s.kind === 'stop') { await drake.walk(s.x, s.z, 1); if (stopped()) return; ui.caption('He stops exactly where you stopped, with his nose to the ground.', 3500); await drake.look(4500); if (L.egg.where !== 'player') drake.patience--; }
      else { const b = C.BUILDINGS[s.b]; await drake.walk(b.look.x, b.look.z, .6); if (stopped()) return; drake.face(b); if (!saw) { saw = true; learn('searching'); } ui.caption(`He puts his eye to ${s.b === 'goose' ? 'the window of the Goose' : 'the smithy door'}.`, 3500); await drake.look(3600); if (stopped()) return;
        if (s.egg) { heardIt = true; ui.caption(s.b === 'smithy' ? 'All he can see in there is fire. He holds quite still. He is listening to something.' : 'He holds quite still, with one ear against the wall. He is listening to something.', 4200); things.sound.heart(); await drake.wait(3600); break; } drake.patience--; }
      if (drake.patience <= 0) break;
    }
    if (stopped()) return;
    const ok = await parley(t); if (!live(t) || L.dead || ok) return;
    // out of patience: he burns what is in front of him, then the next thing, then you
    const order = ['goose', 'smithy', 'watch'].sort((a, b) => dist(C.BUILDINGS[a].look, drake.pos) - dist(C.BUILDINGS[b].look, drake.pos)).slice(0, L.plan === 'water' ? 3 : 2);
    for (const b of order) { const q = C.BUILDINGS[b]; await drake.walk(q.look.x, q.look.z, .8, 2.6); if (stopped()) return; drake.face(q); await drake.wait(500); drake.breathe(); await sleep(1300); if (!live(t)) return; if ((L.wet[b] || 0) >= C.SOAKED) { things.steam(q); ui.caption(`${q.name[0].toUpperCase() + q.name.slice(1)} steams. It does not catch.`, 3500); await drake.wait(3200); continue; }
      L.burned.push(b); (L.fire ||= {})[b] = 1; things.burn(b, q); ui.caption(`${q.name[0].toUpperCase() + q.name.slice(1)} is burning.${L.plan === 'water' ? ' Water!' : ''}`, 3000); const r = byId(b === 'goose' ? 'rusk' : b === 'smithy' ? 'hodge' : 'pike'); if (r) say(r, { goose: 'I think out, now.', smithy: 'My nails!', watch: 'My *log!*' }[b]); await drake.wait(2600); }
    if (L.plan === 'water' && L.burned.length) { const t0 = performance.now(); while (performance.now() - t0 < 22000 && L.burned.length && live(t)) { drake.face(playerPos()); await sleep(500); } }
  }
  const voice = s => { ui.voice(s); things.sound.growl(); const g = byId('dragon'); eye(g, -.06, 5200); if (g) { g._said = []; try { api.say(g, s[0] + s.slice(1).toLowerCase(), true); for (const b of api.state.bubbles || []) if (b.agent === g) b.div.dataset.dm = '1'; } catch {} } note('dragon', s); };
  // at eye level and under his wing: you step back until you can see his face
  async function room(t) {
    const p = playerPos(), q = drake.pos, l = dist(p, q) || 1; if (!api.state.firstPerson || L.phase !== 'midnight' || taproom(p) || inSmithy(p) || l >= 5.4) return;
    const c = api.freeCell(Math.round(q.x + (p.x - q.x) / l * 6.4), Math.round(q.z + (p.z - q.z) / l * 6.4), 3); if (!c || dist(c, q) <= l) return;
    go(me(), c, .5); for (let i = 0; i < 20 && live(t) && me().turnMove; i++) await sleep(150);
  }
  const lieDown = async t => { if (api.state.firstPerson) await room(t); drake.face(playerPos()); await drake.faced(); if (live(t)) drake.rest(); };
  // "WHERE?" A menu and a text box; the words are read by dragon-core.js answer(), at every level of AI
  async function parley(t) {
    // at eye level you are where you can see him: at the window, or in the smithy door
    if (api.state.firstPerson && L.phase === 'midnight') { const p = playerPos(), to = taproom(p) ? { x: 13, z: 0 } : inSmithy(p) ? { x: -11, z: 4 } : null; if (to && dist(p, to) > 1.2) go(me(), to, .6); }
    await room(t);
    await drake.toPlayer(playerPos, L.phase === 'opening'); await quiet(); if (!live(t) || L.dead) return false;
    L.facing = true; let told = null, named = false, asked = 0, pleaded = false, line = 'WHERE?';
    for (let turn = 0; turn < 6 && drake.patience > 0; turn++) {
      voice(line); L.asked = true; if (told) await drake.wait(3600); if (L.n > 1) learn('searching');
      const egg = L.egg.where === 'player', have = egg || /^(hearth|forge)$/.test(L.egg.where), fire = L.egg.where === 'hearth', forge = L.egg.where === 'forge', known = !egg && !fire && (L.whereKnown || K.facts.where || L.crate === 'player' && (K.facts.egg || K.facts.crateOdd));
      const items = [egg && { id: 'here', label: 'Here. (Give him the egg.)' }, forge && { id: 'here', label: 'Here. (Stand aside from the forge.)' }, fire && { id: 'here', label: "By the fire, in there. I kept it warm. (Bring it to him.)" }, known && { id: 'tell', label: L.crate === 'player' ? "It's on my back. Here." : `In a crate, ${C.HIDES[C.hideFor(L.n)].where}.` }, K.facts.name && !named && { id: 'name', label: 'Marigold.' }, { id: 'question', label: "Where's what?" }, { id: 'deny', label: "I don't know." }, { id: 'plea', label: 'Please.' }].filter(Boolean);
      let said = told || await Promise.race([hearAnswer(items, line, have), silence(26000, t)]); if (have && drake.words && /^(plea|deny|question)$/.test(said) && await handsOver(drake.words)) said = 'here'; drake.onWords = null; if (!live(t) || L.dead) return false; W.tablefolkMenu?.close?.(); note('answer', said); L.lastAnswer = said; told = null;
      if ((said === 'here' || said === 'tell') && (egg || fire || forge)) return give(t);
      if (said === 'here' || said === 'tell') { if (L.crate === 'hidden' || L.crate === 'farthing' || L.crate === 'player' || L.egg.where === 'open') return dig(t); line = 'THERE IS NOTHING THERE.'; drake.patience--; }
      else if (L.n > 1 && drake.words && (said === 'deny' && !/\b(?:don'?t|do not) (?:\w+ )?know|\bno idea\b|\blost\b/i.test(drake.words) || !/^(?:name|threat)$/.test(said) && IDEAS.some(([re]) => re.test(drake.words))) && !(L.ideas ||= {})[drake.words] && await idea(t, drake.words)) { L.ideas[drake.words] = true; if (!live(t)) return false; line = have ? (egg ? 'WHAT IS THAT, IN YOUR ARMS?' : 'I CAN HEAR IT. IT IS QUITE NEAR. WHERE?') : 'WHERE?'; if (asked++) drake.patience--; }
      else if (said === 'name') { const also = C.answer(String(drake.words || '').replace(/\bmar[iy]gold\b/ig, ' ')); if (!named && /^(here|tell)$/.test(also)) told = also; if (!named) { named = true; drake.patience++; voice('WHO TOLD YOU THAT NAME?'); await drake.wait(3200); line = told ? 'NOBODY HAS SAID IT FOR A LONG TIME.' : 'NOBODY HAS SAID IT FOR A LONG TIME. WHERE?'; learn('name'); } else { line = 'YES. WHERE?'; drake.patience--; } }
      else if (have && said !== 'threat') {   // it is there, and he can hear it: he does not ask as if he had no idea
        const near = egg ? 'WHAT IS THAT, IN YOUR ARMS?' : 'I CAN HEAR IT. IT IS QUITE NEAR. WHERE?'; asked++;
        line = said === 'plea' ? (/\bsorry|forgive\b/i.test(drake.words || '') ? 'SORRY IS A SMALL WORD. ' : 'I DID NOT COME FOR YOUR HOUSES. ') + near : said === 'question' && asked < 2 ? 'WHAT WAS TAKEN. IT IS THE SIZE OF YOUR HEAD. ' + near : near; if (asked > 1) drake.patience--; }
      else if (said === 'question') { line = L.n === 1 ? 'IT IS ON YOUR HANDS.' : asked++ ? 'IT IS ON YOUR HANDS. WHERE?' : 'WHAT WAS TAKEN. IT IS THE SIZE OF YOUR HEAD, AND IT IS COLD. WHERE?'; if (asked > 1 || L.n === 1) drake.patience--; }
      else if (said === 'plea') { line = L.n === 1 ? 'IT IS ON YOUR HANDS.' : 'I DID NOT COME FOR YOUR HOUSES. WHERE?'; if (pleaded || L.n === 1) drake.patience--; pleaded = true; }
      else if (said === 'threat') { line = 'YES. THEY SAID THAT ALSO.'; drake.patience -= 2; }
      else { line = 'IT IS ON YOUR HANDS.' + (drake.patience > 1 ? ' WHERE?' : ''); drake.patience--; }
    }
    // he burns what hides it from him, not what holds it out or keeps it warm: he helps himself
    if (live(t) && !L.dead && L.lastAnswer !== 'threat' && /^(player|hearth|forge)$/.test(L.egg.where)) { ui.caption('He does not wait to be told any longer. He lowers his head to it.', 4200); await drake.wait(2600); return live(t) ? give(t) : false; }
    if (live(t) && !L.dead) { voice(line.replace(/ WHERE\?$/, '')); await drake.wait(2200); } L.facing = false; return false;
  }
  // he waits for an answer, but not for ever; somebody writing one is not silence
  async function silence(ms, t) { let left = ms, was = performance.now(); while (left > 0 && live(t)) { await sleep(200); const n = performance.now(); if (!writing()) left -= n - was; was = n; } return 'deny'; }
  // it lies in your arms, and the sentence was no plain "here": a model says whether you were holding it out
  async function handsOver(text) { if (!brain()) return false; const a = await model(null, null, 12, { messages: [{ role: 'system', content: 'Answer with one word: yes or no.' }, { role: 'user', content: `A porter is holding a dragon's lost egg. The dragon has asked where it is. The porter says: "${String(text).replace(/"/g, "'").slice(0, 240)}"\nIs the porter giving it back, or telling the dragon to take it?` }], temperature: 0, ms: 4000 }); note('hands over', a); return /^\W*yes\b/i.test(a || ''); }
  function hearAnswer(items, line, have = false) {
    return new Promise(done => {
      const late = drake.late; drake.late = null; if (late && performance.now() - late.at < 7000) { drake.words = late.text; done(C.answer(late.text, { have })); return; }   // said while he was still speaking
      drake.onWords = text => { drake.onWords = null; drake.words = text; done(C.answer(text, { have })); };
      W.selectCharacter?.(byId('dragon'));
      W.tablefolkMenu.open({ id: 'dm_dragon', title: 'The dragon', text: line, other: true, take: takes('dragon', t => drake.hear(t)), items: items.map(i => ({ ...i, keywords: [], set: { dm_pick: i.id } })) }, { agentId: 'dragon' }).then(r => { if (r?.item) { drake.onWords = null; drake.words = r.text && !/^(click|key)$/.test(r.how) ? r.text : ''; done(r.text && !/^(click|key)$/.test(r.how) && !/^\d+$/.test(r.text) ? C.answer(r.text, { have }) : r.item.id); } });
    });
  }
  // What you put to him in your own words, besides where it is: he answers it. What he cannot do, he says he cannot.
  const WAITS = /\b(wait|not yet|(?:more|little|bit of) (?:time|while|longer)|(?:few|couple of|five|ten|one|some) (?:more )?minutes?|nearly (?:ready|there|done|awake)|almost (?:ready|there|done|awake)|let it (?:finish|cook|get)|a moment|hold on|patien\w+)\b/i;
  const IDEAS = [
    [BREATHE, 'MY FIRE ENDS THINGS. IT HAS NEVER BEGUN ONE.'],
    [/\b(?:sing|song|lullaby|hum|story)\b/i, 'I KNEW A SONG. IT WAS VERY LONG AGO.'],
    [/\b(?:take|eat|have|burn) me\b|\bmy life\b|\binstead of (?:it|them|him|her)\b/i, 'I HAVE NO USE FOR YOU. YOU ARE VERY SMALL.'],
    [/\b(?:stay|live|sleep|rest|sit|lie down) (?:here|with us|with it|beside|by)\b|\bbe (?:our )?friends?\b/i, 'I HAVE A HILL. IT IS QUIET THERE.'],
    [/\b(?:gold|coins?|money|treasure|cheese|goose|reward|pay you|trade|swap|bargain|deal)\b/i, 'I DID NOT COME TO BUY.'],
    [/\b(?:pump|bellows|charcoal|carry|lift|your (?:wings?|claws?|tail)|fan|flap|blow)\b/i, 'I WOULD BREAK IT. I BREAK SMALL THINGS.'],
  ];
  async function idea(t, text) {
    const s = String(text || ''); if (!s.trim() && !L.plea || L.phase !== 'midnight') return false; const forge = L.egg.where === 'forge';
    if (forge && L.egg.warm < .97 && WAITS.test(s) && !L.waited) {   // he has waited longer than this
      L.waited = true; note('idea', 'wait'); voice('A LITTLE. I HAVE WAITED LONGER THAN THAT.'); ui.caption('He puts his chin on the ground outside the smithy door. The whole village holds its breath, except for the bellows.', 5200); drake.rest(); const t0 = performance.now();
      while (performance.now() - t0 < 17000 && L.egg.warm < .97 && live(t)) await sleep(250); if (!live(t)) return true; voice('NOW.'); await sleep(2200); return true; }
    const own2 = L.plea ? IDEAS[0] : IDEAS.find(([re]) => re.test(s)); L.plea = false; let line = own2?.[1] || null; if (line && (L.ideas ||= {})[line]) line = null; else if (line) L.ideas[line] = true;
    // what is left of it when the handing over, his name and the sorrys are taken out
    const rest = s.split(/(?<=[.!?])\s+|,\s+(?=(?:and|but|can|could|will|would|please|so|then)\b)/).filter(x => x.trim().split(/\s+/).length > 3 && !C.gives(x) && !/^\W*(?:i'm |i am |we're |we are )?(?:so |very )?sorry\b/i.test(x)).join(' ');
    if (!line && !own2 && rest && brain()) line = await hisWords(rest);
    if (!line && !own2 && !(L.ideas ||= {}).asked && /\b(?:(?:can|could|will|would|won't|couldn't) (?:you|we)|why don't (?:you|we)|let's|let us|how about|what if|you (?:could|should|must)|help (?:us|it|me)|please (?!don't|do not|spare|forgive))\b/i.test(rest)) { L.ideas.asked = true; line = 'I AM OLD. I CAME FOR ONE THING.'; }   // (asked for something, with no model to think about it)
    if (!line || !live(t)) return false; note('idea', line); voice(line); await sleep(2400 + line.length * 45); return true;
  }
  // an idea nobody has written an answer to: the model has him say no, or yes to what costs nothing, in a few old words
  async function hisWords(text) {
    const raw = await model(null, null, 30, { messages: [{ role: 'system', content: `You are a very old, very large dragon. Somebody stole your egg and you have walked to this village to fetch it. You are tired and sad, not cruel, and you speak slowly, in very few, plain words. You cannot work, carry, build, or warm an egg: you are too big, and your fire destroys. A porter speaks to you. Answer what the porter says, in ONE sentence of at most nine words. Do not promise anything. Do not ask anything. No names. Do not speak of the egg.\nExamples. Porter: Could you dance for us? You: Dragons do not dance. They land.\nPorter: My mother says dragons are made up. You: Tell her I am very tired.` }, { role: 'user', content: String(text).slice(0, 220) }], temperature: .4, ms: 4500 });
    const s = C.unstage(raw).replace(/["“”]/g, '').split('\n')[0].split(/(?<=[.!?])\s/)[0].trim(); note('his words', s);
    return s && s.split(/\s+/).length <= 13 && !/\?|\b(?:i will|i'll|i shall|we will|hatch\w*|marigold|farthing|porter|egg|here now|do not dance|made up|very tired)\b/i.test(s) ? s.replace(/[.!]*$/, '.').toUpperCase() : null;
  }
  async function give(t) {
    const from = L.egg.where, fire = from === 'hearth', yours = from === 'player', hot = from === 'forge', ready = hot && L.egg.warm >= .97; learn('searching'); learn('egg');
    L.given = { warm: L.egg.warm, forge: hot, hatched: ready };
    if (ready) return hatch(t);
    if (hot && await idea(t, drake.words)) { if (!live(t)) return true; if (L.egg.warm >= .97) { L.given.warm = L.egg.warm; L.given.hatched = true; return hatch(t); } L.given.warm = L.egg.warm; }
    if (hot) { drake.face(P.forge); ui.caption('He puts his head in at the smithy door, and looks into the fire for a long time.', 5000); await drake.look(4500); if (!live(t)) return true; voice('IT IS NEARLY AWAKE. NEARLY.'); await sleep(4200); if (!live(t)) return true; }
    if (fire) {   // you go in and fetch it, and carry it out to him
      ui.caption('You kneel down at the hearth and take it out of the embers.', 3500); go(me(), { x: 15, z: 2 }, .8); for (let i = 0; i < 30 && live(t) && (me().turnMove || dist(playerPos(), P.hearth) > 2.2); i++) await sleep(200); if (!live(t)) return true;
      L.egg.where = 'player'; things.sound.heart(); await sleep(900); const out = api.freeCell(2, 5, 2) || { x: 3, z: 5 };   // in front of him, not under his chin
      ui.caption('You bring it out to him in both hands.', 4500); go(me(), out, .6); for (let i = 0; i < 70 && live(t) && (me().turnMove || dist(playerPos(), out) > 1.2); i++) { await sleep(200); if (!me().turnMove) go(me(), out, .6); } if (!live(t)) return true; drake.face(playerPos()); eye(byId('dragon')); await sleep(700);
    }
    L.egg.where = 'given'; ui.caption((fire || yours ? 'He takes it from you as if it were glass.' : 'He takes it out as if it were glass.'), 5000); drake.take(); await sleep(4200); if (!live(t)) return true;
    if (hot) return true;
    if (await idea(t, drake.words) && !live(t)) return true;
    if (L.given.warm >= C.WARM) { voice('IT IS WARM. IT IS STILL ASLEEP.'); await sleep(4000); if (!live(t)) return true; voice('THAT IS A FIRE FOR SOUP. THE ONE THAT BENDS IRON WOULD WAKE IT.'); learn('forge'); await sleep(2600); } else { voice('IT IS COLD.'); learn('coldGift'); learn('warm'); }
    await sleep(3200); return true;
  }
  // the end of the evenings: the egg in the forge, everybody round it, and somebody who was asked a question and had an answer
  async function hatch(t) {
    drake.face(P.forge); things.sound.heart(); ui.caption('You stand aside. He puts his head in at the smithy door, and all the light in the room goes into his eye.', 5500); await drake.look(3600); if (!live(t)) return true; voice('IT IS WARM.'); await sleep(3000); if (!live(t)) return true; if (api.state.firstPerson) W.tablefolk.setCameraView('follow');   // what comes out of the egg is seen by everyone, wherever you stood
    L.shot = { x: P.forge.x + .8, z: P.forge.z + .4, alpha: 1.15, radius: 7.5 }; await sleep(1500); if (!live(t)) return true;
    things.sound.crack(); ui.caption('A crack. Another. Nobody breathes.', 3500); await sleep(3200); if (!live(t)) return true; say('rusk', L.jobs.rusk.bellows ? 'One for the table... and one for the door...' : 'Oh. Oh, look at that.'); await sleep(3000); if (!live(t)) return true;
    things.sound.crack(); await sleep(900); L.egg.where = 'hatched'; things.hatched(P.forge); hatchling(P.forge, .95); await sleep(1500); if (!live(t)) return true;
    pumping = null; ui.beat(null); const w = byId('hatchling'); ui.caption('It sits down in the coals, looks at everyone in turn, and sneezes.', 5000); try { W.playRig?.(w, 'idle', true); } catch {} things.sneeze(P.forge); await sleep(4600); if (!live(t)) return true;
    L.shot = null; await sleep(900); voice('THERE YOU ARE.'); await sleep(4200); if (!live(t)) return true; for (const id of ['pike', 'hodge', 'rusk', 'midge']) { const g = byId(id); if (g && !g._gone) W.playRig(g, 'cheer', true); } things.sound.cheer(); await sleep(2800); return true;
  }
  function hatchling(p, y = 0) { const g = byId('hatchling'); if (!g) return; g._gone = !p; g.root.setEnabled(!!p); put(g, p || { x: 18, z: -14 }, [1, 0]); L.baby = p ? { ...p, y } : null; }
  async function dig(t) {
    const h = L.crate === 'player' || L.egg.where === 'open' ? (L.eggAt || playerPos()) : C.HIDES[C.hideFor(L.n)]; L.given = null;
    voice('SHOW ME.'); await sleep(1800); if (!live(t)) return true; await drake.walk(...C.inArena(h), 1, 2.2); if (!live(t) || L.dead) return false;
    ui.caption('He breaks the crate open with one claw, carefully. He puts his nose to what is inside.', 5000); L.crate = 'open'; things.open(h); await drake.eat(); return give(t);
  }
  async function finish(t) {
    const v = C.verdict(L); L.end = v.end; note('end', v.end); if (own.on) { const was = L; L.causing = own.cause(v).then(s => { was.ownCause = s; }).catch(() => {}); }
    if (v.win) return morning(t);
    if (v.end === 'killed') {
      drake.die(); ui.caption('He goes down across the green.', 3500); things.sound.roar(); await sleep(3800); say('rusk', 'WE DID IT!'); for (const id of ['pike', 'hodge', 'rusk']) { const g = byId(id); if (g) W.playRig(g, 'cheer', true); }
      await sleep(2600); say('hodge', 'It was straight! Did you see? It was *straight!*'); await sleep(3600); things.sound.cry(); ui.caption('Under the cheering, there is a small sound.', 4000); await sleep(3600); things.sound.cry(); ui.caption('One by one, they stop.', 3500); await sleep(3200); ui.caption('Midge is the first to go and see.', 3000); await sleep(2800);
      K.killed++; K.awake.midge = true; learn('kill');
    } else if (v.end === 'cold') { learn('warm_hint'); await lieDown(t); if (!live(t)) return; ui.caption('He lies down with his nose beside it, and closes his eyes. He burns nothing. He waits for it to move.', 6000); await sleep(6500); }
    else if (v.end === 'asleep') { await lieDown(t); if (!live(t)) return; ui.caption('He lies down with his nose beside it, and his chin on the ground. He burns nothing. Everyone comes out to look.', 6000); await sleep(6500); if (!live(t)) return; ui.caption('It is very quiet. Then, somewhere, the first stroke of midnight.', 4500); things.sound.bell(.4); await sleep(4200); }
    else if (v.end === 'stood') { ui.caption('There is nothing left here that will burn. He lies down on the green, and puts his chin on the ground, and closes his eyes.', 6000); await lieDown(t); await sleep(6500); if (!live(t)) return; say('rusk', 'We did it! ...Did we do it?'); await sleep(3400); voice('WHERE?'); await sleep(3600); }
    else if (v.end === 'burned') { drake.face(playerPos()); drake.breathe(); await sleep(1400); }
    else { ui.caption('In his mouth, very small, it begins to cry.', 4500); things.sound.cry(); await sleep(4500); }
    if (!live(t)) return;
    // the goal was the houses, and the houses stand: said aloud, the first time, and that it changes nothing
    if (L.n > 1 && !L.burned.length && !K.facts.saved) { ui.caption('Nothing is burning. The Goose, the smithy, the watch house: all of it stands. You did what you set out to do.', 5600); await sleep(2200); if (!live(t)) return; say('rusk', 'It\'s all still here! We can have *breakfast!*'); await sleep(4200); if (!live(t)) return; things.sound.bell(.4); ui.caption('Twelve. It ought to be Friday. A bird starts up, the one that sings at six in the evening.', 5600); learn('saved'); await sleep(5800); if (!live(t)) return; }
    await round(v);
  }
  // the first morning in the game
  async function morning(t) {
    ended = true; L.phase = 'morning'; morningAt = performance.now(); pumping = null; ui.beat(null); ui.prompt(''); ui.goal(''); ui.names([]); ui.slate(L, C, K); ui.mark(null); if (api.state.firstPerson) W.tablefolk.setCameraView('follow'); ui.caption('It climbs his leg, and then his neck, and sits down between his ears. He turns round, which takes some time, and walks home.', 7000); things.lantern(false); setTimeout(() => ui.caption('And all the evenings arrive in everyone\'s head at once.', 5000), 8200); drake.leave(() => L.baby = { back: true });
    for (const id of FOLK) held[id] = true; const spots = { pike: [1, 3], hodge: [-3, 2], rusk: [3, 6], midge: [-1, 3], farthing: [-4, 5] }; for (const k of Object.keys(loads)) delete loads[k]; L.sack = L.bucket = false; things.update(L, { player: me(), farthing: byId('farthing'), midge: byId('midge'), pike: byId('pike'), loads: {}, folk: byId, dragon: drake }); setTimeout(() => go(me(), { x: 0, z: 5 }, .6), 6000);
    for (const id of FOLK) { const g = byId(id); if (g) { if (g._gone) { g._gone = false; g.root.setEnabled(true); } go(g, { x: spots[id][0], z: spots[id][1] }, .6); } }
    const t0 = performance.now(), T0 = 24, T1 = 31.2, dur = 16000;
    while (performance.now() - t0 < dur) { const k = (performance.now() - t0) / dur; W.tablefolkSky?.setTimeOfDay((T0 + (T1 - T0) * k) % 24); L.min = (T0 + (T1 - T0) * k) * 60; ui.clock({ ...L, min: L.min }, K, C, 1, false); await sleep(250); }
    const st = K.stats, N = k => C.evening(k).slice(8), lines = [
      ['rusk', st.ran ? `I ran. ${st.ran === 1 ? 'Once' : N(st.ran) + ' times'}. And then one time I didn't.` : 'I remember all of it. Is there any goose?'],
      ['hodge', st.bolts ? `I made ${N(st.bolts)} bolt${st.bolts > 1 ? 's' : ''}. I haven't made one of *anything* since spring.` : 'Look at that fire. I did that. With *these*.'],
      ['pike', st.buckets > 20 ? `${st.buckets} buckets of water. I counted. I'll need a bigger log.` : K.killed ? 'We killed him. I remember. (She looks at him for a while.) I\'m glad it didn\'t count.' : 'It\'s Friday. Nothing in the log for Friday. (She writes: "Friday.")'],
      ['midge', "It sneezed on me. I'm telling *everyone*."], ['farthing', "Oh. (He is looking at the light.) It's tomorrow."]];
    for (const [id, l] of lines) { say(id, l); if (/\(/.test(l)) ui.caption(`${T.NAMES[id]}: ${clean(l)}`, 3600); await sleep(3700); }
    K.won = K.n; save(); note('won', K.n); await quiet(); await ui.credits(K, C); try { localStorage.removeItem(SAVE); } catch {} api.flag('dawn', true);
  }

  // ---------------------------------------------------------------- going round
  async function round(v) {
    const t = ++run; ended = true; ui.prompt(''); await quiet(); W.tablefolkMenu?.close?.(); drake.onWords = null; if (L.causing) await Promise.race([L.causing, sleep(12500)]); await ui.white(true, v.end === 'burned');
    const c = L.ownCause || C.cause(L, v, K), standing = Object.keys(C.BUILDINGS).filter(b => !L.burned.includes(b)).map(b => C.BUILDINGS[b].name);
    const r = { n: L.n, end: v.end, cause: c, standing, saved: L.n > 1 && !L.burned.length, shots: L.shots.length, learned: (L.n === 1 ? 2 : 0) + L.learned.filter(f => T.FACTS[f]).length + L.learned.filter(f => /^pred_/.test(f)).length };
    K.last = M.keepLast(L, v); K.reckonings.push(r); const hint = C.lead(K, L, v); K.n++; if (K.n >= 7 && !K.awake.midge) K.awake.midge = true; if (v.end === 'asleep') learn('warm'); if (L.roadEnd) K.seen.road = true; if (K.n === 2) { K.preds.tray = K.preds.cow = true; learn('goal'); learn('searching'); }
    save(); const t0 = performance.now(); resetWorld(); const ms = performance.now() - t0; resetMs.push(+ms.toFixed(1)); note('reset', ms.toFixed(1));
    await ui.reckoning(r, hint, C); if (t !== run) return;
    begin(); await ui.white(false);
  }
  // Put the same world back: people, what they remember, things, fire, light. Returns nothing; timed by its caller.
  // the bell tower is a toy beside the Goose (the owner, 2026-12-20): 1.7 times the kit's, for as long as this game runs. (Its door is
  // painted on: it is a closed model, as in every world.) Remade at the size, also when his fire has had it
  let bellWas = null;
  function bigBell() {
    try { const e = (W.ITEM_CATALOG || W.tablefolk?.ITEM_CATALOG)?.bell_tower, b = api.things().find(o => o.type === 'bell_tower' && o.mesh); if (!e || !b || bellWas) return; bellWas = e[1]; const k = 1.7;
      e[1] = { ...bellWas, w: bellWas.w * k, h: bellWas.h * k, d: bellWas.d * k }; const opts = { ...(W.meta(b.mesh)?.opts || {}) }; W.disposeWorldObject(b.mesh); W.makeObject('bell_tower', b.x, b.z, opts); api.state.props = api.state.props.filter(x => !x.isDisposed?.());
    } catch (e) { console.warn('[dragon] bell tower', e); } }
  function resetWorld() {
    toggleWait(false); W.tablefolkMenu?.close?.(); things.reset(); drake.reset(); for (const k of Object.keys(held)) delete held[k]; for (const k of Object.keys(talkAt)) delete talkAt[k];
    L = C.newLoop(K.n, K); countOf = {}; for (const k of Object.keys(loads)) delete loads[k]; pumpedAt = -1e9; pumping = null; hatchling(null); things.wet(L.wet); things.ambience(true); things.lantern(false); ui.talkingTo = null; ui.slate(L, C, K);
    const homes = { pike: [P.gatePost, [1, 0]], hodge: [P.smithyBack, [1, 0]], rusk: [P.gooseBar, [0, 1]], farthing: [P.farthingWaits, [0, 1]], midge: [K.awake.midge ? P.milestone : { x: 12, z: 5 }, [0, 1]], bishop: [{ x: 12, z: 9 }, [0, 1]], corporal: [{ x: 4, z: 9 }, [0, 1]] };
    for (const [id, [p, f]] of Object.entries(homes)) { const g = byId(id); if (!g) continue; if (g._gone) { g._gone = false; g.root.setEnabled(true); } g.defeated = false; g._lines = []; g._said = []; g._heard = g._spoke = null; put(g, p, f);
      if (id !== 'bishop' && id !== 'corporal') { const c = api.getBrainConfig(id); api.setBrainConfig(id, { messages: [], pendingChat: [], recent: [], mind: null, hp: c.maxHp || 20, defeated: false }); } }
    for (const b of api.state.bubbles || []) { b.ttl = 0; } api.state.globalHistory = []; api.state.player.items = []; api.state.player.gold = 0; if (me()) { me().defeated = false; put(me(), P.road, [0, -1]); } try { api.state.player.hp = 20; W.tablefolkCombat?.reset?.(); } catch {}
    // things his fire broke or burned: made again as they were
    if (baseline) { let n = 0; for (const b of baseline) { const gone = !b.mesh || b.mesh.isDisposed?.(), m = !gone && W.meta(b.mesh); if (gone || (m?.state && m.state !== b.state)) { if (!gone) W.disposeWorldObject(b.mesh); b.mesh = W.makeObject(b.type, b.x, b.z, b.opts); n++; } } if (n) { api.state.props = api.state.props.filter(x => !x.isDisposed?.()); note('remade', n); } }
    W.tablefolkSky?.setTimeOfDay(18); skyAt = 0;
  }
  function begin() {
    ui.goal(C.goalText(K)); ui.line('', `(${C.evening(L.n)}. Six o'clock.)`);
    ended = false; L.phase = 'evening'; last = performance.now(); things.give(L.crate); note('evening', L.n);
    const eyes = api.state.firstPerson && L.n > 2; if (api.state.firstPerson && !eyes) W.tablefolk.setCameraView('follow'); if (eyes) { api.state.fpYaw = Math.PI; api.state.fpPitch = 0; }
    api.state.followAlpha = Math.PI / 2; api.state.followBeta = .92; api.state.followRadius = 16; api.state.followOffset = null; if (eyes) { /* as it was */ } else if (api.state.cameraMode !== 'follow') W.tablefolk.setCameraView('follow'); else { const c = api.state.camera; c.alpha = Math.PI / 2; c.beta = .92; c.radius = 16; c.setTarget(new B.Vector3(0, .6, P.road.z), false, false, true); }
    ui.slate(L, C, K);
    const t = run;
    (async () => {
      await sleep(900); if (t !== run) return;
      if (L.n === 2) { ui.caption('The south road. Six in the evening. Birds. A crate on your back.', 5000); await sleep(5200); if (t !== run) return; ui.caption('It burned. You burned. It is six o\'clock, and nobody here knows but you.', 5500); ui.goal(C.goalText(K)); }
      else if (K.awake.midge && !K.seen.midgeRoad) { K.seen.midgeRoad = true; save(); ui.caption('Somebody is sitting on the milestone, swinging her legs.', 4500); await sleep(2500); if (t !== run) return; say('midge', K.facts.kill ? 'You killed him and it *cried*.' : 'There\'s something humming in your crate. I put my hand on it.'); await sleep(4200); if (t !== run) return; say('midge', "You're late. You're not late, you're exactly the same. That's what I mean."); }
      else { const up = FOLK.filter(id => K.awake[id] && id !== 'midge'); ui.caption(up.length ? `The south road. Six o'clock. ${up.map(i => T.NAMES[i]).join(' and ')} ${up.length > 1 ? 'are' : 'is'} already looking this way.` : ['The south road. Six o\'clock. The same birds.', 'The south road. Six o\'clock. You know which bird is next.', 'Six o\'clock. Your back already hurts.'][L.n % 3], 4500); }
    })();
  }

  // ---------------------------------------------------------------- the first evening: 23:54, the Goose
  async function firstEvening() {
    const t = run; L = C.newLoop(1, K); L.min = 23 * 60 + 54; L.phase = 'opening'; L.crate = 'none'; W.tablefolkSky?.setTimeOfDay(23.9);
    put(me(), { x: 13, z: 0 }, [-1, 0]); put(byId('rusk'), { x: 11, z: -2 }, [1, 1]); put(byId('midge'), { x: 14, z: 2 }, [0, -1]); put(byId('farthing'), { x: 10, z: 2 }, [-1, 0]); put(byId('pike'), { x: 7, z: 4 }, [1, 0]); put(byId('hodge'), P.smithyBack, [1, 0]); for (const id of FOLK) held[id] = true;
    W.tablefolk.setCameraView('first'); api.state.fpYaw = -Math.PI / 2; api.state.fpPitch = 0; ui.slate(L, C, K); things.give('none'); drake.patience = 2;
    await ui.title(); if (t !== run) return; last = performance.now();
    say('rusk', 'Four mugs I dropped tonight. Four! And the fifth one bounced. And then a cow.'); ui.caption('Rusk: Four mugs I dropped tonight. Four! And the fifth one bounced. And then a cow.', 5000); await sleep(4600); if (t !== run) return;
    say('midge', "I'm not here."); await sleep(1500); things.sound.chime(); ui.caption('The mugs on the shelf begin to chime. They stop. They chime. Something is walking.', 4500); things.sound.thump(.5); drake.enterOpening(); drake.patience = 2; await sleep(2600); if (t !== run) return;
    things.sound.bell(.7, true); api.state.fpYaw = -Math.PI / 2 + .75; go(byId('pike'), { x: 10, z: 4 }, .6); await sleep(1500); if (t !== run) return; say('pike', 'Dragon. At the gate. If he gets past the green, we burn. Midnight, six minutes. Nobody goes outside.'); ui.caption('Pike: There is a dragon at the gate. If he gets past the green, we burn. Nobody goes outside.', 5000); ui.goal(C.goalText(K)); L.goalAt = performance.now(); await sleep(4200); if (t !== run) return;
    held.pike = true; go(byId('pike'), { x: 6, z: 6 }, .6); ui.caption('(She goes outside.)', 2000); await turn(-Math.PI / 2, 900); go(byId('farthing'), { x: 10, z: 6 }, .6); await drake.atWindow(); if (t !== run) return;
    ui.caption('The window goes dark. Then it blinks.', 4200); api.state.fpPitch = -.08; things.sound.growl(); await drake.look(5200); if (t !== run) return;
    ui.caption('He is not looking at you. He is looking at your hands.', 3800); await drake.look(3400); if (t !== run) return;
    await parley(t); await quiet(); if (t !== run) return;
    drake.breathe(); await sleep(1500); things.burn('goose', C.BUILDINGS.goose); say('rusk', 'I think out, now.'); await sleep(1500); if (t !== run) return;
    await burningSeen(t); if (t !== run) return;
    const w = { end: 'burned', win: false }; L.burned = ['goose', 'smithy', 'watch']; await round(w);
  }
  // what there is to prevent, seen once from above before it is six o'clock again
  async function burningSeen(t) {
    ui.prompt(''); L.shot = { x: 1, z: 1, alpha: Math.PI / 2, beta: .82, radius: 36, cut: true }; W.tablefolk.setCameraView('follow'); await sleep(900); if (t !== run) return;
    for (const b of ['smithy', 'watch']) { things.burn(b, C.BUILDINGS[b]); things.sound.whoosh(); await sleep(1100); if (t !== run) return; }
    ui.caption('The Goose. The smithy. The watch house. It takes less time than your supper did.', 5200); await sleep(6200); await quiet();
  }
  async function turn(to, ms) { const a = api.state.fpYaw, t0 = performance.now(); while (performance.now() - t0 < ms) { const k = (performance.now() - t0) / ms; api.state.fpYaw = a + (to - a) * k * k * (3 - 2 * k); await sleep(16); } api.state.fpYaw = to; }

  // ---------------------------------------------------------------- start
  api.on('tablefolk-scenario-started', async () => {
    load(); K.stats ||= {}; drake.hide(); hatchling(null); for (let i = 0; i < 260 && (/world-loading|cover-up/.test(document.documentElement.className) || !me()); i++) await sleep(150);
    bigBell(); things.build(); baseline = api.things().filter(o => o.mesh && !['tile', 'light', 'wall', 'door'].includes(o.type)).map(o => ({ type: o.type, x: o.x, z: o.z, mesh: o.mesh, state: W.meta(o.mesh)?.state, opts: { ...(W.meta(o.mesh)?.opts || {}) } }));
    let was = null; try { was = JSON.parse(localStorage.getItem(NOW) || 'null'); } catch {}   // read before the clock starts: it writes the same key
    ended = K.n > 1; ui.mount(); started = true; last = performance.now();
    if (K.n > 1) { await ui.white(true); resetWorld();
      begin(); if (was?.L?.n === K.n && was.L.phase === 'evening' && was.L.min > C.START + 5) { L = { ...L, ...was.L }; run++; put(me(), was.p); for (const id of [...FOLK, 'bishop', 'corporal']) { const t = target(id), c = t && api.freeCell(Math.round(t.x), Math.round(t.z), 3); if (c) put(byId(id), c); } if (L.crate === 'hidden') things.hideAt(C.hideFor(L.n)); if (L.eggAt) things.open(L.eggAt); things.bolts(L.bolts); own.back(); ui.slate(L, C, K, own.rows()); }
      await ui.white(false); } else firstEvening().catch(e => console.error('[dragon] opening', e));
  });
  document.body.classList.add('dm-game'); api.every(200, tick);
  W.tablefolkDragon = { round, own, apiFlag: (k, v) => api.flag(k, v), get L() { return L; }, get K() { return K; }, C, skipTo(m) { L.min = m; }, get resetMs() { return resetMs; }, get log() { return log; }, drake, things, talkTo, act, actions, resetWorld, startAt(keep) { run++; ui.next(); K = known({ ...C.newKeep(), ...keep }); save(); ui.white(false); resetWorld(); begin(); }, get ended() { return ended; } };
  return { dispose() { run++; started = false; W.tablefolkOwnLetters = false; later(null); holdT(false); W.removeEventListener('keydown', onDown, true); W.removeEventListener('keyup', onUp, true); W.removeEventListener('keydown', onKey, true); W.removeEventListener('focusin', onFocus, true); try { if (bellWas) (W.ITEM_CATALOG || W.tablefolk?.ITEM_CATALOG).bell_tower[1] = bellWas; } catch {} W.removeEventListener('keydown', keyDown, true); W.removeEventListener('keyup', keyUp, true); W.removeEventListener('blur', keysOff); W.removeEventListener('pointermove', onDrag, true); W.removeEventListener('change', onPick, true); api.scene.onBeforeRenderObservable.remove(watch); api.scene.onBeforeRenderObservable.remove(eyeObs); api.state.followOffset = null; ui.dispose(); document.body.classList.remove('dm-game', 'dm-eye'); things.dispose(); drake.dispose(); delete W.tablefolkDragon; } };
}
