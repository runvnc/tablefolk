# r2-copy: Hugging Face to the R2 mirror without the maintainer's line

A throwaway Cloudflare Worker bound to the `geebr-models` bucket fetches each
file from Hugging Face and writes it to R2 (big files as a multipart upload,
64 MiB parts, four at a time; each part fetched with a Range request and
passed through a `FixedLengthStream`). `copy.mjs` drives it from here (only a
few bytes of control traffic), skips files already on the mirror with the same
size, and checks every LFS file's SHA-256 (hashed by the Worker from the R2
copy) against Hugging Face's.

```bash
cd tools/r2-copy
T=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
npx wrangler deploy --var TOKEN:$T          # prints https://tablefolk-r2-copy.<account>.workers.dev
WORKER=https://tablefolk-r2-copy.<account>.workers.dev TOKEN=$T node copy.mjs paint.json
npx wrangler delete --name tablefolk-r2-copy --force
```

A list (`paint.json`) names repos pinned to a commit, a destination prefix and
`include` / `exclude` regexes; files land at
`<dest><repo>/resolve/<rev>/<path>`, Hugging Face's own layout. Uploads cost the
owner money: ask first. 2026-11-15: the painting models, 1.65 GB in 137 s.
2026-12-12: the Bonsai sight projectors (`bonsai-sight.json`), 1.85 GB in 38 s.

**Pieces for Cloudflare's cache** (`split.mjs`, 2026-12-19): files over 512 MB are never cached on the normal plans, so a
big one is also cut, inside R2, into `<key>.p000 ...` (256 MiB) with `<key>.parts.json`; the original stays. Same
throwaway Worker: `WORKER=... TOKEN=... node split.mjs <key> <sha256 of the whole file>`. Gemma 4 E2B: 8 pieces in 46 s,
joined SHA-256 checked. They are cached only with a Cache Rule on the hosts (by default Cloudflare caches a few file
types such as `.js`; model files answered `cf-cache-status: DYNAMIC`).
