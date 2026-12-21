// endpoint-check-test.mjs: the endpoint brain is ready only once it answers, and says why when it does not
// (app/llm_js/endpoint-check.js). No browser: a local HTTP server stands in for the Worker's /api/llm (403), a wrong
// address (404), a model that answers nothing, a model that thinks anyway, and one that answers; the requests go
// through the game's own client (libs/brain/engines/openai.js) and askWithRoom, as a turn's do.
import assert from 'node:assert';
import http from 'node:http';
import { resolveBaseURL, setServerAI, serverAI, learnServerAI, placeOf, scrub, reasonOf, failureText, checkEndpoint, thinkingOff, CHECK_MESSAGES, SERVER_PATH } from '../app/llm_js/endpoint-check.js';
import { OpenAI, collect } from '../libs/brain/engines/openai.js';
import { askWithRoom } from '../app/llm_js/thinks-anyway.js';
console.info = () => {};
const KEY = 'sk-or-v1-' + 'abcdef0123456789'.repeat(3);

// 1. a blank address is not '/api/llm/v1' where the site's server runs no AI
assert.equal(resolveBaseURL({ saved: '', serverAI: false }), '', 'the Worker: none set');
assert.equal(resolveBaseURL({ saved: '', serverAI: true }), SERVER_PATH, 'the Bun server with a key: its proxy');
assert.equal(resolveBaseURL({ saved: 'https://openrouter.ai/api/v1', serverAI: false }), 'https://openrouter.ai/api/v1');
assert.equal(resolveBaseURL({ fromLink: 'http://x:1/v1', saved: 'https://openrouter.ai/api/v1' }), 'http://x:1/v1', '?llm= wins');
assert.equal(resolveBaseURL({ saved: '   ', serverAI: false }), '', 'blanks are blank');
globalThis.location = new URL('https://tablefolk.world/app/');
assert.equal(serverAI(), false, 'a public host is taken to have none until it says');
globalThis.location = new URL('http://localhost:8000/app/');
assert.equal(serverAI(), true);

// 2. words: no key, the address as people say it
assert.equal(placeOf('https://openrouter.ai/api/v1'), 'OpenRouter');
assert.equal(placeOf('http://user:pw@192.168.1.5:8080/v1?k=1'), '192.168.1.5:8080/v1');
assert.equal(placeOf('http://localhost:8000/api/llm/v1'), 'this site\'s server');
assert.equal(scrub(`bad key ${KEY} and Bearer ${KEY}`, KEY).includes('abcdef'), false);
assert.equal(scrub('token sk-or-v1-zzzzzzzzzzzzzzzzzzzz leaked'), 'token [key] leaked');
const cfgOR = { baseURL: 'https://openrouter.ai/api/v1', apiKey: KEY, model: 'qwen/qwen4-35b-a3b' };
assert.match(failureText({ baseURL: '', model: 'qwen/qwen4-35b-a3b' }, { code: 'unset' }), /no address is saved \(qwen\/qwen4-35b-a3b\)\. The characters are using their prepared lines\./);
assert.equal(failureText({ baseURL: 'http://localhost:9/v1' }, { code: 'http', status: 404, detail: 'Not Found' }), 'Your AI server at localhost:9/v1 did not answer (404: Not Found). The characters are using their prepared lines.');
assert.match(failureText(cfgOR, { code: 'http', status: 401, detail: 'User not found.' }), /^OpenRouter \(qwen\/qwen4-35b-a3b\) refused the request \(401: User not found\.\)/);
assert.match(failureText(cfgOR, { code: 'empty' }), /answered with nothing \(0 tokens\)/);
assert.match(failureText(cfgOR, { code: 'unreachable', detail: 'Failed to fetch' }), /could not be reached \(Failed to fetch\)/);
assert.match(failureText(cfgOR, { code: 'timeout', ms: 45000 }), /did not answer in 45 s/);
assert.equal(reasonOf(Object.assign(new Error(`LLM request failed (401): no such key ${KEY}`), { status: 401 }), KEY).detail.includes('abcdef'), false, 'the key never reaches the words');

// 3. thinking off for OpenRouter (reasoning.enabled false), the kwargs for a local server, nothing for api.openai.com
{ const b = {}; thinkingOff(b, cfgOR); assert.deepEqual(b, { reasoning: { enabled: false } }); }
{ const b = {}; thinkingOff(b, { baseURL: 'http://localhost:8080/v1', model: 'qwen4' }); assert.deepEqual(b, { chat_template_kwargs: { enable_thinking: false } }); }
{ const b = {}; thinkingOff(b, { baseURL: 'https://api.openai.com/v1', model: 'gpt-5' }); assert.deepEqual(b, {}); }

