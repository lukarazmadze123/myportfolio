"""
Tbilisi at dusk, seen from above the Rike side across the Kura towards Mtatsminda.

    blender --background --factory-startup --python scripts/blender/town.py -- assets-src/town [--test] [wide tall footer]

It reads what scripts/build-town.mjs collected and writes, for the wide and the tall composition:
  render-<form>-sky.png    the sky alone
  render-<form>-town.png   the town with its lamps on, clear where the sky is
  render-<form>-off.png    the same with every lamp off
  render-<form>-near.png   how near everything is: white is near
  marks-<form>.json        where the television tower stands in the picture

One unit is one metre, x east, y north, z up, and z = 0 is the river.
"""
import json
import math
import os
import random
import sys

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

ARGS = sys.argv[sys.argv.index('--') + 1:]
WORK = os.path.abspath(ARGS[0])
TEST = '--test' in ARGS
FORMS = [a for a in ARGS[1:] if a in ('wide', 'tall', 'footer')] or ['wide', 'tall']
CITY = json.load(open(os.path.join(WORK, 'scene.json'), encoding='utf-8'))
SITES = CITY['sites']
random.seed(41)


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
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 5
scene.render.image_settings.file_format = 'PNG'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'


def link(ob):
    scene.collection.objects.link(ob)
    return ob


# ---------------------------------------------------------------------------- materials

LAMPS = []  # every value node that stands for the lamps of the town


class Nodes:
    """A material written as expressions."""

    def __init__(self, name):
        self.material = bpy.data.materials.new(name)
        self.material.use_nodes = True
        self.tree = self.material.node_tree
        self.bsdf = self.tree.nodes['Principled BSDF']

    def add(self, kind, **settings):
        node = self.tree.nodes.new(kind)
        for key, value in settings.items():
            setattr(node, key, value)
        return node

    def wire(self, value, socket):
        if isinstance(value, bpy.types.NodeSocket):
            self.tree.links.new(value, socket)
        else:
            socket.default_value = value

    def math(self, operation, a, b=None):
        node = self.add('ShaderNodeMath', operation=operation)
        self.wire(a, node.inputs[0])
        if b is not None:
            self.wire(b, node.inputs[1])
        return node.outputs[0]

    def mix(self, factor, a, b):
        node = self.add('ShaderNodeMix', data_type='RGBA')
        self.wire(factor, node.inputs['Factor'])
        self.wire(a, node.inputs['A'])
        self.wire(b, node.inputs['B'])
        return node.outputs['Result']

    def noise(self, *parts):
        """A number in 0..1 that is the same wherever the parts are the same."""
        join = self.add('ShaderNodeCombineXYZ')
        for socket, part in zip(join.inputs, parts):
            self.wire(part, socket)
        node = self.add('ShaderNodeTexWhiteNoise', noise_dimensions='3D')
        self.wire(join.outputs[0], node.inputs['Vector'])
        return node.outputs['Value']

    def ramp(self, factor, colors):
        node = self.add('ShaderNodeValToRGB')
        ramp = node.color_ramp
        ramp.interpolation = 'CONSTANT'
        while len(ramp.elements) < len(colors):
            ramp.elements.new(1)
        for i, (element, color) in enumerate(zip(ramp.elements, colors)):
            element.position = i / len(colors)
            element.color = (*lin(color), 1)
        self.wire(factor, node.inputs['Fac'])
        return node.outputs['Color']

    def attribute(self, name):
        return self.add('ShaderNodeAttribute', attribute_name=name).outputs['Fac']

    def lamps(self):
        node = self.add('ShaderNodeValue')
        node.outputs[0].default_value = 1
        LAMPS.append(node)
        return node.outputs[0]

    def glow(self, color, strength):
        self.wire(color, self.bsdf.inputs['Emission Color'])
        self.wire(strength, self.bsdf.inputs['Emission Strength'])
        # Lamps are seen, and seen again in the river, but light nothing by themselves: that would be all noise.
        self.material.cycles.emission_sampling = 'NONE'


def plain(name, color, roughness=0.8, metallic=0.0, glow=None, strength=0.0):
    n = Nodes(name)
    n.bsdf.inputs['Base Color'].default_value = (*lin(color), 1)
    n.bsdf.inputs['Roughness'].default_value = roughness
    n.bsdf.inputs['Metallic'].default_value = metallic
    if glow:
        n.glow((*lin(glow), 1), n.math('MULTIPLY', n.lamps(), strength))
    return n.material


