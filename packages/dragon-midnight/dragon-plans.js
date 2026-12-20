// dragon-plans.js: any plan you can describe (design/dragon-any-plan.md). The part with no game in it: what there is to do a plan with
// (places, things, steps), the question to the model, the check of its answer (app/schemes-core.js does the checking: names, order, what
// is held), the ledger of what really happened, and whether a line is true of the ledger. The stage is dragon.js. Tests: plans-test.mjs
import { fmt, HOUSES, SOAKED, PLANS, unstage } from './dragon-core.js';
const S = () => globalThis.TablefolkSchemes;
export const FOLK = ['pike', 'hodge', 'rusk', 'farthing', 'midge'];
export const NAME = { pike: 'Captain Pike', hodge: 'Hodge', rusk: 'Rusk', farthing: 'Mr. Farthing', midge: 'Midge' };

// ---- where. x, z: where a person stands; work: where a thing lies or a hole is dug
export const SPOTS = {
  road: { name: 'the south road', names: ['south road', 'road', 'gate', 'south gate', 'the way in', 'entrance', 'road into the village'], x: 0, z: 10, work: { x: 0, z: 8.5 }, path: 1 },
  green: { name: 'the green', names: ['green', 'village green', 'square', 'middle of the village', 'village'], x: 0, z: 2, work: { x: -1.5, z: 3.5 }, path: 2 },
  goose: { name: 'the Goose', names: ['goose', 'inn', 'the inn', 'tavern', 'pub', 'taproom', 'kitchen', 'back room', 'cellar'], x: 11, z: 3, work: { x: 11, z: 3 }, inside: true },
  door: { name: 'the front of the Goose', names: ['goose door', 'front door', 'outside the goose', 'outside the inn', 'in front of the goose'], x: 6, z: 4, work: { x: 5, z: 3 }, path: 3 },
  smithy: { name: 'the smithy', names: ['smithy', 'forge', "hodge's forge", 'blacksmith'], x: -11, z: 4, work: { x: -11, z: 5 }, inside: true, path: 4 },
  watch: { name: 'the watch house', names: ['watch house', 'watchhouse', 'guardhouse', 'lock up'], x: 9, z: -11, work: { x: 9, z: -11 }, inside: true },
  well: { name: 'the well', names: ['well'], x: -5, z: 6, work: { x: -4, z: 5 } },
  tower: { name: 'the bell tower', names: ['bell tower', 'tower', 'bell', 'belfry'], x: -5, z: -9, work: { x: -4, z: -9 } },
  tent: { name: "Mr. Farthing's tent", names: ['tent', "farthing's tent", 'cart', "farthing's cart"], x: -12, z: -7, work: { x: -11, z: -6 } },
};
// ---- with what. n: how many there are, man: of these a person carries one at a time; liquid: can be poured
export const THINGS = {
  beer: { name: 'barrel of beer', names: ['beer', 'barrels', 'beer barrel', 'ale', 'barrels of beer', 'barrel'], at: 'goose', n: 4, liquid: true, look: 'barrel', many: 'barrels of beer' },
  water: { name: 'bucket of water', names: ['water', 'buckets', 'bucket', 'buckets of water', 'well water'], at: 'well', n: 40, liquid: true, look: 'bucket', many: 'buckets of water' },
  food: { name: 'dish of hot goose', names: ['goose dinner', 'supper', 'food', 'dinner', 'pie', 'roast goose', 'meal', 'feast', 'roast', 'meat', 'cooked goose', 'hot goose'], at: 'goose', n: 4, look: 'dish', many: 'dishes of hot goose' },
  bread: { name: 'basket of bread', names: ['bread', 'loaf', 'loaves', 'cheese', 'herring'], at: 'goose', n: 3, look: 'dish', many: 'baskets of bread' },
  table: { name: 'table', names: ['tables', 'bench', 'benches', 'furniture', 'chairs'], at: 'goose', n: 3, look: 'plank', many: 'tables' },
  mugs: { name: 'tray of mugs', names: ['mugs', 'tankards', 'cups', 'pots', 'pans', 'pots and pans'], at: 'goose', n: 2, look: 'dish', many: 'trays of mugs' },
  blankets: { name: 'pile of blankets', names: ['blankets', 'blanket', 'bedding', 'sheets', 'sheet', 'washing', 'cloth', 'canvas'], at: 'watch', n: 4, look: 'cloth', many: 'piles of blankets' },
  shovel: { name: 'shovel', names: ['shovels', 'spade', 'spades', 'pick', 'tools'], at: 'watch', n: 3, look: 'pole', many: 'shovels' },
  lantern: { name: 'lantern', names: ['lanterns', 'lamp', 'torch', 'torches', 'candles', 'lights'], at: 'watch', n: 5, look: 'lamp', many: 'lanterns' },
  rope: { name: 'coil of rope', names: ['rope', 'ropes', 'net', 'chain', 'chains'], at: 'tower', n: 2, look: 'cloth', many: 'coils of rope' },
  planks: { name: 'stack of planks', names: ['planks', 'plank', 'wood', 'boards', 'timber', 'logs', 'fence'], at: 'smithy', n: 5, look: 'plank', many: 'stacks of planks' },
  iron: { name: 'armful of iron', names: ['iron', 'nails', 'horseshoes', 'scrap', 'metal', 'spikes'], at: 'smithy', n: 3, look: 'plank', many: 'armfuls of iron' },
  hay: { name: 'bale of hay', names: ['hay', 'straw', 'bales', 'haystack'], at: 'tent', n: 5, look: 'bale', many: 'bales of hay' },
  cashbox: { name: "Mr. Farthing's cash box", names: ['cash box', 'money', 'gold', 'coins', 'treasure', 'purse', 'jewels'], at: 'tent', n: 1, look: 'box' },
  paper: { name: 'sheet of paper', names: ['paper', 'deed', 'contract', 'letter', 'document', 'sign', 'ledger', 'bill of sale', 'paint'], at: 'tent', n: 3, look: 'dish', many: 'sheets of paper' },
};
export const DIG = 110, SHOVEL = 2, BUILD = 24, LEAK = 1 / 170;   // minutes of one pair of hands for a ditch across a road; how much faster with a shovel; minutes to build; what bare earth drinks, a minute
const plural = (t, n) => !THINGS[t].many ? THINGS[t].name : n === 1 ? 'one ' + THINGS[t].name : `${n} ${THINGS[t].many}`;
const pct = x => `${Math.round(x * 100)}%`, list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1), clip = (t, n) => S().clip(t, n);

