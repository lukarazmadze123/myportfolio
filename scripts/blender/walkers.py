"""
The people and the cars that move through the evening over Tbilisi, as small pictures for the browser to put in place.

    blender --background --factory-startup --python scripts/blender/walkers.py -- assets-src/town

It writes
  people.png   outfits x headings x (8 steps of a walk and one standing), clear around them
  cars.png     colours x headings
  life.json    the size of a cell, the metres it covers and where the ground is in it

Everything stands on a grid in the plane of an orthographic camera, so one render makes a whole sheet. The camera looks
down a little, as the eye over the town does. A heading is how the figure is turned as the camera sees it: 0 walks away,
2 to the right, 4 towards the camera, in steps of 45 degrees. The three headings to the left are the mirrored ones,
so only 0 to 4 are made.
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
WORK = os.path.abspath(ARGS[0])

# How far the camera looks down: about what the eye over the town does at the people it can make out.
DOWN = math.radians(18)
HEADINGS = 5
STEPS = 8

# A cell: its pixels, the metres it shows and how high above its lower edge the ground is, in metres.
PEOPLE = {'cell': (48, 84), 'metres': (1.17, 2.05), 'ground': 0.16, 'columns': 30}
CARS = {'cell': (128, 80), 'metres': (5.4, 3.375), 'ground': 0.9, 'columns': 10}


def lin(hex_):
    def f(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    h = hex_.lstrip('#')
    return tuple(f(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


def scene_for_sheets():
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
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.cycles.filter_width = 1.2
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = 0.45

    # The blue of the hour from all sides, a street lamp from above in front, and a warm edge from behind.
    world = bpy.data.worlds.new('dusk')
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes['Background']
    background.inputs['Color'].default_value = (*lin('#4a5f8c'), 1)
    background.inputs['Strength'].default_value = 0.9
    for name, toward, color, energy, angle in (
        ('lamp', (-0.45, -0.55, 0.7), (1.0, 0.68, 0.38), 2.6, 25),
        ('edge', (0.75, 0.55, 0.35), (1.0, 0.55, 0.3), 2.2, 12),
    ):
        light = bpy.data.lights.new(name, 'SUN')
        light.color, light.energy, light.angle = color, energy, math.radians(angle)
        ob = bpy.data.objects.new(name, light)
        ob.rotation_euler = Vector(toward).normalized().to_track_quat('Z', 'Y').to_euler()
        scene.collection.objects.link(ob)
    return scene


# ---------------------------------------------------------------------------- materials and shapes

MATERIALS = {}


def paint(color, roughness=0.75, metallic=0.0, glow=None, strength=0.0):
    key = (color, roughness, metallic, glow, strength)
    if key not in MATERIALS:
        m = bpy.data.materials.new(f'paint-{len(MATERIALS)}')
        m.use_nodes = True
        bsdf = m.node_tree.nodes['Principled BSDF']
        bsdf.inputs['Base Color'].default_value = (*lin(color), 1)
        bsdf.inputs['Roughness'].default_value = roughness
        bsdf.inputs['Metallic'].default_value = metallic
        if glow:
            bsdf.inputs['Emission Color'].default_value = (*lin(glow), 1)
            bsdf.inputs['Emission Strength'].default_value = strength
        MATERIALS[key] = m
    return MATERIALS[key]


def obj(scene, bm, material, where, smooth=True):
    me = bpy.data.meshes.new('part')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    ob = bpy.data.objects.new('part', me)
    ob.matrix_world = where
    scene.collection.objects.link(ob)
    return ob


def limb(scene, where, a, b, ra, rb, material):
    """A rounded piece between two points: a cone and a ball at each end."""
    a, b = Vector(a), Vector(b)
    d = b - a
    bm = bmesh.new()
    turn = Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=10, radius1=ra, radius2=rb, depth=d.length, matrix=turn)
    for p, r in ((a, ra), (b, rb)):
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r, matrix=Matrix.Translation(p))
    obj(scene, bm, material, where)


def oval(scene, where, at, size, material, detail=3):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1, matrix=Matrix.Translation(at) @ Matrix.Diagonal((*size, 1)))
    obj(scene, bm, material, where)


# ---------------------------------------------------------------------------- people

OUTFITS = [
    # coat, trousers, shoes, hair, skin, extra
    ('#2e3f63', '#232936', '#14161a', '#231a14', '#c49476', None),
    ('#7a2a2c', '#1f1f23', '#1a1512', '#120f0d', '#b98a6d', 'bag'),
    ('#5c6248', '#2c2a27', '#2b211a', '#5a3d27', '#cfa084', 'backpack'),
    ('#b9a488', '#2f3542', '#2a2522', '#2b2320', '#c79a7f', 'long'),
    ('#34363b', '#4a5670', '#dcd6cc', '#6d5a47', '#a9785c', None),
    ('#c2bcb2', '#27303f', '#1c1e22', '#1b1512', '#d0a88c', 'skirt'),
]


def person(scene, where, outfit, step):
    """One figure, its feet at the origin, walking towards +y. step: 0..7, or None for standing."""
    coat, trousers, shoes, hair, skin, extra = outfit
    coat, trousers, shoes, hair, skin = paint(coat), paint(trousers), paint(shoes, 0.45), paint(hair, 0.6), paint(skin, 0.6)
    phase = 0.0 if step is None else math.tau * step / STEPS
    stride = 0.0 if step is None else math.radians(25)
    hip_z = 0.93 + (0.0 if step is None else 0.022 * math.cos(2 * phase))

    def leg(side, offset):
        swing = stride * math.sin(phase + offset)
        # The knee bends while the leg comes forward, and hardly while it carries.
        bend = math.radians(6) + (0.0 if step is None else math.radians(58) * max(0.0, math.cos(phase + offset)) ** 1.4)
        hip = Vector((0.095 * side, 0, hip_z))
        knee = hip + Vector((0, math.sin(swing), -math.cos(swing))) * 0.43
        shin = swing - bend
        ankle = knee + Vector((0, math.sin(shin), -math.cos(shin))) * 0.41
        limb(scene, where, hip, knee, 0.083, 0.062, trousers)
        limb(scene, where, knee, ankle, 0.062, 0.045, trousers)
        toe = ankle + Vector((0, 0.14, -0.045))
        limb(scene, where, ankle + Vector((0, -0.02, -0.035)), toe, 0.052, 0.045, shoes)

    leg(-1, 0.0)
    leg(1, math.pi)

    lean = math.radians(0 if step is None else 4)
    chest = Vector((0, math.sin(lean) * 0.45, hip_z + math.cos(lean) * 0.45))
    # Hips, waist, chest.
    oval(scene, where, (0, 0, hip_z + 0.02), (0.165, 0.115, 0.12), trousers)
    limb(scene, where, (0, 0, hip_z + 0.08), chest + Vector((0, 0, -0.02)), 0.135, 0.165, coat)
    oval(scene, where, chest + Vector((0, 0, 0.03)), (0.19, 0.12, 0.16), coat)
    if extra in ('long', 'skirt'):
        hem = hip_z - (0.36 if extra == 'long' else 0.3)
        limb(scene, where, (0, 0, hip_z + 0.06), (0, 0.01, hem), 0.15, 0.19, coat if extra == 'long' else paint('#3a2d3f'))

    def arm(side, offset):
        swing = 0.0 if step is None else -stride * 0.85 * math.sin(phase + offset)
        shoulder = chest + Vector((0.205 * side, 0, 0.1))
        elbow = shoulder + Vector((0.035 * side, math.sin(swing), -math.cos(swing))) * 0.3
        fore = swing + math.radians(8 if step is None else 22)
        wrist = elbow + Vector((0.0, math.sin(fore), -math.cos(fore))) * 0.27
        limb(scene, where, shoulder, elbow, 0.062, 0.046, coat)
        limb(scene, where, elbow, wrist, 0.046, 0.036, coat)
        oval(scene, where, wrist + Vector((0, 0, -0.035)), (0.032, 0.04, 0.05), skin, 2)
        return wrist

    arm(-1, 0.0)
    hand = arm(1, math.pi)

    neck = chest + Vector((0, 0.01, 0.17))
    head = chest + Vector((0, 0.02, 0.31))
    limb(scene, where, neck + Vector((0, 0, -0.03)), head + Vector((0, 0, -0.07)), 0.052, 0.048, skin)
    oval(scene, where, head, (0.092, 0.102, 0.12), skin)
    oval(scene, where, head + Vector((0, -0.016, 0.032)), (0.103, 0.114, 0.106), hair)
    if extra == 'bag':
        limb(scene, where, chest + Vector((0.19, 0, 0.11)), hand + Vector((0.03, 0, 0.05)), 0.012, 0.012, shoes)
        oval(scene, where, hand + Vector((0.05, 0, -0.04)), (0.07, 0.14, 0.11), paint('#6b442c', 0.5))
    if extra == 'backpack':
        oval(scene, where, chest + Vector((0, -0.17, -0.02)), (0.15, 0.1, 0.2), paint('#3b2f55'))


# ---------------------------------------------------------------------------- cars

CAR_PAINTS = ['#c9cbc8', '#20242b', '#8e1f1a', '#2a4f7a', '#8f979e', '#d29a22']


def box(scene, where, size, at, material, bevel):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(at) @ Matrix.Diagonal((*size, 1)))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=3, affect='EDGES', clamp_overlap=True)
    obj(scene, bm, material, where)


def slab(scene, where, profile, width, material, bevel):
    """A side view, as points (along, up) round its outline, drawn out across to a width."""
    bm = bmesh.new()
    sides = [[bm.verts.new((x, y, z)) for y, z in profile] for x in (-width / 2, width / 2)]
    bm.faces.new(sides[0])
    bm.faces.new(sides[1][::-1])
    for i in range(len(profile)):
        j = (i + 1) % len(profile)
        bm.faces.new((sides[0][j], sides[0][i], sides[1][i], sides[1][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=3, affect='EDGES', clamp_overlap=True)
    obj(scene, bm, material, where)


def car(scene, where, color):
    """A car, its wheels on the ground, driving towards +y."""
    body = paint(color, 0.18, 0.65)
    glass = paint('#0e141c', 0.04, 0.3)
    tyre = paint('#0b0b0c', 0.9)
    hub = paint('#9aa0a6', 0.3, 0.9)
    slab(scene, where, [(2.14, 0.34), (2.2, 0.66), (2.04, 0.8), (1.0, 0.94), (-1.52, 1.0), (-2.1, 0.98), (-2.2, 0.76), (-2.14, 0.34)], 1.8, body, 0.13)
    slab(scene, where, [(1.02, 0.9), (0.34, 1.37), (-0.84, 1.4), (-1.54, 0.96)], 1.62, glass, 0.07)
    slab(scene, where, [(0.42, 1.35), (0.24, 1.45), (-0.76, 1.46), (-0.94, 1.36)], 1.58, body, 0.05)
    box(scene, where, (1.65, 0.11, 0.48), (0, -0.28, 1.17), body, 0.02)
    for x in (-0.84, 0.84):
        for y in (-1.38, 1.38):
            turn = Matrix.Translation((x, y, 0.34)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            for radius, depth, sides, material in ((0.34, 0.24, 24, tyre), (0.19, 0.27, 16, hub)):
                bm = bmesh.new()
                bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=radius, radius2=radius, depth=depth, matrix=turn)
                obj(scene, bm, material, where, False)
    for x in (-0.62, 0.62):
        box(scene, where, (0.38, 0.08, 0.14), (x, 2.17, 0.64), paint('#fff6df', 0.2, 0.0, '#fff1c8', 14.0), 0.02)
        box(scene, where, (0.38, 0.08, 0.13), (x, -2.17, 0.74), paint('#5a0d08', 0.2, 0.0, '#ff2a12', 9.0), 0.02)


# ---------------------------------------------------------------------------- the sheets


def sheet(name, spec, count, build):
    """Renders `count` cells on a grid, `build(scene, where, i)` puts the i-th figure in its cell."""
    scene = scene_for_sheets()
    MATERIALS.clear()
    columns = spec['columns']
    rows = math.ceil(count / columns)
    (cw, ch), (mw, mh), ground = spec['cell'], spec['metres'], spec['ground']
    right = Vector((1, 0, 0))
    up = Vector((0, math.sin(DOWN), math.cos(DOWN)))
    ahead = Vector((0, math.cos(DOWN), -math.sin(DOWN)))
    for i in range(count):
        column, row = i % columns, i // columns
        # The ground point of this cell, in the plane the camera looks at.
        foot = right * ((column + 0.5) * mw) + up * (-(row + 1) * mh + ground)
        build(scene, Matrix.Translation(foot), i)
    camera_data = bpy.data.cameras.new('camera')
    camera_data.type = 'ORTHO'
    camera_data.ortho_scale = max(columns * mw, rows * mh)
    camera_data.sensor_fit = 'HORIZONTAL' if columns * mw >= rows * mh else 'VERTICAL'
    camera = bpy.data.objects.new('camera', camera_data)
    middle = right * (columns * mw / 2) + up * (-rows * mh / 2)
    camera.location = middle - ahead * 40
    camera.rotation_euler = (math.radians(90) - DOWN, 0, 0)
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = columns * cw, rows * ch
    scene.render.filepath = os.path.join(WORK, f'{name}.png')
    bpy.ops.render.render(write_still=True)
    return {'cell': [cw, ch], 'metres': [mw, mh], 'ground': ground, 'columns': columns, 'rows': rows}


def people(scene, where, i):
    outfit, rest = divmod(i, HEADINGS * (STEPS + 1))
    heading, step = divmod(rest, STEPS + 1)
    turned = where @ Matrix.Rotation(-heading * math.pi / 4, 4, 'Z')
    person(scene, turned, OUTFITS[outfit], None if step == STEPS else step)


def cars(scene, where, i):
    color, heading = divmod(i, HEADINGS)
    car(scene, where @ Matrix.Rotation(-heading * math.pi / 4, 4, 'Z'), CAR_PAINTS[color])


life = {
    'people': sheet('people', PEOPLE, len(OUTFITS) * HEADINGS * (STEPS + 1), people),
    'cars': sheet('cars', CARS, len(CAR_PAINTS) * HEADINGS, cars),
}
life['people'].update(outfits=len(OUTFITS), headings=HEADINGS, steps=STEPS)
life['cars'].update(colors=len(CAR_PAINTS), headings=HEADINGS)
with open(os.path.join(WORK, 'life.json'), 'w', encoding='utf-8') as file:
    json.dump(life, file, indent=1)
print('SHEETS', json.dumps(life))
