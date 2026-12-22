// keeper-schemes.js: staff and prisoners who want things (2026-12-19). Only for a brain that does what it says
// (tablefolkAgency.acting(): 'middle' or 'strong'); with 'small' and 'none' nothing here runs, and the game is as it was.
// Now and then one of them makes a plan out of what happened to it (app/schemes-core.js: the turn, the check, the steps);
// this file lends the dungeon: what there is to take, where to put it, and the verbs, each with its limits.
//
//   const Z = createSchemes({ api, game })   game: what keeper.js lends
//   Z.seen() -> [{ id, doing }]  who is visibly up to something (the chip under the objective)
//   Z.tick()  once a second;  Z.turn(g, s) -> { ms } | null  a character's step (keeper.js urgent)
//   Z.hear(g, text) -> true  the boss speaks to somebody with a plan: answered knowing the true plan, and stopped or let go on
//   Z.saw(kind, x)  something happened (the log every plan grows from);  Z.card(g), Z.row(g)  what others may read of it
//   Z.missing(thing) -> '' | why not   ("The bucket is gone": the crane's cold water)
//   Z.settle()      a raid: everything taken is back in its place at once
// Limits: one plan at a time; gold at most a tenth of the hoard and 12, never under 30; what is taken is found by a kobold
// some minutes after and put back; nobody is freed twice in ten minutes; no plans in a raid, in a lesson about prisoners,
// in a staff meeting, or while the player is talking.

