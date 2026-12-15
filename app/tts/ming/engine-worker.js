// Ming-3.0-tts-0.5B as a Tablefolk voice engine (pocket-tts-manager.js 'ming-web'): the ming-wasm runtime
// (fusor-ai, MIT; dist/, rebuilt with a cloning patch) on the CPU, streaming. Every line has a description of the
// voice and its delivery (Ming's FREEFORM task, the manager's `instruction`); a world voice with "ming" data
// (`clone`) is also cloned from its sample, whose latents and speaker row were made once offline.
//
// Speaks the manager's worker protocol (as libs/voice/zonos-web-worker.js does):
//   in:  load, generate { text, voice, instruction }, stop, set_audio_port, encode_voice / voice_embedding (no-ops)
//   out: status, note, runtime_info, bundle_loaded, voices_loaded, loaded, generation_started, audio_chunk_meta
//        (audio over the port) or audio_chunk, generation_metrics, stream_ended, voice_encoded, error
// The threaded runtime asks its parent for compute workers (fusor-ai-spawn-compute): this worker is that parent
// here, so the page never hears of them (a worker may start workers).
import { startRuntime, loadParts, fetchOk, describe } from './dist/host/loader.js';
import { ComputePool, SPAWN_COMPUTE } from './host/compute.js';
import { MIRROR, firstReachable, sourceLabel } from '../../../libs/models/index.js';

const REV = '62588575d91dceb33822fe1e3925e748393c6b3e';
const HF_BASE = `https://huggingface.co/fusorlabs/ming-3.0-tts-0.5b-web/resolve/${REV}/`;
// Tablefolk's R2 mirror of the same files (Hugging Face's layout, SHA-256 checked; tools/r2-copy/ming.json)
const MIRROR_BASE = `${MIRROR}ming/hf/fusorlabs/ming-3.0-tts-0.5b-web/resolve/${REV}/`;
const IN_RATE = 44100, OUT_RATE = 24000;
const pool = new ComputePool(m => post({ type: 'error', fatal: true, error: 'Ming: a compute thread crashed: ' + m }));
// the runtime's own postMessage to its parent: the compute pool's spawn requests stay in this worker
const post = self.postMessage.bind(self);
self.postMessage = (m, t) => { if (m?.type === SPAWN_COMPUTE) { pool.spawn(m); return; } post(m, t); };

let rt = null, glue = null, port = null, loading = null, current = null;
const status = (text, state = 'loading') => post({ type: 'status', status: text, state });
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

async function load(data = {}) {
  const t0 = performance.now();
  let base = data.model || HF_BASE;
  if (!data.model && data.mirror !== false) {
    base = await firstReachable([MIRROR_BASE + 'manifest.json', HF_BASE + 'manifest.json']).then(u => u.replace(/manifest\.json$/, ''));
    if (base === HF_BASE) post({ type: 'note', area: 'voice', text: 'Ming: the Tablefolk mirror did not answer within 8 s: from Hugging Face' });
  }
  post({ type: 'note', area: 'voice', text: `Ming's files come from ${sourceLabel(base)} (${new URL(base).host})` });
  if (!self.crossOriginIsolated) post({ type: 'note', area: 'voice', text: 'Ming: the page is not cross-origin isolated, so it runs on one thread (slower than speech)' });
  status('Starting Ming…');
  const manifestText = await (await fetchOk(new URL('manifest.json', base))).text();
  const threads = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 2));
  const started = await startRuntime({ distUrl: new URL('./dist/', import.meta.url), glueName: 'ming_runtime', threads, onWarning: m => post({ type: 'note', area: 'voice', text: 'Ming: ' + m }) });
  glue = started.glue; rt = new glue.Runtime(manifestText);
  let shown = 0;
  await loadParts({ runtime: rt, manifest: JSON.parse(manifestText), baseUrl: base, cacheName: 'ming-tts-parts', onProgress: p => {
    const pct = Math.floor(p.done / p.total * 100); if (pct === shown) return; shown = pct;
    status(p.network ? `Downloading Ming (850 MB, once)… ${pct}% · ${Math.round(p.done / 1e6)} MB of ${Math.round(p.total / 1e6)} MB` : `Loading Ming… ${pct}%`);
  } });
  post({ type: 'note', area: 'voice', text: `Ming: ${started.build.name}, ${rt.threads()} threads, ready in ${((performance.now() - t0) / 1000).toFixed(1)} s` });
  post({ type: 'runtime_info', data: { backend: `Ming 3.0 in this browser (CPU, ${started.build.name}, ${rt.threads()} threads)`, threads: rt.threads(), isolated: !!self.crossOriginIsolated } });
  post({ type: 'bundle_loaded', sampleRate: OUT_RATE });
  post({ type: 'voices_loaded', voices: ['described'], defaultVoice: 'described' });
  post({ type: 'loaded', loadMs: Math.round(performance.now() - t0) });
  status('Ming ready', 'ready');
}

