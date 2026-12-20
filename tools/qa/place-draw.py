#!/usr/bin/env python3
"""place-draw.py dungeons.json out-dir            the three dungeons of place-lib.mjs, as a player sees them from above
place-draw.py dungeons.json out-dir results.json   and what was marked for each order, in white (for a judge who has not seen the reply)"""
import json, sys, os
from PIL import Image, ImageDraw, ImageFont
D = json.load(open(sys.argv[1])); out = sys.argv[2]; os.makedirs(out, exist_ok=True); S = 34
try: F = ImageFont.truetype('/usr/share/fonts/TTF/DejaVuSans-Bold.ttf', 12)
except OSError: F = ImageFont.load_default()
COL = {'X': (12, 12, 18), '#': (38, 36, 58), '$': (226, 170, 40), '.': (112, 128, 132), ',': (112, 128, 132), '*': (120, 92, 40)}
ROOM = {'lair': (150, 60, 60), 'hatchery': (190, 150, 60), 'treasury': (220, 200, 70), 'training': (190, 110, 60), 'library': (90, 110, 200), 'workshop': (130, 135, 145), 'prison': (90, 100, 120), 'torture': (150, 60, 110)}
def draw(d, plan=None, kinds=None):
    h, w = len(d['rows']), len(d['rows'][0]); im = Image.new('RGB', (w * S, h * S + 26)); g = ImageDraw.Draw(im)
    for r, row in enumerate(d['rows']):
        for c, ch in enumerate(row):
            col = COL.get(ch, (112, 128, 132)); g.rectangle([c * S, r * S, c * S + S - 2, r * S + S - 2], fill=col)
    for c, r, k in d['rooms']: g.rectangle([c * S, r * S, c * S + S - 2, r * S + S - 2], fill=ROOM[k])
    for c, r, k in d['marks']: g.rectangle([c * S + 5, r * S + 5, c * S + S - 7, r * S + S - 7], outline=(255, 120, 60) if k == 'dig' else ROOM[k], width=3)
    for n, c, r, col in d['labels']:
        x, y = (c + .5) * S, (r + .5) * S; b = g.textbbox((x, y), n, font=F, anchor='mm'); g.rectangle([b[0] - 3, b[1] - 2, b[2] + 3, b[3] + 2], fill=(0, 0, 0)); g.text((x, y), n, fill=tuple(col), font=F, anchor='mm')
    for c, r in plan or []: g.rectangle([c * S + 1, r * S + 1, c * S + S - 4, r * S + S - 4], outline=(255, 255, 255), width=4)
    g.text((8, h * S + 5), 'north is up, east is right.  dark: rock   gold: rock with gold   grey: open floor   orange squares: marked, not dug yet' + (f'   WHITE: marked now for this order ({kinds})' if plan is not None else ''), fill=(255, 255, 255), font=F)
    return im
for n, d in D.items(): draw(d).save(f'{out}/{n}.png')
if len(sys.argv) > 3:
    for i, o in enumerate(json.load(open(sys.argv[3]))):
        cells = [(c['c'], c['r']) for p in o['plans'] for c in p['cr']]; draw(D[o['d']], cells, ', '.join(p['name'] for p in o['plans']) or 'nothing').save(f'{out}/order-{i + 1:02d}.png')
