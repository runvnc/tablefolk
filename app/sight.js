/* sight.js -- pictures for brains that see: a map from above and the queue
 * that puts pictures on a character's next turn.
 *
 * A brain "sees" in one of two ways (window.tablefolkVision, world-integration.js):
 *   direct    the brain itself takes images: an endpoint whose model does
 *             (app/model-sight.js finds out: llama.cpp /props, the /models
 *             list, the name), or the per-turn "vision" checkbox. A picture
 *             goes on the character's next turn, beside its prompt, so the
 *             model looks with its whole situation in mind.
 *   caption   Gemma 4 with sight in the browser (LiteRT-LM): the picture is
 *             described in a sentence or two, and the words go to the turn.
 *
 *   map()     a command offered to characters whose brain sees: the land
 *             around them from straight above, cut at wall height like a floor
 *             plan (roofs and treetops off, every room open), north up, a grid
 *             with the world's coordinates on the edges, every person and
 *             thing labelled by the name commands use, "YOU" with an arrow
 *             the way it faces. Text-only brains don't get it (an ASCII map
 *             doesn't help small models: vision-speech.md section 2).
 *
 *   window.tablefolkSight = {
 *     mapPicture(g, { radius = 8, size = 640 })  -> { url, legend, cells } | null
 *     queue(g, { url, note })   a picture for g's next turn (at most 2 waiting; newest kept)
 *     pending(g)                pictures waiting for g
 *     attach(g, messages)       messages with the waiting pictures on the last one (and the queue emptied),
 *                               or the same messages when nothing waits
 *   }
 *
 * Loaded after app.js and senses.js (classic script; uses app.js globals:
 * state, getObjects, meta, wallH, getBrainConfig).
 */
