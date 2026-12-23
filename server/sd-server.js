// Local sd-server (stable-diffusion.cpp + Ternary Bonsai Image 4B) launcher for
// the Bun dev/local server. Only allows loopback callers (127.0.0.1 / ::1).
//
//   GET  /api/sd-server/status  -> { available, running, ready, port, baseURL, gpu, tail }
//   POST /api/sd-server/start   -> starts (or reuses) container "tablefolk-sd-server" on a free port (8081+)
//   POST /api/sd-server/stop    -> stops & removes container "tablefolk-sd-server"
import { createServer } from 'node:net';

const CONTAINER = 'tablefolk-sd-server';
const VOLUME = 'tablefolk-sd-models';
const IMAGE_CUDA = 'ghcr.io/leejet/stable-diffusion.cpp:master-cuda';
const IMAGE_CPU = 'ghcr.io/leejet/stable-diffusion.cpp:master-cpu';

const MODEL_DIT = 'https://huggingface.co/Aatricks/bonsai-image-ternary-4B-FLUX2-klein-GGUF/resolve/main/bonsai-flux2-klein-ternary-q2_k.gguf';
const MODEL_VAE = 'https://huggingface.co/Comfy-Org/Flux-2-Dev/resolve/main/split_files/vae/flux2-vae.safetensors';
const MODEL_LLM = 'https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf';

const BOOT_SCRIPT = [
  'set -e',
  'mkdir -p /models',
  'dl() { [ -s "$2" ] || { echo "Downloading $2..."; (command -v curl >/dev/null && curl -fL --retry 3 -o "$2.part" "$1" || wget -O "$2.part" "$1") && mv "$2.part" "$2"; }; }',
  `dl "${MODEL_DIT}" /models/bonsai-flux2-klein-ternary-q2_k.gguf`,
  `dl "${MODEL_VAE}" /models/flux2-vae.safetensors`,
  `dl "${MODEL_LLM}" /models/Qwen3-4B-Q4_K_M.gguf`,
  'exec sd-server --diffusion-model /models/bonsai-flux2-klein-ternary-q2_k.gguf --vae /models/flux2-vae.safetensors --llm /models/Qwen3-4B-Q4_K_M.gguf --cfg-scale 1.0 --steps 4 --offload-to-cpu --diffusion-fa --vae-tiling --listen-ip 0.0.0.0 --listen-port 8081 --cors-origins "*"',
].join(' && ');

async function runCmd(cmd, timeoutMs = 10000) {
  try {
    const proc = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' });
    const timer = setTimeout(() => { try { proc.kill(); } catch {} }, timeoutMs);
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    clearTimeout(timer);
    return { code, out: out.trim(), err: err.trim() };
  } catch (e) {
    return { code: -1, out: '', err: String(e?.message || e) };
  }
}

export function isLoopbackReq(req, server) {
  try {
    // (another website's page may send a POST here from the player's own browser: only this site's pages may start things)
    const o = req.headers.get('origin'); if (o && new URL(o).host !== new URL(req.url).host) return false;
    const u = new URL(req.url);
    const h = u.hostname.toLowerCase();
    if (h !== 'localhost' && h !== '127.0.0.1' && h !== '[::1]' && h !== '::1') return false;
    const ip = server?.requestIP?.(req)?.address || '';
    if (ip && ip !== '127.0.0.1' && ip !== '::1' && ip !== '::ffff:127.0.0.1') return false;
    return true;
  } catch { return false; }
}

