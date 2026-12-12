// Bonsai with sight (libs/brain/engines/bonsai2.js, its Qwen projector) reads a real map() picture:
// Thornfield in art mode, Wren's map, then three questions straight to the engine (labels, the
// spring's direction, a coordinate) beside what is true. Downloads the model and projector the
// first time (9B: 2.9 GB; 27B: 6.6 GB and a 16 GB card). Prints the answers; judge them by eye.
//
//   bun server/server.js 8000; HEADLESS=1 ./launch-chrome.sh "${process.env.BASE || 'http://localhost:8000'}/app/?art=1"
//   node bonsai-sight-test.mjs [9B|27B]      the picture is saved as $OUT/bonsaimap.jpg when OUT is set
import { chromium } from 'playwright-core';
import fs from 'fs';
const size = process.argv[2] || '9B';
const b = await chromium.connectOverCDP('http://127.0.0.1:9223');
const page = b.contexts()[0].pages().find(p => /localhost/.test(p.url())) || b.contexts()[0].pages()[0];
page.on('console', m => { const t = m.text(); if (/\[bonsai2\]|sight/i.test(t)) console.log('[console]', t.slice(0, 200)); });
await page.goto(`${process.env.BASE || 'http://localhost:8000'}/app/?art=1&gfx=light&scenario=/scenarios/thornfield.json&t=${Date.now()}`);
for (let i = 0; i < 4; i++) {
  await page.waitForFunction(() => (window.TABLEFOLK_SCENE_READY && window.tablefolkSight && window.tablefolk?.getAgents?.().length), null, { timeout: 60000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 3000));
  if (await page.evaluate(() => !!window.TABLEFOLK_SCENE_READY).catch(() => false)) break;
}
const r = await page.evaluate(async (size) => {
  const W = window.tablefolk, g = W.getAgents().find(a => a.id === 'wren');
  const pic = await tablefolkSight.mapPicture(g);
  const B = await import('/libs/brain/engines/bonsai2.js');
  const eng = await B.loadBonsai2(() => {}, { size, sight: true, context: 8192 });
  const ask = async q => { const t = performance.now(); const a = await B.generateBonsai2(eng, '', { messages: [{ role: 'user', content: [{ type: 'text', text: tablefolkSight.MAP_NOTE + '\n\n' + q }, { type: 'image_url', image_url: { url: pic.url } }] }], maxTokens: 400, temperature: 0 }); return a + '  [' + ((performance.now() - t) / 1000).toFixed(1) + ' s]'; };
  const truth = { at: [Math.round(g.root.position.x), Math.round(g.root.position.z)], legend: pic.legend?.slice(0, 14) };
  const out = { sees: eng.sees, truth };
  out.labels = await ask('List every label written on this map, exactly as written.');
  out.spring = await ask('You are the ring marked YOU. Which compass direction is the spring from you, and about how many squares away? Answer in one sentence.');
  out.house = await ask('What are the coordinates (x, z) of the stone house? Read them from the grid numbers on the edges.');
  return { ...out, url: pic.url };
}, size);
if (process.env.OUT) fs.writeFileSync(process.env.OUT + '/bonsaimap.jpg', Buffer.from(r.url.split(',')[1], 'base64'));
delete r.url;
console.log(JSON.stringify(r, null, 1));
await b.close();
