// keeper-talk.js: the talk in the chat box: what the player said, what was answered, and the questions with buttons
// ("a treasury by the cavern, 18 gold: shall I?" Yes / No; "Take it back" under an order). It stands above the
// input until the player scrolls away from it; the last 40 lines are kept.
// (A first player could not find the answers again: the bubble goes after some seconds, and so did the line in the
// chat box; QA 2026-12-19.)
//
//   createTalk() -> { add({ who, text, me, id, buttons: [{ label, run }] }) -> entry, close(entry), clear(), dispose(), lines() }
export function createTalk({ name = id => id } = {}) {
  let box = null; const lines = [];
  function mount() {
    if (box?.isConnected) return box;
    const dock = document.getElementById('chatDock'), row = document.getElementById('chatInput')?.closest('.chat-send-row'); if (!dock || !row) return null;
    box = document.createElement('div'); box.id = 'kTalk'; box.setAttribute('role', 'log'); box.setAttribute('aria-live', 'polite'); dock.insertBefore(box, row);
    if (!document.getElementById('kTalkCss')) {
      const css = document.createElement('style'); css.id = 'kTalkCss';
      css.textContent = `#kTalk{max-height:78px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;font:13px/1.4 system-ui,sans-serif;color:#f1e6cf;padding:2px 4px 2px 2px;overscroll-behavior:contain}
#kTalk.fresh,#chatDock:hover #kTalk,#chatDock:focus-within #kTalk{max-height:min(150px,24vh)}#kTalk:empty{display:none}#kTalk .ln{padding:4px 8px;border-radius:9px;background:rgba(255,233,180,.1);overflow-wrap:anywhere}#kTalk .ln b{color:#ffcf6a}
#kTalk .ln.me{background:rgba(120,170,255,.14);margin-left:22px}#kTalk .ln.me b{color:#a9c8ff}#kTalk .bt{display:flex;gap:6px;margin-top:5px}
#kTalk button{width:auto;flex:0 0 auto;padding:4px 12px;border-radius:7px;border:1px solid #9a7a44;background:#3a2818;color:#f3dca8;font:600 12.5px system-ui;cursor:pointer}#kTalk button.yes{background:#5a3c14;color:#ffe2a0}`;
      document.head.appendChild(css);
    }
    // (small until it is looked at or something new is said: it grew over the very prisoner being lifted, 2026-12-20)
    for (const ev of ['mouseleave', 'focusout']) dock.addEventListener(ev, () => setTimeout(() => { if (box && !dock.matches(':hover') && !dock.contains(document.activeElement)) box.scrollTop = box.scrollHeight; }, 30));
    for (const l of lines) draw(l);
    return box;
  }
  function draw(l) {
    if (!box) return;
    const el = l.el = document.createElement('div'); el.className = 'ln' + (l.me ? ' me' : '');
    const who = document.createElement('b'); who.textContent = l.who + ': '; el.append(who, l.text);
    if (l.buttons?.length) { const bt = document.createElement('div'); bt.className = 'bt'; for (const [i, b] of l.buttons.entries()) { const x = document.createElement('button'); x.type = 'button'; x.textContent = b.label; if (!i && l.buttons.length > 1) x.className = 'yes'; x.onclick = () => { close(l); b.run(); }; bt.append(x); } el.append(bt); }
    // (kept where the player has scrolled to: only at the end does it follow)
    const end = box.scrollHeight - box.scrollTop - box.clientHeight < 40 || l.me;
    box.classList.add('fresh'); clearTimeout(box._t); box._t = setTimeout(() => { box?.classList.remove('fresh'); if (box) box.scrollTop = box.scrollHeight; }, 12000);
    box.append(el); if (end) box.scrollTop = box.scrollHeight;
  }
  function add({ who = '', text = '', me = false, buttons = null }) {
    mount(); const l = { who: me ? `You to ${name(who)}` : name(who), text: String(text), me, buttons, at: Date.now() };
    lines.push(l); while (lines.length > 40) lines.shift().el?.remove(); draw(l); return l;
  }
  function close(l) { if (!l) return; l.buttons = null; l.el?.querySelector('.bt')?.remove(); }
  return { add, close, mount, lines: () => lines.map(({ who, text, me, at }) => ({ who, text, me, at })), clear() { lines.length = 0; box?.replaceChildren(); }, dispose() { box?.remove(); box = null; lines.length = 0; } };
}
