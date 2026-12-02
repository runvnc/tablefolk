// @tablefolk/models -- what the other @tablefolk libraries share for model
// files: where to download them from (the Tablefolk mirror or Hugging Face),
// a quick reachability probe, workers that load from a CDN, and the
// localStorage keys they keep.
//
// The mirror: Tablefolk keeps byte-identical copies of the models it uses on
// its own Cloudflare R2 bucket (geebr-models.mindroot.io and three more
// hostnames), because Hugging Face can be slow. It is for tablefolk.world:
// pages elsewhere download from Hugging Face, unless they call
// setMirror(true). A few files exist only on the mirror (our own conversions,
// noted where they are listed); those always come from there. The player
// can choose (sourcePreference / setSourcePreference: Automatic, the mirror
// or Hugging Face), and every download says where it comes from and how fast
// (downloadTracker, downloadText, sourceLabel, speedMeter).
//
//   import { mirrorAllowed, setMirror, sources, firstReachable, workerUrl, configure } from '@tablefolk/models';
//   sources({ mirror: 'https://geebr-models.mindroot.io/x.gguf', hf: 'https://huggingface.co/.../x.gguf' })
//     -> ['https://huggingface.co/...']                 (not on tablefolk.world)
//     -> ['https://geebr-models.mindroot.io/x.gguf', 'https://huggingface.co/...']   (on tablefolk.world)

export const MIRROR_HOSTS = ['geebr-models.mindroot.io', 'geebr-models-2.mindroot.io', 'geebr-models-3.mindroot.io', 'geebr-models-4.mindroot.io'];
export const MIRROR = 'https://' + MIRROR_HOSTS[0] + '/';
const TABLEFOLK_SITE = /(^|\.)tablefolk\.world$/i;

let mirrorOverride = null;
// true / false forces it; null goes back to the rule (tablefolk.world only)
export function setMirror(on) { mirrorOverride = on == null ? null : !!on; }
export function mirrorAllowed(hostname = globalThis.location?.hostname || '') {
  const pref = sourcePreference();
  if (pref === 'mirror') return true;
  if (pref === 'hf') return false;
  return mirrorOverride ?? TABLEFOLK_SITE.test(hostname);
}

// ---- the player's choice of source: 'auto' (the rule above; Hugging Face only
// when the mirror does not answer, or, for engines that fetch many files, when it
// crawls: autoSwitch), 'mirror' or 'hf'. Kept in localStorage (local 'ModelSource':
// tablefolkModelSource); ?mirror=1 / ?mirror=0 in the page's address wins.
// 'hf' still takes files that exist only on the mirror from there (sources()).
// Workers have no localStorage: pass sourcePreference() to them in their load message.
export const SOURCE_CHOICES = { auto: 'Automatic', mirror: 'Tablefolk mirror (Cloudflare)', hf: 'Hugging Face' };
export function sourcePreference() {
  try {
    const q = new URLSearchParams(globalThis.location?.search || '').get('mirror');
    if (q === '1' || q === 'true' || q === 'mirror') return 'mirror';
    if (q === '0' || q === 'false' || q === 'hf') return 'hf';
  } catch {}
  const v = local.get('ModelSource');
  return v === 'mirror' || v === 'hf' ? v : 'auto';
}
export function setSourcePreference(v) {
  if (v === 'mirror' || v === 'hf') local.set('ModelSource', v); else local.remove('ModelSource');
}

// The URLs to try for a file, in order. `mirror` alone (a file only we host)
// is always returned; `hf` alone too.
export function sources({ mirror, hf } = {}, allowed = mirrorAllowed()) {
  if (mirror && hf) return allowed ? [mirror, hf] : [hf];
  return [mirror || hf].filter(Boolean);
}

// Is this URL answering? (one byte, no caching)
export async function reachable(url, timeoutMs = 8000) {
  try {
    const r = await fetch(url, { cache: 'no-store', headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout?.(timeoutMs) });
    await r.body?.cancel();
    return r.ok;
  } catch { return false; }
}
// The first of urls that answers (the last one is not probed: it is the fallback)
export async function firstReachable(urls) {
  for (const u of urls.slice(0, -1)) if (await reachable(u)) return u;
  return urls[urls.length - 1];
}

