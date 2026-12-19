// Cut a file already in the R2 bucket into pieces small enough for Cloudflare's cache (512 MB a file on the normal
// plans), beside it: <key>.p000, .p001 ... and <key>.parts.json ({ size, partSize, parts, sha256 }). The original stays.
//   WORKER=... TOKEN=... node split.mjs <key> <sha256 of the whole file> [MiB a piece, default 256]
const { WORKER, TOKEN } = process.env, [key, sha, mib = '256'] = process.argv.slice(2), UA = { 'user-agent': 'tablefolk-r2-copy/1' };
if (!WORKER || !TOKEN || !key || !/^[0-9a-f]{64}$/.test(sha || '')) throw new Error('WORKER, TOKEN, <key> <sha256>');
const call = async (path, body) => { for (let i = 1; ; i++) {
  const r = await fetch(WORKER + path, { method: 'POST', headers: { 'x-token': TOKEN, 'content-type': 'application/json', ...UA }, body: JSON.stringify(body) }).catch(e => ({ ok: false, json: async () => ({ error: e.message }) }));
  const d = await r.json().catch(() => ({ error: 'HTTP ' + r.status })); if (r.ok) return d;
  if (i >= 4) throw new Error(path + ': ' + d.error); await new Promise(res => setTimeout(res, 2000 * i)); } };
const size = Number((await fetch('https://geebr-models.mindroot.io/' + key, { method: 'HEAD', headers: UA })).headers.get('content-length')), partSize = mib * 2 ** 20, parts = Math.ceil(size / partSize);
if (!size) throw new Error('not on the mirror: ' + key);
const names = Array.from({ length: parts }, (_, i) => `${key}.p${String(i).padStart(3, '0')}`), t0 = Date.now(); let next = 0;
await Promise.all([0, 1, 2, 3].map(async () => { for (let i; (i = next++) < parts;) { const start = i * partSize, end = Math.min(size, start + partSize), d = await call('/piece', { from: key, key: names[i], start, end }); if (d.size !== end - start) throw new Error(names[i] + ': ' + d.size); console.log('put', names[i], d.size); } }));
const v = await call('/joined', { keys: names });
if (v.size !== size || v.sha256 !== sha) throw new Error(`the pieces do not add up: ${v.size} ${v.sha256}`);
await call('/text', { key: key + '.parts.json', text: JSON.stringify({ size, partSize, parts, sha256: sha }) });
console.log(`done: ${parts} pieces, ${size} bytes, SHA-256 of the joined pieces ok, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