(function () {
  const pos = o => o.root ? o.root.position : (o.getAbsolutePosition?.() || o.position);
  const waiting = new Map();   // agent id -> [{ url, note }]

  function queue(g, pic) {
    if (!g || !pic?.url) return;
    const list = (waiting.get(g.id) || []).concat([pic]).slice(-2);
    waiting.set(g.id, list);
  }
  const pending = g => waiting.get(g?.id) || [];
  function attach(g, messages) {
    const pics = pending(g); if (!pics.length || !messages?.length) return messages;
    waiting.delete(g.id);
    const out = messages.slice(), last = out[out.length - 1];
    const parts = Array.isArray(last.content) ? last.content.slice() : [{ type: 'text', text: String(last.content ?? '') }];
    for (const p of pics) {
      parts.push({ type: 'text', text: '\n\n' + p.note });
      parts.push({ type: 'image_url', image_url: { url: p.url } });
    }
    out[out.length - 1] = { ...last, content: parts };
    return out;
  }

  // ---- the map from above ----
  // Rendered with the main camera for one frame, as senses.snapshot does (a
  // second camera or a render target comes out blank with this WebGPU setup):
  // orthographic, straight down, a clip plane at wall height; the player's fog
  // of war, the cutaway and selection rings off for that frame. Labels and the
  // grid are drawn on top in 2D, placed by projecting world points with the
  // frame's own matrices, so they line up whatever the camera did.
  async function mapPicture(g, { radius = 8, size = 640 } = {}) {
    const sc = state.scene, eng = state.engine, cam = sc?.activeCamera;
    if (!g || !cam || !eng || cam.getClassName() !== 'ArcRotateCamera') return null;
    const p = pos(g), cx = Math.round(p.x), cz = Math.round(p.z);
    const y0 = state.terrainTopY ?? 0, top = y0 + (typeof wallH === 'function' ? wallH() : 1.6) * .92;
    const save = { a: cam.alpha, b: cam.beta, r: cam.radius, t: cam.target.clone(), fov: cam.fov, minZ: cam.minZ, maxZ: cam.maxZ, mode: cam.mode,
      ol: cam.orthoLeft, or: cam.orthoRight, ot: cam.orthoTop, ob: cam.orthoBottom, lr: cam.lowerRadiusLimit, ur: cam.upperRadiusLimit, lb: cam.lowerBetaLimit, ub: cam.upperBetaLimit, la: cam.lowerAlphaLimit, ua: cam.upperAlphaLimit };
    const fog = sc.meshes.filter(m => /^(board_fog_|cutaway_lid|selection_ring|selection_glow|player_ring)/.test(m.name) && m.isEnabled());
    const hidden = state.characters.filter(c => c._fogHidden && c.root && !c.defeated);
    const cut = window.tablefolkCutaway?.suspend?.(true);
    const clip = sc.clipPlane;
    for (const m of fog) m.setEnabled(false);
    for (const c of hidden) c.root.setEnabled(true);
    cam.lowerRadiusLimit = cam.upperRadiusLimit = cam.lowerBetaLimit = cam.upperBetaLimit = cam.lowerAlphaLimit = cam.upperAlphaLimit = null;
    const canvas = eng.getRenderingCanvas(), W = canvas.width, H = canvas.height, asp = W / H;
    // from the south, a hair off vertical: screen up is north (-z), screen right east (-x)
    const R = radius + .5, eyeH = 60;
    cam.mode = BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
    cam.orthoTop = R; cam.orthoBottom = -R; cam.orthoLeft = -R * asp; cam.orthoRight = R * asp;
    cam.setTarget(new BABYLON.Vector3(cx, y0, cz)); cam.setPosition(new BABYLON.Vector3(cx, y0 + eyeH, cz + .02));
    cam.minZ = .5; cam.maxZ = eyeH + 20;
    // what stands wholly above the wall tops (roofs, upper storeys, high canopies) is hidden for the
    // frame: a floor plan. (scene.clipPlane did it cleaner, but its shader variants compiled for every
    // material on the first map: a 7 s freeze in a village.)
    const lifted = [];
    for (const m of sc.meshes) {
      if (!m.isEnabled() || !m.isVisible || !m.getBoundingInfo) continue;
      const bb = m.getBoundingInfo().boundingBox;
      if (bb.minimumWorld.y >= top - .05 && Math.abs(bb.centerWorld.x - cx) < R + 6 && Math.abs(bb.centerWorld.z - cz) < R + 6) { m.setEnabled(false); lifted.push(m); }
    }
    let full, proj;
    try {
      eng.beginFrame(); sc.render(); eng.endFrame();
      full = canvas.toDataURL('image/jpeg', .92);
      const tm = sc.getTransformMatrix().clone(), vp = cam.viewport.toGlobal(W, H);
      proj = (x, z, y = y0) => { const v = BABYLON.Vector3.Project(new BABYLON.Vector3(x, y, z), BABYLON.Matrix.Identity(), tm, vp); return [v.x, v.y]; };
    } finally {
      sc.clipPlane = clip;
      for (const m of lifted) m.setEnabled(true);
      cam.mode = save.mode; cam.orthoLeft = save.ol; cam.orthoRight = save.or; cam.orthoTop = save.ot; cam.orthoBottom = save.ob;
      cam.lowerRadiusLimit = save.lr; cam.upperRadiusLimit = save.ur; cam.lowerBetaLimit = save.lb; cam.upperBetaLimit = save.ub; cam.lowerAlphaLimit = save.la; cam.upperAlphaLimit = save.ua;
      cam.setTarget(save.t); cam.alpha = save.a; cam.beta = save.b; cam.radius = save.r; cam.fov = save.fov; cam.minZ = save.minZ; cam.maxZ = save.maxZ;
      for (const m of fog) m.setEnabled(true);
      for (const c of hidden) if (c._fogHidden) c.root.setEnabled(false);
      if (cut) window.tablefolkCutaway?.suspend?.(cut);
    }
    // the square around the character, cut from the frame and drawn at size
    const im = new Image(); im.src = full; await im.decode();
    const [mx, my] = proj(cx, cz), side = H;   // the frame's height spans 2R cells
    const sx = mx - side / 2, sy = my - side / 2, k = size / side;
    const out = document.createElement('canvas'); out.width = out.height = size;
    const c2 = out.getContext('2d');
    c2.fillStyle = '#222'; c2.fillRect(0, 0, size, size);
    c2.drawImage(im, sx, sy, side, side, 0, 0, size, size);
    const at = (x, z) => { const [px, py] = proj(x, z); return [(px - sx) * k, (py - sy) * k]; };
    const cell = size / (2 * R);

    // grid on the squares' edges, the world's coordinates along the top (x) and left (z)
    c2.save();
    c2.strokeStyle = 'rgba(255,255,255,.16)'; c2.lineWidth = 1;
    for (let i = -radius; i <= radius + 1; i++) {
      const [gx] = at(cx + i - .5, cz), [, gy] = at(cx, cz + i - .5);
      c2.beginPath(); c2.moveTo(gx, 0); c2.lineTo(gx, size); c2.stroke();
      c2.beginPath(); c2.moveTo(0, gy); c2.lineTo(size, gy); c2.stroke();
    }
    c2.font = `bold ${Math.max(9, Math.round(cell * .32))}px sans-serif`; c2.textAlign = 'center'; c2.textBaseline = 'middle';
    c2.fillStyle = 'rgba(0,0,0,.55)'; c2.fillRect(0, 0, size, cell * .5); c2.fillRect(0, 0, cell * .62, size);
    c2.fillStyle = '#fff';
    for (let i = -radius; i <= radius; i += 2) {
      const [gx] = at(cx + i, cz); if (gx > cell * .7 && gx < size - 4) c2.fillText(String(cx + i), gx, cell * .26);
      const [, gy] = at(cx, cz + i); if (gy > cell * .6 && gy < size - 4) c2.fillText(String(cz + i), cell * .31, gy);
    }
    c2.restore();

    // walls and doors from the world itself (cut at wall height they show only as thin edges):
    // the shape of the land is known, what stands in it only where the character can see
    const all = typeof getObjects === 'function' ? getObjects() : [];
    for (const o of all) {
      if ((o.type !== 'wall' && o.type !== 'door') || Math.abs(o.x - cx) > radius + 1 || Math.abs(o.z - cz) > radius + 1) continue;
      const [x, y] = at(o.x, o.z);
      if (o.type === 'wall') { c2.fillStyle = 'rgba(48,38,30,.88)'; c2.fillRect(x - cell / 2, y - cell / 2, cell, cell); c2.strokeStyle = 'rgba(235,220,190,.35)'; c2.lineWidth = 1; c2.strokeRect(x - cell / 2 + .5, y - cell / 2 + .5, cell - 1, cell - 1); }
      else { c2.fillStyle = /locked/.test(o.state || '') || meta(o.mesh)?.opts?.locked ? 'rgba(200,60,40,.9)' : 'rgba(196,140,70,.9)'; c2.fillRect(x - cell * .32, y - cell * .32, cell * .64, cell * .64); }
    }
    // what is there: the same things a character notices (senses.things: what it can see)
    const S = window.tablefolkSenses;
    const seen = (S?.things?.(g, radius * 1.42) || []).filter(t => Math.abs(t.x - cx) <= radius && Math.abs(t.z - cz) <= radius);
    const legend = [], kinds = new Map(), boxes = [];
    // a label beside its mark: above, below, right or left, whichever is clear (else above, overlapping:
    // a label far from its mark misleads more than one on top of another)
    const label = (text, x, y, { bg = 'rgba(20,20,20,.78)', fg = '#fff', bold = false, below = false } = {}) => {
      c2.font = `${bold ? 'bold ' : ''}${Math.max(10, Math.round(cell * .36))}px sans-serif`;
      const w = c2.measureText(text).width + 6, h = Math.max(13, cell * .46);
      const spots = [[x, y - cell * .55 - h / 2], [x, y + cell * .55 + h / 2], [x + cell * .45 + w / 2, y], [x - cell * .45 - w / 2, y]];
      if (below) spots.unshift(spots.splice(1, 1)[0]);
      const clear = ([lx, ly]) => lx - w / 2 >= 0 && lx + w / 2 <= size && ly - h / 2 >= 0 && ly + h / 2 <= size && !boxes.some(b => Math.abs(b.x - lx) < (b.w + w) / 2 && Math.abs(b.y - ly) < (b.h || h));
      const [lx, ly] = spots.find(clear) || spots[0];
      boxes.push({ x: lx, y: ly, w, h });
      c2.fillStyle = bg; c2.fillRect(lx - w / 2, ly - h / 2, w, h);
      c2.fillStyle = fg; c2.textAlign = 'center'; c2.textBaseline = 'middle'; c2.fillText(text, lx, ly + 1);
    };
    // places (rooms, buildings) by name, faint, at their centres
    for (const pl of state.places || []) {
      const mx2 = (pl.x0 + pl.x1) / 2, mz2 = (pl.z0 + pl.z1) / 2;
      if (Math.abs(mx2 - cx) > radius + 2 || Math.abs(mz2 - cz) > radius + 2) continue;
      // at the place's north edge, inside: its middle is where people stand
      // (kept inside the picture: a place mostly off the edge is still named, at the edge it lies past)
      const [x0n, y0n] = at(mx2, Math.min(pl.z0, pl.z1) - 1.2), name = S?.placeName?.(pl) || pl.id;
      const x = Math.max(cell * 1.6, Math.min(size - cell * 1.6, x0n)), y = Math.max(cell * .9, Math.min(size - cell * .6, y0n));
      c2.font = `italic bold ${Math.max(11, Math.round(cell * .42))}px serif`; c2.textAlign = 'center'; c2.textBaseline = 'middle';
      c2.lineWidth = 3; c2.strokeStyle = 'rgba(0,0,0,.7)'; c2.strokeText(name, x, y); c2.fillStyle = '#ffe9a8'; c2.fillText(name, x, y);
      boxes.push({ x, y, w: c2.measureText(name).width + 6 });
      legend.push(`${name} (a place) around (${Math.round(mx2)},${Math.round(mz2)})`);
    }
    // the character itself: a ring, "YOU", and an arrow the way it faces
    const [ux, uy] = at(p.x, p.z), d = g.dir || { x: 0, z: 1 };
    const [fx, fy] = at(p.x + (d.x || 0) * 1.1, p.z + (d.z || 0) * 1.1);
    c2.strokeStyle = '#ff2fd0'; c2.lineWidth = 4; c2.beginPath(); c2.arc(ux, uy, cell * .45, 0, 7); c2.stroke();
    c2.beginPath(); c2.moveTo(ux, uy); c2.lineTo(fx, fy); c2.stroke();
    const ang = Math.atan2(fy - uy, fx - ux);
    c2.fillStyle = '#ff2fd0'; c2.beginPath(); c2.moveTo(fx, fy); c2.lineTo(fx - Math.cos(ang - .5) * cell * .3, fy - Math.sin(ang - .5) * cell * .3); c2.lineTo(fx - Math.cos(ang + .5) * cell * .3, fy - Math.sin(ang + .5) * cell * .3); c2.fill();
    label('YOU (' + g.id + ')', ux, uy, { bg: 'rgba(150,10,120,.9)', bold: true, below: true });
    for (const t of seen) {
      // (walls and doors are drawn above; fences show in the picture and would crowd out what matters)
      if (t.id === 'wall' || (t.id === 'door' && !t.state) || /fence|hedge|railing/.test(t.id)) continue;
      const [x, y] = at(t.rawX ?? t.x, t.rawZ ?? t.z);
      if (t.kind === 'thing') {
        const n = kinds.get(t.id) || 0; kinds.set(t.id, n + 1);
        if (n >= 4) continue;   // a forest: a few trees named are enough
        c2.fillStyle = 'rgba(255,214,90,.9)'; c2.beginPath(); c2.arc(x, y, Math.max(2.5, cell * .09), 0, 7); c2.fill();
        label(t.name + (t.state && t.state !== 'intact' ? ` (${t.state})` : ''), x, y);
        legend.push(`${t.name} at (${t.x},${t.z})`);
      } else {
        const hostile = t.who && (window.tablefolkPlay?.isHostile?.(t.who) || t.who._threat);
        c2.strokeStyle = hostile ? '#ff5a4a' : t.kind === 'player' ? '#7fd0ff' : '#9cff8a'; c2.lineWidth = 3;
        c2.beginPath(); c2.arc(x, y, cell * .38, 0, 7); c2.stroke();
        label(t.kind === 'player' ? t.name.replace(' (the player)', '') + ' (player)' : t.name, x, y, { bg: hostile ? 'rgba(140,20,15,.85)' : 'rgba(15,60,25,.85)', bold: true });
        legend.push(`${t.name}${hostile ? ' (hostile)' : ''} at (${t.x},${t.z})`);
      }
    }
    // north, found the same way as everything else (so it is right whatever the camera did)
    const [nx, ny] = at(cx, cz - 3), na = Math.atan2(ny - uy, nx - ux), ax = size - cell * 1.1, ay = cell * 1.5;
    c2.fillStyle = 'rgba(0,0,0,.6)'; c2.beginPath(); c2.arc(ax, ay, cell * .7, 0, 7); c2.fill();
    c2.fillStyle = '#fff'; c2.beginPath(); c2.moveTo(ax + Math.cos(na) * cell * .55, ay + Math.sin(na) * cell * .55);
    c2.lineTo(ax + Math.cos(na + 2.5) * cell * .35, ay + Math.sin(na + 2.5) * cell * .35); c2.lineTo(ax + Math.cos(na - 2.5) * cell * .35, ay + Math.sin(na - 2.5) * cell * .35); c2.fill();
    c2.font = `bold ${Math.round(cell * .4)}px sans-serif`; c2.textAlign = 'center'; c2.textBaseline = 'middle';
    c2.fillText('N', ax - Math.cos(na) * cell * .05, ay - Math.sin(na) * cell * .05 + cell * .02);
    return { url: out.toDataURL('image/jpeg', .85), legend, cells: 2 * radius + 1, at: [cx, cz] };
  }

  // ---- map(): a command for characters whose brain sees ----
  const MAP_NOTE = g => `(This picture is a map of the land around you, from straight above, north at the top. You are the pink ring marked YOU, at (${Math.round(pos(g).x)},${Math.round(pos(g).z)}); the arrow is the way you face. Green rings are people, red rings are hostile, yellow dots are things; the numbers on the edges are the x (top) and z (left) of each square. Walls show as the lines of the rooms. Use it to plan where to go.)`;
  const MAP_PROMPT = 'This picture is a map of the land around you from straight above, north at the top. You are the pink ring marked YOU; green rings are people, red rings are hostile, yellow dots are things, labelled with their names. In two short sentences say where the important places, people and things are from where you stand (north, east, how many steps), and which way is open.';
  function registerMap() {
    const K = window.tablefolkSkills; if (!K?.addCommand || K.packageCommands?.map) return;
    K.addCommand('map', {
      usage: 'map()', example: 'map()',
      help: 'map() - look at a map of the land around you from above: where places, people and things are',
      allowed: g => !!window.tablefolkVision?.available?.() && !g._threat,
      async run(g, args, ctx) {
        const V = window.tablefolkVision;
        if (!V?.available?.()) return ctx.fail('you cannot read a map: your mind has no eyes');
        const pic = await mapPicture(g).catch(e => (console.warn('[sight] map', e), null));
        if (!pic) return ctx.fail('no map to be had here');
        V.show?.(g.id, pic.url, 'studies the lay of the land');
        if (V.direct?.()) { queue(g, { url: pic.url, note: MAP_NOTE(g) }); return `${g.id} studies the lay of the land (the map is before you now: look at it)`; }
        const text = await V.describe?.(g, pic.url, MAP_PROMPT).catch(() => '');
        return `${g.id} studies the lay of the land${text ? ': ' + text : ''}`;
      },
    }, 'core');
  }
  // skills.js loads before this file in preflight's list but a scenario reset may come later; register now and on each start
  registerMap();
  addEventListener('tablefolk-scenario-started', registerMap);
  addEventListener('load', registerMap);

  window.tablefolkSight = { mapPicture, queue, pending, attach, MAP_NOTE };
})();
