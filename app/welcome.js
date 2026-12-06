/* welcome.js -- the first thing a visitor sees: a few worlds to drop into,
 * each a click away, and the way to build their own.
 *
 * Shown when the app opens without a scenario (no #s=, no ?scenario=), and
 * from the "worlds" button in the top bar. The worlds are
 * scenarios/showcase.json: [{ "file": "goblin-bakery.json", "title", "pitch",
 * "who": ["goblin", "witch"], "tags": ["lives on its own"] }]; "who" are body
 * names whose tiles (assets/tiles/characters) show on the card.
 * Picking one plays it (tablefolkScenario.playScenario) and puts its file
 * (?scenario=) and its link (#s=) in the address bar.
 * At the top, "Open a world file" (and a file dropped anywhere on this
 * screen) opens a world shared as a picture, a .zip or a .json
 * (world-file.js read/pick) and plays it (tablefolkScenario.openWorld, which
 * puts its #s= link in the address bar), as the top bar's "open a world
 * file" does.
 * Loaded after scenario.js.
 */
(function () {
  const q = new URLSearchParams(location.search);
  if (window.TABLEFOLK_TABLETOP || q.has('tiles')) return;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let list = null, el = null;

  async function worlds() {
    if (list) return list;
    try { list = await (await fetch('/scenarios/showcase.json', { cache: 'no-cache' })).json(); } catch { list = []; }
    return list;
  }
  async function show() {
    const items = await worlds();
    if (!el) {
      el = document.createElement('div'); el.id = 'welcome'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'choose a world');
      document.body.appendChild(el);
      el.addEventListener('click', e => {
        if (e.target.closest('[data-open-file]')) return pickFile();
        const b = e.target.closest('[data-play]'); if (b) return play(items[+b.dataset.play]);
        if (e.target.closest('[data-close]') || e.target === el) hide();
      });
      addEventListener('keydown', e => { if (e.key === 'Escape' && el && !el.hidden) hide(); });
      // a world file dropped anywhere on this screen (scenario.js's own drop
      // handler on window does not see it: this one stops it, and hides the screen)
      let depth = 0;
      const files = e => [...(e.dataTransfer?.items || [])].some(i => i.kind === 'file') || (e.dataTransfer?.types || []).includes?.('Files');
      el.addEventListener('dragenter', e => { if (!files(e)) return; e.preventDefault(); depth++; el.classList.add('wl-dropping'); });
      el.addEventListener('dragover', e => { if (!files(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; el.classList.add('wl-dropping'); });
      el.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; el.classList.remove('wl-dropping'); } });
      el.addEventListener('drop', e => {
        depth = 0; el.classList.remove('wl-dropping');
        const f = e.dataTransfer?.files?.[0]; if (!f) return;
        e.preventDefault(); e.stopPropagation();
        openFile(f);
      });
    }
    el.innerHTML = `<div class="wl-card">
      <button class="wl-x" data-close aria-label="close">×</button>
      <div class="wl-drop" aria-hidden="true"><b>Drop the world file to play it</b><span>a Tablefolk picture (.png), a .zip or a .json</span></div>
      <div class="wl-open"><button type="button" class="wl-open-btn" data-open-file>Open a world file: picture, .zip or .json</button><span class="wl-open-hint">or drop one on this screen</span><span class="wl-open-msg" role="status" aria-live="polite"></span></div>
      <header><h1>Tablefolk</h1><p>Little worlds where the characters think for themselves, with a small AI running right in your browser. Pick one and press <kbd>P</kbd> for a living world, or walk in and talk to them.</p></header>
      <div class="wl-grid">${items.map((w, i) => `<button class="wl-world" data-play="${i}">
        <span class="wl-who">${(w.who || []).slice(0, 3).map(n => `<img alt="" src="/app/assets/tiles/characters/${esc(n)}.png" onerror="this.remove()">`).join('')}</span>
        <b>${esc(w.title)}</b><span class="wl-pitch">${esc(w.pitch)}</span>
        ${(w.tags || []).length ? `<span class="wl-tags">${w.tags.map(t => `<i>${esc(t)}</i>`).join('')}</span>` : ''}</button>`).join('')}
      </div>
      <footer><a class="wl-build" href="/builder/">Build your own world →</a><span>The characters' brain (Gemma, about 2 GB) downloads once, then runs on your own graphics card. Chrome or Edge on a computer works best.</span></footer>
    </div>`;
    el.hidden = false; document.documentElement.classList.add('welcome-open');
  }
  function hide() { if (el) el.hidden = true; document.documentElement.classList.remove('welcome-open'); }
  async function play(w) {
    if (!w) return;
    // still "busy" until the world (and its intro card) is up: the model
    // download question waits for that (world-integration.js)
    document.documentElement.classList.add('world-loading');
    hide();
    try {
      const scn = await (await fetch('/scenarios/' + w.file, { cache: 'no-cache' })).json();
      // the file stays in the address bar, so a reload opens its latest version (scenario.js openLink)
      const url = new URL(location.href); url.searchParams.set('scenario', '/scenarios/' + w.file); history.replaceState(history.state, '', url);
      await window.tablefolkScenario.playScenario(scn);
    } catch (e) { console.error('[welcome]', e); window.tablefolkToast?.('could not open that world: ' + e.message, { type: 'error' }); show(); }
    finally { setTimeout(() => document.documentElement.classList.remove('world-loading'), 400); }
  }
  // ---- a world from a file (app/world-file.js): a picture, a .zip or a .json
  function fileMsg(text, error) {
    const m = el?.querySelector('.wl-open-msg'); if (!m) return;
    m.textContent = text || ''; m.classList.toggle('wl-error', !!error);
  }
  async function pickFile() {
    const WF = window.tablefolkWorldFile;
    if (!WF) return fileMsg('opening world files is not available on this page', true);
    let scn;
    try { scn = await WF.pick(); }
    catch (e) { if (!/no file chosen/.test(e.message)) fileMsg('could not open that file: ' + e.message, true); return; }
    playWorld(scn);
  }
  async function openFile(f) {
    const WF = window.tablefolkWorldFile;
    if (!WF) return fileMsg('opening world files is not available on this page', true);
    if (!WF.isWorldFile(f)) return fileMsg(`${f.name} is not a world file: drop a Tablefolk picture (.png), a .zip or a .json`, true);
    fileMsg('reading ' + f.name + '…');
    let scn;
    try { scn = await WF.read(f); }
    catch (e) { console.error('[welcome]', e); return fileMsg(`could not open ${f.name}: ${e.message}`, true); }
    playWorld(scn);
  }
  async function playWorld(scn) {
    fileMsg('');
    document.documentElement.classList.add('world-loading');
    hide();
    try {
      // a file picked earlier on this screen would come back on reload: the #s= link replaces it
      const url = new URL(location.href); url.searchParams.delete('scenario'); history.replaceState(history.state, '', url);
      const S = window.tablefolkScenario;
      if (S.openWorld) await S.openWorld(scn); else await S.playScenario(scn);
    } catch (e) {
      console.error('[welcome]', e);
      window.tablefolkToast?.('could not open that world: ' + e.message, { type: 'error' });
      await show(); fileMsg('could not open that world: ' + e.message, true);
    }
    finally { setTimeout(() => document.documentElement.classList.remove('world-loading'), 400); }
  }
  function start() {
    // the top bar's "worlds" button
    const bar = document.getElementById('topBar');
    if (bar && !document.getElementById('worldsBtn')) {
      const b = document.createElement('button'); b.id = 'worldsBtn'; b.type = 'button'; b.className = 'worlds-btn'; b.textContent = 'worlds'; b.title = 'pick another world';
      b.onclick = show; bar.querySelector('.brand')?.after(b);
    }
    const linked = /(^|&)s(cenario)?=/.test(location.hash.replace(/^#/, '')) || q.has('scenario') || q.has('nowelcome');
    if (!linked) show();
  }
  if (window.TABLEFOLK_SCENE_READY) start(); else addEventListener('tablefolk-scene-ready', start, { once: true });
  window.tablefolkWelcome = { show, hide, openFile };
})();
