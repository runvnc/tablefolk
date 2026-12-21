/* spawn-tool.js -- the Spawn tool: watch the world and drop monsters or animals into it.
 *
 * The power bar's "Spawn" (powers.js tablefolkBar; it shows in any world when the page was
 * opened with ?spawn=1 (the world builder's Play button adds it), when Settings' "Spawn tool"
 * is ticked (localStorage tablefolk.spawnTool), or while anything spawned is still about).
 * The strip above the bar: the body (the game's monsters and animals, the world's own and
 * library bodies bodies.js has registered, people), hit points (blank: the body's usual),
 * hostile or not (blank: the body's way: mindless monsters fight, animals wander, people talk),
 * then each click on the ground puts one there. The list shows who was spawned with their
 * health (live), each with × to remove it; "remove all"; Done (or Esc) ends the clicking.
 *
 * They are real characters: packages.js spawnAt (the path a package's api.spawn takes:
 * app.js spawnAgent and a brain config with hp, maxHp, hostile), so play.js fights with them,
 * combat.js counts their health and defeats them, live.js wanders animals and sends hostile
 * ones after their prey. The world is set living on the first spawn when it was not (so they
 * move while the player watches; the Characters button pauses it again).
 * They are marked g._spawned and kept out of the saved game (app.js worldStateData) and of
 * the world itself: nothing here writes the scenario.
 *
 *   window.tablefolkSpawn = { open(), close(), spawn(model, x, z, { hp, hostile }), remove(id), removeAll(), list(), enabled() }
 * Loaded after powers.js, threats.js and orders.js (preflight.js); uses app.js globals (state, cellPassable,
 * occupantAt, disposeCharacter, refreshAgentSelect, getBrainConfig, FIGURES).
 */
