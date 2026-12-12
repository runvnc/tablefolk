// embed-worker.js -- EmbeddingGemma 2 (text, q4, ~175 MB) in a worker, for
// embed.js. Transformers.js caches the model in Cache Storage per origin.
//   in:  { type: 'load' } | { id, texts: [...] } | { id, rerank: { query, docs } }
//   out: { type: 'ready', device } | { type: 'progress', loaded, total } | { type: 'error', error } | { id, vectors } | { id, scores }
// rerank (books.js): a cross-encoder, ms-marco MiniLM-L6 (int8, 23 MB, loaded on
// the first use, on the CPU): one relevance score (a logit: > 0 relevant, around
// -10 unrelated) for each passage read together with the question.
import { pipeline, env, AutoTokenizer, AutoModelForSequenceClassification } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

const MODEL = 'onnx-community/embeddinggemma-2-ONNX', MODEL_FALLBACK = 'Xenova/bge-small-en-v1.5', SUB = 4;
let extractor = null, activeDevice = '', activeModel = MODEL, activeDim = 256;

async function load(want) {
  const files = new Map();
  let lastPost = 0, loadedDone = false;
  const progress = p => {
    if (loadedDone || p.status !== 'progress' || !/\.onnx(?:_data)?$/.test(p.file || '')) return;
    files.set(p.file, { loaded: p.loaded || 0, total: p.total || 0 });
    const now = performance.now();
    if (now - lastPost < 250) return;
    lastPost = now;
    let loaded = 0, total = 0;
    for (const v of files.values()) { loaded += v.loaded; total += v.total; }
    postMessage({ type: 'progress', loaded, total });
  };
  // For CPU WASM: switch ONNX Runtime Web from the default WebGPU/jsep WASM build to the
  // standard CPU SIMD-threaded WASM build, which includes the GatherBlockQuantized kernel
  // needed to run EmbeddingGemma 2 q4 (~175 MB, 256-dim) directly on CPU!
  if (want === 'wasm') {
    try {
      const ort = env.backends?.onnx;
      const ver = ort?.versions?.web || '1.21.0';
      const dist = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ver}/dist/`;
      if (ort?.wasm) {
        ort.wasm.wasmPaths = {
          mjs: `${dist}ort-wasm-simd-threaded.mjs`,
          wasm: `${dist}ort-wasm-simd-threaded.wasm`,
        };
      }
    } catch (e) { console.warn('[embed] wasmPaths setup failed:', e); }
  }
  // When WebGPU is requested, only try WebGPU in this worker (so if WebGPU OOMs, books.js
  // spawns a clean CPU worker with the standard GatherBlockQuantized-capable WASM binary).
  const plans = want === 'wasm'
    ? [[MODEL, 'wasm', 'q4', 256], [MODEL, 'wasm', 'q8', 256], [MODEL_FALLBACK, 'wasm', 'q8', 384]]
    : self.navigator?.gpu
      ? [[MODEL, 'webgpu', 'q4', 256]]
      : [[MODEL, 'wasm', 'q4', 256], [MODEL_FALLBACK, 'wasm', 'q8', 384]];
  let lastErr = '';
  for (const [repo, device, dtype, dim] of plans) {
    try {
      files.clear();
      // lazyRelease: ORT's WebGPU default ('bucket') keeps every working buffer it ever made, one
      // set per padded length, so graphics memory only grew while indexing a book (measured
      // 2026-12-05, RTX 2060, 16 at a time: 0.55 GB loaded, 1.9-2.1 GB working and still held
      // after; lazyRelease frees them after each run, 0.57 GB after)
      const session_options = device === 'webgpu' ? { executionProviders: [{ name: 'webgpu', storageBufferCacheMode: 'lazyRelease' }] } : undefined;
      extractor = await pipeline('feature-extraction', repo, { device, dtype, progress_callback: progress, session_options });
      await extractor(['title: none | text: warm up'], { pooling: 'mean', normalize: true });
      loadedDone = true;
      activeDevice = device; activeModel = repo; activeDim = dim;
      postMessage({ type: 'ready', device, model: repo, dim });
      return;
    } catch (e) { lastErr = `${device}/${repo}/${dtype}: ${e?.message || e}`; console.warn('[embed] ' + lastErr, e); }
  }
  postMessage({ type: 'error', error: 'could not load the embedding model' + (lastErr ? ' (' + lastErr + ')' : '') });
}

// Matryoshka / L2-normalize to activeDim.
function shrink(row) {
  const v = row.slice(0, activeDim); let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

const RERANKER = 'Xenova/ms-marco-MiniLM-L-6-v2';
let ce = null;
async function rerank(query, docs) {
  ce ||= Promise.all([AutoTokenizer.from_pretrained(RERANKER), AutoModelForSequenceClassification.from_pretrained(RERANKER, { device: 'wasm', dtype: 'q8' })]);
  const [tok, model] = await ce;
  const inputs = tok(new Array(docs.length).fill(query), { text_pair: docs, padding: true, truncation: true, max_length: 256 });
  const { logits } = await model(inputs);
  return Array.from(logits.data);
}

self.onmessage = async e => {
  const d = e.data;
  if (d.type === 'load') return load(d.device);
  if (d.rerank) { try { postMessage({ id: d.id, scores: await rerank(d.rerank.query, d.rerank.docs) }); } catch (err) { ce = null; postMessage({ id: d.id, error: String(err?.message || err) }); } return; }
  if (!extractor) return postMessage({ id: d.id, error: 'not loaded' });
  try {
    // SUB at a time on WebGPU (4); 1 at a time on CPU WASM to keep WASM heap tiny and avoid OOM/timeouts
    const step = activeDevice === 'wasm' ? 1 : SUB;
    const vectors = [];
    for (let s = 0; s < d.texts.length; s += step) {
      const out = await extractor(d.texts.slice(s, s + step), { pooling: 'mean', normalize: true });
      const [n, dim] = out.dims, data = out.data;
      for (let i = 0; i < n; i++) vectors.push(shrink(Float32Array.from(data.subarray(i * dim, (i + 1) * dim))));
      out.dispose?.();
    }
    postMessage({ id: d.id, vectors }, vectors.map(v => v.buffer));
  } catch (err) { postMessage({ id: d.id, error: String(err?.message || err) }); }
};
