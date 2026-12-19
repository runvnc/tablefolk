// dragon-things.js -- everything built in code for the grey-box version: Auntie, the crate and the egg, the bolts,
// the plate, the forge's glow, houses on fire; and the sounds made in Web Audio (footsteps, the bell, the cry).
import { PLACES as P, HIDES } from './dragon-core.js';

export function createThings(api) {
  const W = window, B = api.BABYLON, S = () => api.scene, M = B.MeshBuilder, C3 = (r, g, b) => new B.Color3(r, g, b), V = (x, y, z) => new B.Vector3(x, y, z);
  const mats = {}, fires = [], extra = []; let root = null, sheets = null, arm = null, crate = null, lid = null, egg = null, eggMat = null, eggLight = null, plate = null, boltPile = null, forgeL = null, ceil = null, built = false, straw = null, revealed = false, beacon = null, creakAt = 0, hammerAt = 0, lastHaul = -1;
  const mat = (n, c, o = {}) => mats[n] ||= (() => { const m = new B.PBRMaterial('dm_' + n, S()); m.albedoColor = C3(...c); m.roughness = o.rough ?? .85; m.metallic = o.metal ?? 0; if (o.glow) m.emissiveColor = C3(...o.glow); return m; })();
  const shade = m => { try { W.addShadow?.(m); } catch {} m.receiveShadows = true; m.isPickable = false; return m; };
  const box = (w, h, d, x, y, z, m, parent) => { const b = shade(M.CreateBox('dm_box', { width: w, height: h, depth: d }, S())); b.position.set(x, y, z); b.material = m; b.parent = parent; return b; };
  const cyl = (d, h, x, y, z, m, parent, rx = 0, rz = 0) => { const b = shade(M.CreateCylinder('dm_cyl', { diameter: d, height: h, tessellation: 14 }, S())); b.position.set(x, y, z); b.rotation.set(rx, 0, rz); b.material = m; b.parent = parent; return b; };
  const floor = () => api.state.terrainTopY ?? 0;

  function build() {
    if (built) return; built = true; const wood = mat('wood', [.23, .14, .075]), dark = mat('dark', [.12, .075, .045]), iron = mat('iron', [.16, .16, .18], { metal: .7, rough: .5 }), cloth = mat('cloth', [.86, .84, .78]);
    cloth.backFaceCulling = false;
    // Auntie: a ballista on four wheels, facing south down the road
    root = new B.TransformNode('dm_auntie', S());
    for (const x of [-.55, .55]) box(.18, .2, 2.5, x, .55, 0, wood, root);
    for (const z of [-1, 0, 1]) box(1.3, .16, .18, 0, .55, z, wood, root);
    for (const x of [-.78, .78]) for (const z of [-.85, .85]) { cyl(.8, .12, x, .4, z, dark, root, 0, Math.PI / 2); cyl(.2, .2, x, .4, z, iron, root, 0, Math.PI / 2); }
    for (const x of [-.4, .4]) box(.14, 1, .14, x, 1.1, .4, wood, root);
    box(1, .14, .2, 0, 1.6, .4, wood, root); box(.22, .16, 2.6, 0, 1.35, .1, wood, root).rotation.x = -.08;
    arm = new B.TransformNode('dm_arm', S()); arm.parent = root; arm.position.set(0, 1.45, .9);
    for (const s of [-1, 1]) { const b = box(1.15, .12, .14, s * .62, 0, -.12, dark, arm); b.rotation.y = s * .32; box(.03, .03, 1.15, s * .6, .04, -.75, cloth, arm).rotation.y = s * 1.02; }
    cyl(.2, 1, 0, .9, -1.1, dark, root, 0, Math.PI / 2); for (const x of [-.6, .6]) box(.06, .55, .06, x, .9, -1.1, iron, root);
    for (const x of [-.45, .45]) cyl(.05, 1.7, x, .5, 2, mat('rope', [.5, .4, .25]), root, Math.PI / 2 - .15);
    sheets = new B.TransformNode('dm_sheets', S()); sheets.parent = root;
    for (const [x, y, z, ry, w, h] of [[0, 1.5, .55, 0, 1.2, 1], [.75, 1.15, -.2, Math.PI / 2, 1.5, .95], [-.75, 1.15, .1, Math.PI / 2, 1.3, .85]]) { const p = shade(M.CreatePlane('dm_sheet', { width: w, height: h, sideOrientation: B.Mesh.DOUBLESIDE }, S())); p.position.set(x, y, z); p.rotation.y = ry; p.material = cloth; p.parent = sheets; }
    // the crate: somebody else's, the size of a good cheese and its straw
    crate = new B.TransformNode('dm_crate', S()); crate.scaling.setAll(.72); for (const y of [.06, .27, .48]) for (const [x, z, w, d] of [[0, .28, .6, .04], [0, -.28, .6, .04], [.28, 0, .04, .6], [-.28, 0, .04, .6]]) box(w, .17, d, x, y, z, wood, crate); box(.56, .04, .56, 0, .02, 0, dark, crate);
    lid = box(.62, .05, .62, 0, .58, 0, wood, crate); straw = cyl(.48, .3, 0, .18, 0, mat('straw', [.6, .47, .2]), crate);
    egg = shade(M.CreateSphere('dm_egg', { diameterX: .36, diameterY: .48, diameterZ: .36, segments: 20 }, S())); eggMat = new B.PBRMaterial('dm_egg', S()); eggMat.albedoColor = C3(.5, .16, .1); eggMat.roughness = .38; eggMat.metallic = .1; egg.material = eggMat; egg.setEnabled(false);
    eggLight = api.light(0, 0, { y: .5, color: [1, .5, .2], intensity: 0, range: 4 });
    plate = new B.TransformNode('dm_plate', S()); cyl(.8, .05, 0, .03, 0, mat('pewter', [.5, .5, .52], { metal: .6, rough: .45 }), plate); const bird = shade(M.CreateSphere('dm_goose', { diameterX: .46, diameterY: .3, diameterZ: .34, segments: 12 }, S())); bird.material = mat('goose', [.55, .28, .1], { rough: .5 }); bird.position.y = .2; bird.parent = plate; plate.goose = bird; for (const s of [-1, 1]) cyl(.07, .24, .2, .26, s * .1, mat('goose', []), plate, .5 * s, .9); plate.setEnabled(false);
    boltPile = [0, 1].map(i => { const n = new B.TransformNode('dm_bolt', S()); cyl(.1, 1.7, 0, 0, 0, wood, n, Math.PI / 2); cyl(.16, .3, 0, 0, .95, iron, n, Math.PI / 2); n.position.set(P.smithy.x + 1.2, floor() + .12, P.smithy.z - 1.2 + i * .35); n.rotation.y = 1.1; n.setEnabled(false); return n; });
    forgeL = api.light(P.smithy.x - 2, P.smithy.z + 1, { y: 1.1, color: [1, .42, .12], intensity: 0, range: 7 });
    const coals = box(1, .7, .9, P.smithy.x - 3, .35 + floor(), P.smithy.z + 2, mat('brick', [.2, .15, .13]), null); extra.push(coals); const c2 = box(.8, .06, .7, P.smithy.x - 3, .73 + floor(), P.smithy.z + 2, mat('coal', [.05, .04, .04]), null); extra.push(c2);
    // the Goose's ceiling and the window's lintel: seen only from inside, in first person (from above, the room stays open)
    ceil = new B.TransformNode('dm_ceiling', S()); const pl = box(8.4, .08, 10.4, 13.5, 2.3 + floor(), 2, mat('ceiling', [.16, .105, .06]), ceil); pl.receiveShadows = false; for (let z = -2; z <= 6; z += 2) box(8.4, .2, .2, 13.5, 2.18 + floor(), z, dark, ceil); box(.5, .55, 3.4, 9, 2.2 + floor(), 0, wood, ceil); box(.34, .12, 3.2, 9, .78 + floor(), 0, wood, ceil); ceil.setEnabled(false);
    beacon = shade(M.CreateTorus('dm_mark', { diameter: 1.1, thickness: .05, tessellation: 32 }, S())); beacon.material = mat('mark', [1, .75, .25], { glow: [1, .65, .2] }); beacon.setEnabled(false);
  }
  const ceiling = on => { ceil?.setEnabled(on); };
  const auntie = { at: k => ({ x: P.auntieStart.x + (P.auntieGreen.x - P.auntieStart.x) * k, z: P.auntieStart.z + (P.auntieGreen.z - P.auntieStart.z) * k }) };
  // ---- every tick: where things are, from the facts
  let L = null, who = {};
  function update(l, w) { L = l; who = w; if (!built) return; const me = api.state.playerAvatar, p = me ? (me.logicalPos || me.root.position) : null; ceil.setEnabled(!!(api.state.firstPerson && p && p.x > 9 && p.x < 18 && p.z > -3 && p.z < 7)); }
  const frame = S().onBeforeRenderObservable.add(() => {
    if (!built || !L) return; const t = performance.now() / 1000, f = floor(), a = auntie.at(L.haul);
    root.position.set(a.x, f, a.z); sheets.setEnabled(L.sheets); if (L.sheets) sheets.getChildMeshes().forEach((m, i) => { m.rotation.x = Math.sin(t * 1.3 + i) * .07; });
    const carrier = L.crate === 'player' ? who.player : L.crate === 'farthing' ? who.farthing : null;
    crate.setEnabled(L.crate !== 'none' && !(L.crate === 'farthing' && who.farthing?._gone));
    if (carrier?.root) { const y = carrier.root.rotation.y, q = carrier.root.position, back = L.crate === 'player' ? .3 : -.4; crate.position.set(q.x + Math.sin(y) * back, q.y + (L.crate === 'player' ? .62 : .5), q.z + Math.cos(y) * back); crate.rotation.y = y; crate.setEnabled(!(api.state.firstPerson && L.crate === 'player')); }
    beacon.setEnabled(revealed && L.crate === 'hidden'); if (revealed) { beacon.position.set(crate.position.x, f + .06 + Math.sin(t * 2) * .03, crate.position.z); }
    // the egg glows with its warmth, and beats
    const e = L.egg, beat = Math.pow(Math.max(0, Math.sin(t * (2 + e.warm * 2.4))), 8); let at = null;
    if (e.where === 'open' && L.eggAt) at = [L.eggAt.x, f + .42, L.eggAt.z]; else if (e.where === 'hearth') at = [P.hearth.x + .25, f + .26, P.hearth.z]; else if (e.where === 'player' && who.player) { const y = who.player.root.rotation.y, q = who.player.root.position; at = [q.x - Math.sin(y) * .36, q.y + .78, q.z - Math.cos(y) * .36]; } else if (e.where === 'given' && heldBy) { const y = heldBy.root.rotation.y, q = heldBy.root.position; at = [q.x - Math.sin(y) * 3, q.y + 1.5, q.z - Math.cos(y) * 3]; }
    egg.setEnabled(!!at && !(api.state.firstPerson && e.where === 'player' && false)); if (at) { egg.position.set(...at); eggMat.emissiveColor = C3(.55 * e.warm * (.5 + beat * .7), .17 * e.warm * (.5 + beat * .6), .03 * e.warm); eggLight.position.set(at[0], at[1] + .2, at[2]); eggLight.intensity = 1.6 * e.warm * (.6 + beat * .6); } else eggLight.intensity = 0;
    const sup = L.plate === 1 && who.player ? [who.player.root.position.x - Math.sin(who.player.root.rotation.y) * .45, f + .75, who.player.root.position.z - Math.cos(who.player.root.rotation.y) * .45] : L.supper ? [L.supper.x, f + .02, L.supper.z] : null; plate.setEnabled(!!sup); if (sup) plate.position.set(...sup);
    if (forgeL) forgeL.intensity += ((forgeOn ? 3.4 * (.85 + Math.sin(t * 9) * .1) : 0) - forgeL.intensity) * .08; if (mats.coal) mats.coal.emissiveColor = C3(Math.min(1, forgeL.intensity * .3), forgeL.intensity * .08, 0);
    for (const x of fires) x.light.intensity = 5 + Math.sin(t * 11 + x.k) * .9 + Math.sin(t * 23) * .5;
  });
  let heldBy = null, forgeOn = false;
  function give(where) { revealed = false; lid.position.set(0, .58, 0); lid.rotation.set(0, 0, 0); if (where === 'none') crate.setEnabled(false); }
  function open(p) { crate.position.set(p.x, floor(), p.z); lid.position.set(.5, .1, .35); lid.rotation.set(0, .4, 1.1); }
  function hideAt(n) { const h = HIDES[n]; crate.position.set(h.x, floor(), h.z); }

  // ---- fire: a house burns, or it does not
  let tex = null; const flame = () => { if (tex) return tex; tex = new B.DynamicTexture('dm_flame', 64, S(), false); const c = tex.getContext(), g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.4, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); tex.hasAlpha = true; tex.update(); return tex; };
  function burn(id, b) {
    const out = { ps: [], k: fires.length * 2 }, spots = [[-2.6, -3], [2, -2], [-1.5, 2.5], [2.4, 3], [0, 0]], C4 = (...a) => new B.Color4(...a);
    for (const [dx, dz] of spots) for (const smoke of [false, true]) { if (smoke && dx < 0) continue;
      const ps = new B.ParticleSystem('dm_fire', smoke ? 90 : 260, S()); Object.assign(ps, { particleTexture: flame(), emitter: V(b.x + dx, floor() + (smoke ? 2.6 : 1.5), b.z + dz), minEmitBox: V(-1, -.4, -1), maxEmitBox: V(1, .3, 1), minSize: smoke ? 1.2 : .5, maxSize: smoke ? 2.8 : 1.4, minLifeTime: smoke ? 1.6 : .45, maxLifeTime: smoke ? 3.2 : 1.1, emitRate: smoke ? 22 : 170, blendMode: smoke ? B.ParticleSystem.BLENDMODE_STANDARD : B.ParticleSystem.BLENDMODE_ADD, gravity: V(.3, smoke ? .9 : 2.4, 0), direction1: V(-.3, 1, -.3), direction2: V(.3, 1.6, .3), minEmitPower: .5, maxEmitPower: 1.5,
        color1: smoke ? C4(.1, .09, .09, .5) : C4(1, .6, .18, 1), color2: smoke ? C4(.18, .14, .12, .4) : C4(1, .3, .05, 1), colorDead: smoke ? C4(.1, .1, .1, 0) : C4(.25, .04, 0, 0) }); ps.start(); out.ps.push(ps); }
    out.light = api.light(b.x, b.z, { y: 4, color: [1, .5, .2], intensity: 5, range: 15 }); fires.push(out);
  }

  // ---- the bolt in the air
  function shoot(from, to, straight) {
    return new Promise(done => { const n = new B.TransformNode('dm_shot', S()); cyl(.1, 1.7, 0, 0, 0, mats.wood, n, Math.PI / 2); cyl(.16, .3, 0, 0, .95, mats.iron, n, Math.PI / 2); sound.twang(); const t0 = performance.now(), d = Math.hypot(to.x - from.x, to.z - from.z), T = Math.max(260, d * 34), yaw = Math.atan2(to.x - from.x, to.z - from.z); n.rotation.y = yaw; if (arm) { arm.scaling.z = .6; setTimeout(() => { arm.scaling.z = 1; }, 900); }
      const o = S().onBeforeRenderObservable.add(() => { const k = Math.min(1, (performance.now() - t0) / T), bend = straight ? 0 : Math.sin(k * Math.PI) * 2.2; n.position.set(from.x + (to.x - from.x) * k + Math.cos(yaw) * bend, floor() + 1.5 + Math.sin(k * Math.PI) * .6, from.z + (to.z - from.z) * k - Math.sin(yaw) * bend); n.rotation.y = yaw + (straight ? 0 : Math.cos(k * Math.PI) * .7); if (k >= 1) { S().onBeforeRenderObservable.remove(o); sound.thump(1); setTimeout(() => n.dispose(), 1500); done(straight); } }); });
  }
  function mugs(p) { for (let i = 0; i < 5; i++) { const m = cyl(.16, .2, p.x - .4 + i * .2, floor() + 1, p.z + .5, mat('pewter', [.5, .5, .52], { metal: .6, rough: .45 }), null), last = i === 4, vx = (Math.random() - .5) * 1.6, t0 = performance.now() + i * 130; const o = S().onBeforeRenderObservable.add(() => { const t = (performance.now() - t0) / 1000; if (t < 0) return; const b = last ? Math.abs(Math.sin(t * 5)) * Math.exp(-t * .9) : Math.max(0, 1 - t * t * 5); m.position.y = floor() + .1 + b; m.position.x += vx * .004; m.rotation.z = t * 4; if (t > (last ? 4 : 2.4)) { S().onBeforeRenderObservable.remove(o); m.dispose(); } }); setTimeout(() => { api.sound('hitBlunt', p); sound.clink(last); }, 450 + i * 130); } }

  // ---- sounds, synthesized on the game's own audio context (silent while it is muted)
  const A = () => W.tablefolkSfx?.context?.() || null;
  function tone(f0, f1, dur, gain, type = 'sine', when = 0) { const a = A(); if (!a) return; const { ctx, master } = a, o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + when; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(8, f1), t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .012); g.gain.exponentialRampToValueAtTime(.0008, t + dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .05); }
  function hiss(dur, gain, freq, when = 0) { const a = A(); if (!a) return; const { ctx, master, noise } = a, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime + when; s.buffer = noise; s.loop = true; f.type = 'lowpass'; f.frequency.value = freq; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + dur * .2); g.gain.exponentialRampToValueAtTime(.0008, t + dur); s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + .05); }
  const sound = {
    thump: (v = 1) => { tone(74, 28, .42, .85 * v); hiss(.3, .35 * v, 180); if (v > .4) tone(2100, 1900, .25, .03 * v, 'triangle', .05); },
    bell: (v = 1, cut) => { for (const [m, g] of [[1, .4], [2.01, .22], [2.76, .16], [5.4, .07]]) tone(430 * m, 428 * m, cut ? .5 : 2.6, g * v); if (!cut) for (const [m, g] of [[1, .4], [2.76, .16]]) tone(430 * m, 428 * m, 2.6, g * v, 'sine', 1.1); },
    chime: () => { for (let i = 0; i < 9; i++) tone(1900 + (i % 4) * 260, 1800 + (i % 4) * 250, .3, .05, 'triangle', i < 5 ? i * .07 : 1 + i * .07); },
    clink: last => tone(last ? 2400 : 1700 + Math.random() * 500, 1500, last ? .5 : .16, .13, 'triangle'), twang: () => { tone(150, 60, .5, .5, 'sawtooth'); hiss(.35, .4, 900); },
    growl: () => { tone(52, 34, 1.5, .5, 'sawtooth'); hiss(1.3, .25, 240); }, roar: () => { tone(120, 40, 1.8, .6, 'sawtooth'); hiss(1.8, .6, 700); },
    cry: () => { tone(880, 620, .7, .12); tone(940, 560, .9, .1, 'sine', .85); }, heart: () => { for (const t of [0, .28, 1.1, 1.38]) tone(62, 40, .22, .6, 'sine', t); }, moo: () => { tone(150, 105, 1.3, .3, 'sawtooth'); hiss(1.1, .06, 500); }, whoosh: () => hiss(1.6, .5, 500),
  };
  const creak = () => { if (performance.now() - creakAt < 1400) return; creakAt = performance.now(); tone(190, 120, .5, .1, 'sawtooth'); sound.thump(.25); };
  const hammer = () => { if (!forgeOn || performance.now() - hammerAt < 1250) return; hammerAt = performance.now(); tone(1300, 1180, .35, .12, 'triangle'); const g = api.state.characters.find(c => c.id === 'hodge'); if (g && !g.turnMove) { try { W.tablefolkBodies?.playClip(g, 'hammer', { loop: false }); } catch {} } };
  let baseReset = () => {};
  return {
    build, sound, auntie, ceiling, update, give, open, hideAt, burn, shoot, mugs, creak, hammer, reveal: on => { revealed = on; }, forge: on => { forgeOn = on; }, bolts: b => boltPile?.forEach((n, i) => n.setEnabled(b.straight + b.bent > i)), held: g => { heldBy = g; }, eaten: () => { if (plate?.goose) plate.goose.setEnabled(false); },
    reset() { for (const f of fires.splice(0)) { for (const p of f.ps) { p.stop(); p.dispose(false); } f.light.dispose(); } forgeOn = false; heldBy = null; revealed = false; if (plate?.goose) plate.goose.setEnabled(true); boltPile?.forEach(n => n.setEnabled(false)); if (lid) give('none'); ceiling(false); baseReset(); },
    dispose() { this.reset(); S().onBeforeRenderObservable.remove(frame); for (const n of [root, crate, egg, plate, ceil, beacon, ...(boltPile || []), ...extra]) try { n?.dispose(false, false); } catch {} try { eggLight?.dispose(); forgeL?.dispose(); tex?.dispose(); } catch {} for (const m of Object.values(mats)) m.dispose(); eggMat?.dispose(); built = false; },
  };
}
