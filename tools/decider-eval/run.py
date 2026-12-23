#!/usr/bin/env python3
"""run.py: ask a vision decider the moments of moments.mjs, each in the model's own format, and score it.

  python run.py --kind=light|pplx|letters --model=<hf id or folder> --data=<folder> --name=<short name> [--modes=words,map,view,map+view,words+map] [--limit=N]
  python run.py --kind=http --url=http://127.0.0.1:8000 --flavour=s1|jev|llama ...     a server: decider-ai's /v1/systemone (s1), or JEV-9B's /v1/decide (jev)

"letters" is a plain vision language model: the options are lettered, and the odds of each letter as the first token are read (thinking off).
Writes <data>/answers-<name>.jsonl: one line a question and mode, with every option's probability and the time; prints the scores.
"""
import argparse, base64, json, math, os, sys, time
A = argparse.ArgumentParser(); [A.add_argument('--' + k, default=d) for k, d in dict(kind='letters', model='', data='.', name='', modes='words,map,view,map+view,words+map', limit=0, url='', flavour='s1', kinds='act,move,look', adapter='').items()]; a = A.parse_args()
D = a.data; M = json.load(open(f'{D}/moments.json')); MODES = a.modes.split(',')
MAP = 'The map shows the dungeon from above, north at the top, east at the right. The pink ring marked YOU is you, and its arrow is the way you face. A red ring is a hero, an enemy. A green ring is a friend. Dark squares are rock, which nobody can walk through. Rooms are named in yellow.'
VIEW = 'The view is what you see now with your own eyes.'
def state(m, q, mode):
    s = [f"You are {m['me']}, a creature on the staff of a dungeon. Your standing orders: {q['directive']}"]
    if 'words' in mode: s.append('What is so now: ' + m['words'])
    if 'map' in mode and 'view' in mode: s.append('Two pictures. First, the map. ' + MAP + ' Second, the view. ' + VIEW)
    elif 'map' in mode: s.append(MAP)
    elif 'view' in mode: s.append(VIEW)
    return ' '.join(s)
def pics(m, mode): return [os.path.join(D, m[k]) for k in ('map', 'view') if k in mode.split('+')]
def data_url(f): return 'data:image/jpeg;base64,' + base64.b64encode(open(f, 'rb').read()).decode()

if a.kind == 'light':
    from lightdecision.runtime.engine import DecisionEngine
    E = DecisionEngine(a.model)
    def ask(st, im, q, o): 
        r = {'model': 'lightdecision-1', 'state': st, 'questions': {'q': {'type': 'choice', 'instructions': q, 'criteria': o}}}
        if im: r['images'] = im
        return E.predict(r)['answers']['q']['probabilities']
elif a.kind == 'pplx':
    from huggingface_hub import snapshot_download
    P = a.model if os.path.isdir(a.model) else snapshot_download(a.model, ignore_patterns=['locate-span/*']); sys.path.insert(0, P + '/source/src')
    from pplx_decider import Decider
    E = Decider.from_pretrained(P, device='cuda', locate=False)
    def ask(st, im, q, o):
        r = {'state': st, 'questions': {'q': {'type': 'choice', 'instructions': q, 'criteria': o}}}
        if im: r['images'] = im
        return E.decide(r)['answers']['q']['probabilities']
elif a.kind == 'letters':
    import torch; from PIL import Image; from transformers import AutoProcessor, AutoModelForImageTextToText
    P = AutoProcessor.from_pretrained(a.model); E = AutoModelForImageTextToText.from_pretrained(a.model, dtype=torch.bfloat16, device_map='cuda').eval()
    if a.adapter:
        from peft import PeftModel
        E = PeftModel.from_pretrained(E, a.adapter).merge_and_unload().eval()
    L = 'ABCDEFGHIJ'; T = [P.tokenizer.encode(c, add_special_tokens=False)[0] for c in L]
    def ask(st, im, q, o):
        ks = list(o); txt = st + '\n\n' + q + '\n' + '\n'.join(f'{L[i]}. {o[k]}' for i, k in enumerate(ks)) + '\nAnswer with the letter only.'
        t = P.apply_chat_template([{'role': 'user', 'content': [{'type': 'image'} for _ in im] + [{'type': 'text', 'text': txt}]}], tokenize=False, add_generation_prompt=True, enable_thinking=False)
        x = P(text=[t], images=[Image.open(f).convert('RGB') for f in im] or None, return_tensors='pt').to('cuda')
        with torch.no_grad(): lg = E(**x, logits_to_keep=1).logits[0, -1].float()
        p = torch.softmax(lg[T[:len(ks)]], 0).tolist(); return dict(zip(ks, p))
