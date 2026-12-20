// drive.mjs: play the game like a person: look at the screen, use the mouse and the keyboard, nothing else.
// For agent players (tablefolk-qa skill). One command a call; the game runs on between calls, in the box's Chrome.
//   node tools/qa/drive.mjs open keeper-lair --run=first1 [--model=<key>] [--params=mirror=0]   a fresh start
//   node tools/qa/drive.mjs resume keeper-lair --run=first1 [...]   the same world again, going on from its saved progress
//   node tools/qa/drive.mjs look [--run=]             a screenshot (its path is printed), and any page errors since
//   node tools/qa/drive.mjs click 640 360 [--right] [--double]   ·  move 640 360  ·  drag 100 200 300 400
//   node tools/qa/drive.mjs type "dig out the gold"   ·  key Enter  ·  hold w 1200 (ms)  ·  scroll -300 [640 360]  ·  wait 10
//   node tools/qa/drive.mjs note "what confused me"   into the run's log, with the time and the last picture
// Every command but note ends with a screenshot after --settle ms (default 700). work/<run>/log.jsonl keeps it all.
import fs from 'node:fs';
import path from 'node:path';
import { HERE, arg, connect, openWorld, positional, remirror, sleep } from './lib.mjs';
const [cmd, ...a] = positional(), run = String(arg('run', 'play')), DIR = path.join(HERE, 'work', run), LOG = path.join(DIR, 'log.jsonl'); fs.mkdirSync(DIR, { recursive: true });
const lines = () => fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const write = o => fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n');
if (cmd === 'note') { write({ cmd, text: a.join(' '), shot: lines().filter(l => l.shot).at(-1)?.shot }); console.log('noted'); process.exit(0); }
const { page, close } = await connect({ width: 1280, height: 720 }), n = a.map(Number);
try {
  if (cmd === 'open' || cmd === 'resume') {
    if (cmd === 'open') fs.rmSync(LOG, { force: true });
    const problems = await openWorld(page, a[0] || 'keeper-lair', { model: String(arg('model', 'none')), params: String(arg('params', '')), timeout: 240000, fresh: cmd === 'open' });
    await page.evaluate(() => { window.__qaErr = []; addEventListener('error', e => __qaErr.push('error: ' + e.message + ((e.error?.stack || '').split('\n')[1] || ''))); addEventListener('unhandledrejection', e => __qaErr.push('rejection: ' + (e.reason?.message || e.reason))); const ce = console.error; console.error = (...x) => { __qaErr.push('console: ' + x.map(String).join(' ').slice(0, 300)); ce(...x); }; });
    write({ cmd: 'problems', problems });
  } else if (cmd === 'click') await page.mouse.click(n[0], n[1], { button: arg('right') ? 'right' : 'left', clickCount: arg('double') ? 2 : 1, delay: 60 });
  else if (cmd === 'move') await page.mouse.move(n[0], n[1], { steps: 8 });
  else if (cmd === 'drag') { await page.mouse.move(n[0], n[1]); await page.mouse.down(); await page.mouse.move(n[2], n[3], { steps: 20 }); await sleep(80); await page.mouse.up(); }
  else if (cmd === 'type') await page.keyboard.type(a.join(' '), { delay: 25 });
  else if (cmd === 'key') await page.keyboard.press(a[0]);
  else if (cmd === 'hold') { await page.keyboard.down(a[0]); await sleep(n[1] || 500); await page.keyboard.up(a[0]); }
  else if (cmd === 'scroll') { await page.mouse.move(n[1] || 640, n[2] || 360); await page.mouse.wheel(0, n[0]); }   // (each command is a new connection: the pointer would be at 0,0)
  else if (cmd === 'wait') await sleep(Math.min(60, n[0] || 5) * 1000);
  else if (cmd !== 'look') throw new Error('unknown command: ' + cmd);
  if (cmd !== 'open' && cmd !== 'resume') await remirror(page, 8000).catch(() => {});   // the page may have reloaded itself since the last command
  await sleep(+arg('settle', 700));
  const shot = path.join(DIR, `${String(lines().filter(l => l.shot).length + 1).padStart(4, '0')}.jpg`); await page.screenshot({ path: shot, type: 'jpeg', quality: 82 });
  const st = await page.evaluate(() => ({ errors: (window.__qaErr || []).splice(0), qa: !!window.__qaErr, gpu: !!state.scene?.getEngine()._device })).catch(e => ({ errors: [e.message] }));
  if (st.qa === false) st.errors.push('THE PAGE RELOADED since it was opened');
  write({ cmd, args: a, shot: path.basename(shot), errors: st.errors.length ? st.errors : undefined });
  console.log(shot); if (st.errors.length) console.log('page errors:', st.errors.join('\n  '));
} catch (e) { write({ cmd, args: a, failed: e.message }); console.log('FAILED', e.message); process.exitCode = 1; }
await close();
