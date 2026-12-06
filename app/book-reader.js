/* book-reader.js -- reading one of the world's books (books.js) page by page.
 *
 * The Adventurer pane's "read" button on a book (play.js) opens it: the cover
 * first (the book's `cover` picture, else one drawn in its `color` with the
 * title and author), then a title page, then the book's passages (`chunks`,
 * the overlap books.js chunk() carries from one passage into the next taken
 * out) laid out into pages that fit the screen: two facing pages on a wide
 * screen, one on a phone. Page numbers; ‹ › buttons, the arrow keys (also
 * PageUp/PageDown, Space, A/D, Home/End), a click on a page's outer edge or a
 * swipe turn the pages; Esc, ✕ or a click outside the book close it. While it
 * is open every key stops here (the player does not walk) and a living world
 * holds still (modes.js holdFor 'reading a book').
 *
 * Fonts: IM Fell English (titles) and EB Garamond (text), from Google Fonts,
 * loaded the first time a book opens; Georgia until they come.
 *
 * Pagination: greedy, measured in a hidden page of the same size (whole
 * passages while they fit, then the words of the one that does not, by
 * bisection). Pages are worked out as far as needed at once and the rest in
 * idle time ("page 5 of ~240" until the count is known); a resize or the fonts
 * arriving lays the book out again from the passage on screen.
 *
 *   window.tablefolkBookReader.open(bookOrIdOrTitle)   false when it is not a book
 *   window.tablefolkBookReader.close()
 *   window.tablefolkBookReader.isOpen
 */