else:
    import urllib.request
    def post(path, body):
        r = urllib.request.Request(a.url + path, json.dumps(body).encode(), {'Content-Type': 'application/json'}); return json.load(urllib.request.urlopen(r, timeout=60))
    def ask(st, im, q, o):
        if a.flavour == 'jev':
            ks = list(o); r = post('/v1/decide', {'kind': 'choice', 'state': [{'image': data_url(f)} for f in im] + [st], 'question': q, 'options': [o[k] for k in ks]}); return dict(zip(ks, r['probabilities']))
        if a.flavour == 'llama':   # stock llama-server's /v1/systemone: pictures as data URLs, placed before the state
            r = post('/v1/systemone', {'state': st, **({'images': [data_url(f) for f in im]} if im else {}), 'questions': {'q': {'type': 'choice', 'instructions': q, 'criteria': o}}, **({'model': a.model} if a.model else {})}); return r['answers']['q']['probabilities']
        ass = {('map' if 'map' in os.path.basename(f) else 'view') + '-picture': {'type': 'image', 'format': 'jpeg', 'data_base64': base64.b64encode(open(f, 'rb').read()).decode()} for f in im}
        s = {'situation': st, **{k.split('-')[0]: k for k in ass}}
        r = post('/v1/systemone', {'state': s, **({'assets': ass} if ass else {}), 'questions': {'q': {'type': 'choice', 'instructions': q, 'criteria': o}}}); return r['answers']['q']['probabilities']

out = open(f'{D}/answers-{a.name}.jsonl', 'w'); R = []; n = 0; warm = False
for mode in MODES:
    for m in M:
        for i, q in enumerate(m['qs']):
            if q['kind'] not in a.kinds.split(',') or (q['kind'] == 'look' and mode not in ('view', 'map+view')) or (q['kind'] == 'move' and mode == 'view'): continue
            if int(a.limit) and int(m['id']) > int(a.limit): continue
            st, im = state(m, q, mode), pics(m, mode)
            if not warm: ask(st, im, q['ask'], q['options']); ask(st, im, q['ask'], q['options']); warm = True
            t = time.perf_counter()
            try: p = ask(st, im, q['ask'], q['options'])
            except Exception as e:
                print('failed', m['id'], mode, repr(e)[:300]); n += 1
                if n > 4: sys.exit('too many failures')
                continue
            ms = round((time.perf_counter() - t) * 1000); c = max(p, key=p.get); r = dict(id=m['id'], i=i, kind=q['kind'], tag=q['tag'], mode=mode, choice=c, right=q['right'], ok=c in q['right'], conf=round(p[c], 3), ms=ms, p={k: round(v, 4) for k, v in p.items()}); R.append(r); out.write(json.dumps(r) + '\n'); out.flush()
out.close(); med = lambda v: sorted(v)[len(v) // 2] if v else None
print(f'== {a.name}')
for mode in MODES:
    S = [r for r in R if r['mode'] == mode]; line = []
    for k in ('act', 'move', 'look'):
        s = [r for r in S if r['kind'] == k]
        if s: line.append(f"{k} {sum(r['ok'] for r in s)}/{len(s)} {100 * sum(r['ok'] for r in s) / len(s):.0f}%")
    hi = [r for r in S if r['conf'] >= .7]
    print(f"  {mode:10} {'  '.join(line):58} sure(.7+) {sum(r['ok'] for r in hi)}/{len(hi)}   {med([r['ms'] for r in S])} ms")
