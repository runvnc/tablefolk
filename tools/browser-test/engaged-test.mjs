// engaged-test.mjs -- nobody runs off while the player talks to them, and "live": "wait" worlds (modes.js engaged,
// mayWalkTo, waiting; app.js walk primitives; live.js turnOf). No model (?model=none: the day runs in code).
// Plays scenarios/hearthvale.json (a living village, the player's avatar; threats left out):
//   A. someone busy with its day moves on its own (the control); the player steps up beside it, focuses the chat
//      box on it and types: it stops and stays put for 15 s, facing the player, while the others go on
//   B. while engaged, a walk away from its own turn is refused (its history says why); one toward the player is
//      not; after the player says "follow me ..." a walk away is allowed
//   C. the player walks off (> 5 squares) and clears the box: released, and it goes on with its day
//   D. the same village with "live": "wait": over 15 s nobody moves and nobody gets a turn of its own; the player
//      speaks to one: only that one gets a turn, the rest still stand
//   HEADLESS=1 ./launch-chrome.sh "about:blank"; node engaged-test.mjs [--base=http://localhost:8001] [--only=A|D]
import { chromium } from 'playwright-core';
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const BASE = arg('base', process.env.BASE || 'http://localhost:8001'), ONLY = arg('only', '');
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const ctx = b.contexts()[0], page = await ctx.newPage();
for (const p of ctx.pages()) if (p !== page) await p.close().catch(() => {});
await page.setViewportSize({ width: 1000, height: 700 });
await page.addInitScript(() => { try { localStorage.setItem('tablefolkTtsEnabled', '0'); localStorage.removeItem('tablefolk.mode'); } catch {} });
let fails = 0, n = 0; const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
const t0 = Date.now(), T = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
const check = (name, ok, info = '') => { n++; if (!ok) fails++; console.log(ok ? 'ok  ' : 'FAIL', `[${T()}]`, name, info ? '- ' + String(info).slice(0, 400) : ''); return ok; };
const ev = (fn, a) => page.evaluate(fn, a);

await page.goto(`${BASE}/app/?model=none&play=1&gfx=light&fps=10&intro=0&pace=busy&dayMinutes=3&t=${Date.now()}`);
await page.waitForFunction(() => window.tablefolkScenario && window.tablefolkModes && window.tablefolk?.runAgentTurn && window.tablefolk?.runAs, null, { timeout: 60000 });
// play the village (live: true, or "wait")
const play = live => ev(async live => {
  const scn = await (await fetch('/scenarios/hearthvale.json')).json();
  scn.threats = []; scn.live = live; scn.time = '08:00'; scn.dayMinutes = 3; delete scn.links; delete scn.subworlds;
  window.__eng = { turns: {}, calls: {} };
  const W = window.tablefolk;
  if (!W.__wrapped) { const orig = W.runAgentTurn.bind(W); W.runAgentTurn = (g, ...r) => { const id = g?.id || g; window.__eng.turns[id] = (window.__eng.turns[id] || 0) + 1; return orig(g, ...r); }; W.__wrapped = true; }
  if (!window.__engCalls) { window.__engCalls = true; addEventListener('tablefolk-model-call', e => { const id = e.detail?.agentId; if (id) window.__eng.calls[id] = (window.__eng.calls[id] || 0) + 1; }); }
  await window.tablefolkScenario.playScenario(scn, { testing: true });
}, live);
const ready = () => page.waitForFunction(() => window.tablefolkScenario?.active && state.characters?.length && state.playerAvatar && window.tablefolkLive?.on, null, { timeout: 60000 });
const positions = () => ev(() => Object.fromEntries(state.characters.map(c => { const p = c.logicalPos || c.root.position; return [c.id, [+p.x.toFixed(2), +p.z.toFixed(2)]]; })));
const moved = (a, b) => Object.fromEntries(Object.keys(a).map(k => [k, +Math.hypot(a[k][0] - b[k][0], a[k][1] - b[k][1]).toFixed(2)]));
// the path length walked over secs (sampled every 300 ms): one that walks away and back counts too
const track = (secs, ids = null) => ev(async ({ secs, ids }) => {
  const out = {}, last = {}, end = performance.now() + secs * 1000;
  while (performance.now() < end) {
    for (const c of state.characters) { if (ids && !ids.includes(c.id)) continue; const p = c.logicalPos || c.root.position; if (last[c.id]) out[c.id] = (out[c.id] || 0) + Math.hypot(p.x - last[c.id][0], p.z - last[c.id][1]); last[c.id] = [p.x, p.z]; }
    await new Promise(r => setTimeout(r, 300));
  }
  for (const k in out) out[k] = +out[k].toFixed(2);
  return out;
}, { secs, ids });
// the avatar onto a free square 1 away from g (its far side from where it was heading does not matter)
const beside = (id, far = 0) => ev(({ id, far }) => {
  const g = state.characters.find(c => c.id === id), p = g.logicalPos || g.root.position, pl = state.playerAvatar;
  const cells = []; for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) { const x = Math.round(p.x) + dx, z = Math.round(p.z) + dz, d = Math.hypot(x - p.x, z - p.z); if ((far ? d >= far && d <= far + 3 : d >= .9 && d <= 1.5) && cellPassable(x, z) && !occupantAt(x, z, pl)) cells.push([x, z, d]); }
  cells.sort((a, b) => a[2] - b[2]); const c = cells[0]; if (!c) return null;
  pl.turnMove = null; setCharacterLogicalPosition(pl, new BABYLON.Vector3(c[0], 0, c[1]));
  setCharacterFacing(pl, new BABYLON.Vector3(p.x - c[0], 0, p.z - c[1]));
  return c;
}, { id, far });
const focusChat = async (id, text) => {
  await ev(id => { const to = document.getElementById('chatTo'); if (to) { if (![...to.options].some(o => o.value === id)) to.add(new Option(id, id)); to.value = id; } }, id);
  await page.focus('#chatInput'); await page.fill('#chatInput', ''); await page.type('#chatInput', text, { delay: 40 });
};

