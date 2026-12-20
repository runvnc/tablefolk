// dragon-ui.js -- the game's own screen: the clock, the goal, the prompt by E, captions, the slate (the plan),
// the notebook (J), the book's pages, the white of midnight and the Reckoning on its chalkboard.
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const em = s => esc(s).replace(/\*([^*]+)\*/g, '<i>$1</i>');
const CSS = `
#dmUI{position:fixed;inset:0;pointer-events:none;z-index:40;font-family:Georgia,'Times New Roman',serif;color:#f3ead8}
#dmUI button{font:inherit;color:inherit;pointer-events:auto;cursor:pointer}
.bubble[data-dm],#toastStack .t-info{display:none!important}
body.dm-card #chatDock{visibility:hidden}#dmCard .in{max-height:92vh;overflow:auto}#dmCard .pic{width:100%;max-height:34vh;object-fit:cover;border-radius:4px;display:block;margin:0 0 12px}#dmCard .cover{display:block;max-height:46vh;margin:0 auto 10px;border-radius:4px;box-shadow:0 4px 18px rgba(0,0,0,.5)}
#dmClock{position:absolute;top:56px;left:62px;text-align:center;background:rgba(20,16,14,.96);border:1px solid rgba(240,210,150,.28);border-radius:10px;padding:6px 16px 8px;min-width:210px}
#dmClock b{font-size:30px;line-height:1;font-variant-numeric:tabular-nums;letter-spacing:.02em}#dmClock .e{font-size:14px;opacity:.85;margin-left:9px}
#dmClock .g{font-size:14px;margin-top:3px;color:#ffd592}
#dmClock .next{font-size:14.5px;margin-top:5px;padding-top:5px;border-top:1px solid rgba(240,210,150,.22);max-width:250px;line-height:1.3}#dmClock .next:empty{display:none}
#dmClock .bar{height:3px;border-radius:2px;background:rgba(255,255,255,.14);margin-top:6px;overflow:hidden}#dmClock .bar i{display:block;height:100%;background:#e98b3a}
#dmClock.late b{color:#ff9a62}
#dmCap{position:absolute;left:50%;bottom:172px;transform:translateX(-50%);max-width:min(640px,70vw);text-align:center;font-size:18px;line-height:1.4;background:rgba(14,11,10,.84);border-radius:8px;padding:8px 16px;opacity:0;transition:opacity .25s}#dmCap.on{opacity:1}#dmCap.up{bottom:auto;top:200px}#dmCap.top{bottom:auto;top:58px}#dmCap.low{bottom:64px}
body:has(#menuBox:not([hidden])) #dmCap{bottom:auto;top:58px;max-width:min(560px,46vw);font-size:16px}
#dmVoice{position:absolute;left:50%;top:132px;transform:translateX(-50%);width:clamp(min(320px,84vw),calc(100vw - 740px),820px);text-align:center;font-size:38px;line-height:1.15;letter-spacing:.04em;color:#ffd9a8;text-shadow:0 2px 0 #000,0 0 22px rgba(0,0,0,.95);opacity:0;transition:opacity .3s}#dmVoice.on{opacity:1}
#dmPrompt{position:absolute;left:50%;bottom:118px;transform:translateX(-50%);display:none;font-size:17px;background:rgba(20,16,14,.92);border:1px solid rgba(255,205,130,.55);border-radius:8px;padding:8px 15px}#dmPrompt kbd,#dmKeys kbd{font:600 13px ui-monospace,monospace;background:#f3ead8;color:#211a14;border-radius:4px;padding:1px 7px;margin-right:8px}
#dmLeft{position:absolute;left:14px;bottom:16px;width:270px;display:flex;flex-direction:column;gap:8px}
#dmSlate{background:#25302d;border:5px solid #5a4029;border-radius:4px;padding:8px 12px;font-size:14.5px;line-height:1.5;display:none}#dmSlate b{display:block;font-size:15px}#dmSlate .y{color:#b9e3a0}#dmSlate .n{opacity:.7}#dmSlate .bad{color:#ffb08a}
#dmKeys{display:flex;gap:8px}#dmKeys button{background:rgba(20,16,14,.86);border:1px solid rgba(240,210,150,.3);border-radius:8px;padding:6px 11px;font-size:14px}#dmKeys button[data-k=wait]{background-image:linear-gradient(#a3561c,#a3561c);background-repeat:no-repeat;background-size:0 100%}#dmKeys button.on{background:#7a3f14}
#dmToasts{position:absolute;left:62px;top:200px;width:290px;display:flex;flex-direction:column;gap:6px}#dmToasts div{background:rgba(20,16,14,.9);border-radius:7px;padding:7px 11px;font-size:14.5px;line-height:1.35}#dmToasts .l{background:#efe2c4;color:#2a2017}
/* this world has no fights, purse or compass to mind: what the engine shows for those stays away */
body.dm-game .badge,body.dm-game #playerHp,body.dm-game #scenarioBanner,body.dm-game .rail-btn[data-tab="adventurer"],body.dm-eye #compassHud{display:none!important}
#dmNames{position:fixed;inset:0;pointer-events:none;z-index:1;font-family:Georgia,serif}#dmNames .dmName{position:absolute;left:0;top:0;font-size:13.5px;color:#fff3d8;text-shadow:0 1px 2px #000,0 0 6px #000;white-space:nowrap;transition:transform .2s linear}
#dmMark{position:absolute;left:0;top:0;width:0;height:0;display:none;transition:transform .2s linear}#dmMark i{position:absolute;left:-9px;top:-16px;width:18px;height:18px;background:#ffcf6e;clip-path:polygon(0 12%,100% 12%,50% 92%);filter:drop-shadow(0 1px 2px #000);animation:dmBob 1.6s ease-in-out infinite}#dmMark.right i{rotate:-90deg}#dmMark.left i{rotate:90deg}#dmMark.up i{rotate:180deg}@keyframes dmBob{50%{translate:0 -5px}}@media(prefers-reduced-motion:reduce){#dmMark i{animation:none}}
#dmBeat{position:absolute;left:50%;bottom:232px;width:64px;height:64px;margin-left:-32px;display:none;border:3px solid rgba(255,207,110,.9);border-radius:50%;box-sizing:border-box;background:rgba(20,16,14,.35)}#dmBeat u{position:absolute;inset:-3px;border:3px solid #fff3d8;border-radius:50%}#dmBeat b{position:absolute;inset:0;display:grid;place-items:center;font:600 20px Georgia,serif;color:#ffcf6e}#dmBeat.hit{background:rgba(255,190,80,.6)}#dmBeat.miss{border-color:rgba(255,255,255,.35)}
#dmWhite{position:absolute;inset:0;background:#120e0c;opacity:0;transition:opacity .7s}#dmWhite.fire{animation:dmFire 1.9s ease-out both}@keyframes dmFire{0%,35%{background:#fff3d6}100%{background:#120e0c}}#dmWhite.on{opacity:1;pointer-events:auto}
#dmCard{position:absolute;inset:0;padding-top:170px;box-sizing:border-box;display:none;align-items:center;justify-content:center;pointer-events:auto;background:rgba(10,8,7,.5)}#dmCard.white{background:none}
#dmCard .in{width:min(640px,88vw);max-height:calc(100vh - 260px);overflow:auto;padding:24px 32px;font-size:17px;line-height:1.5}
#dmCard .chalk{background:#25302d;border:10px solid #5a4029;color:#eef0e6}#dmCard .paper{background:#efe2c4;color:#2a2017;border-radius:3px}
#dmCard h2{font-size:25px;font-weight:600;margin:0 0 10px;text-wrap:balance}#dmCard h3{font-size:17px;margin:16px 0 4px}#dmCard p{margin:0 0 10px}#dmCard ul{margin:0;padding-left:20px}#dmCard .lead{color:#ffd592}#dmCard .go{margin-top:12px;background:none;border:1px solid currentColor;border-radius:6px;padding:7px 18px}
#dmCard:has(.pic){padding-top:62px}#dmCard:has(.pic) .in{max-height:calc(100vh - 90px)}#dmCard .in .pic{max-height:25vh}#dmCard .paper .go{position:sticky;bottom:-24px;display:block;width:calc(100% + 64px);margin:14px -32px -24px;padding:11px 32px;text-align:left;border:0;border-top:1px solid rgba(42,32,23,.35);border-radius:0;background:#efe2c4}
/* the engine's little speech tabs sit on faces here, and the box on the right has every line */
html.dm-on .speech-chip{display:none!important}
/* the writing box is as wide as its panel: what you write is most of this game. The names of models are not in the picture */
html.dm-on #chatDock .chat-send-row:not(.dev-only){display:flex;flex-wrap:wrap;gap:6px}html.dm-on #chatDock #chatInput{order:-2;flex:1 1 62%;min-width:0;font-size:15px}html.dm-on #chatDock #chatSend{order:-1;flex:0 0 62px}
html.dm-on #topBar:not(:hover):not(:focus-within){background:none;border-color:transparent;box-shadow:none;backdrop-filter:none}html.dm-on #topBar:not(:hover):not(:focus-within):not(:has(~ .model-consent:not([hidden]))) :is(.topbar-brain,#brainStatus,.top-live){opacity:0}html.dm-on #topBar :is(.topbar-brain,#brainStatus){transition:opacity .2s}
#dmCard .paper .lead{color:#8a3f10}#dmCard .in:has(.credits){display:flex;flex-direction:column}#dmCard .credits{overflow:auto;min-height:0;flex:1 1 auto}#dmCard .in:has(.credits) .go{position:static;align-self:flex-start;flex:none}
/* the game's menu sits low and to the left of the chat box, so whoever you talk to stays in view */
@media(min-width:1000px){#menuBox.menu-box{left:calc(50% - 344px);right:auto;transform:none;bottom:14px;width:560px;max-width:none;box-sizing:border-box;padding:8px 12px}#menuBox .menu-items{gap:0;max-height:38vh}#menuBox .menu-items button{padding:5px 10px 5px 26px}}
/* between the slate and the writing box, not under it */
@media(min-width:1000px){#dmCap{left:calc(50% - 56px);max-width:min(640px,100vw - 730px)}}
@media(max-width:800px){#dmToasts{width:210px}#dmLeft{bottom:150px;width:200px}#dmVoice{font-size:27px}#dmCap{font-size:16px;max-width:86vw}}`;

