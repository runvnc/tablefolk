// Dedicated Worker hosting the LiteRT-LM (Gemma 4 E2B) engine.
// Everything that used to run on the main thread in model-loader-litert.js /
// gpt-runner-litert.js now lives here: WASM instantiation, the engine's own
// WebGPU device, OPFS model caching, and conversation/KV-cache state. The
// library (@litert-lm/core) never used a Worker itself - it was profiled
// running single-threaded (engine.setSingleThreadedExecution(true)) directly
// on the main thread, sharing the same thread and GPU queue as Babylon's
// renderer.
//
// This is deliberately a CLASSIC worker (model-loader-litert.js constructs it
// without {type:'module'}), not a module worker, and the library is loaded
// via dynamic import() below rather than a static top-level import. The
// library's own WASM glue loader branches on `typeof importScripts ===
// 'function'` to decide how to fetch its Emscripten-generated glue script -
// that property exists but throws ("Module scripts don't support
// importScripts()") inside a module worker, so a module worker breaks it. A
// classic worker's importScripts really does work, which is what the library
// expects; dynamic import() is valid in classic scripts too, so we don't lose
// anything by not being a module worker.
// The library: 0.19.0 (released 2026-10-30) for every model. The text models
// ran on 0.14.0 before; the vision model, Bonsai and MiniCPM5 needed the 0.19
// nightlies (0.14-0.18 had no vision in JS, couldn't stream the
// prefill/decode bundles, or read MiniCPM5's content-parts template). A
// model may still pin its own with `lib`.
const LIB = '0.19.0';
const libs = new Map();
const libFor = ver => { if (!libs.has(ver)) libs.set(ver, import(`https://cdn.jsdelivr.net/npm/@litert-lm/core@${ver}/+esm`)); return libs.get(ver); };
let libVersion = null;
const engineLibReady = Promise.resolve();

