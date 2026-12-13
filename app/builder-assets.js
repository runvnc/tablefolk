/* builder-assets.js -- 3D asset generation & Asset Pack management for /world.
 *
 * Pipelines:
 *   1. Sculta (in-browser WASM, /libs/sculta/sculta.wasm, 0 GPU, ~30 ms):
 *      - Live Sculta-Pipe evaluation -> watertight PBR .glb + quad/iso PNG previews
 *      - AI Prompt (+ optional concept image from tfPaint) -> Sculta-Pipe -> auto-fix loop
 *        The model gets the engine's own spec (engine.spec() + topics); a compile error
 *        goes back with its line, lint findings with the quad-view render; every round
 *        is in `transcript` (result.transcript / err.transcript), shown in the studio.
 *   2. Image -> 3D Server (local Hunyuan3D-2 / TRELLIS / custom GPU endpoint):
 *      - POST <url>/generate with { image: base64 } -> .glb bytes (or { glb_base64 })
 *   3. Blender (bpy) script generator:
 *      - Prompt (+ optional concept image) -> runnable Blender Python script exporting .glb
 *   4. Asset Pack Library (IndexedDB 'tablefolk_asset_packs'):
 *      - Save/load/delete reusable asset packs in this browser
 *      - Export/import standalone .pack.json files and raw .glb models
 *
 *   window.tfAssets = { evalSculta, generateWithSculta, generateBlenderScript,
 *                       generateFromImage3D, getImg3dConfig, setImg3dConfig,
 *                       library, exportPack, importGlbFile, slugId }
 */
