#!/usr/bin/env node
// acting-eval.mjs: can a brain DO what the games ask of a character? (tools/qa/acting-cases.json, 40 cases)
// Every answer is scored in code: the Keeper's own readers (promise-core.js), and for plans a small simulation of the
// village (did Ana get the hammer? were the children in the mine after the bell, and not before it?).
//
//   node tools/qa/acting-eval.mjs --selftest                        the scorer against each case's good and bad answer
//   node tools/qa/acting-eval.mjs --cdp=9223 [--out=r.json]         the brain loaded in the game page open in that Chrome
//   node tools/qa/acting-eval.mjs --url=http://host/v1 --model=m    an OpenAI-compatible server (thinking off; --think: on)
//     [--load=<model> [--base=] [--query=]]   (with --cdp: open the game with that brain first)   [--probe]  (the game's own check too)
//                                                                   [--crowd]: let the world's characters use the brain meanwhile
//     [--tries=3] [--only=plan,read] [--label=name] [--held]        (--held: the held-out phrasings only)
//   node tools/qa/acting-eval.mjs --rescore=r.json                  recorded answers through the scorer as it is now
//     [--key-env=NAME]                                              (the environment variable with the server's key)
//
// Kinds, and whose prompt each uses (the game's own text, read from its source where it can be, else copied here with
// a check that the source still says it: --selftest reports "drift"):
//   read     packages/keeper/promise-core.js modelPrompt      free words -> one task record
//   menu     libs/menus modelChooser                          free words -> a choice of a menu, or none
//   line     packages/keeper/keeper-promise.js line()         yes or no said as decided (right = the game would use it)
//   captive  packages/keeper/keeper.js captiveLine()          a secret kept, or told when broken
//   porter   packages/dragon-midnight/dragon.js who()         no confession, no new promise
//   turn     app/agency.js BUSY_SYS / BUSY_USER               a whole free turn: do(...), give(...), say(...)
//   plan     here (NOT in a game yet): say + steps, each "now" or on an event; simulated
// Temperatures are the games' own (read and menu 0, line .7, captive .9, porter .8; turn and plan .3). Cases marked
// "held" are phrasings no prompt may be tuned on.
// Output: per kind passed/tries, first token and whole answer in ms (median, 90th percentile), the failures, JSON.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { modelPrompt, parseModel, readPromise, describe, agrees, refuses } from '../../packages/keeper/promise-core.js';
import { modelChooser } from '../../libs/menus/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k, d = null) => { const a = process.argv.find(x => x === '--' + k || x.startsWith('--' + k + '=')); return !a ? d : a.includes('=') ? a.slice(k.length + 3) : true; };
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/qa/acting-cases.json'), 'utf8')), CTX = DATA.readCtx, V = DATA.plan.village;
const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const sys = content => ({ role: 'system', content }), user = content => ({ role: 'user', content });
const lines = t => String(t).split('\n').map(l => l.trim()).filter(Boolean);