const THINGS = {   // where each has its home, how many may go, and what it looks like
  pie: { name: 'pie', from: 'hatchery', most: 4, color: '#c98a3c' },
  gold: { name: 'gold', from: 'hoard', most: 12, color: '#f0c83c' },
  bucket: { name: "the boss's bucket", names: ['bucket', 'cold water', 'bucket of cold water'], from: 'heart', color: '#8fa3b0' },
  blanket: { name: 'blanket', from: 'lair', color: '#b8483c' },
  spoon: { name: 'spoon', from: 'hatchery', color: '#c9ccd2' },
  ladle: { name: 'soup ladle', names: ['ladle'], from: 'hatchery', color: '#c9ccd2' },
  key: { name: 'lost property key', names: ['key'], from: 'prison', color: '#d8b04a' },
  feather: { name: 'tickling feather', names: ['feather'], from: 'torture', color: '#f3f0e6' },
  lute: { name: 'lute', from: 'torture', color: '#9a6a34' },
  book: { name: 'forbidden book', names: ['book'], from: 'library', color: '#5b3c8c' },
  wagebook: { name: 'wage book', names: ['ledger', 'wages book'], from: 'heart', color: '#2f5a46' },
};
const SHOWS = { dance: 'dance', laugh: 'laugh', cheer: 'cheer', bow: 'bow', sing: 'cheer', clap: 'clap', sulk: 'sit', wave: 'wave' };
const STOP = /\b(stop|don'?t|do not|put (?:it|that|them|this|those|my|the) .{0,20}back|give (?:it|that|them|me my|me the|my|the)\b.{0,20}back|bring (?:it|that|them|my) .{0,12}back|return (?:it|that|them|my|the)|drop it|enough|i forbid|call it off|cut it out|leave (?:it|that|them|him|her) alone|knock it off|hands off)\b/i;

const YESNO = /^\W*(yes|aye|ok|okay|sure|fine|granted|of course|very well|no|never|nope|certainly not)\b/i;

export function createSchemes({ api, game }) {
  const { R, KINDS, ROOM, gm, posOf, dist, byId, called, isRock, isImp, walkTo, heart, portal, gate, board, roomsOf, hatch, creatures, kobolds, heroes, captive, captives, held, piles, deposit, talk, narrate, badge, burst, splash, tell, soon, lesson, phase, busyGame, promised, wageOf, beds, slip, unlocked, onShelf, diary } = game, kit = () => game.kit();
  const W = window, B = () => W.BABYLON, C = W.TablefolkSchemes;
  const pick = a => a[Math.floor(Math.random() * a.length)], key = (x, z) => Math.round(x) + ',' + Math.round(z);
  const level = () => { try { return W.tablefolkAgency?.acting?.() || 'none'; } catch { return 'none'; } };
  const acts = () => { if (!W.tablefolkSchemesOn && !/[?&]schemes=1\b/.test(location.search)) return false; const l = level(); return l === 'middle' || l === 'strong'; };
  const gold = () => Math.floor(api.resource('gold'));
  const cap = s => String(s).replace(/^\w/, c => c.toUpperCase());

  // ---------------------------------------------------------------- what happened (each plan answers one of these)
  const seen = new Map();   // id ('*': everybody) -> [{ text, by, at }]
  function remember(id, text, by = 'world') { const l = seen.get(id) || []; if (l.at(-1)?.text === text) { l.at(-1).at = gm(); return; } l.push({ text, by, at: gm() }); if (l.length > 10) l.shift(); seen.set(id, l); }
  const MOOD = [   // the core's reasons (keeper-core.js adjust), as the character would tell them
    [/^soaked with cold water/, () => 'The boss had a bucket of cold water thrown over you.', 1], [/^picked up/, () => 'The boss had you picked up by the crane and dropped somewhere else.', 1],
    [/^paid promptly/, () => 'The boss paid your wages early.', 1], [/^paid late|^wages late/, () => 'The boss was late with your wages.', 1], [/^paid$/, () => 'The boss paid your wages.', 1], [/^not paid/, () => 'The boss did not pay your wages at all.', 1],
    [/^promised (.*), and got it/, m => `The boss promised you ${m[1]} when you were hired, and kept the promise.`, 1], [/^promised (.*), and it was a lie/, m => `The boss promised you ${m[1]} when you were hired, and it was a lie.`, 1],
    [/^hungry/, () => 'You went hungry: there was nothing in the canteen.', 0], [/^no bed/, () => 'There was no bed for you to sleep in.', 0], [/^grew stronger/, () => 'You trained, and grew stronger.', 0], [/^healed/, () => 'The boss had your wounds healed.', 1],
    [/^struck down a hero/, () => 'You struck down a hero with your own hands.', 0], [/^put in detention|^kept in detention/, () => 'The boss put you in detention.', 1], [/^struck by lightning/, () => 'The boss struck you with lightning.', 1],
    [/^insulted/, () => 'The boss sent somebody to tell you that you smell of old soup.', 1], [/^heard a joke/, () => 'The boss sent somebody to tell you a joke.', 1], [/^a kind word/, () => 'The boss sent you a kind word.', 1], [/^(\S+) was killed/, m => `${called(m[1])} was struck down by the heroes, and is gone.`, 0],
  ];
  function saw(kind, x = {}) {
    const n = x.id ? called(x.id) : '';
    if (kind === 'freed') remember('*', `The boss let the prisoner ${n} walk out by the front gate${x.gold ? ` with ${x.gold} gold of ours` : ''}.`, 'player');
    if (kind === 'dismissed') remember('*', `The boss sent ${n} away for good.`, 'player');
    if (kind === 'risen') remember('*', `The prisoner ${called(x.was)} was never collected, and is now ${n}, a skeleton on the staff.`);
    if (kind === 'converted') remember('*', `The hero ${n} changed sides, and now gets the same wages as honest villains.`);
    if (kind === 'secret') remember('*', `The prisoner ${n} cracked in detention and told the boss a secret.`, 'player');
    if (kind === 'hired') remember(x.id, `The boss hired you for ${x.wage} gold a pay day.`, 'player');
    if (kind === 'room') remember('*', `The boss had a new ${x.label} built.`);
    if (kind === 'captured') remember(x.id, 'You came to put out the furnace, were beaten, and were handed in as lost property: you sit on a damp shelf between an umbrella and one glove.', 'player');
    if (kind === 'questioned') remember(x.id, `The boss questioned you ${x.device === 'shelf' ? 'on your shelf' : `with ${x.label}`}: "${C.clip(x.words, 90)}"`, 'player');
  }
  const answered = new Map();   // id -> the happenings it has already made a plan of
  function happened(g) {
    const out = (seen.get('*') || []).slice(-3).concat(seen.get(g.id) || []), c = R.get(g.id);
    for (const w of c?.why || []) for (const [re, f, p] of MOOD) { const m = String(w.why).match(re); if (m) { out.push({ text: f(m), by: p ? 'player' : 'world', at: w.at }); break; } }
    const last = new Map(); for (const e of out.sort((a, b) => a.at - b.at)) { const was = last.get(e.text); last.delete(e.text); last.set(e.text, { ...e, n: (was?.n || 0) + 1 }); }
    const old = answered.get(g.id) || []; return [...last.values()].filter(e => !old.some(([t, at]) => t === e.text && at >= e.at)).map(e => ({ ...e, text: e.n > 1 ? e.text.replace(/\.?$/, ` (${e.n} times).`) : e.text })).slice(-7);
  }

  // ---------------------------------------------------------------- places
  const placesNow = () => [{ id: 'furnace', name: 'furnace', names: ['heart'], c: heart() }, { id: 'portal', name: 'portal', c: portal() }, { id: 'gate', name: 'front gate', names: ['gate'], c: gate() }, { id: 'board', name: 'notice board', names: ['board'], c: board() },
    ...roomsOf().map(r => ({ id: r.id, name: r.id, names: [ROOM[r.kind].label], kind: r.kind, cells: r.cells }))].filter(p => p.c || p.cells);
  const reach = (g, x, z) => { try { const p = posOf(g); return dist(p, { x, z }) < 1.2 || !!W.findRoute?.(new (B().Vector3)(Math.round(p.x), 0, Math.round(p.z)), new (B().Vector3)(x, 0, z))?.length; } catch { return true; } };
  // a free square at a place ("behind" the furnace, by the wall of a room), one its body can get to
  // (trodden: how often somebody came by each square: a trap goes where people walk, not into a quiet corner)
  const trodden = new Map(), stood = new Map();
  function footsteps() { for (const g of creatures().concat(kobolds())) { const p = posOf(g), k = key(p.x, p.z); if (stood.get(g.id) !== k) { stood.set(g.id, k); trodden.set(k, (trodden.get(k) || 0) + 1); } } if (trodden.size > 900) trodden.clear(); }
  function spot(g, id, taken = null, busy = false) {
    const p = placesNow().find(p => p.id === id); if (!p) return null;
    const ok = c => !isRock(c.x, c.z) && W.cellPassable?.(c.x, c.z) && !W.occupantAt?.(c.x, c.z, g) && !(taken && loose.some(l => key(l.x, l.z) === key(c.x, c.z)));
    let cs = p.cells?.slice() || []; if (!cs.length) for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) if (Math.hypot(x, z) >= (id === 'furnace' ? 2.6 : 1)) cs.push({ x: Math.round(p.c.x) + x, z: Math.round(p.c.z) + z });
    const from = p.c || posOf(g); cs = cs.filter(ok).sort((a, b) => dist(a, from) - dist(b, from) + (Math.random() - .5) * 1.5);
    if (busy) { const h = c => trodden.get(key(c.x, c.z)) || 0; cs.sort((a, b) => h(b) - h(a)); }
    return cs.slice(0, 8).find(c => reach(g, c.x, c.z)) || null;
  }
  const whereIs = g => { const p = posOf(g), r = placesNow().map(q => ({ q, d: q.cells ? Math.min(...q.cells.map(c => dist(c, p))) : dist(q.c, p) })).sort((a, b) => a.d - b.d)[0]; return r && r.d < 4 ? r.q : null; };

  // ---------------------------------------------------------------- the things: in hands, or lying where somebody put them
  const hands = new Map();   // id -> { thing: n }
  const loose = [];          // { thing, n, x, z, at, by, since, mesh, text }
  const mats = new Map(), fx = new Set();
  function mat(hex) { if (mats.has(hex)) return mats.get(hex); const m = new (B().StandardMaterial)('scheme_' + hex, api.scene); m.diffuseColor = B().Color3.FromHexString(hex); m.diffuseColor.scaleInPlace(.55); m.emissiveColor = m.diffuseColor.scale(.3); m.specularColor = B().Color3.Black();   // (the furnace's lamps burned a grey bucket white)
    mats.set(hex, m); return m; }
  function shape(thing, n = 1) {
    const M = B().MeshBuilder, S = api.scene, root = new (B().TransformNode)('scheme_' + thing, S), col = THINGS[thing]?.color || '#c9b56a';
    const add = (m, hex = col) => { m.material = mat(hex); m.parent = root; m.isPickable = false; return m; };
    const cyl = (d, h, y, x = 0, z = 0, hex, d2 = d) => { const m = add(M.CreateCylinder('s', { diameterBottom: d, diameterTop: d2, height: h, tessellation: 14 }, S), hex); m.position.set(x, y, z); return m; };
    if (thing === 'pie') for (let i = 0; i < Math.min(4, n); i++) { cyl(.5, .13, .07 + i * .2, (i % 2) * .05, 0, '#a8672a', .58); cyl(.5, .06, .16 + i * .2, (i % 2) * .05, 0, '#e2b066'); }
    else if (thing === 'gold') { const s = add(M.CreateSphere('s', { diameter: .5, segments: 8 }, S), '#8a6234'); s.scaling.y = .8; s.position.y = .2; cyl(.18, .12, .44, 0, 0, '#8a6234'); for (let i = 0; i < Math.min(8, n); i++) cyl(.13, .04, .03, .34 * Math.cos(i * 1.9), .34 * Math.sin(i * 1.9)); }
    else if (thing === 'bucket') { cyl(.34, .4, .2, 0, 0, col, .5); cyl(.44, .02, .38, 0, 0, '#3c7fb0'); const t = add(M.CreateTorus('s', { diameter: .46, thickness: .03, tessellation: 16 }, S), '#5a6670'); t.position.y = .44; t.rotation.z = 1.2; }
    else if (thing === 'trap') { cyl(.09, 2, 1, .3, 0, '#7a5a34'); cyl(.5, .05, .03, .3, 0, '#7a5a34'); const b = cyl(.26, .32, 2.13, .14, 0, THINGS.bucket.color, .38); b.rotation.z = .35; const w = cyl(.33, .03, 2.26, .09, 0, '#3c7fb0'); w.rotation.z = .35; }   // (balanced on a pole)
    else if (thing === 'blanket') { const m = cyl(.3, .7, .16); m.rotation.z = Math.PI / 2; const b = cyl(.31, .1, .16, .12, 0, '#e8d8b0'); b.rotation.z = Math.PI / 2; }
    else if (thing === 'book' || thing === 'wagebook') { const m = add(M.CreateBox('s', { width: .42, height: .12, depth: .54 }, S)); m.position.y = .07; const p = add(M.CreateBox('s', { width: .4, height: .08, depth: .5 }, S), '#efe6cc'); p.position.set(.025, .07, 0); }
    else if (thing === 'lute') { const s = add(M.CreateSphere('s', { diameter: .5, segments: 10 }, S)); s.scaling.y = .4; s.position.y = .12; const k = add(M.CreateBox('s', { width: .08, height: .06, depth: .6 }, S), '#5a3a1c'); k.position.set(0, .16, .45); }
    else if (thing === 'feather') { const f = add(M.CreateSphere('s', { diameter: .7, segments: 8 }, S)); f.scaling.set(.18, .08, 1); f.position.y = .1; }
    else if (thing === 'mess') { const a = cyl(.95, .02, .02, 0, 0, '#e6cf5a'); a.scaling.z = .75; cyl(.4, .02, .025, .5, .2, '#e6cf5a'); cyl(.25, .02, .025, -.45, -.3, '#e6cf5a'); }
    else if (thing === 'hole') { cyl(.8, .02, .02, 0, 0, '#0a0608'); for (let i = 0; i < 6; i++) { const s = add(M.CreateSphere('s', { diameter: .2, segments: 5 }, S), '#5a4a3a'); s.position.set(.5 * Math.cos(i), .07, .5 * Math.sin(i)); } }
    else { const k = add(M.CreateBox('s', { width: .07, height: .05, depth: .55 }, S)); k.position.y = .05; const s = add(M.CreateSphere('s', { diameter: thing === 'key' ? .2 : .26, segments: 8 }, S)); s.scaling.y = .4; s.position.set(0, .06, .34); }
    fx.add(root); return root;
  }
  const drop = m => { if (!m) return; fx.delete(m); try { m.dispose(false, false); } catch {} };
  const holds = id => hands.get(id) || {};
  function carry(id) { const g = byId(id), h = hands.get(id); if (h?._mesh) { drop(h._mesh); h._mesh = null; } const t = h && Object.keys(h).find(k => THINGS[k] && h[k] > 0); if (!g || !t) return; const m = shape(t, h[t]); m.parent = g.root; m.position.set(0, (g.height || 1.2) * .55, .38); Object.defineProperty(h, '_mesh', { value: m, writable: true, enumerable: false, configurable: true }); }
  function take(id, thing, n) { const h = hands.get(id) || {}; h[thing] = (h[thing] || 0) + n; hands.set(id, h); carry(id); }
  function give(id, thing) { const h = hands.get(id); const n = h?.[thing] || 0; if (n) { delete h[thing]; carry(id); } return n; }
  const gone = thing => loose.some(l => l.thing === thing) || [...hands.values()].some(h => h[thing] > 0);
  const homeOf = t => { const f = THINGS[t].from; return f === 'heart' ? 'furnace' : f === 'hoard' ? (roomsOf('treasury')[0]?.id || 'furnace') : roomsOf(f)[0]?.id; };
  const stock = t => {   // how many may be taken now
    if (!homeOf(t)) return 0; if (t === 'gold') return Math.max(0, Math.min(THINGS.gold.most, Math.floor(gold() / 10), gold() - 30) - loose.filter(l => l.thing === 'gold').reduce((a, l) => a + l.n, 0));
    if (t === 'pie') return Math.min(THINGS.pie.most, Math.max(0, Math.max(0, ...roomsOf('hatchery').map(r => Math.floor(hatch().get(r.id)?.food || 0))) - 1));
    if (t === 'bucket' && !unlocked('slap')) return 0; return gone(t) ? 0 : 1;
  };
  function home(thing, n) { if (thing === 'gold') { deposit(n); piles(); } else if (thing === 'pie') { const r = roomsOf('hatchery')[0], h = r && hatch().get(r.id); if (h) h.food = Math.min(h.max, h.food + n); } }
  // (the words over its head make way: the bubble covered the goblin and half the bucket, 2026-12-19)
  const hush = id => { const g = byId(id); for (const b of api.state.bubbles || []) if (g && b.node === g.root && !b.thought) b.ttl = Math.min(b.ttl, .25); };
  // what it says over the step is read first, then the thing is put down in plain sight
  const beat = st => { st.beat ||= performance.now() + (st.say ? 2600 : 600); return performance.now() < st.beat ? { ms: 700 } : null; };
  function putDown(id, thing, x, z, at, extra = {}) { hush(id); const n = extra.n || give(id, thing) || 1, l = { thing, n, x, z, at, by: id, since: performance.now(), ...extra }; l.mesh = shape(thing === 'bucket' && extra.armed ? 'trap' : thing, n); l.mesh.position.set(x, (api.state.terrainTopY ?? 0) + .02, z); l.mesh.rotation.y = Math.random() * 6; loose.push(l); return l; }
  function away(l) { const i = loose.indexOf(l); if (i >= 0) loose.splice(i, 1); drop(l.mesh); if (l.note) try { W.tablefolk.disposeWorldObject(l.note); api.state.props = api.state.props.filter(o => o !== l.note); } catch {} }
  const nameOf = (t, n = 1) => t === 'gold' ? `${n} gold` : t === 'pie' ? (n > 1 ? `${n} pies` : 'a pie') : THINGS[t]?.name.startsWith('the ') ? THINGS[t].name : 'the ' + (THINGS[t]?.name || t);
  const placeName = id => { const p = placesNow().find(p => p.id === id); return 'the ' + (p?.name || id); };
  // everything back where it belongs
  function settle() { for (const l of loose.slice()) if (THINGS[l.thing]) { home(l.thing, l.n); away(l); } for (const [id, h] of hands) { for (const t of Object.keys(h)) home(t, h[t]); drop(h._mesh); hands.delete(id); } }
  // a kobold finds what was left lying, some minutes after its plan is over
  function findLoose() {
    for (const l of loose.slice()) {
      const old = performance.now() - l.since, done = !S.live().some(p => p.who === l.by); if (!done || old < (l.thing === 'mess' ? 120000 : 180000)) continue;
      const k = kobolds()[0]; away(l); if (THINGS[l.thing]) home(l.thing, l.n);
      if (THINGS[l.thing]) { burst(l.x, l.z, [1, .85, .5], 60); narrate(`${k ? called(k) : 'A kobold'} has found ${nameOf(l.thing, l.n)} by ${placeName(l.at)}, and put ${l.n > 1 ? 'them' : 'it'} back.`); } return;
    }
    for (const [id, h] of hands) if (!S.of(id)) { for (const t of Object.keys(h)) home(t, h[t]); drop(h._mesh); hands.delete(id); }
  }

  // ---------------------------------------------------------------- walking, and the other one in a step
  const drawn = new Map();   // id -> { until, text }: kept standing by somebody else's step
  async function walk(id, x, z, label, near = 1.2) {
    const g = byId(id); if (!g) return { fail: 'you are not there' }; if (shelfBound(id) && !walkers.has(id)) return null; const s = kit().S(g); if (g.pose?.mode === 'lie') kit().wake(g, s);
    if (dist(posOf(g), { x, z }) <= near && !g.turnMove) return null;
    const r = await kit().goTo(g, s, x, z, label); if (r.done && dist(posOf(g), { x, z }) <= near + .6) return null;
    if (r.fail) { g._schemeStuck = (g._schemeStuck || 0) + 1; if (g._schemeStuck > 3) { g._schemeStuck = 0; return { fail: `there is no way to ${label}` }; } }
    return { ms: Math.min(1500, r.ms || 1200) };
  }
  async function toPlace(id, st, at = st.to ?? st.at) {
    const g = byId(id); if (!st.spot || st.spotFor !== at) { st.spot = spot(g, at, true, st.act === 'trap' || st.act === 'spoil'); st.spotFor = at; } if (!st.spot) return { fail: `there is no way to ${placeName(at)}` };
    return walk(id, st.spot.x, st.spot.z, placeName(at));
  }
  async function toPerson(id, who) {
    const g = byId(id), o = byId(who); if (!o || o.defeated) return { fail: `${called(who)} is not here any more` }; if (held.includes(o)) return { fail: `${called(who)} is hanging from the crane` };
    if (dist(posOf(g), posOf(o)) <= 1.9 && !g.turnMove) { face(g, o); face(o, g); drawn.set(who, { until: performance.now() + 4500, text: `talking with ${called(g)}` }); return null; }
    drawn.set(who, { until: performance.now() + 2500, text: `waiting for ${called(g)}` });
    if (shelfBound(id)) { if (shelfBound(who)) return null; const q = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => ({ x: Math.round(posOf(g).x) + a, z: Math.round(posOf(g).z) + b })).find(c => !isRock(c.x, c.z) && W.cellPassable?.(c.x, c.z) && !W.occupantAt?.(c.x, c.z, o) && reach(o, c.x, c.z)); drawn.get(who).text = `seeing what ${called(g)} wants`; return q ? (await walk(who, q.x, q.z, called(id), .9)) || { ms: 500 } : { fail: `${called(who)} cannot get to you` }; }
    const c = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => ({ x: Math.round(posOf(o).x) + a, z: Math.round(posOf(o).z) + b })).filter(c => !isRock(c.x, c.z) && W.cellPassable?.(c.x, c.z) && !W.occupantAt?.(c.x, c.z, g)).sort((a, b) => dist(a, posOf(g)) - dist(b, posOf(g))).find(c => reach(g, c.x, c.z));
    if (!c) return { fail: `there is no way to ${called(who)}` }; return (await walk(id, c.x, c.z, called(who), .9)) || { ms: 500 };
  }
  function face(g, o) { try { const p = posOf(g), q = posOf(o), dx = q.x - p.x, dz = q.z - p.z; if (Math.abs(dx) + Math.abs(dz) > .3) W.setCharacterFacing?.(g, new (B().Vector3)(Math.abs(dx) >= Math.abs(dz) ? Math.sign(dx) : 0, 0, Math.abs(dz) > Math.abs(dx) ? Math.sign(dz) : 0)); } catch {} }
  const doing = (id, text) => { const g = byId(id); if (g) kit().setDoing(g, kit().S(g), text); };
  const clip = (id, n) => { try { api.playClip(byId(id), n, { loop: false }); } catch {} };
  const mood = (id, d, why) => { if (R.get(id)) R.adjust(id, d, why); };
  const shelfBound = id => { const g = byId(id); return !!g && captive(g); };
  const notHeld = (st, sim) => sim.hold.has(st.thing) ? '' : 'not held';
  const fixedTo = (st, sim, place) => sim.captive && place && place !== sim.captive ? 'you are locked in lost property' : '';
  const others = (id, n = 2) => creatures().filter(o => o.id !== id && !captive(o)).sort(() => Math.random() - .5).slice(0, n).map(o => o.id);

  // ---------------------------------------------------------------- the verbs
  const verbs = {
    go: { args: { to: 'place?', at: 'place?' }, seen: false, needs: (st, sim) => fixedTo(st, sim, st.to || st.at), offers: () => [], label: st => st.to || st.at ? `go to ${placeName(st.to || st.at)}` : 'walk about', async run(id, st) { const at = st.to || st.at; if (!at) return { done: true, ms: 300 }; doing(id, `on the way to ${placeName(at)}`); return (await toPlace(id, st, at)) || { done: true, ms: 800, text: `went to ${placeName(at)}` }; } },   // (not listed: some models write it anyway)
    take: { form: '{"act":"take","thing":<thing>,"n":<how many, for pies or gold>}   go where it is and take it, hoping nobody looks', args: { thing: 'thing', n: 'number?' }, seen: false,
      needs: (st, sim) => { const t = sim.things.get(st.thing); return sim.hold.has(st.thing) ? 'you have it already' : !t || !t.n ? `there is no ${st.thing} to take` : fixedTo(st, sim, t.home); },
      after: (st, sim) => { sim.hold.add(st.thing); const t = sim.things.get(st.thing); st.n = Math.min(st.n || (st.thing === 'gold' ? 5 : 1), t.n); t.n = 0; },
      offers: (id, sc) => sc.things.filter(t => t.n).sort(() => Math.random() - .5).slice(0, 5).map(t => ({ act: 'take', thing: t.id, n: t.id === 'pie' ? Math.min(3, t.n) : t.id === 'gold' ? Math.min(6, t.n) : 1 })),
      label: st => `take ${nameOf(st.thing, st.n || 1)}`,
      async run(id, st) {
        if (shelfBound(id)) { take(id, st.thing, 1); badge(byId(id), 'has a spoon!'); return { done: true, ms: 1500, text: `took out a ${st.thing} hidden up a sleeve` }; }
        const at = homeOf(st.thing); if (!at) return { fail: `there is no ${st.thing} any more` }; doing(id, `on the way to ${placeName(at)}, whistling`);
        const w = await toPlace(id, st, at); if (w) return w; const n = Math.min(st.n || 1, stock(st.thing)); if (!n) return { fail: `there is no ${st.thing} left to take` };
        if (st.thing === 'gold') api.resource('gold', -n); if (st.thing === 'gold') piles(); if (st.thing === 'pie') { const r = roomsOf('hatchery').sort((a, b) => hatch().get(b.id).food - hatch().get(a.id).food)[0]; hatch().get(r.id).food -= n; }
        clip(id, 'pickup'); api.sound('pickup', byId(id)); take(id, st.thing, n); badge(byId(id), `takes ${nameOf(st.thing, n)}`); doing(id, `carrying ${nameOf(st.thing, n)} under one arm`); return { done: true, ms: 1800, text: `took ${nameOf(st.thing, n)}` };
      } },
    put: { form: '{"act":"put","thing":<thing>,"at":<place>}   leave it there, where it can be found', args: { thing: 'thing', at: 'place' }, seen: true,
      needs: (st, sim) => notHeld(st, sim) || fixedTo(st, sim, st.at), after: (st, sim) => sim.hold.delete(st.thing),
      offers: (id, sc) => sc.places.slice().sort(() => Math.random() - .5).slice(0, 3).map(p => ({ act: 'put', thing: '*', at: p.id })),
      label: st => st.thing === '*' ? `put what you took by ${placeName(st.at)}` : `put ${nameOf(st.thing, st.n || 1)} by ${placeName(st.at)}`,
      async run(id, st) {
        if (st.thing === '*') st.thing = Object.keys(holds(id))[0]; if (!holds(id)[st.thing]) return { fail: `you do not have ${nameOf(st.thing)}` }; doing(id, `carrying ${nameOf(st.thing, holds(id)[st.thing])} to ${placeName(st.at)}`);
        const w = await toPlace(id, st, st.at) || beat(st); if (w) return w; const p = posOf(byId(id)), n = holds(id)[st.thing], c = st.behind || [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ x: Math.round(p.x) + a, z: Math.round(p.z) + b })).find(c => !isRock(c.x, c.z) && !loose.some(l => key(l.x, l.z) === key(c.x, c.z))) || p;
        clip(id, 'pickup'); putDown(id, st.thing, c.x, c.z, st.at); burst(c.x, c.z, [1, .85, .5], 40); return { done: true, ms: 1800, text: `put ${nameOf(st.thing, n)} by ${placeName(st.at)}` };
      } },
    give: { form: '{"act":"give","thing":<thing>,"to":<person>}   walk up to them and hand it over', args: { thing: 'thing', to: 'person' }, seen: true,
      needs: (st, sim) => notHeld(st, sim), after: (st, sim) => sim.hold.delete(st.thing),
      offers: (id, sc) => sc.people.slice().sort(() => Math.random() - .5).slice(0, 2).map(p => ({ act: 'give', thing: '*', to: p.id })),
      label: st => `give ${st.thing === '*' ? 'what you took' : nameOf(st.thing, st.n || 1)} to ${st.to === 'boss' ? 'the boss' : called(st.to)}`,
      async run(id, st) {
        if (st.thing === '*') st.thing = Object.keys(holds(id))[0]; if (!holds(id)[st.thing]) return { fail: `you do not have ${nameOf(st.thing)}` }; const n = holds(id)[st.thing], what = nameOf(st.thing, n), me = called(id);
        if (st.to === 'boss') { const w = await toPlace(id, st, 'furnace'); if (w) return w; give(id, st.thing); home(st.thing, n); clip(id, 'bow'); narrate(`${me} presents you with ${what}. It was yours already.`); return { done: true, ms: 2200, text: `gave the boss ${what}` }; }
        doing(id, `bringing ${what} to ${called(st.to)}`); const w = await toPerson(id, st.to); if (w) return w; give(id, st.thing); clip(id, 'pickup');
        remember(st.to, `${me} gave you ${what}.`); badge(byId(st.to), st.thing === 'pie' ? 'eats!' : `gets ${what}`);
        if (st.thing === 'pie') mood(st.to, 5, `was given a pie by ${me}`); else if (st.thing === 'gold') { mood(st.to, 6, `was given gold by ${me}`); putDown(st.to, 'gold', Math.round(posOf(byId(st.to)).x), Math.round(posOf(byId(st.to)).z), whereIs(byId(st.to))?.id || 'furnace', { n }); } else { mood(st.to, 2, `was given ${what} by ${me}`); const p = posOf(byId(st.to)); putDown(st.to, st.thing, Math.round(p.x), Math.round(p.z), whereIs(byId(st.to))?.id || 'furnace', { n }); }
        return { done: true, ms: 2200, text: `gave ${called(st.to)} ${what}` };
      } },
    say: { form: '{"act":"say","to":<person>,"text":"<your words>"}   go to them and say it (gossip, a lie, a compliment, a dare)', args: { to: 'person', text: 'text' }, seen: false,
      offers: id => others(id).map(o => ({ act: 'say', to: o })), label: st => st.to === 'boss' ? 'tell the boss something' : `go and say something to ${called(st.to)}`,
      async run(id, st) {
        const text = st.text || st.say || 'Psst.', me = called(id); if (st.to === 'boss') { api.sound('pop', byId(id)); tell(byId(id), text); return { done: true, ms: 3500, text: `said to the boss: "${text}"` }; }
        doing(id, `looking for ${called(st.to)}`); const w = await toPerson(id, st.to); if (w) return w; line(id, text); remember(st.to, `${me} said to you: "${C.clip(text, 120)}"`); setTimeout(() => { const o = byId(st.to); if (o) badge(o, pick(['!', '?!', '…'])); }, 2200); return { done: true, ms: 4200, text: `said to ${called(st.to)}: "${C.clip(text, 80)}"` };
      } },
    recruit: { form: '{"act":"recruit","who":<person>,"text":"<how you ask>"}   ask them to join in; they say yes or no, and come along if yes', args: { who: 'person', text: 'text' }, seen: true, answers: true,
      needs: (st, sim) => st.who === 'boss' ? 'the boss cannot be recruited: use "ask"' : '',
      offers: id => others(id, 1).map(o => ({ act: 'recruit', who: o })), label: st => `talk ${called(st.who)} into helping`,
      async run(id, st, p) {
        doing(id, `looking for ${called(st.who)}`); const w = await toPerson(id, st.who); if (w) return w; const o = byId(st.who), text = st.text || st.say || 'Psst. Want to help?';
        if (!st.asked) { st.asked = true; if (st.text) line(id, text); st.answer = join(p, o, text); st.answer.then(a => { st.got = a; }); }
        drawn.set(st.who, { until: performance.now() + 2500, text: `listening to ${called(id)}` }); if (!st.got) return { ms: 900 };
        const a = st.got; setTimeout(() => line(st.who, a.say), 900); if (a.yes) { if (!isImp(o) && !captive(o)) p.helpers.push(st.who); remember(st.who, `${called(id)} talked you into a scheme: ${p.want}.`); } else remember(st.who, `${called(id)} asked you to join a scheme (${p.want}), and you said no.`);
        return { done: true, ms: 4200, answer: a.yes ? 'yes' : 'no', text: `asked ${called(st.who)} to help, who said ${a.yes ? 'yes' : 'no'}` };
      } },
    ask: { form: '{"act":"ask","text":"<what you ask the boss>","gold":<n, only if you ask for gold>}   ask your boss to their face; they answer yes or no', args: { text: 'text', gold: 'number?' }, seen: true, answers: true,
      offers: () => [{ act: 'ask' }], label: () => 'ask the boss for something, to their face', most: 60000,
      async run(id, st) {
        doing(id, 'waiting for an answer from you'); if (!st.asked) {
          st.asked = performance.now(); const text = st.text || st.say || 'Boss? A word?', n = st.gold = Math.min(20, st.gold || +(text.match(/\b(\d{1,2}) gold\b/)?.[1] || 0)); badge(byId(id), '✋');
          st.line = tell(byId(id), text, [{ label: n ? `Yes: give ${n} gold` : 'Yes', run: () => answer(st, id, true) }, { label: 'No', run: () => answer(st, id, false) }]);
        }
        if (st.got) return { done: true, ms: 1500, answer: st.got, text: `asked the boss "${C.clip(st.text || st.say, 70)}", who said ${st.got}` };
        if (performance.now() - st.asked > 45000) { talk.close(st.line); remember(id, `You asked the boss "${C.clip(st.text || st.say, 80)}", and got no answer.`, 'player'); return { done: true, answer: 'no', text: 'asked the boss, who said nothing' }; } return { ms: 1200 };
      } },
    write: { form: '{"act":"write","text":"<a note of up to 15 words>","at":<place>}   pin up a note there, signed or not', args: { text: 'text', at: 'place' }, seen: true, needs: (st, sim) => fixedTo(st, sim, st.at),
      offers: (id, sc) => [{ act: 'write', at: pick(sc.places).id }], label: st => `leave a note by ${placeName(st.at)}`,
      async run(id, st) {
        const text = C.clip(st.text || st.say || 'I know what you did.', 110); doing(id, 'writing something, with their tongue out'); const w = await toPlace(id, st, st.at); if (w) return w; const p = st.spot; for (const l of loose.filter(l => l.thing === 'note')) if (loose.filter(q => q.thing === 'note').length > 2) away(l);
        let m = null; try { m = W.tablefolk.makeObject('note', p.x, p.z, { html: `<h2>NOTICE</h2><p>${text.replace(/[<>&]/g, ' ')}</p>` }); } catch (e) { console.warn('[schemes] note', e); } loose.push({ thing: 'note', n: 1, x: p.x, z: p.z, at: st.at, by: id, since: performance.now(), note: m, text });
        api.sound('pop', byId(id)); talk.add({ who: `A note by ${placeName(st.at)}`, text }); clip(id, 'pickup'); for (const o of creatures()) if (o.id !== id) remember(o.id, `There is a note by ${placeName(st.at)}: "${text}"`); return { done: true, ms: 2500, text: `left a note by ${placeName(st.at)}: "${text}"` };
      } },
    trap: { form: '{"act":"trap","at":<place>}   balance the bucket (you must hold it) so that the next one who comes by is soaked', args: { at: 'place' }, seen: true, needs: (st, sim) => sim.hold.has('bucket') ? fixedTo(st, sim, st.at) : (st.thing = 'bucket', 'not held'), after: (st, sim) => { delete st.thing; sim.hold.delete('bucket'); },
      offers: (id, sc) => sc.things.some(t => t.id === 'bucket' && t.n) ? [{ act: 'trap', at: pick(sc.places).id }] : [], label: st => `balance the bucket over ${placeName(st.at)} for the next one who comes by (take the bucket first)`,
      async run(id, st) { if (!holds(id).bucket) return { fail: 'you do not have the bucket' }; doing(id, `balancing a bucket over ${placeName(st.at)}`); const w = await toPlace(id, st, st.at) || beat(st); if (w) return w; clip(id, 'pickup'); putDown(id, 'bucket', st.spot.x, st.spot.z, st.at, { armed: performance.now() + 5000 }); st.done = true; return { done: true, ms: 2500, text: `balanced the boss's bucket by ${placeName(st.at)}, for the next one who comes by` }; } },
    spoil: { form: '{"act":"spoil","at":<place>}   make a mess there with custard; the next one steps in it', args: { at: 'place' }, seen: true, needs: (st, sim) => fixedTo(st, sim, st.at),
      offers: (id, sc) => [{ act: 'spoil', at: pick(sc.places).id }], label: st => `make a mess by ${placeName(st.at)} with custard`,
      async run(id, st) { if (loose.filter(l => l.thing === 'mess').length > 2) return { fail: 'there is no custard left' }; doing(id, 'stirring something yellow'); const w = await toPlace(id, st, st.at) || beat(st); if (w) return w; clip(id, 'cast'); putDown(id, 'mess', st.spot.x, st.spot.z, st.at, { n: 1, armed: performance.now() + 6000 }); return { done: true, ms: 2200, text: `spilled custard by ${placeName(st.at)}` }; } },
    dig: { form: '{"act":"dig","at":<place>}   dig a small secret hole in the wall there (a spoon or a kobold\'s claws needed)', args: { at: 'place' }, seen: true, needs: (st, sim) => sim.digs || sim.hold.has('spoon') ? '' : (st.thing = 'spoon', 'not held'), after: st => { delete st.thing; },
      offers: () => [], label: st => `dig a secret hole by ${placeName(st.at)}`, most: 60000,
      async run(id, st) { doing(id, 'scratching at the wall and humming loudly'); if (!captive(byId(id))) { const w = await toPlace(id, st, st.at); if (w) return w; } st.n = (st.n || 0) + 1; clip(id, 'attack'); api.sound('keeper_dig', byId(id)); if (st.n < 5) return { ms: 2200 }; const p = captive(byId(id)) ? posOf(byId(id)) : st.spot; putDown(id, 'hole', Math.round(p.x), Math.round(p.z), st.at, { n: 1 }); return { done: true, ms: 1500, text: `dug a hole by ${placeName(st.at)}` }; } },
    guard: { form: '{"act":"guard","at":<place>}   stand there for a minute and let nobody near', args: { at: 'place' }, seen: true, needs: (st, sim) => fixedTo(st, sim, st.at), offers: (id, sc) => [{ act: 'guard', at: pick(sc.places).id }], label: st => `stand guard by ${placeName(st.at)}`,
      async run(id, st) { doing(id, `guarding ${placeName(st.at)} from everybody`); const w = await toPlace(id, st, st.at); if (w) return w; st.t0 ||= performance.now(); if (performance.now() - st.t0 < 25000) return { ms: 2500 }; return { done: true, text: `stood guard by ${placeName(st.at)}` }; } },
    show: { form: `{"act":"show","how":"${Object.keys(SHOWS).join('|')}","at":<place>}   do it there, where all can see`, args: { how: 'text', at: 'place?' }, seen: true, needs: (st, sim) => fixedTo(st, sim, st.at), offers: (id, sc) => [{ act: 'show', how: pick(['dance', 'bow', 'cheer', 'sulk']), at: pick(sc.places).id }], label: st => `${st.how} ${st.at ? 'by ' + placeName(st.at) : 'for all to see'}`,
      async run(id, st) { const how = Object.keys(SHOWS).find(k => C.plain(st.how).includes(k)) || 'dance'; if (st.at && !captive(byId(id))) { const w = await toPlace(id, st, st.at); if (w) return w; } doing(id, { sulk: 'sulking where everyone can see', sing: 'singing', dance: 'dancing' }[how] || how + 'ing'); st.n = (st.n || 0) + 1; try { await kit().runLine(byId(id), `emote(${SHOWS[how]})`); } catch {} return st.n < 3 ? { ms: 3000 } : { done: true, ms: 2500, text: `${how === 'sulk' ? 'sulked' : how === 'sing' ? 'sang' : how + (how.endsWith('e') ? 'd' : 'ed')}${st.at ? ` by ${placeName(st.at)}` : ''}` }; } },
    refuse: { form: '{"act":"refuse"}   sit down and do no work at all for a minute, so that the boss sees it', args: {}, seen: true, offers: () => [{ act: 'refuse' }], label: () => 'sit down and refuse to work for a minute',
      async run(id, st) { doing(id, 'refusing to work'); st.t0 ||= performance.now(); if (!st.sat) { st.sat = true; badge(byId(id), 'no.'); try { await kit().runLine(byId(id), 'emote(sit)'); } catch {} } return performance.now() - st.t0 < 30000 ? { ms: 3500 } : { done: true, text: 'refused to work for a while' }; } },
    duel: { form: '{"act":"duel","who":<person>}   a shoving match in front of everybody (nobody is hurt); "yes" means you won', args: { who: 'person' }, seen: true, answers: true, needs: (st, sim) => st.who === 'boss' ? 'nobody shoves the boss' : sim.captive ? 'you are locked in lost property' : captives().some(g => g.id === st.who) ? `${called(st.who)} is locked up` : '',
      offers: id => others(id, 1).map(o => ({ act: 'duel', who: o })), label: st => `challenge ${called(st.who)} to a shoving match`,
      async run(id, st) {
        doing(id, `squaring up to ${called(st.who)}`); const w = await toPerson(id, st.who); if (w) return w; st.n = (st.n || 0) + 1; drawn.set(st.who, { until: performance.now() + 4000, text: `in a shoving match with ${called(id)}` }); clip(st.n % 2 ? id : st.who, 'attack'); setTimeout(() => clip(st.n % 2 ? st.who : id, 'hit'), 350); api.sound('hit', byId(id));
        if (st.n < 5) return { ms: 1500 }; const a = R.get(id)?.level || 1, b = R.get(st.who)?.level || 1, win = Math.random() < .5 + (a - b) * .15, [x, y] = win ? [id, st.who] : [st.who, id]; badge(byId(x), 'wins!'); badge(byId(y), 'sits down'); mood(x, 4, `won a shoving match with ${called(y)}`); mood(y, -3, `lost a shoving match with ${called(x)}`); remember(x, `You beat ${called(y)} in a shoving match.`); remember(y, `${called(x)} beat you in a shoving match, and everybody saw.`);
        narrate(`${called(x)} wins a shoving match with ${called(y)}.`); return { done: true, ms: 2500, answer: win ? 'yes' : 'no', text: `${win ? 'won' : 'lost'} a shoving match with ${called(st.who)}` };
      } },
    free: { form: '{"act":"free","who":<prisoner>}   unlock lost property (the lost property key needed) and walk them to the front gate', args: { who: 'person' }, seen: true, needs: (st, sim) => !captives().some(g => g.id === st.who) ? `${st.who === 'boss' ? 'the boss' : called(st.who)} is not a prisoner` : mayFree(st.who) || (sim.hold.has('key') ? '' : (st.thing = 'key', 'not held')), after: st => { delete st.thing; },
      offers: (id, sc) => sc.things.some(t => t.id === 'key' && t.n) ? captives().filter(g => g.id !== id && !mayFree(g.id)).slice(0, 1).map(g => ({ act: 'free', who: g.id })) : [], label: st => `let the prisoner ${called(st.who)} out and walk them to the front gate (take the lost property key first)`, most: 120000,
      async run(id, st) {
        const o = byId(st.who); if (!o || !captive(o) && !walkers.has(st.who)) return { fail: `${called(st.who)} is not locked up any more` };
        if (!walkers.has(st.who)) { doing(id, 'fiddling with a lock'); if (held.includes(o)) return { fail: `${called(st.who)} is hanging from the crane` }; const w = await toPerson(id, st.who); if (w) return w; line(st.who, pick(['Is this a rescue, or the sort of thing where I wake up?', 'You? You are the rescue party?'])); walkers.set(st.who, { by: id, at: performance.now() }); lastFree = performance.now(); narrate(`Somebody is walking ${called(st.who)} towards the front gate.`); return { ms: 2500 }; }
        doing(id, `walking ${called(st.who)} to the front gate, looking innocent`); const w = await toPlace(id, st, 'gate'); if (w?.fail) return w; if (walkers.get(st.who)?.out) { walkers.delete(st.who); return { done: true, text: `let ${called(st.who)} out by the front gate` }; } return { ms: w?.ms || 1500 };
      } },
    escape: { form: '{"act":"escape"}   slip out of lost property and walk for the front gate (a hole dug with a spoon, the key, or somebody who said yes is needed first)', args: {}, seen: true, needs: (st, sim) => !sim.captive ? 'you are free to walk about already' : mayFree(sim.me) || (sim.hold.has('key') || sim.done.some(s => ['dig', 'recruit'].includes(s.act)) ? '' : 'you have no way out yet: no hole, no key, no helper'),
      offers: () => [], label: () => 'slip out and make for the front gate', most: 90000,
      async run(id, st, p) { if (!walkers.has(id)) { if (p.steps.slice(0, p.i).every(s => s.act !== 'dig') && !holds(id).key && p.answer !== 'yes') return { fail: 'nobody would help you out' }; walkers.set(id, { by: id, at: performance.now() }); lastFree = performance.now(); narrate(`${called(id)} is not on the shelf any more.`); badge(byId(id), 'tiptoes'); return { ms: 1500 }; } if (walkers.get(id).out) { walkers.delete(id); return { done: true, text: 'got out by the front gate' }; } return { ms: 1500 }; } },
    wait: { form: '{"act":"wait"}   lie low for half a minute', args: {}, seen: false, offers: () => [], label: () => 'lie low for a while', async run(id, st) { st.t0 ||= performance.now(); doing(id, 'looking innocent'); return performance.now() - st.t0 < 20000 ? { ms: 3000 } : { done: true, text: 'lay low' }; } },
  };
  const PRISONER = ['say', 'recruit', 'ask', 'write', 'dig', 'show', 'refuse', 'give', 'put', 'escape', 'wait'];

  // ---- prisoners on their way out: they walk like anybody, and a crane or a word from the boss ends it
  const walkers = new Map(); let lastFree = -1e9;
  const mayFree = id => !onShelf(id) ? 'they are not on the shelf' : performance.now() - lastFree < 600000 ? 'the gate is watched since the last time somebody tried' : captives().length < 2 && phase() === 'exam' ? 'the boss is watching the only prisoner' : /pleasance|honoria/.test(id) ? 'that one is too well known to walk past anybody' : '';
  function walkersTick() {
    const at = gate(); for (const [id, w] of walkers) {
      const g = byId(id); if (w.out) continue; if (!g || !at) { w.out = true; continue; } if (held.includes(g) || !captive(g)) { walkers.delete(id); continue; }
      if (dist(posOf(g), at) < 2 || performance.now() - w.at > 80000) { w.out = true; slip(g); narrate(`${called(id)} has slipped out by the front gate.`); remember('*', w.by === id ? `The prisoner ${called(id)} escaped by the front gate.` : `${called(w.by)} let the prisoner ${called(id)} out by the front gate.`); continue; }
      if (!g.turnMove) walkTo(g, Math.round(at.x), Math.round(at.z));
    }
  }
  function backToShelf(id) { const g = byId(id), r = roomsOf('prison')[0]; walkers.delete(id); if (!g || !r) return; const c = r.cells.find(c => W.cellPassable?.(c.x, c.z) && !W.occupantAt?.(c.x, c.z, g)); if (c) walkTo(g, c.x, c.z); }

  // ---------------------------------------------------------------- words
  const line = (id, text) => { const g = byId(id); if (g && text) try { for (const b of api.state.bubbles || []) if (b.node === g.root && !b.thought) b.ttl = Math.min(b.ttl, .4); api.say(g, text, true); } catch {} };   // (a bubble; in the written talk only what is said to the boss)
  async function ask(messages, { max = 300, kind = 'scheme', prio = 1, temperature = .9 } = {}) {
    W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: 'scheme', kind } }));
    const r = await W.tablefolkLLM.chat.completions.create({ messages, max_tokens: max, temperature, agentId: 'scheme', kind, thinking: false, priority: prio });
    return String(r?.choices?.[0]?.message?.content || '');
  }
  const self = g => { const c = R.get(g.id), cfg = api.getBrainConfig(g.id) || {}; return captive(g) ? `${called(g)}, of St Merrimoor's School for Heroes, sitting in the lost property office of an apprentice villain's dungeon, waiting to be collected. Brave, vain, bored and damp.` : `${c?.was ? `${called(g)}, a skeleton. ` : ''}${String(cfg.personality || `${called(g)}, a kobold.`).slice(0, 260)}`; };
  async function join(p, o, text) {
    const c = R.get(o.id), code = { yes: (captive(o) ? .6 : .55) + ((50 - (c?.happy ?? 50)) / 200) > Math.random() };
    code.say = code.yes ? pick(['Go on, then. Who do we blame?', 'I was about to do that anyway.', 'Yes. Quietly. I mean: yes.']) : pick(['No. I have seen what happens to volunteers.', 'I saw nothing, and I would like to go on seeing it.']);
    if (level() !== 'strong') return code;
    try {
      const t = await Promise.race([ask([{ role: 'system', content: `You are ${self(o)}\nComic dark fantasy, PG-13.\nWhat happened to you lately:\n${happened(o).map(h => '- ' + h.text).join('\n') || '- nothing much'}` }, { role: 'user', content: `${called(p.who)} comes to you and says: "${text}" (What they are after: ${p.want}.)\nDo you join in? Decide as yourself. Answer with one JSON object: {"yes": true or false, "say": "<your answer, one short sentence>"}` }], { max: 70, prio: 1 }), new Promise(r => setTimeout(() => r(''), 15000))]);
      const a = C.parse(t); if (a && typeof a.say === 'string') return { yes: a.yes === true || /^(true|yes)$/i.test(a.yes), say: C.clip(a.say, 150) };
    } catch {} return code;
  }
  function answer(st, id, yes) {
    if (st.got) return; const n = st.gold || 0, can = !n || gold() >= n; if (yes && !can) { narrate('There is not that much gold.'); yes = false; } st.got = yes ? 'yes' : 'no'; talk.close(st.line);
    if (yes && n) { api.resource('gold', -n); piles(); api.sound('keeper_gold', byId(id)); badge(byId(id), `+${n} gold`); } mood(id, yes ? 6 : -4, yes ? 'asked the boss, and got it' : 'asked the boss, and was refused');
    remember(id, `You asked the boss "${C.clip(st.text || st.say, 80)}", and the boss said ${st.got}.`, 'player');
  }

  // ---------------------------------------------------------------- the dungeon, as the one who plans sees it
  let talkedAt = -1e9, typedAt = -1e9;
  function quiet(id) {
    if (!acts()) return 'the brain does not act'; if (heroes().length) return 'heroes are here'; const b = busyGame(); if (b) return b;
    if (!W.tablefolkLive?.on || W.tablefolkModes?.paused) return 'paused'; if (performance.now() - talkedAt < 20000 || performance.now() - typedAt < 5000) return 'the boss is talking';
    if (!W.tablefolk?.brainReady?.()) return 'no brain'; if (id) { const g = byId(id); if (!g || g.defeated || held.includes(g)) return 'gone'; if (promised(g)) return 'busy for the boss'; }
    return '';
  }
  const lastPlan = new Map();
  function who() {
    const noPrisoners = ['question', 'turn', 'lord'].includes(lesson()), out = [];
    for (const g of [...creatures(), ...(noPrisoners ? [] : captives()), ...kobolds()]) {
      if (held.includes(g) || promised(g) || R.striking?.(g.id) || R.get(g.id)?.leaving || walkers.has(g.id)) continue; const h = happened(g); if (!h.length) continue;
      const fresh = h.filter(e => gm() - e.at < 360), by = fresh.filter(e => e.by === 'player').length; out.push({ id: g.id, weight: (1 + fresh.length + 2 * by) * (isImp(g) ? .25 : captive(g) ? .8 : 1) * (lastPlan.get(g.id) === S.plans.at(-1) && S.plans.length ? .1 : lastPlan.has(g.id) ? .5 : 1) });
    } return out;
  }
  function scene(id) {
    const g = byId(id); if (!g) return null; const jail = captive(g), imp = isImp(g), c = R.get(id), at = whereIs(g), cell = roomsOf('prison')[0]?.id;
    const ppl = creatures().concat(captives(), kobolds().slice(0, 2)).filter(o => o !== g).slice(0, 9).map(o => ({ id: o.id, name: called(o), at: whereIs(o)?.name || '', note: captive(o) ? 'a prisoner from St Merrimoor\'s' : isImp(o) ? 'kobold, digs' : KINDS[R.get(o.id)?.kind]?.label || '' }));
    const notes = []; if (c) { notes.push(`Your happiness is ${Math.round(c.happy)} of 100. You get ${wageOf(id)} gold a pay day.`); const top = creatures().filter(o => o !== g).sort((a, b) => wageOf(b.id) - wageOf(a.id))[0]; if (top && wageOf(top.id) > wageOf(id)) notes.push(`${called(top)} gets ${wageOf(top.id)}.`); if (beds() < creatures().length) notes.push(`There are ${beds()} beds for ${creatures().length} of you.`); }
    for (const l of loose) if (l.by !== id && l.thing !== 'hole') notes.push(l.thing === 'note' ? `A note hangs by ${placeName(l.at)}: "${l.text}"` : `${cap(l.thing === 'mess' ? 'custard is spilled' : nameOf(l.thing, l.n) + (l.n > 1 ? ' lie' : ' lies'))} by ${placeName(l.at)}; nobody knows why.`);
    // (the last plans' tricks are left out of the next: six of ten plans ended with the bucket, 2026-12-19)
    const acts4 = S.plans.slice(-4).flatMap(p => p.steps.map(s => s.act)), things3 = S.plans.slice(-3).flatMap(p => p.steps.map(s => s.act === 'trap' ? 'bucket' : s.thing)).filter(Boolean), omit = Object.keys(verbs).filter(k => k === 'trap' ? acts4.includes(k) : ['spoil', 'duel', 'free', 'dig', 'refuse'].includes(k) ? acts4.slice(-9).includes(k) : acts4.filter(a => a === k).length > 2 && !['take', 'put', 'give', 'say'].includes(k)), stale = t => things3.filter(x => x === t).length >= (t === 'bucket' || !['pie', 'gold'].includes(t) ? 1 : 2);
    const places = placesNow().filter(p => !jail || p.id === cell), things = jail ? [{ id: 'spoon', name: 'spoon', at: 'up your sleeve', n: gone('spoon') ? 0 : 1, home: cell }] : Object.keys(THINGS).filter(t => stock(t) > 0 && !stale(t)).sort(() => Math.random() - .5).map(t => ({ id: t, name: THINGS[t].name, names: THINGS[t].names, at: homeOf(t), n: stock(t), home: homeOf(t) }));
    const sc = { me: id, omit, you: self(g), setting: `${jail ? 'The apprentice villain is called "the boss" here.' : `You ${imp ? 'dig for' : 'work for'} an apprentice villain, "the boss": a young person you only ever hear as a voice from above, with a crane and a bucket.`} Comic dark fantasy in a boarding school for villains, PG-13: mischief, pride and pies; nobody is hurt.`, happened: happened(g), notes, lately: S.plans.slice(-4).map(p => `${called(p.who)} wanted ${p.want}`), at: at?.id, holds: Object.keys(holds(id)), people: ppl.concat({ id: 'boss', name: 'the boss', names: ['boss', 'apprentice'], at: 'above', note: 'your boss' }), places: places.map(p => ({ id: p.id, name: p.name, names: p.names })), things };
    return sc;
  }
  // (the check's own picture: who is locked in, who digs with bare claws)
  for (const v of Object.values(verbs)) { const needs = v.needs; v.needs = (st, sim) => { sim.me ??= planning; if (sim.captive === undefined) { const g = byId(sim.me); sim.captive = g && captive(g) && !walkers.has(sim.me) ? roomsOf('prison')[0]?.id || 'shelf' : null; sim.digs = !!g && isImp(g); } if (sim.captive && !PRISONER.includes(st.act)) return 'you are locked in lost property'; return needs?.(st, sim) || ''; }; }
  let planning = null;

  const world = {
    level, quiet, who, say: line, verbs, atOnce: () => 1, endAfter: 2500,
    scene: id => { planning = id; return scene(id); },
    // a helper stays near the one who leads, and does as they do
    async help(id, p) { const g = byId(id), o = byId(p.who); if (!g || !o) return null; doing(id, `helping ${called(o)}, and not saying with what`); if (dist(posOf(g), posOf(o)) > 2.6) { const w = await toPerson(id, p.who); drawn.delete(p.who); return { ms: w?.ms || 900 }; } const st = p.steps[p.i]; if (st?.act === 'show' || st?.act === 'refuse') { try { await kit().runLine(g, `emote(${SHOWS[C.plain(st.how)] || 'sit'})`); } catch {} return { ms: 3000 }; } return { ms: 1500 }; },
    event(what, p, e) {
      if (what === 'plan') { lastPlan.set(p.who, p); const l = answered.get(p.who) || []; l.push([p.because.replace(/ \(\d+ times\)\.$/, '.'), gm()]); answered.set(p.who, l.slice(-12)); console.info('[schemes] plan', called(p.who), JSON.stringify({ want: p.want, because: p.because, steps: p.steps })); }
      if (what === 'step' && !p.hinted && (verbs[e.step.act].seen || e.step.act === 'take')) { p.hinted = true; narrate(`👀 ${called(p.who)} is up to something.`); W.dispatchEvent(new CustomEvent('tablefolk-scheme', { detail: { id: p.who, what: 'begun', want: p.want } })); }
      if (what === 'finished' || what === 'stopped' || what === 'failed') {
        remember(p.who, what === 'finished' ? `You set out ${p.want}, and did it: ${p.did.join('; ')}.` : what === 'stopped' ? `You set out ${p.want}, and the boss stopped you.` : `You set out ${p.want}, and it came to nothing: ${p.why}.`, what === 'stopped' ? 'player' : 'world');
        // (what is still in its hands ends up in a heap where it stands, for all to see, until a kobold finds it)
        if (what === 'finished') for (const t of Object.keys(holds(p.who))) { const g = byId(p.who), q = g && posOf(g); if (q) putDown(p.who, t, Math.round(q.x), Math.round(q.z), whereIs(g)?.id || 'furnace'); }
        if (what === 'finished') mood(p.who, 5, 'had their way for once'); diary('scheme', { id: p.who, want: p.want, how: what, did: p.did.slice(-2) }); W.dispatchEvent(new CustomEvent('tablefolk-scheme', { detail: { id: p.who, what, want: p.want } })); soon();
      }
    },
  };
  const S = C.create({ world, ask });
  const callOff = () => { if (S.thinking) try { W.tablefolkModelCalls?.cancel?.('scheme'); } catch {} };
  // the player types: whatever is being planned is called off at the first letter, so that the answer finds the model free
  const typing = e => { if (e.target?.matches?.('#chatInput, #kHire input, #kMentor input, #kPay input')) { typedAt = performance.now(); callOff(); } };
  document.addEventListener('input', typing, true);

  // ---------------------------------------------------------------- the boss speaks to somebody who has a plan
  const tellAll = p => `What you are really up to: you want ${p.want}, because: ${p.because} Done so far: ${p.did.join('; ') || 'nothing yet'}. ${p.state === 'on' ? `Now: ${p.steps[p.i] ? verbs[p.steps[p.i].act].label(p.steps[p.i]) : 'finishing'}. Then: ${p.steps.slice(p.i + 1).map(s => verbs[s.act].label(s)).join('; ') || 'nothing more'}.` : `That is over: you ${p.state === 'finished' ? 'did it' : p.state === 'stopped' ? 'were stopped by the boss' : 'failed'}.`}${p.helpers.length ? ` In it with you: ${p.helpers.map(called).join(', ')}.` : ''}`;
  const recent = id => S.of(id) || S.plans.slice().reverse().find(p => p.who === id && performance.now() - p.endedAt < 240000) || null;
  function spoke(g, text) { talkedAt = performance.now(); callOff(); if (g) remember(g.id, `The boss said to you: "${C.clip(text, 120)}"`, 'player'); }
  function hear(g, text, first = false) {
    if (!acts()) return false; const p = recent(g.id); if (!p || !W.tablefolk?.brainReady?.()) return false;
    if (first && !(p.state === 'on' && (STOP.test(text) || /\b\d{1,3} ?(gold|coins?|pieces)\b/i.test(text) || p.who === g.id && p.steps[p.i]?.act === 'ask' && p.steps[p.i].asked && YESNO.test(text)))) return false;
    reply(g, p, text).catch(e => { console.warn('[schemes] answer', e); tell(g, 'Me? Nothing, boss. Why?'); }); return true;
  }
  const replies = [];
  async function reply(g, p, text) {
    const on = p.state === 'on', stop = on && STOP.test(text) && !/\bdon'?t (?:stop|worry|mind)\b/i.test(text), offer = +(text.match(/\b(\d{1,3}) ?(?:gold|coins?|pieces)\b/i)?.[1] || 0), me = p.who === g.id, t0 = performance.now(), st = p.steps[p.i];
    // (an answer to what it asked to the boss's face)
    if (on && me && st?.act === 'ask' && st.asked && !st.got && YESNO.test(text)) { answer(st, g.id, !/^\W*(no|never|nope|certainly not)\b/i.test(text)); return; }
    badge(g, '…'); const t = await ask([{ role: 'system', content: `You are ${self(g)}\nComic dark fantasy, PG-13. Your boss, an apprentice villain, sees the dungeon from above.\n${me ? tellAll(p) : `You are helping ${called(p.who)}. ${tellAll(p).replace(/\byou\b/g, 'they')}`}\nYou may own up, boast, dodge or lie badly, but what is done is done and the boss can see it: say nothing that does not fit it.` },
      { role: 'user', content: `The boss says to you: "${String(text).slice(0, 300).replace(/"/g, "'")}"\n${stop ? 'That is an order to stop, and you obey, with good grace or bad. ' : offer && on ? `The boss offers ${offer} gold. Would that buy you off? ` : on ? 'Nobody has ordered you to stop. ' : ''}Answer with one JSON object: {"say": "<what you answer, one or two short sentences, about what the boss said>"${on ? `, "plan": "go on" or "stop"` : ''}}` }], { max: 110, kind: 'talk', prio: 3, temperature: .8 });
    const a = C.parse(t); let say = C.clip(a?.say || String(t).replace(/[{}"]|\bsay\b:?/g, ' ').split('\n')[0], 260) || 'Nothing, boss.'; tell(g, say); let did = 'talks';
    if (on && p.state === 'on') {
      const gives = /stop/i.test(a?.plan || '');
      if (offer && gives && gold() >= offer) { api.resource('gold', -offer); piles(); badge(g, `+${offer} gold`); api.sound('keeper_gold', g); mood(g.id, 8, 'was bought off by the boss'); remember(g.id, `The boss paid you ${offer} gold to drop it.`, 'player'); did = 'bought off'; }
      if (stop || gives) { did = did === 'talks' ? 'stops' : did; undo(p); }
    }
    replies.push({ id: g.id, text, say, did, ms: Math.round(performance.now() - t0), want: p.want }); if (replies.length > 60) replies.shift();
  }
  // stopped: it goes back and puts right what it can
  function undo(p, why = 'the boss said so') {
    for (const [id, w] of walkers) if (w.by === p.who || id === p.who) backToShelf(id);
    for (const l of loose.filter(l => l.by === p.who)) { if (THINGS[l.thing]) home(l.thing, l.n); burst(l.x, l.z, [1, .85, .5], 40); away(l); } for (const id of [p.who, ...p.helpers]) { const h = hands.get(id); if (h) { for (const t of Object.keys(h)) home(t, h[t]); drop(h._mesh); hands.delete(id); badge(byId(id), 'puts it back'); } }
    for (const id of p.helpers) remember(id, `The boss stopped ${called(p.who)}'s scheme, which you were helping with.`, 'player'); S.stop(p, why);
  }

  // ---------------------------------------------------------------- the game's clock
  let slow = 0;
  function tick() {
    if (!acts()) { if (S.live().length) for (const p of S.live()) S.stop(p, 'another brain'); return; }
    if (heroes().length || busyGame() === 'heroes are coming') { for (const p of S.live()) S.rest(p.who); if (loose.some(l => l.thing === 'bucket') || [...hands.values()].some(h => h.bucket)) { for (const l of loose.filter(l => l.thing === 'bucket')) { away(l); narrate('The bucket turns up, just in time.'); } for (const [id, h] of hands) if (h.bucket) { delete h.bucket; carry(id); } } callOff(); return; }
    footsteps(); walkersTick(); S.tick(); if (++slow % 10 === 0) findLoose();
    // (a pair of eyes over whoever has a plan on, now and then, when no words are there)
    if (slow % 5 === 0) for (const p of S.live()) { const g = byId(p.who); if (g && p.hinted && !(api.state.bubbles || []).some(b => b.node === g.root && !b.thought)) badge(g, '👀'); }
    // a bucket over a door, custard on the floor: the next one along
    for (const l of loose) if (l.armed && performance.now() > l.armed) { const o = creatures().concat(kobolds()).find(o => o.id !== l.by && !S.of(l.by)?.helpers.includes(o.id) && !held.includes(o) && dist(posOf(o), l) < 1.3); if (!o) continue;
      const by = called(l.by); if (l.thing === 'bucket') { l.armed = 0; away(l); hush(o.id); hush(l.by); splash(o); badge(o, 'SPLASH!'); mood(o.id, -3, `soaked by ${by}'s bucket`); remember(o.id, `You walked under a bucket of cold water that ${by} had balanced by ${placeName(l.at)}.`); remember(l.by, `${called(o)} walked under your bucket. It was beautiful.`); narrate(`${called(o)} walks under a bucket. It was not meant for anyone in particular.`); }
      else { l.armed = 0; badge(o, 'custard!'); clip(o.id, 'hit'); api.sound('keeper_splash', o); mood(o.id, -2, 'trod in custard'); remember(o.id, `You trod in custard that somebody had spilled by ${placeName(l.at)}.`); } break; }
  }
  async function turn(g, s) {
    const d = drawn.get(g.id); if (d) { if (d.until > performance.now() && !S.of(g.id)) { doing(g.id, d.text); return { ms: 900 }; } drawn.delete(g.id); }
    if (!acts()) return null; if (g.pose?.mode === 'lie' && S.of(g.id)) kit().wake(g, s); return S.turn(g.id);
  }
  function card(g) {
    if (!acts()) return ''; const p = recent(g.id), out = []; if (p) out.push(p.who === g.id ? tellAll(p) : `You are helping ${called(p.who)}: they want ${p.want}.`);
    for (const l of loose) if (l.by !== g.id && l.thing !== 'hole') { const near = (S.plans.slice().reverse().find(q => q.who === l.by))?.helpers.includes(g.id) || (g.id.length + l.by.length) % 2; out.push(l.thing === 'note' ? `A note hangs by ${placeName(l.at)}: "${l.text}"` : `${cap(l.thing === 'mess' ? 'custard is spilled' : nameOf(l.thing, l.n))} by ${placeName(l.at)}${near ? `: you saw ${called(l.by)} put it there` : ', and you wonder who put it there'}.`); }
    return out.join(' ');
  }
  (W.tablefolkSaveHooks ||= {}).keeper_schemes = { save: () => ({ owed: [...loose, ...[...hands.values()].flatMap(h => Object.keys(h).map(t => ({ thing: t, n: h[t] })))].filter(l => l.thing === 'gold').reduce((a, l) => a + l.n, 0), seen: [...seen] }), restore: x => { clear(); for (const [k, v] of x?.seen || []) seen.set(k, v); if (x?.owed) setTimeout(() => { deposit(x.owed); piles(); }, 1500); } };
  function clear() { for (const l of loose.slice()) away(l); for (const h of hands.values()) drop(h._mesh); hands.clear(); seen.clear(); walkers.clear(); drawn.clear(); lastPlan.clear(); answered.clear(); trodden.clear(); stood.clear(); lastFree = -1e9; S.clear(); }
  return { tick, turn, hear, spoke, saw, card, settle, clear, undo, acts, core: S, replies, loose, remember, happened, scene: world.scene, quiet, walkers,
    // an order it took from the boss ends its own plan (a promise made in talk waits until the plan is done)
    ordered: g => { const p = S.of(g.id); if (p?.who === g.id) undo(p, 'the boss gave other orders'); else if (p) p.helpers = p.helpers.filter(x => x !== g.id); },
    seen: () => acts() ? S.live().filter(p => p.hinted && byId(p.who)).map(p => ({ id: p.who, doing: byId(p.who)._job?.doing || 'up to something' })) : [],
    row: g => acts() && S.of(g.id) ? ' <small title="ask them">👀 up to something</small>' : '',
    missing: t => { const l = loose.find(l => l.thing === t), h = [...hands].find(([, h]) => h[t]); return l || h ? t : ''; },
    captiveNote: g => { const p = acts() && recent(g.id); return p ? ' ' + tellAll(p) + ' Do not admit it unless you are caught at it; hide it badly.' : ''; },
    caught: (g, text) => { const p = acts() && S.of(g.id); if (p && p.who === g.id && STOP.test(text)) { undo(p); return true; } return false; },
    dispose() { document.removeEventListener('input', typing, true); clear(); for (const m of mats.values()) m.dispose(); mats.clear(); if (W.tablefolkSaveHooks?.keeper_schemes) delete W.tablefolkSaveHooks.keeper_schemes; } };
}