export function createUI(api, on) {
  const tags = {}; let quiet = null, names = null, beatN = 0, root, css, el = {}, closeCard = null, capT = 0, voiceT = 0, goal = '', label = '', clockKey = '';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const caps = []; let capNow = null;
  function capStep() {
    clearTimeout(capT); if (!root) return; const t = performance.now();
    if (capNow) { const read = Math.min(capNow.ms, 700 + capNow.t.length * 42), due = capNow.at + (caps.length ? (caps[0].now && !capNow.now ? Math.min(read, 1500) : read) : capNow.ms); if (t < due - 5) { capT = setTimeout(capStep, due - t); return; } capNow = null; }
    const n = caps.shift(); if (!n) { el.cap.classList.remove('on'); return; } capNow = { ...n, at: t }; el.cap.innerHTML = em(n.t); el.cap.classList.remove('up', 'top', 'low'); el.cap.classList.add('on'); ui.settle(); capT = setTimeout(capStep, caps.length ? 400 : n.ms);
  }
  const ui = {
    cardAt: 0, talkingTo: null, onPrompt: null, get reading() { return !!closeCard; }, get covered() { return !!closeCard || !!el.white?.classList.contains('on'); },
    mount() {
      document.documentElement.classList.add('dm-on'); css = document.createElement('style'); css.textContent = CSS; document.head.append(css); root = document.createElement('div'); root.id = 'dmUI';
      // the engine's fight notices ("[event] ... hits you") are not this story's voice
      const stack = document.getElementById('toastStack'); if (stack) { quiet = new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (/^\s*\[event\]/.test(n.textContent || '')) n.remove(); }); quiet.observe(stack, { childList: true }); }
      root.innerHTML = `<div id="dmMark"><i></i></div><div id="dmBeat"><u></u><b></b></div><div id="dmClock"></div><div id="dmToasts" role="status"></div><div id="dmVoice"></div><div id="dmCap"></div><button id="dmPrompt"></button><div id="dmLeft"><div id="dmSlate"></div><div id="dmKeys"><button data-k="wait"><kbd>T</kbd>Hold: time passes</button><button data-k="book"><kbd>J</kbd>Notebook</button></div></div><div id="dmWhite"></div><div id="dmCard"></div>`;
      names = document.createElement('div'); names.id = 'dmNames'; document.body.prepend(names); document.body.append(root); for (const [k, id] of Object.entries({ mark: 'dmMark', beat: 'dmBeat', clock: 'dmClock', toasts: 'dmToasts', voice: 'dmVoice', cap: 'dmCap', prompt: 'dmPrompt', slate: 'dmSlate', keys: 'dmKeys', white: 'dmWhite', card: 'dmCard' })) el[k] = root.querySelector('#' + id);
      el.prompt.onclick = () => { el.prompt.blur(); ui.onPrompt?.(); };
      el.keys.onclick = e => { const k = e.target.closest('button')?.dataset.k; document.activeElement?.blur?.(); if (k === 'wait') on.wait(); if (k === 'book') on.book(); };
    },
    clock(L, K, C, warp, talking, next = '') {
      const left = C.MIDNIGHT - L.min, key = [C.fmt(L.min), L.n, warp, talking, goal, next, L.phase].join(); if (key === clockKey || !root) return; clockKey = key;
      el.clock.classList.toggle('late', left < 60 && left > 0);
      el.clock.innerHTML = `<b>${C.fmt(L.min)}</b><span class="e">${L.phase === 'morning' ? 'Friday' : C.evening(L.n)}</span>${goal ? `<div class="g">${esc(goal)}</div>` : ''}<div class="bar"><i style="width:${Math.max(0, Math.min(100, (L.min - C.START) / 3.6))}%"></i></div>${next ? `<div class="next">${esc(next)}</div>` : ''}`;
      const w = el.keys.querySelector('[data-k=wait]'); w.classList.toggle('on', warp > 1); w.innerHTML = `<kbd>T</kbd>${warp > 1 ? 'Stop waiting' : 'Hold: time passes'}`;
    },
    names(list) { if (!root) return; const seen = new Set(); for (const [id, n, x, y] of list) { seen.add(id); const d = tags[id] ||= (() => { const e = document.createElement('div'); e.className = 'dmName'; e.textContent = n; names.append(e); return e; })(); d.style.display = ''; d.style.transform = `translate(-50%,4px) translate(${Math.round(x)}px,${Math.round(y)}px)`; } for (const id of Object.keys(tags)) if (!seen.has(id)) tags[id].style.display = 'none'; },
    mark(m) { if (!root) return; el.mark.style.display = m ? 'block' : 'none'; if (!m) return; el.mark.className = m.at; el.mark.style.transform = `translate(${Math.round(m.x)}px,${Math.round(m.y)}px)`; },
    // the bellows' beat: a ring that closes on the moment to push (at: performance.now() of that moment)
    // a caption never lies over what somebody is saying, or over the dragon's words: it takes the first place that is free
    settle() {
      if (!root || !el.cap.classList.contains('on')) return; const on = [...document.querySelectorAll('.bubble:not([data-dm])')].filter(b => b.offsetParent !== null && b.style.visibility !== 'hidden').map(b => b.getBoundingClientRect()); if (el.voice.classList.contains('on')) on.push(el.voice.getBoundingClientRect()); if (el.prompt.style.display === 'block') on.push(el.prompt.getBoundingClientRect());
      const hits = () => { const r = el.cap.getBoundingClientRect(); return on.some(q => q.left < r.right + 4 && q.right > r.left - 4 && q.top < r.bottom + 4 && q.bottom > r.top - 4); }, set = c => { el.cap.classList.remove('up', 'top', 'low'); if (c) el.cap.classList.add(c); }, was = ['up', 'top', 'low'].find(c => el.cap.classList.contains(c)) || '';
      if (!hits()) return; for (const c of ['', 'low', 'up', 'top']) { if (c === was) continue; set(c); if (!hits()) return; } set(was);
    },
    beat(b) { if (!root) return; el.beat.style.display = b ? 'block' : 'none'; if (!b) return; el.beat.lastChild.textContent = b.n ? '×' + b.n : 'E'; if (beatN === b.at) return; beatN = b.at; const ms = b.at - performance.now(); if (ms > 100) el.beat.firstChild.animate([{ scale: 2.3, opacity: 0 }, { scale: 1, opacity: 1, offset: .8 }, { scale: .72, opacity: 0 }], { duration: ms / .8, fill: 'both' }); },
    hit(ok) { if (!root) return; el.beat.className = ok ? 'hit' : 'miss'; setTimeout(() => { el.beat.className = ''; }, 260); },
    holding(ms) { const w = el.keys?.querySelector('[data-k=wait]'); if (!w) return; w.getAnimations().forEach(a => a.cancel()); if (ms) w.animate([{ backgroundSize: '0% 100%' }, { backgroundSize: '100% 100%' }], { duration: ms, fill: 'forwards' }); },
    goal(t) { goal = t; }, prompt(t) { if (t === label || !root) return; label = t; el.prompt.style.display = t ? 'block' : 'none'; el.prompt.innerHTML = `<kbd>E</kbd>${esc(t)}`; },
    // One caption at a time, each long enough to be read: a new one waits for the one that is up (now: it may cut in, after a second)
    caption(t, ms = 4000, now = false) { if (!root) return; ms = Math.max(ms, 900 + t.length * 42); if (caps.at(-1)?.t === t || capNow?.t === t) return; if (now) { for (let i = caps.length - 1; i >= 0; i--) if (caps[i].now) caps.splice(i, 1); } caps.push({ t, ms, now }); if (caps.length > 4) caps.splice(0, caps.length - 4); capStep(); },
    voice(t) { if (!root) return; el.voice.textContent = t; el.voice.classList.add('on'); clearTimeout(voiceT); voiceT = setTimeout(() => el.voice.classList.remove('on'), 3600 + t.length * 45); },
    hush() {},   // (captions wait for each other now: nothing wipes one that has not been read)
    toast(t, cls = '') { if (!root) return; const d = document.createElement('div'); d.className = cls; d.innerHTML = em(t); el.toasts.append(d); while (el.toasts.children.length > 4) el.toasts.firstChild.remove(); setTimeout(() => d.remove(), 7000); },
    learned(t) { ui.toast('Notebook: ' + t, 'l'); },
    belief(name, b) { ui.toast(`${name} ${['', 'is not so sure you are mad.', 'believes you.', 'believes you.'][b] || ''}`); },
    // the plan is chosen: its name across the screen, once
    plan(name, does, n) { if (!root) return; el.voice.innerHTML = `${esc(name)}<div style="font-size:19px;letter-spacing:0;margin-top:8px;color:#f3ead8">${esc(does)}</div>`; el.voice.classList.add('on'); clearTimeout(voiceT); voiceT = setTimeout(() => el.voice.classList.remove('on'), 5200); },
    slate(L, C, K) {
      if (!root) return; const names = { pike: 'Pike', hodge: 'Hodge', rusk: 'Rusk', midge: 'Midge', farthing: 'Farthing' }, does = { haul: 'on the ropes', aim: 'aiming', wind: 'on the winch', bolt: 'making bolts', count: 'counting heads', hands: 'holding the iron', water: 'carrying water', fill: 'filling buckets', forge: 'at the forge', bellows: 'on the bellows', coal: 'fetching charcoal', gate: 'no bell, no sword', sit: K?.facts?.egg ? 'with the egg' : 'at the forge', mind: 'watching the fire', tend: 'minding the fire' }, rows = [], pct = k => Math.round(Math.max(0, Math.min(1, k)) * 100) + '%', row = (t, on) => rows.push(`<div class="${on ? 'y' : 'n'}">${t}</div>`);
      for (const id of Object.keys(names)) { const j = Object.keys(L.jobs[id] || {}).filter(k => L.jobs[id][k] && !(k === 'haul' && L.haul >= 1)).map(k => does[k]), off = id === 'rusk' && L.ruskHid ? 'indoors, with the herring' : id === 'pike' && L.pikeLooks ? 'looking for Midge' : id === 'midge' && L.egg.where === 'midge' ? (L.foundMidge ? 'on the south road, with the egg' : 'nobody knows') : ''; if (off) rows.push(`<div class="bad">${names[id]}: ${off}</div>`); else if (j.length) row(`${names[id]}: ${j.join(', ')}`, true); else if (L.plan && L.refused?.[id] && !L.crew[id]) rows.push(`<div class="bad">${names[id]}: ${{ lunatic: 'does not believe you', nearly: 'not yet: right once is luck', forge: 'not with people watching', shut: 'will not talk about it', cant: 'waiting for the Captain', alone: 'staying in the Goose' }[L.refused[id]] || 'said no'}</div>`); }
      const show = (rows.length || L.plan) && !L.given && L.phase !== "morning" && L.egg.where !== "hatched"; el.slate.style.display = show ? 'block' : 'none'; if (!show) return; const made = L.bolts.straight + L.bolts.bent;
      if (L.plan === 'fight' || !L.plan && L.haul > 0) { row(`${K?.facts?.slate ? 'Auntie' : 'The siege engine'}: ${L.haul >= 1 ? 'on the green' : L.stuck ? 'stuck in a rut' : L.haul > 0 ? pct(L.haul) + ' of the way' : L.sheets ? 'under the washing' : 'ready to pull'}`, L.haul >= 1); row(`Bolts: ${made || 'none'}${L.boltWork > 0 ? ` (next ${pct(L.boltWork)})` : ''}`, made); }
      if (L.plan === 'water') for (const [h, n] of [['goose', 'The Goose'], ['smithy', 'The smithy'], ['watch', 'The watch house']]) row(`${n}: ${L.wet[h] >= C.SOAKED ? 'soaked' : pct(L.wet[h] / C.SOAKED)}`, L.wet[h] >= C.SOAKED);
      const egg = !!K?.facts?.egg; if (L.plan === 'keep' && egg) row(`Egg: ${L.egg.where === 'hearth' ? 'by the fire, ' + C.warmth(L.egg.warm) : 'not by the fire yet'}`, L.egg.where === 'hearth');
      if (L.plan === 'hatch') { row(`Fire: ${!L.forge.lit ? 'out' : C.fireColour(L.forge.heat)}. Charcoal: ${L.forge.coal < .15 ? 'none' : Math.ceil(L.forge.coal) + ' sack' + (L.forge.coal > 1 ? 's' : '')}`, L.forge.heat >= C.WHITE && L.forge.coal > .7); if (egg || L.egg.where === 'forge') row(`Egg: ${L.egg.where === 'forge' ? pct(L.egg.warm) + ' ready' : 'not in the forge'}`, L.egg.where === 'forge'); }
      el.slate.innerHTML = `<b>${L.plan ? 'Tonight: ' + C.planName(K, L.plan).toLowerCase() : 'Tonight'}</b>${rows.join('')}`;
    },
    card(html, cls, { white = false, auto = 0 } = {}) {
      closeCard?.(); ui.cardAt = performance.now(); return new Promise(done => { let t = 0; el.card.className = white ? 'white' : ''; el.card.style.display = 'flex'; document.body.classList.add('dm-card'); el.card.innerHTML = `<div class="in ${cls}">${html}</div>`;
        closeCard = () => { clearTimeout(t); closeCard = null; el.card.style.display = 'none'; document.body.classList.remove('dm-card'); const c = document.getElementById('chatInput'); if (c?.value.trim()) c.focus(); done(); }; el.card.onclick = e => { if (e.target === el.card || e.target.closest('.go')) closeCard?.(); }; if (auto) t = setTimeout(() => closeCard?.(), auto); });
    },
    next() { closeCard?.(); },
    async pages(list, title, foot = '') { const art = new URL('./art/cover.jpg', import.meta.url).href; await ui.card(`<img class="cover" alt="A painted book cover: a dragon looks in at the window of an inn" src="${art}"><p><button class="go">Open it</button></p>`, 'paper'); for (let i = 0; i < list.length; i++) { const [h, t] = list[i]; await ui.card(`<h2>${esc(title)}</h2><h3>${em(h)}</h3><p>${em(t)}</p>${i === list.length - 1 && foot ? `<p><i>${esc(foot)}</i></p>` : ''}<button class="go">${i < list.length - 1 ? 'Turn the page' : 'Close the book'}</button>`, 'paper'); await sleep(60); } },
    notebook(K, L, F, C) {
      if (closeCard) return closeCard(); const facts = Object.keys(K.facts).filter(f => F[f]).sort((a, b) => K.facts[a] - K.facts[b]), ev = C.EVENTS.filter(e => K.preds[e.id]);
      ui.card(`<h2>Notebook</h2><p>The ink does not fade at midnight. You do not know why.</p>${ev.length ? `<h3>Every evening</h3><ul>${ev.map(e => `<li>${C.fmt(e.at)}. ${em(e.note)}${L.done[e.id] ? ' (done)' : ''}</li>`).join('')}</ul>` : ''}${facts.length ? `<h3>What I know</h3><ul>${facts.map(f => `<li>${em(F[f])}</li>`).join('')}</ul>` : ''}${K.reckonings.length ? `<h3>How it ended</h3><ul>${K.reckonings.slice(-6).map(r => `<li>${C.evening(r.n)}: ${em(r.cause)}</li>`).join('')}</ul>` : ''}<button class="go">Close</button>`, 'paper');
    },
    async title() { await ui.card(`<h2>The Dragon Comes at Midnight</h2><p>Cold Supper, a Thursday. You are the porter who walked in at six with a crate of cheese on your back. You were paid, you had the goose, and you meant to leave in the morning.</p><p>It is six minutes to midnight.</p><p>Walk with W A S D or the arrow keys. E does whatever is written by it. You can also type to anyone.</p><button class="go">Begin</button>`, 'paper'); },
    async white(onOff, fire = false) { if (!root) return; if (onOff) el.white.classList.toggle('fire', fire); el.white.classList.toggle('on', onOff); await sleep(750); },
    reckoning(r, hint, C) { return ui.card(`<h2>${C.evening(r.n)}</h2><p>${em(r.cause)}</p>${r.standing.length ? `<p>Still standing: ${r.standing.map(esc).join(', ')}.${r.saved ? ' All of it. And it is six o\'clock.' : ''}</p>` : ''}<p>${r.learned ? `New in the notebook: ${r.learned}.` : 'Nothing new in the notebook.'}</p><p class="lead">${em(hint)}</p><button class="go">Six o'clock</button>`, 'chalk', { white: true, auto: 30000 }); },
    async credits(K, C) { await ui.card(`<img class="pic" alt="" src="${new URL('./art/dawn.jpg', import.meta.url).href}"><h2>Friday</h2><p>It took ${K.won === 1 ? 'one evening' : `${C.evening(K.won).slice(8)} evenings`}. It sneezes when it is happy. Nobody knows what it is called yet, but Midge has a list.</p>${K.reckonings.length ? `<p class="lead"><b>${C.evening(K.won)}: it hatched.</b></p><ul class="credits">${K.reckonings.map(r => `<li>${C.evening(r.n)}: ${em(r.cause)}</li>`).join("")}</ul>` : ''}<p>The plate by the back door is a very large plate now. It is empty every morning. So is the small one.</p><button class="go">Good morning</button>`, 'paper'); },
    dispose() { quiet?.disconnect(); document.body.classList.remove('dm-card'); document.documentElement.classList.remove('dm-on'); closeCard = null; clearTimeout(capT); clearTimeout(voiceT); root?.remove(); names?.remove(); css?.remove(); root = null; },
  };
  return ui;
}