// ---- the steps there are. ends: nothing comes after it (it lasts until he is here)
const held = (st, sim) => sim.hold.has(st.thing) ? '' : 'not held';
export const JOB = { forge: { who: ['hodge'], plan: 'hatch', does: 'light the forge and keep it white hot' }, bellows: { who: ['rusk', 'pike'], plan: 'hatch', does: 'work the bellows' }, charcoal: { who: ['pike', 'rusk', 'farthing'], plan: 'hatch', job: 'coal', does: 'carry charcoal to the forge' },
  soak: { who: ['pike', 'rusk', 'hodge'], plan: 'water', job: 'water', does: 'carry water and soak the houses' }, fill: { who: ['midge'], plan: 'water', does: 'fill buckets at the well' },
  haul: { who: ['pike', 'rusk', 'hodge'], plan: 'fight', does: 'drag Auntie, the old siege engine, on to the green' }, bolt: { who: ['hodge'], plan: 'fight', does: 'forge a bolt for Auntie' }, aim: { who: ['pike'], plan: 'fight', does: 'aim Auntie at midnight' } };
export const AT_HIM = ['say', 'sing', 'offer', 'throw', 'hide', 'kneel', 'dance', 'lie down', 'wait', 'hold a light', 'make a noise'];
export const VERBS = {
  take: { form: '{"act":"take","thing":<thing>,"n":<how many trips>}: fetch it; every one of them goes to where you "put" or "pour" it next', args: { thing: 'thing', n: 'number?' },
    needs: (st, sim) => { const t = sim.things.get(st.thing); return !t ? 'there is none' : t.n <= 0 ? `there is no ${t.name} left` : ''; },
    after: (st, sim) => { const t = sim.things.get(st.thing); st.n = Math.min(st.n || 1, t.n, st.thing === 'water' ? 12 : 4); t.n -= st.n; sim.hold.add(st.thing); } },
  put: { form: '{"act":"put","thing":<thing you took>,"at":<place>}', args: { thing: 'thing', at: 'place' }, needs: held, after: (st, sim) => sim.hold.delete(st.thing), seen: true },
  pour: { form: '{"act":"pour","thing":<beer or water you took>,"at":<place>}: into the ditch there, if one was dug', args: { thing: 'thing', at: 'place' }, needs: (st, sim) => !THINGS[st.thing]?.liquid ? 'that cannot be poured' : held(st, sim), after: (st, sim) => sim.hold.delete(st.thing), seen: true },
  dig: { form: '{"act":"dig","at":<place>}: a ditch; two people with shovels need an hour', args: { at: 'place' }, needs: st => SPOTS[st.at]?.inside ? 'nobody digs up a floor' : '', after: () => {}, seen: true },
  build: { form: '{"act":"build","what":<a wall, a decoy, a sign, a stage ...>,"at":<place>}: out of what was put there', args: { what: 'text', at: 'place' }, needs: () => '', after: () => {}, seen: true },
  ring: { form: '{"act":"ring"}: the bell', args: {}, needs: () => '', after: () => {}, seen: true },
  tell: { form: '{"act":"tell","who":<person>,"say":<words>}: go to them and say it', args: { who: 'person' }, needs: () => '', after: () => {}, seen: true },
  job: { form: `{"act":"job","job":<one of: ${Object.entries(JOB).map(([k, j]) => `"${k}" (${j.who.map(w => NAME[w]).join(' or ')}: ${j.does})`).join(', ')}>}: until it is done or he comes; the last step but "stand"`, args: { job: 'text' }, needs: st => { st.job = jobOf(st.job); return st.job ? '' : 'there is no such job'; }, after: () => {}, seen: true },
  stand: { form: `{"act":"stand","at":<place>,"do":<one of: ${AT_HIM.join(', ')}>,"thing":<a thing, for offer or throw>,"say":<the words, for him>}: where you are when he comes; always the last step`, args: { at: 'place', do: 'text?', thing: 'thing?' }, needs: () => '', after: st => { st.do = doOf(st.do); }, seen: true },
};
const jobOf = s => { const w = S().plain(s); return Object.keys(JOB).find(k => w === k || w.includes(k)) || (/water|soak|wet/.test(w) ? 'soak' : /coal/.test(w) ? 'charcoal' : /auntie|siege/.test(w) ? 'haul' : ''); };
const doOf = s => { const w = S().plain(s || 'wait'); return AT_HIM.find(k => w === k) || AT_HIM.find(k => w.includes(k.split(' ')[0])) || (/speak|talk|shout|read|sell|ask|bargain|greet|tell/.test(w) ? 'say' : /give|show|serve|present/.test(w) ? 'offer' : /drum|bang|clap|ring/.test(w) ? 'make a noise' : 'wait'); };

