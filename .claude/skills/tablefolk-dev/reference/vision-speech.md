# Vision and speech for Tablefolk characters

Design notes from October 2026: what was measured, what was built, and what
to try next. **Update (2026-10-24):** characters can now see in the browser
too: the "Gemma 4 E2B with sight" brain runs the full multimodal
`gemma-4-E2B-it.litertlm` on the LiteRT-LM nightly with a GPU vision backend,
and `look` sends the character's own view ([brains.md](brains.md)). Section 1
below describes the state before that.

## 1. Gemma 4's own image and audio input

Gemma 4 E2B/E4B are multimodal, but **the web build that runs in the browser
is text-only.** The model card says so ("Currently the model is text-only"),
and `gemma-4-E*-it-web.litertlm` has no vision or audio encoder. The
`@litert-lm/core` JS API (0.18) already has `image`/`audio` message parts and
`visionModalityEnabled`/`audioModalityEnabled` session flags, so in-browser
multimodal input should arrive as soon as Google ships a web model with the
encoders. Then `libs/brain/engines/litert-worker.js` only has to pass content parts through (and
bump from 0.14.0).

Native builds have the encoders: `gemma-4-E2B-it.litertlm` (2.6 GB) reports
`Input Modalities: Text Vision Audio` (vision and audio on CPU). The `-gpu`
builds are text only. `litert-lm serve` accepts OpenAI `image_url` and
`input_audio` parts. Measured on an RTX 2060 desktop:

| task | model | time |
|---|---|---|
| describe a 1280x800 screenshot | gemma4-e2b-mm (vision on CPU) | 15 s (first call; includes loading) |
| transcribe 22 s of speech | gemma4-e2b-mm (audio on CPU) | 4.4 s warm, 13.6 s when swapping models |
| text turn | gemma4-e4b,gpu | ~30 tokens/s |

So on a weak laptop the practical split is a **server on a stronger machine**
(or the same one) running `litert-lm serve`, with the browser only rendering.

### Built

- **Speech input** (`app/speech-input.js`): the 🎤 button in the chat box
  records; by default the browser's own recognition; with the cog
  beside the 🎤 a model in the page: TinyASR (below), or Underdog Bark 3.0
  ("Speech input: measured"). Other choices in the Voice pane: the
  server's `/api/transcribe` (the page converts to 16 kHz mono WAV, the server
  asks Gemma 4 `gemma4-e2b-mm`, set with `LITERT_SPEECH_MODEL`, for an exact
  transcript), or the browser's `SpeechRecognition` (Chrome/Edge; sends the
  audio to Google or Microsoft).