// 4. against a server: what each address answers
const seen = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    seen.push({ url: req.url, auth: req.headers.authorization || '', body: body ? JSON.parse(body) : null });
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const sse = chunks => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const c of chunks) res.write('data: ' + JSON.stringify(c) + '\n\n'); res.end('data: [DONE]\n\n'); };
    const delta = (content, extra = {}) => ({ choices: [{ delta: { content, ...extra }, finish_reason: null }] });
    if (req.url === '/api/status') return send(200, { characters: { key: false }, site: 'cloudflare' });
    if (req.url.startsWith('/api/llm/')) return send(403, { error: { message: 'this site does not run AI models: use a model in your browser, or your own key or server (Brain options)' } });
    if (req.url.startsWith('/empty/')) return sse([delta(''), { choices: [{ delta: {}, finish_reason: 'stop' }] }]);
    // thinks whatever it is told: all the room goes to reasoning unless it is given more (thinks-anyway.js)
    if (req.url.startsWith('/thinker/')) { const b = JSON.parse(body); return sse(b.max_tokens > 100 ? [delta('', { reasoning: 'hmm '.repeat(30) }), delta('Hello!'), { choices: [{ delta: {}, finish_reason: 'stop' }] }] : [delta('', { reasoning: 'hmm '.repeat(30) }), { choices: [{ delta: {}, finish_reason: 'length' }] }]); }
    if (req.url.startsWith('/good/')) return sse([delta('Hello'), delta(' there.'), { choices: [{ delta: {}, finish_reason: 'stop' }] }]);
    send(404, { error: { message: 'Not Found' } });
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
// the way a turn asks (agent-brain.js generateEndpoint): stream, thinking off, room if it thinks anyway
const asker = cfg => () => {
  const client = new OpenAI({ baseURL: cfg.baseURL, apiKey: cfg.apiKey, timeout: 5000 });
  const body = { model: cfg.model, messages: CHECK_MESSAGES, max_tokens: 16, temperature: 0, stream: true };
  const kind = thinkingOff(body, cfg);
  let thought = 0;
  const send = async b => { thought = 0; const r = await collect(await client.chat.completions.create(b), null, n => { thought = n; }); return { ...r, thought }; };
  return askWithRoom(send, body, { key: cfg.baseURL + '|' + cfg.model, ...kind }).then(o => o.text);
};
setServerAI(null); assert.equal(await learnServerAI(fetch, base), false, '/api/status of the Worker: no AI here');

let r = await checkEndpoint(asker({ baseURL: base + '/api/llm/v1', model: 'qwen/qwen4-35b-a3b' }), { timeoutMs: 5000 });
assert.equal(r.ok, false); assert.equal(r.status, 403); assert(r.ms < 2000, 'fails at once, as the owner saw (0.1 s)');
assert.match(failureText({ baseURL: base + '/api/llm/v1', model: 'qwen/qwen4-35b-a3b' }, r), /refused the request \(403: this site does not run AI models/);

r = await checkEndpoint(asker({ baseURL: base + '/wrong/v1', apiKey: KEY, model: 'm' }), { timeoutMs: 5000, key: KEY });
assert.equal(r.ok, false); assert.equal(r.status, 404);
const words = failureText({ baseURL: base + '/wrong/v1', model: 'm' }, r);
assert.match(words, /^Your AI server at 127\.0\.0\.1:\d+\/wrong\/v1 \(m\) did not answer \(404: Not Found\)\. The characters are using their prepared lines\.$/);
assert(!words.includes(KEY.slice(10)), 'no key in the words');

r = await checkEndpoint(asker({ baseURL: base + '/empty/v1', model: 'm' }), { timeoutMs: 5000 });
assert.deepEqual([r.ok, r.code], [false, 'empty'], 'an empty answer is not ready');

r = await checkEndpoint(asker({ baseURL: 'http://127.0.0.1:9/v1', model: 'm' }), { timeoutMs: 5000 });
assert.deepEqual([r.ok, r.code], [false, 'unreachable']);

r = await checkEndpoint(() => new Promise(() => {}), { timeoutMs: 300 });
assert.deepEqual([r.ok, r.code], [false, 'timeout']);

// OpenRouter-shaped: a model that thinks anyway still gets text back from a 16-token answer
seen.length = 0;
r = await checkEndpoint(asker({ baseURL: base + '/thinker/openrouter.ai/v1', apiKey: KEY, model: 'qwen/qwen4-35b-a3b' }), { timeoutMs: 5000 });
assert.equal(r.ok, true, 'room given: ' + JSON.stringify(r)); assert.equal(r.text, 'Hello!');
assert.deepEqual(seen[0].body.reasoning, { enabled: false }, 'asked not to think on OpenRouter'); assert.equal(seen[0].body.max_tokens, 16);
assert(seen[1].body.max_tokens > 100, 'then room for it'); assert.equal(seen[0].auth, 'Bearer ' + KEY, 'the key goes only in the header');

r = await checkEndpoint(asker({ baseURL: base + '/good/v1', model: 'qwen/qwen4-35b-a3b' }), { timeoutMs: 5000 });
assert.deepEqual([r.ok, r.text], [true, 'Hello there.']);
server.close();
console.log('endpoint-check: all ok');
