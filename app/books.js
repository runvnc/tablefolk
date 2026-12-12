/* books.js -- books characters read from: a knowledge base (a PDF or a text
 * file, cut into passages, with EmbeddingGemma vectors) that lives in the
 * scenario, is an item in someone's pack (its name is the book's title, so
 * give, take, chests and trades move it like any item) or a book on the
 * floor, and is drawn with its own cover and spine.
 *
 * Scenario:
 *   "books": { "herbal": { "title": "Herbal of the North", "author": "", "about": "healing plants",
 *               "cover": "<image URL or data URL>", "spine": "<image>", "color": "#6b2d2d",
 *               "chunks": ["passage", ...], "vectors": "<base64 int8, dim per passage>", "dim": 256,
 *               "model": "embeddinggemma-2", "source": "herbal.pdf" } }
 *   agent "readsBooks": false     never reads (the default: it answers from any book it carries)
 *   agent "inventory": { "items": ["Herbal of the North"] }, or an object
 *   { "type": "book", "book": "herbal", "x": 2, "z": 1 } on the floor.
 *
 * A reader's turn (llm_js/world-integration.js): what was just said to it
 * (the player or another character) is the query; every book it carries is
 * searched by keywords (BM25, Porter stems) and by meaning (the passage
 * vectors), the two z-scored and fused (0.7 meaning), the best twenty re-ranked
 * by a cross-encoder (ms-marco MiniLM, embed-worker.js); when the best of them
 * is about the question at all (the gate), the best k go right after the
 * speech, best first: "Your book "X" says about this: ...". k follows the
 * brain's context window (passagesFor: 7 on LiteRT's 8k, 10 at 8k, 15 at 16k,
 * 20 at 32k+). The turn's history keeps a note in their place ("(You looked in
 * "X" about: ...)"; forHistory, historyNote). Measured: brains.md "Book retrieval recall".
 * No vectors yet (a hand-written book) or no embedding model: keywords only,
 * and the vectors are worked out in the background once the model is ready.
 *
 * The world builder (builder.js) uses the same file without the game:
 * extract(file), chunk(text), embedDocs(chunks), encode(vectors), image().
 *
 *   window.tablefolkBooks.load(books, agents) scenario.js, at the start (readers: model, vectors, re-ranker warmed up)
 *   window.tablefolkBooks.prepare(g, cfg)    before a turn: search (keywords at once, then by meaning)
 *   window.tablefolkBooks.cutoff(g)          the turn stops waiting: a late search by meaning is dropped
 *   window.tablefolkBooks.cardLine(g)        "You carry the book "X". To hand it to someone: give(X)." (state card)
 *   window.tablefolkBooks.urgentLines(g)     after the speech in the prompt, best first; says what was looked up
 *                                            (log, This device, a toast in dev mode or with Settings →
 *                                            "Show book look-ups"; event 'tablefolk-book-lookup')
 *   window.tablefolkBooks.forHistory(g, text) the turn's message with the passages swapped for a note (LiteRT history)
 *   window.tablefolkBooks.historyNote(g)      that note, once, for cfg.messages
 *   window.tablefolkBooks.passagesFor()       { k, why }: passages a turn gets on this brain (?bookk=N)
 *   window.tablefolkBooks.search(book, query, k) -> [{ i, text, score }] (gated; candidates(book, query): all 20)
 *   window.tablefolkBooks.make(scene, x, z, opts)   app.js makeObject('book', ...)
 */
