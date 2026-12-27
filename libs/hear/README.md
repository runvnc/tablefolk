# @tablefolk/hear

Speech to text in the browser, from any of three engines:

- **TinyASR** (Telegram, [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr)),
  only when asked for (`engine: 'tiny'`): a 36 MB download once, on the processor (up to 4 threads on a
  cross-origin isolated page, else one), no graphics memory, 75 languages.
  6.4% WER on 20 LibriSpeech clips, about 0.7 s a clip on a 12-thread laptop.
- **Underdog Bark 3.0** (ai-ecoverse, CC-BY-4.0, a Parakeet-TDT 0.6B
  fine-tune; English). It runs fp16 on WebGPU (1.3 GB once, ~0.4 s a sentence)
  or int8 on the processor (0.9 GB, ~1.2 s). More accurate: 2.8% on the
  same clips.
- **the browser's SpeechRecognition** (Chrome: on this device when it has the
  language pack).

With the first two the voice never leaves the machine.

**Licence:** this package is MIT. TinyASR's code and models are
**GPL-3.0-or-later**. They are not in this package: `tiny-worker.js` fetches
them from their makers at a pinned version when the engine is used. `'auto'` never
picks it. If you ship a closed-source product, take advice before you use it.

```js
import { createListener } from '@tablefolk/hear';
const ear = await createListener({ engine: 'tiny', lang: 'en', names: () => 'Grub, Old Marta' });
await ear.start();             // hold to talk...
const text = await ear.stop(); // ...release: the words
await ear.transcribe(pcm16k)   // TinyASR, Bark: your own 16 kHz Float32Array
```

`'auto'` picks the browser's recognition, else Bark. For TinyASR: `lang` (else
the browser's; `tinyLanguage(tag)` tells whether it knows one) and `names`,
words it should expect. `ask: async ({ gb }) => confirm(...)` is called before Bark's download.
Helpers: `recorder()`, `toPcm16k(blob)`, `level(pcm)` (whether a clip is
silent). Bark downloads from Hugging Face (Tablefolk's mirror on
tablefolk.world).

Part of [Tablefolk](https://github.com/runvnc/tablefolk) (`libs/`). MIT.
