// Main-thread proxy for the LiteRT-LM (Gemma 4 E2B) engine, which runs
// entirely inside litert-worker.js (next to this file). This file keeps the exact same
// exported API it had when it ran the engine in-process, so agent-brain.js
// and world-integration.js need no changes - only the implementation moved.
//
// Why: profiling found @litert-lm/core running single-threaded directly on
// the main thread, with its own ~1.35GB WebGPU-backed WASM memory, competing
// with Babylon's renderer for the same thread and GPU queue. The library
// never used a Worker itself (confirmed by reading its source - no Worker/
// postMessage/pthread anywhere, and it calls setSingleThreadedExecution(true)),
// but its script-loader already branches on `typeof importScripts`, i.e. it
// was written to be Worker-safe. It just wasn't run that way here.

const MODEL_CONFIG = {
  'gemma4-e2b-litert': { label: 'Gemma 4 E2B (LiteRT-LM)' },
  'gemma4-e4b-litert': { label: 'Gemma 4 E4B (LiteRT-LM)' },
  'gemma4-e2b-vision': { label: 'Gemma 4 E2B with sight (LiteRT-LM)', vision: true },
  'gemma4-12b-litert': { label: 'Gemma 4 12B (LiteRT-LM)' },
  'gemma4-e4b-vision': { label: 'Gemma 4 E4B with sight (LiteRT-LM)', vision: true },
  'gemma4-12b-vision': { label: 'Gemma 4 12B with sight (LiteRT-LM)', vision: true },
  'nemotron-bolt-e4b-litert': { label: 'Nemotron 3.5 Bolt E4B (LiteRT-LM)' },
  'bonsai-1.7b-litert': { label: 'Ternary Bonsai 1.7B (LiteRT-LM)' },
  'bonsai-8b-litert': { label: 'Ternary Bonsai 8B (LiteRT-LM)' },
  'minicpm5-2b-litert': { label: 'MiniCPM5 2B (LiteRT-LM, int4)' },
  'raon1-nano-litert': { label: 'Raon-1 nano (LiteRT-LM)' },
};

let worker = null, shared = false;
let nextId = 1;
// One URL for every page (the game and the world builder), so they share it.
import { workerUrl, mirrorAllowed, sourcePreference, DOWNLOAD_URL, sourceLabel, formatSpeed, note, local, downloadTracker } from '../../models/index.js';
// next to this module (a blob that loads it when this comes from a CDN)
const WORKER_URL = workerUrl(new URL('./litert-worker.js', import.meta.url), { module: false });
// A model this browser has loaded before (so it is in OPFS): the engine runs
// in a shared worker, which survives a reload or the step from the world
// builder into the game: it keeps the model 2 minutes after the last page
// lets go (litert-worker.js), while Chrome keeps the worker running. The
// first download stays in a dedicated worker: only there can it write OPFS
// with a sync access handle (a shared worker's async writes cap near 34 MB/s).
const CACHED = 'LitertCached';
const wasCached = () => !!local.get(CACHED);
const pending = new Map(); // id -> {resolve, reject, onProgress, onToken}

// Mirrors the worker's own load/unload state so getCurrentModel()/isLoaded()
// can stay synchronous, matching their pre-Worker signatures.
let currentModel = null;
let loaded = false;

