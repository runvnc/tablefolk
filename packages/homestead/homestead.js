// homestead.js -- the Homestead package's code (packages/homestead/README.md):
//   thirst      every character with a mind grows thirsty over the day; the
//               state card says so and where the nearest water is; drink_water()
//               at a well, spring, stream or pond (or from a full waterskin);
//               any other drinking ("draws water and drinks", drink(ale)) counts.
//               On rails, a thirsty worker goes to drink by itself (jobs urgent hook).
//   game        deer, stags and foxes wander in from the edge of the map now and
//               then; they shy away from people; whoever brings one down gets its
//               meat and hide. The hunter job stalks them (step "hunt_game").
//   craft(thing), brew(thing), plant(crop)   recipes from tablefolk.json "homestead"
//
// World flags (a scenario's "flags"): homestead_thirst (false: no thirst),
// homestead_game (how many animals at most; 0: none), homestead_everyone
// (false: only characters given the "homestead" skill have thirst on their card).
export default function (api) {
  const HERE = import.meta.url;
  let D = { water: ['well', 'spring'], game: {}, recipes: {}, brews: {}, brewAt: ['cauldron'], plants: {} };
  const ready = fetch(new URL('tablefolk.json', HERE)).then(r => r.json()).then(m => { D = { ...D, ...(m.homestead || {}) }; }).catch(e => console.warn('[homestead] manifest', e));

  const S = api.state, W = () => window.tablefolk;
  const pos = c => c?.root?.position || c?.position || { x: c?.x ?? 0, z: c?.z ?? 0 };
  const dist = (a, b) => Math.hypot(pos(a).x - pos(b).x, pos(a).z - pos(b).z);
  const flag = (n, d) => { const v = api.flag(n); return v === undefined || v === null ? d : v; };
  const isMind = c => c && !c.defeated && !c._threat && !c._homesteadGame && !window.tablefolkPlay?.isAnimal?.(c) && !window.tablefolkPlay?.isHostile?.(c);
  const has = (g, item) => (api.inventory(g)?.items || []).find(i => String(i.name).toLowerCase() === item && (i.qty ?? 1) > 0)?.qty ?? 0;
  const count = (g, item) => (api.inventory(g)?.items || []).filter(i => String(i.name).toLowerCase() === item).reduce((n, i) => n + (i.qty ?? 1), 0);
  const SECT = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const compass = (dx, dz) => SECT[((Math.round(Math.atan2(-dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8];   // north -z, east -x
  const where = (g, x, z) => { const d = Math.hypot(x - pos(g).x, z - pos(g).z); return d < 1.6 ? 'right here' : `${Math.round(d)} steps ${compass(x - pos(g).x, z - pos(g).z)}`; };
  const nice = t => String(t).replace(/_/g, ' ');

  // ---- water ----
  // a water thing (a well, a spring...) or a square of water (a stream, a pond: floor "water" or "sea")
  function waterNear(g, r = 1.8) {
    const p = pos(g);
    const thing = api.things().filter(o => D.water.includes(o.type)).find(o => Math.hypot(o.x - p.x, o.z - p.z) <= r + .6);
    if (thing) return { kind: 'thing', name: nice(thing.type) };
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const f = api.floorAt(p.x + dx, p.z + dz);
      if (f === 'water' || f === 'sea') return { kind: 'floor', name: f === 'sea' ? 'the sea' : 'the water' };
    }
    return null;
  }
  // the nearest water to walk to: { x, z, name, walk } (walk: the line that gets there)
  function nearestWater(g, maxR = 16) {
    const p = pos(g); let best = null;
    for (const o of api.things().filter(o => D.water.includes(o.type))) {
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      // walk(well) works only with the well in sight (from indoors it is not): the square beside it
      const c = d <= maxR * 1.5 && (!best || d < best.d) && api.freeCell(Math.round(o.x), Math.round(o.z), 2);
      if (c) best = { x: o.x, z: o.z, d, name: 'the ' + nice(o.type), walk: `walk("${c.x},${c.z}")` };
    }
    // a square of water: the nearest dry square beside it (scanned outward, coarse past 6 steps)
    const px = Math.round(p.x), pz = Math.round(p.z);
    for (let r = 1; r <= maxR && (!best || r < best.d); r++) {
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const f = api.floorAt(px + dx, pz + dz); if (f !== 'water' && f !== 'sea') continue;
        const c = api.freeCell(px + dx, pz + dz, 2); if (!c) continue;
        const fc = api.floorAt(c.x ?? c[0], c.z ?? c[1]); if (fc === 'water' || fc === 'sea') continue;
        const x = c.x ?? c[0], z = c.z ?? c[1], d = Math.hypot(x - p.x, z - p.z);
        if (!best || d < best.d) best = { x, z, d, name: f === 'sea' ? 'the sea shore' : 'the water', walk: `walk("${x},${z}")` };
      }
      if (best && best.d <= r) break;
    }
    return best;
  }

  // ---- thirst ----
  // 0..1 in the character's brain config (saved with the world). Thirsty past .45
  // (about six game hours after a drink), parched past .8; in a "harsh" world a
  // parched character loses health each game hour.
  const PER_MIN = .45 / 360;
  const thirstOn = () => flag('homestead_thirst', true) !== false;
  const thirstOf = g => +(api.getBrainConfig(g.id)?.thirst ?? 0);
  const setThirst = (g, v) => api.setBrainConfig(g.id, { thirst: Math.max(0, Math.min(1, +v.toFixed(4))) });
  function passTime(minutes) {
    if (!thirstOn()) return;
    for (const g of api.people()) {
      if (!isMind(g) || api.getBrainConfig(g.id)?.defeated) continue;
      const t = thirstOf(g) + minutes * PER_MIN;
      setThirst(g, t);
      if (S.harsh && t >= .95) { const k = api.clock(); const now = k ? k.day * 1440 + k.min : Date.now() / 6e4; if (now - (g._homesteadDrain ?? -999) >= 60) { g._homesteadDrain = now; try { api.combat?.hurt?.(g, 1, 'thirst', 'is parched'); } catch {} } }
    }
  }
  function quench(g, by = 1) { setThirst(g, thirstOf(g) - by); }
  // every game quarter hour of a living world; once a real minute (as six game minutes) without a clock
  api.on('tablefolk-clock', () => passTime(15));
  api.every(60000, () => { if (!api.clock()) passTime(6); });
  // any drinking the game narrates (use(well): "draws water and drinks"; drink(ale); a potion)
  api.on('tablefolk-say', e => {
    const d = e.detail || {}; if (d.voiced || !d.agentId) return;
    const t = String(d.text || '');
    if (!/\bdrinks?\b|\bdraws water\b/i.test(t) || /drink_water|failed/i.test(t)) return;
    const g = api.people().find(c => c.id === d.agentId); if (!g) return;
    quench(g, /water|well|spring|stream/i.test(t) ? 1 : /ale|beer|wine|mead|cider/i.test(t) ? .35 : .5);
  });

  function drinkWater(g, args, ctx) {
    const src = waterNear(g);
    if (src) {
      quench(g, 1);
      let filled = '';
      if (has(g, 'waterskin')) { api.take(g, 'waterskin', 1); api.give(g, 'full waterskin', 1); filled = ' and fills the waterskin'; }
      api.badge(g, 'drinks');
      try { api.playClip(g, 'pickup'); } catch {}
      return `${g.id} drinks from ${src.kind === 'thing' ? 'the ' + src.name : src.name}${filled}`;
    }
    if (has(g, 'full waterskin')) {
      api.take(g, 'full waterskin', 1); api.give(g, 'waterskin', 1); quench(g, 1); api.badge(g, 'drinks');
      return `${g.id} drinks from the waterskin (empty now: fill it at water with drink_water())`;
    }
    const w = nearestWater(g);
    return ctx.fail(w ? `no water here: the nearest is ${w.name}, ${where(g, w.x, w.z)}; ${w.walk}, then drink_water()` : 'no water anywhere near');
  }

  // the state card ("card": ["thirst"]): nothing until it matters
  function thirstCard(g) {
    if (!thirstOn() || !isMind(g)) return '';
    const t = thirstOf(g); if (t < .45) return '';
    const skin = has(g, 'full waterskin') ? ' You carry a full waterskin: drink_water() drinks it.' : '';
    const here = waterNear(g), w = !here && nearestWater(g);
    const go = here ? ` There is water right here: drink_water().` : w ? ` Nearest water: ${w.name}, ${where(g, w.x, w.z)} (${w.walk}, then drink_water()).` : ' You know of no water near.';
    return t >= .8 ? `!You are parched: drink before anything else.${skin || go}` : `You are thirsty.${skin || go}`;
  }

  // on rails: a thirsty worker goes and drinks by itself (jobs.js urgent work, before its own steps);
  // above rails only when parched (the model has the card and decides before that)
  const going = new Map();
  async function thirstUrgent(g) {
    if (!thirstOn() || !isMind(g)) return null;
    const t = thirstOf(g), lvl = window.tablefolkAgency?.level?.(g) || 'rails';
    if (t < (lvl === 'rails' ? .7 : .9)) return null;
    if (waterNear(g) || has(g, 'full waterskin')) { going.delete(g.id); await api.runAs(g.id, 'drink_water()'); return { ms: 2500 }; }
    const w = nearestWater(g); if (!w) return null;
    const tries = (going.get(g.id) || 0) + 1; going.set(g.id, tries);
    if (tries > 12) { if (tries > 40) going.delete(g.id); return null; }   // could not get there: let it be a while
    await api.runAs(g.id, w.walk);
    return { ms: 2200 };
  }
  window.tablefolkJobs?.addUrgent?.(thirstUrgent);

  // ---- the homestead skill for everyone with a mind (thirst on the card) ----
  function grantAll() {
    if (flag('homestead_everyone', true) === false) return;
    for (const g of api.people()) {
      if (!isMind(g)) continue;
      const cfg = api.getBrainConfig(g.id), list = [].concat(cfg?.skills || []);
      if (!list.includes('homestead')) api.setBrainConfig(g.id, { skills: list.concat(['homestead']) });
    }
  }
  setTimeout(grantAll, 500);
  api.on('tablefolk-scenario-started', () => setTimeout(grantAll, 500));

  // ---- game ----
  const spawned = new Set();
  const gameKind = c => D.game[c?.charModel] ? c.charModel : null;
  function liveGame() { return api.people().filter(c => spawned.has(c.id) || (gameKind(c) && c._homesteadGame)); }
  function outside() {
    const T = window.tablefolkTerrain?.mode?.();
    return T !== 'rock' && !S.dark && !/dungeon|crypt|cave|mine|castle/i.test(S.scenario?.generate?.kind || window.tablefolkScenario?.active?.scenario?.generate?.kind || '');
  }
  async function spawnGame() {
    await ready;
    const max = +flag('homestead_game', 3);
    if (!max || !outside() || liveGame().length >= max) return;
    const kinds = Object.keys(D.game); if (!kinds.length) return;
    // a deer is the commonest
    const kind = Math.random() < .6 && D.game.deer ? 'deer' : kinds[Math.floor(Math.random() * kinds.length)];
    const Wd = W()?.WORLD || { halfW: 10, halfH: 10 }, hw = Math.max(3, (Wd.halfW || 10) - 2), hh = Math.max(3, (Wd.halfH || 10) - 2);
    const side = Math.floor(Math.random() * 4), r = Math.random() * 2 - 1;
    const [x0, z0] = side === 0 ? [r * hw, -hh] : side === 1 ? [r * hw, hh] : side === 2 ? [-hw, r * hh] : [hw, r * hh];
    const c = api.freeCell(Math.round(x0), Math.round(z0), 5); if (!c) return;
    const g = await api.spawn(kind, kind, c.x ?? c[0], c.z ?? c[1], { hp: D.game[kind].hp || 4, style: 'a wild ' + kind });
    if (!g) return;
    g._homesteadGame = kind; spawned.add(g.id);
    try { api.log?.(`A ${kind} wanders in from the edge of the woods.`); } catch {}
  }
  // one game hour in four, about; once in three real minutes without a clock
  api.on('tablefolk-clock', e => { const k = e.detail || {}; if ((k.min ?? 0) % 60 === 0 && Math.random() < .3) spawnGame(); });
  api.every(180000, () => { if (!api.clock() && Math.random() < .5) spawnGame(); });
  setTimeout(() => { if (+flag('homestead_game', 3) > 0) spawnGame(); }, 4000);
  // skittish: a few steps away from anyone close, but it tires: after two dashes in half a
  // minute it stands winded for 25 s (combat has no ranged blows, so a hunter has to close in)
  api.every(2500, () => {
    if (flag('homestead_skittish', true) === false) return;
    const now = Date.now();
    for (const a of liveGame()) {
      if (a.defeated || a.turnMove) continue;
      const f = a._homesteadFlee ||= { n: 0, t: 0 };
      if (now - f.t > 30000) f.n = 0;
      if (f.n >= 2) { if (now - f.t < 25000) continue; f.n = 0; }
      const near = api.people().concat(api.player() ? [api.player()] : []).filter(o => o !== a && !o._homesteadGame && !window.tablefolkPlay?.isAnimal?.(o)).find(o => dist(o, a) < 2.6);
      if (!near || Math.random() < .5) continue;
      f.n++; f.t = now;
      const p = pos(a), q = pos(near), dx = p.x - q.x, dz = p.z - q.z, n = Math.hypot(dx, dz) || 1;
      const c = api.freeCell(Math.round(p.x + dx / n * 3), Math.round(p.z + dz / n * 3), 2);
      if (c) api.runAs(a.id, `walk("${c.x ?? c[0]},${c.z ?? c[1]}")`).catch(() => {});
    }
  });
  // brought down: its meat and hide to whoever did it; the body goes after a while
  api.on('tablefolk-defeated', e => {
    const { id, by } = e.detail || {};
    const a = S.characters.find(c => c.id === id), kind = a && (a._homesteadGame || gameKind(a)); if (!kind) return;
    const spec = D.game[kind] || {}, who = by === 'player' ? api.player() : api.people().find(c => c.id === by);
    if (who) {
      const loot = [];
      if (spec.meat) { api.give(who, 'meat', spec.meat); loot.push(spec.meat > 1 ? spec.meat + ' meat' : 'meat'); }
      if (spec.hide) { api.give(who, 'hide', spec.hide); loot.push(spec.hide > 1 ? spec.hide + ' hides' : 'a hide'); }
      const line = `${by === 'player' ? 'You dress' : who.id + ' dresses'} the ${kind}: ${loot.join(' and ')}`;
      if (by === 'player') api.toast?.(line); else { api.narrate?.(who, line); try { api.addMemory?.(who, `You brought down a ${kind} and took ${loot.join(' and ')}.`, 1.2); } catch {} }
    }
    if (spawned.has(id)) setTimeout(() => { spawned.delete(id); api.despawn(id); }, 45000);
  });

  // the hunter's step: stalk the nearest game and strike until it is down
  async function huntGame(g, st, ctx) {
    const prey = liveGame().filter(a => !a.defeated && dist(a, g) <= (st.range || 40)).sort((a, b) => dist(a, g) - dist(b, g))[0];
    if (!prey) return { skip: true };
    ctx.setDoing(`stalking a ${prey._homesteadGame || prey.charModel}`);
    if (dist(prey, g) > 1.6) { const r = await ctx.goTo(pos(prey).x, pos(prey).z, 'the ' + (prey._homesteadGame || prey.charModel)); return r.done ? { busy: true, ms: 300 } : r; }
    await api.combat.attack(g, prey.id);
    return prey.defeated ? { done: true, worked: true, ms: 2500 } : { busy: true, ms: 1300 };
  }

  // ---- craft, brew, plant ----
  const key = s => String(s || '').toLowerCase().replace(/^["'\s]+|["'\s]+$/g, '').replace(/_/g, ' ').replace(/^(a|an|some|the)\s+/, '').trim();
  const find = (table, word) => { const k = key(word); return table[k] ? k : Object.keys(table).find(n => n.replace(/s$/, '') === k.replace(/s$/, '') || k.includes(n)) || null; };
  const missing = (g, needs) => Object.entries(needs || {}).filter(([it, n]) => count(g, it) < n).map(([it, n]) => `${n - count(g, it)} ${it}`);
  const nearType = (g, types, r = 2.2) => api.things().filter(o => types.includes(o.type)).find(o => Math.hypot(o.x - pos(g).x, o.z - pos(g).z) <= r) || null;
  const nearestType = (g, types) => api.things().filter(o => types.includes(o.type)).sort((a, b) => Math.hypot(a.x - pos(g).x, a.z - pos(g).z) - Math.hypot(b.x - pos(g).x, b.z - pos(g).z))[0] || null;
  function spend(g, needs) { for (const [it, n] of Object.entries(needs || {})) api.take(g, it, n); }
  function spotAhead(g) {
    const p = pos(g), d = g.dir || { x: 0, z: 1 };
    return api.freeCell(Math.round(p.x + (d.x || 0) * 1.3), Math.round(p.z + (d.z || 0) * 1.3), 2);
  }
  function station(g, types, what, ctx) {
    if (!types?.length || nearType(g, types)) return true;
    const o = nearestType(g, types);
    return ctx.fail(o ? `${what} needs a ${types.map(nice).join(' or ')}: the nearest ${nice(o.type)} is ${where(g, o.x, o.z)} (walk(${o.type}))` : `${what} needs a ${types.map(nice).join(' or ')} and there is none near`);
  }
  const list = t => Object.keys(t).join(', ');
  async function craft(g, [what], ctx) {
    await ready;
    const k = find(D.recipes, what); if (!k) return ctx.fail(`you don't know how to make "${key(what) || '?'}" (you can make: ${list(D.recipes)})`);
    const r = D.recipes[k], lack = missing(g, r.needs);
    if (lack.length) return ctx.fail(`making a ${k} needs ${Object.entries(r.needs).map(([i, n]) => n + ' ' + i).join(' and ')}: you lack ${lack.join(', ')}`);
    if (station(g, r.at, 'a ' + k, ctx) !== true) return false;
    if (r.place) {
      const c = spotAhead(g); if (!c) return ctx.fail('no room here to put it');
      spend(g, r.needs);
      api.place(r.place, c.x ?? c[0], c.z ?? c[1], r.opts || {});
      return `${g.id} ${r.verb || 'makes a ' + k} at (${c.x ?? c[0]},${c.z ?? c[1]})`;
    }
    spend(g, r.needs); api.give(g, k, r.gives || 1);
    try { api.playClip(g, 'hammer'); } catch {}
    return `${g.id} ${r.verb || 'makes a ' + k}${(r.gives || 1) > 1 ? ` (${r.gives})` : ''}`;
  }
  async function brew(g, [what], ctx) {
    await ready;
    const k = find(D.brews, what); if (!k) return ctx.fail(`you don't know how to brew "${key(what) || '?'}" (you can brew: ${list(D.brews)})`);
    const r = D.brews[k], lack = missing(g, r.needs);
    if (lack.length) return ctx.fail(`brewing ${k} needs ${Object.entries(r.needs).map(([i, n]) => n + ' ' + i).join(' and ')}: you lack ${lack.join(', ')}`);
    if (station(g, r.at || D.brewAt, 'brewing', ctx) !== true) return false;
    spend(g, r.needs); api.give(g, k, r.gives || 1);
    try { api.playClip(g, 'work'); } catch {}
    return `${g.id} ${r.verb || 'brews ' + k}${(r.gives || 1) > 1 ? ` (${r.gives})` : ''}`;
  }
  async function plant(g, [what], ctx) {
    await ready;
    const k = find(D.plants, what); if (!k) return ctx.fail(`you can't plant "${key(what) || '?'}" (you can plant: ${list(D.plants)}, one of what you carry)`);
    if (!count(g, k)) return ctx.fail(`planting ${k} takes one ${k} from what you carry, and you have none`);
    const f = api.floorAt(pos(g).x, pos(g).z); if (/stone|wood|oak|tile|carpet|flagstone|concrete/.test(f || '')) return ctx.fail('nothing grows on this floor: plant on open ground');
    const c = spotAhead(g); if (!c) return ctx.fail('no room here to plant');
    const p = D.plants[k]; api.take(g, k, 1);
    // a new plant starts bare and grows (its stock comes back on the clock)
    api.place(p.place, c.x ?? c[0], c.z ?? c[1], { stock: 0, tended: true, ...(p.crop ? { crop: p.crop } : {}) });
    try { api.playClip(g, 'pickup'); } catch {}
    return `${g.id} plants ${k} at (${c.x ?? c[0]},${c.z ?? c[1]}): it will grow`;
  }
  // craft, brew and plant: for characters whose brain can carry them (not the basic tier), or
  // whose job, role or "allowed" names them; the player always
  const able = name => g => window.tablefolkMind?.tier?.(g) !== 'basic' || [].concat(api.getBrainConfig(g.id)?.allowed || []).includes(name) || [].concat(window.tablefolkJobs?.jobOf?.(g)?.commands || []).includes(name);
  const canBrew = g => count(g, 'healing herb') >= 2 && !!nearType(g, D.brewAt, 4);

  return {
    commands: {
      drink_water: { run: drinkWater, usage: 'drink_water()', example: 'drink_water()', allowedBy: 'default',
        help: 'drink_water() - drink at a well, spring, stream or pond next to you (and fill your waterskin), or from a full waterskin',
        offer(g) { return thirstOn() && thirstOf(g) >= .45 && (waterNear(g) || has(g, 'full waterskin')) ? 'drink some water' : null; } },
      craft: { run: craft, usage: 'craft(thing)', example: 'craft(waterskin)', allowed: able('craft'), allowPlayer: true,
        help: 'craft(thing) - make something from what you carry: waterskin (a hide), bandage (a healing herb), torch (firewood), hunting bow (2 firewood and a hide, at a workbench), snare or campfire (set down in front of you)' },
      brew: { run: brew, usage: 'brew(thing)', example: 'brew(healing potion)', allowed: able('brew'), allowPlayer: true,
        help: 'brew(thing) - at a cauldron or campfire: healing potion (2 healing herb), tonic (2 berries and a healing herb), stew (2 mushroom)',
        offer(g) { return canBrew(g) ? { label: 'brew a healing potion', line: 'brew(healing potion)' } : null; } },
      plant: { run: plant, usage: 'plant(crop)', example: 'plant(wheat)', allowed: able('plant'), allowPlayer: true,
        help: 'plant(crop) - plant one of what you carry in the ground in front of you (wheat, carrot, pumpkin, berries, healing herb, mushroom); it grows back to be picked' },
    },
    cards: { thirst: thirstCard },
    steps: { hunt_game: huntGame },
    dispose() { window.tablefolkJobs?.removeUrgent?.(thirstUrgent); for (const id of spawned) api.despawn(id); spawned.clear(); },
  };
}
