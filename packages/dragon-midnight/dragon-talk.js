// dragon-talk.js -- what can be said to whom, and what comes of it. Every choice is code: it changes the facts (L, the
// evening; K, what is kept) through dragon-core.js and returns the line that answers it. With a model, the same
// choices are found in the player's own words, and the model may say the answer its own way; it cannot change it.
//
//   items(id, G)  -> [{ id, label, keywords, run() -> line }]   G: { L, K, player: { egg, crate }, aloneWith(id), learn(fact), ... }
//   opening(id, G) -> the line a person greets you with
import { EVENTS, HIDES, ask, hands, tell, vouch, hideFor, warmth, fmt } from './dragon-core.js';

const pick = (a, n = 0) => a[Math.abs(n) % a.length];
export const NAMES = { pike: 'Captain Pike', hodge: 'Hodge', rusk: 'Rusk', farthing: 'Mr. Farthing', midge: 'Midge', marigold: 'The dragon' };

export function opening(id, G) {
  const { L, K } = G, n = L.n, awake = K.awake[id];
  if (id === 'pike') {
    if (awake) return L.pikeKnows ? "I'm here. I know. Say where you want me." : "I remember it. All of it. I couldn't find her. Tell me you know where she'll be.";
    return ['Don\'t tell me to be calm. This is me calm.', 'Evening. If it\'s about the washing on the siege engine, it isn\'t mine.', L.belief.pike >= 3 ? 'Midnight, then. I believe you. I don\'t like it.' : 'You again. Go on, then.', 'All right. I\'m listening now.'][L.belief.pike >= 2 ? 3 : L.belief.pike ? 2 : n % 2];
  }
  if (id === 'hodge') return awake ? "I remember the iron. It was straight, wasn't it? It was straight." : L.hodgeShut ? "Don't know what you're talking about." : L.key.hodge ? 'You\'ve got steady hands. Hold them where I can see them.' : pick(['Forge is cold. I\'m busy.', 'That\'s a good nail. Don\'t look at it.', 'What.'], n);
  if (id === 'rusk') return awake ? "Sit, sit! I've been dead, I think, and do you know, it wasn't the worst Thursday." : pick(['Sit, sit. You look like a man who\'s been told something. Or a woman. Or a crate.', 'There\'s goose. There\'s always goose. Cold, mostly.', 'Mind the third step. There isn\'t one.'], n);
  if (id === 'midge') return awake ? pick(["You're late. You're not late, you're exactly the same. That's what I mean.", "I've been keeping a list. Nobody else has a yesterday. I checked."], n) : pick(["I'm not here.", "When grown-ups say 'in a minute', which minute?", 'I counted his teeth. The dog\'s. I stopped because I was busy.'], n);
  if (id === 'farthing') {
    if (L.crate === 'open') return K.facts.farthing ? 'You have it out of the box. Good. I never dared to look at it for long.' : 'You\'ve *opened* it. (He sits down, although there is no chair.) Is it... does it seem cold to you?';
    if (n <= 2) return L.crate === 'player' ? 'Ah! My... (He stops. He looks at you for too long.) My cheese. Yes. Capital. Three gold, wasn\'t it. Wasn\'t it?' : 'My dear friend. Have we met? ...No. No, of course we haven\'t.';
    if (K.facts.farthing && n >= 4) return 'You as well, then. Sit down. I\'ve had the goose every night for a week and I\'ll tell you something terrible. It\'s still good.';
    return n === 3 ? (L.crate === 'player' ? 'My cheese. Quickly, please. I shan\'t be staying.' : 'My cheese. Thank you. I shan\'t be staying. Do enjoy the goose.') : 'You again. I mean: good evening. I mean: what a charming stranger.';
  }
  return '...';
}