// 44.1 kHz -> 24 kHz, linear, carried across chunks (a two-tap average first: a little less folding of high tones)
function resampler() {
  let pos = 0, prev = 0, last = 0;
  return x => {
    const step = IN_RATE / OUT_RATE, out = [];
    const at = i => i < 0 ? last : x[i];
    for (; pos < x.length - 1; pos += step) { const j = Math.floor(pos), f = pos - j, a = (at(j) + at(j - 1)) * .5, b = (at(j + 1) + at(j)) * .5; out.push(a + (b - a) * f); }
    pos -= x.length; last = x[x.length - 1] ?? last; prev = last;
    return Float32Array.from(out);
  };
}

// a cloned voice ({text, latents, speaker}: base64 little-endian float32, made offline by tools/ming-voices/)
// as the runtime's request field `reference` (a fusor-ai patch: tools/ming-voices/fusor-ai-clone.patch)
const references = new Map();
function referenceFor(clone) {
  if (!clone?.latents || !clone?.text) return undefined;
  let r = references.get(clone.latents);
  if (!r) {
    const floats = b64 => { const b = atob(b64), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return Array.from(new Float32Array(u.buffer)); };
    r = { text: String(clone.text), latents: floats(clone.latents), speaker: clone.speaker ? floats(clone.speaker) : undefined };
    references.set(clone.latents, r);
  }
  return r;
}

async function generate({ text, voice, instruction, clone }) {
  text = String(text || '').trim();
  if (!text) { post({ type: 'stream_ended' }); return; }
  const me = { stopped: false }; current = me;
  const desc = String(instruction || '').trim() || 'A warm, natural speaking voice.';
  const t0 = performance.now();
  port?.postMessage({ type: 'reset' }); post({ type: 'generation_started', data: { time: t0, sourceSampleRate: OUT_RATE } });
  const reference = referenceFor(clone);
  rt.start(JSON.stringify({ text, voice: { freeform: desc }, language: 'English', seed: hash(voice || desc) % 1e9, preset: 'quality', reference }));
  const rs = resampler(); let samples = 0, first = null;
  for (;;) {
    if (me.stopped) { rt.cancel(); break; }
    const p = JSON.parse(rt.step());
    const raw = rt.take_audio();
    if (raw.length) {
      const pcm = rs(raw); samples += pcm.length; first ??= performance.now() - t0;
      const metrics = { chunkRtfx: (samples / OUT_RATE) / ((performance.now() - t0) / 1000) };
      if (port) { port.postMessage({ type: 'audio', data: pcm }, [pcm.buffer]); post({ type: 'audio_chunk_meta', metrics }); }
      else post({ type: 'audio_chunk', data: pcm.buffer, metrics }, [pcm.buffer]);
    }
    if (p.done) break;
    await new Promise(r => setTimeout(r, 0));
  }
  if (current === me) current = null;
  const secs = (performance.now() - t0) / 1000;
  post({ type: 'generation_metrics', metrics: { rtfx: samples / OUT_RATE / secs, overallRtfx: samples / OUT_RATE / secs, genTime: secs, totalTime: secs, audioDuration: samples / OUT_RATE, firstAudioMs: first } });
  port?.postMessage({ type: 'stream-ended' }); post({ type: 'stream_ended' });
}

let chain = Promise.resolve();
self.onmessage = e => {
  const { type, data } = e.data || {};
  if (type === 'set_audio_port') { port = e.ports?.[0] || null; return; }
  if (type === 'stop') { if (current) current.stopped = true; return; }
  if (type === 'encode_voice' || type === 'voice_embedding') { post({ type: 'voice_encoded', voiceId: data?.voiceId }); return; }
  chain = chain.then(async () => {
    try {
      if (type === 'load') return await (loading ||= load(data).catch(err => { loading = null; throw err; }));
      if (type === 'generate') { await loading; return await generate(data || {}); }
      if (type === 'warmup') { post({ type: 'warmed' }); return; }
    } catch (err) { const msg = describe(err, glue); console.error('[ming]', msg); post({ type: 'error', fatal: type === 'load', error: 'Ming: ' + msg }); if (type === 'generate') post({ type: 'stream_ended' }); }
  });
};