def walls():
    """Plaster and brick in the colours of the old town, with windows of which some are lit."""
    n = Nodes('walls')
    seed = n.attribute('seed')
    uv = n.add('ShaderNodeSeparateXYZ')
    n.wire(n.add('ShaderNodeUVMap', uv_map='at').outputs['UV'], uv.inputs[0])
    u, height = uv.outputs['X'], uv.outputs['Y']
    size = n.add('ShaderNodeSeparateXYZ')
    n.wire(n.add('ShaderNodeUVMap', uv_map='of').outputs['UV'], size.inputs[0])
    count, top = size.outputs['X'], size.outputs['Y']
    floor = n.math('DIVIDE', height, 3.1)
    fu, fv = n.math('FRACT', u), n.math('FRACT', floor)
    window = n.math('GREATER_THAN', fu, 0.27)
    for part in (
        n.math('LESS_THAN', fu, 0.7), n.math('GREATER_THAN', fv, 0.3), n.math('LESS_THAN', fv, 0.78), n.math('GREATER_THAN', u, 0.0),
        n.math('LESS_THAN', u, count), n.math('LESS_THAN', height, n.math('SUBTRACT', top, 0.5)), n.math('GREATER_THAN', height, 0.6),
    ):
        window = n.math('MULTIPLY', window, part)
    cell_u, cell_v = n.math('FLOOR', u), n.math('FLOOR', floor)
    share = n.math('ADD', 0.08, n.math('MULTIPLY', n.noise(seed, 3.0, 1.0), 0.42))
    lit = n.math('LESS_THAN', n.noise(cell_u, cell_v, seed), share)
    warmth = n.ramp(n.noise(cell_v, seed, cell_u), ['#ffb45c', '#ffc77a', '#ffd89a', '#ffaa4a', '#ffe9c4', '#ff9d3c', '#dce6ff'])
    bright = n.math('ADD', 0.35, n.math('MULTIPLY', n.noise(cell_v, cell_u, n.math('ADD', seed, 9.0)), 1.3))
    # The lower floors stand in the light of the street.
    street = n.math('MULTIPLY', n.math('MAXIMUM', 0.0, n.math('SUBTRACT', 1.0, n.math('DIVIDE', height, 9.0))), n.math('MULTIPLY', 0.11, n.noise(seed, 8.0, 2.0)))
    pane = n.math('MULTIPLY', window, n.math('MULTIPLY', lit, n.math('MULTIPLY', bright, 2.6)))
    facade = n.ramp(n.math('FRACT', n.math('MULTIPLY', seed, 0.0137)), ['#b6a289', '#c9b8a0', '#a06a52', '#d5cab8', '#908b85', '#b5897a', '#9ba4a9', '#c6a26c', '#ddd5c6', '#857062'])
    n.wire(n.mix(window, facade, (*lin('#202a36'), 1)), n.bsdf.inputs['Base Color'])
    n.wire(n.math('SUBTRACT', 0.88, n.math('MULTIPLY', window, 0.72)), n.bsdf.inputs['Roughness'])
    n.glow(
        n.mix(window, n.mix(0.55, facade, (*lin('#ff9a3d'), 1)), warmth),
        n.math('MULTIPLY', n.lamps(), n.math('ADD', pane, n.math('MULTIPLY', street, n.math('SUBTRACT', 1.0, window)))),
    )
    return n.material


