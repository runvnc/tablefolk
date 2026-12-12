/* embed.js -- meaning-based recall for characters: EmbeddingGemma 2 in the
 * browser (embed-worker.js, ~175 MB once, cached by the browser).
 *
 * mind.js scores memories, backstory facts and world lore against what was
 * just said with both keyword overlap and these vectors, so "Where should I
 * look?" finds "The wolf den is in the hollow past the north pasture" though
 * they share no words.
 *
 * Runs on WebGPU (?embed=wasm: on the CPU, a 314 MB int8 file). Loads 1.5 s after the
 * page opens (not in ?art=1), unless the
 * Graphics pane's "smart memory" box is off (localStorage tablefolkEmbed=off).
 * Until it is ready, recall is keyword-only.
 *
 *   window.tablefolkEmbed.state        'off' | 'idle' | 'loading' | 'ready' | 'error'
 *   window.tablefolkEmbed.start()      begin loading (returns the ready promise)
 *   window.tablefolkEmbed.similar(query, texts) -> Map(text -> cosine 0..1), or null when not ready
 *   window.tablefolkEmbed.vectors(prefixedTexts, { cache }) -> [Float32Array(256)] (books.js)
 *   window.tablefolkEmbed.rerank(query, passages) -> [logit] (books.js; a cross-encoder in the same worker)
 */
