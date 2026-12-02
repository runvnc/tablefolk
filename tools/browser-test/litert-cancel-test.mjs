// litert-cancel-test.mjs -- libs/brain/engines/litert-worker.js's generations against a fake LiteRT-LM engine, in
// Node (the worker's script in a vm context with a stub engine): max_tokens is set on the conversation
// (maxOutputTokens) and cut as a backstop, a cancelled generation stops while it writes and is skipped while it
// waits, and the next one then runs. No model, no GPU.
//   node tools/browser-test/litert-cancel-test.mjs
import vm from 'node:vm';
import fs from 'node:fs';
let ok = 0, n = 0;
const t = (name, got, want) => { n++; const pass = JSON.stringify(got) === JSON.stringify(want); if (pass) ok++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const posted = [];
const ctx = { console: { log() {}, warn() {}, error() {}, info() {} }, setTimeout, clearTimeout, setInterval, clearInterval, performance, ReadableStream, TransformStream, URL, fetch: () => { throw new Error('no fetch'); }, navigator: {}, Promise, Error, Object, Map, Set, JSON, Math, String, Number, Array, Date, RegExp };
ctx.self = ctx; ctx.postMessage = m => posted.push(m);
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../../libs/brain/engines/litert-worker.js', import.meta.url), 'utf8'), ctx, { filename: 'litert-worker.js' });

// the fake engine: a token every 5 ms; stops at maxOutputTokens (unless ignoreCap), else at 400 (the window)
const made = [];
function fakeEngine({ ignoreCap = false } = {}) {
  return {
    async createConversation(cfg) {
      const conv = { cfg, cancelled: false, sends: 0,
        cancel() { conv.cancelled = true; },
        async delete() {},
        // (the worker before 2026-12-02 used this for calls without onToken: a whole answer at once)
        async sendMessage() { conv.sends++; const cap = !ignoreCap && cfg.sessionConfig?.maxOutputTokens || 400; await sleep(5 * cap); return { role: 'model', content: '2' + ' and'.repeat(cap - 1) }; },
        sendMessageStreaming(msg) {
          conv.sends++; conv.cancelled = false;
          const cap = !ignoreCap && cfg.sessionConfig?.maxOutputTokens || 400;
          let i = 0;
          return new ReadableStream({
            async pull(ctl) {
              await sleep(5);
              if (conv.cancelled || i >= cap) { ctl.close(); return; }
              i++; ctl.enqueue({ role: 'model', content: i === 1 ? '2' : ' and' });
            },
            cancel() { conv.cancel(); },
          });
        } };
      made.push(conv);
      return conv;
    },
  };
}
const use = eng => vm.runInContext('(e) => { engine = e; currentModel = "gemma4-e2b-litert"; }', ctx)(eng);
let nextId = 1;
const send = (type, payload) => { const id = nextId++; ctx.onmessage({ data: { id, type, ...payload } }); return id; };
const answer = async (id, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { const r = posted.find(m => m.id === id && (m.type === 'result' || m.type === 'error')); if (r) return r; await sleep(5); } return null; };
const gen = (agentId, max_tokens, sys = 'You are kestrel.') => send('generate', { messages: [{ role: 'system', content: sys }, { role: 'user', content: 'Which? Answer with the number only.' }], opts: { agentId, max_tokens }, streaming: false });

use(fakeEngine());
{
  const t0 = Date.now(), id = gen('pick', 4), r = await answer(id);
  t('a pick with max_tokens 4 is set on the conversation', made.at(-1).cfg.sessionConfig?.maxOutputTokens, 4);
  t('... and answers with 4 tokens, quickly', [r?.type, r?.data?.text, Date.now() - t0 < 300], ['result', '2 and and and', true]);
}
{
  const before = made.length, id = gen('pick', 8), r = await answer(id);
  t('the same conversation with another cap is rebuilt', [r?.type, made.length - before, made.at(-1).cfg.sessionConfig?.maxOutputTokens], ['result', 1, 8]);
  const id2 = gen('pick', 8); await answer(id2);
  t('... and used again with the same cap', made.length - before, 1);
}
use(fakeEngine({ ignoreCap: true }));
{
  const id = gen('pick', 4, 'other system'), r = await answer(id);
  t('a library that ignores the cap: cut after cap + 16 chunks', [r?.type, (r?.data?.text.match(/and/g) || []).length], ['result', 20]);
}
use(fakeEngine());
{
  // uncapped (no max_tokens) runs to the window: 400 tokens, 2 s; cancelled after 100 ms
  const t0 = Date.now(), long = gen('pick', 0, 'long one'), next = gen('kestrel', 50, 'kestrel system');
  await sleep(100);
  send('cancel', { target: long });
  const r1 = await answer(long), r2 = await answer(next), took = Date.now() - t0;
  t('a cancel stops the generation being written', [r1?.type, /cancelled/.test(r1?.message || '')], ['error', true]);
  t('... and the next one then runs at once', [r2?.type, took < 800], ['result', true]);
}
{
  const a = gen('a', 0, 'sys a'), b = gen('b', 10, 'sys b'), sendsBefore = made.reduce((x, c) => x + c.sends, 0);
  await sleep(30); send('cancel', { target: b }); await sleep(30); send('cancel', { target: a });
  const ra = await answer(a), rb = await answer(b);
  const sends = made.reduce((x, c) => x + c.sends, 0) - sendsBefore;
  t('a generation cancelled while it waits is never sent to the engine', [ra?.type, rb?.type, /cancelled/.test(rb?.message || ''), sends], ['error', 'error', true, 1]);
  const c = gen('c', 5, 'sys c'), rc = await answer(c);
  t('the engine goes on after cancels', rc?.type, 'result');
}
console.log(`\n${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
