import { askWithRoom } from './thinks-anyway.js?v=20261219a';
import { resolveBaseURL, learnServerAI, checkEndpoint, failureText, thinkingOff, placeOf, problem as endpointProblem, reasonOf, CHECK_MESSAGES } from './endpoint-check.js?v=20261220c';
import { loadModel as loadModelWebLLM, getCapabilityInfo as getCapWebLLM } from './model-loader.js?v=20261219a';
import { generate as generateWebLLM } from './gpt-runner.js?v=20261018a';
import { loadModel as loadModelTJS, getCapabilityInfo as getCapTJS } from './model-loader-tjs-v2.js?v=20261219a';
import { generate as generateTJS, createTJSEngine } from './gpt-runner-tjs.js?v=20261219a';
import { loadModel as loadModelLiteRT, getCapabilityInfo as getCapLiteRT } from '../../libs/brain/engines/litert.js';
import { generate as generateLiteRT, createLiteRTEngine, clearLiteRTConversations } from '../../libs/brain/engines/litert-runner.js';
import { loadModel as loadModelWllama, getCapabilityInfo as getCapWllama } from './model-loader-wllama.js?v=20261219a';
import { generate as generateWllama, createWllamaEngine } from './gpt-runner-wllama.js?v=20261018a';
import { loadModel as loadModelWllama3, getCapabilityInfo as getCapWllama3 } from '../../libs/brain/engines/wllama.js';
import { generate as generateWllama3, createWllama3Engine } from '../../libs/brain/engines/wllama-runner.js';
import { OpenAI, collect } from '../../libs/brain/engines/openai.js';
import { getBuiltInResponseFormat, getGrammarInstruction, buildDynamicGrammar } from './grammar.js?v=20261018a';
import { loadBonsai2, generateBonsai2, contextFor as bonsaiContextFor, extraGBFor as bonsaiExtraGB, sightGB as bonsaiSightGB, bonsaiSightWanted } from '../../libs/brain/engines/bonsai2.js';
import { loadLfm3, generateLfm3 } from './lfm3-engine.js?v=20261030d';
import { detectHardware, recommendModel, noteBrainSpeed, usableGB, deferMeasuring, runDeferred } from '../../libs/device/index.js';
// A first visit's GPU measurements (bandwidth, memory probe) do not run during the
// world's build: the model is picked from the card's name (so the download question
// can come at once), and they run first in the start-up queue (loading.js 'probe',
// after the world has settled, before the brain), cached for the next visit.
{ const L = window.tablefolkLoading;
  if (L?.turn && !L.off) { deferMeasuring(true); (async () => { try { await L.turn('probe'); await runDeferred(); } finally { L.release('probe'); } })(); } }
import { samplingFor, withChaos } from '../../libs/brain/sampling.js';

