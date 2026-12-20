/* menus.js -- the game's JRPG-style menus, on @tablefolk/menus (libs/menus:
 * the matching and the menu box); this file wires them into the game.
 *
 * A menu (in a scenario: a character's "menu", or the scenario's "menus" by
 * id; or from code):
 *   { id: 'smith', title: 'Brakka', text: 'What do you need?',
 *     items: [ { id: 'buy',  label: 'Buy a sword (30 gold)', say: 'I would like to buy a sword.' },
 *              { id: 'ask',  label: 'Ask about the wolves', keywords: ['wolf', 'wolves'] },
 *              { id: 'more', label: 'Something else…', menu: 'smith-more' },
 *              { id: 'hit',  label: 'Attack!', do: '/attack brakka' },
 *              { id: 'bye',  label: 'Leave' } ],
 *     other: true }
 *   item.say    what the player says to the character when it is picked
 *               (default: the label, unless the item has do or menu)
 *   item.do     a player command instead (/attack, /wield, /cast...: combat.js, skills.js)
 *   item.menu   open another menu (an id, or a menu object) after it
 *   item.keywords  words that pick it outright when typed or said
 *   item.id 'bye' / 'leave' / 'close' with nothing else: just closes
 *   menu.other  true: words that fit no choice go to the character as
 *               ordinary chat (and the menu closes); false (default): the
 *               menu says it did not understand and stays open
 *
 * Scripted choices (no model needed; story.js has the flags and conditions):
 *   item.if        shown only when it holds: "world.cat_found", "player has
 *                  lost cat", "player.gold >= 10", "not world.paid", "... and ..."
 *   item.take      the player hands the character this item (shown only when
 *                  the player carries it)
 *   item.set       world flags: { "cat_found": true, "favours": "+1" }
 *   item.reply     what the character says back (a scripted line)
 *   item.act       command lines the character runs: "give(rusty key)",
 *                  "sell(\"bread\", 3)", "walk(well)", "emote(dance)" (a string or a list)
 *   item.workflow  starts one of the scenario's workflows on the character
 *                  (story.js, @tablefolk/script), run until it waits (also "start");
 *                  item.give: the character hands the player an item; item.stop: ends its workflow
 *   With reply/act/set/take/workflow the choice is scripted: the player's
 *   line (item.say) is shown but the model is not asked; without them it is
 *   sent to the character as before. Order: take, set, say, reply, act,
 *   workflow, then the next menu. Texts take {{player}}, {{me}},
 *   {{world.flag}}, {{player.gold}}.
 *   A character's "menu" can be a list, the first that holds is used:
 *   [ { "if": "world.cat_found", "menu": "pell-grateful" }, { "menu": "pell" } ]
 *
 * Matching (libs/menus match()): a number, the label or a keyword, shared
 * words, meaning (EmbeddingGemma, embed.js) when its best choice is clear,
 * then the characters' model asked to pick a number (greedy) when loaded.
 *
 *   window.tablefolkMenu = {
 *     open(menu, { agentId })  show it (a menu object or a scenario menu id);
 *                              resolves { item, how, text } when one is chosen,
 *                              { other: true, text } for words that fit none, null when closed
 *     close(), active          the open menu (or null)
 *     match(menu, text)        -> { item, by, score } | { none: true, by }
 *     pick(question, options, { context }) -> { index, by } | null: the
 *                              characters' model chooses one (index -1: none)
 *     offer(text)              the chat box's words while a menu is open:
 *                              true when the menu took them (world-integration.js)
 *   }
 * Each choice also fires 'tablefolk-menu' on window: { menu, item, agentId, how, text }.
 */
import { match as libMatch, modelChooser, createMenuBox } from '../libs/menus/index.js';

const $ = id => document.getElementById(id);
const log = (...a) => console.info('[menu]', ...a);

// a scenario's menus by id; a list: the first whose "if" holds; choices whose
// "if" fails (or that take what the player lacks) are left out
// (@tablefolk/script pickMenu / visibleMenu through story.js)
const scnMenus = () => (window.tablefolkScenario?.here?.() || window.tablefolkScenario?.active?.scn)?.menus || {};   // a section's menus over the world's
const S = () => window.tablefolkStory;
function resolve(menu, me = null) {
  if (!S()) return typeof menu === 'string' ? (scnMenus()[menu] && { id: menu, ...scnMenus()[menu] }) : menu;
  return S().visibleMenu(S().pickMenu(menu, me), me);
}
const scripted = i => i.reply != null || i.act != null || i.set != null || i.take != null || i.workflow != null || i.start != null || i.give != null || i.stop != null;