// sha256: set only where the mirror's copy (modelUrl) and fallbackUrl, pinned to a revision,
// are known to hold the same bytes, the whole file hashed. Such a download may go on from the
// other source in the middle (@tablefolk/models download.js), and a part kept from one source
// is continued from the other. The same size is no proof: Hugging Face's E4B "web" and "gpu"
// files both have 2,969,059,328 bytes.
const MODEL_CONFIG = {
  'gemma4-e2b-litert': {
    label: 'Gemma 4 E2B (LiteRT-LM)',
    // Mirrored on our R2 bucket: the same bytes as the pinned Hugging Face revision
    // (proved 2026-12-19, see sha256 above).
    modelUrl: 'https://geebr-models.mindroot.io/gemma-4-E2B-it-web.litertlm',
    fallbackUrl: 'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/73d35ec36cf24347ab4eec1a46f0aafbb9c3a89d/gemma-4-E2B-it-web.litertlm',
    sha256: '3a08e8d94e23b814ae5414469c370c503813949acb8ceaa17e4ebf8a35af35b5',
    // the mirror also has it cut up, <modelUrl>.p000 ... .p007 (tools/r2-copy/split.mjs; the
    // joined pieces have this sha256): Cloudflare caches files of 512 MB at most
    pieces: { size: 2008432640, partSize: 268435456 },
    vram: '~0.8GB in-memory (PLE memory-mapped)',
  },
  // Gemma 4 E2B with sight: the full multimodal file (the web builds above
  // are text-only), 2.6 GB, its vision encoder run by the LiteRT-LM nightly.
  // Characters' look() sends what they see (tablefolkVision, world-integration.js).
  'gemma4-e2b-vision': {
    label: 'Gemma 4 E2B with sight (LiteRT-LM)',
    // Mirrored on R2: the same bytes as the pinned revision (proved 2026-12-19). Hugging Face's
    // main has another file under this name since 2026-12-14 (2,481,831,936 bytes, not 2,588,147,712).
    modelUrl: 'https://geebr-models.mindroot.io/gemma-4-E2B-it.litertlm',
    fallbackUrl: 'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/6e5c4f1e395deb959c494953478fa5cec4b8008f/gemma-4-E2B-it.litertlm',
    sha256: '181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c',
    vram: '~1.8 GB',
    lib: '0.19.0-nightly.20261023',   // the build it was tested with; 0.19.0 stable not tried with it yet
    vision: true,
  },
  // Gemma 4 E4B and 12B with sight: the full multimodal files (vision on the
  // GPU like the E2B's). Not mirrored on R2 yet: Hugging Face only.
  // Pinned: Hugging Face's main has another E4B file under this name since 2026-12-14 (3,486,040,064
  // bytes, not 3,659,530,240), not tried here yet.
  'gemma4-e4b-vision': {
    label: 'Gemma 4 E4B with sight (LiteRT-LM)',
    modelUrl: 'https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/28299f30ee4d43294517a4ac93abd6163412f07f/gemma-4-E4B-it.litertlm',
    fallbackUrl: 'https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/28299f30ee4d43294517a4ac93abd6163412f07f/gemma-4-E4B-it.litertlm',
    vram: '~3 GB',
    lib: '0.19.0-nightly.20261023',
    vision: true,
  },
  'gemma4-12b-vision': {
    label: 'Gemma 4 12B with sight (LiteRT-LM)',
    modelUrl: 'https://huggingface.co/litert-community/gemma-4-12B-it-litert-lm/resolve/605165c0f60f56592983fdf2a4a46af608ff37a0/gemma-4-12B-it.litertlm',
    fallbackUrl: 'https://huggingface.co/litert-community/gemma-4-12B-it-litert-lm/resolve/605165c0f60f56592983fdf2a4a46af608ff37a0/gemma-4-12B-it.litertlm',
    vram: '~7 GB',
    lib: '0.19.0-nightly.20261023',
    vision: true,
  },
  'gemma4-e4b-litert': {
    label: 'Gemma 4 E4B (LiteRT-LM)',
    // Larger sibling (~3.0 GB web build), mirrored on R2 like E2B, from
    // litert-community/gemma-4-E4B-it-litert-lm on Hugging Face (sha256
    // 3904d826..., 2969059328 bytes). The copy was only spot-checked, never hashed
    // whole: no sha256 here, so its download does not change source midway.
    modelUrl: 'https://geebr-models.mindroot.io/gemma-4-E4B-it-web.litertlm',
    fallbackUrl: 'https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/4f479a5ff97de64f5c1711ec439a2cb89e6a8fb4/gemma-4-E4B-it-web.litertlm',
    vram: 'larger; PLE memory-mapped',
  },
  // NVIDIA Nemotron 3.5 Bolt E4B (Gemma 4 E4B post-trained by NVIDIA): the
  // same architecture, so it is converted with litert-torch
  // (tools/convert-litertlm.sh) and mirrored on R2 once converted; it takes
  // the place of the Gemma E4B in the picker (agent-brain.js).
  // litert-community's web build (Apache-2.0, 2026-11-11; LiteRT-LM 0.17+): 5.57 GB,
  // for graphics cards with 10 GB or more. Not mirrored on R2 yet.
  'gemma4-12b-litert': {
    label: 'Gemma 4 12B (LiteRT-LM)',
    modelUrl: 'https://huggingface.co/litert-community/gemma-4-12B-it-litert-lm/resolve/605165c0f60f56592983fdf2a4a46af608ff37a0/gemma-4-12B-it-web.litertlm',
    fallbackUrl: 'https://huggingface.co/litert-community/gemma-4-12B-it-litert-lm/resolve/605165c0f60f56592983fdf2a4a46af608ff37a0/gemma-4-12B-it-web.litertlm',
    vram: '~6-7 GB',
  },
  'nemotron-bolt-e4b-litert': {
    label: 'Nemotron 3.5 Bolt E4B (LiteRT-LM)',
    modelUrl: 'https://geebr-models.mindroot.io/nemotron-3.5-bolt-e4b-web.litertlm',
    vram: 'larger; PLE memory-mapped',
  },
  // (Pinned: these names were removed from main on 2026-11-09, and main's later files have another chat template.)
  // Prism ML's ternary (INT2) Bonsai, as LiteRT-LM bundles
  // (litert-community/Ternary-Bonsai-*): Qwen3 chat template inside.
  'bonsai-1.7b-litert': {
    label: 'Ternary Bonsai 1.7B (LiteRT-LM)',
    modelUrl: 'https://huggingface.co/litert-community/Ternary-Bonsai-1.7B/resolve/9fd8eb3e90f6ed7ab08889d33c02c5b6513cecfa/bonsai-1.7b-int2pc-32k-crashfix.litertlm',   // not mirrored on R2 yet
    vram: '~1 GB',
    lib: '0.19.0',   // the 0.14 web engine can't stream these (tf_lite_prefill_decode) bundles
    plainContent: true,
  },
  // OpenBMB's MiniCPM5-2B (2.5B dense, Apache-2.0, Sep 2026): mlboydaisuke's
  // int4 LiteRT-LM bundle (1.55 GB; the 2026-10-13 re-pack with LiteRT-LM's
  // own minicpm5 template, which needs the 0.18+ library; answers directly
  // unless asked to think). Smaller than Gemma E2B, to leave room for Breeze.
  'minicpm5-2b-litert': {
    label: 'MiniCPM5 2B (LiteRT-LM, int4)',
    modelUrl: 'https://huggingface.co/mlboydaisuke/MiniCPM5-2B-LiteRT/resolve/3a698cbe845b3cce16cb5e68cefc27795c401b2b/MiniCPM5-2B_int4.litertlm',   // not mirrored on R2 yet
    vram: '~1.6 GB',
    lib: '0.19.0-nightly.20261024',   // 0.19.0 stable made it speak random tokens and <s><s><s> (2026-10-30); this nightly works
  },
  // KRAFTON's Raon-1 nano (3.2B dense, 1.6B of it a per-layer embedding
  // table; gated delta-rule linear attention + MLA; Korean and English;
  // Apache-2.0): their own 4-bit bundle, 1.82 GB, built for a 4,096-token
  // context and answering without thinking. Mirrored on R2 (same bytes, sha256
  // 8f8ab92b..., copied by tools/r2-copy 2026-11-21) at the pinned Hugging Face
  // revision; Hugging Face is the fallback.
  // maxTokens: the engine's window (the bundle's own; 8192 is the default);
  // charBudget: system + history + the new prompt + room for the answer, in
  // characters (prefaceMessages), so a turn fits that window.
  'raon1-nano-litert': {
    label: 'Raon-1 nano (LiteRT-LM)',
    modelUrl: 'https://geebr-models.mindroot.io/litert/hf/KRAFTON/Raon-1-nano-litert-lm/resolve/54312d339f6ed417257a166055fcb130a6dbf80e/model.litertlm',
    fallbackUrl: 'https://huggingface.co/KRAFTON/Raon-1-nano-litert-lm/resolve/54312d339f6ed417257a166055fcb130a6dbf80e/model.litertlm',
    sha256: '8f8ab92bc22d6341566beef295571eb06fbacbb6078a22167a7620dac224c836',
    vram: '~2 GB',
    maxTokens: 4096,
    charBudget: 10500,
  },
  'bonsai-8b-litert': {
    label: 'Ternary Bonsai 8B (LiteRT-LM)',
    modelUrl: 'https://huggingface.co/litert-community/Ternary-Bonsai-8B/resolve/a6d30d2afb7b494d5a69113dd85d32da8370fa1d/bonsai-8b-int2pc-32k-crashfix.litertlm',   // not mirrored on R2 yet
    vram: '~3 GB',
    lib: '0.19.0',   // the 0.14 web engine can't stream these (tf_lite_prefill_decode) bundles
    plainContent: true,
  },
};

