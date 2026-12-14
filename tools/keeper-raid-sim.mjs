// keeper-raid-sim.mjs: hero raids on a Dungeon Keeper dungeon, simulated with no game (packages/keeper/keeper-core.js
// supplies the hero party, the kinds and the tactics' numbers). A line from the hero gate (0) past the heart (20):
// creatures and kobolds start about their rooms, heroes walk in, everyone strikes as the game does (combat.js: a blow every
// 1.5 s within reach, 15% miss, a 35% chance of +1). Two policies:
//   old  the raid before 2026-11-28: three heroes of 6 health; every creature runs at the nearest hero alone; kobolds go on
//        working (wandering into the heroes' way); heroes strike whatever is within 6.5 squares; a creature or kobold hit
//        stands still 2-3 s (jobs.js eventPick took every blow as an event to pick over).
//   new  keeper-core's heroParty() (scaled by the dungeon and the day); creatures muster at the heart and go in together
//        (musterReady); kobolds flee behind the heart; heroes go for creatures first.
//   node tools/keeper-raid-sim.mjs [--n=400] [--policy=old|new|both]
import { KINDS, heroParty, musterReady, RAID } from '../packages/keeper/keeper-core.js';
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const N = +arg('n', 400), POLICY = arg('policy', 'both');
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

// scripted builds: the creatures (kind, level) a keeper has by then, and the kobolds
const BUILDS = {
  'starting (2 goblins)':           { kobolds: 3, cr: [['goblin', 1], ['goblin', 1]] },
  'reasonable (5, day 2)':          { kobolds: 3, cr: [['goblin', 1], ['orc', 1], ['warlock', 1], ['dwarf', 1], ['gnoll', 1]] },
  'well built (7, some trained)':   { kobolds: 4, cr: [['goblin', 2], ['goblin', 1], ['orc', 2], ['orc', 1], ['warlock', 1], ['dwarf', 1], ['gnoll', 1]] },
  'strong (9, trained)':            { kobolds: 4, cr: [['goblin', 3], ['goblin', 2], ['goblin', 2], ['orc', 3], ['orc', 2], ['warlock', 2], ['dwarf', 2], ['gnoll', 1], ['spider', 1]] },
};
const DAYS = [1, 3, 6];

