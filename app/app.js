/* tablefolk.world v14.2 — clear map + click-to-spawn mode */
const canvas = document.getElementById('renderCanvas');
const compassHud=document.createElement('div'); compassHud.id='compassHud'; compassHud.innerHTML='<span class="compass-n">N</span><span>E</span><span>S</span><span>W</span><small>camera facing N</small>'; document.body.appendChild(compassHud);
// Every asset path hangs off the assets base (packs.js: ?assets=, config, or ./assets/).
const ASSET_BASE = window.tablefolkPacks?.base || './assets/';
const ASSET = ASSET_BASE + 'textures/';
const PROP_ASSET = ASSET_BASE + 'models/props/';
const CHAR_ASSET = ASSET_BASE + 'models/characters/kaykit/';
const ANIM_ASSET = ASSET_BASE + 'models/animations/kaykit/';
const TILE_ASSET = ASSET_BASE + 'models/tiles/';
const DETAIL_NORMAL = ASSET_BASE + 'textures/detail_clay_n.png';
const TABLEFOLK_ASSET = ASSET_BASE + 'models/characters/generated/';
// The world is a board of 1x1 tiles standing in the sea. Playable cells are
// |x| <= halfW-1 and |z| <= halfH-1 (cols = 2*halfW-1); scenarios set the size
// ("size": [cols, rows]) through setWorldSize(). ?island=1 brings back the old
// fixed HD island (shelved: 11 x 9 cells, irregular coast).
const LEGACY_ISLAND = new URLSearchParams(location.search).has('island');
const WORLD = { size: 12, half: 6, w: 12, h: 10, halfW: 6, halfH: 5, cols: 11, rows: 9 };
const BOARD_DEFAULT = [23, 17], BOARD_MIN = 5, BOARD_MAX = 63;
function boardDims(cols, rows){
  const fit=(n,d)=>{ n=Math.round(Number(n)||d); n=Math.max(BOARD_MIN,Math.min(BOARD_MAX,n)); return n%2 ? n : n+1; };
  return [fit(cols,BOARD_DEFAULT[0]), fit(rows,BOARD_DEFAULT[1])];
}
function applyWorldDims(cols, rows){
  Object.assign(WORLD,{ cols, rows, halfW:(cols+1)/2, halfH:(rows+1)/2, w:cols+1, h:rows+1 });
  WORLD.size=Math.max(WORLD.w,WORLD.h); WORLD.half=WORLD.size/2;
}
if(!LEGACY_ISLAND) applyWorldDims(...BOARD_DEFAULT);
const COMMANDS = ['say','walk','face','look','touch','push','pull','carry','drop','throw','dig','build','repair','panic','emote','note','spell.push','spell.spark','spell.fireball','spell.firebreath','spell.lightning','spawn','goal','give_quest','give','sell','inventory','whisper','attack','wield','workflow','remember','feel','eat','use','put','take','close'];
// mind.js: every talking character has these, unless the scenario says "mind": false
// (feel() is there for scenarios that allow it: by default it used up turns
// that should have been speech). use/put/take (uses.js): things with an
// obvious use; the prompt names them only with such a thing close by.
const MIND_COMMANDS = ['goal','remember','eat','drink','use','put','take','close'];
const state = {
  scene:null, engine:null, camera:null, shadow:null, materials:{}, characters:[], selected:null, target:null,
  // null, never undefined, in a world with no avatar ("player": {"avatar": false}): many checks compare x===state.playerAvatar
  playerAvatar:null,
  blocks:[], props:[], tiles:[], bubbles:[], badges:[], meta:new WeakMap(), held:new Map(), allowed:new Set(['walk','face']), zoomFocus:null, animSources:null,
  turn:{index:0, phase:'ready', command:null, resolveMs:200, lastEndedAt:0, mode:true}, globalHistory:[], nextAgentId:null,
  brainConfigs:new Map(), player:{gold:100,items:[]}, saveKey:'tablefolkState', nextSpawnId:1, spawnMode:{enabled:false, type:'critter'}
};
// Engine chatter (the model's turns, prompts, errors) is toasted only in dev
// mode; players see what happens in the world.
const ENGINE_LINE=/\b(LLM|brain|prompt|history|sending \d+ messages|grammar|decide|raw output|engine|workflow step|turn \d+|tokens?)\b/i;
// Players see what the characters say and do in bubbles and the messages
// pane: a toast for each of it (a whole look() description, every step) only
// buried the screen. Toasts stay for what concerns the player.
function npcLineNotForPlayer(s){
  const ids=(state.characters||[]).map(c=>c.id); if(!ids.length) return false;
  const t=String(s), who=ids.find(id=>t.startsWith(id+':')||t.startsWith(id+' ')); if(!who) return false;
  if(/^\S+ (looks around|sees\b)/.test(t)) return true;
  const me=(document.getElementById('chatName')?.value||'').trim();
  return !(me && t.toLowerCase().includes(me.toLowerCase()));
}
// The player's log: a character turning to face somewhere stays out (the
// dev log keeps it: ?dev=1, the console); the same action line again
// ("thistle stirs the cauldron") becomes one line with a count (x8).
function log(s){ try{ const t=(window.tablefolkLogTail||=[]); t.push(new Date().toTimeString().slice(0,8)+' '+s); if(t.length>400) t.splice(0,t.length-400); }catch{} if(/^[\w-]+: facing \w+$|sending \d+ messages to LLM| brain -> |^v\d+\.\d+ loaded|raw call after|^\[threat\]/.test(s) && !window.TABLEFOLK_DEV){ console.debug('[log]',s); return; } try{ window.tablefolkPlay?.remember(s); }catch{} const box=document.getElementById('log'); const am=/^([\w-]+): \1 /.test(s), same=am && [...box.children].slice(0,5).find(d=>d.dataset.base===s); if(same){ const n=(+same.dataset.n||1)+1; same.dataset.n=n; same.textContent=s+' (x'+n+')'; box.prepend(same); return; } const div=document.createElement('div'); div.className='logline'; div.textContent=s; div.dataset.base=s; box.prepend(div); while(box.children.length>10) box.lastChild.remove(); try{ const muted=(window._tablefolkLogToastMuteUntil&&performance.now()<window._tablefolkLogToastMuteUntil)||s.startsWith('selected ')||(!window.TABLEFOLK_DEV && (ENGINE_LINE.test(s)||npcLineNotForPlayer(s))); if(!muted) window.tablefolkToast?.(s.length>180?s.slice(0,177)+'…':s,{type:'info'}); }catch{} }
function pickRandom(a){ return a[Math.floor(Math.random()*a.length)] }
function clamp(v,a,b){ return Math.max(a,Math.min(b,v)); }
// Dev escape hatch: ?norender=1 skips the render loop entirely (animate() and
// scene.render() both no-op) so only the UI widgets stay live. Used to isolate
// whether heavy 3D draw work is contributing to perceived LLM response latency.
const TABLEFOLK_FORCE_NO_RENDER = new URLSearchParams(location.search).has('norender');
// ?fps=N caps the frame rate for this page (headless tests that render the
// scene but should leave the GPU to the model).
const TABLEFOLK_FPS_CAP = Math.max(0, +new URLSearchParams(location.search).get('fps') || 0);
// Compact top-of-screen graphics badge (visible even if the 3D canvas is black/white) with 1-click Ultra-Low WebGL2 switch.
let _gfxBadgeState = { label: 'Starting…', isUltra: false, errText: '' };
function setGfxBadge(label, isUltra, errText = ''){
  const isCpu2D = !!window.TABLEFOLK_GFX?.cpu2d;
  const isRetro = !isCpu2D && (isUltra || !!window.TABLEFOLK_GFX?.ultralow);
  const activeKey = isCpu2D ? 'cpu2d' : isRetro ? 'retro3d' : 'webgpu';
  _gfxBadgeState = { label, isUltra, errText };
  // players see it only when something is wrong or a fallback runs: it lay over the top bar (QA, 2026-12-18). ?gfxbadge=1 or developer mode: always
  document.body.classList.toggle('gfx-fine', activeKey==='webgpu' && !errText && !/starting|lost/i.test(label) && !new URLSearchParams(location.search).has('gfxbadge'));
  let b=document.getElementById('tfGfxBadge');
  if(!b){
    b=document.createElement('div'); b.id='tfGfxBadge';
    b.style.cssText='position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:99990;background:rgba(25,22,18,.88);color:#ede6d9;border:1px solid rgba(217,174,111,.42);border-radius:999px;padding:3px 9px;display:inline-flex;gap:6px;align-items:center;font:12px/1.2 system-ui,sans-serif;backdrop-filter:blur(4px);pointer-events:auto';
    document.body.appendChild(b);
  }
  const baseBtn='border-radius:999px;padding:2px 8px;font:600 11px/1.2 system-ui,sans-serif;cursor:pointer;white-space:nowrap;border:1px solid transparent';
  const activeBtn=`${baseBtn};background:#d9ae6f;color:#191612;border-color:#d9ae6f;cursor:default`;
  const idleBtn=`${baseBtn};background:rgba(255,255,255,.06);color:#d6cdbe;border-color:rgba(255,255,255,.16)`;
  const seg=[
    ['webgpu','WebGPU'],
    ['retro3d','Retro 3D'],
    ['cpu2d','2D Tiles'],
  ].map(([k,t])=>`<button type="button" data-act="${k}" aria-pressed="${k===activeKey}" style="${k===activeKey?activeBtn:idleBtn}">${t}</button>`).join('');
  b.innerHTML=`<span style="display:inline-flex;gap:3px;align-items:center">${seg}</span><span id="tfGfxDiag" style="opacity:.72;font-size:11px;white-space:nowrap">${errText?`<b style="color:#e08a66">${String(errText).slice(0,70)}</b>`:''}</span>`;
  b.querySelector('[data-act="cpu2d"]')?.addEventListener('click',()=>{
    if(activeKey==='cpu2d') return;
    try{
      sessionStorage.setItem('tablefolk_cpu2d','1'); sessionStorage.removeItem('tablefolk_ultralow_fallback');
      const g=JSON.parse(localStorage.getItem('tablefolkGfxSettings')||'{}'); g.quality='cpu2d'; g.lite=true; localStorage.setItem('tablefolkGfxSettings',JSON.stringify(g));
      const u=new URL(location.href); u.searchParams.set('gfx','2d'); location.href=u.href;
    }catch{ location.reload(); }
  });
  b.querySelector('[data-act="retro3d"]')?.addEventListener('click',()=>{
    if(activeKey==='retro3d') return;
    try{
      sessionStorage.setItem('tablefolk_ultralow_fallback','1'); sessionStorage.removeItem('tablefolk_cpu2d');
      const g=JSON.parse(localStorage.getItem('tablefolkGfxSettings')||'{}'); g.quality='ultralow'; g.lite=true; localStorage.setItem('tablefolkGfxSettings',JSON.stringify(g));
      const u=new URL(location.href); u.searchParams.set('gfx','ultralow'); location.href=u.href;
    }catch{ location.reload(); }
  });
  b.querySelector('[data-act="webgpu"]')?.addEventListener('click',()=>{
    if(activeKey==='webgpu') return;
    try{
      sessionStorage.removeItem('tablefolk_ultralow_fallback'); sessionStorage.removeItem('tablefolk_cpu2d'); sessionStorage.removeItem('tablefolk_oom_reloaded');
      const g=JSON.parse(localStorage.getItem('tablefolkGfxSettings')||'{}'); if(g.quality==='ultralow'||g.quality==='cpu2d'){ g.quality='light'; g.lite=true; localStorage.setItem('tablefolkGfxSettings',JSON.stringify(g)); }
      const u=new URL(location.href); u.searchParams.delete('gfx'); location.href=u.href;
    }catch{ location.reload(); }
  });
}
setInterval(()=>{
  const diag=document.getElementById('tfGfxDiag'); if(!diag) return;
  const eng=state.engine, gl=eng?._gl;
  const parts=[`${window.TABLEFOLK_FRAMES||0}f`, `${canvas.width}x${canvas.height}`];
  const lv=window.tablefolkLiveVRAM;
  if(lv && lv.freeGB!=null) parts.push((lv.capped?'≥':'~')+lv.freeGB.toFixed(2)+'GB free');
  if(gl){
    if(gl.isContextLost?.()) parts.push('CTX_LOST');
    else {
      const err=gl.getError?.();
      if(err && err!==0){ const names={1280:'INVALID_ENUM',1281:'INVALID_VALUE',1282:'INVALID_OP',1285:'OUT_OF_MEMORY',1286:'INVALID_FB'}; parts.push('GL:'+(names[err]||err)); }
    }
  }
  if(window._tfLastRenderErr) parts.push('ERR:'+String(window._tfLastRenderErr).slice(0,40));
  diag.textContent=parts.join(' · ');
},2000);
function showGfxRecoveryBanner(reason){
  setGfxBadge('GPU lost',false,reason);
  if(document.getElementById('tfGfxBanner')) return;
  const bar=document.createElement('div'); bar.id='tfGfxBanner';
  bar.style.cssText='position:fixed;top:42px;left:50%;transform:translateX(-50%);z-index:99999;background:#24201b;color:#ede6d9;border:1px solid #d9ae6f;border-radius:12px;padding:10px 14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;box-shadow:0 8px 28px rgba(0,0,0,.5);font:14px/1.4 system-ui,sans-serif;max-width:min(640px,92vw)';
  bar.innerHTML=`<span>${reason}</span><button type="button" data-act="retro" style="background:#d9ae6f;color:#191612;border:0;border-radius:8px;padding:6px 11px;font-weight:700;cursor:pointer;white-space:nowrap">Reload in Retro 3D</button><button type="button" data-act="cpu2d" style="background:rgba(255,255,255,.12);color:#ede6d9;border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:6px 11px;font-weight:600;cursor:pointer;white-space:nowrap">2D Tiles (0 GPU)</button>`;
  bar.querySelector('[data-act="retro"]').onclick=()=>{ try{ sessionStorage.setItem('tablefolk_ultralow_fallback','1'); sessionStorage.removeItem('tablefolk_cpu2d'); }catch{} location.reload(); };
  bar.querySelector('[data-act="cpu2d"]').onclick=()=>{ try{ sessionStorage.setItem('tablefolk_cpu2d','1'); sessionStorage.removeItem('tablefolk_ultralow_fallback'); }catch{} location.reload(); };
  document.body.appendChild(bar);
}
let _tfFallbackReloading = false;
// The world is gone from the screen until the page has opened again: say so, hold the game still (tablefolkGraphicsLost, and
// the event for whatever keeps its own time), and reload as soon as the card gives out a device that lives.
async function openAgain(){
  window.tablefolkGraphicsLost=true; try{ window.dispatchEvent(new CustomEvent('tablefolk-graphics-lost')); }catch{}
  const c=document.createElement('div'); c.id='tfGfxAgain'; c.setAttribute('role','status');
  c.style.cssText='position:fixed;inset:0;z-index:99998;display:grid;place-items:center;background:rgba(15,12,10,.94);color:#ede6d9;font:17px/1.5 system-ui,sans-serif;text-align:center;padding:24px';
  c.innerHTML='<div><b>The browser\'s graphics stopped for a moment.</b><br>The world opens again by itself, where it was last saved.</div>'; document.body.appendChild(c);
  // Babylon would build every texture and pipeline again in this page, which is about to go (7 s of a busy page)
  if(state.engine) state.engine._restoreEngineAfterContextLost=()=>{};
  try{ state.engine?.stopRenderLoop(); }catch{}   // the games keep most of their time by the frames
  // and what still runs by timers behind this curtain (a scene, a line, the end of an evening) is not kept: the player did not see it
  try{ const set=Storage.prototype.setItem; Storage.prototype.setItem=function(k,v){ if(this!==localStorage) return set.call(this,k,v); }; Storage.prototype.removeItem=function(){}; }catch{}
  const nap=ms=>new Promise(r=>setTimeout(r,ms)), t0=performance.now(); let calm=0;
  while(calm<2 && performance.now()-t0<7000){
    await nap(500);
    const d=await Promise.race([(async()=>{ const a=await navigator.gpu.requestAdapter(); return a?await a.requestDevice():null; })().catch(()=>null), nap(2500)]);
    const ok=!!d && await Promise.race([d.lost.then(()=>false), d.queue.onSubmittedWorkDone().then(()=>nap(300)).then(()=>true,()=>false)]);
    try{ d?.destroy(); }catch{} calm=ok?calm+1:0; console.warn('[WebGPU] the card', ok?'answers':d?'loses the device again':'gives no device', 'after', Math.round(performance.now()-t0), 'ms');
  }
  location.reload();
}
function triggerRetroFallback(why){
  if(_tfFallbackReloading) return;
  let already=false; try{ already=sessionStorage.getItem('tablefolk_oom_reloaded')==='1'; }catch{}
  // The browser's graphics process can crash with plenty of memory free (seen 13 minutes into a game, 2 of 12 GB used):
  // after a minute of good running the world opens in WebGPU again. A page opened again at once can lose the new device
  // too, seconds later, in the same crash (tools/qa/gpu-loss.mjs, the third crash of one Chrome): so first wait until the
  // card answers, and one more loss is forgiven. Five minutes of good running and the count starts over.
  const ran=performance.now(); let tries=9; try{ tries=+sessionStorage.getItem('tablefolk_webgpu_retried')||0; }catch{}
  if(ran>300000) tries=Math.min(tries,0);
  if(!already && tries<2 && (tries || ran>60000) && /lost|destroyed|unknown/i.test(String(why)) && !/memory/i.test(String(why))){
    try{ sessionStorage.setItem('tablefolk_webgpu_retried',String(tries+1)); _tfFallbackReloading=true; }catch{}
    if(_tfFallbackReloading){ console.warn('[WebGPU] lost after', Math.round(ran/1000), 's: opening it again:', why); openAgain(); return; }
  }
  window._tfWebGPUFailedReason=why;
  recordGfxChoice('WebGPU OOM/lost', why, why);
  if(!already){
    _tfFallbackReloading=true;
    try{ sessionStorage.setItem('tablefolk_ultralow_fallback','1'); sessionStorage.setItem('tablefolk_oom_reloaded','1'); sessionStorage.setItem('tablefolk_fallback_why',`${why} (${Math.round(performance.now()/1000)} s after opening)`); }catch{}
    console.warn('[WebGPU] auto-switching to Retro 3D (WebGL2):', why);
    location.reload();
    return;
  }
  showGfxRecoveryBanner(`WebGPU out of memory (${why}). Switch to Retro 3D or 2D Tiles?`);
}
function computeAutoGfx(liveFreeGB = null, webgpuFailedReason = ''){
  if(!navigator.gpu) return { mode: 'Retro 3D (WebGL2)', why: 'WebGPU is not available in this browser' };
  if(webgpuFailedReason) return { mode: 'Retro 3D (WebGL2)', why: `WebGPU failed (${webgpuFailedReason})` };
  if(liveFreeGB != null){
    if(liveFreeGB < 0.35) return { mode: '2D Tiles (0 GPU)', why: `only ~${liveFreeGB.toFixed(2)} GB VRAM free (below 0.35 GB needed for 3D)` };
    if(liveFreeGB < 0.75) return { mode: 'Retro 3D (WebGL2)', why: `only ~${liveFreeGB.toFixed(2)} GB VRAM free (tight for WebGPU)` };
    return { mode: 'WebGPU (light)', why: `${liveFreeGB >= 2 ? '≥ 2.0' : '~' + liveFreeGB.toFixed(2)} GB VRAM free` };
  }
  return { mode: 'WebGPU (light)', why: 'WebGPU available (default light quality)' };
}
function recordGfxChoice(mode, why, webgpuFailedReason = ''){
  window.tablefolkGfxMode=mode;
  const auto=computeAutoGfx(window.tablefolkLiveVRAM?.freeGB ?? null, webgpuFailedReason);
  window.tablefolkGfxAuto=auto;
  const fullWhy = (why && !/auto-detect would pick/.test(why))
    ? `${why} · auto-detect would pick: ${auto.mode} (${auto.why})`
    : (why || `auto-detect: ${auto.mode} (${auto.why})`);
  window.tablefolkGfxWhy=fullWhy;
  try{ window.tablefolkDiag?.note?.('graphics', `${mode}: ${fullWhy}`); }catch{}
}
// Safely probe live available GPU VRAM (accounts for external processes like Strata)
async function measureLiveFreeVRAM(eng){
  if(!eng || eng._isCpu2D) return null;
  const t0=performance.now();
  const CHUNK_MB=64, MAX_CHUNKS=32; // up to 2.0 GB
  const CHUNK_BYTES=CHUNK_MB*1024*1024;
  let okChunks=0, hitLimit=false, limitWhy='reached 2.0 GB probe cap';
  if(eng._device){
    const dev=eng._device, bufs=[];
    const probeData=new Uint32Array(1024); // 4 KB touch per chunk
    // A slow chunk means spilling only when the card is otherwise quick: on a first visit (no shader cache)
    // the queue waits seconds for pipelines to compile, and one 2.6 s chunk read as "0.06 GB free" on an empty
    // 12 GB card and dropped the game to Retro 3D (2026-12-18). So: wait for a quiet queue first, and believe
    // slowness after three slow chunks in a row with an empty submit still quick.
    const quiet=async()=>{ const q=performance.now(); dev.queue.submit([]); await dev.queue.onSubmittedWorkDone(); return performance.now()-q; };
    let slowRun=0;
    try{
      for(let calm=0;calm<3 && performance.now()-t0<15000;){ if(await quiet()<60) calm++; else calm=0; await new Promise(r=>setTimeout(r,100)); }
      for(let i=0;i<MAX_CHUNKS;i++){
        const ts=performance.now();
        dev.pushErrorScope('out-of-memory');
        const b=dev.createBuffer({size:CHUNK_BYTES,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
        dev.queue.writeBuffer(b,0,probeData);
        const err=await dev.popErrorScope();
        if(err){ try{ b.destroy(); }catch{} hitLimit=true; limitWhy='out-of-memory'; break; }
        await dev.queue.onSubmittedWorkDone();
        const dt=performance.now()-ts;
        bufs.push(b); okChunks++;
        if(dt<=220) slowRun=0;
        else if(await quiet()<60 && ++slowRun>=3){ okChunks-=slowRun-1; hitLimit=true; limitWhy=`slow commits (${Math.round(dt)} ms, VRAM spilling)`; break; }
      }
    }catch(e){ hitLimit=true; limitWhy=e?.message||'probe stopped'; }
    finally{ for(const b of bufs){ try{ b.destroy(); }catch{} } }
  } else if(eng._gl){
    const gl=eng._gl, texs=[];
    const patch=new Uint8Array(16*16*4);
    try{
      while(gl.getError()!==0){}
      for(let i=0;i<MAX_CHUNKS;i++){
        const ts=performance.now();
        const t=gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D,t);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,4096,4096,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        const e1=gl.getError();
        if(e1){ try{ gl.deleteTexture(t); }catch{} hitLimit=true; limitWhy=e1===gl.OUT_OF_MEMORY?'OUT_OF_MEMORY':('GL error '+e1); break; }
        gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,16,16,gl.RGBA,gl.UNSIGNED_BYTE,patch);
        gl.finish();
        const e2=gl.getError();
        if(e2){ try{ gl.deleteTexture(t); }catch{} hitLimit=true; limitWhy=e2===gl.OUT_OF_MEMORY?'OUT_OF_MEMORY':('GL error '+e2); break; }
        const dt=performance.now()-ts;
        texs.push(t); okChunks++;
        if(dt>220){ hitLimit=true; limitWhy=`slow commit (${Math.round(dt)} ms, VRAM spilling)`; break; }
      }
      gl.bindTexture(gl.TEXTURE_2D,null);
    }catch(e){ hitLimit=true; limitWhy=e?.message||'probe stopped'; }
    finally{ for(const t of texs){ try{ gl.deleteTexture(t); }catch{} } }
  } else return null;
  const freeGB=+(okChunks*CHUNK_MB/1024).toFixed(2);
  const capped=!hitLimit && okChunks>=MAX_CHUNKS;
  const ms=Math.round(performance.now()-t0);
  const method=eng._device?'WebGPU':'WebGL2';
  const res={freeGB,capped,method,why:limitWhy,ms,at:Date.now()};
  window.tablefolkLiveVRAM=res;
  const auto=computeAutoGfx(freeGB, window._tfWebGPUFailedReason||'');
  window.tablefolkGfxAuto=auto;
  const baseWhy=(window.TABLEFOLK_GFX?.why || 'selected');
  window.tablefolkGfxWhy=`${baseWhy} · auto-detect would pick: ${auto.mode} (${auto.why})`;
  try{
    window.tablefolkDiag?.note?.('vram', `live free VRAM measured on ${method}: ${capped?'≥ ':''}${freeGB.toFixed(2)} GB (${limitWhy}, ${ms} ms) — auto-detect would pick ${auto.mode} (${auto.why})`);
    window.tablefolkDiag?.render?.();
  }catch{}
  // If WebGPU is active and live free VRAM is critically low (< 0.25 GB) and user didn't explicitly force ?gfx=, proactively switch to Retro 3D before Vulkan OOMs
  const forcedGfx=new URLSearchParams(location.search).get('gfx');
  if(eng._device && !capped && freeGB < 0.25 && !['light','medium','high'].includes(forcedGfx)){
    triggerRetroFallback(`only ${freeGB.toFixed(2)} GB free VRAM on WebGPU`);
  }
  return res;
}
function makeWebGLEngine(ultralow, reason, webgpuErr = ''){
  const eng=new BABYLON.Engine(canvas,!ultralow,{preserveDrawingBuffer:!ultralow,stencil:!ultralow,antialias:!ultralow,powerPreference:ultralow?'low-power':'default',failIfMajorPerformanceCaveat:false},!ultralow);
  if(ultralow){
    eng.setHardwareScalingLevel(2);
    canvas.style.imageRendering='pixelated';
    if(window.TABLEFOLK_GFX){ Object.assign(window.TABLEFOLK_GFX,{quality:'ultralow',ultralow:true,lite:true,keyShadowEnabled:false,campfireShadowEnabled:false,seaWaveEnabled:false,seaFoamEnabled:false}); }
  }
  let gpuTag='';
  try{ const info=eng.getGlInfo?.(); if(info?.renderer) gpuTag=' · '+String(info.renderer).replace(/ANGLE \((?:[^,]+,\s*)?([^,(]+).*/,'$1').slice(0,26); }catch{}
  const modeLabel=ultralow?'Retro 3D (WebGL2)':'WebGL2 · '+(window.TABLEFOLK_GFX?.quality||'light');
  if(webgpuErr) window._tfWebGPUFailedReason=webgpuErr;
  recordGfxChoice(modeLabel, reason || window.TABLEFOLK_GFX?.why || 'WebGL2 selected', webgpuErr);
  setGfxBadge((ultralow?'Retro 3D · WebGL2':'WebGL2 · '+(window.TABLEFOLK_GFX?.quality||'light'))+gpuTag,ultralow);
  canvas.addEventListener('webglcontextlost',e=>{ e.preventDefault(); recordGfxChoice('GPU lost', 'WebGL2 context lost (GPU memory full)'); showGfxRecoveryBanner('Graphics context lost (GPU memory may be full).'); },false);
  setTimeout(()=>{ measureLiveFreeVRAM(eng).catch(()=>{}); },1500);
  return eng;
}
function makeCpu2DEngine(){
  const eng=new BABYLON.NullEngine({renderWidth:Math.max(320,innerWidth),renderHeight:Math.max(240,innerHeight),textureSize:64,deterministicLockstep:false});
  eng._isCpu2D=true;
  eng.getRenderingCanvas=()=>canvas;
  eng.getRenderingCanvasClientRect=()=>canvas.getBoundingClientRect();
  eng.setHardwareScalingLevel=()=>{};
  eng.resize=()=>{ window.tablefolkCpu2D?.resize?.(); };
  window.tablefolkCpu2D?.init?.(canvas);
  recordGfxChoice('2D Tiles (0 GPU)', window.TABLEFOLK_GFX?.why || '2D Tiles CPU mode selected (0 GPU memory)');
  setGfxBadge('2D Tiles · 0 GPU',true);
  return eng;
}
async function createEngine(){
  if(window.TABLEFOLK_GFX?.cpu2d){
    console.info('createEngine: 2D Tiles mode (NullEngine, 0 GPU)');
    const eng=makeCpu2DEngine();
    setTimeout(()=>window.tablefolkToast?.('2D Tiles mode active (0 GPU memory). Click ground to walk, characters to select.',{duration:6000}),1000);
    return eng;
  }
  const forceWebGL=window.TABLEFOLK_FORCE_WEBGL || new URLSearchParams(location.search).has('webgl');
  const wantUltra=!!window.TABLEFOLK_GFX?.ultralow;
  if(wantUltra || forceWebGL || !navigator.gpu){
    const why=!navigator.gpu ? 'WebGPU is not available in this browser — fell back to Retro 3D (WebGL2)'
      : forceWebGL ? 'forced by ?webgl in the URL'
      : (window.TABLEFOLK_GFX?.why || 'Retro 3D (WebGL2) selected');
    if(wantUltra) console.info('createEngine: Retro 3D mode (WebGL2, low VRAM)');
    else console.warn('createEngine: using WebGL2 fallback');
    const eng=makeWebGLEngine(wantUltra || !navigator.gpu, why);
    if(wantUltra) setTimeout(()=>window.tablefolkToast?.('Retro 3D mode active (WebGL2, low GPU memory). Change in Settings → Graphics.',{duration:6000}),1200);
    return eng;
  }
  const tStart=performance.now();
  setGfxBadge('WebGPU · starting…',false);
  try{
    const engine=new BABYLON.WebGPUEngine(canvas,{antialias:true,adaptToDeviceRatio:!window.TABLEFOLK_GFX?.lite,deviceDescriptor:{requiredFeatures:['texture-compression-bc','texture-compression-etc2','texture-compression-astc']}});
    await Promise.race([engine.initAsync(), new Promise((_,rej)=>setTimeout(()=>rej(new Error('WebGPU init timed out')),16000))]);
    const q=window.TABLEFOLK_GFX?.quality||'light';
    recordGfxChoice(`WebGPU (${q})`, window.TABLEFOLK_GFX?.why || 'WebGPU initialized normally');
    setGfxBadge('WebGPU · '+q,false);
    setTimeout(()=>{ measureLiveFreeVRAM(engine).catch(()=>{}); },1500);
    // Catch WebGPU out-of-memory texture/buffer errors (e.g. VK_ERROR_OUT_OF_DEVICE_MEMORY) immediately before the screen goes white
    engine._device?.addEventListener?.('uncapturederror', ev => {
      const err=ev?.error, msg=err?.message || String(err || '');
      if((typeof GPUOutOfMemoryError !== 'undefined' && err instanceof GPUOutOfMemoryError) || /OUT_OF_DEVICE_MEMORY|out of memory|vkAllocateMemory/i.test(msg)){
        console.warn('[WebGPU] uncaptured OOM error:', msg);
        triggerRetroFallback('WebGPU out of device memory');
      }
    });
    // Watch for WebGPU device loss at any time (not just first 15s) and Babylon context loss
    engine._device?.lost?.then(info=>{
      if(info?.reason==='destroyed') return;
      console.warn('[WebGPU] device lost:',info);
      triggerRetroFallback(info?.reason || info?.message || 'GPU memory full');
    });
    engine.onContextLostObservable?.add?.(()=>{
      console.warn('[WebGPU] Babylon context lost');
      triggerRetroFallback('WebGPU context lost');
    });
    return engine;
  } catch(e){
    console.warn('createEngine: WebGPU failed, falling back to Retro 3D (WebGL2):',e);
    const errMsg=e?.message || String(e);
    const eng=makeWebGLEngine(true, `WebGPU failed (${errMsg}) — fell back to Retro 3D (WebGL2)`, errMsg);
    setTimeout(()=>window.tablefolkToast?.('GPU memory is tight (WebGPU unavailable) — switched to Retro 3D (WebGL2) mode.',{duration:7000}),1200);
    return eng;
  }
}
function mat(scene,name,texture,opts={}){
  const m=new BABYLON.PBRMaterial(name,scene);
  const tx=new BABYLON.Texture(ASSET+texture,scene,true,false,BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  tx.wrapU=BABYLON.Texture.WRAP_ADDRESSMODE; tx.wrapV=BABYLON.Texture.WRAP_ADDRESSMODE;
  tx.anisotropicFilteringLevel=8; tx.uScale=opts.uScale||1; tx.vScale=opts.vScale||1;
  m.albedoTexture=tx;
  m.metallic=0; m.roughness=opts.roughness??.88;
  m.environmentIntensity=.55; m.specularIntensity=opts.specularIntensity??.5;
  if(opts.diffuse) m.albedoColor=opts.diffuse;
  if(opts.emissive) m.emissiveColor=opts.emissive;
  if(opts.alpha!==undefined){ m.alpha=opts.alpha; tx.hasAlpha=true; }
  return applyClayLook(m,scene,{detail:opts.detail??.11});
}
// The shared "painted clay diorama" look lives in look.js (window.TABLEFOLK_LOOK)
// so app.js and app/tilepreview.html cannot drift. See that file for the
// measured reasons behind each value.
const LOOK = () => window.TABLEFOLK_LOOK;
function applyClayLook(m,scene,opts){ return LOOK()?.applyClayLook(m,scene,opts) ?? m; }
function applyClayLookToMeshes(meshes,scene,opts){ LOOK()?.applyClayLookToMeshes(meshes,scene,opts); }

function colorMat(scene,name,color,emissive=null){ const m=new BABYLON.PBRMaterial(name,scene); m.albedoColor=color; m.metallic=0; m.roughness=.90; m.environmentIntensity=.55; m.specularIntensity=.5; if(emissive) m.emissiveColor=emissive; return applyClayLook(m,scene,{detail:.11}); }

function makeWaterMaterial(scene){
  const m=mat(scene,'water_soft','water_painterly.png',{uScale:4.5,vScale:4.5,alpha:.72,roughness:.24,detail:0,emissive:new BABYLON.Color3(.006,.022,.028)});
  // Water is deliberately not clay: retain a broad environment highlight and
  // avoid the shared detail normal used by opaque props.
  m.environmentIntensity=.78; m.specularIntensity=.72; m.backFaceCulling=false;
  return m;
}
function setOrthoZoom(camera,halfWidth){
  const aspect=state.engine.getRenderWidth()/Math.max(1,state.engine.getRenderHeight());
  camera.orthoLeft=-halfWidth; camera.orthoRight=halfWidth; camera.orthoTop=halfWidth/aspect; camera.orthoBottom=-halfWidth/aspect;
  camera.metadata ||= {}; camera.metadata.orthoHalfWidth=halfWidth;
}
// Dressing the world (ground textures, ground cover, the trees around,
// building shells) waits while the local model loads its weights or answers:
// both want the GPU and the main thread, and the model came up 3 s later
// beside them (hearthvale). world-integration.js sets TABLEFOLK_MODEL_BUSY
// while it loads; TABLEFOLK_PAUSE_RENDER is up while it answers. A wait on
// answers gives up after `most` ms (a busy village answers nearly all the
// time); a load is waited out (up to 40 s).
let dressWaiting=0;
window.__tfDressPending=()=>dressWaiting;   // start-up tests: dressing still waiting
window.tablefolkDressGate=async(most=4000)=>{
  const t0=performance.now();
  dressWaiting++;
  try{
    while(true){
      // under the loading cover (loading.js) the world comes first: no wait
      if(window.tablefolkLoading?.coverUp) return;
      const loading=window.TABLEFOLK_MODEL_BUSY && performance.now()-t0<40000, thinking=window.TABLEFOLK_PAUSE_RENDER && performance.now()-t0<most;
      if(!loading && !thinking) return;
      await new Promise(r=>setTimeout(r,150));
    }
  } finally { dressWaiting--; }
};
// Hold rendering for a while (at most 40 s), with a note over the picture:
// world-integration.js does it while the local model is set up.
let renderHeldUntil=0, gpuFramesInFlight=0;
// Off since 2026-11-22: the hold froze the picture for the whole set-up (18 s with
// E2B on an RTX 2060), while without it the picture keeps going (the model's weights
// paced in by litert-worker.js) except for one stall of a few seconds in LiteRT's
// warm-up (rendering.md, "The model's set-up and the picture"). ?renderhold=1 holds
// as before, for comparisons.
const renderHoldOff=new URLSearchParams(location.search).get('renderhold')!=='1';
window.tablefolkHoldRender=(on,text='')=>{
  if(renderHoldOff) on=false;
  renderHeldUntil=on?performance.now()+40000:0;
  let el=document.getElementById('renderHold');
  if(!el && on){ el=document.createElement('div'); el.id='renderHold'; el.innerHTML='<span class="spin"></span><span class="t"></span>'; document.body.appendChild(el); }
  if(el){ el.querySelector('.t').textContent=text; el.classList.toggle('show',!!on); }
};
// The free camera's pivot: the point under the pointer (a pick, or the
// ground's plane when the pick misses: the sea), or null (the sky). Not the
// target's height: the target moves with each zoom, and the plane with it
// drifted up into the air over many notches.
// What is drawn, not what is pickable (2026-12-14): the terrain, rock, walls and props are mostly not pickable, and
// the one pickable thing under most of the view was spawn_pick_plane, an invisible plane at the ground, so the
// pivot fell to the ground below and behind the surface pointed at (a long-standing "orbit misses the point" bug).
// Invisible helpers (alpha 0, the pick and physics planes, the sky) are skipped; raised squares
// (window.tablefolkCellTop, the Keeper's rock) count at their top, as in powers.js.
const PIVOT_SKIP=/^(spawn_pick_plane|physics_ground|hd_sky|lamp_pool)|sky|_collider$/i;
const drawnMesh=m=>m.isEnabled() && m.isVisible && m.visibility>.05 && !m.infiniteDistance && !PIVOT_SKIP.test(m.name) && (m.material?.alpha??1)>.05 && !m.metadata?.noPivot;
function pivotUnderPointer(camera,x,y){
  const sc=state.scene; if(!sc) return null;
  const ray=sc.createPickingRay(x,y,BABYLON.Matrix.Identity(),camera);
  let best=null;
  const hit=sc.pickWithRay(ray,drawnMesh,false); if(hit?.hit && hit.pickedPoint) best={p:hit.pickedPoint.clone(),d:hit.distance};
  const top=window.tablefolkCellTop, h=typeof top==='function' ? +top.max||0 : 0, y0=state.terrainTopY??0, dy=ray.direction.y;
  // (raised squares: walk the ray from where it comes down through their top height to the floor, in small steps,
  // and stop in the first square it is inside: their top, or their side when it enters one from the side)
  if(h>0 && dy<-1e-4){ const t0=Math.max(0,(y0+h-ray.origin.y)/dy), t1=(y0-ray.origin.y)/dy, step=.08;
    try{ for(let t=t0;t<=t1 && (!best || t<best.d);t+=step){ const p=ray.origin.add(ray.direction.scale(t)), ht=+top(Math.round(p.x),Math.round(p.z))||0; if(ht>0 && p.y<=y0+ht+1e-3){ best={p,d:t}; break; } } }catch{} }
  if(best) return best.p;
  const t=Math.abs(dy)>1e-4?(y0-ray.origin.y)/dy:-1;
  return t>0 && t<camera.maxZ ? ray.origin.add(ray.direction.scale(t)) : null;
}
// The wheel's pivot: a zoom keeps that point under the pointer, so while the pointer stays put the last one still
// holds (the pick through every drawn mesh can take tens of ms in a busy village: once per stillness, not per notch)
let wheelPivotMemo=null;
function wheelPivot(camera){
  const x=state.scene.pointerX, y=state.scene.pointerY, now=performance.now(), m=wheelPivotMemo;
  if(m && m.camera===camera && Math.abs(m.x-x)<3 && Math.abs(m.y-y)<3 && now-m.t<1500){ m.t=now; return m.p?.clone()||null; }
  const p=pivotUnderPointer(camera,x,y); wheelPivotMemo={camera,x,y,t:now,p:p?.clone()||null}; return p;
}
window.tablefolkPivotAt=(x,y)=>state.scene?.activeCamera ? pivotUnderPointer(state.scene.activeCamera,x,y) : null;   // tests: the orbit / zoom pivot at a canvas point (CSS px)
// The eye from the angles (camera.position is only updated when a frame is drawn).
function arcEye(c){ const sb=Math.sin(c.beta); return c.target.add(new BABYLON.Vector3(c.radius*Math.cos(c.alpha)*sb,c.radius*Math.cos(c.beta),c.radius*Math.sin(c.alpha)*sb)); }
// Move the target along the line of sight to the depth of p: the view does
// not change at all (same eye, same direction), only the radius, so zooming
// and orbiting then work about what you look at, not a far-off target.
function retargetToDepth(c,p){
  const eye=arcEye(c), dir=c.target.subtract(eye).normalize(), depth=BABYLON.Vector3.Dot(p.subtract(eye),dir);
  if(!(depth>(c.lowerRadiusLimit||.25))) return false;
  c.target.copyFrom(eye.add(dir.scale(depth))); c.radius=depth; return true;
}
// First-person zoom about the pointer: the field of view changes and the
// view turns (yaw and pitch, set at once, not eased) until the world
// direction that was under the pointer is under it again; a few corrections
// with the real picking ray converge (off-centre yaw and pitch interact).
function fpZoomAt(fov,x,y){
  const sc=state.scene, ray=()=>{ fpCam.getViewMatrix(true); return sc.createPickingRay(x,y,BABYLON.Matrix.Identity(),fpCam).direction.normalize(); };
  const inside=x>=0 && y>=0 && x<=canvas.clientWidth && y<=canvas.clientHeight;
  const want=inside ? ray() : null;
  fpCam.fov=fov;
  if(!want) return;
  let yaw=state.fpYaw??fpCam.rotation.y, pitch=state.fpPitch??fpCam.rotation.x;
  for(let i=0;i<4;i++){
    fpCam.rotation.set(pitch,yaw,0);
    const got=ray();
    yaw+=Math.atan2(want.x,want.z)-Math.atan2(got.x,got.z);
    pitch=clamp(pitch+Math.asin(clamp(got.y,-1,1))-Math.asin(clamp(want.y,-1,1)),-1.25,1.25);
  }
  yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw));
  fpCam.rotation.set(pitch,yaw,0); state.fpYaw=yaw; state.fpPitch=pitch;
}
const ZOOM_NEAR=.45;   // the closest the wheel takes the eye to the point under the pointer
// First-person wheel zoom in progress: the field of view eases toward goal
// (null: none), about the pointer where the last notch was.
const fpZoom={goal:null,x:0,y:0};
// Turning in first person unzooms first (2026-12-06): a look-drag or a turn
// key (fpUnzoom) eases the field of view back to where it was before the
// wheel zoomed in (FP_UNZOOM_MS, about the middle of the screen, no re-aim),
// so you never turn while zoomed in. A wider view (zoomed out) is kept.
const FP_FOV=1.0, FP_UNZOOM_MS=200;
let fpUnzoomAnim=null;   // {from,to,t0} while easing back
function fpUnzoom(){
  if(!state.firstPerson || !fpCam || fpUnzoomAnim) return;
  const home=state.zoomHome?.fp ? Math.max(FP_FOV,state.zoomHome.fov) : FP_FOV;
  const zoomedIn=fpCam.fov<home-.002 || (fpZoom.goal!=null && fpZoom.goal<home-.002);
  if(!zoomedIn) return;
  fpZoom.goal=null; if(state.zoomHome?.fp) state.zoomHome=null;
  fpUnzoomAnim={from:fpCam.fov,to:home,t0:performance.now()};
}
function fpZoomEase(){
  if(fpUnzoomAnim){
    if(!state.firstPerson || !fpCam) fpUnzoomAnim=null;
    else { const u=Math.min(1,(performance.now()-fpUnzoomAnim.t0)/FP_UNZOOM_MS), k=1-Math.pow(1-u,3);
      fpCam.fov=fpUnzoomAnim.from+(fpUnzoomAnim.to-fpUnzoomAnim.from)*k; if(u>=1) fpUnzoomAnim=null; }
  }
  if(fpZoom.goal==null) return;
  if(!state.firstPerson || !fpCam){ fpZoom.goal=null; return; }
  const dt=Math.min(.1,(state.engine?.getDeltaTime?.()||16)/1000), d=fpZoom.goal-fpCam.fov;
  const fov=Math.abs(d)<.002?fpZoom.goal:fpCam.fov+d*Math.min(1,dt*16);
  fpZoomAt(fov,fpZoom.x,fpZoom.y);
  if(fov===fpZoom.goal){ fpZoom.goal=null; if(state.zoomHome?.fp && fpCam.fov>=state.zoomHome.fov-.01) state.zoomHome=null; }
}
function setupMouseWheelZoom(camera){
  camera.getScene().onBeforeRenderObservable.add(fpZoomEase);
  // This handler owns wheel zoom; Babylon's own wheel input would zoom a
  // second time on every notch.
  camera.inputs.removeByType('ArcRotateCameraMouseWheelInput');
  canvas.addEventListener('wheel',ev=>{
    ev.preventDefault();
    if(state.scene?.activeCamera!==camera && !state.firstPerson) return;   // tabletop has its own wheel
    // Scale by wheel distance (lines/pages normalised to pixels, one notch is
    // usually 100px) so a notch is ~10% and trackpads zoom smoothly.
    const px=ev.deltaY*(ev.deltaMode===1?33:ev.deltaMode===2?400:1);
    const factor=Math.exp(clamp(px,-150,150)*.001);
    // First person: the wheel zooms by narrowing the field of view, towards
    // what the pointer is on: the view turns so the direction under the
    // pointer stays under it (no drag needed to aim; zooming out undoes it).
    // The change is eased over a few frames (fpZoomEase) toward a goal each notch moves.
    // While the first-person view orbits (right-drag), the wheel moves in and out from the pivot.
    if(state.firstPerson && fpOrbit && !fpOrbit.back){ fpOrbit.dist=clamp(fpOrbit.dist*factor,.3,40); return; }
    if(state.firstPerson && fpCam){ fpUnzoomAnim=null; if(factor<1 && !state.zoomHome) state.zoomHome={fp:true,fov:fpCam.fov}; fpZoom.goal=clamp((fpZoom.goal??fpCam.fov)*factor,.15,1.3); fpZoom.x=state.scene.pointerX; fpZoom.y=state.scene.pointerY; return; }
    // The follow camera zooms about the point under the pointer too: the
    // pivot is kept as an offset from you (followOffset), so it still follows
    // you; zooming back out past where you started drops the offset.
    if(state.cameraMode==='follow'){
      const p=factor<1?wheelPivot(camera):null;
      if(factor<1 && !state.zoomHome) state.zoomHome={follow:true,radius:camera.radius};
      if(p && retargetToDepth(camera,p)){
        const dist=BABYLON.Vector3.Distance(arcEye(camera),p);
        let k=clamp(dist*factor,Math.min(ZOOM_NEAR,dist),Infinity)/dist; k=clamp(k,(camera.lowerRadiusLimit||.25)/camera.radius,FOLLOW.max/camera.radius);
        camera.target.copyFrom(p.add(camera.target.subtract(p).scale(k))); camera.radius*=k;
      } else camera.radius=clamp(camera.radius*factor,Math.min(FOLLOW.min,camera.lowerRadiusLimit||FOLLOW.min),FOLLOW.max);
      const g=state.playerAvatar, a=g?.root.position;
      if(a){
        let off=camera.target.subtract(new BABYLON.Vector3(a.x,FOLLOW.height,a.z));
        if(factor>1) off=off.scale(1/Math.pow(factor,4));
        const home=state.zoomHome?.radius??FOLLOW.radius;
        if(factor>1 && camera.radius>=home-.05){ off.setAll(0); state.zoomHome=null; }
        state.followOffset=off.length()>.01?off:null;
        if(!state.followOffset) camera.setTarget(new BABYLON.Vector3(a.x,FOLLOW.height,a.z),false,false,true);
      }
      return;
    }
    if(factor<1 && !state.zoomHome) state.zoomHome={free:true,target:camera.target.clone(),radius:camera.radius,alpha:camera.alpha,beta:camera.beta};
    // The free camera zooms about the point under the pointer (a real pick:
    // a character's head, a wall top, the ground): the target first moves
    // along the line of sight to that point's depth (no visible change),
    // then eye and target scale about the point, so it stays exactly under
    // the pointer down to ZOOM_NEAR from it.
    const near=camera.lowerRadiusLimit||.25, far=camera.upperRadiusLimit||60;
    const p=wheelPivot(camera);
    if(p && retargetToDepth(camera,p)){
      const dist=BABYLON.Vector3.Distance(arcEye(camera),p);
      let k=clamp(dist*factor,Math.min(ZOOM_NEAR,dist),Infinity)/dist;
      k=clamp(k,near/camera.radius,far/camera.radius);
      if(Math.abs(k-1)<1e-4) return;
      state.followAvatar=false;
      camera.target.copyFrom(p.add(camera.target.subtract(p).scale(k)));
      camera.radius*=k; state.zoomFocus=camera.target.clone();
      return;
    }
    camera.radius=clamp(camera.radius*factor,Math.max(near,3.5),far);
  },{passive:false});
}
// Left-drag orbits the free camera about the point under the pointer where
// the drag began, which first slides to the middle of the screen (orbitPan);
// it turns the follow camera about the avatar instead (its target, always
// the middle of the screen already)
// (alpha and beta only: followAvatarCamera keeps the target on the avatar).
// (Babylon's own orbit turned about camera.target, which could
// be far from what you look at). Eye and target turn rigidly about that
// point, so it stays put on screen; the angles keep their limits. Babylon's
// pointer input stays attached for pinch zoom, with its turning switched off.
// Escape: back to the view from before you zoomed in (any camera), eased.
function cancelZoom(){
  const h=state.zoomHome; if(!h) return false; state.zoomHome=null; fpZoom.goal=null; fpUnzoomAnim=null;
  const cam=state.camera, t0=performance.now(), D=280;
  const from=h.fp?{fov:fpCam?.fov}:{target:cam.target.clone(),radius:cam.radius,alpha:cam.alpha,beta:cam.beta};
  if(h.follow) state.followOffset=null;
  const obs=state.scene.onBeforeRenderObservable.add(()=>{
    const u=Math.min(1,(performance.now()-t0)/D), k=1-Math.pow(1-u,3);
    if(h.fp){ if(fpCam) fpCam.fov=from.fov+(h.fov-from.fov)*k; if(h.yaw!=null){ state.fpYaw=h.yaw; state.fpPitch=h.pitch; } }
    else if(h.follow){ cam.radius=from.radius+(h.radius-from.radius)*k; }
    else { cam.setTarget(BABYLON.Vector3.Lerp(from.target,h.target,k),false,false,true); cam.radius=from.radius+(h.radius-from.radius)*k; cam.alpha=from.alpha+(h.alpha-from.alpha)*k; cam.beta=from.beta+(h.beta-from.beta)*k; state.zoomFocus=cam.target.clone(); }
    if(u>=1) state.scene.onBeforeRenderObservable.remove(obs);
  });
  return true;
}
window.addEventListener('keydown',e=>{
  if(e.key!=='Escape' || !(state.zoomHome || fpOrbit)) return;
  const tag=(e.target?.tagName||'').toLowerCase(); if(tag==='input'||tag==='textarea'||tag==='select') return;
  if(document.querySelector('dialog[open], .menu-open, .tf-menu.open')) return;
  // a first-person orbit goes back to the eye first (fpOrbitEnd), then a zoom is undone
  if(fpOrbit && state.firstPerson){ if(fpOrbitEnd()) e.preventDefault(); return; }
  if(cancelZoom()) e.preventDefault();
});
// Orbit start pans first (2026-12-06): the pivot (the point grabbed) slides
// to the middle of the screen over ORBIT_PAN_MS while the drag already turns
// about it. The offset target - pivot lies across the view (retargetToDepth
// put the target at the pivot's depth), so scaling it toward zero is a pan
// (eye and target move together); the turns are rigid about the pivot and
// commute with that scaling, so both run at once.
const ORBIT_PAN_MS=240;
let orbitPan=null;
const easeOutCubic=u=>1-Math.pow(1-u,3);
function orbitPanStep(){
  const o=orbitPan; if(!o) return;
  const c=o.camera;
  if(state.firstPerson || state.scene?.activeCamera!==c){ orbitPan=null; return; }
  const u=Math.min(1,(performance.now()-o.t0)/ORBIT_PAN_MS), left=1-easeOutCubic(u);
  const v=c.target.subtract(o.pivot);
  c.target.copyFrom(o.pivot.add(v.scale(o.left>1e-6?left/o.left:0))); o.left=left;
  state.zoomFocus=c.target.clone();
  if(u>=1){ c.target.copyFrom(o.pivot); orbitPan=null; }
}
function setupPivotOrbit(camera){
  camera.getScene().onBeforeRenderObservable.add(orbitPanStep);
  const pin=camera.inputs?.attached?.pointers;
  if(pin){ pin.buttons=[0]; pin.angularSensibilityX=pin.angularSensibilityY=1e12; }
  const SPEED=.008, down=new Map();
  let drag=null;
  canvas.addEventListener('pointerdown',e=>{
    down.set(e.pointerId,true);
    drag=(e.button===0 && down.size===1)?{x:e.clientX,y:e.clientY,pivot:null,started:false}:null;
  });
  const end=e=>{ down.delete(e.pointerId); if(!down.size) drag=null; };
  canvas.addEventListener('pointerup',end); canvas.addEventListener('pointercancel',end);
  canvas.addEventListener('pointermove',e=>{
    if(!drag || down.size!==1 || !(e.buttons&1)) return;
    if(state.firstPerson || state.scene?.activeCamera!==camera) return;
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
    if(!drag.started && Math.abs(dx)+Math.abs(dy)<4) return;   // a click, not a drag
    // The follow camera turns about the avatar (its target): the angle you
    // choose stays while it follows (followAvatarCamera moves only the target).
    if(state.cameraMode==='follow'){
      drag.started=true; drag.x=e.clientX; drag.y=e.clientY;
      const lo=camera.lowerBetaLimit??.01, hi=camera.upperBetaLimit??Math.PI-.01;
      camera.alpha-=dx*SPEED; camera.beta=clamp(camera.beta-dy*SPEED,lo,hi);
      state.followAlpha=camera.alpha; state.followBeta=camera.beta;
      return;
    }
    if(!drag.started){
      drag.started=true;
      const r=canvas.getBoundingClientRect();   // CSS pixels, like scene.pointerX
      const p=pivotUnderPointer(camera,drag.x-r.left,drag.y-r.top);
      drag.pivot=p && retargetToDepth(camera,p) ? p : camera.target.clone();
      state.followAvatar=false;
      // the pivot first slides to the middle of the screen (orbitPan, eased)
      orbitPan={camera,pivot:drag.pivot,t0:performance.now(),left:1};
    }
    drag.x=e.clientX; drag.y=e.clientY;
    const p=drag.pivot;
    const lo=camera.lowerBetaLimit??.01, hi=camera.upperBetaLimit??Math.PI-.01;
    const dA=-dx*SPEED, dB=clamp(camera.beta-dy*SPEED,lo,hi)-camera.beta;
    // yaw about the vertical through p, then pitch about the horizontal axis
    // across the view (through p): both are the angles' own directions
    let v=camera.target.subtract(p);
    const ca=Math.cos(dA), sa=Math.sin(dA);
    v=new BABYLON.Vector3(v.x*ca-v.z*sa,v.y,v.z*ca+v.x*sa);
    const a=camera.alpha+dA, axis=new BABYLON.Vector3(-Math.sin(a),0,Math.cos(a)), th=-dB, c=Math.cos(th), s=Math.sin(th);
    v=v.scale(c).add(BABYLON.Vector3.Cross(axis,v).scale(s)).add(axis.scale(BABYLON.Vector3.Dot(axis,v)*(1-c)));
    camera.target.copyFrom(p.add(v)); camera.alpha=a; camera.beta+=dB;
    state.zoomFocus=camera.target.clone();
  });
}
function hashNoise(x,z){
  const n=Math.sin(x*127.1+z*311.7)*43758.5453123;
  return n-Math.floor(n);
}
function smoothNoise(x,z){
  const xi=Math.floor(x), zi=Math.floor(z), xf=x-xi, zf=z-zi;
  const u=xf*xf*(3-2*xf), v=zf*zf*(3-2*zf);
  const a=hashNoise(xi,zi), b=hashNoise(xi+1,zi), c=hashNoise(xi,zi+1), d=hashNoise(xi+1,zi+1);
  return BABYLON.Scalar.Lerp(BABYLON.Scalar.Lerp(a,b,u), BABYLON.Scalar.Lerp(c,d,u), v);
}
function fbm(x,z){
  let v=0, amp=.55, f=.18;
  for(let i=0;i<5;i++){ v+=smoothNoise(x*f,z*f)*amp; f*=2.07; amp*=.48; }
  return v;
}
function mixColor(a,b,t){ return new BABYLON.Color4(a.r+(b.r-a.r)*t,a.g+(b.g-a.g)*t,a.b+(b.b-a.b)*t,1); }
function makeVertexTerrain(scene){
  const size=32, half=16, n=96;
  const grassA=new BABYLON.Color4(.23,.36,.18,1), grassB=new BABYLON.Color4(.43,.56,.25,1), grassC=new BABYLON.Color4(.16,.29,.16,1);
  const dirtA=new BABYLON.Color4(.42,.28,.16,1), dirtB=new BABYLON.Color4(.62,.46,.27,1), dirtC=new BABYLON.Color4(.25,.18,.12,1);
  const stoneA=new BABYLON.Color4(.34,.34,.31,1), stoneB=new BABYLON.Color4(.55,.54,.48,1);
  const positions=[], indices=[], colors=[], uvs=[];
  for(let iz=0; iz<=n; iz++){
    const z=-half + size*iz/n;
    for(let ix=0; ix<=n; ix++){
      const x=-half + size*ix/n;
      const noise=fbm(x,z);
      const micro=fbm(x*3.3+17,z*3.3-9);
      const pathCenter=Math.sin(x*.28)*.48 + Math.sin(x*.77+1.8)*.18;
      const pathWidth=1.35 + smoothNoise(x*.35,9)*.55;
      const pathMask=1-BABYLON.Scalar.SmoothStep(pathWidth,pathWidth+1.25,Math.abs(z-pathCenter));
      const stoneMask=(x>2&&z<-5)?BABYLON.Scalar.SmoothStep(0,1.8,Math.min(x-2,-5-z)):0;
      const waterMask=(x>6&&z>3)?BABYLON.Scalar.SmoothStep(0,1.4,Math.min(x-6,z-3)):0;
      let y=.012 + (noise-.5)*.075 + (micro-.5)*.018;
      if(waterMask>.55) y=-.12;
      let col=mixColor(grassA,grassB,clamp(noise*.95+micro*.18,0,1));
      if(noise>.72) col=mixColor(col,grassC,.28);
      if(pathMask>.01){ const dcol=mixColor(dirtA,dirtB,clamp(noise*.9+micro*.35,0,1)); col=mixColor(col,dcol,pathMask*.92); y-=pathMask*.018; }
      if(stoneMask>.01){ const scol=mixColor(stoneA,stoneB,clamp(noise*.8+micro*.24,0,1)); col=mixColor(col,scol,stoneMask*.88); y+=stoneMask*.035; }
      if(waterMask>.01){ col=mixColor(col,new BABYLON.Color4(.10,.22,.24,1),waterMask*.8); }
      // subtle painted speckles, not UV tiling
      if(hashNoise(ix*13.1,iz*7.7)>.965 && pathMask<.3 && stoneMask<.25 && waterMask<.1) col=mixColor(col,new BABYLON.Color4(.55,.64,.31,1),.35);
      if(hashNoise(ix*5.2+3,iz*11.3)>.975 && pathMask>.25) col=mixColor(col,new BABYLON.Color4(.18,.13,.09,1),.35);
      positions.push(x,y,z); colors.push(col.r,col.g,col.b,col.a); uvs.push(ix/n,iz/n);
    }
  }
  for(let iz=0; iz<n; iz++) for(let ix=0; ix<n; ix++){
    const a=iz*(n+1)+ix, b=a+1, c=a+n+1, d=c+1;
    if((ix+iz)%2===0) indices.push(a,c,b,b,c,d); else indices.push(a,c,d,a,d,b);
  }
  const mesh=new BABYLON.Mesh('single_vertex_colored_terrain',scene);
  const vd=new BABYLON.VertexData(); vd.positions=positions; vd.indices=indices; vd.colors=colors; vd.uvs=uvs;
  BABYLON.VertexData.ComputeNormals(positions,indices,vd.normals=[]); vd.applyToMesh(mesh,true);
  mesh.receiveShadows=true; mesh.isPickable=false;
  const material=new BABYLON.StandardMaterial('terrain_vertex_paint',scene);
  material.diffuseColor=new BABYLON.Color3(1,1,1); material.specularColor=new BABYLON.Color3(.5,.5,.5);
  material.useVertexColor=true; material.backFaceCulling=false;
  mesh.material=material;
  return mesh;
}
function makeShoreRocks(scene){
  for(let i=0;i<55;i++){
    const along=Math.random(); let x,z;
    if(Math.random()<.5){ x=6+Math.random()*9.8; z=3+(Math.random()<.5?0:12)+(.5-Math.random())*.7; }
    else { x=6+(Math.random()<.5?0:9.8)+(.5-Math.random())*.7; z=3+Math.random()*12; }
    const r=BABYLON.MeshBuilder.CreatePolyhedron('shore_pebble',{type:2,size:.055+Math.random()*.11},scene);
    r.position.set(x,.05,z); r.rotation.set(Math.random(),Math.random()*Math.PI,Math.random()); r.material=state.materials.pebble; r.isPickable=false; addShadow(r);
  }
}
function makeBetterWaterLegacy(scene){
  const mat=new BABYLON.StandardMaterial('water_lagoon_material',scene);
  mat.diffuseColor=new BABYLON.Color3(.08,.31,.36); mat.emissiveColor=new BABYLON.Color3(.012,.055,.062);
  mat.specularColor=new BABYLON.Color3(.55,.72,.72); mat.alpha=.62; mat.backFaceCulling=false;
  const water=BABYLON.MeshBuilder.CreateGround('water_lagoon_sheet',{width:9.85,height:12.1,subdivisions:54},scene);
  water.position.set(11.05,.045,9.05); water.material=mat; water.isPickable=false;
  const pos=water.getVerticesData(BABYLON.VertexBuffer.PositionKind); water.metadata={basePositions:pos.slice()};
  scene.onBeforeRenderObservable.add(()=>{
    const t=performance.now()*0.001; const arr=water.getVerticesData(BABYLON.VertexBuffer.PositionKind); const base=water.metadata.basePositions;
    for(let i=0;i<arr.length;i+=3){ const x=base[i], z=base[i+2]; arr[i+1]=Math.sin(x*1.55+t*1.15+z*.28)*.026+Math.sin(z*2.25-t*.95)*.014+Math.sin((x+z)*.72+t*.55)*.009; }
    water.updateVerticesData(BABYLON.VertexBuffer.PositionKind,arr,false,false);
  });
  // stylized glints: moving thin ribbons above the water, cheap but reads much better than tiled blue texture
  const glintMat=colorMat(scene,'water_glint',new BABYLON.Color3(.67,.93,.92),new BABYLON.Color3(.04,.18,.18)); glintMat.alpha=.42;
  for(let j=0;j<9;j++){
    const pts=[]; const z=-5.2+j*1.28;
    for(let i=0;i<18;i++){ const x=-4.4+i*.52; pts.push(new BABYLON.Vector3(x,.075,z+Math.sin(i*.7+j)*.08)); }
    const line=BABYLON.MeshBuilder.CreateTube('water_glint_ribbon',{path:pts,radius:.012,tessellation:5},scene);
    line.position.set(11.05,0,9.05); line.material=glintMat; line.isPickable=false;
    scene.onBeforeRenderObservable.add(()=>{ line.position.x=11.05+Math.sin(performance.now()*0.0005+j)*.12; line.position.z=9.05+Math.cos(performance.now()*0.00043+j)*.08; });
  }
  return water;
}
function addTerrainPolishLegacy(scene){
  // v11: terrain is now a vertex-painted continuous surface with irregular biomes.
  // The 1m box tiles remain hidden/muted as collision/picking scaffolding, not as the visible ground material.
  makeVertexTerrain(scene);
  makeBetterWater(scene);
  makeShoreRocks(scene);
  // varied tufts, biased away from paths/water/quarry
  for(let i=0;i<520;i++){
    const x=-15.5+Math.random()*31, z=-15.5+Math.random()*31;
    const pathCenter=Math.sin(x*.28)*.48 + Math.sin(x*.77+1.8)*.18;
    if((Math.abs(z-pathCenter)<1.65 && x>-9.8 && x<9.8) || (x>5.7&&z>2.7) || (x>2&&z<-5)) continue;
    const h=.11+Math.random()*.20, d=.045+Math.random()*.06;
    const blade=BABYLON.MeshBuilder.CreateCylinder('grass_tuft',{height:h,diameterTop:.006,diameterBottom:d,tessellation:4},scene);
    blade.position.set(x,.07+h*.35,z); blade.rotation.set((Math.random()-.5)*.26,Math.random()*Math.PI,(Math.random()-.5)*.26);
    blade.material=Math.random()<.72?state.materials.grassBlade:state.materials.grassBlade2; blade.isPickable=false; addShadow(blade);
  }
}

async function initKayKitAnimationSources(scene){
  if(state.animSources) return state.animSources;
  const files=['Rig_Medium_General.glb','Rig_Medium_MovementBasic.glb','Rig_Medium_MovementAdvanced.glb','Rig_Medium_CombatRanged.glb','Rig_Medium_CombatMelee.glb','Rig_Medium_Tools.glb','Rig_Medium_Simulation.glb','Rig_Medium_Special.glb'];
  const groups=[];
  for(const file of files){
    try{
      const res=await BABYLON.SceneLoader.ImportMeshAsync('',ANIM_ASSET,file,scene);
      for(const m of res.meshes){ m.setEnabled(false); m.isVisible=false; }
      for(const g of res.animationGroups||[]){ g.stop(); groups.push(g); }
    }catch(e){ console.warn('animation source failed',file,e); }
  }
  state.animSources={groups};
  log('KayKit animation sources loaded: '+groups.length+' groups');
  return state.animSources;
}
function descendantsByName(root){
  const map=new Map();
  for(const n of [root,...root.getDescendants(false)]){ if(!map.has(n.name)) map.set(n.name,n); }
  return map;
}
function cloneAnimGroupsForRig(root,id){
  const src=state.animSources?.groups||[];
  const targetMap=descendantsByName(root);
  const out={};
  for(const g of src){
    // Some source clips share a name; the later one wins, so free the one it
    // replaces (it used to leak 7 animation groups per character spawn).
    try{ const cloned=g.clone(id+'_'+g.name, oldTarget => targetMap.get(oldTarget.name) || null); if(cloned){ cloned.stop(); if(out[g.name]) out[g.name].dispose(); out[g.name]=cloned; } }
    catch(e){ /* some target types may not map cleanly; skip */ }
  }
  return out;
}
function pickAnim(g,names){ if(!g.rigAnims) return null; for(const n of names){ if(g.rigAnims[n]) return g.rigAnims[n]; } return null; }
function playRig(g,mode,loop=true){
  // seated or lying (uses.js): that clip in place of idle and talk; anything else gets up first
  if(g?.pose){ if(mode==='idle'||mode==='talk'||mode==='sit'||mode==='sleep') { mode='pose_'+g.pose.mode; loop=true; } else if(!/^pose_/.test(mode)) window.tablefolkUses?.standUp(g,true); }
  if(!g?.rigged || g.rigMode===mode) return;
  // a walk picks up where the last one left off: a grid step is half a stride
  // or so, and restarting the clip each step played the same half stride over
  if(g.activeRigAnim && g.rigMode==='walk'){ try{ g._walkFrame=g.activeRigAnim.animatables[0]?.masterFrame; }catch{} }
  if(g.activeRigAnim) g.activeRigAnim.stop();
  const choices={
    idle:['Idle_A','Idle_B','Melee_Unarmed_Idle'],
    walk:['Walking_A','Walking_B','Walking_C'],
    panic:['Running_A','Running_B'],
    run:['Running_A','Running_B','Walking_A','Walking_B'],
    talk:['Waving','Interact','Idle_B'],
    cast:['Ranged_Magic_Spellcasting','Ranged_Magic_Shoot','Ranged_Magic_Raise'],
    push:['Interact','Melee_Unarmed_Attack_Punch_A','Push_Ups'],
    carry:['Holding_A','Holding_B','PickUp'],
    throw:['Throw','Ranged_Magic_Shoot'],
    dig:['Dig','Digging','Pickaxe'],
    repair:['Hammer','Hammering','Work_A'],
    bonk:['Hit_A','Hit_B'],
    dance:['Cheering','Push_Ups','Sit_Ups'],
    laugh:['Cheering','Interact'],
    sit:['Sit_Floor_Idle','Sit_Floor_Down','Sit_Chair_Idle'],
    wave:['Waving'],
    clap:['Cheering'],
    cheer:['Cheering'],
    sleep:['Lie_Idle','Lie_Down'],
    bow:['Interact','Use_Item'],
    // uses.js: things with a use, sitting and lying
    hammer:['Hammering','Hammer','Work_A'], saw:['Sawing','Saw','Working_A'], stir:['Working_B','Working_A','Idle_A'], chop:['Chopping','Chop'],
    mine:['Pickaxing','Pickaxe','Dig'], drink:['Use_Item','Idle_A'], read:['Idle_A'], reach:['Idle_A'], look:['Idle_A'], train:['Melee_1H_Attack_Chop','Melee_Unarmed_Attack_Punch_A'],
    pickup:['PickUp','Interact'], open:['Interact','Idle_A'], pose_sit:['Sit_Chair_Idle','Sit_Floor_Idle'], pose_lie:['Lie_Idle','Sit_Floor_Idle']
  }[g.charModel && mode==='talk' ? 'idle' : mode] || ['Idle_A'];   // people talk without waving
  const ag=pickAnim(g,choices) || pickAnim(g,['Idle_A']);
  if(ag){
    // walk and idle ease into each other (no snap from mid-stride to standing)
    if(mode==='walk'||mode==='idle'){ ag.enableBlending=true; ag.blendingSpeed=.12; }
    ag.start(mode==='read'||mode==='reach'||mode==='look'?true:loop,ag._tfCalmed?.7:1.0,ag.from,ag.to,false);
    if(mode==='walk' && g._walkFrame!=null && g._walkFrame>ag.from && g._walkFrame<ag.to) try{ ag.goToFrame(g._walkFrame); }catch{}
    g.activeRigAnim=ag; g.rigMode=mode;
  }
  if(mode==='read'||mode==='reach'||mode==='look'){ g.emote=mode; g.emoteTime=0; }
  else if((mode==='walk'||mode==='run'||mode==='idle') && (g.emote==='read'||g.emote==='reach'||g.emote==='look')){
    const b=findBones(g); for(const key of Object.keys(b)) restoreBone(b[key]);
    g.emote=null; g.emoteTime=null;
  }
  g._lastRigAnimName = ag ? ag.name : null;
}
function debugRigAnims(g){ try{ console.log('[character rig]', g.id, 'clips:', Object.keys(g.rigAnims||{})); }catch{} }
// Carrying: the object stays upright and is held in both hands. Small things
// ride in front at chest height; anything wider than the carrier's torso
// (barrels, crates, chests) is hoisted overhead, since critter arms are far too
// short to reach around it. Arms are aimed at grip points from bone world
// positions rather than per-rig axis conventions, so the same code works on the
// Meshy and KayKit skeletons, layered on top of whatever clip is playing.
const CARRY_LIFT_TIME=.35, CARRY_BLEND_IN=.3, CARRY_BLEND_OUT=.25, CARRY_OVERHEAD_HALF_WIDTH=.26, CARRY_OVERHEAD_HALF_HEIGHT=.3;   // wider or taller than this goes overhead (a half-square crate fits in the arms)
// Bounds of an object's physical parts (a lamp's ground glow is not part of it).
const solidPart=m=>m.name!=='lamp_pool';
function beginCarry(g,h){
  if(meta(h)?.type==='note'){ const mm=meta(h); h.rotationQuaternion=null; h.rotation.set(0,0,0); h.scaling.setAll(NOTE_HELD); delete mm.wall; delete mm.noteCell; if(mm.opts) delete mm.opts.wall; }
  h.computeWorldMatrix(true);
  const {min,max}=h.getHierarchyBoundingVectors(true,solidPart);
  const pos=h.getAbsolutePosition();
  const r=Math.max(max.x-min.x,max.z-min.z)/2, halfH=(max.y-min.y)/2;
  const itemYaw=h.rotationQuaternion ? h.rotationQuaternion.toEulerAngles().y : (h.rotation?.y||0);
  if(!g._carryBodyTop){
    // Top of the character (ears included) in root-relative units, measured once.
    g.root.computeWorldMatrix(true);
    const b=g.root.getHierarchyBoundingVectors(true, m=>m.isEnabled() && m.isVisible!==false && (m.getTotalVertices?.()||0)>0);
    g._carryBodyTop=Math.max(.5,b.max.y-g.root.position.y);
  }
  h._carry={ r, halfH, centerDy:(min.y+max.y)/2-pos.y, overhead:r>CARRY_OVERHEAD_HALF_WIDTH || halfH>CARRY_OVERHEAD_HALF_HEIGHT,
    yawOffset:itemYaw-yawForDir(g.dir), from:pos.clone(), t:0 };
}
function endCarry(h,pos,gentle=false){
  delete h._carry;
  // a note put down lies flat on the floor at floor size
  if(meta(h)?.type==='note'){ layNote(h,pos.x,pos.z); h.position.x=pos.x; h.position.z=pos.z; return; }
  h.position.copyFrom(pos); h.computeWorldMatrix(true);
  // Held items are kinematic and steered with target transforms; teleport the
  // body to the drop point for one physics step before handing it back to the sim.
  try{ h.physicsBody?.setPrestepType?.(BABYLON.PhysicsPrestepType.TELEPORT); }catch{}
  h.physicsBody?.setMotionType(BABYLON.PhysicsMotionType.DYNAMIC);
  try{ h.physicsBody?.setLinearVelocity(BABYLON.Vector3.Zero()); h.physicsBody?.setAngularVelocity(BABYLON.Vector3.Zero()); }catch{}
  state.scene.onAfterPhysicsObservable?.addOnce(()=>{ try{ h.physicsBody?.setPrestepType?.(BABYLON.PhysicsPrestepType.DISABLED); }catch{} });
  // A set-down item must settle, not fly: if it still ends up overlapping
  // something, Havok's push-apart can fling it upward. Cap the rise briefly.
  if(gentle && h.physicsBody){
    const body=h.physicsBody, until=performance.now()+700, v=new BABYLON.Vector3();
    const obs=state.scene.onAfterPhysicsObservable.add(()=>{
      if(performance.now()>until || h.isDisposed?.() || h._carry){ state.scene.onAfterPhysicsObservable.remove(obs); return; }
      try{ body.getLinearVelocityToRef(v); if(v.y>.4 || Math.hypot(v.x,v.z)>1.2){ v.y=Math.min(v.y,.4); const k=Math.min(1,1.2/(Math.hypot(v.x,v.z)||1)); v.x*=k; v.z*=k; body.setLinearVelocity(v); } }catch{}
    });
  }
}
// Refresh world matrices from the root down to `node` (animation writes local
// transforms; cached world matrices lag until recomputed).
function refreshChain(node){
  const chain=[]; for(let n=node;n;n=n.parent) chain.push(n);
  for(let i=chain.length-1;i>=0;i--) chain[i].computeWorldMatrix(true);
}
// Rotate `bone` so the direction toward `child` points at `target`, blended by w.
function aimBoneAt(bone,child,target,w){
  if(!bone?.parent || !child || !bone.rotationQuaternion) return;
  // An earlier aim up the chain moved this bone; its child's cached world matrix is stale.
  bone.computeWorldMatrix(true); child.computeWorldMatrix(true);
  const inv=bone.parent.getWorldMatrix().clone().invert();
  const bp=bone.getAbsolutePosition();
  const cur=BABYLON.Vector3.TransformNormal(child.getAbsolutePosition().subtract(bp),inv).normalize();
  const des=BABYLON.Vector3.TransformNormal(target.subtract(bp),inv).normalize();
  const q=new BABYLON.Quaternion(); BABYLON.Quaternion.FromUnitVectorsToRef(cur,des,q);
  const L=bone.rotationQuaternion;
  bone.rotationQuaternion=BABYLON.Quaternion.Slerp(L,q.multiply(L),w);
  bone.computeWorldMatrix(true); child.computeWorldMatrix(true);
}
function poseCarryArms(g,w){
  const b=findBones(g);
  for(const [arm,fore,hand] of [[b.armL,b.forearmL,b.handL],[b.armR,b.forearmR,b.handR]]){
    if(!arm || !fore || !hand) continue;
    refreshChain(hand);
    // Pick the grip on whichever side of the body this arm actually is.
    const sh=arm.getAbsolutePosition().clone(), el=fore.getAbsolutePosition(), wr=hand.getAbsolutePosition();
    const side=BABYLON.Vector3.Dot(sh.subtract(g.root.position),g._carryRight)>=0 ? 1 : -1;
    const target=g.root.position.add(side>0 ? g._carryGripR : g._carryGripL);
    // Two-bone IK: bend the elbow (down, out, slightly back) when the grip is
    // closer than full reach, instead of shoving a straight arm through the item.
    const a=el.subtract(sh).length(), bl=wr.subtract(el).length();
    const toT=target.subtract(sh); const d=clamp(toT.length(),Math.abs(a-bl)+1e-4,a+bl-1e-4); toT.normalize();
    const pole=g._carryRight.scale(side*.6).add(BABYLON.Vector3.Down()).subtract(g._carryFwd.scale(.2));
    const perp=pole.subtract(toT.scale(BABYLON.Vector3.Dot(pole,toT))).normalize();
    const cosA=clamp((a*a+d*d-bl*bl)/(2*a*d),-1,1);
    const elbow=sh.add(toT.scale(a*cosA)).add(perp.scale(a*Math.sqrt(1-cosA*cosA)));
    aimBoneAt(arm,fore,elbow,w);
    aimBoneAt(fore,hand,target,w);
  }
}
function positionHeldItem(g,dt){
  const h=state.held.get(g.id);
  const c=h?._carry;
  g._carryW=clamp((g._carryW||0)+(c ? dt/CARRY_BLEND_IN : -dt/CARRY_BLEND_OUT),0,1);
  if(!h || !c){
    // Ease the arms back down after a drop, using the last grip points.
    if(g.rigged && g._carryW>0 && g._carryGripL) poseCarryArms(g,g._carryW*g._carryW*(3-2*g._carryW));
    return;
  }
  const fwd=new BABYLON.Vector3(g.dir.x,0,g.dir.z).normalize();
  const right=BABYLON.Vector3.Cross(BABYLON.Vector3.Up(),fwd);
  const s=g.root.scaling.y/.87;
  const walking=g.anim==='walk' || g.rigMode==='walk';
  const bob=walking ? Math.abs(Math.sin(g.t*9))*.018 : Math.sin(g.t*2.2)*.006;
  let center, gripL, gripR;
  if(c.overhead){
    // Resting on top of the head, palms up under its bottom rim.
    center=new BABYLON.Vector3(0,g._carryBodyTop-.06*s+c.halfH+bob,0).add(fwd.scale(.03*s));
    const rim=new BABYLON.Vector3(0,center.y-c.halfH+.02*s,0).add(fwd.scale(.03*s));
    gripR=rim.add(right.scale(c.r*.6)); gripL=rim.subtract(right.scale(c.r*.6));
  } else {
    // Hugged against the chest, hands on either side.
    const chestY=g._carryBodyTop*.5;
    center=new BABYLON.Vector3(0,chestY+bob,0).add(fwd.scale(.1*s+c.r));
    gripR=center.add(right.scale(c.r*.95)); gripL=center.subtract(right.scale(c.r*.95));
  }
  g._carryRight=right; g._carryFwd=fwd; g._carryGripL=gripL; g._carryGripR=gripR;
  const want=g.root.position.add(center);
  want.y-=c.centerDy;
  // Lift from where it was sitting instead of teleporting into the hands.
  c.t=Math.min(1,c.t+dt/CARRY_LIFT_TIME);
  const k=c.t*c.t*(3-2*c.t);
  const pos=k<1 ? BABYLON.Vector3.Lerp(c.from,want,k).add(new BABYLON.Vector3(0,Math.sin(k*Math.PI)*.12,0)) : want;
  const yawQ=BABYLON.Quaternion.RotationYawPitchRoll(yawForDir(g.dir)+c.yawOffset,0,0);
  h.rotationQuaternion=h.rotationQuaternion ? BABYLON.Quaternion.Slerp(h.rotationQuaternion,yawQ,Math.min(1,dt*12)) : yawQ;
  forceBodyTransform(h,pos);
  if(g.rigged) poseCarryArms(g,g._carryW*g._carryW*(3-2*g._carryW));
}
// Talking mouth for the Meshy critter (critter_rigged.glb). The face has a small
// sculpted mouth cavity centred near (0,.881,.26) in the mesh's bind space.
// A runtime morph target drops the lower lip and chin, lifts the upper lip
// a little and stretches the dark cavity open. Morphs apply before skinning,
// so it follows the head bone in every animation.
const MOUTH_MESH={name:'char1',verts:15845};
function addMouthMorph(mesh,scene){
  const P=mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind); if(!P) return null;
  const open=new Float32Array(P), A=.016;
  for(let i=0;i<P.length;i+=3){
    const x=P[i], y=P[i+1], z=P[i+2]; if(z<=.17) continue;   // front of the face only
    const dy=y-.881, ry=dy<0?.05:.03, r2=(x/.055)**2+(dy/ry)**2; if(r2>=1) continue;
    const w=(1-r2)**2, t=clamp((dy+.005)/.01,0,1), up=t*t*(3-2*t);   // up: 0 lower lip .. 1 upper lip
    open[i+1]=y+A*w*(-1+1.3*up);
    open[i+2]=z-.35*A*w*(1-up);   // the jaw swings slightly back as it drops
  }
  const target=new BABYLON.MorphTarget('mouth_open',0,scene); target.setPositions(open);
  const mtm=new BABYLON.MorphTargetManager(scene); mtm.addTarget(target); mesh.morphTargetManager=mtm;
  return target;
}
// Mouth openness: follows the real TTS waveform when this character's voice is
// playing, and chatters procedurally for unvoiced speech bubbles.
function updateMouth(g,dt){
  const tts=window.tablefolkTTS; let want=0;
  if(g._mouthHold && performance.now()<g._mouthHold) want=1;   // breathing fire (spells.js): jaws wide
  else if(tts?.current?.agent===g) want=clamp((tts.level?.()||0)*7-.03,0,1);
  else if(g.speaking && !g.voiced) want=Math.max(0,Math.sin(g.t*13))*(.55+.45*Math.sin(g.t*3.3+1.1));
  const m=g.mouth, rate=want>m.influence?28:14;   // open fast, close a bit slower
  m.influence+=(want-m.influence)*Math.min(1,rate*dt);
  if(m.influence<.002) m.influence=0;
  m.apply?.();
}
// People (KayKit) have no mouth: add a small dark one on the face, parented
// to the head bone so it follows every animation. Placed from the face
// itself, after the first frame (skinned positions need a posed skeleton):
// the eyes are the vertices on the black palette swatch, the mouth sits
// below them on the front of the skin.
// Scenery that never moves (walls, the board, painted floors, rugs, roofs,
// door frames, fences) gets its world matrix frozen once a world is up: each
// frame Babylon otherwise checks ~700 meshes' transforms (the market village;
// 0.6 ms of CPU a frame, 2026-11-08). Objects (props), characters, doors and
// anything with a moving physics body are left alone. Walls are only ever
// removed, never moved; a rebuilt mesh is a new one, frozen at the next world.
const STATIC_ROOTS=/^(wall|stone_walls|board_|paint_|floor_|fence|roof|door_frames|rug|carpet)/;
function freezeStaticScenery(){
  const props=new Set(state.props||[]); let n=0;
  for(const m of state.scene?.meshes||[]){
    if(m.isWorldMatrixFrozen || m.isDisposed()) continue;
    let r=m; while(r.parent) r=r.parent;
    if(!STATIC_ROOTS.test(r.name) || props.has(r) || props.has(m)) continue;
    const body=m.physicsBody||r.physicsBody; if(body && body.getMotionType?.()!==BABYLON.PhysicsMotionType.STATIC) continue;
    m.freezeWorldMatrix(); n++;
  }
  return n;
}
// Under the loading cover it is the cover's last step before the reveal
// (loading.js finish: walls and roofs are rebuilt by then, nothing in view
// hitches); without a cover (?cover=0, a world started in view) on timers.
window.tablefolkLoading?.finish('freeze',()=>{ try{ freezeStaticScenery(); }catch(e){ console.warn('[freeze]',e); } });
addEventListener('tablefolk-scenario-started',()=>{ if(window.tablefolkLoading?.coverUp) return; for(const ms of [1000,4000]) setTimeout(()=>{ try{ freezeStaticScenery(); }catch(e){ console.warn('[freeze]',e); } },ms); });
// Meshes of one material merged into one child of `node`, their transforms
// relative to it baked into the vertices (a door's iron leaf and its rings, a
// lantern's post and arm): one draw call where there were several, and still
// moving with the node. A piece without vertex colours gets white (the
// material's colour, as before), without UV2 the flat centre of a bevel map.
function mergeUnder(node,meshes,name){
  meshes=meshes.filter(m=>m && !m.isDisposed() && m.getTotalVertices?.()>0 && !m.skeleton && (m.subMeshes?.length||1)===1);
  if(meshes.length<2) return meshes[0]||null;
  node.computeWorldMatrix(true); const inv=node.getWorldMatrix().clone().invert();
  const parts=meshes.map(m=>{
    const vd=BABYLON.VertexData.ExtractFromMesh(m,true,true), M=m.computeWorldMatrix(true).multiply(inv), n=vd.positions.length/3;
    vd.transform(M); if(M.determinant()<0) for(let i=0;i<vd.indices.length;i+=3){ const t=vd.indices[i+1]; vd.indices[i+1]=vd.indices[i+2]; vd.indices[i+2]=t; }
    if(!vd.normals){ vd.normals=[]; BABYLON.VertexData.ComputeNormals(vd.positions,vd.indices,vd.normals); }
    for(const k of ['uvs3','uvs4','uvs5','uvs6','tangents','matricesIndices','matricesWeights','matricesIndicesExtra','matricesWeightsExtra']) vd[k]=null;
    vd._n=n; return vd;
  });
  const fill=(k,w,v)=>{ if(parts.some(vd=>vd[k])) for(const vd of parts) if(!vd[k]) vd[k]=new Float32Array(vd._n*w).fill(v); };
  fill('colors',4,1); fill('uvs',2,0); fill('uvs2',2,.5);
  const all=parts[0]; try{ all.merge(parts.slice(1),true); }catch(e){ console.warn('[merge]',name,e); return null; }
  const a=meshes[0], mesh=new BABYLON.Mesh(name||a.name,a.getScene()); all.applyToMesh(mesh,false); mesh.sideOrientation=a.sideOrientation;
  mesh.parent=node; mesh.material=a.material; mesh.metadata=a.metadata; mesh.isPickable=meshes.some(m=>m.isPickable); mesh.receiveShadows=a.receiveShadows; mesh.isVisible=meshes.some(m=>m.isVisible);
  addShadow(mesh); for(const m of meshes) m.dispose(false,false);
  return mesh;
}
// A person's body parts (arms, legs, body, head, hat, cape: one material)
// merged into one skinned mesh, after the mouth has been placed from the head:
// 7-9 draw calls a person became 1, and 7-9 skeletons to pose each frame 1
// (2026-11-08). Each part comes with its own copy of the skeleton, all driven
// by the same bone nodes; parts whose bones are the same nodes in the same
// order and whose bind poses differ from the first's by one fixed offset
// (their vertices moved by it) share the first copy. Only parts that are on, share parent, transform
// and material, and have no morph targets; the originals and the spare
// skeletons are disposed, the merged mesh joins g.owned.
function mergePersonParts(g){
  const groups=new Map();
  for(const m of g.rigRoot?.getChildMeshes(false)||[]){
    if(!m.skeleton || !m.material || !m.isEnabled() || m.morphTargetManager || (m.subMeshes?.length||1)!==1 || m instanceof BABYLON.InstancedMesh || !(m.getTotalVertices()>0)) continue;
    // each part has its own copy of the skeleton, driven by the same bone nodes: same nodes in the same order = one skeleton
    const bones=m.skeleton.bones.map(b=>b.getTransformNode()?.uniqueId??('b'+b.name)).join(',');
    const k=m.material.uniqueId+'|'+bones+'|'+(m.parent?.uniqueId??-1)+'|'+m.position.asArray()+'|'+(m.rotationQuaternion?.asArray()||m.rotation.asArray())+'|'+m.scaling.asArray();
    if(!groups.has(k)) groups.set(k,[]); groups.get(k).push(m);
  }
  for(let list of groups.values()){
    if(list.length<2) continue;
    // Each part's copy has its own bind pose: a part joins the first one's
    // skeleton when its inverse bind matrices are the first's times one
    // fixed offset D (checked on every bone); its vertices are moved by D.
    const A=list[0].skeleton.bones.map(b=>b.getInvertedAbsoluteTransform()), Ainv0=A[0].clone().invert(), D=new Map();
    list=list.filter((m,j)=>{
      if(!j){ D.set(m,null); return true; }
      const B=m.skeleton.bones.map(b=>b.getInvertedAbsoluteTransform()); if(B.length!==A.length) return false;
      const d=B[0].multiply(Ainv0);
      for(let i=0;i<A.length;i++){ const t=d.multiply(A[i]).m, b=B[i].m; for(let k=0;k<16;k++) if(Math.abs(t[k]-b[k])>2e-3) return false; }
      D.set(m,d); return true;
    });
    if(list.length<2) continue;
    const parts=list.map(m=>{ const vd=BABYLON.VertexData.ExtractFromMesh(m,true,true); for(const k of ['uvs2','uvs3','uvs4','uvs5','uvs6','tangents']) vd[k]=null; const d=D.get(m); if(d){ vd.transform(d); if(d.determinant()<0) for(let i=0;i<vd.indices.length;i+=3){ const t=vd.indices[i+1]; vd.indices[i+1]=vd.indices[i+2]; vd.indices[i+2]=t; } } return vd; });
    const kinds=['normals','uvs','colors','matricesIndicesExtra','matricesWeightsExtra'];
    for(const k of kinds) if(!parts.every(vd=>vd[k])) for(const vd of parts) vd[k]=null;
    const all=parts[0]; try{ all.merge(parts.slice(1),true); }catch(e){ console.warn('[merge] person parts',g.id,e); continue; }
    const a=list[0], mesh=new BABYLON.Mesh(g.id+'_body',state.scene);
    all.applyToMesh(mesh,false); mesh.sideOrientation=a.sideOrientation;   // glTF meshes carry their own winding (a new mesh's default showed the insides)
    mesh.parent=a.parent; mesh.position.copyFrom(a.position); if(a.rotationQuaternion) mesh.rotationQuaternion=a.rotationQuaternion.clone(); else mesh.rotation.copyFrom(a.rotation); mesh.scaling.copyFrom(a.scaling);
    mesh.skeleton=a.skeleton; mesh.numBoneInfluencers=Math.max(...list.map(m=>m.numBoneInfluencers||4)); mesh.material=a.material;
    mesh.metadata=a.metadata; mesh.isPickable=list.some(m=>m.isPickable); mesh.receiveShadows=a.receiveShadows; mesh.isVisible=list.some(m=>m.isVisible);
    addShadow(mesh); g.owned?.meshes.push(mesh);
    const spare=new Set(list.map(m=>m.skeleton).filter(sk=>sk!==a.skeleton));
    for(const m of list) m.dispose(false,false);
    // the other parts' skeleton copies are no longer drawn: one skeleton to update a frame, not eight
    for(const sk of spare) if(!state.scene.meshes.some(m=>m.skeleton===sk)){ sk.dispose(); if(g.owned?.skeletons) g.owned.skeletons=g.owned.skeletons.filter(x=>x!==sk); }
  }
}
function addPersonMouth(g){
  const sc=state.scene;
  const head=g.rigRoot?.getChildMeshes(false).find(m=>/_Head$/.test(m.name) && m.skeleton);
  const bone=head?.skeleton.bones.find(b=>/^head$/i.test(b.name)), node=bone?.getTransformNode();
  if(!head || !node) return;
  const P=head.getPositionData(true,true), UV=head.getVerticesData(BABYLON.VertexBuffer.UVKind); if(!P || !UV) return;
  const wm=head.getWorldMatrix(), pts=[], eyes=[], skin=[];
  for(let i=0;i<P.length/3;i++){
    const w=BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(P[i*3],P[i*3+1],P[i*3+2]),wm), u=UV[i*2], v=UV[i*2+1];
    pts.push(w);
    if(v<.25 && u>=.25 && u<.375) eyes.push(w); else if(v<.25 && u<.125) skin.push(w);
  }
  if(eyes.length<4 || skin.length<10) return;
  const mean=a=>a.reduce((s,p)=>s.addInPlace(p),new BABYLON.Vector3()).scaleInPlace(1/a.length);
  const hc=mean(pts), ec=mean(eyes);
  const fwd=new BABYLON.Vector3(ec.x-hc.x,0,ec.z-hc.z).normalize(), side=BABYLON.Vector3.Cross(BABYLON.Axis.Y,fwd).normalize();
  const lat=p=>BABYLON.Vector3.Dot(p.subtract(ec),side);
  const sep=Math.max(.01,Math.abs(mean(eyes.filter(p=>lat(p)>0)).subtract(mean(eyes.filter(p=>lat(p)<=0))).length()||.05));
  const y=ec.y-.52*sep, near=skin.filter(p=>Math.abs(lat(p))<.3*sep && Math.abs(p.y-y)<.2*sep);
  if(!near.length) return;
  const front=near.reduce((a,p)=>BABYLON.Vector3.Dot(p,fwd)>BABYLON.Vector3.Dot(a,fwd)?p:a);
  const pos=new BABYLON.Vector3(ec.x,y,ec.z).addInPlace(fwd.scale(BABYLON.Vector3.Dot(front.subtract(ec),fwd)+.03*sep));
  if(!state.mouthMat){ const m=new BABYLON.PBRMaterial('person_mouth',sc); m.albedoColor=new BABYLON.Color3(.12,.03,.03); m.roughness=.6; m.metallic=0; m.maxSimultaneousLights=8; state.mouthMat=m; }
  const mouth=BABYLON.MeshBuilder.CreateSphere(g.id+'_mouth',{diameter:1,segments:10},sc);
  mouth.material=state.mouthMat; mouth.isPickable=false; mouth.metadata={ownerId:g.id};
  // orientation and size in world terms, converted into the head bone's space
  const inv=node.getWorldMatrix().clone().invert(), sc3=new BABYLON.Vector3(); node.getWorldMatrix().decompose(sc3);
  const toLocalDir=d=>BABYLON.Vector3.TransformNormal(d,inv).normalize();
  mouth.parent=node; mouth.position=BABYLON.Vector3.TransformCoordinates(pos,inv);
  mouth.rotationQuaternion=BABYLON.Quaternion.FromLookDirectionLH(toLocalDir(fwd),toLocalDir(BABYLON.Axis.Y));
  const k=1/(sc3.x||1), W=.42*sep*k, D=.12*sep*k, H0=.05*sep*k, H1=.42*sep*k;
  mouth.scaling.set(W,H0,D);
  g.owned?.meshes.push(mouth);
  g.mouth={influence:0,apply(){ mouth.scaling.y=H0+(H1-H0)*this.influence; }};
}
function findHeadNodes(g){
  if(g._headNodes) return g._headNodes;
  const nodes=[];
  if(g.rigRoot){
    for(const n of [g.rigRoot,...g.rigRoot.getDescendants(false)]){
      if(n.name && /head/i.test(n.name) && !/headphone/i.test(n.name)) nodes.push(n);
    }
  }
  g._headNodes=nodes;
  return nodes;
}
// Find named bones on any supported rig (Meshy PascalCase or KayKit lowercase)
function findBones(g){
  if(g._bones) return g._bones;
  const b={};
  if(g.rigRoot){
    const map={head:['Head','head'],neck:['neck','Neck'],hips:['Hips','hips'],spine:['Spine01','Spine','spine'],chest:['Spine02','chest'],armL:['LeftArm','upperarm.l','UpperArm.L'],armR:['RightArm','upperarm.r','UpperArm.R'],forearmL:['LeftForeArm','lowerarm.l','LowerArm.L'],forearmR:['RightForeArm','lowerarm.r','LowerArm.R'],handL:['LeftHand','hand.l','Wrist.L'],handR:['RightHand','hand.r','Wrist.R'],legL:['LeftUpLeg','upperleg.l'],legR:['RightUpLeg','upperleg.r'],shinL:['LeftLeg','lowerleg.l'],shinR:['RightLeg','lowerleg.r'],root:['Armature','root']};
    const all=[g.rigRoot,...g.rigRoot.getDescendants(false)];
    for(const key of Object.keys(map)){
      for(const nm of map[key]){ const hit=all.find(n=>n.name===nm); if(hit){ b[key]=hit; break; } }
    }
  }
  g._bones=b;
  console.log('[character bones]', g.id, 'found:', Object.keys(b).join(',') || 'NONE');
  return b;
}
// Capture a bone's rest transform once, so procedural emotes compose on top
// of the rest pose and can be restored cleanly afterwards.
function boneRest(bone){
  if(!bone._rest){
    bone._rest={
      q: bone.rotationQuaternion ? bone.rotationQuaternion.clone() : null,
      r: bone.rotation ? bone.rotation.clone() : null,
      p: bone.position ? bone.position.clone() : null
    };
  }
  return bone._rest;
}
function restoreBone(bone){
  if(!bone || !bone._rest) return;
  if(bone._rest.q){ bone.rotationQuaternion = bone.rotationQuaternion || new BABYLON.Quaternion(); bone.rotationQuaternion.copyFrom(bone._rest.q); }
  if(bone._rest.r){ bone.rotation.copyFrom(bone._rest.r); }
  if(bone._rest.p){ bone.position.copyFrom(bone._rest.p); }
}
// Procedural emote fallback: drive bones directly when no matching rig clip exists
function updateProceduralEmote(g,dt){
  if(g.emote==null || g.emoteTime==null) return;
  g.emoteTime+=dt;
  const t=g.emoteTime, b=findBones(g);
  if(!Object.keys(b).length){ g.emote=null; g.emoteTime=null; return; }
  const damp=Math.min(1,t*6);
  const endT={dance:3.2,laugh:2.2,sit:4.0,wave:1.8,clap:2.2,cheer:2.6,sleep:5.0,bow:1.8,read:4.0,reach:1.5,look:1.8}[g.emote]||2.5;
  const fade=t>endT-.4 ? Math.max(0,(endT-t)/.4) : 1;
  const k=damp*fade;
  // Compose rest * delta as quaternions; GLB bones ignore .rotation when
  // rotationQuaternion is set, so we always write the quaternion.
  const R=(bone,x=0,y=0,z=0)=>{
    if(!bone) return;
    const rest=boneRest(bone);
    const dq=BABYLON.Quaternion.RotationYawPitchRoll(y*k,x*k,z*k);
    const base=rest.q || BABYLON.Quaternion.RotationYawPitchRoll(rest.r.y,rest.r.x,rest.r.z);
    bone.rotationQuaternion=base.multiply(dq);
  };
  const P=(bone,dy)=>{
    if(!bone) return;
    const rest=boneRest(bone);
    bone.position.y=rest.p.y + dy*k;
  };
  if(g.emote==='dance'||g.emote==='cheer'){
    const s=Math.sin(t*7);
    R(b.armL,0,0, 1.9+s*.45); R(b.armR,0,0,-1.9-s*.45);
    R(b.forearmL,-.25-.15*s); R(b.forearmR,-.25+.15*s);
    R(b.head,0,Math.sin(t*3.5)*.25,0);
    R(b.spine,0,Math.sin(t*3.5)*.12,0);
    // Bounce the whole character via the armature/root instead of a skinned
    // hips bone (hips translation only moves the bone, not the visual mesh).
    if(b.root){ const rest=boneRest(b.root); b.root.position.y=rest.p.y + Math.abs(Math.sin(t*7))*.12*k; }
  } else if(g.emote==='wave'){
    R(b.armR,0,0,-2.2); R(b.forearmR,0,0,Math.sin(t*9)*.55);
    R(b.head,0,-.25,0);
  } else if(g.emote==='laugh'){
    const s=Math.sin(t*11);
    R(b.head,-.28+.1*s,0,0);
    R(b.spine,-.06+.04*s,0,0);
    R(b.armL,0,0,.5); R(b.armR,0,0,-.5);
  } else if(g.emote==='clap'){
    const s=Math.abs(Math.sin(t*8));
    R(b.armL,0,0,1.25-.55*s); R(b.armR,0,0,-1.25+.55*s);
    R(b.forearmL,-1.1); R(b.forearmR,-1.1);
  } else if(g.emote==='sit'){
    R(b.legL,-1.35); R(b.legR,-1.35); R(b.shinL,1.3); R(b.shinR,1.3);
    // Lower the entire character so the butt visually meets the ground.
    if(b.root){ const rest=boneRest(b.root); b.root.position.y=rest.p.y - .28*k; }
  } else if(g.emote==='sleep'){
    R(b.head,.42,0,.3);
    R(b.spine,.3,0,0);
    if(b.root){ const rest=boneRest(b.root); b.root.position.y=rest.p.y - .08*k + Math.sin(t*1.2)*.015; }
  } else if(g.emote==='bow'){
    const p=Math.sin(Math.min(1,t/.9)*Math.PI);
    R(b.spine,.75*p,0,0); R(b.chest,.35*p,0,0); R(b.head,.25*p,0,0);
  } else if(g.emote==='read'){
    // Natural browsing/reading: slight attentive lean, head scans left-to-right, right hand gently raised to touch/turn pages
    const scan=Math.sin(t*1.5)*.26, touchPulse=Math.sin(t*2.1)*.12;
    R(b.spine,.06,0,0); R(b.chest,.06,scan*.2,0);
    R(b.head,.16,scan,.04*Math.cos(t*1.5));
    R(b.armR,-.75+touchPulse,-.2,-.35); R(b.forearmR,-.65-touchPulse*.5,0,0);
    R(b.armL,-.28,.15,.22); R(b.forearmL,-.4,0,0);
  } else if(g.emote==='reach'){
    // Reach out and touch something in front
    const p=Math.sin(Math.min(1,t/1.5)*Math.PI);
    R(b.chest,.1*p,-.14*p,0); R(b.head,.08*p,-.08*p,0);
    R(b.armR,-1.15*p,-.15*p,-.25*p); R(b.forearmR,-.22*p,0,0);
  } else if(g.emote==='look'){
    // Look around attentively
    const s=Math.sin(t*2.6);
    R(b.head,-.04+Math.abs(s)*.06,s*.44,s*.06);
    R(b.chest,0,s*.14,0);
  }
  if(t>=endT){
    for(const key of Object.keys(b)) restoreBone(b[key]);
    g.emote=null; g.emoteTime=null;
    if(g.anim!=='talk'){ g.anim='idle'; playRig(g,'idle',true); }
  }
}
async function createKayKitCharacter(scene,id,pos,file,label){
  const res=await BABYLON.SceneLoader.ImportMeshAsync('',CHAR_ASSET,file,scene);
  const root=new BABYLON.TransformNode(id,scene);
  root.position.copyFrom(pos); root.scaling.setAll(1.29);
  const importedRoot=res.meshes.find(m=>m.name==='__root__') || res.meshes[0];
  importedRoot.parent=root; importedRoot.position.set(0,0,0); importedRoot.rotationQuaternion=null; importedRoot.rotation.set(0,Math.PI,0);
  for(const mesh of res.meshes){ mesh.receiveShadows=true; mesh.isPickable=true; mesh.metadata={ownerId:id}; addShadow(mesh); }
  applyClayLookToMeshes(res.meshes,scene);
  const collider=BABYLON.MeshBuilder.CreateBox(id+'_collider',{width:.66,height:1.35,depth:.58},scene);
  collider.position.copyFrom(root.position); collider.position.y+=.68; collider.isVisible=false; collider.metadata={ownerId:id};
  const agg=addBody(collider,'dynamic','BOX',1.25,{friction:.92,restitution:.02});
  agg?.body?.setMotionType?.(BABYLON.PhysicsMotionType.ANIMATED);
  const rigAnimsK=cloneAnimGroupsForRig(root,id);
  const character={id,root,collider,agg,selected:false,anim:'idle',t:Math.random()*10,dir:new BABYLON.Vector3(0,0,-1),style:label,traits:{fireball:78,obedience:48},rigged:true,rigRoot:importedRoot,rigAnims:rigAnimsK,
    owned:{meshes:[...res.meshes],skeletons:[...(res.skeletons||[])],groups:[...(res.animationGroups||[]),...Object.values(rigAnimsK)]},rigMode:null,activeRigAnim:null,cosmetic:{},logicalPos:new BABYLON.Vector3(pos.x,0,pos.z)};
  playRig(character,'idle',true);
  state.characters.push(character);
  const animCount=Object.keys(character.rigAnims||{}).length;
  log(id+' rig anims available: '+animCount);
  debugRigAnims(character);
  return character;
}
async function createGeneratedCritter(scene,id,pos){
  // Meshy's neutral rig already contains a subtle idle clip; walking is loaded as a
  // second container and retargeted by matching the generated skeleton node names.
  // ?v busts browser caches of the model; bump it whenever the GLB changes
  // (20261010: right-hand vertices re-weighted off the hips/thigh).
  // (20261031: a .1k copy with 1024 px textures for medium and light, tablefolkAsset)
  const idleRes=await BABYLON.SceneLoader.ImportMeshAsync('',TABLEFOLK_ASSET,(window.tablefolkAsset?.('critter_rigged.glb')||'critter_rigged.glb')+'?v=20261031a',scene,null,'.glb');
  const root=new BABYLON.TransformNode(id,scene);
  root.position.copyFrom(pos); root.scaling.setAll(.87);
  const importedRoot=idleRes.meshes.find(m=>m.name==='__root__') || idleRes.meshes[0];
  // New imported PBR materials arrive after startup's global material pass.
  // Keep their shader layout conservative too. Four is Babylon's portable
  // WebGPU default; practicals are selected per mesh below.
  for(const material of new Set(idleRes.meshes.map(m=>m.material).filter(Boolean))){
    if(material instanceof BABYLON.PBRMaterial) material.maxSimultaneousLights=8;
  }
  importedRoot.parent=root; importedRoot.position.set(0,0,0);
  // Meshy exports this character facing local +Z; root yaw zero therefore faces north visually.
  importedRoot.rotationQuaternion=null; importedRoot.rotation.set(0,0,0);
  let mouth=null;
  for(const mesh of idleRes.meshes){
    mesh.receiveShadows=true; mesh.isPickable=true; mesh.metadata={ownerId:id}; addShadow(mesh); applyClayLook(mesh.material,scene);
    if(mesh.name===MOUTH_MESH.name && mesh.getTotalVertices()===MOUTH_MESH.verts) mouth=addMouthMorph(mesh,scene);
    if(mesh.material){
      // Keep the clay matte, but avoid forcing it so rough that every highlight disappears.
      if('roughness' in mesh.material) mesh.material.roughness=.24;
      if('metallic' in mesh.material) mesh.material.metallic=0;
      if('environmentIntensity' in mesh.material) mesh.material.environmentIntensity=.85;
      if('directIntensity' in mesh.material) mesh.material.directIntensity=1.0;
      // Clamp any baked emissive (the cyan ear-arcs glow like neon under night lighting)
      if('emissiveColor' in mesh.material && mesh.material.emissiveColor){ const e=mesh.material.emissiveColor; e.scaleToRef(0.12,e); }
      // Tint the pale mint clay toward goblin green to match the mockup
      if('albedoColor' in mesh.material && mesh.material.albedoColor){ const a=mesh.material.albedoColor; a.set(a.r*.72,a.g*.95,a.b*.68); }
      mesh.material.backFaceCulling=false;
    }
  }
  // Everything this character imported, so clearWorld can free it (each
  // spawn loads its own GLBs with 2048px textures; without this, every
  // scenario restart leaked ~7 textures, 2 skeletons and 3 animation groups
  // until the browser ran out of GPU memory).
  const owned={meshes:[...idleRes.meshes],skeletons:[...(idleRes.skeletons||[])],groups:[...(idleRes.animationGroups||[])]};
  const rigAnims={};
  const idle=idleRes.animationGroups?.[0];
  if(idle){ idle.name='Idle_A'; idle.stop(); rigAnims.Idle_A=idle; }
  try{
    const walkRes=await BABYLON.SceneLoader.ImportMeshAsync('',TABLEFOLK_ASSET,'critter_walking.glb',scene);
    const targetMap=descendantsByName(root);
    const sourceWalk=walkRes.animationGroups?.[0];
    if(sourceWalk){
      const walk=sourceWalk.clone(id+'_Walking_A',oldTarget=>targetMap.get(oldTarget.name)||null);
      if(walk){ walk.name='Walking_A'; walk.stop(); rigAnims.Walking_A=walk; }
    }
    for(const g of walkRes.animationGroups||[]) g.stop();
    owned.meshes.push(...walkRes.meshes); owned.skeletons.push(...(walkRes.skeletons||[])); owned.groups.push(...(walkRes.animationGroups||[]));
    if(rigAnims.Walking_A) owned.groups.push(rigAnims.Walking_A);
    // Keep the source hierarchy alive (but invisible): Babylon cloned animation
    // targets can share transform/skeleton internals with this imported source.
    // Its meshes are never drawn: their materials and two 2048 px textures
    // (about 42 MB of GPU memory per critter) go now.
    for(const m of walkRes.meshes||[]){ m.setEnabled(false); m.isVisible=false; m.isPickable=false; if(m.material){ try{ m.material.dispose(false,true); }catch{} m.material=null; } }
  }catch(e){ console.warn('generated character walk animation failed to load',e); }
  const collider=BABYLON.MeshBuilder.CreateBox(id+'_collider',{width:.72,height:1.42,depth:.66},scene);
  collider.position.copyFrom(root.position); collider.position.y+=.72; collider.isVisible=false; collider.metadata={ownerId:id};
  const agg=addBody(collider,'dynamic','BOX',1.25,{friction:.92,restitution:.02});
  agg?.body?.setMotionType?.(BABYLON.PhysicsMotionType.ANIMATED);
  // Do not add per-character scene lights here. Babylon compiles every light
  // affecting a PBR material into that material's vertex pipeline; two lights
  // per spawned character pushed WebGPU over its 12-uniform-buffer stage limit.
  // The shared key/rim/fill/practical lights already model every character.
  const character={id,root,collider,agg,selected:false,anim:'idle',t:Math.random()*10,dir:new BABYLON.Vector3(0,0,-1),style:'critter',traits:{fireball:40,obedience:52},rigged:true,rigRoot:importedRoot,rigAnims,mouth,owned,rigMode:null,activeRigAnim:null,cosmetic:{},stepDistance:.72,logicalPos:new BABYLON.Vector3(pos.x,0,pos.z)};
  playRig(character,'idle',true); state.characters.push(character); debugRigAnims(character); return character;
}
async function createAgentCast(scene){
  try{
    await initKayKitAnimationSources(scene);
    await createKayKitCharacter(scene,'gib',new BABYLON.Vector3(-1,.06,-.7),'Rogue_Hooded.glb','rogue');
    await createKayKitCharacter(scene,'momo',new BABYLON.Vector3(.45,.06,-.55),'Mage.glb','mage');
    await createKayKitCharacter(scene,'zap',new BABYLON.Vector3(1.2,.06,.15),'Ranger.glb','ranger');
    log('KayKit Adventurers loaded as real rigged characters');
    return true;
  }catch(e){ console.warn('KayKit character load failed; falling back to procedural characters',e); log('KayKit character load failed; using procedural characters'); return false; }
}

async function tryLoadRiggedCharacter(scene){
  // Drop a humanoid GLB here later: /assets/models/characters/critter_humanoid.glb
  // v9 keeps the primitive characters as fallback, but the loader/animation mapping is ready.
  try{
    const result=await BABYLON.SceneLoader.ImportMeshAsync('', ASSET_BASE+'models/characters/', 'critter_humanoid.glb', scene);
    const root=new BABYLON.TransformNode('rigged_critter_preview_root',scene);
    root.position.set(-.25,(state.terrainTopY??0)+0.02,-1.25); root.scaling.setAll(.72);
    for(const mesh of result.meshes){ mesh.parent=root; mesh.receiveShadows=true; addShadow(mesh); }
    applyClayLookToMeshes(result.meshes,scene);
    if(result.animationGroups?.length){ result.animationGroups[0].start(true); }
    log('loaded rigged humanoid character: assets/models/characters/critter_humanoid.glb');
    return root;
  }catch(e){
    log('rigged character slot empty; using procedural characters for now');
    return null;
  }
}

function addShadow(mesh){
  if(!mesh) return;
  mesh.receiveShadows=true;
  if(state.shadow){ try { state.shadow.addShadowCaster(mesh,true); } catch{} }
  for(const shadow of state.extraShadows||[]){ try { shadow.addShadowCaster(mesh,true); } catch{} }
}
function registerAllShadowMeshes(scene){
  if(!state.shadow) return;
  for(const mesh of scene.meshes){
    if(!mesh || mesh.isDisposed?.() || mesh.name==='hd_sea' || /^sky_/.test(mesh.name)) continue;
    mesh.receiveShadows=true;
    try { state.shadow.addShadowCaster(mesh,true); } catch{}
  }
}
function addBody(mesh,motion,shape='BOX',mass=1,opts={}){ if(!BABYLON.PhysicsBody) return null; const agg=new BABYLON.PhysicsAggregate(mesh,BABYLON.PhysicsShapeType[shape],{mass,friction:opts.friction??.82,restitution:opts.restitution??.08},state.scene); if(motion==='static') agg.body.setMotionType(BABYLON.PhysicsMotionType.STATIC); return agg; }
function tag(mesh,type,extra={}){ state.meta.set(mesh,{type,state:extra.state||'intact',material:extra.material||type,tileMaterial:extra.tileMaterial||null,health:extra.health??2,interactive:extra.interactive!==false,zone:extra.zone||'world',flammable:!!extra.flammable, soft:!!extra.soft, ...(extra.decor?{decor:true}:{}), ...(extra.foot?{foot:extra.foot}:{}), ...(extra.solid?{solid:true}:{})}); mesh.metadata=state.meta.get(mesh); return mesh; }
function meta(mesh){ const m=state.meta.get(mesh)||mesh?.metadata; if(m?.proxy) return state.meta.get(m.proxy)||m.proxy.metadata; return m; }
function logicalTarget(mesh){ const m=state.meta.get(mesh)||mesh?.metadata; return m?.proxy || mesh; }
function disposeWorldObject(mesh){
  if(!mesh) return;
  const mm=meta(mesh);
  try{ mm?.cleanup?.(); }catch(e){ console.warn('object cleanup failed',e); }
  try{ mesh.physicsBody?.dispose?.(); }catch{}
  // Notes own unique GPU resources. Shared world materials/textures must not be disposed.
  if(mm?.ownsMaterial){
    try{ mesh.material?.dispose?.(false,true); }catch{}
  }
  const wasTabletopWall=mm?.type==='wall' && mm?.tabletop;
  state.meta.delete(mesh);
  // Dispose the object's own materials (e.g. per-import GLB ones) but never a
  // shared world material: disposing state.materials.stone with one broken
  // wall used to break every other wall's material.
  const shared=new Set([...(state.sharedAssetMats||[]),...Object.values(state.materials||{}),state.lampPoolMat,state.lampPoolWarmMat,...Object.values(state.wallMats||{}),...Object.values(state.modernMats||{})].filter(Boolean));
  const own=new Set();
  for(const m of [mesh,...(mesh.getChildMeshes?.(false)||[])]) if(m.material && !shared.has(m.material)) own.add(m.material);
  try{ mesh.dispose?.(false,false); }catch{}
  for(const m of own) disposeOwnMaterial(m);
  if(wasTabletopWall) scheduleWallRebuild();
}

function damage(mesh,amount=1,kind='hit'){
  const m=meta(mesh); if(!m || !m.interactive) return;
  m.health-=amount;
  if(kind==='fire') { m.state='burned'; if(mesh.material!==state.materials.burned) mesh.material=state.materials.burned; emitBadge(mesh,'scorch'); }
  else if(m.health<=1 && m.state==='intact') { m.state='cracked'; if(state.materials.cracked) mesh.material=state.materials.cracked; emitBadge(mesh,'crack'); }
  if(m.type==='wall' && m.tabletop) scheduleWallRebuild();
  if(m.health<=0) breakObject(mesh,kind);
}
function breakObject(mesh,kind='hit'){
  const m=meta(mesh); if(!m || m.state==='broken') return; m.state='broken'; emitBadge(mesh,kind==='fire'?'poof':'bonk');
  const p=mesh.getAbsolutePosition().clone(); const material=mesh.material; const count=m.type==='wall'?7:5;
  disposeWorldObject(mesh); state.props=state.props.filter(x=>x!==mesh); state.blocks=state.blocks.filter(x=>x!==mesh);
  for(let i=0;i<count;i++){ const s=BABYLON.MeshBuilder.CreateBox('rubble_'+m.type,{size:.18+Math.random()*.22},state.scene); s.position=p.add(new BABYLON.Vector3((Math.random()-.5)*.55,.2+Math.random()*.4,(Math.random()-.5)*.55)); s.rotation.set(Math.random(),Math.random(),Math.random()); s.material=material||state.materials.stone; addBody(s,'dynamic','BOX',.18,{restitution:.18}); addShadow(s); tag(s,'rubble',{health:1,interactive:false}); const v=new BABYLON.Vector3(Math.random()-.5,.6,Math.random()-.5).scale(1.8); s.physicsBody?.applyImpulse(v,s.position); setTimeout(()=>disposeWorldObject(s),8500); }
}
function impulse(mesh,from,power,up=.25){ if(!mesh?.physicsBody) return; const dir=mesh.getAbsolutePosition().subtract(from); if(dir.length()<.001) dir.set(Math.random()-.5,0,Math.random()-.5); dir.y=up; dir.normalize(); mesh.physicsBody.applyImpulse(dir.scale(power),mesh.getAbsolutePosition()); }
function emitBadge(target,text){
  // the others' badges ("+1 bread") follow the activity bubbles' rule, at most one a second and a half each
  if(target?.root && target!==state.playerAvatar && state.characters?.includes(target) && activityMode()!=='all' && !NOTEWORTHY.test(text)){
    if(activityMode()==='off' || !(focusedOn(target) || nearOnScreen(target)) || performance.now()-(target._badgeAt||0)<1500) return;
    target._badgeAt=performance.now();
  }
  const div=document.createElement('div'); div.className='badge'; div.textContent=text; document.body.appendChild(div); const node=target.root||target; state.badges.push({div,node,ttl:1.05,vy:-28}); }
function lowPolyBlob(name,scene,rx=.5,ry=.6,rz=.4,rings=5,seg=8){ const positions=[],indices=[],normals=[],uvs=[]; for(let r=0;r<=rings;r++){ const v=r/rings,phi=-Math.PI/2+v*Math.PI,y=Math.sin(phi)*ry,cr=Math.cos(phi); const wob=1+(r%2?.06:-.025); for(let s=0;s<seg;s++){ const u=s/seg,th=u*Math.PI*2; positions.push(Math.cos(th)*rx*cr*wob*(1+.04*Math.sin(3*th)),y,Math.sin(th)*rz*cr*wob*(1+.04*Math.cos(2*th))); uvs.push(u,v); } } for(let r=0;r<rings;r++) for(let s=0;s<seg;s++){ const a=r*seg+s,b=r*seg+(s+1)%seg,c=(r+1)*seg+s,d=(r+1)*seg+(s+1)%seg; indices.push(a,c,b,b,c,d); } BABYLON.VertexData.ComputeNormals(positions,indices,normals); const vd=new BABYLON.VertexData(); vd.positions=positions; vd.indices=indices; vd.normals=normals; vd.uvs=uvs; const mesh=new BABYLON.Mesh(name,scene); vd.applyToMesh(mesh); return mesh; }
function createCrystal(name,scene,height=1.1,radius=.25){ const pts=[],idx=[],uv=[],seg=6; pts.push(0,height/2,0); uv.push(.5,0); pts.push(0,-height/2,0); uv.push(.5,1); for(let i=0;i<seg;i++){ const th=i/seg*Math.PI*2; pts.push(Math.cos(th)*radius,0,Math.sin(th)*radius); uv.push(i/seg,.5); } for(let i=0;i<seg;i++){ const a=2+i,b=2+(i+1)%seg; idx.push(0,a,b,1,b,a); } const normals=[]; BABYLON.VertexData.ComputeNormals(pts,idx,normals); const vd=new BABYLON.VertexData(); vd.positions=pts; vd.indices=idx; vd.normals=normals; vd.uvs=uv; const m=new BABYLON.Mesh(name,scene); vd.applyToMesh(m); return m; }
function addToScene(mesh,material,body={}){ if(material) mesh.material=material; if(body.shape) addBody(mesh,body.motion||'dynamic',body.shape,body.mass??1,body); addShadow(mesh); return mesh; }
function createCritter(scene,id,pos,palette,style='goblin'){
  const root=new BABYLON.TransformNode(id,scene); root.position.copyFrom(pos); root.scaling.setAll(1.5);
  const clay=palette.clay||state.materials.critter;
  // A compact, deliberate silhouette: pear body, clear face, grounded feet.
  const body=lowPolyBlob(id+'_body',scene,.37,.43,.31,5,9); body.parent=root; body.position.y=.49; body.material=clay; addShadow(body);
  const head=lowPolyBlob(id+'_head',scene,style==='bot'?.32:.37,.30,style==='bot'?.31:.32,5,9); head.parent=root; head.position.y=1.02; head.material=style==='bot'?state.materials.bot:clay; addShadow(head);
  const muzzle=lowPolyBlob(id+'_muzzle',scene,.25,.14,.075,3,8); muzzle.parent=root; muzzle.position.set(0,.94,-.302); muzzle.material=palette.belly; addShadow(muzzle);
  const belly=lowPolyBlob(id+'_belly',scene,.235,.245,.055,4,9); belly.parent=root; belly.position.set(0,.48,-.294); belly.material=palette.belly; addShadow(belly);
  const footL=lowPolyBlob(id+'_footL',scene,.17,.085,.22,3,7); footL.parent=root; footL.position.set(-.17,.10,-.055); footL.material=palette.dark; addShadow(footL); const footR=footL.clone(id+'_footR'); footR.parent=root; footR.position.x=.17; addShadow(footR);
  const armL=lowPolyBlob(id+'_armL',scene,.085,.245,.09,4,7); armL.parent=root; armL.position.set(-.37,.56,0); armL.rotation.z=.24; armL.material=clay; addShadow(armL); const armR=armL.clone(id+'_armR'); armR.parent=root; armR.position.x=.37; armR.rotation.z=-.24; addShadow(armR);
  // Eyes are inset into the face instead of floating beyond its sides.
  const eyeMat=colorMat(scene,id+'_eye',new BABYLON.Color3(.96,.93,.78)); const pupilMat=colorMat(scene,id+'_pupil',new BABYLON.Color3(.025,.032,.028));
  for(const x of [-.105,.105]){
    const e=BABYLON.MeshBuilder.CreateSphere(id+'_eye',{diameter:.145,segments:10},scene); e.parent=root; e.position.set(x,1.075,-.302); e.scaling.set(.90,1.08,.62); e.material=eyeMat; addShadow(e);
    const p=BABYLON.MeshBuilder.CreateSphere(id+'_pupil',{diameter:.062,segments:8},scene); p.parent=root; p.position.set(x,1.067,-.348); p.scaling.z=.45; p.material=pupilMat;
  }
  const browMat=palette.dark;
  for(const x of [-.105,.105]){ const brow=BABYLON.MeshBuilder.CreateBox(id+'_brow',{width:.13,height:.025,depth:.025},scene); brow.parent=root; brow.position.set(x,1.17,-.326); brow.rotation.z=x<0?-.10:.10; brow.material=browMat; }
  const hat=BABYLON.MeshBuilder.CreateCylinder(id+'_hat',{diameterTop:style==='mushroom'?.60:.31,diameterBottom:style==='mushroom'?.82:.54,height:style==='mushroom'?.17:.21,tessellation:10},scene); hat.parent=root; hat.position.y=1.315; hat.material=style==='mushroom'?state.materials.mushroom:palette.hat; addShadow(hat);
  const pack=BABYLON.MeshBuilder.CreateBox(id+'_backpack',{width:.31,height:.36,depth:.12},scene); pack.parent=root; pack.position.set(0,.61,.29); pack.material=state.materials.canvas; addShadow(pack);
  // A readable staff rather than a detached toothpick.
  const wand=BABYLON.MeshBuilder.CreateCylinder(id+'_wand',{height:.92,diameter:.055,tessellation:7},scene); wand.parent=root; wand.position.set(.43,.55,-.12); wand.rotation.x=.10; wand.rotation.z=-.08; wand.material=state.materials.darkwood; addShadow(wand);
  const gem=createCrystal(id+'_wandgem',scene,.23,.085); gem.parent=root; gem.position.set(.46,1.04,-.165); gem.rotation.z=-.08; gem.material=state.materials.magic; addShadow(gem);
  const collider=BABYLON.MeshBuilder.CreateBox(id+'_collider',{width:.72,height:1.18,depth:.68},scene); collider.position.copyFrom(root.position); collider.position.y+=.62; collider.isVisible=false; const agg=addBody(collider,'dynamic','BOX',1.2,{friction:.9,restitution:.02});
  const character={id,root,body,head,arms:[armL,armR],feet:[footL,footR],collider,agg,selected:false,anim:'idle',t:Math.random()*10,dir:new BABYLON.Vector3(0,0,-1),style,traits:{fireball:82,obedience:45},cosmetic:{hat,pack,wand,gem,muzzle}};
  state.characters.push(character); return character;
}
function forceBodyTransform(mesh,pos){
  if(!mesh) return;
  mesh.position.copyFrom(pos);
  const q=mesh.rotationQuaternion || BABYLON.Quaternion.FromEulerAngles(mesh.rotation.x||0,mesh.rotation.y||0,mesh.rotation.z||0);
  try{ mesh.physicsBody?.setTargetTransform?.(pos,q); }catch{}
  try{ mesh.physicsBody?.setPrestepType?.(BABYLON.PhysicsPrestepType.ACTION); }catch{}
}
// Where a body is seen: on a walk logicalPos is still where it set out, until it arrives: up to thirty metres from the body
// (talking, hearing, handing things over and bumping go by this; the next step's planning by logicalPos).
const bodyPos=g=>(g.turnMove && g.root ? g.root.position : g.logicalPos)||g.root?.position;
function setCharacterLogicalPosition(g,pos){
  if(!g) return;
  g.logicalPos = new BABYLON.Vector3(pos.x, 0, pos.z);
  if(g.root){ g.root.position.x=g.logicalPos.x; g.root.position.z=g.logicalPos.z; g.root.position.y=(state.terrainTopY??0)+floorLiftAt(g.logicalPos.x,g.logicalPos.z); }
  if(g.collider){
    const cpos=new BABYLON.Vector3(g.logicalPos.x,(state.terrainTopY??0)+.74,g.logicalPos.z);
    forceBodyTransform(g.collider,cpos);
    g.collider.physicsBody?.setMotionType?.(BABYLON.PhysicsMotionType.ANIMATED);
    zeroMeshMotion(g.collider);
  }
}
// Is there island top under (x,z)? The HD island is irregular (bays, noses,
// stepped ledges) and the invisible physics_ground is just the WORLD
// rectangle, so ask the visible top meshes. The ray stops .25 below the
// plateau, so the lower grass ledges count as a drop. Terrain is static, so
// results are cached per 1/4 tile.
const GROUND_MESH=/^(hd_island_|voxel_island)/;
const groundCache=new Map();
// Fast path: the HD island records its plateau tile centres (1x1 tiles), so
// "is there ground" is a lookup. Tiles centred on half-integers go in a grid
// map; the few off-grid terrace tiles are checked directly.
let plateauIndex=null;
function plateauGround(x,z){
  const tiles=state.plateauTiles; if(!tiles?.length) return null;
  if(!plateauIndex || plateauIndex.src!==tiles){
    const grid=new Set(), extra=[];
    for(const [cx,cz] of tiles){
      const fx=cx-.5, fz=cz-.5;
      if(Math.abs(fx-Math.round(fx))<1e-6 && Math.abs(fz-Math.round(fz))<1e-6) grid.add(Math.round(fx)+','+Math.round(fz)); else extra.push([cx,cz]);
    }
    plateauIndex={src:tiles,grid,extra};
  }
  // .51: the tiles overlap a hair (scaled 1.006), so seams count as ground.
  const at=(px,pz)=>plateauIndex.grid.has(Math.floor(px)+','+Math.floor(pz)) || plateauIndex.extra.some(([cx,cz])=>Math.abs(px-cx)<=.51 && Math.abs(pz-cz)<=.51);
  return [[0,0],[.15,0],[-.15,0],[0,.15],[0,-.15]].some(([ox,oz])=>at(x+ox,z+oz));
}
function hasGroundAt(x,z){
  if(state.boardCells) return [[0,0],[.15,0],[-.15,0],[0,.15],[0,-.15]].some(([ox,oz])=>state.boardCells.has(paintKey(x+ox,z+oz)));
  const fast=plateauGround(x,z); if(fast!==null) return fast;
  const key=Math.round(x*4)+','+Math.round(z*4);
  if(groundCache.has(key)) return groundCache.get(key);
  const top=state.terrainTopY??0, down=new BABYLON.Vector3(0,-1,0);
  const isGround=m=>GROUND_MESH.test(m.name) && m.isEnabled();
  // No terrain meshes at all (still loading / unusual build): never fall.
  const anyTerrain=!!state.scene?.meshes.some(m=>GROUND_MESH.test(m.name));
  // Tiles have 1.4cm seams between them; probe a small cross so a seam or a
  // tile corner never reads as a cliff.
  const ok=!anyTerrain || [[0,0],[.15,0],[-.15,0],[0,.15],[0,-.15]].some(([ox,oz])=>
    !!state.scene.pickWithRay(new BABYLON.Ray(new BABYLON.Vector3(x+ox,top+1,z+oz),down,1.25),isGround)?.hit);
  if(anyTerrain) groundCache.set(key,ok);
  return ok;
}
// Collision group of the invisible rectangular physics_ground. A falling character
// must not land on it where the real island has a bay cut out of it.
const GROUND_FILTER=2;
// Walked off the edge: hand the collider to Havok with the walking velocity
// plus a forward tumble, and let the rig follow it down into the sea.
function startFall(g,vel){
  if(g.falling || !g.collider?.physicsBody) return;
  const body=g.collider.physicsBody;
  delete g.turnMove;
  const held=state.held.get(g.id);
  if(held){ state.held.delete(g.id); endCarry(held,held.position.clone()); try{ held.physicsBody?.setLinearVelocity(vel); }catch{} }
  const yaw=BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y,yawForDir(g.dir));
  g.falling={t:0,yaw,splashed:false,mask:null};
  g.root.rotationQuaternion=yaw.clone();
  try{ g.falling.mask=body.shape.filterCollideMask; body.shape.filterCollideMask=(g.falling.mask & ~GROUND_FILTER)>>>0; }catch{}
  try{ body.setPrestepType?.(BABYLON.PhysicsPrestepType.TELEPORT); }catch{}
  body.setMotionType(BABYLON.PhysicsMotionType.DYNAMIC);
  state.scene.onAfterPhysicsObservable?.addOnce(()=>{ try{ body.setPrestepType?.(BABYLON.PhysicsPrestepType.DISABLED); }catch{} });
  try{
    body.setLinearVelocity(vel.add(new BABYLON.Vector3(0,.6,0)));
    // Pitch forward (head toward the walking direction): spinning about
    // Y x dir carries +Y toward dir.
    const axis=BABYLON.Vector3.Cross(BABYLON.Axis.Y,g.dir).normalize();
    body.setAngularVelocity(axis.scale(3.2+Math.random()*1.5));
  }catch{}
  g.anim='panic'; playRig(g,'panic',true);
  say(g,'wait where did the floor go');
}
function updateFall(g,dt){
  const f=g.falling, c=g.collider; f.t+=dt;
  const q=c.rotationQuaternion || BABYLON.Quaternion.FromEulerAngles(c.rotation.x,c.rotation.y,c.rotation.z);
  // The collider centre sits .74 above the feet; keep that offset in its frame.
  const off=new BABYLON.Vector3(0,-.74,0).applyRotationQuaternion(q);
  g.root.position.copyFrom(c.position.add(off));
  g.root.rotationQuaternion=q.multiply(f.yaw);
  const sea=state.seaLevel ?? ((state.terrainTopY??0)-1.85);
  if(!f.splashed && c.position.y<sea+.3){
    f.splashed=true; f.splashAt=f.t;
    try{ emitBadge(g,'splash'); }catch{}
    makeSplash(new BABYLON.Vector3(c.position.x,sea+.03,c.position.z));
    // Water drag: slow right down and sink.
    try{ c.physicsBody.setLinearDamping(4); c.physicsBody.setAngularDamping(3); }catch{}
  }
  if(f.splashed && f.t-f.splashAt>1.6) endFall(g);
}
// Expanding foam ring where a falling character hits the water.
function makeSplash(pos){
  const ring=BABYLON.MeshBuilder.CreateTorus('splash_ring',{diameter:.5,thickness:.06,tessellation:28},state.scene);
  ring.position.copyFrom(pos); ring.isPickable=false;
  const m=new BABYLON.StandardMaterial('splash_mat',state.scene);
  m.diffuseColor=new BABYLON.Color3(.85,.95,1); m.emissiveColor=new BABYLON.Color3(.45,.6,.7); m.disableLighting=false;
  ring.material=m; let t=0;
  const obs=state.scene.onBeforeRenderObservable.add(()=>{
    t+=state.engine.getDeltaTime()/1000;
    const s=1+t*5; ring.scaling.set(s,1,s); m.alpha=Math.max(0,1-t/1.1);
    if(t>1.1){ state.scene.onBeforeRenderObservable.remove(obs); ring.dispose(); m.dispose(); }
  });
}
// Washed back ashore at the last tile it stood on.
function endFall(g){
  const body=g.collider.physicsBody, mask=g.falling.mask;
  try{ body.setLinearDamping(0); body.setAngularDamping(.1); if(mask!=null) body.shape.filterCollideMask=mask; }catch{}
  zeroBody(body);
  g.collider.rotationQuaternion=BABYLON.Quaternion.Identity();
  delete g.falling;
  g.root.rotationQuaternion=null;
  setCharacterLogicalPosition(g,g.lastSafePos||new BABYLON.Vector3(0,0,0));
  // The ACTION prestep reads the collider's cached world matrix, which still
  // says "under the sea"; teleport the body for one step, then resume ACTION.
  g.collider.computeWorldMatrix(true);
  try{ body.setPrestepType(BABYLON.PhysicsPrestepType.TELEPORT); }catch{}
  state.scene.onAfterPhysicsObservable?.addOnce(()=>{ try{ body.setPrestepType(BABYLON.PhysicsPrestepType.ACTION); }catch{} });
  g.anim='idle'; playRig(g,'idle',true);
  say(g,'blub. I have returned from the sea');
  saveWorldState();
}
// Fixed HD scenery that objects must not be placed into (scenario layout).
const SCENERY_MESH=/^(hd_(house|tree|boulders|posts|rails|planks|decor_crate|edge_stones)|fire_|campfire)/;
// Blocked integer cells, built once by marking every cell that a scenery
// triangle covers between ankle and head height (canopies and the ground
// itself don't block). Raycasting per cell froze the tab.
let sceneryCells=null;
function buildSceneryCells(){
  const cells=new Set(), top=state.terrainTopY??0, lo=top+.06, hi=top+1.2, v=new BABYLON.Vector3();
  for(const m of state.scene.meshes){
    if(!SCENERY_MESH.test(m.name) || !m.isEnabled() || m.isVisible===false || !m.getVerticesData) continue;
    const pos=m.getVerticesData(BABYLON.VertexBuffer.PositionKind); if(!pos) continue;
    const idx=m.getIndices(); const wm=m.computeWorldMatrix(true);
    const n=pos.length/3, wx=new Float32Array(n), wy=new Float32Array(n), wz=new Float32Array(n);
    for(let i=0;i<n;i++){ BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(pos[i*3],pos[i*3+1],pos[i*3+2],wm,v); wx[i]=v.x; wy[i]=v.y; wz[i]=v.z; }
    const tri=(a,b,c)=>{
      const y0=Math.min(wy[a],wy[b],wy[c]), y1=Math.max(wy[a],wy[b],wy[c]);
      if(y1<lo || y0>hi) return;
      const x0=Math.round(Math.min(wx[a],wx[b],wx[c])), x1=Math.round(Math.max(wx[a],wx[b],wx[c]));
      const z0=Math.round(Math.min(wz[a],wz[b],wz[c])), z1=Math.round(Math.max(wz[a],wz[b],wz[c]));
      if(x1-x0>6 || z1-z0>6) return;   // a stray huge triangle is not an obstacle footprint
      for(let x=x0;x<=x1;x++) for(let z=z0;z<=z1;z++) cells.add(x+','+z);
    };
    if(idx) for(let i=0;i<idx.length;i+=3) tri(idx[i],idx[i+1],idx[i+2]); else for(let i=0;i+2<n;i+=3) tri(i,i+1,i+2);
  }
  return cells;
}
function sceneryAt(x,z){
  if(!sceneryCells) sceneryCells=buildSceneryCells();
  return sceneryCells.has(Math.round(x)+','+Math.round(z));
}
// Named scenery a scenario map can refer to ("near house").
function sceneryAnchors(){
  const out={};
  const centre=re=>{ const ms=state.scene.meshes.filter(m=>re.test(m.name)&&m.isEnabled()); if(!ms.length) return null; let x=0,z=0; for(const m of ms){ const c=m.getBoundingInfo().boundingBox.centerWorld; x+=c.x; z+=c.z; } return {x:x/ms.length,z:z/ms.length}; };
  const house=centre(/^hd_house$/); if(house) out.house=house;
  const fire=centre(/^fire_(log|stone)/); if(fire) out.campfire=fire;
  return out;
}
const FACING_DIRS={n:[0,0,-1],s:[0,0,1],e:[-1,0,0],w:[1,0,0]};
// model: a person from AVATAR_MODELS or FIGURES (e.g. 'woman', 'skeleton'); default the critter.
async function spawnAgent(id,x,z,facing='s',model){
  const pos=new BABYLON.Vector3(x,.06,z);
  let g;
  if(isPersonModel(model)){
    try{ g=await createPerson(id,new BABYLON.Vector3(x,state.terrainTopY??0,z),model,model); }
    catch(e){ console.warn('person model failed; using a critter',e); }
  }
  if(!g) try{ g=await createGeneratedCritter(state.scene,id,pos); }
  catch(e){ console.warn('generated character failed; using procedural fallback',e); g=createCritter(state.scene,id,pos,{hat:state.materials.hat1,belly:state.materials.belly1,dark:state.materials.foot},'goblin'); }
  setCharacterLogicalPosition(g,pos);
  const d=FACING_DIRS[String(facing||'s')[0].toLowerCase()]||FACING_DIRS.s;
  setCharacterFacing(g,new BABYLON.Vector3(...d));
  refreshAgentSelect();
  return g;
}
function makeObject(type,x,z,opts={}){
  const sc=state.scene;
  if(type==='barrel') return keepLoot(makeBarrel(sc,x,z),opts);
  if(type==='mushroom') return makeMushroom(sc,x,z);
  if(type==='lamp') return makeLamp(sc,x,z);
  // a note with a picture ("image": a wanted poster, a map, a drawing) shows it above its words
  if(type==='note') return makeNote(sc,x,z,opts.html || noteHtmlWithImage(opts),opts);
  if(type==='picture') return makePicture(sc,x,z,opts);
  if(type==='wall') return makeBlock(sc,x,z,!!opts.cracked);
  if(type==='door') return makeDoor(sc,x,z,opts);
  // books.js: a scenario's book, with its cover and spine
  if(type==='book' && opts.book && window.tablefolkBooks){ const b=window.tablefolkBooks.make(sc,x,z,opts); if(b) return b; }
  if(window.tablefolkScenery?.types.includes(type)) return window.tablefolkScenery.make(type,x,z,opts);
  if(ITEM_CATALOG[type]) return keepLoot(makeCatalogItem(sc,type,x,z,opts),opts);
  return makeCrate(sc,x,z);
}
// What a chest holds, a coin pile's gold, an item's name (play.js): kept in
// the object's opts, which saves and restores with it.
function keepLoot(m,opts){
  const mm=m&&meta(m); if(!mm) return m;
  const o={}; for(const k of ['gold','items','name','opened','left','book','on','shelf','stock','crop','tended','contents']) if(opts?.[k]!=null) o[k]=opts[k];
  if(Object.keys(o).length) mm.opts={...(mm.opts||{}),...o};
  return m;
}
function getObjects(){
  return state.props.concat(state.blocks).filter(m=>m && !m.isDisposed?.()).map(m=>{
    const mm=meta(m)||{}, p0=m.getAbsolutePosition?.()||m.position, p=mm.noteCell?{x:mm.noteCell[0],z:mm.noteCell[1]}:p0;
    const ry=mm.noteCell?0:(m.rotationQuaternion ? m.rotationQuaternion.toEulerAngles().y : (m.rotation?.y||0));
    return {mesh:m,type:mm.type||m.name,x:p.x,z:p.z,ry:Math.abs(ry)>.01?+ry.toFixed(3):0,state:mm.state||'intact',noteHtml:mm.noteHtml,noteText:mm.noteText,rim:!!mm.rim,...(mm.opts&&Object.keys(mm.opts).length?{opts:mm.opts}:{})};
  }).filter(o=>!['tile','hole'].includes(o.type));
}
function syncCharacter(g){
  // v14.1: authoritative character position is logical/grid position, not Havok momentum.
  // Otherwise the invisible physics body can snap the visual rig back to its old position after a turn.
  if(!g.collider || g.falling) return;
  if(!g.logicalPos) g.logicalPos=new BABYLON.Vector3(g.root.position.x,0,g.root.position.z);
  if(g.turnMove) return;
  setCharacterLogicalPosition(g,g.logicalPos);
}
function makeTile(scene,x,z,material='grass'){ const t=BABYLON.MeshBuilder.CreateBox('tile_'+material,{width:1,height:.06,depth:1},scene); t.position.set(x,-.065,z); t.material=state.materials[material+'Base']||state.materials[material]; t.receiveShadows=true; t.isPickable=true; tag(t,'tile',{interactive:false,tileMaterial:material}); state.tiles.push(t); return t; }
// Walls. 'tabletop' (default): tall thin stone sections like plastic D&D
// scenery, joined to neighbouring wall cells (straight runs, corners, T and
// cross junctions), rebuilt as a few merged meshes whenever walls change.
// 'block': the original short cube per cell. The game logic is the same for
// both: one static wall object per grid cell.
const WALL_H=1.1;
// Scenarios can scale wall height ("wallHeight": 2 = twice as tall); 1 = the
// tuned sandbox look. Builders below derive every course from wallH().
const wallH=()=>WALL_H*(state.wallHeightScale||1);
function makeBlock(scene,x,z,cracked=false){
  const top=state.terrainTopY??0, tabletop=(state.wallStyle||'tabletop')!=='block', s=state.wallHeightScale||1;   // tabletop or modern
  const b=tabletop ? BABYLON.MeshBuilder.CreateBox('wall',{width:.96,height:wallH(),depth:.96},scene)
                   : BABYLON.MeshBuilder.CreateBox('wall',{width:.96,height:.62*s,depth:.96},scene);
  b.position.set(x,top+(tabletop?wallH()/2:.31*s),z);
  addToScene(b,cracked?state.materials.cracked:state.materials.stone,{motion:'static',shape:'BOX',mass:0});
  tag(b,'wall',{health:cracked?1:3,material:'stone',state:cracked?'cracked':'intact'});
  if(tabletop){ b.isVisible=false; meta(b).tabletop=true; scheduleWallRebuild(); }
  state.blocks.push(b); return b;
}
// A door fills one wall cell: a person-height wooden leaf (PERSON_H is 1.3)
// with the wall itself carried over the top as a stone header, so it sits in
// a wall run like a real doorway. The leaf swings open for anyone nearby, so
// door cells stay passable. Geometry is real relief (planks, ledges, brace,
// strap hinges) in the same glossy plastic finish as the walls.
const DOOR_H=1.45;
const doorHeight=()=>Math.max(.55,Math.min(DOOR_H,wallH()-.3));
function makeDoor(scene,x,z,opts={}){
  const top=state.terrainTopY??0, raised=(state.wallStyle||'tabletop')!=='block';
  const b=BABYLON.MeshBuilder.CreateBox('door',{width:.96,height:raised?wallH():.62*(state.wallHeightScale||1),depth:.96},scene);
  b.position.set(x,top+(raised?wallH()/2:.31*(state.wallHeightScale||1)),z);
  b.isVisible=false; b.isPickable=true;
  tag(b,'door',{health:4,material:'wood',flammable:true});
  meta(b).opts={...(opts.ry?{ry:+opts.ry}:{})};
  if(raised){ meta(b).tabletop=true; scheduleWallRebuild(); }
  else { // legacy block walls have no merged visuals: build a static leaf here
    const g=buildDoorLeaf(scene,x,z,!(+opts.ry||0),top,Math.min(doorHeight(),.9*(state.wallHeightScale||1)));
    g.standalone=true; g.door=b;
    meta(b).cleanup=()=>{ try{ g.pivot.dispose(false,true); }catch{} };
    state.doorLeaves=state.doorLeaves||[]; state.doorLeaves.push(g); ensureDoorAnimator();
  }
  state.blocks.push(b); return b;
}
let wallRebuildQueued=false;
function scheduleWallRebuild(){ if(wallRebuildQueued) return; wallRebuildQueued=true; queueMicrotask(()=>{ wallRebuildQueued=false; try{ rebuildWallVisuals(); }catch(e){ console.warn('wall rebuild failed',e); } }); }
// Normal map for one box face (UV2 0..1 per face): flat centre, edges
// rounding away over the outer 16%, so each stone has the soft rounded edges
// of a moulded plastic piece. dirSign/greenSign flip the convention if needed.
function bevelNormalTexture(sc){
  const N=128, cv=document.createElement('canvas'); cv.width=cv.height=N;
  const g=cv.getContext('2d'), img=g.createImageData(N,N), B=.16;
  const ramp=t=>{ if(t>=B) return 0; const k=1-t/B; return k*k; };   // 0 inside, ->1 at the edge
  for(let y=0;y<N;y++) for(let x=0;x<N;x++){
    const u=(x+.5)/N, v=(y+.5)/N;
    // tilt toward the nearer edge: -x near u=0, +x near u=1 (convex bevel)
    // (y sign checked against the scene: lit-from-above top edges must brighten)
    const nx=ramp(1-u)-ramp(u), ny=ramp(1-v)-ramp(v);
    const nz=Math.sqrt(Math.max(.05,1-nx*nx*.7-ny*ny*.7)), l=Math.hypot(nx*.85,ny*.85,nz);
    const i=(y*N+x)*4;
    img.data[i]=(nx*.85/l*.5+.5)*255; img.data[i+1]=(ny*.85/l*.5+.5)*255; img.data[i+2]=(nz/l*.5+.5)*255; img.data[i+3]=255;
  }
  g.putImageData(img,0,0);
  const t=new BABYLON.DynamicTexture('tt_bevel_normal',cv,sc,true); t.update(); t.coordinatesIndex=1;
  t.wrapU=t.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  return t;
}
function wallMaterials(){
  if(state.wallMats) return state.wallMats;
  const sc=state.scene;
  const tex=f=>{ const t=new BABYLON.Texture(ASSET+f,sc,true,false,BABYLON.Texture.TRILINEAR_SAMPLINGMODE); t.wrapU=t.wrapV=BABYLON.Texture.WRAP_ADDRESSMODE; t.anisotropicFilteringLevel=8; return t; };
  const mk=(name,file,color,rough=.62)=>{ const m=new BABYLON.PBRMaterial(name,sc); if(file) m.albedoTexture=tex(file); m.albedoColor=color; m.metallic=0; m.roughness=rough; m.environmentIntensity=.6; m.specularIntensity=.6; m.maxSimultaneousLights=8; return m; };
  // Stones take their colour from vertex colours (white albedo) with a subtle
  // stone grain texture; the relief is real geometry now, not a normal map.
  // Same glossy "plastic miniature" finish as the grass tiles (roughness .24,
  // environment .85, specular .5) plus the shared clay detail; the mortar
  // core stays matte so the stones pop.
  const plastic=m=>{ m.roughness=.3; m.environmentIntensity=.85; m.specularIntensity=.5; plasticFinish(m,{coat:.7,coatRough:.08}); return applyClayLook(m,sc,{detail:.06,detailScale:4}); };
  const stones=plastic(mk('tt_wall_stones',null,new BABYLON.Color3(1,1,1),.26));
  // rounded-edge stones: the bevel normal map on UV2 (detail map stays on UV1)
  stones.bumpTexture=bevelNormalTexture(sc); stones.bumpTexture.level=1;
  // Doors: glossy moulded-plastic wood (never flat/matte) so the plank relief
  // catches the key light like the stones do; near-black glossy ironwork.
  const doorWood=plastic(mk('tt_door_wood',null,new BABYLON.Color3(1,1,1),.3));
  doorWood.bumpTexture=stones.bumpTexture; doorWood.roughness=.34;
  const doorIron=plastic(mk('tt_door_iron',null,new BABYLON.Color3(1,1,1),.38));
  doorIron.roughness=.4; doorIron.metallic=.35; doorIron.environmentIntensity=1;
  state.wallMats={ stones, core:mk('tt_wall_core',null,new BABYLON.Color3(1,1,1),.9),
    trim:plastic(mk('tt_wall_trim',null,new BABYLON.Color3(1,1,1),.26)), cap:plastic(mk('tt_wall_cap',null,new BABYLON.Color3(1,1,1),.26)), doorWood, doorIron };
  return state.wallMats;
}
// Box geometry appended straight into one vertex buffer (thousands of
// CreateBox calls + MergeMeshes would be slow). Per-vertex colour lets every
// stone have its own shade; UVs are scaled by size so the grain doesn't stretch.
function boxBatch(){
  const P=[],N=[],U=[],U2=[],C=[],I=[];
  const faces=[[[1,0,0],[0,0,-1],[0,1,0]],[[-1,0,0],[0,0,1],[0,1,0]],[[0,1,0],[1,0,0],[0,0,-1]],[[0,-1,0],[1,0,0],[0,0,1]],[[0,0,1],[1,0,0],[0,1,0]],[[0,0,-1],[-1,0,0],[0,1,0]]];
  return {
    add(cx,cy,cz,sx,sy,sz,col){
      const h=[sx/2,sy/2,sz/2], size=[sx,sy,sz];
      for(const [n,u,v] of faces){
        const base=P.length/3;
        const su=Math.abs(u[0])*size[0]+Math.abs(u[1])*size[1]+Math.abs(u[2])*size[2];
        const sv=Math.abs(v[0])*size[0]+Math.abs(v[1])*size[1]+Math.abs(v[2])*size[2];
        for(const [a,c] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
          P.push(cx+(n[0]+u[0]*a+v[0]*c)*h[0], cy+(n[1]+u[1]*a+v[1]*c)*h[1], cz+(n[2]+u[2]*a+v[2]*c)*h[2]);
          N.push(n[0],n[1],n[2]); U.push((a+1)/2*su*1.6,(c+1)/2*sv*1.6); U2.push((a+1)/2,(c+1)/2); C.push(col[0],col[1],col[2],1);
        }
        I.push(base,base+2,base+1,base,base+3,base+2);
      }
    },
    // Rotated box (Euler radians, applied X then Y then Z): door braces etc.
    // Axis-aligned add() above stays the fast path for the thousands of stones.
    addR(cx,cy,cz,sx,sy,sz,col,rx=0,ry=0,rz=0){
      const rot=v=>{
        let [x,y,z]=v;
        if(rx){ const c=Math.cos(rx), s=Math.sin(rx); [y,z]=[y*c-z*s, y*s+z*c]; }
        if(ry){ const c=Math.cos(ry), s=Math.sin(ry); [x,z]=[x*c+z*s, -x*s+z*c]; }
        if(rz){ const c=Math.cos(rz), s=Math.sin(rz); [x,y]=[x*c-y*s, x*s+y*c]; }
        return [x,y,z];
      };
      const size=[sx,sy,sz];
      for(const [n,u,v] of faces){
        const base=P.length/3, rn=rot(n), ru=rot(u), rv=rot(v);
        const hn=(Math.abs(n[0])*size[0]+Math.abs(n[1])*size[1]+Math.abs(n[2])*size[2])/2;
        const hu=(Math.abs(u[0])*size[0]+Math.abs(u[1])*size[1]+Math.abs(u[2])*size[2])/2;
        const hv=(Math.abs(v[0])*size[0]+Math.abs(v[1])*size[1]+Math.abs(v[2])*size[2])/2;
        for(const [a,c] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
          P.push(cx+rn[0]*hn+ru[0]*a*hu+rv[0]*c*hv, cy+rn[1]*hn+ru[1]*a*hu+rv[1]*c*hv, cz+rn[2]*hn+ru[2]*a*hu+rv[2]*c*hv);
          N.push(rn[0],rn[1],rn[2]); U.push((a+1)/2*hu*3.2,(c+1)/2*hv*3.2); U2.push((a+1)/2,(c+1)/2); C.push(col[0],col[1],col[2],1);
        }
        I.push(base,base+2,base+1,base,base+3,base+2);
      }
    },
    mesh(name,sc){
      if(!P.length) return null;
      const m=new BABYLON.Mesh(name,sc), vd=new BABYLON.VertexData();
      vd.positions=P; vd.normals=N; vd.uvs=U; vd.uvs2=U2; vd.colors=C; vd.indices=I; vd.applyToMesh(m);
      return m;
    }
  };
}
// Tabletop wall visuals: a dark mortar core with stone blocks that stand out
// on both faces (real relief, visible in silhouette and shadow), staggered
// rows aligned to world coordinates so neighbouring walls continue the
// pattern, a block column where walls meet at an angle, and a base and cap.
function rebuildWallVisuals(){
  const sc=state.scene; if(!sc) return;
  for(const m of state.wallVisuals||[]) try{ m.dispose(); }catch{}
  state.wallVisuals=[];
  const walls=state.blocks.filter(b=>b && !b.isDisposed?.() && (meta(b)?.type==='wall'||meta(b)?.type==='door') && meta(b)?.tabletop);
  state.doorLeaves=(state.doorLeaves||[]).filter(l=>l.standalone);
  if(!walls.length) return;
  const mats=wallMaterials(), top=state.terrainTopY??0;
  const cell=new Map(walls.map(w=>[Math.round(w.position.x)+','+Math.round(w.position.z),w]));
  if(state.wallStyle==='modern') return buildModernWalls(cell,top);
  // stone and tabletop: real textured walls (walls.js: rubble, dungeon blocks, timber-framed houses)
  if(window.tablefolkWalls) return window.tablefolkWalls.build(cell,top);
  if(state.wallStyle==='stone') return buildFieldstoneWalls(cell,top);
  const stones=boxBatch(), core=boxBatch(), trim=boxBatch(), cap=boxBatch();
  const hash=(a,b,c)=>{ let h=Math.imul(a*73856093^b*19349663^c*83492791,2654435761); h^=h>>>15; return ((h>>>0)%10000)/10000; };
  const T=.18, H=wallH()-.08, Y0=top+.07, ROWS=Math.max(1,Math.round(5*(state.wallHeightScale||1))), RH=H/ROWS, BL=.3, GAP=.022;
  const shade=(st,r)=>{ // stone colour by wall state
    if(st==='burned') { const v=.18+r*.08; return [v+.02,v,v-.01]; }
    // Mid grey, not near-white: a glossy highlight needs a darker base to read
    // as plastic (near-white stones just looked chalky).
    const v=.32+r*.13, warm=(r-.5)*.04; return st==='cracked' ? [v*.9+warm,v*.88,v*.84-warm] : [v+warm,v,v-.02-warm];
  };
  for(const [k,w] of cell){
    const [x,z]=k.split(',').map(Number), st=meta(w).state;
    if(meta(w).type==='door'){
      // Only the header: the wall comes together again over the doorway.
      const alongX=doorAxisOf(cell,x,z), DH=doorHeight(), yA=top+DH, yB=Y0+H, a0=(alongX?x:z)-.5, a1=(alongX?x:z)+.5, perp=alongX?z:x;
      const putD=(b,ac,y,len,hgt,thick,col)=>{ alongX ? b.add(ac,y,perp,len,hgt,thick,col) : b.add(perp,y,ac,thick,hgt,len,col); };
      putD(core,(a0+a1)/2,(yA+yB)/2,a1-a0,yB-yA,T-.04,[.16,.15,.14]);
      for(let r=0;r<ROWS;r++){
        if(Y0+(r+1)*RH<=yA) continue;
        const off=(r%2)*BL/2+hash(perp*7,r,3)*.06;
        for(let kb=Math.floor((a0-off)/BL)-1; kb*BL+off<a1; kb++){
          const b0=kb*BL+off, b1=b0+BL; if(b1<=a0) continue;
          const l=b0>=a0?b0+GAP/2:a0, rgt=b1<=a1?b1-GAP/2:a1; if(rgt-l<.03) continue;
          const rnd=hash(kb,r,perp*13+(alongX?1:2));
          putD(stones,(l+rgt)/2,Y0+r*RH+RH/2,rgt-l,RH-GAP,T+.035+(hash(kb,r,perp+9)-.5)*.02,shade(st,rnd));
        }
      }
      putD(cap,(a0+a1)/2,yB+.025,a1-a0,.05,T+.08,[.40,.38,.36]);
      continue;
    }
    const dirs=[[1,0],[-1,0],[0,1],[0,-1]].filter(([dx,dz])=>cell.has((x+dx)+','+(z+dz)));
    let arms=dirs.slice();
    if(!arms.length) arms=[[1,0],[-1,0]];
    else if(arms.length===1) arms.push([-arms[0][0],-arms[0][1]]);
    const straight=arms.length===2 && arms[0][0]===-arms[1][0] && arms[0][1]===-arms[1][1];
    const postHalf=straight?0:(T+.05)/2;
    for(const [dx,dz] of arms){
      const alongX=dx!==0, sign=dx||dz;
      // arm spans [a0,a1] along its axis, from the post (or centre) to the cell edge
      const c0=alongX?x:z, perp=alongX?z:x;
      const a0=Math.min(c0+sign*postHalf,c0+sign*.5), a1=Math.max(c0+sign*postHalf,c0+sign*.5);
      const put=(b,ac,y,len,hgt,thick,col)=>{ alongX ? b.add(ac,y,perp,len,hgt,thick,col) : b.add(perp,y,ac,thick,hgt,len,col); };
      put(core,(a0+a1)/2,Y0+H/2,a1-a0,H,T-.04,[.16,.15,.14]);
      for(let r=0;r<ROWS;r++){
        const off=(r%2)*BL/2+hash(perp*7,r,3)*.06;
        for(let kb=Math.floor((a0-off)/BL)-1; kb*BL+off<a1; kb++){
          const b0=kb*BL+off, b1=b0+BL;
          if(b1<=a0) continue;
          const l=b0>=a0?b0+GAP/2:a0, rgt=b1<=a1?b1-GAP/2:a1;
          if(rgt-l<.03) continue;
          const rnd=hash(kb,r,perp*13+(alongX?1:2));
          if(st==='cracked' && rnd<.18) continue;           // missing stones
          const thick=T+.035+(hash(kb,r,perp+9)-.5)*.02;
          const hgt=RH-GAP-(hash(kb+3,r,perp)*.012);
          put(stones,(l+rgt)/2,Y0+r*RH+RH/2,rgt-l,hgt,thick,shade(st,rnd));
        }
      }
      put(trim,(a0+a1)/2,top+.035,a1-a0,.07,T+.14,[.30,.29,.28]);
      put(cap,(a0+a1)/2,Y0+H+.025,a1-a0,.05,T+.08,[.40,.38,.36]);
    }
    if(postHalf){
      // a stacked block column where the wall turns or branches
      core.add(x,Y0+H/2,z,T-.02,H,T-.02,[.16,.15,.14]);
      for(let r=0;r<ROWS;r++){
        const rnd=hash(x*5,r,z*11), s=T+.045+(rnd-.5)*.015;
        if(!(st==='cracked' && rnd<.18)) stones.add(x,Y0+r*RH+RH/2,z,s,RH-GAP,s,shade(st,rnd));
      }
      trim.add(x,top+.035,z,T+.16,.07,T+.16,[.30,.29,.28]);
      cap.add(x,Y0+H+.025,z,T+.1,.05,T+.1,[.40,.38,.36]);
    }
  }
  for(const [name,batch,mat] of [['stones',stones,mats.stones],['core',core,mats.core],['trim',trim,mats.trim],['cap',cap,mats.cap]]){
    const m=batch.mesh('tt_walls_'+name,sc); if(!m) continue;
    m.material=mat; m.isPickable=false; m.receiveShadows=true; addShadow(m); state.wallVisuals.push(m);
  }
  buildDoors(cell,top);
}
// Natural stone ("walls": "stone"): a dry-stone wall of flat, slightly
// uneven slabs in mixed lengths and shades, packed tight over a mortar core,
// laid out like the tabletop walls (arms to each neighbour, a post at
// corners). One slab geometry drawn per stone (thin instances: size, tilt and
// colour per copy).
function fieldstoneRock(sc){
  if(state.fieldRock && !state.fieldRock.isDisposed()) return state.fieldRock;
  // Light quality: subdivisions 2, not 3 (2.25x fewer vertices; a walled
  // room has thousands of stones and the walls were half the scene's
  // vertices). At 1 the stones turned into pointed lenses with gaps.
  const m=BABYLON.MeshBuilder.CreateIcoSphere('fieldstone_src',{radius:.5,subdivisions:window.TABLEFOLK_GFX?.lite?2:3,flat:false},sc);
  const pos=m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
  // Flat slabs: a superellipsoid (the sphere pushed out to a box with softly
  // rounded edges) so faces pack tight and little mortar shows, with gently
  // uneven faces.
  for(let i=0;i<pos.length;i+=3){
    const x=pos[i],y=pos[i+1],z=pos[i+2], P=5, r=Math.pow(Math.abs(x)**P+Math.abs(y)**P+Math.abs(z)**P,1/P)||1;
    const n=Math.sin(x*7.3+z*5.1+1.7)*Math.sin(z*6.1-y*4.4)*.6+Math.sin(x*13.7-z*11.3+y*9.1)*.3, k=1+n*.035;
    pos[i]=x/r*.5*k; pos[i+1]=y/r*.5*(1+n*.025); pos[i+2]=z/r*.5*k;
  }
  m.updateVerticesData(BABYLON.VertexBuffer.PositionKind,pos);
  const nrm=[]; BABYLON.VertexData.ComputeNormals(pos,m.getIndices(),nrm); m.updateVerticesData(BABYLON.VertexBuffer.NormalKind,nrm);
  m.setEnabled(false);
  const mat=new BABYLON.PBRMaterial('fieldstone_mat',sc);
  mat.albedoColor=new BABYLON.Color3(1,1,1); mat.metallic=0; mat.roughness=.64; mat.environmentIntensity=.7; mat.specularIntensity=.4; mat.maxSimultaneousLights=8;
  plasticFinish(mat,{coat:.16,coatRough:.3}); mat.environmentIntensity=.7; applyClayLook(mat,sc,{detail:.3,detailScale:5});
  // Rock grain: pitted, granular relief.
  const HD=window.TablefolkHD;
  if(HD) try{
    // Seamless multi-octave value noise plus fine speckle: no direction, no
    // repeating bands.
    const N=256, cv=document.createElement('canvas'); cv.width=cv.height=N; const g=cv.getContext('2d'), img=g.createImageData(N,N);
    const octave=cells=>{ const r=new Float32Array(cells*cells).map(()=>Math.random()); return (x,y)=>{
      const fx=x/N*cells, fy=y/N*cells, x0=Math.floor(fx), y0=Math.floor(fy), tx=fx-x0, ty=fy-y0, sx=tx*tx*(3-2*tx), sy=ty*ty*(3-2*ty);
      const v=(a,b)=>r[((b%cells)+cells)%cells*cells+((a%cells)+cells)%cells];
      return (v(x0,y0)*(1-sx)+v(x0+1,y0)*sx)*(1-sy)+(v(x0,y0+1)*(1-sx)+v(x0+1,y0+1)*sx)*sy; }; };
    const oct=[[octave(4),.35],[octave(9),.3],[octave(23),.22],[octave(61),.13]];
    for(let i=0;i<N*N;i++){ const x=i%N, y=(i/N)|0; let v=0; for(const [f,w] of oct) v+=f(x,y)*w;
      v=128+(v-.5)*150+(Math.random()-.5)*28+(Math.random()<.015?-60:0); img.data[i*4]=img.data[i*4+1]=img.data[i*4+2]=v; img.data[i*4+3]=255; }
    g.putImageData(img,0,0);
    mat.bumpTexture=HD.dyn(sc,'fieldstone_n',HD.normalFromCanvas(cv,3)); mat.bumpTexture.uScale=mat.bumpTexture.vScale=1.3;
  }catch(e){ console.warn('rock grain',e); }
  state.sharedAssetMats ||= new Set(); state.sharedAssetMats.add(mat);
  m.material=mat;
  return state.fieldRock=m;
}
function buildFieldstoneWalls(cell,top){
  const sc=state.scene, src=fieldstoneRock(sc), core=boxBatch(), mats=wallMaterials();
  const hash=(a,b,c)=>{ let h=Math.imul(a*73856093^b*19349663^c*83492791,2654435761); h^=h>>>15; return ((h>>>0)%10000)/10000; };
  const T=.22, H=wallH()-.04, ROWS=Math.max(1,Math.round(6*(state.wallHeightScale||1))), RH=H/ROWS, rocks=[];
  const shade=(st,r,r2)=>{
    if(st==='burned'){ const v=.13+r*.07; return [v+.02,v,v-.01]; }
    const v=.30+r*.2, warm=(r2-.5)*.12; return [v+warm*.6,v+warm*.2,v-warm*.3];
  };
  const rock=(x,y,z,sx,sy,sz,col,seed)=>rocks.push({x,y,z,sx,sy,sz,col,ry:(hash(seed,3,7)-.5)*.12,rz:(hash(seed,5,1)-.5)*.06});
  for(const [k,w] of cell){
    const [x,z]=k.split(',').map(Number), st=meta(w).state;
    if(meta(w).type==='door'){
      // Header only: fieldstone courses carried over the doorway.
      const alongX=doorAxisOf(cell,x,z), DH=doorHeight(), yA=top+DH, a0=(alongX?x:z)-.5, a1=(alongX?x:z)+.5, perp=alongX?z:x;
      const atD=(a,y,len,hgt,thick,col,seed)=>alongX ? rock(a,y,perp,len,hgt,thick,col,seed) : rock(perp,y,a,thick,hgt,len,col,seed);
      core.add(alongX?(a0+a1)/2:perp,(yA+top+H)/2,alongX?perp:(a0+a1)/2,alongX?a1-a0:T-.08,top+H-yA,alongX?T-.08:a1-a0,[.12,.11,.10]);
      for(let r=0;r<ROWS;r++){
        // the lowest course is cut off at the top of the frame's head beam
        const y0=Math.max(top+r*RH,yA+.075), y1=top+(r+1)*RH;
        if(y1-y0<.04) continue;
        let a=Math.floor(a0/.5)*.5 - hash(perp*3,r,11)*.2;
        while(a<a1){
          const seed=Math.round(a*100)*31+r*7+Math.round(perp*13), len=.28+hash(seed,r,1)*.26, mid=a+len/2;
          if(mid>a0 && mid<=a1) atD(mid,(y0+y1)/2+(hash(seed,4,4)-.5)*.015*(y1-y0)/RH,len*1.2,(y1-y0)*(1.14+hash(seed,2,4)*.14),T*(1.08+hash(seed,6,2)*.16),shade(st,hash(seed,8,8),hash(seed,1,9)),seed);
          a+=len;
        }
      }
      for(let a=a0;a<a1-.05;a+=.25){ const seed=Math.round(a*100)*17+Math.round(perp*13)+99; atD(Math.min(a+.125,a1-.02),top+H+.035,.29,.09,T*1.25,shade(st,hash(seed,8,3)*.6+.3,hash(seed,2,2)),seed); }
      continue;
    }
    let arms=[[1,0],[-1,0],[0,1],[0,-1]].filter(([dx,dz])=>cell.has((x+dx)+','+(z+dz)));
    if(!arms.length) arms=[[1,0],[-1,0]]; else if(arms.length===1) arms.push([-arms[0][0],-arms[0][1]]);
    const straight=arms.length===2 && arms[0][0]===-arms[1][0] && arms[0][1]===-arms[1][1];
    const postHalf=straight?0:T/2;
    for(const [dx,dz] of arms){
      const alongX=dx!==0, sign=dx||dz, c0=alongX?x:z, perp=alongX?z:x;
      const a0=Math.min(c0+sign*postHalf,c0+sign*.5), a1=Math.max(c0+sign*postHalf,c0+sign*.5);
      // An arm that ends without a neighbour (a doorway or the end of a run)
      // keeps its stones inside the cell: nothing overhangs into the gap.
      const far=c0+sign*.5, nbw=cell.get((x+dx)+','+(z+dz)), open=!nbw;
      // Next to a door, stones below the header stop at the cell edge, where
      // the door frame's post begins (above it the courses run on unbroken).
      const doorNb=nbw && meta(nbw).type==='door', headY=top+doorHeight()+.075;
      const at=(a,y,len,hgt,thick,col,seed)=>{
        if(open || (doorNb && y-hgt/2<headY)){ let s0=a-len/2, s1=a+len/2; if(sign>0) s1=Math.min(s1,far-.015); else s0=Math.max(s0,far+.015); if(s1-s0<.06) return; a=(s0+s1)/2; len=s1-s0; }
        return alongX ? rock(a,y,perp,len,hgt,thick,col,seed) : rock(perp,y,a,thick,hgt,len,col,seed);
      };
      // the core stops short of an open end, hidden behind the end stones
      const c0e=open&&sign<0?a0+.1:a0, c1e=open&&sign>0?a1-.1:a1;
      core.add(alongX?(c0e+c1e)/2:perp,top+H/2,alongX?perp:(c0e+c1e)/2,alongX?c1e-c0e:T-.06,H,alongX?T-.06:c1e-c0e,[.17,.16,.14]);
      for(let r=0;r<ROWS;r++){
        // Stones of mixed length, continuing across cells (world-aligned).
        let a=Math.floor(a0/.5)*.5 - hash(perp*3,r,11)*.2, i=0;
        while(a<a1){
          const seed=Math.round(a*100)*31+r*7+Math.round(perp*13), len=.28+hash(seed,r,1)*.26;
          const mid=a+len/2;
          if(mid>a0 && mid<=a1 && !(st==='cracked' && hash(seed,9,9)<.18)){
            const hgt=RH*(1.14+hash(seed,2,4)*.14), thick=T*(1.08+hash(seed,6,2)*.16);
            at(mid,top+r*RH+RH/2+(hash(seed,4,4)-.5)*.015,len*1.2,hgt,thick,shade(st,hash(seed,8,8),hash(seed,1,9)),seed);
          }
          a+=len; i++;
        }
      }
      // capstones: flatter, wider
      for(let a=a0;a<a1-.05;a+=.25){ const seed=Math.round(a*100)*17+Math.round(perp*13)+99; at(Math.min(a+.125,a1-.02),top+H+.035,.29,.09,T*1.25,shade(st,hash(seed,8,3)*.6+.3,hash(seed,2,2)),seed); }
    }
    // A wall that stops (one neighbour, e.g. at a doorway) ends in a column of
    // stones instead of the bare core.
    const nb=[[1,0],[-1,0],[0,1],[0,-1]].filter(([dx,dz])=>cell.has((x+dx)+','+(z+dz)));
    if(nb.length===1) for(let r=0;r<=ROWS;r++){
      const sz=T*1.3, ex=x-nb[0][0]*(.5-sz/2-.015), ez=z-nb[0][1]*(.5-sz/2-.015), seed=x*97+z*53+r*5;
      rock(ex,top+(r<ROWS?r*RH+RH/2:H+.04),ez,sz,r<ROWS?RH*1.15:.1,sz,shade(st,hash(seed,8,8),hash(seed,1,9)),seed);
    }
    if(postHalf) for(let r=0;r<=ROWS;r++){
      const seed=x*131+z*71+r, sz=T*1.25;
      rock(x,top+(r<ROWS?r*RH+RH/2:H+.04),z,sz,r<ROWS?RH*1.12:.1,sz,shade(st,hash(seed,8,8),hash(seed,1,9)),seed);
    }
  }
  const coreMesh=core.mesh('stone_walls_core',sc); if(coreMesh){ coreMesh.material=mats.core; coreMesh.isPickable=false; coreMesh.receiveShadows=true; state.wallVisuals.push(coreMesh); }
  if(!rocks.length){ buildDoors(cell,top); return; }
  const m=src.clone('stone_walls_rocks'); m.makeGeometryUnique(); m.setEnabled(true); m.isPickable=false; m.receiveShadows=true;
  const buf=new Float32Array(rocks.length*16), cols=new Float32Array(rocks.length*4), mx=new BABYLON.Matrix(), q=new BABYLON.Quaternion();
  rocks.forEach((r,i)=>{
    BABYLON.Quaternion.RotationYawPitchRollToRef(r.ry,0,r.rz,q);
    BABYLON.Matrix.ComposeToRef(new BABYLON.Vector3(r.sx,r.sy,r.sz),q,new BABYLON.Vector3(r.x,r.y,r.z),mx); mx.copyToArray(buf,i*16);
    cols.set([...r.col,1],i*4);
  });
  m.thinInstanceSetBuffer('matrix',buf,16,true); m.thinInstanceSetBuffer('color',cols,4,true);
  addShadow(m); state.wallVisuals.push(m);
  buildDoors(cell,top);
}
// Modern walls: smooth painted panels (warm white, satin) with a dark
// baseboard and a slim top trim, joined like the stone walls.
function modernWallMaterials(){
  if(state.wallMats?.modernPanel) return state.wallMats;
  const sc=state.scene, mats=wallMaterials();
  const mk=(name,rough,coat)=>{ const m=new BABYLON.PBRMaterial(name,sc); m.albedoColor=new BABYLON.Color3(1,1,1); m.metallic=0; m.roughness=rough; m.maxSimultaneousLights=8; return plasticFinish(m,{coat,coatRough:.18}); };
  mats.modernPanel=mk('mw_panel',.55,.25); mats.modernBase=mk('mw_base',.3,.6); mats.modernCap=mk('mw_cap',.3,.5);
  return mats;
}
function buildModernWalls(cell,top){
  const sc=state.scene, mats=modernWallMaterials();
  const panel=boxBatch(), base=boxBatch(), capB=boxBatch();
  const T=.16, H=wallH()-.02;
  const tone=st=>st==='burned'?[.2,.19,.18]:st==='cracked'?[.70,.67,.62]:[.86,.84,.80];
  for(const [k,w] of cell){
    const [x,z]=k.split(',').map(Number), col=tone(meta(w).state);
    if(meta(w).type==='door'){
      const alongX=doorAxisOf(cell,x,z), DH=doorHeight(), yA=top+DH;
      const putD=(b,y,hgt,thick,c)=>{ alongX ? b.add(x,y,z,1,hgt,thick,c) : b.add(x,y,z,thick,hgt,1,c); };
      putD(panel,(yA+top+H)/2,top+H-yA,T,col);
      putD(capB,top+H+.015,.03,T+.03,[.93,.92,.90]);
      continue;
    }
    let arms=[[1,0],[-1,0],[0,1],[0,-1]].filter(([dx,dz])=>cell.has((x+dx)+','+(z+dz)));
    if(!arms.length) arms=[[1,0],[-1,0]];
    else if(arms.length===1) arms.push([-arms[0][0],-arms[0][1]]);
    const straight=arms.length===2 && arms[0][0]===-arms[1][0] && arms[0][1]===-arms[1][1];
    for(const [dx,dz] of arms){
      // each arm runs from the cell centre to the cell edge
      const alongX=dx!==0, sign=dx||dz, c0=alongX?x:z, perp=alongX?z:x;
      const a0=Math.min(c0,c0+sign*.5), a1=Math.max(c0,c0+sign*.5);
      const put=(b,y,hgt,thick,c)=>{ const ac=(a0+a1)/2, len=a1-a0; alongX ? b.add(ac,y,perp,len,hgt,thick,c) : b.add(perp,y,ac,thick,hgt,len,c); };
      put(panel,top+H/2,H,T,col);
      put(base,top+.06,.12,T+.04,[.20,.20,.21]);
      put(capB,top+H+.015,.03,T+.03,[.93,.92,.90]);
    }
    // corners and junctions: a post fills the square where arms meet (a hair
    // thinner than the panels, so no coplanar faces flicker)
    if(!straight){
      panel.add(x,top+H/2,z,T-.004,H,T-.004,col);
      base.add(x,top+.06,z,T+.036,.12,T+.036,[.20,.20,.21]);
      capB.add(x,top+H+.015,z,T+.026,.03,T+.026,[.93,.92,.90]);
    }
  }
  for(const [name,batch,mat] of [['panel',panel,mats.modernPanel],['base',base,mats.modernBase],['cap',capB,mats.modernCap]]){
    const m=batch.mesh('mw_walls_'+name,sc); if(!m) continue;
    m.material=mat; m.isPickable=false; m.receiveShadows=true; addShadow(m); state.wallVisuals.push(m);
  }
  buildDoors(cell,top);
}
// Which way a door runs: along the wall it sits in (true = along x).
function doorAxisOf(cell,x,z){
  if(cell.has((x+1)+','+z)||cell.has((x-1)+','+z)) return true;
  if(cell.has(x+','+(z+1))||cell.has(x+','+(z-1))) return false;
  return true;
}
// One door leaf in local space: hinge at the origin, leaf extends +x, faces
// +/-z. All relief is real geometry in two batches (glossy plastic wood,
// glossy iron) so it catches highlights and casts shadows like the walls.
function buildDoorLeaf(sc,x,z,alongX,top,DH){
  const mats=wallMaterials(), W=.74, leafH=DH-.08, y0=.03;
  const hash=(a,b,c)=>{ let h=Math.imul(a*73856093^b*19349663^c*83492791,2654435761); h^=h>>>15; return ((h>>>0)%10000)/10000; };
  const seed=Math.round(x)*131+Math.round(z)*71;
  const wood=boxBatch(), iron=boxBatch();
  const brown=(m)=>[.33*m,.205*m,.105*m];
  wood.add(W/2,y0+leafH/2,0,W,leafH,.04,[.13,.09,.05]);            // dark core behind the plank gaps
  const pw=(W-.036)/4;
  for(let i=0;i<4;i++){
    const cx=pw/2+i*(pw+.012), h=leafH*(i===0||i===3?.94:1), th=.07+hash(seed,i,1)*.016, zo=(hash(seed,i,2)-.5)*.008, m=.88+hash(seed,i,3)*.3;
    wood.add(cx,y0+h/2,zo,pw,h,th,brown(m));                        // plank
    for(const gx of [-pw*.24,pw*.2]) for(const s of [1,-1])         // raised grain strips, both faces
      wood.add(cx+gx,y0+h*.4,zo+s*(th/2+.004),.016,h*.6,.008,brown(m*1.22));
    if(hash(seed,i,4)<.45) wood.add(cx+(hash(seed,i,5)-.5)*pw*.5,y0+h*(.25+hash(seed,i,6)*.5),zo,.04,.055,th+.012,brown(m*.55)); // knot
  }
  for(const fy of [.22,.74]) wood.add(W/2,DH*fy,0,W+.02,.12,.115,brown(.78));   // ledges, proud of the planks
  const bLen=Math.hypot(W-.16,DH*.5), bAng=Math.atan2(DH*.5,W-.16);
  wood.addR(W/2,DH*.48,.055,bLen,.1,.028,brown(.86),0,0,bAng);                 // diagonal brace
  for(const fy of [.22,.74]){
    iron.add(W*.37,DH*fy,0,W*.74,.058,.128,[.13,.13,.15]);                     // strap hinges
    for(let s2=0;s2<4;s2++) iron.add(.05+s2*W*.2,DH*fy,0,.034,.034,.14,[.24,.24,.27]); // studs
  }
  iron.add(W-.1,DH*.5,0,.075,.17,.125,[.14,.14,.16]);                          // handle backplate
  const pivot=new BABYLON.TransformNode('door_pivot',sc);
  const base=alongX?0:-Math.PI/2;
  pivot.position.set(alongX?x-W/2:x, top, alongX?z:z-W/2); pivot.rotation.y=base;
  const ironParts=[];
  for(const [batch,mat,name] of [[wood,mats.doorWood,'door_leaf_wood'],[iron,mats.doorIron,'door_leaf_iron']]){
    const m=batch.mesh(name,sc); if(!m) continue;
    m.material=mat; m.parent=pivot; m.receiveShadows=true; addShadow(m);
    if(mat===mats.doorIron) ironParts.push(m);
  }
  for(const s of [1,-1]){                                                       // ring handles
    const ring=BABYLON.MeshBuilder.CreateTorus('door_ring',{diameter:.125,thickness:.02,tessellation:20},sc);
    ring.material=mats.doorIron; ring.parent=pivot; ring.position.set(W-.1,DH*.44,s*.095); ring.rotation.x=Math.PI/2+(s>0?.3:-.3)*s; addShadow(ring);
    ironParts.push(ring);
  }
  mergeUnder(pivot,ironParts,'door_leaf_iron');   // the rings into the iron leaf: one draw call
  return {pivot,x,z,alongX,base,angle:0};
}
// Frames (shared batch) plus a swinging leaf per door cell. Called by every
// wall-style builder after it has drawn the stone header over each doorway.
function buildDoors(cell,top){
  const sc=state.scene, doors=[...cell.entries()].filter(([,w])=>meta(w).type==='door');
  if(!doors.length) return;
  const mats=wallMaterials(), frame=boxBatch(), DH=doorHeight();
  for(const [k,w] of doors){
    const [x,z]=k.split(',').map(Number), alongX=doorAxisOf(cell,x,z);
    const putF=(ac,y,len,hgt,thick,col)=>{ alongX ? frame.add(ac,y,z,len,hgt,thick,col) : frame.add(x,y,ac,thick,hgt,len,col); };
    for(const e of [-0.435,0.435]) putF((alongX?x:z)+e,top+(DH+.05)/2,.13,DH+.05,.21,[.26,.16,.09]);  // jamb posts
    putF(alongX?x:z,top+DH+.01,1,.13,.21,[.28,.17,.09]);                                                // head beam under the stone header
    putF(alongX?x:z,top+.018,.88,.036,.26,[.30,.19,.10]);                                               // threshold
    const g=buildDoorLeaf(sc,x,z,alongX,top,DH); g.door=w;
    for(const m of g.pivot.getChildMeshes(false)){ m.metadata={proxy:w}; m.isPickable=true; state.wallVisuals.push(m); }
    state.wallVisuals.push(g.pivot);
    (state.doorLeaves=state.doorLeaves||[]).push(g);
  }
  const fm=frame.mesh('door_frames',sc);
  if(fm){ fm.material=mats.doorWood; fm.isPickable=false; fm.receiveShadows=true; addShadow(fm); state.wallVisuals.push(fm); }
  ensureDoorAnimator();
}
// Doors swing away from whoever is close, and settle shut when clear. One
// observer for every door, however often the walls are rebuilt.
function ensureDoorAnimator(){
  if(state._doorAnimator||!state.scene) return; state._doorAnimator=true;
  state.scene.onBeforeRenderObservable.add(()=>{
    const leaves=state.doorLeaves||[]; if(!leaves.length) return;
    const dt=Math.min(.05,(state.scene.getEngine().getDeltaTime()||16)/1000);
    const folk=[...(state.characters||[]),state.playerAvatar].filter(Boolean);
    for(const L of leaves){
      if(L.pivot.isDisposed?.()) continue;
      let dir=0;
      // a locked door stays shut (locks.js)
      if(!(L.door && meta(L.door)?.locked)) for(const g of folk){
        const p=g.logicalPos||g.root?.position; if(!p) continue;
        const dx=p.x-L.x, dz=p.z-L.z;
        if(dx*dx+dz*dz<2.9){ dir=L.alongX ? (dz>=0?1:-1) : (dx>=0?-1:1); break; }
      }
      L.angle+=(dir*1.85-L.angle)*Math.min(1,dt*7);
      L.pivot.rotation.y=L.base+L.angle;
      // creak as it starts to swing open, thud when it swings shut
      const open=Math.abs(L.angle)>.12;
      if(dir && !L.sounded){ L.sounded=true; window.tablefolkSfx?.play('doorOpen',{x:L.x,z:L.z}); }
      else if(!dir && L.sounded && !open){ L.sounded=false; window.tablefolkSfx?.play('doorClose',{x:L.x,z:L.z}); }
    }
  });
}
// One AssetContainer per model file. Every placed copy instantiates from it
// and shares its geometry, materials and textures: twenty trees cost one set
// of textures, not twenty. Shared materials are never disposed with an object.
const modelContainers=new Map();
// the env models' version (assets/models/props/env, rebuilt in place): bump it with them so browsers refetch
const ENV_MODELS_V='20261207a';
// the env building models: their windows glow (roofs.js windowGlow), and medium loads their 2048 files (roofs.js envFull)
const ENV_BUILDINGS=/^(house|fantasy_house|tall_house|stone_house|inn|blacksmith|barracks|stable|barn|mill_house|sawmill)$/;
function loadModelInstance(scene,dir,name,prepare){
  const url=dir+name;
  if(!modelContainers.has(url)){
    const q=/props\/env\//.test(dir) && !name.includes('?') ? '?v='+ENV_MODELS_V : '';
    const p=BABYLON.SceneLoader.LoadAssetContainerAsync(dir,name+q,scene,null,/^blob:/.test(name)?'.glb':undefined).then(c=>{
      state.sharedAssetMats ||= new Set();
      for(const m of c.materials) state.sharedAssetMats.add(m);
      try{ prepare?.(c); }catch(e){ console.warn('model prepare failed',name,e); }
      // the env buildings' windows glow at night (roofs.js windowGlow), as props and as shells
      if(ENV_BUILDINGS.test(name.replace(/(\.1k)?\.glb$/,'')) && /props\/env\//.test(dir)) for(const m of c.materials) window.tablefolkRoofs?.windowGlow?.(m);
      try{ LOOK()?.shareTextures?.(c.materials); }catch{}
      try{ const n=mergeContainerLooks(c); if(n && window.TABLEFOLK_DEV) console.log('[merge]',name,'-'+n,'draw calls'); }catch(e){ console.warn('[merge] failed',name,e); }
      return c;
    });
    p.catch(()=>modelContainers.delete(url));
    modelContainers.set(url,p);
  }
  return modelContainers.get(url).then(c=>{
    // Static models are hardware instances of the container's meshes (one draw per mesh for every copy:
    // the market village's props were ~170 of its 350 draw calls as clones, 2026-11-20); skinned,
    // morphing or animated ones are clones (their own bones and clips).
    const animated=!!(c.skeletons?.length || c.animationGroups?.length);
    const inst=c.instantiateModelsToScene(n=>n,false,{doNotInstantiate:animated ? true : (node=>!!(node.skeleton || node.morphTargetManager))});
    const meshes=[];
    for(const r of inst.rootNodes){ if(r instanceof BABYLON.AbstractMesh) meshes.push(r); meshes.push(...r.getChildMeshes(false)); }
    return { meshes, rootNodes:inst.rootNodes, animationGroups:inst.animationGroups||[], skeletons:inst.skeletons||[] };
  });
}
// A model's pieces merged by finish, once per model file (its AssetContainer),
// so a placed copy is drawn in a few calls instead of one per piece: a
// bookcase was 14 draw calls (one per colour), the market village ~155 calls
// for ~8-10 ms of CPU a frame (2026-11-08). Pieces whose materials differ
// only in plain colour (no texture) become one mesh with the colours in its
// vertex colours and a white copy of the material; textured pieces merge only
// with pieces of the same material. Skinned, animated or morphing models are
// left alone (a chest's lid). The copy stays one object: the merged meshes
// are its children like the pieces were (picking, carrying, physics and
// breaking all go through the object's proxy).
function lookKey(m){
  if(!m) return 'none';
  if(m.getClassName()!=='PBRMaterial' || m.albedoTexture || m.opacityTexture || m.needAlphaBlending?.()) return 'mat:'+m.uniqueId;
  const o=m.serialize(); for(const k of ['name','id','uniqueId','albedo','albedoColor','tags','metadata','reservedDataStore']) delete o[k];   // (albedoColor serializes as 'albedo')
  return 'pbr:'+JSON.stringify(o);
}
function mergeContainerLooks(c){
  if(c.skeletons?.length || c.animationGroups?.length) return 0;
  const scene=c.scene||state.scene, pieces=c.meshes.filter(m=>m.getTotalVertices?.()>0 && m.getTotalIndices?.()>0 && m.material && !m.morphTargetManager && !(m instanceof BABYLON.InstancedMesh) && !m.instances?.length && (m.subMeshes?.length||1)===1);   // (a mesh with instances stays: a glTF mesh used by several nodes, as Sculta writes repeated parts; disposing it took its instances along)
  if(pieces.length<2) return 0;
  const groups=new Map();
  for(const m of pieces){ const k=lookKey(m.material); if(!groups.has(k)) groups.set(k,[]); groups.get(k).push(m); }
  let merged=0;
  for(const [k,list] of groups){
    if(list.length<2) continue;
    const plain=k.startsWith('pbr:'), VB=BABYLON.VertexBuffer, parts=[];
    const allUV=list.every(m=>m.isVerticesDataPresent(VB.UVKind));
    for(const m of list){
      const W=m.computeWorldMatrix(true), vd=BABYLON.VertexData.ExtractFromMesh(m,true,true), n=vd.positions.length/3;
      vd.transform(W); if(W.determinant()<0) for(let i=0;i<vd.indices.length;i+=3){ const t=vd.indices[i+1]; vd.indices[i+1]=vd.indices[i+2]; vd.indices[i+2]=t; }
      if(!vd.normals){ vd.normals=[]; BABYLON.VertexData.ComputeNormals(vd.positions,vd.indices,vd.normals); }
      if(!allUV) vd.uvs=null;
      for(const kind of ['uvs2','uvs3','uvs4','uvs5','uvs6','tangents','matricesIndices','matricesWeights','matricesIndicesExtra','matricesWeightsExtra']) vd[kind]=null;
      if(plain){
        const a=m.material.albedoColor||BABYLON.Color3.White(), col=new Float32Array(n*4), old=vd.colors;
        for(let i=0;i<n;i++){ col[i*4]=a.r*(old?old[i*4]:1); col[i*4+1]=a.g*(old?old[i*4+1]:1); col[i*4+2]=a.b*(old?old[i*4+2]:1); col[i*4+3]=1; }
        vd.colors=col;
      } else if(!list.every(q=>q.isVerticesDataPresent(VB.ColorKind))) vd.colors=null;
      parts.push(vd);
    }
    const all=parts[0]; try{ all.merge(parts.slice(1),true); }catch(e){ console.warn('[merge] skipped',k.slice(0,40),e); continue; }
    const mesh=new BABYLON.Mesh('merged_'+list[0].name,scene); all.applyToMesh(mesh,false); mesh.sideOrientation=list[0].sideOrientation;   // (glTF meshes carry their own winding)
    scene.removeMesh(mesh); c.meshes.push(mesh);
    if(plain){ const mt=list[0].material.clone(list[0].material.name+'_merged'); mt.albedoColor=new BABYLON.Color3(1,1,1); scene.removeMaterial(mt); c.materials.push(mt); state.sharedAssetMats ||= new Set(); state.sharedAssetMats.add(mt); mesh.material=mt; }
    else mesh.material=list[0].material;
    mesh.isPickable=list.some(m=>m.isPickable); mesh.receiveShadows=true;
    for(const m of list){ c.meshes.splice(c.meshes.indexOf(m),1); m.dispose(false,false); }
    merged+=list.length-1;
  }
  return merged;
}
// Bounds of loaded meshes in world space.
function meshBounds(meshes){
  let min=new BABYLON.Vector3(1e9,1e9,1e9),max=new BABYLON.Vector3(-1e9,-1e9,-1e9);
  for(const q of meshes){ if(!(q.getTotalVertices?.()>0)) continue; q.computeWorldMatrix(true); const b=q.getBoundingInfo().boundingBox; min=BABYLON.Vector3.Minimize(min,b.minimumWorld); max=BABYLON.Vector3.Maximize(max,b.maximumWorld); }
  return {min,max};
}
const GEN_ASSET=()=>ASSET_BASE+'models/props/gen/';
const genPrepare=c=>{ for(const m of c.materials) LOOK()?.matte(m); };
const CRATE_SIZE=.5;
function makeCrate(scene,x,z){
  // Keep the simple box as the physics/picking proxy, but make it invisible and
  // attach the same authored GLB used by decorative scenery. This preserves the
  // sandbox interaction contract while eliminating the duplicate generic visual.
  // half a square: small enough to carry in the arms (at .72 it went
  // overhead, bigger than the goblin carrying it)
  const m=BABYLON.MeshBuilder.CreateBox('crate',{size:CRATE_SIZE},scene);
  m.position.set(x,(state.terrainTopY??0)+CRATE_SIZE/2,z); m.isVisible=false;
  addToScene(m,state.materials.wood,{shape:'BOX',mass:1.4,restitution:.12});
  tag(m,'crate',{health:2,material:'wood',flammable:true}); state.props.push(m);
  loadModelInstance(scene,GEN_ASSET(),(window.tablefolkAsset||(f=>f))('crate.glb'),genPrepare).then(result=>{
    if(m.isDisposed()){ for(const q of result.meshes) q.dispose(); return; }
    const root=new BABYLON.TransformNode('crate_visual_root',scene); root.parent=m;
    if(!result.meshes.some(q=>q.getTotalVertices?.()>0)) throw new Error('crate.glb contains no renderable mesh');
    const {min,max}=meshBounds(result.meshes);
    // crate.glb is modelled centred on its origin: centre it on the proxy box
    // (offsetting by half its height alone sank it halfway into the ground).
    const ext=max.subtract(min), scale=CRATE_SIZE/Math.max(ext.x,ext.z,1e-6);
    root.scaling.setAll(scale); root.position.copyFrom(min.add(max).scale(-.5*scale));
    for(const r of result.rootNodes) r.parent=root;
    for(const q of result.meshes){ q.metadata={proxy:m}; q.isPickable=true; q.receiveShadows=true; addShadow(q); }
    m.metadata.asset='crate.glb';
  }).catch(err=>{ console.warn('failed to load crate visual',err); m.isVisible=true; });
  return m;
}
function makeBarrel(scene,x,z){
  const b=BABYLON.MeshBuilder.CreateCylinder('barrel',{height:.78,diameter:.55,tessellation:10},scene);
  b.position.set(x,(state.terrainTopY??0)+.39,z); b.rotation.z=Math.random()*.08; b.isVisible=false;
  addToScene(b,state.materials.wood,{shape:'CYLINDER',mass:1.1,restitution:.22,friction:.55});
  tag(b,'barrel',{health:2,material:'wood',flammable:true}); state.props.push(b);
  loadModelInstance(scene,GEN_ASSET(),(window.tablefolkAsset||(f=>f))('barrel.glb'),genPrepare).then(result=>{
    if(b.isDisposed()){ for(const q of result.meshes) q.dispose(); return; }
    const root=new BABYLON.TransformNode('barrel_visual_root',scene); root.parent=b;
    if(!result.meshes.some(q=>q.getTotalVertices?.()>0)) throw new Error('barrel.glb contains no renderable mesh');
    const {min,max}=meshBounds(result.meshes);
    // Centred on its origin like crate.glb: centre it on the proxy cylinder.
    const ext=max.subtract(min), scale=.78/Math.max(ext.y,1e-6);
    root.scaling.setAll(scale); root.position.copyFrom(min.add(max).scale(-.5*scale));
    for(const r of result.rootNodes) r.parent=root;
    for(const q of result.meshes){ q.metadata={proxy:b}; q.isPickable=true; q.receiveShadows=true; addShadow(q); }
    b.metadata.asset='barrel.glb';
  }).catch(err=>{ console.warn('failed to load barrel visual',err); b.isVisible=true; });
  return b;
}
function makeMushroom(scene,x,z,s=.7){ const root=new BABYLON.TransformNode('mushroom_root',scene); root.position.set(x,state.terrainTopY??0,z); const stem=BABYLON.MeshBuilder.CreateCylinder('mushroom_stem',{height:.42*s,diameter:.18*s,tessellation:7},scene); stem.parent=root; stem.position.y=.21*s; stem.material=state.materials.canvas; const cap=BABYLON.MeshBuilder.CreateSphere('mushroom_cap',{diameter:.52*s,segments:10},scene); cap.parent=root; cap.position.y=.46*s; cap.scaling.y=.38; cap.material=state.materials.mushroom; addShadow(stem); addShadow(cap); tag(root,'mushroom',{health:2,material:'soft',soft:true}); stem.metadata={proxy:root}; cap.metadata={proxy:root}; state.props.push(root); return root; }
// Lamps can't take a real light slot (materials are capped at four lights:
// campfire, lantern, key, rim), so fake their glow with an additive pool of
// light on the ground around them.
function addLampPool(scene,root,{warm=false,y=.025}={}){
  if(warm){
    if(!state.lampPoolWarmMat){
      const size=128, tex=new BABYLON.DynamicTexture('lamp_pool_warm_tex',{width:size,height:size},scene,false);
      const ctx=tex.getContext(), g=ctx.createRadialGradient(size/2,size/2,0,size/2,size/2,size/2);
      g.addColorStop(0,'rgba(255,214,150,0.5)'); g.addColorStop(.45,'rgba(240,180,110,0.2)'); g.addColorStop(1,'rgba(220,150,90,0)');
      ctx.fillStyle=g; ctx.fillRect(0,0,size,size); tex.update(); tex.hasAlpha=true;
      const m=new BABYLON.StandardMaterial('lamp_pool_warm_mat',scene);
      m.diffuseTexture=tex; m.emissiveTexture=tex; m.opacityTexture=tex; m.disableLighting=true; m.useAlphaFromDiffuseTexture=true;
      m.alphaMode=BABYLON.Engine.ALPHA_ADD; m.backFaceCulling=false; m.disableDepthWrite=true;
      state.lampPoolWarmMat=m;
    }
    const disc=BABYLON.MeshBuilder.CreateDisc('lamp_pool',{radius:1.6,tessellation:24},scene);
    disc.rotation.x=Math.PI/2; disc.parent=root; disc.position.y=y; disc.material=state.lampPoolWarmMat; disc.isPickable=false; disc.alphaIndex=5;
    disc.metadata={proxy:root};
    return disc;
  }
  if(!state.lampPoolMat){
    const size=128, tex=new BABYLON.DynamicTexture('lamp_pool_tex',{width:size,height:size},scene,false);
    const ctx=tex.getContext(), g=ctx.createRadialGradient(size/2,size/2,0,size/2,size/2,size/2);
    g.addColorStop(0,'rgba(140,240,220,0.55)'); g.addColorStop(.45,'rgba(90,200,190,0.22)'); g.addColorStop(1,'rgba(60,160,160,0)');
    ctx.fillStyle=g; ctx.fillRect(0,0,size,size); tex.update(); tex.hasAlpha=true;
    const m=new BABYLON.StandardMaterial('lamp_pool_mat',scene);
    m.diffuseTexture=tex; m.emissiveTexture=tex; m.opacityTexture=tex; m.disableLighting=true; m.useAlphaFromDiffuseTexture=true;
    m.alphaMode=BABYLON.Engine.ALPHA_ADD; m.backFaceCulling=false; m.disableDepthWrite=true;
    state.lampPoolMat=m;
  }
  const disc=BABYLON.MeshBuilder.CreateDisc('lamp_pool',{radius:1.5,tessellation:24},scene);
  disc.rotation.x=Math.PI/2; disc.parent=root; disc.position.y=.025; disc.material=state.lampPoolMat; disc.isPickable=false; disc.alphaIndex=5;
  disc.metadata={proxy:root};
}
// Scene lighting presets ("lighting" in a scenario): a time of day in sky.js.
function setLighting(mode='night'){
  // sky.js: bright 10:00, dim 19:00, night 23:00 (moonlit); dark worlds have no sun
  window.tablefolkSky?.setLighting(mode);
  state.lighting=mode;
}
function makeLamp(scene,x,z){ const root=new BABYLON.TransformNode('lamp_root',scene); root.position.set(x,state.terrainTopY??0,z); const pole=BABYLON.MeshBuilder.CreateCylinder('lamp_pole',{height:.85,diameter:.07,tessellation:6},scene); pole.parent=root; pole.position.y=.46; pole.material=state.materials.darkwood; addShadow(pole); const c=createCrystal('lamp_crystal',scene,.38,.14); c.parent=root; c.position.y=.98; c.material=state.materials.magic; addShadow(c); const light=new BABYLON.PointLight('lamp_light',new BABYLON.Vector3(0,.96,0),scene); light.parent=root; light.diffuse=new BABYLON.Color3(.37,.78,.72); light.intensity=.34; light.range=3.1; if(window.TABLEFOLK_GFX?.lite) window.tablefolkScenery?.trackLight(light); tag(root,'lamp',{health:1,material:'crystal'}); pole.metadata={proxy:root}; c.metadata={proxy:root}; addLampPool(scene,root); state.props.push(root); return root; }
function makeBakery(scene){ const x=-7,z=-4.5; const base=BABYLON.MeshBuilder.CreateBox('mushroom_bakery_base',{width:2.15,height:1.25,depth:1.75},scene); base.position.set(x,.62,z); addToScene(base,state.materials.stone,{motion:'static',shape:'BOX',mass:0}); tag(base,'bakery',{health:6,material:'stone'}); const cap=BABYLON.MeshBuilder.CreateSphere('mushroom_bakery_cap',{diameter:2.8,segments:14},scene); cap.position.set(x,1.62,z); cap.scaling.set(1.15,.38,1); cap.material=state.materials.mushroom; addShadow(cap); const door=BABYLON.MeshBuilder.CreateBox('tiny_round_door',{width:.50,height:.72,depth:.06},scene); door.position.set(x,.42,z-.91); door.material=state.materials.wood; const chimney=BABYLON.MeshBuilder.CreateCylinder('chimney',{diameter:.28,height:.72,tessellation:6},scene); chimney.position.set(x+.82,1.95,z+.22); chimney.material=state.materials.stone; addShadow(chimney); makeLamp(scene,x-1.8,z-.2); }
function makeFence(scene,x0,z0,count,dir='x'){ for(let i=0;i<count;i++){ const x=x0+(dir==='x'?i*.52:0),z=z0+(dir==='z'?i*.52:0); const post=BABYLON.MeshBuilder.CreateCylinder('fence_post',{height:.52,diameter:.09,tessellation:5},scene); post.position.set(x,.33,z); addToScene(post,state.materials.wood,{motion:'static',shape:'CYLINDER',mass:0}); tag(post,'fence',{health:1,material:'wood',flammable:true}); } for(const y of [.32,.53]){ const rail=BABYLON.MeshBuilder.CreateBox('fence_rail',{width:dir==='x'?count*.52:.08,height:.07,depth:dir==='x'?.08:count*.52},scene); rail.position.set(x0+(dir==='x'?(count-1)*.26:0),y,z0+(dir==='z'?(count-1)*.26:0)); rail.material=state.materials.wood; addShadow(rail); } }

function noteTextFromHtml(html){ const d=document.createElement('div'); d.innerHTML=String(html||''); return (d.textContent||d.innerText||'').replace(/\s+\n/g,'\n').trim(); }
// The page, portrait like the sheet (.7 x 1), the type sized to how much is
// written: a short note fills the page in big letters (17px on a square
// texture was unreadable from the room).
function noteFontPx(html){ const n=noteTextFromHtml(html).length; return n<40?72:n<90?58:n<180?40:n<360?28:20; }
function renderNoteTexture(scene,html){
  const W=512,H=732, FS=noteFontPx(html);
  const tex=new BABYLON.DynamicTexture('note_tex',{width:W,height:H},scene,true);
  tex.hasAlpha=false;
  // the box's face maps the page sideways: turned a quarter, it reads left to right
  tex.wAng=Math.PI/2;
  const ctx=tex.getContext();
  const drawFallback=()=>{ ctx.fillStyle='#f3ecd8'; ctx.fillRect(0,0,W,H); ctx.fillStyle='#0d0904'; ctx.font='700 '+FS+'px Georgia, serif'; const t=noteTextFromHtml(html); const words=t.split(/\s+/); let line='',y=FS+30; for(const w of words){ if(ctx.measureText(line+w).width>W-60){ ctx.fillText(line,30,y); y+=Math.round(FS*1.3); line=''; } line+=w+' '; if(y>H-20) break; } ctx.fillText(line,30,y); tex.update(); };
  drawFallback();
  (async()=>{
    let html2=String(html||'');
    if(/<img\b[^>]*\bsrc=["']?https?:/i.test(html2)){
      try{ html2=await inlineNoteImages(html2); }catch(e){ /* keep original */ }
    }
    if(window.html2canvas){
      try{
        const host=document.createElement('div');
        host.style.cssText='position:absolute;left:-10000px;top:0;width:'+W+'px;height:'+H+'px;margin:0;padding:30px;box-sizing:border-box;background:#f3ecd8;color:#0d0904;font-weight:700;font-family:Georgia,serif;font-size:'+FS+'px;line-height:1.25;'+(noteTextFromHtml(html).length<120?'display:flex;flex-direction:column;justify-content:center;text-align:center;':'')+'overflow:hidden;word-wrap:break-word;';
        host.innerHTML=html2;
        document.body.appendChild(host);
        let canvas;
        try{ canvas=await html2canvas(host,{backgroundColor:'#f3ecd8',width:W,height:H,windowWidth:W,windowHeight:H,scale:1,useCORS:true,allowTaint:false,logging:false}); }
        finally{ host.remove(); }
        ctx.fillStyle='#f3ecd8'; ctx.fillRect(0,0,W,H);
        ctx.drawImage(canvas,0,0,W,H); tex.update();
        return;
      }catch(e){ console.warn('note html2canvas failed, trying SVG fallback',e); }
    }
    if(typeof renderNoteTextureSVG==='function') renderNoteTextureSVG(tex,ctx,W,H,html2);
  })();
  return tex;
}
async function inlineNoteImages(html){
  const d=document.createElement('div'); d.innerHTML=String(html||'');
  const imgs=Array.from(d.querySelectorAll('img'));
  await Promise.all(imgs.map(async im=>{
    const src=im.getAttribute('src')||'';
    if(!/^https?:/i.test(src)) return;
    try{
      const r=await fetch(src,{mode:'cors'});
      if(!r.ok) throw new Error('http '+r.status);
      const b=await r.blob();
      const dataUrl=await new Promise((res,rej)=>{ const fr=new FileReader(); fr.onload=()=>res(fr.result); fr.onerror=rej; fr.readAsDataURL(b); });
      im.setAttribute('src',dataUrl);
    }catch(e){
      im.removeAttribute('src');
      im.setAttribute('alt','[image unavailable]');
      im.setAttribute('style','display:inline-block;width:96px;height:96px;border:1px dashed #7a6a55;color:#7a6a55;font-size:12px;text-align:center;line-height:96px;');
    }
  }));
  return d.innerHTML;
}
// A note is one sheet in paper proportions (.7 x 1, an A-page), shown at
// three sizes: lying on the floor (NOTE_FLOOR of it), pinned to a wall (full
// size, upright, so it reads from the room: "wall": "north" in a scenario,
// or note() written facing a wall), and held (NOTE_HELD: paper next to a
// person; beginCarry). Lit like paper, a little grey, with no glow of its
// own: emissive, or near-white under a torch, it bloomed into a white haze
// and the writing faded.
// No physics body: it only lies, hangs or is carried, and its size changes.
const NOTE_FLOOR=.5, NOTE_HELD=.3;
const NOTE_WALLS={n:[0,-1],north:[0,-1],s:[0,1],south:[0,1],e:[-1,0],east:[-1,0],w:[1,0],west:[1,0]};
function makeNote(scene,x,z,html='<p>empty note</p>',opts={}){
  const m=BABYLON.MeshBuilder.CreateBox('note',{width:.7,height:.015,depth:1},scene);
  const mat=new BABYLON.StandardMaterial('note_mat',scene);
  const tex=renderNoteTexture(scene,html);
  mat.diffuseTexture=tex; mat.diffuseColor=new BABYLON.Color3(.72,.69,.64);
  mat.specularColor=new BABYLON.Color3(.08,.08,.08);
  m.material=mat; m.isPickable=true; m.receiveShadows=true;
  tag(m,'note',{health:1,material:'paper',flammable:true});
  const mm=meta(m); mm.noteHtml=String(html||''); mm.noteText=noteTextFromHtml(html); mm.ownsMaterial=true;
  const wall=NOTE_WALLS[String(opts.wall||'').toLowerCase()];
  if(wall) pinNote(m,x,z,wall); else layNote(m,x,z);
  state.props.push(m);
  return m;
}
// upright on the wall on side `wall` ([dx, dz]) of square (x, z), facing into it
function pinNote(m,x,z,wall){
  const top=state.terrainTopY??0;
  // as big as fits the wall: up to a square tall, its top a little below the wall's
  const h=wallH(), k=Math.min(1,Math.max(.35,(h-.25)*.8)), cy=top+Math.min(h-.12-k/2,.1+k/2+(h-k)*.45);
  m.rotationQuaternion=null; m.scaling.setAll(k);
  m.rotation.set(-Math.PI/2,Math.atan2(-wall[0],-wall[1]),0);
  m.position.set(x+wall[0]*.47,cy,z+wall[1]*.47);
  const mm=meta(m); mm.wall=wall; mm.noteCell=[x,z];
  // saved with it (getObjects, freezeLayout): which wall, on which square
  mm.opts={...(mm.opts||{}),wall:wall[1]<0?'north':wall[1]>0?'south':wall[0]<0?'east':'west'};
}
function layNote(m,x,z){
  // turned to read from the south, where the camera looks from
  m.rotationQuaternion=null; m.scaling.setAll(NOTE_FLOOR); m.rotation.set(0,Math.PI,0);
  // on top of the floor tiles (painted floors stand a little above the ground)
  m.position.set(x,(state.terrainTopY??0)+.075,z);
  const mm=meta(m); delete mm.wall; delete mm.noteCell; if(mm.opts) delete mm.opts.wall;
}

function noteHtmlWithImage(o){
  const words=o.text ? '<p>'+String(o.text).replace(/[<&>]/g,c=>({'<':'&lt;','&':'&amp;','>':'&gt;'}[c]))+'</p>' : '';
  const src=typeof o.image==='string' && /^(data:image\/|https?:\/\/|\/)/.test(o.image) ? o.image.replace(/"/g,'%22') : '';
  return src ? `<img src="${src}" style="width:100%;display:block"/>${words.replace('<p>','<p style="font-size:24px;line-height:1.2;margin:10px 0 0;text-align:center">')}` : (words||'<p>...</p>');
}
// A picture: a framed painting, a woven tapestry or an inn's sign, on the
// wall of its square ("wall": north, south, east, west; facing into the
// square, like a pinned note) or, without a wall, standing on two posts.
//   {"type": "picture", "style": "painting|tapestry|sign", "wall": "north",
//    "image": "data:image/jpeg;base64,...", "title": "The Foaming Tankard", "prompt": "..."}
// "image" is painted in the world builder (app/builder-paint.js) from
// "prompt"; without one the board shows its title (or a plain canvas). Static,
// not carried, no physics body.
const PICTURE_STYLES={
  painting:{w:.8,h:.8,frame:'#4a3218',edge:.06,cloth:false},
  tapestry:{w:.8,h:1.45,frame:'#7a2630',edge:.035,cloth:true},
  sign:{w:1.15,h:.7,frame:'#6b4423',edge:.05,cloth:false},
};
function pictureTexture(scene,st,w,h,o){
  const W=512, H=Math.round(512*h/w), cv=document.createElement('canvas'); cv.width=W; cv.height=H;
  const tex=new BABYLON.DynamicTexture('picture_tex',cv,scene,true); tex.hasAlpha=false;
  const title=String(o.title||'').trim().slice(0,60), e=Math.round(W*st.edge/w*1.2);
  const paint=img=>{
    const c=cv.getContext('2d');
    c.fillStyle=st.frame; c.fillRect(0,0,W,H);
    if(st.cloth){ c.fillStyle='rgba(255,255,255,.06)'; for(let y=0;y<H;y+=4) c.fillRect(0,y,W,1); }
    const band=title ? Math.round(H*(st===PICTURE_STYLES.sign ? (img ? .26 : 1) : .14)) : 0;
    const ix=e, iy=e, iw=W-2*e, ih=H-2*e-(img ? band : 0);
    if(img && ih>20){
      const k=Math.max(iw/img.naturalWidth,ih/img.naturalHeight), sw=iw/k, sh=ih/k;
      c.drawImage(img,(img.naturalWidth-sw)/2,(img.naturalHeight-sh)/2,sw,sh,ix,iy,iw,ih);
      if(st.cloth){ c.globalAlpha=.18; c.fillStyle='#000'; for(let y=iy;y<iy+ih;y+=3) c.fillRect(ix,y,iw,1); c.globalAlpha=1; }
      c.strokeStyle='rgba(0,0,0,.45)'; c.lineWidth=3; c.strokeRect(ix,iy,iw,ih);
    } else if(!title){ c.fillStyle=st.cloth?'#b88a4a':'#d9cfb8'; c.fillRect(ix,iy,iw,ih); }
    if(title){
      const by=img ? H-e-band : e, bh=img ? band : H-2*e;
      let fs=Math.round(Math.min(bh*.62,W*.14)); c.font=`700 ${fs}px Georgia,serif`;
      while(fs>14 && c.measureText(title).width>W-2*e-16){ fs-=2; c.font=`700 ${fs}px Georgia,serif`; }
      c.textAlign='center'; c.textBaseline='middle'; c.fillStyle=st.cloth?'#f1d48a':'#f6e7c4';
      c.shadowColor='rgba(0,0,0,.6)'; c.shadowBlur=4; c.fillText(title,W/2,by+bh/2); c.shadowBlur=0;
    }
    tex.update();
  };
  paint(null);
  const src=typeof o.image==='string' ? o.image : '';
  if(/^(data:image\/|https?:\/\/|\/)/.test(src)){ const img=new Image(); img.crossOrigin='anonymous'; img.onload=()=>{ try{ paint(img); }catch(e){ console.warn('[picture]',e); } }; img.src=src; }
  return tex;
}
function makePicture(scene,x,z,opts={}){
  const st=PICTURE_STYLES[opts.style]||PICTURE_STYLES.painting;
  const wall=NOTE_WALLS[String(opts.wall||'').toLowerCase()];
  const top=state.terrainTopY??0, H=wallH();
  let w=st.w, h=st.h;
  if(wall && h>H-.3){ const k=(H-.3)/h; w*=k; h*=k; }
  const back=BABYLON.MeshBuilder.CreateBox('picture',{width:w,height:h,depth:.05},scene);
  // matte: paint and cloth have no shine (no highlight, no reflection of the sky)
  const bm=colorMat(scene,'picture_back',BABYLON.Color3.FromHexString(st.frame).scale(.8)); bm.roughness=1; bm.specularIntensity=0; bm.environmentIntensity=st.cloth?.25:.4; back.material=bm;
  const face=BABYLON.MeshBuilder.CreatePlane('picture_face',{width:w,height:h},scene);
  const fm=new BABYLON.StandardMaterial('picture_mat',scene); fm.diffuseTexture=pictureTexture(scene,st,w,h,opts);
  fm.specularColor=BABYLON.Color3.Black(); fm.specularPower=1; fm.emissiveColor=new BABYLON.Color3(.12,.11,.1); face.material=fm;
  face.parent=back; face.position.z=-.027; face.isPickable=false;
  back.receiveShadows=true; face.receiveShadows=true;
  tag(back,'picture',{health:2,material:st.cloth?'cloth':'wood',flammable:true});
  const mm=meta(back); mm.ownsMaterial=true;
  mm.opts={}; for(const k of ['style','wall','image','title','prompt']) if(opts[k]!=null && opts[k]!=='') mm.opts[k]=opts[k];
  if(wall){
    // facing into the square: the plane's front looks along -wall
    back.rotation.set(0,Math.atan2(-wall[0],-wall[1])+Math.PI,0);
    const cy=top+Math.min(H-.12-h/2,.15+h/2+(H-h)*.5);
    back.position.set(x+wall[0]*.46,cy,z+wall[1]*.46);
    mm.noteCell=[x,z];   // saved (getObjects) by its square, not its spot on the wall
    mm.opts.wall=wall[1]<0?'north':wall[1]>0?'south':wall[0]<0?'east':'west';
  } else {
    // on two posts, facing south (toward the usual camera) unless turned
    back.rotation.set(0,Math.PI+(+opts.ry||0),0);
    back.position.set(x,top+1.15+h/2-.3,z);
    for(const sx of [-1,1]){ const p=BABYLON.MeshBuilder.CreateBox('picture_post',{height:back.position.y-top+h/2-.05,width:.07,depth:.07},scene); p.material=bm; p.parent=back; p.position.set(sx*(w/2-.06),-(back.position.y-top)/2+h/4-.02,.05); p.isPickable=false; }
  }
  state.props.push(back);
  return back;
}

function makeShrine(scene){ const plinth=makeBlock(scene,4.5,-6.5,true); plinth.name='cracked_shrine_plinth'; plinth.scaling.set(1.2,.72,1.2); const c=createCrystal('hero_crystal',scene,1.35,.32); c.position.set(4.5,1.25,-6.5); c.material=state.materials.magic; addShadow(c); tag(c,'crystal',{health:3,material:'crystal'}); state.props.push(c); const l=new BABYLON.PointLight('shrine_glow',new BABYLON.Vector3(4.5,1.1,-6.5),scene); l.diffuse=new BABYLON.Color3(.25,.9,.85); l.intensity=.38; l.range=4.2; }
function makeBridge(scene){ for(let i=0;i<6;i++){ const plank=BABYLON.MeshBuilder.CreateBox('bridge_plank',{width:.86,height:.10,depth:.42},scene); plank.position.set(7+i*.78,.08,4.8+Math.sin(i)*.05); plank.material=state.materials.wood; addBody(plank,'static','BOX',0); plank.receiveShadows=true; tag(plank,'bridge',{health:2,material:'wood',flammable:true}); state.blocks.push(plank); } }
function scatter(scene){ for(let i=0;i<18;i++) makeMushroom(scene,-10+Math.random()*6,4+Math.random()*6,.55+Math.random()*.55); for(let i=0;i<13;i++) makeBlock(scene,Math.round(2+Math.random()*8),Math.round(-9+Math.random()*4),Math.random()<.65); for(let i=0;i<22;i++){ const r=BABYLON.MeshBuilder.CreatePolyhedron('rock',{type:2,size:.25+Math.random()*.35},scene); r.position.set(-12+Math.random()*24,.14,-12+Math.random()*24); r.material=state.materials.stone; addBody(r,'static','BOX',0); addShadow(r); tag(r,'rock',{health:2,material:'stone'}); } }
async function scatterRealProps(scene){
  const scatterProps=[
    ['Barrel.gltf',{type:'barrel',w:.65,h:.9,d:.65,shape:'CYLINDER',mass:1.1,scale:.82,visualYOffset:.42,flammable:true}],
    ['Crate_Wooden.gltf',{type:'crate',w:.85,h:.85,d:.85,mass:1.35,scale:.85,visualYOffset:.43,flammable:true}],
    ['Bucket_Wooden_1.gltf',{type:'bucket',w:.55,h:.62,d:.55,mass:.6,scale:.72,visualYOffset:.31,flammable:true}],
    ['Bag.gltf',{type:'bag',w:.55,h:.62,d:.55,mass:.45,scale:.85,visualYOffset:.31,flammable:true}],
    ['Chest_Wood.gltf',{type:'chest',w:1.05,h:.75,d:.75,mass:1.2,scale:.55,visualYOffset:.38,flammable:true}],
  ];
  const fixedPositions=[[-1.8,1.2],[1.8,1.7],[0.2,2.7],[2.8,0.1],[-6.0,-2.9],[-5.0,-3.2],[-7.7,-3.2],[-7.9,-5.8],[-5.9,-6.1],[-6.8,-6.2],[4.2,-4.8],[5.4,-5.2],[6.5,-4.6],[3.4,-7.5],[3.0,-6.4],[3.7,-6.1],[8.2,3.3],[-3.4,1.0],[5.0,-6.0],[5.4,-6.25],[-6.8,-4.7],[4.8,-4.3],[-8.7,-3.95],[-1.5,1.8],[5.8,2.2]];
  function tooClose(x,z){ for(const [fx,fz] of fixedPositions){ if(Math.abs(x-fx)<1.5 && Math.abs(z-fz)<1.5) return true; } for(const p of state.props){ if(p.isDisposed?.()) continue; const pp=p.getAbsolutePosition?.()||p.position; if(Math.abs(x-pp.x)<1.2 && Math.abs(z-pp.z)<1.2) return true; } return false; }
  for(let i=0;i<12;i++){
    const [file,base]=pickRandom(scatterProps);
    let x,z,tries=0;
    do { x=clamp(Math.round(-4+Math.random()*10),-14,14); z=clamp(Math.round(-2+Math.random()*7),-14,14); tries++; } while(tooClose(x,z) && tries<20);
    await importPropAsset(scene,file,{...base,x,z,y:0.5});
  }
  log('scattered 12 real GLTF props');
}
function buildWorld(scene){ const water=state.materials.water; for(let x=-WORLD.half;x<WORLD.half;x++){ for(let z=-WORLD.half;z<WORLD.half;z++){ let material='grass'; if(Math.abs(z)<2 && x>-9 && x<9) material='dirt'; if(x>6 && z>3) material='water'; if(x>2 && z<-5) material='stone'; const t=makeTile(scene,x+.5,z+.5,material); if(material==='water') { t.material=water; t.position.y=-.09; } } }
  for(let x=-16;x<=16;x++){ makeBlock(scene,x,-16,Math.random()<.3); makeBlock(scene,x,16,Math.random()<.3); } for(let z=-15;z<=15;z++){ makeBlock(scene,-16,z,Math.random()<.3); makeBlock(scene,16,z,Math.random()<.3); }
  makeBakery(scene); makeFence(scene,-9.4,-2.2,9,'x'); makeFence(scene,-9.4,-2.2,6,'z'); makeShrine(scene); makeBridge(scene); makeLamp(scene,-1.5,1.8); makeLamp(scene,5.8,2.2); scatter(scene);
}

// ---- painted floor tiles ----
// Per-cell floor tiles laid over the island (scenarios: "paint stone at
// north", "floor stone", paths). Each painted cell is a slightly inset,
// rounded tabletop floor tile, so it reads as a placed piece even though the
// game grid is offset half a cell from the grass tiles. One mesh per
// material+tint with thin instances. Water and lava block placement.
const PAINT_MATERIALS={
  stone:{file:'stone_blocks.png',color:[.78,.77,.74],glyph:'^',name:'stone floor'},
  flagstone:{file:'stone_soft.png',color:[.70,.70,.68],glyph:'^',name:'stone floor'},
  dirt:{file:'dirt_path.png',color:[1,1,1],glyph:':',name:'dirt/path'},
  wood:{file:'wood_planks.png',color:[.95,.9,.85],glyph:'_',name:'wooden floor'},
  sand:{file:'dirt_loam.png',color:[1.25,1.1,.8],glyph:'.',name:'sand'},
  grass:{file:'grass_meadow.png',color:[1,1,1],glyph:',',name:'grass'},
  // Water and lava are laid unturned and edge to edge, so neighbouring cells
  // join into one surface that flows the same way.
  water:{file:'water_soft.png',color:[.55,.8,1],glyph:'~',name:'water',emissive:[.02,.06,.09],blocks:true,aligned:true},
  lava:{proc:'lava',color:[1,1,1],glyph:'&',name:'lava',emissive:[1,1,1],blocks:true,aligned:true},
  // modern floors: glossy (rough + clear coat); 'tile' is drawn, not a file
  oak:{proc:'oak',color:[1,1,1],glyph:'_',name:'wooden floor',rough:.32,coat:.5,aligned:true},
  tile:{proc:'tile',color:[.93,.92,.9],glyph:'_',name:'tiled floor',rough:.22,coat:.6,aligned:true},
  concrete:{file:'stone_soft.png',color:[.78,.78,.77],glyph:'_',name:'concrete floor',rough:.4,coat:.35},
  carpet:{color:[.40,.45,.50],glyph:'_',name:'carpet',rough:.95},
  // Not a floor: removes the board tile, so the sea shows through (coasts,
  // islands, channels). Walking onto it is a fall.
  sea:{color:[0,0,0],glyph:'~',name:'sea',hole:true},
};
// Large porcelain tiles: 2x2 per cell, thin grout.
// Molten lava, seamless: mostly red-orange melt, bright yellow cracks, a few
// small islands of black crust. Returns the colour and the glow texture
// (cracks and melt glow, crust doesn't) plus the canvas for relief.
function lavaTextures(sc){
  if(state.lavaTex) return state.lavaTex;
  const N=256, col=document.createElement('canvas'), glow=document.createElement('canvas'); col.width=col.height=glow.width=glow.height=N;
  const ci=col.getContext('2d').createImageData(N,N), gi=glow.getContext('2d').createImageData(N,N), T=Math.PI*2/N;
  // Integer frequencies keep every term periodic over the tile.
  const waves=[[2,1,.0,1],[1,3,1.3,.8],[3,-2,2.1,.6],[5,4,.7,.35],[-4,6,2.9,.3],[7,-5,1.7,.2],[9,8,.4,.12]];
  const f=(x,y)=>{ let v=0; for(const [k,l,ph,a] of waves) v+=a*Math.sin(T*(k*x+l*y)+ph); return v/2.3; };
  const mix=(a,b,t)=>a+(b-a)*Math.max(0,Math.min(1,t));
  for(let y=0;y<N;y++) for(let x=0;x<N;x++){
    const v=f(x,y), crack=Math.max(0,1-Math.abs(v-.05)/.06), crust=Math.max(0,(v-.62)/.14), i=(y*N+x)*4;
    let r=mix(.62,.95,.5+v), g=mix(.10,.30,.5+v*.5), b=.03;                      // red to orange melt
    r=mix(r,1,crack); g=mix(g,.72,crack); b=mix(b,.12,crack);                    // yellow-orange cracks
    const k=Math.min(1,crust); r=mix(r,.07,k); g=mix(g,.04,k); b=mix(b,.03,k);   // black crust
    ci.data[i]=r*255; ci.data[i+1]=g*255; ci.data[i+2]=b*255; ci.data[i+3]=255;
    const gl=(1-k)*(.55+crack*.6);
    gi.data[i]=Math.min(255,r*gl*255); gi.data[i+1]=Math.min(255,g*gl*255); gi.data[i+2]=Math.min(255,b*gl*255); gi.data[i+3]=255;
  }
  col.getContext('2d').putImageData(ci,0,0); glow.getContext('2d').putImageData(gi,0,0);
  const mk=(name,cv)=>{ const t=new BABYLON.DynamicTexture(name,cv,sc,true); t.update(false); t.wrapU=t.wrapV=BABYLON.Texture.WRAP_ADDRESSMODE; return t; };
  return state.lavaTex={ color:mk('lava_col',col), glow:mk('lava_glow',glow), canvas:col };
}
function tileFloorTexture(sc){
  const N=256, cv=document.createElement('canvas'); cv.width=cv.height=N;
  const g=cv.getContext('2d');
  g.fillStyle='#b9b6b0'; g.fillRect(0,0,N,N);
  for(let i=0;i<2;i++) for(let j=0;j<2;j++){
    const v=236+((i*3+j*5)%3)*4;
    g.fillStyle=`rgb(${v},${v-1},${v-3})`; g.fillRect(i*N/2+3,j*N/2+3,N/2-6,N/2-6);
  }
  const t=new BABYLON.DynamicTexture('paint_tile_tex',cv,sc,true); t.update();
  return t;
}
// Light oak boards: four per cell, running continuously across cells (tiles
// with "aligned" skip the random quarter turns), staggered butt joints.
function oakFloorTexture(sc){
  const N=256, cv=document.createElement('canvas'); cv.width=cv.height=N;
  const g=cv.getContext('2d'); let seed=7;
  const rnd=()=>{ seed=(seed*16807)%2147483647; return seed/2147483647; };
  for(let b=0;b<4;b++){
    const y0=b*N/4, joint=Math.floor(rnd()*N);
    for(const [x0,x1] of [[0,joint],[joint,N]]){
      const t=.92+rnd()*.14;
      g.fillStyle=`rgb(${Math.round(214*t)},${Math.round(178*t)},${Math.round(132*t)})`; g.fillRect(x0,y0,x1-x0,N/4);
      for(let k=0;k<7;k++){ // grain
        g.strokeStyle=`rgba(120,80,40,${.05+rnd()*.07})`; g.lineWidth=1+rnd()*1.5;
        const yy=y0+4+rnd()*(N/4-8); g.beginPath(); g.moveTo(x0,yy);
        for(let x=x0;x<=x1;x+=16) g.lineTo(x,yy+Math.sin(x*.05+k)*1.5); g.stroke();
      }
      g.fillStyle='rgba(70,45,25,.55)'; g.fillRect(x0,y0,1.5,N/4);
    }
    g.fillStyle='rgba(70,45,25,.6)'; g.fillRect(0,y0,N,1.5);
  }
  const t=new BABYLON.DynamicTexture('paint_oak_tex',cv,sc,true); t.update();
  return t;
}
function paintKey(x,z){ return Math.round(x)+','+Math.round(z); }
let paintRebuildQueued=false;
function schedulePaintRebuild(){ if(paintRebuildQueued) return; paintRebuildQueued=true; queueMicrotask(()=>{ paintRebuildQueued=false; try{ rebuildPaint(); }catch(e){ console.warn('paint rebuild failed',e); } }); }
// cells: [{x,z,mat,tint?}] ; mat 'none' erases.
function setPaint(cells,{replace=false}={}){
  if(replace || !state.paint) state.paint=new Map();
  for(const c of cells||[]){
    const k=paintKey(c.x,c.z);
    if(!c.mat || c.mat==='none') state.paint.delete(k);
    else if(PAINT_MATERIALS[c.mat]) state.paint.set(k,{mat:c.mat,tint:c.tint||null});
  }
  schedulePaintRebuild();
}
function paintAt(x,z){ return state.paint?.get(paintKey(x,z))||null; }
function paintMaterial(mat,tint){
  state.paintMats ||= new Map();
  const key=mat+'|'+(tint||'');
  if(state.paintMats.has(key)) return state.paintMats.get(key);
  const def=PAINT_MATERIALS[mat], sc=state.scene;
  const m=new BABYLON.PBRMaterial('paint_'+key,sc);
  const tx=def.file ? new BABYLON.Texture(ASSET+def.file,sc,true,false,BABYLON.Texture.TRILINEAR_SAMPLINGMODE) : def.proc==='tile' ? tileFloorTexture(sc) : def.proc==='oak' ? oakFloorTexture(sc) : def.proc==='lava' ? lavaTextures(sc).color : null;
  if(tx){ tx.wrapU=tx.wrapV=BABYLON.Texture.WRAP_ADDRESSMODE; tx.anisotropicFilteringLevel=8; }
  m.albedoTexture=tx; m.metallic=0; m.roughness=def.rough??(mat==='water'?.25:.85); m.environmentIntensity=.6; m.specularIntensity=mat==='water'||def.coat?1:.4; m.maxSimultaneousLights=8;
  if(def.coat) plasticFinish(m,{coat:def.coat,coatRough:.1});
  let col=new BABYLON.Color3(...def.color);
  if(tint){ try{ col=BABYLON.Color3.FromHexString(tint); }catch{} }
  m.albedoColor=col;
  if(def.emissive) m.emissiveColor=new BABYLON.Color3(...def.emissive);
  // Relief from the floor's own texture (brightness as height), so painted
  // floors aren't flat decals beside the sculpted tiles. Water stays smooth.
  const HD=window.TablefolkHD;
  // water: dark, calm, a little reflective (the terrain under it is mud, so the shore blends)
  if(mat==='water'){ m._tfMatte=true; m.albedoColor=new BABYLON.Color3(.05,.09,.10); m.roughness=.12; m.alpha=.8; m.environmentIntensity=.9; m.specularIntensity=1; m.emissiveColor=new BABYLON.Color3(0,0,0); }
  if(mat==='lava'){ m.roughness=.55; m.emissiveTexture=lavaTextures(sc).glow; m.emissiveColor=new BABYLON.Color3(1.4,1.4,1.4); }
  if(FLOWING[mat]) animateFlow();
  if(HD && tx){
    const bump=cv=>{ const n=HD.dyn(sc,'paint_n_'+key,HD.normalFromCanvas(cv,def.relief??(mat==='water'?3.2:2.4))); n.anisotropicFilteringLevel=8; m.bumpTexture=n; m.bumpTexture.level=mat==='water'?1.3:.9; };
    if(def.file) HD.loadImage(ASSET+def.file).then(img=>{ const cv=HD.canvasOf(img.width,img.height); cv.getContext('2d').drawImage(img,0,0); bump(cv); }).catch(e=>console.warn('floor relief',e));
    else if(mat==='lava') bump(lavaTextures(sc).canvas);
    else if(tx.getContext) try{ bump(tx.getContext().canvas); }catch(e){ console.warn('floor relief',e); }
  }
  state.paintMats.set(key,m);
  return m;
}
// Solid floors: real geometry instead of flat textured overlays, which never
// caught the light the way the sculpted tiles and props do. Every piece of a
// floor type is merged into one mesh (one draw call; a piece is 12
// triangles). Wood/oak are planks, tile ceramic squares, concrete slabs,
// all with rounded edges (the wall stones' bevel normal map) and the glossy
// miniature finish; carpet is a raised continuous pile with a fabric grain.
const SOLID_FLOORS={
  wood:{color:[.40,.25,.13],layout:'planks',finish:'gloss'}, oak:{color:[.60,.43,.26],layout:'planks',finish:'gloss'},
  tile:{color:[.78,.77,.74],layout:'squares',finish:'glaze'}, concrete:{color:[.50,.50,.49],layout:'slab',finish:'satin'},
  carpet:{color:[.12,.17,.42],layout:'pile',finish:'fabric'},   // a royal-blue rug (buildRug)
};
const FLOOR_FINISH={ gloss:{rough:.34,coat:.6}, glaze:{rough:.16,coat:.85}, satin:{rough:.55,coat:.2}, fabric:{rough:.95,coat:0,fabric:true}, rock:{rough:.7,coat:.15} };
function fabricNormal(sc){
  const N=128, cv=document.createElement('canvas'); cv.width=cv.height=N;
  const g=cv.getContext('2d'), img=g.createImageData(N,N);
  for(let i=0;i<N*N;i++){ const v=110+Math.random()*90; img.data[i*4]=img.data[i*4+1]=img.data[i*4+2]=v; img.data[i*4+3]=255; }
  g.putImageData(img,0,0);
  const HD=window.TablefolkHD; if(!HD) return null;
  const t=HD.dyn(sc,'carpet_n',HD.normalFromCanvas(cv,3)); t.uScale=t.vScale=3; return t;
}
function floorMaterial(finish){
  state.floorMats ||= {};
  if(state.floorMats[finish]) return state.floorMats[finish];
  const f=FLOOR_FINISH[finish], sc=state.scene, m=new BABYLON.PBRMaterial('floor_'+finish+'_mat',sc);
  m.albedoColor=new BABYLON.Color3(1,1,1); m.metallic=0; m.roughness=f.rough; m.environmentIntensity=.85; m.specularIntensity=f.fabric?.3:.7; m.maxSimultaneousLights=8;
  if(f.coat) plasticFinish(m,{coat:f.coat,coatRough:.1});
  applyClayLook(m,sc,{detail:.08,detailScale:4});
  if(f.fabric){ m.bumpTexture=fabricNormal(sc); m.sheen.isEnabled=true; m.sheen.intensity=.5; m.sheen.color=new BABYLON.Color3(.8,.85,.95); }
  else { m.bumpTexture=bevelNormalTexture(sc); m.bumpTexture.level=1; }
  state.sharedAssetMats ||= new Set(); state.sharedAssetMats.add(m);
  return state.floorMats[finish]=m;
}
// Carpet is a woven rug (2026-11-07; it was a grey slab with a random-noise
// normal that read as gravel in concrete): a thin slab per cell whose top
// shows a painted design from an atlas, one variant per edge mask, so every
// connected patch gets its own frame. The border (binding, gold lines, a
// band of a contrasting colour with gold dots) runs along every side that
// meets bare floor and turns inner corners; the field is a two-tone diamond
// lattice with a medallion per cell and rosettes where cells meet. A fine
// basket weave (second UV set, world-tiled) and a light clear coat give the
// same glossy-miniature finish as the other floors. A paint tint changes the
// field colour (the band picks a contrasting crimson or navy).
const RUG_H=.03;
function rugWeaveTexture(sc){
  if(state.rugWeave && !state.rugWeave.isDisposed?.() && state.rugWeave.getScene?.()===sc) return state.rugWeave;
  const N=128, P=8, h=new Float32Array(N*N);
  for(let y=0;y<N;y++) for(let x=0;x<N;x++){
    const along=((x/P|0)+(y/P|0))%2===0, a=along?x:y, c=along?y:x;
    const across=Math.cos(Math.PI*((c%P)-(P-1)/2)/P);          // round thread profile
    const lift=.75+.25*Math.cos(2*Math.PI*((a%(P*2))/(P*2)));  // dips where it passes under
    h[y*N+x]=across*lift;
  }
  const cv=document.createElement('canvas'); cv.width=cv.height=N;
  const g=cv.getContext('2d'), img=g.createImageData(N,N), at=(x,y)=>h[((y+N)%N)*N+((x+N)%N)], s=1.6;
  for(let y=0;y<N;y++) for(let x=0;x<N;x++){
    const nx=-(at(x+1,y)-at(x-1,y))*s, ny=(at(x,y+1)-at(x,y-1))*s, l=Math.hypot(nx,ny,1), i=(y*N+x)*4;
    img.data[i]=(nx/l*.5+.5)*255; img.data[i+1]=(ny/l*.5+.5)*255; img.data[i+2]=(1/l*.5+.5)*255; img.data[i+3]=255;
  }
  g.putImageData(img,0,0);
  const t=new BABYLON.DynamicTexture('rug_weave_n',cv,sc,true); t.update(); t.wrapU=t.wrapV=BABYLON.Texture.WRAP_ADDRESSMODE; t.anisotropicFilteringLevel=8;
  t.coordinatesIndex=1; t.level=.55;
  return state.rugWeave=t;
}
// mask bits: 1 lowU (x-1) 2 highU (x+1) 4 lowV (z-1) 8 highV (z+1) edges;
// 16/32/64/128 inner corners (lowU-lowV, highU-lowV, lowU-highV, highU-highV).
function drawRugCell(data,stride,ox,oy,S,G,mask,F){
  const field=F, band=F[2]>F[0] ? [.50,.07,.09] : [.08,.11,.32], gold=[.86,.64,.24], bind=F.map(c=>c*.38), px=1/S;
  const sm=(d,w)=>Math.max(0,Math.min(1,(w-d)/px+.5));        // coverage of "d < w"
  const mix=(a,b,k)=>[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k];
  for(let py=0;py<S+2*G;py++) for(let pxi=0;pxi<S+2*G;pxi++){
    const u=Math.min(1-px/2,Math.max(px/2,(pxi-G+.5)/S)), v=1-Math.min(1-px/2,Math.max(px/2,(py-G+.5)/S));
    // field: diamond lattice through the edge midpoints, medallion, corner rosettes
    const dia=Math.abs(u-.5)+Math.abs(v-.5), r=Math.hypot(u-.5,v-.5), th=Math.atan2(v-.5,u-.5);
    let c=mix(F.map(k=>k*.86),F.map(k=>Math.min(1,k*1.1)),sm(dia,.5));
    c=mix(c,gold,sm(Math.abs(dia-.5),.006));
    c=mix(c,F.map(k=>k*.62),sm(Math.abs(dia-.43),.004));
    c=mix(c,band,sm(r,.13)); c=mix(c,gold,sm(Math.abs(r-.137),.008));
    c=mix(c,gold,sm(r,.1*(.55+.45*Math.abs(Math.cos(4*th))))); c=mix(c,band,sm(r,.035)); c=mix(c,gold,sm(r,.016));
    const rc=Math.hypot(Math.min(u,1-u),Math.min(v,1-v));
    c=mix(c,band,sm(rc,.075)); c=mix(c,gold,sm(Math.abs(rc-.078),.008)); c=mix(c,gold,sm(rc,.02));
    // border: distance to the nearest framed side or inner corner
    let d=9, along=0;
    if(mask&1 && u<d){ d=u; along=v; } if(mask&2 && 1-u<d){ d=1-u; along=v; }
    if(mask&4 && v<d){ d=v; along=u; } if(mask&8 && 1-v<d){ d=1-v; along=u; }
    for(const [bit,cu,cv2] of [[16,0,0],[32,1,0],[64,0,1],[128,1,1]]) if(mask&bit){ const du=Math.abs(u-cu), dv=Math.abs(v-cv2), e=Math.max(du,dv); if(e<d){ d=e; along=du>dv?v:u; } }
    if(d<.2){
      let b=mix(F.map(k=>k*.5),c,1-sm(d,.172));                  // thin dark line inside the frame
      b=mix(b,gold,sm(d,.158)); b=mix(b,band,sm(d,.143));
      const ph=((along*6)%1)-.5, dot=Math.hypot(ph/6,d-.094);       // dots down the band, 6 a cell
      b=mix(b,gold,sm(dot,.019)); b=mix(b,band,sm(dot,.008));
      b=mix(b,gold,sm(d,.047)); b=mix(b,bind,sm(d,.032));
      c=b;
    }
    const n=.94+Math.random()*.08, i=((oy+py)*stride+ox+pxi)*4;
    data[i]=Math.min(255,c[0]*n*255); data[i+1]=Math.min(255,c[1]*n*255); data[i+2]=Math.min(255,c[2]*n*255); data[i+3]=255;
  }
}
// A static collision surface matching a floor mesh (rug, planks, tiles,
// slabs): loose things rest on the floor's top instead of settling through to
// the physics ground under it. Disposed with the mesh.
function floorCollider(mesh){
  const sc=state.scene; if(!mesh || !sc?.getPhysicsEngine?.()) return;
  try{
    const agg=new BABYLON.PhysicsAggregate(mesh,BABYLON.PhysicsShapeType.MESH,{mass:0,friction:.9,restitution:.02},sc);
    agg.body.setMotionType(BABYLON.PhysicsMotionType.STATIC);
    try{ agg.shape.filterMembershipMask=GROUND_FILTER; }catch{}
    mesh.onDisposeObservable.add(()=>{ try{ agg.dispose(); }catch{} });
  }catch(e){ console.warn('floor collider',e); }
}
function buildRug(cells){
  const sc=state.scene, top=state.terrainTopY??0, def=SOLID_FLOORS.carpet, out=[];
  const byColor=new Map();
  for(const [x,z,tint] of cells){ const col=tint||def.color, key=col.map(c=>c.toFixed(3)).join(','); if(!byColor.has(key)) byColor.set(key,{col,cells:[]}); byColor.get(key).cells.push([x,z]); }
  for(const [key,{col,cells:list}] of byColor){
    const has=new Set(list.map(([x,z])=>x+','+z)), on=(x,z)=>has.has(x+','+z);
    const masks=list.map(([x,z])=>{
      let m=(on(x-1,z)?0:1)|(on(x+1,z)?0:2)|(on(x,z-1)?0:4)|(on(x,z+1)?0:8);
      if(!(m&1)&&!(m&4)&&!on(x-1,z-1)) m|=16; if(!(m&2)&&!(m&4)&&!on(x+1,z-1)) m|=32;
      if(!(m&1)&&!(m&8)&&!on(x-1,z+1)) m|=64; if(!(m&2)&&!(m&8)&&!on(x+1,z+1)) m|=128;
      return m;
    });
    const kinds=[...new Set(masks)], S=256, G=8, P=S+2*G, cols=Math.ceil(Math.sqrt(kinds.length)), rows=Math.ceil(kinds.length/cols);
    const cv=document.createElement('canvas'); cv.width=cols*P; cv.height=rows*P;
    const g2=cv.getContext('2d'), img=g2.createImageData(cv.width,cv.height);
    kinds.forEach((m,i)=>drawRugCell(img.data,cv.width,(i%cols)*P,(i/cols|0)*P,S,G,m,col));
    g2.putImageData(img,0,0);
    const atlas=new BABYLON.DynamicTexture('rug_atlas_'+key,cv,sc,true); atlas.update(); atlas.anisotropicFilteringLevel=8;
    atlas.wrapU=atlas.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
    // atlas UV of a cell-local (u,v); the canvas is uploaded with invertY, so v counts up from its bottom
    const uvOf=(slot,u,v)=>{ const cx=slot%cols, cy=slot/cols|0; return [(cx*P+G+u*S)/cv.width, 1-(cy*P+G+(1-v)*S)/cv.height]; };
    const lift=list.some(([x,z])=>roomFloorLift(x,z)) ? state.roomFloor.up : 0, Pp=[],N=[],U=[],U2=[],I=[], y1=top+lift+RUG_H, y0=top+lift-.004, W=3;
    const quad=(pts,n,uvs)=>{ const b=Pp.length/3; pts.forEach((p,k)=>{ Pp.push(...p); N.push(...n); U.push(...uvs[k]); U2.push((p[0]+p[1])*W,(p[2]+p[1])*W); }); I.push(b,b+1,b+2,b,b+2,b+3); };
    list.forEach(([x,z],i)=>{
      const m=masks[i], slot=kinds.indexOf(m), x0=x-.5, x1=x+.5, z0=z-.5, z1=z+.5;
      quad([[x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1]],[0,1,0],[uvOf(slot,0,0),uvOf(slot,1,0),uvOf(slot,1,1),uvOf(slot,0,1)]);
      const e=.015;   // sides show the binding colour
      if(m&1) quad([[x0,y0,z1],[x0,y0,z0],[x0,y1,z0],[x0,y1,z1]],[-1,0,0],[uvOf(slot,e,1),uvOf(slot,e,0),uvOf(slot,e,0),uvOf(slot,e,1)]);
      if(m&2) quad([[x1,y0,z0],[x1,y0,z1],[x1,y1,z1],[x1,y1,z0]],[1,0,0],[uvOf(slot,1-e,0),uvOf(slot,1-e,1),uvOf(slot,1-e,1),uvOf(slot,1-e,0)]);
      if(m&4) quad([[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0]],[0,0,-1],[uvOf(slot,0,e),uvOf(slot,1,e),uvOf(slot,1,e),uvOf(slot,0,e)]);
      if(m&8) quad([[x1,y0,z1],[x0,y0,z1],[x0,y1,z1],[x1,y1,z1]],[0,0,1],[uvOf(slot,1,1-e),uvOf(slot,0,1-e),uvOf(slot,0,1-e),uvOf(slot,1,1-e)]);
    });
    const mesh=new BABYLON.Mesh('floor_carpet',sc), vd=new BABYLON.VertexData();
    vd.positions=Pp; vd.normals=N; vd.uvs=U; vd.uvs2=U2; vd.indices=I; vd.applyToMesh(mesh);
    const mt=new BABYLON.PBRMaterial('rug_mat_'+key,sc);
    mt.albedoTexture=atlas; mt.albedoColor=new BABYLON.Color3(1,1,1); mt.metallic=0; mt.roughness=.46; mt.environmentIntensity=.85; mt.specularIntensity=.6; mt.maxSimultaneousLights=8;
    plasticFinish(mt,{coat:.42,coatRough:.2});
    mt.bumpTexture=rugWeaveTexture(sc);
    mt.sheen.isEnabled=true; mt.sheen.intensity=.25; mt.sheen.color=new BABYLON.Color3(1,.92,.8);
    mesh.material=mt; mesh.isPickable=false; mesh.receiveShadows=true;
    floorCollider(mesh);
    mesh.onDisposeObservable.add(()=>{ try{ mt.dispose(false,false); atlas.dispose(); }catch{} });
    out.push(mesh);
  }
  return out;
}
// Height of the solid floor (planks, tiles, slabs, rug) on a cell, so feet
// stand on it instead of sinking into it.
const FLOOR_LIFT={ planks:.048, squares:.034, slab:.045, crust:.07, pile:RUG_H };
// Only the rug stands on the ground now: planks, tiles and slabs are flat textures in the terrain (terrain.js).
// A walk-in room's floor slab (walls.js floors(), state.roomFloor) adds its 3 cm.
function roomFloorLift(x,z){ const f=state.roomFloor; return f && f.cells.has(Math.round(x)+','+Math.round(z)) ? f.up : 0; }
function floorLiftAt(x,z){ const p=paintAt(x,z), d=p && SOLID_FLOORS[p.mat]; return (d?.layout==='pile' ? FLOOR_LIFT.pile : 0)+roomFloorLift(x,z); }
// walls.js: the room floors changed under rugs: rebuild only the rugs
function rebuildRugs(){
  const keep=[], cells=[];
  for(const m of state.paintMeshes||[]){ if(m?.name==='floor_carpet') try{ m.dispose(); }catch{} else keep.push(m); }
  state.paintMeshes=keep;
  for(const [k,v] of state.paint||[]) if(SOLID_FLOORS[v.mat]?.layout==='pile'){ let tint=null; if(v.tint) try{ const c=BABYLON.Color3.FromHexString(v.tint); tint=[c.r,c.g,c.b]; }catch{} cells.push([...k.split(',').map(Number),tint]); }
  if(cells.length) state.paintMeshes.push(...[buildRug(cells)].flat().filter(Boolean));
}
function buildFloor(type,cells){
  if(SOLID_FLOORS[type]?.layout==='pile') return buildRug(cells);
  const def=SOLID_FLOORS[type], b=boxBatch(), top=state.terrainTopY??0;
  const hash=(a,c,k)=>{ let h=Math.imul(a*73856093^c*19349663^k*83492791,2654435761); h^=h>>>15; return ((h>>>0)%10000)/10000; };
  for(const [x,z,tint] of cells){
    const col=tint||def.color, piece=(px,pz,w,d,h,k)=>b.add(px,top+h/2,pz,w,h,d,[col[0]*k,col[1]*k,col[2]*k]);
    if(def.layout==='planks') for(let i=0;i<4;i++){
      const pz=z-.375+i*.25;
      // Staggered joints: every other row splits mid-cell.
      const pieces=i%2 ? [[x-.25,.485],[x+.25,.485]] : [[x,.985]];
      pieces.forEach(([px,len],j)=>piece(px,pz,len,.232,.042+hash(x,z,i*3+j)*.012,.86+hash(z,x,i*5+j)*.26));
    }
    else if(def.layout==='squares') for(const [a,c] of [[-.25,-.25],[.25,-.25],[-.25,.25],[.25,.25]])
      piece(x+a,z+c,.468,.468,.032+hash(x+a*4,z+c*4,7)*.004,.95+hash(z+c*4,x+a*4,3)*.08);
    else if(def.layout==='slab') piece(x,z,.975,.975,.04+hash(x,z,1)*.01,.9+hash(z,x,2)*.14);
    else if(def.layout==='crust') for(const [a,c] of [[-.24,-.24],[.24,-.24],[-.24,.24],[.24,.24]]){
      const r=hash(x+a*4,z+c*4,9), w=.3+r*.12, d=.3+hash(z+c*4,x+a*4,5)*.12;
      piece(x+a+(r-.5)*.06,z+c+(hash(x,z+c*4,2)-.5)*.06,w,d,.05+r*.03,.8+r*.4);
    }
    else piece(x,z,1,1,.05,.97+hash(x,z,4)*.03);   // carpet pile: full cells, reads as one continuous carpet
  }
  const m=b.mesh('floor_'+type,state.scene); if(!m) return null;
  m.material=floorMaterial(def.finish); m.isPickable=false; m.receiveShadows=true;
  floorCollider(m);
  return m;
}
// Water and lava ripple: their relief scrolls (one shared observer).
const FLOWING={ water:{u:.035,v:.022}, lava:{u:.012,v:.007} };
function animateFlow(){
  if(state.flowObs || window.TABLEFOLK_STILL_MODE) return;
  state.flowObs=state.scene.onBeforeRenderObservable.add(()=>{
    const t=performance.now()*.001;
    for(const [mat,sp] of Object.entries(FLOWING)) for(const m of state.paintMats?.values()||[]) if(m.name.startsWith('paint_'+mat+'|')){
      for(const tx of [m.albedoTexture,m.bumpTexture,m.emissiveTexture]) if(tx){ tx.uOffset=(t*sp.u)%1; tx.vOffset=(t*sp.v)%1; }
      if(mat==='lava'){ const k=1.3+Math.sin(t*1.7)*.15+Math.sin(t*4.3)*.06; m.emissiveColor.set(k,k,k); }
    }
  });
}
function rebuildPaint(){
  const sc=state.scene; if(!sc) return;
  for(const m of state.paintMeshes||[]) try{ m.dispose(); }catch{}
  state.paintMeshes=[];
  // Sea cells are holes in the board, not floors: the board rebuilds around them.
  if(state.boardMeshes) rebuildBoard();
  if(!state.paint?.size) return;
  const top=state.terrainTopY??0, groups=new Map();
  const planks=new Map();
  for(const [k,v] of state.paint){
    if(SOLID_FLOORS[v.mat] && SOLID_FLOORS[v.mat].layout!=='pile') continue;   // in the terrain
    if(SOLID_FLOORS[v.mat]){ let tint=null; if(v.tint && !SOLID_FLOORS[v.mat].overlay) try{ const c=BABYLON.Color3.FromHexString(v.tint); tint=[c.r,c.g,c.b]; }catch{}
      if(!planks.has(v.mat)) planks.set(v.mat,[]); planks.get(v.mat).push([...k.split(',').map(Number),tint]);
      if(!SOLID_FLOORS[v.mat].overlay) continue; }
    if(PAINT_MATERIALS[v.mat]?.hole || (state.boardModel && TILE_FLOORS.has(v.mat))) continue; const g=v.mat+'|'+(v.tint||''); if(!groups.has(g)) groups.set(g,{v,cells:[]}); groups.get(g).cells.push(k.split(',').map(Number)); }
  for(const [g,{v,cells}] of groups){
    const aligned=!!PAINT_MATERIALS[v.mat]?.aligned;   // continuous floors: full-size tiles, no turns
    const base=BABYLON.MeshBuilder.CreateBox('paint_'+g,{width:aligned?1:.97,height:.035,depth:aligned?1:.97},sc);
    base.material=paintMaterial(v.mat,v.tint); base.isPickable=false; base.receiveShadows=true;
    const buf=new Float32Array(cells.length*16), mat=new BABYLON.Matrix();
    cells.forEach(([x,z],i)=>{
      // tiny per-tile rotation of the texture quarter-turns breaks repetition
      BABYLON.Matrix.ComposeToRef(BABYLON.Vector3.One(),BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y,aligned?0:(((x*7+z*13)%4+4)%4)*Math.PI/2),new BABYLON.Vector3(x,top+.018,z),mat);
      mat.copyToArray(buf,i*16);
    });
    base.thinInstanceSetBuffer('matrix',buf,16,true);
    state.paintMeshes.push(base);
  }
  for(const [mat,cells] of planks){ const m=buildFloor(mat,cells); if(m) state.paintMeshes.push(...[m].flat()); }
  rebuildLavaLights();
}
// Every connected patch of lava lights its surroundings: a red-orange point
// light over its middle (props and characters nearby) and a glow on the ground.
function rebuildLavaLights(){
  const sc=state.scene;
  for(const o of state.lavaLights||[]) try{ o.dispose(); }catch{}
  state.lavaLights=[];
  const lava=new Set([...(state.paint||[])].filter(([,v])=>v.mat==='lava').map(([k])=>k)), seen=new Set(), top=state.terrainTopY??0;
  for(const start of lava){
    if(seen.has(start)) continue;
    const group=[], todo=[start]; seen.add(start);
    while(todo.length){ const k=todo.pop(); group.push(k); const [x,z]=k.split(',').map(Number);
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){ const n=(x+dx)+','+(z+dz); if(lava.has(n) && !seen.has(n)){ seen.add(n); todo.push(n); } } }
    const pts=group.map(k=>k.split(',').map(Number)), n=pts.length;
    const cx=pts.reduce((a,p)=>a+p[0],0)/n, cz=pts.reduce((a,p)=>a+p[1],0)/n;
    const reach=Math.max(...pts.map(p=>Math.hypot(p[0]-cx,p[1]-cz)))+.5;
    const L=new BABYLON.PointLight('lava_light',new BABYLON.Vector3(cx,top+.7,cz),sc);
    L.diffuse=new BABYLON.Color3(1,.32,.06); L.specular=new BABYLON.Color3(1,.4,.1);
    L.intensity=Math.min(22,5+n*1.5); L.range=Math.min(11,3.5+reach*1.8);
    window.tablefolkScenery?.trackLight(L);
    const node=new BABYLON.TransformNode('lava_glow_root',sc); node.position.set(cx,top,cz);
    const pool=addLampPool(sc,node,{warm:true,y:.08}); const k=(reach+1.2)/1.6; node.scaling.set(k,1,k);
    if(!window.TABLEFOLK_STILL_MODE){ const ph=cx*1.7+cz; const obs=sc.onBeforeRenderObservable.add(()=>{ const t=performance.now()*.001; L.intensity=Math.min(22,5+n*1.5)*(.88+Math.sin(t*1.7+ph)*.08+Math.sin(t*4.3+ph)*.04); }); L.onDisposeObservable.add(()=>sc.onBeforeRenderObservable.remove(obs)); }
    state.lavaLights.push(L,node);
  }
}
// ---- the board ----
// One tile per cell on a stone column that reaches down into the sea (both
// thin instances, so even a 63 x 63 board is two draw calls). Cells painted
// "sea" get neither: the sea shows through and walking there is a fall.
const BOARD_TILE_H=.24, BOARD_COLUMN_H=3.2;
function boardMaterials(){
  if(state.boardMats) return state.boardMats;
  const sc=state.scene;
  const top=new BABYLON.PBRMaterial('board_tile_mat',sc);
  top.albedoColor=new BABYLON.Color3(.62,.60,.56); top.metallic=0; top.roughness=.42; top.environmentIntensity=.7; top.maxSimultaneousLights=8;
  plasticFinish(top,{coat:.4,coatRough:.15}); applyClayLook(top,sc,{detail:.08,detailScale:4});
  const side=new BABYLON.PBRMaterial('board_column_mat',sc);
  side.albedoColor=new BABYLON.Color3(.24,.22,.20); side.metallic=0; side.roughness=.85; side.environmentIntensity=.5; side.maxSimultaneousLights=8;
  applyClayLook(side,sc,{detail:.12,detailScale:3});
  // Stone courses on the sides; a soft stone grain on box tiles.
  const HD=window.TablefolkHD;
  if(HD) try{
    const n=HD.dyn(sc,'board_side_n',HD.normalFromCanvas(HD.stoneFloorHeight(512,11,4,4),2.6));
    n.vScale=BOARD_COLUMN_H; side.bumpTexture=n;
    top.bumpTexture=HD.dyn(sc,'board_top_n',HD.normalFromCanvas(HD.macroHeightCanvas(512,7,30,.5),1.4));
  }catch(e){ console.warn('board relief',e); }
  return state.boardMats={top,side};
}
function boardCellList(){
  const cells=[];
  for(let z=-(WORLD.halfH-1);z<=WORLD.halfH-1;z++) for(let x=-(WORLD.halfW-1);x<=WORLD.halfW-1;x++){
    if(!PAINT_MATERIALS[paintAt(x,z)?.mat]?.hole) cells.push([x,z]);
  }
  return cells;
}
// The board's tiles are the sculpted grass tile (relief, normal and AO maps),
// one model drawn once per cell (thin instances), turned a random quarter
// per cell like the old island. Grass cells keep its grass texture; stone,
// flagstone, dirt, sand and unpainted cells get the same relief in a flat
// colour (a paint tint overrides it). Water, lava and indoor floors stay
// overlays on top. Big boards use the lighter model; past 2500 cells, boxes.
const TILE_COLORS={ board:[.46,.44,.41], stone:[.40,.39,.37], flagstone:[.33,.33,.32], dirt:[.27,.17,.09], sand:[.66,.54,.33] };
const TILE_FLOORS=new Set(['grass','stone','flagstone','dirt','sand']);
const BOARD_MODEL_H=.84;
const boardTileReady=new Map(), boardTileLoads=new Map();
// Light quality and boards past 2500 cells: the baked tile, a box wearing the
// sculpted tile seen from above (colour, occlusion/roughness and its surface
// normals baked by tools/bake-tile-top.mjs into assets/textures/tile_top_*),
// so the stones and cracks stay at 12 triangles a cell instead of ~1,800.
// Measured 2026-11-08 (the Oracle, 1080p, RTX 2060): the sculpted tiles were
// 4.7 ms of a 9 ms GPU frame. Medium/high: the simplified sculpt past 900 cells.
const BAKED_TILE='baked';
function boardTileFile(n){ const lite=window.TABLEFOLK_GFX?.lite; return (lite || n>2500) ? BAKED_TILE : n>900 ? 'grass_v7_orm.med2.glb' : 'grass_v7_orm.1k.glb'; }
function loadBakedTile(){
  // the sculpted tile's material (and its clay look) with the baked maps in its place
  return loadBoardTile('grass_v7_orm.med2.glb').then(()=>{
    const sc=state.scene, m=boardTileReady.get('grass_v7_orm.med2.glb');
    const tex=(f,srgb)=>{ const t=new BABYLON.Texture(ASSET+f,sc,false,true,BABYLON.Texture.TRILINEAR_SAMPLINGMODE); t.gammaSpace=srgb; return t; };
    // the top face shows the whole bake; the sides a thin strip of its rim
    const rim=new BABYLON.Vector4(0,0,1,.015), top=new BABYLON.Vector4(0,0,1,1);
    const src=BABYLON.MeshBuilder.CreateBox('board_tile_src',{width:.9958,height:BOARD_MODEL_H,depth:1,faceUV:[rim,rim,rim,rim,top,rim]},sc);
    src.setEnabled(false); src.isPickable=false;
    const grass=m.grass.clone('board_tile_baked');
    grass.albedoTexture=tex('tile_top_color.png',true); grass.bumpTexture=tex('tile_top_n.png',false); grass.bumpTexture.level=1.35; grass.metallicTexture=tex('tile_top_orm.png',false);
    grass.invertNormalMapX=false; grass.invertNormalMapY=false;
    const plain=grass.clone('board_tile_baked_plain'); plain.albedoTexture=null; plain.albedoColor=new BABYLON.Color3(1,1,1);
    state.sharedAssetMats ||= new Set(); state.sharedAssetMats.add(grass); state.sharedAssetMats.add(plain);
    boardTileReady.set(BAKED_TILE,{src,grass,plain,top:BOARD_MODEL_H/2});
  });
}
function loadBoardTile(file){
  if(file===BAKED_TILE){ if(!boardTileLoads.has(file)) boardTileLoads.set(file,loadBakedTile()); return boardTileLoads.get(file); }
  if(!boardTileLoads.has(file)) boardTileLoads.set(file, BABYLON.SceneLoader.ImportMeshAsync('',TILE_ASSET,file,state.scene).then(r=>{
    const src=r.meshes.find(m=>m.getTotalVertices?.()>0);
    if(!src) throw new Error(file+' has no mesh');
    src.setParent(null); src.bakeCurrentTransformIntoVertices();
    for(const m of r.meshes) if(m!==src) m.dispose();
    src.name='board_tile_src'; src.setEnabled(false); src.isPickable=false;
    applyClayLookToMeshes([src],state.scene,{detail:.11,detailScale:5});
    const grass=src.material; grass.maxSimultaneousLights=8;
    const plain=grass.clone('board_tile_plain'); plain.albedoTexture=null; plain.albedoColor=new BABYLON.Color3(1,1,1);
    state.sharedAssetMats ||= new Set(); state.sharedAssetMats.add(grass); state.sharedAssetMats.add(plain);
    // The bounds must be refreshed after baking (they still described the
    // pre-bake, quantized mesh: top 0.84 instead of 0.42, so the tiles sat
    // 0.42 low and everything seemed to hover). Stand things on the mean
    // height of the top surface, not on its highest bump.
    src.refreshBoundingInfo();
    const pos=src.getVerticesData(BABYLON.VertexBuffer.PositionKind), maxY=src.getBoundingInfo().boundingBox.maximum.y;
    let sum=0,n=0; for(let i=1;i<pos.length;i+=3) if(pos[i]>maxY-.12){ sum+=pos[i]; n++; }
    boardTileReady.set(file,{src,grass,plain,top:n?sum/n:maxY});
  }));
  return boardTileLoads.get(file);
}
function tileColor(cell){
  const p=paintAt(cell[0],cell[1]);
  if(p?.tint){ try{ const c=BABYLON.Color3.FromHexString(p.tint); return [c.r,c.g,c.b]; }catch{} }
  return TILE_COLORS[p?.mat] || TILE_COLORS.board;
}
function rebuildBoard(){
  const sc=state.scene; if(!sc || LEGACY_ISLAND) return;
  // The ground is one blended terrain (terrain.js, 2026-11-20); the cells
  // stay the logic's grid. The old tiles and edge columns are gone.
  const cells=boardCellList();
  state.boardCells=new Set(cells.map(([x,z])=>x+','+z));
  state.boardModel=true; state.terrainTopY=0;
  sceneryCells=null; groundCache.clear();
  if(window.tablefolkTerrain) window.tablefolkTerrain.rebuild();
}
// Outward edges of the land, for the sea's foam: [{x,z,nx,nz}] at each edge's middle.
function boardShoreEdges(){
  const out=[], cells=state.boardCells; if(!cells) return out;
  for(const k of cells){
    const [x,z]=k.split(',').map(Number);
    for(const [nx,nz] of [[1,0],[-1,0],[0,1],[0,-1]]) if(!cells.has((x+nx)+','+(z+nz))) out.push({x:x+nx*.5,z:z+nz*.5,nx,nz});
  }
  return out;
}
// Invisible physics floor and click plane over the whole board rectangle.
function rebuildBoardSupport(){
  const sc=state.scene;
  for(const m of [state.physicsGround,state.spawnPickPlane]) try{ m?.dispose(); }catch{}
  const ground=BABYLON.MeshBuilder.CreateGround('physics_ground',{width:WORLD.w,height:WORLD.h},sc);
  ground.position.y=(state.terrainTopY??0)-.005; ground.isVisible=false; ground.isPickable=false;
  const body=new BABYLON.PhysicsAggregate(ground,BABYLON.PhysicsShapeType.BOX,{mass:0,friction:.9,restitution:.02},sc);
  body.body.setMotionType(BABYLON.PhysicsMotionType.STATIC);
  try{ body.shape.filterMembershipMask=GROUND_FILTER; }catch{}
  state.physicsGround=ground;
  const pick=BABYLON.MeshBuilder.CreateGround('spawn_pick_plane',{width:WORLD.w,height:WORLD.h,subdivisions:1},sc);
  pick.position.y=(state.terrainTopY??0)+.025; pick.isPickable=true;
  state.spawnPickMat ||= Object.assign(new BABYLON.StandardMaterial('spawn_pick_mat',sc),{alpha:0,disableLighting:true});
  pick.material=state.spawnPickMat;
  state.spawnPickPlane=pick;
}
// How much bigger than the old 11 x 9 island the board is; lights and the
// camera scale with it.
function boardScale(){ return Math.max(1, WORLD.halfW/6, WORLD.halfH/5); }
function setWorldSize(cols, rows){
  if(LEGACY_ISLAND || !state.scene) return false;
  [cols,rows]=boardDims(cols,rows);
  if(WORLD.cols===cols && WORLD.rows===rows && state.boardMeshes) return false;
  applyWorldDims(cols,rows);
  rebuildBoard(); rebuildBoardSupport(); fitBoardView();
  return true;
}
// Lights and camera framed for the current board.
function fitBoardView(){
  setLighting(state.lighting||'night');
  const cam=state.camera;
  if(cam){ cam.upperRadiusLimit=Math.max(60,70*boardScale()); cam.radius=Math.min(cam.upperRadiusLimit,20.5*boardScale()); cam.setTarget(new BABYLON.Vector3(0,.6,0)); }
}
// ---- base maps ----
// 'island': the full diorama. 'clearing': the same island without the house,
// trees, boulders, rocks, fence/signpost, lantern and decor crates. 'dungeon':
// clearing minus the grass tufts, plus a stone floor and walls on the rim
// (those are ordinary paint + wall objects, so they save and can be edited).
// 'plain': clearing with the grass and tufts gone too, the top a flat smooth
// floor (for indoor/modern scenes; paint a floor on it as usual).
const CLEARING_HIDE=/^(hd_(house|tree|leaves_a|leaves_b|boulders|decor_crate|posts|rails|planks|edge_stones)|lantern_(cage|bulb))/;
const DUNGEON_HIDE=/^(hd_generated_(blade_cluster|daisy_clump))/;
const PLAIN_HIDE=/^hd_island_/;
const BASE_MAPS=['island','clearing','dungeon','plain'];
function setBaseMap(name='island',{build=true}={}){
  const sc=state.scene; if(!sc) return;
  if(!BASE_MAPS.includes(name)) name='island';
  if(!LEGACY_ISLAND){
    // The board has no built-in scenery; "island"/"clearing" content comes
    // from the scenario (scenario.js), "dungeon" adds its floor and rim walls.
    if(build && state.baseMap==='dungeon' && name!=='dungeon'){
      for(const b of state.blocks.filter(b=>meta(b)?.rim)){ disposeWorldObject(b); }
      state.blocks=state.blocks.filter(b=>!b.isDisposed?.());
      setPaint([],{replace:true});
    }
    state.baseMap=name;
    if(name==='dungeon' && build) buildDungeon();
    return;
  }
  const hideClearing=name!=='island', hideDungeon=name==='dungeon'||name==='plain', hidePlain=name==='plain' && !state.lite;
  // Leaving the dungeon: take its floor and rim walls away again.
  if(build && state.baseMap==='dungeon' && name!=='dungeon'){
    for(const b of state.blocks.filter(b=>meta(b)?.rim)){ disposeWorldObject(b); }
    state.blocks=state.blocks.filter(b=>!b.isDisposed?.());
    setPaint([],{replace:true});
  }
  for(const m of sc.meshes){
    if(CLEARING_HIDE.test(m.name)) m.setEnabled(!hideClearing);
    else if(DUNGEON_HIDE.test(m.name)) m.setEnabled(!hideDungeon);
    else if(PLAIN_HIDE.test(m.name)) m.setEnabled(!hidePlain);
  }
  sc.getLightByName('hd_lantern_light')?.setEnabled(!hideClearing);
  if(hidePlain) buildPlainFloor(); else { state.plainFloor?.dispose(); state.plainFloor=null; }
  sceneryCells=null; groundCache.clear();   // obstacle cells changed
  state.baseMap=name;
  if(name==='dungeon' && build) buildDungeon();
}
// One smooth slab per plateau tile (the island's grass top is hidden).
function buildPlainFloor(){
  if(state.plainFloor && !state.plainFloor.isDisposed()) return;
  const sc=state.scene, tiles=state.plateauTiles||[]; if(!tiles.length) return;
  const top=state.terrainTopY??0, H=.45;
  const slab=BABYLON.MeshBuilder.CreateBox('plain_floor',{width:1.002,height:H,depth:1.002},sc);
  if(!state.plainFloorMat){
    const m=new BABYLON.PBRMaterial('plain_floor_mat',sc);
    m.albedoColor=new BABYLON.Color3(.58,.57,.55); m.metallic=0; m.roughness=.4; m.maxSimultaneousLights=8;
    state.plainFloorMat=plasticFinish(m,{coat:.4,coatRough:.15});
  }
  slab.material=state.plainFloorMat; slab.receiveShadows=true; slab.isPickable=true;
  const buf=new Float32Array(tiles.length*16), mat=new BABYLON.Matrix();
  tiles.forEach(([x,z],i)=>{ BABYLON.Matrix.TranslationToRef(x,top-H/2,z,mat); mat.copyToArray(buf,i*16); });
  slab.thinInstanceSetBuffer('matrix',buf,16,true);
  state.plainFloor=slab;
}
// The campfire (logs, ring stones, flame, its light) can be switched off,
// e.g. for an indoor scene. Its cells stop blocking placement too.
function setCampfire(on=true){
  const sc=state.scene; if(!sc) return;
  if(!LEGACY_ISLAND){
    // The board's campfire is an ordinary object; the toggle adds or removes it.
    const fires=state.props.filter(m=>!m.isDisposed?.() && meta(m)?.type==='campfire');
    if(!on) for(const f of fires){ disposeWorldObject(f); state.props=state.props.filter(x=>x!==f); }
    state.campfire=!!on;
    const cb=document.getElementById('campfireToggle'); if(cb) cb.checked=!!on;
    return;
  }
  for(const m of sc.meshes) if(/^(fire_log|fire_ring_stone|campfire_flame)/.test(m.name)) m.setEnabled(!!on);
  sc.getLightByName('campfire_light')?.setEnabled(!!on);
  state.campfire=!!on; sceneryCells=null;
  const cb=document.getElementById('campfireToggle'); if(cb) cb.checked=!!on;
}
// Stone floor over every solid cell and a wall on every rim cell.
function buildDungeon(){
  const W=WORLD, cells=[];
  for(let z=-W.halfH-2;z<=W.halfH+2;z++) for(let x=-W.halfW-3;x<=W.halfW+3;x++){
    if(hasGroundAt(x,z) && [[.35,0],[-.35,0],[0,.35],[0,-.35]].every(([ox,oz])=>hasGroundAt(x+ox,z+oz))) cells.push([x,z]);
  }
  const solid=new Set(cells.map(c=>c[0]+','+c[1]));
  setPaint(cells.map(([x,z])=>({x,z,mat:'stone'})));
  const have=new Set(state.blocks.filter(b=>!b.isDisposed?.()).map(b=>paintKey(b.position.x,b.position.z)));
  const rim=new Set(cells.filter(([x,z])=>[[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dz])=>!solid.has((x+dx)+','+(z+dz)))).map(c=>c[0]+','+c[1]));
  // Walls only join along cell sides, so where the rim steps diagonally the
  // wall would have a gap: fill one of the two corner cells (the solid one).
  for(const k of [...rim]){
    const [x,z]=k.split(',').map(Number);
    for(const [dx,dz] of [[1,1],[1,-1],[-1,1],[-1,-1]]){
      if(!rim.has((x+dx)+','+(z+dz)) || rim.has((x+dx)+','+z) || rim.has(x+','+(z+dz))) continue;
      const fill=[[x+dx,z],[x,z+dz]].find(([a,b])=>solid.has(a+','+b));
      if(fill) rim.add(fill[0]+','+fill[1]);
    }
  }
  for(const k of rim){
    const [x,z]=k.split(',').map(Number);
    if(!have.has(k)){ const b=makeBlock(state.scene,x,z,false); meta(b).rim=true; }
  }
}
// Item catalog: object types from the asset packs (packs.js; the core pack is
// assets/pack.json), as [file URL, size/physics/fit]. makeCatalogItem() places
// one standing on the terrain; used by scenarios, click-to-spawn, the map
// language and restore. Pack items register as their packs load.
const ITEM_CATALOG={};
function registerPackItems(types){ for(const t of types){ const it=window.tablefolkPacks.items[t]; if(it && !ITEM_CATALOG[t]) ITEM_CATALOG[t]=[it.url,it]; } }
if(window.tablefolkPacks){ registerPackItems(Object.keys(window.tablefolkPacks.items)); window.tablefolkPacks.onItems(registerPackItems); }
// Modern furniture, built from primitives (no files): front faces +z.
const MODERN_ITEMS={
  desk:{w:1.4,h:.76,d:.7,material:'wood'},
  office_chair:{w:.62,h:.95,d:.62,material:'soft'},
  armchair:{w:.85,h:.8,d:.8,material:'soft'},
  sofa:{w:1.8,h:.8,d:.85,material:'soft'},
  coffee_table:{w:.9,h:.4,d:.9,material:'wood'},
  floor_lamp:{w:.42,h:1.6,d:.42,material:'metal',flammable:false},
  plant:{w:.5,h:1.0,d:.5,material:'soft'},
  bookshelf:{w:1.0,h:1.6,d:.36,material:'wood'},
};
for(const [k,v] of Object.entries(MODERN_ITEMS)) ITEM_CATALOG[k]=[null,{static:true,flammable:true,...v,modern:true}];
function modernMats(){
  if(state.modernMats) return state.modernMats;
  const sc=state.scene;
  // rounded edges for box upholstery and panels (box faces have 0..1 UVs)
  const bevel=bevelNormalTexture(sc); bevel.coordinatesIndex=0;
  const mk=(name,c,rough,coat,opt={})=>{
    const m=new BABYLON.PBRMaterial('mod_'+name,sc); m.albedoColor=new BABYLON.Color3(...c); m.metallic=0; m.roughness=rough; m.maxSimultaneousLights=8;
    if(opt.emissive) m.emissiveColor=new BABYLON.Color3(...opt.emissive);
    if(opt.bevel){ m.bumpTexture=bevel; m.bumpTexture.level=1; }
    return coat ? plasticFinish(m,{coat,coatRough:.12}) : m;
  };
  state.modernMats={
    white:mk('white',[.9,.89,.86],.3,.55,{bevel:true}), whiteRound:mk('white_round',[.9,.89,.86],.3,.55),
    oak:mk('oak',[.74,.55,.35],.35,.55), black:mk('black',[.06,.06,.07],.3,.5),
    fabric:mk('fabric_sage',[.45,.55,.48],.85,0,{bevel:true}), fabric2:mk('fabric_navy',[.27,.32,.40],.85,0,{bevel:true}),
    fabric3:mk('fabric_charcoal',[.2,.21,.23],.8,0,{bevel:true}), accent:mk('fabric_mustard',[.84,.62,.24],.8,0,{bevel:true}),
    shade:mk('shade',[.98,.93,.82],.6,0,{emissive:[.55,.42,.24]}), leaf:mk('leaf',[.17,.40,.19],.35,.4),
    pot:mk('pot',[.72,.40,.28],.45,.35), soil:mk('soil',[.16,.12,.09],.9,0),
    screen:mk('screen',[.03,.04,.06],.15,.8,{emissive:[.06,.1,.16]}), metal:mk('metal',[.72,.72,.74],.3,.5),
    books:mk('books',[1,1,1],.55,.2),
  };
  return state.modernMats;
}
function buildModernItem(scene,type,proxy,h){
  const M=modernMats(), MB=BABYLON.MeshBuilder;
  const P=(mesh,x,y,z,mat)=>{ mesh.parent=proxy; mesh.position.set(x,y-h/2,z); mesh.material=mat; mesh.metadata={proxy}; mesh.receiveShadows=true; addShadow(mesh); return mesh; };
  const box=(w,hh,d,x,y,z,mat)=>P(MB.CreateBox(type+'_part',{width:w,height:hh,depth:d},scene),x,y,z,mat);
  const cyl=(dt,db,hh,x,y,z,mat,tess=24)=>P(MB.CreateCylinder(type+'_part',{diameterTop:dt,diameterBottom:db,height:hh,tessellation:tess},scene),x,y,z,mat);
  const ball=(dm,x,y,z,mat)=>P(MB.CreateSphere(type+'_part',{diameter:dm,segments:12},scene),x,y,z,mat);
  const seat=(w,fab)=>{ // armchair / sofa
    box(w,.25,.8,0,.2,0,fab);
    box(.14,.3,.8,-(w/2-.07),.475,0,fab); box(.14,.3,.8,w/2-.07,.475,0,fab);
    const back=box(w-.02,.46,.17,0,.55,-.31,fab); back.rotation.x=-.08;
    const n=w>1.2?2:1, cw=(w-.3)/n;
    for(let i=0;i<n;i++) box(cw-.02,.12,.6,-(w-.3)/2+cw*(i+.5),.385,.07,fab);
    for(const [lx,lz] of [[-1,-1],[-1,1],[1,-1],[1,1]]) cyl(.045,.035,.075,lx*(w/2-.07),.037,lz*.33,M.oak,10);
    for(let i=0;i<n;i++){ const c=box(.3,.26,.08,(n===1?0:(i?1:-1)*(w/2-.42)),.6,-.18,M.accent); c.rotation.x=-.25; c.rotation.z=(i?-1:1)*.08; }
  };
  if(type==='desk'){
    box(1.4,.04,.7,0,.74,0,M.oak);
    box(.42,.7,.64,.46,.35,0,M.white);
    for(const y of [.58,.36,.14]) box(.16,.015,.02,.46,y,.325,M.black);
    for(const lz of [-.3,.3]) box(.04,.72,.04,-.65,.36,lz,M.black);
    box(.04,.04,.6,-.65,.05,0,M.black);
    box(.34,.015,.24,-.15,.768,.06,M.metal);
    const scr=box(.34,.22,.012,-.15,.875,-.07,M.metal); scr.rotation.x=-.18;
    const face=box(.31,.19,.004,-.15,.875,-.062,M.screen); face.rotation.x=-.18;
    cyl(.075,.07,.09,.42,.805,.12,M.whiteRound,16);
  } else if(type==='office_chair'){
    for(let i=0;i<5;i++){ const a=i*Math.PI*2/5, leg=box(.3,.03,.05,Math.cos(a)*.14,.05,Math.sin(a)*.14,M.black); leg.rotation.y=-a; ball(.05,Math.cos(a)*.28,.025,Math.sin(a)*.28,M.black); }
    cyl(.05,.05,.38,0,.25,0,M.black,12);
    box(.5,.08,.48,0,.47,0,M.fabric3);
    box(.05,.3,.03,0,.6,-.24,M.black);
    const back=box(.48,.48,.06,0,.78,-.24,M.fabric3); back.rotation.x=-.1;
    for(const sx of [-1,1]){ box(.035,.18,.035,sx*.27,.58,0,M.black); box(.06,.03,.3,sx*.27,.68,.02,M.black); }
  } else if(type==='armchair') seat(.85,M.fabric);
  else if(type==='sofa') seat(1.8,M.fabric2);
  else if(type==='coffee_table'){
    cyl(.85,.85,.04,0,.38,0,M.oak,40);
    for(let i=0;i<3;i++){ const a=i*Math.PI*2/3+.5; cyl(.035,.03,.36,Math.cos(a)*.27,.18,Math.sin(a)*.27,M.black,10); }
    box(.22,.03,.16,-.12,.415,.05,M.accent); box(.2,.025,.15,-.12,.442,.05,M.whiteRound);
    cyl(.07,.09,.14,.18,.47,-.08,M.whiteRound,16);
  } else if(type==='floor_lamp'){
    cyl(.3,.3,.03,0,.015,0,M.black,24);
    cyl(.025,.025,1.3,0,.67,0,M.black,10);
    cyl(.3,.4,.32,0,1.42,0,M.shade,32);
    addLampPool(scene,proxy,{warm:true,y:-h/2+.025});
  } else if(type==='plant'){
    cyl(.36,.28,.34,0,.17,0,M.whiteRound,24);
    cyl(.33,.33,.01,0,.33,0,M.soil,24);
    const seed=Math.abs(Math.round(proxy.position.x*7+proxy.position.z*13));
    for(let i=0;i<7;i++){
      const a=i*2.4+seed, r=i?.1+(i%3)*.04:0, y=.5+(i%4)*.12+(i?0:.25);
      const l=ball(.24+(i%3)*.05,Math.cos(a)*r,y,Math.sin(a)*r,M.leaf); l.scaling.set(1,.75,1);
    }
  } else if(type==='bookshelf'){
    for(const sx of [-1,1]) box(.035,1.6,.36,sx*.482,.8,0,M.oak);
    for(const y of [.02,.4,.79,1.18,1.58]) box(.97,.035,.36,0,y,0,M.oak);
    box(.97,1.6,.015,0,.8,-.175,M.oak);
    const books=boxBatch(), cols=[[.62,.22,.18],[.18,.32,.5],[.82,.74,.56],[.22,.42,.28],[.78,.52,.18],[.36,.24,.44],[.52,.28,.16],[.26,.3,.34]];
    let seed=Math.abs(Math.round(proxy.position.x*31+proxy.position.z*17))+1;
    const rnd=()=>{ seed=(seed*16807)%2147483647; return seed/2147483647; };
    for(const y of [.038,.418,.808,1.198]){
      let x=-.45;
      while(x<.43){
        const r=rnd();
        if(r<.18){ x+=.09+rnd()*.14; continue; }   // natural gaps (also room for real placed books)
        if(r>.86 && x+.22<.44){
          // Occasional horizontal stack of 2-3 books
          const n=2+Math.floor(rnd()*2), sw=.17+rnd()*.05, sd=.22+rnd()*.05;
          let sy=y;
          for(let k=0;k<n;k++){
            const sh=.032+rnd()*.018;
            books.add(x+sw/2+(rnd()-.5)*.012,sy+sh/2-h/2,.01+(rnd()-.5)*.015,sw-k*.008,sh,sd-k*.008,cols[Math.floor(rnd()*cols.length)]);
            sy+=sh+.002;
          }
          x+=sw+.02; continue;
        }
        const bw=.028+rnd()*.036, bh=.18+rnd()*.13;
        if(x+bw>.45) break;
        books.add(x+bw/2,y+bh/2-h/2,.01+(rnd()-.5)*.02,bw,bh,.22+rnd()*.07,cols[Math.floor(rnd()*cols.length)]);
        x+=bw+.004;
      }
    }
    const bm=books.mesh(type+'_books',scene);
    if(bm){ bm.parent=proxy; bm.material=M.books; bm.metadata={proxy}; bm.receiveShadows=true; addShadow(bm); }
  }
  proxy.metadata.asset='modern:'+type;
}
function makePropProxy(scene,type,opts){
  const proxy=BABYLON.MeshBuilder.CreateBox('real_'+type+'_proxy',{width:opts.w||.8,height:opts.h||.8,depth:opts.d||.8},scene);
  proxy.position.set(opts.x||0,(opts.y??((opts.h||.8)/2)),opts.z||0);
  proxy.rotation.y=opts.ry||0;
  proxy.isVisible=false;
  if(!opts.decor) addBody(proxy,opts.static?'static':'dynamic',opts.shape||'BOX',opts.mass??1.1,{friction:opts.friction??.72,restitution:opts.restitution??.12});
  tag(proxy,type,{health:opts.health??2,material:opts.material||'wood',flammable:opts.flammable??true,soft:!!opts.soft,zone:'real-props',
    ...(opts.decor?{decor:true,interactive:false}:{}), ...(opts.static?{solid:true}:{}), ...((opts.w||0)>1.3||(opts.d||0)>1.3?{foot:[(opts.w||.8)/2,(opts.d||.8)/2]}:{})});
  state.props.push(proxy);
  return proxy;
}
function makeCatalogItem(scene,type,x,z,opts={}){
  const entry=ITEM_CATALOG[type]; if(!entry) return null;
  const [file,base]=entry;
  if(base.modern){
    const proxy=makePropProxy(scene,type,{...base,type,x,z,ry:opts.ry||0,y:(state.terrainTopY??0)+floorLiftAt(x,z)+base.h/2});
    try{ buildModernItem(scene,type,proxy,base.h); }catch(e){ console.warn('modern item failed',type,e); proxy.isVisible=true; }
    return proxy;
  }
  // a building model placed as a thing (a village's inn, stone house, mill...): a kit house (buildings.js) on the
  // default path, the Meshy model with ?kit=0 or "kit": false; the collider is the thing's either way
  if(ENV_BUILDINGS.test(type) && window.tablefolkBuildings?.closedWanted?.(type)){
    const proxy=makePropProxy(scene,type,{...base,type,x,z,ry:opts.ry||0,y:(state.terrainTopY??0)+floorLiftAt(x,z)+base.h/2});
    try{ window.tablefolkBuildings.closed(proxy,type); }catch(e){ console.warn('[buildings] closed',type,e); proxy.isVisible=true; }
    return proxy;
  }
  // importPropAsset() is async (GLB load) but registers its physics proxy
  // synchronously, so callers get a usable object right away.
  let proxy=null, url=file;
  // a variant by the square it stands on (the same tree stays the same tree); the light copy at light quality
  if(base.variantUrls?.length){ const all=[file,...base.variantUrls], h=((Math.round(x)*73856093)^(Math.round(z)*19349663))>>>0; url=all[h%all.length]; }
  if(base.tier && (base.tier==='med' ? window.TABLEFOLK_GFX?.lite : !(window.tablefolkRoofs?.envFull?.() && ENV_BUILDINGS.test(type)) && window.TABLEFOLK_GFX?.quality!=='high')) url=base.tier==='med' ? url.replace(/\.gltf$/,'.med.gltf') : url.replace(/\.glb$/,'.1k.glb');
  const p=importPropAsset(scene,url,{...base,type,x,z,ry:opts.ry||0,y:(state.terrainTopY??0)+floorLiftAt(x,z)+base.h/2,onProxy:m=>{ proxy=m; }});
  p.catch(e=>console.warn('catalog item failed',type,e));
  if(type==='bookcase' && proxy && !opts.empty) populateBookcase(scene,proxy,base);
  if(type==='torch' && proxy) addLampPool(scene,proxy,{warm:true,y:-base.h/2+.025});
  return proxy;
}
// Populate an empty bookcase's shelves with varied seeded book_row / book_stack instances (leaving space for real books)
function populateBookcase(scene,proxy,base){
  const dir=ASSET_BASE+'models/props/env/', halfH=(base.h||1.9)/2;
  let seed=Math.abs(Math.round(proxy.position.x*73+proxy.position.z*37))+11;
  const rnd=()=>{ seed=(seed*16807)%2147483647; return seed/2147483647; };
  // 3 open oak shelf top surfaces in bookcase.1k.glb (skipping top arch at 1.54 so books never clip the top)
  const shelves=[.615,.945,1.275];
  const slots=[];
  for(const sy of shelves){
    // 1-2 varied clusters per shelf, well inside the side pillars (-0.36..+0.36) and leaving open gaps for real books
    const count=rnd()<.25 ? 1 : 2;
    const xs=count===1 ? [(rnd()-.5)*.26] : [-.19+(rnd()-.5)*.03, .19+(rnd()-.5)*.03];
    for(const sx of xs){
      if(rnd()<.15) continue;
      const isStack=rnd()<.42;
      slots.push({ file:isStack?'book_stack.glb':'book_row.glb', targetH:isStack?(.095+rnd()*.025):(.18+rnd()*.035), x:sx, y:sy-halfH, z:-.03+(rnd()-.5)*.02, ry:isStack?(rnd()-.5)*.35:(rnd()<.5?0:Math.PI)+(rnd()-.5)*.1 });
    }
  }
  for(const sl of slots){
    loadModelInstance(scene,dir,sl.file).then(({meshes,rootNodes})=>{
      if(!proxy || proxy.isDisposed?.()) { for(const r of rootNodes) r.dispose?.(); return; }
      // Measure bounds at the world origin BEFORE parenting to proxy so local offsets are exact
      const holder=new BABYLON.TransformNode('shelf_books',scene);
      for(const r of rootNodes) r.parent=holder;
      for(const m of meshes){ m.isPickable=false; m.receiveShadows=true; }
      holder.computeWorldMatrix(true);
      let mn=new BABYLON.Vector3(1e9,1e9,1e9), mx=new BABYLON.Vector3(-1e9,-1e9,-1e9);
      for(const m of meshes){ if(!m.getTotalVertices?.()) continue; m.computeWorldMatrix(true); const b=m.getBoundingInfo().boundingBox; mn=BABYLON.Vector3.Minimize(mn,b.minimumWorld); mx=BABYLON.Vector3.Maximize(mx,b.maximumWorld); }
      const h=Math.max(.01,mx.y-mn.y), s=sl.targetH/h;
      const cx=(mn.x+mx.x)/2, cz=(mn.z+mx.z)/2;
      const pivot=new BABYLON.TransformNode('shelf_books_slot',scene);
      pivot.parent=proxy;
      pivot.position.set(sl.x, sl.y, sl.z);
      pivot.rotation.y=sl.ry;
      holder.parent=pivot;
      holder.scaling.setAll(s);
      holder.position.set(-cx*s, -mn.y*s, -cz*s);
    }).catch(()=>{});
  }
}
const dataModelUrls=new Map();
function dataModelUrl(u){
  if(!dataModelUrls.has(u)){ const b=atob(u.slice(u.indexOf(',')+1)), a=new Uint8Array(b.length); for(let i=0;i<b.length;i++) a[i]=b.charCodeAt(i); dataModelUrls.set(u,URL.createObjectURL(new Blob([a],{type:'model/gltf-binary'}))); }
  return dataModelUrls.get(u);
}
async function importPropAsset(scene,file,opts={}){
  const type=opts.type||file.replace(/^.*\//,'').replace(/\.gltf$/,'').toLowerCase();
  const proxy=makePropProxy(scene,type,opts);
  opts.onProxy?.(proxy);
  try{
    // Pack items carry full URLs; the glTF's textures resolve from its folder.
    // A data: URL (a world's own prop: the builder's Prop Studio, make_prop) loads as a blob: split at a
    // '/' in its base64, its embedded images were named "data:…#image0" and fetched as URLs (ERR_INVALID_URL)
    const src=/^data:/i.test(file) ? dataModelUrl(file) : file;
    const abs=/^[a-z]+:/i.test(src), dir=/^blob:/.test(src)?'':abs?src.slice(0,src.lastIndexOf('/')+1):PROP_ASSET, name=abs?src.slice(dir.length):src;
    // tall things (trees, stalls, buildings as props) fade out of the follow camera's way (cutaway.js seeThrough)
    const result=await loadModelInstance(scene,dir,name,c=>{ for(const m of c.materials){ if(!(m.needAlphaTesting?.())) m.backFaceCulling=false; LOOK()?.matte(m); if((opts.h??1)>=1.4) window.tablefolkCutaway?.seeThrough?.(m); } });
    // Some props (the chest) bring a skeleton and animation clips; free those
    // with the object (disposeWorldObject runs meta.cleanup).
    for(const ag of result.animationGroups||[]) ag.stop();
    // The importer starts the first clip (the chest's Chest_Close, whose first
    // frame has the lid open): pose a "closed" clip's last frame instead.
    const rest=(result.animationGroups||[]).find(a=>/_closed$/i.test(a.name))||(result.animationGroups||[]).find(a=>/_close$/i.test(a.name));
    if(rest){ try{ rest.start(false,1,rest.to,rest.to); rest.goToFrame(rest.to); rest.pause(); }catch{} }
    if(proxy.isDisposed?.()){ for(const ag of result.animationGroups||[]) ag.dispose(); for(const sk of result.skeletons||[]) sk.dispose(); for(const m of result.meshes) m.dispose(); return proxy; }
    const pm=meta(proxy); if(pm){ const prev=pm.cleanup; pm.cleanup=()=>{ try{ prev?.(); }catch{} for(const ag of result.animationGroups||[]) try{ ag.dispose(); }catch{} for(const sk of result.skeletons||[]) try{ sk.dispose(); }catch{} }; }
    // Its clips stay on the object (packages.js plays them on use); a pack
    // item's "loop" plays one from the start (a windmill's sails).
    if(pm){ pm.anims=result.animationGroups||[]; const ln=String(opts.loop).toLowerCase(), loop=opts.loop===true?pm.anims[0]:opts.loop?pm.anims.find(a=>a.name.toLowerCase()===ln)||pm.anims.find(a=>a.name.toLowerCase().split('|').pop()===ln):null; loop?.start(true); }   // "RatArmature|Rat_Idle" is "Rat_Idle"
    const root=new BABYLON.TransformNode('real_'+type+'_root',scene);
    root.parent=proxy;
    root.position.set(0,-(opts.visualYOffset??0),0);
    root.scaling.setAll(opts.scale||1);
    root.rotation.y=opts.visualRy||0;
    for(const r of result.rootNodes) r.parent=root;
    // small things cast no sun shadow (each caster is drawn again in the shadow pass); characters keep their contact discs
    const castsShadow=(opts.h??1)>=.7;
    for(const mesh of result.meshes){ mesh.metadata={proxy}; mesh.receiveShadows=true; if(castsShadow) addShadow(mesh); }
    // "fit": scale the model to the item's size (footprint w/d, or height h)
    // and stand it on the proxy's floor, centred. For models of unknown scale.
    if(opts.fit){
      // Measured unrotated, so the offsets are in the proxy's own frame.
      const h=opts.h||.8, ry=proxy.rotation.y; proxy.rotation.y=0;
      proxy.computeWorldMatrix(true); root.computeWorldMatrix(true);
      let {min,max}=meshBounds(result.meshes); const ext=max.subtract(min);
      const k=opts.fit==='height' ? h/Math.max(ext.y,1e-6) : Math.max(opts.w||.8,opts.d||.8)/Math.max(ext.x,ext.z,1e-6);
      root.scaling.scaleInPlace(k);
      root.computeWorldMatrix(true); ({min,max}=meshBounds(result.meshes));
      const c=proxy.getAbsolutePosition();
      root.position.x+=c.x-(min.x+max.x)/2; root.position.z+=c.z-(min.z+max.z)/2; root.position.y+=(c.y-h/2)-min.y;
      proxy.rotation.y=ry; proxy.computeWorldMatrix(true);
    }
    proxy.metadata.asset=file;
  }catch(err){
    console.warn('failed to load real prop asset',file,err);
    proxy.isVisible=true;
    proxy.material=state.materials.wood;
  }
  return proxy;
}
async function addRealPropPass(scene){
  const specs=[
    ['Barrel.gltf',{type:'barrel',x:-1.8,z:1.2,w:.65,h:.9,d:.65,shape:'CYLINDER',mass:1.1,scale:.82,visualYOffset:.42,flammable:true}],
    ['Barrel.gltf',{type:'barrel',x:1.8,z:1.7,w:.65,h:.9,d:.65,shape:'CYLINDER',mass:1.1,scale:.82,visualYOffset:.42,flammable:true}],
    ['Crate_Wooden.gltf',{type:'crate',x:.2,z:2.7,w:.85,h:.85,d:.85,mass:1.35,scale:.85,visualYOffset:.43,flammable:true}],
    ['Crate_Wooden.gltf',{type:'crate',x:2.8,z:.1,w:.85,h:.85,d:.85,mass:1.35,scale:.85,visualYOffset:.43,flammable:true}],
    ['FarmCrate_Apple.gltf',{type:'apple_crate',x:-6.0,z:-2.9,w:1.0,h:.75,d:.9,mass:1.25,scale:.82,visualYOffset:.37,flammable:true}],
    ['FarmCrate_Carrot.gltf',{type:'carrot_crate',x:-5.0,z:-3.2,w:1.0,h:.75,d:.9,mass:1.25,scale:.82,visualYOffset:.37,flammable:true}],
    ['Workbench.gltf',{type:'workbench',x:-7.7,z:-3.2,w:1.35,h:.85,d:.75,static:true,scale:.82,visualYOffset:.43,flammable:true}],
    ['Table_Large.gltf',{type:'table',x:-7.9,z:-5.8,w:1.35,h:.85,d:.95,static:true,scale:.72,visualYOffset:.43,flammable:true}],
    ['Bench.gltf',{type:'bench',x:-5.9,z:-6.1,w:1.35,h:.55,d:.55,static:true,scale:.88,visualYOffset:.28,flammable:true}],
    ['Stool.gltf',{type:'stool',x:-6.8,z:-6.2,w:.55,h:.55,d:.55,mass:.7,scale:.78,visualYOffset:.28,flammable:true}],
    ['Chest_Wood.gltf',{type:'chest',x:4.2,z:-4.8,w:1.05,h:.75,d:.75,mass:1.2,scale:.55,visualYOffset:.38,flammable:true}],
    ['Cauldron.gltf',{type:'cauldron',x:5.4,z:-5.2,w:.8,h:.7,d:.8,mass:1.4,scale:.68,visualYOffset:.34,flammable:false,material:'metal'}],
    ['Anvil.gltf',{type:'anvil',x:6.5,z:-4.6,w:.9,h:.55,d:.48,mass:2.4,scale:.75,visualYOffset:.28,flammable:false,material:'metal'}],
    ['WeaponStand.gltf',{type:'weapon_stand',x:3.4,z:-7.5,w:1.0,h:1.25,d:.55,static:true,scale:.72,visualYOffset:.62,flammable:true}],
    ['Axe_Bronze.gltf',{type:'axe',x:3.0,z:-6.4,w:.25,h:.75,d:.25,mass:.4,scale:.75,visualYOffset:.38,flammable:false,material:'metal'}],
    ['Pickaxe_Bronze.gltf',{type:'pickaxe',x:3.7,z:-6.1,w:.25,h:.75,d:.25,mass:.4,scale:.75,visualYOffset:.38,flammable:false,material:'metal'}],
    ['Bucket_Wooden_1.gltf',{type:'bucket',x:8.2,z:3.3,w:.55,h:.62,d:.55,mass:.6,scale:.72,visualYOffset:.31,flammable:true}],
    ['Bag.gltf',{type:'bag',x:-3.4,z:1.0,w:.55,h:.62,d:.55,mass:.45,scale:.85,visualYOffset:.31,flammable:true}],
    ['Potion_1.gltf',{type:'potion',x:5.0,z:-6.0,w:.32,h:.48,d:.32,mass:.28,scale:.72,visualYOffset:.24,flammable:false,material:'glass'}],
    ['Potion_2.gltf',{type:'potion',x:5.4,z:-6.25,w:.32,h:.48,d:.32,mass:.28,scale:.72,visualYOffset:.24,flammable:false,material:'glass'}],
    ['Scroll_1.gltf',{type:'scroll',x:-6.8,z:-4.7,w:.45,h:.25,d:.45,mass:.22,scale:.75,visualYOffset:.13,flammable:true}],
    ['Coin_Pile.gltf',{type:'coin_pile',x:4.8,z:-4.3,w:.55,h:.28,d:.55,mass:.35,scale:.75,visualYOffset:.14,flammable:false,material:'metal'}],
    ['Lantern_Wall.gltf',{type:'lantern',x:-8.7,z:-3.95,w:.35,h:.75,d:.35,static:true,scale:.70,visualYOffset:.37,flammable:false,material:'metal'}]
  ];
  for(const [file,opts] of specs){
    await importPropAsset(scene,file,opts);
    if(opts.type==='lantern'){
      const light=new BABYLON.PointLight('real_lantern_glow',new BABYLON.Vector3(opts.x,.95,opts.z),scene);
      light.diffuse=new BABYLON.Color3(1,.62,.28); light.intensity=.42; light.range=3.0;
    }
  }
  log('v8 real prop assets loaded: '+specs.length+' Quaternius GLTF placements');
}


function bodyOf(mesh){ return mesh?.physicsBody || mesh?.agg?.body || null; }
function zeroBody(body){
  if(!body) return;
  try{ body.setLinearVelocity?.(BABYLON.Vector3.Zero()); }catch{}
  try{ body.setAngularVelocity?.(BABYLON.Vector3.Zero()); }catch{}
}
function zeroMeshMotion(mesh){ zeroBody(mesh?.physicsBody); }
function settleWorld(reason='settled'){
  for(const g of state.characters){
    if(g.falling) continue;
    if(g.turnMove){
      setCharacterLogicalPosition(g,g.turnMove.end || g.logicalPos || g.root.position);
      delete g.turnMove;
    } else {
      setCharacterLogicalPosition(g,g.logicalPos || g.root.position);
    }
    if(g.anim==='walk'||g.anim==='panic'||g.anim==='push'||g.anim==='cast') { g.anim='idle'; playRig(g,'idle',true); }
  }
  for(const m of state.props.concat(state.blocks)){
    if(!m || m.isDisposed?.()) continue;
    const heldBy=[...state.held.values()].includes(m);
    if(!heldBy) zeroMeshMotion(m);
    const mm=meta(m);
    if(mm?.state==='rolling') mm.state='intact';
  }
  state.turn.phase='ready'; state.turn.command=null; state.turn.lastEndedAt=performance.now();
  updateTurnUI(); updatePerceptionUI();
  if(reason) log('turn '+state.turn.index+' resolved: '+reason);
  saveWorldStateSoon();
}
function isTurnMode(){ return document.getElementById('turnMode')?.checked !== false; }
function updateTurnUI(){
  const status=document.getElementById('turnStatus');
  if(status) status.textContent = `turn ${state.turn.index} · ${state.turn.phase}`;
  document.querySelectorAll('button[data-cmd]').forEach(btn=>{
    const cmd=parseCommand(btn.dataset.cmd);
    const disabled=!!(cmd&&!canRun(cmd.kind,cmd.spell,state.selected)) || (isTurnMode() && state.turn.phase==='resolving');
    btn.disabled=disabled;
  });
}
function beginTurn(cmd,source='command'){ return beginTurnForAgent(null,cmd,source); }
function beginTurnForAgent(agentId,cmd,source='agent'){
  return new Promise(resolve=>{
    if(!cmd) { resolve(false); return; }
    const actor=agentId ? state.characters.find(g=>g.id===agentId) : null;
    if(agentId && !actor){ log('unknown agent: '+agentId); resolve(false); return; }
    if(!isTurnMode()) { executeGameCommandImmediate(cmd,actor); setTimeout(updatePerceptionUI,80); resolve(true); return; }
    if(state.turn.phase==='resolving') { log('wait: current turn is still resolving'); resolve(false); return; }
    state.turn.index++; state.turn.phase='resolving'; state.turn.command=cmd;
    updateTurnUI();
    const who=actor ? actor.id+' ' : '';
    const actionDesc=`${who}${cmd.kind==='skill'&&cmd.name?cmd.name:cmd.kind}${cmd.spell?' '+cmd.spell:''}${cmd.dir?' '+cmd.dir:''}${cmd.text?' "'+cmd.text+'"':''}`;
    log(`turn ${state.turn.index}: ${source} → ${actionDesc}`);
    state.globalHistory=(state.globalHistory||[]).concat([`T${state.turn.index} ${actor?actor.id:'?'}: ${actionDesc}`]).slice(-20);
    // a command that throws must still end its turn: a turn left "resolving" stops every runAs for good
    try{ executeGameCommandImmediate(cmd,actor); }catch(e){ console.warn('[turn] command failed',actionDesc,e); setTimeout(()=>{ settleWorld('the command failed'); resolve(false); },state.turn.resolveMs); return; }
    // A destination walk may span several tiles. Keep the turn open until its
    // animation finishes instead of freezing it after the old one-tile delay.
    const walkMs=actor?.turnMove ? actor.turnMove.dur*1000+80 : 0;
    const settleDelay=cmd.kind==='walk' ? Math.max(state.turn.resolveMs,walkMs,520) : state.turn.resolveMs;
    setTimeout(()=>{ settleWorld('physics frozen for next LLM choice'); resolve(true); },settleDelay);
  });
}
// Character artwork faces local -Z (eyes/front), so zero yaw must face north
// rather than Babylon's conventional +Z forward direction.
// Display convention is north=-Z, south=+Z, east=-X, west=+X.
// Both generated and procedural artwork are normalized to face north at yaw=0.
function yawForDir(d){ return Math.atan2(-(d.x||0),-(d.z||0)); }
function setCharacterFacing(g,d){
  if(!g || !d) return;
  if(Math.abs(d.x||0)+Math.abs(d.z||0)<.001) return;
  g.dir = new BABYLON.Vector3(Math.sign(d.x||0),0,Math.sign(d.z||0));
  // The body turns there smoothly (bodyYaw, every frame); setting the yaw
  // here snapped it, so a quick key press or a look around swung the figure
  // round in a blink. Only the first facing (a new character) is set at once.
  if(g.root && !g._faced){ g.root.rotation.y=yawForDir(g.dir); g._faced=true; }
}
// Turning to someone: the body turns smoothly to face them exactly (g.dir,
// which the game logic reads, snaps to the nearest of the eight directions)
// for a while, or until it walks off.
function faceToward(g,other,ms=7000){
  if(!g?.root || !other?.root || g===other || g.defeated || (g===state.playerAvatar && state.firstPerson)) return;
  const a=g.root.position, b=other.root.position, dx=b.x-a.x, dz=b.z-a.z; if(Math.hypot(dx,dz)<.3) return;
  g.dir=new BABYLON.Vector3(Math.abs(dx)>.38*Math.hypot(dx,dz)?Math.sign(dx):0,0,Math.abs(dz)>.38*Math.hypot(dx,dz)?Math.sign(dz):0);
  g._faceAt={node:other.root,until:performance.now()+ms};
}
function bodyYaw(g,dt){
  if(g.pose?.yaw!=null){ let d=g.pose.yaw-g.root.rotation.y; d=Math.atan2(Math.sin(d),Math.cos(d)); return g.root.rotation.y+d*Math.min(1,dt*9); }   // seated or lying (uses.js)
  // walking with the keys (tpWalk): the exact way you go, turned to quickly, kept when you stop until something else turns you
  const wy=g._walkYaw; if(wy && !g._faceAt && !g.turnMove && wy.dir.x===g.dir.x && wy.dir.z===g.dir.z && !(g===state.playerAvatar && state.firstPerson)){ let d=wy.yaw-g.root.rotation.y; d=Math.atan2(Math.sin(d),Math.cos(d)); return g.root.rotation.y+d*Math.min(1,dt*WALK.turn); }
  let want=yawForDir(g.dir); const f=g._faceAt;
  if(f && !g.turnMove && performance.now()<f.until && !f.node.isDisposed?.()){
    const a=g.root.position, b=f.node.position; if(Math.hypot(b.x-a.x,b.z-a.z)>.3) want=Math.atan2(-(b.x-a.x),-(b.z-a.z));
  } else if(f) g._faceAt=null;
  if(g===state.playerAvatar && state.firstPerson) return g.root.rotation.y;
  let d=want-g.root.rotation.y; d=Math.atan2(Math.sin(d),Math.cos(d));
  return g.root.rotation.y+d*Math.min(1,dt*9);
}
// Whom a spoken line is for (world-integration.js tells it to them as
// speech addressed to them, and to everyone else in earshot as overheard):
// someone in earshot it names (by the start of the line first), else whoever
// spoke to the speaker last (20 s) and is still in earshot, else the nearest
// person it faces within 3 cells, else nobody (null).
function addresseeOf(g,text){
  // a line spoken by code to someone named (world-integration.js speakAs)
  if(g._sayTo && !g._sayTo.defeated) return g._sayTo;
  const p=g.root.position, dist=c=>Math.hypot(c.root.position.x-p.x,c.root.position.z-p.z);
  const near=c=>c && c!==g && !c.defeated && c.root && !getBrainConfig(c.id)?.defeated && dist(c)<=(state.earshot||6);
  const people=state.characters.filter(near), av=near(state.playerAvatar)?state.playerAvatar:null, t=String(text||'').toLowerCase();
  const at=n=>{ if(!n) return -1; const m=new RegExp('(^|[^a-z0-9])'+String(n).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'($|[^a-z0-9])').exec(t); return m?m.index:-1; };
  const cands=[...people.map(c=>({c,i:Math.min(...[at(c.id),at(c.label)].map(i=>i<0?1e9:i))})), ...(av?[{c:av,i:(i=>i<0?1e9:i)(at(playerName()))}]:[])].filter(x=>x.i<1e9).sort((a,b)=>a.i-b.i);
  if(cands.length) return cands[0].c;
  const h=g._heard; if(h && performance.now()-h.at<20000 && (h.who===av || people.includes(h.who))) return h.who;
  const fx=g.dir?.x||0, fz=g.dir?.z||0, fl=Math.hypot(fx,fz)||1;
  const faced=[...people,...(av?[av]:[])].filter(c=>{ const d=dist(c); if(d>3) return false; const dx=c.root.position.x-p.x, dz=c.root.position.z-p.z; return d<1.2 || (dx*fx+dz*fz)/(d*fl)>=.5; }).sort((a,b)=>dist(a)-dist(b));
  return faced[0]||null;
}
function startTurnMove(g,d,distance=null,opt={}){
  const lp=g.logicalPos || new BABYLON.Vector3(g.root.position.x,0,g.root.position.z);
  const start=new BABYLON.Vector3(lp.x,0,lp.z);
  const travel=distance==null ? (g.stepDistance||1.0) : Math.max(0,Number(distance)||0);
  const end=start.add(d.scale(travel));
  end.x=clamp(end.x,-WORLD.halfW-2.5,WORLD.halfW+2.5); end.z=clamp(end.z,-WORLD.halfH-2.5,WORLD.halfH+2.5); end.y=0;
  if(walkHeld(g,end,opt)) return;
  setCharacterFacing(g,d);
  const actual=BABYLON.Vector3.Distance(start,end);
  g.turnMove={start,end,t:0,dur:Math.max(.48,actual*.32)/worldSpeed(),engagedOk:engagedNow(g)};
  g.collider?.physicsBody?.setMotionType?.(BABYLON.PhysicsMotionType.ANIMATED);
  zeroMeshMotion(g.collider);
}
// A character engaged with the player (modes.js engaged: the player is talking with it) does not walk off: a walk
// that would take it away is refused here, whoever asked for it (its job, a routine, its model, an order), and it
// stands for a moment instead (a still "walk" in place, so callers' timers on turnMove.dur still hold) facing the
// player. Toward the player, or somewhere the player asked it to go, is allowed (modes.js mayWalkTo); the player's
// own avatar, and modes.js stopping a walk (opt.force), are never held.
const engagedNow=g=>g!==state.playerAvatar && !!window.tablefolkModes?.engaged?.(g);
function walkHeld(g,end,opt={}){
  if(opt.force || !g || g===state.playerAvatar || (window.tablefolkModes?.mayWalkTo?.(g,end) ?? true)) return false;
  const lp=g.logicalPos || new BABYLON.Vector3(g.root.position.x,0,g.root.position.z), here=new BABYLON.Vector3(lp.x,0,lp.z);
  g.turnMove={start:here,end:here.clone(),t:0,dur:.3,held:true,engagedOk:true};
  const p=state.playerAvatar; if(p && !g.pose){ const b=p.logicalPos||p.root.position; if(Math.hypot(b.x-lp.x,b.z-lp.z)>.3) try{ setCharacterFacing(g,new BABYLON.Vector3(b.x-lp.x,0,b.z-lp.z)); }catch{} }
  setTimeout(()=>{ if(g.anim==='walk'){ g.anim='idle'; try{ playRig(g,'idle',true); }catch{} } },0);
  if(window.TABLEFOLK_DEV) console.info('[modes] held',g.id,'(engaged with the player)');
  return true;
}

// Walk up to someone and face them: they become who you talk to (the chat
// box's "to:"), without a click. Not over a pick you made yourself (clicking,
// the "to:" list, E, @name): that holds for 12 s, and after that for as long
// as the one you picked is within 6 squares of you (it used to lapse after
// 12 s, and the next line went to whoever you happened to face); in dev mode
// a pick holds until you make another. Checked 4 times a second.
let autoTargetAt=0;
function autoChatTarget(){
  const now=performance.now(); if(now-autoTargetAt<250) return; autoTargetAt=now;
  const g=state.playerAvatar; if(!g || g.defeated || window.TABLEFOLK_TABLETOP) return;
  if(state.selected && state.manualSelectAt && !state.selected.defeated){
    const q=bodyPos(state.selected), pp=bodyPos(g);
    if(window.TABLEFOLK_DEV || now-state.manualSelectAt<12000 || (q && Math.hypot(q.x-pp.x,q.z-pp.z)<=6)) return;
  }
  const p=bodyPos(g), y=state.firstPerson?(state.fpYaw??0):null;
  const fx=y!=null?Math.sin(y):-Math.sin(g.root.rotation.y), fz=y!=null?Math.cos(y):-Math.cos(g.root.rotation.y);
  let best=null, bd=Infinity;
  for(const c of state.characters){
    if(c.defeated || !c.root) continue;
    const q=bodyPos(c), dx=q.x-p.x, dz=q.z-p.z, d=Math.hypot(dx,dz);
    if(d>2.8 || d<.05) continue;
    if((dx*fx+dz*fz)/d<.6) continue;   // within ~53 degrees of where you look
    if(d<bd){ bd=d; best=c; }
  }
  if(!best || best===state.selected) return;
  state.characters.forEach(x=>x.selected=false); best.selected=true; state.selected=best; state.nextAgentId=best.id;
  const sel=document.getElementById('agentSelect'); if(sel) sel.value=best.id;
  const to=document.getElementById('chatTo'); if(to && document.activeElement!==to) to.value=best.id;
  try{ updatePerceptionUI(); }catch{} try{ window.tablefolk?.onAgentSelected?.(best); }catch{}
}
function selectCharacter(g){ state.manualSelectAt=performance.now(); state.characters.forEach(x=>x.selected=false); g.selected=true; state.selected=g; state.nextAgentId=g.id; state.zoomFocus=new BABYLON.Vector3(g.root.position.x,0.6,g.root.position.z); const sel=document.getElementById('agentSelect'); if(sel) sel.value=g.id; log('selected '+g.id); playRig(g,'idle',true); updatePerceptionUI(); try{ window.tablefolk?.onAgentSelected?.(g); }catch{} try{ window.tablefolkTabs?.showIfOpen('character'); }catch{} }
// Show/update a streaming bubble for an agent during LLM generation.
function showStreamingBubble(g, text) {
  if (g?.defeated) return;
  let b = state.bubbles.find(x => x.streaming && x.node === g.root);
  if (!b) {
    const div = document.createElement('div');
    div.className = 'bubble streaming';
    div.style.opacity = '0.7';
    div.style.fontStyle = 'italic';
    document.body.appendChild(div);
    b = { div, node: g.root, ttl: 999, streaming: true };
    state.bubbles.push(b);
    g.anim = 'talk';
    playRig(g, 'talk', true);
  }
  b.div.textContent = clipBubble(text || '...');
  b.ttl = 999;
}

// Remove the streaming bubble for an agent
function clearStreamingBubble(g) {
  const idx = state.bubbles.findIndex(x => x.streaming && x.node === g.root);
  if (idx >= 0) {
    state.bubbles[idx].div.remove();
    state.bubbles.splice(idx, 1);
  }
  if (g.anim === 'talk') { g.anim = 'idle'; playRig(g, 'idle', true); }
}

// Thinking-mode thought bubble: a separate, dashed, italic bubble that stacks
// above the character's speech. pending=true shows a placeholder while the
// model is still reasoning (rendering is paused then, so place it at once).
function showThought(g,text,pending=false){
  if(!g?.root) return;
  let b=state.bubbles.find(x=>x.thought && x.node===g.root);
  if(!b){ const div=document.createElement('div'); div.className='bubble thought'; document.body.appendChild(div); b={div,node:g.root,ttl:0,thought:true}; state.bubbles.push(b); }
  const t=String(text||'').replace(/\s+/g,' ').trim();
  b.div.textContent=pending ? 'thinking…' : (t.length>220 ? t.slice(0,220)+'…' : t);
  b.div.classList.toggle('pending',pending);
  b.ttl=pending ? 999 : clamp(3+t.length/45,4,10);
  try{ updateBubbles(0); }catch{}
}
function clearPendingThought(g){
  const b=state.bubbles.find(x=>x.thought && x.node===g?.root);
  if(b && b.div.classList.contains('pending')) b.ttl=0;
}
// Speech bubbles: up to 256 characters, wrapped. A voiced line's bubble stays
// until its voice has finished (the 'speechend' below; at most a minute while
// it waits its turn in the voice queue), else for a reading time by length.
// Every line also goes into the speaker's history (g._lines), which the
// history card shows (setupSpeechHistory).
const BUBBLE_MAX=256;
function clipBubble(t){ t=String(t||'').replace(/\s+/g,' ').trim(); return t.length>BUBBLE_MAX ? t.slice(0,BUBBLE_MAX-1).trimEnd()+'…' : t; }
const readingTime=t=>clamp(2.6+String(t||'').length/16,2.8,16);
function showSpeechBubble(g,text,{whisper=false,waitVoice=false,cls=''}={}){
  const shown=clipBubble((whisper?'(whispers) ':'')+(text||'...'));
  const div=document.createElement('div'); div.className='bubble'+(whisper?' whisper':'')+(shown.length>90?' long':'')+(cls?' '+cls:''); div.textContent=shown;
  document.body.appendChild(div);
  state.bubbles.push({div,node:g.root,ttl:waitVoice?60:readingTime(shown),waitVoice,said:String(text||''),agent:g});
  (g._lines||=[]).push({text:shown,at:Date.now(),whisper}); if(g._lines.length>20) g._lines.shift();
  g._lastLineAt=performance.now();
}
function voiceBubble(e,fn){ const g=e.detail?.agent; if(!g?.root) return; const mine=state.bubbles.filter(b=>b.waitVoice && b.node===g.root); const b=mine.find(x=>x.said===e.detail.text)||mine[0]; if(b) fn(b); }
window.tablefolkTTS?.addEventListener('speechstart',e=>voiceBubble(e,b=>b.div.classList.add('talking')));
window.tablefolkTTS?.addEventListener('speechend',e=>voiceBubble(e,b=>{ b.waitVoice=false; b.div.classList.remove('talking'); b.ttl=e.detail.ok===false?readingTime(b.div.textContent):1.4; }));
// whisper: speech only the player hears (other characters never get it); a
// smaller, dimmer bubble.
// Command results that did not work: fail(g,text) marks the history entry
// the result goes to, so the actor's next prompt reads "carry FAILED: ..."
// (world-integration.js ownActionResults), never "carry worked: there is no
// bread". Every handler's "could not" path calls it (or quietFail).
const failedEntries=new Set();
const entryKey=e=>String(e||'').split(' -> ')[0].replace(/^(T\d+ [^:]+):.*$/s,'$1');
function markFailed(g){ const h=state.globalHistory, last=h?.[h.length-1]; if(g && g!==state.playerAvatar && last && last.startsWith('T') && last.includes(g.id+':')){ failedEntries.add(entryKey(last)); if(failedEntries.size>200) failedEntries.delete(failedEntries.values().next().value); } }
function isFailedEntry(e){ return failedEntries.has(entryKey(e)); }
function fail(g,text){ markFailed(g); return say(g,text,false); }
// Activity bubbles (2026-11-22): a character's unvoiced lines ("Bram makes a loaf at the
// oven", "eats the bread", "gets up") are activity, not speech. Setting "Activity
// bubbles" (localStorage tablefolkActivityBubbles): 'nearby' (default) shows them only
// for the character you talk to or have selected, or one within ACT_NEAR m of you and on
// screen, one every ACT_GAP ms per character (a newer one replaces the shown one), small
// and quiet; routine work with its own clip or pose (kind 'routine': uses.js act, sitting,
// lying down, getting up) only for the one you talk to. Noteworthy ones always show: a
// fight, a theft, a raid, anything to or about you (kind 'event', NOTEWORTHY, your name).
// 'all' shows every one (as before), 'off' only the noteworthy. Speech is never gated;
// the log, the Messages pane and the characters' history keep everything.
const ACT_NEAR=6, ACT_GAP=5000;
const NOTEWORTHY=/\b(steal|steals|stole|snatch\w*|rob|robs|robbed|thie[fv]\w*|attack\w*|strikes?|stabs?|kills?|killed|defeat\w*|raid\w*|fights?)\b/i;
function activityMode(){ try{ const v=localStorage.getItem('tablefolkActivityBubbles'); return v==='all'||v==='off'?v:'nearby'; }catch{ return 'nearby'; } }
function aboutPlayer(text){ const n=String(document.getElementById('chatName')?.value||state.player?.name||'').trim(); return /\bthe player\b/i.test(text) || (n.length>1 && new RegExp('\\b'+n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b','i').test(text)); }
function focusedOn(g){ return !!g && (g===state.selected || (g._spoke?.to==='player' && performance.now()-g._spoke.at<20000) || (!!state.playerAvatar && g._heard?.who===state.playerAvatar && performance.now()-g._heard.at<20000)); }
function nearOnScreen(g){
  const me=state.playerAvatar, p=me?bodyPos(me):state.camera?.target, q=bodyPos(g);
  if(!p||!q||Math.hypot(q.x-p.x,q.z-p.z)>ACT_NEAR) return false;
  if(g._shellHidden||g._fogHidden||g.root?.isEnabled?.()===false) return false;
  try{ const sc=state.scene, cam=sc.activeCamera, e=sc.getEngine(), w=e.getRenderWidth(), h=e.getRenderHeight();
    const v=BABYLON.Vector3.Project(new BABYLON.Vector3(q.x,(q.y||0)+1,q.z),BABYLON.Matrix.Identity(),sc.getTransformMatrix(),cam.viewport.toGlobal(w,h));
    return v.z>0 && v.z<1 && v.x>=0 && v.x<=w && v.y>=0 && v.y<=h; }catch{ return true; }
}
// 'show' | 'replace' (the character's shown activity bubble takes the new words) | 'skip'
function activityBubble(g,text,kind){
  if(/^\w+ failed: /.test(text) && !window.TABLEFOLK_DEV) return 'skip';   // (for the model and the log, not for the player: "eat failed: snik has no grub", 2026-12-20)
  if(!g || g===state.playerAvatar) return 'show';
  const mode=activityMode(); if(mode==='all') return 'show';
  if(kind==='event' || NOTEWORTHY.test(text) || aboutPlayer(text)) return 'show';
  if(mode==='off') return 'skip';
  const focus=focusedOn(g);
  if(kind==='routine' ? !focus : !(focus || nearOnScreen(g))) return 'skip';
  const shown=state.bubbles.find(b=>b.activity && b.agent===g && b.ttl>0);
  if(shown) return 'replace';
  return performance.now()-(g._actBubbleAt||0)<ACT_GAP ? 'skip' : 'show';
}
window.tablefolkActivityBubble=activityBubble;
(()=>{ const sel=document.getElementById('activityBubbles'); if(!sel) return; sel.value=activityMode(); sel.addEventListener('change',()=>{ try{ localStorage.setItem('tablefolkActivityBubbles',sel.value); }catch{} }); })();
function say(g,text,voiced=false,{whisper=false,templated=false,kind=null}={}){
  // The dead say nothing (a turn that was thinking when it died ends here).
  if(g?.defeated){ clearStreamingBubble(g); return; }
  // A character repeating one of its recent spoken lines: say nothing at all.
  // (in simple mode a tiny model's repeat beats saying nothing: isSimpleBrain)
  if(voiced && g && g!==state.playerAvatar && !isSimpleBrain(g)){
    const key=String(text||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    if(key){
      g._said=g._said||[];
      if(g._said.includes(key)){
        clearStreamingBubble(g); console.info('[say] dropped repeat from',g.id+':',text);
        // tell the character (its turn result), so it says something new next time
        const h=state.globalHistory, last=h?.[h.length-1];
        if(last && last.startsWith('T') && last.includes(g.id+':')) h[h.length-1]=last+' -> (you already said that, so nobody heard it; say something new or do something else)';
        return;
      }
      g._said.push(key); if(g._said.length>8) g._said.shift();
    }
  }
  // Dispatch speech before logging, DOM bubbles, animation, or history work. Only explicit say commands are voiced; action confirmations stay text-only.
  // How loud: softly to someone beside the speaker, up to full voice across a room.
  const to=voiced && g!==state.playerAvatar ? addresseeOf(g,text) : null;
  if(voiced && g!==state.playerAvatar) g._spoke={to:to?(to===state.playerAvatar?'player':to.id):null,text:String(text||''),at:performance.now(),whisper};
  const toD=to ? Math.hypot(to.root.position.x-g.root.position.x,to.root.position.z-g.root.position.z) : 4;
  const level=whisper ? .35 : toD<=1.6 ? .55 : toD<=3 ? .75 : 1;
  if(voiced){ try{ window.tablefolkTTS?.speak(g,text,getBrainConfig(g.id).ttsVoiceId,level); }catch(e){ console.warn('Pocket-TTS say failed',e); } }
  log(g.id+': '+text);
  try{ window.dispatchEvent(new CustomEvent('tablefolk-say',{detail:{agentId:g.id,text:String(text||''),voiced,templated,to:voiced&&g!==state.playerAvatar?g._spoke?.to||null:null}})); }catch{}
  const speechRequested=localStorage.getItem('tablefolkTtsEnabled')!=='0' && getBrainConfig(g.id).ttsEnabled!==false;
  // unvoiced lines of the others are activity: shown by the rule above (activityBubble)
  const act=!voiced && g!==state.playerAvatar ? activityBubble(g,String(text||''),kind) : 'show';
  if(act==='replace'){ const b=state.bubbles.find(x=>x.activity && x.agent===g && x.ttl>0); b.div.textContent=clipBubble(text); b.ttl=readingTime(b.div.textContent); g._actBubbleAt=performance.now(); }
  else if(act==='show'){ showSpeechBubble(g,text,{whisper,waitVoice:voiced && speechRequested && !!window.tablefolkTTS?.ready,cls:!voiced && g!==state.playerAvatar?'activity':''}); if(!voiced && g!==state.playerAvatar){ const b=state.bubbles[state.bubbles.length-1]; b.activity=true; g._actBubbleAt=performance.now(); } }
  else { (g._lines||=[]).push({text:clipBubble(text),at:Date.now(),activity:true}); if(g._lines.length>20) g._lines.shift(); }
  g.anim='talk'; playRig(g,'talk',true); g.speaking=true; g.voiced=voiced && speechRequested;
  if(voiced && g!==state.playerAvatar){
    if(to){ faceToward(g,to); if(to!==state.playerAvatar && !to.turnMove && !to.speaking) faceToward(to,g); }
    // who spoke to whom last: the one it was said to answers the speaker next (addresseeOf)
    if(to && to!==state.playerAvatar && !whisper) to._heard={who:g,at:performance.now()};
  }
  setTimeout(()=>{ if(g.anim==='talk' && (!speechRequested || window.tablefolkTTS?.current?.agent!==g)){ g.anim='idle'; playRig(g,'idle',true); g.speaking=false; if(g._headNodes)for(const h of g._headNodes)h.scaling.y=1; } },speechRequested?2000:900);
  if(state.globalHistory?.length){ const last=state.globalHistory[state.globalHistory.length-1]; if(last && last.startsWith('T') && last.includes(g.id+':')) state.globalHistory[state.globalHistory.length-1]=last+' -> '+text; }
}
window.tablefolkTTS?.addEventListener('speechstart',e=>{ const g=e.detail.agent; if(g){g.speaking=true;g.anim='talk';playRig(g,'talk',true);} });
window.tablefolkTTS?.addEventListener('speechend',e=>{ const g=e.detail.agent; if(g){g.speaking=false;g.voiced=false;if(g.anim==='talk'){g.anim='idle';playRig(g,'idle',true);}if(g._headNodes)for(const h of g._headNodes)h.scaling.y=1;} });
function nearestTarget(g,range=3.0){ if(state.target && !state.target.isDisposed()) return state.target; let best=null,bd=99; const p=g.root.position; for(const m of state.props.concat(state.blocks)){ if(m.isDisposed()) continue; const d=BABYLON.Vector3.Distance(p,m.position); if(d<bd){ bd=d; best=m; } } return bd<range?best:null; }
// Commands a character may use: its own list ("allowed" on the scenario
// agent, kept in its brain config), else the scenario-wide list.
function allowedFor(g){ const own=g?.id!=null && state.brainConfigs.get(g.id)?.allowed; return Array.isArray(own)?new Set(own):state.allowed; }
// What it may run: its list, plus the mind commands (mind.js) for characters.
// Dragons breathe fire whatever the scenario allows (spells.js breathe_fire)
const DRAGON_BODIES=new Set(['red_dragon','dragon','wyrmling']);
function commandsFor(g){ let s=allowedFor(g); if(g && DRAGON_BODIES.has(g.charModel) && !s.has('spell.firebreath')) s=new Set([...s,'spell.firebreath']); /* mind.js tempers: pushed too far, it may strike the one it fights */ if(g && g!==state.playerAvatar && (state.brainConfigs.get(g.id)?.hostileTo || window.tablefolkMind?.mayFight?.(g)) && !s.has('attack')) s=new Set([...s,'attack']); if(!g || g===state.playerAvatar) return s; const role=[...(window.tablefolkRoles?.commands(g)||[]),...(window.tablefolkSkills?.allowedBy(g)||[])]; const mind=(state.mind===false || !window.tablefolkMind)?[]:MIND_COMMANDS; return (role.length||mind.length)?new Set([...s,...role,...mind]):s; }
function canRun(kind,spell,g=null){ if(kind==='skill') return true; /* skills.js checks the character has it */ const key=kind==='spell'?'spell.'+spell:kind; return commandsFor(g).has(key); }
// A command a character may not run, or one that makes no sense: the player
// hears it; a model-run character's goes only into its own history (its next
// prompt learns), never spoken or shown (the dev console logs it).
function quietFail(g,text){ if(g===state.playerAvatar) return say(g,text,false); markFailed(g); if(window.TABLEFOLK_DEV) console.log('[tablefolk] dropped command of',g?.id,':',text); const h=state.globalHistory, last=h?.[h.length-1]; if(last && last.startsWith('T') && last.includes(g?.id+':')) h[h.length-1]=last+' -> '+text; }
function denied(g,kind){ quietFail(g,kind+' is disabled in my tiny constitution'); }
function parseCommand(raw){ const [a,b,...rest]=String(raw||'').trim().split(/\s+/); if(!a) return null; if(a==='say') return {kind:'say',text:String(raw).replace(/^say\s*/,'')}; if(a==='whisper') return {kind:'whisper',text:String(raw).replace(/^whisper\s*/,'')}; if(a==='spell') return {kind:'spell',spell:b||'spark',target:rest.join(' ')}; if(a==='fireball'||a==='lightning') return {kind:'spell',spell:a,target:[b,...rest].filter(Boolean).join(' ')}; if(a==='spawn'){ const n=/^\d+$/.test(rest[rest.length-1]||'')?rest.pop():''; return {kind:'spawn',thing:[b,...rest].filter(Boolean).join(' '),count:n}; } if(a==='build'){ const bc=String(raw).match(/\bat\s+(.+)$/); return {kind:'build',thing:b||'wall',at:bc?parseLocationArg(bc[1].trim()):null}; }
  if(a==='face') return {kind:'face',dir:(b||'n').toLowerCase()}; if(a==='goal') return {kind:'goal',text:String(raw).replace(/^goal\s*/,'')}; if(a==='remember'||a==='feel') return {kind:a,text:String(raw).replace(/^\w+\s*/,'')}; if(a==='eat') return {kind:'eat',item:b||''}; if(a==='drink') return {kind:'eat',item:b||'',drink:true}; if(['sit','sleep','rest','nap','lie'].includes(a.toLowerCase().replace(/\.$/,'')) && (!b || /^down\.?$/i.test(b)) && !rest.length) return {kind:'emote',emote:/^sit/i.test(a)?'sit':'sleep'}; if(a==='use'||a==='close') return {kind:a,target:[b,...rest].filter(Boolean).join(' ')}; if(a==='put'||a==='take') return {kind:a,arg:[b,...rest].filter(Boolean).join(' ')}; if(a==='give_quest') return {kind:'give_quest',text:String(raw).replace(/^give_quest\s*/,'')}; if(a==='give') return {kind:'give',item:String(raw).replace(/^give\s*/,'').trim()}; if(a==='sell') return parseSellArgs(String(raw).replace(/^sell\s*/,'')); if(a==='note') return {kind:'note',html:String(raw).replace(/^note\s*/,'')}; if(a==='walk') return parseWalkDestination(String(raw).replace(/^walk\s*/,'').trim()); if(a==='attack') return {kind:'attack',target:b||''}; if(a==='workflow') return {kind:'workflow',name:b||'',input:rest.join(' ')}; if(window.tablefolkSkills?.isCommand(a)) return {kind:'skill',name:a,args:[b,...rest].filter(Boolean)}; if(a==='wield') return {kind:'wield',item:String(raw).replace(/^wield\s*/,'').trim()}; if(a==='emote') return {kind:'emote',emote:(b||'dance').toLowerCase()}; if(['look','touch','push','pull','carry','drop','throw','dig','repair','panic','inventory'].includes(a)) return {kind:a,targetId:b}; return {kind:'unknown',text:'unknown command: '+raw,raw:String(raw)}; }
function parseWalkDestination(arg){
  arg=String(arg||'').trim();
  if((arg.startsWith('"')&&arg.endsWith('"'))||(arg.startsWith("'")&&arg.endsWith("'"))) arg=arg.slice(1,-1).trim();
  const xy=arg.match(/^\(?\s*(-?\d+)\s*,\s*(-?\d+)\s*\)?$/);
  if(xy) return {kind:'walk',destination:{type:'coord',x:Number(xy[1]),z:Number(xy[2])},destinationText:`(${Number(xy[1])},${Number(xy[2])})`};
  const legacy={north:'n',south:'s',east:'e',west:'w',n:'n',s:'s',e:'e',w:'w',northeast:'ne',northwest:'nw',southeast:'se',southwest:'sw',ne:'ne',nw:'nw',se:'se',sw:'sw','north-east':'ne','north-west':'nw','south-east':'se','south-west':'sw'};
  if(legacy[arg.toLowerCase()]) return {kind:'walk',dir:legacy[arg.toLowerCase()],destinationText:arg};
  if(/^[A-Za-z$/*][A-Za-z0-9_$/* -]*$/.test(arg)) return {kind:'walk',destination:{type:'label',label:arg.replace(/\s+/g,' ')},destinationText:arg};
  return null;
}
function parseLocationArg(arg){
  arg=String(arg||'').trim();
  if((arg.startsWith('"')&&arg.endsWith('"'))||(arg.startsWith("'")&&arg.endsWith("'"))) arg=arg.slice(1,-1).trim();
  const xy=arg.match(/^\(?\s*(-?\d+)\s*,\s*(-?\d+)\s*\)?$/);
  if(xy) return {type:'coord',x:Number(xy[1]),z:Number(xy[2])};
  if(/^[A-Za-z$/*][A-Za-z0-9_$/*-]*$/.test(arg)) return {type:'label',label:arg};
  return null;
}

function splitPlanLines(text){
  const raw=String(text||'').split('\n');
  const out=[]; let buf=null,depth=0;
  for(const ln of raw){
    if(buf===null && /^\s*note\s*\(/i.test(ln)){ buf=ln; depth=(ln.match(/\(/g)||[]).length-(ln.match(/\)/g)||[]).length; if(depth<=0){ out.push(buf); buf=null; } continue; }
    if(buf!==null){ buf+='\n'+ln; depth+=(ln.match(/\(/g)||[]).length-(ln.match(/\)/g)||[]).length; if(depth<=0){ out.push(buf); buf=null; } continue; }
    const t=ln.trim(); if(t) out.push(t);
  }
  if(buf!==null) out.push(buf);
  return out;
}
function parseLLMCommandLine(line){
  line=String(line||'').trim();
  if(!line) return null;
  // two shapes a small model writes in a haggle (shop-chaos evals): a number after the
  // command, "sell(healing potion) 8" (a price: sell(healing potion, 8); after any other
  // command it is dropped; after give() it is left alone: a price or a gift, nobody can
  // tell), and a command inside use(): use(sell(...))
  { const t=line.match(/^([A-Za-z_]+)\(([^()]*)\)\s+(\d+)\s*(?:gold|coins?)?\.?$/i), n=t&&t[1].toLowerCase();
    if(t && n!=='give') line=n==='sell' && !/,\s*\d/.test(t[2]) ? `${t[1]}(${t[2]}, ${t[3]})` : `${t[1]}(${t[2]})`; }
  { const u=line.match(/^use\(\s*((?:sell|give|eat|drink|take|put|wield|attack|walk|emote|close)\([^()]*\))\s*\)$/i); if(u) line=u[1]; }
  const m=line.match(/^([A-Za-z_][A-Za-z0-9_-]*)\(([^]*)\)$/);
  if(!m) return parseCommand(line);
  const name=m[1].toLowerCase();
  let arg=m[2].trim();
  if((arg.startsWith('"')&&arg.endsWith('"'))||(arg.startsWith("'")&&arg.endsWith("'"))) arg=arg.slice(1,-1);
  // say(eat(bread)): a small model wrapped a command in speech; run the command
  if(name==='say' && /^(eat|use|take|put|give|wield|attack|walk|emote|remember|goal|sell|close)\([^()]*\)$/i.test(arg)) return parseLLMCommandLine(arg);
  if(name==='say') return {kind:'say',text:arg||'...'};
  if(name==='whisper') return {kind:'whisper',text:arg||'...'};
  if(name==='walk') return parseWalkDestination(arg);
  if(name==='spell'){ const [sp,...tg]=arg.split(','); return {kind:'spell',spell:(sp||'spark').trim().toLowerCase()||'spark',target:tg.join(',').trim().replace(/^["']|["']$/g,'')}; }
  // fireball(target?), lightning(target?), spawn(thing[, how many]): spells.js
  if(name==='fireball'||name==='lightning') return {kind:'spell',spell:name,target:arg.trim().replace(/^["']|["']$/g,'')};
  if(/^(breathe_?fire|fire_?breath|breath|breathe|fire|dragonfire|flame)$/.test(name)) return {kind:'spell',spell:'firebreath',target:arg.trim().replace(/^["']|["']$/g,'')};
  if(name==='spawn'){ const [th,n]=arg.split(','); return {kind:'spawn',thing:(th||'').trim().replace(/^["']|["']$/g,''),count:(n||'').trim()}; }
  if(name==='build'){ const ci=arg.indexOf(','); const thing=(ci<0?arg:arg.slice(0,ci)).trim()||'wall'; const at=ci<0?null:parseLocationArg(arg.slice(ci+1)); return {kind:'build',thing,at}; }
  if(name==='face'){ const fd=(arg.split(',')[0]||'n').trim().toLowerCase(); return {kind:'face',dir:fd||'n'}; }
  if(name==='goal') return {kind:'goal',text:arg||''};
  if(name==='remember') return {kind:'remember',text:arg||''};
  if(name==='feel') return {kind:'feel',text:arg||''};
  if(name==='eat') return {kind:'eat',item:arg||''};
  if(name==='drink') return {kind:'eat',item:arg||'',drink:true};
  if(name==='use'||name==='close') return {kind:name,target:arg.trim()};
  if(name==='put'||name==='take') return {kind:name,arg:arg.trim()};
  if(name==='give_quest') return {kind:'give_quest',text:arg||''};
  if(name==='give') return {kind:'give',item:arg.trim()};
  if(name==='attack') return {kind:'attack',target:arg.trim()};
  if(name==='workflow'){ const ci=arg.indexOf(','); return {kind:'workflow',name:(ci<0?arg:arg.slice(0,ci)).trim().replace(/^["']|["']$/g,''),input:ci<0?'':arg.slice(ci+1).trim().replace(/^["']|["']$/g,'')}; }
  if(name==='wield') return {kind:'wield',item:arg.trim()};
  if(name==='sell') return parseSellArgs(m[2]);
  if(name==='note') return {kind:'note',html:arg||''};
  if(name==='touch') return {kind:'touch',target:arg||''};
  if(name==='emote') return {kind:'emote',emote:(arg.split(',')[0]||'dance').trim().toLowerCase()||'dance',loop:/^\s*(loop|true|on)\s*$/i.test(arg.split(',')[1]||'')};
  // carry(note), dig(north), push(barrel): the thing (or way) named, if any
  if(['carry','dig','push','pull','repair'].includes(name)) return {kind:name,target:String(arg||'').trim().replace(/^["']|["']$/g,'')};
  if(['look','drop','throw','panic','inventory'].includes(name)) return {kind:name};
  // sit() / sleep() / rest(): the emote (on a seat or bed when one is near: uses.js)
  if(['sit','sleep','rest','nap','lie'].includes(name)) return {kind:'emote',emote:name==='rest'||name==='lie'||name==='nap'?'sleep':name};
  // a skill's command (skills.js): cast(fireball, gob1)
  if(window.tablefolkSkills?.isCommand(name)) return {kind:'skill',name,args:arg?arg.split(',').map(x=>x.trim().replace(/^["']|["']$/g,'')).filter(Boolean):[]};
  return null;
}
// what a seated or lying character does without getting up (uses.js)
const SEATED_OK=new Set(['say','whisper','look','inventory','goal','remember','feel','eat','emote','give_quest','note','workflow']);
function executeGameCommandImmediate(cmd,actor=null){ const g=actor||state.selected||state.characters[0]; if(!g||!cmd||g.defeated) return; if(!canRun(cmd.kind,cmd.spell,g)) return denied(g,cmd.kind==='spell'?cmd.spell:cmd.kind); if(g.pose && !SEATED_OK.has(cmd.kind)) window.tablefolkUses?.standUp(g); const cfg=getBrainConfig(g.id); const temptation=Number(cfg.fireballTemptation ?? g.traits?.fireball ?? document.getElementById('fireballTemptation')?.value ?? 0); if(cmd.kind!=='spell' && allowedFor(g).has('spell.fireball') && temptation>88 && Math.random()<.12){ say(g,'small correction: fireball first'); castSpell(g,'fireball'); return; }
  switch(cmd.kind){ case 'say': return say(g,cmd.text||pickRandom(['hmm','bonk?','this is load-bearing']),true); case 'whisper': return say(g,cmd.text||'psst',true,{whisper:true}); case 'walk': return walk(g,cmd.destination||cmd.dir||'n'); case 'look': return look(g); case 'touch': return touch(g,cmd.target); case 'push': return push(g,1); case 'pull': return push(g,-.55); case 'carry': return carry(g,cmd.target||cmd.targetId||''); case 'drop': return drop(g,false); case 'throw': return drop(g,true); case 'dig': return dig(g,cmd.target||cmd.targetId||''); case 'repair': return repair(g); case 'panic': return panic(g); case 'emote': return emote(g,cmd.emote||'dance',!!cmd.loop); case 'build': return build(g,cmd.thing||'wall',cmd.at||null); case 'face': return face(g,cmd.dir||'n'); case 'spell': return castSpell(g,cmd.spell||'spark',cmd.target||''); case 'spawn': return window.tablefolkSpells?.spawn(g,cmd.thing||'',cmd.count); case 'note': return note(g,cmd.html||cmd.text||''); case 'goal': return setGoal(g,cmd.text||''); case 'remember': return window.tablefolkMind?.remember(g,cmd.text); case 'feel': return window.tablefolkMind?.feel(g,cmd.text); case 'eat': return window.tablefolkMind?.eat(g,cmd.item); case 'use': return window.tablefolkUses?.use(g,cmd.target||''); case 'close': return window.tablefolkUses?.shut(g,cmd.target||''); case 'put': return window.tablefolkUses?.put(g,cmd.arg||''); case 'take': return window.tablefolkUses?.take(g,cmd.arg||''); case 'give_quest': return giveQuest(g,cmd.text||''); case 'give': return give(g,cmd.item||''); case 'sell': return sell(g,cmd.item||'',cmd.price,cmd.to||''); case 'inventory': return inventory(g); case 'attack': return window.tablefolkCombat?.attack(g,cmd.target||''); case 'wield': return window.tablefolkCombat?.wield(g,cmd.item||''); case 'skill': return window.tablefolkSkills?.run(g,cmd.name,cmd.args||[]); case 'workflow': return window.tablefolkWorkflows?.start(g,cmd.name,cmd.input) ? say(g,`(starts ${cmd.name})`,false) : quietFail(g,`no routine called ${cmd.name}`); case 'unknown': return quietFail(g,cmd.text||'unknown command'); default: return quietFail(g,'unknown command object'); } }
function runCommand(raw){ beginTurn(parseCommand(raw),'text'); }
window.splitPlanLines=splitPlanLines; window.runCommand=runCommand; window.executeCommand=(cmd)=>beginTurn(cmd,'object'); window.stepTurn=(cmd)=>{ if(typeof cmd==='string') return runCommand(cmd); return beginTurn(cmd,'object'); }; window.runAgentCommand=(agentId,raw)=>beginTurnForAgent(agentId,parseCommand(raw),'agent-text'); window.executeAgentCommand=(agentId,cmd)=>beginTurnForAgent(agentId,cmd,'agent-object'); window.endTurn=()=>settleWorld('manual settle'); window.setTurnMode=(on=true)=>{ state.turn.mode=!!on; const el=document.getElementById('turnMode'); if(el) el.checked=!!on; updateTurnUI(); };

// v13.2: avoid global executeCommand recursion; direct controls should keep working even if the perception panel changes/reflows.
// Use one delegated handler instead of fragile per-button onclick assignments.
let directControlsInstalled=false;
function installDirectControlHandlers(){
  if(directControlsInstalled) return;
  directControlsInstalled=true;
  document.addEventListener('click', ev=>{
    const btn=ev.target?.closest?.('button[data-cmd]');
    if(!btn || btn.disabled) return;
    ev.preventDefault();
    ev.stopPropagation();
    runCommand(btn.dataset.cmd);
  }, true);
}

// Solid things nobody walks through (characters and the player alike).
// Small loose items (tools, potions, scrolls, coins, notes, bags, buckets,
// mushrooms) can be stepped over; a carried item never blocks its carrier.
const BLOCKING_TYPES=new Set(['wall','rock','boulder','tree','house','campfire','lantern','signpost','bakery','fence','bridge','crate','barrel','chest','table','bench','stool','workbench','cauldron','anvil','weapon_stand','apple_crate','carrot_crate','lamp','crystal_ball','scrying_pool','desk','office_chair','armchair','sofa','coffee_table','floor_lamp','plant','bookshelf']);
function isBlocked(x, z) {
  // painted water/lava can't be walked through
  const pt = paintAt(x, z); if (pt && PAINT_MATERIALS[pt.mat]?.blocks) return true;
  if (window.tablefolkBuildings?.solidAt?.(x, z)) return true;   // a kit house's outside stair (buildings.js)
  if (routeBlockers) { for (const b of routeBlockers) if (Math.abs(b.x - x) < b.fx && Math.abs(b.z - z) < b.fz) return true; return false; }
  const held = new Set(state.held.values());
  for (const m of state.blocks.concat(state.props)) {
    if (!m || m.isDisposed?.() || held.has(m)) continue;
    const mm = meta(m);
    if (!mm) continue;
    const p = m.getAbsolutePosition?.() || m.position;
    const fx = mm.foot ? mm.foot[0] + .2 : .7, fz = mm.foot ? mm.foot[1] + .2 : .7;
    if (Math.abs(p.x - x) < fx && Math.abs(p.z - z) < fz) {
      if (mm.type === 'door' && mm.locked) return true;   // locks.js
      if (mm.decor) continue;
      if (BLOCKING_TYPES.has(mm.type) || mm.solid || mm.material === 'stone') return true;
    }
  }
  return false;
}
// ---- pathfinding ----
// A* over integer cells (8 directions, no cutting past a blocked corner),
// then string-pulled into as few straight legs as the obstacles allow.
// (inside one findRoute the world stands still: each point is checked once, 2026-12-13: a long route took
// 150-230 ms on the main thread, isBlocked walking every prop for each of A*'s ~8 looks per cell; a fight's
// walks and wolf moves hitched the game every step)
let routeCache=null, routeBlockers=null;
// the things that block, read once for a route (isBlocked's own test, without each look's world-matrix reads)
function blockerList(){
  const held=new Set(state.held.values()), out=[];
  for(const m of state.blocks.concat(state.props)){
    if(!m || m.isDisposed?.() || held.has(m)) continue;
    const mm=meta(m); if(!mm) continue;
    const blocks=(mm.type==='door' && mm.locked) || (!mm.decor && (BLOCKING_TYPES.has(mm.type) || mm.solid || mm.material==='stone'));
    if(!blocks) continue;
    const p=m.getAbsolutePosition?.()||m.position;
    out.push({x:p.x,z:p.z,fx:mm.foot?mm.foot[0]+.2:.7,fz:mm.foot?mm.foot[1]+.2:.7});
  }
  return out;
}
function cellPassable(x,z){
  if(!routeCache) return hasGroundAt(x,z) && !isBlocked(x,z);
  const k=x+','+z; let v=routeCache.get(k);
  if(v===undefined){ v=hasGroundAt(x,z) && !isBlocked(x,z); routeCache.set(k,v); }
  return v;
}
// Big bodies (a figure longer or wider than ~1.6 squares: the red dragon)
// block every square under them, not just their centre: a rectangle from the
// model's own length and width, turned with the body (g.footHalf, set at
// spawn). Checked for the player's steps, first-person walking, routes (the
// body a route starts from is never in its own way) and occupantAt.
function bigBodyAt(x,z,except){
  for(const c of state.characters.concat(state.playerAvatar?[state.playerAvatar]:[])){
    const f=c?.footHalf; if(!f || c===except || !c.root) continue;
    const p=c.logicalPos||c.root.position, th=c.root.rotation.y, co=Math.cos(th), si=Math.sin(th);
    const dx=x-p.x, dz=z-p.z, lx=dx*co-dz*si-f[2], lz=dx*si+dz*co-f[3];
    if(Math.abs(lx)<f[0]+.3 && Math.abs(lz)<f[1]+.3) return c;
  }
  return null;
}
let routeExcept=undefined;   // findRoute: the body the route starts from
function segmentClear(a,b){
  const len=Math.hypot(b.x-a.x,b.z-a.z), n=Math.max(1,Math.ceil(len/.2));
  for(let i=1;i<=n;i++){ const t=i/n, x=Math.round((a.x+(b.x-a.x)*t)*100)/100, z=Math.round((a.z+(b.z-a.z)*t)*100)/100; if(!cellPassable(x,z) || (routeExcept!==undefined && bigBodyAt(x,z,routeExcept))) return false; }
  return true;
}
// Returns waypoints (excluding the start), [] if already there, or null if
// there is no way through.
function findRoute(from,to){
  routeExcept=state.characters.concat(state.playerAvatar?[state.playerAvatar]:[]).find(c=>{ const p=c?.logicalPos||c?.root?.position; return p && Math.abs(p.x-from.x)<.6 && Math.abs(p.z-from.z)<.6; })||null;
  const outer=!routeCache; if(outer){ routeCache=new Map(); routeBlockers=blockerList(); }
  try{ return findRouteInner(from,to); } finally { routeExcept=undefined; if(outer){ routeCache=null; routeBlockers=null; } }
}
function findRouteInner(from,to){
  const sx=Math.round(from.x), sz=Math.round(from.z);
  let gx=Math.round(to.x), gz=Math.round(to.z);
  if(segmentClear(from,to)) return Math.hypot(to.x-from.x,to.z-from.z)<.05 ? [] : [to.clone()];
  if(!cellPassable(gx,gz)){
    // goal cell itself is blocked: aim for the nearest passable cell to it
    let best=null,bd=99;
    for(let dz=-2;dz<=2;dz++) for(let dx=-2;dx<=2;dx++){ const x=gx+dx,z=gz+dz; if(!cellPassable(x,z)) continue; const d=Math.hypot(dx,dz)+Math.hypot(x-sx,z-sz)*.01; if(d<bd){ bd=d; best=[x,z]; } }
    if(!best) return null; [gx,gz]=best; to=new BABYLON.Vector3(gx,0,gz);
  }
  // the open list: a binary heap on f (was sorted on every pop)
  const heap=[], push=n=>{ heap.push(n); let i=heap.length-1; while(i>0){ const p=(i-1)>>1; if(heap[p][3]<=n[3]) break; heap[i]=heap[p]; i=p; } heap[i]=n; };
  const pop=()=>{ const top=heap[0], last=heap.pop(); if(heap.length){ let i=0; const L=heap.length; for(;;){ let c=2*i+1; if(c>=L) break; if(c+1<L && heap[c+1][3]<heap[c][3]) c++; if(heap[c][3]>=last[3]) break; heap[i]=heap[c]; i=c; } heap[i]=last; } return top; };
  const key=(x,z)=>x+','+z, open={ get length(){ return heap.length; } }; push([sx,sz,0,0]); const came=new Map([[key(sx,sz),null]]), cost=new Map([[key(sx,sz),0]]);
  const N=[[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.414],[1,-1,1.414],[-1,1,1.414],[-1,-1,1.414]];
  let found=false, guard=0;
  while(open.length && guard++<Math.max(4000,WORLD.w*WORLD.h*4)){
    const [x,z,g0]=pop();
    if(g0>(cost.get(key(x,z))??1e9)) continue;   // a stale entry (a cheaper way was found since)
    if(x===gx && z===gz){ found=true; break; }
    for(const [dx,dz,c] of N){
      const nx=x+dx, nz=z+dz;
      if(Math.abs(nx)>WORLD.halfW+3 || Math.abs(nz)>WORLD.halfH+3 || !cellPassable(nx,nz) || bigBodyAt(nx,nz,routeExcept)) continue;
      if(dx && dz && (!cellPassable(x+dx,z) || !cellPassable(x,z+dz))) continue;
      const nc=cost.get(key(x,z))+c, k=key(nx,nz);
      if(nc<(cost.get(k)??1e9)){ cost.set(k,nc); came.set(k,key(x,z)); push([nx,nz,nc,nc+Math.hypot(gx-nx,gz-nz)]); }
    }
  }
  if(!found) return null;
  const cells=[]; for(let k=key(gx,gz); k; k=came.get(k)) cells.push(k.split(',').map(Number));
  cells.reverse();
  const pts=cells.slice(1).map(([x,z])=>new BABYLON.Vector3(x,0,z));
  // finish exactly on a reachable off-grid target (e.g. "stop beside the crate")
  const last=pts[pts.length-1]||new BABYLON.Vector3(sx,0,sz);
  if((Math.abs(to.x-last.x)>.01 || Math.abs(to.z-last.z)>.01) && segmentClear(last,to)) pts.push(to.clone());
  // string-pull: from each anchor jump to the farthest waypoint in clear sight
  const out=[]; let anchor=from.clone(), i=0;
  while(i<pts.length){
    let j=pts.length-1; while(j>i && !segmentClear(anchor,pts[j])) j--;
    out.push(pts[j]); anchor=pts[j]; i=j+1;
  }
  return out;
}
// Leg direction -> facing: drop a component smaller than ~22 degrees so a
// nearly straight leg doesn't face diagonally.
// the world's speed (modes.js setSpeed: a god's x2 / x4): a walk is that much shorter when it starts (so every
// timer reading turnMove.dur agrees), body clips (scene.animationTimeScale), turning, breathing and handovers run
// that much faster, and physics takes that many fixed steps a frame (scene._advancePhysicsEngineStep below)
function worldSpeed(){ const s=window.tablefolkModes?.speed; return s>0 ? s : 1; }
function legFacing(d){ const l=Math.hypot(d.x,d.z)||1, x=d.x/l, z=d.z/l; return new BABYLON.Vector3(Math.abs(x)>.38?Math.sign(x):0,0,Math.abs(z)>.38?Math.sign(z):0); }
function startTurnPath(g,waypoints,opt={}){
  const lp=g.logicalPos || new BABYLON.Vector3(g.root.position.x,0,g.root.position.z);
  const path=[new BABYLON.Vector3(lp.x,0,lp.z),...waypoints.map(p=>new BABYLON.Vector3(p.x,0,p.z))];
  if(walkHeld(g,path[path.length-1],opt)) return;
  const lens=[]; let total=0; for(let i=1;i<path.length;i++){ const l=BABYLON.Vector3.Distance(path[i-1],path[i]); lens.push(l); total+=l; }
  g.turnMove={start:path[0],end:path[path.length-1],path,lens,total,t:0,dur:Math.max(.48,total*.32)/worldSpeed(),engagedOk:engagedNow(g)};
  setCharacterFacing(g,legFacing(path[1].subtract(path[0])));
  g.collider?.physicsBody?.setMotionType?.(BABYLON.PhysicsMotionType.ANIMATED);
  zeroMeshMotion(g.collider);
}
// Position (and leg direction) a fraction k of the way along a path move.
function pathPoint(tm,k){
  let dist=k*tm.total;
  for(let i=0;i<tm.lens.length;i++){
    if(dist<=tm.lens[i] || i===tm.lens.length-1){ const t=tm.lens[i]?Math.min(1,dist/tm.lens[i]):1; return {p:BABYLON.Vector3.Lerp(tm.path[i],tm.path[i+1],t),dir:tm.path[i+1].subtract(tm.path[i])}; }
    dist-=tm.lens[i];
  }
  return {p:tm.end.clone(),dir:tm.end.subtract(tm.start)};
}
// Someone (a character or the player's avatar) standing on cell x,z, other than g.
function occupantAt(x,z,g){
  const bodies=[...state.characters.filter(c=>c!==g),...(state.playerAvatar && state.playerAvatar!==g ? [state.playerAvatar] : [])];
  return bodies.find(c=>{ const p=c.logicalPos||c.root.position; return Math.abs(p.x-x)<.6 && Math.abs(p.z-z)<.6; })||bigBodyAt(x,z,g)||null;
}
// a character (or the player) by name, for walk(name)
function whoByName(name,g){
  const n=String(name||'').toLowerCase().replace(/^(the|to)\s+/,'').trim(); if(!n) return null;
  const me=(document.getElementById('chatName')?.value||'').trim().toLowerCase();
  if(state.playerAvatar && (n==='player'||n==='you'||(me&&n===me))) return state.playerAvatar;
  return state.characters.find(c=>c!==g && !c.defeated && c.id.toLowerCase()===n)||null;
}
function walk(g,destination){
  // onto a bed or a seat (walk(bed), or to its very cell): lie or sit on it (uses.js) (not while the player talks with it)
  if(g!==state.playerAvatar && (window.tablefolkModes?.mayWalkTo?.(g,null) ?? true) && window.tablefolkUses?.walkOnto(g,destination)) return;
  const dirs={n:[0,0,-1],north:[0,0,-1],s:[0,0,1],south:[0,0,1],e:[-1,0,0],east:[-1,0,0],w:[1,0,0],west:[1,0,0],ne:[-1,0,-1],nw:[1,0,-1],se:[-1,0,1],sw:[1,0,1]};
  const lp=g.logicalPos||new BABYLON.Vector3(g.root.position.x,0,g.root.position.z);
  let d=null, travel=g.stepDistance||1.0, description=String(destination||''), targetObject=false;
  if(typeof destination==='string') d=new BABYLON.Vector3(...(dirs[destination]||dirs.n));
  else if(destination?.type==='label'){
    const key=String(destination.label||'').toLowerCase();
    const target=state.perceptionLabels?.get(key);
    // a place on a generated map (walk(tavern)): its free cell nearest the walker
    const place=(!target || target.isDisposed?.()) && window.tablefolkSenses?.placeTarget(destination.label,g);
    // someone by name (walk(pembrook), walk(player)): beside them
    const who=!place && (!target || target.isDisposed?.()) && whoByName(destination.label,g);
    if(place) destination={type:'coord',x:place.x,z:place.z,label:place.id};
    else if(who){ const q=who.logicalPos||who.root.position; destination={type:'coord',x:Math.round(q.x),z:Math.round(q.z),label:who===state.playerAvatar?'the player':who.id}; }
    else {
    // a thing by name (walk(bench), walk(the chest)): the nearest one in sight
    const thing=(!target || target.isDisposed?.()) && namedThing(g,destination.label);
    if(thing){ destination={type:'coord',x:Math.round(thing.x),z:Math.round(thing.z),label:'the '+thing.type.replace(/_/g,' '),object:true}; }
    else {
    if(!target || target.isDisposed?.()) return fail(g,`can't see map label ${destination.label}`);
    const p=target.getAbsolutePosition?.()||target.position;
    destination={type:'coord',x:Math.round(p.x),z:Math.round(p.z),label:destination.label,object:true};
    }
    }
    description=destination.label;
  }
  if(destination?.type==='coord'){
    let tx=clamp(Math.round(destination.x),-WORLD.halfW-2,WORLD.halfW+2), tz=clamp(Math.round(destination.z),-WORLD.halfH-2,WORLD.halfH+2);
    // Someone already stands there: stop on the free cell beside them that's
    // nearest to us, instead of walking into them.
    const occ=!destination.object && occupantAt(tx,tz,g);
    if(occ){
      const free=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]].map(([ox,oz])=>[tx+ox,tz+oz])
        .filter(([x,z])=>(Math.abs(x-lp.x)<.1 && Math.abs(z-lp.z)<.1) || (cellPassable(x,z) && !occupantAt(x,z,g)))
        .sort((a,b)=>Math.hypot(a[0]-lp.x,a[1]-lp.z)-Math.hypot(b[0]-lp.x,b[1]-lp.z))[0];
      if(free){ [tx,tz]=free; description=`beside ${occ.isPlayer?'the player':occ.id}`; }
    }
    // A thing stands there (walk(-3,-2) to the chest): the free square beside
    // it nearest to us ("can't walk toward (-3,-2)" before)
    else if(!destination.object && !cellPassable(tx,tz) && (Math.abs(tx-lp.x)>.1 || Math.abs(tz-lp.z)>.1)){
      const thing=getObjects().find(o=>Math.round(o.x)===tx&&Math.round(o.z)===tz&&!['tile','light'].includes(o.type));
      const free=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]].map(([ox,oz])=>[tx+ox,tz+oz])
        .filter(([x,z])=>(Math.abs(x-lp.x)<.1 && Math.abs(z-lp.z)<.1) || (cellPassable(x,z) && !occupantAt(x,z,g)))
        .sort((a,b)=>Math.hypot(a[0]-lp.x,a[1]-lp.z)-Math.hypot(b[0]-lp.x,b[1]-lp.z))[0];
      if(free){ [tx,tz]=free; description=`beside the ${thing?thing.type.replace(/_/g,' '):'wall'}`; destination={...destination,label:description}; }
    }
    const dx=tx-lp.x, dz=tz-lp.z;
    const distance=Math.hypot(dx,dz);
    targetObject=!!destination.object;
    // description was String(destination) from a bare coord object, which
    // stringifies to '[object Object]'. Only the label branch above sets a real
    // name, so fall back to the coordinates rather than leaking that into
    // speech and into the LLM history the model imitates next turn.
    if(!description || description==='[object Object]') description=`${tx},${tz}`;
    if(occ && description.startsWith('beside')) destination={...destination,label:description};
    if(distance<.1 || (targetObject && distance<=1.05)) return say(g,`arrived at ${description}`);
    d=new BABYLON.Vector3(dx/distance,0,dz/distance);
    // Stop beside a labeled object; coordinates themselves are exact destinations.
    travel=Math.max(0,distance-(targetObject?1:0));
    description=destination.label||`(${tx},${tz})`;
  }
  if(!d) return fail(g,'walk needs an absolute coordinate or visible map label');
  // Walk around walls/water/props instead of stopping at the first one, as
  // long as the destination is on the island (walking off it still falls).
  // Single-step direction walks stay straight. state.pathfinding=false
  // (scenario "pathfinding": false) keeps straight-line walking everywhere.
  if(state.pathfinding!==false && typeof destination==='object' && travel>.05){
    const target=new BABYLON.Vector3(lp.x+d.x*travel,0,lp.z+d.z*travel);
    if(hasGroundAt(target.x,target.z)){
      const route=findRoute(lp,target);
      if(route && route.length){
        if(!(window.tablefolkModes?.mayWalkTo?.(g,route[route.length-1]) ?? true) && g!==state.playerAvatar) return stayEngaged(g);
        startTurnPath(g,route); g.anim='walk'; playRig(g,'walk',true);
        log(g.id+' walks toward '+description+' ('+route.length+' leg'+(route.length>1?'s':'')+')');
        setTimeout(()=>{ if(g.anim==='walk'){ g.anim='idle'; playRig(g,'idle',true); } },g.turnMove.dur*1000+80);
        return;
      }
      if(route===null){ fail(g,`can't find a way to ${description}`); return; }
    }
  }
  // Sweep the straight segment in small increments. Stop before the first
  // obstacle rather than passing through it during a long interpolation.
  const requested=travel;
  const sample=.25;
  let safeTravel=0;
  for(let along=sample; along<=requested+.0001; along+=sample){
    const probe=Math.min(along,requested);
    if(isBlocked(lp.x+d.x*probe,lp.z+d.z*probe)) break;
    safeTravel=probe;
  }
  if(requested>0 && safeTravel<requested && requested-safeTravel<sample) safeTravel=requested;
  if(safeTravel<.05){
    fail(g,`can't walk toward ${description}, something is in the way`);
    log(g.id+' blocked walking toward '+description);
    return;
  }
  if(g!==state.playerAvatar && !(window.tablefolkModes?.mayWalkTo?.(g,{x:lp.x+d.x*safeTravel,z:lp.z+d.z*safeTravel}) ?? true)) return stayEngaged(g);
  startTurnMove(g,d,safeTravel); g.anim='walk'; playRig(g,'walk',true);
  log(g.id+' walks '+safeTravel.toFixed(1)+' tiles toward '+description+(safeTravel+0.01<requested?' and stops before an obstacle':''));
  setTimeout(()=>{ if(g.anim==='walk'){ g.anim='idle'; playRig(g,'idle',true); } },g.turnMove.dur*1000+80);
}
// a walk refused while the player talks with it (modes.js mayWalkTo): its turn's result says why
function stayEngaged(g){ return quietFail(g,'stays here: '+((document.getElementById('chatName')?.value||'').trim()||'the player')+' is talking with you (walk only if they ask you to go somewhere)'); }
function look(g){ if(g.rigged && !g.emote && !g.pose){ g.emote='look'; g.emoteTime=0; } if(window.tablefolkSenses) return window.tablefolkSenses.look(g); const t=nearestTarget(g,6); if(!t) return say(g,pickRandom(['I see many legal surfaces','nothing but vibes and grass','the horizon looks back at me','empty space, legally distinct'])); const m=meta(t); const desc=m?.state==='intact'?'looking normal-ish':m?.state==='cracked'?'definitely cracked':m?.state==='burned'?'crispy':m?.state==='broken'?'gone, actually':'suspicious'; say(g,pickRandom([`that ${m?.type||t.name} is ${desc}`,`the ${m?.type||t.name} seems ${desc}`,`checking: ${m?.type||t.name}, status ${desc}`])); }
function touch(g,targetId=''){ 
  let t=null;
  if(targetId){
    // Check perception labels first (e.g. O1, L1, etc.)
    const labelKey = targetId.toLowerCase().trim();
    if(state.perceptionLabels && state.perceptionLabels.has(labelKey)){
      const labeled = state.perceptionLabels.get(labelKey);
      if(labeled && !labeled.isDisposed?.()) t = labeled;
    }
    if(!t){
      // Fuzzy match: check type, name, and partial words
      const p=g.root.position;
      let best=null,bd=6;
      const target = labelKey;
      const targetWords = target.split(/[\s_]+/).filter(Boolean);
      for(const m of state.props.concat(state.blocks)){
        if(!m||m.isDisposed?.()) continue;
        const mm=meta(m); if(!mm) continue;
        const d=BABYLON.Vector3.Distance(p,m.position);
        if(d>bd) continue;
        const type = (mm.type||'').toLowerCase();
        const name = (m.name||'').toLowerCase();
        const typeMatch = type === target || type.includes(target) || target.includes(type);
        const nameMatch = name.includes(target) || target.includes(name);
        const wordMatch = targetWords.some(w => (w.length > 1 && (type.includes(w) || name.includes(w) || w.includes(type))));
        if((typeMatch || nameMatch || wordMatch) && d<bd){ bd=d; best=m; }
      }
      t=best;
    }
    if(!t) return fail(g,'cannot find a '+targetId+' to touch');
  } else {
    t=nearestTarget(g);
  }
  if(!t) return say(g,'touching the air respectfully');
  const p=g.logicalPos||g.root.position, tp=t.getAbsolutePosition?.()||t.position;
  if(tp) setCharacterFacing(g,new BABYLON.Vector3(tp.x-p.x,0,tp.z-p.z));
  playRig(g,'reach',false);
  const m=meta(t); 
  if(m?.soft){ impulse(t,g.root.position,1.7,.45); say(g,'boing verified'); } 
  else { damage(t,.35,'touch'); say(g,'texture report: probably real'); } 
}
function push(g,sign=1){ const t=nearestTarget(g); if(!t) return fail(g,'nothing to push here'); const from=sign>0?g.root.position:t.position.add(g.root.position.subtract(t.position).scale(2)); impulse(t,from,sign>0?4.8:2.2,.18); const m=meta(t); if(m?.type==='barrel') { m.state='rolling'; emitBadge(t,'roll'); } if(m?.type==='mushroom') emitBadge(t,'boing'); damage(t,.25,'push'); g.anim='push'; playRig(g,'push',false); say(g,`${g.id} ${sign>0?'pushes':'pulls'} the ${(m?.type||'thing').replace(/_/g,' ')}`); setTimeout(()=>{ g.anim='idle'; playRig(g,'idle',true); },540); }
// The nearest thing called `name` ("note", "the barrel", "pie recipe") that g
// can see within `radius`; null if none.
function namedThing(g,name,radius=10){
  const want=String(name||'').toLowerCase().replace(/^(the|a|an|that|this)\s+/,'').trim().replace(/\s+/g,'_'); if(!want) return null;
  const p=g.logicalPos||g.root.position, vis=window.tablefolkDark?.sightFor?.(g);
  let best=null, bd=Infinity;
  for(const o of getObjects()){
    if(['tile','light','hole','wall','door'].includes(o.type)) continue;
    const label=String(o.opts?.name||'').toLowerCase().replace(/\s+/g,'_');
    if(!(o.type===want || o.type.includes(want) || want.includes(o.type) || (label && (label.includes(want)||want.includes(label))))) continue;
    if(vis && !vis.has(Math.round(o.x)+','+Math.round(o.z))) continue;
    const d=Math.hypot(o.x-p.x,o.z-p.z); if(d<=radius && d<bd){ bd=d; best=o; }
  }
  return best?{...best,d:bd}:null;
}
// carry(note): the one named; when it is a few steps away, walk over and
// pick it up on arrival (small models name things they can see, not reach)
function carry(g,name=''){
  if(name && !/^(it|that|this|something|object|item)$/i.test(name)){
    const o=namedThing(g,name);
    if(!o) return fail(g,`there is no ${name} in sight to carry`,false);
    if(o.d>1.8){
      walk(g,{type:'coord',x:Math.round(o.x),z:Math.round(o.z),label:'the '+o.type.replace(/_/g,' ')});
      const dur=(g.turnMove?.dur||1)*1000+150;
      setTimeout(()=>{ const q=g.logicalPos||g.root.position; if(!o.mesh.isDisposed?.() && Math.hypot(o.x-q.x,o.z-q.z)<=1.9) carryMesh(g,o.mesh); },dur);
      return;
    }
    return carryMesh(g,o.mesh);
  }
  return carryMesh(g,nearestTarget(g,1.8));
}
// Furniture (benches, tables, chairs, beds) and stores with something in them stay put
// for characters unless a job step asks for it (g._carryOk): "pip picks up the bench".
const FURNITURE=/^(bench|table|long_table|round_table|chair|wooden_chair|stool|bed|double_bed|sofa|armchair|throne|bar_counter|counter|shelf|shelves|wardrobe|dresser|desk|cabinet|bookcase|bookshelf|cupboard|pew|altar)(_classic)?$/;
function carryMesh(g,t){ if(!t) return fail(g,'nothing you can carry is right next to you'); const m=meta(t);
  if(m && g!==state.playerAvatar && !g._carryOk){ const k=window.tablefolkUses?.kindOf?.(m.type), c=(k==='store'||k==='chest')?window.tablefolkUses?.contents?.(t):null;
    if(FURNITURE.test(m.type)||k==='seat'||k==='bed') return fail(g,`carry FAILED: the ${m.type.replace(/_/g,' ')} is furniture: it stays where it is (sit on it with use(${m.type}))`);
    if(c && ((c.items||[]).some(i=>(i.qty??1)>0)||c.gold>0)) return fail(g,`carry FAILED: the ${m.type.replace(/_/g,' ')} is full of stock: take(item, ${m.type}) takes one thing out`); } if(!m || ['wall','door','picture','bakery','crystal','house','fantasy_house','stable','windmill','bell_tower','watch_tower','well','chest','iron_chest','bed','double_bed','bookcase','bookshelf','cabinet','anvil','cauldron','crystal_ball','scrying_pool','rune_circle','market_stand','market_stalls','cart','statue','tent'].includes(m.type)) return fail(g,`the ${(m?.type||'thing').replace(/_/g,' ')} is far too heavy to carry`); if(state.held.get(g.id)) drop(g,false); state.held.set(g.id,t); playRig(g,'carry',true); t.physicsBody?.setMotionType(BABYLON.PhysicsMotionType.ANIMATED); beginCarry(g,t); if(m.type==='note'){ const txt=(m.noteText||noteTextFromHtml(m.noteHtml||''))||'blank'; say(g,`${g.id} picks up the note. It says: `+txt); } else { say(g,`${g.id} picks up the ${m.type.replace(/_/g,' ')}`); } }
// Where a gently dropped item should go: in front of the carrier, or beside
// it if something is already there (characters stop right next to whatever
// they walked to, so "in front" is often inside that object). If every spot
// is taken, it is set down on top of the thing in front.
function dropSpot(g,h){
  const c=h._carry||{}, r=c.r??.3, halfH=c.halfH??.3, centerDy=c.centerDy??0, top=state.terrainTopY??0;
  const fwd=new BABYLON.Vector3(g.dir.x,0,g.dir.z).normalize(), right=BABYLON.Vector3.Cross(BABYLON.Vector3.Up(),fwd);
  const boxes=[];
  for(const m of state.props.concat(state.blocks)){
    if(!m || m===h || m.isDisposed?.() || [...state.held.values()].includes(m)) continue;
    const mm=meta(m); if(!mm || ['tile','hole'].includes(mm.type)) continue;
    const b=m.getHierarchyBoundingVectors(true,solidPart); boxes.push(b);
  }
  for(const o of state.characters) if(o.collider && o!==g){ o.collider.computeWorldMatrix(true); const bi=o.collider.getBoundingInfo().boundingBox; boxes.push({min:bi.minimumWorld,max:bi.maximumWorld}); }
  const hits=p=>boxes.filter(b=>p.x+r>b.min.x && p.x-r<b.max.x && p.z+r>b.min.z && p.z-r<b.max.z);
  const base=g.root.position;
  const offsets=[fwd.scale(.95), fwd.scale(.95).add(right.scale(.75)), fwd.scale(.95).subtract(right.scale(.75)), right.scale(.95), right.scale(-.95), fwd.scale(-.95)];
  for(const o of offsets){
    const p=base.add(o);
    if(!hits(p).length) return new BABYLON.Vector3(p.x,top+halfH-centerDy+.03,p.z);
  }
  const p=base.add(offsets[0]);
  const stackTop=Math.max(top,...hits(p).map(b=>b.max.y));
  return new BABYLON.Vector3(p.x,stackTop+halfH-centerDy+.03,p.z);
}
function drop(g,thrown=false){ const h=state.held.get(g.id); if(!h) return fail(g,`${g.id} is not carrying anything`); state.held.delete(g.id); const dropAt=thrown ? null : dropSpot(g,h); endCarry(h,thrown ? h.position.clone() : dropAt, !thrown); if(thrown) h.physicsBody?.applyImpulse(g.dir.add(new BABYLON.Vector3(0,.28,0)).scale(4.4),h.position); playRig(g,thrown?'throw':'idle',false); say(g,`${g.id} ${thrown?'throws':'puts down'} the ${(meta(h)?.type||'thing').replace(/_/g,' ')}`); setTimeout(()=>playRig(g,'idle',true),650); }
// dig(north) / dig(wall to the east): turn that way first
function dig(g,where=''){ const w=String(where||'').toLowerCase().match(/\b(north|south|east|west|n|s|e|w)\b/); if(w){ const d=FACING_DIRS[w[1][0]]; if(d) setCharacterFacing(g,new BABYLON.Vector3(...d)); } playRig(g,'dig',false); setTimeout(()=>playRig(g,'idle',true),900); const t=nearestTarget(g,1.8); if(t && state.blocks.includes(t)){ damage(t,99,'dig'); say(g,`${g.id} digs through the ${meta(t)?.type||'wall'}`); } else { const p=g.root.position.add(g.dir.scale(1.0)); const hole=BABYLON.MeshBuilder.CreateCylinder('tiny_hole',{diameter:.55,height:.035,tessellation:12},state.scene); hole.position.set(Math.round(p.x),(state.terrainTopY??0)+.015,Math.round(p.z)); hole.material=state.materials.hole; tag(hole,'hole',{interactive:false}); state.props.push(hole); say(g,`${g.id} digs a hole in the floor`); } }
function repair(g){ playRig(g,'repair',false); setTimeout(()=>playRig(g,'idle',true),900); const t=nearestTarget(g,2.5); if(!t) return fail(g,'nothing to repair here'); const m=meta(t); if(!m) return; m.health=Math.max(m.health,2); if(m.state==='cracked'||m.state==='burned'){ m.state='intact'; if(m.material==='wood') t.material=state.materials.wood; else if(m.material==='stone') t.material=state.materials.stone; else t.material=state.materials.canvas; emitBadge(t,'fixed'); say(g,`${g.id} repairs the ${m.type}`); } else fail(g,`the ${m.type} does not need repairing`); }

function note(g,html='<p>empty note</p>'){
  if(!html || !String(html).trim()) html='<p>empty note</p>';
  // facing a wall: pinned to it, on this square's side; else laid ahead
  const lp=g.logicalPos||g.root.position, gx=Math.round(lp.x), gz=Math.round(lp.z), dx=Math.round(g.dir.x), dz=Math.round(g.dir.z);
  const wallAhead=(dx||dz) && state.blocks.some(b=>meta(b)?.type==='wall' && Math.round(b.position.x)===gx+dx && Math.round(b.position.z)===gz+dz);
  let n;
  if(wallAhead) n=makeNote(state.scene,gx,gz,html,{wall:Math.abs(dx)>Math.abs(dz)?(dx<0?'e':'w'):(dz<0?'n':'s')});
  else { const p=g.root.position.add(g.dir.scale(1.4)); n=makeNote(state.scene,clamp(Math.round(p.x),-14,14),clamp(Math.round(p.z),-14,14),html); }
  state.target=n; say(g,wallAhead?`${g.id} pins a note to the wall`:`${g.id} writes a note and puts it down`); updatePerceptionUI(); saveWorldState(); return n;
}
function face(g,dir){ const dirs={n:[0,0,-1],north:[0,0,-1],s:[0,0,1],south:[0,0,1],e:[-1,0,0],east:[-1,0,0],w:[1,0,0],west:[1,0,0]}; const v=dirs[String(dir||'n').toLowerCase()]||dirs.n; setCharacterFacing(g,new BABYLON.Vector3(v[0],v[1],v[2])); say(g,'facing '+String(dir||'n')); }
function build(g,thing='wall',at=null){
  let x,z;
  if(at?.type==='label'){ const t=state.perceptionLabels?.get(String(at.label||'').toLowerCase()); if(!t||t.isDisposed?.()) return fail(g,'cannot build at unknown label '+at.label); const tp=t.getAbsolutePosition?.()||t.position; x=clamp(Math.round(tp.x),-15,15); z=clamp(Math.round(tp.z),-15,15); }
  else if(at?.type==='coord'){ x=clamp(Math.round(at.x),-15,15); z=clamp(Math.round(at.z),-15,15); }
  else { const p=g.root.position.add(g.dir.scale(1.25)); x=clamp(Math.round(p.x),-15,15); z=clamp(Math.round(p.z),-15,15); }
  // keep the builder out of its own construction
  const lp=g.logicalPos||g.root.position;
  if(Math.hypot(lp.x-x,lp.z-z)<.6){ const p=g.root.position.add(g.dir.scale(1.25)); x=clamp(Math.round(p.x),-15,15); z=clamp(Math.round(p.z),-15,15); }
  // never on top of something (a crate built onto the chest hid it) or someone
  const taken=(cx,cz)=>!hasGroundAt(cx,cz) || isBlocked(cx,cz) || occupantAt(cx,cz,null) || (Math.abs(cx-lp.x)<.5&&Math.abs(cz-lp.z)<.5) || getObjects().some(o=>Math.round(o.x)===cx&&Math.round(o.z)===cz&&!['tile','light','hole','flowers','grass_tuft'].includes(o.type));
  if(taken(x,z)){
    const near=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]].map(([dx,dz])=>[x+dx,z+dz]).filter(([cx,cz])=>!taken(cx,cz)).sort((a,b)=>Math.hypot(a[0]-lp.x,a[1]-lp.z)-Math.hypot(b[0]-lp.x,b[1]-lp.z));
    if(!near.length) return fail(g,'no room to build there',false);
    [x,z]=near[0];
  }
  setCharacterFacing(g,new BABYLON.Vector3(Math.sign(x-lp.x),0,Math.sign(z-lp.z)));
  if(thing==='crate') makeCrate(state.scene,x,z); else if(thing==='door') makeDoor(state.scene,x,z,{}); else makeBlock(state.scene,x,z,false);
  say(g,'built '+thing+' at ('+x+','+z+')'); updatePerceptionUI(); saveWorldState();
}
function panic(g){ g.anim='panic'; playRig(g,'panic',true); say(g,`${g.id} panics and runs in circles`); if(!isTurnMode()){ for(let i=0;i<5;i++) setTimeout(()=>{ const v=new BABYLON.Vector3(Math.random()-.5,0,Math.random()-.5).normalize(); g.collider.physicsBody?.applyImpulse(v.scale(1.15),g.collider.position); },i*160); } else emitBadge(g,'panic'); setTimeout(()=>{ g.anim='idle'; playRig(g,'idle',true); zeroMeshMotion(g.collider); },1050); }
function emote(g,name,loop=false){
  const valid=['dance','laugh','sit','wave','clap','cheer','sleep','bow','read','reach','look'];
  name=String(name||'dance').toLowerCase().replace(/^["']|["']$/g,'').trim();
  // a body's own emotes (a pack's or package's "emotes": howl, bow...): its clip, once or looping (bodies.js)
  if(window.tablefolkBodies?.emote(g,name,loop)) return;
  // sit / sleep beside a seat or bed: on it (uses.js)
  if(window.tablefolkUses?.emoteUse(g,/sleep|nap|bed|lie|tired|yawn|doze|exhaust/.test(name)?'sleep':/sit|seat|bench|chair|rest/.test(name)?'sit':name)) return;
  // Models invent emotes (frown, smile, nod, gossip): the nearest real one,
  // else just the word over its head (unknown ones used to make it dance).
  const NEAR={smile:'laugh',grin:'laugh',giggle:'laugh',chuckle:'laugh',happy:'cheer',celebrate:'cheer',nod:'bow',greet:'wave',hello:'wave',bye:'wave',applaud:'clap',rest:'sit',yawn:'sleep',tired:'sleep',curtsy:'bow',inspect:'read',examine:'read',browse:'read',study:'read',scan:'read',point:'reach',touch:'reach',poke:'reach',glance:'look',peer:'look',gaze:'look'};
  if(!valid.includes(name)) name=NEAR[name]||name;
  // "frown" -> "(grub frowns)"; longer words as they are ("(grub: deep in thought)")
  if(!valid.includes(name)){ const v=/^[a-z]+$/.test(name)?(/(s|sh|ch|x)$/.test(name)?(/s$/.test(name)?name:name+'es'):name+'s'):null; emitBadge(g,name); log(g.id+' '+(v||name)); const nm=window.tablefolkNameOf?.(g.id)||g.id.replace(/_/g,' '); return say(g,v?`(${nm} ${v})`:`(${nm}: ${name})`,false); }
  log(g.id+' emotes: '+name);
  emitBadge(g,name);
  if(g._emoteTimeout) clearTimeout(g._emoteTimeout);
  // Prefer a real rig clip when the rig has one; otherwise drive bones directly.
  playRig(g,name,true);
  const gotClip = g._lastRigAnimName && !/^Idle_/.test(g._lastRigAnimName);
  if(gotClip){
    g.anim=name;
    g.emote=null;
    const durMs={dance:3200,laugh:2200,sit:4000,wave:1800,clap:2200,cheer:2600,sleep:5000,bow:1800}[name]||2600;
    g._emoteTimeout=setTimeout(()=>{ if(g.anim===name){ g.anim='idle'; playRig(g,'idle',true); } },durMs);
    console.log('[emote]', g.id, name, '-> rig clip', g._lastRigAnimName);
  } else {
    g.anim=name; g.emote=name; g.emoteTime=0;
    // Stop any looping rig clip (e.g. idle) so it cannot overwrite our bone writes
    if(g.activeRigAnim){ try{ g.activeRigAnim.stop(); }catch{} g.activeRigAnim=null; }
    g.rigMode='procedural_'+name;
    // Reset every bone to its captured rest pose so rig-clip leftovers (e.g.
    // a hand gesture from idle) don't linger into the procedural emote.
    const _b=findBones(g); for(const key of Object.keys(_b)) restoreBone(_b[key]);
    console.log('[emote]', g.id, name, '-> procedural bone drive (no rig clip on this character)');
  }
}
// the same goal again (small models re-set it every turn) is a wasted turn:
// it is told so, and nothing changes
function setGoal(g,text){ const cfg=getBrainConfig(g.id); text=String(text||'').replace(/^["']|["']$/g,'').trim(); if(text && String(cfg.goal||'').toLowerCase()===text.toLowerCase()) return fail(g,`that is already your goal: now do something toward it`,false); cfg.goal=text||''; setBrainConfig(g.id,cfg); say(g,text?`goal set: ${text}`:'goal cleared'); updatePerceptionUI(); }
// ---- inventories (shop) ----
// A character's inventory lives in its brain config (so it is saved with the
// world, in character snapshots and in recordings): {gold, items:[{name,
// qty}]}. It is not a shop: there are no prices here (put those in the
// character's prompt) and it is not in the per-turn prompt either; the
// character looks with inventory(). The player (the corner-chat person) has
// state.player {gold, items}.
function charInventory(g){
  const cfg=getBrainConfig(g.id);
  if(!cfg.inventory) cfg.inventory={gold:0,items:[]};
  cfg.inventory.items ||= [];
  // scenarios write items as plain names too ("items": ["answer scroll"])
  if(cfg.inventory.items.some(i=>typeof i==='string'||!i?.name)) cfg.inventory.items=cfg.inventory.items.filter(i=>i!=null&&(typeof i==='string'||i.name)).map(i=>typeof i==='string'?{name:i,qty:1}:{...i,name:String(i.name)});
  return cfg.inventory;
}
function playerName(){ return document.getElementById('chatName')?.value.trim() || 'Traveller'; }
// Text form used by the character setup box: one item per line, with an
// optional count: "healing potion, 3" (or "healing potion x3").
function parseInventoryItems(text){
  return String(text||'').split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{
    const m=l.match(/^(.*?)(?:\s*[,x×]\s*(\d+))?\s*$/i);
    const qty=m[2]!=null ? parseInt(m[2],10) : 1;
    return { name:m[1].trim(), qty };
  }).filter(i=>i.name);
}
function formatInventoryItems(items){ return (items||[]).map(i=>(i.qty??1)===1 ? i.name : `${i.name}, ${i.qty}`).join('\n'); }
// An item by name: exact, then one name inside the other, then the same with
// punctuation, apostrophes and leading articles left out ("King of Elflands
// Daughter"), then a book (books.js) by "the book" / "your book" (when it is the
// only one), its author, or most of its title's words (2026-12-06: give(the book)
// failed on "The King of Elfland's Daughter").
const ARTICLES=/^(?:(?:the|a|an|my|your|his|her|their|our|this|that|its)\s+)+/;
const normItem=s=>String(s||'').toLowerCase().replace(/['‘’ʼ`"“”]/g,'').replace(/[^a-z0-9]+/g,' ').trim().replace(ARTICLES,'');
function findItem(items,name){
  const n=String(name||'').trim().toLowerCase(); if(!n || !items) return null;
  const nm=i=>String((typeof i==='string'?i:i?.name)||'').toLowerCase();
  const hit=items.find(i=>nm(i)===n) || items.find(i=>nm(i) && (nm(i).includes(n) || n.includes(nm(i))));
  if(hit) return hit;
  const q=normItem(n), pad=s=>' '+s+' '; if(!q) return null;
  const live=items.filter(i=>normItem(nm(i)));
  const close=live.find(i=>normItem(nm(i))===q) || live.find(i=>{ const t=normItem(nm(i)); return (q.length>=3 && pad(t).includes(pad(q))) || pad(q).includes(pad(t)); });
  if(close) return close;
  const B=window.tablefolkBooks, books=B ? live.map(i=>({i,b:B.byName(nm(i))})).filter(x=>x.b) : [];
  if(!books.length) return null;
  const q2=q.replace(/\b(?:books?|tomes?|volumes?|copy|back|again|please|now)\b/g,' ').replace(/\s+/g,' ').trim().replace(ARTICLES,'').replace(/^(?:of|by)\s+|\s+(?:of|by)$/g,'').trim();
  if(!q2) return books.length===1 ? books[0].i : null;
  const STOP=new Set(['the','a','an','of','by','and','in','on','to','for','with']);
  const qw=q2.split(' ').filter(w=>w.length>1 && !STOP.has(w)); if(!qw.length) return null;
  let best=null, bestScore=0;
  for(const x of books){
    const words=new Set(normItem(x.b.title+' '+(x.b.author||'')+' '+x.b.id.replace(/_/g,' ')).split(' '));
    const score=qw.filter(w=>words.has(w) || words.has(w.replace(/s$/,''))).length/qw.length;
    if(score>bestScore){ best=x.i; bestScore=score; }
  }
  return bestScore>=.6 ? best : null;
}
function addItem(items,name){
  const have=items.find(i=>i.name.toLowerCase()===name.toLowerCase());
  if(have) have.qty=(have.qty||0)+1; else items.push({name,qty:1});
}
function describeInventory(inv){
  const items=(inv.items||[]).filter(i=>(i.qty??1)>0);
  return `${inv.gold||0} gold` + (items.length ? '; ' + items.map(i=>`${i.name}${(i.qty??1)>1?` x${i.qty}`:''}`).join(', ') : '; no items');
}
// inventory(): the character checks what it is carrying. The answer lands in
// its history like any other action result.
function inventory(g){ return say(g,`${g.id} has ${describeInventory(charInventory(g))}`); }
function inventoryChanged(){
  try{ window.tablefolk?.onInventoryChanged?.(); }catch{}
  renderPlayerInventory(); updatePerceptionUI(); saveWorldState();
}
function renderPlayerInventory(){
  try{ window.tablefolkPlay?.render(); }catch{}
  const gold=document.getElementById('playerGold'); if(gold && document.activeElement!==gold) gold.value=state.player.gold;
  const items=document.getElementById('playerItems');
  if(items){ const list=(state.player.items||[]).filter(i=>(i.qty??1)>0); items.textContent=list.length ? 'you have: '+list.map(i=>i.name+((i.qty??1)>1?' x'+i.qty:'')).join(', ') : ''; }
}
// sell(item, price): the character sells one of an item it has to the player
// at the agreed price. Checks the character has it and the player can pay,
// then moves the gold and the item in one step.
// sell(item, price) or sell(item, price, name): to the one named, else to
// the person it is talking with (a character it spoke to or that spoke to it
// lately), else the player.
function parseSellArgs(arg){
  arg=String(arg||'').trim();
  const m=arg.match(/^(.*?)[,\s]+(?:for\s+)?["']?(\d+)\s*(?:gold|g|coins?)?\s*["']?\s*(?:,\s*(?:to\s+)?["']?([A-Za-z][\w -]{0,30}?)["']?)?\s*$/i);
  const unq=v=>String(v||'').trim().replace(/^["']|["']$/g,'').trim();
  return m ? {kind:'sell',item:unq(m[1]).replace(/[,\s]+$/,''),price:Number(m[2]),to:m[3]?unq(m[3]):''} : {kind:'sell',item:unq(arg),price:null};
}
// whom it is dealing with: the one named, else the one it is talking with
function tradePartner(g,to=''){
  const isP=n=>['you','player','the player',playerName().toLowerCase()].includes(String(n).toLowerCase());
  if(to) return isP(to) ? 'player' : (state.characters.find(c=>c!==g && !c.defeated && c.id.toLowerCase()===String(to).toLowerCase()) || null);
  const now=performance.now(), near=c=>c && c.root && Math.hypot(c.root.position.x-g.root.position.x,c.root.position.z-g.root.position.z)<=(state.earshot||6);
  const spoke=g._spoke && now-g._spoke.at<30000 && g._spoke.to, heard=g._heard && now-g._heard.at<30000 && g._heard.who;
  const pick=spoke && spoke!=='player' ? state.characters.find(c=>c.id===spoke) : heard && heard!==state.playerAvatar ? heard : null;
  // the player spoke last or is who it talks to: the usual sale to the player
  if(spoke==='player' || heard===state.playerAvatar || (window.tablefolkMind?.mindOf(g)?.pf?.last??-99) >= (window.tablefolkMind?.mindOf(g)?.turn??0)-1) return 'player';
  return pick && near(pick) && !pick.defeated ? pick : 'player';
}
// A character buying from another: by code. It buys when it has the gold
// and wants the thing (hungry and it is food, it asked for it lately, or it
// is on its goal); otherwise it says no in a short line. Both remember it.
function sellToCharacter(g,b,stock,price){
  const inv=charInventory(g), binv=charInventory(b), name=stock.name, m=window.tablefolkMind?.mindOf(b);
  const a=bodyPos(g), q=bodyPos(b), d=Math.hypot(a.x-q.x,a.z-q.z);
  if(d>(state.earshot||6)) return fail(g,`sale failed: ${b.id} is too far away; walk over to them first`);
  if(window.tablefolkMind?.refuses(g,b.id)) return fail(g,`sale refused: you will not deal with ${b.id} until they apologise`);
  const low=window.tablefolkTrade?.floor(g,name);
  if(low!=null && price<low) return fail(g,`sale refused: you never sell ${name} for less than ${low} gold`);
  const words=t=>String(t||'').toLowerCase().match(/[a-z]{3,}/g)||[], key=words(name).filter(w=>!['the','and'].includes(w));
  const asked=(b._lines||[]).slice(-4).some(l=>key.some(w=>String(l.text).toLowerCase().includes(w.replace(/s$/,''))));
  const food=!!window.tablefolkMind?.isFood(name), hungry=(m?.hunger||0)>=.55 || (b._lines||[]).slice(-3).some(l=>Date.now()-l.at<90000 && /\b(hungry|starving|starved|eat|food|bite)\b/i.test(l.text));
  const onGoal=key.some(w=>String(getBrainConfig(b.id).goal||'').toLowerCase().includes(w.replace(/s$/,''))) || !!(b._wants && b._wants.until>performance.now() && key.some(w=>String(b._wants.item).toLowerCase().includes(w.replace(/s$/,''))));   // jobs.js: on its way to buy it
  const say2=t=>{ try{ say(b,t,true); }catch{} };
  if(window.tablefolkMind?.refuses(b,g.id)){ say2(`Not from you, ${g.id}.`); return fail(g,`sale failed: ${b.id} will not buy from you`); }
  if((+binv.gold||0)<price){ say2(price>0?`I can't afford ${price} gold for that.`:'No thanks.'); return fail(g,`sale failed: ${b.id} has only ${+binv.gold||0} gold, ${name} costs ${price}`); }
  if(!((food && hungry) || asked || onGoal)){ say2(`No thanks, I don't need ${/s$/.test(name)?'':'a '}${name}.`); return fail(g,`sale failed: ${b.id} does not want ${name}`); }
  if(d>GIVE_RANGE){ try{ walk(g,{type:'coord',x:Math.round(q.x),z:Math.round(q.z)}); }catch{} }
  binv.gold=(+binv.gold||0)-price; inv.gold=(+inv.gold||0)+price;
  stock.qty=(stock.qty??1)-1; if(stock.qty<=0) inv.items=inv.items.filter(i=>i!==stock);
  if(stock.text!=null) binv.items.push({name,qty:1,text:stock.text}); else addItem(binv.items,name);
  setBrainConfig(g.id,{inventory:inv}); setBrainConfig(b.id,{inventory:binv});
  emitBadge(g,`+${price} gold`); startHandover(g,b,name);
  window.tablefolkMind?.event(g,'sold',{item:name,price,buyer:b.id});
  window.tablefolkMind?.addMemory(b,`You bought ${name} from ${g.id} for ${price} gold.`,2);
  window.tablefolkMind?.opinion(b,g.id,.1,`sold you ${name}`);
  try{ inventoryChanged(); }catch{}
  return say(g,`${g.id} sells ${b.id} ${name} for ${price} gold (${b.id} has ${binv.gold} gold left)`);
}
function sell(g,item,price,to=''){
  item=String(item||'').trim(); price=(price==null || price==='') ? NaN : Math.round(Number(price));
  if(!item) return fail(g,'sell what, exactly?');
  if(!Number.isFinite(price) || price<0) return fail(g,`what price for ${item}? sell needs a number of gold`);
  const inv=charInventory(g), stock=findItem(inv.items.filter(i=>(i.qty??1)>0),item), buyer=playerName();
  if(!stock) return fail(g,`sale failed: ${g.id} has no ${item} to sell`);
  const partner=tradePartner(g,to);
  if(!partner) return fail(g,`sale failed: there is nobody called ${to} here`);
  if(partner!=='player') return sellToCharacter(g,partner,stock,price);
  if(window.tablefolkMind?.refuses(g,'player')) return fail(g,`sale refused: you will not serve ${buyer} until they apologise`);
  const av=state.playerAvatar?.root?.position;
  if(!comeOver(g)) return fail(g,`sale failed: ${buyer} is too far away; walk over to them first`);
  // trade.js: the lowest price, and the buyer has to agree to the price
  const low=window.tablefolkTrade?.floor(g,stock.name);
  if(low!=null && price<low) return fail(g,`sale refused: you never sell ${stock.name} for less than ${low} gold`,false);
  const consent=window.tablefolkTrade?.consent(g,stock.name,price);
  if(consent===false){ window.tablefolkTrade.offer(g,stock.name,price); return say(g,`${g.id} offers ${buyer} ${stock.name} for ${price} gold (not sold yet: ${buyer} has to agree to that price)`,false); }
  if((state.player.gold||0)<price) return fail(g,`sale failed: ${buyer} has only ${state.player.gold||0} gold, ${stock.name} costs ${price}`);
  state.player.gold-=price; inv.gold=(inv.gold||0)+price;
  stock.qty=(stock.qty??1)-1; if(stock.qty<=0) inv.items=inv.items.filter(i=>i!==stock);
  addItem(state.player.items,stock.name);
  setBrainConfig(g.id,{inventory:inv});
  emitBadge(g,`+${price} gold`); startHandover(g,state.playerAvatar,stock.name);
  inventoryChanged();
  window.tablefolkMind?.event(g,'sold',{item:stock.name,price,buyer});
  return say(g,`${g.id} sells ${buyer} ${stock.name} for ${price} gold (${buyer} has ${state.player.gold} gold left)`);
}
// Shop test: the character hands an item to the person in the corner chat
// (their chat name). For now this only announces the hand-over.
const GIVE_RANGE=3;
// Handing something to the player: within reach, or within earshot, in which
// case it walks over first (it was talking with them across the room; a 2B
// model rarely thinks to walk, and the sale failed).
function comeOver(g){
  const av=state.playerAvatar?.root?.position; if(!av) return true;
  const d=Math.hypot(av.x-g.root.position.x,av.z-g.root.position.z);
  if(d<=GIVE_RANGE) return true;
  if(d>(state.earshot||6)) return false;
  try{ walk(g,{type:'coord',x:Math.round(av.x),z:Math.round(av.z)}); }catch(e){ console.warn('comeOver',e); }
  return true;
}
// ---- handing things over ----
// A give shows: the giver reaches out holding the thing (its tile picture,
// else a token: coins for gold, a little parcel for anything else), it passes
// into the receiver's reaching hand, and both arms go down again. They face
// each other meanwhile; it waits while either is still walking over.
const HANDOVER_T=1.6;
let tileIndex=null; fetch(ASSET_BASE+'tiles/tiles.json').then(r=>r.ok?r.json():null).then(d=>{ tileIndex=d; }).catch(()=>{});
function handoverToken(name){
  const sc=state.scene, root=new BABYLON.TransformNode('handover_token',sc), words=String(name||'').toLowerCase().replace(/[^a-z0-9 ]/g,'').trim().split(/\s+/);
  const objs=tileIndex?.objects||{}, keys=[words.join('_'),words.join('_').replace(/e?s$/,''),words[words.length-1],(words[words.length-1]||'').replace(/e?s$/,'')];
  const tile=keys.map(k=>k && objs[k]).find(Boolean), mat=(n,c)=>{ const m=new BABYLON.StandardMaterial(n,sc); m.diffuseColor=c; m.specularColor=new BABYLON.Color3(.2,.2,.2); return m; };
  if(tile){
    const pl=BABYLON.MeshBuilder.CreatePlane('handover_pic',{width:.36,height:.36*tile.h/tile.w},sc), m=new BABYLON.StandardMaterial('handover_pic_mat',sc);
    m.diffuseTexture=new BABYLON.Texture(ASSET_BASE+'tiles/'+tile.file,sc); m.diffuseTexture.hasAlpha=true; m.useAlphaFromDiffuseTexture=true; m.emissiveColor=new BABYLON.Color3(.85,.85,.85); m.disableLighting=true; m.backFaceCulling=false;
    pl.material=m; pl.billboardMode=BABYLON.Mesh.BILLBOARDMODE_ALL; pl.parent=root;
  } else if(/\b(gold|coins?)\b/.test(words.join(' '))){
    const m=mat('handover_gold',new BABYLON.Color3(1,.78,.25)); m.emissiveColor=new BABYLON.Color3(.35,.25,.05);
    for(let i=0;i<3;i++){ const c=BABYLON.MeshBuilder.CreateCylinder('handover_coin',{diameter:.11,height:.022,tessellation:16},sc); c.material=m; c.position.set(i*.012,i*.024,-i*.01); c.parent=root; }
  } else {
    const box=BABYLON.MeshBuilder.CreateBox('handover_parcel',{width:.17,height:.12,depth:.13},sc); box.material=mat('handover_parcel_mat',new BABYLON.Color3(.62,.45,.27)); box.parent=root;
    const strap=BABYLON.MeshBuilder.CreateBox('handover_strap',{width:.18,height:.125,depth:.03},sc); strap.material=mat('handover_strap_mat',new BABYLON.Color3(.85,.78,.6)); strap.parent=root;
  }
  for(const m of root.getChildMeshes()){ m.isPickable=false; m.receiveShadows=false; }
  root.setEnabled(false);
  return root;
}
function startHandover(from,to,name){
  if(!state.scene || !from?.root || !to?.root || from===to) return;
  faceToward(from,to,9000); if(!(to===state.playerAvatar && state.firstPerson)) faceToward(to,from,9000);
  (state.handovers||=[]).push({from,to,token:handoverToken(name),t:0});
}
const smooth01=x=>{ x=clamp(x,0,1); return x*x*(3-2*x); };
function handPoint(g){
  const hand=g.rigged && findBones(g).handR;
  if(hand && !(g===state.playerAvatar && state.firstPerson)){ refreshChain(hand); return hand.getAbsolutePosition().clone(); }
  const p=g.root.position, f=new BABYLON.Vector3(-Math.sin(g.root.rotation.y),0,-Math.cos(g.root.rotation.y));
  return new BABYLON.Vector3(p.x,(state.terrainTopY??0)+(g.height||PERSON_H)*(g===state.playerAvatar && state.firstPerson ? .7 : .55),p.z).add(f.scale(.35));
}
function updateHandovers(dt){
  const list=state.handovers; if(!list?.length) return;
  for(const h of list.slice()){
    const {from,to,token}=h, gone=c=>!c?.root || c.root.isDisposed?.() || c.defeated;
    if(gone(from) || gone(to)){ h.t=HANDOVER_T; }
    else if(from.turnMove || to.turnMove){ token.setEnabled(false); continue; }
    h.t+=dt; const u=h.t/HANDOVER_T;
    if(u>=1){ token.dispose(false,true); list.splice(list.indexOf(h),1); if(from._reach?.h===h) delete from._reach; if(to._reach?.h===h) delete to._reach; continue; }
    // the meeting point: between them at chest height, at most an arm's length out
    const a=from.root.position, b=to.root.position, d=b.subtract(a); d.y=0; const len=d.length()||1;
    const y=(state.terrainTopY??0)+Math.min(from.height||PERSON_H,to.height||PERSON_H)*.6;
    const meetA=a.add(d.scale(Math.min(.5,len/2)/len)), meetB=b.subtract(d.scale(Math.min(.5,len/2)/len)); meetA.y=meetB.y=y;
    from._reach={h,at:meetA,w:smooth01(u/.25)*(1-smooth01((u-.7)/.3))};
    to._reach={h,at:meetB,w:smooth01((u-.2)/.25)*(1-smooth01((u-.75)/.25))};
    // the thing: in the giver's hand, across, then in the receiver's
    const pa=handPoint(from), pb=handPoint(to), k=smooth01((u-.3)/.3);
    const pos=BABYLON.Vector3.Lerp(pa,pb,k); pos.y+=Math.sin(k*Math.PI)*.12;
    token.position.copyFrom(pos); token.scaling.setAll(u<.12 ? smooth01(u/.12) : u>.85 ? 1-smooth01((u-.85)/.15) : 1); token.setEnabled(true);
  }
}
// One arm out towards the reach point (two-bone IK, as poseCarryArms does).
function poseReach(g){
  const r=g._reach; if(!r || !g.rigged || r.w<=0 || state.held?.get(g.id)) return;
  const b=findBones(g), arm=b.armR, fore=b.forearmR, hand=b.handR; if(!arm || !fore || !hand) return;
  refreshChain(hand);
  const sh=arm.getAbsolutePosition().clone(), el=fore.getAbsolutePosition(), wr=hand.getAbsolutePosition();
  const fwd=r.at.subtract(g.root.position); fwd.y=0; fwd.normalize(); const right=BABYLON.Vector3.Cross(BABYLON.Vector3.Up(),fwd);
  const side=BABYLON.Vector3.Dot(sh.subtract(g.root.position),right)>=0 ? 1 : -1;
  const target=r.at.add(right.scale(side*.06));
  const a=el.subtract(sh).length(), bl=wr.subtract(el).length();
  const toT=target.subtract(sh); const d=clamp(toT.length(),Math.abs(a-bl)+1e-4,a+bl-1e-4); toT.normalize();
  const pole=right.scale(side*.5).add(BABYLON.Vector3.Down());
  const perp=pole.subtract(toT.scale(BABYLON.Vector3.Dot(pole,toT))).normalize();
  const cosA=clamp((a*a+d*d-bl*bl)/(2*a*d),-1,1);
  const elbow=sh.add(toT.scale(a*cosA)).add(perp.scale(a*Math.sqrt(1-cosA*cosA)));
  aimBoneAt(arm,fore,elbow,r.w); aimBoneAt(fore,hand,target,r.w);
}
// give(item) to the player, or give(item, pip) / give(item to pip) to another
// character: it changes hands when g has it and the receiver is within reach
// (g walks over first when they are in earshot). Saying it gives what it does
// not have now fails, and says so (a pretend hand-over confused the others).
function give(g,item){
  item=String(item||'').trim().replace(/^["']|["']$/g,'');
  if(!item) return fail(g,'give what, exactly?');
  const playerName=document.getElementById('chatName')?.value.trim() || 'Traveller';
  let to='', m=item.match(/^(.*?)\s*(?:,|\bto\b)\s*["']?([\w -]+?)["']?$/i);
  // a title with a comma or "to" in it ("A Guide to Herbs") is not split when the rest names nobody
  if(m && m[2]){
    const cand=m[2].trim().toLowerCase(), known=['you','me','player','the player',playerName.toLowerCase()].includes(cand) || state.characters.some(c=>c!==g && c.id.toLowerCase()===cand);
    if(known || !findItem(charInventory(g).items.filter(i=>(i.qty??1)>0),item)){ item=m[1].trim().replace(/^["']|["']$/g,''); to=cand==='me'?'you':cand; }
  }
  const other=to && !['you','player','the player',playerName.toLowerCase()].includes(to) ? state.characters.find(c=>c!==g && !c.defeated && c.id.toLowerCase()===to) : null;
  if(to && !other && !['you','player','the player',playerName.toLowerCase()].includes(to)) return fail(g,`give failed: there is nobody called ${to} here`);
  const inv=charInventory(g);
  // mind.js tempers: it will not hand anything to someone it is too angry with
  const toKey=other?other.id:'player';
  if(window.tablefolkMind?.refuses(g,toKey)) return fail(g,`give refused: you will not help ${other?other.id:playerName} until they apologise`);
  // gold: give(50 gold), give(gold, pip)
  const gm=item.match(/^(\d+)?\s*(?:gold|coins?|gold coins?)$/i);
  if(gm){
    const amt=Math.max(1,+(gm[1]||1)), have=+inv.gold||0;
    if(have<amt) return fail(g,`give failed: ${g.id} has only ${have} gold`);
    if(other){ const oinv=charInventory(other); inv.gold=have-amt; oinv.gold=(+oinv.gold||0)+amt; setBrainConfig(g.id,{inventory:inv}); setBrainConfig(other.id,{inventory:oinv}); window.tablefolkMind?.event(other,'given',{who:g.id,what:amt+' gold'}); emitBadge(g,'gave '+amt+' gold'); startHandover(g,other,'gold'); return say(g,`${g.id} gives ${other.id} ${amt} gold`); }
    if(state.playerAvatar && !comeOver(g)) return fail(g,`give failed: ${playerName} is too far away; walk over to them first`);
    inv.gold=have-amt; setBrainConfig(g.id,{inventory:inv}); state.player.gold=(+state.player.gold||0)+amt; inventoryChanged(); emitBadge(g,'gave '+amt+' gold'); startHandover(g,state.playerAvatar,'gold');
    return say(g,`${g.id} gives ${playerName} ${amt} gold`);
  }
  const stock=findItem(inv.items.filter(i=>(i.qty??1)>0),item);
  // what it is carrying (a note, a mushroom): the other one carries it now,
  // or it is put down at the player's feet
  const held=state.held?.get(g.id), heldType=held && !held.isDisposed?.() ? String(meta(held)?.type||'').replace(/_/g,' ') : '';
  if(!stock && heldType && (heldType===item.toLowerCase() || item.toLowerCase().includes(heldType) || heldType.includes(item.toLowerCase()))){
    if(other){
      const a=bodyPos(g), b=bodyPos(other);
      if(Math.hypot(a.x-b.x,a.z-b.z)>(state.earshot||6)) return fail(g,`give failed: ${other.id} is too far away; walk over first`);
      state.held.delete(g.id); if(state.held.get(other.id)) drop(other,false);
      state.held.set(other.id,held); beginCarry(other,held); playRig(g,'idle',true);
      emitBadge(g,'gave '+heldType);
      return say(g,`${g.id} hands ${other.id} the ${heldType}`);
    }
    drop(g,false);
    return say(g,`${g.id} hands ${playerName} the ${heldType} (it is on the floor in front of ${g.id})`);
  }
  if(!stock) return fail(g,`give failed: ${g.id} has no ${item} (it has ${inv.items.filter(i=>(i.qty??1)>0).map(i=>i.name).join(', ')||'nothing'})`);
  if(other){
    const a=bodyPos(g), b=bodyPos(other), d=Math.hypot(a.x-b.x,a.z-b.z);
    if(d>GIVE_RANGE){
      if(d>(state.earshot||6)) return fail(g,`give failed: ${other.id} is too far away; walk over first`);
      try{ const to=other.turnMove?.end||b; walk(g,{type:'coord',x:Math.round(to.x),z:Math.round(to.z)}); }catch{}
    }
    stock.qty=(stock.qty??1)-1; if(stock.qty<=0) inv.items=inv.items.filter(i=>i!==stock);
    setBrainConfig(g.id,{inventory:inv});
    const oinv=charInventory(other); if(stock.text!=null) oinv.items.push({name:stock.name,qty:1,text:stock.text}); else addItem(oinv.items,stock.name); setBrainConfig(other.id,{inventory:oinv});
    emitBadge(g,'gave '+stock.name); startHandover(g,other,stock.name);
    window.tablefolkMind?.event(g,'gave',{item:stock.name,to:other.id}); window.tablefolkMind?.event(other,'given',{who:g.id,what:stock.text!=null?`a note that says "${String(stock.text).slice(0,200)}"`:stock.name});
    return say(g,`${g.id} gives ${other.id} ${stock.name}`);
  }
  const recipient=playerName;
  // Handing over needs the player within reach (when they have an avatar).
  const av=state.playerAvatar?.root?.position;
  if(av && !comeOver(g))
    return fail(g,`give failed: ${recipient} is too far away to hand ${stock.name} to; walk over to them first`);
  stock.qty=(stock.qty??1)-1; if(stock.qty<=0) inv.items=inv.items.filter(i=>i!==stock);
  if(stock.text!=null) state.player.items.push({name:stock.name,qty:1,text:stock.text}); else addItem(state.player.items,stock.name); setBrainConfig(g.id,{inventory:inv});
  emitBadge(g,'gave '+stock.name); inventoryChanged(); startHandover(g,state.playerAvatar,stock.name);
  window.tablefolkMind?.event(g,'gave',{item:stock.name,to:recipient});
  return say(g,`${g.id} gives ${recipient} ${stock.name}`);
}
// give_quest(text): to the player when they are in earshot (their quest
// list, the Adventurer pane), else to a character beside it. A giver gives the
// player one quest; asking again just reminds it which.
function giveQuest(g,text){
  if(!commandsFor(g).has('give_quest')) return say(g,'I cannot bestow quests');
  text=String(text||'').replace(/^["']|["']$/g,'').trim();
  const av=state.playerAvatar?.root?.position, who=playerName();
  if(av && Math.hypot(av.x-g.root.position.x,av.z-g.root.position.z)<=(state.earshot||6)){
    if(window.tablefolkMind?.refuses(g,'player')) return fail(g,`give_quest refused: you will not ask ${who} for help until they apologise`);
    const qs=(state.player.quests||=[]), mine=qs.find(q=>q.from===g.id);
    if(mine) return say(g,`${who} already has your quest: ${mine.text}. Talk with them about it; no need to give it again.`,false);
    if(!text) return say(g,'give_quest needs the task, e.g. give_quest(find my lost sheep)',false);
    qs.push({from:g.id,text,turn:state.turn?.index??0});
    window.tablefolkMind?.addMemory(g,`I asked ${who} to: ${text}.`,1.2);
    window.tablefolkToast?.(`New quest from ${g.id}: ${text}`,{type:'success'});
    try{ emitBadge(g,'quest!'); window.tablefolkPlay?.render(); }catch{}
    return say(g,`${g.id} gives ${who} a quest: ${text}`,false);
  }
  const targets=state.characters.filter(x=>x!==g && BABYLON.Vector3.Distance(g.root.position,x.root.position)<=2.0);
  if(!targets.length){ return say(g,'no one nearby to quest upon'); }
  const target=pickRandom(targets); const tcfg=getBrainConfig(target.id); tcfg.quest=text||''; setBrainConfig(target.id,tcfg); say(g,`bestowed quest upon ${target.id}: ${text}`); say(target,`received quest: ${text}`); updatePerceptionUI();
}
function castSpell(g,spell,target=''){ if((spell==='fireball'||spell==='lightning'||spell==='firebreath') && window.tablefolkSpells) return window.tablefolkSpells.cast(g,spell,target); g.anim='cast'; playRig(g,'cast',true); const origin=g.root.position.clone(); makeRing(origin,spell==='fireball'?state.materials.fire:state.materials.magic); if(spell==='spark'){ const t=nearestTarget(g,3); if(t){ const m=meta(t); if(m?.type==='lamp'||m?.type==='crystal') emitBadge(t,'glow'); else damage(t,.35,'spark'); } return setTimeout(()=>{ say(g,`${g.id} casts a spark`); g.anim='idle'; playRig(g,'idle',true); },220); }
  if(spell==='push'){ for(const m of state.props) if(!m.isDisposed() && BABYLON.Vector3.Distance(origin,m.position)<3.4) impulse(m,origin,6.5,.28); setTimeout(()=>{ say(g,`${g.id} casts push: everything nearby is shoved away`); g.anim='idle'; },220); return; }
  if(spell==='fireball'){ const target=nearestTarget(g,4.5); const hit=target?.getAbsolutePosition?.() || origin.add(g.dir.scale(3)); fireballVfx(origin.add(new BABYLON.Vector3(0,.85,0)),hit); setTimeout(()=>{ for(const m of state.props.concat(state.blocks)){ if(!m.isDisposed() && BABYLON.Vector3.Distance(hit,m.position)<2.25){ impulse(m,hit.add(new BABYLON.Vector3(0,.1,0)),7.2,.55); damage(m,meta(m)?.flammable?2:1,'fire'); } } for(const other of state.characters){ if(other!==g && BABYLON.Vector3.Distance(hit,other.root.position)<2.4){ other.anim='panic'; say(other,pickRandom(['hot weather attack','the sun is local now','why did you invite fire'])); setTimeout(()=>other.anim='idle',1100); } } say(g,pickRandom(['fireball is basically planning','wood is now bridge ingredients','careful fireball is still careful'])); g.anim='idle'; },420); }
}
function makeRing(pos,material){ const ring=BABYLON.MeshBuilder.CreateTorus('spell_ring',{diameter:.2,thickness:.028,tessellation:24},state.scene); ring.position=pos.add(new BABYLON.Vector3(0,.08,0)); ring.material=material; let s=.2; const obs=state.scene.onBeforeRenderObservable.add(()=>{ s+=.075; ring.scaling.set(s,s,s); ring.rotation.x+=.08; if(s>3.4){ ring.dispose(); state.scene.onBeforeRenderObservable.remove(obs); } }); }
function fireballVfx(from,to){ if(window.tablefolkSpells) return window.tablefolkSpells.fireballVfx(from,to); const ball=BABYLON.MeshBuilder.CreateSphere('fireball',{diameter:.32,segments:10},state.scene); ball.position=from.clone(); ball.material=state.materials.fire; const light=new BABYLON.PointLight('fireball_light',from,state.scene); light.diffuse=new BABYLON.Color3(1,.42,.12); light.intensity=.9; light.range=2.7; let t=0; const obs=state.scene.onBeforeRenderObservable.add(()=>{ t+=state.engine.getDeltaTime()/1000*3.1; const p=BABYLON.Vector3.Lerp(from,to,t); ball.position.copyFrom(p); light.position.copyFrom(p); if(Math.random()<.55){ const ember=BABYLON.MeshBuilder.CreateSphere('ember',{diameter:.055,segments:5},state.scene); ember.position=p.add(new BABYLON.Vector3((Math.random()-.5)*.25,(Math.random()-.5)*.2,(Math.random()-.5)*.25)); ember.material=state.materials.fire; setTimeout(()=>ember.dispose(),360); } if(t>=1){ emitBadge({root:{getAbsolutePosition:()=>to}},'boom'); makeRing(to,state.materials.fire); ball.dispose(); light.dispose(); state.scene.onBeforeRenderObservable.remove(obs); } }); }

function gridKey(x,z){ return Math.round(x)+','+Math.round(z); }
function tileAtGrid(x,z){
  let best=null, bd=99;
  for(const t of state.tiles){ const d=Math.abs(t.position.x-x)+Math.abs(t.position.z-z); if(d<bd){ bd=d; best=t; } }
  return bd<=1.02 ? best : null;
}
function proceduralTerrainAt(x,z){
  // Organic island shape: a rounded blob with noise-driven edges, matching
  // the concept art's natural silhouette rather than a square.
  const nx=x/WORLD.halfW, nz=z/WORLD.halfH;
  const d=Math.sqrt(nx*nx+nz*nz);
  const wobble=hashNoise(x*2.1,z*2.3)*.22+hashNoise(x*5.7,z*4.3)*.10+hashNoise(x*9.3,z*7.1)*.05;
  if(d>0.88+wobble) return 'water';
  return 'grass';
}
function baseGlyphForTile(x,z){
  const painted=paintAt(x,z); if(painted) return PAINT_MATERIALS[painted.mat]?.glyph || ',';
  if(!LEGACY_ISLAND) return '.';
  const t=tileAtGrid(x,z); const m=meta(t);
  const mat=m?.tileMaterial || (t?.name||'').replace('tile_','') || proceduralTerrainAt(x,z);
  if(Math.abs(x)>WORLD.halfW || Math.abs(z)>WORLD.halfH) return '?';
  if(mat==='water') return '~';
  if(mat==='dirt') return ':';
  if(mat==='stone') return '^';
  return ',';
}
function isOpaqueType(type){
  // Only genuinely large, solid structures occlude map vision. Small props,
  // lamps, barrels, crates and rocks remain visible without casting huge blind wedges.
  return ['wall','door','bakery','cracked_shrine_plinth'].includes(type);
}
function opaqueCells(){
  const out=new Set();
  for(const m of state.blocks.concat(state.props)){
    if(!m || m.isDisposed?.()) continue;
    const mm=meta(m);
    if(!mm || mm.decor) continue;
    const p=m.getAbsolutePosition?.() || m.position;
    const glyph=typeGlyph(mm.type);
    if(isOpaqueType(mm.type)){
      out.add(gridKey(Math.round(p.x),Math.round(p.z)));
    }
  }
  return out;
}
function lineCells(x0,z0,x1,z1){
  // Bresenham cells from origin to target, inclusive.
  x0=Math.round(x0); z0=Math.round(z0); x1=Math.round(x1); z1=Math.round(z1);
  const cells=[]; let dx=Math.abs(x1-x0), dz=Math.abs(z1-z0);
  const sx=x0<x1?1:-1, sz=z0<z1?1:-1; let err=dx-dz;
  while(true){
    cells.push([x0,z0]);
    if(x0===x1 && z0===z1) break;
    const e2=2*err;
    if(e2>-dz){ err-=dz; x0+=sx; }
    if(e2< dx){ err+=dx; z0+=sz; }
  }
  return cells;
}
function canSeeCell(cx,cz,x,z,opaque){
  if(x===cx && z===cz) return true;
  const ray=lineCells(cx,cz,x,z);
  // Ignore the start and allow the target cell itself to be visible if it is the wall/blocker.
  for(let i=1;i<ray.length-1;i++){ if(opaque.has(gridKey(ray[i][0],ray[i][1]))) return false; }
  return true;
}
// Can a and b see each other (same room, or through a doorway)? Walls block;
// a door blocks unless one of them stands by it (it swings open for them).
function canSeeEachOther(a,b){
  const pa=a?.logicalPos||a?.root?.position, pb=b?.logicalPos||b?.root?.position; if(!pa||!pb) return false;
  const opaque=new Set();
  for(const m of state.blocks.concat(state.props)){
    if(!m || m.isDisposed?.()) continue;
    const mm=meta(m); if(!mm || mm.decor || !isOpaqueType(mm.type)) continue;
    const p=m.getAbsolutePosition?.() || m.position;
    if(mm.type==='door' && Math.min(Math.hypot(p.x-pa.x,p.z-pa.z),Math.hypot(p.x-pb.x,p.z-pb.z))<1.6) continue;
    opaque.add(gridKey(Math.round(p.x),Math.round(p.z)));
  }
  return canSeeCell(Math.round(pa.x),Math.round(pa.z),Math.round(pb.x),Math.round(pb.z),opaque);
}
function facingNameFromDir(dir){
  if(!dir) return 'north';
  const x=Math.round(dir.x||0), z=Math.round(dir.z||0);
  if(Math.abs(x)>=Math.abs(z)) return x<=0 ? 'east' : 'west';
  return z>=0 ? 'south' : 'north';
}
function rightVecFromDir(dir){
  const fx=Math.sign(dir?.x||0), fz=Math.sign(dir?.z||-1) || -1;
  return {x:-fz, z:fx};
}
function isWithinFacingVision(g,cx,cz,x,z,radius){
  const dx=x-cx, dz=z-cz;
  const cheb=Math.max(Math.abs(dx),Math.abs(dz));
  if(cheb===0) return true;
  // Small awareness bubble: adjacent tiles can always be noticed.
  if(cheb<=1) return true;
  const fx=Math.sign(g?.dir?.x||0), fz=Math.sign(g?.dir?.z||-1) || -1;
  const forward=dx*fx + dz*fz;
  // Small peripheral awareness directly behind
  if(forward<0 && cheb<=2) return true;
  if(forward<=0) return false;
  if(forward>radius) return false;
  // Cardinal-facing cone: lateral width widens with distance.
  const lateral=Math.abs(dx*fz - dz*fx);
  const maxLateral=Math.max(2,Math.floor((forward+1)*1.35));
  return lateral<=maxLateral;
}
function typeGlyph(type){
  const map={
    wall:'#', door:'+', bridge:'=', rock:'r', boulder:'r', tree:'%', house:'H', campfire:'X', signpost:'I', rubble:'x', crate:'C', apple_crate:'C', carrot_crate:'C', barrel:'B', mushroom:'M', lamp:'L', lantern:'L', crystal:'*', crystal_ball:'*', scrying_pool:'*', rune_circle:'*', bakery:'H', fence:'f', chest:'h', workbench:'w', table:'t', bench:'n', stool:'s', cauldron:'o', anvil:'a', weapon_stand:'W', axe:'/', pickaxe:'p', bucket:'u', bag:'b', potion:'P', scroll:'S', coin_pile:'$', desk:'D', office_chair:'c', armchair:'A', sofa:'F', coffee_table:'T', floor_lamp:'l', plant:'v', bookshelf:'K', bookcase:'K'
  };
  return map[type] || (type ? type[0].toUpperCase() : '?');
}
function stateMarksFor(metaObj, mesh){
  if(!metaObj) return '';
  let out='';
  const st=metaObj.state||'intact';
  if(st==='burned' || st==='fire') out+='!';
  // damage() sets 'cracked'; health alone isn't a sign (fences start at 1)
  if(st==='cracked') out+='#';
  if(st==='broken') out+='x';
  if(metaObj.soft || st==='glowing') out+='*';
  try{
    const v=mesh?.physicsBody?.getLinearVelocity?.();
    if(v && Math.hypot(v.x||0,v.z||0)>.65) out+='~';
  }catch{}
  return out;
}
function compactCell(base, marks=''){
  // Keep the map fixed-width by showing the highest-priority effect mark only in the tile grid.
  if(!marks) return base+' ';
  return base+marks[0];
}
function describeThing(id, type, pos, marks, extra=''){
  const st=marks ? ' flags='+marks : '';
  return `${id} ${type} at (${Math.round(pos.x)},${Math.round(pos.z)})${st}${extra}`;
}
// Whole-map vision: every agent sees the entire island regardless of facing,
// distance or walls. The facing cone (isWithinFacingVision), line-of-sight
// occlusion (canSeeCell/opaqueCells) and the vision radius are kept intact;
// set this to false to bring limited vision back.
const FULL_MAP_VISION=true;
// Grid bounds of the whole-map view: the island rectangle plus a margin for
// the HD island's irregular noses/terraces and one row of sea around it.
// Board: the whole board plus one ring of sea, cropped to a 25 x 19 window
// around the agent on bigger boards so prompts stay small.
const VIEW_HALF={x:12,z:9};
function mapCropped(){ return !LEGACY_ISLAND && (WORLD.halfW>VIEW_HALF.x || WORLD.halfH>VIEW_HALF.z); }
function fullMapBounds(cx,cz){
  if(!LEGACY_ISLAND){
    const span=(c,half,v)=>half<=v ? [-half,half] : (lo=>[lo,lo+2*v])(clamp(Math.round(c)-v,-half,half-2*v));
    const [x0,x1]=span(cx,WORLD.halfW,VIEW_HALF.x), [z0,z1]=span(cz,WORLD.halfH,VIEW_HALF.z);
    return {x0,x1,z0,z1};
  }
  return { x0:Math.min(-WORLD.halfW-3,cx-1), x1:Math.max(WORLD.halfW+3,cx+1),
           z0:Math.min(-WORLD.halfH-2,cz-1), z1:Math.max(WORLD.halfH+2,cz+1) };
}
// The object list, nearest first and short: everyone in sight, then at most
// three of each kind of thing (four doors), sixteen things in all.
function shortList(details){
  const per=new Map(), out=[]; let n=0;
  for(const e of details.sort((p,q)=>p.d-q.d)){
    if(!e.type){ out.push(e); continue; }
    const c=per.get(e.type)||0; if(c>=(e.type==='door'?4:3) || n>=16) continue;
    per.set(e.type,c+1); n++; out.push(e);
  }
  return out;
}
// A lean turn prompt (characters above rails: assisted, guided, free; ?lean=1 / ?lean=0 force it on / off): no
// "Nearby visible objects" list (the "Around you" lines already name every thing with its steps and square), a one-line
// header, no use(...) help at the end (its take/put part is in the command list, the stable prefix) and no "Your last
// few turns" (the history has them). On Inkling 2 Mini's free day these were ~300 of the ~1,860 tokens read past the
// shared rules each call (brains.md, "Fewer prompt tokens"). On by default only for brains whose entry says `lean: true`
// (agent-brain.js; measured 2026-11-28: Inkling 2 Mini lost nothing, Bonsai 2.5 27B a little: off there).
function leanPrompt(g){
  try { const v=new URLSearchParams(location.search).get('lean'); if(v==='0') return false; if(v!=='1' && !window.tablefolkBrainInfo?.()?.lean) return false; } catch { return false; }
  const lv=window.tablefolkAgency?.level?.(g);
  return !!lv && lv!=='rails';
}
function buildVisiblePerception(agentId=null,radius=7,lean=false){
  const g=agentId ? state.characters.find(x=>x.id===agentId) : (state.selected||state.characters[0]);
  if(!g) return 'No agent selected.';
  radius=clamp(Number(radius)||5,2,8);
  const cx=Math.round(g.root.position.x), cz=Math.round(g.root.position.z);
  const opaque=FULL_MAP_VISION ? null : opaqueCells();
  const facingName=facingNameFromDir(g.dir);
  const B=FULL_MAP_VISION ? fullMapBounds(cx,cz) : {x0:cx-radius,x1:cx+radius,z0:cz-radius,z1:cz+radius};
  // What it sees (darkness.js): line of sight all round, and light in dark
  // scenarios. Not the way it faces: small models lose track of things just
  // to their side.
  const sight=window.tablefolkDark?.sightFor?.(g);
  const sees=(x,z)=>sight ? sight.has(x+','+z) : FULL_MAP_VISION ||
    (Math.abs(x-cx)<=radius && Math.abs(z-cz)<=radius && isWithinFacingVision(g,cx,cz,x,z,radius) && canSeeCell(cx,cz,x,z,opaque));
  state.perceptionLabels=new Map();
  const cells=new Map(); const details=[];
  for(let z=B.z0; z<=B.z1; z++) for(let x=B.x0; x<=B.x1; x++){
    const visible=sees(x,z);
    const base=!visible ? ' ' : (FULL_MAP_VISION && !hasGroundAt(x,z) ? '~' : baseGlyphForTile(x,z));
    cells.set(gridKey(x,z), {base, marks:'', prio:visible?0:99, visible});
  }
  function put(x,z,base,marks,prio){ const k=gridKey(x,z); const c=cells.get(k); if(!c || !c.visible) return; if(prio>=c.prio){ c.base=base; c.marks=marks||''; c.prio=prio; } else if(marks && !c.marks) c.marks=marks; }
  let objectNumber=1;
  for(const m of state.blocks.concat(state.props)){
    if(!m || m.isDisposed?.()) continue;
    const p=m.getAbsolutePosition?.() || m.position; if(!p) continue;
    const x=Math.round(p.x), z=Math.round(p.z);
    if(!cells.has(gridKey(x,z)) || !sees(x,z)) continue;
    const mm=meta(m); if(!mm || mm.type==='tile' || mm.decor) continue;
    const glyph=typeGlyph(mm.type), marks=stateMarksFor(mm,m);
    put(x,z,glyph,marks,55);
    // Walls are on the map and in "Around you"; listing each one only buries
    // the things worth noticing.
    if(mm.type==='wall') continue;
    // Every non-terrain item rendered in the ASCII map gets an absolute
    // coordinate entry. Interactive items also expose the same ID as a target.
    const id=(glyph.replace(/[^A-Za-z$/*]/g,'O')||'O')+objectNumber++;
    // Walking accepts every label shown on the map, not only touchable items.
    state.perceptionLabels.set(id.toLowerCase(),m); state.perceptionLabels.set(id,m);
    details.push({d:Math.hypot(x-cx,z-cz), type:mm.type, text:describeThing(id,mm.type,p,marks, mm.state&&mm.state!=='intact'?`, state=${mm.state}`:'')});
  }
  for(const other of state.characters){
    const p=other.root.position; const x=Math.round(p.x), z=Math.round(p.z);
    if(!cells.has(gridKey(x,z)) || !sees(x,z)) continue;
    const isSelf=other===g; put(x,z,isSelf?'@':'g', other.anim==='panic'?'?':'', 90);
    const hurt=window.tablefolkCombat?.statusWord(other);
    if(!isSelf) details.push({d:Math.hypot(x-cx,z-cz), text:`${other.id} other_character at (${x},${z}), ${other.defeated?'defeated (lying on the ground)':'anim='+(other.anim||'idle')}${hurt&&!other.defeated?', '+hurt:''}`});
  }
  if(state.playerAvatar){
    const p=state.playerAvatar.root.position, x=Math.round(p.x), z=Math.round(p.z);
    if(cells.has(gridKey(x,z)) && sees(x,z)){
      put(x,z,'Y','',85);
      const ph=window.tablefolkCombat?.statusWord(state.playerAvatar), pw=state.player?.wielding;
      details.push({d:Math.hypot(x-cx,z-cz), text:`${playerName()} (the player, the person talking to you) at (${x},${z})${ph?', '+ph:''}${pw?', wielding '+pw:''}`});
      state.perceptionLabels.set('player',state.playerAvatar.root); state.perceptionLabels.set(playerName().toLowerCase(),state.playerAvatar.root);
    }
  }
  const rows=[];
  const mapCols=B.x1-B.x0+1, mapRows=B.z1-B.z0+1, mapWidth=mapCols*2;
  for(let z=B.z0; z<=B.z1; z++){
    let row='';
    // Keep the cell ordering matched to the validated 3D presentation. The
    // edge labels use the conventional compass layout requested for the UI:
    // W on the left and E on the right.
    for(let x=B.x1; x>=B.x0; x--){
      const c=cells.get(gridKey(x,z));
      row += compactCell(c.base,c.marks);
    }
    const middle=z===cz;
    rows.push(`z=${String(z).padStart(3,' ')} ${middle?'W ': '  '}${row}${middle?'E':''}`);
  }
  const absoluteX=[];
  for(let x=B.x1; x>=B.x0; x--) absoluteX.push(x);
  const compassRows=[
    `                 ${' '.repeat(Math.max(0,mapWidth/2-1))}N`,
    ...rows,
    `                 ${' '.repeat(Math.max(0,mapWidth/2-1))}S`,
    `Absolute x columns W->E: ${absoluteX.join(', ')}`,
  ];
  const held=state.held.get(g.id); const heldMeta=held?meta(held):null;
  const target=state.target&&!state.target.isDisposed?.()?state.target:null; const targetMeta=target?meta(target):null;
  // Build dynamic legend: only include glyphs that appear in the current view
  const visibleGlyphs = new Set();
  for (const [key, c] of cells) { if (c.visible && c.base && c.base !== ' ') visibleGlyphs.add(c.base); }
  const glyphNames = {
    '@':'self', 'g':'other character', 'Y':'the player', ',':'grass', ':':'dirt/path', '~':'water',
    '^':'stone', '#':'wall', '+':'door (opens as you approach)', '_':'floor', '.':'open floor', '&':'lava', '=':'bridge', 'C':'crate', 'B':'barrel', 'M':'mushroom',
    'L':'lamp', '*':'crystal/magic', 'H':'house', 'r':'rock', 'x':'rubble',
    'f':'fence', 'h':'chest', 'w':'workbench', 't':'table', 'n':'bench',
    's':'stool', 'o':'cauldron', 'a':'anvil', 'W':'weapon stand',
    '/':'axe', 'p':'pickaxe', 'u':'bucket', 'b':'bag', 'P':'potion',
    'S':'scroll', '$':'coins', 'D':'desk', 'c':'chair', 'A':'armchair', 'F':'sofa', 'T':'coffee table', 'l':'floor lamp',
    'v':'plant', 'K':'bookcase', '%':'tree', 'X':'campfire', 'I':'signpost', '?':'unknown'
  };
  const legendParts = [];
  for (const glyph of visibleGlyphs) {
    const name = glyphNames[glyph] || 'unknown';
    legendParts.push(glyph + '=' + name);
  }
  // Check for marks in visible cells
  const visibleMarks = new Set();
  for (const [key, c] of cells) { if (c.visible && c.marks) { for (const ch of c.marks) visibleMarks.add(ch); } }
  const markNames = {'!':'burned','#':'cracked','~':'moving','*':'soft/glowing','x':'broken'};
  const markParts = [];
  for (const mark of visibleMarks) { if (markNames[mark]) markParts.push(mark + '=' + markNames[mark]); }
  const legend = [];
  if (legendParts.length) legend.push('Legend: ' + legendParts.join(', ') + '.');
  if (markParts.length) legend.push('Marks: ' + markParts.join(', ') + '.');
  const showMap = document.getElementById('showAsciiMap')?.checked !== false;
  if (lean && window.tablefolkSenses) return [
    `You are at (${cx},${cz}), holding ${held ? (heldMeta?.type||held.name) : 'nothing'}.${target ? ' Target: '+(targetMeta?.type||target.name)+' at ('+Math.round(target.position.x)+','+Math.round(target.position.z)+').' : ''}`,
    ...window.tablefolkSenses.placeLine(g), ...window.tablefolkSenses.aroundLines(g),
    ...(showMap ? ['', `North-up ${mapCols}x${mapRows} map (left=W, right=E; N=-Z, E=-X). Each row shows absolute z:`, ...compassRows, '', ...legend] : []),
  ].join('\n');
  return [
    `Agent perception for ${g.id}`,
    `Center: (${cx},${cz})  Facing: ${facingName} (${Math.round(g.dir.x)},${Math.round(g.dir.z)})  ${sight?'View: what you can see from here':FULL_MAP_VISION?(mapCropped()?'View: the area around you':'View: whole map'):'Radius: '+radius}`,
    `Holding: ${held ? (heldMeta?.type||held.name) : 'none'}  Target: ${target ? (targetMeta?.type||target.name)+' at ('+Math.round(target.position.x)+','+Math.round(target.position.z)+')' : 'none'}`,
    // Relative descriptions (senses.js) read far better for small models than the map.
    ...(window.tablefolkSenses ? ['', ...window.tablefolkSenses.placeLine(g), ...window.tablefolkSenses.aroundLines(g)] : []),
    '',
    ...(showMap ? [`North-up ${mapCols}x${mapRows} map (left=W, right=E; N=-Z, E=-X). Each row shows absolute z:`, ...compassRows, ''] : []),
    details.length ? 'Nearby visible objects:' : 'Nearby visible objects: none',
    // Nearest first, so the cap only drops far-away things.
    ...shortList(details).map(e=>e.text),
    '',
    ...(showMap ? legend : []),
  ].join('\n');
}
function buildCommandExamples(g=null){
  const ex=[], allowed=commandsFor(g);
  if(allowed.has('walk')) ex.push('walk(destination): a coordinate pair, or the name of a person, thing or place, e.g. walk("3,5"), walk(bram), walk(chest)'+((state.places||[]).length?', walk(tavern)':'')+'; repeat on later turns until arrived');
  if(allowed.has('say')) ex.push('say(text) e.g. say("hello there")');
  if(allowed.has('whisper')) ex.push('whisper(text) - only the player hears it, e.g. whisper("meet me by the boat")');
  if(allowed.has('look')) ex.push('look() - look around carefully: describes everyone and everything in sight');
  if(allowed.has('touch')) ex.push('touch(target) e.g. touch(crate)');
  if(allowed.has('push')) ex.push('push()');
  if(allowed.has('pull')) ex.push('pull()');
  if(allowed.has('carry')) ex.push('carry()');
  if(allowed.has('drop')) ex.push('drop()');
  if(allowed.has('throw')) ex.push('throw()');
  if(allowed.has('dig')) ex.push('dig()');
  if(allowed.has('build')) ex.push('build(thing) e.g. build(wall), optionally at a location: build(wall, "3,5") or build(crate, C1); builds in front of you if no location given');
  if(allowed.has('face')) ex.push('face(direction) e.g. face(n) - rotate without moving (n/s/e/w)');
  if(allowed.has('repair')) ex.push('repair()');
  if(allowed.has('panic')) ex.push('panic()');
  if(allowed.has('emote')) ex.push('emote(name) e.g. emote(dance) - '+(window.tablefolkBodies?.emotesOf(g)||['dance','laugh','sit','wave','clap','cheer','sleep','bow']).join(', '));
  if(allowed.has('spell.push')) ex.push('spell(push)');
  if(allowed.has('spell.spark')) ex.push('spell(spark)');
  if(allowed.has('spell.fireball')) ex.push('spell(fireball)');
  if(allowed.has('spell.firebreath')) ex.push('breathe_fire(name) - breathe a cone of fire at someone (it burns everyone in front of you; then you must rest about 20 seconds)');
  if(allowed.has('goal')) ex.push('goal(text) e.g. goal(get axe) - set what you are working toward');
  if(allowed.has('remember')) ex.push('remember(text) e.g. remember(Ana owes me 5 gold) - note something important to remember later');
  if(allowed.has('feel')) ex.push('feel(mood) e.g. feel(angry) - show how you feel');
  // the same every turn (this is the cached prompt prefix): what it carries and
  // what is near it go at the end (commandReminder), not here
  if(allowed.has('eat') && g) ex.push('eat(food) e.g. eat(bread) - eat food you carry, or drink a potion you carry');
  if(allowed.has('use') && g) ex.push('use(thing) e.g. use(chest) - use something near you: open a chest, sit on a seat, lie on a bed, work at an anvil'+(leanPrompt(g)?' (walks over to it first); take(item, chest) and put(item, chest) take from or store in a chest':''));
  if(allowed.has('note')) ex.push('note(html) e.g. note(<h2>Warning</h2><p>the bridge is out</p>) - inscribe an HTML note on the ground; carrying it reads its text aloud');
  if(allowed.has('give_quest')) ex.push('give_quest(text) e.g. give_quest(find the magic sword)');
  if(allowed.has('inventory')) ex.push('inventory() - check the gold and items you are carrying');
  if(allowed.has('sell')) ex.push('sell(item, price) e.g. sell("magic sword", 30) - sell an item from your inventory to the person you are chatting with for that many gold; sell(item, price, name) to someone else, e.g. sell(bread, 2, pip)');
  if(allowed.has('give')) ex.push('give(item) e.g. give(magic sword) - hand an item to the player; give(item, name) to another character, e.g. give(bread, pip); give(10 gold, name) for money');
  if(allowed.has('wield')) ex.push('wield(item) e.g. wield(iron sword) - hold a weapon from your inventory; wield(none) puts it away');
  if(window.tablefolkSkills) ex.push(...window.tablefolkSkills.commandLines(g));
  if(allowed.has('workflow') && window.tablefolkWorkflows?.describe(g).length) ex.push('workflow(name, input) - start a routine that guides you step by step: '+window.tablefolkWorkflows.describe(g).join(', '));
  if(allowed.has('attack')) ex.push('attack(target) e.g. attack(player) or attack(gob1) - strike someone standing next to you (walk there first); only when you really mean to fight');
  return ex.length?ex:['walk("0,0")'];
}
// "You are Rattles: skeleton applicant who negotiates. You keep asking about
// the dental plan, holidays and whether haunting counts as overtime."
// (one of the personality's sentences about what it does, not its name)
function inCharacter(id, style, personality){
  const sents=String(personality).match(/[^.!?]+[.!?]+/g)||[String(personality)];
  // a different trait each turn, so all of them come up
  const traits=sents.slice(1).filter(x=>x.trim().length>25), pick=traits.length?traits[Math.floor(Math.random()*traits.length)]:sents[0];
  return `you are ${id}${style?', '+style:''}. ${pick.trim()}`.slice(0,260);
}
// Simple mode, for very small models (Qwen 0.5B): only who it is and what was
// just said, and whatever it writes is spoken. A character's "simple", else
// the scenario's, else ?simple=1|0, else what the brain asks for.
function isSimpleBrain(g, cfg=getBrainConfig(g.id)){
  if(typeof cfg.simple==='boolean') return cfg.simple;
  if(typeof state.simple==='boolean') return state.simple;
  const q=new URLSearchParams(location.search).get('simple');
  if(q==='1'||q==='0') return q==='1';
  return !!window.tablefolkBrainInfo?.()?.simple;
}
// A character that takes a turn only when someone speaks to it: "onlySpokenTo" (its own,
// else the scenario's), else on in simple mode. With nothing said, the only prompt a tiny
// model gets is "Say something.", and Qwen 0.5B answers "As an AI language model..." to that.
function onlySpokenTo(g, cfg=getBrainConfig(g.id)){
  if(typeof cfg.onlySpokenTo==='boolean') return cfg.onlySpokenTo;
  if(typeof state.onlySpokenTo==='boolean') return state.onlySpokenTo;
  return isSimpleBrain(g,cfg);
}
const heardSpeech=cfg=>(cfg.pendingChat||[]).some(l=>!/^\s*(\[event\]|\()/.test(String(l)));
// "systemPrompt" (a character's, else the scenario's) replaces the whole system message.
function systemOverride(g, cfg, cmds){
  const text=String(cfg.systemPrompt||state.systemPrompt||'').trim(); if(!text) return '';
  const v={name:g.id,style:cfg.style||'',personality:cfg.personality||'',backstory:cfg.backstory||'',commands:cmds.join('\n')};
  return text.replace(/\{(name|style|personality|backstory|commands)\}/g,(_,k)=>v[k]);
}
// The few commands a tiny model can manage, each as it would write it.
function simpleCommands(g){
  const allowed=commandsFor(g), out=[];
  if(allowed.has('walk')) out.push('walk(name) to go to someone or something');
  if(allowed.has('give')) out.push('give(item) to hand something over');
  if(allowed.has('sell')) out.push('sell(item, price) to sell something');
  if(allowed.has('attack')) out.push('attack(name) to hit someone next to you');
  // spells.js: bare, so a tiny model has no words to repeat as speech (it did,
  // "to throw fire at an enemy"); the scenario's prompt says when to use them
  if(allowed.has('spell.fireball')) out.push('fireball(name)');
  if(allowed.has('spell.lightning')) out.push('lightning(name)');
  if(allowed.has('spell.firebreath')) out.push('breathe_fire(name)');
  if(allowed.has('spawn')) out.push('spawn(thing)');
  return out;
}
function buildSimplePrompt(g, cfg){
  const clean=s=>String(s||'').replace(/\s+/g,' ').trim(), cmds=simpleCommands(g);
  const systemMessage=systemOverride(g,cfg,cmds)||[
    `You are ${g.id}${cfg.style?', '+clean(cfg.style):''}.`,
    clean(cfg.personality), clean(cfg.backstory),
    ...(cfg.knows||[]).slice(0,3).map(clean),
    ...(cfg.quest?['Your quest: '+clean(cfg.quest)]:[]),
    'Write only the words you say out loud, in one or two short sentences.',
    ...(cmds.length?['To act instead of talking, write just one of these:',...cmds]:[]),
  ].filter(Boolean).join('\n');
  const close=o=>o&&Math.hypot(o.root.position.x-g.root.position.x,o.root.position.z-g.root.position.z)<8;
  const near=[...state.characters.filter(o=>o!==g&&close(o)&&!getBrainConfig(o.id).defeated).map(o=>o.id), ...(close(state.playerAvatar)?[playerName()]:[])];
  const bookLine=window.tablefolkBooks?.cardLine?.(g)||'';
  return { systemMessage, commandReminder: [near.length>1?'With you: '+near.slice(0,4).join(', ')+'.':'', bookLine].filter(Boolean).join('\n'), simple:true };
}
function buildAgentPrompt(g, cfg) {
  if (!g || !cfg) return { systemMessage: '', commandReminder: '' };
  if (isSimpleBrain(g, cfg)) return buildSimplePrompt(g, cfg);
  const r=document.getElementById('visionRadius')?.value || 5;
  const lean = leanPrompt(g);
  const perception = buildVisiblePerception(g.id, r, lean);
  const style = (cfg.style ?? 'goofy little creature').replace(/\s+/g, ' ').trim();
  const backstory = (cfg.backstory || '').replace(/\s+/g, ' ').trim();
  const mind = window.tablefolkMind && state.mind !== false;
  const personality = (cfg.personality || '').replace(/\s+/g, ' ').trim();
  const quest = (cfg.quest || '').replace(/\s+/g, ' ').trim();
  const goal = (cfg.goal || '').replace(/\s+/g, ' ').trim();
  const canGiveQuest = commandsFor(g).has('give_quest');
  const cmds = buildCommandExamples(g);
  // short: whole sentences here invite the model to say them again
  const recentActs = (cfg.recent || []).slice(-3).map(a => String(a).replace(/^chose\s+/, '').slice(0, 70) + (String(a).length > 76 ? '…' : ''));
  // Anti-echo instructions are optional and OFF by default - small models can
  // confuse negative prompts ('do not copy', 'never put') and end up doing the
  // opposite. Toggle #antiEcho to include them.
  const antiEcho = document.getElementById('antiEcho')?.checked;
  // ORDER MATTERS for KV cache reuse. The shared rules go FIRST and the
  // per-agent identity LAST. Previously 'Character: folk1' was the opening
  // line, so two agents' prompts diverged at token ~8 - alternating turns
  // between folk1 and folk14 gave a common prefix of 8 tokens (observed:
  // 'Cache nKeep=8') and every turn re-prefilled from scratch. With the shared
  // preamble first, all agents share it and only the identity tail differs.
  const systemMessage = [
    'Available commands (examples only, use appropriate arguments):',
    ...cmds,
    '',
    ...(canGiveQuest ? ['When someone offers to help, give them the task once with give_quest(task); then talk about it.'] : []),
    // Small models narrate hand-overs ("here it is") instead of doing them.
    // (commandsFor: roles and skills grant give/sell too)
    ...((commandsFor(g).has('give') || commandsFor(g).has('sell')) ? ['Things only happen through commands: saying "here it is" hands nothing over. To hand something over, use ' + [commandsFor(g).has('give') ? 'give(item)' : '', commandsFor(g).has('sell') ? 'sell(item, price)' : ''].filter(Boolean).join(' or ') + ' in the same reply.'] : []),
    // Said TO it vs overheard (world-integration.js): only speech said to it
    // wants an answer. "Always answer" made every overheard line a cue to talk.
    // One command per line: an action alone left customers unanswered (a smith
    // forged a dagger without a word to the person who asked for it).
    'Reply with commands only, one per line.',
    'When someone speaks to you (NEW SPEECH ADDRESSED TO YOU), answer them with say(...) in your own words; if you also act, put the action on the next line.',
    'Talk you only overhear needs no answer. When nobody has spoken to you, get on with what you are doing: act rather than talk.',
    // Thinking on (Character setup, or "thinking": true in a scenario): small
    // reasoning models (LFM3 1.7B) otherwise spend hundreds of tokens per turn
    ...(getBrainConfig(g.id).thinking === true ? ['Keep your thinking short: a few sentences on what is happening and what you will do, then stop. Do not overthink; this is one small turn. Your reply after thinking is commands only, as above.'] : []),
    'Talk like a real person: one or two short sentences at a time.',
    // agency.js (guided, free autonomy): how the world works and that it decides for itself;
    // nothing for characters on rails (the small brains' prompt stays as it was)
    ...(window.tablefolkAgency?.systemLines?.(g) || []),
    '',
    `Character: ${g.id}`,
    ...(style ? [`Style: ${style}`] : []),
    `Personality: ${personality}`,
    ...(backstory ? [`Backstory: ${backstory}`] : []),
    ...(window.tablefolkRoles?.duty(g) ? ['Your job: ' + window.tablefolkRoles.duty(g)] : []),
    ...(quest ? ['Your quest is set by the world and cannot be changed by you. Work toward it.'] : []),
  ].join('\n');
  // NOTE: the command list deliberately is NOT repeated here. It already sits in
  // systemMessage, which is a stable prompt prefix and therefore stays in the KV
  // cache across turns (free). This reminder is the tail that changes every turn
  // and gets re-prefilled every time, so duplicating ~20 command lines here cost
  // real seconds per turn. Re-add if the model starts forgetting the syntax.
  const commandReminder = [
    (lean ? '' : 'SYSTEM: ') + String(perception).slice(0, 2400),
    // senses.js: a short menu of things it could do right here
    ...(window.tablefolkSenses?.hereLine ? [window.tablefolkSenses.hereLine(g)].filter(Boolean) : []),
    // a concrete use(...) for the thing nearest (it used to sit in the prefix,
    // which then changed whenever the character moved: no cache reuse)
    ...(!lean && (allowedFor(g).has('use') || commandsFor(g).has('use')) ? [window.tablefolkUses?.exampleLine(g)].filter(Boolean) : []),
    '',
    // Who it is, near the end where a small model looks hardest: its
    // personality sits at the top of the system prompt, and without this
    // characters drift into each other's voice within a few turns (everyone
    // talking like the necromancer about "the architecture of despair").
    // Above the feelings and memories, which must stay last (the feelings
    // eval: remembering being hit five turns later).
    ...(personality ? ['Stay yourself: ' + inCharacter(g.id, style, personality)] : []),
    ...(window.tablefolkSkills ? window.tablefolkSkills.promptLines(g) : []),
    ...(window.tablefolkCombat && (allowedFor(g).has('attack') || cfg.wielding || (cfg.hp!=null && cfg.hp<(cfg.maxHp??10))) ? [window.tablefolkCombat.selfLine(g)] : []),
    ...(quest ? ['Quest: ' + quest] : []),
    // mind.js: feelings, body, wants, goal and memories, kept by the game
    ...(mind ? window.tablefolkMind.cardLines(g) : (goal ? ['Current goal: ' + goal] : [])),
    // skills' state-card lines (trade: wares and prices, and what the customer's offer means)
    ...(window.tablefolkSkills ? window.tablefolkSkills.cardLines(g) : []),
    // books.js: the books it carries, by title, and give(title) (it answered from a book and did not know it had it)
    ...[window.tablefolkBooks?.cardLine?.(g)].filter(Boolean),
    ...(recentActs.length && !lean ? ['Your last few turns: ' + recentActs.join(' | ')] : []),
    // agency.js (guided, free): the time, the activities it may start with do(...), what it set out to do this turn
    ...(window.tablefolkAgency?.promptLines?.(g) || []),
    // a turn the game chose to think on (mind.js thinkNow): at the end, so the
    // cached prefix stays the same whether it thinks or not
    ...(cfg.thinking !== true && window.tablefolkMind?.thinkNow?.(g) ? ['This turn matters: think it through briefly (a few sentences), then stop. Your reply after thinking is commands only, as above.'] : []),
  ].join('\n');
  return { systemMessage: systemOverride(g, cfg, cmds) || systemMessage, commandReminder };
}
function updatePerceptionUI(){
  // The allowed commands (the selected character's own list, else the
  // shared one) may change outside the checkbox handlers (notably when an
  // APNG/local save is restored), so always synchronize the controls from the
  // authoritative command set before rendering the prompt.
  document.querySelectorAll('#allowedCommands input[data-command]').forEach(chk=>{
    chk.checked=allowedFor(state.selected).has(chk.dataset.command);
  });
  updateTurnUI();
  const out=document.getElementById('promptOut'); if(!out) return;
  const g=state.selected || (state.nextAgentId && state.characters.find(x=>x.id===state.nextAgentId)) || state.characters[0];
  if(!g){ out.textContent='No agent selected.'; return; }
  const cfg=getBrainConfig(g.id);
  const chatTestMode=document.getElementById('chatTestMode')?.checked;
  if (chatTestMode) {
    // In chat test mode, show bare conversation messages
    let text = `[AGENT: ${g.id}]\n\n`;
    text += `[SYSTEM] have a conversation. use the say command\n\n`;
    const hist = cfg.messages || [];
    for (const m of hist) {
      if (m.role === 'assistant' || (m.role === 'user' && !m.content.startsWith('SYSTEM RESULT:') && !m.content.startsWith('TABLEFOLK ') && !m.content.startsWith('SYSTEM:'))) {
        text += `[${m.role.toUpperCase()}] ${m.content}\n`;
      }
    }
    out.textContent = text;
    return;
  }
  const { systemMessage, commandReminder } = buildAgentPrompt(g, cfg);
  const hist = cfg.messages || [];
  let histText = '';
  for (const m of hist) { histText += `[${m.role.toUpperCase()}] ${m.content}\n`; }
  out.textContent=`[AGENT: ${g.id}]\n\n[SYSTEM]\n${systemMessage}\n\n${histText ? '--- MESSAGE HISTORY ---\n' + histText + '\n' : ''}[USER]\n${commandReminder}`;
}
window.getAgentPerception=(agentId=null,radius=7)=>buildVisiblePerception(agentId,radius);


function getBrainConfig(agentId){
  if(!state.brainConfigs.has(agentId)){
    const g=state.characters.find(x=>x.id===agentId);
    state.brainConfigs.set(agentId,{enabled:true,style:g?.style==='mage'?'helpful mage':'helpful character',personality:'helpful and friendly',goals:'help the user, follow instructions carefully, explore, interact with nearby objects',fireballTemptation:g?.traits?.fireball??20,chaos:1,recent:[],quest:'',goal:'',giveQuest:false,ttsEnabled:true,ttsVoiceId:'builtin:alba'});
  }
  return state.brainConfigs.get(agentId);
}
function setBrainConfig(agentId,cfg){
  const old=getBrainConfig(agentId);
  const next={...old,...(cfg||{})};
  state.brainConfigs.set(agentId,next);
  const g=state.characters.find(x=>x.id===agentId);
  if(g){ g.brain=next; if(g.traits) g.traits.fireball=Number(next.fireballTemptation ?? g.traits.fireball ?? 50); }
  return next;
}
function refreshAgentSelect(){
  const agent=document.getElementById('agentSelect');
  if(!agent) return;
  const prev=agent.value || state.selected?.id;
  agent.textContent='';
  state.characters.forEach(g=>{ const o=document.createElement('option'); o.value=g.id; o.textContent=g.id; agent.appendChild(o); });
  if(prev && state.characters.some(g=>g.id===prev)) agent.value=prev;
  agent.onchange=()=>selectCharacter(state.characters.find(g=>g.id===agent.value));
}
async function spawnCharacter(){
  const base=state.selected?.root?.position || new BABYLON.Vector3(0,0,0);
  const pos=new BABYLON.Vector3(clamp(Math.round(base.x+1+Math.random()*2),-14,14),.06,clamp(Math.round(base.z+1+Math.random()*2),-14,14));
  const id='folk'+state.nextSpawnId++;
  const palettes=[
    {hat:state.materials.hat1,belly:state.materials.belly1,dark:state.materials.foot},
    {hat:state.materials.hat2,belly:state.materials.belly2,dark:state.materials.foot},
    {hat:state.materials.hat3,belly:state.materials.belly3,dark:state.materials.foot,clay:state.materials.bot}
  ];
  const styles=['goblin','mushroom','bot'];
  let g;
  try{ g=await createGeneratedCritter(state.scene,id,pos); }
  catch(e){
    console.warn('generated rigged character failed; using procedural fallback',e);
    g=createCritter(state.scene,id,pos,pickRandom(palettes),pickRandom(styles));
  }
  setCharacterLogicalPosition(g,pos);
  setBrainConfig(id,{style:'helpful character',personality:'helpful and friendly',fireballTemptation:20,chaos:1});
  refreshAgentSelect(); selectCharacter(g); log('spawned character '+id); updatePerceptionUI(); saveWorldState(); return g;
}
function spawnProp(kind='crate'){
  const g=(state.nextAgentId && state.characters.find(x=>x.id===state.nextAgentId)) || state.selected || state.characters[0];
  const p=(g?.root?.position||BABYLON.Vector3.Zero()).add((g?.dir||new BABYLON.Vector3(0,0,-1)).scale(2));
  const x=clamp(Math.round(p.x),-14,14), z=clamp(Math.round(p.z),-14,14);
  let obj;
  if(kind==='barrel') obj=makeBarrel(state.scene,x,z);
  else if(kind==='wall') obj=makeBlock(state.scene,x,z,false);
  else if(kind==='door') obj=makeDoor(state.scene,x,z,{});
  else if(kind==='mushroom') obj=makeMushroom(state.scene,x,z);
  else if(kind==='lamp') obj=makeLamp(state.scene,x,z);
  else if(kind==='note') obj=makeNote(state.scene,x,z,'<h2>Note</h2><p>...</p>');
  else obj=makeCrate(state.scene,x,z);
  if(obj) state.target=obj; log('spawned '+kind+' at '+x+','+z); updatePerceptionUI(); saveWorldState(); return obj;
}
async function spawnAt(type, x, z) {
  x = clamp(Math.round(x), -15, 15);
  z = clamp(Math.round(z), -15, 15);
  if (String(type).startsWith('paint:')) {
    // Paint brush: clicking a cell already painted with this material erases it.
    const mat = type.slice(6), cur = paintAt(x, z);
    setPaint([{ x, z, mat: cur?.mat === mat ? 'none' : mat }]);
    updatePerceptionUI(); saveWorldState();
    return null;
  }
  let obj;
  if (type === 'critter') {
    const pos = new BABYLON.Vector3(x, .06, z);
    const id = 'folk' + state.nextSpawnId++;
    const palettes = [
      {hat:state.materials.hat1, belly:state.materials.belly1, dark:state.materials.foot},
      {hat:state.materials.hat2, belly:state.materials.belly2, dark:state.materials.foot},
      {hat:state.materials.hat3, belly:state.materials.belly3, dark:state.materials.foot, clay:state.materials.bot}
    ];
    const styles = ['goblin', 'mushroom', 'bot'];
    try{ obj=await createGeneratedCritter(state.scene,id,pos); }
    catch(e){
      console.warn('generated rigged character failed; using procedural fallback',e);
      obj=createCritter(state.scene,id,pos,pickRandom(palettes),pickRandom(styles));
    }
    setCharacterLogicalPosition(obj, pos);
    setBrainConfig(id, {style:'helpful character', personality:'helpful and friendly', fireballTemptation:20, chaos:1});
    refreshAgentSelect();
    selectCharacter(obj);
    log('spawned ' + id + ' at ' + x + ',' + z);
  } else if (type === 'barrel') {
    obj = makeBarrel(state.scene, x, z);
    log('spawned barrel at ' + x + ',' + z);
  } else if (type === 'wall') {
    obj = makeBlock(state.scene, x, z, false);
    log('spawned wall at ' + x + ',' + z);
  } else if (type === 'door') {
    obj = makeDoor(state.scene, x, z, {});
    log('spawned door at ' + x + ',' + z);
  } else if (type === 'mushroom') {
    obj = makeMushroom(state.scene, x, z);
    log('spawned mushroom at ' + x + ',' + z);
  } else if (type === 'lamp') {
    obj = makeLamp(state.scene, x, z);
    log('spawned lamp at ' + x + ',' + z);
  } else if (type === 'note') {
    obj = makeNote(state.scene, x, z, '<h2>Note</h2><p>...</p>');
    log('spawned note at ' + x + ',' + z);
  } else if (ITEM_CATALOG[type]) {
    obj = makeCatalogItem(state.scene, type, x, z);
    log('spawned ' + type + ' at ' + x + ',' + z);
  } else {
    obj = makeCrate(state.scene, x, z);
    log('spawned crate at ' + x + ',' + z);
  }
  updatePerceptionUI();
  saveWorldState();
  return obj;
}
// Toy-plastic finish: a glossy clear coat over the base material. This is
// what reads as "plastic miniature" on flat surfaces (the grass gets its
// sheen from its normal map; blocks and props have none).
// The glossy "plastic" finish is gone (2026-11-20): every caller gets the
// matte finish (look.js matte: own maps, roughness >= .55, no clear coat).
function plasticFinish(m){ return LOOK()?.matte(m) ?? m; }
// Characters: their own PBR maps (base colour, normal, metallic-roughness,
// AO), matte (look.js matte): roughness at least .55 (metals .3), no clear
// coat, moderate environment light.
function toyFinish(m){
  if(!(m instanceof BABYLON.PBRMaterial) || m._tfToy) return m;
  m._tfToy=true; m.maxSimultaneousLights=8;
  return LOOK()?.matte(m) ?? m;
}
// Dispose a material and its own textures, but not textures shared across
// materials: look.js gives every clay material the same detail-normal
// texture, and disposing it with one object stripped it from all the others.
function disposeOwnMaterial(m){
  if(!m) return;
  try{ if(m.detailMap) m.detailMap.texture=null; }catch{}
  try{ m.dispose(false,true); }catch{}
}
// ---- the player's avatar ----
// A critter-shaped body for the person at the keyboard: gold tint and a gold
// ring, no brain. It is kept out of state.characters (so it never takes LLM
// turns) but other characters see it in their perception as the player.
// Moves with WASD/arrows (screen-relative; in first person W/S walk, A/D
// turn) or by clicking the ground (pathfinding). V toggles first person.
// Player body: a KayKit adventurer by default, so it's clearly not a critter.
// People: KayKit adventurers, for the player and for characters ("model" in
// a scenario agent). 'woman' is the rogue in everyday clothes: the same
// palette texture recoloured (cream top, denim, dark shoes) and no cape.
const AVATAR_MODELS={rogue:'Rogue_Hooded.glb',knight:'Knight.glb',mage:'Mage.glb',ranger:'Ranger.glb',barbarian:'Barbarian.glb',woman:'Rogue.glb'};
// the chibi KayKit bodies stay reachable as <name>_classic (their plain names point at newer bodies in FIGURES, 2026-11-20)
for(const k of Object.keys(AVATAR_MODELS)) AVATAR_MODELS[k+'_classic']=AVATAR_MODELS[k];
const MODEL_LOOKS={woman:{texture:'rogue_modern.png?v=20261018a',hide:/Cape/}};
const PERSON_H=1.3;
// Voices: a character without "ttsVoiceId" gets one that fits its body
// (female or male), the same one every time for the same id. Genders and
// descriptions come from the server's /api/voices (set on its admin page),
// else these defaults.
const FEMALE_MODELS=new Set(['elf','woman','ranger','woman_classic','adventurer_woman','villager','witch','huntress','peasant_woman','swordswoman','sorceress','villager_woman','adventurer_woman_classic','villager_classic','witch_classic','huntress_classic','peasant_woman_classic']);
const VOICE_GENDER={alba:'female',azelma:'female',cosette:'female',eponine:'female',fantine:'female',javert:'male',jean:'male',marius:'male'};
fetch('/api/voices').then(r=>r.ok?r.json():null).then(d=>{ if(Array.isArray(d?.voices)){ window.TABLEFOLK_VOICES=d.voices; window.tablefolkTTS?.dispatchEvent(new Event('voiceschanged')); } }).catch(()=>{});
// The designed voice library (assets/voices/, tools/fal-voices.py): samples
// Pocket-TTS clones, named "pack:<id>"; preferred over the eight built-ins.
fetch(ASSET_BASE+'voices/voices.json').then(r=>r.ok?r.json():null).then(d=>{ if(Array.isArray(d)){ window.TABLEFOLK_PACK_VOICES=d.map(v=>({...v,id:'pack:'+v.id})); window.tablefolkTTS?.dispatchEvent(new Event('voiceschanged')); } }).catch(()=>{});
// which library voices suit a body (the rest of its gender when the model has no hint)
const VOICE_HINT={ swordswoman:['hero_young_f','thief_f'], adventurer_woman:['hero_young_f','thief_f'], sorceress:['sorceress_f','noble_f'], witch:['crone_f','sorceress_f'], huntress:['huntress_f'],
  villager_woman:['innkeeper_f','shy_f'], villager:['innkeeper_f','shy_f','farmer_m','tavern_m'], peasant_woman:['innkeeper_f','shy_f'], peasant:['farmer_m','tavern_m','scholar_m'], farmer:['farmer_m','tavern_m'],
  swordsman:['knight_m','squire_m','rogue_m'], adventurer:['knight_m','squire_m','rogue_m'], woodsman:['rogue_m','farmer_m'], wanderer:['rogue_m','farmer_m'], king:['king_m'], wizard:['wizard_m','scholar_m'], hooded:['hooded_x','villain_m'],
  knight:['knight_m','captain_m'], skeleton:['undead_m'], skeleton_classic:['undead_m'], skeleton_warrior:['undead_m'], skeleton_warrior_classic:['undead_m'], skeleton_farmer:['undead_m'], zombie:['undead_m'], ghost:['undead_m'], dragon:['dragon_m'], giant:['dragon_m'], troll:['dragon_m'], orc:['dragon_m'], orc_classic:['dragon_m'], demon:['dragon_m','villain_m'], mage:['wizard_m','scholar_m'], ranger:['huntress_f','rogue_m'], barbarian:['dwarf_m','captain_m'], rogue:['rogue_m','thief_f'], woman:['hero_young_f','innkeeper_f'] };
function defaultVoiceFor(id,model){
  const want=FEMALE_MODELS.has(model)?'female':'male';
  const all=window.TABLEFOLK_PACK_VOICES||[], hinted=(VOICE_HINT[String(model).replace(/_classic$/,'')]||[]).map(x=>'pack:'+x).filter(x=>all.some(v=>v.id===x));
  const packs=hinted.length ? hinted : all.filter(v=>v.gender===want).map(v=>v.id);
  const cat=window.TABLEFOLK_VOICES||Object.entries(VOICE_GENDER).map(([id,gender])=>({id,gender}));
  const pool=packs.length ? packs : cat.filter(v=>v.gender===want).map(v=>'builtin:'+v.id); if(!pool.length) return null;
  let h=0; for(const c of String(id)) h=(h*31+c.charCodeAt(0))>>>0;
  return pool[h%pool.length];
}
// Figures: Quaternius characters and monsters (assets/models/characters/
// quaternius/, CC0/CC-BY, see LICENSE.txt there). Each GLB brings its own
// clips; FIG_CLIPS maps them onto the KayKit clip names the rest of the code
// asks for (Idle_A, Walking_A, Melee_1H_Attack_Chop, Hit_A, Death_A, ...).
// h: standing height in cells; tint: recolour (kobold is a reddish goblin);
// lift: hover height for fliers.
const FIG_ASSET=ASSET_BASE+'models/characters/quaternius/';
const FIGURES={
  // Universal rig (tools/build-figures.sh): realistic proportions, a little taller
  peasant:{h:1.34}, hooded:{h:1.3}, farmer:{h:1.28}, wizard:{dir:'meshy',h:1.36,lift:-.02,grounded:true,v:'20261207a'}, wizard_classic:{file:'wizard',h:1.28,lift:.016,v:'20261109g'},
  // The main people are Meshy models made from JRPG concept art (tools/fal-character.py, 2026-10-25);
  // the old Quaternius ones stay as <name>_classic.
  swordswoman:{dir:'meshy',h:1.3,v:'20261101a'}, sorceress:{dir:'meshy',h:1.32,v:'20261101a'}, huntress:{dir:'meshy',h:1.3,v:'20261101a'}, villager_woman:{dir:'meshy',h:1.26,v:'20261101a'},
  swordsman:{dir:'meshy',h:1.36,v:'20261101a'}, wanderer:{dir:'meshy',h:1.36,v:'20261101a'},
  // the king (2026-10-30): an older king in red and gold; the Quaternius one stays as king_classic
  king:{dir:'meshy',h:1.38,v:'20261101a'}, king_classic:{file:'king',h:1.32},
  // more people and monsters made the same way (tools/fal-character.py, 2026-11-13)
  dwarf:{dir:'meshy',h:1.05,v:'20261114a'}, elf:{dir:'meshy',h:1.36,v:'20261114a'}, priest:{dir:'meshy',h:1.32,v:'20261114a'}, guard:{dir:'meshy',h:1.38,v:'20261114a'}, merchant:{dir:'meshy',h:1.3,v:'20261114a'}, minotaur:{dir:'meshy',h:1.9,v:'20261114a'}, ogre:{dir:'meshy',h:2.05,v:'20261115a'}, gnoll:{dir:'meshy',h:1.55,v:'20261115a'}, lich:{dir:'meshy',h:1.45,v:'20261115a'}, vampire:{dir:'meshy',h:1.38,v:'20261115a'}, cultist:{dir:'meshy',h:1.34,v:'20261115a'}, bandit:{dir:'meshy',h:1.34,v:'20261115a'}, gargoyle:{dir:'meshy',h:1.5,v:'20261115a'}, dark_knight:{dir:'meshy',h:1.45,v:'20261115a'}, lizardman:{dir:'meshy',h:1.45,v:'20261114a'}, werewolf:{dir:'meshy',h:1.6,v:'20261114a'}, mummy:{dir:'meshy',h:1.36,v:'20261114a'},
  adventurer_woman:{dir:'meshy',file:'swordswoman',h:1.3,v:'20261101a'}, witch:{dir:'meshy',file:'sorceress',h:1.32,v:'20261101a'}, peasant_woman:{dir:'meshy',file:'villager_woman',h:1.26,v:'20261101a'},
  villager:{dir:'meshy',file:'villager_woman',h:1.26,v:'20261101a'}, adventurer:{dir:'meshy',file:'swordsman',h:1.36,v:'20261101a'}, woodsman:{dir:'meshy',file:'wanderer',h:1.36,v:'20261101a'},
  woodsman_classic:{file:'woodsman',h:1.36}, huntress_classic:{file:'huntress',h:1.3}, peasant_woman_classic:{file:'peasant_woman',h:1.28},
  adventurer_classic:{file:'adventurer',h:1.3}, adventurer_woman_classic:{file:'adventurer_woman',h:1.24}, villager_classic:{file:'villager',h:1.22}, witch_classic:{file:'witch',h:1.3},
  skeleton:{dir:'meshy',h:1.3,v:'20261101a'}, skeleton_classic:{file:'skeleton',h:1.25,v:'20261022b'}, skeleton_warrior:{dir:'meshy',h:1.38,v:'20261101a'}, skeleton_warrior_classic:{file:'skeleton_warrior',h:1.26}, zombie:{dir:'meshy',h:1.34,v:'20261115a'}, zombie_classic:{file:'zombie',h:1.28}, goblin:{dir:'meshy',h:.95,v:'20261101a'}, goblin_classic:{file:'goblin',h:.9}, kobold:{dir:'meshy',h:.92,v:'20261115a'}, kobold_classic:{file:'goblin',h:.78,tint:[1.25,.62,.42]},
  troll:{dir:'meshy',h:2.15,v:'20261101a'}, skeleton_farmer:{dir:'meshy',h:1.32,v:'20261101a'}, orc:{dir:'meshy',file:'orc_warrior',h:1.5,v:'20261101a'}, orc_classic:{file:'orc',h:1.45},
  demon:{dir:'meshy',h:1.85,v:'20261115a'}, demon_classic:{file:'demon',h:1.55}, giant:{dir:'meshy',h:2.2,v:'20261115a'}, giant_classic:{file:'giant',h:2.1}, rat:{h:.32}, spider:{h:.5}, wolf:{dir:'animals',h:.78,v:'20261114b',gait:{walk:.66,run:2},ry:Math.PI}, bear:{dir:'animals',h:1.15,v:'20261121a'}, red_dragon:{dir:'animals',h:3.65,v:'20261119a'},   // Quaternius Animated Animal Pack (2026-11-13); the old wolf file's skinning was broken in Babylon
  // animals (Quaternius Animated Animal and Farm Animal packs, CC0): not hostile, no brain unless "talks": true (play.js ANIMALS)
  cow:{dir:'animals',h:1.3,v:'20261114b'}, bull:{dir:'animals',h:1.35,v:'20261122a'}, horse:{dir:'animals',h:1.6,v:'20261122a',big:false}, white_horse:{dir:'animals',h:1.6,v:'20261122a',big:false}, donkey:{dir:'animals',h:1.15,v:'20261122a'}, deer:{dir:'animals',h:1.25,v:'20261114b'}, stag:{dir:'animals',h:1.55,v:'20261122a',big:false}, fox:{dir:'animals',h:0.5,v:'20261114a'}, dog:{dir:'animals',h:0.6,v:'20261122a'}, husky:{dir:'animals',h:0.65,v:'20261122a'}, alpaca:{dir:'animals',h:1.5,v:'20261114a'}, pig:{dir:'animals',h:0.65,v:'20261122a',ry:Math.PI}, sheep:{dir:'animals',h:0.75,v:'20261114a'},
  // more monsters (Quaternius Ultimate Monsters and Animated Enemies, CC0)
  wyrmling:{h:1.0,v:'20261114a'}, imp:{dir:'meshy',h:.85,v:'20261115a'}, imp_classic:{file:'imp',h:0.9,v:'20261114a'}, mushroom_warrior:{h:1.0,v:'20261114a'}, bunny:{h:0.8,v:'20261114a'}, snake:{h:0.45,v:'20261114a'}, wasp:{h:0.6,v:'20261114a',lift:.45}, frog:{h:0.35,v:'20261114a'},
  bat:{h:.45,lift:.75}, dragon:{h:1.3,lift:.35}, ghost:{h:1.1,lift:.25}, slime:{h:.5},
  // the old chibi KayKit names point at newer bodies (look pass 3, 2026-11-20); the chibi ones are <name>_classic (AVATAR_MODELS)
  knight:{dir:'meshy',file:'guard',h:1.38,v:'20261114a'}, mage:{dir:'meshy',file:'wizard',h:1.36,lift:-.02,grounded:true,v:'20261207a'}, rogue:{dir:'meshy',file:'wanderer',h:1.36,v:'20261101a'},
  ranger:{dir:'meshy',file:'huntress',h:1.3,v:'20261101a'}, barbarian:{dir:'meshy',file:'swordsman',h:1.36,v:'20261101a'}, woman:{dir:'meshy',file:'villager_woman',h:1.26,v:'20261101a'},
};
const FIG_CLIPS={
  Idle_A:['Idle','Flying_Idle','Idle_Neutral','Flying','Idle_2'], Idle_B:['Idle_Neutral','Idle_2','Idle','Flying_Idle','Flying'],
  Walking_A:['Walk','Fast_Flying','Flying','Run','Running','Jump'], Running_A:['Run','Running','Gallop','Run_Arms','Fast_Flying','Flying','Walk'],
  Waving:['Wave','Yes','Talk'], Interact:['Interact','PickUp','Yes','Eating'], PickUp:['PickUp','Interact'], Cheering:['Yes','Wave','Dance'],
  Hit_A:['HitRecieve','HitReact','RecieveHit','Hit','Idle_HitReact_Left'], Hit_B:['HitRecieve_2','RecieveHit_2','Idle_HitReact_Right','HitRecieve','HitReact','Hit'],
  Death_A:['Death'],
  Melee_1H_Attack_Chop:['Attack_Headbutt','Sword_Slash','Sword','Weapon','Staff_Attack','Attack','Bite_Front','Headbutt','Punch_Right','Punch'],
  Melee_1H_Attack_Stab:['Attack_Headbutt','Sword_Slash','Sword','Weapon','Staff_Attack','Attack','Bite_Front','Headbutt','Punch_Right','Punch'],
  Melee_2H_Attack_Chop:['Attack_Headbutt','Sword_Slash','Sword','Weapon','Staff_Attack','Attack','Attack2','Headbutt','Punch'],
  // bare hands: a punch, or a shove (Interact: an arm put out) before the body's one 'Attack', which on the Meshy people is a sword's
  // swing (the dragon game's porter swung at a weapon stand with a sword he did not have, 2026-12-20)
  Melee_Unarmed_Attack_Punch_A:['Attack_Headbutt','Punch_Right','Punch','Interact','Attack','Bite_Front','Headbutt','Sword_Slash'],
  Melee_Unarmed_Attack_Kick:['Attack_Kick','Kick_Right','Kick_Left','Punch_Left','Attack2','Attack'],
  Ranged_Magic_Spellcasting:['Spell1','Spell2','Staff_Attack','Punch'], Ranged_Magic_Shoot:['Spell2','Spell1','Punch'],
  Throw:['Punch_Right','Punch','Attack'], Sit_Floor_Idle:['Sit','Duck','Crawl','Idle_Headlow'],
};
const isPersonModel=m=>!!(m && (AVATAR_MODELS[m] || FIGURES[m]));
// "CharacterArmature|CharacterArmature|Death|CharacterArmature|Dea" -> Death,
// "BatArmature|Bat_Flying" -> Flying
function figClipName(n){
  const seg=String(n).split('|').filter(s=>s && !/Armature/.test(s));
  return (seg[0]||n).replace(/^(Bat|Rat|Spider|Slime|Skeleton|Snake|Frog|Wasp)_/,'');
}
// A figure is sized from its rest pose, but its idle clip may put a foot lower
// (the wanderer's sank half a centimetre into the Oracle's rug). A few frames
// into the idle clip its lowest skinned vertex is measured (CPU skinning) and
// the model raised that much, never lowered, at most 6 cm.
// A soft dark patch under a figure's feet: light quality has no shadow maps,
// and without one boots seemed to stand in the floor (The Oracle's, on his
// rug). A child of the root, so it follows; drawn just above the floor and
// its rugs and runes. One shared texture and material.
function contactShadow(g,h){
  const sc=state.scene;
  if(!state.contactShadowMat || state.contactShadowMat._isDisposed || !state.contactShadowMat.opacityTexture?.getInternalTexture?.()){
    const S=128, tex=new BABYLON.DynamicTexture('contact_shadow_tex',S,sc,false), c=tex.getContext(), gr=c.createRadialGradient(S/2,S/2,0,S/2,S/2,S/2);
    gr.addColorStop(0,'rgba(0,0,0,.82)'); gr.addColorStop(.35,'rgba(0,0,0,.6)'); gr.addColorStop(.7,'rgba(0,0,0,.22)'); gr.addColorStop(1,'rgba(0,0,0,0)');
    c.fillStyle=gr; c.fillRect(0,0,S,S); tex.hasAlpha=true; tex.update();
    const m=new BABYLON.StandardMaterial('contact_shadow_mat',sc);
    m.opacityTexture=tex; m.diffuseColor=BABYLON.Color3.Black(); m.specularColor=BABYLON.Color3.Black(); m.emissiveColor=BABYLON.Color3.Black(); m.disableLighting=true; m.backFaceCulling=false; m.zOffset=-4;
    m.transparencyMode=BABYLON.Material.MATERIAL_ALPHABLEND; m.needDepthPrePass=false;
    state.contactShadowMat=m;
  }
  const k=g.root.scaling.x||1, d=BABYLON.MeshBuilder.CreateDisc(g.id+'_contact_shadow',{radius:Math.max(.18,h*.24)/k,tessellation:24},sc);
  d.rotation.x=Math.PI/2; d.parent=g.root; d.position.y=.012/k; d.material=state.contactShadowMat;
  d.isPickable=false; d.metadata={ownerId:g.id}; d.renderingGroupId=0; d.alphaIndex=1000;   // after floor glows and runes, so it darkens them too
  g.contactShadow=d;
}
// The skinned position of a few vertices (what getPositionData(true) does for
// all of them): the feet check follows a mesh's lowest vertices only. Skinning
// a whole figure on the CPU took ~2.3 ms, every 8th frame for two seconds.
const skinM=new BABYLON.Matrix(), skinT=new BABYLON.Matrix(), skinV=new BABYLON.Vector3();
function lowestSkinnedY(ms,c){
  const VB=BABYLON.VertexBuffer;
  c.p ||= ms.getVerticesData(VB.PositionKind); c.mi ||= ms.getVerticesData(VB.MatricesIndicesKind); c.mw ||= ms.getVerticesData(VB.MatricesWeightsKind);
  if(c.mie===undefined){ c.mie=ms.getVerticesData(VB.MatricesIndicesExtraKind)||null; c.mwe=ms.getVerticesData(VB.MatricesWeightsExtraKind)||null; }
  const bones=ms.skeleton.getTransformMatrices(ms), W=ms.getWorldMatrix(); let lo=Infinity;
  for(const v of c.idx){
    skinM.reset();
    for(let k=0;k<4;k++){ const w=c.mw[v*4+k]; if(w>0){ BABYLON.Matrix.FromFloat32ArrayToRefScaled(bones,Math.floor(c.mi[v*4+k]*16),w,skinT); skinM.addToSelf(skinT); } }
    if(c.mwe) for(let k=0;k<4;k++){ const w=c.mwe[v*4+k]; if(w>0){ BABYLON.Matrix.FromFloat32ArrayToRefScaled(bones,Math.floor(c.mie[v*4+k]*16),w,skinT); skinM.addToSelf(skinT); } }
    BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(c.p[v*3],c.p[v*3+1],c.p[v*3+2],skinM,skinV);
    BABYLON.Vector3.TransformCoordinatesToRef(skinV,W,skinV); if(skinV.y<lo) lo=skinV.y;
  }
  return lo;
}
let feetChecks=0;
// Figures stand on their feet in every clip they move in (2026-12-06; the owner
// saw a wizard's foot sink into the ground): each idle, walk, run and talk clip
// is measured on its own while it plays (every 8th frame, FEET_SAMPLES samples,
// after its first 12 frames of blending), and the body is raised by the dip
// below the floor that clip has, easing between clips as they blend. Only the
// idle clip used to be checked, once: wizard.glb's Walk dips 2.8 cm and its Run
// 6 cm (model units, ~1 and 2 cm in the game) lower than its Idle. The first
// sample skins every vertex and keeps each mesh's lowest ones (within 12 cm,
// the soles); the rest skin only those. Figures take turns (a different frame
// of the 8 each). Once every clip played is measured, only the easing runs.
// g.feetCheck: {lowestBelowRoot, raised} of the idle clip as before, and
// clips: {clip name: raised} for each clip measured.
const FEET_MODES=new Set(['idle','walk','run','panic','talk']), FEET_SAMPLES=16, FEET_MAX=.08;
function standOnFeet(g,inner,flier=false){
  const turn=feetChecks++%8, cache=new Map(), base=inner.position.y, V=new BABYLON.Vector3();
  const clips=new Map();   // AnimationGroup -> {lo, n, raise}
  let frames=0, cur=0, want=0, lastAg=null, since=0;
  g.feetCheck={lowestBelowRoot:null,raised:0,clips:{}};
  const sample=()=>{
    let lo=Infinity;
    for(const ms of g.root.getChildMeshes(false)){
      if(!ms.skeleton || !(ms.getTotalVertices?.()>0)) continue;   // hidden ones too: first person hides the player's body
      const c=cache.get(ms);
      if(c?.idx){ const y=lowestSkinnedY(ms,c)-g.root.position.y; if(y<lo) lo=y; continue; }
      const pos=ms.getPositionData(true,true); if(!pos) continue; const W=ms.getWorldMatrix(), ys=new Float32Array(pos.length/3);
      let mlo=Infinity;
      for(let i=0;i<pos.length;i+=3){ BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(pos[i],pos[i+1],pos[i+2],W,V); const rel=V.y-g.root.position.y; ys[i/3]=rel; if(rel<mlo) mlo=rel; }
      if(mlo<lo) lo=mlo;
      const idx=[]; for(let v=0;v<ys.length;v++) if(ys[v]<mlo+.12) idx.push(v);
      idx.sort((a,b)=>ys[a]-ys[b]); cache.set(ms,{idx:idx.slice(0,400)});
    }
    return lo;
  };
  const obs=state.scene.onAfterRenderObservable.add(()=>{
    frames++;
    if(!g.root || g.root.isDisposed?.() || g.defeated){ state.scene.onAfterRenderObservable.remove(obs); return; }
    const ag=g.activeRigAnim;
    if(ag!==lastAg){ lastAg=ag; since=0; }
    since++;
    const rec=ag && FEET_MODES.has(g.rigMode) ? (clips.get(ag) || clips.set(ag,{lo:Infinity,n:0,raise:0}).get(ag)) : null;
    // the raise this clip wants; a clip still being measured keeps the last one meanwhile
    if(rec) want=rec.n>=FEET_SAMPLES ? rec.raise : Math.max(want,rec.raise);
    if(Math.abs(want-cur)>1e-4){
      cur+=(want-cur)*Math.min(1,(state.scene.getEngine().getDeltaTime()||16)/1000*6); if(Math.abs(want-cur)<5e-4) cur=want;
      inner.position.y=base+cur/(g.root.scaling.y||1);
    }
    if(!rec || rec.n>=FEET_SAMPLES || since<12 || (frames+turn)%8) return;
    try{
      const lo=sample()-cur;   // below the root, without our raise
      if(!Number.isFinite(lo)) return;
      rec.n++; if(lo<rec.lo) rec.lo=lo;
      const sink=-rec.lo; rec.raise=sink>.002 ? Math.min(sink,FEET_MAX) : (!flier && sink<-.002 ? Math.max(sink,-FEET_MAX) : 0);
      if(rec.n===FEET_SAMPLES){
        g.feetCheck.clips[ag.name]=+rec.raise.toFixed(4);
        if(g.rigMode==='idle' && g.feetCheck.lowestBelowRoot==null){ g.feetCheck.lowestBelowRoot=+rec.lo.toFixed(4); g.feetCheck.raised=+rec.raise.toFixed(4); }
      }
    }catch(e){ console.warn('[figure] stand on feet',e); }
  });
}
async function createFigure(id,pos,model,label){
  const F=FIGURES[model], sc=state.scene;
  // dir: another folder under characters/ (meshy: made with Meshy via fal.ai, tools/fal-monster.py)
  // url: a body from a pack or package (bodies.js), any glTF/GLB; a data: URL (a world's own
  // character, the builder's "Import character") loads as a blob (dataModelUrl: its base64 has '/' in it)
  const res=F.url && /^data:/i.test(F.url) ? await BABYLON.SceneLoader.ImportMeshAsync('','',dataModelUrl(F.url),sc,null,'.glb')
    : F.url ? await BABYLON.SceneLoader.ImportMeshAsync('',F.url.slice(0,F.url.lastIndexOf('/')+1),F.url.slice(F.url.lastIndexOf('/')+1)+(F.url.includes('?')?'':'?v='+(F.v||'1')),sc)
    : await BABYLON.SceneLoader.ImportMeshAsync('',F.dir?ASSET_BASE+'models/characters/'+F.dir+'/':FIG_ASSET,(F.file||model)+'.glb?v='+(F.v||'20261022a'),sc);
  const root=new BABYLON.TransformNode(id,sc); root.position.copyFrom(pos);
  const importedRoot=res.meshes.find(m=>m.name==='__root__') || res.meshes[0];
  // like KayKit people: glTF front is +Z; zero yaw must face north (-Z)
  importedRoot.parent=root; importedRoot.position.set(0,0,0); importedRoot.rotationQuaternion=null; importedRoot.rotation.set(0,F.ry||0,0);   // ry: a model made facing another way
  for(const mesh of res.meshes){
    mesh.receiveShadows=true; mesh.isPickable=true; mesh.metadata={ownerId:id}; addShadow(mesh);
    const m=mesh.material; if(!m) continue;
    toyFinish(m);
    if(F.tint && m.albedoColor && !m._tfTinted){ m._tfTinted=true; m.albedoColor=m.albedoColor.multiply(new BABYLON.Color3(...F.tint)); }
  }
  // F.tint changes the shared materials of this file only for this spawn:
  // ImportMeshAsync gives every spawn its own copies.
  const clips={};
  for(const ag of res.animationGroups||[]){ ag.stop(); const n=figClipName(ag.name); if(!clips[n]) clips[n]=ag; }
  // every clip under its own name (the Meshy models carry about 40 KayKit
  // clips under their KayKit names: Sit_Chair_Idle, Lie_Idle, Chopping, ...,
  // tools/retarget-people.sh), then the figure's own clips under the names
  // the game asks for (a clip of the very name wins, except attacks: the
  // model's own Attack suits the weapon it was made with)
  const rigAnims={...clips};
  for(const [want,from] of Object.entries(FIG_CLIPS)){ if(clips[want] && !/^Melee_/.test(want)) continue; const hit=from.map(n=>clips[n]).find(Boolean); if(hit) rigAnims[want]=hit; }
  if(F.clips) window.tablefolkBodies?.mapClips(F,clips,rigAnims);   // a pack's or package's body: its own clip map
  // Meshy's action_id 0 "Idle" swings the torso and looks over both shoulders constantly;
  // dampen it toward its grounded frame-0 standing pose so characters stand calmly with subtle breathing.
  if(F.dir==='meshy' && rigAnims.Idle_A && !rigAnims.Idle_A._tfCalmed){
    const ag=rigAnims.Idle_A; ag._tfCalmed=true;
    for(const ta of ag.targetedAnimations||[]){
      const anim=ta.animation, keys=anim?.getKeys?.(); if(!keys || keys.length<2) continue;
      const nm=String(ta.target?.name||'').toLowerCase();
      const f=/head|neck/.test(nm) ? .08 : /hips|pelvis|spine|chest/.test(nm) ? .12 : /leg|foot|toe|thigh|calf|shin/.test(nm) ? .15 : .24;
      const base=keys[0].value;
      if(anim.dataType===BABYLON.Animation.ANIMATIONTYPE_QUATERNION && base?.clone){
        const b0=base.clone();
        anim.setKeys(keys.map(k=>({frame:k.frame,value:BABYLON.Quaternion.Slerp(b0,k.value,f)})));
      } else if(anim.dataType===BABYLON.Animation.ANIMATIONTYPE_VECTOR3 && base?.clone){
        const b0=base.clone();
        anim.setKeys(keys.map(k=>({frame:k.frame,value:BABYLON.Vector3.Lerp(b0,k.value,.15)})));
      }
    }
    ag.speedRatio=.7;
  }
  // size to its height in cells
  root.computeWorldMatrix(true);
  const bb=root.getHierarchyBoundingVectors(true,m=>m.isEnabled() && (m.getTotalVertices?.()||0)>0);
  const k=F.h/Math.max(.05,bb.max.y-bb.min.y); root.scaling.setAll(k);
  // big ones block all the squares under them (bigBodyAt): half length and
  // width and the centre's offset, in the body's own frame (it faces -z here).
  // big:false keeps a body to one square like a person: the rebuilt horses and stag are
  // .9-.95 half long since 2026-11-22 (true to their skeletons) and keep their old behaviour.
  const ex=(bb.max.x-bb.min.x)*k/2, ez=(bb.max.z-bb.min.z)*k/2;
  const footHalf=F.footprint ? [F.footprint[0]/2,F.footprint[1]/2,0,0] : F.big!==false && Math.max(ex,ez)>.8 ? [ex*.85,ez*.85,((bb.max.x+bb.min.x)/2-root.position.x)*k,((bb.max.z+bb.min.z)/2-root.position.z)*k] : null;
  importedRoot.position.y=(-(bb.min.y-root.position.y)+(F.lift||0)/k);
  const wide=Math.max(.4,Math.min(1.1,F.h*.55));
  const collider=BABYLON.MeshBuilder.CreateBox(id+'_collider',{width:wide,height:Math.max(.4,Math.min(1.4,F.h)),depth:wide},sc);
  collider.position.copyFrom(root.position); collider.position.y+=Math.min(1.4,F.h)/2; collider.isVisible=false; collider.metadata={ownerId:id};
  const agg=addBody(collider,'dynamic','BOX',1.25,{friction:.92,restitution:.02});
  agg?.body?.setMotionType?.(BABYLON.PhysicsMotionType.ANIMATED);
  const g={id,root,collider,agg,selected:false,anim:'idle',t:Math.random()*10,dir:new BABYLON.Vector3(0,0,-1),style:label||model,traits:{fireball:40,obedience:50},rigged:true,rigRoot:importedRoot,rigAnims,
    owned:{meshes:[...res.meshes],skeletons:[...(res.skeletons||[])],groups:[...(res.animationGroups||[])]},rigMode:null,activeRigAnim:null,cosmetic:{},logicalPos:new BABYLON.Vector3(pos.x,0,pos.z),charModel:model,figure:true,height:F.h,footHalf};
  // a model with a "mouth_open" morph target talks with it (wizard.glb: its
  // mouth and beard, tools/wizard-extras.mjs); updateMouth drives it
  const mouthTargets=res.meshes.flatMap(m=>{ const mtm=m.morphTargetManager; if(!mtm) return []; const out=[]; for(let i=0;i<mtm.numTargets;i++){ const t=mtm.getTarget(i); if(t.name==='mouth_open') out.push(t); } return out; });
  if(mouthTargets.length) g.mouth={influence:0,apply(){ for(const t of mouthTargets) t.influence=this.influence; }};
  playRig(g,'idle',true);
  if(!F.grounded) standOnFeet(g,importedRoot,(F.lift||0)>.05);
  contactShadow(g,F.h);
  state.characters.push(g);
  return g;
}
async function createPerson(id,pos,model,label){
  if(FIGURES[model]) return createFigure(id,pos,model,label);
  await initKayKitAnimationSources(state.scene);
  const g=await createKayKitCharacter(state.scene,id,pos,AVATAR_MODELS[model],label||model);
  // createKayKitCharacter turns the model half a turn (for an older convention),
  // which made people walk backwards: face it the way it moves.
  if(g.rigRoot) g.rigRoot.rotation.y=0;
  const look=MODEL_LOOKS[model], meshes=g.rigRoot?.getChildMeshes?.(false)||[];
  if(look?.hide) for(const m of meshes) if(look.hide.test(m.name)) m.setEnabled(false);
  if(look?.texture){
    const tex=new BABYLON.Texture(CHAR_ASSET+look.texture,state.scene,false,false);
    for(const mat of new Set(meshes.map(m=>m.material).filter(Boolean))){
      const old=mat.albedoTexture; mat.albedoTexture=tex; if(old && old!==tex) old.dispose();
    }
  }
  // Normalise height: KayKit's scale suits an older, bigger world (the rogue
  // came out ~2.8 tall next to ~1.0 characters). People: 1.3, a head taller.
  g.root.computeWorldMatrix(true);
  const bb=g.root.getHierarchyBoundingVectors(true,m=>m.isEnabled() && (m.getTotalVertices?.()||0)>0 && !/collider/.test(m.name));
  g.root.scaling.scaleInPlace(PERSON_H/Math.max(.2,bb.max.y-g.root.position.y));
  for(const m of meshes) toyFinish(m.material);
  g.charModel=model;
  state.scene.onAfterRenderObservable.addOnce(()=>{ try{ if(!g.root.isDisposed()) addPersonMouth(g); }catch(e){ console.warn('mouth failed',e); } try{ if(!g.root.isDisposed()) mergePersonParts(g); }catch(e){ console.warn('[merge] person',e); } });
  return g;
}
async function spawnPlayerAvatar(x=0,z=3,facing='n',model){
  removePlayerAvatar();
  model=model||state.avatarModel||'swordswoman';   // was the chibi rogue; the JRPG swordswoman is the default body now
  const pos=new BABYLON.Vector3(x,(state.terrainTopY??0),z);
  let g=null;
  if(isPersonModel(model)){
    try{ g=await createPerson('player',pos,model,'player'); }
    catch(e){ console.warn('KayKit avatar failed, using a critter body',e); }
  }
  if(!g){ g=await createGeneratedCritter(state.scene,'player',pos); model='critter'; }
  state.characters=state.characters.filter(o=>o!==g);
  g.isPlayer=true; g.avatarModel=model; state.playerAvatar=g; state.avatarModel=model;
  setCharacterLogicalPosition(g,new BABYLON.Vector3(x,0,z));
  const d=FACING_DIRS[String(facing||'n')[0]]||FACING_DIRS.n; setCharacterFacing(g,new BABYLON.Vector3(...d));
  for(const m of g.rigRoot?.getChildMeshes?.(false)||[]){
    m.metadata={...(m.metadata||{}),ownerId:'player'};
    if(model==='critter' && m.material?.albedoColor) m.material.albedoColor=new BABYLON.Color3(.98,.74,.40);
  }
  // eye height for first person, from the model's real size
  g.root.computeWorldMatrix(true);
  const bb=g.root.getHierarchyBoundingVectors(true,m=>m.isEnabled() && (m.getTotalVertices?.()||0)>0 && !/collider/.test(m.name));
  g.eyeHeight=(model!=='critter'?(g.height||PERSON_H):Math.max(.2,bb.max.y-g.root.position.y))*.88;
  const ring=BABYLON.MeshBuilder.CreateTorus('player_ring',{diameter:.95,thickness:.045,tessellation:40},state.scene);
  const rm=new BABYLON.StandardMaterial('player_ring_mat',state.scene); rm.emissiveColor=new BABYLON.Color3(1,.75,.25); rm.disableLighting=true; rm.alpha=.85;
  ring.material=rm; ring.isPickable=false; ring.parent=g.root; ring.position.y=.04/(g.root.scaling.y||1);
  g.playerRing=ring;
  setCameraArrowKeys(false);
  updateFirstPersonButton(); updatePerceptionUI();
  if(!window.TABLEFOLK_TABLETOP && !state.firstPerson) freeCameraStart();
  return g;
}
// The overview camera turns on the arrow keys by default. With an avatar the
// arrows walk it, and the camera swinging at the same time changed what
// "forward" meant mid-walk (up/down seemed swapped), so they only walk then.
function setCameraArrowKeys(on){
  const cam=state.camera; if(!cam) return;
  cam._tfKeys ||= {up:cam.keysUp.slice(),down:cam.keysDown.slice(),left:cam.keysLeft.slice(),right:cam.keysRight.slice()};
  cam.keysUp=on?cam._tfKeys.up.slice():[]; cam.keysDown=on?cam._tfKeys.down.slice():[];
  cam.keysLeft=on?cam._tfKeys.left.slice():[]; cam.keysRight=on?cam._tfKeys.right.slice():[];
}
function removePlayerAvatar(){
  const g=state.playerAvatar; if(!g) return;
  setCameraArrowKeys(true);
  if(state.firstPerson) setFirstPerson(false);
  try{ g.playerRing?.material?.dispose(); g.playerRing?.dispose(); }catch{}
  disposeCharacter(g); state.playerAvatar=null; state.cameraMode='overview'; if(state.camera) lockCamera(state.camera,false); window.tablefolkCutaway?.clear(); updateFirstPersonButton();
}
// One cell in a direction, unless blocked or off the edge (no accidental falls).
function playerStep(dir){
  const g=state.playerAvatar; if(!g || g.turnMove || g.falling || g.defeated || state.npcBusy) return false;
  // turn mode (modes.js): the squares left this turn, none while the others take theirs
  if(window.tablefolkModes?.blockStep?.()) return false;
  setCharacterFacing(g,dir);
  const lp=g.logicalPos||g.root.position, nx=Math.round(lp.x+dir.x), nz=Math.round(lp.z+dir.z);
  // a locked door opens if you carry its key (locks.js)
  const lock=window.tablefolkLocks?.lockedAt(nx,nz); if(lock && !window.tablefolkLocks.tryOpen(lock)) { emitBadge(g,'locked'); return false; }
  if(isBlocked(nx,nz) || !hasGroundAt(nx,nz) || bigBodyAt(nx,nz,g)) { emitBadge(g,'bonk'); return false; }
  startTurnMove(g,dir,Math.hypot(nx-lp.x,nz-lp.z)); g.anim='walk'; playRig(g,'walk',true);
  window.tablefolkModes?.stepTaken?.();
  setTimeout(()=>{ if(g.anim==='walk' && !g.turnMove){ g.anim='idle'; playRig(g,'idle',true); } },g.turnMove.dur*1000+120);
  state.followAvatar=true;
  window.tablefolkPlay?.acted('move');
  return true;
}
// Screen-relative cardinal direction: the camera's forward/right snapped to the grid.
function cameraCardinal(which){
  const cam=state.scene.activeCamera, f=cam.getForwardRay?cam.getForwardRay().direction:cam.getDirection(BABYLON.Axis.Z);
  // Babylon is left-handed: screen-right of a forward f is (f.z, 0, -f.x).
  let v=new BABYLON.Vector3(f.x,0,f.z); if(which==='right') v=new BABYLON.Vector3(f.z,0,-f.x); if(which==='back') v=v.scale(-1); if(which==='left') v=new BABYLON.Vector3(-f.z,0,f.x);
  return Math.abs(v.x)>Math.abs(v.z) ? new BABYLON.Vector3(Math.sign(v.x),0,0) : new BABYLON.Vector3(0,0,Math.sign(v.z));
}
// First person: the grid direction you are looking along. Movement keys use
// this, not the avatar's body (the body could lag the view: look around while
// a step was under way and W would then walk the way the body still faced).
function fpForward(){ const yx=Math.sin(state.fpYaw??0), yz=Math.cos(state.fpYaw??0); return Math.abs(yx)>Math.abs(yz) ? new BABYLON.Vector3(Math.sign(yx),0,0) : new BABYLON.Vector3(0,0,Math.sign(yz)); }
// First person: a quarter turn from where you are looking (it used to snap
// the view to the grid first, so a turn from a sideways look swung 40-130
// degrees); the body faces the grid direction nearest the new view.
function turnPlayer(sign){
  const g=state.playerAvatar; if(!g || g.turnMove) return;
  if(state.firstPerson){ fpUnzoom(); state.fpYaw=(state.fpYaw??0)-sign*Math.PI/2; setCharacterFacing(g,fpForward()); return; }
  const d=g.dir; setCharacterFacing(g,new BABYLON.Vector3(-d.z*sign,0,d.x*sign));
}
// First-person mouse look: left-drag to turn/tilt the view; the avatar turns
// to the nearest grid direction you're looking along. Right-drag orbits
// (fpOrbit, below).
function setupFirstPersonLook(){
  let drag=null, orb=null;
  canvas.addEventListener('pointerdown',e=>{
    if(!state.firstPerson) return;
    if(e.button===2) orb={x:e.clientX,y:e.clientY,started:false}; else drag={x:e.clientX,y:e.clientY};
  });
  window.addEventListener('pointerup',()=>{ drag=null; orb=null; });
  canvas.addEventListener('pointermove',e=>{
    if(state.firstPerson && orb && (e.buttons&2)){
      const dx=e.clientX-orb.x, dy=e.clientY-orb.y;
      if(!orb.started){
        if(Math.abs(dx)+Math.abs(dy)<4) return;   // a right-click, not a drag
        orb.started=true; const r=canvas.getBoundingClientRect(); fpOrbitStart(orb.x-r.left,orb.y-r.top);
      }
      orb.x=e.clientX; orb.y=e.clientY; fpOrbitTurn(dx,dy); return;
    }
    if(!state.firstPerson || !drag || !(e.buttons&1)) return;
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y; drag={x:e.clientX,y:e.clientY,moved:(drag.moved||0)+Math.abs(dx)+Math.abs(dy)};
    if(drag.moved>=3) fpUnzoom();   // turning unzooms first (eased; not on a click's jitter)
    const k=.0045*((fpCam?.fov||1)/1);   // slower when zoomed in
    state.fpYaw=(state.fpYaw??0)+dx*k; state.fpPitch=clamp((state.fpPitch??0)+dy*k,-1.25,1.25);
    const g=state.playerAvatar; if(g && !g.turnMove){ const yx=Math.sin(state.fpYaw), yz=Math.cos(state.fpYaw); setCharacterFacing(g,Math.abs(yx)>Math.abs(yz)?new BABYLON.Vector3(Math.sign(yx),0,0):new BABYLON.Vector3(0,0,Math.sign(yz))); }
  });
}
// First-person orbit (2026-12-06): right-drag turns the view about the point
// under the pointer where the drag began, like the free camera's left-drag
// (left-drag stays the mouse look). The camera leaves the eye: the pivot
// first slides to the middle of the screen (ORBIT_PAN_MS, eased), then the
// view turns rigidly about it; the wheel moves in and out from it; your body
// shows once the camera is clear of your head. state.fpYaw/fpPitch (where you
// look, where W walks, how the body faces) are left alone, so walking, a turn
// key, a look-drag or Escape bring the view back to your eyes (eased),
// looking where you looked before.
let fpOrbit=null;
const fpFwd=(yaw,pitch)=>new BABYLON.Vector3(Math.sin(yaw)*Math.cos(pitch),-Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
const fpRight=yaw=>new BABYLON.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
const fpUp=(yaw,pitch)=>new BABYLON.Vector3(Math.sin(yaw)*Math.sin(pitch),Math.cos(pitch),Math.cos(yaw)*Math.sin(pitch));
function fpOrbitStart(x,y){
  const g=state.playerAvatar; if(!fpCam || !g) return;
  fpZoom.goal=null;
  const cur=fpOrbit && !fpOrbit.back ? fpOrbit : null;
  // from where the camera is now (the eye, or an orbit already under way)
  const yaw=fpCam.rotation.y, pitch=fpCam.rotation.x, eye=fpCam.position.clone(), f=fpFwd(yaw,pitch);
  fpCam.getViewMatrix(true);
  let p=pivotUnderPointer(fpCam,x,y), depth=p?BABYLON.Vector3.Dot(p.subtract(eye),f):0;
  if(!p || !(depth>.15) || depth>80){ depth=cur?cur.dist:3; p=eye.add(f.scale(depth)); }
  // the pivot's offset across the view, in the camera's right/up (rigid under the turns)
  const off=eye.add(f.scale(depth)).subtract(p);
  fpOrbit={pivot:p,yaw,pitch,lo:Math.min(-.5,pitch),hi:Math.max(1.4,pitch),dist:depth,a0:BABYLON.Vector3.Dot(off,fpRight(yaw)),b0:BABYLON.Vector3.Dot(off,fpUp(yaw,pitch)),t0:performance.now(),
    fpYaw:cur?cur.fpYaw:state.fpYaw, fpPitch:cur?cur.fpPitch:state.fpPitch, feet:cur?cur.feet:g.root.position.clone(), back:null};
}
function fpOrbitTurn(dx,dy){
  const o=fpOrbit; if(!o || o.back) return;
  const SPEED=.008;   // as the free camera's orbit (setupPivotOrbit)
  o.yaw+=dx*SPEED; o.pitch=clamp(o.pitch+dy*SPEED,o.lo,o.hi);
}
function fpOrbitEnd(){ const o=fpOrbit; if(!o || o.back) return false; o.back={t0:performance.now(),pos:fpCam.position.clone(),yaw:fpCam.rotation.y,pitch:fpCam.rotation.x}; return true; }
// Each frame while orbiting (updateFirstPersonView): true when it posed the camera.
function fpOrbitPose(g,eye){
  const o=fpOrbit; if(!o) return false;
  const now=performance.now();
  if(!o.back && (state.fpYaw!==o.fpYaw || state.fpPitch!==o.fpPitch || fpHeld.size || g.turnMove || BABYLON.Vector3.Distance(g.root.position,o.feet)>.03)) fpOrbitEnd();
  if(o.back){
    const k=easeOutCubic(Math.min(1,(now-o.back.t0)/ORBIT_PAN_MS));
    fpCam.position.copyFrom(BABYLON.Vector3.Lerp(o.back.pos,eye,k));
    let d=(state.fpYaw??0)-o.back.yaw; d=Math.atan2(Math.sin(d),Math.cos(d));
    fpCam.rotation.set(o.back.pitch+((state.fpPitch??.08)-o.back.pitch)*k,o.back.yaw+d*k,0);
    if(k>=1){ fpOrbit=null; g.rigRoot?.setEnabled(false); return true; }
  } else {
    const left=1-easeOutCubic(Math.min(1,(now-o.t0)/ORBIT_PAN_MS));
    const f=fpFwd(o.yaw,o.pitch);
    const pos=o.pivot.subtract(f.scale(o.dist)).add(fpRight(o.yaw).scale(o.a0*left)).add(fpUp(o.yaw,o.pitch).scale(o.b0*left));
    pos.y=Math.max(pos.y,(state.terrainTopY??0)+.12);   // not under the ground
    fpCam.position.copyFrom(pos); fpCam.rotation.set(o.pitch,o.yaw,0);
  }
  // your body shows once the camera is out of your head
  g.rigRoot?.setEnabled(BABYLON.Vector3.Distance(fpCam.position,eye)>.6);
  return true;
}
// ---- walking with the keys (2026-12-03) ----
// Third person walks freely: W/A/S/D (or the arrows, or a gamepad's left
// stick) are added up into a direction relative to the camera (8 ways on the
// keys, any way on a stick), the avatar speeds up and slows down over about a
// tenth of a second, turns quickly to face where it goes, and slides along
// walls. Shift (or the stick pressed in) runs. It used to step a whole
// square at a time in the camera's four grid directions, easing to a stop at
// every square (an owner's report: "awkward and slow, maybe only four
// directions?"). Grid steps remain for turn-by-turn play and the tabletop
// (gridWalking), where squares are counted. First person: W/S walk along the
// view, A/D turn a quarter, Shift runs.
// Time-based: each frame moves speed x the real time since the last one (up
// to .3 s: a slow frame, the model busy on the GPU, no longer slows the walk),
// in sub-steps of at most .08 squares so a long frame never carries you
// through a wall. logicalPos is where you stand (not a square's centre);
// entering a new square is a move for play.js and modes.js as before.
const WALK={speed:3,run:5.2,accel:14,turn:16};
const fpHeld=new Set(), tpHeld=new Set();
const FP_KEYS={w:'fwd',arrowup:'fwd',s:'back',arrowdown:'back'};
const TP_KEYS={w:'fwd',arrowup:'fwd',s:'back',arrowdown:'back',a:'left',arrowleft:'left',d:'right',arrowright:'right'};
let walkShift=false;
// squares are counted (turns mode) or the board is a printed map: whole steps
const gridWalking=()=>!!window.TABLEFOLK_TABLETOP || window.tablefolkModes?.mode?.()==='turns';
// The first gamepad's left stick (dead zone .18) and run (stick pressed, or the right trigger).
function padInput(){
  let pads; try{ pads=navigator.getGamepads?.(); }catch{ return null; }
  const p=pads && [...pads].find(x=>x?.connected); if(!p) return null;
  let x=p.axes[0]||0, y=p.axes[1]||0; const m=Math.hypot(x,y);
  if(m<.18) return null;
  const k=Math.min(1,(m-.18)/.82)/m; x*=k; y*=k;
  return {x,y,run:!!(p.buttons[10]?.pressed || p.buttons[7]?.pressed)};
}
// Not into another body: within .55 of someone you stop, though you can always step away.
function walkOk(g,px,pz,fx,fz){
  if(isBlocked(px,pz) || !hasGroundAt(px,pz) || bigBodyAt(px,pz,g)) return false;
  for(const c of state.characters){
    if(c===g || c.defeated || !c.root || c.footHalf) continue;
    const q=bodyPos(c), d=Math.hypot(px-q.x,pz-q.z);
    if(d<.55 && d<Math.hypot(fx-q.x,fz-q.z)) return false;
  }
  return true;
}
// Walking straight at an anvil, a lamp post, a table's end or a door frame: things stand in whole squares and the keys go
// four ways, so there was nothing to slide along and you stood there (a player lost a quarter of an hour on an anvil).
// When the way on is free within ROUND squares to one side, you go round, on the nearer side. A wall is still a wall.
const ROUND=1.25;
function roundIt(g,x,z,ux,uz,step){
  let best=0;
  for(let o=.1; o<=ROUND+1e-6 && !best; o+=.1) for(const s of [g._roundSide||1,-(g._roundSide||1)]){
    const px=x-uz*o*s, pz=z+ux*o*s; let clear=walkOk(g,px+ux*.12,pz+uz*.12,px,pz) && walkOk(g,px+ux*.45,pz+uz*.45,px,pz);
    for(let k=.1; clear && k<=o+1e-6; k+=.1) clear=walkOk(g,x-uz*k*s,z+ux*k*s,x,z);
    if(clear){ best=s; break; }
  }
  if(!best) return null; g._roundSide=best;
  const nx=x-uz*step*best, nz=z+ux*step*best; return walkOk(g,nx,nz,x,z)?{x:nx,z:nz}:null;
}
// Move the avatar by a velocity (squares/s) for dt seconds; returns how far it went ({dx, dz, d}).
function moveAvatar(g,vx,vz,dt){
  const lp=g.logicalPos||g.root.position; let x=lp.x, z=lp.z;
  const n=Math.max(1,Math.ceil(Math.hypot(vx,vz)*dt/.08)), sx=vx*dt/n, sz=vz*dt/n;
  for(let i=0;i<n;i++){
    const x0=x, z0=z; if(sx && walkOk(g,x+sx,z,x,z)) x+=sx; if(sz && walkOk(g,x,z+sz,x,z)) z+=sz;
    const l=Math.hypot(sx,sz); if(l && ((x-x0)*sx+(z-z0)*sz)/l<l*.3){ const r=roundIt(g,x,z,sx/l,sz/l,l); if(r){ x=r.x; z=r.z; } }
  }
  const dx=x-lp.x, dz=z-lp.z, moved={dx,dz,d:Math.hypot(dx,dz)};
  if(!moved.d){
    // a locked door ahead opens if you carry its key (locks.js); asked once a second
    const l=Math.hypot(vx,vz)||1, lock=window.tablefolkLocks?.lockedAt(Math.round(x+vx/l*.9),Math.round(z+vz/l*.9));
    if(lock && !(performance.now()-(g._lockTry||0)<1000)){ g._lockTry=performance.now(); window.tablefolkLocks.tryOpen(lock); }
    return moved;
  }
  setCharacterLogicalPosition(g,new BABYLON.Vector3(x,0,z));
  state.followAvatar=true;
  // entering a new square is a move (play.js): nearby characters act; turns mode counts it
  const cell=Math.round(x)+','+Math.round(z);
  if(g.walkCell!==cell){ const was=g.walkCell; g.walkCell=cell; if(was){ window.tablefolkModes?.stepTaken?.(); window.tablefolkPlay?.acted('move'); } }
  return moved;
}
// The walk or run clip, its pace matched to the speed; idle when stopped.
function walkClip(g,v){
  if(v>.25){
    const mode=v>WALK.speed*1.2?'run':'walk';
    if(!g.keyWalking || g.anim!=='walk' || g.rigMode!==mode){ g.keyWalking=true; g.anim='walk'; playRig(g,mode,true); }
    const ag=g.activeRigAnim; if(ag) ag.speedRatio=mode==='run'?clamp(v/WALK.run,.8,1.3):clamp(v/2.6,.6,1.4);
  } else if(g.keyWalking){ g.keyWalking=false; if(g.anim==='walk'){ g.anim='idle'; playRig(g,'idle',true); } }
}
// A click with an avatar (pointerup): an attack, like F, at a foe clicked or
// the nearest one in reach (a swing at the air with nobody there, facing the
// click). Not when the click is for something else: a thing with a use, a
// character who is not a foe (selected as before). -> true when it attacked.
function clickAttack(av,pick,owner){
  const C=window.tablefolkCombat, P=window.tablefolkPlay; if(!C || av.defeated || av.falling) return false;
  const who=owner && state.characters.find(c=>c.id===owner);
  if(who && !who.defeated && !(P?.isHostile?.(who) || who._threat || P?.hostileTarget?.(who))) return false;
  if(!who && P?.clickedThing?.(pick)) return false;
  if(state.npcBusy){ window.tablefolkToast?.('wait: the others are taking their turn'); return true; }
  if(!who && pick.pickedPoint && !state.firstPerson){ const d=new BABYLON.Vector3(pick.pickedPoint.x-av.root.position.x,0,pick.pickedPoint.z-av.root.position.z); if(d.lengthSquared()>.04) try{ setCharacterFacing(av,d.normalize()); }catch{} }
  const near=who && Math.hypot(who.root.position.x-av.root.position.x,who.root.position.z-av.root.position.z)<=(C.REACH??1.6);
  C.attack(av,near?who.id:'');
  return true;
}
// A walk's clip at the walk's pace (2026-12-12), for bodies that say how fast
// their clips cover ground ("gait": {"walk": .8, "run": 2.4}, cells/s at normal
// speed; bodies.js, FIGURES): the run clip when the move is too fast for the
// walk (the dire wolf gallops), played as fast as the ground goes by, easing
// with the move. Without it a wolf's legs stepped at a quarter of its speed:
// it skated, and looked to walk backwards. turnMove only (paths, steps).
function gaitSync(g,u){
  const tm=g.turnMove, G=FIGURES[g.charModel]?.gait;
  if(!G || !g.rigged || tm.held || (g.anim!=='walk' && g.rigMode!=='walk' && g.rigMode!=='run')) return;
  if(tm.gait==null){
    const dist=tm.total ?? BABYLON.Vector3.Distance(tm.start,tm.end);
    tm.v=dist/Math.max(.05,tm.dur);   // cells per world second (the clips run on world time too)
    const run=G.run && g.rigAnims?.Running_A && g.rigAnims.Running_A!==g.rigAnims.Walking_A;
    tm.gait=run && tm.v>G.walk*1.6 ? 'run' : 'walk'; tm.nat=G[tm.gait]||G.walk;
  }
  if(g.rigMode!==tm.gait && (g.rigMode==='walk'||g.rigMode==='run')) playRig(g,tm.gait,true);
  const ag=g.activeRigAnim; if(ag && g.rigMode===tm.gait) ag.speedRatio=clamp(tm.v/tm.nat*Math.max(.45,6*u*(1-u)),.4,2.2);
}
function fpWalk(g,dt){
  const sign=(fpHeld.has('fwd')?1:0)-(fpHeld.has('back')?1:0);
  if(!sign || g.turnMove || g.falling || !state.firstPerson || g.defeated || state.npcBusy || window.tablefolkModes?.blockStep?.()){ walkClip(g,0); return; }
  const yaw=state.fpYaw??0, v=(walkShift?WALK.run:WALK.speed)*sign;
  const moved=moveAvatar(g,Math.sin(yaw)*v,Math.cos(yaw)*v,dt);
  walkClip(g,moved.d/Math.max(dt,1e-3));
}
// The way the keys and stick ask to go, in the world (length 0-1), or null.
function tpWish(){
  let f=(tpHeld.has('fwd')?1:0)-(tpHeld.has('back')?1:0), r=(tpHeld.has('right')?1:0)-(tpHeld.has('left')?1:0), run=walkShift;
  const pad=padInput(); if(pad){ f-=pad.y; r+=pad.x; run||=pad.run; }
  const m=Math.hypot(f,r); if(m<1e-3) return null;
  const k=Math.min(1,m)/m; f*=k; r*=k;
  const cam=state.scene?.activeCamera; if(!cam) return null;
  const d=cam.getDirection(BABYLON.Axis.Z); let fx=d.x, fz=d.z, fl=Math.hypot(fx,fz);
  if(fl<1e-3){ fx=-Math.cos(cam.alpha||0); fz=-Math.sin(cam.alpha||0); fl=1; }   // straight down: the orbit's heading
  fx/=fl; fz/=fl;
  // Babylon is left-handed: screen-right of a forward f is (f.z, 0, -f.x)
  return {x:fx*f+fz*r, z:fz*f-fx*r, run};
}
function tpWalk(g,dt){
  const vel=g.walkVel||(g.walkVel={x:0,z:0});
  const free=!state.firstPerson && !gridWalking();
  const wish=free && !g.falling && !g.defeated && !state.npcBusy ? tpWish() : null;
  // a key or the stick takes over from a click's walk under way
  if(wish && g.turnMove){ const p=g.root.position; delete g.turnMove; setCharacterLogicalPosition(g,new BABYLON.Vector3(p.x,0,p.z)); }
  if(!free || g.turnMove || g.falling || g.defeated){ vel.x=vel.z=0; if(g.turnMove) g.keyWalking=false; else if(!state.firstPerson) walkClip(g,0); return; }
  // setting off after a long frame (the picture held while a model answered): no leap
  if(wish && !vel.x && !vel.z) dt=Math.min(dt,1/30);
  const top=wish?(wish.run?WALK.run:WALK.speed):0, k=1-Math.exp(-WALK.accel*dt);
  vel.x+=((wish?wish.x*top:0)-vel.x)*k; vel.z+=((wish?wish.z*top:0)-vel.z)*k;
  if(!wish && Math.hypot(vel.x,vel.z)<.15){ vel.x=vel.z=0; walkClip(g,0); return; }
  if(wish){
    // the body turns quickly to the way you go (bodyYaw); g.dir, which the game logic reads, is the nearest of the eight
    const a=Math.atan2(wish.x,wish.z), s=Math.round(a/(Math.PI/4))*Math.PI/4;
    setCharacterFacing(g,new BABYLON.Vector3(Math.round(Math.sin(s)),0,Math.round(Math.cos(s))));
    g._walkYaw={yaw:Math.atan2(-wish.x,-wish.z),dir:g.dir.clone()}; g._faceAt=null;
    g._wishDir=Math.abs(wish.x)>Math.abs(wish.z)?new BABYLON.Vector3(Math.sign(wish.x),0,0):new BABYLON.Vector3(0,0,Math.sign(wish.z));
  } else g._wishDir=null;
  const moved=moveAvatar(g,vel.x,vel.z,dt);
  // blocked: the speed is what you actually moved, each way (along a wall you slide on at its share)
  const it=1/Math.max(dt,1e-3); if(Math.abs(moved.dx*it)<Math.abs(vel.x)) vel.x=moved.dx*it; if(Math.abs(moved.dz*it)<Math.abs(vel.z)) vel.z=moved.dz*it;
  walkClip(g,moved.d*it);
}
// The way the player is pushing, snapped to the grid (scenario.js: walking off the board's edge), or null.
window.tablefolkHeldDir=()=>{
  const g=state.playerAvatar; if(!g) return null;
  if(state.firstPerson) return fpHeld.has('fwd')?fpForward():null;
  return !gridWalking() && (tpHeld.size || padInput()) ? g._wishDir||null : null;
};
// Is the player walking with the keys (or a stick) now? The render loop keeps some frames for it.
const playerKeyWalking=()=>!!state.playerAvatar && (fpHeld.size>0 || tpHeld.size>0 || state.playerAvatar.keyWalking || !!state.playerAvatar.turnMove);
// Turn-by-turn play and the tabletop: a key held down walks on, step after
// step, with no stop between them (each step starts as the last one ends).
function continueHeldStep(g){
  if(g!==state.playerAvatar || state.firstPerson || !tpHeld.size || !gridWalking()) return;
  const act=[...tpHeld].pop(); setTimeout(()=>{ if(!g.turnMove && tpHeld.has(act)) playerStep(cameraCardinal(act)); },0);
}
function setupPlayerControls(){
  window.addEventListener('keyup',e=>{ walkShift=e.shiftKey; const k=e.key.toLowerCase(), a=FP_KEYS[k]; if(a) fpHeld.delete(a); const t=TP_KEYS[k]; if(t) tpHeld.delete(t); });
  window.addEventListener('blur',()=>{ fpHeld.clear(); tpHeld.clear(); walkShift=false; });
  window.addEventListener('keydown',e=>{
    walkShift=e.shiftKey;
    const g=state.playerAvatar; if(!g) return;
    const tag=(e.target?.tagName||'').toLowerCase();
    // the arrow keys walk while the chat box is empty: say something, then walk on while the reply comes
    const emptyChat=e.target?.id==='chatInput' && !e.target.value && /^Arrow/.test(e.key);
    if(!emptyChat && (tag==='input'||tag==='textarea'||tag==='select'||e.target?.isContentEditable||e.ctrlKey||e.metaKey||e.altKey)) return;
    const k=e.key.toLowerCase();
    if(k==='v'){ setFirstPerson(!state.firstPerson); e.preventDefault(); return; }
    if(k==='c'){ toggleCameraMode(); e.preventDefault(); return; }
    const act=TP_KEYS[k]; if(!act) return;
    e.preventDefault();
    if(state.firstPerson){
      if(act==='left') return turnPlayer(1);
      if(act==='right') return turnPlayer(-1);
      fpHeld.add(act); return;   // walked each frame in updateFirstPersonView
    }
    tpHeld.delete(act); tpHeld.add(act);   // the latest key leads (grid steps)
    if(gridWalking() && !e.repeat) playerStep(cameraCardinal(act));   // else walked each frame (tpWalk)
  });
}
// ---- first-person view ----
let fpCam=null;
function setFirstPerson(on){
  state.zoomHome=null; state.followOffset=null; fpZoom.goal=null; fpUnzoomAnim=null; fpOrbit=null;
  const sc=state.scene, g=state.playerAvatar; if(!sc) return;
  if(on && !g) return;
  state.firstPerson=!!on;
  if(on){
    window.tablefolkCutaway?.clear();
    if(!fpCam){
      fpCam=new BABYLON.UniversalCamera('fp_cam',new BABYLON.Vector3(0,1,0),sc);
      fpCam.minZ=.05; fpCam.maxZ=600; fpCam.fov=1.0; fpCam.inputs.clear();
      // spatial audio and bubbles read camera.target
      Object.defineProperty(fpCam,'target',{get:()=>fpCam.getTarget(),configurable:true});
    }
    // the way the body faces (walking freely it is not on the grid)
    { const ry=g.root?.rotation?.y; state.fpYaw=ry!=null?Math.atan2(-Math.sin(ry),-Math.cos(ry)):Math.atan2(g.dir.x,g.dir.z); } state.fpPitch=.08;
    fpCam.rotation.set(state.fpPitch,state.fpYaw,0); fpCam.fov=1.0;
    try{ state.camera.detachControl(); }catch{}
    // The post-process pipelines (bloom/grading, SSAO) are attached to the
    // overview camera and kept drawing its view; move them over.
    const mgr=sc.postProcessRenderPipelineManager;
    for(const name of Object.keys(mgr?._renderPipelines||{})){ try{ mgr.detachCamerasFromRenderPipeline(name,state.camera); mgr.attachCamerasToRenderPipeline(name,fpCam); }catch(e){ console.warn('pipeline switch',name,e); } }
    sc.activeCamera=fpCam;
    g.rigRoot?.setEnabled(false); if(g.playerRing) g.playerRing.setEnabled(false);
  } else {
    const mgr=sc.postProcessRenderPipelineManager;
    if(fpCam) for(const name of Object.keys(mgr?._renderPipelines||{})){ try{ mgr.detachCamerasFromRenderPipeline(name,fpCam); mgr.attachCamerasToRenderPipeline(name,state.camera); }catch(e){ console.warn('pipeline switch',name,e); } }
    sc.activeCamera=state.camera;
    try{ state.camera.attachControl(canvas,true); }catch{}
    if(g){ g.rigRoot?.setEnabled(true); g.playerRing?.setEnabled(true); }
    fpHeld.clear();
    // Free walking leaves you between cells: in grid play (turns, tabletop), step onto the nearest one.
    const lp=g?.logicalPos, cx=lp&&Math.round(lp.x), cz=lp&&Math.round(lp.z);
    if(lp && gridWalking() && !g.turnMove && (Math.abs(lp.x-cx)>.01 || Math.abs(lp.z-cz)>.01)){
      const keep=g.dir.clone();
      if(cellPassable(cx,cz)) startTurnMove(g,new BABYLON.Vector3(cx-lp.x,0,cz-lp.z).normalize(),Math.hypot(cx-lp.x,cz-lp.z));
      setCharacterFacing(g,keep);
    } else if(g) setCharacterFacing(g,g.dir);
  }
  updateFirstPersonButton();
}
function updateFirstPersonView(dt){
  const g=state.playerAvatar; if(!state.firstPerson || !g || !fpCam) return;
  const s=g.root.scaling.y||.87, p=g.root.position;
  const eye=new BABYLON.Vector3(p.x,p.y+(g.eyeHeight||.92*s/.87),p.z);
  fpWalk(g,dt);
  // The body faces where you look (exactly; g.dir keeps the grid direction
  // the game logic uses).
  if(!g.turnMove){ const f=fpForward(); if(f.x!==g.dir.x || f.z!==g.dir.z) setCharacterFacing(g,f); g.root.rotation.y=Math.atan2(-Math.sin(state.fpYaw??0),-Math.cos(state.fpYaw??0)); }
  if(fpOrbitPose(g,eye)) return;   // right-drag orbit (or its way back to the eye)
  fpCam.position.copyFrom(eye);
  // Look direction is free (mouse drag); the avatar faces its grid-snapped
  // version, so W walks where you look.
  let d=(state.fpYaw??0)-fpCam.rotation.y; d=Math.atan2(Math.sin(d),Math.cos(d));
  fpCam.rotation.y+=d*Math.min(1,dt*14);
  fpCam.rotation.x+=((state.fpPitch??.08)-fpCam.rotation.x)*Math.min(1,dt*14);
}
function updateFirstPersonButton(){
  const b=document.getElementById('firstPersonBtn'); if(!b) return;
  const row=document.getElementById('viewBtns'); if(row) row.hidden=!state.playerAvatar;
  b.classList.toggle('active',!!state.firstPerson);
  const c=document.getElementById('cameraModeBtn');
  if(c){ const free=state.cameraMode!=='follow' && !state.firstPerson, next=nextCameraView(); c.classList.toggle('active',free); c.querySelector('span').textContent={follow:'follow camera',first:'first person',overview:'free camera'}[next]; c.title={follow:'follow camera: centred on you, drag to turn it',first:'first person: through your avatar\'s eyes (drag to look, right-drag to orbit)',overview:'free camera: drag to orbit, wheel to zoom'}[next]+' (C cycles free, follow, first person)'; }
  b.title=state.firstPerson?'back to the overview (C or V)':'see through your avatar\'s eyes (C cycles to it; V too)';
  b.querySelector('span')&&(b.querySelector('span').textContent=state.firstPerson?'overview':'first person');
}
// Player chat appears as a bubble over the avatar (no voice, no history).
// the answer also stands in the chat box, where the player is looking: over the head it fades to a small tab, and the
// speaker may be off screen (a first player opened Messages to learn they had been answered, QA 2026-12-19)
const ANSWER={from:null,until:0};
window.addEventListener('tablefolk-player-chat',e=>{ ANSWER.from=e.detail?.agentId||null; ANSWER.until=performance.now()+60000; const el=document.getElementById('chatAnswer'); if(el) el.hidden=true; });
window.addEventListener('tablefolk-say',e=>{
  const d=e.detail||{}; if(!d.voiced || d.agentId!==ANSWER.from || performance.now()>ANSWER.until || !d.text.trim()) return;
  let el=document.getElementById('chatAnswer');
  if(!el){ const dock=document.getElementById('chatDock'), row=document.getElementById('chatInput')?.parentElement; if(!dock||!row) return; el=document.createElement('div'); el.id='chatAnswer'; el.setAttribute('aria-live','polite'); (row.parentElement===dock?dock:row.parentElement).insertBefore(el,row); }
  const who=document.createElement('b'); who.textContent=d.agentId+': '; el.replaceChildren(who,d.text.slice(0,280)); el.hidden=false;
  clearTimeout(ANSWER.t); ANSWER.t=setTimeout(()=>{ el.hidden=true; },Math.max(15000,d.text.length*120));
});
window.addEventListener('tablefolk-player-chat',e=>{
  const g=state.playerAvatar, to=state.characters.find(c=>c.id===e.detail?.agentId);
  if(to && g){ to._heard={who:g,at:performance.now()}; if(!to.turnMove) faceToward(to,g); faceToward(g,to,4000); }
  if(!g) return;
  showSpeechBubble(g,String(e.detail?.text||''),{cls:'player-bubble'});
});
// Two cameras with an avatar (C switches; V is first person):
// 'overview' (the default), the free camera over the board (drag to orbit),
// easing after the avatar when it moves; every wall stands at half height
// there (cutaway.js), so no one is hidden behind one.
// 'follow', Diablo-like: it starts high, looking north from the south at a
// steep angle, and stays centred on the avatar; left-drag turns it about the
// avatar (any heading, the free camera's tilt limits) and the angle you choose
// stays while it follows, and the next time you come back to it. The keys
// walk along the view (cameraCardinal). Walls between it and the avatar drop
// to a low stub (cutaway.js) while it looks from the south; turned elsewhere,
// every wall stands at half height, as with the free camera. The wheel zooms (2.5-30).
const FOLLOW={alpha:Math.PI/2,beta:.78,radius:16,min:2.5,max:30,height:.6};
const FREE={lowerBetaLimit:.22,upperBetaLimit:1.42,panningSensibility:60};
function lockCamera(cam,on){
  cam.lowerAlphaLimit=cam.upperAlphaLimit=null; Object.assign(cam,FREE);
  if(on) cam.panningSensibility=0;   // the target is the avatar's
}
function followCameraStart(){
  state.zoomHome=null; state.followOffset=null;
  const g=state.playerAvatar, cam=state.camera; if(!g || !cam) return;
  state.cameraMode='follow';
  const p=g.root.position;
  lockCamera(cam,true); cam.setTarget(new BABYLON.Vector3(p.x,FOLLOW.height,p.z),false,false,true); cam.alpha=state.followAlpha??FOLLOW.alpha; cam.beta=state.followBeta??FOLLOW.beta; cam.radius=state.followRadius||FOLLOW.radius;
  updateFirstPersonButton();
}
function freeCameraStart(){
  state.zoomHome=null; state.followOffset=null;
  const cam=state.camera; if(!cam) return;
  state.cameraMode='overview'; lockCamera(cam,false); window.tablefolkCutaway?.clear();
  // a good part of the board, not all of a big one, eased onto the avatar
  cam.radius=Math.min(cam.upperRadiusLimit,19); cam.beta=.95; state.followAvatar=!!state.playerAvatar;
  updateFirstPersonButton();
}
// C and the camera button: first person -> free, free -> follow, follow -> free.
// C cycles the three views: free -> follow -> first person -> free.
function nextCameraView(){ return state.firstPerson?'overview':state.cameraMode==='follow'?'first':'follow'; }
function toggleCameraMode(){
  const next=nextCameraView();
  if(next==='first'){ setFirstPerson(true); window.tablefolkToast?.('camera: first person, drag to look, right-drag to orbit (C for the free camera)'); return; }
  if(state.firstPerson) setFirstPerson(false);
  if(next==='overview') freeCameraStart(); else followCameraStart();
  updateFirstPersonButton();
  window.tablefolkToast?.(next==='follow'?'camera: following you, drag to turn (C for first person)':'camera: free, drag to turn (C to follow)');
}
// The scenario's "view" (scenario.js): 'overview' (the free camera), 'follow' or 'first'.
function getCameraView(){ return state.firstPerson?'first':state.cameraMode==='follow'?'follow':'overview'; }
function setCameraView(v){
  if(!state.playerAvatar || window.TABLEFOLK_TABLETOP || v===getCameraView()) return;
  if(v==='first') return setFirstPerson(true);
  if(state.firstPerson) setFirstPerson(false);
  if(v==='follow') followCameraStart(); else if(state.cameraMode==='follow') freeCameraStart();
  updateFirstPersonButton();
}
// The follow and free cameras keep their eye out of every kit house but the one you are in (2026-12-20; the owner
// zoomed, turned and tilted the camera beside a house and saw into it: the eye had gone through its wall).
// buildings.js eye() gives the distance to use; the radius you chose is kept (_eyeWant) and comes back, eased, once
// the way is clear. The cutaway and the ghosting of houses in the way: cutaway.js kitBox, buildings.js ghost.
function followAvatarCamera(dt){
  const cam=state.camera, on=!!(state.playerAvatar && cam && !state.firstPerson && state.scene?.activeCamera===cam && cam.mode!==BABYLON.Camera.ORTHOGRAPHIC_CAMERA && window.tablefolkBuildings?.eye);
  if(on && state._eyeSet!=null && state._eyeWant!=null && Math.abs(cam.radius-state._eyeSet)<1e-4) cam.radius=state._eyeWant;
  followAvatarCamera0(dt);
  if(on) keepEyeOut(cam,dt);
}
function keepEyeOut(cam,dt){
  const want=cam.radius, a=cam.alpha, b=cam.beta, dir=new BABYLON.Vector3(Math.cos(a)*Math.sin(b),Math.cos(b),Math.sin(a)*Math.sin(b));
  const free=window.tablefolkBuildings.eye(cam.target,dir,want), prev=state._eyeSet??want, pulled=state._eyePulled;
  // in at once (never inside a wall for a frame); out again eased after a pull, at once otherwise (the wheel)
  let d=free<=prev||!pulled?free:prev+(free-prev)*Math.min(1,(dt||.016)*4);
  // (easing out may cross a house that stands between: the eye never stops inside it, it goes straight past)
  if(d<free-1e-4 && window.tablefolkBuildings.eye(cam.target,dir,d)<d-1e-4) d=free;
  state._eyePulled=d<want-1e-3;
  cam.radius=d; state._eyeSet=d; state._eyeWant=want;
  if(d<want-1e-3 && cam.lowerRadiusLimit!=null) cam.minZ=clamp(d*.08,.04,.5);
}
function followAvatarCamera0(dt){
  const g=state.playerAvatar, cam=state.camera;
  // the near clip follows the zoom (0.5 at the usual distances, 0.04 up close);
  // not while senses.js poses the camera at a character's eyes (it clears the limits)
  if(cam && !state.firstPerson && cam.lowerRadiusLimit!=null && cam.mode!==BABYLON.Camera.ORTHOGRAPHIC_CAMERA) cam.minZ=clamp(cam.radius*.08,.04,.5);
  if(!g || !cam || state.firstPerson) return;
  const p=g.root.position;
  if(state.cameraMode==='follow'){
    const want=new BABYLON.Vector3(p.x,FOLLOW.height,p.z); if(state.followOffset) want.addInPlace(state.followOffset);
    cam.setTarget(BABYLON.Vector3.Lerp(cam.target,want,Math.min(1,dt*7)),false,false,true);
    cam.radius=clamp(cam.radius,state.followOffset?.25:FOLLOW.min,FOLLOW.max); if(!state.zoomHome) state.followRadius=cam.radius;
    // the cut is shaped for a view from the south; turned away, half walls
    const lp=g.logicalPos||p, off=Math.abs(Math.atan2(Math.sin(cam.alpha-FOLLOW.alpha),Math.cos(cam.alpha-FOLLOW.alpha)));
    if(off<.5) window.tablefolkCutaway?.update(lp.x,lp.z); else window.tablefolkCutaway?.half();
    return;
  }
  window.tablefolkCutaway?.half();
  // The free camera stays where you put it (2026-11-07: following is off by
  // default; C is the follow camera). window.TABLEFOLK_FREE_FOLLOW=true brings
  // back the old glide after the avatar when it walks.
  if(!state.followAvatar || !window.TABLEFOLK_FREE_FOLLOW){ state.followAvatar=false; return; }
  const want=new BABYLON.Vector3(p.x,.6,p.z);
  cam.setTarget(BABYLON.Vector3.Lerp(cam.target,want,Math.min(1,dt*3)),false,false,true);
  if(BABYLON.Vector3.Distance(cam.target,want)<.02 && !g.turnMove) state.followAvatar=false;
}
// Free a character and everything it imported (meshes, their own materials
// and textures, skeletons, animation groups, the kept walk-clip source).
function disposeCharacter(g){
  try{ g._chip?.remove(); g._chip=null; if(HIST.who===g) closeHistory(); }catch{}
  try { if (g.collider) g.collider.dispose(); } catch {}
  const o=g.owned;
  for (const ag of o?.groups||[]) { try{ ag.stop(); ag.dispose(); }catch{} }
  const mats=new Set(), morphs=new Set();
  for (const m of [...(o?.meshes||[]), ...(g.root?.getChildMeshes?.(false)||[])]) { if (m?.material) mats.add(m.material); if (m?.morphTargetManager) morphs.add(m.morphTargetManager); }
  try { if (g.root) g.root.dispose(false,false); } catch {}
  for (const m of o?.meshes||[]) { try{ if(!m.isDisposed()) m.dispose(false,false); }catch{} }
  for (const sk of o?.skeletons||[]) { try{ sk.dispose(); }catch{} }
  for (const mt of morphs) { try{ mt.dispose(); }catch{} }
  // (the contact shadow's material is shared by everyone: disposing it with one character turned every other one's
  // shadow into a white disc, its opacity texture gone; seen in the God game after a beast left, 2026-11-27)
  const shared=new Set([...Object.values(state.materials||{}), state.contactShadowMat].filter(Boolean));
  for (const m of mats) { if(!shared.has(m)) disposeOwnMaterial(m); }
}
function clearWorld() {
  window.dispatchEvent(new CustomEvent('tablefolk:clear-conversations'));
  for (const g of state.characters) disposeCharacter(g);
  removePlayerAvatar();
  // Clean up character-local lights left by saves/scenes created by versions
  // before v14.6. TransformNode.dispose() does not dispose light children.
  for(const light of state.scene?.lights?.slice?.()||[]){
    if(/_portrait_(key|rim)$/.test(light.name||'')) try{ light.dispose(); }catch{}
  }
  for (const m of state.props.concat(state.blocks)) {
    if (!m || m.isDisposed?.()) continue;
    disposeWorldObject(m);
  }
  for(const item of state.bubbles.concat(state.badges)) item.div?.remove?.();
  state.characters = []; state.props = []; state.blocks = []; scheduleWallRebuild(); setPaint([],{replace:true}); state.bubbles=[]; state.badges=[]; state.held = new Map(); state.meta=new WeakMap();
  state.selected = null; state.target = null; /* brainConfigs intentionally preserved: agent customizations survive map clears and resets */
  state.globalHistory = [];
  state.turn = {index:0, phase:'ready', command:null, resolveMs:200, lastEndedAt:0, mode:true};
  refreshAgentSelect();
  log('map cleared: all characters and objects removed');
  updatePerceptionUI();
  updateTurnUI();
}

function clearConversationHistory() {
  window.dispatchEvent(new CustomEvent('tablefolk:clear-conversations'));
  state.globalHistory = [];
  for (const g of state.characters) {
    const cfg = getBrainConfig(g.id);
    cfg.messages = [];
    cfg.recent = [];
    cfg.pendingChat = [];
  }
  state.turn.index = 0;
  state.turn.command = null;
  state.turn.phase = 'ready';
  state.nextAgentId = state.selected?.id || state.characters[0]?.id || null;
  const visibleLog = document.getElementById('log');
  if (visibleLog) visibleLog.textContent = '';
  const prompt = document.getElementById('promptOut');
  if (prompt) prompt.textContent = 'History cleared. Step an agent to see its next prompt.';
  updateTurnUI();
  updatePerceptionUI();
  saveWorldState();
  log('chat and action history cleared');
}

function worldStateData() {
    return {
      // (the Spawn tool's characters, spawn-tool.js g._spawned, are not part of the world: never saved)
      characters: state.characters.filter(g => !g._spawned).map(g => ({
        id: g.id,
        x: g.root.position.x, y: g.root.position.y, z: g.root.position.z,
        dx: g.dir.x, dy: g.dir.y, dz: g.dir.z,
        style: g.style, anim: g.anim, traits: g.traits, ...(g.charModel ? { model: g.charModel } : {}),
      })),
      props: state.props.filter(m => m && !m.isDisposed?.()).map(m => {
        const mm = meta(m);
        const rec={ type: mm?.type || 'crate', x: m.position.x, z: m.position.z, state: mm?.state || 'intact', health: mm?.health ?? 2 };
        const ry=m.rotationQuaternion ? m.rotationQuaternion.toEulerAngles().y : (m.rotation?.y||0); if(Math.abs(ry)>.01) rec.ry=+ry.toFixed(3);
        if(mm?.type==='note'){ rec.noteHtml=mm.noteHtml||''; rec.noteText=mm.noteText||''; }
        if(mm?.opts && Object.keys(mm.opts).length) rec.opts=mm.opts;
        return rec;
      }),
      blocks: state.blocks.filter(m => m && !m.isDisposed?.()).map(m => {
        const mm = meta(m);
        return { type: mm?.type || 'wall', x: m.position.x, z: m.position.z, state: mm?.state || 'intact', health: mm?.health ?? 3, ...(mm?.rim ? {rim:true} : {}), ...(mm?.locked ? {locked:mm.locked} : {}) };
      }),
      brainConfigs: Array.from(state.brainConfigs.entries()).filter(([id]) => !state.characters.some(g => g._spawned && g.id === id)),
      player: state.player, flags: state.flags || {}, ...(state.clock ? { clock: { ...state.clock } } : {}),   // clock.js
      playerAvatar: state.playerAvatar ? { model: state.playerAvatar.avatarModel, x: state.playerAvatar.logicalPos?.x ?? state.playerAvatar.root.position.x, z: state.playerAvatar.logicalPos?.z ?? state.playerAvatar.root.position.z, dx: state.playerAvatar.dir.x, dz: state.playerAvatar.dir.z } : null,
      paint: state.paint ? [...state.paint].map(([k,v])=>[...k.split(',').map(Number),v.mat,v.tint||null]) : [],
      baseMap: state.baseMap||'island', campfire: state.campfire!==false, worldSize: [WORLD.cols, WORLD.rows],
      wallStyle: state.wallStyle||'tabletop',
      nextSpawnId: state.nextSpawnId,
      globalHistory: state.globalHistory.slice(-50),
      turnIndex: state.turn.index,
      allowed: Array.from(state.allowed),
      // designate.js, orders.js, powers.js, weather.js: { name: data } from window.tablefolkSaveHooks
      ...(window.tablefolkSaveHooks ? { hooks: Object.fromEntries(Object.entries(window.tablefolkSaveHooks).map(([k,h])=>{ try{ return [k,h.save()]; }catch{ return [k,null]; } })) } : {}),
      ts: Date.now(),
    };
}
// The end of every command (settleWorld) saves later, at most once in 5 s and in idle time: the whole world as
// JSON into localStorage took up to ~240 ms on the main thread, after each character's command in a living world
// (2026-12-13, a rented RTX 3060's fight test). Any other save is at once and takes the pending one with it; the
// page's hiding flushes it.
let saveSoonTimer=0;
function saveWorldStateSoon(){
  if(saveSoonTimer) return;
  saveSoonTimer=setTimeout(()=>{ const run=()=>{ if(saveSoonTimer){ saveSoonTimer=0; saveWorldState(); } }; window.requestIdleCallback ? requestIdleCallback(run,{timeout:3000}) : run(); },5000);
}
addEventListener('pagehide',()=>{ if(saveSoonTimer){ clearTimeout(saveSoonTimer); saveSoonTimer=0; saveWorldState(); } });
function saveWorldState() {
  if(saveSoonTimer){ clearTimeout(saveSoonTimer); saveSoonTimer=0; }
  try {
    // Scenarios save under their own key so they never overwrite the sandbox.
    localStorage.setItem(state.saveKey||'tablefolkState', JSON.stringify(worldStateData()));
  } catch (e) { console.warn('saveWorldState failed:', e); }
}

function normalizeWorldState(data){
  if(data?.format==='tablefolk-recording-state'){
    return {
      characters:(data.agents||[]).map(g=>({
        id:g.id, x:g.position?.x||0, y:g.position?.y||0, z:g.position?.z||0,
        dx:g.facing?.x||0, dy:g.facing?.y||0, dz:g.facing?.z??-1,
        style:g.style, anim:g.anim, traits:g.traits, model:g.model
      })),
      props:data.props||[], blocks:data.blocks||[],
      brainConfigs:(data.agents||[]).filter(g=>g.brainConfig).map(g=>[g.id,g.brainConfig]),
      nextSpawnId:(data.agents?.length||0)+1, globalHistory:data.globalHistory||[],
      turnIndex:data.turn?.index||0, allowed:data.allowed||[], player:data.player,
      paint:data.paint, baseMap:data.baseMap, wallStyle:data.wallStyle, campfire:data.campfire
    };
  }
  return data;
}
async function restoreWorldState(input) {
  const data=normalizeWorldState(input);
  if(!data || !Array.isArray(data.characters)) throw new Error('embedded state has no agents');
  clearWorld();
  if(data.allowed) state.allowed=new Set(data.allowed);
  // Base map and wall style first (walls built below use the style); the
  // dungeon's floor and rim walls come back as saved paint/walls, not rebuilt.
  state.wallStyle=data.wallStyle||'tabletop';
  if(!LEGACY_ISLAND) setWorldSize(...(data.worldSize||BOARD_DEFAULT));
  setBaseMap(data.baseMap||'island',{build:false});
  setCampfire(data.campfire!==false);
  setPaint((data.paint||[]).map(([x,z,mat,tint])=>({x,z,mat,tint})),{replace:true});
  if(data.player) state.player={gold:Number(data.player.gold)||0,items:Array.isArray(data.player.items)?data.player.items:[]};
  if(data.flags && typeof data.flags==='object') state.flags={...data.flags};   // story.js
  if(data.hooks && window.tablefolkSaveHooks) setTimeout(()=>{ for(const [k,v] of Object.entries(data.hooks)) try{ window.tablefolkSaveHooks[k]?.restore?.(v); }catch(e){ console.warn('restore',k,e); } },600);
  if(data.clock && Number.isFinite(+data.clock.min)){ state.clock={min:+data.clock.min,day:Math.max(1,+data.clock.day||1)}; state.clockRestored=true; }   // clock.js
  for(const p of (data.props||[])){
      let obj;
      if (p.type === 'barrel') obj = keepLoot(makeBarrel(state.scene, p.x, p.z), p.opts);
      else if (p.type === 'mushroom') obj = makeMushroom(state.scene, p.x, p.z);
      else if (p.type === 'lamp') obj = makeLamp(state.scene, p.x, p.z);
      else if (p.type === 'note') obj = makeNote(state.scene, p.x, p.z, p.noteHtml||p.noteText||'<p>note</p>');
      else if (window.tablefolkScenery?.types.includes(p.type)) obj = window.tablefolkScenery.make(p.type, p.x, p.z, {...(p.opts||{}), ry:p.ry||0});
      else if (ITEM_CATALOG[p.type]) obj = keepLoot(makeCatalogItem(state.scene, p.type, p.x, p.z, {ry:p.ry||0}), p.opts);
      else obj = makeCrate(state.scene, p.x, p.z);
    if(obj){ const mm=meta(obj); if(mm){ mm.state=p.state||'intact'; mm.health=p.health??mm.health; } }
  }
  for(const b of (data.blocks||[])){
    const cracked=b.state==='cracked';
    const obj=b.type==='door' ? makeDoor(state.scene,b.x,b.z,{}) : makeBlock(state.scene,b.x,b.z,cracked);
    if(obj){ const mm=meta(obj); if(mm){ mm.state=b.state||'intact'; mm.health=b.health??mm.health; if(b.rim) mm.rim=true; if(b.locked) mm.locked=b.locked; } }
  }
  const palettes=[
    {hat:state.materials.hat1,belly:state.materials.belly1,dark:state.materials.foot},
    {hat:state.materials.hat2,belly:state.materials.belly2,dark:state.materials.foot},
    {hat:state.materials.hat3,belly:state.materials.belly3,dark:state.materials.foot,clay:state.materials.bot},
  ];
  const styles=['goblin','mushroom','bot'];
  for(const g of data.characters){
    const palIdx=styles.indexOf(g.style), palette=palIdx>=0?palettes[palIdx]:palettes[0];
    let character;
    if(isPersonModel(g.model)) try{ character=await createPerson(g.id,new BABYLON.Vector3(g.x,g.y,g.z),g.model,g.model); }catch(e){ console.warn('person restore failed',e); }
    if(!character) try{ character=await createGeneratedCritter(state.scene,g.id,new BABYLON.Vector3(g.x,g.y,g.z)); }
    catch(e){
      console.warn('generated rigged character restore failed; using procedural fallback',e);
      character=createCritter(state.scene,g.id,new BABYLON.Vector3(g.x,g.y,g.z),palette,g.style||'goblin');
    }
    setCharacterFacing(character,new BABYLON.Vector3(g.dx||0,g.dy||0,g.dz??-1));
    character.anim=g.anim||'idle';
    if(g.traits) character.traits=g.traits;
    setCharacterLogicalPosition(character,new BABYLON.Vector3(g.x,0,g.z));
  }
  if(data.brainConfigs){
    const incoming=new Map(data.brainConfigs);
    for(const [id,cfg] of incoming) state.brainConfigs.set(id,cfg);
    for(const id of Array.from(state.brainConfigs.keys())){
      if(!incoming.has(id) && !state.characters.some(g=>g.id===id)) state.brainConfigs.delete(id); // prune only orphans
    }
  }
  state.nextSpawnId=data.nextSpawnId||(state.characters.length+1);
  state.globalHistory=data.globalHistory||[];
  state.turn.index=data.turnIndex||0;
  if(data.playerAvatar){ const a=data.playerAvatar; await spawnPlayerAvatar(a.x,a.z, Math.abs(a.dz||0)>=Math.abs(a.dx||0) ? ((a.dz||-1)<0?'n':'s') : ((a.dx||0)<0?'e':'w'), a.model); }
  const avCb=document.getElementById('avatarToggle'); if(avCb) avCb.checked=!!state.playerAvatar;
  renderPlayerInventory();
  const bms=document.getElementById('baseMapSelect'); if(bms) bms.value=state.baseMap||'island';
  const wss=document.getElementById('wallStyleSelect'); if(wss) wss.value=state.wallStyle||'tabletop';
  if(state.characters.length>0) selectCharacter(state.characters[0]);
  refreshAgentSelect(); updatePerceptionUI(); updateTurnUI(); saveWorldState();
  return true;
}
async function loadWorldState() {
  try {
    const raw=localStorage.getItem(state.saveKey||'tablefolkState');
    if(!raw) return false;
    await restoreWorldState(JSON.parse(raw));
    log('world state restored from save');
    return true;
  } catch (e) {
    console.warn('loadWorldState failed:', e);
    return false;
  }
}

function installWorldAPI(){
  const prior=window.tablefolk||{};
  window.tablefolk={...prior,ready:true,state,log,parseCommand,parseLLMCommandLine,startHandover,faceToward,
    getAgents:()=>state.characters.slice(), getSelectedAgent:()=>state.selected,
    getBrainConfig, setBrainConfig, refreshAgentSelect, isPersonModel:m=>!!(m && (AVATAR_MODELS[m] || FIGURES[m] && !(FIGURES[m].kind && FIGURES[m].kind!=='person') && !/^(cow|bull|horse|white_horse|donkey|deer|stag|fox|dog|husky|alpaca|pig|sheep|wolf|wyrmling|imp|mushroom_warrior|bunny|snake|wasp|frog|skeleton.*|troll|orc.*|demon|giant|rat|spider|bat|dragon|ghost|slime|minotaur|lizardman|werewolf|mummy|ogre|gnoll|lich|bear|red_dragon|gargoyle|dark_knight|zombie_classic|kobold_classic|demon_classic|giant_classic|imp_classic)$/.test(m))), isFemaleModel:m=>FEMALE_MODELS.has(m),
    getAllowedCommands:(agentId=null)=>Array.from(commandsFor(state.characters.find(x=>x.id===agentId))), allowedFor, commandsFor, canRun,
    getAgentPerception:(agentId=null,radius=7)=>buildVisiblePerception(agentId,radius), buildVisiblePerception,
    parseInventoryItems, formatInventoryItems, getPlayer:()=>state.player,
    // scenario support (scenario.js)
    WORLD, ITEM_CATALOG, hasGroundAt, setWorldSize, rebuildBoard, sceneryAt, sceneryAnchors, spawnAgent, makeObject, getObjects, selectCharacter, inventoryChanged,
    findItem:(items,name)=>findItem(items||[],name),
    setPlayer:p=>{ state.player={gold:Number(p?.gold)||0,items:Array.isArray(p?.items)?p.items.filter(i=>i!=null&&(typeof i==='string'||i.name)).map(i=>typeof i==='string'?{name:i,qty:1}:{name:String(i.name),qty:i.qty??1}):[]}; const n=document.getElementById('chatName'); if(n && p?.name) n.value=p.name; renderPlayerInventory(); },
    setAllowed:list=>{ state.allowed=new Set(list||[]); updatePerceptionUI(); },
    setPathfinding:on=>{ state.pathfinding=on!==false; }, findRoute,
    setPaint, paintAt, PAINT_MATERIALS, setBaseMap, setCampfire,
    spawnPlayerAvatar, removePlayerAvatar, getPlayerAvatar:()=>state.playerAvatar, setFirstPerson, getCameraView, setCameraView, setWallStyle:st=>{ state.wallStyle=['block','modern','stone'].includes(st)?st:'tabletop'; },
    setWallHeight:v=>{ state.wallHeightScale=Number.isFinite(+v) && +v>0 ? Math.min(4,Math.max(.25,+v)) : 1; },
    setLighting, setTimeOfDay:h=>window.tablefolkSky?.setTimeOfDay(h),
    showThought:(agentId,text,pending=false)=>showThought(state.characters.find(x=>x.id===agentId),text,pending),
    // a reply to the player as it is written (world-integration.js: the words of its say(...) streaming in)
    showStreamingBubble:(agentId,text)=>{ const g=state.characters.find(x=>x.id===agentId); if(g) showStreamingBubble(g,text); },
    clearStreamingBubble:(agentId)=>{ const g=state.characters.find(x=>x.id===agentId); if(g) clearStreamingBubble(g); },
    clearPendingThought:agentId=>clearPendingThought(state.characters.find(x=>x.id===agentId)),
    executeAgentCommand:(agentId,cmd)=>beginTurnForAgent(agentId,cmd,'agent-object'),
    runAgentCommand:(agentId,raw)=>beginTurnForAgent(agentId,parseCommand(raw),'agent-text'),
    stepAgentTurn:beginTurnForAgent, markFailed, isFailedEntry, fail, addresseeOf, renderPlayerInventory:()=>renderPlayerInventory(),
    isTurnReady:()=>state.turn.phase==='ready',
    canSeeEachOther, disposeWorldObject, setCharacterLogicalPosition, bodyPos,
    defaultVoiceFor,
    spawnCharacter, spawnProp, spawnAt, clearWorld, clearConversationHistory, buildAgentPrompt, leanPrompt, isSimpleBrain, onlySpokenTo, heardSpeech, saveWorldState, worldStateData, restoreWorldState,
  };
}

function setupUI(){
  installDirectControlHandlers();
  refreshAgentSelect();
  const cmdInp=document.getElementById('cmd');
  // dev mode's command box runs a command as the selected character; words that are no command
  // ("hello", "@kestrel hi") go to the chat instead (they used to fail as "unknown command: hello",
  // so it looked as if you could only talk to "unknown")
  if(cmdInp) cmdInp.addEventListener('keydown',e=>{ if(e.key==='Enter'&&cmdInp.value.trim()){ const raw=cmdInp.value.trim(); cmdInp.value='';
    const chat=document.getElementById('chatInput');
    if(chat && (raw.startsWith('@') || (!/[(]/.test(raw) && parseCommand(raw)?.kind==='unknown'))){ chat.value=raw; document.getElementById('chatSend')?.click(); window.tablefolkToast?.('That box runs commands (walk(n), say("…")) as '+(state.selected?.id||'the selected character')+': your words went to the chat instead', { duration: 5000 }); return; }
    runCommand(raw); } });
  const allowed=document.getElementById('allowedCommands');
  if(allowed){
    allowed.textContent='';
    for(const c of COMMANDS){
      const lab=document.createElement('label'); lab.className='cmdcheck';
      const chk=document.createElement('input'); chk.type='checkbox'; chk.dataset.command=c; chk.checked=state.allowed.has(c);
      chk.onchange=()=>{
        // A character with its own list edits that list; otherwise the shared one.
        const g=state.selected, own=g && Array.isArray(state.brainConfigs.get(g.id)?.allowed);
        if(own){ const set=allowedFor(g); chk.checked?set.add(c):set.delete(c); setBrainConfig(g.id,{allowed:[...set]}); }
        else chk.checked?state.allowed.add(c):state.allowed.delete(c);
        document.querySelectorAll('button[data-cmd]').forEach(btn=>{
          const cmd=parseCommand(btn.dataset.cmd);
          btn.disabled=!!(cmd&&!canRun(cmd.kind,cmd.spell,state.selected));
        });
        updatePerceptionUI();
      };
      lab.append(chk,document.createTextNode(c)); allowed.appendChild(lab);
    }
  }
  const bodyStyle=document.getElementById('bodyStyle');
  if(bodyStyle) bodyStyle.onchange=e=>{ const g=state.selected; if(!g) return; g.style=e.target.value; if(g.rigged){ say(g,'visual style comes from KayKit character asset now'); updatePerceptionUI(); return; } const isM=e.target.value==='mushroom', isB=e.target.value==='bot'; g.cosmetic.hat.material=isM?state.materials.mushroom:(isB?state.materials.bot:g.cosmetic.hat.material); g.head.material=isB?state.materials.bot:state.materials.critter; say(g,'new body style: '+e.target.value); updatePerceptionUI(); };
  const refresh=document.getElementById('refreshPerception'); if(refresh) refresh.onclick=updatePerceptionUI;
  const radius=document.getElementById('visionRadius'); if(radius) radius.onchange=updatePerceptionUI;
  const turnMode=document.getElementById('turnMode'); if(turnMode) turnMode.onchange=()=>{ state.turn.mode=turnMode.checked; settleWorld(turnMode.checked?'turn mode on':'turn mode off'); };
  const settle=document.getElementById('settleNow'); if(settle) settle.onclick=()=>settleWorld('manual settle');
  const copy=document.getElementById('copyPerception'); if(copy) copy.onclick=()=>{ const text=buildVisiblePerception(null,document.getElementById('visionRadius')?.value||5); navigator.clipboard?.writeText(text); log('copied perception text'); };
  const showMap=document.getElementById('showAsciiMap'); if(showMap) showMap.onchange=updatePerceptionUI;
  const clearMapBtn=document.getElementById('clearMap'); if(clearMapBtn) clearMapBtn.onclick=async()=>{
    if(await window.confirmDialog('Clear all characters and objects from the map?',{title:'Clear map?',confirmText:'clear map',danger:true})) {
      const snap=localStorage.getItem(state.saveKey||'tablefolkState');
      window._tablefolkLogToastMuteUntil=performance.now()+1500;
      clearWorld(); saveWorldState();
      window.tablefolkToast?.('map cleared: all characters and objects removed',{type:'warn',duration:9000,action:snap?{label:'undo',onClick:async()=>{ try{ await restoreWorldState(JSON.parse(snap)); window.tablefolkToast?.('map restored',{type:'success'}); }catch(e){ window.tablefolkToast?.('undo failed: '+(e?.message||e),{type:'error'}); } }}:null});
    }
  };
  const resetStateBtn=document.getElementById('resetState'); if(resetStateBtn) resetStateBtn.onclick=async()=>{
    if(await window.confirmDialog('Reset to a blank demo world with one character? Character customizations (personality, voice, chaos etc.) are kept.',{title:'Reset state?',confirmText:'reset world',danger:true})) {
      const snap=localStorage.getItem(state.saveKey||'tablefolkState');
      window._tablefolkLogToastMuteUntil=performance.now()+2500;
      localStorage.removeItem('tablefolkState'); clearWorld();
      createGeneratedCritter(state.scene,'folk1',new BABYLON.Vector3(0,.06,0)).then(g=>{
        setCharacterLogicalPosition(g,new BABYLON.Vector3(0,0,0)); refreshAgentSelect(); selectCharacter(g); saveWorldState();
        log('state reset: blank demo world with one character');
        window.tablefolkToast?.('world reset to blank demo',{type:'warn',duration:9000,action:snap?{label:'undo',onClick:async()=>{ try{ await restoreWorldState(JSON.parse(snap)); window.tablefolkToast?.('previous world restored',{type:'success'}); }catch(e){ window.tablefolkToast?.('undo failed: '+(e?.message||e),{type:'error'}); } }}:null});
      }).catch(err=>{ console.error('reset character failed',err); window.tablefolkToast?.('reset failed: '+(err?.message||err),{type:'error'}); });
    }
  };
  const resetCustomBtn=document.getElementById('resetCustomizations'); if(resetCustomBtn) resetCustomBtn.onclick=async()=>{
    if(await window.confirmDialog('Reset ALL character customizations (personality, style, voice, chaos, goals) back to defaults for every character? Conversation history is also cleared.',{title:'Reset customizations?',confirmText:'reset customizations',danger:true})) {
      state.brainConfigs=new Map();
      for(const g of state.characters) getBrainConfig(g.id);
      refreshAgentSelect(); saveWorldState(); updatePerceptionUI();
      window.tablefolkToast?.('character customizations reset to defaults',{type:'warn',duration:6000});
    }
  };
  const clearHistoryBtn=document.getElementById('clearHistory'); if(clearHistoryBtn) clearHistoryBtn.onclick=async()=>{
    if(await window.confirmDialog('Clear chat and action history for every character? The world and all customization will stay as they are.',{title:'Clear history?',confirmText:'clear history',danger:true})) {
      clearConversationHistory();
    }
  };
  const playerGold=document.getElementById('playerGold');
  if(playerGold){ playerGold.oninput=()=>{ const n=parseInt(playerGold.value,10); if(Number.isFinite(n)&&n>=0){ state.player.gold=n; updatePerceptionUI(); saveWorldState(); } }; }
  renderPlayerInventory();
  const thinkSel=document.getElementById('gfxThinkFps');
  if(thinkSel){ try{ const v=localStorage.getItem('tablefolkThinkFps'); if(v!==null) thinkSel.value=v; }catch{} thinkSel.onchange=()=>{ try{ localStorage.setItem('tablefolkThinkFps',thinkSel.value); }catch{} }; }
  const speakSel=document.getElementById('gfxSpeakFps');
  if(speakSel){ try{ const v=localStorage.getItem('tablefolkSpeakFps'); if(v!==null) speakSel.value=v; }catch{} speakSel.onchange=()=>{ try{ localStorage.setItem('tablefolkSpeakFps',speakSel.value); }catch{} }; }
  const baseMapSel=document.getElementById('baseMapSelect');
  if(baseMapSel){ baseMapSel.value=state.baseMap||'island'; baseMapSel.onchange=()=>{ setBaseMap(baseMapSel.value); updatePerceptionUI(); saveWorldState(); log('base map: '+baseMapSel.value); }; }
  setupPlayerControls(); setupFirstPersonLook(); setupSpeechHistory();
  const avCb=document.getElementById('avatarToggle');
  if(avCb){ avCb.checked=!!state.playerAvatar; avCb.onchange=async()=>{ if(avCb.checked){ const c=state.camera.target; await spawnPlayerAvatar(Math.round(c.x),Math.round(c.z)+1); } else removePlayerAvatar(); saveWorldState(); }; }
  const fpBtn=document.getElementById('firstPersonBtn'); if(fpBtn) fpBtn.onclick=()=>setFirstPerson(!state.firstPerson);
  const camBtn=document.getElementById('cameraModeBtn'); if(camBtn) camBtn.onclick=()=>toggleCameraMode();
  updateFirstPersonButton();
  const fireCb=document.getElementById('campfireToggle');
  if(fireCb){ fireCb.checked=state.campfire!==false; fireCb.onchange=()=>{ setCampfire(fireCb.checked); updatePerceptionUI(); saveWorldState(); }; }
  const wallSel=document.getElementById('wallStyleSelect');
  if(wallSel){ wallSel.value=state.wallStyle||'tabletop'; wallSel.onchange=()=>{
    state.wallStyle=wallSel.value;
    // Rebuild every wall (and door) in the new style, keeping its state.
    const isWallish=b=>['wall','door'].includes(meta(b)?.type);
    const old=state.blocks.filter(b=>!b.isDisposed?.() && isWallish(b)).map(b=>({x:b.position.x,z:b.position.z,mm:{...meta(b)}}));
    for(const b of state.blocks.filter(isWallish)) disposeWorldObject(b);
    state.blocks=state.blocks.filter(b=>!b.isDisposed?.());
    for(const o of old){ const b=o.mm.type==='door' ? makeDoor(state.scene,o.x,o.z,{}) : makeBlock(state.scene,o.x,o.z,o.mm.state==='cracked'); const mm=meta(b); mm.state=o.mm.state; mm.health=o.mm.health; if(o.mm.rim) mm.rim=true; }
    scheduleWallRebuild(); saveWorldState();
  }; }
  const spawnModeEnabled=document.getElementById('spawnModeEnabled'); if(spawnModeEnabled) spawnModeEnabled.onchange=()=>{
    state.spawnMode.enabled = spawnModeEnabled.checked;
    canvas.style.cursor = state.spawnMode.enabled ? 'crosshair' : '';
    log(state.spawnMode.enabled ? 'click-to-spawn enabled: ' + state.spawnMode.type : 'click-to-spawn disabled');
  };
  const spawnModeType=document.getElementById('spawnModeType'); if(spawnModeType) spawnModeType.onchange=()=>{
    state.spawnMode.type = spawnModeType.value;
    if(state.spawnMode.enabled) log('spawn type: ' + state.spawnMode.type);
  };
  updatePerceptionUI(); updateTurnUI();
}

// ---- what they said before: the speech history card ----
// Each character keeps its last lines (g._lines). For 45 s after it last
// spoke a small 💬 tab floats over its head; hovering the character (its body
// on screen) shows the tab too, for older lines. Only hovering the tab (or
// within 8 px of it) opens a card above its head with its recent lines,
// newest at the bottom, each with ▶ to hear it again; tapping the tab pins
// the card (tap again, Escape or a click elsewhere closes it). The card
// stays open while the pointer is on it, so it can be scrolled.
const HIST={card:null,who:null,pinned:false,over:false,hoverAt:0,leaveAt:0,px:-1,py:-1,inCanvas:false};
function setupSpeechHistory(){
  const card=HIST.card=document.createElement('div'); card.className='speech-history'; card.hidden=true;
  card.addEventListener('pointerenter',()=>{ HIST.over=true; });
  card.addEventListener('pointerleave',()=>{ HIST.over=false; HIST.leaveAt=performance.now(); });
  card.addEventListener('click',e=>{ const btn=e.target.closest('[data-line]'); if(!btn || !HIST.who) return; e.stopPropagation(); const l=HIST.who._lines?.[+btn.dataset.line]; if(l && HIST.who!==state.playerAvatar) window.tablefolkTTS?.speak(HIST.who,l.text.replace(/^\(whispers\) /,''),getBrainConfig(HIST.who.id).ttsVoiceId,l.whisper?.35:1); });
  document.body.appendChild(card);
  canvas.addEventListener('pointermove',e=>{ HIST.px=e.clientX; HIST.py=e.clientY; HIST.inCanvas=!e.buttons; });
  canvas.addEventListener('pointerleave',()=>{ HIST.inCanvas=false; });
  window.addEventListener('pointerdown',e=>{ if(HIST.pinned && !card.contains(e.target) && !e.target.closest?.('.speech-chip')) closeHistory(); },true);
  window.addEventListener('keydown',e=>{ if(e.key==='Escape' && HIST.who) closeHistory(); });
}
function chipFor(g){
  if(g._chip) return g._chip;
  const c=g._chip=document.createElement('div'); c.className='speech-chip'; c.textContent='💬'; c.title='what '+(g===state.playerAvatar?'you':g.id)+' said (hover, or tap to keep it open)';
  c.addEventListener('pointerenter',()=>{ if(!HIST.pinned) openHistory(g); });
  c.addEventListener('pointerleave',()=>{ HIST.leaveAt=performance.now(); });
  c.addEventListener('click',e=>{ e.stopPropagation(); if(HIST.pinned && HIST.who===g) closeHistory(); else { openHistory(g); HIST.pinned=true; } });
  document.body.appendChild(c); return c;
}
function openHistory(g){
  const card=HIST.card; if(!card || !g?._lines?.length) return;
  if(HIST.who!==g || card.hidden){
    HIST.who=g; HIST.pinned=false; card.textContent='';
    const head=document.createElement('div'); head.className='sh-head'; head.textContent=g===state.playerAvatar?'you said':(g._threat?g.id.replace(/\d+$/,''):g.id).replace(/_/g,' ')+' said'; card.appendChild(head);
    const list=document.createElement('div'); list.className='sh-list';
    const now=Date.now(), ago=t=>{ const s=Math.round((now-t)/1000); return s<60?'just now':s<3600?Math.round(s/60)+' min ago':Math.round(s/3600)+' h ago'; };
    g._lines.forEach((l,i)=>{
      const row=document.createElement('div'); row.className='sh-line'+(l.whisper?' whisper':'');
      const t=document.createElement('span'); t.textContent=l.text; const when=document.createElement('small'); when.textContent=ago(l.at);
      row.append(t,when);
      if(g!==state.playerAvatar && window.tablefolkTTS?.ready){ const b=document.createElement('button'); b.type='button'; b.dataset.line=i; b.title='hear it again'; b.textContent='▶'; row.appendChild(b); }
      list.appendChild(row);
    });
    card.appendChild(list); card.hidden=false; list.scrollTop=list.scrollHeight;
  }
  HIST.leaveAt=0;
}
function closeHistory(){ if(HIST.card) HIST.card.hidden=true; HIST.who=null; HIST.pinned=false; HIST.over=false; }
// the character under the pointer, by its projected body (no ray pick)
function hoveredSpeaker(project){
  if(!HIST.inCanvas || HIST.px<0) return null;
  let best=null,bz=Infinity;
  for(const g of state.playerAvatar?state.characters.concat(state.playerAvatar):state.characters){
    if(!g._lines?.length || !g.root || (g===state.playerAvatar && state.firstPerson)) continue;
    const foot=project(g.root,0), head=project(g.root,g.height||PERSON_H);
    if(foot.z<0 || foot.z>1) continue;
    const h=Math.max(16,foot.y-head.y), w=Math.max(14,h*.32);
    if(Math.abs(HIST.px-foot.x)<=w && HIST.py>=head.y-10 && HIST.py<=foot.y+4 && foot.z<bz){ bz=foot.z; best=g; }
  }
  return best;
}
function updateSpeechHistory(project,stack){
  if(!HIST.card) return;
  const now=performance.now(), hov=hoveredSpeaker(project);
  // hovering the character only brings up its 💬; the card opens on (or right by) the 💬
  // (the tab stays while the pointer moves from the character onto it)
  if(hov) HIST.hoverWho=hov; else if(!HIST.hoverWho?._chip?.matches(':hover')) HIST.hoverWho=null;
  // close once the pointer has left the character, its tab and the card for a moment
  const chipHover=HIST.who?._chip?.matches(':hover');
  if(HIST.who && !HIST.pinned && !HIST.over && !chipHover){ HIST.leaveAt||=now; if(now-HIST.leaveAt>350) closeHistory(); }
  else if(HIST.who) HIST.leaveAt=0;
  for(const g of state.playerAvatar?state.characters.concat(state.playerAvatar):state.characters){
    const c=g._chip, recent=g._lastLineAt && now-g._lastLineAt<45000, talking=stack.has(g.root) && HIST.who!==g;
    const show=g._lines?.length && (recent || HIST.hoverWho===g) && !talking && HIST.who!==g && !(g===state.playerAvatar && state.firstPerson) && g.root?.isEnabled?.()!==false;
    if(!show){ if(c) c.hidden=true; continue; }
    const p=project(g.root,1.0); if(p.z<0 || p.z>1){ if(c) c.hidden=true; continue; }
    const el=chipFor(g); el.hidden=false; el.style.left=p.x+'px'; el.style.top=(p.y-34)+'px';
  }
  if(HIST.who){
    const g=HIST.who; if(!g.root || g.root.isDisposed?.() || !state.characters.concat(state.playerAvatar||[]).includes(g)) return closeHistory();
    // above the head and its bubbles, kept on screen (it covers the bubbles when there is no room)
    const p=project(g.root,1.0), c=HIST.card, hw=c.offsetWidth/2, vw=window.innerWidth;
    c.style.left=clamp(p.x,hw+8,Math.max(hw+8,vw-hw-8))+'px'; c.style.top=clamp(p.y-42-(stack.get(g.root)||0),c.offsetHeight+60,window.innerHeight-8)+'px';
  }
}

let _hudFrame=0;
function updateBubbles(dt){
  const camera=state.camera, scene=state.scene, engine=state.engine;
  // Cache the transform matrix once per frame instead of recomputing it for
  // every bubble and badge. Vector3.Project calls getTransformMatrix() each
  // time, which is expensive matrix math.
  const tm=scene.getTransformMatrix();
  const vp=camera.viewport.toGlobal(engine.getRenderWidth(),engine.getRenderHeight());
  function project(node,dy=1.7){ return BABYLON.Vector3.Project(node.getAbsolutePosition().add(new BABYLON.Vector3(0,dy,0)),BABYLON.Matrix.IdentityReadOnly,tm,vp); }
  // Bubbles: project the head (dy=1.0) then apply a fixed 42px screen-space
  // offset so the bubble stays a consistent visual distance from the head
  // regardless of ortho zoom level (was: fixed world-space dy=1.7 which
  // drifted far above the head when zoomed in, overlapped when zoomed out).
  for(const b of [...state.bubbles]){ b.ttl-=dt; if(b.ttl<=0){ b.div.remove(); state.bubbles=state.bubbles.filter(x=>x!==b); } }
  // Stack a character's bubbles instead of drawing them on top of each other:
  // speech nearest the head (oldest lowest), thoughts above.
  const stack=new Map(), low=new Map(), topPad=window.tablefolkBubbleTop||56;   // (a tall bubble stays under the bar at the top: its first lines were off the page)
  for(const b of [...state.bubbles].sort((a,c)=>(a.thought?1:0)-(c.thought?1:0))){
    const p=project(b.node,1.0), up=stack.get(b.node)||0;
    // the history card lists these lines too, in their place
    // in the card, or its speaker hidden (indoors under a building shell, in the fog of war): not shown
    const inCard=HIST.who?.root===b.node && !b.thought, gone=(b.node?.isEnabled && !b.node.isEnabled()) || state.firstPerson && (b.node===state.playerAvatar?.root || p.z>1);   // (at eye level: your own words come out of the camera, and a place behind you lands mirrored in front)
    b.div.style.visibility=inCard||gone?'hidden':''; if(inCard||gone) continue;
    // (a speaker in view or just out of it: the whole bubble stays on the page, or is off it altogether)
    const hw=b.div.offsetWidth/2+6, vw=window.innerWidth; let bx=p.x>=-hw&&p.x<=vw+hw&&vw>hw*2 ? clamp(p.x,hw,vw-hw) : p.x;
    const bh=b.div.offsetHeight, y0=p.y-42-up, min=(low.get(b.node)??topPad)+bh, by=p.y>=0&&p.y<=window.innerHeight&&y0<min ? (low.set(b.node,min+6),min) : y0;
    for(const r of window.tablefolkBubbleAvoid?.()||[]) if(p.x>=-hw && bx-hw<r.right+4 && bx+hw>r.left-4 && by-bh<r.bottom+4 && by>r.top-4) { if(r.right+hw*2+8<vw) bx=r.right+hw+4; else if(r.left-hw*2-8>0) bx=r.left-hw-4; }   // (a game's own panel: what is said goes beside it, not under it)
    b.div.style.left=bx+'px'; b.div.style.top=by+'px';
    stack.set(b.node,up+b.div.offsetHeight+6);
  }
  updateSpeechHistory(project,stack);
  for(const b of [...state.badges]){ b.ttl-=dt; const node=b.node.root||b.node; const p=project(node,.8); b.div.style.visibility=node.isEnabled && !node.isEnabled()?'hidden':''; b.div.style.left=p.x+'px'; b.div.style.top=(p.y+b.vy*(1-b.ttl))+'px'; b.div.style.opacity=Math.max(0,b.ttl); if(b.ttl<=0){ b.div.remove(); state.badges=state.badges.filter(x=>x!==b); } }
}
function updateCompassHUD(){
  if(!state.camera||!state.scene||!state.engine||!compassHud) return;
  // Throttle to every 3rd frame: the compass rose only needs coarse position
  // updates and each call does 5x Vector3.Project (expensive matrix math).
  if((++_hudFrame%3)!==0) return;
  const camera=state.camera, scene=state.scene, engine=state.engine;
  const rose=compassHud.querySelectorAll('span');
  const cardinals=[
    new BABYLON.Vector3(0,0,-1), // north
    new BABYLON.Vector3(-1,0,0), // east (project convention)
    new BABYLON.Vector3(0,0,1),  // south
    new BABYLON.Vector3(1,0,0),  // west
  ];
  const origin=camera.target.clone(); origin.y=0;
  const tm=scene.getTransformMatrix();
  const viewport=camera.viewport.toGlobal(engine.getRenderWidth(),engine.getRenderHeight());
  const center=BABYLON.Vector3.Project(origin,BABYLON.Matrix.IdentityReadOnly,tm,viewport);
  const r=27;
  rose.forEach((el,i)=>{
    const point=BABYLON.Vector3.Project(origin.add(cardinals[i]),BABYLON.Matrix.IdentityReadOnly,tm,viewport);
    const a=Math.atan2(point.y-center.y,point.x-center.x);
    el.style.transform=`translate(${Math.cos(a)*r}px,${Math.sin(a)*r}px) translate(-50%,-50%)`;
  });
  const forward=camera.target.subtract(camera.position); forward.y=0;
  const name=facingNameFromDir(forward)[0].toUpperCase();
  const character=state.selected || state.characters[0];
  const charFacing=character ? facingNameFromDir(character.dir)[0].toUpperCase() : '—';
  compassHud.querySelector('small').textContent='camera '+name+' · character '+charFacing+' · N=-Z E=-X';
}
function animate(rdt,mdt=rdt){ updateFirstPersonView(mdt); if(state.playerAvatar) tpWalk(state.playerAvatar,mdt); followAvatarCamera(rdt); autoChatTarget(); const ws=worldSpeed(), dt=rdt*ws; if(state.scene && state.scene.animationTimeScale!==ws) state.scene.animationTimeScale=ws; updateHandovers(dt); for(const g of (state.playerAvatar?state.characters.concat(state.playerAvatar):state.characters)){ if(g.falling){ g.t+=dt; updateFall(g,dt); continue; } if(g.turnMove){ g.turnMove.t+=mdt*ws/g.turnMove.dur; const u=clamp(g.turnMove.t,0,1); const k=u*u*(3-2*u); let p;
      if(g.turnMove.path){ const pp=pathPoint(g.turnMove,k); p=pp.p; if(pp.dir.lengthSquared()>1e-6) setCharacterFacing(g,legFacing(pp.dir)); } else p=BABYLON.Vector3.Lerp(g.turnMove.start,g.turnMove.end,k);
      gaitSync(g,u);
      // Walked off the island: fall instead of hovering over the sea.
      // Off the board where there is no water (land, rock, a street): the walk stops at the edge.
      if(!hasGroundAt(p.x,p.z) && window.tablefolkTerrain && !window.tablefolkTerrain.waterAt(p.x,p.z)){ const q=g.root.position; delete g.turnMove; setCharacterLogicalPosition(g,new BABYLON.Vector3(Math.round(q.x),0,Math.round(q.z))); playRig(g,'idle',true); continue; }
      if(!hasGroundAt(p.x,p.z)){ const tm=g.turnMove, len=BABYLON.Vector3.Distance(tm.start,tm.end)||1; g.lastSafePos=tm.start.clone(); startFall(g,tm.end.subtract(tm.start).scale(clamp(len/tm.dur,1.4,3.4)/len)); continue; }
      g.root.position.x=p.x; g.root.position.z=p.z; g.root.position.y=(state.terrainTopY??0)+floorLiftAt(p.x,p.z); if(g.collider) forceBodyTransform(g.collider,new BABYLON.Vector3(p.x,(state.terrainTopY??0)+.74,p.z)); if(u>=1){ const end=g.turnMove.end.clone(); delete g.turnMove; setCharacterLogicalPosition(g,end); continueHeldStep(g); } } g.t+=dt; if(g.rigged){ g.root.rotation.y=bodyYaw(g,dt); updateProceduralEmote(g,dt); if(g.mouth) updateMouth(g,rdt); else if(g.speaking && !g.charModel){ const heads=findHeadNodes(g); if(heads.length){ const mouth=Math.abs(Math.sin(g.t*14))*.18+.82; for(const h of heads) h.scaling.y=mouth; } } positionHeldItem(g,dt); poseReach(g); continue; } positionHeldItem(g,dt);
    const breathe=1+Math.sin(g.t*3.1)*.026; g.body.scaling.y=breathe; g.head.position.y=1.08+Math.sin(g.t*2.2)*.025; g.root.rotation.y=bodyYaw(g,dt); if(g.anim==='walk'){ g.feet[0].rotation.x=Math.sin(g.t*17)*.75; g.feet[1].rotation.x=-Math.sin(g.t*17)*.75; }
    else if(g.anim==='panic'){ g.root.rotation.y+=Math.sin(g.t*28)*.055; g.arms[0].rotation.z=.92+Math.sin(g.t*21)*.5; g.arms[1].rotation.z=-.92-Math.sin(g.t*19)*.5; g.head.scaling.x=1.06; }
    else if(g.anim==='talk'){ g.head.scaling.y=1+Math.sin(g.t*24)*.065; g.arms[0].rotation.z=.44; g.arms[1].rotation.z=-.44; }
    else if(g.anim==='cast'){ g.arms[0].rotation.z=1.05+Math.sin(g.t*18)*.1; g.arms[1].rotation.z=-1.05-Math.sin(g.t*18)*.1; g.head.position.y=1.15; }
    else if(g.anim==='push'){ g.body.rotation.x=Math.sin(g.t*18)*.08; g.arms[0].rotation.z=.72; g.arms[1].rotation.z=-.72; }
    else { g.head.scaling.set(1,1,1); g.body.rotation.x=0; g.arms[0].rotation.z=.28+Math.sin(g.t*2)*.04; g.arms[1].rotation.z=-.28-Math.sin(g.t*2.1)*.04; }
  } if(isTurnMode() && state.turn.phase==='ready'){ for(const g of state.characters) if(!g.falling) zeroMeshMotion(g.collider); } updateBubbles(rdt); updateCompassHUD(); }

// v12 terrain patch: avoid WebGPU vertex-color/material weirdness and water z-fighting.
// Uses simple StandardMaterial colored meshes at separated Y heights.
function terrainMat(scene,name,color,spec=.5,emissive=null,alpha=1){
  const m=new BABYLON.StandardMaterial(name,scene);
  m.diffuseColor=color;
  m.specularColor=new BABYLON.Color3(spec,spec,spec);
  if(emissive) m.emissiveColor=emissive;
  m.alpha=alpha;
  m.backFaceCulling=false;
  return m;
}
function makePathRibbon(scene){
  const left=[], right=[];
  for(let i=0;i<=72;i++){
    const x=-13.2 + i*(26.4/72);
    const center=Math.sin(x*.28)*.48 + Math.sin(x*.77+1.8)*.18;
    const width=1.25 + smoothNoise(x*.35,9)*.42;
    const edgeWobble=(smoothNoise(x*1.4,4)-.5)*.28;
    left.push(new BABYLON.Vector3(x,.031,center-width+edgeWobble));
    right.push(new BABYLON.Vector3(x,.032,center+width-edgeWobble*.55));
  }
  const mesh=BABYLON.MeshBuilder.CreateRibbon('soft_irregular_dirt_path',{pathArray:[left,right],sideOrientation:BABYLON.Mesh.DOUBLESIDE},scene);
  mesh.material=mat(scene,'v12_dirt_path_tex','dirt_path.png',{uScale:7,vScale:7,specular:new BABYLON.Color3(.010,.010,.009)});
  mesh.receiveShadows=true; mesh.isPickable=false;
  return mesh;
}
function makeStoneQuarrySurface(scene){
  const stone=BABYLON.MeshBuilder.CreateGround('soft_stone_quarry_surface',{width:13,height:10,subdivisions:2},scene);
  stone.position.set(8.9,.026,-10.4); stone.rotation.y=.025;
  stone.material=mat(scene,'v12_soft_stone_tex','stone_soft.png',{uScale:6,vScale:5,specular:new BABYLON.Color3(.015,.015,.014)});
  stone.receiveShadows=true; stone.isPickable=false;
  return stone;
}
function makeWaterMat(scene){
  const m=mat(scene,'v12_water_base_tex','water_painterly.png',{uScale:3,vScale:3.4,alpha:.93,roughness:.22,detail:0,emissive:new BABYLON.Color3(.02,.08,.09)});
  m.albedoColor=new BABYLON.Color3(.62,.92,.98); m.environmentIntensity=.82; m.specularIntensity=.75;
  return m;
}
function makeFoamTexture(scene){
  const S=256; const cv=document.createElement('canvas'); cv.width=S; cv.height=S;
  const ctx=cv.getContext('2d'); ctx.clearRect(0,0,S,S);
  for(let i=0;i<46;i++){ const x=(i/46)*S+((i*37)%13-6), y=S*.5+Math.sin(i*1.7)*S*.16; const r=7+((i*23)%14);
    const rg=ctx.createRadialGradient(x,y,1,x,y,r); rg.addColorStop(0,'rgba(255,255,255,0.85)'); rg.addColorStop(1,'rgba(255,255,255,0)');
    ctx.fillStyle=rg; ctx.beginPath(); ctx.arc(x,y,r,0,7); ctx.fill(); }
  const tex=new BABYLON.DynamicTexture('foam_dyn',cv,scene,true); tex.update();
  tex.wrapU=BABYLON.Texture.WRAP_ADDRESSMODE; tex.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE; tex.hasAlpha=true;
  return tex;
}
function makeBetterWater(scene){
  const water=BABYLON.MeshBuilder.CreateGround('water_lagoon_sheet',{width:9.72,height:11.92,subdivisions:28},scene);
  water.position.set(11.05,.155,9.05); water.material=makeWaterMat(scene); water.isPickable=false; water.receiveShadows=false;
  const pos=water.getVerticesData(BABYLON.VertexBuffer.PositionKind); water.metadata={basePositions:pos.slice(),animatedPositions:pos};
  // Shimmer layer scrolling against the base for interference sparkle.
  const shim=BABYLON.MeshBuilder.CreateGround('water_shimmer',{width:9.72,height:11.92,subdivisions:1},scene);
  shim.position.set(11.05,.168,9.05); shim.isPickable=false;
  const shimM=mat(scene,'v12_water_shim_tex','water_soft.png',{uScale:2.1,vScale:2.6,alpha:.32,emissive:new BABYLON.Color3(.03,.10,.11),specular:new BABYLON.Color3(.6,.7,.7)});
  shimM.albedoColor=new BABYLON.Color3(.7,1,1); shimM.unlit=true;
  shim.material=shimM;
  const baseTx=water.material.albedoTexture, shimTx=shimM.albedoTexture;
  // Cartoon foam rim hugging the pond's edges.
  const foamTx=makeFoamTexture(scene);
  const foamM=new BABYLON.StandardMaterial('v12_foam',scene);
  foamM.emissiveColor=new BABYLON.Color3(.95,1,1); foamM.diffuseColor=new BABYLON.Color3(0,0,0);
  foamM.opacityTexture=foamTx; foamM.disableLighting=true; foamM.backFaceCulling=false;
  const W=9.72,H=11.92,cx=11.05,cz=9.05,bw=.42;
  const mkFoam=(w,h,x,z,rot)=>{ const f=BABYLON.MeshBuilder.CreateGround('foam_edge',{width:w,height:h},scene); f.position.set(x,.175,z); f.rotation.z=rot||0; f.material=foamM; f.isPickable=false; return f; };
  mkFoam(W,bw,cx,cz-H/2+bw*.4); mkFoam(W,bw,cx,cz+H/2-bw*.4);
  const left=mkFoam(H,bw,0,0,0); left.rotation.y=Math.PI/2; left.position.set(cx-W/2+bw*.4,.175,cz);
  const right=mkFoam(H,bw,0,0,0); right.rotation.y=Math.PI/2; right.position.set(cx+W/2-bw*.4,.175,cz);
  scene.onBeforeRenderObservable.add(()=>{
    const t=performance.now()*0.001, arr=water.metadata.animatedPositions, base=water.metadata.basePositions;
    for(let i=0;i<arr.length;i+=3){ const x=base[i], z=base[i+2]; arr[i+1]=Math.sin(x*1.35+t*.9+z*.21)*.022+Math.sin(z*1.85-t*.72)*.013; }
    water.updateVerticesData(BABYLON.VertexBuffer.PositionKind,arr,false,false);
    if(baseTx){ baseTx.uOffset=(t*.014)%1; baseTx.vOffset=(Math.sin(t*.11)*.01); }
    if(shimTx){ shimTx.uOffset=(-t*.021)%1; shimTx.vOffset=(t*.012)%1; }
  });
  return water;
}
function makeGroundTexture(scene){
  const S=1024, T=S/32;
  const cv=document.createElement('canvas'); cv.width=cv.height=S;
  const ctx=cv.getContext('2d');
  const g=ctx.createLinearGradient(0,0,S,S);
  g.addColorStop(0,'#4a7a2e'); g.addColorStop(.5,'#41722b'); g.addColorStop(1,'#4b7c33');
  ctx.fillStyle=g; ctx.fillRect(0,0,S,S);
  for(let tx=0;tx<32;tx++)for(let tz=0;tz<32;tz++){
    if(((tx*31+tz*17)%7)<3){ ctx.fillStyle='rgba('+(30+((tx*13+tz*7)%25))+','+(70+((tx*11+tz*5)%35))+',26,'+(0.05+(((tx+tz)%5)*.02))+')'; ctx.fillRect(tx*T,tz*T,T,T); }
  }
  for(let i=0;i<9000;i++){ const x=Math.random()*S,y=Math.random()*S,r=Math.random()*2.2+.6; ctx.fillStyle=Math.random()<.5?'rgba(255,255,215,0.05)':'rgba(12,32,10,0.06)'; ctx.beginPath(); ctx.arc(x,y,r,0,7); ctx.fill(); }
  ctx.strokeStyle='rgba(20,38,14,0.45)'; ctx.lineWidth=2.2;
  for(let i=0;i<=32;i++){ const c=i*T; ctx.beginPath(); ctx.moveTo(c,0); ctx.lineTo(c,S); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0,c); ctx.lineTo(S,c); ctx.stroke(); }
  ctx.strokeStyle='rgba(215,255,175,0.09)'; ctx.lineWidth=1;
  for(let i=0;i<=32;i++){ const c=i*T+2.4; ctx.beginPath(); ctx.moveTo(c,0); ctx.lineTo(c,S); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0,c); ctx.lineTo(S,c); ctx.stroke(); }
  const tex=new BABYLON.DynamicTexture('ground_baked_dyn',cv,scene,true);
  tex.update(); tex.wrapU=tex.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE; tex.anisotropicFilteringLevel=8;
  return tex;
}
function makeTileGridLines(scene){
  const lines=[];
  for(let i=0;i<=32;i++){
    const c=-16+i;
    const h=BABYLON.MeshBuilder.CreateBox('gridline_h',{width:32,height:.014,depth:.05},scene); h.position.set(0,.03,c);
    const v=BABYLON.MeshBuilder.CreateBox('gridline_v',{width:.05,height:.014,depth:32},scene); v.position.set(c,.03,0);
    lines.push(h,v);
  }
  const merged=BABYLON.Mesh.MergeMeshes(lines,true,true,undefined,false,false);
  if(merged){ merged.name='tile_grid_lines'; merged.material=terrainMat(scene,'v12_gridline',new BABYLON.Color3(.10,.16,.07),.002,null,.5); merged.isPickable=false; }
}
function makeIslandCliff(scene){
  // Floating-diorama island: textured rock/dirt strata under the grass so the world reads as an elevated island with cliff sides.
  const dirtT=mat(scene,'v12_cliff_dirt_tex','dirt_loam.png',{uScale:10,vScale:2,specular:new BABYLON.Color3(.01,.01,.01)});
  const rockT=mat(scene,'v12_cliff_rock_tex','stone_blocks.png',{uScale:9,vScale:2,specular:new BABYLON.Color3(.012,.012,.012)});
  const rockT2=mat(scene,'v12_cliff_base_tex','stone_soft.png',{uScale:8,vScale:1.5,specular:new BABYLON.Color3(.01,.01,.01)});
  const upper=BABYLON.MeshBuilder.CreateBox('island_cliff_upper',{width:31.9,height:1.1,depth:31.9},scene);
  upper.position.set(0,-.56,0); upper.material=dirtT; upper.isPickable=false; upper.receiveShadows=true;
  const lower=BABYLON.MeshBuilder.CreateBox('island_cliff_lower',{width:30.6,height:2.4,depth:30.6},scene);
  lower.position.set(0,-2.28,0); lower.material=rockT; lower.isPickable=false;
  const base=BABYLON.MeshBuilder.CreateBox('island_cliff_base',{width:27.5,height:1.6,depth:27.5},scene);
  base.position.set(0,-4.2,0); base.material=rockT2; base.isPickable=false;
  // Small jagged rim rocks hugging the lip for a hand-cut cliff silhouette.
  const rim=[];
  const rimRock=mat(scene,'v12_rim_rock_tex','stone_soft.png',{uScale:1,vScale:1,specular:new BABYLON.Color3(.012,.012,.012)});
  const rimDirt=mat(scene,'v12_rim_dirt_tex','dirt_loam.png',{uScale:1,vScale:1,specular:new BABYLON.Color3(.01,.01,.01)});
  for(let i=0;i<72;i++){
    const side=i%4;
    const off=-15.2+((i*1.93)%1)*30.4;
    const x=(side===0||side===1)?off:(side===2?-15.55:15.55);
    const z=side===0?-15.55:(side===1?15.55:off);
    const r=BABYLON.MeshBuilder.CreatePolyhedron('cliff_rim_rock',{type:1,size:.22+((i*7)%5)*.055},scene);
    r.position.set(x+((i*13)%7-3)*.05,-.22-((i*11)%5)*.28,z+((i*17)%7-3)*.05);
    r.rotation.set(i*.7,i*1.3,i*.31); r.material=i%3?rimRock:rimDirt; r.isPickable=false;
    rim.push(r);
  }
  const merged=BABYLON.Mesh.MergeMeshes(rim,true,true,undefined,false,true);
  if(merged){ merged.name='cliff_rim_merged'; merged.isPickable=false; }
}
function voxelTileColors(matName,x,z){
  const n=hashNoise(x*3.7+11,z*5.1-7), n2=hashNoise(x*9.3-4,z*7.9+21);
  const top=new BABYLON.Color4(1,1,1,1), side=new BABYLON.Color4(1,1,1,1), bottom=new BABYLON.Color4(.05,.045,.04,1);
  if(matName==='dirt'){ top.set(.42+n*.08,.30+n*.06,.17+n*.04,1); side.set(.30+n*.05,.21+n*.04,.12+n*.03,1); }
  else if(matName==='stone'){ const g=.34+n*.11; top.set(g,g*1.02,g*1.05,1); side.set(.24+n*.06,.24+n*.06,.26+n*.06,1); }
  else { top.set(.20+n*.09+n2*.04,.46+n*.10,.15+n*.05,1); side.set(.30+n*.06,.22+n*.045,.14+n*.03,1); }
  if(n2>.93 && matName==='grass'){ top.r=Math.min(1,top.r+.07); top.g=Math.min(1,top.g+.09); }
  return {top,side,bottom};
}
function makeMicroNoiseTexture(scene){
  // Packed 1024 canvas: top-left grass, top-right dirt, bottom-left stone, bottom-right strata bump.
  const S=1024, H=512, cv=document.createElement('canvas'); cv.width=cv.height=S;
  const ctx=cv.getContext('2d');
  ctx.fillStyle='#8a8a8a'; ctx.fillRect(0,0,H,H);
  for(let i=0;i<26000;i++){ const x=Math.random()*H,y=Math.random()*H,r=Math.random()*1.4+.3; const v=118+Math.floor(Math.random()*40);
    ctx.fillStyle='rgb('+v+','+v+','+v+')'; ctx.beginPath(); ctx.arc(x,y,r,0,7); ctx.fill(); }
  ctx.strokeStyle='rgba(160,160,160,0.5)'; ctx.lineWidth=1;
  for(let i=0;i<700;i++){ const x=Math.random()*H,y=Math.random()*H,l=3+Math.random()*7,a=-Math.PI/2+(Math.random()-.5)*.9;
    ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x+Math.cos(a)*l,y+Math.sin(a)*l); ctx.stroke(); }
  ctx.fillStyle='#8a8a8a'; ctx.fillRect(H,0,H,H);
  for(let i=0;i<9000;i++){ const x=H+Math.random()*H,y=Math.random()*H,r=Math.random()*2.2+.5; const v=112+Math.floor(Math.random()*52);
    ctx.fillStyle='rgb('+v+','+v+','+v+')'; ctx.beginPath(); ctx.arc(x,y,r,0,7); ctx.fill(); }
  for(let i=0;i<260;i++){ const x=H+Math.random()*H,y=Math.random()*H,r=2+Math.random()*6; const v=96+Math.floor(Math.random()*70);
    ctx.fillStyle='rgb('+v+','+v+','+v+')'; ctx.beginPath(); ctx.arc(x,y,r,0,7); ctx.fill(); }
  ctx.fillStyle='#8a8a8a'; ctx.fillRect(0,H,H,H);
  for(let i=0;i<7000;i++){ const x=Math.random()*H,y=H+Math.random()*H,r=Math.random()*1.8+.4; const v=116+Math.floor(Math.random()*42);
    ctx.fillStyle='rgb('+v+','+v+','+v+')'; ctx.beginPath(); ctx.arc(x,y,r,0,7); ctx.fill(); }
  for(let i=0;i<180;i++){ const x=Math.random()*H,y=H+Math.random()*H,r=4+Math.random()*11; const v=104+Math.floor(Math.random()*62);
    ctx.fillStyle='rgb('+v+','+v+','+v+')'; ctx.beginPath();
    for(let k=0;k<5;k++){ const a=k/5*Math.PI*2+i; const px=x+Math.cos(a)*r*(0.7+((i*k)%3)*.15), py=y+Math.sin(a)*r*(0.7+((i+k)%3)*.15); k?ctx.lineTo(px,py):ctx.moveTo(px,py); }
    ctx.closePath(); ctx.fill(); }
  ctx.fillStyle='#8a8a8a'; ctx.fillRect(H,H,H,H);
  for(let y=0;y<H;y+=4){ const v=108+Math.floor(Math.random()*44); ctx.fillStyle='rgb('+v+','+v+','+v+')'; ctx.fillRect(H,H+y,H,2+Math.random()*4); }
  for(let i=0;i<3800;i++){ const x=H+Math.random()*H,y=H+Math.random()*H,r=Math.random()*1.6+.3; const v=110+Math.floor(Math.random()*46);
    ctx.fillStyle='rgb('+v+','+v+','+v+')'; ctx.beginPath(); ctx.arc(x,y,r,0,7); ctx.fill(); }
  const tex=new BABYLON.DynamicTexture('micro_noise',cv,scene,true); tex.update();
  tex.wrapU=tex.wrapV=BABYLON.Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel=4;
  return tex;
}
function makeVoxelIsland(scene){
  const tiles=[], voxelPlateau=[];
  const uvRect={ grass:[0,.5,.5,1], dirt:[.5,.5,1,1], stone:[0,0,.5,.5], strata:[.5,0,1,.5] };
  const rect=r=>new BABYLON.Vector4(r[0],r[1],r[2],r[3]);
  for(let tx=-WORLD.halfW;tx<WORLD.halfW;tx++) for(let tz=-WORLD.halfH;tz<WORLD.halfH;tz++){
    const cx=tx+.5, cz=tz+.5;
    const matName=proceduralTerrainAt(cx,cz);
    const edgeDist=Math.min(tx+WORLD.halfW, WORLD.halfW-1-tx, tz+WORLD.halfH, WORLD.halfH-1-tz);
    const topY=edgeDist===0?-.16:(edgeDist===1?-.06:0);
    const topR=uvRect[matName]||uvRect.grass;
    const strataR=uvRect.strata;
    const fu=[ rect(strataR), rect(strataR), rect(strataR), rect(strataR), rect(topR), rect(strataR) ];
    const c=voxelTileColors(matName,tx,tz);
    if(matName!=='water' && edgeDist>0) voxelPlateau.push([cx,cz]);
    const box=BABYLON.MeshBuilder.CreateBox('voxel_tile',{width:.965,height:.62,depth:.965,faceUV:fu,faceColors:[c.side,c.side,c.side,c.side,c.top,c.bottom]},scene);
    box.position.set(cx,topY-.31,cz);
    tiles.push(box);
    if(edgeDist<=1){
      const sideR=uvRect.stone;
      const n1=hashNoise(tx,tz*3), n2=hashNoise(tx*2,tz), n3=hashNoise(tx*5,tz*7), n4=hashNoise(tx*9,tz);
      const dirtC=new BABYLON.Color4(.34+n1*.07,.25+n2*.05,.16,1);
      const rockC=new BABYLON.Color4(.24+n3*.06,.24+n3*.06,.27+n4*.05,1);
      const layerCols=[dirtC,dirtC,rockC,rockC];
      for(let d=1;d<=4;d++){
        const lc=layerCols[d-1];
        const fu2=[ rect(strataR), rect(strataR), rect(strataR), rect(strataR), rect(sideR), rect(strataR) ];
        const b2=BABYLON.MeshBuilder.CreateBox('voxel_under',{width:.965,height:.62,depth:.965,faceUV:fu2,faceColors:[lc,lc,lc,lc,lc,lc]},scene);
        b2.position.set(cx,topY-.31-.62*d,cz);
        tiles.push(b2);
      }
    }
  }
  state.plateauTiles=voxelPlateau;
  const m=new BABYLON.StandardMaterial('voxel_mat',scene);
  const detail=makeMicroNoiseTexture(scene);
  m.diffuseTexture=detail; m.bumpTexture=detail; m.bumpTexture.level=.5;
  m.diffuseColor=new BABYLON.Color3(1,1,1); m.specularColor=new BABYLON.Color3(.5,.5,.5); m.useVertexColor=true;
  const merged=BABYLON.Mesh.MergeMeshes(tiles,true,true,undefined,false,false);
  merged.name='voxel_island';
  if(merged && merged.getVerticesData(BABYLON.VertexBuffer.ColorKind)){
    merged.material=m; merged.receiveShadows=true; merged.isPickable=false; merged.freezeWorldMatrix();
    return merged;
  }
  console.warn('voxel merge dropped vertex colors; falling back to unmerged tiles');
  if(merged) merged.dispose();
  for(const t of tiles){ t.receiveShadows=true; t.isPickable=false; t.material=m; }
  return tiles[0];
}
function makeIslandBase(scene){
  // Deep keel far below the voxel cliff so the island reads as a floating block from low angles.
  const rockM=colorMat(scene,'island_base_rock',new BABYLON.Color3(.17,.16,.15));
  console.log('TABLEFOLK REV strata-voxel-cliff-1');
  const keel=BABYLON.MeshBuilder.CreateBox('island_keel',{width:WORLD.w-3.6,height:2.2,depth:WORLD.h-3.6},scene);
  keel.position.set(0,-3.9,0); keel.material=rockM; keel.isPickable=false;
}
function makeSea(scene){
  const seaM=new BABYLON.StandardMaterial('sea_mat',scene);
  seaM.diffuseColor=new BABYLON.Color3(.05,.13,.20); seaM.emissiveColor=new BABYLON.Color3(.012,.032,.055);
  seaM.specularColor=new BABYLON.Color3(.10,.16,.20); seaM.specularPower=128; seaM.alpha=.96;
  const sea=BABYLON.MeshBuilder.CreateGround('sea',{width:90,height:90,subdivisions:48},scene);
  sea.position.y=-.42; sea.material=seaM; sea.isPickable=false; state.seaLevel=sea.position.y;
  const pos=sea.getVerticesData(BABYLON.VertexBuffer.PositionKind); const base=pos.slice();
  scene.onBeforeRenderObservable.add(()=>{
    const t=performance.now()*.001;
    for(let i=0;i<pos.length;i+=3){ const x=base[i],z=base[i+2]; pos[i+1]=Math.sin(x*.9+t*.8)*.028+Math.sin(z*1.3-t*.6)*.018; }
    sea.updateVerticesData(BABYLON.VertexBuffer.PositionKind,pos,false,false);
  });
  const padM=colorMat(scene,'lily_pad',new BABYLON.Color3(.13,.30,.17));
  for(let i=0;i<(LEGACY_ISLAND?10:0);i++){
    const ang=Math.random()*Math.PI*2, r=Math.min(WORLD.halfW,WORLD.halfH)+.8+Math.random()*2.4;
    const pad=BABYLON.MeshBuilder.CreateDisc('lily_pad',{radius:.14+Math.random()*.12,tessellation:9},scene);
    pad.rotation.x=Math.PI/2; pad.position.set(Math.cos(ang)*r*1.15,-.40,Math.sin(ang)*r);
    pad.material=padM; pad.isPickable=false;
  }
  for(let i=0;i<5;i++){
    const ringM=new BABYLON.StandardMaterial('ripple_mat_'+i,scene);
    ringM.emissiveColor=new BABYLON.Color3(.22,.42,.52); ringM.diffuseColor=new BABYLON.Color3(0,0,0);
    ringM.alpha=.3; ringM.disableLighting=true;
    const ring=BABYLON.MeshBuilder.CreateTorus('ripple',{diameter:1,thickness:.022,tessellation:40},scene);
    ring.rotation.x=Math.PI/2;
    const ang=i*1.35+.6, r=8+((i*1.7)%3);
    ring.position.set(Math.cos(ang)*r,-.405,Math.sin(ang)*r*.8);
    ring.material=ringM; ring.isPickable=false;
    let s=.4+i*.55; const speed=.10+i*.02;
    scene.onBeforeRenderObservable.add(()=>{ s+=speed*.016; if(s>3.2)s=.4; ring.scaling.set(s,s,1); ringM.alpha=.30*(1-s/3.4); });
  }
  return sea;
}
function makeSkyDome(scene){
  const S=512, cv=document.createElement('canvas'); cv.width=64; cv.height=S;
  const ctx=cv.getContext('2d');
  const g=ctx.createLinearGradient(0,0,0,S);
  g.addColorStop(0,'#173b47'); g.addColorStop(.35,'#12303f'); g.addColorStop(.62,'#0a1626'); g.addColorStop(1,'#05080f');
  ctx.fillStyle=g; ctx.fillRect(0,0,64,S);
  for(let i=0;i<110;i++){ const x=Math.random()*64, y=S*.42+Math.random()*S*.58, a=.25+Math.random()*.6;
    ctx.fillStyle='rgba(255,255,255,'+a.toFixed(2)+')'; ctx.fillRect(x,y,1.1,1.1); }
  const tex=new BABYLON.DynamicTexture('sky_grad',cv,scene,false); tex.update();
  const m=new BABYLON.StandardMaterial('sky_mat',scene);
  m.emissiveTexture=tex; m.diffuseColor=new BABYLON.Color3(0,0,0); m.disableLighting=true; m.backFaceCulling=false;
  const dome=BABYLON.MeshBuilder.CreateSphere('sky_dome',{diameter:260,segments:12,sideOrientation:BABYLON.Mesh.BACKSIDE},scene);
  dome.material=m; dome.isPickable=false; dome.infiniteDistance=true;
  return dome;
}
function makeCampfire(scene,x=1.8,z=2.6){
  const logM=colorMat(scene,'fire_log',new BABYLON.Color3(.23,.14,.08));
  for(let i=0;i<4;i++){ const lg=BABYLON.MeshBuilder.CreateCylinder('fire_log',{height:.42,diameter:.075,tessellation:6},scene);
    lg.rotation.z=Math.PI/2; lg.rotation.y=i*Math.PI/4+.3; lg.position.set(x,.045,z); lg.material=logM; lg.isPickable=false; addShadow(lg); }
  const stoneM=colorMat(scene,'fire_stone',new BABYLON.Color3(.20,.17,.14));
  for(let i=0;i<8;i++){ const a=i/8*Math.PI*2; const st=BABYLON.MeshBuilder.CreatePolyhedron('fire_ring_stone',{type:1,size:.055},scene);
    st.position.set(x+Math.cos(a)*.30,.035,z+Math.sin(a)*.30); st.rotation.set(i,i*2,i*3); st.material=stoneM; st.isPickable=false; }
  const flameM=colorMat(scene,'flame',new BABYLON.Color3(1,.52,.16),new BABYLON.Color3(.85,.30,.05));
  const flame=BABYLON.MeshBuilder.CreateCylinder('campfire_flame',{diameterTop:0,diameterBottom:.20,height:.38,tessellation:7},scene);
  flame.position.set(x,.24,z); flame.material=flameM; flame.isPickable=false;
  const light=new BABYLON.PointLight('campfire_light',new BABYLON.Vector3(x,.8,z),scene);
  light.diffuse=new BABYLON.Color3(1,.54,.18); light.intensity=8.4; light.range=6.2; light.radius=.18;
  // A small cubemap is enough for this short-range, flickering practical light.
  // Register the current scene and let addShadow() add future dynamic meshes.
  // Light quality: no shadow map at all (a 512 cubemap, six passes a frame).
  if(window.TABLEFOLK_GFX?.lite){ scene.onBeforeRenderObservable.add(()=>{ const t=performance.now()*.004; const f=1+Math.sin(t)*.08+Math.sin(t*2.7)*.05; flame.scaling.set(f,1+Math.sin(t*1.7)*.12,f); light.intensity=8.0+Math.sin(t*3.1)*.75; }); return; }
  const fireShadow=new BABYLON.ShadowGenerator(512,light);
  fireShadow.usePercentageCloserFiltering=true;
  fireShadow.filteringQuality=BABYLON.ShadowGenerator.QUALITY_LOW;
  fireShadow.bias=.0022; fireShadow.normalBias=.022; fireShadow.darkness=.48;
  for(const m of scene.meshes){
    if(!m || m.name==='hd_sea' || m.name==='sky_dome' || m===flame) continue;
    m.receiveShadows=true;
    try { fireShadow.addShadowCaster(m,true); } catch{}
  }
  state.extraShadows ||= [];
  state.extraShadows.push(fireShadow);
  scene.onBeforeRenderObservable.add(()=>{ const t=performance.now()*.004; const f=1+Math.sin(t)*.08+Math.sin(t*2.7)*.05; flame.scaling.set(f,1+Math.sin(t*1.7)*.12,f); light.intensity=8.0+Math.sin(t*3.1)*.75; });
}
function makeSelectionRing(scene){
  const m=new BABYLON.StandardMaterial('sel_ring_mat',scene);
  m.emissiveColor=new BABYLON.Color3(.22,1.05,.92); m.diffuseColor=new BABYLON.Color3(0,0,0); m.disableLighting=true; m.alpha=.85;
  const ring=BABYLON.MeshBuilder.CreateTorus('selection_ring',{diameter:.98,thickness:.038,tessellation:56},scene);
  ring.rotation.set(0,0,0); ring.material=m; ring.isPickable=false; ring.isVisible=false;
  // soft radial pool of light inside the ring
  const S=256, cv=document.createElement('canvas'); cv.width=cv.height=S;
  const cx=cv.getContext('2d');
  const rg=cx.createRadialGradient(S/2,S/2,2,S/2,S/2,S/2);
  rg.addColorStop(0,'rgba(120,255,236,0.26)');
  rg.addColorStop(.62,'rgba(80,230,215,0.10)');
  rg.addColorStop(1,'rgba(80,230,215,0)');
  cx.fillStyle=rg; cx.fillRect(0,0,S,S);
  const tex=new BABYLON.DynamicTexture('sel_glow_tex',cv,scene,true); tex.update(); tex.hasAlpha=true;
  const gm=new BABYLON.StandardMaterial('sel_glow_mat',scene);
  gm.emissiveTexture=tex; gm.opacityTexture=tex; gm.diffuseColor=new BABYLON.Color3(0,0,0);
  gm.disableLighting=true; gm.backFaceCulling=false; gm.alpha=.9;
  const disc=BABYLON.MeshBuilder.CreateGround('selection_glow',{width:1.5,height:1.5},scene);
  disc.material=gm; disc.isPickable=false; disc.isVisible=false; disc.alphaIndex=4;
  scene.onBeforeRenderObservable.add(()=>{
    const g=state.selected;
    if(!g||!g.root){ ring.isVisible=false; disc.isVisible=false; return; }
    ring.isVisible=true; disc.isVisible=true;
    const p=g.root.position; const groundY=state.terrainTopY??0; ring.position.set(p.x,groundY+.035,p.z); disc.position.set(p.x,groundY+.018,p.z);
    const t=performance.now()*.004;
    const sc=1+Math.sin(t)*.05; ring.scaling.set(sc,sc,1);
    gm.alpha=.72+Math.sin(t*.8)*.18;
  });
}
async function addTerrainPolish(scene){
  if(!LEGACY_ISLAND){
    // The board in the sea: the simple sea and sky at every quality (the HD
    // ocean was dropped from high on 2026-11-07; TablefolkHD.buildSea is unused).
    if(window.TABLEFOLK_GFX?.lite) state.lite=true;
    state.terrainTopY=0;
    rebuildBoard(); rebuildBoardSupport(); fitBoardView();
    makeSelectionRing(scene);
    return;
  }
  // Light mode: the original simple voxel island (no imported cliffs, grass
  // GLBs, trees, house or detailed sea) to leave GPU memory for a big model.
  if(window.TABLEFOLK_GFX?.lite){
    makeSkyDome(scene); makeIslandBase(scene); makeVoxelIsland(scene); makeSea(scene);
    state.lite=true;
  } else if(window.TablefolkHD?.buildIsland){
    try{
      await window.TablefolkHD.buildIsland(scene,{ WORLD, state, hashNoise, smoothNoise, proceduralTerrainAt, addShadow });
    }catch(err){
      console.error('HD diorama failed, falling back to legacy terrain',err);
      makeSkyDome(scene); makeIslandBase(scene); makeVoxelIsland(scene); makeSea(scene);
    }
  } else {
    makeSkyDome(scene); makeIslandBase(scene); makeVoxelIsland(scene); makeSea(scene);
  }
  makeCampfire(scene,1.0,.45);
  makeSelectionRing(scene);
  // Invisible physics ground so props and characters rest on the island surface.
  const ground=BABYLON.MeshBuilder.CreateGround('physics_ground',{width:WORLD.w,height:WORLD.h},scene);
  ground.position.y=(state.terrainTopY??0)-.005; ground.isVisible=false; ground.isPickable=false;
  const groundBody=new BABYLON.PhysicsAggregate(ground,BABYLON.PhysicsShapeType.BOX,{mass:0,friction:.9,restitution:.02},scene);
  groundBody.body.setMotionType(BABYLON.PhysicsMotionType.STATIC);
  try{ groundBody.shape.filterMembershipMask=GROUND_FILTER; }catch{}
}

async function main(){ window.TABLEFOLK_STATE=state; window.TABLEFOLK_WORLD=WORLD; window.tablefolkSelectCharacter=selectCharacter; window.tablefolkWalk=walk; await window.tablefolkPacks?.ready.catch(e=>console.error('[packs] core pack failed to load',e)); const engine=await createEngine(); state.engine=engine; addEventListener('pagehide',()=>{ try{ engine.dispose(); }catch{} }); const scene=new BABYLON.Scene(engine); state.scene=scene; scene.onNewMaterialAddedObservable.add(m=>{ if('maxSimultaneousLights' in m) m.maxSimultaneousLights=8; });
  // Bones as shader uniforms, not a texture: on WebGPU every animated
  // skeleton's bone texture went up through a new staging buffer each frame
  // (14 a frame in the market village); uniforms took the village's CPU frame
  // from 9.4 to 6.3 ms (p95 20 -> 9 ms), 2026-11-08. Our rigs have 23-24
  // bones; WebGPU's uniform room (16384 vectors) holds thousands.
  // Set as the skeleton is made: onNewSkeletonAddedObservable comes a moment later, and a body drawn before it kept a shader that
  // reads a texture nobody fills any more: a pool of light and a speech bubble with nobody in them (2026-12-20).
  if(engine.isWebGPU){ const add=scene.addSkeleton; scene.addSkeleton=function(sk){ sk.useTextureToStoreBoneMatrices=false; return add.call(this,sk); }; }
  scene.clearColor=new BABYLON.Color4(.030,.058,.088,1);
  scene.fogMode=BABYLON.Scene.FOGMODE_EXP2; scene.fogDensity=.0075; scene.fogColor=new BABYLON.Color3(.045,.105,.145); const hk=await HavokPhysics(); scene.enablePhysics(new BABYLON.Vector3(0,-9.81,0),new BABYLON.HavokPlugin(true,hk));
  // fast-forward (worldSpeed): the frame's time times the speed, taken in fixed ~1/60 s steps (no bigger steps, no tunnelling)
  { const step0=scene._advancePhysicsEngineStep; if(step0) scene._advancePhysicsEngineStep=function(e){ const pe=this._physicsEngine, k=worldSpeed(); if(pe && k!==1){ if(pe.getSubTimeStep()!==17) pe.setSubTimeStep(17); return step0.call(this,Math.min(250,e*k)); } if(pe && pe.getSubTimeStep()===17) pe.setSubTimeStep(0); return step0.call(this,e); }; } if(window.TABLEFOLK_STILL_MODE){ try{ scene.getPhysicsEngine()?.setTimeStep(0); console.warn('TABLEFOLK: still mode - physics frozen'); }catch(e){} }
  // Initial three-quarter composition: house high-right, fire/character left of
  // centre, and the near tree/crates framing the lower-right foreground.
  const camera=new BABYLON.ArcRotateCamera('camera',-Math.PI*.69+Math.PI,1.16,20.5,new BABYLON.Vector3(.9,.62,-.15),scene); state.camera=camera; camera.fov=.46; camera.lowerRadiusLimit=.25; camera.upperRadiusLimit=60; camera.panningSensibility=60; camera.minZ=.5; camera.maxZ=600; camera.upperBetaLimit=1.42; camera.lowerBetaLimit=.22; if(!engine._isCpu2D){ camera.attachControl(canvas,true); setupMouseWheelZoom(camera); setupPivotOrbit(camera); }
  let clickStart=null;
  if(!engine._isCpu2D) canvas.addEventListener('pointerdown',e=>{ if(e.button===0){ clickStart={x:e.clientX,y:e.clientY}; } });
  if(!engine._isCpu2D) canvas.addEventListener('pointerup',e=>{
    if(e.button===0 && clickStart){
      const moved=Math.abs(e.clientX-clickStart.x)+Math.abs(e.clientY-clickStart.y); clickStart=null;
      if(moved<5){
        const pick=scene.pick(scene.pointerX,scene.pointerY);
        if(pick?.hit && pick.pickedPoint){
          const tx=Math.round(pick.pickedPoint.x), tz=Math.round(pick.pickedPoint.z);
          if(state.spawnMode.enabled){
            Promise.resolve(spawnAt(state.spawnMode.type,tx,tz)).catch(err=>console.error('spawn failed',err));
            return;
          }
          // With an avatar (2026-12-12): a click attacks, like F; Ctrl-click (⌘ on a Mac)
          // walks there. A thing still gets what E does on it (play.js clickUse), a
          // character that is not a foe is still selected, Alt-click recentres the camera.
          const av=state.playerAvatar, owner=pick.pickedMesh?.metadata?.ownerId, walkClick=e.ctrlKey||e.metaKey||window.tablefolkModes?.mode?.()==='turns';   // turn mode: a click walks, square by square
          if(av && !walkClick && !e.altKey && !state.spawnMode.enabled && clickAttack(av,pick,owner)) return;
          // A thing (a book or an item, a chest, a bed or a seat): what E does
          // on it, walking there first when out of reach (play.js clickUse).
          if(!e.altKey && window.tablefolkPlay?.clickUse?.(pick)) return;
          // First person walks with the keys only; a click never sends you off.
          if(state.firstPerson) return;
          // Ctrl-click on the ground walks the avatar there (clicks on
          // characters still select them).
          if(av && walkClick && !e.altKey && !owner && !av.turnMove && !av.falling){
            if(state.npcBusy || av.defeated) return;
            // past the board's edge (the road running off it): to the rim square on the way
            const bx=WORLD.halfW-1, bz=WORLD.halfH-1;
            walk(av,{type:'coord',x:Math.max(-bx,Math.min(bx,tx)),z:Math.max(-bz,Math.min(bz,tz))}); state.followAvatar=true;
            state.clickTarget={x:tx,z:tz,at:performance.now()};   // scenario.js: a click on the rim by an edge way out goes on
            if(av.turnMove) window.tablefolkPlay?.acted('move');
            return;
          }
          if(state.noClickPan) return;   // (a game with its own overhead camera: a click that missed a button threw the view there)
          if(state.cameraMode!=="follow") camera.setTarget(new BABYLON.Vector3(tx,0.6,tz),false,false,true); state.zoomFocus=new BABYLON.Vector3(tx,0.6,tz);
        }
      }
    }
  });
  canvas.addEventListener('contextmenu',e=>{ e.preventDefault(); if(e.ctrlKey && e.button===0) return;   // a Mac's Ctrl-click is a walk, not the right button
  const pick=scene.pick(scene.pointerX,scene.pointerY); if(pick?.hit && pick.pickedPoint){ const tx=Math.round(pick.pickedPoint.x), tz=Math.round(pick.pickedPoint.z); let info=`tile (${tx},${tz})`; const m=pick.pickedMesh; const mm=meta(m); if(mm?.type && mm.type!=='tile') info+=` - ${mm.type} (${mm.state||'intact'})`; const owner=m?.metadata?.ownerId; if(owner){ const g=state.characters.find(x=>x.id===owner); if(g) info+=` - ${g.id} (${g.anim||'idle'})`; } log(info); } });
  canvas.addEventListener('pointermove',e=>{ if((e.buttons&2) && !state.firstPerson){ e.preventDefault(); const dx=e.movementX*0.02, dy=e.movementY*0.02; const right=camera.getDirection(BABYLON.Vector3.Right()); const up=camera.getDirection(BABYLON.Vector3.Up()); const newTarget=camera.target.add(right.scale(dx)).subtract(up.scale(dy)); newTarget.y=camera.target.y; camera.target.copyFrom(newTarget); state.zoomFocus=camera.target.clone(); } });
  // The light (sky.js, 2026-11-20): one directional sun/moon with a shadow
  // map fitted around the camera's target, a hemispheric sky fill, the time
  // of day; local lights (lamps, fires, spells) are added by their objects.
  // The old diorama rig (a point "key" with a cubemap shadow, a teal rim and
  // a cool fill) is gone.
  LOOK()?.applyTonemap(scene,{exposure:1.0,contrast:1.06,tonemap:'neutral',grade:false});
  const rig=window.tablefolkSky.init(scene,camera);
  state.sun=rig.sun; state.shadow=rig.shadow;
  // Image-based light: broad, soft shape cues; its strength follows the time of day (sky.js).
  if(!engine._isCpu2D){
    const envTexture=BABYLON.CubeTexture.CreateFromPrefilteredData((window.tablefolkVendorUrl||(u=>u))('https://assets.babylonjs.com/environments/studio.env'),scene);
    scene.environmentTexture=envTexture;
  }
  // Diorama polish: soft bloom on emissives, gentle vignette, and a subtle tilt-shift depth of field.
  if(window.TABLEFOLK_GFX?.lite || window.TABLEFOLK_TABLETOP){
    // Light mode: no post-process pipeline, SSAO or glow layer (each holds
    // full-screen render targets). The tabletop view skips them too: no
    // tilt-shift blur or vignette on a printed map.
  } else try{
    const rp=new BABYLON.DefaultRenderingPipeline('drp',true,scene,[camera]);
    rp.fxaaEnabled=true;
    // subtle bloom (lamps, fire, spells), a very light neutral vignette
    rp.bloomEnabled=true; rp.bloomThreshold=.9; rp.bloomWeight=.14; rp.bloomScale=.5; rp.bloomKernel=48;
    rp.vignetteEnabled=true; rp.vignetteWeight=.45; rp.vignetteStretch=.6; rp.vignetteColor=new BABYLON.Color4(0,0,0,0);
    rp.sharpenEnabled=true; rp.sharpen.edgeAmount=.12; rp.sharpen.colorAmount=1;
    rp.imageProcessing.vignetteBlendMode=BABYLON.ImageProcessingConfiguration.VIGNETTEMODE_MULTIPLY;
    rp.samples=4;
   
    // Tilt-shift depth of field. The old comment promised this but it was never
    // enabled. Focus tracks the camera target so the island centre stays sharp.
    rp.depthOfFieldEnabled=false;
    state.renderPipeline=rp;
    // Ambient occlusion is what makes the reference read as sculpted clay
    // rather than flat colour. Neither the imported GLBs (Tripo bakes a pure
    // white AO channel) nor the procedural terrain carried any before this.
    // Medium quality: no SSAO (several full-screen render targets).
    if(window.TABLEFOLK_GFX?.quality!=='medium') state.ssao=LOOK()?.setupSSAO(scene,camera,{radius:.7,strength:1.6,samples:16,maxZ:60});
    const gl=new BABYLON.GlowLayer('hd_glow',scene,{ mainTextureFixedSize:512, blurKernelSize:44 });
    gl.intensity=.3;
    state.glowLayer=gl;
  }catch(e){ console.warn('render pipeline unavailable, continuing without post fx',e); }
  state.materials={
    grass:mat(scene,'grass','grass_meadow.png',{uScale:1,vScale:1}), dirt:mat(scene,'dirt','dirt_loam.png',{uScale:1,vScale:1}), stone:mat(scene,'stone','stone_soft.png',{uScale:1,vScale:1}),
    grassSurf:mat(scene,'grassSurf','grass_meadow.png',{uScale:7.5,vScale:7.5}), dirtSurf:mat(scene,'dirtSurf','dirt_loam.png',{uScale:5.8,vScale:1.3}), stoneSurf:mat(scene,'stoneSurf','stone_soft.png',{uScale:3.4,vScale:3.0}),
    grassBase:colorMat(scene,'grass_base',new BABYLON.Color3(.17,.25,.14)), dirtBase:colorMat(scene,'dirt_base',new BABYLON.Color3(.27,.19,.12)), stoneBase:colorMat(scene,'stone_base',new BABYLON.Color3(.28,.28,.26)), waterBase:colorMat(scene,'water_base',new BABYLON.Color3(.06,.13,.15)),
    cracked:mat(scene,'cracked','cracked_wall.png',{uScale:1.2,vScale:1.2}), wood:mat(scene,'wood','wood_planks.png',{uScale:1.2,vScale:1.2}), mushroom:mat(scene,'mushroom','mushroom_cap.png',{uScale:1.05,vScale:1.05}), canvas:mat(scene,'canvas','canvas_fabric.png',{uScale:1.4,vScale:1.4}), tablefolk:mat(scene,'critter_clay','critter_clay.png',{uScale:1,vScale:1}), magic:mat(scene,'magic','magic_crystal.png',{emissive:new BABYLON.Color3(.07,.34,.34)}), fire:colorMat(scene,'fire',new BABYLON.Color3(1,.31,.08),new BABYLON.Color3(.85,.18,.04)), burned:colorMat(scene,'burned',new BABYLON.Color3(.12,.09,.07)), water:makeWaterMaterial(scene), grassBlade:colorMat(scene,'grass_blade',new BABYLON.Color3(.25,.43,.18)), grassBlade2:colorMat(scene,'grass_blade2',new BABYLON.Color3(.36,.49,.20)), pebble:colorMat(scene,'pebble',new BABYLON.Color3(.39,.38,.32)), hole:colorMat(scene,'hole',new BABYLON.Color3(.06,.035,.022)), bot:colorMat(scene,'bot',new BABYLON.Color3(.47,.55,.58)), darkwood:colorMat(scene,'darkwood',new BABYLON.Color3(.26,.14,.07)), hat1:colorMat(scene,'hat_moss',new BABYLON.Color3(.18,.38,.21)), hat2:colorMat(scene,'hat_clay',new BABYLON.Color3(.58,.25,.16)), hat3:colorMat(scene,'hat_blue',new BABYLON.Color3(.18,.28,.48)), belly1:colorMat(scene,'belly_cream',new BABYLON.Color3(.78,.72,.48)), belly2:colorMat(scene,'belly_blue',new BABYLON.Color3(.36,.55,.68)), belly3:colorMat(scene,'belly_pink',new BABYLON.Color3(.70,.42,.53)), foot:colorMat(scene,'foot_dark',new BABYLON.Color3(.12,.17,.13))
  };
  // Demo-first blank world: retain the terrain as a canvas, but do not populate
  // the old RPG cast, buildings, border walls, or random props on first load.
  await addTerrainPolish(scene);
  // Catch every model created during async terrain/scenery construction,
  // including merged terrain, imported GLBs, vegetation, and decorative props.
  registerAllShadowMeshes(scene);
  // Babylon otherwise takes the first N scene lights, so the late-created
  // campfire/lantern lose to broad fill lights. Put practicals first; material
  // shaders then get both practical pools plus the shared key/rim within four.
  const lightPriority={campfire_light:0,hd_lantern_light:1,sun:2,sky_fill:3};
  scene.lights.sort((a,b)=>(lightPriority[a.name]??50)-(lightPriority[b.name]??50));
  // Everything matte (look.js matte): no forced gloss; water keeps its sheen.
  for(const material of scene.materials){
    if('maxSimultaneousLights' in material) material.maxSimultaneousLights=8;
    if(/water|sea/.test(material.name)) continue;
    LOOK()?.matte(material);
  }
  // Light mode's legacy sea/tiles are StandardMaterials: the pass above gives
  // them full-white specular, which under the strong key light turned the
  // sea into a white sheet and left a glare patch on the tiles. They also get
  // no environment light, so lift them with a little emissive instead.
  // The scene's lights are calibrated for PBR (the key is a 200-intensity
  // point light with glTF falloff), which over-exposes StandardMaterials, so
  // give the light island PBR materials like the HD diorama's.
  if(state.lite){
    const pbr=(name,col,rough,alpha=1)=>{ const m=new BABYLON.PBRMaterial(name,scene); m.albedoColor=col; m.metallic=0; m.roughness=rough; m.environmentIntensity=.85; m.specularIntensity=.5; m.maxSimultaneousLights=8; if(alpha<1) m.alpha=alpha; return m; };
    const island=scene.getMeshByName('voxel_island');
    if(island){ island.material=applyClayLook(pbr('voxel_pbr',new BABYLON.Color3(1,1,1),.3),scene,{detail:.1}); }
    const sea=scene.getMeshByName('sea');
    if(sea) sea.material=pbr('sea_pbr',new BABYLON.Color3(.05,.15,.24),.16,.96);
  }
  // Imported grass slabs have their visible top around y=.30. Gameplay and
  // legacy scenery were authored for y=0, which buried characters, fences,
  // tents and loose props halfway into the new terrain. Lift only those scene
  // objects; HD terrain/scenery already owns its correct elevation.
  const TERRAIN_CONTENT_LIFT=state.terrainTopY??0;
  const terrainOwned=m=>m.name.startsWith('hd_') || m.name==='hd_sky' || m.name==='spawn_pick_plane';
  for(const m of scene.meshes){
    if(!terrainOwned(m) && !m.parent && m.position.y>-0.15) m.position.y+=TERRAIN_CONTENT_LIFT;
  }
  // The visible continuous terrain is intentionally non-pickable; preserve a
  // simple invisible pick plane now that buildWorld() no longer creates tile meshes.
  if(LEGACY_ISLAND){ const spawnPickPlane=BABYLON.MeshBuilder.CreateGround('spawn_pick_plane',{width:WORLD.w,height:WORLD.h,subdivisions:1},scene);
  spawnPickPlane.position.y=.025; spawnPickPlane.isPickable=true; const _spm=new BABYLON.StandardMaterial('spawn_pick_mat',scene); _spm.alpha=0; _spm.disableLighting=true; spawnPickPlane.material=_spm; }
  scene.onPointerObservable.add(pi=>{ if(pi.type!==BABYLON.PointerEventTypes.POINTERPICK || !pi.pickInfo?.hit) return; const m=pi.pickInfo.pickedMesh; const owner=m?.metadata?.ownerId; const g=state.characters.find(x=>owner===x.id || m.name.startsWith(x.id+'_')); if(g){ state.zoomFocus=new BABYLON.Vector3(g.root.position.x,0.6,g.root.position.z); return selectCharacter(g); } const mm=meta(m); const target=logicalTarget(m); if(pi.pickInfo.pickedPoint) state.zoomFocus=new BABYLON.Vector3(pi.pickInfo.pickedPoint.x,0.6,pi.pickInfo.pickedPoint.z); if(mm?.interactive){ state.target=target; const tp=target.getAbsolutePosition?.()||pi.pickInfo.pickedPoint; state.zoomFocus=new BABYLON.Vector3(tp.x,0.6,tp.z); log('target: '+(mm.type||target.name)+' / '+(mm.state||'intact')); updatePerceptionUI(); } });
  setupUI(); installWorldAPI();
  // A link's world replaces the saved one at once: not restored first (its bodies and
  // props were a second build under the loading cover), and no stand-in character.
  const linkedWorld=/(?:^#|&)(s(?:cenario)?|handoff)=/.test(location.hash) || new URLSearchParams(location.search).has('scenario');
  const restored=linkedWorld || await loadWorldState();
  if(!restored){
    const g=await createGeneratedCritter(scene,'folk1',new BABYLON.Vector3(0,.06,0));
    setCharacterLogicalPosition(g,new BABYLON.Vector3(0,0,0));
    setBrainConfig(g.id,{style:'helpful character',personality:'helpful and friendly',fireballTemptation:20,chaos:1});
    refreshAgentSelect(); selectCharacter(g); saveWorldState();
    log('blank demo world ready with one character');
  }
  // While a character's brain is generating (TABLEFOLK_PAUSE_RENDER), keep
  // rendering (full speed by default; can be reduced to give the model more
  // GPU). Graphics pane setting (localStorage tablefolkThinkFps): 0 = pause like
  // before, 60 = full speed.
  let lastFrameAt=performance.now(), lastAnimAt=performance.now();
  const speakFps=()=>{ const v=+localStorage.getItem('tablefolkSpeakFps'); return v>0?v:15; };
  const thinkFps=()=>{ const v=Number(localStorage.getItem('tablefolkThinkFps')); return Number.isFinite(v)&&localStorage.getItem('tablefolkThinkFps')!==null ? v : 60; };
  scene.onBeforeRenderObservable.add(()=>{ if(TABLEFOLK_FORCE_NO_RENDER) return; const now=performance.now(), raw=Math.min(.3,(now-lastAnimAt)/1000), dt=Math.min(.1,raw); lastAnimAt=now; window.TablefolkPerf?.begin('animate.characters'); animate(dt,raw); window.TablefolkPerf?.end('animate.characters'); }); engine.runRenderLoop(()=>{
    if(TABLEFOLK_FORCE_NO_RENDER) return;
    if(renderHeldUntil && performance.now()<renderHeldUntil) return;
    // GPU back-pressure: the model shares the GPU, and while it works our
    // frames queued behind it (seconds each, and WebGPU calls then blocked
    // the page). At most two frames in flight: a busy GPU slows the picture
    // instead of jamming it, and input stays live.
    if(gpuFramesInFlight>=2) return;
    // (the player walking keeps at least 15 frames a second: input never waits on a reply)
    if(window.TABLEFOLK_PAUSE_RENDER){ const fps=playerKeyWalking()?Math.max(15,thinkFps()):thinkFps(); if(fps<=0) return; if(fps<60 && performance.now()-lastFrameAt<1000/fps) return; }
    if(TABLEFOLK_FPS_CAP && performance.now()-lastFrameAt<1000/TABLEFOLK_FPS_CAP) return;
    // under the loading cover: 15 frames a second (enough to compile shaders; the rest goes to building)
    if(window.tablefolkLoading?.coverUp && performance.now()-lastFrameAt<window.tablefolkLoading.frameMs) return;
    // Breeze in the browser shares the GPU with the picture, and must keep up with real
    // time while it speaks: full graphics at 60 fps left it under 0.43x, 15 fps about 1.07x
    // after the first sound (RTX 2060). Graphics pane, localStorage tablefolkSpeakFps; 60 = no cap.
    // ZONOS3-Mini (zonos-web) is far lighter: capped only when tablefolkSpeakFpsZonos is set.
    if(window.tablefolkTTS?.running && (window.tablefolkTTS.engine==='breeze-web' || (window.tablefolkTTS.engine==='zonos-web' && localStorage.getItem('tablefolkSpeakFpsZonos')))){ const fps=speakFps(); if(fps<60 && performance.now()-lastFrameAt<1000/fps) return; }
    if(engine._isCpu2D && performance.now()-lastFrameAt<50) return;
    lastFrameAt=performance.now();
    try{ scene.render(); if(engine._isCpu2D) window.tablefolkCpu2D?.draw?.(); window.TABLEFOLK_FRAMES=(window.TABLEFOLK_FRAMES||0)+1; }
    catch(e){ if(!window._tfLastRenderErr){ window._tfLastRenderErr=e?.message||String(e); console.error('[render]',e); } }
    // (TABLEFOLK_GPU_LAT: the longest submit-to-done of a frame, ms, since a test last reset it)
    const dev=engine._device; if(dev?.queue?.onSubmittedWorkDone){ gpuFramesInFlight++; const ts=performance.now(); const done=()=>{ gpuFramesInFlight--; const l=performance.now()-ts; if(l>(window.TABLEFOLK_GPU_LAT||0)) window.TABLEFOLK_GPU_LAT=l; }; dev.queue.onSubmittedWorkDone().then(done,done); }
    const recorder=window.tablefolkFrameRecorder;
    if(recorder?.wantsFrame?.()) recorder.captureAfterRender(engine).catch(err=>recorder.fail?.(err));
  });
  window.addEventListener('resize',()=>engine.resize());
  // Deterministic render-harness readiness signal. Art review tools wait for
  // this instead of guessing from mesh counts or sleeping for minutes.
  window.TABLEFOLK_SCENE_READY=true;
  window.dispatchEvent(new CustomEvent('tablefolk-scene-ready',{detail:{meshes:scene.meshes.length,materials:scene.materials.length}}));
  log('v14.5 loaded: fixed north-up perception UI + blank hidden cells + facing cone + LOS'); updatePerceptionUI(); }
main().catch(err=>{ console.error(err); const m=String(err?.message||err), gfx=/webgl|webgpu|gpu|context|adapter|device/i.test(m);
  try{ window.tablefolkLoading?.hide?.(); }catch{}
  window.tablefolkCannotStart?.(gfx?'The graphics stopped working, so the world cannot be drawn.':'Something went wrong while the world was being set up.',
    (gfx?'Close the browser completely and open it again: that usually brings the graphics back. Then try again here. ':'Try again. ')+'('+m.slice(0,200)+')'); });
