/* diagnostics.js -- what this device is, what runs, and why: for players.
 *
 *   window.tablefolkDiag.note(area, text)   record a decision or a fallback
 *       ('device', 'brain', 'voice', 'speech', 'graphics'); also console.info
 *   window.tablefolkDiag.notes()            the list so far
 *
 * Settings shows "Running now" (#runningNow): the characters' brain, the
 * voice, the speech input and the graphics, each with its state and why it
 * was chosen, plus the offer of the better voice when it fits here. The
 * "This device" tab (its own rail icon since 2026-12-04, #deviceReport)
 * starts with the memory budget (budgetHtml: the graphics memory detected
 * and how, what the characters' model and the graphics take, what was left
 * for the voice, each voice against it and the pick; Bark and the decision
 * model with their own sums; window.tablefolkBudget, written by the code
 * that decides, so the numbers are those of the decision), then everything detected (graphics
 * card and its memory, what is left beside the brain, this browser's
 * abilities, storage) and every decision with its time. Both refresh while
 * open. Sources: window.tablefolkDevice (libs/device/index.js through
 * world-integration.js), window.tablefolkBrowser (browser-check.js),
 * window.tablefolkTTS (pocket-tts-manager.js), window.tablefolkSpeech
 * (speech-input.js), window.TABLEFOLK_GFX (graphics-settings.js).
 * It also wires "Download models from" (#modelSource) in the This device pane.
 */
