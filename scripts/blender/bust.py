"""
Turns the marble bust into what scripts/build-model.mjs packs: its mesh in head units, the shade in its folds
and its normal map, into assets-src/bust.

The bust is "Marble Bust 01" by Rico Cilliers, from https://polyhaven.com/a/marble_bust_01 (CC0). Its .blend and
textures lie in assets-src/marble_bust_01.

  blender --background --disable-autoexec assets-src/marble_bust_01/marble_bust_01_4k.blend \
          --python scripts/blender/bust.py -- assets-src/bust
  npm run model
"""
import json
import math
import sys
from pathlib import Path

import bpy
import mathutils
import numpy as np

out = Path(sys.argv[sys.argv.index('--') + 1])
out.mkdir(parents=True, exist_ok=True)

scene = bpy.context.scene
obj = bpy.data.objects['marble_bust_01']
mesh = obj.data

# Head units, the ones everything on the site is measured in: the eyes are at height 0 and the face looks along +z.
# Scaled so that eyes, nose, mouth and chin fall where the face pinned animations expect them.
UNITS = 5.3  # per metre
EYES = 0.387  # metres above the foot of the socle
# The head is turned on its shoulders. It is turned back to face the front, and half of its lean is kept: it suits
# him, and with all of it gone the socle would lean instead.
TURN, LEAN = math.radians(9.75), math.radians(-2.5)

world = [obj.matrix_world @ v.co for v in mesh.vertices]
middle = sum((p for p in world if p.z > 0.285), mathutils.Vector()) / sum(1 for p in world if p.z > 0.285)
straight = mathutils.Matrix.Rotation(LEAN, 3, 'Y') @ mathutils.Matrix.Rotation(TURN, 3, 'Z')
world = [straight @ (p - middle) + middle for p in world]
skull = [p.y for p in world if p.z > 0.30]
# It turns about the middle of the skull. This one is deep at the back, so the axis stands a little forward of
# that, or the face would swing wide with every turn.
pivot = mathutils.Vector((middle.x, (min(skull) + max(skull)) / 2 - 0.19 / UNITS, EYES))


def up(v):
    """Blender's z is up and -y the front. Here y is up and +z the front."""
    return (v.x, v.z, -v.y)


positions = [up((p - pivot) * UNITS) for p in world]

# One vertex for every corner that differs: the picture of the stone has seams, the stone itself has none.
mesh.calc_tangents(uvmap='UVMap')
uv = mesh.uv_layers['UVMap'].uv
corners = mesh.corner_normals
split, verts, first = {}, [], {}
corner_of = [0] * len(mesh.loops)
for i, loop in enumerate(mesh.loops):
    vi = loop.vertex_index
    n = straight @ mathutils.Vector(corners[i].vector)
    t = straight @ loop.tangent
    u, v = uv[i].vector
    key = (vi, round(u, 5), round(v, 5), round(loop.bitangent_sign), tuple(round(c, 2) for c in n))
    if key not in split:
        split[key] = len(verts)
        first.setdefault(vi, split[key])
        # glTF counts the rows of a picture from the top.
        verts.append((vi, up(n), (u, 1 - v), (*up(t), loop.bitangent_sign)))
    corner_of[i] = split[key]

mesh.calc_loop_triangles()
triangles = [corner_of[i] for tri in mesh.loop_triangles for i in tri.loops]
# The edges as the artist drew them, four to a face: they make the blueprint.
edges = [first[i] for edge in mesh.edges for i in edge.vertices]

with open(out / 'mesh.bin', 'wb') as f:
    np.array([positions[v[0]] for v in verts], np.float32).tofile(f)
    np.array([v[1] for v in verts], np.float32).tofile(f)
    np.array([v[2] for v in verts], np.float32).tofile(f)
    np.array([v[3] for v in verts], np.float32).tofile(f)
    np.array([v[0] for v in verts], np.uint32).tofile(f)
    np.array(triangles, np.uint32).tofile(f)
    np.array(edges, np.uint32).tofile(f)


def raw(image, name):
    """A picture as plain bytes, top row first, three channels."""
    w, h = image.size
    pixels = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(pixels)
    rgb = pixels.reshape(h, w, 4)[::-1, :, :3]
    (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8).tofile(out / name)
    return w


# The normal map comes as EXR, which the packing script cannot read.
normal = bpy.data.images.load(str(Path(bpy.data.filepath).parent / 'textures' / 'marble_bust_01_nor_gl_4k.exr'))
normal.colorspace_settings.name = 'Non-Color'
normal_size = raw(normal, 'normal.raw')

# How much of the room every spot of the stone sees. The folds are only a few centimetres deep.
scene.render.engine = 'CYCLES'
scene.cycles.samples = 192
scene.world = scene.world or bpy.data.worlds.new('room')
scene.world.light_settings.distance = 0.06
shade = bpy.data.images.new('shade', 1024, 1024, alpha=False)
shade.colorspace_settings.name = 'Non-Color'
tree = obj.data.materials[0].node_tree
target = tree.nodes.new('ShaderNodeTexImage')
target.image = shade
tree.nodes.active = target
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
bpy.ops.object.bake(type='AO', margin=16, use_clear=True)
shade_size = raw(shade, 'ao.raw')

json.dump(
    {'vertices': len(verts), 'welded': len(mesh.vertices), 'triangles': len(triangles) // 3, 'edges': len(edges) // 2, 'normal': normal_size, 'ao': shade_size},
    open(out / 'mesh.json', 'w'),
)
ys = [p[1] for p in positions]
zs = [p[2] for p in positions]
xs = [p[0] for p in positions]
print('bust', len(verts), 'vertices,', len(triangles) // 3, 'triangles,', len(edges) // 2, 'edges')
print('x', round(min(xs), 3), round(max(xs), 3), 'y', round(min(ys), 3), round(max(ys), 3), 'z', round(min(zs), 3), round(max(zs), 3))
