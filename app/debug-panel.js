/* debug-panel.js -- the player's view with a look under the hood: ` (backquote;
 * also Ctrl+Shift+D, or ?debug=1) opens a floating panel in any mode, without switching to dev
 * mode. Tabs:
 *   Prompt  the selected character's last prompt and reply (world-integration.js
 *           keeps window.tablefolkTurns[id] = { prompt, reply, ms, at })
 *   Calls   the last model calls, newest first (modes-core.js createModelCalls, window.tablefolkModelCalls):
 *           who, what for, priority, when queued, the wait, the first words, how long, how it ended, what was
 *           ahead of it when queued and what the engine was still on when it started (a stall reads off it)
 *   Books   book look-ups (books.js event 'tablefolk-book-lookup')
 *   Log     the game log's last lines (app.js log(): window.tablefolkLogTail)
 *   Device  the memory budget and the "This device" notes (diagnostics.js: what loaded, from where, how fast)
 * Esc, ` or Ctrl+Shift+D closes it.
 */
(function () {
  let box = null, tab = 'prompt', timer = 0;
  const lookups = [];
  addEventListener('tablefolk-book-lookup', e => { lookups.push({ at: new Date().toTimeString().slice(0, 8), ...(e.detail || {}) }); if (lookups.length > 60) lookups.shift(); if (box && tab === 'books') render(); });
  addEventListener('tablefolk-turn', () => { if (box && tab === 'prompt') render(); });
  let callsQueued = 0;
  addEventListener('tablefolk-model-calls', () => { if (box && tab === 'calls' && !callsQueued) callsQueued = setTimeout(() => { callsQueued = 0; render(); }, 250); });
  const clock = ms => new Date(ms).toTimeString().slice(0, 8);
  const sec = ms => ms == null ? '–' : (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + ' s';
  function callsBody() {
    const MC = window.tablefolkModelCalls;
    if (!MC) return '<p>No model queue (no brain yet, or ?llmqueue=0).</p>';
    const list = MC.calls().reverse(), now = Date.now(), open = MC.open;
    const head = `<p class="dbg-muted">${list.length} recent call${list.length === 1 ? '' : 's'} · queued now: ${MC.queue.waiting} · ${open.length ? 'open: ' + esc(open.join('; ')) : 'the engine is free'}</p>`;
    if (!list.length) return head + '<p>No model calls yet.</p>';
    return head + list.map(c => {
      const wait = (c.startedAt ?? now) - c.queuedAt, run = c.startedAt == null ? null : (c.endedAt ?? now) - c.startedAt;
      const first = c.firstTokenAt != null ? sec(c.firstTokenAt - c.startedAt) : '–';
      const bad = /gave up|error/.test(c.outcome);
      return `<pre${bad ? ' style="border-left:3px solid #c55"' : ''}>#${c.n} <b>${esc(c.agentId)}</b> ${esc(c.kind)}${c.prio ? ' · priority ' + c.prio : ''} · ${esc(c.outcome)}${c.error ? ': ' + esc(c.error) : ''}
`
        + `queued ${clock(c.queuedAt)} · waited ${sec(wait)} · first words ${first} · ${c.endedAt != null ? 'took' : 'running'} ${sec(run)}`
        + (c.engineDoneAt != null && c.endedAt != null && c.engineDoneAt - c.endedAt > 500 ? ` · the engine let go ${sec(c.engineDoneAt - c.endedAt)} after` : '')
        + (c.ahead.length ? `
ahead when queued: ${esc(c.ahead.join('; '))}` : '')
        + (c.busyAtStart.length ? `
the engine still on when it started: ${esc(c.busyAtStart.join('; '))}` : '') + '</pre>';
    }).join('');
  }
  const esc = t => String(t ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  function body() {
    const w = window.tablefolk;
    if (tab === 'prompt') {
      const turns = window.tablefolkTurns || {}, sel = w?.getSelectedAgent?.()?.id;
      const ids = Object.keys(turns).sort((a, b) => (b === sel) - (a === sel) || turns[b].at - turns[a].at);
      if (!ids.length) return '<p>No character has taken a turn with a model yet.</p>';
      const id = ids[0], t = turns[id];
      return `<p><b>${esc(id)}</b>${id === sel ? ' (selected)' : ' (no turn yet for the selected character; the latest one)'} · ${new Date(t.at).toTimeString().slice(0, 8)}${t.ms ? ' · ' + (t.ms / 1000).toFixed(1) + ' s' : ''}</p>`
        + `<h4>Reply</h4><pre>${t.reply == null ? '(waiting for the model…)' : esc(t.reply)}</pre><h4>Prompt</h4><pre>${esc(t.prompt)}</pre>`
        + (ids.length > 1 ? `<p class="dbg-muted">Others with turns: ${ids.slice(1).map(esc).join(', ')} (select one to see it)</p>` : '');
    }
    // what the game knows about books: each one (passages, index), what your pack holds (which item is
    // which book, and why not), and who carries one (and whether it reads)
    const booksStatus = () => {
      const B = window.tablefolkBooks; if (!B) return '<p class="dbg-muted">books.js is not loaded</p>';
      const all = Object.values(B.books || {}), lines = [];
      lines.push(`Books in this world: ${all.length}`);
      // where each one is: on the floor (and where), in someone's pack, in a chest, or nowhere
      const propsOf = () => (state?.props || []).filter(m => { try { return !m.isDisposed?.(); } catch { return true; } });
      const whereIs = b => {
        const at = [], same = n => B.byName(typeof n === 'string' ? n : n?.name) === b;
        for (const m of propsOf()) { const mm = meta(m), p = m.position || m.getAbsolutePosition?.(); if (mm?.type === 'book' && mm.opts?.book === b.id) at.push(`on the floor at ${Math.round(p?.x)}, ${Math.round(p?.z)}`); const c = mm?.opts; if (c && Array.isArray(c.items) && c.items.some(same) && mm.type !== 'book') at.push(`in the ${mm.type.replace(/_/g, ' ')} at ${Math.round(p?.x)}, ${Math.round(p?.z)}`); }
        if ((state?.player?.items || []).some(same)) at.push('in your pack');
        for (const g of state?.characters || []) if ((B.heldBy?.(g) || []).includes(b)) at.push(`carried by ${g.id}`);
        return at.length ? at.join('; ') : 'NOWHERE in the world (the builder\'s "where" was left empty?)';
      };
      for (const b of all) lines.push(`  "${b.title}" (id ${b.id}): ${b.chunks?.length || 0} passages, ${b.vec ? 'index by meaning OK' : b.vectors ? 'index present but not usable (other model, size, or damaged): keywords only' : 'no index: keywords only'}; where: ${whereIs(b)}`);
      const plain = propsOf().filter(m => meta(m)?.type === 'book' && !(meta(m).opts?.book && B.books?.[meta(m).opts.book])).length;
      if (plain) lines.push(`  plus ${plain} plain book${plain > 1 ? 's' : ''} on the floor (props, nothing inside)`);
      const items = (state?.player?.items || []).filter(i => (i.qty ?? 1) > 0);
      lines.push('', `Your pack (${items.length}):`);
      for (const it of items) { const bk = B.byName(it.name); lines.push(`  "${it.name}"${it.text != null ? ': a note (read shows its text)' : bk ? `: book "${bk.title}" → read button` : /book|tome|journal|diary|ledger|herbal/i.test(it.name) ? `: NOT one of this world's books (no read button)${all.length ? '; titles here: ' + all.map(b => '"' + b.title + '"').join(', ') : ''}` : ''}`); }
      const readers = (state?.characters || []).map(g => { const held = B.heldBy?.(g) || []; return held.length ? `  ${g.id}: carries ${held.map(b => '"' + b.title + '"').join(', ')}; ${B.reads?.(typeof getBrainConfig === 'function' ? getBrainConfig(g.id) : null) ? 'reads them' : 'does NOT read (readsBooks false)'}` : null; }).filter(Boolean);
      lines.push('', `Characters carrying a book: ${readers.length || 'none'}`, ...readers);
      return `<pre>${esc(lines.join('\n'))}</pre>`;
    };
    if (tab === 'books') {
      const st = booksStatus();
      if (!lookups.length) return st + `<p>No book look-ups yet. ${Object.keys(window.tablefolkBooks?.books || {}).length ? 'A character looks things up when it has "reads its books" on, carries the book, and is spoken to.' : 'This world has no books.'}</p><p class="dbg-muted">Memory model: ${esc(window.tablefolkEmbed?.state || 'none')}</p>`;
      return st + `<p class="dbg-muted">Memory model: ${esc(window.tablefolkEmbed?.state || 'none')}</p>` + lookups.slice().reverse().map(l => `<pre>${esc(l.at)} ${esc(l.text || '')}\nasked: "${esc(l.query || '')}"${l.ms ? ' · ' + l.ms + ' ms' : ''}${l.k ? ` · up to ${l.k} passages (${esc(l.kWhy || '')})` : ''}${(l.found || []).map(h => `\n\n#${h.passage} (${esc(h.book)}${h.score != null ? ', score ' + h.score : ''}${h.ce != null ? ', re-ranker ' + h.ce : ''}): ${esc(h.text || '')}`).join('')}</pre>`).join('');
    }
    if (tab === 'calls') return callsBody();
    if (tab === 'log') return `<pre>${esc((window.tablefolkLogTail || []).slice(-150).reverse().join('\n'))}</pre>`;
    const notes = window.tablefolkDiag?.notes?.() || [];
    // the memory budget (diagnostics.js), and the This device tab where it is in full
    const budget = `<h4>Memory budget</h4>${window.tablefolkDiag?.budgetHtml?.() || ''}<p><button type="button" data-open-device>open This device</button></p><h4>Notes</h4>`;
    return budget + (notes.length ? `<pre>${esc(notes.slice(-80).reverse().map(n => typeof n === 'string' ? n : [n.time || n.at || '', n.area || '', n.text || JSON.stringify(n)].filter(Boolean).join(' ')).join('\n'))}</pre>` : '<p>No notes yet.</p>');
  }
  function render() {
    if (!box) return;
    const keep = box.querySelector('.dbg-body')?.scrollTop || 0;
    box.querySelector('.dbg-tabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
    const el = box.querySelector('.dbg-body'); el.innerHTML = body(); el.scrollTop = keep;
  }
  function open() {
    if (box) return;
    box = document.createElement('div'); box.id = 'debugPanel';
    box.innerHTML = `<style>
      #debugPanel{position:fixed;right:12px;bottom:12px;width:min(560px,calc(100vw - 32px));height:min(60vh,560px);z-index:9999;display:flex;flex-direction:column;background:rgba(18,16,14,.94);color:#e8e2d6;border:1px solid #5a5040;border-radius:8px;font:12px/1.4 system-ui,sans-serif;resize:both;overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.5)}
      #debugPanel .dbg-head{display:flex;gap:6px;align-items:center;padding:6px 8px;border-bottom:1px solid #5a5040}
      #debugPanel .dbg-tabs{display:flex;gap:4px;flex:1 1 auto;flex-wrap:wrap}
      #debugPanel button{width:auto!important;min-width:0!important;flex:0 0 auto!important;margin:0!important;height:auto!important;line-height:1.4!important;background:#2c2722;color:inherit;border:1px solid #5a5040;border-radius:4px;padding:2px 8px;cursor:pointer;font:inherit}
      #debugPanel button.on{background:#6b5a3a}
      #debugPanel .dbg-body{flex:1;overflow:auto;padding:8px}
      #debugPanel pre{white-space:pre-wrap;word-break:break-word;margin:0 0 8px;font:11px/1.35 ui-monospace,monospace;background:rgba(255,255,255,.04);padding:6px;border-radius:4px}
      #debugPanel h4{margin:8px 0 4px;font-size:12px}#debugPanel p{margin:0 0 6px}.dbg-muted{opacity:.7}
    </style><div class="dbg-head"><div class="dbg-tabs">${[['prompt', 'Prompt'], ['calls', 'Calls'], ['books', 'Books'], ['log', 'Log'], ['device', 'Device']].map(([t, n]) => `<button type="button" data-t="${t}">${n}</button>`).join('')}</div><button type="button" data-copy title="copy this tab's text">copy</button><button type="button" data-x title="close (&#96; or Esc)">✕</button></div><div class="dbg-body"></div>`;
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.t) { tab = b.dataset.t; render(); box.querySelector('.dbg-body').scrollTop = 0; }
      else if (b.hasAttribute('data-x')) close();
      else if (b.hasAttribute('data-open-device')) window.tablefolkTabs?.show('device');
      else if (b.hasAttribute('data-copy')) navigator.clipboard?.writeText(box.querySelector('.dbg-body').innerText).then(() => window.tablefolkToast?.('copied'), () => {});
    });
    box.addEventListener('keydown', e => e.stopPropagation());
    document.body.appendChild(box); render();
    timer = setInterval(() => { if (tab === 'log' || tab === 'device' || tab === 'calls') render(); }, 1500);
  }
  function close() { clearInterval(timer); box?.remove(); box = null; }
  addEventListener('keydown', e => {
    // ` (the key left of 1, any layout: e.code), not while typing; Ctrl+Shift+D too
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
    const tick = (e.code === 'Backquote' || e.key === '`') && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    if (tick || (e.ctrlKey && e.shiftKey && (e.key === 'D' || e.key === 'd'))) { e.preventDefault(); box ? close() : open(); }
    else if (e.key === 'Escape' && box) close();
  }, true);
  // (preflight.js loads this after the page's load event: then at once)
  if (new URLSearchParams(location.search).get('debug') === '1') { if (document.readyState === 'complete') setTimeout(open, 500); else addEventListener('load', () => setTimeout(open, 500)); }
  window.tablefolkDebugPanel = { open, close };
})();
