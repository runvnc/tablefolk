// endpoint-notice.mjs: the endpoint brain as a player meets it (app/llm_js/endpoint-check.js), on the rented box's Chrome.
//   CDP_PORT=9451 QA_BASE=http://localhost:8000 node tools/qa/endpoint-notice.mjs [--only=unset,wrong,find,works] [--run=endpoint-notice]
// unset: a model name saved with no address, on a page whose server runs no AI (the box's server has no key, like the
//        Worker): the notice, not "ready"; the top bar, Running now and the notice agree
// wrong: an address with nothing there (404): the notice with its reason
// find:  the setting from the notice and from Running now's "change", in the dragon game and in another world
// works: OpenRouter with the key from .env (never printed; given to the page, not to any log), qwen/qwen4-35b-a3b:
//        "ready", and characters answering from the model (needs --only=works or all)
import fs from 'node:fs';
import path from 'node:path';
import { HERE, ROOT, arg, connect, openWorld, sleep } from './lib.mjs';
const DIR = path.join(HERE, 'work', String(arg('run', 'endpoint-notice'))); fs.mkdirSync(DIR, { recursive: true });
const only = arg('only') ? String(arg('only')).split(',') : ['unset', 'wrong', 'find', 'works'];
const MODEL = 'qwen/qwen4-35b-a3b', OTHER = String(arg('other', 'free-two-by-the-hearth'));
const out = [], say = t => { console.log(t); out.push(t); fs.writeFileSync(path.join(DIR, 'log.txt'), out.join('\n')); };
const { page, close } = await connect({ width: 1280, height: 720 }), ev = (f, a) => page.evaluate(f, a);
const shot = n => page.screenshot({ path: path.join(DIR, n + '.png') }).then(() => say('  picture: ' + n + '.png'));
let KEY = '';
const scrub = s => KEY ? String(s).split(KEY).join('[key]') : String(s);
// the brain's settings, then the world opened with none named in the link (the player's own choice, remembered)
async function open(world, ep) {
  await openWorld(page, world, { model: 'none' }).catch(e => say('  (first open: ' + e.message.slice(0, 80) + ')'));
  await ev(ep => { localStorage.setItem('tablefolk_model', 'endpoint'); localStorage.setItem('tablefolk_llm_endpoint', JSON.stringify(ep)); localStorage.removeItem('tablefolk_own_model'); for (const k of Object.keys(localStorage)) if (k.startsWith('tablefolkProbe:')) localStorage.removeItem(k); }, ep);
  await openWorld(page, world, { model: '' });
}
const state = () => ev(() => ({
  status: document.getElementById('brainStatus')?.textContent.trim(),
  notice: document.getElementById('brainProblem')?.querySelector('.bp-text')?.textContent || null,
  ready: !!window.tablefolk?.brainReady?.(),
  why: window.tablefolkBrainWhy,
  check: (window.tablefolkDiag?.notes?.() || []).filter(n => n.area === 'brain').map(n => n.text).slice(-6),
})).then(s => JSON.parse(scrub(JSON.stringify(s))));
async function waitFor(fn, ms = 60000, a) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(fn, a).catch(() => false)) return true; await sleep(500); } return false; }
async function runningNow() {
  await ev(() => window.tablefolkTabs?.show('settings')); await sleep(1800);   // (Running now redraws every 1.5 s while open)
  return scrub(await ev(() => document.querySelector('#runningNow .diag-row')?.innerText.replace(/\s+/g, ' ') || ''));
}
async function failCase(world, ep, tag) {
  await open(world, ep);
  const seen = await waitFor(() => !!document.getElementById('brainProblem'), 60000);
  await sleep(1500);
  const s = await state(); say(`${tag}: notice ${seen ? 'shown' : 'NOT shown'}; ready=${s.ready}\n  notice: ${s.notice}\n  top bar: ${s.status}\n  why: ${s.why}\n  notes: ${s.check.join(' | ')}`);
  if (s.ready || /ready/i.test(s.status)) say('  !! called ready');
  await shot(tag + '-1-notice');
  // the top bar shows the status when hovered (the dragon game hides it otherwise)
  await page.mouse.move(400, 18); await sleep(500); await shot(tag + '-2-topbar-hover'); await page.mouse.move(640, 400);
  say('  running now: ' + await runningNow()); await shot(tag + '-3-running-now');
  await ev(() => window.tablefolkTabs?.hide?.()); await sleep(400);
  return s;
}

