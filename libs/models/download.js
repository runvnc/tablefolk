// @tablefolk/models/download.js -- one big model file, into a store that survives
// the page: resumed after a reload or a crash, and taken from another source when
// the one in use crawls or fails. No imports and no DOM: a classic worker loads it
// with import(url) (index.js DOWNLOAD_URL), and Node runs its test
// (tools/browser-test/model-download-test.mjs).
//
//   const store = opfsStore('litert-x.litertlm');
//   const r = await downloadResumable({
//     sources: [{ url, urls }, { url }],   // best first; the others are used only with an id
//     id: 'sha256:…',                      // the file's identity, the same for every source
//     store, onProgress, onSwitch, onResume });
//   const file = await store.finish();
//
// Rules:
// - Bytes of two sources are joined only when the caller gives `id`: its statement that
//   all sources hold the same bytes (checked by SHA-256, not by size). Without it there is
//   one source, and the part is tied to its URL and ETag.
// - A source whose speed stays under minRate for slowMs is compared with the next one by a
//   Range request (sampleBytes at most): same total, the same bytes where the request
//   overlaps what is already here, and `factor` times faster, or nothing changes.
// - Only what was flushed counts after a crash: the store's log names the finished ranges
//   (pieces land out of order) and is written after the data's flush.

// ---- speed (index.js exports these too)
const now = () => globalThis.performance?.now?.() ?? Date.now();
// Bytes over time: rate is smoothed over the last windowMs (0 until a second has passed).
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
// Automatic only; downloadResumable below does it inside one file.
export function slowWatch({ minRate = 1e6, forMs = 15000 } = {}) {
  let since = 0;
  return { check(rate) { const t = now(); if (rate >= minRate) { since = 0; return false; } since ||= t; return t - since >= forMs; } };
}

// ---- sorted, merged [start, end) ranges
function addRange(list, s, e) {
  let i = 0; while (i < list.length && list[i][1] < s) i++;
  let j = i; while (j < list.length && list[j][0] <= e) { s = Math.min(s, list[j][0]); e = Math.max(e, list[j][1]); j++; }
  list.splice(i, j - i, [s, e]);
}
const sumRanges = list => list.reduce((n, [s, e]) => n + e - s, 0);
function gaps(list, total, piece) {
  const out = []; let at = 0;
  for (const [s, e] of [...list, [total, total]]) { for (; at < s; at += piece) out.push([at, Math.min(at + piece, s)]); at = e; }
  return out;
}

// ---- the store's log: one JSON line a checkpoint, the last whole one counts
function lastState(log) {
  for (const line of String(log || '').split('\n').reverse()) {
    if (!line) continue;
    try { const s = JSON.parse(line); if (s?.v === 1 && Array.isArray(s.have)) return s; } catch {}   // torn by a crash: the one before
  }
  return null;
}
function usableState(log, id, total, size) {
  const s = lastState(log);
  if (!s || !id || s.id !== id || s.total !== total) return null;
  let at = -1;
  for (const r of s.have) {
    if (!Array.isArray(r) || !Number.isSafeInteger(r[0]) || !Number.isSafeInteger(r[1]) || r[0] <= at || r[1] <= r[0]) return null;
    at = r[1];
  }
  return at <= Math.min(total, size) ? s.have : null;
}

