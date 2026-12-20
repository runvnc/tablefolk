/* ui-polish.js -- small generic UX upgrades for tablefolk.world.
 *
 * 1. Numeric readouts on every <input type=range> slider.
 * 2. Escape exits click-to-spawn mode (unchecks the toggle).
 * 3. Remembers which panel sections are open across reloads
 *    (World setup opens by default on first visit).
 */
(() => {
  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(() => {
    // 1. slider value readouts
    for (const input of document.querySelectorAll('input[type="range"]')) {
      const label = input.closest('label');
      if (!label) continue;
      const head = document.createElement('div');
      head.className = 'range-head';
      while (label.firstChild && label.firstChild !== input) head.appendChild(label.firstChild);
      const val = document.createElement('span');
      val.className = 'range-val';
      head.appendChild(val);
      label.insertBefore(head, input);
      const update = () => { val.textContent = input.value; };
      input.addEventListener('input', update);
      // Code that sets .value (a character's settings shown in the pane) fires no
      // input event: the number stayed at the old value beside a moved slider.
      const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      Object.defineProperty(input, 'value', { configurable: true, get() { return native.get.call(this); }, set(v) { native.set.call(this, v); update(); } });
      update();
    }

    // 2. Escape exits click-to-spawn
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      const t = e.target;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      const box = document.getElementById('spawnModeEnabled');
      if (box && box.checked) {
        box.checked = false;
        box.dispatchEvent(new Event('change'));
      }
    });

    // 3. persist open panel sections
    const KEY = 'character.ui.sections';
    const sections = [...document.querySelectorAll('details.panel-section')];
    const seen = localStorage.getItem(KEY);
    let saved = {};
    try { saved = JSON.parse(seen || '{}'); } catch {}
    sections.forEach((d, i) => {
      const name = (d.querySelector('summary')?.textContent || String(i)).trim();
      if (seen) {
        if (saved[name] === true) d.open = true;
        else if (saved[name] === false) d.open = false;
      } else if (i === 0) {
        d.open = true; // World setup open on first visit
      }
      d.addEventListener('toggle', () => {
        try {
          const cur = JSON.parse(localStorage.getItem(KEY) || '{}');
          cur[name] = d.open;
          localStorage.setItem(KEY, JSON.stringify(cur));
        } catch {}
      });
    });
  });
})();

/* chat dock: the "to:" picker lists the characters and follows the selected
   one; picking a name selects that character (clicking it in the world works
   too, and so does starting a message with @name). In user mode the picker
   hides with only one character (class "single") and the box's placeholder
   names who listens. */
(() => {
  function ready2(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }
  ready2(() => {
    const pick = document.getElementById('chatTo');
    if (!pick) return;
    let shown = '';
    // ("sir_pleasance1" is no name for a player; a game mode may know a better one: window.tablefolkNameOf)
    const nameOf = id => window.TABLEFOLK_DEV ? id : window.tablefolkNameOf?.(id) || String(id).replace(/_/g, ' ');
    const update = () => {
      const w = window.tablefolk, ids = (w?.getAgents?.() || []).map(g => g.id), sel = w?.getSelectedAgent?.()?.id || '';
      const key = ids.join(',');
      if (key !== shown) {
        shown = key; pick.textContent = '';
        if (!ids.length) pick.add(new Option('no characters', ''));
        for (const id of ids) pick.add(new Option(nameOf(id), id));
      }
      // (somebody who has left is still the selected one for a while: the picker stood blank; the next line goes to the one it names then)
      const who = ids.includes(sel) ? sel : ids.includes(pick.value) ? pick.value : ids[0] || '';
      if (document.activeElement !== pick && who && pick.value !== who) pick.value = who;
      // the player's view: no "to:" with one character to talk to, and the
      // box says who listens
      document.getElementById('chatTarget')?.classList.toggle('single', ids.length <= 1);
      const inp = document.getElementById('chatInput'), to = pick.value || ids[0];
      const ph = window.TABLEFOLK_DEV ? 'Message (or @name message)...' : to ? `Talk to ${nameOf(to)}…` : 'Message…';
      if (inp && inp.placeholder !== ph) inp.placeholder = ph;
    };
    pick.addEventListener('change', () => {
      const w = window.tablefolk, g = w?.getAgents?.().find(a => a.id === pick.value);
      if (g) w.selectCharacter(g);
      document.getElementById('chatInput')?.focus();
    });
    setInterval(update, 700);
    update();
  });
})();
