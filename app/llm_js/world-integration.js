import { cleanReply, wordCount } from './reply-clean.js?v=20261121b';
import { calledIn } from './addressed.js?v=20261219e';
import { createAgentBrainManager, getEndpointConfig, setEndpointConfig, endpointReadyText } from './agent-brain.js?v=20261220e';
import { serverAI, learnServerAI, problem as endpointProblem } from './endpoint-check.js?v=20261220c';
import { localClient } from '../../libs/brain/engines/openai.js';
import { installDevConsole } from './dev-console.js?v=20261220c';
import { clearModelCache as clearLiteRTCache, hasModelCached as hasLiteRTCached, litertClient } from '../../libs/brain/engines/litert.js';
import { clearModelCache as clearTJSCache, hasModelCached as hasTJSCached } from './model-loader-tjs-v2.js?v=20261219a';
import { hasBonsai2Cached, clearBonsai2Cache, bonsaiSees } from '../../libs/brain/engines/bonsai2.js';
import { hasLfm3Cached } from './lfm3-engine.js?v=20261030d';
import { modelSees } from '../model-sight.js?v=20261212c';
import { describeHardware, usableGB, setCardMemory } from '../../libs/device/index.js';
import { clearModelCache as clearWllamaCache, hasModelCached as hasWllamaCached } from './model-loader-wllama.js?v=20261219a';
import { clearModelCache as clearWllama3Cache, hasModelCached as hasWllama3Cached } from '../../libs/brain/engines/wllama.js';
import * as tablefolkModels from '../../libs/models/index.js';
const { setMirror, mirrorAllowed, on: onLibNote, sourcePreference, setSourcePreference, SOURCE_CHOICES } = tablefolkModels;

// The @tablefolk libraries (libs/) in the game: their mirror rule is
// tablefolk.world only; the game adds this repository's own server on
// localhost (the maintainer's tests). Classic scripts (the voice, speech
// input) ask window.tablefolkMirrorAllowed. Their notes go to "This device".
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) setMirror(true);
window.tablefolkMirrorAllowed = () => mirrorAllowed();
// the player's choice of download source (Settings → This device, diagnostics.js) and the
// download helpers for classic scripts (embed.js: downloadTracker)
window.tablefolkModels = tablefolkModels;
window.tablefolkModelSource = { get: sourcePreference, set: setSourcePreference, choices: SOURCE_CHOICES };
onLibNote(n => window.tablefolkDiag?.note?.(n.lib, n.text));

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function waitForWorld() {
  for (let i = 0; i < 300; i++) {
    if (window.tablefolk?.ready) return window.tablefolk;
    await sleep(100);
  }
  throw new Error('tablefolk API did not appear');
}

function el(id) { return document.getElementById(id); }

let modelNoticeDismissTimer = null;
// Last real percent seen during the current load. Loaders interleave plain
// text updates ("Model: ...", "initializing...") with percent updates; without
// this, every text-only update snapped the bar back to the indeterminate
// shuttle mid-download.
let modelNoticePercent = null;

function normalizeProgress(status) {
  if (status && typeof status === 'object') {
    const percent = Number.isFinite(Number(status.percent))
      ? Math.max(0, Math.min(100, Number(status.percent)))
      : null;
    return { text: String(status.text || ''), percent, phase: status.phase || '' };
  }
  const text = String(status || '');
  const source = text;
  const match = source.match(/(?:caching model|download(?:ing)?[^:]*|model)[^%]*?([0-9]{1,3}(?:\.[0-9]+)?)\s*%/i)
    || source.match(/([0-9]{1,3}(?:\.[0-9]+)?)\s*%/);
  return {
    text,
    percent: match ? Math.max(0, Math.min(100, Number(match[1]))) : null,
    phase: /download|caching/i.test(text) ? 'download' : '',
  };
}

function updateModelNotice(status, state = 'loading') {
  const notice = el('modelLoadNotice');
  if (!notice) return;
  const progress = normalizeProgress(status);
  const text = progress.text;
  clearTimeout(modelNoticeDismissTimer);
  notice.classList.remove('hidden', 'ready', 'error', 'determinate', 'consent', 'declined');
  if (state !== 'loading') notice.classList.add(state);
  if (state === 'loading') {
    if (progress.percent !== null) modelNoticePercent = progress.percent;
  } else {
    modelNoticePercent = null;
  }
  const percent = state === 'loading' ? modelNoticePercent : null;
  if (percent !== null) notice.classList.add('determinate');

  const title = el('modelLoadTitle');
  const detail = el('modelLoadText');
  const bar = el('modelProgressBar');
  const consent = el('modelConsent');
  if (consent) consent.hidden = true;
  if (title) title.textContent = state === 'ready' ? 'The characters are awake'
    : state === 'error' ? 'The characters\u2019 brain did not load'
    : progress.phase === 'download' || /download|caching/i.test(text) ? 'Downloading the characters\u2019 brain'
    : 'Waking the characters\u2026';
  if (detail) detail.textContent = text;

  if (bar) {
    bar.style.width = percent === null ? '' : `${percent}%`;
    const track = bar.parentElement;
    if (percent === null) track?.removeAttribute('aria-valuenow');
    else track?.setAttribute('aria-valuenow', String(Math.round(percent)));
  }
  const pctLabel = el('modelProgressPct');
  if (pctLabel) pctLabel.textContent = percent === null ? '' : `${Math.floor(percent)}%`;
  if (state === 'ready') {
    modelNoticeDismissTimer = setTimeout(() => notice.classList.add('hidden'), 3500);
  }
}

function setStatus(status, noticeState = null) {
  const progress = normalizeProgress(status);
  const text = progress.text;
  const node = el('brainStatus');
  if (node) node.textContent = text;
  // Setting up the model (its weights onto the GPU, then a warm-up) keeps the
  // GPU busy for several seconds: our frames queued behind it and each took
  // 1-6.5 s to appear (tools/browser-test/jank.mjs), a frozen picture. Hold
  // rendering meanwhile (app.js) under a small note: the page stays
  // responsive and the picture comes back at once, with nothing queued.
  if (/initializ|warming up|onto the graphics card|setting up the model/i.test(text)) window.tablefolkHoldRender?.(true, 'Waking the characters…');
  else if (/ready|fail|error|unavailable/i.test(text)) window.tablefolkHoldRender?.(false);
  if (noticeState) updateModelNotice(status, noticeState);
  else if (/ready/i.test(text)) updateModelNotice(status, 'ready');
  else if (/fail|error|unavailable/i.test(text)) updateModelNotice(status, 'error');
  else if (progress.phase || /load|download|cache|initializ|prepar|checking/i.test(text)) updateModelNotice(status, 'loading');
}

