// dragon-marigold.js -- Marigold's body: he walks his own way (not the engine's routes, which know only squares):
// along fixed open ground, turning slowly, his feet keeping pace with the ground. And what he does with his head.
import { ARENA } from './dragon-core.js';
const WALK = 1.55, TURN = 1.3;            // cells and radians a second: an old animal, seven and a half squares long
const CLIP_PACE = 2.6;                     // cells a second his walk clip covers at normal speed (measured: planted fore feet 2.4, hind 3.9)

export function createMarigold(api, { things, sound }) {
  const W = window, B = api.BABYLON, g = () => api.state.characters.find(c => c.id === 'dragon');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let path = null, yaw = 0, want = null, token = 0, obs = null, hidden = true, foot = null, speed = WALK, sink = 0, sinkTo = 0, stepAt = 0, still = false, patience = 4, glow = null, arrive = null, stats = { walked: 0, secs: 0 };
  const pos = () => { const d = g(); return d ? (d.logicalPos || d.root.position) : { x: 0, z: 30 }; };
  const clip = (n, loop = true) => { const d = g(); if (!d) return; try { W.tablefolkBodies?.playClip(d, n, { loop }); d.rigMode = 'dm_' + n; d.anim = 'dm'; } catch {} };
  const idle = () => clip(patience <= 1 ? 'Idle_2' : 'Idle');
  function place(x, z, y) { const d = g(); if (!d) return; delete d.turnMove; W.setCharacterLogicalPosition(d, new B.Vector3(x, 0, z)); if (y != null) { yaw = y; d.root.rotation.y = y; } }
  function hide() { const d = g(); if (!d) return; foot ||= d.footHalf; d.footHalf = null; hidden = true; path = null; want = null; d._gone = true; d.root.setEnabled(false); place(-18, 14, 0); still = false; }
  // The top of his skull, on the skin. His body is a sculpture hung on another animal's bones, and its head hangs most of a
  // metre under the bone called Head: so one point of the skin is found once (a hand's breadth behind the brow, in the middle)
  // and followed through its bones.
  let crown = null;
  function skull() {
    const d = g(); if (!d) return null; const fx = -Math.sin(yaw), fz = -Math.cos(yaw), at = new B.Vector3(), o = d.root.position;
    try {
      if (crown?.of !== d) {
        const m = d.root.getChildMeshes(false).filter(m => m.skeleton && m.isEnabled()).sort((a, b) => b.getTotalVertices() - a.getTotalVertices())[0]; if (!m) return null;
        const pd = m.getPositionData(true, true), w = m.computeWorldMatrix(true), v = []; for (let i = 0; i < pd.length / 3; i++) { B.Vector3.TransformCoordinatesFromFloatsToRef(pd[i * 3], pd[i * 3 + 1], pd[i * 3 + 2], w, at); const dx = at.x - o.x, dz = at.z - o.z; if (Math.abs(dx * fz - dz * fx) < .12 && at.y - o.y > .7) v.push([i, dx * fx + dz * fz, at.y]); }
        const snout = Math.max(...v.map(x => x[1])), top = v.filter(x => x[1] < snout - .42 && x[1] > snout - .58).sort((a, b) => b[2] - a[2])[0]; if (!top) return null;
        crown = { of: d, m, i: top[0], p: m.getVerticesData('position').slice(top[0] * 3, top[0] * 3 + 3), b: m.getVerticesData('matricesIndices').slice(top[0] * 4, top[0] * 4 + 4), w: m.getVerticesData('matricesWeights').slice(top[0] * 4, top[0] * 4 + 4) };
      }
      const { m, p, b, w } = crown, M = m.skeleton.getTransformMatrices(m), all = w[0] + w[1] + w[2] + w[3] || 1, s = [0, 0, 0];
      for (let k = 0; k < 4; k++) if (w[k]) { const a = b[k] * 16; for (let c = 0; c < 3; c++) s[c] += (p[0] * M[a + c] + p[1] * M[a + 4 + c] + p[2] * M[a + 8 + c] + M[a + 12 + c]) * w[k] / all; }
      B.Vector3.TransformCoordinatesFromFloatsToRef(...s, m.getWorldMatrix(), at); return at;
    } catch (e) { console.warn('[dragon] skull', e); return null; }
  }
  function show(x, z, y) { const d = g(); if (!d) return; hidden = false; d._gone = false; d.footHalf = foot; place(x, z, y); d.root.setEnabled(true); sink = sinkTo = 0; evenGait(); idle(); }
  const yawTo = (a, b) => Math.atan2(-(b.x - a.x), -(b.z - a.z));
  const bones = {}; const bone = n => { const d = g(); if (!d) return null; if (bones.of !== d) { for (const k of Object.keys(bones)) delete bones[k]; bones.of = d; for (const t of d.rigRoot?.getDescendants?.(false) || d.root.getDescendants(false)) bones[t.name] ||= t; } return bones[n] || null; };
  // His walk clip swings the hind legs half as far again as the fore legs, so one pair always slides: the hind swing is
  // brought down to the fore legs' pace, once, in the clip's own keys.
  // They also step a twelfth of a cycle early, which no one speed of the body can suit: their keys are put back by that much.
  let evened = null; const HIND = .62, LATE = 2 / 24;
  const later = keys => { const a = keys[0].frame, len = keys.at(-1).frame - a, at = t => { const i = Math.max(1, keys.findIndex(k => k.frame >= t)), p = keys[i - 1], q = keys[i], u = (t - p.frame) / (q.frame - p.frame || 1); return p.value.w !== undefined ? B.Quaternion.Slerp(p.value, q.value, u) : B.Vector3.Lerp(p.value, q.value, u); }; return keys.map(k => ({ frame: k.frame, value: at(a + ((k.frame - a - len * LATE) % len + len) % len) })); };
  function evenGait() { const d = g(); if (!d || evened === d) return; evened = d; const ag = (d.owned?.groups || []).find(a => /(^|\|)Walk$/.test(a.name)); if (!ag) return; const seen = new Set(); for (const a of d.owned.groups) if (/(^|\|)Walk$/.test(a.name)) for (const ta of a.targetedAnimations) { if (seen.has(ta.animation) || !/^(BackShoulder|BackLeg|BackUpperLeg|BackLowerLeg|IKBackLeg|FFB)/.test(ta.target?.name || '')) continue; seen.add(ta.animation); const keys = ta.animation.getKeys(); if (keys.length < 3) continue;
      if (keys[0].value.w !== undefined) { const m = keys[0].value.clone(); let n = 1; for (const k of keys.slice(1)) B.Quaternion.SlerpToRef(m, k.value, 1 / ++n, m); ta.animation.setKeys(later(keys.map(k => ({ frame: k.frame, value: B.Quaternion.Slerp(m, k.value, HIND) })))); }
      else if (keys[0].value.subtract && /IKBack|FFB/.test(ta.target.name)) { const m = keys.reduce((a2, k) => a2.add(k.value), B.Vector3.Zero()).scale(1 / keys.length); ta.animation.setKeys(later(keys.map(k => ({ frame: k.frame, value: B.Vector3.Lerp(m, k.value, HIND) })))); } } }
  // the tail stays on the ground instead of in it: from the root to the tip, any joint whose end would go under is lifted
  const T8 = [1, 2, 3, 4, 5, 6, 7, 8], tmp = { q: null };
  // The tail hangs through the ground in his clips: bone by bone, the next joint is brought up to the height it needs, keeping its
  // heading. Worked out in the parent's own space, so that a mirrored skeleton is no trouble.
  function liftTail() {
    const d = g(); if (!d || hidden) return; const f = api.state.terrainTopY ?? 0;
    for (let i = 0; i < 7; i++) {
      const a = bone('Tail' + T8[i]), b = bone('Tail' + T8[i + 1]); if (!a || !b) return; a.rotationQuaternion ||= B.Quaternion.FromEulerVector(a.rotation);
      const m = a.metadata ||= {}; if (m.out && a.rotationQuaternion.equalsWithEpsilon(m.out, 1e-6)) a.rotationQuaternion.copyFrom(m.base);   // the clip has not written it since: start from the clip's own
      a.computeWorldMatrix(true); b.computeWorldMatrix(true); const p = a.getAbsolutePosition(), q = b.getAbsolutePosition(), min = f + Math.max(.17, .46 - i * .042 - sink);   // lying down: on the ground, not in it
      m.out = null; if (q.y >= min) continue;
      const v = q.subtract(p), l = v.length(), h = Math.hypot(v.x, v.z) || 1e-4, y = Math.max(-.95 * l, Math.min(.8 * l, min - p.y)), w = Math.sqrt(l * l - y * y), inv = B.Matrix.Invert(a.parent.getWorldMatrix());
      const was = B.Vector3.TransformNormal(v, inv).normalize(), want2 = B.Vector3.TransformNormal(new B.Vector3(v.x / h * w, y, v.z / h * w), inv).normalize(), r = new B.Quaternion(); B.Quaternion.FromUnitVectorsToRef(was, want2, r);
      m.base = a.rotationQuaternion.clone(); a.rotationQuaternion = r.multiply(m.base); m.out = a.rotationQuaternion.clone(); a.computeWorldMatrix(true); b.computeWorldMatrix(true);
    }
  }
  // His planted feet carry him: the clip moves a foot on the ground in a slow-fast-slow curve, so at an even pace it would slip
  // under him. How fast the planted feet are going back, along his body, is how fast the body goes forward: he surges with each step.
  const FEET = ['FF.L', 'FF.R', 'FFB.L', 'FFB.R'], was = {}; let carry = null;
  function feet() {
    const d = g(); if (!d || hidden || !path || d.rigMode !== 'dm_Walk') { carry = null; for (const n of FEET) delete was[n]; return; }
    const dt = api.scene.getEngine().getDeltaTime() / 1000; if (dt < .002) return; const fx = -Math.sin(yaw), fz = -Math.cos(yaw), o = d.root.getAbsolutePosition(); let sum = 0, n = 0;
    for (const id of FEET) { const b = bone(id); if (!b) continue; b.computeWorldMatrix(true); const p = b.getAbsolutePosition(), at = (p.x - o.x) * fx + (p.z - o.z) * fz, old = was[id]; was[id] = at; if (old === undefined || p.y - o.y > .135) continue; sum += (old - at) / dt; n++; }
    if (n) { const v = Math.max(0, Math.min(3.4, sum / n)); carry = carry === null ? v : carry + (v - carry) * Math.min(1, dt * 14); }
  }
  const tailObs = api.scene.onAfterAnimationsObservable.add(() => { try { feet(); liftTail(); } catch (e) { if (!tmp.said) { tmp.said = true; console.warn('[dragon] tail', e); } } });
  const diff = (a, b) => { const d = a - b; return Math.atan2(Math.sin(d), Math.cos(d)); };
  function frame() {
    const d = g(); if (!d || hidden) return; const dt = Math.min(.05, api.scene.getEngine().getDeltaTime() / 1000), p = pos();
    sink += (sinkTo - sink) * Math.min(1, dt * 1.6);
    if (path) {
      const to = path[0], l = Math.hypot(to.x - p.x, to.z - p.z), dy = diff(yawTo(p, to), yaw);
      if (l < .18) { path.shift(); if (!path.length) { path = null; still = true; idle(); const a = arrive; arrive = null; a?.(); } }
      else {
        yaw += Math.sign(dy) * Math.min(Math.abs(dy), TURN * dt * (speed > 1.6 ? 1.6 : 1));
        const v = speed * Math.max(.12, Math.cos(Math.min(1.45, Math.abs(dy)))), step = Math.min(l, (carry === null ? v : v * .15 + carry * .85) * dt), off = Math.min(Math.abs(dy), .9) * Math.sign(dy);
        // forward along the body, bending toward the target (he never slides sideways more than a little)
        const a = yaw + off * .5; let x = p.x - Math.sin(a) * step, z = p.z - Math.cos(a) * step;
        if (Math.abs(dy) < .25) { x = p.x + (to.x - p.x) / l * step; z = p.z + (to.z - p.z) / l * step; }
        W.setCharacterLogicalPosition(d, new B.Vector3(x, 0, z)); stats.walked += step; stats.secs += dt;
        if (d.rigMode !== 'dm_Walk') clip('Walk'); const ag = d.activeRigAnim || (d.owned?.groups || []).find(a2 => a2.isPlaying); if (ag) { const base = Math.max(.3, v / CLIP_PACE), foot1 = carry === null ? CLIP_PACE : carry / Math.max(.1, ag.speedRatio); ag.speedRatio = base * Math.max(.75, Math.min(1.7, CLIP_PACE / Math.max(.5, foot1))); }   // quicker through the slow ends of a step
        stepAt -= dt * v; if (stepAt <= 0) { stepAt = .95; const me = api.state.playerAvatar, q = me ? (me.logicalPos || me.root.position) : p; sound.thump(Math.max(.15, 1 - Math.hypot(q.x - p.x, q.z - p.z) / 26)); shake(Math.hypot(q.x - p.x, q.z - p.z)); }
      }
    } else if (want != null) { const dy = diff(want, yaw); if (Math.abs(dy) > .02) yaw += Math.sign(dy) * Math.min(Math.abs(dy), TURN * dt); }
    if (path) nudge();
    d.root.rotation.y = yaw; d._faceAt = null; d.root.position.y = (api.state.terrainTopY ?? 0) - sink;
  }
  // he does not walk through you: you are moved out from under him, to the nearer side
  function nudge() {
    const me = api.state.playerAvatar; if (!me || api.state.firstPerson) return; const p = pos(), q = me.logicalPos || me.root.position, dx = q.x - p.x, dz = q.z - p.z, fx = -Math.sin(yaw), fz = -Math.cos(yaw), along = dx * fx + dz * fz, side = dx * fz * -1 + dz * fx;
    if (along > 3.1 || along < -2.6 || Math.abs(side) > 1.25) return; const s = side < 0 ? -1 : 1, x = q.x - fz * s * .12, z = q.z + fx * s * .12;
    for (const [a, b] of [[x, z], [q.x - fx * .12, q.z - fz * .12]]) if (W.cellPassable ? W.cellPassable(Math.round(a), Math.round(b), me) !== false : true) { delete me.turnMove; W.setCharacterLogicalPosition(me, new B.Vector3(a, 0, b)); return; }
  }
  function shake(far) { if (far > 14) return; const c = api.state.camera; if (!c || api.state.firstPerson) return; const k = (1 - far / 14) * .05, t0 = performance.now(); const o = api.scene.onBeforeRenderObservable.add(() => { const t = (performance.now() - t0) / 260; if (t >= 1) { c.targetScreenOffset.y = 0; api.scene.onBeforeRenderObservable.remove(o); return; } c.targetScreenOffset.y = Math.sin(t * 18) * k * (1 - t); }); }
  // smoke, a growl, a glow between the teeth: his patience, without a meter
  const mood = () => { if (hidden) return; const want2 = patience <= 1 ? 2.6 : patience === 2 ? 1 : 0; if (want2 && !glow) glow = api.light(pos().x, pos().z, { y: 2.4, color: [1, .45, .12], intensity: want2, range: 7 }); if (glow) { glow.intensity = want2 * (.8 + Math.random() * .4); const p = pos(); glow.position.set(p.x - Math.sin(yaw) * 3, 2.4, p.z - Math.cos(yaw) * 3); } };
  const moodT = api.every(160, mood);
  function walk(x, z, near = .2, v = WALK) {
    const t = ++token; speed = v; still = false; sinkTo = 0; want = null; const p = pos();
    // not through his own length: a short way to a point beside him is walked as a turn on the spot
    if (Math.hypot(x - p.x, z - p.z) <= Math.max(near, .25)) { still = true; return Promise.resolve(true); }
    x = Math.max(ARENA.x0, Math.min(ARENA.x1, x)); z = Math.max(ARENA.z0, Math.min(ARENA.z1, z));
    const l = Math.hypot(x - p.x, z - p.z), k = Math.max(0, l - near) / l; path = [{ x: p.x + (x - p.x) * k, z: p.z + (z - p.z) * k }];
    return new Promise(r => { arrive = () => r(true); setTimeout(() => { if (token === t && path) { const q = path.at(-1); place(q.x, q.z); path = null; still = true; idle(); r(false); } }, l / v * 1000 + 9000); const iv = setInterval(() => { if (token !== t) { clearInterval(iv); r(false); } else if (!path) clearInterval(iv); }, 200); });
  }
  const face = p => { want = yawTo(pos(), p); }, faced = async () => { for (let i = 0; i < 30 && want != null && Math.abs(diff(want, yaw)) > .12; i++) await sleep(100); };
  const api2 = {
    hide, walk, face, faced, stats, onWords: null,
    get pos() { const p = pos(); return { x: p.x, z: p.z }; }, get still() { return still && !hidden; }, get there() { return hidden ? 0 : 16 - pos().z; },
    get patience() { return patience; }, set patience(v) { patience = v; },
    late: null, hear(text) { const f = api2.onWords; if (f) f(text); else api2.late = { text, at: performance.now() }; },
    wait: ms => sleep(ms),
    async look(ms) { still = true; clip('Idle_2_HeadLow'); await sleep(ms); },
    async eat() { still = true; clip('Eating'); await sleep(4600); idle(); },
    hit() { clip('Idle_HitReact_Left', false); setTimeout(() => { if (!path && still) idle(); }, 1300); },
    breathe() { const d = g(); if (!d) return; d._breathAt = 0; d.dir = new B.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)); sound.roar(); try { W.tablefolkSpells?.cast(d, 'firebreath', ''); } catch (e) { console.warn('[dragon] breath', e); } clip('Attack', false); },
    async enter() { show(0, 15, 0); await walk(0, 10.5); sound.growl(); },
    // the first evening: he is already past the gate when the window goes dark
    enterOpening() { show(1, 11, 0); walk(3, 6, .3, 1.5).then(() => walk(6.2, 0, .12, 1.25)).then(() => { want = -Math.PI / 2; sinkTo = .95; }); },
    async atWindow() { const t0 = performance.now(); while (performance.now() - t0 < 14000 && !(still && !path && Math.hypot(pos().x - 6, pos().z) < .7)) await sleep(120); want = -Math.PI / 2; sinkTo = .95; clip('Idle_2_HeadLow'); await sleep(900); },
    async toPlayer(where, window = false) { const p = where(), me = pos(), l = Math.hypot(p.x - me.x, p.z - me.z); if (window && hidden === false) { face(p); return; } if (p.x < -9 && p.z > -1 && p.z < 9) { await walk(-5.5, 4, .4); want = yawTo(pos(), { x: -14, z: 3 }); clip('Idle_2_HeadLow'); await sleep(600); return; } const inG = p.x > 9 && p.z > -3 && p.z < 7; if (inG) { await walk(6.2, 0, .3); want = -Math.PI / 2; sinkTo = .95; clip('Idle_2_HeadLow'); await sleep(900); return; } else { const near = api.state.firstPerson ? 6.4 : 4.6; if (l > near + .6) await walk(p.x, p.z, near); } face(where()); clip('Idle_2_HeadLow'); await sleep(600); await faced(); },
    take() { clip('Eating', false); things.held(() => { const p = pos(); return [p.x - Math.sin(yaw) * 2.7, (api.state.terrainTopY ?? 0) + .235, p.z - Math.cos(yaw) * 2.7]; }); }, rest() { clip('Idle_2_HeadLow'); sinkTo = .5; },
    die() { path = null; token++; clip('Death', false); still = false; hiddenGlow(); }, interrupt() { token++; path = null; still = true; arrive = null; },
    leave(up) { patience = 4; up?.(); walk(0, 15, .3, 1.3).then(() => hide()); },
    // between his ears: where the small one rides home
    headTop() { const h = bone('Head'), p = pos(), q = skull() || h?.getAbsolutePosition(); return q ? { x: q.x, y: q.y, z: q.z, yaw } : { x: p.x, y: 2, z: p.z, yaw }; }, reset() { token++; path = null; arrive = null; patience = 4; api2.onWords = null; hiddenGlow(); sink = sinkTo = 0; hide(); },
    dispose() { token++; api.scene.onAfterAnimationsObservable.remove(tailObs); if (obs) api.scene.onBeforeRenderObservable.remove(obs); hiddenGlow(); },
  };
  const hiddenGlow = () => { try { glow?.dispose(); } catch {} glow = null; };
  obs = api.scene.onBeforeRenderObservable.add(frame);
  return api2;
}