export function items(id, G) {
  const { L, K } = G, out = [], b = L.belief[id] ?? 3, awake = K.awake[id];
  const add = (iid, label, keywords, run) => out.push({ id: iid, label, keywords, run });
  const now = L.min;

  // ---- everyone: a hand on the egg
  if (G.player.egg && id !== 'marigold' && id !== 'farthing' && !L.touched?.[id]) add('touch', 'Put your bare hand on this.', ['touch', 'hand on', 'egg', 'feel'], () => G.touch(id));

  if (id === 'farthing') {
    if (L.crate === 'player' && !G.player.egg) {
      add('give', "Here's your crate.", ['here is your', "here's your", 'your crate', 'your cheese', 'deliver', 'take it'], () => { G.giveCrate(); return L.n <= 2 ? '(He counts out four gold. You were promised three.) Keep it. Keep it! What would I do with it *tomorrow?*' : '(He pays without counting.) Lovely. Run along.'; });
      add('what', "It's not cheese, is it?", ['not cheese', 'what is in', "what's in", 'really in', 'inside', 'this box', 'the box'], () => { G.learn('crateOdd'); return 'It is a very *private* cheese.'; });
      add('keep', "I'm keeping it tonight.", ['keep', 'mine', 'not giving', 'no'], () => { L.crateKept = true; return L.n <= 3 ? 'You... I shall have to tell the Captain. I shan\'t tell the Captain. Please be careful with it. *Please.*' : 'Ah. You\'ve looked, then. Don\'t let it get cold. I let it get cold.'; });
    } else if (L.crate === 'farthing' || L.crate === 'hidden') add('crate', 'What was in that crate?', ['crate', 'cheese'], () => (G.learn('crateOdd'), 'Cheese. A sort of round one. Warm. (He looks at his hands.) They can be warm.'));
    add('yesterday', 'What did you do yesterday, Mr. Farthing?', ['yesterday', 'remember', 'last night', 'this day', 'lived', 'again', 'thursday', 'same evening'], () => {
      if (L.n <= 2 && !K.facts.farthing) { G.learn('farthingOdd'); return 'Yesterday! I was... travelling. One travels. (He has gone quite white.) Why would you ask a person that?'; }
      G.learn('farthing'); return L.n === 3 ? 'The same as you. (He shuts his mouth, as if something had got out of it.)' : 'I had the goose. And the day before, the goose. You do see. You\'re the first one who\'s ever *asked*.';
    });
    if (K.facts.farthing) {
      add('why', 'Why do we remember, and nobody else?', ['why do we', 'why us', 'nobody else', 'only us'], () => { G.learn('touch'); G.learn('egg'); return 'Because we touched it. Bare hands. It\'s an egg, dear friend. I took it from a hill. Everyone who\'s laid a hand on it keeps their yesterdays.'; });
      if (K.facts.egg) add('cold', 'What does it need?', ['need', 'want', 'cold', 'warm', 'hatch'], () => { G.learn('warm'); return 'It was warm as a loaf when I took it. I put it in straw, in the dark, in a box. I\'m a merchant. Nobody told me it was *somebody*. Put it by a fire. A good one, two hours.'; });
      add('tomorrow', 'What are you afraid of?', ['afraid', 'scared', 'owe', 'duchess'], () => 'Tomorrow. I owe four hundred gold to a duchess\'s agent, tomorrow. As long as he comes at midnight, it never is.');
    }
    if (K.facts.searching && K.facts.egg && (L.crate === 'farthing' || L.crate === 'hidden')) add('threat', 'Give it back to him.', ['give it back', 'return'], () => 'You\'ll what? Until *when?* ...It\'s ' + HIDES[hideFor(L.n)].where + '. I can\'t carry it out there. You can.' + (G.learn('where'), ''));
    return out;
  }

  // ---- predictions, for anyone who can believe
  if (['pike', 'hodge', 'rusk'].includes(id)) {
    if (b < 2 && K.secrets[id]) add('secret', { pike: "Marrow wrote back. You haven't opened it.", hodge: 'The nails are Farthing\'s. You rough them up with a file.', rusk: "There's no cat, Rusk." }[id] + '  (Worked before.)', ['secret', 'marrow', 'letter', 'nails', 'cat', 'worked before'], () => {
      L.belief[id] = 3; if (id === 'rusk') L.key.rusk = true;
      return { pike: '(She puts the apple down.) I never told anyone that. I haven\'t told *me* that. ...What time does it come?', hodge: '(He looks round for who\'s listening.) ...All right. All right! What is it you want, and is it heavy?', rusk: '(Very quietly.) My father put it out. And his. I\'ve never once missed. ...What\'s coming, then?' }[id];
    });
    if (b < 2) for (const e of EVENTS.filter(e => K.preds[e.id] && !L.done[e.id] && !L.told[id]?.[e.id] && !(id === 'rusk' && e.id === 'plate')).slice(0, 2)) add('pred_' + e.id, e.say, { tray: ['tray', 'mug', 'bounce'], cow: ['cow', 'bishop'], rope: ['rope', 'bell'], forge: ['forge'], plate: ['plate', 'supper'] }[e.id], () => {
      tell(L, id, e.id);
      return { pike: ['Gave you a time, did it? Fine. I\'ll stand there and look foolish.', 'I\'ll write that in the log. Under "porter".'], hodge: ['And I\'ll grow wings.', 'If it does, I\'ll listen. It won\'t.'], rusk: ['Will it! Well, I never. I\'ll keep an eye out. Goose?', 'You\'re a caution, you are.'] }[id][(L.n + Object.keys(L.told[id]).length) % 2];
    });
    if (b < 2) add('warn', 'A dragon is coming at midnight.', ['dragon', 'midnight', 'burn'], () => { L.warned = true; return { pike: b ? 'One right guess is luck. Give me another, and I\'ll get the slate out.' : 'Gave you a time, did it. (She takes a bite.) Tell me something I can check.', hodge: 'No iron, no charcoal, no time, and now a dragon. Also I don\'t like you.', rusk: 'At *midnight*? We\'ll be shut!' }[id]; });
    const by = ['pike', 'hodge', 'rusk'].find(x => x !== id && L.belief[x] >= 2);
    if (b < 2 && by && !L.vouched?.[id]) add('vouch', `Ask ${NAMES[by]}. ${by === 'pike' ? 'She' : 'He'} believes me.`, ['ask pike', 'ask hodge', 'ask rusk', 'believes me'], () => { vouch(L, id, by); return id === 'rusk' ? 'Does %s! Oh dear. Oh, well then.'.replace('%s', NAMES[by]) : id === 'hodge' ? `${NAMES[by]}? Hm. ${NAMES[by]} isn't an idiot.` : `${NAMES[by]} does? (She looks across the green.) Huh.`; });
    if (b >= 2 && !K.secrets[id] && !awake) add('again', 'If I had to convince you again tomorrow, what should I say?', ['convince', 'tomorrow', 'again', 'prove'], () => {
      K.secrets[id] = true; G.learn('secret_' + id); if (id === 'rusk') L.key.rusk = true;
      return { pike: 'Say "Marrow". I asked the garrison there for a transfer. They wrote back. I haven\'t opened it. Nobody living knows that.', hodge: 'Say you know about the nails. They\'re Farthing\'s. I rough them up with a file. I haven\'t made one since spring.', rusk: 'The plate I put out. For the cat. (He looks at the door.) There\'s no cat. Say that, and I\'ll know.' }[id];
    });
  }

  const want = (job) => { const r = ask(L, id, job, { keep: K }); if (r.yes) G.assign(id, job); return r; };
  if (id === 'pike') {
    if (b >= 2 && !L.slate) add('slate', 'We need a plan.', ['plan', 'slate', 'what do we do', 'help'], () => { L.slate = true; G.learn('slate'); return 'Here. The village slate. We judged marrows on it. That thing with the sheets on is Auntie: she throws a bolt the size of a fence post. Three of us could drag her on to the green. Then I need something to throw.'; });
    if (!L.jobs.pike.haul && L.haul < 1) add('haul', 'Help me haul Auntie on to the green.', ['haul', 'auntie', 'rope', 'drag', 'pull', 'siege'], () => { const r = want('haul'); return r.yes ? (L.slate = true, 'Three on the ropes, and somebody take the washing off her. I\'m not being sick on a pillowcase.') : no(id, r.why); });
    if (!L.jobs.pike.aim) add('aim', 'Will you aim her at midnight?', ['aim', 'shoot', 'fire', 'bolt'], () => { const r = want('aim'); return r.yes ? (L.slate = true, r.why === 'aimIf' ? 'I will. As long as I know where Midge is. If I don\'t know where Midge is, I won\'t be there, and I\'m telling you so now.' : 'I\'m the only one who can hit anything. Yes.') : no(id, r.why); });
    else add('stand', 'Change of plan. Nobody shoots.', ['stand down', 'no weapon', "don't shoot", 'nobody shoots', 'peace'], () => { G.unassign('pike', 'aim'); return 'Walk out there with nothing in our hands. (She thinks about it.) It\'s Thursday. Fine.'; });
    if (b >= 1 && !L.pikeKnows) add('midge', L.jobs.midge.count || L.jobs.midge.hands ? (L.jobs.midge.count ? 'Midge will be in the watch house at midnight, counting heads.' : 'Midge will be with Hodge at midnight, holding the iron.') : 'Midge will be somewhere safe.', ['midge', 'daughter', 'safe'], () => {
      if (L.jobs.midge.count || L.jobs.midge.hands) { L.pikeKnows = true; return 'Counting what? ...No. That would work. That would actually keep her there. (Something goes out of her shoulders.)'.replace('Counting what? ...No. ', L.jobs.midge.count ? 'Counting what? ...No. ' : 'Doing a *job?* '); }
      return '"Somewhere" isn\'t a place. Ask *her*. She won\'t stay where she\'s put. She\'ll stay where she\'s needed.';
    });
    add('small', 'Quiet evening?', ['quiet', 'evening', 'thursday', 'how are you'], () => pick(['It\'s Thursday. Nothing has ever happened here on a Thursday. I keep a log.', 'Everyone\'s at the fair at Saint Orrin\'s. Somebody has to guard it. (She looks at the green as if it might say thank you.)', 'I have one sword, one dog and no moat.'], G.count('small_pike')));
  }
  if (id === 'hodge') {
    if (K.facts.hands && !L.key.hodge && !L.hodgeShut) add('hands', 'I know about your hands. You could borrow mine.', ['hands', 'shake', 'steady', 'tremble'], () => hands(L, G.aloneWith('hodge')) === 'open' ? '(He doesn\'t say anything for a while.) ...I say where. You hold it. You don\'t tell anybody, and you don\'t say "there, there".' : "(He looks at who else is here.) Don't know what you're talking about. (He's lost for the evening. He won't talk about it with anyone listening.)");
    if (!L.jobs.hodge.bolt) add('bolt', L.key.hodge ? 'Make a bolt. I\'ll hold the iron.' : 'Could you make a bolt for Auntie?', ['bolt', 'iron', 'forge', 'make'], () => { const r = want('bolt'); return r.yes ? (r.why === 'bolt' ? 'Hold it there. No. There. ...You\'ve got steady hands. Must be nice. Stand by me and don\'t wander.' : 'I\'ll make you one. (He puts his hands in his apron.) It might not come out... straight.') : no(id, r.why); });
    if (!L.jobs.hodge.haul && L.haul < 1) add('haul', 'Come and pull a rope.', ['haul', 'auntie', 'rope', 'drag', 'pull'], () => { const r = want('haul'); return r.yes ? 'My back. My knees. My *evening*. Come on, then.' : no(id, r.why); });
    if (!L.jobs.hodge.wind) add('wind', 'Wind Auntie for the Captain at midnight.', ['wind', 'winch', 'crank'], () => { const r = want('wind'); return r.yes ? 'If it\'s my bolt, I want to see where it goes.' : no(id, r.why); });
    add('small', 'Quiet forge.', ['quiet', 'forge cold', 'nail', 'how are you'], () => { const k = G.count('small_hodge'); if (k % 2) { G.learn('hands'); return 'You\'ve got steady hands. Must be nice. (His own are under his apron. The apron is shaking.)'; } return 'That\'s a good nail. Don\'t look at it.'; });
  }
  if (id === 'rusk') {
    if (b >= 1 && !L.key.rusk && !awake) add('company', "I'll be right beside you. All night.", ['beside', 'company', 'with you', 'together', 'alone'], () => { L.key.rusk = true; return 'Will you? All of it? (He takes his apron off. He puts it on again.) It\'s not cowardice, it\'s *stock-taking*. But with two of us it would just be... standing. I can stand.'; });
    if (!L.jobs.rusk.haul && L.haul < 1) add('haul', 'Come and pull a rope with me.', ['haul', 'auntie', 'rope', 'drag', 'pull'], () => { const r = want('haul'); return r.yes ? 'With you? Oh, well, *with* you! I\'ll bring pie.' : no(id, r.why); });
    if (!L.jobs.rusk.wind) add('wind', 'Wind Auntie for the Captain at midnight.', ['wind', 'winch', 'crank'], () => { const r = want('wind'); return r.yes ? 'Next to the Captain? Right next to her? Yes. Yes, I could do that.' : no(id, r.why); });
    if (!L.plate) add('plate', 'Could I have a plate of cold supper?', ['plate', 'cold supper', 'food', 'hungry', 'something to eat'], () => { L.plate = 1; return '(A whole cold goose, on a plate the size of a shield.) You\'ll not finish it. Nobody finishes it.'; });
    add('grace', 'Is there a grace before supper?', ['grace', 'prayer', 'rhyme', 'song'], () => { G.learn('name'); return 'Family one. "One for the table and one for the door, and one for Marigold, up on the moor." She was a cow, I think.'; });
    add('small', 'Are you ever afraid, Rusk?', ['afraid', 'brave', 'scared', 'how are you'], () => pick(['Brave? I once told a bishop his soup was finished.', 'Not of anything with the lights on.', 'Only the floor\'s been warm, these last nights, out the back. Lovely for the herring. Can\'t account for it.'], G.count('small_rusk')));
  }
  if (id === 'midge') {
    add('where', 'Where did Mr. Farthing put my crate?', ['where', 'crate', 'farthing', 'cheese', 'hid'], () => { const h = HIDES[hideFor(L.n)]; if (L.crate === 'player') return 'You\'re holding it. Is that a trick?'; if (L.crate === 'open') return 'You opened it. I saw. I see everything, I\'m under things.'; G.learn('where'); L.whereKnown = true; G.reveal(); return `${h.where[0].toUpperCase() + h.where.slice(1)}, ${h.hint}. He put his *coat* round it. Who puts a coat round cheese?`; });
    if (!L.jobs.midge.count) add('count', 'At midnight, I need somebody in the watch house to count heads.', ['count', 'heads', 'watch house', 'job', 'safe'], () => { G.assign('midge', 'count'); return 'Out loud or in writing? ...Both. I\'ll do both. Nobody leaves until it adds up.'; });
    if (!L.jobs.midge.hands && L.jobs.hodge.bolt) add('hands', 'Hodge needs somebody to hold the iron.', ['hold', 'iron', 'hodge', 'steady'], () => { G.assign('midge', 'hands'); return 'I\'ve got very steady hands. I once held a wasp.'; });
    add('hodge', "What's the matter with Hodge?", ['hodge', 'matter', 'smith', 'wrong'], () => { G.learn('hands'); return 'His hands shake. That\'s not a secret, that\'s just something he\'s embarrassed about. Don\'t say it in front of people.'; });
    if (K.awake.midge || K.facts.kill) add('cry', 'What did you hear, when he died?', ['hear', 'cry', 'cried', 'died', 'killed'], () => { G.learn('egg'); G.learn('touch'); return 'You killed him and it *cried*. It\'s in your crate. It\'s an egg. I put my hand on it to make it stop, and now I\'ve got a yesterday.'; });
    if (K.facts.egg) add('wants', 'What do you think it wants?', ['want', 'egg', 'need', 'cold', 'warm'], () => { G.learn('warm'); return 'It\'s freezing. Feel it. If I was an egg I\'d want to be by the fire for *ages*, and nobody shouting.'; });
    add('truth', 'A dragon is coming at midnight.', ['dragon', 'midnight'], () => 'I know. I mean, I didn\'t know, but you\'re not doing the voice. (She means the one that says it\'ll be all right.) What\'s my job?');
  }
  return out;
}
const no = (id, why) => ({
  pike: { lunatic: 'On whose word? Yours? I\'ve known you as long as it takes to eat an apple.', nearly: 'You\'ve been right once. So\'s the dog.', lied: 'You told me she was somewhere she wasn\'t. No.' },
  hodge: { lunatic: 'No iron, no charcoal, no time. Also I don\'t like you.', nearly: 'One lucky guess. No.', cant: 'Can\'t. (His hands go under his apron.) Busy.' },
  rusk: { lunatic: 'Oh, I couldn\'t leave the goose.', alone: 'Out there? In the dark? On my *own?* I\'ve the stock to take.' },
}[id]?.[why] || 'No.');

