// keeper-enrol.js: Enrolment (2026-12-22; the rules are enrol-core.js). A hero left in lost property for a week of the shelf's time is not turned into a skeleton any more:
// they join the school, themselves, in an old pupil's coat. A card offers two coats, or to send them home; nobody has to write or choose anything, for
// after a while (or with "let them choose") the pupil takes one. What the coat brings is done by code (gold, health, a secret, no wages...); how loyal they start comes from how
// they were really kept. When a party from their old school breaks in, a friend calls them by their old name, and they answer: with a brain that acts by their own decision.
//   createEnrol(game) -> { due(id, p), tick(), saw(id, what, x) (what is done to a prisoner), waiting(), isOpen(), settle(coat), clear(), data(), load(x), row(c), stats() }
import { coatsFor, treated, toneOf, giftText, callChoice, CALL, coatPrompt, readCoat, callPrompt, readCall } from './enrol-core.js';
const CSS = `#kEnrol{position:fixed;left:50%;top:128px;transform:translateX(-50%);width:min(470px,94vw);box-sizing:border-box;z-index:60;background:#efe3c4;color:#2c2014;border:1px solid #8a6a3a;border-radius:8px;box-shadow:0 10px 34px rgba(0,0,0,.6);font:14px/1.35 Georgia,serif;padding:10px 12px}
#kEnrol .hd{display:flex;align-items:center;gap:8px}#kEnrol .hd b{flex:1;font-size:16px}#kEnrol p{margin:5px 0 8px}#kEnrol .coats{display:flex;gap:8px}#kEnrol button{border-radius:6px;border:1px solid #8a6a3a;background:#5a3c14;color:#ffe2a0;cursor:pointer;font:600 13px Georgia,serif;padding:6px 11px;width:auto;min-height:0;flex:0 0 auto}
#kEnrol .coats button{flex:1 1 0;text-align:left;background:#fff6dd;color:#2c2014;font-weight:400;padding:8px 10px;min-width:0}#kEnrol .coats button:hover{background:#ffe9b0}#kEnrol .coats small{display:block;opacity:.85;margin-top:2px}#kEnrol .ft{display:flex;gap:8px;margin-top:9px;align-items:center}#kEnrol .ft small{flex:1;opacity:.8}@media (max-width:480px){#kEnrol .coats{flex-direction:column}}`;
const WAIT = 180;   // game minutes until they choose for themselves
export function createEnrol(G) {
  const { api, R, KINDS, byId, called, title, prisoners, chamber, heroes, creatures, gm, pick, narrate, badge, mentor, slow, glide, posOf, dist, join, slip, letGo, deposit, secret, remember, say, strong, brainUsable, who, note, save, paused, daze, busy } = G;
  const kept = new Map(), used = []; let cur = null, card = null, called1 = false, calling = false; const stats = { enrolled: 0, model: 0, code: 0, went: 0, stayed: 0 };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), K = id => kept.get(id) || kept.set(id, { questions: 0, devices: [], kind: 0, mean: 0 }).get(id);
  function saw(id, what, x = {}) { const k = K(id); if (what === 'asked') { if (x.words) k.questions++; const t = toneOf(x.words || ''); if (t) k[t]++; if (x.device && k.devices.length < 12) k.devices.push(x.device); if (x.broke) k.broke = true; } if (what === 'promised') k.promised = true; }
  const close = () => { card?.remove(); card = null; };
  function due(id) {   // their time on the shelf is up: true once they are being seen to
    if (cur) return cur.id === id; if (heroes().length || busy?.()) return false; const g = byId(id); if (!g) return false;
    cur = { id, two: coatsFor(used), T: treated(kept.get(id)), at: gm() }; slow?.('somebody was never collected'); glide?.(posOf(g).x, posOf(g).z, 1200); open();
    mentor.say(`Nobody came to collect ${called(id)}. After a week, lost property belongs to the finder. We do not waste pupils: they may be enrolled. There are some old coats on the pegs. One of them will fit.`, { show: [posOf(g).x, posOf(g).z] }); return true;
  }
  function open() {
    if (card || !cur) return; if (!document.getElementById('kEnrolCss')) { const s = document.createElement('style'); s.id = 'kEnrolCss'; s.textContent = CSS; document.head.append(s); }
    const [a, b] = cur.two, coat = (c, i) => `<button type="button" data-coat="${i}"><b>${esc(c.was)}, ${c.year}</b><small>${esc(c.habit)}</small><small>🧥 ${esc(giftText(c.gift))}</small></button>`;
    card = document.createElement('div'); card.id = 'kEnrol'; card.innerHTML = `<div class="hd"><b>🎓 ${esc(called(cur.id))}: never collected</b></div><p>They ${esc(cur.T.facts.join('; '))}. Whose old coat do they get? A little of its last owner comes with it.</p><div class="coats">${coat(a, 0)}${coat(b, 1)}</div><div class="ft"><button type="button" data-do="self">Let them choose</button><button type="button" data-do="home">🚪 Send them home</button><small>No hurry: in a while they pick one.</small></div>`;
    card.onclick = e => { const t = e.target.closest('button'); if (!t) return; if (t.dataset.coat != null) settle(cur.two[+t.dataset.coat], 'player'); else if (t.dataset.do === 'home') { const g = byId(cur.id); cur = null; close(); if (g) letGo(g); } else choose(); };
    for (const t of ['keydown', 'keyup', 'pointerdown', 'wheel']) card.addEventListener(t, e => e.stopPropagation()); document.body.append(card);
  }
  async function ask(id, text, max) { const out = await Promise.race([W().tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: `You are ${title(byId(id))}. ${String(api.getBrainConfig(id)?.personality || '').slice(0, 260)} A comic dark fantasy for all ages.` }, { role: 'user', content: text }], max_tokens: max, temperature: .8, agentId: id, kind: 'enrol', thinking: false }), new Promise(r => setTimeout(() => r(null), 15000))]); return out?.choices?.[0]?.message?.content || ''; }
  const W = () => window;
  async function choose() {
    const c = cur; if (!c || c.busy) return; c.busy = true; close(); const g = byId(c.id); let r = null;
    if (g && strong()) { badge(g, '🧥 …'); try { r = readCoat(await ask(c.id, coatPrompt(called(c.id), c.T, c.two), 130), c.two); } catch (e) { console.warn('[keeper] enrol', e?.message || e); } }
    if (cur !== c) return; stats[r ? 'model' : 'code']++; settle(r?.coat || pick(c.two), 'self', r);
  }
  function settle(coat, by = 'player', own = null) {
    const c = cur; if (!c) return { fail: 'nobody is waiting' }; cur = null; close(); const g = byId(c.id), p = prisoners.get(c.id); if (!g || !p) return { fail: 'they are gone' };
    const old = called(c.id), T = c.T, up = coat.gift; prisoners.delete(c.id); kept.delete(c.id); used.push(coat.id); if (used.length > 10) used.shift();
    const free = api.freeCell(p.x, p.z, 2); const hp = KINDS.pupil.hp; api.setBrainConfig(g.id, { job: 'keeper_creature', hp, maxHp: hp, hostile: false, hostileTo: null, defeated: false, personality: `${old}, until last week of St Merrimoor's School for Heroes, now enrolled at the Academy of Malice because nobody collected them. Wears the old coat of ${coat.was} (${coat.year}), and since putting it on ${coat.habit}. Calls the apprentice "boss". ${T.mood === 'settled' ? 'Rather likes it here, and will not admit it.' : T.mood === 'homesick' ? 'Misses home, and says so at odd moments.' : 'Is counting the days, politely.'}` });
    join(g, 'pupil', { level: up.level ? 2 : 1, hp: up.hp || 0, happy: T.happy - R.rules.happyStart, loyal: T.loyal - R.rules.loyalStart });
    const cr = R.get(g.id); if (cr) { cr.was = old; cr.pupil = { coat: coat.was, habit: coat.habit, kept: T.facts.join('; '), mean: own?.mean || '', at: gm() }; if (up.wage === 0) cr.wage = 0; }
    let got = giftText(up); if (up.gold) deposit(up.gold); if (up.cheer) for (const o of creatures()) if (o !== g) R.adjust(o.id, up.cheer, `${old} cheered everybody up`); if (up.secret) { const f = secret(); got = f ? `the lining says that ${f}` : got; }
    stats.enrolled++; note('enrolled', { id: g.id, was: old, coat: coat.was }); remember('*', `${old} was never collected from lost property, and is now a pupil here, in ${coat.was}'s old coat.`); remember(g.id, `You were enrolled at the Academy of Malice, in the coat of ${coat.was} (${coat.year}).${own?.mean ? ` You privately mean to ${own.mean}.` : ''}`);
    badge(g, '🎓 enrolled'); narrate(`${old} is enrolled, in the coat of ${coat.was}, ${coat.year} (${got}).`);
    setTimeout(() => { if (byId(g.id) && R.get(g.id)) say(g, own?.say || coat.line, own?.say ? '' : `You have just put on the old school coat of ${coat.was}, who ${coat.habit}. Say one short, funny sentence aloud about what you find in the pocket: ${coat.pocket}.`); }, 1600);
    if (free) try { G.walk?.(g, free); } catch {} save(); return { id: g.id, coat: coat.id, by };
  }
  // a party from their old school: one of them calls a pupil by the old name, once a visit
  async function call(g, h) {
    calling = true; const c = R.get(g.id), old = c.was, friend = called(h.id); try {
      api.say(h, pick(CALL.friend(old)), true); badge(g, '!'); let r = null;
      if (strong()) try { r = readCall(await ask(g.id, callPrompt(old, title(g), { ...c.pupil, loyal: c.loyal, happy: c.happy, lately: c.lastPaid ? '' : 'You have not been paid yet.' }, friend), 90)); } catch (e) { console.warn('[keeper] enrol', e?.message || e); }
      await new Promise(q => setTimeout(q, 1800)); if (!byId(g.id) || !R.get(g.id) || g.defeated) return; const act = r?.act || callChoice(c);
      api.say(g, r?.say || pick(CALL[act](old)), true); stats[act === 'go' ? 'went' : 'stayed']++; note(act === 'go' ? 'wentHome' : 'stayedOn', { id: g.id, was: old });
      if (act === 'go') { R.remove(g.id); slip(g); narrate(`${old} has gone home with the heroes. The coat is back on its peg.`); remember('*', `${old} went home with friends from the old school.`); }
      else { R.loyal(g.id, 12); R.adjust(g.id, 4, 'chose to stay'); if (byId(h.id) && !h.defeated) { daze(h, 5000); badge(h, 'heartbroken'); } narrate(`${old} stays. ${friend} stands there and cannot believe it.`); }
      save();
    } finally { calling = false; }
  }
  function tick() {
    const H = heroes(); if (!H.length) { called1 = false; if (cur && !card && !cur.busy && !busy?.()) open(); if (cur && !cur.busy && gm() - cur.at > WAIT) choose(); if (cur && !byId(cur.id)) { cur = null; close(); } return; }
    if (card) close(); if (cur) cur.at = Math.max(cur.at, gm() - WAIT / 2);   // (a fight: the coats wait)
    if (called1 || calling || paused()) return;
    for (const g of creatures()) { const c = R.get(g.id); if (!c?.pupil || g.defeated) continue; const h = H.find(h => !h.defeated && !h._threat?.spec?.lord && dist(posOf(h), posOf(g)) < 6); if (h) { called1 = true; call(g, h).catch(e => { calling = false; console.warn('[keeper] enrol', e); }); return; } }
  }
  const row = c => c?.pupil ? `${c.pupil.coat}'s coat; ${c.loyal >= 55 ? 'settled in' : c.loyal >= 35 ? 'a little homesick' : 'counting the days'}` : '';
  return { due, tick, saw, settle: (i = 0) => settle(cur?.two[i]), choose, waiting: () => cur && { id: cur.id, coats: cur.two.map(c => c.id), facts: cur.T.facts, mood: cur.T.mood }, isOpen: () => !!card, clear: () => { cur = null; close(); }, row, stats: () => ({ ...stats }),
    data: () => ({ kept: [...kept], used: used.slice(), cur: cur && { id: cur.id, two: cur.two.map(c => c.id), at: cur.at } }), load: x => { cur = null; close(); kept.clear(); used.length = 0; for (const [k, v] of x?.kept || []) kept.set(k, v); used.push(...(x?.used || [])); } };
}
