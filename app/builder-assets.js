/* builder-assets.js -- 3D asset generation & Asset Pack management for /world.
 *
 * Pipelines:
 *   1. Sculta (in-browser WASM, /libs/sculta/sculta.wasm, 0 GPU, ~30 ms):
 *      - Live Sculta-Pipe evaluation -> watertight PBR .glb + quad/iso PNG previews
 *      - AI Prompt (+ optional concept image from tfPaint) -> Sculta-Pipe -> auto-fix loop
 *        The model gets the engine's own spec (engine.spec() + topics); a compile error
 *        goes back with its line, lint findings with the quad-view render; every round
 *        is in `transcript` (result.transcript / err.transcript), shown in the studio.
 *      - Paint textures: unwrap() every part, a texture prompt per material from the model,
 *        tfPaint paints it (made seamless), the JPEGs go into the GLB (paintScultaTextures)
 *   2. Image -> 3D Server (local Hunyuan3D-2 / TRELLIS / custom GPU endpoint):
 *      - POST <url>/generate with { image: base64 } -> .glb bytes (or { glb_base64 })
 *   3. Blender (bpy) script generator:
 *      - Prompt (+ optional concept image) -> runnable Blender Python script exporting .glb
 *   4. Asset Pack Library (IndexedDB 'tablefolk_asset_packs'):
 *      - Save/load/delete reusable asset packs in this browser
 *      - Export/import standalone .pack.json files and raw .glb models
 *
 *   window.tfAssets = { evalSculta, generateWithSculta, paintScultaTextures, generateBlenderScript,
 *                       addPropToScenario, runMakeProp, tileFromGlb (a prop's 2D map tile),
 *                       libraryAvailable, saveToLibrary (into the game's own pack: server/library.js), MAKE_PROP_TOOL (the world agent's make_prop),
 *                       generateFromImage3D, getImg3dConfig, setImg3dConfig,
 *                       library, exportPack, importGlbFile, slugId,
 *                       characters from a .glb (bodies.js): importCharacterFile, glbInfo, guessClips,
 *                       addBodyToScenario, removeBodyFromScenario, worldBodies, libraryBodies, saveBodyToLibrary }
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
  // effort: thinking effort ('low' | 'medium' | 'high' | 'none'; '' sends nothing): OpenRouter
  // gets reasoning.effort, other OpenAI-style servers reasoning_effort. A server that refuses
  // the token limit or the effort is asked again without them.
  const llmLimits = {};
  // onDelta({ content, reasoning, kind: 'thinking'|'writing' }) streams the answer (SSE) as it
  // comes; a server that answers with plain JSON instead is read whole
  // thinkCap (characters): a streamed answer whose thinking passes it before any reply is
  // cut off and asked once more with thinking off (a model that ignores "low" thought 27k
  // tokens and ran out); the token limit is the model's own (tfOwnModel.modelInfo: its
  // maximum output and what its context leaves after the prompt), at most maxTokens
  const promptTok = msgs => msgs.reduce((n, m) => n + (Array.isArray(m.content) ? m.content.reduce((k, p) => k + (p.type === 'image_url' ? 1100 : String(p.text || '').length / 3.5), 0) : String(m.content || '').length / 3.5), 0);
  async function askLLMFull(messages, { maxTokens = 2400, signal, effort = '', onDelta = null, thinkCap = 0 } = {}) {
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
    const lim = (llmLimits[own.model] ||= {});   // what this model refused before, for this page's life
    let info = null; try { info = await window.tfOwnModel?.modelInfo?.(own); } catch {}
    const room = info?.context ? Math.max(2048, info.context - Math.ceil(promptTok(messages)) - 512) : Infinity;
    let mt = Math.min(maxTokens, lim.mt || Infinity, info?.maxOutput || Infinity, room), eff = lim.noEffort ? '' : effort;
    let capped = false;
    const send = async (msgs) => {
      const body = { model: own.model, messages: msgs, temperature: 0.4, max_tokens: mt, ...(onDelta ? { stream: true } : {}) };
      if (eff) { if (own.provider === 'openrouter') body.reasoning = eff === 'none' ? { enabled: false } : { effort: eff }; else body.reasoning_effort = eff; }
      const ctl = new AbortController(), onAbort = () => ctl.abort();
      if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', onAbort, { once: true }); }
      let r;
      try { r = await fetch(url, { method: 'POST', headers, signal: ctl.signal, body: JSON.stringify(body) }); }
      catch (e) { signal?.removeEventListener?.('abort', onAbort); throw e; }
      if (r.ok && onDelta && /event-stream/i.test(r.headers.get('content-type') || '')) {
        const rd = r.body.getReader(), dec = new TextDecoder();
        let buf = '', content = '', reasoning = '', finish = '', model = own.model;
        for (;;) {
          const { value, done } = await rd.read(); if (done) break;
          buf += dec.decode(value, { stream: true });
          let nl;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
            if (!line.startsWith('data:')) continue;   // ": OPENROUTER PROCESSING" and the like
            const data = line.slice(5).trim(); if (data === '[DONE]') continue;
            let j; try { j = JSON.parse(data); } catch { continue; }
            if (j.error) { const err = new Error(`LLM error: ${j.error.message || JSON.stringify(j.error)}`); err.status = j.error.code || 500; throw err; }
            const ch = j.choices?.[0] || {}, dl = ch.delta || {};
            if (j.model) model = j.model;
            if (ch.finish_reason) finish = ch.finish_reason;
            const rs = dl.reasoning || dl.reasoning_content || '';
            if (rs) {
              reasoning += rs; onDelta({ content, reasoning, kind: 'thinking' });
              if (thinkCap && !content && reasoning.length > thinkCap) { try { ctl.abort(); } catch {} signal?.removeEventListener?.('abort', onAbort); return { content: '', finish: 'thinking-cap', reasoning, model }; }
            }
            if (dl.content) { content += dl.content; onDelta({ content, reasoning, kind: 'writing' }); }
          }
        }
        signal?.removeEventListener?.('abort', onAbort);
        return { content, finish, reasoning, model };
      }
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
    const sendAdapting = async msgs => {
      for (let i = 0; ; i++) {
        try { return await send(msgs); } catch (e) {
          if (i > 2 || !(e.status === 400 || e.status === 422)) throw e;
          if (mt > 8000 && /max_tokens|max tokens|maximum|context|too (large|long|many)|exceed/i.test(e.message)) { mt = lim.mt = 8000; continue; }
          if (eff && /reason|effort|think/i.test(e.message)) { eff = ''; lim.noEffort = true; continue; }
          throw e;
        }
      }
    };
    const once = async msgs => {
      let a = await sendAdapting(msgs);
      if (a.finish === 'thinking-cap' && !signal?.aborted) {
        // thought past the cap: the same request with thinking off (a model that cannot turn it off
        // thinks again and is cut off again: the caller is told)
        onDelta?.({ content: '', reasoning: a.reasoning, kind: 'thinking', capped: true });
        const kept = a.reasoning; eff = 'none'; capped = true;
        const b = await sendAdapting(msgs);
        a = { ...b, reasoning: (kept.slice(-1500) + (b.reasoning ? '\n[thinking off]\n' + b.reasoning : '')), capped: true };
      }
      return { ...a, maxTokens: mt, ...(capped ? { capped: true } : {}) };
    };
    try {
      return await once(messages);
    } catch (e) {
      // If the model rejects multimodal image_url parts, automatically retry text-only
      const hasImg = messages.some(m => Array.isArray(m.content));
      if (hasImg && (e.status === 400 || e.status === 422 || /image|vision|multimodal|content/i.test(e.message))) {
        const textOnly = messages.map(m => Array.isArray(m.content)
          ? { ...m, content: m.content.filter(p => p.type === 'text').map(p => p.text).join('\n') }
          : m);
        return await once(textOnly);
      }
      throw e;
    }
  }

  // the code in a reply: the last fenced block whatever its label (```sculta-pipe too), and
  // `//` comments turned into Sculta's `#` (models write them; Sculta stops at the '/')
  function extractCode(text) {
    const blocks = [...String(text || '').matchAll(/```[\w+-]*[^\n]*\n([\s\S]*?)```/g)].map(m => m[1]);
    const code = blocks.length ? blocks.reduce((a, b) => (b.length >= a.length * 0.5 ? b : a)) : String(text || '');
    return code.split('\n').map(l => l.replace(/^(\s*)\/\/+/, '$1#').replace(/(\s)\/\/(?!.*["']).*$/, '$1')).join('\n').trim();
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

  // A program as statements: one starts at a line `name = ...` (or `def name(`) at the
  // start of the line; comments, `| op` lines and other continuation lines belong to it
  function statements(code) {
    const out = []; let cur = { name: '', lines: [] };
    for (const line of String(code).split('\n')) {
      const m = /^([A-Za-z_]\w*)\s*=(?!=)/.exec(line) || /^def\s+([A-Za-z_]\w*)\s*\(/.exec(line);
      if (m || /^del\s*\(/.test(line)) { if (cur.lines.length) out.push(cur); cur = { name: m ? m[1] : '', lines: [line] }; }   // del(...): its own, added at the end
      else cur.lines.push(line);
    }
    if (cur.lines.length) out.push(cur);
    return out;
  }
  // An edit to the program: each statement in `patch` replaces the one of the same name
  // where it stands, new ones go at the end (del("x") too); `# all` first replaces it whole
  function mergeProgram(base, patch) {
    if (!String(base).trim() || /^\s*#\s*all\b/i.test(patch)) return String(patch).replace(/^\s*#\s*all\b[^\n]*\n?/i, '').trim();
    const b = statements(base), done = new Set();
    for (const st of statements(patch)) {
      if (!st.name) { if (st.lines.some(l => l.trim() && !/^\s*#/.test(l))) b.push(st); continue; }
      const i = b.findIndex(x => x.name === st.name);
      if (i >= 0 && !done.has(st.name)) { b[i] = st; done.add(st.name); } else b.push(st);
    }
    return b.map(x => x.lines.join('\n').replace(/\s+$/, '')).join('\n').trim();
  }

  // Checks of our own on a compiled scene (lint does not see these): where it rests, its
  // size, parts that touch nothing, the parts lint flags, grouped
  function sceneChecks(obs, lint) {
    const P = Object.entries(obs?.parts || {}).filter(([, p]) => p.bbox_min && p.bbox_max);
    if (!P.length) return { lines: ['no parts were exported (every part is named with _?)'], bad: true };
    const lo = [0, 1, 2].map(k => Math.min(...P.map(([, p]) => p.bbox_min[k]))), hi = [0, 1, 2].map(k => Math.max(...P.map(([, p]) => p.bbox_max[k])));
    const size = hi.map((v, k) => v - lo[k]), f = v => v.toFixed(2);
    const lines = [`whole prop: ${f(size[0])} x ${f(size[1])} x ${f(size[2])} m (x, y, z), from z=${f(lo[2])} to z=${f(hi[2])}`];
    let bad = false;
    if (Math.abs(lo[2]) > 0.01) { lines.push(`it does not rest on the ground: its lowest point is z=${f(lo[2])} (should be 0)`); bad = true; }
    // a part whose box is more than 1 cm from every other part's box is floating
    const gap = (a, b) => Math.hypot(...[0, 1, 2].map(k => Math.max(0, a.bbox_min[k] - b.bbox_max[k], b.bbox_min[k] - a.bbox_max[k])));
    if (P.length > 1) for (const [n, p] of P) {
      const near = Math.min(...P.filter(([m]) => m !== n).map(([, q]) => gap(p, q)));
      if (near > 0.01 && p.bbox_min[2] > 0.01) { lines.push(`"${n}" touches no other part (${f(near)} m away) and is not on the ground: it floats`); bad = true; }
    }
    const fs = lint?.findings || [];
    const shells = fs.filter(x => x.code === 'FLOATING_SHELL'), inter = fs.filter(x => x.code === 'PART_INTERSECTION'), other = fs.filter(x => x.code !== 'FLOATING_SHELL' && x.code !== 'PART_INTERSECTION');
    if (shells.length) lines.push(`separate pieces inside one part (fine for a set of rivets or studs, not for one object): ${shells.map(x => x.part + ' (' + (/\d+/.exec(x.message) || ['?'])[0] + ')').join(', ')}`);
    if (inter.length) lines.push(`parts that overlap (fine where one is set into another, e.g. a boss on a face): ${inter.map(x => x.part).join(', ')}`);
    for (const x of other.slice(0, 6)) lines.push(`${x.part ? x.part + ': ' : ''}${x.message}`);
    return { lines, bad };
  }

  // The modelling agent. Each turn the model either sends the whole program in a fenced
  // block (it is compiled, and the render of four views, the parts' sizes and our checks
  // go back), asks for a spec topic (SPEC <topic>), or says DONE. It runs until DONE, the
  // round limit (`rounds`), or `signal` (the studio's Stop); the last program that
  // compiled is the result. Every turn is kept in `transcript` (result.transcript /
  // err.transcript) for the studio to show:
  //   [{ role: 'system'|'user'|'assistant'|'sculta'|'error', text, image?, code?, ok?, finish?, ms? }]
  async function generateWithSculta({ prompt, conceptImage = null, onStatus = () => {}, onTranscript = () => {}, rounds = 10, signal, startCode = '', effort = 'low', onProgress = () => {} } = {}) {
    // onProgress({ round, rounds, phase: 'asking'|'thinking'|'writing'|'compiling'|'compiled'|'error', chars, thought, tail, frac })
    const prog = (round, phase, x = {}) => { try { onProgress({ round, rounds, phase, ...x }); } catch {} };
    prompt = String(prompt || '').trim();
    if (!prompt) throw new Error('Describe the 3D prop to generate first.');
    const sys = `You are a 3D game prop modeler writing Sculta-Pipe code for a tabletop RPG (1 square = 1 meter). You work in turns: write the program, see it compiled and rendered, fix and improve it, and say when it is done.

${await scultaSpec()}

How to write it:
- Comments start with # (never //).
- Z is up; the finished prop stands on the ground at z=0 in the pose it has in the game: a shield or a sign stands upright (its face in the x-z plane), a table stands on its legs.
- Place every part in that final pose with move()/at= and the numbers you compute. Do NOT build lying down and then rot() each part and align_z0() each part: every part then lands at its own height and the prop falls apart. If you must rotate, rotate all parts by the same rot() about the same origin and do not re-align them one by one.
- align_z0(z) puts a part's own lowest point at z: use it only for parts that stand on the ground or on a known height.
- Parts that belong together must touch or sink in slightly (1-3 mm): nothing floats.
- Repeated small pieces (rivets, studs, nails) can be one part made with radial() or array(), or inst().
- Give every named part a PBR material: mat("name", color=(r,g,b), metallic=..., roughness=...). Use the same material name for the same stuff (all the iron is "iron").
- Use bevel(), revolve(), loft(), torus(), cyl(), box(), cut() and add() to build a recognizable, detailed prop of 5 to 18 named parts; helpers start with _ and are not exported.
- Realistic size: most props are 0.4 m to 1.8 m across.
- Use only the prims and ops listed above, with the argument names shown.

Each turn reply with exactly one of these (think briefly; keep replies short):
- DONE  (just that word) when the last render shows the prop as asked, resting on the ground, with nothing floating or misplaced. Do not send the program again to finish.
- A fenced code block (\`\`\`sculta ... \`\`\`) with what to change. The first time, the whole program. After that send ONLY the statements that change: a statement \`name = ...\` replaces the statement of that name where it stands (write the whole statement, all its | lines), a new name is added at the end, del("name") removes a part; start the block with "# all" to replace the whole program. At most two short lines before the block saying what you change. It is compiled; you get back the errors, or a render of four views (front, side, top, 3D), each part's size and position, and checks.
- SPEC <topic> to read more about one of: deform, curves, uv, remesh, scene.`;
    const userText = (conceptImage ? `Build this 3D prop in Sculta-Pipe, matching the silhouette and colors of the concept image: ${prompt}` : `Build this 3D prop in Sculta-Pipe: ${prompt}`)
      + (startCode ? `\n\nStart from this program (improve it):\n\`\`\`sculta\n${startCode}\n\`\`\`` : '');
    const userContent = conceptImage ? [{ type: 'text', text: userText }, { type: 'image_url', image_url: { url: conceptImage } }] : userText;
    const msgs = [{ role: 'system', content: sys }, { role: 'user', content: userContent }];
    const transcript = [{ role: 'system', text: sys }, { role: 'user', text: userText, ...(conceptImage ? { image: conceptImage } : {}) }];
    const note = t => { transcript.push(t); try { onTranscript(transcript); } catch {} };
    const tell = (text, image) => { msgs.push({ role: 'user', content: image ? [{ type: 'text', text }, { type: 'image_url', image_url: { url: image } }] : text }); note({ role: 'user', text, ...(image ? { image } : {}) }); };
    const fail = m => { const e = new Error(m); e.transcript = transcript; return e; };
    // older turns' renders are dropped from what is sent (the model sees the newest only)
    const trimImages = () => { let seen = false; for (let k = msgs.length - 1; k > 1; k--) { const c = msgs[k].content; if (Array.isArray(c) && c.some(p => p.type === 'image_url')) { if (seen) msgs[k] = { ...msgs[k], content: c.filter(p => p.type === 'text').map(p => p.text).join('\n') + '\n(render omitted: an older turn)' }; seen = true; } } };

    let good = null, lastErr = '', lastCode = '', idle = 0;
    const finish = why => { note({ role: 'sculta', ok: !!good, text: why }); if (good) return { ...good, transcript, ended: why }; throw fail(`Sculta generation stopped (${why})${lastErr ? ': ' + lastErr : ''}`); };
    for (let round = 1; round <= rounds; round++) {
      if (signal?.aborted) return finish('stopped');
      onStatus(`agent turn ${round}/${rounds}: asking the model…`);
      const t0 = performance.now();
      let ans;
      trimImages();
      prog(round, 'asking', { frac: 0.03 });
      // a turn's bar: thinking fills the first 40% (slowly, by its length), writing the next 45%
      // (against the size of the program so far), compiling the rest
      const expect = Math.max(600, (good?.code || startCode || '').length * (good ? 0.4 : 1) || 2500);
      const onDelta = d => d.capped ? prog(round, 'thinking', { label: 'thought too long: asking again with thinking off', thought: d.reasoning.length, frac: 0.4 }) : prog(round, d.kind, { chars: d.content.length, thought: d.reasoning.length, tail: (d.kind === 'thinking' ? d.reasoning : d.content).slice(-160),
        frac: d.kind === 'thinking' ? 0.05 + 0.35 * (1 - Math.exp(-d.reasoning.length / 6000)) : 0.4 + 0.45 * Math.min(1, d.content.length / expect) });
      // about 4.5k tokens of thinking at "low" (16k characters), 13k at medium, 32k at high
      const thinkCap = { none: 8000, low: 16000, medium: 48000, high: 120000 }[effort] || 16000;
      try { ans = await askLLMFull(msgs, { maxTokens: 32000, signal, effort, onDelta, thinkCap }); }
      catch (e) { if (signal?.aborted) return finish('stopped'); note({ role: 'error', text: e.message }); if (good) return finish('the model call failed: ' + e.message); throw fail(e.message); }
      msgs.push({ role: 'assistant', content: ans.content || '(empty reply)' });
      const text = ans.content || '', hasFence = /```/.test(text);
      const spec = !hasFence && /^\s*SPEC\s+(\w+)/im.exec(text);
      const done = !hasFence && /^\s*\**DONE\b/im.test(text);
      const edit = hasFence ? extractCode(text) : '';
      const code = edit ? mergeProgram(good?.code || startCode, edit) : '';
      if (ans.capped) note({ role: 'sculta', ok: false, text: `the model thought past the cap (${thinkCap.toLocaleString()} characters for "${effort}" thinking) without answering: it was asked again with thinking off` });
      note({ role: 'assistant', text, ...(code ? { code } : {}), ...(code && code !== edit ? { merged: true } : {}), finish: ans.finish + (ans.maxTokens ? ` · max_tokens ${ans.maxTokens}` : ''), model: ans.model, ms: Math.round(performance.now() - t0), ...(ans.reasoning ? { reasoning: String(ans.reasoning).slice(-4000) } : {}) });
      if (done) {
        if (good) return finish('the model said DONE');
        tell('There is no program that compiled yet. Send the whole program in a fenced code block.'); continue;
      }
      if (spec) {
        let t; try { t = (await getSculta()).specTopic(spec[1].toLowerCase()); } catch (e) { t = e.message; }
        tell(`SPEC ${spec[1]}:\n${typeof t === 'string' ? t : JSON.stringify(t)}`); continue;
      }
      if (!code) {
        lastErr = !text.trim() ? (ans.finish === 'length' ? 'the reply was empty: the model used all its tokens (on thinking?) before writing code' : ans.finish === 'thinking-cap' ? 'the reply was empty: the model kept thinking past the cap even with thinking off' : 'the reply was empty') : 'the reply had no fenced code block, SPEC or DONE';
        note({ role: 'sculta', ok: false, text: lastErr });
        tell(`${lastErr}. ${ans.finish === 'length' ? 'Think much less: decide quickly and write the reply. ' : ''}Reply with DONE, a fenced \`\`\`sculta block with the statements to change (the whole program if none compiled yet), or SPEC <topic>.`); continue;
      }
      if (code === lastCode && good) { if (++idle >= 2) return finish('the model sent the same program again'); }
      lastCode = code;
      onStatus(`agent turn ${round}/${rounds}: compiling…`); prog(round, 'compiling', { frac: 0.9 });
      let result;
      try { result = await evalSculta(code, { strict: false }); }
      catch (e) {
        lastErr = errWithLine(e.message, code);
        note({ role: 'sculta', ok: false, text: lastErr }); prog(round, 'error', { frac: 1, tail: lastErr.split('\n')[0] });
        tell(`Sculta error:\n${lastErr}\n${good || startCode ? 'Nothing was changed. Send the fixed statements (or "# all" and the whole program).' : 'Fix it and send the whole program again.'}`); continue;
      }
      good = { code, ...result };
      prog(round, 'compiled', { frac: 1, tail: `compiled in ${result.ms} ms` });
      const chk = sceneChecks(result.obs, result.lint);
      const parts = String(result.obs?.text || '').split('\n').filter(l => /^- /.test(l)).map(l => l.replace(/ V=\d+ F=\d+ WT=\w+ NM=\d+ B=\d+ g=\d+/, '')).slice(0, 24).join('\n');
      note({ role: 'sculta', ok: true, text: `compiled in ${result.ms} ms\n${chk.lines.join('\n')}\n${parts}`, image: result.quadDataUrl });
      tell(`Compiled in ${result.ms} ms. The render shows four views: front, side, top and 3D.\nChecks:\n- ${chk.lines.join('\n- ')}\nParts (bbox in metres, z up):\n${parts}\n${round === rounds ? 'This was the last turn.' : `Turn ${round} of ${rounds}. Compare the render with the request${conceptImage ? ' and the concept image' : ''}. ${chk.bad ? 'Fix what the checks found, ' : 'If something is wrong or crude, '}send the statements to change; if it is right, reply just DONE.`}`, result.quadDataUrl);
    }
    return finish(`the round limit (${rounds}) was reached`);
  }

  // ---- painted textures for a Sculta prop ----
  // Sculta's mat() takes a colour only. paintScultaTextures re-evaluates the code with
  // unwrap() on every part (LSCM UVs), has the model write a texture prompt per material,
  // paints each with the Pictures panel's painter (tfPaint, kind 'texture'), makes it
  // seamless, scales each part's UVs so a tile covers about `tile` metres, and puts the
  // JPEGs into the GLB (baseColorTexture, REPEAT sampler).
  //   -> { glbDataUrl, glbBytes, textures: [{ material, prompt, image }] }
  const dataUrlBytes = u => { const b = atob(String(u).split(',')[1] || ''); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
  function parseGlb(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('not a GLB');
    let off = 12, json = null, bin = new Uint8Array(0);
    while (off < bytes.length) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), body = bytes.subarray(off + 8, off + 8 + len);
      if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(body)); else if (type === 0x004E4942) bin = body.slice();
      off += 8 + len;
    }
    return { json, bin };
  }
  function buildGlb(json, bin) {
    const pad = (n, m = 4) => (m - (n % m)) % m;
    let jb = new TextEncoder().encode(JSON.stringify(json));
    const jp = pad(jb.length), bp = pad(bin.length);
    const total = 12 + 8 + jb.length + jp + 8 + bin.length + bp;
    const out = new Uint8Array(total), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, jb.length + jp, true); dv.setUint32(16, 0x4E4F534A, true); out.set(jb, 20); out.fill(0x20, 20 + jb.length, 20 + jb.length + jp);
    let o = 20 + jb.length + jp;
    dv.setUint32(o, bin.length + bp, true); dv.setUint32(o + 4, 0x004E4942, true); out.set(bin, o + 8);
    return out;
  }
  // seamless: the picture shifted by half (continuous across the tile's edges) shows near
  // the edges, the picture itself in the middle (hiding the shifted copy's cross)
  async function seamless(dataUrl, size = 256) {
    const img = await createImageBitmap(new Blob([dataUrlBytes(dataUrl)], { type: 'image/jpeg' }));
    const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d');
    g.drawImage(img, 0, 0, size, size); const a = g.getImageData(0, 0, size, size);
    const h = size / 2, sh = document.createElement('canvas'); sh.width = sh.height = size; const g2 = sh.getContext('2d');
    g2.drawImage(cv, h, h, h, h, 0, 0, h, h); g2.drawImage(cv, 0, h, h, h, h, 0, h, h); g2.drawImage(cv, h, 0, h, h, 0, h, h, h); g2.drawImage(cv, 0, 0, h, h, h, h, h, h);
    const b = g2.getImageData(0, 0, size, size), o = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const e = Math.min(x, y, size - 1 - x, size - 1 - y) / (size * 0.22), w = e >= 1 ? 1 : e * e * (3 - 2 * e), k = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) o.data[k + c] = a.data[k + c] * w + b.data[k + c] * (1 - w);
      o.data[k + 3] = 255;
    }
    g.putImageData(o, 0, 0); if (img.close) img.close();
    return cv.toDataURL('image/jpeg', 0.85);
  }
  async function texturePrompts(prop, mats, note) {
    const list = mats.map(m => `- ${m.name}: colour rgb(${m.rgb.map(v => Math.round(v * 255)).join(',')})${m.metallic >= 0.5 ? ', metal' : ''}`).join('\n');
    const fallback = Object.fromEntries(mats.map(m => [m.name, `${m.name.replace(/[_-]+/g, ' ')} surface${m.metallic >= 0.5 ? ', metal' : ''}`]));
    if (!window.tfOwnModel?.get?.()?.baseURL) return fallback;
    const ask = `A 3D game prop: "${prop}". Its materials:\n${list}\nFor each material write a short image prompt (6 to 14 words) for a seamless, tileable, flat surface texture of it, seen straight on, matching its colour and the prop (e.g. "weathered dark oak planks, fine wood grain"). No objects, no scenes, no lighting words. Reply with ONLY a JSON object {"material name": "prompt", ...}.`;
    note({ role: 'user', text: ask });
    try {
      const ans = await askLLMFull([{ role: 'user', content: ask }], { maxTokens: 4000 });
      note({ role: 'assistant', text: ans.content, finish: ans.finish, model: ans.model });
      const j = JSON.parse((ans.content.match(/\{[\s\S]*\}/) || ['{}'])[0]);
      return Object.fromEntries(mats.map(m => [m.name, String(j[m.name] || fallback[m.name]).slice(0, 200)]));
    } catch (e) { note({ role: 'error', text: 'texture prompts: ' + e.message + ' (using the material names)' }); return fallback; }
  }
  async function paintScultaTextures({ code, prop = '', tile = 0.5, onStatus = () => {}, onProgress = () => {}, onTranscript = () => {}, transcript = [], only = null } = {}) {
    if (!window.tfPaint?.paint) throw new Error('The Pictures painter is not loaded on this page.');
    const note = t => { transcript.push(t); try { onTranscript(transcript); } catch {} };
    const engine = await getSculta(), ses = engine.createSession();
    let json, bin, parts;
    try {
      const obs = ses.eval(code, { strict: false });
      if (obs.ok === false || obs.error) throw new Error(obs.error || obs.text);
      parts = obs.parts || {};
      onStatus('unwrapping UVs…');
      for (const n of Object.keys(parts)) { try { ses.eval(`${n} = ${n} | unwrap()`, { strict: false }); } catch (e) { note({ role: 'sculta', ok: false, text: `unwrap(${n}): ${e.message}` }); } }
      ({ json, bin } = parseGlb(ses.exportSceneBytes('glb')));
    } finally { try { ses.dispose(); } catch {} }
    const mats = (json.materials || []).map((m, i) => ({ i, name: m.name || 'material' + i, rgb: (m.pbrMetallicRoughness?.baseColorFactor || [0.7, 0.7, 0.7]).slice(0, 3).map(v => Math.pow(v, 1 / 2.2)), metallic: m.pbrMetallicRoughness?.metallicFactor || 0 }))
      .filter(m => !only || only.includes(m.name)).slice(0, 8);
    if (!mats.length) throw new Error('The prop has no materials to texture (give its parts mat("name", ...)).');
    note({ role: 'sculta', ok: true, text: `unwrapped ${Object.keys(parts).length} part(s); materials: ${mats.map(m => m.name).join(', ')}` });
    onStatus('writing texture prompts…');
    const prompts = await texturePrompts(prop, mats, note);
    // UVs: each accessor once, scaled by its part's size (the LSCM atlas fills [0,1] at about half)
    const seen = new Set();
    for (const mesh of json.meshes || []) {
      const area = parts[mesh.name]?.surface_area || 1, k = Math.max(0.25, Math.sqrt(area / 0.5) / tile);
      for (const p of mesh.primitives || []) {
        const ai = p.attributes?.TEXCOORD_0; if (ai == null || seen.has(ai)) continue; seen.add(ai);
        const acc = json.accessors[ai], bv = json.bufferViews[acc.bufferView], stride = bv.byteStride || 8;
        const dv = new DataView(bin.buffer, bin.byteOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0));
        for (let v = 0; v < acc.count; v++) for (let c = 0; c < 2; c++) dv.setFloat32(v * stride + c * 4, dv.getFloat32(v * stride + c * 4, true) * k, true);
        delete acc.min; delete acc.max;
      }
    }
    const textures = [], chunks = [];
    let binLen = bin.length + ((4 - bin.length % 4) % 4);
    json.images ||= []; json.textures ||= []; json.samplers ||= [];
    const sampler = json.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }) - 1;
    for (const [n, m] of mats.entries()) {
      onStatus(`painting the ${m.name} texture (${n + 1}/${mats.length})…`); try { onProgress({ phase: 'painting', frac: n / mats.length, tail: `${m.name}: ${prompts[m.name]}`, label: `texture ${n + 1} of ${mats.length}` }); } catch {}
      let img;
      try { img = await seamless(await window.tfPaint.paint(prompts[m.name], { kind: 'texture', onStatus: s => onStatus(`${m.name}: ${s}`) })); }
      catch (e) { note({ role: 'error', text: `painting ${m.name}: ${e.message}` }); continue; }
      note({ role: 'sculta', ok: true, text: `painted ${m.name}: ${prompts[m.name]}`, image: img });
      const bytes = dataUrlBytes(img);
      json.bufferViews.push({ buffer: 0, byteOffset: binLen, byteLength: bytes.length });
      chunks.push([binLen, bytes]); binLen += bytes.length + ((4 - bytes.length % 4) % 4);
      json.images.push({ bufferView: json.bufferViews.length - 1, mimeType: 'image/jpeg', name: m.name });
      json.textures.push({ sampler, source: json.images.length - 1 });
      const pbr = (json.materials[m.i].pbrMetallicRoughness ||= {});
      const a = pbr.baseColorFactor?.[3] ?? 1;
      pbr.baseColorFactor = [1, 1, 1, a];   // the painting carries the colour
      pbr.baseColorTexture = { index: json.textures.length - 1 };
      textures.push({ material: m.name, prompt: prompts[m.name], image: img });
    }
    if (!textures.length) throw new Error('No texture could be painted (see the transcript).');
    const out = new Uint8Array(binLen); out.set(bin, 0); for (const [o, b] of chunks) out.set(b, o);
    json.buffers[0].byteLength = binLen;
    const glb = buildGlb(json, out);
    return { glbDataUrl: bytesToDataUrl(glb, 'model/gltf-binary'), glbBytes: glb.length, textures, transcript };
  }

  // ---- one prop into a world, and the world agent's make_prop tool (the same modeller) ----
  // addPropToScenario: the item goes into the world's customPacks (the first one, or a new
  // "Custom Props"); its key is the object type the map and the game use
  function addPropToScenario(scenario, { id, glbDataUrl, size = [1, 1, 1], preview = '', code = '', packId = '' }) {
    scenario.customPacks ||= [];
    let p = (packId && scenario.customPacks.find(x => x.id === packId && x.id !== BODY_PACK)) || scenario.customPacks.find(x => x.id !== BODY_PACK);
    if (!p) { p = { id: 'custom_props', name: 'Custom Props', description: 'Generated and imported 3D props', version: '1.0.0', items: {} }; scenario.customPacks.push(p); }
    p.items ||= {};
    const [w, h, d] = size;
    p.items[id] = { file: glbDataUrl, w, h, d, static: true, fit: 'height', ...(preview ? { preview } : {}), ...(code ? { sculta: code } : {}) };
    return { packId: p.id, id };
  }
  const MAKE_PROP_TOOL = { type: 'function', function: { name: 'make_prop',
    description: 'Hand a new 3D prop to a modelling sub-agent: something the objects catalog does not have (a signature thing of this world: "ornate brass astrolabe on a stand", "throne carved from a dragon skull"). Give only a short description (one or two sentences): do NOT plan its parts, coordinates or code yourself, the sub-agent designs, writes, renders and checks the 3D model (a minute or two) and you get back only the result. It becomes an object type of this world named by its id: place it afterwards with object add {type: id, in or x, z}. Make only the few props that matter to the story (at most 4); use catalog objects for everything ordinary. Also use it when the player asks for a prop the catalog lacks, or to change one of this world\'s own props: give its id and only what to change ("the front panel is tilted up: make it vertical and flush"); the sub-agent starts from its current model (textured again if it was) and the placed copies update.',
    parameters: { type: 'object', properties: {
      id: { type: 'string', description: 'the new object type, lowercase with _ (e.g. "brass_astrolabe")' },
      description: { type: 'string', description: 'one or two sentences: what it is, its look and materials, its rough size (e.g. "a brass astrolabe on a wooden stand, about 0.6 m tall")' },
      only_textures: { type: 'boolean', description: 'with the id of one of this world\'s own props: keep its model and only paint new textures (the description says what they should look like)' },
      texture: { type: 'boolean', description: 'paint textures on its materials (slower); default: the builder\'s "paint textures when done" setting' },
    }, required: ['id', 'description'] } } };
  // the tool: the same agent as the studio (generateWithSculta, its own messages: only a short
  // result goes back to the world agent), textures if asked, the item added to the world.
  // Every run is announced as a 'tf-prop-made' event (the studio shows it, its transcript and
  // all, to look at or keep improving)
  // onTurn(entry): each transcript entry as it is written (the world agent's log); the studio gets
  // 'tf-prop-progress' events { id, prompt, transcript, progress } while it works
  // The game's own library (server/library.js): only a server that takes them (the owner's or the admin's)
  let libOk = null;
  function libraryAvailable() {
    return libOk ||= fetch('/api/library', { cache: 'no-store' }).then(r => r.ok ? r.json() : {}).then(j => !!j.canSave).catch(() => false);
  }
  async function saveToLibrary({ id, glbDataUrl, size = [1, 1, 1], code = '', description = '', replace = false }) {
    let tile = null; try { tile = await tileFromGlb(glbDataUrl); } catch {}
    const r = await fetch('/api/library/prop', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, glb: glbDataUrl, w: size[0], h: size[1], d: size[2], sculta: code, description, tile, replace }) });
    const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
    if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.exists = !!j.exists; throw e; }
    return j;
  }
  const libAuto = () => { try { return localStorage.getItem('tablefolk.propsToLibrary') === '1'; } catch { return false; } };
  function glbHasImages(u) {
    try { const b = dataUrlBytes(u), n = new DataView(b.buffer).getUint32(12, true); return !!JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + n))).images?.length; } catch { return false; }
  }
  async function runMakeProp(args, { scenario, signal, onProgress = () => {}, onTurn = () => {}, rounds = 8 } = {}) {
    const id = slugId(args?.id || args?.description || 'prop'), description = String(args?.description || '').trim();
    if (!description) return { result: { error: 'give a description: what it looks like, its parts, materials and size' } };
    const own = (scenario.customPacks || []).flatMap(p => Object.keys(p.items || {}));
    if (own.length >= 12 && !own.includes(id)) return { result: { error: 'this world already has 12 props of its own: use catalog objects' } };
    let effort = 'low'; try { effort = localStorage.getItem('tablefolk.agentEffort') || 'low'; } catch {}
    let res;
    let seen = 0;
    const live = (t, p) => { try { dispatchEvent(new CustomEvent('tf-prop-progress', { detail: { id, prompt: description, ...(t ? { transcript: t } : {}), ...(p ? { progress: p } : {}) } })); } catch {} };
    const onTranscript = t => { live(t.slice()); for (; seen < t.length; seen++) { try { onTurn(t[seen]); } catch {} } };
    const prog = p => { onProgress({ ...p, prop: id }); live(null, p); };
    // one of this world's own props with its Sculta code: the modeller changes it (starts from its program)
    const oldPack = (scenario.customPacks || []).find(p => p.items?.[id]?.sculta), startCode = oldPack?.items[id].sculta || '';
    // textures: as asked; else a remade prop keeps them if it had them (its GLB carries images); else the builder's setting
    let texture = args?.texture;
    if (texture == null && oldPack) texture = glbHasImages(oldPack.items[id].file) || null;
    if (texture == null) { try { texture = localStorage.getItem('tablefolk.scultaAutoTex') === '1'; } catch { texture = false; } }
    const prompt = startCode ? `Change this existing prop ("${id}"): ${description}\nKeep everything else as it is.` : description;
    // only new textures: the model stays as it is (its code compiled again, then painted)
    const onlyTex = !!(args?.only_textures && startCode);
    if (onlyTex) texture = true;
    try { res = onlyTex ? { ...(await evalSculta(startCode)), code: startCode, transcript: [{ role: 'sculta', ok: true, text: 'kept the model; painting new textures' }] } : await generateWithSculta({ prompt, startCode, rounds, effort, signal, onProgress: prog, onTranscript }); }
    catch (e) { try { dispatchEvent(new CustomEvent('tf-prop-made', { detail: { id, prompt: description, error: e.message, transcript: e.transcript || [] } })); } catch {} return { result: { error: 'the modeller could not make it: ' + e.message.slice(0, 300) + '. Try a simpler description, or use a catalog object.' } }; }
    let glb = res.glbDataUrl, glbBytes = res.glbBytes, textures = [], transcript = res.transcript;
    if (texture && !signal?.aborted) {
      try { const t = await paintScultaTextures({ code: res.code, prop: description, transcript: [...transcript], onProgress: prog, onTranscript }); glb = t.glbDataUrl; glbBytes = t.glbBytes; textures = t.textures; transcript = t.transcript; }
      catch (e) { transcript = [...transcript, { role: 'error', text: 'textures: ' + e.message }]; }
    }
    const next = JSON.parse(JSON.stringify(scenario));
    const where = addPropToScenario(next, { id, glbDataUrl: glb, size: res.size, preview: res.isoDataUrl || res.quadDataUrl, code: res.code, packId: oldPack?.id || '' });
    const turns = transcript.filter(x => x.role === 'assistant').length;
    try { dispatchEvent(new CustomEvent('tf-prop-made', { detail: { id, prompt: description, code: res.code, glbDataUrl: glb, glbBytes, size: res.size, previewQuad: res.quadDataUrl, previewIso: res.isoDataUrl, textures, transcript, packId: where.packId } })); } catch {}
    const chk = sceneChecks(res.obs, res.lint);
    // "add new props to the game's library" (the studio's checkbox): saved on the server too
    let lib = '';
    if (libAuto() && await libraryAvailable()) {
      try { const j = await saveToLibrary({ id, glbDataUrl: glb, size: res.size, code: res.code, description, replace: true }); lib = ` Saved to the game's library (${j.file}).`; }
      catch (e) { lib = ` (Not saved to the game's library: ${e.message}.)`; }
    }
    return {
      scenario: next,
      result: { ok: true, type: id, size_m: { w: res.size[0], h: res.size[1], d: res.size[2] }, parts: Object.keys(res.obs?.parts || {}).length,
        materials: [...new Set((res.code.match(/mat\("([^"]+)"/g) || []).map(m => m.slice(5, -1)))], textured: textures.length > 0,
        note: `"${id}" is now an object type of this world (${res.ended || 'done'}, ${turns} modelling turns). Place it with object add {type: "${id}", in or x, z}.` + (chk.bad ? ' Its checks still found: ' + chk.lines.slice(1).join('; ') : '') },
      log: `made the prop "${id}" (${turns} modelling turns${textures.length ? ', textured' : ''}; its transcript is in Assets & Packs)${lib}`,
    };
  }

  // A turning 3D preview of a GLB on a canvas (Babylon from the CDN, as the game loads it,
  // only when a preview is asked for; studio.env for reflections). Returns a dispose().
  let babylonP = null;
  const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.crossOrigin = 'anonymous'; s.onload = res; s.onerror = () => rej(new Error('could not load ' + src)); document.head.appendChild(s); });
  function babylon() {
    return babylonP ||= (window.BABYLON?.SceneLoader ? Promise.resolve() : loadScript('https://cdn.babylonjs.com/babylon.js').then(() => loadScript('https://cdn.babylonjs.com/loaders/babylonjs.loaders.min.js')))
      .catch(e => { babylonP = null; throw e; });
  }
  async function preview3d(canvas, glbDataUrl) {
    await babylon();
    const B = window.BABYLON, engine = new B.Engine(canvas, true, { preserveDrawingBuffer: true }), scene = new B.Scene(engine);
    scene.clearColor = new B.Color4(0.93, 0.95, 0.97, 1);
    try { scene.environmentTexture = B.CubeTexture.CreateFromPrefilteredData('/app/vendor/studio.env', scene); scene.environmentIntensity = 0.9; } catch {}
    new B.HemisphericLight('h', new B.Vector3(0.3, 1, 0.2), scene).intensity = 0.6;
    const blob = new Blob([dataUrlBytes(glbDataUrl)], { type: 'model/gltf-binary' }), url = URL.createObjectURL(blob);
    try { await B.SceneLoader.AppendAsync('', url, scene, null, '.glb'); } finally { URL.revokeObjectURL(url); }
    const meshes = scene.meshes.filter(m => m.getTotalVertices() > 0);
    let min = new B.Vector3(Infinity, Infinity, Infinity), max = min.scale(-1);
    for (const m of meshes) { m.computeWorldMatrix(true); const bb = m.getBoundingInfo().boundingBox; min = B.Vector3.Minimize(min, bb.minimumWorld); max = B.Vector3.Maximize(max, bb.maximumWorld); }
    const c = min.add(max).scale(0.5), r = Math.max(0.3, B.Vector3.Distance(min, max));
    const cam = new B.ArcRotateCamera('c', -Math.PI / 4, 1.1, r * 1.35, c, scene);
    cam.attachControl(canvas, true); cam.wheelPrecision = 200 / r; cam.minZ = r / 100;
    scene.onBeforeRenderObservable.add(() => { if (!cam._userMoved) cam.alpha += 0.006; });
    canvas.addEventListener('pointerdown', () => { cam._userMoved = true; }, { once: true });
    engine.runRenderLoop(() => scene.render());
    return () => { try { engine.stopRenderLoop(); scene.dispose(); engine.dispose(); } catch {} };
  }

  // A 2D map tile of a prop's GLB (the builder's map editor): drawn like the game's own tiles
  // (app/tile-render.js): orthographic, from the south (+z) 58 degrees up, screen right = -x,
  // PPU pixels a metre, a transparent background, neutral studio light; its anchor is where the
  // middle of its footprint on the ground falls in the picture. -> {url, w, h, anchor, ppu}
  let tileQueue = Promise.resolve();
  function tileFromGlb(glb, { ppu = 128 } = {}) {
    const job = tileQueue.then(() => renderTile(glb, ppu));
    tileQueue = job.catch(() => {});
    return job;
  }
  async function renderTile(glb, PPU) {
    await babylon();
    const B = window.BABYLON, canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
    const engine = new B.Engine(canvas, true, { preserveDrawingBuffer: true, premultipliedAlpha: false, alpha: true }), scene = new B.Scene(engine);
    try {
      scene.clearColor = new B.Color4(0, 0, 0, 0);
      try { scene.environmentTexture = B.CubeTexture.CreateFromPrefilteredData('/app/vendor/studio.env', scene); scene.environmentIntensity = 0.7; } catch {}
      const sky = new B.HemisphericLight('sky', new B.Vector3(0, 1, 0), scene);
      sky.intensity = 0.95; sky.diffuse = new B.Color3(1, 0.98, 0.95); sky.groundColor = new B.Color3(0.42, 0.4, 0.38);
      const key = new B.DirectionalLight('key', new B.Vector3(-0.45, -0.8, -0.4), scene); key.intensity = 1.6; key.diffuse = new B.Color3(1, 0.96, 0.9);
      const bytes = /^data:/.test(glb) ? dataUrlBytes(glb) : new Uint8Array(await (await fetch(glb)).arrayBuffer());
      const url = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
      try { await B.SceneLoader.AppendAsync('', url, scene, null, '.glb'); } finally { URL.revokeObjectURL(url); }
      const meshes = scene.meshes.filter(m => m.getTotalVertices() > 0);
      if (!meshes.length) throw new Error('the model is empty');
      let min = new B.Vector3(Infinity, Infinity, Infinity), max = min.scale(-1);
      for (const m of meshes) { m.computeWorldMatrix(true); const bb = m.getBoundingInfo().boundingBox; min = B.Vector3.Minimize(min, bb.minimumWorld); max = B.Vector3.Maximize(max, bb.maximumWorld); }
      const ELEV = 58 * Math.PI / 180, dir = new B.Vector3(0, Math.sin(ELEV), Math.cos(ELEV)), mid = min.add(max).scale(0.5);
      const cam = new B.FreeCamera('tile', mid.add(dir.scale(60)), scene); cam.mode = B.Camera.ORTHOGRAPHIC_CAMERA; cam.minZ = 0.05; cam.maxZ = 200;
      cam.setTarget(mid); cam.computeWorldMatrix(true); scene.activeCamera = cam;
      const view = cam.getViewMatrix(), foot = new B.Vector3(mid.x, min.y, mid.z), pts = [];
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) pts.push(new B.Vector3(x, y, z));
      const v = pts.map(p => B.Vector3.TransformCoordinates(p, view)), pad = 2 / PPU;
      const l = Math.min(...v.map(p => p.x)) - pad, b = Math.min(...v.map(p => p.y)) - pad;
      const w = Math.min(1024, Math.max(8, Math.ceil((Math.max(...v.map(p => p.x)) + pad - l) * PPU))), h = Math.min(1024, Math.max(8, Math.ceil((Math.max(...v.map(p => p.y)) + pad - b) * PPU)));
      const r = l + w / PPU, t = b + h / PPU;
      cam.orthoLeft = l; cam.orthoRight = r; cam.orthoBottom = b; cam.orthoTop = t;
      const a = B.Vector3.TransformCoordinates(foot, view), anchor = [+((a.x - l) * PPU).toFixed(1), +((t - a.y) * PPU).toFixed(1)];
      canvas.width = w; canvas.height = h; engine.resize();
      await scene.whenReadyAsync();
      scene.render(); scene.render();
      return { url: canvas.toDataURL('image/png'), w, h, anchor, ppu: PPU };
    } finally { try { scene.dispose(); engine.dispose(); } catch {} }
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

  // ---- characters from a .glb (bodies.js): the clips it brings, guessed onto the game's names ----
  // A world's own characters live in one inline pack (BODY_PACK) of its customPacks, as
  // "bodies" with the GLB as a data URL, and their ids in the world's "bodies" hint.
  // The game cannot put its own animations on another skeleton: a body without a walk
  // slides on its idle, one without a skeleton does not move at all.
  const BODY_PACK = 'world_characters';
  const BODY_MAX = 6e6;   // a world in a picture holds up to 8 MB (world-file.js); the GLB as text is a third bigger
  const BODY_CLIPS = ['idle', 'walk', 'run', 'attack', 'hit', 'death', 'sit', 'sleep', 'work', 'talk', 'cast', 'pickup'];
  // app.js figClipName: the name the game knows a clip by ("Armature|Walk|baselayer" -> "Walk")
  const clipKey = n => { const seg = String(n).split('|').filter(x => x && !/Armature/.test(x)); return (seg[0] || n).replace(/^(Bat|Rat|Spider|Slime|Skeleton|Snake|Frog|Wasp)_/, ''); };
  // best first; a name is lowercased with spaces, dots and dashes as _ ("Standard Run" -> standard_run)
  const GUESS = {
    idle: [/^idle$/, /^idle_?(a|0?1|neutral|loop|normal|breathing)$/, /^(standing|breathing|happy|neutral|unarmed|sword)_?idle$/, /^(idle|stand)/, /idle/],
    walk: [/^walk(ing)?$/, /^walk(ing)?_?(a|0?1|forward|fwd|loop|cycle|normal)$/, /^(standard|normal|unarmed|female|male)_?walk(ing)?$/, /^walk/, /walk/],
    run: [/^run(ning)?$/, /^run(ning)?_?(a|0?1|forward|fwd|loop|cycle)$/, /^(standard|fast|unarmed)_?run(ning)?$/, /^(run|jog|sprint|gallop)/, /run|jog|sprint|gallop/],
    attack: [/^attack$/, /^attack_?(a|0?1)$/, /^(melee|sword|punch|slash|stab|chop|swing|strike|bite|kick)/, /attack|slash|stab|punch|swing|strike|melee|bite|kick/],
    hit: [/^(hit|hit_?react(ion)?|hitrecieve|hit_?receive|re[ci]{2}eve_?hit|take_?damage|damage|hurt)$/, /^hit_?(a|0?1|react)/, /hit|damage|hurt|impact|re[ci]{2}eve/],
    death: [/^(death|die|dying|dead)$/, /^(death|die|dying)_?(a|0?1)?/, /death|dying|die|dead/],
    sit: [/^sit(ting)?(_?idle)?$/, /^sit(ting)?_?(chair|floor)_?idle$/, /sit(ting)?.*idle/, /^sit/],
    sleep: [/^(sleep(ing)?|lie_?idle|lying(_?idle)?|laying)$/, /sleep|lie_?idle|lying|laying/],
    work: [/^(work(ing)?|interact|use_?item|hammer(ing)?|chopping|crafting)$/, /^working_?(a|0?1)$/, /work|interact|hammer|chop|craft|use_?item/],
    talk: [/^(talk(ing)?|wave|waving|gesture|yes)$/, /talk|wave|waving|gesture/],
    cast: [/^(cast|spell_?cast(ing)?|spellcast_?shoot)$/, /spell/, /magic/, /cast/],
    pickup: [/^(pick_?up|picking_?up|pickup|gather|loot)$/, /pick_?up|gather|loot/],
  };
  const NOT = { idle: /hit|sit|lie|sleep|crouch|fly|swim|combat|lying/, walk: /back|left|right|strafe|carry|crouch|injur|swim|turn/, run: /back|left|right|strafe|carry|crouch|swim|turn/, sit: /stand_?up|down$/, cast: /fish/ };
  function guessClips(names) {
    const norm = names.map(n => [n, String(n).toLowerCase().replace(/[\s.\-]+/g, '_')]);
    const out = {};
    for (const game of BODY_CLIPS) {
      for (const re of GUESS[game]) {
        const hits = norm.filter(([, k]) => re.test(k) && !(NOT[game] && NOT[game].test(k)));
        if (!hits.length) continue;
        hits.sort((a, b) => a[1].length - b[1].length);
        // idle, walk and run each a clip of its own when the file has one
        const free = hits.find(([n]) => !['idle', 'walk', 'run'].some(g => g !== game && out[g] === n));
        if (free) { out[game] = free[0]; break; }
      }
    }
    return out;
  }
  // what a GLB brings: its clips (by the names the game knows them), a skeleton, its size
  function glbInfo(bytes) {
    const { json } = parseGlb(bytes);
    if (!json) throw new Error('no glTF JSON in it');
    const raw = (json.animations || []).map((a, i) => clipKey(a.name || 'animation' + i));
    const names = [...new Set(raw)], dup = raw.filter((n, i) => raw.indexOf(n) !== i);
    const skins = (json.skins || []).length, meshes = (json.meshes || []).length;
    const warnings = [];
    if (!meshes) warnings.push('It has no mesh: nothing would show.');
    if (!skins) warnings.push('It has no skeleton (no skin): it cannot be animated, it stands still and slides when it moves.');
    if (!names.length) warnings.push('It has no animations: it will stand in its rest pose and slide when it moves.');
    const clips = guessClips(names);
    // one clip with a name that says nothing ("animation0", "mixamo.com"): most often a walk cycle
    if (names.length === 1 && !Object.keys(clips).length) { clips.walk = names[0]; warnings.push(`It has one animation ("${names[0]}"): taken as its walk; it stands in its rest pose. Change it below if that is wrong.`); }
    if (names.length && !clips.walk) warnings.push('No walk clip found: when it moves it will slide on its idle (pick one below if a clip is a walk under another name). The game cannot put its own walk on another skeleton.');
    if (names.length && !clips.idle) warnings.push('No idle clip found: pick the clip it should stand in.');
    if (dup.length) warnings.push(`Several clips share a name (${[...new Set(dup)].join(', ')}): only the first of each can be used; rename them in Blender.`);
    const needs = (json.extensionsRequired || []).filter(e => !/^(KHR_|EXT_meshopt_compression|EXT_texture_webp|EXT_texture_avif|EXT_mesh_gpu_instancing)/.test(e));
    if (needs.length) warnings.push('It needs extensions the game may not load: ' + needs.join(', ') + '.');
    return { names, clips, skins, meshes, warnings };
  }
  async function importCharacterFile(file) {
    if (!/\.glb$/i.test(file.name)) throw new Error('use a .glb file (a .gltf keeps its data in other files a world cannot carry)');
    if (file.size > BODY_MAX) throw new Error(`${file.name} is ${(file.size / 1e6).toFixed(1)} MB: a world can carry a character of up to ${BODY_MAX / 1e6} MB (a world in a picture holds 8 MB, and a model as text is a third bigger). Make it smaller (gltf-transform, fewer polygons, smaller textures) or put it in the game's library on your own server.`);
    const buf = new Uint8Array(await file.arrayBuffer());
    if (new DataView(buf.buffer).getUint32(0, true) !== 0x46546C67) throw new Error(`${file.name} is not a GLB file`);
    const info = glbInfo(buf);
    let id = slugId(file.name.replace(/\.glb$/i, '')); if (!/^[a-z]/.test(id)) id = 'c_' + id;
    return { id: id.slice(0, 32), glbDataUrl: bytesToDataUrl(buf, 'model/gltf-binary'), glbBytes: buf.length, name: file.name, ...info };
  }
  const isBodyPack = p => p?.id === BODY_PACK;
  // the world's own characters: { id: def } (the inline pack's "bodies")
  const worldBodies = scenario => Object.assign({}, ...(scenario?.customPacks || []).filter(p => p?.bodies && typeof p.bodies === 'object').map(p => p.bodies));
  function addBodyToScenario(scenario, { id, glbDataUrl, h = 1.3, kind = 'person', gender = 'n', clips = {} }) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(id)) throw new Error('id: lowercase letters, digits and _ (up to 32), starting with a letter');
    scenario.customPacks ||= [];
    let p = scenario.customPacks.find(isBodyPack);
    if (!p) { p = { id: BODY_PACK, name: "This world's characters", description: 'Characters imported from .glb files (bodies)', version: '1.0.0', items: {}, bodies: {} }; scenario.customPacks.push(p); }
    p.items ||= {}; p.bodies ||= {};
    const keep = Object.fromEntries(Object.entries(clips || {}).filter(([k, v]) => BODY_CLIPS.includes(k) && typeof v === 'string' && v));
    p.bodies[id] = { model: glbDataUrl, h: Math.min(6, Math.max(0.2, +h || 1.3)), kind, gender, clips: keep };
    scenario.bodies = [...new Set([...(Array.isArray(scenario.bodies) ? scenario.bodies : []), id])].slice(0, 32);
    return id;
  }
  function removeBodyFromScenario(scenario, id) {
    const p = (scenario.customPacks || []).find(isBodyPack); if (p?.bodies) delete p.bodies[id];
    if (p && !Object.keys(p.bodies || {}).length && !Object.keys(p.items || {}).length) scenario.customPacks = scenario.customPacks.filter(x => x !== p);
    if (scenario.customPacks && !scenario.customPacks.length) delete scenario.customPacks;
    if (Array.isArray(scenario.bodies)) { scenario.bodies = scenario.bodies.filter(b => b !== id); if (!scenario.bodies.length) delete scenario.bodies; }
  }
  // the game's library (the core pack's "bodies", assets/pack.json): offered in every world
  let libBodiesP = null;
  function libraryBodies(fresh = false) {
    if (fresh) libBodiesP = null;
    return libBodiesP ||= fetch('/app/assets/pack.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : {}).then(j => (j.bodies && typeof j.bodies === 'object' ? j.bodies : {})).catch(() => ({}));
  }
  async function saveBodyToLibrary({ id, glbDataUrl, h, kind, gender, clips, replace = false }) {
    const r = await fetch('/api/library/body', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, glb: glbDataUrl, h, kind, gender, clips, replace }) });
    const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
    if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.exists = !!j.exists; throw e; }
    libraryBodies(true);
    return j;
  }

  window.tfAssets = {
    evalSculta,
    generateWithSculta,
    paintScultaTextures,
    addPropToScenario,
    runMakeProp,
    MAKE_PROP_TOOL,
    preview3d, tileFromGlb, libraryAvailable, saveToLibrary,
    generateBlenderScript,
    generateFromImage3D,
    getImg3dConfig,
    setImg3dConfig,
    library,
    exportPack,
    importGlbFile,
    slugId,
    BODY_PACK, BODY_CLIPS, BODY_MAX, isBodyPack, guessClips, glbInfo, importCharacterFile, worldBodies, addBodyToScenario, removeBodyFromScenario, libraryBodies, saveBodyToLibrary,
  };
})();