- **Vision** (Brain options, "vision"): each turn, the character's own view
  (the main camera posed at its eyes for one frame, a 448x320 JPEG) goes with
  its newest message as an `image_url` part. Works with any endpoint brain
  whose model takes images: `litert-lm serve` with `gemma4-e2b-mm`, or Gemma 4
  26B / GPT through OpenRouter (tested: "I see stone walls, a narrow path, and
  a dark sky"). Off by default: it costs a vision encode per turn.

Setup for the local route:

```bash
uv tool install litert-lm
litert-lm import --from-huggingface-repo litert-community/gemma-4-E2B-it-litert-lm gemma-4-E2B-it.litertlm gemma4-e2b-mm
bun server/server.js 8000 --litert      # starts litert-lm serve too
```

### Speech input: measured (2026-11-01)

`tools/browser-test/asr-test.mjs`, RTX 2060 (6 GB), 12-thread CPU, headless
Chrome 155. "Laptop" is the same clip at 300-3400 Hz, quieter, with pink
noise at about 20 dB SNR and a second of noise either side.

| engine | LibriSpeech test-clean (20 clips, 11 speakers) clean / laptop | voice library (147 acted clips) | time per clip (3-14 s) | memory |
|---|---|---|---|---|
| Bark 3.0 fp16, WebGPU | 1.3% / 1.8% | 3.4% / 3.5% | 0.4 s | about 1.2 GB of graphics memory; 1.3 GB download |
| Bark 3.0 int8, WASM (12 threads) | 1.3% / 1.8% | not run | 1.2-1.4 s | about 1 GB of RAM, no graphics memory; 0.9 GB download |
| Bark 3.0 q4f16, WebGPU | 12.1% / 14.6% | not run | 0.3 s | about 0.95 GB; 0.52 GB download. Usually exact, but one 13 s clip came out as 9 wrong words: tests only |
| Chrome 155 on-device (`processLocally`, fed by `start(track)`) | 3.6% / 2.0% | not run | the latest words at once on stop | Google's pack: about 300 MB on disk (`SODA*` in the profile), no graphics memory |
| LFM3-Omni-2B on llama.cpp (Q4_K_M, Q8 projector on the CPU) | 1.6% / 1.8% | not run | 0.7 s | about 2.5 GB of graphics memory with the model (it is the brain too); 1.6 GB download |
| Gemma 4 E2B audio (`litert-lm serve`, audio on the CPU) | 4.0% / 5.2% | 4.0% / 5.0% (main 22) | 3.6-4.8 s | 2.4 GB model on the server |

Numbers are scored as words ("36" = "thirty six"). With the card full
(Breeze 2.3 GB and LFM3-Omni 2.5 GB beside the game: 5.7 of 6 GB), Bark fp16
failed 22 of 40 clips with WebGPU buffer errors (the longer clips); since then
the first such error moves it to the processor for the session and reads the
clip again there (rerun under the same load: 40 of 40, 1.3 s a clip).
Chrome only finalises a phrase after a pause and drops unfinished text on
`stop()`: `speech-input.js` keeps the latest hypothesis (final or not) and
sends that. Chrome's recognition ignores a fake microphone file
(`--use-file-for-fake-audio-capture`): tests pass it a Web Audio track.
LFM3-Omni's audio projector on Vulkan took 5-8 s a clip (prompt processing at
12-24 tokens/s); with `--no-mmproj-offload` (on the CPU) 0.3-0.9 s.

Bark's errors on the acted clips are mostly right: it leaves out laughs
("Ha ha!") and writes dialect in standard spelling; its real misses were heavy
Scots ("cannae" heard as "can he"). Gemma sometimes rewrote the meaning ("I
was not always this unkind" became "I was not unkind"). The whole microphone
path (fake mic from a WAV, Bark, the chat box) answered 2.8 s after the second
click, the model load from the browser's cache included.

**Which build on which machine** (`barkPlan` in `speech-input.js`): fp16 on
the graphics card when the adapter has shader-f16 and `tablefolkDevice.freeGB`
(usable graphics memory from `libs/device/index.js` minus the chat model's `needGB`;
less 3 GB when Breeze speaks) is 1.5 GB or more; otherwise int8 on the
processor. Without a device estimate (art mode, no brain yet) it assumes
room. An endpoint or cloud brain leaves the card free, so fp16. The browser
can't read free graphics memory directly: the table lookup is the estimate.
A machine with little RAM (`navigator.deviceMemory` under 4) or few cores
would be better off with Chrome's own on-device recognition (below); not
built.

### TinyASR, the first choice of the models on this computer (2026-12-26)

Telegram's TinyASR (github.com/dkaraush/tinyasr, `TelegramMessenger/TinyASR`
on Hugging Face): INT4 Zapformers in packs of one to seven languages, Silero
VAD, its own Rust engine as WebAssembly. 36 MB for English (pack 33.4, VAD
1.9, engine 0.9), on the processor, no graphics memory.

- **Licence: GPL-3.0-or-later, code and models.** This repository is MIT, so
  nothing of it is copied in, mirrored on R2 or put in the npm packages:
  `libs/hear/tiny-worker.js` (ours, written against `include/tinyasr.h`)
  fetches the .wasm from GitHub at a pinned commit (checked by SHA-256 before
  it runs) and the models from Hugging Face at a pinned revision (GitHub
  second), and only once the player ticks "Use a model on this computer".
  The owner's decision (2026-12-26): never the default, because of the
  licence. To update: both pins and the four sums. Do not mirror it.
- `tiny-langs.js`: the pack and the model's own code for a browser language
  (`zh-TW` -> `zh-Hant`, `nb` -> `no-Bokmål`). One recognition hears one
  language: with a German browser it hears German, not English. No pack:
  English, and the panel says so.
