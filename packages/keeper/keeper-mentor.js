// keeper-mentor.js: the Headmaster, who teaches the keeper (the first levels are the tutorial:
// one lesson at a time, set off by what the player has done, never stopping the game). The lessons are the
// scenario's ("keeper": { "lessons": [...] }) and run by code, so they work with no model at all; with a model
// the Headmaster also answers questions, remarks on what happens, and writes the report card.
//
//   createMentor(ctx) -> { start(scn), tick(), event(e), ask(q), unlocked(id), stats(), state() , dispose() }
//   ctx: { api, stats() -> {...}, brainUsable(), unlock(ids), look(x, z), place(id) -> {x, z} | null, raid(spec), win(), lose() }
//
// A lesson: { id, say, goal, done, unlock: [kinds and powers], show: "<place id>" | "vein" | [x, z], praise,
//   start: { raid: { count, who, name, hp, announce } }, hint, after: seconds to wait first }
// "done" and goal's {braces}: a stat name, a dotted one (rooms.treasury) and a comparison, joined by && or ||:
//   "veinsDug >= 2", "rooms.lair >= 9 && creatures >= 1", "lordDown". No code from the scenario is run.
import { ROOM_LABEL } from './keeper-words.js';
import { KINDS } from './keeper-core.js';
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
  function dodge(force = false) {
    const m = root?.querySelector('.kMsg'); if (!m || m.hidden || !force && inUse()) return;
    const was = m.style.cssText; m.style.cssText = ''; place(m);
    placed = m.style.cssText; if (placed === was) return;
  }
  function place(m) {
    if (matchMedia('(max-width:1100px)').matches) return;   // the narrow layout: it hangs from the top
    // between the powers on the left and the chat box on the right: centred, it ran under the chat box and the
    // first lesson could not be read (1280 wide; QA, 2026-12-18)
    // an open side panel (Messages, on the left) counts too; and where the gap is too narrow for a readable box it
    // stands at the left above the bars, over the rock: in the middle it hid the very creatures it talked about (2026-12-19)
    const D = document.getElementById('chatDock')?.getBoundingClientRect(), S = document.getElementById('sidePanel')?.getBoundingClientRect(), panel = S?.width && S.right > 80 ? S.right : 0,
      bar = document.getElementById('powerBar')?.getBoundingClientRect().right || 0, R = (D?.width ? D.left : innerWidth) - 12;
    let L = Math.max(bar, panel) + 12;
    if (R - L < 500) L = (panel || 6) + 12;
    const c = m.getBoundingClientRect();
    if (c.left < L || c.right > R || L < bar) { const w = Math.max(340, Math.min(L < bar ? 540 : c.width, R - L)); m.style.boxSizing = 'border-box'; m.style.width = w + 'px'; m.style.left = (L < bar ? L : Math.max(L, R - w)) + w / 2 + 'px'; }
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
    root.innerHTML = `<div class="kObj" title="The examination question (click to read it again)"></div><div class="kMsg" hidden><div class="kSeal">☠</div><div class="kBody"><div class="kWho">The Headmaster</div><div class="kText"></div><div class="kAct"><button type="button" data-k="show">👁 Show me</button><input type="text" placeholder="Ask the Headmaster…" maxlength="300"><button type="button" data-k="ask">Ask</button><button type="button" data-k="close" title="close (click the question at the top to read it again)" aria-label="close">✕</button></div></div></div>`;
    document.body.appendChild(root);
    dodgeTimer = setInterval(dodge, 250);
    root.querySelector('.kObj').onclick = () => { const l = cur(); if (l) say(fillStats(l.say, ctx.stats()), { show: l.show, lesson: true, now: true }); };
    root.querySelector('[data-k="close"]').onclick = () => hideMsg();
    root.querySelector('[data-k="show"]').onclick = () => showMe(open?.show);
    const inp = root.querySelector('input');
    const send = () => { const q = inp.value.trim(); if (!q) { inp.focus(); return; } inp.value = ''; ask(q); };
    root.querySelector('[data-k="ask"]').onclick = send;
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') send(); if (e.key === 'Escape') inp.blur(); });
    if (!document.getElementById('kMentorCss')) {
      const css = document.createElement('style'); css.id = 'kMentorCss';
      css.textContent = `#kMentor{position:fixed;left:0;right:0;margin:0 auto;top:58px;z-index:40;display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;width:min(640px,calc(100vw - 24px))}
#kMentor .kObj{pointer-events:auto;cursor:pointer;background:linear-gradient(#2a1d14,#1a120c);border:1px solid #8a6a3a;color:#f3dca8;border-radius:10px;padding:5px 12px;font:600 13px/1.3 Georgia,serif;box-shadow:0 2px 10px #0008;max-width:100%}
#kMentor .kObj:empty{display:none}#kMentor .kObj.war{background:linear-gradient(#5a1710,#3a0e0a);border-color:#ff8a5a;color:#ffe2c8;font-size:15px}html.keeper-raid #kMentor .kMsg:not(.now){display:none}#kMentor .kObj b{color:#ffcf6a}#kMentor .kObj .pr{opacity:.8;font-weight:500;margin-left:6px}
#kMentor .kMsg{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);width:min(600px,calc(100vw - 720px));min-width:340px;pointer-events:auto;display:flex;gap:10px;align-items:flex-start;background:linear-gradient(160deg,rgba(40,26,16,.96),rgba(20,13,9,.96));border:1px solid #9a7a44;border-radius:12px;padding:10px 12px;color:#f1e2c0;box-shadow:0 6px 24px #000a}
#kMentor .kMsg[hidden]{display:none}#kMentor .kSeal{flex:0 0 40px;height:40px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#c8402c,#6a140c);display:grid;place-items:center;font-size:21px;color:#ffe2c0;box-shadow:inset 0 0 6px #0008}
#kMentor .kBody{flex:1;min-width:0}#kMentor .kWho{font:700 12px Georgia,serif;color:#e8b860;letter-spacing:.06em;text-transform:uppercase}
#kMentor .kText{font:15px/1.4 Georgia,serif;margin:3px 0 7px}#kMentor .kText.q{opacity:.75;font-style:italic;font-size:13px}
#kMentor .kAct{display:flex;gap:6px;align-items:center}#kMentor .kAct button{flex:0 0 auto;width:auto;background:#3a2818;color:#f3dca8;border:1px solid #8a6a3a;border-radius:7px;padding:3px 9px;cursor:pointer;font:600 12px system-ui}
#kMentor .kAct input{flex:1 1 auto;width:auto;min-width:0;background:#120c08;color:#f3dca8;border:1px solid #6a5030;border-radius:7px;padding:4px 8px;font:13px system-ui}
@media (max-width:1100px){#kMentor .kMsg{bottom:auto;top:96px;width:calc(100vw - 24px);min-width:0}}@media (max-width:760px){#kMentor{top:50px}#kMentor .kText{font-size:13.5px}}`;
      document.head.appendChild(css);
    }
  }
  function objective() {
    if (!root) return;
    const l = cur(), el = root.querySelector('.kObj');
    if (!l || done) { el.innerHTML = done ? `🎓 <b>Examination passed.</b> The dungeon is yours to run.` : ''; return; }
    const raid = ctx.coming?.(); if (raid) { el.innerHTML = `⚔ <b>${esc(raid.who || 'Heroes')} in ${raid.s} s</b> · they come ${esc(raid.where || 'by the front gate')}`; el.classList.add('war'); return; }
    el.classList.remove('war');
    el.innerHTML = `📜 <b>Question ${at + 1} of ${lessons.length}:</b> ${esc(fillStats(l.goal || l.id, ctx.stats()))}`;
  }
  // lesson: it stays until it is closed, done with, or the next thing is said; the rest goes by itself after a while.
  // In a raid he holds his tongue (now: the player asked for it); the last thing he meant to say comes after it
  let held = null;
  function say(text, { show = null, quiet = false, q = null, lesson = false, now = false } = {}) {
    mount();
    if (ctx.raiding?.() && !now && !q) { held = { text: (held?.lesson && !lesson ? held.text + ' ' : '') + text, show: show || held?.show, quiet, lesson: lesson || held?.lesson }; return; }
    root.querySelector('.kMsg').classList.toggle('now', !!(now || q));
    const m = root.querySelector('.kMsg'); m.hidden = false;
    root.querySelector('.kText').innerHTML = (q ? `<div class="kText q">“${esc(q)}”</div>` : '') + esc(text);
    root.querySelector('[data-k="show"]').hidden = !show;
    open = { text, show, lesson };
    history.push({ at: Date.now(), text }); if (history.length > 60) history.shift();
    try { W.tablefolkDirector?.log?.('Headmaster: ' + text); } catch {}
    try { if (!quiet) W.tablefolkSfx?.play?.(W.tablefolkSfx?.has?.('keeper_bell') ? 'keeper_bell' : 'chime'); } catch {}
    // spoken, when the game's voices are on: the same speech engine as the kobolds, in the Headmaster's own voice
    // (the scenario's keeper.voice, else Javert's; the old call went to a voice API that does not exist, and he was silent)
    try { W.tablefolkTTS?.speak?.({ id: 'headmaster', name: 'the Headmaster' }, text.replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, ''), voice()); } catch {}
    dodge(); clearTimeout(hideTimer); if (lesson) return; const ms = Math.min(60000, 14000 + text.length * 70);
    // the lesson stays up while the characters' model downloads: it was gone long before anyone could act on it
    // (nor while the player is writing to him: it closed under the question and the keys became game controls)
    const writing = () => { const i = root?.querySelector('input'); return !!i && (document.activeElement === i || !!i.value.trim()); };
    const later = () => { hideTimer = setTimeout(() => { if (!writing() && !inUse() && (W.tablefolk?.brainReady?.() || W.tablefolkBrainInfo?.()?.engine === 'none')) hideMsg(true); else later(); }, ms); }; later();
  }
  function voice() { return ctx.voice?.() || 'pack:villain_m'; }
  const onResize = () => dodge(true); addEventListener('resize', onResize);
  // a fight to watch: what he is saying goes after ms
  function brief(ms) { clearTimeout(hideTimer); const go = () => { if (inUse()) hideTimer = setTimeout(go, 1500); else hideMsg(true); }; hideTimer = setTimeout(go, ms); }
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
    say(fillStats(l.say, ctx.stats()) + lend(l), { show: l.show, lesson: true });
    objective();
  }
  // "lend": { gold, say }: a lesson that costs gold never leaves the player without it: topped up to that much
  function lend(l) { const n = l?.lend?.gold && !l._lent ? ctx.lend?.(l.lend.gold) || 0 : 0; if (l) l._lent = true; return n ? ' ' + String(l.lend.say || 'The Academy lends you {n} gold.').replace('{n}', n) : ''; }
  let raidAt = -1e9;
  function tick() {
    if (done || !lessons.length) return;
    const l = cur(); if (!l) return;
    if (!l._shown) { if (performance.now() >= waitUntil) present(l); return; }
    const st = ctx.stats();
    objective();
    // a raid is on (or at the door): no lesson, no praise, until some seconds after the last hero is down
    if (ctx.raiding?.()) { raidAt = performance.now(); return; }
    if (performance.now() - raidAt < 4500) return;
    if (held) { const h = held; held = null; if (!test(l.done, st)) { say(h.text, h); return; } }
    // "skip": a lesson that cannot be done now (no prisoner to question) is passed over with "skipSay"
    if (l.skip && !test(l.done, st) && test(l.skip, st) && performance.now() - startedAt > 4000) {
      if (at + 1 >= lessons.length) { done = true; all = true; ctx.unlock?.(null); objective(); ctx.win?.(''); return; }
      begin(at + 1, true); const n = cur();
      say((l.skipSay ? fillStats(l.skipSay, st) + ' ' : '') + (n && !n.after ? fillStats(n.say, st) + lend(n) : ''), { show: n?.show, lesson: !!(n && !n.after) });
      if (n && !n.after) { n._shown = true; if (n.start?.raid) try { ctx.raid(n.start.raid); } catch {} }
      objective(); return;
    }
    if (test(l.done, st)) {
      const praise = l.praise ? fillStats(l.praise, st) : '';
      // the realm won: every room and power is open (the sandbox after the lessons)
      if (at + 1 >= lessons.length) { done = true; all = true; ctx.unlock?.(null); objective(); ctx.win?.(praise); return; }
      begin(at + 1, true);
      const n = cur();
      if (n && !n.after) say((praise ? praise + ' ' : '') + fillStats(n.say, st) + lend(n), { show: n.show, lesson: true });
      else if (praise) say(praise);
      if (n && !n.after) { n._shown = true; if (n.start?.raid) try { ctx.raid(n.start.raid); } catch {} objective(); }
    } else if (l.hint && performance.now() - startedAt > (l.hintAfter || 150) * 1000 && !l._hinted) { l._hinted = true; say(fillStats(l.hint, st), { show: l.show, lesson: true }); }
  }
  // ---- the model: questions, remarks, the report card
  async function speak(user, max = 110, ms = 15000) {
    if (!ctx.brainUsable()) return null;
    try {
      W.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: 'headmaster', kind: 'mentor' } }));
      const call = W.tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: PERSONA }, { role: 'user', content: user }], max_tokens: max, temperature: .8, agentId: 'headmaster', thinking: false, priority: 3 });
      const out = await Promise.race([call, new Promise(r => setTimeout(() => r(null), ms))]);
      const t = String(out?.choices?.[0]?.message?.content || '').replace(/\*[^*]*\*/g, '').replace(/^\s*(headmaster|the headmaster)\s*:\s*/i, '').replace(/^["“]|["”]$/g, '').trim();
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
    [/\b(pay|wages?|salary)\b/, 'Creatures expect wages on pay day. Pay them with \ud83d\udcb0 Pay wages, or watch them leave through the door you dug.'],
    [/\b(creature|goblin|servant|recruit|portal)/, 'Creatures come through the portal once it opens into your dungeon, and only for a bed and a meal: a dormitory and a canteen.'],
    [/\b(slap|hand|pick up|crane|claw|bucket|water|soak)\b/, 'The Crane lifts your creatures and drops them where you please. A bucket of cold water makes them work faster and like you less.'],
  ];
  const plain = q => PLAIN.find(([re]) => re.test(String(q).toLowerCase()))?.[1] || null;
  async function ask(q) {
    mount(); clearTimeout(hideTimer);   // it stays while he thinks
    root.querySelector('.kText').innerHTML = `<div class="kText q">“${esc(q)}”</div>…`; root.querySelector('.kMsg').hidden = false;
    const t = await speak(`${situation()}\n\nThe apprentice asks you: "${q}"\nAnswer in at most three sentences, in character, and make it useful. Use only the rules above: never invent a rule, a creature's job or a button; if the rules do not say, admit it with a sneer. say exactly what to do next if they are stuck (the buttons are ▦ Mark, ✋ Hand, 👋 Slap, ✚ Heal, 🔔 Assembly, 💰 Pay wages; they can also type orders to a kobold, like "dig out the gold east of the furnace").`, 160);
    const l = cur(), known = t ? null : plain(q);
    say(t || known || (l ? `Pay attention, apprentice. ${fillStats(l.hint || l.say, ctx.stats())}` : 'You have passed. Go and gloat somewhere else.'), { show: l?.show, q, quiet: true });
    W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'asked', q, by: t ? 'model' : 'code' } }));
    return t;
  }
  // something happened: now and then a line about it (a model's, else none: the lessons speak for themselves)
  // the heart is broken: no more lessons
  function fall() { done = true; hideMsg(); objective(); }
  async function event(e) {
    if (done && e.what !== 'won') return;
    const what = { room: `the apprentice finished a ${ROOM_LABEL[e.kind] || e.kind} of ${e.size} squares`, arrived: `a ${KINDS[e.kind]?.label || e.kind} named ${e.id} came through the portal`, left: `${e.id} left the dungeon in disgust`, council: e.phase === 'end' ? `the creatures held a staff meeting about unpaid wages and voted to ${e.outcome}` : null, fallen: null, payday: `pay day came: the creatures want ${e.owed} gold`, paid: `the apprentice paid ${e.gold} gold in wages`, missed: `the apprentice missed pay day`, torture: e.text || null, confessed: e.text || null, converted: e.text || null, died: e.text || null }[e.what];
    if (!what || performance.now() - lastRemark < 50000 || open) return;
    lastRemark = performance.now();
    const t = await speak(`${situation()}\n\nJust now: ${what}.\nRemark on it to the apprentice in one short sentence (at most 25 words): a dry, wicked aside or a grudging grade.`, 60, 10000);
    if (t && !open) say(t, { quiet: true });
  }
  async function reportCard(st) {
    const grade = st.missed ? 'C' : st.left ? 'B' : 'A';
    const t = await speak(`The apprentice has just passed the practical examination: the Inspector from ${realm}, the school for heroes, is beaten. Their record: ${st.summary}. Gold dug: ${st.goldDug}. Creatures that came: ${st.arrived}; left in disgust: ${st.left}. Heroes struck down: ${st.heroesDown}. Pay days paid: ${st.paid}, missed: ${st.missed}. Buckets of cold water thrown: ${st.slaps}.\nWrite the verdict on the apprentice's report card, in character: the grade is ${grade}. Three short sentences, under 60 words in all, each about something in the record.`, 170, 20000);
    // (a small model runs on: only whole sentences, three or four of them, and the grade is the code's, said first)
    const whole = (String(t || '').replace(/^\W*(grade\W+[a-f][+-]?(?![a-z])|[a-f][+-]?(?=[.:]))[\s.,:*]*/i, '').match(/[^.!?…]+(?:…|\.\.\.)?[^.!?]*[.!?]+["'”]?/g) || []).slice(0, 4).join('').trim();
    return whole ? `Grade: ${grade}. ${whole}` : `Grade: ${grade}. You have beaten ${realm || 'them'}, apprentice. ${st.missed ? 'You stiffed your creatures on pay day; they will remember.' : 'You paid your servants, which is either wisdom or weakness.'} ${st.heroesDown} heroes sent home in a sack. Adequate.`;
  }
  function start(scn) {
    mount();
    const k = scn.keeper || {};
    realm = k.realm || scn.title || '';
    lessons = (k.lessons || []).map(l => ({ ...l, _shown: false, _hinted: false, _lent: false })); held = null; raidAt = -1e9;
    all = !lessons.length; done = false; unlocked = new Set(k.unlocked || []); history = []; lastRemark = performance.now();
    if (lessons.length) begin(0); else { at = -1; objective(); ctx.unlock?.(null); }
  }
  return { voice,
    start, tick, event, ask, say, brief, reportCard, objective,
    unlocked: id => all || unlocked.has(id), unlockedList: () => all ? null : [...unlocked],
    lesson: () => cur(), index: () => at, done: () => done, history: () => history.slice(),
    fall, state: () => ({ at, done, unlocked: [...unlocked] }), load(x) { if (!x || !lessons.length) return; unlocked = new Set(x.unlocked || []); done = !!x.done; at = Math.min(x.at ?? 0, lessons.length - 1); for (let i = 0; i <= at; i++) lessons[i]._shown = true;
      const l = cur(); startedAt = performance.now();
      if (l?.start?.raid && !done) { l._shown = false; waitUntil = performance.now() + 8000; say('Back again? Stand up straight. Where were we.'); }   // (the heroes did not wait: they come again)
      else if (l && !done) say('Back again? Then pay attention this time. ' + fillStats(l.say, ctx.stats()) + lend(l), { show: l.show, lesson: true }); else hideMsg();
      objective(); ctx.unlock?.([...unlocked]); },
    dispose() { clearTimeout(hideTimer); clearInterval(dodgeTimer); removeEventListener('resize', onResize); try { root?.remove(); } catch {} root = null; },
  };
}
