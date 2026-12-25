"""
The landmarks of the road, built around their own foot: churches, fortresses, the television tower, the ski lift.
map.py puts them on the travel map, cards.py on the pictures of the places. They are far larger than life, about a
kilometre wide, or nobody could see them on the map.
"""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector


def lin(hex_):
    def f(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    h = hex_.lstrip('#')
    return tuple(f(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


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
OPENING = '#2a2420'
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

    def slab(self, x, y, turn, outline, thick, color):
        """A flat shape on a wall that faces `turn`, without a back. `outline` is (along, up), anticlockwise."""
        nx, ny = math.cos(turn), math.sin(turn)
        bm = bmesh.new()
        front, back = ([bm.verts.new((x + nx * d - ny * a, y + ny * d + nx * a, b)) for a, b in outline] for d in (thick / 2, -thick / 2))
        bm.faces.new(front)
        for i in range(len(outline)):
            j = (i + 1) % len(outline)
            bm.faces.new((front[j], front[i], back[i], back[j]))
        return self.mesh(bm, color)

    def arch(self, x, y, z, w, h, turn, color=OPENING, out=0.0):
        """A window or a door with a round head, on a wall that faces `turn`: a dark opening in a light frame."""
        nx, ny = math.cos(turn), math.sin(turn)
        for grow, lift, paint_ in ((1.5, 0.0, STONE_LIGHT), (1.0, 0.004, color)):
            r = w * grow / 2
            foot = z - (grow - 1) * w * 0.3
            head = [(r * math.cos(math.pi * i / 6), z + h + r * math.sin(math.pi * i / 6)) for i in range(7)]
            self.slab(x + nx * (out + lift), y + ny * (out + lift), turn, [(-r, foot), (r, foot), *head], 0.008, paint_)

    def cross(self, x, y, z, s, turn=0.0, color=GOLD):
        across = (math.cos(turn) * s * 0.3, math.sin(turn) * s * 0.3)
        self.tube((x, y, z), (x, y, z + s), s * 0.07, color, sides=5)
        self.tube((x - across[0], y - across[1], z + s * 0.66), (x + across[0], y + across[1], z + s * 0.66), s * 0.06, color, sides=5)

    def drum(self, x, y, z, r, h, color, cap, cap_h, sides=12, windows=True):
        """The tower of a church: a many-sided drum with arched windows, a cornice and a pointed roof."""
        self.cone(x, y, z, r, r, h, color, sides=sides)
        c = math.cos(math.pi / sides)
        if windows:
            for i in range(0, sides, 1 if r > 0.06 else 2):
                a = 2 * math.pi * (i + 0.5) / sides
                self.arch(x + math.cos(a) * r * c, y + math.sin(a) * r * c, z + h * 0.2, r * 0.2, h * 0.46, a)
        for lift, wide, tall_ in ((h * 0.86, 1.08, 0.05), (h * 0.95, 1.14, 0.05)):
            self.cone(x, y, z + lift, r * wide, r * wide, h * tall_, STONE_DARK, sides=sides)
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
        # A cornice under every roof, and a plinth round the foot.
        for u, v, w, d, top in ((0, 0, 1.0, 0.44, 0.34), (0.06, 0, 0.4, 0.72, 0.38)):
            self.box(*at(s * u, s * v), z + s * top * tall - s * 0.018, s * (w + 0.03), s * (d + 0.03), s * 0.022, STONE_DARK, turn=turn)
            self.box(*at(s * u, s * v), z, s * (w + 0.04), s * (d + 0.04), s * 0.035, STONE_DARK, turn=turn)
        # Windows along the nave, in the ends of the arms, and the door in the west.
        for side in (-1, 1):
            for u in (-0.34, -0.22, 0.38):
                self.arch(*at(s * u, side * s * 0.22), z + s * 0.11 * tall, s * 0.028, s * 0.1 * tall, turn + side * math.pi / 2)
            self.arch(*at(s * 0.06, side * s * 0.36), z + s * 0.13 * tall, s * 0.05, s * 0.13 * tall, turn + side * math.pi / 2)
        self.arch(*at(s * 0.5, 0), z + s * 0.12 * tall, s * 0.045, s * 0.12 * tall, turn)
        self.arch(*at(-s * 0.5, 0), z, s * 0.09, s * 0.14, turn + math.pi, color=ROOF_DARK)
        # Small crosses on the gable ends.
        for u, v, top in ((0.5, 0, 0.47), (-0.5, 0, 0.47), (0.06, 0.36, 0.51), (0.06, -0.36, 0.51)):
            self.cross(*at(s * u, s * v), z + s * top * tall - s * 0.01, s * 0.07, turn + math.pi / 2)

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

    def wall(self, points, z, height, thick, color=STONE, battlements=True):
        for (ax, ay), (bx, by) in zip(points, points[1:]):
            long = math.hypot(bx - ax, by - ay)
            a = math.atan2(by - ay, bx - ax)
            self.box((ax + bx) / 2, (ay + by) / 2, z, long, thick, height, color, turn=a)
            if not battlements:
                self.box((ax + bx) / 2, (ay + by) / 2, z + height, long, thick * 1.25, height * 0.12, STONE_DARK, turn=a)
                continue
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
    m.wall(ring, -0.06, 0.11, 0.035, STONE_DARK, battlements=False)
    m.church(0.07, 0.03, 0.0, 0.48, STONE, ROOF_DARK, tall=1.12)
    # The bell tower stands free beside it: a square foot with a door, an open belfry of arches, a stone cone.
    m.box(-0.24, -0.08, 0.0, 0.15, 0.15, 0.22, STONE)
    m.box(-0.24, -0.08, 0.215, 0.165, 0.165, 0.016, STONE_DARK)
    m.arch(-0.315, -0.08, 0.0, 0.05, 0.07, math.pi, color=ROOF_DARK)
    m.arch(-0.24, -0.155, 0.09, 0.022, 0.05, -math.pi / 2)
    m.cone(-0.24, -0.08, 0.23, 0.085, 0.085, 0.13, STONE_LIGHT, sides=8)
    c = math.cos(math.pi / 8)
    for i in range(8):
        a = math.tau * (i + 0.5) / 8
        m.arch(-0.24 + math.cos(a) * 0.085 * c, -0.08 + math.sin(a) * 0.085 * c, 0.25, 0.034, 0.06, a)
    m.cone(-0.24, -0.08, 0.355, 0.098, 0.098, 0.014, STONE_DARK, sides=8)
    m.cone(-0.24, -0.08, 0.369, 0.105, 0.004, 0.17, ROOF_DARK, sides=8)
    m.cross(-0.24, -0.08, 0.53, 0.06)
    return m


def lift(site, heights, chalet=1.0):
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
    turn = math.radians(45)
    for off in (-0.062, 0.062):
        shift = Vector((off, off, 0))
        for a, b in zip(tops, tops[1:]):
            m.tube(a + shift, b + shift, 0.007, '#4a4f52', sides=4)
            # One cabin a span, the two sides out of step: red below, a band of windows, a steel roof.
            c = a.lerp(b, 0.3 if off < 0 else 0.7) + shift
            m.tube(c, c + Vector((0, 0, -0.06)), 0.004, '#4a4f52', sides=4)
            z = c.z - 0.11
            m.box(c.x, c.y, z, 0.056, 0.044, 0.05, RED, turn=turn)
            m.box(c.x, c.y, z + 0.022, 0.058, 0.046, 0.018, OPENING, turn=turn)
            m.box(c.x, c.y, z + 0.05, 0.062, 0.05, 0.008, STEEL, turn=turn)
    for k, (dx, dy, w, turn) in enumerate(((0.75, -0.75, 0.42, 0.5), (0.35, -0.95, 0.3, -0.3), (1.05, -0.45, 0.26, 1.2), (0.95, -1.05, 0.34, 0.1))):
        x, y = site[0] + dx, site[1] + dy
        z = heights(x, y)
        w *= chalet
        m.box(x, y, z - 0.15 * chalet, w, w * 0.55, 0.3 * chalet, '#b98b62' if k % 2 else WHITE, turn=turn)
        m.roof(x, y, z + 0.15 * chalet, w * 1.14, w * 0.7, w * 0.34, ROOF_DARK if k % 2 else ROOF, turn=turn)
    return m
