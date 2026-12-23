// keeper-mentor.js: the Headmaster, who teaches the keeper (the first levels are the tutorial:
// one lesson at a time, set off by what the player has done, never stopping the game). The lessons are the
// scenario's ("keeper": { "lessons": [...] }) and run by code, so they work with no model at all; with a model
// the Headmaster also answers questions, remarks on what happens, and writes the report card.
//
//   createMentor(ctx) -> { start(scn), tick(), event(e), ask(q), unlocked(id), stats(), state() , dispose() }
// What he says by himself is written, here and in the scenario (a small model's lines were the flat ones, 2026-12-19); a
// model words only his answers to questions. The report card is made of what happened in this game: ctx.diary().
//   ctx: { api, stats() -> {...}, brainUsable(), unlock(ids), look(x, z), place(id) -> {x, z} | null, raid(spec), win(), lose() }
//
// A lesson: { id, say, goal, done, unlock: [kinds and powers], show: "<place id>" | "vein" | [x, z], praise,
//   start: { raid: { count, who, name, hp, announce } }, hint, after: seconds to wait first, gift: { gold, say } }
// After the last lesson comes the term ("keeper": { "term": { say, first, every, warn, empty, visits: [raid specs, one after
// the other, each a little stronger: "grow"], aims: [lessons], end: { title, say }, free } }): aims one at a time, visits by
// the clock, an end; then the dungeon is the player's, and the visits go on.
// "done" and goal's {braces}: a stat name, a dotted one (rooms.treasury) and a comparison, joined by && or ||:
//   "veinsDug >= 2", "rooms.lair >= 9 && creatures >= 1", "lordDown". No code from the scenario is run.
import { ROOM_LABEL, unstage } from './keeper-words.js';
export const PERSONA = 'You are the Headmaster of the Academy of Malice: an ancient, dry, sardonic schoolmaster of evil who trains apprentice villains. You grade, scold, and now and then grudgingly praise. Dark humour, never cruel to the player, never more than PG-13. You call the player "apprentice". Never break character, never mention being an AI, never use lists or stage directions.';

// ---- the tiny condition language (no eval)
function val(stats, path) { return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), stats); }
export function test(expr, stats) {
  if (!expr) return false;
  return String(expr).split('||').some(any => any.split('&&').every(part => {
    const m = part.trim().match(/^([\w.]+)\s*(>=|<=|==|!=|>|<)?\s*(-?[\d.]+|true|false)?$/); if (!m) return false;
    const v = val(stats, m[1]); if (!m[2]) return !!v;
    const r = m[3] === 'true' ? true : m[3] === 'false' ? false : +m[3], n = typeof v === 'boolean' ? v : +(v || 0);
    return { '>=': n >= r, '<=': n <= r, '==': n == r, '!=': n != r, '>': n > r, '<': n < r }[m[2]];
  }));
}
export const fillStats = (t, stats) => String(t || '').replace(/\{([\w.]+)\}/g, (_, k) => { const v = val(stats, k); return v == null ? '0' : String(typeof v === 'number' ? Math.floor(v) : v); });

