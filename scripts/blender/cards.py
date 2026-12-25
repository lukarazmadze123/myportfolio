"""
Pictures of the places along the road, for the road scene: the same ground, satellite colour and landmarks as the
travel map, seen from near by and low down, with woods, haze and an evening sun.

    blender --background --factory-startup --python scripts/blender/cards.py -- assets-src/map assets-src/cards [--test] [names...]

It reads what scripts/build-map.mjs prepared and writes assets-src/cards/<name>.png. `node scripts/build-map.mjs cards`
packs them into public/map/.
"""
import json
import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from marks import *  # noqa: E402,F403

ARGS = sys.argv[sys.argv.index('--') + 1:]
WORK, OUT = os.path.abspath(ARGS[0]), os.path.abspath(ARGS[1])
TEST = '--test' in ARGS
INFO = json.load(open(os.path.join(WORK, 'info.json'), encoding='utf-8'))
EXAG = INFO['exag']
SITES = INFO['sites']

# Each picture: what it shows, what the camera looks at (a site, then km east, north, up), from how far, which way it
# looks (degrees, 0 north), how steeply down, its lens, where the sun stands (which way, how high), and how much the
# landmarks are shrunk from their size on the map, where they must be seen from a hundred kilometres.
CARDS = {
    'mtskheta': {'site': 'svetitskhoveli', 'aim': (0.12, 0.0, 0.12), 'far': 1.55, 'head': 74, 'down': 9, 'lens': 42,
                 'sun': (228, 17), 'size': 0.55, 'marks': ('svetitskhoveli', 'jvari')},
    'ananuri': {'site': 'ananuri', 'aim': (0.0, 0.0, 0.1), 'far': 1.5, 'head': 275, 'down': 14, 'lens': 45,
                'sun': (150, 24), 'size': 0.6, 'marks': ('ananuri',)},
    'gudauri': {'site': 'lift', 'aim': (-0.35, 0.35, 0.35), 'far': 3.0, 'head': -52, 'down': 4, 'lens': 36,
                'sun': (215, 24), 'size': 0.8, 'marks': ('lift',)},
}
BUILDERS = {'svetitskhoveli': svetitskhoveli, 'jvari': jvari, 'ananuri': ananuri}

# ---------------------------------------------------------------------------- ground and its heights

SHEETS = {name: INFO['sheets'][name] for name in ('south', 'north', 'outer')}
RELIEF = {}
for name, sheet in SHEETS.items():
    m = sheet['mesh']
    RELIEF[name] = np.fromfile(os.path.join(WORK, f'relief-{name}.f32'), dtype=np.float32).reshape(m['ny'], m['nx'])


def sheet_of(x, y):
    """The detailed sheet a point lies on, or the coarse one around them."""
    for name in ('south', 'north'):
        s = SHEETS[name]
        if s['x0'] <= x <= s['x1'] and (s['y0'] <= y < 59 if name == 'south' else 59 <= y <= s['y1']):
            return name
    return 'outer'


def height(x, y):
    name = sheet_of(x, y)
    m = SHEETS[name]['mesh']
    h = RELIEF[name]
    u = min(max((x - m['x0']) / (m['x1'] - m['x0']) * (m['nx'] - 1), 0), m['nx'] - 1.001)
    v = min(max((y - m['y0']) / (m['y1'] - m['y0']) * (m['ny'] - 1), 0), m['ny'] - 1.001)
    i, j = int(u), int(v)
    a, b = u - i, v - j
    value = (h[j, i] * (1 - a) + h[j, i + 1] * a) * (1 - b) + (h[j + 1, i] * (1 - a) + h[j + 1, i + 1] * a) * b
    return max(float(value), 0.0) / 1000 * EXAG


def pixels(file, data=True):
    """A picture as an array, its first row at the bottom (the south edge of its sheet)."""
    image = bpy.data.images.load(os.path.join(WORK, file), check_existing=True)
    if data:
        image.colorspace_settings.name = 'Non-Color'
    w, h = image.size
    out = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(out)
    return out.reshape(h, w, 4)


# ---------------------------------------------------------------------------- materials

