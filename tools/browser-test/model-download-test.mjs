// model-download-test.mjs -- the big model files' download (libs/models/download.js) in Node against mock HTTP
// servers on free ports: changing source when the one in use crawls, every reason not to, and going on after an
// error, a killed process and a changed file; the bytes compared by SHA-256. Then litert-worker.js and litert.js's
// own use of it. The browser's private file system (OPFS) is a stand-in over a temporary directory (locks, short
// list of calls): the real one is not tested here. No browser, no model, no GPU.
//   node tools/browser-test/model-download-test.mjs          (about a minute)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createHash, randomBytes } from 'node:crypto';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { downloadResumable, opfsStore } from '../../libs/models/download.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha = b => createHash('sha256').update(b).digest('hex');

// ---- OPFS over a directory. sync: false leaves out createSyncAccessHandle (a shared worker)
const locked = new Set();
function fakeOpfs(dir, { sync = true, quota = Infinity } = {}) {
  const busy = () => Object.assign(new Error('locked'), { name: 'NoModificationAllowedError' });
  const handle = name => {
    const p = () => path.join(dir, name);
    const h = {
      async getFile() { const b = fs.readFileSync(p()); return new File([b], name); },
      async move(to) { if (locked.has(p())) throw busy(); fs.renameSync(p(), path.join(dir, to)); name = to; },
      async createWritable({ keepExistingData = false } = {}) {
        if (locked.has(p())) throw busy();
        const tmp = p() + '.crswap'; if (keepExistingData) fs.copyFileSync(p(), tmp); else fs.writeFileSync(tmp, '');
        const fd = fs.openSync(tmp, 'r+'), to = p(); let at = 0;
        return {
          async write(x) { const d = typeof x === 'string' ? Buffer.from(x) : x.data, pos = x.position ?? at; fs.writeSync(fd, d, 0, d.length, pos); at = pos + d.length; },
          async close() { fs.closeSync(fd); fs.renameSync(tmp, to); },
          async abort() { fs.closeSync(fd); fs.rmSync(tmp); },
        };
      },
    };
    if (sync) h.createSyncAccessHandle = async () => {
      const key = p(); if (locked.has(key)) throw busy(); locked.add(key);
      const fd = fs.openSync(key, 'r+');
      return {
        write: (d, { at }) => at + d.length > quota ? 0 : fs.writeSync(fd, d, 0, d.length, at),
        read: (b, { at }) => fs.readSync(fd, b, 0, b.length, at),
        getSize: () => fs.fstatSync(fd).size, truncate: n => fs.ftruncateSync(fd, n), flush() {},
        close() { if (locked.delete(key)) fs.closeSync(fd); },
      };
    };
    return h;
  };
  return {
    async getFileHandle(name, { create = false } = {}) {
      const p = path.join(dir, name);
      if (!fs.existsSync(p)) { if (!create) throw Object.assign(new Error('NotFoundError'), { name: 'NotFoundError' }); fs.writeFileSync(p, ''); }
      return handle(name);
    },
    async removeEntry(name) { const p = path.join(dir, name); if (locked.has(p)) throw busy(); fs.rmSync(p); },
  };
}
const setOpfs = (dir, opts) => { const root = fakeOpfs(dir, opts); Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { storage: { getDirectory: async () => root } } }); };
// seconds become tenths: slow is under 1.5 MB/s for 0.6 s here
const FAST = { pieceBytes: 2 ** 20, stallMs: 1500, retries: 2, retryMs: 30, minRate: 1.5e6, slowMs: 600, cooldownMs: 500, minRemaining: 2e6, sampleBytes: 2 ** 20, sampleMs: 800, sampleWaitMs: 800, minSteal: 2 ** 18, tickMs: 50, windowMs: 1200, flushBytes: 2 ** 20, flushMs: 100 };

// the process that gets killed (fork below)
if (process.argv[2] === 'child') {
  const [, , , dir, url, id] = process.argv;
  setOpfs(dir);
  await downloadResumable({ sources: [{ url, urls: [url, url, url, url] }], id, store: opfsStore('m'), onProgress: p => process.send(p.loaded), tuning: FAST });
  process.exit(0);
}