// hidden: kept working but not offered in the model picker (MiniCPM retired
// from the UI 2026-10-11). Still reachable with ?model=<key>.
// readGB: weights read for each token (with the measured bandwidth, how fast it
// would write here: libs/device/index.js predictedToks).
// needGB: graphics memory it wants with the game drawing beside it; a first
// visit starts with the biggest one that fits (libs/device/index.js).
const SUPPORTED_MODELS = {
  'minicpm5-1b': { label: 'MiniCPM5-1B (CPU)', engine: 'wllama', size: '~690 MB', hidden: true },
  'minicpm5-1b-q8': { label: 'MiniCPM5-1B (CPU, Q8_0)', engine: 'wllama', size: '~1.15 GB', hidden: true },
  'minicpm5-1b-wgpu': { label: 'MiniCPM5-1B (WebGPU GGUF)', engine: 'wllama3', size: '~690 MB', hidden: true },
  'minicpm5-1b-wgpu-q8': { label: 'MiniCPM5-1B (WebGPU GGUF Q8_0)', engine: 'wllama3', size: '~1.15 GB', hidden: true },
  'minicpm5-1b-gpu': { label: 'MiniCPM5-1B (GPU/WebGPU)', engine: 'transformers.js', size: '~1.4 GB', hidden: true },
  'gemma4-e2b-litert': { label: 'Gemma 4 E2B (LiteRT-LM)', engine: 'litert-lm', size: '~2 GB', needGB: 3, readGB: 1.3 },
  // memGB 3.3: the owner's estimate (2026-12-05), not measured: needGB 6 is the card it is offered on, and the
  // voice's room check used to take all 6 as the model's (Zonos never fit beside it on a 6 or 8 GB card)
  'gemma4-e4b-litert': { label: 'Gemma 4 E4B (LiteRT-LM, larger)', engine: 'litert-lm', size: '~3 GB', needGB: 6, readGB: 2.3, memGB: 3.3, memWhy: 'an estimate, not measured (the 3 GB file; its per-layer weights are read from storage)' },
  // NVIDIA's post-trained Gemma 4 E4B: takes the E4B's place once its
  // .litertlm is on R2 (tools/convert-litertlm.sh); hidden until then.
  'gemma4-12b-litert': { label: 'Gemma 4 12B (LiteRT-LM; needs a 10 GB+ graphics card)', engine: 'litert-lm', size: '~5.6 GB', needGB: 10, readGB: 5.6 },
  'nemotron-bolt-e4b-litert': { label: 'Nemotron 3.5 Bolt E4B (LiteRT-LM, larger)', engine: 'litert-lm', size: '~3 GB', hidden: true },
  // Prism ML's ternary Bonsai (Qwen3 based): small downloads; experimental,
  // not tested on every graphics card
  'bonsai-1.7b-litert': { label: 'Ternary Bonsai 1.7B (LiteRT-LM)', engine: 'litert-lm', size: '~0.8 GB', hidden: true },   // loads on the nightly engine, but a system message breaks its template and the GPU answers "!!!!" (2026-10-25, RTX 2060)
  'bonsai-8b-litert': { label: 'Ternary Bonsai 8B (LiteRT-LM)', engine: 'litert-lm', size: '~2.6 GB', hidden: true },
  // OpenBMB's MiniCPM5-2B, int4 (1.55 GB): a smaller brain that leaves room
  // for the Breeze voice on a 6 GB card; hidden while it is being evaluated
  // LFM3-1.7B on the webml-community WebGPU kernels (lfm3-engine.js): the GGUF,
  // and 32-bit kernels where the GPU lacks shader-f16; hidden while evaluated
  'lfm3-1.7b-webgpu': { label: 'LFM3 1.7B (WebGPU kernels, smaller)', engine: 'lfm3', size: '~1.1 GB', hidden: true },
  'minicpm5-2b-litert': { label: 'MiniCPM5 2B (LiteRT-LM, smaller)', engine: 'litert-lm', size: '~1.6 GB', hidden: true },
  // KRAFTON's Raon-1 nano (3.2B, 1.5B effective; Korean and English; Apache-2.0):
  // their 4-bit LiteRT-LM bundle from Hugging Face, a 4,096-token window
  // (litert-worker.js keeps its prompts to a smaller budget); hidden while evaluated
  // Offered, not picked for a device by itself (no needGB): 36/36 on the evals on an RTX 3060 12 GB
  // beside the game, but it takes about 4.2 GB of graphics memory alone (4.8 in the game) and fails
  // on a 6 GB card with anything else on it (brains.md, "Raon-1 nano")
  'raon1-nano-litert': { label: 'Raon-1 nano (KRAFTON; Korean and English; needs an 8 GB+ graphics card)', engine: 'litert-lm', size: '~1.8 GB' },
  // its GGUFs on a wllama build of KRAFTON's llama.cpp fork (libs/brain/engines/wllama.js)
  'raon1-nano-q4-wllama': { label: 'Raon-1 nano Q4_K_M (llama.cpp WebGPU)', engine: 'wllama3', size: '~2.1 GB', autoLoad: true, hidden: true },
  'raon1-nano-q6-wllama': { label: 'Raon-1 nano Q6_K (llama.cpp WebGPU)', engine: 'wllama3', size: '~2.6 GB', autoLoad: true, hidden: true },
  'raon1-nano-q8-wllama': { label: 'Raon-1 nano Q8_0 (llama.cpp WebGPU)', engine: 'wllama3', size: '~3.4 GB', autoLoad: true, hidden: true },
  // Prism ML's 1-bit Bonsai on Transformers.js (the webml-community demo's
  // way); replaced in the picker by Bonsai 2 27B (2026-10-30)
  'bonsai-1.7b-onnx': { label: 'Bonsai 1-bit 1.7B (Transformers.js, tiny; experimental)', engine: 'transformers.js', size: '~0.3 GB', hidden: true },
  // Prism ML's Ternary Bonsai 2.5 27B on the webml-community WebGPU kernels
  // (libs/brain/engines/bonsai2.js): far smarter, for cards with 10 GB or more
  'bonsai2-27b': { label: 'Bonsai 2.5 27B (WebGPU kernels; needs a 10 GB+ graphics card)', engine: 'bonsai2', size: '~6 GB', needGB: 10, readGB: 5.9, memGB: 9.4, prefer: 1, tightGB: 14, tightNote: 'on this card: light or medium graphics, no Breeze voice' },   // tightGB: on a card under 14 GB (12 GB) it peaks within 0.3 GB of the card with the game at high: the picker says so, high drops to medium (graphics-settings.js), no Breeze voice, adventure by default (modes.js)
    // Bonsai 2.5 since 2026-11-27 (same id, so saved choices and scenarios follow; brains.md "Bonsai 2.5"). The pick for 10-12 GB+ cards: 2.5 and 2 alike: 10.45 GB peak with the game at high quality, 11.3 in hearthvale's day, on a 4080 (2026-11-27); memGB: measured with an 8192 window (RTX 4070, 2026-11-13)
  // Inkling 2 Mini and SenseNova-Loop-9B on our faster wllama build (libs/brain/engines/wllama-fast; brains.md,
  // "Faster in Chrome"). lean: the lean turn prompt by default (app.js leanPrompt; brains.md "Fewer prompt tokens", measured 2026-11-28). parallel: model calls at once (llama.cpp slots batched in one graph; world-integration.js; 1 for now: two at once slowed read-heavy calls, ?llmpar=2 to compare). fitGB: listed in the picker only where the card has that much (with the game beside
  // it); never picked for a device by itself (no needGB). Measured in the game in Chrome on an RTX 4080 Super
  // (game at medium): 12.8 / 10.9 / 8.9 GB peak; capability check 8, 7 and 10 of 10 (brains.md).
  'inkling2-mini-wllama': { label: 'Inkling 2 Mini (llama.cpp WebGPU; needs a 16 GB graphics card)', engine: 'wllama3', size: '~8.7 GB', fitGB: 14, memGB: 11, readGB: 2.1, autoLoad: true, parallel: 1, lean: true },
  'inkling2-mini-small-wllama': { label: 'Inkling 2 Mini, smaller file (llama.cpp WebGPU; needs a 12 GB graphics card)', engine: 'wllama3', size: '~6.6 GB', fitGB: 11, memGB: 9.2, readGB: 1.9, autoLoad: true, parallel: 1 },
  'sensenova-loop-9b-wllama': { label: 'SenseNova-Loop-9B (llama.cpp WebGPU; needs a 10 GB graphics card)', engine: 'wllama3', size: '~6 GB', fitGB: 10, memGB: 7.2, readGB: 5.4, autoLoad: true, parallel: 1 },
  // Ternary Bonsai 2 9B on the same WebGPU kernel engine (bonsai2.js): 1.86 GB
  // download, ~3.4 GB on the card at an 8192 window, ~107 tokens/s on an RTX 4070
  'bonsai2-9b': { label: 'Bonsai 2 9B (WebGPU kernels; needs a 6 GB graphics card)', engine: 'bonsai2', bonsaiSize: '9B', size: '~1.9 GB', needGB: 6, readGB: 1.9, memGB: 3.4 },
  // The full multimodal E2B: characters really see when they look
  // E4B and 12B with sight (the full multimodal files, from Hugging Face): untested on
  // an 8 GB card; not picked for a device by default (no needGB), chosen by hand
  'gemma4-e4b-vision': { label: 'Gemma 4 E4B with sight: smarter, and sees when it looks (needs an 8 GB graphics card)', engine: 'litert-lm', size: '~3.7 GB', vision: true },
  'gemma4-12b-vision': { label: 'Gemma 4 12B with sight (needs a 12 GB+ graphics card)', engine: 'litert-lm', size: '~6 GB', vision: true },
  'gemma4-e2b-vision': { label: 'Gemma 4 E2B with sight: characters see when they look (needs a 6 GB graphics card)', engine: 'litert-lm', size: '~2.6 GB', vision: true },
  // The newest official 0.5B Qwen (Qwen2.5-0.5B-Instruct; Qwen3 starts at 0.6B), Q4_K_M GGUF
  // on wllama. simple: simple-mode prompts (app.js buildSimplePrompt) unless a
  // scenario says otherwise. autoLoad: loads like the LiteRT models, with the
  // download question, though it is a wllama3 engine. builder.js lists it too.
  'qwen2.5-0.5b': { label: 'Qwen2.5 0.5B', engine: 'wllama3', size: '~490 MB', simple: true, autoLoad: true, hidden: true },
  // The older Qwen1.5 0.5B Chat: what people run on Ollama (qwen:0.5b) and laugh at
  'qwen1.5-0.5b': { label: 'Qwen1.5 0.5B', engine: 'wllama3', size: '~395 MB', simple: true, autoLoad: true, memGB: 1 },   // memGB: graphics memory it takes (for what is left beside it: the voice); needGB stays unset so it is never picked for a device
  'qwen2.5-0.5b-q2': { label: 'Qwen2.5 0.5B Q2_K', engine: 'wllama3', size: '~415 MB', simple: true, autoLoad: true, hidden: true },
  // Any OpenAI-compatible server (settings: Brain options > endpoint). No
  // download; by default this Tablefolk server's /api/llm proxy.
  'endpoint': { label: 'OpenAI-compatible endpoint', engine: 'openai', size: 'remote' },
  // No model: a scripted world ("brain": "none"): menus, workflows and scripted
  // replies only; characters take no turns of their own (world-integration.js)
  'none': { label: 'No model (a scripted world)', engine: 'none', size: 'none', hidden: true, autoLoad: true },
};