// A card sold with more than one memory size (RTX 4060 Ti: 8 or 16 GB) that the
// browser can't tell apart: the smaller is assumed (libs/device); the player says
// which here or in the This device pane, and the page reloads to pick again.
function cardMemoryAsk() {
  const hw = window.tablefolkDevice?.hw; if (!hw?.vramAsk || !hw.vramOptions?.length) return '';
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<span class="card-memory-ask">Your ${esc(hw.gpu)} comes with ${hw.vramOptions.join(' or ')} GB; this picked the model for ${hw.vramGB} GB. Which is yours? `
    + hw.vramOptions.map(gb => `<button type="button" onclick="tablefolkSetCardMemory(${gb})">${gb} GB</button>`).join(' ') + '</span>';
}
window.tablefolkSetCardMemory = gb => { const hw = window.tablefolkDevice?.hw; if (!hw?.gpu) return; setCardMemory(hw.gpu, gb); location.reload(); };

function showDownloadConsent(modelLabel, modelSize) {
  const notice = el('modelLoadNotice');
  const consent = el('modelConsent');
  if (!notice || !consent) return;
  // The subtitle and consent blurb used to be hardcoded to MiniCPM5-1B in
  // index.html, so picking any other model still advertised a "~1.2 GB
  // MiniCPM5-1B download". Drive both from the model actually selected.
  if (el('modelLoadSubtitle')) el('modelLoadSubtitle').textContent = `${modelLabel} runs locally on this device`;
  if (el('modelConsentText')) {
    el('modelConsentText').innerHTML = '<strong>Run the characters locally?</strong> This needs a one-time '
      + (modelSize ? `<b>${modelSize}</b> ` : '') + `${modelLabel} download.`
      + cardMemoryAsk();
  }
  clearTimeout(modelNoticeDismissTimer);
  modelNoticePercent = null;
  notice.classList.remove('hidden', 'ready', 'error', 'determinate', 'declined');
  notice.classList.add('consent');
  consent.hidden = false;
  if (el('modelLoadTitle')) el('modelLoadTitle').textContent = 'Optional local AI';
  if (el('modelLoadText')) el('modelLoadText').textContent = `${modelLabel} is not downloaded yet.`;
  if (el('brainStatus')) el('brainStatus').textContent = 'waiting for model download permission';
}

function showDownloadDeclined() {
  const notice = el('modelLoadNotice');
  if (!notice) return;
  notice.classList.remove('consent', 'ready', 'error', 'determinate');
  notice.classList.add('declined');
  if (el('modelConsent')) el('modelConsent').hidden = true;
  if (el('modelLoadTitle')) el('modelLoadTitle').textContent = 'Model download skipped';
  if (el('modelLoadText')) el('modelLoadText').textContent = 'The world still works. Open Agent brains and click load whenever you want.';
  if (el('brainStatus')) el('brainStatus').textContent = 'local brain not loaded';
}

let pendingConsentResolve = null;
function waitForDownloadConsent(modelLabel, modelSize) {
  // A consent prompt from an earlier call may still be pending - e.g. startup
  // auto-load asked about the model remembered in localStorage, then the user
  // picked a different one from the dropdown and clicked load. The old
  // {once:true} listeners were never removed, so a SINGLE click on
  // "Download & run" resolved BOTH promises and started two concurrent
  // manager.load() calls (two models in memory at once - the near-crash), while
  // the stale path printed the old model's name. Settle any stale prompt as
  // declined before opening a new one.
  if (pendingConsentResolve) {
    pendingConsentResolve(false);
    pendingConsentResolve = null;
  }
  // Already approved in this tab, and the page reloaded meanwhile (a graphics crash): the answer still holds.
  const okKey = 'tablefolk_download_ok:' + modelLabel;
  try { if (sessionStorage.getItem(okKey)) return Promise.resolve(true); } catch {}
  // Not over the welcome screen or a world's intro card: the visitor reads
  // the story and presses start first, then is asked about the download.
  return askConsent(modelLabel, modelSize).then(ok => { try { if (ok) sessionStorage.setItem(okKey, '1'); } catch {} return ok; });
}
// The question ducks while something else has the screen (it may have been
// asked before the welcome screen came up, and would sit on the intro card).
// A link's world is still opening too (scenario.js sets the flag): the question came up, then its intro card hid it, then it came back.
const linkOpening = () => !window.TABLEFOLK_LINK_OPENED && (/(?:^#|&)s(?:cenario)?=/.test(location.hash) || new URLSearchParams(location.search).has('scenario'));
// Not the loading cover or a link's world opening (since 2026-11-22): the question comes
// first, over the cover (style.css), so nothing interrupts the world once it is shown;
// a download that is approved still waits for its turn after the world has settled.
const busyScreen = () => !!document.querySelector('#scenarioEnd.intro:not([hidden])') || /\bwelcome-open\b/.test(document.documentElement.className);
function askConsent(modelLabel, modelSize) {
  showDownloadConsent(modelLabel, modelSize);
  const notice = el('modelLoadNotice');
  const duck = setInterval(() => notice?.classList.toggle('ducked', busyScreen()), 250);
  notice?.classList.toggle('ducked', busyScreen());
  return new Promise(resolve => {
    const approve = el('approveModelDownload');
    const decline = el('declineModelDownload');
    const cleanup = () => {
      clearInterval(duck); notice?.classList.remove('ducked');
      approve?.removeEventListener('click', onApprove);
      decline?.removeEventListener('click', onDecline);
    };
    function onApprove() { pendingConsentResolve = null; cleanup(); resolve(true); }
    function onDecline() { pendingConsentResolve = null; cleanup(); resolve(false); }
    pendingConsentResolve = (v) => { cleanup(); resolve(v); };
    approve?.addEventListener('click', onApprove);
    decline?.addEventListener('click', onDecline);
  });
}

// Hard guard against two model loads running at once, whatever the trigger.
// Loading two multi-hundred-MB models concurrently is what pushed the tab into
// OOM territory.
let loadInFlight = false;
async function loadModelOnce(manager, onBusy) {
  if (loadInFlight) {
    console.warn('[character] load already in progress - ignoring duplicate request');
    onBusy?.();
    return false;
  }
  loadInFlight = true;
  // the world's dressing waits meanwhile (app.js tablefolkDressGate)
  window.TABLEFOLK_MODEL_BUSY = true;
  try {
    await manager.load();
    return true;
  } finally {
    loadInFlight = false;
    window.TABLEFOLK_MODEL_BUSY = false;
  }
}

function appendLog(text) {
  window.tablefolk?.log?.(text);
}

// Transform a globalHistory entry like 'T3 folk1: folk1 walk n' into 'folk1 walks n'
// Also handles say entries like 'T3 folk1: folk1 say "hello" -> hello' into 'folk1 says hello'
// "RESULT OF YOUR LAST ACTION: sell("magic sword", 35) FAILED: ..." from the
// global history entries this turn added ('T5 mog: mog sell ... -> result').
// A result is FAILED when its handler said so (app.js fail(): the entry is
// marked) or, for handlers that only word it, when it reads like a failure.
const FAILURE = /\b(fail(ed|s)?|refused|can'?t|cannot|could not|couldn'?t|unable|nothing|not enough|has only|has no|there is no|no \w+( \w+)? (to|in sight)|found no|no (object|target|room)|is disabled|unknown command|blocked|in the way|too (spiritually )?heavy|already|is locked|is spent|not carrying)\b/i;
const failedResult = (world, e, result) => !!world.isFailedEntry?.(e) || FAILURE.test(result);
function ownActionResults(world, agentId, n) {
  const entries = (world.state?.globalHistory || []).slice(-Math.max(1, n)).filter(e => new RegExp('^T\\d+\\s+' + agentId + ':').test(e));
  const lines = [];
  for (const e of entries) {
    let body = e.replace(/^T\d+\s+[^:]+:\s*/, '');
    if (body.startsWith(agentId + ' ')) body = body.slice(agentId.length + 1);
    const arrow = body.indexOf(' -> ');
    const action = arrow >= 0 ? body.slice(0, arrow) : body, result = arrow >= 0 ? body.slice(arrow + 4) : '';
    if (/^(say|whisper)\b/.test(action)) continue;          // speech: nothing to report
    lines.push(result ? `${action} ${failedResult(world, e, result) ? 'FAILED' : 'worked'}: ${result.replace(/^\w+ (failed|refused):\s*/i, '')}` : `${action} done`);
  }
  return lines.length ? 'RESULT OF YOUR LAST ACTION: ' + lines.join('; ') : '';
}
function formatActionSummary(historyEntry) {
  if (!historyEntry) return 'turn resolved';
  // Strip the T# prefix: 'T3 folk1: folk1 walk n' -> 'folk1: folk1 walk n'
  let s = String(historyEntry).replace(/^T\d+\s+/, '');
  // Split into agent and action parts: 'folk1: folk1 walk n' -> agent='folk1', action='folk1 walk n'
  const colonIdx = s.indexOf(':');
  let agentId, action;
  if (colonIdx >= 0) {
    agentId = s.slice(0, colonIdx).trim();
    action = s.slice(colonIdx + 1).trim();
  } else {
    agentId = '';
    action = s;
  }
  // Remove redundant agent name from action if present: 'folk1 walk n' -> 'walk n'
  if (agentId && action.startsWith(agentId + ' ')) action = action.slice(agentId.length + 1);
  // Also strip the raw command form like 'folk1 walk(n)' -> 'walk(n)'
  if (agentId && action.startsWith(agentId)) action = action.slice(agentId.length).trim();
  // Results that are already a sentence about the actor ("give silk bundle ->
  // bram gives Traveller silk bundle") stand on their own; printing both
  // halves read "bram gives -> bram gives Traveller silk bundle".
  const arrow = action.indexOf(' -> ');
  if (agentId && arrow >= 0) {
    const result = action.slice(arrow + 4).trim();
    if (result.toLowerCase().startsWith(agentId.toLowerCase() + ' ')) return result;
  }
  // Conjugate common verbs: walk->walks, say->says, look->looks, etc.
  const verbMap = { walk: 'walks', say: 'says', whisper: 'whispers', look: 'looks', touch: 'touches', push: 'pushes', pull: 'pulls', carry: 'carries', drop: 'drops', throw: 'throws', dig: 'digs', build: 'builds', repair: 'repairs', panic: 'panics', spell: 'casts', goal: 'sets goal', give_quest: 'gives quest', give: 'gives', sell: 'sells', inventory: 'checks inventory', attack: 'attacks', wield: 'wields', cast: 'casts', steal: 'steals', bandage: 'bandages', sing: 'sings', workflow: 'starts routine' };
  const parts = action.split(/\s+/);
  if (parts.length > 0 && verbMap[parts[0]]) parts[0] = verbMap[parts[0]];
  action = parts.join(' ');
  // Clean up say text: 'says "hello" -> hello' -> 'says hello'
  action = action.replace(/"([^"]*)"\s*->\s*.*/, '$1');
  action = action.replace(/"([^"]*)"/, '$1');
  return agentId ? `${agentId} ${action}` : action;
}

function setCacheStatus(text) {
  const node = el('cacheStatus');
  if (node) node.textContent = text;
}

function getActiveEngine(manager) {
  return manager.getSupportedModels().find(m => m.key === manager.getModelKey())?.engine;
}

async function clearActiveModelCache(manager) {
  const engine = getActiveEngine(manager);
  if (engine === 'openai' || engine === 'none') return;
  if (engine === 'bonsai2') return clearBonsai2Cache();
  if (engine === 'litert-lm') return clearLiteRTCache(manager.getModelKey());
  if (engine === 'wllama') return clearWllamaCache(manager.getModelKey());
  if (engine === 'wllama3') return clearWllama3Cache(manager.getModelKey());
  return clearTJSCache(manager.getModelKey());
}

async function hasActiveModelCached(manager) {
  const engine = getActiveEngine(manager);
  if (engine === 'openai' || engine === 'none') return true; // nothing to download
  if (engine === 'bonsai2') return hasBonsai2Cached({ 'bonsai2-9b': '9B' }[manager.getModelKey()] || '27B');
  if (engine === 'lfm3') return hasLfm3Cached();
  if (engine === 'litert-lm') return hasLiteRTCached(manager.getModelKey());
  if (engine === 'wllama') return hasWllamaCached(manager.getModelKey());
  if (engine === 'wllama3') return hasWllama3Cached(manager.getModelKey());
  return hasTJSCached(manager.getModelKey());
}

function showPrompt(agentId, prompt, systemMessage) {
  const out = document.getElementById('promptOut');
  if (!out) return;
  out.textContent = `[AGENT: ${agentId}]\n\n[SYSTEM]\n${systemMessage}\n\n[USER]\n${prompt}`;
}

function syncSelectedBrainUI(world) {
  const g = world.getSelectedAgent?.();
  if (!g) return;
  const cfg = world.getBrainConfig(g.id);
  if (el('brainEnabled')) el('brainEnabled').checked = cfg.enabled !== false;
  if (el('brainStyle')) el('brainStyle').value = cfg.style || 'helpful character';
  if (el('agentPersonality')) el('agentPersonality').value = cfg.personality || '';
  if (el('fireballTemptation')) el('fireballTemptation').value = cfg.fireballTemptation ?? g.traits?.fireball ?? 50;
  if (el('chaosLevel')) el('chaosLevel').value = cfg.chaos ?? 1;
  if (el('agentQuest')) el('agentQuest').value = cfg.quest || '';
  if (el('agentGoal')) el('agentGoal').value = cfg.goal || '';
  if (el('agentTtsEnabled')) el('agentTtsEnabled').checked = cfg.ttsEnabled !== false;
  if (el('agentThinking')) el('agentThinking').checked = cfg.thinking === true;
  if (el('agentShowThoughts')) el('agentShowThoughts').checked = cfg.showThoughts !== false;
  if (el('agentGold')) el('agentGold').value = cfg.inventory?.gold ?? 0;
  if (el('agentItems') && document.activeElement !== el('agentItems')) el('agentItems').value = world.formatInventoryItems?.(cfg.inventory?.items) || '';
  if (el('agentTtsVoice')) el('agentTtsVoice').value = cfg.ttsVoiceId || 'builtin:alba';
}

function saveSelectedBrainUI(world) {
  const g = world.getSelectedAgent?.();
  if (!g) return;
  world.setBrainConfig(g.id, {
    enabled: el('brainEnabled')?.checked !== false,
    style: el('brainStyle')?.value || 'helpful character',
    personality: el('agentPersonality')?.value || 'helpful and friendly',
    fireballTemptation: Number(el('fireballTemptation')?.value || 50),
    chaos: Number(el('chaosLevel')?.value || 50),
    quest: el('agentQuest')?.value || '',
    ttsEnabled: el('agentTtsEnabled')?.checked !== false,
    thinking: el('agentThinking')?.checked === true,
    showThoughts: el('agentShowThoughts')?.checked !== false,
    inventory: { gold: Math.max(0, parseInt(el('agentGold')?.value, 10) || 0), items: world.parseInventoryItems?.(el('agentItems')?.value) || [] },
    ttsVoiceId: el('agentTtsVoice')?.value || 'builtin:alba',
  });
}

// Build the full agent prompt messages (system + history + command reminder +
// pending chat), reusing world.buildAgentPrompt. Extracted from runOneAgentTurn
// so the demo chat can build the same prompt without duplicating code.
// Earshot: characters only hear and see what happens closer than this many cells
// of them (scenario "earshot", default 6). Whispers reach only the player.
function earshot(world) { const e = +world.state?.earshot; return e > 0 ? e : 6; }
function within(a, b, r) { return a && b && Math.hypot(a.x - b.x, a.z - b.z) < r; }
// The player's words to one character are overheard by the others in
// earshot (of the player's avatar, or of the one spoken to): kept as context,
// marked as said to someone else, so they don't feel they must answer.
function overhear(world, g, who, text) {
  const src = world.getPlayerAvatar?.()?.root?.position || g.root.position, r = earshot(world);
  for (const other of world.getAgents()) {
    if (other.id === g.id || !within(other.root.position, src, r)) continue;
    const ocfg = world.getBrainConfig(other.id);
    ocfg.messages = (ocfg.messages || []).concat([{ role: 'user', content: `You overhear ${who} telling ${g.id}: ${text}` }]).slice(-40);
    world.setBrainConfig(other.id, ocfg);
  }
}

// Conversations between two characters end: after four lines with the player
// not involved, lines between them count as overheard for 120 s, each is told
// it has said its piece (mind.js card), and both are talked out with anyone
// but the player for a minute (back to their work: jobs.js).
// One conversation at a time per earshot group: while two characters are in
// an exchange (a line between them in the last 25 s), others within earshot
// of them start none (their lines to each other count as overheard, and
// their unprompted turns are muted); the player is always answered.
const convos = new Map();
const pairKey = (a, b) => [a, b].sort().join('|');
const CONVO_LINES = 4, CONVO_CLOSED_MS = 120000, CONVO_ACTIVE_MS = 25000, TALKED_OUT_MS = 90000;
const talkedOut = new Map();   // id -> until (performance.now())
const charById = id => window.TABLEFOLK_STATE?.characters?.find(q => q.id === id);
const posById = id => { const g = charById(id); return g ? (g.logicalPos || g.root.position) : null; };
// the conversations going on now: [{ a, b, n }]
function activeConvos() {
  const now = performance.now(), out = [];
  for (const [k, c] of convos) if (c.n > 0 && now - c.last < CONVO_ACTIVE_MS && now >= c.closedUntil) { const [a, b] = k.split('|'); out.push({ a, b, n: c.n }); }
  return out;
}
// the last line each character said (not to the player): someone else's line
// in the last 20 s within earshot, not said to this one, holds the floor too
const lastLine = new Map();   // id -> { at, to }
const FLOOR_MS = 30000;
// another pair is talking within earshot of this character (not counting a pair it is in), or someone else just spoke
function busyNear(id, r = 6) {
  const p = posById(id); if (!p) return false;
  const near = x => { const q = posById(x); return q && Math.hypot(q.x - p.x, q.z - p.z) <= r; };
  const now = performance.now();
  // the evening's social window in a gathering (socialHour): someone else's line holds the floor 10 s, not 30
  const floor = socialHour(id) ? 10000 : FLOOR_MS;
  return activeConvos().some(c => c.a !== id && c.b !== id && [c.a, c.b].some(near))
    || [...lastLine].some(([who, l]) => who !== id && l.to !== id && now - l.at < floor && near(who));
}
const isTalkedOut = id => (talkedOut.get(id) || 0) > performance.now();
// the evening's social window (17-21 on the clock) in a gathering (four or more with a mind within
// earshot): talk goes faster there (a shorter floor, a shorter talked-out time, quicker answers);
// a small room (the bakery's three) keeps the day's pace
function socialHour(id) {
  const hr = window.tablefolkClock?.running ? window.tablefolkClock.hour?.() : null; if (hr == null || hr < 17 || hr >= 21) return false;
  const p = posById(id); if (!p) return false;
  const P = window.tablefolkPlay, st = window.TABLEFOLK_STATE;
  return (st?.characters || []).filter(c => !c.defeated && !c._threat && !P?.isAnimal?.(c) && !P?.isHostile?.(c) && Math.hypot((c.logicalPos || c.root.position).x - p.x, (c.logicalPos || c.root.position).z - p.z) <= 6).length >= 4;
}
function convoLine(from, to) {
  const k = pairKey(from, to), now = performance.now(), c = convos.get(k) || { n: 0, last: 0, closedUntil: 0 };
  if (now < c.closedUntil) return false;   // closed: overheard
  if (now - c.last > 60000) c.n = 0;
  if (c.n === 0) {
    // a new conversation: not while either has just finished one, nor while another pair talks nearby
    if (isTalkedOut(from) || isTalkedOut(to)) return false;
    const others = activeConvos().filter(o => pairKey(o.a, o.b) !== k);
    // the speaker leaves its own conversation for this one: that one is over
    for (const o of others.filter(o => o.a === from || o.b === from)) { const oc = convos.get(pairKey(o.a, o.b)); if (oc) oc.n = 0; }
    if (busyNear(from)) return false;
  }
  convos.set(k, c);
  c.n++; c.last = now;
  if (c.n >= CONVO_LINES) {
    c.closedUntil = now + CONVO_CLOSED_MS; c.n = 0;
    // (in the evening's social window, in a gathering: talked out for 20 s only, so they turn to someone else)
    const out = socialHour(from) ? 20000 : TALKED_OUT_MS;
    talkedOut.set(from, now + out); talkedOut.set(to, now + out);
    // in a gathering at evening, a conversation that has ended holds the floor only 5 s more: the next pair may start
    if (socialHour(from)) {
      for (const x of [from, to]) { const l = lastLine.get(x); if (l) l.at = Math.min(l.at, now - FLOOR_MS + 5000); }
      setTimeout(() => { for (const x of [from, to]) { const l = lastLine.get(x); if (l) l.at = Math.min(l.at, performance.now() - FLOOR_MS + 5000); } }, 50);
    }
    for (const [x, y] of [[from, to], [to, from]]) { const g = charById(x), m = g && window.tablefolkMind?.mindOf(g); if (m) (m.pieceSaid ||= {})[y] = Date.now() + CONVO_CLOSED_MS; }
  }
  return true;
}
const SOCIAL_CMDS = new Set(['say', 'whisper', 'emote', 'eat', 'drink', 'give', 'sell', 'use']);
// a seat is the only thing used on a social turn
const SEATS = /\b(chair|stool|bench|sofa|armchair|throne|seat|log)\b/i;
// a short line (under four words) is only spoken as the answer to a yes/no question
function yesNoQuestion(line) {
  const t = String(line || '').replace(/^[^:]{0,40}\bsays\b[^:]{0,20}:\s*/i, '').trim();
  const last = (t.match(/[^.!?]*\?["'”]?\s*$/) || [''])[0].replace(/^["'“\s]+/, '').trim();
  return !!last && (/^(is|are|was|were|am|do|does|did|can|could|will|would|shall|should|have|has|had|may|might|must|isn't|aren't|don't|doesn't|didn't|won't|can't)\b/i.test(last) || /\b(right|yes or no|isn't it|aren't you|don't you|won't you|eh)\?/i.test(last));
}
// the player talking to one of them: their talks start afresh
function convoReset(id) { for (const k of [...convos.keys()]) if (k.split('|').includes(id)) convos.delete(k); talkedOut.delete(id); const g = charById(id), m = g && window.tablefolkMind?.mindOf(g); if (m) m.pieceSaid = {}; }
// jobs.js (evening talk, remarks) and live.js ask before starting a conversation
// A line spoken by code as the character's own (chatter.js templated lines,
// jobs.js evening lines): shown and voiced like any line, kept in its own
// history as say("..."), told to those in earshot. { to }: who it is said
// to (else app.js addresseeOf); { answer }: the one it is said to gets it as
// speech to answer (pendingChat, a model reply), else only as heard;
// { templated }: a short line from a pool, which holds no floor.
function speakAs(gOrId, text, { to = null, answer = false, templated = false } = {}) {
  const world = window.tablefolk, st = window.TABLEFOLK_STATE, g = typeof gOrId === 'string' ? charById(gOrId) : gOrId;
  if (!world || !g || g.defeated || !text) return false;
  g._spoke = null;
  const toG = to ? (to === 'player' ? st.playerAvatar : typeof to === 'string' ? charById(to) : to) : null;
  if (toG) g._sayTo = toG;
  try { window.say(g, text, true, { templated }); } finally { g._sayTo = null; }
  const sp = g._spoke; if (!sp) return false;   // dropped (a repeat)
  const cfg = world.getBrainConfig(g.id);
  cfg.messages = (cfg.messages || []).concat([{ role: 'assistant', content: `say(${JSON.stringify(String(text))})` }]).slice(-40);
  world.setBrainConfig(g.id, cfg);
  const addressed = answer && !!sp.to && sp.to !== 'player' && convoLine(g.id, sp.to);
  if (!templated && sp.to !== 'player') lastLine.set(g.id, { at: performance.now(), to: sp.to || null });
  const pn = world.playerName?.() || document.getElementById('chatName')?.value.trim() || 'the player', nameOf = id => id === 'player' ? pn : id;
  for (const other of world.getAgents()) {
    if (other === g || other.defeated || !within(other.root.position, g.root.position, earshot(world))) continue;
    if (window.tablefolkPlay?.isAnimal?.(other) || (window.tablefolkPlay?.isHostile?.(other) && !window.tablefolkPlay?.talksToo?.(other))) continue;
    const ocfg = world.getBrainConfig(other.id);
    if (addressed && sp.to === other.id) {
      ocfg.pendingChat = (ocfg.pendingChat || []).concat([`${g.id} says: ${text}`]).slice(-5);
      try { window.tablefolkMind?.event(other, 'heard', { who: g.id, text }); } catch {}
    } else {
      const heard = sp.to === other.id ? `${g.id} says to you: ${text}` : sp.to ? `You overhear ${g.id} telling ${nameOf(sp.to)}: ${text}` : `${g.id} says: ${text}`;
      ocfg.messages = (ocfg.messages || []).concat([{ role: 'user', content: heard }]).slice(-40);
    }
    world.setBrainConfig(other.id, ocfg);
  }
  return { to: sp.to, addressed };
}
window.tablefolkTalk = { activeConvos, busyNear, talkedOut: isTalkedOut, mayStart: id => !isTalkedOut(id) && !busyNear(id), spoke: (id, to) => lastLine.set(id, { at: performance.now(), to: to || null }), speak: speakAs, socialHour, reset: () => { convos.clear(); talkedOut.clear(); lastLine.clear(); } };
addEventListener('tablefolk-scenario-started', e => { if (!e.detail?.sub) window.tablefolkTalk.reset(); });
// every spoken line holds the floor (remarks and greetings from jobs.js too); the player's do not
addEventListener('tablefolk-say', e => { const d = e.detail || {}; if (!d.voiced || d.templated) return; const g = charById(d.agentId); if (!g || d.agentId === 'player' || g === window.TABLEFOLK_STATE?.playerAvatar) return; if (g._spoke?.whisper || g._spoke?.to === 'player') return; lastLine.set(g.id, { at: performance.now(), to: g._spoke?.to || null }); });
// a command as the "You could, right here" menu writes it: carry(note), give(bread, pip)
const cmdSig = c => (c.kind + '(' + String(c.target ?? c.item ?? c.arg ?? c.destinationText ?? c.emote ?? '') + ')').toLowerCase().replace(/["'\s]/g, '');
const HISTORY_KEEP = 12;
const SEED = new URLSearchParams(location.search).get('seed') || 'look';
// Simple mode (app.js isSimpleBrain): the last few things said, as plain talk.
// No seed, no reports of its own actions or corrections: a tiny model repeats
// those instead of answering. Six messages, and a short prompt: wllama reads a
// whole prompt again each turn.
const SIMPLE_HISTORY = 6;
// Whatever a tiny model wrote becomes one thing to do: an allowed command on a
// line of its own, else its first line of words. say(...), a speaker's name in
// front ("[Pilgrim]", "Oracle:"), stray tags and outer quotes all go.
const MAGIC = { fireball: 'spell.fireball', lightning: 'spell.lightning', spawn: 'spawn' };
const MAGIC_ANY = /\b(fireball|lightning|spawn)\s*\([^)\n]*\)?/gi;
function simpleReply(world, g, text, spoken = false) {
  const names = [g.id, world.playerName?.(), ...world.getAgents().map(a => a.id)].filter(Boolean).map(n => n.replace(/[^\w -]/g, '')).join('|');
  const speaker = new RegExp('^(\\[\\s*(' + names + ')\\s*\\]|(' + names + ')(\\s+says)?\\s*:)\\s*', 'i');
  const allowed = world.getAllowedCommands(g.id);
  // Spells and spawn (spells.js) wherever they are in the reply, with its
  // first words still said: "Behold! fireball(Pilgrim)". One not allowed, or
  // half written, is cut out unsaid.
  const magic = String(text || '').match(/\b(fireball|lightning|spawn)\s*\(([^()\n]*)\)/i);
  if (magic && allowed.includes(MAGIC[magic[1].toLowerCase()])) {
    const said = simpleReply(world, g, String(text).replace(magic[0], ' ').replace(MAGIC_ANY, ' '));
    return [said, magic[1].toLowerCase() + '(' + magic[2].trim() + ')'].filter(Boolean).join('\n');
  }
  // Lightning by word: a tiny model told "If someone insults you, write
  // lightning(you)" talks well but writes the command badly; it says "I shall
  // strike you with lightning!" instead. A reply that threatens lightning (not
  // "I cannot...") is said and then cast: at you, unless it names itself
  // ("me", "myself", its name): then the bolt finds the caster (spells.js). The Oracle, 2026-11-08.
  const NO = /\b(not|never|cannot|can't|won't|unable|no)\b[^.!?\n]{0,40}\blightning\b/i;
  if (!spoken && !magic && allowed.includes('spell.lightning') && /\blightning\b/i.test(String(text || '')) && !NO.test(String(text))) {
    const said = simpleReply(world, g, text, true);
    // at the one he's talking to, unless he names himself (then it is his own head)
    const self = /\b(me|myself|my own)\b/i.test(String(text)) || new RegExp('\\b' + g.id + '\\b', 'i').test(String(text));
    return [said, 'lightning(' + (self ? '' : 'you') + ')'].filter(Boolean).join('\n');
  }
  if (String(text || '').search(MAGIC_ANY) >= 0) text = String(text).replace(MAGIC_ANY, ' ');
  // a spell's bare name as the whole line ("Fireball!"): the command list read out, not said
  if (Object.values(MAGIC).some(k => allowed.includes(k))) text = String(text || '').split('\n').filter(l => !/^\W*(fireball|lightning|spawn)\W*$/i.test(l)).join('\n');
  for (let l of String(text || '').split('\n')) {
    l = l.trim();
    const act = l.match(/^(walk|give|sell|attack)\s*\(/i);
    if (act && allowed.includes(act[1].toLowerCase())) return l;
    l = l.replace(/^say\s*\(\s*/i, '').replace(/\)\s*$/, m => m && /^say\s*\(/i.test(text.trim()) ? '' : m).replace(/<\/?[a-z_|][^<>]*>/gi, '').trim();
    l = l.replace(/^["“']+/, '').trim();
    for (let p = ''; p !== l; ) { p = l; l = l.replace(speaker, '').replace(/^["“]+/, '').trim(); }
    l = l.replace(/["”]+$/, '').trim();
    if (/[\p{L}\p{N}]/u.test(l)) return l.replace(/^[a-z_]+\s*\(/i, m => /^say/i.test(m) ? '' : m);
  }
  return '';
}
function buildSimpleMessages(world, g, cfg, built) {
  const messages = [{ role: 'system', content: built.systemMessage }];
  // Alone with one person, no names at all: "[Pilgrim]" was copied into every reply.
  const crowd = !!built.commandReminder;
  const words = l => crowd ? String(l).replace(/^\[([^\]]+)\]\s*/, '$1: ') : String(l).replace(/^\[[^\]]+\]\s*/, '');
  // A reply that was only a command (fireball(you), spawn(gold)) is left out:
  // a tiny model copies its own last turns, and one spell became nothing but
  // spells from then on (The Oracle, 2026-11-08: 7 of 10 provoked replies).
  // The words that provoked it go too (the spell was the answer): kept, they
  // ran into the next question and provoked spell after spell.
  const onlyCommand = m => m.role === 'assistant' && /^\s*([a-z_]+\s*\([^)]*\)\s*)+$/i.test(String(m.content));
  const kept = [];
  // (and the command lines of a reply that also spoke are cut, its words kept)
  const CMD_LINE = /^\s*([a-z_]+\s*\([^)]*\)\s*)+$/i;
  for (let m of cfg.messages || []) {
    if (m.role === 'assistant' && !onlyCommand(m)) { const words = String(m.content).split('\n').filter(l => !CMD_LINE.test(l)).join('\n').trim(); m = words ? { ...m, content: words } : { ...m, content: 'x()' }; }
    if (onlyCommand(m)) { while (kept.length && kept[kept.length - 1].role !== 'assistant') kept.pop(); } else kept.push(m);
  }
  for (const m of kept.filter(m => m.role === 'assistant' || /^\[[^\]]+\]\s/.test(String(m.content))).slice(-SIMPLE_HISTORY)) {
    const text = m.role === 'assistant' ? String(m.content) : words(m.content), last = messages[messages.length - 1];
    if (last.role === m.role) last.content += '\n' + text; else messages.push({ role: m.role, content: text });
  }
  if (messages[1]?.role === 'assistant') messages.splice(1, 1);
  const pending = cfg.pendingChat || [], isEvent = l => /^\s*(\[event\]|\()/.test(String(l));
  // Approach notices ("Pilgrim comes up to you (2 steps south, ...)", senses.js)
  // are left out: a tiny model took them as something to answer (The Oracle).
  const events = pending.filter(isEvent).filter(l => !/\bcomes up to you\b/i.test(String(l))).map(l => String(l).replace(/^\s*\[event\]\s*/, '').replace(/^\((.*)\)$/, '$1'));
  const speech = pending.filter(l => !isEvent(l)).map(l => { const x = String(l).match(/^(.+?)\s+says:\s*(.*)$/); return x ? `[${x[1].trim()}] ${x[2]}` : String(l); });
  const said = speech.map(words).join('\n'), chatSuffix = [...events.map(e => '[happened] ' + e), ...speech].join('\n');
  cfg.pendingChat = []; world.setBrainConfig(g.id, cfg);
  // books.js: what its books say about the words just heard, right after them
  const book = window.tablefolkBooks?.urgentLines?.(g) || [];
  const text = [built.commandReminder, ...events, said || (events.length ? 'What do you say?' : 'Say something.'), ...book].filter(Boolean).join('\n');
  const last = messages[messages.length - 1];
  if (last.role === 'user') last.content += '\n' + text; else messages.push({ role: 'user', content: text });
  bookHistory(g, messages[messages.length - 1]);
  return { messages, chatSuffix: chatSuffix ? '\n\n' + chatSuffix : '' };
}
function buildAgentMessages(world, g, cfg) {
  const built = world.buildAgentPrompt(g, cfg);
  if (built.simple) return buildSimpleMessages(world, g, cfg, built);
  const { systemMessage, commandReminder } = built;
  const messages = [{ role: 'system', content: systemMessage }];
  // No seed exchange. It was 'God says: Are you ready my son?' /
  // say("Yes I am ready"), to show the reply format; it leaked into speech
  // ("Aye, I'm ready, God") and made every turn look like an answer to
  // speech. Now a neutral one ("(You look around.)" / look()): on the live
  // eval (bakery, 60 turns each) it gave 0 malformed replies, none 1
  // (?seed=none drops it).
  const hist = cfg.messages || [];
  if (SEED === 'look') { messages.push({ role: 'user', content: '(You look around.)' }); messages.push({ role: 'assistant', content: 'look()' }); }
  // Only the recent exchange: what matters for longer (feelings, memories,
  // goal) is in the state card (mind.js), so a small model isn't asked to
  // dig it out of a long history.
  // a big brain (mind.js tier "ambitious": 9B and up, online models) keeps twice as much
  // (and a character that decides for itself, agency.js guided or free)
  // (not above rails: free turns are many, and on a 12B every turn re-read a doubled history: 30-60 s a call on an RTX 3090)
  const keep = window.tablefolkMind?.tier?.(g) === 'ambitious' && (window.tablefolkAgency?.level?.(g) || 'rails') === 'rails' ? HISTORY_KEEP * 2 : HISTORY_KEEP;
  // The window moves 8 messages at a time, not one: a window sliding every
  // turn changed the prompt right after the system message, so the engine's
  // cached prefix (LiteRT, Bonsai) was lost each turn and the whole prompt
  // was read again (Bonsai 2 27B on an RTX 3060: 9-14 s a turn).
  let from = hist.length <= keep ? 0 : Math.floor((hist.length - keep) / 8) * 8;
  // Lean prompts (guided, free: app.js leanPrompt) anchor the window on a message instead: the stored history is cut
  // from the front in several places (slice(-40) on each line heard), so a window counted from the array's start moved
  // nearly every other turn (Inkling's free day: 39 of 84 turns could not reuse the character's own history). The
  // window starts at the anchor until it holds keep + 16 messages, then moves to the last `keep`: so a character's
  // turn repeats its previous prompt up to the last message about 7 turns in 8, and the engine that keeps it
  // (wllama-runner.js per-character slots; Bonsai's sessions) reads only what is new.
  if (world.leanPrompt?.(g) && new URLSearchParams(location.search).get('anchor') !== '0') {
    const a = cfg.histAnchor, same = m => a && m && m.role === a.role && m.content === a.content;
    let i = a ? hist.findIndex(same) : -1;
    if (i < 0 || hist.length - i > keep + 16) i = Math.max(0, hist.length - keep);
    from = i;
    const m = hist[from];
    if (!same(m)) { cfg.histAnchor = m ? { role: m.role, content: m.content } : null; world.setBrainConfig(g.id, { histAnchor: cfg.histAnchor }); }
  }
  for (const m of hist.slice(from)) {
    const last = messages[messages.length - 1];
    if (last && last.role === m.role) {
      last.content += '\n' + m.content;
    } else {
      messages.push({ role: m.role, content: m.content });
    }
  }
  let chatSuffix = '';
  if (cfg.pendingChat && cfg.pendingChat.length > 0) {
    // Things that happened ("[event] Ana attacks you", "(Ana gives you 5
    // gold.)") are told apart from what was said: under one "speech"
    // heading a punch read like a greeting.
    const isEvent = line => /^\s*(\[event\]|\()/.test(String(line));
    const events = cfg.pendingChat.filter(isEvent).map(l => String(l).replace(/^\s*\[event\]\s*/, '').replace(/^\((.*)\)$/, '$1'));
    // Convert 'God says: <text>' -> '[God] <text>' so the model has no 'says'
    // pattern to echo back (small models echo the prompt format).
    const speech = cfg.pendingChat.filter(l => !isEvent(l)).map(line => {
      const m = String(line).match(/^(.+?)\s+says:\s*(.*)$/);
      return m ? `[${m[1].trim()}] ${m[2]}` : line;
    }).join('\n');
    // No "answer with say()" here: pointing the model at say() made it talk
    // and forget the rest of its brief (a password it should react to with
    // give()). The system prompt already lists the commands.
    chatSuffix = (events.length ? '\n\nWHAT JUST HAPPENED:\n' + events.map(e => '- ' + e).join('\n') : '') + (speech ? '\n\nNEW SPEECH ADDRESSED TO YOU:\n' + speech : '');
    // skills' urgent cues (trade: what this offer means) right after the words
    const urgent = [...(window.tablefolkSkills?.urgentLines?.(g) || []), ...(window.tablefolkMind?.urgentLines?.(g) || []), ...(window.tablefolkBooks?.urgentLines?.(g) || [])];
    if (urgent.length) chatSuffix += '\n\n' + urgent.map(l => '-> ' + l).join('\n');
    // The player is right there: a 2B model sometimes talked about "Ana over
    // there" to Ana.
    const pn = world.playerName?.() || document.getElementById('chatName')?.value.trim();
    if (pn && speech.includes(`[${pn}]`)) chatSuffix += `\n(${pn} is standing with you and talking to you: answer ${pn} directly, as "you".)`;
    cfg.pendingChat = [];
    world.setBrainConfig(g.id, cfg);
  }
  // Whatever happened since this character's last reply (its action results,
  // other characters' actions, notes) goes after the map and right before the
  // new speech, where it's read in context, instead of ahead of the map.
  const lastMsg = messages[messages.length - 1];
  const hadSince = !!(lastMsg && lastMsg.role === 'user' && hist.length && hist[hist.length - 1].role === 'user');
  const since = hadSince ? messages.pop().content : '';
  // Endpoint KV-cache optimization (Strata, llama-server, vLLM): when chatting in place,
  // don't re-send the ~700-token ASCII map + state card every turn; only send the new speech/delta.
  const isEndpoint = window.tablefolkBrainInfo?.()?.engine === 'openai';
  const posKey = g?.root?.position ? `${Math.round(g.root.position.x)},${Math.round(g.root.position.z)}` : '';
  const skipReminder = isEndpoint && !!chatSuffix && hist.length > 0 && g._lastStatePos === posKey && (g._lastStateTurns || 0) < 6;
  const userContent = skipReminder
    ? ((since ? 'SINCE YOUR LAST TURN:\n' + since + '\n\n' : '') + chatSuffix.trim())
    : (commandReminder + (since ? '\n\nSINCE YOUR LAST TURN:\n' + since : '') + chatSuffix);
  if (isEndpoint) {
    if (skipReminder) g._lastStateTurns = (g._lastStateTurns || 0) + 1;
    else { g._lastStatePos = posKey; g._lastStateTurns = 0; }
  }
  messages.push({ role: 'user', content: userContent });
  bookHistory(g, messages[messages.length - 1]);
  return { messages, chatSuffix, sentUser: userContent, hadSince };
}
// books.js: a message carrying a book's passages is kept in the LiteRT worker's history (what a rebuilt
// conversation reads) as a short note instead (historyText, litert-worker.js runTurn). Only for that engine:
// an endpoint would send the extra field to the server.
function bookHistory(g, m) {
  if (!m || window.tablefolkBrainInfo?.()?.engine !== 'litert-lm') return;
  const h = window.tablefolkBooks?.forHistory?.(g, m.content);
  if (h != null) m.historyText = h;
}

const hasModelParam = () => new URLSearchParams(location.search).has('model');
// The scenario a link opens (scenario.js openFromUrl reads it too)
async function linkedScenario(world) {
  const m = location.hash.match(/(?:^#|&)s(?:cenario)?=([A-Za-z0-9_-]+)/), url = new URLSearchParams(location.search).get('scenario');
  if (url) return await (await fetch(url, { cache: 'no-cache' })).json();   // the file wins, as in scenario.js openLink
  if (m) return await window.tablefolkScenario?.decodeScenario(m[1]);
  return null;
}

// cfg was read before the model ran (seconds ago); what the world changed
// meanwhile (a blow landed, a weapon drawn by its own command, food eaten,
// an event told) must not be undone when the turn saves it back.
function freshen(world, g, cfg) {
  const now = world.getBrainConfig(g.id);
  for (const k of ['hp', 'maxHp', 'wielding', 'inventory', 'defeated', 'goal', 'mind', 'looted', 'wf', 'quest', 'hostileTo']) if (k in now) cfg[k] = now[k];
  const mine = cfg.pendingChat || [], theirs = now.pendingChat || [];
  cfg.pendingChat = [...theirs, ...mine.filter(x => !theirs.includes(x))].slice(-5);
}
async function main() {
  const world = await waitForWorld();
  el('dismissModelLoad')?.addEventListener('click', () => {
    el('modelLoadNotice')?.classList.add('hidden');
  });
  world.buildAgentMessages = (g, cfg) => buildAgentMessages(world, g, cfg);
  const manager = createAgentBrainManager({
    onStatus: setStatus,
    onDebug: () => {},
  });
  // Let the console's llm()/genmap() piggyback on this manager when it's
  // already sitting on the model they want, instead of loading a redundant
  // second copy of the same multi-GB weights.
  // One model call at a time, in order: the in-page engines keep one conversation cache, and
  // calls that overlapped (agency.js turns and picks, reflection, a reply) left one that never
  // returned and the living world stalled (Gemma 4 12B and Bonsai 2 27B on an RTX 3090, 2026-11-21)
  // (modes-core.js createQueue: the highest "priority" first, then in order: the player's conversation (2) goes
  // before queued background calls, an adventure encounter's turns (1) before the rest; a call already running
  // is never stopped; a turn started early in turn mode (-1) last)
  // Two at once for llama.cpp brains with parallel slots (agent-brain.js `parallel`: Inkling 2 Mini, SenseNova on the
  // wllama-fast build): its server reads and writes both in one graph (1.43x the tokens a second; brains.md "Two
  // characters' calls at once"); the player's call still goes first (modes-core.js). ?llmpar=N overrides.
  const parallelCalls = () => { const v = +new URLSearchParams(location.search).get('llmpar'); return v >= 1 ? v : manager.getSupportedModels().find(m => m.key === manager.getModelKey())?.parallel || 1; };
  { const decide = manager.decide.bind(manager), core = window.tablefolkModesCore;
    // (window.tablefolkDecideSecs: the model's own seconds per call, without the wait: agency.js budgets turns by it)
    // (a call that never comes back, Gemma 4 12B on LiteRT with an above-rails prompt, is given up after
    // two minutes: the caller gets an error and the world goes on instead of stopping for good; the engine is told
    // to stop it (litert.js cancels it in its worker) and the next call starts only once it has, or 10 s later)
    // (modes-core.js createModelCalls: the timeline of the last calls, window.tablefolkModelCalls, the debug panel's
    // Calls tab; a give-up's log line names what was ahead of it and what the engine is still on)
    const GIVE_UP = 120000;
    const timed = agent => { const t0 = performance.now(); return decide(agent).finally(() => { const a = window.tablefolkDecideSecs ||= []; a.push((performance.now() - t0) / 1000); if (a.length > 30) a.shift(); }); };
    // (?llmqueue=0: calls overlap as before, to diagnose an engine: tools/browser-test/llm-sweep.mjs)
    if (core?.createModelCalls && new URLSearchParams(location.search).get('llmqueue') !== '0') {
      // (hold: a living world paused while the player types, uses a tool or a menu, modes.js: background calls wait)
      const MC = core.createModelCalls({ decide: timed, slots: parallelCalls, hold: () => !!window.tablefolkModes?.holdQueue?.(), giveUpMs: GIVE_UP, graceMs: 10000,
        onChange: () => { try { window.dispatchEvent(new CustomEvent('tablefolk-model-calls')); } catch {} },
        onGiveUp: (c, line) => { console.warn('[model] ' + line); appendLog('model: ' + line); window.tablefolkDiag?.note?.('brain', line); } });
      manager.decide = agent => MC.decide(agent);
      window.tablefolkModelQueue = MC.queue; window.tablefolkModelCalls = MC;
    } }
  installDevConsole(() => manager);
  // The active brain (in-page LiteRT or an endpoint) as an OpenAI-style client:
  // tablefolkLLM.chat.completions.create({ messages, stream }) from anywhere.
  window.tablefolkLLM = localClient({
    // temperature 0 means greedy (the model's recommended sampling otherwise wins)
    // (thinking: true asks a model that reasons to think first: agency.js plans and emergencies, a small budget)
    generate: (messages, opts, onToken) => manager.decide({ messages, raw: true, agentId: opts.agentId || 'api', kind: opts.kind || (opts.agentId === 'pick' ? 'pick' : 'raw'), maxTokens: opts.max_tokens, temperature: opts.temperature, greedy: opts.temperature === 0, enableThinking: !!opts.thinking, priority: +opts.priority || 0, onToken: onToken ? t => onToken(t) : null }),
  }, { model: 'active-brain' });
  let running = false;
  let stepIndex = 0;
  window.addEventListener('tablefolk:clear-conversations', event => manager.clearConversations(event.detail?.agentId ?? null));
  window.addEventListener('tablefolk-thinking', event => {
    const { agentId, thinking } = event.detail || {};
    const t = String(thinking || '').replace(/\s+/g, ' ').trim();
    if (t) appendLog(`${agentId} thought: ${t.length > 400 ? t.slice(0, 400) + '…' : t}`);
    // The pending "thinking…" bubble always shows; the text only if enabled
    // (otherwise the pending bubble is cleared when the turn finishes).
    if (t && world.getBrainConfig(agentId)?.showThoughts !== false) world.showThought?.(agentId, t);
  });
  window.tablefolkBrainInfo = () => manager.getSupportedModels().find(m => m.key === manager.getModelKey());
  // Auto-load the brain on startup
  // Populate model selector
  const modelSelect = el('modelSelect');
  // The best model this device's graphics card holds (a first visit starts
  // with it; the picker marks it either way).
  // (from here until the brain is ready or not coming, the characters wait: live.js)
  window.TABLEFOLK_BRAIN_WAKING = true;
  const device = await manager.pickForDevice().catch(() => null);
  // Helper: check if the player already configured an OpenAI-compatible server (e.g. Strata in /world or Settings)
  function getSavedOpenAIEndpoint() {
    try {
      const ep = JSON.parse(localStorage.getItem('tablefolk_llm_endpoint') || '{}') || {};
      if (ep.baseURL) return ep;
      const own = JSON.parse(localStorage.getItem('tablefolk_own_model') || '{}') || {};
      if (own.baseURL) {
        const synced = { baseURL: own.baseURL, apiKey: own.apiKey || '', model: own.model || '' };
        localStorage.setItem('tablefolk_llm_endpoint', JSON.stringify(synced));
        try { setEndpointConfig(synced); } catch {}
        return synced;
      }
    } catch {}
    return null;
  }
  const lowOrZeroGpu = () => !!(window.TABLEFOLK_GFX?.cpu2d || window.TABLEFOLK_GFX?.ultralow);
  const userChoseEndpoint = () => { try { return localStorage.getItem('tablefolk_model') === 'endpoint'; } catch { return false; } };
  // A world linked with its own "defaultModel" starts on that brain: known
  // here, so the usual model is not loaded first only to be thrown away.
  const startKey = manager.getModelKey();   // what this player uses when a world names none
  const linked = await linkedScenario(world).catch(() => null);
  // a scripted world ("brain": "none") starts with no model: no download question
  if (linked?.brain === 'none') linked.defaultModel = 'none';
  const savedEp = getSavedOpenAIEndpoint();
  if ((lowOrZeroGpu() || userChoseEndpoint()) && savedEp && !hasModelParam()) {
    // Low/zero-GPU mode or user explicitly chose an OpenAI-compatible server (e.g. Strata):
    // never let a scenario's defaultModel (like /oracle's qwen1.5-0.5b) force an in-browser WebGPU model.
    manager.setModel('endpoint', false);
  } else if (lowOrZeroGpu() && !hasModelParam() && window.TABLEFOLK_GFX?.cpu2d) {
    // Zero-GPU CPU mode with no external endpoint configured: avoid forcing a WebGPU browser model
    if (linked?.defaultModel && linked.defaultModel !== 'none' && linked.defaultModel !== 'endpoint') linked.defaultModel = 'none';
    const curEng = manager.getSupportedModels().find(m => m.key === manager.getModelKey())?.engine;
    if (curEng && curEng !== 'openai' && curEng !== 'none') manager.setModel('none', false);
  } else if (linked?.defaultModel && !hasModelParam() && manager.getSupportedModels().some(m => m.key === linked.defaultModel)) {
    manager.setModel(linked.defaultModel, false);
  }
  // why this brain (for Settings, "Running now", and the This device pane)
  {
    let saved = null; try { saved = localStorage.getItem('tablefolk_model'); } catch {}
    const key = manager.getModelKey();
    window.tablefolkBrainWhy = hasModelParam() ? 'set by the link (?model=)'
      : linked?.defaultModel === key ? 'this world\'s own model'
      : saved === key ? 'your choice, remembered'
      : device?.key === key ? 'the best this graphics card holds' : 'the default';
    window.tablefolkDiag?.note('brain', (manager.getSupportedModels().find(m => m.key === key)?.label || key) + ': ' + window.tablefolkBrainWhy);
  }
  // freeGB: graphics memory left beside the chat model (the Breeze voice wants about 4)
  // (a getter: the brain may change after this, a world's own model or the player's pick)
  if (device) { Object.defineProperty(device, 'freeGB', { configurable: true, enumerable: true, get: () => { const m = manager.getSupportedModels().find(m => m.key === manager.getModelKey()); const modelUse = (m?.engine === 'openai' || m?.engine === 'none') ? 0 : (m?.memGB ?? m?.needGB ?? 3); const theoretical = Math.max(0, (usableGB(device.hw) || 0) - modelUse); const live = window.tablefolkLiveVRAM; return (live && live.freeGB != null && !live.capped) ? Math.min(theoretical, live.freeGB) : theoretical; } }); window.tablefolkDiag?.note('device', describeHardware(device.hw) + (device.hw?.memWhy ? ' (memory: ' + device.hw.memWhy + ')' : '') + '; ' + Math.round(device.freeGB * 10) / 10 + ' GB left beside the characters\' model' + (device.hw?.choiceWhy ? '; model choice: ' + device.hw.choiceWhy : '')); appendLog('device: ' + describeHardware(device.hw) + ' -> ' + device.key + ', ' + device.freeGB + ' GB free beside it'); window.tablefolkDevice = device; }
  // a brain that only just fits this card (tightGB, the 27B on 12 GB): Settings' picker, graphics (high -> medium on the
  // next load: graphics-settings.js reads tablefolkTightNow), the voice (no Breeze) and the game mode (adventure) follow it
  const tightOn = m => !!(m?.tightGB && usableGB(device?.hw) > 0 && usableGB(device.hw) < m.tightGB);
  window.tablefolkTightCard = () => tightOn(manager.getSupportedModels().find(m => m.key === manager.getModelKey()));
  try { const tm = manager.getSupportedModels().filter(tightOn).map(m => m.key); if (tm.length) localStorage.setItem('tablefolkTightModels', JSON.stringify(tm)); else localStorage.removeItem('tablefolkTightModels'); if (window.tablefolkTightCard()) localStorage.setItem('tablefolkTightNow', '1'); else localStorage.removeItem('tablefolkTightNow'); } catch {}
  if (window.tablefolkTightCard() && window.TABLEFOLK_GFX?.tightCapped) window.tablefolkDiag?.note('graphics', 'high graphics asked; medium with this brain on this card (it peaks within 0.3 GB of a 12 GB card at high)');
  if (modelSelect) {
    modelSelect.textContent = '';
    if (device?.hw) modelSelect.title = 'Brain model. This device: ' + describeHardware(device.hw);
    for (const m of manager.getSupportedModels()) {
      // Hidden models only appear if one was picked explicitly via ?model=.
      if (m.hidden && m.key !== manager.getModelKey()) continue;
      // fitGB: big models listed only where they fit (graphics memory known and enough)
      if (m.fitGB && m.key !== manager.getModelKey() && !(usableGB(device?.hw) >= m.fitGB)) continue;
      const opt = document.createElement('option');
      opt.value = m.key;
      opt.textContent = m.label + (tightOn(m) ? ' (' + m.tightNote + ')' : '') + (device?.key === m.key && m.needGB ? ' ✓ best fit for this device' : '');
      modelSelect.appendChild(opt);
    }
    modelSelect.value = manager.getModelKey();
    // scenario.js: a world's "defaultModel" (null: the player's usual one). ?model= wins;
    // not saved as the player's choice. Goes through the picker's load flow.
    let switchPersist = true;
    window.tablefolkUseModel = key => {
      if (hasModelParam() || window.TABLEFOLK_ART_MODE) return false;
      // In low/zero-GPU mode or when user chose an OpenAI endpoint, don't let a scenario force an in-browser WebGPU model
      if (lowOrZeroGpu() || userChoseEndpoint()) {
        const targetEng = manager.getSupportedModels().find(m => m.key === key)?.engine;
        if (targetEng && targetEng !== 'openai' && targetEng !== 'none') {
          if (getSavedOpenAIEndpoint()) { key = 'endpoint'; }
          else if (window.TABLEFOLK_GFX?.cpu2d) return false;
        }
      }
      const want = manager.getSupportedModels().some(m => m.key === key) ? key : usualModel();
      if (want === manager.getModelKey()) return false;
      if (![...modelSelect.options].some(o => o.value === want)) { const o = document.createElement('option'); o.value = want; o.textContent = manager.getSupportedModels().find(m => m.key === want).label; modelSelect.appendChild(o); }
      modelSelect.value = want; switchPersist = false;
      modelSelect.dispatchEvent(new Event('change'));
      return true;
    };
    function usualModel() { try { const s = localStorage.getItem('tablefolk_model'); if (s && manager.getSupportedModels().some(m => m.key === s && !m.hidden)) return s; } catch {} return startKey; }
    modelSelect.addEventListener('change', async () => {
      const newKey = modelSelect.value, persist = switchPersist; switchPersist = true;
      appendLog('switching model to ' + newKey);
      // Stop agents if running
      if (running) {
        running = false;
        el('stopBrains').disabled = true;
      }
      manager.setModel(newKey, persist);
      // Update load button text
      const loadBtn = el('loadBrains');
      if (loadBtn) loadBtn.textContent = 'load ' + (manager.getSupportedModels().find(m => m.key === newKey)?.label || newKey);
      // Disable controls until loaded
      el('startBrains').disabled = true;
      el('stepBrains').disabled = true;
      el('stopBrains').disabled = true;
      el('loadBrains').disabled = false;
      // Go straight into the load flow (download prompt if needed, then real
      // progress). This used to set "model switched ... - click load", which
      // the notice read as "loading" and showed as an endless busy bar while
      // nothing was happening.
      // The endpoint brain waits for its settings (the panel opens; "done" loads it).
      if (manager.getSupportedModels().find(m => m.key === newKey)?.engine === 'openai') { el('brainStatus') && (el('brainStatus').textContent = 'set the endpoint, then press done'); return; }
      el('brainStatus') && (el('brainStatus').textContent = 'switching to ' + (manager.getSupportedModels().find(m => m.key === newKey)?.label || newKey) + '…');
      el('loadBrains').click();
    });
  }
  // Endpoint brain settings (saved in this browser).
  {
    const saved = (() => { try { return JSON.parse(localStorage.getItem('tablefolk_llm_endpoint') || '{}') || {}; } catch { return {}; } })();
    const f = { baseURL: el('llmBaseURL'), apiKey: el('llmApiKey'), model: el('llmModel') };
    for (const [k, node] of Object.entries(f)) if (node) {
      node.value = saved[k] || '';
      node.addEventListener('change', () => {
        setEndpointConfig({ baseURL: f.baseURL?.value.trim(), apiKey: f.apiKey?.value.trim(), model: f.model?.value.trim() });
        appendLog('endpoint settings saved: ' + getEndpointConfig().baseURL);
      });
    }
    // The server's own list (OpenAI's GET /models: { data: [{ id }] }; this
    // server's proxy passes it through) fills a picker and the model field's
    // suggestions. Asked when the panel opens and when the address or key changes.
    let listedFor = '';
    async function listModels(force = false) {
      const cfg = getEndpointConfig(), key = cfg.baseURL + '|' + cfg.apiKey, status = el('llmModelStatus'), pick = el('llmModelPick');
      if (!pick || (!force && key === listedFor)) return; listedFor = key;
      // no address yet (tablefolk.world runs no AI of its own): nothing to ask, and the page's own /models is not a list
      if (!cfg.baseURL) { pick.textContent = ''; const o = document.createElement('option'); o.value = ''; o.textContent = '(no address yet)'; pick.appendChild(o); if (status) status.textContent = 'Paste your server\'s address or pick a preset; the model\'s name can be typed.'; return; }
      if (status) status.textContent = 'asking ' + cfg.baseURL + '/models…';
      try {
        const r = await fetch(cfg.baseURL + '/models', { headers: cfg.apiKey ? { Authorization: 'Bearer ' + cfg.apiKey } : {}, signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json(), list = (j.data || j.models || []).map(m => ({ id: m.id || m.name, name: m.name && m.name !== m.id ? m.name : '' })).filter(m => m.id).sort((a, b) => a.id.localeCompare(b.id));
        pick.textContent = ''; const none = document.createElement('option'); none.value = ''; none.textContent = list.length ? `(${list.length} models: choose one)` : '(the server lists none)'; pick.appendChild(none);
        const dl = el('llmModelList'); if (dl) dl.textContent = '';
        for (const m of list) {
          const o = document.createElement('option'); o.value = m.id; o.textContent = m.id; if (m.name) o.title = m.name; pick.appendChild(o);
          if (dl) { const d = document.createElement('option'); d.value = m.id; if (m.name) d.label = m.name; dl.appendChild(d); }
        }
        pick.value = list.some(m => m.id === f.model?.value.trim()) ? f.model.value.trim() : '';
        if (status) status.textContent = list.length ? `${list.length} models on this server (type in the model box to search)` : '';
      } catch (e) {
        listedFor = ''; pick.textContent = ''; const o = document.createElement('option'); o.value = ''; o.textContent = '(could not list models)'; pick.appendChild(o);
        if (status) status.textContent = 'could not list models: ' + (e.name === 'TimeoutError' ? 'no answer' : e.message) + ' (the model name can still be typed)';
      }
    }
    el('llmModelPick')?.addEventListener('change', e => {
      if (!e.target.value || !f.model) return;
      f.model.value = e.target.value;
      setEndpointConfig({ baseURL: f.baseURL?.value.trim(), apiKey: f.apiKey?.value.trim(), model: f.model.value.trim() });
      appendLog('endpoint model: ' + f.model.value);
    });
    el('llmModelRefresh')?.addEventListener('click', () => listModels(true));
    el('llmDetectBtn')?.addEventListener('click', async () => {
      const M = window.tfOwnModel, status = el('llmModelStatus'), b = el('llmDetectBtn');
      if (!M?.detect) { if (status) status.textContent = 'detector script not loaded yet'; return; }
      if (b) { b.disabled = true; b.textContent = 'Detecting…'; }
      if (status) status.textContent = 'Scanning local ports (Strata, llama-server, Ollama, LM Studio, vLLM, oMLX)…';
      try {
        const out = await M.detect({
          url: f.baseURL?.value.trim() || '',
          key: f.apiKey?.value.trim() || '',
          onAsk: () => { if (status) status.textContent = 'Allow local network access in the browser prompt…'; },
        });
        const results = Array.isArray(out?.results) ? out.results : [];
        const ok = results.find(r => r.status === 'ok');
        if (ok) {
          if (f.baseURL) f.baseURL.value = ok.base;
          const pickModel = (f.model?.value.trim() && ok.models?.includes(f.model.value.trim())) ? f.model.value.trim() : (ok.models?.[0] || '');
          if (f.model && pickModel) f.model.value = pickModel;
          setEndpointConfig({ baseURL: ok.base, apiKey: f.apiKey?.value.trim() || '', model: f.model?.value.trim() || '' });
          M.set({ provider: 'custom', baseURL: ok.base, apiKey: f.apiKey?.value.trim() || '', model: f.model?.value.trim() || '', useForPlay: true });
          if (modelSelect && modelSelect.value !== 'endpoint') { modelSelect.value = 'endpoint'; modelSelect.dispatchEvent(new Event('change')); }
          listedFor = '';
          await listModels(true);
          if (status) status.textContent = `Found ${ok.kind || 'OpenAI-compatible server'} at ${ok.base}${pickModel ? ' (' + pickModel + ')' : ''}`;
          appendLog(`detected ${ok.kind || 'server'} at ${ok.base}`);
        } else {
          const hit = results.find(r => r.status && r.status !== 'none');
          if (status) status.textContent = hit && M.why ? M.why(hit) : 'No local AI server answered on standard ports (8080, 8791, 8000, 1234, 11434, …).';
        }
      } catch (e) {
        if (status) status.textContent = 'Detect failed: ' + (e?.message || e);
      } finally {
        if (b) { b.disabled = false; b.textContent = 'Detect local server'; }
      }
    });
    el('llmOpenRouterBtn')?.addEventListener('click', () => {
      const M = window.tfOwnModel;
      if (!M?.signInOpenRouter) return;
      const savedOR = M.get('openrouter');
      if (savedOR?.apiKey) {
        if (f.baseURL) f.baseURL.value = 'https://openrouter.ai/api/v1';
        if (f.apiKey) f.apiKey.value = savedOR.apiKey;
        if (f.model && !f.model.value.trim()) f.model.value = savedOR.model || M.PLAY_MODEL || '';
        setEndpointConfig({ baseURL: 'https://openrouter.ai/api/v1', apiKey: savedOR.apiKey, model: f.model?.value.trim() || '' });
        if (modelSelect && modelSelect.value !== 'endpoint') { modelSelect.value = 'endpoint'; modelSelect.dispatchEvent(new Event('change')); }
        listModels(true);
      } else {
        M.signInOpenRouter();
      }
    });
    f.baseURL?.addEventListener('change', () => listModels());
    f.apiKey?.addEventListener('change', () => listModels());
    el('llmEndpointBox')?.addEventListener('toggle', e => { if (e.target.open) listModels(); });
    // presets: "base URL|model" fills the fields and saves them
    el('llmPreset')?.addEventListener('change', e => {
      const [url, model] = String(e.target.value || '').split('|'); if (!url) return;
      if (f.baseURL) f.baseURL.value = url === '/api/llm/v1' ? '' : url; if (f.model) f.model.value = model || '';
      // OpenRouter with your own key: the one signed in with on the world builder (worldgen-own.js), when the field is empty
      if (/openrouter\.ai/.test(url) && f.apiKey && !f.apiKey.value.trim()) { try { const own = JSON.parse(localStorage.getItem('tablefolk_own_model') || '{}'); const k = own.keys?.openrouter || (own.provider === 'openrouter' && own.apiKey); if (k) f.apiKey.value = k; } catch {} }
      setEndpointConfig({ baseURL: f.baseURL?.value.trim(), apiKey: f.apiKey?.value.trim(), model: f.model?.value.trim() });
      appendLog('endpoint preset: ' + getEndpointConfig().baseURL + ' ' + (model || ''));
      listModels();
    });
    // The fields live in a panel under the top bar while the endpoint brain is
    // picked (the ⚙ endpoint button), and in the Debug pane otherwise.
    const box = el('llmEndpointBox'), pop = el('endpointPop'), btn = el('endpointBtn'), home = box?.parentNode, next = box?.nextSibling;
    const isEndpoint = () => manager.getSupportedModels().find(m => m.key === manager.getModelKey())?.engine === 'openai';
    const showPop = on => {
      if (!box || !pop) return;
      if (on) { pop.appendChild(box); box.setAttribute('open', ''); listModels(); } else if (box.parentNode === pop) home?.insertBefore(box, next);
      pop.hidden = !on;
    };
    const syncEndpointUi = (open = false) => { if (btn) btn.hidden = !isEndpoint(); if (!isEndpoint()) showPop(false); else if (open) showPop(true); };
    btn?.addEventListener('click', () => showPop(pop.hidden));
    el('endpointDone')?.addEventListener('click', () => { showPop(false); if (isEndpoint() && !manager.isLoaded()) el('loadBrains')?.click(); });
    el('modelSelect')?.addEventListener('change', () => syncEndpointUi(true));
    syncEndpointUi(false);
    if (isEndpoint()) box?.setAttribute('open', '');
    // The way to the setting, from the notice when the endpoint fails (endpoint-check.js) and from Settings >
    // Running now ("change"): Settings, the box open and in view, the address field first when it is empty.
    window.tablefolkOpenEndpoint = () => {
      showPop(false);
      window.tablefolkTabs?.show?.('settings');
      if (box) { box.setAttribute('open', ''); listModels(); }
      setTimeout(() => { box?.scrollIntoView({ block: 'start', behavior: 'smooth' }); const first = !f.baseURL?.value.trim() ? f.baseURL : !f.model?.value.trim() ? f.model : null; first?.focus({ preventScroll: true }); }, 120);
    };
    // "use these settings": saved, the endpoint brain picked, and asked again (ready only once it answers)
    window.tablefolkRetryEndpoint = () => {
      if (!isEndpoint()) { manager.setModel('endpoint', true); if (modelSelect) modelSelect.value = 'endpoint'; syncEndpointUi(false); }
      if (manager.isLoaded()) manager.setModel('none', false), manager.setModel('endpoint', false);   // drop the old client: asked afresh
      el('loadBrains').disabled = false; el('loadBrains')?.click();
    };
    el('llmConnect')?.addEventListener('click', () => {
      setEndpointConfig({ baseURL: f.baseURL?.value.trim(), apiKey: f.apiKey?.value.trim(), model: f.model?.value.trim() });
      appendLog('endpoint settings saved: ' + (getEndpointConfig().baseURL || '(no address)'));
      window.tablefolkRetryEndpoint();
    });
    // This site's server runs no AI (tablefolk.world): its presets are not offered, and a blank address means none
    learnServerAI().then(has => {
      for (const o of el('llmPreset')?.options || []) if (o.value.startsWith('/api/llm/')) { o.disabled = !has; o.hidden = !has; }
      if (f.baseURL) f.baseURL.placeholder = has ? '/api/llm/v1 (this server\'s default)' : 'e.g. https://openrouter.ai/api/v1 or http://localhost:8080/v1';
      if (f.apiKey && !has) f.apiKey.placeholder = 'your key (OpenRouter: sk-or-...); blank for a server that needs none';
      if (f.model && !has) f.model.placeholder = 'the model\'s name on that server';
    });
  }
  // Initialize cache backend selector
  const backendSelect = el('cacheBackend');
  if (backendSelect) {
    backendSelect.value = 'opfs';
    backendSelect.disabled = true;
  }
  el('clearCache')?.addEventListener('click', async () => {
    setCacheStatus('clearing...');
    try {
      await clearActiveModelCache(manager);
      setCacheStatus('cache cleared');
      appendLog('model cache cleared');
      el('loadBrains').disabled = false;
    } catch (e) {
      setCacheStatus('clear failed: ' + e.message);
      appendLog('cache clear error: ' + e.message);
    }
  });
  // Check if model is already cached
  let cached = false;
  try {
    cached = await hasActiveModelCached(manager);
    setCacheStatus(cached ? 'model cached' : 'not cached');
  } catch {}
  const keyAtCheck = manager.getModelKey();

  const modelLabel = manager.getSupportedModels().find(m => m.key === manager.getModelKey())?.label || manager.getModelKey();
  const loadBtn = el('loadBrains');
  if (loadBtn) loadBtn.textContent = 'load ' + modelLabel;
  let shouldLoad = cached;
  // The brain is first in the start-up queue (loading.js): the voice and speech input
  // wait for it to finish (or be skipped) whatever the order they ask in. Until it is
  // ready (or not coming) the characters and the clock stand still (live.js).
  window.tablefolkLoading?.expect('brain');
  window.TABLEFOLK_BRAIN_WAKING = true;
  const brainDone = () => { window.TABLEFOLK_BRAIN_WAKING = false; window.tablefolkLoading?.release('brain'); try { window.dispatchEvent(new CustomEvent('tablefolk-brain-settled')); } catch {} };
  // Not awaited: the rest of main() wires the chat box, turns and buttons. It waited here for the download question
  // and the whole download, so for minutes (or for good, unanswered or failed) typing to anyone did nothing (2026-12-19).
  (async () => {
  if (window.TABLEFOLK_ART_MODE) {
    // Art review mode: never touch the multi-GB model, the renderer is what we
    // are looking at. Buttons stay disabled.
    shouldLoad = false;
    setStatus('local brain disabled (art review mode)');
    el('modelLoadNotice')?.classList.add('hidden');
    appendLog('art review mode: LLM load skipped');
  } else if ((getActiveEngine(manager) === 'transformers.js' || getActiveEngine(manager) === 'wllama3') && !window.tablefolkBrainInfo()?.autoLoad) {
    // GPU/WebGPU engines never auto-load, even if cached and even if this model
    // was the last one selected (localStorage remembers it). WebGPU inference
    // competes with the 3D renderer's own WebGPU context for GPU resources and
    // has caused hard browser crashes on some hardware - always require an
    // explicit click so a page refresh never silently triggers it.
    shouldLoad = false;
    setStatus(modelLabel + ' selected - click load to start (GPU engine, never auto-loads)');
    appendLog('GPU engine selected: skipping auto-load, click load manually');
  } else if (!cached) {
    shouldLoad = await waitForDownloadConsent(modelLabel, manager.getSupportedModels().find(m => m.key === manager.getModelKey())?.size);
    if (!shouldLoad) {
      showDownloadDeclined();
      appendLog('local model download skipped');
    }
  }

  if (!shouldLoad) brainDone();
  if (shouldLoad) try {
    // Re-read the label HERE rather than reusing the one captured before the
    // consent prompt: the user may have changed the dropdown while it was open.
    const liveLabel = manager.getSupportedModels().find(m => m.key === manager.getModelKey())?.label || manager.getModelKey();
    setStatus('waiting for the world to be shown: ' + liveLabel + ' loads next');
    // The model's set-up (weights onto the graphics card, warm-up) waits until the world
    // is built and shown (loading.js start-up queue, first in line): started beside the
    // world's own build both were slower, and the picture hitched (jank.mjs).
    const L = window.tablefolkLoading;
    // A model already in the browser's cache sets up under the loading cover, right after
    // the world is built (its warm-up holds the picture for seconds: better hidden than
    // frozen in view); at most 30 s, then the world shows and it finishes in view. A
    // download (asked first), an endpoint and ?art=1 start after the reveal as before.
    const eng = getActiveEngine(manager);
    // (?brainhold=1 only, for comparisons: by default the world shows first, as built, and the
    // model wakes over it with its own non-blocking notice)
    if (L && cached && eng !== 'openai' && eng !== 'none' && manager.getModelKey() === keyAtCheck && new URLSearchParams(location.search).get('brainhold') === '1') L.holdCover('brain', { step: 'Waking the characters', capMs: 30000 });
    if (L) await L.turn('brain');
    else for (let i = 0; i < 60 && !(window.tablefolkScenario?.active && window.TABLEFOLK_STATE?.playerAvatar); i++) await new Promise(r => setTimeout(r, 100));
    setStatus('auto-loading ' + liveLabel + '...');
    console.log(cached ? '[character] loading cached model...' : '[character] starting approved download...', liveLabel);
    if (!await loadModelOnce(manager)) { brainDone(); return; }
    console.log('[character] auto-load completed, enabling buttons...');
    el('startBrains').disabled = false;
    el('stepBrains').disabled = false;
    el('loadBrains').disabled = true;
    world.state.nextAgentId = world.getAgents()[0]?.id || null;
    appendLog('local brain auto-loaded: ' + modelLabel);
    setStatus(getActiveEngine(manager) === 'openai' ? endpointReadyText() : modelLabel + ' ready', 'ready');
    // (after the ready status: the picture's hold is off before the cover lifts)
    brainDone();
  } catch (err) {
    brainDone();
    console.error('[character] auto-load FAILED:', err);
    // the endpoint did not answer: its own words (endpoint-check.js), already on screen with the way to the setting
    if (err?.endpoint) { setStatus(err.message); el('modelLoadNotice')?.classList.add('hidden'); el('loadBrains').disabled = false; appendLog('endpoint check failed: ' + err.message); return; }
    window.tablefolkDiag?.note('brain', 'failed to load: ' + err.message);
    setStatus('The characters\u2019 model failed to load (' + String(err.message || err).replace(/\.$/, '') + '). Reload the page to try again, or play on without it.', 'error');
    el('loadBrains').disabled = false;
    appendLog('auto-load failed: ' + err.message);
    // The model this device was given could not run in this browser (a
    // kernel that does not compile): note it and start again with the next
    // best. Only for the device's own pick, and only for GPU errors.
    const failedKey = manager.getModelKey();
    let userChose = false; try { userChose = new URLSearchParams(location.search).has('model') || !!localStorage.getItem('tablefolk_model'); } catch {}
    if (!userChose && /ShaderModule|WGSL|GPUValidation|subgroup|Invalid (Buffer|Texture|BindGroup|CommandBuffer)/i.test(String(err?.message || err))) {
      try {
        const list = JSON.parse(localStorage.getItem('tablefolk_failed_models') || '[]');
        if (!list.some(f => f.key === failedKey && f.ua === navigator.userAgent)) { list.push({ key: failedKey, ua: navigator.userAgent, at: Date.now() }); localStorage.setItem('tablefolk_failed_models', JSON.stringify(list.slice(-8))); }
        window.tablefolkDiag?.note('brain', failedKey + ' cannot run in this browser: trying the next best model');
        setStatus(failedKey + ' cannot run in this browser: switching to the next best model…', 'busy');
        setTimeout(() => location.reload(), 1500);
      } catch {}
    }
  }
  })();

  world.onAgentSelected = () => syncSelectedBrainUI(world);
  // A sale changes gold/stock; refresh the character setup fields.
  world.onInventoryChanged = () => syncSelectedBrainUI(world);
  syncSelectedBrainUI(world);

  for (const id of ['brainEnabled', 'brainStyle', 'agentPersonality', 'fireballTemptation', 'chaosLevel', 'agentQuest', 'agentTtsEnabled', 'agentTtsVoice', 'agentThinking', 'agentShowThoughts', 'agentGold', 'agentItems']) {
    const node = el(id);
    if (node) node.addEventListener('change', () => saveSelectedBrainUI(world));
    if (node && (node.type === 'range' || node.type === 'text' || node.tagName === 'TEXTAREA')) node.addEventListener('input', () => saveSelectedBrainUI(world));
  }

  el('loadBrains')?.addEventListener('click', async () => {
    try {
      const cachedNow = await hasActiveModelCached(manager).catch(() => false);
      if (!cachedNow) {
        const cur = manager.getSupportedModels().find(m => m.key === manager.getModelKey());
        const approved = await waitForDownloadConsent(cur?.label || manager.getModelKey(), cur?.size);
        if (!approved) { showDownloadDeclined(); return; }
      }
      el('loadBrains').disabled = true;
      console.log('[character] manual load starting...');
      setStatus(cachedNow ? 'loading cached local brain...' : 'starting approved model download...');
      if (!await loadModelOnce(manager, () => setStatus('a model load is already running - wait for it to finish'))) {
        el('loadBrains').disabled = false;
        return;
      }
      console.log('[character] manual load completed, enabling buttons...');
      el('startBrains').disabled = false;
      el('stepBrains').disabled = false;
     world.state.nextAgentId = world.getAgents()[0]?.id || null;
      const lbl = manager.getSupportedModels().find(m => m.key === manager.getModelKey())?.label || manager.getModelKey();
      appendLog('local brain loaded: ' + lbl);
      setStatus(getActiveEngine(manager) === 'openai' ? endpointReadyText() : lbl + ' ready', 'ready');
    } catch (err) {
      el('loadBrains').disabled = false;
      if (err?.endpoint) { setStatus(err.message); el('modelLoadNotice')?.classList.add('hidden'); el('stepBrains').disabled = true; appendLog('endpoint check failed: ' + err.message); return; }
      setStatus('brain load error: ' + err.message);
      el('stepBrains').disabled = true;
      appendLog('brain load error: ' + err.message);
    }
  });

  // opt.prefetch: build the prompt and start the model call only (turn mode, modes.js: a turn started before the
  // player ends theirs); opt.lock: the turn lock's release, let go while the model writes (world.runAgentTurn)
  async function runOneAgentTurn(g, opt = {}) {
    const cfg = world.getBrainConfig(g.id);
    if (cfg.enabled === false || cfg.defeated) return false;
    // hostile characters fight with play.js's routine; mindless ones never
    // talk, an enemy with a mind (a necromancer, a bandit chief) talks when
    // spoken to or when the fight starts, with words only (say/whisper/emote:
    // its blows come from the routine, one a round)
    // an animal without a brain ("talks": true gives it one): spoken to, it only reacts
    if (window.tablefolkPlay?.isAnimal?.(g) && !window.tablefolkPlay?.isHostile(g)) {
      if (cfg.pendingChat?.length) {
        cfg.pendingChat = []; world.setBrainConfig(g.id, cfg);
        const SOUND = { cow: 'moos', bull: 'snorts and paws the ground', horse: 'whinnies', white_horse: 'whinnies', donkey: 'brays', dog: 'wags its tail and barks', husky: 'howls happily', fox: 'yips and darts away a little', deer: 'flicks its ears', stag: 'lifts its antlers', alpaca: 'hums', pig: 'oinks', sheep: 'bleats' };
        try { appendLog(`${g.id} ${SOUND[g.charModel] || 'looks at you'}.`); window.tablefolkReact?.voice(g, 'call'); } catch {}
      }
      return false;
    }
    const enemy = !!window.tablefolkPlay?.isHostile(g);
    if (enemy && !(window.tablefolkPlay?.talksToo?.(g) && cfg.pendingChat?.length)) return false;
    // look() again so soon learns nothing new (small models loop on it, and
    // with sight each look is a picture to describe): not on offer for three
    // turns after one
    const lookedLately = (world.getBrainConfig(g.id).recent || []).slice(-3).some(r => /\blook\b/.test(r));
    // an evening's talk (jobs.js social turn): words and what goes with them, no carry/dig/build
    const socialTurn = g._callKind === 'social';
    const allowedCmds = () => world.getAllowedCommands(g.id).filter(c => (!enemy || c === 'say' || c === 'whisper' || c === 'emote') && !(lookedLately && c === 'look') && (!socialTurn || SOCIAL_CMDS.has(c)));
    if (!world.isTurnReady()) { return false; }
    // Inside a workflow (workflows.js), the workflow drives the turn: it asks
    // the model narrow questions and runs the resulting command.
    if (window.tablefolkWorkflows?.active(g.id)) {
      const acted = await window.tablefolkWorkflows.turn(g, {
        runLine: async (agent, l) => {
          const cmd = world.parseLLMCommandLine(l);
          if (!cmd) return;
          await world.stepAgentTurn(agent.id, cmd, 'workflow');
          try { window.dispatchEvent(new CustomEvent('tablefolk-agent-turn', { detail: { agentId: agent.id, line: l } })); } catch {}
        },
      });
      if (acted) { const c2 = world.getBrainConfig(g.id); c2.messages = (c2.messages || []).concat([{ role: 'assistant', content: '(routine) ' + (world.state?.globalHistory?.slice(-1)?.[0] || '') }]).slice(-30); world.setBrainConfig(g.id, c2); }
      return acted;
    }
    // a scripted world ("brain": "none"): characters act only through menus and workflows
    if (getActiveEngine(manager) === 'none') { if (cfg.pendingChat?.length) { cfg.pendingChat = []; world.setBrainConfig(g.id, cfg); } return false; }
    // modes.js: a character the game mode keeps off the model (adventure: outside the encounter; living and turns:
    // farther from the player than "modeRadius") runs on rails without it; what was said to it goes into its history
    if (window.tablefolkModes?.mayThink?.(g) === false) {
      if (!opt.prefetch && cfg.pendingChat?.length) { const lines = cfg.pendingChat.map(l => /^\s*\[event\]/.test(String(l)) ? '[happened] ' + String(l).replace(/^\s*\[event\]\s*/, '') : String(l).replace(/^(.+?)\s+says:\s*/, '[$1] ')); world.setBrainConfig(g.id, { pendingChat: [], messages: (cfg.messages || []).concat([{ role: 'user', content: lines.join('\n') }]).slice(-40) }); }
      return false;
    }
    try {
      world.state.nextAgentId = g.id;
      updatePerceptionUI();
      const chatTestMode = el('chatTestMode')?.checked;
      // Talk budget, against rambling: a character that spoke on two turns in a
      // row without being spoken to keeps quiet for the next few turns (no
      // say/whisper in its command list) unless someone speaks to it.
      const spokenTo = !!cfg.pendingChat?.length;
      if (spokenTo) cfg.quietTurns = 0;
      // Nobody spoke to it and nothing happened to it: it may talk only with a
      // cause (mind.js speechCause: news to tell someone here, a want that
      // needs a person, a goal naming someone in earshot, anger at someone
      // here, a guard's warning); otherwise speech is off this turn, as on a
      // quiet turn, and it is pointed at what it could do instead.
      // (someone merely walking up to it is not a reason to talk)
      const told = (cfg.pendingChat || []).some(l => !/\bcomes up to you\b/i.test(String(l)));
      const hadSpeech = (cfg.pendingChat || []).some(l => !/^\s*(\[event\]|\()/.test(String(l)) && !/\bcomes up to you\b/i.test(String(l)));
      const askedYesNo = (cfg.pendingChat || []).some(yesNoQuestion);
      // (and, the player's words aside, none while another pair talks within
      // earshot, nor for a minute after its own conversation closed)
      const pnLow = (world.playerName?.() || document.getElementById('chatName')?.value || '').trim().toLowerCase();
      const fromPlayer = (cfg.pendingChat || []).some(l => pnLow && String(l).toLowerCase().startsWith(pnLow + ' says'));
      const crowded = !fromPlayer && !!window.tablefolkMind && world.state?.mind !== false && (busyNear(g.id) || isTalkedOut(g.id)) && !(cfg.pendingChat || []).some(l => activeConvos().some(c => (c.a === g.id || c.b === g.id) && String(l).startsWith((c.a === g.id ? c.b : c.a) + ' says')));
      // (above rails, agency.js guided and free: it may speak on its own initiative; only the floor rule holds)
      const railsTalk = (window.tablefolkAgency?.domain?.(g, 'talk') || 'code') !== 'model';
      const muted = !g._followUpTurn && (crowded || (railsTalk && !told && !(cfg.quietTurns > 0) && !!window.tablefolkMind && world.state?.mind !== false && !window.tablefolkMind.speechCause?.(g)));
      // Speaks only when spoken to (app.js onlySpokenTo): no model call; what merely happened is let go
      if (opt.prefetch && (chatTestMode || el('agentVision')?.checked || window.tablefolkSight?.pending?.(g)?.length || (world.onlySpokenTo?.(g, cfg) && !world.heardSpeech(cfg)))) return null;
      if (!chatTestMode && !g._followUpTurn && world.onlySpokenTo?.(g, cfg) && !world.heardSpeech(cfg)) { if (cfg.pendingChat?.length) { cfg.pendingChat = []; world.setBrainConfig(g.id, cfg); } return false; }
      const budgetQuiet = !spokenTo && !g._followUpTurn && cfg.quietTurns > 0, quiet = budgetQuiet || (muted && !chatTestMode);
      const simple = !chatTestMode && !!world.isSimpleBrain?.(g, cfg);
      if (opt.prefetch && simple && quiet) return null;
      // the model queue's order (modes-core.js createQueue): the player's conversation first, then an encounter's
      const prio = opt.prefetch ? -1 : (fromPlayer || g._followUpTurn) ? 2 : window.tablefolkModes?.inEncounter?.(g) ? 1 : 0;
      // In simple mode whatever it writes is spoken, so a quiet turn costs no model time.
      if (simple && quiet) { if (budgetQuiet) cfg.quietTurns--; world.setBrainConfig(g.id, cfg); return false; }
      let messages, built = null;
      let chatSuffix = '';
      if (chatTestMode) {
        // Bare conversation mode: minimal system message, only user/assistant messages
        messages = [{ role: 'system', content: 'have a conversation. use the say command' }];
        const hist = cfg.messages || [];
        for (const m of hist) {
          // Only include user and assistant messages, skip SYSTEM RESULT and TABLEFOLK ACTION
          if (m.role === 'assistant' || (m.role === 'user' && !m.content.startsWith('SYSTEM RESULT:') && !m.content.startsWith('TABLEFOLK ') && !m.content.startsWith('SYSTEM:'))) {
            const last = messages[messages.length - 1];
            if (last && last.role === m.role) {
              last.content += '\n' + m.content;
            } else {
              messages.push({ role: m.role, content: m.content });
            }
          }
        }
        // Add a simple prompt if last message is not user
        const lastM = messages[messages.length - 1];
        if (!lastM || lastM.role !== 'user') {
          messages.push({ role: 'user', content: 'respond' });
        }
      } else {
        // mind.js + embed.js: score memories and facts by meaning against what
        // was just said (at most 2.5 s; keyword-only if the model isn't ready)
        await Promise.race([window.tablefolkMind?.prepare?.(g), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
        // books.js: a reader looks up what was just said in the books it carries (at most 4 s; the keyword
        // search is ready at once, and stands if the search by meaning is still running then)
        await Promise.race([window.tablefolkBooks?.prepare?.(g, cfg), new Promise(r => setTimeout(r, 4000))]).catch(() => {});
        window.tablefolkBooks?.cutoff?.(g);
        const spoken = (cfg.pendingChat || []).map(String).filter(l => /^(.+?)\s+says:\s/.test(l));
        built = buildAgentMessages(world, g, cfg);
        // dev mode: what this prompt gives it as speech addressed to it (the Prompt panel shows it whole)
        if (window.TABLEFOLK_DEV && spoken.length) appendLog(`${g.id}'s prompt now has, as speech addressed to it: ${spoken.join(' | ')}`);
        messages = built.messages;
        chatSuffix = built.chatSuffix;
      }
      if (quiet) {
        const last = messages[messages.length - 1];
        const qContent = String(last.content) + (budgetQuiet ? '\n\n(You have talked enough for now. Do not speak this turn: act, look around, or wait.)' : crowded ? '\n\n(Others are talking nearby, or you have just had your say: no need to talk now. Do something: one of "You could, right here", or a step toward your goal.)' : '\n\n(Nobody has spoken to you: no need to talk. Do something: one of "You could, right here", or a step toward your goal.)');
        messages = messages.slice(0, -1).concat([{ ...last, content: qContent }]);
        if (built) built.sentUser = qContent;
      }
      // Show in prompt panel
      let displayText = `[AGENT: ${g.id}]

`;
      for (const m of messages) displayText += `[${m.role.toUpperCase()}] ${m.content}

`;
      showPrompt(g.id, displayText, messages[0]?.content || '');
      // debug-panel.js (` or Ctrl+Shift+D): each character's last prompt and reply, in any mode
      try { (window.tablefolkTurns ||= {})[g.id] = { prompt: displayText, reply: null, at: Date.now() }; window.dispatchEvent(new CustomEvent('tablefolk-turn', { detail: { agentId: g.id } })); } catch {}
      // Save base text for streaming overlay
      const promptOut = document.getElementById('promptOut');
      if (promptOut) promptOut.dataset.baseText = displayText;
      appendLog(g.id + ' sending ' + messages.length + ' messages to LLM (' + (cfg.messages||[]).length + ' history)' + (chatTestMode ? ' [CHAT TEST]' : ''));
      console.log('[tablefolk-world] ABOUT TO CALL manager.decide for agent', g.id, 'with', messages.length, 'messages', 'at', new Date().toISOString());
      const decideT0 = performance.now();
      // turn mode (modes.js): a turn started before the player ended theirs is used only when its prompt is still
      // the same now (nothing the player or the others did reached it); otherwise the model is asked again
      // On local/OpenAI endpoints (Strata, llama-server, vLLM), keep thinking strictly tied to cfg.thinking
      // so chat_template_kwargs.enable_thinking never flips mid-conversation and invalidates the KV cache.
      const isEndpoint = getActiveEngine(manager) === 'openai';
      const thinking = cfg.thinking === true || (!isEndpoint && cfg.thinking !== false && !!window.tablefolkMind?.thinkNow?.(g));
      const allowedTurn = allowedCmds().filter(c => !quiet || (c !== 'say' && c !== 'whisper'));
      // (the "Stay yourself" line picks one of its traits at random each time: the traits are left out of the comparison)
      const traits = (String(cfg.personality || '').match(/[^.!?]+[.!?]+/g) || []).map(x => x.trim()).filter(x => x.length > 25);
      const pfKey = JSON.stringify([messages.map(m => [m.role, traits.reduce((x, t) => x.split(t).join(''), typeof m.content === 'string' ? m.content : JSON.stringify(m.content))]), allowedTurn, thinking, simple]);
      const early = !opt.prefetch && g._prefetch?.key === pfKey ? g._prefetch : null;
      if (!opt.prefetch && g._prefetch) { console.info('[modes] early turn for', g.id, early ? 'used' : 'dropped: its prompt changed'); window.tablefolkModes?.noteEarly?.(g, !!early); }
      g._prefetch = null;
      // what this model call is for (live-eval --day counts them): jobs.js names its own (agenda, social, choice, danger)
      const turnKind = g._callKind || (hadSpeech ? 'reply' : told ? 'event' : quiet ? 'open' : 'cause');
      if (!early) try { window.dispatchEvent(new CustomEvent('tablefolk-model-call', { detail: { agentId: g.id, kind: turnKind } })); } catch {}
      const callKind = (opt.prefetch ? 'early ' : '') + turnKind;   // (the debug panel's Calls tab)
      // Vision (Brain options): what the character sees, as an image on its
      // newest message, for endpoint brains whose model takes images.
      let sendMessages = messages;
      if (el('agentVision')?.checked && getActiveEngine(manager) === 'openai') {
        const img = await window.tablefolkSenses?.snapshot(g).catch(() => null);
        if (img) {
          sendMessages = messages.slice();
          const last = sendMessages[sendMessages.length - 1];
          sendMessages[sendMessages.length - 1] = { ...last, content: [{ type: 'text', text: String(last.content) + '\n\n(The image is your own view: what you see in front of you right now.)' }, { type: 'image_url', image_url: { url: img } }] };
        }
      }
      // pictures it asked for (look(), map(): app/sight.js) go on this turn, for a brain that takes images
      if (window.tablefolkVision?.direct?.() && window.tablefolkSight?.pending?.(g)?.length) sendMessages = window.tablefolkSight.attach(g, sendMessages);
      // (thinking, above: always when the character is set to; otherwise a big brain
      // (mind.js tier "ambitious") thinks only when it matters (danger, an
      // offer, a fresh request): Bonsai 2 27B won 12/12 hard tasks thinking,
      // 8 without, but a thinking turn takes 10-35 s)
      const ask = extra => manager.decide({
          agentId: g.id, priority: prio, kind: callKind, ...extra,
          messages: sendMessages,
          useGrammar: !chatTestMode,
          allowedCommands: allowedTurn,
          // Per-character (Character setup). Reasoning needs room before the
          // command lines, so raise the token budget too: 2048, LFM3's own
          // quick-start budget (its agent eval ran at 1024 a turn; at 256 all
          // of it went into reasoning and no answer came).
          enableThinking: thinking,
          // a turn the game chose to think on (mind.js thinkNow) gets less room
          // (above rails, agency.js, a small budget: a 27B at 28 tokens/s spent ~55 s on each danger turn)
          maxTokens: thinking ? (cfg.thinking === true ? 4096 : (window.tablefolkAgency?.level?.(g) || 'rails') !== 'rails' ? 512 : 1536) : simple ? 70 : undefined,
          chaos: cfg.chaos ?? 1 });   // libs/brain/sampling.js withChaos: counts from the model's recommended settings
      if (opt.prefetch) { const p = ask({}); p.catch(() => {}); g._prefetch = { key: pfKey, p, at: performance.now() }; return 'prefetched'; }
      window.TABLEFOLK_PAUSE_RENDER = true;
      console.log('[tablefolk-world] render paused at', new Date().toISOString());
      let line;
      if (thinking) world.showThought?.(g.id, '', true);
      // the turn lock is let go while the model writes (world.runAgentTurn): a reply to the player waiting
      // for it goes next instead of after this whole turn; taken back (in its order) before acting
      const relock = opt.lock ? opt.lock.yield() : null;   // -> a function that takes it back
      // the player's reply streams into a bubble while they keep walking (the words of its say(...))
      const stream = fromPlayer && !thinking ? full => { const m = String(full || '').match(/say\(\s*"([^"]*)/); if (m && m[1].trim()) world.showStreamingBubble?.(g.id, m[1]); } : null;
      try {
        line = early ? await early.p.catch(() => ask({})) : await ask({ onToken: stream });
        // thought and never answered (out of room): answer at once without thinking
        if (thinking && !String(line || '').trim()) {
          console.warn('[tablefolk-world] thinking gave no answer; asking again without thinking');
          line = await ask({ enableThinking: false, maxTokens: simple ? 70 : undefined });
        }
      } finally {
        if (stream) world.clearStreamingBubble?.(g.id);
        if (relock) await relock();
        world.clearPendingThought?.(g.id);
        window.TABLEFOLK_PAUSE_RENDER = false;
        console.log('[tablefolk-world] render resumed at', new Date().toISOString());
      }
      try { const t = window.tablefolkTurns?.[g.id]; if (t) { t.reply = line; t.ms = Math.round(performance.now() - decideT0); window.dispatchEvent(new CustomEvent('tablefolk-turn', { detail: { agentId: g.id } })); } } catch {}
      console.log('[tablefolk-world] RAW LLM OUTPUT for agent', g.id, 'at', new Date().toISOString(), 'elapsed ms:', Math.round(performance.now() - decideT0), ':', line);
      // With thinking off, text up to a stray </think> is reasoning (LFM3 and
      // other small models sometimes reason anyway and close the tag).
      if (!thinking && /<\/think>/i.test(String(line || ''))) line = String(line).replace(/^[\s\S]*<\/think>/i, '');
      // Tool calls in the model's own trained format become our command lines:
      // LFM3 with thinking on writes <tool_call><function=say><parameter=text>
      // Hello</parameter></function></tool_call> (and some models JSON:
      // <tool_call>{"name":"say","arguments":{"text":"Hello"}}</tool_call>).
      if (/<tool_call>|<function=/.test(String(line || ''))) line = String(line).replace(/(?:<tool_call>\s*)?(<function=[\s\S]*?<\/function>|\{[\s\S]*?\}\s*(?=<\/tool_call>))\s*(?:<\/tool_call>)?/g, (m, call) => {
        let name, args = [];
        const x = call.match(/^<function=([\w.-]+)>([\s\S]*)<\/function>$/);
        if (x) { name = x[1]; for (const p of x[2].matchAll(/<parameter=[\w.-]+>([\s\S]*?)<\/parameter>/g)) args.push(p[1].trim()); }
        else { try { const j = JSON.parse(call); name = j.name; args = Object.values(typeof j.arguments === 'string' ? JSON.parse(j.arguments) : (j.arguments || {})).map(String); } catch { return m; } }
        if (!name) return m;
        return '\n' + name + '(' + args.map(a => /^-?\d+(\.\d+)?$/.test(a) ? a : JSON.stringify(a)).join(', ') + ')\n';
      }).replace(/<\/?tool_call>/g, '');
      // a command line ended like code, say("...");, is the command (E2B copied it from its own history: 'unknown command')
      // (and say("..."). at chaos 50: the sword sale's first line was lost; say("...")" with a stray quote: Raon-1 nano) reply-clean.js
      line = cleanReply(line);
      if (simple) line = simpleReply(world, g, line);
      const planLines = (typeof window.splitPlanLines==='function' ? window.splitPlanLines(line) : String(line || '').split('\n').map(l => l.trim()).filter(Boolean));
      // A line that isn't shaped like a command, name(...), is speech: small
      // models often answer in plain text ("I am tired. State your
      // business."), which used to fail as an unknown command. (With thinking
      // on, plain lines are leftover reasoning and are dropped below.)
      // (a bare "sit", "sleep", "lie down" is the action: app.js parseCommand)
      const looksLikeCommand = l => /^[A-Za-z_][\w.-]*\s*\(/.test(l) || /^(sit|sleep|rest|nap|sit down|lie down)\.?$/i.test(l.trim());
      const speakPlain = !quiet && !thinking && (simple || world.getAllowedCommands(g.id).includes('say'));
      // ... except plain lines that are the model planning aloud, which small
      // models (LFM3 1.7B) write beside their commands: "Say that she's hungry.
      // Then offer food.", "As hector, I should question her. Let me respond
      // naturally.", "I can see Ana at (0,2)...", "You have bowl of stew (4
      // gold left)...", or the prompt's own 'Ana says: "..."' echoed. Quoted
      // words in such a line are still spoken.
      const VERB = '(respond|answer|reply|say|tell|offer|ask|greet|question|acknowledge|give|sell|help)';
      const planning = l => new RegExp('^(say|respond|reply|answer) (that|to|with)\\b|^then ' + VERB + '\\b', 'i').test(l)
        || /\b(I should|I need to|I must) (\w+ ){0,2}(her|him|them|the player)\b/i.test(l)
        || /\b(I'?ll|I will|let me|let'?s) (respond|answer|reply)\b|\blet me think\b|\bmy (response|reply)\b|\brespond naturally\b|\bin character\b/i.test(l)
        || /\(\s*-?\d+\s*,\s*-?\d+\s*\)/.test(l) || /^I can see \w+ at\b/i.test(l) || /\bgold left\)/i.test(l);
      const echoLine = l => /^[A-Z][\w' -]{0,24}\s+(says|said|asks|asked|whispers|whispered)\s*:/.test(l.trim());
      let saidPlain = false;
      // Prose with commands in it ('I take the gold. "Fine," I say.
      // sell(healing potion, 8)'): the commands are pulled out and run, and
      // only the quoted words are spoken when there are quotes (the rest is
      // narration). The history keeps the cleaned lines.
      const others = [...allowedCmds(), ...(window.tablefolkAgency?.commandsFor?.(g) || [])].map(c => c === 'spell.fireball' ? 'fireball' : c === 'spell.lightning' ? 'lightning' : c).filter(c => c !== 'say' && c !== 'whisper' && /^\w+$/.test(c));
      const embedded = others.length ? new RegExp('\\b(' + others.join('|') + ')\\(([^()]*)\\)', 'gi') : null;
      const histParts = [];
      const planCmds = planLines.flatMap(l => {
        if (speakPlain && !looksLikeCommand(l)) {
          const cmds = [];
          let text = embedded ? l.replace(embedded, m => { cmds.push(m); return ' '; }) : l;
          const quoted = [...text.matchAll(/["\u201c]([^"\u201c\u201d]{2,})["\u201d]/g)].map(m => m[1].trim());
          if (simple) { const parts = text.match(/[^.!?]+[.!?]+["')\]]*\s*/g); if (parts) text = parts.slice(0, 2).join(''); quoted.length = 0; }   // a reply cut by the token limit ends on its last whole sentence
          else if (echoLine(l)) { quoted.length = 0; text = ''; }
          else if (!quoted.length && planning(text)) text = '';
          text = (quoted.length ? quoted.join(' ') : text).replace(/^["'\u201c]+|["'\u201d]+$/g, '').replace(/\s+/g, ' ').trim();
          const out = [];
          if (text) { saidPlain = true; out.push({ kind: 'say', text }); histParts.push(simple ? text : `say(${JSON.stringify(text)})`); }
          for (const c of cmds) { const p = world.parseLLMCommandLine(c); if (p) { out.push(p); histParts.push(c); } }
          return out;
        }
        histParts.push(l);
        const p = world.parseLLMCommandLine(l);
        // say(Ana, "hello"): the name is who it is talking to, not speech
        if (p?.kind === 'say') { const m = String(p.text).match(/^[A-Za-z][\w ]{0,20},\s*["\u201c](.+?)["\u201d]?$/); if (m) p.text = m[1]; }
        // Long speeches (four sentences of gossip) are cut to the first three
        // sentences, at most about 260 characters: slow to read and to hear.
        if (p?.kind === 'say' && String(p.text).length > 260) {
          const parts = String(p.text).match(/[^.!?]+[.!?]+["')\]]*\s*/g) || [String(p.text)];
          let t = ''; for (const x of parts) { if (t && (t + x).length > 260) break; t += x; if (t.split(/[.!?]+/).length > 3) break; }
          p.text = (t || String(p.text).slice(0, 260)).trim();
        }
        // say(give_quest(find the sheep)): a command wrapped in say() is run, not spoken
        if (p?.kind === 'say') { const m = String(p.text).trim().match(/^(\w+)\((.*)\)$/s); if (m && m[1] !== 'say' && others.includes(m[1])) { const q = world.parseLLMCommandLine(m[0]); if (q) { histParts[histParts.length - 1] = m[0]; return [q]; } } }
        return p ? [p] : [];
      });
      // Echo guard: a say() that only repeats what was just said to it is
      // dropped, and it's told so (a 2B model at higher temperature sometimes
      // parrots every line back).
      const heardNow = (window.tablefolkMind?.mindOf(g).heard || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
      let echoed = false;
      if (spokenTo && heardNow.length > 6) for (let i = planCmds.length - 1; i >= 0; i--) {
        const c = planCmds[i]; if (c.kind !== 'say') continue;
        const t = String(c.text).toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
        if (t === heardNow || (t.includes(heardNow) && t.length < heardNow.length + 12)) { planCmds.splice(i, 1); echoed = true; }
      }
      // ... and one that copies what someone else said lately (Pip saying
      // Thistle's line word for word, as its own)
      const words = t => new Set(String(t).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2));
      // (its own lines too: a catchphrase said three times running)
      const recentOthers = (world.state?.globalHistory || []).slice(-14).map(e => e.match(/^T\d+\s+([^:]+):\s*\S+\s+(?:say|whisper)\s+"(.*?)"(?:\s+->|$)/)).filter(Boolean).map(m => words(m[2]));
      for (let i = planCmds.length - 1; i >= 0; i--) {
        const c = planCmds[i]; if (simple || c.kind !== 'say' || !recentOthers.length) continue;   // (simple mode: a tiny model's repeat beats saying nothing)
        const mine = words(c.text); if (mine.size < 4) continue;
        // or the history's own wording copied as speech: say("grub says Calm? ...")
        const names = world.getAgents().map(a => a.id.toLowerCase());
        const quotesHistory = names.some(n => new RegExp('^' + n + ' (says|said|whispers)\\b', 'i').test(String(c.text).trim()));
        const copied = quotesHistory || recentOthers.some(o => { let n = 0; for (const w of mine) if (o.has(w)) n++; return n / mine.size >= .7; });
        if (copied) { planCmds.splice(i, 1); echoed = true; }
      }
      if (echoed && !simple) cfg.pendingChat = (cfg.pendingChat || []).concat(['(That line only repeated what was just said, so nobody heard it. Say something new, in your own words, or do something.)']).slice(-5);
      // With thinking on, reasoning prose that slipped past the worker's split
      // (e.g. markers stripped by the runtime) must not become speech.
      if (thinking) for (let i = planCmds.length - 1; i >= 0; i--) if (planCmds[i].kind === 'unknown') planCmds.splice(i, 1);
      // a social turn: use() only on a seat
      if (socialTurn) for (let i = planCmds.length - 1; i >= 0; i--) if (planCmds[i].kind === 'use' && !SEATS.test(String(planCmds[i].target || ''))) planCmds.splice(i, 1);
      // A line under four words ("Hush." "it is, wren") is not spoken unless it
      // answers a yes/no question: the character emotes instead.
      if (!simple && !chatTestMode && !askedYesNo) for (const c of planCmds) {
        if ((c.kind !== 'say' && c.kind !== 'whisper') || wordCount(c.text) >= 4) continue;   // (any script: a Korean line counted 0 words and became an emote)
        const t = String(c.text || '').trim();
        c.kind = 'emote'; c.emote = /^(hmph|humph|hm+|ugh|bah|pfft|tch)\b/i.test(t) ? 'huff' : /^(hush|shh+|quiet)\b/i.test(t) ? 'shush' : /^(no|nope|never|nah)\b/i.test(t) ? 'shrug' : /^(hello|hi|hey|greetings|good (day|morning|evening|night)|well met)\b/i.test(t) ? 'wave' : /\?$/.test(t) ? 'frown' : /!$/.test(t) ? 'scowl' : 'nod'; delete c.text;
      }
      // Speech this turn: none while quiet, at most two lines otherwise.
      let lines = 0, droppedSpeech = false;
      for (let i = 0; i < planCmds.length; i++) {
        if (planCmds[i].kind !== 'say' && planCmds[i].kind !== 'whisper') continue;
        if (quiet || ++lines > 2) { planCmds.splice(i--, 1); droppedSpeech = true; }
      }
      const spoke = planCmds.some(c => c.kind === 'say' || c.kind === 'whisper');
      if (budgetQuiet) cfg.quietTurns--;
      else if (quiet) {}
      else if (spokenTo) cfg.talkRun = spoke ? 1 : 0;
      else if (!spoke) cfg.talkRun = 0;
      else if ((cfg.talkRun = (cfg.talkRun || 0) + 1) >= 2) { cfg.talkRun = 0; cfg.quietTurns = 3; }
      // nothing usable: it stands and thinks (a look() here filled turns with looking around)
      // a look() on a later line, too soon after the last one
      if (lookedLately) for (let i = planCmds.length - 1; i >= 0; i--) if (planCmds[i].kind === 'look' && planCmds.length > 1) planCmds.splice(i, 1);
      if (!planCmds.length && !simple) planCmds.push({ kind: 'emote', emote: 'ponders' });
      // Persist chat messages to history so they're remembered in future turns.
      // On OpenAI-compatible endpoints (Strata, llama-server, vLLM), persist the exact user message sent
      // (after removing any trailing user entries folded into `since`) so the next turn's prefix is
      // byte-for-byte identical and hits the server's KV cache (~98% reuse instead of full re-prefill).
      if (isEndpoint && !chatTestMode && !simple && built?.sentUser) {
        const ms = (cfg.messages || []).slice();
        if (built.hadSince) while (ms.length && ms[ms.length - 1].role === 'user') ms.pop();
        ms.push({ role: 'user', content: built.sentUser });
        cfg.messages = ms;
      } else if (chatSuffix) {
        // Only the speech itself goes into the history, never instructions.
        const chatLines = chatSuffix.trim().split('\n').filter(l => /^\[[^\]]+\]\s/.test(l) || /^- /.test(l)).map(l => l.replace(/^- /, '[happened] '));
        for (const cl of chatLines) {
          cfg.messages = (cfg.messages || []).concat([{ role: 'user', content: cl }]);
        }
      }
      // books.js: what it looked up stays in its history as a note, not the passages
      { const bn = window.tablefolkBooks?.historyNote?.(g); if (bn) cfg.messages = (cfg.messages || []).concat([{ role: 'user', content: bn }]); }
      // A new human utterance should not be drowned by old action chatter.
      // Keep it as the latest conversational event after generation as well.
      // trimmed 8 at a time so the prompt's start stays the same between trims (cached prefix)
      if(chatSuffix && cfg.messages?.length>32) cfg.messages=cfg.messages.slice(-24);
      // Add agent's action as assistant message
      // Its own reply goes into its history as commands: plain text that was
      // spoken is stored as say("..."), so it learns the format from itself.
      const histLine = saidPlain ? histParts.join('\n') : line;
      cfg.messages = (cfg.messages || []).concat([{ role: 'assistant', content: histLine || 'look()' }]);
      cfg.recent = (cfg.recent || []).concat(`chose ${line || 'nothing'}`).slice(-6);
      freshen(world, g, cfg);
      world.setBrainConfig(g.id, cfg);
      appendLog(`${g.id} brain -> ${line || 'look()'}`);
      // One brain decision = one scenario turn (scenario.js counts these).
      try { window.dispatchEvent(new CustomEvent('tablefolk-agent-turn', { detail: { agentId: g.id, line } })); } catch {}
      const spokenLines = [], failedNow = [];
      for (const planCmd of planCmds) {
        g._spoke = null;
        await world.stepAgentTurn(g.id, planCmd, 'llm');
        if (planCmd.kind === 'say' && g._spoke) spokenLines.push(g._spoke);
        // C: a command that failed is left out of next turn's suggestions
        const last = (world.state?.globalHistory || []).slice(-1)[0] || '', res = last.split(' -> ').slice(1).join(' -> ');
        if (planCmd.kind !== 'say' && planCmd.kind !== 'whisper' && last.startsWith('T') && last.includes(g.id + ':') && res && failedResult(world, last, res)) failedNow.push(cmdSig(planCmd));
      }
      cfg.failedLast = failedNow;
      // After turn resolves, add system result as user message
      const resultDesc = world.state?.globalHistory?.slice(-1)?.[0] || 'turn resolved';
      const summary = formatActionSummary(resultDesc);
      // For the acting character: what its own actions did, worded so it can't
      // be mistaken for someone else's, with failures flagged. ("mog sells ->
      // sale failed: ..." was in the prompt but the model still claimed the
      // sale worked.) Speech-only turns keep the plain summary.
      const ownResults = ownActionResults(world, g.id, planCmds.length);
      // A speech-only turn reports nothing back: "bram says <what it just
      // said>" right after its own say(...) only repeated it.
      const ownReport = ownResults || (planCmds.every(c => c.kind === 'say' || c.kind === 'whisper') ? '' : summary);
      if (ownReport) cfg.messages = cfg.messages.concat([{ role: 'user', content: ownReport }]);
      // Said it handed something over but issued no give()/sell(): tell it,
      // so the next turn can actually do it (small models often narrate the
      // hand-over instead of using the command).
      const allowedNow = world.getAllowedCommands(g.id);
      const saidNow = planCmds.filter(c => c.kind === 'say').map(c => c.text || '').join(' ');
      const handedOver = planCmds.some(c => c.kind === 'give' || c.kind === 'sell');
      if (!handedOver && (allowedNow.includes('give') || allowedNow.includes('sell'))
          && /\b(here(?:'?s| is| it is| you (?:go|are)| ya go)\b|take (?:it|this|the)\b|(?:it'?s|it is|they'?re|they are) (?:all |now )?yours|(?:i'?ll|i will|let me|i'?m going to) (?:give|hand)|giving (?:it|you|the)|handing (?:it|you|the|over)|have it\b|hands? (?:it|you|over))/i.test(saidNow)) {
        const how = [allowedNow.includes('give') ? 'give("item")' : '', allowedNow.includes('sell') ? 'sell("item", price)' : ''].filter(Boolean).join(' or ');
        cfg.messages = cfg.messages.concat([{ role: 'user', content: `SYSTEM: You said you would hand something over, but nothing changed hands. Saying it does nothing; use ${how} to actually do it.` }]);
      }
      if (droppedSpeech) cfg.messages = cfg.messages.concat([{ role: 'user', content: quiet ? 'SYSTEM: You kept quiet this turn; nobody heard that.' : 'SYSTEM: Only your first two lines were spoken. Say less.' }]);
      if (saidPlain && !simple) cfg.messages = cfg.messages.concat([{ role: 'user', content: 'SYSTEM: Your plain text was spoken for you. Write speech as say("...") and actions as commands.' }]);
      // Retain enough ordinary conversation for multi-turn instructions to remain salient.
      if (cfg.messages.length > 40) cfg.messages = cfg.messages.slice(-32);
      // Chained multi-step follow-up while engaged with the player (live.js):
      // If the player spoke to this character, reset its follow-up counter. If this turn executed a
      // physical/non-speech action (walk, take, open, put, use, give, etc.) while engaged, allow up
      // to 3 automatic follow-up turns so it can complete multi-step requests without waiting for the
      // player to speak again; once it only speaks or idles, stop and wait for the player.
      if (fromPlayer) g._followUps = 0;
      const engagedNow = !!window.tablefolkModes?.engaged?.(g);
      const didPhysical = planCmds.some(c => !['say', 'whisper', 'wait', 'idle', 'none', 'emote'].includes(c.kind));
      if (engagedNow && didPhysical && (g._followUps || 0) < 3) {
        g._followUps = (g._followUps || 0) + 1;
        g._needsFollowUp = Date.now() + 900;
      } else {
        g._needsFollowUp = 0;
      }
      freshen(world, g, cfg);
      world.setBrainConfig(g.id, cfg);
      // Tell every other character what this one did, once, in readable form
      // ("hale says ..."); the raw command line ("hale say(...)") used to go
      // in as well, so each turn showed up twice.
      // Every entry this turn added (say + give is two), not just the last;
      // whispers are for the player only.
      // A: what it said goes to the one it said it to as speech addressed to
      // them (their pendingChat: they answer soon); everyone else in earshot
      // overhears it ("You overhear grub telling pip: ..."), which needs no
      // answer. Its actions are told as before ("grub walks").
      const turnEntries = (world.state?.globalHistory || []).slice(-Math.max(1, planCmds.length)).filter(e => new RegExp('^T\\d+\\s+' + g.id + ':').test(e))
        .filter(e => !new RegExp('^T\\d+\\s+[^:]+:\\s*' + g.id + ' (whisper|say)\\b').test(e));
      const onlyWhispers = planCmds.length && planCmds.every(c => c.kind === 'whisper');
      const actionMsg = turnEntries.length ? turnEntries.map(formatActionSummary).join('\n') : (onlyWhispers || spokenLines.length ? '' : summary);
      const pn = world.playerName?.() || document.getElementById('chatName')?.value.trim() || 'the player', nameOf = id => id === 'player' ? pn : id;
      const toChar = spokenLines.map(sp => ({ ...sp, addressed: !!sp.to && sp.to !== 'player' && !sp.whisper && convoLine(g.id, sp.to) }));
      for (const sp of spokenLines) if (!sp.whisper && sp.to !== 'player') lastLine.set(g.id, { at: performance.now(), to: sp.to || null });
      const r = earshot(world);
      for (const other of world.getAgents()) {
        if (other.id === g.id || !within(other.root.position, g.root.position, r)) continue;
        const ocfg = world.getBrainConfig(other.id), heard = [];
        for (const sp of toChar) {
          if (sp.whisper) continue;
          if (sp.to === other.id && sp.addressed) {
            ocfg.pendingChat = (ocfg.pendingChat || []).concat([`${g.id} says: ${sp.text}`]).slice(-5);
            try { window.tablefolkMind?.event(other, 'heard', { who: g.id, text: sp.text }); } catch {}
          } else heard.push(sp.to === other.id ? `${g.id} says to you: ${sp.text} (you two have said your piece; no need to answer)` : sp.to ? `You overhear ${g.id} telling ${nameOf(sp.to)}: ${sp.text}` : `${g.id} says to nobody in particular: ${sp.text}`);
        }
        const msg = [...heard, actionMsg].filter(Boolean).join('\n');
        if (msg) ocfg.messages = (ocfg.messages || []).concat([{ role: 'user', content: msg }]);
        if (ocfg.messages?.length > 40) ocfg.messages = ocfg.messages.slice(-32);
        world.setBrainConfig(other.id, ocfg);
      }
      return true;
    } catch (err) {
      console.error('[tablefolk-world] ERROR in runOneAgentTurn for agent', g.id, ':', err);
      console.error('[tablefolk-world] STACK TRACE:', err && err.stack);
      appendLog(`${g.id} brain error: ${err.message}`);
      return false;
    }
  }

  el('startBrains')?.addEventListener('click', async () => {
    if (running) return;
    if (!manager.isLoaded()) await manager.load();
    running = true;
    el('startBrains').disabled = true;
    el('stepBrains').disabled = true;
    el('stopBrains').disabled = false;
    setStatus('agents thinking round-robin...');
    appendLog('agent brains started');
    while (running) {
      const agents = world.getAgents();
      for (const g0 of agents) {
        if (!running) break;
        if (!world.isTurnReady()) { await sleep(150); continue; }
        // Someone was just spoken to: they answer before the round continues.
        const g = agents.find(a => world.getBrainConfig(a.id).pendingChat?.length) || g0;
        world.state.nextAgentId = g.id;
        // a skipped turn (hostile, defeated) returns at once: yield, or the loop spins
        if (!(await runOneAgentTurn(g))) await sleep(100);
      }
      await sleep(0);
    }
  });

  el('stepBrains')?.addEventListener('click', async () => {
    if (running) return;
    if (!manager.isLoaded()) await manager.load();
    el('stepBrains').disabled = true;
    setStatus('stepping one agent turn...');
    const agents = world.getAgents();
    const g = agents[stepIndex % agents.length];
    world.state.nextAgentId = g.id;
    await runOneAgentTurn(g);
    stepIndex++;
    const nextG = agents[stepIndex % agents.length];
    world.state.nextAgentId = nextG ? nextG.id : g.id;
    el('stepBrains').disabled = false;
    const brainNode = el('brainStatus');
    if (brainNode) brainNode.textContent = manager.isLoaded() ? (manager.getSupportedModels().find(m => m.key === manager.getModelKey())?.label || 'model') + ' ready' : 'local brain not loaded';
  });

  el('stopBrains')?.addEventListener('click', () => {
    running = false;
    el('startBrains').disabled = !manager.isLoaded();
    el('stepBrains').disabled = !manager.isLoaded();
    el('stopBrains').disabled = true;
    const brainNode2 = el('brainStatus');
    if (brainNode2) brainNode2.textContent = manager.isLoaded() ? (manager.getSupportedModels().find(m => m.key === manager.getModelKey())?.label || 'model') + ' ready; agents stopped' : 'local brain not loaded';
    appendLog('agent brains stopped');
  });

  el('spawnCharacter')?.addEventListener('click', () => world.spawnCharacter());
  el('spawnCrate')?.addEventListener('click', () => world.spawnProp('crate'));
  el('spawnBarrel')?.addEventListener('click', () => world.spawnProp('barrel'));
  el('spawnWall')?.addEventListener('click', () => world.spawnProp('wall'));
  el('spawnMushroom')?.addEventListener('click', () => world.spawnProp('mushroom'));
  el('spawnLamp')?.addEventListener('click', () => world.spawnProp('lamp'));

  function sendChatToAgent() {
    const input = el('chatInput');
    const name = el('chatName')?.value || 'Traveller';
    let text = input?.value?.trim();
    if (!text) return;
    // "/attack gob1", "/wield sword": the player's own actions (combat.js).
    if (text.startsWith('/') && (window.tablefolkCombat?.playerCommand(text) || window.tablefolkSkills?.playerCommand(text) || window.tablefolkAnimals?.playerCommand(text))) { input.value = ''; return; }
    // a menu is open (menus.js): the words pick one of its choices (typed or said)
    if (window.tablefolkMenu?.active) { input.value = ''; window.tablefolkMenu.offer(text); return; }
    // "@bram hello", "@Bram, hello", "@old tom: hello" talk to that character (and select it) whoever is
    // selected: its id or its name, any case, the longest that fits; "@bram" alone only selects it.
    if (text.startsWith('@')) {
      const rest = text.slice(1), low = rest.toLowerCase();
      let who = null, len = 0;
      for (const a of world.getAgents()) {
        const c = world.getBrainConfig(a.id) || {};
        for (const label of [a.id, a.id.replace(/_/g, ' '), c.name, c.displayName].filter(Boolean).map(s => String(s).toLowerCase())) {
          if (label.length > len && low.startsWith(label) && (low.length === label.length || /[\s,:.!?]/.test(low[label.length]))) { who = a; len = label.length; }
        }
      }
      if (!who) { const w = rest.split(/[\s,:]/)[0]; window.tablefolkToast?.(`No character called "${w}" (${world.getAgents().map(a => a.id).join(', ') || 'none here'})`, { type: 'error' }); return; }
      world.selectCharacter(who); text = rest.slice(len).replace(/^[\s,:]+/, '').trim();
      if (!text) { input.value = ''; window.tablefolkToast?.('Talking to ' + who.id); return; }
    }
    // "Grub, welcome!": a line that begins by calling somebody here goes to them, whoever is selected (addressed.js says when;
    // with a body in the world, only to somebody near enough to hear it). The words stay whole.
    else {
      const me = world.getPlayerAvatar?.()?.root?.position, near = a => !me || !a.root || Math.hypot(a.root.position.x - me.x, a.root.position.z - me.z) <= 2 * earshot(world);
      const who = calledIn(text, world.getAgents().filter(near).map(a => { const c = world.getBrainConfig(a.id) || {}; return { id: a.id, names: [a.id, a.id.replace(/_/g, ' '), c.name, c.displayName], hostile: !!c.hostile }; }));
      const a = who && world.getAgents().find(a => a.id === who); if (a && a !== world.getSelectedAgent?.()) world.selectCharacter(a);
    }
    // (the one picked has left the world: the words went to nobody, with no sign of it, 2026-12-19. Whoever the box names hears them)
    { const here = world.getAgents(), was = world.getSelectedAgent?.(); if (was && !here.includes(was)) { const to = document.getElementById('chatTo')?.value, a = here.find(x => x.id === to) || here[0]; if (a) world.selectCharacter(a); } }
    const g = world.getSelectedAgent?.();
    if (!g) { appendLog('no agent selected'); window.tablefolkToast?.('Pick someone to talk to first (click them, or start with @name)', { type: 'error' }); return; }
    // Listeners (scenario safety check) may add a note to this agent's prompt first; a game may claim the words
    // as an order it carries out itself (the Keeper's imps: detail.claimed), and then no model answers them
    const said = { agentId: g.id, text, claimed: false };
    try { window.dispatchEvent(new CustomEvent('tablefolk-player-chat', { detail: said })); } catch {}
    if (said.claimed) { input.value = ''; appendLog(name + ' -> ' + g.id + ': ' + text); return; }
    const cfg = world.getBrainConfig(g.id);
    g._heard = { who: world.getPlayerAvatar?.() || null, at: performance.now() }; convoReset(g.id);
    // Store chat separately so it can be appended at the end of the next prompt (after perception)
    cfg.pendingChat = (cfg.pendingChat || []).concat([`${name} says: ${text}`]);
    if (cfg.pendingChat.length > 5) cfg.pendingChat = cfg.pendingChat.slice(-5);
    world.setBrainConfig(g.id, cfg);
    overhear(world, g, name, text);
    input.value = '';
    // The character you spoke to answers now. (This used to press "step",
    // which runs characters in turn order: you'd talk to Bram and Hale would
    // answer, while your words waited for Bram's turn.) With the brains
    // running, the loop takes characters with new speech first instead.
    // (turn mode, modes.js: it answers on its turn in the round, after the player ends theirs)
    const now = !running && manager.isLoaded() && !window.tablefolkModes?.holdReplies?.();
    // where the words went, and when they are answered (dev mode: a brain not loaded yet left them
    // waiting with no sign they had gone anywhere)
    const when = !manager.isLoaded() ? 'waiting: no brain is loaded yet (load one from the top bar)' : now ? 'answering now' : running ? 'answers on its next turn' : 'answers on its turn';
    appendLog(`${name} -> ${g.id}: ${text}   [said to ${g.id}: in its next prompt as speech addressed to it; ${when}]`);
    // (dev mode shows each log line on screen; in play, only a brain still loading is worth a note)
    if (!window.TABLEFOLK_DEV && !manager.isLoaded()) window.tablefolkToast?.(`${g.id} will answer once the characters' brain has loaded`, { duration: 5000 });
    if (now) replyNow(g);
  }
  // Someone walked up to a character (senses.js): it may greet them.
  window.addEventListener('tablefolk-approached', e => {
    const g = world.getAgents().find(a => a.id === e.detail?.agentId);
    if (g && !running && manager.isLoaded() && !window.tablefolkModes?.holdReplies?.()) setTimeout(() => replyNow(g), 300);
  });
  // Someone attacked a character: it answers now when the brains are idle.
  window.addEventListener('tablefolk-attacked', e => {
    const g = world.getAgents().find(a => a.id === e.detail?.agentId);
    if (g && !running && manager.isLoaded() && !window.tablefolkModes?.holdReplies?.()) setTimeout(() => replyNow(g), 600);
  });
  // One character's turn at a time (the turn lock, modes-core.js createLock): a reply to the player first, then an
  // adventure encounter's, then the rest in order; a turn lets it go while its model call runs (runOneAgentTurn
  // opt.lock), so a reply to the player waits for no one's whole turn, only for a model call already running.
  const turnLock = window.tablefolkModesCore.createLock();
  const playerSpokeTo = g => { const pn = (world.playerName?.() || el('chatName')?.value || '').trim().toLowerCase(); return !!pn && (world.getBrainConfig(g.id).pendingChat || []).some(l => String(l).toLowerCase().startsWith(pn + ' says')); };
  const turnPrio = g => playerSpokeTo(g) ? 2 : window.tablefolkModes?.inEncounter?.(g) ? 1 : 0;
  async function withTurnLock(g, fn) {
    let release = await turnLock.acquire(turnPrio(g), g.id);
    const lock = { yield() { release(); return async () => { release = await turnLock.acquire(turnPrio(g), g.id); }; } };
    try { return await fn(lock); } finally { release(); }
  }
  // the one spoken to answers now, ahead of the queued background turns (living mode fix (a), modes.js);
  // live.js leaves a character with a reply on the way to it (g._replying)
  // (a line said while its answer to the last one is still being acted out is answered right after it: it used to be
  // dropped here and wait for live.js's next turn for it, a quiet gap later: 6.7 s of an 8 s follow-up with Gemma E2B)
  async function replyNow(g) {
    const t0 = performance.now(), tr = (what) => console.info('[reply]', g.id, what, Math.round(performance.now() - t0) + ' ms');
    if (g._replying) { g._replyAgain = true; tr('already answering: again after it'); return; }
    g._replying = true;
    try {
      let rounds = 0;
      do {
        g._replyAgain = false; g._answersPlayer = playerSpokeTo(g);   // (modes.js holds a pause for an answer to the player only)
        // its own turn already under way (live.js, above rails): this one follows it
        while (g._turnRunning) await sleep(50);
        await withTurnLock(g, async lock => {
          tr('lock');
          while (!world.isTurnReady()) await sleep(50);
          tr('turn ready');
          // inside a workflow: it goes on until it waits again (workflows.js)
          if (window.tablefolkWorkflows?.active(g.id)) await world.driveWorkflow(g.id);
          else if (world.getBrainConfig(g.id).pendingChat?.length) await runOneAgentTurn(g, { lock });
          tr('turn done');
        });
      } while ((g._replyAgain || playerSpokeTo(g)) && ++rounds < 4);
    } finally { g._replying = false; g._replyAgain = false; g._answersPlayer = false; }
  }
  // Programmatic chat for the scenario tactic tester (scenario.js): queue a
  // message exactly like the chat box does, run that character's turn, and
  // resolve once the turn (and any walking) has settled.
  world.chatAndStep = async (agentId, text, name) => {
    if (running) throw new Error('stop the running brains first');
    if (!manager.isLoaded()) await manager.load();
    const g = world.getAgents().find(a => a.id === agentId) || world.getSelectedAgent?.();
    if (!g) throw new Error('no character to talk to');
    if (text) {
      try { window.dispatchEvent(new CustomEvent('tablefolk-player-chat', { detail: { agentId: g.id, text } })); } catch {}
      const who = name || el('chatName')?.value || 'Traveller';
      const cfg = world.getBrainConfig(g.id);
      g._heard = { who: world.getPlayerAvatar?.() || null, at: performance.now() }; convoReset(g.id);
      cfg.pendingChat = (cfg.pendingChat || []).concat([`${who} says: ${text}`]).slice(-5);
      world.setBrainConfig(g.id, cfg);
      overhear(world, g, who, text);
      appendLog(who + ' -> ' + g.id + ': ' + text);
    }
    while (!world.isTurnReady()) await sleep(100);
    world.state.nextAgentId = g.id;
    const ok = await runOneAgentTurn(g);
    while (!world.isTurnReady()) await sleep(100);
    return ok;
  };
  world.isBrainLoopRunning = () => running;
  // play.js's turn round: one character's turn, never two decisions at once.
  world.brainReady = () => manager.isLoaded();
  world.runAgentTurn = g => withTurnLock(g, async lock => {
    {
      while (!world.isTurnReady()) await sleep(100);
      // mind.js reflexes: the game acts for a character in danger or starving
      // when its brain is small (or let things get bad); no model call
      // (spoken to and in no danger: it answers instead; the hunger reflex can wait a turn)
      const c0 = world.getBrainConfig(g.id), talkPending = (c0.pendingChat || []).some(l => !/^\s*(\[event\]|\()/.test(String(l)));
      const rx = !(talkPending && !window.tablefolkMind?.foes?.(g, 4)?.length) && window.tablefolkMind?.reflex?.(g), rcmd = rx && world.parseLLMCommandLine(rx.line);
      if (rcmd) {
        appendLog(`${g.id} (reflex: ${rx.why}): ${rx.line}`);
        await world.stepAgentTurn(g.id, rcmd, 'reflex');
        while (!world.isTurnReady()) await sleep(100);
        // H: what was waiting for it goes into its history, so it is not left
        // "pending" (live.js serves pending characters first: it starved the others)
        const c3 = world.getBrainConfig(g.id);
        if (c3.pendingChat?.length) {
          const lines = c3.pendingChat.map(l => /^\s*\[event\]/.test(String(l)) ? '[happened] ' + String(l).replace(/^\s*\[event\]\s*/, '') : String(l).replace(/^(.+?)\s+says:\s*/, '[$1] '));
          world.setBrainConfig(g.id, { pendingChat: [], messages: (c3.messages || []).concat([{ role: 'user', content: lines.join('\n') }]).slice(-40) });
        }
        try { window.dispatchEvent(new CustomEvent('tablefolk-agent-turn', { detail: { agentId: g.id, line: rx.line, reflex: true } })); } catch {}
        return;
      }
      return await runOneAgentTurn(g, { lock });
    }
  });
  // turn mode (modes.js): start a character's model call before the player ends their turn; used at its turn
  // only if its prompt is unchanged then (runOneAgentTurn opt.prefetch)
  world.prefetchTurn = g => runOneAgentTurn(g, { prefetch: true }).catch(e => { console.warn('[modes] early turn', g.id, e); return null; });
  world.ensureBrainLoaded = async () => { if (!manager.isLoaded()) await manager.load(); };
  // A command line run as a character now (menus.js "act", "reply"): the same
  // path as a model's command; waits for the turn (and any walking) to settle.
  world.runAs = async (agentId, line, source = 'menu') => {
    const g = world.getAgents().find(a => a.id === agentId); if (!g) return false;
    const cmd = world.parseLLMCommandLine(line); if (!cmd) { appendLog(`${agentId}: not a command: ${line}`); return false; }
    while (!world.isTurnReady()) await sleep(100);
    await world.stepAgentTurn(g.id, cmd, source);
    while (!world.isTurnReady()) await sleep(100);
    try { window.dispatchEvent(new CustomEvent('tablefolk-agent-turn', { detail: { agentId: g.id, line, source } })); } catch {}
    return true;
  };
  // Run a character's workflow until it waits (for speech, for turns) or ends:
  // a workflow started from a menu goes on at once, with or without a model.
  world.driveWorkflow = async (agentId, maxSteps = 24) => {
    const g = world.getAgents().find(a => a.id === agentId); if (!g || !window.tablefolkWorkflows?.active(g.id)) return;
    while (!world.isTurnReady()) await sleep(100);
    await window.tablefolkWorkflows.drive(g.id);   // story.js: @tablefolk/script runs it until it waits
    while (!world.isTurnReady()) await sleep(100);
  };
  world.appendLog = appendLog;
  // ---- sight: look() with a brain that can see (senses.js calls lookFor) ----
  // The character's own view (senses.snapshot) goes to the vision model: in
  // the browser, Gemma 4 E2B with sight (libs/brain/engines/litert-worker.js "see"); or the
  // endpoint brain's model when Brain options > vision is on (Gemma 4 26B
  // takes images). Its answer, in the character's voice, is told to it on
  // its next turn, and shown to the player with the picture.
  const VISION_PROMPT = 'This picture is what is in front of you right now, through your own eyes. In one or two short sentences, in your own voice, say what you see: the people and things that stand out, and anything odd. Only what is in the picture.';
  // Whether the endpoint's model takes images (app/model-sight.js: the server's /props, the
  // /models list, the name; Settings can force it): asked once per endpoint and model, answered later.
  const sightOf = { key: '', sees: false, how: '' };
  function endpointSees() {
    const ep = getEndpointConfig(), key = ep.baseURL + '|' + ep.model;
    if (sightOf.key !== key) {
      sightOf.key = key; sightOf.sees = false; sightOf.how = 'asking';
      modelSees(ep).then(r => { if (sightOf.key === key) { sightOf.sees = r.sees; sightOf.how = r.how; console.info('[sight]', ep.model || ep.baseURL, r.sees ? 'takes pictures' : 'is text only', '(' + r.how + ')'); try { window.tablefolkDiag?.note?.('sight', r.sees ? `the characters' model (${ep.model || 'the endpoint'}) takes pictures (${r.how}): look() shows it what they see, map() a map from above` : `the characters' model (${ep.model || 'the endpoint'}) is text only (${r.how}): look() is told in words`); } catch {} } }).catch(() => {});
    }
    return sightOf.sees;
  }
  const VISION_DIRECT_NOTE = '(This picture is your own view: what is in front of you right now, through your own eyes. Look at it before you act.)';
  window.tablefolkVision = {
    available() {
      const eng = getActiveEngine(manager);
      return manager.isLoaded() && ((eng === 'litert-lm' && litertClient.canSee()) || (eng === 'openai' && (!!el('agentVision')?.checked || endpointSees())) || (eng === 'bonsai2' && bonsaiSees()));
    },
    // the brain itself takes the picture on its next turn (not words about it)
    // (Bonsai with its projector loaded, Settings > "Bonsai sees": the pictures go into its own turn, bonsai2.js)
    direct() { const eng = getActiveEngine(manager); return manager.isLoaded() && ((eng === 'openai' && (!!el('agentVision')?.checked || endpointSees())) || (eng === 'bonsai2' && bonsaiSees())); },
    get how() { const eng = getActiveEngine(manager); return eng === 'litert-lm' ? (litertClient.canSee() ? 'captions' : '') : eng === 'bonsai2' ? (bonsaiSees() ? 'its vision projector' : '') : (el('agentVision')?.checked ? 'the vision setting' : sightOf.how); },
    show(id, img, text) { showSight(id, img, text); },
    // a picture put in words by the brain (a map for a captioning brain)
    async describe(g, img, prompt) {
      const cfg = world.getBrainConfig(g.id);
      const system = `You are ${g.id}${cfg.style ? ', ' + cfg.style : ''}. ${String(cfg.personality || '').slice(0, 300)}`;
      let text = '';
      if (getActiveEngine(manager) === 'litert-lm') text = await litertClient.see(await (await fetch(img)).blob(), prompt, system);
      else {
        const ep = getEndpointConfig();
        const r = await fetch(ep.baseURL + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(ep.apiKey ? { Authorization: 'Bearer ' + ep.apiKey } : {}) },
          body: JSON.stringify({ model: ep.model || undefined, max_tokens: 200, temperature: .5, messages: [{ role: 'system', content: system }, { role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: img } }] }] }) });
        text = (await r.json())?.choices?.[0]?.message?.content || '';
      }
      text = String(text).replace(/\s+/g, ' ').replace(/^["\u201c]+|["\u201d]+$/g, '').trim();
      return ((text.match(/[^.!?]+[.!?]+["')\]]*/g) || [text]).slice(0, 2).join(' ').trim().slice(0, 320));
    },
    async lookFor(g) {
      const img = await window.tablefolkSenses?.snapshot(g); if (!img) return null;
      // a brain that takes pictures looks itself, on its next turn, with its whole situation in mind
      // (unless the vision setting already sends its view every turn)
      if (this.direct() && !el('agentVision')?.checked && window.tablefolkSight) {
        window.tablefolkSight.queue(g, { url: img, note: VISION_DIRECT_NOTE });
        appendLog(`${g.id} looks around`);
        showSight(g.id, img, 'looks around');
        return 'queued';
      }
      if (this.direct() && el('agentVision')?.checked) return null;
      const cfg = world.getBrainConfig(g.id);
      const system = `You are ${g.id}${cfg.style ? ', ' + cfg.style : ''}. ${String(cfg.personality || '').slice(0, 300)}`;
      let text = '';
      if (getActiveEngine(manager) === 'litert-lm') text = await litertClient.see(await (await fetch(img)).blob(), VISION_PROMPT, system);
      else {
        const ep = getEndpointConfig();
        const r = await fetch(ep.baseURL + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(ep.apiKey ? { Authorization: 'Bearer ' + ep.apiKey } : {}) },
          body: JSON.stringify({ model: ep.model || undefined, max_tokens: 160, temperature: .6, messages: [{ role: 'system', content: system }, { role: 'user', content: [{ type: 'text', text: VISION_PROMPT }, { type: 'image_url', image_url: { url: img } }] }] }) });
        text = (await r.json())?.choices?.[0]?.message?.content || '';
      }
      // two sentences at most: it is told on the next turn, and shown
      text = String(text).replace(/\s+/g, ' ').replace(/^["\u201c]+|["\u201d]+$/g, '').trim();
      const sent = text.match(/[^.!?]+[.!?]+["')\]]*/g) || [text];
      text = sent.slice(0, 2).join(' ').trim().slice(0, 280);
      if (!text) return null;
      const c2 = world.getBrainConfig(g.id);
      world.setBrainConfig(g.id, { pendingChat: (c2.pendingChat || []).concat([`[you looked] What you see: ${text}`]).slice(-5) });
      appendLog(`${g.id} sees: ${text}`);
      // what it saw stays in its memory (mind.js recall), not only the next turn
      try { window.tablefolkMind?.addMemory(g, `When you looked: ${text}`, 1.6, 'saw'); } catch {}
      state0().globalHistory = (state0().globalHistory || []).concat([`T${state0().turn?.index ?? 0} ${g.id}: ${g.id} sees -> ${text}`]).slice(-20);
      showSight(g.id, img, text);
      return text;
    },
  };
  const state0 = () => world.state;
  function showSight(id, img, text) {
    let card = document.getElementById('sightCard');
    if (!card) { card = document.createElement('figure'); card.id = 'sightCard'; card.innerHTML = '<img alt=""><figcaption></figcaption>'; document.body.appendChild(card); }
    card.querySelector('img').src = img;
    card.querySelector('figcaption').innerHTML = '<b></b> <span></span>';
    card.querySelector('b').textContent = id + ' sees:'; card.querySelector('span').textContent = text;
    card.classList.remove('show'); void card.offsetWidth; card.classList.add('show');
    clearTimeout(showSight.t); showSight.t = setTimeout(() => card.classList.remove('show'), 10000);
  }
  // Settings > "Bonsai sees": Bonsai 2 / 2.5 load Qwen's vision projector too (~0.9 GB more; bonsai2.js),
  // so look() and map() hand it the picture itself. Takes effect when Bonsai loads next.
  { const box = el('bonsaiSight');
    if (box) {
      try { box.checked = localStorage.getItem('tablefolk_bonsai_sight') === '1'; } catch {}
      box.addEventListener('change', () => {
        try { localStorage.setItem('tablefolk_bonsai_sight', box.checked ? '1' : '0'); } catch {}
        const on = getActiveEngine(manager) === 'bonsai2';
        appendLog(box.checked ? `Bonsai will see${on ? ': reload the page (or pick the model again) to load its vision part' : ' when it loads'}` : `Bonsai will not see${on && bonsaiSees() ? ' after the model loads again' : ''}`);
      });
    } }
  el('chatSend')?.addEventListener('click', sendChatToAgent);
  // In play the chat box lets go of the keys once you have said your piece:
  // Enter sends and leaves the box, Escape leaves it, a click in the world
  // leaves it, so F, E, Space and WASD act again (they used to type into the
  // box after a message: "ffff" instead of a swing). Enter in the world
  // goes back to the box. The dev page keeps the box focused for chatting.
  const playing = () => !!world.state?.playerAvatar;
  el('chatInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { sendChatToAgent(); if (playing()) e.target.blur(); }
    else if (e.key === 'Escape' && playing()) { e.preventDefault(); e.target.blur(); }
  });
  el('renderCanvas')?.addEventListener('pointerdown', () => { const c = el('chatInput'); if (c && document.activeElement === c) c.blur(); });
  addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !playing()) return;
    const a = document.activeElement;
    if (a && a !== document.body && a.id !== 'renderCanvas') return;
    const c = el('chatInput'); if (!c || c.offsetParent === null) return;
    e.preventDefault(); c.focus();
  });
}

main().catch(err => {
  setStatus('integration error: ' + err.message);
  console.error(err);
});