(() => {
  'use strict';
  const list = [];
  const t0 = performance.now();
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function note(area, text) {
    const n = { t: performance.now(), area, text: String(text) };
    // the same line again (a retry) only once
    if (list.length && list[list.length - 1].area === area && list[list.length - 1].text === n.text) return;
    list.push(n); if (list.length > 300) list.shift();
    try { console.info('[tablefolk ' + area + ']', text); } catch {}
    if (visible()) render();
  }
  const visible = () => document.getElementById('pane-settings')?.classList.contains('active') || document.getElementById('pane-device')?.classList.contains('active');

  const brainStatus = () => (document.getElementById('brainStatus')?.textContent || '').trim();
  function rows() {
    const out = [];
    // the characters' brain
    // (an endpoint that did not answer: endpoint-check.js's words, the same as the top bar's and the notice's)
    const b = window.tablefolkBrainInfo?.(), bp = window.tablefolkBrainProblem, st = bp?.active ? bp.text : brainStatus();
    out.push(['Characters', b ? b.label : 'none yet', st || '', bp?.active || /fail|error/i.test(st) ? 'bad' : /ready/i.test(st) ? 'ok' : 'busy', window.tablefolkBrainWhy || '', 'endpoint']);
    // how much the game helps the characters (mind.js tiers)
    // (none of the brain's own rows while it does not answer: the characters are on their prepared lines, whatever its size)
    const tier = !bp?.active && window.tablefolkMind?.tier?.(null);
    if (tier && b) out.push(['Character help', tier, { basic: 'the game fights back, drinks potions and eats for them in a pinch; short memory', capable: 'they choose from concrete options in danger; the game steps in at the brink; they plan, reflect and glance', ambitious: 'no reflexes; longer memory and conversation' }[tier], 'ok', 'by the brain\'s size; a world can set "expect"']);
    // how much the characters decide for themselves (agency.js: the setting, the capability check)
    const ag = b && !bp?.active && window.tablefolkAgency?.diagRow?.(); if (ag) out.push(ag);
    // the game mode (modes.js: living, adventure, turns) and why
    if (window.tfDeciderServer?.saved()) { const dd = window.tablefolkDecision?.diagRow?.(); if (dd) out.push(dd); }
    const md = window.tablefolkModes?.diagRow?.(); if (md) out.push(md);
    // the voice
    const tts = window.tablefolkTTS;
    if (tts) {
      const label = tts.engineLabel?.() || tts.engine || 'not loaded yet';
      const state = localStorage.getItem('tablefolkTtsEnabled') === '0' ? 'off (🔇)' : tts.ready ? 'ready' : tts.loading ? 'loading' : tts.lastStatus || 'not loaded yet';
      out.push(['Voice', label, (tts.upgrade?.state === 'downloading' ? 'Breeze downloading: ' + (tts.upgrade.text || '') + ' · ' : '') + state, tts.ready ? 'ok' : /fail|error/i.test(state) ? 'bad' : 'busy', tts.why || '']);
    }
    // speech input
    const sp = window.tablefolkSpeech?.state?.();
    if (sp) out.push(['Speech input', sp.engine || 'none', sp.status || '', sp.ready ? 'ok' : sp.error ? 'bad' : 'busy', sp.why || '']);
    // graphics
    const g = window.TABLEFOLK_GFX, e = window.TABLEFOLK_STATE?.engine;
    const gfxName = window.tablefolkGfxMode || (g?.cpu2d ? '2D Tiles (0 GPU)' : g?.ultralow ? 'Retro 3D (WebGL2)' : (g?.quality || '?') + ' quality');
    const gfxWhy = window.tablefolkGfxWhy || g?.why || 'change it in Graphics';
    const gfxStat = e ? (e._isCpu2D ? `${e.getRenderWidth()}×${e.getRenderHeight()} · CPU 2D` : `${e.getRenderWidth()}×${e.getRenderHeight()} · ${Math.round(e.getFps?.() || 0)} fps`) : '';
    out.push(['Graphics', gfxName, gfxStat, 'ok', gfxWhy]);
    return out;
  }
  function renderRunning() {
    const box = document.getElementById('runningNow'); if (!box) return;
    const tts = window.tablefolkTTS;
    const offer = tts?.canOfferBreeze?.() ? `<button type="button" class="diag-offer" data-diag="breeze">Get the better voice: ${esc(tts.offerLabel?.() || 'Breeze TTS 2 (2.5 GB, runs on this graphics card)')}</button>` : '';
    // the characters' row: "change" opens Settings > "Your own AI server or OpenRouter key" (world-integration.js)
    box.innerHTML = rows().map(([what, val, st, cls, why, change]) => `<div class="diag-row ${cls}"><b>${esc(what)}</b><span>${esc(val)}${change && window.tablefolkOpenEndpoint ? ` <button type="button" class="diag-change" data-diag="${change}" title="your own AI server or OpenRouter key">change</button>` : ''}</span><small>${esc(st)}${why ? ` · <i>${esc(why)}</i>` : ''}</small></div>`).join('') + offer;
  }
  const gb = n => n == null ? '?' : (Math.round(n * 10) / 10) + ' GB';
  let storage = null;
  // ---- the graphics-memory budget: the numbers each choice used when it was made
  // (window.tablefolkBudget: .voice from pocket-tts-manager.js, .bark from speech-input.js;
  // decider.js's state()), in the order they come off what the card has. Not recomputed here.
  const VOICE_NAMES = { 'zonos-web': 'ZONOS3-Mini', 'breeze-web': 'Breeze TTS 2' };
  function budgetHtml() {
    const d = window.tablefolkDevice, hw = d?.hw, B = window.tablefolkBudget || {}, V = B.voice, base = V?.base;
    if (!hw) return '<p class="pane-note">checking this device…</p>';
    const r = n => n == null || Number.isNaN(n) ? '?' : String(Math.round(n * 10) / 10), g = n => r(n) + ' GB';
    const when = at => at ? ' <small>(' + new Date(at).toLocaleTimeString() + ')</small>' : '';
    const rows = [];   // [step, amount, left, how]
    const memHow = hw.vramGB ? 'the card\'s own memory: ' + (hw.memWhy || 'from its name') : hw.shared ? 'shared with the system' + (hw.sharedGB ? ', about ' + hw.sharedGB + ' GB (' + hw.memWhy + ')' : '') : 'not known (the card is not in the table, nothing measured)';
    rows.push(['Graphics memory detected', hw.vramGB ? g(hw.vramGB) : hw.sharedGB ? '~' + g(hw.sharedGB) : '?', '', memHow + (hw.gpu ? ' · ' + hw.gpu : '')]);
    const lv = window.tablefolkLiveVRAM;
    if (lv && lv.freeGB != null) {
      const usedEst = hw.vramGB && !lv.capped ? Math.max(0, +(hw.vramGB - lv.freeGB).toFixed(2)) : null;
      rows.push(['Live free VRAM (measured)', usedEst != null ? '~' + g(usedEst) + ' in use' : '', (lv.capped ? '≥ ' : '~') + lv.freeGB.toFixed(2) + ' GB', `probed on ${lv.method} in ${lv.ms} ms (${lv.why})${window.tablefolkGfxAuto ? ' · auto-detect would pick ' + window.tablefolkGfxAuto.mode + ' (' + window.tablefolkGfxAuto.why + ')' : ''}`]);
    }
    if (base) {
      if (hw.shared) rows.push(['Usable by models', g(base.usableGB), g(base.usableGB), /mac/i.test(hw.os || '') || hw.vendor === 'apple' ? 'two thirds of shared memory (Metal\'s limit)' : hw.cls === 'computer' ? 'half of shared memory' : '40% on a phone or tablet']);
      rows.push(['− Characters\' model: ' + base.model, g(base.modelGB), g(base.freeAfterModel), base.modelFrom]);
      rows.push(['− Graphics beyond that 0.5 GB', g(base.gfxExtraGB), g(base.free), `${base.quality || '?'} quality: the scene takes ${g(base.gfxGB)} (its textures counted, never under the quality's floor: 2D Tiles 0, Retro 3D 0.15, light 0.45, medium 0.8, high 1.6)`]);
    } else rows.push(['Left beside the characters\' model', '', g(d.freeGB), 'the voice has not been chosen yet']);
    const table = '<table class="diag-table diag-budget"><tr><th></th><th>takes</th><th>left</th></tr>' + rows.map(([a, b, c, how]) => `<tr><th>${esc(a)}${how ? `<small>${esc(how)}</small>` : ''}</th><td>${esc(b)}</td><td>${esc(c)}</td></tr>`).join('') + '</table>';
    // the voice: each engine on the card against what was left, then the pick
    let voice = '';
    if (V) {
      const items = Object.entries(V.engines || {}).map(([id, e]) => `<li class="${e.why ? 'no' : 'yes'}"><b>${esc(VOICE_NAMES[id] || id)}</b> wants ${g(e.need)}${e.free != null ? ', ' + g(e.free) + ' left' : ''}: ${!e.why ? 'fits' : /^-?[\d.]+ GB of graphics memory left/.test(e.why) ? 'no, too little left' : 'no, ' + esc(e.why)}</li>`);
      items.push('<li class="yes"><b>Pocket-TTS</b> (or the browser\'s own speech): on the processor, no graphics memory</li>');
      voice = `<div class="diag-budget-h">Voice${when(V.at)}</div><ul class="diag-budget-list">${items.join('')}</ul>`
        + (V.pick ? `<p class="diag-budget-pick">Chosen: <b>${esc(V.pickLabel || V.pick)}</b>: ${esc(V.pickWhy || '')}</p>` : '');
    }
    // beside them: speech input (Underdog Bark)
    const more = [];
    const bk = B.bark;
    if (bk) more.push(`<li class="${bk.gpu ? 'yes' : 'no'}"><b>Speech input (Underdog Bark)</b>${when(bk.at)}: ${g(bk.freeGB)} left beside the characters' model${bk.voiceGB ? ' − ' + g(bk.voiceGB) + ' for the voice' : ''}, wants ${g(bk.need)} on the card: ${bk.gpu ? 'the graphics card' : 'the processor'} (${esc(bk.why || '')})</li>`);
    const em = window.tablefolkEmbed;
    more.push(`<li class="na"><b>Not counted</b>: the search-by-meaning model (EmbeddingGemma, about 0.2 GB${em?.device ? ', on ' + esc(em.device) : ''}${em?.state ? ', ' + esc(em.state) : ''})${!bk ? ', speech input (not decided yet)' : ''}; the voice's check does not count Bark</li>`);
    return table + voice + `<ul class="diag-budget-list">${more.join('')}</ul>`;
  }
  function renderDevice() {
    const box = document.getElementById('deviceReport'); if (!box) return;
    const d = window.tablefolkDevice, hw = d?.hw, B = window.tablefolkBrowser || {};
    const kv = pairs => '<table class="diag-table">' + pairs.filter(Boolean).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('') + '</table>';
    const yes = v => v ? 'yes' : 'no';
    const ua = navigator.userAgent || '';
    const isFF = /Firefox\//i.test(ua), isSafari = /Safari\//i.test(ua) && !/Chrom|Edg|OPR|Firefox/i.test(ua);
    const browserHint = isFF ? 'Firefox hides system memory and currently runs WebGPU compute slower on macOS (so larger in-browser models like Bonsai 2 or Gemma 4 E4B may be skipped). Use Chrome/Edge for big in-browser models, or click Detect in Settings → Brain to connect a local server (Strata, oMLX, Ollama).'
      : isSafari ? 'Safari lacks JSPI (needed by larger in-browser WASM/WebGPU engines) and blocks https → localhost. Use Chrome/Edge for in-browser AI or local servers, or Sign in with OpenRouter.'
      : '';
    const sections = [
      ['Memory budget', budgetHtml()],
      ['Graphics card', kv([
        ['Detected', hw?.gpu || B.adapter?.description || 'unknown'],
        ['Renderer string', hw?.renderer || ''],
        ['WebGPU adapter', hw?.adapter || [B.adapter?.vendor, B.adapter?.architecture].filter(Boolean).join(' ') || (B.webgpu === false ? 'none' : '')],
        ['Device', hw ? [{ phone: 'phone', tablet: 'tablet', xr: 'headset', computer: 'computer' }[hw.cls], hw.model, hw.os, hw.arch].filter(Boolean).join(', ') : 'checking…'],
        ['Graphics memory', hw ? (hw.vramGB ? hw.vramGB + ' GB (' + (hw.memWhy || 'from the card\'s name') + ')' : hw.shared ? 'shared with the system' + (hw.sharedGB ? ', about ' + hw.sharedGB + ' GB (' + hw.memWhy + ')' : '') : 'unknown (card not in the table)') : 'checking…'],
        window.tablefolkLiveVRAM && ['Live free VRAM (measured)', (window.tablefolkLiveVRAM.capped ? '≥ ' : '~') + window.tablefolkLiveVRAM.freeGB.toFixed(2) + ' GB (' + window.tablefolkLiveVRAM.method + ', ' + window.tablefolkLiveVRAM.why + ')'],
        window.tablefolkGfxAuto && ['Graphics auto-detect', window.tablefolkGfxAuto.mode + ' (' + window.tablefolkGfxAuto.why + ')'],
        hw?.vramOptions && ['Which one is yours', '__VRAM__'],
        ['Memory bandwidth (measured)', hw?.bwGBs ? hw.bwGBs + ' GB/s' : hw ? 'not measured' : '?'],
        ['Model choice', hw?.choiceWhy || ''],
        ['Measured model speed here', Object.entries((() => { try { return JSON.parse(localStorage.getItem('tablefolkBrainSpeed') || '{}'); } catch { return {}; } })()).map(([k, v]) => `${k} ${Math.round(v.cps)} chars/s (${v.turns} turns)`).join('; ') || 'none yet'],
        ['Left beside the characters\' model', d ? gb(d.freeGB) : '?'],
        ['Largest buffer', hw?.maxBufferGB ? hw.maxBufferGB + ' GB' : ''],
        ['shader-f16 (Breeze, fast speech input)', hw ? yes(hw.f16) : B.f16 != null ? yes(B.f16) : '?'],
      ])],
      ['This browser', kv([
        ['Browser', [B.name, B.version, B.os && 'on ' + B.os].filter(Boolean).join(' ') || navigator.userAgent],
        browserHint && ['Browser note', browserHint],
        ['JSPI (Breeze, Qwen on the graphics card)', B.jspi != null ? yes(B.jspi) : '?'],
        ['Cross-origin isolated (threads)', yes(window.crossOriginIsolated)],
        ['Processor threads', navigator.hardwareConcurrency || '?'],
        ['System memory (as the browser reports it, rounded)', navigator.deviceMemory ? navigator.deviceMemory + ' GB' : '?'],
        ['Stored by this site', storage ? `${gb(storage.usage / 2 ** 30)} of ${gb(storage.quota / 2 ** 30)} allowed` : 'checking…'],
      ])],
      ['Running now', '<div class="running-now">' + rows().map(([what, val, st, cls, why]) => `<div class="diag-row ${cls}"><b>${esc(what)}</b><span>${esc(val)}</span><small>${esc(st)}${why ? ` · <i>${esc(why)}</i>` : ''}</small></div>`).join('') + '</div>'],
      ['Decisions and fallbacks', list.length ? '<ol class="diag-log">' + list.map(n => `<li><span>${((n.t - t0) / 1000).toFixed(1)} s</span><b>${esc(n.area)}</b> ${esc(n.text)}</li>`).join('') + '</ol>' : '<p class="pane-note">none yet</p>'],
    ];
    const vram = (hw?.vramOptions || []).map(n => `<button type="button" class="diag-vram${n === hw.vramGB ? ' on' : ''}" data-diag="vram" data-gb="${n}">${n} GB</button>`).join(' ') + ' <small>(the page reloads to pick models again)</small>';
    box.innerHTML = sections.map(([h, body]) => `<div class="section-subtitle">${esc(h)}</div>${body.replace('__VRAM__', vram)}`).join('')
      + '<button type="button" class="diag-copy" data-diag="copy">copy this report</button>';
  }
  function render() { try { renderRunning(); renderDevice(); } catch (e) { console.warn('[diag]', e); } }
  function text() {
    const box = document.getElementById('deviceReport');
    return box ? box.innerText : '';
  }
  document.addEventListener('click', e => {
    const b = e.target.closest?.('[data-diag]'); if (!b) return;
    if (b.dataset.diag === 'breeze') window.tablefolkTTS?.upgradeToBreezeWeb?.();
    if (b.dataset.diag === 'endpoint') window.tablefolkOpenEndpoint?.();
    if (b.dataset.diag === 'vram') window.tablefolkSetCardMemory?.(+b.dataset.gb);
    if (b.dataset.diag === 'decider') { window.tablefolkDecision?.set?.(b.dataset.v); render(); }
    if (b.dataset.diag === 'copy') navigator.clipboard?.writeText(text()).then(() => window.tablefolkToast?.('report copied'), () => {});
  });
  // ---- where models download from (Settings → This device, #modelSource): Automatic, the
  // Tablefolk mirror or Hugging Face; @tablefolk/models sourcePreference through
  // world-integration.js (window.tablefolkModelSource). Until that module has loaded, the same
  // rule here (localStorage tablefolkModelSource, ?mirror=1 / ?mirror=0), so an early voice or
  // speech download already follows the player's choice.
  const prefNow = () => {
    const q = new URLSearchParams(location.search).get('mirror');
    if (/^(1|true|mirror)$/.test(q || '')) return 'mirror';
    if (/^(0|false|hf)$/.test(q || '')) return 'hf';
    let v = null; try { v = localStorage.getItem('tablefolkModelSource'); } catch {}
    return v === 'mirror' || v === 'hf' ? v : 'auto';
  };
  window.tablefolkMirrorAllowed ||= () => { const p = prefNow(); return p === 'mirror' || (p === 'auto' && /(^|\.)tablefolk\.world$|^(localhost|127\.0\.0\.1)$/.test(location.hostname)); };
  window.tablefolkModelSource ||= { get: prefNow, set: v => { try { v === 'mirror' || v === 'hf' ? localStorage.setItem('tablefolkModelSource', v) : localStorage.removeItem('tablefolkModelSource'); } catch {} } };
  const SOURCE_WORDS = { auto: 'Automatic: the Tablefolk mirror, Hugging Face when the mirror does not answer', mirror: 'the Tablefolk mirror (Cloudflare)', hf: 'Hugging Face (files only Tablefolk hosts still come from its mirror)' };
  function wireSource() {
    const sel = document.getElementById('modelSource'); if (!sel || sel.dataset.wired) return;
    sel.dataset.wired = '1';
    const fromUrl = new URLSearchParams(location.search).has('mirror');
    sel.value = window.tablefolkModelSource.get();
    const hint = document.getElementById('modelSourceNote');
    if (fromUrl) { sel.disabled = true; if (hint) hint.textContent = 'Set by ?mirror= in the address for this visit.'; }
    sel.addEventListener('change', () => {
      window.tablefolkModelSource.set(sel.value);
      note('device', 'models download from ' + SOURCE_WORDS[sel.value] + ' from now on (models already downloaded stay)');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireSource); else wireSource();
  setInterval(() => { if (visible()) render(); }, 1500);
  navigator.storage?.estimate?.().then(s => { storage = s; }).catch(() => {});
  window.tablefolkDiag = { note, notes: () => list.slice(), render, budgetHtml: () => { try { return budgetHtml(); } catch (e) { return ''; } } };
})();
