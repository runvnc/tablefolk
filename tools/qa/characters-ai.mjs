// characters-ai.mjs: Settings, "The characters' AI" (app/characters-ai.js) as a player meets it, on the rented box's Chrome.
//   CDP_PORT=9461 QA_BASE=http://localhost:8000 node tools/qa/characters-ai.mjs [--only=panel,gemma,or,local,builder] [--run=characters-ai]
// panel:   the panel in Settings in the dragon game and in another world, each tab
// gemma:   a browser with the old automatic Gemma 4 26B default saved: moved to Qwen 4 once, and said; one picked by hand: kept
// or:      OpenRouter with the key from .env pasted (never printed: scrubbed from every line; cleared from the browser after),
//          Qwen 4 chosen from the list, used live (no reload), a character answering from it
// local:   the fake server (tools/qa/fake-openai.mjs, started on the box at :8080 beforehand) found by Detect, its second
//          model chosen, used live, a character answering; then the other model, live again; then back to the browser
// links:   Settings' links (Voice and speech, Graphics, This device, Messages) open their panes, and a setting in each changes
// builder: the world builder sees the shared key and server address, with its own model; one small world built on OpenRouter
// Every page load after the world opened counts as a reload, and is reported.
import fs from 'node:fs';
import path from 'node:path';
import { HERE, ROOT, BASE, arg, connect, openWorld, sleep } from './lib.mjs';
const DIR = path.join(HERE, 'work', String(arg('run', 'characters-ai'))); fs.mkdirSync(DIR, { recursive: true });
const only = arg('only') ? String(arg('only')).split(',') : ['panel', 'links', 'gemma', 'or', 'local', 'builder'];
const OTHER = String(arg('other', 'free-two-by-the-hearth'));
let KEY = '';
const scrub = s => KEY ? String(s).split(KEY).join('[key]') : String(s);
const out = [], say = t => { t = scrub(t); console.log(t); out.push(t); fs.writeFileSync(path.join(DIR, 'log.txt'), out.join('\n')); };
const { page, close } = await connect({ width: 1280, height: 860 }), ev = (f, a) => page.evaluate(f, a);
const shot = n => page.screenshot({ path: path.join(DIR, n + '.png') }).then(() => say('  picture: ' + n + '.png'));
let loads = 0; page.on('load', () => { loads++; });
async function waitFor(fn, ms = 60000, a) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(fn, a).catch(() => false)) return true; await sleep(500); } return false; }
const clean = () => ev(() => { for (const k of ['tablefolk_llm_endpoint', 'tablefolk_own_model', 'tablefolk_own_model_choice', 'tablefolk_model']) localStorage.removeItem(k); for (const k of Object.keys(localStorage)) if (k.startsWith('tablefolkProbe:')) localStorage.removeItem(k); });
async function open(world, seed = null, model = 'none') {
  await openWorld(page, world, { model: 'none' }).catch(e => say('  (first open: ' + e.message.slice(0, 80) + ')'));
  await clean(); if (seed) await ev(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); }, seed);
  await openWorld(page, world, { model });
  loads = 0;
}
// the panel in view: Settings open, scrolled to it
async function panel(provider) {
  await ev(p => window.tablefolkCharAI.open(p), provider); await sleep(900);
  await ev(() => document.getElementById('charAI').previousElementSibling.scrollIntoView({ block: 'start' })); await sleep(300);
}
const tab = p => page.locator(`#charAIProv button[data-p=${p}]`).click().then(() => sleep(700));
const now = () => ev(() => ({ line: document.getElementById('charAINow')?.innerText.replace(/\s+/g, ' '), button: document.getElementById('charAIUse')?.textContent, note: document.getElementById('charAIGoNote')?.textContent, status: document.getElementById('brainStatus')?.textContent.trim(), ep: JSON.parse(localStorage.getItem('tablefolk_llm_endpoint') || '{}'), model: localStorage.getItem('tablefolk_model') }))
  .then(s => { if (s.ep.apiKey) s.ep.apiKey = '(set)'; return s; });