// ---- what each of them knows and feels tonight, said to the model as facts. G: { L, K }
export function feels(id, { L, K }) {
  const b = L.belief?.[id], out = [], awake = K.awake?.[id];
  if (id === 'midge') out.push(awake ? 'You remember the other evenings. You have touched the egg.' : 'You believe the porter at once: you are nine, and you notice things.');
  else if (id === 'farthing') out.push(K.facts?.farthing ? 'You stole something up the mountain, you remember the other evenings, and you are ashamed.' : 'You would like to be somewhere else by midnight, and you give a splendid reason that is plainly not the real one.');
  else out.push(awake ? 'You have felt the egg move under your hand. You remember the other evenings, and you trust the porter.' : b >= 2 ? 'The porter told you twice what would happen and it did: you believe there will be a dragon at midnight. You have never seen one.' : b === 1 ? 'The porter told you something would happen and it did. You are half persuaded. You have never seen a dragon.' : 'You think the porter is making it up: nothing has ever happened here.');
  if (id === 'pike') out.push(L.lied ? 'The porter lied to you today, and you know it.' : '', L.pikeKnows ? '' : 'You worry about where your daughter Midge will be at midnight.');
  if (id === 'hodge') out.push(L.key?.hodge ? 'Your hands shake, the porter knows, and was kind about it: you can work in front of them.' : 'You will not light the forge or hold a hammer in front of people tonight. You say no to that shortly, with some dull reason: it is late, the iron is cold. Anything else you may do, grumbling.');
  if (id === 'rusk') out.push(L.key?.rusk || awake ? 'You have stopped running away.' : 'With somebody beside you, you would do anything. Alone you stay indoors, and say it is about the herring.');
  if (L.refused?.[id]) out.push('You said no to the last thing the porter asked.');
  return out.filter(Boolean).join(' ');
}
const WHO = { pike: 'Captain Ysolde Pike, the watch: brave, dry, keeps a log', hodge: 'Hodge, the smith: few words, gloomy, kind', rusk: "Rusk, the innkeeper: cheerful, loud, loves his beer and his goose", farthing: 'Mr. Tobit Farthing, a merchant: smooth, vain, a coward who would like not to be', midge: "Midge, Pike's daughter, nine: quick, literal, fearless" };
// what the players know may be said; nothing else is told (a secret the model does not have cannot slip out)
export function facts({ L, K }) {
  const f = K.facts || {}, out = ['A dragon comes up the south road at ten to midnight. He is as long as four carts. He can be seen, spoken to, and he stops to look at things.'];
  if (f.searching) out.push('He is looking for something. He asks "WHERE?" If nobody can tell him, he burns houses.'); else out.push('If nothing is done he burns the houses.');
  if (f.egg) out.push(`What he wants is his egg, which was stolen. It is ${L.egg?.where === 'player' ? "in the porter's arms" : L.egg?.where === 'forge' ? 'in the forge' : L.egg?.where === 'hearth' ? 'by the fire in the Goose' : L.egg?.where === 'open' ? 'in an open crate' : 'still nailed up in a crate'}.`);
  if (f.forge && f.egg) out.push('The egg wakes only in a white-hot forge: charcoal, bellows, and the smith.');
  return out;
}
export const scene = (id, { left } = {}) => ({ at: 'goose', holds: [], people: FOLK.filter(p => p !== id).map(p => ({ id: p, name: NAME[p], names: [p] })), places: Object.entries(SPOTS).map(([k, s]) => ({ id: k, name: s.name, names: s.names })), things: Object.entries(THINGS).map(([k, t]) => ({ id: k, name: t.name, names: t.names, at: t.at, n: left?.[k] ?? t.n })) });

