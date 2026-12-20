// keeper-jobs.js: staff found by advertisement (the scenario's "keeper": { "adverts": true }): 📌 Notice, the notice board
// by the portal, the applicant who turns up, the interview card, and the promises kept or broken afterwards. The rules
// (who answers a notice, the haggling) are keeper-hire.js; a model, when there is one, reads notices code finds nobody in and
// words what the applicants say. createJobs(ctx) -> { start(on), on(), tick(), soon(), is(g), hear(g, words), slapped(g),
// hour(facts), panel(), card(g), data(), load(x), clear(), state() }
import { KINDS } from './keeper-core.js';
import * as H from './keeper-hire.js';
import { unstage } from './keeper-words.js';

export function createJobs(ctx) {
  const { api, R, gm, portal, byId, spawnBody, hire, attract, brainUsable, esc, tally } = ctx, W = window, B = () => W.tablefolkBar, BAB = () => W.BABYLON;
  const ICON = { goblin: '👺', orc: '👹', warlock: '🧙', dwarf: '🧔', gnoll: '🐺', spider: '🕷', mistress: '🧛' };
  let active = false, notice = null, nextAt = 0, app = null, board = null, busy = false, seq = 0, own = false;
  const an = w => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w, cap = s => String(s).replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
  const post = text => { notice = H.readNotice(text); drawBoard(); return notice; };

  // why nobody can come yet, or ''
  const lack = () => !R.cells('hatchery') ? 'Nobody comes until there is a canteen.' : R.freeBeds() > 0 ? '' : R.beds() ? `Nobody comes yet: ${R.beds() > 1 ? `all ${R.beds()} beds are` : 'the only bed is'} taken. Mark more dormitory.` : 'Nobody comes until there is a dormitory.';
  let told = false;
  // ---- the notice
  async function pin(text) {
    const n = post(text), mine = ++seq; own = true; tally.notices++; ctx.note?.('notice', { text: n.text }); ctx.save?.(); nextAt = gm() + 15;
    api.sound('keeper_pin'); B()?.pick?.(null); B()?.render?.();
    if (app) leaveNow('The notice has changed. I preferred the old one.');
    api.toast(`Notice pinned up. ${lack() || 'Someone will read it soon.'}`, lack() ? 'warn' : 'success'); told = false;
    // words code finds nobody in ("someone who enjoys hitting things"): the model says which of our kinds is meant
    if (!n.kinds.length && n.text.split(' ').length > 3 && brainUsable()) {
      const out = await ask([{ role: 'system', content: 'You sort job notices. The possible applicants: goblin (cheap, cheerful), orc (fighter), warlock (clever, books), dwarf (builds traps), gnoll (guards gold), spider (guards prisoners), matron (strict, runs detention). Answer only with JSON: {"kinds":["orc"]}, one or two names, or {"kinds":[]} if the notice fits nobody.' }, { role: 'user', content: n.text }], 30, 'keeper_notice', 0);
      const kinds = H.checkReading(out); if (mine === seq && kinds.length) { n.kinds = kinds.filter(k => !n.barred.includes(k)); n.by = 'model'; }
    }
  }
  async function ask(messages, max, agentId, temperature = .8) {
    try {
      const call = W.tablefolkLLM.chat.completions.create({ messages, max_tokens: max, temperature, agentId, thinking: false, priority: 2 });
      const out = await Promise.race([call, new Promise(r => setTimeout(() => r(null), 9000))]);
      return String(out?.choices?.[0]?.message?.content || '');
    } catch { return ''; }
  }
  let draft = null;   // what is being written and not pinned yet: kept when the composer closes
  function panel() {
    const on = { close: () => B().pick(null), cancel: () => B().pick(null), pin: () => { const t = document.getElementById('kNotice')?.value.trim(); if (t) { draft = null; pin(t).catch(e => console.warn('[keeper] notice', e)); } } };
    const look = () => { const t = document.getElementById('kNotice'), o = document.getElementById('kNoticeSays'); if (t) draft = t.value; if (t && o) o.textContent = `${H.preview(H.readNotice(t.value))}${lack() ? ' ' + lack() : ''}`; };
    H.READY.forEach((r, i) => { on['r' + i] = () => { const t = document.getElementById('kNotice'); if (t) { t.value = r.text; look(); } }; });
    const el = B().pick(`<div class="keeperPanel kJobs"><div class="ktabs"><b>📌 The notice by the portal</b><span style="flex:1"></span><button type="button" data-pick="close">close</button></div>
<textarea id="kNotice" rows="2" maxlength="240" placeholder="WANTED: who, for how much gold, and what you promise them">${esc(draft ?? (own ? notice?.text : ''))}</textarea>
<div class="kp"><small id="kNoticeSays"></small></div>
<div class="ktabs"><small>ready made:</small>${H.READY.map((r, i) => `<button type="button" data-pick="r${i}">${r.label}</button>`).join('')}<span style="flex:1"></span><button type="button" class="go" data-pick="pin">Pin it up</button></div></div>`, on);
    const t = document.getElementById('kNotice'); if (t) { setTimeout(() => t.select?.(), 0); for (const ev of ['input', 'change']) t.addEventListener(ev, look); t.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); on.pin(); } }); t.focus(); }
    look(); return el;
  }

  // ---- the board: two posts, a plank and the notice on it, beside the portal
  function drawBoard() {
    if (!active || !api.state.scene) return; const S = api.state.scene, M = BAB(), p = portal(); if (!p) return;
    if (!board || board.plane.isDisposed()) {
      const root = new M.TransformNode('keeper_board', S), wood = new M.StandardMaterial('keeper_board_m', S); wood.diffuseColor = new M.Color3(.3, .19, .1); wood.specularColor = new M.Color3(0, 0, 0); wood.emissiveColor = new M.Color3(.06, .04, .02);
      const box = (w, h, d, x, y, z) => { const b = M.MeshBuilder.CreateBox('keeper_board_w', { width: w, height: h, depth: d }, S); b.parent = root; b.position.set(x, y, z); b.material = wood; return b; };
      box(.1, 2.1, .1, -.62, 1.05, 0); box(.1, 2.1, .1, .62, 1.05, 0); box(1.4, .95, .06, 0, 1.8, .1).rotation.x = -.45;
      const tex = new M.DynamicTexture('keeper_board_t', { width: 512, height: 320 }, S, true), mat = new M.StandardMaterial('keeper_board_p', S); mat.diffuseTexture = tex; mat.diffuseColor = new M.Color3(.6, .6, .6); mat.specularColor = new M.Color3(0, 0, 0); mat.emissiveColor = new M.Color3(.35, .33, .28); mat.backFaceCulling = false;
      const plane = M.MeshBuilder.CreatePlane('keeper_board_notice', { width: 1.25, height: .8 }, S); plane.parent = root; plane.rotation.y = Math.PI; plane.rotation.x = .45; plane.position.set(0, 1.82, .16); plane.material = mat;
      root.position.set(p.x - 1.45, 0, p.z - 1.4); board = { root, plane, tex, mat, wood };
    }
    const c = board.tex.getContext(); c.fillStyle = '#d9c79a'; c.fillRect(0, 0, 512, 320); c.strokeStyle = '#8a6f3e'; c.lineWidth = 8; c.strokeRect(6, 6, 500, 308);
    c.fillStyle = '#3a2413'; c.textAlign = 'center'; const t = notice?.text || ''; let size = 46, lines;
    do { c.font = `bold ${size}px Georgia,serif`; lines = []; let l = ''; for (const w of t.split(' ')) { if (l && c.measureText(l + ' ' + w).width > 460) { lines.push(l); l = w; } else l = l ? l + ' ' + w : w; } lines.push(l); size -= 4; } while (lines.length * (size + 10) > 280 && size > 18);
    lines.forEach((l, i) => c.fillText(l, 256, 160 + (i - (lines.length - 1) / 2) * (size + 10) + size / 3)); board.tex.update();
  }
  function dropBoard() { if (board) { try { board.root.dispose(); board.tex.dispose(); board.mat.dispose(); board.wood.dispose(); } catch {} board = null; } }

  // ---- an applicant
  async function tick() {
    if (!active || busy) return;
    if (app) {
      if (app.over) return;
      if (!byId(app.id)) { app = null; hideCard(); return; }
      if (ctx.heroes().length) return leaveNow('Are those heroes? The notice said nothing about heroes.');
      if (gm() > app.until) return leaveNow('I have been standing here for hours. Good day.');
      return;
    }
    if (gm() < nextAt || ctx.heroes().length) return;
    if (lack()) { if (own && !told && R.count()) { told = true; api.toast(`Someone read your notice and went away again. ${lack()}`, 'warn'); } return; }
    told = false;
    const kind = H.whoComes(notice, { drawn: attract(), count: k => R.count(k) }); if (!kind) return;
    busy = true;
    try {
      const g = await spawnBody(kind); if (!g) return;
      app = { ...H.makeApplicant(kind, notice, { told: truths }), not: openings.slice(-3), id: g.id, until: gm() + 240, log: [] };
      ctx.puff(g); api.sound('keeper_arrive', g); api.narrator(`${cap(g.id)}, ${an(KINDS[kind].label)}, has come about the notice.`);
      W.dispatchEvent(new CustomEvent('tablefolk-keeper', { detail: { what: 'applicant', id: g.id, kind } }));
      showCard(); await speak(g, app, { act: 'greet', why: [] }, null);
    } finally { busy = false; }
  }
  const truths = new Set(), openings = [];   // what applicants have let slip, and how the last ones began: not said twice
  async function back(a) {
    if (!active || app || busy) return; busy = true;
    try { const old = byId(a.id), g = old && !R.get(a.id) ? old : await spawnBody(a.kind, null, a.id); if (!g) return; app = { ...a, id: g.id, over: false, until: gm() + Math.max(120, a.left || 0) }; showCard(); } finally { busy = false; }
  }
  // what it says: the model's words when they agree with what was decided, else code's
  async function speak(g, a, r, words) {
    const mine = a.turn = (a.turn || 0) + 1; let text = null;
    if (brainUsable()) {
      const says = app === a && card?.querySelector('.kSays'); if (says) says.textContent = '…';
      const out = await ask([{ role: 'system', content: `You are ${cap(a.id)}, ${an(KINDS[a.kind].label)} at a job interview with an apprentice villain, at the Academy of Malice, a comic boarding school for villains (PG-13). Your boast: "${H.TRAITS[a.trait].boast}". The notice you answered: "${notice.text}". Speak only your own words, one or two short funny sentences, no stage directions. Always write sums of gold in digits.` },
        ...a.log.slice(-4), { role: 'user', content: `${words ? `The apprentice says: "${words}"\n` : ''}[${H.briefFor(a, r)}]` }], 70, a.id);
      const t = unstage(out).replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/^\s*[\w ]{1,24}:\s*/, '').replace(/\s+/g, ' ').replace(/^["“\s]+|["”\s]+$/g, '');
      const ok = H.lineOk(t, a, r); tally[ok ? 'interviewModel' : 'interviewCode']++; if (ok) text = t;
    }
    text ||= H.lineFor(a, r);
    a.log.push({ role: 'user', content: words || 'Next, please.' }, { role: 'assistant', content: text });
    // (an answer overtaken by the next question is not said)
    if (a.turn !== mine) return text;
    if (r.act === 'greet') { openings.push(text.split(/\s+/).slice(0, 4).join(' ').replace(/[,.!?]+$/, '')); if (openings.length > 4) openings.shift(); }
    a.says = text; if (byId(g.id)) api.say(g, text, true);
    if (app === a) showCard(); else if (a.bye && card) bye(a, text);
    return text;
  }
  // two sums in one line, or a sum that may be no offer: a brain that acts reads which is offered ("I have 15 gold in total, so 5" was 15)
  async function offerRead(words) {
    const n = (String(words).match(/\b(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\b/gi) || []).length; if (!n || !ctx.strong?.() || String(words).split(/\s+/).length < 5) return undefined;
    const out = await ask([{ role: 'system', content: 'You read one line from a job interview. Answer with one JSON object only.' }, { role: 'user', content: `The employer says: "${String(words).slice(0, 240).replace(/"/g, "'")}"\nWhat wage in gold a pay day does the employer offer with this line? Sums they own, ask about, refuse, or speak of for something else are no offer. {"offer": <a number, or null when no wage is offered>}` }], 24, app?.id, 0);
    const m = out.match(/"offer"\s*:\s*(null|\d{1,3})/); return m ? m[1] === 'null' ? null : +m[1] : undefined;
  }
  async function hear(g, words) {
    if (!app || app.over || app.id !== g.id || !String(words || '').trim()) return false;
    const a = app, sum = await offerRead(words); if (app !== a || a.over) return false; const r = H.haggle(a, words, sum); tally.interviews++; a.note = r.why.join(', '); a.until = Math.max(a.until, gm() + 90);
    if (r.act === 'hired') { settle(g, a, r); await speak(g, a, r, words); return true; }
    if (r.act === 'walk' || r.act === 'away') { gone(g, r.act === 'walk' ? `${cap(g.id)} walks out of the interview.` : `${cap(g.id)} is sent away.`); await speak(g, a, r, words); return true; }
    showCard(); await speak(g, a, r, words); return true;
  }
  function settle(g, a, r) {
    const T = H.TRAITS[a.trait]; a.over = true; app = null; bye(a); nextAt = gm() + 80; tally.hired++;
    hire(g, a.kind, { wage: a.wage, level: T.level || 1, happy: (T.happy || 0) + (r.generous ? 6 : 0), loyal: T.loyal || 0, hp: T.hp || 0, job: { at: gm(), wage: a.wage, trait: a.trait, promised: a.promised, settled: {} } });
    api.narrator(`${cap(g.id)} the ${KINDS[a.kind].label} is hired for ${a.wage} gold a pay day. It turns out to be ${T.label}.${a.promised.length ? ` You promised: ${a.promised.map(p => H.PROMISES[p].label).join(', ')}.` : ''}`);
  }
  function gone(g, line, now = false) { const a = app; if (a) a.over = true; app = null; nextAt = gm() + 30; if (a && !now) bye(a, a.leaves || ''); else hideCard(); api.narrator(line); setTimeout(() => { if (byId(g.id) && !R.get(g.id)) { ctx.puff(g); api.despawn(g); } }, 6000); }
  function leaveNow(line) { const g = byId(app.id); if (!g) { app = null; return hideCard(); } api.say(g, line, true); if (!ctx.heroes().length) app.leaves = line; gone(g, `${cap(g.id)} goes back through the portal.`, ctx.heroes().length > 0); }
  // a slap (or a soaking) at an interview
  function slapped(g) {
    if (!app || app.id !== g.id) return false;
    if (--app.patience <= 0) leaveNow('I have had worse interviews, but not many. Good day.');
    else { app.ask = Math.max(app.floor, app.ask - 1); app.note = 'frightened'; app.turn = (app.turn || 0) + 1; app.says = `All right, all right! ${app.ask} gold.`; api.say(g, app.says, true); showCard(); }
    return true;
  }

  // ---- the interview card
  let card = null, byeT = 0;
  // the last word is read on the card too: it stays for that long, with nothing left on it to press (it went with the click on Hire, and the
  // answer was a bubble somewhere by the portal, 2026-12-20)
  function bye(a, text = '') {
    if (!card) return; a.bye = true; letGo(); if (!card.classList.contains('bye')) { const i = card.querySelector('input'); if (document.activeElement === i) { i.blur(); const eat = e => { e.stopImmediatePropagation(); e.preventDefault(); }; addEventListener('keydown', eat, true); setTimeout(() => removeEventListener('keydown', eat, true), 1500); } card.classList.add('bye'); }
    card.querySelector('.kSays').textContent = text || '…'; clearTimeout(byeT); byeT = setTimeout(() => { if (card?.classList.contains('bye')) hideCard(); }, text ? 3500 + text.length * 55 : 14000);
  }
  function showCard() {
    if (!app || app.over) return; const a = app, K0 = KINDS[a.kind];
    if (!card) {
      card = document.createElement('div'); card.id = 'kHire'; document.body.appendChild(card); document.documentElement.classList.add('k-hiring');
      card.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && e.target.tagName === 'INPUT') send(); }); card.addEventListener('keyup', e => e.stopPropagation()); hold();
      card.addEventListener('click', e => { const b = e.target.closest('[data-say]'); if (b) return say(b.dataset.say); if (e.target.closest('.kSend')) send(); else if (e.target.closest('.kLook')) ctx.look(byId(app?.id)); });
    }
    if (card.classList.contains('bye')) { clearTimeout(byeT); card.classList.remove('bye'); hold(); }
    const typed = card.querySelector('input')?.value || '', focus = !!card.querySelector('input:focus'), low = Math.max(1, Math.round(a.ask * .7));
    card.innerHTML = `<div class="kTop"><button type="button" class="kLook" title="Show me">${ICON[a.kind] || '👤'}</button><div><b>${esc(cap(a.id))}</b> <i>${esc(K0.label)}</i><br><small>wants <b class="kAsk">${a.ask} gold</b> a pay day · patience <span title="when it runs out, they walk out">${'●'.repeat(Math.max(0, a.patience))}${'○'.repeat(Math.max(0, 3 - a.patience))}</span></small></div></div>
<div class="kMid"><p class="kSays">${esc(a.says || '…')}</p>
<small class="kFacts">${[a.asked.truth ? `You found out: ${H.TRAITS[a.trait].label}` : '', a.asked.wish ? `Wants most: ${H.PROMISES[a.wish].label}` : '', a.promised.length ? `Promised: ${a.promised.map(p => H.PROMISES[p].label).join(', ')}` : '', a.note || ''].filter(Boolean).map(esc).join(' · ')}</small></div>
<div class="kBtns"><button type="button" class="go" data-say="You are hired">Hire for ${a.ask}</button><button type="button" data-say="I offer ${low} gold" ${low < a.ask ? '' : 'disabled'}>Offer ${low}</button><button type="button" data-say="Go away">Send away</button><button type="button" data-say="Why did you leave your last job?" ${a.asked.truth ? 'disabled' : ''}>Last job?</button><button type="button" class="two" data-say="What do you want most?" ${a.asked.wish ? 'disabled' : ''}>What do you want?</button></div>
<div class="kRow"><input type="text" maxlength="160" placeholder="or say anything: an offer, a question, a promise"><button type="button" class="kSend">Say</button></div>`;
    const i = card.querySelector('input'); i.value = typed; if (focus) i.focus();
    placeCard(); placing ||= setInterval(placeCard, 300);
  }
  // the player's hand is on the card (they clicked on it, or wrote in it) until they click somewhere else: then what they
  // type is for the applicant, wherever the focus went ("Two gold, and I swear..." opened the Mark tool and turned the
  // camera, 2026-12-20). A click on the box is a click on the box even when something lies over it
  let onCard = false;
  const inCard = e => { const r = card?.getBoundingClientRect(); return !!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
  function held1(e) { if (!card) return; onCard = inCard(e); const i = card.querySelector('input'), r = i?.getBoundingClientRect(); if (!r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    if (e.target !== i) console.info('[keeper] over the interview box:', e.target?.id || e.target?.className || e.target?.tagName);
    setTimeout(() => { const j = card?.querySelector('input'); if (j && document.activeElement !== j) j.focus(); }, 0); }
  function keys(e) { if (!card || !onCard || e.ctrlKey || e.metaKey || e.altKey) return; const a = document.activeElement; if (card.contains(a) && a.tagName === 'INPUT' || a && a !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    const i = card.querySelector('input'); if (!i) return; if (e.key.length === 1 && !(e.key === ' ' && a?.tagName === 'BUTTON')) { i.focus(); i.value += e.key; i.setSelectionRange(i.value.length, i.value.length); e.preventDefault(); e.stopImmediatePropagation(); } else if (e.key === 'Enter' && i.value.trim()) { e.preventDefault(); e.stopImmediatePropagation(); send(); } }
  let holding = false;
  function hold() { onCard = false; if (holding) return; holding = true; addEventListener('pointerdown', held1, true); addEventListener('keydown', keys, true); }
  function letGo() { if (!holding) return; holding = false; removeEventListener('pointerdown', held1, true); removeEventListener('keydown', keys, true); }
  function say(text) { const g = byId(app?.id); if (g) hear(g, text).catch(e => console.warn('[keeper] interview', e)); }
  function send() { const i = card?.querySelector('input'), t = i?.value.trim(); if (!t) return; i.value = ''; say(t); }
  // above the chat box and under the compass, whatever the chat box has grown to (it lay over the card's own buttons, 2026-12-19)
  function placeCard() {
    // (nothing on it moves under a hand: a click on Hire missed, and the applicant was gone, 2026-12-20)
    if (!card || innerWidth <= 760 || card.style.bottom && card.matches(':hover')) return; const d = document.getElementById('chatDock')?.getBoundingClientRect(), top = d?.height ? d.top : innerHeight, room = top - 8 - 152;
    const beside = room < 230 && d?.width; card.style.top = 'auto'; card.style.overflow = 'hidden';
    card.style.right = (beside ? innerWidth - d.left + 10 : 18) + 'px'; card.style.bottom = (beside ? 90 : innerHeight - top + 8) + 'px'; card.style.maxHeight = (beside ? innerHeight - 290 : room) + 'px';
  }
  let placing = 0;
  function hideCard() {
    clearInterval(placing); placing = 0;
    // (the card went while they were typing: the rest of the word must not press the world's keys; a "p" paused it)
    if (card?.querySelector('input:focus') || card && onCard && card.querySelector('input')?.value) { const eat = e => { e.stopImmediatePropagation(); e.preventDefault(); }; addEventListener('keydown', eat, true); setTimeout(() => removeEventListener('keydown', eat, true), 1500); }
    letGo(); card?.remove(); card = null; document.documentElement.classList.remove('k-hiring');
  }
  if (!document.getElementById('kHireCss')) { const s = document.createElement('style'); s.id = 'kHireCss'; s.textContent = `#kHire{position:fixed;right:18px;top:236px;z-index:38;width:min(360px,calc(100vw - 36px));box-sizing:border-box;padding:10px 12px;border-radius:14px;border:1px solid #9a7a44;background:linear-gradient(160deg,rgba(44,28,18,.97),rgba(21,13,9,.97));color:#f1e2c0;font:13px/1.4 system-ui;box-shadow:0 8px 30px #000a}
#kHire .kTop{display:flex;gap:10px;align-items:center}#kHire i{font-style:normal;opacity:.75}#kHire .kAsk{color:#ffcf6a}#kHire .kSays{margin:8px 0 4px;font:15px/1.4 Georgia,serif}#kHire .kFacts{display:block;opacity:.8;min-height:1.2em}
#kHire{display:flex;flex-direction:column;box-sizing:border-box}#kHire .kMid{flex:0 1 128px;min-height:0;overflow:auto}#kHire .kTop,#kHire .kRow{flex:0 0 auto}html.k-hiring #scenarioBanner,html.k-hiring #kCamHint{display:none!important}#kHire button{flex:0 0 auto;min-width:0;min-height:0;width:auto;padding:5px 9px;border-radius:8px;border:1px solid #9a7a44;background:#3a2818;color:#f3dca8;font:600 12px system-ui;cursor:pointer}#kHire .kLook{font-size:24px;width:44px;height:44px;padding:0;border-radius:50%}#kHire .go,#tfPickBar .kJobs .go{background:#7a3b1c}#kHire .kBtns{flex:0 0 auto;display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin:7px 0}#kHire .kBtns .two{grid-column:span 2}#kHire button:disabled{opacity:.4;cursor:default}#kHire .kRow{display:flex;gap:5px}#kHire input{flex:1 1 auto;width:auto;min-width:0;padding:6px 8px;border-radius:8px;border:1px solid #6b5432;background:#140d09;color:#f1e2c0;font:13px system-ui}
#kHire.bye .kBtns,#kHire.bye .kRow,#kHire.bye .kTop small{display:none}html.keeper-raid #kHire{display:none}#tfPickBar .kJobs{width:min(520px,calc(100vw - 460px));min-width:340px}#tfPickBar .kJobs .kp{height:54px;overflow:auto;align-items:flex-start}#tfPickBar .kJobs textarea{width:100%;box-sizing:border-box;resize:none;padding:7px 9px;border-radius:8px;border:1px solid #8a6f3e;background:#d9c79a;color:#3a2413;font:600 14px Georgia,serif}@media (max-width:760px){#kHire{top:110px}}`; document.head.appendChild(s); }

  // ---- afterwards: every game hour, promises kept please and broken ones rankle, and they say which
  function hour({ hungry, sleepless }) {
    if (!active) return; const last = R.lastPay(), rooms = { training: R.cells('training'), library: R.cells('library'), workshop: R.cells('workshop') };
    for (const c of R.list()) {
      const j = c.job; if (!j || c.leaving) continue; const g = byId(c.id), since = last && last.at > j.at;
      for (const s of H.settlePromises(j, { hours: (gm() - j.at) / 60, hungry: hungry.has(c.id), sleepless: sleepless.has(c.id), food: R.cells('hatchery') >= 9, bed: R.beds() >= R.count(), rooms, slapped: !!j.slapped, missedPay: since && last.how === 'missed', paid: since && last.how === 'paid', raid: !!j.raid })) {
        R.adjust(c.id, s.kept ? 8 : -18, s.kept ? `promised ${s.label}, and got it` : `promised ${s.label}, and it was a lie`); R.loyal(c.id, s.kept ? 8 : -12); tally[s.kept ? 'promisesKept' : 'promisesBroken']++; ctx.note?.(s.kept ? 'kept' : 'broken', { id: c.id, label: s.label });
        if (!s.kept) api.narrator(`${cap(c.id)} was promised ${s.label}, and has noticed.`);
        if (g) { ctx.badge(g, s.kept ? '🙂 promise kept' : '💔 promise broken'); ctx.say(g, s.kept ? `You promised me ${s.label}, and there it is. I had my doubts.` : `You promised me ${s.label}. I have it in writing, you know.`, `When you were hired your boss promised you ${s.label}. ${s.kept ? 'It was true. Say you are pleased, in one short sentence.' : 'It was a lie. Complain about exactly that in one short sentence.'}`); }
      }
    }
  }
  const job = id => R.get(id)?.job;
  return {
    start(v) { active = !!v; own = false; app = null; hideCard(); dropBoard(); nextAt = gm(); if (active) post(H.DEFAULT_NOTICE); },
    on: () => active, own: () => own, hiring: () => !!app && !app.over, tick, soon: () => { nextAt = Math.min(nextAt, gm()); }, is: g => !!app && !!g && app.id === g.id, hear, slapped, hour, panel,
    raid() { for (const c of R.list()) if (c.job) c.job.raid = true; }, slap: g => { const j = job(g.id); if (j) j.slapped = true; },
    card: g => { const j = job(g.id); return j?.promised?.length ? `When you were hired your boss promised you: ${j.promised.map(p => H.PROMISES[p].label + (j.settled[p] ? ` (${j.settled[p]})` : '')).join(', ')}.` : ''; },
    note: id => { const j = job(id); return j ? [H.TRAITS[j.trait]?.label, ...j.promised.map(p => `${j.settled[p] === 'broken' ? '💔' : j.settled[p] === 'kept' ? '✓' : '…'} ${H.PROMISES[p].label}`)].join(' · ') : ''; },
    data: () => ({ truths: [...truths], openings, notice, own, app: app && !app.over ? { ...app, left: app.until - gm() } : null }), load(x) { if (!active || !x?.notice) return; for (const t of x.truths || []) truths.add(t); openings.splice(0, 9, ...(x.openings || [])); notice = x.notice; own = !!x.own; app = null; hideCard(); nextAt = gm() + 10; drawBoard();
      // the one at the interview comes back with the same price, promises and patience (it was 10 gold, and 7 after a reload)
      if (x.app) setTimeout(() => back(x.app).catch(e => console.warn('[keeper] applicant', e)), 1500); },
    clear() { app = null; hideCard(); dropBoard(); active = false; }, state: () => ({ active, notice, app, nextAt, now: gm() }),
  };
}
