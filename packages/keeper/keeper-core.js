// keeper-core.js: the dungeon game's rules with no game in them: creatures and what draws them,
// happiness and loyalty, wages and pay day, training levels, research and the workshop, the creature
// council's vote, the dungeon heart. keeper.js wires them into the game; tools/keeper-rules-test.mjs runs
// them in Node.
//
//   const R = createKeeper({ now: () => gameMinutes, rules: { ... } })
//   creatures: R.add(id, kind) -> creature; R.get(id); R.remove(id); R.list(); R.count(kind)
//   mood:      R.adjust(id, delta, why) -> change (clamped 0-100); R.happy(id); R.loyal(id, delta)
//   rooms:     R.setRoom(id, kind, cells); R.rooms(kind?); R.cells(kind); R.beds(); R.freeBeds()
//   arrivals:  R.attract() -> kind | null (a finished room big enough, a free bed, food: what comes next)
//   wages:     R.wageOf(id); R.owed(); R.payday() -> { n, owed, by }; R.pay(gold) -> { ok, paid, changes };
//              R.missPay() -> { changes, leave: [ids], council: true }; R.pending()
//   work:      R.train(id) -> { xp, level, up }; R.research(id) -> { points, unlocked }; R.craft(id) -> { points, traps }
//   council:   stanceOf(words) -> 'wait' | 'strike' | 'leave' | null; R.stance(id) (by mood); vote(stances)
//   time:      R.hour({ hungry: [ids with no food], sleepless: [ids with no bed] }) -> { changes, leave, sulk }
//   heart:     R.heart(delta) -> hp (0 = the dungeon falls)
//   raids:     heroParty({ day, creatures: [{ kind, level }] }) -> { heroes: [{ kind, hp, dmg }] }; musterReady({ atMuster, total,
//              heroToHeart }) (RAID: the numbers; tools/keeper-raid-sim.mjs and browser-test/keeper-raid-test.mjs measure them)
//   save:      R.data() / R.load(x)
export const RULES = {
  happyStart: 70, loyalStart: 50,
  firstPayday: 8, paydayHours: 16, payWindow: 120,              // a pay day every 16 game hours (8 until 2026-12-20: it nagged every few minutes); the creatures give the keeper 2 game hours
  paidNothing: -14, paidOver: 8,               // an envelope with nothing in it; the most that gold over the wage can add
  paid: 12, paidEarly: 3, earlyWindow: 30,      // happiness for wages paid (and paid within half an hour of the demand)
  missed: -18, missedLoyal: -12, paidLoyal: 5,  // a pay day missed (still unpaid when the next one comes): happiness and loyalty; paid: loyalty
  late: -8, lateLoyal: -3, paidLate: 8,         // the hour is up and nothing paid: they grumble; paid late after all: most of it is forgiven
  slap: -6, lifted: -2, healed: 3, ate: 2, slept: 2, worked: 2, levelUp: 6, levelLoyal: 5,
  hungry: -4, sleepless: -4,                    // an hour hungry with no food in the hatchery / tired with no bed
  comradeDied: -5, victory: 6,                  // a creature struck down: the others; heroes driven off: those who fought
  complainBelow: 45, strikeBelow: 30, leaveBelow: 18,
  leaveChance: .5,                              // an hour below leaveBelow: (1 - loyalty/100) * this
  strikeHours: 2,
  xpLevels: [0, 4, 10, 18, 30],                 // xp for levels 1-5 (a training session is 1 xp)
  wageStep: .25, hpStep: 3,                     // each level: +25% wage, +3 health
  researchFor: { lightning: 20 }, trapEvery: 6,
  prisonMinutes: 720,                           // a prisoner left alone so long is enrolled as a pupil (half a game day; a skeleton until 2026-12-22)
  goldPerVein: 30, heartGold: 100, treasuryPerCell: 40,
  heartHp: 100,
};
// creature kinds: the body, the room that draws them (and how big it must be), wage, health, a blow's damage (their
// weapon in keeper.js, combat.js's numbers: dagger 2, axe 3, staff 2, war hammer 4, sword 3, a spider's fangs 2), their work
export const KINDS = {
  goblin:   { body: 'goblin',   label: 'goblin',      wants: 'lair',     minSize: 9, limit: 3, wage: 4,  hp: 10, dmg: 2, work: 'train',    temper: 'cheerful' },
  orc:      { body: 'orc',      label: 'orc warrior', wants: 'training', minSize: 9, limit: 2, wage: 8,  hp: 14, dmg: 3, work: 'train',    temper: 'gruff' },
  warlock:  { body: 'cultist',  label: 'warlock',     wants: 'library',  minSize: 9, limit: 2, wage: 10, hp: 9,  dmg: 2, work: 'research', temper: 'plain' },
  dwarf:    { body: 'dwarf',    label: 'dark dwarf',  wants: 'workshop', minSize: 9, limit: 2, wage: 7,  hp: 14, dmg: 4, work: 'craft',    temper: 'gruff' },
  gnoll:    { body: 'gnoll',    label: 'gnoll',       wants: 'treasury', minSize: 9, limit: 2, wage: 6,  hp: 12, dmg: 3, work: 'guard',    temper: 'greedy' },
  spider:   { body: 'spider',   label: 'spider',      wants: 'prison',   minSize: 9, limit: 2, wage: 3,  hp: 8,  dmg: 2, work: 'guard',    temper: 'plain' },
  mistress: { body: 'vampire',  label: 'Matron', wants: 'torture', minSize: 9, limit: 1, wage: 9, hp: 11, dmg: 3, work: 'guard',  temper: 'plain' },
  // never collected from lost property, and enrolled (keeper-enrol.js): keeps the body and the name they came with
  pupil:    { body: 'adventurer', label: 'pupil',     wants: null,       minSize: 0, limit: 9, wage: 2,  hp: 10, dmg: 3, work: 'train',    temper: 'plain' },
  // won over in the torture chamber, or given up the ghost there (keeper-torture.js): never drawn by a room
  renegade: { body: 'knight',   label: 'renegade',    wants: null,       minSize: 0, limit: 9, wage: 6,  hp: 12, dmg: 3, work: 'train',    temper: 'gruff' },
  ghost:    { body: 'ghost',    label: 'ghost',       wants: null,       minSize: 0, limit: 9, wage: 0,  hp: 6,  dmg: 1, work: 'guard',    temper: 'plain' },
  skeleton: { body: 'skeleton', label: 'skeleton',    wants: null,       minSize: 0, limit: 9, wage: 2,  hp: 10, dmg: 3, work: 'train',    temper: 'plain' },
};
// who comes first when several rooms would draw someone (after a first goblin): the specialists, then goblins
export const ARRIVAL_ORDER = ['orc', 'warlock', 'dwarf', 'mistress', 'gnoll', 'spider', 'goblin'];
export const ROOM_KINDS = ['lair', 'hatchery', 'treasury', 'training', 'library', 'workshop', 'prison', 'torture'];