// ---- a server: rate in bytes/s over all its connections, and what goes wrong
const servers = [];
// pieces: also as <url>.p000, .p001 ... of that size; swap: { i: other bytes for piece i, or null: missing }
async function server(whole, { pieces = 0, swap = {}, rate = Infinity, noRange = false, dieAfter = Infinity, status = 0, etag = '"e1"', size: sizeSaid } = {}) {
  const s = { hits: 0, sent: 0, ranges: [], byPiece: {}, rate, dieAfter, status };
  let next = 0;
  s.http = http.createServer(async (req, res) => {
    s.hits++;
    const i = /\.p(\d{3})$/.exec(req.url)?.[1], data = i == null ? whole : +i in swap ? swap[+i] : whole.subarray(+i * pieces, (+i + 1) * pieces), size = sizeSaid ?? data?.length;
    if (!data?.length) { res.writeHead(404); res.end(); return; }
    if (s.status) { res.writeHead(s.status); res.end(); return; }
    if (s.sent >= s.dieAfter) { req.socket.destroy(); return; }
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    let a = 0, b = data.length;
    if (m && !noRange) {
      a = +m[1]; b = m[2] ? Math.min(+m[2] + 1, data.length) : data.length; s.ranges.push([a, b]);
      res.writeHead(206, { 'Content-Range': `bytes ${a}-${b - 1}/${size}`, 'Content-Length': b - a, ETag: etag });
    } else res.writeHead(200, { 'Content-Length': data.length, ETag: etag });
    res.on('error', () => {});
    while (a < b && !res.destroyed) {
      const n = Math.min(16384, b - a);
      if (s.rate !== Infinity) { const t = Math.max(Date.now(), next); next = t + n / s.rate * 1000; await sleep(Math.max(0, t - Date.now())); }
      if (res.destroyed) return;
      if (b - a > 1 && s.sent >= s.dieAfter) { req.socket.destroy(); return; }
      if (b - a > 1 || data.length === 1) { s.sent += n; s.byPiece[i ?? 'whole'] = (s.byPiece[i ?? 'whole'] || 0) + n; }
      if (!res.write(data.subarray(a, a + n))) await new Promise(r => { const go = () => { res.off('drain', go); res.off('close', go); r(); }; res.on('drain', go); res.on('close', go); });
      a += n;
    }
    res.end();
  });
  await new Promise(r => s.http.listen(0, '127.0.0.1', r));
  s.url = `http://127.0.0.1:${s.http.address().port}/model.bin`;
  servers.push(s); return s;
}

let ok = 0, n = 0;
const t = (name, got, want) => { n++; const pass = JSON.stringify(got) === JSON.stringify(want); if (pass) ok++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'model-download-'));
let dirs = 0; const freshDir = () => { const d = path.join(tmp, 'd' + dirs++); fs.mkdirSync(d); return d; };
const lanes = s => ({ url: s.url, urls: [s.url, s.url, s.url, s.url] });   // the mirror's four hosts
const warn = console.warn; console.warn = () => {};

async function go({ dir = freshDir(), opfs, sources, id = 'sha256:x', tuning = {} }) {
  setOpfs(dir, opfs);
  const seen = { dir, progress: [], switches: [], resumed: 0 };
  const store = opfsStore('m', { busyMs: 300 });
  try {
    seen.r = await downloadResumable({ sources, id, store, tuning: { ...FAST, ...tuning }, onProgress: p => seen.progress.push(p), onSwitch: s => seen.switches.push(s), onResume: r => { seen.resumed = r.loaded; } });
    seen.sha = sha(Buffer.from(await (await store.finish()).arrayBuffer()));
  } catch (e) { seen.error = e; }
  seen.files = fs.readdirSync(dir).sort();
  return seen;
}

