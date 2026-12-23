// The decision model on this computer's own llama.cpp, started and stopped from the page (app/decider-server.js), only for callers on this computer.
//   GET /api/decider-server/status -> { available (llama.cpp is installed), running (started here), tail }    POST .../start    POST .../stop
// `llama serve -hf` adds the model to llama.cpp's one background server (port 9931) and lets go of it when the process ends: the player's other models stay.
import { isLoopbackReq } from './sd-server.js';
const ARGS = ['serve', '-hf', 'fxoz/pplx-decider-flash-v1.3-GGUF', '-np', '1', '-c', '8192', '-b', '4096', '-ub', '4096'];   // the same line as app/decider-server.js CMD
let proc = null, tail = '';
const llama = () => Bun.which('llama');
async function listen(stream) { const d = new TextDecoder(); try { for await (const c of stream) { const t = d.decode(c).split(/[\r\n]+/).map(s => s.replace(/\x1b\[[0-9;]*m/g, '').trim()).filter(Boolean).at(-1); if (t) tail = t.slice(-200); } } catch {} }
function start() {
  if (proc) return { ok: true, running: true }; const exe = llama(); if (!exe) return { ok: false, error: 'llama.cpp (the "llama" program) is not installed on this computer' };
  try { tail = ''; const p = proc = Bun.spawn([exe, ...ARGS], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' }); listen(p.stdout); listen(p.stderr); p.exited.then(() => { if (proc === p) proc = null; }); return { ok: true, running: true }; } catch (e) { proc = null; return { ok: false, error: String(e?.message || e) }; }
}
export async function handleDeciderServer(req, url, server) {
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }), what = url.pathname.split('/').pop();
  if (!isLoopbackReq(req, server)) return json({ available: false, error: 'Only available from localhost.' }, 403);
  if (what === 'status' && req.method === 'GET') return json({ available: !!llama(), running: !!proc, tail });
  if (what === 'start' && req.method === 'POST') { const r = start(); return json(r, r.ok ? 200 : 500); }
  if (what === 'stop' && req.method === 'POST') { const p = proc; if (p) { p.kill('SIGINT'); await Promise.race([p.exited, new Promise(r => setTimeout(r, 5000))]); if (proc === p) { p.kill(); proc = null; } } return json({ ok: true, running: false }); }
  return json({ error: 'not found' }, 404);
}
process.on('exit', () => { try { proc?.kill(); } catch {} });