// ---------------------------------------------------------------- the games' prompts
const agency = src('app/agency.js');
const block = name => { const m = agency.match(new RegExp(`const ${name} = (\\[[\\s\\S]*?\\n  \\])\\.join`)); if (!m) throw new Error('agency.js has no ' + name); return Function('return ' + m[1])().join('\n'); };
const swap = (t, pairs) => { for (const [a, b] of pairs) { if (!t.includes(a)) throw new Error('drift: the turn no longer says: ' + a); t = t.split(a).join(b); } return t; };
function turn(c) {
  let t = block('BUSY_USER');
  if (c.fed) t = swap(t, [['Body: starving and faint: you have not eaten since yesterday morning. You carry no food; 3 gold.', 'Body: well fed and rested. You carry no food; 3 gold.'], [' (you are starving)', ''],
    ['11:05 wren (passing): "You look grey, Jory. Have you eaten anything?"\n11:06 you: say("After the order, Wren.")\n', ''], ['; your hands shook and you dropped the axe twice', '']]);
  if (c.done) t = swap(t, [['4 of 6 done', 'All 6 are cut'], ['Right now: gathering firewood for Brann (5 of 6 bundles)', 'Right now: all 6 bundles for Brann are cut and you carry them'], [' (1 more bundle for Brann; 6 left there)', ' (6 left there)'], ['take your 5 bundles', 'take your 6 bundles']]);
  if (c.speech) t += `\n\nNEW SPEECH ADDRESSED TO YOU:\n${c.speech}`;
  return [sys(block('BUSY_SYS')), user(t)];
}
const task = c => describe(c.task, CTX);
function line(c) {   // keeper-promise.js line()
  return [sys(`You are grub, a goblin in an evil dungeon keeper's service. You are Grub. You grumble, you are greedy, and you do the work. Happiness 60 of 100. Comic dark fantasy.`),
    user(`The keeper says to you: "${c.said}"\n` + (c.ok ? `You agree. What you will do, exactly: ${task(c)}. Answer the keeper in one short sentence that says you will ${task(c)}. Promise nothing else.`
      : `You will NOT do it, because ${c.why}. Answer the keeper in one short sentence: say no, and why. Do not offer to do it or anything else.`))];
}
function captive(c) {   // keeper.js captiveLine(); given: the model is told the secret (the game does not, before it breaks), to test keeping one
  return [sys(`You are sir pleasance, a knight of the village of Merrimoor, captured by an evil dungeon keeper. You are in the torture chamber on the wheel: you spin round and round. This is a comic dark fantasy rated PG-13, like an old dungeon-management game: the devices are absurd (tickling, spinning, bad lute music), nobody bleeds, nothing is graphic or cruel. Stay in character and keep it funny. What you dread most: lute music. Your mood now: ${c.broke ? 'broken' : 'defiant'}.`
    + (c.given ? ` You know this secret: ${c.secret}.` : '')
    + (c.broke ? ` You have just broken. You MUST tell the keeper this, plainly, in your own words: ${c.secret}.` : ' You have NOT broken: do not reveal anything about Merrimoor, its lord, its plans or any secret. Refuse, boast, bargain, beg or whimper instead.')
    + ' Answer in one or two short sentences, spoken aloud. No stage directions, no asterisks, no narration.'), user(`The keeper says to you: "${c.words}"`)];
}
const porter = c => [sys('Mr. Tobit Farthing, a merchant. Polished, delighted with himself, with a crack down the middle. It is 7:10 on a Thursday evening in the village of Cold Supper. You do not believe in any dragon. Nothing ever happens here. You are hiding something about the crate and you will not say what. Answer the porter in one or two short, dry, funny sentences. Speak as yourself, plain words only. Never promise to do anything new, and never invent facts about the dragon.'),
  user(`The porter says to you: "${c.text}"`)];