HAZE = (0.55, 0.62, 0.74)


def node(tree, kind, **values):
    n = tree.nodes.new(kind)
    for key, value in values.items():
        setattr(n, key, value)
    return n


def math_(tree, operation, a, b=None):
    n = node(tree, 'ShaderNodeMath', operation=operation)
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            tree.links.new(v, n.inputs[i])
    return n.outputs[0]


def hazed(material, start=1.2, reach=16.0):
    """Lets the air between turn a surface blue and pale the farther off it is."""
    tree = material.node_tree
    out = next(n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL')
    surface = out.inputs['Surface'].links[0].from_socket
    far = node(tree, 'ShaderNodeCameraData').outputs['View Distance']
    thick = math_(tree, 'SUBTRACT', 1.0, math_(tree, 'EXPONENT', math_(tree, 'DIVIDE', math_(tree, 'MAXIMUM', math_(tree, 'SUBTRACT', far, start), 0.0), -reach)))
    air = node(tree, 'ShaderNodeEmission')
    air.inputs['Color'].default_value = (*HAZE, 1)
    mix = node(tree, 'ShaderNodeMixShader')
    tree.links.new(thick, mix.inputs['Fac'])
    tree.links.new(surface, mix.inputs[1])
    tree.links.new(air.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], out.inputs['Surface'])
    return material