def roofs():
    n = Nodes('roofs')
    seed, old = n.attribute('seed'), n.attribute('old')
    fac = n.math('FRACT', n.math('MULTIPLY', seed, 0.0291))
    tiles = n.ramp(fac, ['#7c3a2a', '#8f4b37', '#6b3529', '#87503c', '#5f6366', '#9a5a40', '#73463a'])
    flat = n.ramp(fac, ['#4d5054', '#66676a', '#59524c', '#77726b', '#3f4449', '#7a4334'])
    n.wire(n.mix(old, flat, tiles), n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.7
    return n.material


def soil():
    n = Nodes('soil')
    where = n.add('ShaderNodeNewGeometry').outputs['Position']
    noise = n.add('ShaderNodeTexNoise')
    n.wire(where, noise.inputs['Vector'])
    noise.inputs['Scale'].default_value = 0.012
    noise.inputs['Detail'].default_value = 9
    noise.inputs['Roughness'].default_value = 0.7
    spread = n.add('ShaderNodeMapRange')
    spread.inputs['From Min'].default_value, spread.inputs['From Max'].default_value = 0.38, 0.62
    n.wire(noise.outputs['Fac'], spread.inputs['Value'])
    earth = n.mix(spread.outputs['Result'], (*lin('#2f3526'), 1), (*lin('#6b5f4a'), 1))
    # Rike park is grass.
    xyz = n.add('ShaderNodeSeparateXYZ')
    n.wire(where, xyz.inputs[0])
    park = n.math('GREATER_THAN', xyz.outputs['X'], 5.0)
    for part in (n.math('LESS_THAN', xyz.outputs['X'], 345.0), n.math('GREATER_THAN', xyz.outputs['Y'], -345.0), n.math('LESS_THAN', xyz.outputs['Y'], 215.0)):
        park = n.math('MULTIPLY', park, part)
    grass = n.mix(spread.outputs['Result'], (*lin('#34502c'), 1), (*lin('#5a6e3a'), 1))
    n.wire(n.mix(park, earth, grass), n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.95
    bump = n.add('ShaderNodeBump')
    bump.inputs['Distance'].default_value = 6
    bump.inputs['Strength'].default_value = 0.6
    n.wire(noise.outputs['Fac'], bump.inputs['Height'])
    n.wire(bump.outputs['Normal'], n.bsdf.inputs['Normal'])
    return n.material


def river():
    n = Nodes('river')
    n.bsdf.inputs['Base Color'].default_value = (*lin('#152430'), 1)
    n.bsdf.inputs['Roughness'].default_value = 0.07
    n.bsdf.inputs['IOR'].default_value = 1.33
    where = n.add('ShaderNodeNewGeometry').outputs['Position']
    noise = n.add('ShaderNodeTexNoise')
    n.wire(where, noise.inputs['Vector'])
    noise.inputs['Scale'].default_value = 0.22
    noise.inputs['Detail'].default_value = 3
    bump = n.add('ShaderNodeBump')
    bump.inputs['Distance'].default_value = 0.7
    bump.inputs['Strength'].default_value = 0.35
    n.wire(noise.outputs['Fac'], bump.inputs['Height'])
    n.wire(bump.outputs['Normal'], n.bsdf.inputs['Normal'])
    return n.material


def street():
    n = Nodes('street')
    n.bsdf.inputs['Base Color'].default_value = (*lin('#2b2c30'), 1)
    n.bsdf.inputs['Roughness'].default_value = 0.6
    where = n.add('ShaderNodeNewGeometry').outputs['Position']
    noise = n.add('ShaderNodeTexNoise')
    n.wire(where, noise.inputs['Vector'])
    noise.inputs['Scale'].default_value = 0.07
    pools = n.math('POWER', n.math('MULTIPLY', noise.outputs['Fac'], 1.6), 4.0)
    n.glow((*lin('#ff9436'), 1), n.math('MULTIPLY', n.lamps(), n.math('MULTIPLY', pools, n.attribute('glow'))))
    return n.material


# ---------------------------------------------------------------------------- meshes


def mesh(name, verts, faces, materials, material_of=None, uvs=None, values=None, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    for material in materials:
        me.materials.append(material)
    if material_of:
        me.polygons.foreach_set('material_index', material_of)
    for uv_name, data in (uvs or {}).items():
        layer = me.uv_layers.new(name=uv_name)
        layer.data.foreach_set('uv', [v for face in data for corner in face for v in corner])
    for attr_name, data in (values or {}).items():
        me.attributes.new(attr_name, 'FLOAT', 'FACE').data.foreach_set('value', data)
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.update()
    return link(bpy.data.objects.new(name, me))


def ground(name, grid, material):
    nx, ny = grid['nx'], grid['ny']
    verts = [(grid['x0'] + (i % nx) * grid['step'], grid['y0'] + (i // nx) * grid['step'], z) for i, z in enumerate(grid['z'])]
    faces = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]
    mesh(name, verts, faces, [material], smooth=True)


def inside(ring, x, y):
    result = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            result = not result
    return result


def houses(list_):
    verts, faces, kind, at, of, seeds, olds = [], [], [], [], [], [], []

    def face(points, material, a, b, seed, old):
        base = len(verts)
        verts.extend(points)
        faces.append(tuple(range(base, base + len(points))))
        kind.append(material)
        at.append(a)
        of.append(b)
        seeds.append(seed)
        olds.append(old)

    for house in list_:
        ring = [tuple(p) for p in house['ring']]
        z, h, seed, old = house['z'], house['h'], house['seed'], house['old']
        top = z + h
        for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
            long = math.hypot(bx - ax, by - ay)
            n = int((long - 0.8) / 2.5)
            margin = (long - n * 2.5) / 2
            u0, u1 = -margin / 2.5, (long - margin) / 2.5
            face(
                [(ax, ay, z - 3), (bx, by, z - 3), (bx, by, top), (ax, ay, top)], 0,
                [(u0, -3), (u1, -3), (u1, h), (u0, h)], [(n, h)] * 4, seed, old,
            )
        cx, cy = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
        area = abs(sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]))) / 2
        if (old or area < 220) and len(ring) <= 10 and inside(ring, cx, cy):
            apex = (cx, cy, top + min(3.4, 0.22 * math.sqrt(area)))
            for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
                eave = [(cx + (ax - cx) * 1.07, cy + (ay - cy) * 1.07, top - 0.15), (cx + (bx - cx) * 1.07, cy + (by - cy) * 1.07, top - 0.15), apex]
                face(eave, 1, [(0, 0)] * 3, [(0, 0)] * 3, seed, old)
        else:
            points = [Vector((x, y, top)) for x, y in ring]
            for tri in tessellate_polygon([points]):
                face([tuple(points[i]) for i in tri], 1, [(0, 0)] * 3, [(0, 0)] * 3, seed, old)
            # A box on the roof: the lift, the tanks.
            if area > 260:
                s = min(5.0, math.sqrt(area) * 0.18)
                corners = [(cx - s, cy - s), (cx + s, cy - s), (cx + s, cy + s), (cx - s, cy + s)]
                for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]):
                    face([(ax, ay, top), (bx, by, top), (bx, by, top + 3), (ax, ay, top + 3)], 1, [(0, 0)] * 4, [(0, 0)] * 4, seed + 3, 0)
                face([(x, y, top + 3) for x, y in corners], 1, [(0, 0)] * 4, [(0, 0)] * 4, seed + 5, 0)
    mesh('houses', verts, faces, [walls(), roofs()], material_of=kind, uvs={'at': at, 'of': of}, values={'seed': seeds, 'old': olds})


def streets(list_, material):
    verts, faces, glow = [], [], []
    for road in list_:
        points, half = road['points'], road['width'] / 2
        base = len(verts)
        for i, (x, y, z) in enumerate(points):
            ax, ay, _ = points[max(0, i - 1)]
            bx, by, _ = points[min(len(points) - 1, i + 1)]
            d = math.hypot(bx - ax, by - ay) or 1
            nx, ny = -(by - ay) / d * half, (bx - ax) / d * half
            verts.append((x + nx, y + ny, z + 0.7))
            verts.append((x - nx, y - ny, z + 0.7))
        for i in range(len(points) - 1):
            k = base + i * 2
            faces.append((k + 1, k + 3, k + 2, k))
            glow.append(0.06 + 0.035 * max(0, road['width'] - 6) if road['lit'] else 0.0)
    mesh('streets', verts, faces, [material], values={'glow': glow})


