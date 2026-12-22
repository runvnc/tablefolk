// keeper-envelope.js: the envelopes of pay day (2026-12-22; the rules are envelope-core.js). "Pay day: pay N gold" beside it pays the usual with
// one click, as ever. The card has a row for each of the staff: their gold (the wage, until it is changed), room for a note, and what they really did
// since the last pay day. Nobody is asked to write; an envelope left alone is the wage.
// With a brain that acts ('strong') each one with something unusual in it reads it and decides how to take it, and it goes into their
// memory (keeper-schemes.js remember): what they do about it is their own plan, made as all their plans are. Else the word rules say what the note is worth.
//   createEnvelopes(game) -> { open(), close(), isOpen(), any(), total(), tick(), known(c) (what they
//     know of it when talked to), clear(), stats(), hand(gives) }
import { clip, factsOf, deedText, readNote, settle, lineFor, caseOf, prompt, readReply, comparePrompt, readCompare, compareLines, pair } from './envelope-core.js';
const CSS = `#kPay{position:fixed;left:50%;top:120px;transform:translateX(-50%);width:min(500px,94vw);max-height:calc(100vh - 270px);display:flex;flex-direction:column;box-sizing:border-box;z-index:60;background:#efe3c4;color:#2c2014;border:1px solid #8a6a3a;border-radius:4px;box-shadow:0 10px 34px #000b;padding:12px 16px;font:14px/1.35 Georgia,serif}
#kPay .hd{display:flex;align-items:center;gap:8px;margin-bottom:6px}#kPay .hd b{flex:1;font-size:16px}#kPay .rows{overflow:auto;min-height:0}#kPay .r{border-top:1px solid #c9b382;padding:7px 0}#kPay .r .l{display:flex;align-items:center;gap:6px}#kPay .r .l b{flex:1;min-width:0}#kPay .r .l i{opacity:.75;font-weight:400}
#kPay .g{min-width:62px;text-align:center;font-weight:700}#kPay .g.more{color:#2c6a1e}#kPay .g.less{color:#a12a12}#kPay small{display:block;opacity:.8;margin:2px 0 4px}#kPay input{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #a98a55;border-radius:6px;background:#fffaf0;color:#2c2014;font:14px Georgia,serif}
#kPay button{width:auto;flex:0 0 auto;min-height:0;padding:5px 11px;border-radius:6px;border:1px solid #8a6a3a;background:#5a3c14;color:#ffe2a0;cursor:pointer;font:600 13px Georgia,serif}#kPay button:disabled{opacity:.5;cursor:default}#kPay .ft{display:flex;align-items:center;gap:10px;border-top:1px solid #c9b382;padding-top:9px}#kPay .ft small{flex:1;margin:0}`;
export function createEnvelopes(G) {
  const { api, R, KINDS, byId, called, creatures, heroes, pay, say, strong, remember, badge, note, save, paused, brainUsable } = G, W = window;
  let card = null, draft = new Map(), seq = 0, n = 0, stats = { handed: 0, notes: 0, model: 0, code: 0, compared: '' };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ids = () => (R.pending()?.ids || []).filter(id => R.get(id) && byId(id)), goldOf = id => draft.get(id)?.gold ?? R.wageOf(id), odd = id => { const d = draft.get(id); return !!d && (!!clip(d.note, 200) || d.gold != null && d.gold !== R.wageOf(id)); };
  const gives = () => Object.fromEntries(ids().filter(odd).map(id => [id, { gold: goldOf(id), note: clip(draft.get(id).note, 200) }]));
  const isOpen = () => !!card, any = () => draft.n === R.pending()?.n && ids().some(odd), total = () => any() ? R.totalOf(gives()) : R.pending()?.owed || 0;
  function close() { card?.remove(); card = null; }
  function open() {
    if (card) return close(); const p = R.pending(); if (!p || !ids().length) return;
    if (!document.getElementById('kPayCss')) { const c = document.createElement('style'); c.id = 'kPayCss'; c.textContent = CSS; document.head.append(c); }
    if (draft.n !== p.n) { draft = new Map(); draft.n = p.n; }
    card = document.createElement('div'); card.id = 'kPay';
    card.innerHTML = `<div class="hd"><b>✉ Pay day: the envelopes</b><button type="button" class="x" title="Leave them for now">✕</button></div><div class="rows">${ids().map(id => { const c = R.get(id); return `<div class="r" data-id="${esc(id)}"><div class="l"><b>${esc(called(id))} <i>${esc(KINDS[c.kind].label)}, wage ${R.wageOf(id)}</i></b><button type="button" class="dn" title="Less">−</button><span class="g"></span><button type="button" class="up" title="More">+</button></div><small>Since the last pay day: ${esc(factsOf(c) || 'nothing anybody wrote down')}.</small><input maxlength="200" placeholder="A note, if you like" value="${esc(draft.get(id)?.note || '')}"></div>`; }).join('')}</div><div class="ft"><small>Whatever you leave alone is the usual: their wage, and no note.</small><button type="button" class="ok"></button></div>`;
    card.querySelector('.x').onclick = close; card.querySelector('.ok').onclick = () => hand();
    const inputs = [...card.querySelectorAll('input')];
    for (const r of card.querySelectorAll('.r')) {
      const id = r.dataset.id, d = () => draft.get(id) || draft.set(id, { note: '' }).get(id), step = k => { const w = R.wageOf(id); d().gold = Math.max(0, Math.min(Math.max(10, w * 4), goldOf(id) + k)); show(); }, i = r.querySelector('input');
      r.querySelector('.dn').onclick = () => step(-1); r.querySelector('.up').onclick = () => step(1); i.oninput = () => { d().note = i.value; };
      i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { const nx = inputs[inputs.indexOf(i) + 1]; nx ? nx.focus() : card.querySelector('.ok').focus(); e.preventDefault(); } else if (e.key === 'Escape') close(); });
    }
    document.body.append(card); show();
  }
  function show() {
    if (!card) return; for (const r of card.querySelectorAll('.r')) { const id = r.dataset.id, g = goldOf(id), w = R.wageOf(id), e = r.querySelector('.g'); e.textContent = `${g} gold`; e.className = 'g' + (g > w ? ' more' : g < w ? ' less' : ''); r.querySelector('.dn').disabled = g <= 0; }
    const p = R.pending(), t = R.totalOf(gives()), have = Math.floor(api.resource('gold')), b = card.querySelector('.ok'); b.textContent = `Hand them out: ${t} gold`; b.disabled = have < t; b.title = have < t ? `You have ${have} gold` : p?.back ? `${p.back} of it is what you still owed` : '';
  }
  // each second: the visitors do not wait for the post; somebody died or left; the gold changes
  function tick() { if (!card) return; if (heroes().length || !R.pending()) return close(); const have = [...card.querySelectorAll('.r')].map(r => r.dataset.id); if (have.join() !== ids().join()) { close(); open(); } else show(); }

  // ---------------------------------------------------------------- handed out
  function hand(given = gives()) {
    const p = R.pending(); if (!p) return { fail: 'no wages owed' };
    const staff = ids().map(id => ({ id, deeds: (R.get(id).deeds || []).slice() })), list = staff.map(s => { const g = given[s.id], wage = R.wageOf(s.id), note1 = clip(g?.note, 200), r = readNote(note1, s, staff); return { id: s.id, name: called(s.id), kind: KINDS[R.get(s.id).kind].label, facts: factsOf(R.get(s.id)), e: { gold: g?.gold ?? wage, wage, note: note1, how: r.how, whose: r.whose, deed: r.deed && deedText(r.deed), n: p.n }, thank: r.how === 'true' ? r.deed : null }; });
    const free = strong(), worth = Object.fromEntries(list.filter(q => q.e.note || q.e.gold !== q.e.wage).map(q => [q.id, { gold: q.e.gold, worth: free ? 0 : settle(q.e.how).worth }]));
    const some = Object.keys(worth).length > 0, r = pay(some ? worth : null); if (r?.fail) return r; close(); draft = new Map();
    if (!some) return r;
    for (const q of list) { const c = R.get(q.id); if (!c) continue; if (q.thank) q.thank.thanked = true; c.env = { ...q.e, at: p.at }; }
    stats.handed++; stats.notes += list.filter(q => q.e.note).length; const best = list.filter(q => q.e.note).sort((a, b) => b.e.note.length - a.e.note.length)[0]; if (best) note('envelope', { id: best.id, text: best.e.note, gold: best.e.gold, wage: best.e.wage });
    read(list, free).catch(e => console.warn('[keeper] envelopes', e)); return r;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function ask(text, who, max) { const out = await W.tablefolkLLM.chat.completions.create({ messages: [{ role: 'system', content: G.who(byId(who)) + ' Comic, PG-13.' }, { role: 'user', content: text }], max_tokens: max, temperature: .8, agentId: who, kind: 'envelope', thinking: false }); return W.TablefolkSchemes?.parse?.(String(out?.choices?.[0]?.message?.content || '')); }
  async function read(list, free) {
    const my = ++seq, on = () => my === seq && !heroes().length, here = q => { const g = byId(q.id); return g && !g.defeated && R.get(q.id) ? g : null; };
    const wait = async ms => { const t = performance.now() + ms; do await sleep(250); while (my === seq && (performance.now() < t || paused())); };
    // whoever has something to read opens it first; four are heard, all of them feel it
    const unusual = list.filter(q => q.e.note || q.e.gold !== q.e.wage).sort((a, b) => !!b.e.note - !!a.e.note || Math.abs(b.e.gold - b.e.wage) - Math.abs(a.e.gold - a.e.wage)); let heard = 0;
    for (const q of unusual) {
      if (my !== seq) return; let g = here(q); if (!g) continue; const loud = heard < 4 && on(); let got = null;
      if (free && brainUsable() && on()) { try { badge(g, '✉'); got = readReply(await ask(prompt({ e: q.e, facts: q.facts, others: list.filter(o => o !== q).slice(0, 7).map(o => ({ name: o.name, facts: o.facts })) }), q.id, 170)); } catch (e) { console.warn('[keeper] envelope', e?.message || e); } if (my !== seq) return; }
      g = here(q); if (!g) continue; const feel = got ? got.feel : settle(q.e.how).feel; stats[got ? 'model' : 'code']++;
      if (feel) R.adjust(q.id, feel, 'what was in the pay envelope'); if (got && Math.abs(feel) > 4) R.loyal(q.id, Math.round(feel / 3));
      let text = got?.say; if (!text && loud) { const line = lineFor(caseOf(q.e), { note: q.e.note, deed: q.e.deed || 'did it', whose: q.e.whose ? called(q.e.whose) : 'somebody else', gold: q.e.gold, wage: q.e.wage }, n++);
        text = (await say(g, line, `You open your pay envelope: ${q.e.gold} gold (your wage is ${q.e.wage})${q.e.note ? ` and a note from the boss: "${q.e.note.replace(/"/g, "'")}". ${({ true: `It is true: you ${q.e.deed}.`, again: 'You were thanked for that before.', other: `But that was ${q.e.whose ? called(q.e.whose) : 'somebody else'}, not you, and you are cross.`, untrue: 'But you never did that.', mean: 'It is not a kind note.', kind: 'It is kind, and says nothing in particular.' })[q.e.how] || ''}` : '.'} Say to the others in the room, aloud, what you think of it: one short funny sentence of speech, "I" and "the boss", no story of what you do with the paper.`, loud)).text; if (my !== seq) return; }
      else if (text && loud) await say(g, text);
      q.said = text || ''; const c = R.get(q.id); if (c) c.env = { ...q.e, said: q.said, then: got?.then || '', feel };
      remember(q.id, `On pay day your envelope from the boss held ${q.e.gold} gold (your wage is ${q.e.wage})${q.e.note ? ` and a note: "${clip(q.e.note, 140)}"` : ''}.${got?.then ? ` It gave you a mind to ${got.then.replace(/^to /i, '').replace(/\.$/, '')}.` : ''}`);
      if (loud && text) { heard++; await wait(3800); }
    }
    save(); const two = pair(list); if (!two || !on() || !here(two[0]) || !here(two[1])) return; await wait(2500); if (!on()) return;
    let c = null; if (free && brainUsable()) { try { c = readCompare(await ask(comparePrompt(...two), two[0].id, 260), ...two); } catch (e) { console.warn('[keeper] envelopes', e?.message || e); } } stats.compared = c ? 'model' : 'code'; c ||= compareLines(...two); if (!on()) return;
    // (the wrong one was thanked: whose it was takes it badly, once)
    for (const q of two) if (here(q) && c.feel[q.id]) R.adjust(q.id, c.feel[q.id], 'comparing envelopes'); for (const q of two) if (here(q)) { const o = two.find(x => x !== q); remember(q.id, `${o.name} showed you their pay envelope: ${o.e.gold} gold (their wage is ${o.e.wage})${o.e.note ? ` and a note from the boss: "${clip(o.e.note, 120)}"` : ', and no note'}.`); }
    for (const l of c.lines) { const g = byId(l.id); if (!on() || !g || g.defeated) return; await say(g, l.say); await wait(3400); } save();
  }
  // when they are talked to: what was in the last one
  // (asked about it: the same at the very end of what a small brain reads, after the words it answers. In the middle of its card a 2B model passed over it: half the
  // wage was "more gold, more fun", and the note "nothing specific", 2026-12-22)
  const ASKS = /\b(?:note|envelopes?|letter|pay|paid|wages?|gold (?:i|we) gave|(?:i|we) wrote|bonus)\b/i, asked = new Map(), hear = (id, text) => { if (ASKS.test(String(text))) asked.set(id, performance.now()); else asked.delete(id); };
  const reminder = c => { const e = c?.env; if (!e || c.lastPaid == null || !(performance.now() - (asked.get(c.id) || -1e9) < 25000)) return ''; const q = t => clip(t, 160).replace(/["“”]/g, "'"), r = e.gold / Math.max(1, e.wage);
    return `!The boss asks about your last pay envelope. True: it held ${e.gold} gold; your wage is ${e.wage}${r === 0 ? ', so you got NOTHING' : r < 1 ? `, so you got ${e.wage - e.gold} gold TOO LITTLE` : r > 1 ? `, so you got ${e.gold - e.wage} gold more than your wage` : ', so it was your full wage'}. ${e.note ? `The boss's note in it said: "${q(e.note)}"${e.how === 'other' && e.whose ? ` (but that was ${called(e.whose)}, not you)` : ''}.` : 'There was no note in it.'} Answer from this.`; };
  const known = c => c?.env && c.lastPaid != null ? `Your last pay envelope held ${c.env.gold} gold (your wage was ${c.env.wage})${c.env.note ? ` and a note from the boss: "${clip(c.env.note, 160).replace(/["“”]/g, "'")}"` : ''}.${c.env.said ? ` You said of it: "${clip(c.env.said, 120).replace(/["“”]/g, "'")}"` : ''}` : '';
  const clear = () => { seq++; close(); draft = new Map(); stats = { handed: 0, notes: 0, model: 0, code: 0, compared: '' }; };
  return { open, close, isOpen, any, total, tick, hand, known, reminder, hear, clear, stats: () => ({ ...stats }) };
}
