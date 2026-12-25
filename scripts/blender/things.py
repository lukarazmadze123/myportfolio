"""
Renders the things the bust is made of, each as a cut-out on a transparent ground, into assets-src/things/.
They are a web developer's and designer's things: keycaps, a mouse, lenses, cables, a browser window,
chips. All of them are modelled here from nothing, so none of them needs a credit.

    blender --background --factory-startup --python scripts/blender/things.py -- assets-src/things [names...]

Afterwards: node scripts/build-things.mjs
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT = os.path.abspath(ARGS[0])
ONLY = set(ARGS[1:])
RES = 640

# ---------------------------------------------------------------------------- scene


def lin(hex_):
    def f(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    h = hex_.lstrip('#')
    return tuple(f(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
prefs = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA'):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        break
    except Exception:
        pass
for device in prefs.devices:
    device.use = device.type != 'CPU'
scene.render.engine = 'CYCLES'
scene.cycles.device = 'GPU'
scene.cycles.samples = 160
scene.cycles.adaptive_threshold = 0.008
scene.cycles.use_denoising = True
try:
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception:
    pass
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'Standard'

world = bpy.data.worlds.new('sky')
scene.world = world
world.use_nodes = True
background = world.node_tree.nodes['Background']
background.inputs[0].default_value = (0.78, 0.80, 0.84, 1)
background.inputs[1].default_value = 0.42

FONT = bpy.data.fonts.load('C:/Windows/Fonts/consolab.ttf')
STAGE = set()


def link(ob):
    scene.collection.objects.link(ob)
    return ob


def stage():
    """A sun from the upper left, as on the wall behind him, a weak one from the right and two soft boxes for highlights."""
    def sun(name, direction, energy, angle, color):
        data = bpy.data.lights.new(name, 'SUN')
        data.energy, data.angle, data.color = energy, angle, color
        ob = link(bpy.data.objects.new(name, data))
        ob.rotation_euler = Vector(direction).normalized().to_track_quat('Z', 'Y').to_euler()
        STAGE.add(ob.name)

    sun('key', (-0.62, 0.55, 0.56), 2.3, 0.3, (1.0, 0.96, 0.9))
    sun('fill', (0.8, -0.1, 0.4), 0.45, 0.6, (0.88, 0.92, 1.0))
    sun('rim', (0.5, 0.7, -0.35), 1.4, 0.2, (1.0, 0.93, 0.86))
    for name, at, size, strength in (('box-left', (-3.2, 2.4, 2.6), 2.2, 1.6), ('box-right', (3.4, 0.4, 1.8), 1.0, 1.0)):
        ob = box(size, size * 1.4, 0.02, mat=glow(name, '#ffffff', strength), name=name)
        ob.location = at
        ob.rotation_euler = Vector(at).normalized().to_track_quat('Z', 'Y').to_euler()
        ob.visible_camera = False
        # It would stand in the way of the sun.
        ob.visible_shadow = False
        STAGE.add(ob.name)


# ---------------------------------------------------------------------------- materials

MATS = {}


def mat(name, color, rough=0.45, metal=0.0, coat=0.0, emit=0.0, spec=0.5):
    key = (name, color, rough, metal, coat, emit, spec)
    if key not in MATS:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*lin(color), 1)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Metallic'].default_value = metal
        b.inputs['Coat Weight'].default_value = coat
        b.inputs['Coat Roughness'].default_value = 0.08
        b.inputs['Specular IOR Level'].default_value = spec
        if emit:
            b.inputs['Emission Color'].default_value = (*lin(color), 1)
            b.inputs['Emission Strength'].default_value = emit
        MATS[key] = m
    return MATS[key]


def glow(name, color, strength):
    return mat(name, color, rough=1, emit=strength)


CHALK = lambda: mat('chalk', '#e9ebe3', 0.55)
CAP = lambda: mat('cap', '#e6e7df', 0.5)
INK = lambda: mat('ink', '#1f2527', 0.5)
GRAPHITE = lambda: mat('graphite', '#2b3033', 0.34)
RUBBER = lambda: mat('rubber', '#1b1e20', 0.72)
BRICK = lambda: mat('brick', '#b8412a', 0.42)
BRICK_GLOSS = lambda: mat('brick-gloss', '#b8412a', 0.16, coat=0.6)
PINE = lambda: mat('pine', '#1d3429', 0.45)
STONE = lambda: mat('stone', '#8f9c95', 0.5)
OCHRE = lambda: mat('ochre', '#cf9535', 0.45)
MINT = lambda: mat('mint', '#8fbfa8', 0.5)
ALU = lambda: mat('alu', '#c9cccb', 0.33, 1.0)
ALU_DARK = lambda: mat('alu-dark', '#5c6165', 0.3, 1.0)
CHROME = lambda: mat('chrome', '#e4e6e8', 0.14, 1.0)
GOLD = lambda: mat('gold', '#d6ab55', 0.28, 1.0)
PCB = lambda: mat('pcb', '#1d5b43', 0.42, coat=0.3)
PAPER = lambda: mat('paper', '#eeeee8', 0.85)
SCREEN = lambda: mat('screen', '#14211d', 0.2, coat=0.3)

# ---------------------------------------------------------------------------- shapes


def finish(ob, material, bevel=0.0, segments=4, smooth=True):
    if material:
        ob.data.materials.append(material)
    if smooth and hasattr(ob.data, 'polygons'):
        for p in ob.data.polygons:
            p.use_smooth = True
    if bevel:
        m = ob.modifiers.new('bevel', 'BEVEL')
        m.width, m.segments, m.limit_method, m.use_clamp_overlap = bevel, segments, 'ANGLE', True
    if smooth and hasattr(ob.data, 'polygons'):
        w = ob.modifiers.new('normals', 'WEIGHTED_NORMAL')
        w.keep_sharp = True
    return ob


def from_bm(bm, name):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def box(w, h, d, at=(0, 0, 0), mat=None, bevel=0.0, turn=(0, 0, 0), name='box'):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    ob = from_bm(bm, name)
    ob.location, ob.rotation_euler = at, turn
    return finish(ob, mat, bevel)


def poly(points, depth, at=(0, 0, 0), mat=None, bevel=0.0, turn=(0, 0, 0)):
    """A flat shape in the x-y plane, `depth` thick towards the visitor."""
    bm = bmesh.new()
    verts = [bm.verts.new((x, y, -depth / 2)) for x, y in points]
    face = bm.faces.new(verts)
    out = bmesh.ops.extrude_face_region(bm, geom=[face])
    bmesh.ops.translate(bm, vec=(0, 0, depth), verts=[v for v in out['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = from_bm(bm, 'poly')
    ob.location, ob.rotation_euler = at, turn
    return finish(ob, mat, bevel)


def rounded(w, h, r, steps=10):
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for i in range(steps + 1):
            a = math.radians(a0 + 90 * i / steps)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def panel(w, h, r, depth, at=(0, 0, 0), mat=None, bevel=0.008, turn=(0, 0, 0)):
    return poly(rounded(w, h, min(r, w / 2 - 1e-3, h / 2 - 1e-3)), depth, at, mat, bevel, turn)


def cyl(r, depth, at=(0, 0, 0), mat=None, r2=None, seg=96, bevel=0.0, turn=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    ob = from_bm(bm, 'cyl')
    ob.location, ob.rotation_euler = at, turn
    return finish(ob, mat, bevel)


def sphere(r, at=(0, 0, 0), mat=None, scale=(1, 1, 1), turn=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=40, radius=r)
    bmesh.ops.scale(bm, vec=scale, verts=bm.verts)
    ob = from_bm(bm, 'sphere')
    ob.location, ob.rotation_euler = at, turn
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.materials.append(mat)
    return ob


def torus(major, minor, at=(0, 0, 0), mat=None, turn=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=144, minor_segments=24, location=at, rotation=turn)
    ob = bpy.context.object
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.materials.append(mat)
    return ob


def smooth_path(points, per=16, closed=False):
    """Catmull-Rom through the given points."""
    p = [Vector(q) for q in points]
    out = []
    n = len(p)
    for i in range(n if closed else n - 1):
        a, b = p[i], p[(i + 1) % n]
        a0 = p[(i - 1) % n] if closed or i > 0 else a * 2 - b
        b1 = p[(i + 2) % n] if closed or i + 2 < n else b * 2 - a
        for s in range(per):
            t = s / per
            out.append(0.5 * ((2 * a) + (-a0 + b) * t + (2 * a0 - 5 * a + 4 * b - b1) * t * t + (-a0 + 3 * a - 3 * b + b1) * t ** 3))
    if not closed:
        out.append(p[-1])
    return out


def tube(points, radius, mat, closed=False, caps=True):
    cu = bpy.data.curves.new('tube', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = radius, 10, True
    spline = cu.splines.new('POLY')
    spline.points.add(len(points) - 1)
    for i, q in enumerate(points):
        spline.points[i].co = (*q, 1)
    spline.use_cyclic_u = closed
    spline.use_smooth = True
    cu.materials.append(mat)
    ob = link(bpy.data.objects.new('tube', cu))
    if caps and not closed:
        for q in (points[0], points[-1]):
            sphere(radius * 0.999, q, mat)
    return ob


def text(body, size, at, mat, align='CENTER', depth=0.006, turn=(0, 0, 0)):
    cu = bpy.data.curves.new('text', 'FONT')
    cu.body, cu.size, cu.font = body, size, FONT
    cu.align_x, cu.align_y = align, 'CENTER'
    cu.extrude = depth
    cu.materials.append(mat)
    ob = link(bpy.data.objects.new('text', cu))
    ob.location, ob.rotation_euler = at, turn
    return ob


# ---------------------------------------------------------------------------- things
# Each is built around the origin, about one unit large, facing the visitor (+z), with y up.
# It returns how it is tipped towards the visitor: about x (negative shows its lower side) and about y.


def keycap(legend, cap, ink, w=1.0, h=1.0, size=0.34, sub=None):
    bm = bmesh.new()
    low = [(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)]
    tw, th, up = w - 0.2, h - 0.2, 0.025
    high = [(-tw / 2, -th / 2 + up, 0.4), (tw / 2, -th / 2 + up, 0.4), (tw / 2, th / 2 + up, 0.4), (-tw / 2, th / 2 + up, 0.4)]
    a = [bm.verts.new(v) for v in low]
    b = [bm.verts.new(v) for v in high]
    bm.faces.new(b)
    bm.faces.new(a[::-1])
    for i in range(4):
        bm.faces.new((a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    finish(from_bm(bm, 'cap'), cap, bevel=0.085, segments=6)
    if sub:
        text(legend, size, (0, up + 0.1, 0.406), ink)
        text(sub, size * 0.52, (0, up - 0.2, 0.406), ink)
    else:
        text(legend, size, (0, up, 0.406), ink)
    return (-24, 13)


def key_enter():
    keycap('', BRICK(), CAP(), w=2.0, h=1.0)
    ink = CAP()
    text('return', 0.3, (-0.24, 0.02, 0.406), ink)
    tube([(0.62, 0.17, 0.41), (0.62, -0.06, 0.41), (0.34, -0.06, 0.41)], 0.028, ink)
    poly([(-0.09, 0), (0.05, 0.09), (0.05, -0.09)], 0.02, (0.33, -0.06, 0.41), ink)
    return (-24, 10)


def lens():
    cyl(0.5, 0.34, (0, 0, 0), GRAPHITE(), bevel=0.025)
    for i in range(96):
        a = 2 * math.pi * i / 96
        box(0.016, 0.05, 0.13, (0.503 * math.cos(a), 0.503 * math.sin(a), 0.02), RUBBER(), bevel=0.004, turn=(0, 0, a + math.pi / 2))
    torus(0.445, 0.038, (0, 0, 0.17), ALU())
    cyl(0.41, 0.06, (0, 0, 0.16), RUBBER(), bevel=0.01)
    torus(0.335, 0.016, (0, 0, 0.2), GRAPHITE())
    torus(0.305, 0.009, (0, 0, 0.205), BRICK_GLOSS())
    sphere(0.29, (0, 0, 0.11), mat('glass', '#10182b', 0.02, 0.35, 1.0), scale=(1, 1, 0.5))
    sphere(0.09, (0, 0, 0.18), mat('iris', '#050608', 0.05, 0.0, 1.0), scale=(1, 1, 0.45))
    for r, at, c in ((0.045, (-0.11, 0.12, 0.245), '#cfe4ff'), (0.02, (0.1, -0.09, 0.248), '#e8a5d6')):
        sphere(r, at, glow('glint' + c, c, 1.6), scale=(1, 0.7, 0.2))
    for k in range(26):
        a = math.radians(222 + k * 3.7)
        text('PRIME LENS 1.4/50'[k] if k < 17 else ' ', 0.06, (0.375 * math.cos(a), 0.375 * math.sin(a), 0.193), STONE(), turn=(0, 0, a + math.pi / 2))
    return (-14, 16)


def brace():
    pts = [(-0.92, -0.17, 0), (-0.84, -0.02, 0), (-0.62, 0.03, 0), (-0.3, 0.02, 0), (-0.1, 0.07, 0), (0, 0.22, 0),
           (0.1, 0.07, 0), (0.3, 0.02, 0), (0.62, 0.03, 0), (0.84, -0.02, 0), (0.92, -0.17, 0)]
    tube(smooth_path(pts, 14), 0.075, mat('brow', '#242a2c', 0.24, coat=0.5))
    return (-10, 10)


def mouse():
    body = sphere(0.5, (0, 0, 0), GRAPHITE(), scale=(0.66, 1.04, 0.42))
    for v in body.data.vertices:
        if v.co.z < -0.06:
            v.co.z = -0.06 + (v.co.z + 0.06) * 0.15
        v.co.x *= 1 - 0.12 * max(0.0, v.co.y) ** 1.5
    seam = [(0, 0.515, -0.02), (0, 0.42, 0.13), (0, 0.27, 0.19), (0, 0.1, 0.212)]
    tube(smooth_path(seam, 10), 0.006, RUBBER(), caps=False)
    side = [(-0.3, 0.12, 0.09), (-0.18, 0.08, 0.175), (0, 0.065, 0.213), (0.18, 0.08, 0.175), (0.3, 0.12, 0.09)]
    tube(smooth_path(side, 10), 0.006, RUBBER(), caps=False)
    box(0.09, 0.2, 0.05, (0, 0.3, 0.165), RUBBER(), bevel=0.03)
    cyl(0.085, 0.065, (0, 0.3, 0.155), BRICK(), turn=(0, math.pi / 2, 0), bevel=0.015)
    for i in range(18):
        a = 2 * math.pi * i / 18
        box(0.07, 0.006, 0.006, (0, 0.3 + 0.086 * math.cos(a), 0.155 + 0.086 * math.sin(a)), RUBBER(), turn=(a, 0, 0))
    return (-18, 16)


def browser():
    panel(1.6, 1.12, 0.09, 0.08, mat=CAP(), bevel=0.02)
    panel(1.56, 0.19, 0.05, 0.012, (0, 0.445, 0.045), mat('bar', '#d3d6cd', 0.5))
    for i, m in enumerate((BRICK(), OCHRE(), mat('dot-g', '#4f8a6d', 0.4))):
        sphere(0.033, (-0.7 + i * 0.095, 0.445, 0.055), m, scale=(1, 1, 0.6))
    panel(0.9, 0.11, 0.055, 0.012, (0.16, 0.445, 0.055), mat('field', '#f7f8f4', 0.6))
    text('localhost:3000', 0.075, (0.16, 0.445, 0.065), INK(), depth=0.002)
    panel(1.44, 0.4, 0.04, 0.012, (0, 0.11, 0.045), PINE())
    panel(0.66, 0.07, 0.035, 0.012, (-0.3, 0.17, 0.056), CHALK())
    panel(0.46, 0.04, 0.02, 0.012, (-0.4, 0.075, 0.056), STONE())
    panel(0.22, 0.075, 0.035, 0.012, (-0.52, -0.02, 0.056), BRICK())
    sphere(0.12, (0.44, 0.1, 0.05), OCHRE(), scale=(1, 1, 0.2))
    for i in range(3):
        x = -0.5 + i * 0.5
        panel(0.44, 0.34, 0.035, 0.012, (x, -0.32, 0.045), mat('card', '#d9dcd3', 0.6))
        panel(0.36, 0.14, 0.02, 0.012, (x, -0.25, 0.056), (STONE(), mat('card2', '#5f8573', 0.5), OCHRE())[i])
        panel(0.3, 0.032, 0.016, 0.012, (x - 0.03, -0.37, 0.056), INK())
        panel(0.22, 0.026, 0.013, 0.012, (x - 0.07, -0.43, 0.056), STONE())
    return (-12, 18)


def terminal():
    # Matte, or the soft box would show in it and grey it out.
    panel(1.6, 1.08, 0.09, 0.09, mat=mat('term', '#111c18', 0.7, spec=0.12), bevel=0.02)
    for i, m in enumerate((BRICK(), OCHRE(), mat('dot-g', '#4f8a6d', 0.4))):
        sphere(0.035, (-0.66 + i * 0.1, 0.41, 0.05), m, scale=(1, 1, 0.6))
    lines = [('$ git push', '#e9ebe3'), ('$ npm run build', '#e9ebe3'), ('compiled, 0 errors', '#8fbfa8'), ('ready on :3000', '#e2a98f'), ('$', '#e9ebe3')]
    for i, (s, c) in enumerate(lines):
        text(s, 0.13, (-0.66, 0.23 - i * 0.16, 0.05), mat('line' + c, c, 0.6, emit=0.35), align='LEFT')
    box(0.075, 0.125, 0.012, (-0.52, 0.23 - 4 * 0.16, 0.05), BRICK())
    return (-12, -18)


def laptop():
    deck = ALU_DARK()
    panel(1.62, 1.06, 0.06, 0.07, (0, 0.555, -0.03), mat('lid', '#3a3f43', 0.3, 0.9), bevel=0.015)
    panel(1.5, 0.94, 0.03, 0.01, (0, 0.555, 0.008), SCREEN())
    code = [(0, 0.3, '#e2a98f'), (0.08, 0.52, '#8fbfa8'), (0.16, 0.36, '#e9ebe3'), (0.16, 0.62, '#cf9535'), (0.24, 0.3, '#e9ebe3'),
            (0.16, 0.44, '#8f9c95'), (0.08, 0.18, '#e2a98f'), (0, 0.12, '#e9ebe3')]
    for i, (indent, length, c) in enumerate(code):
        y = 0.92 - i * 0.098
        panel(0.05, 0.028, 0.014, 0.008, (-0.66, y, 0.016), mat('num', '#4d5c55', 0.6, emit=0.4), bevel=0)
        panel(length, 0.038, 0.019, 0.008, (-0.56 + indent + length / 2, y, 0.016), mat('code' + c, c, 0.5, emit=0.55), bevel=0)
    panel(0.3, 0.8, 0.03, 0.006, (0.55, 0.555, 0.014), mat('side', '#1d2f29', 0.3), bevel=0)
    for i in range(6):
        panel(0.2, 0.026, 0.013, 0.008, (0.55, 0.86 - i * 0.09, 0.02), mat('side-line', '#6f857a', 0.6, emit=0.3), bevel=0)
    box(1.66, 0.07, 1.06, (0, -0.02, 0.5), deck, bevel=0.028)
    for row in range(5):
        count = 12 - (row == 4) * 5
        for i in range(count):
            w = 1.34 / count - 0.02
            box(w, 0.02, 0.095, (-0.67 + (i + 0.5) * 1.34 / count, 0.022, 0.14 + row * 0.115), RUBBER(), bevel=0.008)
    box(0.56, 0.008, 0.26, (0, 0.018, 0.85), ALU(), bevel=0.004)
    return (24, 20)


def phone():
    panel(0.6, 1.22, 0.11, 0.09, mat=mat('phone', '#30353a', 0.22, 0.85), bevel=0.028)
    panel(0.54, 1.16, 0.085, 0.01, (0, 0, 0.048), CAP())
    panel(0.18, 0.052, 0.026, 0.01, (0, 0.53, 0.057), mat('island', '#08090a', 0.2))
    panel(0.46, 0.36, 0.035, 0.008, (0, 0.23, 0.057), PINE())
    sphere(0.075, (0.08, 0.27, 0.06), OCHRE(), scale=(1, 1, 0.2))
    poly([(-0.23, -0.1), (-0.08, 0.07), (0.02, -0.02), (0.09, 0.03), (0.23, -0.1)], 0.01, (0, 0.15, 0.066), mat('hill', '#8fbfa8', 0.6))
    panel(0.34, 0.046, 0.023, 0.008, (-0.06, -0.03, 0.057), INK())
    for i in range(3):
        panel(0.46 - i * 0.07, 0.026, 0.013, 0.008, (-0.035 * i, -0.11 - i * 0.06, 0.057), STONE())
    panel(0.46, 0.11, 0.055, 0.008, (0, -0.34, 0.057), BRICK())
    panel(0.18, 0.02, 0.01, 0.008, (0, -0.53, 0.057), INK())
    box(0.02, 0.18, 0.04, (0.31, 0.22, 0), ALU(), bevel=0.008)
    return (-14, 24)


def chip():
    panel(1.0, 1.0, 0.05, 0.07, mat=PCB(), bevel=0.012)
    panel(0.68, 0.68, 0.08, 0.09, (0, 0, 0.07), mat('spreader', '#c3c7c6', 0.38, 1.0), bevel=0.02)
    text('LR-399', 0.11, (0, 0.06, 0.117), mat('etch', '#4a4f52', 0.6, 0.6), depth=0.002)
    text('TBILISI', 0.075, (0, -0.1, 0.117), mat('etch', '#4a4f52', 0.6, 0.6), depth=0.002)
    poly([(0, 0), (0.1, 0), (0, 0.1)], 0.01, (-0.47, -0.47, 0.04), GOLD())
    for side in range(4):
        for i in range(17):
            u = -0.4 + i * 0.05
            x, y = ((u, 0.465), (u, -0.465), (0.465, u), (-0.465, u))[side]
            box(0.026 if side < 2 else 0.055, 0.055 if side < 2 else 0.026, 0.012, (x, y, 0.04), GOLD(), bevel=0.004)
    for x, y in ((-0.4, 0.38), (0.4, 0.38), (0.4, -0.38)):
        box(0.05, 0.028, 0.025, (x, y, 0.047), mat('smd', '#6d5640', 0.5), bevel=0.006)
    return (-26, 20)


def ram():
    poly([(-1.25, -0.27), (-0.12, -0.27), (-0.12, -0.2), (-0.06, -0.2), (-0.06, -0.27), (1.25, -0.27), (1.25, 0.3), (-1.25, 0.3)], 0.06, mat=PCB(), bevel=0.012)
    for i in range(8):
        x = -1.03 + i * 0.294
        box(0.235, 0.3, 0.07, (x, 0.07, 0.055), mat('die', '#141618', 0.3, coat=0.2), bevel=0.012)
        text('8G·D5', 0.052, (x, 0.07, 0.092), mat('mark', '#6a7072', 0.7), depth=0.001)
        for k in range(3):
            box(0.035, 0.018, 0.02, (x - 0.07 + k * 0.07, -0.12, 0.038), mat('smd', '#6d5640', 0.5), bevel=0.004)
    for i in range(56):
        x = -1.2 + i * 0.0437
        if -0.15 < x < -0.02:
            continue
        box(0.024, 0.075, 0.012, (x, -0.228, 0.034), GOLD(), bevel=0.003)
    return (-16, 14)


def plane():
    verts = [(0.95, 0.2, 0.02), (-0.75, 0.55, 0.16), (-0.62, 0.06, -0.03), (-0.75, -0.3, 0.34), (-0.52, -0.22, -0.28)]
    bm = bmesh.new()
    v = [bm.verts.new(p) for p in verts]
    for f in ((0, 1, 2), (0, 2, 3), (0, 4, 2)):
        bm.faces.new([v[i] for i in f])
    ob = from_bm(bm, 'plane')
    ob.data.materials.append(PAPER())
    s = ob.modifiers.new('thick', 'SOLIDIFY')
    s.thickness, s.offset = 0.014, 0
    tube([(0.95, 0.2, 0.02), (-0.62, 0.06, -0.02)], 0.006, mat('fold', '#b9bdb4', 0.8), caps=False)
    return (-20, -12)


def cursor():
    shape = [(0, 0.72), (0, -0.6), (0.29, -0.33), (0.5, -0.76), (0.74, -0.65), (0.53, -0.23), (0.93, -0.22)]

    def grow(points, by):
        out = []
        n = len(points)
        for i, p in enumerate(points):
            a, b, c = Vector(points[i - 1]), Vector(p), Vector(points[(i + 1) % n])
            e1, e2 = (b - a).normalized(), (c - b).normalized()
            n1, n2 = Vector((e1.y, -e1.x)), Vector((e2.y, -e2.x))
            m = (n1 + n2).normalized()
            out.append(tuple(b + m * by / max(0.35, m.dot(n1))))
        return out

    # Counter-clockwise, so that the outline grows outwards.
    pts = shape[::-1]
    area = sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(len(pts)))
    if area < 0:
        pts = pts[::-1]
    poly(grow(pts, 0.085), 0.14, (0, 0, -0.03), INK(), bevel=0.05)
    poly(pts, 0.16, (0, 0, 0.0), mat('arrow', '#f2f3ee', 0.28, coat=0.5), bevel=0.045)
    return (-20, 20)


def pin():
    pts = []
    for i in range(41):
        a = math.radians(-38 + 256 * i / 40)
        pts.append((0.46 * math.cos(a), 0.2 + 0.46 * math.sin(a)))
    pts += [(-0.19, -0.42), (0, -0.74), (0.19, -0.42)]
    poly(pts, 0.22, mat=BRICK_GLOSS(), bevel=0.085)
    torus(0.19, 0.035, (0, 0.2, 0.115), mat('ring', '#8c2f1e', 0.3))
    cyl(0.175, 0.06, (0, 0.2, 0.11), CHALK(), bevel=0.02)
    return (-14, 24)


def swatches():
    colors = [BRICK(), OCHRE(), mat('sw-green', '#47705f', 0.45), mat('sw-mint', '#9cc4ae', 0.45), mat('sw-blue', '#3c5a7a', 0.45), CHALK()]
    pivot = Vector((0, -0.62, 0))
    for i, m in enumerate(colors):
        a = math.radians(52 - i * 21)
        d = Vector((-math.sin(a), math.cos(a), 0))
        at = pivot + d * 0.6
        panel(0.34, 1.35, 0.055, 0.045, (at.x, at.y, i * 0.047), m, bevel=0.012, turn=(0, 0, a))
        tip = pivot + d * 1.08
        text(('B12', 'O40', 'G55', 'M30', 'U70', 'C05')[i], 0.075, (tip.x, tip.y, i * 0.047 + 0.025), INK() if i in (3, 5) else CHALK(), turn=(0, 0, a), depth=0.001)
    cyl(0.075, 0.42, (0, -0.62, 0.14), CHROME(), bevel=0.02)
    cyl(0.035, 0.02, (0, -0.62, 0.36), ALU_DARK())
    return (-20, 12)


def pennib():
    steel = mat('steel', '#d5d8da', 0.24, 1.0)
    poly([(0, 0.78), (0.17, 0.45), (0.38, 0.02), (0.22, -0.4), (-0.22, -0.4), (-0.38, 0.02), (-0.17, 0.45)], 0.11, mat=steel, bevel=0.03)
    tube([(0, 0.76, 0.062), (0, 0.04, 0.062)], 0.011, INK(), caps=False)
    cyl(0.095, 0.03, (0, -0.03, 0.052), INK(), bevel=0.008)
    panel(0.56, 0.2, 0.04, 0.17, (0, -0.51, 0), BRICK(), bevel=0.03)
    panel(0.46, 0.26, 0.05, 0.13, (0, -0.73, 0), GRAPHITE(), bevel=0.03)
    return (-16, 22)


def bezier():
    a, b = (-0.72, -0.5, 0), (0.72, 0.5, 0)
    c1, c2 = (0.2, -0.56, 0), (-0.2, 0.56, 0)
    pts = []
    for i in range(65):
        t = i / 64
        u = 1 - t
        pts.append(tuple(u ** 3 * a[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t ** 3 * b[k] for k in range(3)))
    tube(pts, 0.052, mat('curve', '#242a2c', 0.24, coat=0.5))
    blue = BRICK_GLOSS()
    for p, c in ((a, c1), (b, c2)):
        tube([(p[0], p[1], 0.03), (c[0], c[1], 0.03)], 0.014, CHROME(), caps=False)
        sphere(0.075, (c[0], c[1], 0.03), blue)
        box(0.2, 0.2, 0.14, (p[0], p[1], 0.05), blue, bevel=0.025)
        box(0.12, 0.12, 0.03, (p[0], p[1], 0.125), CHALK(), bevel=0.01)
    return (-18, 16)


def server():
    box(2.2, 0.46, 0.7, (0, 0, -0.3), mat('case', '#3b4044', 0.34, 0.9), bevel=0.03)
    panel(2.14, 0.42, 0.03, 0.03, (0, 0, 0.065), GRAPHITE(), bevel=0.008)
    for i in range(4):
        x = -0.7 + i * 0.36
        panel(0.32, 0.3, 0.025, 0.03, (x, 0, 0.09), mat('tray', '#4a5055', 0.3, 0.8), bevel=0.008)
        for k in range(5):
            box(0.2, 0.016, 0.01, (x - 0.03, -0.1 + k * 0.05, 0.108), RUBBER())
        sphere(0.018, (x + 0.11, 0.09, 0.11), glow('led-g', '#57e6a0', 2.2))
    for k in range(9):
        box(0.018, 0.26, 0.01, (0.66 + k * 0.038, 0, 0.082), RUBBER())
    sphere(0.028, (-0.97, 0.08, 0.085), glow('led-r', '#ff6a45', 2.0))
    sphere(0.028, (-0.97, -0.03, 0.085), glow('led-g', '#57e6a0', 2.2))
    for x in (-1.13, 1.13):
        box(0.09, 0.42, 0.05, (x, 0, 0.07), ALU(), bevel=0.012)
        for y in (-0.13, 0.13):
            cyl(0.022, 0.02, (x, y, 0.1), ALU_DARK())
    return (-20, 20)


def headphones():
    band = [(-0.62, -0.18, 0), (-0.66, 0.25, 0), (-0.45, 0.62, 0), (0, 0.78, 0), (0.45, 0.62, 0), (0.66, 0.25, 0), (0.62, -0.18, 0)]
    tube(smooth_path(band, 14), 0.07, GRAPHITE())
    top = [(-0.4, 0.59, 0), (-0.2, 0.7, 0), (0, 0.735, 0), (0.2, 0.7, 0), (0.4, 0.59, 0)]
    tube(smooth_path(top, 14), 0.085, RUBBER())
    for s in (-1, 1):
        tube([(s * 0.62, -0.1, 0), (s * 0.64, -0.34, 0)], 0.035, ALU())
        cyl(0.3, 0.2, (s * 0.66, -0.4, 0), GRAPHITE(), bevel=0.07, turn=(0, math.radians(90 - s * 6), 0))
        cyl(0.21, 0.04, (s * 0.775, -0.4, 0), BRICK(), bevel=0.012, turn=(0, math.pi / 2, 0))
        torus(0.21, 0.09, (s * 0.54, -0.4, 0), mat('cushion', '#24282a', 0.62), turn=(0, math.radians(90 - s * 6), 0))
    return (-6, 30)


def coil(body, plug):
    """A coiled cable that hangs like a lock of hair, with a plug at its end."""
    spine = smooth_path([(0.0, 0.95, 0), (-0.08, 0.6, 0.05), (0.08, 0.1, 0), (-0.04, -0.45, 0.04), (0.02, -0.72, 0)], 40)
    turns, r = 13, 0.17
    pts = []
    n = 900
    for i in range(n + 1):
        t = i / n
        s = t * (len(spine) - 1)
        k = min(int(s), len(spine) - 2)
        p = spine[k].lerp(spine[k + 1], s - k)
        a = 2 * math.pi * turns * t
        grow_ = min(1.0, t * 9, (1 - t) * 9)
        pts.append((p.x + r * grow_ * math.cos(a), p.y + r * grow_ * 0.35 * math.sin(a), p.z + r * grow_ * math.sin(a)))
    tube(pts, 0.048, body)
    end = spine[-1]
    panel(0.2, 0.3, 0.06, 0.13, (end.x, end.y - 0.15, end.z), plug, bevel=0.035)
    panel(0.13, 0.16, 0.05, 0.075, (end.x, end.y - 0.37, end.z), CHROME(), bevel=0.018)
    return (-8, 14)


def cable():
    return coil(mat('cable-ink', '#2a3033', 0.38), GRAPHITE())


def cable_brick():
    return coil(mat('cable-brick', '#b8412a', 0.34), mat('plug-brick', '#8e3120', 0.3))


def usb():
    lead = smooth_path([(0.14, 1.0, 0), (0.22, 0.72, 0.04), (-0.02, 0.45, 0), (0, 0.18, 0)], 24)
    tube(lead, 0.062, mat('lead', '#23282b', 0.5))
    for i in range(5):
        torus(0.072, 0.02, (0, 0.2 - i * 0.05, 0), RUBBER(), turn=(math.pi / 2, 0, 0))
    panel(0.34, 0.5, 0.1, 0.19, (0, -0.28, 0), mat('mold', '#d9dbd3', 0.35), bevel=0.06)
    panel(0.14, 0.04, 0.02, 0.01, (0, -0.2, 0.1), BRICK())
    panel(0.22, 0.26, 0.085, 0.11, (0, -0.64, 0), CHROME(), bevel=0.02)
    panel(0.13, 0.04, 0.018, 0.02, (0, -0.76, 0.05), INK())
    return (-10, 26)


def switch():
    box(0.9, 0.9, 0.34, (0, 0, 0), mat('lower', '#25292b', 0.4), bevel=0.06)
    for y in (-0.47, 0.47):
        box(0.2, 0.08, 0.16, (0, y, 0.04), mat('lower', '#25292b', 0.4), bevel=0.02)
    bm = bmesh.new()
    low = [(-0.4, -0.4, 0.16), (0.4, -0.4, 0.16), (0.4, 0.4, 0.16), (-0.4, 0.4, 0.16)]
    high = [(-0.29, -0.29, 0.44), (0.29, -0.29, 0.44), (0.29, 0.29, 0.44), (-0.29, 0.29, 0.44)]
    a = [bm.verts.new(v) for v in low]
    b = [bm.verts.new(v) for v in high]
    bm.faces.new(b)
    for i in range(4):
        bm.faces.new((a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    finish(from_bm(bm, 'upper'), mat('upper', '#dfe3da', 0.22, coat=0.4), bevel=0.035)
    cyl(0.17, 0.08, (0, 0, 0.46), mat('lower', '#25292b', 0.4), bevel=0.015)
    for w, h in ((0.25, 0.08), (0.08, 0.25)):
        box(w, h, 0.22, (0, 0, 0.58), BRICK_GLOSS(), bevel=0.015)
    for x, y in ((-0.18, 0.2), (0.14, 0.26)):
        cyl(0.028, 0.3, (x, y, -0.3), GOLD(), bevel=0.008)
    return (-42, 28)


def capacitor():
    turn = (math.pi / 2, 0, 0)
    cyl(0.34, 0.86, (0, 0.14, 0), mat('sleeve', '#22332e', 0.28, coat=0.4), turn=turn, bevel=0.05)
    cyl(0.3, 0.05, (0, 0.58, 0), ALU(), turn=turn, bevel=0.012)
    for a in (0, math.pi / 2):
        box(0.44, 0.012, 0.02, (0, 0.607, 0), ALU_DARK(), turn=(0, a + math.pi / 4, 0))
    stripe = math.radians(-34)
    for i in range(-3, 4):
        a = stripe + i * 0.075
        box(0.028, 0.84, 0.01, (0.342 * math.sin(a), 0.14, 0.342 * math.cos(a)), CHALK(), turn=(0, a, 0))
    for i in range(3):
        box(0.1, 0.026, 0.012, (0.352 * math.sin(stripe), 0.38 - i * 0.24, 0.352 * math.cos(stripe)), INK(), turn=(0, stripe, 0))
    text('470µF  16V', 0.075, (0.14, 0.14, 0.322), CHALK(), turn=(0, 0.4, math.pi / 2), depth=0.002)
    for x in (-0.14, 0.14):
        tube([(x, -0.3, 0), (x, -0.62, 0), (x * 1.5, -0.86, 0)], 0.028, CHROME())
    return (-18, 6)


def led():
    dome = mat('led-body', '#e0482c', 0.08, coat=1.0, emit=0.55)
    turn = (math.pi / 2, 0, 0)
    cyl(0.3, 0.44, (0, 0.1, 0), dome, turn=turn, bevel=0.03)
    sphere(0.3, (0, 0.32, 0), dome)
    cyl(0.35, 0.09, (0, -0.14, 0), dome, turn=turn, bevel=0.025)
    sphere(0.05, (-0.11, 0.42, 0.26), glow('led-shine', '#ffd9cc', 2.0), scale=(1, 1.6, 0.4))
    for x, length in ((-0.13, 0.95), (0.13, 0.72)):
        tube([(x, -0.18, 0), (x, -0.18 - length * 0.55, 0), (x * 1.6, -0.18 - length, 0)], 0.026, CHROME())
    return (-16, 0)


def knob():
    cyl(0.5, 0.26, (0, 0, 0), mat('knob', '#bfc3c2', 0.3, 1.0), bevel=0.04)
    for i in range(72):
        a = 2 * math.pi * i / 72
        box(0.022, 0.03, 0.22, (0.5 * math.cos(a), 0.5 * math.sin(a), 0), ALU(), bevel=0.006, turn=(0, 0, a + math.pi / 2))
    cyl(0.43, 0.06, (0, 0, 0.15), mat('face', '#cfd2d0', 0.38, 1.0), bevel=0.02)
    for i in range(1, 7):
        torus(0.06 * i, 0.0035, (0, 0, 0.181), ALU_DARK())
    panel(0.055, 0.2, 0.027, 0.02, (0.17, 0.21, 0.19), BRICK(), turn=(0, 0, math.radians(-40)))
    return (-24, 18)


def floppy():
    body = mat('disk', '#b8412a', 0.38)
    poly([(-0.55, -0.55), (0.55, -0.55), (0.55, 0.43), (0.43, 0.55), (-0.55, 0.55)], 0.11, mat=body, bevel=0.028)
    panel(0.6, 0.38, 0.02, 0.028, (-0.03, 0.345, 0.062), CHROME(), bevel=0.006)
    panel(0.14, 0.27, 0.015, 0.01, (0.1, 0.345, 0.08), INK())
    panel(0.84, 0.54, 0.03, 0.01, (0, -0.2, 0.06), PAPER())
    for i in range(4):
        panel(0.7, 0.012, 0.006, 0.006, (0, -0.06 - i * 0.1, 0.067), STONE(), bevel=0)
    text('portfolio v2', 0.095, (-0.02, -0.02, 0.07), INK(), depth=0.001)
    for x in (-0.47, 0.47):
        box(0.055, 0.055, 0.02, (x, -0.47, 0.055), INK(), bevel=0.006)
    return (-18, 18)


def pencil():
    turn = (math.pi / 2, 0, 0)
    cyl(0.15, 1.55, (0, 0.1, 0), mat('wood-paint', '#cf9535', 0.3, coat=0.5), seg=6, turn=turn, bevel=0.018)
    cyl(0.152, 0.2, (0, 0.95, 0), ALU(), turn=turn, bevel=0.008)
    for y in (0.89, 0.95, 1.01):
        torus(0.153, 0.011, (0, y, 0), ALU_DARK(), turn=turn)
    cyl(0.15, 0.2, (0, 1.14, 0), BRICK(), turn=turn, bevel=0.06)
    # Turned a quarter about x, the first radius is the upper one.
    cyl(0.143, 0.34, (0, -0.84, 0), mat('timber', '#d9b98a', 0.6), r2=0.04, seg=48, turn=turn)
    cyl(0.042, 0.13, (0, -1.07, 0), INK(), r2=0.001, seg=48, turn=turn)
    return (-10, 14)


THINGS = {
    'lens': lens, 'brace': brace, 'mouse': mouse, 'browser': browser, 'terminal': terminal, 'laptop': laptop,
    'phone': phone, 'chip': chip, 'ram': ram, 'plane': plane, 'cursor': cursor, 'pin': pin, 'swatches': swatches,
    'pennib': pennib, 'bezier': bezier, 'server': server, 'headphones': headphones, 'cable': cable,
    'cableBrick': cable_brick, 'usb': usb, 'switch': switch, 'capacitor': capacitor, 'led': led, 'knob': knob,
    'floppy': floppy, 'pencil': pencil,
    'keyEnter': key_enter,
    'keyEsc': lambda: keycap('esc', BRICK(), CAP(), size=0.3),
    'keyLt': lambda: keycap('<', CAP(), INK(), size=0.52),
    'keyGt': lambda: keycap('>', CAP(), INK(), size=0.52),
    'keySemi': lambda: keycap(';', CAP(), INK(), size=0.5),
    'keyBraces': lambda: keycap('{ }', CAP(), INK(), size=0.34),
    'keyTags': lambda: keycap('</>', GRAPHITE(), CAP(), size=0.34),
    'keyTab': lambda: keycap('tab', STONE(), INK(), w=1.45, size=0.3),
    'keyArrow': lambda: keycap('=>', PINE(), CAP(), size=0.4),
    'keyHash': lambda: keycap('#', GRAPHITE(), CAP(), size=0.48),
    'keySlash': lambda: keycap('//', OCHRE(), INK(), size=0.4),
    'keyA': lambda: keycap('A', CAP(), INK(), size=0.44),
    'keyShift': lambda: keycap('shift', GRAPHITE(), CAP(), w=1.75, size=0.28),
}

# ---------------------------------------------------------------------------- render

camera_data = bpy.data.cameras.new('camera')
camera_data.type = 'ORTHO'
camera = link(bpy.data.objects.new('camera', camera_data))
scene.camera = camera
STAGE.add(camera.name)
stage()


def clear():
    for ob in list(scene.collection.objects):
        if ob.name not in STAGE:
            bpy.data.objects.remove(ob, do_unlink=True)


def bounds(objects):
    graph = bpy.context.evaluated_depsgraph_get()
    xs, ys, zs = [], [], []
    for ob in objects:
        ev = ob.evaluated_get(graph)
        me = ev.to_mesh()
        if me is None:
            continue
        for v in me.vertices:
            p = ev.matrix_world @ v.co
            xs.append(p.x)
            ys.append(p.y)
            zs.append(p.z)
        ev.to_mesh_clear()
    return min(xs), max(xs), min(ys), max(ys), max(zs)


os.makedirs(OUT, exist_ok=True)
for name, build in THINGS.items():
    if ONLY and name not in ONLY:
        continue
    clear()
    tip = build()
    made = [ob for ob in scene.collection.objects if ob.name not in STAGE]
    rig = link(bpy.data.objects.new('rig', None))
    for ob in made:
        ob.parent = rig
    rig.rotation_euler = (math.radians(tip[0]), math.radians(tip[1]), 0)
    bpy.context.view_layer.update()
    x0, x1, y0, y1, z1 = bounds(made)
    w, h = (x1 - x0) * 1.03, (y1 - y0) * 1.03
    long_ = max(w, h)
    scene.render.resolution_x = max(8, round(RES * w / long_))
    scene.render.resolution_y = max(8, round(RES * h / long_))
    camera_data.ortho_scale = long_
    camera.location = ((x0 + x1) / 2, (y0 + y1) / 2, z1 + 8)
    scene.render.filepath = os.path.join(OUT, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('THING', name, scene.render.resolution_x, scene.render.resolution_y, flush=True)
