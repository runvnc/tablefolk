// endpoint-check.js: the "endpoint" brain (your own AI server or an OpenRouter key) is called ready only once it has
// answered, and when it does not, the player is told why in plain words, with the way to the setting (2026-12-20).
//
// Why: a model name saved without an address fell back to this site's '/api/llm/v1'; tablefolk.world (the Cloudflare
// Worker, cloud/worker.js) runs no AI there and answers 403 at once. The brain still said "ready", the capability check
// scored every error (1/10, 0 tokens/s, in 0.1 s: rails) and kept that result, and the characters spoke only their
// prepared lines with nothing on screen to say so.
//
//   resolveBaseURL({ fromLink, saved, serverAI })   the address to use, '' when none is set (never '/api/llm/v1' where
//                                                   this site's server runs no AI)
//   learnServerAI(fetch)                            GET /api/status once: does this site's server run the characters' AI
//   serverAI()                                      what is known of that now (a guess by the host before the answer)
//   placeOf(baseURL)                                the address in words: 'OpenRouter', "this site's server", host/path
//   checkEndpoint(ask, { timeoutMs })               ask(): a short real request through the brain's own path; { ok, ms, text } or
//                                                   { ok: false, code, status, detail }
//   failureText(cfg, r)                             "Your AI server at <address> did not answer (404). The characters are using..."
//   thinkingOff(body, cfg)                          a request that asks the model not to think (OpenRouter: reasoning.enabled false)
//   problem                                         the notice on screen and the top bar's status (browser only)
// No secret goes into any text here: scrub() takes the key and anything shaped like one out.
// Tests: tools/endpoint-check-test.mjs (no browser).

export const OPENROUTER = 'https://openrouter.ai/api/v1';
export const SERVER_PATH = '/api/llm/v1';

// ---- does this site's server run the characters' AI (/api/llm)?
// The Bun server (server/server.js) says so in /api/status (characters.key); the Worker answers site: 'cloudflare'
// and key: false. Until the answer comes: a page on a public host is taken to have none (tablefolk.world).
let known = null;
const publicHost = h => { h = String(h || '').toLowerCase().replace(/^\[|\]$/g, ''); return !(h === 'localhost' || h.endsWith('.localhost') || /^127\./.test(h) || h === '::1' || h === '0.0.0.0' || h.endsWith('.local') || /^(10|192\.168|169\.254)\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)); };
export function serverAI() {
  if (known != null) return known;
  try { if (typeof window !== 'undefined' && typeof window.tablefolkServerAI === 'boolean') return window.tablefolkServerAI; } catch {}
  try { return !publicHost(location.hostname); } catch { return false; }
}
export function setServerAI(v) { known = v == null ? null : !!v; try { if (typeof window !== 'undefined') window.tablefolkServerAI = known; } catch {} }
export async function learnServerAI(f = globalThis.fetch, base = '') {
  if (known != null) return known;
  let yes = false;
  try {
    const r = await f(base + '/api/status', { signal: AbortSignal.timeout(2500) });
    const j = r.ok ? await r.json() : null;
    yes = !!(j && j.site !== 'cloudflare' && j.characters?.key);
  } catch {}
  setServerAI(yes);
  return yes;
}

// the address to use: the link's (?llm=), else the saved one, else this site's server where it runs the AI, else none
export function resolveBaseURL({ fromLink = '', saved = '', serverAI: has = serverAI() } = {}) {
  return String(fromLink || saved || '').trim() || (has ? SERVER_PATH : '');
}

