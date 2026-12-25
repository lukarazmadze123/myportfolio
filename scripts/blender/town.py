"""
Tbilisi at dusk, seen from Rike Park across the Kura towards Mtatsminda.

    blender --background --factory-startup --python scripts/blender/town.py -- assets-src/town [wide tall footer]
        [--test]               half size and fewer samples, no pictures of the lamps off or of the light ids
        [--crop=l,t,r,b]       only a part, at full size, in shares of the picture
        [--dry]                builds the scene and reads the marks from the pictures that are there

It reads what scripts/build-town.mjs collected. For each composition it writes
  render-<form>-sky.png    the sky alone
  render-<form>-town.png   the town with its lamps on, clear where the sky is
  render-<form>-off.png    the same with every lamp off
  render-<form>-near.png   how near everything is: white is near                      (not for the footer)
  render-<form>-veil.png   the same with the glass and steel of the bridge's roof      (not for the footer)
  render-<form>-ids.png    which pixel is which light, so the browser can switch it   (not for the footer)
  marks-<form>.json        where the tower stands, and where people and cars can move (not for the footer)

The footer is the wide view once more, larger, so it shares the last three with it.
One unit is one metre, x east, y north, z up, and z = 0 is the river. The Bridge of Peace is at 0, 0.

Light ids, the grey value of render-<form>-ids.png:
  0 nothing   1-179 a lit window   180-189 a far lamp   190 water   200-254 the lights of the bridge, along it
"""
import json
import math
import os
import random
import sys
import time

import bmesh
import bpy
import numpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

ARGS = sys.argv[sys.argv.index('--') + 1:]
WORK = os.path.abspath(ARGS[0])
TEST = '--test' in ARGS
DRY = '--dry' in ARGS
# For a look at a part in full size: --crop=left,top,right,bottom in shares of the picture.
CROP = next(([float(v) for v in a[7:].split(',')] for a in ARGS if a.startswith('--crop=')), None)
FORMS = [a for a in ARGS[1:] if a in ('wide', 'tall', 'footer')] or ['wide', 'tall']
CITY = json.load(open(os.path.join(WORK, 'scene.json'), encoding='utf-8'))
SITES = CITY['sites']
random.seed(41)
START = time.time()


def clock(label):
    print(f'CLOCK {label} {time.time() - START:.0f} s', flush=True)

# Where the visitor stands. What is near it is built window by window, the rest in the large.
# Chosen from test renders: the tall one stands further back, to hold both the cathedral and the bridge.
VIEWS = {
    'wide': {'w': 2400, 'h': 1209, 'fov': 64.0, 'fit': 'HORIZONTAL', 'tower': 0.34, 'level': 0.53, 'eye': (170.0, -125.0, 34.0)},
    'tall': {'w': 1200, 'h': 2048, 'fov': 52.0, 'fit': 'VERTICAL', 'tower': 0.40, 'level': 0.66, 'eye': (232.0, -100.0, 50.0)},
    'footer': {'w': 3200, 'h': 1612, 'fov': 64.0, 'fit': 'HORIZONTAL', 'tower': 0.34, 'level': 0.53, 'eye': (170.0, -125.0, 34.0)},
}
EYE = Vector(VIEWS['wide']['eye'])
FULL = 430.0