const doubt = message => Object.assign(new Error(message), { doubt: true });   // what is stored cannot be trusted
const sleep = (ms, signal) => new Promise(r => { const t = setTimeout(r, ms); signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
const totalOf = r => Number(r.headers.get('Content-Range')?.split('/')[1]) || 0;

const DEFAULTS = {
  pieceBytes: 64 * 2 ** 20, stallMs: 15000, retries: 5, retryMs: 500,
  minRate: 1.5e6, slowMs: 15000, factor: 1.5, maxSwitches: 2, maxSamples: 4, cooldownMs: 60000,
  minRemaining: 100e6, sampleBytes: 8 * 2 ** 20, sampleMs: 5000, sampleWaitMs: 10000, overlapBytes: 65536,
  tickMs: 500, windowMs: 4000, flushBytes: 64 * 2 ** 20, flushMs: 3000,
};

// onProgress({ loaded, total, url, force }): force marks the first report of each source
// (loaded is then what was already here). onSwitch({ from, to, rate, newRate, loaded, total,
// reason: 'slow' | 'failed' }). onResume({ loaded, total }).
// -> { total, resumed, switches, url }. It throws with the store closed: the part is kept
// after network errors and removed when its content is in doubt.
export async function downloadResumable({ sources, id = null, store, onProgress, onSwitch, onResume, tuning = {} }) {
  const T = { ...DEFAULTS, ...tuning };
  const list = (id ? sources : sources.slice(0, 1)).map(s => ({ url: s.url, urls: s.urls?.length ? s.urls : [s.url], checked: false, unfit: false, failed: false }));
  let total = 0, have = [], started = false, key = id, switches = 0, samples = 0, resumed = 0;
  const state = () => JSON.stringify({ v: 1, id: key, total, have });
  const other = cur => list.find(s => s !== cur && !s.unfit && !s.failed);

  // a fetch that gives up when nothing comes for stallMs (headers or bytes)
  async function* chunks(url, headers, signal) {
    const ctl = new AbortController(), stop = () => ctl.abort();
    if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
    let timer = setTimeout(stop, T.stallMs);
    try {
      // no-store: the HTTP cache would otherwise keep a second copy
      const r = await fetch(url, { cache: 'no-store', signal: ctl.signal, headers });
      yield r;
      const reader = r.body.getReader();
      for (;;) {
        clearTimeout(timer); timer = setTimeout(stop, T.stallMs);
        const { done, value } = await reader.read();
        if (done) return;
        yield value;
      }
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); ctl.abort(); }
  }
  // size, and whether Range is honoured
  async function probe(src) {
    for await (const r of chunks(src.url, { Range: 'bytes=0-0' })) {
      if (!r.ok) throw new Error(`Download failed: ${r.status}`);
      return { total: r.status === 206 ? totalOf(r) : 0, etag: r.headers.get('ETag') || '' };
    }
  }
  async function write(data, at) {
    try { await store.write(data, at); } catch (e) { throw Object.assign(e, { doubt: true }); }
  }

  // A measured look at a source not in use: { rate }, { unfit: why } (never use it) or
  // { error } (not now). What it reads is thrown away.
  async function sample(src, signal) {
    const ctl = new AbortController(), stop = () => ctl.abort();
    if (signal?.aborted) return { error: 'stopped' };
    signal?.addEventListener('abort', stop, { once: true });
    let timer = setTimeout(stop, T.sampleWaitMs), t1 = 0, timeUp = false;
    try {
      // from just before the end of a finished stretch, so it can be compared with it
      const open = have.filter(r => r[1] < total), run = open.reduce((a, r) => !a || r[1] - r[0] > a[1] - a[0] ? r : a, null);
      const pos = run ? run[1] : 0, over = run && store.read ? Math.min(T.overlapBytes, run[1] - run[0]) : 0;
      const start = pos - over, end = Math.min(total, start + Math.max(T.sampleBytes, over + 1));
      const r = await fetch(src.url, { cache: 'no-store', signal: ctl.signal, headers: { Range: `bytes=${start}-${end - 1}` } });
      if (!r.ok) return { error: 'HTTP ' + r.status };
      if (r.status !== 206 || !r.headers.get('Content-Range')?.startsWith(`bytes ${start}-`)) return { unfit: 'it ignores Range requests' };
      if (totalOf(r) !== total) return { unfit: `its file has another size (${totalOf(r)} bytes, not ${total})` };
      const reader = r.body.getReader(), mine = over ? store.read(start, over) : null;
      let got = 0, first = 0;
      while (got < end - start) {
        let part; try { part = await reader.read(); } catch (e) { if (!timeUp) throw e; break; }
        if (part.done) break;
        const v = part.value;
        if (mine) for (let i = 0; i < v.length && got + i < over; i++) if (v[i] !== mine[got + i]) return { unfit: 'its bytes differ' };
        got += v.length;
        if (!t1) { t1 = now(); first = got; clearTimeout(timer); timer = setTimeout(() => { timeUp = true; stop(); }, T.sampleMs); }
      }
      if (got < over) return { error: 'too slow' };
      if (got < end - start && !timeUp) return { error: 'it broke off' };
      return { rate: (got - first) / Math.max(1e-3, (now() - t1) / 1000) };
    } catch (e) { return { error: ctl.signal.aborted ? 'no answer in time' : e?.message || String(e) };
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); ctl.abort(); }
  }

  // Download what is missing from src until it is all there, src fails, or another is clearly faster.
  async function run(src) {
    const stop = new AbortController(), meter = speedMeter({ windowMs: T.windowMs }), slow = slowWatch({ minRate: T.minRate, forMs: T.slowMs });
    let why = null, error = null, info = null, got = 0, dirty = 0, flushedAt = now(), sampling = null, nextSample = 0;
    const finish = (w, e) => { if (!why) { why = w; error = e; stop.abort(); } };
    const report = force => onProgress?.({ loaded: sumRanges(have), total, url: src.url, force: !!force });
    const flush = () => {
      if (!store.live || !dirty) return;
      dirty = 0; flushedAt = now();
      try { store.checkpoint(state()); } catch (e) { finish('failed', Object.assign(e, { doubt: true })); }
    };
    // bytes [start, end) from url, retried from the last byte written
    const range = async (url, start, end) => {
      let pos = start;
      for (let attempt = 0; pos < end && !why; attempt++) {
        const from = pos;
        try {
          let head = null;
          for await (const v of chunks(url, { Range: `bytes=${pos}-${end - 1}` }, stop.signal)) {
            if (!head) {
              head = v;
              if (v.status !== 206 || !v.headers.get('Content-Range')?.startsWith(`bytes ${pos}-`)) throw new Error(`Download failed: range ${pos}-${end - 1} returned ${v.status}`);
              if (totalOf(v) !== total) throw doubt(`Download failed: the file changed size (${totalOf(v)} bytes, was ${total})`);
              continue;
            }
            if (why) return;
            const data = v.length > end - pos ? v.subarray(0, end - pos) : v;
            await write(data, pos);
            addRange(have, pos, pos + data.length);
            pos += data.length; got += data.length; dirty += data.length;
            if (dirty >= T.flushBytes) flush();
            report();
            if (pos >= end) break;
          }
          if (pos < end) throw new Error(`Download failed: range ${start}-${end - 1} ended at ${pos}`);
        } catch (e) {
          if (why) return;
          if (pos - from >= 2 ** 20) attempt = 0;   // it moved on: a line that drops now and then is not a dead source
          // another source to go to: sooner
          if (e.doubt || attempt >= (other(src) ? Math.min(2, T.retries) : T.retries)) throw e;
          await sleep(T.retryMs * 2 ** attempt, stop.signal);
        }
      }
    };
    const compare = async alt => {
      samples++;
      const before = meter.rate, g0 = got, t0 = now(), r = await sample(alt, stop.signal);
      const rate = Math.max(before, (got - g0) / Math.max(.05, (now() - t0) / 1000));
      if (r.unfit) { alt.unfit = true; console.warn('[download] not switching to', alt.url, ':', r.unfit); }
      else if (r.rate >= T.factor * rate) { alt.checked = true; info = { rate, newRate: r.rate, to: alt }; finish('slow'); }
      nextSample = now() + T.cooldownMs;
    };
    const tick = setInterval(() => {
      meter.update(got);
      if (dirty && now() - flushedAt >= T.flushMs) flush();
      const crawling = meter.ms > 1000 && slow.check(meter.rate), alt = other(src);
      if (crawling && alt && !sampling && !why && switches < T.maxSwitches && samples < T.maxSamples && now() >= nextSample && total - sumRanges(have) >= T.minRemaining)
        sampling = compare(alt).finally(() => { sampling = null; });
    }, T.tickMs);
    report(true);
    // One host: a single ranged stream is fastest. Several: pieces shared between them.
    const queue = gaps(have, total, src.urls.length > 1 ? T.pieceBytes : total);
    await Promise.all(src.urls.map(async url => {
      try { while (!why && queue.length) await range(url, ...queue.shift()); } catch (e) { finish('failed', e); }
    }));
    clearInterval(tick);
    finish('done');   // ends a comparison still under way
    await sampling;
    return { why, error, rate: meter.rate, ...info };
  }

  // a server that ignores Range: one plain stream, nothing to resume
  async function plain(src) {
    await store.start(false); started = true;
    let at = 0, head = null, size = 0;
    for await (const v of chunks(src.url)) {
      if (!head) {
        head = v; if (!v.ok) throw new Error(`Download failed: ${v.status}`);
        size = v.headers.get('Content-Encoding') ? 0 : Number(v.headers.get('Content-Length')) || 0;
        onProgress?.({ loaded: 0, total: size, url: src.url, force: true });
        continue;
      }
      await write(v, at); at += v.length;
      onProgress?.({ loaded: at, total: size, url: src.url });
    }
    if (!at || (size && at !== size)) throw doubt(`Download incomplete: ${at} of ${size} bytes`);
    total = at; have = [[0, at]];
  }

  try {
    let src = list[0], first;
    try { first = await probe(src); }
    catch (e) {
      src.failed = true; const alt = other(src); if (!alt) throw e;
      first = await probe(alt); onSwitch?.({ from: src.url, to: alt.url, loaded: 0, total: first.total, reason: 'failed' }); src = alt;
    }
    total = first.total; src.checked = true;
    if (!total) {
      try { await plain(src); } catch (e) { throw Object.assign(e, { doubt: started }); }
      await store.checkpoint(state());
      return { total, resumed, switches, url: src.url };
    }
    key ||= first.etag ? src.url + ' ' + first.etag : null;
    const before = await store.begin(), kept = usableState(before.log, key, total, before.size);
    await store.start(!!kept); started = true;
    if (kept) { have = kept; resumed = sumRanges(have); if (resumed) onResume?.({ loaded: resumed, total }); }
    for (;;) {
      const r = await run(src);
      if (sumRanges(have) === total) break;
      if (r.error?.doubt) throw r.error;
      let to = r.to;
      if (r.why !== 'slow') {
        src.failed = true; to = other(src);
        if (to && !to.checked) { const s = await sample(to); if (s.rate == null) to = null; else to.checked = true; }
        if (!to) throw r.error || new Error(`Download incomplete: ${sumRanges(have)} of ${total} bytes`);
      }
      if (r.why === 'slow') switches++;
      onSwitch?.({ from: src.url, to: to.url, rate: r.rate, newRate: r.newRate, loaded: sumRanges(have), total, reason: r.why === 'slow' ? 'slow' : 'failed' });
      src = to;
    }
    await store.checkpoint(state());
    return { total, resumed, switches, url: src.url };
  } catch (e) {
    if (started && e.doubt) await store.discard();
    else {
      if (started) try { await store.checkpoint(state()); } catch { await store.discard(); }
      await store.close();
    }
    throw e;
  }
}