// ---- words
export function placeOf(baseURL) {
  const s = String(baseURL || '').trim(); if (!s) return '';
  if (/openrouter\.ai/i.test(s)) return 'OpenRouter';
  let u; try { u = new URL(s, typeof location !== 'undefined' ? location.href : 'http://localhost/'); } catch { return s.replace(/\/\/[^@/]*@/, '//').replace(/[?#].*$/, ''); }
  try { if (typeof location !== 'undefined' && u.origin === location.origin && u.pathname.startsWith('/api/llm')) return 'this site\'s server'; } catch {}
  return u.host + u.pathname.replace(/\/+$/, '');   // no user:password@, no ?query
}
// a secret never reaches a message or a log: the key itself, then anything that looks like one
export function scrub(text, key = '') {
  let s = String(text ?? '');
  if (key && key.length >= 6) s = s.split(key).join('[key]');
  return s.replace(/\b(sk|rk|pk)-[A-Za-z0-9_\-]{8,}/g, '[key]').replace(/Bearer\s+\S+/gi, 'Bearer [key]');
}
const brief = (s, n = 140) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// an error from a request, sorted: { code, status, detail }
export function reasonOf(e, key = '') {
  if (!e) return { code: 'empty' };
  if (e.code && !e.status && !(e instanceof Error)) return e;
  const status = +e.status || +(/\((\d{3})\)/.exec(e.message || '')?.[1]) || 0;
  const body = e.body?.error?.message || e.body?.message || (typeof e.body === 'string' ? e.body : '');
  const detail = brief(scrub(body || String(e.message || e).replace(/^LLM request failed \(\d+\):\s*/, ''), key));
  if (status) return { code: 'http', status, detail };
  if (e.name === 'TimeoutError' || /timed? ?out/i.test(e.message || '')) return { code: 'timeout' };
  if (e.name === 'AbortError') return { code: 'timeout' };
  return { code: 'unreachable', detail };   // TypeError: Failed to fetch (nothing there, CORS, a blocked local address)
}

export function failureText(cfg = {}, r = {}) {
  const place = placeOf(cfg.baseURL), model = cfg.model ? ` (${cfg.model})` : '';
  const who = place === 'OpenRouter' ? `OpenRouter${model}` : place === 'this site\'s server' ? `This site's server${model}` : place ? `Your AI server at ${place}${model}` : '';
  const tail = ' The characters are using their prepared lines.';
  if (r.code === 'unset' || !place) return `The characters are set to use your own AI server or OpenRouter key, but no address is saved${model}.` + tail;
  if (r.code === 'http') {
    const d = r.detail && !/^\d{3}$/.test(r.detail) ? ': ' + r.detail : '';
    const what = r.status === 401 || r.status === 403 ? `refused the request (${r.status}${d})`
      : r.status === 402 ? `asked for payment (402${d})`
      : r.status === 429 ? `is busy or over its limit (429${d})`
      : `did not answer (${r.status}${d})`;
    return `${who} ${what}.` + tail;
  }
  if (r.code === 'timeout') return `${who} did not answer in ${Math.round((r.ms || 45000) / 1000)} s.` + tail;
  if (r.code === 'empty') return `${who} answered with nothing (0 tokens).` + tail;
  return `${who} could not be reached${r.detail ? ' (' + r.detail + ')' : ''}: nothing answered there, or the browser blocked it.` + tail;
}

// ---- the check: a short, real request through the brain's own path (thinking off, room if it thinks anyway)
export const CHECK_MESSAGES = [{ role: 'system', content: 'Answer in one or two words.' }, { role: 'user', content: 'Say hello.' }];
export async function checkEndpoint(ask, { timeoutMs = 45000, key = '' } = {}) {
  const t0 = Date.now(); let timer;
  try {
    const text = await Promise.race([ask(), new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('timed out'), { name: 'TimeoutError' })), timeoutMs); })]);
    const ms = Date.now() - t0;
    if (!String(text ?? '').trim()) return { ok: false, code: 'empty', ms };
    return { ok: true, ms, text: String(text).trim().slice(0, 60) };
  } catch (e) {
    const r = reasonOf(e, key); return { ok: false, ...r, ms: r.code === 'timeout' ? timeoutMs : Date.now() - t0 };
  } finally { clearTimeout(timer); }
}