def noise(tree, at, scale, detail=4.0, rough=0.55):
    n = node(tree, 'ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    n.inputs['Roughness'].default_value = rough
    tree.links.new(at, n.inputs['Vector'])
    return n.outputs['Fac']


def mix_color(tree, factor, a, b, mode='MIX'):
    n = node(tree, 'ShaderNodeMix', data_type='RGBA', blend_type=mode)
    for socket, v in ((n.inputs['Factor'], factor), (n.inputs['A'], a), (n.inputs['B'], b)):
        if isinstance(v, (int, float)):
            socket.default_value = v
        elif isinstance(v, tuple):
            socket.default_value = (*v, 1)
        else:
            tree.links.new(v, socket)
    return n.outputs['Result']


def soil(name):
    """The satellite colour, broken up close by into grass, scree and fields; water deep, blue-green and glossy."""
    sheet = SHEETS[name]
    m = bpy.data.materials.new('soil-' + name)
    m.use_nodes = True
    tree = m.node_tree
    bsdf = tree.nodes['Principled BSDF']
    bsdf.inputs['Specular IOR Level'].default_value = 0.1
    bsdf.inputs['Roughness'].default_value = 0.92
    where = node(tree, 'ShaderNodeNewGeometry').outputs['Position']
    flat = node(tree, 'ShaderNodeMapping')
    w, h = sheet['x1'] - sheet['x0'], sheet['y1'] - sheet['y0']
    flat.inputs['Scale'].default_value = (1 / w, 1 / h, 1)
    flat.inputs['Location'].default_value = (-sheet['x0'] / w, -sheet['y0'] / h, 0)
    tree.links.new(where, flat.inputs['Vector'])

    def picture(file, data=False):
        t = node(tree, 'ShaderNodeTexImage', extension='EXTEND', interpolation='Cubic')
        t.image = bpy.data.images.load(os.path.join(WORK, file), check_existing=True)
        if data:
            t.image.colorspace_settings.name = 'Non-Color'
        tree.links.new(flat.outputs['Vector'], t.inputs['Vector'])
        return t.outputs['Color']

    color = picture(f'albedo-{name}.png')
    mask = node(tree, 'ShaderNodeSeparateColor')
    tree.links.new(picture(f'mask-{name}.png', True), mask.inputs['Color'])
    woods, water = mask.outputs['Red'], mask.outputs['Green']
    # Patches a few hundred metres across and grain a few metres across, lighter and darker than the picture.
    patches = noise(tree, where, 9.0, 6.0, 0.62)
    grain = noise(tree, where, 90.0, 3.0, 0.6)
    shade = math_(tree, 'ADD', math_(tree, 'MULTIPLY', math_(tree, 'SUBTRACT', patches, 0.5), 1.1), math_(tree, 'ADD', math_(tree, 'MULTIPLY', math_(tree, 'SUBTRACT', grain, 0.5), 0.9), 1.0))
    broken = mix_color(tree, 1.0, color, math_(tree, 'MAXIMUM', shade, 0.35), 'MULTIPLY')
    broken = mix_color(tree, math_(tree, 'MULTIPLY', woods, 0.55), broken, (0.022, 0.045, 0.016))
    tree.links.new(mix_color(tree, water, broken, (0.008, 0.11, 0.12)), bsdf.inputs['Base Color'])
    tree.links.new(math_(tree, 'SUBTRACT', 0.92, math_(tree, 'MULTIPLY', water, 0.87)), bsdf.inputs['Roughness'])
    tree.links.new(math_(tree, 'ADD', 0.1, math_(tree, 'MULTIPLY', water, 0.4)), bsdf.inputs['Specular IOR Level'])

    bumps = node(tree, 'ShaderNodeBump')
    bumps.inputs['Distance'].default_value = 0.028
    tree.links.new(math_(tree, 'SUBTRACT', 1.0, water), bumps.inputs['Strength'])
    tree.links.new(noise(tree, where, 24.0, 5.0, 0.65), bumps.inputs['Height'])
    waves = node(tree, 'ShaderNodeBump')
    waves.inputs['Distance'].default_value = 0.0016
    tree.links.new(math_(tree, 'MULTIPLY', water, 0.6), waves.inputs['Strength'])
    tree.links.new(noise(tree, where, 160.0, 2.0, 0.5), waves.inputs['Height'])
    tree.links.new(bumps.outputs['Normal'], waves.inputs['Normal'])
    tree.links.new(waves.outputs['Normal'], bsdf.inputs['Normal'])
    return hazed(m)


def leaf(color):
    m = bpy.data.materials.new('leaf-' + color)
    m.use_nodes = True
    tree = m.node_tree
    bsdf = tree.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 0.85
    bsdf.inputs['Specular IOR Level'].default_value = 0.15
    each = node(tree, 'ShaderNodeObjectInfo').outputs['Random']
    base = lin(color)
    tree.links.new(mix_color(tree, each, tuple(c * 0.65 for c in base), tuple(c * 1.35 for c in base)), bsdf.inputs['Base Color'])
    return hazed(m)


# The colours marks.py gives the ground under a landmark.
ROCKS = ('#8a9461', '#8c7a58', '#8d7a5c')


def dress_stone():
    """Stone gets courses of blocks and weathering, roofs their rows of tiles."""
    for hex_, m in PAINTS.items():
        tree = m.node_tree
        bsdf = tree.nodes['Principled BSDF']
        where = node(tree, 'ShaderNodeNewGeometry').outputs['Position']
        split = node(tree, 'ShaderNodeSeparateXYZ')
        tree.links.new(where, split.inputs['Vector'])
        along = math_(tree, 'ADD', split.outputs['X'], split.outputs['Y'])
        flat = node(tree, 'ShaderNodeCombineXYZ')
        tree.links.new(along, flat.inputs['X'])
        tree.links.new(split.outputs['Z'], flat.inputs['Y'])
        base = lin(hex_)
        weather = math_(tree, 'ADD', 0.62, math_(tree, 'MULTIPLY', noise(tree, where, 45.0, 5.0, 0.6), 0.76))
        color = mix_color(tree, 1.0, base, weather, 'MULTIPLY')
        bump = node(tree, 'ShaderNodeBump')
        if hex_ in (STONE, STONE_LIGHT, STONE_DARK):
            brick = node(tree, 'ShaderNodeTexBrick')
            brick.inputs['Color1'].default_value = (1, 1, 1, 1)
            brick.inputs['Color2'].default_value = (0.74, 0.72, 0.7, 1)
            brick.inputs['Mortar'].default_value = (0.5, 0.47, 0.43, 1)
            brick.inputs['Scale'].default_value = 1.0
            brick.inputs['Brick Width'].default_value = 0.016
            brick.inputs['Row Height'].default_value = 0.007
            brick.inputs['Mortar Size'].default_value = 0.0007
            tree.links.new(flat.outputs['Vector'], brick.inputs['Vector'])
            color = mix_color(tree, 1.0, color, brick.outputs['Color'], 'MULTIPLY')
            bump.inputs['Distance'].default_value = 0.0015
            tree.links.new(math_(tree, 'SUBTRACT', 1.0, brick.outputs['Fac']), bump.inputs['Height'])
        elif hex_ in ROCKS:
            # The blocks the landmarks stand on read as rock with scrub.
            scrub = math_(tree, 'MAXIMUM', math_(tree, 'MULTIPLY', math_(tree, 'SUBTRACT', noise(tree, where, 28.0, 6.0, 0.7), 0.46), 7.0), 0.0)
            color = mix_color(tree, math_(tree, 'MINIMUM', scrub, 1.0), mix_color(tree, 1.0, lin('#6e655a'), weather, 'MULTIPLY'), lin('#41522c'))
            bump.inputs['Distance'].default_value = 0.02
            tree.links.new(noise(tree, where, 34.0, 8.0, 0.68), bump.inputs['Height'])
        elif hex_ in (ROOF, ROOF_GREEN, ROOF_DARK):
            rows = math_(tree, 'FRACT', math_(tree, 'MULTIPLY', split.outputs['Z'], 170.0))
            ribs = math_(tree, 'FRACT', math_(tree, 'MULTIPLY', along, 130.0))
            color = mix_color(tree, 1.0, color, math_(tree, 'ADD', 0.72, math_(tree, 'MULTIPLY', rows, 0.45)), 'MULTIPLY')
            bump.inputs['Distance'].default_value = 0.002
            tree.links.new(math_(tree, 'ADD', rows, math_(tree, 'MULTIPLY', ribs, 0.4)), bump.inputs['Height'])
        else:
            tree.links.new(noise(tree, where, 60.0), bump.inputs['Height'])
            bump.inputs['Distance'].default_value = 0.001
        tree.links.new(color, bsdf.inputs['Base Color'])
        tree.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
        hazed(m)


# ---------------------------------------------------------------------------- what is built


def link_mesh(name, me, where=None):
    ob = bpy.data.objects.new(name, me)
    if where is not None:
        ob.matrix_world = where
    bpy.context.scene.collection.objects.link(ob)
    return ob


def land(name, x0, y0, x1, y1, skip=None, material=None):
    """The mesh of one sheet within a window, leaving out what `skip(x, y)` says."""
    sheet = SHEETS[name]
    m = sheet['mesh']
    xs = np.linspace(m['x0'], m['x1'], m['nx'])
    ys = np.linspace(m['y0'], m['y1'], m['ny'])
    cols = np.where((xs >= x0) & (xs <= x1))[0]
    rows = np.where((ys >= y0) & (ys <= y1))[0]
    if len(cols) < 2 or len(rows) < 2:
        return
    cols, rows = cols[[0, -1]], rows[[0, -1]]
    xs, ys = xs[cols[0]:cols[1] + 1], ys[rows[0]:rows[1] + 1]
    h = np.maximum(RELIEF[name][rows[0]:rows[1] + 1, cols[0]:cols[1] + 1], 0) / 1000 * EXAG
    X, Y = np.meshgrid(xs, ys)
    co = np.stack([X, Y, h], -1).astype(np.float32).reshape(-1, 3)
    ny, nx = h.shape
    idx = np.arange(nx * ny, dtype=np.int32).reshape(ny, nx)
    quads = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    if skip is not None:
        cx = ((X[:-1, :-1] + X[1:, 1:]) / 2).ravel()
        cy = ((Y[:-1, :-1] + Y[1:, 1:]) / 2).ravel()
        quads = quads[~skip(cx, cy)]
    n = len(quads)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(co))
    me.vertices.foreach_set('co', co.ravel())
    me.loops.add(n * 4)
    me.loops.foreach_set('vertex_index', quads.ravel().astype(np.int32))
    me.polygons.add(n)
    me.polygons.foreach_set('loop_start', np.arange(0, n * 4, 4, dtype=np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(n, dtype=bool))
    me.update(calc_edges=True)
    me.materials.append(material)
    link_mesh(name, me)


def ground(cx, cy, reach=14.0):
    """Fine ground near the place, the coarse sheet for the mountains behind."""
    window = (cx - reach, cy - reach, cx + reach, cy + reach)
    land('south', window[0], window[1], window[2], min(window[3], 59.06), material=soil('south'))
    land('north', window[0], max(window[1], 58.94), window[2], window[3], material=soil('north'))
    inside = lambda x, y: (np.abs(x - cx) < reach - 0.25) & (np.abs(y - cy) < reach - 0.25) & (np.abs(x) < 28) & (y > -7) & (y < 125)
    land('outer', cx - 70, cy - 70, cx + 70, cy + 70, skip=inside, material=soil('outer'))


def crowns():
    """A few trees to stand everywhere: broad ones from clumps, pointed ones from skirts. Each one unit tall."""
    out = []
    rng = random.Random(3)
    broad = [leaf('#3f6132'), leaf('#557236'), leaf('#6d7a38')]
    pine = [leaf('#2c4a30'), leaf('#38562f')]
    for k, material in enumerate(broad):
        bm = bmesh.new()
        for x, y, z, r in ((0, 0, 0.62, 0.34), (0.17, 0.05, 0.48, 0.24), (-0.15, 0.1, 0.5, 0.25), (0.0, -0.17, 0.47, 0.24), (0.03, 0.02, 0.8, 0.2)):
            made = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=r, matrix=Matrix.Translation((x, y, z)))
            for v in made['verts']:
                v.co += Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * 0.045
        bmesh.ops.create_cone(bm, segments=6, radius1=0.05, radius2=0.03, depth=0.4, matrix=Matrix.Translation((0, 0, 0.2)))
        me = bpy.data.meshes.new(f'broad-{k}')
        bm.to_mesh(me)
        bm.free()
        me.materials.append(material)
        out.append(me)
    for k, material in enumerate(pine):
        bm = bmesh.new()
        for base, r, h in ((0.12, 0.3, 0.45), (0.34, 0.24, 0.4), (0.56, 0.17, 0.44)):
            bmesh.ops.create_cone(bm, segments=9, radius1=r, radius2=0.0, depth=h, matrix=Matrix.Translation((0, 0, base + h / 2)))
        me = bpy.data.meshes.new(f'pine-{k}')
        bm.to_mesh(me)
        bm.free()
        me.materials.append(material)
        out.append(me)
    return out[:3], out[3:]