// the characters' model, when it is loaded
const brainReady = () => /ready/i.test($('brainStatus')?.textContent || '') && !!window.tablefolkLLM && window.tablefolkBrainInfo?.()?.engine !== 'none';
const modelPick = modelChooser(async (messages, { maxTokens, temperature }) => {
  const r = await window.tablefolkLLM.chat.completions.create({ messages, max_tokens: maxTokens, temperature, agentId: 'menu', priority: 2 });   // (the player waits on it: ahead of the village's calls)
  return r?.choices?.[0]?.message?.content || '';
}, { log });
const pick = (question, options, opts) => brainReady() ? modelPick(question, options, opts) : Promise.resolve(null);
// EmbeddingGemma (embed.js), when it is loaded
const embed = (q, texts) => window.tablefolkEmbed?.state === 'ready' ? window.tablefolkEmbed.similar(q, texts) : null;
const matchOptions = () => ({ embed, choose: pick });

// talk to the menu's character, or run a player command, as the chat box does
let bypass = false;
function sendLine(line) {
  const input = $('chatInput'), send = $('chatSend'); if (!input || !send) return;
  input.value = line; bypass = true;
  try { send.click(); } finally { bypass = false; }
}
const fire = detail => { try { window.dispatchEvent(new CustomEvent('tablefolk-menu', { detail })); } catch {} };

// A menu can open, or a box lose the keys, in the middle of a sentence: for a moment after a key in the chat box (and while
// a draft stands in it) letters, numbers, space and Enter are the sentence's, not choices (QA 2026-12-19: Enter gave a crate away).
let typedAt = -1e9, digit = null;
// letters typed over the menu with no box open ("We" of "We soak every house": both are keys of a game): the space after them is
// no choice (QA 2026-12-20: it chose the line that was lit, and the village went to fight a dragon)
let bare = '', bareAt = -1e9;
addEventListener('keydown', e => { if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key?.length !== 1 || e.key === ' ') return; const on = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || ''), t = e.timeStamp; bare = !on && /\p{L}/u.test(e.key) ? (t - bareAt < 700 ? bare : '') + e.key : ''; bareAt = t; }, true);
addEventListener('keydown', e => { if (document.activeElement?.id === 'chatInput' && (e.key.length === 1 || e.key === 'Backspace')) typedAt = performance.now(); }, true);
function sentence(e) {
  const c = $('chatInput'); if (!c || c.offsetParent === null || e.ctrlKey || e.metaKey || e.altKey) return false;
  // In a menu whose game reads typed words itself (take), a number waits a moment: "18:25 Rusk drops a tray" begins like a choice.
  if (digit) {
    const d = digit; clearTimeout(d.t); digit = null;
    if (box.active === d.menu && e.key.length === 1 && e.key !== ' ') { c.value = d.key; c.focus(); c.setSelectionRange?.(1, 1); typedAt = performance.now(); e.stopImmediatePropagation(); return true; }   // (and this character lands after it)
    if (box.active === d.menu && e.key !== 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); box.choose(+d.key - 1, 'key'); return true; }
  }
  if (typeof box.active?.take === 'function' && /^[1-9]$/.test(e.key) && !e.repeat && !c.value.trim() && performance.now() - typedAt > 1200 && +e.key <= box.active.items.length) {
    const menu = box.active, key = e.key; e.preventDefault(); e.stopImmediatePropagation();
    digit = { key, menu, t: setTimeout(() => { digit = null; if (box.active === menu) box.choose(+key - 1, 'key'); }, 380) }; return true;
  }
  if (e.key === ' ' && bare && e.timeStamp - bareAt < 700) {
    if (bare.length < 2) { e.preventDefault(); return true; }   // ("a dragon", or a step and then a space: no choice; whoever counts letters sees it too)
    e.stopImmediatePropagation();
    c.value = bare; c.focus(); c.setSelectionRange?.(bare.length, bare.length); bare = ''; typedAt = performance.now(); return true;   // (the space lands after it)
  }
  const draft = !!c.value.trim(); if (!draft && performance.now() - typedAt > 1200) return false;
  if (e.key.length === 1) { c.focus(); typedAt = performance.now(); e.stopImmediatePropagation(); return true; }   // (the character lands in the box)
  if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); if (draft) c.focus(); return true; }
  return false;
}

// Somebody is writing: a box that wants to open waits until the sentence is said or dropped, and words begun before it stood there
// (or in the moment it appeared: nobody has read it yet) are never its answer (QA 2026-12-20: a sentence to somebody else made a
// choice the player had not seen).
let begunAt = 0, begunAs = '', shownAt = -1e9, waitingMenu = null; const READ = 700;
const draft = () => { const c = $('chatInput'); return !!c && c.offsetParent !== null && !!c.value.trim() && !c.value.startsWith('/'); };
addEventListener('input', e => { if (e.target?.id !== 'chatInput') return; const v = e.target.value; if (!v.trim()) begunAt = 0; else if (!begunAt || v.trim().length < 2 || !v.startsWith(begunAs.slice(0, 2))) begunAt = performance.now(); begunAs = v; }, true);
addEventListener('tablefolk-player-chat', () => { begunAt = 0; });
const writing = () => draft() && (document.activeElement?.id === 'chatInput' || performance.now() - typedAt < 8000) || performance.now() - typedAt < 600 && document.activeElement?.id === 'chatInput';
const cancelWaiting = () => { const w = waitingMenu; waitingMenu = null; if (w) { clearInterval(w.t); w.done(null); } };
function whenQuiet(show) {
  cancelWaiting(); if (!writing()) return show();
  return new Promise(done => { const w = waitingMenu = { done, t: setInterval(() => { if (waitingMenu !== w || writing()) return; clearInterval(w.t); waitingMenu = null; Promise.resolve(show()).then(done); }, 120) }; });
}

