// dragon-talk.js -- what can be said to whom, and what comes of it. Every choice is code: it changes the facts (L, the
// evening; K, what is kept) through dragon-core.js and returns the line that answers it. With a model, the same
// choices are found in the player's own words, and the model may say the answer its own way; it cannot change it.
//
//   items(id, G)  -> [{ id, label, keywords, run() -> line }]   G: { L, K, player: { egg, crate }, aloneWith(id), learn(fact), ... }
//   opening(id, G) -> the line a person greets you with
import { EVENTS, HIDES, PLANS, hands, tell, vouch, hideFor, willJoin, knowsHatch, table, assign, JOBS_OF, unknown, plain } from './dragon-core.js';

// his own condition, met: by the choice, or by any words of yours that say it
export function judged(G) { const { L } = G; if (L.farthingIn) return 'You have said so. I intend to hold you to it. It is the first thing I have looked forward to in some time.'; L.farthingIn = true; if (L.plan === 'hatch') G.enlist('farthing'); else (L.pledge ||= {}).farthing = 'hatch'; return 'Tried. *Here*. By people who have seen me eat soup. (He takes off his good gloves.) I have carried things for a living, you know. What wants carrying?'; }
const pick = (a, n = 0) => a[Math.abs(n) % a.length];
export const NAMES = { pike: 'Captain Pike', hodge: 'Hodge', rusk: 'Rusk', farthing: 'Mr. Farthing', midge: 'Midge', dragon: 'The dragon' };

export function opening(id, G) {
  const { L, K } = G, n = L.n, awake = K.awake[id];
  if (id === 'pike') {
    if (awake) return L.pikeKnows ? "I'm here. I know. Say where you want me." : (!K.last || K.last.burned ? "I remember it. All of it. I couldn't find her. Tell me you know where she'll be." : K.last.end === 'cold' || K.last.end === 'asleep' ? 'I remember it. All of it. I saw his face when it didn\'t wake. Tell me there\'s something we do better tonight.' : 'I remember it. All of it. And nobody else on this green does. Say what we do tonight.');
    return ['Don\'t tell me to be calm. This is me calm.', 'Evening. If it\'s about the washing on the siege engine, it isn\'t mine.', L.belief.pike >= 3 ? 'Midnight, then. I believe you. I don\'t like it.' : 'You again. Go on, then.', 'All right. I\'m listening now.'][L.belief.pike >= 2 ? 3 : L.belief.pike ? 2 : n % 2];
  }
  if (id === 'hodge') return awake ? (K.last?.plan === 'fight' ? "I remember the iron. It was straight, wasn't it? It was straight." : K.last?.forge ? 'I lit it. Last night. Me. (He keeps his voice down, as if somebody might take it back.)' : 'You. I had hold of that egg, and my hand went quiet. (He looks at it.) It\'s not quiet now.') : L.hodgeShut ? "Don't know what you're talking about." : L.key.hodge ? 'You\'ve got steady hands. Hold them where I can see them.' : pick(['Forge is cold. I\'m busy.', 'That\'s a good nail. Don\'t look at it.', 'What.'], n);
  if (id === 'rusk') return awake ? "Sit, sit! I've been dead, I think, and do you know, it wasn't the worst Thursday." : pick(['Sit, sit. You look like a man who\'s been told something. Or a woman. Or a crate.', 'There\'s goose. There\'s always goose. Cold, mostly.', 'Mind the third step. There isn\'t one.'], n);
  if (id === 'midge') return awake ? pick(["You're late. You're not late, you're exactly the same. That's what I mean.", "I've been keeping a list. Nobody else has a yesterday. I checked."], n) : pick(["I'm not here.", "When grown-ups say 'in a minute', which minute?", 'I counted his teeth. The dog\'s. I stopped because I was busy.'], n);
  if (id === 'farthing') {
    if (L.crate === 'open') return K.facts.farthing ? 'You have it out of the box. Good. I never dared to look at it for long.' : 'You\'ve *opened* it. (He sits down, although there is no chair.) Is it... does it seem cold to you?';
    if (n <= 2) return L.crate === 'player' ? 'Ah! My... (He stops. He looks at the crate on your back for too long.) My cheese. Yes. Capital. Set it down here and it\'s three gold, wasn\'t it. Wasn\'t it?' : 'My dear friend. Have we met? ...No. No, of course we haven\'t.';
    if (L.crate === 'player' && n >= 4 && !K.facts.farthing) return 'You again. The crate, if you please. Hand it over and we need never speak of it.';
    if (K.facts.farthing && n >= 4) return 'You as well, then. Sit down. I\'ve had the goose every night for a week and I\'ll tell you something terrible. It\'s still good.';
    return n === 3 ? (L.crate === 'player' ? 'My cheese. The crate, porter: hand it over, quickly, please. I shan\'t be staying.' : 'My cheese. Thank you. I shan\'t be staying. Do enjoy the goose.') : 'You again. I mean: good evening. I mean: what a charming stranger.';
  }
  return '...';
}