def ball(name, radius, material, detail=1, stretch=1.0):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=radius)
    if stretch != 1.0:
        bmesh.ops.scale(bm, vec=(1, 1, stretch), verts=bm.verts)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    return me


def put(me, place, scale=1.0):
    ob = bpy.data.objects.new(me.name, me)
    ob.location = place
    ob.scale = (scale, scale, scale)
    return link(ob)


def rod(a, b, radius, material, sides=5):
    a, b = Vector(a), Vector(b)
    d = b - a
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=radius, radius2=radius, depth=d.length)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4(), verts=bm.verts)
    me = bpy.data.meshes.new('rod')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    return link(bpy.data.objects.new('rod', me))


def lathe(place, r1, r2, height, material, sides=16, turn=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r1, radius2=r2, depth=height)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((place[0], place[1], place[2] + height / 2)) @ Matrix.Rotation(turn, 4, 'Z'), verts=bm.verts)
    me = bpy.data.meshes.new('lathe')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    return link(bpy.data.objects.new('lathe', me))


def block(place, w, d, h, material, turn=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((place[0], place[1], place[2] + h / 2)) @ Matrix.Rotation(turn, 4, 'Z'), verts=bm.verts)
    me = bpy.data.meshes.new('block')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    return link(bpy.data.objects.new('block', me))


# ---------------------------------------------------------------------------- the city

ground('near', CITY['near'], soil())
ground('far', CITY['far'], soil())

water = river()
for ring in CITY['rivers']:
    points = [Vector((x, y, 0.0)) for x, y in ring[:-1]]
    tris = tessellate_polygon([points])
    mesh('water', [tuple(p) for p in points], [tuple(t) for t in tris], [water])

station = SITES['station']
HOUSES = CITY['houses'] + [{
    'ring': [[station[0] - 17, station[1] - 8], [station[0] + 17, station[1] - 8], [station[0] + 17, station[1] + 8], [station[0] - 17, station[1] + 8]],
    'z': station[2], 'h': 16, 'seed': 912, 'old': 1,
}]
houses(HOUSES)
streets(CITY['streets'], street())

sodium = plain('sodium', '#20160a', glow='#ff9a34', strength=38)
white = plain('white-lamp', '#1a1c20', glow='#e8efff', strength=30)
warm = plain('warm-lamp', '#1c1408', glow='#ffc066', strength=34)
red = plain('red-lamp', '#200504', glow='#ff2418', strength=60)

# Street lamps, turn about left and right.
low, high, main = ball('lamp', 0.55, sodium), ball('lamp-warm', 0.55, warm), ball('lamp-white', 0.65, white)
count = 0
for road in CITY['streets']:
    if not road['lit']:
        continue
    points, gap, side = road['points'], 28 if road['width'] >= 9 else 34, 1
    carry = random.random() * gap
    for (ax, ay, az), (bx, by, bz) in zip(points, points[1:]):
        long = math.hypot(bx - ax, by - ay) or 1
        s = carry
        while s < long:
            k = s / long
            off = road['width'] / 2 * side
            me = main if road['width'] >= 12 and random.random() < 0.5 else high if random.random() < 0.3 else low
            put(me, (ax + (bx - ax) * k - (by - ay) / long * off, ay + (by - ay) * k + (bx - ax) / long * off, az + (bz - az) * k + 6.5))
            count += 1
            side = -side
            s += gap
        carry = s - long
print('LAMPS', count)

distant = [ball('far-sodium', 3.6, sodium), ball('far-white', 3.6, white), ball('far-warm', 3.6, warm)]
for x, y, z in CITY['lamps']:
    put(distant[random.choice((0, 0, 0, 1, 2, 2))], (x, y, z), random.uniform(0.6, 1.25))

# Trees: a few shapes, many times over.
greens = [plain(f'leaf-{i}', c, roughness=0.9, glow=c, strength=0.14) for i, c in enumerate(('#3c5236', '#56683a', '#44603f'))]
crowns = [ball(f'crown-{i}', 1.0, greens[i % 3], detail=3, stretch=1.2 + 0.07 * i) for i in range(5)]
for me in crowns:
    for v in me.vertices:
        v.co *= 1 + random.uniform(-0.34, 0.3)
for x, y, z, r in CITY['trees']:
    put(crowns[random.randrange(5)], (x, y, z + r * 1.0), r)

# ---------------------------------------------------------------------------- what people know it by

steel = plain('steel', '#8d9499', roughness=0.45, metallic=0.7, glow='#ffd9b0', strength=0.14)
steel_red = plain('steel-red', '#9c3a2c', roughness=0.5, metallic=0.4, glow='#ff6a4a', strength=0.3)
dark_roof = plain('dark-roof', '#5b4038', glow='#ff9a50', strength=0.12)
gilt = plain('gilt', '#caa04a', roughness=0.3, metallic=1.0, glow='#ffc25a', strength=0.4)