export function prompt(text, G) {
  const { L } = G, left = stock(L), here = FOLK.filter(id => !G.gone?.(id));
  return [{ role: 'system', content: `A comic, warm story for all ages: the village of Cold Supper, one evening. At supper in the inn a travelling porter stands up and says what the village should do about the dragon. You decide how each of the people at the table answers, from what they know and feel, and what each of them then does.

What is known:
${facts(G).map(f => '- ' + f).join('\n')}
It is ${fmt(L.min)}. He comes at 23:50. Crossing the village takes a minute.

The people:
${here.map(id => `- "${id}": ${WHO[id]}. ${feels(id, G)}`).join('\n')}

Places: ${Object.values(SPOTS).map(s => s.name).join(', ')}.
Things there are: ${Object.entries(THINGS).filter(([k]) => left[k] > 0).map(([k, t]) => `${t.name} (${left[k]}, at ${SPOTS[t.at].name})`).join(', ')}.

What people can do, one step after another:
${Object.values(VERBS).map(v => v.form).join('\n')}

Rules:
- The plan is the porter's, whatever it is. Take it seriously and do it as it was said, with the things there are. Nobody says that it cannot be done. If a part of it cannot be, they do the nearest thing that can.
- Nobody adds a different plan. Whoever does not believe in it may refuse, and says why as themselves; somebody half persuaded may do a small part of it, or do it their own way. Midge always joins in. At least one grown person does something, unless all of them think the porter is mad.
- A person has at most 5 steps, and whoever helps ends with "stand".
${G.K.facts?.egg ? '- The egg is the porter\'s business: nobody else takes it or promises it.\n' : ''}- "answer" is what they say at the table now: one or two short sentences, at most 22 words, dry and funny, in their own voice. Nothing is done yet, so nobody says that anything is done. Nobody promises what is not in their own steps. Nobody says they know how it will end.

Answer with one JSON object and nothing else:
{"name":"<the plan in 2 to 5 words>","does":"<what the village does, one sentence, at most 16 words>","people":{${here.map(id => `"${id}":{"joins":true or false,"answer":"..","steps":[..]}`).join(',')}}}` },
  { role: 'user', content: `The porter stands up and says: "${clip(String(text).replace(/"/g, "'"), 400)}"\nThe JSON object only, beginning with {` }];
}
// what is left to take
export const stock = L => Object.fromEntries(Object.entries(THINGS).map(([k, t]) => [k, Math.max(0, t.n - (L.taken?.[k] || 0))]));