if (!ONLY || ONLY === 'A') {
  await play(true); await ready();
  console.log(`[${T()}] village living; mode ${await ev(() => tablefolkModes.mode() + ' (' + tablefolkModes.source + ')')}`);
  await page.waitForTimeout(4000);
  // A. the control: who walks about by itself over 12 s
  const walked = await track(12);
  const busyOnes = Object.entries(walked).filter(([id]) => !/^(daisy|patch)$/.test(id)).sort((a, b) => b[1] - a[1]);
  check('A. the day moves people about (control)', busyOnes[0]?.[1] >= 2, JSON.stringify(walked));
  const id = busyOnes[0]?.[0];
  const spot = await beside(id);
  await focusChat(id, 'hello, I wanted to ask about my book');
  const st = await ev(id => ({ engaged: tablefolkModes.engaged(id), mayWalk: tablefolkModes.mayWalkTo(state.characters.find(c => c.id === id), null) }), id);
  check(`A. ${id} engaged once the player stands beside it typing`, st.engaged && !st.mayWalk, JSON.stringify({ ...st, spot }));
  await page.waitForTimeout(800);   // (a walk under way stops at its square)
  const p0 = await positions();
  const held = await track(15);
  const p1 = await positions();
  const others = Object.entries(held).filter(([k]) => k !== id && !/^(daisy|patch)$/.test(k)).reduce((a, [, v]) => a + v, 0);
  check(`A. ${id} stays put for 15 s while the player types`, (held[id] || 0) < .3 && moved(p0, p1)[id] < .3, `walked ${held[id] || 0}, the others ${others.toFixed(1)}`);
  check('A. the others go on with their day meanwhile', others >= 2, JSON.stringify(held));
  const facing = await ev(id => { const g = state.characters.find(c => c.id === id), a = g.logicalPos, b = state.playerAvatar.logicalPos, d = Math.hypot(b.x - a.x, b.z - a.z); return ((b.x - a.x) * g.dir.x + (b.z - a.z) * g.dir.z) / (d * (Math.hypot(g.dir.x, g.dir.z) || 1)); }, id);
  check(`A. ${id} faces the player`, facing > .6, 'cos ' + facing.toFixed(2));
  const card = await ev(id => (window.tablefolkMind.cardLines(state.characters.find(c => c.id === id)) || []).join(' | '), id);
  check('A. its prompt says to stay', /talking with you: stay here/.test(card), card.slice(0, 200));

  // B. its own walks while engaged
  const away = await ev(async id => {
    const g = state.characters.find(c => c.id === id), p = g.logicalPos;
    let far = null; for (let r = 6; r < 14 && !far; r++) for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) { const x = Math.round(p.x) + dx, z = Math.round(p.z) + dz; if (cellPassable(x, z) && !occupantAt(x, z, g) && findRoute(p, new BABYLON.Vector3(x, 0, z))?.length) { far = [x, z]; break; } }
    if (!far) return { none: true };
    const before = [p.x, p.z];
    await tablefolk.runAs(id, `walk("${far[0]},${far[1]}")`);
    await new Promise(r => setTimeout(r, 1500));
    const after = [g.logicalPos.x, g.logicalPos.z], hist = (state.globalHistory || []).slice(-4).join(' / ');
    return { far, moved: Math.hypot(after[0] - before[0], after[1] - before[1]), hist };
  }, id);
  check(`B. a walk away from its own turn is refused`, !away.none && away.moved < .3 && /stays here/.test(away.hist), JSON.stringify(away));
  const toward = await ev(async id => {
    const g = state.characters.find(c => c.id === id), pl = state.playerAvatar, pp = pl.logicalPos, p = g.logicalPos;
    // step back 3 squares first (allowed: code moving it with force, as modes.js halt does)
    let back = null; for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const x = Math.round(p.x) + dx, z = Math.round(p.z) + dz; if (Math.hypot(x - pp.x, z - pp.z) > Math.hypot(p.x - pp.x, p.z - pp.z) && Math.hypot(x - pp.x, z - pp.z) <= 4.5 && cellPassable(x, z) && !occupantAt(x, z, g)) { back = [x, z]; break; } }
    if (!back) return { none: true };
    setCharacterLogicalPosition(g, new BABYLON.Vector3(back[0], 0, back[1]));
    const d0 = Math.hypot(back[0] - pp.x, back[1] - pp.z);
    await tablefolk.runAs(id, 'walk(player)');
    await new Promise(r => setTimeout(r, 2500));
    const hist = (state.globalHistory || []).filter(h => h.includes(' ' + id + ':')).slice(-1)[0] || '';
    return { d0, d1: Math.hypot(g.logicalPos.x - pp.x, g.logicalPos.z - pp.z), hist };
  }, id);
  check('B. a walk toward the player is allowed', toward.none || (toward.d1 < toward.d0 - .2 && !/stays here/.test(toward.hist)), JSON.stringify(toward));
  const asked = await ev(async ({ id, far }) => {
    const g = state.characters.find(c => c.id === id), p = g.logicalPos, before = [p.x, p.z];
    dispatchEvent(new CustomEvent('tablefolk-player-chat', { detail: { agentId: id, text: 'follow me, show me the tavern' } }));
    await tablefolk.runAs(id, `walk("${far[0]},${far[1]}")`);
    await new Promise(r => setTimeout(r, 1200));
    return { moved: Math.hypot(g.logicalPos.x - before[0], g.logicalPos.z - before[1]), walking: !!g.turnMove && !g.turnMove.held };
  }, { id, far: away.far || [0, 0] });
  check('B. after "follow me, show me ..." a walk away is allowed', asked.moved > .3 || asked.walking, JSON.stringify(asked));

  // C. the player walks off: released, it goes on with its day
  await ev(() => { const i = document.getElementById('chatInput'); i.value = ''; i.blur(); });
  const off = await beside(id, 9);
  const rel = await ev(async id => { await new Promise(r => setTimeout(r, 600)); return tablefolkModes.engaged(id); }, id);
  check('C. released when the player is more than 5 squares off', !rel, JSON.stringify(off));
  const after = await track(25, [id]);
  check(`C. ${id} goes on with its day`, (after[id] || 0) >= 1, JSON.stringify(after));
}