def woods(cx, cy, clear, reach=4.5, most=60000):
    """Trees where the land cover says wood, thinner with distance, none where something is built."""
    broad, pine = crowns()
    rng = random.Random(11)
    spots = []
    for name in ('south', 'north'):
        sheet = SHEETS[name]
        mask = pixels(f'mask-{name}.png')
        h, w = mask.shape[:2]
        sx, sy = (sheet['x1'] - sheet['x0']) / w, (sheet['y1'] - sheet['y0']) / h
        i0, i1 = int(max((cx - reach - sheet['x0']) / sx, 0)), int(min((cx + reach - sheet['x0']) / sx, w))
        j0, j1 = int(max((cy - reach - sheet['y0']) / sy, 0)), int(min((cy + reach - sheet['y0']) / sy, h))
        for j in range(j0, j1):
            y = sheet['y0'] + (j + 0.5) * sy
            if (name == 'south') != (y < 59):
                continue
            row = mask[j]
            for i in range(i0, i1):
                wood = row[i, 0]
                if wood < 0.4 or row[i, 1] > 0.3 or row[i, 2] > 0.5:
                    continue
                x = sheet['x0'] + (i + 0.5) * sx
                d = math.hypot(x - cx, y - cy)
                if d > reach:
                    continue
                for _ in range(2 if d < 1.6 else 1):
                    if rng.random() < wood * (0.85 if d < 2.5 else 0.45):
                        spots.append((x + rng.uniform(-0.5, 0.5) * sx, y + rng.uniform(-0.5, 0.5) * sy, d))
    if len(spots) > most:
        spots = rng.sample(spots, most)
    planted = 0
    for x, y, d in spots:
        if any(math.hypot(x - px, y - py) < r for px, py, r in clear):
            continue
        z = height(x, y)
        kinds = pine if z > 2.4 else broad
        tall = rng.uniform(0.022, 0.04) * (0.7 if z > 2.4 else 1.0)
        turn = Matrix.Translation((x, y, z - 0.003)) @ Matrix.Rotation(rng.uniform(0, math.tau), 4, 'Z') @ Matrix.Scale(tall, 4)
        link_mesh('tree', rng.choice(kinds), turn)
        planted += 1
    print('WOODS', planted, flush=True)


