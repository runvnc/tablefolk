(() => {
  const BUILTINS=['alba','azelma','cosette','eponine','fantine','javert','jean','marius'];
  // Custom voice conditioning samples must be short: the MIMI encoder runs over
  // the whole clip in one tensor, and long / frame-un-aligned inputs make ONNX
  // throw (surfacing as 'worker error <number>'). Cap at 12 s and frame-align
  // to the model's samples-per-frame (1920 @ 24 kHz) so encoding always works.
  const MAX_CUSTOM_VOICE_SAMPLES = 24000 * 16;   // 16 seconds at 24 kHz
  const CUSTOM_FRAME = 1920;                      // MIMI samples per frame
  const clamp=(v,a,b)=>v<a?a:(v>b?b:v);

  // Speech engines, swappable: the same messages, another worker. The
  // choice: this browser's (the voice pane, localStorage tablefolkTtsEngine),
  // else the server's default (admin page, /api/voices), else the first.
  // The workers live in libs/voice (@tablefolk/voice); they take the R2 mirror only where
  // the page allows it (window.tablefolkMirrorAllowed: world-integration.js, @tablefolk/models).
  // pack voices: the world's own (scenario "voices", app/tts/voice-sample.js) before the library's
  const packVoice=id=>(window.TABLEFOLK_SCENARIO_VOICES||[]).find(x=>x.id===id)||(window.TABLEFOLK_PACK_VOICES||[]).find(x=>x.id===id);
  window.tablefolkPackVoice=packVoice;
  // where a pack voice's sample is: a world's voice carries it (a data URL), the library's are files
  const voiceUrl=(v,file)=>/^(data:|blob:|https?:)/.test(file)?file:(window.tablefolkPacks?.base||'./assets/')+'voices/'+file+'?v='+(v.v||'');
  window.tablefolkVoiceUrl=voiceUrl;
  const decodeSample=async(v,file)=>{ if(window.tablefolkVoiceSample) return window.tablefolkVoiceSample.decode(voiceUrl(v,file)); const r=await fetch(voiceUrl(v,file)); if(!r.ok) throw new Error('voice sample '+r.status); return (await new OfflineAudioContext(1,1,24000).decodeAudioData(await r.arrayBuffer())).getChannelData(0).slice(); };
  // ZONOS3-Mini's built-in voices (libs/voice/zonos-web-worker.js ZONOS_VOICES) as Pocket-TTS's for the other engines
  const ZONOS_BUILTINS={cillian:'marius',imogen:'azelma',jett:'jean',morgana:'fantine',rupert:'javert',sakura:'cosette',savannah:'alba',thaddeus:'javert',willow:'eponine',wyatt:'jean'};
  window.TABLEFOLK_ZONOS_BUILTINS=ZONOS_BUILTINS;
  const mirrorOk=()=>window.tablefolkMirrorAllowed?.()??/(^|\.)tablefolk\.world$|^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  // the player's choice of download source (Settings → This device; @tablefolk/models sourcePreference)
  const sourcePref=()=>window.tablefolkModelSource?.get?.()||'auto';
  const ENGINES={
    'pocket-18m':{label:'Pocket-TTS small (18M, ~40 MB, English)',worker:'/libs/voice/pocket18-worker.js',languages:false},
    'pocket-100m':{label:'Pocket-TTS (100M, ~120 MB, 5 languages)',worker:'/libs/voice/pocket-worker.js',languages:true},
    // Breeze TTS 2 compiled for the browser (tools/breeze-web/): WebGPU, the 2.46 GB model downloaded
    // once into OPFS; library voices cloned from sample + transcript (cloneByText); shows its download
    // ZONOS3-Mini (Zyphra, Apache-2.0) in this browser: its own WebGPU engine (libs/voice/zonos-web/), ~1 GB
    // downloaded once into Cache Storage; library voices cloned from their sample (a speaker embedding,
    // precomputed in assets/voices/zonos-embeddings.json); the first choice when the card has room
    'zonos-web':{stream:true,label:'ZONOS3-Mini in this browser (natural, 43 languages; ~1 GB download once; WebGPU, about 1.5 GB of graphics memory)',worker:'/libs/voice/zonos-web-worker.js',languages:true,cloneBySample:true,progress:true},
    'breeze-web':{warmup:true,stream:true,label:'Breeze TTS 2 in this browser (3B; 2.5 GB download once; WebGPU, about 3 GB of graphics memory)',worker:'/libs/voice/breeze-web-worker.js',languages:false,cloneByText:true,progress:true},
    // Ming-3.0-tts-0.5B (Ant Group, MIT) on the processor (ming-wasm, app/tts/ming/): no cloning; each voice is a
    // description of the voice and of how it speaks now (describeFor: the voice's own words, a world voice's
    // "instruct", the character's mood). Chosen only in the voice settings (2026-12-15)
    'ming-web':{stream:true,describes:true,label:'Ming 3.0 in this browser (expressive: speaks in the mood of the moment; 810 MB download once; runs on the processor, needs a fast one)',worker:'/app/tts/ming/engine-worker.js',languages:false,progress:true},
    // the last resort: the browser's own speechSynthesis (no download, no graphics card; no lip sync, not placed in space)
    'browser':{label:'the browser\'s own speech (no download)',browser:true,languages:false},
  };
  // ---- a voice engine that crashes never crashes again (2026-11-22) ----
  // A crash, a lost graphics device, running out of memory, a load that fails or a
  // line that never sounds: the engine is marked failed for this session (sessionStorage:
  // a reload in the same tab keeps it), noted in diagnostics with the reason, and the
  // next lighter voice takes over with a one-time toast. It is tried again only when the
  // player picks it in the Voice pane (setEngine).
  const FAIL_KEY='tablefolkVoiceFailed';
  // A slow line ("no sound for 30 s": a first line while the graphics card compiles, a voice sample being read) is
  // only for this page: a reload tries the engine again (ZONOS3-Mini was given up for the whole tab after one slow
  // first line, 2026-12-14). Crashes, lost devices and memory stay for the session.
  const pageFailed={};
  const SLOW=/no sound for/i;
  const storedFailed=()=>{ try{ return JSON.parse(sessionStorage.getItem(FAIL_KEY)||'{}'); }catch{ return {}; } };
  try{ const m=storedFailed(); let ch=false; for(const k of Object.keys(m)) if(SLOW.test(m[k]?.reason||'')){ delete m[k]; ch=true; } if(ch) sessionStorage.setItem(FAIL_KEY,JSON.stringify(m)); }catch{}
  const failedMap=()=>({...storedFailed(),...pageFailed});
  const failedHere=id=>!!failedMap()[id];
  function markFailed(id,reason){ if(SLOW.test(reason||'')){ pageFailed[id]={reason,at:Date.now()}; return; } const m=storedFailed(); m[id]={reason,at:Date.now()}; try{ sessionStorage.setItem(FAIL_KEY,JSON.stringify(m)); }catch{} }
  function clearFailed(id){ delete pageFailed[id]; const m=storedFailed(); if(!m[id]) return; delete m[id]; try{ sessionStorage.setItem(FAIL_KEY,JSON.stringify(m)); }catch{} }
  // lighter: the heavy graphics-card voices fall to Pocket-TTS small (on the processor), it to the browser's
  const LIGHTER={'ming-web':'pocket-18m','zonos-web':'pocket-18m','breeze-web':'pocket-18m','pocket-100m':'pocket-18m','pocket-18m':'browser'};
  function lighterThan(id){ let n=LIGHTER[id]; while(n&&failedHere(n)) n=LIGHTER[n]; return n||null; }
  // what a crash message means, in words
  function failWhy(msg){ const m=String(msg||''); return /out of memory|OOM|allocat|silence/i.test(m)?'the graphics card ran out of memory':/device (was )?lost|GPU device/i.test(m)?'the graphics card dropped it (device lost)':/network|fetch|download/i.test(m)?'its download failed':/no WebGPU|adapter/i.test(m)?'no WebGPU here':m.slice(0,140)||'it stopped working'; }
  // Graphics memory the scene takes beyond what a brain's needGB already allows for (about
  // half a gigabyte of drawing): graphics-settings.js tablefolkGfxGB (measured textures, or
  // the quality's floor). A heavy voice is left out when the brain and the graphics leave too little.
  const gfxExtraGB=()=>{ try{ return Math.max(0,(window.tablefolkGfxGB?.()??0)-.5); }catch{ return 0; } };
  // Breeze in the browser is never picked by itself: only when the player chooses it in the Voice pane.
  // (The engine 'breeze', a breeze-server on the player's computer, was removed on 2026-11-21: a saved
  // choice of it falls back to the default, chooseEngine.)
  // Each engine's measured speed on this machine (seconds of speech per second
  // of work, smoothed), kept across visits: it sizes the buffer before a line
  // starts (an engine slower than speech would stutter) and rules Breeze out.
  const speeds=()=>{ try{return JSON.parse(localStorage.getItem('tablefolkTtsRtfx')||'{}');}catch{return{};} };
  const speedKey=e=>e==='breeze-web'?'breeze-web-2':e;   // -2: since rtfx leaves out the wait before audio (older figures are far too low)
  function noteSpeed(engine,m){ if(!(m?.rtfx>0) || !(m.audioDuration>1)) return; const all=speeds(), k=speedKey(engine); all[k]=all[k]?all[k]*.6+m.rtfx*.4:m.rtfx; try{localStorage.setItem('tablefolkTtsRtfx',JSON.stringify(all));}catch{} }
  // seconds of audio to hold before playing a line of this length: an engine
  // making r seconds a second needs (1-r) of the line ahead (at most 8 s)
  // stream (Breeze in the browser): play the moment the first chunk arrives and
  // keep playing while it generates; no head start (2026-11-07, the user's call).
  // (a streaming engine measured slower than speech here holds back like the others: Ming on a slow processor, 2026-12-15)
  function holdFor(engine,text){ const base=settings().bufferMs/1000, r=speeds()[speedKey(engine)]; if(ENGINES[engine]?.stream && !(r>0 && r<1.1)) return .05; if(!r || r>=1.15) return base; return Math.max(base,Math.min(8,(1-r/1.1)*String(text||'').length/14+.3)); }
  let serverEngine=null;
  const serverDefault=()=>serverEngine||(serverEngine=Promise.race([fetch('/api/voices').then(r=>r.ok?r.json():{}).then(d=>d.ttsEngine).catch(()=>null),new Promise(r=>setTimeout(()=>r(null),1500))]));
  // The graphics-memory budget behind the voice choice, as the checks below saw it at decision time
  // (diagnostics.js "Memory budget" shows it, This device): window.tablefolkBudget.voice =
  // { at, base: { usableGB, memWhy, model, modelGB, modelFrom, context, freeAfterModel, quality, gfxGB,
  // gfxExtraGB, free }, engines: { id: { need, free, why } }, pick, pickWhy }. base: the brain's share as
  // world-integration.js's freeGB getter takes it (memGB, else needGB, else 3), so usableGB is that getter's.
  function budgetBase(){
    const d=window.tablefolkDevice, hw=d?.hw, m=window.tablefolkBrainInfo?.(), f=d?.freeGB;
    if(f==null||Number.isNaN(f)) return null;
    const modelGB=m?.memGB??m?.needGB??3; let gfx=null; try{ gfx=window.tablefolkGfxGB?.()??null; }catch{}
    const gx=gfxExtraGB();
    return {usableGB:+(f+modelGB).toFixed(2),memWhy:hw?.memWhy||'',gpu:hw?.gpu||'',shared:!!hw?.shared,model:m?.label?.replace(/ \(.*/,'')||m?.key||'?',modelGB,
      modelFrom:m?.memGB!=null?(m?.memWhy||'measured on the card')+(m?.context?', with its '+m.context+'-token context':''):m?.needGB!=null?'the size it is picked at (needGB: the model, its context and 0.5 GB of drawing)':'a guess (3 GB)',
      freeAfterModel:+f.toFixed(2),quality:window.TABLEFOLK_GFX?.quality||'',gfxGB:gfx==null?null:+gfx.toFixed(2),gfxExtraGB:+gx.toFixed(2),free:+(f-gx).toFixed(2),tight:!!window.tablefolkTightCard?.()};
  }
  function noteBudget(id,need,free,why){
    const B=(window.tablefolkBudget||={}), V=(B.voice||={engines:{}});
    V.at=Date.now(); V.base=budgetBase()||V.base||null; V.engines[id]={need,free:free==null?null:+free.toFixed(2),why};
  }
  // (o.free: the free memory the check compared against)
  async function breezeWebWhyNot(){ const o={free:null}, why=await breezeWebCheck(o); noteBudget('breeze-web',2.6,o.free,why); return why; }
  async function zonosWhyNot(){ const o={free:null}, why=await zonosCheck(o); noteBudget('zonos-web',2,o.free,why); return why; }
  // Breeze TTS 2 in this browser (breeze-web): WebGPU with shader-f16 and JSPI
  // (browser-check.js) and room on the graphics card beside the characters'
  // model (libs/device/index.js through world-integration.js: 3 GB and half a
  // gigabyte). '' when it fits, else why not, in words for the readout.
  async function breezeWebCheck(o){
    const B=window.tablefolkBrowser;
    if(B?.needs?.breezeWeb) return B.needs.breezeWeb;
    // a phone reports its whole (shared) memory, at most 8 GB, which looks like
    // room; Breeze beside the chat model is too much for it: Pocket-TTS there
    if(B?.mobile ?? /Android|iPhone|iPad|iPod/.test(navigator.userAgent)) return 'a phone or tablet: Pocket-TTS is lighter';
    if(!navigator.gpu) return 'no WebGPU in this browser';
    for(let i=0;i<60&&!window.tablefolkDevice;i++) await new Promise(r=>setTimeout(r,100));
    if(failedHere('breeze-web')) return 'it failed here this session ('+failedMap()['breeze-web'].reason+')';
    const d=window.tablefolkDevice, free=d?.freeGB==null?null:d.freeGB-gfxExtraGB(); o.free=free;
    if(free==null||Number.isNaN(free)) return 'the graphics card\'s memory is not known';
    // Breeze wants ~3.5 GB, or ~2.6 with its text encoder on the processor (breezeTeCpu)
    if(window.tablefolkTightCard?.()) return 'the characters\' model only just fits this graphics card (Bonsai 2.5 27B on 12 GB): no room for Breeze';
    if(free<2.6) return `${Math.round(free*10)/10} GB of graphics memory left beside the characters' model; Breeze wants 2.6 (3.5 for its fastest start)`;
    if((speeds()['breeze-web-2']??1)<.9) return 'measured slower than speech on this machine before';
    return '';
  }
  const BREEZE_WEB_READY='tablefolkBreezeWebReady', ZONOS_READY='tablefolkZonosWebReady';
  // ZONOS3-Mini in this browser: WebGPU alone (no shader-f16, no JSPI) and 2 GB of graphics
  // memory beside the characters' model (its weights are ~0.9 GB). '' when it fits; not after it
  // ran out of memory here in the last day (the worker's error with fatal: true).
  async function zonosCheck(o){
    const B=window.tablefolkBrowser;
    if(B?.needs?.zonosWeb) return B.needs.zonosWeb;
    // phones: Android with 8 GB or more (Zyphra measured it in a Pixel 9's browser; not tried here).
    // A phone's freeGB is its whole shared memory, so it is not counted; iPhones and iPads stay on Pocket-TTS
    const mobile=B?.mobile ?? /Android|iPhone|iPad|iPod/.test(navigator.userAgent);
    if(mobile && !/Android/.test(navigator.userAgent)) return 'an iPhone or iPad: Pocket-TTS is lighter';
    if(mobile && !(navigator.deviceMemory>=8)) return 'a phone with under 8 GB of memory: Pocket-TTS is lighter';
    if(!navigator.gpu) return 'no WebGPU in this browser';
    for(let i=0;i<60&&!window.tablefolkDevice;i++) await new Promise(r=>setTimeout(r,100));
    if(failedHere('zonos-web')) return 'it failed here this session ('+failedMap()['zonos-web'].reason+')';
    const free0=mobile?8:window.tablefolkDevice?.freeGB;
    if(free0==null||Number.isNaN(free0)) return 'the graphics card\'s memory is not known';
    const gx=mobile?0:gfxExtraGB(), free=free0-gx; o.free=free;
    // measured 2026-11-15 (nvidia-smi): 1.45 GB loaded and speaking, 1.7 with the voice encoder (cloning)
    if(free<2) return `${Math.round(free*10)/10} GB of graphics memory left beside the characters' model${gx>.05?' and the graphics ('+(window.TABLEFOLK_GFX?.quality||'')+' quality, about '+Math.round(gx*10)/10+' GB more)':''}; ZONOS3-Mini wants 2`;
    const failed=+localStorage.getItem('tablefolkZonosFailed')||0; if(Date.now()-failed<864e5) return 'it ran out of graphics memory here in the last day';
    if((speeds()['zonos-web']??1)<.9) return 'measured slower than speech on this machine before';
    return '';
  }
  // ZONOS3-Mini's language (its own list, not Pocket's): 'auto' tells non-Latin scripts apart and reads Latin text as English
  const ZONOS_LANGUAGES=[['auto','Automatic (English, or what the script says)'],['en_us','English (US)'],['en_gb','English (UK)'],['fr_fr','French'],['de','German'],['es','Spanish'],['it','Italian'],['pt_br','Portuguese (Brazil)'],['nl','Dutch'],['pl','Polish'],['cs','Czech'],['sk','Slovak'],['hu','Hungarian'],['ro','Romanian'],['bg','Bulgarian'],['ru','Russian'],['uk','Ukrainian'],['el','Greek'],['sv','Swedish'],['da','Danish'],['no','Norwegian'],['fi','Finnish'],['tr','Turkish'],['ar','Arabic'],['he','Hebrew'],['ka','Georgian'],['cmn','Mandarin Chinese'],['ja','Japanese'],['ko','Korean'],['vi','Vietnamese'],['id','Indonesian'],['ms','Malay'],['th','Thai'],['tl','Tagalog'],['hi','Hindi'],['bn','Bengali'],['ta','Tamil'],['te','Telugu'],['mr','Marathi'],['gu','Gujarati'],['kn','Kannada'],['ml','Malayalam'],['pa','Punjabi'],['or','Odia'],['ur','Urdu']];
  const zonosLanguage=()=>localStorage.getItem('tablefolkZonosLanguage')||'auto';
  const READY_KEY={'zonos-web':ZONOS_READY,'breeze-web':BREEZE_WEB_READY};
  const OFFER_TEXT={'zonos-web':'A much better voice can run on this graphics card: ZONOS3-Mini (a 1 GB download, once). The current voice keeps talking while it downloads.','breeze-web':'A much better voice can run on this graphics card: Breeze TTS 2 (a 2.5 GB download, once; research and non-commercial licence). The current voice keeps talking while it downloads.'};
  const nameOf=id=>ENGINES[id]?.label.replace(/ (in this browser )?\(.*/,'')||id;
  // Breeze's text encoder (0.9 GB, once per line) on the processor when the graphics card is
  // tight beside the characters' model (under 3.5 GB left): ~1 GB less, ~2.5 s more before a
  // line starts (8 WASM threads; measured 2026-11-13 on an RTX 4070). localStorage
  // tablefolkBreezeTeCpu '1' / '0' forces it.
  function breezeTeCpu(){ const f=localStorage.getItem('tablefolkBreezeTeCpu'); if(f==='1'||f==='0') return f==='1'; const free=window.tablefolkDevice?.freeGB; return free!=null && free<3.5; }
  // The engine and why: this browser's choice (the voice pane), ZONOS3-Mini in
  // this browser when it was downloaded before and fits, else the site's
  // default (admin page), else the small Pocket-TTS.
  async function chooseEngine(){
    const r=await chooseEngine0();
    const V=((window.tablefolkBudget||={}).voice||={engines:{}}); V.at=Date.now(); V.base=budgetBase()||V.base||null; V.pick=r.id; V.pickLabel=nameOf(r.id); V.pickWhy=r.why;
    return r;
  }
  async function chooseEngine0(){
    const mine=localStorage.getItem('tablefolkTtsEngine');
    if(ENGINES[mine]&&failedHere(mine)){ const n=lighterThan(mine); if(n) return {id:n,why:`${nameOf(mine)} failed here this session (${failedMap()[mine].reason}): the next lighter voice`}; }
    else if(ENGINES[mine]&&pickedNow.has(mine)) return {id:mine,why:'chosen in the voice settings'};
    // a heavy voice chosen on an earlier visit: only while the graphics card has room for it now
    else if(mine==='zonos-web'||mine==='breeze-web'){ const no=mine==='zonos-web'?await zonosWhyNot():await breezeWebWhyNot(); if(!no||/slower than speech/.test(no)) return {id:mine,why:'chosen in the voice settings'}; window.tablefolkDiag?.note('voice',`${nameOf(mine)} (chosen before) left out: ${no}`); return {id:'pocket-18m',why:`${nameOf(mine)} is chosen, but ${no}: Pocket-TTS small for now`}; }
    else if(ENGINES[mine]) return {id:mine,why:'chosen in the voice settings'};
    if(mine==='breeze'){ try{ localStorage.removeItem('tablefolkTtsEngine'); localStorage.removeItem('tablefolkBreezeUrl'); }catch{} }   // the removed breeze-server engine: back to the default
    const noZ=await zonosWhyNot();
    if(!noZ && localStorage.getItem(ZONOS_READY)==='1') return {id:'zonos-web',why:'the best voice this graphics card holds (downloaded before)'};
    // Breeze in the browser only when chosen in the Voice pane: never by itself
    const def=await serverDefault(); let id=ENGINES[def]&&!/^breeze/.test(def)&&!failedHere(def)?def:'pocket-18m'; if(failedHere(id)) id=lighterThan(id)||'browser';
    try{ ((window.tablefolkBudget||={}).voice||={engines:{}}).zonosWhy=noZ; }catch{}
    return {id,why:(!noZ?'ZONOS3-Mini would fit here: not downloaded yet (offered: "Get it" in the corner once the characters\' model is ready, or the button on the This device tab); until then':'ZONOS3-Mini can\'t run here: '+noZ)+'; this is '+(id===def?'the site\'s default voice':'the default voice')};
  }
  async function chosenEngine(){ return (await chooseEngine()).id; }
  const pickedNow=new Set();   // engines the player picked in the Voice pane this session: tried even when tight
  const DB='tablefolk-pocket-tts', STORE='voices';
  const CACHE_MARKER='tablefolkTtsModelCached';
  const settings=()=>({enabled:localStorage.getItem('tablefolkTtsEnabled')!=='0',language:localStorage.getItem('tablefolkTtsLanguage')||'english_2026-04',volume:Number(localStorage.getItem('tablefolkTtsVolume')||.85),bufferMs:clamp(Number(localStorage.getItem('tablefolkTtsBufferMs')||350),150,1500)});
  class PocketTTSManager extends EventTarget {
    constructor(){ super(); this.worker=null; this.ready=false; this.loading=false; this.queue=[]; this.running=false; this.audioCtx=null; this.gain=null; this.pcmNode=null; this.directPort=false; this.sampleRate=24000; this.receivedSamples=0; this.pendingAudio=[]; this.pendingStreamEnd=false; this.custom=new Map(); this.pending=new Map(); this.spatial=true; this.panner=null; this.stereoPanner=null; this.spatialAgent=null; this.spatialRAF=null; this.spatialDebug=null; this.showPanDebug=false; this.telemetry={backend:'WASM CPU',isolated:false,threads:1,hardwareConcurrency:navigator.hardwareConcurrency||0,bufferedMs:0,underruns:0,resumeCount:0,minBufferedMs:null,chunks:0,lastChunkRtfx:0,rtfx:0,firstAudioMs:null,audioArrivalMs:null,playbackStartMs:null}; this.loadCustomIndex(); }
    // RMS of the speech currently playing (0 when silent); drives mouth animation.
    level(){ if(!this.analyser||!this.current)return 0; this.analyser.getFloatTimeDomainData(this.levelBuf); let sum=0; for(const v of this.levelBuf)sum+=v*v; return Math.sqrt(sum/this.levelBuf.length); }
    status(text,state='idle'){ this.lastStatus=text; if(state==='error') window.tablefolkDiag?.note('voice','error: '+text); this.dispatchEvent(new CustomEvent('status',{detail:{text,state}})); }
    engineLabel(){ const e=ENGINES[this.engine]; return e?e.label.replace(/ \(.*/,''):''; }
    // ---- the better voice: Breeze TTS 2 in this browser, offered when it fits
    // the better voice this card can take and has not got yet: ZONOS3-Mini, else Breeze in the browser
    offerable(){ if(this.upgrade||this.engine==='zonos-web') return null; if(this.zonosWhy==null) this.zonosWhy=window.tablefolkBudget?.voice?.zonosWhy; if(this.zonosWhy==='') return localStorage.getItem(ZONOS_READY)==='1'?null:'zonos-web'; if(this.breezeWebWhy==='' && localStorage.getItem(BREEZE_WEB_READY)!=='1' && this.engine!=='breeze-web') return 'breeze-web'; return null; }
    canOfferBreeze(){ return !!this.offerable(); }
    offerLabel(){ const id=this.offerable(); return id==='zonos-web'?'ZONOS3-Mini (1 GB, runs on this graphics card)':id==='breeze-web'?'Breeze TTS 2 (2.5 GB, runs on this graphics card)':''; }
    // once the characters' model is ready (no contest for the graphics card), at most twice per browser
    async maybeOfferBreeze(){
      const check=async()=>{ this.zonosWhy=await zonosWhyNot(); this.breezeWebWhy=await breezeWebWhyNot(); return this.offerable(); };
      // offered whenever it fits and is not downloaded, whatever voice is picked (2026-12-06: was skipped once a voice was chosen in Settings)
      if(!await check()) return;
      for(let i=0;i<240&&!/ready|fail|error|skipped/i.test(document.getElementById('brainStatus')?.textContent||'');i++) await new Promise(r=>setTimeout(r,500));
      for(let i=0;i<600&&window.tablefolkHoldOffers?.();i++) await new Promise(r=>setTimeout(r,2000));   // (a package: not in the middle of a fight or a lesson)
      const id=await check(); if(!id) return;
      // once per visit (was at most twice per browser, ever); the This device tab keeps a button for it
      const k=id==='zonos-web'?'tablefolkZonosOffered':'tablefolkBreezeOffered'; try{ if(sessionStorage.getItem(k)) return; sessionStorage.setItem(k,'1'); }catch{}
      window.tablefolkDiag?.note('voice',nameOf(id)+' fits this graphics card: offered');
      window.tablefolkToast?.(OFFER_TEXT[id],{type:'info',duration:25000,action:{label:'Get it',onClick:()=>this.upgradeTo(id)}});
    }
    // download and start Breeze in its own worker while the current voice keeps
    // talking, then switch to it (this browser's automatic choice from then on)
    upgradeToBreezeWeb(){ const id=this.offerable(); if(id) this.upgradeTo(id); }
    upgradeTo(id){
      if(this.upgrade||!READY_KEY[id]) return;
      const E=ENGINES[id], name=nameOf(id), w=new Worker(E.worker,{type:'module'}); this.upgrade={state:'downloading',text:'starting',engine:id};
      window.tablefolkDiag?.note('voice',name+': downloading in the background');
      let finished=false;
      const done=async ok=>{ if(finished) return; finished=true; try{w.terminate();}catch{} if(!ok) return;
        localStorage.setItem(READY_KEY[id],'1'); this.upgrade=null;
        window.tablefolkDiag?.note('voice',name+' downloaded: switching to it');
        await this.switchEngine(id,false); window.tablefolkToast?.(name+' is speaking now.',{type:'info'}); };
      w.onmessage=e=>{ const m=e.data||{};
        if(m.type==='note'){ window.tablefolkDiag?.note('voice',m.text); return; }
        if(m.type==='status'){ this.upgrade.text=m.status; this.dispatchEvent(new CustomEvent('upgrade',{detail:{...this.upgrade}})); }
        else if(m.type==='loaded') done(true);
        else if(m.type==='error'){ this.upgrade={state:'failed',text:m.error}; window.tablefolkDiag?.note('voice',name+' failed: '+m.error+' (staying with '+this.engineLabel()+')'); window.tablefolkToast?.(name+' could not start: '+m.error,{type:'error'}); done(false); } };
      w.onerror=e=>{ this.upgrade={state:'failed',text:e.message||'worker error'}; window.tablefolkDiag?.note('voice',name+' failed: '+this.upgrade.text); done(false); };
      w.postMessage({type:'load',data:{mirror:mirrorOk(),source:sourcePref(),language:id==='zonos-web'?zonosLanguage():settings().language,allowCpu:false,teCpu:breezeTeCpu()}});
    }
    wasLoaded(){return localStorage.getItem(CACHE_MARKER)==='1';}
    async loadCustomIndex(){ for(const v of await this.dbAll().catch(()=>[])) this.custom.set(v.id,v); this.dispatchEvent(new Event('voiceschanged')); }
    voices(){ const cat=window.TABLEFOLK_VOICES||[]; const packs=[...(window.TABLEFOLK_SCENARIO_VOICES||[]),...(window.TABLEFOLK_PACK_VOICES||[]).filter(v=>!(window.TABLEFOLK_SCENARIO_VOICES||[]).some(x=>x.id===v.id))].map(v=>({id:v.id,name:`${v.name} (${[v.gender,v.description].filter(Boolean).join(', ')})`})); return BUILTINS.map(id=>{ const v=cat.find(x=>x.id===id); const d=[v?.gender,v?.description].filter(Boolean).join(', '); return {id:`builtin:${id}`,name:d?`${id} (${d})`:id}; }).concat(packs).concat([...this.custom.values()].filter(v=>!v.pack).map(v=>({id:`custom:${v.id}`,name:`custom: ${v.name}`}))); }
    async ensureAudio(early=false){ if(this._audioInit) await this._audioInit; if(!this.audioCtx){ let initDone; this._audioInit=new Promise(r=>initDone=r); try{   // one setup at a time: a second caller waits for the graph (scenario prepare() and a first line race)
      // 'interactive' asks Chrome for the smallest possible hardware audio
      // buffer (lowest latency, e.g. for synths/games where every ms
      // matters) - it's also the most prone to glitching whenever the OS
      // misses a real-time audio deadline under system load. This sits
      // below our own JS ring buffer (libs/voice/pcm-worklet.js) in the pipeline, so a
      // full software buffer doesn't protect against a too-thin hardware
      // buffer. 'playback' trades a bit more fixed startup latency for a
      // much more glitch-resistant buffer - the right trade for narration.
      this.audioCtx=new (AudioContext||webkitAudioContext)({sampleRate:24000,latencyHint:'playback'});
      await this.audioCtx.audioWorklet.addModule('/libs/voice/pcm-worklet.js');
      // targetBufferSamples keeps the ~1.7x ratio the defaults (350ms/600ms) had;
      // it's the throttle-back point the worker watches via the capacity message,
      // not a hard requirement, so it just needs to stay comfortably above min.
      const bufferMs=settings().bufferMs;
      const minBufferSamples=Math.floor(this.audioCtx.sampleRate*bufferMs/1000);
      this.pcmNode=new AudioWorkletNode(this.audioCtx,'pocket-pcm-processor',{processorOptions:{minBufferSamples,targetBufferSamples:Math.floor(minBufferSamples*1.714),bufferSize:this.audioCtx.sampleRate*60}});
      this.gain=this.audioCtx.createGain();
      this.stereoPanner=this.audioCtx.createStereoPanner();
      this.stereoPanner.pan.value=0;
      this.pcmNode.connect(this.stereoPanner).connect(this.gain).connect(this.audioCtx.destination);
      // Side tap before the volume/distance gain so lip sync tracks the voice
      // itself, not how loud it is at the listener. Read by level().
      this.analyser=this.audioCtx.createAnalyser(); this.analyser.fftSize=512; this.levelBuf=new Float32Array(this.analyser.fftSize);
      this.pcmNode.connect(this.analyser);
      this.startSpatialTicker();
      // Create a direct MessageChannel: worker port1 -> worklet port2.
      // Audio chunks flow worker->worklet without touching the main thread.
      if(this.worker){
        const ch=new MessageChannel();
        this.worker.postMessage({type:'set_audio_port'},[ch.port1]);
        this.pcmNode.port.postMessage({type:'set_audio_port'},[ch.port2]);
        this.directPort=true;
      }
      this.pcmNode.port.onmessage=e=>{const m=e.data||{};
        if(m.type==='playback-started'){ if(m.resumed) this.telemetry.resumeCount=(this.telemetry.resumeCount||0)+1; else if(this.current) this.telemetry.playbackStartMs=performance.now()-this.current.speakAt; }
        if(m.type==='stats'){this.telemetry.bufferedMs=m.bufferedMs;this.telemetry.underruns=m.underruns;this.telemetry.minBufferedMs=this.telemetry.minBufferedMs==null?m.bufferedMs:Math.min(this.telemetry.minBufferedMs,m.bufferedMs);}
        if(m.type==='drained'&&this.running)this.finishCurrent(true);
        // Fallback capacity messages for legacy path (no direct port)
        if(m.type==='capacity'&&!this.directPort){this.telemetry.bufferedMs=Math.round((m.buffered||0)/this.audioCtx.sampleRate*1000);this.flushAudio();}
      };
      this.audioCtx.onstatechange=()=>{if(this.audioCtx?.state==='suspended')this.status('Click anywhere once to enable speech','error');};
    } finally { this._audioInit=null; initDone(); } } if(this.audioCtx?.state==='suspended'){ if(early){ this.audioCtx.resume().catch(()=>{}); this.resumeOnGesture(); } else await this.audioCtx.resume(); } if(this.gain) this.gain.gain.value=settings().volume; }
    // The browser starts audio only after a click or key press: the first one resumes it.
    resumeOnGesture(){ if(this.gestureHooked)return; this.gestureHooked=true; const kick=()=>{ this.audioCtx?.resume?.().catch(()=>{}); for(const t of ['pointerdown','keydown'])removeEventListener(t,kick,true); this.gestureHooked=false; }; for(const t of ['pointerdown','keydown'])addEventListener(t,kick,true); }
    // Ready before the first line (scenario.js calls it once the characters are
    // in): the engine, the audio graph (it starts at the first click or key),
    // each character's voice, and for engines that have it a short silent line,
    // so the first real line comes as fast as the rest.
    async prepare(voiceIds=[]){ if(!settings().enabled||window.TABLEFOLK_ART_MODE)return; try{
      await window.tablefolkLoading?.turn('voice');   // not while the world is built (loading.js)
      await this.load(); await this.ensureAudio(true);
      const ready=[]; for(const id of [...new Set(voiceIds.filter(Boolean).map(String))]){ if(id.startsWith('pack:')){ const v=await this.ensurePack(id.split('@')[0]).catch(e=>{console.warn('[tts] voice',id,e);return null;}); if(v)ready.push(v); } else ready.push(id); }
      if(ENGINES[this.engine]?.warmup && !this.warmed && this.worker){ this.warmed=true; const t0=performance.now(), voice=(ready[0]||'').replace('builtin:','');
        await new Promise(res=>{ this.pending.set('warmup',{resolve:res,reject:res}); this.worker.postMessage({type:'warmup',data:{text:'Well, well. Here we are again, old friend.',voice}}); setTimeout(res,60000); });
        console.log(`[tts] warmed up in ${Math.round(performance.now()-t0)} ms`); }
    }catch(e){ console.warn('[tts] prepare',e); } finally { window.tablefolkLoading?.release('voice'); } }
    engines(){return Object.entries(ENGINES).map(([id,e])=>({id,label:e.label,languages:e.languages}));}
    // Switch engines: the running one is dropped and the new one loads now.
    async setEngine(id){ pickedNow.add(id); clearFailed(id); return this.switchEngine(id,true); }
    // The engine broke (crash, device lost, out of memory, a failed load, lines that never sound):
    // never again this session unless picked; the next lighter voice now, said once.
    engineFailed(id,msg){
      if(!id||failedHere(id)) return;   // handled already (a crash reports itself more than once)
      const why=failWhy(msg), next=lighterThan(id), name=nameOf(id);
      markFailed(id,why); pickedNow.delete(id); clearTimeout(this.watchdog);
      if(id==='zonos-web'&&/memory/.test(why)) localStorage.setItem('tablefolkZonosFailed',String(Date.now()));
      window.tablefolkDiag?.note('voice',`${name} failed: ${why} (${String(msg||'').slice(0,160)}); ${next?'now '+nameOf(next):'speech off'}`);
      console.warn('[tts]',name,'failed:',msg);
      if(next) this.why=`${name} failed here (${why}): the next lighter voice`;
      if(!this.failToasted?.has(id)){ (this.failToasted||=new Set()).add(id); window.tablefolkToast?.(next?`The voice is now ${nameOf(next)}: ${name} ${why==='it stopped working'?'stopped working':'stopped ('+why+')'}.`:`Speech is off: ${name} stopped (${why}).`,{type:'info',duration:9000}); }
      if(this.engine===id) queueMicrotask(async()=>{ if(next){ await this.switchEngine(next,false).catch(e=>console.warn('[tts] fallback',e)); this.why=`${name} failed here (${why}): the next lighter voice`; this.pump(); } else { this.unload(); this.status('speech off: '+why,'error'); } });
    }
    async switchEngine(id,persist=true){ if(!ENGINES[id])return; if(persist) localStorage.setItem('tablefolkTtsEngine',id); if(id===this.engine)return; this.stop(); this.warmed=false; try{this.worker?.terminate();}catch{} this.worker=null; this.ready=false; this.loading=false; this.pendingLoad=null; this.directPort=false; if(this.audioCtx){ try{this.pcmNode?.disconnect();}catch{} try{await this.audioCtx.close();}catch{} this.audioCtx=null; this.pcmNode=null; this.gain=null; this.analyser=null; } return this.load(); }
    async load(){ if(this.ready)return; if(this.loading)return this.pendingLoad; this.loading=true; const pick=await chooseEngine(), engine=this.engine=pick.id, E=ENGINES[engine]; this.why=pick.why; window.tablefolkDiag?.note('voice',E.label.replace(/ \(.*/,'')+': '+pick.why); this.status(this.wasLoaded()?`Auto-loading ${E.label}…`:`Downloading ${E.label}…`,'loading'); if(this.worker){try{this.worker.terminate();}catch{}this.worker=null;} if(engine==='breeze-web'){ for(let i=0;i<60&&!window.tablefolkDevice;i++) await new Promise(r=>setTimeout(r,100)); }
      if(E.browser){ this.loading=false; if(!globalThis.speechSynthesis){ this.pendingLoad=null; this.status('no speech in this browser','error'); throw new Error('no speechSynthesis in this browser'); } this.ready=true; this.status(E.label+' ready','ready'); return; }
      this.pendingLoad=new Promise((resolve,reject)=>{ const worker=new Worker(E.worker,{type:'module'}); this.worker=worker; worker.onmessage=e=>this.onMessage(e.data,resolve,reject); worker.onerror=e=>{const mine=this.worker===worker; if(mine){try{worker.terminate();}catch{}this.worker=null;}this.loading=false;this.pendingLoad=null;this.ready=false;reject(e);this.status(E.label.replace(/ \(.*/,'')+' failed: '+(e.message||'the worker crashed'),'error'); if(mine){ if(this.running)this.finishCurrent(false); this.engineFailed(engine,'the voice worker crashed: '+(e.message||'no message')); }}; worker.postMessage({type:'load',data:{model:(()=>{try{const u=localStorage.getItem('tablefolkMingModel');return u?new URL(u,location.href).href:undefined;}catch{return undefined;}})(),mirror:mirrorOk(),source:sourcePref(),language:engine==='zonos-web'?zonosLanguage():settings().language,allowCpu:localStorage.getItem('tablefolkBreezeCpu')==='1',teCpu:breezeTeCpu()}}); }); return this.pendingLoad; }
    async onMessage(m,resolve,reject){ if(m.type==='note'){ window.tablefolkDiag?.note('voice',m.text); return; } if(m.type==='status'&&(ENGINES[this.engine]?.progress||m.download)) this.status(m.status,m.state||'loading'); if(m.type==='runtime_info')Object.assign(this.telemetry,m.data||{}); if(m.type==='bundle_loaded'){this.sampleRate=m.sampleRate||24000; if(this.engine==='ming-web') try{localStorage.setItem('tablefolkMingReady2','1');}catch{}} if(m.type==='voices_loaded'||m.type==='loaded'){ if(!this.ready){this.ready=true;this.loading=false;localStorage.setItem(CACHE_MARKER,'1');if(READY_KEY[this.engine])localStorage.setItem(READY_KEY[this.engine],'1');this.status(`${ENGINES[this.engine]?.label||'Pocket-TTS'} ready${ENGINES[this.engine]?.cloneByText||ENGINES[this.engine]?.cloneBySample?'':' (CPU)'}`,'ready');resolve?.(); if(!this.offerChecked){ this.offerChecked=true; this.maybeOfferBreeze().catch(()=>{}); } await this.restoreCustomVoices();} }
      if(m.type==='generation_started'){this.receivedSamples=0;this.pendingAudio=[];this.pendingStreamEnd=false;this.telemetry={...this.telemetry,bufferedMs:0,underruns:0,resumeCount:0,minBufferedMs:null,chunks:0,lastChunkRtfx:0,rtfx:0,firstAudioMs:null,audioArrivalMs:null,playbackStartMs:null};if(!this.directPort)this.pcmNode?.port.postMessage({type:'reset'});}
      // Direct-port path: worker sends audio_chunk_meta (no audio data) for telemetry
      if(m.type==='audio_chunk_meta'){this.receivedSamples++;this.telemetry.chunks++;this.telemetry.lastChunkRtfx=Number(m.metrics?.chunkRtfx)||0;if(!this.telemetry.audioArrivalMs&&this.current)this.telemetry.audioArrivalMs=performance.now()-this.current.speakAt;}
      // Legacy fallback path: worker sends audio_chunk with actual audio data
      if(m.type==='audio_chunk')this.streamChunk(new Float32Array(m.data),m.metrics);
      if(m.type==='generation_metrics'){Object.assign(this.telemetry,m.metrics||{});noteSpeed(this.engine,m.metrics);}
      if(m.type==='stream_ended'){if(this.directPort){ if(!this.receivedSamples)this.finishCurrent(false); /* else: worker already told the worklet stream-ended; the worklet 'drained' event finishes this item only after every buffered sample has actually played */ }else if(this.receivedSamples){this.pendingStreamEnd=true;this.flushAudio();}else this.finishCurrent(false);}
      if(m.type==='voice_state') this.saveState(m.id,m.tensors);
      if(m.type==='voice_encoded'){ const p=this.pending.get('encode'); if(p){this.pending.delete('encode');p.resolve();} }
      if(m.type==='warmed'){ const p=this.pending.get('warmup'); if(p){this.pending.delete('warmup');p.resolve();} }
      // the engine is broken for good (ZONOS3-Mini out of graphics memory): the default voice for now
      if(m.type==='audio_chunk'||m.type==='audio_chunk_meta'||m.type==='stream_ended'){ clearTimeout(this.watchdog); if(m.type!=='stream_ended') this.genErrors=0; }
      // the engine broke for good (fatal: out of graphics memory, the device lost), a load that failed,
      // or three lines in a row that failed: the next lighter voice (engineFailed)
      if(m.type==='error'){ const eng=this.engine; if(m.fatal||!this.ready) queueMicrotask(()=>this.engineFailed(eng,m.error)); else if(++this.genErrors>=3){ this.genErrors=0; queueMicrotask(()=>this.engineFailed(eng,'three lines failed: '+m.error)); } }
      if(m.type==='error'){this.status(m.error,'error'); const p=this.pending.get('encode');if(p){this.pending.delete('encode');p.reject(new Error(m.error));} if(this.running)this.finishCurrent(false); if(!this.ready){try{this.worker?.terminate();}catch{}this.worker=null;this.loading=false;this.pendingLoad=null;} reject?.(new Error(m.error));} }
    // for engines that design a voice from words (Breeze) when there is no sample to clone
    // a describing engine (Ming): who speaks and how, now: a world voice's own "instruct", else its gender and
    // description; then the speaker's mood (minds.js), strongest feeling first
    voiceRecord(voice){ const id=String(voice).replace(/^(builtin|custom|described):/,'').split('@')[0]; return (window.TABLEFOLK_VOICES||[]).find(x=>x.id===id)||packVoice(id)||packVoice('pack:'+id); }
    // Ming clones a world voice that carries "ming" (its sample's latents and speaker row, made once offline:
    // tools/ming-voices/); the description then only steers the delivery
    cloneFor(voice){ const m=this.voiceRecord(voice)?.ming; return m?.latents&&m?.text?m:null; }
    describeFor(voice,agent){ const v=this.voiceRecord(voice);
      let d=v?.instruct||(v?`A ${v.gender||''} voice: ${v.description||'natural and clear'}.`:'A warm, natural speaking voice.');
      try{ const m=agent&&agent.id!=='player'&&window.tablefolkMind?.mindOf?.(agent)?.mood; const WAYS={anger:'angrily',fear:'fearfully, voice shaking',sadness:'sadly, quietly',joy:'happily, with warmth'};
        if(m){ const k=Object.keys(WAYS).filter(k=>(m[k]||0)>=.45).sort((a,b)=>m[b]-m[a])[0]; if(k) d+=` Right now speaking ${WAYS[k]}.`; } }catch{}
      return d.replace(/\s+/g,' ').trim(); }
    designFor(voice){ const id=String(voice).replace(/^(builtin|custom):/,''), v=(window.TABLEFOLK_VOICES||[]).find(x=>x.id===id)||packVoice(String(voice).split('@')[0]); return v?`A ${v.gender||''} voice: ${v.description||'natural and clear'}. Speak clearly and naturally.`.replace(/\s+/g,' '):'A warm, natural speaking voice. Speak clearly and naturally.'; }
    // a preview (the admin page's Try it): speaks even when the player has speech off
    speakTest(text,voiceId){ if(!text?.trim())return; this.queue.push({agent:{id:'preview'},text:String(text).slice(0,300),voice:voiceId||'builtin:alba',at:Date.now(),speakAt:performance.now()}); this.pump(); }
    // a library voice with mood samples speaks in the one for the character's strongest feeling (mind.js: joy, fear, anger, sadness at .45 or more), else its main sample
    moodVoice(agent,voice){ const v=voice?.startsWith('pack:')&&!voice.includes('@')&&packVoice(voice); if(!v?.moods) return voice; try{ if(!agent||agent.id==='player'||agent.id==='preview') return voice; const mood=window.tablefolkMind?.mindOf?.(agent)?.mood; if(!mood) return voice; let best=null; for(const k of ['anger','fear','sadness','joy']) if(v.moods[k]&&mood[k]>=.45&&(!best||mood[k]>mood[best])) best=k;
      // seductive: only for a character written that way (or told so with "ttsMood": "seductive"), when no strong feeling says otherwise
      if(!best&&v.moods.seductive){ const cfg=window.tablefolk?.getBrainConfig?.(agent.id)||{}; if(cfg.ttsMood==='seductive'||/\b(seduct\w*|flirt\w*|sultry|alluring|temptress|coquett\w*|smouldering|siren)\b/i.test((cfg.personality||'')+' '+(cfg.style||''))) best='seductive'; }
      return best?voice+'@'+best:voice; }catch{ return voice; } }
    speak(agent,text,voiceId,level=1){ const s=settings(); if(!s.enabled||!text?.trim())return; const cfg=window.tablefolk?.getBrainConfig?.(agent.id)||{}; if(cfg.ttsEnabled===false)return; this.queue.push({agent,level:clamp(+level||1,.1,1.5),text:String(text).slice(0,500),voice:this.moodVoice(agent,voiceId||cfg.ttsVoiceId||'builtin:alba'),at:Date.now(),speakAt:performance.now()}); this.pump(); }
    async pump(){ if(this.running||!this.queue.length)return; this.running=true; try{await this.load(); if(ENGINES[this.engine]?.browser) return this.speakBrowser(); await this.ensureAudio(); if(this.audioCtx.state!=='running')throw new Error('Audio is blocked; click the page once, then try again.'); const item=this.queue.shift(); if(!item)return this.finishCurrent(false); this.current=item; this.spatialAgent=item.agent||null; this.dispatchEvent(new CustomEvent('speechstart',{detail:item}));
      // a line that never sounds (a hung engine, a lost device it did not report): 30 s, then the next lighter voice
      clearTimeout(this.watchdog); const eng=this.engine; const asked=item.voice;
      // the voice's sample first (a library voice: fetched, and for ZONOS3-Mini its speaker embedding made), up to 90 s;
      // the 30 s for a line start after it (they once ran together, and a first villain's line failed the engine)
      if(item.voice.startsWith('pack:')) item.voice=await Promise.race([this.ensurePack(item.voice),new Promise((_,no)=>setTimeout(()=>no(new Error('the voice sample took over 90 s')),90000))]).catch(e=>{console.warn('pack voice',e);return 'builtin:alba';});
      if(this.current!==item) return; if(this.engine!==eng){ this.finishCurrent(false); return; }
      this.watchdog=setTimeout(()=>{ if(this.current===item&&this.engine===eng){ this.finishCurrent(false); this.engineFailed(eng,'no sound for 30 s after a line was asked for'); } },30000); const bare=item.voice.replace('builtin:',''); if(this.engine!=='zonos-web'&&ZONOS_BUILTINS[bare]) item.voice='builtin:'+ZONOS_BUILTINS[bare]; const voice=item.voice.startsWith('custom:')?item.voice:item.voice.replace('builtin:',''); this.pcmNode?.port.postMessage({type:'set-min-buffer',samples:Math.floor(this.audioCtx.sampleRate*holdFor(this.engine,item.text))}); { const pv=packVoice(String(asked).split('@')[0]); this.pcmNode?.port.postMessage({type:'set-rate',rate:+pv?.rate||1,growl:pv?.growl||null}); } this.worker.postMessage({type:'generate',data:{text:item.text,voice,instruction:ENGINES[this.engine]?.describes?this.describeFor(asked,item.agent):this.designFor(asked),clone:ENGINES[this.engine]?.describes?this.cloneFor(asked):undefined}}); }catch(e){this.status(e.message,'error');this.finishCurrent(false);} }
    // the browser's own speech: one line, the volume times how loud it is said (no placing in space)
    speakBrowser(){ const item=this.queue.shift(); if(!item) return this.finishCurrent(false); this.current=item; this.spatialAgent=item.agent||null; this.dispatchEvent(new CustomEvent('speechstart',{detail:item}));
      const u=new SpeechSynthesisUtterance(item.text); u.volume=clamp((this.volume??settings().volume)*(item.level??1),0,1); let done=false; const end=ok=>{ if(done) return; done=true; clearTimeout(t); if(this.current===item) this.finishCurrent(ok); };
      u.onend=()=>end(true); u.onerror=()=>end(false); const t=setTimeout(()=>end(false),Math.max(8000,item.text.length*150)); try{ speechSynthesis.speak(u); }catch(e){ end(false); } }
    // Legacy path only: relay audio chunks from main thread to worklet.
    // With the direct MessagePort, audio flows worker->worklet and this is unused.
    streamChunk(data,metrics={}){if(!this.pcmNode||!data.length)return;if(!this.receivedSamples&&this.current)this.telemetry.audioArrivalMs=performance.now()-this.current.speakAt;this.receivedSamples+=data.length;this.telemetry.chunks++;this.telemetry.lastChunkRtfx=Number(metrics?.chunkRtfx)||0;this.pendingAudio.push(data);this.flushAudio();}
    flushAudio(){if(!this.pcmNode)return;while(this.pendingAudio.length){const chunk=this.pendingAudio.shift();this.pcmNode.port.postMessage({type:'audio',data:chunk},[chunk.buffer]);}if(!this.pendingAudio.length&&this.pendingStreamEnd){this.pendingStreamEnd=false;this.pcmNode.port.postMessage({type:'stream-ended'});}}
    emitTelemetry(){this.dispatchEvent(new CustomEvent('telemetry',{detail:{...this.telemetry}}));}
    finishCurrent(ok){clearTimeout(this.watchdog);const item=this.current;if(item)this.dispatchEvent(new CustomEvent('speechend',{detail:{...item,ok}}));this.current=null;this.spatialAgent=null;this.running=false;this.receivedSamples=0;queueMicrotask(()=>this.pump());}

    // ---- spatial audio ----
    // Pan + attenuate by the speaking character's world position relative to the
    // active camera (the listener). Runs every frame while speech is active.
    startSpatialTicker(){ if(this.spatialRAF)return; const tick=()=>{ this.spatialRAF=requestAnimationFrame(tick); this.updateSpatial(); this.renderDebug(); }; this.spatialRAF=requestAnimationFrame(tick); }
    stopSpatialTicker(){ if(this.spatialRAF){ cancelAnimationFrame(this.spatialRAF); this.spatialRAF=null; } }
    spatialSourceAgent(){
      // Prefer the actively speaking agent; when idle, fall back to the
      // selected character (the one with the cyan selection ring) so the debug
      // overlay always shows a live source instead of 'none'.
      let a=this.spatialAgent;
      if(!a){
        const ws=window.tablefolk;
        const sel=ws?.getSelectedAgent?.();
        if(sel) a=sel;
        else { const st=window.TABLEFOLK_STATE; if(st?.selected) a=st.selected; }
      }
      return a||null;
    }
    spatialSourcePos(){
      const a=this.spatialSourceAgent(); if(!a)return null;
      if(typeof a==='object' && a.root) return a.root.getAbsolutePosition ? a.root.getAbsolutePosition() : a.root.position;
      if(typeof a==='object' && a.logicalPos) return a.logicalPos;
      const ws=window.tablefolk; if(!ws)return null;
      const gs=ws.getAgents?.(); if(gs){ const g=gs.find(x=>x&&(x.id===a.id||x.id===a)); if(g&&g.root) return g.root.getAbsolutePosition?g.root.getAbsolutePosition():g.root.position; }
      const st=window.TABLEFOLK_STATE; if(st&&st.characters){ const g=st.characters.find(x=>x&&(x.id===a.id||(typeof a==='string'&&x.id===a))); if(g&&g.root) return g.root.getAbsolutePosition?g.root.getAbsolutePosition():g.root.position; }
      return null;
    }
    updateSpatial(){
      window.TablefolkPerf?.begin('tts.spatial');
      this._updateSpatial();
      window.TablefolkPerf?.end('tts.spatial');
    }
    _updateSpatial(){
      if(!this.stereoPanner||!this.audioCtx||!this.gain)return;   // (unloaded, or the next graph is still being made)
      const sc=window.TABLEFOLK_STATE?.scene;
      const cam=sc?.activeCamera;
      const L={x:0,y:0,z:0}; let F={x:0,y:0,z:-1}; let R={x:1,y:0,z:0};
      let alpha=null,beta=null,radius=null;
      if(cam&&cam.globalPosition){ const p=cam.globalPosition; L.x=p.x; L.y=p.y; L.z=p.z; }
      if(cam&&cam.target){ const dx=L.x-cam.target.x, dy=L.y-cam.target.y, dz=L.z-cam.target.z; const l=Math.hypot(dx,dy,dz)||1; F={x:dx/l,y:dy/l,z:dz/l}; }
      R={x:-F.z,y:0,z:F.x}; const rl=Math.hypot(R.x,R.z)||1; R={x:R.x/rl,y:0,z:R.z/rl};
      if(cam&&cam.alpha!==undefined){ alpha=+cam.alpha.toFixed(2); beta=+cam.beta.toFixed(2); radius=+cam.radius.toFixed(2); }
      const srcAgent=this.spatialSourceAgent();
      const sp=this.spatialSourcePos();
      // the volume setting times how loud this line is said (softer to someone
      // beside the speaker, app.js say()) times the fall-off with distance
      const vol=(this.volume??=settings().volume)*(this.current?.level??1);
      let pan=0, dist=0, g=1;
      if(sp){
        const dx=(sp.x||0)-L.x, dy=((sp.y||0)+.6)-L.y, dz=(sp.z||0)-L.z;
        dist=Math.hypot(dx,dy,dz);
        pan=clamp((dx*R.x+dz*R.z)/(dist||1),-1,1);
        g=Math.max(.06,Math.min(1,1/(1+0.085*dist)));
        this.stereoPanner.pan.setTargetAtTime(pan,this.audioCtx.currentTime,.05);
        this.gain.gain.setTargetAtTime(g*vol,this.audioCtx.currentTime,.05);
      } else {
        this.stereoPanner.pan.setTargetAtTime(0,this.audioCtx.currentTime,.05);
        this.gain.gain.setTargetAtTime(vol,this.audioCtx.currentTime,.05);
      }
      this.spatialDebug={
        camPos:[+L.x.toFixed(1),+L.y.toFixed(1),+L.z.toFixed(1)],
        camTarget: cam&&cam.target?[+cam.target.x.toFixed(1),+cam.target.y.toFixed(1),+cam.target.z.toFixed(1)]:null,
        alpha,beta,radius,
        forward:[+F.x.toFixed(2),+F.y.toFixed(2),+F.z.toFixed(2)],
        right:[+R.x.toFixed(2),+R.y.toFixed(2),+R.z.toFixed(2)],
        src: sp?[+(sp.x||0).toFixed(1),+((sp.y||0)+.6).toFixed(1),+(sp.z||0).toFixed(1)]:null,
        pan:+pan.toFixed(3), dist:+dist.toFixed(2), gain:+g.toFixed(3),
        agent: srcAgent? (srcAgent.id||srcAgent) : null
      };
    }    renderDebug(){
      const el=document.getElementById('spatialDebug'); if(!el)return;
      // Retired now that 3D positional audio is confirmed working correctly
      // (see the updateSpatial() right-vector fix). Left in place, gated off,
      // in case spatial-audio debugging is needed again later: flip
      // window.tablefolkTTS.showPanDebug=true in devtools to bring the L/R bar back.
      if(!this.showPanDebug){ el.style.display='none'; return; }
      const d=this.spatialDebug; if(!d){ el.style.display='none'; return; }
      el.style.display='block';
      const pct=Math.max(0,Math.min(100,(d.pan+1)/2*100));
      el.innerHTML=
        '<div style="display:flex;align-items:center;gap:8px;white-space:nowrap;">'+
          '<span>L</span>'+
          '<span style="position:relative;width:160px;height:4px;background:rgba(159,232,200,.25);border-radius:2px;">'+
            '<span style="position:absolute;top:50%;left:'+pct+'%;width:10px;height:10px;border-radius:50%;background:#9fe8c8;transform:translate(-50%,-50%);box-shadow:0 0 4px rgba(159,232,200,.7);"></span>'+
          '</span>'+
          '<span>R</span>'+
        '</div>';
    }    stop(){this.queue=[];try{if(ENGINES[this.engine]?.browser)globalThis.speechSynthesis?.cancel();this.worker?.postMessage({type:'stop'});this.pcmNode?.port.postMessage({type:'reset'});}catch{}this.finishCurrent(false);}
    unload(){this.warmed=false;this.stopSpatialTicker();this.stop();try{this.worker?.terminate();}catch{}this.worker=null;this.ready=false;this.loading=false;this.pendingLoad=null;this.pendingAudio=[];this.pending.clear();try{this.pcmNode?.disconnect();}catch{}this.analyser=null;try{this.gain?.disconnect();}catch{}try{this.audioCtx?.close();}catch{}this.pcmNode=null;this.stereoPanner=null;this.gain=null;this.audioCtx=null;this.directPort=false;}
    // the language list of the engine running (or about to): [[value,label]], null for Pocket's (the page's own options)
    languageList(engine=this.engine){ return engine==='zonos-web'?ZONOS_LANGUAGES:null; }
    languageValue(engine=this.engine){ return engine==='zonos-web'?zonosLanguage():settings().language; }
    async setLanguage(language){ if(this.engine==='zonos-web'){ localStorage.setItem('tablefolkZonosLanguage',language); this.worker?.postMessage({type:'set_language',data:{language}}); return; } localStorage.setItem('tablefolkTtsLanguage',language);if(!this.worker||!ENGINES[this.engine]?.languages)return;this.ready=false;this.status('Loading language…','loading');this.worker.postMessage({type:'set_language',data:{language}});}
    // Drop one character's queued lines and cut it off if it is speaking (it died).
    silence(agent){this.queue=this.queue.filter(i=>i.agent!==agent);if(this.current?.agent===agent){try{this.worker?.postMessage({type:'stop'});this.pcmNode?.port.postMessage({type:'reset'});}catch{}this.finishCurrent(false);}}
    setEnabled(v){localStorage.setItem('tablefolkTtsEnabled',v?'1':'0');if(!v)this.stop();}
    setVolume(v){localStorage.setItem('tablefolkTtsVolume',String(v));this.volume=Number(v);if(this.gain)this.gain.gain.value=Number(v);this.dispatchEvent(new Event('volumechange'));}
    setBufferMs(v){localStorage.setItem('tablefolkTtsBufferMs',String(v));}
    // a world's own voices (scenario "voices"): spoken as "pack:<id>"; a changed sample is cloned anew
    setScenarioVoices(list=[]){ const next=(Array.isArray(list)?list:[]).filter(v=>v&&v.id&&v.sample).map(v=>({...v,id:'pack:'+String(v.id).replace(/^pack:/,''),file:v.sample,scenario:true,v:v.v||window.tablefolkVoiceSample?.hash(v.sample)||String(v.sample.length)}));
      for(const v of next){ const old=(window.TABLEFOLK_SCENARIO_VOICES||[]).find(x=>x.id===v.id); if(old&&old.v===v.v) continue; const bare=v.id.slice(5); for(const k of [...this.custom.keys()]) if(['zs-','bz-','pack-'].some(p=>k===p+bare||k.startsWith(p+bare+'@'))) this.custom.delete(k); }
      window.TABLEFOLK_SCENARIO_VOICES=next; this.dispatchEvent(new Event('voiceschanged')); }
    async addVoice(name,file){await this.ensureAudio();const ab=await file.arrayBuffer(), decoded=await this.audioCtx.decodeAudioData(ab), mono=this.toMono(decoded), audio0=this.resample(mono,decoded.sampleRate,24000);let audio=audio0.length>MAX_CUSTOM_VOICE_SAMPLES?audio0.slice(0,MAX_CUSTOM_VOICE_SAMPLES):audio0;if((audio=audio.slice(0,audio.length-audio.length%CUSTOM_FRAME)).length===0)audio=new Float32Array(1);let peak=0;for(const x of audio)peak=Math.max(peak,Math.abs(x));if(peak>.001){const k=Math.min(1.8,.9/peak);for(let i=0;i<audio.length;i++)audio[i]*=k;}const id=crypto.randomUUID();const rec={id,name:name||file.name.replace(/\\.[^.]+$/,''),audio:Array.from(audio),created:Date.now()};await this.dbPut(rec);this.custom.set(id,rec);this.dispatchEvent(new Event('voiceschanged'));if(this.ready)await this.encode(rec);return id;}
    // A voice from the designed library (assets/voices/): fetched, cloned like an
    // uploaded sample (kept for this page only), used as custom:pack-<id>.
    // one at a time: the worker answers an encode through a single slot (pending 'encode'), so two voices made at once
    // (the Headmaster prepared at the start while a kobold spoke) lost one answer, and that line waited 90 s (2026-12-14)
    ensurePack(id){ const run=()=>Promise.race([this._ensurePack(id),new Promise((_,no)=>setTimeout(()=>no(new Error('the voice took over 90 s to prepare')),90000))]); const p=(this._packChain||Promise.resolve()).then(run,run); this._packChain=p.catch(()=>{}); return p; }
    async _ensurePack(id){
      if(ENGINES[this.engine]?.browser) return 'builtin:alba';
      if(ENGINES[this.engine]?.describes) return 'described:'+id;   // (no sample: describeFor gives the words with each line)   // the browser's speech has its own voices only
      // ZONOS3-Mini: a speaker embedding (192 numbers) from the sample alone; the library's are
      // precomputed (assets/voices/zonos-embeddings.json, tools/browser-test/zonos-embeddings.mjs)
      if(ENGINES[this.engine]?.cloneBySample){
        const zk='zs-'+id.slice(5); if(this.custom.has(zk)) return 'custom:'+zk;
        const [zId,zMood]=id.split('@'), zv=packVoice(zId); if(!zv) throw new Error('unknown voice '+id);
        const zFile=(zMood&&zv.moods?.[zMood])||zv.file, stem=zFile.split('/').pop().replace(/\.[^.]+$/,'');
        await this.load(); await this.ensureAudio(true);
        this._zemb||=fetch((window.tablefolkPacks?.base||'./assets/')+'voices/zonos-embeddings.json').then(r=>r.ok?r.json():{}).catch(()=>({}));
        const pre=zv.zonos&&!zMood?Array.from(window.tablefolkVoiceSample?.b64ToFloats(zv.zonos)||[]):zv.scenario?null:(await this._zemb)[stem];
        if(Array.isArray(pre)&&pre.length) await new Promise((resolve,reject)=>{ this.pending.set('encode',{resolve,reject}); this.worker.postMessage({type:'voice_embedding',data:{voiceId:zk,embedding:pre}}); });
        else {
          const audio=await decodeSample(zv,zFile);
          await new Promise((resolve,reject)=>{ this.pending.set('encode',{resolve,reject}); this.worker.postMessage({type:'encode_voice',data:{voiceId:zk,audio,cacheKey:zv.scenario?'scn:'+zv.v:zFile+':'+(zv.v||'')}},[audio.buffer]); });
        }
        this.custom.set(zk,{id:zk,name:zv.name,audio:[],created:Date.now(),pack:true,stateOnly:true}); return 'custom:'+zk;
      }
      // Breeze in the browser: the sample and its exact transcript, encoded once in the worker (codes kept there)
      if(ENGINES[this.engine]?.cloneByText){
        const bk='bz-'+id.slice(5); if(this.custom.has(bk)) return 'custom:'+bk;
        const [bId,bMood]=id.split('@'), bv=packVoice(bId); if(!bv) throw new Error('unknown voice '+id);
        const bFile=(bMood&&bv.moods?.[bMood])||bv.file, bText=(bMood&&bv.mood_text?.[bMood])||bv.text;
        if(!bText) return 'builtin:'+(bv.gender==='female'?'alba':'jean');   // no words to clone with: designed from its description (designFor)
        await this.load(); await this.ensureAudio(true);
        // codes encoded natively ahead of time, for the library's voices (tools/breeze-web/build-voice-codes.mjs)
        const cr=bv.scenario?null:await fetch((window.tablefolkPacks?.base||'./assets/')+'voices/breeze-codes/'+bFile.split('/').pop().replace(/\.[^.]+$/,'')+'.bin?v='+(bv.v||'')).catch(()=>null), ct=cr?.ok&&!/text\/html/.test(cr.headers.get('content-type')||'')?await cr.arrayBuffer():null;
        if(ct&&ct.byteLength&&ct.byteLength%32===0){ const codes=Int32Array.from(new Int16Array(ct)); await new Promise((resolve,reject)=>{ this.pending.set('encode',{resolve,reject}); this.worker.postMessage({type:'voice_codes',data:{voiceId:bk,codes,frames:codes.length/16,text:bText}}); }); this.custom.set(bk,{id:bk,name:bv.name,audio:[],created:Date.now(),pack:true,stateOnly:true}); return 'custom:'+bk; }
        const audio=await decodeSample(bv,bFile);   // the browser's own resampler: resample() is linear, without a filter, and folds high frequencies into the voice
        await new Promise((resolve,reject)=>{ this.pending.set('encode',{resolve,reject}); this.worker.postMessage({type:'encode_voice',data:{voiceId:bk,audio,text:bText,cacheKey:(bv.scenario?'scn:'+bv.v:bFile+':'+(bv.v||''))+':24k'}},[audio.buffer]); });
        this.custom.set(bk,{id:bk,name:bv.name,audio:[],created:Date.now(),pack:true,stateOnly:true}); return 'custom:'+bk;
      }
      const key='pack-'+id.slice(5); if(this.custom.has(key)) return 'custom:'+key;
      const [baseId,mood]=id.split('@'), v=packVoice(baseId); if(!v) throw new Error('unknown voice '+id); const file=(mood&&v.moods?.[mood])||v.file;
      await this.load(); const ck=this.stateKey(v.scenario?'scn:'+v.v:'pack:'+id.slice(5)+':'+file+':'+(v.v||'')), hit=await this.loadState(ck);
      if(hit){ const rec={id:key,name:v.name,audio:[],created:Date.now(),pack:true,cacheKey:ck,stateOnly:true}; this.custom.set(key,rec); await this.useState(rec,hit); return 'custom:'+key; }
      // precomputed on R2 (tools/build-voice-states.mjs): a range of one file, no encoder, no prefill
      const pre=v.scenario?null:await this.fetchPrecomputed(id);
      if(pre){ const rec={id:key,name:v.name,audio:[],created:Date.now(),pack:true,cacheKey:ck,stateOnly:true}; this.custom.set(key,rec); await new Promise((resolve,reject)=>{ this.pending.set('encode',{resolve,reject}); this.worker.postMessage({type:'load_voice_bin',data:{voiceId:key,buf:pre}},[pre]); }); return 'custom:'+key; }
      await this.ensureAudio(true); let audio=await decodeSample(v,file);
      if(audio.length>MAX_CUSTOM_VOICE_SAMPLES) audio=audio.slice(0,MAX_CUSTOM_VOICE_SAMPLES); audio=audio.slice(0,audio.length-audio.length%CUSTOM_FRAME);
      let peak=0; for(const x of audio) peak=Math.max(peak,Math.abs(x)); if(peak>.001){ const k=Math.min(1.8,.9/peak); for(let i=0;i<audio.length;i++) audio[i]*=k; }
      const rec={id:key,name:v.name,audio:Array.from(audio),created:Date.now(),pack:true,cacheKey:ck}; this.custom.set(key,rec); if(this.ready) await this.encode(rec); return 'custom:'+key;
    }
    toMono(b){const out=new Float32Array(b.length);for(let c=0;c<b.numberOfChannels;c++){const d=b.getChannelData(c);for(let i=0;i<out.length;i++)out[i]+=d[i]/b.numberOfChannels;}return out;}
    resample(a,ir,or){if(ir===or)return a.slice();const n=Math.round(a.length*or/ir),o=new Float32Array(n),r=ir/or;for(let i=0;i<n;i++){const p=i*r,j=Math.floor(p),f=p-j;o[i]=(a[j]||0)*(1-f)+(a[Math.min(j+1,a.length-1)]||0)*f;}return o;}
    // Voice states (what the encoder and the first pass through the model make
    // of a sample) are kept in IndexedDB, per engine, so a voice is ready at
    // once on the next visit. Only the small engine's worker speaks this.
    stateKey(k){ return this.engine+':v6:'+k; }
    stateDb(){ return this._sdb||=new Promise((res,rej)=>{ const q=indexedDB.open('tablefolk-pocket-tts-states',1); q.onupgradeneeded=()=>q.result.createObjectStore('states'); q.onsuccess=()=>res(q.result); q.onerror=()=>rej(q.error); }); }
    async loadState(key){ if(this.engine!=='pocket-18m') return null; try{ const d=await this.stateDb(); return await new Promise((r,j)=>{ const q=d.transaction('states').objectStore('states').get(key); q.onsuccess=()=>r(q.result||null); q.onerror=()=>j(q.error); }); }catch{ return null; } }
    async saveState(id,tensors){ const rec=this.custom.get(id); if(!rec||!rec.cacheKey||this.engine!=='pocket-18m') return; try{ const d=await this.stateDb(); d.transaction('states','readwrite').objectStore('states').put(tensors,rec.cacheKey); }catch(e){ console.warn('voice state not kept',e); } }
    async fetchPrecomputed(id){
      if(this.engine!=='pocket-18m') return null;
      try{
        const base=new URLSearchParams(location.search).get('states')||'https://geebr-models.mindroot.io/pocket-tts/';
        // one small file per state: states-v6/<voice>[@<mood>].bin (tools/build-voice-states.mjs)
        // ?v=: the voice's version in voices.json, so a re-recorded voice is fetched anew past every cache
        const pv=packVoice(id.split('@')[0])?.v;
        const r=await fetch(base+'states-v6/'+id.slice(5)+'.bin'+(pv?'?v='+pv:'')); if(!r.ok) return null;
        const buf=await r.arrayBuffer(); return buf.byteLength>1000?buf:null;
      }catch{ return null; }
    }
    useState(rec,tensors){ return new Promise((resolve,reject)=>{ this.pending.set('encode',{resolve,reject}); this.worker.postMessage({type:'load_voice_state',data:{voiceId:rec.id,tensors}}); }); }
    async encode(rec){ rec.cacheKey||=this.stateKey('user:'+rec.id); const hit=await this.loadState(rec.cacheKey); if(hit) return this.useState(rec,hit); if(rec.stateOnly) throw new Error('voice state missing'); return this.encodeAudio(rec); }
    async encodeAudio(rec){return new Promise((resolve,reject)=>{this.pending.set('encode',{resolve,reject});const audio=Float32Array.from(rec.audio);this.worker.postMessage({type:'encode_voice',data:{voiceId:rec.id,audio}},[audio.buffer]);});}
    async restoreCustomVoices(){for(const rec of this.custom.values())await this.encode(rec).catch(e=>console.warn('custom voice restore',e));this.dispatchEvent(new Event('voiceschanged'));}
    async deleteVoice(id){this.custom.delete(id);await this.dbDelete(id);this.worker?.postMessage({type:'delete_voice',data:{voiceId:id}});this.dispatchEvent(new Event('voiceschanged'));}
    db(){return new Promise((res,rej)=>{const q=indexedDB.open(DB,1);q.onupgradeneeded=()=>q.result.createObjectStore(STORE,{keyPath:'id'});q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});}
    async dbAll(){const d=await this.db();return new Promise((r,j)=>{const q=d.transaction(STORE).objectStore(STORE).getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});}
    async dbPut(v){const d=await this.db();return new Promise((r,j)=>{const q=d.transaction(STORE,'readwrite').objectStore(STORE).put(v);q.onsuccess=()=>r();q.onerror=()=>j(q.error);});}
    async dbDelete(id){const d=await this.db();return new Promise((r,j)=>{const q=d.transaction(STORE,'readwrite').objectStore(STORE).delete(id);q.onsuccess=()=>r();q.onerror=()=>j(q.error);});}
  }
  window.tablefolkTTS=new PocketTTSManager(); window.addEventListener('pagehide',()=>window.tablefolkTTS.unload(),{once:true}); window.TABLEFOLK_TTS_BUILTINS=BUILTINS;
})();