let engine = null, engineVision = false;
let currentModel = null;
let loading = false;

// ---- OPFS cache helpers (identical to the old main-thread versions; OPFS
// and fetch() both work the same way, and access handles are actually
// faster, from inside a Worker). ----
async function getCachedModelFile(modelKey) {
  try {
    const root = await navigator.storage.getDirectory();
    const fileHandle = await root.getFileHandle(`litert-${modelKey}.litertlm`);
    const file = await fileHandle.getFile();
    if (!file.size) {
      await root.removeEntry(`litert-${modelKey}.litertlm`);
      return null;
    }
    return file;
  } catch {
    return null;
  }
}

function formatBytes(bytes) {
  const gib = bytes / (1024 ** 3);
  if (gib >= 1) return `${gib.toFixed(2)} GB`;
  return `${(bytes / (1024 ** 2)).toFixed(0)} MB`;
}

// Model download: @tablefolk/models download.js (resumed after a reload or a crash, and, with
// two sources, continued from the other one when the one in use crawls). Chrome multiplexes
// every request to one host over a single HTTP/2 connection, and one connection to R2 tops
// out around 40 MB/s, so parallel Range requests to the same host are no faster (measured:
// slower). The bucket is therefore also served from extra hostnames (MODEL_MIRRORS); each
// gets its own connection (Chrome does not coalesce them), and one lane per host pulled
// ~95 MB/s against ~40 from a single host. Lanes take 64 MB pieces from a shared queue and
// write them at their offsets through a sync access handle (the async createWritable()
// capped the download near 34 MB/s; it remains the fallback where sync handles are
// unavailable). A single-range Range header is CORS-safelisted, so there is no preflight.
const MODEL_MIRRORS = {
  'geebr-models.mindroot.io': ['geebr-models.mindroot.io', 'geebr-models-2.mindroot.io', 'geebr-models-3.mindroot.io', 'geebr-models-4.mindroot.io'],
};

function mirrorUrls(modelUrl) {
  const url = new URL(modelUrl);
  return (MODEL_MIRRORS[url.host] || [url.host]).map((host) => { url.host = host; return url.href; });
}

// download.js by the URL the page sent (litert.js); without one, next to this worker's library
let downloadLib = null;
const downloadModule = () => import(downloadLib || new URL('../../models/download.js', self.location.href).href);

// A file's sources: on the mirror its pieces first (cacheable), then the whole file; of one
// place, so that they are never compared for speed, only one tried after the other failed.
function sourcesFor(modelKey, url, sha256) {
  const cfg = MODEL_CONFIG[modelKey], whole = { url, urls: mirrorUrls(url), place: new URL(url).host };
  return sha256 && cfg?.pieces && url === cfg.modelUrl ? [{ ...whole, pieces: cfg.pieces }, whole] : [whole];
}

// urls: where from, best first (more than one only with a sha256). Each progress report names
// the URL in use: litert.js words it with the source and a smoothed speed (@tablefolk/models).
async function downloadModelToOPFS(modelKey, urls, sha256, onProgress) {
  const { downloadResumable, opfsStore } = await downloadModule();
  const store = opfsStore(`litert-${modelKey}.litertlm`);
  let lastReport = 0;
  const { total } = await downloadResumable({
    sources: urls.flatMap(url => sourcesFor(modelKey, url, sha256)),
    id: sha256 ? 'sha256:' + sha256 : null,
    store,
    onProgress: ({ loaded, total, url, force }) => {
      const now = performance.now();
      if (!force && now - lastReport < 150 && loaded !== total) return;
      lastReport = now;
      onProgress({
        phase: 'download', url, newSource: force, receivedBytes: loaded, totalBytes: total || null,
        ...(total ? { percent: Math.min(100, loaded / total * 100) } : {}),
        text: total ? `Downloading model: ${(loaded / total * 100).toFixed(1)}% · ${formatBytes(loaded)} / ${formatBytes(total)}` : `Downloading model: ${formatBytes(loaded)} received`,
      });
    },
    onSwitch: switched => onProgress({ phase: 'download', switched }),
    onResume: resumed => onProgress({ phase: 'download', resumed }),
  });
  const file = await store.finish();
  onProgress({ phase: 'download', percent: 100, text: `Download complete · ${formatBytes(total)} cached on this device` });
  return file;
}

// ---- conversations ----
// The LiteRT-LM web engine keeps ONE working KV cache. Two live conversations
// used alternately corrupt each other. Measured in the test browser: agent A
// told a secret number forgot it as soon as agent B spoke in between (and
// remembered it when nobody did), and a shopkeeper degenerated into
// mixed-language prose once a second conversation interleaved. Several characters
// taking turns, thinking turns and console llm() calls all interleave.
//
// So exactly one conversation is live at a time. The worker keeps every
// conversation's text history itself; when a different one is needed it
// disposes the live one and rebuilds the new one from that history (paying a
// re-prefill on every switch of speaker, but staying correct). All generate
// requests also run strictly one at a time (see serialize()).
const histories = new Map();          // key -> {agentId, system, messages:[{role,content}]}
const MAX_HISTORY_MESSAGES = 24;      // kept per conversation for rebuilds
const MAX_TURNS_PER_CONVERSATION = 12;
let live = null;                      // {key, conv, turns}
let lastDispose = Promise.resolve();