// The endpoint brain's settings: ?llm=<baseURL>&llmModel=<model> override,
// else what was saved in this browser, else this server's proxy where the server
// runs the characters' AI (endpoint-check.js; never on tablefolk.world, whose Worker
// has none): otherwise baseURL is '' (not set) and the brain asks for one.
export function getEndpointConfig() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('tablefolk_llm_endpoint') || '{}') || {}; } catch {}
  const qs = new URLSearchParams(location.search);
  const baseURL = resolveBaseURL({ fromLink: qs.get('llm'), saved: saved.baseURL });
  return { baseURL: baseURL ? new URL(baseURL, location.href).href.replace(/\/+$/, '') : '', apiKey: saved.apiKey || '', model: qs.get('llmModel') || saved.model || '' };
}
// the top bar's words for a working endpoint: where it is and which model, not only "endpoint ready"
export function endpointReadyText() { const c = getEndpointConfig(); return `endpoint ready: ${placeOf(c.baseURL)}${c.model ? ' (' + c.model + ')' : ''}`; }
export function setEndpointConfig(cfg) {
  try { localStorage.setItem('tablefolk_llm_endpoint', JSON.stringify({ baseURL: cfg.baseURL || '', apiKey: cfg.apiKey || '', model: cfg.model || '' })); } catch {}
}

