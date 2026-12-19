// keeper-furnace.js: the Academy's furnace, the thing a dungeon must not lose: a fat iron boiler with a face. It breathes
// (the belly swells, the embers brighten, a puff of smoke), looks about, blinks, chews what gold it is fed, and shows how
// it is: whole, it grins and rumbles; hurt, the eyes narrow, the fire sinks to a sullen red, it coughs soot and wheezes.
// Drawn in code (no model file). makeFurnace({ B, scene, x, z, top }) -> { parts, tick(t, hp) -> { breath, ph, heat },
// feed(), hurt(), dispose() }; breathSound(ctx, out, t, { strength, hp }) plays one breath and returns its length.
export function makeFurnace({ B, scene: S, x, z, top }) {
  const V = B.Vector3, C3 = B.Color3, MB = B.MeshBuilder, parts = [], own = [];
  const node = new B.TransformNode('keeper_furnace', S); node.position.set(x, top + .42, z);
  // it leans back a little: the player looks down on it, and it looks up at the player (south is +z)
  const body = new B.TransformNode('keeper_furnace_body', S); body.parent = node; body.rotation.x = -.5;
  const std = (name, d, s = .3, p = 40) => { const m = new B.StandardMaterial('keeper_f_' + name, S); m.diffuseColor = new C3(...d); m.specularColor = new C3(s, s, s); m.specularPower = p; own.push(m); return m; };
  const add = (m, mat, parent = body) => { m.material = mat; m.parent = parent; m.isPickable = false; parts.push(m); return m; };
  // iron: dark, mottled, with rows of rivets
  const tex = new B.DynamicTexture('keeper_f_iron_t', { width: 512, height: 256 }, S, true), c = tex.getContext(); own.push(tex);
  c.fillStyle = '#4a4c58'; c.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 900; i++) { const v = Math.random(); c.fillStyle = v < .5 ? 'rgba(20,20,28,.16)' : v < .85 ? 'rgba(150,152,170,.1)' : 'rgba(150,80,40,.16)'; c.beginPath(); c.arc(Math.random() * 512, Math.random() * 256, 2 + Math.random() * 12, 0, 7); c.fill(); }
  for (const y of [52, 204]) for (let i = 0; i < 24; i++) { const q = i * 512 / 24 + 10; c.fillStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.arc(q + 1.5, y + 2, 5, 0, 7); c.fill(); c.fillStyle = '#9296a6'; c.beginPath(); c.arc(q, y, 4, 0, 7); c.fill(); }
  tex.update();
  const iron = std('iron', [.62, .6, .62], .18, 30); iron.diffuseTexture = tex; iron.emissiveColor = new C3(.05, .05, .06);
  const brass = std('brass', [.42, .27, .09], .25, 40); brass.emissiveColor = new C3(.05, .03, .005);
  const dark = std('dark', [.06, .05, .05], .1), hot = std('hot', [0, 0, 0], 0), eyeM = std('eye', [0, 0, 0], 0), copper = std('copper', [.34, .16, .08], .25, 40), tooth = std('tooth', [.1, .1, .12], .2, 30);
  hot.disableLighting = eyeM.disableLighting = true;
  // the belly: a lathe, wide at the hips
  const prof = [[0, -.1], [.5, -.08], [.72, .1], [.82, .4], [.78, .72], [.6, 1.0], [.36, 1.16], [.3, 1.2], [0, 1.22]].map(([r, y]) => new V(r, y, 0));
  const belly = add(MB.CreateLathe('keeper_f_belly', { shape: B.Curve3.CreateCatmullRomSpline(prof, 5).getPoints(), tessellation: 36, sideOrientation: B.Mesh.DOUBLESIDE }, S), iron);
  for (const [d, y] of [[1.6, .2], [1.22, 1.01]]) add(MB.CreateTorus('keeper_f_band', { diameter: d, thickness: .08, tessellation: 40 }, S), brass, belly).position.y = y;
  // the mouth: a wide fire door with a grate for teeth, the embers behind it
  const face = new B.TransformNode('keeper_f_face', S); face.parent = body; face.position.set(0, .46, .72);
  const fire = new B.DynamicTexture('keeper_f_fire_t', { width: 128, height: 64 }, S, false), fc = fire.getContext(); own.push(fire);
  hot.emissiveTexture = fire; hot.emissiveColor = new C3(0, 0, 0);   // (added to the texture)
  const up = [], low = []; for (let i = 0; i <= 20; i++) { const u = i / 20 * 2 - 1; up.push(new V(u * .5, .1 - .02 * u * u, .12 - .2 * u * u)); low.push(new V(u * .5, -.24 + .26 * u * u, .16 - .22 * u * u)); }
  add(MB.CreateRibbon('keeper_f_mouth', { pathArray: [up, low], sideOrientation: B.Mesh.DOUBLESIDE }, S), hot, face);
  add(MB.CreateTube('keeper_f_lip', { path: [...up, ...low.slice().reverse(), up[0]], radius: .045, tessellation: 8 }, S), brass, face);
  for (let i = -3; i <= 3; i++) { const u = i / 3.6, g = add(MB.CreateCylinder('keeper_f_tooth', { diameter: .055, height: .34 - .2 * u * u, tessellation: 8 }, S), tooth, face); g.position.set(u * .5, -.065 + .12 * u * u, .19 - .22 * u * u); }
  // the eyes: two portholes with lids, a pupil that looks about
  const eyes = [-1, 1].map(s => {
    const e = new B.TransformNode('keeper_f_eye', S); e.parent = body; e.position.set(s * .25, .86, .66); e.rotation.x = -.35;
    add(MB.CreateTorus('keeper_f_rim', { diameter: .3, thickness: .06, tessellation: 24 }, S), brass, e).rotation.x = Math.PI / 2;
    add(MB.CreateSphere('keeper_f_glass', { diameter: .27, segments: 12 }, S), eyeM, e).scaling.z = .45;
    const pupil = add(MB.CreateSphere('keeper_f_pupil', { diameter: .1, segments: 8 }, S), dark, e); pupil.position.z = .06; pupil.scaling.z = .4;
    const lid = add(MB.CreateSphere('keeper_f_lid', { diameter: .33, segments: 12, slice: .5 }, S), iron, e); lid.scaling.z = .75;
    const brow = add(MB.CreateBox('keeper_f_brow', { width: .36, height: .06, depth: .08 }, S), tooth, e); brow.position.set(0, .2, .02);
    return { e, pupil, lid, brow, s };
  });
  // the crooked chimney; two pipe arms; four feet
  const chim = new B.TransformNode('keeper_f_chim', S); chim.parent = body; chim.position.set(.12, 1.14, -.12);
  add(MB.CreateTube('keeper_f_flue', { path: [new V(0, 0, 0), new V(.02, .22, -.02), new V(.12, .4, 0), new V(.12, .62, .02)], radius: .13, tessellation: 14, cap: 2 }, S), iron, chim);
  add(MB.CreateTorus('keeper_f_flue_rim', { diameter: .3, thickness: .07, tessellation: 20 }, S), brass, chim).position.set(.12, .62, .02);
  const arms = [-1, 1].map(s => { const a = new B.TransformNode('keeper_f_arm', S); a.parent = body; a.position.set(s * .72, .62, 0); add(MB.CreateTube('keeper_f_pipe', { path: B.Curve3.CreateCatmullRomSpline([new V(0, 0, 0), new V(s * .2, .1, .02), new V(s * .3, -.08, .12), new V(s * .22, -.34, .2)], 5).getPoints(), radius: .06, tessellation: 10, cap: 3 }, S), copper, a); add(MB.CreateTorus('keeper_f_cuff', { diameter: .17, thickness: .05, tessellation: 14 }, S), brass, a).position.set(s * .22, -.32, .19); return { a, s }; });
  for (const [fx, fz] of [[-.45, .4], [.45, .4], [-.45, -.4], [.45, -.4]]) { const f = add(MB.CreateSphere('keeper_f_foot', { diameter: .3, segments: 8 }, S), tooth, node); f.position.set(fx, -.02, fz); f.scaling.y = .7; }
  // smoke: grey puffs, black when it is hurt
  let smoke = null;
  try {
    smoke = new B.ParticleSystem('keeper_f_smoke', 90, S); const st = new B.DynamicTexture('keeper_f_smoke_t', 32, S, false), k = st.getContext(), gr = k.createRadialGradient(16, 16, 1, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); k.fillStyle = gr; k.fillRect(0, 0, 32, 32); st.update(); st.hasAlpha = true; own.push(st);
    smoke.particleTexture = st; smoke.emitter = new V(x, top + 2, z); smoke.minLifeTime = .9; smoke.maxLifeTime = 1.9; smoke.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
    smoke.direction1 = new V(-.15, .7, -.15); smoke.direction2 = new V(.2, 1.1, .1); smoke.minEmitPower = .3; smoke.maxEmitPower = .7; smoke.addSizeGradient(0, .14); smoke.addSizeGradient(1, .55); smoke.emitRate = 0; smoke.start();
  } catch { smoke = null; }
  // the fire behind the teeth: tongues of flame, redrawn a dozen times a second
  let drawn = 0; const lick = Array.from({ length: 9 }, (_, i) => ({ x: 8 + i * 14, p: Math.random() * 7, w: 10 + Math.random() * 8 }));
  function burn(t, hp, heat) {
    if (t - drawn < .08) return; drawn = t;
    const g = fc.createLinearGradient(0, 64, 0, 0); g.addColorStop(0, `rgb(255,${Math.round(90 + 130 * hp)},${Math.round(20 + 60 * hp * heat)})`); g.addColorStop(.5, `rgb(${Math.round(150 + 100 * heat)},${Math.round(30 + 70 * hp)},8)`); g.addColorStop(1, '#2a0602'); fc.fillStyle = g; fc.fillRect(0, 0, 128, 64);
    for (const l of lick) { const h = (18 + 30 * heat) * (.6 + .4 * Math.sin(t * 7 + l.p)) * (.35 + .65 * hp); fc.fillStyle = `rgba(255,${Math.round(120 + 110 * hp)},60,.75)`; fc.beginPath(); fc.moveTo(l.x - l.w / 2, 64); fc.quadraticCurveTo(l.x - 3, 64 - h * .6, l.x + Math.sin(t * 9 + l.p) * 4, 64 - h); fc.quadraticCurveTo(l.x + 4, 64 - h * .5, l.x + l.w / 2, 64); fc.fill(); }
    fire.update();
  }
  let fed = -9, hit = -9, blinkAt = 0, gaze = { x: 0, y: 0 }, gazeAt = 0, last = 0;
  function tick(t, hp) {
    const dt = Math.min(.1, t - last); last = t;
    const rate = .32 + (1 - hp) * .55, ph = (t * rate) % 1, chew = Math.max(0, 1 - (t - fed) / 1.6), ouch = Math.max(0, 1 - (t - hit) / .5);
    // in slowly, out with a puff; hurt, the breath is short and catches
    const breath = ph < .62 ? Math.sin(ph / .62 * Math.PI / 2) : Math.max(0, 1 - (ph - .62) / .3), wheeze = hp < .5 ? Math.sin(t * 23) * .012 * (1 - hp) : 0;
    belly.scaling.set(1 + .06 * breath + wheeze, 1 + .025 * breath - .05 * ouch, 1 + .06 * breath + wheeze); face.position.z = .72 + .05 * breath;
    node.rotation.z = Math.sin(t * .9) * .02 + ouch * Math.sin(t * 50) * .07 + chew * Math.sin(t * 16) * .03;
    face.scaling.y = 1 + chew * .35 * Math.abs(Math.sin(t * 11)) - .45 * (1 - hp);
    for (const a of arms) a.a.rotation.z = a.s * (.06 * Math.sin(t * 1.3) + .12 * breath + chew * .5 * Math.abs(Math.sin(t * 11)));
    chim.rotation.z = -.05 + .05 * Math.sin(t * 1.7) + ouch * .2;
    if (t > gazeAt) { gazeAt = t + 1.5 + Math.random() * 3; gaze = { x: (Math.random() - .5) * .13, y: (Math.random() - .5) * .08 }; }
    if (t > blinkAt + .16) blinkAt = t + 1.5 + Math.random() * 4;
    const blink = t > blinkAt && t < blinkAt + .16, shut = Math.max(blink ? 1 : 0, .25 + .45 * (1 - hp) + (chew > .2 ? .35 : 0) - (ouch > 0 ? .3 : 0));
    for (const e of eyes) { e.pupil.position.x += (gaze.x - e.pupil.position.x) * Math.min(1, dt * 9); e.pupil.position.y += (gaze.y - e.pupil.position.y) * Math.min(1, dt * 9); e.lid.rotation.x = -1.1 + shut * 1.5; e.brow.rotation.z = e.s * (.22 - .55 * (1 - hp)); }
    const heat = Math.min(1, .45 + .45 * breath + chew); burn(t, hp, heat);
    eyeM.emissiveColor.set(.75 + .25 * heat, (.28 + .42 * hp) * (.7 + .3 * heat), .06 + .1 * hp);
    if (smoke) { const puff = ph > .62 && ph < .85; smoke.emitter.set(x + .18, top + 1.95, z - .75); smoke.emitRate = puff ? 22 + 40 * (1 - hp) : chew > .3 ? 40 : 2; const g = .12 + .4 * hp; smoke.color1 = new B.Color4(g, g, g + .04, .42); smoke.color2 = new B.Color4(g * .8, g * .8, g * .85, .3); smoke.colorDead = new B.Color4(.05, .05, .06, 0); }
    return { breath, ph, heat };
  }
  return { parts, tick, feed: () => { fed = last; }, hurt: () => { hit = last; }, dispose() { for (const o of [smoke, ...parts, ...own, node]) try { o?.dispose(); } catch {} } };
}
// one breath: a low roar of fire through the flue, a creak of iron, crackles; hurt: a thin wheeze and a rattle
export function breathSound(ctx, out, t, { strength = 1, hp = 1 } = {}) {
  const len = strength < 1 ? .5 : 1.5, n = ctx.createBufferSource(), b = ctx.createBuffer(1, Math.round(ctx.sampleRate * len), ctx.sampleRate), a = b.getChannelData(0); let lp = 0;
  for (let i = 0; i < a.length; i++) { const u = i / a.length; lp = lp * .965 + (Math.random() * 2 - 1) * .035; a[i] = lp * 9 * Math.sin(Math.PI * u) + (Math.random() < .0009 ? (Math.random() * 2 - 1) * .9 : 0); }
  const bad = hp < .5, f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = bad ? 3 : .7; f.frequency.setValueAtTime(bad ? 520 : 150, t); f.frequency.linearRampToValueAtTime(bad ? 900 : 330, t + len * .4); f.frequency.linearRampToValueAtTime(130, t + len);
  const g = ctx.createGain(); g.gain.value = .75 * strength; n.buffer = b; n.connect(f); f.connect(g); g.connect(out); n.start(t);
  for (let k = 0; k < (bad ? 3 : 1); k++) { const o = ctx.createOscillator(), og = ctx.createGain(), s = t + .12 + k * .13; o.type = 'triangle'; o.frequency.setValueAtTime(96 - 20 * hp + k * 17, s); o.frequency.exponentialRampToValueAtTime(58, s + .3); og.gain.setValueAtTime(0, s); og.gain.linearRampToValueAtTime(.3 * strength, s + .02); og.gain.exponentialRampToValueAtTime(.001, s + .34); o.connect(og); og.connect(out); o.start(s); o.stop(s + .36); }
  return len;
}
// a blow on the iron: a few inharmonic partials that ring and die
export function clangSound(ctx, out, t, strength = 1) {
  for (const [f, g0, d] of [[212, .5, .9], [347, .4, .7], [561, .3, .5], [893, .22, .3], [1480, .14, .16]]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = f * (.97 + Math.random() * .06); g.gain.setValueAtTime(g0 * strength, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g); g.connect(out); o.start(t); o.stop(t + d + .02); }
  return 1;
}
