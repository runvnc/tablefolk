// enrol-core.js: Enrolment, the rules with no game in them (2026-12-22; the game's side is keeper-enrol.js). A hero nobody collects from lost property joins the
// school as a pupil, in an old pupil's coat. Nothing is ever written by the player: a click, or nothing at all (then the pupil picks the coat).
//   COATS                 whose coat it was, the habit that comes with it, and what is in the pocket (a thing code does)
//   coatsFor(used, rand)  two coats nobody wears yet
//   treated(p)            how they were kept, from what really happened -> { loyal, happy, mood, facts: [..] }
//   nameOfOld(id, called) their name, as it was
//   callChoice(c, rand)   an old friend calls them in a fight: 'stay' or 'go' (by code; a brain that acts decides for itself: callPrompt, readCall)
//   coatPrompt, readCoat  a brain that acts picks its own coat, and says why
export const COATS = [
  { id: 'crumb', was: 'Ermintrude Crumb', year: 1887, habit: 'hums hymns when nervous, and counts spoons', pocket: 'eleven spoons and 15 gold', gift: { gold: 15 }, line: 'There are eleven spoons in this pocket. I feel that there ought to be twelve.' },
  { id: 'blackwood', was: 'Tarquin Blackwood', year: 1902, habit: 'challenges furniture to duels', pocket: 'a fencing cup', gift: { hp: 4 }, line: 'I have never fenced in my life. En garde, wardrobe.' },
  { id: 'mould', was: 'Wilfred Mould', year: 1864, habit: 'knows every damp patch by name', pocket: 'a map of the walls', gift: { secret: true }, line: 'There is a map in the lining. It is mostly damp. It is not ALL damp.' },
  { id: 'pratchley', was: 'Beryl Pratchley', year: 1911, habit: 'organises people into teams, and blows an imaginary whistle', pocket: 'a captain\'s armband', gift: { cheer: 5 }, line: 'Right! Two teams! ...Why do I want two teams?' },
  { id: 'squill', was: 'Cuthbert Squill', year: 1878, habit: 'apologises to doors', pocket: 'a note excusing him from wages', gift: { wage: 0 }, line: 'It says here that I am excused wages until further notice. It is signed.' },
  { id: 'vane', was: 'Lavinia Vane', year: 1895, habit: 'refers to a feud with somebody called Mildred', pocket: 'a trophy for grudges', gift: { level: 1 }, line: 'I do not know who Mildred is. She will be sorry.' },
  { id: 'gristle', was: 'Hubert Gristle', year: 1923, habit: 'saves food for later, in the sleeves', pocket: 'a pie, not recent', gift: { hp: 3 }, line: 'There is a pie in the sleeve. It has been there for a hundred years. ...It is not bad.' },
  { id: 'thorne', was: 'Agatha Thorne', year: 1859, habit: 'predicts rain, underground', pocket: 'a purse sewn shut', gift: { gold: 25 }, line: 'It will rain on Thursday. I have no idea how I know that, or how it would.' },
  { id: 'peabody', was: 'Osric Peabody', year: 1931, habit: 'laughs at jokes a minute late', pocket: 'a book of riddles', gift: { cheer: 4 }, line: 'Ha! ...Sorry. That was from earlier.' },
  { id: 'ravenscroft', was: 'Drusilla Ravenscroft', year: 1899, habit: 'stands in doorways, meaningfully', pocket: 'a prefect\'s badge', gift: { level: 1 }, line: 'I have stood in this doorway before. I was somebody who told people off.' },
  { id: 'nettlebed', was: 'Percy Nettlebed', year: 1870, habit: 'writes everything down, and loses it', pocket: 'half a plan of the cellars', gift: { secret: true }, line: 'Half a plan. The other half says "see other half".' },
  { id: 'dredge', was: 'Maud Dredge', year: 1906, habit: 'is very proud of her handwriting', pocket: 'a letter saying that she works for nothing', gift: { wage: 0 }, line: 'I seem to have promised to work for nothing. What beautiful handwriting.' },
];
export const giftText = g => g.gold ? `${g.gold} gold in the pocket` : g.hp ? `+${g.hp} health` : g.secret ? 'a secret in the lining' : g.cheer ? 'cheers everybody up' : g.wage === 0 ? 'asks no wages' : g.level ? 'starts a level up' : '';
export function coatsFor(used = [], rand = Math.random) { const free = COATS.filter(c => !used.includes(c.id)), a = (free.length >= 2 ? free : COATS).slice(), out = []; while (out.length < 2) out.push(a.splice(Math.floor(rand() * a.length), 1)[0]); return out; }
// p: { questions, devices: [labels but the shelf], broke, promised (freedom was promised), kind, mean (how many things said to them were) }
export function treated(p = {}) {
  const facts = [], n = (p.devices || []).length; let loyal = 45, happy = 58;
  if (n) { loyal -= Math.min(24, n * 6); happy -= Math.min(18, n * 4); facts.push(`met ${[...new Set(p.devices)].slice(0, 2).join(' and ')}`); }
  if (p.promised) { loyal -= 15; happy -= 8; facts.push('was promised the front gate, and is still here'); }
  if (p.broke) { loyal += 6; facts.push('told a secret, and cannot very well go back'); }
  if (p.kind) { loyal += Math.min(20, p.kind * 7); happy += Math.min(12, p.kind * 4); facts.push('was spoken to kindly'); }
  if (p.mean) { loyal -= Math.min(15, p.mean * 5); facts.push('was shouted at'); }
  if (!facts.length) facts.push(p.questions ? 'was asked a few things, politely' : 'sat on a shelf, and nobody said a word');
  if (!n && !p.questions && !p.kind) loyal -= 6;
  loyal = Math.max(8, Math.min(80, Math.round(loyal))); return { loyal, happy: Math.max(25, Math.min(80, Math.round(happy))), mood: loyal >= 55 ? 'settled' : loyal >= 35 ? 'homesick' : 'counting the days', facts };
}
const KIND = /\b(sorry|please|thank|welcome|friend|safe|soup|tea|blanket|cake|biscuit|warm|comfortable|well done|brave|like you|hungry|how are you|are you (?:all right|ok|okay|cold))\b/i, MEAN = /\b(shut up|stupid|idiot|worthless|rot|die|kill|pathetic|useless|hate you|coward|suffer)\b/i;
export const toneOf = t => MEAN.test(t) ? 'mean' : KIND.test(t) ? 'kind' : '';
export const callChoice = (c, rand = Math.random) => (c.loyal ?? 50) >= 55 ? 'stay' : (c.loyal ?? 50) < 25 ? 'go' : rand() * 100 < (c.loyal ?? 50) + (c.happy ?? 50) / 4 ? 'stay' : 'go';
export const CALL = { friend: old => [`${old}?! What are they making you WEAR?`, `${old}! It's us! We've come to take you home!`, `Is that ${old}? They told us you had been promoted!`],
  stay: old => ['I have lessons in the morning. Sorry. Also: en garde.', 'I live here now. The soup is better.', `${old} is my old name. I have a peg here, with my new one on it.`], go: old => ['...Did you bring my other shoes? I am coming.', 'Tell the boss the coat is on the hook.', 'I am going home. The soup was good. Tell them the soup was good.'] };
