// keeper.js: the dungeon game (packages/keeper; the rules are keeper-core.js, the scenario
// scenarios/keeper-lair.json). The player is the dungeon's keeper with no body: an overhead camera, the
// power bar, time controls, gold and the heart on the HUD. Kobolds dig marked rock (gold from veins) and claim
// rooms; a finished room big enough draws a creature that wants it through the portal; creatures eat in the
// hatchery, sleep in the lair, train, study, craft and guard by code, want their wages every pay day (a demand
// made of the keeper) and argue at a council when they are not paid; heroes come in from the gate and the
// creatures fight them. Above rails (a brain loaded, guided or free creatures) complaints and council speeches
// are their own words, and their work is a choice among activities. The reference: the scenario skill's keeper.md.
//
//   designations  dig (rock: gold from veins), lair, hatchery, treasury, training, library, workshop, prison, trap
//   powers        hand (the crane: pick up, then drop on a square), slap (a bucket of cold water), heal, call_to_arms, lightning (once researched)
//   resources     gold (the treasury and the heart hold it), heart (the dungeon heart's health)
//   bar           Creatures (the list: mood, level, wage, what they do; rooms, research, traps), Pay wages,
//                 Drop (while the hand holds someone), Call off (a call to arms), Pause / Speed
//   threats       heroes (packages' threat kind, sized by keeper-core heroParty; their turn: for the creatures near, else
//                 the heart); in a raid creatures muster at the heart and go in together, kobolds flee
//   cards         keeper_creature (mood, wage, pay day, what it wants)
// Map conventions: walls are rock; the scenario's grid letter "g" (legend: wall) marks gold veins; places "heart",
// "portal" and "hero_gate"; the grid's outer ring cannot be dug.
import { createKeeper, KINDS, ROOM_KINDS, stanceOf, vote, heroParty, musterReady, RAID } from './keeper-core.js';
import { isOrder, forbids, parseOrder, readOrder as readWords, sortPrompt, parseSort, nearIn, kindIn, planNear as planOrder, bedsIn, ANYWHERE } from './keeper-plan.js';
import { readLine, agrees } from './keeper-ask.js';
import { createVisits, VISIT } from './keeper-visits.js';
import { readChange, readHands, selfFix } from './keeper-change.js';
import { oneOf, asideIn } from './keeper-where.js';
import { placeOrder, rulesOrder, describe, shift, moveTo, slide, cellsOf as squaresOf, mentionsPlace, refIn } from './keeper-place.js';
import { createShow } from './keeper-show.js';
import { createRival } from './keeper-rival.js';
import { createEnvelopes } from './keeper-envelope.js';
import { createEnrol } from './keeper-enrol.js';
import { createTalk } from './keeper-talk.js';
import { createCamera } from './keeper-camera.js';
import { createWayOn } from './keeper-wayon.js';
import { repeats, spoken, unstage, niceNames, ROOM_LABEL, PLACE_LABEL, placeName, roomKindOf, readFreedom, addressed, asName } from './keeper-words.js';
import { makeFurnace, breathSound } from './keeper-furnace.js';
import { createMentor } from './keeper-mentor.js';
import { createPromises } from './keeper-promise.js';
import { createSchemes } from './keeper-schemes.js';
import { createJobs } from './keeper-jobs.js';
import { createCrane } from './keeper-crane.js';
import { DEVICES, makeSubject, session, TOO_DARK } from './keeper-torture.js';

export default function (api) {
  const W = window, J = () => W.tablefolkJobs, K = () => J()?.kit, B = () => W.tablefolkBar, BAB = () => W.BABYLON;
  const gm = () => J()?.gm?.() ?? 0;
  const R = createKeeper({ now: gm });
  let on = true;
  // what the Headmaster's lessons count (keeper-mentor.js)
  const tally = { veinsDug: 0, goldDug: 0, dug: 0, arrived: 0, left: 0, slaps: 0, drops: 0, lifts: 0, paid: 0, missed: 0, councils: 0, heroesDown: 0, lordDown: false, heals: 0, calls: 0, secrets: 0, converts: 0, ghosts: 0, questions: 0, refusals: 0, tooDark: 0, notices: 0, interviews: 0, hired: 0, promisesKept: 0, promisesBroken: 0, interviewModel: 0, interviewCode: 0, visits: 0, freed: 0, bossDown: false };
  // what happened, for the report card and the Headmaster (keeper-mentor.js CARD): { k, ... }, saved with the game
  const diary = [], note = (k, x = {}) => { diary.push({ k, ...x }); if (x.id) try { schemes.saw(k, x); } catch {} if (diary.length > 200) { const i = diary.findIndex(e => !/^(?:freed|risen|converted|died)$/.test(e.k)); diary.splice(Math.max(0, i), 1); } };   // (who was let go or stayed is kept: they do not come back as raiders)
  const resetTally = () => { diary.length = 0;  for (const k of Object.keys(tally)) tally[k] = /Down$/.test(k) && k !== 'heroesDown' ? false : 0; };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const posOf = g => g.logicalPos || g.root.position;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const byId = id => api.state.characters.find(c => c.id === id) || null;
  const meta = m => W.meta?.(m);
  const key = (x, z) => Math.round(x) + ',' + Math.round(z);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const fill = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');
  // a character's name as a player reads it, inside a sentence: "sir_pleasance1" -> "Sir Pleasance", "kobold1" -> "Kobold 1",
  // "adventurer2" -> "an adventurer" (called: at its start)
  const title = g => { const id = String(g?.id ?? g ?? ''), n = id.replace(/\d+$/, '').replace(/_/g, ' ').trim(); return /^(knight|adventurer|mage)$/.test(n) ? (n === 'adventurer' ? 'an ' : 'a ') + n : (/^kobold\d/.test(id) ? id.replace(/(\d+)$/, ' $1') : n).replace(/\b[a-z]/g, c => c.toUpperCase()); };
  const called = g => title(g).replace(/^./, c => c.toUpperCase());
  const toast = (t, type) => api.toast(t, type || 'info');
  // (the line in the middle, and the log: not a third copy as a notice at the left)
  const narrate = t => { if (!W.tablefolkDirector?.narrate) return api.narrator(t); try { W.tablefolkDirector.narrate(t); } catch {} try { (W.tablefolkLogTail ||= []).push(new Date().toTimeString().slice(0, 8) + ' ' + t); W.tablefolkPlay?.remember?.(t); } catch {} };
  const badge = (g, t) => { try { api.badge(g, t); } catch {} };
  const clip = (g, n, loop = false) => { try { api.playClip(g, n, { loop }); } catch {} };
  const hhmm = t => { const v = ((Math.round(t) % 1440) + 1440) % 1440; return String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0'); };
  const brainUsable = () => { try { return !!W.tablefolk?.brainReady?.() && W.tablefolkBrainInfo?.()?.engine !== 'none' && !new URLSearchParams(location.search).has('art') && !!W.tablefolkLLM && W.tablefolkScenario?.active?.scn?.brain !== 'none'; } catch { return false; } };
  const aboveRails = g => (W.tablefolkAgency?.level?.(g) || 'rails') !== 'rails';
  const words = g => brainUsable() && aboveRails(g);
  // can the brain read orders against a map? the brain's own level (the player's setting, else Auto's), not the kobolds':
  // their group is on rails on purpose (code digs and hauls), and that kept a strong model from ever reading an order
  const brainReads = () => { try { if (!brainUsable()) return false; const A = W.tablefolkAgency, set = A?.setting?.(); if (set && set !== 'auto') return set !== 'rails'; if ((A?.brainDefault?.()?.level || 'rails') === 'rails') return false;
    // (and it must do what it says: a small one promised and gave no work, and cost two seconds before code read the order, 2026-12-19)
    const act = A?.acting?.(); return act == null || act === 'middle' || act === 'strong'; } catch { return false; } };
  const isImp = g => !!g && (g._keeperImp || /^keeper_imp$/.test(J()?.jobOf?.(g)?.id || ''));
  const creature = g => g && R.get(g.id);
  const kobolds = () => api.state.characters.filter(c => !c.defeated && isImp(c));
  const creatures = () => api.state.characters.filter(c => !c.defeated && R.get(c.id) && !R.get(c.id).leaving);
  const heroes = () => (W.tablefolkThreats?.active?.() || []).filter(c => !c.defeated);
  const hpOf = g => api.getBrainConfig(g.id)?.hp ?? 10, maxHpOf = g => api.getBrainConfig(g.id)?.maxHp ?? 10;

  // ---------------------------------------------------------------- the map: rock, veins, places
  const rock = new Set(), veins = new Set(), edge = new Set();
  const places = () => api.state.places || [];
  const placeNamed = id => J()?.places?.placeNamed?.(id) || places().find(p => p.id === id) || places().find(p => p.kind === id) || null;
  const centre = p => p ? (Array.isArray(p.center) ? { x: p.center[0], z: p.center[1] } : { x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 }) : { x: 0, z: 0 };
  const heart = () => centre(placeNamed('heart'));
  const portal = () => centre(placeNamed('portal'));
  const inPlace = (p, x, z) => p && x >= p.x0 - .01 && x <= p.x1 + .01 && z >= p.z0 - .01 && z <= p.z1 + .01;
  const wallAt = (x, z) => (api.state.blocks || []).find(b => b && !b.isDisposed?.() && meta(b)?.type === 'wall' && Math.round(b.position.x) === x && Math.round(b.position.z) === z) || null;
  function readMap() {
    rock.clear(); veins.clear(); edge.clear();
    for (const b of api.state.blocks || []) if (b && !b.isDisposed?.() && meta(b)?.type === 'wall') rock.add(key(b.position.x, b.position.z));
    // the grid's "g" squares are gold; its outer ring is the edge of the world (never dug)
    const scn = W.tablefolkScenario?.active?.scn || {}, grid = scn.grid || [], gw = Math.max(0, ...grid.map(r => r.length)), gh = grid.length;
    const WO = W.tablefolk?.WORLD || {}, cols = WO.cols || gw, rows = WO.rows || gh;
    const cx = Math.floor((cols - 1) / 2), cz = Math.floor((rows - 1) / 2), oc = Math.floor((cols - gw) / 2), or = Math.floor((rows - gh) / 2);
    for (let r = 0; r < gh; r++) for (let c = 0; c < grid[r].length; c++) {
      const x = cx - (c + oc), z = (r + or) - cz;
      if (grid[r][c] === 'g') veins.add(key(x, z));
      if (r === 0 || c === 0 || r === gh - 1 || c === gw - 1) edge.add(key(x, z));
    }
  }
  const isRock = (x, z) => rock.has(key(x, z));
// the open floor joined to the heart (kept for 300 ms): a side inside the sealed portal chamber is no side to dig from
  let joinedAt = 0, joined = new Set();
  function ourFloor() {
    if (performance.now() - joinedAt < 300) return joined;
    const h = heart(), out = new Set(); joinedAt = performance.now(); if (!h) return joined = out;
    const q = [[Math.round(h.x), Math.round(h.z)]]; out.add(key(q[0][0], q[0][1]));
    while (q.length && out.size < 5000) { const [x, z] = q.pop(); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = key(x + dx, z + dz); if (out.has(k) || isRock(x + dx, z + dz) || edge.has(k)) continue; out.add(k); q.push([x + dx, z + dz]); } }
    return joined = out;
  }
  // a side to dig from: ours, free to stand on, and nobody else on it (one idle kobold on the only such square made the
  // others fail three times each, and the square was given up: digs stalled for minutes, QA 2026-12-19)
  // (a torch or a heap of bones on every open side: from the corner then, which a pick reaches; a marked square waited
  // four minutes in full view, 2026-12-19)
  const sides = (x, z) => {
    const four = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => ({ x: x + dx, z: z + dz })), ours = four.filter(c => ourFloor().has(key(c.x, c.z)));
    if (!ours.length || ours.some(c => W.cellPassable?.(c.x, c.z))) return four;
    return [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([dx, dz]) => ({ x: x + dx, z: z + dz })).filter(c => ourFloor().has(key(c.x, c.z)));
  };
  const openSide = (x, z, g = null) => sides(x, z).some(c => ourFloor().has(key(c.x, c.z)) && W.cellPassable?.(c.x, c.z) && !(g && W.occupantAt?.(c.x, c.z, g)));
  // would these squares of rock be reached, through the other marks waiting to be dug?
  function digJoins(cells) {
    const all = new Set(cells.map(c => key(c.x, c.z)));
    for (const d of W.tablefolkDesignate?.list?.() || []) if (d.kind === 'dig' && d.status === 'open') for (const c of d.cells) all.add(key(c.x, c.z));
    return [...all].some(k => { const [x, z] = k.split(',').map(Number); if (!openSide(x, z)) return false;
      const seen = new Set([k]), q = [[x, z]]; while (q.length) { const [a, b] = q.pop(); if (cells.some(c => c.x === a && c.z === b)) return true; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = key(a + dx, b + dz); if (all.has(n) && !seen.has(n)) { seen.add(n); q.push([a + dx, b + dz]); } } } return false; });
  }
  // what the hand of a builder can stand beside to dig a square
  // where to stand to work a square: beside it, and somewhere the worker can walk to (the nearest side as the crow
  // flies was once inside the sealed portal chamber, and the tunnel's far end failed for good)
  function standFor(g, x, z) {
    const p = posOf(g), from = new (BAB().Vector3)(Math.round(p.x), 0, Math.round(p.z));
    const cand = sides(x, z).filter(c => !isRock(c.x, c.z) && W.cellPassable?.(c.x, c.z) && !W.occupantAt?.(c.x, c.z, g))
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    for (const c of cand) { if (Math.round(p.x) === c.x && Math.round(p.z) === c.z) return c; try { const r = W.findRoute?.(from, new (BAB().Vector3)(c.x, 0, c.z)); if (!W.findRoute || r?.length) return c; } catch { return c; } }
    return null;
  }

  // ---------------------------------------------------------------- what you see: rock blocks, gold, the heart, the portal
  const fx = new Set();
  let rockMesh = null, goldMesh = null, edgeMesh = null, wallH = 1.5, lastBeat = null;
  function noiseTex(name, base, spots, n = 900) {
    const t = new (BAB().DynamicTexture)(name, { width: 128, height: 128 }, api.scene, true), c = t.getContext();
    c.fillStyle = base; c.fillRect(0, 0, 128, 128);
    for (let i = 0; i < n; i++) { const [col, r] = spots[i % spots.length]; c.fillStyle = col; c.globalAlpha = .25 + Math.random() * .5; c.beginPath(); c.arc(Math.random() * 128, Math.random() * 128, Math.random() * r + .5, 0, 7); c.fill(); }
    c.globalAlpha = 1; t.update(); t.wrapU = t.wrapV = 1; return t;
  }
  // painted textures (packages/keeper/tex, made with FLUX and tiled): an atlas, the wall face left and the top right
  const TEX = n => new URL(`./tex/${n}.jpg`, import.meta.url).href;
  function atlasTex(n) { const t = new (BAB().Texture)(TEX(n), api.scene, false, true); t.wrapU = t.wrapV = 1; t.anisotropicFilteringLevel = 8; return t; }
  function blockMesh(name, tex, color, emissive, top = null) {
    const V4 = BAB().Vector4, atlas = !(tex instanceof (BAB().DynamicTexture)), sideUV = new V4(0, 0, .5, 1), topUV = new V4(.5, 0, 1, 1);
    const m = BAB().MeshBuilder.CreateBox(name, { width: 1.008, depth: 1.008, height: 1, ...(atlas ? { faceUV: [sideUV, sideUV, sideUV, sideUV, topUV, topUV], wrap: true } : {}),
      // (always night down here, and lit: the tops of the rock are dark blue slate, its faces warm, the floors lighter than
      // both, so that rock, wall and way read apart at a glance; a first player could not tell them, 2026-12-19)
      faceColors: [0, 1, 2, 3].map(() => new (BAB().Color4)(1.25, 1.02, .82, 1)).concat([0, 1].map(() => new (BAB().Color4)(...(top || [.5, .49, .56]), 1))) }, api.scene);
    const mat = new (BAB().StandardMaterial)(name + '_mat', api.scene);
    mat.diffuseTexture = tex; mat.diffuseColor = new (BAB().Color3)(...color); mat.specularColor = new (BAB().Color3)(.05, .05, .05);
    if (emissive) mat.emissiveColor = new (BAB().Color3)(...emissive);
    m.material = mat; m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.metadata = { keeperRock: true };
    m.thinInstanceSetBuffer('matrix', new Float32Array(16), 16); m.thinInstanceCount = 0;
    fx.add(m); fx.add(mat); fx.add(tex); return m;
  }
  function drawRock() {
    if (!api.scene) return;
    // over the walls the game draws for the rock (walls.js: 1.1 x the scenario's wallHeight, and a cap course)
    wallH = 1.1 * (api.state.wallHeightScale || 1) + .1;
    try { const k = W.tablefolkDesignate?.kinds?.().find(k => k.id === 'dig'); if (k) k.h = wallH + .2; } catch {}
    rockMesh ||= blockMesh('keeper_rock', atlasTex('rock'), [.72, .66, .6]);
    goldMesh ||= blockMesh('keeper_gold', atlasTex('gold'), [.9, .85, .8], [.16, .11, .02], [1.15, 1, .72]);
    edgeMesh ||= blockMesh('keeper_edge', atlasTex('edge'), [.8, .8, .9], null, [.28, .28, .34]);
    drawFloor();
    const top = api.state.terrainTopY ?? 0, h = wallH + .06, groups = { r: [], g: [], e: [] };
    for (const k of rock) { const [x, z] = k.split(',').map(Number); (edge.has(k) ? groups.e : veins.has(k) ? groups.g : groups.r).push([x, z]); }
    for (const [m, list] of [[rockMesh, groups.r], [goldMesh, groups.g], [edgeMesh, groups.e]]) {
      const buf = new Float32Array(Math.max(1, list.length) * 16);
      list.forEach(([x, z], i) => BAB().Matrix.Compose(new (BAB().Vector3)(1, h, 1), BAB().Quaternion.Identity(), new (BAB().Vector3)(x, top + h / 2, z)).copyToArray(buf, i * 16));
      m.thinInstanceSetBuffer('matrix', buf, 16, false); m.thinInstanceCount = list.length; m.isVisible = list.length > 0;
    }
  }
  // the keeper's floor: every dug square that is not a room, in the dungeon's flagstones (claimed ground)
  let floorMesh = null;
  function drawFloor() {
    if (!api.scene) return;
    if (!floorMesh) {
      floorMesh = BAB().MeshBuilder.CreateGround('keeper_floor', { width: 1.002, height: 1.002 }, api.scene);
      const mat = new (BAB().StandardMaterial)('keeper_floor_mat', api.scene); const t = new (BAB().Texture)(TEX('claimed'), api.scene, false, true); t.anisotropicFilteringLevel = 8;
      mat.diffuseTexture = t; mat.specularColor = new (BAB().Color3)(.08, .06, .06); mat.diffuseColor = new (BAB().Color3)(1, 1, 1); mat.emissiveColor = new (BAB().Color3)(.05, .05, .055);
      floorMesh.material = mat; floorMesh.isPickable = false; floorMesh.alwaysSelectAsActiveMesh = true; floorMesh.receiveShadows = true;
      floorMesh.thinInstanceSetBuffer('matrix', new Float32Array(16), 16); fx.add(floorMesh); fx.add(mat); fx.add(t);
    }
    const top = (api.state.terrainTopY ?? 0) + .012, list = [];
    const scnGrid = W.tablefolkScenario?.active?.scn?.grid || [];
    for (const [x, z] of floorCells()) if (!roomOf(x, z)) list.push([x, z]);
    const buf = new Float32Array(Math.max(1, list.length) * 16);
    list.forEach(([x, z], i) => BAB().Matrix.Compose(new (BAB().Vector3)(1, 1, 1), BAB().Quaternion.RotationAxis(BAB().Vector3.Up(), ((x * 7 + z * 13) & 3) * Math.PI / 2), new (BAB().Vector3)(x, top, z)).copyToArray(buf, i * 16));
    floorMesh.thinInstanceSetBuffer('matrix', buf, 16, false); floorMesh.thinInstanceCount = list.length;
    // the cavern as nature made it is cool and pale; what the kobolds have dug is warm sand
    const cv = placeNamed('cavern'), col = new Float32Array(Math.max(1, list.length) * 4);
    // (by the front gate, far from every other light, the floor was nearly black and the heroes came out of nothing: it is paler there)
    const gt = placeNamed('hero_gate'), gc = gt && centre(gt);
    list.forEach(([x, z], i) => { const k = gc ? 1 + 1.2 * Math.max(0, 1 - Math.max(0, Math.hypot(x - gc.x, z - gc.z) - 2) / 6) : 1; col.set((cv && inPlace(cv, x, z) ? [1.35, 1.6, 1.62] : [1.6, 1.28, .9]).map(v => v * k).concat(1), i * 4); }); floorMesh.thinInstanceSetBuffer('color', col, 4, false);
  }
  // everyone stands in a small pool of light of their own (ours warm, kobolds green, applicants white, heroes red): dark bodies on a
  // dark floor could not be found
  let pools = null; const poolM = new Float32Array(64 * 16), poolC = new Float32Array(64 * 4);
  function drawPools() {
    if (!api.scene) return;
    if (!pools || pools.isDisposed()) {
      pools = BAB().MeshBuilder.CreateGround('keeper_pools', { width: 1.7, height: 1.7 }, api.scene); const t = new (BAB().DynamicTexture)('keeper_pool_t', { width: 64, height: 64 }, api.scene, true), c = t.getContext(), g = c.createRadialGradient(32, 32, 6, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,255,.75)'); g.addColorStop(.6, 'rgba(255,255,255,.4)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.clearRect(0, 0, 64, 64); c.fillStyle = g; c.fillRect(0, 0, 64, 64); t.hasAlpha = true; t.update();
      const m = new (BAB().StandardMaterial)('keeper_pool_m', api.scene); m.opacityTexture = t; m.emissiveColor = new (BAB().Color3)(1, 1, 1); m.diffuseColor = m.specularColor = new (BAB().Color3)(0, 0, 0); m.disableLighting = true; m.alpha = .7; m.alphaMode = 1; m.zOffset = -2;
      pools.material = m; pools.isPickable = false; pools.alwaysSelectAsActiveMesh = true; pools.thinInstanceSetBuffer('matrix', poolM, 16, false); pools.thinInstanceSetBuffer('color', poolC, 4, false); for (const x of [pools, m, t]) fx.add(x);
    }
    const who = api.state.characters.filter(g => g.root && !held.includes(g)).slice(0, 64), mb = poolM, cb = poolC, y = (api.state.terrainTopY ?? 0) + .045;
    who.forEach((g, i) => { const p = g.root.getAbsolutePosition(), k = isImp(g) ? .8 : 1.05; BAB().Matrix.Compose(new (BAB().Vector3)(k, 1, k), BAB().Quaternion.Identity(), new (BAB().Vector3)(p.x, y, p.z)).copyToArray(mb, i * 16); cb.set(captive(g) ? [.5, .65, 1, 1] : g._threat ? [1, .2, .12, 1] : isImp(g) ? [.45, 1, .5, 1] : R.get(g.id) ? [1, .75, .35, 1] : [1, 1, 1, 1], i * 4); });
    pools.thinInstanceBufferUpdated('matrix'); pools.thinInstanceBufferUpdated('color'); pools.thinInstanceCount = who.length; pools.isVisible = who.length > 0;
  }
  // the open squares of the board: inside the map, not rock (dug squares are not rock any more)
  function floorCells() {
    const out = [], b = boardBounds();
    for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) if (!rock.has(key(x, z)) && !edge.has(key(x, z))) out.push([x, z]);
    return out;
  }
  function boardBounds() {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const k of rock) { const [x, z] = k.split(',').map(Number); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { x0, x1, z0, z1 };
  }
  // the dungeon heart: a beating crimson heart on a stone dais between four horns; the portal: a ring of standing
  // stones around a turning violet vortex (both drawn here: no model download)
  let furnace = null, portalRing = null, heartLight = null, portalLight = null;
  function drawHeartAndPortal() {
    const top = api.state.terrainTopY ?? 0, h = heart(), p = portal(), V = BAB().Vector3, C3 = BAB().Color3, MB = BAB().MeshBuilder, S = api.scene;
    const stone = new (BAB().StandardMaterial)('keeper_dais_mat', S); const st = atlasTex('edge'); st.uScale = .5; stone.diffuseTexture = st; stone.specularColor = new C3(.1, .1, .12); stone.diffuseColor = new C3(.75, .7, .72);
    const coal = new (BAB().StandardMaterial)('keeper_coal_mat', S); coal.diffuseColor = new C3(.07, .06, .07); coal.specularColor = new C3(.3, .3, .34); coal.specularPower = 50;
    const parts = [];
    // the dais: two octagonal steps
    const d1 = MB.CreateCylinder('keeper_dais1', { diameter: 2.7, height: .22, tessellation: 8 }, S); d1.position = new V(h.x, top + .11, h.z);
    const d2 = MB.CreateCylinder('keeper_dais2', { diameter: 1.9, height: .2, tessellation: 8 }, S); d2.position = new V(h.x, top + .32, h.z);
    for (const d of [d1, d2]) { d.material = stone; parts.push(d); }
    // the furnace on it (keeper-furnace.js), coal heaped about its feet
    furnace = makeFurnace({ B: BAB(), scene: S, x: h.x, z: h.z, top }); parts.push(...furnace.parts);
    for (let i = 0; i < 14; i++) { const a = i * 2.4, m = MB.CreatePolyhedron('keeper_coal' + i, { type: i % 3 + 1, size: .07 + (i % 4) * .02 }, S); m.position = new V(h.x + Math.cos(a) * (1.0 + (i % 3) * .1), top + .28 + (i % 2) * .05, h.z + Math.sin(a) * (1.0 + (i % 3) * .1)); m.rotation.set(i, i * 2, 0); m.material = coal; parts.push(m); }
    // the portal: a low stone ring, six standing stones, the vortex
    portalRing = MB.CreateDisc('keeper_portal', { radius: 1.25, tessellation: 48 }, S); portalRing.rotation.x = Math.PI / 2; portalRing.position = new V(p.x, top + .06, p.z);
    const pm = new (BAB().StandardMaterial)('keeper_portal_mat', S); const sw = new (BAB().DynamicTexture)('keeper_swirl', { width: 256, height: 256 }, S, true), c = sw.getContext();
    const g = c.createRadialGradient(128, 128, 4, 128, 128, 128); g.addColorStop(0, 'rgba(255,220,255,1)'); g.addColorStop(.3, 'rgba(170,70,255,.95)'); g.addColorStop(.85, 'rgba(60,10,120,.75)'); g.addColorStop(1, 'rgba(20,0,40,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = 'rgba(255,200,255,.55)'; c.lineWidth = 3; for (let k = 0; k < 7; k++) { c.beginPath(); for (let a = 0; a < 9; a += .05) { const r = 6 + a * 13; const x = 128 + Math.cos(a + k * .9) * r, y = 128 + Math.sin(a + k * .9) * r; a ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); }
    sw.hasAlpha = true; sw.update(); pm.diffuseTexture = sw; pm.emissiveTexture = sw; pm.useAlphaFromDiffuseTexture = true; pm.emissiveColor = new C3(.9, .6, 1); pm.disableLighting = true; pm.backFaceCulling = false;
    portalRing.material = pm; portalRing.isPickable = false; parts.push(portalRing);
    const rim = MB.CreateTorus('keeper_portal_rim', { diameter: 2.7, thickness: .28, tessellation: 40 }, S); rim.position = new V(p.x, top + .1, p.z); rim.scaling.y = .5; rim.material = stone; parts.push(rim);
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + .3, m = MB.CreateBox('keeper_menhir' + i, { width: .32, depth: .28, height: 1.25 + (i % 2) * .35 }, S); m.position = new V(p.x + Math.cos(a) * 1.6, top + .62 + (i % 2) * .17, p.z + Math.sin(a) * 1.6); m.rotation.y = -a; m.rotation.z = .08 * (i % 2 ? 1 : -1); m.material = stone; parts.push(m); }
    for (const m of parts) { m.isPickable = false; try { api.state.shadowGen?.addShadowCaster?.(m); } catch {} }
    heartLight = api.light(h.x, h.z, { y: 1.8, color: [1, .5, .18], intensity: 2.6, range: 8 });
    portalLight = api.light(p.x, p.z, { y: 1.0, color: [.7, .35, 1], intensity: 2, range: 6 });
    let lastPh = null;
    const crossed = (a, b, x) => a <= b ? a < x && x <= b : a < x || x <= b;
    const obs = S.onBeforeRenderObservable.add(() => {
      const t = performance.now() / 1000, hp = R.heart() / R.rules.heartHp, { ph, heat } = furnace.tick(t, hp);
      if (heartLight) heartLight.intensity = (1.5 + 2 * heat) * (.5 + .5 * hp) + .12 * Math.sin(t * 13);
      // the breath heard: in with a creak, out with a roar, from the furnace's own spot
      if (lastPh != null && R.heart() > 0) { if (crossed(lastPh, ph, .62)) thump(h, 1, hp); else if (crossed(lastPh, ph, .05)) thump(h, .35, hp); }
      lastPh = ph;
      if (portalRing && !portalRing.isDisposed()) portalRing.rotation.y = t * 1.1;
    });
    // the furnace's breath (keeper-furnace.js breathSound): made on the effects' audio (muted with them), placed at the
    // furnace and loud only up close: by the camera's distance to it, barely there at the usual height (about 25 m),
    // plain at 8 m, strong when zoomed onto it; panned by which side of the view it is on
    function thump(at, strength, hp) {
      const cam = S.activeCamera; if (!cam) return;
      const cp = cam.globalPosition || cam.position, dx = at.x - cp.x, dy = (wallH * .5) - cp.y, dz = at.z - cp.z;
      const d = Math.max(.5, Math.hypot(dx, dy, dz)), vol = Math.min(.9, .55 * Math.pow(7 / d, 2)) * strength;
      const A = W.tablefolkSfx?.context?.();
      lastBeat = { at: performance.now(), d: +d.toFixed(1), vol: +vol.toFixed(4), strength, played: !!A && vol >= .004 };   // tests read it (tablefolkKeeper.heartbeat())
      if (!A || vol < .004) return;
      const { ctx, master } = A;
      let pan = 0; try { const r = cam.getDirection(new (BAB().Vector3)(1, 0, 0)); pan = Math.max(-1, Math.min(1, (dx * r.x + dz * r.z) / Math.max(1, Math.hypot(dx, dz)))) * Math.min(1, 6 / d + .3); } catch {}
      const t = ctx.currentTime + .01, out = ctx.createGain(), sp = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      out.gain.value = vol; if (sp) { sp.pan.value = pan; out.connect(sp); sp.connect(master); } else out.connect(master);
      const len = breathSound(ctx, out, t, { strength, hp });
      setTimeout(() => { try { out.disconnect(); sp?.disconnect(); } catch {} }, (len + .4) * 1000);
    }
    // the keeper's cursor light: a warm pool that follows the pointer over the dungeon
    const cursor = api.light(h.x, h.z, { y: 2.4, color: [1, .78, .5], intensity: 1.6, range: 6.5 });
    const follow = S.onBeforeRenderObservable.add(() => {
      const cam = S.activeCamera; if (!cam || !cursor) return;
      const ray = S.createPickingRay(S.pointerX, S.pointerY, BAB().Matrix.Identity(), cam); if (Math.abs(ray.direction.y) < 1e-3) return;
      const k = (top + wallH - ray.origin.y) / ray.direction.y; if (k < 0) return;
      const x = ray.origin.x + ray.direction.x * k, z = ray.origin.z + ray.direction.z * k, P = cursor.position;
      P.x += (x - P.x) * .35; P.z += (z - P.z) * .35; P.y = top + wallH + 1.2;
    });
    fx.add(cursor); fx.add({ dispose: () => S.onBeforeRenderObservable.remove(follow) });
    for (const x of [...parts, furnace, pm, stone, coal, heartLight, portalLight]) fx.add(x);
    fx.add({ dispose: () => S.onBeforeRenderObservable.remove(obs) });
  }
  // a puff of light (arrivals, digging, the hand)
  function burst(x, z, color = [1, .8, .3], n = 120, ms = 900) {
    try {
      const ps = new (BAB().ParticleSystem)('keeper_fx', n, api.scene), tex = new (BAB().DynamicTexture)('keeper_fx_tex', 16, api.scene, false), c = tex.getContext();
      const gr = c.createRadialGradient(8, 8, 0, 8, 8, 8); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, 16, 16); tex.update(); tex.hasAlpha = true;
      ps.particleTexture = tex; ps.emitter = new (BAB().Vector3)(x, (api.state.terrainTopY ?? 0) + .5, z); ps.minEmitBox = new (BAB().Vector3)(-.3, 0, -.3); ps.maxEmitBox = new (BAB().Vector3)(.3, .5, .3);
      ps.color1 = new (BAB().Color4)(...color, 1); ps.color2 = new (BAB().Color4)(...color.map(v => Math.min(1, v + .2)), 1); ps.colorDead = new (BAB().Color4)(0, 0, 0, 0);
      ps.minSize = .05; ps.maxSize = .16; ps.minLifeTime = .4; ps.maxLifeTime = .9; ps.emitRate = n * 2; ps.blendMode = 1; ps.gravity = new (BAB().Vector3)(0, .8, 0);
      ps.direction1 = new (BAB().Vector3)(-.6, 1.2, -.6); ps.direction2 = new (BAB().Vector3)(.6, 2, .6); ps.minEmitPower = .5; ps.maxEmitPower = 1.4; ps.start();
      fx.add(ps); setTimeout(() => { try { ps.stop(); } catch {} setTimeout(() => { try { ps.dispose(); tex.dispose(); } catch {} fx.delete(ps); }, 1200); }, ms);
    } catch (e) { console.warn('[keeper] fx', e); }
  }

  // ---------------------------------------------------------------- rooms
  const ROOM = {
    lair: { label: ROOM_LABEL.lair, icon: '🛏', color: '#b0563e', floor: 'carpet', tint: '#6e2f2a', light: [1, .55, .35], verb: 'claims the floor for a dormitory', description: 'beds for your creatures; goblins come for a bed' },
    hatchery: { label: ROOM_LABEL.hatchery, icon: '🍗', color: '#d6b04a', floor: 'dirt', tint: '#b8963e', light: [1, .8, .45], verb: 'claims the floor for the canteen', description: 'food for your creatures (the kitchen makes more each hour)' },
    treasury: { label: 'treasury', icon: '💰', color: '#f0d050', floor: 'tile', tint: '#a88a2a', light: [1, .85, .4], verb: 'claims the floor for the treasury', description: 'where the gold is kept (40 gold a square); gnolls come to guard it' },
    training: { label: ROOM_LABEL.training, icon: '⚔', color: '#c06a3a', floor: 'stone', tint: '#8a6a58', light: [1, .6, .35], verb: 'claims the floor for the gym', description: 'creatures train and grow stronger (1 gold a session); orc warriors come to it' },
    library: { label: 'library', icon: '📚', color: '#6a7ad0', floor: 'wood', tint: '#5a4a6a', light: [.7, .6, 1], verb: 'claims the floor for the library', description: 'warlocks study here; research unlocks lightning' },
    workshop: { label: 'workshop', icon: '🔨', color: '#8a8f99', floor: 'concrete', tint: '#6a6660', light: [1, .7, .4], verb: 'claims the floor for the workshop', description: 'dark dwarves craft traps here' },
    torture: { label: ROOM_LABEL.torture, icon: '🪶', color: '#8a3a5a', floor: 'flagstone', tint: '#4a2a36', light: [1, .4, .55], verb: 'claims the floor for detention', description: 'drop a prisoner in with the crane and question them: the Tickle Desk, the Feather Wheel and the Bard wear them down; heroes who crack tell secrets, some change sides; the Matron comes to run it' },
    prison: { label: ROOM_LABEL.prison, icon: '⛓', color: '#5a6070', floor: 'flagstone', tint: '#4a4a55', light: [.6, .7, .9], verb: 'claims the floor for lost property', description: 'heroes struck down are handed in here; one nobody collects ends up a skeleton on your staff; spiders come to mind it' },
  };
  // what a square of each room costs as the kobolds claim it (paid per square)
  const COST = { lair: 3, hatchery: 3, treasury: 2, training: 4, library: 5, workshop: 5, prison: 4, torture: 6 };
  let noGoldToast = 0;
  const roomOf = (x, z) => R.rooms().find(r => r.cells.some(c => c.x === x && c.z === z)) || null;
  const roomsOf = kind => R.rooms(kind);
  const lights = new Map();   // room id -> light
  const furniture = new Map();   // room id -> meshes
  // a room's floor: the dungeon's flagstones in the room's colour, and a glowing trim round its edge (the usual
  // rooms read at a glance by their tiles and border); one thin-instanced plane and one trim mesh per kind of room
  const roomDraw = new Map();   // kind -> { floor, trim, cells: [], edges: [] }
  function roomFloor(kind, cells) {
    const C3 = BAB().Color3, col = C3.FromHexString(ROOM[kind].color), S = api.scene;
    let d = roomDraw.get(kind);
    if (!d) {
      const floor = BAB().MeshBuilder.CreateGround('keeper_room_' + kind, { width: 1.002, height: 1.002 }, S);
      const fm = new (BAB().StandardMaterial)('keeper_room_mat_' + kind, S), t = new (BAB().Texture)(TEX('claimed'), S, false, true); t.anisotropicFilteringLevel = 8;
      fm.diffuseTexture = t; fm.diffuseColor = C3.Lerp(new C3(.9, .85, .82), col, .55).scale(1.25); fm.emissiveColor = col.scale(.07); fm.specularColor = new C3(.1, .08, .08);
      floor.material = fm; floor.isPickable = false; floor.alwaysSelectAsActiveMesh = true; floor.receiveShadows = true;
      const trim = BAB().MeshBuilder.CreateBox('keeper_trim_' + kind, { width: 1.04, height: .07, depth: .07 }, S);
      const tm = new (BAB().StandardMaterial)('keeper_trim_mat_' + kind, S); tm.diffuseColor = C3.Lerp(new C3(.55, .42, .2), col, .45); tm.emissiveColor = col.scale(.05); tm.specularColor = new C3(.5, .4, .2); tm.specularPower = 32;
      trim.material = tm; trim.isPickable = false; trim.alwaysSelectAsActiveMesh = true;
      for (const m of [floor, trim]) m.thinInstanceSetBuffer('matrix', new Float32Array(16), 16);
      for (const x of [floor, fm, t, trim, tm]) fx.add(x);
      d = { floor, trim, cells: [] }; roomDraw.set(kind, d);
    }
    d.cells.push(...cells);
    const top = (api.state.terrainTopY ?? 0) + .016, M = BAB().Matrix, V = BAB().Vector3, Q = BAB().Quaternion;
    const fb = new Float32Array(d.cells.length * 16);
    d.cells.forEach((c, i) => M.Compose(new V(1, 1, 1), Q.RotationAxis(V.Up(), ((c.x * 7 + c.z * 13) & 3) * Math.PI / 2), new V(c.x, top, c.z)).copyToArray(fb, i * 16));
    d.floor.thinInstanceSetBuffer('matrix', fb, 16, false); d.floor.thinInstanceCount = d.cells.length;
    // the room's colour as each square's own colour: the material's is washed out to white in bright light
    // (a treasury looked like bare floor except in a shadow)
    const tint = C3.Lerp(new C3(1, 1, 1), C3.FromHexString(ROOM[kind].color), .6).scale(1.5), cb = new Float32Array(d.cells.length * 4);
    for (let i = 0; i < d.cells.length; i++) cb.set([tint.r, tint.g, tint.b, 1], i * 4);
    d.floor.thinInstanceSetBuffer('color', cb, 4, false);
    // the trim: every cell side that faces outside the room
    const has = new Set(d.cells.map(c => key(c.x, c.z))), edges = [];
    for (const c of d.cells) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!has.has(key(c.x + dx, c.z + dz))) edges.push([c.x + dx * .45, c.z + dz * .45, dx !== 0]);
    const tb = new Float32Array(Math.max(1, edges.length) * 16);
    edges.forEach(([x, z, vert], i) => M.Compose(new V(1, 1, 1), Q.RotationAxis(V.Up(), vert ? Math.PI / 2 : 0), new V(x, top + .02, z)).copyToArray(tb, i * 16));
    d.trim.thinInstanceSetBuffer('matrix', tb, 16, false); d.trim.thinInstanceCount = edges.length;
  }
  const hatch = new Map();   // room id -> { food, grow }
  let goldPiles = [];
  const vault = new Set();   // the treasury's chest squares: no coins on them
  // (its id is its name on the screen: "dormitory 2")
  function roomName(kind) { const n = roomsOf(kind).length, l = ROOM_LABEL[kind] || kind; return n ? `${l} ${n + 1}` : l; }
  function makeRoom(kind, cells, { quiet = false } = {}) {
    cells = cells.filter(c => !isRock(c.x, c.z) && !roomOf(c.x, c.z));
    if (!cells.length) return null;
    const xs = cells.map(c => c.x), zs = cells.map(c => c.z), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const id = roomName(kind), spec = ROOM[kind];
    (api.state.places ||= []).push({ id, kind, x0, x1, z0, z1, center: [(x0 + x1) / 2, (z0 + z1) / 2], keeper: true });
    roomFloor(kind, cells);
    const meshes = [], put = (type, x, z, opts = {}) => { const who = W.occupantAt?.(x, z, null); if (who) { const f = api.freeCell(x + 1, z, 2); if (f) teleport(who, f.x, f.z); } const m = W.tablefolk?.makeObject?.(type, x, z, opts); if (m) { meshes.push(m); if (meta(m)) meta(m).keeperRoom = id; } return m; };
    const has = (x, z) => cells.some(c => c.x === x && c.z === z);
    let beds = 0;
    // furniture on every other square (odd offsets: the paths between stay open)
    // (never on a square a corridor opens onto: a room across a passage would close it)
    const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], open = (x, z) => !isRock(x, z) && W.cellPassable?.(x, z);
    const doorway = c => N4.some(([dx, dz]) => { const x = c.x + dx, z = c.z + dz; return !has(x, z) && open(x, z) && N4.filter(([ex, ez]) => open(x + ex, z + ez)).length <= 2; });
    // would something on these squares cut the dungeon in two? Every open square beside them must still reach the others
    // (a bed across the corridor's mouth walled the furnace off: no creature came to defend it, QA 2026-12-19)
    const seals = foot => {
      const off = new Set(foot.map(c => key(c.x, c.z))), ok = (x, z) => !off.has(key(x, z)) && open(x, z);
      const round = [...new Set(foot.flatMap(c => N4.map(([dx, dz]) => key(c.x + dx, c.z + dz))))].filter(k => ok(...k.split(',').map(Number)));
      if (round.length < 2) return false;
      const seen = new Set([round[0]]), q = [round[0]]; let left = round.length - 1;
      while (q.length && left && seen.size < 3000) { const [x, z] = q.shift().split(',').map(Number); for (const [dx, dz] of N4) { const k = key(x + dx, z + dz); if (seen.has(k) || !ok(x + dx, z + dz)) continue; seen.add(k); q.push(k); if (round.includes(k)) left--; } }
      return left > 0;
    };
    const odd = cells.filter(c => (c.x - x0) % 2 === 1 && (c.z - z0) % 2 === 1 && !doorway(c) && !seals([c]));
    if (kind === 'lair') {
      // beds (two squares long) down every other column, the row between free
      // (a column that would shut a way through is left out, and the beds stand closer instead)
      const want = Math.max(Math.ceil((x1 - x0 + 1) / 2) * Math.max(1, Math.floor((z1 - z0 + 1) / 3)), Math.floor(cells.length / 4.5)), cols = []; for (let x = x0; x <= x1; x += 2) cols.push(x); for (let x = x0 + 1; x <= x1; x += 2) cols.push(x);
      // (every bed keeps an open square beside it, to get in by)
      const feet = [], free = (foot, off) => foot.some(c => N4.some(([dx, dz]) => open(c.x + dx, c.z + dz) && !off.has(key(c.x + dx, c.z + dz))));
      const bed = (x, z, side) => { const foot = [-1, 0, 1].map(d => side ? { x: x + d, z } : { x, z: z + d }), off = new Set([...feet, foot].flat().map(c => key(c.x, c.z))); if (foot.every(c => has(c.x, c.z) && open(c.x, c.z)) && !seals(foot) && [...feet, foot].every(f => free(f, off)) && put('bed', x, z, side ? { ry: Math.PI / 2 } : {})) { feet.push(foot); beds++; } };
      for (const x of cols) for (let z = z0 + 1; z <= z1 - 1 && beds < want; z += 3) bed(x, z);
      // (too few that way, as in a shallow room with a door at its end: across the room as well. A promise of two beds gave one, 2026-12-19)
      for (let z = z0; z <= z1; z++) for (let x = x0 + 1; x <= x1 - 1 && beds < want; x++) bed(x, z, true);
    }
    if (kind === 'hatchery') { for (const c of odd) put(pick(['carrot_crate', 'apple_barrel']), c.x, c.z, {}); hatch.set(id, { food: Math.max(2, Math.floor(cells.length / 2)), max: Math.max(2, Math.floor(cells.length / 2)), grow: 0 }); }
    if (kind === 'training') for (const c of odd) put('dummy', c.x, c.z, {});
    if (kind === 'library') odd.forEach((c, i) => put(i % 3 === 2 ? 'lectern' : 'bookcase', c.x, c.z, {}));
    if (kind === 'workshop') odd.forEach((c, i) => put(i % 2 ? 'workbench' : 'anvil', c.x, c.z, {}));
    if (kind === 'prison') odd.forEach((c, i) => put(i % 2 ? 'chains' : 'cage', c.x, c.z, {}));
    // (a treasury with nothing in it was an empty outline: gold lies in it only past what the heart holds)
    if (kind === 'treasury') odd.slice(0, 1 + Math.floor(cells.length / 16)).forEach(c => { const m = put('chest', c.x, c.z, { gold: 0 }); if (m && meta(m)) meta(m).decor = true; vault.add(key(c.x, c.z)); });
    if (kind === 'torture') odd.forEach(c => put('chains', c.x, c.z, {}));
    furniture.set(id, meshes);
    const L = api.light((x0 + x1) / 2, (z0 + z1) / 2, { y: 2.2, color: spec.light, intensity: .85, range: Math.max(4, Math.hypot(x1 - x0, z1 - z0) + 1) }); lights.set(id, L); fx.add(L);
    R.setRoom(id, kind, cells); drawFloor(); const r = R.rooms().find(q => q.id === id); if (kind === 'lair') r.beds = Math.max(1, beds);
    if (kind === 'treasury') piles();
    if (!quiet) {
      const k = Object.values(KINDS).find(k => k.wants === kind), big = k && cells.length >= k.minSize;
      narrate(`The ${spec.label} is ready (${cells.length} squares${kind === 'lair' ? `, ${r.beds} bed${r.beds > 1 ? 's' : ''}` : ''}).${k ? big ? ` It will draw ${k.label}s.` : ` ${k.minSize} squares or more would draw ${k.label}s.` : ''}`);
      W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'room', id, kind, size: cells.length } }));
      arrivalSoon = true;
    }
    return r;
  }
  // gold: the heart holds some, every treasury square 40 more; piles show what lies in the treasury
  const capacity = () => R.rules.heartGold + R.cells('treasury') * R.rules.treasuryPerCell;
  function piles() {
    const cells = roomsOf('treasury').flatMap(r => r.cells).filter(c => !vault.has(key(c.x, c.z))), want = Math.min(cells.length, Math.ceil(Math.max(0, api.resource('gold') - R.rules.heartGold) / R.rules.treasuryPerCell));
    while (goldPiles.length > want) { const m = goldPiles.pop(); try { W.tablefolk.disposeWorldObject(m); api.state.props = api.state.props.filter(x => x !== m); } catch {} }
    for (const c of cells.slice(goldPiles.length, want)) { const m = W.tablefolk?.makeObject?.('coin_pile', c.x, c.z, { gold: 0 }); if (m) { goldPiles.push(m); if (meta(m)) meta(m).decor = true; } }
  }
  function deposit(n) {
    const room = Math.max(0, capacity() - api.resource('gold')), put = Math.min(n, room);
    if (put > 0) api.resource('gold', put);
    piles();
    return { put, lost: n - put };
  }

  // ---------------------------------------------------------------- designations: digging, rooms, traps
  const near1 = (g, c) => dist(posOf(g), c) <= 1.6;
  const digging = new Map();   // kobold id -> { k, hits }
  const slapped = new Map();   // id -> until (game minute)
  const quick = (g, ms) => (slapped.get(g.id) || 0) > gm() ? Math.round(ms * .45) : ms;
  async function goNear(g, ctx, c, label) { const st = standFor(g, c.x, c.z) || c; const r = await ctx.goTo(st.x, st.z, label); if (r.fail) return r; if (!r.done) return { busy: true, ms: r.ms || 1500 };
    // (goTo is satisfied 1.6 squares from the spot: from a diagonal one the rock was still out of reach, and the dig
    // failed three times from the same place and was given up, QA 2026-12-19: walk right onto it)
    if (near1(g, c) || (Math.round(posOf(g).x) === st.x && Math.round(posOf(g).z) === st.z)) return null;
    return K()?.walkTo?.(g, st.x, st.z) ? { busy: true, ms: Math.min(9000, (g.turnMove?.dur || .6) * 1000 + 250) } : { fail: `no way to ${label}` }; }
  function dug(x, z, g) {
    const b = wallAt(x, z); if (b) { try { W.tablefolk.disposeWorldObject(b); } catch {} api.state.blocks = api.state.blocks.filter(m => m !== b); api.state.props = api.state.props.filter(m => m !== b); }
    const k = key(x, z), gold = veins.has(k); rock.delete(k); veins.delete(k);
    W.setPaint?.([{ x, z, mat: 'dirt', tint: '#5a4a3a' }]);
    try { W.scheduleWallRebuild?.(); } catch {}
    drawRock(); api.sound('keeper_dig', { x, z });
    tally.dug++; if (gold) { tally.veinsDug++; tally.goldDug += R.rules.goldPerVein; }
    if (gold && g) { const inv = api.inventory(g); api.setBrainConfig(g.id, { inventory: { ...inv, gold: (inv.gold || 0) + R.rules.goldPerVein } }); badge(g, `+${R.rules.goldPerVein} gold`); api.sound('coins', g); burst(x, z, [1, .85, .3]); }
    else burst(x, z, [.6, .5, .4], 60);
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'dug', x, z, gold } }));
    return gold;
  }
  const designations = {
    dig: {
      label: 'dig', shape: 'rect', color: '#e0a040', ground: 'rock', jobs: ['keeper_imp'], maxWorkers: 4, h: 1.75,
      description: 'dig out rock (gold from the veins: the glittering squares)',
      accept: (x, z) => !isRock(x, z) ? 'not rock' : edge.has(key(x, z)) ? 'the edge of the world' : true,
      ready: (c, d, g) => !isRock(c.x, c.z) || openSide(c.x, c.z, g),   // (no rock there any more, dug for another mark: it only wants ticking off)
      async run(g, c, ctx) {
        if (!isRock(c.x, c.z)) return { done: true, ms: 300 };
        if (!near1(g, c)) { if (!openSide(c.x, c.z, g)) return { later: true }; const w = await goNear(g, ctx, c, 'the rock face'); if (w) return w.fail && !openSide(c.x, c.z, g) ? { later: true } : w; }
        if (!near1(g, c)) return { fail: 'could not reach the rock' };
        const k = key(c.x, c.z), d = digging.get(g.id)?.k === k ? digging.get(g.id) : { k, hits: 0 };
        digging.set(g.id, d);
        try { W.setCharacterFacing?.(g, new (BAB().Vector3)(Math.sign(c.x - posOf(g).x), 0, Math.sign(c.z - posOf(g).z))); } catch {}
        ctx.setDoing(veins.has(k) ? 'mining gold' : 'digging');
        clip(g, 'attack'); api.sound('hit', g);
        if (++d.hits < (veins.has(k) ? 4 : 3)) return { busy: true, ms: quick(g, 1100) };
        digging.delete(g.id); dug(c.x, c.z, g);
        return { done: true, ms: quick(g, 700) };
      },
    },
    trap: {
      label: 'trap', shape: 'posts', color: '#d04848', ground: 'floor', jobs: ['keeper_imp'], maxWorkers: 2,
      description: 'a spike trap the workshop has made (it hurts the first hero to step on it)',
      accept: (x, z) => isRock(x, z) ? 'rock' : true,
      ready: () => R.traps() > 0,
      async run(g, c, ctx) {
        if (!near1(g, c)) { const r = await ctx.goTo(c.x, c.z, 'the trap'); if (r.fail) return r; if (!r.done) return { busy: true, ms: r.ms || 1500 }; }
        if (!R.useTrap()) return { fail: 'no trap made yet' };
        ctx.setDoing('setting a trap'); clip(g, 'pickup');
        const m = W.tablefolk?.makeObject?.('bear_trap', c.x, c.z, {}); if (m) { traps.push({ x: c.x, z: c.z, mesh: m }); if (meta(m)) meta(m).decor = true; }
        return { done: true, ms: 1500 };
      },
    },
  };
  for (const kind of ROOM_KINDS) {
    const s = ROOM[kind];
    designations[kind] = {
      label: s.label, shape: 'rect', color: s.color, ground: 'floor', jobs: ['keeper_imp'], maxWorkers: 3, description: s.description,
      // a square is taken up only when its gold is there: short of gold, the kobolds dig instead of standing about
      ready: () => { const cost = COST[kind] || 0; if (!cost || api.resource('gold') >= cost) return true; if (performance.now() - noGoldToast > 20000) { noGoldToast = performance.now(); toast(`Not enough gold to claim the ${s.label} (${cost} gold a square). Dig out more gold.`, 'warn'); } return false; },
      accept: (x, z) => isRock(x, z) ? 'rock (dig it first)' : roomOf(x, z) ? 'already a room' : ['heart', 'portal', 'hero_gate'].some(id => inPlace(placeNamed(id), x, z)) ? 'the furnace, the portal or the gate' : true,
      async run(g, c, ctx) {
        if (roomOf(c.x, c.z)) return { done: true, ms: 200 };
        if (dist(posOf(g), c) > 1.1) { const r = await ctx.goTo(c.x, c.z, 'the new ' + s.label); if (r.fail) return r; if (!r.done) return { busy: true, ms: r.ms || 1500 }; }
        const cost = COST[kind] || 0;
        if (cost && api.resource('gold') < cost) {
          ctx.setDoing(`waiting for gold to claim the ${s.label}`);
          if (performance.now() - noGoldToast > 20000) { noGoldToast = performance.now(); toast(`Not enough gold to claim the ${s.label} (${cost} gold a square). Dig out more gold.`, 'warn'); }
          return { busy: true, ms: 4000 };
        }
        if (cost) { api.resource('gold', -cost); spent.set(key(c.x, c.z), cost); piles(); badge(g, `-${cost} gold`); }
        api.sound('keeper_claim', g);
        ctx.setDoing(s.verb); clip(g, 'pickup');
        W.setPaint?.([{ x: c.x, z: c.z, mat: s.floor, tint: s.tint }]);
        return { done: true, ms: quick(g, 1300) };
      },
      done(d, ctx) { makeRoom(kind, ctx.cells); },
    };
  }
  const traps = [];

  // ---------------------------------------------------------------- the kobolds (on rails always: they are the keeper's hands)
  async function impWork(g, s, j) {
    const k = K();
    // gold in hand: to the treasury (else the heart)
    const inv = api.inventory(g);
    if ((inv.gold || 0) > 0) {
      const tr = roomsOf('treasury').flatMap(r => r.cells).sort((a, b) => dist(a, posOf(g)) - dist(b, posOf(g)))[0], to = tr || heart();
      k.setDoing(g, s, tr ? 'carrying gold to the treasury' : 'carrying gold to the furnace');
      if (dist(posOf(g), to) > 1.6) { const r = await k.goTo(g, s, to.x, to.z, tr ? 'the treasury' : 'the furnace'); if (!r.fail) return { ms: quick(g, r.ms || 1500) }; }
      const got = deposit(inv.gold); if (!tr) { furnace?.feed(); api.sound('keeper_gulp', heart()); }   // (it chews)
      api.setBrainConfig(g.id, { inventory: { ...api.inventory(g), gold: 0 } });
      api.sound('keeper_gold', g); badge(g, got.lost ? `the treasury is full (${got.lost} lost)` : `+${got.put} gold stored`);
      if (got.lost) toast(`The treasury is full: ${got.lost} gold lost. Build a bigger treasury.`, 'warn');
      return { ms: 1200 };
    }
    // marked work: digging, claiming rooms, setting traps
    const r = await W.tablefolkDesignate?.workFor?.(g, s, j);
    if (r) return { ms: quick(g, r.ms || 1500) };
    // nothing to do: back to the heart, a slow look about
    const h = heart(), off = dist(posOf(g), h) > 4;
    const poor = (W.tablefolkDesignate?.list?.() || []).find(d => d.status === 'open' && COST[d.kind] > api.resource('gold'));   // (a claim stops for want of gold: say so, or it looks like a lazy kobold)
    k.setDoing(g, s, poor ? `no gold left for the ${ROOM[poor.kind].label}: find us more` : off ? 'nothing to dig: going back to the furnace' : 'waiting for something to dig');
    if (off) { const r2 = await k.goTo(g, s, h.x + (Math.random() < .5 ? -2 : 2), h.z + Math.random() * 2 - 1, 'the furnace'); return { ms: r2.ms || 2000 }; }
    return { ms: 3000 };
  }

  // ---------------------------------------------------------------- the creatures on rails (and their needs above rails)
  let rally = null;   // { x, z, until }
  let council = null, lastCouncil = null;   // { members, at, speeches }
  const held = [];   // the hand: characters lifted
  const hungryNoFood = new Set(), noBed = new Set();
  const m0 = g => W.tablefolkMind?.mindOf?.(g);
  const thingsIn = (room, re) => api.things().filter(o => o.mesh && !o.mesh.isDisposed?.() && re.test(o.type) && meta(o.mesh)?.keeperRoom === room.id);
  async function goRoom(g, s, room, label) {
    const k = K(), p = J().places.placeNamed(room.id) || room;
    if (inPlace(p, posOf(g).x, posOf(g).z)) return null;
    const c = room.cells.filter(c => W.cellPassable?.(c.x, c.z) && !W.occupantAt?.(c.x, c.z, g)).sort((a, b) => dist(a, posOf(g)) - dist(b, posOf(g)))[0] || room.cells[0];
    const r = await k.goTo(g, s, c.x, c.z, label || 'the ' + room.id); if (r.fail) return { ms: 2500, fail: true };
    if (r.done && !g.turnMove) k.walkTo(g, c.x, c.z);   // ("there" is within 1.6: one just outside the room stood there for good)
    return { ms: r.ms || 1500 };
  }
  async function eat(g, s) {
    const k = K(), rooms = roomsOf('hatchery').filter(r => (hatch.get(r.id)?.food || 0) > 0);
    if (!rooms.length) { hungryNoFood.add(g.id); return null; }
    hungryNoFood.delete(g.id);
    const room = rooms.sort((a, b) => dist(centre(J().places.placeNamed(a.id)), posOf(g)) - dist(centre(J().places.placeNamed(b.id)), posOf(g)))[0];
    k.setDoing(g, s, 'going to the canteen to eat');
    const w = await goRoom(g, s, room, 'the canteen'); if (w) return w;
    const h = hatch.get(room.id); h.food = Math.max(0, h.food - (R.get(g.id)?.job?.trait === 'glutton' ? 2 : 1)); clip(g, 'pickup'); badge(g, 'eats'); api.sound('pickup', g);
    const m = m0(g); if (m) m.hunger = 0;
    R.adjust(g.id, R.rules.ate, 'ate');
    k.setDoing(g, s, 'eating in the canteen');
    return { ms: 3500 };
  }
  async function rest(g, s) {
    const k = K(), m = m0(g);
    if (g.pose?.mode === 'lie') { if (m) m.tired = Math.max(0, m.tired - .12); k.setDoing(g, s, 'asleep in the dormitory'); if (m && m.tired <= .05) { k.wake(g, s); R.adjust(g.id, R.rules.slept, 'slept'); return { ms: 1500 }; } return { ms: 4000 }; }
    const lairs = roomsOf('lair'); if (!lairs.length) { noBed.add(g.id); return null; }
    noBed.delete(g.id);
    const beds = lairs.flatMap(r => thingsIn(r, /^(bed|hay)$/)).filter(b => !api.state.characters.some(c => c !== g && c.pose?.mode === 'lie' && dist(posOf(c), b) < .8));
    const bed = beds.sort((a, b) => dist(a, posOf(g)) - dist(b, posOf(g)))[0];
    k.setDoing(g, s, 'going to its bed in the dormitory');
    if (!bed) { const w = await goRoom(g, s, lairs[0], 'the dormitory'); if (w) return w; try { W.tablefolkUses?.lieOnFloor?.(g); } catch {} return { ms: 4000 }; }
    const r = await k.goDo(g, s, bed, `use(${bed.type})`);
    if (r.fail) { try { W.tablefolkUses?.lieOnFloor?.(g); } catch {} }
    return { ms: r.ms || 3000 };
  }
  // its work, by kind: training at a dummy, study at a bookcase, crafting at an anvil (a session every "every" game
  // minutes there, half that when slapped), guarding its room
  const WORK = {
    train: { room: 'training', at: /^(dummy|target)$/, clip: 'attack', doing: 'training', every: 60,
      done(g) { if (api.resource('gold') < 1) return 'no gold to train with'; api.resource('gold', -1); const r = R.train(g.id); R.deed(g.id, r.up ? 'level' : 'train', r.up ? { n: r.level } : {}); if (r.up) { narrate(`${called(g)} has grown stronger: level ${r.level}. Its wage rises to ${R.wageOf(g.id)} gold.`); const hp = maxHpOf(g) + R.rules.hpStep; api.setBrainConfig(g.id, { maxHp: hp, hp }); badge(g, `level ${r.level}!`); burst(posOf(g).x, posOf(g).z, [1, .9, .4]); } else badge(g, '+1 xp'); return null; } },
    research: { room: 'library', at: /^(bookcase|lectern)$/, clip: 'cast', doing: 'studying', every: 45,
      done(g) { const r = R.research(g.id); R.deed(g.id, 'research'); badge(g, `research ${r.points}`); for (const u of r.unlocked) { narrate(`The warlocks have mastered ${u}! A new power: ${u === 'lightning' ? '⚡ Lightning' : u}.`); B()?.render?.(); W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'research', unlocked: u } })); } return null; } },
    craft: { room: 'workshop', at: /^(anvil|workbench)$/, clip: 'hammer', doing: 'crafting', every: 60,
      done(g) { const r = R.craft(g.id); R.deed(g.id, 'craft'); api.sound('hit', g); if (r.made) { narrate(`The workshop has made a trap. Mark where it goes (Mark, trap).`); badge(g, 'a trap!'); } else badge(g, 'hammers'); return null; } },
  };
  async function work(g, s, c) {
    const k = K(), kind = KINDS[c.kind], w = WORK[kind.work];
    if (w) {
      const rooms = roomsOf(w.room);
      if (rooms.length) {
        const st = thingsIn(rooms[0], w.at).concat(rooms.slice(1).flatMap(r => thingsIn(r, w.at))).sort((a, b) => dist(a, posOf(g)) - dist(b, posOf(g)));
        const busy = st.filter(o => !creatures().some(o2 => o2 !== g && dist(posOf(o2), o) < 1.3));
        const o = busy[0] || st[0];
        if (o) {
          k.setDoing(g, s, `${w.doing} in the ${ROOM[w.room].label}`);
          if (dist(posOf(g), o) > 1.6) { const r = await k.goDo(g, s, o, null); if (r.fail) return { ms: 2500 }; if (!r.done) return { ms: r.ms || 1500 }; }
          try { W.setCharacterFacing?.(g, new (BAB().Vector3)(Math.sign(o.x - posOf(g).x), 0, Math.sign(o.z - posOf(g).z))); } catch {}
          clip(g, w.clip);
          const st2 = (s.keeper ||= {});
          st2.workAt ??= gm(); if (gm() - st2.workAt >= quick(g, w.every)) { st2.workAt = gm(); const why = w.done(g); if (why) { k.setDoing(g, s, why); return { ms: 6000 }; } }
          return { ms: quick(g, 2200) };
        }
      }
    }
    // guards: walk about their room; anyone without its room: about the lair or the heart
    const home = kind.work === 'guard' ? roomsOf(kind.wants)[0] : null, any = home || roomsOf('lair')[0];
    k.setDoing(g, s, home ? `guarding the ${home.id}` : any ? `resting in the ${any.id}` : 'at a loose end');
    const cells = any ? any.cells : [heart()], c2 = pick(cells);
    if (Math.random() < .5 && dist(posOf(g), c2) > 1) { const r = await k.goTo(g, s, c2.x, c2.z, any ? 'the ' + any.id : 'the furnace'); return { ms: (r.ms || 1500) + 1500 }; }
    return { ms: 3500 };
  }
  async function leave(g, s) {
    const k = K(), p = portal();
    k.setDoing(g, s, 'leaving the dungeon');
    if (dist(posOf(g), p) > 1.5 && (s.keeperLeaveTries = (s.keeperLeaveTries || 0) + 1) < 14) { const r = await k.goTo(g, s, p.x, p.z, 'the portal'); if (!r.fail) return { ms: r.ms || 2000 }; }
    burst(posOf(g).x, posOf(g).z, [.7, .4, 1]);
    narrate(`${called(g)} the ${KINDS[R.get(g.id)?.kind]?.label || 'creature'} has left the dungeon.`); tally.left++;
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'left', id: g.id } }));
    R.remove(g.id); despawn(g);
    return { ms: 5000 };
  }
  // ---- let go by the player's word ("you're free to go, and here's ten gold"): the money is paid, and they walk out by
  // the front gate (staff who came through the portal: by the portal). A prisoner thanked and freed stayed on as staff for
  // 6 gold, and the ten never left the treasury (2026-12-19). St Merrimoor's hears of it: one fewer comes next time
  const going = new Map();   // id -> { x, z, at, tries }
  const slipOut = g => { const p = heroDoor(); try { chamber.get(g.id)?.mesh?.dispose(); } catch {} chamber.delete(g.id); prisoners.delete(g.id); promises.drop?.(g); if (p) going.set(g.id, { x: Math.round(p.x), z: Math.round(p.z), at: performance.now() }); };
  function letGo(g, gold = 0) {
    const was = chamber.get(g.id) || prisoners.get(g.id), hero = !!was || !KINDS[R.get(g.id)?.kind]?.wants && R.get(g.id)?.kind === 'renegade', have = Math.floor(api.resource('gold')), pay = Math.min(gold, have);
    if (pay) { api.resource('gold', -pay); piles(); badge(g, `+${pay} gold`); api.sound('keeper_gold', g); }
    try { was?.mesh?.dispose(); } catch {} chamber.delete(g.id); prisoners.delete(g.id); R.remove(g.id); promises.drop?.(g);
    const p = hero ? heroDoor() : portal(); going.set(g.id, { x: Math.round(p.x), z: Math.round(p.z), at: performance.now() });
    tally.freed += hero ? 1 : 0; note(hero ? 'freed' : 'dismissed', { id: g.id, gold: pay }); if (hero) api.flag('keeper_stayedHome', true);
    const short = gold > pay ? ` You promised ${gold} and have ${pay}. I shall tell them it was the thought.` : '';
    api.say(g, (hero ? pick([`Free? Just like that? ${pay ? `And ${pay} gold? ` : ''}Nobody at St Merrimoor's is going to believe this.`, `You kept your word. ${pay ? `And paid. ` : ''}I shall have to rethink several songs.`]) : pick([`Right. I will get my hat.${pay ? ` And ${pay} gold. That is more than the last place gave me.` : ''}`, 'I was leaving anyway. I have been leaving for days.'])) + short, true);
    narrate(`${called(g)} ${hero ? 'walks free by the front gate' : 'leaves your service by the portal'}${pay ? ` with ${pay} gold` : ''}.`);
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'freed', id: g.id, gold: pay } })); B()?.render?.();
  }
  function goingTick() {
    for (const [id, w] of going) { const g = byId(id); if (!g) { going.delete(id); continue; }
      if (dist(g.root.position, w) < 1.8 || performance.now() - w.at > 45000)   // (the body: its square is the journey's end from the first step)
        { going.delete(id); burst(posOf(g).x, posOf(g).z, [.8, .8, 1], 90); despawn(g); continue; }
      if (!g.turnMove) J()?.walkTo?.(g, w.x, w.z); }
  }
  // (the package api's despawn: the keeper's own left a prisoner turned skeleton standing, back on its feet, in the prison)
  function despawn(g) { api.despawn(g); }
  // the heroes who can get at us: a party behind solid rock is nobody's business yet (the kobolds hid from it and never
  // dug the way open, and nobody ever met, QA 2026-12-19)
  let raidersAt = 0, raidersNow = [];
  function raiders() {
    const all = heroes(); if (!all.length) return all;
    if (performance.now() - raidersAt > 1500) { raidersAt = performance.now(); const h = heart(); raidersNow = all.filter(x => reach(h, posOf(x))); }
    return raidersNow.filter(x => !x.defeated);
  }
  async function urgent(g, s, j) {
    if (!on) return null;
    if (held.includes(g)) return { ms: 1500 };
    if (captive(g)) { const z = await schemes.turn(g, s); if (z) return z; K().setDoing(g, s, chamber.has(g.id) ? DEVICES[chamber.get(g.id).device].doing : 'sulking in a cell'); return { ms: 4000 }; }
    // (what the player asked of it and it agreed to, keeper-promise.js; a kobold takes the gold in its hands home first)
    if (isImp(g)) return impTurn(g, s, j);
    if (jobs.is(g)) { K().setDoing(g, s, 'waiting for an interview'); return { ms: 2000 }; }
    return urgentStaff(g, s, j);
  }
  // The kobolds do not wait for their turn in the world's round: it goes to one character after another, and with two dozen of
  // them in the dungeon a kobold struck the rock once in eight seconds (2026-12-20). The keeper runs them itself, as it does the heroes
  const impBusy1 = new Set(), impNext = new Map();
  async function impTurn(g, s, j) {
    const now = performance.now(), due = impNext.get(g.id) || 0, rate = W.tablefolkModes?.speed || 1; if (impBusy1.has(g.id) || due > now) return { ms: Math.max(1000, (due - now) * rate) };
    impBusy1.add(g.id); try { const r = await impStep(g, s, j) || { ms: 2000 }; impNext.set(g.id, performance.now() + Math.max(quick(g, 1900), r.ms || 0) / rate); return r; } finally { impBusy1.delete(g.id); }
  }
  function koboldTurns() {
    if (!on || !W.tablefolkLive?.on || W.tablefolkModes?.paused) return; const now = performance.now();
    for (const g of hands()) { if (impBusy1.has(g.id) || (impNext.get(g.id) || 0) > now || g.pose?.mode === 'lie' || W.tablefolkModes?.mayAct?.(g) === false) continue; const s = K()?.S(g), j = J()?.jobOf?.(g); if (s && j) impTurn(g, s, j).catch(e => console.warn('[keeper] kobold', g.id, e)); }
  }
  async function impStep(g, s, j) { const raid = raiders(), p = raid.length ? await promises.fight(g, s, raid) : (api.inventory(g)?.gold || 0) > 0 ? null : await schemes.turn(g, s) || await promises.turn(g, s); if (p) return p; if (raid.length) return wayOn.brave() ? braveTurn(g, s, raid) : flee(g, s); return impWork(g, s, j); }
  async function urgentStaff(g, s, j) {
    const c = creature(g); if (!c) return null;
    if ((frozen.get(g.id) || 0) > performance.now()) { K().setDoing(g, s, 'standing to attention'); return { ms: 500 }; }
    if (c.leaving) return leave(g, s);
    const k = K(), raid = raiders();
    // a call to arms: to the spot, and fight what comes near it
    if (rally && rally.until > gm()) {
      // (they hold the flag: what comes to it or to them is fought, and anyone at the heart. Within 8 squares they ran off to
      // wherever the heroes were, and an assembly in the corridor was none; 2026-12-19)
      const near = raid.filter(h => dist(posOf(h), rally) < 3.6 || dist(posOf(h), posOf(g)) < 1.9 || dist(posOf(h), heart()) < 3.5).sort((a, b) => dist(posOf(a), posOf(g)) - dist(posOf(b), posOf(g)))[0];
      if (near) { k.setDoing(g, s, `fighting ${title(near)}`); return { ms: await closeAndStrike(g, near, (x, z) => J().walkTo(g, x, z)) }; }
      k.setDoing(g, s, 'answering the assembly bell');
      if (g.pose?.mode === 'lie') k.wake(g, s);
      const kk = (s.keeper ||= {}); if (!kk.rallyAt || kk.rallyFor !== rally) { kk.rallyFor = rally; kk.rallyAt = api.freeCell(rally.x + Math.round(Math.random() * 2 - 1), rally.z + Math.round(Math.random() * 2 - 1), 2) || rally; }
      if (dist(posOf(g), kk.rallyAt) > 1.2) { const r = await k.goTo(g, s, kk.rallyAt.x, kk.rallyAt.z, 'assembly'); if (r.fail) kk.rallyAt = null; return { ms: Math.min(2500, r.ms || 2000) }; }
      return { ms: 2000 };
    }
    // heroes in the dungeon: muster at the heart, then go in together (one at a time, as they came from their rooms,
    // three heroes cut them down one by one); a creature a hero reaches on its way fights back. At the nearest:
    // code closes in itself (the core's fighters wait for a line of sight a tunnel's corner hides)
    if (raid.length && !W.tablefolkReflex?.carriesOn?.(g)) {
      const p = await promises.fight(g, s, raid); if (p) return p;
      const foe = raid.slice().sort((a, b) => dist(posOf(a), posOf(g)) - dist(posOf(b), posOf(g)))[0];
      if (g.pose?.mode === 'lie') k.wake(g, s);
      if (charged(foe) || dist(posOf(foe), posOf(g)) < RAID.cornered) { k.setDoing(g, s, `fighting ${title(foe)}`); return { ms: await closeAndStrike(g, foe, (x, z) => J().walkTo(g, x, z)) }; }
      return muster(g, s, raid);
    }
    // the council: everyone to the heart
    if (council?.members.includes(g.id)) { k.setDoing(g, s, 'at the staff meeting'); const h = heart(), kk = (s.keeper ||= {}); if (kk.councilFor !== council) { kk.councilFor = council; const a = Math.random() * 6.28; kk.councilAt = api.freeCell(Math.round(h.x + 1.8 * Math.cos(a)), Math.round(h.z + 1.8 * Math.sin(a)), 1) || h; } if (dist(posOf(g), kk.councilAt) > 1.2 && dist(posOf(g), h) > 2.6) { const r = await k.goTo(g, s, kk.councilAt.x, kk.councilAt.z, 'the furnace'); return { ms: r.ms || 2000 }; } return { ms: 2000 }; }
    const m = m0(g), above = words(g);
    if (R.striking(g.id)) { k.setDoing(g, s, 'on strike'); if (Math.random() < .15) grumble(g, 'strike'); const lair = roomsOf('lair')[0]; if (lair) { const w = await goRoom(g, s, lair, 'the dormitory'); if (w) return w; } return { ms: 5000 }; }
    if (g.pose?.mode === 'lie' && (m?.tired ?? 0) > .05) return rest(g, s);
    if ((m?.hunger ?? 0) >= (above ? .85 : .55)) { const r = await eat(g, s); if (r) return r; }
    if ((m?.tired ?? 0) >= (above ? .9 : .7)) { const r = await rest(g, s); if (r) return r; }
    { const p = await schemes.turn(g, s) || await promises.turn(g, s); if (p) return p; }   // (a plan of its own: keeper-schemes.js, brains that act only)
    if (above) return null;   // above rails: the agency's activities (ours among them)
    if (R.happy(g.id) < R.rules.complainBelow && Math.random() < .06) grumble(g);
    return work(g, s, c);
  }
  // ---- a raid: the creatures muster at the heart and go in together; the kobolds flee
  // (the charge holds for the rest of the raid once given: the group spreads as it fights)
  function charged(foe) {
    const gr = foe?._threat?.group; if (!gr) return true;
    if (gr.keeperCharge) return true;
    const h = heart(), all = creatures().filter(o => !held.includes(o) && !promises.away(o)), raid = heroes();
    const at = all.filter(o => dist(posOf(o), h) < RAID.musterRadius + .4).length;
    const near = Math.min(99, ...raid.map(r => dist(posOf(r), h)));
    if (musterReady({ atMuster: at, total: all.length, heroToHeart: near })) { gr.keeperCharge = true; narrate(near < RAID.heartAlarm ? 'The heroes are at the furnace: the creatures fall on them!' : `The creatures have gathered at the furnace (${at}), and go out together to meet the heroes.`); }
    return !!gr.keeperCharge;
  }
  async function muster(g, s, raid) {
    const k = K(), h = heart(), kk = (s.keeper ||= {});
    k.setDoing(g, s, 'gathering at the furnace against the heroes');
    if (!kk.musterAt || kk.musterFor !== raid[0]?._threat?.group) {
      kk.musterFor = raid[0]?._threat?.group;
      const a = Math.random() * 6.28, r = 1 + Math.random() * 1.2;
      kk.musterAt = api.freeCell(Math.round(h.x + r * Math.cos(a)), Math.round(h.z + r * Math.sin(a)), 2) || h;
    }
    if (dist(posOf(g), kk.musterAt) > 1.2 && dist(posOf(g), h) > RAID.musterRadius - .4) { const r = await k.goTo(g, s, kk.musterAt.x, kk.musterAt.z, 'the furnace'); if (r.fail) kk.musterAt = null; return { ms: Math.min(2000, r.ms || 1500) }; }
    return { ms: 900 };
  }
  // a kobold in a raid: away from the heroes (behind the heart while they are far from it, else the open square
  // farthest from them); one a hero has caught strikes back
  async function flee(g, s) {
    const k = K(), raid = heroes(), p = posOf(g), kk = (s.keeper ||= {});
    const foe = raid.slice().sort((a, b) => dist(posOf(a), p) - dist(posOf(b), p))[0];
    if (dist(posOf(foe), p) < 1.5) { k.setDoing(g, s, `cornered by ${title(foe)}`); return { ms: await closeAndStrike(g, foe, (x, z) => J().walkTo(g, x, z)) }; }
    const away = c => Math.min(...raid.map(r => dist(posOf(r), c)));
    if (!kk.fleeTo || away(kk.fleeTo) < 4 || gm() - (kk.fleeAt || 0) > 20) {
      const h = heart(), safe = away(h) > 8;
      const cands = [...roomsOf().flatMap(r => r.cells), ...['heart', 'cavern'].flatMap(id => { const q = placeNamed(id), o = []; if (q?.x0 != null) for (let x = Math.ceil(q.x0); x <= q.x1; x++) for (let z = Math.ceil(q.z0); z <= q.z1; z++) o.push({ x, z }); return o; })]
        .filter(c => !isRock(c.x, c.z) && W.cellPassable?.(c.x, c.z));
      const score = c => safe ? -dist(c, h) * 2 + Math.min(away(c), 12) : away(c) - dist(c, p) * .15;
      kk.fleeTo = cands.sort((a, b) => score(b) - score(a))[Math.floor(Math.random() * 3)] || h; kk.fleeAt = gm();
    }
    k.setDoing(g, s, 'hiding from the heroes');
    if (dist(p, kk.fleeTo) > 1.2) { const r = await k.goTo(g, s, kk.fleeTo.x, kk.fleeTo.z, 'safety'); if (r.fail) kk.fleeTo = null; return { ms: Math.min(1500, r.ms || 1200) }; }
    return { ms: 1000 };
  }
  // the heroes' party for tonight, by the dungeon and the day (keeper-core heroParty): the threat kind's count and health
  const raidDay = () => W.tablefolkKeeper?.dayOverride || W.tablefolkClock?.now?.()?.day || 1;
  // (each with a name of their own: the one in lost property is spoken of, and to, by it)
  // (whoever sits in lost property, became a skeleton or went home on the player's word does not walk in again as a raider:
  // Basil Thrupp, let go with a promise, was back with the next party, 2026-12-20)
  const namesLeft = () => { const own = new Set(R.list().map(c => String(R.get(c.id)?.was || '').toLowerCase().replace(/ /g, '_')).concat(diary.filter(e => /^(freed|risen|enrolled|converted|died)$/.test(e.k)).map(e => String(e.was || e.id || '').toLowerCase().replace(/ /g, '_')), api.state.characters.map(c => c.id))); const left = HERO_NAMES.filter(n => !own.has(n)); const free = left.length > 5 ? left : HERO_NAMES.filter(n => !byId(n) && !staffWere().has(n)); return free.sort(() => Math.random() - .5); };
  const staffWere = () => new Set(R.list().map(c => String(R.get(c.id)?.was || '').toLowerCase().replace(/ /g, '_')));
  const HERO_NAMES = ['basil_thrupp', 'hilda_brisk', 'sir_osric_pym', 'cuthbert_vane', 'winifred_dart', 'lady_maud_quill', 'percival_stout', 'agnes_fairweather', 'ned_larkspur', 'dorothea_bright', 'humphrey_nettle', 'prunella_frost', 'sir_giles_oakum', 'tobias_wren', 'lady_enid_marsh', 'florence_tuck', 'barnaby_pell', 'sir_lionel_crisp', 'harriet_moss', 'augustus_finch',
    'mabel_oakes', 'rufus_penn', 'lady_ottoline_gray', 'simon_quick', 'beatrix_holloway', 'edmund_sparrow', 'sir_wilfred_tansy', 'clara_whitlock', 'oswin_hart', 'theodora_lamb', 'gilbert_frome', 'ivy_marchbanks', 'sir_crispin_dole', 'nora_bellweather', 'felix_underhill', 'rosalind_tweed'];
  function scaleRaid() {
    const p = heroParty({ day: raidDay(), creatures: R.list().filter(c => !c.leaving).map(c => ({ kind: c.kind, level: c.level })) });
    const kind = W.tablefolkThreats?.KINDS?.heroes; if (kind) { kind.count = p.heroes.length; kind.hp = p.hp; kind.names = namesLeft(); }
    return p;
  }

  // quick decisions (app/reflex.js, only with a decision model on the player's own computer): what a member of staff does when the
  // heroes come within reach of it; farther off, and without such a model, they muster as above. The player's bell, what one of
  // them promised, the kobolds' own turns and whoever is held stay as they are
  const quickHook = {
    only: true,
    mine: g => on ? !(isImp(g) || !creature(g) || captive(g) || held.includes(g) || jobs.is(g) || creature(g).leaving || (frozen.get(g.id) || 0) > performance.now() || rally && rally.until > gm() || promises.away(g)) : null,
    foes: g => on ? raiders().filter(h => dist(posOf(h), posOf(g)) < 7).sort((a, b) => dist(posOf(a), posOf(g)) - dist(posOf(b), posOf(g))).slice(0, 4) : null,
    directive: g => {
      const c = on && creature(g); if (!c) return null; const gr = charged(raiders()[0]), like = R.happy(g.id);
      return `${String(api.getBrainConfig(g.id)?.personality || '').slice(0, 200)} ${R.striking(g.id) ? 'You are on strike: the heroes are the boss\'s trouble. Only when one is right beside you do you hit back or get away.' : like < 30 ? 'You are badly treated here and will not be cut to pieces for this boss: you fight a hero right beside you while you are unhurt, else you keep out of their way.' : gr ? 'The staff are attacking together: you attack the nearest hero, and help a friend who is being hit.' : 'The staff gather at the furnace and then attack together: you go there, unless a hero is right beside you or a friend is being hit; then you fight.'} When you are close to falling, you get away.`;
    },
    lines: g => on && creature(g) ? [charged(raiders()[0]) ? 'The staff are attacking now, all together.' : 'The staff are still gathering at the furnace.'] : [],
    options: (g, { foes, friends, s }) => {
      if (!on || !creature(g)) return []; const raid = raiders(), walk = (x, z) => J().walkTo(g, x, z), hit = f => async () => f.defeated ? null : { ms: await closeAndStrike(g, f, walk) }, near = d => d < 1.6 ? 'right beside you' : `${Math.round(d)} steps away`;
      const out = foes.slice(0, 3).map(f => ({ key: 'fight:' + f.id, label: `attack ${title(f)}, ${near(dist(posOf(f), posOf(g)))}`, doing: `fighting ${title(f)}`, run: hit(f) }));
      for (const c of friends) { const f = foes.find(f => dist(posOf(f), posOf(c)) < 1.9); if (f) out.push({ key: 'help:' + c.id, label: `help ${called(c)}, who is being hit`, doing: `helping ${called(c)}`, run: hit(f) }); }
      if (raid.length && !charged(raid[0]) && dist(posOf(g), heart()) > RAID.musterRadius) out.push({ key: 'muster', label: 'go to the furnace, where the others gather', doing: 'gathering at the furnace against the heroes', run: () => charged(raid[0]) ? null : muster(g, s, raid) });
      out.push({ key: 'away', label: 'run away and hide from the heroes', doing: 'hiding from the heroes', run: () => heroes().length ? flee(g, s) : null });
      return out;
    },
  };

  // above rails: our activities among the others
  function options(g, s, j) {
    if (!on || isImp(g)) return [];
    const c = creature(g); if (!c) return [];
    const out = [], kind = KINDS[c.kind], w = WORK[kind.work];
    if (w && roomsOf(w.room).length) out.push({ key: 'keeper:work', kind: 'work', cmd: w.doing, label: `${w.doing} in the ${ROOM[w.room].label}`, doing: w.doing, run: async (g2, s2, j2, a) => { a.cap ||= 120; const r = await work(g2, s2, c); return { busy: true, ms: r.ms }; } });
    if ((m0(g)?.hunger ?? 0) > .35 && roomsOf('hatchery').length) out.push({ key: 'keeper:eat', kind: 'eat', cmd: 'eat', label: 'eat in the canteen', doing: 'going to eat', run: async (g2, s2) => { const r = await eat(g2, s2); return r && (m0(g2)?.hunger ?? 0) > .1 ? { busy: true, ms: r.ms } : { done: true, text: 'ate' }; } });
    if ((m0(g)?.tired ?? 0) > .4 && roomsOf('lair').length) out.push({ key: 'keeper:sleep', kind: 'sleep', cmd: 'sleep', label: 'sleep in the dormitory', doing: 'going to sleep', run: async (g2, s2) => { const r = await rest(g2, s2); return r && (m0(g2)?.tired ?? 0) > .05 ? { busy: true, ms: r.ms } : { done: true, text: 'slept' }; } });
    if (R.happy(g.id) < 60) out.push({ key: 'keeper:grumble', kind: 'talk', cmd: 'complain', label: `complain about ${grievance(c)}`, doing: 'complaining', run: async g2 => { await grumble(g2); return { done: true, text: 'complained' }; } });
    if (R.happy(g.id) < R.rules.strikeBelow) out.push({ key: 'keeper:strike', kind: 'refuse', cmd: 'go on strike', label: 'go on strike until the boss does better', doing: 'striking', run: async g2 => { R.strike([g2.id], 1); await say(g2, pick(LINES.strike), 'You put down your work and refuse to do any more until your boss treats you better. Say so in one short sentence.'); return { done: true, text: 'went on strike' }; } });
    return out;
  }

  // ---------------------------------------------------------------- words: complaints, the council (templated on rails, their own above)
  const LINES = {
    pay: ['Where is my gold, boss?', 'No gold, no work. That is the deal.', 'I have not been paid. I remember that.', 'A pay day came and went, and my purse is empty.'],
    hungry: ['The canteen is empty. I have started on the menu board.', 'I am starving down here.', 'Food, boss. We need food.'],
    sleep: ['There is no bed for me. I sleep on rock like a beast.', 'Build us a proper dormitory, boss.'],
    slap: ['That was COLD. I will remember it.', 'My sandwich was in that pocket, boss.', 'I am working, I am working! Drip. Drip.'],
    late: ['It is gone nine, boss, and my purse is still flat.', 'Late wages. My last boss was late, and now he is a lampshade.', 'We will take it late. We will not take it quietly.'],
    general: ['This dungeon is a miserable hole.', 'The other students treat their creatures better.', 'I did not come all this way for this.'],
    strike: ['I am not lifting a finger until I am paid.', 'We stop work. All of us.', 'No more. Pay us, then we talk.'],
    council: {
      wait: ['The boss has always paid before. I will wait one more pay day.', 'Patience. Give the boss time.', 'I stay, for now. But I am counting.'],
      strike: ['We stop work until the gold comes!', 'No more work for nothing. Down tools!', 'I will not train, dig or lift a thing until we are paid.'],
      leave: ['I am leaving. There are other dungeons.', 'Pay us or I walk out of this hole for good.', 'I am done with this boss. Find another fool.'],
    },
  };
  function grievance(c) {
    if (R.lastPay()?.how === 'missed') return 'the wages you were not paid';
    const w = [...c.why].reverse().find(x => x.d < 0)?.why || '';
    return /paid/.test(w) ? 'the wages you were not paid' : /hungry/.test(w) ? 'the empty canteen' : /bed/.test(w) ? 'having no bed' : /slap|lift|soak|picked/.test(w) ? 'the buckets of cold water' : 'how your boss treats you';
  }
  const lastGrumble = new Map();
  async function grumble(g, kind) {
    const c = creature(g); if (!c) return;
    const t = performance.now(); if (t - (lastGrumble.get(g.id) || -1e9) < 40000) return; lastGrumble.set(g.id, t);
    const gr = grievance(c), pool = kind ? LINES[kind] : /wages/.test(gr) ? LINES.pay : /canteen/.test(gr) ? LINES.hungry : /bed/.test(gr) ? LINES.sleep : /cold water/.test(gr) ? LINES.slap : LINES.general;
    await say(g, pick(pool), `You are unhappy working in this dungeon (happiness ${Math.round(c.happy)} of 100). Complain about ${gr} in one short sentence, in your own words.`);
  }
  const who = g => { const c = creature(g), cfg = api.getBrainConfig(g.id) || {}; return `You are ${g.id}, a ${KINDS[c?.kind]?.label || 'creature'} on the staff of an apprentice villain, your boss. ${String(cfg.personality || '').slice(0, 200)} Your happiness is ${Math.round(c?.happy ?? 50)} of 100, your loyalty ${Math.round(c?.loyal ?? 50)}. Your wage is ${R.wageOf(g.id)} gold a pay day.`; };
  async function say1(g, user, max = 50) {
    try {
      W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: g.id, kind: 'keeper' } }));
      const out = await W.tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: who(g) }, { role: 'user', content: user }], max_tokens: max, temperature: .7, agentId: g.id, thinking: false });
      let t = unstage(out?.choices?.[0]?.message?.content).replace(/\([^)]*\)/g, ' ').split('\n').map(s => s.trim()).filter(Boolean)[0] || '';
      t = spoken(t.replace(/^(\w+\s*:|say\()+/i, '').replace(/\)\s*$/, ''), g.id, 200);
      return t.length > 3 ? t : null;
    } catch (e) { console.warn('[keeper] brain', e); return null; }
  }
  // a line: the creature's own words above rails, else the templated one; said aloud
  async function say(g, line, prompt) {
    let text = line, by = 'code';
    if (prompt && words(g)) { const t = await say1(g, prompt); if (t) { text = t; by = 'model'; } }
    try { api.say(g, text, true); } catch {}
    return { text, by };
  }
  async function holdCouncil(reason = 'wages') {
    if (council) return council;
    const members = creatures().map(g => g.id); if (!members.length) return null;
    council = { members, at: gm(), reason, speeches: [] };
    narrate(`Staff meeting! The creatures gather at the furnace to argue about their ${reason}.`);
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'council', phase: 'start', members } }));
    // half a minute at most to gather
    const t0 = performance.now();
    while (performance.now() - t0 < 30000 && members.some(id => { const g = byId(id); return g && dist(posOf(g), heart()) > 3.2; })) await new Promise(r => setTimeout(r, 800));
    const speakers = members.map(byId).filter(Boolean).sort((a, b) => R.happy(a.id) - R.happy(b.id)).slice(0, 5);
    const stances = [];
    for (const g of speakers) {
      const base = R.stance(g.id), r = await say(g, pick(LINES.council[base]), `Your boss, the apprentice villain, did not pay your wages (${R.wageOf(g.id)} gold). The creatures are arguing at a staff meeting by the furnace. Say in one or two short sentences whether you will wait for the gold${R.mayLeave() ? ', stop work until you are paid, or leave the dungeon' : ' or stop work until you are paid'}.`);
      let st = r.by === 'model' ? (stanceOf(r.text) || base) : base; if (st === 'leave' && !R.mayLeave()) st = 'strike';
      council.speeches.push({ who: g.id, text: r.text, by: r.by, stance: st }); stances.push(st);
      await new Promise(res => setTimeout(res, 1600));
    }
    const v = vote(stances); council.outcome = v;
    const leavers = council.speeches.filter(x => x.stance === 'leave').map(x => x.who);
    if (v.outcome === 'strike') { R.strike(members); narrate(`The staff meeting has voted: the creatures stop work until they are paid (${v.votes.strike} for a strike).`); }
    else if (v.outcome === 'leave') narrate(`The staff meeting breaks up in anger: ${leavers.join(' and ')} will leave the dungeon.`);
    else narrate(`The staff meeting has voted to wait for their gold${leavers.length ? `, but ${leavers.join(' and ')} will not` : ''}.`);
    for (const id of v.outcome === 'wait' && leavers.length < 2 ? leavers.slice(0, 1) : leavers) { const c = R.get(id); if (c) c.leaving = true; }
    lastCouncil = council; council = null; tally.councils++;
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'council', phase: 'end', outcome: v.outcome, votes: v.votes, leavers } }));
    return lastCouncil;
  }

  // ---------------------------------------------------------------- pay day: a demand made of the keeper
  // An hour to pay in, counted down at the top with the button beside it; time slows to ×1 so that nobody misses it.
  // Not paid by then: they grumble, and it can still be paid until the next pay day. Only then is it missed (a staff
  // meeting), and only the second time running does anyone leave. "Always pay" does it by itself while there is gold.
  let lastPaydayHour = null, startHour = null, lastSeenHour = null, autoPay = false, payAt = 0;
  function slow(why) { const M = W.tablefolkModes; if ((M?.speed || 1) <= 1) return; M.setSpeed(1); speedButton(); toast(`Time runs at ×1 again: ${why}.`, 'info'); }
  // saved at once after what the player would hate to do twice (an order given 30 seconds before a reload was lost, and
  // wages were paid twice, 2026-12-19): the journey is otherwise saved every 15 seconds
  let saveT = 0;
  // (a hire, a death, a promise: at once. A page that went a moment later put Urga back at her interview, 2026-12-20)
  const saveNow = () => { clearTimeout(saveT); if (on) try { W.tablefolkScenario?.saveJourney?.(); } catch (e) { console.warn('[keeper] save', e); } };
  function saveSoon() { clearTimeout(saveT); saveT = setTimeout(() => { if (on) try { W.tablefolkScenario?.saveJourney?.(); } catch (e) { console.warn('[keeper] save', e); } }, 250); }
  async function payday() {
    if (R.pending()) await missedPay();
    const p = R.payday(); if (!p) return null;
    const spokes = creatures().sort((a, b) => R.get(b.id).level - R.get(a.id).level || R.get(b.id).arrived - R.get(a.id).arrived)[0];
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'payday', n: p.n, owed: p.owed, by: p.by } }));
    if (autoPay && api.resource('gold') >= p.owed) { payWages(true); return p; }
    // (quiet: the button at the top has the time on it, and the staff say so once, the first time; it nagged, 2026-12-20)
    if (spokes && p.n <= 1) try { api.say(spokes, p.back ? `Pay day! ${p.owed} gold, boss: ${p.owed - p.back} for now, and the ${p.back} you still owe us.` : pick([`Pay day! ${p.owed} gold for the lot of us, boss.`, `Pay day, boss. That will be ${p.owed} gold, and no buttons this time.`]), true); } catch {}
    payAt = performance.now();
    B()?.render?.(); strip(); saveSoon();
    return p;
  }
  // every second: the hour is up (it stands still while heroes are in the dungeon)
  let payTicked = 0;
  function payTick() {
    const p = R.pending(), t = gm(), d = t - (payTicked || t); payTicked = t; if (!p || p.late) return;
    if (mentor.raidOn() || envelopes.isOpen()) { p.by += Math.max(0, d); return; }   // (the clock stands still over the envelopes too)
    if (t < p.by) return;
    R.latePay(); narrate(`The wages are late. Your staff will still take the ${p.owed} gold; they will just enjoy it less.`);
    const g = creatures().sort((a, b) => R.happy(a.id) - R.happy(b.id))[0]; if (g) grumble(g, 'late');
    saveSoon();
  }
  function payWages(auto = false, gives = null) {   // gives: envelopes that are not the usual (keeper-envelope.js)
    const p = R.pending(); if (!p) { toast('No wages are owed.'); return { fail: 'no wages owed' }; }
    envelopes.close(); const wage = Object.fromEntries(p.ids.map(id => [id, gives?.[id]?.gold ?? R.wageOf(id)])), r = R.pay(api.resource('gold'), gives);
    if (!r.ok) { toast(`Cannot pay: ${r.why}.`, 'warn'); return { fail: r.why }; }
    api.resource('gold', -r.paid); piles();
    for (const id of p.ids) { const g = byId(id); if (!g) continue; badge(g, `+${wage[id]} gold`); const inv = api.inventory(g); api.setBrainConfig(id, { inventory: { ...inv, gold: (inv.gold || 0) + wage[id] } }); const c = R.get(id); if (c && !gives?.[id]) delete c.env; }
    api.sound('keeper_gold'); api.flag('keeper_paid_' + p.n, true); tally.paid++;
    narrate(gives ? `The envelopes go round: ${r.paid} gold.` : auto === true ? `Pay day: ${r.paid} gold paid in wages, as always.` : r.late ? `You pay the ${r.paid} gold, late. They bite every coin.` : `You pay ${r.paid} gold in wages${r.early ? ', promptly' : ''}. The staff are pleased.`);
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'paid', n: p.n, gold: r.paid } }));
    B()?.render?.(); strip(); saveSoon();
    return r;
  }
  const payClick = () => envelopes.any() ? envelopes.hand() : payWages();
  async function missedPay() {
    const r = R.missPay(); if (!r) return null; tally.missed++; note('missed');
    narrate(`A whole pay day went by unpaid. The ${r.owed} gold is still owed, and the staff are furious.`);
    for (const id of r.leave) { const c = R.get(id); if (c) c.leaving = true; }
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'missed', owed: r.owed } }));
    B()?.render?.(); saveSoon();
    holdCouncil('wages').catch(e => console.warn('[keeper] council', e));
    return r;
  }
  // ---- the strip under the question: what wants a hand now, as buttons (pay day; in a fight, everyone in it). Its
  // buttons are kept and changed in place, so that a click is never lost under the finger
  // In a fight every hero and every one of the staff has a place in it from the first moment to the last (grey while nothing can
  // be done, a skull when they are down): the buttons moved as bars came and went, and the wrong one was healed twice
  // while Grub died (a fourth first-time player, 2026-12-20). The two answers to their nonsense have a row of their own above
  const stripB = new Map(); let stripEl = null, trickEl = null, slots = [];
  function stripButton(id, cls, html, run, off = false, title = '') {
    let b = stripB.get(id); if (!b) { b = document.createElement('button'); b.type = 'button'; stripB.set(id, b); (cls === 'trick' ? trickEl : stripEl).appendChild(b); }
    b.className = cls; if (b._html !== html) b.innerHTML = b._html = html; b.disabled = off; b.title = title; b.onclick = e => { e.stopPropagation(); run(); }; b._seen = true;
  }
  function strip() {
    const root = document.getElementById('kMentor'); if (!root) return;
    if (!stripEl || stripEl.parentNode !== root) { stripEl?.remove(); stripB.clear(); stripEl = document.createElement('div'); stripEl.id = 'kStrip'; root.querySelector('.kObj').after(stripEl); trickEl?.remove(); trickEl = document.createElement('div'); trickEl.id = 'kTricks'; root.querySelector('.kObj').after(trickEl); }
    for (const b of stripB.values()) b._seen = false;
    const raid = on ? heroes() : [], p = on ? R.pending() : null, gold = Math.floor(api.resource('gold') || 0);
    stripEl.classList.toggle('raid', raid.length > 0); stripEl.classList.toggle('few', slots.length < 8); if (!raid.length) slots = [];
    if (raid.length) {
      visits.buttons().forEach((t, i) => stripButton('t:' + i, 'trick', `${esc(t)}${i ? '' : ` <small>${visits.left()}</small>`}`, () => { visits.answer(i); strip(); }, false, 'They cannot be hit until this ends: choose'));
      { const b = visits.buckles(); if (b) stripButton('buckles', 'trick', `🗡 Go for the buckles! <small>${b.left}</small>`, () => { visits.buckle(); strip(); }, !b.ready, b.near ? 'His armour is on back to front: a piece comes off each time' : 'Nobody is near enough to him: bring one of yours'); }
      const bar = g => { const h = W.tablefolkCombat?.hpOf?.(g) || { hp: hpOf(g), max: maxHpOf(g) }; return `<span class="kB"><i style="width:${Math.max(0, Math.min(100, 100 * h.hp / Math.max(1, h.max))).toFixed(0)}%"></i></span>`; };
      // (first names: thirteen whole ones made three rows over the fight, 2026-12-20)
      const short = g => called(g).replace(/^(?:Sir|Lady|Dame|Lord|Miss) /, '').split(' ')[0];
      const at = g => ({ who: g, x: Math.round(posOf(g).x), z: Math.round(posOf(g).z) });
      // (a small party is there from the start: a button that joined moved the others from under the pointer, 2026-12-22; else your own are there once they are hurt or need you, and keep their place from then on: fourteen buttons hid the fight, 2026-12-20)
      for (const g of raid.concat(creatures().filter(c => frozen.has(c.id) || brink.has(c.id) || hpOf(c) < maxHpOf(c) || raid.length + creatures().length < 7))) if (!slots.some(q => q.id === g.id)) slots.push({ id: g.id, foe: !!g._threat, name: short(g) });
      for (const q of slots) { const g = byId(q.id), down = !g || g.defeated || q.foe !== !!g._threat;
        if (down) { stripButton((q.foe ? 'h:' : 'c:') + q.id, 'down', `☠ ${esc(q.name)}<span class="kB"><i style="width:0"></i></span>`, () => {}, true, `${q.name} is down`); continue; }
        if (q.foe) { stripButton('h:' + g.id, 'foe' + (o => o ? o.good ? ' hit' : ' mended' : '')(visits.outcome()), `🪣 ${esc(short(g))}${bar(g)}`, () => W.tablefolkPowers?.use?.('slap', at(g)), !mentor.unlocked('slap'), 'Cold water: they gasp, and miss their next blow'); continue; }
        const ice = frozen.has(g.id), last = onBrink(g), full = hpOf(g) >= maxHpOf(g);
        stripButton('c:' + g.id, ice ? 'ice' : last ? 'brink' : '', `${ice ? '🪣' : '✚'} ${esc(short(g))}${last ? ` <small>${last}</small>` : ''}${bar(g)}`, () => W.tablefolkPowers?.use?.(ice ? 'slap' : 'heal', at(g)), !ice && (full || gold < 10 || !mentor.unlocked('heal')), ice ? 'Standing to attention: cold water brings them round' : last ? `${called(g)} is nearly done for: heal them, or lift them out with the crane` : `Heal ${called(g)}: 10 gold`); }
    } else if (p) {
      const owe = envelopes.total();   // (what is in the envelopes, if anybody has been at them: notes were lost under this button)
      const s = Math.max(0, (p.by - gm()) * (+(W.tablefolkScenario?.active?.scn?.dayMinutes) || 24) / 24 / (W.tablefolkModes?.speed || 1));
      stripButton('pay', 'pay' + (p.late ? ' late' : ''), p.late ? `💰 Wages are late: pay ${owe} gold` : `💰 Pay day: pay ${owe} gold <small>${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}</small>`, () => payClick(), gold < owe, gold < owe ? `You have ${gold} gold` : 'Pay the wages');
      stripButton('env', 'auto', '✉ Envelopes…', () => { envelopes.open(); strip(); }, false, 'Put more or less in somebody\'s envelope, or a note. You need not: the button beside it pays everybody the usual');
      stripButton('auto', 'auto', `${autoPay ? '☑' : '☐'} always pay`, () => { autoPay = !autoPay; if (autoPay && api.resource('gold') >= p.owed) payClick(); strip(); saveSoon(); }, false, 'Wages are paid by themselves on every pay day while there is gold (change it in 👹 Staff)');
    }
    if (on && !raid.length) { const m = rival.mail(); if (m) stripButton('mail', 'late' + (m.unread ? ' fresh' : ''), `✉ ${m.unread ? 'A letter from Hester Crabbe' : m.answered ? 'Her letter (answered)' : 'Her letter: write back'}`, () => { rival.open(); strip(); }, false, 'Read it, and answer if you like'); }
    for (const x of on && !raid.length ? lost : []) if (performance.now() - x.at < 30000) stripButton('d:' + x.id, 'late', `☠ ${esc(called(x.id))} has fallen`, () => glide(x.x, x.z, 1100, true), false, 'They fell here');
    // (somebody being questioned: how much nerve is left in them, wherever they sit; without it nobody knew that words do anything)
    if (on && !raid.length) for (const [id, e] of [...prisoners, ...chamber]) { if (!e.s || e.s.broke || !(performance.now() - (talkTo.get(id) ?? -1e9) < 60000)) continue; e.s.nerve ||= Math.max(1, e.s.resist); stripButton('q:' + id, 'foe', `🗝 ${esc(called(id))}: nerve${`<span class="kB"><i style="width:${Math.max(0, Math.min(100, 100 * e.s.resist / e.s.nerve)).toFixed(0)}%"></i></span>`}`, () => look(byId(id)), false, 'Words wear it down, slowly; a device in the detention room does it faster. At nothing they talk'); }
    // (somebody with a plan of their own, keeper-schemes.js: what it is seen doing; a click goes there and talks to them)
    if (on && !raid.length) for (const x of schemes.seen()) stripButton('z:' + x.id, 'plot', `👀 ${esc(called(x.id))}: ${esc(x.doing)}`, () => { const g = byId(x.id); look(g); try { W.tablefolk.selectCharacter(g); } catch {} }, false, 'They are up to something: go there, and ask them');
    for (const [id, b] of stripB) if (!b._seen) { b.remove(); stripB.delete(id); }
  }

  // ---------------------------------------------------------------- pay day's envelopes (keeper-envelope.js)
  const envelopes = createEnvelopes({ api, R, KINDS, byId, called, creatures, heroes, badge, note, brainUsable, who: g => who(g), say: (g, t, p) => say(g, t, p), strong: () => brainUsable() && W.tablefolkAgency?.acting?.() === 'strong',
    pay: gives => payWages(false, gives), remember: (id, t) => schemes.remember(id, t, 'player'), save: () => saveSoon(), paused: () => !!W.tablefolkModes?.paused });

  // ---------------------------------------------------------------- Hester Crabbe, who learns from every visit (keeper-rival.js)
  const rival = createRival({ api, B: BAB, R, KINDS, heroes, creatures, kobolds, roomsOf, posOf, dist, placeNamed, heart, openLine, narrate, toast, badge, tell: (g, t) => tell(g, t), talk: { add: x => talk.add(x) }, piles: () => piles(), prisoners: () => prisoners, despawn, hp: g => hpNow(g),
    freeze: (g, ms) => { frozen.set(g.id, performance.now() + ms / (W.tablefolkModes?.speed || 1)); clip(g, 'idle'); }, daze: (g, ms) => lastBlow.set(g.id, performance.now() + ms / (W.tablefolkModes?.speed || 1)), heal: (g, n) => { try { api.combat.heal(g, n); } catch {} },
    portalOpen: () => reach(heart(), portal()), visitIn: () => comingRaid ? 0 : mentor.visitIn() ?? 999, phase: () => mentor.phase(), nextVisit: () => mentor.nextVisit?.(), save: () => saveSoon(), acting: () => W.tablefolkAgency?.acting?.() || 'none', brainUsable, hiring: () => !!jobs.hiring?.() });

  // ---------------------------------------------------------------- arrivals
  const NAMES = { goblin: ['grub', 'snik', 'mogg', 'ratbag', 'nix', 'bogwort', 'pimm', 'stubb', 'crumpet', 'wartle'], orc: ['gorza', 'thrak', 'urga', 'brunt', 'magda', 'holg'], warlock: ['morvane', 'ilsabet', 'quill', 'ashby', 'nocturna'], dwarf: ['durin', 'grimbo', 'hilde', 'stumpf'], gnoll: ['yip', 'skree', 'tik', 'rags', 'howell'], spider: ['skitter', 'webb', 'tangle', 'octavia'], skeleton: ['rattle', 'bones', 'clatter', 'marrow', 'knuckles', 'femur', 'tibia', 'spindle', 'chalky', 'patella', 'coccyx', 'ribsy', 'shinbad', 'ossian', 'scapula', 'mandible', 'dusty', 'creak', 'sternum', 'wishbone'] };
  const PERSON = {
    goblin: 'a goblin: cheerful, greedy and quick to complain; loves the canteen and gold.',
    orc: 'an orc warrior: proud, gruff, lives to fight and train; despises slackers and late wages.',
    warlock: 'a warlock: cold, clever, ambitious; studies forbidden books and expects to be paid well for it.',
    dwarf: 'a dark dwarf: dour, strong and patient; likes hammering at the workshop and hates being rushed.',
    gnoll: 'a gnoll: twitchy and suspicious; guards the treasury and counts every coin twice, and only coins that are really there: never thanks anybody for gold that was not given.',
    spider: 'a giant spider: silent, watchful; minds the lost property office.',
    mistress: 'the school Matron: a brisk old vampire in a starched apron who runs detention; disapproves of crying, running and fresh air, and believes every ill is cured by cold porridge.',
    renegade: 'a hero of St Merrimoor\'s who changed sides in detention: sheepish, eager to prove useful, hates the lute.',
    ghost: 'the ghost of a hero who gave up in detention: mournful, a little relieved, drifts through the halls.',
    pupil: 'a pupil of St Merrimoor\'s whom nobody collected, enrolled here in an old coat: polite, a little lost, picks things up quickly.',
    skeleton: 'a skeleton raised from a fallen hero: grim, obedient, rattles when it walks.',
  };
  NAMES.mistress = ['matron_grimsby', 'matron_moss']; NAMES.renegade = ['sir_turncoat', 'dame_ditch', 'brother_bolt']; NAMES.ghost = ['wisp', 'moan', 'sigh'];
  const WEAPON = { renegade: 'sword', mistress: 'staff', goblin: 'dagger', orc: 'axe', warlock: 'staff', dwarf: 'war hammer', gnoll: 'dagger', skeleton: 'sword' };
  let arrivalSoon = false, lastArrival = -1e9;
  // one at a time (two spawns at once took the same name: two characters with one id)
  let arriving = Promise.resolve();
  function arrive(kind, at = null, own = null) { const r = arriving.then(() => arriveNow(kind, at, own)); arriving = r.catch(() => null); return r; }
  const met = new Set();
  async function spawnBody(kind, at = null, own = null) {   // (own: the name it has already)
    const K0 = KINDS[kind], p = at || portal(), c = api.freeCell(p.x, p.z, 2) || p;
    const free = (NAMES[kind] || []).filter(n => !byId(n) && !R.get(n)), old = n => `${n}_${['the_second', 'the_third', 'the_younger', 'the_other'].find(x => !met.has(`${n}_${x}`)) || 'the_last'}`, name = own && !byId(own) && !R.get(own) ? own : free.find(n => !met.has(n)) || old((NAMES[kind] || [kind])[Math.floor(Math.random() * (NAMES[kind] || [kind]).length)]); met.add(name);   // (another applicant, another name)
    return api.spawn(name, K0.body, c.x, c.z, { hostile: false, job: 'keeper_creature', hp: K0.hp, style: K0.label, personality: `${name.replace(/^\w/, x => x.toUpperCase())}, ${PERSON[kind]}`, items: WEAPON[kind] ? [WEAPON[kind]] : [] });
  }
  // on the staff: straight from the portal, or hired at an interview (terms: keeper-core.js add)
  function join(g, kind, terms = {}) {
    R.add(g.id, kind, terms);
    try { api.setBrainConfig(g.id, { skills: ['keeper_creature'] }); } catch {}
    try { W.tablefolkGroups?.join?.('creatures', g.id); } catch {}
    try { if (WEAPON[kind]) api.combat.wield(g, WEAPON[kind]); } catch {}
    if (terms.hp || terms.level > 1) try { const up = (terms.hp || 0) + R.rules.hpStep * ((terms.level || 1) - 1), hp = KINDS[kind].hp + up; api.setBrainConfig(g.id, { maxHp: hp, hp }); } catch {}
    const m = m0(g); if (m) { m.hunger = .1; m.tired = .1; }
    lastArrival = gm(); tally.arrived++;
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'arrived', id: g.id, kind } }));
    B()?.render?.();
  }
  async function arriveNow(kind, at, own) {
    const K0 = KINDS[kind], g = await spawnBody(kind, at, own); if (!g) return null;
    join(g, kind);
    burst(posOf(g).x, posOf(g).z, [.7, .4, 1], 160, 1200); api.sound('keeper_arrive', g);
    const why = K0.wants ? `drawn by your ${ROOM[K0.wants].label}` : 'from detention or lost property';
    if (kind !== 'skeleton') narrate(K0.wants ? `${called(g)} the ${K0.label} comes through the portal, ${why}.` : `${called(g)} joins your staff, ${why}.`);
    return g;
  }
  // found by a notice (the scenario's "keeper": { "adverts": true })
  const jobs = createJobs({ strong: brainReads, api, R, gm, portal, byId, spawnBody, esc, tally, heroes, badge, brainUsable, hire: join, note: (...a) => note(...a), save: () => saveSoon(), attract: () => R.attract(), say: (...a) => say(...a),
    look: g => look(g), puff: g => burst(posOf(g).x, posOf(g).z, [.7, .4, 1], 120, 900) });
  function arrivals() {
    if (jobs.on()) { if (arrivalSoon) { arrivalSoon = false; jobs.soon(); } jobs.tick().catch(e => console.warn('[keeper] notice', e)); return; }
    if (!(arrivalSoon || gm() - lastArrival >= 60)) return;
    arrivalSoon = false;
    arriving = arriving.then(() => { const kind = R.attract(); return kind ? arriveNow(kind) : null; }).catch(e => { console.warn('[keeper] arrive', e); return null; });
  }

  // ---------------------------------------------------------------- heroes
  // close in on a foe and strike (both sides: the core's fighters wait for a line of sight a tunnel's corner hides)
  const lastBlow = new Map();
  // what a party gets up to in the fight, and the player's two buttons for it (keeper-visits.js)
  const hpNow = g => { const h = W.tablefolkCombat?.hpOf?.(g) || { hp: hpOf(g), max: maxHpOf(g) }; return { hp: h.hp, max: Math.max(1, h.max) }; };
  const visits = createVisits({ heroes: () => heroes(), hp: hpNow, engaged: h => creatures().concat(kobolds()).some(o => !o.defeated && !held.includes(o) && dist(posOf(o), posOf(h)) < 2.2),
    hurt: (g, n, how) => { try { api.combat.hurt(g, n, null, how); } catch {} }, heal: (g, n) => { try { api.combat.heal(g, n); } catch {} }, daze: (g, ms) => lastBlow.set(g.id, performance.now() + ms / (W.tablefolkModes?.speed || 1)),
    say: (g, t) => api.say(g, t, true), toast: (t, k) => toast(t, k), narrate: t => narrate(t), badge: (g, t) => badge(g, t), sound: (id, g) => { try { api.sound(id, g); } catch {} }, speed: () => W.tablefolkModes?.speed || 1, paused: () => !!W.tablefolkModes?.paused, knowsLord: () => !!api.flag('keeper_lordWeak'), called, right: () => rival.right() });
  // nobody on the staff dies before the player can do something about it: a blow that may be the last waits ten seconds, with
  // their name flashing at the top (three were gone ten seconds after the first blow, 2026-12-20). Once in a fight, and again after healing
  const brinkSaid = new Map(), brink = new Map(), setDown = new Map();   // (setDown: id -> until when nobody hits somebody the crane has just put down)
  const BRINK = { hp: 5, ms: 10000 };
  const onBrink = g => { const b = brink.get(g.id); return b && !b.over && performance.now() < b.until ? Math.ceil((b.until - performance.now()) / 1000) : 0; };
  function spare(hero, g) {
    if (!R.get(g.id)) return false; if ((setDown.get(g.id) || 0) > performance.now()) { if (W.tablefolkModes?.paused) setDown.set(g.id, setDown.get(g.id) + 300); return true; } const hp = hpOf(g), near = heroes().filter(h => dist(posOf(h), posOf(g)) < 2.2).length, gr = tally.visits, now = performance.now(); let b = brink.get(g.id);
    if (hp > BRINK.hp * Math.max(1, Math.min(3, near))) { if (b && hp > b.hp + 2) brink.delete(g.id); return false; }
    if (!b || b.gr !== gr) { b = { gr, hp, until: now + BRINK.ms }; brink.set(g.id, b); badge(g, '✚ help!'); const told = brinkSaid.get(g.id) === gr; brinkSaid.set(g.id, gr); if (!told) toast(`${called(g)} is nearly done for! Heal them, or lift them out.`, 'warn'); try { api.sound('keeper_bell', g); } catch {} if (!told) try { api.say(g, pick(['Boss! A little help?', 'I can see my nan, boss. She is waving me over.', 'Boss? This is the bit where you do something!', 'Is it meant to look like that? Boss?']), true); } catch {} }
    if (W.tablefolkModes?.paused) b.until += 300; return now < b.until;
  }
  // no fight without a way on (keeper-wayon.js): the last kobolds fight, and a visitor who cannot get in digs, climbs or goes round
  const cellAt = (x, z) => ({ x: Math.round(x), z: Math.round(z) }), V3 = p => new (BAB().Vector3)(Math.round(p.x), 0, Math.round(p.z));
  const wayOn = createWayOn({ heroes: () => heroes(), fighters: () => creatures().filter(o => !o.defeated), kobolds: () => kobolds().filter(o => !o.defeated), hp: hpNow, posOf, heart, heartHp: () => R.heart(), isRock: (x, z) => isRock(x, z), edge: (x, z) => edge.has(key(x, z)), passable: (x, z) => W.cellPassable?.(x, z) !== false,
    route: (a, b) => { try { return dist(a, b) < 1.2 || !!W.findRoute?.(V3(a), V3(b))?.length; } catch { return true; } }, dig: (x, z) => { tally.dug--; dug(x, z, null); }, teleport: (g, x, z) => { const c = cellAt(x, z); g.turnMove = null; teleport(g, c.x, c.z); }, freeCell: (x, z, r) => api.freeCell(Math.round(x), Math.round(z), r),
    busy: () => visits.active() || rival.halted(), still: () => !!W.tablefolkModes?.paused || !!W.tablefolkLive && !W.tablefolkLive.on || performance.now() - spawning < 2500, speed: () => W.tablefolkModes?.speed || 1, say: (g, t) => { try { api.say(g, t, true); } catch {} }, narrate: t => narrate(t), toast: (t, k) => toast(t, k),
    beat: g => { try { api.combat.hurt(g, 999, null, 'has had enough'); } catch {} } });
  async function braveTurn(g, s, raid) { const p = posOf(g), foe = raid.slice().sort((a, b) => dist(posOf(a), p) - dist(posOf(b), p))[0]; K().setDoing(g, s, `seeing to ${title(foe)} with a pick`); return { ms: await closeAndStrike(g, foe, (x, z) => J().walkTo(g, x, z)) }; }
  async function closeAndStrike(g, foe, walk) {
    const p = posOf(foe); if (visits.active() && dist(posOf(g), p) < 2.4) { if (g._threat || visits.blocks(foe)) { if (!g._threat && Math.random() < .25) badge(g, 'no use!'); return 900; } }   // (their nonsense, keeper-visits.js: no blow lands, either way, until it ends)
    if (dist(posOf(g), p) > 1.45) {
      if (!g.turnMove) { const near = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].map(([dx, dz]) => ({ x: Math.round(p.x) + dx, z: Math.round(p.z) + dz })).filter(q => !isRock(q.x, q.z) && W.cellPassable?.(q.x, q.z) && !W.occupantAt?.(q.x, q.z, g)).sort((a, b) => dist(a, posOf(g)) - dist(b, posOf(g)));
        // (the nearest square beside it may have no way in: the next one, or it stood there for the rest of the fight)
        for (const c of near) if (await walk(c.x, c.z)) return 900;
        if (!near.length) await walk(Math.round(p.x), Math.round(p.z)); }
      return 900;
    }
    try { W.setCharacterFacing?.(g, new (BAB().Vector3)(Math.sign(p.x - posOf(g).x), 0, Math.sign(p.z - posOf(g).z))); } catch {}
    // (combat.js measures reach between the drawn bodies, which lag the squares while they walk: no swing at the air)
    const seen = Math.hypot(g.root.position.x - foe.root.position.x, g.root.position.z - foe.root.position.z);
    if (seen > (W.tablefolkCombat?.REACH ?? 1.6)) return 400;
    if (g._threat && spare(g, foe)) { if (Math.random() < .3) badge(g, pick(['takes aim', 'spits on their hands', 'asks for a moment'])); return 900; }
    if (performance.now() - (lastBlow.get(g.id) || 0) > (g._threat ? RAID.heroBlowMs : RAID.blowMs) / (W.tablefolkModes?.speed || 1)) { lastBlow.set(g.id, performance.now()); try { api.combat.attack(g, foe.id); } catch (e) { console.warn('[keeper] attack', e); } }
    return 1300;
  }
  async function heroTurn(c, ctx) {
    // one turn at a time per hero, at most every 0.9 s (the keeper's own timer and live.js may both ask)
    if (c._heroBusy || performance.now() - (c._heroAt || 0) < 900 / (W.tablefolkModes?.speed || 1)) return true;
    c._heroBusy = true; c._heroAt = performance.now();
    try { return await heroTurn0(c, ctx); } finally { c._heroBusy = false; }
  }
  // no rock on the straight line between two fighters
  function openLine(a, b) {
    const n = Math.ceil(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) * 2);
    for (let i = 1; i < n; i++) if (isRock(Math.round(a.x + (b.x - a.x) * i / n), Math.round(a.z + (b.z - a.z) * i / n))) return false;
    return true;
  }
  async function heroTurn0(c, ctx) {
    if (!c._keeperArmed) { c._keeperArmed = true; const w = /knight|guard/.test(c.charModel) ? 'sword' : /mage|wizard/.test(c.charModel) ? 'staff' : 'dagger'; if (w) try { api.give(c, w, 1); api.combat.wield(c, w); } catch {} }
    if (rival.halted()) return true;   // (at their lunch)
    // creatures near: fight them; kobolds only when there is no creature near (or one is in reach: they flee)
    const by = (a, b) => dist(posOf(a), posOf(c)) - dist(posOf(b), posOf(c)), mine = o => !o.defeated && !o._threat && !held.includes(o);
    // (only what it can see: a hero and a creature on two sides of the rock went round it after each other for minutes)
    const crs = creatures().filter(o => mine(o) && dist(posOf(o), posOf(c)) < 6.5 && (dist(posOf(o), posOf(c)) < 1.5 || openLine(posOf(o), posOf(c))));   // (one striking round a corner is struck back)
    const prey = crs.length ? crs.concat(kobolds().filter(o => mine(o) && dist(posOf(o), posOf(c)) < 1.5)).sort(by) : kobolds().filter(o => mine(o) && dist(posOf(o), posOf(c)) < 4 && openLine(posOf(o), posOf(c))).sort(by);
    // (no waiting here: live.js runs one turn at a time, and a hero's 0.9 s held up every creature's turn)
    if (prey.length) { await closeAndStrike(c, prey[0], (x, z) => ctx.walkTo(x, z)); return true; }
    // else for what their leader sent them for (keeper-rival.js), or the heart
    const go = rival.goal(c); if (go) { if (dist(posOf(c), go) > 1.7) { if (!c.turnMove) ctx.walkTo(go.x, go.z); return true; } if (performance.now() - (lastBlow.get(c.id) || 0) < 2600 / (W.tablefolkModes?.speed || 1)) return true; lastBlow.set(c.id, performance.now()); clip(c, 'attack'); go.act(); return true; }
    const h = heart();
    if (dist(posOf(c), h) > 2.3) {   // (they stop two squares from its middle: at 1.9 they stood there and never struck)
      if (!c.turnMove) ctx.walkTo(h.x + (Math.random() - .5), h.z + 1.5); return true; }
    if (performance.now() - (lastBlow.get(c.id) || 0) < 2600 / (W.tablefolkModes?.speed || 1)) return true;
    lastBlow.set(c.id, performance.now());
    clip(c, 'attack'); api.sound('hit', c);
    const hp = R.heart(-2); api.resource('heart', -2);
    badge(c, 'hits the furnace!'); furnace?.hurt(); api.sound('keeper_clang', heart());
    if (hp <= 0 && !api.flag('keeper_fallen')) { api.flag('keeper_fallen', true); narrate('The furnace cracks and goes out. The visitors have won this one.'); W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'fallen' } })); }
    else if (hp % 20 === 0 || hp < 20) toast(`The furnace is under attack! (${hp} left)`, 'warn');
    return true;
  }
  // a death deserves a moment: when the fight is over the camera goes to where they fell, and somebody who worked with them says
  // something (the notice just closed, 2026-12-20)
  const mourned = [];
  const WAKE = [(n, k) => `${n} owed me two gold. I am not going to ask for it.`, (n, k) => `That was ${n}'s spot by the canteen. Nobody sits there today.`, (n, k) => `${n} was the worst singer in this dungeon. It is very quiet now.`, (n, k) => `I had a whole argument ready for ${n}. Best one I ever thought of.`];
  async function wake() {
    if (!mourned.length || heroes().length || comingRaid) return; const d = mourned.splice(0), last = d[d.length - 1], names = d.map(x => x.name), all = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0];
    glide(last.x, last.z, 1400); narrate(`It is quiet. ${all} ${d.length > 1 ? 'are' : 'is'} gone.${d.length > 1 ? '' : ` ${last.kind.replace(/^./, c => c.toUpperCase())}, ${last.days} ${last.days > 1 ? 'days' : 'day'} on the staff.`}`);
    const who = creatures().filter(c => !c.defeated && !captive(c)).sort((a, b) => dist(posOf(a), last) - dist(posOf(b), last))[0]; if (!who) return;
    let text = ''; if (brainUsable()) try {
      const out = await Promise.race([W.tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: `You are ${title(who)}, ${PERSON[R.get(who.id)?.kind] || 'a creature'} You work for an apprentice villain in a comic dark fantasy for all ages.` }, { role: 'user', content: `${all} fell in the fight just now and will not come back. You worked beside them. Say one or two short sentences about ${last.name} to the apprentice: something small and particular that you liked them for, a little funny and truly sad, never mocking. Only the words you speak, at most 28 words.` }], max_tokens: 70, temperature: .9, agentId: who.id, thinking: false, priority: 1 }), new Promise(r => setTimeout(() => r(null), 9000))]);
      text = spoken(unstage(String(out?.choices?.[0]?.message?.content || '').replace(/\([^)]*\)/g, ' ')), who.id, 200);
    } catch {}
    if (!byId(who.id) || who.defeated || !on) return; text ||= pick(WAKE)(last.name, last.kind); try { api.say(who, text, true); } catch {} talk.add({ who: who.id, text });
  }
  const lost = [];   // those who fell just now: a line at the top for half a minute
  const prisoners = new Map();   // hero id -> { since, x, z }
  const captive = g => !!g && !going.has(g.id) && (prisoners.has(g.id) || chamber.has(g.id));
  // a captured hero comes round in the cell: struck down, it could not be clicked, and app.js say() keeps the fallen
  // silent, so a whole questioning had no voice in it (2026-12-19)
  function wakeCaptive(g) {
    try { W.tablefolkThreats?.groups?.forEach(gr => { gr.ids = gr.ids.filter(x => x !== g.id); }); } catch {}
    delete g._threat; g.defeated = false; g.rigMode = null; g.root.rotation.z = 0;
    api.setBrainConfig(g.id, { defeated: false, hostile: false, hostileTo: null, hp: 3, job: 'keeper_captive', personality: `A hero, struck down and locked up in an apprentice villain's dungeon.` });
    for (const o of creatures().concat(kobolds())) { const h = api.getBrainConfig(o.id)?.hostileTo; if (h?.[g.id]) { const n = { ...h }; delete n[g.id]; api.setBrainConfig(o.id, { hostileTo: Object.keys(n).length ? n : null }); } }
    try { W.playRig?.(g, 'idle', true); } catch {}
  }
  function onDefeated(e) {
    const id = e.detail?.id, g = byId(id); if (!g || !on) return;
    if (g._threat) {
      { const by = String(e.detail.by?.id || e.detail.by || '').toLowerCase().replace(/ /g, '_'); if (R.get(by)) R.deed(by, 'struck', { whom: called(g.id) }); }
      tally.heroesDown++; if (rival.fell(g, e.detail.by)) return; if (g._threat.spec?.lord) { tally[g._threat.spec.title ? 'bossDown' : 'lordDown'] = true; g._keeperBoss = !!g._threat.spec.title; }
      const pr = roomsOf('prison')[0];
      if (pr && prisoners.size < R.cells('prison')) {
        const c = pr.cells.find(q => !W.occupantAt?.(q.x, q.z, g)) || pr.cells[0];
        setTimeout(() => { try { teleport(g, c.x, c.z); wakeCaptive(g); prisoners.set(g.id, { since: gm(), x: c.x, z: c.z }); badge(g, 'imprisoned'); schemes.saw('captured', { id: g.id }); narrate(g._keeperBoss ? `${called(g.id)} sits down in the lost property office, and says that they will wait there for the ball.` : `${called(g.id)} is handed in at the lost property office.`); } catch {} }, 1500);
      } else { deposit(15); narrate(`${called(g)} falls; the kobolds take 15 gold from the body.`); piles(); }
      for (const o of creatures()) if (dist(posOf(o), posOf(g)) < 6) R.adjust(o.id, R.rules.victory / 2, 'struck down a hero');
      return;
    }
    if (isImp(g)) {
      const left = kobolds().filter(o => o !== g && !o.defeated).length;
      narrate(`${called(id)} the kobold has fallen. ${left ? `${left} left; ` : ''}another will crawl out of the furnace when the dungeon is quiet.`); fallenNames.add(id); impsOwed++; impAt = gm() + 45;
      return;
    }
    if (R.get(id)) {
      for (const o of creatures()) if (o.id !== id) R.adjust(o.id, R.rules.comradeDied, `${id} was killed`);
      const c0 = R.get(id); note('fell', { id }); narrate(`${called(id)} has fallen.`); R.remove(id); promises.drop(g); lost.push({ id, at: performance.now(), x: posOf(g).x, z: posOf(g).z }); mourned.push({ id, name: called(id), kind: KINDS[c0?.kind]?.label || 'creature', days: c0 ? Math.max(1, Math.round((gm() - (c0.arrived || gm())) / 1440) + 1) : 1, x: posOf(g).x, z: posOf(g).z }); api.sound('keeper_bell');
    }
  }
  // the heart makes up for lost kobolds (a dungeon without diggers is stuck): one at a time, never in a raid
  const KOBOLD_NAMES = ['snag', 'tibb', 'mook', 'fidget', 'grot', 'scrap', 'wick', 'dross', 'mudge', 'tack', 'soot', 'pebble'], fallenNames = new Set();
  let impsOwed = 0, impAt = 0, impBusy = false;
  // the fallen are carried off after some seconds: a body fills its square, and a tunnel is one square
  // wide. Heroes' bodies wait for the end of the raid (its report counts them)
  function clearFallen() {
    const raid = heroes().length > 0, t = performance.now();
    for (const g of api.state.characters.slice()) {
      if (!g.defeated || captive(g) || g._threat && raid) { delete g._fellAt; continue; }
      if (t - (g._fellAt ||= t) < 4000) continue;
      burst(posOf(g).x, posOf(g).z, [.6, .6, .7], 90, 800); try { despawn(g); } catch {}
    }
  }
  // somebody with furniture on every side (asleep in a bed when the game was saved, or standing where one was put): a kobold stood
  // among three beds for ten minutes, 2026-12-19. They are helped out to the nearest square that leads to the furnace
  function freeTheStuck() {
    for (const g of [...kobolds(), ...creatures()]) {
      const p = posOf(g), x = Math.round(p.x), z = Math.round(p.z), shut = (a, b) => isRock(a, b) || !W.cellPassable?.(a, b);
      if (g.defeated || held.includes(g) || captive(g) || g.pose?.mode === 'lie' || !shut(x, z) || ![[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => shut(x + a, z + b))) { g._shutIn = 0; continue; }
      if ((g._shutIn = (g._shutIn || 0) + 1) < 3) continue;
      let best = null, far = 1e9; for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) { const d = Math.hypot(a, b), c = { x: x + a, z: z + b }; if (d < far && !shut(c.x, c.z) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([e, f]) => !shut(c.x + e, c.z + f)) && !W.occupantAt?.(c.x, c.z, null) && reach(heart(), c)) { best = c; far = d; } }
      g._shutIn = 0; if (best) { teleport(g, best.x, best.z); badge(g, 'climbs out'); }
    }
  }
  async function impTick() {
    clearFallen(); freeTheStuck();
    if (!impsOwed || impBusy || gm() < impAt || heroes().length) return;
    impBusy = true;
    try {
      const h = heart(), c = api.freeCell(Math.round(h.x), Math.round(h.z) + 2, 2); if (!c) return;
      const free = KOBOLD_NAMES.find(n => !byId(n) && !fallenNames.has(n)) || KOBOLD_NAMES.find(n => !byId(n)); let n = 1; while (byId('kobold' + n)) n++;
      const g = await api.spawn(free || 'kobold' + n, 'kobold', c.x, c.z, { hostile: false, job: 'keeper_imp', style: 'kobold', personality: 'A kobold: a small scaly digger that serves the apprentice without wages, yapping as it works.' });
      if (!g) return;
      g._keeperImp = true; impsOwed--; impAt = gm() + 45; burst(c.x, c.z, [1, .4, .3], 120, 900); furnace?.feed(); api.sound('keeper_gulp', h);
      narrate(`A new kobold, ${title(g)}, crawls out from under the furnace.`);
    } finally { impBusy = false; }
  }
  // ---- a fight one can follow: health bars over everyone in it while heroes are in the dungeon
  const bars = new Map(); let barsOn = false;
  function fightBars() {
    const raid = heroes(), show = raid.length > 0; document.documentElement.classList.toggle('keeper-raid', show);
    if (!show) { if (barsOn) { for (const b of bars.values()) b.remove(); bars.clear(); barsOn = false; } return; }
    barsOn = true;
    const S = api.scene, cam = S.activeCamera, eng = S.getEngine(), cv = eng.getRenderingCanvas(), w = cv.clientWidth, h = cv.clientHeight, top = cv.getBoundingClientRect(); if (!cam) return;
    const vp = cam.viewport.toGlobal(w, h), tm = S.getTransformMatrix(), id = BAB().Matrix.IdentityReadOnly, seen = new Set();
    for (const g of raid.concat(creatures(), kobolds())) {
      if (g.defeated || !g.root || (!g._threat && Math.min(...raid.map(r => dist(posOf(r), posOf(g)))) > 7)) continue;
      const p = BAB().Vector3.Project(g.root.getAbsolutePosition().add(new (BAB().Vector3)(0, (g.height || 1.6) + .25, 0)), id, tm, vp); if (p.z < 0 || p.z > 1) continue;
      const hp = W.tablefolkCombat?.hpOf?.(g); if (!hp) continue; seen.add(g.id);
      let b = bars.get(g.id); if (!b) { b = document.createElement('div'); b.className = 'kHp' + (g._threat ? ' foe' : ''); b.innerHTML = '<i></i>'; document.body.appendChild(b); bars.set(g.id, b); }
      b.firstChild.style.width = Math.max(hp.hp > 0 ? 5 : 0, Math.min(100, 100 * hp.hp / Math.max(1, hp.max))) + '%'; b.style.transform = `translate(${(top.left + p.x - 22).toFixed(1)}px,${(top.top + p.y).toFixed(1)}px)`; b.title = `${g.id}: ${hp.hp} of ${hp.max}`;
    }
    for (const [k, b] of bars) if (!seen.has(k)) { b.remove(); bars.delete(k); }
  }
  // the camera goes to the heroes as they come in, once for each party, unless the player is holding something
  let lookedAt = null;
  // "sir_pleasance1" -> "Sir Pleasance", "adventurer1" -> "An adventurer"
  // round the map: dark rock as far as the eye goes (sunlit grass and sky showed past the last wall)
  let dark = [];
  function drawDark() {
    const B = BAB(), sc = api.state.scene; for (const m of dark) try { m.dispose(); } catch {} dark = []; if (!sc) return;
    const WO = W.tablefolk?.WORLD || {}, hx = (WO.cols || 31) / 2, hz = (WO.rows || 23) / 2, F = 400, y = wallH - .01;
    const mat = new B.StandardMaterial('keeper_dark_mat', sc); mat.disableLighting = true; mat.emissiveColor = new B.Color3(.012, .016, .026); mat.fogEnabled = false; mat.backFaceCulling = false;
    for (const [w, d, x, z] of [[F, 2 * F, hx + F / 2, 0], [F, 2 * F, -hx - F / 2, 0], [2 * hx, F, 0, hz + F / 2], [2 * hx, F, 0, -hz - F / 2]]) {
      const m = B.MeshBuilder.CreateGround('keeper_dark', { width: w, height: d }, sc); m.position.set(x, y, z); m.material = mat; m.isPickable = false; m.receiveShadows = false; dark.push(m);
    }
  }
  // the camera goes to the heroes and stays with them until the player moves it (or holds someone) in this raid
  let watching = null;
  function watchRaid() {
    const c = heroes()[0], gr = c?._threat?.group, cam = api.state.camera; if (!c || !cam) { watching = null; return; }
    if (lookedAt !== gr) { lookedAt = gr; mentor.brief?.(9000); if (handsOn(2500)) return; api.state.followAvatar = false; watching = { gr, at: null }; }
    if (!watching) return;
    if (held.length || watching.at && Math.hypot(cam.target.x - watching.at.x, cam.target.z - watching.at.z) > .3) { watching = null; return; }
    const p = posOf(c), a = cam.target.clone(); if (Math.hypot(p.x - a.x, p.z - a.z) < 1.2) return;
    const b = new (BAB().Vector3)(p.x, 0, p.z), t0 = performance.now(), w = watching; if (w.glide) return;
    w.glide = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / 1100), e = k * k * (3 - 2 * k);
      if (watching !== w || w.at && Math.hypot(cam.target.x - w.at.x, cam.target.z - w.at.z) > .3) { clearInterval(w.glide); w.glide = null; if (watching === w) watching = null; return; }
      const q = BAB().Vector3.Lerp(a, b, e); cam.setTarget(q, false, false, true); w.at = { x: q.x, z: q.z }; if (k >= 1) { clearInterval(w.glide); w.glide = null; }
    }, 16);
  }
  // loose decorations stand still: the crystals flung off the heart lay across its only way out, and a whole raid was
  // fought with the creatures walled in (2026-12-19)
  function settle() { const M = BAB().PhysicsMotionType; for (const p of api.state.props || []) try { const b = p.physicsBody; if (b && b.getMotionType() === M.DYNAMIC) b.setMotionType(M.STATIC); } catch {}
    // (the crystals under the furnace keep anyone from standing in it: back under it, wherever a reload flung them)
    const h = heart(); for (const p of api.state.props || []) if (/crystals/.test(p.name)) { const q = p.getAbsolutePosition(); const d = Math.hypot(q.x - h.x, q.z - h.z); if (d > .3 && d < 3.6) { p.physicsBody && (p.physicsBody.disablePreStep = false); p.position.x += h.x - q.x; p.position.z += h.z - q.z; } }
  }
  function prisonTick() {
    for (const [id, p] of [...prisoners]) {
      const g = byId(id); if (!g) { prisoners.delete(id); continue; }
      if (mentor.lesson?.()?.holdPrisoners) { p.since = gm(); continue; }   // the lesson about prisoners needs a living one (both rose as skeletons before it could be done, QA 2026-12-19)
      if (gm() - p.since >= R.rules.prisonMinutes) {
        try { W.tablefolkThreats?.groups?.forEach(gr => { gr.ids = gr.ids.filter(x => x !== id); }); } catch {}
        if (enrol.due(id)) break;   // (one at a time: they join the school, keeper-enrol.js)
      }
    }
  }
  // ---------------------------------------------------------------- the torture chamber (keeper-torture.js; PG-13: feathers, spinning, the lute)
  // A captive dropped in with the hand is put to the question: a device each game quarter hour, and the keeper's words
  // (typed to them) as tactics. Broken, a hero tells a secret code chose (and code applies); worn to nothing, one with
  // weak faith changes sides; one who runs out of stamina on the rack gives up the ghost. Your own creatures can be put
  // in too: they sulk, and the rest work faster for an hour out of fear.
  const chamber = new Map();   // id -> { s: subject, x, z, device, stamina, said, secret }
  const secretsUsed = new Set();
  // ---------------------------------------------------------------- Enrolment (keeper-enrol.js)
  const enrol = createEnrol({ api, R, KINDS, byId, called, title, prisoners, chamber, heroes, creatures, gm, pick, narrate, badge, slow, glide, posOf, dist, join, letGo, slip: slipOut, deposit, note, brainUsable, mentor: { say: (...a) => mentor.say(...a) },
    secret: () => { const s = pickSecret(); if (!s) return ''; secretsUsed.add(s.id); try { s.apply(); } catch (e) { console.warn('[keeper] secret', e); } return s.fact; }, remember: (id, t) => schemes.remember(id, t), say: (g, t, p) => say(g, t, p || undefined), who: g => who(g),
    strong: () => brainUsable() && W.tablefolkAgency?.acting?.() === 'strong', save: () => saveSoon(), paused: () => !!W.tablefolkModes?.paused, busy: () => envelopes.isOpen() || !!comingRaid || !!mentor.lesson?.()?.holdPrisoners, daze: (g, ms) => lastBlow.set(g.id, performance.now() + ms / (W.tablefolkModes?.speed || 1)) });
  function dirWord(dx, dz) { return Math.abs(dx) > Math.abs(dz) ? (dx < 0 ? 'east' : 'west') : (dz < 0 ? 'north' : 'south'); }
  function goldSeam() {
    const h = heart(), cand = [...rock].map(k => k.split(',').map(Number)).filter(([x, z]) => !edge.has(key(x, z)) && !veins.has(key(x, z)) && Math.hypot(x - h.x, z - h.z) > 3 && Math.hypot(x - h.x, z - h.z) < 8);
    if (!cand.length) return null;
    const [x, z] = cand[Math.floor(Math.random() * cand.length)], cells = [[x, z], ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [x + a, z + b])].filter(([a, b]) => rock.has(key(a, b)) && !edge.has(key(a, b))).slice(0, 4);
    return { cells, where: `${dirWord(x - h.x, z - h.z)} of your furnace` };
  }
  function pickSecret() {
    const lord = W.tablefolkScenario?.active?.scn?.keeper?.lord || { name: 'the Inspector' }, seam = goldSeam();
    const pool = [
      { id: 'lord', fact: `${lord.name} wears his armour back to front to look slimmer, and if you strike at the buckles it falls right off`, apply() { api.flag('keeper_lordWeak', true); } },
      seam && { id: 'gold', fact: `the pupils who dug the first tunnel walled up a seam of gold ${seam.where}, and never came back for it`, apply() { for (const [x, z] of seam.cells) veins.add(key(x, z)); drawRock(); }, show: seam.cells[0] },
      { id: 'faith', fact: 'St Merrimoor\'s pays its heroes in house points, late, and half of them would rather work for you', apply() { for (const e of chamber.values()) if (e.s.hero) e.s.faith = Math.max(0, e.s.faith - 30); api.flag('keeper_heroFaith', true); } },
    ].filter(x => x && !secretsUsed.has(x.id));
    return pool[0] || { id: 'none', fact: 'there is nothing more to tell, honestly, they only gave me a pointy stick and a map', apply() {} };
  }
  // the devices, drawn beside the captive (simple shapes, animated): a rack with feather rollers, a feather wheel, the
  // Bard's stool and lute
  function deviceMesh(device, x, z) {
    const S = api.scene, MB = BAB().MeshBuilder, V = BAB().Vector3, C3 = BAB().Color3, top = api.state.terrainTopY ?? 0;
    const root = new (BAB().TransformNode)('keeper_device', S); root.position = new V(x + .42, top, z); root.scaling.setAll(1.35);   // (the Feather Wheel was looked for and not found, 2026-12-20)
    const wood = new (BAB().StandardMaterial)('keeper_dev_wood', S); wood.diffuseColor = new C3(.45, .27, .13); wood.emissiveColor = new C3(.12, .07, .03); wood.specularColor = new C3(.05, .04, .03);
    const iron = new (BAB().StandardMaterial)('keeper_dev_iron', S); iron.diffuseColor = new C3(.2, .2, .22); iron.specularColor = new C3(.5, .5, .55);
    const fea = new (BAB().StandardMaterial)('keeper_dev_feather', S); fea.diffuseColor = new C3(.97, .95, .9); fea.emissiveColor = new C3(.25, .24, .22); fea.backFaceCulling = false;
    const box = (n, w, h, d, px, py, pz, m = wood) => { const b = MB.CreateBox(n, { width: w, height: h, depth: d }, S); b.position = new V(px, py, pz); b.material = m; b.parent = root; return b; };
    const feather = (parent, px, py, pz, ry = 0) => { const f = MB.CreatePlane('keeper_feather', { width: .07, height: .32 }, S); f.material = fea; f.parent = parent; f.position = new V(px, py, pz); f.rotation.z = ry; return f; };
    const spin = [];
    if (device === 'rack') {
      for (const sx of [-.22, .22]) for (const sz of [-.42, .42]) box('leg', .06, .45, .06, sx, .22, sz);
      box('bed', .5, .06, .95, 0, .46, 0);
      for (const sz of [-.42, .42]) { const r = MB.CreateCylinder('roller', { diameter: .1, height: .55 }, S); r.rotation.z = Math.PI / 2; r.position = new V(0, .52, sz); r.material = iron; r.parent = root;
        const hub = new (BAB().TransformNode)('fhub', S); hub.parent = root; hub.position = new V(0, .52, sz); for (let k = 0; k < 4; k++) { const f = feather(hub, 0, 0, 0); f.rotation.x = k * Math.PI / 2; f.position.y = .12 * Math.cos(k * Math.PI / 2); f.position.z = .12 * Math.sin(k * Math.PI / 2); } spin.push([hub, 'x', 4]); }
    } else if (device === 'wheel') {
      box('post', .07, 1.1, .07, 0, .55, -.2); box('post', .07, 1.1, .07, 0, .55, .2);
      const hub = new (BAB().TransformNode)('whub', S); hub.parent = root; hub.position = new V(0, 1.0, 0);
      const rim = MB.CreateTorus('wrim', { diameter: .85, thickness: .05, tessellation: 24 }, S); rim.rotation.z = Math.PI / 2; rim.material = wood; rim.parent = hub;
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; const sp = MB.CreateBox('spoke', { width: .03, height: .82, depth: .03 }, S); sp.rotation.x = a; sp.material = wood; sp.parent = hub; const f = feather(hub, 0, .44 * Math.cos(a), .44 * Math.sin(a)); f.rotation.x = a; }
      spin.push([hub, 'x', 1.6]);
    } else {
      box('seat', .34, .05, .34, 0, .42, 0); for (const sx of [-.13, .13]) for (const sz of [-.13, .13]) box('leg', .04, .42, .04, sx, .21, sz);
      const body = MB.CreateSphere('lute', { diameter: .3, segments: 12 }, S); body.scaling = new V(1, .45, 1.25); body.position = new V(0, .62, 0); body.rotation.x = -.6; body.material = wood; body.parent = root;
      box('neck', .05, .04, .42, 0, .78, -.28).rotation.x = -.6;
      const note = MB.CreatePlane('note', { width: .16, height: .2 }, S); const nm = new (BAB().StandardMaterial)('keeper_note', S); const nt = new (BAB().DynamicTexture)('keeper_note_t', { width: 64, height: 64 }, S, true); const c = nt.getContext(); c.fillStyle = '#ffe9a0'; c.font = 'bold 52px serif'; c.fillText('♪', 14, 52); nt.hasAlpha = true; nt.update(); nm.diffuseTexture = nt; nm.emissiveColor = new C3(1, .9, .6); nm.useAlphaFromDiffuseTexture = true; nm.disableLighting = true; note.material = nm; note.billboardMode = 7; note.parent = root; note.position = new V(0, 1.1, 0);
      spin.push([note, 'bob', 1]);
    }
    const obs = S.onBeforeRenderObservable.add(() => { const t = performance.now() / 1000; for (const [m, ax, sp] of spin) { if (ax === 'bob') { m.position.y = 1.0 + .25 * ((t * sp) % 1); m.visibility = 1 - ((t * sp) % 1); } else m.rotation[ax] = t * sp; } });
    return { root, dispose() { S.onBeforeRenderObservable.remove(obs); root.getChildMeshes().forEach(m => m.dispose()); root.dispose(); for (const m of [wood, iron, fea]) m.dispose(); } };
  }
  const HERO_KIND = g => /knight|pleasance/i.test(g.id + ' ' + (g.charModel || '')) ? 'knight' : /mage|wizard|witch/i.test(g.id + ' ' + (g.charModel || '')) ? 'mage' : 'adventurer';
  function subjectOf(g, hero = true) { const s = makeSubject({ kind: hero ? HERO_KIND(g) : R.get(g.id)?.kind, id: g.id, hero }); if (hero && api.flag('keeper_heroFaith')) s.faith = Math.max(0, s.faith - 30); return s; }
  // a prisoner being spoken to: in detention, or still on the shelf of the lost property office (words alone wear them
  // down too, slowly: nobody is ever mute, and no gold is needed to go on)
  function questioned(g) { const e = chamber.get(g.id); if (e) return e; const p = prisoners.get(g.id); if (!p) return null; p.s ||= subjectOf(g); p.device = 'shelf'; p.stamina = 10; return p; }
  function toChamber(g, c) {
    const room = roomOf(c.x, c.z), slot = room ? room.cells.findIndex(q => q.x === c.x && q.z === c.z) : 0;
    const device = ['rack', 'wheel', 'bard'][Math.max(0, slot) % 3], hero = !!g._keeperCaptive;
    const s = hero && g._keeperSubject || subjectOf(g, hero); g._keeperSubject = null;   // (what the talk at the shelf did to them comes along)
    let mesh = null; try { mesh = deviceMesh(device, c.x, c.z); fx.add(mesh); } catch (err) { console.warn('[keeper] device', err); }
    chamber.set(g.id, { s, talk: g._keeperTalk || [], x: c.x, z: c.z, device, stamina: 10, said: 0, secret: null, mesh });
    g._keeperCaptive = false;
    badge(g, DEVICES[device].label);
    narrate(`${called(g)} is put on ${DEVICES[device].label}.`);
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'torture', id: g.id, text: `the apprentice put ${g.id} ${hero ? 'the captured hero' : 'one of their own creatures'} in detention, on ${DEVICES[device].label}` } }));
    if (!hero) { R.adjust(g.id, -10, 'put in detention'); grumble(g); }
  }
  const LINES_T = {
    defiant: ['Do your worst, fiend! Merrimoor never bends!', 'Ha! My grandmother tickles harder than that.', 'I have sat through three of my uncle\'s weddings. This is nothing.'],
    stubborn: ['Is that meant to impress me? I spit on your cave.', 'Try that again and I\'ll hold out for a week, out of spite.'],
    shaken: ['S-stop... let me think. Just make the kobold stop singing.', 'All right, that one stung. Metaphorically. Mostly.'],
    wavering: ['I... I don\'t know how much more of this I can take.', 'If I did know something, and I do not, it would be very hard to keep it in.', 'You are wearing me down. I would like that written somewhere as a complaint.'],
    tempted: ['You\'re... being nice to me? Is this a trick? Is the soup a trick?'],
    suspicious: ['Kindness, from an apprentice villain? I\'ll check that water for frogs.'],
    broken: ['Fine! FINE! I\'ll talk!'],
    converted: ['...You know what? Your canteen has better soup than Merrimoor. I\'m yours, boss.'],
    own: ['What did I do?! I paid for that chicken!', 'This is a violation of my contract!', 'I\'ll work harder, I swear, just stop the wheel!'],
  };
  const LINES_LUTE = ['I don\'t know how much more of the lute I can take.', 'Please. Not the second verse. Anything but the second verse.'];
  const LINES_KIND = ['Cake? Nobody told me there would be cake. I am not talking. I am chewing.', 'That is... very decent of you. I am still not telling. I will have the one with the cherry.', 'Is there tea with it? I ask as a prisoner of principle.'];
  // (nobody on a shelf has heard a lute)
  const LINES_SHELF = {
    stubborn: ['You call that a question? We have a fourth-former who asks better ones, and she is a goat.', 'I have been glared at by a headmistress. You will have to try harder than words.'],
    shaken: ['That was... rather good, actually. I need a moment. Could you turn the umbrella round? It is looking at me.', 'Nobody at school talks to me like that. Nobody at school talks to me.'],
    wavering: ['If I did know something, and I am not saying that I do... who else would hear of it?', 'It is very damp on this shelf, and you are being very reasonable. It is hardly fair.'],
  };
  const REFUSAL = /\b(i can'?t (help|assist|do|continue|write|role)|i cannot (help|assist|continue|do)|i won'?t (help|continue)|as an ai|language model|i'?m (sorry|not able),? but|not comfortable)\b/i;
  const AGAIN = ['You have asked me that. I have answered it. One of us is not taking notes.', 'Again? I gave you my answer, and it was a good one.', 'I am not a parrot. Ask me something new.'];
  let shelfSaid = false; const captiveSaid = [];   // what prisoners have said, for the next one (three told the same joke of a strangled badger, 2026-12-20)
  async function captiveLine(g, e, r, words) {
    const s = e.s, mood = s.hero ? r.mood : 'own', shelf = e.device === 'shelf', desk = roomsOf('torture').length > 0;
    const need = desk ? 'the detention room is over there, you know: that crane of yours could drop me in it' : 'you have not even got a detention room to question me in';
    const first = shelf && !e.told && !shelfSaid && !r.broke; if (shelf) e.told = true; if (first) shelfSaid = true;   // (once in a game: the Headmistress complained of the missing detention room in Prudence's words)
    // (what fits what was done: the lute's lines for the lute, and somebody who is offered cake speaks of the cake)
    const kind = s.hero && r.broke !== true && /\b(?:cakes?|tea|soup|biscuits?|food|sandwich\w*|dinner|blanket|chocolate|pie|buns?|toast|drink|water)\b/i.test(words || '') && !/\bno (?:cake|tea|soup|food|dinner)\b/i.test(words), own = kind ? LINES_KIND : shelf && LINES_SHELF[mood] || [...(LINES_T[mood] || LINES_T.defiant), ...(mood === 'wavering' && e.device === 'bard' && !words ? LINES_LUTE : [])];
    let fallback = first ? pick([`From a shelf? Between an umbrella and one glove? I am ${title(g)} of St Merrimoor's, and ${need}. Standards, villain!`, `Ha! You will get nothing out of ${title(g)} on a shelf. And ${need}!`]) : pick(own);
    if (r.broke && e.secret) fallback = `All right! All right! ${e.secret.fact.replace(/^\w/, c => c.toUpperCase())}. Now please, no more ${shelf ? 'of that voice' : e.device === 'bard' ? 'lute' : e.device === 'wheel' ? 'spinning' : 'feathers'}.`;
    const fresh = () => pick([...(own), ...AGAIN].filter(l => !repeats(l, e.lines))) || pick(AGAIN); if (!first && !r.broke && !r.converted && repeats(fallback, e.lines)) fallback = fresh();
    if (!brainUsable()) return { text: fallback, by: 'code' };
    const who = s.hero ? `${title(g)}, a ${s.kind === 'adventurer' ? 'young adventurer' : s.kind} from St Merrimoor's School for Heroes, captured by an apprentice villain` : `${g.id}, a ${KINDS[R.get(g.id)?.kind]?.label || 'creature'} who works for an apprentice villain and has been put in detention as a punishment`;
    const hers = s.hero && rival.hers(g.id) ? ` ${rival.mindNow()} You are their prisoner now, caught at last, notebook and all. You are still the same person who wrote to them: dry, exact, curious how they did it, and not easily impressed. Speak of what is between you two (the visits, the letters, what you wrote down) and not of music or tickling.` : '', others = captiveSaid.filter(x => x.id !== g.id).slice(-5).map(x => `"${x.text}"`).join(' ');
    const sys = `You are ${who}. ${shelf ? `You are sitting on a damp shelf of the Academy of Malice's lost property office, between an umbrella and one glove, labelled and waiting to be collected. ${desk ? 'The villain has a detention room with a Tickle Desk, and has not put you in it yet.' : 'The villain has no detention room to question prisoners in, which you find unprofessional.'}` : `You are in the detention room of the Academy of Malice, on ${DEVICES[e.device].label}: you ${DEVICES[e.device].line.replace(/^is |^must /, '')}.`} This is a comic dark fantasy rated PG-13, a boarding school for villains: the devices are absurd (tickling, spinning, bad lute music), nobody bleeds, nothing is graphic or cruel. Stay in character and keep it funny.` +
      (s.hero ? ` What you dread most: ${s.fear}. Your mood now: ${r.mood}.` + (r.converted ? ' You have just given in completely: swear, grudgingly, to work for the apprentice from now on.' : r.broke ? ` You have just broken. You MUST tell the apprentice this, plainly, in your own words: ${e.secret.fact}.` : s.broke ? ' You already told the apprentice your secret; you have nothing more to tell.' : ' You have NOT broken: do not reveal anything about Merrimoor, its Inspector, its plans or any secret. Refuse, boast, bargain, beg or whimper instead.') : ' You are frightened and outraged; you promise to work harder.') + hers + (others ? ` Other prisoners have already said: ${others} Make none of those jokes again, nor any like them: find something of your own.` : '') +
      ((w => w ? ` The apprentice has given you their word: if you talk, you walk out by the front gate${w.gold ? ` with ${w.gold} gold` : ''}. You want that, and never deny that it was offered.` : '')(wordGiven.get(g.id))) + (e.talk?.length ? ` So far: ${e.talk.slice(-4).map(x => `the apprentice said "${x.q}", you said "${x.a}"`).join('; ')}. Stay consistent with it.` : '') + schemes.captiveNote(g) + ' Answer in one or two short sentences, spoken aloud. No stage directions, no asterisks, no narration.';
    const user = words ? `The apprentice says to you: "${words}"\nAnswer what was said${first ? `, and mention that ${need}` : ''}.` : `${DEVICES[e.device].label} turns again. Say something.`;
    try {
      const call = W.tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], max_tokens: 90, temperature: .9, agentId: g.id, thinking: false, priority: words ? 2 : 1 });
      const out = await Promise.race([call, new Promise(res => setTimeout(() => res(null), 15000))]);
      const read = out => unstage(out?.choices?.[0]?.message?.content).replace(/\([^)]*\)/g, '').replace(/^\s*[\w ]{1,30}:\s*/, '').replace(/^["“]|["”]$/g, '').replace(/\s+/g, ' ').trim(); let t = read(out);
      // (asked the same again, the small brain gave the same answer word for word, 2026-12-19: once more, then a line of the code's)
      const again = t => repeats(t, e.lines) || (e.lines || []).some(l => l.slice(0, 36) === t.slice(0, 36)); if (t && !r.broke && !r.converted && again(t)) {
        const more = await Promise.race([W.tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: sys }, { role: 'user', content: user }, { role: 'assistant', content: t }, { role: 'user', content: 'You have said exactly that already. Answer again in quite other words, and say that you have been asked this before.' }], max_tokens: 90, temperature: 1, agentId: g.id, thinking: false, priority: words ? 2 : 1 }), new Promise(res => setTimeout(() => res(null), 8000))]);
        t = read(more); if (!t || again(t)) return { text: fresh(), by: 'code', why: 'repeated' };
      }
      if (!t) return { text: fallback, by: 'code', why: 'empty' };
      if (REFUSAL.test(t)) { tally.refusals++; return { text: fallback, by: 'code', why: 'refused' }; }
      if (TOO_DARK.test(t)) { tally.tooDark++; return { text: fallback, by: 'code', why: 'too dark' }; }
      // (the first answer from the shelf says what is needed to get further: the player was left with no idea, 2026-12-19)
      if (first && !/detention|crane|desk/i.test(t)) t = t.replace(/\s*$/, '') + ` And ${need}.`;
      // (a hero does not say what they have not given away)
      return { text: spoken(t, g.id, 300) || fallback, by: 'model' };
    } catch (err) { return { text: fallback, by: 'code', why: String(err).slice(0, 80) }; }
  }
  // the door is open and a question with it ("50 gold and I let you go home. Who sent you?"): they tell what they know, and then they go
  // (they went without a word of it, and the player never learned whether the bribe had bought anything, 2026-12-20)
  async function tellAndGo(g, words, gold) {
    const e = questioned(g); e.s.broke = true; e.secret = pickSecret(); badge(g, '…');
    if (e.secret) { secretsUsed.add(e.secret.id); try { e.secret.apply(); } catch (err) { console.warn('[keeper] secret', err); } tally.secrets++; note('secret', { id: g.id, talked: true, by: '' });
      const line = await captiveLine(g, e, { broke: true, mood: 'broken' }, words); if (!byId(g.id)) return; try { api.say(g, line.text, true); } catch {}
      toast(`${called(g)} told you: ${e.secret.fact}.`, 'success'); W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'confessed', id: g.id, text: `the captured hero ${g.id} told the apprentice that ${e.secret.fact}` } }));
      await new Promise(r => setTimeout(r, 4500 + line.text.length * 45)); if (!on || !byId(g.id) || !captive(g)) return; }
    letGo(g, gold);
  }
  async function turn(g, words = '') {
    const e = questioned(g); if (!e) return null;
    const r = session(e.s, { device: e.device, words, scale: words ? .75 : 1 });
    if (!e.s.hero) {
      R.adjust(g.id, -6, 'kept in detention');
      for (const o of creatures()) if (o.id !== g.id) { slapped.set(o.id, gm() + 60); }
    } else {
      e.stamina -= DEVICES[e.device].hurt;
      if (r.broke) { e.secret = pickSecret(); secretsUsed.add(e.secret.id); try { e.secret.apply(); } catch (err) { console.warn('[keeper] secret', err); } tally.secrets++; note('secret', { id: g.id, talked: !!words || performance.now() - (talkTo.get(g.id) ?? -1e9) < 45000, by: DEVICES[e.device]?.label || '' }); }
    }
    clip(g, 'hit'); badge(g, r.mood); if (e.device !== 'shelf') api.sound(e.device === 'bard' ? 'keeper_lute' : 'keeper_rack', g);
    if (e.s.hero) enrol.saw(g.id, 'asked', { words, device: e.device === 'shelf' ? '' : DEVICES[e.device].label, broke: r.broke });
    const line = await captiveLine(g, e, r, words); (e.lines ||= []).push(line.text); if (e.lines.length > 8) e.lines.shift();
    captiveSaid.push({ id: g.id, text: line.text.slice(0, 140) }); if (captiveSaid.length > 12) captiveSaid.shift();
    try { api.say(g, line.text, true); } catch {}
    const rec = { what: r.converted ? 'converted' : r.broke ? 'confessed' : 'tortured', id: g.id, tactic: r.tactic, mood: r.mood, resist: e.s.resist, words, line: line.text, by: line.by, why: line.why || '', secret: r.broke ? e.secret?.fact : null };
    if (words) (e.talk ||= []).push({ q: String(words).slice(0, 120), a: line.text.slice(0, 140) });
    if (words) schemes.saw('questioned', { id: g.id, device: e.device, label: DEVICES[e.device].label, words });
    tortureLog.push(rec); if (tortureLog.length > 80) tortureLog.shift();
    if (r.broke) { toast(`Secret: ${e.secret.fact}.`, 'success'); W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'confessed', id: g.id, text: `the captured hero ${g.id} cracked in detention and told the apprentice that ${e.secret.fact}` } })); }
    const word = wordGiven.get(g.id);
    if (r.broke && word) setTimeout(() => { if (captive(g)) api.say(g, `So. You gave me your word: the front gate${word.gold ? ` and ${word.gold} gold` : ''}. Say that I am free to go.`, true); }, 6500);
    if (r.converted && !(word && r.broke)) await changeSides(g, 'renegade');
    else if (e.s.hero && e.stamina <= 0) await changeSides(g, 'ghost');
    return rec;
  }
  const tortureLog = [];
  async function changeSides(g, kind) {
    const e = chamber.get(g.id) || prisoners.get(g.id); chamber.delete(g.id); prisoners.delete(g.id); try { e?.mesh?.dispose(); } catch {}
    const at = { x: e?.x ?? posOf(g).x, z: e?.z ?? posOf(g).z };
    try { W.tablefolkThreats?.groups?.forEach(gr => { gr.ids = gr.ids.filter(x => x !== g.id); }); } catch {}
    despawn(g);
    const hers = kind === 'renegade' && rival.hers(g.id);
    const n = await arrive(kind, at, kind === 'renegade' && !/\d$/.test(g.id) ? g.id : null);
    if (hers && n) rival.joined(n.id);
    if (kind === 'renegade') { tally.converts++; note('converted', { id: g.id }); narrate(`${called(g)} swears to serve you${n && n.id !== g.id ? `, and is now ${title(n)}` : ''}.`); }
    else { tally.ghosts++; narrate(`${called(g)} has had quite enough of the Tickle Desk, and gives up the ghost. ${n ? called(n) : 'A ghost'} drifts out to haunt your halls.`); }
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: kind === 'renegade' ? 'converted' : 'died', id: g.id, text: kind === 'renegade' ? `the hero ${g.id} changed sides in detention` : `the hero ${g.id} gave up on the Tickle Desk and came back as a ghost` } }));
  }
  function chamberTick() { for (const id of [...chamber.keys()]) { const g = byId(id); if (!g) { chamber.delete(id); continue; } turn(g).catch(err => console.warn('[keeper] turn', err)); } }
  // the keeper speaks to a captive (the chat box): in the chamber, words are a tactic (a counted turn at most every 8 s)
  const talks = new Map();   // id -> { busy, next: words said while an answer is on its way }
  function faceCamera(g) { const c = api.state.camera?.position; if (c) W.setCharacterFacing?.(g, Math.abs(c.x - posOf(g).x) > Math.abs(c.z - posOf(g).z) ? new (BAB().Vector3)(Math.sign(c.x - posOf(g).x), 0, 0) : new (BAB().Vector3)(0, 0, Math.sign(c.z - posOf(g).z) || 1)); }
  async function interrogate(g, text) {
    // they look up at once, whatever else is going on; the words follow. What is said meanwhile is answered next
    badge(g, '…'); clip(g, 'talk'); try { faceCamera(g); } catch {}
    const t = talks.get(g.id) || { busy: false, next: '' }; talks.set(g.id, t);
    if (t.busy) { t.next = text; return null; }
    t.busy = true; let rec = null;
    try {
      let words = text;
      while (words && questioned(g) && byId(g.id)) { tally.questions++; t.next = ''; rec = await turn(g, words); words = t.next; }
    } finally { t.busy = false; talks.delete(g.id); }
    return rec;
  }

  function teleport(g, x, z) {
    W.setCharacterLogicalPosition?.(g, new (BAB().Vector3)(x, 0, z));
    const pb = g.collider?.physicsBody; if (!pb?.setPrestepType) return;
    try { pb.setPrestepType(BAB().PhysicsPrestepType.TELEPORT); } catch {}
    api.scene.onAfterRenderObservable.addOnce(() => { try { pb.setPrestepType(BAB().PhysicsPrestepType.ACTION); } catch {} });
  }
  function trapTick() {
    for (let i = traps.length - 1; i >= 0; i--) {
      const t = traps[i], h = heroes().find(c => dist(posOf(c), t) < .7); if (!h) continue;
      const how = rival.trap(h, t); if (how === 'covered') continue;
      try { api.combat.hurt(h, how === 'double' ? 10 : 5, null, 'is caught in a spike trap'); } catch {}
      api.sound('hit', h); badge(h, 'caught in a trap!'); burst(t.x, t.z, [1, .3, .2], 80);
      try { W.tablefolk.disposeWorldObject(t.mesh); api.state.props = api.state.props.filter(x => x !== t.mesh); } catch {}
      traps.splice(i, 1);
      narrate(`${called(h)} steps on a spike trap.`);
    }
  }

  // ---------------------------------------------------------------- the crane and the bucket (keeper-crane.js draws them)
  let crane = null;
  // a bucketful: the one it was meant for, and whoever stands within a square and a half of them
  function soak(g) {
    const p = posOf(g); api.sound('keeper_splash', g);
    for (const o of api.state.characters.filter(o => !o.defeated && !held.includes(o) && !captive(o) && (o === g || dist(posOf(o), p) < 1.6))) {
      const main = o === g, kind = g._threat || frozen.has(o.id); clip(o, 'hit'); frozen.delete(o.id);   // (kind: meant for a hero, or to wake them from the whistle: nobody holds it against you)
      if (o._threat) { const u = main ? rival.soak(o) : ''; if (u === 'dry') return; visits.soaked(); lastBlow.set(o.id, performance.now() + (u === 'long' ? 5500 : 2500)); badge(o, u === 'long' ? 'soaked through!' : 'gasps!'); continue; }   // (its next blow comes later)
      if (jobs.slapped(o)) continue;
      badge(o, main ? 'soaked!' : 'splashed'); jobs.slap(o); slapped.set(o.id, gm() + (main ? 60 : 30));
      if (R.get(o.id) && !kind) { R.adjust(o.id, main ? R.rules.slap : Math.round(R.rules.slap / 2), 'soaked with cold water'); if (main && Math.random() < .5) grumble(o, 'slap'); }
      if (o.pose?.mode === 'lie') K()?.wake?.(o, K().S(o));
    }
  }
  // the Inspector's whistle: at two thirds and at one third of his health he blows it, and every creature near him stands
  // to attention (school habits die hard) until it has passed or a bucket brings them round
  const frozen = new Map(), blown = new Map();
  function whistleTick() {
    for (const [id, until] of frozen) if (until <= performance.now() || !heroes().length) frozen.delete(id);
    const L = heroes().find(h => h._threat?.spec?.lord); if (!L) { blown.clear(); return; }
    const cfg = api.getBrainConfig(L.id) || {}, f = (cfg.hp ?? 1) / (cfg.maxHp || 1), n = blown.get(L.id) || 0;
    if (!(n === 0 && f < .67 || n === 1 && f < .34)) return;
    const near = creatures().filter(g => !held.includes(g) && dist(posOf(g), posOf(L)) < 6); if (!near.length) return;
    blown.set(L.id, n + 1); for (const g of near) { frozen.set(g.id, performance.now() + 8000 / (W.tablefolkModes?.speed || 1)); badge(g, 'stands to attention!'); clip(g, 'idle'); }
    api.sound('keeper_whistle', L); burst(posOf(L).x, posOf(L).z, [1, 1, .8], 160, 900); api.say(L, pick(L._threat.spec.says || ['Stand up STRAIGHT, that monster!', 'Hands out of pockets! Tails IN!', 'I have not finished my inspection!']), true);
    toast(`${L._threat.spec.title ? `${L._threat.spec.title} raises her voice` : 'The Inspector blows his whistle'}, and your staff stand to attention! 🪣 Press the blue buttons at the top.`, 'warn');
  }

  // ---------------------------------------------------------------- powers
  const notHero = g => g && !g._threat;
  const powers = {
    hand: { label: 'Crane', icon: '🪝', order: 20, target: 'character', cooldown: 0, when: () => mentor.unlocked('hand'), description: 'The claw picks up a creature, a kobold or a prisoner (up to 8) and carries them under your pointer: click a square to drop them.',
      run(t) {
        const g = t.who, cap = g && (prisoners.has(g.id) || chamber.has(g.id));
        if (jobs.is(g)) return { fail: `${called(g)} does not work here yet` };
        if (!g || (!cap && (g._threat || g.defeated))) return { fail: 'The crane picks up only your own creatures, kobolds and prisoners' };
        if (cap) { g._keeperSubject = (chamber.get(g.id) || prisoners.get(g.id))?.s || null; g._keeperTalk = (chamber.get(g.id) || prisoners.get(g.id))?.talk || []; prisoners.delete(g.id); try { chamber.get(g.id)?.mesh?.dispose(); } catch {} chamber.delete(g.id); g._keeperCaptive = true; }
        if (held.includes(g)) return { fail: `${called(g)} is already on the crane` };
        if (held.length >= 8) return { fail: 'The crane can carry no more' };
        if (g.pose?.mode === 'lie') K()?.wake?.(g, K().S(g));
        held.push(g); g._keeperHeld = true; tally.lifts++; frozen.delete(g.id); if (crane) { crane.lift(g); setTimeout(dropTool, 400); } else try { g.root.setEnabled(false); } catch {}
        if (R.get(g.id)) R.adjust(g.id, R.rules.lifted, 'picked up');
        burst(t.x, t.z, [1, .95, .7], 80);
        handButton(); return `The crane lifts ${title(g)}.`;
      } },
    slap: { label: 'Cold water', icon: '🪣', order: 20, target: 'character', cooldown: 1, when: () => mentor.unlocked('slap'), description: 'A bucket of cold water: whoever is under it works twice as fast for a game hour and likes you less. It wakes sleepers, brings round anyone the Inspector\'s whistle has frozen, and leaves a hero gasping.',
      run(t) {
        const g = t.who; if (!g || g.defeated) return { fail: 'Soak whom?' };
        if (schemes.missing('bucket')) return { fail: 'The bucket is not on its hook. Somebody has it' };
        if (captive(g)) return { fail: 'No water on prisoners: the mildew, the paperwork. Talk to them in detention' };
        tally.slaps++; note('soaked'); crane?.pour(posOf(g).x, posOf(g).z, () => soak(g)); if (!crane) soak(g);
        return `Cold water for ${title(g)}!`;
      } },
    heal: { label: 'Heal', icon: '✚', order: 30, target: 'character', cost: { gold: 10 }, cooldown: 1, when: () => mentor.unlocked('heal'), description: 'Heal a creature or kobold to full health.',
      run(t) {
        const g = t.who; if (!notHero(g) || g.defeated) return { fail: 'Heal one of your own' };
        try { api.combat.heal(g, 99); } catch {} api.setBrainConfig(g.id, { hp: maxHpOf(g) });
        if (R.get(g.id)) R.adjust(g.id, R.rules.healed, 'healed');
        burst(t.x, t.z, [.5, 1, .6], 120); badge(g, 'healed');
        return `${called(g)} is healed.`;
      } },
    call_to_arms: { label: 'Assembly', icon: '🔔', order: 40, target: 'place', cost: { gold: 5 }, cooldown: 3, when: () => mentor.unlocked('call_to_arms'), description: 'Ring the assembly bell: every creature gathers at a square, and fights what comes (for two game hours, or until called off).',
      run(t) {
        if (!creatures().length) return { fail: 'You have no creatures to call' };
        rally = { x: t.x, z: t.z, until: gm() + 120 }; drawRally(); armsButton();
        for (const g of creatures()) { if (g.pose?.mode === 'lie') K()?.wake?.(g, K().S(g)); badge(g, 'assembly!'); }
        return 'The assembly bell rings: every creature to the flag!';
      } },
    lightning: { label: 'Lightning', icon: '⚡', target: 'character', cost: { gold: 20 }, cooldown: 8, when: () => R.unlocked('lightning') && mentor.unlocked('lightning'), description: 'Researched in the library: lightning on a hero (5 damage).',
      run(t) {
        const g = t.who; if (!g || g.defeated) return { fail: 'Strike whom?' };
        try { W.tablefolkSpells?.strike?.(t.x, t.z); } catch {}
        try { api.combat.hurt(g, 5, null, 'is struck by lightning'); } catch {}
        if (R.get(g.id)) R.adjust(g.id, -15, 'struck by lightning');
        return `Lightning strikes ${title(g)}!`;
      } },
  };
  let rallyMesh = null;
  function drawRally() {
    try { rallyMesh?.dispose(); } catch {} rallyMesh = null; if (!rally) return;
    rallyMesh = BAB().MeshBuilder.CreateCylinder('keeper_rally', { diameterTop: .05, diameterBottom: .05, height: 2.2 }, api.scene);
    const flag = BAB().MeshBuilder.CreatePlane('keeper_rally_flag', { width: .7, height: .45 }, api.scene); flag.parent = rallyMesh; flag.position.set(.36, .8, 0); flag.billboardMode = 2;
    const mat = new (BAB().StandardMaterial)('keeper_rally_mat', api.scene); mat.emissiveColor = new (BAB().Color3)(.9, .15, .1); mat.backFaceCulling = false; flag.material = mat; rallyMesh.material = mat;
    rallyMesh.position.set(rally.x, (api.state.terrainTopY ?? 0) + 1.1, rally.z); rallyMesh.isPickable = flag.isPickable = false; fx.add(rallyMesh);
  }
  function endArms() { rally = null; drawRally(); armsButton(); narrate('Assembly is over: back to work.'); }
  function drop(x, z) {
    if (!held.length) return { fail: 'The crane is empty' };
    if (isRock(x, z) || !W.cellPassable?.(x, z)) { const c = api.freeCell(x, z, 3); if (!c) return { fail: 'Nowhere to drop them there' }; x = c.x; z = c.z; }
    const out = [], into = roomOf(x, z), gone = held.slice(); let back = '';
    for (const g of held.splice(0)) {
      // into a room: a free square of that room (a captive dropped on a chamber stays in the chamber)
      const c = (into && into.cells.filter(q => W.cellPassable?.(q.x, q.z) && !W.occupantAt?.(q.x, q.z, g)).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0]) || api.freeCell(x, z, 3) || { x, z };
      teleport(g, c.x, c.z); g._keeperHeld = false; try { g.root.setEnabled(true); } catch {}
      clip(g, 'hit'); badge(g, 'dropped'); out.push(g.id);
      const room = roomOf(c.x, c.z);
      if (room?.kind === 'torture' && (g._keeperCaptive || R.get(g.id))) toChamber(g, c);
      else if (g._keeperCaptive) { const pr = room?.kind === 'prison' ? null : roomsOf('prison')[0], q = pr ? pr.cells.find(q => !W.occupantAt?.(q.x, q.z, g)) || pr.cells[0] : c; if (pr) teleport(g, q.x, q.z); prisoners.set(g.id, { since: gm(), x: q.x, z: q.z }); g._keeperCaptive = false;
        // (put down on a detention room still being claimed, they were back on the shelf without a word)
        if (pr) { const d = (W.tablefolkDesignate?.list() || []).find(d => d.status === 'open' && d.kind === 'torture'), n = d && d.cells.filter(c => c.st === 'done').length, next = !d && followUps.some(f => f.room.kind === 'torture'); back = d || next ? `The detention room is not finished${d ? ` (${n} of ${d.cells.length} squares)` : ''}. ${called(g)} goes back to lost property until it is.` : roomsOf('torture').length ? `That is not the detention room. ${called(g)} goes back to lost property.` : `There is no detention room yet. ${called(g)} goes back to lost property.`; } }
      const s = K()?.S(g); if (s) { s.sub = {}; s.dz = null; } try { W.tablefolkDesignate?.board?.release?.(g.id); } catch {}
    }
    crane?.letGo(gone, x, z); burst(x, z, [1, .95, .7], 60); api.sound('step'); tally.drops++;
    handButton();
    narrate(back || `You drop ${gone.map(title).join(', ')}.`);
    // (set down in the middle of a fight: a moment to find their feet, or the crane only moved the place where they fell)
    for (const g of gone) if (R.get(g.id) && heroes().length) { setDown.set(g.id, performance.now() + 8000); brink.delete(g.id); }
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'dropped', ids: out, x, z } }));
    return out;
  }
  function dropTool() {
    if (!held.length) return;
    B().pick(`<span>🪝 Drop ${esc(held.map(called).join(', '))}: click a square</span><button type="button" data-pick="cancel">not yet</button>`, { cancel: () => { B().useTool(null); B().pick(null); } });
    B().useTool({ power: 'drop', click: cell => { if (!cell) return; B().useTool(null); B().pick(null); drop(cell.x, cell.z); }, cancel: () => B().pick(null) });
  }
  function handButton() { try { B()?.set?.('keeper:drop', { label: held.length ? `Drop (${held.length})` : 'Drop' }); B()?.render?.(); } catch {} }
  function armsButton() { try { B()?.render?.(); } catch {} }

  // ---------------------------------------------------------------- orders in words (keeper-plan.js): to a kobold, or the Mark tool's box
  // An order always becomes marks the kobolds carry out (or the reason it cannot): a kobold never promises work
  // nothing will do. Code reads the words first; a model only reads what code could not.
  const FIXED = ['heart', 'portal', 'hero_gate'];
  // the notice board is a thing, not a place of the map; players name things by it ("the gold near the sign")
  const boardPlace = () => { const p = jobs.on() && placeNamed('portal'); if (!p) return []; const c = centre(p), x = Math.round(c.x - 1.45), z = Math.round(c.z - 1.4); return [{ id: 'notice_board', kind: 'board', x0: x, x1: x, z0: z, z1: z }]; };
  // a room that is marked and not yet there is a place to speak of too ("a gym next to the library")
  function markedPlaces() {
    const out = [], have = new Set(R.rooms().map(r => r.kind)); for (const q of [...(W.tablefolkDesignate?.list() || []).filter(d => d.status === 'open' && ROOM[d.kind]).map(d => ({ kind: d.kind, cells: d.cells })), ...followUps.map(f => f.room)]) { if (have.has(q.kind) || !q.cells.length) continue; have.add(q.kind); const xs = q.cells.map(c => c.x), zs = q.cells.map(c => c.z); out.push({ id: ROOM[q.kind].label, kind: q.kind, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }); }
    return out;
  }
  function planMap() {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const k of rock) { const [x, z] = k.split(',').map(Number); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const fixed = (x, z) => FIXED.some(id => inPlace(placeNamed(id), x, z));
    // ours: the open squares joined to the heart (a sealed chamber is not somewhere to start a tunnel or put a room)
    const ours = new Set(), h = heart(), q = [[Math.round(h.x), Math.round(h.z)]]; ours.add(key(q[0][0], q[0][1]));
    while (q.length) { const [x, z] = q.pop(); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, nz = z + dz, k = key(nx, nz); if (ours.has(k) || isRock(nx, nz) || nx < x0 || nx > x1 || nz < z0 || nz > z1) continue; ours.add(k); q.push([nx, nz]); } }
    return {
      bounds: { x0, x1, z0, z1 },
      places: places().filter(p => p.x0 != null).map(p => ({ id: p.id, kind: p.kind, x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1 })).concat(boardPlace(), markedPlaces(), thingsNow().filter((t, i, a) => a.findIndex(q => q.name === t.name) === i).map(t => ({ id: t.name.replace(/^(?:a|some) /, ''), kind: 'spot', x0: t.x, x1: t.x, z0: t.z, z1: t.z })), midway ? [midway] : []),
      isRock, isVein: (x, z) => veins.has(key(x, z)), isEdge: (x, z) => edge.has(key(x, z)) || x <= x0 || x >= x1 || z <= z0 || z >= z1,
      // (a square to dig from must be one a kobold can stand on: not the heart's crystals or a torch stand)
      isOpen: (x, z) => ours.has(key(x, z)) && !!W.cellPassable?.(x, z),
      // (squares marked for a room, or waiting for their rock to go, are spoken for: a library asked for right after a dormitory was
      // put on the dormitory's own squares, and never built, 2026-12-20)
      reserved: (x, z, kind) => (W.tablefolkDesignate?.list() || []).some(d => d.status === 'open' && ROOM[d.kind] && d.kind !== kind && d.cells.some(c => c.x === x && c.z === z)) || followUps.some(f => f.room.kind !== kind && f.room.cells.some(c => c.x === x && c.z === z)),
      isTrap: (x, z) => traps.some(t => t.x === x && t.z === z) || (W.tablefolkDesignate?.list() || []).some(d => d.status === 'open' && d.kind === 'trap' && d.cells.some(c => c.x === x && c.z === z)),
      isSealed: (x, z) => x > x0 && x < x1 && z > z0 && z < z1 && !isRock(x, z) && !ours.has(key(x, z)) && !fixed(x, z),
      isFloor: (x, z) => ours.has(key(x, z)) && !roomOf(x, z) && !fixed(x, z) && !!W.cellPassable?.(x, z),
    };
  }
  const followUps = [];   // rooms waiting for their rock to be dug: { dig: designation id, room: { kind, cells }, text }
  const wordsOf = text => readWords(text, { places: planMap().places });
  // code reads the words; what it is not sure of a model sorts, and then the kobold asks before anything is marked
  // -> { work, sure, intent, why, said, by } (work false: it was talk)
  const lineOf = text => readLine(text, { places: planMap().places });
  async function readOrder(text) {
    const pl = planMap().places, l = readLine(text, { places: pl }), r = l.orders.length ? l.orders[0] : { work: false, intent: null, sure: false, why: '' };
    if (!r.work || r.sure || !brainUsable()) return { ...r, by: 'code' };
    try {
      W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: 'player', kind: 'order' } }));
      const ask = W.tablefolkLLM.chat.completions.create({ messages: sortPrompt(text, { places: pl, kinds: ROOM_KINDS.filter(k => ROOM[k]) }), max_tokens: 60, temperature: 0, agentId: 'plan', thinking: false, priority: 3 });
      const out = await Promise.race([ask, new Promise(q => setTimeout(() => q(null), 12000))]), m = parseSort(out?.choices?.[0]?.message?.content, pl);
      console.info('[keeper] sorted', text, JSON.stringify(m));
      if (!m) return { ...r, by: 'code' };
      if (m.act === 'none') return r.intent || r.why === 'where' || r.why === 'to' ? { ...r, by: 'code' } : { work: false, by: 'model' };
      if (m.act === 'unclear') return { ...r, intent: r.why === 'talk?' ? r.intent : null, known: { ...r.known, kind: r.known?.kind || m.kind }, by: 'model' };
      if (r.why === 'where' && r.said && !r.known?.near) return { ...r, by: 'code' };   // (a place nobody knows stays unknown, whatever the model makes of it)
      return { work: true, sure: false, intent: m, why: 'guess', known: { kind: m.kind, near: m.near || m.to }, by: 'model' };
    } catch (e) { console.warn('[keeper] order', e); return { ...r, by: 'code' }; }
  }
  // the same squares already marked for the same work: one mark is enough ("treasury" five times made five)
  const already = (kind, cells) => W.tablefolkDesignate?.list().find(d => d.status === 'open' && d.kind === kind && cells.every(c => d.cells.some(q => q.x === c.x && q.z === c.z)));
  // "don't dig the gold", "stop digging", "don't build the lair": the marks it speaks of come off. -> what was called off, or null
  function callOff(text) {
    const { rest, not } = forbids(text); if (!not || isOrder(rest)) return null;
    const D = W.tablefolkDesignate, t = not, map = planMap(), intent = parseOrder(t, { places: map.places });
    const open = D.list().filter(d => d.status === 'open' && d.by === 'player'), bare = !/\b(gold|veins?|tunnel|to|near|next|by|of|in|around|north|south|east|west)\b/.test(t);
    let hit = [];
    if (intent?.act === 'room') { hit = open.filter(d => d.kind === intent.kind); for (let i = followUps.length - 1; i >= 0; i--) if (followUps[i].room.kind === intent.kind) { const d = open.find(q => q.id === followUps[i].dig); if (d) hit.push(d); followUps.splice(i, 1); } }
    else if (bare) hit = open.filter(d => d.kind === 'dig');
    else if (intent?.act === 'gold') hit = open.filter(d => d.kind === 'dig' && d.cells.some(c => veins.has(key(c.x, c.z))));
    else if (intent) { const p = planOrder(intent, map); hit = open.filter(d => d.kind === 'dig' && (p.dig || []).some(c => d.cells.some(q => q.x === c.x && q.z === c.z))); }
    for (const d of new Set(hit)) D.cancel(d.id);
    return { n: new Set(hit).size, what: t };
  }
  // can this be done? -> { ...plan, cost } or { error }
  function planned(intent) {
    if (intent.error) return { error: intent.error };
    if (intent.act === 'cannot') return { error: intent.say.replace(/^\w/, c => c.toUpperCase()), joke: true };
    if (intent.act === 'room' && !ROOM[intent.kind]) return { error: `this dungeon has no ${intent.kind} room to build` };
    if (intent.act === 'room' && !mentor.unlocked(intent.kind)) return { error: `the Headmaster has not taught you the ${ROOM[intent.kind]?.label || intent.kind} yet` };
    if (intent.act === 'trap' && !mentor.unlocked('trap')) return { error: 'the Headmaster has not taught you traps yet' };
    if (intent.act === 'trap' && !R.traps() && !roomsOf('workshop').length && !marks().some(d => d.kind === 'workshop') && !followUps.some(f => f.room.kind === 'workshop')) return { error: 'traps are made in a workshop, and we have none', needs: 'workshop' };
    if (intent.act !== 'room' && !mentor.unlocked('dig')) return { error: 'the Headmaster has not taught you digging yet' };
    const M = planMap(), r = planOrder(intent, M); if (r.error) return r; r.text = describe({ ...r, to: intent.act === 'tunnel' ? placeName(intent.to, M.places.find(p => p.id === intent.to)?.kind) : null }, M, intent.near || null);
    return { ...r, cost: r.room ? (COST[r.room.kind] || 0) * r.room.cells.length : 0 };
  }
  // the marks of an order put down. The last few are remembered, to be taken back
  const orders = [];   // { ids, cells, kind, text, who }
  function carryOut(intent, text, by = 'code', who = null) {
    meant = { intent, at: performance.now() }; const r = planned(intent); return r.error ? { ...r, intent, by } : putDown(r, intent, text, by, who);
  }
  function putDown(r, intent, text, by, who) {
    const D = W.tablefolkDesignate, made = [];
    const same = r.dig.length && already('dig', r.dig); if (same) return { ...r, again: true, intent, by, made: [same] };
    if (r.trap) made.push(D.add({ kind: 'trap', cells: r.trap, priority: 5, by: 'player', text: r.text }));
    if (r.dig.length) made.push(D.add({ kind: 'dig', cells: r.dig, priority: 4, by: 'player', text: r.room ? `dig out the ${ROOM[r.room.kind].label}` : r.text }));
    if (r.room) {
      const dup = !made.length && already(r.room.kind, r.room.cells);
      if (dup) return { ...r, again: true, intent, by, made: [dup] };
      if (made.length) followUps.push({ dig: made[0].id, room: r.room, text: r.text });
      else made.push(D.add({ kind: r.room.kind, cells: r.room.cells, priority: 4, by: 'player', text: r.text }));
    }
    const rec = { ids: made.map(d => d.id), kind: r.room?.kind || (r.trap ? 'trap' : 'dig'), cells: (r.room ? r.room.cells : r.trap || r.dig).slice(), text: r.text, who, at: performance.now(), intent: r.intent || intent };
    orders.push(rec); if (orders.length > 8) orders.shift();
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'order', text, intent, by, made: rec.ids } }));
    return { ...r, intent, by, made, rec };
  }
  async function order(text) {
    const many = lineOf(text).orders.filter(o => o.sure && o.intent); if (many.length > 1) { const all = many.map(o => carryOut(o.intent, text)), ok = all.filter(q => !q.error); return ok.length ? { ...ok[0], text: ok.map(q => q.text).join('; ') + (ok.length < all.length ? ` (not: ${all.filter(q => q.error).map(q => q.error).join('; ')})` : ''), made: ok.flatMap(q => q.made || []) } : all[0]; }
    const r = await readOrder(text);
    if (!r.intent || !r.sure) return { error: questionBack(r).text, intent: r.intent, by: r.by, unsure: true };
    const p = planned(r.intent); if (p.instead) return { error: `${p.instead}. What fits is ${p.text}`, intent: r.intent, by: r.by };
    return carryOut(r.intent, text, r.by);
  }
  // an order taken back: its marks go, a room it made goes, and every coin paid for it comes home
  const spent = new Map();   // "x,z" -> gold paid to claim that square (while the claiming goes on, and for the room after)
  function takeBack(rec) {
    if (!rec) return null;
    const D = W.tablefolkDesignate; let gold = 0, marks = 0, rooms = 0;
    for (let i = followUps.length - 1; i >= 0; i--) if (rec.ids.includes(followUps[i].dig)) { followUps.splice(i, 1); marks++; }
    const on = c => rec.cells.some(q => q.x === c.x && q.z === c.z);
    for (const d of D.list().filter(d => d.status === 'open' && (rec.ids.includes(d.id) || (rec.kind !== 'dig' && d.kind === rec.kind && d.cells.every(on))))) { D.cancel(d.id); marks++; }
    if (rec.kind !== 'dig') {
      for (const r of roomsOf(rec.kind).slice()) if (r.cells.every(on)) { gold += unmake(r.id); rooms++; }
      for (const c of rec.cells) { const k = key(c.x, c.z); if (spent.has(k) && !roomOf(c.x, c.z)) { gold += spent.get(k); spent.delete(k); W.setPaint?.([{ x: c.x, z: c.z, mat: 'dirt', tint: '#5a4a3a' }]); } }
      if (gold) deposit(gold);
    }
    const i = orders.indexOf(rec); if (i >= 0) orders.splice(i, 1);
    piles(); drawFloor();
    return { gold, marks, rooms, text: rec.text };
  }
  // a room goes: floor, furniture, light, its place and its meals. -> the gold it cost
  function unmake(id) {
    const r = R.rooms().find(q => q.id === id); if (!r) return 0;
    const gold = r.cells.reduce((n, c) => { const k = key(c.x, c.z), g = spent.get(k) ?? (COST[r.kind] || 0); spent.delete(k); return n + g; }, 0);
    for (const m of furniture.get(id) || []) { try { W.tablefolk.disposeWorldObject(m); } catch {} api.state.props = api.state.props.filter(x => x !== m); }
    furniture.delete(id); try { lights.get(id)?.dispose?.(); } catch {} lights.delete(id); hatch.delete(id);
    if (r.kind === 'treasury') for (const c of r.cells) vault.delete(key(c.x, c.z));
    const d = roomDraw.get(r.kind); R.removeRoom(id); api.state.places = (api.state.places || []).filter(p => p.id !== id);
    W.setPaint?.(r.cells.map(c => ({ x: c.x, z: c.z, mat: 'dirt', tint: '#5a4a3a' })));
    if (d) { try { d.floor.dispose(); d.trim.dispose(); } catch {} roomDraw.delete(r.kind); const rest = R.rooms().filter(q => q.kind === r.kind).flatMap(q => q.cells); if (rest.length) roomFloor(r.kind, rest); }
    piles(); drawFloor(); B()?.render?.(); return gold;
  }
  function followUp() {
    const D = W.tablefolkDesignate; if (!D) return;
    for (let i = followUps.length - 1; i >= 0; i--) {
      const f = followUps[i], d = D.list().find(x => x.id === f.dig), left = f.room.cells.filter(c => isRock(c.x, c.z));
      if (d) f.seen = true; if (d && d.status === 'open' && left.length) continue;
      if ((d?.status === 'cancelled' || !d && f.seen) && left.length) { followUps.splice(i, 1); continue; }   // the digging was called off: no room on the part that was dug
      // (the mark was lost with a reload, or given up in a fight: the rest of the rock is marked again, not the room forgotten)
      if (left.length && (f.again = (f.again || 0) + 1) <= 5) { try { f.seen = false; f.dig = D.add({ kind: 'dig', cells: left, priority: 4, by: 'player', text: `dig out the ${ROOM[f.room.kind].label}` }).id; const o = orders.find(o => o.kind === f.room.kind && o.cells.length === f.room.cells.length && o.cells.every((c, j) => c.x === f.room.cells[j].x && c.z === f.room.cells[j].z)); if (o) o.ids.push(f.dig); continue; } catch (e) { console.warn('[keeper] digging again', e); } }
      followUps.splice(i, 1);
      const cells = f.room.cells.filter(c => !isRock(c.x, c.z) && !roomOf(c.x, c.z));
      let ok = false; if (cells.length) try { ok = !!D.add({ kind: f.room.kind, cells, priority: 4, by: 'player', text: f.text }); } catch (e) { console.warn('[keeper] follow-up', e); }
      if (!ok || cells.length < f.room.cells.length) narrate(`The kobolds cannot ${ok ? `get at all of the ${ROOM[f.room.kind].label}: ${cells.length} of ${f.room.cells.length} squares are left for it` : `build the ${ROOM[f.room.kind].label} where it was marked`}. Mark it somewhere else, or tell a kobold.`);
    }
  }
  // ---- marks and who is at them, as it is now (2026-12-20). A square belongs to the kobold who took it; one that died, or hung on the crane,
  // kept it, and in a tunnel one square wide that was the only square there was: nobody dug for nine minutes, and every kobold
  // said "we are on it". Now a square goes free when its kobold cannot work, and a mark with free hands and no
  // progress is handed out again. What is said about the work comes from here
  const hands = () => kobolds().filter(g => !g.defeated && !held.includes(g) && !captive(g));
  const board = () => W.tablefolkDesignate?.board, marks = () => (W.tablefolkDesignate?.list() || []).filter(d => d.status === 'open');
  const nameOf = d => { const f = followUps.find(f => f.dig === d.id); return f ? `the ${ROOM[f.room.kind].label}` : d.kind === 'dig' ? d.cells.some(c => veins.has(key(c.x, c.z))) ? 'the gold' : 'the digging' : d.kind === 'trap' ? d.cells.length > 1 ? 'the traps' : 'the trap' : `the ${ROOM[d.kind]?.label || d.kind}`; };
  const at = d => [...new Set(d.cells.filter(c => c.st === 'claimed').map(c => byId(c.by)).filter(g => g && !g.defeated && !held.includes(g)))];
  const readyOf = (d, g) => d.cells.some(c => c.st !== 'done' && (() => { try { return designations[d.kind]?.ready?.(c, d, g) !== false; } catch { return true; } })());
  // why nobody is at it: a reason that stands, or '' (then it only wants doing)
  function whyIdle(d) {
    const H = hands(), cost = COST[d.kind] || 0;
    if (heroes().length) return 'the heroes are in, and we are behind the furnace until they are gone';
    if (!H.length) return kobolds().some(g => held.includes(g)) ? 'you have us on the crane' : 'there is no kobold left to do it. Another will crawl out of the furnace';
    if (d.kind === 'trap' && !R.traps()) return roomsOf('workshop').length ? 'the workshop has no trap ready yet' : marks().some(o => o.kind === 'workshop') || followUps.some(f => f.room.kind === 'workshop') ? 'the workshop has to stand first' : 'traps are made in a workshop, and we have none';
    if (cost && api.resource('gold') < cost) return `there is no gold for it: the next square costs ${cost}`;
    if (d.kind === 'dig' && !d.cells.some(c => c.st !== 'done' && isRock(c.x, c.z) && openSide(c.x, c.z))) return d.cells.some(c => c.st !== 'done' && isRock(c.x, c.z)) ? 'we cannot get at that rock: it wants a way in' : '';
    const other = marks().find(o => o !== d && at(o).length && (o.priority || 3) >= (d.priority || 3)); if (other && H.every(g => board()?.claimOf(g.id))) return `we are all at ${nameOf(other)} first`;
    return '';
  }
  // this one takes it up now. -> true when it has a square of it
  function setTo(d, g) {
    const b = board(); if (!b || !d || !g || d.status !== 'open') return false;
    for (const c of d.cells) if (c.st === 'blocked') { c.st = 'open'; c.fails = 0; c.until = 0; }
    const h = b.claimOf(g.id); if (h?.d === d) return true; if (h) b.release(g.id);
    const s = K()?.S(g); if (s) { s.dz = null; s.sub = {}; }
    return !!b.claim(g.id, { eligible: q => q === d, ready: (q, c) => designations[q.kind]?.ready?.(c, q, g) !== false, pos: posOf(g) });
  }
  // the state of one mark, said by this kobold, true at this moment (and if nobody is at it and somebody could be, it goes itself)
  function truly(d, g) {
    const n = d.cells.length, done = d.cells.filter(c => c.st === 'done').length, on = hands().filter(k => onNow(k) === d), who = on.filter(o => o !== g), me = on.includes(g), so = `${done} of ${n} done`, why = whyIdle(d);
    if (me || who.length) return `${[...(me ? ['I'] : []), ...who.map(o => title(o))].join(' and ')} ${me && !who.length ? 'am' : me || who.length > 1 ? 'are' : 'is'} at it, ${so}.`;
    if (why) return `Nobody is at it, because ${why}. ${so.replace(/^\w/, c => c.toUpperCase())}.`;
    const idle = hands().filter(k => !onNow(k)), k = (idle.includes(g) ? [g] : []).concat(idle.filter(o => o !== g)).find(o => setTo(d, o)); if (k) return `Nobody was at it. ${k === g ? 'I am' : `${title(k)} is`} going now, ${so}.`;
    const far = g && onNow(g); return `Nobody is at it just now${far ? `: I am at ${nameOf(far)}` : ''}, ${so}.`;
  }
  // between two squares a kobold has no square of its own for a moment: who was at what in the last few seconds
  const lastOn = new Map(), onNow = g => board()?.claimOf(g.id)?.d || (o => o && performance.now() - o.t < 4000 && o.d.status === 'open' && !whyIdle(o.d) ? o.d : null)(lastOn.get(g.id));
  const still = new Map(), pace = new Map(), stalls = [];   // mark id -> { done, hits, near, t, n }
  // two on their way past each other, each to the square beside the other: they change places (a far vein lay idle while the one who stood at it
  // was sent across the dungeon, and somebody else came all the way; 2026-12-20)
  function swapTick(b) {
    const H = hands().map(g => ({ g, h: b.claimOf(g.id) })).filter(q => q.h && !q.h.d.who && q.h.d.kind === 'dig');
    for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) { const A = H[i], B = H[j], a = posOf(A.g), z = posOf(B.g);
      if (dist(a, A.h.cell) + dist(z, B.h.cell) - dist(a, B.h.cell) - dist(z, A.h.cell) < 8) continue; b.release(A.g.id); b.release(B.g.id);
      for (const [g, to] of [[A.g, B.h], [B.g, A.h]]) { const s = K()?.S(g); if (s) { s.dz = null; s.sub = {}; } b.claim(g.id, { eligible: q => q === to.d, ready: (q, c) => c === to.cell, pos: posOf(g) }); } return; }
  }
  function watchMarks() {
    const b = board(); if (!b || W.tablefolkModes?.paused) { for (const p of pace.values()) p.t = performance.now(); return; }
    const now = performance.now(), open = marks(); for (const id of [...pace.keys()]) if (!open.some(d => d.id === id)) pace.delete(id);
    for (const g of hands()) { const d = b.claimOf(g.id)?.d; if (d) lastOn.set(g.id, { d, t: now }); }
    for (const d of open) {
      if (d.who) { const w = [].concat(d.who), alive = w.some(x => { const g = byId(x); return g && !g.defeated; }); if (!alive) d.who = null; }   // (told to one kobold, and that one is dead)
      for (const c of d.cells) if (c.st === 'claimed') { const g = byId(c.by), h = b.claimOf(c.by); if (!g || g.defeated || held.includes(g) || captive(g)) { if (h?.cell === c) b.release(c.by); if (c.st === 'claimed') { c.st = 'open'; c.by = null; } } else if (h?.cell !== c) { c.st = 'open'; c.by = null; } }
      const done = d.cells.filter(c => c.st === 'done').length, W1 = at(d), hits = W1.reduce((n, g) => n + (digging.get(g.id)?.hits || 0), 0), near = W1.length ? Math.min(...W1.map(g => { const c = b.claimOf(g.id)?.cell; return c ? dist(posOf(g), c) : 99; })) : 99, p = pace.get(d.id) || { done: -1, hits: 0, near: 99, t: now, n: 0 };
      if (done !== p.done) pace.set(d.id, { done, hits, near, t: now, n: 0 }); else { if (hits > p.hits || near < p.near - .7) p.t = now; p.hits = hits; p.near = hits > p.hits ? near : Math.min(p.near, near); pace.set(d.id, p); }
      // (still: since when nothing really moved, a handing out counts for nothing)
      { const r = still.get(d.id); if (!r || done !== r.done || hits > r.hits || near < r.near - .7 || whyIdle(d)) still.set(d.id, { done, hits, near: !r || done !== r.done || hits > r.hits ? near : Math.min(near, r.near), t: now }); else r.hits = Math.min(r.hits, hits); }
      const q = pace.get(d.id); if (whyIdle(d)) { q.t = now; continue; }
      if (now - q.t < 12000 / (W.tablefolkModes?.speed || 1)) continue;
      // free hands, and nothing has moved: everybody lets go of it, and the nearest one who is not at work elsewhere takes it
      stalls.push({ id: d.id, kind: d.kind, at: Date.now(), by: d.cells.filter(c => c.st === 'claimed').map(c => c.by), n: q.n }); if (stalls.length > 40) stalls.shift();
      for (const g of W1) { b.release(g.id); const s = K()?.S(g); if (s) { s.dz = null; s.sub = {}; } }
      const want = d.cells.find(c => c.st !== 'done' && (d.kind !== 'dig' || openSide(c.x, c.z))) || d.cells[0], free = hands().filter(g => !b.claimOf(g.id)).sort((x, y) => dist(posOf(x), want) - dist(posOf(y), want)), g = free.find((g, i) => i >= q.n % Math.max(1, free.length) && setTo(d, g)) || free.find(g => setTo(d, g));
      // nobody can get at it: somebody stands in the only way in (one of the staff, at rest). They step aside
      if (!g && d.kind === 'dig') { const o = sides(want.x, want.z).map(c => W.occupantAt?.(c.x, c.z, null)).find(o => o && !o._threat && !captive(o) && !held.includes(o)), h = heart(), c = o && api.freeCell(Math.round(h.x), Math.round(h.z) + 2, 2); if (c) { if (q.n < 1) K()?.goTo?.(o, K().S(o), c.x, c.z, 'out of the way')?.catch?.(() => {}); else { teleport(o, c.x, c.z); badge(o, 'steps aside'); } } }
      console.info('[keeper] a mark stood still, handed out again:', d.kind, d.id, g?.id || 'nobody free'); q.t = now; q.near = 99; q.n++;
    }
    swapTick(b); moveTick(); if (shown && pending.get(shown.who) !== shown.p) { shown = null; show?.close(); }
  }
  let shown = null, show = null;   // the squares a kobold asks about (keeper-show.js), drawn while it waits for the answer
  const ORDER_OK = ['Right away, boss: {t}.', 'Yes, boss. {T}: marked, and we are on it.', 'Marked: {t}. Picks out, lads!', 'As you say, boss: {t}.'];
  const costLine = r => r.room && !r.again ? ` That is ${r.cost} gold for the ${ROOM[r.room.kind].label}, paid as we claim it.` : '';
  // "dig here", "dig the wall in front of you", "this rock", "next to you": the kobold's own spot, not a place in the
  // dungeon (the words named no place, so they went to the heart, and the kobold ran off to other work, 2026-12-14)
  const HERE = /\b(here|right there|in front of (you|ya|thee)|front of you|ahead( of you)?|before you|next to you|beside you|by you|where you('re| are)( standing)?|you('re| are) (standing|facing|looking)|(this|that|your) (wall|rock|stone|face|bit|spot)|(the )?wall (you|ya)|at your feet)\b/;
  function hereOrder(g, text) {
    const t = String(text).toLowerCase(); if (!HERE.test(t) || !/\b(dig|mine|tunnel|carve|hollow|break|clear|open|knock)\b/.test(t)) return null;
    const p = posOf(g), cx = Math.round(p.x), cz = Math.round(p.z);
    const SIDE = { north: [0, -1], south: [0, 1], east: [-1, 0], west: [1, 0] };
    const named = (t.match(/\b(north|south|east|west)/) || [])[1];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]], face = g.dir ? [Math.sign(Math.round(g.dir.x)), Math.sign(Math.round(g.dir.z))] : null;
    const rockAt = (x, z) => isRock(x, z) && !edge.has(key(x, z));
    // the side to dig: a named one, else the way it faces when rock is there, else the nearest rock face beside it
    let d = named ? SIDE[named] : null;
    if (!d && face && (face[0] || face[1]) && rockAt(cx + face[0], cz + face[1])) d = face;
    if (!d) d = dirs.find(([dx, dz]) => rockAt(cx + dx, cz + dz)) || null;
    if (!d && face && (face[0] || face[1]) && rockAt(cx + 2 * face[0], cz + 2 * face[1])) d = face;
    if (!d) return { error: "there's no rock beside me here. Point me at a wall" };
    const n = Math.max(1, Math.min(9, +((t.match(/\b(\d)\s*(squares?|tiles?|deep|long|far)\b/) || [])[1]) || 3)), cells = [];
    for (let i = 1, gap = 0; i <= n + 1 && cells.length < n; i++) { const x = cx + d[0] * i, z = cz + d[1] * i; if (edge.has(key(x, z))) break; if (isRock(x, z)) cells.push({ x, z }); else if (cells.length || ++gap > 1) break; }
    if (!cells.length) return { error: "there's no rock that way" };
    const side = Object.entries(SIDE).find(([, v]) => v[0] === d[0] && v[1] === d[1])[0];
    return { cells, text: `dig ${cells.length} square${cells.length > 1 ? 's' : ''} ${side} from where ${g.name || g.id} stands` };
  }
  // ---- where an order goes (keeper-place.js, 2026-12-20): a brain that acts sees the dungeon as a map and answers with a kind and squares,
  // code checks that they can be built and reached; the word rules do it for Gemma E2B. An order that names a place or a size is shown on
  // the map first (keeper-show.js), and what is said is written from the squares, never from the request.
  const told = new Map();   // kobold id -> the last few orders and replies
  const D2 = () => W.tablefolkDesignate;
  const THINGS = { mushroom_cluster: 'some mushrooms', mushroom: 'a mushroom', crystals: 'some crystals', rock: 'a boulder', boulder: 'a boulder', mossy_rock: 'a boulder', barrel: 'a barrel', crate: 'a crate', chest: 'a chest', sign: 'a sign' };
  // (what stands about and can be named: "by the mushrooms", "where the boulder is")
  function thingsNow() {
    const things = []; for (const p of api.state.props || []) { const n = THINGS[meta(p)?.type]; if (!n || !p.position) continue; const x = Math.round(p.position.x), z = Math.round(p.position.z); if (!isRock(x, z) && !things.some(t => t.name === n && Math.abs(t.x - x) + Math.abs(t.z - z) < 3)) things.push({ name: n, x, z }); } return things;
  }
  function placeMap() {
    const m = planMap(), work = marks().filter(d => d.kind !== 'trap').map(d => { const f = followUps.find(f => f.dig === d.id); return { d: [d], kind: f ? f.room.kind : d.kind, name: nameOf(d), cells: f ? f.room.cells : d.cells.filter(c => c.st !== 'done') }; }).filter(q => q.cells.length);
    return { ...m, roomKind: (x, z) => roomOf(x, z)?.kind || null, marks: work, things: thingsNow() };
  }
  const kindsNow = () => ROOM_KINDS.filter(k => mentor.unlocked(k)).map(k => ({ id: k, label: ROOM[k].label, cost: COST[k] }));
  const trapBar = () => !mentor.unlocked('trap') ? 'the Headmaster has not taught you traps yet' : !R.traps() && !roomsOf('workshop').length && !marks().some(d => d.kind === 'workshop') && !followUps.some(f => f.room.kind === 'workshop') ? 'traps are made in a workshop, and we have none' : '';
  const costOf = p => p.room ? (COST[p.room.kind] || 0) * p.room.cells.length : 0;
  async function askPlace(g, text, ghost) {
    const map = placeMap(), p = g && posOf(g), f = g?.dir ? [Math.sign(Math.round(g.dir.x)), Math.sign(Math.round(g.dir.z))].join(',') : '';
    const ask = async messages => { W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: g?.id || 'player', kind: 'order' } }));
      const out = await Promise.race([W.tablefolkLLM.chat.completions.create({ messages, max_tokens: 700, temperature: .1, agentId: g?.id || 'plan', thinking: false, priority: 3 }), new Promise(r => setTimeout(() => r(null), 25000))]).catch(e => { console.warn('[keeper] place', e); return null; }); return out?.choices?.[0]?.message?.content || ''; };
    const r = await placeOrder({ text, map, kinds: kindsNow(), ask, gold: Math.floor(api.resource('gold')), me: p ? { x: Math.round(p.x), z: Math.round(p.z), facing: { '-1,0': 'east', '1,0': 'west', '0,-1': 'north', '0,1': 'south' }[f] } : null, name: g ? title(g) : 'a kobold', past: (g && told.get(g.id)) || [], ghost, dig: mentor.unlocked('dig') });
    const bar = r.plans.some(q => q.trap) && trapBar(); if (bar) { r.plans = r.plans.filter(q => !q.trap); (r.faults ||= []).push(bar); if (!r.plans.length) r.ask = bar; }
    if (r.notes.length) console.info('[keeper] place:', text, '| sent back:', r.notes.join(' | '), '| now:', r.plans.map(q => describe(q, map)).join(' + ') || r.ask);
    return { ...r, map, ref: refIn(text, map) };
  }
  const textOf = (plans, map, ref) => plans.map(p => describe(p, map, ref)).join('; and ');
  const reason = t => String(t).replace(/^"[^"]*": /, '').replace(/^./, c => c.toUpperCase()).replace(/\.$/, '');
  // shown, and waiting: p.plans is what stands there. One click, one word or some quiet seconds take it
  function showOrder(g, text, r, { by = 'code', say = '', why = '' } = {}) {
    const map = r.map || placeMap(), p = { intent: r.plans[0].intent || null, plans: r.plans, text, by, ref: r.ref ?? refIn(text, map), at: gm(), known: { kind: r.plans[0].room?.kind }, fits: r.fits && !why };
    const T = textOf(p.plans, map, p.ref), cost = p.plans.reduce((n, q) => n + costOf(q), 0), gold = cost ? `, ${cost} gold` : '';
    p.line = tell(g, `${say ? say + ' ' : ''}${p.fits ? pick(/^dig/.test(T) ? ['This, boss: {T}{c}?', 'These ones, boss? {T}{c}.'] : ['Here, boss: {T}{c}?', 'Like this, boss? {T}{c}.', 'I would put it here, boss: {T}{c}.']).replace('{T}', T).replace('{c}', gold).replace(/(^|[.?!:] )([a-z])/, (m, a, b) => a === '' ? b.toUpperCase() : m) : `${reason(why || r.notes?.at(-1) || 'It does not fit just as you said')}. The nearest I can do is ${/^dig/.test(T) ? 'to ' : ''}${T}${gold}. Shall we?`}`, [{ label: 'Yes, there', run: () => accept(g, p, 'click') }, { label: 'No', run: () => drop1(g, p) }]);
    stand(g, p); remember(g, text, `(shown on the map) ${T}`); return { text: T, asked: true, shown: true, by };
  }
  const remember = (g, order, reply) => { const past = told.get(g.id) || []; past.push({ order: String(order).slice(0, 160), reply: String(reply).slice(0, 160), at: Date.now() }); told.set(g.id, past.slice(-4)); };
  const drop1 = (g, p) => { if (pending.get(g.id) === p) pending.delete(g.id); show?.close(); talk.close(p.line); tell(g, pick(NEVER_MIND)); };
  function stand(g, p) {
    pending.set(g.id, p); const sq = p.plans.flatMap(squaresOf); if (!sq.length || !show) return; shown = { who: g.id, p };
    const short = q => { const C = squaresOf(q), w = Math.max(...C.map(c => c.x)) - Math.min(...C.map(c => c.x)) + 1, h = Math.max(...C.map(c => c.z)) - Math.min(...C.map(c => c.z)) + 1, c = costOf(q); return `${q.room ? Cap(ROOM[q.room.kind].label) : q.trap ? 'Trap' : q.gold ? 'Gold' : q.to ? 'Tunnel' : 'Dig'} ${w * h === C.length && C.length > 1 ? `${w}×${h}` : C.length > 1 ? `${C.length} squares` : ''}${c ? ` · ${c} gold` : ''}`.replace(/\s+/g, ' ').trim(); };
    show.open({ cells: () => p.plans.flatMap(squaresOf), title: () => p.plans.map(short).join(' + '), fits: () => p.fits, secs: 9, yes: how => accept(g, p, how), no: () => drop1(g, p),
      note: () => p.plans.some(q => q.room && q.dig.length) ? `${(n => `${n} square${n === 1 ? '' : 's'}`)(p.plans.reduce((n, q) => n + (q.room ? q.dig.length : 0), 0))} of rock to dig first` : '',
      move: (cell, by) => { const map = placeMap(), i = p.plans.length > 1 ? p.plans.findIndex(q => squaresOf(q).some(c => cell && Math.abs(c.x - cell.x) < 5 && Math.abs(c.z - cell.z) < 5)) : 0, q = p.plans[Math.max(0, i)], r = by ? slide(q, by, map) : moveTo(q, cell, map); p.no = r?.error; if (!r?.plan) return false; p.plans[Math.max(0, i)] = { ...r.plan, intent: q.intent }; p.fits = true; p.moved = true; if (!by) saidMoved(g, p); return true; },
      dropped: () => { if (p.moved) saidMoved(g, p); }, refused: () => badge(g, p.no ? 'not there' : '✋') });
    showWork(sq);
  }
  function saidMoved(g, p, lead = 'There, then') { const T = textOf(p.plans, placeMap(), p.ref), cost = p.plans.reduce((n, q) => n + costOf(q), 0); talk.close(p.line); p.at = gm(); p.line = tell(g, `${lead}, boss: ${T}${cost ? `, ${cost} gold` : ''}.`, [{ label: 'Yes, there', run: () => accept(g, p, 'click') }, { label: 'No', run: () => drop1(g, p) }]); }
  function accept(g, p, how = 'word') {
    if (pending.get(g.id) === p) pending.delete(g.id); if (shown?.p === p) shown = null; show?.close(); talk.close(p.line);
    return putAll(g, p.text, p.plans, { by: p.by, ref: p.ref, quiet: how === 'time' });
  }
  // something is still shown, and this is the next order: what fitted as it was said is marked first (it would have been in a few seconds),
  // the rest goes off the map at once. It glowed on beside the new work, 2026-12-20
  function nextOne(g, p, o) {
    if (p.plans && p.fits && o && !(o.act === 'room' && o.kind === p.known?.kind)) return accept(g, p, 'time');
    if (pending.get(g.id) === p) pending.delete(g.id); if (shown?.p === p) { shown = null; show?.close(); } talk.close(p.line);
    // (it went without a word: a player came back to "that canteen" and heard about the dormitory, 2026-12-22)
    if (p.plans && o && p.known?.kind && ROOM[p.known.kind]) toast(`${title(g)} leaves the ${ROOM[p.known.kind].label} for now: nobody said yes to it.`, 'info');
  }
  // "now about that canteen, put it to the right of the dormitory", while there is none and none is marked: an order for one
  const aboutThat = t => String(t).replace(/^\W*(?:(?:now|so|ok|okay|right|and|back|as|to|for|about|again)[\s,]+)*(?:that|the|my|our) ([a-z ]{3,24}?)[,:]?\s+(?:please )?(?:put|build|place|make|dig|have|let'?s (?:put|have)) (?:it|that)\b/i, (m, n) => { const k = kindIn(n.toLowerCase()); return k && ROOM[k] && !roomsOf(k).length && !marks().some(d => d.kind === k) && !followUps.some(f => f.room.kind === k) ? `build a ${ROOM[k].label}` : m; });
  // marked, and then said from what was marked
  function putAll(g, text, plans, { by = 'code', ref = null, say = '', not = [] } = {}) {
    const map = placeMap(), off = plans.filter(p => p.cancel), done = [], no = not.slice(); let back = 0; const names = [];
    for (const p of off) { const s = strike(p.cancel.flatMap(m => m.d)); back += s.gold; names.push(...s.names); }
    for (const p of plans) { if (p.cancel) continue; const t = describe(p, map, ref); try { done.push(putDown({ ...p, dig: p.dig.filter(c => isRock(c.x, c.z)), text: t, cost: costOf(p) }, p.intent || intentOf(p), text, by, g?.id || null)); } catch (e) { no.push(String(e.message || e)); } }
    if (g) try { D2().board?.release?.(g.id); const s = K()?.S(g); if (s) s.dz = null; } catch {}
    const cost = done.reduce((n, r) => n + (r.again ? 0 : r.cost || 0), 0), T = done.map(r => r.text + (r.again ? ' (marked already)' : '')).join('; and '), have = Math.floor(api.resource('gold')), recs = done.map(r => r.rec).filter(Boolean), idle = done[0]?.made?.[0] ? whyIdle(done[0].made[0]) : '';
    const line = `${say ? say + ' ' : ''}${names.length ? `${Cap(listing([...new Set(names)]))}: called off${back ? `, ${back} gold back` : ''}. ` : ''}${T ? fill(idle ? 'Marked, boss: {t}.' : pick(ORDER_OK), { t: T, T: Cap(T) }) : ''}${cost ? ` ${cost} gold, paid as we claim it${have < cost ? `; you have ${have}` : ''}.` : ''}${done.some(r => r.trap) && !R.traps() ? ' The workshop has none ready: it goes down as soon as one is made.' : idle && !/workshop|on the crane/.test(idle) ? ` Nobody can start yet: ${idle}.` : ''}${no.map(t => ` But: ${reason(t)}.`).join('')}`.trim();
    if (g) { tell(g, line, recs.length ? [{ label: '↩ Take it back', run: () => recs.length > 1 ? (() => { const t = recs.map(takeBack).reduce((n, q) => n + (q?.gold || 0), 0); tell(g, `Undone, boss, all of it${t ? `, and ${t} gold is back` : ''}.`); })() : undo(g, recs[0]) }] : null); remember(g, text, line); }
    showWork(recs[0]?.cells); return { ...(done[0] || {}), text: T, line, made: done.flatMap(r => r.made || []), by };
  }
  // (what keeper-change.js needs to move or enlarge it later)
  const intentOf = p => { const C = squaresOf(p), w = Math.max(...C.map(c => c.x)) - Math.min(...C.map(c => c.x)) + 1, h = Math.max(...C.map(c => c.z)) - Math.min(...C.map(c => c.z)) + 1; return p.room ? { act: 'room', kind: p.room.kind, w, h, near: null, side: null } : p.trap ? { act: 'trap', near: null, side: null } : p.gold ? { act: 'gold', near: 'heart', side: null } : { act: 'dig', near: null, side: null, w, h }; };
  // ---- the rule (2026-12-20, after a third player's first four minutes): a kobold sounds like a yes only when there is a mark. A line
  // that may be an order and was not understood is answered with that, and the likeliest work as one click: what its nouns
  // say, else what the Headmaster's question asks for
  function lessonWork() {
    const l = mentor.lesson?.(); if (!l) return null;
    const kind = (String(l.done || '').match(/\brooms\.(\w+)/) || [])[1], i = l.id === 'gold' ? { act: 'gold', near: 'heart', side: 'e' } : l.id === 'portal' ? { act: 'tunnel', to: 'portal' } : kind && ROOM[kind] && !followUps.some(f => f.room.kind === kind) ? { act: 'room', kind, w: 3, h: 3, near: places().some(p => p.kind === 'cavern') ? 'cavern' : null, side: null } : null;
    if (!i) return null; for (const q of [i, { ...i, side: null }, { ...i, near: i.act === 'room' ? null : i.near, side: null }]) { const p = planned(q); if (!p.error) return (p.room ? already(p.room.kind, p.room.cells) : p.dig.length && already('dig', p.dig)) ? null : p.intent || q; }
    return null;
  }
  // the button said what would be marked: that is marked, with no second question (its words were read as an order, together with the
  // line the player had typed before, and the kobold was "not sure it had understood", 2026-12-20)
  function takeOffer(g, work) { const p = planned(work); if (p.error) return doOrder(g, 'that', work, 'code'); return putAll(g, said1(p.text), [{ ...p, to: p.to || (work.act === 'tunnel' ? placeName(work.to, planMap().places.find(q => q.id === work.to)?.kind) : undefined), intent: p.intent || work }], { ref: work.near || null }); }
  const said1 = t => t.replace(/ \(\d+ squares?\)$/, '');
  function offer(g, text, likely, lead = 'I am not sure what you meant, boss, and nothing new is marked.') {
    const p = likely && planned(likely), not = p?.error && /^the Headmaster/.test(p.error) ? `Not yet, boss: ${p.error}.` : p?.needs ? `Can't yet, boss: ${p.error}.` : '', i = p && !p.error ? likely : p?.needs && !planned({ act: 'room', kind: p.needs, w: 3, h: 3 }).error ? { act: 'room', kind: p.needs, w: 3, h: 3, near: null, side: null } : lessonWork();
    if (!i) { tell(g, not || (p?.error ? `Can't, boss: ${p.error}.` : `${lead} ${OWN_UP}`)); return { error: 'not understood', asked: true }; }
    return propose(g, text, i, 'code', '', not || lead);
  }
  // "what are you waiting for?", "how is that library coming along?": how the work stands, from the marks themselves
  function standing(g, text, kind) {
    if (kind && /\b(?:gold|veins?|shin(?:y|ies))\b/i.test(text) && marks().some(isGold)) kind = null;
    const p = pending.get(g.id); if (p?.intent && (!kind || kind === p.intent.kind)) return propose(g, p.text, p.intent, p.by, '', 'For your word, boss.');
    const D = W.tablefolkDesignate, open = (D?.list() || []).filter(d => d.status === 'open' && d.by === 'player' && (!kind || d.kind === kind)), f = followUps.filter(q => !kind || q.room.kind === kind).at(-1), goldAsked = /\b(?:gold|veins?|shin(?:y|ies))\b/i.test(text) && open.filter(isGold).at(-1), d = goldAsked || (f ? D.list().find(q => q.id === f.dig) : open.at(-1)), gold = Math.floor(api.resource('gold'));
    if (!d) {
      if (kind && roomsOf(kind).length) { const t = `The ${ROOM[kind].label} is done, boss: ${roomsOf(kind).reduce((n, q) => n + q.cells.length, 0)} squares of it.`; tell(g, t); return { talk: true, line: t }; }
      return offer(g, text, kind ? { act: 'room', kind, w: 3, h: 3, near: null, side: null } : lastMiss.get(g.id) || null, kind ? `Nobody has marked a ${ROOM[kind]?.label || kind}, boss.` : orders.length ? 'Nothing is marked just now, boss: we are waiting for you.' : 'There is nothing marked for us yet, boss.');
    }
    { const all = marks().filter(q => q.by === 'player' && (!kind || q === d)), say = q => `${nameOf(q).replace(/^t/, 'T')}: ${truly(q, g)}`; tell(g, `${all.length > 1 ? `${all.length} marks, boss. ` : ''}${[d, ...all.filter(q => q !== d)].slice(0, 2).map(say).join(' ')}`); return { talk: true, line: 'standing' }; }
  }
  const lastMiss = new Map();   // kobold id -> the likeliest work of the last line it did not understand
  // two things in one line: each is done, or said why not
  function doMany(g, text, list) {
    // ("... and make the treasury bigger": the one that stands, not another)
    const grow = list.filter(o => o.intent.act === 'room' && [...String(text).toLowerCase().matchAll(/\b(?:make|enlarge|extend|expand) (?:the |my |our )?([a-z ]{3,22}?)(?: (?:a (?:bit|little) )?(?:bigger|larger|wider)|(?= and|[,.]|$))/g)].some(m => kindIn(m[1]) === o.intent.kind) && (roomsOf(o.intent.kind).length || matching({ what: 'room', kind: o.intent.kind }).length) && /\b(?:bigger|larger|wider|enlarge|extend|expand)\b/i.test(text));
    if (grow.length) { list = list.filter(o => !grow.includes(o)); const said = list.length ? doMany(g, text, list) : null; for (const o of grow) resize(g, text, { kind: o.intent.kind, w: 0, h: 0, up: true }); return said || { text: '', made: [], many: 0 }; }
    { const r = placed(g, text, list.map(o => o.intent)); if (r) return r; }
    const done = [], not = []; for (const o of list) { const p = planned(o.intent), r = p.error ? p : carryOut(p.instead ? p.intent : o.intent, text, 'code', g.id); if (p.instead) r.said = p.instead; (r.error ? not : done).push(r); }
    try { W.tablefolkDesignate?.board?.release?.(g.id); const s = K()?.S(g); if (s) s.dz = null; } catch {}
    const cost = done.reduce((n, r) => n + (r.again ? 0 : r.cost || 0), 0), recs = done.map(r => r.rec).filter(Boolean);
    tell(g, ((done.length ? `${done.length > 1 ? `${['', '', 'Two', 'Three', 'Four'][done.length]} things, boss, all marked` : 'Marked, boss'}: ${done.map(r => r.text + (r.said ? ` (${r.said})` : '')).join('; and ')}.${cost ? ` ${cost} gold in all, paid as we claim it.` : ''}` : '') + not.map((r, i) => ` ${done.length || i ? 'But ' : "Can't, boss: "}${r.error}.`).join('')).trim(), recs.length ? [{ label: '↩ Take it back', run: () => { const t = recs.map(takeBack).reduce((n, q) => n + (q?.gold || 0), 0); tell(g, `Undone, boss, all of it${t ? `, and ${t} gold is back` : ''}.`); } }] : null);
    return { ...(done[0] || not[0]), made: done.flatMap(r => r.made || []), many: done.length };
  }
  // (one order after the other: a second line while the first is still read would not know what it had shown)
  let reading = Promise.resolve();
  function orderFrom(g, text) { const r = reading.then(() => orderFrom1(g, text)); reading = r.catch(() => {}); return r; }
  async function orderFrom1(g, text) {
    badge(g, '…'); const line = lineOf(text), open = pending.get(g.id)?.plans ? pending.get(g.id) : null;
    if (line.nag && !open) return standing(g, text, line.nag.kind);
    if (!open) pending.delete(g.id); if (!line.orders.some(o => o.sure) && line.maybe) lastMiss.set(g.id, line.likely); else lastMiss.delete(g.id);
    if (brainReads()) {
      const r = await askPlace(g, text, open && { cells: open.plans.flatMap(squaresOf), text: textOf(open.plans, placeMap(), open.ref) }).catch(e => { console.warn('[keeper] place', e); return null; });
      const real = r && !r.none && (r.plans.length || r.ask || !line.orders.some(o => o.sure));   // (no work, no question, though the words are a plain order: code reads it)
      if (real) {
        if (pending.get(g.id) && (r.plans.length || r.ask)) { talk.close(pending.get(g.id).line); pending.delete(g.id); show?.close(); }
        if (!r.plans.length) { if (!r.ask) return chatWith(g, text); const t = `${r.say ? r.say + ' ' : ''}${/[?]\s*$/.test(r.ask) ? r.ask : `I can't, boss: ${reason(r.ask).replace(/^[A-Z](?![A-Z])/, c => c.toLowerCase())}. Where else?`}`; tell(g, t); remember(g, text, t); return { asked: true, error: t, by: 'model' }; }
        const left = r.plans.filter(p => !p.cancel); if (left.length < r.plans.length && left.length) strike(r.plans.filter(p => p.cancel).flatMap(p => p.cancel.flatMap(m => m.d)));
        const why = !r.fits && (r.plans.find(p => p.why)?.why || r.faults?.[0]) || '';
        // (no place in the words: any free spot will do, and a first try that did not fit is nobody's business)
        const placed = open || mentionsPlace(text, r.map), any = !placed && left.length > 0 && left.every(p => p.room);
        if (left.length && !any && (why || placed)) return showOrder(g, text, { ...r, plans: left }, { by: 'model', say: r.say, why: /^the boss said/.test(why) ? 'I could not make it fit just as you said' : why });
        return putAll(g, text, r.plans, { by: 'model', ref: r.ref, say: r.say, not: any ? [] : r.faults || [] });
      }
      // (no answer from the model: timed out, no JSON. Code reads it below)
    }
    if (open) nextOne(g, open, line.orders.find(o => o.sure && o.intent)?.intent);
    { const sure = line.orders.filter(o => o.sure && o.intent); if (sure.length > 1) return doMany(g, text, sure); if (sure[0]?.intent.act === 'trap') return doOrder(g, text, sure[0].intent, 'code'); }
    { const w = wordsOf(text).intent; if (w?.act === 'cannot') { tell(g, w.say); note('moat', { what: w.what, custard: /custard/i.test(text), who: g.id }); return { error: w.say }; } }
    const here = mentor.unlocked('dig') ? hereOrder(g, text) : null;
    if (here?.error) { tell(g, `Where, boss? ${here.error.replace(/^./, c => c.toUpperCase())}.`); return here; }
    if (here) {
      const D = W.tablefolkDesignate;
      let d; try { d = D.add({ kind: 'dig', cells: here.cells, priority: 5, by: 'player', text: here.text, who: [g.id] }); } catch (e) { tell(g, `Can't, boss: ${e.message || e}.`); return { error: String(e) }; }
      // it drops what it was doing and takes this one now
      try { D.board?.release?.(g.id); const s = K()?.S(g); if (s) s.dz = null; } catch {}
      const rec = { ids: [d.id], kind: 'dig', cells: here.cells, text: here.text, who: g.id, at: performance.now() }; orders.push(rec);
      tell(g, pick(['Right here, boss. Picks out!', 'This wall it is, boss.', 'Digging right here, boss!', 'As you say: this rock goes.']), [{ label: '↩ Take it back', run: () => undo(g, rec) }]);
      W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'order', text, intent: { act: 'here' }, by: 'code', made: [d.id] } }));
      return { ...here, made: [d] };
    }
    // ("put it wherever it fits", right after an order that has its place)
    { const last = orders.at(-1), w = wordsOf(text); if (ANYWHERE.test(text) && !w.intent && !w.known?.kind) { const t = last && performance.now() - last.at < 90000 ? `It has its place already, boss: ${last.text}. Say "take it back" and I'll look for another.` : 'Gladly, boss. Put what wherever it fits?'; tell(g, t); return { talk: true, line: t }; } }
    const r = await readOrder(text);
    if (!r.work) return line.maybe ? offer(g, text, line.likely) : chatWith(g, text);
    if (!r.intent && !r.said && !r.known?.kind && r.why !== 'to' && (line.likely || lessonWork())) return offer(g, text, line.likely);
    if (!r.intent || r.why === 'where' && r.said) return askBack(g, text, r);
    // (a room named in the words, and a guess at something else: the room is what is offered)
    if (!r.sure) return propose(g, text, line.likely?.act === 'room' && r.by !== 'code' && r.intent.kind !== line.likely.kind ? line.likely : r.intent, r.by);
    return doOrder(g, text, r.intent, r.by);
  }
  // words that name a place or a size, read by the rules: shown first. -> null when they name none, or nothing could be planned
  function placed(g, text, intents) {
    if (!mentionsPlace(text, planMap()) || intents.some(i => i.error || planned(i).error && !planned(i).instead)) return null;
    const map = placeMap(), r = rulesOrder({ text, map, intents }); if (!r.plans.length) return null;
    if (r.plans.length === 1 && r.plans[0].room && already(r.plans[0].room.kind, r.plans[0].room.cells)) return null;
    for (const p of r.plans) if (p.intent?.act === 'tunnel') p.to ||= placeName(p.intent.to, map.places.find(q => q.id === p.intent.to)?.kind); else if (p.intent?.act === 'gold') { p.gold ||= p.dig.filter(c => map.isVein(c.x, c.z)); if (!p.gold.length) delete p.gold; }
    return showOrder(g, text, { ...r, map }, { by: 'code', why: r.fits ? '' : r.plans.find(p => p.why)?.why || r.notes.at(-1) || 'I could not make it fit just as you said' });
  }
  // it is done, and only then said: the marks are made first, the words come from them
  const digWhat = text => { const m = /\b(?:dig|build|make|carve|put|excavate|hollow)(?: out)? (?:me |us |out )*(?:a|an) ((?:[a-z-]+ ){0,2}?[a-z-]+)(?= (?:in|on|at|by|near|next|beside|under|above|below|behind|between|to|from|for|with|of|out|through|right|just|north|south|east|west)\b|\s*[,.!?]|$)/i.exec(String(text)), x = m?.[1].toLowerCase(); return !x || kindIn(x) || /\b(?:holes?|pits?|rooms?|space|tunnels?|corridors?|passages?|paths?|ways?|caves?|caverns?|halls?|chambers?|squares?|gaps?|doors?|doorway|openings?|areas?|bits?|lot|little|trenche?s?|shafts?|roads?|route|connection|link|line|row|spot|place|nook|alcove|block|rectangle|gold|rock|veins?|traps?|big|small|wide|long|short ?cut|stairs?)\b/.test(x) ? '' : x; };
  function doOrder(g, text, intent, by) {
    // ("dig that shiny stuff out", the furnace not named, while the question is about the gold in the east: that gold)
    if (intent.act === 'gold' && !intent.side && intent.near === 'heart' && mentor.lesson?.()?.id === 'gold' && !/furnace|stove|heart|north|south|west|left/i.test(text)) intent = lessonWork() || intent;
    // ("dig me a sauna next to the library" was nine squares of plain rock and "As you say, boss")
    if (intent.act === 'dig' && by !== 'click') { const x = digWhat(text); if (x) return propose(g, text, intent, by, '', `${/^[aeiou]/.test(x) ? 'An' : 'A'} ${x}, boss? None of us has ever built one. We can dig the hole, and you can call it what you like.`); }
    meant = { intent, at: performance.now() }; { const r = placed(g, text, [intent]); if (r) return r; } const near = planned(intent); if (near.instead) return propose(g, text, near.intent, by, near.instead);   // (not what was asked for: said first, and nothing is marked before a yes)
    const r = carryOut(intent, text, by, g.id);
    if (r.needs) return offer(g, text, intent);
    if (r.error) { tell(g, /^the Headmaster/.test(r.error) ? `Not yet, boss: ${r.error}.` : `Can't, boss: ${r.error}.`); if (intent.act === 'room' && ROOM[intent.kind] && mentor.unlocked(intent.kind)) pending.set(g.id, { intent: null, text, by, at: gm(), known: { kind: intent.kind }, want: 'near' }); return r; }
    // the kobold told drops its old work for the order (it ran around to another room's digging, 2026-12-14)
    try { W.tablefolkDesignate?.board?.release?.(g.id); const s = K()?.S(g); if (s) s.dz = null; } catch {}
    if (r.again) { for (const d of r.made || []) d.priority = 5; tell(g, `${nameOf(r.made[0]).replace(/^\w/, c => c.toUpperCase())} is marked already, boss. ${truly(r.made[0], g)}`); return r; }
    // (what was still being asked about is off the map now: an old proposal glowed on beside the new work, 2026-12-20)
    { const q = pending.get(g.id); if (q) { pending.delete(g.id); if (shown?.p === q) { shown = null; show?.close(); } if (q.line) talk.close(q.line); } }
    const t = r.text || 'the work', short = r.trap ? R.traps() ? '' : ' The workshop has none ready: it goes down as soon as one is made.' : r.cost && api.resource('gold') < r.cost ? ` You have ${Math.floor(api.resource('gold'))}: we claim a square whenever there is gold for it.` : '';
    // ("we are on it" only when somebody can be)
    const idle = r.made?.[0] && r.made.every(d => whyIdle(d)) ? whyIdle(r.made[0]) : '', sayNo = idle && !short && !/workshop|on the crane/.test(idle) ? ` Nobody can start yet: ${idle}.` : '';
    tell(g, fill(idle ? 'Marked, boss: {t}.' : pick(ORDER_OK), { t, T: t.replace(/^\w/, c => c.toUpperCase()) }) + costLine(r) + short + sayNo, [{ label: '↩ Take it back', run: () => undo(g, r.rec) }]); showWork(r.rec?.cells);
    return r;
  }
  // the view goes to the work that was marked when it is out of sight or behind a card (a tunnel nobody saw looked like nothing done)
  function showWork(cells) {
    if (!cells?.length || heroes().length) return; const X = cells.map(q => q.x), Z = cells.map(q => q.z), c = { x: (Math.min(...X) + Math.max(...X)) / 2, z: (Math.min(...Z) + Math.max(...Z)) / 2 }; let seen = true;
    for (const q of [c, { x: Math.min(...X), z: Math.min(...Z) }, { x: Math.max(...X), z: Math.min(...Z) }, { x: Math.min(...X), z: Math.max(...Z) }, { x: Math.max(...X), z: Math.max(...Z) }]) seen = seen && inSight(q);
    if (!seen) glide(c.x, c.z + 1, 900, true);
  }
  function inSight(c, top = 130) {
    let seen = true; try { const S = api.scene, E = S.getEngine(), B3 = BAB(), vp = S.activeCamera.viewport.toGlobal(E.getRenderWidth(), E.getRenderHeight()), box = E.getRenderingCanvas().getBoundingClientRect(), k = box.width / E.getRenderWidth();
      const p = B3.Vector3.Project(new B3.Vector3(c.x, 1, c.z), B3.Matrix.IdentityReadOnly, S.getTransformMatrix(), vp), x = box.left + p.x * k, y = box.top + p.y * k; seen = x > 40 && x < innerWidth - 40 && y > top && y < innerHeight - 90 && !['chatDock', 'kMentor', 'kHire', 'tfPickBar'].some(id => { const el = document.getElementById(id); if (!el) return false; return [el, ...el.children].some(q => { const b = q.getBoundingClientRect(); return b.width && b.width < innerWidth * .8 && x > b.left - 20 && x < b.right + 20 && y > b.top - 20 && y < b.bottom + 20; }); }); } catch {} return seen;
  }
  // not sure of the words: it says what it made of them and what that costs, and waits for a yes
  const pending = new Map();   // kobold id -> { intent, text, by, known, at, line }
  function propose(g, text, intent, by, instead = '', lead = '') {
    const r = planned(intent); instead ||= r.instead || ''; if (r.instead) intent = r.intent; if (r.error) { tell(g, /^the Headmaster/.test(r.error) ? `Not yet, boss: ${r.error}.` : `Can't, boss: ${r.error}.`); return r; }
    if (intent.act === 'room' && already(intent.kind, r.room.cells)) { const d = already(intent.kind, r.room.cells); tell(g, `${nameOf(d).replace(/^\w/, c => c.toUpperCase())} is marked already, boss. ${truly(d, g)}`); return r; }
    const p = { intent, text, by, at: gm(), known: { kind: intent.kind, near: intent.near || intent.to } };
    p.line = tell(g, instead ? `I'll say it now, boss: ${instead}. What fits is ${r.text}${intent.kind === 'lair' ? `, about ${bedsIn(r.room.cells.length)} beds` : ''}${r.cost ? `, for ${r.cost} gold` : ''}. Shall we?` : lead ? `${lead} Shall we ${/^dig/.test(r.text) ? '' : r.trap ? 'set ' : 'build '}${r.text}${r.cost ? `, for ${r.cost} gold` : ''}?` : `You want ${/^dig/.test(r.text) ? 'us to ' : /^(a|an) /.test(r.text) ? '' : 'a '}${r.text}${r.cost ? `, for ${r.cost} gold` : ''}? Shall we?`, [{ label: 'Yes, do it', run: () => accept(g, p, 'click') }, { label: 'No', run: () => drop1(g, p) }]);
p.plans = [{ ...r, intent }]; p.fits = false; p.ref = intent.near || null; stand(g, p);
    return { ...r, asked: true, intent, by };
  }
  const NEVER_MIND = ['Never happened, boss. Say it another way?', 'Right, boss: we leave it. What did you want?'];
  const listed = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' or ' + a.at(-1);
  // what it did not understand, as a question that can be answered in a word
  function questionBack(r) {
    const pl = planMap().places, known = listed([...new Set(pl.filter(p => !ROOM_LABEL[p.kind] && p.kind !== 'spot').map(p => 'the ' + placeName(p.id, p.kind)))]), kinds = listed(ROOM_KINDS.filter(k => mentor.unlocked(k)).map(k => `a ${ROOM[k].label}`)), k = r.known?.kind;
    if (r.why === 'where' && r.said) return { text: `I don't know ${/^(the|a|my|your) /.test(r.said) ? '' : 'the '}"${r.said}" down here, boss. ${k ? `Where do you want the ${ROOM[k]?.label || k}` : 'Where do you mean'}: by ${known}?`, want: 'near' };
    if (r.why === 'where') return { text: `Where shall we dig, boss? By ${known}, or click the rock with ▦ Mark.`, want: 'near' };
    if (r.why === 'to') return { text: `A tunnel to where, boss? I know ${known}.`, want: 'to' };
    if (k) return { text: `A ${ROOM[k]?.label || k}, boss? Where: by ${known}?`, want: 'near' };
    return { text: `I'm not sure what you want built, boss. ${kinds ? `I know how to make ${kinds}, and to` : 'I know how to'} dig: which, and where?`, want: 'what' };
  }
  function askBack(g, text, r) {
    const q = questionBack(r); tell(g, q.text);
    pending.set(g.id, { intent: null, text, by: r.by, at: gm(), known: r.known || {}, want: q.want, tunnel: r.why === 'to' }); return { asked: true, error: q.text };
  }
  // the answer to a kobold's question: yes, no, a place, a room. -> true when it was one
  function answered(g, text) {
    const p = pending.get(g.id); if (!p) return false;
    if (gm() - p.at > 240) { pending.delete(g.id); return false; }
    const t = String(text).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim(), yes = /^(yes|yeah|yep|yup|ya|aye|ok|okay|sure|fine|do it|go on|go ahead|go for it|please|please do|correct|right|exactly|that'?s (it|right)|perfect|good|great|y|of course|absolutely|definitely|make it so)\b/.test(t), no = /^(no|nope|nah|never ?mind|not? that|stop|forget it|cancel|don'?t|wrong|n)\b/.test(t);
    const w = wordsOf(text), full = w.sure && w.intent;
    if (p.plans) {
      const map = placeMap(), i = Math.max(0, p.plans.length > 1 ? p.plans.findIndex(q => q.room && q.room.kind === kindIn(t)) : 0), s = brainReads() && t.split(' ').length > 8 ? null : shift(p.plans[i], text, map, p.ref);
      if (s?.plan) { p.plans[i] = { ...s.plan, intent: p.plans[i].intent }; p.fits = true; p.at = gm(); show?.refresh(); saidMoved(g, p, yes ? 'Like this' : 'Moved'); if (shown?.p !== p) stand(g, p); return true; }
      if (s?.error) { p.at = gm(); tell(g, `Not that way, boss: ${reason(s.error).toLowerCase()}. It stays where it is shown.`); show?.refresh(); return true; }
      if (yes && t.split(' ').length < 7 && !full) { accept(g, p); return true; } if (no && t.split(' ').length < 4) { drop1(g, p); return true; }
      if (brainReads()) return false;   // (it stays, and the model hears what stands there)
    }
    if (p.run) { const q = p.about && /\?/.test(text) && kindIn(text); if (q) { tell(g, `${q === p.about ? `Yes, boss: that is the ${ROOM[q].label}${q === 'prison' ? ', where the prisoners sit' : ''}.` : `No, boss: that is the ${ROOM[p.about].label}.`} Shall we still take it down?`); p.at = gm(); return true; }
      if (!yes && /\b(?:no|keep (?:it|them|that)|leave (?:it|them|that)|don'?t|stop|wait)\b/.test(t) && t.split(' ').length < 12) { pending.delete(g.id); talk.close(p.line); tell(g, p.about ? `The ${ROOM[p.about].label} stays, boss. Nothing was touched.` : pick(NEVER_MIND)); return true; } if (yes) { pending.delete(g.id); talk.close(p.line); p.run(); return true; } if (no && t.split(' ').length < 5) { pending.delete(g.id); talk.close(p.line); tell(g, pick(NEVER_MIND)); return true; } pending.delete(g.id); talk.close(p.line); return false; }
    if (p.intent && !p.plans && yes && t.split(' ').length < 7 && !(full && w.intent.act === 'room' && w.intent.kind !== p.intent.kind)) { pending.delete(g.id); talk.close(p.line); doOrder(g, p.text, p.intent, p.by); return true; }
    if (full) { nextOne(g, p, w.intent); return false; }   // (a whole new order)
    if (no && t.split(' ').length < 4) { pending.delete(g.id); talk.close(p.line); tell(g, pick(NEVER_MIND)); return true; }
    // ("all the gold you can find near the furnace" is work of its own, not where the treasury goes)
    if (p.intent?.act !== 'gold' && /\bgold\b/.test(t) && /\b(?:all|any|more|find|get|fetch|seams?|veins?)\b/.test(t) && !/\b(?:treasur\w*|keep|store|put|for (?:the|my|our))\b/.test(t)) { pending.delete(g.id); talk.close(p.line); doOrder(g, text, w.intent?.act === 'gold' ? w.intent : { act: 'gold', near: nearIn(text, planMap().places) || 'heart', side: null }, 'code'); return true; }
    // a place or a kind alone completes what was said before
    const near = w.known?.near || nearIn(text, planMap().places), kind = w.known?.kind || kindIn(text);
    if (!near && p.known.kind && ANYWHERE.test(t)) { pending.delete(g.id); talk.close(p.line); doOrder(g, p.text + ' / ' + text, { act: 'room', kind: p.known.kind, w: p.intent?.w || 3, h: p.intent?.h || 3, near: null, side: null }, 'code'); return true; }
    if (!near && !kind || t.split(' ').length > 9) return false;
    const k = kind || p.known.kind, at = near || p.known.near, was = p.intent;
    let i = null;
    if (p.tunnel || was?.act === 'tunnel') i = near ? { act: 'tunnel', to: near } : null;
    else if (k) i = { act: 'room', kind: k, w: was?.w || 3, h: was?.h || 3, near: at || null, side: near ? null : was?.side || null };
    else if (near && !was && p.want === 'what') { pending.set(g.id, { ...p, known: { ...p.known, near }, at: gm() }); tell(g, `By the ${placeName(near, planMap().places.find(q => q.id === near)?.kind)}, right. And what is it to be: ${listed(ROOM_KINDS.filter(k => mentor.unlocked(k)).map(k => `a ${ROOM[k].label}`).concat('just a hole'))}?`); return true; }
    else if (near) i = was?.act === 'gold' ? { ...was, near } : { act: 'dig', near, side: null, w: 3, h: 3 };
    if (!i) return false;
    pending.delete(g.id); talk.close(p.line);
    if (i.act === 'room' && !at && !p.intent && p.want !== 'what') { askBack(g, p.text, { known: { kind: k }, why: 'what' }); return true; }
    doOrder(g, p.text + ' / ' + text, i, 'code'); return true;
  }
  // ---- taken back, put first, meant otherwise (keeper-change.js reads it). Done first, said from what was done
  function refund(d) { let gold = 0; for (const c of d.cells) { const k = key(c.x, c.z); if (d.kind !== 'dig' && d.kind !== 'trap' && c.st === 'done' && !roomOf(c.x, c.z)) { gold += spent.get(k) || 0; spent.delete(k); W.setPaint?.([{ x: c.x, z: c.z, mat: 'dirt', tint: '#5a4a3a' }]); } } if (gold) deposit(gold); return gold; }
  const isGold = d => d.kind === 'dig' && !followUps.some(f => f.dig === d.id) && (d.cells.some(c => veins.has(key(c.x, c.z))) || /gold/.test(d.text || ''));
  function matching(t) {
    const all = marks().filter(d => d.by === 'player'), ids = followUps.filter(f => f.room.kind === t.kind).map(f => f.dig);
    if (t.what === 'all') return all; if (t.what === 'trap') return all.filter(d => d.kind === 'trap'); if (t.what === 'room') return all.filter(d => d.kind === t.kind || ids.includes(d.id));
    let hit = all.filter(t.what === 'gold' ? isGold : d => d.kind === 'dig');
    if (hit.length > 1 && (t.near || t.side)) { const p = planOrder({ act: 'gold', near: t.near || 'heart', side: t.side }, planMap()), a = t.near && placeNamed(t.near), one = hit.filter(d => (p.dig || []).some(c => d.cells.some(q => q.x === c.x && q.z === c.z))); if (one.length) hit = one; else if (a) { const c = centre(a); hit = hit.sort((x, y) => Math.min(...x.cells.map(q => dist(q, c))) - Math.min(...y.cells.map(q => dist(q, c)))).slice(0, 1); } }
    return hit;
  }
  function strike(list) {
    let gold = 0; const names = []; for (const d of list) { keepOff(d); names.push(nameOf(d)); gold += refund(d); for (let i = followUps.length - 1; i >= 0; i--) if (followUps[i].dig === d.id) followUps.splice(i, 1); W.tablefolkDesignate.cancel(d.id); for (let i = orders.length - 1; i >= 0; i--) if (orders[i].ids.includes(d.id)) orders.splice(i, 1); }
    if (gold) { piles(); drawFloor(); } if (names.length) refundSaid = { gold, names: [...new Set(names)], at: performance.now() }; return { gold, names: [...new Set(names)] };
  }
  const listing = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1), Cap = t => t.replace(/^\w/, c => c.toUpperCase());
  const markList = () => { const m = marks().filter(d => d.by === 'player').slice(-4); return m.length ? m.map(d => ({ label: `✕ ${Cap(nameOf(d).replace(/^the /, ''))}`, d })) : []; };
  const offButtons = g => markList().map(({ label, d }) => ({ label, run: () => { const r = strike([d]); tell(g, `${Cap(listing(r.names))}: off the list, boss${r.gold ? `, and ${r.gold} gold is back` : ''}.`); } }));
  // a room that stands is taken down only after a yes
  function takeDown(g, kind, lead = '') {
    const rs = roomsOf(kind), r = rs.at(-1); if (!r) return null; const back = r.cells.reduce((n, c) => n + (spent.get(key(c.x, c.z)) ?? (COST[kind] || 0)), 0), run = () => { pending.delete(g.id); const id = r.id; if (!R.rooms().some(q => q.id === id)) return tell(g, 'It is gone already, boss.'); const gold = unmake(id); if (gold) deposit(gold); tell(g, `Down it came, boss: the ${ROOM[kind].label} is gone${gold ? `, and ${gold} gold is back` : ''}.`); };
    const p = { intent: null, text: '', by: 'code', at: gm(), known: {}, run, about: kind }; p.line = tell(g, `${lead}${lead ? 'It' : `The ${ROOM[kind].label}`} stands already, boss. Shall we take it down? ${r.cells.length} squares, ${back} gold back.`, [{ label: 'Yes, take it down', run }, { label: 'No', run: () => { pending.delete(g.id); tell(g, pick(NEVER_MIND)); } }]); pending.set(g.id, p); return p;
  }
  // "just Snag on it, the others can finish the library"
  function handsMany(g, list) {
    const out = []; let first = null;
    for (const h of list) {
      if (h.again && !matching(h.on).length) { const k = struckOff.length; if (!again(g, h.on, true) || struckOff.length === k) return false; }
      const m = h.on.what === 'last' ? first || marks().filter(d => d.by === 'player').at(-1) : matching(h.on)[0]; if (!m) return false; first ||= m;
      const byName = kobolds().find(k => !k.defeated && k.id.replace(/\d+$/, '') === h.who), rest = /^(?:the |all|every|you lot)/.test(h.who) ? hands().filter(k => !out.some(o => o.ids.includes(k.id))) : byName && hands().includes(byName) ? [byName] : h.who === 'you' ? [g] : []; if (!rest.length) return false;
      if (h.only || list.length > 1) m.who = rest.map(k => k.id); const took = rest.filter(k => at(m).includes(k) || setTo(m, k)); out.push({ m, ids: rest.map(k => k.id), took });
    }
    tell(g, `${out.map(o => `${Cap(listing(o.ids.map(i => i === g.id ? 'I' : title(byId(i)))))}: ${nameOf(o.m)}`).join('. ')}. As you say, boss.`); return true;
  }
  // what was struck off, kept for ten minutes: "finish it then" puts it back where it was, as far as it had got
  const struckOff = [];
  const keepOff = d => { const f = followUps.find(f => f.dig === d.id); struckOff.push({ kind: f ? f.room.kind : d.kind, dig: d.kind === 'dig' ? d.cells.map(c => ({ x: c.x, z: c.z })) : [], cells: f ? f.room.cells : d.kind === 'dig' ? [] : d.cells.map(c => ({ x: c.x, z: c.z })), text: f?.text || d.text || nameOf(d), name: nameOf(d), gold: isGold(d), at: performance.now() }); if (struckOff.length > 6) struckOff.shift(); };
  function again(g, t, quiet = false, except = null) {
    if (t.what === 'all') { const left = except ? struckOff.filter(q => except.what === 'room' ? q.kind === except.kind : except.what === 'gold' ? q.gold : q.kind === except.what) : []; for (const q of left) struckOff.splice(struckOff.indexOf(q), 1); const n = struckOff.length, back = []; for (let k = 0; k < n; k++) { const q = struckOff.at(-1); if (q && again(g, { what: 'last' }, true)) back.push(q.name); else break; } if (!back.length) return false; tell(g, `Back to it, boss: ${listing(back)} ${back.length > 1 ? 'are' : 'is'} on the list again.${left.length ? ` Not ${listing(left.map(q => q.name))}: that waits until you say.` : ''}`); struckOff.unshift(...left); return true; }
    for (let i = struckOff.length - 1; i >= 0; i--) if (performance.now() - struckOff[i].at > 600000) struckOff.splice(i, 1);
    const i = struckOff.findLastIndex(q => t.what === 'last' || t.what === 'all' || (t.what === 'room' ? q.kind === t.kind : t.what === 'gold' ? q.gold : q.kind === t.what)); if (i < 0) return false;
    const q = struckOff.splice(i, 1)[0], D = W.tablefolkDesignate, dig = q.dig.filter(c => isRock(c.x, c.z)), cells = q.cells.filter(c => !roomOf(c.x, c.z)), made = [];
    if (dig.length) made.push(D.add({ kind: 'dig', cells: dig, priority: 4, by: 'player', text: q.cells.length ? `dig out the ${ROOM[q.kind].label}` : q.text }));
    if (cells.length) { if (dig.length) followUps.push({ dig: made[0].id, room: { kind: q.kind, cells }, text: q.text }); else made.push(D.add({ kind: q.kind, cells, priority: 4, by: 'player', text: q.text })); }
    if (!made.filter(Boolean).length) return false;
    const rec = { ids: made.map(d => d.id), kind: q.cells.length ? q.kind : 'dig', cells: q.cells.length ? cells : dig, text: q.text, who: g.id, at: performance.now(), intent: q.cells.length ? { act: 'room', kind: q.kind, w: 3, h: 3, near: null, side: null } : { act: 'gold', near: 'heart', side: null } }; orders.push(rec); try { board()?.release(g.id); } catch {}
    if (quiet) return true; tell(g, `${Cap(q.name)} is back on the list, boss, where it was.${COST[q.kind] ? ` ${COST[q.kind] * cells.length} gold, paid as we claim it.` : ''}`, [{ label: '↩ Take it back', run: () => undo(g, rec) }]); return true;
  }
  // "put Mook on the gold"
  function handOver(g, h) {
    const m = matching(h.on)[0], n = h.who, byName = kobolds().find(k => !k.defeated && k.id.replace(/\d+$/, '') === n), him = /^(?:him|her|them|it|that one|this one)$/.test(n) ? byId(spokenOf) : null, team = n === 'all' ? hands() : [byName || him || (n === 'you' ? g : null) || (/^(?:some|one|two|the|you)/.test(n) ? hands().find(k => k !== g && !at(m || {cells: []}).includes(k)) : null)].filter(Boolean);
    if (!m) { if (h.on.what === 'room' && roomsOf(h.on.kind).length) { tell(g, `The ${ROOM[h.on.kind].label} is finished, boss. ${marks().length ? `What is left: ${listing(marks().slice(0, 3).map(nameOf))}.` : 'Nothing else is marked.'}`); return true; } const n = struckOff.length; if (n && again(g, h.on, true) && struckOff.length < n) return matching(h.on).length ? handOver(g, h) : false; return false; }
    if (!team.length) { tell(g, `${byName === undefined && !/^(?:him|her|them|it)/.test(n) ? `There is no ${title(n)} here, boss` : 'Who, boss? Say a name'}: ${listing(hands().map(k => title(k)))}.`); return true; }
    const off = team.filter(k => !hands().includes(k)), ok = team.filter(k => hands().includes(k) && (at(m).includes(k) || setTo(m, k))), why = whyIdle(m);
    tell(g, ok.length ? `${listing(ok.map(k => k === g ? 'I' : title(k)))} ${ok.length > 1 || ok[0] === g ? 'go' : 'goes'} to ${nameOf(m)} now, boss.` : off.length ? `${Cap(title(off[0]))} cannot, boss: ${held.includes(off[0]) ? 'you have them on the crane' : 'they are not fit for it'}.` : `There is no room for another at ${nameOf(m)}, boss${why ? `: ${why}` : `: ${listing(at(m).map(k => title(k)))} ${at(m).length > 1 ? 'are' : 'is'} at it`}.`); return true;
  }
  let spokenOf = null, refundSaid = null, struckAt = -1e9;   // the kobold named last ("put him on the gold") · what came back for what was struck off
  // -> true when the words changed something, or were answered
  function change(g, text, c) {
    if (c.hands) return handOver(g, c.hands); if (c.again) return again(g, c.again, false, c.except); if (c.resize) return resize(g, text, c.resize); if (c.move) return moveRoom(g, text, c.move);
    if (c.more) { doOrder(g, text, c.more, 'code'); return true; }
    if (c.back) { const o = orders.at(-1), w = o?.before; if (!w) return false; takeBack(o); const r = carryOut(w.intent, text, 'code', g.id, w.cells); tell(g, r.error ? `Can't put it back, boss: ${r.error}.` : `Back where it was, boss: ${r.text}.${r.cost ? ` ${r.cost} gold.` : ''}`); return true; }
    if (!orders.length && !pending.get(g.id) && (c.fix || c.ask || c.both)) return false;
    const asked = pending.get(g.id), open = asked?.intent && gm() - asked.at < 240 ? asked : null;
    if (c.fix && meant && (!orders.length || meant.at > orders.at(-1).at) && !open) { const i = { ...c.fix }; delete i.other; doOrder(g, text, i, 'code'); return true; }
    if (open) { if (c.ask) { pending.delete(g.id); talk.close(open.line); tell(g, pick(NEVER_MIND)); return true; } if (c.fix) { pending.delete(g.id); talk.close(open.line); const i = { ...c.fix }; if (i.other) { const p = planned(open.intent); i.avoid = p.room?.cells || p.dig || []; const a = i.near && placeNamed(i.near), q = i.avoid.length && a && { x: i.avoid.reduce((n, c) => n + c.x, 0) / i.avoid.length - centre(a).x, z: i.avoid.reduce((n, c) => n + c.z, 0) / i.avoid.length - centre(a).z }; if (q && !i.side && /\bside\b|\bopposite\b/i.test(text)) i.side = Math.abs(q.x) > Math.abs(q.z) ? q.x < 0 ? 'w' : 'e' : q.z < 0 ? 's' : 'n'; delete i.other; } doOrder(g, text, i, 'code'); return true; } }
    const old = orders.at(-1), out = []; if (asked?.line) talk.close(asked.line); pending.delete(g.id);
    if (c.both) { const i = { ...(old.was || old.intent) }, av = old.was ? [] : old.cells.slice(); let r = null; for (const q of old.was ? [i] : [{ ...i, avoid: av, side: i.side ? { n: 's', s: 'n', e: 'w', w: 'e' }[i.side] : null }, { ...i, avoid: av, side: null }, { ...i, avoid: av, side: null, near: 'heart' }]) { r = carryOut(q, text, 'code', g.id); if (!r.error && !r.again) break; } tell(g, r.error ? `There is no other one, boss: ${r.error}.` : `Both, then, boss. Also marked: ${r.text}.${r.cost ? ` ${r.cost} gold.` : ''}`, r.rec ? [{ label: '↩ Take it back', run: () => undo(g, r.rec) }] : null); return true; }
    if (c.unknown) { const b = offButtons(g); tell(g, b.length ? `Call off what, boss? I do not know "${c.unknown}". This is what is marked:` : `There is nothing marked to call off, boss.`, b.length ? b : null); return true; }
    if (c.ask) { tell(g, `What is wrong with it, boss: the place, the size, or all of it? (${old.text})`, [{ label: '↩ Take it back', run: () => undo(g, old) }]); return true; }
    if (c.fix) {
      const i = { ...c.fix }; if (i.other) { i.avoid = old.cells.slice(); delete i.other; const a = i.act === 'room' && i.near && placeNamed(i.near); if (a && !i.side && /\bside\b|\bopposite\b/i.test(text)) { const p = centre(a), xs = old.cells.map(c => c.x), zs = old.cells.map(c => c.z), dx = (Math.min(...xs) + Math.max(...xs)) / 2 - p.x, dz = (Math.min(...zs) + Math.max(...zs)) / 2 - p.z; i.side = Math.abs(dx) > Math.abs(dz) ? dx < 0 ? 'w' : 'e' : dz < 0 ? 's' : 'n'; } }   // (the other side of its landmark; east is -x)
      if (i.act === 'room' && i.kind === old.kind && old.kind === i.kind && (i.w !== old.intent?.w || i.h !== old.intent?.h) && !i.avoid && i.near === old.intent?.near && i.side === old.intent?.side && !i.corner === !old.intent?.corner && (matching({ what: 'room', kind: i.kind }).length)) return resize(g, text, { kind: i.kind, w: i.w, h: i.h });
      // ("not next to the gold! put it in the far east corner of the cave": a place in words, read against the map like any other, and shown;
      // it went beside the front gate, 2026-12-20)
      if (i.act === 'room' && !i.avoid && mentionsPlace(text, planMap())) { const r = rulesOrder({ text, map: placeMap() }); if (r.plans.length === 1 && r.plans[0].room?.kind === i.kind) { const t = takeBack(old); showOrder(g, text, { ...r, map: placeMap() }, { by: 'code', say: `Not that one, then${t?.gold ? ` (${t.gold} gold is back)` : ''}.`, why: r.fits ? '' : r.plans[0].why || r.notes.at(-1) || 'I could not make it fit just as you said' }); return true; } }
      let p = planned(i); if (p.error && c.fix.other) for (const q of [{ ...i, side: i.side ? { n: 's', s: 'n', e: 'w', w: 'e' }[i.side] : null }, { ...i, side: null }, { ...i, side: null, near: 'heart' }]) { const z = planned(q); if (!z.error) { Object.assign(i, q); p = z; break; } }   // ("east of the furnace", "no, the other one": there is none to the east; the one to the west)
      const go = () => { const t = takeBack(old), r = carryOut(i.act === 'room' && p.instead ? p.intent : i, text, 'code', g.id); if (r.rec) { r.rec.was = old.intent; r.rec.before = { intent: old.intent, cells: old.cells }; } if (r.error) return tell(g, `That one is off, boss, but I can't do the other: ${r.error}.`); try { board()?.release(g.id); const s = K()?.S(g); if (s) s.dz = null; } catch {} tell(g, `Right, boss. Not that one${t?.gold ? ` (${t.gold} gold is back)` : ''}: ${r.text}.${r.cost ? ` ${r.cost} gold.` : ''}`, [{ label: '↩ Take it back', run: () => undo(g, r.rec) }]); };
      if (p.error) { tell(g, `Can't, boss: ${p.error}. ${Cap(old.text)} stays marked.`, [{ label: '↩ Take that back', run: () => undo(g, old) }]); return true; }
      if (p.instead) { const q = { intent: null, text, by: 'code', at: gm(), known: {}, run: go }; q.line = tell(g, `I'll say it now, boss: ${p.instead}. What fits is ${p.text}. Shall we do that instead?`, [{ label: 'Yes, do it', run: () => { pending.delete(g.id); go(); } }, { label: 'No', run: () => { pending.delete(g.id); tell(g, pick(NEVER_MIND)); } }]); pending.set(g.id, q); return true; }
      go(); return true;
    }
    // (an order in the same breath: read before anything goes, done after)
    const named = c.first?.kind || c.off.find(t => t.kind)?.kind, its = t => named ? t.replace(/\b(next to|beside|by|near|behind|opposite|(?:north|south|east|west|left|right) of) (?:it|that|them)\b/g, `$1 the ${ROOM[named].label}`) : t;
    const toHand = c.rest && (c.off.length || c.down.length) ? changeIn(c.rest, g)?.hands : null, order = toHand ? '' : its([c.firstOrder, c.rest].filter(Boolean).join('. ')), L = order ? lineOf(order) : null, sure = (L?.orders || []).filter(o => o.sure && o.intent && !o.intent.error);
    if (!sure.length && /\b(?:that|the same|its) (?:spot|place)\b/i.test(order) && (L?.orders || []).length === 1 && L.orders[0].intent?.act === 'room' && !L.orders[0].intent.error) sure.push(L.orders[0]);
    let gold = 0, names = []; const miss = [], spot = /\b(?:that|the same|its) (?:spot|place)\b|\bthere\b|\binstead\b/i.test(text) && c.off.find(t => t.what === 'room'), was = spot ? followUps.find(f => f.room.kind === spot.kind)?.room.cells || matching(spot)[0]?.cells.map(x => ({ x: x.x, z: x.z })) : null;
    const goldOnly = c.off.some(t => t.what === 'all') && (c.only?.what === 'gold' || sure.length === 1 && sure[0].intent.act === 'gold' && !sure[0].intent.side && (!sure[0].intent.near || sure[0].intent.near === 'heart')) ? matching({ what: 'gold' }) : [];
    if (goldOnly.length) { sure.length = 0; c.only = { what: 'gold' }; c.off = []; }
    for (const t of c.off) {
      if (t.what === 'last') { const r = old && performance.now() - old.at < 600000 ? takeBack(old) : null; if (r) { names.push(nameOf({ id: '', kind: old.kind, cells: old.cells })); gold += r.gold; } else miss.push('that'); continue; }
      const hit = matching(t); if (hit.length) { const r = strike(hit); gold += r.gold; names.push(...r.names); } else if (!t.soft) miss.push(t.what === 'room' ? ROOM[t.kind]?.label || t.kind : t.what === 'all' ? 'anything' : t.what === 'trap' ? 'trap' : t.what === 'gold' ? 'gold' : 'digging'), c.off.length === 1 && !order && t.what === 'room' && roomsOf(t.kind).length && (t.down = true);
    }
    for (const t of c.down) { if (t.what === 'last') { const r = old && takeBack(old); if (r) { names.push(old.text); gold += r.gold; } else miss.push('that'); } else { const hit = matching(t); if (hit.length) { const r = strike(hit); gold += r.gold; names.push(...r.names); } else if (t.what === 'room' && roomsOf(t.kind).length) { takeDown(g, t.kind); return true; } else miss.push(t.what === 'trap' ? 'trap' : ROOM[t.kind]?.label || 'that'); } }
    if (c.off.some(t => t.down)) { takeDown(g, c.off.find(t => t.down).kind); return true; }
    if (c.only) { const keep = matching(c.only), r = strike(marks().filter(d => d.by === 'player' && !keep.includes(d))); gold += r.gold; names.push(...r.names); if (!keep.length && !sure.length && c.only.what === 'gold') sure.push({ intent: { act: 'gold', near: c.only.near || 'heart', side: c.only.side || null } }); if (keep.length && !sure.some(o => o.intent.act !== 'gold')) { sure.length = 0; keep.forEach(d => { d.priority = 5; }); out.push(`Only ${nameOf(keep[0])} now. ${truly(keep[0], g)}`); } }
    if (c.first) { if (!matching(c.first).length && struckOff.length) again(g, c.first, true); const m = matching(c.first); if (m.length) { for (const d of marks()) if (d.by === 'player') d.priority = m.includes(d) ? 5 : Math.min(3, d.priority || 3); for (let i = sure.length - 1; i >= 0; i--) if (c.first.what === 'gold' ? sure[i].intent.act === 'gold' : sure[i].intent.kind === c.first.kind) sure.splice(i, 1); for (const h of hands()) if (board()?.claimOf(h.id) && !m.includes(board().claimOf(h.id).d)) { board().release(h.id); const s = K()?.S(h); if (s) s.dz = null; } out.push(`${Cap(nameOf(m[0]))} first, then the rest. ${truly(m[0], g)}`); } }
    names = [...new Set(names)]; const lead = [], hold = names.length && /\b(?:pause|hold|wait|for (?:now|a (?:sec|second|bit|moment|while|minute))|later)\b/i.test(text); if (names.length) lead.push(`${Cap(listing(names))}: off the list, boss${gold ? `, and ${gold} gold is back` : ''}.${hold ? ' Say "carry on", and we go back to it.' : ''}`); if (names.length) struckAt = performance.now();
    const nope = [...new Set(miss)], dug = (nope[0] === 'digging' || nope[0] === 'that') && orders.slice().reverse().find(o => o.kind === 'dig' && performance.now() - o.at < 600000 && !o.cells.some(c => isRock(c.x, c.z))); if (dug) lead.push('It is dug already, boss, and rock does not grow back.'); else if (nope.length) lead.push(nope[0] === 'that' || nope[0] === 'anything' ? 'There is nothing of that marked, boss.' : `There is no ${listing(nope)} marked, boss.`);
    const recs = [];
    // ("instead of the library, a workshop in that spot")
    if (was?.length && sure.length === 1 && sure[0].intent.act === 'room' && (!sure[0].intent.near || /\b(?:spot|place|there)\b/i.test(text)) && mentor.unlocked(sure[0].intent.kind)) { const rec = putThere(g, sure[0].intent, was, spot.kind); if (rec) { recs.push(rec); sure.length = 0; out.push(`Marked: ${rec.text}. ${(COST[rec.kind] || 0) * rec.cells.length} gold.`); } }
    for (const o of sure) { const p = planned(o.intent), r = p.error ? p : carryOut(p.instead ? p.intent : o.intent, text, 'code', g.id); if (r.error) out.push(`I can't do the rest: ${r.error}.`); else if (r.again) { r.made[0].priority = 5; out.push(`${Cap(nameOf(r.made[0]))} is marked. ${truly(r.made[0], g)}`); } else { recs.push(r.rec); if (c.first && recs.length === 1) r.made.forEach(d => { d.priority = 5; }); out.push(`Marked: ${r.text}${p.instead ? ` (${p.instead})` : ''}.${r.cost ? ` ${r.cost} gold.` : ''}`); } }
    if (c.rest && L && !recs.length && !c.only && L.maybe && !(L.orders || []).some(o => o.sure) && (lead.length || out.length)) out.push(`The rest I did not get, boss: "${c.rest.slice(0, 70)}". Say what, and where.`);
    if (c.first && !out.length && !order) out.push('Nothing like that is marked, boss. What shall it be, and where?');
    try { if (recs.length) { board()?.release(g.id); const s = K()?.S(g); if (s) s.dz = null; } } catch {}
    if (lead.length || out.length) tell(g, [...lead, ...out].join(' '), recs.length ? [{ label: '↩ Take it back', run: () => { recs.forEach(takeBack); tell(g, 'Undone, boss: the new marks are gone.'); } }] : null);
    if (toHand && handOver(g, toHand)) return true;
    if (!sure.length && !recs.length && L?.maybe && !c.only && !lead.length && !out.length) orderFrom(g, order).catch(e => console.warn('[keeper] order', e));
    else if (!lead.length && !out.length) return false;
    return true;
  }
  // another room on the squares of one that was struck off
  function putThere(g, intent, was, oldKind) {
    const D = W.tablefolkDesignate, cells = was.filter(q => !roomOf(q.x, q.z)), dig = cells.filter(q => isRock(q.x, q.z)), made = [], L = ROOM[intent.kind].label, t = `a ${L} where the ${ROOM[oldKind]?.label || 'other one'} was marked`; if (!cells.length) return null;
    if (dig.length) { made.push(D.add({ kind: 'dig', cells: dig, priority: 4, by: 'player', text: `dig out the ${L}` })); followUps.push({ dig: made[0].id, room: { kind: intent.kind, cells }, text: t }); } else made.push(D.add({ kind: intent.kind, cells, priority: 4, by: 'player', text: t }));
    const rec = { ids: made.map(d => d.id), kind: intent.kind, cells, text: t, who: g.id, at: performance.now(), intent: { ...intent } }; orders.push(rec); return rec;
  }
  // what was meant last, done or refused ("and one more where the corridor comes into the cave")
  let meant = null;
  // a room of another size where it is: the rectangle that keeps most of it
  function sized(cells, w, h, mine = []) {
    const has = (x, z) => cells.some(c => c.x === x && c.z === z), own = (x, z) => mine.some(c => c.x === x && c.z === z), taken = new Set(marks().flatMap(d => mine.length && d.cells.every(c => own(c.x, c.z)) ? [] : d.cells.map(c => key(c.x, c.z)))), m = planMap(), xs = cells.map(c => c.x), zs = cells.map(c => c.z); let best = null;
    for (const [a, b] of w === h ? [[w, h]] : [[w, h], [h, w]]) for (let x = Math.min(...xs) - a; x <= Math.max(...xs); x++) for (let z = Math.min(...zs) - b; z <= Math.max(...zs); z++) {
      const r = []; let keep = 0, rock = 0, ok = true; for (let i = 0; i < a && ok; i++) for (let j = 0; j < b; j++) { const q = { x: x + i, z: z + j }; if (has(q.x, q.z)) keep++; else if (m.isEdge(q.x, q.z) || taken.has(key(q.x, q.z)) || roomOf(q.x, q.z) || FIXED.some(id => inPlace(placeNamed(id), q.x, q.z))) { ok = false; break; } else if (isRock(q.x, q.z)) rock++; r.push(q); }
      if (ok && (!best || keep * 10 - rock > best.score)) best = { cells: r, score: keep * 10 - rock, keep };
    } return best && best.keep >= Math.min(cells.length, w * h) * .6 ? best.cells : null;
  }
  function resize(g, text, q) {
    const ds = matching({ what: 'room', kind: q.kind }), f = followUps.find(f => f.room.kind === q.kind), d = ds[0], room = !d && roomsOf(q.kind).at(-1), base = f ? f.room.cells : d ? d.cells.map(c => ({ x: c.x, z: c.z })) : room?.cells; if (!base) return false;
    const w0 = Math.max(...base.map(c => c.x)) - Math.min(...base.map(c => c.x)) + 1, h0 = Math.max(...base.map(c => c.z)) - Math.min(...base.map(c => c.z)) + 1, w = q.w || Math.max(2, Math.min(9, w0 + (q.up ? 1 : -1))), h = q.h || Math.max(2, Math.min(9, h0 + (q.up ? 1 : -1))), cells = sized(base, w, h, d ? d.cells : []), L = ROOM[q.kind].label;
    if (!cells) { tell(g, `The ${L} cannot be ${w}×${h} where it is, boss: there is no room round it. It stays ${w0}×${h0}.`); return true; }
    if (room && w * h < base.length) { tell(g, `The ${L} stands already, boss, ${w0}×${h0}. We cannot shrink it, only take it down.`); return true; }
    const left = cells.filter(c => !roomOf(c.x, c.z)), paid = new Map(d && d.kind !== 'dig' ? d.cells.filter(c => c.st === 'done').map(c => [key(c.x, c.z), spent.get(key(c.x, c.z)) || 0]) : []), back = ds.length ? strike(ds).gold : 0; struckOff.length = Math.max(0, struckOff.length - ds.length);
    const D = W.tablefolkDesignate, dig = left.filter(c => isRock(c.x, c.z)), made = []; if (!left.length) return false;
    if (dig.length) { made.push(D.add({ kind: 'dig', cells: dig, priority: 4, by: 'player', text: `dig out the ${L}` })); followUps.push({ dig: made[0].id, room: { kind: q.kind, cells: left }, text: `a ${w}×${h} ${L}` }); } else made.push(D.add({ kind: q.kind, cells: left, priority: 4, by: 'player', text: `a ${w}×${h} ${L}` }));
    const rec = { ids: made.map(x => x.id), kind: q.kind, cells: left, text: `a ${w}×${h} ${L}`, who: g.id, at: performance.now(), intent: { act: 'room', kind: q.kind, w, h, near: null, side: null } }; orders.push(rec); try { board()?.release(g.id); } catch {}
    tell(g, `The ${L}: ${w}×${h} now, in the same place, boss${dig.length ? `, ${dig.length} square${dig.length > 1 ? 's' : ''} to dig first` : ''}. ${(n => n < 0 ? `${-n} gold back.` : n ? `${n} gold more.` : 'No more gold for it.')((COST[q.kind] || 0) * left.length - back)}`, [{ label: '↩ Take it back', run: () => undo(g, rec) }]); return true;
  }
  // a room that stands cannot walk: the new one first, then the old one comes down by itself
  const moves = [];
  function moveRoom(g, text, i) {
    const r = roomsOf(i.kind).at(-1), L = ROOM[i.kind].label; if (!r) { const ds = matching({ what: 'room', kind: i.kind }); if (!ds.length) return false; const w = Math.round(Math.sqrt(ds[0].cells.length)); strike(ds); doOrder(g, text, { ...i, w, h: w }, 'code'); return true; }
    const w = Math.max(...r.cells.map(c => c.x)) - Math.min(...r.cells.map(c => c.x)) + 1, h = Math.max(...r.cells.map(c => c.z)) - Math.min(...r.cells.map(c => c.z)) + 1, want = { ...i, w, h, avoid: r.cells.slice() }, p = planned(want); if (p.error) { tell(g, `Can't move the ${L}, boss: ${p.error}.`); return true; }
    const id = r.id, run = () => { pending.delete(g.id); const q = carryOut(p.instead ? p.intent : want, text, 'code', g.id); if (q.error) return tell(g, `Can't, boss: ${q.error}.`); moves.push({ old: id, kind: i.kind, cells: q.room.cells }); tell(g, `Marked: ${q.text}. The old ${L} stays until the new one is up; then we take it down.`, [{ label: '↩ Take it back', run: () => { moves.pop(); undo(g, q.rec); } }]); };
    const q = { intent: null, text, by: 'code', at: gm(), known: {}, run }; q.line = tell(g, `A ${L} cannot walk, boss. ${p.instead ? `${Cap(p.instead)}. ` : ''}We can build a new one, ${p.text}, for ${p.cost} gold, and take the old one down when it is up. Shall we?`, [{ label: 'Yes, do it', run }, { label: 'No', run: () => { pending.delete(g.id); tell(g, pick(NEVER_MIND)); } }]); pending.set(g.id, q); return true;
  }
  function moveTick() { for (let i = moves.length - 1; i >= 0; i--) { const m = moves[i]; if (!R.rooms().some(r => r.id === m.old)) { moves.splice(i, 1); continue; } if (!m.cells.every(c => roomOf(c.x, c.z)?.kind === m.kind)) continue; moves.splice(i, 1); const gold = unmake(m.old); if (gold) deposit(gold); const g = hands()[0]; if (g) tell(g, `The new ${ROOM[m.kind].label} is up, boss, so the old one is down${gold ? `, and ${gold} gold is back` : ''}.`); } }
  // "what is everybody on now?", "how much gold have I got?": answered by code, or it is made up
  const ROLL = /\bwhat(?:'?s| is| are|s)? (?:you|snag|tibb|mook|fidget|grot|scrap|wick)(?: \w+){0,2} (?:doing|up to|working on|at)\b|\bwhat are you (?:\w+ )?(?:doing|up to|working on)\b|\b(?:what(?:'?s| is| are|s)?|who(?:'?s| is|s)?) (?:is |are )?(?:everyone|everybody|every ?one|you all|you lot|all of you|they|the (?:kobolds|lads|others|rest)|on (?:what|it|the)|doing what)\b(?:.*\b(?:doing|on|up to|at|working)\b)?|\bwho(?:'?s| is|s) (?:on|doing|at|digging|building|working)\b/i, PURSE = /\bhow (?:much|many) (?:more )?(?:gold|money|coins?|cash)\b(?!.*\b(?:cost|for (?:a|the))\b)|\b(?:what'?s|what is) (?:in )?(?:the|my|our) (?:purse|balance|treasury balance)\b|\bgold (?:do|will|have) (?:i|we)\b/i;
  const USE = { lair: 'Beds, boss. Every one of the staff wants one, and nobody new comes while there is none free.', hatchery: 'Food, boss. No canteen, no staff.', treasury: 'It holds gold, boss: 40 a square. What does not fit is lost.', training: 'They hit dummies in it, for a coin a go, and grow stronger.', library: 'The staff study in it, boss, the wizardly ones, and find out new powers for you. Also it is quiet.', workshop: 'Traps are made in it, boss. No workshop, no traps.', prison: 'Beaten heroes wait in it, boss, until somebody collects them. Nobody collects them.', torture: 'Prisoners are asked questions in it, boss, by a feather.' };
  function facts(g, words) {
    { const m = /\bwhat(?:'?s| is| are| does| do|s)\b.*\b(?:do|for|good for|use|point)\b/i.test(words) && !/\b(?:everyone|everybody|you|they)\b/i.test(words) && kindIn(words); if (m && USE[m] && !wordsOf(words).sure) { tell(g, USE[m]); return true; } }
    if (/\b(?:under attack|being (?:attacked|raided)|(?:any|are there|is there|are the)\b.*\b(?:heroes|visitors|intruders|adventurers)|(?:when|how long)\b.*\b(?:heroes|visitors|next (?:raid|visit|attack))|(?:anyone|anybody|somebody|someone) (?:coming|at the (?:gate|door)))\b/i.test(words)) { const n = heroes().length, s = mentor.phase() !== 'exam' ? mentor.visitIn?.() : 0; tell(g, n ? `Yes, boss: ${n} of them, in the dungeon now.` : s > 0 ? `No, boss. Nobody is in the dungeon. The next visitors come in about ${s > 90 ? `${Math.round(s / 60)} minutes` : `${Math.round(s / 10) * 10} seconds`}.` : 'No, boss. Nobody is in the dungeon but us.'); return true; }
    if (/\bwhich (?:one|of (?:them|the two|those)|job|is)\b.*\b(?:first|done|ready|finished|next|sooner|quicker)\b/i.test(words) && marks().length) { const L = marks().slice().sort((a, b) => (a.cells.length - a.cells.filter(c => c.st === 'done').length) - (b.cells.length - b.cells.filter(c => c.st === 'done').length)); tell(g, `${L.slice(0, 3).map((d, i) => `${i ? nameOf(d) : Cap(nameOf(d))}: ${d.cells.length - d.cells.filter(c => c.st === 'done').length} square${d.cells.length - d.cells.filter(c => c.st === 'done').length === 1 ? '' : 's'} to go${whyIdle(d) ? ` (${whyIdle(d)})` : ''}`).join('; ')}. ${L.length > 1 ? 'Most likely in that order, boss.' : 'Nothing else is marked, boss.'}`); return true; }
    if (ROLL.test(words)) { const H = kobolds().filter(k => !k.defeated), by = new Map(); for (const k of H) { const d = held.includes(k) ? null : onNow(k), w = held.includes(k) ? 'on your crane' : d ? `at ${nameOf(d)}` : 'without work'; by.set(w, (by.get(w) || []).concat(k === g ? 'I' : title(k))); } tell(g, `${[...by].map(([w, n]) => `${listing(n.sort((a, b) => (a === 'I') - (b === 'I')))} ${n.length > 1 ? 'are' : n[0] === 'I' ? 'am' : 'is'} ${w}`).join('; ')}. ${marks().length ? Cap(marks().slice(0, 3).map(d => `${nameOf(d)} ${d.cells.filter(c => c.st === 'done').length} of ${d.cells.length}`).join(', ')) + '.' : 'Nothing is marked.'}`); return true; }
    if (/\b(?:what|which|how many|any)\b[^.!]*\btraps?\b[^.!]*\b(?:have|got|there|left|ready|set)\b|\bhow many traps\b/i.test(words) && !/\b(?:put|set (?:a|one|some|two)|build|make|lay)\b/i.test(words)) { const m = marks().filter(d => d.kind === 'trap').reduce((n, d) => n + d.cells.filter(c => c.st !== 'done').length, 0); tell(g, `${traps.length ? `${traps.length} set` : 'None set'}, boss, ${R.traps() ? `${R.traps()} ready in the workshop` : 'none ready'}${m ? `, ${m} marked` : ''}.${roomsOf('workshop').length ? '' : ' Traps are made in a workshop, and we have none yet.'}`); return true; }
    if (/\b(?:faster|speed (?:it )?up|quicker|hurry(?: up)?|more quickly)\b/i.test(words) && !wordsOf(words).sure && words.trim().split(/\s+/).length < 10 && !/\b(?:than|my|worst|heroes)\b/i.test(words)) { const d = marks().at(-1), free = d ? hands().filter(k => !board()?.claimOf(k.id)) : [], put = free.filter(k => marks().some(m => !whyIdle(m) && setTo(m, k))); tell(g, !d ? 'Faster at what, boss? Nothing is marked.' : `${put.length ? `${Cap(listing(put.map(k => k === g ? 'I' : title(k))))} will help with ${nameOf(board().claimOf(put[0].id)?.d || d)}. ` : `All of us who fit are at it, boss: ${nameOf(d)} ${d.cells.filter(c => c.st === 'done').length} of ${d.cells.length}. `}${mentor.unlocked('slap') ? 'A bucket of cold water makes one of us twice as fast for an hour. We would rather you did not.' : ''}`.trim()); return true; }
    { const m = words.match(/\b(1|one|2|two|3|three)(?: squares?| tiles?)? wide\b/i), o = orders.at(-1); if (m && !kindIn(words) && words.split(/\s+/).length < 9 && o && performance.now() - o.at < 180000 && (o.intent?.act === 'tunnel' || o.intent?.act === 'gold')) { tell(g, /1|one/i.test(m[1]) ? 'It is one square wide, boss. All our tunnels are.' : 'Our tunnels are one square wide, boss. Mark the rock beside it, and we make it wider.'); return true; } }
    if (PURSE.test(words) && !wordsOf(words).sure) { const now = Math.floor(api.resource('gold')), left = marks().reduce((n, d) => n + (COST[d.kind] || 0) * d.cells.filter(c => c.st !== 'done').length, 0) + followUps.reduce((n, f) => n + (COST[f.room.kind] || 0) * f.room.cells.length, 0), dug = marks().filter(isGold).reduce((n, d) => n + d.cells.filter(c => c.st !== 'done' && veins.has(key(c.x, c.z))).length, 0) * R.rules.goldPerVein; tell(g, `${now} gold now, boss.${left ? ` What is marked costs ${left} more, so ${Math.max(0, now - left)} after it.` : ''}${dug ? ` The gold we are digging brings ${dug}.` : ''}`); return true; }
    if (moves.length && /\b(?:leave|keep|don'?t (?:touch|remove|take))\b.*\bold\b|\bold (?:one|room)\b.*\b(?:stay|until|till)\b/i.test(words) || pending.get(g.id)?.run && /\bold\b.*\b(?:until|till)\b/i.test(words)) { const p = pending.get(g.id); if (p?.run) { talk.close(p.line); p.run(); } else tell(g, 'So it is, boss: the old one stays until the new one is up.'); return true; }
    return false;
  }
  const changeIn = (text, g) => { const o = orders.at(-1), p = g && pending.get(g.id), open = p?.intent && gm() - p.at < 240 ? p.intent : null; return readChange(text, { places: planMap().places, last: open || (meant && performance.now() - meant.at < 180000 && (!o || meant.at > o.at) ? meant.intent : o && performance.now() - o.at < 180000 ? o.intent || null : null), struck: struckOff.length > 0 }); };
  const UNDO = /^\W*(no,? |oh,? |oops,? |wait,? |argh,? |sorry,? |actually,? |please,? |(?:i(?:'ve| have)? )?changed my mind[,.:;]* (?:and |so )?|(?:can|could|would) you (?:please )?|hang on,? )*(undo|take (it|that) back|(put|change) it back|revert|(that'?s|it'?s|you (built|made|dug)|this is)? ?(the |a )?wrong (room|one|place|thing|spot)|not (there|that|what i (said|asked|meant|wanted))|i (didn'?t|did not|never) (ask|say|want|mean)(ed)? (for )?(that|this|it)|(remove|delete|scrap|get rid of|tear down|demolish|cancel) (it|that|this|the last (one|room|order)|that room|this room))\b/i;
  function undo(g, rec = null) {
    const r = takeBack(rec || orders.at(-1));
    const what = !r ? roomsOf().length ? 'I have lost track of the last one, boss. Open 👹 Staff: the ✕ beside a room takes it away, and its gold comes back.' : 'There is nothing of mine to take back, boss.' : `Undone, boss: ${r.rooms ? 'the room is gone' : r.marks ? 'the mark is gone' : 'what is dug stays dug'}${r.gold ? `, and ${r.gold} gold is back` : ''}.`;
    if (g) tell(g, what); else toast(what, r ? 'success' : 'warn'); return r;
  }
  // a kobold's plain talk: its own words from the model, but never a promise of work (there is none behind it), and an
  // order nobody understood is owned up to
  const CHATTER = ['Heh. My claws itch when I stand still, boss.', 'Rock is better company than goblins, boss. Present boss excepted.', 'I had an uncle who dug up. We don\'t talk about him.', 'It is warm by the furnace. It looks at me, though.', 'Nobody asks us things, boss. It\'s nice.'];
  const OWN_UP = 'Say what, and where: "a 3 by 3 treasury in the cavern", "dig a tunnel to the portal".';
  const PROMISES = /\b(i|we)('?ll| will| shall| can do| am on| are on| got it)\b|\b(i'?m|we'?re|i am|we are) (on it|going|gonna|starting|digging|building|off to|right on)\b|\b(on it|right away|at once|will do|consider it|got it|you got it|as you (wish|command|say)|coming (right )?up|straight away|immediately|let'?s (dig|build|go|get|make)|yes,? boss,? (right|we|i)|aye,? boss)\b/i;
  const said = new Map();   // kobold id -> the last lines of the talk with it
  async function chatWith(g, text) {
    badge(g, '…'); try { clip(g, 'talk'); } catch {}
    let line = null, by = 'code'; const past = said.get(g.id) || [];
    if (brainUsable()) {
      const st = stats(), cfg = api.getBrainConfig(g.id) || {};
      const sys = `${isImp(g) ? `You are ${title(g)}, a small scaly digger who serves an apprentice villain, your boss, in their dungeon. ${String(cfg.personality || '').slice(0, 160)}` : who(g)} Say one or two short sentences to your boss, with a joke in them, about what the boss just said. Only the words you speak: never describe yourself. You are only talking now: never say that you will do, dig, build, fetch or bring anything.
The dungeon now: ${st.gold} gold; ${ROOM_KINDS.filter(k => st.rooms[k]).map(k => ROOM[k].label).join(', ') || 'no rooms yet'}; ${st.creatures} creatures on the staff. You are ${g._job?.doing || 'waiting for orders'}.`;
      try {
        W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: g.id, kind: 'talk' } }));
        const call = W.tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: sys }, ...past.slice(-6), { role: 'user', content: `The boss says: "${String(text).slice(0, 300).replace(/"/g, "'")}"` }], max_tokens: 70, temperature: .8, agentId: g.id, thinking: false, priority: 3 });
        const out = await Promise.race([call, new Promise(q => setTimeout(() => q(null), 12000))]);
        const t = unstage(out?.choices?.[0]?.message?.content).replace(/\([^)]*\)/g, ' ').replace(/^\s*[\w ]{1,20}:\s*/, '').replace(/^["“]|["”]$/g, '').replace(/\s+/g, ' ').trim();
        if (/^\W*work\b\W*$/i.test(t)) line = null; else if (t && !PROMISES.test(t) && !agrees(t, text)) { line = spoken(t, g.id, 260); by = 'model'; } else if (t) { console.info('[keeper] a promise with nothing behind it, not said:', t); line = !isImp(g) || /\?\s*$/.test(text) || !ASKING.test(text) ? null : OWN_UP; }
      } catch (e) { console.warn('[keeper] talk', e); }
    } else if (ASKING.test(text)) line = OWN_UP;
    line ||= pick(isImp(g) ? CHATTER : ['That is a long story, boss, and I come out of it badly.', 'Ask me again when the sandwiches are in, boss.', 'I would tell you, boss, but then you would know.']);
    // (while the Headmaster's question waits for work, every chat with a kobold has it as one click)
    const work = kobolds().includes(g) ? lessonWork() : null, w = work && planned(work); tell(g, line, w && !w.error ? [{ label: `⛏ ${said1(w.text).replace(/^\w/, c => c.toUpperCase())}`, run: () => takeOffer(g, work) }] : null);
    past.push({ role: 'user', content: String(text).slice(0, 200) }, { role: 'assistant', content: line }); said.set(g.id, past.slice(-8));
    return { talk: true, line, by };
  }
  const ASKING = /\b(can|could|would|will) you\b|\bplease\b|\b(i|we) (want|need)\b|^\W*(\w+,? )?(go|get|make|build|put|bring|fetch|find|take|dig|give|open|clear|move|fix|clean|light|paint)\b/i;
  // said aloud, with the keeper's own words behind it: no listener makes a promise of it (keeper-promise.js), and it stands in the talk
  // (what it said before goes: four answers in a row stood over half the dungeon. The talk keeps them)
  function tell(g, text, buttons = null) { for (const b of api.state.bubbles || []) if (b.node === g.root && !b.thought) b.ttl = Math.min(b.ttl, .4); promises.aside(g, () => { try { api.say(g, text, true); } catch {} }); return talk.add({ who: g.id, text, buttons }); }
  const withoutName = (g, t) => String(t).replace(new RegExp(`^\\W*(?:(?:hey|hi|hello|oi|ok|okay|yo|right)[ ,]+)?${g.id.replace(/[^a-z0-9]+/gi, '[ _]')}\\b[\\s,:!.]*`, 'i'), '') || t;
  const talk = createTalk({ name: id => called(id) });
  // what the rest of the dungeon says to the player (creatures, applicants, prisoners) stands in the talk too
  api.on('tablefolk-say', e => { const d = e.detail || {}; if (!on || !d.voiced || !d.text?.trim()) return; const last = talkTo.get(d.agentId); if (!last || performance.now() - last > 90000) return; setTimeout(() => { const q = talk.lines().slice(-3); if (!q.some(l => !l.me && (l.text === d.text || l.text === plainly(own(d.text, byId(d.agentId)))))) talk.add({ who: d.agentId, text: plainly(own(d.text, byId(d.agentId))) }); }, 30); });
  const wordGiven = new Map();   // captive id -> what the player said they would get for talking
  const talkTo = new Map();   // id -> when the player last spoke to them
  // a fault in here must not pass the words on as talk: a kobold's own turn then agreed to every order and did none (a whole test
  // run, 2026-12-20). It says that it did not get them, and the fault is in the console
  api.on('tablefolk-player-chat', e => { try { heard(e); besides(e); } catch (err) { console.error('[keeper] what was said', err); const d = e.detail, g = d && byId(d.agentId); if (d && g && isImp(g) && !d.claimed) { d.claimed = true; tell(g, 'I did not get that, boss, and nothing new is marked. Say it another way?'); } } });
  // "between the canteen and the treasury": a place of its own, halfway, as long as these words last
  let midway = null;
  function between(text) {
    const m = String(text).match(/\b(?:in |right |somewhere |halfway )*between (?:the |my |our )?([a-z ]{3,24}?) and (?:the |my |our )?([a-z ]{3,24}?)(?=$|[,.!?;]| (?:and|then|please|for|with|so)\b)/i), P = m && planMap().places, a = m && nearIn(m[1], P), b = m && nearIn(m[2], P), p = a && P.find(q => q.id === a), q = b && P.find(x => x.id === b); if (!p || !q || a === b) return text;
    const x = Math.round((p.x0 + p.x1 + q.x0 + q.x1) / 4), z = Math.round((p.z0 + p.z1 + q.z0 + q.z1) / 4), name = r => ROOM[r.kind]?.label || String(r.id).replace(/_/g, ' ');
    midway = { id: `spot between the ${name(p)} and the ${name(q)}`, kind: 'spot', x0: x, x1: x, z0: z, z1: z }; return String(text).replace(m[0], `by the ${midway.id}`);
  }
  let spokeOfRoom = null;   // { kind, at }: the room the player last named
  // an order and a question to whoever got it, in one line: the question is answered too, after the order
  function besides(e) {
    const d = e.detail, g = d && byId(d.agentId); if (g && isImp(g) && brainReads()) return;   // (the order's own answer has a word for the rest)
    if (!g || !d.claimed || g.defeated || jobs.is(g) || captive(g)) return; const q = asideIn(d.text, s => { const w = lineOf(s); return w.work || kindIn(s.toLowerCase()) && /\b(?:build|make|put|dig|can|could)\b/i.test(s); }); if (!q || !(lineOf(d.text).orders.some(o => o.sure) || promises.of?.(g)?.length) || q.length > d.text.length - 8) return;
    setTimeout(() => { if (!g.defeated && byId(g.id)) chatWith(g, q).catch(err => console.warn('[keeper] beside the order', err)); }, 3200);
  }
  const staffNow = () => api.state.characters.filter(c => !c.defeated && !captive(c) && (R.get(c.id) || isImp(c))).map(c => c.id);
  function heard(e) {
    const d = e.detail; if (!on || !d || d.claimed) return; if (d.agentId && d.text) envelopes.hear(d.agentId, d.text);
    const g = byId(d.agentId);
    // who the line is for, when it says so; else whoever the box names. (A line typed soon after the Headmaster's box had closed by itself
    // went to him as well: "guard the treasury", written to Mook, was a speech and no order, 2026-12-20)
    { const to = /^\W*(?:(?:dear|hey|hello|hi|oi|ok|tell me|listen),? )*(?:miss |ms )?(hester(?: crabbe)?|crabbe|(?:the |mr )?headmaster)\b\s*[,:!?.-]/i.exec(d.text)?.[1]?.toLowerCase() || '', h = /hester|crabbe/.test(to) && g?.id !== 'hester_crabbe' ? api.state.characters.find(c => c.id === 'hester_crabbe' && !c.defeated) : null;
      if (/headmaster/.test(to)) { d.claimed = true; mentor.ask(d.text.replace(/^\W*(?:(?:dear|hey|hello|hi|oi|ok) )?(?:the |mr )?headmaster\W*/i, '') || d.text); return; }
      if (h) { try { W.tablefolk.selectCharacter(h); } catch {} d.agentId = h.id; return heard(e); }
      if (/hester|crabbe/.test(to) && g?.id !== 'hester_crabbe' && rival.write(d.text)) { d.claimed = true; return; } }
    // ("Grub and Yip, hide in the canteen", "tell Webb and Mogg: guard the treasury", typed to a kobold: each of them hears it)
    if (g && !d.passed && !captive(g) && !jobs.is(g)) { const a = addressed(d.text, staffNow()); if (a && a.ids.some(id => !isImp(byId(id))) && !(a.ids.length === 1 && a.ids[0] === g.id)) { talk.add({ who: g.id, text: d.text, me: true }); d.claimed = true; a.ids.forEach((id, i) => setTimeout(() => { const o = byId(id); if (!on || !o || o.defeated) return; talkTo.set(id, performance.now()); const e2 = { detail: { agentId: id, text: a.text, passed: true } }; heard(e2); if (!e2.detail.claimed && R.get(id)) promises.hear(o, a.text) || badge(o, '?'); }, i * 700)); return; } }
    mentor.worked?.(); if (g) { if (!d.passed) talk.add({ who: g.id, text: d.text, me: true }); talkTo.set(g.id, performance.now()); } schemes.spoke(g, d.text); if (rival.heard(g, d.text)) { d.claimed = true; return; }
    const free = g && !isImp(g) && !jobs.is(g) && (captive(g) || R.get(g.id)) ? readFreedom(d.text) : null;
    if (free && !free.later && captive(g) && questioned(g)?.s?.hero && !questioned(g).s.broke && /\b(?:who|what|where|when|why|how|which)\b[^.!?]*\?/i.test(d.text)) { d.claimed = true; const gold = free.gold || (wordGiven.get(g.id)?.gold ?? 0); wordGiven.delete(g.id); tellAndGo(g, d.text, gold).catch(err => { console.warn('[keeper] told', err); letGo(g, gold); }); return; }
    if (free && !free.later) { d.claimed = true; letGo(g, free.gold || (wordGiven.get(g.id)?.gold ?? 0)); wordGiven.delete(g.id); return; }
    if (free && captive(g)) wordGiven.set(g.id, free), enrol.saw(g.id, 'promised');   // ("tell me, and you walk out with ten gold": kept in mind for when they do)
    // (an order for picks said while a prisoner is still the one picked: "a library, wherever it fits" was answered with small talk, and nothing was built)
    if (g && (chamber.has(g.id) || prisoners.has(g.id)) && !/\b(?:you|your|tell|talk|secret|inspector)\b/i.test(d.text)) { const w = wordsOf(d.text); if (w.sure && w.intent && relay(g, d.text, true)) { d.claimed = true; return; } }
    if (g && (chamber.has(g.id) || prisoners.has(g.id))) { d.claimed = true; schemes.caught(g, d.text); interrogate(g, d.text).catch(err => console.warn('[keeper] question', err)); return; }
    if (jobs.is(g)) { d.claimed = true; jobs.hear(g, d.text).catch(err => console.warn('[keeper] interview', err)); return; }
    // ("Yip, go and..." to a Yip who has left: somebody says so)
    { const n = String(d.text).match(/^\W*(?:(?:hey|oi|hello|ok) )?([a-z]+)\s*,/i)?.[1]?.toLowerCase(); if (g && n && met.has(n) && !api.state.characters.some(c => c.id.split('_')[0] === n) && n !== g.id) { d.claimed = true; tell(g, `${n.replace(/^\w/, c => c.toUpperCase())} is not here any more, boss.`); return; } }
    const asSaid = selfFix(g && isImp(g) ? withoutName(g, d.text) : d.text); let words = brainReads() ? asSaid : between(g && isImp(g) ? aboutThat(asSaid) : asSaid);
    // (squares that are shown belong to the kobold who showed them, whoever is told "a bit further north")
    if (g && isImp(g) && shown && shown.who !== g.id && byId(shown.who) && answered(byId(shown.who), words)) { d.claimed = true; return; }
    // ("what is a lost property office for?" and then "ok, build one in the corner")
    { const k = kindIn(String(words).toLowerCase()), was = spokeOfRoom && performance.now() - spokeOfRoom.at < 240000 ? spokeOfRoom.kind : null, kind = was || lessonWork()?.kind; if (k) spokeOfRoom = { kind: k, at: performance.now() }; else if (g && isImp(g) && !pending.has(g.id) && ROOM[kind]) words = oneOf(words, ROOM[kind].label) || words; }
    if (g && isImp(g) && !g.defeated) {
      // (squares stand there, waiting: the words are about them first)
      if (pending.get(g.id)?.plans) { if (answered(g, words)) { d.claimed = true; return; } if (brainReads() && pending.get(g.id)?.plans) { d.claimed = true; orderFrom(g, words).catch(err => console.warn('[keeper] order', err)); return; } }
      const recent = orders.at(-1), regret = /^\W*(?:(?:hang on|wait|no|oh|actually|sorry),? )*(?:never ?mind|forget (?:it|that|about it)|scratch that|cancel)\b/i.test(words) && recent && performance.now() - recent.at < 60000;
      // ("and the workshop too", said after something was called off)
      { const m = words.match(/^\W*(?:and |also |oh and )*(?:the |that |my )?([a-z ]{3,24}?) (?:too|as well|also)\W*$/i); if (m && performance.now() - struckAt < 120000 && !wordsOf(words).sure && kindIn(m[1])) { struckAt = performance.now(); if (change(g, `cancel the ${m[1]}`, changeIn(`cancel the ${m[1]}`, g))) { d.claimed = true; return; } } }
      const early = changeIn(words, g), meantFix = early?.fix, others = early?.off?.some(t => t.what !== 'last') || early?.down?.some(t => t.what !== 'last'); if (!(meantFix && !meantFix.other) && !others && (UNDO.test(words) || regret) || /^\W*(never ?mind|cancel)\b/i.test(words) && pending.has(g.id)) { d.claimed = true; if (pending.has(g.id)) { talk.close(pending.get(g.id).line); pending.delete(g.id); tell(g, pick(NEVER_MIND)); } else undo(g); return; }
      const nm = words.toLowerCase().match(/\b(tibb|snag|mook|fidget|grot|scrap|wick)\b/); if (nm && !/^\W*(?:hey |oi |oh )?(?:tibb|snag|mook|fidget|grot|scrap|wick)\b/i.test(words)) { const k = kobolds().find(k => !k.defeated && k.id.startsWith(nm[1])); if (k) spokenOf = k.id; }
      const many = readHands(words, { places: planMap().places, struck: struckOff.length > 0 });
      if (many && handsMany(g, many)) { d.claimed = true; return; }
      if (pending.get(g.id)?.about && !/\b(?:move|build|dig|make)\b/i.test(words) && answered(g, words)) { d.claimed = true; return; }
      // ("and in that place make the gym", after the library was called off)
      { const was = struckOff.at(-1), kind = was?.cells.length && performance.now() - struckAt < 180000 && /\b(?:in|on|at) (?:that|the same|its) (?:place|spot)\b|\bwhere (?:it|that) was\b|\binstead\b/i.test(words) && kindIn(words); if (kind && ROOM[kind] && kind !== was.kind && mentor.unlocked(kind) && !nearIn(words.replace(/\b(?:in|on|at) (?:that|the same|its) (?:place|spot)\b/i, ' '), planMap().places.filter(p => p.kind !== kind))) { const rec = putThere(g, { act: 'room', kind, w: 3, h: 3, near: null, side: null }, was.cells, was.kind); if (rec) { d.claimed = true; tell(g, `Marked: ${rec.text}. ${(COST[kind] || 0) * rec.cells.length} gold, paid as we claim it.`, [{ label: '↩ Take it back', run: () => undo(g, rec) }]); return; } } }
      if (struckOff.length) { const c = changeIn(words, g); if (c?.again && change(g, words, c)) { d.claimed = true; return; } }
      if (facts(g, words)) { d.claimed = true; return; }
      if (refundSaid && performance.now() - refundSaid.at < 300000 && /\b(?:how much|what|do|did|will) (?:do |did |will |would |gold )*(?:i|we) (?:get|got|have) (?:back|returned|for it)\b|\b(?:get|got|is|was) (?:the |my |any |some )?(?:gold|money)(?: for it)? back\b|\bhow much\b.*\bback\b|\brefund/i.test(words)) { d.claimed = true; tell(g, refundSaid.gold ? `${refundSaid.gold} gold came back for ${listing(refundSaid.names)}, boss, all that was paid for it. It is in the purse already.` : `Nothing, boss: nothing had been paid for ${listing(refundSaid.names)} yet.`); return; }
      const c = changeIn(words, g), big = c && (c.hands || c.again || c.both || c.more || c.back || c.resize || c.move || c.off.length || c.only || c.first || c.down.length || c.unknown); if (big && change(g, words, c)) { d.claimed = true; return; }
      if (nm && /\b(?:just |only |still )?(?:stand|sit|idl|loaf|slack|sleep|star|wait|loiter|do(?:ing)? nothing|lazy|not (?:doing|working|digging)|still (?:at|in|on|digging|building)|why (?:is|isn'?t|are|aren'?t))\w*/i.test(words)) { const k = byId(spokenOf), m = k && (board()?.claimOf(k.id)?.d || null), todo = k && marks().find(q => q.by === 'player' && !whyIdle(q)); if (k) { d.claimed = true; tell(g, m ? `${title(k)} is at ${nameOf(m)}, boss, ${m.cells.filter(c => c.st === 'done').length} of ${m.cells.length} done.` : todo && setTo(todo, k) ? `You are right, boss: ${title(k)} had nothing in hand. Now ${title(k)} goes to ${nameOf(todo)}.` : `${title(k)} has nothing to do, boss: ${marks().length ? `there is no room for another at ${nameOf(marks().at(-1))}` : 'nothing more is marked'}. Give us more!`); return; } }
      if (lineOf(words).nag) { d.claimed = true; standing(g, words, lineOf(words).nag.kind); return; }
      if (answered(g, words)) { d.claimed = true; return; }
      if (c && !big && change(g, words, c)) { d.claimed = true; return; }
    }
    // (somebody with a plan of their own: told to stop, offered gold, or answered what it asked; then orders; then any talk)
    if (g && schemes.hear(g, words, true)) { d.claimed = true; return; }
    if (g && promises.hear(g, words)) { schemes.ordered(g); d.claimed = true; return; }
    if (g && !wordsOf(words).work && schemes.hear(g, words)) { d.claimed = true; return; }
    // (a strong model also gets what follows an order to the same kobold within two minutes: "no, the other wall")
    const followOn = g && brainReads() && /\b(no|not|wrong|other|there|here|left|right|north|south|east|west|instead|more|bigger|smaller|wider|longer|further|also|too|again|same|yes|that|this)\b/i.test(d.text) && (told.get(g.id) || []).some(p => Date.now() - (p.at || 0) < 120000);
    const off = g && isImp(g) ? callOff(words) : null;
    if (off) { d.claimed = true; tell(g, off.n ? pick(['Picks down, boss. That mark is gone.', 'As you say: we leave it be.']) : 'We won\'t, boss.'); return; }
    if (!g || !isImp(g)) return;
    // work, or what may be work: read here, and answered from what was marked. The rest is talk; a kobold's own turn
    // promised whatever it liked ("Go get the gold near the sign": "Got it!", and nothing; 2026-12-19)
    const w = lineOf(words); w.work ||= w.maybe;
    if (!w.work && !followOn && !isOrder(words) && brainReads() && !pending.get(g.id)?.plans) return;   // (a strong brain talks for itself)
    // ("a bit more to the left", "and bigger", with nothing it could belong to: a joke there looked like a yes)
    if (!w.work && !isOrder(words) && words.trim().split(/\s+/).length < 9 && !/\?/.test(words) && /\b(?:(?:bit|little|lot|much|one|two) (?:more|further|less)|further|closer|bigger|smaller|wider|longer|(?:to|on) the (?:left|right)|(?:the|that) (?:other )?one|same (?:again|there)|instead)\b/i.test(words)) { d.claimed = true; const o = orders.at(-1); tell(g, o ? `Do you mean ${o.text}, boss? Say it with the name: "the ${o.kind === 'dig' ? 'gold' : ROOM[o.kind]?.label || 'one'}, ...". Nothing is changed.` : 'Which one, boss? Nothing is changed. Say the room and the place.'); return; }
    d.claimed = true;
    (w.work || followOn || pending.get(g.id)?.plans || isOrder(words) || ANYWHERE.test(words.toLowerCase()) ? orderFrom(g, words) : chatWith(g, words)).catch(err => console.warn('[keeper] order', err));
  }
  function markTool(enable) {
    const D = W.tablefolkDesignate; if (!D?.configure) return;
    if (!enable) { D.configure(null); return; }
    D.configure({
      only: ['dig', ...ROOM_KINDS, 'trap'].filter(k => mentor.unlocked(k)), instant: true,
      placeholder: 'or say it: dig out the gold east of the furnace · a 3 by 3 dormitory in the cavern',
      note: spec => spec.kind === 'dig' && !spec.cells.some(c => openSide(c.x, c.z)) && !digJoins(spec.cells) ? '. No kobold can reach it yet: dig a way there from your own floor' : COST[spec.kind] ? ` · ${COST[spec.kind] * spec.cells.length} gold (${COST[spec.kind]} a square)` : '',
      words: async text => {
        const c = changeIn(text), k = hands()[0]; if (k && c && (c.off.length || c.only || c.first || c.down.length || c.unknown) && change(k, text, c)) { B()?.pick?.(null); return true; }
        const off = callOff(text); if (off) { toast(off.n ? `Taken off: ${off.n} mark${off.n > 1 ? 's' : ''}.` : 'Nothing like that is marked.', off.n ? 'success' : 'warn'); return true; }
        { const g = k || kobolds()[0]; if (g && (brainReads() || mentionsPlace(text, planMap()))) { B()?.pick?.(null); await orderFrom(g, text); return true; } }
        const r = await order(text); if (r.error) toast(r.unsure ? r.error.replace(/,? boss\b/g, '') : `Cannot mark that: ${r.error}.`, 'warn'); else { toast(r.again ? 'That is marked already.' : `Marked: ${r.text}.${costLine(r)}`, 'success'); B()?.pick?.(null); } return true; },
    });
  }

  // ---------------------------------------------------------------- the Headmaster (keeper-mentor.js): lessons, questions, remarks
  // is the portal open to the dungeon (a path over dug floor from the heart to it)?
  function reach(a, b) {
    const seen = new Set([key(a.x, a.z)]), q = [{ x: Math.round(a.x), z: Math.round(a.z) }], goal = key(b.x, b.z);
    while (q.length) { const c = q.shift(); if (key(c.x, c.z) === goal) return true; if (seen.size > 4000) return false; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = { x: c.x + dx, z: c.z + dz }, k = key(n.x, n.z); if (seen.has(k) || isRock(n.x, n.z) || edge.has(k)) continue; seen.add(k); q.push(n); } }
    return false;
  }
  function stats() {
    const rooms = Object.fromEntries(ROOM_KINDS.map(k => [k, R.cells(k)]));
    const st = { veins: [...veins].filter(k => { const [x, z] = k.split(',').map(Number); return isRock(x, z); }).length, ...tally, turned: tally.converts + tally.freed, rooms, creatures: R.count(), gold: Math.floor(api.resource('gold')), heart: R.heart(), portalOpen: reach(heart(), portal()), day: raidDay(), heroes: heroes().length, prisoners: prisoners.size, chamber: chamber.size, captive: (() => { const g = api.state.characters.find(captive) || held.find(g => g._keeperCaptive); return g ? called(g) : 'The prisoner'; })(), captives: prisoners.size + chamber.size + held.filter(g => !R.get(g.id) && !isImp(g)).length };   // (one in the hand is a captive still: lifting the prisoner skipped the lesson about questioning)
    st.summary = `${st.gold} gold (the furnace and treasury hold ${capacity()}); rooms: ${ROOM_KINDS.filter(k => rooms[k]).map(k => `${ROOM[k].label} ${rooms[k]} squares`).join(', ') || 'none'}; ${st.creatures} creatures (${creatures().map(g => `${g.id} the ${KINDS[R.get(g.id).kind].label}, happiness ${Math.round(R.happy(g.id))}`).join('; ') || 'none'}); ${kobolds().length} kobolds; the portal is ${st.portalOpen ? 'open to the dungeon' : 'still sealed behind rock'}; furnace health ${st.heart}${heroes().length ? `; ${heroes().length} heroes in the dungeon now` : ''}${R.pending() ? `; pay day: ${R.pending().owed} gold owed` : ''}.`;
    return st;
  }
  const rulesText = () => `Mark rock to dig (kobolds dig it; gold veins give ${R.rules.goldPerVein} gold, carried to the furnace, which holds ${R.rules.heartGold}, or a treasury, ${R.rules.treasuryPerCell} a square). Rooms go on open floor and cost gold a square as kobolds claim them (${ROOM_KINDS.filter(k => mentor.unlocked(k)).map(k => `${ROOM[k].label} ${COST[k]}`).join(', ')}). ${jobs.on() ? 'Staff answer the notice by the portal (the Notice button: whom you want, the gold, what you promise), one at a time, if there is a free bed in a dormitory and a canteen; the apprentice interviews them, haggles and hires; promises made are remembered, kept or broken. Rooms attract kinds too' : 'A 3 by 3 room draws a creature through the portal if there is a bed in a dormitory and a canteen'}: goblins come for a dormitory, gnolls for a treasury, orcs for a gym, warlocks for a library, dark dwarves for a workshop, spiders for a lost property office. Only kobolds dig, carry gold and claim rooms; creatures never dig: goblins and orcs fight and train, warlocks research in the library, dark dwarves make traps in the workshop, gnolls guard the treasury, spiders mind lost property (heroes who are struck down are kept there), the Matron runs detention (where heroes are tickled until they talk). Creatures want wages every ${R.rules.paydayHours} game hours (Pay wages), food and a bed. Powers: ${Object.entries({ hand: 'Crane (picks one up; click a square to drop them)', slap: 'Cold water (a bucket: the soaked one works twice as fast and sulks)', heal: 'Heal', call_to_arms: 'Assembly (rings every creature to a square to fight)' }).filter(([k]) => mentor.unlocked(k)).map(([, v]) => v).join(', ')}.`;
  let camera = null;
  // a raid on its way: counted in running time (a paused game does not send it in)
  const LORD_WARN = 90;   // seconds between the Headmaster's word of the Inspector, or of the Headmistress, and the gate
  let comingRaid = null, comingAt = 0, raidSpec = null;
  // a visit on its way, or in the middle of the fight, as it is saved: who is still standing, and in what health
  const plainSpec = s => { try { return JSON.parse(JSON.stringify(s)); } catch { return null; } };
  function raidData() {
    if (comingRaid) return plainSpec({ left: comingRaid.left, spec: comingRaid.spec, hps: comingRaid.hps || null }); const H = heroes(); if (!H.length || !raidSpec) return null;
    const { round, from, ...spec } = raidSpec; return plainSpec({ left: 6, spec: { ...spec, count: H.length, who: H.map(g => g.charModel), names: H.map(g => g.id), name: spec.lord ? H[0].id : spec.name, hp: Math.max(...H.map(g => hpNow(g).max)), warn: 0, announce: pick(['They have not moved. They were waiting for you.', 'Where were we? Yes. The fight.']) }, hps: Object.fromEntries(H.map(g => [g.id, hpNow(g).hp])) });
  }
  function wounds(hps) { let n = 0; const t = setInterval(() => { if (++n > 20 || !on) return clearInterval(t); for (const g of heroes()) if (hps[g.id] != null) { const hp = Math.max(1, hps[g.id]); delete hps[g.id]; try { api.setBrainConfig(g.id, { hp }); } catch {} } if (!Object.keys(hps).length) clearInterval(t); }, 200); }
  const heroDoor = () => { const p = placeNamed('hero_gate') || placeNamed('portal'); return p ? centre(p) : null; };
  // (it never takes the view from somebody who is using it: the map jumped away under their hand just before the boss)
  let handsAt = -1e9; for (const t of ['pointerdown', 'wheel', 'keydown']) api.on(t, () => { handsAt = performance.now(); });
  const handsOn = (ms = 5000) => performance.now() - handsAt < ms || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '') && !!document.activeElement.value;
  function glide(x, z, ms = 1100, force = false) {
    if (!force && handsOn()) return;
    const cam = api.state.camera; if (!cam) return; api.state.followAvatar = false;
    const a = cam.target.clone(), b = new (BAB().Vector3)(x, 0, z), t0 = performance.now(); let last = null;
    const t = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / ms), e = k * k * (3 - 2 * k); if (last && Math.hypot(cam.target.x - last.x, cam.target.z - last.z) > .3) return clearInterval(t); last = BAB().Vector3.Lerp(a, b, e); cam.setTarget(last, false, false, true); if (k >= 1) clearInterval(t); }, 16);
  }
  function comingTick() {
    const now = performance.now(), dt = Math.min(2, (now - comingAt) / 1000); comingAt = now; if (!comingRaid) return;
    if (W.tablefolkModes?.paused || !W.tablefolkLive?.on && W.tablefolkLive) return;
    comingRaid.left -= dt; if (comingRaid.said && comingRaid.left < 12) { narrate(comingRaid.said); comingRaid.said = ''; api.sound('keeper_bell'); const at = heroDoor(); if (at && !held.length) glide(at.x, at.z); }
    if (comingRaid.left > 0) return;
    const s = comingRaid.spec, hps = comingRaid.hps; comingRaid = null; const back = s.round; raidSpec = s; W.tablefolkThreats?.now?.('heroes', s); if (hps) wounds({ ...hps });
    if (back) setTimeout(() => { if (on && heroes().length) { W.tablefolkThreats?.now?.('heroes', back); toast('⚠ ' + back.announce, 'warn'); } }, 5000 / (W.tablefolkModes?.speed || 1));
    spawning = performance.now();
  }
  let spawning = -1e9;
  const mentor = createMentor({ diary: () => diary, called: id => called(id), voice: () => W.tablefolkScenario?.active?.scn?.keeper?.voice,
    api, stats, rulesText, brainUsable,
    unlock: () => { try { markTool(true); B()?.render?.(); } catch {} },
    fightLine: () => ([...frozen.keys()].some(id => byId(id) && !byId(id).defeated) ? 'The whistle! Your staff stand to attention: press their blue buttons 🪣 to bring them round' : '') || visits.line() || (o => o ? `${o.good ? '✔' : '✘'} ${o.text}` : '')(visits.outcome()),
    bossHere: () => [...prisoners.keys()].some(id => byId(id)?._keeperBoss),
    // (a hint about work that is already marked or under way is out of date)
    underway: l => { const k = (String(l.done || '').match(/\brooms\.(\w+)/) || [])[1], open = (W.tablefolkDesignate?.list() || []).filter(d => d.status === 'open' && d.by === 'player'); return k ? open.some(d => d.kind === k) || followUps.some(f => f.room.kind === k) : /^(gold|portal)$/.test(l.id) ? open.some(d => d.kind === 'dig') : /creatures|arrived|hired/.test(l.done || '') ? !!document.getElementById('kHire') || jobs.on() && !!jobs.own?.() : false; },
    look: (x, z) => { const c = api.state.camera; if (!c) return; api.state.followAvatar = false; c.setTarget(new (BAB().Vector3)(x, 0, z), false, false, true); c.radius = Math.min(c.radius, 16); burst(x, z, [1, .9, .5], 60); },
    place: id => {
      if (id === 'vein') { const h = heart(); const v = [...veins].map(k => k.split(',').map(Number)).sort((a, b) => Math.hypot(a[0] - h.x, a[1] - h.z) - Math.hypot(b[0] - h.x, b[1] - h.z))[0]; return v ? { x: v[0], z: v[1] } : null; }
      if (id === 'creature') { const g = creatures()[0]; return g ? { x: posOf(g).x, z: posOf(g).z } : null; }
      if (id === 'heroes') { const g = heroes()[0]; return g ? { x: posOf(g).x, z: posOf(g).z } : null; }
      const p = placeNamed(id) || places().find(q => q.kind === id); return p ? centre(p) : null;
    },
    raid: spec => {
      scaleRaid(); spec = { sound: 'keeper_hero', ...spec };
      // a visit of the term: as many as the staff can be expected to see off, a little stronger every time
      if (+spec.grow) { const q = heroParty({ day: +spec.grow, creatures: R.list().filter(c => !c.leaving).map(c => ({ kind: c.kind, level: c.level })) }); let n = Math.min(+spec.max || 6, q.heroes.length); if (api.flag('keeper_stayedHome') && n > 1) { n--; api.flag('keeper_stayedHome', false); spec.warning = (spec.warning || '') + ' (One of them stayed at home. You were kind to a friend of theirs.)'; } // (two would run as soon as one is down, and that is no fight: three at least, each a little weaker for it)
        const m = Math.max(3, n); spec.count = m; spec.who = Array.from({ length: m }, (_, i) => q.heroes[i % q.heroes.length].kind);
        spec.hp = Math.round((q.hp + 4) * VISIT.health[Math.min(VISIT.health.length, +spec.grow) - 1] * Math.min(1, (n + .8) / m));
        { const n = namesLeft(); if (n.length && !spec.names) spec.names = n; }
        // (from the second visit on one of them comes in by the back way, so that a guard at the gate is no answer to everything)
        if (+spec.grow > 1 && spec.count > 1 && stats().portalOpen) { spec.count--; spec.round = { round2: true, count: 1, who: [spec.who[spec.count]], hp: spec.hp, names: [spec.names?.[spec.count]].filter(Boolean), from: 'portal', announce: 'One of them has come round the back, by the portal, and is making for the furnace!' }; } }
      if (+spec.grow) spec = rival.lead(spec, +spec.grow);
      // (as strong as the staff can bear: 140 health was too much for three beginners, too little is no exam)
      if (+spec.hpEach) spec.hp = Math.max(60, Math.min(+spec.hp || 1e9, creatures().filter(c => !c.defeated).length * +spec.hpEach) * VISIT.lordHealth);
      if (spec.lord && !spec.title && api.flag('keeper_lordWeak')) spec.announce = (spec.announce || '') + ' You know his secret: his armour is on back to front. Go for the buckles!';
      // "warn": seconds to get ready in: the line at the top counts down, and the camera goes to where they come in
      // (the two who decide the game come with time to get ready in: 35 s were gone before the Headmaster's message was read, 2026-12-20)
      const warn = spec.lord ? Math.max(LORD_WARN, +spec.warn || 0) : +spec.warn || 0; slow('visitors are coming'); if (!warn) { raidSpec = spec; W.tablefolkThreats?.now?.('heroes', spec); return; }
      const said = String(spec.warning || 'Heroes are on their way!'); comingRaid = { at: performance.now() + warn * 1000, left: warn, spec: { ...spec, warn: 0 } };
      if (!spec.lord) narrate(said); else comingRaid.said = said; api.sound('keeper_bell'); mentor.brief?.(1);   // ("at the door" is said when they are: comingTick)
      const at = heroDoor(); if (at && !held.length && !spec.lord && !(+spec.grow > 1 && !rival.out())) glide(at.x, at.z);   // (she does not say which way she comes)
    },
    coming: () => comingRaid ? { s: Math.max(1, Math.ceil(comingRaid.left)), who: comingRaid.spec.title || (comingRaid.spec.lord ? 'The Inspector' : 'Heroes'), where: (+comingRaid.spec.grow && rival.where()) || 'by the front gate, south-east' } : null,
    raiding: () => !!comingRaid || heroes().length > 0 || performance.now() - spawning < 2500, fighting: () => heroes().length > 0,
    speed: () => W.tablefolkModes?.speed || 1, still: () => !!W.tablefolkModes?.paused || !!W.tablefolkLive && !W.tablefolkLive.on, save: () => saveSoon(),
    gift: n => { const got = deposit(n).put; B()?.render?.(); return got; },
    termEnd: (praise, end) => { if (praise) mentor.say(praise); const sad = mourned.length > 0; if (sad) setTimeout(() => wake().catch(e => console.warn('[keeper] wake', e)), 1500); setTimeout(() => endCard({ title: end.title || 'Prize-giving', text: mentor.prizeCard(stats(), end), buttons: '<button type="button" data-k="stay">Carry on: the visits do not stop</button>' }), sad ? 15000 : praise ? 6000 : 0); },
    lend: n => { const g = Math.max(0, n - Math.floor(api.resource('gold'))); if (g) { api.resource('gold', g); piles(); } return g; },
    win: async praise => {
      api.flag('keeper_won', true);
      if (praise) mentor.say(praise);
      W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'won' } }));
      const card = await mentor.reportCard(stats());
      // (they fell in the very fight that won it: the card came first, and the player read of it there, 2026-12-20)
      const sad = mourned.length > 0; if (sad) setTimeout(() => wake().catch(e => console.warn('[keeper] wake', e)), 1500);
      saveSoon(); setTimeout(() => wonCard(card), sad ? 15000 : praise ? 5000 : 0);
    },
  });
  // the realm won or lost: the report card, and what next
  function endCard({ title: head, text, buttons = '', done = null }) {
    document.getElementById('kEnd')?.remove(); const st = stats(), el = document.createElement('div'); el.id = 'kEnd';
    el.innerHTML = `<div class="kCard"><div class="kSeal">☠</div><h2>${esc(head)}</h2><p>${esc(text)}</p><div class="kNums"><span><b>${st.heroesDown}</b>heroes beaten</span><span><b>${st.goldDug}</b>gold dug</span><span><b>${st.creatures}</b>creatures</span><span><b>${st.secrets}</b>secrets</span></div><div class="kBtns">${buttons}<button type="button" data-scn="restart">Start again</button></div></div>`;
    el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; el.remove(); if (b.dataset.k === 'stay') done?.(); }); document.body.appendChild(el);
  }
  const wonCard = (text, won = true) => endCard({ title: won ? 'You have passed' : 'The furnace is out', text, buttons: won ? '<button type="button" data-k="stay">Keep playing: every room is open</button>' : '', done: () => mentor.startTerm() });
  // the furnace out: the dungeon goes on, poorer (a whole evening is not thrown away). In the examination the question is asked again
  function robbed(exam = false) {
    for (const h of heroes()) try { despawn(h); } catch {}
    const took = Math.floor(api.resource('gold') / 2); api.resource('gold', -took); R.heart(60); W.tablefolkResources?.set?.('heart', R.heart()); api.flag('keeper_fallen', false); piles(); raidOn = false;
    raidSpec = null; wayOn.clear(); mentor.say(exam ? `The furnace went out. I have lit it again with your homework, and written in the book that it was a drill. They took ${took} gold, and they are coming back to gloat. You get the question again. Hire somebody first.` : `The furnace went out. I have lit it again with your homework. The visitors took ${took} gold and, for reasons of their own, the canteen menu. The Academy will overlook it, because I have not told the Academy.`, { lesson: true }); saveSoon();
  }
  api.on('tablefolk-keeper', e => { try { const d = e.detail || {}; if (d.what === 'fallen' && mentor.phase() !== 'exam') robbed(); else if (d.what === 'fallen') { robbed(true); mentor.retry(); } else mentor.event(d);
    if (d.what === 'arrived' && R.get(d.id)) schemes.saw('hired', { id: d.id, wage: R.wageOf(d.id) }); if (d.what === 'room' && ROOM[d.kind]) schemes.saw('room', { label: ROOM[d.kind].label });
    if (/^(converted|died|confessed|hired|promise|freed|arrived)$/.test(d.what)) { saveNow(); saveSoon(); } else if (/^(order|room|paid|notice|undone)$/.test(d.what)) saveSoon(); } catch (err) { console.warn('[keeper] mentor', err); } });
  api.on('tablefolk-designation', e => { const d = e.detail || {}; if (on && (d.status === 'cancelled' || d.status === 'open' && !d.done)) saveSoon(); });
  // a visit seen off (the last hero down or gone): hat money in the term
  let raidOn = false, raidDown = 0;
  function raidWatch() {
    const n = heroes().length; if (n) { if (!raidOn) { raidOn = true; mentor.brief?.(5000); raidDown = tally.heroesDown; slow('they are here'); } return; }
    if (!raidOn || performance.now() - spawning < 2500) return; raidOn = false; for (const g of creatures()) if (hpOf(g) < maxHpOf(g)) R.deed(g.id, 'fought'); rival.over(); setTimeout(() => wake().catch(e => console.warn('[keeper] wake', e)), 5000);
    if (tally.heroesDown <= raidDown) return; tally.raids = (tally.raids || 0) + 1;
    if (mentor.phase() !== 'exam') { tally.visits++; const pay = 30 + 10 * Math.min(6, tally.visits), got = deposit(pay).put; narrate(`Seen off! The Academy pays ${got} gold in hat money${got < pay ? ' (the rest would not fit: build a treasury)' : ''}.`); api.sound('keeper_gold'); }
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'seenOff', n: tally.visits } })); strip(); saveSoon();
  }

  // ---------------------------------------------------------------- what the player asks of a creature, done (keeper-promise.js)
  // an order for picks given to one of the staff goes to the nearest kobold, who answers for it
  function relay(g, text, guest = false) {
    // ("the Inspector is coming, hit the buckles, and tell the goblins" was read as a detention room by the front gate, 2026-12-20:
    // words of a fight, with no word for building or digging in them, are for the one they were said to)
    if (/\b(?:get (?:him|her|them)|hit|fight|attack|strike|buckles?|armou?r|charge|stop (?:him|her|them)|coming|raid|inspector|heroes|visitors)\b/i.test(text) && !/\b(?:build|dig|make|put|tunnel|corridor|carve|claim|room for|want an?|need an?)\b/i.test(text)) return false;
    const k = kobolds().filter(o => !o.defeated).sort((a, b) => dist(posOf(a), posOf(g)) - dist(posOf(b), posOf(g)))[0]; if (!k) return false;
    const n = called(k); tell(g, pick(guest ? [`I am a prisoner, not a builder. ${n}! Your employer is confused!`, `Do I look as if I have a pickaxe? ${n}! It's for you!`] : [`That is pick work, boss. ${n}! One for you!`, `I don't dig, boss. I have hands for other things. ${n}!`, `${n}! The boss wants something dug!`]));
    setTimeout(() => orderFrom(k, text).catch(e => console.warn('[keeper] order', e)), 1200); return true;
  }
  const promises = createPromises({ api, game: { relay, R, KINDS, ROOM, creatures, kobolds, heroes, heart, roomsOf, isRock, isImp, byId, posOf, dist, gm, m0, hatch: () => hatch, kit: K, brainUsable, isOrder: t => isOrder(t) || wordsOf(t).sure, isWork: t => { const r = wordsOf(t); return r.sure && !!r.intent; }, work, eat, rest, flee, capacity,
    captives: () => api.state.characters.filter(captive), captiveNote: g => { const e = chamber.get(g.id); return e ? `${DEVICES[e.device].label} · ${e.s.hero ? `nerve ${Math.round(e.s.resist)}` : 'very sorry'} · click and talk` : 'prisoner · 🪝 Crane lifts them out'; },
    did: (g, what) => R.deed(g.id, 'task', { what }),
    strike: (g, foe) => closeAndStrike(g, foe, (x, z) => J().walkTo(g, x, z)), busyElsewhere: g => held.includes(g),
    changed: () => { saveSoon(); if (panelOpen && !document.getElementById('tfPickBar')?.hidden && document.querySelector('#tfPickBar .keeperPanel')) showPanel(); } } });

  // ---------------------------------------------------------------- what they want for themselves (keeper-schemes.js: brains that act only)
  const schemes = createSchemes({ api, game: { R, KINDS, ROOM, gm, posOf, dist, byId, called, isRock, isImp, kit: K, walkTo: (g, x, z) => J()?.walkTo?.(g, x, z), heart, portal, roomsOf, hatch: () => hatch, creatures, kobolds, heroes, captive, held, deposit, piles, talk, narrate, badge, burst, tell,
    captives: () => api.state.characters.filter(captive), gate: heroDoor, board: () => { const p = placeNamed('notice_board'); return p ? centre(p) : null; },
    splash: g => { clip(g, 'hit'); api.sound('keeper_splash', g); burst(posOf(g).x, posOf(g).z, [.45, .75, 1], 160); }, soon: () => saveSoon(),
    lesson: () => mentor.lesson()?.id || '', phase: () => mentor.phase(), busyGame: () => comingRaid ? 'heroes are coming' : council ? 'a staff meeting' : '', promised: g => promises.of(g).length > 0, wageOf: id => R.wageOf(id), beds: () => R.beds(), unlocked: id => mentor.unlocked(id),
    onShelf: id => prisoners.has(id), diary: note, slip: slipOut } });

  // ---------------------------------------------------------------- the creatures panel
  let panelOpen = false, removing = null;
  function showPanel() {
    panelOpen = true;
    const on2 = { close: () => { panelOpen = false; B().pick(null); }, cancel: () => { panelOpen = false; B().pick(null); } };
    const rows = creatures().concat(kobolds()).map(g => {
      const c = R.get(g.id), h = c ? Math.round(c.happy) : null, s = g._job?.doing || '';
      on2['l:' + g.id] = () => { look(g); try { W.tablefolk.selectCharacter(g); } catch {} };
      return `<div class="kp"><button type="button" data-pick="l:${esc(g.id)}" title="look, and talk to them">👁 💬</button><b>${esc(called(g))}</b> <i>${esc(c ? KINDS[c.kind].label + ' · level ' + c.level + ' · wage ' + R.wageOf(g.id) : 'kobold')}</i>`
        + (c ? ` <small>mood</small> <span class="bar" title="happiness: below 45 it grumbles, below 30 it may strike, below 18 it may leave"><span style="width:${h}%;background:${h >= 60 ? '#7fc46a' : h >= 35 ? '#d8b04a' : '#d0584a'}"></span></span> ${h}${R.striking(g.id) ? ' <b style="color:#e0704a">on strike</b>' : ''}${c.leaving ? ' <b style="color:#e0704a">leaving</b>' : ''}` : '')
        + ` <small>${esc(held.includes(g) ? 'dangling from the crane' : s)}</small>${c?.pupil ? ` <small>${esc(enrol.row(c))}</small>` : c?.was ? ` <small>formerly ${esc(c.was)}</small>` : ''}${c && jobs.note(g.id) ? ` <small>${esc(jobs.note(g.id))}</small>` : ''}${promises.row(g, on2)}${schemes.row(g)}</div>`;
    }).join('');
    const rooms = ROOM_KINDS.map(k => { return roomsOf(k).map(r => { on2['rm:' + r.id] = () => { if (removing !== r.id) { removing = r.id; showPanel(); return; } removing = null; const gold = unmake(r.id); deposit(gold); toast(`The ${r.id} is gone, and ${gold} gold is back.`, 'success'); showPanel(); }; return `${ROOM[k].icon} ${esc(r.id)} ${r.size} <button type="button" data-pick="rm:${esc(r.id)}" title="take this room away and get its gold back">${removing === r.id ? 'sure? take it away' : '✕'}</button>`; }).join(' '); }).filter(Boolean).join(' · ') || 'no rooms yet: dig, then Mark a room on the open floor';
    const p = R.pending(), next = nextPayday();
    const sum = `<div class="kp"><small>rooms: ${rooms}<br>gold ${Math.floor(api.resource('gold'))} of ${capacity()} · wages ${R.owed()} a pay day · ${p ? `<b>${p.owed} owed${p.late ? ', late' : ` by ${hhmm(p.by)}`}</b>` : startHour == null ? 'the first pay day comes once somebody is hired' : `next pay day ${hhmm(next)}`} <button type="button" data-pick="auto" title="wages are paid by themselves on every pay day while there is gold">${autoPay ? '☑' : '☐'} always pay</button> · research ${R.researchPoints()}${R.unlocked().length ? ' (' + R.unlocked().join(', ') + ')' : ''} · traps ready ${R.traps()} · furnace ${R.heart()}</small></div>`;
    on2.auto = () => { autoPay = !autoPay; if (autoPay && R.pending() && api.resource('gold') >= R.pending().owed) payClick(); saveSoon(); showPanel(); };
    B().pick(`<div class="keeperPanel"><div class="ktabs"><b>Your staff</b><span style="flex:1"></span><button type="button" data-pick="close">close</button></div>${sum}${rows || '<div class="kp"><small>Nobody yet. Build a dormitory and a canteen: goblins come through the portal.</small></div>'}</div>`, on2);
  }
  function look(g) { if (!g) return; const c = api.state.camera; if (!c) return; api.state.followAvatar = false; c.setTarget(new (BAB().Vector3)(posOf(g).x, 0, posOf(g).z), false, false, true); c.radius = Math.min(c.radius, 14); badge(g, '👁'); }
  const nextPayday = () => { const h = Math.floor(gm() / 60), N = R.rules.paydayHours, s0 = startHour ?? h; let k = h + 1; while ((k - s0) % N) k++; return k * 60; };

  // ---------------------------------------------------------------- the card (the "keeper_creature" skill)
  const cards = {
    keeper_creature(g) {
      const c = creature(g); if (!c) return '';
      const K0 = KINDS[c.kind], out = [`You are a ${K0.label} (level ${c.level}) on the staff of an apprentice villain's dungeon (a pupil of the Academy of Malice). Happiness ${Math.round(c.happy)} of 100, loyalty ${Math.round(c.loyal)}. Your wage: ${R.wageOf(g.id)} gold a pay day.`];
      const p = R.pending(), last = R.lastPay();
      if (p) out.push(p.late ? `Your boss is late with the wages (${p.owed} gold for all of you) and may still pay.` : `It is pay day: your boss owes the creatures ${p.owed} gold by ${hhmm(p.by)}.`);
      else if (last) out.push(last.how === 'paid' ? envelopes.known(c) || 'Your boss paid your wages last pay day.' : '!Your boss did NOT pay your wages last pay day.');
      { const r = envelopes.reminder(c); if (r) out.push(r); }
      if (R.striking(g.id)) out.push('You are on strike until you are paid.');
      { const z = schemes.card(g); if (z) out.push(z); }
      out.push(promises.card(g)); { const jc = jobs.card(g); if (jc) out.push(jc); }
      const bad = [...c.why].reverse().find(x => x.d < 0); if (bad && gm() - bad.at < 240) out.push(`Lately: ${bad.why}.`);
      if (heroes().length) out.push(`!Heroes are in the dungeon: ${heroes().map(h => h.id).join(', ')}. Defend the furnace.`);
      if (rally && rally.until > gm()) out.push('The assembly bell has rung: gather at the flag and fight.');
      return out;
    },
  };

  // ---------------------------------------------------------------- every game quarter hour
  function quarter() {
    if (!on) return;
    const t = gm(), h = Math.floor(t / 60);
    // (pay days are counted from the first of the staff with a wage: the first after firstPayday hours, then every paydayHours. From the start of the game
    // the first one passed with nobody to pay, 2026-12-22. If the clock jumps, as it does when it is set after the world starts, as much is left as before)
    if (startHour != null && lastSeenHour != null && (h < lastSeenHour || h - lastSeenHour > 2)) { startHour += h - lastSeenHour; lastPaydayHour = h; }
    if (startHour == null && R.owed() > 0) { startHour = h - (R.rules.paydayHours - R.rules.firstPayday); lastPaydayHour = h; }
    lastSeenHour = h;
    // the hatchery breeds: a meal back an hour for every 3 squares
    if (Math.floor(t / 60) !== Math.floor((t - 15) / 60)) {
      for (const r of roomsOf('hatchery')) { const x = hatch.get(r.id); if (!x) continue; x.grow += r.size / 3; const add = Math.floor(x.grow); x.grow -= add; x.food = Math.min(x.max, x.food + add); }
      const hr = R.hour({ hungry: [...hungryNoFood].filter(id => R.get(id)), sleepless: [...noBed].filter(id => R.get(id)) });
      jobs.hour({ hungry: hungryNoFood, sleepless: noBed });
      hungryNoFood.clear(); noBed.clear();
      for (const id of hr.leave) { const c = R.get(id); if (c && !c.leaving) { c.leaving = true; const g = byId(id); if (g) say(g, pick(LINES.council.leave), 'You have had enough of this dungeon and its boss. Say goodbye in one short, bitter sentence.'); } }
      for (const id of hr.sulk) { const g = byId(id); if (g && Math.random() < .5) grumble(g); }
      prisonTick();
      try { chamberTick(); } catch (e) { console.warn('[keeper] chamber', e); }
      if (startHour != null && h !== lastPaydayHour && h > startHour && (h - startHour) % R.rules.paydayHours === 0) { lastPaydayHour = h; payday().catch(e => console.warn('[keeper] payday', e)); }
    }
    if (rally && rally.until <= t) endArms();
    if (!heroes().length) scaleRaid(); else jobs.raid();
    arrivals();
    B()?.render?.();
    if (panelOpen && !document.getElementById('tfPickBar')?.hidden && document.querySelector('#tfPickBar .keeperPanel')) showPanel();
  }

  // ---------------------------------------------------------------- the bar, the HUD, the camera, time
  function speedButton() { const k = W.tablefolkModes?.speed || 1; try { B()?.set?.('keeper:speed', { label: `×${k}`, icon: k > 1 ? '⏩' : '▶' }); } catch {} }
  function pauseButton() { const live = !!W.tablefolkLive?.on; try { B()?.set?.('keeper:pause', { label: live ? 'Pause' : 'Go on', icon: live ? '⏸' : '▶' }); } catch {} }
  function bar() {
    api.bar.add({ id: 'keeper:pause', label: 'Pause', icon: '⏸', title: 'Pause or go on (P)', order: 1, run: () => { W.tablefolkLive?.toggle?.(); setTimeout(pauseButton, 50); } });
    api.bar.add({ id: 'keeper:speed', label: '×1', icon: '▶', title: 'Time: normal, twice, four times as fast', order: 2, run: () => { const k = W.tablefolkModes?.speed || 1; W.tablefolkModes?.setSpeed?.(k >= 4 ? 1 : k * 2); speedButton(); } });
    api.bar.add({ id: 'keeper:creatures', label: 'Staff', icon: '👹', title: 'Your creatures (mood, level, wage, what they do), the rooms, research and traps', order: 11, when: () => tally.arrived > 0 || mentor.unlocked('lair') || roomsOf().length > 0, run: () => (panelOpen && !document.getElementById('tfPickBar')?.hidden) ? (panelOpen = false, B().pick(null)) : showPanel() });
    api.bar.add({ id: 'keeper:pay', label: 'Pay wages', icon: '💰', title: 'Pay the wages your creatures demand', order: 30, when: () => tally.arrived > 0 && mentor.unlocked('heal'), disabled: () => !R.pending(), on: () => !!R.pending(), cost: () => `${R.pending()?.owed ?? R.owed()} gold`, run: () => payClick() });   // (always there once anyone is paid: a button that came and went moved the others under the finger)
    api.bar.add({ id: 'keeper:notice', label: 'Notice', icon: '📌', title: 'Write the job notice by the portal: who you want, the wage, what you promise', order: 30, when: () => jobs.on() && mentor.unlocked('notice'), run: () => (document.querySelector('#tfPickBar .kJobs') && !document.getElementById('tfPickBar').hidden) ? B().pick(null) : jobs.panel() });
    api.bar.add({ id: 'keeper:drop', label: 'Drop', icon: '👇', title: 'Drop what the crane carries on a square', order: 91, when: () => held.length > 0, run: dropTool });
    api.bar.add({ id: 'keeper:calloff', label: 'Call off', icon: '🏳', title: 'End the assembly', order: 92, when: () => !!(rally && rally.until > gm()), run: endArms });
    pauseButton(); speedButton();
  }
  if (!document.getElementById('tfKeeperCss')) {
    const css = document.createElement('style'); css.id = 'tfKeeperCss';
    // the marking bar sits on top of the button bar, however many rows that has (it hid the icons of a two-row bar)
    const pb = document.getElementById('powerBar'); if (pb && W.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty('--keeper-bar', `${Math.max(96, pb.offsetHeight + 18)}px`)).observe(pb);
    css.textContent = `#tfPickBar .keeperPanel{display:flex;flex-direction:column;gap:4px;max-height:min(31vh,300px);overflow:auto;min-width:min(560px,100%)}
#tfPickBar .ktabs{display:flex;gap:6px;align-items:center}#tfPickBar .keeperPanel button{flex:0 0 auto;width:auto}
#tfPickBar .kp{display:flex;flex-wrap:wrap;gap:5px;align-items:center;padding:4px 6px;border-radius:9px;background:rgba(255,255,255,.05);font-weight:500}
#tfPickBar .kp i{opacity:.75;font-style:normal;font-size:11.5px}#tfPickBar .kp small{opacity:.8}
#tfPickBar .kp .bar{display:inline-block;width:90px;height:7px;border-radius:4px;background:rgba(255,255,255,.12);overflow:hidden}#tfPickBar .kp .bar span{display:block;height:100%}
html.keeper-game #powerBar{left:12px;transform:none;bottom:12px;flex-wrap:nowrap;max-width:calc(100vw - 420px);overflow-x:auto;scrollbar-width:none;justify-content:flex-start}
html.keeper-game #powerBar button{flex:0 0 auto;min-width:48px;padding:3px 4px;font-size:10.5px}
html.keeper-game #powerBar button[data-bar="orders"]{display:none}html.keeper-game #hud{top:104px}html.keeper-game #narration{top:max(138px,var(--keeper-top,0px))}@media (max-height:800px){html.keeper-game #kTalk{max-height:104px}html.keeper-game #chatDock{padding:8px 10px}}html.keeper-game .bubble{max-width:min(300px,30vw);font-size:13px}html.keeper-game .scn-meta{display:none}html.keeper-game #chatAnswer,html.keeper-game #chatDock .live-status{display:none}html.keeper-game #kTalk:has(+ *){order:0}html.k-hiring #kTalk{max-height:84px}
html.keeper-game #chatDock .chat-send-row:not(.dev-only){display:flex;flex-wrap:wrap}html.keeper-game #chatDock #chatInput{order:-2;flex:1 1 60%;min-width:0;font-size:14px}html.keeper-game #chatDock #chatSend{order:-1;flex:0 0 62px}html.keeper-game #powerBar button .ic{font-size:17px}
html.keeper-raid #toastStack{top:auto!important;bottom:96px!important;left:18px!important;width:260px}html.keeper-raid .tablefolk-toast{pointer-events:none;padding:7px 10px}html.keeper-game #holdPill{top:max(138px,var(--keeper-top,0px))!important}html.keeper-raid .bubble{z-index:1}html.keeper-raid #kCamHint{display:none!important}html.keeper-raid #holdPill{top:108px!important;left:68px;transform:none}html.keeper-raid #narration{left:calc(50% + 40px)}html.keeper-game:has(#holdPill:not([hidden])) #narration{margin-top:36px}html.keeper-raid #narration{top:auto!important;bottom:104px!important;max-width:min(380px,34vw)!important;font-size:.92rem}#kTricks{display:none;gap:6px;justify-content:center;pointer-events:none}html.keeper-raid #kTricks{display:flex;height:40px;align-items:center;flex-wrap:nowrap}html.keeper-raid #kMentor .kObj{min-height:46px;display:grid;place-items:center;text-align:center;grid-auto-flow:column;gap:4px}#kTricks button{pointer-events:auto;width:auto;flex:0 0 auto;white-space:nowrap;background:#8a5a12;border:1px solid #ffd38a;border-radius:9px;color:#fff3d6;font:600 14px system-ui;padding:7px 14px;cursor:pointer;box-shadow:0 2px 8px #0008}
#kStrip.raid{gap:4px;max-width:calc(100vw - 330px)}#kMentor:has(#kStrip.raid){width:calc(100vw - 330px)}#kStrip.raid button{width:88px;overflow:hidden;text-overflow:ellipsis;padding:3px 6px;font-size:12px}#kStrip.raid.few button{width:116px}#kStrip.raid .down{opacity:.4;filter:grayscale(1)}#kStrip .brink{background:#8a1f12;border-color:#ffb08a;animation:kBrink .5s infinite alternate}@keyframes kBrink{to{background:#d0442a}}
#kStrip{display:flex;flex-wrap:wrap;justify-content:center;gap:5px;pointer-events:none}#kStrip:empty{display:none}#kStrip button{pointer-events:auto;width:auto;flex:0 0 auto;min-width:0;white-space:nowrap;min-height:0;padding:4px 10px;border-radius:9px;border:1px solid #8a6a3a;background:rgba(32,21,14,.94);color:#f3dca8;font:600 12.5px system-ui;cursor:pointer;box-shadow:0 2px 8px #0008}#kStrip button:disabled{cursor:default;opacity:.62}
#kStrip .plot{max-width:min(420px,80vw);overflow:hidden;text-overflow:ellipsis;background:#3b2450;border-color:#b48ae0;color:#f0e2ff}#kStrip .pay{background:#8a5a12;border-color:#ffd38a;color:#fff3d6;font-size:14px}#kStrip .trick{order:-2;background:#8a5a12;border-color:#ffd38a;color:#fff3d6;font-size:14px;padding:7px 14px}#kStrip .late{background:#7a2c12;border-color:#ff9a6a}#kStrip .foe{border-color:#c0503a}#kStrip .ice{background:#1d5a78;border-color:#9fe0ff;color:#eaf8ff}
#kStrip .kB{display:block;height:5px;margin-top:3px;border-radius:3px;background:#0008;overflow:hidden}#kStrip .kB i{display:block;height:100%;background:#69c85a}#kStrip .foe .kB i{background:#e0503a;transition:width .8s}#kStrip .foe.hit{animation:kHit .35s 5 alternate}#kStrip .foe.mended{animation:kMend .35s 5 alternate}@keyframes kHit{to{background:#f4e2b0;color:#2c1408}}@keyframes kMend{to{background:#2f7a3a}}html.keeper-raid .kpTag,html.keeper-raid .speech-chip{display:none!important}
.kHp{position:fixed;left:0;top:0;z-index:0;width:44px;height:6px;border-radius:4px;background:#1a0d0a;border:1px solid #0009;box-shadow:0 1px 3px #000a;pointer-events:none;overflow:hidden}.kHp i{display:block;height:100%;background:#69c85a;transition:width .25s}.kHp.foe i{background:#e0503a}
#kEnd{position:fixed;inset:0;z-index:80;display:grid;place-items:center;background:rgba(8,4,3,.55)}#kEnd .kCard{width:min(520px,92vw);padding:22px 26px;border-radius:16px;border:1px solid #9a7a44;background:linear-gradient(160deg,#2c1c12,#150d09);color:#f1e2c0;text-align:center;box-shadow:0 12px 50px #000c;font:16px/1.5 Georgia,serif}
#kEnd .kSeal{margin:0 auto 6px;width:54px;height:54px;border-radius:50%;display:grid;place-items:center;font-size:28px;background:radial-gradient(circle at 35% 30%,#c8402c,#6a140c)}#kEnd h2{margin:4px 0 8px;color:#ffcf6a;font-size:26px}#kEnd .kNums{display:flex;justify-content:center;gap:22px;margin:14px 0}#kEnd .kNums span{font:12px system-ui;opacity:.85}#kEnd .kNums b{display:block;font:700 22px Georgia,serif;color:#ffe2a8}
#kEnd .kBtns{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}#kEnd button{width:auto;padding:8px 14px;border-radius:9px;border:1px solid #9a7a44;background:#3a2818;color:#f3dca8;font:600 14px system-ui;cursor:pointer}
html.keeper-game #rail .rail-btn[data-tab="adventurer"]{display:none}
/* one width, whatever is in it: "close" slid aside when a lesson brought a new kind of room */html.keeper-game #tfPickBar:has(.tfWords){width:min(560px,calc(100vw - 424px));box-sizing:border-box}
html.keeper-game #tfPickBar{left:12px;transform:none;bottom:var(--keeper-bar,96px);justify-content:flex-start;max-width:min(900px,calc(100vw - 424px))}
@media (max-width:760px){html.keeper-game #powerBar{max-width:calc(100vw - 24px);flex-wrap:nowrap;overflow-x:auto;bottom:150px}html.keeper-game #tfPickBar{bottom:222px;max-width:calc(100vw - 24px)}#tfPickBar .keeperPanel{max-height:40vh;min-width:0}}`;
    document.head.appendChild(css);
  }
  // ---- what is written on the screen is meant for a player: names, not ids; no results of commands; one line at a time for each
  // speaker and three in all, none of them over another (2026-12-20)
  const INNER = /^\s*\(?(?:looks round for\b.*\bin vain|\w+ failed:)/i;
  const own = (t, g) => { try { return g && (R.get(g.id) || isImp(g) || g._threat || captive(g)) ? spoken(t, g.id, 300) || t : t; } catch { return t; } };   // (a speaker does not tell what they do: "Snag scratches his head")
  const plainly = t => { let s = niceNames(t); for (const c of api.state.characters) { if (!/[\d_]|^[a-z]/.test(c.id)) continue; const re = new RegExp(`(^|[^\\w'])${c.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`, 'g'); if (/\d|_/.test(c.id) || R.get(c.id) || isImp(c)) s = s.replace(re, (m, a, at, all) => !/\d|_/.test(c.id) && !asName(all, at + a.length, c.id) ? m : a + (/\b(?:an?|the) $/i.test(a) ? title(c).replace(/^an? /, '') : title(c))); } return s.replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase()); };
  const boxes = new MutationObserver(list => {
    if (!on) return; for (const m of list) for (const n of m.addedNodes) { if (n.nodeType !== 1) continue; const toastLine = n.classList.contains('tablefolk-toast');
      if (toastLine) { const b = n.querySelector('.toast-body'); if (b) { if (INNER.test(b.textContent)) n.remove(); else { const t = plainly(b.textContent); if (t !== b.textContent) b.textContent = t; } } continue; }
      if (!n.classList.contains('bubble') || n.classList.contains('streaming') || n.classList.contains('thought')) continue;
      const B0 = api.state.bubbles || [], mine = B0.find(b => b.div === n); if (INNER.test(n.textContent)) { if (mine) mine.ttl = 0; n.style.display = 'none'; continue; }
      const t = plainly(n.classList.contains('activity') ? n.textContent : own(n.textContent, mine?.agent)); if (t !== n.textContent) n.textContent = t;
      const talkers = B0.filter(b => !b.streaming && b.ttl > 0 && b.div !== n); for (const b of talkers) if (mine && b.node === mine.node) b.ttl = 0; const rest = talkers.filter(b => b.ttl > 0 && !(mine && b.node === mine.node)); while (rest.length > 2) rest.shift().ttl = 0;
    } });
  boxes.observe(document.body, { childList: true, subtree: true });
  // two speakers side by side: the later line stands above the earlier one
  function spread() {
    const L = (api.state.bubbles || []).filter(b => b.ttl > 0 && b.div.style.visibility !== 'hidden' && b.div.style.display !== 'none').map(b => ({ b, x: parseFloat(b.div.style.left) || 0, y: parseFloat(b.div.style.top) || 0, w: b.div.offsetWidth, h: b.div.offsetHeight })), done = [];
    for (const q of L) { let y = q.y, dy = 0; for (let k = 0; k < 4; k++) { const hit = done.find(o => Math.abs(o.x - q.x) < (o.w + q.w) / 2 && y > o.y - o.h - 4 && y - q.h < o.y + 4); if (!hit) break; y = hit.y - hit.h - 6; if (y - q.h < 60) y = hit.y + q.h + 6; } dy = y - q.y; q.y = y; done.push(q); const m = dy ? dy.toFixed(0) + 'px' : ''; if (q.b.div.style.marginTop !== m) q.b.div.style.marginTop = m; }
  }
  // (what the top of the page says never lies under the buttons)
  function under() { const m = document.getElementById('kMentor'); if (!m) return; const r = [...m.children].filter(e => e.offsetParent && !e.classList.contains('kMsg')).map(e => e.getBoundingClientRect().bottom), y = Math.round(Math.max(0, ...r)) + 10; if (under.y !== y) { under.y = y; document.documentElement.style.setProperty('--keeper-top', y + 'px'); W.tablefolkBubbleTop = Math.max(100, y); } }
  const hooks = { urgent, options };
  // in a raid the staff act at once, whatever words are waiting for them (live.js)
  W.tablefolkNameOf = id => { const g = on && byId(id); return g ? called(g) : null; }; W.tablefolkBubbleTop = 100;
  // a click beside somebody who walks, or stands in a crowd, is a click on them (it missed without a word, and what the player
  // said next went to whoever was picked before, 2026-12-20)
  { let at = null;
    api.on('pointerdown', e => { at = on && e.button === 0 && e.target === document.getElementById('renderCanvas') ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; if (at) mentor.worked?.(); });
    api.on('pointerup', e => { if (!at || Math.abs(e.clientX - at.x) + Math.abs(e.clientY - at.y) > 5 || B()?.tool?.()) return; const t = at.t; at = null; const g = B()?.charsNear?.(e, 38)?.[0]?.g; if (!g || g.defeated) return; setTimeout(() => { if (B()?.tool?.()) return; if (!((api.state.manualSelectAt || 0) > t)) try { W.tablefolk.selectCharacter(g); } catch {} if ((api.state.manualSelectAt || 0) > t) typeTo(g); }, 30); }); }
  // whoever is clicked is spoken to: the keys go in the box (the first words typed moved the camera and opened Mark, 2026-12-20)
  function typeTo(g) { const i = document.getElementById('chatInput'), a = document.activeElement; if (!i || !i.offsetParent || a && a !== i && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.value) return; if (matchMedia('(pointer:coarse)').matches) return; i.focus({ preventScroll: true }); }
  W.tablefolkHoldOffers = () => on && (mentor.raidOn() || jobs.hiring?.() || (mentor.index?.() ?? 9) < 2 && mentor.phase() === 'exam');
  W.tablefolkPressing = g => on && !g._threat && !!(R.get(g.id) || isImp(g)) && raiders().length > 0;
  function start() {
    // the pointer finds a rock's top face (powers.js cellAt): marking digs the rock you see under the mouse
    W.tablefolkCellTop = Object.assign((x, z) => isRock(x, z) ? wallH : 0, { get max() { return wallH; } });
    on = true;
    const scn = W.tablefolkScenario?.active?.scn || {};
    { const n = document.getElementById('chatName'); if (n && (!n.value || n.value === 'Traveller')) n.value = 'boss'; } brink.clear(); brinkSaid.clear();   // (Thrak called the player "Traveller")
    comingRaid = null; raidSpec = null; wayOn.clear(); captiveSaid.length = 0; shelfSaid = false; mourned.length = 0; redSaid.clear(); fallenNames.clear(); spent.clear(); orders.length = 0; pending.clear(); said.clear(); talkTo.clear(); wordGiven.clear(); going.clear(); talk.clear(); roomDraw.clear(); R.clear(); held.length = 0; rally = null; council = null; lastCouncil = null; traps.length = 0; prisoners.clear(); chamber.clear(); secretsUsed.clear(); tortureLog.length = 0; hatch.clear(); lights.clear(); furniture.clear(); goldPiles = []; slapped.clear(); digging.clear();
    autoPay = false; payTicked = 0; raidOn = false;
    startHour = null; lastPaydayHour = null; lastSeenHour = null; lastArrival = -1e9;   // (set at a quarter hour, once there is somebody to pay)
    // the scenario's starting gold (its "resources"), and a whole heart
    try { const st = scn.resources?.gold; W.tablefolkResources?.set?.('gold', typeof st === 'number' ? st : st?.start ?? 60); W.tablefolkResources?.set?.('heart', R.rules.heartHp); } catch {}
    // the Keeper's sounds (packages/keeper/sfx: made with ElevenLabs sound effects on fal)
    try { W.tablefolkSfx?.registerAll?.(Object.fromEntries(['dig', 'gold', 'slap', 'arrive', 'claim', 'rack', 'lute', 'bell', 'hero', 'gulp', 'clang', 'pin', 'crane', 'splash', 'whistle'].map(n => ['keeper_' + n, `sfx/${n}.mp3`])), import.meta.url, 'keeper'); } catch (e) { console.warn('[keeper] sounds', e); }
    readMap(); drawRock(); drawHeartAndPortal(); drawDark(); try { crane?.dispose(); crane = createCrane({ B: BAB(), scene: api.state.scene, floor: 0, top: wallH, sound: (n, g) => api.sound(n, g) }); } catch (e) { crane = null; console.warn('[keeper] crane', e); } frozen.clear(); blown.clear(); for (const t of [300, 1500, 4000]) setTimeout(settle, t);
    // underground: no sun or sky; the rooms, torches and the heart light the dungeon (sky.js)
    try { W.tablefolkSky?.setWorld?.({ underground: true, fogNear: 40, fogFar: 120 }); } catch {}
    for (const g of api.state.characters) if (/^kobold/.test(g.charModel || '') || /^keeper_imp$/.test(J()?.jobOf?.(g)?.id || '')) g._keeperImp = true;
    // rooms the scenario starts with: "flags": { "keeper_rooms": [{ "kind": "lair", "x0": .., "x1": .., "z0": .., "z1": .. }] }
    for (const r of [].concat(scn.flags?.keeper_rooms || [])) { const cells = []; for (let x = r.x0; x <= r.x1; x++) for (let z = r.z0; z <= r.z1; z++) cells.push({ x, z }); makeRoom(r.kind, cells, { quiet: true }); }
    W.tablefolkModes?.setSpeed?.(1);
    document.documentElement.classList.add('keeper-game');
    followUps.length = 0; visits.clear(); rival.clear(); promises.clear(); schemes.clear(); resetTally(); mentor.start(scn); markTool(true); jobs.start(scn.keeper?.adverts);
    // the Headmaster's voice ready before his second line (a library voice: its sample read, and for ZONOS3-Mini its embedding)
    setTimeout(() => { try { W.tablefolkTTS?.prepare?.([mentor.voice()]); } catch {} }, 1500);
    bar();
    show?.dispose(); show = createShow({ api, bar: B, ghost: c => W.tablefolkDesignate?.ghost?.(c), raised: (x, z) => isRock(x, z) ? wallH : 0, busy: () => heroes().length > 0 });
    camera?.dispose(); camera = null; if (!api.player()) try { camera = createCamera({ api, busy: () => !!B()?.tool?.(), bounds: () => { const b = planMap().bounds; return { x0: b.x0 + 2, x1: b.x1 - 2, z0: b.z0 + 2, z1: b.z1 - 2 }; } }); } catch (e) { console.warn('[keeper] camera', e); }
    // a keeper has no body: the overhead camera over the heart
    if (!api.player()) setTimeout(() => { try { const c = api.state.camera, h = heart(); if (!c) return; api.state.followAvatar = false; c.setTarget(new (BAB().Vector3)(h.x - 3, 0, h.z + 2)); c.radius = 24; c.beta = .62; c.alpha = Math.PI / 2;   // (north at the top, as the Headmaster gives directions)
      } catch (e) { console.warn('[keeper] camera', e); } }, 400);
  }
  api.on('tablefolk-scenario-started', e => { if (e.detail?.sub) return; try { start(); } catch (err) { console.warn('[keeper] start', err); } });
  api.on('tablefolk-clock', () => { try { quarter(); } catch (e) { console.warn('[keeper] quarter', e); } });
  api.on('tablefolk-defeated', e => { try { onDefeated(e); } catch (err) { console.warn('[keeper] defeated', err); } if (on) { saveNow(); saveSoon(); } });
  api.every(1500, () => { pauseButton(); try { if (on) goingTick(); } catch (e) { console.warn('[keeper] going', e); } });
  api.every(10000, () => { if (on) settle(); });
  // the fight is what the player wants to see: the camera sat on rock through the Inspector's (2026-12-20). Where blows fall
  // out of its sight for some seconds, and the player's hands are off it, it goes there
  let offFight = 0, ghosted = false;
  api.every(700, () => { const h = on && heart(), want = !!h && heroes().some(g => dist(posOf(g), h) < 5); if (want !== ghosted) { ghosted = want; try { furnace?.ghost?.(want); } catch {} } });
  api.every(1000, () => { if (!on || W.tablefolkModes?.paused) return; try {
    const H = heroes().filter(h => !h.defeated), cam = api.state.camera; if (!H.length || !cam || handsOn()) { offFight = 0; return; }
    const near = h => creatures().concat(kobolds()).filter(o => !o.defeated && dist(posOf(o), posOf(h)) < 2.5).length, hot = H.filter(near); if (!hot.length) { offFight = 0; return; }
    const t = { x: cam.target.x, z: cam.target.z }, seen = hot.some(h => dist(posOf(h), t) < 6 && inSight(posOf(h), 245));   // (245: under the fight's own buttons)
    // (from higher up, so that the walls and the furnace hide nobody: bars floated over bodies that could not be seen)
    if (cam.beta > .46) cam.beta = Math.max(.45, cam.beta - .05);
    if (seen) { offFight = 0; return; }
    if (++offFight >= 3) { offFight = 0; const h = hot.sort((a, b) => near(b) - near(a))[0]; glide(posOf(h).x, posOf(h).z, 900); }
  } catch {} });
  // a red square is one nobody can get at: it is said once what it is and what to do about it (they stood there unexplained, 2026-12-20).
  // And the rocks are scenery: a kobold broke a stone off one and brought it to a player who had not asked
  const redSaid = new Set();
  api.every(5000, () => { if (!on || heroes().length) return; try {
    for (const o of W.tablefolk?.getObjects?.() || []) if (/^(?:mossy_rock|boulder|crystals)$/.test(o.type) && meta(o.mesh)) { const q = meta(o.mesh).opts ||= {}; q.stock = 0; q.stockMax = 0; }
    for (const d of marks()) { const red = d.cells.filter(c => c.st === 'blocked'); if (!red.length || redSaid.has(d.id) || d.cells.some(c => c.st === 'claimed')) continue; redSaid.add(d.id); const k = hands()[0]; if (k) tell(k, `${red.length > 1 ? `Those ${red.length} red squares` : 'That red square'} of ${nameOf(d)}, boss: we can't get to ${red.length > 1 ? 'them' : 'it'}. Dig us a way there, or tell us to drop it.`); break; }
  } catch (e) { console.warn('[keeper] red squares', e); } });
  api.every(150, () => { try { if (on && traps.length) trapTick(); } catch (e) { console.warn('[keeper] trap', e); } });   // (every 600 ms, a hero at a run stepped over it)
  api.every(600, () => { try { if (on) { watchRaid(); rival.tick(); visits.tick(.6); wayOn.tick(); whistleTick(); raidWatch(); strip(); } } catch (e) { console.warn('[keeper] raid', e); } });
  api.every(50, () => { if (on) try { fightBars(); drawPools(); spread(); } catch {} });
  api.every(300, () => { if (on) try { under(); } catch {} });
  api.every(2000, () => { if (on) impTick().catch(e => console.warn('[keeper] kobold', e)); });
  api.every(1500, () => { try { followUp(); } catch (e) { console.warn('[keeper] follow-up', e); } });
  api.every(1000, () => { try { if (on && !W.tablefolkModes?.paused) rival.slow(); } catch (e) { console.warn('[keeper] rival', e); } });
  api.every(1000, () => { try { if (on) watchMarks(); } catch (e) { console.warn('[keeper] marks', e); } });
  api.every(1000, () => { try { if (on) schemes.tick(); } catch (e) { console.warn('[keeper] schemes', e); } });
  api.every(1000, () => { try { if (on && W.tablefolkLive?.on) payTick(); } catch (e) { console.warn('[keeper] pay', e); } });
  api.every(500, () => { try { if (on) comingTick(); } catch (e) { console.warn('[keeper] raid', e); } });
  api.every(1000, () => { try { if (on && W.tablefolkScenario?.active) mentor.tick(); } catch (e) { console.warn('[keeper] lessons', e); } try { if (on) enrol.tick(); } catch (e) { console.warn('[keeper] enrol', e); } try { envelopes.tick(); } catch (e) { console.warn('[keeper] envelopes', e); } });
  // the heroes' turns are code: the keeper runs them itself (live.js waits for a brain before anyone acts, and with
  // no model, or a server not yet answered, the heroes stood at the gate)
  api.every(600, () => { if (!on || !W.tablefolkLive?.on || W.tablefolkModes?.paused) return; for (const c of heroes()) if (!c._heroBusy) W.tablefolkThreats?.turn?.(c).catch?.(() => {}); });
  api.every(300, () => { try { koboldTurns(); } catch (e) { console.warn('[keeper] kobolds', e); } });
  W.tablefolkJobs?.addUrgent?.(hooks.urgent); W.tablefolkAgency?.addOptions?.(hooks.options); W.tablefolkReflex?.add?.(quickHook);
  (W.tablefolkSaveHooks ||= {}).keeper = {
    save: () => ({ tally: { ...tally }, mentor: mentor.state(), r: R.data(), veins: [...veins], hatch: [...hatch], rally, startHour, lastPaydayHour, seenHour: lastSeenHour, autoPay, diary, followUps: followUps.slice(), orders: orders.map(o => ({ ...o, at: 0 })), met: [...met], prisoners: [...prisoners, ...held.filter(g => g._keeperCaptive).map(g => [g.id, { since: gm(), x: posOf(g).x, z: posOf(g).z }])], chamber: [...chamber].map(([id, e]) => [id, { ...e, mesh: null }]), spent: [...spent], secretsUsed: [...secretsUsed], jobs: jobs.data(), rival: rival.data(), enrol: enrol.data(), raid: raidData(), turns: visits.told(), imps: kobolds().length + impsOwed }),
    restore: x => {
      if (!x?.r) return;
      const saved = (x.r.rooms || []).map(r => ({ kind: r.kind, cells: r.cells }));
      envelopes.clear(); R.load(x.r); for (const r of R.rooms().slice()) R.removeRoom(r.id);
      visits.clear(x.turns); if (x.tally) Object.assign(tally, x.tally); diary.length = 0; diary.push(...(x.diary || [])); jobs.load(x.jobs);
      // what the rooms had put down goes, and the rooms are laid again (floor, trim, furniture, light)
      for (const d of roomDraw.values()) { try { d.floor.dispose(); d.trim.dispose(); } catch {} } roomDraw.clear();
      for (const L of lights.values()) try { L.dispose?.(); } catch {} lights.clear(); furniture.clear(); vault.clear(); goldPiles = [];
      api.state.places = (api.state.places || []).filter(p => !p.keeper);
      const inRooms = new Set(saved.flatMap(r => r.cells.map(c => key(c.x, c.z)))), FURN = /^(bed|hay|carrot_crate|apple_barrel|dummy|lectern|bookcase|workbench|anvil|chains|cage|chest|coin_pile)$/;
      for (const m of (api.state.props || []).slice()) if (m?.position && FURN.test(meta(m)?.type || '') && inRooms.has(key(Math.round(m.position.x), Math.round(m.position.z)))) { try { W.tablefolk.disposeWorldObject(m); } catch {} api.state.props = api.state.props.filter(o => o !== m); }
      for (const n of x.met || []) met.add(n);
      spent.clear(); for (const [k, v] of x.spent || []) spent.set(k, v);
      prisoners.clear(); for (const [k, v] of x.prisoners || []) prisoners.set(k, v); enrol.load(x.enrol);
      chamber.clear(); for (const [k, v] of x.chamber || []) if (byId(k)) { chamber.set(k, v); try { v.mesh = deviceMesh(v.device, v.x, v.z); fx.add(v.mesh); } catch {} }
      secretsUsed.clear(); for (const k of x.secretsUsed || []) secretsUsed.add(k);
      // heroes do not wait out a reload
      for (const g of api.state.characters.slice()) if (!isImp(g) && !R.get(g.id) && !captive(g) && !/^kobold/.test(g.charModel || '')) try { despawn(g); } catch {}
      // a kobold that fell just before the save is dead, though its body stands up again with the page: it stood idle in the only
      // way to a mark, and nobody else could get at the rock (2026-12-20). Another one crawls out of the furnace
      const deadOne = g => g.defeated || api.getBrainConfig(g.id)?.defeated; for (const g of api.state.characters.slice()) if (isImp(g) && deadOne(g)) { fallenNames.add(g.id); try { despawn(g); } catch {} }
      impsOwed = Math.max(0, (x.imps ?? 3) - api.state.characters.filter(g => isImp(g) && !deadOne(g)).length); impAt = gm() + 20;
      const v0 = new Set(x.veins || []); readMap(); veins.clear(); for (const k of v0) veins.add(k); drawRock(); joinedAt = 0;
      for (const r of saved) makeRoom(r.kind, r.cells, { quiet: true });
      for (const [k, v] of x.hatch || []) if (hatch.has(k)) hatch.set(k, v);
      rally = x.rally; startHour = x.startHour ?? startHour; lastPaydayHour = x.lastPaydayHour ?? lastPaydayHour; if (x.startHour != null) lastSeenHour = x.seenHour ?? Math.floor(gm() / 60);   // (without it the next quarter hour took the reload for a jump of the clock, and began the count to pay day anew, 2026-12-22)
      autoPay = !!x.autoPay; payTicked = 0; drawRally();
      followUps.length = 0; followUps.push(...(x.followUps || []).map(f => ({ ...f, seen: false }))); orders.length = 0; orders.push(...(x.orders || []));
      comingRaid = x.raid?.spec ? { left: Math.max(5, +x.raid.left || 5), spec: x.raid.spec, hps: x.raid.hps } : null; comingAt = performance.now(); wayOn.clear(); raidOn = false;
      if (x.mentor) mentor.load(x.mentor); rival.load(x.rival && !comingRaid ? { ...x.rival, live: null } : x.rival);
      piles(); bar(); B()?.render?.();
    },
  };
  // what tests and other packages may read
  // (what the kinds of our places are called: '' for those whose name says it)
  const kindSaid = W.tablefolkPlaceKind = k => ROOM[k]?.label ?? (/^(?:heart|portal|hero_gate|cavern|board)$/.test(k) ? '' : undefined);
  W.tablefolkKeeper = { envelopes, enrol, payCount: () => ({ start: startHour, next: nextPayday() }), wayOn, raidData, saveNow, stalls: () => stalls.slice(), marksNow: () => marks().map(d => ({ id: d.id, kind: d.kind, name: nameOf(d), done: d.cells.filter(c => c.st === 'done').length, of: d.cells.length, at: at(d).map(g => g.id), why: whyIdle(d), still: Math.round((performance.now() - (still.get(d.id)?.t ?? performance.now())) / 1000), idle: Math.round((performance.now() - (pace.get(d.id)?.t ?? performance.now())) / 1000), free: hands().filter(g => !board()?.claimOf(g.id)).length })), rival, visits, schemes, promises, talk, orders, undo, readOrder, sorted: async t => { const r = await readOrder(t); return r; }, raiders, pendingWords: () => [...pending.keys()], heartbeat: () => lastBeat, furnace: () => furnace, jobs, crane: () => crane, soak, frozen: () => [...frozen.keys()], askPlace: (g, t) => askPlace(typeof g === "string" ? byId(g) : g, t), placeMap, shown: () => shown && { who: shown.who, fits: shown.p.fits, left: show?.left(), text: textOf(shown.p.plans, placeMap(), shown.p.ref), cells: shown.p.plans.flatMap(squaresOf) }, rules: R, rock: () => rock, veins: () => veins, isRock, dug, makeRoom, roomOf, payday, payWages, missedPay, holdCouncil, council: () => council, lastCouncil: () => lastCouncil, arrive, attract: () => R.attract(),
    drop, held: () => held.slice(), rally: () => rally, callOff: endArms, heart, portal, hatch: () => hatch, capacity, deposit, traps: () => traps, order, planMap, COST, mentor, stats, tally, chamber, toChamber, interrogate, turn, tortureLog, prisoners: () => prisoners, showPanel, quarter, prisonTick, drawRock, grumble, nextPayday, scaleRaid, stanceOf, dayOverride: 0 };

  return {
    resources: {
      gold: { label: 'Gold', icon: '💰', start: 60, min: 0, max: 99999, color: '#f0d050' },
      heart: { label: 'Furnace', icon: '🔥', start: 100, min: 0, max: 100, color: '#e04040' },
    },
    designations, powers, cards,
    threats: { heroes: heroTurn },
    dispose() {
      on = false; envelopes.clear(); enrol.clear(); rival.dispose(); schemes.dispose(); promises.dispose(); for (const m of dark) try { m.dispose(); } catch {} dark = [];
      W.tablefolkJobs?.removeUrgent?.(hooks.urgent); W.tablefolkAgency?.removeOptions?.(hooks.options); W.tablefolkReflex?.remove?.(quickHook);
      if (W.tablefolkSaveHooks?.keeper) delete W.tablefolkSaveHooks.keeper;
      for (const x of fx) { try { x.stop?.(); x.dispose?.(); } catch {} } fx.clear();
      rockMesh = goldMesh = edgeMesh = furnace = portalRing = rallyMesh = floorMesh = null; jobs.clear(); boxes.disconnect(); crane?.dispose(); crane = null; W.tablefolkPressing = W.tablefolkNameOf = W.tablefolkHoldOffers = null; W.tablefolkBubbleTop = 0; mentor.dispose(); talk.dispose(); camera?.dispose(); camera = null; document.documentElement.classList.remove('keeper-raid', 'k-hiring');
      try { W.tablefolkSky?.setWorld?.({ underground: false, fogNear: 6, fogFar: 140 }); } catch {}
      W.tablefolkModes?.setSpeed?.(1); document.documentElement.classList.remove('keeper-game'); markTool(false); show?.dispose(); show = null; delete W.tablefolkCellTop;
      if (W.tablefolkKeeper?.rules === R) delete W.tablefolkKeeper; if (W.tablefolkPlaceKind === kindSaid) delete W.tablefolkPlaceKind;
    },
  };
}
