// dragon-ui.js -- the game's own screen: the clock, the goal, the prompt by E, captions, the slate (the plan),
// the notebook (J), the book's pages, the white of midnight and the Reckoning on its chalkboard.
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const em = s => esc(s).replace(/\*([^*]+)\*/g, '<i>$1</i>');
const CSS = `
#dmUI{position:fixed;inset:0;pointer-events:none;z-index:40;font-family:Georgia,'Times New Roman',serif;color:#f3ead8}
#dmUI button{font:inherit;color:inherit;pointer-events:auto;cursor:pointer}
#dmClock{position:absolute;top:56px;right:136px;text-align:center;background:rgba(20,16,14,.82);border:1px solid rgba(240,210,150,.28);border-radius:10px;padding:6px 16px 8px;min-width:210px}
#dmClock b{font-size:30px;line-height:1;font-variant-numeric:tabular-nums;letter-spacing:.02em}#dmClock .e{font-size:14px;opacity:.85;margin-left:9px}
#dmClock .g{font-size:14px;margin-top:3px;color:#ffd592}#dmClock .bar{height:3px;border-radius:2px;background:rgba(255,255,255,.14);margin-top:6px;overflow:hidden}#dmClock .bar i{display:block;height:100%;background:#e98b3a}
#dmClock.late b{color:#ff9a62}
#dmCap{position:absolute;left:50%;bottom:172px;transform:translateX(-50%);max-width:min(640px,70vw);text-align:center;font-size:18px;line-height:1.4;background:rgba(14,11,10,.84);border-radius:8px;padding:8px 16px;opacity:0;transition:opacity .25s}#dmCap.on{opacity:1}
#dmVoice{position:absolute;left:50%;top:24%;transform:translateX(-50%);width:min(820px,84vw);text-align:center;font-size:40px;line-height:1.15;letter-spacing:.04em;color:#ffd9a8;text-shadow:0 2px 0 #000,0 0 22px rgba(0,0,0,.95);opacity:0;transition:opacity .3s}#dmVoice.on{opacity:1}
#dmPrompt{position:absolute;left:50%;bottom:118px;transform:translateX(-50%);display:none;font-size:17px;background:rgba(20,16,14,.92);border:1px solid rgba(255,205,130,.55);border-radius:8px;padding:8px 15px}#dmPrompt kbd,#dmKeys kbd{font:600 13px ui-monospace,monospace;background:#f3ead8;color:#211a14;border-radius:4px;padding:1px 7px;margin-right:8px}
#dmLeft{position:absolute;left:14px;bottom:16px;width:270px;display:flex;flex-direction:column;gap:8px}
#dmSlate{background:#25302d;border:5px solid #5a4029;border-radius:4px;padding:8px 12px;font-size:14.5px;line-height:1.5;display:none}#dmSlate b{display:block;font-size:15px}#dmSlate .y{color:#b9e3a0}#dmSlate .n{opacity:.62}
#dmKeys{display:flex;gap:8px}#dmKeys button{background:rgba(20,16,14,.86);border:1px solid rgba(240,210,150,.3);border-radius:8px;padding:6px 11px;font-size:14px}#dmKeys button.on{background:#7a3f14}
#dmToasts{position:absolute;left:62px;top:200px;width:290px;display:flex;flex-direction:column;gap:6px}#dmToasts div{background:rgba(20,16,14,.9);border-radius:7px;padding:7px 11px;font-size:14.5px;line-height:1.35}#dmToasts .l{background:#efe2c4;color:#2a2017}
#dmWhite{position:absolute;inset:0;background:#fff;opacity:0;transition:opacity .7s}#dmWhite.on{opacity:1;pointer-events:auto}
#dmCard{position:absolute;inset:0;padding-top:170px;box-sizing:border-box;display:none;align-items:center;justify-content:center;pointer-events:auto;background:rgba(10,8,7,.5)}#dmCard.white{background:none}
#dmCard .in{width:min(640px,88vw);max-height:calc(100vh - 260px);overflow:auto;padding:24px 32px;font-size:17px;line-height:1.5}
#dmCard .chalk{background:#25302d;border:10px solid #5a4029;color:#eef0e6}#dmCard .paper{background:#efe2c4;color:#2a2017;border-radius:3px}
#dmCard h2{font-size:25px;font-weight:600;margin:0 0 10px;text-wrap:balance}#dmCard h3{font-size:17px;margin:16px 0 4px}#dmCard p{margin:0 0 10px}#dmCard ul{margin:0;padding-left:20px}#dmCard .lead{color:#ffd592}#dmCard .go{margin-top:12px;background:none;border:1px solid currentColor;border-radius:6px;padding:7px 18px}
/* the game's menu sits low and to the left of the chat box, so whoever you talk to stays in view */
@media(min-width:1000px){#menuBox.menu-box{left:calc(50% - 344px);right:auto;transform:none;bottom:14px;width:560px;max-width:none;box-sizing:border-box;padding:8px 12px}#menuBox .menu-items{gap:0;max-height:38vh}#menuBox .menu-items button{padding:5px 10px 5px 26px}}
@media(max-width:800px){#dmToasts{width:210px}#dmLeft{bottom:150px;width:200px}#dmVoice{font-size:27px}#dmCap{font-size:16px;max-width:86vw}}`;