function portFree(port) {
  return new Promise(resolve => {
    const srv = createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

async function pickPort(start = 8081, end = 8090) {
  for (let p = start; p <= end; p++) {
    if (await portFree(p)) return p;
  }
  return start;
}

async function dockerAvailable() {
  const r = await runCmd(['docker', 'info', '--format', '{{.ServerVersion}}'], 3000);
  return r.code === 0 && !!r.out;
}

async function hasNvidia() {
  const r = await runCmd(['nvidia-smi', '-L'], 2500);
  return r.code === 0 && /GPU\s+0/i.test(r.out);
}

async function inspectContainer() {
  const r = await runCmd(['docker', 'inspect', '--format', '{{.State.Running}}|{{(index (index .NetworkSettings.Ports "8081/tcp") 0).HostPort}}', CONTAINER], 3000);
  if (r.code !== 0) return { exists: false, running: false, port: null };
  const [runStr, portStr] = r.out.split('|');
  const port = +portStr > 0 ? +portStr : null;
  return { exists: true, running: runStr === 'true', port };
}

async function probeReady(port) {
  if (!port) return false;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(`http://127.0.0.1:${port}/v1/models`, { signal: ctl.signal });
    clearTimeout(t);
    return r.ok;
  } catch { return false; }
}

async function recentLogs() {
  const r = await runCmd(['docker', 'logs', '--tail', '6', CONTAINER], 3000);
  return (r.out || r.err || '').split('\n').filter(Boolean).slice(-4).join(' | ').slice(0, 320);
}

async function getStatus() {
  const available = await dockerAvailable();
  if (!available) return { available: false, running: false, ready: false, port: null, baseURL: null, gpu: false, tail: '' };
  const [info, gpu] = await Promise.all([inspectContainer(), hasNvidia()]);
  const ready = info.running && info.port ? await probeReady(info.port) : false;
  const tail = info.exists ? await recentLogs() : '';
  return {
    available: true,
    running: info.running,
    ready,
    port: info.port,
    baseURL: info.port ? `http://127.0.0.1:${info.port}/v1` : null,
    gpu,
    tail,
  };
}

async function startContainer() {
  if (!(await dockerAvailable())) return { ok: false, error: 'Docker is not running or not installed on this machine.' };
  const cur = await inspectContainer();
  if (cur.running && cur.port) {
    const ready = await probeReady(cur.port);
    return { ok: true, already: true, running: true, ready, port: cur.port, baseURL: `http://127.0.0.1:${cur.port}/v1`, tail: await recentLogs() };
  }
  if (cur.exists) await runCmd(['docker', 'rm', '-f', CONTAINER], 5000);
  const port = await pickPort(8081, 8090);
  const tryGpu = await hasNvidia();

  const launch = async (useGpu) => {
    const args = [
      'docker', 'run', '-d', '--rm',
      '--name', CONTAINER,
      ...(useGpu ? ['--gpus', 'all'] : []),
      '-p', `127.0.0.1:${port}:8081`,
      '-v', `${VOLUME}:/models`,
      '--entrypoint', 'sh',
      useGpu ? IMAGE_CUDA : IMAGE_CPU,
      '-c', BOOT_SCRIPT,
    ];
    return await runCmd(args, 60000);
  };

  let usedGpu = tryGpu;
  let r = await launch(tryGpu);
  if (r.code !== 0 && tryGpu && /gpu|nvidia|device driver|unknown flag/i.test(r.err)) {
    usedGpu = false;
    await runCmd(['docker', 'rm', '-f', CONTAINER], 3000);
    r = await launch(false);
  }
  if (r.code !== 0) {
    return { ok: false, error: r.err || r.out || 'docker run failed' };
  }
  return {
    ok: true,
    running: true,
    ready: false,
    port,
    baseURL: `http://127.0.0.1:${port}/v1`,
    gpu: usedGpu,
    tail: 'Starting sd-server (first run downloads Ternary Bonsai Image 4B models into Docker volume tablefolk-sd-models)…',
  };
}

export async function handleSdServer(req, url, server) {
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!isLoopbackReq(req, server)) {
    return json({ available: false, error: 'Only available from localhost.' }, 403);
  }
  if (url.pathname === '/api/sd-server/status' && req.method === 'GET') {
    return json(await getStatus());
  }
  if (url.pathname === '/api/sd-server/start' && req.method === 'POST') {
    const res = await startContainer();
    return json(res, res.ok ? 200 : 500);
  }
  if (url.pathname === '/api/sd-server/stop' && req.method === 'POST') {
    await runCmd(['docker', 'rm', '-f', CONTAINER], 5000);
    return json({ ok: true, running: false });
  }
  return json({ error: 'not found' }, 404);
}