def tower(x, y, z):
    """The television tower on Mtatsminda: three legs that draw together, two platforms, a mast. 274 m."""
    bead = ball('bead', 1.0, warm)
    spread = lambda h: 34 * max(0.0, 1 - h / 190) ** 1.6 + 6.5
    corners = lambda h: [(x + spread(h) * math.cos(a), y + spread(h) * math.sin(a), z + h) for a in (math.radians(100), math.radians(220), math.radians(340))]
    levels = [0, 22, 45, 68, 90, 111, 131, 150, 167, 182]
    for i, (h0, h1) in enumerate(zip(levels, levels[1:])):
        low_, up = corners(h0), corners(h1)
        paint_ = steel_red if i % 4 in (2, 3) else steel
        for k in range(3):
            rod(low_[k], up[k], 1.6, paint_)
            rod(up[k], up[(k + 1) % 3], 0.6, steel)
            rod(low_[k], up[(k + 1) % 3], 0.45, paint_)
            rod(low_[(k + 1) % 3], up[k], 0.45, paint_)
            for t in (0.0, 0.5):
                put(bead, Vector(low_[k]).lerp(Vector(up[k]), t), 0.9)
    rod((x, y, z), (x, y, z + 182), 2.6, steel, sides=8)
    lathe((x, y, z + 96), 13, 11, 6, steel)
    lathe((x, y, z + 179), 11, 13, 8, steel)
    lathe((x, y, z + 187), 8, 7, 6, steel)
    for i, (h0, h1, r) in enumerate(((193, 212, 2.4), (212, 231, 1.9), (231, 250, 1.4), (250, 266, 0.9), (266, 274, 0.45))):
        rod((x, y, z + h0), (x, y, z + h1), r, steel_red if i % 2 == 0 else steel, sides=8)
    beacon = ball('beacon', 2.1, red)
    for h, r in ((274, 0), (231, 2.2), (189, 13.5), (102, 13.5)):
        for a in range(3 if r else 1):
            put(beacon, (x + r * math.cos(a * 2.1 + 0.4), y + r * math.sin(a * 2.1 + 0.4), z + h))


