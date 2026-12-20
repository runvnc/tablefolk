#!/usr/bin/env python3
"""place-sheets.py dir-a dir-b out-dir key.json: the pictures of two brains for the same order side by side, left and right by chance
(key.json says which is which), so that a judge does not know whose they are (place-draw.py makes the pictures)"""
import sys, os, json, random, glob
from PIL import Image
a, b, out, key = sys.argv[1:5]; os.makedirs(out, exist_ok=True); K = {}; random.seed(7)
for f in sorted(glob.glob(a + '/order-*.png')):
    n = os.path.basename(f); p = [('a', Image.open(f)), ('b', Image.open(os.path.join(b, n)))]; random.shuffle(p); w, h = p[0][1].size
    im = Image.new('RGB', (w * 2 + 16, h), (255, 255, 255)); im.paste(p[0][1], (0, 0)); im.paste(p[1][1], (w + 16, 0)); im.resize((1560, int(1560 * h / (w * 2 + 16)))).save(os.path.join(out, n)); K[n[6:8]] = [p[0][0], p[1][0]]
json.dump(K, open(key, 'w'))
