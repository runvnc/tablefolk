#!/usr/bin/env bun
// Tablefolk server (Bun).
//
//   bun server/server.js [port] [--litert] [--world-loading] [--byo-model]
//
// Serves the project's static files (the app at /app/), and:
//   /api/llm/v1/...     OpenAI-compatible proxy for the characters' "endpoint"
//                       brain (LLM_* settings; the key never reaches the page)
//   /api/local/v1/...   the same, to litert-lm serve on this machine
//   /builder/<prompt>   writes a scenario from a prompt and opens it (the
//                       builder page, or with --world-loading / WORLD_VIEW=loading
//                       a plain loading screen; ?view= overrides per link);
//                       /world and /world/... (the old address) redirect there
//   /api/worlds         the worlds in scenarios/ (title, packages; the builder's "Edit a world"; worlds.js)
//   /api/generate       the generator itself (JSON or a server-sent-event stream)
//   /api/revise         POST {scenario, request}: the generator changes a scenario
//   /api/critique       POST {scenario, mapText, image}: one review round of the builder's agent
//   /api/worldgen/messages  POST: the generator's prompt, for a visitor's own model
//   /api/worldgen/agent, /api/worldgen/tool  POST: the builder's agent mode (server/worldgen-tools.js)
//   /api/worldgen/step   POST: one agent step on this server's own model (cloud / server)
//                       (their browser calls it; /api/finish checks the answer)
//   --byo-model / BYO_MODEL=1: visitors bring their own model (settings.js guestMay)
//   /api/status         what is configured (never keys)
//   /admin              the admin page (password set on first start;
//                       delete .admin/password.json or pass --reset-admin to reset)
//   /api/voices         voice genders and descriptions (set on /admin)
// See server/config.js for the settings.
import { join, normalize, extname } from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { config, ROOT, LITERT_URL, SPEECH_MODEL } from './config.js';
import { handleWorld, handleGenerate, handleRevise, handleCritique, handleFinish, handleWorldgenMessages, handleWorldgenAgent, handleWorldgenStep, worldgenOptions } from './generate.js';
import { guestMay } from './settings.js';
import { saveLibraryProp, saveLibraryBody } from './library.js';
import { setupAdmin, handleAdmin, savedWorld, isAdmin, ownerRequests, requestIps, overLimit } from './admin.js';
import { handleSdServer } from './sd-server.js';
import { handleDeciderServer } from './decider-server.js';
import { listWorlds } from './worlds.js';

const args = process.argv.slice(2);
const port = +(args.find(a => /^\d+$/.test(a)) || config.port);
if (args.includes('--litert')) config.startLitert = true;
if (args.includes('--world-loading')) config.worldView = 'loading';
if (args.includes('--byo-model')) config.byoModel = true;
config.port = port;
await setupAdmin({ reset: args.includes('--reset-admin') });

function headersFor(path) {
  const h = {
    'Access-Control-Allow-Origin': '*',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
  };
  // Entry points must be revalidated or browsers keep running an old build:
  // preflight.js carries every other file's ?v= version string. Assets too:
  // they have no version strings and get replaced in place. The libraries in
  // libs/ too: they import each other without version strings (libs/README.md).
  if (path.endsWith('.html') || path.endsWith('/') || path.endsWith('preflight.js') || path.includes('/assets/') || path.startsWith('/libs/')) h['Cache-Control'] = 'no-cache';
  return h;
}

const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.litertlm': 'application/octet-stream', '.md': 'text/markdown; charset=utf-8' };

// Short links to the worlds in scenarios/: /oracle, /goblin-bakery. A single
// path word that is no file or folder here, matching scenarios/<word>.json or
// scenarios/the-<word>.json, redirects to the app with that world (with the
// link's own query, e.g. /oracle?intro=1). 302: the names may change.
function scenarioShortLink(url) {
  const m = url.pathname.match(/^\/([a-z0-9][a-z0-9-]{1,60})\/?$/i);
  if (!m || existsSync(join(ROOT, m[1]))) return null;
  const word = m[1].toLowerCase();
  for (const name of [word, 'the-' + word]) {
    if (!existsSync(join(ROOT, 'scenarios', name + '.json'))) continue;
    const q = new URLSearchParams(url.search); q.set('scenario', '../scenarios/' + name + '.json');
    return Response.redirect('/app/?' + q.toString().replace(/%2F/g, '/'), 302);
  }
  return null;
}

