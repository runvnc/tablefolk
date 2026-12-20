// dragon-keys.js -- is this hand walking, or writing? No page in here (Node tests: core-test.mjs).
// A letter by itself is a key of the game: W A S D walk, E does, T (held) lets time pass, J opens the notebook. Letters that
// come one after another, each let go at once, are a sentence, and belong in the chat box whether or not one is open
// (QA 2026-12-19: "Rusk, Hodge is lighting the forge..." typed with no box open jumped an hour and asked for the camera).
export const GAP = 420, TAP = 230;          // ms between two letters of a sentence; a letter of a sentence is held no longer
const WALKS = /^[wasd]$/, GAME = /^[wasdetj]$/;

export function createRun() {
  let run = [], at = -1e9;                   // [{ c, k, down, up }]
  const fresh = (t, gap = GAP) => { if (t - at > gap) run = []; };
  return {
    // a key goes down -> the text a sentence has had so far (this key not in it) when it is one, or null
    down(c, t, { talking = false } = {}) {
      fresh(t, talking ? GAP * 2 : GAP); const k = c.toLowerCase(); run = run.filter(x => !(WALKS.test(x.k) && (x.up ?? t) - x.down > TAP));
      if (c === ' ' && !run.length) return null;                    // (a space begins nothing)
      run.push({ c, k, down: t, up: null }); at = t;
      const own = run.filter(x => /[a-z]/.test(x.k) && !GAME.test(x.k)).length, text = run.slice(0, -1).map(x => x.c).join('');
      if (own && (run.length > 1 || talking)) return text;          // a letter the game has no use for, and another by it (or somebody waiting for an answer)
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
