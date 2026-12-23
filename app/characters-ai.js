/* characters-ai.js -- Settings, "The characters' AI" (#charAI): one place to
 * choose where the characters think (2026-12-20; it replaces the "Characters'
 * brain online" box and the endpoint fields, which overwrote a chosen model):
 *
 *   In this browser   the in-browser models (the top bar's #modelSelect: its
 *                     load flow, download question and all)
 *   Local server      an OpenAI-compatible server the player already runs:
 *                     address (http://localhost:8080/v1 until changed), key,
 *                     Detect (tfOwnModel.detect, with the browser's
 *                     local-network permission notes), its models in a select
 *   OpenRouter        sign in (OAuth PKCE) or paste a key; the model from a
 *                     list: a recommended group first (tfOwnModel.PLAY_MODELS,
 *                     Qwen 4 35B A3B the default), then OpenRouter's public
 *                     list, newest first; "another model…" takes any id
 *   This Tablefolk server   only where this site's server runs the
 *                     characters' AI (/api/status; never on tablefolk.world)
 *
 * Laid out like the world builder's picker (server/worldgen-core.js #ownBox)
 * and sharing its saved settings through window.tfOwnModel (worldgen-own.js):
 * a key or a server address set in one shows in the other, but the
 * characters' model is their own (tfOwnModel.playModel / setPlayModel), never
 * the builder's. A model the player picked is never replaced.
 *
 * The line at the top says what is in use now (and the top bar's status);
 * the tabs only prepare. "Use this for the characters" applies it without a
 * reload: an endpoint is saved and asked once (world-integration.js
 * tablefolkRetryEndpoint, ready only once it answers: endpoint-check.js), an
 * in-browser model goes through #modelSelect. "Sign in with OpenRouter" leaves
 * for OpenRouter's page (it says so) and, back here, applies OpenRouter with
 * the chosen model and says so.
 *
 * When the in-browser brain fails, a toast offers this panel (once a session).
 *   window.tablefolkCharAI = { render, open(provider?), apply, now }
 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const M = () => window.tfOwnModel;
  const OR = /openrouter\.ai/i, SERVER = '/api/llm/v1', SIGNIN = 'tablefolkCharAISignIn';
  const readEp = () => { try { return JSON.parse(localStorage.getItem('tablefolk_llm_endpoint') || '{}') || {}; } catch { return {}; } };
  const shortURL = u => String(u || '').replace(/^https?:\/\//, '').replace(/\/v1$/, '');
  const note = t => window.tablefolkDiag?.note('brain', t);

  // does this site's server run the characters' AI (as endpoint-check.js learnServerAI)
  let serverAI = typeof window.tablefolkServerAI === 'boolean' ? window.tablefolkServerAI : false;
  fetch('/api/status', { signal: AbortSignal.timeout(2500) }).then(r => r.ok ? r.json() : null)
    .then(j => { serverAI = !!(j && j.site !== 'cloudflare' && j.characters?.key); render(); }).catch(() => {});

  // ---- what is in use now
  const provOf = base => {
    const b = String(base || '').trim();
    if (OR.test(b)) return 'openrouter';
    if (!b || b.startsWith('/api/llm')) return 'server';
    try { const u = new URL(b, location.href); if (u.origin === location.origin && u.pathname.startsWith('/api/llm')) return 'server'; } catch {}
    return 'custom';
  };
  function now() {
    const info = window.tablefolkBrainInfo?.();
    let key = info?.key; if (!key) { try { key = localStorage.getItem('tablefolk_model') || ''; } catch {} }
    const qs = new URLSearchParams(location.search);
    if (info ? info.engine === 'openai' : key === 'endpoint') {
      const ep = readEp(), base = qs.get('llm') || ep.baseURL || '';
      return { provider: provOf(base), baseURL: base, model: qs.get('llmModel') || ep.model || '', fromLink: qs.has('llm') };
    }
    const label = info?.label || [...($('modelSelect')?.options || [])].find(o => o.value === key)?.textContent || key || 'the device\'s pick';
    return { provider: 'browser', key, label };
  }
  const PNAME = { browser: 'In this browser', custom: 'Local server', openrouter: 'OpenRouter', server: 'This Tablefolk server' };
  function describe(n) {
    if (n.provider === 'browser') return `<b>In this browser</b> · ${esc(n.label)}`;
    const where = n.provider === 'custom' ? `<b>Local server</b> at ${esc(shortURL(n.baseURL))}` : `<b>${PNAME[n.provider]}</b>`;
    return `${where} · ${n.model ? esc(n.model) : n.provider === 'server' ? 'its default model' : '<span class="bad">no model chosen</span>'}`;
  }

  // ---- the tab being prepared, and the model picked on each
  let draft = null, browserKey = '', orAll = null, orLoading = false;
  const picked = { openrouter: '', custom: '', server: '' };
  const serverModels = { custom: null, server: null };   // the last list read (null: not read)
  const modelFor = p => picked[p] || (p === 'openrouter' ? (now().provider === 'openrouter' && now().model) || M()?.playModel('openrouter') || M()?.PLAY_MODEL || ''
    : p === 'custom' ? (now().provider === 'custom' && now().model) || M()?.playModel('custom') || ''
    : p === 'server' ? (now().provider === 'server' && now().model) || '' : '');

  function renderNow() {
    const el = $('charAINow'); if (!el) return;
    const n = now(), st = $('brainStatus')?.textContent?.trim() || '', bad = !!window.tablefolkBrainProblem?.active;
    const moved = M()?.get && (() => { try { return JSON.parse(localStorage.getItem('tablefolk_own_model') || '{}').playMoved; } catch { return null; } })();
    el.innerHTML = `In use now: ${describe(n)}${n.fromLink ? ' (set by this page\'s link)' : ''}` +
      (st ? `<span class="st${bad ? ' bad' : ''}">${esc(st)}</span>` : '') +
      (moved && n.provider === 'openrouter' && n.model === moved.to ? `<span class="st">Changed from ${esc(moved.from)}, which was set automatically before, to the new default.</span>` : '');
  }

  function render() {
    const box = $('charAI'); if (!box || !M()) return;
    const n = now();
    if (!draft || (draft === 'server' && !serverAI)) draft = n.provider === 'server' && !serverAI ? 'custom' : n.provider;
    for (const b of $('charAIProv').querySelectorAll('button')) {
      if (b.dataset.p === 'server') b.hidden = !serverAI && n.provider !== 'server';
      b.setAttribute('aria-checked', String(b.dataset.p === draft));
    }
    $('charAIBrowser').hidden = draft !== 'browser'; $('charAIOR').hidden = draft !== 'openrouter'; $('charAICustom').hidden = draft !== 'custom';
    { const el = $('charAIDecider'), D = window.tfDeciderServer; if (el && D) { el.hidden = draft !== 'custom' && !D.saved(); D.panel(el, { btn: 'char-ai-plain', primary: 'char-ai-primary', noteClass: 'char-ai-note' }); } }
    $('charAIModelRow').hidden = draft === 'browser';
    renderNow();
    if (draft === 'browser') fillBrowser();
    if (draft === 'openrouter') { const k = M().get('openrouter').apiKey; $('charAISigned').textContent = k ? '✓ key …' + k.slice(-4) : ''; $('charAISignIn').textContent = k ? 'Sign in again' : 'Sign in with OpenRouter'; $('charAIForget').hidden = !k; fillOR(); }
    if (draft === 'custom') { const c = M().get('custom'); if (document.activeElement !== $('charAIURL')) $('charAIURL').value = c.baseURL; if (document.activeElement !== $('charAIKeyC')) $('charAIKeyC').value = c.apiKey; accessShow(c.baseURL); fillServer('custom'); }
    if (draft === 'server') fillServer('server');
    goButton();
  }

  // ---- In this browser: the top bar's in-browser models
  function browserOptions() { return [...($('modelSelect')?.options || [])].filter(o => o.value && o.value !== 'endpoint' && o.value !== 'none'); }
  function fillBrowser() {
    const sel = $('charAIBrowserPick'), opts = browserOptions(), n = now();
    let usual = ''; try { usual = localStorage.getItem('tablefolk_model') || ''; } catch {}
    sel.innerHTML = opts.map(o => `<option value="${esc(o.value)}">${esc(o.textContent)}</option>`).join('') || '<option value="">(the in-browser models are still being listed)</option>';
    const want = browserKey || (n.provider === 'browser' ? n.key : '') || (opts.some(o => o.value === usual) ? usual : '') || window.tablefolkDevice?.key || opts[0]?.value || '';
    if (opts.some(o => o.value === want)) sel.value = want;
  }

  // ---- the model select: OpenRouter's (recommended, then all), a server's list, or typed
  const opt = (id, label) => `<option value="${esc(id)}">${esc(label || id)}</option>`;
  function showTyped(on, value) { $('charAIModelBox').hidden = !on; if (on && value != null) $('charAIModel').value = value; }
  function fillOR() {
    const pick = $('charAIPick'), cur = modelFor('openrouter'), rec = M().PLAY_MODELS || [], seen = new Set(rec.map(m => m.id));
    const rest = (orAll || []).filter(id => !seen.has(id));
    pick.innerHTML = `<optgroup label="Recommended">${rec.map(m => opt(m.id, m.label + '  ·  ' + m.id)).join('')}</optgroup>` +
      (rest.length ? `<optgroup label="All OpenRouter models, newest first (${rest.length})">${rest.map(id => opt(id)).join('')}</optgroup>` : orLoading ? '<option disabled>(reading OpenRouter\'s list…)</option>' : '') +
      opt('__other', 'another model (type its id)…');
    if (cur && ![...pick.options].some(o => o.value === cur)) pick.insertAdjacentHTML('afterbegin', opt(cur, cur + '  (your choice)'));
    pick.value = cur; showTyped(false);
    const mn = $('charAIModelNote'); mn.hidden = false;
    mn.textContent = cur === M().PLAY_MODEL ? 'Qwen 4 35B A3B: quick and cheap, the default for the characters.' : '';
    mn.hidden = !mn.textContent;
    if (!orAll && !orLoading) {
      orLoading = true;
      fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(15000) }).then(r => r.json())
        .then(j => { orAll = (j.data || []).filter(m => m.id).sort((a, b) => (b.created || 0) - (a.created || 0)).map(m => m.id); })
        .catch(() => { orAll = []; }).finally(() => { orLoading = false; if (draft === 'openrouter') fillOR(); });
    }
  }
  function fillServerList(p) {
    const pick = $('charAIPick'), list = serverModels[p], cur = modelFor(p), mn = $('charAIModelNote');
    if (p === 'server') {
      const ms = list?.models || [];
      pick.innerHTML = opt('', '(the server\'s default)') + ms.map(m => opt(m)).join('') + opt('__other', 'another model (type its name)…');
      if (cur && !ms.includes(cur)) pick.insertAdjacentHTML('beforeend', opt(cur));
      pick.value = cur; showTyped(false); mn.hidden = true; return;
    }
    mn.hidden = false;
    if (!list) { pick.innerHTML = cur ? opt(cur) : opt('', '(not read yet)'); pick.value = cur; showTyped(false); mn.textContent = 'Reading the server\'s models…'; return; }
    if (list.status !== 'ok') {
      pick.innerHTML = (cur ? opt(cur) : '') + opt('__other', 'type the model\'s name…'); pick.value = cur || '__other'; showTyped(!cur, cur);
      mn.innerHTML = `<span class="bad">Could not read the server's models: ${esc(M().why(list) || list.status)}.</span> Detect looks for one; the model's name can be typed.`;
      return;
    }
    const ms = list.models || [];
    let m = cur && ms.includes(cur) ? cur : '', say = '';
    if (cur && !m) say = ` “${cur}” is not on this server.`;
    if (!m && !picked.custom) m = ms[0] || '';   // nothing chosen yet: the server's first (a chat model first: worldgen-own.js)
    pick.innerHTML = (m ? '' : opt('', '(choose a model)')) + ms.map(x => opt(x)).join('') + opt('__other', 'another model (type its name)…');
    pick.value = m; showTyped(false);
    if (m && m !== picked.custom) picked.custom = m;
    mn.innerHTML = `<span class="ok">${ms.length || 'No'} model${ms.length === 1 ? '' : 's'} on this server${list.kind ? ' (' + esc(list.kind) + ')' : ''}.</span>${esc(say)}`;
    goButton();
  }
  let listSeq = 0;
  async function fillServer(p, force = false) {
    if (p === 'server') {
      fillServerList('server');
      if (!serverModels.server || force) {
        try { const j = await (await fetch(SERVER + '/models', { signal: AbortSignal.timeout(8000) })).json(); serverModels.server = { status: 'ok', models: (j.data || []).map(m => m.id).filter(Boolean) }; }
        catch { serverModels.server = { status: 'none', models: [] }; }
        if (draft === 'server') fillServerList('server');
      }
      return;
    }
    const c = M().get('custom'), url = c.baseURL, my = ++listSeq;
    if (!force && serverModels.custom && serverModels.custom.base === url.replace(/\/+$/, '')) return fillServerList('custom');
    serverModels.custom = null; fillServerList('custom');
    if (!/^https?:\/\//.test(url)) { serverModels.custom = { base: url, status: 'none' }; return fillServerList('custom'); }
    // a browser that has not asked for its permission yet is not made to ask on opening: Detect or a new address does
    if (!force && (await M().access(url)).level === 'prompt') { if (my !== listSeq) return; $('charAIModelNote').hidden = false; $('charAIModelNote').textContent = 'Press Detect, or change the address, to read this server\'s models.'; return; }
    const r = await M().listModels(url, c.apiKey); if (my !== listSeq) return;
    serverModels.custom = { ...r, base: url.replace(/\/+$/, '') };
    if (draft === 'custom') fillServerList('custom');
  }
  // a public site reaching this device: the browser's permission, Safari (worldgen-own.js access)
  const accessShow = url => M().watchAccess(url, a => {
    const el = $('charAIAccess'); if (!el) return;
    if (draft !== 'custom' || a.level === 'ok') { el.hidden = true; return; }
    el.hidden = false; el.innerHTML = esc(a.text) + (a.level === 'prompt' ? ' Detect makes it ask.' : '') + (a.cmd ? '<code>' + esc(a.cmd) + '</code>' : '');
  });

  // ---- the button: what it will do
  function want() {
    if (draft === 'browser') { const k = $('charAIBrowserPick')?.value || ''; return { provider: 'browser', key: k, label: browserOptions().find(o => o.value === k)?.textContent || k }; }
    const typed = !$('charAIModelBox').hidden ? $('charAIModel').value.trim() : '';
    const model = typed || ($('charAIPick').value === '__other' ? '' : $('charAIPick').value) || '';
    if (draft === 'openrouter') return { provider: 'openrouter', baseURL: 'https://openrouter.ai/api/v1', apiKey: M().get('openrouter').apiKey, model };
    if (draft === 'custom') { const c = M().get('custom'); return { provider: 'custom', baseURL: c.baseURL, apiKey: c.apiKey, model }; }
    return { provider: 'server', baseURL: SERVER, apiKey: '', model };
  }
  const same = (a, b) => a.provider === b.provider && (a.provider === 'browser' ? a.key === b.key : (a.model || '') === (b.model || '') && (a.provider !== 'custom' || shortURL(a.baseURL) === shortURL(b.baseURL)));
  function goButton() {
    const b = $('charAIUse'); if (!b) return;
    const w = want(), n = now();
    b.textContent = same(w, n) ? (w.provider === 'browser' ? 'In use ✓' : window.tablefolkBrainProblem?.active ? 'Ask it again' : 'In use ✓ (ask it again)') : `Use ${PNAME[w.provider]}${w.provider === 'browser' ? ' · ' + w.label : w.model ? ' · ' + w.model : ''} for the characters`;
  }

  // ---- applying it
  function useBrowser(key) {
    const sel = $('modelSelect');
    M()?.set({ useForPlay: false });
    window.tablefolkBrainProblem?.clear(); document.getElementById('brainProblem')?.remove();
    note('the characters: in this browser, ' + key);
    if (sel && [...sel.options].some(o => o.value === key) && window.tablefolkBrainInfo) {
      if (sel.value !== key || now().provider !== 'browser') { sel.value = key; sel.dispatchEvent(new Event('change')); }
      say('Switching to ' + (browserOptions().find(o => o.value === key)?.textContent || key) + ' in this browser: the top bar shows its progress.');
    } else {
      try { localStorage.setItem('tablefolk_model', key); } catch {}
      reloadAsk('the in-browser model');
    }
  }
  function useEndpoint(w) {
    if (w.provider === 'openrouter' && !w.apiKey) return say('Sign in with OpenRouter or paste a key first.', true);
    if (w.provider === 'custom' && !/^https?:\/\//.test(w.baseURL)) return say('Type the server\'s address (or press Detect) first.', true);
    if (w.provider !== 'server' && !w.model) return say('Choose a model first.', true);
    M().usePlay(w.provider, { model: w.model, apiKey: w.apiKey, baseURL: w.baseURL });
    if (w.provider !== 'server' && w.model) picked[w.provider] = w.model;
    note(`the characters: ${PNAME[w.provider]}${w.provider === 'custom' ? ' at ' + shortURL(w.baseURL) : ''} · ${w.model || 'its default'}`);
    if (window.tablefolkRetryEndpoint) { window.tablefolkRetryEndpoint(); say(`Asking ${w.model || 'the model'} once: the characters use it as soon as it answers (the line above says when).`); }
    else reloadAsk(w.model || PNAME[w.provider]);
  }
  // Only when the game's brain is not running yet (its script failed or is still starting): saved, and a reload starts
  // it; asked first, never a side effect (everything else switches live)
  async function reloadAsk(what) {
    const msg = `Saved. The characters' brain is not running on this page yet, so ${what} starts after a reload of the page. Reload now?`;
    const ok = window.confirmDialog ? await window.confirmDialog(msg, { title: 'Reload the page?', confirmText: 'reload now', cancelText: 'later' }) : confirm(msg);
    if (ok) location.reload(); else say('Saved: it starts on the next reload.');
  }
  function apply() { const w = want(); if (w.provider === 'browser') useBrowser(w.key); else useEndpoint(w); setTimeout(render, 50); }
  let sayTimer = 0;
  function say(t, bad = false) { const el = $('charAIGoNote'); if (!el) return; el.innerHTML = bad ? `<span class="bad">${esc(t)}</span>` : esc(t); clearTimeout(sayTimer); sayTimer = setTimeout(() => { el.textContent = ''; }, 20000); }

  // ---- events
  document.addEventListener('click', e => {
    const seg = e.target.closest?.('#charAIProv button[data-p]');
    if (seg) { draft = seg.dataset.p; $('charAIGoNote').textContent = ''; render(); return; }
    const id = e.target.closest?.('button')?.id;
    if (id === 'charAIUse') apply();
    if (id === 'charAISignIn') { try { sessionStorage.setItem(SIGNIN, want().model || M().PLAY_MODEL); } catch {} say('Opening OpenRouter\'s page: it sends you back here.'); M().signIn(); }
    if (id === 'charAIForget') {
      M().forgetKey('openrouter'); note('the OpenRouter key was forgotten');
      if (now().provider === 'openrouter') { draft = 'browser'; render(); useBrowser($('charAIBrowserPick').value); } else render();
    }
    if (id === 'charAIDetect') detect();
    const use = e.target.closest?.('#charAIFound button[data-use]');
    if (use) { const r = found[+use.dataset.use]; if (r) useServer(r); for (const x of $('charAIFound').querySelectorAll('button[data-use]')) x.disabled = x === use; }
  });
  document.addEventListener('change', e => {
    const t = e.target, id = t?.id; if (!id || !id.startsWith('charAI')) return;
    if (id === 'charAIBrowserPick') { browserKey = t.value; goButton(); }
    if (id === 'charAIKeyOR') { const k = t.value.trim(); t.value = ''; if (k) { M().share({ provider: 'openrouter', apiKey: k }); note('an OpenRouter key was pasted'); say('Key saved in this browser. Choose the model, then use it.'); } render(); }
    if (id === 'charAIURL' || id === 'charAIKeyC') {
      M().share({ provider: 'custom', baseURL: $('charAIURL').value.trim() || M().LOCAL_URL, apiKey: $('charAIKeyC').value.trim() });
      accessShow(M().get('custom').baseURL); fillServer('custom', true); goButton();
    }
    if (id === 'charAIPick') {
      if (t.value === '__other') { showTyped(true, modelFor(draft)); $('charAIModel').focus(); goButton(); return; }
      pickModel(t.value);
    }
    if (id === 'charAIModel') pickModel(t.value.trim(), true);
  });
  // a model the player picked: kept (for this provider, apart from the builder's)
  function pickModel(m, typed = false) {
    if (draft === 'browser') return;
    picked[draft] = m;
    if (draft === 'openrouter' || draft === 'custom') M().setPlayModel(draft, m);
    if (draft === 'custom' && m) M().chooseModel(M().get('custom').baseURL, m);
    if (typed && draft === 'openrouter') fillOR();
    goButton();
  }

  // Detect: the usual local servers and the address typed (worldgen-own.js detect), as the builder's
  let found = [];
  function useServer(r) {
    M().share({ provider: 'custom', baseURL: r.base }); $('charAIURL').value = r.base;
    serverModels.custom = { ...r, base: r.base.replace(/\/+$/, '') }; accessShow(r.base); fillServerList('custom');
  }
  async function detect() {
    const b = $('charAIDetect'), box = $('charAIFound'); b.disabled = true; b.textContent = 'Detecting…'; box.hidden = false; box.textContent = 'Looking for model servers on this computer…';
    try {
      const d = await M().detect({ url: $('charAIURL').value.trim(), key: $('charAIKeyC').value.trim(), onAsk: () => { box.textContent = 'Your browser is asking whether this site may reach apps on this device: choose Allow.'; } });
      accessShow($('charAIURL').value.trim() || M().LOCAL_URL);
      found = d.results.filter(r => r.status === 'ok');
      if (d.access.level === 'denied' || d.access.level === 'safari') box.innerHTML = '<span class="bad">Your browser does not let this site reach servers on this computer: see above.</span>';
      else {
        const quietKinds = ['none', 'unreachable', 'timeout'], other = d.results.filter(r => r.status !== 'ok' && r.status !== 'self' && !quietKinds.includes(r.status)), quiet = d.results.filter(r => quietKinds.includes(r.status));
        let h = found.length ? '<b>Found:</b><ul>' + found.map((r, i) => `<li>✓ ${esc(r.kind)} at <code>${esc(r.base)}</code>: ${r.models.length ? r.models.length + ' model' + (r.models.length === 1 ? '' : 's') : 'no models loaded'}${i ? ` <button type="button" data-use="${i}">use this one</button>` : ' (chosen)'}</li>`).join('') + '</ul>' : '<b>No model server found.</b>';
        if (other.length) h += '<ul>' + other.map(r => '<li>' + esc(M().why(r)) + '</li>').join('') + '</ul>';
        if (quiet.length && !found.length) h += quiet.some(r => r.status === 'unreachable') ? `<div>No model list could be read on the usual ports. A server that is running may be refusing this page: it must allow requests from <code>${esc(d.origin)}</code> (CORS).</div>` : '<div>Nothing answered on the usual ports.</div>';
        const refused = d.results.filter(r => r.status === 'cors');
        if ((refused.length || quiet.some(r => r.status === 'unreachable')) && !found.length && M().corsHelp) h += M().corsHelp();
        box.innerHTML = h;
        if (found.length) useServer(found[0]);
      }
    } catch (e) { box.textContent = 'Detect failed: ' + e.message; }
    b.disabled = false; b.textContent = 'Detect';
  }

  // ---- open the panel (the notice when the endpoint fails, Running now's "change", the ⚙ endpoint button)
  function open(provider) {
    window.tablefolkTabs?.show?.('settings', { force: true });   // (without force, an open Settings would close)
    const n = now(); draft = provider || (n.provider === 'server' && !serverAI ? 'custom' : n.provider); render();
    setTimeout(() => {
      ($('charAI')?.previousElementSibling || $('charAI'))?.scrollIntoView({ block: 'start', behavior: 'smooth' });   // (its heading too)
      const first = draft === 'custom' && !M()?.get('custom').baseURL ? $('charAIURL') : draft === 'openrouter' && !M()?.get('openrouter').apiKey ? $('charAIKeyOR') : null;
      first?.focus({ preventScroll: true });
    }, 120);
  }

  // back from OpenRouter's sign-in (?code=...): the key, then the characters on OpenRouter with the chosen model
  async function finish() {
    if (!new URLSearchParams(location.search).has('code') || !M()) return;
    let model = ''; try { model = sessionStorage.getItem(SIGNIN) || ''; sessionStorage.removeItem(SIGNIN); } catch {}
    try {
      if (!(await M().finishSignIn({ share: true }))) return;
      note('signed in with OpenRouter');
      const k = M().get('openrouter').apiKey;
      if (model) {
        M().usePlay('openrouter', { model, apiKey: k });
        window.tablefolkToast?.(`Signed in with OpenRouter: the characters now use ${model}.`, { type: 'info', duration: 9000 });
        const go = () => window.tablefolkRetryEndpoint ? window.tablefolkRetryEndpoint() : setTimeout(go, 500);
        go();
      }
      draft = 'openrouter'; render();
    } catch (e) { window.tablefolkToast?.(e.message, { type: 'error', duration: 9000 }); }
  }

  // the in-browser brain failed: offer this, once a session
  function watchFailure() {
    const st = $('brainStatus'); if (!st) return;
    const check = () => {
      renderNow(); goButton();
      if (now().provider !== 'browser' || !/fail|error|can't run|cannot run|no WebGPU/i.test(st.textContent || '')) return;
      try { if (sessionStorage.getItem('tablefolkOnlineOffered')) return; sessionStorage.setItem('tablefolkOnlineOffered', '1'); } catch {}
      note('the in-browser model did not load: a local server or OpenRouter offered');
      window.tablefolkToast?.('The characters\' model could not run on this device. They can think on a server you run, or on OpenRouter with your own account.', { type: 'info', duration: 20000, action: { label: 'Set it up', onClick: () => open('openrouter') } });
    };
    new MutationObserver(check).observe(st, { childList: true, characterData: true, subtree: true });
    check();
  }

  const init = () => {
    render(); finish(); watchFailure();
    // again when Settings opens (the key or address may have changed in the world builder) and when the top bar's list fills
    document.addEventListener('click', e => { if (e.target.closest?.('[data-tab="settings"], [data-open="settings"]')) setTimeout(() => { draft = null; render(); }, 0); });
    const sel = $('modelSelect'); if (sel) { new MutationObserver(() => { if (draft === 'browser') fillBrowser(); renderNow(); }).observe(sel, { childList: true }); sel.addEventListener('change', () => setTimeout(() => { draft = null; render(); }, 0)); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.tablefolkCharAI = { render, open, apply, now };
})();
