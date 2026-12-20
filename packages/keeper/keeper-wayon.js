// keeper-wayon.js: no fight without a way on (2026-12-20). A first-time player sat for twelve minutes before an Inspector with an
// empty bar: every fighter dead, the kobolds hiding until he left, and furniture across the only way, so that he never left.
// Every second of a visit this looks at whether anything happens (a blow, a step, a trick). When nothing does:
//   beaten   whoever has next to nothing left gives up
//   brave    no fighter is left standing: the kobolds come out with their picks, instead of hiding
//   climb    a visitor whose way is blocked by furniture goes over it
//   dig      a visitor behind solid rock has brought a shovel, a square at a time
//   inside   after 45 seconds of nothing at all: they find another way in, to the furnace. Then it is defended, or goes out
// A visit that a reload interrupts goes on where it was (data, resume).
//   decide(s) -> { brave, act, id }           (no game in it: tools/keeper-wayon-test.mjs)
//   pathThrough(from, isGoal, cost) -> [{x, z}] | null    the cheapest way, through whatever stands there
//   createWayOn(ctx) -> { tick(), brave(), clear(), stats() }
export const WAY = { weak: .06, beaten: 5, alone: 3, stuck: 10, inside: 45 };
// s: { idle: seconds since anything happened, alone: seconds without a fighter, heroes: [{ id, hp, max, at: at the furnace, way: 'open' | 'blocked' | 'rock' | null (not looked at) }], kobolds }
export function decide(s) {
  const H = s.heroes, out = { brave: H.length > 0 && s.alone >= WAY.alone, act: '', id: '' }; if (!H.length) return { ...out, brave: false };
  const spent = H.find(h => h.hp / Math.max(1, h.max) <= WAY.weak); if (spent && s.idle >= WAY.beaten) return { ...out, act: 'beaten', id: spent.id };
  if (s.idle >= WAY.inside) { const h = H.find(h => !h.at) || H[0]; return { ...out, act: h.at ? '' : 'inside', id: h.at ? '' : h.id }; }
  if (s.idle >= WAY.stuck) { const b = H.find(h => h.way === 'blocked') || H.find(h => h.way === 'rock'); if (b) return { ...out, act: b.way === 'rock' ? 'dig' : 'climb', id: b.id }; }
  return out;
}
export function pathThrough(from, isGoal, cost, limit = 6000) {
  const key = (x, z) => x + ',' + z, best = new Map([[key(from.x, from.z), 0]]), back = new Map(), buckets = [[{ x: from.x, z: from.z }]];
  for (let c = 0, n = 0; c < buckets.length; c++) for (const q of buckets[c] || []) {
    const k = key(q.x, q.z); if (best.get(k) !== c) continue; if (++n > limit) return null;
    if (isGoal(q.x, q.z)) { const out = []; for (let p = q; p; p = back.get(key(p.x, p.z))) out.push({ x: p.x, z: p.z }); return out.reverse(); }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = q.x + dx, z = q.z + dz, w = cost(x, z); if (!(w > 0)) continue; const t = c + w, kk = key(x, z); if (best.has(kk) && best.get(kk) <= t) continue; best.set(kk, t); back.set(kk, q); (buckets[t] ||= []).push({ x, z }); }
  }
  return null;
}
const SAY = {
  beaten: ['I do believe that I have lost. How very novel.', 'Enough! There is more of me on your floor than in my armour.', 'I am sitting down. Put in your report that I chose to.'],
  dig: ['Did you think that a WALL would stop the school? We have brought a shovel.', 'Stand back. I got a badge for digging.'],
  climb: ['Who leaves furniture in a corridor? Over we go.', 'Excuse me. Coming over the top.'],
  inside: ['There was a back way all along. It said "Staff only".', 'We went round. It took a while. Nobody helped.'],
};
// ctx: heroes(), fighters(): the staff who can fight, kobolds(), hp(g) -> { hp, max }, posOf(g), heart(), heartHp(), isRock(x, z), edge(x, z), passable(x, z),
//   route(from, to) -> bool, dig(x, z), teleport(g, x, z), freeCell(x, z, r), busy() (a trick is on), still() (paused), speed(), say(g, t), narrate(t), toast(t, kind), beat(g)
export function createWayOn(ctx) {
  let last = '', at = 0, aloneAt = 0, brave = false, said = new Set(), clock = 0, prev = 0, from = new Map(); const tally = { beaten: 0, brave: 0, dig: 0, climb: 0, inside: 0 };
  const clear = () => { last = ''; at = aloneAt = clock; brave = false; said = new Set(); from = new Map(); };
  const pick = a => a[Math.floor(Math.random() * a.length)], r = p => ({ x: Math.round(p.x), z: Math.round(p.z) }), d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const speak = (g, k) => { if (said.has(k)) return; said.add(k); ctx.say(g, pick(SAY[k])); };
  const through = g => { const h = ctx.heart(); return pathThrough(r(ctx.posOf(g)), (x, z) => d({ x, z }, h) <= 2.2, (x, z) => ctx.edge(x, z) ? 0 : ctx.isRock(x, z) ? 12 : ctx.passable(x, z) ? 1 : 4); };
  function tick(now = performance.now()) {
    const dt = Math.min(2000, now - (prev || now)); prev = now; if (ctx.still()) return ''; clock += dt * ctx.speed();
    const H = ctx.heroes(); if (!H.length) { if (last) clear(); return ''; }
    // what counts as something happening: health anywhere, a trick, or a step that leads somewhere (two squares from where they stood)
    const sign = [ctx.heartHp(), ctx.busy() ? 1 : 0, ...H.concat(ctx.fighters(), ctx.kobolds()).map(g => g.id + ':' + ctx.hp(g).hp)].join('|');
    if (sign !== last) { last = sign; at = clock; }
    for (const g of H) { const p = ctx.posOf(g), q = from.get(g.id); if (!q || d(p, q) > 2) { from.set(g.id, { x: p.x, z: p.z }); at = clock; } }
    if (ctx.fighters().length) { aloneAt = clock; brave = false; }
    const idle = (clock - at) / 1000, h0 = ctx.heart();
    const s = { idle, alone: (clock - aloneAt) / 1000, kobolds: ctx.kobolds().length, heroes: H.map(g => { const q = ctx.hp(g), p = ctx.posOf(g), near = d(p, h0) <= 2.6; let way = null; if (idle >= WAY.stuck && !near) { const path = through(g); way = !path ? 'rock' : path.some(c => ctx.isRock(c.x, c.z)) ? 'rock' : path.slice(1, -1).some(c => !ctx.passable(c.x, c.z)) || !ctx.route(p, path.at(-1)) ? 'blocked' : 'open'; } return { id: g.id, hp: q.hp, max: q.max, at: near, way }; }) };
    const a = decide(s), g = H.find(g => g.id === a.id);
    if (a.brave && !brave) { brave = true; tally.brave++; if (s.kobolds) { ctx.narrate('There is nobody else left. The kobolds look at one another, and then at their picks.'); ctx.toast('⛏ The kobolds are coming out to fight! Heal them, and soak the visitors.', 'warn'); } }
    if (!a.act || !g) return ''; tally[a.act]++;
    if (a.act === 'beaten') { speak(g, 'beaten'); said.delete('beaten'); ctx.beat(g); at = clock; return 'beaten'; }
    if (a.act === 'inside') { const c = ctx.freeCell(h0.x, h0.z + 2, 3) || { x: h0.x, z: h0.z + 2 }; ctx.teleport(g, c.x, c.z); speak(g, 'inside'); from.delete(g.id); at = clock; return 'inside'; }
    const path = through(g); if (!path) return ''; speak(g, a.act);
    // one step of it: the first rock is dug, the first thing in the way is climbed
    const i = path.findIndex((c, n) => n > 0 && (ctx.isRock(c.x, c.z) || !ctx.passable(c.x, c.z)));
    if (i > 0 && ctx.isRock(path[i].x, path[i].z)) { ctx.teleport(g, path[i - 1].x, path[i - 1].z); ctx.dig(path[i].x, path[i].z); at = clock - (WAY.stuck - 2) * 1000; return 'dig'; }
    const over = (i > 0 ? path.slice(i) : path.slice(2)).find(c => !ctx.isRock(c.x, c.z) && ctx.passable(c.x, c.z)); if (over) ctx.teleport(g, over.x, over.z); from.delete(g.id); at = clock - (WAY.stuck - 3) * 1000; return 'climb';
  }
  return { tick, brave: () => brave, clear, stats: () => ({ ...tally, idle: Math.round((clock - at) / 1000) }) };
}
