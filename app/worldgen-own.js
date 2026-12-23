/* worldgen-own.js -- the world builder with the visitor's own model: their
 * OpenRouter key, or any OpenAI-compatible server (a local one too). The page
 * calls the model itself, so the key never reaches the Tablefolk server; the
 * server only hands out the prompt (POST /api/worldgen/messages: the same
 * messages its own model would get) and checks the answer (POST /api/finish,
 * the same checks, one repair round with its problems).
 *
 *   window.tfOwnModel = {
 *     get(p?), set(cfg)        { provider: 'openrouter'|'custom', baseURL, apiKey, model, useForPlay, context }
 *                              (key and model kept per provider; get('openrouter') reads that one's; 'custom'
 *                              is the builder's "Local server", http://localhost:8080/v1 until changed)
 *     forgetKey(p), chooseModel(url, model), chosenModel(url)   a provider's key; the model picked per server address
 *     isHosted(), hostKind(host), access(url), watchAccess(url, cb)   a public site reaching this device or the
 *                              local network: the browser's permission ('loopback-network' / 'local-network'),
 *                              Safari; {level: ok|prompt|denied|safari, text, cmd}
 *     probe(base, key), listModels(base, key), detect({url, key, onAsk}), why(result)   GET <base>/models at an
 *                              address, or at the usual local servers' (llama-server / Basalt 8080, Strata 8791, vLLM / oMLX 8000,
 *                              LM Studio 1234, Ollama 11434, text-generation-webui 5000; nothing there: a wider
 *                              scan of EXTRA_PORTS), and a line about a failure
 *     modelInfo(cfg?)          { context, maxOutput, tools, source }: what the provider reports (answers get
 *                              what the window leaves, within the model's limit; 32768 when nothing says)
 *                              (this browser's localStorage, 'tablefolk_own_model')
 *     signIn()                 OpenRouter's sign-in (OAuth PKCE): back here with a key of your own
 *     finishSignIn({share})    on return (?code=...): trades the code for the key; true when it did (share: the
 *                              key only, the builder's provider stays)
 *     run(prompt, mode, emit, {agent, sections, shape})  build a world (agent: the tool-calling agent, worldgen-agent.js); emit like the server's stream: 'progress'
 *                              {stage, chars, thought, preview, model}, 'done' {scenario, code, link, ms, model}, 'failed' {error}
 *     revise(scenario, request, emit, {agent, review})   the same for "ask the AI for changes" (agent: the same
 *                              session; review {round, rounds, history}: a "Look it over" round by the agent)
 *     critique(body, image, say)  one review round of the builder's agent: {text, sawImage, ms, model}
 *   }
 *
 * The characters' model is kept apart from the builder's (2026-12-20): the
 * builder's world-writing model ('models') and the characters' one ('play', per
 * provider) never overwrite each other; the key and the local server's address
 * are shared with the game's Settings ("The characters' AI", characters-ai.js).
 *     playModel(p), setPlayModel(p, m)   the characters' model on a provider (OpenRouter: PLAY_MODEL until one is picked)
 *     share({provider, apiKey, baseURL})  a key or address set in the game: the builder sees it (its own choice stays)
 *     usePlay(p, {model, apiKey, baseURL})  the characters on that provider and model ('tablefolk_llm_endpoint', 'tablefolk_model')
 *     PLAY_MODELS                         the short recommended list for the characters on OpenRouter (Qwen 4 first)
 * "Also for the characters" (useForPlay) points the game's endpoint brain
 * (agent-brain.js, 'tablefolk_llm_endpoint') at the same provider and key with
 * the characters' model on it (never the builder's), and picks that brain.
 * Once per browser: a characters' model that is exactly the old automatic
 * default (Gemma 4 26B A4B, written by the old "use OpenRouter (signed in)" and
 * this checkbox, never picked) moves to Qwen 4 35B A3B ('playMoved' says so).
 */
