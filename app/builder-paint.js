/* builder-paint.js -- pictures for the world builder: signs, paintings,
 * tapestries, notes with a picture and book covers.
 *
 * Supports four providers (saved in localStorage 'tablefolk_image_endpoint'):
 *   - 'browser' (default): painted locally in this browser by @tablefolk/paint
 *     (tiny-sd on WebGPU, falling back to Chitra Tiny / CPU).
 *   - 'openai': OpenAI-compatible POST <baseURL>/images/generations
 *     (sd-server / stable-diffusion.cpp, LocalAI, LiteLLM, OpenAI, etc.).
 *   - 'a1111': Automatic1111 / Forge / Draw Things POST <baseURL>/sdapi/v1/txt2img.
 *   - 'openrouter': OpenRouter POST /v1/chat/completions with modalities: ['image', 'text']
 *     (reuses the signed-in OpenRouter key from tfOwnModel if no separate key is set).
 *
 *   window.tfPaint.paint(prompt, { kind, onStatus })  -> a JPEG data URL
 *       kind: painting | tapestry | sign | poster (a note) | cover (a book)
 *   window.tfPaint.fromFile(file, { kind })           -> the same from an image file
 *   window.tfPaint.agreed()                           true once the download was agreed
 *   window.tfPaint.getConfig() / setConfig(patch)     image generator settings
 *   window.tfPaint.detect({ url, apiKey })            probe local image servers
 *
 * Pictures are kept small (JPEG, 256-384 px) because they travel inside the world's link.
 */
