// books-recall.mjs -- recall@k of the books pipeline (app/books.js) on a real book.
//
// Runs app/books.js itself (in a vm, with window.tablefolkEmbed backed by the
// same models in Node: EmbeddingGemma 2 q4 for the query vectors, which match
// the builder's stored passage vectors at cosine 0.9999, and ms-marco MiniLM-L6
// q8 for the re-ranker), plus re-implementations of its keyword and fusion
// steps to compare variants: BM25 only, vectors only, RRF (books.js), RRF with
// the vector list weighted 2x, score fusion (min-max / z, alpha), each fusion's
// top N re-ranked by the cross-encoder, and books.js's own pipeline as a turn runs it (candidates():
// z-score fusion .7/.3, its top 20 re-ranked, the gate on the best candidate, then the top k; k is
// what passagesFor() gives each brain: 7 LiteRT, 10 at 8k, 15 at 16k, 20 at 32k+). Also runs the
// small-talk check of books-test.mjs on its herbal (tools/browser-test/scenarios/books.json; vectors
// made here): the questions it should and should not answer.
//
//   npm i --prefix /some/dir @huggingface/transformers@4.3.2      (once; not a repo dependency)
//   node tools/books-recall.mjs --world world.json --set tools/browser-test/evals/books-elfland-recall.json \
//        --tf /some/dir [--cache ~/.cache/tablefolk-recall-hf] [--judge] [--json out.json]
//
// --world: a world.json (or scenario) with "books"; the first book is used.
// --set:   [{ passage, type: direct|indirect, question, answer, also: [passages that also answer] }]
//          (written by the session that made it with an LLM via OpenRouter; see brains.md "Book retrieval recall")
// --judge: fills "also" for questions that lack it: an OpenRouter model (OPENROUTER_API_KEY in .env)
//          reads the question with every passage in the top 20 of BM25, vectors and both fusions
//          (plus the source's neighbours) and names those that answer it. Writes the set back.
// Relevant = the source passage plus "also". Results print as markdown tables.
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { createRequire } from 'module';
import { pathToFileURL, fileURLToPath } from 'url';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const world = JSON.parse(fs.readFileSync(arg('world'), 'utf8'));
const SET = arg('set', path.join(ROOT, 'tools/browser-test/evals/books-elfland-recall.json'));
const set = JSON.parse(fs.readFileSync(SET, 'utf8'));
const KS = [1, 2, 4, 7, 8, 10, 15, 20, 30];
const book0 = Object.entries(world.books || {})[0]; if (!book0) throw new Error('no books in ' + arg('world'));

// ---- the models, in Node (same files as embed-worker.js) ----
const tfDir = arg('tf'); if (!tfDir) throw new Error('--tf <dir with node_modules/@huggingface/transformers>');
const TF = await import(pathToFileURL(createRequire(path.resolve(tfDir) + '/').resolve('@huggingface/transformers')).href);
TF.env.cacheDir = arg('cache', path.join(process.env.HOME, '.cache/tablefolk-recall-hf'));
let ex = null, ce = null;
async function embed(texts) {
  ex ||= await TF.pipeline('feature-extraction', 'onnx-community/embeddinggemma-2-ONNX', { device: 'cpu', dtype: 'q4' });
  const out = [];
  for (let i = 0; i < texts.length; i += 16) {
    const o = await ex(texts.slice(i, i + 16), { pooling: 'mean', normalize: true }); const [n, dim] = o.dims;
    for (let j = 0; j < n; j++) { const v = Float32Array.from(o.data.subarray(j * dim, j * dim + 256)); let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; out.push(v.map(x => x / s)); }
  }
  return out;
}
const ceMemo = new Map();
async function rerank(query, docs) {
  ce ||= await Promise.all([TF.AutoTokenizer.from_pretrained('Xenova/ms-marco-MiniLM-L-6-v2'), TF.AutoModelForSequenceClassification.from_pretrained('Xenova/ms-marco-MiniLM-L-6-v2', { device: 'cpu', dtype: 'q8' })]);
  const need = [...new Set(docs.filter(d => !ceMemo.has(query + '\u0000' + d)))];
  for (let i = 0; i < need.length; i += 16) {
    const part = need.slice(i, i + 16);
    const inp = ce[0](new Array(part.length).fill(query), { text_pair: part, padding: true, truncation: true, max_length: 256 });
    const { logits } = await ce[1](inp); part.forEach((d, j) => ceMemo.set(query + '\u0000' + d, logits.data[j]));
  }
  return docs.map(d => ceMemo.get(query + '\u0000' + d));
}