(function () {
  const KEY = 'tablefolk_own_model', VERIFIER = 'tablefolk_or_verifier';
  const OPENROUTER = 'https://openrouter.ai/api/v1';
  const PLAY_MODEL = 'qwen/qwen4-35b-a3b';   // the characters' default on OpenRouter (2026-12-20; it was Gemma 4 26B A4B)
  const OLD_PLAY_MODEL = 'google/gemma-4-26b-a4b-it';
  // the characters' recommended models on OpenRouter, first the default (any id can still be typed)
  const PLAY_MODELS = [
    { id: PLAY_MODEL, label: 'Qwen 4 35B A3B (default)' },
    { id: 'prism-ml/ternary-bonsai-2-27b', label: 'Bonsai 2 27B' },
    { id: 'deepseek/deepseek-v4.1-flash-1017', label: 'DeepSeek V4.1 Flash' },
    { id: OLD_PLAY_MODEL, label: 'Gemma 4 26B A4B' },
  ];
  const CLIENT = '/libs/brain/engines/openai.js';

  // Kept per provider: the key and the model of each ('keys', 'models'); the
  // local server's address stays while OpenRouter is picked. A browser with
  // nothing saved starts on a local server at http://localhost:8080/v1.
  const LOCAL_URL = 'http://localhost:8080/v1';
  function raw() { let c = {}; try { c = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {} return c; }
  // get(): the chosen provider; get('openrouter'|'custom'): that one's settings
  function get(which) {
    const c = raw(), cur = c.provider === 'openrouter' ? 'openrouter' : 'custom', provider = which === 'openrouter' || which === 'custom' ? which : cur;
    const apiKey = c.keys?.[provider] ?? (provider === cur ? c.apiKey : '');
    const model = c.models?.[provider] ?? (provider === cur ? c.model : '');
    return { provider, baseURL: provider === 'openrouter' ? OPENROUTER : String(c.baseURL || LOCAL_URL), apiKey: String(apiKey || ''), model: String(model || ''), useForPlay: !!c.useForPlay, context: +c.context > 0 ? +c.context : null };
  }
  function set(cfg) {
    const old = raw(), from = get();
    // another provider: its own key and model, unless given
    const c = { ...(cfg.provider && cfg.provider !== from.provider ? get(cfg.provider) : from), ...cfg };
    const keys = { ...(old.keys || {}), [c.provider]: c.apiKey }, models = { ...(old.models || {}), [c.provider]: c.model };
    const baseURL = c.provider === 'custom' ? c.baseURL : String(old.baseURL || '');
    try { localStorage.setItem(KEY, JSON.stringify({ provider: c.provider, baseURL, apiKey: c.apiKey, model: c.model, keys, models, useForPlay: !!c.useForPlay, context: +c.context > 0 ? +c.context : null })); } catch {}
    // "also for the characters": the same provider and key, with the characters' own model on it (never the builder's)
    if (c.useForPlay && (c.apiKey || c.provider === 'custom')) writePlay(c.provider, { baseURL: c.baseURL, apiKey: c.apiKey, model: playModel(c.provider) || c.model });
    return c;
  }
  // ---- the characters' model, per provider (kept apart from the builder's) ----
  function playModel(provider) {
    const c = raw(), m = c.play?.[provider];
    if (m) return String(m);
    if (provider === 'openrouter') return PLAY_MODEL;
    return provider === 'custom' ? chosenModel(get('custom').baseURL) || '' : '';
  }
  function setPlayModel(provider, model) {
    const c = raw(); c.play = { ...(c.play || {}), [provider]: String(model || '') };
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {}
  }
  // a key or an address set in the game: shared with the builder, whose own provider and model stay as they are
  function share({ provider, apiKey, baseURL } = {}) {
    if (provider !== 'openrouter' && provider !== 'custom') return;
    const c = raw(), cur = c.provider === 'openrouter' ? 'openrouter' : 'custom';
    if (apiKey !== undefined) { c.keys = { ...(c.keys || {}), [provider]: String(apiKey || '') }; if (cur === provider) c.apiKey = String(apiKey || ''); }
    if (provider === 'custom' && baseURL) c.baseURL = normURL(baseURL);
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {}
  }
  function writePlay(provider, { baseURL, apiKey, model }) {
    try {
      localStorage.setItem('tablefolk_llm_endpoint', JSON.stringify({ baseURL: provider === 'openrouter' ? OPENROUTER : String(baseURL || ''), apiKey: String(apiKey || ''), model: String(model || '') }));
      localStorage.setItem('tablefolk_model', 'endpoint');
    } catch {}
  }
  // the characters on this provider and model (the game's Settings): saved; the game then loads it (no reload here)
  function usePlay(provider, { model, apiKey, baseURL } = {}) {
    if (provider === 'openrouter' || provider === 'custom') {
      share({ provider, apiKey, baseURL });
      if (model) setPlayModel(provider, model);
      // the builder's "also for the characters" stays on only while it names this provider
      const c = raw(); c.useForPlay = !!c.useForPlay && (c.provider === 'openrouter' ? 'openrouter' : 'custom') === provider;
      try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {}
    }
    writePlay(provider, { baseURL, apiKey, model });
  }
  // once per browser: the old automatic default (never picked) becomes the new one
  (function migratePlay() {
    const c = raw(); if (c.playMigrated) return;
    let ep = {}; try { ep = JSON.parse(localStorage.getItem('tablefolk_llm_endpoint') || '{}') || {}; } catch {}
    // written by the old code only: the old "use OpenRouter (signed in)" and the builder's checkbox both set useForPlay and
    // wrote PLAY_MODEL whatever was chosen; a model picked in the old endpoint box never set useForPlay
    if (ep.model === OLD_PLAY_MODEL && /openrouter\.ai/.test(ep.baseURL || '') && c.useForPlay && !c.play?.openrouter) {
      ep.model = PLAY_MODEL; c.playMoved = { from: OLD_PLAY_MODEL, to: PLAY_MODEL };
      try { localStorage.setItem('tablefolk_llm_endpoint', JSON.stringify(ep)); } catch {}
    }
    if (!Object.keys(c).length && !ep.model) return;   // nothing saved yet: nothing to move
    c.playMigrated = 1;
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {}
  })();
  // forget one provider's key (the game's "forget the key" is OpenRouter's)
  function forgetKey(provider = 'openrouter') {
    const c = raw(); c.keys = { ...(c.keys || {}), [provider]: '' };
    if ((c.provider === 'openrouter' ? 'openrouter' : 'custom') === provider) c.apiKey = '';
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {}
  }
  // the model the visitor picked for a server address (kept when its list is read again)
  const CHOICE = 'tablefolk_own_model_choice';
  const choices = () => { try { return JSON.parse(localStorage.getItem(CHOICE) || '{}') || {}; } catch { return {}; } };
  const normURL = u => String(u || '').trim().replace(/\/+$/, '');
  function chooseModel(url, model) { const c = choices(); if (model) c[normURL(url)] = model; else delete c[normURL(url)]; try { localStorage.setItem(CHOICE, JSON.stringify(c)); } catch {} }
  const chosenModel = url => choices()[normURL(url)] || '';

  // ---- reaching a server on this device or the local network ----
  // A page on a public website (tablefolk.world) needs the browser's permission
  // to reach http://localhost ('loopback-network', Chrome and Firefox) or a
  // private address ('local-network'); requests made before the visitor
  // allows it never reach the server. Safari blocks https -> http://localhost
  // outright (mixed content). Test overrides in the page's address:
  // ?hosted=1 (act as a public site), ?lna=prompt|granted|denied, ?safari=1.
  const T = new URLSearchParams(location.search);
  const DOCKER = 'docker run --rm -p 127.0.0.1:8000:8000 runvnc/tablefolk';
  function hostKind(host) {
    const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (h === 'localhost' || h.endsWith('.localhost') || /^127\./.test(h) || h === '::1' || h === '0.0.0.0') return 'loopback';
    if (h.endsWith('.local') || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^169\.254\./.test(h) || /^f[cd][0-9a-f]{0,2}:/.test(h) || /^fe80:/.test(h)) return 'lan';
    return 'public';
  }
  const isHosted = () => T.get('hosted') === '1' || hostKind(location.hostname) === 'public';
  function browserName() {
    const u = navigator.userAgent;
    if (T.get('safari') === '1' || /iPhone|iPad|iPod/.test(u)) return 'safari';   // every browser on iOS is Safari underneath
    if (/Firefox\//.test(u)) return 'firefox';
    if (/Chrome|Chromium|Edg\//.test(u)) return 'chrome';
    if (/Safari\//.test(u)) return 'safari';
    return 'other';
  }
  async function permission(target) {
    if (['prompt', 'granted', 'denied'].includes(T.get('lna'))) return { state: T.get('lna'), status: null };
    for (const name of target === 'lan' ? ['local-network', 'local-network-access'] : ['loopback-network', 'local-network-access']) {
      try { const status = await navigator.permissions.query({ name }); return { state: status.state, status }; } catch {}
    }
    return { state: 'unknown', status: null };
  }
  // What stands between this page and the server at url:
  // { level: 'ok'|'prompt'|'denied'|'safari', text, cmd (the Docker line, when it helps), target, status }
  async function access(url) {
    let u; try { u = new URL(url); } catch { return { level: 'ok' }; }
    const target = hostKind(u.hostname);
    if (!isHosted() || target === 'public') return { level: 'ok', target };
    const lan = target === 'lan', b = browserName();
    if (b === 'safari' && u.protocol === 'http:' && (location.protocol === 'https:' || T.has('hosted')))
      return { level: 'safari', target, cmd: DOCKER, text: `Safari cannot reach servers on ${lan ? 'your local network' : 'this computer'} from a website. Use Chrome or Firefox, or run Tablefolk on your computer with Docker, then open http://localhost:8000/:` };
    const { state, status } = await permission(target);
    const what = lan ? 'devices on your local network' : 'apps on this device';
    if (state === 'prompt') return { level: 'prompt', target, status, text: `Your browser will ask to allow this site to reach ${what}: choose Allow.` };
    if (state === 'denied') {
      const chrome = `click the site-information icon at the left of the address bar → “${lan ? 'Local network' : 'Apps on device'}” → Allow (not listed there? choose “Site settings” in that panel), then reload this page`;
      const firefox = `click the blocked-permission icon in the address bar (or the lock icon) and clear the block (or Settings → Privacy & Security → Permissions → “${lan ? 'Local network devices' : 'Device apps and services'}” → Settings…), then reload this page`;
      const how = b === 'chrome' ? 'To allow it: ' + chrome : b === 'firefox' ? 'To allow it: ' + firefox : `To allow it in Chrome: ${chrome}. In Firefox: ${firefox}`;
      return { level: 'denied', target, status, cmd: DOCKER, text: `Your browser blocks this site from reaching ${what}. ${how}. Or run Tablefolk on your computer with Docker, then open http://localhost:8000/:` };
    }
    return { level: 'ok', target, status };
  }
  // access(url) now and again whenever the browser's permission changes
  let watched = null;
  async function watchAccess(url, cb) {
    if (watched) watched.onchange = null;
    const a = await access(url); cb(a);
    watched = a.status || null;
    if (watched) watched.onchange = () => access(url).then(cb);
    return a;
  }

  // ---- what answers at an address: GET <base>/models ----
  // { base, status: 'ok' (kind, models) | 'key' (wants a key) | 'cors' (answered, refuses this site) |
  //   'none' (nothing answered) | 'unreachable' (nothing, or it refuses this site: a cross-origin isolated
  //   page cannot tell these apart) | 'timeout' | 'notopenai' (answered, no model list; tablefolk: it is Tablefolk) |
  //   'self' (this Tablefolk) | 'blocked' (the browser's permission or Safari: access) }
  // the usual ports first; when none of them has a model server, a wider second scan (EXTRA_PORTS)
  const PORTS = [[8080, 'Strata or llama-server'], [9931, 'llama-server'], [8791, 'Strata'], [8000, 'vLLM (or oMLX)'], [1234, 'LM Studio'], [11434, 'Ollama'], [5000, 'text-generation-webui']];
  const EXTRA_PORTS = [[10240, 'oMLX'], [5001, 'KoboldCpp'], [1337, 'Jan'], [39281, 'Jan'], [4891, 'GPT4All'], [52415, 'exo'], [8081, ''], [8082, ''], [8001, ''], [8002, ''], [8888, ''], [9000, ''], [3000, ''], [7860, ''], [8880, '']];
  function kindOf(d, base, headers) {
    const list = d?.data || [], owners = list.map(m => String(m.owned_by || '')).join(' ');
    const srv = headers ? [headers.get('server'), headers.get('x-powered-by')].filter(Boolean).join(' ') : '';
    const sig = owners + ' ' + srv;
    if (/strata/i.test(sig)) return 'Strata';
    if (/llamacpp|llama\.cpp/i.test(sig) || (Array.isArray(d?.models) && list.some(m => m.meta))) return 'llama-server';
    if (/vllm/i.test(sig)) return 'vLLM';
    if (/omlx/i.test(sig)) return 'oMLX';
    if (/lm.?studio/i.test(sig) || /organization_owner/.test(owners)) return 'LM Studio';
    if (/ollama/i.test(sig) || /\blibrary\b/.test(owners)) return 'Ollama';
    const rawHdr = headers ? (headers.get('server') || headers.get('x-powered-by') || '').trim() : '';
    if (rawHdr) return rawHdr.slice(0, 48);
    let port = ''; try { port = +new URL(base).port; } catch {}
    const guess = [...PORTS, ...EXTRA_PORTS].find(p => p[0] === port && p[1]);
    return guess ? 'probably ' + guess[1] : 'OpenAI-compatible server';
  }
  // the models that can write first: a list can start with an embedding, speech or picture model (oMLX lists them
  // all, by name, with a model_type), and the first one is what gets picked
  const NOT_CHAT = /embed|rerank|\bbge\b|bge-|whisper|parakeet|\btts\b|kokoro|\basr\b|\bocr\b|markitdown|stable-diffusion|\bflux\b|macos.?say/i;
  const canChat = m => { const t = String(m.model_type || m.type || ''); return t ? /llm|vlm|chat|language/i.test(t) : !NOT_CHAT.test(m.id); };
  // (a decision model only picks from lists, it cannot write: app/decider-server.js uses it)
  const decides = m => { const o = m?.architecture?.output_modalities; return Array.isArray(o) && o.includes('decisions') && !o.includes('text'); };
  const chatFirst = list => { const l = list.filter(m => m?.id && !decides(m)); return [...l.filter(canChat), ...l.filter(m => !canChat(m))]; };
  async function isTablefolk(base) {
    try { const r = await fetch(new URL(base).origin + '/app/preflight.js', { signal: AbortSignal.timeout(1500), cache: 'no-store' }); return r.ok && /DEV FLAGS/.test(await r.text()); } catch { return false; }
  }
  // Reading the list (a plain GET) needs no permission beforehand; a build's JSON POST does: the browser first asks
  // the server (OPTIONS, the CORS preflight), and a server can allow the one and not the other. So: the same kind of
  // request with an empty body. Any readable answer (it refuses the body: 400, 422) means builds get through.
  const postOK = new Map();   // asked once per server and key while it answers yes (the page re-reads the list several times)
  async function postAllowed(base, key = '', ms = 6000) {
    const k = normURL(base) + '|' + key;
    if (!postOK.has(k)) { const p = askPost(base, key, ms); postOK.set(k, p); p.then(ok => { if (ok !== true) postOK.delete(k); }); }
    return postOK.get(k);
  }
  async function askPost(base, key, ms) {
    try { await fetch(normURL(base) + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: '{}', signal: AbortSignal.timeout(ms), cache: 'no-store' }); return true; }
    catch (e) { return e?.name === 'TimeoutError' || e?.name === 'AbortError' ? null : false; }   // null: no answer in time, not known
  }
  const postBlocked = base => `the server at ${base} lets this page read its models but not send it work: either it refuses the browser's check before a POST (CORS: it must allow POST requests and the Content-Type and Authorization headers from ${location.origin}), or it fails on every such request`;
  async function probe(base, key = '', ms = 1500) {
    base = normURL(base);
    try { if (new URL(base).origin === location.origin) return { base, status: 'self' }; } catch { return { base, status: 'none' }; }
    const url = base + '/models';
    try {
      const r = await fetch(url, { headers: key ? { Authorization: 'Bearer ' + key } : {}, signal: AbortSignal.timeout(ms), cache: 'no-store' });
      if (r.status === 401 || r.status === 403) return { base, status: 'key', http: r.status };
      const d = r.ok ? await r.json().catch(() => null) : null;
      if (!d || !Array.isArray(d.data)) return { base, status: 'notopenai', http: r.status, tablefolk: await isTablefolk(base) };
      return { base, status: 'ok', kind: kindOf(d, base, r.headers), models: chatFirst(d.data).map(m => m.id), decider: d.data.find(decides)?.id || '' };
    } catch (e) {
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return { base, status: 'timeout' };
      // a page that is not cross-origin isolated can tell "refused this site" from "nothing there":
      // a no-cors request gets an (unreadable) answer from a server that is there
      if (!self.crossOriginIsolated) {
        try { await fetch(url, { mode: 'no-cors', signal: AbortSignal.timeout(ms), cache: 'no-store' }); return { base, status: 'cors' }; } catch { return { base, status: 'none' }; }
      }
      return { base, status: 'unreachable' };
    }
  }
  // the models at one address, for the model field: probe() plus the browser's permission
  async function listModels(base, key = '') {
    const a = await access(base);
    if (a.level === 'safari' || a.level === 'denied') return { base: normURL(base), status: 'blocked', access: a };
    return { ...(await probe(base, key, a.level === 'prompt' ? 60000 : 4000)), access: a };
  }
  // hosted and the browser has not decided: one request makes it ask; wait (up to a minute) for the answer
  async function askPermission(a, base) {
    const trigger = fetch(normURL(base) + '/models', { signal: AbortSignal.timeout(60000), cache: 'no-store' }).catch(() => {});
    if (!a.status) { await trigger; return; }
    const t0 = Date.now();
    while (a.status.state === 'prompt' && Date.now() - t0 < 60000) await new Promise(r => setTimeout(r, 400));
  }
  // Detect: the usual local servers and the address typed (with its key), in parallel.
  // onAsk(): called while the browser asks for its permission.
  async function detect({ url = '', key = '', onAsk } = {}) {
    const typed = normURL(url);
    const bases = [...new Set([/^https?:\/\//.test(typed) ? typed : '', ...PORTS.map(([p]) => `http://localhost:${p}/v1`)].filter(Boolean))];
    let a = await access('http://localhost/');
    if (a.level === 'prompt') { onAsk?.(a); await askPermission(a, bases.find(b => hostKind(new URL(b).hostname) === 'loopback') || bases[0]); a = await access('http://localhost/'); }
    const one = async b => {
      const kind = hostKind(new URL(b).hostname);
      if (kind === 'loopback' && (a.level === 'denied' || a.level === 'safari')) return { base: b, status: 'blocked', access: a };
      if (kind !== 'loopback') return listModels(b, b === typed ? key : '');
      return probe(b, b === typed ? key : '');
    };
    let results = await Promise.all(bases.map(one));
    // nothing found on the usual ports: scan the less common ones too (Strata 8791 is in the first list)
    let wider = false;
    if (!results.some(r => r.status === 'ok') && a.level !== 'denied' && a.level !== 'safari') {
      wider = true;
      const more = EXTRA_PORTS.map(([p]) => `http://localhost:${p}/v1`).filter(b => !bases.includes(b));
      results = results.concat(await Promise.all(more.map(one)));
    }
    return { results, access: a, wider, isolated: !!self.crossOriginIsolated, origin: location.origin };
  }
  // How to let this page in (CORS), per server: an info card of <details> (checked 2026-12-07 against each
  // server's source and docs). open: the server to show opened (a Detect kind, e.g. 'Strata').
  function corsHelp(open = '') {
    const o = location.origin, host = location.host, e = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const c = s => '<code>' + e(s) + '</code>', pre = s => '<pre>' + e(s) + '</pre>';
    const S = [
      ['Strata', 'Off until the page is listed in the model\'s config.', [
        'Open the model\'s config file, <b>strata-&lt;model&gt;.json</b> in Strata\'s install folder:<ul><li>Linux and Mac: ' + c('~/.local/share/strata/install/') + ' (or ' + c('$XDG_DATA_HOME/strata/install/') + ')</li><li>Windows: ' + c('%LOCALAPPDATA%\\Strata\\install\\') + '</li><li>Installed somewhere else, or ' + c('STRATA_INSTALL_DIR') + ' set: the ' + c('install') + ' folder there.</li></ul>On Linux or Mac, ' + c('ls ~/.local/share/strata/install/strata-*.json') + ' lists them. Not ' + c('run-defaults.json') + ' or the launch presets: they cannot hold this key.',
        'Add this key (to the top-level object):' + pre('"cors_origins": ["' + o + '"]'),
        'Stop Strata and start it again (' + c('strata launch') + ' copies the file at each start).']],
      ['llama-server (llama.cpp)', 'Open to every page by default.', [
        'If it was started with ' + c('--tools') + ', ' + c('--agent') + ' or MCP servers, it allows only its own page: add ' + c('--cors-origins ' + o) + ' to its command line (or set ' + c('LLAMA_ARG_CORS_ORIGINS=' + o) + ') and start it again.']],
      ['Ollama', 'Allows only localhost pages by default; the setting is OLLAMA_ORIGINS.', [
        '<b>Linux</b> (the service): ' + c('sudo systemctl edit ollama.service') + ', add under ' + c('[Service]') + ':' + pre('Environment="OLLAMA_ORIGINS=' + o + '"') + 'then ' + c('sudo systemctl daemon-reload && sudo systemctl restart ollama') + '.',
        '<b>Mac</b> (the app): ' + c('launchctl setenv OLLAMA_ORIGINS "' + o + '"') + ' in Terminal, then quit Ollama from the menu bar and open it again (again after a restart of the Mac).',
        '<b>Windows</b>: quit Ollama from the taskbar; Settings → search "environment variables" → Edit environment variables for your account → New: ' + c('OLLAMA_ORIGINS') + ' = ' + c(o) + '; start Ollama again.']],
      ['LM Studio', 'Off by default.', [
        'Developer tab → server settings → turn on <b>Enable CORS</b>, and restart the server.',
        'Or from a terminal: ' + c('lms server start --cors') + '.']],
      ['vLLM', 'Off by default.', [
        'Add ' + c('--allowed-origins \'["' + o + '"]\'') + ' (a JSON list) to ' + c('vllm serve') + ' and start it again.']],
      ['Jan', 'Allows only localhost and its own app by default.', [
        'Settings → <b>Local API Server</b> → Configuration (top right).',
        'Under <b>Trusted Hosts</b> add ' + c(host) + '; leave Cross-Origin Resource Sharing on; restart the server.']],
      ['text-generation-webui', 'With --api it allows only localhost pages.', [
        'It has no setting for one site: starting it with ' + c('--api --listen') + ' allows every page (and opens it to your network: add ' + c('--api-key') + ').']],
      ['KoboldCpp', 'Open to every page by default: nothing to change.', []],
    ];
    return '<div class="corsHelp"><b>How to let this page use your server</b> (it must allow requests from ' + c(o) + '):' +
      S.map(([name, line, steps]) => '<details' + (open && name.toLowerCase().startsWith(String(open).toLowerCase().split(/[ (]/)[0]) ? ' open' : '') + '><summary>' + e(name) + ' <span class="muted">' + e(line) + '</span></summary>' +
        (steps.length ? '<ol>' + steps.map(s => '<li>' + s + '</li>').join('') + '</ol>' : '') + '</details>').join('') +
      '<div class="muted">Then press Detect again.' + (isHosted() ? ' The browser also asks once whether this site may reach apps on this device: allow it.' : '') + '</div></div>';
  }
  // A line about one failed result, for the page (the same words for Detect and the model list)
  function why(r) {
    const at = r.base.replace(/^https?:\/\//, '').replace(/\/v1$/, '');
    switch (r.status) {
      case 'key': return `${at} wants a key: type it under Key`;
      case 'cors': return `a server answered at ${at} but does not allow requests from this site: it must allow requests from ${location.origin} (CORS)`;
      case 'none': return `nothing answered at ${at}`;
      case 'timeout': return `no answer from ${at} within the time allowed`;
      case 'unreachable': return `no answer from ${at}: nothing is running there, or it does not allow requests from ${location.origin} (CORS)`;
      case 'notopenai': return r.tablefolk ? `${at} is Tablefolk, not a model server` : `${at} answered (HTTP ${r.http}) but has no OpenAI-compatible model list at ${r.base}/models`;
      case 'self': return `${at} is this Tablefolk`;
      case 'blocked': return r.access?.level === 'safari' ? 'Safari blocks this site from reaching it' : 'your browser blocks this site from reaching it';
      default: return '';
    }
  }

  // ---- OpenRouter sign-in (OAuth PKCE: no secret on our side) ----
  const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  async function signIn() {
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    try { sessionStorage.setItem(VERIFIER, verifier); } catch {}
    const back = new URL(location.href); back.searchParams.delete('code');
    location.href = 'https://openrouter.ai/auth?' + new URLSearchParams({ callback_url: back.href, code_challenge: challenge, code_challenge_method: 'S256' });
  }
  // opts.share: keep the builder's own provider (the game's Settings signed in), only the key is shared
  async function finishSignIn(opts = {}) {
    const u = new URL(location.href), code = u.searchParams.get('code');
    let verifier = null; try { verifier = sessionStorage.getItem(VERIFIER); } catch {}
    if (!code || !verifier) return false;
    u.searchParams.delete('code'); history.replaceState(null, '', u.href);
    try { sessionStorage.removeItem(VERIFIER); } catch {}
    const r = await fetch(OPENROUTER + '/auth/keys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.key) throw new Error('OpenRouter sign-in failed: ' + (d.error?.message || d.message || 'HTTP ' + r.status));
    if (opts.share) share({ provider: 'openrouter', apiKey: d.key }); else set({ provider: 'openrouter', apiKey: d.key });
    return true;
  }

  // ---- a run: the server's prompt, the visitor's model, the server's checks ----
  async function post(url, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
    return d;
  }
  // A plain reason for the usual failures (the browser only says "Failed to fetch").
  function explain(e, cfg) {
    const m = String(e?.message || e);
    if (e?.status === 401 || /401|unauthori[sz]ed|invalid.*key|no auth/i.test(m)) return cfg.provider === 'openrouter' ? 'OpenRouter did not accept the key: sign in again or paste a new one' : 'the server did not accept the key';
    if (e?.status === 402 || /402|credit|insufficient/i.test(m)) return 'the key has no credit left (openrouter.ai/settings/credits)';
    if (/failed to fetch|networkerror|load failed/i.test(m) && !/dynamically imported/i.test(m)) return cfg.provider === 'custom'
      ? `could not reach ${cfg.baseURL}: is it running, and does it allow requests from ${location.origin} (CORS)?${isHosted() && hostKind((() => { try { return new URL(cfg.baseURL).hostname; } catch { return ''; } })()) !== 'public' ? ' Your browser must also allow this site to reach apps on this device (the Local server panel says how).' : ''}`
      : 'could not reach OpenRouter (offline?)';
    return m;
  }
  // ...and when a local server "could not be reached", whether that is so: a server that crashes on a request (often
  // out of memory while loading the model) answers without CORS headers, and the browser reports it like no server at all
  async function explainLive(e, cfg) {
    const text = explain(e, cfg);
    if (cfg.provider !== 'custom' || !/^could not reach/.test(text)) return text;
    const r = await probe(cfg.baseURL, cfg.apiKey, 4000).catch(() => null);
    if (r?.status === 'key') return `${cfg.baseURL} wants a key: type it under Key`;
    if (r?.status !== 'ok') return text;
    if (await postAllowed(cfg.baseURL, cfg.apiKey) === false) return postBlocked(cfg.baseURL) + '.';
    return `the server at ${cfg.baseURL} is running and lists its models, but it failed when asked to write with “${cfg.model}”. Often the model does not fit in memory or could not be loaded: look at the server's own window or log for the reason, or pick another (smaller) model.`;
  }
  function parseJSON(text) {
    const t = String(text), start = t.indexOf('{'); if (start < 0) throw new Error('no JSON object in the reply');
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < t.length; i++) {
      const ch = t[i];
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) return JSON.parse(t.slice(start, i + 1));
    }
    throw new Error('the JSON object is incomplete (reply cut off?)');
  }
  // ---- what the provider says about the model: its window, its longest answer, tools ----
  // OpenRouter: its public models list (context_length, top_provider.max_completion_tokens,
  // supported_parameters). Another server: llama-server's /props (n_ctx, chat_template_caps),
  // else its /models (context_length, vLLM's max_model_len, LM Studio's max_context_length,
  // llama-server's meta.n_ctx_train). The setting "context" overrides; else 32768.
  const infoCache = {};
  async function modelInfo(cfg = get()) {
    const k = [cfg.provider, cfg.baseURL, cfg.model, cfg.context].join('|');
    if (infoCache[k]) return infoCache[k];
    const info = { context: null, maxOutput: null, tools: null, source: '' };
    const getJSON = (url, h = {}) => fetch(url, { headers: h }).then(r => r.ok ? r.json() : null).catch(() => null);
    if (cfg.provider === 'openrouter' && cfg.model) {
      const d = await getJSON(OPENROUTER + '/models');
      const m = (d?.data || []).find(x => x.id === cfg.model || x.canonical_slug === cfg.model);
      if (m) { info.context = m.context_length || m.top_provider?.context_length || null; info.maxOutput = m.top_provider?.max_completion_tokens || null; info.tools = (m.supported_parameters || []).includes('tools'); info.source = 'OpenRouter'; }
    } else if (/^https?:/.test(cfg.baseURL)) {
      const h = cfg.apiKey ? { Authorization: 'Bearer ' + cfg.apiKey } : {};
      const d = await getJSON(cfg.baseURL + '/models', h), list = d?.data || [];
      const m = list.find(x => x.id === cfg.model) || list[0];
      const c = m && (m.context_length || m.max_model_len || m.max_context_length || m.meta?.n_ctx || m.meta?.n_ctx_train);
      if (c) { info.context = +c; info.source = 'the server (/models)'; }
      // /props is llama-server specific; only query it for llama-server so Strata/vLLM/Ollama don't log CORS errors
      if (d && kindOf(d, cfg.baseURL) === 'llama-server') {
        const p = await getJSON(cfg.baseURL.replace(/\/v1\/?$/, '') + '/props', h);
        if (p) {
          info.context = p.default_generation_settings?.n_ctx || p.n_ctx || info.context;
          const caps = p.chat_template_caps;
          info.tools = caps ? !!(caps.supports_tools ?? caps.supports_tool_calls) : typeof p.chat_template === 'string' ? /tool/.test(p.chat_template) : null;
          info.source = 'the server (/props)';
        }
      }
    }
    if (+cfg.context > 0) { info.context = +cfg.context; info.source = 'your setting'; }
    if (!info.context) { info.context = 32768; info.source = 'the default (not reported by the server)'; }
    return infoCache[k] = info;
  }
  // the longest answer: what the window leaves after the prompt (about 3.5 characters a
  // token), within the model's own limit; never less than 2048
  const promptTokens = messages => Math.ceil(JSON.stringify(messages).length / 3.5);
  function outCap(info, messages) {
    const room = Math.max(2048, info.context - promptTokens(messages) - 512);
    return info.maxOutput ? Math.min(info.maxOutput, room) : room;
  }
  // a request; when OpenRouter refuses the size (a key with little credit is checked
  // against max_tokens: 402 "fewer max_tokens"), again with the old fixed size
  async function create(client, body, fallback) {
    try { return await client.chat.completions.create(body); }
    catch (e) {
      if (fallback && body.max_tokens > fallback && (e?.status === 402 || /max_tokens|fewer/i.test(String(e?.message)))) return client.chat.completions.create({ ...body, max_tokens: fallback });
      throw e;
    }
  }
  async function runWith(body, label, emit, opts = {}) {
    const cfg = get(), t0 = Date.now(), think = opts.think !== false;
    try {
      if (cfg.provider === 'openrouter' && !cfg.apiKey) throw new Error('no OpenRouter key yet: sign in with OpenRouter or paste a key');
      if (cfg.provider === 'custom' && !/^https?:\/\//.test(cfg.baseURL)) throw new Error('no server address yet (e.g. http://localhost:8080/v1)');
      if (!cfg.model) throw new Error('no model chosen');
      const { OpenAI, collect } = await import(CLIENT);
      const client = new OpenAI({ baseURL: cfg.baseURL, apiKey: cfg.apiKey, timeout: 600000,
        defaultHeaders: cfg.provider === 'openrouter' ? { 'HTTP-Referer': location.origin, 'X-Title': 'Tablefolk' } : {} });
      const spec = await post('/api/worldgen/messages', body);
      const messages = spec.messages, info = await modelInfo(cfg);
      const noThink = !think ? (cfg.provider === 'openrouter' ? { reasoning: { enabled: false } } : !/api\.openai\.com/i.test(cfg.baseURL || '') ? { chat_template_kwargs: { enable_thinking: false } } : {}) : {};
      for (let round = 0; round < 2; round++) {
        emit('progress', { stage: round ? 'repairing' : 'waiting', model: cfg.model });
        let last = 0, lastT = -1, chars = 0;
        let out;
        try {
          out = await collect(await create(client, { model: cfg.model, messages, stream: true, temperature: spec.temperature ?? 0.7, max_tokens: outCap(info, messages), ...noThink }, spec.maxTokens || 17000), text => {
            chars = text.length;
            if (chars - last > 120) { last = chars; emit('progress', { stage: round ? 'repairing' : 'writing', chars, preview: text.slice(-160) }); }
          }, (thought, tail) => {
            if (!chars && (lastT < 0 || thought - lastT > 80)) { lastT = thought; emit('progress', { stage: 'thinking', thought, preview: tail.slice(-220) }); }
          });
        } catch (e) { throw new Error(await explainLive(e, cfg)); }
        let scenario = null, problems = [];
        try { scenario = parseJSON(out.text); } catch (e) { problems = [e.message]; }
        if (scenario) {
          const d = await post('/api/finish', { scenario, prompt: label, model: cfg.model, ms: Date.now() - t0, kept: spec.kept || null, mode: 'own' });
          if (!d.problems) return emit('done', { ...d, ms: Date.now() - t0, model: cfg.model });
          problems = d.problems;
        }
        emit('progress', { stage: 'problems', problems });
        messages.push({ role: 'assistant', content: out.text }, { role: 'user', content: `Fix these problems and reply with the whole corrected JSON object only:\n- ${problems.join('\n- ')}` });
      }
      throw new Error('the model did not produce a usable world (try another model)');
    } catch (e) { emit('failed', { error: String(e.message || e) }); }
  }
  // One review round of the builder's agent (app/builder.js): the server's
  // review prompt, the map's picture added here (a model without sight is
  // asked again with the text map only); the answer as /api/critique gives it.
  async function critique(body, image, say = () => {}) {
    const cfg = get(), t0 = Date.now();
    if (cfg.provider === 'openrouter' && !cfg.apiKey) throw new Error('no OpenRouter key yet: sign in with OpenRouter or paste a key');
    if (!cfg.model) throw new Error('no model chosen');
    const { OpenAI, collect } = await import(CLIENT);
    const client = new OpenAI({ baseURL: cfg.baseURL, apiKey: cfg.apiKey, timeout: 300000,
      defaultHeaders: cfg.provider === 'openrouter' ? { 'HTTP-Referer': location.origin, 'X-Title': 'Tablefolk' } : {} });
    const ask = async withImage => {
      const spec = await post('/api/worldgen/messages', { ...body, critique: true, withImage });
      const m = spec.messages, last = m[m.length - 1];
      if (withImage) last.content = [{ type: 'text', text: last.content }, { type: 'image_url', image_url: { url: image } }];
      let chars = 0;
      const out = await collect(await create(client, { model: cfg.model, messages: m, stream: true, temperature: spec.temperature ?? 0.4, max_tokens: outCap(await modelInfo(cfg), m) }, spec.maxTokens || 6000),
        t => { if (t.length - chars > 200) { chars = t.length; say(`reviewing… ${chars} characters`); } }, () => say('thinking…'));
      return out.text;
    };
    let text, saw = !!image;
    try { text = await ask(saw); }
    catch (e) { if (!saw) throw new Error(await explainLive(e, cfg)); saw = false; text = await ask(false).catch(async e2 => { throw new Error(await explainLive(e2, cfg)); }); }
    return { text, sawImage: saw, ms: Date.now() - t0, model: cfg.model };
  }
  // ---- agent mode (app/worldgen-agent.js): the model calls the builder's tools ----
  // A model the provider says takes no tools, or one whose first step is refused for its tools,
  // falls back to the one-answer run above (the progress line says so).
  const toolsRefused = e => /tool|function/i.test(String(e)) && /400|404|422|support|not allowed|unrecogni|invalid/i.test(String(e));
  async function agentFor(cfg, opts = {}) {
    if (cfg.provider === 'openrouter' && !cfg.apiKey) throw new Error('no OpenRouter key yet: sign in with OpenRouter or paste a key');
    if (cfg.provider === 'custom' && !/^https?:\/\//.test(cfg.baseURL)) throw new Error('no server address yet (e.g. http://localhost:8080/v1)');
    if (!cfg.model) throw new Error('no model chosen');
    if (!window.tfWorldAgent) throw new Error('the agent script is not loaded');
    const info = await modelInfo(cfg);
    return { info, backend: window.tfWorldAgent.openaiBackend(cfg, info, { think: opts.think }) };
  }
  // opts: {sections, shape, think} for a new world; {review, think} for a review round (app/builder.js)
  async function runAgent(prompt, mode, emit, scenario = null, request = null, opts = {}) {
    const cfg = get(), wantThink = opts.think !== false;
    let a; try { a = await agentFor(cfg, { think: wantThink }); } catch (e) { return emit('failed', { error: e.message }); }
    // (a review round has no one-answer form: it fails with the reason instead)
    const json = () => { if (opts.review) return emit('failed', { error: `${cfg.model} takes no tools here, so its agent cannot review the world` }); emit('progress', { stage: 'waiting', label: `${cfg.model} takes no tools here: writing the world as one answer instead`, model: cfg.model }); return scenario ? runWith({ scenario, request }, 'change: ' + request, emit, { think: wantThink }) : runWith({ prompt, mode }, prompt, emit, { think: wantThink }); };
    if (a.info.tools === false) return json();
    let fellBack = false;
    const watch = (ev, d) => {
      if (ev === 'failed' && !fellBack && (d.noTools || toolsRefused(d.error)) && (window.tfWorldAgent.session?.steps || 0) <= 1) { fellBack = true; window.tfWorldAgent.reset(); return json(); }
      if (ev === 'failed') return explainLive({ message: d.error }, cfg).then(error => emit(ev, { ...d, error }));
      emit(ev, d);
    };
    const sameBackend = window.tfWorldAgent.session?.backend?.name === cfg.model && window.tfWorldAgent.session?.backend?.think === wantThink;
    if (scenario) await window.tfWorldAgent.change(scenario, request, watch, sameBackend ? null : a.backend, { review: opts.review });
    else await window.tfWorldAgent.build(prompt, a.backend, watch, { sections: opts.sections, shape: opts.shape });
  }
  // opts.agent: agent mode (the builder's toggle); opts.sections/shape: a world in sections (agent mode);
  // opts.review: a review round of "Look it over" (agent mode); opts.think: false disables thinking
  const run = (prompt, mode, emit, opts = {}) => opts.agent ? runAgent(prompt, mode, emit, null, null, opts) : runWith({ prompt, mode }, prompt, emit, opts);
  const revise = (scenario, request, emit, opts = {}) => opts.agent ? runAgent('', '', emit, scenario, request, opts) : runWith({ scenario, request }, 'change: ' + request, emit, opts);

  window.tfOwnModel = { get, set, forgetKey, chooseModel, chosenModel, signIn, finishSignIn, run, revise, critique, parseJSON, modelInfo, PLAY_MODEL, PLAY_MODELS, OLD_PLAY_MODEL, LOCAL_URL,
    playModel, setPlayModel, share, usePlay,
    isHosted, hostKind, access, watchAccess, probe, postAllowed, postBlocked, listModels, detect, why, corsHelp };
})();