function fight(build, day, policy) {
  const units = [];
  const unit = (side, kind, hp, dmg, pos) => units.push({ side, kind, hp, max: hp, dmg, pos, next: 0, alive: true });
  for (const [k, lv] of build.cr) unit('c', k, KINDS[k].hp + 3 * (lv - 1), KINDS[k].dmg, 8 + rnd() * 18);       // about the rooms (8-26)
  for (let i = 0; i < build.kobolds; i++) unit('i', 'kobold', 10, 2, 4 + rnd() * 20);                                    // digging all over
  const party = policy === 'old' ? { heroes: [{ kind: 'knight', hp: 6, dmg: 3 }, { kind: 'adventurer', hp: 6, dmg: 2 }, { kind: 'mage', hp: 6, dmg: 1 }] }
    : heroParty({ day, creatures: build.cr.map(([kind, level]) => ({ kind, level })) });
  for (const [i, h] of party.heroes.entries()) unit('h', h.kind, h.hp, h.dmg, -i * .6);
  const HEART = 20, SPEED = 2.2, DT = .1, REACH = 1.3;
  let heart = 100, t = 0, retreat = false;
  const start = units.filter(u => u.side === 'h').length;
  // (old: every blow a creature or kobold took was an event it stopped to pick over, 2-3 s standing still: jobs.js eventPick)
  const blow = (a, b) => { if (t < a.next) return; a.next = t + 1.5; if (policy === 'old' && b.side !== 'h') b.stun = t + 2 + rnd(); if (rnd() < .15) return; b.hp -= a.dmg + (rnd() < .35 ? 1 : 0); if (b.hp <= 0) b.alive = false; };
  const toward = (u, x) => { const d = x - u.pos; u.pos += Math.sign(d) * Math.min(Math.abs(d), SPEED * DT); };
  while (t < 600) {
    t += DT;
    const H = units.filter(u => u.alive && u.side === 'h'), C = units.filter(u => u.alive && u.side === 'c'), I = units.filter(u => u.alive && u.side === 'i');
    if (!H.length || heart <= 0) break;
    if (!retreat && H.length <= start / 2) retreat = true;
    if (retreat) { for (const h of H) { toward(h, -5); if (h.pos <= -4.9) h.alive = false, h.fled = true; } }
    // heroes
    if (!retreat) for (const h of H) {
      const pool = policy === 'old' ? C.concat(I) : C.length ? C.concat(I.filter(i => Math.abs(i.pos - h.pos) < 1.5)) : I;
      const prey = pool.filter(o => Math.abs(o.pos - h.pos) < 6.5).sort((a, b) => Math.abs(a.pos - h.pos) - Math.abs(b.pos - h.pos))[0];
      if (prey) { if (Math.abs(prey.pos - h.pos) > REACH) toward(h, prey.pos); else blow(h, prey); }
      else if (Math.abs(h.pos - HEART) > 1.5) toward(h, HEART);
      else if (t >= h.next) { h.next = t + 1.5; heart -= 2; }
    }
    // creatures
    const raid = retreat ? [] : H;
    const ready = policy === 'new' && musterReady({ atMuster: C.filter(c => Math.abs(c.pos - HEART) < RAID.musterRadius).length, total: C.length, heroToHeart: Math.min(...raid.map(h => Math.abs(h.pos - HEART)), 99) });
    for (const c of C) {
      if (!raid.length || c.stun > t) continue;
      const foe = raid.slice().sort((a, b) => Math.abs(a.pos - c.pos) - Math.abs(b.pos - c.pos))[0], d = Math.abs(foe.pos - c.pos);
      if (policy === 'old' || ready || d < RAID.cornered) { if (d > REACH) toward(c, foe.pos); else blow(c, foe); }
      else toward(c, HEART);
    }
    // kobolds
    for (const i of I) {
      if (i.stun > t) continue;
      if (policy === 'new' && raid.length) {
        const foe = raid.slice().sort((a, b) => Math.abs(a.pos - i.pos) - Math.abs(b.pos - i.pos))[0];
        if (Math.abs(foe.pos - i.pos) < REACH) blow(i, foe); else toward(i, HEART + 6);   // behind the heart
      } else if (rnd() < .02) i.dir = rnd() < .5 ? -1 : 1; else i.pos = Math.max(2, Math.min(26, i.pos + (i.dir || 1) * SPEED * .4 * DT));
    }
  }
  const H = units.filter(u => u.side === 'h');
  return { win: heart > 0 && H.every(h => !h.alive), down: H.filter(h => !h.alive && !h.fled).length, fled: H.filter(h => h.fled).length, heroes: H.length,
    creatures: units.filter(u => u.side === 'c' && u.alive).length, of: build.cr.length, kobolds: units.filter(u => u.side === 'i' && u.alive).length, impsOf: build.kobolds, heart: Math.max(0, heart) };
}
const pct = x => Math.round(x * 100) + '%', avg = (a, f) => (a.reduce((s, x) => s + f(x), 0) / a.length).toFixed(1);
for (const policy of POLICY === 'both' ? ['old', 'new'] : [POLICY]) {
  console.log(`\n== ${policy} ==`);
  console.log('build                          day heroes  won   creatures left  kobolds left  heart');
  for (const [name, b] of Object.entries(BUILDS)) for (const day of policy === 'old' ? [1] : DAYS) {
    const r = []; for (let i = 0; i < N; i++) r.push(fight(b, day, policy));
    console.log(`${name.padEnd(30)} ${String(day).padStart(3)} ${String(r[0].heroes).padStart(6)}  ${pct(r.filter(x => x.win).length / N).padStart(4)}   ${avg(r, x => x.creatures)}/${b.cr.length}`.padEnd(64) + `${avg(r, x => x.kobolds)}/${b.kobolds}`.padEnd(11) + avg(r, x => x.heart));
  }
}