(function () {
  const OK = 'tablefolk.paintOk';
  const CFG_KEY = 'tablefolk_image_endpoint';
  const OPENROUTER_URL = 'https://openrouter.ai/api/v1';
  const DEFAULT_OR_MODEL = 'google/gemini-2.5-flash-image-preview';
  const OPENROUTER_MODELS = [
    'google/gemini-2.5-flash-image-preview',
    'black-forest-labs/flux.2-pro',
    'black-forest-labs/flux.2-flex',
    'openai/gpt-image-1',
  ];
  const SD_SERVER_CMD = [
    'docker run -d --rm --name tablefolk-sd-server --gpus all -p 127.0.0.1:8081:8081 -v tablefolk-sd-models:/models --entrypoint sh ghcr.io/leejet/stable-diffusion.cpp:master-cuda -c \'set -e; mkdir -p /models; dl(){ [ -s "$2" ] || { (command -v curl >/dev/null && curl -fL --retry 3 -o "$2.part" "$1" || wget -O "$2.part" "$1") && mv "$2.part" "$2"; }; }; dl "https://huggingface.co/Aatricks/bonsai-image-ternary-4B-FLUX2-klein-GGUF/resolve/main/bonsai-flux2-klein-ternary-q2_k.gguf" /models/bonsai-flux2-klein-ternary-q2_k.gguf; dl "https://huggingface.co/Comfy-Org/Flux-2-Dev/resolve/main/split_files/vae/flux2-vae.safetensors" /models/flux2-vae.safetensors; dl "https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf" /models/Qwen3-4B-Q4_K_M.gguf; exec sd-server --diffusion-model /models/bonsai-flux2-klein-ternary-q2_k.gguf --vae /models/flux2-vae.safetensors --llm /models/Qwen3-4B-Q4_K_M.gguf --cfg-scale 1.0 --steps 4 --offload-to-cpu --diffusion-fa --vae-tiling --listen-ip 0.0.0.0 --listen-port 8081 --cors-origins "*"\'',
  ].join('');
  const SD_SERVER_NATIVE_CMD = 'mkdir -p ~/.cache/tablefolk-sd && cd ~/.cache/tablefolk-sd && for u in "https://huggingface.co/Aatricks/bonsai-image-ternary-4B-FLUX2-klein-GGUF/resolve/main/bonsai-flux2-klein-ternary-q2_k.gguf" "https://huggingface.co/Comfy-Org/Flux-2-Dev/resolve/main/split_files/vae/flux2-vae.safetensors" "https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf"; do f=$(basename "$u"); [ -s "$f" ] || { curl -fL --retry 3 -o "$f.part" "$u" && mv "$f.part" "$f"; } || exit 1; done && sd-server --diffusion-model bonsai-flux2-klein-ternary-q2_k.gguf --vae flux2-vae.safetensors --llm Qwen3-4B-Q4_K_M.gguf --cfg-scale 1.0 --steps 4 --offload-to-cpu --diffusion-fa --vae-tiling --listen-ip 127.0.0.1 --listen-port 8081 --cors-origins "*"';

  // what each kind of picture adds to the words (tiny-sd cannot write letters:
  // a sign's name is drawn by the game under its picture)
  const STYLE = {
    painting: ', oil painting, rich colours, detailed brushwork',
    tapestry: ', medieval woven tapestry, embroidered, flat rich colours, ornate border',
    sign: ', emblem for a painted wooden shop sign, simple bold shapes, centered',
    poster: ', ink drawing on old parchment, simple lines',
    cover: ', ornate fantasy book cover illustration, centered emblem',
    texture: ', seamless tileable texture, flat surface seen straight on, even soft lighting, no shadows, fine detail',   // a 3D prop's material (builder-assets.js)
  };
  const NEGATIVE = 'text, letters, words, writing, watermark, signature, blurry, deformed';
  // output sizes [w, h]: covers are book-shaped, tapestries tall
  const SIZE = { painting: [320, 320], tapestry: [256, 448], sign: [384, 240], poster: [320, 320], cover: [256, 360], texture: [256, 256] };
  // generation sizes [w, h] (multiples of 64 for SD / Flux / OpenAI endpoints; resized to SIZE afterwards)
  const GEN_SIZE = { painting: [512, 512], tapestry: [512, 768], sign: [768, 512], poster: [512, 512], cover: [512, 768], texture: [512, 512] };

  function rawCfg() {
    try { return JSON.parse(localStorage.getItem(CFG_KEY) || '{}') || {}; } catch { return {}; }
  }
  function getConfig(which) {
    const c = rawCfg();
    const valid = ['browser', 'openai', 'a1111', 'openrouter'];
    const cur = valid.includes(c.provider) ? c.provider : 'browser';
    const provider = valid.includes(which) ? which : cur;
    const defaults = { openai: 'http://localhost:8080/v1', a1111: 'http://localhost:7860', openrouter: OPENROUTER_URL, browser: '' };
    const urls = c.urls || {};
    const models = c.models || {};
    const keys = c.keys || {};
    const baseURL = provider === 'openrouter' ? OPENROUTER_URL
      : String((urls[provider] ?? (provider === cur ? c.baseURL : '')) || defaults[provider] || '').trim().replace(/\/+$/, '');
    const model = String((models[provider] ?? (provider === cur ? c.model : '')) || (provider === 'openrouter' ? DEFAULT_OR_MODEL : '')).trim();
    const apiKey = String((keys[provider] ?? (provider === cur ? c.apiKey : '')) || '').trim();
    const steps = +c.steps > 0 ? Math.min(80, Math.max(1, Math.round(+c.steps))) : null;
    return { provider, baseURL, model, apiKey, steps };
  }
  function setConfig(patch = {}) {
    const old = rawCfg();
    const from = getConfig();
    const nextProv = patch.provider || from.provider;
    const base = nextProv !== from.provider ? getConfig(nextProv) : from;
    const c = { ...base, ...patch, provider: nextProv };
    const urls = { ...(old.urls || {}) };
    const models = { ...(old.models || {}) };
    const keys = { ...(old.keys || {}) };
    if (c.provider === 'openai' || c.provider === 'a1111') urls[c.provider] = String(c.baseURL || '').trim().replace(/\/+$/, '');
    if (c.provider !== 'browser') {
      models[c.provider] = String(c.model || '').trim();
      keys[c.provider] = String(c.apiKey || '').trim();
    }
    const stored = {
      provider: c.provider,
      baseURL: urls[c.provider] || '',
      model: models[c.provider] || '',
      apiKey: keys[c.provider] || '',
      steps: +c.steps > 0 ? Math.round(+c.steps) : null,
      urls, models, keys,
    };
    try { localStorage.setItem(CFG_KEY, JSON.stringify(stored)); } catch {}
    return getConfig();
  }

  let painter = null, loading = null;
  // tiny-sd holds about 1.5 GB of graphics memory while loaded: let go 60 s after the last picture
  // (it reloads from the browser's cache in a few seconds), and at once before a book is indexed
  // (books.js) so E4B, the painter and the memory model are never all on a 6 GB card together
  let idleTimer = 0;
  function unload() { clearTimeout(idleTimer); if (painter) { try { painter.unload(); } catch {} window.tablefolkDiag?.note?.('paint', 'the painter was let go (graphics memory freed)'); } painter = null; loading = null; }
  const idleSoon = () => { clearTimeout(idleTimer); idleTimer = setTimeout(unload, 60000); };

  const agreed = () => { try { return localStorage.getItem(OK) === '1'; } catch { return false; } };
  async function consent() {
    if (agreed()) return true;
    const text = 'Pictures are painted by a small image model (tiny-sd) in this browser: a one-time download of about 0.9 GB, kept afterwards. Nothing is sent anywhere. Download it?';
    const yes = await (window.confirmDialog ? window.confirmDialog(text, { title: 'Download the painter?', confirmText: 'download' }) : Promise.resolve(confirm(text)));
    try { localStorage.setItem(OK, yes ? '1' : '0'); } catch {}
    return yes;
  }
  async function getPainter(onStatus, pick) {
    if (painter && !pick) return painter;
    if (loading && !pick) return loading;
    const lib = await import('/libs/paint/index.js?v=20261211r');
    pick ||= navigator.gpu ? { model: 'tiny-sd' } : { model: 'chitra', cpu: true };
    loading = lib.createPainter({ ...pick, onStatus: s => onStatus?.(s) })
      .then(p => (painter = p))
      .catch(e => { loading = null; throw e; });
    return loading;
  }
  async function toJpeg(blob, [w, h]) {
    const bmp = await createImageBitmap(blob), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const k = Math.max(w / bmp.width, h / bmp.height), sw = w / k, sh = h / k;
    cv.getContext('2d').drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, w, h);
    if (bmp.close) try { bmp.close(); } catch {}
    return cv.toDataURL('image/jpeg', 0.82);
  }
  function b64ToBlob(b64, mime = 'image/png') {
    const m = /^data:([^;]+);base64,(.*)$/s.exec(b64);
    if (m) { mime = m[1]; b64 = m[2]; }
    const bin = atob(b64.replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  async function urlOrB64ToBlob(src) {
    if (!src) throw new Error('the server returned no image data');
    if (src.startsWith('data:')) return b64ToBlob(src);
    if (/^https?:\/\//i.test(src)) {
      const r = await fetch(src);
      if (!r.ok) throw new Error(`could not fetch generated image (HTTP ${r.status})`);
      return await r.blob();
    }
    return b64ToBlob(src);
  }
  function friendlyFetchError(e, label, url) {
    const msg = String(e?.message || e || '');
    if (/failed to fetch|networkerror|load failed/i.test(msg)) {
      return new Error(`Could not reach ${label} at ${url}. Check that it is running and allows CORS from ${location.origin}.`);
    }
    return e instanceof Error ? e : new Error(msg);
  }

  // ---- OpenAI-compatible POST /v1/images/generations ----
  async function paintOpenAI(fullPrompt, kind, cfg, onStatus) {
    let base = String(cfg.baseURL || '').trim().replace(/\/+$/, '');
    if (!base) throw new Error('Set an OpenAI-compatible image server address first.');
    let endpoint = base;
    if (!/\/images\/generations$/i.test(endpoint)) {
      if (!/\/v\d+$/i.test(endpoint)) endpoint += '/v1';
      endpoint += '/images/generations';
    }
    const [gw, gh] = GEN_SIZE[kind] || GEN_SIZE.painting;
    const isDalle3 = /dall-e-3/i.test(cfg.model || '');
    const isGptImage = /gpt-image/i.test(cfg.model || '');
    // DALL-E 3 / GPT-Image only accept 1024x1024, 1024x1536/1792, 1536/1792x1024
    const size = (isDalle3 || isGptImage)
      ? (gh > gw ? (isDalle3 ? '1024x1792' : '1024x1536') : gw > gh ? (isDalle3 ? '1792x1024' : '1536x1024') : '1024x1024')
      : `${gw}x${gh}`;
    const body = { prompt: fullPrompt, n: 1, size };
    if (cfg.model) body.model = cfg.model;
    if (!isGptImage) body.response_format = 'b64_json';
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
    const t0 = performance.now();
    onStatus(`painting via ${cfg.model || 'OpenAI image API'}…`);
    let res;
    try {
      res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (e) { throw friendlyFetchError(e, 'image server', endpoint); }
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    if (!res.ok) {
      const detail = data?.error?.message || data?.detail || data?.message || text.slice(0, 200) || `HTTP ${res.status}`;
      throw new Error(`Image server error (${res.status}): ${detail}`);
    }
    const item = data?.data?.[0];
    const src = item?.b64_json || item?.url;
    if (!src) throw new Error('Image server returned an unexpected response (no data[0].b64_json or url).');
    const blob = await urlOrB64ToBlob(src);
    const out = await toJpeg(blob, SIZE[kind] || SIZE.painting);
    const secs = (performance.now() - t0) / 1000;
    window.tablefolkDiag?.note?.('paint', `painted "${fullPrompt.slice(0, 60)}" in ${secs.toFixed(1)} s (OpenAI API${cfg.model ? ' · ' + cfg.model : ''})`);
    return out;
  }

  // ---- Automatic1111 / Forge / Draw Things POST /sdapi/v1/txt2img ----
  async function paintA1111(fullPrompt, kind, cfg, onStatus) {
    let base = String(cfg.baseURL || '').trim().replace(/\/+$/, '');
    if (!base) throw new Error('Set an A1111 / Forge / Draw Things server address first.');
    base = base.replace(/\/sdapi\/v1\/txt2img$/i, '').replace(/\/sdapi\/v1$/i, '');
    const endpoint = base + '/sdapi/v1/txt2img';
    const [gw, gh] = GEN_SIZE[kind] || GEN_SIZE.painting;
    const body = {
      prompt: fullPrompt,
      negative_prompt: NEGATIVE,
      width: gw,
      height: gh,
      steps: cfg.steps || 20,
      batch_size: 1,
      n_iter: 1,
    };
    if (cfg.model) body.override_settings = { sd_model_checkpoint: cfg.model };
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
    const t0 = performance.now();
    onStatus(`painting via Forge / A1111…`);
    let res;
    try {
      res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (e) { throw friendlyFetchError(e, 'Forge / A1111 server', endpoint); }
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    if (!res.ok) {
      const detail = data?.detail || data?.error || text.slice(0, 200) || `HTTP ${res.status}`;
      throw new Error(`Forge / A1111 error (${res.status}): ${detail}`);
    }
    const img = data?.images?.[0];
    if (!img) throw new Error('Forge / A1111 returned no image in images[0].');
    const blob = await urlOrB64ToBlob(img);
    const out = await toJpeg(blob, SIZE[kind] || SIZE.painting);
    const secs = (performance.now() - t0) / 1000;
    window.tablefolkDiag?.note?.('paint', `painted "${fullPrompt.slice(0, 60)}" in ${secs.toFixed(1)} s (A1111/Forge${cfg.model ? ' · ' + cfg.model : ''})`);
    return out;
  }

  // ---- OpenRouter POST /v1/chat/completions with modalities: ['image', 'text'] ----
  async function paintOpenRouter(fullPrompt, kind, cfg, onStatus) {
    const apiKey = cfg.apiKey || window.tfOwnModel?.get?.('openrouter')?.apiKey || '';
    if (!apiKey) throw new Error('Sign in with OpenRouter or paste an OpenRouter key to paint with OpenRouter.');
    const model = cfg.model || DEFAULT_OR_MODEL;
    const endpoint = OPENROUTER_URL + '/chat/completions';
    const [w, h] = SIZE[kind] || SIZE.painting;
    const aspect = h > w ? 'portrait' : w > h ? 'landscape' : 'square';
    const body = {
      model,
      modalities: ['image', 'text'],
      messages: [{ role: 'user', content: `Generate a ${aspect} illustration with no text or words: ${fullPrompt}` }],
    };
    const t0 = performance.now();
    onStatus(`painting via OpenRouter (${model.split('/').pop()})…`);
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': location.origin,
          'X-Title': 'Tablefolk',
        },
        body: JSON.stringify(body),
      });
    } catch (e) { throw friendlyFetchError(e, 'OpenRouter', endpoint); }
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    if (!res.ok) {
      const detail = data?.error?.message || data?.message || text.slice(0, 200) || `HTTP ${res.status}`;
      throw new Error(`OpenRouter error (${res.status}): ${detail}`);
    }
    const msg = data?.choices?.[0]?.message || {};
    let src = msg.images?.[0]?.image_url?.url || msg.images?.[0]?.url || msg.images?.[0]?.b64_json || '';
    if (!src && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        const u = part?.image_url?.url || part?.url || part?.b64_json;
        if (u) { src = u; break; }
      }
    }
    if (!src && typeof msg.content === 'string') {
      const m = msg.content.match(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/);
      if (m) src = m[0];
    }
    if (!src) throw new Error(`OpenRouter model "${model}" returned no image. Make sure it supports image output.`);
    const blob = await urlOrB64ToBlob(src);
    const out = await toJpeg(blob, SIZE[kind] || SIZE.painting);
    const secs = (performance.now() - t0) / 1000;
    window.tablefolkDiag?.note?.('paint', `painted "${fullPrompt.slice(0, 60)}" in ${secs.toFixed(1)} s (OpenRouter · ${model})`);
    return out;
  }

  // ---- Auto-detect local image servers (A1111 / Forge / Draw Things & OpenAI-compatible) ----
  async function probeWithTimeout(url, headers = {}, ms = 2200) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { headers, signal: ctl.signal });
      clearTimeout(timer);
      return r;
    } catch (e) {
      clearTimeout(timer);
      throw e;
    }
  }
  async function probeA1111(base, apiKey) {
    const clean = String(base || '').trim().replace(/\/+$/, '').replace(/\/sdapi\/v1.*$/i, '');
    if (!clean) return null;
    const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    try {
      const r = await probeWithTimeout(clean + '/sdapi/v1/sd-models', headers);
      if (!r.ok) return null;
      const arr = await r.json();
      if (!Array.isArray(arr)) return null;
      const models = arr.map(m => m.title || m.model_name || m.name).filter(Boolean);
      const srv = r.headers.get('server') || '';
      const port = (clean.match(/:(\d+)/) || [])[1];
      const label = /draw\s*things/i.test(srv) || port === '3000' ? 'Draw Things / A1111 API' : 'Forge / Automatic1111';
      return { provider: 'a1111', baseURL: clean, label, models };
    } catch { return null; }
  }
  async function probeOpenAI(base, apiKey, explicit = false) {
    let clean = String(base || '').trim().replace(/\/+$/, '').replace(/\/images\/generations$/i, '');
    if (!clean) return null;
    if (!/\/v\d+$/i.test(clean)) clean += '/v1';
    const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    try {
      const r = await probeWithTimeout(clean + '/models', headers);
      if (!r.ok) return null;
      const data = await r.json();
      const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
      const models = list.map(m => m.id || m.name).filter(Boolean);
      const srv = (r.headers.get('server') || r.headers.get('x-powered-by') || '').trim();
      const owned = list.map(m => m.owned_by || '').join(' ');
      const looksImage = explicit
        || /sd-server|stable-diffusion|localai|litellm|comfy|diffus/i.test(srv + ' ' + owned)
        || models.some(m => /\b(bonsai|flux|sdxl|sd3|sd-?1\.5|stable-diffusion|dall-e|gpt-image|qwen-image|hidream|z-image|chroma|illustrious|pony)\b/i.test(m));
      if (!looksImage) return null;
      const label = srv ? `OpenAI API (${srv})` : /sd-server|stable-diffusion/i.test(owned) ? 'sd-server (OpenAI API)' : 'OpenAI-compatible image API';
      return { provider: 'openai', baseURL: clean, label, models };
    } catch { return null; }
  }
  // The models for the builder's Pictures dropdown: one server's (a1111 /sdapi/v1/sd-models,
  // OpenAI-style /v1/models), or OpenRouter's that make images, newest first (its public /models)
  async function listModels(provider, baseURL = '', apiKey = '') {
    if (provider === 'openrouter') {
      const r = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      return (j.data || []).filter(m => m.id && (m.architecture?.output_modalities || []).includes('image'))
        .sort((a, b) => (b.created || 0) - (a.created || 0)).map(m => m.id);
    }
    const r = provider === 'a1111' ? await probeA1111(baseURL, apiKey) : provider === 'openai' ? await probeOpenAI(baseURL, apiKey, true) : null;
    return r?.models || [];
  }
  async function detect({ url = '', apiKey = '' } = {}) {
    const probes = [];
    const seen = new Set();
    const addA1111 = (u) => { const k = 'a:' + u.replace(/\/+$/, ''); if (!seen.has(k)) { seen.add(k); probes.push(probeA1111(u, apiKey)); } };
    const addOpenAI = (u, exp) => { const k = 'o:' + u.replace(/\/+$/, ''); if (!seen.has(k)) { seen.add(k); probes.push(probeOpenAI(u, apiKey, exp)); } };
    const trimmed = String(url || '').trim();
    if (/^https?:\/\//i.test(trimmed)) {
      addA1111(trimmed);
      addOpenAI(trimmed, true);
    }
    // Common local image server ports: Forge/A1111 (7860, 7861), Draw Things (3000), sd-server/LocalAI (8080, 8081)
    for (const u of ['http://127.0.0.1:7860', 'http://127.0.0.1:7861', 'http://127.0.0.1:3000']) addA1111(u);
    for (const u of ['http://127.0.0.1:8080/v1', 'http://127.0.0.1:8081/v1']) addOpenAI(u, false);
    const results = (await Promise.all(probes)).filter(Boolean);
    return { results };
  }

  async function paint(prompt, { kind = 'painting', onStatus = () => {}, seed } = {}) {
    prompt = String(prompt || '').trim(); if (!prompt) throw new Error('nothing to paint');
    // the kind first: tiny-sd heeds the front of a prompt most (the AI's prompts and the editor's alike)
    if (kind === 'painting' && !/painting/i.test(prompt)) prompt = 'painting ' + prompt;
    if (kind === 'tapestry' && !/tapestry/i.test(prompt)) prompt = 'woven tapestry ' + prompt;
    if (kind === 'texture' && !/^seamless/i.test(prompt)) prompt = 'seamless texture, ' + prompt;
    if (/^(painting|woven tapestry)\s*$/i.test(prompt)) throw new Error('write what it shows first');

    const cfg = getConfig();
    const fullPrompt = prompt + (STYLE[kind] || STYLE.painting);
    if (cfg.provider === 'openai') return await paintOpenAI(fullPrompt, kind, cfg, onStatus);
    if (cfg.provider === 'a1111') return await paintA1111(fullPrompt, kind, cfg, onStatus);
    if (cfg.provider === 'openrouter') return await paintOpenRouter(fullPrompt, kind, cfg, onStatus);

    if (!(await consent())) throw new Error('the painter was not downloaded');
    clearTimeout(idleTimer);
    // Free any book-indexing embedder (EmbeddingGemma holds ~0.6-1.5 GB VRAM for 60s after indexing)
    // and any in-browser builder LLM before allocating tiny-sd on WebGPU.
    let freedAny = false;
    try { if (window.tablefolkBooks?.unloadEmbedder) { window.tablefolkBooks.unloadEmbedder(); freedAny = true; } } catch {}
    try { if (await window.tfWorldgen?.freeForBooks?.()) freedAny = true; } catch {}
    if (freedAny && !painter) await new Promise(r => setTimeout(r, 200));
    let p = await getPainter(onStatus);
    let retriedTiny = false;
    try { for (;;) {
      try {
        onStatus(`painting with ${p.label}…`);
        const r = await p.paint(fullPrompt, { negative: NEGATIVE, seed, onStep: (d, t) => onStatus(`painting ${d}/${t}`) });
        const url = await toJpeg(r.blob, SIZE[kind] || SIZE.painting);
        URL.revokeObjectURL(r.url);
        window.tablefolkDiag?.note?.('paint', `painted "${prompt.slice(0, 60)}" in ${r.seconds.toFixed(1)} s (${r.model})`);
        // If we had to fall back to Chitra, don't keep Chitra cached — let the next paint try tiny-sd fresh
        if (p.model !== 'tiny-sd') { try { p.unload(); } catch {} painter = null; loading = null; }
        return url;
      } catch (e) {
        if (p.cpu || !/webgpu|buffer|OrtRun|memory|adapter|device/i.test(e.message)) throw e;
        // First try a fresh tiny-sd worker (frees any stale GPU buffers) before ever falling back to Chitra Tiny
        if (p.model === 'tiny-sd' && !retriedTiny) {
          retriedTiny = true;
          onStatus('restarting tiny-sd to clear GPU memory…');
          try { p.unload(); } catch {} painter = null; loading = null;
          p = await getPainter(onStatus, { model: 'tiny-sd' });
          continue;
        }
        const next = p.model === 'tiny-sd' ? { model: 'chitra' } : { model: 'chitra', cpu: true };
        onStatus(`${p.label} ran out of graphics memory: trying ${next.cpu ? 'the processor' : 'Chitra Tiny'}`);
        try { p.unload(); } catch {} painter = null; loading = null;
        p = await getPainter(onStatus, next);
      }
    } } finally { idleSoon(); }
  }
  const fromFile = (file, { kind = 'painting' } = {}) => toJpeg(file, SIZE[kind] || SIZE.painting);

  window.tfPaint = { paint, fromFile, agreed, unload, SIZE, getConfig, setConfig, detect, listModels, OPENROUTER_MODELS, SD_SERVER_CMD, SD_SERVER_NATIVE_CMD };
})();