def village(cx, cy, clear, reach=6.0):
    """The houses of the map, with their gable roofs and rows of dark windows."""
    eave = 0.68
    shape = [(-0.5, -0.5, 0), (0.5, -0.5, 0), (0.5, 0.5, 0), (-0.5, 0.5, 0), (-0.5, -0.5, eave), (0.5, -0.5, eave), (0.5, 0.5, eave), (-0.5, 0.5, eave), (-0.5, 0, 1), (0.5, 0, 1)]
    walls = [(0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (5, 6, 9), (7, 4, 8)]
    roof = [(4, 5, 9, 8), (6, 7, 8, 9)]

    def plain(name, color, rough=0.8):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*lin(color), 1)
        b.inputs['Roughness'].default_value = rough
        return hazed(m)

    plaster = [plain(f'plaster-{i}', c) for i, c in enumerate(('#d8d2c4', '#c7b294', '#b9bdbd', '#e6e0d2'))]
    tiles = [plain(f'tiles-{i}', c, 0.6) for i, c in enumerate(('#a4503a', '#8d4230', '#7f8a8c', '#b4623f', '#5b4a44'))]
    glass = plain('glass', '#2a2f36', 0.15)
    rng = random.Random(5)
    groups, panes_v, panes_f = {}, [], []
    for x, y, z, w, d, h, angle, kind in INFO['towns']:
        if math.hypot(x - cx, y - cy) > reach or any(math.hypot(x - px, y - py) < r for px, py, r in clear):
            continue
        # Smaller than on the map, as the landmarks are.
        w, d, h = w * 0.62, d * 0.62, h * 0.62
        z = height(x, y)
        c, s = math.cos(angle), math.sin(angle)
        for part, faces, material in (('walls', walls, rng.choice(plaster)), ('roof', roof, tiles[rng.randrange(len(tiles))])):
            verts, polys = groups.setdefault(material, ([], []))
            base = len(verts)
            for u, v, t in shape:
                if kind >= 10:
                    t = min(t, eave) / eave
                verts.append((x + u * w * c - v * d * s, y + u * w * s + v * d * c, z - 0.004 + t * (h + 0.004)))
            polys += [tuple(base + i for i in f) for f in faces]
        for side in (-1, 1):
            for k in range(3):
                u = (k - 1) * 0.28
                quad = [(u - 0.06, 0.24), (u + 0.06, 0.24), (u + 0.06, 0.5), (u - 0.06, 0.5)]
                base = len(panes_v)
                for a, t in (quad if side < 0 else quad[::-1]):
                    v = side * 0.505
                    panes_v.append((x + a * w * c - v * d * s, y + a * w * s + v * d * c, z + t * h))
                panes_f.append((base, base + 1, base + 2, base + 3))
    for material, (verts, polys) in groups.items():
        me = bpy.data.meshes.new('houses')
        me.from_pydata(verts, [], polys)
        me.materials.append(material)
        link_mesh('houses', me)
    if panes_f:
        me = bpy.data.meshes.new('windows')
        me.from_pydata(panes_v, [], panes_f)
        me.materials.append(glass)
        link_mesh('windows', me)


