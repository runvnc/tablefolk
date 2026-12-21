// coplanar-test.mjs: faces of a kit house that lie in one plane over the same spot flicker as the camera moves
// (z-fighting; the owner, 2026-12-20: "still seeing z-fighting in window frames and door frames"). Runs app/buildings.js's
// assemble() in node for every style, storey count and roof, and measures same-facing overlapping faces less than
// 0.9 mm apart (undersides left out: never seen). Before the fix: 306 m2 over these 24 houses (sills on the plaster
// under windows, lintels, jamb posts in the reveals, top plates on the walls, panels and plinths at corners, roof
// courses at the verge); after: ~16 m2, all inside other parts (corner posts' ends, rail ends in a post).
//   node tools/kit/coplanar-test.mjs [repo]      (TOL=metres, LIST=1 prints every kind)
import fs from 'fs'; import vm from 'vm';
const ROOT = process.argv[2] || new URL("../..", import.meta.url).pathname;
const src = fs.readFileSync(ROOT + '/app/buildings.js', 'utf8');
const win = { addEventListener() {}, };
const ctx = { window: win, location: { search: '' }, URLSearchParams, state: { places: [] }, addEventListener() {}, console, performance, Math, Set, Map, BABYLON: {} };
ctx.window.window = win; vm.createContext(ctx); vm.runInContext(src, ctx);
const B = win.tablefolkBuildings;
function house(w, d, door, style, storeys, roof, jetty, seed) {
  const walls = new Set(), inside = new Set(), doors = new Set();
  for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) ((x === 0 || z === 0 || x === w - 1 || z === d - 1) ? walls : inside).add(x + ',' + z);
  doors.add(door.join(','));
  return { style, storeys, roof, pitch: 48, chimney: 'left', braces: 'corner', seed, H: 2, walls, doors, inside, jetty: jetty ? { d: .3, sides: ['-y'] } : null, sign: false, blocked: () => true, room4lean: () => false, otherSigns: [], foreignAt: () => false };
}
const faces = (bk) => { const out = []; for (const m in bk) { const b = bk[m]; const I = b.I; // faces: consecutive triangles sharing first vertex o
  let i = 0; while (i < I.length) { const o = I[i]; const tri = []; while (i < I.length && I[i] === o) { tri.push([I[i], I[i+1], I[i+2]]); i += 3; }
    const vs = [o, ...tri.map(t => t[2])]; vs.splice(1, 0, tri[0][1]); const pts = vs.map(v => [b.P[3*v], b.P[3*v+1], b.P[3*v+2]]);
    out.push({ m, pts, n: [b.N[3*o], b.N[3*o+1], b.N[3*o+2]] }); } } return out; };
const dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function overlapArea(f, g) { // project both onto the plane's 2D basis and intersect polygons (convex) - Sutherland-Hodgman
  const n = f.n, a = Math.abs(n[0]) > .9 ? [0,1,0] : [1,0,0]; const u = norm(cross(n, a)), v = cross(n, u);
  const P = p => [dot(p, u), dot(p, v)];
  let poly = g.pts.map(P), clip = f.pts.map(P);
  if (area(clip) < 0) clip.reverse(); if (area(poly) < 0) poly.reverse();
  for (let i = 0; i < clip.length && poly.length; i++) { const A = clip[i], Bp = clip[(i+1)%clip.length]; const inside = p => (Bp[0]-A[0])*(p[1]-A[1]) - (Bp[1]-A[1])*(p[0]-A[0]) >= -1e-9;
    const out = []; for (let j = 0; j < poly.length; j++) { const p = poly[j], q = poly[(j+1)%poly.length]; const ip = inside(p), iq = inside(q);
      if (ip) out.push(p); if (ip !== iq) { const t = ((Bp[0]-A[0])*(p[1]-A[1]) - (Bp[1]-A[1])*(p[0]-A[0])) / ((Bp[1]-A[1])*(q[0]-p[0]) - (Bp[0]-A[0])*(q[1]-p[1])); out.push([p[0]+(q[0]-p[0])*t, p[1]+(q[1]-p[1])*t]); } }
    poly = out; }
  return poly.length > 2 ? Math.abs(area(poly)) : 0; }
function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function norm(a){const l=Math.hypot(...a);return a.map(x=>x/l);}
function area(p){let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=a[0]*b[1]-a[1]*b[0];}return s/2;}
const TOL = +(process.env.TOL || .0009);
const cases = [];
for (const style of ['plaster_timber', 'stone_timber', 'plank_barn', 'stone_cottage']) for (const storeys of [1, 2]) for (const roof of ['shingle', 'thatch', 'tile'])
  cases.push(house(7, 6, [3, 0], style, storeys, roof, storeys > 1 && style === 'plaster_timber', 11));
let tot = { same: 0, opp: 0 }; const kinds = {};
for (const SP of cases) {
  let A; try { A = B.assemble(SP); } catch (e) { console.log('ERR', SP.style, e.message); continue; }
  for (const [bn, bk] of [['S', A.S], ['RF', A.RF]]) {
    const F = faces(bk);
    // bucket by quantised plane
    const map = new Map();
    F.forEach((f, i) => { const n = f.n; const d = dot(n, f.pts[0]); f.d = d; const s = Math.abs(n[0])>.999?'x':Math.abs(n[1])>.999?'y':Math.abs(n[2])>.999?'z':null; if (!s) return; const ax = s==='x'?0:s==='y'?1:2; const c = f.pts[0][ax]; const key = s + Math.round(c / TOL); (map.get(key) || map.set(key, []).get(key)).push(i); const key2 = s + (Math.round(c/TOL)+1); (map.get(key2) || map.set(key2, []).get(key2)).push(i); });
    const seen = new Set();
    for (const ids of map.values()) for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
      const f = F[ids[a]], g = F[ids[b]]; const k = ids[a] + ':' + ids[b]; if (seen.has(k)) continue; seen.add(k);
      const nd = dot(f.n, g.n); if (Math.abs(nd) < .999) continue;
      const ax = Math.abs(f.n[0])>.999?0:Math.abs(f.n[1])>.999?1:2; if (Math.abs(f.pts[0][ax] - g.pts[0][ax]) > TOL) continue;
      const ar = overlapArea(f, g); if (ar < 1e-5) continue;
      const same = nd > 0; tot[same ? 'same' : 'opp']++;
      const key = (same ? 'SAME ' : 'opp ') + bn + ' ' + [f.m, g.m].sort().join('/') + ' n' + 'xyz'[ax] + (f.n[ax] > 0 ? '+' : '-');
      (kinds[key] ||= { n: 0, area: 0, ex: [] }); kinds[key].n++; kinds[key].area += ar; if (kinds[key].ex.length < 3) kinds[key].ex.push(SP.style + SP.storeys + SP.roof + ' @' + f.pts[0].map(x => x.toFixed(3)).join(',') + ' dz=' + (f.pts[0][ax]-g.pts[0][ax]).toExponential(1));
    }
  }
}
let total = 0; for (const [k, v] of Object.entries(kinds)) if (k.startsWith("SAME") && !/ nz-$/.test(k)) total += v.area;
if (process.env.LIST) for (const [k, v] of Object.entries(kinds).sort((a, b) => b[1].area - a[1].area)) console.log(k.padEnd(48), v.n, v.area.toFixed(3), '\n   ', v.ex.join('\n    '));
const LIMIT = 25;
console.log(`same-facing faces in one plane (not undersides): ${total.toFixed(1)} m2 over ${cases.length} houses (limit ${LIMIT})`);
if (total > LIMIT) { console.log('FAIL'); process.exit(1); } else console.log('ok');
