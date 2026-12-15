// Ming as the game's voice engine (ming-web): the Keeper's Headmaster and a kobold speak, timed, recorded
//   CDP_PORT=9231 node tools/browser-test/ming-engine-test.mjs [--model=/tools/browser-test/ming-model/]
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'fs';
const arg = (k, d) => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const page = b.contexts()[0].pages()[0];
page.on('console', m => { if (/ming|\[tts\]|voice/i.test(m.text()) && !/Downloading|Loading Ming/.test(m.text())) console.log('  console:', m.text().slice(0, 220)); });
const errors = []; page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
await page.addInitScript(m => { try { localStorage.setItem('tablefolkTtsEnabled', '1'); if (m) localStorage.setItem('tablefolkMingModel', m); else localStorage.removeItem('tablefolkMingModel'); localStorage.setItem('tablefolkMingReady2', '1'); } catch {} }, arg('model', ''));
await page.goto(`http://localhost:8000/app/?t=${Date.now()}&intro=0&model=none&scenario=/scenarios/keeper-lair.json`);
await page.waitForFunction(() => window.tablefolkScenario?.active && window.tablefolkTTS && state.characters?.length >= 3, null, { timeout: 90000 });
await page.mouse.click(5, 450); await page.waitForTimeout(1500);
const t0 = Date.now();
await page.evaluate(() => tablefolkTTS.setEngine('ming-web'));
await page.waitForFunction(() => tablefolkTTS.ready && tablefolkTTS.engine === 'ming-web', null, { timeout: 600000, polling: 2000 });
console.log('Ming ready in', ((Date.now() - t0) / 1000).toFixed(0), 's', JSON.stringify(await page.evaluate(() => ({ backend: tablefolkTTS.telemetry.backend }))));
mkdirSync('tools/browser-test/results/ming-engine', { recursive: true });
let fails = 0;
for (const [who, voice, text] of [[ 'kobold2', 'pack:headmaster', arg('hm', 'Another apprentice. How delightful. Now dig, before I lose my patience.') ], [ 'kobold1', 'pack:kobold', arg('kb', 'Yes keeper! Digging right here, keeper, picks out!') ]]) {
  const r = await page.evaluate(async ([who, voice, text]) => {
    const T = tablefolkTTS, dest = T.audioCtx.createMediaStreamDestination(); T.gain.connect(dest);
    const rec = new MediaRecorder(dest.stream, { mimeType: 'audio/webm;codecs=opus' }), parts = []; rec.ondataavailable = e => parts.push(e.data); rec.start();
    const ag = state.characters.find(c => c.id === who); let en = null, sent = null; const z = e => { if (e.detail?.agent === ag) en = e.detail; }; T.addEventListener('speechend', z);
    const wp = T.worker.postMessage.bind(T.worker); T.worker.postMessage = (m, x) => { if (m?.type === 'generate') sent = (m.data.clone ? '[cloned, ' + m.data.clone.frames + ' frames] ' : '[described] ') + m.data.instruction; return wp(m, x); };
    const t = performance.now(); T.speak(ag, text, voice);
    for (let i = 0; i < 900 && !en; i++) await new Promise(r => setTimeout(r, 100));
    await new Promise(r => setTimeout(r, 300)); rec.stop(); await new Promise(r => rec.onstop = r); T.gain.disconnect(dest); T.removeEventListener('speechend', z); T.worker.postMessage = wp;
    const u = new Uint8Array(await new Blob(parts).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return { ok: en?.ok, ms: Math.round(performance.now() - t), first: Math.round(T.telemetry.firstAudioMs || 0), rtfx: T.telemetry.rtfx, underruns: T.telemetry.underruns, instruction: sent, b64: btoa(s) };
  }, [who, voice, text]);
  writeFileSync(`tools/browser-test/results/ming-engine/${voice.slice(5)}.webm`, Buffer.from(r.b64, 'base64'));
  const ok = !!r.ok && r.first > 0; if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${voice}: ${JSON.stringify({ ok: r.ok, ms: r.ms, firstAudioMs: r.first, rtfx: r.rtfx?.toFixed?.(2), underruns: r.underruns, instruction: r.instruction })}`);
}
console.log(errors.length ? 'page errors ' + JSON.stringify(errors) : 'no page errors');
process.exit(fails || errors.length ? 1 : 0);
