// thinks-anyway-test.mjs: short answers from a model that reasons whatever it is told (app/llm_js/thinks-anyway.js)
import assert from 'node:assert';
import { askWithRoom, thinksAnyway, ROOM } from '../app/llm_js/thinks-anyway.js';
console.info = () => {};
// a fake model: "needs" tokens of thinking before its answer
const model = needs => { const sent = []; return { sent, send: async b => { sent.push(b); return needs && b.max_tokens <= needs ? { text: '', thought: 400, finish_reason: 'length' } : { text: '2', thought: needs ? 400 : 0, finish_reason: 'stop' }; } }; };
const body = { max_tokens: 50, chat_template_kwargs: { enable_thinking: false } };
let m = model(0); assert.equal((await askWithRoom(m.send, body, { key: 'plain' })).text, '2'); assert.equal(m.sent.length, 1); assert(!thinksAnyway('plain')); assert.deepEqual(m.sent[0], body);
m = model(300); assert.equal((await askWithRoom(m.send, body, { key: 'muse' })).text, '2'); assert.equal(m.sent.length, 2); assert.equal(m.sent[1].max_tokens, 50 + ROOM); assert.deepEqual(m.sent[1].chat_template_kwargs, { enable_thinking: false, reasoning_effort: 'low' });
m.sent.length = 0; assert.equal((await askWithRoom(m.send, body, { key: 'muse' })).text, '2'); assert.equal(m.sent.length, 1, 'learned: room at once'); assert.equal(body.max_tokens, 50, 'the caller\'s body is left alone');
m = model(20); assert.equal((await askWithRoom(m.send, body, { key: 'quick' })).text, '2'); assert.equal(m.sent.length, 1, 'a whole answer is kept'); assert(thinksAnyway('quick'));
m = model(300); await askWithRoom(m.send, { max_tokens: 2000 }, { key: 'on', wantsThinking: true }); assert.equal(m.sent.length, 1); assert(!thinksAnyway('on'), 'thinking on request teaches nothing');
m = model(300); await askWithRoom(m.send, { max_tokens: 50 }, { key: 'or', openRouter: true }); assert.deepEqual(m.sent[1].reasoning, { effort: 'low' });
m = model(300); await askWithRoom(m.send, { max_tokens: 50 }, { key: 'st', strict: true }); assert.deepEqual(Object.keys(m.sent[1]), ['max_tokens']);
m = model(9000); assert.equal((await askWithRoom(m.send, body, { key: 'never' })).text, ''); assert.equal(m.sent.length, 2, 'once more, not for ever');
console.log('thinks-anyway: all ok');