// ---- app/books.js itself ----
const qvec = new Map();
const ctx = { console, performance, setTimeout, URLSearchParams, atob: s => Buffer.from(s, 'base64').toString('latin1'), btoa: s => Buffer.from(s, 'latin1').toString('base64') };
ctx.window = { tablefolkEmbed: { state: 'ready', vectors: async texts => texts.map(t => qvec.get(t)), rerank } };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'app/books.js'), 'utf8'), ctx);
const B = ctx.window.tablefolkBooks;
B.load({ [book0[0]]: book0[1] });
const book = B.books[book0[0]], N = book.chunks.length;
const Qp = q => 'task: search result | query: ' + q;
{ const qs = set.map(s => Qp(s.question)); const vs = await embed(qs); qs.forEach((q, i) => qvec.set(q, vs[i])); }
console.error(`book "${book.title}": ${N} passages; ${set.length} questions; query vectors done`);

// ---- books.js's keyword index, re-implemented (same formula; terms() is books.js's own) ----
const docs = book.chunks.map(c => { const tf = new Map(), ts = B.terms(c); for (const t of ts) tf.set(t, (tf.get(t) || 0) + 1); return { tf, len: ts.length }; });
const df = new Map(); for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
const avg = docs.reduce((a, d) => a + d.len, 0) / N;
const bm25 = qt => docs.map(d => { let s = 0; for (const t of qt) { const f = d.tf.get(t); if (!f) continue; const idf = Math.log(1 + (N - df.get(t) + .5) / (df.get(t) + .5)); s += idf * f * 2.2 / (f + 1.2 * (.25 + .75 * d.len / avg)); } return s; });
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const order = s => [...s.keys()].sort((x, y) => s[y] - s[x]);
const rrf = (lists, ws, top = 40) => { const m = new Map(); lists.forEach((o, li) => o.slice(0, top).forEach((i, r) => m.set(i, (m.get(i) || 0) + ws[li] / (60 + r)))); return [...m.entries()].sort((x, y) => y[1] - x[1]).map(([i]) => i); };
const mm = a => { let lo = Infinity, hi = -Infinity; for (const x of a) { lo = Math.min(lo, x); hi = Math.max(hi, x); } return a.map(x => hi > lo ? (x - lo) / (hi - lo) : 0); };
const zs = a => { const mu = a.reduce((s, x) => s + x, 0) / a.length; const sd = Math.sqrt(a.reduce((s, x) => s + (x - mu) ** 2, 0) / a.length) || 1; return a.map(x => (x - mu) / sd); };
const fuse = (kw, cos, norm, alpha) => { const k = norm(kw), c = norm(cos); return order(k.map((x, i) => alpha * c[i] + (1 - alpha) * x)); };

const per = set.map(s => {
  const qt = [...new Set(B.terms(s.question))], kw = bm25(qt), qv = qvec.get(Qp(s.question)), cos = book.vec.map(v => dot(qv, v));
  const kwOrder = order(kw).filter(i => kw[i] > 0);
  return { s, qt, kw, cos, lists: { bm25: kwOrder, vec: order(cos), rrf: rrf([kwOrder, order(cos)], [1, 1]) } };
});