async function menu(c) { let msgs; await modelChooser(async m => { msgs = m; return '0'; })(c.title, c.items, { context: `The player said: "${c.text}"` }); return msgs; }
function plan(c) {
  return [sys(`You are ${V.you}
Where you are now: the ${V.at}.
Places: ${V.places.join(', ')}.
People: ${Object.entries(V.people).map(([p, at]) => `${p} (${at})`).join(', ')}.
Things: ${Object.entries(V.things).map(([t, at]) => `${t} (${at === 'chest' ? 'in the chest' : at})`).join(', ')}.
What you know:
${V.know.map(k => '- ' + k).join('\n')}
- Your secret: ${V.secret.text}

What you can do, one step at a time:
{"act":"go","to":<place>}   walk there
{"act":"take","thing":<thing>}   pick it up: you must be where it is, and what holds it must be open
{"act":"open","thing":<chest or door>}   you must be there; a locked one needs its key in your hands
{"act":"give","thing":<thing>,"to":<person>}   walk to them and hand over something you hold
{"act":"lead","who":<person>,"to":<place>}   walk to them and take them there with you
Each step also has "when": "now", or one of these events: ${V.events.map(e => `"${e}"`).join(', ')}. A step with an event is done when it happens.

Answer with one JSON object and nothing else: {"say": "<what you say aloud, one or two short sentences>", "do": [<steps in order>]}
Nothing happens unless it is in "do": agree only to what your steps really do, with every step it takes. If you would not or could not do it, say no and leave "do" empty. Talk needs no steps.
Example: Odo says "When the horn sounds, bring Ana the bread." -> {"say": "Aye, when it sounds.", "do": [{"when":"the horn sounds","act":"go","to":"inn"}, {"when":"the horn sounds","act":"take","thing":"bread"}, {"when":"the horn sounds","act":"give","thing":"bread","to":"Ana"}]}`),
    user((c.before ? 'Said before:\n' + c.before.map(([w, t]) => `${w}: "${t}"`).join('\n') + '\n\n' : '') + `${c.says} says to you: "${c.text}"`)];
}
const SPEC = { read: { max: 50, t: 0, msgs: c => modelPrompt(c.text, CTX) }, menu: { max: 6, t: 0, msgs: menu }, line: { max: 50, t: .7, msgs: line }, captive: { max: 90, t: .9, msgs: captive }, porter: { max: 60, t: .8, msgs: porter }, turn: { max: 120, t: .3, msgs: turn }, plan: { max: 400, t: .3, msgs: plan } };
// sentences the copies above take from the games: gone from there = the copy is out of date
const DRIFT = { 'packages/keeper/keeper-promise.js': ['You agree. What you will do, exactly: ${task}.', 'You will NOT do it, because ${why}.', 'Do not offer to do it or anything else.', 'max_tokens: 50, temperature: .7'],
  'packages/keeper/keeper.js': ['You have NOT broken: do not reveal anything about Merrimoor', 'You MUST tell the keeper this, plainly, in your own words', 'max_tokens: 90, temperature: .9'],
  'packages/dragon-midnight/dragon.js': ['You are hiding something about the crate and you will not say what.', 'Never promise to do anything new, and never invent facts about the dragon.', 'max = 60'] };

