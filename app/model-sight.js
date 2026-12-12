/* model-sight.js -- does a model take pictures? For the characters' brains
 * (app/sight.js) and the world builder's agent (worldgen-agent.js view_map).
 *
 *   import { modelSees, nameSees } from '/app/model-sight.js';
 *   await modelSees({ baseURL, apiKey, model })  -> { sees: true|false, how }
 *   nameSees(model)                              -> true | false | null (can't tell)
 *
 * In order: the server's own word (llama.cpp's GET /props: "modalities":
 * {"vision": true}), the model list (GET /models: OpenRouter's
 * "architecture": {"input_modalities": [... "image"]}, LM Studio's
 * "capabilities" / "type": "vlm", Ollama-style "capabilities": ["vision"]),
 * then the model's name. The answer is kept per server and model for this
 * page (and in localStorage for a day, so a reload asks no one).
 * With this Tablefolk server's proxy (/api/llm/v1) and no model named, the
 * server's own model (GET /api/status) is the one looked up.
 * The player can override it: localStorage tablefolk_sight = "on" | "off".
 *
 * An ES module with no game globals; plain fetch with short timeouts.
 */
const CACHE_KEY = 'tablefolk_model_sight';
const DAY = 864e5;
const mem = new Map();

// Names that take images, and names that are known not to (text-only builds of
// families that also come with sight). null: the name says nothing.
const SEES = /(\bvl\b|-vl-|vl-|vision|llava|pixtral|gpt-4o|gpt-4\.1|gpt-5|\bo[34]\b|o4-mini|claude|gemini|gemma-?3(?!n)[^/]*?(4b|12b|27b)|gemma-?4[^/]*?(12b|26b|27b|31b|a4b)|qwen2\.5-vl|qwen3-vl|qwen-?3\.5|qwen3\.6|internvl|minicpm-v|molmo|idefics|smolvlm|phi-?[34](\.\d)?-(multimodal|vision)|llama-?4|llama-3\.2-(11|90)b-vision|mistral-(small|medium)-3|kimi-(k2\.5|vl)|glm-4\.\dv|step3|omni|lfm.*vl|grok-(2-vision|4))/i;
const BLIND = /(-it-web|text-only|\btext\b|coder|embed|whisper|tts|deepseek-(r1|v3|chat)|gpt-oss|qwen3-(coder|\d+b)(?!.*vl)|lfm\d?-\d)/i;

export function nameSees(model) {
  const m = String(model || '').toLowerCase();
  if (!m) return null;
  if (BLIND.test(m) && !/vl|vision/.test(m)) return false;
  if (SEES.test(m)) return true;
  return null;
}

function override() {
  try { const v = localStorage.getItem('tablefolk_sight'); return v === 'on' ? true : v === 'off' ? false : null; } catch { return null; }
}
function stored(key) {
  try { const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); const e = all[key]; return e && Date.now() - e.at < DAY ? e : null; } catch { return null; }
}
function store(key, v) {
  try { const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); all[key] = { ...v, at: Date.now() }; localStorage.setItem(CACHE_KEY, JSON.stringify(all)); } catch {}
}
async function getJSON(url, apiKey, ms = 4000) {
  const r = await fetch(url, { headers: apiKey ? { Authorization: 'Bearer ' + apiKey } : {}, signal: AbortSignal.timeout(ms), cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
// one entry of a /models list says whether it takes images (null: it doesn't say)
function entrySees(e) {
  if (!e || typeof e !== 'object') return null;
  const mods = e.architecture?.input_modalities || e.input_modalities || e.modalities?.input;
  if (Array.isArray(mods)) return mods.some(x => /image|vision/i.test(String(x)));
  if (typeof e.architecture?.modality === 'string') return /image/.test(e.architecture.modality.split('->')[0]);
  const caps = e.capabilities;
  if (Array.isArray(caps)) return caps.some(x => /vision|image/i.test(String(x)));
  if (caps && typeof caps === 'object' && 'vision' in caps) return !!caps.vision;
  if (e.type === 'vlm') return true;
  if (e.type === 'llm') return false;
  return null;
}

export async function modelSees({ baseURL = '', apiKey = '', model = '' } = {}) {
  const forced = override(); if (forced != null) return { sees: forced, how: 'the player' };
  const base = String(baseURL || '').replace(/\/+$/, '');
  const key = base + '|' + model;
  if (mem.has(key)) return mem.get(key);
  const keep = v => { mem.set(key, v); if (v.how !== 'unknown') store(key, v); return v; };
  const old = stored(key); if (old) { mem.set(key, { sees: old.sees, how: old.how }); return mem.get(key); }
  const p = (async () => {
    // this Tablefolk server's proxy with no model named: the server's own model (GET /api/status)
    if (!model && /\/api\/llm\/v1$/.test(base)) {
      try { const st = await getJSON(base.replace(/\/api\/llm\/v1$/, '/api/status'), '', 2500); model = st?.characters?.model || ''; } catch {}
    }
    // llama.cpp (and servers that copy it): /props at the root, beside /v1
    try {
      const root = base.replace(/\/v1$/, '');
      const d = await getJSON(root + '/props', apiKey, 2500);
      if (d?.modalities && typeof d.modalities === 'object') return keep({ sees: !!d.modalities.vision, how: 'the server (/props)' });
    } catch {}
    // OpenRouter's public list knows every model; elsewhere the server's own /models
    const list = /openrouter\.ai/.test(base) ? 'https://openrouter.ai/api/v1/models' : base + '/models';
    try {
      const d = await getJSON(list, /openrouter\.ai/.test(base) ? '' : apiKey, 6000);
      const all = d?.data || d?.models || (Array.isArray(d) ? d : []);
      const e = all.find(x => (x.id || x.name || x.model) === model) || (all.length === 1 ? all[0] : null);
      const v = entrySees(e);
      if (v != null) return keep({ sees: v, how: 'the model list' });
    } catch {}
    const n = nameSees(model || (base.includes('/api/llm') ? '' : base));
    return keep(n == null ? { sees: false, how: 'unknown' } : { sees: n, how: 'its name' });
  })();
  mem.set(key, p);
  const v = await p; mem.set(key, v); return v;
}
