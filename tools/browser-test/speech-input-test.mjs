// The 🎤 with TinyASR, the default speech input, as a player uses it: the button is pressed and let go with the
// mouse while a recorded line plays into a made-up microphone, and the words must arrive as chat.
//   node speech-input-test.mjs [--base=http://localhost:8001] [--shot=<file.png>]
// Looks at: no question before the download; the name on the button; a press before the model is there; a second
// press; Bark offered and declined; a language without a pack; the model's hosts out of reach.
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
const open = async ({ lang = 'en-US', speech = null } = {}) => {
  await p.goto(base + '/app/style.css');
  await p.evaluate(s => { s ? localStorage.setItem('tablefolk.speech', s) : localStorage.removeItem('tablefolk.speech'); localStorage.removeItem('tablefolk.barkOk'); }, speech);
  await p.goto(`${base}/app/?art=1&testlang=${lang}`);
  await p.waitForFunction(() => window.tablefolkSpeech?.engine, null, { timeout: 60000 });
  await p.evaluate(() => window.tablefolkLoading?.whenRevealed?.()); await p.waitForTimeout(600);
  await p.locator('.wl-x').click({ timeout: 6000 }).catch(() => {});   // the list of worlds, closed as a player does
};
await p.addInitScript(b64 => {
  const l = new URLSearchParams(location.search).get('testlang'); if (l) Object.defineProperty(navigator, 'language', { get: () => l });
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

// 1. the first visit, slowed so that the press comes before the model
const slow = async r => { await new Promise(f => setTimeout(f, 12000)); await r.continue().catch(() => {}); };
await open(); await p.evaluate(() => caches.delete('tablefolk-tinyasr-1'));
await ctx.route(/TinyASR\/resolve/, slow);
await open(); ok(await engine() === 'TinyASR', 'the default is TinyASR', await engine());
const early = await talk(); ok(like(early.text) > .7, 'pressed before the model was there: the words still arrive', `${early.s} s after letting go: ${early.text}`);
await ctx.unroute(/TinyASR\/resolve/, slow);
const next = await talk(); ok(like(next.text) > .7, 'the next one', `${next.s} s after letting go: ${next.text}`);
ok(!dialogs.length, 'nothing was asked', dialogs.join(' / '));
if (arg('shot')) { await p.screenshot({ path: arg('shot') }); console.log('saved', arg('shot')); }
// 2. Bark: offered with its size, declined: back to TinyASR
await p.click('#micModelBtn'); for (let i = 0; i < 40 && !dialogs.length; i++) await p.waitForTimeout(200);
await p.waitForFunction(() => tablefolkSpeech.engine === 'TinyASR', null, { timeout: 8000 }).catch(() => {});
ok(/GB download.*Bark/s.test(dialogs[0] || '') && await engine() === 'TinyASR', 'Bark asks first; declined, TinyASR stays', `${(dialogs[0] || '').slice(0, 90)} -> ${await engine()}`);
// 3. languages
await open({ lang: 'sw-KE' }); const sw = await engine(); ok(/Chrome/.test(sw), 'a language TinyASR has no pack for: the browser\'s own', sw);
const packs = await p.evaluate(async () => { const { tinyLanguage: t } = await import('/libs/hear/tiny-langs.js'); return ['en-GB', 'de', 'zh-TW', 'zh-CN', 'nb-NO', 'pt-BR', 'zh-HK', 'fil'].map(l => l + ':' + (t(l) ? t(l).code + '@' + t(l).pack : '-')).join(' '); });
ok(packs === 'en-GB:en@en-ru-uk de:de@fr-de zh-TW:zh-Hant@zh zh-CN:zh-Hans@zh nb-NO:no-Bokmål@nl-sv-no-da-is-af pt-BR:pt@en-es-it-pt zh-HK:yue@yue fil:-', 'packs by language', packs);
// 4. out of reach
await p.evaluate(() => caches.delete('tablefolk-tinyasr-1'));
await ctx.route(/TinyASR\/resolve|dkaraush/, r => r.abort()); await open();
await p.waitForFunction(() => /Chrome/.test(tablefolkSpeech.engine), null, { timeout: 45000 }).catch(() => {});
ok(/Chrome/.test(await engine()), 'its hosts out of reach: the browser\'s own', await engine());
await ctx.unrouteAll(); await p.close(); await b.close();
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