// ---- hero raids: how strong a party comes, and how the creatures meet it (tools/keeper-raid-sim.mjs measures both)
export const RAID = {
  share: .42, perDay: .06, maxShare: .8,   // the party's strength (health x damage) against the creatures': 42% on day 1, +6% a day, at most 80%
  minHeroes: 2, maxHeroes: 6, hp: 6, hpPerDay: 1, maxHp: 14,   // heroes: 6 health on day 1, +1 a day after (at most 14)
  blowMs: 1700, heroBlowMs: 4200,          // between two blows, at speed 1: the creatures', the heroes' (a fight to follow and take a hand in)
  musterRadius: 2.6, musterShare: .6, heartAlarm: 5, cornered: 1.6,   // the muster at the heart (see musterReady)
};
// the party, by the dungeon and the day: [{ kind: 'knight' | 'adventurer' | 'mage', hp, dmg }]
//   creatures: [{ kind, level }] (those who would fight)
const HEROES = [{ kind: 'knight', dmg: 3 }, { kind: 'adventurer', dmg: 2 }, { kind: 'mage', dmg: 2 }];
export function heroParty({ day = 1, creatures = [], rules = {} } = {}) {
  const P = { ...RAID, ...rules }, d = Math.max(1, day | 0);
  const strength = creatures.reduce((a, c) => { const k = KINDS[c.kind]; return k ? a + (k.hp + 3 * ((c.level || 1) - 1)) * k.dmg : a; }, 0);
  const hp = Math.min(P.maxHp, P.hp + P.hpPerDay * (d - 1)), share = Math.min(P.maxShare, P.share + P.perDay * (d - 1));
  const per = hp * (HEROES.reduce((a, h) => a + h.dmg, 0) / HEROES.length);
  const n = Math.max(P.minHeroes, Math.min(P.maxHeroes, Math.round(strength * share / per)));
  return { heroes: Array.from({ length: n }, (_, i) => ({ ...HEROES[i % HEROES.length], hp })), strength, share, hp };
}
// the creatures go in together: when most of them stand at the heart, or a hero comes near it (a creature a hero
// reaches on its way fights back: RAID.cornered)
export function musterReady({ atMuster = 0, total = 0, heroToHeart = 99, rules = {} } = {}) {
  const P = { ...RAID, ...rules };
  return total > 0 && (atMuster >= Math.max(1, Math.ceil(total * P.musterShare)) || heroToHeart < P.heartAlarm);
}