def wheel(x, y, z):
    """The big wheel of the park, facing the old town."""
    r, hub = 30.0, z + 36
    face = math.atan2(-y, -x)
    ax, ay = -math.sin(face), math.cos(face)
    lamps = [ball('rim-blue', 0.8, plain('rim-blue', '#05070d', glow='#4aa8ff', strength=34)),
             ball('rim-pink', 0.8, plain('rim-pink', '#0d0508', glow='#ff5a8c', strength=30)),
             ball('rim-white', 0.8, white)]
    at = lambda a, k=1.0: (x + ax * math.cos(a) * r * k, y + ay * math.cos(a) * r * k, hub + math.sin(a) * r * k)
    for i in range(64):
        a, b = math.tau * i / 64, math.tau * (i + 1) / 64
        rod(at(a), at(b), 0.55, steel)
        put(lamps[(i // 2) % 3], at(a))
    for i in range(16):
        a = math.tau * i / 16
        rod((x, y, hub), at(a), 0.28, steel)
        for k in (0.35, 0.65):
            put(lamps[2], at(a, k), 0.55)
        block((at(a)[0], at(a)[1], at(a)[2] - 3.6), 2.6, 2.6, 2.8, steel_red)
    for side in (-1, 1):
        rod((x + ax * side * 16, y + ay * side * 16, z), (x, y, hub), 1.0, steel)


def gable(place, long, across, rise, material, turn=0.0):
    """A pitched roof, its ridge along the turn."""
    l, a = long / 2, across / 2
    points = [(-l, -a, 0), (l, -a, 0), (l, a, 0), (-l, a, 0), (-l, 0, rise), (l, 0, rise)]
    where = Matrix.Translation(place) @ Matrix.Rotation(turn, 4, 'Z')
    mesh('gable', [tuple(where @ Vector(p)) for p in points], [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4)], [material])


def floodlit(color, foot, reach, strength):
    """Stone lit from the ground: bright at its foot, fading upwards."""
    n = Nodes(f'floodlit-{foot:.0f}-{reach:.0f}')
    n.bsdf.inputs['Base Color'].default_value = (*lin(color), 1)
    n.bsdf.inputs['Roughness'].default_value = 0.8
    height_ = n.add('ShaderNodeSeparateXYZ')
    n.wire(n.add('ShaderNodeNewGeometry').outputs['Position'], height_.inputs[0])
    up = n.math('DIVIDE', n.math('SUBTRACT', height_.outputs['Z'], foot), reach)
    fall = n.math('MINIMUM', 1.6, n.math('MAXIMUM', 0.12, n.math('SUBTRACT', 1.45, n.math('MULTIPLY', up, 1.35))))
    n.glow((*lin('#ffb45e'), 1), n.math('MULTIPLY', n.lamps(), n.math('MULTIPLY', fall, strength)))
    return n.material


def church(x, y, z, length, turn, wall=None, cap=dark_roof, tall=1.0, light=0.3):
    """A cross-shaped church with a pointed drum, lit from below as they are at night."""
    s = length
    wall = wall or floodlit('#c3a47e', z, s * tall, light)
    block((x, y, z), s, s * 0.46, s * 0.42 * tall, wall, turn)
    block((x, y, z), s * 0.44, s * 0.72, s * 0.46 * tall, wall, turn)
    gable((x, y, z + s * 0.42 * tall), s * 1.03, s * 0.52, s * 0.14, cap, turn)
    gable((x, y, z + s * 0.46 * tall), s * 0.75, s * 0.5, s * 0.14, cap, turn + math.pi / 2)
    lathe((x, y, z + s * 0.46 * tall), s * 0.17, s * 0.17, s * 0.3 * tall, wall, sides=12)
    # Slit windows round the drum, dark against the lit stone.
    for i in range(8):
        a = math.tau * i / 8 + turn
        block((x + math.cos(a) * s * 0.166, y + math.sin(a) * s * 0.166, z + s * 0.52 * tall), s * 0.02, s * 0.036, s * 0.17 * tall, dark_roof, a)
    lathe((x, y, z + s * 0.76 * tall), s * 0.2, 0.15, s * 0.26 * tall, cap, sides=12)
    rod((x, y, z + s * 1.02 * tall), (x, y, z + s * 1.13 * tall), s * 0.012, gilt)


def bridge():
    """The Bridge of Peace: a footbridge under a long roof of glass and steel that rises like a wave."""
    bx, by, _ = SITES['bridge']
    # It lies the way its footway does in the map.
    spans = [r['points'] for r in CITY['streets'] if len(r['points']) > 2 and r['points'][len(r['points']) // 2][2] >= 9]
    spans = [p for p in spans if math.dist(p[len(p) // 2][:2], (bx, by)) < 90]
    if spans:
        line = max(spans, key=lambda p: math.dist(p[0][:2], p[-1][:2]))
        a, b = Vector((*line[0][:2], 0)), Vector((*line[-1][:2], 0))
    else:
        a, b = Vector((bx - 70, by - 18, 0)), Vector((bx + 70, by + 18, 0))
    axis = (b - a).normalized()
    a, b = (a + b) / 2 - axis * 78, (a + b) / 2 + axis * 78
    side = Vector((-axis.y, axis.x, 0))
    deck = lambda u: 6 + 3.4 * math.sin(math.pi * u)

    def roof(u, v):
        k = min(1.0, max(0.0, (u - 0.08) / 0.84))
        swell = math.sin(math.pi * k)
        half = 3.5 + 10.5 * swell ** 0.9 + 1.8 * math.sin(3 * math.pi * k) ** 2
        rise = 3.2 + 9.5 * swell * (1 + 0.28 * math.sin(2 * math.pi * k + 0.6))
        p = a.lerp(b, u) + side * v * half
        p.z = deck(u) + rise * (1 - 0.62 * v * v) + 0.9 * math.sin(7 * math.pi * k) * v
        return p

    nu, nv = 46, 14
    verts = [roof(0.08 + 0.84 * i / nu, -1 + 2 * j / nv) for i in range(nu + 1) for j in range(nv + 1)]
    faces = [(i * (nv + 1) + j, (i + 1) * (nv + 1) + j, (i + 1) * (nv + 1) + j + 1, i * (nv + 1) + j + 1) for i in range(nu) for j in range(nv)]
    glass = Nodes('glass')
    glass.bsdf.inputs['Base Color'].default_value = (*lin('#9fc4d8'), 1)
    glass.bsdf.inputs['Roughness'].default_value = 0.08
    glass.bsdf.inputs['Alpha'].default_value = 0.35
    glass.glow((*lin('#8fd6ff'), 1), glass.math('MULTIPLY', glass.lamps(), 0.1))
    mesh('canopy', verts, faces, [glass.material], smooth=True)
    frame = plain('frame', '#b9c6cf', roughness=0.35, metallic=0.8, glow='#bfe2ff', strength=0.55)
    lattice = mesh('lattice', verts, faces, [frame])
    wire = lattice.modifiers.new('wire', 'WIREFRAME')
    wire.thickness = 0.3
    bead = ball('bridge-lamp', 0.55, white)
    for i in range(0, nu + 1):
        for j in (0, nv):
            put(bead, verts[i * (nv + 1) + j])
    walk = plain('walk', '#6a6f74', roughness=0.5, glow='#cfe4ff', strength=0.25)
    for i in range(24):
        u0, u1 = i / 24, (i + 1) / 24
        p, q = a.lerp(b, u0), a.lerp(b, u1)
        p.z, q.z = deck(u0), deck(u1)
        mesh('deck', [p + side * 4, q + side * 4, q - side * 4, p - side * 4], [(0, 1, 2, 3)], [walk])
        for s in (-4, 4):
            rod(p + side * s + Vector((0, 0, 1.2)), q + side * s + Vector((0, 0, 1.2)), 0.16, frame)
            put(bead, p + side * s + Vector((0, 0, 0.3)), 0.6)
    for u in (0.2, 0.35, 0.5, 0.65, 0.8):
        for v in (-0.55, 0.55):
            foot = a.lerp(b, u) + side * v * 4
            foot.z = deck(u)
            rod(foot, roof(u, v), 0.35, frame)
    for u in (0.22, 0.78):
        foot = a.lerp(b, u)
        lathe((foot.x, foot.y, -3), 3.2, 2.4, deck(u) + 3, walk)


tx, ty, tz = SITES['tower']
tower(tx, ty, tz)
wx, wy, wz = SITES['wheel']
wheel(wx, wy, wz)
mx, my, mz = SITES['mamadaviti']
church(mx, my, mz, 30, math.radians(12), tall=1.1, light=0.55)
sx, sy, sz = SITES['sioni']
church(sx, sy, max(sz, 1.2), 30, math.radians(30), tall=1.05, light=0.34)
ax_, ay_, az_ = SITES['anchiskhati']
church(ax_, ay_, max(az_, 1.2), 22, math.radians(40), light=0.18)
bridge()

# The funicular: a string of lamps up the hill.
foot, head = Vector(SITES['foot']), Vector(SITES['station'])
bead = ball('rail', 1.1, warm)
near_grid = CITY['near']


def height(x, y):
    g = near_grid
    u, v = (x - g['x0']) / g['step'], (y - g['y0']) / g['step']
    i, j = int(u), int(v)
    a, b = u - i, v - j
    at = lambda p, q: g['z'][q * g['nx'] + p]
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b


for i in range(36):
    p = foot.lerp(head, i / 35)
    put(bead, (p.x, p.y, height(p.x, p.y) + 7))

# Rike park on this side of the river: the map knows its paths, not its trees and lanterns.
shore = [ring[:-1] for ring in CITY['rivers']]
lantern = ball('lantern', 0.4, warm)
planted = 0
for i in range(2600):
    x, y = random.uniform(10, 330), random.uniform(-330, 190)
    if height(x, y) < 1.4 or any(inside(ring, x, y) or inside(ring, x - 9, y) for ring in shore):
        continue
    # Trees stand in groups.
    if math.sin(x * 0.071) * math.sin(y * 0.063) + math.sin((x + y) * 0.033) * 0.5 < 0.18:
        if i % 11 == 0:
            put(lantern, (x, y, height(x, y) + 3.2))
        continue
    r = random.uniform(1.8, 3.6)
    put(crowns[random.randrange(5)], (x, y, height(x, y) + r), r)
    planted += 1
for road in CITY['streets']:
    if road['width'] >= 4:
        continue
    carry = 0.0
    for (ax, ay, az), (bx, by, bz) in zip(road['points'], road['points'][1:]):
        long = math.hypot(bx - ax, by - ay) or 1
        carry += long
        if carry >= 17 and 5 < bx < 345 and -345 < by < 215 and height(bx, by) > 1.3:
            put(lantern, (bx, by, height(bx, by) + 2.6))
            carry = 0.0
print('PARK', planted)

# ---------------------------------------------------------------------------- the sky


def sky():
    """Blue hour: deep above, pale at the edge of the land, with long clouds that are lighter than the blue."""
    world = bpy.data.worlds.new('sky')
    scene.world = world
    world.use_nodes = True
    n = Nodes.__new__(Nodes)
    n.tree = world.node_tree
    direction = n.add('ShaderNodeTexCoord').outputs['Generated']
    parts = n.add('ShaderNodeSeparateXYZ')
    n.wire(direction, parts.inputs[0])
    up = n.math('MAXIMUM', parts.outputs['Z'], 0.0)
    gradient = n.add('ShaderNodeValToRGB')
    ramp = gradient.color_ramp
    stops = [(0.0, '#6d6682'), (0.06, '#55628a'), (0.16, '#364f7c'), (0.34, '#213862'), (0.7, '#122447'), (1.0, '#0b1834')]
    while len(ramp.elements) < len(stops):
        ramp.elements.new(1)
    for element, (position, color) in zip(ramp.elements, stops):
        element.position, element.color = position, (*lin(color), 1)
    n.wire(up, gradient.inputs['Fac'])
    low = n.math('ADD', up, 0.12)
    join = n.add('ShaderNodeCombineXYZ')
    n.wire(n.math('MULTIPLY', n.math('DIVIDE', parts.outputs['X'], low), 2.3), join.inputs['X'])
    n.wire(n.math('MULTIPLY', n.math('DIVIDE', parts.outputs['Y'], low), 0.95), join.inputs['Y'])
    clouds = n.add('ShaderNodeTexNoise')
    n.wire(join.outputs[0], clouds.inputs['Vector'])
    clouds.inputs['Scale'].default_value = 0.85
    clouds.inputs['Detail'].default_value = 10
    clouds.inputs['Roughness'].default_value = 0.62
    clouds.inputs['Distortion'].default_value = 0.35
    cover = n.add('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
    cover.inputs['From Min'].default_value, cover.inputs['From Max'].default_value = 0.46, 0.72
    n.wire(clouds.outputs['Fac'], cover.inputs['Value'])
    color = n.mix(n.math('MULTIPLY', cover.outputs['Result'], 0.85), gradient.outputs['Color'], (*lin('#8a7f98'), 1))
    background = n.tree.nodes['Background']
    n.wire(color, background.inputs['Color'])
    # The town gets more of the light of the sky than the picture of the sky shows, so it does not go black.
    path = n.add('ShaderNodeLightPath').outputs['Is Camera Ray']
    n.wire(n.math('SUBTRACT', 2.9, n.math('MULTIPLY', path, 1.9)), background.inputs['Strength'])


sky()

# The last of the sun, from behind the hills in the west: it draws the edges.
light = bpy.data.lights.new('afterglow', 'SUN')
light.energy, light.angle, light.color = 0.5, math.radians(12), (1.0, 0.55, 0.3)
afterglow = bpy.data.objects.new('afterglow', light)
bearing = math.radians(285)
afterglow.rotation_euler = Vector((math.sin(bearing) * 0.99, math.cos(bearing) * 0.99, 0.12)).normalized().to_track_quat('Z', 'Y').to_euler()
link(afterglow)

# ---------------------------------------------------------------------------- the camera and the pictures

# Where the tower stands across the picture, the angle it takes, and where the level of the eye lies.
VIEWS = {
    # The wide one stands a little south of the bridge, to see it along its length. The tall one stands further
    # north, or the narrow picture would lose the bridge at its side.
    'wide': {'w': 2400, 'h': 1209, 'fov': 64.0, 'fit': 'HORIZONTAL', 'tower': 0.385, 'level': 0.555, 'eye': (392.0, -238.0, 86.0)},
    'tall': {'w': 1200, 'h': 2048, 'fov': 45.0, 'fit': 'VERTICAL', 'tower': 0.55, 'level': 0.712, 'eye': (392.0, -150.0, 86.0)},
    # The wide one again, larger, for the foot of the Geoway site. Only when asked for.
    'footer': {'w': 3200, 'h': 1612, 'fov': 64.0, 'fit': 'HORIZONTAL', 'tower': 0.385, 'level': 0.555, 'eye': (392.0, -238.0, 86.0)},
}

camera_data = bpy.data.cameras.new('camera')
camera_data.clip_start, camera_data.clip_end = 5, 60000
camera = link(bpy.data.objects.new('camera', camera_data))
scene.camera = camera


def aim(view):
    w, h = view['w'], view['h']
    camera.location = view['eye']
    camera_data.sensor_fit = view['fit']
    camera_data.angle = math.radians(view['fov'])
    across = math.tan(math.radians(view['fov']) / 2) * (1 if view['fit'] == 'HORIZONTAL' else w / h)
    heading = math.degrees(math.atan2(tx - camera.location.x, ty - camera.location.y)) - math.degrees(math.atan((view['tower'] - 0.5) * 2 * across))
    # Level, so towers stand upright; the lens is shifted instead of tilted.
    camera.rotation_euler = (math.radians(90), 0, math.radians(-heading))
    camera_data.shift_y = (view['level'] - 0.5) * h / max(w, h)
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.resolution_percentage = 50 if TEST else 100
    bpy.context.view_layer.update()


def marks(form):
    spot = lambda x, y, z: world_to_camera_view(scene, camera, Vector((x, y, z)))
    tip, foot_ = spot(tx, ty, tz + 274), spot(tx, ty, tz)
    side = Vector((-(ty - camera.location.y), tx - camera.location.x, 0)).normalized() * 42
    xs = sorted((spot(tx + side.x, ty + side.y, tz).x, spot(tx - side.x, ty - side.y, tz).x))
    out = {'tower': [xs[0], xs[1], 1 - tip.y, 1 - foot_.y]}
    with open(os.path.join(WORK, f'marks-{form}.json'), 'w', encoding='utf-8') as file:
        json.dump(out, file)
    print('TOWER', form, [round(v, 3) for v in out['tower']])


def depth_paint():
    m = bpy.data.materials.new('how-near')
    m.use_nodes = True
    tree = m.node_tree
    tree.nodes.remove(tree.nodes['Principled BSDF'])
    n = Nodes.__new__(Nodes)
    n.tree = tree
    far = n.add('ShaderNodeCameraData').outputs['View Distance']
    # White at 200 m, black from 6 km, evenly by ratio.
    value = n.math('SUBTRACT', 1.0, n.math('DIVIDE', n.math('LOGARITHM', n.math('MAXIMUM', n.math('DIVIDE', far, 200.0), 1.0), math.e), math.log(30)))
    shine = n.add('ShaderNodeEmission')
    n.wire(n.math('MAXIMUM', value, 0.0), shine.inputs['Color'])
    tree.links.new(shine.outputs[0], tree.nodes['Material Output'].inputs['Surface'])
    return m


HOW_NEAR = depth_paint()
ALL = list(scene.collection.objects)


def shoot(path, what):
    """what: 'sky', 'town', 'off' or 'near'."""
    for ob in ALL:
        if ob is not camera:
            ob.hide_render = what == 'sky'
    for node in LAMPS:
        node.outputs[0].default_value = 0 if what == 'off' else 1
    scene.render.film_transparent = what != 'sky'
    scene.render.image_settings.color_mode = 'RGB' if what == 'sky' else 'RGBA'
    scene.view_layers[0].material_override = HOW_NEAR if what == 'near' else None
    scene.view_settings.view_transform = 'Raw' if what == 'near' else 'AgX'
    if what != 'near':
        scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = 0.55 if what in ('town', 'off') else 0.0
    scene.cycles.use_denoising = what != 'near'
    # The sky is the only light and lamps light nothing, so few samples are enough.
    scene.cycles.samples = 4 if what == 'near' else 96 if TEST else 192 if what == 'town' else 128 if what == 'off' else 48
    scene.cycles.adaptive_threshold = 0.012
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


for form in FORMS:
    aim(VIEWS[form])
    marks(form)
    for what in (('sky', 'town') if TEST or form == 'footer' else ('sky', 'town', 'off', 'near')):
        shoot(os.path.join(WORK, f'render-{form}-{what}.png'), what)
