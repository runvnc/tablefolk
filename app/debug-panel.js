/* debug-panel.js -- the player's view with a look under the hood: Ctrl+Shift+D
 * (or ?debug=1) opens a floating panel in any mode, without switching to dev
 * mode. Tabs:
 *   Prompt  the selected character's last prompt and reply (world-integration.js
 *           keeps window.tablefolkTurns[id] = { prompt, reply, ms, at })
 *   Books   book look-ups (books.js event 'tablefolk-book-lookup')
 *   Log     the game log's last lines (app.js log(): window.tablefolkLogTail)
 *   Device  "This device" notes (diagnostics.js: what loaded, from where, how fast)
 * Esc or Ctrl+Shift+D closes it.
 */
(function () {
  let box = null, tab = 'prompt', timer = 0;
  const lookups = [];
  addEventListener('tablefolk-book-lookup', e => { lookups.push({ at: new Date().toTimeString().slice(0, 8), ...(e.detail || {}) }); if (lookups.length > 60) lookups.shift(); if (box && tab === 'books') render(); });
  addEventListener('tablefolk-turn', () => { if (box && tab === 'prompt') render(); });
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
    if (tab === 'books') {
      if (!lookups.length) return `<p>No book look-ups yet. ${Object.keys(window.tablefolkBooks?.books || {}).length ? 'A character looks things up when it has "reads its books" on, carries the book, and is spoken to.' : 'This world has no books.'}</p><p class="dbg-muted">Memory model: ${esc(window.tablefolkEmbed?.state || 'none')}</p>`;
      return `<p class="dbg-muted">Memory model: ${esc(window.tablefolkEmbed?.state || 'none')}</p>` + lookups.slice().reverse().map(l => `<pre>${esc(l.at)} ${esc(l.text || '')}\nasked: "${esc(l.query || '')}"${l.ms ? ' · ' + l.ms + ' ms' : ''}${(l.found || []).map(h => `\n\n#${h.passage} (${esc(h.book)}): ${esc(h.text || '')}`).join('')}</pre>`).join('');
    }
    if (tab === 'log') return `<pre>${esc((window.tablefolkLogTail || []).slice(-150).reverse().join('\n'))}</pre>`;
    const notes = window.tablefolkDiag?.notes?.() || [];
    return notes.length ? `<pre>${esc(notes.slice(-80).reverse().map(n => typeof n === 'string' ? n : [n.time || n.at || '', n.area || '', n.text || JSON.stringify(n)].filter(Boolean).join(' ')).join('\n'))}</pre>` : '<p>No notes yet.</p>';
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
    </style><div class="dbg-head"><div class="dbg-tabs">${[['prompt', 'Prompt'], ['books', 'Books'], ['log', 'Log'], ['device', 'Device']].map(([t, n]) => `<button type="button" data-t="${t}">${n}</button>`).join('')}</div><button type="button" data-copy title="copy this tab's text">copy</button><button type="button" data-x title="close (Ctrl+Shift+D)">✕</button></div><div class="dbg-body"></div>`;
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.t) { tab = b.dataset.t; render(); box.querySelector('.dbg-body').scrollTop = 0; }
      else if (b.hasAttribute('data-x')) close();
      else if (b.hasAttribute('data-copy')) navigator.clipboard?.writeText(box.querySelector('.dbg-body').innerText).then(() => window.tablefolkToast?.('copied'), () => {});
    });
    box.addEventListener('keydown', e => e.stopPropagation());
    document.body.appendChild(box); render();
    timer = setInterval(() => { if (tab === 'log' || tab === 'device') render(); }, 1500);
  }
  function close() { clearInterval(timer); box?.remove(); box = null; }
  addEventListener('keydown', e => {
    if (e.ctrlKey && e.shiftKey && (e.key === 'D' || e.key === 'd')) { e.preventDefault(); box ? close() : open(); }
    else if (e.key === 'Escape' && box) close();
  }, true);
  if (new URLSearchParams(location.search).get('debug') === '1') addEventListener('load', () => setTimeout(open, 500));
  window.tablefolkDebugPanel = { open, close };
})();