// what a creature's words at the council mean
const LEAVE = /\b(leav(e|ing)|quit|go home|desert|walk out|find (another|a new|my own) (master|boss|keeper|dungeon|place|way out)|way out of (here|this)|done with (you|this)|i'?m (off|gone|out of here)|be gone|pack (up|my)|depart(ing)?|seek(ing)? (my fortune|more|another|a better|work|employment)|elsewhere|take my leave|STAYNOT)\b/i;
const STRIKE = /\b(strike|stop(ping)? (all )?work(ing)?|down tools|lay down|refuse to work|no more work|no gold,? no work|(not|won'?t|will not) (lift|dig|train|work)|sit (here|idle)|work for nothing)\b/i;
const WAIT = /\b(wait|patien(ce|t)|give (him|her|it|the boss|the keeper|them) time|one more (day|chance)|next pay ?day|trust|loyal|i'?ll stay|we stay|LEAVENOT)\b/i;
// a "no" before the word turns it: "I will not wait" takes no side, "I won't leave" waits, "I won't stay" leaves
// (Gemma E2B at the council, 2026-11-28: "I will not wait. I'll stop working until my gold is in my hands" read as wait)
const NOT = String.raw`\b(?:will not|won'?t|not|never|no longer|can'?t|cannot|refuse to|not going to)\s+(?:\w+\s+)?`;
const unsay = t => t.replace(new RegExp(NOT + String.raw`(?:wait|waiting)\b`, 'gi'), ' ')
  .replace(new RegExp(NOT + String.raw`(?:leave|leaving|go|quit|desert)\b`, 'gi'), ' LEAVENOT ')
  .replace(new RegExp(NOT + String.raw`(?:stay|staying)\b`, 'gi'), ' STAYNOT ');
export function stanceOf(words) {
  const t = unsay(String(words || '')); if (!t.trim()) return null;
  // the first that takes a side decides (a "wait... or I leave" is a threat to leave)
  const at = [[LEAVE, 'leave'], [STRIKE, 'strike'], [WAIT, 'wait']].map(([re, s]) => { const m = t.match(re); return m ? { s, i: m.index } : null; }).filter(Boolean);
  if (!at.length) return null;
  if (at.some(x => x.s === 'leave') && /\b(or|else|otherwise)\b/i.test(t)) return at.some(x => x.s === 'strike') ? 'strike' : 'leave';
  return at.sort((a, b) => a.i - b.i)[0].s;
}
// the council's outcome: the most votes; a tie goes to the milder (wait < strike < leave)
export function vote(stances) {
  const n = { wait: 0, strike: 0, leave: 0 };
  for (const s of stances) if (n[s] != null) n[s]++;
  const order = ['wait', 'strike', 'leave'], best = order.reduce((a, b) => n[b] > n[a] ? b : a, 'wait');
  return { outcome: best, votes: n };
}

export function createKeeper({ now = () => 0, rules = {} } = {}) {
  const R = { ...RULES, ...rules };
  const C = new Map(), rooms = new Map();
  let paySeq = 0, pay = null, last = null, carry = 0, misses = 0, research = 0, unlocked = [], craft = 0, traps = 0, heart = R.heartHp;
  const clamp = v => Math.max(0, Math.min(100, v));
  function add(id, kind, x = {}) {   // x: what was agreed when it was hired (keeper-jobs.js): { wage, level, happy, loyal, job }
    const k = KINDS[kind]; if (!k) throw new Error(`no creature kind "${kind}"`);
    const c = { id, kind, happy: clamp(R.happyStart + (x.happy || 0)), loyal: clamp(R.loyalStart + (x.loyal || 0)), xp: R.xpLevels[(x.level || 1) - 1] || 0, level: x.level || 1, arrived: now(), strikeUntil: 0, leaving: false, lastPaid: null, worked: 0, why: [], ...(x.wage ? { wage: x.wage, hiredAt: x.level || 1 } : {}), ...(x.job ? { job: x.job } : {}) };
    C.set(id, c); return c;
  }
  const get = id => C.get(id) || null;
  const remove = id => C.delete(id);
  const list = () => [...C.values()];
  const count = kind => list().filter(c => !c.leaving && (!kind || c.kind === kind)).length;
  function adjust(id, d, why = '') {
    const c = C.get(id); if (!c || !d) return 0;
    const was = c.happy; c.happy = clamp(c.happy + d);
    if (why) { c.why.push({ at: now(), d: Math.round(c.happy - was), why }); if (c.why.length > 8) c.why.shift(); }
    return c.happy - was;
  }
  const loyal = (id, d) => { const c = C.get(id); if (c) c.loyal = clamp(c.loyal + d); return c?.loyal ?? 0; };
  // rooms
  function setRoom(id, kind, cells, extra = {}) { rooms.set(id, { id, kind, cells: cells.map(c => ({ x: c.x, z: c.z })), size: cells.length, at: now(), ...extra }); return rooms.get(id); }
  const roomList = kind => [...rooms.values()].filter(r => !kind || r.kind === kind);
  const cells = kind => roomList(kind).reduce((a, r) => a + r.size, 0);
  const beds = () => roomList('lair').reduce((a, r) => a + (r.beds ?? Math.max(1, Math.floor(r.size / 2))), 0);   // (the game sets r.beds: the beds it could place)
  const freeBeds = () => beds() - count();
  // what a finished room draws: the first kind (specialists first) whose room is big enough, under its limit
  // (one per minSize squares of its room), with a bed free and a hatchery to eat from
  function attract() {
    if (freeBeds() <= 0 || !cells('hatchery')) return null;
    // the first comer to a new dungeon is a goblin (a lair is all it wants); then the specialists, then more goblins
    const order = count('goblin') ? ARRIVAL_ORDER : ['goblin', ...ARRIVAL_ORDER];
    for (const k of order) {
      const K = KINDS[k]; if (!K.wants) continue;
      const have = cells(K.wants); if (have < K.minSize) continue;
      if (count(k) < Math.min(K.limit, Math.floor(have / K.minSize))) return k;
    }
    return null;
  }
  // what each of them really did (envelope-core.js DEEDS): the same kind since the last pay day is counted, a level is the last one
  function deed(id, k, x = {}) {
    const c = C.get(id); if (!c) return null; const l = (c.deeds ||= []), was = l.find(d => !d.old && d.k === k && !/^(struck|task)$/.test(k));
    if (was) { Object.assign(was, x, { n: x.n ?? (was.n || 1) + 1, at: now() }); return was; }
    const d = { k, n: 1, ...x, at: now() }; l.push(d); while (l.length > 10) l.splice(Math.max(0, l.findIndex(q => q.old)), 1); return d;
  }
  const old = ids => { for (const id of ids) for (const d of C.get(id)?.deeds || []) d.old = true; };
  // wages
  const wageOf = id => { const c = C.get(id); if (!c) return 0; return Math.round((c.wage ?? KINDS[c.kind].wage) * (1 + R.wageStep * (c.level - (c.hiredAt || 1)))); };
  const owed = () => list().filter(c => !c.leaving).reduce((a, c) => a + wageOf(c.id), 0);
  function payday() {
    if (pay && !pay.done) return pay;
    const ids = list().filter(c => !c.leaving && wageOf(c.id) > 0).map(c => c.id);
    if (!ids.length) return null;
    pay = { n: ++paySeq, at: now(), by: now() + R.payWindow, ids, owed: ids.reduce((a, id) => a + wageOf(id), 0) + carry, back: carry, done: false };
    return pay;
  }
  const pending = () => pay && !pay.done ? pay : null;
  // gives (envelope-core.js): { id: { gold, worth } }, for those whose envelope is not the usual: other gold than the wage, and how much
  // of the wage a true word in it stands in for. Whoever is not in it gets the wage. Under half of what is owed is no pay day kept
  const giveOf = (id, gives) => Math.max(0, Math.round(gives?.[id]?.gold ?? wageOf(id)));
  const totalOf = gives => { const p = pending(); return p ? p.back + p.ids.reduce((a, id) => a + (C.has(id) ? giveOf(id, gives) : 0), 0) : 0; };
  function payOdd(id, gives, early, late) {
    const c = C.get(id), w = Math.max(1, wageOf(id)), g = giveOf(id, gives), base = late ? R.paidLate : R.paid + (early ? R.paidEarly : 0), part = Math.min(1, g / w + (gives[id].worth || 0));
    const d = g > w ? base + Math.min(R.paidOver, Math.ceil(R.paidOver * (g - w) / w)) : Math.round(R.paidNothing + (base - R.paidNothing) * part);
    c.lastPaid = now(); c.strikeUntil = 0; loyal(id, late ? 0 : g >= w ? R.paidLoyal : Math.round(R.paidLoyal * (2 * part - 1)));
    return { id, d: adjust(id, d, g > w ? 'paid more than the wage' : g < w ? 'paid less than the wage' : late ? 'paid late' : 'paid') };
  }
  function payNow(gold, gives = null) {
    const p = pending(); if (!p) return { ok: false, why: 'no wages are owed' };
    if (gives) {
      const total = totalOf(gives); if (gold < total) return { ok: false, why: `not enough gold (${total} in the envelopes, ${Math.floor(gold)} in the treasury)` };
      const early = now() - p.at <= R.earlyWindow, wages = p.ids.reduce((a, id) => a + wageOf(id), 0), kept = (total - p.back) * 2 >= wages;
      p.done = 'paid'; p.paidAt = now(); last = { n: p.n, how: 'paid', at: now(), late: !!p.late }; carry = 0; if (kept) misses = 0;
      const changes = p.ids.filter(id => C.has(id)).map(id => payOdd(id, gives[id] ? gives : { ...gives, [id]: {} }, early, p.late)); old(p.ids);
      return { ok: true, paid: total, changes, early, late: !!p.late };
    }
    if (gold < p.owed) return { ok: false, why: `not enough gold (${p.owed} owed, ${Math.floor(gold)} in the treasury)` };
    p.done = 'paid'; p.paidAt = now(); last = { n: p.n, how: 'paid', at: now(), late: !!p.late }; carry = 0; misses = 0; old(p.ids);
    const early = now() - p.at <= R.earlyWindow, changes = [];
    for (const id of p.ids) { const c = C.get(id); if (!c) continue; c.lastPaid = now(); changes.push({ id, d: adjust(id, p.late ? R.paidLate : R.paid + (early ? R.paidEarly : 0), p.late ? 'paid late' : early ? 'paid promptly' : 'paid') }); loyal(id, p.late ? 0 : R.paidLoyal); c.strikeUntil = 0; }
    return { ok: true, paid: p.owed, changes, early, late: !!p.late };
  }
  // the hour is up and nothing paid: they grumble, and the money is still owed (and still taken) until the next pay day
  function latePay() {
    const p = pending(); if (!p || p.late) return null; p.late = true;
    for (const id of p.ids) { adjust(id, R.late, 'wages late'); loyal(id, R.lateLoyal); }
    return { owed: p.owed, ids: p.ids };
  }
  // one pay day missed sends nobody away: the second in a row does
  const mayLeave = () => misses > 1;
  // the next pay day came with the last one unpaid: everyone is angry, what was owed is owed on top of the new wages,
  // and the second time running the bitterest leave
  function missPay() {
    const p = pending(); if (!p) return null;
    p.done = 'missed'; carry = p.owed; misses++; last = { n: p.n, how: 'missed', at: now() };
    const changes = [], leave = [];
    for (const id of p.ids) { const c = C.get(id); if (!c) continue; changes.push({ id, d: adjust(id, R.missed, 'not paid') }); loyal(id, R.missedLoyal); if (mayLeave() && c.happy < R.leaveBelow && c.loyal < 40) leave.push(id); }
    return { changes, leave, council: true, owed: p.owed };
  }
  // a creature's stance at the council, by its mood (on rails; above rails its own words decide)
  function stance(id) { const c = C.get(id); if (!c) return 'wait'; return mayLeave() && c.happy < R.leaveBelow + 4 && c.loyal < 45 ? 'leave' : c.happy < R.strikeBelow + 8 ? 'strike' : 'wait'; }
  function strike(ids, hours = R.strikeHours) { for (const id of ids) { const c = C.get(id); if (c) c.strikeUntil = now() + hours * 60; } }
  const striking = id => (C.get(id)?.strikeUntil || 0) > now();
  // work
  const levelFor = xp => R.xpLevels.reduce((lv, need, i) => xp >= need ? i + 1 : lv, 1);
  function train(id) {
    const c = C.get(id); if (!c) return null;
    c.xp++; c.worked++; const lv = Math.min(R.xpLevels.length, levelFor(c.xp)), up = lv > c.level;
    if (up) { c.level = lv; adjust(id, R.levelUp, 'grew stronger'); loyal(id, R.levelLoyal); }
    else adjust(id, R.worked, 'trained');
    return { xp: c.xp, level: c.level, up };
  }
  function doResearch(id) {
    const c = C.get(id); if (!c) return null;
    c.worked++; research += c.level * 2; adjust(id, R.worked, 'studied');
    const got = Object.entries(R.researchFor).filter(([k, n]) => research >= n && !unlocked.includes(k)).map(([k]) => k);
    unlocked.push(...got);
    return { points: research, unlocked: got };
  }
  function doCraft(id) {
    const c = C.get(id); if (!c) return null;
    c.worked++; const before = Math.floor(craft / R.trapEvery); craft += c.level; adjust(id, R.worked, 'crafted');
    const made = Math.floor(craft / R.trapEvery) - before; traps += made;
    return { points: craft, made };
  }
  const useTrap = () => { if (traps <= 0) return false; traps--; return true; };
  // every game hour: hunger and sleeplessness hurt; the unhappiest may sulk, strike or leave
  function hour({ hungry = [], sleepless = [], rand = Math.random } = {}) {
    const changes = [], leave = [], sulk = [];
    for (const id of hungry) changes.push({ id, d: adjust(id, R.hungry, 'hungry with nothing in the canteen') });
    for (const id of sleepless) changes.push({ id, d: adjust(id, R.sleepless, 'no bed to sleep in') });
    for (const c of list()) {
      if (c.leaving) continue;
      if (misses !== 1 && c.happy < R.leaveBelow && rand() < (1 - c.loyal / 100) * R.leaveChance) leave.push(c.id);
      else if (c.happy < R.strikeBelow) sulk.push(c.id);
    }
    return { changes, leave, sulk };
  }
  const heartHp = d => { if (d) heart = Math.max(0, Math.min(R.heartHp, heart + d)); return heart; };
  function data() { return { C: list(), rooms: roomList(), paySeq, pay, last, carry, misses, research, unlocked, craft, traps, heart }; }
  function load(x) {
    C.clear(); rooms.clear(); if (!x) return;
    for (const c of x.C || []) C.set(c.id, c);
    for (const r of x.rooms || []) rooms.set(r.id, r);
    paySeq = x.paySeq || 0; pay = x.pay || null; last = x.last || null; carry = x.carry || 0; misses = x.misses || 0; research = x.research || 0; unlocked = x.unlocked || []; craft = x.craft || 0; traps = x.traps || 0; heart = x.heart ?? R.heartHp;
  }
  function clear() { load(null); paySeq = 0; pay = null; last = null; carry = 0; misses = 0; research = 0; unlocked = []; craft = 0; traps = 0; heart = R.heartHp; }
  return {
    rules: R, add, get, remove, list, count, adjust, loyal, happy: id => C.get(id)?.happy ?? 0,
    setRoom, rooms: roomList, removeRoom: id => rooms.delete(id), cells, beds, freeBeds, attract,
    deed, totalOf, wageOf, owed, payday, pending, pay: payNow, latePay, missPay, mayLeave, carried: () => carry, lastPay: () => last, stance, strike, striking,
    train, research: doResearch, craft: doCraft, useTrap, traps: () => traps, researchPoints: () => research, unlocked: k => k ? unlocked.includes(k) : unlocked.slice(), unlock: k => { if (!unlocked.includes(k)) unlocked.push(k); },
    levelFor, hour, heart: heartHp, data, load, clear,
  };
}
