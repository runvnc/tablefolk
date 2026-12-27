/* tiny-worker.js -- speech to text in the browser: TinyASR (Telegram; dkaraush/tinyasr),
 * a small INT4 Zapformer in WebAssembly on the processor (up to 4 threads where the page is
 * cross-origin isolated, tiny-thread.js; else one): no graphics memory,
 * a download of about 36 MB once, ~50 MB of memory. 75 languages in packs (tiny-langs.js).
 *
 * TinyASR, its .wasm and its models are GPL-3.0-or-later (Silero VAD: MIT). They are NOT part of
 * this repository or package: this file (MIT) fetches them from their makers at the pinned
 * versions below and talks to them through the C interface they export (include/tinyasr.h).
 * Source: https://github.com/dkaraush/tinyasr at the same commit.
 *
 * Messages in:  { type: 'load', lang: 'en', pack: 'en-ru-uk' }
 *               { type: 'transcribe', id, audio: Float32Array (mono, 16 kHz), names: 'Grub, Old Marta' }
 *               names: words it should expect (optional)
 * Messages out: as bark-worker.js: { type: 'progress', note, fraction, text }, { type: 'note', text },
 *               { type: 'ready' }, { type: 'text', id, text, ms }, { type: 'error', id?, message }
 * Files are kept in the Cache API (tablefolk-tinyasr-1), so a download happens once.
 */
import { downloadTracker, downloadText, readBody } from '../models/index.js';

const GIT = 'https://raw.githubusercontent.com/dkaraush/tinyasr/39021c5372df3d311c9968583c60331e03ab097b/';
const HF = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/7a22af6ecb5b28aab96afb92be6b528b079a4d7d/';
// the code is checked against these before it runs; the library checks the model files itself
const WASM = {   // relaxed SIMD first: faster, the same results
  'tinyasr-relaxed.wasm': '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d',
  'tinyasr.wasm': 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7',
}, WASM_THREADS = {
  'tinyasr-mt-relaxed.wasm': 'a129bb4e1eb5beabd3bdf544fc0491c7d3231d2f01aad5d1273eeb960dc4923f',
  'tinyasr-mt.wasm': '80207fee72bef4b7302531f47707c33529e33c2d49f2e6cb9b9f227e8c91676e',
};
const CACHE = 'tablefolk-tinyasr-1', BEAM = 0;   // 0: the library's own choice (4)
const NAMES = 3;   // how much it leans to the names (the library's own: 1.3); measured in vision-speech.md
const say = m => postMessage(m);
let x = null, memory = null, helpers = [], models = 0, lang = 'en', loading = null;

async function get(urls, onBytes = () => {}) {
  const cache = await caches.open(CACHE).catch(() => null);
  let err;
  for (const u of urls) {
    const hit = await cache?.match(u); if (hit) return new Uint8Array(await hit.arrayBuffer());
  }
  for (const u of urls) {
    try {
      const r = await fetch(u); if (!r.ok) throw new Error(`${u.split('/').pop()}: HTTP ${r.status}`);
      const buf = await readBody(r, onBytes);
      await cache?.put(u, new Response(buf)).catch(() => {});   // no room in the browser's storage: it still works
      return buf;
    } catch (e) { err = e; }
  }
  throw err;
}
const gunzip = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(v => v.toString(16).padStart(2, '0')).join('');

async function code(files, onBytes = () => {}) {
  for (const [name, sum] of Object.entries(files)) {
    const b = await get([GIT + 'web/' + name], onBytes);
    if (await hex(b) !== sum) { (await caches.open(CACHE)).delete(GIT + 'web/' + name); throw new Error('the speech engine\'s file is not the expected one'); }
    if (WebAssembly.validate(b)) return b;
  }
  throw new Error('this browser cannot run the speech engine (WebAssembly SIMD)');
}

const mem = () => new Uint8Array(memory.buffer);   // looked up each time: the memory grows
function str(p) { if (!p) return ''; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); }
function withBytes(b, f) { const p = x.tinyasr_alloc(b.length); mem().set(b, p); try { return f(p, b.length); } finally { x.tinyasr_dealloc(p, b.length); } }
// a call that returns 0 and leaves its reason in a buffer
function orThrow(call) { return withBytes(new Uint8Array(512), (err, n) => { const p = call(err, n); if (!p) throw new Error(str(err) || 'speech engine failed'); return p; }); }