// ---- where a download comes from and how fast, in words for the player
//   downloadText('ZONOS3-Mini', url, { loaded, total, rate })
//     -> 'Downloading ZONOS3-Mini from the Tablefolk mirror on Cloudflare… 42% · 4.1 MB/s'
//   const t = downloadTracker('ZONOS3-Mini', url, { onText, onNote });
//   t.progress(loaded, total) (or t.add(bytes)) as bytes arrive; t.done() -> the summary
//     ('ZONOS3-Mini: 980 MB from geebr-models.mindroot.io (the Tablefolk mirror on
//     Cloudflare), 4.2 MB/s on average'), also sent to onNote (default: note(lib, …)).
// (No parentheses in the label: the game's load cards drop parenthesised asides.)
export function sourceKind(url) {
  let host = ''; try { host = new URL(url, globalThis.location?.href).host; } catch {}
  return MIRROR_HOSTS.includes(host) ? 'mirror' : /(^|\.)(huggingface\.co|hf\.co)$/.test(host) ? 'hf' : 'other';
}
export function sourceHost(url) { try { return new URL(url, globalThis.location?.href).host; } catch { return String(url || ''); } }
export function sourceLabel(url) {
  const k = sourceKind(url);
  return k === 'mirror' ? 'the Tablefolk mirror on Cloudflare' : k === 'hf' ? 'Hugging Face' : sourceHost(url) || 'the network';
}
export function formatSpeed(bytesPerSecond) {
  const mb = bytesPerSecond / 1e6;
  return mb >= 10 ? Math.round(mb) + ' MB/s' : mb >= 0.1 ? mb.toFixed(1) + ' MB/s' : Math.round(bytesPerSecond / 1e3) + ' kB/s';
}
const fmtSize = n => n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : Math.round(n / 1e6) + ' MB';
export function downloadText(what, url, { loaded = 0, total = 0, rate = 0, size = true } = {}) {
  let s = `Downloading ${what} from ${sourceLabel(url)}…`;
  if (total > 0) s += ` ${Math.min(100, Math.floor(100 * loaded / total))}%` + (size ? ` · ${fmtSize(loaded)} of ${fmtSize(total)}` : '');
  else if (loaded > 0) s += ` ${fmtSize(loaded)}`;
  if (rate > 0) s += ` · ${formatSpeed(rate)}`;
  return s;
}
// Bytes over time: rate is smoothed over the last windowMs (0 until a second has passed).
const now = () => globalThis.performance?.now?.() ?? Date.now();
export function speedMeter({ windowMs = 4000 } = {}) {
  const t0 = now(); let bytes = 0; const samples = [[t0, 0]];
  return {
    update(loaded) {
      bytes = loaded; const t = now(); samples.push([t, loaded]);
      while (samples.length > 2 && t - samples[1][0] > windowMs) samples.shift();
    },
    add(n) { this.update(bytes + n); },
    get bytes() { return bytes; },
    get ms() { return now() - t0; },
    get rate() { const a = samples[0], b = samples[samples.length - 1], dt = (b[0] - a[0]) / 1000; return dt >= 1 ? (b[1] - a[1]) / dt : 0; },
    get average() { const dt = (now() - t0) / 1000; return dt > 0 ? bytes / dt : 0; },
  };
}
// Is a source crawling? true once the rate stays under minRate for forMs. Engines that
// fetch many files (Breeze's parts) send the next file to the other source then, in
// Automatic only.
export function slowWatch({ minRate = 1e6, forMs = 15000 } = {}) {
  let since = 0;
  return { check(rate) { const t = now(); if (rate >= minRate) { since = 0; return false; } since ||= t; return t - since >= forMs; } };
}
export function downloadTracker(what, url, { lib = 'models', onText = null, onNote = null, interval = 250, total = 0 } = {}) {
  const meter = speedMeter(); let last = 0, tot = total, ended = false, text = '';
  const slow = slowWatch();
  const t = {
    url, meter, slow: false,
    progress(loaded, total2) {
      if (total2 > 0) tot = total2;
      meter.update(loaded);
      if (meter.ms > 1000) t.slow = slow.check(meter.rate);
      // nothing in the first 0.4 s: a copy the browser already has is read back by then
      const n = now();
      if (onText && meter.ms > 400 && (n - last >= interval || (tot && loaded >= tot))) { last = n; onText(t.text()); }
    },
    add(n) { t.progress(meter.bytes + n, tot); },
    expect(n) { if (n > 0) tot += n; },   // several files in one download: each one's size as it starts
    text() { return text = downloadText(what, t.url, { loaded: meter.bytes, total: tot, rate: meter.rate }); },
    // the line for "This device" (null, and no note, when nothing really came over the
    // network: no bytes, or so fast it was the browser's own copy read back)
    done() {
      if (ended) return null; ended = true;
      const avg = meter.average;
      if (!meter.bytes || (avg > 300e6 && meter.ms < 3000)) return null;
      const s = `${what}: ${fmtSize(meter.bytes)} from ${sourceHost(t.url)} (${sourceLabel(t.url)}), ${formatSpeed(avg)} on average`;
      (onNote || (x => note(lib, x)))(s);
      return s;
    },
  };
  return t;
}
// Read a fetch Response's body with progress: onBytes(n) for each piece; the bytes.
export async function readBody(response, onBytes) {
  if (!response.body?.getReader) { const b = new Uint8Array(await response.arrayBuffer()); onBytes?.(b.length); return b; }
  const total = +response.headers.get('content-length') || 0, reader = response.body.getReader();
  let buf = total ? new Uint8Array(total) : null, at = 0; const parts = [];
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    if (buf && at + value.length <= buf.length) buf.set(value, at); else { if (buf) { parts.push(buf.subarray(0, at)); buf = null; } parts.push(value); }
    at += value.length; onBytes?.(value.length);
  }
  if (buf) return at === buf.length ? buf : buf.subarray(0, at);
  const out = new Uint8Array(at); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// A worker script next to a library module. Same origin: its own URL (a
