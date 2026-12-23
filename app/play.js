/* play.js -- the player's side of the game: using things, loot, inventory,
 * and the turn round that lets nearby characters act after each move.
 *
 *   E          use what is in front of you: open a chest (its gold and items
 *              go to you), pick up an item (potion, scroll, axe...), read a
 *              note, search a body (what it carried; a monster with nothing
 *              has a little by kind, BODY_LOOT), or talk to the character
 *              there (selects it, focuses chat)
 *   click      a thing in the world: what E does on it (clickUse; walks
 *              there first when out of reach, not in first person)
 *   walk over  gold (coin piles) is picked up on its own
 *   give       drag an item (or the gold) from the Adventurer pane onto a
 *              character close by, or press its "give" button (the nearest)
 *   Tab, I     the Adventurer pane: health, gold, what you carry (drink a
 *              potion, wield or put away a weapon, drop); in user mode the
 *              view buttons and pace sit under it (tabs.js moves them)
 *
 * Chest contents come from the scenario object: {"type": "chest", "x": 2,
 * "z": -1, "gold": 30, "items": ["silver key", "healing potion"]}; a chest
 * without either holds a little gold (and sometimes a potion). Coin piles
 * take "gold" too (default 10-30).
 *
 * Turn round: every player action (a step, an attack, using something) is a
 * player turn. Then the characters within reach (state.npcRadius, default
 * the earshot, 6) act once each, nearest first, while the player waits:
 * hostile ones (agent "hostile": true; mindless monsters by default) with a
 * quick built-in fighter (close in, then attack), the rest with their LLM
 * brain when it is loaded. Chatting is not a turn: the one spoken to answers.
 *
 * Loaded after app.js, combat.js and senses.js; uses their globals.
 */