// the model's answer, checked person by person -> { plan, errors }; plan null when nothing of it can be used
// a small quant writes a good plan and one bracket too many, or too few: mended, first by leaving the odd one out, then by closing what is open
export function mend(raw) {
  const t = String(raw || ''), a = t.indexOf('{'); if (a < 0) return null;
  for (const drop of [true, false]) {
    const open = []; let out = '', str = false;
    for (let i = a; i < t.length; i++) {
      const c = t[i]; if (str) { out += c; if (c === '\\') out += t[++i] ?? ''; else if (c === '"') str = false; continue; }
      if (c === '"') str = true; else if (c === '{' || c === '[') open.push(c === '{' ? '}' : ']');
      else if (c === '}' || c === ']') { if (open.at(-1) !== c) { if (drop && c === '}' || !open.includes(c)) continue; while (open.at(-1) !== c) out = out.replace(/,\s*$/, '') + open.pop(); } open.pop(); out += c; if (!open.length) break; continue; }
      out += c;
    }
    if (str) out += '"'; try { const o = JSON.parse((out + open.reverse().join('')).replace(/,\s*([}\]])/g, '$1')); if (o && typeof o === 'object') return o; } catch {}
  }
  return null;
}
export function read(raw, text, G) {
  const o = typeof raw === 'string' ? (p => p?.people ? p : mend(raw))(S().parse(raw)) : raw, errors = []; if (!o?.people || typeof o.people !== 'object') return { plan: null, errors: ['not one JSON object with "people"'] };
  const left = stock(G.L), p = { name: clip(String(o.name || 'The porter\'s plan').replace(/^["']|["'.]+$/g, ''), 34), does: clip(o.does || text, 120), said: clip(text, 400), people: {}, bad: [] };
  for (const id of FOLK) {
    if (G.gone?.(id)) continue; const r = o.people[id] || Object.entries(o.people).find(([k]) => S().plain(k).includes(id))?.[1]; if (!r) { errors.push(`"${id}" is missing`); continue; }
    const yes = r.joins !== false && !/^(no|false)$/i.test(String(r.joins)), sc = scene(id, { left });
    // (a job is done where it is, and what somebody else digs or brings is there for everyone)
    // (put down and then poured out, in one place, is pouring)
    const raws = (Array.isArray(r.steps) ? r.steps : []).filter((st, i, all) => !(st?.act === 'put' && all.slice(i + 1).some(q => q?.act === 'pour' && S().plain(q.thing) === S().plain(st.thing))));
    const c = yes ? S().check(raws, sc, VERBS, { most: 6 }) : { steps: [], bad: [], fixed: [] }, steps = []; let end = null;
    for (const st of c.steps) { if (st.act === 'job' && !JOB[st.job].who.includes(id)) { c.bad.push({ act: 'job', why: `${NAME[id]} cannot do "${st.job}"` }); continue; } if (st.act === 'stand') { end = st; continue; } steps.push(st); if (st.act === 'take') left[st.thing] = Math.max(0, left[st.thing] - (st.n || 1)); }
    if (end?.say) { const t = spoken(end.say).replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim(); end = { ...end, say: t.length > 2 ? t : undefined }; }   // (no stage directions)
    // what they mean to hold at midnight they fetch, if there is any; if there is none they hold nothing
    if (end?.thing && !steps.some(st => st.thing === end.thing)) { if (left[end.thing] > 0) { left[end.thing]--; steps.push({ act: 'take', thing: end.thing, n: 1 }); } else end = { ...end, thing: undefined }; }
    for (const b of c.bad) p.bad.push({ who: id, act: b.act, why: b.why });
    const answer = spoken(r.answer ?? r.say); if (!answer) errors.push(`"${id}" has no "answer"`);
    p.people[id] = { yes: yes && (steps.length > 0 || !!end), answer, steps: compile(steps), end, i: 0, hold: [], failed: [] };
  }
  if (!Object.values(p.people).some(x => x.answer)) return { plan: null, errors };
  if (p.bad.length) errors.push(...p.bad.map(b => `${b.who}: ${b.act} (${b.why})`));
  return { plan: p, errors };
}
// said at table to nobody in particular: is it a plan for the evening, or talk to whoever sits beside you?
export const sounds = t => !/\?\s*$/.test(t) && t.trim().split(/\s+/).length > 4 && !/^\s*(?:who|what|why|when|where|how|i think you|are you|do you|did you)\b/i.test(t) && (/\b(?:we(?:'ll| will| all)?|let'?s|let us|every(?:body|one)|all of (?:us|you)|the plan)\b/i.test(t) || /\b(?:pike|hodge|rusk|farthing|midge)\b/i.test(t) && /\b(?:him|he|the dragon|midnight)\b/i.test(t));
// the steps as they are carried out: fetched and put down are one errand ("carry"); fetched and kept is "get"
export function compile(steps) {
  const out = [], open = {};
  for (const st of steps) {
    if (st.act === 'take') { open[st.thing] = { act: 'get', thing: st.thing, n: st.n || 1, ...(st.say ? { say: st.say } : {}) }; out.push(open[st.thing]); }
    else if (st.act === 'put' || st.act === 'pour') { const g = open[st.thing]; if (g) out.splice(out.indexOf(g), 1); delete open[st.thing]; out.push({ act: 'carry', thing: st.thing, n: g?.n || 1, at: st.at, pour: st.act === 'pour', say: st.say || g?.say }); }
    else out.push({ ...st });
  }
  return out;
}
export const spoken = t => clip(unstage(t).replace(/^\s*[\w. ]{2,16}:\s*/, '').replace(/^[\s"“]+|[\s"”]+$/g, '').replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' '), 190);
export const label = st => { const a = SPOTS[st.at]?.name; return { get: () => `fetching ${plural(st.thing, st.n).replace(/^one /, 'a ')}`, carry: () => `${st.pour ? 'pouring' : 'carrying'} ${plural(st.thing, st.n).replace(/^one /, 'a ')} ${st.pour ? 'out at' : 'to'} ${a}`, dig: () => `digging at ${a}`, build: () => `building ${st.what} at ${a}`, ring: () => 'ringing the bell', tell: () => `talking to ${NAME[st.who]}`, job: () => JOB[st.job].does, stand: () => `at ${a}` }[st.act](); };

// ---- the ledger: what really stands where. work: { kind: 'ditch' | 'build' | 'pile', at, done, has: { thing: n }, poured: { beer: n }, level, by: [] }
export const newOwn = plan => ({ plan, works: [], log: [], said: [] });
export const workAt = (O, kind, at, what = '') => O.works.find(w => w.kind === kind && w.at === at && (!what || w.what === what));
export function work(O, kind, at, what = '') { let w = workAt(O, kind, at, what); if (!w) O.works.push(w = { kind, at, ...(what ? { what } : {}), done: 0, has: {}, poured: {}, level: 0, by: [] }); return w; }
export const note = (O, min, who, what) => { O.log.push({ min, who, what }); };
export function dig(O, at, who, dm, shovel) { const w = work(O, 'ditch', at); if (!w.by.includes(who)) w.by.push(who); w.done = Math.min(1, w.done + dm * (shovel ? SHOVEL : 1) / DIG); return w; }
export function pour(O, at, who, thing) { const d = workAt(O, 'ditch', at); const w = d && d.done > .15 ? d : work(O, 'pool', at), by = w.kind === 'ditch' ? w.pourers ||= [] : w.by; if (!by.includes(who)) by.push(who); w.poured[thing] = (w.poured[thing] || 0) + 1; const size = { beer: .3, water: .05 }[thing] || .1; w.level = Math.min(1, w.level + size / Math.max(.35, w.kind === 'ditch' ? w.done : 1)); return w; }
export function put(O, at, who, thing) { const w = work(O, 'pile', at); if (!w.by.includes(who)) w.by.push(who); w.has[thing] = (w.has[thing] || 0) + 1; return w; }
export function build(O, at, who, what, dm) { const w = work(O, 'build', at, what), pile = workAt(O, 'pile', at); if (!w.by.includes(who)) w.by.push(who); w.of ||= pile ? Object.keys(pile.has) : []; if (pile) w.of = Object.keys(pile.has); if (!w.of.length) return w; w.done = Math.min(1, w.done + dm / BUILD); return w; }
export const leak = (O, dm) => { for (const w of O.works) if (w.level > 0) w.level = Math.max(0, w.level - LEAK * dm); };   // bare earth drinks what is poured on it
const full = l => l > .75 ? 'it is full' : l > .4 ? 'it is half full' : l > .12 ? 'only a puddle is left at the bottom' : 'the earth has drunk all of it';
export function describe(w) {
  const at = SPOTS[w.at].name, by = list(w.by.map(i => NAME[i])), drink = Object.keys(w.poured), poured = drink.map(k => plural(k, w.poured[k])).join(' and ');
  if (w.kind === 'ditch') return `a ditch at ${at}, ${w.done >= 1 ? 'dug right across' : `only ${pct(w.done)} dug`} by ${by}${poured ? `; ${poured} poured in by ${list((w.pourers || []).map(i => NAME[i]))}: ${full(w.level)}` : ', empty'}`;
  if (w.kind === 'pool') return `${poured} poured out on the ground at ${at} by ${by}: ${w.level > .12 ? 'a puddle' : 'the earth has drunk it, and there is a smell'}`;
  if (w.kind === 'build') return w.of?.length ? `${/^(a|an|the|some|two|three) /i.test(w.what) ? w.what : 'a ' + w.what} at ${at}, made of ${list(w.of.map(k => THINGS[k].many || THINGS[k].name))} by ${by}, ${w.done >= 1 ? 'finished' : `${pct(w.done)} finished`}` : `no ${w.what.replace(/^(a|an|the) /i, '')} at ${at}: ${by} had nothing to build it out of`;
  return `${list(Object.entries(w.has).map(([k, n]) => plural(k, n)))} put down at ${at} by ${by}`;
}
// everything that is so at this minute, as sentences; only: at one place
export function ledger(O, { L, at = null } = {}) {
  const out = O.works.filter(w => !at || w.at === at).map(describe);
  if (!at) { for (const id of FOLK) { const p = O.plan.people[id]; if (!p) continue; if (!p.yes) { out.push(`${NAME[id]} did not join in`); continue; } const left = p.steps.slice(p.i).filter(s => s.act !== 'job'); if (left.length) out.push(`${NAME[id]} had not got round to: ${left.map(label).join(', ')}`); for (const f of p.failed || []) out.push(`${NAME[id]} could not finish ${f}`); }
    if (L?.forge?.lit) out.push(`the forge is lit`); if (L && L.haul > 0) out.push(`Auntie is ${L.haul >= 1 ? 'on the green' : pct(L.haul) + ' of the way to the green'}`); const wet = L ? HOUSES.filter(h => (L.wet[h] || 0) >= SOAKED) : []; if (wet.length) out.push(`soaked: ${wet.join(', ')}`); }
  return out;
}

// ---- midnight: what he meets on his way in, nearest the road first; and what he does about it, from this list
export const DOES = { 'steps over it': 0, 'drinks it': 1, 'eats it': 1, 'sniffs at it': 0, 'listens': 1, 'looks for a long time': 1, 'breaks it': 0, 'burns it': 0, 'walks round it': 0, 'lies down beside it': 1, 'laughs': 1, 'picks it up and puts it down': 0, 'falls in': 0 };
// whoever stands with the plan stands there with everyone: the captain leaves the bell alone, unless noise is the plan, or a fight
export const quietPike = p => { const x = p.people.pike; return !!x?.yes && base(p) !== 'fight' && !Object.values(p.people).some(q => q.yes && (q.end?.do === 'make a noise' || q.steps.some(s => s.act === 'ring'))); };
export function meets(O, egg = '') {
  const out = []; for (const k of Object.keys(SPOTS).filter(k => SPOTS[k].path && !(k === 'smithy' && egg === 'forge')).sort((a, b) => SPOTS[a].path - SPOTS[b].path)) {
    const works = O.works.filter(w => w.at === k && (w.kind !== 'build' || w.of?.length)), folk = FOLK.filter(id => O.plan.people[id]?.yes && O.plan.people[id].end?.at === k && O.plan.people[id].end.do !== 'hide');
    if (works.length || folk.some(id => O.plan.people[id].end.do !== 'wait')) out.push({ at: k, works, folk }); }
  return out.slice(0, 3);
}
export const deed = (id, O) => { const p = O.plan.people[id], e = p.end, has = e.thing && (p.hold?.includes(e.thing) || O.works.some(w => w.kind === 'pile' && w.at === e.at && w.has[e.thing] > 0)), t = has && THINGS[e.thing]?.name; return `${NAME[id]} stands at ${SPOTS[e.at].name} ${{ say: 'and speaks to him', sing: 'and sings', offer: `and holds out ${t ? 'a ' + t : 'both hands'}`, throw: `and throws ${t ? 'a ' + t : 'a stone'}`, kneel: 'and kneels', dance: 'and dances', 'lie down': 'and lies quite still on the ground', wait: 'and waits', 'hold a light': 'and holds up a light', 'make a noise': 'and makes as much noise as possible' }[e.do] || 'and waits'}${e.say ? `: "${e.say}"` : ''}`.replace('a Mr.', 'Mr.'); };
export function meetPrompt(m, O, G) {
  const who = m.folk.length ? m.folk : FOLK.filter(id => O.plan.people[id]?.yes).slice(0, 2);
  return [{ role: 'system', content: `A comic, warm story for all ages. A very old, very large dragon walks into a small village at midnight. He is not angry: he is looking for something that was taken from him, and he is curious about what people do, and polite about it. He is dignified, literal and tired. He speaks seldom, in capitals, at most seven words: a plain remark about the thing in front of him, like "THE CHAIR IS TOO SMALL. THANK YOU." He has not found what he is looking for, nothing here is it, and he does not speak of it yet.

Tonight the village's plan was: ${O.plan.said}
What stands in front of him now, at ${SPOTS[m.at].name} (this is exactly how it is, and there is nothing else):
${[...m.works.map(describe), ...m.folk.map(id => deed(id, O))].map(x => '- ' + x).join('\n')}

Answer with one JSON object and nothing else:
{"does":"<one of: ${Object.keys(DOES).join(', ')}>","seen":"<what we see him do, one sentence, at most 22 words, true to the facts above>","voice":"<what he says, or empty>","who":"<one of: ${who.join(', ')}>","line":"<what that person says about what he just did, at most 14 words, in their own voice, true to it; nobody knows yet what he is looking for>"}` },
  { role: 'user', content: 'What does he do?' }];
}
export function readMeet(raw, m, O) {
  const o = S().parse(raw); if (!o) return null; const w = S().plain(o.does), does = Object.keys(DOES).find(k => w === k) || Object.keys(DOES).find(k => w.includes(k.split(' ')[0])); if (!does) return null;
  if (/drinks/.test(does) && !m.works.some(x => x.level > .05) || /eats/.test(does) && !m.works.some(x => x.has?.food || x.has?.bread) || /falls in|steps over/.test(does) && !m.works.length || /burns|breaks/.test(does) && !m.works.length) return null;   // he does nothing to what is not there
  const who = FOLK.find(id => S().plain(o.who).includes(id)) || m.folk[0] || null;
  return { does, seen: clip(o.seen, 170), voice: /\b(?:where|not it|not the (?:right )?one|looking for|egg|child)\b/i.test(o.voice || '') ? '' : clip(String(o.voice || '').replace(/["“”]/g, '').toUpperCase(), 60), who: who && O.plan.people[who]?.yes ? who : null, line: spoken(o.line) };
}
// with no answer in time: by the facts
export function plainMeet(m) {
  const w = m.works[0], drink = w?.level > .12, eat = m.works.find(x => x.has?.food || x.has?.bread);
  if (drink) return { does: 'drinks it', seen: 'He lowers his head to it, and drinks, and it does not take long.', voice: '', who: null, line: '' };
  if (eat) return { does: 'eats it', seen: 'He eats it in one bite, with great care.', voice: 'THAT IS A VERY SMALL PLATE.', who: null, line: '' };
  if (w?.kind === 'ditch') return { does: 'steps over it', seen: 'He looks down at the ditch. He steps over it.', voice: '', who: null, line: '' };
  if (w) return { does: 'walks round it', seen: 'He looks at it for a while, and walks round it.', voice: '', who: null, line: '' };
  return { does: 'looks for a long time', seen: 'He stops, and looks at them one after the other.', voice: '', who: null, line: '' };
}
// ---- afterwards: the one honest sentence, out of the ledger and what he did
export function tellPrompt(O, G, v, met) {
  const { L } = G; return [{ role: 'system', content: `You write one line of a comic, warm story for all ages: why the village's plan ended as it did. Use only these facts, and add none:
- The plan, as the porter said it: ${O.plan.said}
${[...O.frozen || ledger(O, { L }), ...met.flatMap(x => x.m.folk.map(id => deed(id, O))), ...met.map(x => `at ${SPOTS[x.m.at].name} the dragon ${x.r.does}: ${x.r.seen}`), L.burned.length ? `burned: ${L.burned.map(h => ({ goose: 'the Goose', smithy: 'the smithy', watch: 'the watch house' })[h]).join(', ')}` : 'no house burned', v.end === 'hatched' ? 'he was given his egg, awake' : L.given ? `he was given his egg, ${L.given.warm >= .45 ? 'warm but asleep' : 'cold'}` : 'he asked his question and nobody could answer it'].map(x => '- ' + x).join('\n')}
Two short sentences, at most 34 words together, plain and dry, kind to everybody, in the past tense from the first word to the last. First: what they really did, and what came of it. Name one odd small thing from the list. Then: ${L.given ? 'how he was given what he came for' : 'that he asked "Where?", and nobody knew what he meant'}. Judge nobody, and do not explain the joke.` }, { role: 'user', content: 'Write it.' }];
}
const DID = { 'steps over it': 'stepped over it', 'drinks it': 'drank it', 'eats it': 'ate it', 'sniffs at it': 'sniffed at it', listens: 'listened', 'looks for a long time': 'looked at it for a long time', 'breaks it': 'broke it', 'burns it': 'burned it', 'walks round it': 'walked round it', 'lies down beside it': 'lay down beside it for a while', laughs: 'laughed', 'picks it up and puts it down': 'picked it up and put it down again', 'falls in': 'fell in' };
export const plainTell = (O, L, met) => { const w = O.works[0] && describe(O.works[0]).split(';')[0].replace(/, (empty|finished)$/, ''), kept = met.filter(x => DID[x.r.does])[0]; return `${w ? `There was ${w}.` : met[0]?.m.folk.length ? `${list(met[0].m.folk.map(i => NAME[i]))} stood at ${SPOTS[met[0].m.at].name}, and did as they had said.` : 'Nothing stood in his way, and nobody was sure where to stand.'}${kept ? ` He ${DID[kept.r.does]}.` : ''}${L.given ? '' : ' Then he asked his question, and nobody had the answer.'}`; };
// what the reckoning keeps of an answer: whole sentences, and no more than fit the board
export const telling = raw => { if (/\b(?:detail|joke|the list|the porter's plan was)\b/i.test(raw || '')) return ''; const t = String(raw || '').replace(/^\s*[\w. ]{2,16}:\s*/, '').replace(/^[\s"“]+|\s+$/g, '').replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' '); let out = ''; for (const q of t.match(/[^.!?]+[.!?]+["”’]*(?:\s+(?=[a-z])[^.!?]+[.!?]+)*\s*/g) || []) { if ((out + q).length > 300) break; out += q; } return out.trim().replace(/\b(burn\w*(?: down)?(?: both)? the) goose\b/g, '$1 Goose').replace(/\bthe goose (burn|went up|stood|still stands)/g, 'the Goose $1'); };   // (the inn, not the supper)

// ---- what they have not told the porter yet, they do not tell the whole table. '' or whose secret it is
export const untold = (id, text, { L, K }) => { const t = String(text || ''); return id === 'hodge' && !L.key?.hodge && !K.facts?.hands && /\b(?:hands?|fingers?)\b[^.!?]*\b(?:shak|shook|trembl|stead)|\b(?:shak|trembl)\w*[^.!?]*\bhands?\b/i.test(t) ? 'his hands' : id === 'rusk' && !L.key?.rusk && !K.awake?.rusk && /\b(?:afraid|scared|frightened|fear)\b[^.!?]*\bdark\b/i.test(t) ? 'the dark' : id === 'farthing' && !K.facts?.farthing && /\b(?:stole|stolen|thief|robbed)\b/i.test(t) ? 'the theft' : ''; };
// ---- is a line true of what happened? '' or what is wrong with it. when: 'table' (nothing has been done yet) | 'after'
const DONE = /\b(?:is|are|'s|'re|it's|has been|have been|was|were|all|we've|i've|have|has)\s+(?:\w+\s+)?(?:done|finished|ready|full|dug|built|poured|filled|complete|across)\b/i;
const NOTYET = /\b(?:not|never|nearly|almost|half|when|once|until|if|isn't|aren't|wasn't|hasn't|haven't|will|be|only|would|should)\b/i;
export function untrue(text, O, { when = 'after', at = null } = {}) {
  const t = String(text || ''), low = ' ' + t.toLowerCase().replace(/[’]/g, "'") + ' '; if (!t) return '';
  // his own question, or an answer to it, before he has asked; years of dragons nobody has seen (a reader who had not written it counted 14 of 43 lines that did not fit, 2026-12-20)
  if (when === 'after' && /^\W*where\b[^.!]{0,24}\?*\W*$/i.test(t)) return 'asks what he asks'; if (/\b(?:last (?:year|summer|winter|spring)|(?:first time )?in years|every (?:year|summer|winter))\b/i.test(t)) return 'a past there was not: ' + t.slice(0, 60);
  for (const s of t.split(/(?<=[.!?])\s+/)) if (DONE.test(s) && !NOTYET.test(s) && !/\?/.test(s)) { if (when === 'table') return 'says it is done: ' + s; const w = O.works.filter(x => !at || x.at === at); if (/\b(?:dug|ditch|across)\b/i.test(s) && !w.some(x => x.kind === 'ditch' && x.done >= 1) || /\b(?:full|filled)\b/i.test(s) && w.some(x => x.level) && !w.some(x => x.level > .75) || /\b(?:built|wall|finished)\b/i.test(s) && w.some(x => x.kind === 'build') && !w.some(x => x.kind === 'build' && x.done >= 1)) return 'not finished: ' + s; }
  if (when === 'after') for (const [k, x] of Object.entries(THINGS)) { if (/^(water|food|bread|paper|mugs|lantern|iron|table)$/.test(k)) continue; const re = new RegExp('\\b(?:' + [x.name, ...x.names].filter(n => n.length > 2 && !/^(tools|cloth|wood|metal|chain|sign|bedding|fence|furniture|lights)$/.test(n)).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i'), real = O.works.some(w => w.has[k] || w.poured[k]) || Object.values(O.plan.people).some(p => p.end?.thing === k) || re.test(O.plan.said); if (re.test(low) && !real && !/\b(?:no|not|never|without)\b/.test(low)) return 'there was no ' + x.name; }
  return '';
}
// the old plan whose rules (the fire, the buckets, Auntie) its jobs need; null when it needs none
export const base = p => { const n = {}; for (const x of Object.values(p.people)) for (const st of x.steps) if (st.act === 'job') n[JOB[st.job].plan] = (n[JOB[st.job].plan] || 0) + 1; return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || null; };
PLANS.own ||= { name: 'Your plan', does: '', jobs: {} };
