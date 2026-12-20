// addressed.js: who a typed line calls by name at its start ("Grub, welcome!", "hey Grub, dig here"), or null.
//   calledIn(text, people) ; people: [{ id, names: ['rose', ...], hostile }] -> id
// Wary on purpose, since it changes who hears a line in every world: the name must be followed by , : or ! (or end the
// line after a greeting); "Will you...", "hey will you...", "Well, ...", a list ("Rose, lily or daisy?") and a shout about
// a foe ("Wolf! run") go to the one already spoken to. Tests: tools/addressed-test.mjs
const ORDINARY = /^(will|may|mark|art|rose|hope|grace|faith|bill|pat|jack|frank|rich|sunny|guard|king|queen|chance|dawn|joy|sky|summer|autumn|april|june|august|miles|drew|grant|chase|hunter|baker|smith|cook|page|star|stone|rock|wolf|bear|cat|dog|bird|fish|rat|bat|fox|lily|daisy|ivy|olive|ginger|pepper|sage|basil|well|so|now|please|there|you|all|everyone|no|yes|right|fine|good)$/;
const DOING = /^\s*,\s*(?:please |just |now |then )?(?:go|come|stop|run|walk|stay|wait|look|listen|take|get|dig|build|make|eat|drink|sleep|rest|fight|help|find|fetch|bring|stand|sit|follow|guard|leave|turn|hurry|try|put|pick|give|tell|ask|sing|dance|hide|watch|attack|open|close|clean|cook|yes|no|ok|okay|sorry|thanks)\b/;
// part of a longer name, when only one person here has it: "Prudence" for prudence_pike, "Sir Rupert" or "Rupert" for sir_rupert_hale
const TITLE = /^(?:sir|lady|lord|dame|master|mistress|matron|brother|sister|father|mother|captain|old|young|little|big|the|mr|mrs|miss|ms|dr|king|queen|prince|princess)$/;
function parts(people) {
  const seen = new Map(), add = (w, id) => { if (w && w.length > 2 && !ORDINARY.test(w)) seen.set(w, seen.has(w) && seen.get(w) !== id ? null : id); };
  for (const p of people) { const w = String(p.id).toLowerCase().replace(/\d+$/, '').split(/[_ ]+/).filter(Boolean); if (w.length === 1) { add(w[0], p.id); continue; } const t = TITLE.test(w[0]); if (!t) add(w[0], p.id); else if (w[1]) { add(w[1], p.id); add(w[0] + ' ' + w[1], p.id); } }
  return seen;
}
export function calledIn(text, people) {
  const low = String(text || '').toLowerCase().trim(), greet = low.match(/^(?:hey|hi|hello|oi|yo|psst)(?:\s+there)?[\s,]+/)?.[0] || '', tail = low.slice(greet.length);
  let id = null, len = 0; const part = parts(people);
  for (const p of people) for (const raw of [...(p.names || []), ...[...part].filter(([, i]) => i === p.id).map(([w]) => w)]) {
    const n = String(raw || '').toLowerCase().trim(); if (n.length <= len || n.length < 2 || !tail.startsWith(n)) continue;
    const after = tail.slice(n.length), mark = after.match(/^\s*([,:!])/)?.[1];
    if (!(mark || greet && (/^[.?]*$/.test(after) || /^\s/.test(after) && !ORDINARY.test(n)))) continue;
    // (a list, "Rose, lily or daisy"; "Yip, go and bite them" is an order to Yip, and went to whoever was selected, 2026-12-19)
    if (mark === ',' && !greet && !DOING.test(after) && /^\s*,\s*(?:the |a |an |some )?[\w']+\s*(?:,|\b(?:and|or)\b)/.test(after)) continue;
    if (mark === '!' && p.hostile && !greet) continue;
    id = p.id; len = n.length;
  }
  return id;
}
