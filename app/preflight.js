(() => {
  'use strict';

  // ---------------------------------------------------------------------
  // DEV FLAGS (query string). Neither is a supported user path.
  //   ?webgl=1  force the WebGL2 engine (headless swiftshader advertises
  //             WebGPU then loses the device, so WebGPU-only gating makes the
  //             app impossible to screenshot for art review)
  //   ?art=1    ART REVIEW MODE: skip the ~3 GB LiteRT model download/load and
  //             the Pocket-TTS worker, so the scene renders in seconds
  // ---------------------------------------------------------------------
  const _q = new URLSearchParams(location.search);
  // ?tabletop=1: the board from straight above, for printing or a screen laid
  // flat (tabletop.js); no model, plain lighting, no post effects.
  window.TABLEFOLK_TABLETOP = _q.has('tabletop');
  window.TABLEFOLK_ART_MODE = _q.has('art') || window.TABLEFOLK_TABLETOP;
  window.TABLEFOLK_FORCE_WEBGL = _q.has('webgl');
  // Still mode: no physics stepping, no per-frame CPU vertex animation.
  // Implied by art review mode; ?still=1 enables it on its own, ?still=0
  // keeps physics running in art mode (tests of things being used: with the
  // step at 0 a collider moved onto a light chest flings it away).
  window.TABLEFOLK_STILL_MODE = _q.has('still') ? _q.get('still') !== '0' : window.TABLEFOLK_ART_MODE;
  // Hide the water entirely (?nowater=1) - sanity check for the water pass.
  window.TABLEFOLK_NOWATER = _q.has('nowater');
  if (window.TABLEFOLK_ART_MODE) console.warn('TABLEFOLK: art review mode - LLM and TTS disabled');

  const scripts = [
    ['https://cdn.jsdelivr.net/npm/pako@1.0.11/dist/pako_deflate.min.js'],
    ['https://cdn.jsdelivr.net/npm/upng-js@2.1.0/UPNG.js'],
    ['https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js'],
    ['note-svg.js?v=20261025c'],
    ['recorder.js?v=20261018a'],
    ['video-recorder.js?v=20261107b'],
    ['confirm-dialog.js?v=20261018a'],
    ['toast.js?v=20261018a'],
    ['sfx.js?v=20261122b'],
    ['ui-polish.js?v=20261220a'],
    ['tabs.js?v=20261220a'],
    ['library.js?v=20261018a'],
    ['packs.js?v=20261220a'],
    ['https://cdn.babylonjs.com/babylon.js'],
    ['https://cdn.babylonjs.com/loaders/babylonjs.loaders.min.js'],
    ['https://cdn.babylonjs.com/havok/HavokPhysics_umd.js'],
    ['https://cdn.babylonjs.com/meshopt_decoder.js'],
    ['meshopt.js?v=20261219a'],
    ['loading.js?v=20261220a'],
    ['world-file.js?v=20261206a'],
    ['tts/voice-sample.js?v=20261115b'],
    ['tts/pocket-tts-manager.js?v=20261219c'],
    ['tts/tts-ui.js?v=20261215b'],
    ['load-status.js?v=20261202a'],
    ['look.js?v=20261120a'],
    ['sky.js?v=20261219a'],
    ['perf-monitor.js?v=20261018a'],
    ['graphics-settings.js?v=20261218a'],
    ['terrain-hd.js?v=20261019c'],
    ['cpu2d.js?v=20261210c'],
    ['sentence-keys.js?v=20261220f', 'module'],   // before every other listener for keys
    ['app.js?v=20261221a'],
    ['bodies.js?v=20261220a'],
    ['scenery.js?v=20261220a'],
    ['combat.js?v=20261213a'],
    ['spells.js?v=20261127a'],
    ['reactions.js?v=20261115b'],
    ['terrain.js?v=20261210a'],
    ['surroundings.js?v=20261210a'],
    ['buildings.js?v=20261220b'],
    ['walls.js?v=20261206a'],
    ['darkness.js?v=20261122a'],

    ['roofs.js?v=20261222a'],
    ['cutaway.js?v=20261220b'],
    ['head-window.js?v=20261101f'],
    ['locks.js?v=20261024a'],
    ['fp-hands.js?v=20261206a'],
    ['senses.js?v=20261222b'],
    ['sight.js?v=20261212c'],
    ['packages.js?v=20261222b'],
    ['embed.js?v=20261211p'],
    ['books.js?v=20261211p'],
    ['book-reader.js?v=20261206b'],
    ['debug-panel.js?v=20261206c'],
    ['mind.js?v=20261219e'],
    ['uses.js?v=20261220a'],
    ['roles.js?v=20261120c'],
    ['play.js?v=20261222a'],
    ['animals.js?v=20261114c'],
    ['live.js?v=20261222b'],
    ['director.js?v=20261127a'],
    ['clock.js?v=20261219a'],
    ['jobs.js?v=20261222a'],
    ['threats.js?v=20261219b'],
    ['chatter.js?v=20261219c'],
    ['autonomy-profile.js?v=20261127c'],
    ['acting-core.js?v=20261220b'],
    ['schemes-core.js?v=20261219g'],
    ['agency.js?v=20261222b'],
    ['modes-core.js?v=20261219c'],
    ['modes.js?v=20261220a'],
    ['plan-core.js?v=20261127f'],
    ['orders-core.js?v=20261219b'],
    ['weather.js?v=20261127b'],
    ['powers.js?v=20261222a'],
    ['designate.js?v=20261222a'],
    ['orders.js?v=20261219a'],
    ['spawn-tool.js?v=20261220c'],
    ['decider.js?v=20261222b'],
    ['speech-input.js?v=20261204b'],
    ['worldgen-own.js?v=20261222a'],
    ['decider-server.js?v=20261222f'],
    ['reflex.js?v=20261222c'],
    ['characters-ai.js?v=20261222a'],
    ['menus.js?v=20261220d', 'module'],
    ['story.js?v=20261127a', 'module'],
    ['skills.js?v=20261212a'],
    ['trade.js?v=20261024c'],
    ['procgen.js?v=20261128b'],
    ['scenario.js?v=20261220b'],
    ['sections.js?v=20261121c'],
    ['registry.js?v=20261120b'],
    ['tabletop.js?v=20261127d'],
    ['welcome.js?v=20261220a'],
    ['tile-render.js?v=20261025d'],
    ['llm_js/world-integration.js?v=20261220g', 'module'],
  ];

  function browserSummary() {
    const ua = navigator.userAgent;
    const safari = ua.match(/Version\/(\d+(?:\.\d+)?).*Safari\//);
    const firefox = ua.match(/Firefox\/(\d+(?:\.\d+)?)/);
    const chromium = ua.match(/(?:Chrome|Chromium|Edg)\/(\d+(?:\.\d+)?)/);
    if (safari && !/Chrome|Chromium|Edg/.test(ua)) return `Safari ${safari[1]}`;
    if (firefox) return `Firefox ${firefox[1]}`;
    if (chromium) return `Chromium ${chromium[1]}`;
    return navigator.userAgentData?.brands?.map(x => `${x.brand} ${x.version}`).join(', ') || 'This browser';
  }

  // title: something else than "this browser cannot" (then the list of browsers stays out of it)
  function showCompatibility(reason, detail, title = '') {
    if (title) {
      const h = document.querySelector('#compatibilityScreen h1'), help = document.querySelector('#compatibilityScreen .compatibility-help');
      if (h) h.textContent = title; if (help) help.hidden = true;
    }
    document.body.classList.remove('tablefolk-preflight-pending');
    document.body.classList.add('tablefolk-incompatible');
    const screen = document.getElementById('compatibilityScreen');
    const reasonNode = document.getElementById('compatibilityReason');
    const detailNode = document.getElementById('compatibilityDetail');
    if (reasonNode) reasonNode.textContent = title ? `${reason} ${detail}` : reason;
    // what was detected and which browsers work (browser-check.js)
    const bc = window.TablefolkBrowserCheck, r = bc?.publish(null);
    const hintNode = document.getElementById('compatibilityHint');
    if (hintNode && r && !title) { hintNode.textContent = bc.hint(r); hintNode.hidden = false; }
    if (detailNode) detailNode.textContent = title ? (r ? bc.line(r) : browserSummary()) : r ? `${bc.line(r)} · ${detail}` : `${browserSummary()} · ${detail}`;
    if (screen) screen.hidden = false;
  }

  // app.js: the game could not start, or its graphics are gone for good
  window.tablefolkCannotStart = (reason, detail, title = 'The world could not start.') => {
    showCompatibility(reason, detail, title);
    const screen = document.getElementById('compatibilityScreen'); if (screen) document.body.appendChild(screen);
  };

  // Local copies of the CDN libraries (tools/vendor-fetch.sh writes them and
  // vendor/manifest.json, CDN URL -> file). A listed URL loads from vendor/
  // first and falls back to the CDN; with no manifest everything comes from
  // the CDN as before. window.tablefolkVendorUrl(url) gives the same mapping
  // to later scripts (app.js's environment texture).
  let vendorFiles = {};
  window.tablefolkVendorUrl = url => vendorFiles[url] ? new URL('vendor/' + vendorFiles[url], location.href).href : url;
  async function loadVendorManifest() {
    try {
      const r = await fetch('vendor/manifest.json', { cache: 'no-cache' });
      if (r.ok) vendorFiles = (await r.json()).files || {};
    } catch {}
  }

  // a slow or dropping line: twice more, under another address (a browser remembers that a module failed)
  async function loadAgain(src, type) {
    for (let i = 0; ; i++) {
      try { return await loadScriptOnce(i ? src + (src.includes('?') ? '&' : '?') + 'again=' + i : src, type); }
      catch (e) { if (i >= 2) throw e; console.warn('[preflight] did not load, trying again:', src); await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
    }
  }

  // the characters' part did not arrive and the world is already up: it stays up, with a way to load again
  function offerReload() {
    const bar = document.createElement('div'); bar.id = 'loadAgainBar'; bar.setAttribute('role', 'alert');
    bar.style.cssText = 'position:fixed;left:50%;top:84px;transform:translateX(-50%);z-index:100000;display:flex;gap:12px;align-items:center;max-width:min(560px,92vw);padding:12px 16px;border-radius:12px;background:#1d1512;color:#fff;border:1px solid #d9a05b;font:15px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px #0009';
    const t = document.createElement('span'); t.textContent = 'Part of the game did not arrive over your connection, so the characters cannot talk yet.';
    const go = document.createElement('button'); go.textContent = 'Load again'; go.style.cssText = 'flex:none;padding:8px 14px;border:0;border-radius:8px;background:#d9a05b;color:#1d1512;font:600 15px system-ui,sans-serif;cursor:pointer'; go.onclick = () => location.reload();
    bar.append(t, go); document.body.appendChild(bar);
  }

  async function loadScript(src, type) {
    const local = window.tablefolkVendorUrl(src);
    if (local === src) return loadAgain(src, type);
    try { return await loadScriptOnce(local, type); }
    catch (e) { console.warn('[preflight] local copy failed, using the CDN:', local); return loadAgain(src, type); }
  }

  function loadScriptOnce(src, type) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      if (type) script.type = type;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Could not load ${src}`));
      document.body.appendChild(script);
    });
  }

  async function start() {
    const q = new URLSearchParams(location.search);
    const gfxQ = q.get('gfx');
    let savedCpu2D = false, savedUltra = false;
    try {
      savedCpu2D = sessionStorage.getItem('tablefolk_cpu2d') === '1' || JSON.parse(localStorage.getItem('tablefolkGfxSettings') || '{}').quality === 'cpu2d';
      savedUltra = sessionStorage.getItem('tablefolk_ultralow_fallback') === '1';
    } catch {}
    const skipGpuCheck = q.has('webgl') || gfxQ === '2d' || gfxQ === 'cpu2d' || gfxQ === 'ultralow' || savedCpu2D || savedUltra;
    if (!skipGpuCheck && (!('gpu' in navigator) || !navigator.gpu)) {
      showCompatibility(
        'WebGPU is not available in this browser.',
        'The WebGPU browser API was not found. No model or world files were loaded.'
      );
      return;
    }

    let adapter;
    if (!skipGpuCheck) {
      try {
        // (a graphics process that has hung never answers: the page stayed blank)
        const late = {}, ask = () => Promise.race([navigator.gpu.requestAdapter(), new Promise(r => setTimeout(() => r(late), 12000))]);
        adapter = await ask();
        if (adapter === late) adapter = await ask();
        // no adapter: while the browser's graphics process is starting (or starting again after a crash) there is none for a
        // second or two, and a good card was told "this browser cannot run Tablefolk" (a rented box, 2026-12-20): ask again
        let again = 0; try { again = sessionStorage.getItem('tablefolk_webgpu_retried') ? 9 : 4; } catch { again = 4; }
        for (; !adapter && again > 0; again--) { await new Promise(r => setTimeout(r, 900)); adapter = await ask(); }
        if (adapter === late) {
          showCompatibility('The graphics system is not answering.', 'This usually clears when you close the browser completely and open it again. If it keeps happening, restart the computer or update the graphics driver.', 'The world cannot be drawn just now.');
          return;
        }
      } catch (error) {
        showCompatibility(
          'WebGPU could not start on this device.',
          `The browser rejected the graphics adapter check: ${error?.message || 'unknown error'}`
        );
        return;
      }
      if (!adapter) {
        showCompatibility(
          'WebGPU is present, but no compatible graphics adapter is available.',
          'WebGPU may be disabled, blocked, or unsupported by this browser/device combination.'
        );
        return;
      }
    }

    // record what this browser can do (window.tablefolkBrowser), from the
    // adapter above: synchronous, nothing awaited. A world drawn without WebGPU (WebGL, 2D, ultra-low) skipped the
    // check above, and "no adapter" then told the voice and model pickers the card had no WebGPU at all ("ZONOS3-Mini
    // can't run here: no usable graphics adapter", 2026-12-14): ask anyway, never blocking the game on it
    if (skipGpuCheck && !adapter && navigator.gpu) { try { adapter = await Promise.race([navigator.gpu.requestAdapter(), new Promise(r => setTimeout(() => r(null), 3000))]); } catch { adapter = null; } }
    try { window.TablefolkBrowserCheck?.publish(adapter || null); } catch {}
    document.body.classList.remove('tablefolk-preflight-pending');
    document.body.classList.add('tablefolk-compatible');
    try {
      await loadVendorManifest();
      for (const [src, type] of scripts) await loadScript(src, type);
    } catch (error) {
      console.error('[character preflight] startup resource failed', error);
      if (/world-integration/.test(error?.message || '')) return offerReload();
      document.body.classList.remove('tablefolk-compatible');
      window.tablefolkCannotStart('Your browser is fine, but part of the game did not arrive over the connection.', 'Check the connection, then try again: what has already arrived is kept.', 'The game did not finish loading.');
    }
  }

  document.getElementById('compatibilityRetry')?.addEventListener('click', () => location.reload());
  start();
})();
