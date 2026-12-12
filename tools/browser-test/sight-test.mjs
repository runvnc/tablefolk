// Sight for brains that take images, no language model (app/sight.js,
// app/model-sight.js, worldgen-agent.js view_map):
//   the game   map() is registered; mapPicture draws a labelled map from above
//              and puts the camera back; pictures queue and go on the next turn
//   detection  model names; the player's override (localStorage tablefolk_sight)
//   builder    the agent loop with a scripted backend that "sees": view_map is
//              offered, its picture follows the step's tool results as a user
//              message, only the newest picture stays; a text-only backend gets
//              no view_map
//
//   bun server/server.js 8000                       (or BASE=http://localhost:8001)
//   HEADLESS=1 ./launch-chrome.sh "http://localhost:8000/app/?art=1"
//   node sight-test.mjs                             ok/FAIL lines; exits 1 on a failure
//   OUT=dir node sight-test.mjs                     also saves the pictures there
import { chromium } from 'playwright-core';
import fs from 'fs';

const BASE = process.env.BASE || 'http://localhost:8000';
let fails = 0;
const ok = (c, what, extra = '') => { console.log((c ? 'ok   ' : 'FAIL ') + what + (extra ? '  ' + extra : '')); if (!c) fails++; };
const save = (name, url) => { if (process.env.OUT && url) fs.writeFileSync(process.env.OUT + '/' + name, Buffer.from(url.split(',')[1], 'base64')); };

