/* decider-server.js -- a decision model on the player's own llama.cpp, optional (2026-12-22): a small model that answers a
 * multiple-choice question about a text or a picture in 0.05-0.2 s, beside whatever writes the characters' lines.
 * llama.cpp serves it as it is (POST /v1/systemone; /v1/models lists it with output_modalities ["decisions"]), and `llama serve -hf` adds
 * a model to the one server already running: the chat model and this one share an address (port 9931). Measured: brains.md, "Deciders that see".
 * Nothing is installed or started by a website: a line to copy, and Detect. A game run on one's own computer can start it (server/decider-server.js).
 *   window.tfDeciderServer = { CMD, saved() -> { base, model }|null, find({ ask }) -> { base, model }|null, connect(x), forget(), check() -> bool,
 *     ask(state, questions, { images }) -> { id: answer }|null, state() -> { on, model, base, n, ms, why }, panel(el, { btn, primary }) draws the block }
 *   event tablefolk-decider-server
 */
(function () {
  const KEY = 'tablefolk.decider.server', REPO = 'fxoz/pplx-decider-flash-v1.3-GGUF';
  const CMD = `llama serve -hf ${REPO} -np 1 -c 8192 -b 4096 -ub 4096`;   // (a question is read in one batch: -ub holds the pictures)
  const PORTS = [9931, 8080, 8081, 8082];
  const M = () => window.tfOwnModel, norm = u => String(u || '').trim().replace(/\/+$/, '');
  const read = () => { try { const x = JSON.parse(localStorage.getItem(KEY) || 'null'); return x?.base && x?.model ? x : null; } catch { return null; } };
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(location.hostname);
  let on = false, why = '', n = 0, total = 0, cur = read();
  const emit = () => { try { dispatchEvent(new CustomEvent('tablefolk-decider-server')); } catch {} }, note = t => { try { window.tablefolkDiag?.note?.('decider', t); } catch {} };
  const isDecider = m => { const o = m?.architecture?.output_modalities; return Array.isArray(o) && o.includes('decisions'); };
  // a server's key goes only to the address it was saved for
  const keyFor = base => { try { const c = M()?.get?.('custom'); return c?.apiKey && norm(c.baseURL) === norm(base) ? { Authorization: 'Bearer ' + c.apiKey } : {}; } catch { return {}; } };
  async function look(base, ms = 1500) {
    try { const r = await fetch(norm(base) + '/models', { headers: keyFor(base), signal: AbortSignal.timeout(ms), cache: 'no-store' }); if (!r.ok) return null; const m = ((await r.json())?.data || []).find(m => isDecider(m) && (!m.status?.value || m.status.value === 'loaded'));   // (llama.cpp goes on listing one that was stopped; loaded again by itself it would miss the line's -ub)
      return m ? { base: norm(base), model: m.id } : null; } catch { return null; }
  }
  // may this page reach it without the browser asking? (a page never makes it ask by itself: only a click does)
  const level = async base => { try { return M()?.access ? (await M().access(base))?.level || 'ok' : local ? 'ok' : 'prompt'; } catch { return 'prompt'; } };
  async function find({ ask = false } = {}) {
    let c = ''; try { c = norm(M()?.get?.('custom')?.baseURL); } catch {}
    const bases = [...new Set([cur?.base, /^https?:/.test(c) ? c : '', ...PORTS.map(p => `http://localhost:${p}/v1`)].filter(Boolean))], l = await level(bases.at(-1));
    if (l === 'denied' || l === 'safari' || (l === 'prompt' && !ask)) return null;
    if (l === 'prompt') await fetch(bases.at(-1) + '/models', { signal: AbortSignal.timeout(60000) }).catch(() => {});
    return (await Promise.all(bases.map(b => look(b)))).find(Boolean) || null;
  }
  function connect(x) { cur = { base: norm(x.base), model: x.model }; try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch {} on = true; why = ''; note(`decision model ${cur.model} at ${cur.base}`); emit(); return cur; }
  function forget() { cur = null; on = false; why = ''; try { localStorage.removeItem(KEY); } catch {} emit(); }
  // the saved one: is it there today? (quietly, at the start and after a failure)
  async function check() { if (!cur) return false; if (await level(cur.base) !== 'ok') { on = false; why = 'the browser has not allowed this page to reach it'; emit(); return false; } const x = await look(cur.base, 2500); if (x) connect(x); else { on = false; why = 'it does not answer: start it again'; emit(); } return on; }
  // each question alone: a non-causal decision model must not share a prompt between questions (llama.cpp issues 35409, 35597)
  let retry = 0;
  async function ask(state, questions, { images = [], ms = 8000 } = {}) {
    if (!cur) return null; if (!on) { if (performance.now() > retry) { retry = performance.now() + 30000; check(); } return null; }
    const t0 = performance.now(), one = async ([id, q]) => { const r = await fetch(cur.base + '/systemone', { method: 'POST', headers: { 'Content-Type': 'application/json', ...keyFor(cur.base) }, body: JSON.stringify({ model: cur.model, state: String(state ?? ''), ...(images.length ? { images } : {}), questions: { q } }), signal: AbortSignal.timeout(ms) });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text().catch(() => '')).slice(0, 120)}`); return [id, (await r.json())?.answers?.q]; };
    try { const a = Object.fromEntries(await Promise.all(Object.entries(questions).map(one))); n++; total += performance.now() - t0; return a; }
    catch (e) { on = false; retry = performance.now() + 10000; why = String(e.message || e).slice(0, 140); note('the decision model failed: ' + why); emit(); return null; }
  }
  const state = () => ({ on, model: cur?.model || '', base: cur?.base || '', n, ms: n ? Math.round(total / n) : null, why });

  // ---- the block in Settings and on the builder page
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const INSTALL = /win/i.test(navigator.platform || navigator.userAgent) ? 'winget install llama.cpp' : 'brew install llama.cpp';
  function panel(el, { btn = '', primary = btn, noteClass = '' } = {}) {
    if (!el || el.dataset.ds) return; el.dataset.ds = '1'; let msg = '', srv = null, timer = 0;
    const api = async (what, method = 'GET') => { try { const r = await fetch('/api/decider-server/' + what, { method, signal: AbortSignal.timeout(20000) }); return r.ok || r.status === 500 ? await r.json() : null; } catch { return null; } };
    const draw = () => {
      const s = state(), b = (id, t, c, title = '') => `<button type="button" class="${c}" data-ds="${id}" title="${esc(title)}">${t}</button>`;
      el.innerHTML = `<div data-ds-now><b>Quick decisions</b> (optional): ${s.on ? `✓ on: <code>${esc(s.model)}</code> at <code>${esc(s.base)}</code>${s.ms ? `, ${s.ms} ms a question` : ''}` : s.model ? `off now: ${esc(s.why || 'looking for it…')}` : 'off'}</div>
        <p class="${noteClass}">A small second model that only picks from a list, in a twentieth of a second, beside your chat model. With it the characters react at once, by what their chat model (or their nature) told them to do: attack, help, run, go on; and it reads decrees and dreams in the god worlds. If you run llama.cpp, this one line adds it to the same server (3.8 GB plus 0.7 GB for pictures, once; about 5.5 GB of graphics memory):</p>
        <pre style="white-space:pre-wrap;word-break:break-all;margin:4px 0;font-size:11px;user-select:all">${esc(CMD)}</pre>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0">${srv?.available && !s.on && !srv.running ? b('start', 'Start it', primary, 'runs the line above on this computer') : ''}${srv?.running ? b('stop', 'Stop it', btn, 'stops the one started here') : ''}${b('copy', 'Copy command', btn)}${b('find', 'Detect', btn, 'look for a decision model on llama.cpp on this computer')}${s.model ? b('forget', 'Do not use it', btn) : ''}</div>
        ${s.model && window.tablefolkReflex ? `<label style="display:flex;gap:6px;align-items:center;margin:6px 0"><input type="checkbox" data-ds-reflex ${window.tablefolkReflex.using ? 'checked' : ''}> The characters act on it</label>` : ''}
        <p class="${noteClass}" data-ds-msg ${msg ? '' : 'hidden'}>${msg}</p>`;
    };
    const say = h => { msg = h; draw(); };
    const poll = () => { clearInterval(timer); timer = setInterval(async () => { srv = await api('status'); const x = srv?.running && await find(); if (x) { clearInterval(timer); connect(x); say('It is ready.'); } else if (!srv?.running) { clearInterval(timer); say('It stopped: ' + esc(srv?.tail || 'no message')); } else say('Starting (the first time it downloads 4.5 GB)… ' + esc(srv.tail || '')); }, 2500); };
    el.addEventListener('change', e => { if (e.target.matches?.('[data-ds-reflex]')) window.tablefolkReflex?.use(e.target.checked); });
    el.addEventListener('click', async e => {
      const t = e.target.closest('button[data-ds]'); if (!t) return; const d = t.dataset.ds;
      if (d === 'copy') { let ok = true; try { await navigator.clipboard.writeText(CMD); } catch { ok = false; } say(`${ok ? 'Copied. Paste it into a terminal' : 'Select the line above and copy it into a terminal'}, wait for “is ready”, then press <b>Detect</b>. No llama.cpp yet? <code>${INSTALL}</code>`); }
      if (d === 'find') { say('Looking…'); const x = await find({ ask: true }); if (x) { connect(x); say('Found it. It is remembered in this browser.'); } else { const l = await level('http://localhost:9931/v1'); say(l === 'denied' || l === 'safari' ? 'Your browser does not let this site reach programs on this computer.' : 'No decision model found on ports ' + PORTS.join(', ') + '. Is the line above running, and has it said “is ready”?'); } }
      if (d === 'forget') { forget(); say(''); }
      if (d === 'start') { say('Starting…'); const there = await find({ ask: true }); if (there) { connect(there); return say('It was running already: connected.'); } const r = await api('start', 'POST'); if (r?.ok) { srv = { available: true, running: true }; poll(); } else say('Could not start it: ' + esc(r?.error || 'no answer')); }
      if (d === 'stop') { clearInterval(timer); await api('stop', 'POST'); srv = await api('status'); on = false; why = 'stopped'; emit(); say('Stopped.'); }
    });
    addEventListener('tablefolk-decider-server', draw); draw();
    if (local) api('status').then(s => { srv = s; draw(); });
  }
  window.tfDeciderServer = { CMD, saved: read, find, connect, forget, check, ask, state, panel, isDecider };
  // (looked for again while it is not there: a big village holds the page up for seconds as it opens, the one look ran out of time, and it stayed off, 2026-12-22)
  if (cur) setTimeout(check, 1500);
  setInterval(() => { if (cur && !on && why !== 'stopped' && !document.hidden) check(); }, 12000);
})();
