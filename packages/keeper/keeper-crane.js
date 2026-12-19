// keeper-crane.js: the apprentice's two tools, drawn in code: a claw on a chain that fetches someone, carries them under the
// pointer (they dangle and swing) and lets them fall, and a bucket that tips cold water. Only what is seen: keeper.js
// decides what a lift, a drop or a soaking means. createCrane({ B, scene, floor, top, sound(name, at) }) ->
// { lift(g), letGo(gs), pour(x, z, onWet), carrying(), dispose() }. A carried character's drawn body is moved, never its square.
export function createCrane({ B, scene: S, floor = 0, top = 1.5, sound = () => {} }) {
  const V = B.Vector3, C3 = B.Color3, MB = B.MeshBuilder, own = [], carried = [], falling = [];
  const mat = (n, d, s = .3) => { const m = new B.StandardMaterial('keeper_c_' + n, S); m.diffuseColor = new C3(...d); m.specularColor = new C3(s, s, s); m.emissiveColor = new C3(d[0] * .22, d[1] * .22, d[2] * .22); own.push(m); return m; };
  const iron = mat('iron', [.3, .31, .36]), brass = mat('brass', [.5, .33, .12]), tin = mat('tin', [.42, .46, .52], .5), wet = mat('water', [.35, .6, .85], .6); wet.alpha = .8;
  const add = (m, mt, p) => { m.material = mt; m.parent = p; m.isPickable = false; return m; };
  const chain = p => { for (let i = 0; i < 22; i++) { const l = add(MB.CreateTorus('keeper_c_link', { diameter: .2, thickness: .05, tessellation: 10 }, S), iron, p); l.position.y = .3 + i * .17; l.scaling.x = .7; l.rotation.set(Math.PI / 2, 0, i % 2 ? Math.PI / 2 : 0); if (i % 2) l.rotation.set(0, 0, Math.PI / 2); } };
  // the claw: a boss on the chain, three hooked fingers that close
  const claw = new B.TransformNode('keeper_claw', S); chain(claw); add(MB.CreateCylinder('keeper_c_boss', { diameterTop: .22, diameterBottom: .46, height: .3, tessellation: 16 }, S), brass, claw).position.y = .1;
  const fingers = [0, 1, 2].map(i => { const yaw = new B.TransformNode('keeper_c_yaw', S); yaw.parent = claw; yaw.rotation.y = i * Math.PI * 2 / 3; const f = new B.TransformNode('keeper_c_f', S); f.parent = yaw; f.position.set(.16, 0, 0);
    add(MB.CreateTube('keeper_c_hook', { path: B.Curve3.CreateCatmullRomSpline([new V(0, 0, 0), new V(.32, -.18, 0), new V(.4, -.5, 0), new V(.14, -.78, 0)], 6).getPoints(), radiusFunction: (k) => .065 - .0018 * k, tessellation: 8, cap: 3 }, S), iron, f); return f; });
  claw.setEnabled(false);
  // the bucket: hung by its handle, tipped toward the player
  const hang = new B.TransformNode('keeper_bucket', S); chain(hang); const pail = new B.TransformNode('keeper_pail', S); pail.parent = hang; pail.position.y = .1;
  add(MB.CreateLathe('keeper_c_pail', { shape: [new V(0, -.62, 0), new V(.3, -.62, 0), new V(.42, 0, 0), new V(.39, 0, 0), new V(.28, -.57, 0), new V(0, -.57, 0)], tessellation: 22, sideOrientation: B.Mesh.DOUBLESIDE }, S), tin, pail);
  for (const [d, y] of [[.86, 0], [.7, -.42]]) add(MB.CreateTorus('keeper_c_hoop', { diameter: d, thickness: .05, tessellation: 24 }, S), brass, pail).position.y = y;
  const water = add(MB.CreateDisc('keeper_c_w', { radius: .38, tessellation: 22, sideOrientation: B.Mesh.DOUBLESIDE }, S), wet, pail); water.rotation.x = Math.PI / 2; water.position.y = -.07;
  hang.setEnabled(false);
  const dot = new B.DynamicTexture('keeper_c_dot', 32, S, false), k = dot.getContext(), gr = k.createRadialGradient(16, 16, 1, 16, 16, 15); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); k.fillStyle = gr; k.fillRect(0, 0, 32, 32); dot.update(); dot.hasAlpha = true; own.push(dot);
  const drops = new B.ParticleSystem('keeper_c_drops', 260, S); drops.particleTexture = dot; drops.emitter = new V(0, -9, 0); drops.color1 = new B.Color4(.55, .8, 1, .9); drops.color2 = new B.Color4(.8, .92, 1, .8); drops.colorDead = new B.Color4(.4, .6, .9, 0); drops.minSize = .06; drops.maxSize = .2; drops.minLifeTime = .35; drops.maxLifeTime = .75; drops.gravity = new V(0, -11, 0); drops.emitRate = 0; drops.blendMode = B.ParticleSystem.BLENDMODE_STANDARD; own.push(drops);
  const gush = (x, y, z, n, spread, up) => { drops.emitter.set(x, y, z); drops.direction1 = new V(-spread, up, -spread); drops.direction2 = new V(spread, up + 1.5, spread); drops.minEmitPower = .8; drops.maxEmitPower = 1.6; drops.manualEmitCount = n; drops.start(); };

  let phase = null, at = new V(0, 8, 0), vel = new V(0, 0, 0), grip = 0, pour = null, last = performance.now();
  const pointer = () => { const cam = S.activeCamera; if (!cam) return null; const r = S.createPickingRay(S.pointerX, S.pointerY, B.Matrix.Identity(), cam); if (r.direction.y > -.05) return null; const d = (floor - r.origin.y) / r.direction.y; return d > 0 && d < 90 ? { x: r.origin.x + r.direction.x * d, z: r.origin.z + r.direction.z * d } : null; };
  const hangY = top + 1.9;
  const seen = S.onBeforeRenderObservable.add(() => {
    const now = performance.now(), dt = Math.min(.05, (now - last) / 1000); last = now;
    if (phase) {
      phase.t += dt; const p = phase;
      if (p.kind === 'fetch') {   // down, shut, up
        const g = p.g, q = g.root.position, u = Math.min(1, p.t / .28), rise = Math.max(0, Math.min(1, (p.t - .42) / .4));
        if (p.t < .42) at.set(q.x, floor + 1.55 + (1 - u * u) * 5, q.z); else at.set(p.x ??= q.x, floor + 1.55 + (hangY - floor - 1.55) * rise * (2 - rise), p.z ??= q.z);
        grip = p.t < .28 ? 0 : Math.min(1, (p.t - .28) / .12); if (p.t > .42 && !carried.includes(g)) { carried.push(g); g._craneY = q.y; }
        if (rise >= 1) phase = { kind: 'carry', t: 0 };
      } else if (p.kind === 'carry') {
        const to = pointer() || { x: at.x, z: at.z }, f = Math.min(1, dt * 7), ox = at.x, oz = at.z; at.x += (to.x - at.x) * f; at.z += (to.z - at.z) * f; at.y += (hangY - at.y) * f;
        vel.x += ((at.x - ox) / Math.max(.001, dt) - vel.x) * .15; vel.z += ((at.z - oz) / Math.max(.001, dt) - vel.z) * .15; grip = 1;
      } else { grip = Math.max(0, 1 - p.t / .12); if (p.t > .25) at.y += dt * 9; if (p.t > .9) { phase = null; claw.setEnabled(false); } }
      if (phase) { claw.setEnabled(true); claw.position.copyFrom(at); claw.rotation.x = Math.max(-.4, Math.min(.4, -vel.z * .05)); claw.rotation.z = Math.max(-.4, Math.min(.4, vel.x * .05)); for (const f of fingers) f.rotation.z = .35 - grip * .5; }
      // whoever is carried hangs below and kicks
      carried.forEach((g, i) => { const r = g.root; if (!r || r.isDisposed?.()) return; const a = i * 2.2, o = i ? .45 : 0; r.position.set(at.x + Math.cos(a) * o - vel.x * .06, at.y - 2.05 - (i ? .15 : 0), at.z + Math.sin(a) * o - vel.z * .06 + .05); r.rotation && !r.rotationQuaternion && (r.rotation.z = Math.sin(now / 130 + i) * .14); });
    }
    for (let i = falling.length - 1; i >= 0; i--) { const f = falling[i]; f.v += 16 * dt; f.y -= f.v * dt; const r = f.g.root; if (!r || r.isDisposed?.()) { falling.splice(i, 1); continue; } if (f.y <= f.to) { r.position.y = f.to; falling.splice(i, 1); } else r.position.y = f.y; }
    if (pour) {
      pour.t += dt; const t = pour.t, inn = Math.min(1, t / .18), tip = Math.max(0, Math.min(1, (t - .18) / .2)), out = Math.max(0, (t - .95) / .35);
      hang.setEnabled(true); hang.position.set(pour.x, floor + 2.75 + (1 - inn) * 3 + out * 5, pour.z - .35); pail.rotation.x = tip * 2.2; water.setEnabled(tip < .5);
      if (!pour.out && t > .26) { pour.out = true; gush(pour.x, floor + 2.5, pour.z - .05, 130, .25, -3.2); }
      if (!pour.wet && t > .42) { pour.wet = true; gush(pour.x, floor + .5, pour.z, 130, 2, 1.2); try { pour.on?.(); } catch (e) { console.warn('[keeper] water', e); } }
      if (out >= 1) { pour = null; hang.setEnabled(false); }
    }
  });
  return {
    lift(g) { if (phase?.kind === 'fetch') { if (!carried.includes(phase.g)) { phase.g._craneY = phase.g.root.position.y; carried.push(phase.g); } } phase = { kind: 'fetch', t: 0, g }; vel.setAll(0); sound('keeper_crane', g); },
    // (their squares are already the new ones: each drawn body falls onto its own)
    letGo(gs, x, z) { for (const g of gs) { const i = carried.indexOf(g); if (i >= 0) carried.splice(i, 1); const r = g.root; if (r) { if (r.rotation && !r.rotationQuaternion) r.rotation.z = 0; const to = g._craneY ?? r.position.y; delete g._craneY; falling.push({ g, y: to + 2, to, v: 0 }); r.position.y = to + 2; } } at.set(x, floor + 3.6, z); vel.setAll(0); phase = { kind: 'open', t: 0 }; },
    pour(x, z, on) { if (pour && !pour.wet) pour.on?.(); pour = { t: 0, x, z, on }; },
    carrying: () => carried.slice(), state: () => ({ phase: phase?.kind || null, carried: carried.map(g => g.id), at: at.asArray().map(v => +v.toFixed(2)), pour: !!pour }),
    dispose() { S.onBeforeRenderObservable.remove(seen); carried.length = falling.length = 0; for (const o of [claw, hang, ...own]) try { o.dispose(); } catch {} },
  };
}