(function () {
  const KEY = 'tablefolkEmbed';
  const off = () => { try { return localStorage.getItem(KEY) === 'off' || !!window.TABLEFOLK_GFX?.ultralow || !!window.TABLEFOLK_GFX?.cpu2d; } catch { return false; } };
  const art = new URLSearchParams(location.search).has('art');
  let worker = null, ready = null, seq = 0, device = '';
  const waiting = new Map(), vecs = new Map();   // text (with prefix) -> Float32Array
  const api = { state: off() || art ? 'off' : 'idle', device: '' };

  function start() {
    if (ready) return ready;
    if (art) return Promise.resolve(false);
    if (off()) { api.state = 'off'; return Promise.resolve(false); }
    api.state = 'loading';
    ready = new Promise(resolve => {
      worker = new Worker(new URL('embed-worker.js?v=20261211p', location.href), { type: 'module' });
      // the "downloading" toast only for a real download: not when Transformers.js
      // already has the weights in Cache Storage (they still stream in with progress)
      let toasted = false, dl = null;
      caches?.open('transformers-cache').then(c => c.keys()).then(ks => { if (ks.some(r => /embeddinggemma/i.test(r.url) && /model_q4\.onnx_data|model_quantized\.onnx_data/.test(r.url))) toasted = true; }).catch(() => {});
      worker.onmessage = e => {
        const d = e.data;
        if (d.type === 'progress') {
          // a real download (not the cached copy read back): a load card with its source and speed
          // (@tablefolk/models downloadTracker, through world-integration.js window.tablefolkModels)
          if (!toasted && d.total > 5e6 && d.loaded < d.total * .5) { toasted = true; dl = window.tablefolkModels?.downloadTracker('EmbeddingGemma', 'https://huggingface.co/onnx-community/embeddinggemma-2-ONNX', { lib: 'brain', onText: text => window.tablefolkLoad?.set('embed', { label: '🧠 Memory model', text }) }) || null; window.tablefolkToast?.('Downloading the memory model (EmbeddingGemma, 175 MB, once)…'); }
          dl?.progress(d.loaded, d.total);
          api.progress = d.total ? d.loaded / d.total : 0; api.text = dl ? dl.text() : ''; return;
        }
        if (d.type === 'ready' && dl) { dl.done(); dl = null; window.tablefolkLoad?.set('embed', { label: '🧠 Memory model', text: 'ready', state: 'ready' }); }
        if (d.type === 'error' && dl) { dl = null; window.tablefolkLoad?.set('embed', { label: '🧠 Memory model', text: d.error, state: 'error' }); }
        if (d.type === 'ready') { api.state = 'ready'; api.device = device = d.device; api.model = d.model || ''; api.dim = d.dim || 256; console.log('[embed] ready on', d.device, api.model); resolve(true); return; }
        if (d.type === 'error') { api.state = 'error'; console.warn('[embed]', d.error); resolve(false); return; }
        const w = waiting.get(d.id); if (w) { waiting.delete(d.id); d.error ? w.reject(new Error(d.error)) : w.resolve(d.scores || d.vectors); }
      };
      worker.onerror = e => { api.state = 'error'; console.warn('[embed] worker failed', e.message); resolve(false); };
      worker.postMessage({ type: 'load', device: new URLSearchParams(location.search).get('embed') });
    });
    return ready;
  }
  function run(texts) {
    return new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); worker.postMessage({ id, texts }); });
  }
  let task = 'search result';
  const Q = t => `task: ${task} | query: ` + t, D = t => 'title: none | text: ' + t;
  async function vectorsFor(keys) {
    const need = [...new Set(keys.filter(k => !vecs.has(k)))];
    for (let i = 0; i < need.length; i += 16) {
      const part = need.slice(i, i + 16), out = await run(part);
      part.forEach((k, j) => vecs.set(k, out[j]));
    }
    if (vecs.size > 4000) for (const k of [...vecs.keys()].slice(0, 1000)) vecs.delete(k);
    return keys.map(k => vecs.get(k));
  }
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  async function similar(query, texts, opts = {}) {
    if (opts.task) task = opts.task;
    if (api.state !== 'ready' || !query || !texts.length) return null;
    const [q, ...ds] = await vectorsFor([Q(query), ...texts.map(D)]);
    const out = new Map();
    texts.forEach((t, i) => out.set(t, dot(q, ds[i])));
    return out;
  }
  // raw vectors for texts that already carry their prefix (books.js): cached
  // like recall's when asked, else straight from the model (a book's passages
  // would push everything else out of the cache)
  async function vectors(texts, opts = {}) {
    if (api.state !== 'ready' || !texts.length) return null;
    if (opts.cache) return vectorsFor(texts);
    const out = []; for (let i = 0; i < texts.length; i += 16) out.push(...await run(texts.slice(i, i + 16)));
    return out;
  }
  // books.js: cross-encoder scores (ms-marco MiniLM, 23 MB on first use) for
  // passages read with a question; null when the worker isn't running
  function rerank(query, docs) {
    if (api.state !== 'ready' || !docs.length) return Promise.resolve(null);
    return new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); worker.postMessage({ id, rerank: { query, docs } }); });
  }
  function setEnabled(on) {
    try { on ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, 'off'); } catch {}
    if (on && api.state === 'off') { if (api.device) api.state = 'ready'; else { api.state = 'idle'; ready = null; start(); } }
    if (!on) { api.state = 'off'; }
  }
  Object.assign(api, { start, similar, vectors, rerank, setEnabled });
  // Graphics pane checkbox and status
  function ui() {
    const box = document.getElementById('embedEnabled'), st = document.getElementById('embedStatus'); if (!box) return;
    box.checked = !off();
    box.onchange = () => setEnabled(box.checked);
    const base = st?.textContent || '';
    setInterval(() => { if (st) st.textContent = base + ` Now: ${api.state}${api.state === 'loading' && api.progress ? ' ' + Math.round(api.progress * 100) + '%' : ''}${api.device ? ' (' + api.device + ')' : ''}.`; }, 2000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ui); else ui();
  window.tablefolkEmbed = api;
  // Ready before the first turn: it loads in the start-up queue right after the
  // characters' brain (it used to wait for a character's first turn and slowed
  // that reply; then it started 1.5 s after the page opened, during the world's
  // build, which broke the one-thing-at-a-time start: 2026-11-22).
  // Not in a world that needs no recall: "memory": false, or every character
  // in simple mode (The Oracle). It waits for a link's world to open to know.
  async function preload() {
    for (let i = 0; i < 40 && !window.TABLEFOLK_LINK_OPENED; i++) await new Promise(r => setTimeout(r, 500));
    const scn = window.tablefolkScenario?.active?.scn, w = window.tablefolk, agents = w?.getAgents?.() || [];
    if (scn?.memory === false) return;
    if (agents.length && w?.isSimpleBrain && agents.every(g => w.isSimpleBrain(g, w.getBrainConfig?.(g.id) || {}))) return;
    // in the start-up queue (loading.js): after the world is shown and settled and the
    // characters' brain has finished, before the voice; one AI engine at a time
    const L = window.tablefolkLoading;
    try { if (L) await L.turn('embed'); await Promise.race([start(), new Promise(r => setTimeout(r, 120000))]); } catch {} finally { L?.release('embed'); }
  }
  if (!art && !off()) setTimeout(preload, 1500);
})();