if (!ONLY || ONLY === 'D') {
  if (process.env.DBG) { page.on('console', m => { if (/\[dbg0\]/.test(m.text())) console.log(m.text().slice(0, 900)); }); await ev(() => { const o1 = window.startTurnPath, o2 = window.startTurnMove; window.startTurnPath = function (g, ...r) { if (g !== state.playerAvatar) console.log('[dbg0] path', g.id, performance.now() | 0, state.characters.includes(g), new Error().stack.split('\n').slice(2, 9).join(' | ')); return o1.call(this, g, ...r); }; window.startTurnMove = function (g, ...r) { if (g !== state.playerAvatar) console.log('[dbg0] move', g.id, new Error().stack.split('\n').slice(2, 9).join(' | ')); return o2.call(this, g, ...r); }; }); }
  if (!ONLY) { await page.goto(`${BASE}/app/?model=none&play=1&gfx=light&fps=10&intro=0&pace=busy&dayMinutes=3&t=${Date.now()}`); await page.waitForFunction(() => window.tablefolkScenario && window.tablefolkModes && window.tablefolk?.runAgentTurn && window.tablefolk?.runAs, null, { timeout: 60000 }); }
  await play('wait'); await ready();
  console.log(`[${T()}] village waiting ("live": "wait"); mode ${await ev(() => tablefolkModes.mode() + ' (' + tablefolkModes.source + '), waiting ' + tablefolkModes.waiting())}`);
  // the player well away from everyone
  await ev(() => { const pl = state.playerAvatar, ps = state.characters.map(c => c.logicalPos); let best = null, bd = -1; for (let x = -20; x <= 20; x++) for (let z = -16; z <= 16; z++) { if (!cellPassable(x, z) || occupantAt(x, z, pl)) continue; const d = Math.min(...ps.map(p => Math.hypot(p.x - x, p.z - z))); if (d > bd) { bd = d; best = [x, z]; } } if (best) setCharacterLogicalPosition(pl, new BABYLON.Vector3(best[0], 0, best[1])); });
  await page.waitForTimeout(3000);
  await ev(() => { window.__eng.turns = {}; window.__eng.calls = {}; });
  if (process.env.DBG) { page.on('console', m => { if (/\[dbg\]/.test(m.text())) console.log(m.text().slice(0, 700)); }); await ev(() => { const o1 = window.startTurnPath, o2 = window.startTurnMove, o3 = window.setCharacterLogicalPosition; window.startTurnPath = function (g, ...r) { if (g !== state.playerAvatar) console.log('[dbg] path', g.id, state.characters.includes(g), new Error().stack.split('\n').slice(2, 8).join(' | ')); return o1.call(this, g, ...r); }; window.startTurnMove = function (g, ...r) { if (g !== state.playerAvatar) console.log('[dbg] move', g.id, new Error().stack.split('\n').slice(2, 8).join(' | ')); return o2.call(this, g, ...r); }; window.setCharacterLogicalPosition = function (g, ...r) { if (g !== state.playerAvatar) console.log('[dbg] setpos', g.id, new Error().stack.split('\n').slice(2, 6).join(' | ')); return o3.call(this, g, ...r); }; }); }
  const w = await track(15);
  const total = Object.values(w).reduce((a, v) => a + v, 0), turns = await ev(() => ({ ...window.__eng.turns }));
  check('D. a "wait" world: nobody moves for 15 s', total < .3, JSON.stringify(w));
  check('D. ... and nobody gets a turn of its own', !Object.keys(turns).length, JSON.stringify(turns));
  const diag = await ev(() => tablefolkModes.diagRow()?.[2] || '');
  check('D. Running now says the world waits', /waits/.test(diag), diag);
  // the player speaks to one
  const id = await ev(() => state.characters.find(c => !/^(daisy|patch)$/.test(c.id) && !c.pose)?.id || state.characters[0].id);
  await beside(id);
  await focusChat(id, `@${id} hello there, I am looking for my book`);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const st = await ev(id => { const g = state.characters.find(c => c.id === id); return { engaged: tablefolkModes.engaged(g), think: tablefolkModes.mayThink(g), othersThink: state.characters.filter(c => c !== g && tablefolkModes.mayThink(c)).map(c => c.id), heard: !!g._heard, pending: tablefolk.getBrainConfig(id).pendingChat || [] }; }, id);
  check(`D. spoken to: ${id} is engaged and may think (its answer is not held back)`, st.engaged && st.think && st.heard, JSON.stringify(st));
  check('D. ... nobody else may', !st.othersThink.length, JSON.stringify(st.othersThink));
  await page.waitForTimeout(4500);
  const w2 = await track(8);
  const t2 = await ev(() => ({ ...window.__eng.turns }));
  const others = Object.entries(w2).filter(([k]) => k !== id).reduce((a, [, v]) => a + v, 0);
  check('D. ... no one else gets a turn', Object.keys(t2).every(k => k === id), JSON.stringify(t2));
  check('D. ... the rest still stand', others < .3, JSON.stringify(w2));
}

if (errs.length) check('no page errors', false, errs.slice(0, 3).join(' / ')); else check('no page errors', true);
console.log(`\n${n - fails}/${n} passed`);
await page.close().catch(() => {}); await b.close().catch(() => {});
process.exit(fails ? 1 : 0);