let heard = false;   // whether this worker has answered anything yet
function onReply(e) {
  heard = true;
  const { id, type } = e.data;
  const p = pending.get(id);
  if (!p) return;
  if (type === 'progress') { p.onProgress?.(e.data.data); return; }
  if (type === 'token') { p.onToken?.(e.data.text); return; }
  pending.delete(id);
  if (type === 'result') p.resolve(e.data.data);
  else if (type === 'error') p.reject(new Error(e.data.message));
}
function failAll(e) {
  console.error('[model-loader-litert] worker error', e);
  for (const [id, p] of pending) { p.reject(new Error(e.message || 'LiteRT worker error')); pending.delete(id); }
}
function getWorker(noShared = false) {
  if (!worker) {
    heard = false;
    // Classic (not module) workers on purpose - see the comment at the top of
    // litert-worker.js for why a module worker breaks the library's own
    // importScripts()-based WASM glue loader.
    if (!noShared && wasCached() && typeof SharedWorker === 'function') {
      try {
        const sw = new SharedWorker(WORKER_URL, { name: 'tablefolk-litert', extendedLifetime: true });
        sw.onerror = failAll; worker = sw.port; worker.onmessage = onReply; worker.start(); shared = true;
        // The worker keeps the model while some page holds one of these locks,
        // and unloads it 2 minutes after the last one is let go (a page that
        // closes, or leaves, releases it).
        navigator.locks?.request('tablefolk-litert-page-' + Math.random(), () => new Promise(() => {})).catch(() => {});
      } catch (e) { console.warn('[model-loader-litert] no shared worker:', e); worker = null; }
    }
    if (!worker) { worker = new Worker(WORKER_URL); worker.onmessage = onReply; worker.onerror = failAll; shared = false; }
  }
  return worker;
}

// Leaving or reloading the page: end the worker now, which frees the model's
// GPU memory (gigabytes) at once instead of whenever the old page is collected.
// A page restored from the back/forward cache has lost its worker: reload it.
// (A shared worker is only let go: Chrome ends it 30 s after the last page.)
addEventListener('pagehide', () => {
  if (!worker) return;
  if (shared) worker.close(); else worker.terminate();
  worker = null; loaded = false; currentModel = null;
  for (const [id, p] of pending) { p.reject(new Error('page closed')); pending.delete(id); }
});
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

// signal (an AbortSignal): when it aborts, the worker is asked to stop this request (a generation:
// cancelled while it writes, skipped while it waits behind another); the promise still settles only
// when the worker answers, so a caller waiting on it knows when the engine has really let go
function call(type, payload = {}, opts = {}) {
  const ms = type === 'load' ? STALL_MS : QUICK.has(type) ? QUICK_MS : 0;
  return ms ? watched(type, payload, opts, ms) : send(type, payload, opts);
}

// A worker can hang without an error: a shared one left over from a page that died, or a graphics driver that never
// answers. The game then said "checking WebGPU..." for ten minutes (QA, 2026-12-19). A question that takes no time, not
// answered in QUICK_MS by a worker that has never spoken, goes once more to a new worker of this page's own; a load
// that reports nothing for STALL_MS is given up with a reason (loadModel tries it again without the shared worker).
const QUICK = new Set(['capabilityInfo', 'hasCached']), QUICK_MS = 15000, STALL_MS = 240000;
function dropWorker(why) {
  const w = worker, wasShared = shared; worker = null; loaded = false; currentModel = null;
  try { wasShared ? w?.close() : w?.terminate(); } catch {}
  for (const [id, p] of pending) { pending.delete(id); p.reject(new Error(why)); }
}
async function watched(type, payload, opts, ms) {
  for (let attempt = 0; ; attempt++) {
    const w = getWorker(); let timer = null, late = false, last = performance.now(), tick = last;
    const progress = p => { last = performance.now(); opts.onProgress?.(p); };
    const stuck = new Promise(resolve => {
      const look = () => {
        const now = performance.now(); if (now - tick > 90000) last = now; tick = now;   // the computer slept
        // (a hidden page's timers are held back, and a worker that has spoken may only be busy)
        if (type !== 'load' && heard) last = performance.now();
        if (performance.now() - last < ms) { timer = setTimeout(look, 1000); return; }
        late = true; resolve();
      };
      timer = setTimeout(look, 1000);
    });
    const asked = send(type, payload, { ...opts, onProgress: progress });
    asked.catch(() => {});
    try { await Promise.race([asked, stuck]); } finally { clearTimeout(timer); }
    if (!late) return asked;
    if (worker === w || !worker) dropWorker(type === 'load' ? `nothing happened for ${STALL_MS / 60000} minutes while it was being set up` : 'the AI engine did not answer');
    console.warn(`[model-loader-litert] no answer to "${type}" in ${ms / 1000} s${attempt ? '' : ': a new worker'}`);
    if (type === 'load' || attempt) throw new Error(type === 'load' ? `nothing happened for ${STALL_MS / 60000} minutes while it was being set up` : 'the AI engine did not answer. Close other tabs of this site, or restart the browser');
    getWorker(true);
  }
}