function hashSystemPrompt(text) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = ((h << 5) - h + text.charCodeAt(i)) | 0;
  return String(h);
}

async function disposeConversation(conv) {
  if (!conv) return;
  for (const method of ['delete', 'dispose', 'close']) {
    try {
      if (typeof conv[method] === 'function') { await conv[method](); return; }
    } catch (error) {
      console.warn('[litert-worker] conversation disposal failed', error);
      return;
    }
  }
}
function dropLive() {
  if (!live) return lastDispose;
  const conv = live.conv; live = null;
  lastDispose = lastDispose.then(() => disposeConversation(conv));
  return lastDispose;
}

function clearConversations(agentId = null) {
  for (const [key, h] of [...histories]) {
    if (agentId === null || h.agentId === String(agentId)) histories.delete(key);
  }
  if (live && (agentId === null || !histories.has(live.key))) dropLive();
}

// History as a preface: bounded, and opening with a user turn (Gemma expects it).
// The engine holds 8192 tokens (maxNumTokens). Each turn's prompt is long
// (what the character sees, its mind, the rules), so a few turns of history
// filled it ("Input token ids are too long: 8302 >= 8192") and every turn after
// failed. History is kept to a budget in characters (about 3 to a token),
// leaving room for the new prompt and the answer.
const CHAR_BUDGET = 19000;
// a model with a smaller window has its own (MODEL_CONFIG charBudget)
const charBudget = () => MODEL_CONFIG[currentModel]?.charBudget || CHAR_BUDGET;
// how often history had to be cut to fit (debugLastPrompt reports it)
const budgetStats = { prefaces: 0, trimmed: 0, dropped: 0, slim: 0, overflow: 0 };
const sizeOf = list => list.reduce((n, m) => n + String(m.content || '').length, 0);
function prefaceMessages(system, messages, reserve = 0) {
  const hist = messages.slice(-MAX_HISTORY_MESSAGES).filter(m => m.role === 'user' || m.role === 'assistant')
    .map(m => ({ role: m.role, content: String(m.content || '') }));
  const before = hist.length;
  while (hist.length && String(system || '').length + sizeOf(hist) + reserve > charBudget()) hist.shift();
  while (hist.length && hist[0].role !== 'user') hist.shift();
  budgetStats.prefaces++;
  if (hist.length < before) { budgetStats.trimmed++; budgetStats.dropped += before - hist.length; }
  return [...(system ? [{ role: 'system', content: system }] : []), ...hist];
}

// The live conversation for key, rebuilt from history if another one was live.
// A model with recommended sampling (the brain's sampling.js: Gemma 4 and
// MiniCPM5 want temperature 1.0, top-p 0.95) gets it set on the conversation
// (type 2: top-p with a top-k cap of at most 64: at 256 MiniCPM5 spoke
// random tokens on the GPU sampler, 2026-10-30), not
// the bundle's defaults. The vision model's own defaults ran hot (garbled
// lines: "I't", "you's"): without a recommendation it gets the game's
// temperature and top-p 0.95, top-k 64; other models keep the bundle's.
const samplerFor = s => (s?.recommended || engineVision) ? { sessionConfig: { samplerParams: { type: 2, p: s?.top_p ?? .95, k: Math.min(64, s?.top_k ?? 64), temperature: Number.isFinite(+s?.temperature) ? Math.max(.05, +s.temperature) : .5 } } } : {};
// maxOut: the most tokens an answer may have (the caller's max_tokens, set on the conversation as the
// library's maxOutputTokens): unset, a pick that asked for 4 could write on to the end of the window
// (minutes on Gemma E2B) while the game's queue gave it up and the next call waited behind it in here.
// A live conversation is used again only with the same cap.
async function liveConversation(key, agentId, system, historyOverride = null, sampling, reserve = 0, slim = false, maxOut = 0) {
  if (live && live.key === key && live.maxOut === maxOut && live.turns < MAX_TURNS_PER_CONVERSATION && !historyOverride && !slim && live.chars + reserve < charBudget()) {
    live.turns += 1; live.chars += reserve;
    return live.conv;
  }
  await dropLive();
  let h = histories.get(key);
  if (!h) { h = { agentId: String(agentId || 'default'), system, messages: [] }; histories.set(key, h); }
  const preface = prefaceMessages(system, slim ? [] : (historyOverride || h.messages), reserve);
  const sessionConfig = { ...(samplerFor(sampling).sessionConfig || {}), ...(maxOut > 0 ? { maxOutputTokens: maxOut } : {}) };
  const conv = await engine.createConversation({ preface: { messages: preface }, ...(Object.keys(sessionConfig).length ? { sessionConfig } : {}) });
  live = { key, conv, turns: 1, chars: sizeOf(preface) + reserve, maxOut };
  return conv;
}

