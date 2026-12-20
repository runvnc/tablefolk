// sentence-keys.js -- is this hand playing, or writing?
// A letter by itself is a key of the game: W A S D walk, M marks, C turns the camera. Letters that come one after another,
// each let go at once, are a sentence, and belong in the chat box whether or not the cursor is in it. Two first-time players
// lost what they had typed (2026-12-19: "Right you lazy lizards, who are you..." moved the camera and opened a panel;
// "Rusk, Hodge is lighting the forge..." let an hour go by).
// So a letter that is a shortcut waits WAIT ms: alone, it does what it always did; with others after it, the sentence goes to
// the chat box from its first letter, and no shortcut runs. W A S D never wait. A world with rules of its own for its keys
// (packages/dragon-midnight) sets window.tablefolkOwnLetters and uses createRun itself.
export const GAP = 420, TAP = 230, WAIT = 300;   // ms between two letters of a sentence; a letter of a sentence is held no longer; what a shortcut waits
const WALKS = /^[wasd]$/;

// No page in createRun (Node tests: packages/dragon-midnight/core-test.mjs). game: the letters that are played by the dozen.
// shy: one other letter and then a walking key is still a game (M, then off you walk): wait for a third.
export function createRun({ game = /^[wasde]$/, shy = false } = {}) {
  let run = [], at = -1e9;                   // [{ c, k, down, up }]
  const fresh = (t, gap = GAP) => { if (t - at > gap) run = []; };
  return {
    // a key goes down -> the text a sentence has had so far (this key not in it) when it is one, or null
    down(c, t, { talking = false } = {}) {
      fresh(t, talking ? GAP * 2 : GAP); const k = c.toLowerCase(); run = run.filter(x => !(WALKS.test(x.k) && (x.up ?? t) - x.down > TAP));
      if (c === ' ' && !run.length) return null;                    // (a space begins nothing)
      run.push({ c, k, down: t, up: null }); at = t;
      const mine = x => /[a-z]/.test(x.k) && !game.test(x.k), own = run.filter(mine).length, text = run.slice(0, -1).map(x => x.c).join('');
      if (own && (shy ? own > 1 || run.length > 2 || run.length > 1 && mine(run.at(-1)) : run.length > 1 || talking)) return text;   // a letter the game has no use for, and another by it (or somebody waiting for an answer)
      if (run.length > 3 && run.some(x => !WALKS.test(x.k)) && new Set(run.map(x => x.k)).size > 2) return text;   // "we ate", "tea at"
      return null;
    },
    up(c, t) { const x = run.findLast(x => x.k === c.toLowerCase() && x.up == null); if (x) x.up = t; },
    // was this key one of several in a row?
    alone(t) { fresh(t); return run.length < 2; },
    clear() { run = []; at = -1e9; },
    get text() { return run.map(x => x.c).join(''); },
  };
}

if (typeof window !== 'undefined' && !window.tablefolkSentenceKeys) {
  window.tablefolkSentenceKeys = true;
  const run = createRun({ shy: true }), replayed = new WeakSet(); let held = [], timer = 0;   // held: shortcuts that wait to be alone
  const box = () => document.getElementById('chatInput');
  // the chat box is there to be typed in: shown, enabled, and nothing lies over it
  const open = b => { if (!b || b.disabled || b.readOnly || !b.offsetParent) return false; const r = b.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return top === b || b.contains(top); };
  const writing = t => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '') || t.isContentEditable);
  const again = (type, e, to) => { const x = new KeyboardEvent(type, { key: e.key, code: e.code, shiftKey: e.shiftKey, bubbles: true, cancelable: true, composed: true }); replayed.add(x); (to?.isConnected ? to : document.body).dispatchEvent(x); };
  const play = () => { clearTimeout(timer); const l = held; held = []; run.clear();   // (played: what comes next is not of one piece with it)
    if (writing(document.activeElement)) return; for (const h of l) { again('keydown', h.e, h.to); if (h.up) again('keyup', h.e, h.to); } };
  // a busy frame can hold the next letters back for longer than WAIT: when the time is up, let what has been typed arrive first
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { timer = setTimeout(play, 50); }, WAIT); };
  const eat = e => { e.preventDefault(); e.stopImmediatePropagation(); };
  addEventListener('keydown', e => {
    if (replayed.has(e) || window.tablefolkOwnLetters || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.key?.length !== 1) return;
    if (writing(document.activeElement) || writing(e.target) || document.activeElement?.closest?.('#mapEditor,.map-editor,dialog')) { run.clear(); return; }
    if (!window.tablefolkScenario?.active || !/[\p{L}\d ',.!?]/u.test(e.key)) return;
    const k = e.key.toLowerCase(); if (e.repeat) { if (held.some(h => h.e.key.toLowerCase() === k)) eat(e); return; }
    const b = box(); if (!open(b)) { run.clear(); return; }
    let said = run.down(e.key, e.timeStamp);
    if (said == null && k === ' ' && window.tablefolkMenu?.active && run.text.trim().length > 1) said = run.text.slice(0, -1);   // "we dig here" over a menu: the space is no choice
    if (said != null) { eat(e); clearTimeout(timer); held = []; run.clear(); b.focus(); b.value = (b.value ? b.value.replace(/\s*$/, ' ') : '') + said + e.key; b.setSelectionRange?.(b.value.length, b.value.length); b.dispatchEvent(new Event('input', { bubbles: true })); return; }
    if (WALKS.test(k) && held.length) arm();
    if (WALKS.test(k) || k === ' ' && !held.length || /[\d',.!?]/.test(k) && !held.length) return;   // walking never waits
    eat(e); held.push({ e, to: e.target, up: false }); arm();
  }, true);
  addEventListener('keyup', e => {
    if (replayed.has(e) || e.key?.length !== 1) return; run.up(e.key, e.timeStamp);
    const h = held.find(h => !h.up && h.e.key.toLowerCase() === e.key.toLowerCase()); if (h) { h.up = true; e.stopImmediatePropagation(); }
  }, true);
  addEventListener('blur', () => { held = []; clearTimeout(timer); run.clear(); });
}