function send(type, payload = {}, { onProgress, onToken, signal } = {}) {
  const id = nextId++;
  const w = getWorker();
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress, onToken });
    w.postMessage({ id, type, ...payload });
    if (signal) {
      const stop = () => { if (pending.has(id) && worker === w) w.postMessage({ id: nextId++, type: 'cancel', target: id }); };
      if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
    }
  });
}

export function getAvailableModels() {
  return Object.entries(MODEL_CONFIG).map(([key, cfg]) => ({ key, label: cfg.label }));
}

export function getCurrentModel() {
  return currentModel;
}

export function isLoaded() {
  return loaded;
}

export function getEngine() {
  return 'litert-lm';
}

export async function getCapabilityInfo() {
  return call('capabilityInfo');
}

export async function loadModel(modelKey, onProgress) {
  if (!MODEL_CONFIG[modelKey]) throw new Error(`Unknown model: ${modelKey}`);
  // A download's lines name the source and a smoothed speed (@tablefolk/models downloadTracker);
  // its summary (host, average speed) goes to the library's notes ("This device" in the game).
  let dl = null;
  const wrappedProgress = (p) => {
    // Old call sites pass either a plain string or a {phase,percent,text,...}
    // object straight through to onProgress - preserve both shapes exactly.
    const what = MODEL_CONFIG[modelKey]?.label?.replace(/ \(.*\)$/, '') || modelKey;
    if (p?.phase === 'download' && p.resumed) {
      const { loaded, total } = p.resumed;
      note('brain', `${what}: an interrupted download goes on from ${Math.floor(100 * loaded / total)}%`);
      return;
    }
    if (p?.phase === 'download' && p.switched) {
      const { from, to, rate, newRate, loaded, total, reason } = p.switched, at = total ? ` from ${Math.floor(100 * loaded / total)}% on` : '';
      note('brain', from === to ? `${what}: a piece of it was missing or wrong on ${sourceLabel(from)}: its whole file instead${at}`
        : reason === 'slow'
        ? `${what}: ${sourceLabel(from)} ran at ${formatSpeed(rate)} and ${sourceLabel(to)} gave ${formatSpeed(newRate)} when tried: switched to ${sourceLabel(to)}${at}`
        : `${what}: ${sourceLabel(from)} stopped answering: switched to ${sourceLabel(to)}${at}`);
      return;
    }
    if (p && typeof p === 'object' && p.phase === 'download' && p.url) {
      // each source has its own line and summary; what was here before it does not count as its speed
      if (dl?.url !== p.url || p.newSource) { dl?.done(); dl = downloadTracker(what, p.url, { lib: 'brain', from: p.receivedBytes || 0 }); }
      if (p.receivedBytes != null) {
        dl.progress(p.receivedBytes, p.totalBytes || 0);
        const rate = dl.meter.rate, left = rate > 0 && p.totalBytes ? Math.ceil((p.totalBytes - p.receivedBytes) / rate) : null;
        p = { ...p, text: dl.text() + (left != null ? ` · about ${left > 90 ? Math.round(left / 60) + ' min' : left + ' s'} left` : '') };
      }
    } else if (dl && p && typeof p === 'object' && p.phase !== 'download') { dl.done(); dl = null; }
    onProgress?.(p);
  };
  const url = local.get('_model_url:' + modelKey) || '', mirror = mirrorAllowed();
  // where the worker may go on from when the mirror crawls (Automatic only), and the code that does it
  const source = sourcePreference(), downloader = DOWNLOAD_URL;
  // pace (measurements): "MB:ms", a pause of ms after every MB of weights streamed in
  const pace = local.get('_load_pace') || '';
  // A download belongs in a dedicated worker (see CACHED): only there is it written in place, and
  // kept up to the last seconds when the page or the browser dies.
  if (!worker && !(await hasModelCached(modelKey))) getWorker(true);
  try {
    try { await call('load', { modelKey, url, mirror, source, downloader, pace }, { onProgress: wrappedProgress }); }
    catch (e) {
      // the worker runs another LiteRT-LM version (the vision model needs the
      // nightly): a fresh dedicated worker for this one
      if (/RESTART_WORKER/.test(e.message)) {
        try { await call('unload'); } catch {}
        try { shared ? worker.close() : worker.terminate(); } catch {}
        worker = null; getWorker(true);
        await call('load', { modelKey, url, mirror, source, downloader, pace }, { onProgress: wrappedProgress });
      } else {
      // a shared worker that cannot run it (no WebGPU there, say): once more, dedicated
      if (!shared) throw e;
      console.warn('[model-loader-litert] shared worker failed, using a dedicated one:', e.message);
      try { worker.close(); } catch {}
      worker = null; getWorker(true);
      await call('load', { modelKey, url, mirror, source, downloader, pace }, { onProgress: wrappedProgress });
      }
    }
    currentModel = modelKey;
    loaded = true;
    local.set(CACHED, modelKey);
  } catch (e) {
    throw new Error(`Failed to load LiteRT-LM model: ${e.message}`);
  }
  // gpt-runner-litert.js's createLiteRTEngine() just needs a handle it can
  // call generate()/unload()/clearConversations() on - this module itself
  // is that handle now.
  return litertClient;
}

