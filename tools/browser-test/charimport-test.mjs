// World builder: characters from a .glb (builder-assets.js importCharacterFile, bodies.js).
// Imports a rigged character with a walk, one with a single unnamed clip, one with no
// animations and one with no skeleton (the files are read here and sent as buffers, so a
// remote Chrome works), refuses one over the limit, gives the first to a villager and the
// second to the player, saves the first to the game's library, reloads the builder (the
// world kept in IndexedDB), opens another world (the library body offered there), then
// plays the first world through the builder's Play button (a long world goes by handoff):
// the villager walks on its own walk clip and answers (OPENROUTER_API_KEY: an OpenRouter
// brain; without it the talk step is skipped).
// Usage: CDP_PORT=9441 BASE=http://localhost:8241 [OPENROUTER_API_KEY=...] node charimport-test.mjs \
//          --out=results/charimport --guard=<rigged.glb> --cesium=<one-clip.glb> --still=<no-anim.glb> --rock=<no-skin.glb>
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';
import { basename } from 'node:path';
import { CAPTURE, mirror } from '../qa/lib.mjs';   // a headless WebGPU canvas shows black in page pictures: each frame read back and drawn on a 2D canvas over it
const arg = (k, d = '') => (process.argv.find(a => a.startsWith('--' + k + '=')) || '').split('=').slice(1).join('=') || d;
const base = process.env.BASE || 'http://localhost:8000', key = process.env.OPENROUTER_API_KEY || '';
const OUT = arg('out', 'results/charimport'); mkdirSync(OUT, { recursive: true });
const file = (p, name) => ({ name: name || basename(p), mimeType: 'model/gltf-binary', buffer: readFileSync(p) });
const results = []; const ok = (what, pass, info = '') => { results.push({ what, pass: !!pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'} ${what}${info ? ' :: ' + (typeof info === 'string' ? info : JSON.stringify(info)) : ''}`); };
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const ctx = b.contexts()[0];
const page = await ctx.newPage();
for (const p of ctx.pages()) if (p !== page) await p.close();
const errs = []; page.on('pageerror', e => errs.push('builder: ' + e));
await page.setViewportSize({ width: 1300, height: 1100 });
const shot = async (name, sel) => { const p = `${OUT}/${name}.png`; if (sel) await (await page.$(sel)).screenshot({ path: p }); else await page.screenshot({ path: p }); console.log('  picture', p); };
const ev = (f, a) => page.evaluate(f, a);

// the brain for the play step (same origin: localStorage), no speech
await page.goto(base + '/app/?art=1&t=' + Date.now());
await page.waitForFunction(() => !!window.tfOwnModel, null, { timeout: 60000 }).catch(() => {});
await ev(k => { localStorage.setItem('tablefolkTtsEnabled', '0'); if (k && window.tfOwnModel) window.tfOwnModel.set({ provider: 'openrouter', apiKey: k, useForPlay: true }); }, key);

// ---- the builder ----
await page.goto(base + '/builder/?t=' + Date.now());
await page.waitForFunction(() => !!window.tfBuilder && !!window.tfAssets, null, { timeout: 60000 });
await ev(async () => { const s = await (await fetch('/scenarios/goblin-bakery.json')).json(); window.tfBuilder.show({ scenario: s, model: 'test', ms: 0 }, { noScroll: true }); });
await page.waitForTimeout(800);
await page.click('[data-tab="assets"]'); await page.waitForTimeout(300);
const importChar = async f => {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-apact="bodyImport"]')]);
  await fc.setFiles(f);
  await page.waitForFunction(() => document.getElementById('bodyForm') || /Not imported/.test(document.getElementById('bodyStatus')?.textContent || ''), null, { timeout: 20000 });
  await page.waitForTimeout(200);
  return ev(() => ({ form: !!document.getElementById('bodyForm'), id: document.getElementById('bodyId')?.value, warnings: [...document.querySelectorAll('.bodywarn')].map(e => e.textContent), status: document.getElementById('bodyStatus')?.textContent || '',
    clips: Object.fromEntries([...document.querySelectorAll('[data-bodyclip]')].map(s => [s.dataset.bodyclip, s.value]).filter(([, v]) => v)), head: document.querySelector('#bodyForm b')?.parentElement?.textContent }));
};
// 1. a rigged character with its walk, under a new id
let r = await importChar(file(arg('guard'), 'town_guard.glb'));
ok('rigged GLB read: clips guessed', r.form && r.clips.idle && r.clips.walk, r);
await shot('01-import-rigged', '#charactersSec');
await page.fill('#bodyId', 'town_guard'); await page.fill('#bodyH', '1.3');
await page.click('[data-apact="bodyAdd"]'); await page.waitForTimeout(300);
ok('added to the world', await ev(() => !!tfAssets.worldBodies(tfBuilder.scenario).town_guard && tfBuilder.scenario.bodies.includes('town_guard')), await ev(() => document.getElementById('bodyStatus')?.textContent));
// 2. one unnamed clip (CesiumMan)
r = await importChar(file(arg('cesium'), 'CesiumMan.glb'));
ok('one-clip GLB: taken as its walk, no idle said', r.clips.walk && r.warnings.some(w => /idle/i.test(w)), r);
await shot('02-import-one-clip', '#charactersSec');
await page.fill('#bodyId', 'cesium_man'); await page.fill('#bodyH', '1.4');
await page.click('[data-apact="bodyAdd"]'); await page.waitForTimeout(300);
// 3. no animations, 4. no skeleton, 5. too big
r = await importChar(file(arg('still'), 'still_knight.glb'));
ok('no animations: said plainly', r.warnings.some(w => /no animations/i.test(w)), r.warnings);
await shot('03-no-animations', '#charactersSec');
await page.click('[data-apact="bodyCancel"]');
r = await importChar(file(arg('rock'), 'rock.glb'));
ok('no skeleton: said plainly', r.warnings.some(w => /no skeleton/i.test(w)), r.warnings);
await shot('04-no-skeleton', '#charactersSec');
await page.click('[data-apact="bodyCancel"]');
const big = Buffer.alloc(6.5e6); big.write('glTF', 0, 'latin1');
r = await importChar({ name: 'huge.glb', mimeType: 'model/gltf-binary', buffer: big });
ok('over the limit: refused with the size', !r.form && /6\.5 MB/.test(r.status), r.status);
await shot('05-too-big', '#charactersSec');

// assign: the villager pip and the player
await page.click('[data-tab="characters"]'); await page.waitForTimeout(300);
const pipIdx = await ev(() => tfBuilder.scenario.agents.findIndex(a => a.id === 'pip'));
await ev(i => { const b = document.querySelector(`[data-pick-agent="${i}"]`); b?.click(); }, pipIdx); await page.waitForTimeout(300);
const opts = await ev(i => [...document.querySelector(`select[data-path="agents.${i}.model"]`).options].map(o => o.text).filter(t => /this world|library/.test(t)), pipIdx);
ok('the body select offers this world\'s characters', opts.includes('★ this world: town_guard') && opts.includes('★ this world: cesium_man'), opts);
await page.selectOption(`select[data-path="agents.${pipIdx}.model"]`, 'town_guard'); await page.waitForTimeout(300);
ok('pip has the imported body', await ev(i => tfBuilder.scenario.agents[i].model, pipIdx) === 'town_guard');
await shot('06-assign-villager', '[data-panel="characters"]');
await page.click('[data-tab="player"]'); await page.waitForTimeout(200);
await page.selectOption('select[data-path="player.model"]', 'cesium_man'); await page.waitForTimeout(300);
ok('the player has the imported body', await ev(() => tfBuilder.scenario.player.model) === 'cesium_man');
await shot('07-assign-player', '[data-panel="player"]');
await page.click('[data-tab="layout"]').catch(() => {}); await page.waitForTimeout(1500);
await shot('08-map-editor', '[data-panel="layout"]');

// the game's library (the owner's server)
await page.click('[data-tab="assets"]'); await page.waitForTimeout(500);
await page.waitForSelector('[data-apact="bodyToLibrary"][data-k="town_guard"]', { timeout: 15000 }).catch(() => {});
if (await page.$('[data-apact="bodyToLibrary"][data-k="town_guard"]')) {
  page.once('dialog', d => d.accept());   // already there from an earlier run: replace
  await page.click('[data-apact="bodyToLibrary"][data-k="town_guard"]');
  await page.waitForFunction(() => /Saved "town_guard"|Not saved/.test(document.getElementById('bodyStatus')?.textContent || ''), null, { timeout: 30000 });
  const st = await ev(() => document.getElementById('bodyStatus').textContent);
  const lib = await ev(async () => (await (await fetch('/app/assets/pack.json', { cache: 'no-store' })).json()).bodies?.town_guard);
  const glbOk = await ev(async m => { const r = await fetch('/app/assets/' + m, { cache: 'no-store' }); return r.ok && (await r.arrayBuffer()).byteLength; }, lib?.model || 'x');
  ok('saved to the game\'s library: pack.json body and the file', /Saved/.test(st) && lib && glbOk > 1000, { st, lib: lib && { ...lib }, bytes: glbOk });
  await shot('09-library', '#charactersSec');
} else ok('saved to the game\'s library', false, 'no library button (not the owner?)');

// reload the builder: the world comes back from IndexedDB
await page.waitForTimeout(3500);
await page.goto(base + '/builder/?t=' + Date.now());
await page.waitForFunction(() => window.tfBuilder?.scenario?.agents, null, { timeout: 30000 }).catch(() => {});
const back = await ev(() => { const s = tfBuilder.scenario; return s && { title: s.title, pip: s.agents.find(a => a.id === 'pip')?.model, player: s.player?.model, bodies: s.bodies, own: Object.keys(tfAssets.worldBodies(s)) }; });
ok('reloaded builder keeps the characters and assignments', back?.pip === 'town_guard' && back?.player === 'cesium_man' && back.own.length === 2, back);
await page.click('[data-tab="assets"]').catch(() => {}); await page.waitForTimeout(600);
await shot('10-reloaded', '#charactersSec');
const world1 = await ev(() => JSON.parse(JSON.stringify(tfBuilder.scenario)));

// another world: the library body offered
await ev(async () => { const s = await (await fetch('/scenarios/goblin-bakery.json')).json(); s.title = 'Another world'; window.tfBuilder.show({ scenario: s, model: 'test', ms: 0 }, { noScroll: true }); });
await page.waitForTimeout(600); await page.click('[data-tab="characters"]'); await page.waitForTimeout(300);
const libOpts = await ev(() => [...document.querySelector('select[data-path="agents.0.model"]').options].map(o => o.text).filter(t => /library|this world/.test(t)));
ok('another world offers the library body (and not the first world\'s own)', libOpts.includes('📚 library: town_guard') && !libOpts.some(t => /cesium_man/.test(t)), libOpts);
await page.selectOption('select[data-path="agents.0.model"]', 'town_guard'); await page.waitForTimeout(200);
ok('picking it names it in the world\'s bodies hint', await ev(() => (tfBuilder.scenario.bodies || []).includes('town_guard')));
await shot('11-other-world', '[data-panel="characters"]');
const world2 = await ev(() => JSON.parse(JSON.stringify(tfBuilder.scenario)));

await ctx.addInitScript(CAPTURE);
// ---- play: world 2 (the library body, from the core pack) through its link ----
const game = async (label, pg, who, playerBody) => {
  pg.on('pageerror', e => errs.push(label + ': ' + e));
  await pg.setViewportSize({ width: 1280, height: 800 });
  await pg.waitForFunction(w => (window.TABLEFOLK_STATE?.characters || []).some(c => c.id === w) && window.TABLEFOLK_STATE.playerAvatar, who, { timeout: 120000 });
  await pg.bringToFront(); await pg.waitForTimeout(1500); await mirror(pg).catch(e => console.log('mirror:', e.message)); await pg.waitForTimeout(1500);
  await pg.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'start' && b.offsetParent)?.click());
  await pg.waitForTimeout(800);
  const info = await pg.evaluate(([w, pb]) => { const S = window.TABLEFOLK_STATE, g = S.characters.find(c => c.id === w); return { body: g.charModel, rigged: !!g.rigged, url: (FIGURES[g.charModel]?.url || '').slice(0, 90), clips: Object.keys(g.rigAnims || {}).filter(k => /^(Idle_A|Walking_A|Running_A|walk|idle)$/.test(k)), player: S.playerAvatar.avatarModel, playerRigged: !!S.playerAvatar.rigged, height: +(g.height || 0).toFixed(2) }; }, [who, playerBody]);
  return info;
};
let gp = await ctx.newPage();
await gp.goto(base + '/app/?art=1&t=' + Date.now() + '#s=' + await ev(async s => { const cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter(); w.write(new TextEncoder().encode(JSON.stringify(s))); w.close(); const u = new Uint8Array(await new Response(cs.readable).arrayBuffer()); let t = ''; for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }, world2));
let info = await game('world2', gp, 'grub');
ok('another world plays the library body', info.body === 'town_guard' && info.rigged && /characters\/made\/town_guard/.test(info.url), info);
await gp.evaluate(() => { const g = TABLEFOLK_STATE.characters.find(c => c.id === 'grub'); tablefolkSelectCharacter(g); });
await gp.waitForTimeout(1200); await gp.screenshot({ path: `${OUT}/12-other-world-game.png` });
await gp.close();

