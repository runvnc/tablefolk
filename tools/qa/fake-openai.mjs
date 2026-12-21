// fake-openai.mjs: a stand-in OpenAI-compatible server for tests of "The characters' AI" (app/characters-ai.js):
// GET /v1/models lists two models; POST /v1/chat/completions answers (streamed or not) with a line that names the
// model it was asked for, so a picture shows which model spoke. CORS open. Every request is logged on stdout.
//   node tools/qa/fake-openai.mjs [port=8080]
import http from 'node:http';
const PORT = +(process.argv[2] || 8080), MODELS = ['fake-tavern-7b', 'fake-bard-3b'];
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (req.method === 'GET' && req.url.startsWith('/v1/models')) {
      console.log(new Date().toISOString(), 'GET /v1/models');
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json', Server: 'fake-openai' });
      return res.end(JSON.stringify({ object: 'list', data: MODELS.map(id => ({ id, object: 'model', owned_by: 'fake' })) }));
    }
    if (req.method === 'POST' && req.url.startsWith('/v1/chat/completions')) {
      let j = {}; try { j = JSON.parse(body || '{}'); } catch {}
      const model = j.model || MODELS[0], last = [...(j.messages || [])].reverse().find(m => m.role === 'user');
      const asked = typeof last?.content === 'string' ? last.content : JSON.stringify(last?.content || '');
      console.log(new Date().toISOString(), 'POST chat', model, 'stream=' + !!j.stream, asked.slice(-80).replace(/\s+/g, ' '));
      if (!j.messages) { res.writeHead(400, { ...cors, 'Content-Type': 'application/json' }); return res.end('{"error":{"message":"no messages"}}'); }
      const text = /hello/i.test(asked) && asked.length < 40 ? 'Hello.' : `say "This is ${model} on the fake local server: the fire is warm, sit with us."`;
      if (!j.stream) { res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ id: 'x', object: 'chat.completion', model, choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 12, total_tokens: 22 } })); }
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      const words = text.split(/(?<= )/);
      for (const w of words) res.write('data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model, choices: [{ index: 0, delta: { content: w }, finish_reason: null }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: words.length, total_tokens: 10 + words.length } }) + '\n\n');
      res.end('data: [DONE]\n\n');
      return;
    }
    res.writeHead(404, cors); res.end();
  });
}).listen(PORT, () => console.log('fake OpenAI-compatible server on', PORT));
