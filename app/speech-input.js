/* speech-input.js -- talk to characters with your voice.
 *
 * The 🎤 button in the chat box is hold-to-talk: it records while held down
 * (mouse, touch, or Space/Enter on the focused button) and sends on release;
 * a tap shorter than 0.35 s is dropped with a hint. The words go into the chat
 * box and are sent like typed text.
 *
 * Automatic (the default): the browser's own recognition (Chrome's on-device one
 * when it has it, its language pack about 300 MB; else its cloud one); without one,
 * the server's Gemma, else the player's own AI server when its model takes audio
 * (llama.cpp's GET /props); with none of them the 🎤 opens its settings.
 *
 * The cog beside the 🎤 (`panel()`): "Use a model on this computer", and which:
 *   TinyASR (Telegram), what it starts with: libs/hear/tiny-worker.js, 36 MB once, on
 *     the processor, no graphics memory. GPL-3.0-or-later: only fetched, from its
 *     makers, when the player picks it (vision-speech.md). It hears the browser's
 *     language (tiny-langs.js; English without a pack) and is told the names of the
 *     characters around (`names()`). It loads after the characters' model and the
 *     voice; a press before that records at once and waits for it afterwards. If it
 *     cannot load, Automatic's choice takes over until the next visit.
 *   Underdog Bark 3.0 (libs/hear/bark-worker.js; English, more accurate): asked before
 *     its download, loaded after the characters' model.
 * Off again: the model's worker ends (memory freed). The Voice pane's "Speech input"
 * has every choice.
 * Bark runs fp16 on the graphics card (1.3 GB download, about 1.2 GB of
 * graphics memory, 0.4 s a sentence) when the card has shader-f16 and 1.5 GB
 * left beside the chat model (and the voice, when it speaks), else int8 on the
 * processor (0.9 GB, no graphics memory, about 1.2 s a sentence). Measured with
 * tools/browser-test/asr-test.mjs: vision-speech.md.
 * The button names the recogniser in use (TinyASR, Bark GPU, Bark CPU, Chrome
 * on-device, Chrome cloud, Gemma (server), the own server's model) and its
 * tooltip the last transcription's time; a fallback also says so in a toast.
 */