def lin(hex_):
    def f(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    h = hex_.lstrip('#')
    return tuple(f(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


def from_eye(x, y):
    return math.hypot(x - EYE.x, y - EYE.y)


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
scene.cycles.use_light_tree = True
scene.cycles.max_bounces = 5
scene.cycles.sample_clamp_indirect = 6.0
scene.render.image_settings.file_format = 'PNG'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'


SHELVES = []


def link(ob):
    if not SHELVES or len(SHELVES[-1].objects) >= 1500:
        SHELVES.append(bpy.data.collections.new(f'shelf-{len(SHELVES)}'))
        scene.collection.children.link(SHELVES[-1])
    SHELVES[-1].objects.link(ob)
    return ob


# ---------------------------------------------------------------------------- materials

LAMPS = []   # every value node that stands for the lamps of the town
LIGHTS = []  # every light that goes out with them
IDS = {}     # what each material shows in the picture of light ids; black where it shows nothing


class Nodes:
    """A material written as expressions."""

    def __init__(self, name):
        self.material = bpy.data.materials.new(name)
        self.material.use_nodes = True
        self.tree = self.material.node_tree
        self.bsdf = self.tree.nodes.get('Principled BSDF')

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

    def cloud(self, vector, scale, detail=6, rough=0.6):
        node = self.add('ShaderNodeTexNoise')
        self.wire(vector, node.inputs['Vector'])
        node.inputs['Scale'].default_value = scale
        node.inputs['Detail'].default_value = detail
        node.inputs['Roughness'].default_value = rough
        return node.outputs['Fac']

    def spread(self, value, low, high):
        node = self.add('ShaderNodeMapRange')
        node.inputs['From Min'].default_value, node.inputs['From Max'].default_value = low, high
        self.wire(value, node.inputs['Value'])
        return node.outputs['Result']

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

    def position(self):
        return self.add('ShaderNodeNewGeometry').outputs['Position']

    def parts(self, vector):
        node = self.add('ShaderNodeSeparateXYZ')
        self.wire(vector, node.inputs[0])
        return node.outputs['X'], node.outputs['Y'], node.outputs['Z']

    def join(self, x, y, z=0.0):
        node = self.add('ShaderNodeCombineXYZ')
        for socket, part in zip(node.inputs, (x, y, z)):
            self.wire(part, socket)
        return node.outputs[0]

    def uv(self, name):
        x, y, _ = self.parts(self.add('ShaderNodeUVMap', uv_map=name).outputs['UV'])
        return x, y

    def bump(self, height, distance, strength):
        node = self.add('ShaderNodeBump')
        node.inputs['Distance'].default_value = distance
        node.inputs['Strength'].default_value = strength
        self.wire(height, node.inputs['Height'])
        self.wire(node.outputs['Normal'], self.bsdf.inputs['Normal'])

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


def emitter(name, build):
    """A material of pure light, for the picture of ids: what it shines is what it says."""
    n = Nodes(name)
    n.tree.nodes.remove(n.bsdf)
    shine = n.add('ShaderNodeEmission')
    value = build(n)
    n.wire(n.join(value, value, value), shine.inputs['Color'])
    n.tree.links.new(shine.outputs[0], n.tree.nodes['Material Output'].inputs['Surface'])
    n.material.cycles.emission_sampling = 'NONE'
    return n.material


BLACK = emitter('id-none', lambda n: 0.0)

FACADES = ['#c9a57e', '#e0d2bb', '#b56a4a', '#d9c6a0', '#93a3a8', '#c58a76', '#a7b0a0', '#d8b46c', '#ece4d6', '#8a6a58', '#b9c4c9', '#cf9a5f']


def window_mask(n):
    """Windows painted on the far houses: where they are, and which of them are lit."""
    seed = n.attribute('seed')
    u, height = n.uv('at')
    count, top = n.uv('of')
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
    return seed, height, cell_u, cell_v, window, lit


def walls_far():
    n = Nodes('walls-far')
    seed, height, cell_u, cell_v, window, lit = window_mask(n)
    warmth = n.ramp(n.noise(cell_v, seed, cell_u), ['#ffb45c', '#ffc77a', '#ffd89a', '#ffaa4a', '#ffe9c4', '#ff9d3c', '#dce6ff'])
    bright = n.math('ADD', 0.35, n.math('MULTIPLY', n.noise(cell_v, cell_u, n.math('ADD', seed, 9.0)), 1.3))
    # The lower floors stand in the light of the street.
    street = n.math('MULTIPLY', n.math('MAXIMUM', 0.0, n.math('SUBTRACT', 1.0, n.math('DIVIDE', height, 9.0))), n.math('MULTIPLY', 0.11, n.noise(seed, 8.0, 2.0)))
    pane_ = n.math('MULTIPLY', window, n.math('MULTIPLY', lit, n.math('MULTIPLY', bright, 2.6)))
    facade = n.ramp(n.math('FRACT', n.math('MULTIPLY', seed, 0.0137)), FACADES)
    n.wire(n.mix(window, facade, (*lin('#202a36'), 1)), n.bsdf.inputs['Base Color'])
    n.wire(n.math('SUBTRACT', 0.88, n.math('MULTIPLY', window, 0.72)), n.bsdf.inputs['Roughness'])
    n.glow(
        n.mix(window, n.mix(0.55, facade, (*lin('#ff9a3d'), 1)), warmth),
        n.math('MULTIPLY', n.lamps(), n.math('ADD', pane_, n.math('MULTIPLY', street, n.math('SUBTRACT', 1.0, window)))),
    )

    def ids(m):
        seed_, _, u_, v_, window_, lit_ = window_mask(m)
        code = m.math('DIVIDE', m.math('ADD', 1.0, m.math('FLOOR', m.math('MULTIPLY', m.noise(u_, v_, m.math('ADD', seed_, 4.0)), 178.9))), 255.0)
        return m.math('MULTIPLY', code, m.math('MULTIPLY', window_, lit_))

    IDS[n.material.name] = emitter('id-walls-far', ids)
    return n.material


def walls_near():
    """Plaster, or brick, with a base of darker stone. The windows are built, not painted."""
    n = Nodes('walls-near')
    seed = n.attribute('seed')
    u, height = n.uv('at')
    facade = n.ramp(n.math('FRACT', n.math('MULTIPLY', seed, 0.0137)), FACADES)
    stains = n.spread(n.cloud(n.join(u, height, seed), 0.35, 8, 0.65), 0.35, 0.72)
    plaster = n.mix(n.math('MULTIPLY', stains, 0.45), facade, (*lin('#6f6355'), 1))
    brick = n.add('ShaderNodeTexBrick')
    n.wire(n.join(u, height), brick.inputs['Vector'])
    brick.inputs['Color1'].default_value = (*lin('#9a5a40'), 1)
    brick.inputs['Color2'].default_value = (*lin('#7e4332'), 1)
    brick.inputs['Mortar'].default_value = (*lin('#a9998a'), 1)
    brick.inputs['Scale'].default_value = 1.0
    brick.inputs['Brick Width'].default_value = 0.5
    brick.inputs['Row Height'].default_value = 0.17
    brick.inputs['Mortar Size'].default_value = 0.022
    is_brick = n.math('LESS_THAN', n.math('FRACT', n.math('MULTIPLY', seed, 0.3719)), 0.24)
    color = n.mix(is_brick, plaster, brick.outputs['Color'])
    base = n.math('LESS_THAN', height, 0.9)
    color = n.mix(base, color, (*lin('#4f4a44'), 1))
    n.wire(color, n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.86
    n.bump(n.cloud(n.position(), 1.7, 4), 0.06, 0.5)
    return n.material


def roofs_far():
    n = Nodes('roofs-far')
    seed, old = n.attribute('seed'), n.attribute('old')
    fac = n.math('FRACT', n.math('MULTIPLY', seed, 0.0291))
    tiles_ = n.ramp(fac, ['#7c3a2a', '#8f4b37', '#6b3529', '#87503c', '#5f6366', '#9a5a40', '#73463a'])
    flat = n.ramp(fac, ['#4d5054', '#66676a', '#59524c', '#77726b', '#3f4449', '#7a4334'])
    n.wire(n.mix(old, flat, tiles_), n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.7
    return n.material


def tiles():
    """Clay tiles in rows, each a little different."""
    n = Nodes('tiles')
    seed = n.attribute('seed')
    u, down = n.uv('at')
    color = n.ramp(n.math('FRACT', n.math('MULTIPLY', seed, 0.0291)), ['#8a3e2b', '#9c5038', '#77362a', '#a0603f', '#7d4a37', '#6e6a66', '#8d3f33'])
    each = n.noise(n.math('FLOOR', n.math('DIVIDE', u, 0.33)), n.math('FLOOR', n.math('DIVIDE', down, 0.38)), seed)
    color = n.mix(n.math('MULTIPLY', each, 0.45), color, (*lin('#3f231b'), 1))
    n.wire(color, n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.62
    row = n.math('FRACT', n.math('DIVIDE', down, 0.38))
    ridge = n.math('ABSOLUTE', n.math('SINE', n.math('MULTIPLY', u, math.pi / 0.33)))
    n.bump(n.math('ADD', row, n.math('MULTIPLY', ridge, 0.6)), 0.09, 0.8)
    return n.material


def metal_roof():
    n = Nodes('metal-roof')
    seed = n.attribute('seed')
    u, down = n.uv('at')
    color = n.ramp(n.math('FRACT', n.math('MULTIPLY', seed, 0.0173)), ['#6c7276', '#56655c', '#7d4a3e', '#8b8f92', '#4b545b'])
    rust = n.spread(n.cloud(n.join(u, down, seed), 0.3, 8, 0.7), 0.52, 0.72)
    n.wire(n.mix(rust, color, (*lin('#7a4a34'), 1)), n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.45
    n.bsdf.inputs['Metallic'].default_value = 0.5
    seam = n.math('LESS_THAN', n.math('FRACT', n.math('DIVIDE', u, 0.55)), 0.08)
    n.bump(seam, 0.05, 1.0)
    return n.material


def flat_roof():
    n = Nodes('flat-roof')
    n.wire(n.mix(n.spread(n.cloud(n.position(), 0.4, 6), 0.4, 0.65), (*lin('#39393b'), 1), (*lin('#5b5750'), 1)), n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.9
    return n.material


def soil():
    n = Nodes('soil')
    where = n.position()
    noise = n.cloud(where, 0.012, 9, 0.7)
    earth = n.mix(n.spread(noise, 0.38, 0.62), (*lin('#2f3526'), 1), (*lin('#6b5f4a'), 1))
    x, y, _ = n.parts(where)
    park = n.math('GREATER_THAN', x, 5.0)
    for part in (n.math('LESS_THAN', x, 345.0), n.math('GREATER_THAN', y, -345.0), n.math('LESS_THAN', y, 215.0)):
        park = n.math('MULTIPLY', park, part)
    fine = n.cloud(where, 0.9, 6, 0.72)
    patch = n.cloud(where, 0.06, 4, 0.6)
    grass = n.mix(n.spread(fine, 0.38, 0.66), (*lin('#28401f'), 1), (*lin('#4f6a31'), 1))
    grass = n.mix(n.spread(patch, 0.52, 0.66), grass, (*lin('#5e6b38'), 1))
    n.wire(n.mix(park, earth, grass), n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.95
    n.bump(n.math('ADD', n.math('MULTIPLY', noise, 4.0), n.math('MULTIPLY', fine, 0.25)), 1.0, 0.6)
    return n.material


def river():
    n = Nodes('river')
    n.bsdf.inputs['Base Color'].default_value = (*lin('#132530'), 1)
    n.bsdf.inputs['Roughness'].default_value = 0.055
    n.bsdf.inputs['IOR'].default_value = 1.33
    where = n.position()
    swell = n.cloud(where, 0.09, 2)
    ripple = n.cloud(where, 0.5, 3)
    n.bump(n.math('ADD', swell, n.math('MULTIPLY', ripple, 0.3)), 0.55, 0.32)
    IDS[n.material.name] = emitter('id-water', lambda m: 190 / 255)
    return n.material


def street():
    n = Nodes('street')
    where = n.position()
    grit = n.cloud(where, 2.5, 3)
    n.wire(n.mix(n.spread(grit, 0.3, 0.7), (*lin('#3d3e44'), 1), (*lin('#55545a'), 1)), n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.55
    pools = n.math('POWER', n.math('MULTIPLY', n.cloud(where, 0.07, 2), 1.6), 4.0)
    n.glow((*lin('#ff9436'), 1), n.math('MULTIPLY', n.lamps(), n.math('MULTIPLY', pools, n.attribute('glow'))))
    return n.material


def paving(name, light, dark, size):
    n = Nodes(name)
    x, y, _ = n.parts(n.position())
    brick = n.add('ShaderNodeTexBrick')
    n.wire(n.join(x, y), brick.inputs['Vector'])
    brick.inputs['Color1'].default_value = (*lin(light), 1)
    brick.inputs['Color2'].default_value = (*lin(dark), 1)
    brick.inputs['Mortar'].default_value = (*lin('#4d4943'), 1)
    brick.inputs['Scale'].default_value = 1.0
    brick.inputs['Brick Width'].default_value = size * 2
    brick.inputs['Row Height'].default_value = size
    brick.inputs['Mortar Size'].default_value = size * 0.05
    stains = n.spread(n.cloud(n.position(), 0.35, 5), 0.42, 0.68)
    n.wire(n.mix(n.math('MULTIPLY', stains, 0.5), brick.outputs['Color'], (*lin('#56504a'), 1)), n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.72
    return n.material


def stone(name, color, foot, reach, strength):
    """Blocks of stone, lit from the ground as churches are at night."""
    n = Nodes(name)
    x, y, z = n.parts(n.position())
    brick = n.add('ShaderNodeTexBrick')
    n.wire(n.join(n.math('ADD', x, y), z), brick.inputs['Vector'])
    base = lin(color)
    brick.inputs['Color1'].default_value = (*base, 1)
    brick.inputs['Color2'].default_value = (*(c * 0.72 for c in base), 1)
    brick.inputs['Mortar'].default_value = (*(c * 0.5 for c in base), 1)
    brick.inputs['Scale'].default_value = 1.0
    brick.inputs['Brick Width'].default_value = 1.1
    brick.inputs['Row Height'].default_value = 0.45
    brick.inputs['Mortar Size'].default_value = 0.035
    n.wire(brick.outputs['Color'], n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.82
    up = n.math('DIVIDE', n.math('SUBTRACT', z, foot), reach)
    fall = n.math('MINIMUM', 1.5, n.math('MAXIMUM', 0.14, n.math('SUBTRACT', 1.4, n.math('MULTIPLY', up, 1.25))))
    n.glow(n.mix(0.5, brick.outputs['Color'], (*lin('#ffb45e'), 1)), n.math('MULTIPLY', n.lamps(), n.math('MULTIPLY', fall, strength)))
    return n.material


def pane(name, color, strength):
    """A lit window: warm light behind a curtain, brighter in the middle."""
    n = Nodes(name)
    n.bsdf.inputs['Base Color'].default_value = (*lin('#1b2430'), 1)
    n.bsdf.inputs['Roughness'].default_value = 0.1
    u, v = n.uv('at')
    folds = n.math('ADD', 0.82, n.math('MULTIPLY', n.math('SINE', n.math('MULTIPLY', u, 46.0)), 0.18))
    fall = n.math('SUBTRACT', 1.12, n.math('MULTIPLY', n.math('ABSOLUTE', n.math('SUBTRACT', v, 0.62)), 0.75))
    n.glow((*lin(color), 1), n.math('MULTIPLY', n.lamps(), n.math('MULTIPLY', strength, n.math('MULTIPLY', folds, fall))))
    IDS[n.material.name] = emitter(f'id-{name}', lambda m: m.math('DIVIDE', m.attribute('lid'), 255.0))
    return n.material


WALL_FAR = walls_far()
ROOF_FAR = roofs_far()

sodium = plain('sodium', '#20160a', glow='#ff9a34', strength=34)
white = plain('white-lamp', '#1a1c20', glow='#e8efff', strength=26)
warm = plain('warm-lamp', '#1c1408', glow='#ffc066', strength=30)
red = plain('red-lamp', '#200504', glow='#ff2418', strength=60)


def far_lamp_ids(m):
    info = m.add('ShaderNodeObjectInfo')
    return m.math('DIVIDE', m.math('ADD', 180.0, m.math('FLOOR', m.math('MULTIPLY', info.outputs['Random'], 9.9))), 255.0)


far_sodium = plain('far-sodium', '#20160a', glow='#ff9a34', strength=30)
far_white = plain('far-white', '#1a1c20', glow='#e8efff', strength=24)
far_warm = plain('far-warm', '#1c1408', glow='#ffc066', strength=26)
for lamp_ in (far_sodium, far_white, far_warm):
    IDS[lamp_.name] = emitter(f'id-{lamp_.name}', far_lamp_ids)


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


class Builder:
    """Many faces that become one mesh: each with its material, its place on the wall, and its numbers."""

    def __init__(self):
        self.verts, self.faces, self.kind, self.at, self.of, self.seed, self.old, self.lid = [], [], [], [], [], [], [], []
        self.materials = []

    def index(self, material):
        if material not in self.materials:
            self.materials.append(material)
        return self.materials.index(material)

    def face(self, points, material, at=None, of=(0, 0), seed=0.0, old=0.0, lid=0.0):
        base = len(self.verts)
        self.verts.extend(points)
        self.faces.append(tuple(range(base, base + len(points))))
        self.kind.append(self.index(material))
        self.at.append(at or [(0, 0)] * len(points))
        self.of.append([of] * len(points))
        self.seed.append(seed)
        self.old.append(old)
        self.lid.append(lid)

    def finish(self, name):
        if self.faces:
            mesh(name, self.verts, self.faces, self.materials, material_of=self.kind, uvs={'at': self.at, 'of': self.of},
                 values={'seed': self.seed, 'old': self.old, 'lid': self.lid})


class Wall:
    """One side of a house: u along it, out from it, z up."""

    def __init__(self, a, b):
        self.a = Vector((a[0], a[1], 0))
        d = Vector((b[0] - a[0], b[1] - a[1], 0))
        self.long = d.length or 1.0
        self.u = d / self.long
        self.out = Vector((self.u.y, -self.u.x, 0))

    def at(self, u, z, off=0.0):
        p = self.a + self.u * u + self.out * off
        return (p.x, p.y, z)

    def facing(self):
        mid = self.a + self.u * (self.long / 2)
        return self.out.dot(Vector((EYE.x, EYE.y, 0)) - mid) > 0

    def quad(self, b, u0, u1, z0, z1, off, material, **more):
        b.face([self.at(u0, z0, off), self.at(u1, z0, off), self.at(u1, z1, off), self.at(u0, z1, off)], material, **more)

    def box(self, b, u0, u1, z0, z1, off0, off1, material, **more):
        """A solid sticking out of the wall: front, top, bottom and both ends."""
        p = lambda u, z, o: self.at(u, z, o)
        b.face([p(u0, z0, off1), p(u1, z0, off1), p(u1, z1, off1), p(u0, z1, off1)], material, **more)
        b.face([p(u0, z1, off1), p(u1, z1, off1), p(u1, z1, off0), p(u0, z1, off0)], material, **more)
        b.face([p(u0, z0, off0), p(u1, z0, off0), p(u1, z0, off1), p(u0, z0, off1)], material, **more)
        b.face([p(u0, z0, off0), p(u0, z0, off1), p(u0, z1, off1), p(u0, z1, off0)], material, **more)
        b.face([p(u1, z0, off1), p(u1, z0, off0), p(u1, z1, off0), p(u1, z1, off1)], material, **more)


def inside(ring, x, y):
    result = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            result = not result
    return result


def box_mesh(name, w, d, h, material, bevel=0.0, z=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0, z + h / 2), verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=3, affect='EDGES')
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    return me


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


def put(me, place, scale=1.0, turn=0.0):
    """A copy that has to stand a certain way round."""
    ob = bpy.data.objects.new(me.name, me)
    ob.location = place
    ob.rotation_euler = (0, 0, turn)
    ob.scale = (scale, scale, scale)
    return link(ob)


RODS = {}  # material -> the rods of it, all in one mesh


def rod(a, b, radius, material, sides=5):
    a, b = Vector(a), Vector(b)
    d = b - a
    if material not in RODS:
        RODS[material] = bmesh.new()
    bmesh.ops.create_cone(RODS[material], cap_ends=True, segments=sides, radius1=radius, radius2=radius, depth=d.length,
                          matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())


def finish_rods():
    for material, bm in RODS.items():
        me = bpy.data.meshes.new(f'rods-{material.name}')
        bm.to_mesh(me)
        bm.free()
        me.materials.append(material)
        link(bpy.data.objects.new(me.name, me))


SCATTERED = {}  # mesh -> where its copies stand


def scatter(me, place, scale=1.0):
    """One of very many copies of a thing that may stand any way round: trees, lamp posts, far lamps."""
    SCATTERED.setdefault(me, []).append((tuple(place), scale))


def finish_scatter():
    """Each thing becomes one object that Blender draws again on every little square of a mesh, as large as the square."""
    for me, places in SCATTERED.items():
        verts, faces = [], []
        for (x, y, z), s in places:
            h, base = s / 2, len(verts)
            verts += [(x - h, y - h, z), (x + h, y - h, z), (x + h, y + h, z), (x - h, y + h, z)]
            faces.append((base, base + 1, base + 2, base + 3))
        squares = bpy.data.meshes.new(f'places-{me.name}')
        squares.from_pydata(verts, [], faces)
        squares.update()
        holder = link(bpy.data.objects.new(squares.name, squares))
        holder.instance_type = 'FACES'
        holder.use_instance_faces_scale = True
        holder.show_instancer_for_render = False
        one = link(bpy.data.objects.new(f'one-{me.name}', me))
        one.parent = holder


def lathe(place, r1, r2, height_, material, sides=16, turn=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r1, radius2=r2, depth=height_)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((place[0], place[1], place[2] + height_ / 2)) @ Matrix.Rotation(turn, 4, 'Z'), verts=bm.verts)
    me = bpy.data.meshes.new('lathe')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    return link(bpy.data.objects.new('lathe', me))


def block(place, w, d, h, material, turn=0.0):
    me = box_mesh('block', w, d, h, material)
    ob = bpy.data.objects.new('block', me)
    ob.location = place
    ob.rotation_euler = (0, 0, turn)
    return link(ob)


def gable(place, long, across, rise, material, turn=0.0):
    """A pitched roof, its ridge along the turn."""
    l, a = long / 2, across / 2
    points = [(-l, -a, 0), (l, -a, 0), (l, a, 0), (-l, a, 0), (-l, 0, rise), (l, 0, rise)]
    where = Matrix.Translation(place) @ Matrix.Rotation(turn, 4, 'Z')
    faces = [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4)]
    uvs = [[(points[i][0], points[i][2] * 2.2 + abs(points[i][1])) for i in f] for f in faces]
    mesh('gable', [tuple(where @ Vector(p)) for p in points], faces, [material], uvs={'at': uvs},
         values={'seed': [17.0] * 4, 'old': [1.0] * 4})


near_grid = CITY['near']


def height(x, y):
    g = near_grid
    u, v = (x - g['x0']) / g['step'], (y - g['y0']) / g['step']
    i, j = max(0, min(g['nx'] - 2, int(u))), max(0, min(g['ny'] - 2, int(v)))
    a, b = u - i, v - j
    at = lambda p, q: g['z'][q * g['nx'] + p]
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b


def ground(name, grid, material):
    nx, ny = grid['nx'], grid['ny']
    verts = [(grid['x0'] + (i % nx) * grid['step'], grid['y0'] + (i // nx) * grid['step'], z) for i, z in enumerate(grid['z'])]
    faces = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]
    mesh(name, verts, faces, [material], smooth=True)


# ---------------------------------------------------------------------------- houses

WALL_NEAR = walls_near()
TILES, METAL, FLAT = tiles(), metal_roof(), flat_roof()
FRAMES = [plain('frame-white', '#e6dfd2', 0.5), plain('frame-brown', '#5a3b2a', 0.6), plain('frame-green', '#3f5a48', 0.6), plain('frame-blue', '#47647a', 0.6)]
GLASS_DARK = plain('glass-dark', '#1a2533', 0.04, 0.0)
PANES = [pane(f'pane-{i}', c, s) for i, (c, s) in enumerate((
    ('#ffb566', 3.0), ('#ffc884', 2.2), ('#ffd9a0', 2.6), ('#ff9f47', 2.0), ('#ffe8c2', 3.2), ('#ff8f38', 1.4), ('#ffcf8a', 1.2), ('#cfe0ff', 1.8),
))]
SHOPS = [pane(f'shop-{i}', c, s) for i, (c, s) in enumerate((('#ffe2b0', 4.2), ('#fff1d8', 3.6), ('#ffc46e', 3.8), ('#bfe6ff', 3.0)))]
CORNICE = plain('cornice', '#d8ccb8', 0.75)
STONE_BASE = plain('stone-base', '#5d564e', 0.9)
BALCONY = [plain(f'balcony-{i}', c, 0.62) for i, c in enumerate(('#2f6f78', '#e9e2d0', '#6b442c', '#355844', '#3d5c86', '#8d5a3b'))]
AWNING = [plain(f'awning-{i}', c, 0.8, glow=c, strength=0.3) for i, c in enumerate(('#9b3b2c', '#2f5b4a', '#c58a2e', '#34496b'))]
ROOF_THINGS = [plain('unit-grey', '#9a9c9e', 0.5, 0.4), plain('tank', '#6f7b84', 0.35, 0.6), plain('chimney', '#8a5744', 0.9)]


def window(b, wall, u0, z0, w, h, frame, rng, lit, mullion=True):
    """One window on a wall: the pane, its frame, and a sill."""
    if lit:
        material = PANES[rng.randrange(len(PANES))]
        lid = float(rng.randint(1, 179))
    else:
        material, lid = GLASS_DARK, 0.0
    wall.quad(b, u0, u0 + w, z0, z0 + h, 0.03, material, at=[(0, 0), (1, 0), (1, 1), (0, 1)], lid=lid)
    t = 0.09
    for a0, a1, c0, c1 in ((u0 - t, u0 + w + t, z0 + h, z0 + h + t), (u0 - t, u0, z0, z0 + h), (u0 + w, u0 + w + t, z0, z0 + h)):
        wall.quad(b, a0, a1, c0, c1, 0.06, frame)
    if mullion:
        wall.quad(b, u0 + w / 2 - 0.03, u0 + w / 2 + 0.03, z0, z0 + h, 0.05, frame)
        wall.quad(b, u0, u0 + w, z0 + h * 0.66, z0 + h * 0.66 + 0.05, 0.05, frame)
    wall.box(b, u0 - 0.14, u0 + w + 0.14, z0 - 0.1, z0, 0.0, 0.16, CORNICE)


def balcony(b, wall, u0, u1, z, paint):
    """A gallery along the floor, as many houses of the old town have them."""
    wall.box(b, u0, u1, z - 0.14, z, 0.0, 1.05, paint)
    wall.box(b, u0, u1, z + 0.95, z + 1.02, 0.98, 1.05, paint)
    u = u0 + 0.05
    while u < u1:
        wall.quad(b, u, u + 0.06, z, z + 0.95, 1.02, paint)
        u += 0.3
    posts = max(2, int((u1 - u0) / 2.4) + 1)
    for k in range(posts):
        at = u0 + (u1 - u0 - 0.12) * k / (posts - 1)
        wall.box(b, at, at + 0.12, z, z + 2.9, 0.9, 1.02, paint)
    wall.box(b, u0, u1, z + 2.72, z + 2.9, 0.9, 1.02, paint)


def square(b, x, y, z, w, d, h, material):
    """An upright box on a roof."""
    pts = [(x - w / 2, y - d / 2), (x + w / 2, y - d / 2), (x + w / 2, y + d / 2), (x - w / 2, y + d / 2)]
    for i in range(4):
        (ax, ay), (bx, by) = pts[i], pts[(i + 1) % 4]
        b.face([(ax, ay, z), (bx, by, z), (bx, by, z + h), (ax, ay, z + h)], material)
    b.face([(px, py, z + h) for px, py in pts], material)


def near_house(b, house):
    ring = [tuple(p) for p in house['ring']]
    z, h, seed, old = house['z'], house['h'], house['seed'], house['old']
    rng = random.Random(int(seed * 977) + len(ring))
    top = z + h
    floors = max(1, int((h - 0.4) / 3.1))
    share = 0.12 + rng.random() * 0.46
    frame = FRAMES[0] if rng.random() < 0.55 else FRAMES[1 + rng.randrange(3)]
    paint = BALCONY[rng.randrange(len(BALCONY))]
    shops = rng.random() < 0.55
    galleries = old and floors >= 2 and rng.random() < 0.62
    for i in range(len(ring)):
        a, c = ring[i], ring[(i + 1) % len(ring)]
        wall = Wall(a, c)
        b.face([(a[0], a[1], z - 3), (c[0], c[1], z - 3), (c[0], c[1], top), (a[0], a[1], top)], WALL_NEAR,
               at=[(0, -3), (wall.long, -3), (wall.long, h), (0, h)], seed=seed, old=old)
        if not wall.facing() or wall.long < 2.2:
            continue
        count = int((wall.long - 0.5) / 2.25)
        if count < 1:
            continue
        cell = 2.25
        margin = (wall.long - count * cell) / 2
        gallery = galleries and wall.long > 5.0 and rng.random() < 0.72
        for f in range(floors):
            base = z + f * 3.1
            if f == 0 and shops:
                k = 0
                while k < count:
                    wide = 2 if k + 1 < count and rng.random() < 0.6 else 1
                    u0 = margin + k * cell + 0.22
                    w = wide * cell - 0.44
                    lit = rng.random() < 0.72
                    material = SHOPS[rng.randrange(len(SHOPS))] if lit else GLASS_DARK
                    wall.quad(b, u0, u0 + w, base + 0.25, base + 2.45, 0.04, material, at=[(0, 0), (1, 0), (1, 1), (0, 1)],
                              lid=float(rng.randint(1, 179)) if lit else 0.0)
                    for q in range(1, int(w / 0.9) + 1):
                        x = u0 + w * q / (int(w / 0.9) + 1)
                        wall.quad(b, x - 0.03, x + 0.03, base + 0.25, base + 2.45, 0.06, frame)
                    wall.quad(b, u0 - 0.1, u0 + w + 0.1, base + 2.45, base + 2.58, 0.07, frame)
                    if rng.random() < 0.45:
                        aw = AWNING[rng.randrange(len(AWNING))]
                        b.face([wall.at(u0 - 0.1, base + 2.95, 0.05), wall.at(u0 + w + 0.1, base + 2.95, 0.05),
                                wall.at(u0 + w + 0.1, base + 2.45, 1.15), wall.at(u0 - 0.1, base + 2.45, 1.15)], aw)
                    k += wide
                continue
            for k in range(count):
                u0 = margin + k * cell + (cell - 1.05) / 2
                window(b, wall, u0, base + 0.92, 1.05, 1.55, frame, rng, rng.random() < share, mullion=from_eye(*a) < 280)
            if gallery and f >= 1:
                balcony(b, wall, margin * 0.5 + 0.1, wall.long - margin * 0.5 - 0.1, base + 0.12, paint)
        wall.box(b, -0.12, wall.long + 0.12, top - 0.32, top + 0.05, 0.0, 0.28, CORNICE)
        if floors >= 3 and not old:
            wall.box(b, 0, wall.long, z + 3.05, z + 3.2, 0.0, 0.14, CORNICE)
    cx, cy = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
    area = abs(sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]))) / 2
    pitched = (old or area < 240) and len(ring) <= 10 and inside(ring, cx, cy)
    if pitched:
        rise = min(3.6, 0.26 * math.sqrt(area))
        material = METAL if rng.random() < 0.3 else TILES
        apex = Vector((cx, cy, top + rise))
        for i in range(len(ring)):
            (ax, ay), (bx, by) = ring[i], ring[(i + 1) % len(ring)]
            p = Vector((cx + (ax - cx) * 1.1, cy + (ay - cy) * 1.1, top - 0.1))
            q = Vector((cx + (bx - cx) * 1.1, cy + (by - cy) * 1.1, top - 0.1))
            edge = (q - p).normalized()
            along = (apex - p).dot(edge)
            slope = (apex - p - edge * along).length
            b.face([tuple(p), tuple(q), tuple(apex)], material, at=[(0, 0), ((q - p).length, 0), (along, slope)], seed=seed, old=1)
        for _ in range(rng.randrange(3)):
            k = rng.uniform(0.25, 0.6)
            ax, ay = ring[rng.randrange(len(ring))]
            x, y = cx + (ax - cx) * k, cy + (ay - cy) * k
            square(b, x, y, top, 0.55, 0.55, rise * (1 - k) + 0.9, ROOF_THINGS[2])
    else:
        for tri in tessellate_polygon([[Vector((x, y, top - 0.05)) for x, y in ring]]):
            pts = [(ring[i][0], ring[i][1], top - 0.05) for i in tri]
            b.face(pts, FLAT, seed=seed)
        for i in range(len(ring)):
            wall = Wall(ring[i], ring[(i + 1) % len(ring)])
            wall.box(b, 0, wall.long, top, top + 0.55, -0.28, 0.0, CORNICE)
        for _ in range(min(9, int(area / 45))):
            for _try in range(6):
                x, y = cx + rng.uniform(-1, 1) * math.sqrt(area) * 0.4, cy + rng.uniform(-1, 1) * math.sqrt(area) * 0.4
                if inside(ring, x, y):
                    kind = rng.random()
                    if kind < 0.6:
                        square(b, x, y, top, 0.9, 0.7, 0.7, ROOF_THINGS[0])
                    elif kind < 0.82:
                        square(b, x, y, top, 1.5, 1.5, 1.4, ROOF_THINGS[1])
                    else:
                        square(b, x, y, top, 2.6, 2.6, 2.4, CORNICE)
                    break


def far_houses(list_):
    b = Builder()
    for house in list_:
        ring = [tuple(p) for p in house['ring']]
        z, h, seed, old = house['z'], house['h'], house['seed'], house['old']
        top = z + h
        for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
            long = math.hypot(bx - ax, by - ay)
            n = int((long - 0.8) / 2.5)
            margin = (long - n * 2.5) / 2
            u0, u1 = -margin / 2.5, (long - margin) / 2.5
            b.face([(ax, ay, z - 3), (bx, by, z - 3), (bx, by, top), (ax, ay, top)], WALL_FAR,
                   at=[(u0, -3), (u1, -3), (u1, h), (u0, h)], of=(n, h), seed=seed, old=old)
        cx, cy = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
        area = abs(sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]))) / 2
        if (old or area < 220) and len(ring) <= 10 and inside(ring, cx, cy):
            apex = (cx, cy, top + min(3.4, 0.22 * math.sqrt(area)))
            for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
                eave = [(cx + (ax - cx) * 1.07, cy + (ay - cy) * 1.07, top - 0.15), (cx + (bx - cx) * 1.07, cy + (by - cy) * 1.07, top - 0.15), apex]
                b.face(eave, ROOF_FAR, seed=seed, old=old)
        else:
            points = [Vector((x, y, top)) for x, y in ring]
            for tri in tessellate_polygon([points]):
                b.face([tuple(points[i]) for i in tri], ROOF_FAR, seed=seed, old=old)
            if area > 260:
                s = min(5.0, math.sqrt(area) * 0.18)
                square(b, cx, cy, top, s * 2, s * 2, 3, ROOF_FAR)
    b.finish('houses-far')


def houses(list_):
    near, far = Builder(), []
    for house in list_:
        ring = house['ring']
        x, y = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
        if from_eye(x, y) < FULL:
            near_house(near, house)
        else:
            far.append(house)
    near.finish('houses-near')
    far_houses(far)
    print('HOUSES near', len(list_) - len(far), 'faces', len(near.faces))


# ---------------------------------------------------------------------------- trees


def foliage(name, color):
    n = Nodes(name)
    where = n.position()
    base = lin(color)
    n.wire(n.mix(n.spread(n.cloud(where, 0.9, 3), 0.35, 0.65), (*(c * 0.65 for c in base), 1), (*(c * 1.25 for c in base), 1)), n.bsdf.inputs['Base Color'])
    n.bsdf.inputs['Roughness'].default_value = 0.55
    n.glow((*base, 1), n.math('MULTIPLY', n.lamps(), 0.07))
    return n.material


LEAVES = [foliage(f'leaf-{i}', c) for i, c in enumerate(('#3f5a32', '#55702f', '#38573c', '#6a7430'))]
BARK = plain('bark', '#4a372a', 0.95)


def crown(name, seed, leaves, size, material):
    """A head of leaves, each a little blade of its own."""
    rng = random.Random(seed)
    verts, faces = [], []
    lumps = [Vector((rng.uniform(-0.55, 0.55), rng.uniform(-0.55, 0.55), rng.uniform(-0.45, 0.65))) for _ in range(9)]
    for i in range(leaves):
        centre = lumps[i % len(lumps)]
        while True:
            d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
            if 0.1 < d.length <= 1:
                break
        p = centre + d.normalized() * (0.28 + 0.24 * rng.random() ** 0.4)
        normal = (d.normalized() + Vector((rng.uniform(-0.7, 0.7), rng.uniform(-0.7, 0.7), rng.uniform(0.0, 1.1)))).normalized()
        t = normal.orthogonal().normalized()
        t.rotate(Matrix.Rotation(rng.uniform(0, math.tau), 3, normal))
        s = normal.cross(t)
        k = size * rng.uniform(0.7, 1.3)
        base = len(verts)
        verts.extend([tuple(p + t * k), tuple(p + s * k * 0.55), tuple(p - t * k), tuple(p - s * k * 0.55)])
        faces.append((base, base + 1, base + 2, base + 3))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    me.update()
    return me


FINE = [crown(f'crown-{i}', 100 + i, 2600, 0.085, LEAVES[i % 4]) for i in range(5)]
ROUGH = [crown(f'crown-far-{i}', 200 + i, 240, 0.27, LEAVES[i % 4]) for i in range(5)]


def trunk_mesh():
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=7, radius1=0.11, radius2=0.06, depth=1.5)
    bmesh.ops.translate(bm, vec=(0, 0, -0.75), verts=bm.verts)
    me = bpy.data.meshes.new('trunk')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(BARK)
    return me


TRUNK = trunk_mesh()


def tree(x, y, z, r, rng):
    near = from_eye(x, y) < 520
    scatter((FINE if near else ROUGH)[rng.randrange(5)], (x, y, z + r * 1.35), r)
    if near:
        scatter(TRUNK, (x, y, z + r * 1.15), r)


# ---------------------------------------------------------------------------- lamps

POLE = plain('pole', '#2a2e31', 0.4, 0.7)


def post_mesh(tall):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.09, radius2=0.06, depth=tall)
    bmesh.ops.translate(bm, vec=(0, 0, tall / 2), verts=bm.verts)
    me = bpy.data.meshes.new('post')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(POLE)
    return me


def point(name, color, power, radius=0.22):
    light = bpy.data.lights.new(name, 'POINT')
    light.color, light.energy, light.shadow_soft_size = color, power, radius
    return light


STREET_LIGHT = point('street-light', (1.0, 0.56, 0.2), 2100.0)
WHITE_LIGHT = point('white-light', (0.86, 0.92, 1.0), 1100.0)
PARK_LIGHT = point('park-light', (1.0, 0.72, 0.38), 260.0, 0.16)
POSTS = {'street': post_mesh(6.4), 'park': post_mesh(3.2)}
HEADS = {
    'sodium': ball('head-sodium', 0.24, sodium), 'warm': ball('head-warm', 0.24, warm), 'white': ball('head-white', 0.26, white),
    'park': ball('head-park', 0.2, warm),
}
FAR_LAMP = {'sodium': ball('lamp', 0.55, far_sodium), 'warm': ball('lamp-warm', 0.55, far_warm), 'white': ball('lamp-white', 0.65, far_white)}


def lamp(x, y, z, kind, tall=6.4, lit=True):
    """A lamp on its post. Near ones throw real light on what is around them."""
    scatter(POSTS['street' if tall > 4 else 'park'], (x, y, z))
    scatter(HEADS[kind], (x, y, z + tall))
    if lit:
        data = PARK_LIGHT if tall <= 4 else WHITE_LIGHT if kind == 'white' else STREET_LIGHT
        ob = bpy.data.objects.new('light', data)
        ob.location = (x, y, z + tall - 0.35)
        LIGHTS.append(link(ob))


# ---------------------------------------------------------------------------- the city

clock('materials')
ground('near', CITY['near'], soil())
ground('far', CITY['far'], soil())

water = river()
for ring in CITY['rivers']:
    points = [Vector((x, y, 0.0)) for x, y in ring[:-1]]
    tris = tessellate_polygon([points])
    mesh('water', [tuple(p) for p in points], [tuple(t) for t in tris], [water])
SHORES = [[tuple(p) for p in ring[:-1]] for ring in CITY['rivers']]
wet = lambda x, y: any(inside(ring, x, y) for ring in SHORES)

station = SITES['station']
houses(CITY['houses'] + [{
    'ring': [[station[0] - 17, station[1] - 8], [station[0] + 17, station[1] - 8], [station[0] + 17, station[1] + 8], [station[0] - 17, station[1] + 8]],
    'z': station[2], 'h': 16, 'seed': 912, 'old': 1,
}])

clock('houses')

# ---- streets, pavements, lanes

ASPHALT = street()
PAVE = paving('pave', '#8d857a', '#7b7368', 0.45)
PROMENADE = paving('promenade', '#b3a48e', '#9d907d', 0.6)
PATHS = paving('paths', '#a2968a', '#8c8174', 0.35)
LINE = plain('lane-line', '#d9d6cc', 0.6)

def bridge_ends():
    """Where the Bridge of Peace starts and ends, from the way that crosses the river there."""
    bx, by, _ = SITES['bridge']
    spans = [r['points'] for r in CITY['streets'] if len(r['points']) > 2 and r['points'][len(r['points']) // 2][2] >= 9]
    spans = [p for p in spans if math.dist(p[len(p) // 2][:2], (bx, by)) < 90]
    if spans:
        line = max(spans, key=lambda p: math.dist(p[0][:2], p[-1][:2]))
        a, b = Vector((*line[0][:2], 0)), Vector((*line[-1][:2], 0))
    else:
        a, b = Vector((bx - 70, by - 18, 0)), Vector((bx + 70, by + 18, 0))
    axis = (b - a).normalized()
    return (a + b) / 2 - axis * 78, (a + b) / 2 + axis * 78


def off_line(p, a, b):
    """How far a point is from the stretch between two others, seen from above."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / ((dx * dx + dy * dy) or 1)))
    return math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t)


BRIDGE_ENDS = bridge_ends()
# The map has the bridge as a flat path at one height: bridge() builds the real one, its deck an arch.
CITY['streets'] = [r for r in CITY['streets'] if sum(off_line(p, *BRIDGE_ENDS) < 6 for p in r['points']) <= 0.6 * len(r['points'])]

road_b = Builder()
walk_lines, car_lines = [], []  # (how busy, points)
glows, road_verts, road_faces = [], [], []
for road in CITY['streets']:
    points, width = road['points'], road['width']
    kind = road.get('kind', '')
    foot = width < 4 or kind == 'pedestrian'
    near = min(from_eye(p[0], p[1]) for p in points) < FULL
    half = width / 2
    normals = []
    for i, (x, y, z) in enumerate(points):
        ax, ay, _ = points[max(0, i - 1)]
        bx, by, _ = points[min(len(points) - 1, i + 1)]
        d = math.hypot(bx - ax, by - ay) or 1
        normals.append((-(by - ay) / d, (bx - ax) / d))
    offset = lambda i, k, lift: (points[i][0] + normals[i][0] * k, points[i][1] + normals[i][1] * k, points[i][2] + lift)
    if foot and near:
        for i in range(len(points) - 1):
            road_b.face([offset(i, -half, 0.75), offset(i + 1, -half, 0.75), offset(i + 1, half, 0.75), offset(i, half, 0.75)], PATHS)
    else:
        base = len(road_verts)
        for i in range(len(points)):
            road_verts.append(offset(i, half, 0.7))
            road_verts.append(offset(i, -half, 0.7))
        for i in range(len(points) - 1):
            k = base + i * 2
            road_faces.append((k + 1, k + 3, k + 2, k))
            glows.append(0.0 if not road['lit'] else 0.035 if near else 0.06 + 0.035 * max(0, width - 6))
    if near and not foot and width >= 6:
        for side in (-1, 1):
            for i in range(len(points) - 1):
                if wet(points[i][0] + normals[i][0] * side * (half + 2.6), points[i][1] + normals[i][1] * side * (half + 2.6)):
                    continue
                road_b.face([offset(i, side * half, 0.92), offset(i + 1, side * half, 0.92), offset(i + 1, side * (half + 2.4), 0.92),
                             offset(i, side * (half + 2.4), 0.92)], PAVE)
                road_b.face([offset(i, side * half, 0.7), offset(i + 1, side * half, 0.7), offset(i + 1, side * half, 0.92), offset(i, side * half, 0.92)], CORNICE)
        if width >= 10:
            for i in range(0, len(points) - 1):
                if i % 2 == 0:
                    road_b.face([offset(i, -0.09, 0.74), offset(i + 1, -0.09, 0.74), offset(i + 1, 0.09, 0.74), offset(i, 0.09, 0.74)], LINE)
road_b.finish('pavements')
mesh('streets', road_verts, road_faces, [ASPHALT], values={'glow': glows})

# ---- street lamps, turn about left and right

count = 0
for road in CITY['streets']:
    if not road['lit']:
        continue
    points, gap, side = road['points'], 27 if road['width'] >= 9 else 33, 1
    carry = random.random() * gap
    for (ax, ay, az), (bx, by, bz) in zip(points, points[1:]):
        long = math.hypot(bx - ax, by - ay) or 1
        s = carry
        while s < long:
            k = s / long
            off = (road['width'] / 2 + 0.6) * side
            x, y, z = ax + (bx - ax) * k - (by - ay) / long * off, ay + (by - ay) * k + (bx - ax) / long * off, az + (bz - az) * k
            kind = 'white' if road['width'] >= 12 and random.random() < 0.45 else 'warm' if random.random() < 0.3 else 'sodium'
            if from_eye(x, y) < FULL:
                if not wet(x, y):
                    lamp(x, y, z + 0.8, kind)
                    count += 1
            else:
                scatter(FAR_LAMP[kind], (x, y, z + 6.5))
            side = -side
            s += gap
        carry = s - long
print('LAMPS near', count)

distant = [FAR_LAMP['sodium'], FAR_LAMP['white'], FAR_LAMP['warm']]
for x, y, z in CITY['lamps']:
    scatter(distant[random.choice((0, 0, 0, 1, 2, 2))], (x, y, z), random.uniform(0.6, 1.25))

clock('streets and lamps')

# ---- the promenade along this bank of the river

RAIL = plain('rail-dark', '#32383b', 0.35, 0.8)
bench_seat = box_mesh('bench-seat', 2.0, 0.55, 0.12, plain('bench-wood', '#7a5034', 0.6), 0.02, 0.42)
bench_back = box_mesh('bench-back', 2.0, 0.08, 0.5, plain('bench-wood-2', '#6b452d', 0.6), 0.02, 0.62)
walked = 0.0
promenade_lines = []
for ring in SHORES:
    for i in range(len(ring)):
        (ax, ay), (bx, by) = ring[i], ring[(i + 1) % len(ring)]
        mx, my = (ax + bx) / 2, (ay + by) / 2
        long = math.hypot(bx - ax, by - ay)
        if long < 1 or from_eye(mx, my) > 360 or mx < -5:
            continue
        nx, ny = -(by - ay) / long, (bx - ax) / long
        if inside(ring, mx + nx * 2, my + ny * 2):
            nx, ny = -nx, -ny
        if wet(mx + nx * 6, my + ny * 6):
            continue
        z = 1.55
        q = lambda x, y, k, h=z: (x + nx * k, y + ny * k, h)
        mesh('promenade', [q(ax, ay, 0.4), q(bx, by, 0.4), q(bx, by, 8.5), q(ax, ay, 8.5)], [(0, 1, 2, 3)], [PROMENADE])
        mesh('quay', [q(ax, ay, 0.4, -2), q(bx, by, 0.4, -2), q(bx, by, 0.4), q(ax, ay, 0.4)], [(0, 1, 2, 3)], [STONE_BASE])
        rod(q(ax, ay, 0.8, z + 1.05), q(bx, by, 0.8, z + 1.05), 0.06, RAIL)
        rod(q(ax, ay, 0.8, z + 0.55), q(bx, by, 0.8, z + 0.55), 0.035, RAIL)
        for k in range(int(long / 2.2) + 1):
            t = k * 2.2 / long
            rod(q(ax + (bx - ax) * t, ay + (by - ay) * t, 0.8, z), q(ax + (bx - ax) * t, ay + (by - ay) * t, 0.8, z + 1.08), 0.05, RAIL)
        s = (-walked) % 15.0
        while s < long:
            t = s / long
            lamp(ax + (bx - ax) * t + nx * 7.6, ay + (by - ay) * t + ny * 7.6, z, 'park', tall=3.3)
            if int((walked + s) / 15.0) % 2 == 0:
                turn = math.atan2(by - ay, bx - ax)
                put(bench_seat, (ax + (bx - ax) * t + nx * 6.6 + (bx - ax) / long * 4, ay + (by - ay) * t + ny * 6.6 + (by - ay) / long * 4, z), turn=turn)
                put(bench_back, (ax + (bx - ax) * t + nx * 6.95 + (bx - ax) / long * 4, ay + (by - ay) * t + ny * 6.95 + (by - ay) / long * 4, z), turn=turn)
            s += 15.0
        walked += long
        for k in (3.2, 5.0):
            promenade_lines.append((k, q(ax, ay, k), q(bx, by, k)))

clock('promenade')

# The promenade is walked along its whole length, not one short stretch of bank at a time.
for lane in (3.2, 5.0):
    chain = []
    for k, a, b in promenade_lines:
        if k != lane:
            continue
        if chain and math.dist(chain[-1], a) > 4:
            walk_lines.append((1.6, chain))
            chain = []
        chain += ([a] if not chain else []) + [b]
    if len(chain) > 1:
        walk_lines.append((1.6, chain))

# ---- where people walk and cars drive
#
# The map has its streets in short pieces, cut at every corner. Followed one by one, a car would come out of nothing in
# the middle of a street and go back into it fifty metres on. So the pieces are joined end to end first.


def joined(pieces, sharpest):
    """
    Each piece is (points, width at each point, one way only). Those that carry on from one another are made one, the
    straightest first, unless the turn would be sharper than `sharpest` degrees. A one-way piece is taken the way it
    is driven.
    """
    node = lambda p: (round(p[0] * 2), round(p[1] * 2))
    heading = lambda a, b: math.atan2(b[1] - a[1], b[0] - a[0])
    ends = {}
    for i, (points, _, _) in enumerate(pieces):
        ends.setdefault(node(points[0]), []).append((i, False))
        ends.setdefault(node(points[-1]), []).append((i, True))
    used = [False] * len(pieces)

    def grow(points, widths, one, backwards):
        """Adds pieces after the last point as long as one carries on. `backwards`: the way is held end first."""
        while True:
            was = heading(points[-2], points[-1])
            best, turn = None, math.radians(sharpest)
            for i, at_end in ends.get(node(points[-1]), ()):
                if used[i] or pieces[i][2] != one or (one and at_end != backwards):
                    continue
                p, w, _ = pieces[i]
                p, w = (p[::-1], w[::-1]) if at_end else (p, w)
                bend = abs((heading(p[0], p[1]) - was + math.pi) % math.tau - math.pi)
                if bend < turn:
                    best, turn = (i, p, w), bend
            if not best:
                return
            i, p, w = best
            used[i] = True
            points += p[1:]
            widths += w[1:]

    out = []
    for i in sorted(range(len(pieces)), key=lambda i: -sum(math.dist(a[:2], b[:2]) for a, b in zip(pieces[i][0], pieces[i][0][1:]))):
        if used[i]:
            continue
        used[i] = True
        points, widths, one = list(pieces[i][0]), list(pieces[i][1]), pieces[i][2]
        grow(points, widths, one, False)
        points.reverse()
        widths.reverse()
        grow(points, widths, one, True)
        points.reverse()
        widths.reverse()
        out.append((points, widths, one))
    return out


def beside(points, widths, share, extra, lift):
    """The way moved to its right, by a share of the street's width and so many metres more, and lifted onto it."""
    out = []
    for i, (x, y, z) in enumerate(points):
        ax, ay, _ = points[max(0, i - 1)]
        bx, by, _ = points[min(len(points) - 1, i + 1)]
        d = math.hypot(bx - ax, by - ay) or 1
        off = widths[i] * share + extra
        out.append((x + (by - ay) / d * off, y - (bx - ax) / d * off, z + lift))
    return out


def pieces_of(roads, one=True):
    return [(r['points'], [r['width']] * len(r['points']), r.get('oneway', 0) if one else 0) for r in roads if len(r['points']) > 1]


on_foot = lambda r: r['width'] < 4 or r.get('kind') == 'pedestrian'
close = lambda r, reach: min(from_eye(p[0], p[1]) for p in r['points']) < reach
DRIVEN = [r for r in CITY['streets'] if r['width'] >= 7 and not on_foot(r)]

# Cars keep to the right: a lane each way, or the one lane of a one-way street.
for points, widths, one in joined(pieces_of([r for r in DRIVEN if close(r, 900)]), 100):
    busy = min(1.0, 0.25 + 0.06 * sum(widths) / len(widths))
    car_lines.append((busy, beside(points, widths, 0.25, 0.0, 0.75)))
    if not one:
        car_lines.append((busy, beside(points[::-1], widths[::-1], 0.25, 0.0, 0.75)))

# Footways, then the pavements of both sides of the wider streets.
for kind_, busy in (('pedestrian', 1.0), ('other', 0.45)):
    of_kind = [r for r in CITY['streets'] if on_foot(r) and r.get('kind') != 'steps' and (r.get('kind') == 'pedestrian') == (kind_ == 'pedestrian')]
    for points, _, _ in joined(pieces_of([r for r in of_kind if close(r, FULL)], one=False), 100):
        walk_lines.append((busy, [(x, y, z + 0.8) for x, y, z in points]))
for points, widths, _ in joined(pieces_of([r for r in CITY['streets'] if not on_foot(r) and r['width'] >= 6 and close(r, FULL)], one=False), 100):
    for side in (-1, 1):
        way = (points, widths) if side > 0 else (points[::-1], widths[::-1])
        walk_lines.append((0.7, beside(*way, 0.5, 1.3, 0.95)))

# Where the cars are, in squares of 25 m, to keep the walkers out of their way.
CARRIAGE = {}
for road in DRIVEN:
    half = road['width'] / 2
    for (ax, ay, _), (bx, by, _) in zip(road['points'], road['points'][1:]):
        for cx in range(int((min(ax, bx) - half) // 25), int((max(ax, bx) + half) // 25) + 1):
            for cy in range(int((min(ay, by) - half) // 25), int((max(ay, by) + half) // 25) + 1):
                CARRIAGE.setdefault((cx, cy), []).append(((ax, ay), (bx, by), half))


def in_traffic(p, along):
    """Going this way from here, somebody would walk among the cars. Crossing the street is all right."""
    for a, b, half in CARRIAGE.get((int(p[0] // 25), int(p[1] // 25)), ()):
        if off_line(p, a, b) < half - 0.2:
            d = math.dist(a, b) or 1
            if abs((b[0] - a[0]) / d * along[0] + (b[1] - a[1]) / d * along[1]) > 0.8:
                return True
    return False


def clear_parts(busy, line):
    """The parts of a walk that keep out of the traffic and out of the river."""
    dense = [line[0]]
    for a, b in zip(line, line[1:]):
        n = max(1, int(math.dist(a[:2], b[:2]) / 2.0))
        dense += [tuple(a[k] + (b[k] - a[k]) * i / n for k in range(3)) for i in range(1, n + 1)]
    parts, run = [], []
    for i, p in enumerate(dense + [None]):
        clear = p is not None
        if clear:
            a, b = dense[max(0, i - 1)], dense[min(len(dense) - 1, i + 1)]
            d = math.dist(a[:2], b[:2]) or 1
            # Bridges stand well over the water.
            clear = not in_traffic(p, ((b[0] - a[0]) / d, (b[1] - a[1]) / d)) and not (p[2] < 5 and wet(p[0], p[1]))
        if clear:
            run.append(p)
            continue
        if len(run) > 6:
            parts.append((busy, run))
        run = []
    return parts


walk_lines = [part for busy, line in walk_lines for part in clear_parts(busy, line)]
print('WAYS walk', len(walk_lines), 'drive', len(car_lines))

# ---- lamps set into the quay across the river

quay_lamp = ball('quay-lamp', 0.16, plain('quay-light', '#1c1408', glow='#ffb860', strength=38))
for ring in SHORES:
    walked_ = 0.0
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        long = math.hypot(bx - ax, by - ay)
        if long < 1 or (ax + bx) / 2 > -5 or from_eye((ax + bx) / 2, (ay + by) / 2) > 520:
            walked_ += long
            continue
        s = (-walked_) % 9.0
        while s < long:
            scatter(quay_lamp, (ax + (bx - ax) * s / long, ay + (by - ay) * s / long, 0.95))
            s += 9.0
        walked_ += long

# ---- trees: in the streets and on the hill, and Rike park on this side of the river

rng = random.Random(7)
for x, y, z, r in CITY['trees']:
    tree(x, y, z, r, rng)

planted = 0
for i in range(2600):
    x, y = rng.uniform(10, 330), rng.uniform(-330, 190)
    if height(x, y) < 1.4 or wet(x, y) or wet(x - 12, y) or wet(x - 6, y - 6):
        continue
    if from_eye(x, y) < 38:
        continue
    # Trees stand in groups.
    if math.sin(x * 0.071) * math.sin(y * 0.063) + math.sin((x + y) * 0.033) * 0.5 < 0.2:
        if i % 9 == 0:
            lamp(x, y, height(x, y), 'park', tall=3.2, lit=from_eye(x, y) < FULL)
        continue
    r = rng.uniform(1.6, 3.2)
    tree(x, y, height(x, y), r, rng)
    planted += 1
for road in CITY['streets']:
    if road['width'] >= 4:
        continue
    carry = 0.0
    for (ax, ay, az), (bx, by, bz) in zip(road['points'], road['points'][1:]):
        long = math.hypot(bx - ax, by - ay) or 1
        carry += long
        if carry >= 13 and 5 < bx < 345 and -345 < by < 215 and height(bx, by) > 1.3 and not wet(bx, by):
            lamp(bx + 1.6, by, max(bz, height(bx, by)) + 0.3, 'park', tall=3.2, lit=from_eye(bx, by) < FULL)
            carry = 0.0
# Low bushes, in rows and clumps, and small lights beside the paths.
bush = crown('bush', 300, 700, 0.12, foliage('leaf-bush', '#4a6433'))
for i in range(1500):
    x, y = rng.uniform(10, 300), rng.uniform(-300, 170)
    if height(x, y) < 1.4 or wet(x, y) or wet(x - 8, y) or math.sin(x * 0.11 + 2.0) * math.sin(y * 0.13) < 0.45:
        continue
    r = rng.uniform(0.45, 0.95)
    scatter(bush, (x, y, height(x, y) + r * 0.6), r)
bollard = ball('bollard', 0.11, plain('bollard-light', '#1c1408', glow='#ffd9a0', strength=22))
for road in CITY['streets']:
    if road['width'] >= 4:
        continue
    carry = 0.0
    for (ax, ay, az), (bx, by, bz) in zip(road['points'], road['points'][1:]):
        long = math.hypot(bx - ax, by - ay) or 1
        while carry < long:
            x, y = ax + (bx - ax) * carry / long - (by - ay) / long * 1.5, ay + (by - ay) * carry / long + (bx - ax) / long * 1.5
            if 5 < x < 300 and -300 < y < 170 and height(x, y) > 1.3 and not wet(x, y):
                scatter(bollard, (x, y, max(az, height(x, y)) + 0.75))
            carry += 4.5
        carry -= long
print('PARK', planted)

clock('trees')

# ---------------------------------------------------------------------------- what people know it by

steel = plain('steel', '#8d9499', roughness=0.45, metallic=0.7, glow='#ffd9b0', strength=0.14)
steel_red = plain('steel-red', '#9c3a2c', roughness=0.5, metallic=0.4, glow='#ff6a4a', strength=0.3)
dark_roof = plain('dark-roof', '#5b4038', glow='#ff9a50', strength=0.12)
gilt = plain('gilt', '#caa04a', roughness=0.3, metallic=1.0, glow='#ffc25a', strength=0.4)
BEACONS = []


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
    # The red lamps at the top blink in the browser, so only their places are kept here.
    for h, r in ((274, 0), (231, 2.2), (189, 13.5), (102, 13.5)):
        for a in range(3 if r else 1):
            BEACONS.append((x + r * math.cos(a * 2.1 + 0.4), y + r * math.sin(a * 2.1 + 0.4), z + h))


WHEEL = {}


def wheel(x, y, z):
    """The big wheel of the park, facing the old town. Its lamps go round in the browser."""
    r, hub = 30.0, z + 36
    face = math.atan2(-y, -x)
    ax, ay = -math.sin(face), math.cos(face)
    at = lambda a, k=1.0: (x + ax * math.cos(a) * r * k, y + ay * math.cos(a) * r * k, hub + math.sin(a) * r * k)
    for i in range(64):
        a, b = math.tau * i / 64, math.tau * (i + 1) / 64
        rod(at(a), at(b), 0.55, steel)
    for i in range(16):
        a = math.tau * i / 16
        rod((x, y, hub), at(a), 0.28, steel)
    for side in (-1, 1):
        rod((x + ax * side * 16, y + ay * side * 16, z), (x, y, hub), 1.0, steel)
    WHEEL.update(centre=(x, y, hub), across=(x + ax * r, y + ay * r, hub), up=(x, y, hub + r))


def church(x, y, z, length, turn, tall=1.0, light=0.5, belfry=False, name='church'):
    """A church of the country's kind: a cross of stone, a tall drum, a pointed roof."""
    s = length
    wall = stone(f'{name}-stone', '#c9a57a', z, s * tall, light)
    roof = plain(f'{name}-roof', '#6e3a2c', 0.6, glow='#ff8a3c', strength=0.07)
    slit = plain(f'{name}-slit', '#1a120c', 0.3, glow='#ffc070', strength=2.2)
    where = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, 'Z')
    spot_ = lambda px, py, pz: tuple(where @ Vector((px, py, pz)))
    block((x, y, z), s, s * 0.46, s * 0.42 * tall, wall, turn)
    block((x, y, z), s * 0.44, s * 0.72, s * 0.46 * tall, wall, turn)
    lathe(spot_(s * 0.5, 0, 0), s * 0.2, s * 0.2, s * 0.34 * tall, wall, sides=10, turn=turn)
    lathe(spot_(s * 0.5, 0, s * 0.34 * tall), s * 0.23, 0.05, s * 0.1 * tall, roof, sides=10, turn=turn)
    gable((x, y, z + s * 0.42 * tall), s * 1.05, s * 0.54, s * 0.15, TILES, turn)
    gable((x, y, z + s * 0.46 * tall), s * 0.76, s * 0.52, s * 0.15, TILES, turn + math.pi / 2)
    lathe((x, y, z + s * 0.46 * tall), s * 0.175, s * 0.175, s * 0.32 * tall, wall, sides=16)
    for i in range(12):
        a = math.tau * i / 12 + turn
        cx_, cy_ = x + math.cos(a) * s * 0.174, y + math.sin(a) * s * 0.174
        block((cx_, cy_, z + s * 0.53 * tall), s * 0.012, s * 0.03, s * 0.17 * tall, slit, a)
        rod((x + math.cos(a + 0.26) * s * 0.18, y + math.sin(a + 0.26) * s * 0.18, z + s * 0.47 * tall),
            (x + math.cos(a + 0.26) * s * 0.18, y + math.sin(a + 0.26) * s * 0.18, z + s * 0.77 * tall), s * 0.008, wall)
    lathe((x, y, z + s * 0.775 * tall), s * 0.215, s * 0.195, s * 0.02, wall, sides=16)
    lathe((x, y, z + s * 0.795 * tall), s * 0.205, 0.12, s * 0.28 * tall, roof, sides=16)
    for i in range(16):
        a = math.tau * i / 16
        rod((x + math.cos(a) * s * 0.205, y + math.sin(a) * s * 0.205, z + s * 0.797 * tall), (x, y, z + s * 1.075 * tall), s * 0.006, dark_roof)
    rod((x, y, z + s * 1.06 * tall), (x, y, z + s * 1.19 * tall), s * 0.012, gilt)
    rod(spot_(-s * 0.035, 0, s * 1.15 * tall), spot_(s * 0.035, 0, s * 1.15 * tall), s * 0.01, gilt)
    for k in (-1, 1):
        for q in range(3):
            block(spot_(-s * 0.3 + q * s * 0.22, k * s * 0.232, s * 0.14 * tall), s * 0.035, s * 0.012, s * 0.13 * tall, slit, turn)
    if belfry:
        bx, by, _ = spot_(-s * 0.95, s * 0.3, 0)
        block((bx, by, z), s * 0.26, s * 0.26, s * 0.6 * tall, wall, turn)
        for side in range(4):
            a = turn + side * math.pi / 2
            block((bx + math.cos(a) * s * 0.132, by + math.sin(a) * s * 0.132, z + s * 0.38 * tall), s * 0.012, s * 0.09, s * 0.16 * tall, slit, a)
        lathe((bx, by, z + s * 0.6 * tall), s * 0.14, s * 0.14, s * 0.2 * tall, wall, sides=8)
        lathe((bx, by, z + s * 0.8 * tall), s * 0.18, 0.08, s * 0.24 * tall, roof, sides=8)
        rod((bx, by, z + s * 1.02 * tall), (bx, by, z + s * 1.14 * tall), s * 0.01, gilt)


BRIDGE_WALK = []


def bridge():
    """The Bridge of Peace: a footbridge under a long roof of glass and steel that rises like a wave."""
    a, b = BRIDGE_ENDS
    axis = (b - a).normalized()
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

    nu, nv = 64, 18
    verts = [roof(0.08 + 0.84 * i / nu, -1 + 2 * j / nv) for i in range(nu + 1) for j in range(nv + 1)]
    faces = [(i * (nv + 1) + j, (i + 1) * (nv + 1) + j, (i + 1) * (nv + 1) + j + 1, i * (nv + 1) + j + 1) for i in range(nu) for j in range(nv)]
    glass = Nodes('glass')
    glass.bsdf.inputs['Base Color'].default_value = (*lin('#9fc4d8'), 1)
    glass.bsdf.inputs['Roughness'].default_value = 0.05
    glass.bsdf.inputs['Alpha'].default_value = 0.16
    glass.glow((*lin('#8fd6ff'), 1), glass.math('MULTIPLY', glass.lamps(), 0.09))
    canopy = mesh('canopy', verts, faces, [glass.material], smooth=True)
    frame = plain('bridge-frame', '#b9c6cf', roughness=0.3, metallic=0.85, glow='#bfe2ff', strength=0.22)
    lattice = mesh('lattice', verts, faces, [frame])
    wire = lattice.modifiers.new('wire', 'WIREFRAME')
    wire.thickness = 0.16
    # People walking under the roof are seen through it, so it does not count when the browser asks what is in front.
    canopy['seethrough'] = lattice['seethrough'] = True
    bead = ball('bridge-lamp', 0.26, plain('bridge-light', '#1a1c20', glow='#e8efff', strength=40))
    IDS['bridge-light'] = emitter('id-bridge', lambda m: m.math('DIVIDE', m.add('ShaderNodeObjectInfo').outputs['Object Index'], 255.0))

    def led(place, u, scale=1.0):
        put(bead, place, scale).pass_index = 200 + int(round(max(0.0, min(1.0, u)) * 54))

    for i in range(0, nu + 1):
        u = 0.08 + 0.84 * i / nu
        for j in (0, nv):
            led(verts[i * (nv + 1) + j], u)
        if i % 4 == 0:
            for j in range(3, nv, 3):
                led(verts[i * (nv + 1) + j], u, 0.55)
    walk = plain('walk', '#7b7f84', roughness=0.4, glow='#cfe4ff', strength=0.14)
    for i in range(40):
        u0, u1 = i / 40, (i + 1) / 40
        p, q = a.lerp(b, u0), a.lerp(b, u1)
        p.z, q.z = deck(u0), deck(u1)
        mesh('deck', [p + side * 4, q + side * 4, q - side * 4, p - side * 4], [(0, 1, 2, 3)], [walk])
        mesh('deck-edge', [p + side * 4, q + side * 4, q + side * 4 - Vector((0, 0, 0.9)), p + side * 4 - Vector((0, 0, 0.9))], [(0, 1, 2, 3)], [frame])
        for s in (-4, 4):
            rod(p + side * s + Vector((0, 0, 1.15)), q + side * s + Vector((0, 0, 1.15)), 0.08, frame)
            rod(p + side * s, p + side * s + Vector((0, 0, 1.15)), 0.06, frame)
            led(p + side * s + Vector((0, 0, 0.15)), u0, 0.8)
    for u in (0.2, 0.35, 0.5, 0.65, 0.8):
        for v in (-0.55, 0.55):
            foot = a.lerp(b, u) + side * v * 4
            foot.z = deck(u)
            rod(foot, roof(u, v), 0.3, frame)
    for u in (0.22, 0.78):
        foot = a.lerp(b, u)
        lathe((foot.x, foot.y, -3), 3.2, 2.4, deck(u) + 3, walk)
    for k in (-2.4, -0.8, 0.9, 2.5):
        line = []
        for i in range(41):
            p = a.lerp(b, i / 40) + side * k
            line.append((p.x, p.y, deck(i / 40) + 0.05))
        BRIDGE_WALK.append((0.8, line))


tx, ty, tz = SITES['tower']
tower(tx, ty, tz)
wx, wy, wz = SITES['wheel']
wheel(wx, wy, wz)
mx, my, mz = SITES['mamadaviti']
church(mx, my, mz, 30, math.radians(12), tall=1.1, light=0.6, name='mamadaviti')
sx, sy, sz = SITES['sioni']
church(sx, sy, max(sz, 1.2), 30, math.radians(30), tall=1.05, light=0.17, belfry=True, name='sioni')
ax_, ay_, az_ = SITES['anchiskhati']
church(ax_, ay_, max(az_, 1.2), 22, math.radians(40), light=0.18, name='anchiskhati')
bridge()

# The funicular: its track, and lamps beside it up the hill.
foot_, head_ = Vector(SITES['foot']), Vector(SITES['station'])
bead = ball('rail', 0.9, warm)
track = []
for i in range(36):
    p = foot_.lerp(head_, i / 35)
    track.append((p.x, p.y, height(p.x, p.y) + 4))
    if i:
        rod(track[i - 1], track[i], 0.9, steel)
    put(bead, (p.x + 3, p.y, height(p.x, p.y) + 6))

finish_rods()
finish_scatter()
clock('landmarks')

# ---------------------------------------------------------------------------- the sky


def sky():
    """Blue hour: deep above, pale at the edge of the land, with long clouds that are lighter than the blue."""
    world = bpy.data.worlds.new('sky')
    scene.world = world
    world.use_nodes = True
    n = Nodes.__new__(Nodes)
    n.tree = world.node_tree
    direction = n.add('ShaderNodeTexCoord').outputs['Generated']
    x, y, z = n.parts(direction)
    up = n.math('MAXIMUM', z, 0.0)
    gradient = n.add('ShaderNodeValToRGB')
    ramp = gradient.color_ramp
    stops = [(0.0, '#8d6f7e'), (0.045, '#776a8c'), (0.1, '#4f628e'), (0.2, '#35507f'), (0.36, '#213862'), (0.7, '#122447'), (1.0, '#0b1834')]
    while len(ramp.elements) < len(stops):
        ramp.elements.new(1)
    for element, (position, color) in zip(ramp.elements, stops):
        element.position, element.color = position, (*lin(color), 1)
    n.wire(up, gradient.inputs['Fac'])
    # Low in the west the day is not quite over.
    west = n.math('MAXIMUM', 0.0, n.math('ADD', n.math('MULTIPLY', x, -0.97), n.math('MULTIPLY', y, 0.25)))
    glow_ = n.math('MULTIPLY', n.math('POWER', west, 5.0), n.math('POWER', n.math('MAXIMUM', 0.0, n.math('SUBTRACT', 1.0, n.math('MULTIPLY', up, 5.0))), 2.0))
    low = n.math('ADD', up, 0.12)
    stretched = n.join(n.math('MULTIPLY', n.math('DIVIDE', x, low), 2.3), n.math('MULTIPLY', n.math('DIVIDE', y, low), 0.95))
    clouds = n.add('ShaderNodeTexNoise')
    n.wire(stretched, clouds.inputs['Vector'])
    clouds.inputs['Scale'].default_value = 0.85
    clouds.inputs['Detail'].default_value = 12
    clouds.inputs['Roughness'].default_value = 0.64
    clouds.inputs['Distortion'].default_value = 0.4
    cover = n.add('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
    cover.inputs['From Min'].default_value, cover.inputs['From Max'].default_value = 0.46, 0.72
    n.wire(clouds.outputs['Fac'], cover.inputs['Value'])
    lit_cloud = n.mix(glow_, (*lin('#8a7f98'), 1), (*lin('#ff9a6a'), 1))
    color = n.mix(n.math('MULTIPLY', cover.outputs['Result'], 0.85), gradient.outputs['Color'], lit_cloud)
    color = n.mix(n.math('MULTIPLY', glow_, 0.75), color, (*lin('#e08a5c'), 1))
    # A few stars, high up where the night already is.
    stars = n.add('ShaderNodeTexVoronoi')
    stars.inputs['Scale'].default_value = 420
    n.wire(direction, stars.inputs['Vector'])
    bright = n.math('MULTIPLY', n.math('LESS_THAN', stars.outputs['Distance'], 0.07), n.math('GREATER_THAN', up, 0.22))
    color = n.mix(n.math('MULTIPLY', bright, n.math('SUBTRACT', 1.0, cover.outputs['Result'])), color, (*lin('#cdd8ff'), 1))
    background = n.tree.nodes['Background']
    n.wire(color, background.inputs['Color'])
    # The town gets more of the light of the sky than the picture of the sky shows, so it does not go black.
    path = n.add('ShaderNodeLightPath').outputs['Is Camera Ray']
    n.wire(n.math('SUBTRACT', 2.6, n.math('MULTIPLY', path, 1.6)), background.inputs['Strength'])


sky()

# The last of the sun, from behind the hills in the west: it draws the edges.
light = bpy.data.lights.new('afterglow', 'SUN')
light.energy, light.angle, light.color = 0.7, math.radians(10), (1.0, 0.52, 0.28)
afterglow = bpy.data.objects.new('afterglow', light)
bearing = math.radians(285)
afterglow.rotation_euler = Vector((math.sin(bearing) * 0.99, math.cos(bearing) * 0.99, 0.12)).normalized().to_track_quat('Z', 'Y').to_euler()
link(afterglow)

# ---------------------------------------------------------------------------- the camera

camera_data = bpy.data.cameras.new('camera')
camera_data.clip_start, camera_data.clip_end = 2, 60000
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
    scene.render.resolution_percentage = 50 if TEST and not CROP else 100
    if CROP:
        scene.render.use_border = scene.render.use_crop_to_border = True
        scene.render.border_min_x, scene.render.border_max_x = CROP[0], CROP[2]
        scene.render.border_min_y, scene.render.border_max_y = 1 - CROP[3], 1 - CROP[1]
    bpy.context.view_layer.update()


# ---------------------------------------------------------------------------- what the browser needs to know


def how_near(distance):
    """White at 50 m and nearer, black from 8 km, evenly by ratio. The same as the picture of nearness."""
    return max(0.0, 1.0 - math.log(max(distance / 50.0, 1.0)) / math.log(160.0))


def spot(p):
    q = world_to_camera_view(scene, camera, Vector(p))
    return q.x, 1.0 - q.y, q.z


def focal(view):
    """Pixels of the picture that one metre takes at one metre's distance."""
    across = view['w'] if view['fit'] == 'HORIZONTAL' else view['h']
    return across / 2 / math.tan(math.radians(view['fov']) / 2)


def nearness(form):
    """The picture of nearness that was just rendered, its first row on top."""
    picture = bpy.data.images.load(os.path.join(WORK, f'render-{form}-near.png'), check_existing=False)
    picture.colorspace_settings.name = 'Non-Color'
    w, h = picture.size
    pixels = numpy.empty(w * h * 4, dtype=numpy.float32)
    picture.pixels.foreach_get(pixels)
    bpy.data.images.remove(picture)
    return pixels[0::4].reshape(h, w)[::-1]


def thin(run, view):
    """Leaves out the points that a straight walk between their neighbours passes anyway, within a pixel or so."""
    keep = {0, len(run) - 1}
    todo = [(0, len(run) - 1)]
    while todo:
        i, j = todo.pop()
        a, b = run[i], run[j]
        worst, at = 0.0, None
        for k in range(i + 1, j):
            p = run[k]
            t = (p[4] - a[4]) / ((b[4] - a[4]) or 1)
            off = math.hypot((a[0] + (b[0] - a[0]) * t - p[0]) * view['w'], (a[1] + (b[1] - a[1]) * t - p[1]) * view['h'])
            turn = abs((p[5] - a[5] + 180) % 360 - 180)
            off = max(off, turn / 14.0)
            if off > worst:
                worst, at = off, k
        if worst > 1.5:
            keep.add(at)
            todo += [(i, at), (at, j)]
    return [run[k] for k in sorted(keep)]


def paths(lines, view, depth_of, step, reach, least, slack):
    """
    The parts of the lines that are in the picture and in sight, for the browser to move along. A line is
    (how busy it is, its points). Every point says where it is in the picture, how many pixels a metre takes there,
    how near it is, how many metres along the line it lies and which way the line runs there as the eye sees it.
    """
    eye = camera.location
    pixel_rows, pixel_columns = depth_of.shape
    out = []
    for weight, line in lines:
        dense = [Vector(line[0])]
        for a, b in zip(line, line[1:]):
            a, b = Vector(a), Vector(b)
            n = max(1, int((b - a).length / step))
            dense.extend(a.lerp(b, k / n) for k in range(1, n + 1))
        points, along = [], 0.0
        for i, p in enumerate(dense):
            if i:
                along += (p - dense[i - 1]).length
            u, v, depth = spot(p)
            far = (p - eye).length
            inside_ = depth > 0 and -0.03 < u < 1.03 and 0 < v < 1.03 and far < reach
            sight = False
            if inside_:
                cu, cv, _ = spot(p + Vector((0, 0, 1.1)))
                if 0 <= cu < 1 and 0 <= cv < 1:
                    sight = depth_of[int(cv * pixel_rows), int(cu * pixel_columns)] <= how_near(far) + 0.012
                else:
                    sight = True
            way = dense[min(len(dense) - 1, i + 1)] - dense[max(0, i - 1)]
            ray = Vector((p.x - eye.x, p.y - eye.y))
            ray.normalize()
            heading = math.degrees(math.atan2(way.x * ray.y - way.y * ray.x, way.x * ray.x + way.y * ray.y))
            points.append((inside_, sight, [u, v, focal(view) / max(depth, 1.0), how_near(far), along, heading]))
        # A way goes on behind whatever hides it for a while, and what takes it is hidden there pixel by pixel.
        # So a car passes behind a house and comes out the other side, and begins and ends out of sight.
        shown = [inside_ and any(q[1] for q in points[max(0, i - slack):i + slack + 1]) for i, (inside_, _, _) in enumerate(points)]
        run = []
        for flag, (_, _, data) in zip(shown + [False], points + [(False, False, None)]):
            if flag:
                run.append(data)
                continue
            if len(run) >= 3:
                long = sum(math.hypot((p[0] - q[0]) * view['w'], (p[1] - q[1]) * view['h']) for p, q in zip(run, run[1:]))
                if long > least:
                    start = run[0][4]
                    out.append({'busy': weight, 'points': [
                        [round(u, 4), round(v, 4), round(ppm, 2), round(near, 3), round(s_ - start, 1), round(h)]
                        for u, v, ppm, near, s_, h in thin(run, view)]})
            run = []
    return out


def marks(form):
    view = VIEWS[form]
    depth_of = nearness(form)
    tip, base = spot((tx, ty, tz + 274)), spot((tx, ty, tz))
    side = Vector((-(ty - camera.location.y), tx - camera.location.x, 0)).normalized() * 42
    xs = sorted((spot((tx + side.x, ty + side.y, tz))[0], spot((tx - side.x, ty - side.y, tz))[0]))
    centre, across, up = spot(WHEEL['centre']), spot(WHEEL['across']), spot(WHEEL['up'])
    out = {
        'tower': [round(v, 4) for v in (xs[0], xs[1], tip[1], base[1])],
        'people': paths(walk_lines + BRIDGE_WALK, view, depth_of, 2.5, 520, 14, 8),
        'cars': paths(car_lines, view, depth_of, 5.0, 1100, 36, 12),
        'beacons': [[round(q[0], 4), round(q[1], 4)] for q in (spot(p) for p in BEACONS)],
        'wheel': {'centre': [round(centre[0], 4), round(centre[1], 4)], 'across': [round(across[0] - centre[0], 5), round(across[1] - centre[1], 5)],
                  'up': [round(up[0] - centre[0], 5), round(up[1] - centre[1], 5)]},
        'rail': [[round(q[0], 4), round(q[1], 4), round(focal(view) / q[2], 3)] for q in (spot(p) for p in track)],
    }
    with open(os.path.join(WORK, f'marks-{form}.json'), 'w', encoding='utf-8') as file:
        json.dump(out, file, separators=(',', ':'))
    print('TOWER', form, out['tower'], 'walks', len(out['people']), 'lanes', len(out['cars']))


# ---------------------------------------------------------------------------- the pictures


def depth_paint():
    m = bpy.data.materials.new('how-near')
    m.use_nodes = True
    tree_ = m.node_tree
    tree_.nodes.remove(tree_.nodes['Principled BSDF'])
    n = Nodes.__new__(Nodes)
    n.tree = tree_
    far = n.add('ShaderNodeCameraData').outputs['View Distance']
    value = n.math('SUBTRACT', 1.0, n.math('DIVIDE', n.math('LOGARITHM', n.math('MAXIMUM', n.math('DIVIDE', far, 50.0), 1.0), math.e), math.log(160)))
    shine = n.add('ShaderNodeEmission')
    n.wire(n.math('MAXIMUM', value, 0.0), shine.inputs['Color'])
    tree_.links.new(shine.outputs[0], tree_.nodes['Material Output'].inputs['Surface'])
    return m


HOW_NEAR = depth_paint()
ALL = list(scene.objects)
MESHES = list({ob.data for ob in ALL if ob.type == 'MESH'})
ORIGINAL = {me.name: list(me.materials) for me in MESHES}


def paint_ids(on):
    for me in MESHES:
        for i, material in enumerate(ORIGINAL[me.name]):
            me.materials[i] = IDS.get(material.name, BLACK) if on else material


def shoot(path, what):
    """what: 'sky', 'town', 'off', 'near', 'veil' or 'ids'."""
    numbers = what in ('near', 'veil', 'ids')
    for ob in ALL:
        if ob is not camera:
            ob.hide_render = what == 'sky' or (what == 'near' and bool(ob.get('seethrough')))
    for node in LAMPS:
        node.outputs[0].default_value = 0 if what == 'off' else 1
    for ob in LIGHTS:
        ob.hide_render = what != 'town'
    paint_ids(what == 'ids')
    scene.world.node_tree.nodes['Background'].mute = what == 'ids'
    scene.render.film_transparent = what != 'sky'
    scene.render.image_settings.color_mode = 'RGB' if what == 'sky' else 'RGBA'
    scene.view_layers[0].material_override = HOW_NEAR if what in ('near', 'veil') else None
    # Pictures of numbers must come out as they are. The look stays behind when the view changes, so it goes first.
    scene.view_settings.look = 'None'
    scene.view_settings.view_transform = 'Raw' if numbers else 'AgX'
    if not numbers:
        scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = 0.6 if what in ('town', 'off') else 0.0
    scene.cycles.use_denoising = not numbers
    scene.cycles.samples = 1 if what == 'ids' else 4 if numbers else 96 if TEST else 256 if what == 'town' else 128 if what == 'off' else 64
    scene.cycles.filter_width = 0.01 if what == 'ids' else 1.5
    scene.cycles.use_adaptive_sampling = not numbers
    scene.cycles.adaptive_threshold = 0.01
    scene.render.dither_intensity = 0.0 if numbers else 1.0
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


for form in FORMS:
    aim(VIEWS[form])
    clock('aimed')
    wanted = ['sky', 'town', 'off'] if form == 'footer' else ['sky', 'town', 'off', 'near', 'veil', 'ids']
    if TEST:
        wanted = [what for what in wanted if what not in ('off', 'ids')]
    if CROP:
        wanted = ['sky', 'town']
    for what in ([] if DRY else wanted):
        shoot(os.path.join(WORK, f'render-{form}-{what}.png'), what)
        clock(what)
    if form != 'footer' and not CROP:
        marks(form)
        clock('marks')