export function createUI(api, on) {
  let root, css, el = {}, closeCard = null, capT = 0, voiceT = 0, goal = '', label = '', clockKey = '';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ui = {
    talkingTo: null, onPrompt: null, get reading() { return !!closeCard; }, get covered() { return !!closeCard || !!el.white?.classList.contains('on'); },
    mount() {
      css = document.createElement('style'); css.textContent = CSS; document.head.append(css); root = document.createElement('div'); root.id = 'dmUI';
      root.innerHTML = `<div id="dmClock"></div><div id="dmToasts" role="status"></div><div id="dmVoice"></div><div id="dmCap"></div><button id="dmPrompt"></button><div id="dmLeft"><div id="dmSlate"></div><div id="dmKeys"><button data-k="wait"><kbd>T</kbd>Let time pass</button><button data-k="book"><kbd>J</kbd>Notebook</button></div></div><div id="dmWhite"></div><div id="dmCard"></div>`;
      document.body.append(root); for (const [k, id] of Object.entries({ clock: 'dmClock', toasts: 'dmToasts', voice: 'dmVoice', cap: 'dmCap', prompt: 'dmPrompt', slate: 'dmSlate', keys: 'dmKeys', white: 'dmWhite', card: 'dmCard' })) el[k] = root.querySelector('#' + id);
      el.prompt.onclick = () => { el.prompt.blur(); ui.onPrompt?.(); };
      el.keys.onclick = e => { const k = e.target.closest('button')?.dataset.k; document.activeElement?.blur?.(); if (k === 'wait') on.wait(); if (k === 'book') on.book(); };
    },
    clock(L, K, C, warp, talking) {
      const left = C.MIDNIGHT - L.min, key = [C.fmt(L.min), L.n, warp, talking, goal, L.phase].join(); if (key === clockKey || !root) return; clockKey = key;
      el.clock.classList.toggle('late', left < 60 && left > 0);
      el.clock.innerHTML = `<b>${C.fmt(L.min)}</b><span class="e">${L.phase === 'morning' ? 'Friday' : C.evening(L.n)}</span>${goal ? `<div class="g">${esc(goal)}</div>` : ''}<div class="bar"><i style="width:${Math.max(0, Math.min(100, (L.min - C.START) / 3.6))}%"></i></div>`;
      const w = el.keys.querySelector('[data-k=wait]'); w.classList.toggle('on', warp > 1); w.innerHTML = `<kbd>T</kbd>${warp > 1 ? 'Stop waiting' : 'Let time pass'}`;
    },
    goal(t) { goal = t; }, prompt(t) { if (t === label || !root) return; label = t; el.prompt.style.display = t ? 'block' : 'none'; el.prompt.innerHTML = `<kbd>E</kbd>${esc(t)}`; },
    caption(t, ms = 4000) { if (!root) return; el.cap.innerHTML = em(t); el.cap.classList.add('on'); clearTimeout(capT); capT = setTimeout(() => el.cap.classList.remove('on'), ms); },
    voice(t) { if (!root) return; el.voice.textContent = t; el.voice.classList.add('on'); clearTimeout(voiceT); voiceT = setTimeout(() => el.voice.classList.remove('on'), 3600 + t.length * 45); },
    hush() { el.cap?.classList.remove('on'); },
    toast(t, cls = '') { if (!root) return; const d = document.createElement('div'); d.className = cls; d.innerHTML = em(t); el.toasts.append(d); while (el.toasts.children.length > 4) el.toasts.firstChild.remove(); setTimeout(() => d.remove(), 7000); },
    learned(t) { ui.toast('Notebook: ' + t, 'l'); },
    belief(name, b) { ui.toast(`${name} ${['', 'is not so sure you are mad.', 'believes you.', 'believes you.'][b] || ''}`); },
    slate(L, C) {
      if (!root) return; const names = { pike: 'Pike', hodge: 'Hodge', rusk: 'Rusk', midge: 'Midge' }, does = { haul: 'on the ropes', aim: 'aiming', wind: 'on the winch', bolt: 'making bolts', count: 'counting heads', hands: 'holding the iron' }, rows = [];
      for (const id of Object.keys(names)) { const j = Object.keys(L.jobs[id]).filter(k => L.jobs[id][k]).map(k => does[k]); if (j.length) rows.push(`<div class="y">${names[id]}: ${j.join(', ')}</div>`); }
      const show = rows.length || L.slate || !L.sheets; el.slate.style.display = show ? 'block' : 'none'; if (!show) return;
      const made = L.bolts.straight + L.bolts.bent; el.slate.innerHTML = `<b>Tonight</b>${rows.join('')}<div class="${L.haul >= 1 ? 'y' : 'n'}">Auntie: ${L.haul >= 1 ? 'on the green' : L.haul > 0 ? `${Math.round(L.haul * 100)}% of the way` : L.sheets ? 'under the washing' : 'by the watch house'}</div><div class="${made ? 'y' : 'n'}">Bolts: ${made || 'none'}${L.boltWork > 0 ? ` (next ${Math.round(L.boltWork * 100)}%)` : ''}</div>`;
    },
    card(html, cls, { white = false, auto = 0 } = {}) {
      closeCard?.(); return new Promise(done => { let t = 0; el.card.className = white ? 'white' : ''; el.card.style.display = 'flex'; el.card.innerHTML = `<div class="in ${cls}">${html}</div>`;
        closeCard = () => { clearTimeout(t); closeCard = null; el.card.style.display = 'none'; done(); }; el.card.onclick = e => { if (e.target === el.card || e.target.closest('.go')) closeCard?.(); }; if (auto) t = setTimeout(() => closeCard?.(), auto); });
    },
    next() { closeCard?.(); },
    async pages(list, title, foot = '') { for (let i = 0; i < list.length; i++) { const [h, t] = list[i]; await ui.card(`<h2>${esc(title)}</h2><h3>${em(h)}</h3><p>${em(t)}</p>${i === list.length - 1 && foot ? `<p><i>${esc(foot)}</i></p>` : ''}<button class="go">${i < list.length - 1 ? 'Turn the page' : 'Close the book'}</button>`, 'paper'); await sleep(60); } },
    notebook(K, L, F, C) {
      if (closeCard) return closeCard(); const facts = Object.keys(K.facts).filter(f => F[f]).sort((a, b) => K.facts[a] - K.facts[b]), ev = C.EVENTS.filter(e => K.preds[e.id]);
      ui.card(`<h2>Notebook</h2><p>The ink does not fade at midnight. You do not know why.</p>${ev.length ? `<h3>Every evening</h3><ul>${ev.map(e => `<li>${C.fmt(e.at)}. ${em(e.note)}${L.done[e.id] ? ' (done)' : ''}</li>`).join('')}</ul>` : ''}${facts.length ? `<h3>What I know</h3><ul>${facts.map(f => `<li>${em(F[f])}</li>`).join('')}</ul>` : ''}${K.reckonings.length ? `<h3>How it ended</h3><ul>${K.reckonings.slice(-6).map(r => `<li>${C.evening(r.n)}: ${em(r.cause)}</li>`).join('')}</ul>` : ''}<button class="go">Close</button>`, 'paper');
    },
    async title() { await ui.card(`<h2>The Dragon Comes at Midnight</h2><p>Cold Supper, a Thursday. You are the porter who walked in at six with a crate of cheese on your back. You were paid, you had the goose, and you meant to leave in the morning.</p><p>It is six minutes to midnight.</p><p>Walk with W A S D or the arrow keys. E does whatever is written by it. You can also type to anyone.</p><button class="go">Begin</button>`, 'paper'); },
    async white(onOff) { if (!root) return; el.white.classList.toggle('on', onOff); await sleep(750); },
    reckoning(r, hint, C) { return ui.card(`<h2>${C.evening(r.n)}</h2><p>${em(r.cause)}</p>${r.standing.length ? `<p>Still standing: ${r.standing.map(esc).join(', ')}.</p>` : ''}<p>${r.learned ? `New in the notebook: ${r.learned}.` : 'Nothing new in the notebook.'}</p><p class="lead">${em(hint)}</p><button class="go">Six o'clock</button>`, 'chalk', { white: true, auto: 30000 }); },
    async credits(K, C) { await ui.card(`<h2>Friday</h2><p>It took ${K.won === 1 ? 'one evening' : `${C.evening(K.won).slice(8)} evenings`}. Nobody was shot, nothing burned, and the goose was finished at last.</p><p>Marigold has not been seen in the village since. The plate by the back door is empty every morning.</p><button class="go">Good morning</button>`, 'paper'); },
    dispose() { closeCard = null; clearTimeout(capT); clearTimeout(voiceT); root?.remove(); css?.remove(); root = null; },
  };
  return ui;
}
