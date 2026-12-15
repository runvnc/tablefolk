# ming-voices: cloning for Ming in the browser

The game's Ming engine (`app/tts/ming/`, ming-wasm from fusor-ai, MIT) ships
without Ming's VAE encoder, CAM++ and speaker projection, so the browser cannot
turn a sample into a voice. Instead each world voice carries `ming`, made once
here with Ming's own PyTorch code, and the runtime is rebuilt with
`fusor-ai-clone.patch` so a request can carry it:

- `reference.text`: the sample's exact transcript, placed before the line's text;
- `reference.latents`: the sample's VAE latents (frames x 64), through the
  runtime's aggregator into rows after `<audio>`; the last one seeds the flow
  head's history;
- `reference.speaker`: `spk_head(CAM++(sample))` (896 values) in the speaker row.

That is `prompt_contract.build_input_ids` with `prompt_text` and
`prompt_latent_steps`, and `ming_tts.prepare_prompt(..., use_spk_emb=True)`, of
github.com/inclusionAI/Ming-3.0-tts. The free-form instruction (the voice's
`instruct` and the speaker's mood) is still sent and steers the delivery: the
clone with an instruction ranked first of seven in the TTS survey.

**The model bundle.** fusor-ai at that commit reads bundle format 2, while
`fusorlabs/ming-3.0-tts-0.5b-web` is format 1 (an older runtime), so the
bundle is compiled from inclusionAI's checkpoint with fusor-ai's own compiler
(`compile.sh`: `fetch-checkpoint.sh`, from ming-wasm, then `ming compile
--profile mix`, 20 s, 811 MB) and put on R2 at
`ming/fusor/ming-3.0-tts-0.5b-e5bd8da-mix-f2/` (`wrangler r2 object put`, the
files' SHA-256 checked after the copy). There is no Hugging Face copy: every
site takes it from R2. The CLI in the patch also takes `ming say ... --language
English --reference ref.json --vocode out.wav` (a voice's data as plain arrays;
`--vocode` decodes the sample's latents, which should say the transcript).

A line that nearly repeats the sample's words ("Yes keeper! Digging..." for a
sample of "Yes, keeper, digging, digging...") can make Ming re-speak the whole
sample: pick samples whose words the character will not say often.

On a rented box (`tools/cloud-gpu/play-box.sh`), with the patched fusor-ai at
commit 33b1c20 (the one ming-wasm pins) in `/root/fusor-ai`:

```bash
bash build.sh          # Rust 1.99 + nightly-2026-10-20: the four runtime builds into /root/mingdist
bash setup-py.sh       # Ming-3.0-tts and its 0.5B checkpoint into /root/ming, /root/ming05
/root/mv/bin/python prep.py   # /root/mingclone/{voices.json,<id>.wav} -> ming-voices.json (+ ref_<id>.wav takes)
node tools/ming-voices/apply.mjs ming-voices.json scenarios/<world>.json
```

`voices.json` lists `{id, text, instruct}`; each `<id>.wav` is the voice's
sample (the world's `sample`, decoded). `apply.mjs` refuses a voice whose
transcript differs from the world's. A voice without `ming` is described only.
