// The 🎤 and the cog beside it, as a player uses them: the button is pressed and let go with the mouse while a
// recorded line plays into a made-up microphone, and the words must arrive as chat.
//   node speech-input-test.mjs [--base=http://localhost:8001] [--shot=<file.png>]
// Looks at: the browser's own recognition by default, with nothing fetched from TinyASR's makers; the cog; TinyASR
// when "a model on this computer" is ticked, also pressed before it is there; Bark offered and declined; unticked
// again; a browser without recognition; the names; the model's hosts out of reach.
// Downloads TinyASR (36 MB) into the test profile. Never accepts Bark's download. The test Chrome must be running.
import { chromium } from 'playwright-core';
import { readFileSync } from 'fs';
const arg = (k, d) => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const base = arg('base', 'http://localhost:8001'), ROOT = new URL('../../', import.meta.url).pathname;
const voice = JSON.parse(readFileSync(ROOT + 'assets/voices/voices.json', 'utf8'))[0], clip = readFileSync(`${ROOT}assets/voices/${voice.id}.mp3`).toString('base64');
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223)), ctx = b.contexts()[0], p = await ctx.newPage();
let bad = 0; const ok = (c, what, more = '') => { if (!c) bad++; console.log((c ? 'ok    ' : 'FAIL  ') + what + (more ? '  | ' + more : '')); };
const dialogs = []; p.on('dialog', d => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
p.on('pageerror', e => { bad++; console.log('  [pageerror]', e.message); });
const open = async ({ lang = 'en-US', speech = null, more = '' } = {}) => {
  await p.goto(base + '/app/style.css');
  await p.evaluate(s => { s ? localStorage.setItem('tablefolk.speech', s) : localStorage.removeItem('tablefolk.speech'); localStorage.removeItem('tablefolk.barkOk'); }, speech);
  await p.goto(`${base}/app/?art=1&testlang=${lang}${more}`);
  await p.waitForFunction(() => window.tablefolkSpeech?.engine, null, { timeout: 60000 });
  await p.evaluate(() => window.tablefolkLoading?.whenRevealed?.()); await p.waitForTimeout(600);
  await p.locator('.wl-x').click({ timeout: 6000 }).catch(() => {});   // the list of worlds, closed as a player does
};
await p.addInitScript(b64 => {
  const l = new URLSearchParams(location.search).get('testlang'); if (l) Object.defineProperty(navigator, 'language', { get: () => l });
  if (/nosr=1/.test(location.search)) { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; window.SpeechRecognition = window.webkitSpeechRecognition = undefined; }
  navigator.mediaDevices.getUserMedia = async () => {   // the "microphone": the recorded line, once
    const c = new AudioContext(); await c.resume(); const src = c.createBufferSource(), out = c.createMediaStreamDestination();
    src.buffer = await c.decodeAudioData(Uint8Array.from(atob(b64), x => x.charCodeAt(0)).buffer); src.connect(out); src.start(); window.__len = src.buffer.duration;
    return out.stream;
  };
  addEventListener('DOMContentLoaded', () => { window.__said = []; document.getElementById('chatSend')?.addEventListener('click', () => window.__said.push(document.getElementById('chatInput').value), true); });
}, clip);
const words = s => new Set(String(s).toLowerCase().replace(/[^a-z' ]+/g, ' ').split(/\s+/).filter(w => w.length > 3));
const like = t => { const r = [...words(voice.text)], h = words(t); return r.filter(w => h.has(w)).length / r.length; };
async function talk() {
  const n = await p.evaluate(() => window.__said.length), box = await p.locator('#micBtn').boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.down();
  await p.waitForFunction(() => document.getElementById('micBtn').dataset.state === 'rec', null, { timeout: 8000 }).catch(async e => {
    console.log('  not recording:', JSON.stringify(await p.evaluate(() => { const b = document.getElementById('micBtn'), r = b.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { box: [r.x, r.y, r.width, r.height], state: b.dataset.state, over: t?.id || t?.className, toast: document.querySelector('[class*=toast]')?.textContent?.slice(0, 200), focus: document.visibilityState }; }))); throw e; });
  await p.waitForTimeout(1000 * await p.evaluate(() => window.__len) + 300); await p.mouse.up(); const t0 = Date.now();
  await p.waitForFunction(n => window.__said.length > n, n, { timeout: 45000 });
  return { text: await p.evaluate(() => window.__said.at(-1)), s: ((Date.now() - t0) / 1000).toFixed(1) };
}
const engine = () => p.evaluate(() => tablefolkSpeech.engine);

const makers = []; ctx.on('request', r => { if (/dkaraush|TinyASR/.test(r.url())) makers.push(r.url()); });
const checked = () => p.evaluate(() => ({ local: micLocal.checked, model: document.querySelector('[name=micModel]:checked')?.value, now: document.querySelector('.mic-now').textContent }));

// 1. a first visit: the browser's own, nothing from TinyASR's makers
await open(); await p.evaluate(() => caches.delete('tablefolk-tinyasr-1')); await open(); await p.waitForTimeout(3000);
ok(/Chrome/.test(await engine()) && !makers.length, 'the default is the browser\'s own, nothing fetched for TinyASR', await engine());
await p.click('#micCog'); ok(!(await checked()).local, 'the cog opens its panel, "a model on this computer" not ticked', (await checked()).now);
if (arg('shot')) await p.screenshot({ path: arg('shot').replace('.png', '-off.png') });
// 2. ticked: TinyASR; slowed so that the press comes before the model
const slow = async r => { await new Promise(f => setTimeout(f, 12000)); await r.continue().catch(() => {}); };
await ctx.route(/TinyASR\/resolve/, slow);
await p.click('#micLocal'); await p.waitForFunction(() => tablefolkSpeech.engine === 'TinyASR', null, { timeout: 8000 }).catch(() => {});
const c = await checked(); ok(await engine() === 'TinyASR' && c.model === 'tiny' && c.local, 'ticked: TinyASR first', c.now);
if (arg('shot')) { await p.screenshot({ path: arg('shot') }); console.log('saved', arg('shot')); }
const early = await talk(); ok(like(early.text) > .7, 'pressed before the model was there: the words still arrive', `${early.s} s after letting go: ${early.text}`);
ok(await p.evaluate(() => micPanel.hidden), 'a click elsewhere closes the panel');
await ctx.unroute(/TinyASR\/resolve/, slow);
const next = await talk(); ok(like(next.text) > .7, 'the next one', `${next.s} s after letting go: ${next.text}`);
ok(!dialogs.length, 'nothing was asked', dialogs.join(' / '));
// 3. Bark: asks with its size, declined: TinyASR stays
await p.click('#micCog'); await p.click('[name=micModel][value=bark]'); for (let i = 0; i < 40 && !dialogs.length; i++) await p.waitForTimeout(200);
await p.waitForTimeout(1500); const d = await checked();
ok(/GB download.*Bark/s.test(dialogs[0] || '') && await engine() === 'TinyASR' && d.model === 'tiny', 'Bark asks first; declined, TinyASR stays', `${(dialogs[0] || '').slice(0, 80)} -> ${await engine()}`);
// 4. unticked
await p.click('#micLocal'); await p.waitForFunction(() => /Chrome/.test(tablefolkSpeech.engine), null, { timeout: 8000 }).catch(() => {});
ok(/Chrome/.test(await engine()), 'unticked: the browser\'s own again', await engine());
// 5. a browser without recognition: the press opens the panel and says why; nothing is fetched by itself
makers.length = 0; await open({ more: '&nosr=1' }); const box = await p.locator('#micBtn').boundingBox();
await p.mouse.move(box.x + 10, box.y + 10); await p.mouse.down(); await p.waitForTimeout(3500); await p.mouse.up();
ok(await p.evaluate(() => window.micPanel && !micPanel.hidden && /no speech recognition/.test(micPanel.textContent)) && !makers.length, 'no recognition in the browser: the 🎤 opens the panel', await engine());
// 6. languages, and the names of a real world
await open({ lang: 'sw-KE', speech: 'tiny' }); await p.click('#micCog'); await p.waitForTimeout(500);
ok(/hears English \(it does not know Swahili/.test(await p.evaluate(() => micPanel.textContent)), 'a language without a pack: the panel says it hears English');
const packs = await p.evaluate(async () => { const { tinyLanguage: t } = await import('/libs/hear/tiny-langs.js'); return ['en-GB', 'de', 'zh-TW', 'zh-CN', 'nb-NO', 'pt-BR', 'zh-HK', 'fil'].map(l => l + ':' + (t(l) ? t(l).code + '@' + t(l).pack : '-')).join(' '); });
ok(packs === 'en-GB:en@en-ru-uk de:de@fr-de zh-TW:zh-Hant@zh zh-CN:zh-Hans@zh nb-NO:no-Bokmål@nl-sv-no-da-is-af pt-BR:pt@en-es-it-pt zh-HK:yue@yue fil:-', 'packs by language', packs);
await open({ speech: 'tiny', more: '&scenario=/scenarios/goblin-bakery.json' }); await p.waitForFunction(() => tablefolkSpeech.names(), null, { timeout: 15000 }).catch(() => {});
const names = await p.evaluate(() => tablefolkSpeech.names()); ok(/grub/i.test(names), 'the names it is told, in a world', names);
// 7. out of reach
await p.evaluate(() => caches.delete('tablefolk-tinyasr-1'));
await ctx.route(/TinyASR\/resolve|dkaraush/, r => r.abort()); await open({ speech: 'tiny' });
await p.waitForFunction(() => /Chrome/.test(tablefolkSpeech.engine), null, { timeout: 30000 }).catch(() => {});
ok(/Chrome/.test(await engine()), 'its hosts out of reach: the browser\'s own', await engine());
await ctx.unrouteAll(); await p.close(); await b.close();
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
