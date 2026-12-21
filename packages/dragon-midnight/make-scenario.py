#!/usr/bin/env python3
"""Draws the map of "The Dragon Comes at Midnight" and writes scenarios/dragon-midnight.json.
Run it after changing the village:  python3 packages/dragon-midnight/make-scenario.py
Coordinates are the game's: x from 20 (west, left) to -20 (east), z from -15 (north) to 15 (south).
The squares the code relies on (doors, windows, lanes) are PLACES in dragon-core.js: change both."""
import json, os
W, H = 41, 31
g = [['.'] * W for _ in range(H)]
def put(x, z, ch): g[z + 15][20 - x] = ch
def fill(x0, x1, z0, z1, ch):
    for x in range(min(x0, x1), max(x0, x1) + 1):
        for z in range(min(z0, z1), max(z0, z1) + 1): put(x, z, ch)
def room(x0, x1, z0, z1, floor):
    fill(x0, x1, z0, z1, '#'); fill(x0 + 1, x1 - 1, z0 + 1, z1 - 1, floor)
fill(-20, 20, -15, 15, ',')
fill(-2, 2, 6, 15, ':')                       # the south road, five squares wide
fill(-1, 1, -9, 5, ':'); fill(2, 8, 3, 4, ':'); fill(-2, -9, 4, 5, ':')
# the Patient Goose: the taproom, and the back room behind it
room(9, 18, -7, 7, '='); fill(10, 17, -3, -3, '#'); put(15, -3, '+'); put(9, 4, '+'); put(9, 5, '+')   # (a double door: players hung on the post of a single one for an hour; an open square beside it looked like a hole in the wall, 2026-12-20)
fill(9, 9, -1, 1, '=')                       # the Goose's big front window: three squares open over a low sill (he looks in here)
# Hodge's smithy (open to the green: he looks in there)
room(-17, -10, 0, 8, '^'); fill(-10, -10, 3, 5, '^')
# the watch house
room(7, 13, -14, -9, '='); put(7, -11, '+')
# the fence and the gate
for x in list(range(4, 21)) + list(range(-20, -3)): put(x, 10, 'f')
trees = [(19, 13), (15, 14), (13, 12), (10, 14), (-8, 13), (-12, 12), (-15, 14), (-19, 12), (19, -13), (17, -11), (-19, -13), (-16, -13), (-8, -14), (-19, -3), (19, 2), (19, -4), (-19, 6), (4, -14), (-11, -14), (-5, 14)]
for x, z in trees: put(x, z, '%')
O = lambda t, x, z, **k: {"type": t, "x": x, "z": z, **k}
objects = [
    O("fence", 9, 0, ry=1.5708), O("fence", 9, 1, ry=1.5708), O("fence", 9, -1, ry=1.5708),
    O("well", -6, 7), O("statue", 0, -12), O("bell_tower", -5, -12),
    O("table", 13, 1), O("bench", 13, 2), O("table", 13, 5), O("bench", 13, 4), O("campfire", 17, 2),
    O("barrel", 17, -2), O("barrel", 16, -2), O("bookcase", 11, -2),
    O("barrel", 17, -6), O("barrel", 16, -6), O("barrel", 17, -5), O("apple_barrel", 10, -6), O("shelf_fungus", 10, -4),
    O("anvil", -13, 4), O("workbench", -13, 7), O("weapon_stand", -16, 7), O("bucket", -11, 7),
    O("bed", 12, -13), O("table", 9, -13), O("chest", 12, -10),
    O("tent", -14, -8), O("cart", -10, -8), O("boulder", 4, 13), O("signpost", -4, 12), O("lantern", 5, 9), O("lantern", -3, 9),
    O("lantern", 7, 6), O("lantern", -8, 1), O("lantern", 5, -9), O("hay", -18, -9), O("flowers", 6, 8), O("flowers", -8, 9),
]
objects = [o for o in objects if o["type"] != "shelf_fungus"]
P = json.load(open(os.path.join(os.path.dirname(__file__), 'people.json')))
scn = {
    "v": 1, "title": "The Dragon Comes at Midnight", "subtitle": "Cold Supper, Thursday. Again.",
    "intro": "", "showIntro": False, "seed": 12, "size": [W, H], "lighting": "dim", "walls": "tabletop", "wallHeight": 2,
    "surroundings": "forest", "outside": "land", "view": "follow", "earshot": 7, "memory": False,
    "live": False, "clock": False, "mind": False, "needs": False, "gossip": False, "tempers": False, "remembers": False, "autoThink": False, "onlySpokenTo": True,
    "packages": ["dragon-midnight"], "legend": {}, "grid": [''.join(r) for r in g], "objects": objects,
    "player": {"name": "Porter", "gold": 0, "items": [], "model": "wanderer", "at": [12, 3], "facing": "e", "hp": 20},
    "allowed": ["say"], "agents": P,
    "flags": {"dawn": False},
    "goal": {"text": "Stop the village burning at midnight."},   # (no "win": the game has its own last page)
}
out = os.path.join(os.path.dirname(__file__), '../../scenarios/dragon-midnight.json')
json.dump(scn, open(out, 'w'), indent=1, ensure_ascii=False); print('wrote', os.path.normpath(out)); print('\n'.join(scn['grid']))