const ready = () => waitFor(() => !!window.tablefolk?.brainReady?.() && /ready/.test(document.getElementById('brainStatus')?.textContent || ''), 90000);
// a line typed to a character, and the endpoint's answers that follow
async function talk(world, line) {
  await ev(() => window.tablefolkTabs?.hide?.()); await sleep(500);
  if (world === 'dragon-midnight') { await page.locator('#dmCard .go').first().click({ timeout: 3000 }).catch(() => {}); await sleep(2000); await ev(() => window.tablefolkDragon?.startAt?.({})); await sleep(5000); await page.locator('#dmCard .go').first().click({ timeout: 3000 }).catch(() => {}); await sleep(1500); await ev(() => window.tablefolkDragon?.talkTo?.('pike')); await sleep(2500); }
  const before = await ev(() => (window.tablefolkEndpointStats || []).length);
  await page.locator('#chatInput').click().catch(() => {}); await page.keyboard.type(line, { delay: 12 }); await page.keyboard.press('Enter');
  await waitFor(n => (window.tablefolkEndpointStats || []).slice(n).some(x => x.answerChars > 0 && !/^Hello\.?$/.test(x.answer)), 60000, before);
  await sleep(5000);
  const turns = await ev(n => (window.tablefolkEndpointStats || []).slice(n).map(x => ({ model: x.model, ms: x.ms, answer: x.answer.slice(0, 160) })), before);
  say(`  after "${line}": ${turns.length} model calls`); for (const x of turns.slice(0, 4)) say('   ' + JSON.stringify(x));
  say('  on screen: ' + await ev(() => (document.getElementById('dmLog') || document.getElementById('chatLog') || document.getElementById('messages'))?.innerText.replace(/\s+/g, ' ').slice(-300) || ''));
  return turns;
}