// what a choice means, for matching typed words, where the button alone says too little
export const MEANS = {
  hands: 'I know your hands shake. Let me help: I will hold the hammer or the iron for you.',
  join: "Help us with tonight's plan, together with the others. Come and do your part.",
  help: 'Stand with us tonight, and nobody will hand you over to the duchess. You will be treated fairly here.',
};
// The list is in order of use: the menu shows the first five (SHOWN), typed words can find any of them.
export const SHOWN = 5;
export function items(id, G) {
  const { L, K } = G, list = [], b = L.belief[id] ?? 3, awake = K.awake[id];
  // (a list of labels: the first that gives nothing away. Nobody's name stands in a choice before you have heard it)
  const add = (rank, iid, label, keywords, run) => { const l = Array.isArray(label) ? label.find(x => !unknown(K, x, L)) || label.at(-1) : label; list.push({ rank, id: iid, label: plain(K, l), keywords, run }); };
  const done = () => list.filter(i => i.rank >= 20 || !unknown(K, i.label, L)).sort((x, y) => x.rank - y.rank).map(({ rank, ...i }) => i);   // (a choice does not tell you what nobody has)

  // ---- somebody on the plan, asked for another job of it: found by typed words only (rank 20: never on the menu)
  if (L.plan && L.crew[id]) for (const job of JOBS_OF[L.plan]) add(20, 'task_' + job, TASK[job], TASK_WORDS[job], () => { const r = assign(L, id, job); if (r.yes && r.why !== 'already') G.assigned?.(id, job); return taskLine(id, job, r); });
  if (BELIEVES[id]) add(20, 'task_believe', 'Do you believe me?', ['believe me', 'trust me', 'think i am mad', "think i'm mad", 'are you sure of me'], () => BELIEVES[id][Math.min(2, b)]);
  if (awake && REMEMBERS[id]) add(20, 'task_last', 'Do you remember last night?', ['remember', 'last night', 'yesterday', 'same evening'], () => REMEMBERS[id]);
  // ---- everyone: a hand on the egg
  if (G.player.egg && id !== 'dragon' && id !== 'farthing' && !L.touched?.[id]) add(6, 'touch', 'Put your bare hand on this.', ['touch', 'hand on', 'egg', 'feel'], () => G.touch(id));

  if (id === 'farthing') {
    if (L.crate === 'player' && !G.player.egg) {
      add(1, 'give', "Here's your crate.", ['here is your', "here's your", 'your crate', 'your cheese', 'deliver', 'take it'], () => { G.giveCrate(); if (L.farthingIn) return '(He pays you, and does not look at the crate, and then he does.) It is heavier than cheese. I always knew that.'; return L.n <= 2 ? '(He counts out four gold. You were promised three.) Keep it. Keep it! What would I do with it *tomorrow?*' : '(He pays without counting.) Lovely. Run along.'; });
      if (!K.facts.egg) add(2, 'what', ["It's not cheese, is it?", 'What kind of cheese is it?'], ['not cheese', 'what is in', "what's in", 'really in', 'inside', 'this box', 'the box'], () => { G.learn('crateOdd'); return 'It is a very *private* cheese.'; });
      add(3, 'keep', "I'm keeping it tonight.", ['keep', 'mine', 'not giving', 'no'], () => { L.crateKept = true; return L.n <= 3 ? 'You... I shall have to tell the Captain. I shan\'t tell the Captain. Please be careful with it. *Please.*' : 'Ah. You\'ve looked, then. Don\'t let it get cold. I let it get cold.'; });
    } else if ((L.crate === 'farthing' || L.crate === 'hidden') && !K.facts.egg) add(3, 'crate', 'What was in that crate?', ['crate', 'cheese'], () => (G.learn('crateOdd'), 'Cheese. A sort of round one. Warm. (He looks at his hands.) They can be warm.'));
    if (!K.facts.farthing || L.n < 4) add(4, 'yesterday', 'What did you do yesterday, Mr. Farthing?', ['yesterday', 'remember', 'last night', 'this day', 'lived', 'again', 'thursday', 'same evening'], () => {
      if (L.n <= 2 && !K.facts.farthing) { G.learn('farthingOdd'); return 'Yesterday! I was... travelling. One travels. (He has gone quite white.) Why would you ask a person that?'; }
      G.learn('farthing'); return L.n === 3 ? 'The same as you. (He shuts his mouth, as if something had got out of it.)' : 'I had the goose. And the day before, the goose. You do see. You\'re the first one who\'s ever *asked*.';
    });
    if (K.facts.farthing) {
      if (!K.facts.touch) add(5, 'why', 'Why do we remember, and nobody else?', ['why do we', 'why us', 'nobody else', 'only us'], () => { G.learn('touch'); G.learn('egg'); return 'Because we touched it. Bare hands. It\'s an egg, dear friend. I took it from a hill. Everyone who\'s laid a hand on it keeps their yesterdays.'; });
      if (K.facts.egg && !K.facts.forge) add(5.5, 'cold', 'What does it need?', ['need', 'want', 'cold', 'warm', 'hatch'], () => { G.learn('warm'); G.learn('forge'); return 'There was a letter, from the lady who was to buy it. "On no account let it near a smith\'s fire at white heat. In two hours it would *hatch*." (He thinks about what he has just said.) ...Oh.'; });
      if (!L.askedTomorrow) add(7, 'tomorrow', 'What are you afraid of?', ['afraid', 'scared', 'owe', 'duchess', 'fear'], () => { L.askedTomorrow = true; return 'Tomorrow. I owe four hundred gold to a duchess\'s agent, tomorrow. As long as he comes at midnight, it never is.'; });
      else if (!L.farthingIn) add(2, 'help', 'Help us, and the Captain will see you are tried here. Not handed over.', ['help us', 'tried here', 'captain will', 'protect you', 'fair trial', 'join us', 'on our side'], () => judged(G));
    }
    if (K.facts.searching && K.facts.egg && (L.crate === 'farthing' || L.crate === 'hidden')) add(5, 'threat', 'It has to go back to him. Where is it?', ['give it back', 'return', 'where is it', 'where did you put'], () => 'It\'s ' + HIDES[hideFor(L.n)].where + '. I can\'t carry it out there. You can.' + (G.learn('where'), L.whereKnown = true, G.reveal(), ''));
    return done();
  }

  // ---- predictions, for anyone who can believe
  if (['pike', 'hodge', 'rusk'].includes(id)) {
    if (b < 2 && K.secrets[id]) add(0, 'secret', { pike: "Marrow wrote back. You haven't opened it.", hodge: 'The nails are Farthing\'s. You rough them up with a file.', rusk: "There's no cat, Rusk." }[id] + '  (Worked before.)', ['secret', 'marrow', 'letter', 'nails', 'cat', 'worked before'], () => {
      L.belief[id] = 3; if (id === 'rusk') L.key.rusk = true;
      return { pike: '(She puts the apple down.) I never told anyone that. I haven\'t told *me* that. ...What time does it come?', hodge: '(He looks round for who\'s listening.) ...All right. All right! What is it you want, and is it heavy?', rusk: '(Very quietly.) My father put it out. And his. I\'ve never once missed. ...What\'s coming, then?' }[id];
    });
    if (b < 2) for (const e of EVENTS.filter(e => K.preds[e.id] && !L.done[e.id] && !L.told[id]?.[e.id] && !(id === 'rusk' && e.id === 'plate')).slice(0, 2)) add(1, 'pred_' + e.id, e.say, { tray: ['tray', 'mug', 'bounce'], cow: ['cow', 'bishop'], rope: ['rope', 'bell'], forge: ['forge'], plate: ['plate', 'supper'] }[e.id], () => {
      tell(L, id, e.id);
      return { pike: ['Gave you a time, did it? Fine. I\'ll stand there and look foolish.', 'I\'ll write that in the log. Under "porter".'], hodge: ['And I\'ll grow wings.', 'If it does, I\'ll listen. It won\'t.'], rusk: ['Will it! Well, I never. I\'ll keep an eye out. Goose?', 'You\'re a caution, you are.'] }[id][(L.n + Object.keys(L.told[id]).length) % 2];
    });
    if (b < 2) add(3, 'warn', 'A dragon is coming at midnight.', ['dragon', 'midnight', 'burn'], () => { L.warned = true; return { pike: b ? 'One right guess is luck. Give me another, and I\'ll get the slate out.' : 'Gave you a time, did it. (She takes a bite.) Tell me something I can check.', hodge: 'No iron, no charcoal, no time, and now a dragon. Also I don\'t like you.', rusk: 'At *midnight*? We\'ll be shut!' }[id]; });
    const by = ['pike', 'hodge', 'rusk'].find(x => x !== id && L.belief[x] >= 2);
    if (b < 2 && by && !L.vouched?.[id]) add(2, 'vouch', `Ask ${NAMES[by]}. ${by === 'pike' ? 'She' : 'He'} believes me.`, ['ask pike', 'ask hodge', 'ask rusk', 'believes me'], () => { vouch(L, id, by); return id === 'rusk' ? `Does ${NAMES[by]}! Oh dear. Oh, well then.` : id === 'hodge' ? `${NAMES[by]}? Hm. ${NAMES[by]} isn't an idiot.` : `${NAMES[by]} does? (${'She'} looks across the green.) Huh.`; });
    if (b >= 2 && !K.secrets[id] && !awake) add(3, 'again', 'If I had to convince you again tomorrow, what should I say?', ['convince', 'tomorrow', 'again', 'prove'], () => {
      K.secrets[id] = true; G.learn('secret_' + id); if (id === 'rusk') L.key.rusk = true;
      return { pike: 'Say "Marrow". I asked the garrison there for a transfer. They wrote back. I haven\'t opened it. Nobody living knows that.', hodge: 'Say you know about the nails. They\'re Farthing\'s. I rough them up with a file. I haven\'t made one since spring.', rusk: 'The plate I put out. For the cat. (He looks at the door.) There\'s no cat. Say that, and I\'ll know.' }[id];
    });
    // ---- the plan, once there is one: one question for everybody, and the answer is theirs
    if (L.plan && !L.crew[id]) add(1.5, 'join', unknown(K, JOIN[L.plan][id], L) ? 'We have a plan for tonight. Help us with it.' : JOIN[L.plan][id], ['help', 'join', 'come', 'need you', 'haul', 'rope', 'auntie', 'pull', 'bolt', 'bucket', 'water', 'forge', 'bellows', 'charcoal', 'coal', 'fire', 'plan'], () => {
      const r = willJoin(L, id, L.plan, { keep: K }); if (r.yes) { G.enlist(id); return YES[L.plan][id]; } return refuse(id, r.why);
    });
  }

  if (id === 'pike') {
    if (b >= 2 && !L.plan && !L.spoke && L.min < 19 * 60 + 40) add(1.8, 'early', 'Call everyone to supper now. There is no time to wait for a cow.', ['supper now', 'early', 'call everyone', 'call them', 'gather everyone', 'everybody together'], () => { G.early(); return 'Supper. *Now.* (She looks at the sun, which has not finished.) They won\'t like it. Good.'; });
    if (!K.facts.slate) add(8, 'washing', 'What is that thing with the washing on it?', ['washing', 'sheets', 'auntie', 'that thing', 'contraption'], () => { G.learn('slate'); return 'That\'s Auntie. Siege engine. The parish bought her after the *last* dragon, two hundred years ago. She\'s been very good for drying sheets.'; });
    if (b >= 2 && !L.plan) {
      add(1.6, 'plan_fight', 'We could fight him. What have we got?', ['fight', 'kill', 'weapon', 'shoot', 'auntie', 'siege', 'plan', 'haul', 'what do we do', 'defend'], () => { G.learn('slate'); G.plan('fight', 'pike'); return 'That thing with the sheets on is Auntie. She throws a bolt the size of a fence post. Drag her on to the green, get Hodge to make the bolt, and I\'ll aim. (She gets a slate out from under her cloak.)'; });
      add(1.7, 'plan_water', 'We could soak the houses, so they won\'t burn.', ['water', 'bucket', 'soak', 'wet', 'well', 'burn'], () => { G.plan('water', 'pike'); return 'Three houses, one well. (She is already rolling her sleeves up.) I\'d sooner carry water than bury anybody.'; });
      if (knowsHatch(K)) add(1.4, 'plan_hatch', ['We hatch the egg. In Hodge\'s forge.', 'We put the egg in Hodge\'s forge, white hot.'], ['hatch', 'egg', 'forge'], () => { G.plan('hatch', 'pike'); return 'So when he asks where it is, we can say "here". (She thinks about it.) That\'s either very clever or the last thing in the log. We\'ll need Hodge.'; });
    }
    if (b >= 1 && !L.pikeKnows) { const m = L.jobs.midge; add(1.2, 'midge', [m.count || m.hands || m.fill || m.sit ? `Midge will be ${m.count ? 'in the watch house, counting heads' : m.hands ? 'with Hodge, holding the iron' : m.fill ? 'at the well, filling buckets' : 'at the forge, with Hodge'}. All night.` : 'Midge will be somewhere safe.', 'Your Midge has a job to do tonight.'], ['midge', 'daughter', 'safe'], () => {
      if (m.count || m.hands || m.fill || m.sit) { L.pikeKnows = true; return 'Doing a *job?* That would work. That would actually keep her there. (Something goes out of her shoulders.)'; }
      return '"Somewhere" isn\'t a place. Ask *her*. She won\'t stay where she\'s put. She\'ll stay where she\'s needed.';
    }); }
    if (L.plan && L.crew.pike) add(5, 'change', 'Change of plan.', ['change', 'stand down', 'instead', 'no weapon', "don't shoot", 'nobody shoots'], () => { const was = L.plan; G.unplan(); return `Not "${PLANS[was].name.toLowerCase()}", then. (She wipes the slate with her sleeve.) What instead?`; });
    add(9, 'small', 'Quiet evening?', ['quiet', 'evening', 'thursday', 'how are you'], () => pick(['It\'s Thursday. Nothing has ever happened here on a Thursday. I keep a log.', 'Everyone\'s at the fair at Saint Orrin\'s. Somebody has to guard it. (She looks at the green as if it might say thank you.)', 'I have one sword, one dog and no moat.'], G.count('small_pike')));
  }
  if (id === 'hodge') {
    if (K.facts.hands && !L.key.hodge && !L.hodgeShut) add(.5, 'hands', 'I know about your hands. You could borrow mine.', ['your hands', 'shake', 'shaking', 'steady', 'tremble'], () => { if (hands(L, G.aloneWith('hodge')) !== 'open') return "(He looks at who else is here.) Don't know what you're talking about. (He's lost for the evening. He won't talk about it with anyone listening.)"; G.learn('hodgeKey'); return '(He doesn\'t say anything for a while.) ...I say where. You hold it. You don\'t tell anybody, and you don\'t say "there, there".'; });
    if (L.key.hodge && K.facts.egg && K.facts.forge && !(L.plan === 'hatch' && L.crew.hodge)) add(0, 'light', 'Will you light the forge? White hot, for the egg.', ['light the forge', 'white hot', 'forge'], () => G.ask('hodge', { plan: 'hatch', job: 'forge' }));
    if (K.facts.egg && !K.facts.forge && (b >= 1 || L.key.hodge)) add(2.5, 'hot', 'What is the hottest fire there is?', ['hottest', 'hot fire', 'white', 'heat', 'how hot'], () => { G.learn('forge'); return 'Mine. When it\'s white. Not red: any fool can do red. Somebody on the bellows, somebody fetching charcoal, two hours, and you could bend the moon.' + (L.forge.lit ? '' : ' (He looks at the cold forge.) Could.'); });
    add(9, 'small', 'Quiet forge.', ['quiet', 'forge cold', 'nail', 'how are you'], () => { const k = G.count('small_hodge'); if (k % 2) { G.learn('hands'); return 'You\'ve got steady hands. Must be nice. (His own are under his apron. The apron is shaking.)'; } return 'That\'s a good nail. Don\'t look at it.'; });
  }
  if (id === 'rusk') {
    if ((b >= 1 || L.crew.rusk || L.ruskHid) && !L.key.rusk && !awake) add(L.ruskHid ? .2 : 1.3, 'company', "I'll be right beside you. All night.", ['beside', 'company', 'with you', 'together', 'alone'], () => { L.key.rusk = true; L.ruskHid = false; return 'Will you? All of it? (He takes his apron off. He puts it on again.) It\'s not cowardice, it\'s *stock-taking*. But with two of us it would just be... standing. I can stand.'; });
    if (!L.plate) add(6, 'plate', 'Could I have a plate of cold supper?', ['plate', 'cold supper', 'food', 'hungry', 'something to eat'], () => { L.plate = 1; return '(A whole cold goose, on a plate the size of a shield.) You\'ll not finish it. Nobody finishes it.'; });
    if (K.facts.grace && K.facts.supper && !K.facts.name) add(2.2, 'who_marigold', 'The plate at the back door. Is it for Marigold?', ['marigold', 'plate', 'who is'], () => { G.learn('name'); return '(He sits down on a barrel.) One for the table, one for the door... My grandfather said *he*. "He comes if you say it nicely." Who puts a cow on a moor and calls her *he?*'; });
    if (!K.facts.grace && !K.facts.name) add(7, 'grace', 'Is there a grace before supper?', ['grace', 'prayer', 'rhyme', 'song'], () => { G.learn('grace'); return 'Family one. "One for the table and one for the door, and one for Marigold, up on the moor." She was a cow, I think.'; });
    add(9, 'small', 'Are you ever afraid, Rusk?', ['afraid', 'brave', 'scared', 'how are you'], () => pick(['Brave? I once told a bishop his soup was finished.', 'Not of anything with the lights on.', 'Only the floor\'s been warm, these last nights, out the back. Lovely for the herring. Can\'t account for it.'], G.count('small_rusk')));
  }
  if (id === 'midge') {
    if (L.egg.where === 'midge') {
      add(1, 'mgive', 'Give it to me. I know how to get it warm.', ['give', 'me', 'warm', 'forge', 'fire', 'hand it'], () => { L.egg.where = 'player'; L.midgeRoad = 'back'; L.pikeKnows = true; G.learn('egg'); G.learn('warm'); return 'Promise. (You promise.) Not the voice. *Promise* promise. ...It likes it if you hum.'; });
      add(2, 'mwhy', 'Why are you out here?', ['why', 'what are you', 'doing', 'where are you'], () => { G.learn('egg'); G.learn('searching'); return 'Because it\'s *his*. If somebody took me, Mum would burn things. It\'s so cold. Why is it so cold?'; });
      add(3, 'mstay', 'I\'ll wait with you.', ['wait', 'stay', 'with you', 'together'], () => { L.waiting = true; return 'All right. You can hold the lantern. (She has brought two of everything.)'; });
      return done();
    }
    if (L.crate !== 'player' && L.crate !== 'open' && !L.whereKnown) add(1, 'where', 'Where did Mr. Farthing put my crate?', ['where', 'crate', 'chest', 'farthing', 'cheese', 'hid'], () => { const h = HIDES[hideFor(L.n)]; if (L.crate === 'player') return 'You\'re holding it. Is that a trick?'; G.learn('where'); L.whereKnown = true; G.reveal(); return `${h.where[0].toUpperCase() + h.where.slice(1)}, ${h.hint}. He put his *coat* round it. Who puts a coat round cheese?`; });
    if (L.plan && !L.crew.midge) add(1.5, 'join', unknown(K, JOIN[L.plan].midge, L) ? 'We have a plan for tonight. Help us with it.' : JOIN[L.plan].midge, ['help', 'job', 'join', 'come', 'hold', 'iron', 'fill', 'bucket', 'sit', 'egg'], () => { G.enlist('midge'); return YES[L.plan].midge; });
    else if (!L.plan && !L.jobs.midge.count) add(3, 'count', ['At midnight, I need somebody in the watch house to count heads.', 'Will you be somewhere safe at midnight?'], ['count', 'heads', 'watch house', 'job', 'safe'], () => { G.assign('midge', 'count'); return 'Out loud or in writing? ...Both. I\'ll do both. Nobody leaves until it adds up.'; });
    if (!K.facts.hands) add(2, 'hodge', "What's the matter with Hodge?", ['hodge', 'matter', 'smith', 'wrong'], () => { G.learn('hands'); return 'His hands shake. That\'s not a secret, that\'s just something he\'s embarrassed about. Don\'t say it in front of people.'; });
    if (K.awake.midge && !L.askedCry) add(1, 'cry', K.facts.kill ? 'What did you hear, when he died?' : 'What is humming?', ['hear', 'cry', 'cried', 'died', 'killed', 'humming'], () => { L.askedCry = true; G.learn('egg'); G.learn('touch'); return (K.facts.kill ? 'You killed him and it *cried*. ' : '') + 'It\'s in your crate. It\'s an egg. I put my hand on it to make it stop, and now I\'ve got a yesterday.'; });
    if (K.facts.egg && !K.facts.warm) add(2.5, 'wants', 'What do you think it wants?', ['want', 'egg', 'need', 'cold', 'warm'], () => { G.learn('warm'); return 'It\'s freezing. Feel it. If I was an egg I\'d want to be by the fire for *ages*, and nobody shouting.'; });
    add(8, 'truth', 'A dragon is coming at midnight.', ['dragon', 'midnight'], () => 'I know. I mean, I didn\'t know, but you\'re not doing the voice. (She means the one that says it\'ll be all right.) What\'s my job?');
  }
  return done();
}
export const BELIEVES = {
  pike: ['No. Tell me something that hasn\'t happened yet, with a time, and I\'ll go and stand there.', 'You\'ve been right once. I\'ve started writing it down. Be right again.', 'Twice right. I don\'t have to like it. Yes. What do we do?'],
  hodge: ['I believe in nails.', 'Once. Could be luck. Could be you dropped the tray.', 'Aye. I wish I didn\'t.'],
  rusk: ['I believe everybody! It\'s a terrible habit, for an innkeeper.', 'The fifth one *bounced*. You said it would bounce. I\'ve gone cold all over.', 'Yes. Yes! Should I be running?'],
};
export const REMEMBERS = { pike: 'Every minute. I\'ve written it down twice, and tonight the page is blank. ...What do we do differently?', hodge: 'Aye. I remember it stopped. (He holds one hand up and looks at it. It shakes.) For as long as I was touching it, it stopped.', rusk: 'I remember the *goose!* I\'ve cooked that goose before! And then I remember the rest of it.', midge: 'Course I do. I\'m the one who remembered *first*.' };
const TASK = { coal: 'Fetch some sacks of charcoal for the forge.', bellows: 'Work the bellows: pump.', sit: 'Sit with the egg.', forge: 'Keep the forge burning.', water: 'Carry water.', fill: 'Fill the buckets.', haul: 'Pull on the ropes.', bolt: 'Make a bolt.', hands: 'Hold the iron for Hodge.' };
export const TASK_WORDS = { coal: ['charcoal', 'coal', 'sack', 'sacks', 'fuel'], bellows: ['bellows', 'pump', 'pumping'], sit: ['sit with', 'sing', 'talk to it'], forge: ['light the forge', 'light it', 'keep it white'], water: ['carry water', 'fetch water', 'bucket', 'buckets'], fill: ['fill'], haul: ['pull', 'haul', 'ropes'], bolt: ['bolt', 'bolts'], hands: ['hold the iron'] };
// every yes here is a job code has just given; every no says why, and who could
export function taskLine(id, job, r) {
  if (r.yes) return r.why === 'already' ? { pike: 'I\'m on it. Look at me. This is me on it.', hodge: 'What does it look like I\'m doing?', rusk: 'I am! I\'m doing it! Aren\'t I doing it?', midge: 'I already *am*.', farthing: 'I have the sack in my hand, dear friend.' }[id] : job === 'coal' ? { pike: 'Charcoal. Going.', rusk: 'Sacks! Right! I\'m on sacks! Somebody else will have to pump!', farthing: 'I have carried worse for less.' }[id] : job === 'bellows' ? { pike: 'Give me that handle, then. Somebody else is on charcoal.', rusk: 'Back to the bellows! I missed it.' }[id] : 'Right.';
  if (r.why === 'dark') return 'Out to the heap? In the *dark?* On my own? (He holds on to the bellows.) Keep me company tonight and I\'ll go. Or ask the Captain.';
  if (job === 'coal') return id === 'hodge' ? 'And who minds the fire? I stay where I am. Ask the Captain, or Rusk. Or it\'s you: the heap\'s by the bell tower.' : 'The sacks are bigger than me. I checked. Ask somebody bigger.';
  if (job === 'bellows') return id === 'hodge' ? 'I say when. Somebody *else* pumps.' : 'I weigh less than the handle. I tried.'; if (r.why === 'done') return 'She\'s there already. Look.';
  return id === 'midge' ? 'That\'s not a me job.' : 'Not me. Ask somebody who can.';
}
// the typed words a free line must not promise: only code gives work (dragon.js, freeTalk)
export const PROMISE = /\b(I'?ll|I will|I shall|we'?ll|let me|I'?m (off|going|on it|coming)|I can (get|fetch|bring|go|do)|leave it (to|with) me|I suppose I (can|could)|of course|certainly|gladly|very well|right away|on my way|consider it done)\b/i, HARMLESS = /\b(I'?ll|I will|I shall|we'?ll) (be (here|there|honest|glad|sorry)|see|think|believe|say|tell you|remember|have (the|a|some)|never|not|need|want|die|burn)\b/i;
export const REQUEST = /^\s*(\w+,\s*)?(please|can you|could you|will you|would you|bring|fetch|get|make|give|go|help|lend|build|carry|send|put|take)\b|\b(can|could|will|would) you (please )?(\w+ )?(go|get|bring|fetch|make|give|help|lend|build|carry|send|watch|dig|tie|climb|put|take|keep|guard|find|pack|open|close|stay|come)\b|\bplease\b/i;
export const NOTHING_DONE = { pike: 'No. (She says it quite kindly, for her.)', hodge: 'Not me. I\'ve nails.', rusk: 'Oh, I *would!* But I\'ve something on the stove!', midge: 'I can\'t. I\'m being invisible.', farthing: 'In principle, with joy. In practice, dear friend, no.' };
// the two who do not talk
export const BEASTS = { bishop: ['Bishop looks at you. She has been asked better questions by worse people.', 'Bishop breathes out, warmly, over your whole face.', 'Bishop thinks about that. She goes on thinking about it.', 'Bishop puts out a very long tongue and takes a straw off your crate.'], corporal: ['Corporal listens with one ear. The other one is on duty.', 'Corporal puts a paw on your foot. It may be an arrest.', 'Corporal agrees with you. He agrees with everybody who stands still.', 'Corporal looks at the Captain, to see if you are allowed.'] };
// said after it happened: no use as a proof
export const TOO_LATE = { pike: 'That\'s *happened*. Anybody can tell me what happened. Tell me something that hasn\'t.', hodge: 'Everybody heard that. Tell me the next thing.', rusk: 'Yes! I was there! I was holding the tray!' };
export const TWO_OF_THEM = { pike: 'Two of them. With times. (She writes both down.) Then I\'ll stand there twice and look foolish twice.', hodge: 'Two? Hm. One I\'d have laughed at.', rusk: 'Two things! In one evening! Goose?' };
// asking somebody into the plan, by plan and person; and what they say when it is yes
// the same jobs said plainly, for matching typed words: what you would be asking of this person, on this plan
export const JOB = {
  keep: { pike: 'Leave the bell and the sword alone, and let him come for his egg.', hodge: 'Help us keep the egg warm and give it back.', rusk: 'Keep the fire in the Goose burning for the egg.', midge: 'Look after the egg by the fire.' },
  fight: { pike: 'Help us fight the dragon: aim the big crossbow at him and shoot.', hodge: 'Make something for the crossbow to shoot: a bolt, an arrow, ammunition.', rusk: 'Help us pull: drag the heavy crossbow with ropes, lend your strength.', midge: 'Help the smith: hold the iron for him with your steady hands.' },
  water: { pike: 'Help us carry water and soak the roofs.', hodge: 'Help us carry water with everybody else and soak the roofs.', rusk: 'Help us carry water and soak the roofs.', midge: 'Help at the well: fill buckets, run with them, keep the water coming.' },
  hatch: { pike: 'Bring charcoal for the fire, and leave your sword and the bell alone tonight.', hodge: 'Light your forge for us: get the furnace burning as hot as it goes.', rusk: 'Work the bellows: pump air so the fire keeps burning hot.', midge: 'Look after the egg: sit with it, keep it company, talk to it.' },
};
const JOIN = {
  keep: { pike: 'No bell tonight, and no sword. We give it back.', hodge: 'We keep the egg warm, and give it back.', rusk: 'Keep that fire going for us.', midge: 'Sit with the egg, by the fire.' },
  fight: { pike: 'We\'re going to fight him. Aim Auntie for us.', hodge: 'Auntie needs a bolt. Will you make it?', rusk: 'Come and pull a rope with us.', midge: 'Hodge needs somebody to hold the iron.' },
  water: { pike: 'Carry water with us. Every house, before midnight.', hodge: 'Carry water with us. Yours is one of the houses.', rusk: 'Carry water with us. The Goose is mostly straw.', midge: 'Stand at the well and fill the buckets.' },
  hatch: { pike: 'Fetch charcoal for us. And at midnight, no bell and no sword.', hodge: 'Light your forge. White hot, till midnight. I\'ll be next to you.', rusk: 'Hodge needs somebody on the bellows.', midge: 'Sit with the egg. Tell it things.' },
};
export const YES = {
  keep: { pike: 'No bell, then. I\'ll put the sword down where he can see it. You had better be right.', hodge: 'That fire keeps soup warm. It\'ll do that. I don\'t say it\'ll do more.', rusk: 'By my fire? I\'ll bank it myself!', midge: 'I\'ll sit with it. I won\'t let it be bored.' },
  fight: { pike: 'I\'m the only one here who can hit anything. But I need to know where Midge is. If I don\'t, I won\'t be at my post, and I\'m telling you so now.', hodge: 'If it\'s my bolt, I want to see where it goes. (He puts his hands in his apron.) It might not come out... straight.', rusk: 'With you? Oh, well, *with* you! I\'ll bring pie.', midge: 'I\'ve got very steady hands. I once held a wasp.' },
  water: { pike: 'One well, three houses. I\'ll start with the Goose.', hodge: 'My back. My knees. My *evening*. Give me that bucket.', rusk: 'Water! On my own roof! My father would... well. He\'d hold the ladder.', midge: 'I can do forty an hour. I\'ve *practised*.' },
  hatch: { pike: 'No bell. No sword. A lantern, and a walk. (A long breath.) It\'s Thursday. Fine.', hodge: 'In front of everybody. (He looks at his hands. They are shaking, and he lets them.) ...Right. Who\'s on the bellows?', rusk: 'Bellows! It\'s only bread, isn\'t it, with more at stake. I\'ll sing. It helps me pump.', midge: 'I know lots of things. I\'ll start with the dog.' },
};
const refuse = (id, why) => ({
  pike: { lunatic: 'On whose word? Yours? I\'ve known you as long as it takes to eat an apple. Tell me something I can check.', nearly: 'You\'ve been right once. So\'s the dog. Once more.', lied: 'You told me she was somewhere she wasn\'t. No.' },
  hodge: { lunatic: 'No iron, no charcoal, no time. Also I don\'t like you.', nearly: 'One lucky guess. No.', cant: 'Can\'t. (His hands go under his apron.) Busy.', forge: 'Light it? With people *watching?* (His hands go under his apron.) No.', shut: 'Don\'t know what you\'re talking about.' },
  rusk: { lunatic: 'Oh, I couldn\'t leave the goose.', alone: 'Out there? In the dark? On my *own?* I\'ve the stock to take.' },
}[id]?.[why] || 'No.');
// Supper: you stand up and say it to all of them at once. [who, line] in the order they speak; the Captain first.
export function supperLines(L, K, plan) {
  return table(L, plan, K).map(r => ({ id: r.id, yes: r.yes, why: r.why, moved: r.moved, line: r.moved ? MOVED[r.id](r.moved, plan) : r.yes ? SUPPER_YES[plan][r.id] : SUPPER_NO(r.id, r.why, plan, L) }));
}
const MOVED = {
  pike: (by, plan) => by === 'hodge' ? `(She looks at Hodge, who is on his feet.) Hodge doesn't stand up. He hasn't stood up since spring. ...${plan === 'hatch' || plan === 'keep' ? 'All right. No bell, no sword.' : 'All right. Get the buckets. Get *everything*.'}` : 'Well, I\'m not sitting here on my own.',
  rusk: () => 'Everybody\'s standing up! I\'ll stand up!',
  hodge: () => 'If the Captain\'s up, I\'m up. (He looks at his hands, and picks something up with them, so that they have something to do.)',
};
// a no at the table says why, and what would change it
// what she was told of that did come true: not mugs, when it was the cow
const cameTrueOnce = L => ({ tray: 'one tray of mugs', cow: 'one cow', rope: 'one bell rope' }[['tray', 'cow', 'rope'].find(e => L?.done?.[e] && L.told?.pike?.[e])] || 'one lucky guess');
const SUPPER_NO = (id, why, plan, L) => id === 'pike' ? (why === 'nearly' ? (plan === 'keep' ? 'Let him walk in, and no bell, because of ' + cameTrueOnce(L) + '? You\'ve been right *once*. Be right twice, and I\'ll hold the gate open for him.' : 'You\'ve been right once. So\'s the dog. Be right twice, and I\'ll get up.') : why === 'lunatic' ? (plan === 'keep' ? 'His egg. And we\'re to leave the bell alone, on your word. Tell me two things before they happen. *Then* tell me about the egg.' : 'On whose word? Tell me two things before they happen, with times, and I\'ll stand up.') : refuse(id, why))
  : id === 'hodge' ? (why === 'forge' ? 'Light it? With everybody *watching?* (His hands go under his apron.) No. If you want to talk about my forge, you talk to me. Not to the room.' : why === 'shut' ? refuse(id, why) : 'If the Captain gets up, ask me again.')
  : 'If somebody else went first... I\'ve the stock to take.';
const SUPPER_YES = {
  keep: { pike: 'We let him walk in, and we hand it to him. ...It\'s the first thing anybody\'s said tonight that isn\'t a fight. Rusk, mind that fire.', rusk: 'It can have the warm side! I\'ll bank it myself!', hodge: 'That fire keeps soup warm. It\'ll keep that warm. I don\'t say it\'ll do *more*.', midge: '(Under the table.) I\'ll sit with it!' },
  fight: { pike: 'Twice this porter\'s been right today. I say we get Auntie out.', rusk: 'If the Captain\'s going, I\'m going! Next to the Captain.', hodge: 'I\'ll make your bolt. It might not come out straight.', midge: '(Under the table.) I\'ll hold the iron!' },
  water: { pike: 'Buckets. Now. Before it\'s dark.', rusk: 'I\'ll fetch the good pails!', hodge: 'My back. My knees. Come on, then.', midge: '(Under the table.) I\'m doing the filling!' },
  hatch: { pike: 'No bell and no swords. I must be mad. Rusk, put that down. We\'re going to the smithy.', rusk: 'Bellows! I can do bellows. I\'ve got the arms. It\'s only bread!', hodge: '(He stands up. His hands are shaking and he lets everyone see.) White till midnight. Right.', midge: '(Under the table.) I\'ll talk to it. I\'m good at that.' },
};

// What you can stand up and say at supper. Nothing in it that has not been found out; typed words can still find them all (all)
export const speeches = (K, all = false) => [['hatch', all || knowsHatch(K), ['We hatch the egg, in Hodge\'s forge.', 'We put the egg in Hodge\'s forge, and keep it white hot.'], ['hatch', 'forge', 'furnace', 'smithy', 'white hot', 'wake it', 'wake the baby']], ['keep', all || !!K.facts.egg && !K.facts.forge, ['We keep the egg warm by this fire, and give it to him.', 'It\'s his egg. We give it back to him, and nobody fights.'], ['keep it warm', 'by the fire', 'by this fire', 'this fire', 'give it back', 'give it to him', 'give him', 'egg back', 'hand it over', 'return it', 'wants his egg', 'let him have']], ['fight', true, K.facts.slate ? 'We fight him. Auntie on the green, and a bolt.' : 'We fight him, with whatever there is.', ['fight', 'kill', 'shoot', 'auntie', 'weapon', 'bolt', 'attack', 'siege']], ['water', true, 'We soak every house, so nothing burns.', ['water', 'soak', 'bucket', 'buckets', 'wet', 'drench', 'roofs']]]
  .map(([id, on, l, keywords]) => [id, on, plain(K, [].concat(l).find(x => !unknown(K, x)) || (all ? [].concat(l)[0] : '')), keywords]).filter(x => x[1] && x[2]).map(([id, , label, keywords]) => ({ id, label: label + (K.lastPlan === id ? '  (As last night.)' : ''), keywords: [...keywords, ...(K.lastPlan === id ? ['same as last', 'as last night', 'like last night'] : [])] }));

// What each says of the crate (nobody has looked in it, and no model may say what is there: QA 2026-12-19, "stale crackers"),
// and of the name in the grace (one story about it, whoever is asked)
export const CRATE = {
  pike: ['It\'s got CHEESE on it. I\'ve never known a man go white over cheese.', 'It isn\'t my crate and it isn\'t yours. It\'s nailed shut. Hodge has tongs, if somebody were to ask him.'],
  hodge: ['Nailed shut. My nails, and all. Tongs would have it open.', 'I don\'t look in boxes. (He looks at the box.) Is it meant to be warm?'],
  rusk: ['Cheese! It says so! ...It isn\'t one of *my* cheeses. Mine don\'t hum.', 'I\'ve not looked! I put my ear on it once. I shan\'t do that again.'],
  midge: ['It says CHEESE. Cheese doesn\'t get *goosebumps*. It\'s nailed shut, or I\'d have looked.', 'He puts his coat round it. And he walks up and down and looks at it. You need tongs. Hodge has got tongs.'],
  farthing: ['It is a very *private* cheese.', 'Dear friend, what is in any of us? (He has put himself between you and it.) Cheese, for the most part.', 'It keeps best if it is not asked about. So do I.'] };
export const MARIGOLD = {
  pike: 'That\'s out of Rusk\'s family grace. Some cow of his grandfather\'s. Ask him.', hodge: 'Rusk\'s grandfather\'s cow. Before my time.',
  rusk: 'Marigold? She was a cow, I think! She\'s in the family grace. "One for the table and one for the door, and one for Marigold, up on the moor."',
  midge: 'She\'s in Rusk\'s rhyme. He says she\'s a cow. Nobody puts out supper for a *cow*.', farthing: 'It is in our host\'s grace, I believe. A cow. One assumes a cow.' };
// a cold forge, and people standing about in it
export const COLD = [['rusk', 'I\'ve been pumping for an hour! It\'s the best-aired cold forge in the county!'], ['midge', 'What if we all blow on it at once? ...I\'m only asking.'], ['pike', 'Charcoal. Bellows. Four grown people. (She looks at Hodge. Hodge looks at a nail.)'], ['hodge', 'Stop *looking* at me.'],
  ['rusk', 'We could sing it warm! ...No. No, we couldn\'t.'], ['midge', 'He wants to. He keeps picking the flint up and putting it down.'], ['pike', 'I\'ve stood in quieter rooms. They were empty.'], ['hodge', 'It isn\'t the charcoal. (Nobody had said it was the charcoal.)']];
// after it is all over, to whoever still talks to them
export const FRIDAY = { pike: ['It\'s Friday. I\'ve looked at it from both sides.', 'I\'ll write that down. Under "Friday".'], hodge: ['They shake. (He looks at them.) Let them. I\'ve a forge to light.', 'Aye. It\'s a good morning. Don\'t tell anybody I said.'], rusk: ['There\'s *breakfast!* There has never been breakfast before!', 'Sit, sit! It\'s a whole new goose!'], midge: ['I\'ve got it a list of names. It sneezed at "Steve".', 'You\'re *not* late. I checked.'], farthing: ['The duchess\'s man comes at noon. I find I am almost looking forward to it.', 'Tomorrow. And it simply *arrived*.'] };

// What each says when somebody talks nonsense at them and there is no model to answer it
export const SHRUG = {
  pike: ['Say that again, shorter.', 'Is that a thing I can check?', 'I\'ve had eleven years of evenings. None of them started like that.', 'Put it in the log. There\'s room. There\'s always room.', 'Hm. The dog agrees with you. I\'m still thinking about it.'],
  hodge: ['Hm.', 'If you say so.', 'I make nails. Ask me about nails.', 'Is that a question, or are you just standing there?', 'My father used to say things like that. Nobody knew what he meant either.'],
  rusk: ['Is that so! Goose?', 'You should tell that to the Captain. She keeps a log.', 'I had a lodger who talked like that. He left without his boots!', 'Well I never! I haven\'t, though. I never have.', 'Say it again at supper, they\'ll love it!'],
  farthing: ['Quite. Quite.', 'How very vivid.', 'You must tell me that again, when I am not listening so hard to the road.', 'In my trade one learns to nod. (He nods.)', 'Forgive me, I was counting the windows.', 'I had an aunt who said so. She was asked to leave Antwold.', 'You have a trustworthy face. I should have it seen to.'],
  midge: ["That's not an answer to anything.", 'I\'m writing that down.', 'Do you say that to *everyone?*', 'The dog thinks so too.', 'I know a better one than that. It\'s got a toad in it.'],
};
// for a model's small talk: what each of them knows of the village, and how they sound (three lines they might have said)
export const VOICE = {
  pike: ['You are the only watch there is. Your daughter Midge is nine and hides under tables. Your dog is Corporal. You keep a log in which nothing ever happens.', ['Eleven years on this gate. One theft. It was a pie, and I know who.', 'I don\'t do worried. I do lists.', 'The dog outranks you.']],
  hodge: ['YOU are the blacksmith, and the forge is YOUR forge: never speak of a smith as somebody else. You have not lit it since spring and will not say why. You make nails and hinges. You grumble.', ['Nails. Hinges. That\'s a life, that is.', 'It\'s a door. It shuts. What more do you want from a door?', 'I had a good day once. It rained.']],
  rusk: ['You keep the inn, the Patient Goose. There is goose for supper. Your grandfather left a plate out for "Marigold", whom you suppose to be a cow. You are cheerful and you chatter.', ['It\'s a young goose! It was a young goose when I bought it!', 'We had a bishop in once. He had seconds!', 'Sit, sit! That chair\'s only a bit broken!']],
  farthing: ['You are a travelling merchant, over-polite and nervous, in very clean gloves. You arrived this week and leave tomorrow.', ['One deals in trifles. Buttons. The occasional duchess.', 'What a charming draught.', 'I sleep beautifully. I simply don\'t do it at night.']],
  midge: ['You are nine. Captain Pike is your mother. You see everything and count things. You like the dog.', ['I\'ve been under this table since four. You learn a lot about shoes.', 'Mr. Farthing has eleven buttons and one of them is different.', 'I\'m not small. I\'m far away.']],
};
// the reactions when something said beforehand comes true
export const TRUE_LINES = {
  pike: ['...You said that. You said that *exactly*.', 'That\'s two. (She gets a slate out from under her cloak.) Talk to me.', 'All right. I believe you. I don\'t like it.'],
  hodge: ['Hm. Lucky.', 'Twice isn\'t lucky. What do you want?'], rusk: ['You *said!* You said it would! How did you...', 'Again! Are you a bishop?'],
};
export const MARROW = 'If I ever look at you as if I\'ve never seen you before, say "Marrow wrote back". Nobody living knows about Marrow. I\'ll believe you on the spot.';
export const PIKE_LEAVES = ['Where\'s Midge? ...WHERE\'S MIDGE?', 'I told you at seven o\'clock. I told you.'];
export const BOOK = [
  ['To the Reader', 'I was asked by the Parish for a History, with a Battle in it, for the unveiling of the Statue. I have done what I could. The Statue was bought from the town of Marrow, who had ordered two. I do not know who it is. Edda, at the next table, who was six at the time and was *there*, corrected my spelling and most of my facts.', []],
  ["Of the Worm's Coming", 'It came in the wet spring, on foot, and lay down on Moor Top and did nothing. This was felt to be sinister. A meeting was held. It was resolved to send the bravest man in the village, and it was then discovered that everyone had thought this was somebody else.', []],
  ['Of its Temper', 'It has burned, in all the years of our records, one hayrick, and the rick was on top of something it was looking for. I would not call it a fierce beast. I would call it a beast one should answer promptly.', ['searching']],
  ['Of the Parish Accounts', 'Item, one goose, cold. Item, one goose, cold. Item, one goose, cold. This goes on for eleven pages. I asked what it was for and was told it was for the door. I asked which door. The village was not always called what it is now called.', ['supper']],
  ['Of the Battle', 'Sir Osbert, who slew the Worm, told it at the Goose every night until he died: that he slew it on three evenings together, and that each time it was the same evening. He drank. But he wept, also, and said it was the *little one* he heard.', ['osbert']],
  ['Of its Name', 'The learned call it the Worm, the Ember of the Moor, and Old Calamity. (In the margin, in round, careful letters:) it is calld MARIGOLD. I named him. he lookd like ower cow. he comes if you say it nisely. Edda', ['name']],
  ['Of the Thursday', 'The year the egg was frightened by thunder, there was a Thursday which several persons insisted was the third such Thursday. Every one had been up to the nest that week and been let to pat it. All those who had not patted it maintained that it was Thursday.', ['touch']],
  ['Of the Egg', 'It is the size of a good cheese and wants to be as hot as a smith\'s fire at its whitest, two hours together, before it will think of hatching. A kitchen fire will keep it, but not bring it on. It dislikes bells. It can hear. Edda told me it likes songs and is not particular about the tune.', ['egg', 'warm', 'forge']],
  ['Conclusion', 'The Parish has thanked me for my labours and asked whether the Battle could be longer.', []],
];
// what a fact looks like in the notebook (and before anybody has said what becomes of an egg in a smith's fire, what they did say)
export const factText = (K, f) => f === 'forge' && !K.heard?.hatch ? 'A kitchen fire only keeps an egg. Hodge\'s forge, white hot for two hours, is another thing altogether.' : FACTS[f];
export const FACTS = {
  searching: 'He is not raiding. He looks in at the windows. He is looking for something.', goal: 'At midnight a dragon comes and the village burns. Then it is six o\'clock again.',
  farthingOdd: 'Mr. Farthing went white when I asked about yesterday.', farthing: 'Mr. Farthing remembers too.', crateOdd: 'Whatever was in my crate, it was not cheese.', egg: 'There is an egg in the crate. I carried it here on my back.',
  grace: 'Rusk\'s family grace: "One for the table and one for the door, and one for Marigold, up on the moor." He thinks she was a cow.',
  touch: 'Whoever has laid a bare hand on the egg remembers.', name: 'The dragon has a name: Marigold. He comes if you say it nicely.', warm: 'The egg is cold. A good fire would keep it.', forge: 'A kitchen fire only keeps an egg. It takes a smith\'s fire, white hot for two hours, to hatch one.', hodgeKey: 'Hodge will light the forge, if somebody is kind about his hands, alone.', bell: 'Captain Pike rings the bell when she sees him, unless she has been asked not to. The egg is afraid of it.', kill: 'Killing him does not end it.', saved: 'We saved the houses, and it was six o\'clock again all the same. It was never about the houses.', coldGift: 'I gave it back cold. It did not end.',
  hands: 'Hodge\'s hands shake. Say so only when nobody else can hear, and offer him somebody else\'s.', supper: 'Somebody used to leave a cold supper out, for the door.', osbert: 'Sir Osbert slew the Worm three times. It was the same evening.', where: 'Midge sees where Farthing puts the crate.',
  secret_pike: 'Pike: "Marrow wrote back." (Works every time.)', secret_hodge: 'Hodge: "The nails are Farthing\'s." (Works every time.)', secret_rusk: 'Rusk: "There\'s no cat." (Works every time.)', slate: 'The thing under the washing is Auntie, a siege engine: ropes, a bolt, and Pike to aim.', pikeLeaves: 'Pike leaves her post at midnight if she does not know where Midge is.', straight: 'Hodge\'s bolts fly straight only when somebody holds the iron.',
};
