# On the box: each voice's Ming clone data (Ming-3.0-tts reference code, the 0.5B checkpoint):
# the VAE latents of its sample (frames x 64) and spk_head(CAM++(sample)) (896), as little-endian float32
import json, sys, base64, time, torch, numpy as np
sys.path.insert(0, '/root/ming')
from ming_tts import MingTTS
V = json.load(open('/root/mingclone/voices.json'))
m = MingTTS('/root/ming05')
print('patch_size', m.model.patch_size, 'history', m.model.history_patch_size, 'latent_dim', m.model.latent_dim, flush=True)
out = {}
for v in V:
    torch.manual_seed(0)
    wav = f"/root/mingclone/{v['id']}.wav"
    lat, spk = m.prepare_prompt(wav, True)
    sp = m.model.spk_head(spk[0].to(m.model.device).to(m.model.spk_head.weight.dtype)).detach().float().reshape(-1).cpu().numpy()
    la = lat.detach().float().reshape(-1, m.model.latent_dim).cpu().numpy()
    print(v['id'], 'latents', tuple(lat.shape), 'speaker', sp.shape, flush=True)
    b = lambda a: base64.b64encode(np.ascontiguousarray(a, dtype='<f4').tobytes()).decode()
    out[v['id']] = {'text': v['text'], 'frames': int(la.shape[0]), 'latents': b(la), 'speaker': b(sp)}
    json.dump(out, open('/root/mingclone/ming-voices.json', 'w'))
    # the reference's own take (clone + free-form instruction), to compare with the browser's
    t0 = time.time()
    m.synthesize(task='FREEFORM', text='Another apprentice. Dig, before I lose my patience, or the cellar waits for you.' if v['id']=='headmaster' else 'Yes keeper! Digging, digging, gold for the heart!',
                 instruction=v['instruct'], language_id='en', prompt_wav_path=wav, prompt_text=v['text'], use_spk_emb=True,
                 raw_text=True, output_path=f"/root/mingclone/ref_{v['id']}.wav")
    print(v['id'], 'reference take', round(time.time() - t0, 1), 's', flush=True)
json.dump(out, open('/root/mingclone/ming-voices.json', 'w'))
print('done')