function createEndpointEngine() {
  const cfg = getEndpointConfig();
  const client = new OpenAI({ baseURL: cfg.baseURL, apiKey: cfg.apiKey });
  return { client, model: cfg.model, unload() {} };
}

async function generateEndpoint(engine, _prompt, opts = {}) {
  const fresh = getEndpointConfig();
  // Settings may change between turns; rebuild the client when they do.
  if (fresh.baseURL !== engine.client.baseURL || fresh.apiKey !== engine.client.apiKey) Object.assign(engine, createEndpointEngine());
  const body = { model: fresh.model || undefined, messages: opts.messages || [], max_tokens: opts.maxTokens ?? 256, temperature: opts.temperature ?? 0.7, stream: true };
  // a model with recommended sampling (libs/brain/sampling.js): llama.cpp and OpenRouter
  // take top_k, min_p and repetition_penalty beside the OpenAI fields
  if (opts.topP != null) body.top_p = opts.topP;
  if (opts.topK != null) body.top_k = opts.topK;
  if (opts.minP != null) body.min_p = opts.minP;
  if (samplingFor(fresh.model)?.repetition_penalty) body.repetition_penalty = opts.repetitionPenalty;
  if (samplingFor(fresh.model)?.presence_penalty != null) body.presence_penalty = samplingFor(fresh.model).presence_penalty;   // Raon-1
  // Disable thinking when enableThinking is false: local/custom OpenAI-compatible servers (Strata, llama.cpp, vLLM, Ollama)
  // take chat_template_kwargs.enable_thinking; OpenRouter takes reasoning.enabled; strict api.openai.com rejects unknown fields.
  const isStrictOpenAI = /api\.openai\.com/i.test(fresh.baseURL || '');
  const isOpenRouter = /openrouter\.ai/i.test(fresh.baseURL || '') || /\//.test(fresh.model || '');
  if (!opts.enableThinking) thinkingOff(body, fresh);
  if (opts.dryRun) return '';
  if (!fresh.baseURL) { const e = Object.assign(new Error(failureText(fresh, { code: 'unset' })), { endpoint: true }); endpointProblem.report(e.message); throw e; }
  // token counts in the last chunk (llama.cpp, vLLM, OpenRouter)
  if (samplingFor(fresh.model)) body.stream_options = { include_usage: true };
  const started = performance.now();
  let thought = 0, thoughtTail = '';
  const send = async b => { thought = 0; thoughtTail = ''; const r = await collect(await engine.client.chat.completions.create(b), opts.onToken ? text => opts.onToken(text, true) : null, (n, tail) => { thought = n; thoughtTail = tail; }); return { ...r, thought }; };
  // (a model that reasons whatever it is told gets room for it: short answers came back empty)
  // (a turn that fails says so on screen, in words, with the way to the setting: endpoint-check.js; the check at load passes report: false)
  let out;
  try { out = await askWithRoom(send, body, { key: `${fresh.baseURL}|${fresh.model}`, wantsThinking: !!opts.enableThinking, openRouter: isOpenRouter, strict: isStrictOpenAI }); }
  catch (e) { if (opts.report !== false && !opts.signal?.aborted) endpointProblem.report(failureText(fresh, reasonOf(e, fresh.apiKey))); throw e; }
  if (opts.report !== false) endpointProblem.clear(`endpoint ready: ${placeOf(fresh.baseURL)}${fresh.model ? ' (' + fresh.model + ')' : ''}`);
  const ms = Math.round(performance.now() - started);
  opts.debugLog?.('endpoint finished', { ms, finish: out.finish_reason, usage: out.usage });
  // Per-turn numbers for sizing the thinking budget (evals read these): a turn
  // that hit max_tokens while thinking may have lost its answer.
  const stat = { model: fresh.model, thinking: !!opts.enableThinking, maxTokens: body.max_tokens, ms, finish: out.finish_reason,
    reasoningChars: thought, reasoningTail: thoughtTail, answer: out.text.slice(0, 300), answerChars: out.text.length, completionTokens: out.usage?.completion_tokens ?? null };
  (window.tablefolkEndpointStats ||= []).push(stat);
  if (window.tablefolkEndpointStats.length > 500) window.tablefolkEndpointStats.shift();
  if (out.finish_reason === 'length' && opts.enableThinking) console.warn('[endpoint] thinking turn hit max_tokens', stat);
  return out.text;
}
// graphics memory a loaded model's larger window takes beyond its memGB (Bonsai: contextFor)
const ctxExtraGB = {};
// the context window in tokens where it is chosen at load (Bonsai 2); tablefolkBrainInfo().context
const ctxTokens = {};
const DEFAULT_MODEL = 'gemma4-e2b-litert';