(function () {
  const DIM = 256, MODEL = 'embeddinggemma-2', CE_PASS = -1;
  const STOP = new Set('the and you your for are was were with that this have has had not but what who how why where when can will would could should about there their them they then than its it\'s i\'m me my mine our out all any some just very much more most into from over under also only does did doing been being here like want wants know think tell said says say yes okay please thanks hello hey book does which these those such each other one two use used using make made may might must shall upon onto off his her him she himself herself itself whose whom while because so too again further once same own both few nor'.split(' '));
  let books = {};            // id -> book (with .vec: Float32Array[], .idx: keyword index)
  const found = new Map();   // agent id -> { q, hits: [{ book, text }] }

  // ---- words ----
  // Porter's stemmer (1980, the classic rules), so that every form of a word meets the same stem
  // (realize / realized / realizes -> realiz, grabbed -> grab, legged -> leg), with British
  // -ise spellings folded into -ize first (realised -> realized). Applied to the passages and
  // the question alike. Contractions lose their ending (didn't -> did not; I'll -> I).
  const porter = (() => {
    const c = '[^aeiou]', v = '[aeiouy]', C = c + '[^aeiouy]*', V = v + '[aeiou]*';
    const mgr0 = new RegExp('^(' + C + ')?' + V + C), meq1 = new RegExp('^(' + C + ')?' + V + C + '(' + V + ')?$'),
      mgr1 = new RegExp('^(' + C + ')?' + V + C + V + C), sv = new RegExp('^(' + C + ')?' + v), cvc = new RegExp('^' + C + v + '[^aeiouwxy]$');
    const s2 = { ational: 'ate', tional: 'tion', enci: 'ence', anci: 'ance', izer: 'ize', bli: 'ble', alli: 'al', entli: 'ent', eli: 'e', ousli: 'ous', ization: 'ize', ation: 'ate', ator: 'ate', alism: 'al', iveness: 'ive', fulness: 'ful', ousness: 'ous', aliti: 'al', iviti: 'ive', biliti: 'ble', logi: 'log' };
    const s3 = { icate: 'ic', ative: '', alize: 'al', iciti: 'ic', ical: 'ic', ful: '', ness: '' };
    return w => {
      if (w.length < 3) return w;
      const y = w[0] === 'y'; if (y) w = 'Y' + w.slice(1);
      let m;
      if ((m = /^(.+?)(ss|i)es$/.exec(w))) w = m[1] + m[2]; else if ((m = /^(.+?)([^s])s$/.exec(w))) w = m[1] + m[2];
      if ((m = /^(.+?)eed$/.exec(w))) { if (mgr0.test(m[1])) w = w.slice(0, -1); }
      else if ((m = /^(.+?)(ed|ing)$/.exec(w)) && sv.test(m[1])) { w = m[1]; if (/(at|bl|iz)$/.test(w)) w += 'e'; else if (/([^aeiouylsz])\1$/.test(w)) w = w.slice(0, -1); else if (cvc.test(w)) w += 'e'; }
      if ((m = /^(.+?)y$/.exec(w)) && sv.test(m[1])) w = m[1] + 'i';
      if ((m = /^(.+?)(ational|tional|enci|anci|izer|bli|alli|entli|eli|ousli|ization|ation|ator|alism|iveness|fulness|ousness|aliti|iviti|biliti|logi)$/.exec(w)) && mgr0.test(m[1])) w = m[1] + s2[m[2]];
      if ((m = /^(.+?)(icate|ative|alize|iciti|ical|ful|ness)$/.exec(w)) && mgr0.test(m[1])) w = m[1] + s3[m[2]];
      if ((m = /^(.+?)(al|ance|ence|er|ic|able|ible|ant|ement|ment|ent|ou|ism|ate|iti|ous|ive|ize)$/.exec(w))) { if (mgr1.test(m[1])) w = m[1]; }
      else if ((m = /^(.+?)(s|t)(ion)$/.exec(w)) && mgr1.test(m[1] + m[2])) w = m[1] + m[2];
      if ((m = /^(.+?)e$/.exec(w)) && (mgr1.test(m[1]) || (meq1.test(m[1]) && !cvc.test(m[1])))) w = m[1];
      if (/ll$/.test(w) && mgr1.test(w)) w = w.slice(0, -1);
      return y ? 'y' + w.slice(1) : w;
    };
  })();
  const stem = w => porter(w.replace(/^(.{3,})is(e|es|ed|ing|ation|ations|er|ers)$/, '$1iz$2'));
  const terms = t => String(t || '').toLowerCase().replace(/[‘’ʼ`]/g, "'")
    .replace(/\b(wo|ca|sha)n't\b/g, (_, x) => ({ wo: 'will', ca: 'can', sha: 'shall' }[x]) + ' not').replace(/n't\b/g, ' not').replace(/'(s|ll|re|ve|d|m)\b/g, '')
    .replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).map(w => w.replace(/'/g, '')).filter(w => w.length > 2 && !STOP.has(w)).map(stem);

  // ---- LlamaIndex-style SentenceSplitter (~180 words, ~20% whole-sentence overlap, heading context) ----
  const ABBREV = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Mt|vs|etc|eg|ie|e\.g|i\.e|Fig|Ch|Sec|Vol|No|Rev|Gen|Col|Capt|Lt|Sgt|Inc|Ltd|Co)\./gi;
  function splitSentences(para) {
    // Protect abbreviations, initials (e.g. "J. R."), and decimals (e.g. "3.14") from naive period splits
    const safe = para
      .replace(ABBREV, m => m.slice(0, -1) + '\u0000')
      .replace(/\b([A-Z])\.(?=\s+[A-Z])/g, '$1\u0000')
      .replace(/(\d)\.(\d)/g, '$1\u0000$2');
    const raw = safe.match(/[^.!?\n]+(?:[.!?]+["')\]]*|$)/g) || [safe];
    return raw.map(s => s.replace(/\u0000/g, '.').trim()).filter(Boolean);
  }
  function isHeading(p) {
    if (!p || p.length > 90) return false;
    if (/^#{1,4}\s+\S/.test(p)) return true;
    if (/^(?:chapter|part|section|book|act|appendix)\s+[0-9ivxlcdm]+(?:\b|[:.\-—])/i.test(p)) return true;
    if (!/[.!?;]$/.test(p) && p.split(/\s+/).length <= 8 && /^[A-Z0-9][A-Za-z0-9'":,\-— ]+$/.test(p) && p === p.toUpperCase() && /[A-Z]{3}/.test(p)) return true;
    return false;
  }
  function chunk(text, size = 180, overlap = Math.round(size * 0.2)) {
    const clean = String(text || '').replace(/\r/g, '').replace(/-\n(?=[a-z])/g, '').replace(/[ \t]+/g, ' ');
    const paras = clean.split(/\n\s*\n+/).map(p => p.replace(/\n/g, ' ').trim()).filter(Boolean);
    const out = [];
    let cur = [], n = 0, heading = '';
    const wc = s => s.split(/\s+/).filter(Boolean).length;
    const emit = () => {
      if (!cur.length) return;
      let body = cur.join(' ');
      if (heading && !body.toLowerCase().includes(heading.toLowerCase().slice(0, 24))) body = `[${heading}] ${body}`;
      out.push(body);
    };
    const carryOverlap = () => {
      const kept = []; let wn = 0;
      for (let i = cur.length - 1; i >= 0; i--) {
        const w = wc(cur[i]);
        if (kept.length && wn + w > overlap) break;
        if (w <= Math.max(overlap, Math.floor(size * 0.45))) { kept.unshift(cur[i]); wn += w; }
        else break;
      }
      cur = kept; n = wn;
    };
    for (const p of paras) {
      if (isHeading(p)) {
        emit(); cur = []; n = 0;
        heading = p.replace(/^#+\s*/, '').trim();
        continue;
      }
      const sents = splitSentences(p);
      // Prefer paragraph breaks when current chunk is already >= 75% full
      if (cur.length && n >= size * 0.75) { emit(); carryOverlap(); }
      for (const s of sents) {
        const sw = wc(s);
        if (sw > size * 1.4) {
          emit(); cur = []; n = 0;
          const words = s.split(/\s+/);
          const step = Math.max(20, size - overlap);
          for (let i = 0; i < words.length; i += step) {
            const slice = words.slice(i, i + size).join(' ');
            if (slice) out.push(heading ? `[${heading}] ${slice}` : slice);
          }
          continue;
        }
        if (n + sw > size && cur.length) { emit(); carryOverlap(); }
        cur.push(s); n += sw;
      }
    }
    emit();
    return out.filter(c => c.replace(/\W/g, '').length > 20);
  }

  // ---- text out of a file (PDF through pdf.js, else plain text) ----
  async function extract(file, onProgress) {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      const pdfjs = await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs';
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      const pages = [];
      for (let p = 1; p <= doc.numPages; p++) {
        const tc = await (await doc.getPage(p)).getTextContent();
        let s = ''; for (const it of tc.items) { s += it.str; s += it.hasEOL ? '\n' : (it.str && !/\s$/.test(it.str) ? ' ' : ''); }
        pages.push(s.replace(/\n{2,}/g, '\n\n')); onProgress?.(p / doc.numPages);
      }
      // pages that gave no text (scanned pictures of pages): the builder shows how many
      extract.last = { pages: doc.numPages, empty: pages.filter(t => t.replace(/\W/g, '').length < 20).length };
      // a line that ends a sentence and starts the next with a capital is a paragraph break
      return pages.join('\n\n').replace(/([.!?:])\n(?=[A-Z])/g, '$1\n\n');
    }
    extract.last = null;
    return await file.text();
  }

  // ---- vectors: int8, one scale per passage (re-normalised when read) ----
  function encode(vecs, dim) {
    const d = dim || vecs[0]?.length || DIM;
    const out = new Int8Array(vecs.length * d);
    vecs.forEach((v, i) => { let m = 1e-9; for (let k = 0; k < d; k++) m = Math.max(m, Math.abs(v[k])); for (let k = 0; k < d; k++) out[i * d + k] = Math.round(v[k] / m * 127); });
    let s = ''; const b = new Uint8Array(out.buffer); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function decode(b64, dim = DIM) {
    const bin = atob(b64), b = new Int8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = (bin.charCodeAt(i) << 24) >> 24;
    const out = [];
    for (let i = 0; i + dim <= b.length; i += dim) { const v = new Float32Array(dim); let n = 0; for (let k = 0; k < dim; k++) { v[k] = b[i + k]; n += v[k] * v[k]; } n = Math.sqrt(n) || 1; for (let k = 0; k < dim; k++) v[k] /= n; out.push(v); }
    return out;
  }
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

  // ---- the embedding model: the game's (embed.js), or a worker of our own in the builder ----
  const D = t => 'title: none | text: ' + t, Q = t => 'task: search result | query: ' + t;
  let own = null, ownSeq = 0; const ownWait = new Map();
  const SUPPORTED_MODELS = { 'onnx-community/embeddinggemma-2-ONNX': 256, 'Xenova/bge-small-en-v1.5': 384 };
  function ownWorker(onProgress, device) {
    if (own) return own.ready;
    const w = new Worker(new URL('/app/embed-worker.js?v=20261211p', location.href), { type: 'module' });
    own = { w, ready: null, device, model: MODEL, dim: DIM, lastError: '' };
    own.ready = new Promise(res => {
      w.onmessage = e => {
        const d = e.data;
        if (d.type === 'progress') { onProgress?.(d.total ? d.loaded / d.total : 0, d.file || '', d.loaded || 0, d.total || 0); return; }
        if (d.type === 'ready') { if (own) { own.device = d.device || device; own.model = d.model || MODEL; own.dim = d.dim || DIM; } return res(true); }
        if (d.type === 'error') { if (own) own.lastError = d.error || 'worker load error'; return res(false); }
        const p = ownWait.get(d.id); if (p) { ownWait.delete(d.id); d.error ? p.reject(new Error(d.error)) : p.resolve(d.vectors); }
      };
      w.onerror = ev => { if (own) own.lastError = ev?.message || 'worker error'; res(false); };
      w.postMessage({ type: 'load', device });
    });
    return own.ready;
  }
  function dropOwn() {
    try { own?.w.terminate(); } catch {}
    own = null; for (const [, p] of ownWait) p.reject(new Error('restarted')); ownWait.clear();
  }
  // ms: a batch that never answers (a lost graphics device) counts as failed
  async function rawVectors(texts, ms = 0) {
    const E = window.tablefolkEmbed;
    if (E?.vectors && E.state === 'ready') return E.vectors(texts);
    if (!own) return null;
    if (!await own.ready) return null;
    const run = new Promise((resolve, reject) => { const id = ++ownSeq; ownWait.set(id, { resolve, reject }); own.w.postMessage({ id, texts }); });
    return ms ? Promise.race([run, new Promise((_, rej) => setTimeout(() => rej(new Error('no answer in ' + ms / 1000 + ' s')), ms))]) : run;
  }
  // The builder: every passage, 16 at a time, in a worker of its own. When the graphics card runs
  // out of memory (seen 2026-12-05: E4B loaded in the builder on a 6 GB card, 9% in), the worker is
  // restarted where it stopped: first with the builder's own chat model unloaded (window.tfWorldgen
  // .freeForBooks: it loads again for the next build), else on the processor (the int8 file, ~314 MB
  // once, slower). onNote(text) says which.
  async function embedDocs(chunks, onProgress, onModel, onNote) {
    const game = window.tablefolkEmbed?.state === 'ready';
    clearTimeout(ownIdle);
    if (!game) try { window.tfPaint?.unload?.(); } catch {}   // the builder's painter (builder-paint.js): ~1.5 GB, reloads when needed
    const out = []; let tries = 0, ok = game || await ownWorker(onModel);
    while (out.length < chunks.length) {
      let v = null, err = null;
      const isWasm = own?.device === 'wasm';
      const batch = isWasm ? 2 : 16;
      const timeout = game ? 0 : isWasm ? 180000 : 90000;
      if (ok) try { v = await rawVectors(chunks.slice(out.length, out.length + batch).map(D), timeout); } catch (e) { err = e; }
      if (v?.length) { out.push(...v); onProgress?.(out.length / chunks.length, out.length, chunks.length, own?.device || ''); continue; }
      const why = err?.message || own?.lastError || '';
      if (game || tries >= 2 || isWasm) throw new Error('the embedding model stopped' + (why ? ': ' + why : ''));
      tries++; dropOwn();
      console.warn('[books] indexing failed at passage', out.length, err?.message || '(the model did not load)');
      const freed = tries === 1 ? await window.tfWorldgen?.freeForBooks?.().catch(() => null) : null;
      if (freed) onNote?.(`the graphics card was full: unloaded ${freed} from the builder (it loads again for the next build); going on…`);
      else onNote?.('the graphics card was full: switching to EmbeddingGemma 2 (q4, ~175 MB) on CPU…');
      ok = await ownWorker(onModel, freed ? undefined : 'wasm');
    }
    // the builder's own worker is only for indexing: let it go a minute after the last book (it
    // holds the model and its graphics buffers, ~0.3-0.5 GB, otherwise for as long as the tab is open)
    if (!game) ownIdle = setTimeout(dropOwn, 60000);
    out.model = game ? (window.tablefolkEmbed?.model || MODEL) : (own?.model || MODEL);
    out.dim = game ? (window.tablefolkEmbed?.dim || DIM) : (own?.dim || DIM);
    return out;
  }
  let ownIdle = 0;

  // ---- the books of this world ----
  let loads = 0;
  function load(defs, agents = []) {
    books = {}; found.clear(); const gen = ++loads;
    for (const [id, b] of Object.entries(defs && typeof defs === 'object' ? defs : {})) {
      if (!b || !Array.isArray(b.chunks) || !b.title) continue;
      const bk = { ...b, id, chunks: b.chunks.map(String) };
      try {
        const expectedDim = SUPPORTED_MODELS[b.model || MODEL];
        if (b.vectors && expectedDim && (b.dim || expectedDim) === expectedDim) bk.vec = decode(b.vectors, expectedDim);
        if (bk.vec && bk.vec.length !== bk.chunks.length) bk.vec = null;
      } catch { bk.vec = null; }
      books[id] = bk;
    }
    if (Object.keys(books).length && typeof state !== 'undefined') setTimeout(() => warm(gen, agents), 1000);
  }
  const all = () => Object.values(books);
  const byName = name => { const n = String(name || '').toLowerCase().trim(); const slugged = n.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); return all().find(b => b.title.toLowerCase() === n || b.id.toLowerCase() === n) || all().find(b => slugged && b.id.toLowerCase().replace(/_\d+$/, '') === slugged.slice(0, 24)) || null; };
  function heldBy(g) {
    if (typeof getBrainConfig !== 'function') return [];
    const items = getBrainConfig(g.id)?.inventory?.items || [], out = new Set();
    for (const it of items) { const b = byName(typeof it === 'string' ? it : it?.name); if (b && (it.qty ?? 1) > 0) out.add(b); }
    // a book it is carrying in its arms
    const held = state.held?.get?.(g.id), hb = held && meta(held)?.opts?.book; if (hb && books[hb]) out.add(books[hb]);
    return [...out];
  }
  // The state card's line (app.js buildAgentPrompt / buildSimplePrompt): the books it carries, by title,
  // and how to hand one over. Without it a character that answered from a book did not know it had it
  // ("give me the book back": no inventory line in the prompt, and no passage when nothing matched;
  // 2026-12-06). A book carried in its arms is the floor prop: give(book) hands that over.
  function cardLine(g) {
    const held = state.held?.get?.(g.id), hb = held && meta(held)?.opts?.book;
    const bs = heldBy(g); if (!bs.length) return '';
    const name = b => `"${b.title}"${b.author ? ' by ' + b.author : ''}`;
    const how = b => b.id === hb ? 'give(book)' : `give(${b.title})`;
    return bs.length === 1 ? `You carry the book ${name(bs[0])}. To hand it to someone: ${how(bs[0])}.`
      : `You carry the books ${bs.map(name).join(', ')}. To hand one to someone: ${how(bs[0])}.`;
  }
  // a character reads the books it carries, however it got them (given, taken, bought), unless the
  // world says "readsBooks": false (2026-12-06; before, only "readsBooks": true read)
  const reads = cfg => !!cfg && cfg.readsBooks !== false && cfg.readsBooks !== 'false';

  // keyword index (BM25), built once per book
  function index(b) {
    if (b.idx) return b.idx;
    const docs = b.chunks.map(c => { const tf = new Map(), ts = terms(c); for (const t of ts) tf.set(t, (tf.get(t) || 0) + 1); return { tf, len: ts.length }; });
    const df = new Map(); for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
    return b.idx = { docs, df, avg: docs.reduce((a, d) => a + d.len, 0) / (docs.length || 1) };
  }
  function bm25(b, qt) {
    const { docs, df, avg } = index(b), N = docs.length, k1 = 1.2, bb = .75;
    return docs.map(d => { let s = 0; for (const t of qt) { const f = d.tf.get(t); if (!f) continue; const idf = Math.log(1 + (N - df.get(t) + .5) / (df.get(t) + .5)); s += idf * f * (k1 + 1) / (f + k1 * (1 - bb + bb * d.len / avg)); } return s; });
  }
  const coverage = (text, qt) => { if (!qt.length) return 0; const have = new Set(terms(text)); return qt.filter(t => have.has(t)).length / qt.length; };

  // Candidates in one book, best first, each { i, text, score, pass, ... }. Measured on a novel
  // (brains.md "Book retrieval recall"): keywords (BM25) and meaning (cosine) are each z-scored
  // over the whole book and fused 0.7 meaning + 0.3 keywords (keywords alone without vectors or
  // the model); the fusion's best 20 are re-ranked by the cross-encoder (ms-marco MiniLM,
  // embed-worker.js) at its logit + 0.5 x the cosine's z. "pass" says whether a passage is about
  // the question at all (the relevance test); the gate reads it on the best candidate only.
  const POOL = 30;
  const zOf = (a, minSd = 1e-6) => { const n = a.length || 1, mu = a.reduce((x, y) => x + y, 0) / n, sd = Math.sqrt(a.reduce((x, y) => x + (y - mu) ** 2, 0) / n); return sd < minSd ? a.map(() => 0) : a.map(x => (x - mu) / sd); };
  async function candidates(b, query, opts = {}) {
    const qt = [...new Set(terms(query))];
    const kw = bm25(b, qt), N = b.chunks.length;
    const E = window.tablefolkEmbed, semantic = !opts.keywordsOnly && !!(b.vec && E?.state === 'ready' && E.vectors);
    let cos = null, mu = 0, sd = 1, qv = null;
    if (semantic) {
      try { [qv] = await E.vectors([Q(query)]); } catch {}
      if (qv) {
        cos = b.vec.map(v => dot(qv, v));
        if (N >= 8) { mu = cos.reduce((a, c) => a + c, 0) / N; sd = Math.max(.02, Math.sqrt(cos.reduce((a, c) => a + (c - mu) ** 2, 0) / N)); } else { mu = .55; sd = .06; }
      }
    }
    // the first stage: score fusion over the whole book (keywords only: the passages holding a word of it)
    let first;
    if (cos) { const zk = zOf(kw), zc = cos.map(c => (c - mu) / sd), f = zc.map((x, i) => .7 * x + .3 * zk[i]); first = [...f.keys()].sort((x, y) => f[y] - f[x]); }
    else first = [...kw.keys()].filter(i => kw[i] > 0).sort((x, y) => kw[y] - kw[x]);
    const cands = first.slice(0, opts.pool || POOL);
    if (!cands.length) return [];
    // re-rank: a cross-encoder reads the question with each passage (embed-worker.js)
    let ce = null;
    if (E?.rerank && E.state === 'ready' && opts.rerank !== false && !opts.keywordsOnly) { try { ce = await E.rerank(query, cands.map(i => b.chunks[i])); } catch (e) { console.warn('[books] rerank', e); } }
    // the relevance test: the logit > CE_PASS, or well above the other candidates (indirect
    // questions, "my son broke his arm" -> the comfrey passage, score low (-9 .. -3) but stand
    // clear of the rest (-11): measured in books-test.mjs)
    const ceMid = ce ? [...ce].sort((x, y) => x - y)[Math.floor(ce.length / 2)] : 0;
    return cands.map((i, j) => {
      const c = cos ? cos[i] : 0, zc = cos ? (c - mu) / sd : 0, cov = coverage(b.chunks[i], qt), x = ce ? ce[j] : null;
      // without the cross-encoder: close in meaning (EmbeddingGemma at 256 numbers:
      // passages about the question .70-.89, small talk below .65) or holding most of its words
      // (or a passage holding three quarters of the question's words: "who is Alveric?" in a novel where
      // dozens of passages name him scored alike, none stood out, and nothing passed)
      const pass = x != null ? x > CE_PASS || c >= .8 || (x > -9.6 && x - ceMid >= 1.4 && c >= .66) || (cov >= .75 && kw[i] > 2 && x > -9) : cos ? (c >= .70 && zc >= 1.2) || (c >= .66 && cov >= .5) || c >= .78 : cov >= .5 && kw[i] > 1;
      const score = x != null ? x + .5 * zc : cos ? zc + 1.5 * cov : kw[i] / 4 + 2 * cov;
      return { i, text: b.chunks[i], score, pass, cos: +c.toFixed(3), zc: +zc.toFixed(2), cov: +cov.toFixed(2), ce: x == null ? null : +x.toFixed(2) };
    }).sort((x, y) => y.score - x.score);
  }
  // The gate, once per question: when the best candidate passes, the best k go in as they are
  // (a gate on every passage dropped the right one in 8 of 37 indirect questions); else nothing.
  const gate = (hs, k) => hs.length && hs[0].pass ? hs.slice(0, k) : [];
  // Search one book: the best k when the question is about it at all ([] when not; opts.all: every candidate).
  async function search(b, query, k = 3, opts = {}) {
    const hs = await candidates(b, query, opts);
    return opts.all ? hs : gate(hs, k);
  }

  // How many passages a turn gets: about a fifth of the brain's context window, counted in
  // characters (a passage ~520 with its quotes, clipped at 700), a tenth of what is beyond 8k
  // tokens (the rest of a big prompt grows too), 2..20. The LiteRT engine keeps a whole turn
  // (system, history, prompt, answer) to 19,000 characters in its 8,192 tokens (10,500 for
  // Raon-1 nano's 4,096: litert-worker.js charBudget); other engines ~3.2 characters a token.
  // E2B/E4B/12B on LiteRT: 7; 8k windows (wllama, Bonsai 2 at 8192): 10; 16k: 15; 32k+: 20.
  // ?bookk=N sets it (tests).
  const C8 = 8192 * 3.2;
  function windowOf() {
    const b = window.tablefolkBrainInfo?.() || {}, key = String(b.key || ''), eng = b.engine || '';
    if (+b.context > 0) return { tokens: +b.context, chars: +b.context * 3.2, of: `${b.label || key}: ${+b.context} tokens` };
    if (eng === 'litert-lm') return /raon/.test(key) ? { tokens: 4096, chars: 10500, of: 'LiteRT, 4,096 tokens (10,500 characters a turn)' } : { tokens: 8192, chars: 19000, of: 'LiteRT, 8,192 tokens (19,000 characters a turn)' };
    if (eng === 'openai') {
      let e = {}; try { e = JSON.parse(localStorage.getItem('tablefolk_llm_endpoint') || '{}') || {}; } catch {}
      const t = +e.context > 0 ? +e.context : /openrouter\.ai/.test(e.baseURL || '') || !e.baseURL || /\/api\/llm/.test(e.baseURL) ? 32768 : 16384;
      return { tokens: t, chars: t * 3.2, of: `endpoint, ${t} tokens${+e.context > 0 ? '' : ' (assumed)'}` };
    }
    if (eng === 'wllama3' && /qwen1\.5|qwen2\.5/.test(key)) return { tokens: 4096, chars: 4096 * 3.2, of: '4,096 tokens' };
    if (eng === 'none' || !eng) return { tokens: 8192, chars: 19000, of: 'no brain yet: as LiteRT' };
    return { tokens: 8192, chars: C8, of: '8,192 tokens' };
  }
  function passagesFor() {
    const o = +new URLSearchParams(location.search).get('bookk');
    if (o >= 1) return { k: Math.min(30, Math.round(o)), why: '?bookk' };
    const b = window.tablefolkBrainInfo?.() || {};
    const w = windowOf();
    // Strong / OpenAI-compatible models (e.g. Qwen 4 35B A3B, OpenRouter, Strata) and 16k+ windows default to 15 passages
    if (b.engine === 'openai' || w.tokens >= 16384) return { k: 15, why: w.of };
    const budget = .2 * Math.min(w.chars, C8) + .1 * Math.max(0, w.chars - C8);
    return { k: Math.max(3, Math.min(15, Math.floor(budget / 520))), why: w.of };
  }

  // what was just said to it: the speech lines waiting for its turn
  function heardNow(cfg) {
    const lines = (cfg.pendingChat || []).map(l => String(l).match(/^(.+?)\s+says:\s*(.*)$/)).filter(Boolean).map(m => m[2]);
    return lines.slice(-2).join(' ').trim();
  }
  // A turn waits for the search a few seconds at most (world-integration.js). The keyword search is
  // ready at once and kept as the answer while the search by meaning runs; one that finishes after
  // the turn went on is dropped (cutoff), not handed to a later turn about something else. (In a
  // living world the in-browser brain keeps the graphics card busy with the others' turns, and the
  // search by meaning waited behind them: a lookup that lost the race used to be lost whole.)
  const inflight = new Map();   // agent id -> the running lookup's token
  async function prepare(g, cfg) {
    cfg ||= getBrainConfig(g.id);
    if (!reads(cfg)) return;
    const mine = heldBy(g), q = heardNow(cfg);
    if (!mine.length || !q || !terms(q).length) { found.delete(g.id); return; }
    const token = {}, t0 = performance.now(); inflight.set(g.id, token);
    const { k, why } = passagesFor();
    // every book's candidates together, best first; the gate reads the best of them all
    const run = async opts => gate((await Promise.all(mine.map(b => candidates(b, q, opts).then(hs => hs.map(h => ({ ...h, book: b }))).catch(() => [])))).flat().sort((x, y) => y.score - x.score), k);
    found.set(g.id, { q, hits: await run({ keywordsOnly: true }), how: 'keywords', books: mine, k, kWhy: why });
    const E = window.tablefolkEmbed;
    if (E && E.state !== 'ready' && E.state !== 'off') E.start?.();
    if (E?.state === 'ready') {
      stall(g);
      await Promise.all(mine.map(fillVectors));
      const hits = await run();
      if (inflight.get(g.id) !== token) { window.tablefolkDiag?.note?.('books', `${g.id}: the search by meaning for "${q.slice(0, 50)}" took ${((performance.now() - t0) / 1000).toFixed(1)} s, too late for its turn (its keyword search was used)`); return; }
      found.set(g.id, { q, hits, how: 'meaning', books: mine, k, kWhy: why });
    }
    if (inflight.get(g.id) === token) inflight.delete(g.id);
    const f = found.get(g.id); if (!f) return; f.ms = Math.round(performance.now() - t0);
    window.tablefolkDiag?.note?.('books', `${g.id} looked up "${q.slice(0, 60)}" (${f.how}, ${f.ms} ms): ${f.hits.length ? f.hits.map(h => `${h.book.title} #${h.i}`).join(', ') + ` (up to ${f.k}: ${f.kWhy})` : 'nothing that fits'}`);
  }
  // A short line out loud before the search by meaning (the slow one: vectors, the re-ranker,
  // then the model's answer), so the wait reads as the character thinking. Never the same as its
  // last one; kept out of its history and of say()'s repeat filter (it would drop the 2nd "Hmm").
  const STALLS = ['Let me see…', 'Hmm, let me think.', 'One moment…', 'Now where did I read that…', 'Let me check.', 'Give me a moment.', 'Ah, let me recall…', 'Hmm… let me look.'];
  const lastStall = new Map();   // agent id -> { line, at }
  function stall(g) {
    if (!window.say || g.defeated) return;
    const prev = lastStall.get(g.id);
    if (prev && Date.now() - prev.at < 8000) return;   // two turns in a row: once is enough
    const pool = STALLS.filter(s => s !== prev?.line), line = pool[Math.floor(Math.random() * pool.length)];
    lastStall.set(g.id, { line, at: Date.now() });
    try {
      window.say(g, line, true, { templated: true });
      const key = line.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), i = g._said?.lastIndexOf(key);
      if (i >= 0) g._said.splice(i, 1);
    } catch (e) { console.warn('[books] stall', e); }
  }
  // the turn goes on without waiting longer: what was found so far stands
  function cutoff(g) { inflight.delete(g.id); }
  // passages longer than this are cut at a sentence
  const clip = (t, n = 1250) => t.length <= n ? t : t.slice(0, n).replace(/[^.!?]*$/, '') || t.slice(0, n);
  // The passages, best-scored first (a small model reads the first lines best), grouped by book.
  // The turn's saved history keeps a short note instead (historyText; litert-worker.js, world-integration.js).
  const noted = new Map();   // agent id -> { lines, note } of its last look-up that went into a prompt
  function urgentLines(g) {
    const f = found.get(g.id); if (!f) return [];
    found.delete(g.id); announce(g, f);
    if (!f.hits.length) { noted.delete(g.id); return []; }
    const by = new Map(); for (const h of f.hits) (by.get(h.book) || by.set(h.book, []).get(h.book)).push(h);
    const lines = [...by.entries()].map(([b, hs]) => `Your book "${b.title}"${b.author ? ' by ' + b.author : ''} says about this${hs.length > 1 ? ' (the closest first)' : ''}: ${hs.map(h => '"' + clip(h.text) + '"').join(' ... ')} Answer from it, in your own words and in character; say so if it does not cover the question.`);
    noted.set(g.id, { at: Date.now(), lines, note: `(You looked in ${[...by.keys()].map(b => '"' + b.title + '"').join(' and ')} about: ${f.q.slice(0, 160).trim()}${/[.?!]$/.test(f.q.slice(0, 160).trim()) ? '' : '.'})` });
    return lines;
  }
  // The text a turn's prompt is kept as in its history: each book line taken out, the note in place of the first.
  // null when that text holds no look-up of this character's.
  function forHistory(g, text) {
    const n = noted.get(g.id); text = String(text ?? '');
    if (!n || !n.lines.some(l => text.includes(l))) return null;
    let first = true;
    for (const l of n.lines) { const at = text.indexOf(l); if (at < 0) continue; text = text.slice(0, at) + (first ? n.note : '') + text.slice(at + l.length); first = false; }
    return text.replace(/\n-> \n|\n->\s*$/g, '\n').replace(/\n{3,}/g, '\n\n');
  }
  // the note for the game's own history of the conversation (cfg.messages), once
  function historyNote(g) { const n = noted.get(g.id); noted.delete(g.id); return n && Date.now() - n.at < 180000 ? n.note : ''; }
  // What a character looked up, where the player can see it: the log (dev mode's Debug log, Messages),
  // "This device", and a note on screen in dev mode or with Settings → "Show book look-ups".
  // window event 'tablefolk-book-lookup' { agentId, query, how, ms, found: [{ book, passage }] }
  const SHOW = 'tablefolkShowLookups';
  const showLookups = () => { try { return localStorage.getItem(SHOW) === '1'; } catch { return false; } };
  function announce(g, f) {
    const titles = [...new Set((f.books || f.hits.map(h => h.book)).map(b => '“' + b.title + '”'))].join(', ');
    const text = f.hits.length
      ? `📖 ${g.id} looked in ${[...new Set(f.hits.map(h => '“' + h.book.title + '”'))].join(', ')}: ${f.hits.length} passage${f.hits.length > 1 ? 's' : ''} (${f.hits.map(h => '#' + h.i).join(', ')}, best first, by ${f.how || 'keywords'}${f.how === 'meaning' && window.tablefolkEmbed?.rerank ? ' and re-ranked' : ''}; up to ${f.k} for ${f.kWhy}) went into its prompt`
      : `📖 ${g.id} looked in ${titles || 'its books'} (by ${f.how || 'keywords'}): nothing about that`;
    // (the log shows each line as a note on screen in dev mode; in play only with the setting on)
    const dev = !!window.TABLEFOLK_DEV, mute = window._tablefolkLogToastMuteUntil;
    if (!dev) window._tablefolkLogToastMuteUntil = performance.now() + 1000;
    try { window.tablefolk?.appendLog?.(text + ` — asked: "${f.q.slice(0, 80)}"`); } catch {} finally { if (!dev) window._tablefolkLogToastMuteUntil = mute; }
    if (!dev && showLookups()) window.tablefolkToast?.(text, { duration: 4500 });
    try { window.dispatchEvent(new CustomEvent('tablefolk-book-lookup', { detail: { agentId: g.id, text, query: f.q, how: f.how, ms: f.ms, k: f.k, kWhy: f.kWhy, found: f.hits.map(h => ({ book: h.book.title, passage: h.i, text: h.text, score: +h.score.toFixed(2), ce: h.ce })) } })); } catch {}
  }
  function wireToggle() {
    const box = document.getElementById('showLookups'); if (!box || box._wired) return; box._wired = true;
    box.checked = showLookups();
    box.addEventListener('change', () => { try { box.checked ? localStorage.setItem(SHOW, '1') : localStorage.removeItem(SHOW); } catch {} });
  }
  if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireToggle); else wireToggle(); }
  // a hand-written book without vectors: worked out once the model is ready (16 at a time)
  function fillVectors(b) {
    if (b.vec) return Promise.resolve();
    return b.filling ||= (async () => {
      try { const out = []; for (let i = 0; i < b.chunks.length; i += 16) { const v = await window.tablefolkEmbed.vectors(b.chunks.slice(i, i + 16).map(D)); if (!v) return; out.push(...v); } b.vec = out; }
      catch (e) { console.warn('[books] vectors', e); } finally { b.filling = null; }
    })();
  }
  // A world with readers gets the memory model, the books' vectors and the
  // re-ranker ready at the start, not on the first question (which then fell
  // back to keywords: "broke his arm" shares none with the comfrey passage).
  async function warm(gen, agents) {
    const E = window.tablefolkEmbed; if (!E) return;
    // smart memory switched off in Graphics (or the model failed): the books are
    // searched by keywords only; say so once, where the player can fix it
    const keywordsOnly = why => {
      const msg = `This world's books are searched by keywords only: ${why}. Questions in other words than the book's may find nothing.`;
      window.tablefolkDiag?.note?.('books', msg); console.warn('[books]', msg);
      if (!new URLSearchParams(location.search).has('art')) window.tablefolkToast?.(msg + (why.startsWith('smart') ? ' Turn it on in Settings → Graphics.' : ''), { duration: 9000 });
    };
    for (let i = 0; i < 40 && !window.TABLEFOLK_LINK_OPENED && !window.TABLEFOLK_SCENE_READY; i++) await new Promise(r => setTimeout(r, 500));
    if (!agents.some(a => reads(a)) || gen !== loads) return;
    if (E.state === 'off') { keywordsOnly('smart memory (the memory model) is off in Graphics'); return; }
    if (E.state !== 'ready') { await E.start?.(); }
    if (gen !== loads) return;
    if (E.state !== 'ready') { if (E.state === 'error') keywordsOnly('the memory model did not load on this device'); return; }
    for (const b of all()) await fillVectors(b);
    try { await E.rerank?.('warm up', ['the re-ranker']); } catch {}
    window.tablefolkDiag?.note?.('books', `ready: ${all().map(b => b.title + ' (' + b.chunks.length + ' passages)').join(', ')}`);
  }

  // ---- pictures: a file downscaled to a JPEG data URL (cover 256x360, spine 64x360) ----
  function image(file, w = 256, h = 360) {
    return new Promise((res, rej) => {
      const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); const s = Math.max(w / img.width, h / img.height); x.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s); URL.revokeObjectURL(img.src); res(c.toDataURL('image/jpeg', .82)); };
      img.onerror = () => rej(new Error('not an image')); img.src = URL.createObjectURL(file);
    });
  }

  // ---- the book in 3D: the catalogue book's size, with this book's cover, back and spine ----
  // Stands upright like the catalogue book (w: thickness along x, h tall, d deep); the
  // covers face +x and -x, the spine +z.
  function face(scene, name, w, h, draw) {
    const tex = new BABYLON.DynamicTexture(name, { width: Math.round(256 * Math.min(1, w / h) * 2) || 64, height: 512 }, scene, true);
    const ctx = tex.getContext(), W = tex.getSize().width, H = tex.getSize().height;
    draw(ctx, W, H, () => tex.update()); tex.update();
    const mat = new BABYLON.StandardMaterial(name + '_m', scene); mat.diffuseTexture = tex; mat.specularColor = new BABYLON.Color3(.06, .06, .06); mat.emissiveColor = new BABYLON.Color3(.3, .3, .3);   // the art still reads on the shaded side
    const p = BABYLON.MeshBuilder.CreatePlane(name, { width: w, height: h }, scene); p.material = mat; p.isPickable = false;
    return p;
  }
  function picture(ctx, W, H, src, done, fallback) {
    fallback();
    if (!src) return;
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => { const tall = img.height >= img.width, wantTall = H >= W; ctx.save(); if (tall !== wantTall && W !== H) { ctx.translate(W / 2, H / 2); ctx.rotate(-Math.PI / 2); ctx.drawImage(img, -H / 2, -W / 2, H, W); } else ctx.drawImage(img, 0, 0, W, H); ctx.restore(); done(); };
    img.src = src;
  }
  // Place a real 3D book neatly on a bookcase/bookshelf shelf (spine facing out into the room).
  function placeOnShelf(proxy, opts = {}) {
    if (typeof state === 'undefined' || !Array.isArray(state.props)) return false;
    const isShelf = m => { const t = meta(m)?.type; return t === 'bookcase' || t === 'bookshelf'; };
    const shelves = state.props.filter(m => m && !m.isDisposed?.() && isShelf(m));
    if (!shelves.length) return false;
    const px = proxy.position.x, pz = proxy.position.z;
    let target = null;
    if (typeof opts.shelf === 'number' && shelves[opts.shelf]) target = shelves[opts.shelf];
    else {
      let bestD = Infinity;
      for (const s of shelves) {
        const d = Math.hypot(s.position.x - px, s.position.z - pz);
        if (d < bestD) { bestD = d; target = s; }
      }
      if (!opts.on && bestD > 0.75) return false;
    }
    if (!target) return false;
    const tType = meta(target)?.type || 'bookcase';
    const shelfYs = tType === 'bookshelf' ? [0.805, 1.195, 0.415] : [1.275, 0.945, 0.615];
    const slot = (target._shelfBookCount || 0);
    target._shelfBookCount = slot + 1;
    const sy = shelfYs[Math.floor(slot / 5) % shelfYs.length];
    const sx = ((slot % 5) - 2) * 0.13;
    const sz = tType === 'bookshelf' ? 0.04 : 0.01;
    const ry = target.rotationQuaternion ? target.rotationQuaternion.toEulerAngles().y : (target.rotation?.y || 0);
    const cos = Math.cos(ry), sin = Math.sin(ry);
    const baseY = (state.terrainTopY ?? 0) + (typeof floorLiftAt === 'function' ? floorLiftAt(target.position.x, target.position.z) : 0);
    const h = (ITEM_CATALOG?.book?.[1]?.h || 0.3);
    proxy.position.set(target.position.x + sx * cos + sz * sin, baseY + sy + h / 2, target.position.z - sx * sin + sz * cos);
    proxy.rotationQuaternion = null;
    proxy.rotation.set(0, ry, 0);
    // Keep it resting cleanly on the shelf until picked up
    if (proxy.physicsBody?.setMotionType) {
      try { proxy.physicsBody.setMotionType(BABYLON.PhysicsMotionType.STATIC); } catch {}
    }
    const mm = meta(proxy);
    if (mm) mm.opts = { ...(mm.opts || {}), on: tType, ...(opts.shelf != null ? { shelf: opts.shelf } : {}) };
    return true;
  }
  function make(scene, x, z, opts = {}) {
    const b = books[opts.book] || byName(opts.name); if (!b || typeof makePropProxy !== 'function') return null;
    const base = ITEM_CATALOG?.book?.[1] || { w: .08, h: .3, d: .22 };
    const w = base.w * 1.4, h = base.h, d = base.d;
    const onShelf = opts.on === 'bookcase' || opts.on === 'bookshelf';
    const proxy = makePropProxy(scene, 'book', { ...base, w, type: 'book', x, z, ry: opts.ry || 0, static: onShelf, y: (state.terrainTopY ?? 0) + (typeof floorLiftAt === 'function' ? floorLiftAt(x, z) : 0) + h / 2 });
    const color = /^#[0-9a-f]{3,8}$/i.test(b.color || '') ? b.color : '#6b2d2d';
    const pages = BABYLON.MeshBuilder.CreateBox('book_pages', { width: w * .9, height: h * .96, depth: d * .97 }, scene);
    const pm = new BABYLON.StandardMaterial('book_pages_m', scene); pm.diffuseColor = new BABYLON.Color3(.93, .89, .78); pm.specularColor = new BABYLON.Color3(0, 0, 0); pages.material = pm; pages.parent = proxy; pages.position.z = -d * .015; pages.isPickable = false;
    const titleArt = (ctx, W, H, big) => { ctx.fillStyle = color; ctx.fillRect(0, 0, W, H); ctx.strokeStyle = 'rgba(230,200,120,.8)'; ctx.lineWidth = Math.max(2, W / 60); ctx.strokeRect(W * .06, H * .04, W * .88, H * .92); ctx.fillStyle = '#f0dca0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (big) { const words = b.title.split(/\s+/), lines = []; let l = ''; ctx.font = `bold ${Math.round(W / 9)}px Georgia, serif`; for (const wd of words) { if (ctx.measureText(l + ' ' + wd).width > W * .78 && l) { lines.push(l); l = wd; } else l = (l ? l + ' ' : '') + wd; } lines.push(l); lines.forEach((t, i) => ctx.fillText(t, W / 2, H * .3 + i * W / 7.5)); if (b.author) { ctx.font = `${Math.round(W / 14)}px Georgia, serif`; ctx.fillText(b.author, W / 2, H * .82); } }
      else { ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(Math.PI / 2); ctx.font = `bold ${Math.round(W * .45)}px Georgia, serif`; ctx.fillText(b.title.slice(0, 40), 0, 0, H * .9); ctx.restore(); } };
    const front = face(scene, 'book_cover', d, h, (ctx, W, H, done) => picture(ctx, W, H, b.cover, done, () => titleArt(ctx, W, H, true)));
    front.parent = proxy; front.rotation.y = -Math.PI / 2; front.position.x = w / 2 + .001;
    const back = face(scene, 'book_back', d, h, (ctx, W, H) => { ctx.fillStyle = color; ctx.fillRect(0, 0, W, H); });
    back.parent = proxy; back.rotation.y = Math.PI / 2; back.position.x = -w / 2 - .001;
    const spine = face(scene, 'book_spine', w, h, (ctx, W, H, done) => picture(ctx, W, H, b.spine, done, () => titleArt(ctx, W, H, false)));
    spine.parent = proxy; spine.rotation.y = Math.PI; spine.position.z = d / 2 + .001;
    const mm = meta(proxy); mm.opts = { ...(mm.opts || {}), book: b.id, name: b.title, ...(onShelf ? { on: opts.on } : {}), ...(opts.shelf != null ? { shelf: opts.shelf } : {}) }; mm.ownsMaterial = true;
    // Snap onto a bookcase now if already spawned, or on the next tick after all scenario objects spawn
    if (!placeOnShelf(proxy, opts) && onShelf) setTimeout(() => { if (!proxy.isDisposed?.()) placeOnShelf(proxy, opts); }, 0);
    return proxy;
  }

  window.tablefolkBooks = { load, all, byName, heldBy, cardLine, reads, prepare, cutoff, urgentLines, forHistory, historyNote, passagesFor, search, candidates, chunk, extract, encode, decode, embedDocs, unloadEmbedder: dropOwn, image, make, placeOnShelf, terms, DIM, MODEL, SUPPORTED_MODELS, get books() { return books; } };
})();