const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const ctx = b.contexts()[0];
const page = await ctx.newPage();
try {
  // ---- the game ----
  await page.goto(`${BASE}/app/?art=1&scenario=/scenarios/hearthvale.json&t=${Date.now()}`);
  // ready, and still ready a few seconds later (the page may go round once more as it starts)
  for (let i = 0; i < 4; i++) {
    await page.waitForFunction(() => window.TABLEFOLK_SCENE_READY && window.tablefolkSight && window.tablefolk?.getAgents?.().length, null, { timeout: 60000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 3000));
    if (await page.evaluate(() => !!(window.TABLEFOLK_SCENE_READY && window.tablefolk?.getAgents?.().length)).catch(() => false)) break;
  }
  const g1 = await page.evaluate(async () => {
    const W = window.tablefolk, g = W.getAgents().find(a => a.id === 'brann'), cam = window.tablefolk.state.scene.activeCamera;
    const before = [cam.alpha, cam.beta, cam.radius, cam.mode, cam.target.x, cam.target.z].map(v => +(+v).toFixed(4)).join();
    const t0 = performance.now(), pic = await tablefolkSight.mapPicture(g), ms = performance.now() - t0;
    const after = [cam.alpha, cam.beta, cam.radius, cam.mode, cam.target.x, cam.target.z].map(v => +(+v).toFixed(4)).join();
    const im = new Image(); im.src = pic.url; await im.decode();
    // the queue: two pictures wait, go on the last message, and are gone after
    tablefolkSight.queue(g, { url: 'data:image/jpeg;base64,AAAA', note: 'first' });
    tablefolkSight.queue(g, { url: pic.url, note: 'second' });
    const waiting = tablefolkSight.pending(g).length;
    const msgs = tablefolkSight.attach(g, [{ role: 'system', content: 's' }, { role: 'user', content: 'what now?' }]);
    const last = msgs.at(-1).content;
    return { url: pic.url, w: im.width, h: im.height, legend: pic.legend, at: pic.at, ms: Math.round(ms), same: before === after, before, after,
      registered: !!tablefolkSkills.packageCommands.map, offered: tablefolkSkills.mayUse(g, 'map'), waiting, left: tablefolkSight.pending(g).length,
      parts: Array.isArray(last) ? last.map(p => p.type) : typeof last, firstText: Array.isArray(last) ? last[0].text : '' };
  });
  save('map-brann.jpg', g1.url);
  ok(g1.w === 640 && g1.h === 640, 'mapPicture: a 640x640 picture', `${g1.w}x${g1.h}, ${g1.ms} ms`);
  ok(g1.legend.some(l => /^anvil at \(-?\d+,-?\d+\)$/.test(l)) && g1.legend.some(l => /^smithy \(a place\)/.test(l)), 'mapPicture: things and places in its legend', g1.legend.slice(0, 4).join('; '));
  ok(g1.same, 'mapPicture: the camera is put back', g1.same ? '' : g1.before + ' -> ' + g1.after);
  ok(g1.registered && !g1.offered, 'map(): registered, not offered to a brain that cannot see');
  ok(g1.waiting === 2 && g1.left === 0, 'queue: two pictures wait, none after attach');
  ok(JSON.stringify(g1.parts) === JSON.stringify(['text', 'text', 'image_url', 'text', 'image_url']) && g1.firstText === 'what now?', 'attach: the pictures follow the turn\'s words', JSON.stringify(g1.parts));
  // a map at night or in a dungeon still comes back (a second character elsewhere)
  const g2 = await page.evaluate(async () => { const g = window.tablefolk.getAgents()[0]; const p = await tablefolkSight.mapPicture(g, { radius: 5, size: 400 }); return { ok: !!p?.url, at: p?.at, n: p?.legend.length, url: p?.url }; });
  save('map-small.jpg', g2.url);
  ok(g2.ok, 'mapPicture: radius 5, 400 px', `at ${g2.at}, ${g2.n} labels`);

  // ---- detection ----
  const d = await page.evaluate(async () => {
    const m = await import('/app/model-sight.js');
    const names = { 'google/gemma-4-26b-a4b-it': true, 'qwen/qwen3-vl-8b-instruct': true, 'openai/gpt-5-mini': true, 'gemma-4-E2B-it-web': false, 'deepseek/deepseek-chat': false, 'some-local-model': null };
    const wrong = Object.entries(names).filter(([n, v]) => m.nameSees(n) !== v).map(([n]) => n);
    localStorage.setItem('tablefolk_sight', 'on'); const on = await m.modelSees({ baseURL: 'http://127.0.0.1:9/v1', model: 'x' });
    localStorage.setItem('tablefolk_sight', 'off'); const off = await m.modelSees({ baseURL: 'http://127.0.0.1:9/v1', model: 'google/gemma-4-26b-a4b-it' });
    localStorage.removeItem('tablefolk_sight');
    return { wrong, on: on.sees, off: off.sees };
  });
  ok(!d.wrong.length, 'nameSees: model names', d.wrong.join(', '));
  ok(d.on === true && d.off === false, 'modelSees: the player\'s override wins');

  // ---- the builder's agent: view_map ----
  await page.goto(`${BASE}/builder?t=${Date.now()}`);
  await page.waitForFunction(() => window.tfWorldAgent && window.tfMapEditor, null, { timeout: 30000 });
  const run = async (sees) => page.evaluate(async (sees) => {
    localStorage.setItem('tablefolk_sight', sees ? 'on' : 'off');
    const A = window.tfWorldAgent; A.reset();
    const seen = { tools: [], pictureAfterTools: false, pictures: 0, viewResult: null };
    let n = 0;
    const call = (name, args) => ({ text: '', calls: [{ id: 'c' + (++n), name, args, rawArgs: JSON.stringify(args) }], usage: {} });
    const script = [
      () => call('set_map', { method: 'generate', kind: 'village', buildings: 4, seed: 7 }),
      () => call('view_map', {}),
      () => call('view_map', {}),
      () => call('finish', { summary: 'A small village.' }),
    ];
    const backend = { name: 'scripted', kind: 'openai', context: 200000, cfg: { baseURL: 'http://127.0.0.1:9/v1', model: 'scripted' },
      async step(messages, tools) {
        seen.tools = tools.map(t => (t.function || t).name);
        const i = messages.map(m => m.role).lastIndexOf('user');
        const last = messages[i];
        if (Array.isArray(last?.content) && last.content.some(p => p.type === 'image_url')) seen.pictureAfterTools = messages[i - 1]?.role === 'tool';
        seen.pictures = messages.filter(m => Array.isArray(m.content) && m.content.some(p => p.type === 'image_url')).length;
        const vr = messages.filter(m => m.role === 'tool').map(m => JSON.parse(m.content)).find(r => r.map);
        if (vr) seen.viewResult = { note: vr.note, grid: /Map \(# wall/.test(vr.map) };
        return (script.shift() || (() => call('finish', { summary: 'done' })))();
      } };
    const result = await new Promise(res => A.build('a small village', backend, (ev, data) => { if (ev === 'done' || ev === 'failed') res({ ev, error: data?.error }); }));
    localStorage.removeItem('tablefolk_sight');
    const pic = A.session?.messages.find(m => Array.isArray(m.content))?.content.find(p => p.type === 'image_url')?.image_url.url || null;
    return { ...result, ...seen, offered: seen.tools.includes('view_map'), pic };
  }, sees);
  const s1 = await run(true);
  save('builder-view.jpg', s1.pic);
  ok(s1.ev === 'done', 'agent (sees): the run finishes', s1.error || '');
  ok(s1.offered, 'agent (sees): view_map is offered');
  ok(s1.pictureAfterTools && s1.pictures === 1, 'agent (sees): the picture follows the tool results; only the newest kept', `pictures in history: ${s1.pictures}`);
  ok(s1.viewResult?.grid && /picture follows/.test(s1.viewResult.note), 'agent (sees): view_map\'s result has the text grid too');
  const s2 = await run(false);
  ok(s2.ev === 'done' && !s2.offered, 'agent (text only): no view_map', s2.error || '');
} catch (e) { ok(false, 'the test ran', e.message); }
await page.close().catch(() => {});
await b.close().catch(() => {});
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
