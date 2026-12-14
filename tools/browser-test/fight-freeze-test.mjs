// fight-freeze-test.mjs (2026-12-13): is the player ever held during a fight? The Night Watch, its wolves
// called at once, the player walking at them and swinging for SECONDS seconds while the characters think on
// OpenRouter (the reported freeze: "X's turn", seconds without moving, mid-fight). Prints the longest time the
// player could not step (state.npcBusy or the turn bar), the steps and swings refused, and the model calls made.
// The player's experience, besides being held: frames (rAF gaps: p50, p95, worst, hitches over 100 ms),
// long tasks on the main thread, the gap between swings, the health lost (do the wolves still fight?),
// blows by the others (do allies with a mind join in?), their model turns and the first one's delay.
//   CDP_PORT=9231 BASE=http://localhost:8000 [OPENROUTER_API_KEY=...] node tools/browser-test/fight-freeze-test.mjs
//     [--brain=or|browser|local --llm=http://127.0.0.1:8080/v1 --llm-model=<id>] [--model=gemma4-e4b-litert] [--autonomy=free] [--mode=living] [--pace=busy]
//     [--fights=realtime|turns] [--seconds=60] [--shots=<dir>]   (APPROVE_DOWNLOAD=1: a rented box only)
// (the box's own server is http://localhost:8000 from its Chrome: tools/cloud-gpu/play-box.sh)
import { chromium } from 'playwright-core';
const arg = (k, d) => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=')[1] || d;
const SECONDS = +arg('seconds', 60), FIGHTS = arg('fights', 'realtime'), BRAIN = arg('brain', 'or'), SHOTS = arg('shots', '');
const q = ['autonomy', 'mode', 'pace', 'model'].filter(k => arg(k)).map(k => `${k}=${arg(k)}`).join('&');
const base = process.env.BASE || 'http://localhost:8000', key = process.env.OPENROUTER_API_KEY;
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9231));
const ctx = b.contexts()[0] || await b.newContext();
const page = await ctx.newPage();
const t0 = Date.now(), ts = () => ((Date.now() - t0) / 1000).toFixed(1);
let orCalls = 0; const errors = [];
page.on('request', r => { if (/openrouter\.ai\/api\/v1\/chat/.test(r.url())) orCalls++; });
page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
await page.addInitScript(f => { try { localStorage.setItem('tablefolkTtsEnabled', '0'); localStorage.setItem('tablefolk.fights', f); for (const k of Object.keys(localStorage)) if (k.startsWith('tablefolk-mind:')) localStorage.removeItem(k); } catch {} }, FIGHTS);
const url = `${base}/app/?play=1&gfx=light&intro=0${q ? '&' + q : ''}&scenario=/scenarios/nightwatch.json&t=${Date.now()}`;
console.log('open', url, 'brain', BRAIN);
await page.goto(url);
await page.waitForFunction(() => !!window.tfOwnModel, null, { timeout: 60000 });
if (BRAIN === 'local') {   // a local AI server the player already runs (Strata, llama-server): Settings' own server
  const again = await page.evaluate(([u, m]) => { const was = localStorage.getItem('tablefolk_llm_endpoint'); window.tfOwnModel.set({ provider: 'custom', baseURL: u, model: m, apiKey: '', useForPlay: true }); return localStorage.getItem('tablefolk_llm_endpoint') !== was; }, [arg('llm', 'http://127.0.0.1:8080/v1'), arg('llm-model', '')]);
  if (again) await page.goto(url);
} else if (BRAIN === 'browser') await page.evaluate(() => { const was = localStorage.getItem('tablefolk_model'); localStorage.removeItem('tablefolk_model'); window.tfOwnModel?.set?.({ useForPlay: false }); return was; }).then(was => was === 'endpoint' && page.goto(url));
else if (key) {
  const again = await page.evaluate(k => { const was = localStorage.getItem('tablefolk_model'); window.tfOwnModel.set({ provider: 'openrouter', apiKey: k, useForPlay: true }); return was !== 'endpoint'; }, key);
  if (again) await page.goto(url);
}
for (;;) {
  const s = await page.evaluate(() => ({ ready: !!window.tablefolk?.brainReady?.(), n: window.TABLEFOLK_STATE?.characters?.length, av: !!window.TABLEFOLK_STATE?.playerAvatar, key: window.tablefolkBrainInfo?.()?.key, consent: !document.getElementById('modelConsent')?.hidden })).catch(() => ({}));
  if (s.consent && process.env.APPROVE_DOWNLOAD === '1') { await page.evaluate(() => document.getElementById('approveModelDownload')?.click()); await page.waitForTimeout(2000); continue; }
  if (s.consent) { console.log('a model download prompt: not approving (APPROVE_DOWNLOAD=1 on a rented box)'); process.exit(2); }
  if (s.ready && s.n && s.av) { console.log(`ready in ${ts()} s (${s.key})`); break; }
  if (+ts() > (+process.env.READY_TIMEOUT || 120)) { console.log('never ready', JSON.stringify(s)); process.exit(3); }
  await page.waitForTimeout(1000);
}
await page.waitForTimeout(3000);
if (arg('live')) await page.evaluate(() => window.tablefolkModes?.letLive?.(true));
const shooter = SHOTS ? (async () => { for (let i = 0; i < 4; i++) { await page.waitForTimeout(SECONDS * 250); await page.screenshot({ path: `${SHOTS}/fight-${BRAIN}-${FIGHTS}-${i}.jpg`, quality: 60 }).catch(() => {}); } })() : null;
// a turn-based encounter: shots as it starts (the call) and 4 s on (the red turn bar)
let stopWatch = false;
const turnShots = SHOTS && FIGHTS === 'turns' ? (async () => { while (!stopWatch) { const m = await page.evaluate(() => window.tablefolkModes?.mode?.()).catch(() => null); if (m === 'turns') { await page.waitForTimeout(500); await page.screenshot({ path: `${SHOTS}/encounter-start-${BRAIN}.jpg`, quality: 70 }).catch(() => {}); await page.waitForTimeout(4000); await page.screenshot({ path: `${SHOTS}/encounter-bar-${BRAIN}.jpg`, quality: 70 }).catch(() => {}); return; } await page.waitForTimeout(250); } })() : null;
const r = await page.evaluate(async SECONDS => {
  const S = window.TABLEFOLK_STATE, sleep = ms => new Promise(r => setTimeout(r, ms));
  const pos = g => g.logicalPos || g.root.position, me = () => S.playerAvatar;
  const T = window.tablefolkThreats; try { T.now(); } catch (e) { return { err: 'threats.now: ' + e.message }; }
  const foes = () => S.characters.filter(c => !c.defeated && (c._threat || window.tablefolkPlay?.isHostile?.(c)));
  for (let i = 0; i < 40 && !foes().length; i++) await sleep(250);
  if (!foes().length) return { err: 'no wolves came' };
  // the player starts 3 squares from the nearest wolf
  // the player stands by the first villager (the wolves come to the village: the characters are in it)
  const ally = S.characters.find(c => !c._threat && !window.tablefolkPlay?.isHostile?.(c)), free = (x, z) => cellPassable(x, z) && !occupantAt(x, z, me());
  if (ally) { const a = pos(ally); let start = null; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [2, 0], [0, 2]]) if (!start && free(Math.round(a.x) + dx, Math.round(a.z) + dz)) start = { x: Math.round(a.x) + dx, z: Math.round(a.z) + dz }; if (start) window.tablefolk.setCharacterLogicalPosition(me(), start); }
  let waves = 1, quietSince = 0;
  // frames and long tasks; blows by whom; the others' model turns
  const frames = []; let lastF = performance.now(), fOn = true;
  // jumps: a body that moved more than 0.9 squares in one frame (a walk snapped to its end), by whom
  const lastPos = new Map(), jumps = {};
  const raf = () => { const n = performance.now(); const dt = n - lastF; frames.push(dt); lastF = n;
    for (const c of S.characters.concat(S.playerAvatar ? [S.playerAvatar] : [])) { if (!c?.root || c.defeated) continue; const p = c.root.position, q = lastPos.get(c); if (q && dt < 100 && Math.hypot(p.x - q.x, p.z - q.z) > .9) jumps[c.id] = (jumps[c.id] || 0) + 1; lastPos.set(c, { x: p.x, z: p.z }); }
    if (fOn) requestAnimationFrame(raf); }; requestAnimationFrame(raf);
  const longs = []; let po; try { po = new PerformanceObserver(l => l.getEntries().forEach(e => longs.push([e.startTime, e.duration]))); po.observe({ type: 'longtask', buffered: false }); } catch {}
  // what ran in the slow frames (Long Animation Frames: the scripts by file and function)
  const loafs = []; let lo; try { lo = new PerformanceObserver(l => l.getEntries().forEach(e => { if (e.duration > 200) loafs.push({ at: Math.round(e.startTime), ms: Math.round(e.duration), render: Math.round(e.renderStart ? e.startTime + e.duration - e.renderStart : 0), scripts: (e.scripts || []).filter(x => x.duration > 30).sort((a, b) => b.duration - a.duration).slice(0, 3).map(x => `${Math.round(x.duration)}ms ${x.invoker || ''} ${(x.sourceFunctionName || '?')}@${String(x.sourceURL || '').split('/').pop().split('?')[0]}:${x.sourceCharPosition ?? ''}`) }); })); lo.observe({ type: 'long-animation-frame', buffered: false }); } catch {}
  const blows = {}, C = window.tablefolkCombat, atk0 = C.attack;
  C.attack = (g, t) => { const id = g === S.playerAvatar ? 'player' : g.id; blows[id] = (blows[id] || 0) + 1; return atk0(g, t); };
  const spans = []; const time = (o, k, name) => { const f = o?.[k]; if (typeof f !== 'function') return; o[k] = function (...a) { const t = performance.now(), r = f.apply(this, a); const end = () => { const d = performance.now() - t; if (d > 150) spans.push([name, Math.round(t - tStart0), Math.round(d)]); }; if (r?.then) r.then(end, end); else end(); return r; }; };
  const tStart0 = performance.now(); time(window, 'findRoute', 'findRoute'); time(window, 'createKayKitCharacter', 'new character'); time(window.tablefolkThreats, 'now', 'wolves come');
  const turns = []; const tStart = performance.now(); addEventListener('tablefolk-agent-turn', e => turns.push({ t: Math.round(performance.now() - tStart), id: e.detail?.agentId, line: String(e.detail?.line || '').slice(0, 80) }));
  const hp0 = S.player?.hp; let lastSwing = 0; const swingGaps = [];
  const out = { steps: 0, stepsRefused: 0, swings: 0, longestHeld: 0, heldTotal: 0, banners: new Set(), modes: new Set(), hpEnd: 0, wolvesDown: 0 };
  let heldSince = null; const t0 = performance.now();
  const held = () => S.npcBusy || window.tablefolkModes?.turn?.busy;
  const sampler = setInterval(() => {
    const h = held(), now = performance.now(); out.modes.add(window.tablefolkModes?.mode?.());
    const bn = document.getElementById('npcTurnBanner'); if (bn?.classList.contains('show')) out.banners.add(bn.textContent);
    if (h && heldSince == null) heldSince = now;
    if (!h && heldSince != null) { out.longestHeld = Math.max(out.longestHeld, now - heldSince); out.heldTotal += now - heldSince; heldSince = null; }
  }, 50);
  while (performance.now() - t0 < SECONDS * 1000 && !me().defeated) {
    // a menu (Brenna's briefing) pauses the world: close it as a player would, and count it
    if (window.tablefolkModes?.paused) { out.pauses = (out.pauses || 0) + 1; out.pausedFor = window.tablefolkModes.pauseWhy; try { window.tablefolkMenu?.close?.(); } catch {} try { window.tablefolkModes.resume?.(); } catch {} await sleep(150); }
    const g = me(), list = foes();
    // a new wave 4 s after the last wolf falls
    if (!list.length) { quietSince ||= performance.now(); if (performance.now() - quietSince > 4000) { try { T.now(); waves++; } catch {} quietSince = 0; } await sleep(200); continue; }
    quietSince = 0;
    const p = pos(g), f = list.sort((a, b) => Math.hypot(pos(a).x - p.x, pos(a).z - p.z) - Math.hypot(pos(b).x - p.x, pos(b).z - p.z))[0];
    const d = Math.hypot(pos(f).x - p.x, pos(f).z - p.z);
    // turn mode: end the turn when nothing is left to do in it
    if (window.tablefolkModes?.mode?.() === 'turns' && !window.tablefolkModes.turn.busy && (window.tablefolkModes.turn.left <= 0 || S.playerAttackLock)) { window.tablefolkModes.endTurn(); await sleep(200); continue; }
    if (d <= (window.tablefolkCombat?.REACH ?? 1.6)) { const before = S.playerAttackLock; window.tablefolkCombat.attack(g, f.id); if (S.playerAttackLock !== before) { out.swings++; const n = performance.now(); if (lastSwing) swingGaps.push(n - lastSwing); lastSwing = n; } await sleep(100); continue; }
    lastSwing = 0;
    if (g.turnMove) { await sleep(60); continue; }
    // the next cell of a route to the wolf (the way a player would walk round things)
    const route = findRoute(new BABYLON.Vector3(p.x, 0, p.z), new BABYLON.Vector3(pos(f).x, 0, pos(f).z)) || [];
    const nx = route[0] || pos(f), dx = Math.round(nx.x - p.x), dz = Math.round(nx.z - p.z);
    const dir = Math.abs(dx) >= Math.abs(dz) ? new BABYLON.Vector3(Math.sign(dx) || 0, 0, 0) : new BABYLON.Vector3(0, 0, Math.sign(dz));
    if (!dir.x && !dir.z) { await sleep(120); continue; }
    const why = held() ? 'held' : window.tablefolkModes?.blockStep?.() ? 'turn' : 'blocked';
    if (playerStep(dir)) out.steps++; else { out.stepsRefused++; (out.refusedWhy ||= {})[why] = (out.refusedWhy[why] || 0) + 1; }
    await sleep(120);
  }
  clearInterval(sampler); fOn = false; po?.disconnect(); lo?.disconnect(); C.attack = atk0;
  const sorted = frames.slice(5).sort((a, b) => a - b), pct = p => Math.round(sorted[Math.floor(sorted.length * p)] || 0);
  out.frames = { n: sorted.length, p50: pct(.5), p95: pct(.95), worst: Math.round(sorted.at(-1) || 0), hitches100: sorted.filter(x => x > 100).length, hitches250: sorted.filter(x => x > 250).length };
  out.longTasks = { n: longs.length, worst: Math.round(Math.max(0, ...longs.map(x => x[1]))), total: Math.round(longs.reduce((a, b) => a + b[1], 0)) };
  const sg = swingGaps.sort((a, b) => a - b); out.swingGap = sg.length ? { median: Math.round(sg[sg.length >> 1]), worst: Math.round(sg.at(-1)) } : null;
  out.hpLost = (hp0 ?? 0) - (S.player?.hp ?? 0); out.blows = blows;
  out.spans = spans.slice(0, 12); out.longList = longs.filter(x => x[1] > 200).map(x => [Math.round(x[0] - tStart0), Math.round(x[1])]).slice(0, 12); 
  out.slowFrames = loafs.map(x => ({ ...x, at: Math.round(x.at - tStart0) })).slice(0, 10);
  out.jumps = jumps; out.modelTurns = turns.length; out.firstTurnMs = turns[0]?.t ?? null; out.turnSample = turns.slice(0, 6);
  if (heldSince != null) { out.longestHeld = Math.max(out.longestHeld, performance.now() - heldSince); out.heldTotal += performance.now() - heldSince; }
  out.hpEnd = S.player?.hp; out.wolvesDown = S.characters.filter(c => c.defeated && (c._threat || /wolf/i.test(c.charModel || ''))).length;
  out.seconds = Math.round((performance.now() - t0) / 1000); out.waves = waves;
  return { ...out, banners: [...out.banners], modes: [...out.modes], longestHeld: Math.round(out.longestHeld), heldTotal: Math.round(out.heldTotal) };
}, SECONDS);
await shooter; stopWatch = true; await turnShots;
console.log(JSON.stringify({ brain: BRAIN, query: q, fights: FIGHTS, ...r, openrouterCalls: orCalls, errors: errors.slice(0, 5) }, null, 1));
await page.close();
process.exit(0);