const clip = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n), json = t => { const m = String(t || '').match(/\{[\s\S]*\}/); if (!m) return null; try { return JSON.parse(m[0]); } catch { return null; } };
export const coatPrompt = (old, T, two) => `Nobody collected you from the lost property office, so you are being enrolled at the Academy of Malice. How you were kept here (you): ${T.facts.join('; ')}. You feel ${T.mood}. You may take one old coat. Something of its last owner comes with it.\n1. ${two[0].was}, ${two[0].year}: ${two[0].habit}. In the pocket: ${two[0].pocket}.\n2. ${two[1].was}, ${two[1].year}: ${two[1].habit}. In the pocket: ${two[1].pocket}.\nYou were ${old} of St Merrimoor's. Which do you take, what do you say aloud as you put it on, and what do you privately mean to do here?\nAnswer as JSON only: {"coat": 1 or 2, "say": "one short sentence of speech", "mean": "to ... (ten words at most)"}`;
export function readCoat(t, two) { const j = json(t), i = +j?.coat; return j && (i === 1 || i === 2) ? { coat: two[i - 1], say: clip(j.say, 180), mean: clip(j.mean, 140).replace(/^to /i, '').replace(/\.$/, '') } : null; }
// how it is here for them, in words (numbers alone were passed over: Qwen 4 stayed every time, also after the rack and a promise not kept, 2026-12-22)
export const feels = c => `${(c.loyal ?? 50) >= 55 ? 'You have come to feel that you belong here.' : (c.loyal ?? 50) >= 35 ? 'You are torn: some of it here is good, and you miss home.' : 'You owe these people nothing, and have been hoping for this moment every day.'} ${(c.happy ?? 50) >= 60 ? 'Your days here are good.' : (c.happy ?? 50) >= 35 ? 'Your days here are bearable.' : 'You are miserable here.'}`;
export const callPrompt = (old, now, c, friend) => `You were ${old}, of St Merrimoor's School for Heroes, until you were captured. Nobody collected you, so you were enrolled here at the Academy of Malice, in ${c.coat}'s old coat.${c.kept ? ` What happened to you as a prisoner here (you): ${c.kept}.` : ''}${c.mean ? ` What you privately meant to do here: ${c.mean}.` : ''} ${feels(c)}${c.lately ? ' ' + c.lately : ''}\nNow a party from your old school has broken in. Your friend ${friend} has seen you and shouts: "${old}! We've come to take you home!" The way out is open, and nobody would stop you.\nDo you go home with them, or stay and stand with this school? Both are honourable. Be true to how you feel.\nAnswer as JSON only: {"do": "go" or "stay", "say": "one short sentence you shout back"}`;
export function readCall(t) { const j = json(t), d = String(j?.do || '').toLowerCase(); return d === 'go' || d === 'stay' ? { act: d, say: clip(j.say, 180) } : null; }
