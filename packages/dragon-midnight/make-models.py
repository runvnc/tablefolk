"""Auntie (the siege engine) and the crate, built in code: packages/dragon-midnight/models/auntie.glb, crate.glb.
   blender -b --factory-startup -P packages/dragon-midnight/make-models.py
Our own work, with the repository's own wood texture. Squares are metres; Auntie faces +Z in the game."""
import bpy, math, os, random
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); TEX = os.path.join(HERE, '../../assets/textures/wood_planks.png'); random.seed(4)
def clear(): bpy.ops.wm.read_factory_settings(use_empty=True)
mats = {}
def mat(name, col, rough=.85, metal=0, tex=False):
    if name in mats: return mats[name]
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Base Color'].default_value = (*col, 1)
    if tex:
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); img = bpy.data.images.get('wood') or bpy.data.images.load(TEX); img.name = 'wood'
        if img.size[0] > 512: img.scale(512, 512)
        t.image = img; mix = m.node_tree.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs['Factor'].default_value = 1; mix.inputs['B'].default_value = (*col, 1)
        m.node_tree.links.new(t.outputs['Color'], mix.inputs['A']); m.node_tree.links.new(mix.outputs['Result'], b.inputs['Base Color'])
    mats[name] = m; return m
def finish(o, m, bevel=.012, smooth=False, scale=1.1):
    o.data.materials.clear(); o.data.materials.append(m); bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 2; b.limit_method = 'ANGLE'; bpy.ops.object.modifier_apply(modifier='b')
    # box projection along the longest side, so that the grain runs down the beam
    me = o.data; uv = me.uv_layers.active or me.uv_layers.new(); d = o.dimensions; long = max(range(3), key=lambda i: d[i]); off = random.random(); others = [i for i in range(3) if i != long]
    for p in me.polygons:
        n = p.normal; a = others[0] if abs(n[others[0]]) < abs(n[others[1]]) else others[1]
        for li in p.loop_indices: v = me.vertices[me.loops[li].vertex_index].co; uv.data[li].uv = (v[long] * scale + off, v[a] * scale + off * 3)
    for p in me.polygons: p.use_smooth = smooth
    o.select_set(False); return o
