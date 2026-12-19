// start-failures-test.mjs: what a player sees when the graphics or the AI engine hang at start, each failure faked.
//   OUT=<folder for pictures> CDP_PORT=9231 [ONLY=hang,nogl,worker,recover,lost,lostonce,lostdep,lostearly,nocdn,none,real,kinds] node tools/browser-test/start-failures-test.mjs
import { chromium } from 'playwright-core';
const B='http://localhost:8000', O=process.env.OUT, b=await chromium.connectOverCDP('http://localhost:'+process.env.CDP_PORT);
const only=process.env.ONLY?.split(',');
const t=(n,f)=>(!only||only.includes(n))?f():null;
async function run(name,{init,route,params='',wait,model='none'}){
  const ctx=await b.newContext({viewport:{width:1280,height:720}}); const p=await ctx.newPage(); const logs=[];
  p.on('console',m=>{const s=m.text(); if(/litert|brain\]|createEngine|WebG/i.test(s)) logs.push(s.slice(0,180));}); p.on('pageerror',e=>logs.push('PAGEERR '+e.message.slice(0,160)));
  if(init) await p.addInitScript(init); if(route) await route(ctx,p);
  const t0=Date.now(); await p.goto(`${B}/app/?scenario=/scenarios/keeper-lair.json&model=${model}&fresh=1${params}`,{waitUntil:'domcontentloaded'}).catch(e=>logs.push(e.message));
  let r=null; while(Date.now()-t0<wait*1000){ r=await p.evaluate(()=>{const s=document.getElementById('compatibilityScreen'); return {cards:s&&!s.hidden?s.innerText.slice(0,600):null, body:document.body.className, brain:document.getElementById('brainStatus')?.textContent, notice:document.getElementById('modelLoadTitle')?.closest('.hidden')?null:document.getElementById('modelLoadText')?.textContent, bar:document.getElementById('loadAgainBar')?.innerText||null, consent:!document.getElementById('modelConsent')?.hidden}}).catch(e=>({err:e.message})); if(r.cards||r.bar||/ready|fail/i.test(r.brain||'')&&Date.now()-t0>3000) break;
    if(r.consent){ const y=p.locator('#approveModelDownload'); await y.evaluate(e=>e.click()).catch(()=>{}); }
    await new Promise(s=>setTimeout(s,1000)); }
  console.log('\n## '+name,((Date.now()-t0)/1000).toFixed(0)+'s',JSON.stringify(r),'\n'+logs.slice(-8).join('\n')); await new Promise(s=>setTimeout(s,800));
  await Promise.race([p.screenshot({path:`${O}/sf-${name}.jpg`,type:'jpeg'}),new Promise(s=>setTimeout(s,8000))]); await ctx.close(); }
await t('hang',()=>run('hang',{wait:60,init:()=>{ if(navigator.gpu) GPU.prototype.requestAdapter=()=>new Promise(()=>{}); }}));
await t('nogl',()=>run('nogl',{wait:60,init:()=>{ let n=0; const r=GPU.prototype.requestAdapter; GPU.prototype.requestAdapter=function(...a){ return n++?Promise.resolve(null):r.apply(this,a); }; HTMLCanvasElement.prototype.getContext=function(){return null;}; }}));
await t('worker',()=>run('worker',{wait:120,model:'gemma4-e2b-litert',route:async(c)=>{ await c.route(/litert-worker\.js/,r=>r.fulfill({contentType:'text/javascript',headers:{'cross-origin-embedder-policy':'credentialless','cross-origin-resource-policy':'same-origin','cross-origin-opener-policy':'same-origin'},body:'onconnect=()=>{};onmessage=()=>{};'})); }}));
await t('recover',()=>{let n=0; return run('recover',{wait:120,model:'gemma4-e2b-litert',route:async(c)=>{ await c.route(/litert-worker\.js/,r=>n++?r.continue():r.fulfill({contentType:'text/javascript',headers:{'cross-origin-embedder-policy':'credentialless','cross-origin-resource-policy':'same-origin'},body:'onmessage=()=>{};'})); }});});
// a file that never arrives: the AI part (the world stays, with a bar), the same once, one of its imports once, an early one (a plain page)
const drop=(re,times)=>async c=>{ let n=0; await c.route(re,r=>n++<times?r.abort():r.continue()); };
await t('lost',()=>run('lost',{wait:60,route:drop(/world-integration\.js/,99)}));
await t('lostonce',()=>run('lostonce',{wait:60,route:drop(/world-integration\.js/,1)}));
await t('lostdep',()=>run('lostdep',{wait:60,route:drop(/reply-clean\.js/,1)}));
await t('lostearly',()=>run('lostearly',{wait:60,route:drop(/\/sky\.js/,99)}));
// the outside AI libraries out of reach: the default model must start all the same
await t('nocdn',()=>run('nocdn',{wait:400,model:'gemma4-e2b-litert',route:drop(/esm\.run|web-llm|huggingface\/transformers|@wllama/,9999)}));
// MODELS=a,b: each loads (the library of its kind is fetched when it is chosen)
for(const m of (process.env.MODELS||'').split(',').filter(Boolean)) await t('kinds',()=>run('kind-'+m,{wait:400,model:m}));
await t('none',()=>run('none',{wait:90}));
await t('real',()=>run('real',{wait:400,model:'gemma4-e2b-litert'}));
process.exit(0);