- Threads: on an isolated page the `-mt` build with half the logical cores,
  at most 4 (`tiny-thread.js`; steps handed out over shared memory), else one
  thread. 2.5 times faster: 0.2-0.95 s a clip against 0.4-2.2 s.
- It ends a sentence it takes for unfinished with "...": the worker makes it a
  full stop, since the recording was let go.
- Names: `names()` in speech-input.js gives it the characters of the place,
  the nearest first (`tinyasr_file_set_context`; the library keeps 32 words).
  Weight 3, not the library's 1.3. On 18 of the clips below, 8 names in them:
  without the hint 1 right, at 1.3 no more but closer, at 3 four (Comte,
  Har, Keogh, Fitzooth), at 4 five, with more harm to other words. 18 names of
  a game that nobody said never came up, at any weight. Words wrong over all: the
  same within the noise (6.6% against 6.9%).
- Not used: streaming text while speaking (`tinyasr_session_*`), language
  detection (`tinylid`, 4 MB).

RTX 2060 laptop, 12 threads, headless Chrome 159, 20 LibriSpeech test-clean
clips by 20 speakers (not the 20 of the table above), all in the page:

| engine | LibriSpeech clean / laptop | voice library (22 acted) | time per clip |
|---|---|---|---|
| TinyASR, 4 threads | 6.4% / 7.7% | 5.6% | 0.7 s |
| Bark 3.0 int8, processor | 2.8% / 4.4% | 1.9% | 1.4-2.0 s (partly beside another test) |

TinyASR's misses are mostly names and rare words. The button itself:
`speech-input-test.mjs`.

### Speech input: other options, ranked (2026-11-01)

1. **Underdog Bark 3.0** (built, an option): Parakeet-TDT 0.6B v3
   fine-tuned for English (Conway Research, CC-BY-4.0, ONNX in
   `ai-ecoverse/Underdog-Bark-3.0-ONNX`, October 2026). Best measured, fast
   on either device, private. English only.
2. **Chrome's on-device recognition** (built into the "browser" choice:
   `processLocally` when `available()` says so; `install()` on the 🎤 click
   took 9 s for en-US). 3.6% / 2.0%, no graphics memory, nothing from us to
   download: the right fallback for weak machines. Chrome/Edge only.
3. **Parakeet-TDT 0.6B v3** itself (25 European languages, same architecture
   and frontend, so `libs/hear/` could load an ONNX export of it with little
   change): for players who don't speak English.
4. **LFM3-Omni-2B / LFM3-Audio-2B** (Liquid AI, late October 2026; LFM Open
   License): audio in, text or speech out, 18 languages, streaming
   "LiveASR". Was built as a local-helper choice (`tools/llama-server.sh
   --omni`, removed 2026-11-21; the page still uses a player's own server
   when the endpoint brain's `GET /props` says `modalities.audio`): 1.6% on
   LibriSpeech at 0.7 s, nearly as good as Bark, and the same model can be the
   characters' brain (micro-eval 7/10 against LFM3-1.7B's 9/10: it doesn't
   haggle). Not in the browser.
5. **Moonshine** (Useful Sensors, tiny models down to 27 MB, transformers.js
   on WebGPU or WASM): for phones and very weak machines; less accurate.
6. **Gemma 4 E2B/E4B audio input**: measured worse and ten times slower than
   Bark for transcription, and the web builds still have no audio encoder.
   Its value is hearing tone (audio straight to a character), not
   transcription.
7. **The browser's cloud recognition**: last resort; sends the audio away.

Not usable in the browser yet: Qwen3-ASR 0.6B/1.7B (no ONNX/web export
found), IBM Granite Speech 5.0 470M TurboCTC (Apache 2.0, CTC, August 2026:
an ONNX export would be simple and fast; English), NVIDIA Nemotron 3.5 ASR
Streaming 0.6B (streaming, multilingual, OpenMDW; GGUF and Core ML ports
exist). Nemotron 3.5 Transcribe (October 2026) leads the Open ASR board but
is a 30B MoE: server only.

Ideas: push-to-talk on a held key (T); streaming partial text while speaking
(Bark is not streaming; Nemotron streaming or LFM3 LiveASR would be); a voice
activity detector to stop recording by itself.