const box = createMenuBox({
  hold: sentence,
  styles: true, log, matchOptions,
  onOpen: (menu) => { shownAt = performance.now(); window.tablefolkDiag?.note?.('menu', `opened ${menu.id || menu.title || 'a menu'} (${menu.items.length} choices)`); },
  onChoose(item, { menu, how, text, agentId, flow }) {
    fire({ menu, item, agentId, how, text });
    window.tablefolkDiag?.note?.('menu', `${menu.id || 'menu'}: ${item.id} (${how}${text ? ': "' + String(text).slice(0, 60) + '"' : ''})`);
    // a workflow's menu step: the workflow does the choice's actions and branches
    if (flow) return;
    perform(item, agentId).catch(e => console.warn('[menu] choice failed', e));
  },
  onOther(text, menu, { agentId, flow }) {
    fire({ menu, item: null, agentId, how: 'other', text });
    if (!flow) sendLine((agentId ? '@' + agentId + ' ' : '') + text);
  },
});

// what a choice does (the order is in the header; @tablefolk/script perform)
async function perform(item, agentId) {
  const leaving = /^(bye|leave|close|exit|goodbye)$/i.test(item.id) && !item.say && !item.do && !item.menu && !scripted(item);
  if (item.do && typeof item.do === 'string') sendLine(String(item.do));
  else if (scripted(item) && S()) {
    const r = await S().perform(item, agentId);
    if (r?.ok === false && r.missing) { window.tablefolkToast?.(`you don't have ${r.missing}`, { type: 'error' }); return; }
    if (r?.started && agentId) await window.tablefolkWorkflows?.drive(agentId);
  }
  else if (!leaving && (item.say || !item.menu)) sendLine((agentId ? '@' + agentId + ' ' : '') + (item.say || item.label));
  if (item.menu) setTimeout(() => open(item.menu, { agentId }), 50);
}

// opts.flow: a workflow's menu step (story.js): the workflow does the rest.
// Otherwise a menu on a character in the middle of a workflow pauses it: the
// menu's words are not heard by it, and it goes on after the menu closes.
function open(menuIn, opts = {}) {
  const menu = resolve(menuIn, opts.agentId || null);
  if (!menu || !menu.items?.length) { console.warn('[menu] no such menu (or no choice shows)', menuIn); return Promise.resolve(null); }
  const agentId = opts.agentId || menu.agentId || null, WF = window.tablefolkWorkflows;
  // a workflow's menu: words that fit no choice go back to it (its "other" step, or it asks again)
  const shown = whenQuiet(() => box.open(opts.flow ? { ...menu, other: true } : menu, { agentId, title: agentId || '', flow: !!opts.flow }));
  if (opts.flow || !agentId || !WF?.active(agentId)) return shown;
  WF.pause(agentId);
  const W = window.tablefolk, heard = (W.getBrainConfig(agentId).pendingChat || []).length;
  return shown.then(async r => {
    // the choice's actions start first (onChoose), then what the menu said is dropped
    await new Promise(res => setTimeout(res, 50));
    const cfg = W.getBrainConfig(agentId); if (cfg.pendingChat?.length > heard) W.setBrainConfig(agentId, { pendingChat: cfg.pendingChat.slice(0, heard) });
    WF.resume(agentId);
    return r;
  });
}

window.tablefolkMenu = {
  open, close: () => { cancelWaiting(); box.close(); }, pick,
  match: (menu, text) => libMatch(resolve(menu), text, { log, ...matchOptions() }),
  resolve, perform,
  // menu.take(text): a game that reads typed words itself gets them first, and returns true when it has them
  offer: text => { const early = begunAt && begunAt < shownAt + READ; begunAt = 0; return offer(text, early && !box.active?.items.some(i => plainWords(i.label) === plainWords(text) || /^\s*\d\s*$/.test(text))); },
  get active() { return bypass ? null : box.active; },
};
const plainWords = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// (early: the sentence goes to whom it was meant for, and the question still stands)
function offer(text, early) { return bypass ? Promise.resolve(false) : early ? (sendLine(text), Promise.resolve(true)) : typeof box.active?.take === 'function' && box.active.take(text) ? Promise.resolve(true) : box.offer(text); }