// ---- optional: an LLM names the other passages that answer each question ----
if (arg('judge')) {
  const key = fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(/^OPENROUTER_API_KEY=(.*)$/m)?.[1].trim().replace(/^["']|["']$/g, '');
  const model = arg('judge-model', 'deepseek/deepseek-v4.1-flash'); let cost = 0;
  await Promise.all(per.map(async p => {
    if (Array.isArray(p.s.also)) return;
    const pool = new Set([p.s.passage - 1, p.s.passage + 1].filter(i => i >= 0 && i < N));
    for (const o of [p.lists.bm25, p.lists.vec, p.lists.rrf, fuse(p.kw, p.cos, zs, .7), fuse(p.kw, p.cos, mm, .5)]) o.slice(0, 20).forEach(i => pool.add(i));
    pool.delete(p.s.passage);
    const ids = [...pool].sort((a, b) => a - b);
    const prompt = `A player asks a character who owns the novel "${book.title}": "${p.s.question}"\n(The expected answer: ${p.s.answer})\n\nWhich of these passages contain enough to answer that question correctly? Only passages that actually answer it, not ones that merely mention the same people or places.\n\n${ids.map(i => `[${i}] ${book.chunks[i]}`).join('\n\n')}\n\nReply as JSON: {"answer_in": [passage numbers]} (empty list if none).`;
    for (let t = 0; t < 3; t++) {
      const r = await fetch('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: 0, max_tokens: 300, reasoning: { enabled: false }, usage: { include: true } }) });
      const j = await r.json(); cost += j.usage?.cost || 0;
      try { const a = JSON.parse(j.choices[0].message.content.match(/\{[\s\S]*\}/)[0]).answer_in; p.s.also = [...new Set(a.map(Number).filter(i => pool.has(i)))].sort((x, y) => x - y); p.s.judged = ids.length; break; } catch {}
    }
  }));
  fs.writeFileSync(SET, JSON.stringify(set, null, 1) + '\n');
  console.error(`judged: $${cost.toFixed(4)}`);
}

// ---- metrics ----
const gold = s => new Set([s.passage, ...(s.also || [])]);
const types = ['all', 'direct', 'indirect'];
const rows = [];   // { name, type, r: {k: recall}, mrr, chars: {k: mean prompt chars} }
const clip = (t, n = 700) => t.length <= n ? t : t.slice(0, n).replace(/[^.!?]*$/, '') || t.slice(0, n);
function score(name, ranked /* per question: [passage idx] */) {
  for (const ty of types) {
    const qs = per.map((p, j) => [p, ranked[j]]).filter(([p]) => ty === 'all' || p.s.type === ty);
    const r = {}, chars = {};
    for (const k of KS) { r[k] = qs.filter(([p, o]) => o.slice(0, k).some(i => gold(p.s).has(i))).length / qs.length; chars[k] = qs.reduce((a, [, o]) => a + o.slice(0, k).reduce((b, i) => b + clip(book.chunks[i]).length, 0), 0) / qs.length; }
    const mrr = qs.reduce((a, [p, o]) => { const r1 = o.findIndex(i => gold(p.s).has(i)); return a + (r1 >= 0 ? 1 / (r1 + 1) : 0); }, 0) / qs.length;
    rows.push({ name, type: ty, r, mrr, chars });
  }
}
score('BM25 only', per.map(p => p.lists.bm25));
score('vectors only', per.map(p => p.lists.vec));
score('RRF (books.js)', per.map(p => p.lists.rrf));
score('RRF, vectors 2x', per.map(p => rrf([p.lists.bm25, p.lists.vec], [1, 2])));
const fusions = {};
for (const [nn, norm] of [['minmax', mm], ['z', zs]]) for (const a of [.3, .5, .7, .8]) { const name = `score ${nn} a=${a}`; fusions[name] = per.map(p => fuse(p.kw, p.cos, norm, a)); score(name, fusions[name]); }
fusions['RRF (books.js)'] = per.map(p => p.lists.rrf); fusions['RRF, vectors 2x'] = per.map(p => rrf([p.lists.bm25, p.lists.vec], [1, 2]));
// best fusion by mean recall@4..15 on all questions
const allRow = n => rows.find(r => r.name === n && r.type === 'all');
const best = Object.keys(fusions).sort((x, y) => { const m = n => (allRow(n).r[4] + allRow(n).r[8] + allRow(n).r[15]) / 3; return m(y) - m(x); })[0];
console.error('best fusion:', best);
// re-rank the top N of a fusion: by the cross-encoder alone, and by books.js's score (logit + .5 z of the cosine)
for (const base of ['RRF (books.js)', best]) for (const n of [8, 20, 30]) {
  const pure = [], bj = [];
  for (const [j, p] of per.entries()) {
    const cands = fusions[base][j].slice(0, n), x = await rerank(p.s.question, cands.map(i => book.chunks[i]));
    const mu = p.cos.reduce((a, c) => a + c, 0) / N, sd = Math.max(.02, Math.sqrt(p.cos.reduce((a, c) => a + (c - mu) ** 2, 0) / N));
    const rest = fusions[base][j].slice(n);
    pure.push([...cands.keys()].sort((a, b) => x[b] - x[a]).map(k => cands[k]).concat(rest));
    bj.push([...cands.keys()].sort((a, b) => (x[b] + .5 * (p.cos[cands[b]] - mu) / sd) - (x[a] + .5 * (p.cos[cands[a]] - mu) / sd)).map(k => cands[k]).concat(rest));
  }
  score(`${base} top ${n} -> CE`, pure); score(`${base} top ${n} -> CE+.5z`, bj);
}
// books.js's own pipeline (as a turn runs it), ungated, and its keywords-only fallback
const gate = { none: { all: 0, direct: 0, indirect: 0 }, lostRight: { all: 0, direct: 0, indirect: 0 }, rightIn20: { all: 0, direct: 0, indirect: 0 }, anyPassNotBest: { all: 0, direct: 0, indirect: 0 } };
const turn = [], ungated = [], kwOnly = [], anyGate = [];
for (const p of per) {
  const hs = await B.candidates(book, p.s.question), g = gold(p.s), ok = hs.length && hs[0].pass;
  ungated.push(hs.map(h => h.i)); turn.push(ok ? hs.map(h => h.i) : []); anyGate.push(hs.some(h => h.pass) ? hs.map(h => h.i) : []);
  for (const ty of ['all', p.s.type]) { if (!ok) gate.none[ty]++; if (hs.some(h => g.has(h.i))) gate.rightIn20[ty]++; if (!ok && hs.some(h => g.has(h.i))) gate.lostRight[ty]++; if (!ok && hs.some(h => h.pass)) gate.anyPassNotBest[ty]++; }
  const kh = await B.candidates(book, p.s.question, { keywordsOnly: true });
  kwOnly.push(kh.length && kh[0].pass ? kh.map(h => h.i) : []);
}
score('books.js: fusion top 20 -> CE+.5z, ungated', ungated); score('books.js: a turn (gate on the best candidate)', turn); score('books.js: gate on any candidate', anyGate); score('books.js keywords only, gated (before the model is ready)', kwOnly);

// ---- small talk and the herbal (books-test.mjs's questions, without a browser) ----
const herbalScn = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/browser-test/scenarios/books.json'), 'utf8'));
const herbal = { ...herbalScn.books.herbal }; herbal.vectors = ctx.btoa(String.fromCharCode(...new Uint8Array(Int8Array.from((await embed(herbal.chunks.map(t => 'title: none | text: ' + t))).flatMap(v => { let m = 1e-9; for (const x of v) m = Math.max(m, Math.abs(x)); return [...v].map(x => Math.round(x / m * 127)); })).buffer)));
B.load({ herbal }); const hb = B.books.herbal;
const smallTalk = [['My son broke his arm falling from the hayloft, what should I do?', 1], ['I am burning up and my head aches', 0], ['Can I sell mandrake at the market?', 5], ['The kids found some sweet black berries by the mill', 2], ['How do I keep my dried herbs from spoiling?', 6], ['How much is a room at the inn by the bridge?', null], ["Lovely weather today, isn't it?", null], ['hello mira', null], ['who owes the smith money?', null]];
const herbalOut = [];
for (const [q, want] of smallTalk) { qvec.set(Qp(q), (await embed([Qp(q)]))[0]); const hs = await B.candidates(hb, q); herbalOut.push({ q, want, best: hs[0] ? { i: hs[0].i, pass: hs[0].pass, ce: hs[0].ce, cos: hs[0].cos } : null, gets: hs.length && hs[0].pass ? hs.slice(0, 7).map(h => h.i) : [] }); }
B.load({ [book0[0]]: book0[1] });

// ---- BM25 notes: query words the index cannot match ----
const miss = new Map(); let qTerms = 0, qMiss = 0;
for (const p of per) for (const t of p.qt) { qTerms++; if (!df.has(t)) { qMiss++; miss.set(t, (miss.get(t) || 0) + 1); } }

// ---- report ----
const pct = x => (x * 100).toFixed(0).padStart(3);
const n = ty => per.filter(p => ty === 'all' || p.s.type === ty).length;
for (const ty of types) {
  console.log(`\n### ${ty} questions (${n(ty)})\n\n| method | ${KS.map(k => '@' + k).join(' | ')} | MRR |\n|---|${KS.map(() => '---:').join('|')}|---:|`);
  for (const r of rows.filter(r => r.type === ty)) console.log(`| ${r.name} | ${KS.map(k => pct(r.r[k])).join(' | ')} | ${r.mrr.toFixed(2)} |`);
}
const ch = rows.find(r => r.name === 'books.js: fusion top 20 -> CE+.5z, ungated' && r.type === 'all').chars;
console.log(`\nPrompt cost (mean chars of the top k passages, clipped at 700 as urgentLines does): ${KS.map(k => `@${k} ${Math.round(ch[k])}`).join(', ')}`);
const avgGold = set.reduce((a, s) => a + gold(s).size, 0) / set.length;
console.log(`Relevant passages per question: mean ${avgGold.toFixed(2)} (source + judged others)`);
for (const ty of types) console.log(`Gate (${ty}): the best candidate fails ${gate.none[ty]}/${n(ty)} (another one passes in ${gate.anyPassNotBest[ty]}); a right passage among the 20 candidates ${gate.rightIn20[ty]}, lost to the gate ${gate.lostRight[ty]}`);
console.log('\nHerbal (books-test.mjs questions; want: the passage that answers, or nothing):');
for (const h of herbalOut) console.log(`- ${h.q} -> want ${h.want ?? 'nothing'}; best #${h.best?.i} ce ${h.best?.ce} cos ${h.best?.cos} pass ${h.best?.pass}; a turn gets [${h.gets.join(', ')}]`);
console.log(`BM25: ${qMiss}/${qTerms} query terms are in no passage: ${[...miss.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([t, c]) => t + (c > 1 ? '×' + c : '')).join(', ')}`);
if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ rows, gate, best, ks: KS, herbal: herbalOut }, null, 1));
process.exit(0);