(function () {
  const DB_NAME = 'tablefolk_asset_packs', STORE = 'packs';
  const IMG3D_KEY = 'tablefolk_img3d_endpoint';

  const SCULTA_SPEC = `Sculta-Pipe (Z-up, watertight, meters; --scene exports ALL named parts):
name = expr | op (multi-line |; _tmp local; math +-*/ sqrt sin cos tan pi).
Prims (at=(x,y,z), z0=Z, rot=(rx,ry,rz)):
  box(sx,sy,sz)  cyl(r,h,segs=24,axis=z)  cone(r0,r1,h)  sphere(r)  torus(R,r)  pipe(ro,ri,h)
  revolve([(r,z),...],segs=24)  extrude2d([(x,y),...],z0,z1)  loft([(z,[(x,y),...]),...])
  arc_tube(center=,rx=,rz=,start=-90,end=90,r=)  tube([(x,y,z),...],r=)
Ops:
  add(b,at=)  cut(b,at=)  intersect(b)  mirror(x|y|z)  array(n,step)  radial(n,r=,axis=z)
  shell(t,open_top=true)  subsurf(levels=1)  bevel(edges,w,segs=1) [vertical|top_rim|bottom_rim|outer_rim|sharp|all]
  move(x,y,z)  rot(rx,ry,rz)  scale(sx,sy,sz)  align(x|y|z,min|center|max,val)  on(base)  align_z0(z)
  mat(name,color=(r,g,b),metallic=0,roughness=0.5,emissive=(r,g,b))  smooth(angle=35)  flat()`;

  let scultaEngine = null, scultaLoading = null;
  async function getSculta() {
    if (scultaEngine) return scultaEngine;
    if (scultaLoading) return scultaLoading;
    scultaLoading = (async () => {
      const mod = await import('/libs/sculta/edge.mjs');
      const res = await fetch('/libs/sculta/sculta.wasm');
      if (!res.ok) throw new Error(`Failed to load sculta.wasm (HTTP ${res.status})`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      scultaEngine = await mod.loadSculta(bytes);
      return scultaEngine;
    })().catch(e => { scultaLoading = null; throw e; });
    return scultaLoading;
  }

  function bytesToDataUrl(bytes, mime) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return `data:${mime};base64,${btoa(bin)}`;
  }

  function slugId(s) {
    return String(s || 'prop').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'p_$1').slice(0, 30) || 'prop';
  }

  function parseBboxSize(obs) {
    // Sculta is Z-up; Tablefolk / Babylon is Y-up (w=x, d=y, h=z)
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const text = String(obs?.text || '');
    for (const m of text.matchAll(/bbox=\[([-\d.]+),([-\d.]+),([-\d.]+)\]\.\.\[([-\d.]+),([-\d.]+),([-\d.]+)\]/g)) {
      minX = Math.min(minX, +m[1]); minY = Math.min(minY, +m[2]); minZ = Math.min(minZ, +m[3]);
      maxX = Math.max(maxX, +m[4]); maxY = Math.max(maxY, +m[5]); maxZ = Math.max(maxZ, +m[6]);
    }
    if (!Number.isFinite(minX)) return [1, 1, 1];
    const clamp = v => Math.max(0.15, Math.min(8, Math.round(v * 100) / 100));
    return [clamp(maxX - minX), clamp(maxZ - minZ), clamp(maxY - minY)];
  }

  async function evalSculta(code, { strict = false } = {}) {
    code = String(code || '').trim();
    if (!code) throw new Error('Sculta script is empty');
    const engine = await getSculta();
    const ses = engine.createSession();
    try {
      const obs = ses.eval(code, { strict });
      if (obs.ok === false || obs.error) {
        throw new Error(obs.error || obs.text || 'Sculta evaluation failed');
      }
      const lint = ses.lint();
      const glbBytes = ses.exportSceneBytes('glb');
      const quadBytes = ses.exportScenePngBytes(512, 'quad');
      const isoBytes = ses.exportScenePngBytes(256, 'iso');
      const size = parseBboxSize(obs);
      return {
        glbDataUrl: bytesToDataUrl(glbBytes, 'model/gltf-binary'),
        quadDataUrl: bytesToDataUrl(quadBytes, 'image/png'),
        isoDataUrl: bytesToDataUrl(isoBytes, 'image/png'),
        glbBytes: glbBytes.length,
        obs,
        lint,
        size,
        ms: obs.elapsed_ms || 0,
      };
    } finally {
      try { ses.dispose(); } catch {}
    }
  }

  // ---- LLM helper (reuses tfOwnModel: Local server or OpenRouter) ----
  async function askLLM(messages, opts) { return (await askLLMFull(messages, opts)).content; }
  // the whole answer: content, finish_reason ('length' = it ran out of tokens), reasoning, model
  async function askLLMFull(messages, { maxTokens = 2400 } = {}) {
    const own = window.tfOwnModel?.get?.();
    if (!own || !own.baseURL || !own.model) {
      throw new Error('Configure a Local server or OpenRouter model at the top of /world first.');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (own.apiKey) headers.Authorization = `Bearer ${own.apiKey}`;
    if (own.provider === 'openrouter') {
      headers['HTTP-Referer'] = location.origin;
      headers['X-Title'] = 'Tablefolk';
    }
    const url = own.baseURL.replace(/\/+$/, '') + '/chat/completions';
    const send = async (msgs) => {
      const r = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: own.model, messages: msgs, temperature: 0.4, max_tokens: maxTokens }),
      });
      const txt = await r.text();
      let d = null; try { d = JSON.parse(txt); } catch {}
      if (!r.ok) {
        const msg = d?.error?.message || d?.message || txt.slice(0, 200) || `HTTP ${r.status}`;
        const err = new Error(`LLM error (${r.status}): ${msg}`);
        err.status = r.status;
        throw err;
      }
      const ch = d?.choices?.[0] || {};
      return { content: ch.message?.content || '', finish: ch.finish_reason || '', reasoning: ch.message?.reasoning || ch.message?.reasoning_content || '', model: d?.model || own.model };
    };
    try {
      return await send(messages);
    } catch (e) {
      // If the model rejects multimodal image_url parts, automatically retry text-only
      const hasImg = messages.some(m => Array.isArray(m.content));
      if (hasImg && (e.status === 400 || e.status === 422 || /image|vision|multimodal|content/i.test(e.message))) {
        const textOnly = messages.map(m => Array.isArray(m.content)
          ? { ...m, content: m.content.filter(p => p.type === 'text').map(p => p.text).join('\n') }
          : m);
        return await send(textOnly);
      }
      throw e;
    }
  }

  function extractCode(text) {
    const m = String(text || '').match(/```(?:sculta|python|py|pipe)?\s*\n([\s\S]*?)```/i);
    return (m ? m[1] : String(text || '')).trim();
  }

  // Sculta's own spec, from the engine (getSpec plus the topics a prop uses), so the model
  // gets every op the WASM build has; SCULTA_SPEC is the fallback
  let scultaSpecText = '';
  async function scultaSpec() {
    if (scultaSpecText) return scultaSpecText;
    try {
      const eng = await getSculta();
      const main = eng.spec(), topics = ['curves', 'deform', 'scene'].map(t => { try { return eng.specTopic(t); } catch { return ''; } }).filter(Boolean);
      scultaSpecText = [typeof main === 'string' ? main : JSON.stringify(main), ...topics].join('\n\n')
        .replace(/ pass --scene \(CLI\) or scene=true \(MCP\) to export\/render ALL parts\)/, ' every named part is exported)')
        .replace(/\n- Pass `scene: true`[^\n]*/g, '');
    } catch { scultaSpecText = SCULTA_SPEC; }
    return scultaSpecText;
  }
  const lintFindings = lint => (lint?.findings || lint?.issues || lint?.warnings || []).map(w => typeof w === 'string' ? w : (w.message || w.text || JSON.stringify(w)));
  // "line 3: ..." -> the error, with that line of the code under it
  function errWithLine(msg, code) {
    const n = +(/^line (\d+):/.exec(msg) || [])[1];
    const line = n ? String(code).split('\n')[n - 1] : '';
    return line ? `${msg}\n  line ${n} is: ${line.trim().slice(0, 240)}` : msg;
  }

  // The model writes Sculta-Pipe; each round is compiled; an error (with its line), or
  // lint findings with the quad-view render, go back to it. Every round is kept in
  // `transcript` (on the result, or on the error as err.transcript) for the studio to show:
  //   [{ role: 'system'|'user'|'assistant'|'sculta', text, image?, code?, ok?, finish?, ms? }]
  async function generateWithSculta({ prompt, conceptImage = null, onStatus = () => {}, onTranscript = () => {}, rounds = 3 } = {}) {
    prompt = String(prompt || '').trim();
    if (!prompt) throw new Error('Describe the 3D prop to generate first.');
    const sys = `You are a 3D game prop modeler writing Sculta-Pipe code for a tabletop RPG (1 square = 1 meter).
${await scultaSpec()}
Rules:
- Keep total footprint realistic (typically 0.4m to 1.8m wide, resting cleanly at z=0 via align_z0(0) and on(...)).
- Give every named part a rich PBR material with mat("name", color=(r,g,b), metallic=..., roughness=...).
- Use bevel(), revolve(), loft(), torus(), cyl(), box(), cut(), and add() to build recognizable, detailed multi-part props (5 to 18 named parts).
- Avoid unintended interpenetration; use on(base) to stack parts cleanly or add()/cut() for booleans.
- Use only the prims and ops listed above, with the argument names shown.
- Reply with ONLY a single fenced code block containing valid Sculta-Pipe code.`;
    const userText = conceptImage
      ? `Build this 3D prop in Sculta-Pipe, matching the silhouette and colors of the concept image: ${prompt}`
      : `Build this 3D prop in Sculta-Pipe: ${prompt}`;
    const userContent = conceptImage ? [{ type: 'text', text: userText }, { type: 'image_url', image_url: { url: conceptImage } }] : userText;
    const msgs = [{ role: 'system', content: sys }, { role: 'user', content: userContent }];
    const transcript = [{ role: 'system', text: sys }, { role: 'user', text: userText, ...(conceptImage ? { image: conceptImage } : {}) }];
    const note = t => { transcript.push(t); try { onTranscript(transcript); } catch {} };
    const tell = (text, image) => { msgs.push({ role: 'user', content: image ? [{ type: 'text', text }, { type: 'image_url', image_url: { url: image } }] : text }); note({ role: 'user', text, ...(image ? { image } : {}) }); };
    const fail = m => { const e = new Error(m); e.transcript = transcript; return e; };

    let code = '', result = null, lastErr = '', good = null;   // good: the last round that compiled
    // a later round that breaks keeps the model that compiled, with a note
    const keep = () => { note({ role: 'sculta', ok: true, text: 'kept the model from the last round that compiled' }); return { ...good, transcript }; };
    for (let round = 1; round <= rounds; round++) {
      onStatus(round === 1 ? 'asking LLM for Sculta-Pipe model…' : `refining Sculta model (pass ${round}/${rounds})…`);
      const t0 = performance.now();
      let ans;
      try { ans = await askLLMFull(msgs, { maxTokens: 8000 }); } catch (e) { note({ role: 'error', text: e.message }); throw fail(e.message); }
      const hasFence = /```/.test(ans.content);
      code = extractCode(ans.content);
      note({ role: 'assistant', text: ans.content, code, finish: ans.finish, model: ans.model, ms: Math.round(performance.now() - t0), ...(ans.reasoning ? { reasoning: String(ans.reasoning).slice(-4000) } : {}) });
      msgs.push({ role: 'assistant', content: ans.content || '(empty reply)' });
      // nothing to compile: say why, not "the script is empty"
      if (!code || (!hasFence && !/=/.test(code))) {
        lastErr = !ans.content.trim()
          ? (ans.finish === 'length' ? 'the reply was empty: the model used all its tokens (on thinking?) before writing code' : 'the reply was empty')
          : 'the reply had no Sculta-Pipe code block';
        note({ role: 'sculta', ok: false, text: lastErr });
        if (round === rounds) { if (good) return keep(); throw fail(`Sculta generation failed after ${rounds} tries: ${lastErr}`); }
        tell(`Your reply had no code to compile (${lastErr}). Reply with ONLY one fenced \`\`\`sculta code block holding the full Sculta-Pipe program, without long reasoning.`);
        continue;
      }
      onStatus(`compiling Sculta WASM (pass ${round}/${rounds})…`);
      try {
        result = await evalSculta(code, { strict: false });
      } catch (e) {
        lastErr = errWithLine(e.message, code);
        note({ role: 'sculta', ok: false, text: lastErr });
        if (round === rounds) { if (good) return keep(); throw fail(`Sculta compile failed after ${rounds} tries: ${lastErr}`); }
        tell(`Sculta error:\n${lastErr}\nFix it and return the full corrected Sculta-Pipe code block only.`);
        continue;
      }
      good = { code, ...result };
      const warns = lintFindings(result.lint);
      note({ role: 'sculta', ok: true, text: `compiled in ${result.ms} ms` + (warns.length ? `; lint: ${warns.length} finding(s)\n${warns.slice(0, 6).join('\n')}` : '; lint clean') + '\n' + String(result.obs?.text || '').slice(0, 1500), image: result.quadDataUrl });
      if (round < rounds && warns.length) {
        // one look at the quad-view render to fix what lint found
        tell(`Compiled OK (${result.ms} ms), but lint reported:\n${warns.slice(0, 6).join('\n')}\nLook at the quad-view render and fix any floating/intersecting parts or improve silhouette/detail. Reply with the full updated Sculta-Pipe code block only.`, result.quadDataUrl);
        continue;
      }
      return { code, ...result, transcript };
    }
    if (result) return { code, ...result, transcript };
    throw fail(`Sculta generation failed after ${rounds} tries: ${lastErr}`);
  }

  async function generateBlenderScript({ prompt, conceptImage = null, onStatus = () => {} } = {}) {
    prompt = String(prompt || '').trim();
    if (!prompt) throw new Error('Describe the 3D prop first.');
    onStatus('asking LLM for Blender (bpy) script…');
    const sys = `You write clean, self-contained Blender 4.x Python (bpy) scripts that generate a game-ready 3D prop centered at (0,0,0) resting on z=0 (1 unit = 1 meter), with Principled BSDF materials, smooth shading where appropriate, and export it to "prop.glb" via bpy.ops.export_scene.gltf(filepath="prop.glb", export_format="GLB").
Start by clearing the default scene. Reply with ONLY a single Python code block.`;
    const userContent = conceptImage
      ? [
          { type: 'text', text: `Write a Blender bpy script to model this prop matching the concept image: ${prompt}` },
          { type: 'image_url', image_url: { url: conceptImage } },
        ]
      : `Write a Blender bpy script to model this prop: ${prompt}`;
    const reply = await askLLM([{ role: 'system', content: sys }, { role: 'user', content: userContent }], { maxTokens: 3200 });
    return extractCode(reply);
  }

  // ---- Local / Remote Image -> 3D Server (Hunyuan3D-2 / TRELLIS / custom API) ----
  function getImg3dConfig() {
    try {
      const c = JSON.parse(localStorage.getItem(IMG3D_KEY) || '{}') || {};
      return { baseURL: String(c.baseURL || 'http://127.0.0.1:8082').trim().replace(/\/+$/, ''), apiKey: String(c.apiKey || '').trim() };
    } catch { return { baseURL: 'http://127.0.0.1:8082', apiKey: '' }; }
  }
  function setImg3dConfig(patch = {}) {
    const next = { ...getImg3dConfig(), ...patch };
    next.baseURL = String(next.baseURL || '').trim().replace(/\/+$/, '');
    try { localStorage.setItem(IMG3D_KEY, JSON.stringify(next)); } catch {}
    return next;
  }
  async function generateFromImage3D({ imageDataUrl, baseURL, apiKey, onStatus = () => {} } = {}) {
    if (!imageDataUrl) throw new Error('Generate or upload a concept image first.');
    const cfg = getImg3dConfig();
    const url = (baseURL || cfg.baseURL).replace(/\/+$/, '');
    if (!url) throw new Error('Set an Image-to-3D server URL first (e.g. Hunyuan3D-2 api_server.py on http://127.0.0.1:8082).');
    const endpoint = /\/generate$/i.test(url) ? url : url + '/generate';
    const b64 = imageDataUrl.includes(',') ? imageDataUrl.split(',')[1] : imageDataUrl;
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey || cfg.apiKey) headers.Authorization = `Bearer ${apiKey || cfg.apiKey}`;
    onStatus(`sending concept image to ${endpoint}…`);
    let r;
    try {
      r = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ image: b64, type: 'glb', texture: true }) });
    } catch (e) {
      throw new Error(`Could not reach Image-to-3D server at ${endpoint}. Check that it is running and allows CORS from ${location.origin}.`);
    }
    if (!r.ok) {
      const txt = await r.text().catch(() => '');
      throw new Error(`Image-to-3D server error (${r.status}): ${txt.slice(0, 200)}`);
    }
    const ct = r.headers.get('content-type') || '';
    let glbBytes;
    if (/json/i.test(ct)) {
      const d = await r.json();
      const raw = d.glb_base64 || d.glb || d.model || '';
      if (!raw) throw new Error('Image-to-3D server JSON response missing glb_base64.');
      const clean = raw.includes(',') ? raw.split(',')[1] : raw;
      const bin = atob(clean);
      glbBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) glbBytes[i] = bin.charCodeAt(i);
    } else {
      glbBytes = new Uint8Array(await r.arrayBuffer());
    }
    if (glbBytes.length < 16) throw new Error('Image-to-3D server returned an empty model.');
    return {
      glbDataUrl: bytesToDataUrl(glbBytes, 'model/gltf-binary'),
      glbBytes: glbBytes.length,
      isoDataUrl: imageDataUrl,
      quadDataUrl: imageDataUrl,
      size: [1, 1, 1],
    };
  }

  // ---- IndexedDB Asset Pack Library ----
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  const library = {
    async list() {
      try {
        const db = await openDB();
        return await new Promise((res, rej) => {
          const tx = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
          tx.onsuccess = () => res((tx.result || []).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)));
          tx.onerror = () => rej(tx.error);
        });
      } catch { return []; }
    },
    async save(pack) {
      const db = await openDB();
      const rec = { ...pack, savedAt: Date.now() };
      return await new Promise((res, rej) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(rec);
        tx.oncomplete = () => res(rec);
        tx.onerror = () => rej(tx.error);
      });
    },
    async remove(id) {
      const db = await openDB();
      return await new Promise((res, rej) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => res(true);
        tx.onerror = () => rej(tx.error);
      });
    },
  };

  function exportPack(pack) {
    const clean = {
      id: pack.id || 'custom_pack',
      name: pack.name || pack.id || 'Custom Pack',
      description: pack.description || '',
      version: pack.version || '1.0.0',
      items: pack.items || {},
    };
    const blob = new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${slugId(clean.id)}.pack.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function importGlbFile(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    return {
      id: slugId(file.name.replace(/\.(glb|gltf)$/i, '')),
      glbDataUrl: bytesToDataUrl(buf, 'model/gltf-binary'),
      glbBytes: buf.length,
    };
  }

  window.tfAssets = {
    evalSculta,
    generateWithSculta,
    generateBlenderScript,
    generateFromImage3D,
    getImg3dConfig,
    setImg3dConfig,
    library,
    exportPack,
    importGlbFile,
    slugId,
  };
})();