export function createMentor(ctx) {
  const W = window, api = ctx.api;
  let lessons = [], at = -1, startedAt = 0, waitUntil = 0, open = null, unlocked = new Set(), all = true, done = false, lastRemark = 0, history = [], realm = '';
  let term = null, exam = [], phase = 'exam', visit = 0, visitIn = 0, clockAt = 0, heldBack = false;   // after the examination
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cur = () => lessons[at] || null;
  // ---- the panel: the objective line (always) and the Headmaster's message (until closed or 40 s)
  let root = null, hideTimer = null, dodgeTimer = null;
  // the message never covers the game's bottom bars (the Mark bar and the powers): it rises above any it would overlap
  // (it sat on the Mark bar's "Mark it", 2026-12-14)
  // nothing moves under the hand: while the mouse is on the box, or the player writes in it, it stays where it is and
  // open ("Show me" slid away from the click, 2026-12-19)
  const inUse = () => { const m = root?.querySelector('.kMsg'), i = root?.querySelector('input'); return !!m && !m.hidden && (m.matches(':hover') || m.contains(document.activeElement) || !!i?.value.trim()); };
  let placed = '';
  // a box that went by itself while the player was on the way to it: a click on where its line for writing was opens it again, and what
  // they type next is for him. Only a click that was already on its way: what is typed elsewhere stays where it was typed
  let line = null, left = null, byHand = false;
  function watch() {
    const i = root?.querySelector('input'), r = i?.getBoundingClientRect(); if (r?.width && r.height) { line = { r, text: root.querySelector('.kText').textContent, open }; left = null; byHand = false; return; }
    if (line && !byHand) left = { ...line, at: performance.now() }; line = null;
  }
  function came(e) {
    const r = left?.r, soon = left && performance.now() - left.at < 4000; if (left && !soon) left = null; if (!r || !soon) return;
    if (e.target?.closest?.('input,textarea,button,select') || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top - 4 || e.clientY > r.bottom + 4) { left = null; return; } e.stopImmediatePropagation(); e.preventDefault(); const o = left; left = null;
    say(o.open?.text || o.text, { show: o.open?.show, lesson: o.open?.lesson, brief: o.open?.brief || '', quiet: true, now: true }); for (const ms of [0, 60]) setTimeout(() => root?.querySelector('input')?.focus(), ms);
  }
  function dodge(force = false) {
    const m = root?.querySelector('.kMsg'); if (!m || m.hidden) return;
    // (Staff or the Notice is open: he waits behind it, or the two of them covered the dungeon; a raid's briefing does not wait)
    const tuck = !!document.querySelector('#tfPickBar:not([hidden])') && !(m.classList.contains('now') && !m.contains(document.activeElement)); m.classList.toggle('tuck', tuck); if (tuck || !force && inUse()) return;
    const was = m.style.cssText; m.style.cssText = ''; place(m);
    placed = m.style.cssText; if (placed === was) return;
  }
  function place(m) {
    if (matchMedia('(max-width:1100px)').matches) return;   // the narrow layout: it hangs from the top
    // between the powers on the left and the chat box on the right: centred, it ran under the chat box and the
    // first lesson could not be read (1280 wide; QA, 2026-12-18)
    // an open side panel (Messages, on the left) counts too; and where the gap is too narrow for a readable box it
    // stands at the left above the bars, over the rock: in the middle it hid the very creatures it talked about (2026-12-19)
    const D = document.getElementById('chatDock')?.getBoundingClientRect(), S = document.getElementById('sidePanel')?.getBoundingClientRect(), panel = S?.width && S.right > 80 && (document.getElementById('sidePanel').checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true) ? S.right : 0,
      bar = document.getElementById('powerBar')?.getBoundingClientRect().right || 0, R = (D?.width ? D.left : innerWidth) - 12;
    let L = Math.max(bar, panel) + 12;
    if (R - L < 500) L = (panel || 6) + 12;
    { const w = Math.min(460, Math.max(330, R - (panel || 0) - 24)); m.style.boxSizing = 'border-box'; m.style.minWidth = '0'; m.style.width = w + 'px'; m.style.transform = 'none'; m.style.left = (panel || 0) + 12 + 'px'; L = -1; }   // (at the left: in the middle it lay on the room being built, 2026-12-20)
    const c = m.getBoundingClientRect();
    if (L >= 0 && (c.left < L || c.right > R || L < bar)) { const w = Math.max(340, Math.min(L < bar ? 540 : c.width, R - L)); m.style.boxSizing = 'border-box'; m.style.width = w + 'px'; m.style.left = (L < bar ? L : Math.max(L, R - w)) + w / 2 + 'px'; }
    const r = m.getBoundingClientRect(); let lift = 0;
    for (const id of ['tfPickBar', 'powerBar']) {
      const b = document.getElementById(id); if (!b || b.hidden) continue;
      const q = b.getBoundingClientRect(); if (!q.width || !q.height) continue;
      if (q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) lift = Math.max(lift, innerHeight - q.top + 8);
    }
    if (lift) m.style.bottom = lift + 'px';
  }
  function mount() {
    if (root) return;
    root = document.createElement('div'); root.id = 'kMentor';
    root.innerHTML = `<div class="kObj" title="The examination question (click to read it again)"></div><button type="button" class="kNews" hidden title="The Headmaster has something to say">☠ <span></span></button><div class="kMsg" hidden><div class="kSeal">☠</div><div class="kBody"><div class="kWho">The Headmaster</div><div class="kText"></div><div class="kAct"><button type="button" data-k="show">👁 Show me</button><input type="text" placeholder="Ask the Headmaster…" maxlength="300"><button type="button" data-k="ask">Ask</button><button type="button" data-k="close" title="close (click the question at the top to read it again)" aria-label="close">✕</button></div></div></div>`;
    document.body.appendChild(root);
    dodgeTimer = setInterval(() => { dodge(); watch(); }, 250); addEventListener('pointerdown', came, true);
    root.querySelector('.kObj').onclick = () => { const l = cur(); if (l) say(fillStats(l.say, ctx.stats()), { show: l.show, lesson: true, now: true }); };
    root.querySelector('[data-k="close"]').onclick = () => { shut = byHand = true; hideMsg(); };
    root.querySelector('.kNews').onclick = () => { const n = news; hush(); if (n) say(n.text, { ...n, now: true, again: true }); };
    root.querySelector('[data-k="show"]').onclick = () => showMe(open?.show);
    const inp = root.querySelector('input');
    const send = () => { const q = inp.value.trim(); if (!q) { inp.focus(); return; } inp.value = ''; ask(q); };
    root.querySelector('[data-k="ask"]').onclick = send;
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') send(); if (e.key === 'Escape') inp.blur(); });
    if (!document.getElementById('kMentorCss')) {
      const css = document.createElement('style'); css.id = 'kMentorCss';
      css.textContent = `#kMentor{position:fixed;left:0;right:0;margin:0 auto;top:58px;z-index:40;display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;width:min(640px,calc(100vw - 24px))}
#kMentor .kObj{pointer-events:auto;cursor:pointer;background:linear-gradient(#2a1d14,#1a120c);border:1px solid #8a6a3a;color:#f3dca8;border-radius:10px;padding:5px 12px;font:600 13px/1.3 Georgia,serif;box-shadow:0 2px 10px #0008;max-width:100%}
#kMentor .kObj:empty{display:none}#kMentor .kNews{pointer-events:auto;cursor:pointer;width:auto;max-width:min(460px,90vw);overflow:hidden;white-space:normal;text-align:center;background:rgba(32,21,14,.9);border:1px solid #8a6a3a;color:#e8cf9a;border-radius:9px;padding:3px 10px;font:12.5px Georgia,serif}#kMentor .kNews[hidden],html.keeper-raid #kMentor .kNews{display:none}#kMentor .kObj.war{background:linear-gradient(#5a1710,#3a0e0a);border-color:#ff8a5a;color:#ffe2c8;font-size:15px}html.keeper-raid #kMentor .kMsg:not(.now):not(:focus-within){display:none}#kMentor .kObj b{color:#ffcf6a}#kMentor .kObj .pr{opacity:.8;font-weight:500;margin-left:6px}
#kMentor .kMsg{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);width:min(600px,calc(100vw - 720px));min-width:340px;pointer-events:auto;display:flex;gap:10px;align-items:flex-start;background:linear-gradient(160deg,rgba(40,26,16,.96),rgba(20,13,9,.96));border:1px solid #9a7a44;border-radius:12px;padding:10px 12px;color:#f1e2c0;box-shadow:0 6px 24px #000a}
#kMentor .kMsg[hidden],#kMentor .kMsg.tuck{display:none}#kMentor .kSeal{flex:0 0 40px;height:40px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#c8402c,#6a140c);display:grid;place-items:center;font-size:21px;color:#ffe2c0;box-shadow:inset 0 0 6px #0008}
#kMentor .kBody{flex:1;min-width:0}#kMentor .kWho{font:700 12px Georgia,serif;color:#e8b860;letter-spacing:.06em;text-transform:uppercase}
#kMentor .kText{max-height:38vh;overflow:auto;font:14.5px/1.38 Georgia,serif;margin:3px 0 7px}#kMentor .kText.q{opacity:.75;font-style:italic;font-size:13px}
#kMentor .kWas{font-size:13px;line-height:1.35;opacity:.72;max-height:72px;overflow:auto;border-bottom:1px solid #6a5030;margin-bottom:5px;padding-bottom:4px}#kMentor,#kMentor *{user-select:none;-webkit-user-select:none}#kMentor input{user-select:text;-webkit-user-select:text}#kMentor .kAct{display:flex;gap:6px;align-items:center}#kMentor .kAct button{flex:0 0 auto;width:auto;background:#3a2818;color:#f3dca8;border:1px solid #8a6a3a;border-radius:7px;padding:3px 9px;cursor:pointer;font:600 12px system-ui}
#kMentor .kAct input{flex:1 1 auto;width:auto;min-width:0;background:#120c08;color:#f3dca8;border:1px solid #6a5030;border-radius:7px;padding:4px 8px;font:13px system-ui}
@media (max-height:800px){#kMentor .kText{font-size:13px;line-height:1.3;max-height:26vh}#kMentor .kMsg{padding:7px 9px}#kMentor .kSeal{flex-basis:30px;height:30px;font-size:16px}}@media (max-width:1100px){#kMentor .kMsg{bottom:auto;top:96px;width:calc(100vw - 24px);min-width:0}}@media (max-width:760px){#kMentor{top:50px}#kMentor .kText{font-size:13.5px}}`;
      document.head.appendChild(css);
    }
  }
  function objective() {
    if (!root) return;
    const l = cur(), el = root.querySelector('.kObj');
    const raid = ctx.coming?.(); el.classList.toggle('war', !!raid || !!ctx.fighting?.());
    if (raid) { el.innerHTML = `⚔ <b>${esc(raid.who || 'Heroes')} in ${raid.s} s</b> · ${/^nobody/.test(raid.where || '') ? `${esc(raid.where)} they come` : `they come ${esc(raid.where || 'by the front gate')}`}`; return; }
    if (ctx.fighting?.()) { const t = ctx.fightLine?.(); el.innerHTML = t ? `⚔ <b>${esc(t)}</b>` : `⚔ <b>Visitors!</b> · press a hero to soak them, one of yours to heal them`; return; }
    const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`, next = phase !== 'exam' && term && !l?.start?.raid && !ctx.fighting?.() ? ` <span class="pr">visitors in ${mmss(Math.max(0, visitIn / (ctx.speed?.() || 1)))}</span>` : '';
    if (!l || done) { el.innerHTML = phase === 'free' ? `🏆 <b>${esc(fillStats(term?.free || 'The dungeon is yours. Visits seen off: {visits}', ctx.stats()))}</b>${next}` : done ? `🎓 <b>Examination passed.</b> The dungeon is yours to run.` : ''; return; }
    el.innerHTML = phase === 'term' ? `🎓 <b>Term, task ${at + 1} of ${lessons.length}:</b> ${esc(fillStats(l.goal || l.id, ctx.stats()))}${next}` : `📜 <b>Question ${at + 1} of ${lessons.length}:</b> ${esc(fillStats(l.goal || l.id, ctx.stats()))}`;
  }
  // lesson: it stays until it is closed, done with, or the next thing is said; the rest goes by itself after a while.
  // In a raid he holds his tongue (now: the player asked for it); the last thing he meant to say comes after it
  // what he says unasked after the player has shut his box waits at the top as one line (kNews); a new question opens it
  let held = null, shut = false, news = null;
  function hush() { news = null; const b = root?.querySelector('.kNews'); if (b) b.hidden = true; }
  function say(text, { show = null, quiet = false, q = null, lesson = false, now = false, brief = '', hint = false, again = false } = {}) {
    mount(); if (lesson && !hint || now || q) { shut = false; hush(); }
    if ((hint || shut || document.documentElement.classList.contains('k-hiring')) && !now && !q && !ctx.raiding?.()) { news = { text, show, lesson }; const b = root.querySelector('.kNews'); b.hidden = false; b.querySelector('span').textContent = text.replace(/\s+/g, ' ').slice(0, 150) + (text.length > 150 ? '…' : ''); if (!again) { history.push({ at: Date.now(), text }); try { W.tablefolkDirector?.log?.('Headmaster: ' + text); } catch {} } return; }
    if (ctx.raiding?.() && !now && !q) { held = { text: (held?.lesson && !lesson ? held.text + ' ' : '') + text, show: show || held?.show, quiet, lesson: lesson || held?.lesson }; return; }
    root.querySelector('.kMsg').classList.toggle('now', !!(now || q));
    const m = root.querySelector('.kMsg'); m.hidden = false;
    root.querySelector('.kText').innerHTML = (brief ? `<div class="kWas">${esc(brief)}</div>` : '') + (q ? `<div class="kText q">“${esc(q)}”</div>` : '') + esc(text);
    root.querySelector('[data-k="show"]').hidden = !show;
    open = { text, show, lesson, brief };
    history.push({ at: Date.now(), text }); if (history.length > 60) history.shift();
    try { W.tablefolkDirector?.log?.('Headmaster: ' + text); } catch {}
    try { if (!quiet) W.tablefolkSfx?.play?.(W.tablefolkSfx?.has?.('keeper_bell') ? 'keeper_bell' : 'chime'); } catch {}
    // spoken, when the game's voices are on: the same speech engine as the kobolds, in the Headmaster's own voice
    // (the scenario's keeper.voice, else Javert's; the old call went to a voice API that does not exist, and he was silent)
    try { W.tablefolkTTS?.speak?.({ id: 'headmaster', name: 'the Headmaster' }, text.replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, ''), voice()); } catch {}
    dodge(); clearTimeout(hideTimer); readAt = performance.now(); readMs = 6000 + text.length * 45; if (lesson || brief) return; const ms = Math.min(60000, 14000 + text.length * 70);
    // the lesson stays up while the characters' model downloads: it was gone long before anyone could act on it
    // (nor while the player is writing to him: it closed under the question and the keys became game controls)
    const writing = () => { const i = root?.querySelector('input'); return !!i && (document.activeElement === i || !!i.value.trim()); };
    const later = () => { hideTimer = setTimeout(() => { if (!writing() && !inUse() && !m.classList.contains('tuck') && (W.tablefolk?.brainReady?.() || W.tablefolkBrainInfo?.()?.engine === 'none')) hideMsg(true); else later(); }, ms); }; later();
  }
  // a question that was read and is being worked on folds into the line at the top (a click there opens it again)
  let readAt = 0, readMs = 0, busyAt = 0;
  function worked() { busyAt = performance.now(); }
  function fold() { const m = root?.querySelector('.kMsg'); if (!m || m.hidden || !open?.lesson || inUse()) return; const t = performance.now() - readAt; if (busyAt > readAt && t > readMs || t > readMs + 45000 && W.tablefolk?.brainReady?.()) hideMsg(true); }
  function voice() { return ctx.voice?.() || 'pack:villain_m'; }
  const onResize = () => dodge(true); addEventListener('resize', onResize);
  // a fight to watch: what he is saying goes after ms
  function brief(ms) { clearTimeout(hideTimer); const m = () => root?.querySelector('.kMsg'), go = () => { if (m()?.matches(':hover') || root?.querySelector('.kMsg input')?.value.trim()) hideTimer = setTimeout(go, 1500); else hideMsg(true); }; hideTimer = setTimeout(go, ms); }
  // (it went by itself: a click already on its way to it does nothing, instead of landing on the map behind)
  function hideMsg(alone = false) {
    const m = root?.querySelector('.kMsg'); open = null; if (!m || m.hidden) return;
    if (alone) { const r = m.getBoundingClientRect(), eat = e => { if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) { e.stopPropagation(); e.preventDefault(); } };
      for (const t of ['pointerdown', 'pointerup', 'click']) addEventListener(t, eat, true); setTimeout(() => { for (const t of ['pointerdown', 'pointerup', 'click']) removeEventListener(t, eat, true); }, 700); }
    m.hidden = true;
  }
  function showMe(show) {
    if (!show) return;
    let p = null;
    if (Array.isArray(show)) p = { x: show[0], z: show[1] };
    else p = ctx.place(show);
    if (p) ctx.look(p.x, p.z);
  }
  // ---- lessons
  // quiet: the caller says the lesson's words itself (with the last lesson's praise or skipSay before them);
  // without it a finished lesson's next text was said twice, alone and then again after the praise
  function begin(i, quiet = false) {
    at = i; const l = cur(); if (!l) return;
    startedAt = performance.now(); waitUntil = startedAt + (+l.after || 0) * 1000;
    if (l.unlock) for (const id of [].concat(l.unlock)) unlocked.add(id);
    ctx.unlock?.([...unlocked]);
    if (!l.after && !quiet) present(l);
  }
  function present(l) {
    l._shown = true;
    if (l.start?.raid) try { ctx.raid(l.start.raid); } catch (e) { console.warn('[mentor] raid', e); }
    say(fillStats(l.say, ctx.stats()) + lend(l), { show: l.show, lesson: true, now: !!l.start?.raid });   // (a raid's briefing is read while it is on its way: held back until after it, nobody ever saw it)
    objective();
  }
  // "lend": { gold, say }: a lesson that costs gold never leaves the player without it: topped up to that much
  function lend(l) { const n = l?.lend?.gold && !l._lent ? ctx.lend?.(l.lend.gold) || 0 : 0; if (l) l._lent = true; return n ? ' ' + String(l.lend.say || 'The Academy lends you {n} gold.').replace('{n}', n) : ''; }
  let raidAt = -1e9;
  // ---- after the examination: the term
  function startTerm() {
    if (phase !== 'exam' || !term) return;
    phase = 'term'; done = false; all = true; visit = 0; visitIn = +term.first || 150; clockAt = performance.now(); held = null;
    lessons = (term.aims || []).map(fresh); ctx.unlock?.(null);
    if (!lessons.length) { phase = 'free'; done = true; objective(); return; }
    begin(0, true); const l = cur(); l._shown = true;
    say((term.say ? fillStats(term.say, ctx.stats()) + ' ' : '') + fillStats(l.say, ctx.stats()) + lend(l), { show: l.show, lesson: true }); objective(); ctx.save?.();
  }
  function endTerm(praise) { phase = 'free'; done = true; visitIn = +term.every || 240; objective(); ctx.termEnd?.(praise, term.end || {}); ctx.save?.(); }
  // the visits come by the clock (the game's speed counts, a pause and a fight do not); nobody is sent against a
  // dungeon with no staff, and none while a task has its own
  function visits() {
    const now = performance.now(), dt = Math.min(2, (now - clockAt) / 1000) * (ctx.speed?.() || 1); clockAt = now;
    if (phase === 'exam' || !term?.visits?.length || ctx.still?.() || ctx.raiding?.() || cur()?.start?.raid && !done) return;
    if (visitIn < 150 && performance.now() - raidAt < 3000) visitIn = 150;   // (a win is enjoyed first)
    if ((visitIn -= dt) > 0) return;
    if ((ctx.stats().creatures || 0) < 2) { visitIn = 45; if (!heldBack && term.empty) { heldBack = true; say(term.empty); } return; }
    heldBack = false; const v = term.visits[Math.min(visit, term.visits.length - 1) === visit ? visit : 1 + (visit % Math.max(1, term.visits.length - 1))] || term.visits[0]; visit++; visitIn = +term.every || 240;
    ctx.raid({ ...v, grow: visit, warn: +term.warn || 30 }); if (v.say) say(fillStats(v.say, ctx.stats()), { now: true, lesson: true }); ctx.save?.();
  }
  // an empty purse after the exam: said once in a while, with the way out of it (a hint about beds is no use without a coin)
  let poorFor = 0, poorSaid = -1e9, poorAt = 0;
  function purse() {
    const now = performance.now(), dt = Math.min(2, (now - poorAt) / 1000); poorAt = now; if (phase === 'exam' || ctx.still?.() || ctx.raiding?.()) return;
    const st = ctx.stats(); if (st.gold >= 15) { poorFor = 0; return; } if ((poorFor += dt) < 40 || now - poorSaid < 300000) return;
    poorSaid = now; say(st.veins ? 'The purse is empty, apprentice. I shook it. There is still gold in the rock: tell a kobold to dig it out. They enjoy being asked; nobody else asks them anything.' : 'The purse is empty, and so is the rock. From here on you live as I do, on other people\'s hats: see off the next visit, and the Academy pays.', { now: true });
  }
  function tick() {
    fold(); visits(); purse(); if (phase === 'free') objective();
    if (done || !lessons.length) return;
    const l = cur(); if (!l) return;
    if (!l._shown) { if (ctx.raiding?.()) raidAt = performance.now(); if (performance.now() >= waitUntil && !(l._again && !(ctx.stats().creatures > 0) && performance.now() - l._again < 240000) && (!l.start?.raid || (performance.now() - raidAt) * (ctx.speed?.() || 1) > 120000)) present(l); return; }   // (time to mend and pay after a party before the next: the bosses came 25 s after one)
    const st = ctx.stats();
    objective();
    // a raid is on (or at the door): no lesson, no praise, until some seconds after the last hero is down
    if (ctx.raiding?.()) { raidAt = performance.now(); return; }
    if (performance.now() - raidAt < 4500) return;
    if (held) { const h = held; held = null; if (!test(l.done, st)) { say(h.text, h); return; } }
    // "skip": a lesson that cannot be done now (no prisoner to question) is passed over with "skipSay"
    if (l.skip && !test(l.done, st) && test(l.skip, st) && performance.now() - startedAt > 4000) {
      if (at + 1 >= lessons.length) { if (phase === 'term') return endTerm(''); done = true; all = true; ctx.unlock?.(null); objective(); ctx.win?.(''); return; }
      begin(at + 1, true); const n = cur();
      const why = l.skipFreed && st.freed > 0 ? l.skipFreed : l.skipSay; say((why ? fillStats(why, st) + ' ' : '') + (n && !n.after ? fillStats(n.say, st) + lend(n) : ''), { show: n?.show, lesson: !!(n && !n.after) });
      if (n && !n.after) { n._shown = true; if (n.start?.raid) try { ctx.raid(n.start.raid); } catch {} }
      objective(); return;
    }
    if (test(l.done, st)) {
      const gift = l.gift?.gold ? ctx.gift?.(l.gift.gold) || 0 : 0, praise = (l.praise ? fillStats(l.praise, st).replace(/^She has gone\. She left/, m => ctx.bossHere?.() ? 'She has gone no further than our lost property office. She left' : m) : '') + (gift ? ' ' + String(l.gift.say || 'The Academy pays you {n} gold.').replace('{n}', gift) : '');
      setTimeout(() => ctx.save?.(), 50);
      // the realm won: every room and power is open (the sandbox after the lessons)
      if (at + 1 >= lessons.length) { if (phase === 'term') return endTerm(praise); done = true; all = true; ctx.unlock?.(null); objective(); ctx.win?.(praise); return; }
      begin(at + 1, true);
      const n = cur();
      if (n && !n.after) say((praise ? praise + ' ' : '') + fillStats(n.say, st) + lend(n), { show: n.show, lesson: true });
      else if (praise) say(praise);
      if (n && !n.after) { n._shown = true; if (n.start?.raid) try { ctx.raid(n.start.raid); } catch {} objective(); }
    } else if (l.hint && performance.now() - startedAt > (l.hintAfter || 150) * 1000 && !l._hinted && !ctx.underway?.(l)) { l._hinted = true; say(fillStats(l.hint, st), { show: l.show, lesson: true, hint: true }); }
  }
  // ---- the model: questions, remarks, the report card
  async function speak(user, max = 110, ms = 15000) {
    if (!ctx.brainUsable()) return null;
    try {
      W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: 'headmaster', kind: 'mentor' } }));
      const call = W.tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: PERSONA }, { role: 'user', content: user }], max_tokens: max, temperature: .8, agentId: 'headmaster', thinking: false, priority: 3 });
      const out = await Promise.race([call, new Promise(r => setTimeout(() => r(null), ms))]);
      const t = unstage(out?.choices?.[0]?.message?.content).replace(/^\s*(headmaster|the headmaster)\s*:\s*/i, '').replace(/^["“]|["”]$/g, '').trim();
      return t.length > 3 ? t.slice(0, 600) : null;
    } catch (e) { console.warn('[mentor] model', e); return null; }
  }
  function situation() {
    const st = ctx.stats(), l = cur();
    return `The apprentice's dungeon now: ${st.summary || ''}\nThe current lesson: ${l ? fillStats(l.goal, st) + (l.hint ? ' (how: ' + fillStats(l.hint, st) + ')' : '') : 'none: the examination is passed'}.\nRules the apprentice can use: ${ctx.rulesText?.() || ''}`;
  }
  // no model (or it failed): the common questions answered in code, not with the lesson again
  const PLAIN = [
    [/\b(who|what)\b.*\b(attack|enem|hero|fight|coming|danger)|\bhero(es)?\b/, 'Heroes, apprentice. Shiny, smug, and after your furnace. They come by the front gate once I judge you worth the bother. Creatures fight them; kobolds merely scream.'],
    [/\b(win|goal|point|objective|finish|beat|purpose)\b/, 'Finish my lessons, keep the furnace lit, and strike down the Inspector when he comes. Then you pass, and I have to shake your hand.'],
    [/\b(lose|die|heart|furnace|fail)\b/, 'The furnace keeps the Academy warm and you enrolled. If the heroes put it out, you fail, and I shall have to fill in a form.'],
    [/\bgold|money|rich\b/, 'Gold is the glittering rock. Mark it with \u25a6 Mark, or tell a kobold to dig it out. A treasury holds what the furnace cannot.'],
    [/\b(pay|wages?|salary)\b/, 'Creatures expect wages on pay day. Pay them with \ud83d\udcb0 Pay wages (the envelopes beside it are for more, or less, or a note: only if you care to), or watch them leave through the door you dug.'],
    [/\b(creature|goblin|servant|recruit|portal)/, 'Creatures come through the portal once it opens into your dungeon, and only for a bed and a meal: a dormitory and a canteen.'],
    [/\b(slap|hand|pick up|crane|claw|bucket|water|soak)\b/, 'The Crane lifts your creatures and drops them where you please. A bucket of cold water makes them work faster and like you less.'],
  ];
  const MENDS = /\b(?:mend|heal|repair|restor|fix|refuel|feed|revive|rekindl|strengthen|replenish|recover)\w*\b[^.!?]*\bfurnace\b|\bfurnace\b[^.!?]*\b(?:mend|heal|repair|restor|fix|refuel|revive|rekindl|strengthen|replenish|recover)\w*\b/i;
  const plain = q => PLAIN.find(([re]) => re.test(String(q).toLowerCase()))?.[1] || null;
  let lastPlain = '';
  async function ask(q) {
    mount(); clearTimeout(hideTimer);   // it stays while he thinks
const brief = open?.lesson && open.text || (open?.brief ?? '');   // (the task stays above the answer: asking wiped it, 2026-12-19)
    root.querySelector('.kText').innerHTML = (brief ? `<div class="kWas">${esc(brief)}</div>` : '') + `<div class="kText q">“${esc(q)}”</div>…`; root.querySelector('.kMsg').hidden = false; dodge();
    // (remarks, jokes and gossip go without the dungeon's books: with the rules before it the small model read them out, in an office's words, 2026-12-20)
    const game = /\b(?:how (?:do|can|to|much|many|long|should)|where|help|stuck|what (?:should|now|next|do i|am i|must|happens|is (?:a|the|my)|are (?:the|my))|can i|do i|should i|may i|why (?:can'?t|won'?t|is|are|does|do|did) (?:i|my|the|they|it|nobody|no))\b/i.test(q);
    // (what the small model says of the rules is wrong as often as right: "pay wages to see what gain might appear". The common questions have
    // an answer of his own; a second time the model may try)
    const known0 = game && W.tablefolkAgency?.acting?.() !== 'strong' ? plain(q) : null; if (known0 && known0 !== lastPlain) { lastPlain = known0; say(known0, { show: cur()?.show, q, quiet: true, brief }); W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'asked', q, by: 'code' } })); return known0; }
    const t = await speak(game ? `${situation()}\n\nThe apprentice asks you: "${q}"\nAnswer in at most three sentences, in character, and make it useful. Use only the rules above: never invent a rule, a creature's job or a button; nothing mends the furnace (no gold, no digging, no spell): it is only kept from harm by beating the heroes before they reach it; if the rules do not say, admit it with a sneer. say exactly what to do next if they are stuck (the buttons are ▦ Mark, 🪝 Crane, 🪣 Cold water, ✚ Heal, 📌 Notice, 🔔 Assembly, 💰 Pay wages; they can also type orders to a kobold, like "dig out the gold east of the furnace").` : `The apprentice, in your dungeon, says to you: "${q}"\nWhat they speak of may be true: take it up, by its name. Answer in one or two short sentences, at most 35 words, with a dry joke that fits these very words. No advice, no tasks, no buttons, and none of the words an office uses. This is how you talk: "Nothing has collapsed yet. I have marked you down for optimism." "We were engaged once, for a fortnight. The fortnight has asked not to be named."`, game ? 160 : 80);
    const l = cur(), wrong = t && t.split(/(?<=[.!?])\s+/).some(x => MENDS.test(x) && !/\b(?:not|never|nothing|no|cannot|can't|won't|don't)\b/i.test(x)), known = wrong ? 'Nothing mends the furnace, apprentice: not gold, not digging, not kind words. What it has lost it has lost. Stop the next heroes before they reach it: guards by the gate, healthy staff, a bucket in your hand.' : t ? null : plain(q);
    say(known || t || (l ? `Pay attention, apprentice. ${fillStats(l.hint || l.say, ctx.stats())}` : 'You have passed. Go and gloat somewhere else.'), { show: l?.show, q, quiet: true, brief });
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'asked', q, by: t ? 'model' : 'code' } }));
    return t;
  }
  // something happened: now and then a line about it (a model's, else none: the lessons speak for themselves)
  // the heart is broken: no more lessons
  // (the question with a fight in it, once more: when there is staff again, or after four minutes)
  function retry() { const l = cur(); if (!l?.start?.raid) return; l._shown = false; l._again = performance.now(); raidAt = performance.now(); objective(); }
  const name = id => ctx.called?.(id) || String(id || 'Somebody').replace(/_/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase());
  const REMARKS = {
    room: e => (r => [[1, `Nothing has collapsed yet. I have marked you down for optimism.`, `A ${r}. Nothing has collapsed yet. I have marked you down for optimism.`], [2, 'In my day we had one room, and it bit.', `Another ${r}. In my day we had one room, and it bit.`], [3, 'the walls are nearly straight', `So that is the ${r}. The walls are nearly straight. I shall say it was a style.`], [4, 'sign the plans', `A ${r}. I did not sign the plans for it. I did not sign the plans for the last explosion either.`]].filter(l => !used.has(l[1])).map(l => Object.assign(new String(l[2]), { once: l[1] })))(ROOM_LABEL[e.kind] || e.kind),
    arrived: e => [`${name(e.id)}. I know the family. Count the spoons.`, `${name(e.id)} has signed the contract. Nobody ever reads page nine.`, `${name(e.id)} had references. I have met the references.`, `${name(e.id)}: punctual, polite, and wanted in three counties. We have done worse.`],
    left: e => [`${name(e.id)} has left us. Do not look so wounded; look in the till.`, `${name(e.id)} resigned. I have kept the hat.`],
    paid: () => ['You paid them. Generosity is a phase. I had it once, for an afternoon.', 'Wages, on time. The other apprentices will think you are up to something.'],
    missed: () => ['No wages. A bold experiment. I have moved my chair further from the door.'],
    council: e => e.phase === 'end' ? [`A staff meeting, and they voted to ${e.outcome === 'wait' ? 'wait' : e.outcome}. Democracy: it gets in through the drains.`] : null,
    converted: e => [`${name(e.id)} is ours now. St Merrimoor's will blame the soup. St Merrimoor's will be right.`],
    died: e => [`${name(e.id)} has given up the ghost, and the ghost has given up on St Merrimoor's. Find it a corridor.`],
    freed: e => [`You let ${name(e.id)} walk out. On purpose. I shall have to look up whether that is allowed.`, `${name(e.id)} went home with their boots on. It will start rumours about us.`],
    seenOff: e => e.n ? ['They ran. They always leave a hat. The Academy has a room for the hats.', 'Seen off, and before supper. Do not smile; it frightens the kobolds.', 'St Merrimoor\'s has written to complain of the stairs. There are no stairs. I worry about them.'] : null,
  }, used = new Set(), shape = t => t.replace(/\b[A-Z]\w+( [A-Z]\w+)*/, '*');   // (the same joke about another name is the same joke)
  async function event(e) {
    if (done && phase === 'exam') return;
    const lines = REMARKS[e.what]?.(e)?.filter(t => !used.has(t.once || shape(t))); if (!lines?.length) return;
    if (performance.now() - lastRemark < 50000 || open || ctx.raiding?.()) return;
    lastRemark = performance.now(); const t = String(lines[0]); used.add(lines[0].once || shape(t)); say(t, { quiet: true });
  }
  // ---- the report card: two or three things that happened in this game, the oddest first, each in a written line
  const N = n => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n), Cap = t => t.replace(/^./, c => c.toUpperCase());
  const CARD = [
    ['moat', d => { const w = d.some(x => x.custard) ? 'moat of custard' : d[0].what || 'moat'; return d.length > 1 ? `You asked more than once for a ${w}. I admire persistence in the criminally insane.` : `You asked the kobolds for a ${w}. I have applied for one every year since 1740.`; }],
    ['scheme', d => { const x = d.filter(x => x.how === 'finished').at(-1) || d.at(-1), w = String(x.want).replace(/[.!]+$/, ''); return x.how === 'finished' ? `${name(x.id)} set out ${w}, and managed it under your nose. I have marked ${name(x.id)} higher than you.` : x.how === 'stopped' ? `${name(x.id)} set out ${w}. You put a stop to it, which is what staff remember.` : null; }],
    ['freed', d => `You gave ${name(d[0].id)} your word, and then let them go${d[0].gold ? ` with ${N(d[0].gold)} gold` : ''}. I have written "unorthodox", and underlined it.`],
    ['converted', d => `${name(d[0].id)} came to put out your furnace and stayed for the canteen.`],
    ['enrolled', d => `Nobody collected ${name(d[0].was)}, who is now a pupil of ours, in ${d[0].coat}'s old coat. I have marked them present.`],
    ['wentHome', d => `${name(d[0].was)} went home with the heroes, and left the coat on the peg. One should never learn their names.`],
    ['risen', d => { const r = d.find(x => /pleasance|honoria/i.test(x.was)) || d[0]; return `Nobody collected ${name(r.was)}, who now works for you as ${name(r.id)}. That is not in the syllabus. It will be.`; }],
    ['fell', d => `${d.length > 2 ? `${Cap(N(d.length))} of your staff` : d.map(x => name(x.id)).join(' and ')} fell in your service, and ${d.length > 1 ? 'are' : 'is'} marked down as absent.`],
    ['broken', d => `You promised ${name(d[0].id)} ${d[0].label}. There was none. It is the first truly promising thing I have seen you do.`],
    ['notice', d => { const t = d.at(-1).text.trim(); return `Your advertisement, "${t.length > 70 ? t.slice(0, 67).replace(/\s+\S*$/, '') + '...' : t.replace(/[.!]+$/, '')}", has been framed and hung in the staff room, as evidence.`; }],
    ['envelope', d => { const x = d.filter(x => x.text).at(-1), t = x && x.text.trim(); return x ? `In ${name(x.id)}'s pay you put ${x.gold < x.wage ? 'too little gold' : x.gold > x.wage ? 'too much gold' : 'the gold'} and the words "${t.length > 90 ? t.slice(0, 87).replace(/\s+\S*$/, '') + '...' : t.replace(/[.!]+$/, '')}". I am told it is being kept.` : null; }],
    ['secret', d => { const x = d.find(x => x.talked); return x ? `You got ${name(x.id)} to talk. I was told to expect screaming, not conversation.` : d[0].by ? `${name(d[0].id)} told everything to ${d[0].by}, with nobody else in the room. I have promoted ${/wheel|desk/i.test(d[0].by) ? 'the furniture' : 'the Bard'}.` : null; }],
    ['kept', d => `You promised ${name(d[0].id)} ${d[0].label} and then, against every tradition of this school, provided it.`],
    ['missed', () => 'You missed a pay day. Your staff remember it, and I remember it fondly.'],
    ['soaked', d => d.length > 3 ? `Buckets of cold water thrown: ${N(d.length)}. Something has begun to grow on the kobolds.` : null],
    ['rich', (d, st) => st.goldDug >= 250 ? `You dug up ${st.goldDug} gold and can account for nearly half of it. A natural.` : null],
  ];
  function facts(st, from = 0, most = 3) {
    const D = (ctx.diary?.() || []).slice(from), out = [];
    for (const [k, line] of CARD) { if (out.length >= most) break; const d = D.filter(x => x.k === k); if (!d.length && k !== 'rich') continue; let t = null; try { t = line(d, st); } catch {} if (t) out.push(t); }
    return out;
  }
  async function reportCard(st) {
    const grade = st.missed ? 'C' : st.left ? 'B' : 'A', f = facts(st);
    cardAt = (ctx.diary?.() || []).length;
    return `Grade: ${grade}. ${f.join(' ') || `${Cap(N(st.heroesDown))} heroes sent home in a sack, and the furnace still lit. Adequate.`} ${grade === 'A' ? 'Do not let it go to your head; there is a draught in there already.' : grade === 'B' ? 'It would have been an A, had everybody stayed.' : 'It would have been an A. Wages are dull, apprentice, and so is a mob.'}`;
  }
  let cardAt = 0;
  function prizeCard(st, end) {
    const f = facts(st, cardAt), prize = st.freed ? 'the Merciful Boot, last awarded by mistake' : st.converts ? 'the Silver Ladle for Recruitment by Soup' : st.slaps > 6 ? 'the Golden Bucket' : st.promisesKept ? 'the Crossed Fingers, uncrossed' : 'the Small Dented Cup';
    return `${fillStats(end.say || '', st)} ${f.join(' ')} You are awarded ${prize}.`.trim();
  }
  const fresh = l => ({ ...l, _shown: false, _hinted: false, _lent: false });
  function start(scn) {
    mount();
    const k = scn.keeper || {};
    realm = k.realm || scn.title || '';
    term = k.term || null; phase = 'exam'; heldBack = false; exam = k.lessons || []; lessons = exam.map(fresh); held = null; raidAt = -1e9;
    all = !lessons.length; done = false; unlocked = new Set(k.unlocked || []); history = []; used.clear(); cardAt = 0; lastRemark = performance.now();
    if (lessons.length) begin(0); else { at = -1; objective(); ctx.unlock?.(null); }
  }
  return { voice, worked, 
    start, tick, event, ask, say, brief, reportCard, objective,
    unlocked: id => all || unlocked.has(id), unlockedList: () => all ? null : [...unlocked],
    lesson: () => cur(), index: () => at, done: () => done, history: () => history.slice(),
    retry, prizeCard, facts, startTerm, raidOn: () => !!ctx.raiding?.(), phase: () => phase, examOver: () => phase !== 'exam' || done, visitIn: () => visitIn, nextVisit: () => term?.visits?.length ? term.visits[visit < term.visits.length ? visit : 1 + (visit % Math.max(1, term.visits.length - 1))] : null, soon: s => { visitIn = Math.min(visitIn, s); },
    state: () => ({ at, done, unlocked: [...unlocked], phase, visit, cardAt, visitIn: ctx.raiding?.() ? Math.max(visitIn, 60) : visitIn }),
    load(x) {
      if (!x || !lessons.length) return; hideMsg();
      unlocked = new Set(x.unlocked || []); done = !!x.done; phase = term && x.phase || 'exam'; visit = x.visit || 0; cardAt = x.cardAt || 0; visitIn = x.visitIn || +term?.first || 150; clockAt = performance.now();
      // (every room stays open after a reload: "all" was never put back, and the five of the lessons were all there was, 2026-12-19)
      all = done || phase !== 'exam';
      lessons = (phase !== 'exam' ? term.aims || [] : exam).map(fresh);
      at = Math.min(x.at ?? 0, lessons.length - 1); for (let i = 0; i <= at; i++) lessons[i]._shown = lessons[i]._lent = true;
      ctx.unlock?.(all ? null : [...unlocked]);
      if (done && phase === 'exam' && term) { startTerm(); return; }   // (the page went while the report card was up)
      const l = done ? null : cur(); startedAt = performance.now();
      if (l?.start?.raid && ctx.raiding?.()) say('Back again? They are where you left them. So is your staff, mostly.', { now: true });
      else if (l?.start?.raid) { l._shown = false; waitUntil = performance.now() + 8000; say('Back again? Stand up straight. Where were we.'); }   // (the heroes did not wait: they come again)
      else if (l) say('Back again? Then pay attention this time. ' + fillStats(l.say, ctx.stats()), { show: l.show, lesson: true });
      objective(); },
    dispose() { clearTimeout(hideTimer); clearInterval(dodgeTimer); removeEventListener('resize', onResize); removeEventListener('pointerdown', came, true); try { root?.remove(); } catch {} root = null; },
  };
}
