# @tablefolk/models

What the other `@tablefolk/*` libraries share for model files. It covers
where to download from, workers loaded from a CDN, settings keys, and
status notes.

```js
import { mirrorAllowed, setMirror, sources, firstReachable, createWorker, configure, local, on } from '@tablefolk/models';

sources({ mirror: 'https://geebr-models.mindroot.io/x.gguf', hf: 'https://huggingface.co/.../x.gguf' })
// -> [hf] on any site; [mirror, hf] on tablefolk.world (mirrorAllowed())
configure({ prefix: 'myapp' })           // localStorage keys the libraries keep: myappGpuBandwidth, ...
on(n => console.log(n.lib, n.text))      // what the libraries chose and why
const w = createWorker(new URL('./worker.js', import.meta.url))   // works from a CDN too
```

`download.js` (also exported here) downloads one big file into the browser's
private file system: `downloadResumable({ sources, id, store: opfsStore(name) })`.
It goes on after a reload or a crash. With an `id`, your statement that all
sources hold the same bytes, it changes source when the one in use crawls and
another is measured to be clearly faster. A source can be served cut into
pieces (`pieces: { size, partSize }`: `<url>.p000`, ...), for caches with a
limit on a file's size. It has no imports, so a classic
worker can `import()` it from `DOWNLOAD_URL`.

Tablefolk's model mirror (Cloudflare R2) is for tablefolk.world. Other pages
download from Hugging Face unless they call `setMirror(true)`.

Part of [Tablefolk](https://github.com/runvnc/tablefolk) (`libs/`). MIT.