// shared worker then matches across pages). From a CDN: browsers refuse
// cross-origin workers, so a small same-origin blob loads it.
export function workerUrl(url, { module = true } = {}) {
  const u = new URL(url, globalThis.location?.href);
  if (!globalThis.location || u.origin === globalThis.location.origin) return u.href;
  const src = module ? `import ${JSON.stringify(u.href)};` : `importScripts(${JSON.stringify(u.href)});`;
  return URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
}
export function createWorker(url, { module = true, name } = {}) {
  return new Worker(workerUrl(url, { module }), { type: module ? 'module' : 'classic', name });
}

// ---- settings kept in the browser: localStorage keys start with a prefix
// ('tablefolk' by default, which the Tablefolk game relies on); another app
// can name its own, or give a storage object (getItem/setItem/removeItem).
let prefix = 'tablefolk', storage = null;
export function configure(opts = {}) {
  if (opts.prefix != null) prefix = String(opts.prefix);
  if (opts.storage !== undefined) storage = opts.storage;
  if (opts.mirror !== undefined) setMirror(opts.mirror);
}
const store = () => storage || globalThis.localStorage || null;
export const key = name => prefix + name;
export const local = {
  get(name) { try { return store()?.getItem(key(name)) ?? null; } catch { return null; } },
  set(name, value) { try { store()?.setItem(key(name), value); } catch {} },
  remove(name) { try { store()?.removeItem(key(name)); } catch {} },
  json(name, fallback = null) { try { return JSON.parse(this.get(name) || 'null') ?? fallback; } catch { return fallback; } },
  setJson(name, value) { this.set(name, JSON.stringify(value)); },
};

// ---- a small event bus each library reports on (status lines, choices and
// why): listen with on(fn); the Tablefolk game forwards them to its
// diagnostics pane.  fn({ lib, topic, text, ...extra })
const listeners = new Set();
export function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function note(lib, text, extra = {}) {
  for (const fn of listeners) { try { fn({ lib, text, ...extra }); } catch {} }
}
