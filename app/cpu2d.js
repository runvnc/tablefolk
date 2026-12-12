/* cpu2d.js -- Zero-GPU 2D Illustrated Tile Renderer for Tablefolk.
 * Uses the exact same pre-rendered top-down PNG tiles & sprites as the /world
 * builder (/app/assets/tiles/tiles.json) on a pure CPU 2D <canvas> alongside
 * BABYLON.NullEngine (0 MB VRAM, 0% GPU).
 */
(() => {
  'use strict';

  const TILES_BASE = '/app/assets/tiles/';
  const LAYER_TO_FLOOR = {
    grass_meadow: 'grass',
    grass_dry: 'grass',
    forest_floor: 'dirt',
    dirt_path: 'dirt',
    dirt: 'dirt',
    mud: 'dirt',
    cobble: 'stone',
    cobblestone: 'stone',
    stone_flag: 'flagstone',
    stone: 'stone',
    flagstone: 'flagstone',
    wood_floor: 'wood',
    wood_planks: 'wood',
    wood: 'wood',
    oak: 'oak',
    sand: 'sand',
    water: 'water',
    sea: 'water',
    lava: 'lava',
    indoor: 'oak',
    rock: 'stone',
    carpet: 'carpet',
    tile: 'tile',
  };

  const FLOOR_FALLBACK = {
    grass: '#456138',
    dirt: '#6d5840',
    stone: '#666560',
    flagstone: '#6f6e68',
    wood: '#7a593b',
    oak: '#715134',
    sand: '#9a8a62',
    water: '#2b5970',
    lava: '#b8421c',
    carpet: '#7a3333',
    tile: '#787670',
  };

  const CHAR_ALIAS = {
    mage: 'wizard',
    sorcerer: 'wizard',
    oracle: 'wizard',
    wanderer: 'adventurer',
    player: 'adventurer',
    hero: 'adventurer',
    guard: 'adventurer',
    knight: 'adventurer',
    innkeeper: 'villager',
    merchant: 'villager',
    scholar: 'hooded',
  };

  let manifest = null;
  const imgCache = new Map();

  function loadManifest() {
    if (manifest) return;
    manifest = { objects: {}, characters: {}, floors: {}, ppu: 128 };
    fetch(TILES_BASE + 'tiles.json')
      .then(r => (r.ok ? r.json() : {}))
      .then(m => {
        manifest = { objects: {}, characters: {}, floors: {}, ppu: 128, ...m };
      })
      .catch(() => {});
  }

  function getImage(src) {
    let im = imgCache.get(src);
    if (!im) {
      im = new Image();
      im.decoding = 'async';
      im.src = src;
      imgCache.set(src, im);
    }
    return im.complete && im.naturalWidth > 0 ? im : null;
  }

  function tileFor(kind, name) {
    if (!manifest || !name) return null;
    const bag = manifest[kind];
    if (!bag) return null;
    let t = bag[name];
    if (!t) {
      const low = String(name).toLowerCase().replace(/[\s-]+/g, '_');
      t = bag[low] || (kind === 'characters' ? bag[CHAR_ALIAS[low]] : null);
      if (!t) {
        for (const k of Object.keys(bag)) {
          if (low.includes(k) || k.includes(low)) { t = bag[k]; break; }
        }
      }
    }
    if (!t) return null;
    const im = getImage(t.url || (TILES_BASE + t.file));
    return im ? { im, t } : null;
  }

  let canvas = null, ctx = null;
  let camX = 0, camZ = 0, zoom = 52;
  let dragging = false, dragStart = null, dragMoved = false, camStart = null;
  let hoverWorld = null, hoverLabel = '';
  let initialized = false, userPanned = false;
  let screenHits = [];

  function resize() {
    if (!canvas) return;
    const w = Math.max(320, window.innerWidth | 0);
    const h = Math.max(240, window.innerHeight | 0);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function worldToScreen(x, z) {
    return [
      canvas.width * 0.5 + (x - camX) * zoom,
      canvas.height * 0.5 - (z - camZ) * zoom,
    ];
  }

  function screenToWorld(sx, sy) {
    return {
      x: camX + (sx - canvas.width * 0.5) / zoom,
      z: camZ - (sy - canvas.height * 0.5) / zoom,
    };
  }

  function getPos(obj) {
    if (!obj) return null;
    try {
      const p = obj.root?.position || obj.getAbsolutePosition?.() || obj.position;
      if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) return { x: p.x, y: Number.isFinite(p.y) ? p.y : 0, z: p.z };
    } catch {}
    return null;
  }

  function getPropName(pr) {
    return String(pr?.metadata?.type || pr?.name || 'prop')
      .toLowerCase()
      .replace(/^(prop|obj|mesh|hd)_/, '')
      .replace(/_\d+$/, '');
  }

  function getCharTileName(ch) {
    const candidates = [ch?.model, ch?.appearance, ch?.figure, ch?.role, ch?.id, ch?.name];
    for (const c of candidates) {
      if (!c) continue;
      const low = String(c).toLowerCase().replace(/[^a-z0-9_]+/g, '_');
      if (manifest?.characters?.[low]) return low;
      if (CHAR_ALIAS[low] && manifest?.characters?.[CHAR_ALIAS[low]]) return CHAR_ALIAS[low];
      for (const k of Object.keys(manifest?.characters || {})) {
        if (low.includes(k)) return k;
      }
    }
    return ch === window.TABLEFOLK_STATE?.playerAvatar ? 'adventurer' : 'villager';
  }

  function drawSprite(kind, name, wx, wz, ry, selected, scaleMul = 1) {
    const t = tileFor(kind, name);
    const [cx, cy] = worldToScreen(wx, wz);
    if (!t) return null;
    const ppu = t.t.ppu || manifest?.ppu || 128;
    const k = (zoom / ppu) * scaleMul;
    const w = t.t.w * k, h = t.t.h * k;
    const ax = (t.t.anchor?.[0] ?? t.t.w * 0.5) * k;
    const ay = (t.t.anchor?.[1] ?? t.t.h * 0.5) * k;

    // Soft contact shadow
    ctx.fillStyle = 'rgba(0,0,0,0.26)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + zoom * 0.12, zoom * 0.36, zoom * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();

    if (selected) {
      ctx.shadowColor = '#5ce1e6';
      ctx.shadowBlur = 12;
    }
    const q = Math.round((ry || 0) / (Math.PI / 2)) % 4;
    if (kind === 'objects' && q) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-q * Math.PI / 2);
      ctx.drawImage(t.im, -ax, -ay, w, h);
      ctx.restore();
    } else {
      ctx.drawImage(t.im, cx - ax, cy - ay, w, h);
    }
    ctx.shadowBlur = 0;
    return { cx, cy, r: Math.max(16, Math.max(w, h) * 0.42) };
  }

  function init(targetCanvas) {
    if (initialized) return;
    initialized = true;
    loadManifest();
    canvas = targetCanvas || document.getElementById('renderCanvas');
    if (!canvas) return;
    ctx = canvas.getContext('2d', { alpha: false });
    resize();
    window.addEventListener('resize', resize);

    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      zoom = Math.max(20, Math.min(120, zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
    }, { passive: false });

    canvas.addEventListener('pointerdown', e => {
      dragMoved = false;
      dragStart = { x: e.clientX, y: e.clientY };
      if (e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey)) {
        dragging = true;
        userPanned = true;
        camStart = { x: camX, z: camZ };
        canvas.setPointerCapture?.(e.pointerId);
      }
    });

    canvas.addEventListener('pointermove', e => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      hoverWorld = screenToWorld(sx, sy);
      if (dragging && dragStart && camStart) {
        const dx = e.clientX - dragStart.x, dy = e.clientY - dragStart.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) dragMoved = true;
        camX = camStart.x - dx / zoom;
        camZ = camStart.z + dy / zoom;
      } else if (dragStart) {
        if (Math.abs(e.clientX - dragStart.x) + Math.abs(e.clientY - dragStart.y) > 5) dragMoved = true;
      }
    });

    canvas.addEventListener('pointerup', e => {
      if (dragging) {
        dragging = false;
        dragStart = null;
        return;
      }
      if (e.button === 0 && !dragMoved) {
        const rect = canvas.getBoundingClientRect();
        handleClick(e.clientX - rect.left, e.clientY - rect.top, e);
      }
      dragStart = null;
    });

    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('dblclick', () => { userPanned = false; });
  }

  function handleClick(sx, sy, e) {
    const st = window.TABLEFOLK_STATE;
    if (!st) return;

    for (let i = screenHits.length - 1; i >= 0; i--) {
      const h = screenHits[i];
      if (Math.hypot(sx - h.x, sy - h.y) <= h.r) {
        if (h.kind === 'char') { window.tablefolkSelectCharacter?.(h.ref); return; }
        if (h.kind === 'prop' && !e.altKey) {
          const p = getPos(h.ref) || { x: 0, y: 0, z: 0 };
          if (window.tablefolkPlay?.clickUse?.({ hit: true, pickedMesh: h.ref, pickedPoint: p })) return;
        }
      }
    }

    const w = screenToWorld(sx, sy);
    const av = st.playerAvatar;
    if (av && !e.altKey && !st.npcBusy && !av.defeated && !av.turnMove && !av.falling) {
      const W = window.TABLEFOLK_WORLD || { halfW: 12, halfH: 12 };
      const bx = (W.halfW || 12) - 1, bz = (W.halfH || 12) - 1;
      const tx = Math.max(-bx, Math.min(bx, Math.round(w.x)));
      const tz = Math.max(-bz, Math.min(bz, Math.round(w.z)));
      userPanned = false;
      window.tablefolkWalk?.(av, { type: 'coord', x: tx, z: tz });
      return;
    }
    camX = w.x; camZ = w.z;
  }

  function draw() {
    if (!ctx || !canvas) return;
    resize();
    const st = window.TABLEFOLK_STATE || {};
    const W = window.TABLEFOLK_WORLD || { w: 24, h: 24, halfW: 12, halfH: 12 };
    const halfW = W.halfW || 12, halfH = W.halfH || 12;

    if (!userPanned) {
      const focus = st.playerAvatar || st.selected || (st.characters && st.characters[0]);
      const fp = getPos(focus);
      if (fp) {
        camX += (fp.x - camX) * 0.16;
        camZ += (fp.z - camZ) * 0.16;
      }
    }

    // Background
    ctx.fillStyle = '#181614';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const scn = window.tablefolkScenario?.current?.() || window.tablefolkScenario?.current || null;
    const terr = window.tablefolkTerrain;
    const cellLayer = typeof terr?.layerAt === 'function' ? (x, z) => terr.layerAt(x, z) : null;
    const roomSet = new Set();
    for (const r of window.tablefolkRoofs?.findRooms?.()?.rooms || []) {
      for (const c of r.cells || []) roomSet.add(String(c));
    }

    const defaultFloor = scn?.floor && LAYER_TO_FLOOR[scn.floor]
      ? LAYER_TO_FLOOR[scn.floor]
      : (scn?.map?.kind === 'interior' || scn?.map?.kind === 'dungeon' || terr?.mode === 'rock' ? 'stone' : 'grass');

    // 1. Illustrated Floor Tiles
    for (let z = -halfH; z <= halfH; z++) {
      for (let x = -halfW; x <= halfW; x++) {
        const [sx, sy] = worldToScreen(x - 0.5, z + 0.5);
        if (sx + zoom < 0 || sx > canvas.width || sy + zoom < 0 || sy > canvas.height) continue;
        const rawL = cellLayer ? cellLayer(x, z) : null;
        const floorKey = (rawL && LAYER_TO_FLOOR[rawL]) || (roomSet.has(x + ',' + z) ? (scn?.floor ? (LAYER_TO_FLOOR[scn.floor] || 'wood') : 'wood') : defaultFloor);
        const ft = tileFor('floors', floorKey);
        if (ft) {
          ctx.drawImage(ft.im, sx, sy, zoom + 0.7, zoom + 0.7);
        } else {
          ctx.fillStyle = FLOOR_FALLBACK[floorKey] || '#456138';
          ctx.fillRect(sx, sy, zoom + 0.7, zoom + 0.7);
        }
      }
    }

    // Subtle tabletop grid lines
    const [bx0, by0] = worldToScreen(-halfW - 0.5, halfH + 0.5);
    const [bx1, by1] = worldToScreen(halfW + 0.5, -halfH - 0.5);
    if (zoom >= 24) {
      ctx.strokeStyle = 'rgba(0,0,0,0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = -halfW; x <= halfW + 1; x++) {
        const [sx] = worldToScreen(x - 0.5, 0);
        ctx.moveTo(sx, by0); ctx.lineTo(sx, by1);
      }
      for (let z = -halfH; z <= halfH + 1; z++) {
        const [, sy] = worldToScreen(0, z + 0.5);
        ctx.moveTo(bx0, sy); ctx.lineTo(bx1, sy);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(217,174,111,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);

    // 2. Walls (architectural top-down blocks matching builder map)
    const wallMat = scn?.walls === 'wood' ? { top: '#593d26', rim: '#8f6b48' } : { top: '#43403c', rim: '#7b746a' };
    for (const b of st.blocks || []) {
      if (!b || b.isDisposed?.() || b.isVisible === false) continue;
      const p = getPos(b);
      if (!p) continue;
      const [sx, sy] = worldToScreen(p.x - 0.5, p.z + 0.5);
      if (sx + zoom < 0 || sx > canvas.width || sy + zoom < 0 || sy > canvas.height) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.fillRect(sx + 3, sy + 4, zoom, zoom);
      ctx.fillStyle = wallMat.top;
      ctx.fillRect(sx, sy, zoom + 0.6, zoom + 0.6);
      ctx.strokeStyle = wallMat.rim;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx + 1, sy + 1, zoom - 2, zoom - 2);
    }

    // 3. Props & Characters sorted north-to-south (descending Z so foreground overlaps cleanly)
    const drawables = [];
    for (const pr of st.props || []) {
      if (!pr || pr.isDisposed?.() || pr.isEnabled?.() === false) continue;
      const p = getPos(pr); if (!p) continue;
      drawables.push({ kind: 'prop', z: p.z, p, ref: pr });
    }
    for (const ch of st.characters || []) {
      const p = getPos(ch); if (!p) continue;
      drawables.push({ kind: 'char', z: p.z - 0.05, p, ref: ch });
    }
    drawables.sort((a, b) => b.z - a.z);

    screenHits = [];
    hoverLabel = '';

    for (const d of drawables) {
      if (d.kind === 'prop') {
        const name = getPropName(d.ref);
        const rot = d.ref.rotation?.y || 0;
        const isHover = hoverWorld && Math.hypot(hoverWorld.x - d.p.x, hoverWorld.z - d.p.z) < 0.6;
        if (isHover) hoverLabel = `${name.replace(/_/g, ' ')} (${Math.round(d.p.x)}, ${Math.round(d.p.z)})`;
        const hit = drawSprite('objects', name, d.p.x, d.p.z, rot, isHover);
        if (hit) {
          screenHits.push({ x: hit.cx, y: hit.cy, r: hit.r, kind: 'prop', ref: d.ref, label: name });
        } else {
          const [sx, sy] = worldToScreen(d.p.x, d.p.z);
          const r = Math.max(8, zoom * 0.28);
          ctx.fillStyle = '#7c6248';
          ctx.strokeStyle = isHover ? '#ffd34d' : '#d9ae6f';
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          screenHits.push({ x: sx, y: sy, r: r + 6, kind: 'prop', ref: d.ref, label: name });
        }
      } else {
        const ch = d.ref;
        const isPlayer = ch === st.playerAvatar || ch.isPlayer;
        const isSelected = ch === st.selected;
        const [sx, sy] = worldToScreen(d.p.x, d.p.z);
        const isHover = hoverWorld && Math.hypot(hoverWorld.x - d.p.x, hoverWorld.z - d.p.z) < 0.7;
        const label = (ch.name || ch.id || '?') + (ch.thinking ? ' …' : '');
        if (isHover) hoverLabel = `${ch.name || ch.id}${ch.anim ? ' · ' + ch.anim : ''}`;

        // Ground selection / player ring
        if (isSelected || isPlayer) {
          ctx.strokeStyle = isSelected ? '#5ce1e6' : '#e8c26b';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(sx, sy + zoom * 0.14, zoom * 0.44, zoom * 0.22, 0, 0, Math.PI * 2);
          ctx.stroke();
        }

        const tileName = getCharTileName(ch);
        const hit = drawSprite('characters', tileName, d.p.x, d.p.z, 0, isSelected, 1.08);
        if (!hit) {
          const r = Math.max(12, zoom * 0.36);
          ctx.fillStyle = isPlayer ? '#c9973e' : '#4a7ba8';
          ctx.strokeStyle = '#f2ece1';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        screenHits.push({ x: sx, y: sy, r: Math.max(20, zoom * 0.48), kind: 'char', ref: ch, label });

        // Crisp nameplate pill
        ctx.font = '600 11px system-ui, sans-serif';
        const tw = ctx.measureText(label).width + 12;
        const py = sy - zoom * 0.62;
        ctx.fillStyle = 'rgba(20,18,15,0.84)';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(sx - tw * 0.5, py, tw, 17, 6);
        else ctx.rect(sx - tw * 0.5, py, tw, 17);
        ctx.fill();
        ctx.strokeStyle = isSelected ? '#5ce1e6' : isPlayer ? '#e8c26b' : 'rgba(255,255,255,0.24)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#f2ece1';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, sx, py + 9);
      }
    }

    // Bottom-left readout
    const hud = hoverLabel || (hoverWorld ? `Tile (${Math.round(hoverWorld.x)}, ${Math.round(hoverWorld.z)}) · Click to walk/select · Right-drag pan · Scroll zoom` : '2D Tiles (0 GPU) · Click to walk/select · Right-drag pan · Scroll zoom');
    ctx.font = '12px system-ui, sans-serif';
    const hw = ctx.measureText(hud).width + 18;
    ctx.fillStyle = 'rgba(20,18,15,0.78)';
    ctx.fillRect(14, canvas.height - 34, hw, 24);
    ctx.fillStyle = '#dcd3c4';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(hud, 23, canvas.height - 22);
  }

  window.tablefolkCpu2D = { init, draw, resize };
})();