def box(w, d, h, at, m, rot=(0, 0, 0), bevel=.014): bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=rot); o = bpy.context.object; o.scale = (w, d, h); return finish(o, m, bevel)
def cyl(r, h, at, m, rot=(0, 0, 0), n=16, r2=None, bevel=.006): bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r if r2 is None else r2, depth=h, location=at, rotation=rot); return finish(bpy.context.object, m, bevel, True)
def tor(R, r, at, m, rot=(0, 0, 0), n=28): bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=n, minor_segments=6, location=at, rotation=rot); return finish(bpy.context.object, m, 0, True)
def tube(pts, r, m, taper=None, res=8):
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 2; s = c.splines.new('BEZIER'); s.bezier_points.add(len(pts) - 1)
    for i, p in enumerate(pts): q = s.bezier_points[i]; q.co = p; q.handle_left_type = q.handle_right_type = 'AUTO'; q.radius = taper[i] if taper else 1
    s.resolution_u = res; c.use_fill_caps = True; o = bpy.data.objects.new('tube', c); bpy.context.collection.objects.link(o); bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.convert(target='MESH'); return finish(bpy.context.object, m, 0, True)
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); o = bpy.context.object; o.name = name; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); o.select_set(False); return o
def export(name):
    bpy.ops.export_scene.gltf(filepath=os.path.join(HERE, 'models', name), export_format='GLB', export_yup=True, export_apply=True, export_image_format='JPEG', export_image_quality=82); print(name, sum(len(o.data.loop_triangles) or o.data.calc_loop_triangles() or len(o.data.loop_triangles) for o in bpy.data.objects if o.type == 'MESH'), 'triangles', os.path.getsize(os.path.join(HERE, 'models', name)) // 1024, 'KB')
R = math.pi / 2
# In Blender: x right, -y is the front (glTF +Z), z up.
def auntie():
    clear(); mats.clear(); oak = mat('oak', (.78, .56, .36), tex=True); dark = mat('dark', (.42, .28, .18), tex=True); pale = mat('pale', (1, .82, .56), tex=True); iron = mat('iron', (.11, .11, .125), .45, .8); rope = mat('rope', (.52, .4, .22)); red = mat('red', (.5, .055, .04), .7); cream = mat('cream', (.85, .76, .55), .7)
    B = []; A = []
    for x in (-.5, .5): B.append(box(.17, 2.7, .2, (x, 0, .62), oak))
    for y in (-1.15, -.35, .45, 1.15): B.append(box(1.2, .16, .16, (0, y, .62), dark))
    for i in range(6): B.append(box(.15, 1.5, .05, (-.4 + i * .16, .35, .745), pale if i == 3 else oak, (0, 0, random.uniform(-.012, .012))))     # the bed, with one new plank
    for y in (-.85, .85):
        B.append(cyl(.06, 1.75, (0, y, .44), iron, (0, R, 0)))
        for x in (-.76, .76):
            B += [tor(.4, .055, (x, y, .44), dark, (0, R, 0)), tor(.445, .022, (x, y, .44), iron, (0, R, 0)), cyl(.11, .2, (x, y, .44), dark, (0, R, 0)), cyl(.075, .24, (x, y, .44), iron, (0, R, 0))]
            for k in range(8): a = k * math.pi / 4; B.append(box(.055, .06, .34, (x, y + math.sin(a) * .2, .44 + math.cos(a) * .2), oak, (-a, 0, 0), .008))
    # the head: two uprights either side with a fat twist of rope in each, iron caps, a beam above and below
    for z in (1.02, 1.78): B.append(box(1.5, .22, .13, (0, -.62, z), oak))
    for s in (-1, 1):
        for x in (.28, .68): B.append(box(.1, .2, .66, (s * x, -.62, 1.4), dark))
        for k in range(5): B.append(cyl(.1 - abs(k - 2) * .004, .14, (s * .48, -.62, 1.14 + k * .13), rope, (0, 0, k * .5), 10))
        for z in (1.11, 1.69): B.append(cyl(.15, .05, (s * .48, -.62, z), iron))
        B.append(box(.12, .95, .12, (s * .42, -.1, .98), oak, (-.42, 0, 0)))
        # the bow arms, bent back
        A.append(tube([(s * .48, -.62, 1.4), (s * .95, -.6, 1.42), (s * 1.28, -.36, 1.44), (s * 1.42, -.2, 1.46)], .075, dark, [1.2, 1, .75, .5])); A.append(tor(.06, .018, (s * 1.36, -.27, 1.45), iron, (R, 0, .6), 12))
        A.append(tube([(s * 1.4, -.22, 1.46), (s * .7, .22, 1.475), (0, .62, 1.49)], .018, rope))
    # the stock: a long trough for the bolt, with a claw; and the windlass at the back
    B.append(box(.26, 2.5, .13, (0, .05, 1.36), pale, (.03, 0, 0)))
    for x in (-.11, .11): B.append(box(.045, 2.5, .07, (x, .05, 1.46), oak, (.03, 0, 0)))
    for y in (-1.0, -.3, .4, 1.0): B.append(box(.3, .06, .16, (0, y, 1.37 - y * .03), iron))
    B.append(box(.12, .2, .12, (0, .66, 1.5), iron)); B.append(box(.2, .2, .72, (0, 1.0, 1.0), oak)); B.append(cyl(.11, .86, (0, 1.22, 1.12), dark, (0, R, 0)))
    for k in range(4): B.append(tor(.115, .018, (-.1 + k * .06, 1.22, 1.12), rope, (0, R, 0), 16))
    for x in (-.5, .5): B.append(box(.1, .16, .56, (x, 1.2, .95), oak))
    for s in (-1, 1):
        for k in range(4): a = k * R + .4; B.append(cyl(.022, .36, (s * .6, 1.22 + math.sin(a) * .16, 1.12 + math.cos(a) * .16), dark, (-a, 0, 0), 8))
        B.append(cyl(.05, .12, (s * .6, 1.22, 1.12), iron, (0, R, 0)))
        B.append(tube([(s * .38, -1.3, .66), (s * .42, -1.7, .3), (s * .5, -2.3, .06), (s * .62, -2.9, .04), (s * .42, -3.25, .04)], .035, rope))                           # the ropes she is pulled by
        B.append(tor(.07, .02, (s * .38, -1.34, .66), iron, (0, R, 0), 12))
    # her name, on a board across the front, and a flower somebody's aunt painted
    B.append(box(1.26, .05, .3, (0, -.765, 1.02), pale, (0, 0, .0)))
    bpy.ops.object.text_add(location=(-.5, -.795, .93), rotation=(R, 0, 0)); t = bpy.context.object; t.data.body = 'AUNTIE'; t.data.size = .27; t.data.extrude = .004; t.data.space_character = 1.04; bpy.ops.object.convert(target='MESH'); B.append(finish(bpy.context.object, red, 0))
    for k in range(6): a = k * math.pi / 3; B.append(cyl(.03, .012, (.53 + math.sin(a) * .04, -.796, 1.03 + math.cos(a) * .04), red, (R, 0, 0), 10, bevel=0))
    B.append(cyl(.022, .016, (.53, -.8, 1.03), cream, (R, 0, 0), 10, bevel=0))
    join(B, 'Auntie'); join(A, 'AuntieBow'); export('auntie.glb')
def crate():
    clear(); mats.clear(); oak = mat('oak', (.82, .6, .36), tex=True); dark = mat('dark', (.5, .33, .2), tex=True); ink = mat('ink', (.05, .035, .03)); iron = mat('iron', (.11, .11, .125), .45, .8); straw = mat('straw', (.62, .45, .16)); C = []
    for s in (-1, 1):
        for k in range(3): C += [box(.6, .03, .165, (0, s * .285, .09 + k * .18), oak, bevel=.008), box(.03, .54, .165, (s * .285, 0, .09 + k * .18), oak, bevel=.008)]
        for x in (-1, 1): C.append(box(.06, .05, .55, (x * .27, s * .3, .275), dark, bevel=.008))
        for x in (-.27, .27):
            for z in (.09, .27, .45): C.append(cyl(.01, .02, (x, s * .327, z), iron, (R, 0, 0), 8, bevel=0))
        bpy.ops.object.text_add(location=(-.225 * -s, s * .302, .22), rotation=(R, 0, 0 if s < 0 else math.pi)); t = bpy.context.object; t.data.body = 'CHEESE'; t.data.size = .125; t.data.extrude = .002; bpy.ops.object.convert(target='MESH'); t = bpy.context.object; t.location.x = s * .225 if s > 0 else -.225; C.append(finish(t, ink, 0))
    C.append(box(.56, .56, .03, (0, 0, .015), dark, bevel=0))
    for k in range(60): a = random.uniform(0, 6.28); r = random.uniform(0, .2); C.append(cyl(.006, random.uniform(.16, .3), (math.cos(a) * r, math.sin(a) * r, random.uniform(.2, .44)), straw, (R + random.uniform(-.5, .5), 0, random.uniform(0, 6.28)), 5, bevel=0))
    C.append(cyl(.25, .3, (0, 0, .17), straw, n=14)); join(C, 'Crate'); L = [box(.14, .62, .03, (-.23 + k * .153, 0, 0), oak, (0, 0, random.uniform(-.02, .02)), .008) for k in range(4)] + [box(.6, .06, .03, (0, y, .03), dark, bevel=.008) for y in (-.2, .2)]; join(L, 'Lid'); export('crate.glb')
auntie(); crate()