### Speech output: open models that speak with emotion (survey, 2026-12-14)

The question: an open-weights voice, not Breeze TTS 2 (non-commercial), that
speaks free text live, streamed, with a villain's menace (the Keeper's
Headmaster). Sources: three months of the AI Search channel (descriptions
and transcripts), model cards, `wildminder/awesome-ai-voice`.

Method: four lines (a lesson, an angry line, a gloating line, and a plain
instruction with no emotional words, the free-text case), each model given
the Headmaster's 11 s ElevenLabs sample to clone, plus its own emotion
control where it has one, on a rented RTX 3090 with each model's reference
code. Gemini (`google/gemini-4-argon`) scored each clip alone (nearly all
7/10: useless for choosing), then ranked the best take of every model side
by side, line by line, twice with the order shuffled (8 rankings, 6 points
for first). ZONOS3-Mini's clips were recorded in the game, loudness matched.

| Model | Size, licence | Points (of 48) | Speed measured | Streams | In the browser |
|---|---|---|---|---|---|
| **Ming 3.0 TTS 0.5B** (Ant Group, Nov 2026), free-form instruction | Qwen2.5-0.5B + DiT head, **MIT** | **41** (37 with its emotion label) | 8-12 s per 6 s line (reference code, no flash-attn: slower than real time) | generates patch by patch: possible, not in the reference code | not yet: the same shape as Pocket-TTS (language model + flow head), GGUF/LiteRT builds exist |
| IndexTTS 2.5 (Bilibili), clone | about 1.5B in 3 stages, Bilibili licence (commercial use allowed under large thresholds) | 32 | 5-8 s per 6.5 s line | sentence chunks only | no |
| Qwen3-TTS 1.7B Base, clone | 1.7B (also 0.6B), Apache 2.0 | 26 | 11-15 s (HF code, not its streaming path) | yes (dual-track, built for it) | ONNX WebGPU ports exist |
| VelvetVoice small, clone | 280 MB (mini 151 MB), Apache code, CC-BY-4.0 weights | 16 | 0.25 s per line | yes (Pocket-TTS's code) | yes: ONNX port, built on the Pocket-TTS code we already run |
| ZONOS3-Mini (what the game uses), clone | Apache 2.0 | 8 | in the browser: first audio 0.9 s, 11-13x real time | yes | yes (built) |
| Chatterbox, exaggeration 1.5 | 0.5B, MIT | 8 | 5 s per line | community forks | ONNX ports |

Also heard: IndexTTS's emotion text or vector, Qwen3-TTS VoiceDesign and
VelvetVoice's designed emotions all ranked below their own clones: the
sample's menace carries more than any emotion control. Not tested: Fish
Drama 3 (licence with a revenue cap), Higgs TTS 3 (non-commercial), AuK
(needs a 3B encoder), LongCat-AudioDiT2 (3.5B), Libra-TTS, Audio8 (no
emotion control). Duplex speech models (Sophon-Realtime, Haru 4B) are not TTS.

Conclusions: Ming 3.0 TTS 0.5B is the one to bring to the browser (best
heard, MIT, small, and built like Pocket-TTS, so a WebGPU port of the
backbone plus its flow head is the work). VelvetVoice is the cheap step
today: a Pocket-TTS model with a better voice than ZONOS3-Mini for this.
Gemini is one judge: listen before deciding (`research/tts-survey-2026-12/`
holds the clips, the scripts and the model cards; gitignored).

Ming in the browser (2026-12-15): ming-wasm (fusor-ai, MIT; `app/tts/ming/`,
`tools/browser-test/ming-web-test.*`) runs it on the CPU, streaming, 850 MB
(4-bit) from `fusorlabs/ming-3.0-tts-0.5b-web`. It has no cloning (built-in
voice names or a description only). A description of the villain alone ranked
4th of 7 (20 points: above VelvetVoice, Chatterbox and ZONOS3-Mini, best of all
on the plain line), against 41 for Ming cloning the sample. On a rented EPYC
(13 CPUs' quota, 2.6 GHz): first audio 0.8-0.9 s, 1.5x slower than real time
whatever the threads or preset; its authors measure 2x faster than real time
on an M4 Pro. Cloning (2026-12-15, `tools/ming-voices/`): the runtime is
rebuilt with a patch so a request carries `reference` (the sample's transcript,
its VAE latents through the aggregator after `<audio>`, `spk_head(CAM++)` in the
speaker row), made once per voice in PyTorch and kept in the voice as `ming`;
fusor-ai at ming-wasm's pinned commit reads bundle format 2 only, so the model
is recompiled (`ming compile --profile mix`, 810 MB) and served from R2 only.
Checked natively and in the Keeper: first sound about 2.5 s, 0.5x real time on
a rented box; a line that nearly repeats the sample's words can make it re-speak
the sample (2 of 6 takes).

## 2. Why the ASCII map didn't help E2B

The perception used to be a north-up ASCII map of the board plus a list of
objects with absolute coordinates. To answer "where is the chest?" a 2B model
has to count characters along a row and down a column, then convert to x/z
with east = -x. Small models can't do that reliably; they echo coordinates
from the list instead, or walk the wrong way. The map is still useful for
bigger models and for debugging, so it stays (toggle "ASCII map").

### Built: senses written the way small models read (`app/senses.js`)

- **Around you**: everything within 7 steps grouped by compass direction,
  with the direction relative to where the character faces, nearest first,
  steps and the cell to walk to:

  ```
  You are in: the throne room.
  Places (walk(name) goes there): kitchen 7 steps east, storage 9 steps west, ...
  Around you (you face south):
  - north (behind): lantern 2 steps at (2,-7)
  - west (ahead-right): bookshelf 5 steps at (7,-3)
  - walls right next to you: east
  ```

  It is effectively a 360° view in words, which is what the "360 ASCII map"
  idea is after, without the counting.
- **Names instead of coordinates**: `walk(bram)`, `walk(chest)`,
  `walk(tavern)` (places on generated maps resolve to their nearest free cell).
- **look()**: a real command now. Its result describes the room, the people
  (what they are, health, what they hold) and the things in sight, read back
  on the next turn. Small models can call it when unsure instead of parsing
  the map.
- **Approach notices**: when someone walks up to a character it gets
  "[event] Traveller comes up to you (next to you, west)", and if the player
  did the approaching and the brains are idle, it answers right away (at most
  once a minute per character). Combat does the same for attacks and
  bystanders.

## 3. Ideas not built yet

- **Egocentric mini-map**: a 7x7 grid rotated so the character faces up
  ("ahead" is always the top row), with 1-letter symbols and a legend of only
  what is in it. Cheaper than an image, and no compass maths for the model.
  Worth an A/B run with the tactic tester against the word list above.
- **Vision only on change**: send a new view only after the character moved
  or something entered its view; otherwise reuse the cached description.
- **Describe-once captions**: run vision once per room (or when a room
  changes) on the server and store a caption ("a candle-lit library, shelves
  on three walls"), then give text-only models the caption. Gives E2B the
  benefit of vision for nearly no per-turn cost.
- **Speech output** already exists (Pocket TTS). Pairing it with speech input
  makes a fully spoken conversation; push-to-talk on a key (hold T) would be
  the natural next step.
- **Audio straight to the character**: skip transcription and give a
  multimodal character brain the audio itself, so it hears tone. Needs the
  character on `litert-lm serve` with `gemma4-e2b-mm` and `input_audio` in the
  chat path; easy to add to the endpoint brain once wanted.

Silence (2026-11-01): a player saw every recording after the first sent as
"Yeah" (Bark GPU, Breeze speaking, a real microphone). Not reproduced with a
fake microphone (five recordings in a row, with speech between) nor with the
card filled to 5.7 of 6 GB around a loaded Bark. Parakeet-family models
answer near-silence with filler words, so `speech-input.js` now measures each
clip (`level`: peak, the share of 20 ms frames above -40 dBFS), logs
`[speech] <mode>: <s> s, peak <p>, loud <n>%` and what Bark heard, skips
clips with a peak under 0.015 or under 2% loud frames, and keeps the last
clip (`tablefolkSpeech.last`, `playLast()`). A fake microphone needs a real
WAV: Chrome plays a FLAC with a .wav name as silence.