// What each says when somebody talks nonsense at them and there is no model to answer it
export const SHRUG = {
  pike: ['Say that again, shorter.', 'Is that a thing I can check?'], hodge: ['Hm.', 'If you say so.'], rusk: ['Is that so! Goose?', 'You should tell that to the Captain. She keeps a log.'],
  farthing: ['Quite. Quite.', 'How very vivid.'], midge: ["That's not an answer to anything.", 'I\'m writing that down.'],
};
// the reactions when something said beforehand comes true
export const TRUE_LINES = {
  pike: ['...You said that. You said that *exactly*.', 'That\'s two. (She gets a slate out from under her cloak.) Talk to me.', 'All right. I believe you. I don\'t like it.'],
  hodge: ['Hm. Lucky.', 'Twice isn\'t lucky. What do you want?'], rusk: ['You *said!* You said it would! How did you...', 'Again! Are you a bishop?'],
};
export const PIKE_LEAVES = ['Where\'s Midge? ...WHERE\'S MIDGE?', 'I told you at seven o\'clock. I told you.'];
export const BOOK = [
  ['To the Reader', 'I was asked by the Parish for a History, with a Battle in it, for the unveiling of the Statue. I have done what I could. The Statue was bought from the town of Marrow, who had ordered two. I do not know who it is.', []],
  ["Of the Worm's Coming", 'It came in the wet spring, on foot, and lay down on Moor Top and did nothing. This was felt to be sinister. A meeting was held. It was resolved to send the bravest man in the village, and it was then discovered that everyone had thought this was somebody else.', []],
  ['Of its Temper', 'It has burned, in all the years of our records, one hayrick, and the rick was on top of something it was looking for. I would not call it a fierce beast. I would call it a beast one should answer promptly.', ['searching']],
  ['Of the Parish Accounts', 'Item, one goose, cold. Item, one goose, cold. Item, one goose, cold. This goes on for eleven pages. I asked what it was for and was told it was for the door. I asked which door. The village was not always called what it is now called.', ['supper']],
  ['Of the Battle', 'Sir Osbert, who slew the Worm, told it at the Goose every night until he died: that he slew it on three evenings together, and that each time it was the same evening. He drank. But he wept, also, and said it was the *little one* he heard.', ['osbert']],
  ['Of its Name', 'The learned call it the Worm, the Ember of the Moor, and Old Calamity. (In the margin, in round, careful letters:) it is calld MARIGOLD. I named him. he lookd like ower cow. he comes if you say it nisely. Edda', ['name']],
  ['Of the Thursday', 'The year the egg was frightened by thunder, there was a Thursday which several persons insisted was the third such Thursday. Every one had been up to the nest that week and been let to pat it. All those who had not patted it maintained that it was Thursday.', ['touch']],
  ['Of the Egg', 'It is the size of a good cheese, and goes hard and cold as a stone if it is left in the dark. A kitchen fire will keep it: two hours together. It dislikes shouting. It can hear. Edda told me it likes songs and is not particular about the tune.', ['egg', 'warm']],
  ['Conclusion', 'The Parish has thanked me for my labours and asked whether the Battle could be longer.', []],
];
// what a fact looks like in the notebook
export const FACTS = {
  searching: 'He is not raiding. He looks in at the windows. He is looking for something.', goal: 'At midnight a dragon comes and the village burns. Then it is six o\'clock again.',
  farthingOdd: 'Mr. Farthing went white when I asked about yesterday.', farthing: 'Mr. Farthing remembers too.', crateOdd: 'Whatever was in my crate, it was not cheese.', egg: 'There is an egg in the crate. I carried it here on my back.',
  touch: 'Whoever has laid a bare hand on the egg remembers.', name: 'His name is Marigold.', warm: 'The egg must be warm: two hours at a good fire.', kill: 'Killing him does not end it.', coldGift: 'I gave it back cold. It did not end.',
  hands: 'Hodge\'s hands shake. Say so only when nobody else can hear, and offer him somebody else\'s.', supper: 'Somebody used to leave a cold supper out, for the door.', osbert: 'Sir Osbert slew the Worm three times. It was the same evening.', where: 'Midge sees where Farthing puts the crate.',
  secret_pike: 'Pike: "Marrow wrote back." (Works every time.)', secret_hodge: 'Hodge: "The nails are Farthing\'s." (Works every time.)', secret_rusk: 'Rusk: "There\'s no cat." (Works every time.)', slate: 'Auntie is a siege engine. She needs three on the ropes, a bolt, and Pike to aim.', pikeLeaves: 'Pike leaves her post at midnight if she does not know where Midge is.', straight: 'Hodge\'s bolts fly straight only when somebody holds the iron.',
};