// true when this page talks to the site's one shared engine (other tabs use the same model, no copy)
export function isShared() {
  return shared;
}

export function unloadModel() {
  call('unload').catch(() => {});
  currentModel = null;
  loaded = false;
}

export async function clearModelCache(modelKey) {
  local.remove(CACHED);
  return call('clearCache', { modelKey: modelKey || 'gemma4-e2b-litert' });
}

// Looked up from the page itself (the file's entry and size, nothing read), not
// through the worker: asking whether to download must not start the engine's
// worker (a page starting up keeps every AI engine for later).
export async function hasModelCached(modelKey) {
  const key = modelKey || 'gemma4-e2b-litert';
  try {
    const root = await navigator.storage.getDirectory();
    const file = await (await root.getFileHandle(`litert-${key}.litertlm`)).getFile();
    return file.size > 0;
  } catch { return false; }
}

export function getCacheBackend() {
  return 'opfs';
}

export function setCacheBackend() {
  return false;
}

// ---- handle consumed by gpt-runner-litert.js (replaces direct access to a
// real litert Engine instance, which now only exists inside the worker) ----
export const litertClient = {
  async generate(messages, opts, onToken) {
    // functions (a caller's onToken in opts) cannot be posted to the worker
    // (nor an AbortSignal: it goes to call(), which asks the worker to stop the generation)
    const plainOpts = Object.fromEntries(Object.entries(opts || {}).filter(([k, v]) => typeof v !== 'function' && k !== 'signal'));
    const data = await call('generate', { messages, opts: plainOpts, streaming: !!onToken }, { onToken, signal: opts?.signal || null });
    // Thinking mode: the reasoning is split off the answer in the worker;
    // surface it for the UI log without mixing it into the command text.
    if (data.thinking) {
      console.log('%c[tablefolk-litert] thinking (' + (opts?.agentId || 'default') + ')\n' + data.thinking, 'color:#888');
      try { self.dispatchEvent(new CustomEvent('tablefolk-thinking', { detail: { agentId: opts?.agentId || 'default', thinking: data.thinking } })); } catch {}
    }
    return data.text;
  },
  async clearConversations(agentId = null) {
    await call('clearConversations', { agentId });
  },
  // Vision models: what is in the picture (an image Blob), as an answer to
  // prompt, with system as the character's own framing.
  async see(image, prompt, system = '') {
    const data = await call('see', { image, prompt, system });
    return data.text;
  },
  canSee() { return !!MODEL_CONFIG[currentModel]?.vision && loaded; },
  // What the worker last sent to the model (tests/debugging).
  lastPrompt() { return call('debugLastPrompt'); },
  unload() {
    unloadModel();
  },
};

// DevTools/test access: window.__tablefolkLiteRT.lastPrompt()
try { globalThis.__tablefolkLiteRT = litertClient; } catch {}