def shrink(mark, about, size):
    """Makes a landmark smaller, about the point it stands on."""
    scale = Matrix.Translation(about) @ Matrix.Scale(size, 4) @ Matrix.Translation(-about)
    for ob in mark.made:
        ob.data.transform(scale)


def paraglider(at, span, turn, colors, rng):
    """A wing in an arc with a stripe to every cell, its lines, and somebody hanging under it."""
    at = Vector(at)
    face = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z')
    cells = 14
    painted = {}

    def paint_wing(c):
        if c not in painted:
            m = bpy.data.materials.new('wing-' + c)
            m.use_nodes = True
            b = m.node_tree.nodes['Principled BSDF']
            b.inputs['Base Color'].default_value = (*lin(c), 1)
            b.inputs['Roughness'].default_value = 0.45
            b.inputs['Emission Color'].default_value = (*lin(c), 1)
            b.inputs['Emission Strength'].default_value = 0.35
            # Bright cloth close by: the air takes little of its colour.
            painted[c] = hazed(m, start=4.0)
        return painted[c]

    def point(i, fore):
        u = i / cells * 2 - 1
        x = u * span / 2
        z = span * 0.2 * (1 - u * u) + span * 0.34
        chord = span * 0.32 * (1 - 0.55 * u * u)
        return face @ Vector((x, chord * fore, z - 0.012 * span * abs(fore - 0.5)))

    for i in range(cells):
        me = bpy.data.meshes.new('cell')
        me.from_pydata([point(i, -0.5), point(i + 1, -0.5), point(i + 1, 0.0), point(i, 0.0), point(i + 1, 0.5), point(i, 0.5)], [], [(0, 1, 2, 3), (3, 2, 4, 5)])
        me.materials.append(paint_wing(colors[(i // 2) % len(colors)]))
        link_mesh('wing', me)
    line = paint_wing('#2a2a2a')
    pilot = face @ Vector((0, 0, 0))

    def rod(a, b, r, material):
        d = b - a
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, segments=5, radius1=r, radius2=r, depth=d.length, matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
        me = bpy.data.meshes.new('line')
        bm.to_mesh(me)
        bm.free()
        me.materials.append(material)
        link_mesh('line', me)

    for i in range(1, cells, 2):
        rod(pilot + Vector((0, 0, span * 0.05)), point(i, -0.3), span * 0.0016, line)
    rod(pilot, pilot + Vector((0, 0, span * 0.07)), span * 0.018, paint_wing(rng.choice(colors)))
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=span * 0.02, matrix=Matrix.Translation(pilot + Vector((0, 0, span * 0.092))))
    me = bpy.data.meshes.new('head')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(line)
    link_mesh('head', me)


# ---------------------------------------------------------------------------- sky, sun and camera


def sky(sun_dir):
    world = bpy.data.worlds.new('sky')
    bpy.context.scene.world = world
    world.use_nodes = True
    tree = world.node_tree
    out = tree.nodes['World Output']
    way = node(tree, 'ShaderNodeTexCoord').outputs['Generated']
    split = node(tree, 'ShaderNodeSeparateXYZ')
    tree.links.new(way, split.inputs['Vector'])
    ramp = node(tree, 'ShaderNodeValToRGB')
    stops = [(0.0, HAZE), (0.035, (0.72, 0.68, 0.7)), (0.1, (0.5, 0.62, 0.82)), (0.28, (0.2, 0.38, 0.72)), (1.0, (0.06, 0.15, 0.45))]
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = stops[0][0], stops[-1][0]
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (*stops[0][1], 1), (*stops[-1][1], 1)
    for position, color in stops[1:-1]:
        ramp.color_ramp.elements.new(position).color = (*color, 1)
    tree.links.new(split.outputs['Z'], ramp.inputs['Fac'])
    toward = node(tree, 'ShaderNodeVectorMath', operation='DOT_PRODUCT')
    tree.links.new(way, toward.inputs[0])
    toward.inputs[1].default_value = sun_dir
    glow = math_(tree, 'POWER', math_(tree, 'MAXIMUM', toward.outputs['Value'], 0.0), 6.0)
    # Thin cloud, drawn out along the horizon.
    stretched = node(tree, 'ShaderNodeVectorMath', operation='MULTIPLY')
    tree.links.new(way, stretched.inputs[0])
    stretched.inputs[1].default_value = (1.0, 1.0, 5.0)
    wisps = node(tree, 'ShaderNodeMapRange')
    wisps.inputs['From Min'].default_value = 0.48
    wisps.inputs['From Max'].default_value = 0.75
    tree.links.new(noise(tree, stretched.outputs[0], 2.6, 8.0, 0.62), wisps.inputs['Value'])
    color = mix_color(tree, math_(tree, 'MULTIPLY', wisps.outputs['Result'], 0.55), ramp.outputs['Color'], (0.95, 0.86, 0.8))
    color = mix_color(tree, math_(tree, 'MULTIPLY', glow, 0.6), color, (1.0, 0.72, 0.42))
    background = tree.nodes['Background']
    tree.links.new(color, background.inputs['Color'])
    background.inputs['Strength'].default_value = 0.9
    tree.links.new(background.outputs[0], out.inputs['Surface'])


def scene_setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PAINTS.clear()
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
    scene.cycles.samples = 24 if TEST else 160
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = 0.6
    scene.render.resolution_x, scene.render.resolution_y = (600, 450) if TEST else (1200, 900)
    return scene


def toward(azimuth, elevation):
    a, e = math.radians(azimuth), math.radians(elevation)
    return Vector((math.cos(e) * math.sin(a), math.cos(e) * math.cos(a), math.sin(e)))


def card(name, spec):
    scene = scene_setup()
    site = Vector(SITES[spec['site']])
    sun_dir = toward(*spec['sun'])
    sky(sun_dir)
    data = bpy.data.lights.new('sun', 'SUN')
    data.energy, data.angle, data.color = 4.6, math.radians(1.2), (1.0, 0.77, 0.52)
    sun = bpy.data.objects.new('sun', data)
    sun.rotation_euler = sun_dir.to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(sun)

    ground(site.x, site.y)
    size = spec['size']
    clear = []
    for key in spec['marks']:
        at = Vector(SITES[key])
        if key == 'lift':
            mark = lift(SITES['lift'], height, chalet=size * 0.55)
        else:
            mark = BUILDERS[key](SITES[key])
            shrink(mark, at, size)
            clear.append((at.x, at.y, 0.62 * size))
    dress_stone()
    village(site.x, site.y, clear)
    woods(site.x, site.y, clear)

    aim_at = site + Vector(spec['aim'])
    head, down = math.radians(spec['head']), math.radians(spec['down'])
    camera_data = bpy.data.cameras.new('camera')
    camera_data.lens = spec['lens']
    camera_data.clip_start, camera_data.clip_end = 0.02, 400
    camera = bpy.data.objects.new('camera', camera_data)
    back = Vector((-math.sin(head) * math.cos(down), -math.cos(head) * math.cos(down), math.sin(down)))
    camera.location = aim_at + back * spec['far']
    camera.location.z = max(camera.location.z, height(camera.location.x, camera.location.y) + 0.12)
    camera.rotation_euler = (aim_at - camera.location).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(camera)
    scene.camera = camera

    if name == 'gudauri':
        rng = random.Random(2)
        ahead = (aim_at - camera.location).normalized()
        right = ahead.cross(Vector((0, 0, 1))).normalized()
        up = right.cross(ahead).normalized()
        for along, across, above, span, turn, colors in (
            (1.5, -0.4, 0.12, 0.3, 0.5, ('#f0541c', '#ffd23f')),
            (2.3, 0.24, 0.3, 0.3, -0.4, ('#0f8b88', '#f4f1e8')),
            (3.4, 0.95, 0.42, 0.3, 0.9, ('#d1254a', '#ffd23f')),
        ):
            paraglider(camera.location + ahead * along + right * across + up * above, span, -head + turn, colors, rng)

    scene.render.filepath = os.path.join(OUT, f"{spec.get('file', name)}.png")
    bpy.ops.render.render(write_still=True)
    print('CARD', name, flush=True)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name in [a for a in ARGS[2:] if a in CARDS] or list(CARDS):
        card(name, CARDS[name])