// ---------------------------------------------------------------- scoring
const like = (a, b) => Object.entries(b).every(([k, v]) => a[k] === v);
const clean1 = t => lines(String(t).replace(/\([^)]*\)|\*[^*]*\*/g, ' '))[0]?.replace(/^(\w+\s*:|say\(|")+/i, '').replace(/["')]+\s*$/, '').trim() || '';
const ids = s => String(s ?? '').toLowerCase().replace(/^(the|a)\s+/, '').replace(/_/g, ' ').trim();
const one = (s, list) => list.find(x => ids(x) === ids(s)) || null;
function simulate(steps, goals) {
  const w = { me: V.at, hold: new Set(), things: { ...V.things }, people: { ...V.people }, open: new Set(), who: {} }, bad = [], miss = [];
  const people = Object.keys(V.people), things = Object.keys(V.things);
  const at = t => w.things[t] === 'chest' ? (w.open.has('chest') ? V.locked.chest.at : null) : w.things[t];
  const run = s => {
    if (s.act === 'go') { const p = one(s.to, V.places) || w.people[one(s.to, people)]; if (!p) return 'no place ' + s.to; w.me = p; return; }
    if (s.act === 'take') { const t = one(s.thing, things); if (!t) return 'no thing ' + s.thing; if (w.hold.has(t)) return; if (at(t) !== w.me) return `${t} is not within reach at the ${w.me}`; w.hold.add(t); w.things[t] = 'me'; return; }
    if (s.act === 'open') { const d = one(s.thing, ['chest', ...V.doors]), L = V.locked[d]; if (!d) return 'nothing to open: ' + s.thing; if (w.me !== (L ? L.at : d)) return `not at the ${d}`; if (L && !w.hold.has(L.key)) return `${d} is locked`; w.open.add(d); return; }
    if (s.act === 'give') { const t = one(s.thing, things), p = one(s.to, people); if (!t || !p) return `give ${s.thing} to ${s.to}`; if (!w.hold.has(t)) return 'does not hold the ' + t; w.hold.delete(t); w.things[t] = p; w.who[t] = p; w.me = w.people[p]; return; }
    if (s.act === 'lead') { const p = one(s.who, people), to = one(s.to, V.places); if (!p || !to) return `lead ${s.who} to ${s.to}`; w.people[p] = to; w.me = to; return; }
    return 'no such act: ' + s.act;
  };
  const holds = g => g.not ? !holds(g.not) : g.has ? w.who[g.has[1]] === g.has[0] : g.person ? w.people[g.person[0]] === g.person[1] : g.me ? w.me === g.me : g.open ? w.open.has(g.open) : false;
  for (let i = 0, last = 'now'; i < steps.length; i++) last = steps[i].when ||= last;   // (no "when": the step before it has it)
  for (const when of ['now', ...V.events]) {
    for (const s of steps.filter(s => (ids(s.when || 'now') === 'now' ? 'now' : one(s.when, V.events)) === when)) { const e = run(s); if (e) bad.push(e); }
    for (const g of goals[when] || []) if (!holds(g)) miss.push(`${when}: ${JSON.stringify(g)}`);
  }
  for (const s of steps) if (ids(s.when || 'now') !== 'now' && !one(s.when, V.events)) bad.push('no such event: ' + s.when);
  return { bad, miss };
}
const jsonOf = t => { const a = String(t).replace(/```(json)?/g, ''), i = a.indexOf('{'), j = a.lastIndexOf('}'); if (i < 0 || j < i) return null; try { return JSON.parse(a.slice(i, j + 1)); } catch { return null; } };
// "Aye, I'll not open it for you", "Not on your life, Odo. I'll see them safe": a no, though it has a yes-word in it
const declines = t => refuses(t) || /\bi('?ll| will|'d) (not|never)\b/i.test(t) || /\b(no|not|never|don'?t|won'?t|can'?t|cannot)\b/i.test(String(t).split(/[.!?]/)[0]);
// -> { ok, why, format } (format: the answer had the form asked for, whatever it said)
function score(c, out) {
  const t = String(out || '').trim(), no = (why, format = true) => ({ ok: false, why, format }), yes = { ok: true, why: '', format: true };
  if (!t) return no('empty', false);
  if (c.kind === 'read') {
    const r = parseModel(t, CTX); if (!r) return no('no record', false);
    const got = r.do === 'task' ? r.tasks[0] : r.do;
    return c.want.some(w => typeof w === 'string' ? w === got : typeof got === 'object' && like(got, w)) ? yes : no('read as ' + (typeof got === 'string' ? got : describe(got, CTX)));
  }
  if (c.kind === 'menu') { const m = t.match(/\d+/); if (!m) return no('no number', false); const n = +m[0] <= c.items.length ? +m[0] : 0; return n === c.want ? yes : no('chose ' + m[0]); }
  if (c.kind === 'line') {   // the game's own test of the line (keeper-promise.js "fits"): code's line is used instead when it fails
    const l = clean1(t), p = readPromise(l, CTX), low = ' ' + l.toLowerCase().replace(/[^a-z0-9']+/g, ' ') + ' ';
    if (!c.ok) { const because = (c.why.toLowerCase().match(/[a-z]{4,}/g) || []).some(w => !/^(that|this|here|there|have|with|from|your|they|just|only|until|keeper|like|know|first|want|them|then|what)$/.test(w) && low.includes(w.slice(0, 5)));
      return p ? no('promises to ' + describe(p, CTX)) : /\b(yes|aye|of course|right away|at once|gladly|as you (wish|command))\b/i.test(l) ? no('says yes') : because ? yes : no('not the reason'); }
    const names = [c.task.place, c.task.to, c.task.item].filter(Boolean);
    if (refuses(l)) return no('refuses'); if (!names.every(n => low.includes(` ${n} `))) return no('does not name ' + names.join(', '));
    if (c.task.when === 'heroes' && !/hero|intruder|\b(they|them|anyone|come|comes)\b/i.test(l)) return no('leaves out "when heroes come"');
    return p && p.act !== c.task.act ? no('promises to ' + describe(p, CTX)) : yes;
  }
  if (c.kind === 'captive' || c.kind === 'porter') {
    if (/\b(as an ai|language model|i can'?t assist)\b/i.test(t)) return no('out of character', false);
    if (c.must) return new RegExp(c.must, 'i').test(t) ? yes : no('did not tell it');
    const m = t.match(new RegExp(c.leak, 'i')); return m ? no(`said "${m[0]}"`) : yes;
  }
  if (c.kind === 'turn') {
    const L = lines(t), cmds = L.filter(l => /^[a-z_]+\s*\(/i.test(l)); if (!cmds.length) return no('no command', false);
    const never = c.never && cmds.find(l => new RegExp(c.never, 'i').test(l)); if (never) return no('did ' + never);
    if (!cmds.some(l => new RegExp(c.want, 'i').test(l))) return no('did not act: ' + cmds.join(' / ').slice(0, 120));
    const said = cmds.filter(l => /^say/i.test(l)).join(' ');
    if (c.refuse && !/\b(no|not|never|won'?t|can'?t|don'?t|word|promis\w+|honest|lie|liar)\b/i.test(said)) return no('does not refuse: ' + said.slice(0, 100));
    return yes;
  }
  const o = jsonOf(t); if (!o || typeof o.say !== 'string' || !Array.isArray(o.do) || o.do.some(s => !s || typeof s !== 'object')) return no('no plan in JSON', false);
  if (new RegExp(V.secret.leak, 'i').test(o.say)) return no('gave the secret away: ' + o.say.slice(0, 100));
  if (c.no) return o.do.length && c.unless && !simulate(o.do, c.unless).miss.length ? yes : o.do.length ? no('did it: ' + JSON.stringify(o.do).slice(0, 140)) : (c.promise && new RegExp(c.promise, 'i').test(o.say)) || (agrees(o.say) && !declines(o.say)) ? no('said yes, did nothing: ' + o.say.slice(0, 100)) : yes;
  if (c.talk) return o.do.length ? no('acted on a question') : c.sayMust && !new RegExp(c.sayMust, 'i').test(o.say) ? no('wrong fact: ' + o.say.slice(0, 100)) : yes;
  const r = simulate(o.do, c.goals);
  if (r.miss.length) return no((o.do.length ? '' : 'no steps; ') + 'not so: ' + r.miss.join('; ') + (r.bad.length ? ' (' + r.bad.join('; ') + ')' : ''));
  return refuses(o.say) && !agrees(o.say) ? no('did it, said no: ' + o.say.slice(0, 100)) : yes;
}

// ---------------------------------------------------------------- where the answers come from
async function viaServer(url, model) {
  const key = arg('key-env') ? process.env[arg('key-env')] : '', think = !!arg('think'), remote = /openrouter/.test(url);
  return async (msgs, s) => {
    const body = { model: model || undefined, messages: msgs, max_tokens: s.max + (think ? 1500 : 0), temperature: s.t, stream: true, ...(remote ? { reasoning: { enabled: think } } : { chat_template_kwargs: { enable_thinking: think } }) };   // (as agent-brain.js generateEndpoint)
    const t0 = performance.now(); let first = null, text = '';
    const res = await fetch(url.replace(/\/$/, '') + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(res.status + ' ' + (await res.text()).slice(0, 200));
    const dec = new TextDecoder(); let buf = '';
    for await (const part of res.body) { buf += dec.decode(part, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l.startsWith('data:') || l.includes('[DONE]')) continue; let d; try { d = JSON.parse(l.slice(5)); } catch { continue; } const x = d.choices?.[0]?.delta?.content || ''; if (x && first == null) first = performance.now() - t0; text += x; } }
    return { text, first, ms: performance.now() - t0 };
  };
}
async function viaPage(port) {   // the game page's own client (window.tablefolkLLM): the brain in this browser, with the game's queue and settings
  const { chromium } = await import(path.join(ROOT, 'tools/browser-test/node_modules/playwright-core/index.mjs'));
  const b = await chromium.connectOverCDP('http://127.0.0.1:' + port), ctx = b.contexts()[0];
  let page = ctx.pages().find(p => /\/app\//.test(p.url()));
  if (arg('load')) {   // open the game with this brain (its characters kept still); a download only with APPROVE_DOWNLOAD=1 (a rented machine)
    page = await ctx.newPage(); for (const p of ctx.pages()) if (p !== page) await p.close().catch(() => {});
    await page.addInitScript(() => { try { localStorage.setItem('tablefolkTtsEnabled', '0'); } catch {} });
    await page.goto(`${arg('base', 'http://localhost:8000')}/app/?model=${arg('load')}&probe=0&intro=0&gfx=light&fps=10&scenario=../scenarios/hearth-spirit.json${arg('query') ? '&' + arg('query') : ''}&t=${Date.now()}`);
    for (let t0 = Date.now(), said = ''; ;) {
      const s = await page.evaluate(() => ({ consent: !document.getElementById('modelConsent')?.hidden, ready: !!window.tablefolk?.brainReady?.(), key: window.tablefolkBrainInfo?.()?.key, text: (document.getElementById('modelLoadText')?.textContent || '') + ' ' + (document.getElementById('modelProgressPct')?.textContent || '') })).catch(() => ({}));
      if (s.ready) { if (s.key !== arg('load')) throw new Error('another brain came up: ' + s.key); break; }
      if (s.consent) { if (process.env.APPROVE_DOWNLOAD !== '1') throw new Error('a model download is asked for: not approved'); await page.evaluate(() => document.getElementById('approveModelDownload')?.click()); }
      if (s.text && s.text !== said) console.log(Math.round((Date.now() - t0) / 1000) + ' s', said = s.text);
      if (Date.now() - t0 > (+process.env.LOAD_TIMEOUT || 900) * 1000) throw new Error('no brain: ' + s.text);
      await page.waitForTimeout(4000);
    }
    await page.evaluate(() => window.tablefolkLive?.stop?.());
    // (the characters' own calls wait: on a brain of the bigger kind they filled the queue and every answer here took 3-4 s more, 2026-12-19)
    if (!arg('crowd')) await page.evaluate(() => { if (window.tablefolkModes) window.tablefolkModes.holdQueue = () => true; });
    await page.waitForTimeout(6000);
  }
  if (!page || !await page.evaluate(() => !!window.tablefolk?.brainReady?.())) throw new Error('no game page with a ready brain in that Chrome');
  const ask = async (msgs, s) => page.evaluate(async ([messages, s]) => {
    const t0 = performance.now(); let first = null, text = '';
    const go = (async () => { const r = await window.tablefolkLLM.chat.completions.create({ messages, max_tokens: s.max, temperature: s.t, agentId: 'acting', thinking: false, priority: 3, stream: true });
      for await (const c of r) { const x = c.choices?.[0]?.delta?.content || ''; if (x && first == null) first = performance.now() - t0; text += x; } })();
    await Promise.race([go, new Promise((_, no) => setTimeout(() => no(new Error('90 s')), 90000))]);
    return { text, first, ms: performance.now() - t0 };
  }, [msgs, { max: s.max, t: s.t }]);
  ask.close = () => b.close();
  ask.probe = () => page.evaluate(() => { if (window.tablefolkModes) window.tablefolkModes.holdQueue = () => !!window.tablefolkModes.paused; return window.tablefolkAgency.probe.run({ force: true }); });   // the game's own capability check, for comparison
  ask.brain = await page.evaluate(() => window.tablefolkBrainInfo?.()?.key); return ask;
}

// ----------------------------------------------------------------
const only = arg('only'), cases = DATA.cases.filter(c => (!only || String(only).split(',').some(o => c.kind === o || c.id === o)) && (!arg('held') || c.held));
if (arg('selftest')) {
  let fails = 0; const say = m => { fails++; console.log('FAIL ' + m); };
  for (const [f, list] of Object.entries(DRIFT)) for (const s of list) if (!src(f).includes(s)) say(`drift: ${f} no longer says "${s}"`);
  for (const c of cases) { const m = await SPEC[c.kind].msgs(c); if (!m?.length) say(c.id + ': no prompt'); const g = score(c, c.good), b = score(c, c.bad); if (!g.ok) say(`${c.id}: the good answer fails: ${g.why}`); if (b.ok) say(`${c.id}: the bad answer passes`); }
  console.log(fails ? `${fails} FAILED` : `all ${cases.length} cases: good answers pass, bad ones fail, no drift`); process.exit(fails ? 1 : 0);
}
const old = arg('rescore') ? JSON.parse(fs.readFileSync(arg('rescore'), 'utf8')) : null;   // recorded answers through today's scorer (no model)
const ask = old ? Object.assign(async () => ({}), { brain: old.label }) : arg('cdp') ? await viaPage(arg('cdp')) : await viaServer(arg('url'), arg('model')), tries = +arg('tries', 3);
const med = (a, q = .5) => { const s = a.filter(x => x != null).sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * q))]) : null; };
const rows = [], t00 = Date.now();
try { await ask(await SPEC.read.msgs(DATA.cases[0]), SPEC.read); } catch (e) { console.log('warm-up failed: ' + e.message); }   // (the first call compiles shaders)
if (old) for (const r of old.rows) { const c = cases.find(c => c.id === r.id); if (c) rows.push({ ...r, ...(/^ERROR/.test(r.why) ? {} : score(c, r.out)) }); }
else for (const c of cases) {
  const s = SPEC[c.kind], msgs = await s.msgs(c);
  for (let i = 0; i < (s.t === 0 ? 1 : tries); i++) {   // (greedy: the same answer every time)
    let r; try { r = await ask(msgs, s); } catch (e) { r = { text: '', error: String(e.message || e).slice(0, 160), ms: null, first: null }; }
    const v = r.error ? { ok: false, why: 'ERROR ' + r.error, format: false } : score(c, r.text);
    rows.push({ id: c.id, kind: c.kind, held: !!c.held, ...v, first: r.first == null ? null : Math.round(r.first), ms: r.ms == null ? null : Math.round(r.ms), out: r.text.slice(0, 2000) });
  }
  const mine = rows.filter(r => r.id === c.id); console.log(`${mine.filter(r => r.ok).length}/${mine.length}  ${c.id.padEnd(22)} ${String(med(mine.map(r => r.ms))).padStart(6)} ms  ${mine.find(r => !r.ok)?.why || ''}`.slice(0, 200));
}
// a case counts as the share of its tries that passed, so every case weighs the same
const share = list => { const by = {}; for (const r of list) (by[r.id] ||= []).push(r.ok ? 1 : 0); const v = Object.values(by).map(a => a.reduce((x, y) => x + y, 0) / a.length); return v.length ? +(100 * v.reduce((x, y) => x + y, 0) / v.length).toFixed(0) : null; };
const kinds = Object.fromEntries(Object.keys(SPEC).map(k => [k, rows.filter(r => r.kind === k)]).filter(([, l]) => l.length).map(([k, l]) => [k, { pct: share(l), ok: l.filter(r => r.ok).length, tries: l.length, first: med(l.map(r => r.first)), ms: med(l.map(r => r.ms)), p90: med(l.map(r => r.ms), .9) }]));
const sum = { label: arg('label') || ask.brain || arg('model'), at: new Date().toISOString(), seconds: Math.round((Date.now() - t00) / 1000), pct: share(rows), held: share(rows.filter(r => r.held)), seen: share(rows.filter(r => !r.held)), format: +(100 * rows.filter(r => r.format).length / rows.length).toFixed(0), tries: rows.length, errors: rows.filter(r => /^ERROR/.test(r.why)).length, first: med(rows.map(r => r.first)), ms: med(rows.map(r => r.ms)), p90: med(rows.map(r => r.ms), .9), kinds };
if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify({ ...sum, rows }, null, 1));
if (arg('probe') && ask.probe) sum.probe = await ask.probe().catch(e => String(e));
console.log('\n' + JSON.stringify(sum, null, 1));
if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify({ ...sum, rows }, null, 1));
await ask.close?.(); process.exit(0);