// ---- play: world 1 through the builder's Play button ----
await ev(w => window.tfBuilder.show({ scenario: w, model: 'test', ms: 0 }, { noScroll: true }), world1);
await page.waitForTimeout(800);
const linkLen = await ev(async () => { const cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter(); w.write(new TextEncoder().encode(JSON.stringify(tfBuilder.scenario))); w.close(); return Math.ceil((await new Response(cs.readable).arrayBuffer()).byteLength * 4 / 3); });
console.log('world 1 link would be', (linkLen / 1e6).toFixed(2), 'MB', linkLen > 1.9e6 ? '(handoff)' : '');
page.removeAllListeners('dialog'); page.on('dialog', d => d.dismiss().catch(() => {}));
const [play] = await Promise.all([ctx.waitForEvent('page', { timeout: 30000 }), page.click('[data-act="play"]')]);
console.log('game tab:', play.url().slice(0, 120));
info = await game('world1', play, 'pip');
ok('no welcome screen over a world opened from Play', await play.evaluate(() => { const w = document.getElementById('welcome'); return !w || w.hidden || getComputedStyle(w).display === 'none' || !w.offsetParent; }));
ok('the villager plays the imported body with its own clips', info.body === 'town_guard' && info.rigged && info.clips.includes('Walking_A'), info);
ok('the player plays the imported one-clip body', info.player === 'cesium_man' && info.playerRigged, info);
// walk: pip goes 3 squares; frames over time and the clip it plays
await play.evaluate(() => { const S = TABLEFOLK_STATE, g = S.characters.find(c => c.id === 'pip'); window.tablefolk?.setCameraView?.('overview'); tablefolkSelectCharacter(g); const cam = S.scene.activeCamera; if (cam?.setTarget) { cam.setTarget(new BABYLON.Vector3(g.root.position.x, 0.7, g.root.position.z)); if ('radius' in cam) cam.radius = 6; } });
await play.waitForTimeout(1500);
const start = await play.evaluate(() => { const g = TABLEFOLK_STATE.characters.find(c => c.id === 'pip'), p = g.root.position; for (const d of ['3,0', '0,3', '-3,0', '0,-3', '2,0', '0,2']) { const t = `${Math.round(p.x) + +d.split(',')[0]},${Math.round(p.z) + +d.split(',')[1]}`; tablefolkWalk(g, t); if (g.walkTarget || g.path?.length || g.turnMove || g.anim === 'walk') break; } return { x: +p.x.toFixed(2), z: +p.z.toFixed(2) }; });
const seen = [];
for (let i = 0; i < 30; i++) {
  await play.waitForTimeout(120);
  seen.push(await play.evaluate(() => { const g = TABLEFOLK_STATE.characters.find(c => c.id === 'pip'); return { x: +g.root.position.x.toFixed(2), z: +g.root.position.z.toFixed(2), anim: g.anim, clip: g.activeRigAnim?.name || g._lastRigAnimName || '', playing: !!g.activeRigAnim?.isPlaying }; }));
  if (i % 6 === 0) await play.screenshot({ path: `${OUT}/13-walk-${i / 6}.png` });
}
const moved = Math.max(...seen.map(p => Math.hypot(p.x - seen[0].x, p.z - seen[0].z)), Math.hypot(seen.at(-1).x - start.x, seen.at(-1).z - start.z));
ok('the villager walks on its own walk clip', moved > 0.5 && seen.some(s => /walk/i.test(s.clip)), { start, seen });
// the player avatar walks too
const pstart = await play.evaluate(() => { const g = TABLEFOLK_STATE.playerAvatar, p = g.logicalPos || g.root.position; tablefolkWalk(g, `${Math.round(p.x) + 2},${Math.round(p.z)}`); return { x: +p.x.toFixed(2), z: +p.z.toFixed(2) }; });
const pseen = [];
for (let i = 0; i < 6; i++) { await play.waitForTimeout(300); pseen.push(await play.evaluate(() => { const g = TABLEFOLK_STATE.playerAvatar; return { x: +g.root.position.x.toFixed(2), z: +g.root.position.z.toFixed(2), clip: g.activeRigAnim?.name || '' }; })); }
ok('the player (one-clip body) walks on its clip', pseen.some(s => s.clip), { pstart, pseen });
await play.evaluate(() => { tablefolkSelectCharacter(TABLEFOLK_STATE.playerAvatar); });
await play.waitForTimeout(600); await play.screenshot({ path: `${OUT}/14-player.png` });
// talk (an OpenRouter brain)
if (key) {
  const said = await play.evaluate(async () => {
    const g = TABLEFOLK_STATE.characters.find(c => c.id === 'pip'); let line = null; const lines = []; const f = e => { if ((e.detail?.agentId === 'pip' || e.detail?.agent?.id === 'pip') && !/^\(/.test(e.detail.text || '')) line = e.detail.text; };
    addEventListener('tablefolk-say', f); const t0 = performance.now();
    dispatchEvent(new CustomEvent('tablefolk-player-chat', { detail: { agentId: 'pip', text: 'Good day! Who are you, and what do you do here?' } }));
    for (let i = 0; i < 450 && !line; i++) { await new Promise(r => setTimeout(r, 100)); line ||= (g.lastSaid && g.lastSaidAt > t0 && !/^\(/.test(g.lastSaid) ? g.lastSaid : null); }
    removeEventListener('tablefolk-say', f); tablefolkSelectCharacter(g); return { line, ms: Math.round(performance.now() - t0), brain: window.tablefolkBrainInfo?.()?.key };
  });
  ok('the villager with the imported body talks', !!said.line, said);
  await play.waitForTimeout(800); await play.screenshot({ path: `${OUT}/15-talk.png` });
} else console.log('SKIP talk (no OPENROUTER_API_KEY)');
// reload the game tab: the world comes back (from its link or the saved journey)
await play.reload();
const again = await play.waitForFunction(() => (window.TABLEFOLK_STATE?.characters || []).find(c => c.id === 'pip')?.charModel, null, { timeout: 90000 }).then(h => h.jsonValue()).catch(e => 'not back: ' + e.message.split('\n')[0]);
ok('the game tab reloaded plays the same body', again === 'town_guard', again);
await play.waitForTimeout(2000); await play.screenshot({ path: `${OUT}/16-game-reloaded.png` });
console.log('page errors:', errs.length ? errs.slice(0, 8) : 'none');
console.log(`\n${results.filter(r => r.pass).length}/${results.length} passed`);
await play.close(); await page.close(); await b.close();
