"""
Lights the travel map and builds what stands on it.

    blender --background --factory-startup --python scripts/blender/map.py -- assets-src/map public/map [--test]

It reads what scripts/build-map.mjs prepared and writes:
  assets-src/map/render-<sheet>.png   the ground seen from straight above, lit by a low sun with real shadows
                                      (-clean without the landmarks, -foot where they stand)
  public/map/marks.dat                the landmarks: churches, fortresses, the television tower, the ski lift

One unit is one kilometre. Mountains are higher than in life, see `exag` in assets-src/map/info.json.
"""
import json
import math
import os
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
WORK, OUT = os.path.abspath(ARGS[0]), os.path.abspath(ARGS[1])
TEST = '--test' in ARGS
INFO = json.load(open(os.path.join(WORK, 'info.json'), encoding='utf-8'))
EXAG = INFO['exag']

# Where the sun stands: in the south-south-west, low. The browser lights the landmarks from the same side.
AZIMUTH, ELEVATION = math.radians(205), math.radians(29)
SUN = Vector((math.cos(ELEVATION) * math.sin(AZIMUTH), math.cos(ELEVATION) * math.cos(AZIMUTH), math.sin(ELEVATION)))


def lin(hex_):
    def f(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    h = hex_.lstrip('#')
    return tuple(f(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


# ---------------------------------------------------------------------------- scene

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
scene.cycles.samples = 48 if TEST else 128
scene.cycles.use_denoising = True
try:
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception:
    pass
scene.cycles.max_bounces = 4
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
# What the browser shows is what Blender renders: no film curve in between.
scene.view_settings.view_transform = 'Standard'

world = bpy.data.worlds.new('sky')
scene.world = world
world.use_nodes = True
background = world.node_tree.nodes['Background']
background.inputs[0].default_value = (0.36, 0.52, 0.86, 1)
background.inputs[1].default_value = 0.62

data = bpy.data.lights.new('sun', 'SUN')
data.energy, data.angle, data.color = 4.3, math.radians(1.4), (1.0, 0.84, 0.64)
sun = bpy.data.objects.new('sun', data)
sun.rotation_euler = SUN.to_track_quat('Z', 'Y').to_euler()
scene.collection.objects.link(sun)


def link(ob):
    scene.collection.objects.link(ob)
    return ob


# ---------------------------------------------------------------------------- ground


def ground(name, sheet):
    m = sheet['mesh']
    nx, ny = m['nx'], m['ny']
    heights = np.fromfile(os.path.join(WORK, f'relief-{name}.f32'), dtype=np.float32).reshape(ny, nx)
    xs = np.linspace(m['x0'], m['x1'], nx, dtype=np.float32)
    ys = np.linspace(m['y0'], m['y1'], ny, dtype=np.float32)
    X, Y = np.meshgrid(xs, ys)
    co = np.stack([X, Y, np.maximum(heights, 0) / 1000 * EXAG], -1).astype(np.float32).reshape(-1, 3)
    idx = np.arange(nx * ny, dtype=np.int32).reshape(ny, nx)
    quads = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    n = len(quads)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(co))
    me.vertices.foreach_set('co', co.ravel())
    me.loops.add(n * 4)
    me.loops.foreach_set('vertex_index', quads.ravel())
    me.polygons.add(n)
    me.polygons.foreach_set('loop_start', np.arange(0, n * 4, 4, dtype=np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(n, dtype=bool))
    me.update(calc_edges=True)
    me.materials.append(soil(name, sheet))
    return link(bpy.data.objects.new(name, me))


def soil(name, sheet):
    """The painted picture of the ground, lying flat on it, with the roughness of woods and the shine of water."""
    m = bpy.data.materials.new('soil-' + name)
    m.use_nodes = True
    tree = m.node_tree
    nodes, links = tree.nodes, tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Specular IOR Level'].default_value = 0.12

    where = nodes.new('ShaderNodeNewGeometry')
    flat = nodes.new('ShaderNodeMapping')
    w, h = sheet['x1'] - sheet['x0'], sheet['y1'] - sheet['y0']
    flat.inputs['Scale'].default_value = (1 / w, 1 / h, 1)
    flat.inputs['Location'].default_value = (-sheet['x0'] / w, -sheet['y0'] / h, 0)
    links.new(where.outputs['Position'], flat.inputs['Vector'])

    def picture(file, data=False):
        t = nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(os.path.join(WORK, file))
        if data:
            t.image.colorspace_settings.name = 'Non-Color'
        t.extension = 'EXTEND'
        links.new(flat.outputs['Vector'], t.inputs['Vector'])
        return t

    color = picture(f'albedo-{name}.png')
    mask = picture(f'mask-{name}.png', data=True)
    links.new(color.outputs['Color'], bsdf.inputs['Base Color'])

    parts = nodes.new('ShaderNodeSeparateColor')
    links.new(mask.outputs['Color'], parts.inputs['Color'])
    rough = nodes.new('ShaderNodeMapRange')
    rough.inputs['To Min'].default_value = 0.95
    rough.inputs['To Max'].default_value = 0.16
    links.new(parts.outputs['Green'], rough.inputs['Value'])
    links.new(rough.outputs['Result'], bsdf.inputs['Roughness'])

    # Crowns of trees: small bumps where there is wood.
    grain = nodes.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value = 26
    grain.inputs['Detail'].default_value = 3
    links.new(where.outputs['Position'], grain.inputs['Vector'])
    crowns = nodes.new('ShaderNodeBump')
    crowns.inputs['Distance'].default_value = 0.05
    links.new(parts.outputs['Red'], crowns.inputs['Strength'])
    links.new(grain.outputs['Fac'], crowns.inputs['Height'])

    # Gullies and ribs that the mesh is too coarse to have.
    ribs = nodes.new('ShaderNodeTexNoise')
    ribs.inputs['Scale'].default_value = 5.5
    ribs.inputs['Detail'].default_value = 7
    ribs.inputs['Roughness'].default_value = 0.6
    links.new(where.outputs['Position'], ribs.inputs['Vector'])
    fine = nodes.new('ShaderNodeBump')
    fine.inputs['Distance'].default_value = 0.1
    fine.inputs['Strength'].default_value = 0.45
    links.new(ribs.outputs['Fac'], fine.inputs['Height'])
    links.new(crowns.outputs['Normal'], fine.inputs['Normal'])
    links.new(fine.outputs['Normal'], bsdf.inputs['Normal'])
    return m


# ---------------------------------------------------------------------------- what stands on it
# Landmarks are built far larger than life, about a kilometre wide, or nobody could see them.

PAINTS = {}


def paint(color):
    if color not in PAINTS:
        m = bpy.data.materials.new(color)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*lin(color), 1)
        b.inputs['Roughness'].default_value = 0.75
        m['hex'] = color
        PAINTS[color] = m
    return PAINTS[color]


STONE, STONE_LIGHT, STONE_DARK = '#c3a47e', '#d8c19c', '#9c8264'
ROOF, ROOF_GREEN, ROOF_DARK = '#a4503a', '#6f8a77', '#5b4a44'
GOLD, WHITE, STEEL, RED, SNOWY = '#e1b04c', '#ece9e2', '#aeb2b4', '#c23b28', '#f3f5f8'


class Mark:
    """One landmark, built around its own foot and put on the map at the end."""

    def __init__(self, site, turn=0.0, scale=1.0):
        self.at = Vector(site)
        self.turn = Matrix.Rotation(turn, 4, 'Z')
        self.scale = scale
        self.made = []

    def mesh(self, bm, color, smooth=False):
        me = bpy.data.meshes.new('mark')
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.transform(Matrix.Translation(self.at) @ self.turn @ Matrix.Scale(self.scale, 4))
        bm.to_mesh(me)
        bm.free()
        for p in me.polygons:
            p.use_smooth = smooth
        me.materials.append(paint(color))
        ob = link(bpy.data.objects.new('mark', me))
        self.made.append(ob)
        return ob

    def box(self, x, y, z, w, d, h, color, turn=0.0):
        """Centred on (x, y), from z upwards."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((x, y, z + h / 2)) @ Matrix.Rotation(turn, 4, 'Z'), verts=bm.verts)
        return self.mesh(bm, color)

    def cone(self, x, y, z, r1, r2, h, color, sides=24, smooth=False, turn=0.0):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r1, radius2=r2, depth=h)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((x, y, z + h / 2)) @ Matrix.Rotation(turn, 4, 'Z'), verts=bm.verts)
        return self.mesh(bm, color, smooth)

    def roof(self, x, y, z, w, d, h, color, turn=0.0):
        """A gable roof with its ridge along x."""
        bm = bmesh.new()
        pts = [(-w / 2, -d / 2, 0), (w / 2, -d / 2, 0), (w / 2, d / 2, 0), (-w / 2, d / 2, 0), (-w / 2, 0, h), (w / 2, 0, h)]
        v = [bm.verts.new(p) for p in pts]
        for f in ((0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4), (0, 3, 2, 1)):
            bm.faces.new([v[i] for i in f])
        bmesh.ops.transform(bm, matrix=Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, 'Z'), verts=bm.verts)
        return self.mesh(bm, color)

    def tube(self, a, b, r, color, sides=6):
        a, b = Vector(a), Vector(b)
        d = b - a
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r, radius2=r, depth=d.length)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4(), verts=bm.verts)
        return self.mesh(bm, color)

    def drum(self, x, y, z, r, h, color, cap, cap_h, sides=12, windows=True):
        """The tower of a church: a many-sided drum with slit windows and a pointed roof."""
        self.cone(x, y, z, r, r, h, color, sides=sides)
        if windows:
            for i in range(0, sides, 2):
                a = 2 * math.pi * (i + 0.5) / sides
                c = math.cos(math.pi / sides)
                self.box(x + math.cos(a) * r * c, y + math.sin(a) * r * c, z + h * 0.25, r * 0.1, r * 0.16, h * 0.5, ROOF_DARK, turn=a)
        self.cone(x, y, z + h, r * 1.16, r * 0.02, cap_h, cap, sides=sides)
        self.tube((x, y, z + h + cap_h), (x, y, z + h + cap_h + r * 0.5), r * 0.035, GOLD)
        self.tube((x - r * 0.16, y, z + h + cap_h + r * 0.34), (x + r * 0.16, y, z + h + cap_h + r * 0.34), r * 0.03, GOLD)

    def church(self, x, y, z, s, wall=STONE, roof=ROOF, turn=0.0, tall=1.0):
        """A cross-shaped church with a drum over the crossing, `s` long."""
        c, sn = math.cos(turn), math.sin(turn)
        at = lambda u, v: (x + u * c - v * sn, y + u * sn + v * c)
        self.box(*at(0, 0), z, s, s * 0.44, s * 0.34 * tall, wall, turn=turn)
        self.roof(*at(0, 0), z + s * 0.34 * tall, s * 1.02, s * 0.48, s * 0.13, roof, turn=turn)
        self.box(*at(s * 0.06, 0), z, s * 0.4, s * 0.72, s * 0.38 * tall, wall, turn=turn)
        self.roof(*at(s * 0.06, 0), z + s * 0.38 * tall, s * 0.74, s * 0.42, s * 0.13, roof, turn=turn + math.pi / 2)
        self.drum(*at(s * 0.06, 0), z + s * 0.4 * tall, s * 0.15, s * 0.26 * tall, wall, roof, s * 0.22 * tall)
        self.box(*at(-s * 0.5, 0), z, s * 0.02, s * 0.1, s * 0.18, ROOF_DARK, turn=turn)

    def tower(self, x, y, z, w, h, wall=STONE, roof=ROOF, merlons=False):
        self.box(x, y, z, w, w, h, wall)
        for side in range(4):
            a = side * math.pi / 2
            self.box(x + math.cos(a) * w * 0.505, y + math.sin(a) * w * 0.505, z + h * 0.72, w * 0.05, w * 0.18, h * 0.14, ROOF_DARK, turn=a)
        if merlons:
            for i in range(-1, 2):
                for side in range(4):
                    a = side * math.pi / 2
                    self.box(x + math.cos(a) * w * 0.43 - math.sin(a) * i * w * 0.34, y + math.sin(a) * w * 0.43 + math.cos(a) * i * w * 0.34, z + h, w * 0.16, w * 0.16, w * 0.2, wall, turn=a)
        else:
            self.cone(x, y, z + h, w * 0.82, w * 0.02, w * 0.75, roof, sides=4, turn=math.pi / 4)

    def wall(self, points, z, height, thick, color=STONE):
        for (ax, ay), (bx, by) in zip(points, points[1:]):
            long = math.hypot(bx - ax, by - ay)
            a = math.atan2(by - ay, bx - ax)
            self.box((ax + bx) / 2, (ay + by) / 2, z, long, thick, height, color, turn=a)
            n = max(1, int(long / (thick * 1.6)))
            for i in range(n):
                t = (i + 0.5) / n
                self.box(ax + (bx - ax) * t, ay + (by - ay) * t, z + height, long / n * 0.55, thick, height * 0.22, color, turn=a)


def tv_tower(site):
    """The lattice tower on the ridge above the city."""
    m = Mark(site, scale=1.0)
    levels = [(0.0, 0.2), (0.35, 0.125), (0.72, 0.075), (1.05, 0.045), (1.3, 0.035)]
    m.box(0, 0, -0.35, 0.34, 0.34, 0.39, STONE_LIGHT)
    for k in range(len(levels) - 1):
        (z0, r0), (z1, r1) = levels[k], levels[k + 1]
        color = RED if k % 2 == 0 else WHITE
        for i in range(4):
            a, b = math.pi / 2 * i + math.pi / 4, math.pi / 2 * (i + 1) + math.pi / 4
            p = (math.cos(a) * r0, math.sin(a) * r0, z0)
            q = (math.cos(a) * r1, math.sin(a) * r1, z1)
            m.tube(p, q, 0.016, color)
            m.tube(p, (math.cos(b) * r1, math.sin(b) * r1, z1), 0.007, color)
            m.tube((math.cos(b) * r0, math.sin(b) * r0, z0), q, 0.007, color)
            m.tube(q, (math.cos(b) * r1, math.sin(b) * r1, z1), 0.009, color)
    m.cone(0, 0, 0.7, 0.11, 0.11, 0.07, WHITE, sides=16)
    m.cone(0, 0, 1.05, 0.075, 0.06, 0.06, RED, sides=16)
    m.tube((0, 0, 1.3), (0, 0, 1.62), 0.014, WHITE)
    m.tube((0, 0, 1.62), (0, 0, 1.8), 0.008, RED)
    return m


def narikala(site):
    m = Mark(site, turn=math.radians(8), scale=1.0)
    line = [(-0.62, -0.02), (-0.38, 0.1), (-0.1, 0.06), (0.14, 0.14), (0.42, 0.02), (0.6, 0.06)]
    m.box(0, 0.02, -0.4, 1.1, 0.16, 0.4, '#8d7a5c')
    m.wall(line, -0.05, 0.19, 0.055)
    for i, (x, y) in enumerate(line[::1]):
        if i % 2 == 0:
            m.cone(x, y, -0.1, 0.085, 0.075, 0.36 + (i == 2) * 0.07, STONE, sides=10)
            m.cone(x, y, 0.26 + (i == 2) * 0.07, 0.095, 0.095, 0.035, STONE_DARK, sides=10)
        else:
            m.tower(x, y, -0.08, 0.12, 0.34, merlons=True)
    m.church(0.06, -0.12, -0.02, 0.34, STONE_LIGHT, ROOF)
    return m


def sameba(site):
    m = Mark(site, turn=math.radians(-14), scale=1.0)
    m.box(0, 0, -0.3, 1.0, 0.82, 0.34, STONE_DARK)
    m.box(0, 0, 0.04, 0.9, 0.72, 0.03, STONE_LIGHT)
    m.box(0, 0, 0.07, 0.62, 0.3, 0.26, STONE_LIGHT)
    m.roof(0, 0, 0.33, 0.64, 0.33, 0.1, STONE_DARK)
    m.box(0.02, 0, 0.07, 0.28, 0.54, 0.3, STONE_LIGHT)
    m.roof(0.02, 0, 0.37, 0.56, 0.3, 0.1, STONE_DARK, turn=math.pi / 2)
    for x, y in ((0.18, 0.17), (0.18, -0.17), (-0.14, 0.17), (-0.14, -0.17)):
        m.drum(x, y, 0.3, 0.055, 0.14, STONE_LIGHT, GOLD, 0.1, sides=10, windows=False)
    m.drum(0.02, 0, 0.42, 0.13, 0.26, STONE_LIGHT, GOLD, 0.24, sides=16)
    return m


def svetitskhoveli(site):
    m = Mark(site, turn=math.radians(4), scale=1.0)
    ring = [(-0.55, -0.42), (0.55, -0.42), (0.55, 0.42), (-0.55, 0.42), (-0.55, -0.42)]
    m.box(0, 0, -0.3, 1.16, 0.9, 0.31, '#8a9461')
    m.wall(ring, 0.01, 0.1, 0.045, STONE_DARK)
    for x, y in ring[:4]:
        m.cone(x, y, 0.01, 0.075, 0.068, 0.17, STONE_DARK, sides=10)
    m.tower(0, -0.42, 0.01, 0.13, 0.19)
    m.church(0.04, 0.02, 0.01, 0.74, STONE_LIGHT, ROOF_GREEN, tall=1.1)
    return m


def jvari(site):
    m = Mark(site, scale=1.0)
    m.cone(0, 0, -0.45, 0.44, 0.3, 0.47, '#8c7a58', sides=14)
    m.box(0, 0, 0.02, 0.34, 0.24, 0.16, STONE)
    m.box(0, 0, 0.02, 0.22, 0.36, 0.16, STONE)
    for dx, dy in ((0.17, 0), (-0.17, 0), (0, 0.18), (0, -0.18)):
        m.cone(dx, dy, 0.02, 0.1, 0.1, 0.16, STONE, sides=10)
        m.cone(dx, dy, 0.18, 0.11, 0.01, 0.07, ROOF_DARK, sides=10)
    m.drum(0, 0, 0.18, 0.115, 0.1, STONE, ROOF_DARK, 0.13, sides=8)
    return m


def ananuri(site):
    m = Mark(site, turn=math.radians(22), scale=1.0)
    m.box(0, 0, -0.4, 1.1, 0.7, 0.41, '#8a9461')
    ring = [(-0.52, -0.3), (0.5, -0.3), (0.52, 0.28), (-0.5, 0.3), (-0.52, -0.3)]
    m.wall(ring, 0.01, 0.17, 0.05, STONE)
    m.tower(-0.5, -0.29, 0.01, 0.15, 0.36, STONE, ROOF_DARK)
    m.tower(0.5, -0.29, 0.01, 0.14, 0.3, STONE, ROOF_DARK, merlons=True)
    m.tower(0.5, 0.27, 0.01, 0.17, 0.52, STONE_LIGHT, ROOF)
    m.tower(-0.5, 0.29, 0.01, 0.12, 0.28, STONE, ROOF_DARK, merlons=True)
    m.church(0.13, 0.01, 0.01, 0.46, STONE_LIGHT, ROOF)
    m.church(-0.26, 0.02, 0.01, 0.3, STONE, ROOF_DARK)
    return m


def gergeti(site):
    m = Mark(site, turn=math.radians(-18), scale=1.28)
    ring = [(0.38 * math.cos(a), 0.3 * math.sin(a)) for a in [i * math.tau / 10 for i in range(11)]]
    m.wall(ring, -0.06, 0.11, 0.035, STONE_DARK)
    m.church(0.07, 0.03, 0.0, 0.48, STONE, ROOF_DARK, tall=1.12)
    # The bell tower stands free beside it.
    m.box(-0.24, -0.08, 0.0, 0.14, 0.14, 0.22, STONE)
    m.cone(-0.24, -0.08, 0.22, 0.085, 0.085, 0.13, STONE_LIGHT, sides=8)
    for i in range(8):
        a = math.tau * (i + 0.5) / 8
        m.box(-0.24 + math.cos(a) * 0.08, -0.08 + math.sin(a) * 0.08, 0.24, 0.012, 0.03, 0.08, ROOF_DARK, turn=a)
    m.cone(-0.24, -0.08, 0.35, 0.105, 0.004, 0.17, ROOF_DARK, sides=8)
    return m


def lift(site, heights):
    """A chairlift up the slope above Gudauri, with red cabins, and a few chalets at its foot."""
    m = Mark((0, 0, 0))
    start = Vector((site[0] + 0.55, site[1] - 0.55))
    end = Vector((site[0] - 1.35, site[1] + 1.15))
    tops = []
    for i in range(7):
        p = start.lerp(end, i / 6)
        ground_ = heights(p.x, p.y)
        top = ground_ + 0.3
        m.tube((p.x, p.y, ground_ - 0.15), (p.x, p.y, top), 0.022, STEEL)
        m.tube((p.x - 0.07, p.y - 0.07, top), (p.x + 0.07, p.y + 0.07, top), 0.016, STEEL)
        tops.append(Vector((p.x, p.y, top)))
    for off in (-0.062, 0.062):
        shift = Vector((off, off, 0))
        for a, b in zip(tops, tops[1:]):
            m.tube(a + shift, b + shift, 0.006, '#4a4f52', sides=4)
            for t in (0.3, 0.75):
                c = a.lerp(b, t) + shift
                m.tube(c, c + Vector((0, 0, -0.07)), 0.005, '#4a4f52', sides=4)
                m.box(c.x, c.y, c.z - 0.15, 0.085, 0.07, 0.08, RED, turn=math.radians(45))
    for k, (dx, dy, w, turn) in enumerate(((0.75, -0.75, 0.42, 0.5), (0.35, -0.95, 0.3, -0.3), (1.05, -0.45, 0.26, 1.2), (0.95, -1.05, 0.34, 0.1))):
        x, y = site[0] + dx, site[1] + dy
        z = heights(x, y)
        m.box(x, y, z - 0.15, w, w * 0.55, 0.3, '#b98b62' if k % 2 else WHITE, turn=turn)
        m.roof(x, y, z + 0.15, w * 1.14, w * 0.7, w * 0.34, ROOF_DARK if k % 2 else ROOF, turn=turn)
    return m


# ---------------------------------------------------------------------------- build


def height_on_sheets():
    """Height of the map's ground anywhere in the north, for what has to follow a slope."""
    sheet = INFO['sheets']['north']['mesh']
    h = np.fromfile(os.path.join(WORK, 'relief-north.f32'), dtype=np.float32).reshape(sheet['ny'], sheet['nx'])

    def at(x, y):
        u = (x - sheet['x0']) / (sheet['x1'] - sheet['x0']) * (sheet['nx'] - 1)
        v = (y - sheet['y0']) / (sheet['y1'] - sheet['y0']) * (sheet['ny'] - 1)
        i, j = int(u), int(v)
        a, b = u - i, v - j
        m = (h[j, i] * (1 - a) + h[j, i + 1] * a) * (1 - b) + (h[j + 1, i] * (1 - a) + h[j + 1, i + 1] * a) * b
        return float(m) / 1000 * EXAG

    return at


SITES = INFO['sites']
MARKS = [
    tv_tower(SITES['tvTower']), narikala(SITES['narikala']), sameba(SITES['sameba']), svetitskhoveli(SITES['svetitskhoveli']),
    jvari(SITES['jvari']), ananuri(SITES['ananuri']), lift(SITES['lift'], height_on_sheets()), gergeti(SITES['gergeti']),
]

HOUSE_ROOFS = [ROOF, '#c9c4ba', STONE_LIGHT, '#7f8a8c', ROOF_DARK]


def houses():
    """Roofs in the picture and their shadows; in the browser real boxes stand on them."""
    groups = {}
    for x, y, z, w, d, h, angle, kind in INFO['towns']:
        groups.setdefault(int(kind), []).append((x, y, z, w, d, h, angle))
    cube = np.array([(-0.5, -0.5, 0), (0.5, -0.5, 0), (0.5, 0.5, 0), (-0.5, 0.5, 0), (-0.5, -0.5, 1), (0.5, -0.5, 1), (0.5, 0.5, 1), (-0.5, 0.5, 1)])
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    made = []
    for kind, list_ in groups.items():
        verts, polys = [], []
        for x, y, z, w, d, h, angle in list_:
            c, s = math.cos(angle), math.sin(angle)
            base = len(verts)
            for u, v, t in cube:
                verts.append((x + u * w * c - v * d * s, y + u * w * s + v * d * c, z - 0.02 + t * (h + 0.02)))
            polys += [tuple(base + i for i in f) for f in faces]
        me = bpy.data.meshes.new('houses')
        me.from_pydata(verts, [], polys)
        me.materials.append(paint(HOUSE_ROOFS[kind]))
        ob = link(bpy.data.objects.new('houses', me))
        made.append(ob)
    return made


HOUSES = houses()

# ---------------------------------------------------------------------------- the landmarks, as triangles


def export():
    """
    u32 points, u32 corners; then for each point: position int16 x3 in steps of 5 m and one empty,
    normal int8 x3 and one empty, colour uint8 x3 and one empty; then the corners as u32.
    """
    seen, points, corners = {}, [], []
    graph = bpy.context.evaluated_depsgraph_get()
    for mark in MARKS:
        for ob in mark.made:
            me = ob.evaluated_get(graph).to_mesh()
            me.calc_loop_triangles()
            hex_ = me.materials[0]['hex'].lstrip('#')
            rgb = tuple(int(hex_[i:i + 2], 16) for i in (0, 2, 4))
            normals = me.corner_normals
            for tri in me.loop_triangles:
                for loop, vertex in zip(tri.loops, tri.vertices):
                    p = me.vertices[vertex].co
                    n = normals[loop].vector
                    key = (round(p.x / 0.005), round(p.y / 0.005), round(p.z / 0.005), round(n.x * 127), round(n.y * 127), round(n.z * 127), rgb)
                    if key not in seen:
                        seen[key] = len(points)
                        points.append(key)
                    corners.append(seen[key])
    with open(os.path.join(OUT, 'marks.dat'), 'wb') as file:
        file.write(struct.pack('<II', len(points), len(corners)))
        for x, y, z, a, b, c, (r, g, bl) in points:
            file.write(struct.pack('<hhhhbbbbBBBB', x, y, z, 0, a, b, c, 0, r, g, bl, 0))
        file.write(np.array(corners, dtype=np.uint32).tobytes())
    print('MARKS', len(points), 'points', len(corners) // 3, 'triangles')


os.makedirs(OUT, exist_ok=True)
export()

# ---------------------------------------------------------------------------- the pictures

camera_data = bpy.data.cameras.new('camera')
camera_data.type = 'ORTHO'
camera_data.clip_end = 1000
camera = link(bpy.data.objects.new('camera', camera_data))
scene.camera = camera
# The landmarks throw their shadows into the picture but are not in it: the browser draws them. The ground
# right under one would be black, so it is taken from a second picture without any of them.
FEET = [ob for mark in MARKS for ob in mark.made]


def shoot(path, landmarks, ground_=None, cut=False):
    """landmarks: 'none', 'shadow' or 'only'."""
    for ob in FEET:
        ob.hide_render = landmarks == 'none'
        ob.visible_camera = landmarks == 'only'
    for ob in HOUSES + ([ground_] if ground_ else []):
        ob.hide_render = landmarks == 'only'
    scene.render.film_transparent = cut
    scene.render.image_settings.color_mode = 'RGBA' if cut else 'RGB'
    scene.cycles.samples = 4 if cut else (48 if TEST else 128)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


only = [a for a in ARGS[2:] if a in INFO['sheets']]
for name, sheet in INFO['sheets'].items():
    if only and name not in only:
        continue
    ob = ground(name, sheet)
    w, h = sheet['x1'] - sheet['x0'], sheet['y1'] - sheet['y0']
    camera.location = ((sheet['x0'] + sheet['x1']) / 2, (sheet['y0'] + sheet['y1']) / 2, 200)
    camera_data.ortho_scale = max(w, h)
    scale = 0.25 if TEST else 1
    scene.render.resolution_x = round(sheet['width'] * scale)
    scene.render.resolution_y = round(sheet['height'] * scale)
    base = os.path.join(WORK, f'render-{name}')
    shoot(base + '-clean.png', 'none', ob)
    shoot(base + '.png', 'shadow', ob)
    shoot(base + '-foot.png', 'only', ob, cut=True)
    print('SHEET', name, scene.render.resolution_x, scene.render.resolution_y, flush=True)
    bpy.data.objects.remove(ob, do_unlink=True)