// /docs/: the documentation site, built by `cd docs && bun install && bun run build`
// (cloud/build.mjs does it for tablefolk.world). Clean URLs: /docs/play/gameplay is gameplay.html.
const DOCS_DIST = join(ROOT, 'docs/.vitepress/dist');
function serveDocs(url) {
  if (url.pathname === '/docs') return Response.redirect('/docs/' + url.search, 301);
  if (!existsSync(DOCS_DIST)) return new Response('The documentation is not built on this server: cd docs && bun install && bun run build (or read it at https://tablefolk.world/docs/).', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const rel = decodeURIComponent(url.pathname.slice('/docs'.length)) || '/';
  const base = normalize(join(DOCS_DIST, rel));
  if (!base.startsWith(DOCS_DIST)) return new Response('forbidden', { status: 403 });
  const file = [base, join(base, 'index.html'), base + '.html'].find(f => existsSync(f) && statSync(f).isFile()) || join(DOCS_DIST, '404.html');
  const f = Bun.file(file), type = TYPES[extname(file)] || f.type;
  return new Response(f, { status: file.endsWith('404.html') && !base.endsWith('404.html') ? 404 : 200, headers: { ...headersFor(url.pathname), 'Content-Type': type } });
}

async function serveStatic(req, url) {
  if (url.pathname === '/docs' || url.pathname.startsWith('/docs/')) return serveDocs(url);
  const short = scenarioShortLink(url); if (short) return short;
  let rel = decodeURIComponent(url.pathname);
  const file0 = normalize(join(ROOT, rel));
  if (!file0.startsWith(ROOT) || /(^|\/)\.(env|git|admin)(\/|$)/.test(rel)) return new Response('forbidden', { status: 403 });
  let file = file0;
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!rel.endsWith('/')) return Response.redirect(url.pathname + '/' + url.search, 301);
    file = join(file, 'index.html');
  }
  if (!existsSync(file)) return new Response('not found', { status: 404, headers: headersFor(rel) });
  const f = Bun.file(file), type = TYPES[extname(file)] || f.type;
  return new Response(f, { headers: { ...headersFor(rel), 'Content-Type': type } });
}