// ---- the store in the browser: <name>.part and its log <name>.part.log in this origin's
// private file system, renamed to <name> when complete.
//   begin() -> { size, log }; start(keep); write(data, at); read(at, n) (not everywhere);
//   checkpoint(line): flushes the data, then the log; live: that can be done while writing;
//   finish() -> the File; discard(); close()
// A dedicated worker has sync access handles: written in place, flushed every few seconds.
// Elsewhere (a shared worker) createWritable() commits only when closed: the part is kept
// after an error, not after a killed worker.
export const opfsNames = name => [name, name + '.part', name + '.part.log'];
export async function removeOpfs(names) {
  const root = await navigator.storage.getDirectory();
  for (const n of names) await root.removeEntry(n).catch(() => {});
}
export function opfsStore(name, { busyMs = 5000 } = {}) {
  const [, PART, LOG] = opfsNames(name);
  let root, part, logFile, h = null, logH = null, w = null;
  // a worker just killed lets go of its files a moment later; another tab does not
  async function unlocked(open) {
    for (const t0 = now(); ;) {
      try { return await open(); } catch (e) {
        if (e?.name !== 'NoModificationAllowedError') throw e;
        if (now() - t0 > busyMs) throw Object.assign(new Error('this model is being downloaded in another tab'), { busy: true });
        await sleep(250);
      }
    }
  }
  const whole = (handle, data, at) => { const n = handle.write(data, { at }); if (n !== data.byteLength) throw new Error(`the browser's storage took ${n} of ${data.byteLength} bytes`); };
  const store = {
    live: false,
    async begin() {
      root ||= await navigator.storage.getDirectory();
      part = await root.getFileHandle(PART, { create: true });
      logFile = await root.getFileHandle(LOG, { create: true });
      if (part.createSyncAccessHandle) {
        h = await unlocked(() => part.createSyncAccessHandle());
        logH = await unlocked(() => logFile.createSyncAccessHandle());
        store.live = true;
        store.read = (at, n) => { const b = new Uint8Array(n); return b.subarray(0, h.read(b, { at })); };
        const b = new Uint8Array(logH.getSize()); logH.read(b, { at: 0 });
        return { size: h.getSize(), log: new TextDecoder().decode(b) };
      }
      return { size: (await part.getFile()).size, log: await (await logFile.getFile()).text() };
    },
    async start(keep) {
      if (!part) await store.begin();
      if (h) {
        // the log first: it must never describe data that is gone
        if (!keep) { logH.truncate(0); logH.flush(); h.truncate(0); h.flush(); }
        return;
      }
      if (!keep) await writeLog('');
      w = await unlocked(() => part.createWritable({ keepExistingData: !!keep }));
    },
    write(data, at) { return h ? whole(h, data, at) : w.write({ type: 'write', position: at, data }); },
    checkpoint(line) {
      if (h) { h.flush(); whole(logH, new TextEncoder().encode('\n' + line + '\n'), logH.getSize()); logH.flush(); return; }
      return (async () => { if (!w) return; const x = w; w = null; await x.close(); await writeLog(line); })();
    },
    async close() {
      for (const x of [h, logH]) try { x?.close(); } catch {}
      h = logH = null;
      const x = w; w = null; try { await x?.abort(); } catch {}
    },
    async discard() { await store.close(); await removeOpfs([LOG, PART]); },
    async finish() {
      await store.close();
      await part.move(name);
      await root.removeEntry(LOG).catch(() => {});
      return part.getFile();
    },
  };
  async function writeLog(text) { const x = await logFile.createWritable(); await x.write(text); await x.close(); }
  return store;
}
