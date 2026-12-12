/* builder-assets.js -- 3D asset generation & Asset Pack management for /world.
 *
 * Pipelines:
 *   1. Sculta (in-browser WASM, /libs/sculta/sculta.wasm, 0 GPU, ~30 ms):
 *      - Live Sculta-Pipe evaluation -> watertight PBR .glb + quad/iso PNG previews
 *      - AI Prompt (+ optional concept image from tfPaint) -> Sculta-Pipe -> auto-fix loop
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
  async function askLLM(messages, { maxTokens = 2400 } = {}) {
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
      return d?.choices?.[0]?.message?.content || '';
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

  async function generateWithSculta({ prompt, conceptImage = null, onStatus = () => {} } = {}) {
    prompt = String(prompt || '').trim();
    if (!prompt) throw new Error('Describe the 3D prop to generate first.');
    const sys = `You are a 3D game prop modeler writing Sculta-Pipe code for a tabletop RPG (1 square = 1 meter).
${SCULTA_SPEC}
Rules:
- Keep total footprint realistic (typically 0.4m to 1.8m wide, resting cleanly at z=0 via align_z0(0) and on(...)).
- Give every named part a rich PBR material with mat("name", color=(r,g,b), metallic=..., roughness=...).
- Use bevel(), revolve(), loft(), torus(), cyl(), box(), cut(), and add() to build recognizable, detailed multi-part props (5 to 18 named parts).
- Avoid unintended interpenetration; use on(base) to stack parts cleanly or add()/cut() for booleans.
- Reply with ONLY a single fenced code block containing valid Sculta-Pipe code.`;
    const userContent = conceptImage
      ? [
          { type: 'text', text: `Build this 3D prop in Sculta-Pipe, matching the silhouette and colors of the concept image: ${prompt}` },
          { type: 'image_url', image_url: { url: conceptImage } },
        ]
      : `Build this 3D prop in Sculta-Pipe: ${prompt}`;
    const msgs = [{ role: 'system', content: sys }, { role: 'user', content: userContent }];

    let code = '', result = null, lastErr = '';
    for (let round = 1; round <= 3; round++) {
      onStatus(round === 1 ? 'asking LLM for Sculta-Pipe model…' : `refining Sculta model (pass ${round}/3)…`);
      const reply = await askLLM(msgs);
      code = extractCode(reply);
      msgs.push({ role: 'assistant', content: '```sculta\n' + code + '\n```' });
      onStatus(`compiling Sculta WASM (pass ${round}/3)…`);
      try {
        result = await evalSculta(code, { strict: false });
        const warns = (result.lint?.issues || result.lint?.warnings || []).map(w => typeof w === 'string' ? w : (w.message || JSON.stringify(w)));
        if (round === 1 && warns.length > 0) {
          // Give the model one chance to fix geometry/lint warnings using the quad-view preview
          msgs.push({
            role: 'user',
            content: [
              { type: 'text', text: `Compiled OK (${result.ms} ms), but lint reported:\n${warns.slice(0, 6).join('\n')}\nLook at the quad-view render and fix any floating/intersecting parts or improve silhouette/detail. Reply with the full updated Sculta-Pipe code block only.` },
              { type: 'image_url', image_url: { url: result.quadDataUrl } },
            ],
          });
          continue;
        }
        return { code, ...result };
      } catch (e) {
        lastErr = e.message;
        if (round === 3) throw new Error(`Sculta compile failed after 3 tries: ${lastErr}`);
        msgs.push({ role: 'user', content: `Sculta error:\n${lastErr}\nFix the syntax/operation and return the full corrected Sculta-Pipe code block only.` });
      }
    }
    return { code, ...result };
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