// Forward an OpenAI-style request, filling in the endpoint's key and default
// model. Responses (streams included) pass straight through.
// Visitors who are not the admin: only when the admin page allows it
// (config.guestBrain), always the configured model with a capped reply, and
// at most RATE requests per client in RATE_MS (one turn is one request; a
// world living on its own makes about one every 5 s).
const RATE = 240, RATE_MS = 10 * 60e3, hits = new Map();
function limited(ip) {
  const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < RATE_MS);
  h.push(now); hits.set(ip, h);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > RATE_MS) hits.delete(k);
  return h.length > RATE;
}
async function proxy(req, url, prefix, ep, ip = '', which = 'cloud', local = false) {
  const sub = url.pathname.slice(prefix.length);
  if (req.method === 'OPTIONS') return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
  if (!['/models', '/chat/completions'].includes(sub)) return Response.json({ error: { message: 'only /models and /chat/completions are proxied' } }, { status: 404 });
  // the admin, or anyone on this machine itself (the owner), is not a visitor
  const guest = !isAdmin(req) && !local;
  if (guest && !guestMay.brain(which)) return Response.json({ error: { message: which === 'local' ? 'this server\'s local model is not open to visitors' : 'the server\'s AI is not open to visitors: use a model in your browser, or your own key or server (Brain options)' } }, { status: 403 });
  if (guest && req.method === 'POST' && limited(ip)) return Response.json({ error: { message: 'too many requests: wait a few minutes' } }, { status: 429 });
  let body;
  if (req.method === 'POST') {
    body = await req.json().catch(() => null);
    if (!body) return Response.json({ error: { message: 'JSON body required' } }, { status: 400 });
    if (!body.model || guest) body.model = ep.model;
    if (guest) body.max_tokens = Math.min(+body.max_tokens || 1024, 2048);
  }
  try {
    const up = await fetch(ep.baseURL + sub, {
      method: req.method,
      headers: { 'Content-Type': 'application/json', ...(ep.apiKey ? { Authorization: 'Bearer ' + ep.apiKey } : {}), ...(ep.headers || {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return new Response(up.body, { status: up.status, headers: { 'Content-Type': up.headers.get('content-type') || 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' } });
  } catch (e) {
    return Response.json({ error: { message: `upstream ${ep.baseURL} unreachable: ${e.message}` } }, { status: 502 });
  }
}

// Speech to text with Gemma 4's own audio input (litert-lm serve and a model
// with an audio encoder). The page posts 16 kHz mono WAV.
let speechChecked = null;
async function speechAvailable() {
  if (speechChecked && Date.now() - speechChecked.at < 30000) return speechChecked.ok;
  let ok = false;
  try { const r = await fetch(LITERT_URL + '/models', { signal: AbortSignal.timeout(1500) }); ok = (await r.json()).data?.some(m => m.id === SPEECH_MODEL.split(',')[0]); } catch {}
  speechChecked = { ok, at: Date.now() };
  return ok;
}
async function transcribe(req) {
  const wav = Buffer.from(await req.arrayBuffer());
  if (wav.length < 1000 || wav.length > 20e6) return Response.json({ error: 'expected a WAV recording up to 20 MB' }, { status: 400 });
  try {
    const t0 = Date.now();
    const r = await fetch(LITERT_URL + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: SPEECH_MODEL, max_tokens: 200, temperature: 0, messages: [{ role: 'user', content: [
        { type: 'text', text: 'Transcribe this speech exactly. Output only the spoken words, nothing else.' },
        { type: 'input_audio', input_audio: { data: wav.toString('base64'), format: 'wav' } }] }] }),
    });
    const d = await r.json();
    if (!r.ok) return Response.json({ error: d.error?.message || 'transcription failed' }, { status: 502 });
    const text = String(d.choices?.[0]?.message?.content || '').trim().replace(/^["']|["']$/g, '');
    return Response.json({ text, ms: Date.now() - t0, model: SPEECH_MODEL });
  } catch (e) {
    return Response.json({ error: 'local speech model unreachable (start litert-lm serve): ' + e.message }, { status: 503 });
  }
}

// Built-in skills (skills/<id>/skill.json), for discovery.
async function listSkills() {
  const { readdirSync, readFileSync } = await import('node:fs');
  const out = [];
  for (const d of readdirSync(join(ROOT, 'skills'), { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    try { const m = JSON.parse(readFileSync(join(ROOT, 'skills', d.name, 'skill.json'), 'utf8')); out.push({ ref: d.name, id: m.id, name: m.name, version: m.version, description: m.description, commands: Object.keys(m.commands || {}), code: !!m.module }); } catch {}
  }
  return Response.json({ skills: out });
}

async function listRoles() {
  const { readdirSync, readFileSync } = await import('node:fs');
  const out = [];
  for (const d of readdirSync(join(ROOT, 'roles'), { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    try { const m = JSON.parse(readFileSync(join(ROOT, 'roles', d.name, 'role.json'), 'utf8')); out.push({ ref: d.name, id: m.id, name: m.name, version: m.version, description: m.description, skills: m.skills || [], commands: m.commands || [] }); } catch {}
  }
  return Response.json({ roles: out });
}

const server = Bun.serve({
  port, hostname: config.host, idleTimeout: 255,
  async fetch(req, srv) {
    // Behind a reverse proxy or tunnel every request comes from 127.0.0.1:
    // the client's address is in its headers, and such a request is never
    // "this machine". Only a direct loopback request is the owner's.
    const fwd = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    const url = new URL(req.url), ip = fwd || srv?.requestIP?.(req)?.address || '', local = !fwd && /^(127\.|::1$|::ffff:127\.)/.test(ip);
    if (local) ownerRequests.add(req);
    requestIps.set(req, ip);
    const p = url.pathname;
    // / is the landing page (index.html), served as a static file below
    if (p.startsWith('/api/llm/v1/')) return proxy(req, url, '/api/llm/v1', config.characters, ip, 'cloud', local);
    if (p.startsWith('/api/local/v1/')) return proxy(req, url, '/api/local/v1', { baseURL: LITERT_URL, model: 'gemma4-e4b,gpu' }, ip, 'local', local);
    if (p === '/api/generate') return handleGenerate(req, url);
    if (p === '/api/worlds') return Response.json(listWorlds(join(ROOT, 'scenarios')), { headers: { 'Cache-Control': 'no-store' } });
    if (p === '/api/worldgen/options') return Response.json(await worldgenOptions(req), { headers: { 'Cache-Control': 'no-store' } });
    if (p === '/api/revise') return handleRevise(req, url);
    if (p === '/api/critique') return handleCritique(req, url);
    if (p === '/api/finish') return handleFinish(req);
    if (p === '/api/worldgen/messages') return handleWorldgenMessages(req);
    if (p === '/api/worldgen/agent' || p === '/api/worldgen/tool') return handleWorldgenAgent(req, p.slice(14));
    if (p === '/api/worldgen/step') return handleWorldgenStep(req, url);
    if (p === '/api/transcribe' && req.method === 'POST') {
      if (!isAdmin(req) && !config.guestBrain?.local) return Response.json({ error: 'speech input through this server is not open to visitors' }, { status: 403 });
      if (overLimit(req, 'transcribe', 60, 600e3)) return Response.json({ error: 'too many requests: wait a few minutes' }, { status: 429 });
      return transcribe(req);
    }
    if (p.startsWith('/api/sd-server/')) return handleSdServer(req, url, srv);
    if (p.startsWith('/api/decider-server/')) return handleDeciderServer(req, url, srv);
    if (p === '/api/skills') return listSkills();
    if (p === '/api/roles') return listRoles();
    // the builder's old address: /world/... -> /builder/... (308 keeps the method)
    if (p === '/world' || p.startsWith('/world/')) return new Response(null, { status: 308, headers: { Location: '/builder' + p.slice(6) + url.search } });
    if (p === '/builder' || p.startsWith('/builder/')) return handleWorld(req, url, { saved: url.searchParams.get('edit') ? savedWorld(req, url.searchParams.get('edit')) : null });
    // the builder's props into the game's library (assets/pack.json): the owner or the admin only (server/library.js)
    if (p === '/api/library') return Response.json({ canSave: isAdmin(req) });
    if (p === '/api/library/prop' && req.method === 'POST') {
      if (!isAdmin(req)) return Response.json({ error: 'only the owner or the admin can add to the game\'s library' }, { status: 403 });
      const r = saveLibraryProp(ROOT, await req.json().catch(() => ({})));
      return Response.json(r, { status: r.status });
    }
    if (p === '/api/library/body' && req.method === 'POST') {
      if (!isAdmin(req)) return Response.json({ error: 'only the owner or the admin can add to the game\'s library' }, { status: 403 });
      const r = saveLibraryBody(ROOT, await req.json().catch(() => ({})));
      return Response.json(r, { status: r.status });
    }
    if (p === '/admin' || p === '/admin/' || p.startsWith('/api/admin/') || p === '/api/voices') return handleAdmin(req, url);
    if (p === '/api/status') return Response.json({
      characters: { baseURL: config.characters.baseURL, model: config.characters.model, key: !!config.characters.apiKey },
      generator: { baseURL: config.generator.baseURL, model: config.generator.model, key: !!config.generator.apiKey },
      local: LITERT_URL,
      speech: await speechAvailable(),
    });
    return serveStatic(req, url);
  },
});

let litert = null;
if (config.startLitert) {
  const port = new URL(LITERT_URL).port || '9379';
  litert = Bun.spawn(['litert-lm', 'serve', '--port', port], { stdout: 'inherit', stderr: 'inherit' });
  console.log(`started litert-lm serve on ${LITERT_URL}`);
}
// litert-lm serve, when this server started it, goes with it
const stopLitert = () => { try { litert?.kill(); } catch {} process.exit(0); };
process.on('SIGINT', stopLitert); process.on('SIGTERM', stopLitert);

console.log(`Serving tablefolk.world on http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${server.port}/app/`);
console.log(`  characters' endpoint brain -> ${config.characters.baseURL} (${config.characters.model})${config.characters.apiKey ? '' : ' [no key]'}`);
console.log(`  scenario generator         -> ${config.generator.baseURL} (${config.generator.model})${config.generator.apiKey || config.generator.local ? '' : ' [no key]'}`);
