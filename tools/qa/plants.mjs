// plants.mjs: bugs put into a running world on purpose, to measure the reviewers (calibrate.mjs).
// Each returns what it did. `clip`: the tour clip that shows it; `re`: what a correct finding's words look like.
export const PLANTS = {
  'wall-zfight': { clip: 'walls-1', re: /flicker|z-?fight|shimmer|overlap|strip|coplanar|flash|texture/i, what: 'a second surface at exactly the height of the wall tops' },
  'backwards-body': { clip: 'walk-1', re: /backward|wrong (way|direction)|facing|revers|moonwalk/i, what: 'the first body turned round, as the wolf and pig were until 2026-12-12 (89bc50d)' },
  'sunk-body': { clip: 'body-1', re: /sunk|sink|below|clip|into the (floor|ground)|waist|buried|legs/i, what: 'the first body 0.35 m into the floor' },
  'floating-prop': { clip: 'place-1', re: /float|hover|mid-?air|above the (floor|ground)|unsupported|hanging/i, what: 'props near the first place 0.6 m up' },
  'no-walk-clip': { clip: 'walk-1', re: /slid|glid|skat|no walk|without (moving|walking|animat)|static|frozen|stiff|idle/i, what: 'the first body slides with no walk animation' },
  'missing-texture': { clip: 'place-1', re: /magenta|pink|missing (texture|material)|untextured|placeholder|bright|purple/i, what: 'one large prop in flat magenta' },
  'covered-button': { clip: 'opening', re: /overlap|cover|obscur|hidden|block|unreadable|behind/i, what: 'a panel over the bottom-left buttons' },
  'tiny-body': { clip: 'walk-1', re: /small|tiny|scale|size|proportion|giant|large|big/i, what: 'the first body at 35% size' },
};
export async function plant(page, name) {
  if (!PLANTS[name]) throw new Error('no such plant: ' + name + ' (' + Object.keys(PLANTS).join(', ') + ')');
  return page.evaluate(name => {
    const sc = state.scene, B = BABYLON, c = state.characters[0], p = (tablefolkScenario.active.scn.places || [])[0] || { x0: -4, x1: 4, z0: -4, z1: 4 };
    const flat = (n, r, g, b) => { const m = new B.StandardMaterial(n, sc); m.diffuseColor = new B.Color3(r, g, b); m.emissiveColor = new B.Color3(r * .35, g * .35, b * .35); m.specularColor = B.Color3.Black(); return m; };
    const props = () => (state.props || []).filter(m => !m.isDisposed() && Math.hypot(m.position.x - (p.x0 + p.x1) / 2, m.position.z - (p.z0 + p.z1) / 2) < 6);
    switch (name) {
      case 'wall-zfight': { const y = (window.tablefolkCellTop?.max || state.wallVisuals?.[0]?.getBoundingInfo?.().boundingBox.maximumWorld.y || 1.5);
        const g = B.MeshBuilder.CreateGround('qa_plant', { width: 14, height: 14 }, sc); g.position.set((p.x0 + p.x1) / 2, y, (p.z0 + p.z1) / 2); g.material = flat('qa_plant', .45, .4, .34);
        // only where there is wall under it: keep the cells that are rock
        const pos = [], idx = []; for (let x = Math.floor(p.x0) - 5; x <= p.x1 + 5; x++) for (let z = Math.floor(p.z0) - 5; z <= p.z1 + 5; z++) { const hit = sc.pickWithRay(new B.Ray(new B.Vector3(x + .13, 6, z + .13), new B.Vector3(0, -1, 0), 8), m => m !== g && m.isEnabled() && m.isVisible && /rock|wall|gold|edge/i.test(m.name)), ty = hit?.hit ? hit.pickedPoint.y : 0; if (ty < .5) continue; const k = pos.length / 3; pos.push(x - .5, ty, z - .5, x + .5, ty, z - .5, x + .5, ty, z + .5, x - .5, ty, z + .5); idx.push(k, k + 1, k + 2, k, k + 2, k + 3, k, k + 2, k + 1, k, k + 3, k + 2); }
        if (pos.length) { const v = new B.VertexData(); v.positions = pos; v.indices = idx; const n = []; B.VertexData.ComputeNormals(pos, idx, n); v.normals = n.map((_, i) => i % 3 === 1 ? 1 : 0); g.position.setAll(0); v.applyToMesh(g); } return pos.length / 12 + ' squares'; }
      case 'backwards-body': c.rigRoot ? (window.__qaTurn = sc.onBeforeRenderObservable.add(() => { c.rigRoot.rotationQuaternion = null; c.rigRoot.rotation.y = Math.PI; })) : 0; return c.id + (c.rigRoot ? '' : ' has no rig');
      case 'sunk-body': sc.onBeforeRenderObservable.add(() => { if (c.rigRoot) c.rigRoot.position.y = -.35; }); return c.id;
      case 'tiny-body': { sc.onBeforeRenderObservable.add(() => c.root.scaling.setAll(.35)); return c.id; }
      case 'no-walk-clip': sc.onBeforeRenderObservable.add(() => { for (const a of sc.animationGroups) if (a.isPlaying && c.rigRoot && a.targetedAnimations[0]?.target?.isDescendantOf?.(c.rigRoot)) a.pause(); }); return c.id;
      case 'floating-prop': { const l = props().slice(0, 3); for (const m of l) { try { m.physicsBody?.setMotionType?.(B.PhysicsMotionType.STATIC); } catch {} const y = m.position.y + .8; sc.onBeforeRenderObservable.add(() => { m.position.y = y; m.computeWorldMatrix(true); }); } return l.map(m => m.metadata?.type).join(', '); }
      case 'missing-texture': { const b = B.MeshBuilder.CreateBox('qa_plant', { size: 1 }, sc); b.position.set((p.x0 + p.x1) / 2 + 1.5, .5, (p.z0 + p.z1) / 2); const m = flat('qa_pink', 1, 0, 1); m.disableLighting = true; m.emissiveColor = new B.Color3(1, 0, 1); b.material = m; return 'a box'; }
      case 'covered-button': { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:40px;bottom:20px;width:170px;height:60px;background:#2a2420;border:1px solid #876;border-radius:10px;z-index:99998;color:#ddd;padding:8px'; d.textContent = 'Characters live on their own now.'; document.body.append(d); return 'a panel'; }
    }
  }, name);
}