(function () {
  const FONTS = 'https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,600;1,400&family=IM+Fell+English:ital@0;1&display=swap';
  const TITLE_FONT = "'IM Fell English', 'EB Garamond', Georgia, serif", BODY_FONT = "'EB Garamond', Georgia, 'Times New Roman', serif";
  const esc = s => String(s ?? '').replace(/[<&>"]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' }[c]));

  let fontsAsked = false;
  function loadFonts() {
    if (fontsAsked) return; fontsAsked = true;
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = FONTS; document.head.appendChild(l);
  }
  function css() {
    if (document.getElementById('bookReaderCss')) return;
    const s = document.createElement('style'); s.id = 'bookReaderCss';
    s.textContent = `
#bookReader{position:fixed;inset:0;z-index:1200;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:14px 12px;box-sizing:border-box;background:rgba(10,8,6,.78);backdrop-filter:blur(4px);animation:br-fade .18s ease-out both;touch-action:pan-y;user-select:none;-webkit-user-select:none}
@keyframes br-fade{from{opacity:0}to{opacity:1}}
#bookReader .br-book{position:relative;display:flex;flex:0 0 auto;filter:drop-shadow(0 14px 30px rgba(0,0,0,.55))}
#bookReader .br-page{position:relative;box-sizing:border-box;overflow:hidden;background:#f2e8cf;background-image:radial-gradient(ellipse at 50% 40%,rgba(255,250,235,.55),rgba(0,0,0,0) 70%),linear-gradient(180deg,rgba(120,90,40,.06),rgba(120,90,40,.12));color:#2b2116;border-radius:3px}
#bookReader .br-book.spread .br-page.left{border-radius:4px 0 0 4px;box-shadow:inset -18px 0 22px -14px rgba(70,45,15,.45)}
#bookReader .br-book.spread .br-page.right{border-radius:0 4px 4px 0;box-shadow:inset 18px 0 22px -14px rgba(70,45,15,.45)}
#bookReader .br-page.blank{background:#e9dcbc}
#bookReader .br-text,#bookReaderMeasure .br-text{position:absolute;box-sizing:border-box;font:400 var(--br-fs,18px)/1.5 ${BODY_FONT};text-align:justify;hyphens:auto;-webkit-hyphens:auto;overflow:hidden}
#bookReader .br-text p,#bookReaderMeasure .br-text p{margin:0;text-indent:1.4em}
#bookReader .br-text p.first,#bookReaderMeasure .br-text p.first,#bookReader .br-text p.cont,#bookReaderMeasure .br-text p.cont{text-indent:0}
#bookReader .br-text p.first::first-letter,#bookReaderMeasure .br-text p.first::first-letter{font:400 3.1em/0.8 ${TITLE_FONT};float:left;padding:.08em .08em 0 0;color:#6b2d2d}
#bookReader .br-num{position:absolute;left:0;right:0;bottom:12px;text-align:center;font:italic 400 14px/1 ${BODY_FONT};color:#7a6648}
#bookReader .br-head{position:absolute;left:0;right:0;top:14px;text-align:center;font:400 13px/1 ${TITLE_FONT};letter-spacing:.06em;color:#8a7350;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 30px}
#bookReader .br-titlepage{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:12% 10%;text-align:center}
#bookReader .br-titlepage h2{margin:0;font:400 clamp(24px,4.2vh,40px)/1.15 ${TITLE_FONT};color:#3a2614}
#bookReader .br-titlepage .by{font:italic 400 clamp(16px,2.4vh,22px)/1.3 ${BODY_FONT};color:#5c4630}
#bookReader .br-titlepage .about{font:400 15px/1.45 ${BODY_FONT};color:#6c5638;max-width:30em}
#bookReader .br-orn{font:400 26px/1 ${TITLE_FONT};color:#8a6a3a}
#bookReader .br-cover{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:14% 12%;text-align:center;color:#f3dfb0;background:var(--br-color,#6b2d2d);background-image:radial-gradient(ellipse at 50% 35%,rgba(255,255,255,.14),rgba(0,0,0,0) 60%),linear-gradient(90deg,rgba(0,0,0,.35),rgba(0,0,0,0) 9%,rgba(0,0,0,0) 91%,rgba(0,0,0,.25));border-radius:3px 6px 6px 3px}
#bookReader .br-cover::before{content:"";position:absolute;inset:16px;border:2px solid rgba(232,196,120,.75);outline:1px solid rgba(232,196,120,.45);outline-offset:5px;border-radius:2px;pointer-events:none}
#bookReader .br-cover h2{margin:0;font:400 clamp(26px,5vh,46px)/1.12 ${TITLE_FONT};color:#f6e3b4;text-shadow:0 2px 0 rgba(0,0,0,.35)}
#bookReader .br-cover .by{font:italic 400 clamp(16px,2.6vh,22px)/1.3 ${BODY_FONT};color:#e9d3a0}
#bookReader .br-cover .br-orn{color:#e8c478}
#bookReader .br-cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:3px 6px 6px 3px}
#bookReader .br-edge{position:absolute;top:0;bottom:0;width:22%;max-width:120px;border:0;padding:0;margin:0;background:transparent;cursor:pointer;color:rgba(90,60,25,.0);font:400 34px/1 ${TITLE_FONT};transition:color .15s,background .15s}
#bookReader .br-edge:hover{color:rgba(90,60,25,.6);background:linear-gradient(90deg,rgba(90,60,25,.08),rgba(0,0,0,0))}
#bookReader .br-edge.next:hover{background:linear-gradient(270deg,rgba(90,60,25,.08),rgba(0,0,0,0))}
#bookReader .br-edge.prev{left:0}#bookReader .br-edge.next{right:0}
#bookReader .br-edge:disabled{display:none}
#bookReader .br-bar{display:flex;align-items:center;gap:10px;flex:0 0 auto;color:#f0e2c2;font:400 15px/1 ${BODY_FONT}}
#bookReader .br-bar button{font:600 14px/1 ${BODY_FONT};padding:8px 14px;border-radius:8px;border:1px solid rgba(232,196,120,.55);background:rgba(60,40,18,.85);color:#f6e3b4;cursor:pointer}
#bookReader .br-bar button:disabled{opacity:.35;cursor:default}
#bookReader .br-bar .br-pos{min-width:9em;text-align:center;font-style:italic}
#bookReader .br-bar .br-close{margin-left:8px}
#bookReader .br-keys{color:rgba(240,226,194,.55);font:italic 400 12px/1.2 ${BODY_FONT};text-align:center}
@media (max-width:600px){#bookReader{padding:8px 8px 10px}#bookReader .br-keys{display:none}#bookReader .br-bar{gap:6px}#bookReader .br-bar .br-pos{min-width:6.5em;font-size:14px}}
#bookReaderMeasure{position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none}`;
    document.head.appendChild(s);
  }

  // ---- the text: the passages, without what one carries over from the last ----
  function paragraphs(b) {
    const out = [];
    let prev = '';
    for (let c of (b.chunks || []).map(x => String(x).trim()).filter(Boolean)) {
      // books.js chunk(): a short last sentence starts the next passage too
      const ss = prev.match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) || [];
      const last = (ss[ss.length - 1] || '').trim();
      if (last && last.length < c.length && c.startsWith(last)) c = c.slice(last.length).trim();
      if (c) out.push(c);
      prev = String(c);
    }
    return out;
  }

  // ---- state ----
  let R = null;   // { book, paras, pages: [{p, w}], done, view, spread, el, ... }
  const isOpen = () => !!R;

  // page geometry: page box and its text box, from the window size
  function geometry() {
    const W = innerWidth, H = innerHeight;
    const barH = W <= 600 ? 52 : 74;
    const availH = Math.max(260, H - barH - 28), availW = W - 24;
    const spread = W >= 860 && W / H > 1.15;
    // a page about 2:3, as tall as fits
    let ph = Math.min(availH, 900), pw = Math.round(ph * .68);
    const maxPw = spread ? Math.floor(availW / 2) : availW;
    if (pw > maxPw) { pw = maxPw; ph = Math.min(availH, Math.round(pw / .62)); }
    const fs = Math.max(15, Math.min(20, Math.round(pw / 26)));
    const padX = Math.round(Math.max(18, pw * .09)), padTop = 40, padBottom = 40;
    return { spread, pw, ph, fs, text: { left: padX, top: padTop, width: pw - 2 * padX, height: ph - padTop - padBottom } };
  }

  // ---- pagination ----
  let measure = null;
  function measurer(g) {
    if (!measure) { measure = document.createElement('div'); measure.id = 'bookReaderMeasure'; measure.innerHTML = '<div class="br-text"></div>'; document.body.appendChild(measure); }
    const t = measure.firstChild;
    Object.assign(t.style, { left: 0, top: 0, width: g.text.width + 'px', height: g.text.height + 'px' });
    t.style.setProperty('--br-fs', g.fs + 'px');
    return t;
  }
  // the HTML of a page from (p, w) up to (p2, w2), not including the end
  function pageHtml(paras, a, b) {
    let h = '';
    for (let p = a.p; p < paras.length && (p < b.p || (p === b.p && b.w > 0)); p++) {
      const words = paras[p].split(/\s+/);
      const from = p === a.p ? a.w : 0, to = p === b.p ? b.w : words.length;
      if (to <= from) continue;
      const cls = p === 0 && from === 0 ? 'first' : (p === a.p && from > 0) ? 'cont' : '';
      h += `<p${cls ? ` class="${cls}"` : ''}>${esc(words.slice(from, to).join(' '))}</p>`;
    }
    return h;
  }
  // from start {p, w}: where the next page starts
  function nextBreak(t, paras, start) {
    const fits = end => { t.innerHTML = pageHtml(paras, start, end); return t.scrollHeight <= t.clientHeight + 1; };
    let p = start.p;
    // whole passages while they fit
    let end = { p: p + 1, w: 0 };
    if (!fits(end)) {
      // part of this one: bisect on its words
      const n = paras[p].split(/\s+/).length;
      let lo = start.w + 1, hi = n - 1, best = start.w + 1;   // at least one word a page
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (fits({ p, w: mid })) { best = mid; lo = mid + 1; } else hi = mid - 1; }
      return { p, w: best };
    }
    while (end.p < paras.length) {
      const more = { p: end.p + 1, w: 0 };
      if (fits(more)) { end = more; continue; }
      // the next passage in part: bisect on its words (a page ending mid-passage)
      const n = paras[end.p].split(/\s+/).length;
      let lo = 1, hi = n - 1, best = 0;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (fits({ p: end.p, w: mid })) { best = mid; lo = mid + 1; } else hi = mid - 1; }
      return best > 0 ? { p: end.p, w: best } : end;
    }
    return end;
  }
  const atEnd = (r, s) => s.p >= r.paras.length;
  // text pages are r.starts[i] .. r.starts[i+1]; work out up to page i (or all, with a time budget)
  function paginate(r, upTo = Infinity, budgetMs = Infinity) {
    if (r.done) return;
    const t = measurer(r.g), t0 = performance.now();
    while (!r.done && r.starts.length - 1 <= upTo) {
      const s = r.starts[r.starts.length - 1];
      const e = nextBreak(t, r.paras, s);
      if (atEnd(r, e) || (e.p === s.p && e.w <= s.w)) { r.done = true; r.ends = e; break; }
      r.starts.push(e);
      if (performance.now() - t0 > budgetMs) break;
    }
    if (!r.done && r.starts.length > 3) {
      // an estimate of the rest: words so far per page
      const wordsTo = s => { let n = 0; for (let p = 0; p < s.p; p++) n += r.wc[p]; return n + s.w; };
      const done = wordsTo(r.starts[r.starts.length - 1]), per = done / (r.starts.length - 1);
      r.estimate = Math.max(r.starts.length, Math.round(r.totalWords / Math.max(1, per)));
    }
  }
  function idle(r) {
    if (r !== R || r.done) return;
    const go = () => { if (r !== R) return; paginate(r, Infinity, 8); renderPos(); if (!r.done) idle(r); };
    (window.requestIdleCallback || (f => setTimeout(f, 30)))(go, { timeout: 300 });
  }
  // number of text pages (known or estimated)
  const textPages = r => r.done ? r.starts.length : (r.estimate || r.starts.length + 1);
  // all pages: 0 cover, 1 title page, 2.. text
  const FRONT = 2;

  // ---- views: one page, or two facing pages (cover alone) ----
  function viewPages(r, v) {
    if (!r.g.spread) return [v];
    if (v === 0) return [0];
    return [2 * v - 1, 2 * v];   // (1,2), (3,4), ...
  }
  function viewOf(r, page) { return !r.g.spread ? page : page === 0 ? 0 : Math.ceil(page / 2); }
  const lastPage = r => FRONT + textPages(r) - 1;
  const lastView = r => viewOf(r, lastPage(r));

  function pageEl(r, i, side) {
    const b = r.book, el = document.createElement('div');
    el.className = 'br-page' + (side ? ' ' + side : '');
    el.style.width = r.g.pw + 'px'; el.style.height = r.g.ph + 'px';
    if (i === 0) {
      el.innerHTML = b.cover ? `<div class="br-cover"><img alt="${esc(b.title)}" src="${esc(b.cover)}"></div>`
        : `<div class="br-cover"><div class="br-orn">❦</div><h2>${esc(b.title)}</h2>${b.author ? `<div class="by">${esc(b.author)}</div>` : ''}<div class="br-orn">✦</div></div>`;
      el.firstChild.style.setProperty('--br-color', b.color || '#6b2d2d');
      return el;
    }
    if (i === 1) {
      el.innerHTML = `<div class="br-titlepage"><div class="br-orn">❧</div><h2>${esc(b.title)}</h2>${b.author ? `<div class="by">by ${esc(b.author)}</div>` : ''}${b.about ? `<div class="about">${esc(b.about)}</div>` : ''}<div class="br-orn">⁂</div></div>`;
      return el;
    }
    const k = i - FRONT;
    paginate(r, k + 1);
    if (k >= r.starts.length) { el.classList.add('blank'); return el; }
    const a = r.starts[k], e = r.starts[k + 1] || r.ends || { p: r.paras.length, w: 0 };
    el.innerHTML = `<div class="br-head">${esc(k % 2 ? (b.author || b.title) : b.title)}</div><div class="br-text"></div><div class="br-num">${k + 1}</div>`;
    const t = el.querySelector('.br-text');
    Object.assign(t.style, { left: r.g.text.left + 'px', top: r.g.text.top + 'px', width: r.g.text.width + 'px', height: r.g.text.height + 'px' });
    t.style.setProperty('--br-fs', r.g.fs + 'px');
    t.innerHTML = pageHtml(r.paras, a, e);
    return el;
  }

  function render() {
    const r = R; if (!r) return;
    const book = r.el.querySelector('.br-book');
    const pages = viewPages(r, r.view);
    book.classList.toggle('spread', r.g.spread && pages.length === 2);
    book.querySelectorAll('.br-page').forEach(p => p.remove());
    const edges = book.querySelectorAll('.br-edge');
    pages.forEach((i, j) => book.insertBefore(pageEl(r, i, pages.length === 2 ? (j ? 'right' : 'left') : ''), edges[0]));
    renderPos();
  }
  function renderPos() {
    const r = R; if (!r) return;
    const pages = viewPages(r, r.view), tp = textPages(r), of = r.done ? tp : '~' + tp;
    const nums = pages.filter(i => i >= FRONT && i - FRONT < r.starts.length).map(i => i - FRONT + 1);
    r.el.querySelector('.br-pos').textContent = r.view === 0 ? 'Cover' : nums.length ? `page ${nums.join('–')} of ${of}` : 'Title page';
    const atLast = r.done && r.view >= lastView(r);
    r.el.querySelectorAll('[data-go="-1"]').forEach(b => { b.disabled = r.view <= 0; });
    r.el.querySelectorAll('[data-go="1"]').forEach(b => { b.disabled = atLast; });
  }
  function go(d) {
    const r = R; if (!r) return;
    let v = d === 'first' ? 0 : d === 'last' ? (paginate(r), lastView(r)) : r.view + d;
    if (v < 0) v = 0;
    // forward: only when there is text there
    if (v > r.view) { const first = viewPages(r, v)[0]; paginate(r, first - FRONT + 1); if (r.done && first > lastPage(r)) v = r.view; }
    if (v === r.view) return;
    r.view = v; render();
  }

  // a resize or new fonts: lay out again, staying at the passage on screen
  function relayout() {
    const r = R; if (!r) return;
    const page = viewPages(r, r.view)[0], k = page - FRONT, anchor = k >= 0 && r.starts[k] ? r.starts[k] : null;
    r.g = geometry(); r.starts = [{ p: 0, w: 0 }]; r.done = false; r.estimate = 0; r.ends = null;
    let v = viewOf(r, page);
    if (anchor) {
      // the page that holds the anchor now
      let i = 0;
      for (;;) { paginate(r, i + 1); const n = r.starts[i + 1]; if (!n || n.p > anchor.p || (n.p === anchor.p && n.w > anchor.w)) break; i++; if (r.done && i >= r.starts.length - 1) break; }
      v = viewOf(r, i + FRONT);
    }
    r.view = v; render(); idle(r);
  }

  // ---- open / close ----
  function onKey(e) {
    if (!R) return;
    const k = e.key;
    // (a text box inside the reader would be the place for typing: there is none, so every key is the reader's)
    if (k === 'Escape') close();
    else if (k === 'ArrowRight' || k === 'PageDown' || k === ' ' || k === 'd' || k === 'D' || k === 'Enter') go(1);
    else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'Backspace' || k === 'a' || k === 'A') go(-1);
    else if (k === 'Home') go('first');
    else if (k === 'End') go('last');
    if (k !== 'Tab' && !e.ctrlKey && !e.metaKey) e.preventDefault();
    e.stopImmediatePropagation();
  }
  const swallow = e => { if (R) e.stopImmediatePropagation(); };
  let resizeT = 0;
  const onResize = () => { clearTimeout(resizeT); resizeT = setTimeout(relayout, 120); };

  function find(b) {
    const B = window.tablefolkBooks; if (!b) return null;
    if (typeof b === 'object' && Array.isArray(b.chunks)) return b;
    return B?.books?.[b] || B?.byName?.(b) || null;
  }
  function open(which) {
    const b = find(which); if (!b) return false;
    close();
    css(); loadFonts();
    const el = document.createElement('div');
    el.id = 'bookReader'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', b.title); el.tabIndex = -1;
    el.innerHTML = `<div class="br-book"><button type="button" class="br-edge prev" data-go="-1" aria-label="previous page">‹</button><button type="button" class="br-edge next" data-go="1" aria-label="next page">›</button></div>
      <div class="br-bar"><button type="button" data-go="-1" aria-label="previous page">‹ back</button><span class="br-pos" aria-live="polite"></span><button type="button" data-go="1" aria-label="next page">next ›</button><button type="button" class="br-close" aria-label="close the book">✕ close</button></div>
      <div class="br-keys">← → turn the pages · Esc closes</div>`;
    const paras = paragraphs(b), wc = paras.map(p => p.split(/\s+/).length);
    R = { book: b, paras, wc, totalWords: wc.reduce((a, n) => a + n, 0), starts: [{ p: 0, w: 0 }], done: !paras.length, estimate: 0, ends: null, view: 0, g: geometry(), el, prevFocus: document.activeElement };
    if (!paras.length) R.starts = [];
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      const g = e.target.closest('[data-go]'); if (g) { go(+g.dataset.go); return; }
      if (e.target.closest('.br-close') || e.target === el) close();
    });
    // a swipe turns the page
    let sx = null, sy = 0;
    el.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; });
    el.addEventListener('pointerup', e => { if (sx == null) return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null; if (e.pointerType !== 'mouse' && Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) go(dx < 0 ? 1 : -1); });
    el.addEventListener('wheel', e => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
    addEventListener('keydown', onKey, true); addEventListener('keyup', swallowUp, true); addEventListener('keypress', swallow, true);
    addEventListener('resize', onResize);
    try { document.activeElement?.blur?.(); el.focus({ preventScroll: true }); } catch {}
    try { window.tablefolkModes?.holdFor?.('reading a book', true); } catch {}
    render(); idle(R);
    // the fonts change the layout: once they are in, again from the page on screen
    try { const r = R; Promise.race([Promise.all([document.fonts.load(`18px "EB Garamond"`), document.fonts.load(`18px "IM Fell English"`)]), new Promise(res => setTimeout(res, 4000))]).then(() => { if (R === r) relayout(); }); } catch {}
    return true;
  }
  // (a key held when the book opened is let go as usual: only the reader's own keys' releases stop here)
  const READER_KEYS = /^(Escape|Arrow(Left|Right)|Page(Up|Down)| |[aAdD]|Enter|Backspace|Home|End)$/;
  function swallowUp(e) { if (R && READER_KEYS.test(e.key)) e.stopImmediatePropagation(); }
  function close() {
    const r = R; if (!r) return;
    R = null;
    r.el.remove();
    removeEventListener('keydown', onKey, true); removeEventListener('keyup', swallowUp, true); removeEventListener('keypress', swallow, true);
    removeEventListener('resize', onResize);
    try { window.tablefolkModes?.holdFor?.('reading a book', false); } catch {}
    try { r.prevFocus?.focus?.({ preventScroll: true }); } catch {}
  }

  window.tablefolkBookReader = { open, close, get isOpen() { return isOpen(); }, paragraphs };
})();