// ---- threads: the library hands out a step as task(ctx, i) for i in 0..n; this thread and the
// helpers take the next i until none is left. ctl (Int32, shared): 0 step number, 1 n, 2 next i,
// 3 helpers done, 4 task, 5 ctx.
const now = () => performance.now() / 1000, SPIN = 2000;
async function startThreads(wasm, threads) {
  memory = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true });   // the limits it was built with
  const ctl = new Int32Array(new SharedArrayBuffer(64)), mod = await WebAssembly.compile(wasm);
  const parallel_for = (n, task, ctx) => {
    ctl[1] = n; ctl[4] = task; ctl[5] = ctx; Atomics.store(ctl, 2, 0); Atomics.store(ctl, 3, 0);
    Atomics.add(ctl, 0, 1); Atomics.notify(ctl, 0);
    for (let i; (i = Atomics.add(ctl, 2, 1)) < n;) x.tinyasr_web_task(task, ctx, i);
    for (let k = 0, done; (done = Atomics.load(ctl, 3)) < helpers.length; k++) if (k > SPIN) Atomics.wait(ctl, 3, done, 1);   // ctx dies when this returns
  };
  x = (await WebAssembly.instantiate(mod, { env: { memory, now, parallel_for } })).exports;
  const STACK = 1 << 20;
  await new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('threads did not start')), 10000); let up = 0;
    for (let k = 1; k < threads; k++) {
      const w = new Worker(new URL('./tiny-thread.js', import.meta.url), { type: 'module' }); helpers.push(w);
      w.onerror = e => { e.preventDefault(); clearTimeout(timer); rej(new Error(e.message || 'a thread failed')); };
      w.onmessage = () => { if (++up === threads - 1) { clearTimeout(timer); res(); } };
      w.postMessage({ mod, memory, ctl, spin: SPIN, stack: x.tinyasr_alloc(STACK) + STACK, tls: x.tinyasr_alloc(x.__tls_size.value) });
    }
  });
}
async function engine(tick) {
  // half the logical cores at most, and never more than 4: the picture and the voice want theirs
  const threads = Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2));
  if (self.crossOriginIsolated && threads > 1) {
    const wasm = await code(WASM_THREADS, tick).catch(() => null);
    if (wasm) return async () => {
      try { await startThreads(wasm, threads); }
      catch (e) { for (const w of helpers) w.terminate(); helpers = []; say({ type: 'note', text: 'TinyASR on one thread: ' + (e?.message || e) }); await single(await code(WASM)); }
    };
  }
  const wasm = await code(WASM, tick);
  return () => single(wasm);
}
async function single(wasm) { x = (await WebAssembly.instantiate(wasm, { env: { now } })).instance.exports; memory = x.memory; }

async function load(m) {
  const pack = `models/${m.pack}.tzf.gz`, total = ((m.mb || 33) + 3) * 1e6;
  const dl = downloadTracker('TinyASR', HF, { total, onNote: text => say({ type: 'note', text }) });
  let got = 0, last = 0;
  const tick = n => {
    got += n; dl.add(n);
    const t = performance.now(); if (t - last < 200) return; last = t;
    const fraction = Math.min(.99, got / total);
    say({ type: 'progress', note: 'downloading the speech model', fraction, text: downloadText('TinyASR', HF, { loaded: got, total, rate: dl.meter.rate }) });
  };
  const [start, asr, vad] = await Promise.all([engine(tick), get([HF + pack, GIT + pack], tick).then(gunzip),
    get([HF + 'models/silero_vad.onnx.gz', GIT + 'models/silero_vad.onnx.gz'], tick).then(gunzip)]);
  dl.done();
  await start();
  models = withBytes(asr, (a, an) => withBytes(vad, (v, vn) => orThrow((err, n) => x.tinyasr_load(a, an, v, vn, err, n))));
  if (helpers.length) x.tinyasr_set_parallel_for(models, x.tinyasr_web_parallel_for(), 0, helpers.length + 1);
  lang = m.lang || 'en';
}

// one recording: the full-context pass, piece by piece
function transcribe(audio, names) {
  const f = withBytes(new TextEncoder().encode(lang + '\0'), l => orThrow((err, n) => x.tinyasr_file_new(models, l, BEAM, err, n)));
  if (names) withBytes(new TextEncoder().encode(names + '\0'), p => x.tinyasr_file_set_context(f, p, 0, 0, NAMES));
  let text = '';
  const drain = () => { for (let r; (r = x.tinyasr_file_next(f));) for (const w of JSON.parse(str(r))) text += (text && !w.join ? ' ' : '') + w.text; };
  try {
    for (let i = 0; i < audio.length; i += 80000) {
      const c = audio.subarray(i, i + 80000);
      withBytes(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), p => x.tinyasr_file_push(f, p, c.length));
      drain();
    }
    x.tinyasr_file_finish(f); drain();
  } finally { x.tinyasr_file_free(f); }
  return text.trim().replace(/\s*(\.\.\.|…)$/, '.');   // "...": it expected more; a recording that was let go is finished
}

onmessage = async e => {
  const m = e.data;
  try {
    if (m.type === 'load') { await (loading ||= load(m)); say({ type: 'ready' }); }
    else if (m.type === 'transcribe') { await loading; const t0 = performance.now(), text = transcribe(m.audio, m.names); say({ type: 'text', id: m.id, text, ms: Math.round(performance.now() - t0) }); }
  } catch (err) { if (m.type === 'load') loading = null; say({ type: 'error', id: m.id, message: String(err?.message || err) }); }
};
