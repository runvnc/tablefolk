// Ming-3.0-tts-0.5B in the browser (ming-wasm on the CPU): speak lines, time them, save WAVs
//   CDP_PORT=9231 node tools/browser-test/ming-web-test.mjs [--lines=file.json] [--voice='{"freeform":"..."}'] [--preset=quality|balanced|fast] [--out=dir]
import { chromium } from 'playwright-core';
import { writeFileSync, readFileSync, mkdirSync } from 'fs';
const arg = (k, d) => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const port = process.env.PORT || 8000, out = arg('out', 'tools/browser-test/results/ming'); mkdirSync(out, { recursive: true });
const lines = arg('lines') ? JSON.parse(readFileSync(arg('lines'))).lines : { hello: 'Another apprentice. How delightful.' };
const voices = arg('voice') ? { v: JSON.parse(arg('voice')) } : {
  villain: { freeform: 'A deep, cold, cultured British male villain: sneering, contemptuous and menacing, speaking slowly, savouring every cruel word.' },
};
const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.CDP_PORT || 9223));
const page = b.contexts()[0].pages()[0] || await b.contexts()[0].newPage();
page.on('console', m => { if (/ming|error/i.test(m.text())) console.log('  console:', m.text().slice(0, 200)); });
await page.goto(`http://localhost:${port}/tools/browser-test/ming-web-test.html?t=${Date.now()}${arg('model') ? '&model=' + encodeURIComponent(arg('model')) : ''}`);
await page.waitForFunction(() => window.mingReady, null, { timeout: 30000 });
console.log('isolated', await page.evaluate(() => crossOriginIsolated), 'cores', await page.evaluate(() => navigator.hardwareConcurrency));
const timer = setInterval(async () => { const p = await page.evaluate(() => window.mingProgress).catch(() => null); if (p) console.log(`  loading ${Math.round(p.done / 1e6)} / ${Math.round(p.total / 1e6)} MB`); }, 15000);
const info = await page.evaluate(t => window.ming.load(t), +arg('threads', 0) || undefined);
clearInterval(timer);
console.log('loaded', JSON.stringify({ build: info.build, threads: info.threads, ms: info.ms, voices: info.voices?.length }));
const wav = (pcm, rate) => { const b = Buffer.alloc(44 + pcm.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length * 2, 40); for (let i = 0; i < pcm.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), 44 + i * 2); return b; };
for (const [vn, voice] of Object.entries(voices)) for (const [k, text] of Object.entries(lines)) {
  const r = await page.evaluate(async ([text, voice, preset]) => { const r = await window.ming.say({ text, voice, language: 'English', preset }); return { ...r, pcm: Array.from(r.pcm) }; }, [text, voice, arg('preset', 'quality')]);
  writeFileSync(`${out}/ming_${vn}_${k}.wav`, wav(r.pcm, 44100));
  console.log(`${vn} ${k}: ${r.seconds.toFixed(1)} s of audio in ${(r.ms / 1000).toFixed(1)} s (RTF ${(r.ms / 1000 / r.seconds).toFixed(2)}), first audio ${Math.round(r.first)} ms`);
}
process.exit(0);