// One generate at a time: overlapping sends on the shared engine stalled for
// minutes in testing.
let queue = Promise.resolve();
// The generation being written ({ key, conv, cancelled, stop }) and the ones cancelled while they
// waited (keys: page tag + request id). The page cancels a call it gave up on (litert.js call(), signal).
let running = null;
const cancelledEarly = new Set();
const cancelledError = () => Object.assign(new Error('cancelled: the page gave this call up'), { cancelled: true });
function serialize(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

// Gemma 4 thinking output is "<|channel>thought\n...reasoning...<channel|>answer"
// (note the asymmetric bars). LiteRT-LM normally parses that channel into
// message.channels and leaves only the answer in content, but if the markers
// reach the text (or generation stops mid-thought) split them out here.
// Returns { text, thinking }.
function splitThinking(text) {
  let thinking = '';
  const keep = (_, t) => { thinking += (thinking ? '\n' : '') + String(t || '').trim(); return ''; };
  text = String(text || '')
    .replace(/<\|channel\|?>\s*thought\b([\s\S]*?)<\|?channel\|>/gi, keep)
    .replace(/<\|channel\|?>\s*thought\b([\s\S]*)$/i, keep)      // unterminated: still thinking
    .replace(/<think(?:ing)?>([\s\S]*?)<\/think(?:ing)?>/gi, keep)
    .replace(/<\|think\|>([\s\S]*?)<\/think>/gi, keep)
    .replace(/<\/?think(?:ing)?>/gi, '')
    .replace(/<\/?\|think\|>/gi, '')
    .replace(/<\|?channel\|?>/gi, '')
    .trimStart();
  return { text, thinking };
}

// Text of a LiteRT-LM Message: content is either a string or content parts.
function messageText(msg) {
  const c = msg?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(p => p?.text ?? p?.content ?? '').join('');
  return '';
}
// Any channel text (e.g. channels.thought) carried separately from content.
function messageChannels(msg) {
  const ch = msg?.channels;
  return ch && typeof ch === 'object' ? Object.values(ch).filter(Boolean).join('\n') : '';
}

async function generateText(messages, opts, onToken) {
  const systemMessages = messages.filter(m => m.role === 'system');
  let systemContent = systemMessages.map(m => m.content).join('\n\n');
  const thinking = !!opts.extra_body?.enable_thinking;
  if (thinking) systemContent = '<|think|>' + (systemContent || '');
  const chatMessages = messages.filter(m => m.role !== 'system');
  // Send everything the game added since this character's last reply, not
  // just the last message: action results, other characters' actions and
  // feedback notes sit between them and were silently dropped before (the
  // conversation only ever saw the final prompt).
  let lastAssistant = -1;
  for (let i = chatMessages.length - 1; i >= 0; i--) if (chatMessages[i].role === 'assistant') { lastAssistant = i; break; }
  const fresh = chatMessages.slice(lastAssistant + 1).filter(m => m.role === 'user');
  const promptText = (fresh.length ? fresh : chatMessages.slice(-1)).map(m => String(m.content || '')).join('\n\n');
  // what the history keeps of this turn: a message's historyText when it has one (the game's books
  // put a short note there in place of the passages they added), else what was sent
  const keepText = (fresh.length ? fresh : chatMessages.slice(-1)).map(m => String(m.historyText ?? m.content ?? '')).join('\n\n');
  if (keepText !== promptText) opts = { ...opts, _keepText: keepText };
  try {
    return await runTurn(systemContent, chatMessages, promptText, opts, onToken, thinking);
  } catch (err) {
    // cancelled by the page: its conversation is dropped (it stopped mid-answer), no second try
    if (err?.cancelled || running?.cancelled) { await dropLive(); throw err?.cancelled ? err : cancelledError(); }
    // A conversation that errored is unusable; retry once on a rebuilt one.
    console.warn('[litert-worker] generation failed, retrying on a rebuilt conversation', err);
    await dropLive();
    // too long even so: once more with no history at all
    if (/too long/i.test(err?.message || '')) { budgetStats.overflow++; budgetStats.slim++; }
    return await runTurn(systemContent, chatMessages, promptText, /too long/i.test(err?.message || '') ? { ...opts, _slim: true } : opts, onToken, thinking);
  }
}

// Normal turns continue the agent's own conversation (its history lives in
// this worker). Thinking turns are rebuilt from the game's chat history, which
// never contains thoughts, and dropped afterwards so the thoughts don't stay in
// the KV cache.
async function runTurn(systemContent, chatMessages, promptText, opts, onToken, thinking) {
  const agentId = String(opts.agentId || 'default');
  const key = agentId + ':' + (thinking ? 'think:' : '') + hashSystemPrompt(systemContent || '');
  // room for the prompt and about 1000 characters of answer
  const maxOut = Math.max(0, Math.floor(+opts.max_tokens || 0));
  const conversation = await liveConversation(key, agentId, systemContent, thinking ? chatMessages.slice(0, -1) : null, { temperature: opts.temperature, top_p: opts.top_p, top_k: opts.top_k, recommended: opts.recommended }, promptText.length + 1000, !!opts._slim, maxOut);
  try {
    const out = await sendTurn(conversation, promptText, opts, onToken);
    if (!thinking) {
      const h = histories.get(key);
      if (h) {
        h.messages.push({ role: 'user', content: opts._keepText ?? promptText }, { role: 'assistant', content: out.text });
        if (h.messages.length > MAX_HISTORY_MESSAGES * 2) h.messages = h.messages.slice(-MAX_HISTORY_MESSAGES * 2);
      }
    }
    return out;
  } finally {
    if (thinking) { histories.delete(key); await dropLive(); }
  }
}

// Debug/test hook: exactly what the last turn sent (window.__tablefolkLiteRT.lastPrompt()).
let lastSent = null;
// Qwen-style chat templates (Bonsai) want string content; the library turns a
// bare string into a list of parts, which they can't add to a string.
const userMessage = text => MODEL_CONFIG[currentModel]?.plainContent ? { role: 'user', content: text } : text;
async function sendTurn(conversation, promptText, opts, onToken) {
  lastSent = { agentId: opts.agentId || 'default', thinking: !!opts.extra_body?.enable_thinking, promptText, at: Date.now(), model: currentModel, charBudget: charBudget(), budget: { ...budgetStats } };
  let fullText = '', channelText = '';
  console.log('[litert-worker] SENDING PROMPT TO LiteRT conversation', {
    agentId: opts.agentId || 'default', streaming: !!onToken, thinking: !!opts.extra_body?.enable_thinking, promptText,
  });

  // Always streamed (the page's onToken only when it asked): between chunks the worker reads the page's
  // messages, so a cancel stops it; and an answer is cut at max_tokens even if the library ignored the cap
  // (a chunk is a token or more: cap + 16 chunks is only a backstop)
  if (running) { if (running.cancelled) throw cancelledError(); running.conv = conversation; }
  const cap = Math.max(0, Math.floor(+opts.max_tokens || 0));
  let chunks = 0, cut = false;
  try {
    const reader = conversation.sendMessageStreaming(userMessage(promptText)).getReader();
    const stopped = new Promise(r => { if (running) running.stop = r; });
    try {
      for (;;) {
        const next = await Promise.race([reader.read(), stopped.then(() => ({ stopped: true }))]);
        if (next.stopped || running?.cancelled) throw cancelledError();
        if (next.done) break;
        const chunk = next.value;
        channelText += messageChannels(chunk);
        const text = messageText(chunk);
        if (text) fullText += text;
        // Show only the answer while streaming; a placeholder while thinking.
        if (onToken) { const visible = splitThinking(fullText).text; onToken(visible || ((channelText || /<\|channel/i.test(fullText)) ? '(thinking...)' : '')); }
        if (cap && ++chunks > cap + 16) { cut = true; break; }
      }
    } finally {
      // (a cancel or the cut: the library's stream cancel stops the generation in the engine)
      if (cut || running?.cancelled) { try { await reader.cancel(); } catch {} }
      else { try { reader.releaseLock(); } catch {} }
    }
    if (cut) { console.warn('[litert-worker] answer cut at', chunks, 'chunks (max_tokens', cap + ')'); await dropLive(); }
  } catch (err) {
    console.error('[litert-worker] ERROR FROM LiteRT conversation:', err);
    throw err;
  }

  // Out of graphics memory, the engine does not fail: its buffers are invalid
  // and every token is id 0, NUL characters (Raon-1 nano beside another page's
  // model on a 6 GB card, 2026-11-21). Say so instead of "speaking" them.
  if (/^\0+$/.test(fullText.trim())) throw new Error('the model wrote only NUL characters: the graphics card is probably out of memory');
  fullText = fullText.replace(/\0/g, '');
  console.log('[litert-worker] RAW LiteRT OUTPUT:', fullText);
  const { text, thinking } = splitThinking(fullText);
  const allThinking = [channelText.trim(), thinking].filter(Boolean).join('\n');
  if (allThinking) console.log('[litert-worker] THINKING:', allThinking);
  return { text, thinking: allThinking };
}

// ---- message protocol ----
// In:  {id, type:'load'|'unload'|'clearCache'|'hasCached'|'capabilityInfo'|'generate'|'clearConversations', ...payload}
// Out: {id, type:'progress'|'token', ...}  (0+ times)
//      {id, type:'result', data}            (exactly once, success)
//      {id, type:'error', message}          (exactly once, failure)
//
// Runs as a dedicated worker or as a shared one (model-loader-litert.js):
// shared, every page of the site talks to one engine, and Chrome keeps it
// 30 s after the last page goes (extendedLifetime), so a reload or the step
// from the world builder into the game finds the model still loaded. Each
// page's conversations are kept apart by a tag on their agent ids.
let pages = 0;
// Shared: pages hold a Web Lock (tablefolk-litert-page-*) while they use the
// engine. With none held for 2 minutes the model is unloaded and the worker
// ends, so a closed or frozen tab never keeps GBs of GPU memory for long.
// (Chrome itself may end the worker sooner, when the last page of the site
// closes: Chrome 155 did, within seconds.)
const IDLE_MS = 120000;
if (typeof SharedWorkerGlobalScope !== 'undefined' && self instanceof SharedWorkerGlobalScope && self.navigator?.locks) {
  let idleSince = null;
  setInterval(async () => {
    const held = ((await navigator.locks.query()).held || []).filter(l => String(l.name).startsWith('tablefolk-litert-page-')).length;
    if (held) { idleSince = null; return; }
    idleSince ??= Date.now();
    if (Date.now() - idleSince < IDLE_MS || loading) return;
    console.log('[litert-worker] no page for 2 minutes: unloading');
    clearConversations();
    if (engine) { try { engine.delete(); } catch {} }
    engine = null; currentModel = null;
    self.close();
  }, 5000);
}
self.onconnect = (ev) => {
  const port = ev.ports[0], tag = 'p' + (++pages) + ':';
  port.onmessage = (e) => handle({ data: tagged(e.data, tag) }, (msg) => port.postMessage(msg), tag);
  port.start?.();
};
function tagged(d, tag) {
  if (d?.type === 'generate') return { ...d, opts: { ...(d.opts || {}), agentId: tag + String(d.opts?.agentId || 'default') } };
  if (d?.type === 'clearConversations' && d.agentId != null) return { ...d, agentId: tag + d.agentId };
  return d;
}
self.onmessage = (e) => handle(e, (msg) => self.postMessage(msg), '');
async function handle(e, post, tag) {
  const { id, type } = e.data;
  const reply = (msg) => post({ id, ...msg });
  try {
    await engineLibReady;
    if (type === 'load') {
      const { modelKey } = e.data;
      const cfg = MODEL_CONFIG[modelKey];
      if (!cfg) throw new Error(`Unknown model: ${modelKey}`);
      if (engine && currentModel === modelKey) { reply({ type: 'result', data: { alreadyLoaded: true } }); return; }
      if (loading) { reply({ type: 'result', data: { busy: true } }); return; }
      // Switching models: conversations belong to the old engine.
      clearConversations(); await lastDispose;
      if (engine) { try { engine.delete(); } catch {} engine = null; }
      currentModel = null;
      loading = true;
      const onProgress = (p) => reply({ type: 'progress', data: p });
      try {
        onProgress('Loading LiteRT-LM...');
        onProgress(`Model: ${cfg.label}`);
        onProgress('Checking OPFS cache...');
        let modelFile = await getCachedModelFile(modelKey);
        if (modelFile) {
          onProgress({ phase: 'initialize', text: `Loading ${formatBytes(modelFile.size)} from device cache...` });
        } else {
          onProgress({ phase: 'download', text: 'Starting the model download...' });
          // a test or a self-hosted copy can name its own URL (localStorage tablefolk_model_url:<key>)
          // the R2 mirror only where the page allows it (tablefolk.world: @tablefolk/models
          // mirrorAllowed, sent as e.data.mirror); elsewhere Hugging Face (fallbackUrl).
          // A file only on the mirror (no fallbackUrl: our own conversions) comes from there.
          const viaMirror = e.data.mirror !== false || !cfg.fallbackUrl;
          const url = e.data.url || (viaMirror ? cfg.modelUrl : cfg.fallbackUrl), own = !!e.data.url;
          // the same bytes on both: the player's choice "Automatic" (e.data.source) may change
          // source in the middle; "mirror" or "Hugging Face" stays with it
          const both = !own && viaMirror && cfg.sha256 && cfg.fallbackUrl;
          downloadLib = e.data.downloader || downloadLib;
          try { modelFile = await downloadModelToOPFS(modelKey, both && e.data.source === 'auto' ? [url, cfg.fallbackUrl] : [url], own ? null : cfg.sha256, onProgress); }
          catch (err) {
            // the mirror failed: the fallback host (what is here is kept if it has the same bytes,
            // else it starts again). Not when the storage is the trouble, or both were tried.
            if (own || err?.busy || !cfg.fallbackUrl || !viaMirror || cfg.fallbackUrl === url || (both && e.data.source === 'auto')) throw err;
            console.warn('[litert-worker] mirror download failed, trying the fallback:', err?.message);
            onProgress({ phase: 'download', text: 'The mirror did not answer · downloading from Hugging Face...' });
            modelFile = await downloadModelToOPFS(modelKey, [cfg.fallbackUrl], cfg.sha256, onProgress);
          }
        }
        onProgress({ phase: 'initialize', percent: 100, text: 'Download complete · initializing local brain...' });
        // The Emscripten glue that Engine.create() loads underneath tries to
        // auto-detect its own directory (to find its companion .wasm file)
        // via self.location.href when running in a worker. Loaded here via
        // importScripts() from inside litert-worker.js, that resolves to
        // OUR worker's own URL, not the CDN path the glue actually came
        // from - it then 404s on our dev server (an HTML error page, which
        // is why the error looks like "magic word ... found 3c 21 44 4f",
        // i.e. the bytes for "<!DO..."). @litert-lm/core never exposes a way
        // to pass Module.locateFile through its public API, but the loader
        // (@litertjs/wasm-utils' createWasmLib) checks for a pre-existing
        // self.Module and honors self.Module.locateFile when set - so we
        // seed it ourselves, matching the CDN version pinned above.
        // e.data.lib: a test can name another library build (tools/browser-test/litert-model-test.html)
        const ver = e.data.lib || cfg.lib || LIB;
        // one library per worker: a model on another version needs a fresh
        // worker (model-loader-litert.js starts one when it sees this)
        if (libVersion && libVersion !== ver) throw new Error('RESTART_WORKER: ' + modelKey + ' needs LiteRT-LM ' + ver);
        const { Engine, Backend } = await libFor(ver); libVersion = ver;
        self.Module = { locateFile: (path) => `https://cdn.jsdelivr.net/npm/@litert-lm/core@${ver}/wasm/` + path };
        // The weights stream in counted: real progress while they go onto the card
        // ("Loading the model…  n%"), then the engine's own set-up after the last byte.
        const total = modelFile.size || 0; let read = 0, lastPct = -1, sincePause = 0;
        // e.data.pace "MB:ms": a pause after every MB streamed (measurements: lets the
        // page's frames in between the weights' uploads to the card)
        const [paceMB, paceMs] = String(e.data.pace || '').split(':').map(Number);
        const tRead = performance.now();
        const counted = modelFile.stream().pipeThrough(new TransformStream({
          transform(chunk, ctl) {
            read += chunk.byteLength; sincePause += chunk.byteLength; ctl.enqueue(chunk);
            const pct = total ? Math.min(99, Math.floor(read / total * 100)) : null;
            if (pct !== lastPct) { lastPct = pct; onProgress({ phase: 'weights', percent: pct, text: `Loading the model onto the graphics card… ${pct}%` }); }
            if (paceMB > 0 && paceMs > 0 && sincePause >= paceMB * 1048576) { sincePause = 0; return new Promise(r => setTimeout(r, paceMs)); }
          },
          flush() { onProgress({ phase: 'setup', text: 'Setting up the model on the graphics card…', readMs: Math.round(performance.now() - tRead) }); },
        }));
        engine = await Engine.create({ model: counted, mainExecutorSettings: { maxNumTokens: cfg.maxTokens || 8192 },
          ...(cfg.vision ? { visionBackend: Backend.GPU, maxVisionTokensPerImage: 256 } : {}) });
        engineVision = !!cfg.vision;
        console.log('[litert-worker] engine created in', Math.round(performance.now() - tRead), 'ms after the first byte;', Math.round(total / 1048576), 'MB of weights');
        // Warm up before saying "ready": the first generation sets up the
        // GPU kernels, and that work held up the game's own GPU calls (the
        // page froze for seconds just after "ready"). Here it happens while
        // the page still shows the model loading.
        onProgress({ phase: 'warmup', text: 'Warming up the local brain...', createMs: Math.round(performance.now() - tRead) });
        try {
          const t0 = performance.now();
          const conv = await engine.createConversation({ preface: { messages: [{ role: 'system', content: 'Answer in one word.' }] } });
          const r = await conv.sendMessage('Say ok.');
          console.log('[litert-worker] warm-up in', Math.round(performance.now() - t0), 'ms:', messageText(r));
          await disposeConversation(conv);
        } catch (err) { console.warn('[litert-worker] warm-up failed:', err?.message || err); }
        currentModel = modelKey;
        onProgress(`${cfg.label} ready`);
        reply({ type: 'result', data: { loaded: true, modelKey } });
      } finally {
        loading = false;
      }
    } else if (type === 'unload') {
      clearConversations();
      if (engine) { try { engine.delete(); } catch {} }
      engine = null;
      currentModel = null;
      reply({ type: 'result', data: {} });
    } else if (type === 'clearCache') {
      const key = e.data.modelKey || 'gemma4-e2b-litert';
      try {
        const root = await navigator.storage.getDirectory();
        // An interrupted download leaves a .part and its log behind (the next one goes on from
        // them): the player asked for everything to go. The log first: it describes the .part.
        await root.removeEntry(`litert-${key}.litertlm.part.log`).catch(() => {});
        await root.removeEntry(`litert-${key}.litertlm.part`).catch(() => {});
        await root.removeEntry(`litert-${key}.litertlm`);
      } catch (err) {
        console.warn('[litert-worker] cache clear failed', err);
      }
      reply({ type: 'result', data: {} });
    } else if (type === 'hasCached') {
      const key = e.data.modelKey || 'gemma4-e2b-litert';
      let has = false;
      try {
        const root = await navigator.storage.getDirectory();
        const fileHandle = await root.getFileHandle(`litert-${key}.litertlm`);
        const file = await fileHandle.getFile();
        has = file.size > 0;
      } catch {}
      reply({ type: 'result', data: has });
    } else if (type === 'capabilityInfo') {
      const webgpu = !!self.navigator.gpu;
      let shaderF16 = false;
      if (webgpu) {
        try {
          const adapter = await navigator.gpu.requestAdapter();
          shaderF16 = !!adapter?.features?.has('shader-f16');
        } catch {}
      }
      reply({ type: 'result', data: { webgpu, shaderF16 } });
    } else if (type === 'generate') {
      if (!engine) throw new Error('LiteRT-LM engine not loaded');
      const { messages, opts, streaming } = e.data;
      const onToken = streaming ? (fullText) => reply({ type: 'token', text: fullText }) : null;
      const key = tag + id;
      const { text, thinking } = await serialize(async () => {
        if (cancelledEarly.delete(key)) throw cancelledError();
        running = { key, conv: null, cancelled: false, stop: null };
        try { return await generateText(messages, opts || {}, onToken); } finally { running = null; }
      });
      reply({ type: 'result', data: { text, thinking } });
    } else if (type === 'cancel') {
      // the page gave a generation up: stop it while it is written, skip it while it waits
      const key = tag + e.data.target;
      if (running?.key === key) { running.cancelled = true; try { running.conv?.cancel(); } catch {} running.stop?.(); }
      else { cancelledEarly.add(key); if (cancelledEarly.size > 200) cancelledEarly.delete(cancelledEarly.values().next().value); }
      console.warn('[litert-worker] cancel', key, running?.key === key ? '(was writing)' : '(waiting or done)');
      reply({ type: 'result', data: {} });
    } else if (type === 'see') {
      // One picture, one question, its own short conversation (the live one
      // is dropped first: one KV cache): what a character sees when it looks.
      if (!engine || !engineVision) throw new Error('the loaded model cannot see');
      const text = await serialize(async () => {
        await dropLive();
        const conv = await engine.createConversation({ preface: { messages: e.data.system ? [{ role: 'system', content: e.data.system }] : [] }, ...samplerFor(.6) });
        try {
          const r = await conv.sendMessage({ role: 'user', content: [{ type: 'image', data: e.data.image }, { type: 'text', text: e.data.prompt || 'What do you see?' }] });
          return splitThinking(messageText(r)).text;
        } finally { await disposeConversation(conv); }
      });
      reply({ type: 'result', data: { text } });
    } else if (type === 'canSee') {
      reply({ type: 'result', data: { vision: !!(engine && engineVision) } });
    } else if (type === 'debugLastPrompt') {
      reply({ type: 'result', data: lastSent });
    } else if (type === 'clearConversations') {
      // a shared page clears only its own
      if (tag && e.data.agentId == null) { for (const h of [...histories.values()]) if (h.agentId.startsWith(tag)) clearConversations(h.agentId); }
      else clearConversations(e.data.agentId ?? null);
      reply({ type: 'result', data: {} });
    } else if (type === 'currentModel') {
      reply({ type: 'result', data: currentModel });
    } else if (type === 'isLoaded') {
      reply({ type: 'result', data: engine !== null });
    } else {
      throw new Error('Unknown message type: ' + type);
    }
  } catch (err) {
    reply({ type: 'error', message: err?.message || String(err) });
  }
}
