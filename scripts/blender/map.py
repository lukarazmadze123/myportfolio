"""
Lights the travel map and builds what stands on it.

    blender --background --factory-startup --python scripts/blender/map.py -- assets-src/map public/map [--test]
                                                                     (--marks: the landmarks only, no pictures)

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

import bpy
import numpy as np
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from marks import *  # noqa: E402,F403

ARGS = sys.argv[sys.argv.index('--') + 1:]
WORK, OUT = os.path.abspath(ARGS[0]), os.path.abspath(ARGS[1])
TEST = '--test' in ARGS
INFO = json.load(open(os.path.join(WORK, 'info.json'), encoding='utf-8'))
EXAG = INFO['exag']

# Where the sun stands: in the south-south-west, low. The browser lights the landmarks from the same side.
AZIMUTH, ELEVATION = math.radians(205), math.radians(29)
SUN = Vector((math.cos(ELEVATION) * math.sin(AZIMUTH), math.cos(ELEVATION) * math.cos(AZIMUTH), math.sin(ELEVATION)))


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
    """Roofs in the picture and their shadows; in the browser real houses stand on them, shaped the same way."""
    eave = 0.68
    # Walls up to the eaves, a gable at each end, and two slopes of roof that meet in the ridge.
    shape = [(-0.5, -0.5, 0), (0.5, -0.5, 0), (0.5, 0.5, 0), (-0.5, 0.5, 0), (-0.5, -0.5, eave), (0.5, -0.5, eave), (0.5, 0.5, eave), (-0.5, 0.5, eave), (-0.5, 0, 1), (0.5, 0, 1)]
    faces = [(0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (5, 6, 9), (7, 4, 8), (4, 5, 9, 8), (6, 7, 8, 9)]
    groups = {}
    for x, y, z, w, d, h, angle, kind in INFO['towns']:
        groups.setdefault(int(kind), []).append((x, y, z, w, d, h, angle))
    made = []
    for kind, list_ in groups.items():
        verts, polys = [], []
        for x, y, z, w, d, h, angle in list_:
            c, s = math.cos(angle), math.sin(angle)
            base = len(verts)
            for u, v, t in shape:
                # Ten and more: a flat roof, the walls go all the way up.
                if kind >= 10:
                    t = min(t, eave) / eave
                verts.append((x + u * w * c - v * d * s, y + u * w * s + v * d * c, z - 0.02 + t * (h + 0.02)))
            polys += [tuple(base + i for i in f) for f in faces]
        me = bpy.data.meshes.new('houses')
        me.from_pydata(verts, [], polys)
        me.materials.append(paint(HOUSE_ROOFS[kind % 10]))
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
for name, sheet in ([] if '--marks' in ARGS else INFO['sheets'].items()):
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
