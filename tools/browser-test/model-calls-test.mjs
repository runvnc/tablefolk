// model-calls-test.mjs -- the model calls' queue, give-up and timeline (app/modes-core.js createModelCalls) against
// a fake engine that, like libs/brain/engines/litert-worker.js, runs one generation at a time and can cancel one.
// Reproduces the stall of 2026-12-02 (Gemma 4 E2B on LiteRT-LM): a pick (max_tokens 4, which the worker ignored)
// wrote on past the give-up; the player's reply to kestrel, started by the queue as the pick was given up, waited
// in the worker behind it and was given up in turn, with its own generation never slow.
// Times are scaled: 1 ms here stands for 100 ms (give-up 1.2 s = 120 s).
//   node tools/browser-test/model-calls-test.mjs
import '../../app/modes-core.js';
const M = globalThis.tablefolkModesCore;
let ok = 0, n = 0;
const t = (name, got, want) => { n++; const pass = JSON.stringify(got) === JSON.stringify(want); if (pass) ok++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The fake worker: generations run one at a time (serialize); ms(agent) is how long one writes;
// cancel (honourCancel) stops a running one within 30 ms and skips a queued one.
function fakeEngine({ ms, honourCancel = true }) {
  let chain = Promise.resolve(); const log = [];
  const decide = agent => {
    const job = { id: agent.agentId, cancelled: false };
    if (honourCancel) agent.signal?.addEventListener('abort', () => { job.cancelled = true; });
    const run = chain.then(async () => {
      if (job.cancelled) { log.push(agent.agentId + ' skipped'); throw new Error('cancelled before it started'); }
      log.push(agent.agentId + ' start');
      const end = Date.now() + ms(agent);
      while (Date.now() < end) { if (job.cancelled) { log.push(agent.agentId + ' cancelled'); throw new Error('cancelled'); } await sleep(10); }
      log.push(agent.agentId + ' end');
      return agent.agentId + ' answer';
    });
    chain = run.catch(() => {});
    return run;
  };
  return { decide, log };
}
// the pick wrote on (no output cap): 30 s scaled; a capped pick and the reply are quick
const pickMs = capped => a => a.agentId === 'pick' ? (capped ? 20 : 3000) : 100;

// 1. Before the fix: the old wrapper (a race against the give-up timer, the slot let go at once, no cancel)
{
  const eng = fakeEngine({ ms: pickMs(false), honourCancel: false }), Q = M.createQueue({ slots: 1 }), GIVE = 1200;
  const old = agent => Q.push(() => Promise.race([eng.decide(agent), new Promise((_, no) => setTimeout(() => no(new Error('the model did not answer in 2 minutes')), GIVE))]), +agent.priority || 0, agent.agentId);
  const t0 = Date.now();
  const pick = old({ agentId: 'pick', raw: true }).then(() => 'answered', e => e.message);
  await sleep(350);
  const reply = old({ agentId: 'kestrel', priority: 2 }).then(() => 'answered', e => e.message);
  const [p, r] = await Promise.all([pick, reply]), took = Date.now() - t0;
  t('old: the pick is given up', p, 'the model did not answer in 2 minutes');
  t('old: kestrel\'s reply is given up too, though its own generation takes 100 ms', r, 'the model did not answer in 2 minutes');
  t('old: ... about 2.05 s after it was queued (205 s unscaled)', Math.abs(took - 350 - 2050) < 150, true);
  await sleep(1300); // the engine finishes both later (the reply that then "appeared" was the replyNow's next round)
  t('old: the engine ran the reply only after the given-up pick', eng.log, ['pick start', 'pick end', 'kestrel start', 'kestrel end']);
}

// 2. After: given up -> aborted -> the engine stops it; the slot waits for that, so the reply's clock starts on a free engine
{
  const eng = fakeEngine({ ms: pickMs(false) }), lines = [];
  const MC = M.createModelCalls({ decide: eng.decide, giveUpMs: 1200, graceMs: 500, onGiveUp: (c, line) => lines.push(line) });
  const pick = MC.decide({ agentId: 'pick', raw: true }).then(() => 'answered', e => e.message);
  await sleep(350);
  const reply = MC.decide({ agentId: 'kestrel', priority: 2, kind: 'reply' }).then(v => v, e => e.message);
  const [p, r] = await Promise.all([pick, reply]);
  t('new: the pick is given up', p, 'the model did not answer in 1 s');
  t('new: kestrel answers', r, 'kestrel answer');
  t('new: the engine stopped the pick, then ran the reply', eng.log, ['pick start', 'pick cancelled', 'kestrel start', 'kestrel end']);
  const cs = MC.calls();
  t('timeline: two calls', cs.map(c => [c.agentId, c.kind, c.prio]), [['pick', 'raw', 0], ['kestrel', 'reply', 2]]);
  t('timeline: outcomes', cs.map(c => c.outcome), ['gave up (cancelled in the engine)', 'done']);
  t('timeline: kestrel queued behind the running pick', /^pick \(raw, running/.test(cs[1].ahead[0] || ''), true);
  t('timeline: kestrel started only once the engine let go of the pick', cs[1].startedAt >= cs[0].engineDoneAt, true);
  t('give-up line names the call and what was ahead', /^gave up on pick's raw call after 1\.2 s .*nothing was ahead of it when queued/.test(lines[0] || ''), true);
}

// 3. A call given up while queued in the engine behind another is skipped there, never run
{
  const eng = fakeEngine({ ms: () => 100 });
  const MC = M.createModelCalls({ decide: eng.decide, slots: 2, giveUpMs: 60, graceMs: 300 });
  const a = MC.decide({ agentId: 'a' }).catch(e => e.message), b = MC.decide({ agentId: 'b' }).catch(e => e.message);
  await Promise.all([a, b]); await sleep(150);
  t('two slots on a one-at-a-time engine: the waiting one is skipped once given up', eng.log.filter(x => x.startsWith('b')), ['b skipped']);
}

// 4. An engine that never lets go: the queue goes on after the grace period
{
  const decide = () => new Promise(() => {});
  let second = null;
  const MC = M.createModelCalls({ decide: a => a.agentId === 'hang' ? decide() : Promise.resolve('fine'), giveUpMs: 80, graceMs: 120 });
  const h = MC.decide({ agentId: 'hang' }).catch(e => e.message), t0 = Date.now();
  second = await MC.decide({ agentId: 'next' }); const took = Date.now() - t0;
  t('a hung engine: the given-up call errors', await h, 'the model did not answer in 0 s');
  t('... and the next call runs after give-up plus grace', [second, took >= 190 && took < 400], ['fine', true]);
  t('... the hung one is marked kept by the engine', MC.calls()[0].outcome, 'gave up (the engine kept it)');
}

// 5. first token and priorities
{
  const decide = async a => { await sleep(20); a.onToken?.('x'); await sleep(20); return a.agentId; };
  const MC = M.createModelCalls({ decide, giveUpMs: 1000 });
  const order = [];
  const bg = MC.decide({ agentId: 'bg1' }).then(v => order.push(v));
  MC.decide({ agentId: 'bg2' }).then(v => order.push(v));
  MC.decide({ agentId: 'player', priority: 2, onToken: () => {} }).then(v => order.push(v));
  await sleep(250);
  t('the player\'s call goes before queued background calls', order, ['bg1', 'player', 'bg2']);
  const pc = MC.calls().find(c => c.agentId === 'player');
  t('first token recorded', pc.firstTokenAt != null && pc.firstTokenAt >= pc.startedAt, true);
}
console.log(`\n${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