(function () {
  let mode = null; // 'tiny' | 'bark' | 'gemma' | 'llama' | 'browser' | null
  let llama = null;   // { base, model } of the player's own server whose model hears (llama.cpp's GET /props: modalities.audio)
  const $ = id => document.getElementById(id);

  const pick = () => { try { return localStorage.getItem('tablefolk.speech') || 'auto'; } catch { return 'auto'; } };
  const barkOk = () => { try { return localStorage.getItem('tablefolk.barkOk'); } catch { return null; } };   // '1' yes, '0' declined
  const hasSR = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  async function detect() {
    const p = pick();
    if (p === 'tiny' && !tinyFailed) return 'tiny';
    if ((p === 'auto' || p === 'browser' || p === 'tiny') && hasSR()) return 'browser';
    if (p === 'bark' || p === 'bark-cpu') return 'bark';
    if (p === 'llama' && (await findLlama())) return 'llama';
    if (p !== 'llama') try {
      const r = await fetch('/api/status', { signal: AbortSignal.timeout(2500) });
      if (r.ok && (await r.json()).speech) return 'gemma';
    } catch {}
    if (p !== 'gemma' && (await findLlama())) return 'llama';
    return hasSR() ? 'browser' : null;
  }

  // the endpoint brain's server, when the player set one (not this server's proxy)
  async function findLlama() {
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('tablefolk_llm_endpoint') || '{}') || {}; } catch {}
    const bases = [saved.baseURL && !/^\/api\//.test(saved.baseURL) ? saved.baseURL : null].filter(Boolean);
    for (const b of bases) {
      const base = b.replace(/\/+$/, '');
      try {
        const r = await fetch(base.replace(/\/v1$/, '') + '/props', { signal: AbortSignal.timeout(2000) }), d = r.ok ? await r.json() : null;
        if (d?.modalities?.audio) return (llama = { base, model: d.model_alias || saved.model || '' });
      } catch {}
    }
    return (llama = null);
  }
  async function llamaText(wav) {
    const u8 = new Uint8Array(wav); let bin = ''; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    const r = await fetch(llama.base + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: llama.model || undefined, temperature: 0, max_tokens: 400,
      messages: [{ role: 'system', content: 'Perform ASR in English.' }, { role: 'user', content: [{ type: 'input_audio', input_audio: { data: btoa(bin), format: 'wav' } }] }] }) });
    const d = await r.json(); if (!r.ok) throw new Error(d.error?.message || 'transcription on your server failed');
    return d.choices?.[0]?.message?.content || '';
  }

  function button() {
    let b = $('micBtn');
    if (b) return b;
    const send = $('chatSend'); if (!send) return null;
    b = document.createElement('button');
    b.id = 'micBtn'; b.type = 'button'; b.className = 'mic-btn'; b.innerHTML = '🎤<span class="mic-engine"></span>';
    b.title = 'hold to talk, release to send';
    send.parentNode.insertBefore(b, send);
    cogBtn(b);
    b.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch {} press(); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, release);
    b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); press(); } });
    b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); release(); } });
    b.addEventListener('contextmenu', e => e.preventDefault());   // a long touch is not a menu
    return b;
  }
  // The cog beside the 🎤: the browser's own recognition, or a model on this computer
  const barkPicked = () => /^bark/.test(pick()), localPicked = () => barkPicked() || pick() === 'tiny';
  const lastLocal = () => { try { return localStorage.getItem('tablefolk.speechLocal') === 'bark' ? 'bark' : 'tiny'; } catch { return 'tiny'; } };
  function cogBtn(mic) {
    let t = $('micCog'); if (t) return t;
    t = document.createElement('button'); t.id = 'micCog'; t.type = 'button'; t.className = 'mic-cog';
    t.setAttribute('aria-label', 'speech input settings'); t.setAttribute('aria-expanded', 'false'); t.setAttribute('aria-controls', 'micPanel');
    t.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/><circle cx="12" cy="12" r="6.4"/></svg>';
    mic.parentNode.insertBefore(t, mic.nextSibling);
    t.addEventListener('click', () => panel($('micPanel')?.hidden !== false));
    paintPanel(); return t;
  }
  function panel(open, hint = '') {
    let el = $('micPanel');
    if (!el) {
      if (!open) return;
      el = document.createElement('div'); el.id = 'micPanel'; el.className = 'mic-panel'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'speech input');
      el.innerHTML = `<div class="mic-panel-h">Speech input</div><p class="mic-hint" hidden></p>
        <label class="mic-local"><input type="checkbox" id="micLocal"> Use a model on this computer</label>
        <div id="micModels">
          <label><input type="radio" name="micModel" value="tiny"><span><b>TinyASR</b> 36 MB once, on the processor. <span class="mic-lang"></span> <small>Free software by Telegram, <a href="https://github.com/dkaraush/tinyasr" target="_blank" rel="noopener">GPL-3.0</a>, downloaded from its makers.</small></span></label>
          <label><input type="radio" name="micModel" value="bark"><span><b>Underdog Bark</b> about 1 GB once, and as much memory. English, fewer mistakes.</span></label>
        </div>
        <p class="mic-now" aria-live="polite"></p>`;
      document.body.appendChild(el);
      $('micLocal').addEventListener('change', e => chooseLocal(e.target.checked ? lastLocal() : null));
      for (const r of el.querySelectorAll('[name=micModel]')) r.addEventListener('change', () => { try { localStorage.setItem('tablefolk.speechLocal', r.value); } catch {} if ($('micLocal').checked) chooseLocal(r.value); });
      el.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { panel(false); $('micCog')?.focus(); } });   // typing here never walks the avatar
      document.addEventListener('pointerdown', e => { if (!el.hidden && !el.contains(e.target) && !$('micCog')?.contains(e.target)) panel(false); }, true);
      tinyLang().then(l => {
        const name = t => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(t); } catch { return t; } }, own = String(navigator.language || 'en').split('-')[0];
        el.querySelector('.mic-lang').textContent = l ? `It hears ${name(own)}, your browser's language.` : `It hears English (it does not know ${name(own)}).`;
      });
    }
    el.hidden = !open; $('micCog')?.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open) return;
    const h = el.querySelector('.mic-hint'); h.textContent = hint; h.hidden = !hint;
    const c = $('micCog').getBoundingClientRect(), w = Math.min(300, innerWidth - 16);
    el.style.width = w + 'px'; el.style.left = Math.max(8, Math.min(c.right - w, innerWidth - w - 8)) + 'px';
    if (c.top > innerHeight / 2) { el.style.bottom = innerHeight - c.top + 8 + 'px'; el.style.top = ''; } else { el.style.top = c.bottom + 8 + 'px'; el.style.bottom = ''; }
    paintPanel(); if (hint) $('micLocal').focus();
  }
  function paintPanel() {
    const t = $('micCog'), on = localPicked(); if (t) t.title = `Speech input settings (now: ${engine || 'none'})`;
    const el = $('micPanel'); if (!el) return;
    $('micLocal').checked = on; $('micModels').dataset.on = on ? '1' : '0';
    const m = barkPicked() ? 'bark' : on ? 'tiny' : lastLocal(); for (const r of el.querySelectorAll('[name=micModel]')) r.checked = r.value === m;
    const st = state(), where = mode === 'tiny' || mode === 'bark' ? 'your voice stays on this computer' : engine === 'Chrome cloud' ? 'the browser sends your voice to its maker' : '';
    el.querySelector('.mic-now').textContent = `Now: ${engine || 'none'}${st.status && st.status !== 'ready' ? ', ' + st.status : ''}${where ? ' (' + where + ')' : ''}.`;
  }
  // which: 'tiny', 'bark', or null for the browser's own again
  async function chooseLocal(which) {
    if (which === 'bark') await setBark(true);
    else { await setMode(which || 'auto'); if (!which) window.tablefolkToast?.('speech input: ' + (engine || 'none'), { type: 'info' }); }
    paintPanel();
  }
  async function setBark(on) {
    if (!on) return chooseLocal(null);
    const before = pick() === 'tiny' ? 'tiny' : 'auto';
    if (barkOk() === '0') try { localStorage.removeItem('tablefolk.barkOk'); } catch {}   // a "no" before does not block a click that asks for it
    if (!(await barkAsk())) { try { localStorage.setItem('tablefolk.speechLocal', 'tiny'); } catch {} await setMode(before); return; }
    await setMode('bark');
    setState('loading', 'loading the speech model…');
    try { await barkLoad(); window.tablefolkToast?.('speech input: Underdog Bark ready, hold 🎤 while you talk', { type: 'info' }); }
    catch (e) { window.tablefolkToast?.('speech model: ' + e.message, { type: 'error' }); }
    setState('idle'); showEngine();
  }
  function barkUnload() {
    try { barkWorker?.terminate(); } catch {}
    barkWorker = null; barkReady = null; barkIsReady = false;
    for (const [, w] of barkWait) w.reject(new Error('speech model unloaded')); barkWait.clear();
    window.tablefolkLoad?.set?.('speech', { label: '🎤 Speech input', text: 'unloaded', state: 'ready' });
  }
  let modeSeq = 0;   // the newest choice wins (Bark's check of the card may answer after Bark was declined)
  function setMode(m) {
    const seq = ++modeSeq;
    try { localStorage.setItem('tablefolk.speech', m); } catch {}
    const sel = $('speechMode'); if (sel) sel.value = m;
    if (!/^bark/.test(m) && barkWorker) barkUnload();
    if (m !== 'tiny' && tinyWorker) tinyUnload();
    tinyFailed = false;
    mode = null; lastNote = ''; paintPanel();
    return detect().then(async x => { const name = await guessEngine(x); if (seq !== modeSeq) return; mode = x; showEngine(name); if (x === 'tiny') tinyLoad().catch(tinyGone); });
  }
  const setState = (st, title) => { const b = button(); if (!b) return; b.dataset.state = st; b.disabled = st === 'loading'; if (title) b.title = title; };
  // Which recogniser is in use, on the button itself (every mode, not only
  // dev): Bark GPU / Bark CPU, Chrome on-device / Chrome cloud, Gemma, the own server's model.
  let engine = '', lastNote = '';
  function showEngine(name, note) {
    if (name != null) engine = name; if (note != null) lastNote = note;
    const b = button(), tag = b?.querySelector('.mic-engine'); if (!tag) return;
    tag.textContent = engine; paintPanel();
    b.setAttribute('aria-label', 'speak' + (engine ? ' (' + engine + ')' : ''));
    if (b.dataset.state === 'idle') b.title = `speak${engine ? ' with ' + engine : ''}${lastNote ? ' (' + lastNote + ')' : ''}: hold to talk, release to send. The cog picks the speech input.`;
  }
  async function guessEngine(m) {
    if (m === 'tiny') return 'TinyASR';
    if (m === 'bark') { const p = await barkPlan(); return 'Bark ' + (p.variant === 'q8' ? 'CPU' : 'GPU'); }
    if (m === 'gemma') return 'Gemma (server)';
    if (m === 'llama') return (llama?.model || 'own server').replace(/\.gguf$/i, '').replace(/-GGUF$/i, '').slice(0, 18);
    if (m === 'browser') {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      let a = null; try { a = await SR?.available?.({ langs: [navigator.language || 'en-US'], processLocally: true }); } catch {}
      return a === 'available' || a === 'downloadable' || a === 'downloading' ? 'Chrome on-device' : 'Chrome cloud';
    }
    return 'off';
  }

  function deliver(text) {
    text = String(text || '').trim();
    if (!text) { window.tablefolkToast?.('heard nothing', { type: 'error' }); return; }
    const input = $('chatInput'); if (!input) return;
    input.value = text;
    $('chatSend')?.click();
  }

  // ---- Gemma (server) path: record, convert to 16 kHz mono WAV, post.
  let rec = null, chunks = [], stream = null;
  async function startRecording() {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      if (discard) { discard = false; setState('idle'); showEngine(); return; }
      setState('busy', 'transcribing…');
      const t0 = performance.now(), took = () => `last one ${((performance.now() - t0) / 1000).toFixed(1)} s`;
      try {
        const blob = new Blob(chunks, { type: rec.mimeType });
        // what the microphone gave: kept for tablefolkSpeech.playLast(), and a silent clip
        // is not sent (the recognisers hear "Yeah" or "Thank you" in silence)
        const pcm = await toPcm16k(blob), lv = level(pcm);
        last = { blob, ...lv };
        console.log(`[speech] ${mode}: ${lv.seconds.toFixed(1)} s, peak ${lv.peak.toFixed(3)}, loud ${Math.round(lv.voiced * 100)}%`);
        if (lv.peak < .015 || lv.voiced < .02) { window.tablefolkToast?.(`speech: the microphone sent ${lv.peak < .002 ? 'silence' : 'almost nothing'} (peak ${lv.peak.toFixed(3)}); check the input device (tablefolkSpeech.playLast() plays it back)`, { type: 'error' }); return; }
        if (mode === 'tiny') { const text = await tinyText(pcm); console.log('[speech] heard:', JSON.stringify(text)); showEngine('TinyASR', took() + `, mic peak ${lv.peak.toFixed(2)}`); deliver(text); return; }
        if (mode === 'bark') { const text = await barkText(pcm); console.log('[speech] heard:', JSON.stringify(text)); showEngine('Bark ' + (barkVariant === 'q8' ? 'CPU' : 'GPU'), took() + `, mic peak ${lv.peak.toFixed(2)}`); deliver(text); return; }
        const wav = await toWav16k(blob);
        if (mode === 'llama') { const text = await llamaText(wav); showEngine(null, took()); deliver(text); return; }
        const r = await fetch('/api/transcribe', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'transcription failed');
        showEngine(null, took()); deliver(d.text);
      } catch (e) {
        window.tablefolkToast?.('speech: ' + e.message, { type: 'error' });
        if (mode === 'tiny') tinyFailed = true;
        if (window.SpeechRecognition || window.webkitSpeechRecognition) {
          mode = 'browser'; guessEngine('browser').then(n => { showEngine(n, 'fell back after an error'); window.tablefolkToast?.('speech input now: ' + n, { type: 'info' }); });
        }
        else if (mode === 'tiny') { mode = await detect(); const n = await guessEngine(mode); showEngine(n, 'TinyASR failed'); window.tablefolkToast?.('speech input now: ' + n, { type: 'info' }); }
      } finally { setState('idle'); showEngine(); }
    };
    rec.start();
    setState('rec', 'listening… release to send');
  }
  // peak, length, and the share of 20 ms frames louder than -40 dBFS
  let last = null;
  function level(pcm) {
    let peak = 0, voiced = 0, frames = 0;
    for (let i = 0; i + 320 <= pcm.length; i += 320) {
      let e = 0; for (let j = i; j < i + 320; j++) { const v = pcm[j]; e += v * v; if (v > peak) peak = v; else if (-v > peak) peak = -v; }
      frames++; if (Math.sqrt(e / 320) > .01) voiced++;
    }
    return { peak, seconds: pcm.length / 16000, voiced: frames ? voiced / frames : 0 };
  }
  async function toPcm16k(blob) {
    const ctx = new AudioContext();
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    ctx.close();
    const rate = 16000, off = new OfflineAudioContext(1, Math.ceil(buf.duration * rate), rate);
    const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
    return (await off.startRendering()).getChannelData(0);
  }
  // ---- TinyASR (in this browser, on the processor)
  let tinyWorker = null, tinyReady = null, tinyIsReady = false, tinyId = 0, tinyFailed = false, tinyInfo = null; const tinyWait = new Map();
  // its pack for the browser's language, or null (chosen by hand: English then)
  async function tinyLang() {
    if (tinyInfo) return tinyInfo;
    if (typeof WebAssembly !== 'object' || typeof DecompressionStream !== 'function') return null;
    try { return (tinyInfo = (await import('/libs/hear/tiny-langs.js')).tinyLanguage(navigator.language)); } catch { return null; }
  }
  function tinyLoad() {
    return tinyReady ||= tinyLang().then(l => new Promise((res, rej) => {
      const { code, pack, mb } = l || { code: 'en', pack: 'en-ru-uk', mb: 33 };
      const fail = msg => { tinyReady = null; tinyWorker?.terminate(); tinyWorker = null; for (const [, w] of tinyWait) w.reject(new Error(msg)); tinyWait.clear(); loadEvent({ text: msg, state: 'error' }); rej(new Error(msg)); };
      const w = tinyWorker = new Worker('/libs/hear/tiny-worker.js', { type: 'module' });
      w.onmessage = e => {
        const m = e.data;
        if (m.type === 'note') window.tablefolkDiag?.note('speech', m.text);
        else if (m.type === 'progress') { loadPct = Math.round(m.fraction * 100); loadNote = m.note; loadText = m.text; loadEvent({ text: m.text }); paintPanel(); }
        else if (m.type === 'ready') { tinyIsReady = true; paintPanel(); loadEvent({ text: 'ready: hold 🎤 to talk', state: 'ready' }); window.tablefolkDiag?.note('speech', `TinyASR ready on the processor (${code})`); res(); }
        else if (m.type === 'text') { tinyWait.get(m.id)?.resolve(m.text); tinyWait.delete(m.id); }
        else if (m.type === 'error') { if (m.id != null) { tinyWait.get(m.id)?.reject(new Error(m.message)); tinyWait.delete(m.id); } else fail(m.message); }
      };
      w.onerror = e => fail(e.message || 'speech worker failed');
      w.postMessage({ type: 'load', lang: code, pack, mb });
    }));
  }
  function tinyUnload() {
    try { tinyWorker?.terminate(); } catch {}
    tinyWorker = null; tinyReady = null; tinyIsReady = false;
    for (const [, w] of tinyWait) w.reject(new Error('speech model unloaded')); tinyWait.clear();
  }
  // it could not load: what Automatic would take, until the next visit or choice
  async function tinyGone(e) {
    if (mode !== 'tiny' || rec?.state === 'recording') return;
    tinyFailed = true; window.tablefolkDiag?.note('speech', 'TinyASR failed: ' + e.message);
    mode = await detect(); showEngine(await guessEngine(mode), 'TinyASR could not load');
    window.tablefolkToast?.(`TinyASR could not load (${e.message}); speech input now: ${engine || 'none'}`, { type: 'error' });
  }
  // the names a player is likely to say: the characters of this place, the nearest first
  // (the library keeps the 32 rarest words; ordinary ones it drops itself)
  function names() {
    const S = window.TABLEFOLK_STATE, me = S?.playerAvatar?.root?.position, far = c => { const q = c.root?.position; return me && q ? Math.hypot(q.x - me.x, q.z - me.z) : 0; };
    // as the bubbles name them: "sir_pleasance1" is Sir Pleasance
    const say = c => String(window.tablefolkNameOf?.(c.id) || c.id).replace(/[_,\s]+/g, ' ').replace(/\d+/g, '').trim().replace(/(^|\s)\p{L}/gu, x => x.toUpperCase());
    const all = (S?.characters || []).filter(c => c !== S.playerAvatar).map(c => [far(c), say(c)]).sort((a, b) => a[0] - b[0]).map(x => x[1]).filter(Boolean);
    return [...new Set(all)].slice(0, 32).join(', ');
  }
  async function tinyText(pcm, hint = names()) {
    await tinyLoad();
    const audio = pcm.slice();
    return new Promise((resolve, reject) => { const id = ++tinyId; tinyWait.set(id, { resolve, reject }); tinyWorker.postMessage({ type: 'transcribe', id, audio, names: hint }, [audio.buffer]); });
  }
  // ---- Underdog Bark (in this browser): the model lives in a worker
  // fp16 on the graphics card when it has room, else int8 on the processor
  async function barkPlan() {
    const forced = new URLSearchParams(location.search).get('asrvariant');   // ?asrvariant=q8|fp16|q4 (q4: tests only, garbles some long clips)
    if (forced) return { variant: forced, gb: forced === 'q4' ? 0.5 : forced === 'q8' ? 0.9 : 1.3 };
    let f16 = false; try { f16 = !!(await navigator.gpu?.requestAdapter())?.features.has('shader-f16'); } catch {}
    // the voice on the card counts too: Breeze ~3 GB, ZONOS3-Mini ~1.5 (measured 1.45 speaking; it was left out before 2026-12-04)
    const d = window.tablefolkDevice, eng = window.tablefolkTTS?.engine || $('ttsEngine')?.value || '', voiceGB = /breeze/.test(eng) ? 3 : /zonos/.test(eng) ? 1.5 : 0;
    const roomy = !d || d.freeGB == null || d.freeGB - voiceGB >= 1.5;
    barkWhy = pick() === 'bark-cpu' ? 'the processor was chosen in the Voice pane' : barkCpuOnly ? 'the graphics card ran out of memory before' : !f16 ? 'no shader-f16 on this graphics card: the processor' : !roomy ? `${Math.round((d.freeGB - voiceGB) * 10) / 10} GB of graphics memory left${voiceGB ? ' beside the voice' : ''} (Bark wants 1.5): the processor` : 'the graphics card has room';
    // its budget at decision time (diagnostics.js "Memory budget")
    (window.tablefolkBudget ||= {}).bark = { at: Date.now(), freeGB: d?.freeGB ?? null, voiceGB, voice: eng, need: 1.5, gpu: !!(f16 && roomy && pick() !== 'bark-cpu' && !barkCpuOnly), why: barkWhy };
    return f16 && roomy && pick() !== 'bark-cpu' && !barkCpuOnly ? { variant: 'fp16', gb: 1.3 } : { variant: 'q8', gb: 0.9 };
  }
  // asked before recording (not after): yes keeps it, no falls back for good (the pane can pick it again)
  async function barkAsk() {
    if (barkOk() === '1') return true;
    const { gb } = await barkPlan();
    const yes = confirm(`Speech input in this browser needs a one-time ${gb} GB download (Underdog Bark 3.0, kept in the browser; your voice never leaves this computer). Download it?`);
    try { localStorage.setItem('tablefolk.barkOk', yes ? '1' : '0'); } catch {}
    return yes;
  }
  // the R2 mirror only where the page allows it (window.tablefolkMirrorAllowed: @tablefolk/models)
  const BARK_HF = 'https://huggingface.co/ai-ecoverse/Underdog-Bark-3.0-ONNX/resolve/main/';
  const mirrorOk = () => window.tablefolkMirrorAllowed?.() ?? /(^|\.)tablefolk\.world$|^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const BARK_URLS_ = () => mirrorOk() ? ['https://geebr-models.mindroot.io/underdog-bark-3.0/', BARK_HF] : [BARK_HF];
  // the on-screen readout of downloads (load-status.js)
  const loadEvent = d => window.dispatchEvent(new CustomEvent('tablefolk-load', { detail: { key: 'speech', label: '🎤 Speech input', state: 'loading', ...d } }));
  let barkWorker = null, barkReady = null, barkId = 0, barkVariant = null, barkIsReady = false, loadPct = 0, loadNote = '', loadText = '', barkWhy = ''; const barkWait = new Map();
  function barkLoad() {
    if (barkReady) return barkReady;
    if (barkOk() !== '1') return Promise.reject(new Error('download not approved'));
    const urls = (new URLSearchParams(location.search).get('asr') ? [new URLSearchParams(location.search).get('asr')] : []).concat(BARK_URLS_());
    barkReady = barkPlan().then(plan => new Promise((res, rej) => {
      barkVariant = plan.variant; showEngine('Bark ' + (plan.variant === 'q8' ? 'CPU' : 'GPU'));
      barkWorker = new Worker('/libs/hear/bark-worker.js', { type: 'module' });
      barkWorker.onmessage = e => {
        const m = e.data;
        if (m.type === 'note') { window.tablefolkDiag?.note('speech', m.text); return; }
        // m.text: the whole line, with the files' source and speed (@tablefolk/models downloadText)
        if (m.type === 'progress') { loadPct = Math.round(m.fraction * 100); loadNote = m.note || ''; loadText = m.text || ''; loadEvent({ text: m.text || `${loadNote} ${loadPct}%`.trim() }); const b = button(); if (b) { b.title = `speech model: ${m.note} ${loadPct}% (the 🎤 works once it is loaded)`; const tag = b.querySelector('.mic-engine'); if (tag) tag.textContent = loadPct + '%'; } }
        else if (m.type === 'ready') { barkIsReady = true; loadEvent({ text: 'ready: hold 🎤 to talk', state: 'ready' }); window.tablefolkDiag?.note('speech', `Underdog Bark ready on the ${plan.variant === 'q8' ? 'processor' : 'graphics card'}`); res(); }
        else if (m.type === 'text') barkWait.get(m.id)?.resolve(m.text), barkWait.delete(m.id);
        else if (m.type === 'error') { if (m.id != null) barkWait.get(m.id)?.reject(new Error(m.message)), barkWait.delete(m.id); else { barkReady = null; loadEvent({ text: m.message, state: 'error' }); rej(new Error(m.message)); } }
      };
      barkWorker.onerror = e => { barkReady = null; loadEvent({ text: e.message || 'speech worker failed', state: 'error' }); rej(new Error(e.message || 'speech worker failed')); };
      loadEvent({ text: 'starting' });
      barkWorker.postMessage({ type: 'load', urls, variant: plan.variant });
    }));
    return barkReady;
  }
  // A WebGPU error (seen with the card full: Breeze and llama.cpp beside the game, 5.7 of 6 GB) moves
  // Bark to the processor for the rest of the session and reads the clip again there.
  let barkCpuOnly = false;
  async function barkText(pcm) {
    await barkLoad();
    const copy = pcm.slice();
    const once = audio => new Promise((resolve, reject) => { const id = ++barkId; barkWait.set(id, { resolve, reject }); barkWorker.postMessage({ type: 'transcribe', id, audio }, [audio.buffer]); });
    try { return await once(pcm); }
    catch (e) {
      if (barkCpuOnly || !/webgpu|OrtRun|GPU/i.test(e.message)) throw e;
      barkCpuOnly = true; barkWorker?.terminate(); barkWorker = null; barkReady = null;
      window.tablefolkToast?.('speech: the graphics card is full; Underdog Bark moves to the processor', { type: 'info' }); window.tablefolkDiag?.note('speech', 'the graphics card was full: Underdog Bark moved to the processor'); showEngine('Bark CPU');
      await barkLoad(); return once(copy);
    }
  }
  async function toWav16k(blob) {
    const pcm = await toPcm16k(blob);
    const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, 16000, true);
    out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    return out.buffer;
  }

  // ---- Browser path.
  let recog = null;
  // Chrome's on-device recognition when it has (or can install) the language pack: the audio stays here.
  // Measured on LibriSpeech (asr-test.mjs, 2026-11-01): 3.6% WER clean, 2.0% through a laptop-mic filter.
  async function startBrowser() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition, lang = navigator.language || 'en-US';
    let local = false;
    try {
      const o = { langs: [lang], processLocally: true }, a = await SR.available?.(o);
      if (a === 'available') local = true;
      else if (a === 'downloadable' || a === 'downloading') { setState('busy', 'installing Chrome\'s speech recognition for ' + lang + '…'); local = !!(await SR.install(o)); }
    } catch {}
    recog = new SR(); recog.lang = lang; recog.interimResults = true; recog.continuous = true; recog.maxAlternatives = 1;
    if (local) recog.processLocally = true;
    let latest = '';
    recog.onresult = e => { latest = [...e.results].map(x => x[0].transcript).join(' '); };   // on stop, the latest words (final or not)
    recog.onerror = e => { if (e.error !== 'aborted') window.tablefolkToast?.('speech: ' + e.error, { type: 'error' }); };
    recog.onend = () => { recog = null; setState('idle'); showEngine(); if (discard) { discard = false; return; } deliver(latest); };
    showEngine(local ? 'Chrome on-device' : 'Chrome cloud');
    recog.start(); setState('rec', (local ? 'listening (on this device)' : 'listening (the browser\'s cloud recognition)') + '… release to send');
  }

  // Hold to talk: press starts (after any first-time approval or model load,
  // which end the press), release sends. Starting is async (the microphone
  // permission, the recogniser), so a release that comes first stops it as
  // soon as it has started.
  let held = false, pressAt = 0, discard = false;
  function press() { if (held) return; held = true; pressAt = performance.now(); start(false).finally(() => { if (!held) stopNow(); }); }
  function release() { if (!held) return; held = false; stopNow(); }
  function stopNow() {
    if (rec?.state !== 'recording' && !recog) return;
    if (performance.now() - pressAt < 350) { discard = true; window.tablefolkToast?.('hold 🎤 while you talk, let go to send', { type: 'info' }); }
    if (rec?.state === 'recording') rec.stop(); else if (discard) recog.abort(); else recog.stop();
  }
  // click-style toggle for scripts and tests: start, or stop and send
  async function toggle() {
    if (rec?.state === 'recording') { rec.stop(); return; }
    if (recog) { recog.stop(); return; }
    return start(true);
  }
  async function start(toggled) {
    if (rec?.state === 'recording' || recog) return;
    if (button()?.dataset.state === 'busy' || button()?.dataset.state === 'loading') return;
    mode ??= await detect();
    if (mode === 'bark') {
      if (barkOk() !== '1') held = false;   // the question ends the press
      if (!(await barkAsk())) { window.tablefolkToast?.('speech input: Underdog Bark not downloaded (the cog beside the 🎤 has others)', { type: 'error' }); return; }
      else if (!barkIsReady) {
        // the model first: the button waits (disabled, with its progress) instead of recording into a long delay
        held = false; setState('loading', 'loading the speech model…');
        try { await barkLoad(); } catch (e) { setState('idle'); window.tablefolkToast?.('speech model: ' + e.message, { type: 'error' }); return; }
        setState('idle'); showEngine(); window.tablefolkToast?.('speech input ready: hold 🎤 while you talk', { type: 'info' }); return;
      }
    }
    if (!held && !toggled) return;   // let go before it could start
    try {
      if (mode === 'tiny' && !tinyReady) tinyLoad().catch(() => {});   // it loads while you speak
      if (mode === 'tiny' || mode === 'gemma' || mode === 'bark' || mode === 'llama') await startRecording();
      else if (mode === 'browser') await startBrowser();
      else { held = false; panel(true, 'This browser has no speech recognition of its own. A model on this computer can do it:'); }
    } catch (e) { window.tablefolkToast?.('microphone: ' + e.message, { type: 'error' }); setState('idle'); }
  }

  // Preloaded when it was approved before (Underdog Bark), once the characters'
  // model is ready (no contest for the graphics card): the 🎤 stays disabled
  // with its progress until then. First time: the first click asks, then loads.
  async function preload() {
    if (mode === 'tiny') {   // small: loaded by itself, last in the queue; the 🎤 works meanwhile (it records, then waits)
      await window.tablefolkLoading?.turn('speech');
      if (mode === 'tiny') await tinyLoad().catch(tinyGone);
      return;
    }
    if (mode !== 'bark' || !barkPicked() || barkOk() !== '1' || barkIsReady) return;   // only when the player picked it
    setState('loading', 'the speech model loads after the characters\' model…');
    await window.tablefolkLoading?.turn('speech');   // after the world is shown, the model and the voice (loading.js)
    for (let i = 0; i < 240 && !/ready|fail|error|skipped/i.test($('brainStatus')?.textContent || ''); i++) await new Promise(r => setTimeout(r, 500));
    try { await barkLoad(); } catch (e) { window.tablefolkDiag?.note('speech', 'Underdog Bark failed: ' + e.message); }
    setState('idle'); showEngine();
  }
  const init = () => { const sel = $('speechMode'); if (sel) sel.value = pick(); button(); setState('idle'); detect().then(async m => { mode = m; const e = await guessEngine(m); showEngine(e);
    const why = { tiny: 'TinyASR in this browser, on the processor (chosen with the cog beside the 🎤)', bark: barkOk() === '1' ? 'in this browser (downloaded before or approved): ' + barkWhy : 'in this browser; asks before its download on the first 🎤 click', gemma: 'this server\'s Gemma', llama: 'your own AI server\'s model, which takes audio', browser: pick() === 'auto' ? 'the browser\'s own (the default; the cog beside the 🎤 has models on this computer)' : 'the browser\'s own' }[m] || 'none available';
    window.tablefolkDiag?.note('speech', `${e}: ${why}`); preload(); }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  function state() {
    const st = button()?.dataset.state;
    return { engine, ready: mode === 'bark' ? barkIsReady : mode === 'tiny' ? tinyIsReady : !!mode, error: false,
      status: st === 'loading' ? (loadText || `loading ${loadPct ? loadPct + '%' : ''} ${loadNote}`.trim()) : st === 'rec' ? 'listening' : mode === 'tiny' && !tinyIsReady ? (tinyReady ? loadText || 'loading' : 'loads after the characters\' model') : mode === 'bark' && !barkIsReady ? (barkOk() === '1' ? 'not loaded yet' : 'downloads on the first 🎤 click (asks first)') : 'ready',
      why: mode === 'bark' ? barkWhy : mode === 'tiny' ? 'small, on the processor' : '' };
  }
  window.tablefolkSpeech = { toggle, toWav16k, toPcm16k, detect, barkText, tinyText, names, panel, chooseLocal, state,
    get last() { return last && { seconds: last.seconds, peak: last.peak, voiced: last.voiced }; },
    playLast() { if (!last) return 'nothing recorded yet'; const a = new Audio(URL.createObjectURL(last.blob)); a.play(); return { seconds: last.seconds, peak: last.peak }; }, setMode, setBark, get engine() { return engine; } };
})();
