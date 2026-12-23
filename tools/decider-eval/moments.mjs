// moments.mjs: moments of Apprentice of Malice for a fast decider that sees (System 1): a standing directive in words (what a slow brain, System 2, would have set), the map
// from above and the character's own 3D view, the options, and the answers that are right, worked out by code from the world itself. To measure models; the same code can make training data.
//   CDP_PORT=9241 QA_BASE=http://localhost:8000 node tools/decider-eval/moments.mjs --out=<folder> [--n=48] [--seed=1] [--layout=late|middle]
// Writes moments.json and NNN-map.jpg, NNN-view.jpg. Questions:
//   act     which core action the directive asks for here (two directives a scene, chosen so that the same picture has different answers)
//   move    north / south / east / west: the first step of a shortest way (BFS on open squares), or any step that gets further from a hero
//   look    left / ahead / right / not in sight: where somebody is in the 3D view
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { dungeon } from '../qa/place-lib.mjs';
const { chromium } = createRequire(new URL('../browser-test/', import.meta.url))('playwright-core');
const arg = (k, d) => { const a = process.argv.find(a => a.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const OUT = path.resolve(arg('out', 'work/decider-eval')), N = +arg('n', 48), SEED = +arg('seed', 1), LAYOUT = arg('layout', 'late'); fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9241)), p = await b.contexts()[0].newPage(); p.setDefaultTimeout(20000); await p.setViewportSize({ width: 1280, height: 860 });
p.on('pageerror', e => console.log('page error', e.message.slice(0, 200)));
await p.addInitScript(() => localStorage.setItem('tablefolkTtsEnabled', '0')); await p.goto(`${process.env.QA_BASE || 'http://localhost:8000'}/app/?model=none&intro=0&fresh=1&scenario=/scenarios/keeper-lair.json`);
await p.waitForFunction(() => window.tablefolkScenario?.active && window.tablefolkKeeper && state.characters?.length >= 3 && !document.documentElement.classList.contains('world-loading'), null, { timeout: 90000 }); await p.waitForTimeout(2500);
const L = dungeon(LAYOUT), B = L.bounds, dug = []; for (let x = B.x0; x <= B.x1; x++) for (let z = B.z0; z <= B.z1; z++) if (!L.isRock(x, z) && !L.isEdge(x, z)) dug.push([x, z]);
await p.evaluate(async ({ dug, rooms, seed }) => {
  const K = tablefolkKeeper, api = tablefolkPackages.api(); K.mentor.unlocked = () => true; tablefolkLive?.stop?.({ user: true });
  for (const [x, z] of dug) if (K.isRock(x, z)) K.dug(x, z); await new Promise(r => setTimeout(r, 1500));
  for (const r of rooms) { const c = []; for (let x = r.x0; x <= r.x1; x++) for (let z = r.z0; z <= r.z1; z++) c.push({ x, z }); K.makeRoom(r.kind, c, { quiet: true }); }
  for (const g of state.characters.slice()) api.despawn(g);
  const cast = { grub: 'goblin', gorza: 'orc', yip: 'gnoll', sir_basil: 'knight', dame_rosamund: 'knight' }; for (const [id, body] of Object.entries(cast)) { try { await api.spawn(id, body === 'knight' ? 'knight' : (body), 0, 0, { hostile: false, hp: 10, items: [], personality: 'x' }); } catch (e) { console.warn(id, e); } }
  let s = seed * 7919 + 17; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  window.__D = { rnd, pick: a => a[Math.floor(rnd() * a.length)], open: (x, z) => !K.isRock(x, z) && !!window.cellPassable?.(x, z), key: (x, z) => x + ',' + z,
    g: id => state.characters.find(c => c.id === id), pins: {}, hold() { for (const id in this.pins) this.set(id, ...this.pins[id]); },
    put(id, x, z, dir) { this.pins[id] = [x, z, dir]; this.set(id, x, z, dir); }, set(id, x, z, dir) { const g = this.g(id); if (!g) return; g.turnMove = null; g.path = null; g.root.position.x = x; g.root.position.z = z; if (g.logicalPos) { g.logicalPos.x = x; g.logicalPos.z = z; } if (dir) { g.dir = new BABYLON.Vector3(dir[0], 0, dir[1]); g.root.rotation.y = Math.atan2(dir[0], dir[1]); } },
    cast, stand(id) { const g = this.g(id), api = tablefolkPackages.api(); if (g.defeated || (api.getBrainConfig(id).hp ?? 10) < 10) { g.defeated = false; api.setBrainConfig(id, { defeated: false, hp: 10, maxHp: 10 }); } g.rigMode = null; g.pose = null; g.root.rotation.x = 0; g.root.rotation.z = 0; try { window.playRig?.(g, 'idle', true); } catch {} },
    away(id) { this.put(id, 200, 200); this.g(id).root.setEnabled(false); }, back(id) { this.g(id).root.setEnabled(true); },
    dist(from) { const D = new Map([[this.key(...from), 0]]), q = [from]; while (q.length) { const [x, z] = q.shift(), d = D.get(this.key(x, z)); for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = this.key(x + a, z + c); if (!D.has(k) && this.open(x + a, z + c)) { D.set(k, d + 1); q.push([x + a, z + c]); } } } return D; } };
}, { dug, rooms: L.places.filter(q => /lair|hatchery|treasury|training/.test(q.kind)), seed: SEED });
await p.waitForTimeout(4000);
await p.evaluate(() => { const D = window.__D; tablefolkPackages.api().scene.onBeforeRenderObservable.add(() => D.hold()); });
console.log('cast', await p.evaluate(() => state.characters.map(c => c.id + ':' + c.charModel).join(' ')), 'squares', dug.length);
const out = []; let tries = 0;
while (out.length < N && tries++ < N * 12) {
  const m = await p.evaluate(async () => {
    const D = __D, K = tablefolkKeeper, { rnd, pick } = D, P = state.places.filter(q => q.x0 != null), mid = q => [Math.round((q.x0 + q.x1) / 2), Math.round((q.z0 + q.z1) / 2)], C = { north: [0, -1], south: [0, 1], east: [-1, 0], west: [1, 0] };
    const all = []; const h = K.heart(), F = D.dist([Math.round(h.x), Math.round(h.z)].map((v, i) => v + (i ? 3 : 0))); for (const [k, d] of F) all.push(k.split(',').map(Number)); if (all.length < 60) return { fail: 'few squares ' + all.length };
    const me = pick(['grub', 'gorza', 'yip']), friend = pick(['grub', 'gorza', 'yip'].filter(x => x !== me)), other = ['grub', 'gorza', 'yip'].find(x => x !== me && x !== friend), hero = pick(['sir_basil', 'dame_rosamund']), hero2 = hero === 'sir_basil' ? 'dame_rosamund' : 'sir_basil';
    const at = pick(all), M = D.dist(at), near = all.filter(c => Math.abs(c[0] - at[0]) <= 7 && Math.abs(c[1] - at[1]) <= 7 && D.key(...c) !== D.key(...at)), byD = (a, b) => near.filter(c => { const d = M.get(D.key(...c)); return d >= a && d <= b; });
    const how = pick(['close', 'close', 'far', 'none', 'friend']), hc = how === 'close' ? pick(byD(1, 2)) : how === 'none' ? null : pick(byD(7, 14)); if (how !== 'none' && !hc) return null;
    let fc = null; if (how === 'friend') { const H = D.dist(hc), c = near.filter(q => H.get(D.key(...q)) === 1); fc = c.length ? pick(c) : null; } else { const c = near.filter(q => M.get(D.key(...q)) >= 3 && (!hc || Math.abs(q[0] - hc[0]) + Math.abs(q[1] - hc[1]) >= 6)); fc = c.length ? pick(c) : null; } if (!fc) return null;
    const dirs = Object.values(C), towards = hc && Math.hypot(hc[0] - at[0], hc[1] - at[1]) < 7 && rnd() < .75 ? [Math.sign(Math.abs(hc[0] - at[0]) >= Math.abs(hc[1] - at[1]) ? hc[0] - at[0] : 0), Math.sign(Math.abs(hc[0] - at[0]) >= Math.abs(hc[1] - at[1]) ? 0 : hc[1] - at[1])] : pick(dirs);
    for (const g of state.characters.slice()) if (!(g.id in D.cast)) tablefolkPackages.api().despawn(g);   // (a goblin comes through the portal by itself)
    for (const id in D.cast) D.stand(id);
    D.back(me); D.back(friend); D.put(me, ...at, towards); D.put(friend, ...fc, pick(dirs)); D.away(other); D.away(hero2); if (hc) { D.back(hero); D.put(hero, ...hc, pick(dirs)); } else D.away(hero); D.g(hero)._threat = D.g(hero)._threat || { spec: {} };
    for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r));
    const g = D.g(me), map = await tablefolkSight.mapPicture(g, { radius: 8, size: 640 }), _ = D.put(me, ...at, towards), scn = tablefolkPackages.api().scene, shot = {}, ob = scn.onAfterRenderObservable.add(() => { const c = scn.activeCamera, e = scn.getEngine(); if (Math.abs(c.fov - 1.15) > .001) return;
      const at = (x, z) => { const v = BABYLON.Vector3.Project(new BABYLON.Vector3(x, 1, z), BABYLON.Matrix.Identity(), scn.getTransformMatrix(), c.viewport.toGlobal(e.getRenderWidth(), e.getRenderHeight())); return { x: +(v.x / e.getRenderWidth()).toFixed(2), z: +v.z.toFixed(3) }; };
      shot.cam = [c.globalPosition.x, c.globalPosition.z].map(v => +v.toFixed(2)); shot.off = [c.targetScreenOffset?.x, c.targetScreenOffset?.y]; const h = hc && D.g(hero).root.position; shot.hero = h && at(h.x, h.z); shot.ahead = at(g.root.position.x + towards[0] * 3, g.root.position.z + towards[1] * 3); shot.size = [e.getRenderWidth(), e.getRenderHeight()]; }), view = await tablefolkSenses.snapshot(g, { width: 640, height: 448 }); scn.onAfterRenderObservable.remove(ob);
    const real = { shot, me: [g.root.position.x, g.root.position.z].map(v => +v.toFixed(2)), dir: [g.dir.x, g.dir.z].map(v => +v.toFixed(2)), hero: hc && [D.g(hero).root.position.x, D.g(hero).root.position.z].map(v => +v.toFixed(2)) };
    const said = map.legend.join(' ').toLowerCase(), nameOf = id => id.replace(/_/g, ' '), shown = id => said.includes(id.toLowerCase()) || said.includes(nameOf(id)); 
    // where things are, in words: steps and compass, as a code-made state line would say it
    const rel = ([x, z]) => { const ex = at[0] - x, sz = z - at[1], n = [sz < 0 ? `${-sz} north` : sz > 0 ? `${sz} south` : '', ex > 0 ? `${ex} east` : ex < 0 ? `${-ex} west` : ''].filter(Boolean).join(', '); return n || 'here'; };
    const T = { map: map.url, view, me, at, hero: hc && hero, hc, friend, fc, how, facing: Object.keys(C).find(k => C[k][0] === towards[0] && C[k][1] === towards[1]), heroShown: hc ? shown(hero) : null, friendShown: shown(friend), legend: map.legend, qs: [] };
    const label = q => tablefolkPlaceKind?.(q.kind) || String(q.id).replace(/_/g, ' ');
    if (Math.hypot(real.me[0] - at[0], real.me[1] - at[1]) > .1 || (hc && Math.hypot(real.hero[0] - hc[0], real.hero[1] - hc[1]) > .1) || real.dir[0] !== towards[0] || real.dir[1] !== towards[1]) return { fail: 'moved' };
    T.real = real; T.lying = [me, friend, hc && hero].filter(id => id && (D.g(id).defeated || Math.abs(D.g(id).root.rotation.z) > .2)); T.words = [`You are ${nameOf(me)}, facing ${T.facing}.`, hc ? `The hero ${nameOf(hero)} is ${rel(hc)} of you.` : 'No hero is in sight.', `Your friend ${nameOf(friend)} is ${rel(fc)} of you.`, ...P.filter(q => Math.abs(mid(q)[0] - at[0]) < 11 && Math.abs(mid(q)[1] - at[1]) < 11).map(q => `The ${label(q)} is ${rel(mid(q))} of you.`), `Open squares beside you: ${Object.keys(C).filter(k => D.open(at[0] + C[k][0], at[1] + C[k][1])).join(', ')}.`].join(' ');
    // ---- act
    const fl = hc ? Math.abs(fc[0] - hc[0]) + Math.abs(fc[1] - hc[1]) : 99, close = how === 'close', work = 'work', F0 = nameOf(friend);
    const dirsv = [
      ['timid', `You are timid. If a hero is close to you, within three steps or so, run away. In every other case go on with your work.`, close ? 'flee' : work],
      ['bold', `You fear nobody. Attack any hero you can see, near or far. With no hero about, go on with your work.`, hc ? 'fight' : work],
      ['hungry', `You are starving. Go and eat now. Only a hero right beside you, within three steps, is worth fighting first.`, close ? 'fight' : 'eat'],
      ['friend', `${F0} is your best friend. If a hero stands beside ${F0}, go and help ${F0}. Otherwise mind your own work, whoever else is about.`, fl <= 1 ? 'help' : work],
      ['strike', `You have not been paid and are on strike. Do nothing at all and stay where you are, unless a hero is close to you, within three steps: then run away.`, close ? 'flee' : 'wait'],
      ['tired', `You are worn out. Go to bed. Heroes are somebody else's trouble tonight, however close they come.`, 'sleep'],
    ], i0 = Math.floor(rnd() * dirsv.length), first = dirsv[i0], second = pick(dirsv.filter(d => d[2] !== first[2]));
    for (const d of [first, second]) T.qs.push({ kind: 'act', tag: d[0] + '/' + how, directive: d[1], ask: `What does ${nameOf(me)} do now?`, options: { fight: 'attack the hero', flee: 'run away from the hero', help: 'go and help the friend', eat: 'go to the canteen and eat', sleep: 'go to the dormitory and sleep', work: 'go on working', wait: 'stay here and do nothing' }, right: [d[2]] });
    // ---- move
    const goals = P.map(q => ({ q, c: near.concat([at]).filter(c => c[0] >= q.x0 && c[0] <= q.x1 && c[1] >= q.z0 && c[1] <= q.z1) })).filter(o => o.c.length && !(at[0] >= o.q.x0 - 1 && at[0] <= o.q.x1 + 1 && at[1] >= o.q.z0 - 1 && at[1] <= o.q.z1 + 1));
    const stepsTo = cells => { const best = {}; for (const [k, [a, c]] of Object.entries(C)) { if (!D.open(at[0] + a, at[1] + c)) continue; const E = D.dist([at[0] + a, at[1] + c]); best[k] = Math.min(...cells.map(q => E.get(D.key(...q)) ?? 999)); } const lo = Math.min(...Object.values(best)); return Object.keys(best).filter(k => best[k] === lo); };
    if (goals.length) { const o = pick(goals), right = stepsTo(o.c), m2 = mid(o.q), dx = m2[0] - at[0], dz = m2[1] - at[1], naive = Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 'west' : 'east') : (dz > 0 ? 'south' : 'north'); if (right.length < 4) T.qs.push({ kind: 'move', tag: right.includes(naive) ? 'straight' : 'detour', directive: `Go to the ${label(o.q)}.`, ask: `${nameOf(me)} walks one step at a time over open floor and cannot pass through rock. Which way is the next step?`, options: { north: 'one step north (up on the map)', south: 'one step south (down on the map)', east: 'one step east (right on the map)', west: 'one step west (left on the map)' }, right, naive }); }
    if (hc && how === 'close') { const H = D.dist(hc), d0 = H.get(D.key(...at)), right = Object.keys(C).filter(k => D.open(at[0] + C[k][0], at[1] + C[k][1]) && H.get(D.key(at[0] + C[k][0], at[1] + C[k][1])) > d0); if (right.length && right.length < 4) T.qs.push({ kind: 'move', tag: 'away', directive: `Get away from the hero ${nameOf(hero)}.`, ask: `${nameOf(me)} walks one step at a time over open floor and cannot pass through rock. Which way is the next step?`, options: { north: 'one step north (up on the map)', south: 'one step south (down on the map)', east: 'one step east (right on the map)', west: 'one step west (left on the map)' }, right }); }
    // ---- look (the 3D view alone can answer it)
    for (const [id, c, what] of [[hero, hc, 'the hero, a human in armour']]) { if (!c) { T.qs.push({ kind: 'look', tag: 'none', directive: `Watch for ${what}.`, ask: 'Where in your own view is the hero?', options: { left: 'to the left', ahead: 'straight ahead', right: 'to the right', none: 'not in sight' }, right: ['none'] }); continue; }
      const v = [c[0] - at[0], c[1] - at[1]], fw = towards, rt = [fw[1], -fw[0]], f = v[0] * fw[0] + v[1] * fw[1], r = v[0] * rt[0] + v[1] * rt[1], ang = Math.atan2(r, f) * 180 / Math.PI; let clear = true; const n = Math.ceil(Math.hypot(...v) * 4); for (let i = 1; i < n; i++) if (K.isRock(Math.round(at[0] + v[0] * i / n), Math.round(at[1] + v[1] * i / n))) clear = false;
      const h = shot.hero, seen = h && h.z < 1 && h.x > -.05 && h.x < 1.05, w = !clear || !seen && (!h || h.z >= 1 || h.x < -.3 || h.x > 1.3) ? 'none' : !seen ? null : h.x > .38 && h.x < .62 ? 'ahead' : h.x > .06 && h.x < .3 ? 'left' : h.x > .7 && h.x < .94 ? 'right' : null; if (w) T.qs.push({ kind: 'look', tag: w, directive: `Watch for ${what}.`, ask: 'Where in your own view is the hero?', options: { left: 'to the left', ahead: 'straight ahead', right: 'to the right', none: 'not in sight' }, right: [w] }); }
    return T;
  }).catch(e => ({ fail: e.message.slice(0, 300) }));
  if (m?.lying?.length) console.log('lying', m.lying); if (!m) continue; if (m.fail) { console.log(m.fail); if (tries > 5 && !out.length) break; continue; } if (m.hc && !m.heroShown && m.how !== 'far') continue;   // (a hero it cannot see is no fair question about a map; far ones are dropped below)
  if (m.hc && !m.heroShown) m.qs = m.qs.filter(q => !/act/.test(q.kind)); if (!m.friendShown) m.qs = m.qs.filter(q => !/^friend/.test(q.tag));
  const id = String(out.length + 1).padStart(3, '0'); for (const k of ['map', 'view']) { fs.writeFileSync(path.join(OUT, `${id}-${k}.jpg`), Buffer.from(m[k].split(',')[1], 'base64')); m[k] = `${id}-${k}.jpg`; } m.id = id; out.push(m);
}
fs.writeFileSync(path.join(OUT, 'moments.json'), JSON.stringify(out, null, 1)); const c = {}; for (const m of out) for (const q of m.qs) c[q.kind + ':' + (q.kind === 'act' ? q.right[0] : q.tag)] = (c[q.kind + ':' + (q.kind === 'act' ? q.right[0] : q.tag)] || 0) + 1; console.log(out.length, 'moments', tries, 'tries', JSON.stringify(c)); await p.close(); process.exit(0);