(function () {
  const REACH = 1.7;
  const MINDLESS = new Set(['skeleton', 'skeleton_classic', 'skeleton_warrior', 'skeleton_warrior_classic', 'skeleton_farmer', 'zombie', 'rat', 'spider', 'wolf', 'bat', 'slime', 'ghost', 'giant', 'demon', 'dragon', 'wyrmling', 'imp', 'mushroom_warrior', 'bunny', 'snake', 'wasp', 'frog', 'minotaur', 'lizardman', 'werewolf', 'mummy', 'bear', 'gnoll', 'zombie_classic', 'kobold_classic', 'demon_classic', 'giant_classic', 'imp_classic', 'gargoyle', 'dark_knight']);
  // animals: never hostile unless told ("hostile": true), and no brain unless "talks": true
  // (live.js grazes and wanders them; world-integration.js skips their turns)
  const ANIMALS = new Set(['cow', 'bull', 'horse', 'white_horse', 'donkey', 'deer', 'stag', 'fox', 'dog', 'husky', 'alpaca', 'pig', 'sheep']);
  const isAnimal = c => (ANIMALS.has(c?.charModel) || !!window.tablefolkBodies?.isAnimal(c?.charModel)) && getBrainConfig(c.id).talks !== true;
  const PICKUPS = { potion: 'healing potion', scroll: 'scroll', axe: 'axe', pickaxe: 'pickaxe', bag: 'bag', bucket: 'bucket', key: 'key', chalice: 'gold chalice', rope: 'rope', torch: 'torch', sword: 'sword', greatsword: 'greatsword', dagger: 'dagger', spear: 'spear', war_hammer: 'war hammer', hunting_bow: 'hunting bow', shield: 'shield', round_shield: 'round shield', leather_armor: 'leather armor', plate_armor: 'plate armor', crown: 'golden crown', necklace: 'necklace', gold_bars: 'gold bars', crystals: 'crystals', book: 'book', open_book: 'spellbook', skull: 'skull', bone: 'bone', shovel: 'shovel', scythe: 'scythe', backpack: 'backpack', frying_pan: 'frying pan', log: 'firewood', sacks: 'sack of grain', bear_trap: 'bear trap' };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const toast = (t, type = 'info') => window.tablefolkToast?.(t, { type });
  const sfx = (n, p) => window.tablefolkSfx?.play(n, p);
  const posOf = m => m.getAbsolutePosition?.() || m.position;
  const me = () => state.playerAvatar;
  const myPos = () => { const g = me(); return g && ((g.turnMove ? g.root.position : g.logicalPos) || g.root.position); };   // (on a click's walk, where you are, not where it began)
  const alive = m => m && !m.isDisposed?.();
  function note(text) { state.globalHistory = (state.globalHistory || []).concat([`T${state.turn?.index ?? 0} player: ${text}`]).slice(-20); log(text); }

  // ---------------------------------------------------------------- loot
  // What a chest holds: uses.js (contents), from the scenario's opts or a
  // seeded little something; opened chests keep "opened" in their opts.
  function give(items) { for (const i of items) { const have = state.player.items.find(x => x.name.toLowerCase() === i.name.toLowerCase()); if (have) have.qty = (have.qty ?? 1) + (i.qty ?? 1); else state.player.items.push({ name: i.name, qty: i.qty ?? 1 }); } }
  function describe(gold, items) { return [gold ? gold + ' gold' : '', ...items.map(i => i.name + ((i.qty ?? 1) > 1 ? ' x' + i.qty : ''))].filter(Boolean).join(', '); }

  // ---------------------------------------------------------------- bodies
  // What a monster that carried nothing has on it, by body: gold [min, max]
  // and items with a chance each. Seeded by its name, so a reload finds the same.
  const BODY_LOOT = {
    goblin: { gold: [2, 9], items: [['rusty dagger', .3]] }, goblin_classic: { gold: [2, 9], items: [['rusty dagger', .3]] }, kobold: { gold: [1, 6], items: [] },
    orc: { gold: [5, 15], items: [['healing potion', .25]] }, orc_classic: { gold: [5, 15], items: [['healing potion', .25]] },
    troll: { gold: [10, 30], items: [['healing potion', .5]] },
    skeleton: { gold: [0, 5], items: [['old bone', .4]] }, skeleton_classic: { gold: [0, 5], items: [['old bone', .4]] }, skeleton_farmer: { gold: [0, 4], items: [['rusty sickle', .3]] },
    skeleton_warrior: { gold: [3, 12], items: [['rusty sword', .35]] }, skeleton_warrior_classic: { gold: [3, 12], items: [['rusty sword', .35]] },
    zombie: { gold: [0, 6], items: [] }, giant: { gold: [15, 40], items: [] }, demon: { gold: [10, 30], items: [['scroll', .3]] }, dragon: { gold: [60, 150], items: [['gold chalice', .6]] },
  };
  function seeded(str) { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909); return ((h >>>= 0) % 10000) / 10000; }; }
  function searchBody(c) {
    const cfg = getBrainConfig(c.id); if (cfg.looted) return false;
    const inv = charInventory(c);
    let gold = Math.max(0, +inv.gold || 0), items = (inv.items || []).filter(i => (i.qty ?? 1) > 0).map(i => ({ name: i.name, qty: i.qty ?? 1 }));
    const table = BODY_LOOT[c.charModel];
    if (!gold && !items.length && table) {
      const r = seeded(c.id + (window.tablefolkScenario?.active?.scn?.title || ''));
      gold = table.gold[0] + Math.floor(r() * (table.gold[1] - table.gold[0] + 1));
      items = table.items.filter(([, p]) => r() < p).map(([name]) => ({ name, qty: 1 }));
    }
    setBrainConfig(c.id, { looted: true, wielding: null, inventory: { gold: 0, items: [] } });
    const p = posOf(c.root); setCharacterFacing(me(), new BABYLON.Vector3(p.x - myPos().x, 0, p.z - myPos().z));
    if (!gold && !items.length) { toast(`You search ${c.id}: nothing of value`); note(`${playerName()} searches ${c.id} and finds nothing`); return true; }
    state.player.gold = (state.player.gold || 0) + gold; give(items);
    sfx(gold ? 'coins' : 'pickup', p);
    const what = describe(gold, items);
    toast(`You search ${c.id}: ${what}`, 'success'); note(`${playerName()} searches ${c.id} and takes ${what}`);
    try { emitBadge(c, 'searched'); } catch {}
    inventoryChanged(); render();
    return true;
  }

  // E on a chest: open it and take everything in it (uses.js keeps what a
  // chest holds, so what characters put in is found here); E on an open,
  // empty one closes it.
  function openChest(m) {
    const mm = meta(m), U = window.tablefolkUses, name = mm.type.replace('_', ' ');
    if (!U) return false;
    const c = U.contents(m), gold = Math.max(0, +c.gold || 0), items = c.items.filter(i => (i.qty ?? 1) > 0);
    if (mm.state === 'open' && !gold && !items.length) { U.close(m); note(`${playerName()} closes the ${name}`); toast('You close the ' + name); return true; }
    if (mm.state !== 'open') U.setOpen(m, true);
    c.gold = 0; c.items = [];
    state.player.gold = (state.player.gold || 0) + gold; give(items);
    // jobs.js: taking from someone's store is news (and the owner, if it sees, objects)
    if (gold || items.length) try { dispatchEvent(new CustomEvent('tablefolk-player-took', { detail: { mesh: m, gold, items: items.map(i => i.name) } })); } catch {}
    if (gold) setTimeout(() => sfx('coins', posOf(m)), 350);
    const got = describe(gold, items);
    note(`${playerName()} opens the ${name}${got ? ' and takes ' + got : ': it is empty'}`);
    toast(got ? 'You found ' + got : 'The ' + name + ' is empty', got ? 'success' : 'info');
    inventoryChanged(); render();
    return true;
  }
  function pickUp(m) {
    // a book on the floor (books.js) goes in the pack by its title, so it stays that book (read, give, drop)
    const mm = meta(m), bk = mm.opts?.book && window.tablefolkBooks?.books?.[mm.opts.book];
    const name = mm.opts?.name || bk?.title || PICKUPS[mm.type] || mm.type.replace(/_/g, ' ');
    give([{ name, qty: 1 }]);
    // bare-handed: take up a weapon at once
    if (!state.player.wielding && window.tablefolkCombat?.weaponFor(name) && me()) window.tablefolkCombat.wield(me(), name);
    sfx('pickup', posOf(m));
    note(`${playerName()} picks up the ${name}`);
    toast('Picked up: ' + name, 'success');
    disposeWorldObject(m);
    inventoryChanged(); render();
    return true;
  }
  // A note: read, and taken along with its words (give it to someone, and
  // they know what it says). Named by its first words: "note: Secret pie".
  function takeNote(m) {
    const mm = meta(m), text = (mm.noteText || noteTextFromHtml(mm.noteHtml || '') || '').trim();
    const words = text.replace(/[^\w' ]+/g, ' ').trim().split(/\s+/).slice(0, 3).join(' ');
    let name = words ? 'note: ' + words : 'note';
    for (let n = 2; state.player.items.some(i => i.name.toLowerCase() === name.toLowerCase()); n++) name = (words ? 'note: ' + words : 'note') + ' ' + n;
    state.player.items.push({ name, qty: 1, text, html: mm.noteHtml || '' });
    toast('The note says: ' + (text || '(blank)') + ' (it is in your pack now)', 'success');
    sfx('pickup', posOf(m));
    note(`${playerName()} picks up a note. It says: ${text || '(blank)'}`);
    disposeWorldObject(m);
    inventoryChanged(); render();
  }
  function takeGold(m) {
    const mm = meta(m), n = mm.opts?.gold != null ? Math.max(0, +mm.opts.gold || 0) : 10 + Math.floor(Math.random() * 21);
    state.player.gold = (state.player.gold || 0) + n;
    sfx('coins', posOf(m));
    note(`${playerName()} picks up ${n} gold`);
    toast('+' + n + ' gold', 'success');
    disposeWorldObject(m);
    inventoryChanged(); render();
  }
  // Walking over gold picks it up.
  setInterval(() => {
    const p = myPos(); if (!p || me()?.defeated) return;
    for (const m of state.props.slice()) {
      if (!alive(m) || meta(m)?.type !== 'coin_pile') continue;
      const q = posOf(m); if (Math.abs(q.x - p.x) < .7 && Math.abs(q.z - p.z) < .7) takeGold(m);
    }
  }, 200);

  // ---------------------------------------------------------------- E: use
  // The nearest usable thing within reach, preferring what is in front.
  function usable() {
    const g = me(), p = myPos(); if (!g || !p) return null;
    const f = state.firstPerson ? { x: Math.sin(state.fpYaw ?? 0), z: Math.cos(state.fpYaw ?? 0) } : { x: g.dir?.x || 0, z: g.dir?.z || 0 };
    const score = q => { const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz); return d > REACH ? null : d - .6 * ((dx * f.x + dz * f.z) / (d || 1)); };
    let best = null;
    const consider = (kind, thing, q) => { if (!kind) return; const s = score(q); if (s != null && (!best || s < best.s)) best = { kind, thing, s }; };
    for (const m of state.props) if (alive(m)) consider(thingKind(m, false), m, posOf(m));
    for (const d of state.blocks) consider(thingKind(d, true), d, posOf(d));
    for (const c of state.characters) consider(c.defeated ? (getBrainConfig(c.id).looted ? null : 'body') : 'person', c, c.defeated ? c.logicalPos || c.root.position : window.tablefolk?.bodyPos?.(c) || c.logicalPos || c.root.position);
    return best?.kind ? best : null;
  }
  // What E does on a prop or a block (null: nothing).
  function thingKind(m, isBlock = state.blocks.includes(m)) {
    const mm = meta(m), t = mm?.type; if (!t) return null;
    if (isBlock) return t === 'door' && mm.locked ? 'door' : null;
    if (window.tablefolkPacks?.items[t]?.use) return 'use';   // packages.js
    if (t === 'chest' || t === 'iron_chest') return 'chest';
    if (window.tablefolkUses?.kindOf(t)) return 'thing';   // beds, seats, an anvil, a tree: uses.js
    if (PICKUPS[t]) return 'item';
    if (t === 'coin_pile') return 'gold';
    if (t === 'note') return 'note';
    return null;
  }
  function use() {
    const g = me(); if (!g || g.defeated || state.npcBusy) return;
    const u = usable();
    if (!u) { toast('Nothing to use here. Walk up to a chest, a bed, a seat, an item or a person and press E.'); return; }
    useIt(u, g);
  }
  // E's action on a found usable thing ({ kind, thing }).
  function useIt(u, g) {
    if (u.kind === 'person') {
      selectCharacter(u.thing);
      // an animal: its actions (animals.js: milk, shear, pet, feed...)
      if (window.tablefolkAnimals?.isBeast(u.thing) && window.tablefolkAnimals.menu(u.thing)) return;
      const to = document.getElementById('chatTo'); if (to) to.value = u.thing.id;
      // a character with a menu (menus.js): its choices; typing or speaking still works
      const menu = getBrainConfig(u.thing.id)?.menu;
      // (a list of menus with conditions may have none that holds: then plain talk)
      if (menu && window.tablefolkMenu && (window.tablefolkMenu.resolve?.(menu, u.thing.id)?.items?.length ?? true)) { window.tablefolkMenu.open(menu, { agentId: u.thing.id }); return; }
      document.getElementById('chatInput')?.focus();
      toast('Say something to ' + u.thing.id);
      return;   // talking is not a turn: the one spoken to answers
    }
    if (u.kind === 'use') { Promise.resolve(window.tablefolkPackages?.useThing(u.thing, g)).then(done => { if (done) acted('use'); }); return; }
    if (u.kind === 'door') { if (window.tablefolkLocks?.tryOpen(u.thing)) acted('use'); return; }
    if (u.kind === 'body') { if (searchBody(u.thing)) acted('use'); return; }
    if (u.kind === 'note') { takeNote(u.thing); acted('use'); return; }
    if (u.kind === 'thing') { window.tablefolkUses.use(g, meta(u.thing).type); acted('use'); return; }
    const p = u.kind === 'chest' ? posOf(u.thing) : null;
    if (p) setCharacterFacing(g, new BABYLON.Vector3(p.x - myPos().x, 0, p.z - myPos().z));
    const done = u.kind === 'chest' ? openChest(u.thing) : u.kind === 'gold' ? (takeGold(u.thing), true) : pickUp(u.thing);
    if (done) acted('use');
  }

  // ---------------------------------------------------------------- click: use
  // A left click (no drag) on a thing in the world does what E does on it:
  // a book or an item is picked up, a chest opens, a bed or a seat is used.
  // Within reach at once; farther off the avatar walks there first (the
  // ground click's walk) and uses it on arriving, unless something else moved
  // it meanwhile; in first person (no click walking) it says "too far".
  // A tiny thing (a book, a key) counts when the click lands within half a
  // square of it. Characters keep their own click (app.js). Returns true
  // when the click was taken.
  let clickToken = 0;
  function rootOf(mesh) {
    for (let m = mesh, n = 0; m && n < 8; m = m.parent, n++) {
      const r = (state.meta.get(m) || m.metadata)?.proxy || m;
      if (state.props.includes(r) || state.blocks.includes(r)) return r;
    }
    return null;
  }
  function clickedThing(pick) {
    const r = rootOf(pick.pickedMesh); if (r && alive(r) && thingKind(r)) return r;
    const q = pick.pickedPoint; if (!q) return null;
    let best = null, bd = .55;
    for (const m of state.props) {
      if (!alive(m)) continue; const k = thingKind(m, false); if (k !== 'item' && k !== 'note' && k !== 'gold') continue;
      const p = posOf(m), d = Math.hypot(p.x - q.x, p.z - q.z); if (d < bd) { bd = d; best = m; }
    }
    return best;
  }
  const distXZ = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  function clickUse(pick) {
    const g = me(); if (!g || !pick?.pickedMesh || pick.pickedMesh.metadata?.ownerId) return false;
    const m = clickedThing(pick); if (!m) return false;
    if (g.defeated || state.npcBusy) return true;
    const token = ++clickToken, kind = thingKind(m);
    const go = () => { if (token !== clickToken || !alive(m) || g.defeated || state.npcBusy) return; useIt({ kind, thing: m }, g); };
    if (distXZ(myPos(), posOf(m)) <= REACH) { go(); return true; }
    if (state.firstPerson || g.turnMove || g.falling || typeof walk !== 'function') { toast('Too far: walk closer first'); return true; }
    const p = posOf(m);
    walk(g, { type: 'coord', x: Math.round(p.x), z: Math.round(p.z), object: true, label: 'the ' + (meta(m).type || 'thing').replace(/_/g, ' ') });
    const tm = g.turnMove; if (!tm) { toast('Too far, and no way there'); return true; }
    state.followAvatar = true; acted('move');
    const t0 = performance.now(), wait = () => {
      if (token !== clickToken || !alive(m) || (g.turnMove && g.turnMove !== tm)) return;   // another walk took over
      if (g.turnMove) { if (performance.now() - t0 < 20000) setTimeout(wait, 120); return; }
      if (distXZ(myPos(), posOf(m)) <= REACH) go(); else toast('Could not get close enough');
    };
    setTimeout(wait, 150);
    return true;
  }

  // ---------------------------------------------------------------- inventory
  const POTION = /potion|elixir|tonic|draught/i;
  function drink(name) {
    const it = findItem(state.player.items, name); if (!it || !(it.qty ?? 1)) return;
    const healed = window.tablefolkCombat?.heal(me() || 'player', 4) || 0;
    it.qty = (it.qty ?? 1) - 1; if (it.qty <= 0) state.player.items.splice(state.player.items.indexOf(it), 1);
    note(`${playerName()} drinks the ${it.name}${healed ? ' and heals ' + healed : ''}`);
    toast(healed ? `You feel better (+${healed} health)` : 'You drink the ' + it.name, 'success');
    window.tablefolkCombat?.renderPlayerHp(); inventoryChanged(); render(); acted('use');
  }
  function drop(name) {
    const g = me(), it = findItem(state.player.items, name); if (!it) return;
    if (state.player.wielding && state.player.wielding.toLowerCase() === it.name.toLowerCase()) window.tablefolkCombat?.wield(g, 'none');
    it.qty = (it.qty ?? 1) - 1; if (it.qty <= 0) state.player.items.splice(state.player.items.indexOf(it), 1);
    // a note goes back on the floor, words and all
    // a book (books.js) goes back on the floor with its cover
    const bk = window.tablefolkBooks?.byName(it.name);
    if (bk && g) { const p = myPos(); try { makeObject('book', Math.round(p.x + (g.dir?.x || 0)), Math.round(p.z + (g.dir?.z || (g.dir?.x ? 0 : 1))), { book: bk.id }); } catch (e) { console.warn('[play] book drop', e); } }
    if (it.text != null && g) { const p = myPos(); try { makeObject('note', Math.round(p.x + (g.dir?.x || 0)), Math.round(p.z + (g.dir?.z || (g.dir?.x ? 0 : 1))), it.html ? { html: it.html } : { text: it.text }); } catch (e) { console.warn('[play] note drop', e); } }
    note(`${playerName()} drops the ${it.name}`);
    inventoryChanged(); render();
  }
  const esc = s => String(s).replace(/[<&>"]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' }[c]));
  function render() {
    const box = document.getElementById('advPane'); if (!box) return;
    const g = me(), C = window.tablefolkCombat;
    const hp = g && C ? C.hpOf('player') : null, w = state.player?.wielding;
    const items = (state.player?.items || []).filter(i => (i.qty ?? 1) > 0);
    const goal = window.tablefolkScenario?.active?.scn?.goal?.text;
    box.innerHTML = `
      ${g ? `<div class="adv-stat"><span>Health</span><span class="hp-bar"><span style="width:${Math.round(100 * hp.hp / hp.max)}%"></span></span><b>${hp.hp}/${hp.max}</b></div>` : '<p class="pane-note">No avatar in this world.</p>'}
      <div class="adv-stat adv-drag" draggable="${state.player?.gold > 0}" data-give="gold" title="drag onto a character to give gold"><span>Gold</span><b class="adv-gold">${state.player?.gold || 0}</b></div>
      <div class="adv-stat"><span>Wielding</span><b>${w ? esc(w) : 'bare hands'}</b></div>
      ${goal ? `<div class="section-subtitle">Goal</div><p class="adv-goal">${esc(goal)}</p>` : ''}
      ${(state.player?.quests || []).length ? `<div class="section-subtitle">Quests</div>${state.player.quests.map(q => `<p class="adv-goal">${esc(q.text)} <small>(${esc(q.from)})</small></p>`).join('')}` : ''}
      <div class="section-subtitle">Carrying</div>
      ${items.length ? `<ul class="adv-items">${items.map(i => {
        const n = esc(i.name), weapon = C?.weaponFor(i.name), held = w && w.toLowerCase() === i.name.toLowerCase();
        return `<li class="adv-drag" draggable="true" data-give="${n}" title="drag onto a character to give it"><span>${n}${(i.qty ?? 1) > 1 ? ` <small>x${i.qty}</small>` : ''}</span><span class="adv-acts">
          <button data-act="give" data-item="${n}" title="give to the nearest character (or drag the item onto one)">give</button>
          ${POTION.test(i.name) ? `<button data-act="drink" data-item="${n}">drink</button>` : ''}
          ${i.text != null ? `<button data-act="read" data-item="${n}">read</button>` : ''}
          ${i.text == null && window.tablefolkBooks?.byName(i.name) ? `<button data-act="read" data-item="${n}">read</button>` : ''}
          ${weapon ? `<button data-act="${held ? 'unwield' : 'wield'}" data-item="${n}">${held ? 'put away' : 'wield'}</button>` : ''}
          <button data-act="drop" data-item="${n}" title="drop">✕</button></span></li>`;
      }).join('')}</ul>` : '<p class="pane-note">Nothing yet. Open chests (E) and pick things up.</p>'}`;
    // the view buttons and the controls follow in index.html (#advPlay, .adv-keys)
  }
  document.addEventListener('click', e => {
    const b = e.target.closest?.('#advPane button[data-act]'); if (!b) return;
    const name = b.dataset.item, act = b.dataset.act, g = me();
    if (act === 'drink') drink(name);
    // a book opens in the reader (book-reader.js: cover, then its pages); a note says what it says
    if (act === 'read') { const it = findItem(state.player.items, name), bk = it?.text == null && window.tablefolkBooks?.byName(it?.name || name); if (!(bk && window.tablefolkBookReader?.open(bk))) toast(bk ? `${bk.title}${bk.author ? ' by ' + bk.author : ''}${bk.about ? ': ' + bk.about : ''}. It opens at: "${String(bk.chunks[0] || '').slice(0, 220)}…" (give it to someone, and they can answer from it)` : 'The note says: ' + (it?.text || '(blank)')); }
    else if (act === 'drop') drop(name);
    else if (act === 'wield' && g) { window.tablefolkCombat?.wield(g, name); render(); }
    else if (act === 'unwield' && g) { window.tablefolkCombat?.wield(g, 'none'); render(); }
    else if (act === 'give') { const c = nearestTaker(); if (c) giveTo(c, name); else toast('nobody close enough to give it to', 'warn'); }
  });

  // ---------------------------------------------------------------- giving
  // Drag an item or the gold from the Adventurer pane onto a character (or
  // "give" hands it to the nearest one). The character gets it in its
  // inventory, and hears about it as something said to it, so it reacts.
  const GIVE_REACH = 3.2;
  const takers = () => state.characters.filter(c => c.root && !c.defeated && !getBrainConfig(c.id).defeated && c !== me());
  const distTo = c => { const p = myPos(), q = window.tablefolk?.bodyPos?.(c) || c.logicalPos || c.root.position; return p ? Math.hypot(p.x - q.x, p.z - q.z) : Infinity; };
  function nearestTaker() { let best = null; for (const c of takers()) if (distTo(c) <= GIVE_REACH && (!best || distTo(c) < distTo(best))) best = c; return best; }
  // the character drawn nearest a screen point (its middle, within 80 px)
  function characterAt(x, y) {
    const scene = state.scene, cam = scene?.activeCamera; if (!cam) return null;
    const r = scene.getEngine().getRenderingCanvas().getBoundingClientRect(), vp = cam.viewport.toGlobal(r.width, r.height);
    let best = null, bd = 80;
    for (const c of takers()) {
      const q = c.root.getAbsolutePosition(), s = BABYLON.Vector3.Project(new BABYLON.Vector3(q.x, q.y + .7, q.z), BABYLON.Matrix.Identity(), scene.getTransformMatrix(), vp);
      if (s.z < 0 || s.z > 1) continue;
      const d = Math.hypot(s.x + r.left - x, s.y + r.top - y); if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  function giveTo(c, what, amount) {
    if (!me() || me().defeated) return;
    if (distTo(c) > GIVE_REACH) { toast(`walk closer to ${c.id} first`, 'warn'); return; }
    const inv = charInventory(c), who = playerName();
    let given;
    if (what === 'gold') {
      const n = Math.min(state.player.gold || 0, Math.max(0, Math.round(+amount || 0))); if (!n) return;
      state.player.gold -= n; inv.gold = (inv.gold || 0) + n; given = n + ' gold';
      sfx('coins', posOf(c.root));
    } else {
      const it = findItem(state.player.items, what); if (!it || !(it.qty ?? 1)) return;
      if (state.player.wielding && state.player.wielding.toLowerCase() === it.name.toLowerCase()) window.tablefolkCombat?.wield(me(), 'none');
      it.qty = (it.qty ?? 1) - 1; if (it.qty <= 0) state.player.items.splice(state.player.items.indexOf(it), 1);
      // a note's words go with it
      if (it.text != null) { inv.items.push({ name: it.name, qty: 1, text: it.text }); given = `a note that says "${String(it.text).slice(0, 200)}"`; }
      else { addItem(inv.items, it.name); given = 'the ' + it.name; }
    }
    const cfg = getBrainConfig(c.id);
    cfg.inventory = inv;
    cfg.pendingChat = (cfg.pendingChat || []).concat([`(${who} gives you ${given}.)`]).slice(-5);
    window.tablefolkMind?.event(c, 'given', { who, what: given });
    setBrainConfig(c.id, cfg);
    emitBadge(c, '+' + given.replace(/^the /, ''));
    window.tablefolk?.startHandover?.(me(), c, what === 'gold' ? 'gold' : what);
    note(`${who} gives ${c.id} ${given}`);
    inventoryChanged(); render(); acted('give', c.id);
  }
  // how much gold: a small box where it was dropped
  function askGold(c, x, y) {
    document.getElementById('giveGold')?.remove();
    const have = state.player.gold || 0; if (!have) return;
    const box = document.createElement('form'); box.id = 'giveGold';
    box.innerHTML = `<span>Give ${esc(c.id)}</span><input type="number" min="1" max="${have}" value="${Math.min(10, have)}"> <span>gold</span><button>give</button><button type="button" data-x>✕</button>`;
    box.style.left = Math.min(x, innerWidth - 260) + 'px'; box.style.top = Math.max(8, y - 50) + 'px';
    document.body.appendChild(box);
    const inp = box.querySelector('input'); inp.focus(); inp.select();
    box.addEventListener('submit', e => { e.preventDefault(); box.remove(); giveTo(c, 'gold', inp.value); });
    box.querySelector('[data-x]').onclick = () => box.remove();
    box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') box.remove(); });
  }
  let dragging = null;
  const hint = () => { let h = document.getElementById('giveHint'); if (!h) { h = document.createElement('div'); h.id = 'giveHint'; document.body.appendChild(h); } return h; };
  document.addEventListener('dragstart', e => {
    const d = e.target.closest?.('#advPane [data-give]'); if (!d) return;
    dragging = d.dataset.give;
    e.dataTransfer.setData('text/plain', dragging); e.dataTransfer.effectAllowed = 'move';
  });
  document.addEventListener('dragend', () => { dragging = null; hint().classList.remove('show'); });
  const overCanvas = e => e.target?.id === 'renderCanvas';
  document.addEventListener('dragover', e => {
    if (!dragging || !overCanvas(e)) { if (dragging) hint().classList.remove('show'); return; }
    e.preventDefault();
    const c = characterAt(e.clientX, e.clientY), h = hint();
    e.dataTransfer.dropEffect = c ? 'move' : 'none';
    h.textContent = c ? (distTo(c) > GIVE_REACH ? `${c.id} is too far away` : `give to ${c.id}`) : 'drop on a character';
    h.classList.toggle('far', !c || distTo(c) > GIVE_REACH);
    h.style.left = e.clientX + 14 + 'px'; h.style.top = e.clientY + 12 + 'px'; h.classList.add('show');
  });
  document.addEventListener('drop', e => {
    if (!dragging || !overCanvas(e)) return;
    e.preventDefault(); hint().classList.remove('show');
    const what = dragging, c = characterAt(e.clientX, e.clientY); dragging = null;
    if (!c) return;
    if (what === 'gold') { if (distTo(c) > GIVE_REACH) toast(`walk closer to ${c.id} first`, 'warn'); else askGold(c, e.clientX, e.clientY); }
    else giveTo(c, what);
  });
  window.addEventListener('tablefolk-inventory', render);

  // ---------------------------------------------------------------- the turn round
  // A player action: the characters close by each act once, nearest first.
  // Fighters take their turn before the player moves again (combat is quick).
  // Characters with a brain think and talk in the background: the player
  // keeps moving meanwhile, and a small note says who is thinking.
  let busy = false, queued = false, talking = null;
  // (to: the character it was done to, a give's: modes.js opens an encounter with it)
  function acted(kind, to = null) {
    if (!me()) return;
    try { window.dispatchEvent(new CustomEvent('tablefolk-player-turn', { detail: { kind, to } })); } catch {}
    // turn mode (modes.js): the others act when the player ends the turn, not after each step
    if (window.tablefolkModes?.mode?.() === 'turns') return;
    if (busy) { queued = true; return; }
    round().catch(e => console.error('[play] turn round', e));
  }
  function banner(id, text) {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('div'); el.id = id; document.body.appendChild(el); }
    if (text) el.textContent = text; el.classList.toggle('show', !!text);
  }
  function setBusy(on, text = '') {
    state.npcBusy = on;
    banner('npcTurnBanner', on ? text : '');
    if (on) { try { fpHeld?.clear?.(); } catch {} }
  }
  const until = async (fn, ms = 20000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await sleep(60); };
  async function round() {
    busy = true;
    try {
      do {
        queued = false;
        const p0 = myPos(); if (!p0) return;
        // let the player's own move finish first
        await until(() => !me()?.turnMove, 8000);
        const p = myPos(), R = +state.npcRadius > 0 ? +state.npcRadius : (+state.earshot > 0 ? +state.earshot : 6);
        const near = state.characters.filter(c => !c.defeated && !getBrainConfig(c.id).defeated && Math.hypot(posOf(c.root).x - p.x, posOf(c.root).z - p.z) <= R)
          .sort((a, b) => Math.hypot(a.root.position.x - p.x, a.root.position.z - p.z) - Math.hypot(b.root.position.x - p.x, b.root.position.z - p.z));
        const w = window.tablefolk;
        const brains = w?.brainReady?.() && !w?.isBrainLoopRunning?.();
        const actors = near.filter(c => getBrainConfig(c.id).enabled !== false);
        // mind.js decides who has something to say or do this round
        const fighters = actors.filter(c => isHostile(c) || hostileTarget(c)), talkers = brains ? actors.filter(c => !isHostile(c) && sees(c) && (window.tablefolkMind?.wantsTurn(c) ?? true)) : [];
        if (talkers.length && !talking) { const t = talking = talk(talkers); t.finally(() => { if (talking === t) talking = null; }); }
        // Real time (2026-12-13, the default): the player is never held. The fighters
        // strike back and the characters with a mind think in the background while
        // the player keeps moving and swinging (a player frozen for seconds while a
        // model answered, mid-fight with wolves, The Night Watch on OpenRouter).
        // Turn-based fights are turn mode (modes.js fightTurns: its own End turn and rounds),
        // never a hold here: a round begun in real time that saw the mode switch to turns
        // held the player 60 s, waiting on a reply turn mode holds back (2026-12-13, Strata).
        // a character in a fight (a monster within reach of it) gets its turn
        // before the monsters strike again: a slow brain (Bonsai 2 27B, a
        // few seconds a turn) otherwise lost whole rounds to them
        if (talking && (state.playerAttackLock || talkers.some(c => window.tablefolkMind?.foes?.(c, 2.2)?.length))) {
          await Promise.race([talking, sleep(4000)]);
        }
        for (const c of fighters) {
          if (c.defeated || me()?.defeated || window.tablefolkModes?.mode?.() === 'turns') break;
          await fighterTurn(c);
          await until(() => !c.turnMove, 15000);
        }
      } while (queued);
    } finally { busy = false; setBusy(false); state.playerAttackLock = 0; }
  }
  // a friendly character only takes a turn while it can see the player
  const sees = c => window.tablefolk?.canSeeEachOther?.(c, me()) ?? true;
  async function talk(list) {
    const w = window.tablefolk;
    try {
      for (const c of list) {
        if (c.defeated || me()?.defeated) break;
        if (!sees(c)) continue;   // the player has left the room meanwhile
        banner('npcThinking', `${c.id} is thinking…`);
        await w.runAgentTurn(c);
      }
    } catch (e) { console.error('[play] talk turn', e); }
    finally { banner('npcThinking', ''); }
  }
  // the note goes away once the character has decided what to do
  addEventListener('tablefolk-agent-turn', () => banner('npcThinking', ''));
  function isHostile(c) { const cfg = getBrainConfig(c.id); return cfg.hostile ?? (MINDLESS.has(c.charModel) || !!window.tablefolkBodies?.isMindless(c.charModel)); }
  // mind.js tempers: a character pushed too far fights that one only
  // ("hostileTo": { "player" | id: since }): the nearest of them it can see within 8 cells
  function hostileTarget(c) {
    const h = getBrainConfig(c.id).hostileTo; if (!h || c.defeated) return null;
    const a = c.logicalPos || c.root.position; let best = null, bd = 1e9;
    for (const k of Object.keys(h)) {
      const o = k === 'player' ? me() : state.characters.find(x => x.id === k);
      if (!o || o.defeated || (o !== me() && getBrainConfig(o.id).defeated)) continue;
      const b = o.logicalPos || o.root.position, d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d <= 8 && d < bd && (window.tablefolk?.canSeeEachOther?.(c, o) ?? true)) { best = o; bd = d; }
    }
    return best;
  }
  // an enemy with a mind: a real personality, not just "A hostile skeleton."
  function talksToo(c) { const p = String(getBrainConfig(c.id).personality || ''); return isHostile(c) && p.length > 60 && !/^A hostile /.test(p); }

  // A plain fighter: attack when next to the player, else close in (two
  // cells a turn) when it can see the player within 8 cells.
  // Whom a monster goes after: the player, or with the scenario's
  // "monsters": "everyone" (or the agent's "hunts": "everyone") also the
  // characters, the nearest it can see within 8 cells (survival worlds);
  // the default while the world lives (2026-11-20), "monsters": "player" not.
  function preyFor(c) {
    const pl = me(), a = c.logicalPos || c.root.position, cfg = getBrainConfig(c.id);
    // hostile toward someone in particular (mind.js tempers): only them
    const grudge = hostileTarget(c); if (grudge) return grudge;
    if (!isHostile(c)) return null;
    // a living world (live.js on): everyone, unless the scenario says "monsters": "player"
    const all = (cfg.hunts || state.monsters || (window.tablefolkLive?.on ? 'everyone' : 'player')) === 'everyone';
    const cand = [pl, ...(all ? state.characters.filter(o => o !== c && !isHostile(o) && !isAnimal(o)) : [])]
      .filter(o => o && !o.defeated && !(o !== pl && getBrainConfig(o.id).defeated));
    let best = null, bd = 1e9;
    for (const o of cand) { const b = o.logicalPos || o.root.position, d = Math.hypot(b.x - a.x, b.z - a.z); if (d <= 8 && d < bd && (window.tablefolk?.canSeeEachOther?.(c, o) ?? true)) { best = o; bd = d; } }
    return best;
  }
  async function fighterTurn(c) {
    const pl = preyFor(c); if (!pl || pl.defeated) return;
    const tgt = pl === me() ? 'player' : pl.id;
    // a quarrel (mind.js tempers), not a monster's hunt: no blow at someone already down to a third of their health
    if (!isHostile(c) && !pl._threat && !(pl !== me() && isHostile(pl))) { const hp = pl === me() ? { hp: state.player?.hp ?? 20, max: state.player?.maxHp ?? 20 } : { hp: getBrainConfig(pl.id).hp ?? 10, max: getBrainConfig(pl.id).maxHp ?? 10 }; if (hp.hp <= hp.max / 3) { window.tablefolkMind?.standDown?.(c); return; } }
    const a = c.logicalPos || c.root.position, b = pl.logicalPos || pl.root.position, d = Math.hypot(b.x - a.x, b.z - a.z);
    const C = window.tablefolkCombat;
    if (d > 8) return;
    // an enemy with a mind says something as the fight starts (its LLM turn
    // runs alongside; the blows don't wait for it)
    if (!c._taunted && pl === me() && talksToo(c) && sees(c)) {
      c._taunted = true;
      const cfg = getBrainConfig(c.id);
      setBrainConfig(c.id, { pendingChat: (cfg.pendingChat || []).concat([`[event] ${playerName()} has come within reach. You are going to fight them: say one short line to them first.`]).slice(-5) });
      window.tablefolk?.runAgentTurn?.(c)?.catch?.(() => {});
    }
    if (d <= (C?.REACH ?? 1.6)) { C?.attack(c, tgt); await sleep(900); return; }
    const route = findRoute(new BABYLON.Vector3(a.x, 0, a.z), new BABYLON.Vector3(b.x, 0, b.z)); if (!route?.length) return;
    // walk two cells along the route, stopping short of the player
    const pts = [new BABYLON.Vector3(a.x, 0, a.z), ...route]; let left = Math.min(2, d - 1.2), end = pts[0];
    for (let i = 1; i < pts.length && left > 0; i++) { const seg = BABYLON.Vector3.Distance(pts[i - 1], pts[i]); const t = Math.min(1, left / seg); end = BABYLON.Vector3.Lerp(pts[i - 1], pts[i], t); left -= seg; }
    let tx = Math.round(end.x), tz = Math.round(end.z);
    if (!cellPassable(tx, tz) || occupantAt(tx, tz, c)) return;
    if (Math.abs(tx - a.x) < .1 && Math.abs(tz - a.z) < .1) return;
    const leg = findRoute(new BABYLON.Vector3(a.x, 0, a.z), new BABYLON.Vector3(tx, 0, tz)); if (!leg?.length) return;
    startTurnPath(c, leg); c.anim = 'walk'; playRig(c, 'walk', true);
    setTimeout(() => { if (c.anim === 'walk') { c.anim = 'idle'; playRig(c, 'idle', true); } }, c.turnMove.dur * 1000 + 80);
    await sleep(c.turnMove.dur * 1000 + 120);
    // close enough now: strike in the same turn, like a charge
    const a2 = c.logicalPos || c.root.position;
    if (Math.hypot(b.x - a2.x, b.z - a2.z) <= (C?.REACH ?? 1.6)) { C?.attack(c, tgt); await sleep(900); }
  }

  addEventListener('keydown', e => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'e' && me()) { e.preventDefault(); use(); }
    // Tab (or I): the Adventurer pane, instead of the browser's focus hop;
    // an open dialog, a menu or the debug window keeps Tab for its controls
    else if (k === 'i' || (k === 'tab' && !e.shiftKey && !document.querySelector('dialog[open],.tf-menu.open,#debugPanel') && !document.activeElement?.closest?.('dialog,[role=dialog],.tf-menu,#debugPanel'))) {
      e.preventDefault(); window.tablefolkTabs?.toggle?.('adventurer'); render();
    }
  });

  // ---------------------------------------------------------------- messages
  // Everything the game said (speech, fights, loot), for the Messages pane:
  // toasts vanish, this keeps the last 300 lines. Engine chatter is left out.
  const NOISE = /^(turn \d|selected |KayKit|.*rig anims|v8 real prop|world state|layout|loaded |rigged character|.* walks (toward|\d)|.* blocked walking|generated character|agent brains|scenario )/i;
  const history = [];
  function remember(text) {
    const t = String(text || '').trim(); if (!t || NOISE.test(t)) return;
    const kind = /attack|hits|misses|defeated|strikes|health/i.test(t) ? 'fight' : /picks up|opens|takes|gold|found/i.test(t) ? 'loot' : /^[\w-]+: /.test(t) ? 'talk' : 'info';
    history.push({ t: Date.now(), text: t, kind }); if (history.length > 300) history.shift();
    renderMessages();
  }
  function renderMessages() {
    const box = document.getElementById('msgPane'); if (!box || !box.offsetParent) return;
    const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
    box.innerHTML = history.length ? history.map(m => `<div class="msg m-${m.kind}"><time>${new Date(m.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>${esc(m.text)}</div>`).join('') : '<p class="pane-note">Nothing has happened yet.</p>';
    if (atEnd) box.scrollTop = box.scrollHeight;
  }

  // ---------------------------------------------------------------- hurt, defeat
  function hurtFlash() {
    let el = document.getElementById('hurtFlash');
    if (!el) { el = document.createElement('div'); el.id = 'hurtFlash'; document.body.appendChild(el); }
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }
  window.addEventListener('tablefolk-defeated', e => {
    if (e.detail?.id !== 'player') return;
    remember('You were defeated by ' + e.detail.by + '.');
    // a scenario with a "player_defeated" lose condition shows its own ending
    setTimeout(() => {
      if (!document.getElementById('scenarioEnd')?.hidden) return;
      let el = document.getElementById('defeatCard');
      if (!el) { el = document.createElement('div'); el.id = 'defeatCard'; el.className = 'scn-overlay'; document.body.appendChild(el); }
      el.innerHTML = `<div class="scn-card"><h2>You were defeated</h2><p>${esc(e.detail.by)} struck you down.</p><div class="scn-actions">
        <button type="button" data-d="restart">try again</button><button type="button" data-d="close">look around</button></div></div>`;
      el.hidden = false;
      el.onclick = ev => {
        const b = ev.target.closest('button'); if (!b) return;
        el.hidden = true;
        const a = window.tablefolkScenario?.active;
        if (b.dataset.d === 'restart' && a) window.tablefolkScenario.playScenario(a.scn, { code: a.code });
      };
    }, 700);
  });

  window.tablefolkPlay = { clickUse, clickedThing, thingKind, hostileTarget, isAnimal, ANIMALS, giveTo, remember, renderMessages, hurtFlash, use, acted, openChest, pickUp, takeGold, drink, drop, render, isHostile, talksToo, fighterTurn, preyFor, get busy() { return busy; } };
})();