const A = randomBytes(8e6), HASH = sha(A);
try {
  { // both fine
    const m = await server(A), h = await server(A), g = await go({ sources: [lanes(m), { url: h.url }] });
    t('a fast mirror: no look at the other source, the bytes right', [g.sha === HASH, h.hits, g.switches.length, g.files], [true, 0, 0, ['m']]);
  }
  { // crawling, the other clearly faster
    const m = await server(A, { rate: 4e5 }), h = await server(A, { rate: 2e7 }), g = await go({ sources: [lanes(m), { url: h.url }] });
    const s = g.switches[0] || {}, forced = g.progress.filter(p => p.force);
    t('a crawling mirror, a fast other: one switch, the bytes right', [g.sha === HASH, g.switches.length, s.reason, s.to === h.url], [true, 1, 'slow', true]);
    t('... going on from the byte reached (nothing fetched twice but the comparison)', [s.loaded > 0, h.sent <= A.length - s.loaded + 2 ** 20 + 65536], [true, true]);
    t('... the progress names the source in use and never goes back', [forced.map(p => p.url === m.url ? 'm' : 'h'), g.progress.at(-1).url === h.url, g.progress.every((p, i, a) => !i || p.loaded >= a[i - 1].loaded)], [['m', 'h'], true, true]);
  }
  { // the line itself is slow
    const m = await server(A, { rate: 1.3e6 }), h = await server(A, { rate: 1.4e6 }), g = await go({ sources: [lanes(m), { url: h.url }] });
    t('both slow: compared, not switched, and not compared for ever', [g.sha === HASH, g.switches.length, h.ranges.length >= 1 && h.ranges.length <= 4], [true, 0, true]);
  }
  for (const [name, data, opts] of [['another size', A.subarray(0, A.length - 5), {}], ['the same size, other bytes', randomBytes(A.length), {}], ['no Range support', A, { noRange: true }], ['an error (404)', A, { status: 404 }]]) {
    const m = await server(A, { rate: 1.4e6 }), h = await server(data, { rate: 5e7, ...opts }), g = await go({ sources: [lanes(m), { url: h.url }] });
    t(`the other source has ${name}: stays with the mirror, the bytes right`, [g.sha === HASH, g.switches.length, h.hits >= 1], [true, 0, true]);
  }
  { // the new source dies after the switch
    const m = await server(A, { rate: 6e5 }), h = await server(A, { rate: 2e7, dieAfter: 3e6 }), p = go({ sources: [lanes(m), { url: h.url }] });
    const fast = setInterval(() => { if (h.sent >= 3e6) m.rate = 1e8; }, 20), g = await p; clearInterval(fast);
    t('the new source dies after the switch: back to the mirror, the bytes right', [g.sha === HASH, g.switches.map(s => s.reason)], [true, ['slow', 'failed']]);
  }
  { // each slows as soon as it is used
    const m = await server(A, { rate: 4e5 }), h = await server(A, { rate: 2e7 }), p = go({ sources: [lanes(m), { url: h.url }], tuning: { minRemaining: 1e5 } });
    let last = 0; const flip = setInterval(() => { if (h.sent > 2.5e6 && !last) { last = 1; h.rate = 4e5; m.rate = 2e7; } else if (last === 1 && m.sent > 4e6) { last = 2; m.rate = 1.2e6; h.rate = 2e7; } }, 10);
    const g = await p; clearInterval(flip);
    t('sources that slow down in turn: at most two switches, the bytes right', [g.sha === HASH, g.switches.length], [true, 2]);
  }
  { // the mirror dies halfway
    const m = await server(A, { dieAfter: 3e6, rate: 2e7 }), h = await server(A), g = await go({ sources: [lanes(m), { url: h.url }] });
    t('the mirror dies halfway: the rest from the other, the bytes right', [g.sha === HASH, g.switches.map(s => s.reason), g.switches[0]?.loaded > 1e6], [true, ['failed'], true]);
  }
  { // the mirror never answers
    const m = await server(A, { status: 503 }), h = await server(A), g = await go({ sources: [lanes(m), { url: h.url }] });
    t('the mirror does not answer: all from the other', [g.sha === HASH, g.switches.map(s => s.reason)], [true, ['failed']]);
  }
  { // no identity: never two sources
    const m = await server(A, { rate: 1.4e6 }), h = await server(A), g = await go({ id: null, sources: [lanes(m), { url: h.url }] });
    t('no identity given: the other source is never asked', [g.sha === HASH, h.hits], [true, 0]);
  }
  { // Range ignored by the only source
    const s = await server(A, { noRange: true }), g = await go({ sources: [{ url: s.url }] });
    t('a server that ignores Range: one plain stream, the bytes right', [g.sha === HASH, g.files], [true, ['m']]);
  }
  { // interrupted by the network, resumed (then from the other source)
    const dir = freshDir(), m = await server(A, { dieAfter: 4e6, rate: 2e7 }), a = await go({ dir, sources: [lanes(m)] });
    t('a network error: the part and its log are kept', [!!a.error, a.files], [true, ['m.part', 'm.part.log']]);
    const off = await server(A, { status: 503 }), b = await go({ dir, sources: [lanes(off)] });
    t('... also when the next try gets no answer at all', [!!b.error, b.files], [true, ['m.part', 'm.part.log']]);
    const h = await server(A), g = await go({ dir, sources: [{ url: h.url }] });
    t('... and the next goes on from there, the bytes right', [g.sha === HASH, g.resumed > 2e6, g.progress[0].loaded === g.resumed, h.sent === A.length - g.resumed, g.files], [true, true, true, true, ['m']]);
  }
  { // the same on createWritable (a shared worker)
    const dir = freshDir(), opfs = { sync: false }, m = await server(A, { dieAfter: 4e6, rate: 2e7 }); await go({ dir, opfs, sources: [lanes(m)] });
    const h = await server(A), g = await go({ dir, opfs, sources: [{ url: h.url }] });
    t('without sync handles: the same after a network error', [g.sha === HASH, g.resumed > 2e6, g.files], [true, true, ['m']]);
  }
  // killed without warning: what the log does not name is overwritten with rubbish first
  const killed = async () => {
    const dir = freshDir(), m = await server(A, { rate: 6e6 }), c = fork(fileURLToPath(import.meta.url), ['child', dir, m.url, 'sha256:x']);
    await new Promise(r => c.on('message', got => { if (got > 4e6) r(); })); c.kill('SIGKILL'); await new Promise(r => c.on('exit', r));
    const log = fs.readFileSync(path.join(dir, 'm.part.log'), 'utf8').trim().split('\n'), have = JSON.parse(log.at(-1)).have;
    const part = fs.readFileSync(path.join(dir, 'm.part')); let at = 0;
    for (const [s, e] of [...have, [part.length, part.length]]) { randomBytes(Math.max(0, s - at)).copy(part, at); at = e; }
    fs.writeFileSync(path.join(dir, 'm.part'), part);
    return { dir, have, kept: have.reduce((x, [s, e]) => x + e - s, 0) };
  };
  {
    const k = await killed(); fs.appendFileSync(path.join(k.dir, 'm.part.log'), '\n{"v":1,"id":"sha256:x","total":80');   // the last line torn
    const h = await server(A), g = await go({ dir: k.dir, sources: [{ url: h.url }] });
    t('killed midway with pieces out of order: goes on from what was flushed, the bytes right', [g.sha === HASH, k.have.length > 1, g.resumed === k.kept, h.sent === A.length - k.kept], [true, true, true, true]);
  }
  {
    const k = await killed(), B = randomBytes(7e6), h = await server(B), g = await go({ dir: k.dir, sources: [{ url: h.url }] });
    t('a part of a file of another size: thrown away', [g.sha === sha(B), g.resumed], [true, 0]);
    const k2 = await killed(), C = randomBytes(A.length), h2 = await server(C), g2 = await go({ dir: k2.dir, id: 'sha256:y', sources: [{ url: h2.url }] });
    t('a part of another file of the same size: thrown away', [g2.sha === sha(C), g2.resumed], [true, 0]);
    const k3 = await killed(); fs.truncateSync(path.join(k3.dir, 'm.part'), 1000); const g3 = await go({ dir: k3.dir, sources: [{ url: (await server(A)).url }] });
    t('a part shorter than its log says: thrown away', [g3.sha === HASH, g3.resumed], [true, 0]);
    const k4 = await killed(); fs.rmSync(path.join(k4.dir, 'm.part.log')); const g4 = await go({ dir: k4.dir, sources: [{ url: (await server(A)).url }] });
    t('a part with no log (an older version\'s): thrown away', [g4.sha === HASH, g4.resumed], [true, 0]);
  }
  { // no identity: the URL and its ETag are
    const dir = freshDir(), m = await server(A, { dieAfter: 4e6, rate: 2e7 }); await go({ dir, id: null, sources: [{ url: m.url }] });
    m.dieAfter = Infinity; const g = await go({ dir, id: null, sources: [{ url: m.url }] });
    t('no identity given: resumed from the same URL and ETag', [g.sha === HASH, g.resumed > 2e6], [true, true]);
    const dir2 = freshDir(), m2 = await server(A, { dieAfter: 4e6, rate: 2e7 }); await go({ dir: dir2, id: null, sources: [{ url: m2.url }] });
    const log = path.join(dir2, 'm.part.log'); fs.writeFileSync(log, fs.readFileSync(log, 'utf8').replaceAll('\\"e1\\"', '\\"old\\"')); m2.dieAfter = Infinity;
    const g2 = await go({ dir: dir2, id: null, sources: [{ url: m2.url }] });
    t('... and not when the ETag has changed', [g2.sha === HASH, g2.resumed], [true, 0]);
  }
  { // storage trouble
    const g = await go({ opfs: { quota: 3e6 }, sources: [{ url: (await server(A)).url }] });
    t('the storage takes no more: an error, nothing left behind', [/storage took/.test(g.error?.message), g.files], [true, []]);
    const dir = freshDir(), m = await server(A, { dieAfter: 4e6, rate: 2e7 }); await go({ dir, sources: [{ url: m.url }] });
    locked.add(path.join(dir, 'm.part')); const g2 = await go({ dir, sources: [{ url: (await server(A)).url }] }); locked.clear();
    t('another tab is downloading it: an error, its part untouched', [g2.error?.busy, g2.files], [true, ['m.part', 'm.part.log']]);
  }

  // ---- the mirror's copy cut into pieces: 5 of 1.8 MB (the last 0.8), four hosts, then its whole file
  const PART = 1.8e6, cutUp = { size: A.length, partSize: PART }, N = 5;
  const hosts = (opts = {}) => Promise.all([0, 1, 2, 3].map(h => server(A, { pieces: PART, ...opts, ...opts[h] })));
  const asPieces = hs => { const whole = { url: hs[0].url, urls: hs.map(h => h.url), place: 'mirror' }; return [{ ...whole, pieces: cutUp }, whole]; };
  const sumOf = (hs, key) => hs.reduce((x, h) => x + (h.byPiece[key] || 0), 0);
  const wanderers = hs => hs.flatMap((h, i) => Object.keys(h.byPiece).filter(p => p !== 'whole' && +p % 4 !== i).map(p => `${p}@${i}`));
  {
    const hs = await hosts({ rate: 4e6 }), h = await server(A), g = await go({ sources: [...asPieces(hs), { url: h.url }] });
    t('pieces: the bytes right, each piece from its own host only, the whole file not asked', [g.sha === HASH, wanderers(hs), sumOf(hs, 'whole'), h.hits, g.switches.length], [true, [], 0, 0, 0]);
    t('... no request goes past its piece', hs.every(x => x.ranges.every(([a, b]) => a < b && b <= PART)), true);
  }
  { // resumed with one gap over two boundaries and one inside a piece
    const dir = freshDir(), hs = await hosts(), have = [[0, 1.7e6], [3.7e6, 5.5e6], [5.6e6, A.length]], part = Buffer.from(A);
    part.fill(0, 1.7e6, 3.7e6); part.fill(0, 5.5e6, 5.6e6);
    fs.writeFileSync(path.join(dir, 'm.part'), part); fs.writeFileSync(path.join(dir, 'm.part.log'), JSON.stringify({ v: 1, id: 'sha256:x', total: A.length, have }));
    const g = await go({ dir, sources: asPieces(hs), tuning: { minSteal: 1e9 } });
    t('pieces: resumed with a gap over two boundaries: only the gaps fetched, the bytes right', [g.sha === HASH, g.resumed, hs.reduce((x, h) => x + h.sent, 0), ['000', '001', '002', '003'].map(p => sumOf(hs, p))], [true, 5.9e6, 2.1e6, [1e5, 1.8e6, 1e5, 1e5]]);
  }
  for (const [name, swap] of [['missing', { 2: null }], ['of the wrong size', { 2: randomBytes(1e6) }]]) {
    const hs = await hosts({ swap, rate: 8e6 }), h = await server(A), g = await go({ sources: [...asPieces(hs), { url: h.url }] }), s = g.switches[0] || {};
    t(`a piece ${name}: the mirror's whole file for the rest, the bytes right, Hugging Face not asked`, [g.sha === HASH, g.switches.map(x => x.reason), s.from === s.to, s.loaded > 0, sumOf(hs, 'whole') > 0, h.hits], [true, ['failed'], true, true, true, 0]);
  }
  {
    const hs = await hosts(), h = await server(A, { rate: 2e7 }); for (const x of hs) x.status = 503;
    const g = await go({ sources: [...asPieces(hs), { url: h.url }] });
    t('no pieces and no whole file: all from the other source', [g.sha === HASH, g.switches.length, g.switches[0]?.to === h.url], [true, 1, true]);
    const g2 = await go({ sources: asPieces(hs) });
    t('... and with no other source: an error', [!!g2.error, g2.files], [true, ['m.part', 'm.part.log']]);
  }
  {
    const hs = await hosts({ rate: 1e5 }), h = await server(A, { rate: 2e7 }), g = await go({ sources: [...asPieces(hs), { url: h.url }] });
    t('crawling pieces: switched to Hugging Face\'s whole file, the bytes right', [g.sha === HASH, g.switches.map(s => s.reason), g.switches[0]?.to === h.url, sumOf(hs, 'whole')], [true, ['slow'], true, 0]);
    const hs2 = await hosts({ rate: 5e6 }), h2 = await server(A, { rate: 4e5 }), g2 = await go({ sources: [{ url: h2.url }, ...asPieces(hs2)] });
    t('the other way, a whole file to pieces: the bytes right', [g2.sha === HASH, g2.switches.map(s => s.reason), sumOf(hs2, 'whole')], [true, ['slow'], 0]);
    const hs3 = await hosts({ rate: 3e5 }), g3 = await go({ sources: asPieces(hs3) });
    t('pieces and whole file of one mirror are not compared for speed', [g3.sha === HASH, g3.switches.length, sumOf(hs3, 'whole')], [true, 0, 0]);
  }
  {
    const hs = await hosts({ rate: 4e6, 1: { status: 503 } }), g = await go({ sources: asPieces(hs) });
    t('one host down: its pieces from the next host, still as pieces', [g.sha === HASH, g.switches.length, [...new Set(wanderers(hs).map(x => x.split('@')[0]))], sumOf(hs, 'whole')], [true, 0, ['001'], 0]);
    const hs2 = await hosts({ rate: 4e6, 1: { rate: 5e4 } }), t0 = Date.now(), g2 = await go({ sources: asPieces(hs2) }), s = (Date.now() - t0) / 1000;
    t(`one host crawling (36 s for its piece alone): the others take it over (${s.toFixed(1)} s)`, [g2.sha === HASH, s < 8, g2.switches.length], [true, true, 0]);
  }

  // ---- litert-worker.js with it: which sources each choice of the player allows
  const ctx = { console: { log() {}, warn() {}, error() {}, info() {} }, setTimeout, clearTimeout, setInterval, clearInterval, performance, ReadableStream, TransformStream, URL, self: null };
  const posted = []; ctx.self = ctx; ctx.postMessage = m => posted.push(m); vm.createContext(ctx);
  const src = fs.readFileSync(new URL('../../libs/brain/engines/litert-worker.js', import.meta.url), 'utf8');
  vm.runInContext(src, ctx, { filename: 'litert-worker.js', importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });
  const layout = JSON.parse(vm.runInContext(`JSON.stringify(Object.entries(MODEL_CONFIG).map(([k, c]) => [k, sourcesFor(k, c.modelUrl, c.sha256).map(s => [!!s.pieces, s.urls.length, s.place]), c.fallbackUrl ? sourcesFor(k, c.fallbackUrl, c.sha256).map(s => !!s.pieces) : []]))`, ctx));
  const R2 = 'geebr-models.mindroot.io';
  t('worker: E2B on the mirror is pieces, then the whole file; Hugging Face\'s never in pieces', layout.find(x => x[0] === 'gemma4-e2b-litert').slice(1), [[[true, 4, R2], [false, 4, R2]], [false]]);
  t('... and no other model has pieces', layout.filter(x => x[1].some(s => s[0])).map(x => x[0]), ['gemma4-e2b-litert']);
  const asked = vm.runInContext(`(() => { const asked = []; downloadModelToOPFS = async (key, urls, sha) => { asked.push([urls.map(u => new URL(u).host.startsWith('geebr') ? 'mirror' : 'hf'), !!sha]); throw new Error('stop'); }; return asked; })()`, ctx);
  const load = async msg => { asked.length = 0; await ctx.onmessage({ data: { id: 1, type: 'load', ...msg } }); return JSON.parse(JSON.stringify(asked)); };
  const E2B = 'gemma4-e2b-litert', E4B = 'gemma4-e4b-litert';
  t('worker: Automatic where the mirror is allowed: both sources', await load({ modelKey: E2B, mirror: true, source: 'auto' }), [[['mirror', 'hf'], true]]);
  t('worker: the player chose the mirror: it alone, Hugging Face only after it failed', await load({ modelKey: E2B, mirror: true, source: 'mirror' }), [[['mirror'], true], [['hf'], true]]);
  t('worker: Hugging Face chosen, or the mirror not allowed: it alone', [await load({ modelKey: E2B, mirror: false, source: 'hf' }), await load({ modelKey: E2B, mirror: false, source: 'auto' })], [[[['hf'], true]], [[['hf'], true]]]);
  t('worker: E4B (bytes not proved the same): never both, starts again on failure', await load({ modelKey: E4B, mirror: true, source: 'auto' }), [[['mirror'], false], [['hf'], false]]);
  t('worker: our own conversion (mirror only), and a URL of one\'s own', [await load({ modelKey: 'nemotron-bolt-e4b-litert', mirror: false, source: 'hf' }), await load({ modelKey: E2B, mirror: true, source: 'auto', url: 'http://localhost/x' })], [[[['mirror'], false]], [[['hf'], false]]]);

  // ---- and through litert.js: the line and the notes a player sees (a Worker that plays a script)
  const ls = new Map(); globalThis.localStorage = { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v), removeItem: k => ls.delete(k) };
  globalThis.addEventListener = () => {}; setOpfs(freshDir());
  let sent = null; const MB = 1e6, M = 'https://geebr-models.mindroot.io/x', H = 'https://huggingface.co/x';
  globalThis.location = { href: 'https://tablefolk.world/app/', origin: 'https://tablefolk.world', hostname: 'tablefolk.world', search: '' };
  globalThis.Worker = class { async postMessage(m) {
    sent = m; const say = data => this.onmessage({ data: { id: m.id, type: 'progress', data } }), at = (url, mb, newSource) => say({ phase: 'download', url, newSource, receivedBytes: mb * MB, totalBytes: 2000 * MB, percent: mb / 20 });
    say({ phase: 'download', resumed: { loaded: 1080 * MB, total: 2000 * MB } });
    at(M, 1080, true); await sleep(1100); at(M, 1081);
    say({ phase: 'download', switched: { from: M, to: H, rate: 0.6e6, newRate: 3.5e6, loaded: 1081 * MB, total: 2000 * MB, reason: 'slow' } });
    at(H, 1081, true); await sleep(1100); at(H, 1086); say({ phase: 'initialize', text: 'x' });
    this.onmessage({ data: { id: m.id, type: 'result', data: {} } });
  } };
  const { on } = await import('../../libs/models/index.js'), { loadModel } = await import('../../libs/brain/engines/litert.js');
  const notes = [], lines = []; on(x => notes.push(x.text));
  await loadModel(E2B, p => { if (p?.url) lines.push(p.text); });
  console.log('     ' + lines.join('\n     ') + '\n     notes:\n     ' + notes.join('\n     '));
  t('page: tells the worker the player\'s choice and where the code is', [sent.source, sent.mirror, /libs\/models\/download\.js$/.test(sent.downloader)], ['auto', true, true]);
  t('page: the line starts at the resumed percentage and names the source in use', [/Tablefolk mirror.* 54% /.test(lines[0]), /Hugging Face.* 54% /.test(lines[2]), /· [0-9.]+ MB\/s/.test(lines[3]) && !/· \d{3,} MB\/s/.test(lines[3])], [true, true, true]);
  t('page: notes say it resumed, that it switched and each source\'s own share', [notes.length, /54%/.test(notes[0]), /Tablefolk mirror.*0\.6 MB\/s.*Hugging Face.*3\.5 MB\/s.*switched to Hugging Face/.test(notes.find(x => /switched/.test(x)) || ''), notes.some(x => /: 1 MB from geebr/.test(x)), notes.some(x => /: 5 MB from huggingface/.test(x))], [4, true, true, true, true]);
} finally {
  console.warn = warn;
  for (const s of servers) { s.http.closeAllConnections(); s.http.close(); }
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
