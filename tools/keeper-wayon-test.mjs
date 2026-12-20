// keeper-wayon-test.mjs: no visit may have a state without a way on (packages/keeper/keeper-wayon.js). Every combination of
// the fighters, the kobolds, the way in and the visitors' health is played out in a small dungeon with no game in it:
// each must end, with the visitors beaten or the furnace out.    node tools/keeper-wayon-test.mjs
import { createWayOn, decide, pathThrough, WAY } from '../packages/keeper/keeper-wayon.js';
let n = 0, bad = 0; const ok = (c, t) => { n++; if (!c) { bad++; console.log('FAIL ' + t); } };
ok(decide({ idle: 0, alone: 9, heroes: [{ id: 'a', hp: 50, max: 100 }], kobolds: 2 }).brave && !decide({ idle: 0, alone: 1, heroes: [{ id: 'a', hp: 50, max: 100 }], kobolds: 2 }).brave, 'the kobolds come out when nobody else is left');
ok(decide({ idle: 6, alone: 0, heroes: [{ id: 'a', hp: 2, max: 140 }], kobolds: 0 }).act === 'beaten', 'next to nothing left is beaten');
ok(pathThrough({ x: 0, z: 0 }, x => x === 4, (x, z) => Math.abs(z) > 2 || x < 0 ? 0 : x === 2 ? 12 : 1).length === 5, 'the cheapest way');
// a corridor from the gate (x 0) to the furnace (x 20), 1 wide; what stands in it, who is there, how strong
for (const way of ['open', 'furniture', 'rock', 'both', 'walled off, with a chest']) for (const staff of ['none', 'hiding', 'fighting']) for (const kob of [0, 3]) for (const hp of [2, 30, 140]) for (const heroes of [1, 3]) for (const speed of [1, 2]) {
  const name = `${way}, staff ${staff}, ${kob} kobolds, ${heroes} x ${hp} health, speed ${speed}`, rock = new Set(), prop = new Set(); if (/rock|both|walled/.test(way)) for (const x of [6, 7, 12]) rock.add(x); if (/furn|both|chest/.test(way)) for (const x of [10, 15, 16]) prop.add(x);
  const mk = (id, x, hp) => ({ id, x, z: 0, hp, max: Math.max(hp, 140 * (hp === 2)) }), H = Array.from({ length: heroes }, (_, i) => mk('h' + i, 0, hp)), S = staff === 'none' ? [] : [mk('grub', 18, 20)], K = Array.from({ length: kob }, (_, i) => mk('k' + i, 19, 3)); let furnace = 100, t = 0;
  const up = a => a.filter(g => g.hp > 0), free = x => x >= 0 && x <= 20 && !rock.has(x) && !prop.has(x);
  const W = createWayOn({ heroes: () => up(H), fighters: () => up(S), kobolds: () => up(K), hp: g => ({ hp: g.hp, max: g.max }), posOf: g => g, heart: () => ({ x: 20, z: 0 }), heartHp: () => furnace, isRock: (x, z) => z !== 0 || rock.has(x), edge: (x, z) => x < 0 || x > 20 || Math.abs(z) > 3, passable: x => free(x), route: (a, b) => { for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) if (!free(x)) return false; return true; },
    dig: (x, z) => { if (z === 0) rock.delete(x); }, teleport: (g, x, z) => { if (z === 0) g.x = x; }, freeCell: () => ({ x: 18, z: 0 }), busy: () => false, still: () => false, speed: () => speed, say() {}, narrate() {}, toast() {}, beat: g => { g.hp = 0; } });
  for (; t < 1800 && up(H).length && furnace > 0; t++) {   // a second at a time: they walk and strike; hiding staff do nothing, the kobolds only when they are brave
    for (const h of up(H)) { const foe = up(S).concat(up(K)).find(o => Math.abs(o.x - h.x) < 2); if (foe) { if (t % 2 === 0) foe.hp -= 3; } else if (Math.abs(20 - h.x) <= 2.3) furnace -= t % 3 ? 0 : 2; else if (free(h.x + 1)) h.x++; }
    for (const g of [...(staff === 'fighting' ? up(S) : []), ...(W.brave() ? up(K) : [])]) { const h = up(H).sort((a, b) => Math.abs(a.x - g.x) - Math.abs(b.x - g.x))[0]; if (!h) break; if (Math.abs(h.x - g.x) < 2) h.hp -= 1; else if (free(g.x + Math.sign(h.x - g.x))) g.x += Math.sign(h.x - g.x); }
    W.tick(1000 * (t + 1) / speed);
  }
  ok(!up(H).length || furnace <= 0, `${name}: no end after ${t} s (visitors at ${up(H).map(h => h.x)}, furnace ${furnace}, ${JSON.stringify(W.stats())})`);
}
console.log(`keeper-wayon: ${n - bad}/${n}`); process.exit(bad ? 1 : 0);