(function () {
  const KEY = 'tablefolk.spawnTool';
  const B = () => window.tablefolkBar;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nice = m => String(m || '').replace(/_/g, ' ');
  const toast = (t, type) => window.tablefolkToast?.(t, { type: type || 'info' });
  const urlOn = /(?:^|[?&])spawn=1\b/.test(location.search);
  const settingOn = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
  const spawned = [];   // characters this tool put in the world
  const alive = () => { for (let i = spawned.length - 1; i >= 0; i--) if (!state.characters.includes(spawned[i])) spawned.splice(i, 1); return spawned; };
  const enabled = () => urlOn || settingOn() || alive().length > 0;

  // the same lists the world builder offers (builder.js MONSTERS, ANIMALS, PEOPLE)
  const MONSTERS = ['wolf', 'goblin', 'skeleton', 'skeleton_warrior', 'skeleton_farmer', 'zombie', 'orc', 'kobold', 'rat', 'spider', 'bat', 'ghost', 'slime', 'snake', 'wasp', 'frog', 'bunny', 'imp', 'mushroom_warrior', 'wyrmling', 'lizardman', 'gnoll', 'werewolf', 'mummy', 'bear', 'demon', 'troll', 'ogre', 'minotaur', 'giant', 'gargoyle', 'dark_knight', 'lich', 'vampire', 'dragon', 'red_dragon', 'bandit', 'cultist', 'skeleton_classic', 'skeleton_warrior_classic', 'zombie_classic', 'kobold_classic', 'demon_classic', 'giant_classic', 'imp_classic'];
  const ANIMALS = ['deer', 'stag', 'fox', 'dog', 'husky', 'cow', 'bull', 'horse', 'white_horse', 'donkey', 'alpaca', 'pig', 'sheep'];
  const PEOPLE = ['villager', 'peasant', 'peasant_woman', 'farmer', 'woodsman', 'huntress', 'adventurer', 'adventurer_woman', 'hooded', 'guard', 'merchant', 'priest', 'dwarf', 'elf', 'witch', 'wizard', 'swordsman', 'swordswoman', 'sorceress', 'wanderer', 'king'];
  const known = m => { try { return !!(FIGURES[m] || (typeof AVATAR_MODELS !== 'undefined' && AVATAR_MODELS[m])); } catch { return true; } };
  function groups() {
    const reg = window.tablefolkBodies?.list?.() || [], kind = m => window.tablefolkBodies?.get?.(m)?.kind;
    const own = reg.filter(m => !MONSTERS.includes(m) && !ANIMALS.includes(m) && !PEOPLE.includes(m));
    return [
      ['Monsters', [...MONSTERS.filter(known), ...own.filter(m => kind(m) === 'monster')]],
      ['Animals', [...ANIMALS.filter(known), ...own.filter(m => kind(m) === 'animal')]],
      ['This world and the library', own.filter(m => !['monster', 'animal'].includes(kind(m)))],
      ['People', PEOPLE.filter(known)],
    ].filter(([, l]) => l.length);
  }
  // the body's usual hit points (scenario.js MONSTER_HP, a pack's body's "hp"), as a scenario character gets them
  const defaultHp = m => +window.tablefolkScenario?.MONSTER_HP?.[m] || +window.tablefolkBodies?.get?.(m)?.hp || 10;
  const isAnimalBody = m => ANIMALS.includes(m) || !!window.tablefolkBodies?.isAnimal?.(m);
  const P = () => window.tablefolkPlay;
  const wayOf = g => P()?.isHostile?.(g) ? 'hostile' : P()?.isAnimal?.(g) ? 'animal' : 'talks';

  // ---- spawning (packages.js spawnAt: app.js spawnAgent + the brain config a package's spawn gives) ----
  const pick = { model: 'wolf', hp: '', hostile: '' };
  try { Object.assign(pick, JSON.parse(localStorage.getItem(KEY + '.pick') || '{}')); } catch {}
  const savePick = () => { try { localStorage.setItem(KEY + '.pick', JSON.stringify(pick)); } catch {} };
  function freeCellNear(x, z) {
    const ok = (a, b) => { try { return cellPassable(a, b) && !occupantAt(a, b, null); } catch { return true; } };
    if (ok(x, z)) return { x, z };
    for (let r = 1; r <= 3; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) if (Math.max(Math.abs(dx), Math.abs(dz)) === r && ok(x + dx, z + dz)) return { x: x + dx, z: z + dz };
    return null;
  }
  let busy = false;
  async function spawn(model, x, z, o = {}) {
    const at = freeCellNear(Math.round(x), Math.round(z));
    if (!at) { toast('no free square there', 'error'); return null; }
    const spawnAt = window.tablefolkPackages?.spawnAt; if (!spawnAt) { toast('spawning is not ready yet', 'error'); return null; }
    const hp = Math.max(1, Math.round(+o.hp) || defaultHp(model)), hostile = o.hostile === true || o.hostile === 'true' ? true : o.hostile === false || o.hostile === 'false' ? false : null;
    const base = String(model).replace(/_classic$/, '').replace(/_/g, '');
    const g = await spawnAt(base, model, at.x, at.z, { hp, ...(hostile != null ? { hostile } : {}),
      personality: hostile === false && !isAnimalBody(model) && !PEOPLE.includes(model) ? `A ${nice(model)}, not looking for a fight.` : undefined });
    if (!g) { toast(`could not make a ${nice(model)}`, 'error'); return null; }
    g._spawned = true; spawned.push(g);
    // spawnAt keeps the body's way when "hostile" is not given (hostile: undefined: play.js isHostile decides)
    if (hostile == null) window.tablefolk?.setBrainConfig?.(g.id, { hostile: undefined });
    try { refreshAgentSelect(); } catch {}
    // they act while the player watches: a world that was not living starts living
    if (!window.tablefolkLive?.on) { try { window.tablefolkLive?.start?.(); toast('Characters live on their own now, so the spawned ones move (P pauses).'); } catch {} }
    try { window.dispatchEvent(new CustomEvent('tablefolk-spawned', { detail: { id: g.id, model, x: at.x, z: at.z, hp, hostile: wayOf(g) === 'hostile' } })); } catch {}
    console.info('[spawn]', g.id, model, 'at', at.x + ',' + at.z, 'hp', hp, wayOf(g));
    return g;
  }
  function remove(who) {
    const g = typeof who === 'string' ? spawned.find(c => c.id === who) : who; if (!g) return false;
    try { disposeCharacter(g); } catch (e) { console.warn('[spawn] remove', e); }
    state.characters = state.characters.filter(c => c !== g);
    try { state.brainConfigs.delete(g.id); } catch {}
    spawned.splice(spawned.indexOf(g), 1);
    try { refreshAgentSelect(); } catch {}
    return true;
  }
  const removeAll = () => { const n = alive().length; for (const g of [...spawned]) remove(g); return n; };

  // ---- the strip and the clicks ----
  let open = false, timer = 0;
  function hpText(g) { const c = getBrainConfig(g.id) || {}; return g.defeated || c.defeated ? 'defeated' : `${c.hp ?? c.maxHp ?? '?'}/${c.maxHp ?? '?'} hp`; }
  function listHtml() {
    const l = alive();
    return l.length ? `<span class="tfSpawnList">${l.map(g => `<button type="button" data-pick="drop" data-id="${esc(g.id)}" title="remove ${esc(g.id)}">${esc(g.id)} · ${esc(hpText(g))} · ${wayOf(g)} ×</button>`).join('')}<button type="button" data-pick="dropAll">remove all (${l.length})</button></span>` : '<small>Nothing spawned yet.</small>';
  }
  function stripHtml() {
    const opts = groups().map(([t, l]) => `<optgroup label="${esc(t)}">${l.map(m => `<option value="${esc(m)}"${m === pick.model ? ' selected' : ''}>${esc(nice(m))}</option>`).join('')}</optgroup>`).join('');
    return `<div class="tfKinds"><b>Spawn</b><select data-change="model" title="what to put down">${opts}</select>
      <label>hit points <input data-change="hp" type="number" min="1" max="999" value="${esc(pick.hp)}" placeholder="${defaultHp(pick.model)}" style="min-width:0;width:64px"></label>
      <select data-change="hostile" title="whether it attacks"><option value=""${pick.hostile === '' ? ' selected' : ''}>its own way (${isAnimalBody(pick.model) ? 'wanders' : PEOPLE.includes(pick.model) ? 'talks' : 'usually fights'})</option><option value="true"${pick.hostile === 'true' ? ' selected' : ''}>hostile: attacks</option><option value="false"${pick.hostile === 'false' ? ' selected' : ''}>peaceful</option></select>
      <small>click the ground to put one there</small><button type="button" data-pick="done" class="go">Done</button></div>
      <div class="tfMarks" id="tfSpawnList">${listHtml()}</div>`;
  }
  function refreshList() { const el = document.getElementById('tfSpawnList'); if (!el) return; const h = listHtml(); if (el._h !== h) el.innerHTML = el._h = h; }
  function arm() {
    B().useTool({ spawn: true, click: async cell => {
      if (!cell) { toast('click on the board', 'error'); return; }
      if (busy) return; busy = true;
      try { await spawn(pick.model, cell.x, cell.z, { hp: pick.hp, hostile: pick.hostile }); } finally { busy = false; }
      refreshList(); B().render();
    }, cancel: () => close() });
  }
  function openStrip() {
    if (!B()) return;
    open = true;
    B().pick(stripHtml(), {
      model: el => { pick.model = el.value; savePick(); openStrip(); },
      hp: el => { pick.hp = el.value; savePick(); },
      hostile: el => { pick.hostile = el.value; savePick(); },
      drop: b => { remove(b.dataset.id); refreshList(); B().render(); },
      dropAll: () => { const n = removeAll(); toast(n ? `${n} removed` : 'nothing to remove'); refreshList(); B().render(); },
      done: () => close(),
      cancel: () => close(),
    });
    arm();
    clearInterval(timer); timer = setInterval(() => { if (open) refreshList(); }, 700);
  }
  function close() { open = false; clearInterval(timer); if (B()?.tool()?.spawn) B().useTool(null); B()?.pick(null); B()?.render(); }
  function toggle() { if (open && B()?.tool()?.spawn) close(); else openStrip(); }

  const mount = () => B()?.add({ id: 'spawn', label: 'Spawn', icon: '🐺', order: 60, title: 'Spawn monsters and animals: pick one, click the ground, watch what everyone does (Esc stops; the list removes them)', run: toggle, on: () => open, when: () => enabled() && !window.TABLEFOLK_TABLETOP });
  // (powers.js may come later in the load: wait for the bar)
  (function tryMount(n = 0) { if (B()) mount(); else if (n < 200) setTimeout(() => tryMount(n + 1), 100); })();
  // a new world: nothing of ours is left in it
  addEventListener('tablefolk-scenario-started', () => { alive(); if (open) close(); B()?.render(); });

  // Settings' check box (index.html #spawnToolSetting)
  function wireSetting() {
    const cb = document.getElementById('spawnToolSetting'); if (!cb || cb._wired) return; cb._wired = true;
    cb.checked = settingOn();
    cb.addEventListener('change', () => { try { localStorage.setItem(KEY, cb.checked ? '1' : '0'); } catch {} if (!cb.checked && open && !urlOn) close(); B()?.render(); if (cb.checked) toast('The Spawn button is on the bar at the bottom.'); });
  }
  wireSetting(); addEventListener('DOMContentLoaded', wireSetting);

  window.tablefolkSpawn = { open: openStrip, close, spawn, remove, removeAll, list: () => alive().map(g => ({ id: g.id, model: g.charModel, way: wayOf(g), hp: getBrainConfig(g.id)?.hp, maxHp: getBrainConfig(g.id)?.maxHp, defeated: !!g.defeated })), enabled, defaultHp };
})();