try {
  KEY = (fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(/^OPENROUTER_API_KEY=["']?([^"'\n]+)/m) || [])[1] || '';
  say('game at ' + BASE + '; this server runs the characters\' AI: ' + JSON.stringify(await page.goto(BASE + '/api/status').then(r => r.json()).then(j => j?.characters?.key).catch(() => '?')));

  if (only.includes('panel')) for (const world of ['dragon-midnight', OTHER]) {
    const tag = 'a-panel-' + (world === 'dragon-midnight' ? 'dragon' : 'other');
    await open(world);
    await panel(); say(`${tag}: ${JSON.stringify(await now())}`); await shot(tag + '-1-in-use');
    await tab('openrouter'); await shot(tag + '-2-openrouter');
    const opts = await ev(() => [...document.querySelectorAll('#charAIPick optgroup')].map(g => g.label + ': ' + [...g.children].slice(0, 5).map(o => o.value).join(', ')));
    say(`  OpenRouter's list: ${opts.join(' | ')}; chosen ${await ev(() => document.getElementById('charAIPick').value)}`);
    await tab('custom'); await sleep(1500); await shot(tag + '-3-local');
    await tab('browser'); await shot(tag + '-4-browser');
  }

  if (only.includes('links')) for (const world of ['dragon-midnight', OTHER]) {
    const tag = 'f-links-' + (world === 'dragon-midnight' ? 'dragon' : 'other');
    await open(world);
    await ev(() => window.tablefolkTabs.show('settings')); await sleep(600);
    await ev(() => document.querySelector('#rail .rail-btn[data-tab=settings]')?.scrollIntoView()); await shot(tag + '-0-settings-cog');
    for (const [open, change] of [['voice', '#ttsVolume'], ['graphics', '#gfxThinkFps'], ['device', '#modelSource'], ['messages', '']]) {
      await ev(() => { window.tablefolkTabs.show('settings'); document.querySelector('.settings-links')?.scrollIntoView({ block: 'center' }); }); await sleep(500);
      await page.locator(`.settings-links button[data-open=${open}]`).click(); await sleep(800);
      const active = await ev(() => document.querySelector('#sidePanel .pane.active')?.id);
      let changed = '';
      if (change) changed = await ev(sel => { const e = document.querySelector(sel); if (!e) return 'no ' + sel; const was = e.value;
        if (e.tagName === 'SELECT') { const o = [...e.options].find(o => o.value !== was && !o.disabled); e.value = o.value; } else e.value = String(Math.max(0, +was - .3).toFixed(2));
        e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
        e.scrollIntoView({ block: 'center' }); return `${sel}: ${was} -> ${e.value}`; }, change);
      await sleep(600);
      say(`${tag}: ${open} -> active pane ${active}${changed ? '; ' + changed : ''}`); await shot(`${tag}-${open}`);
      if (change) await ev(([sel]) => { const e = document.querySelector(sel); return e?.value; }, [change]).then(v => say('  kept: ' + v));
    }
    await ev(() => localStorage.removeItem('tablefolkTtsVolume'));
  }

  if (only.includes('gemma')) {
    // what the old "use OpenRouter (signed in)" left: useForPlay on, Gemma written, no characters' model picked
    const FAKEKEY = 'sk-or-v1-0000notarealkey0000';
    await open(OTHER, { tablefolk_model: 'endpoint', tablefolk_llm_endpoint: { baseURL: 'https://openrouter.ai/api/v1', apiKey: FAKEKEY, model: 'google/gemma-4-26b-a4b-it' }, tablefolk_own_model: { provider: 'openrouter', apiKey: FAKEKEY, keys: { openrouter: FAKEKEY }, model: 'deepseek/deepseek-v4.1-flash-1017', models: { openrouter: 'deepseek/deepseek-v4.1-flash-1017' }, useForPlay: true } }, '');
    await sleep(4000); await panel();
    const s = await now(); say(`b-gemma-auto: ${JSON.stringify(s)}`); await shot('b-gemma-1-moved');
    const own = await ev(() => { const o = JSON.parse(localStorage.getItem('tablefolk_own_model')); return { builderModel: o.model, play: o.play, moved: o.playMoved, migrated: o.playMigrated }; });
    say(`  builder's model kept: ${JSON.stringify(own)}`);
    // Gemma picked by hand (a characters' model saved): left as it is
    await open(OTHER, { tablefolk_model: 'endpoint', tablefolk_llm_endpoint: { baseURL: 'https://openrouter.ai/api/v1', apiKey: FAKEKEY, model: 'google/gemma-4-26b-a4b-it' }, tablefolk_own_model: { provider: 'openrouter', keys: { openrouter: FAKEKEY }, useForPlay: true, play: { openrouter: 'google/gemma-4-26b-a4b-it' } } }, '');
    await sleep(4000); await panel();
    say(`b-gemma-picked: ${JSON.stringify(await now())}`); await shot('b-gemma-2-picked-kept');
    await clean();
  }

  if (only.includes('or')) {
    if (!KEY) say('or: no OPENROUTER_API_KEY in .env: skipped');
    else {
      await open(OTHER);
      await panel(); await tab('openrouter');
      await page.locator('#charAIKeyOR').fill(KEY); await page.locator('#charAIKeyOR').dispatchEvent('change'); await sleep(800);
      await page.selectOption('#charAIPick', 'qwen/qwen4-35b-a3b'); await sleep(400);
      say(`c-or before: ${JSON.stringify(await now())}`); await shot('c-or-1-key-and-qwen-chosen');
      await page.locator('#charAIUse').click(); await sleep(1500); await shot('c-or-2-switching');
      const ok = await ready(); await sleep(800);
      say(`c-or after: ready=${ok} reloads=${loads} ${JSON.stringify(await now())}`); await shot('c-or-3-in-use');
      await waitFor(() => (window.tablefolkDiag?.notes?.() || []).some(n => /capability check/.test(n.text)), 90000);
      say('  notes: ' + (await ev(() => (window.tablefolkDiag?.notes?.() || []).filter(n => n.area === 'brain').map(n => n.text).slice(-5))).join(' | '));
      await talk(OTHER, 'Ada, what are you two doing by the fire tonight?'); await shot('c-or-4-answer');
      say(`  reloads during the whole switch and talk: ${loads}`);
    }
  }

  if (only.includes('local')) {
    await open(OTHER);
    await panel(); await tab('custom');
    await page.locator('#charAIDetect').click();
    await waitFor(() => document.getElementById('charAIDetect')?.textContent === 'Detect', 60000); await sleep(800);
    say(`d-local detect: ${await ev(() => document.getElementById('charAIFound').innerText.replace(/\s+/g, ' ').slice(0, 300))}`);
    say(`  models: ${await ev(() => [...document.getElementById('charAIPick').options].map(o => o.value).join(', '))}`);
    await shot('d-local-1-detected');
    await page.selectOption('#charAIPick', 'fake-bard-3b'); await sleep(400);
    await page.locator('#charAIUse').click(); const ok = await ready(); await sleep(800);
    say(`d-local after use: ready=${ok} reloads=${loads} ${JSON.stringify(await now())}`); await shot('d-local-2-in-use');
    await talk(OTHER, 'Ada, who are you waiting for?'); await shot('d-local-3-answer');
    // the other model on the same server: live
    await panel(); await page.selectOption('#charAIPick', 'fake-tavern-7b'); await sleep(300);
    await page.locator('#charAIUse').click(); const ok2 = await waitFor(() => /fake-tavern-7b/.test(document.getElementById('brainStatus')?.textContent || '') && /ready/.test(document.getElementById('brainStatus')?.textContent || ''), 60000); await sleep(800);
    say(`d-local other model: ready=${ok2} reloads=${loads} ${JSON.stringify(await now())}`); await shot('d-local-4-other-model-live');
    await talk(OTHER, 'Ben, is the soup ready?'); await shot('d-local-5-answer-other-model');
    // back to the browser: live (the download question, not approved)
    await panel(); await tab('browser'); await page.locator('#charAIUse').click(); await sleep(5000);
    say(`d-local back to the browser: reloads=${loads} ${JSON.stringify(await now())}`); await shot('d-local-6-back-to-browser');
    say(`  download question: ${await ev(() => document.getElementById('modelLoadNotice')?.innerText.replace(/\s+/g, ' ').slice(0, 200))}`);
  }

  if (only.includes('builder')) {
    // the key and the server address set in the game's panel, then seen in the builder; its own model
    await open(OTHER); await panel(); await tab('custom');
    await page.locator('#charAIURL').fill('http://localhost:8080/v1'); await page.locator('#charAIURL').dispatchEvent('change'); await sleep(1500);
    if (KEY) { await tab('openrouter'); await page.locator('#charAIKeyOR').fill(KEY); await page.locator('#charAIKeyOR').dispatchEvent('change'); await sleep(500); }
    await shot('e-builder-0-set-in-game');
    await page.goto(BASE + '/builder'); await sleep(4000);
    await ev(() => { document.getElementById('ownBox').hidden = false; document.getElementById('ownBox').open = true; });
    await page.locator('#where button[data-w=own]').click().catch(e => say('  (no "own" choice: ' + e.message.slice(0, 80) + ')')); await sleep(800);
    await ev(() => { document.getElementById('ownBox').open = true; });
    await page.locator('#ownProv button[data-p=custom]').click(); await sleep(2500);
    say(`e-builder local: ${await ev(() => ({ url: document.getElementById('ownURL').value, model: document.getElementById('ownModel').value, note: document.getElementById('ownModelNote').innerText }))}`.replace('[object Object]', ''));
    say('  ' + JSON.stringify(await ev(() => ({ url: document.getElementById('ownURL').value, model: document.getElementById('ownModel').value, note: document.getElementById('ownModelNote').innerText.slice(0, 120) }))));
    await ev(() => document.getElementById('ownBox').scrollIntoView({ block: 'center' })); await shot('e-builder-1-local-shared');
    await page.locator('#ownProv button[data-p=openrouter]').click(); await sleep(2500);
    const b = await ev(() => ({ signed: document.getElementById('ownSigned').textContent ? '(a key)' : '(none)', model: document.getElementById('ownPick').value, play: document.getElementById('ownPlay').checked }));
    say('e-builder openrouter: ' + JSON.stringify(b)); await shot('e-builder-2-openrouter-shared');
    if (KEY && b.signed === '(a key)') {
      await ev(() => { const a = document.querySelector('[name=agent]'); if (a && a.checked) a.click(); });
      await page.locator('textarea[name=p]').fill('a tiny cottage with one baker and a cat');
      await page.locator('#f button.primary').first().click();
      const done = await waitFor(() => /\/app\/|done|built|Play/i.test(location.href + ' ' + (document.querySelector('.status, #status, .progress')?.textContent || '')) && !/waiting|writing|thinking/i.test(document.querySelector('.status, #status, .progress')?.textContent || ''), 240000);
      await sleep(2000); say(`  build: ${done ? 'finished' : 'not finished in 4 min'}; ${await ev(() => location.pathname + ' ' + (document.querySelector('.status, #status, .progress')?.textContent || '').replace(/\s+/g, ' ').slice(0, 200))}`);
      await shot('e-builder-3-built');
    }
  }
} catch (e) { say('ERROR ' + (e.stack || e)); await shot('error').catch(() => {}); }
// nothing of the key stays in the box's browser
await page.goto(BASE + '/app/style.css').catch(() => {});
await clean().catch(() => {});
say('cleared: ' + JSON.stringify(await ev(() => Object.keys(localStorage).filter(k => /own_model|llm_endpoint/.test(k))).catch(() => '?')));
await close();