try {
  KEY = (fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(/^OPENROUTER_API_KEY=["']?([^"'\n]+)/m) || [])[1] || '';
  const st = await ev(() => fetch('/api/status').then(r => r.json()).catch(() => null)).catch(() => null);
  say('this server: ' + JSON.stringify({ charactersKey: st?.characters?.key, site: st?.site }));
  if (only.includes('unset')) await failCase('dragon-midnight', { baseURL: '', apiKey: '', model: MODEL }, 'a-unset-dragon');
  if (only.includes('wrong')) await failCase('dragon-midnight', { baseURL: 'http://localhost:8000/nothing-here/v1', apiKey: 'sk-or-v1-thisisnotarealkey000000', model: MODEL }, 'b-wrong-dragon');
  if (only.includes('find')) {
    for (const world of ['dragon-midnight', OTHER]) {
      const tag = 'c-' + (world === 'dragon-midnight' ? 'dragon' : 'other');
      await open(world, { baseURL: '', apiKey: '', model: MODEL });
      await waitFor(() => !!document.getElementById('brainProblem'), 60000); await sleep(1000);
      await shot(tag + '-1-notice');
      await page.locator('#brainProblem [data-bp=open]').click(); await sleep(1500);
      const where = await ev(() => { const b = document.getElementById('charAI'), r = b?.getBoundingClientRect(); return { tab: document.querySelector('#charAIProv [aria-checked=true]')?.dataset.p, inSettings: !!b?.closest('#pane-settings'), visible: !!r && r.top < innerHeight && r.bottom > 0, focused: document.activeElement?.id }; });
      say(`${tag}: from the notice: ${JSON.stringify(where)}`); await shot(tag + '-2-setting-from-notice');
      await ev(() => window.tablefolkTabs?.hide?.()); await sleep(400);
      await ev(() => window.tablefolkTabs?.show('settings')); await sleep(600); await ev(() => document.querySelector('#pane-settings')?.scrollTo?.(0, 0));
      await shot(tag + '-3-running-now-change');
      await page.locator('#runningNow [data-diag=endpoint]').first().click(); await sleep(1500);
      const w2 = await ev(() => { const b = document.getElementById('charAI'), r = b?.getBoundingClientRect(); return { tab: document.querySelector('#charAIProv [aria-checked=true]')?.dataset.p, visible: !!r && r.top < innerHeight && r.bottom > 0 }; });
      say(`${tag}: from Running now's change: ${JSON.stringify(w2)}`); await shot(tag + '-4-setting-from-running-now');
      // fixed in the setting: the Qwen 4 preset, the key typed, "use these settings" (only in the other world, with a key)
      if (tag === 'c-other' && KEY && only.includes('works')) {
        // (Settings > The characters' AI, characters-ai.js: OpenRouter, the key pasted, Qwen 4 from the list)
        await page.locator('#charAIProv button[data-p=openrouter]').click(); await sleep(500);
        await page.locator('#charAIKeyOR').fill(KEY); await page.locator('#charAIKeyOR').dispatchEvent('change'); await sleep(500);
        await page.selectOption('#charAIPick', MODEL);
        await shot(tag + '-5-preset-filled');
        await page.locator('#charAIUse').click();
        const ok = await waitFor(() => !!window.tablefolk?.brainReady?.() && /ready/.test(document.getElementById('brainStatus')?.textContent || ''), 90000);
        const s = await state(); say(`${tag}: after "Use this for the characters": ready=${ok} status=${s.status} notice=${s.notice}`);
        await ev(() => window.tablefolkTabs?.hide?.()); await sleep(600); await shot(tag + '-6-ready-after-fix');
      }
    }
  }
  if (only.includes('works')) {
    if (!KEY) say('works: no OPENROUTER_API_KEY in .env: skipped');
    else for (const world of String(arg('worlds', OTHER + ',dragon-midnight')).split(',')) {
      const tag = 'd-works-' + (world === 'dragon-midnight' ? 'dragon' : 'other');
      await open(world, { baseURL: 'https://openrouter.ai/api/v1', apiKey: KEY, model: MODEL });
      const ok = await waitFor(() => !!window.tablefolk?.brainReady?.(), 90000);
      let s = await state(); say(`${tag}: ready=${ok} status=${s.status} notice=${s.notice}\n  notes: ${s.check.join(' | ')}`);
      await page.mouse.move(400, 18); await sleep(400); await shot(tag + '-1-ready'); await page.mouse.move(640, 400);
      // the characters on the model: their turns' answers, as the endpoint returned them
      // the capability check first (its answers are not the characters'), then a line said to someone and the answer
      await waitFor(() => (window.tablefolkDiag?.notes?.() || []).some(n => /capability check/.test(n.text)), 90000);
      if (world === 'dragon-midnight') { await page.locator('#dmCard .go').first().click().catch(() => {}); await sleep(2500); await ev(() => window.tablefolkDragon?.startAt({})); await sleep(6000); await page.locator('#dmCard .go').first().click({ timeout: 3000 }).catch(() => {}); await sleep(1500); await ev(() => window.tablefolkDragon?.talkTo('pike')); await sleep(2500); }   // (a fresh evening: the box's saved one may be at midnight)   // (an encounter: what is typed there goes to the model)
      const before = await ev(() => (window.tablefolkEndpointStats || []).length);
      await page.locator('#chatInput').click().catch(() => {}); await page.keyboard.type(world === 'dragon-midnight' ? 'Captain, why does everyone look so worried tonight?' : 'Ada, what are you two doing by the fire tonight?', { delay: 15 }); await page.keyboard.press('Enter');
      await waitFor(n => (window.tablefolkEndpointStats || []).slice(n).some(x => x.answerChars > 0), 60000, before);
      await sleep(5000); await shot(tag + '-2-answer');
      const turns = await ev(n => (window.tablefolkEndpointStats || []).slice(n).map(x => ({ ms: x.ms, tokens: x.completionTokens, answer: x.answer.slice(0, 200) })), before);
      say(`  after the line typed: ${turns.length} model calls`); for (const x of turns.slice(0, 6)) say('   TURN ' + scrub(JSON.stringify(x)));
      say('  chat: ' + scrub(await ev(() => (document.getElementById('dmLog') || document.getElementById('chatLog') || document.getElementById('messages'))?.innerText.replace(/\s+/g, ' ').slice(-500) || '')));
      const st2 = await ev(() => (window.tablefolkEndpointStats || []).map(x => ({ model: x.model, ms: x.ms, finish: x.finish, tokens: x.completionTokens, answer: x.answer.slice(0, 140) })));
      say(`  endpoint answers: ${st2.length}, with text ${st2.filter(x => x.answer).length}`); for (const x of st2.slice(-8)) say('   ' + scrub(JSON.stringify(x)));
      s = await state(); say(`  after: status=${s.status} notice=${s.notice}\n  notes: ${s.check.join(' | ')}`);
      say('  running now: ' + await runningNow()); await shot(tag + '-3-running-now'); await ev(() => window.tablefolkTabs?.hide?.());
    }
  }
} catch (e) { say('ERROR ' + scrub(e.stack || e)); await shot('error').catch(() => {}); }
// nothing of the key stays in the box's browser
await ev(() => { localStorage.removeItem('tablefolk_llm_endpoint'); localStorage.removeItem('tablefolk_own_model'); localStorage.removeItem('tablefolk_model'); }).catch(() => {});
await close();