// asked not to think: OpenRouter takes reasoning.enabled; llama.cpp, vLLM, Ollama and the like chat_template_kwargs;
// api.openai.com rejects fields it does not know
// (OpenRouter itself, or this site's own relay to it. A "/" in the model's name says nothing: `llama serve -hf org/repo` and vLLM
// name local models so, were asked OpenRouter's way, and thought for 19 s before an empty answer, 2026-12-22)
export const viaOpenRouter = (cfg = {}) => /openrouter\.ai/i.test(cfg.baseURL || '') || /\/api\/llm\//i.test((cfg.baseURL || '') + '/') && /\//.test(cfg.model || '');
export function thinkingOff(body, cfg = {}) {
  const strict = /api\.openai\.com/i.test(cfg.baseURL || '');
  const openRouter = viaOpenRouter(cfg);
  if (openRouter) body.reasoning = { enabled: false };
  else if (!strict) body.chat_template_kwargs = { enable_thinking: false };
  return { strict, openRouter };
}

// ---- on screen (browser only): the notice, the top bar's status, the diagnostics' line
export const problem = {
  text: '', active: false, shown: '',
  // fail: the brain did not answer (at load, or a turn later)
  report(text, { status = true } = {}) {
    this.active = true; this.text = text;
    if (typeof document === 'undefined') return;
    if (status) { const st = document.getElementById('brainStatus'); if (st) st.textContent = text; }
    if (this.shown !== text) { this.shown = text; try { window.tablefolkDiag?.note('brain', text); } catch {} }
    this.show();
  },
  // it answers again
  clear(readyText) {
    if (!this.active) return;
    this.active = false; this.text = ''; this.shown = '';
    if (typeof document === 'undefined') return;
    if (readyText) { const st = document.getElementById('brainStatus'); if (st) st.textContent = readyText; }
    document.getElementById('brainProblem')?.remove();
  },
  show() {
    if (typeof document === 'undefined' || !this.text) return;
    let box = document.getElementById('brainProblem');
    if (!box) {
      box = document.createElement('div'); box.id = 'brainProblem'; box.setAttribute('role', 'alert');
      box.style.cssText = 'position:fixed;top:56px;left:50%;transform:translateX(-50%);z-index:9000;width:min(560px,92vw);box-sizing:border-box;padding:10px 14px;border-radius:9px;background:#2b1712;border:1px solid #d9774e;color:#fbeee4;font:14px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.5);display:flex;gap:10px;align-items:flex-start';
      box.innerHTML = '<span aria-hidden="true" style="font-size:18px;line-height:1.1">⚠</span><div style="flex:1 1 auto;min-width:0"><div class="bp-text"></div><div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button type="button" data-bp="open" style="width:auto;white-space:nowrap;font:inherit;padding:4px 11px;border-radius:6px;border:1px solid #f0b08f;background:#7a3a24;color:#fff;cursor:pointer">Change the AI setting</button><button type="button" data-bp="retry" style="width:auto;white-space:nowrap;font:inherit;padding:4px 11px;border-radius:6px;border:1px solid rgba(255,255,255,.3);background:none;color:inherit;cursor:pointer">Try again</button></div></div><button type="button" data-bp="close" aria-label="close" style="width:auto;flex:none;font:inherit;background:none;border:0;color:inherit;opacity:.7;cursor:pointer;font-size:18px;line-height:1">×</button>';
      box.addEventListener('click', e => {
        const b = e.target.closest('[data-bp]'); if (!b) return;
        if (b.dataset.bp === 'close') box.remove();
        if (b.dataset.bp === 'open') { box.remove(); window.tablefolkOpenEndpoint?.(); }
        if (b.dataset.bp === 'retry') { box.remove(); window.tablefolkRetryEndpoint?.(); }
      });
      document.body.appendChild(box);
    }
    box.querySelector('.bp-text').textContent = this.text;
  },
};
try { if (typeof window !== 'undefined') window.tablefolkBrainProblem = problem; } catch {}