// Default model is Gemma 4 E2B. ?model=<key> picks any model, hidden ones
// included; a remembered choice (localStorage tablefolk_model) only counts if
// that model is still offered in the picker.
function resolveDefaultModel() {
  try {
    const qs = new URLSearchParams(window.location.search);
    const fromQs = qs.get('model');
    if (fromQs && SUPPORTED_MODELS[fromQs]) return fromQs;
    const stored = localStorage.getItem('tablefolk_model');
    if (stored && SUPPORTED_MODELS[stored] && !SUPPORTED_MODELS[stored].hidden) return stored;
  } catch {}
  return DEFAULT_MODEL;
}

function persistModelChoice(key) {
  try { localStorage.setItem('tablefolk_model', key); } catch {}
}

function oneLine(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

// Commands written on one line, `say("...")do(talk with bram, ...)` (Inkling 2 Mini, often): a new line after a
// command's closing parenthesis (outside quotes, at depth 0) when another name( follows. Before this the second command
// stayed inside the first: the words heard were `I don't know yet.")do(talk with ada, to ask ...` (free day, 2026-11-27).
function splitJoined(line) {
  let out = '', depth = 0, q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]; out += c;
    if (c === '"' && line[i - 1] !== '\\') q = !q;
    else if (!q && c === '(') depth++;
    else if (!q && c === ')' && depth > 0 && --depth === 0 && /^\s*[a-z_]+\(/i.test(line.slice(i + 1))) out += '\n';
  }
  return out;
}
function commandLines(text) {
  // Keep every plausible command line (multi-command plans); the downstream
  // parser (parseLLMCommandLine) decides what is actually a command.
  return String(text || '').split('\n').map(splitJoined).join('\n')
    // Strip markdown code fences
    .replace(/```[a-z]*\n?/gi, '\n')
    .replace(/```/g, '\n')
    .split('\n')
    .map(x => x.trim())
    // Filter out empty lines and pure markdown artifacts
    .filter(x => x && x !== '```' && !x.match(/^[`*#]+$/))
    .filter(Boolean)
    .join('\n');
}

export function createAgentBrainManager(config = {}) {
  let engine = null;
  let loaded = false;
  let warmTurns = 0;   // turns since the model loaded (the first is not timed)
  let currentModelKey = config.modelKey || resolveDefaultModel();
  const onStatus = config.onStatus || (() => {});
  const onDebug = config.onDebug || (() => {});

  function getEngineType() {
    return SUPPORTED_MODELS[currentModelKey]?.engine || 'webllm';
  }

  // One load at a time: whoever asks while it runs waits for it. A character that thought during a first download
  // called load() again, the worker answered "busy", and that counted as loaded: every answer then failed with
  // "engine not loaded" (Gemma 4 12B, 2026-12-19).
  let inFlight = null;
  async function load() {
    while (inFlight) {
      const f = inFlight;
      if (f.key === currentModelKey) return f.promise;
      await f.promise.catch(() => {});   // another model is still loading: after it
    }
    const f = inFlight = { key: currentModelKey, promise: loadNow() };
    try { return await f.promise; } finally { if (inFlight === f) inFlight = null; }
  }
  async function loadNow() {
    if (loaded && engine) return engine;
    warmTurns = 0;
    if (getEngineType() === 'lfm3') {
      if (!navigator.gpu) throw new Error('WebGPU unavailable; use Chrome/Edge with WebGPU enabled.');
      engine = await loadLfm3(status => onStatus(status));
      loaded = true;
      onStatus(`${SUPPORTED_MODELS[currentModelKey].label} ready`);
      return engine;
    }
    if (getEngineType() === 'bonsai2') {
      if (!navigator.gpu) throw new Error('WebGPU unavailable; use Chrome/Edge with WebGPU enabled.');
      // One conversation cache (session) for everyone: a speaker of its own costs a whole
      // cache (~3.4 GB with the 8192 window: 9.4 GB measured less 5.95 of weights), and
      // per-speaker caches gave no gain in a live village (12 GB card, 2026-11-15: 5.7 s
      // a turn with one, 6.1 with two). Four on a 16 GB card ran it out of memory (an RTX
      // 4060 Ti, 15.9 GB). ?bonsaisessions=N still tries more.
      const hw = await detectHardware().catch(() => null);
      // The window: 8192 (what every measurement used), more where the card has room beside the
      // game (1.9 GB: hearthvale's peak 11.3 GB less the 9.4 alone) and a voice (2 GB), up to
      // 16384 for character turns (their prompts are a few thousand tokens; the builder takes more)
      const size = SUPPORTED_MODELS[currentModelKey]?.bonsaiSize || '27B', mem = SUPPORTED_MODELS[currentModelKey]?.memGB || 9.4;
      const context = bonsaiContextFor((usableGB(hw) || 0) - mem - 1.9 - 2, size, { max: 16384 });
      // sight (Settings > "Bonsai sees"): the projector only where the card holds it beside the model
      // and the game (a 6 GB RTX 2060 ran out in the game's first look, 2026-12-12: 2.6 GB free beside it)
      let sight = bonsaiSightWanted();
      const free = usableGB(hw);
      if (sight && free != null && free < mem + bonsaiSightGB(size) + 1.9 + .5) {
        sight = false;
        window.tablefolkDiag?.note('sight', `Bonsai sees is on, but this card (${free} GB usable) has no room for its vision part beside ${SUPPORTED_MODELS[currentModelKey].label.split(' (')[0]} and the game (${(mem + bonsaiSightGB(size) + 2.4).toFixed(1)} GB): it reads words only`);
      }
      engine = await loadBonsai2(status => onStatus(status), { size, context, sight });
      ctxExtraGB[currentModelKey] = bonsaiExtraGB(engine.context || context, size) + (engine.sees ? bonsaiSightGB(size) : 0);
      if (engine.sees || engine.sightError) window.tablefolkDiag?.note('sight', engine.sees ? `Bonsai sees: its vision projector is loaded (look() and map() show it pictures)` : `Bonsai's vision projector did not load (${String(engine.sightError).slice(0, 160)}): it reads words only`);
      ctxTokens[currentModelKey] = engine.context || context;   // (books.js: how many passages a turn gets)
      window.tablefolkDiag?.note('brain', `Bonsai 2 window ${engine.context || context} tokens`);
      const sessions = engine.maxSessions || 1;
      window.tablefolkDiag?.note('brain', `Bonsai 2 keeps ${sessions} conversation cache${sessions > 1 ? 's' : ''} (${usableGB(hw) ?? '?'} GB usable)`);
      loaded = true;
      onStatus(`${SUPPORTED_MODELS[currentModelKey].label} ready`);
      return engine;
    }
    if (getEngineType() === 'none') {
      engine = { none: true, unload() {} };
      loaded = true;
      onStatus('no model: a scripted world ready');
      return engine;
    }
    if (getEngineType() === 'openai') {
      // ready only once it has answered (endpoint-check.js): a short real request through the same path as a turn
      await learnServerAI();
      const cfg = getEndpointConfig(), place = placeOf(cfg.baseURL), named = place + (cfg.model ? ' (' + cfg.model + ')' : '');
      const fail = r => { const e = Object.assign(new Error(failureText(cfg, r)), { endpoint: true, reason: r }); endpointProblem.report(e.message, { status: false }); return e; };
      if (!cfg.baseURL) throw fail({ code: 'unset' });
      const eng = createEndpointEngine();
      onStatus('checking ' + named + '…');
      const r = await checkEndpoint(() => generateEndpoint(eng, '', { messages: CHECK_MESSAGES, maxTokens: 16, temperature: 0, report: false }), { key: cfg.apiKey });
      if (!r.ok) throw fail(r);
      engine = eng; loaded = true;
      endpointProblem.clear();
      onStatus(`endpoint ready: ${named}`);   // (before the note: the note redraws Running now, which reads the status)
      window.tablefolkDiag?.note('brain', `endpoint answered in ${(r.ms / 1000).toFixed(1)} s: ${named}`);
      return engine;
    }
    onStatus('checking WebGPU...');
    console.log('[tablefolk-brain] load() starting, model:', currentModelKey, 'engine type:', getEngineType());
    const getCap = getEngineType() === 'transformers.js' ? getCapTJS
      : getEngineType() === 'litert-lm' ? getCapLiteRT
      : getEngineType() === 'wllama' ? getCapWllama
      : getEngineType() === 'wllama3' ? getCapWllama3
      : getCapWebLLM;
    const cap = await getCap();
    if (!cap.webgpu) throw new Error('WebGPU unavailable; use Chrome/Edge with WebGPU enabled.');

    const loadFn = getEngineType() === 'transformers.js' ? loadModelTJS
      : getEngineType() === 'litert-lm' ? loadModelLiteRT
      : getEngineType() === 'wllama' ? loadModelWllama
      : getEngineType() === 'wllama3' ? loadModelWllama3
      : loadModelWebLLM;
    console.log('[tablefolk-brain] calling loadFn...');
    const result = await loadFn(currentModelKey, status => onStatus(status));
    console.log('[tablefolk-brain] loadFn returned:', typeof result);

    // Wrap the model into a chat-compatible engine
    if (getEngineType() === 'transformers.js' && result.model && result.processor) {
      engine = createTJSEngine(result.model, result.processor);
    } else if (getEngineType() === 'litert-lm') {
      console.log('[tablefolk-brain] creating LiteRT engine wrapper...');
      engine = createLiteRTEngine(result);
      console.log('[tablefolk-brain] LiteRT engine wrapper created');
    } else if (getEngineType() === 'wllama') {
      console.log('[tablefolk-brain] creating wllama engine wrapper...');
      engine = createWllamaEngine(result);
      console.log('[tablefolk-brain] wllama engine wrapper created');
    } else if (getEngineType() === 'wllama3') {
      console.log('[tablefolk-brain] creating wllama3 (WebGPU) engine wrapper...');
      engine = createWllama3Engine(result);
      console.log('[tablefolk-brain] wllama3 engine wrapper created');
    } else {
      engine = result;
    }

    loaded = true;
    console.log('[tablefolk-brain] load() complete, loaded=true');
    onStatus(`${SUPPORTED_MODELS[currentModelKey]?.label || currentModelKey} ready`);
    return engine;
  }

  async function decide(agent) {
    if (!engine) await load();
    const onToken = agent.onToken ?? null;
    // Constrained decoding (GBNF) is OFF by default. It only ever applied to the
    // wllama engines; the Transformers.js and LiteRT paths ignore responseFormat
    // entirely, so for Gemma 4 E2B this is inert either way. Turning it off
    // keeps the prompt free of the extra constraint instruction and removes a
    // whole class of "failed to parse grammar" sampler errors.
    // Re-enable with ?grammar=1 if you want to experiment with it again.
    const grammarEnabled = (() => {
      try { return new URLSearchParams(window.location.search).has('grammar'); }
      catch { return false; }
    })();
    const useGrammar = grammarEnabled && agent.useGrammar !== false;
    let responseFormat = null;
    let constraintInstruction = '';
    if (useGrammar) {
      const allowed = agent.allowedCommands || [];
      const allowedSet = new Set(Array.isArray(allowed) ? allowed : []);
      const dyn = buildDynamicGrammar(allowedSet);
      responseFormat = dyn.responseFormat;
      constraintInstruction = dyn.instruction;
    }

    if (getEngineType() === 'none') return '';
    const generateFn = getEngineType() === 'openai' ? generateEndpoint
      : getEngineType() === 'bonsai2' ? generateBonsai2
      : getEngineType() === 'lfm3' ? generateLfm3
      : getEngineType() === 'transformers.js' ? generateTJS
      : getEngineType() === 'litert-lm' ? generateLiteRT
      : getEngineType() === 'wllama' ? generateWllama
      : getEngineType() === 'wllama3' ? generateWllama3
      : generateWebLLM;

    console.log('[tablefolk-brain] SENDING REQUEST TO LLM', {
      agentId: agent.agentId || 'default',
      engineType: getEngineType(),
      messageCount: (agent.messages || []).length,
      messages: agent.messages || [],
      maxTokens: agent.maxTokens || 256,
      temperature: agent.temperature ?? 0,
      enableThinking: agent.enableThinking ?? false,
      useGrammar,
      constraintInstruction,
    });
    // The makers' recommended sampling for this model (libs/brain/sampling.js) wins over
    // the game's temperature; the endpoint brain is matched by its model name.
    const made = samplingFor(getEngineType() === 'openai' ? getEndpointConfig().model : currentModelKey);
    // A character's chaos counts from the model's own settings (console callers pass a temperature instead)
    // greedy (a classification: menus.js picking a choice): the one most likely answer
    const rec = agent.greedy ? { temperature: 0, top_k: 1, top_p: 1 } : agent.chaos != null ? withChaos(made, agent.chaos) : made;
    let text;
    const turnStart = performance.now();
    try {
      text = await generateFn(engine, '', {
        maxTokens: agent.maxTokens || 256, // room for long multi-line plans/poems
        temperature: rec?.temperature ?? agent.temperature ?? 0,
        topP: rec?.top_p, topK: rec?.top_k, minP: rec?.min_p,
        frequencyPenalty: agent.frequencyPenalty ?? 0.15,
        repetitionPenalty: rec?.repetition_penalty ?? agent.repetitionPenalty ?? 1.05,
        responseFormat,
        constraintInstruction,
        messages: agent.messages || [],
        enableThinking: agent.enableThinking ?? false,
        onToken: onToken,
        debugLog: (msg, data) => onDebug(msg, data),
        agentId: agent.agentId || 'default',
        // aborted when the game gives the call up (modes-core.js createModelCalls): LiteRT stops it in its worker
        signal: agent.signal || null,
      });
    } catch (err) {
      console.error('[tablefolk-brain] ERROR AFTER SENDING REQUEST TO LLM:', err);
      console.error('[tablefolk-brain] STACK TRACE:', err && err.stack);
      throw err;
    }
    console.log('[tablefolk-brain] RAW LLM OUTPUT:', text);
    // how fast this model runs here (libs/device/index.js: a model too slow is not picked
    // by itself again); not the endpoint, nor the first turn (kernels compiling)
    if (getEngineType() !== 'openai' && !agent.dryRun) {
      if (warmTurns++ > 0) noteBrainSpeed(currentModelKey, String(text || '').length, (performance.now() - turnStart) / 1000);
    }
    // Ad-hoc console callers (llm()/genmap()) want the model's exact text back
    // (e.g. a fixed-width ASCII grid), not the command-line normalization that
    // strips lines looking like pure markdown artifacts (a wall row of all
    // '#' would otherwise be dropped).
    const line = agent.raw ? String(text || '') : commandLines(text);
    onDebug('decision', { agentId: agent.agentId, text, line });
    return line;
  }

  function setModel(modelKey, persist = true) {
    if (!SUPPORTED_MODELS[modelKey]) return false;
    if (currentModelKey === modelKey && loaded) return true;
    // Unload current engine if switching
    if (loaded && engine) {
      try { engine.unload?.(); } catch {}
      engine = null;
      loaded = false;
    }
    currentModelKey = modelKey;
    if (persist) persistModelChoice(modelKey);
    return true;
  }

  // A first visit (no ?model=, nothing chosen before): the best model this
  // device's graphics card holds. Returns { key, hw }; the choice is not saved.
  async function pickForDevice() {
    const hw = await detectHardware().catch(() => null);
    let chosen = false;
    try { chosen = new URLSearchParams(location.search).has('model') || !!localStorage.getItem('tablefolk_model'); } catch {}
    // models that failed to start in this browser (a WebGPU kernel that would
    // not compile: Bonsai 2 on Chrome 144) are skipped until the browser changes
    let failed = [];
    try { failed = (JSON.parse(localStorage.getItem('tablefolk_failed_models') || '[]') || []).filter(f => f.ua === navigator.userAgent).map(f => f.key); } catch {}
    const key = recommendModel(hw, Object.entries(SUPPORTED_MODELS).map(([key, m]) => ({ key, ...m, failed: failed.includes(key) })), DEFAULT_MODEL);
    if (!chosen && !loaded && key !== currentModelKey) setModel(key, false);
    return { key, hw, applied: !chosen };
  }

  function getModelKey() {
    return currentModelKey;
  }

  return {
    modelKey: currentModelKey,
    load,
    decide,
    isLoaded: () => loaded,
    setModel,
    getModelKey,
    pickForDevice,
    getSupportedModels: () => Object.entries(SUPPORTED_MODELS).map(([key, cfg]) => ({ key, label: cfg.label, engine: cfg.engine, size: cfg.size, needGB: cfg.needGB, fitGB: cfg.fitGB, memGB: cfg.memGB != null ? +(cfg.memGB + (ctxExtraGB[key] || 0)).toFixed(2) : cfg.memGB, memWhy: cfg.memWhy, readGB: cfg.readGB, parallel: cfg.parallel || 1, tightGB: cfg.tightGB, tightNote: cfg.tightNote, hidden: !!cfg.hidden, simple: !!cfg.simple, autoLoad: !!cfg.autoLoad, context: ctxTokens[key] || null })),
    clearConversations: (agentId = null) => { if (getEngineType() === 'litert-lm') clearLiteRTConversations(agentId); },
  };
}
