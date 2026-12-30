# SHINKAI procedural vehicle builder for Blender 4.5 (run headless).
#
# Builds a complete, original car from a JSON spec: lofted subdivision body
# with wheel arches, panel gaps, glazing openings and light recesses cut with
# booleans and ray casts against the real surface; wheels with tyres, rims,
# discs and calipers; a full interior with a driver. Exports one GLB with
# named nodes the engine animates (wheels, steering wheel, lights).
#
# Blender axes here: +X right, +Y forward (nose), +Z up. glTF export makes
# the car face -Z in three.js.
import bpy, bmesh, json, math, os, sys
from mathutils import Vector, Matrix, Euler

TAU = math.pi * 2
SKIP = set(x for x in os.environ.get('SHINKAI_SKIP', '').split(',') if x)


# ----------------------------------------------------------------- helpers
def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.curves, bpy.data.images):
        for b in list(block):
            if b.users == 0:
                block.remove(b)


def link(obj):
    bpy.context.collection.objects.link(obj)
    return obj


def mesh_object(name, verts, faces, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], [list(f) for f in faces])
    mesh.update()
    if smooth:
        mesh.shade_smooth()
    return link(bpy.data.objects.new(name, mesh))


def set_active(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply_modifier(obj, mod):
    set_active(obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def subsurf(obj, levels=2):
    mod = obj.modifiers.new('subd', 'SUBSURF')
    mod.levels = levels
    mod.render_levels = levels
    apply_modifier(obj, mod)


def boolean(obj, cutter, operation='DIFFERENCE', transfer=True, delete=True):
    mod = obj.modifiers.new('bool', 'BOOLEAN')
    mod.operation = operation
    mod.object = cutter
    mod.solver = 'EXACT'
    if transfer:
        mod.material_mode = 'TRANSFER'
    apply_modifier(obj, mod)
    if delete:
        bpy.data.objects.remove(cutter, do_unlink=True)


def bevel(obj, width=0.004, segments=2, angle=math.radians(40)):
    mod = obj.modifiers.new('bevel', 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = angle
    apply_modifier(obj, mod)


def box(name, center, size, rotation=(0, 0, 0), material=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center, rotation=rotation)
    obj = bpy.context.object
    obj.name = name
    obj.scale = size
    set_active(obj)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if material:
        obj.data.materials.append(material)
    return obj


def cylinder(name, center, radius, depth, rotation=(0, 0, 0), segments=48, material=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=depth, location=center, rotation=rotation)
    obj = bpy.context.object
    obj.name = name
    if material:
        obj.data.materials.append(material)
    return obj


def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


# --------------------------------------------------------------- materials
def material(name, base, roughness=0.5, metallic=0.0, coat=0.0, coat_roughness=0.03,
             emission=None, emission_strength=0.0, alpha=1.0, transmission=0.0, ior=1.45):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*base, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Coat Weight'].default_value = coat
    bsdf.inputs['Coat Roughness'].default_value = coat_roughness
    bsdf.inputs['Alpha'].default_value = alpha
    bsdf.inputs['IOR'].default_value = ior
    if transmission > 0:
        bsdf.inputs['Transmission Weight'].default_value = transmission
    if emission is not None:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1.0)
        bsdf.inputs['Emission Strength'].default_value = emission_strength
    if alpha < 1.0 or transmission > 0:
        mat.blend_method = 'BLEND' if hasattr(mat, 'blend_method') else mat.blend_method
    return mat


def palette(spec):
    hex_colour = spec.get('colour', '#888888').lstrip('#')
    rgb = tuple(int(hex_colour[i:i + 2], 16) / 255 for i in (0, 2, 4))
    srgb_to_linear = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    paint_rgb = tuple(srgb_to_linear(c) for c in rgb)
    return {
        'Paint': material('Paint', paint_rgb, roughness=0.42, metallic=0.55, coat=1.0, coat_roughness=0.02),
        'PaintDark': material('PaintDark', (0.01, 0.01, 0.012), roughness=0.3, metallic=0.3, coat=1.0),
        'Trim': material('Trim', (0.012, 0.012, 0.013), roughness=0.62),
        'Rubber': material('Tyre', (0.016, 0.016, 0.017), roughness=0.88),
        'Rim': material('Rim', (0.78, 0.79, 0.8), roughness=0.22, metallic=1.0),
        'RimDark': material('RimDark', (0.08, 0.08, 0.085), roughness=0.35, metallic=1.0),
        'BrakeDisc': material('BrakeDisc', (0.42, 0.42, 0.43), roughness=0.45, metallic=1.0),
        'Caliper': material('Caliper', (0.6, 0.02, 0.02), roughness=0.4),
        'Glass': material('Glass', (0.12, 0.14, 0.16), roughness=0.03, alpha=0.42),
        'LampGlass': material('LampGlass', (0.9, 0.92, 0.95), roughness=0.04, alpha=0.3),
        'Headlight': material('Headlight', (1, 1, 1), roughness=0.3, emission=(1.0, 0.97, 0.9), emission_strength=12.0),
        'Taillight': material('Taillight', (0.5, 0.0, 0.0), roughness=0.3, emission=(1.0, 0.04, 0.02), emission_strength=6.0),
        'Indicator': material('Indicator', (0.8, 0.4, 0.05), roughness=0.3, emission=(1.0, 0.5, 0.05), emission_strength=0.0),
        'Reverse': material('Reverse', (0.8, 0.8, 0.8), roughness=0.3, emission=(1.0, 1.0, 1.0), emission_strength=0.0),
        'Interior': material('Interior', (0.035, 0.033, 0.03), roughness=0.82),
        'Leather': material('Leather', (0.05, 0.045, 0.04), roughness=0.6),
        'Alcantara': material('Alcantara', (0.02, 0.02, 0.022), roughness=0.95),
        'Carbon': material('Carbon', (0.02, 0.02, 0.021), roughness=0.28, coat=1.0),
        'Aluminium': material('Aluminium', (0.6, 0.61, 0.62), roughness=0.35, metallic=1.0),
        'Chrome': material('Chrome', (0.9, 0.9, 0.92), roughness=0.08, metallic=1.0),
        'Screen': material('Screen', (0.02, 0.03, 0.05), roughness=0.1, emission=(0.3, 0.5, 0.9), emission_strength=1.5),
        'Skin': material('Skin', (0.55, 0.36, 0.27), roughness=0.65),
        'Suit': material('Suit', (0.03, 0.03, 0.035), roughness=0.85),
        'Helmet': material('Helmet', (0.9, 0.9, 0.92), roughness=0.2, coat=1.0),
        'Exhaust': material('Exhaust', (0.5, 0.5, 0.52), roughness=0.3, metallic=1.0),
    }


# ------------------------------------------------------------------ body
# Station keys: t, floor, sillX, sillY, beltX, beltY, fenderX, sideTop, centerTop.
# Ring order starts at the bottom centre and runs outward and over the top.
def ring_points(st):
    f, sx, sy, bx, by, fx, stop, ctop = (st[k] for k in ('floor', 'sillX', 'sillY', 'beltX', 'beltY', 'fenderX', 'sideTop', 'centerTop'))
    door_x = lerp(sx, bx, 0.5) * 0.985
    door_y = lerp(sy, by, 0.5)
    half = [
        (0.0, f),
        (sx * 0.6, f),
        (sx * 0.95, f + 0.012),
        (sx * 0.975, sy - 0.04),
        (sx, sy),
        (door_x, door_y),
        (bx - 0.012, by - 0.02),
        (bx, by),
        (fx, lerp(by, stop, 0.5)),
        (fx * 0.96, stop),
        (fx * 0.6, lerp(stop, ctop, 0.75)),
        (fx * 0.25, ctop),
        (0.0, ctop),
    ]
    return half + [(-x, z) for (x, z) in reversed(half[1:-1])]


def station_at(stations, t):
    """Catmull-Rom interpolation between key stations for a smooth loft."""
    if t <= stations[0]['t']:
        return dict(stations[0])
    if t >= stations[-1]['t']:
        return dict(stations[-1])
    for i in range(len(stations) - 1):
        a, b = stations[i], stations[i + 1]
        if a['t'] <= t <= b['t']:
            p0 = stations[max(i - 1, 0)]
            p3 = stations[min(i + 2, len(stations) - 1)]
            u = (t - a['t']) / (b['t'] - a['t'])
            out = {'t': t}
            for k in a:
                if k == 't':
                    continue
                m1 = (b[k] - p0[k]) / max(b['t'] - p0['t'], 1e-6) * (b['t'] - a['t'])
                m2 = (p3[k] - a[k]) / max(p3['t'] - a['t'], 1e-6) * (b['t'] - a['t'])
                u2, u3 = u * u, u * u * u
                out[k] = (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * b[k] + (u3 - u2) * m2
            return out
    return dict(stations[-1])


def resample_stations(stations, count):
    """Dense stations for a smoother loft before subdivision."""
    return [station_at(stations, i / (count - 1)) for i in range(count)]


def build_body_loft(spec, stations, mat_paint, mat_inner):
    L = spec['length']
    y_nose = spec['wheelbase'] / 2 + spec['overhangF']
    rings = []
    verts = []
    faces = []
    n = len(ring_points(stations[0]))
    for st in stations:
        y = y_nose - st['t'] * L
        ring = [(x, y, z) for (x, z) in ring_points(st)]
        verts.extend(ring)
    rows = len(stations)
    for r in range(rows - 1):
        for i in range(n):
            a = r * n + i
            b = r * n + (i + 1) % n
            c = (r + 1) * n + (i + 1) % n
            d = (r + 1) * n + i
            faces.append((a, b, c, d))
    # Caps: fans to a point slightly beyond the end rings.
    front_centre = len(verts)
    verts.append((0, y_nose + 0.01, (stations[0]['floor'] + stations[0]['centerTop']) / 2))
    back_centre = len(verts)
    verts.append((0, y_nose - L - 0.01, (stations[-1]['floor'] + stations[-1]['centerTop']) / 2))
    for i in range(n):
        faces.append((front_centre, (i + 1) % n, i))
        base = (rows - 1) * n
        faces.append((back_centre, base + i, base + (i + 1) % n))
    obj = mesh_object('body', verts, faces)
    obj.data.materials.append(mat_paint)
    obj.data.materials.append(mat_inner)
    # Crease the fender ridge and the beltline so subdivision keeps them crisp.
    edge_index = {tuple(sorted(e.vertices)): e.index for e in obj.data.edges}
    creases = obj.data.attributes.get('crease_edge') or obj.data.attributes.new('crease_edge', 'FLOAT', 'EDGE')
    n_half = 13
    for r in range(rows - 1):
        for idx, weight in ((7, 0.55), (9, 0.7)):
            for ring_idx in (idx, n - 1 - idx):
                key = tuple(sorted((r * n + ring_idx, (r + 1) * n + ring_idx)))
                if key in edge_index:
                    creases.data[edge_index[key]].value = weight
    return obj, y_nose


def ray_hit(obj, origin, direction):
    """World-space hit on the evaluated mesh, or None."""
    inv = obj.matrix_world.inverted()
    o = inv @ Vector(origin)
    d = (inv.to_3x3() @ Vector(direction)).normalized()
    ok, loc, normal, index = obj.ray_cast(o, d)
    if not ok:
        return None
    wloc = obj.matrix_world @ loc
    wnormal = (obj.matrix_world.to_3x3().inverted().transposed() @ normal).normalized()
    return wloc, wnormal


def oriented_box(name, centre, normal, tangent, length, thickness, depth, material=None):
    """Box centred on `centre`, thin along `tangent x normal`, `depth` along -normal."""
    normal = Vector(normal).normalized()
    tangent = Vector(tangent) - normal * Vector(tangent).dot(normal)
    tangent.normalize()
    bitangent = normal.cross(tangent)
    rot = Matrix((tangent, bitangent, normal)).transposed().to_euler()
    centre = Vector(centre) + normal * (0.01 - depth / 2)
    return box(name, centre, (length, thickness, depth), rot, material)


def panel_gap(body, mat_trim, path, ray_dir, width=0.006, depth=0.012):
    """Cut a narrow groove along `path` (points in the plane facing `ray_dir`)."""
    ray_dir = Vector(ray_dir)
    # Subdivide so each cutter follows the curved surface instead of bridging it.
    dense = []
    for pa, pb in zip(path, path[1:]):
        pa, pb = Vector(pa), Vector(pb)
        steps = max(1, int((pb - pa).length / 0.08))
        for i in range(steps):
            dense.append(pa.lerp(pb, i / steps))
    dense.append(Vector(path[-1]))
    hits = []
    for p in dense:
        h = ray_hit(body, Vector(p) - ray_dir * 5.0, ray_dir)
        if h is None:
            h = ray_hit(body, Vector(p) + ray_dir * 5.0, -ray_dir)
        if h is not None:
            hits.append(h)
    if len(hits) < 2:
        return
    # One continuous tube per path: a rectangle swept along the surface hits.
    # Overlapping cutters confuse the exact solver, so each line is a single mesh.
    rings = []
    for i, (p, n) in enumerate(hits):
        if i == 0:
            tangent = hits[1][0] - p
        elif i == len(hits) - 1:
            tangent = p - hits[i - 1][0]
        else:
            tangent = hits[i + 1][0] - hits[i - 1][0]
        n = n.normalized()
        tangent = (tangent - n * tangent.dot(n)).normalized()
        bitangent = n.cross(tangent).normalized()
        # Extend the ends by half a width so corners meet cleanly.
        ext = tangent * (width * 0.5) * (-1 if i == 0 else 1 if i == len(hits) - 1 else 0)
        c = p + ext
        rings.append([
            c + bitangent * (width / 2) + n * 0.012,
            c - bitangent * (width / 2) + n * 0.012,
            c - bitangent * (width / 2) - n * depth,
            c + bitangent * (width / 2) - n * depth,
        ])
    verts, faces = [], []
    for ring in rings:
        verts.extend(tuple(v) for v in ring)
    for r in range(len(rings) - 1):
        for k in range(4):
            a, b = r * 4 + k, r * 4 + (k + 1) % 4
            faces.append((a, b, b + 4, a + 4))
    faces.append((0, 1, 2, 3))
    base = (len(rings) - 1) * 4
    faces.append((base + 3, base + 2, base + 1, base))
    tube = mesh_object('gap', verts, faces, smooth=False)
    tube.data.materials.append(mat_trim)
    boolean(body, tube)


def prism_cutter(name, polygon, ray_dir, depth_in, depth_out, material):
    """Extrude a planar polygon along ray_dir from outside the surface to depth_in."""
    ray_dir = Vector(ray_dir).normalized()
    poly = [Vector(p) for p in polygon]
    centre = sum(poly, Vector()) / len(poly)
    # Build a frame: ray_dir plus the in-plane axes.
    helper = Vector((0, 0, 1)) if abs(ray_dir.z) < 0.9 else Vector((0, 1, 0))
    u = ray_dir.cross(helper).normalized()
    v = ray_dir.cross(u).normalized()
    verts = []
    for d in (-depth_out, depth_in):
        for p in poly:
            verts.append(p - ray_dir * d)
    n = len(poly)
    faces = [tuple(range(n)), tuple(range(n, 2 * n))[::-1]]
    for i in range(n):
        faces.append((i, (i + 1) % n, n + (i + 1) % n, n + i))
    obj = mesh_object(name, verts, faces, smooth=False)
    obj.data.materials.append(material)
    return obj


# -------------------------------------------------------------- geometry queries on the spec
class CarGeometry:
    def __init__(self, spec, stations, y_nose):
        self.spec = spec
        self.stations = stations
        self.y_nose = y_nose
        self.L = spec['length']
        self.wb = spec['wheelbase']
        self.axle_f = self.wb / 2
        self.axle_r = -self.wb / 2

    def t_of_y(self, y):
        return (self.y_nose - y) / self.L

    def y_of_t(self, t):
        return self.y_nose - t * self.L

    def top_height(self, t, x=0.0):
        st = station_at(self.stations, t)
        ax = abs(x)
        if ax >= st['fenderX']:
            return st['sideTop']
        return lerp(st['centerTop'], st['sideTop'], smoothstep(ax / max(st['fenderX'], 1e-3)))

    def side_x(self, t, z):
        st = station_at(self.stations, t)
        pts = ring_points(st)[:13]
        best = 0.0
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            lo, hi = min(z0, z1), max(z0, z1)
            if lo <= z <= hi and hi - lo > 1e-6:
                best = max(best, lerp(x0, x1, (z - z0) / (z1 - z0)))
        return best

    def wheel(self, front):
        s = self.spec
        r = s['wheelRF'] if front else s['wheelRR']
        track = s['trackF'] if front else s['trackR']
        y = self.axle_f if front else self.axle_r
        width = s['tyreWF'] if front else s['tyreWR']
        return {'r': r, 'x': track / 2, 'y': y, 'z': r, 'width': width, 'rim': s['rimF'] if front else s['rimR']}


# ------------------------------------------------------------------ wheels
def build_wheel(name, geo, front, mats):
    w = geo.wheel(front)
    r, width, rim_in = w['r'], w['width'], w['rim']
    rim_r = rim_in * 0.0254 / 2
    parts = []
    # Tyre: revolve a profile with shoulder rounding and three tread grooves.
    hw = width / 2
    profile = []
    seg = 10
    for i in range(seg + 1):  # inner sidewall up to the shoulder
        a = math.pi * i / seg
        profile.append((hw - 0.012 - 0.012 * math.cos(a), rim_r + 0.01 + (r - rim_r - 0.03) * math.sin(a) * 0.0 + (r - rim_r - 0.025) * (1 - math.cos(a)) / 2))
    # Simpler, explicit profile: (radius, lateral) pairs from one bead to the other.
    profile = [
        (rim_r + 0.008, -hw + 0.0), (rim_r + 0.03, -hw + 0.005), (r - 0.035, -hw + 0.004), (r - 0.012, -hw + 0.012),
        (r, -hw + 0.03), (r, -hw * 0.45), (r - 0.007, -hw * 0.4), (r, -hw * 0.35), (r, -hw * 0.08),
        (r - 0.007, -hw * 0.03), (r, hw * 0.02), (r, hw * 0.35), (r - 0.007, hw * 0.4), (r, hw * 0.45),
        (r, hw - 0.03), (r - 0.012, hw - 0.012), (r - 0.035, hw - 0.004), (rim_r + 0.03, hw - 0.005), (rim_r + 0.008, hw),
    ]
    verts, faces = [], []
    n = 72
    for (rad, lat) in profile:
        for i in range(n):
            a = TAU * i / n
            # Axle along X: radial in Y/Z plane, lateral along X.
            verts.append((lat, rad * math.cos(a), rad * math.sin(a)))
    m = len(profile)
    for j in range(m - 1):
        for i in range(n):
            a = j * n + i
            b = j * n + (i + 1) % n
            c = (j + 1) * n + (i + 1) % n
            d = (j + 1) * n + i
            faces.append((a, b, c, d))
    tyre = mesh_object(name + '_tyre', verts, faces)
    tyre.data.materials.append(mats['Rubber'])
    parts.append(tyre)
    # Rim barrel and lip.
    verts, faces = [], []
    barrel = [(rim_r, -hw + 0.01), (rim_r, hw - 0.01), (rim_r - 0.004, hw - 0.004), (rim_r - 0.03, hw - 0.002),
              (rim_r - 0.045, hw - 0.03), (rim_r - 0.05, hw - 0.045), (rim_r - 0.05, -hw + 0.04), (rim_r - 0.035, -hw + 0.03)]
    for (rad, lat) in barrel:
        for i in range(n):
            a = TAU * i / n
            verts.append((lat, rad * math.cos(a), rad * math.sin(a)))
    m = len(barrel)
    for j in range(m - 1):
        for i in range(n):
            faces.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    rim = mesh_object(name + '_barrel', verts, faces)
    rim.data.materials.append(mats['Rim'])
    parts.append(rim)
    # Spokes: tapered boxes from hub to lip.
    spokes = 5 if geo.spec['style'].get('rimStyle', 'five') == 'five' else 10
    face_x = hw - 0.035
    for k in range(spokes):
        a = TAU * k / spokes
        length = rim_r - 0.05
        mid = (face_x - 0.012, math.cos(a) * (0.05 + length / 2), math.sin(a) * (0.05 + length / 2))
        sp = box(f'{name}_spoke', mid, (0.022, length, 0.03 if spokes == 5 else 0.016), (a + math.pi / 2, 0, 0), mats['Rim'])
        parts.append(sp)
    hub = cylinder(name + '_hub', (face_x - 0.01, 0, 0), 0.07, 0.03, (0, math.pi / 2, 0), 32, mats['Rim'])
    parts.append(hub)
    cap = cylinder(name + '_cap', (face_x + 0.006, 0, 0), 0.03, 0.006, (0, math.pi / 2, 0), 24, mats['RimDark'])
    parts.append(cap)
    for k in range(5):
        a = TAU * k / 5
        nut = cylinder(name + '_nut', (face_x + 0.004, math.cos(a) * 0.045, math.sin(a) * 0.045), 0.008, 0.01, (0, math.pi / 2, 0), 6, mats['Chrome'])
        parts.append(nut)
    # Brake disc and caliper (disc spins with the wheel; caliper is separate).
    disc_r = rim_r - 0.06
    disc = cylinder(name + '_disc', (0, 0, 0), disc_r, 0.032, (0, math.pi / 2, 0), 64, mats['BrakeDisc'])
    parts.append(disc)
    bell = cylinder(name + '_bell', (0.012, 0, 0), disc_r * 0.45, 0.05, (0, math.pi / 2, 0), 32, mats['RimDark'])
    parts.append(bell)
    # Join wheel parts into one object with the origin at the hub.
    set_active(tyre)
    for p in parts[1:]:
        p.select_set(True)
    bpy.ops.object.join()
    tyre.name = name
    tyre.location = (w['x'] if front else w['x'], w['y'], w['z'])
    # Mirror the wheel for the left side later by scaling; the mesh is built for the right.
    set_active(tyre)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return tyre


def mirror_x(obj, name):
    """Copy an object mirrored across X=0 (right-hand built part to the left)."""
    m = obj.copy()
    m.data = obj.data.copy()
    m.name = name
    m.scale = (-1, 1, 1)
    link(m)
    set_active(m)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    m.data.flip_normals()
    return m


def build_caliper(name, geo, front, mats):
    w = geo.wheel(front)
    disc_r = w['rim'] * 0.0254 / 2 - 0.06
    a = math.radians(20 if front else 160)
    pos = (w['x'] - w['width'] / 2 + 0.035, w['y'] + math.cos(a) * disc_r * 0.82, w['z'] + math.sin(a) * disc_r * 0.82)
    cal = box(name, pos, (0.06, 0.09, disc_r * 0.42), (a - math.pi / 2, 0, 0), mats['Caliper'])
    return cal


# --------------------------------------------------------------- interior
def build_interior(geo, body, mats, cabin):
    """Cabin floor, dashboard, console, seats, steering wheel and driver."""
    parts = []
    st = geo.stations
    t_ws, t_rear = cabin['windshield'], cabin['rear']
    y_ws = geo.y_of_t(t_ws)
    y_rear = geo.y_of_t(t_rear)
    floor_z = station_at(st, (t_ws + t_rear) / 2)['floor'] + 0.03
    width = min(station_at(st, t)['sillX'] for t in [t_ws, t_rear]) * 2 - 0.16
    length = y_ws - y_rear
    cy = (y_ws + y_rear) / 2
    parts.append(box('cabin_floor', (0, cy, floor_z), (width, length, 0.02), material=mats['Interior']))
    # Dashboard: a lofted slab under the windshield.
    dash_h = station_at(st, t_ws)['beltY'] - floor_z + 0.05
    dash = box('dashboard', (0, y_ws - 0.22, floor_z + dash_h / 2 - 0.05), (width * 0.96, 0.46, dash_h * 0.55), (math.radians(-8), 0, 0), mats['Interior'])
    parts.append(dash)
    top = box('dash_top', (0, y_ws - 0.18, floor_z + dash_h - 0.08), (width * 0.96, 0.5, 0.03), (math.radians(-4), 0, 0), mats['Leather'])
    parts.append(top)
    screen = box('dash_screen', (0, y_ws - 0.3, floor_z + dash_h - 0.13), (0.32, 0.01, 0.12), (math.radians(-20), 0, 0), mats['Screen'])
    parts.append(screen)
    # Centre console and tunnel.
    parts.append(box('console', (0, cy - 0.25, floor_z + 0.12), (0.26, length * 0.55, 0.2), material=mats['Carbon']))
    # Seats.
    for side in (-1, 1):
        x = side * 0.36
        sy = cy - 0.15
        cushion = box('seat_cushion', (x, sy, floor_z + 0.16), (0.46, 0.5, 0.14), material=mats['Alcantara'])
        back = box('seat_back', (x, sy - 0.3, floor_z + 0.52), (0.44, 0.14, 0.62), (math.radians(-14), 0, 0), mats['Alcantara'])
        headrest = box('headrest', (x, sy - 0.4, floor_z + 0.92), (0.22, 0.12, 0.16), (math.radians(-14), 0, 0), mats['Alcantara'])
        for bolster in (-1, 1):
            parts.append(box('seat_bolster', (x + bolster * 0.22, sy, floor_z + 0.24), (0.08, 0.44, 0.16), material=mats['Alcantara']))
            parts.append(box('back_bolster', (x + bolster * 0.21, sy - 0.28, floor_z + 0.52), (0.08, 0.12, 0.5), (math.radians(-14), 0, 0), mats['Alcantara']))
        parts += [cushion, back, headrest]
    # Door cards (inner panels).
    for side in (-1, 1):
        x = side * (width / 2 - 0.01)
        parts.append(box('door_card', (x, cy, floor_z + 0.3), (0.03, length * 0.8, 0.5), material=mats['Interior']))
    # Steering wheel and column (left-hand drive), exported separately for animation.
    wheel_x = -0.36
    sw_z = floor_z + dash_h - 0.16
    sw_y = y_ws - 0.42
    sw = torus('steering_wheel', (wheel_x, sw_y, sw_z), 0.17, 0.017, mats['Leather'], rotation=(math.radians(65), 0, 0))
    column = cylinder('steering_column', (wheel_x, sw_y + 0.1, sw_z - 0.03), 0.03, 0.26, (math.radians(65), 0, 0), 16, mats['Interior'])
    hub = cylinder('steering_hub', (wheel_x, sw_y + 0.005, sw_z + 0.002), 0.05, 0.04, (math.radians(65), 0, 0), 24, mats['Aluminium'])
    spokes = [box('sw_spoke', (wheel_x + dx, sw_y + 0.01, sw_z - 0.02), (0.14, 0.025, 0.02), (0, 0, 0), mats['Aluminium']) for dx in (-0.08, 0.08)]
    spokes.append(box('sw_spoke', (wheel_x, sw_y + 0.02, sw_z - 0.09), (0.025, 0.025, 0.12), (0, 0, 0), mats['Aluminium']))
    set_active(sw)
    for p in [hub] + spokes:
        p.select_set(True)
    bpy.ops.object.join()
    sw.name = 'steering_wheel'
    # Move the origin to the wheel centre so the engine rotates it in place.
    set_active(sw)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    parts.append(column)
    # Rear-view mirror.
    parts.append(box('mirror', (0, y_ws - 0.1, station_at(st, t_ws)['centerTop'] - 0.12), (0.22, 0.03, 0.07), material=mats['Trim']))
    # Driver: torso, head with helmet, arms to the wheel, legs under the dash.
    dx = wheel_x
    torso = box('driver_torso', (dx, sw_y - 0.5, floor_z + 0.55), (0.42, 0.26, 0.56), (math.radians(-12), 0, 0), mats['Suit'])
    neck = cylinder('driver_neck', (dx, sw_y - 0.44, floor_z + 0.86), 0.05, 0.1, (0, 0, 0), 12, mats['Skin'])
    head = sphere('driver_head', (dx, sw_y - 0.43, floor_z + 0.98), 0.11, mats['Helmet'])
    parts += [torso, neck, head]
    for side in (-1, 1):
        shoulder = Vector((dx + side * 0.22, sw_y - 0.46, floor_z + 0.76))
        hand = Vector((wheel_x + side * 0.16, sw_y + 0.03, sw_z + 0.02))
        parts.append(limb('driver_arm', shoulder, hand, 0.045, mats['Suit']))
        hip = Vector((dx + side * 0.1, sw_y - 0.55, floor_z + 0.28))
        knee = Vector((dx + side * 0.11, sw_y - 0.22, floor_z + 0.4))
        foot = Vector((dx + side * 0.11, sw_y - 0.05, floor_z + 0.1))
        parts.append(limb('driver_thigh', hip, knee, 0.07, mats['Suit']))
        parts.append(limb('driver_shin', knee, foot, 0.055, mats['Suit']))
    # Join the static interior into one mesh.
    set_active(parts[0])
    for p in parts[1:]:
        p.select_set(True)
    bpy.ops.object.join()
    parts[0].name = 'interior'
    return parts[0], sw


def torus(name, centre, major, minor, mat, rotation=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(location=centre, major_radius=major, minor_radius=minor, major_segments=48, minor_segments=12, rotation=rotation)
    obj = bpy.context.object
    obj.name = name
    obj.data.shade_smooth()
    obj.data.materials.append(mat)
    return obj


def sphere(name, centre, radius, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(location=centre, radius=radius, segments=24, ring_count=16)
    obj = bpy.context.object
    obj.name = name
    obj.data.shade_smooth()
    obj.data.materials.append(mat)
    return obj


def limb(name, a, b, radius, mat):
    a, b = Vector(a), Vector(b)
    mid = (a + b) / 2
    d = b - a
    length = d.length
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=radius, depth=length, location=mid)
    obj = bpy.context.object
    obj.name = name
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = d.to_track_quat('Z', 'Y')
    obj.data.shade_smooth()
    obj.data.materials.append(mat)
    return obj


# ------------------------------------------------------------------ lights
def build_lights(geo, body, mats, style):
    """Headlights, taillights, exhausts, mirrors and aero parts. Returns light nodes."""
    nodes = []
    st = geo.stations
    L = geo.L
    y_nose = geo.y_nose
    # --- headlights: recessed slash on each front corner.
    for side in (-1, 1):
        t = 0.085
        stt = station_at(st, t)
        x = side * stt['beltX'] * 0.66
        y = geo.y_of_t(t)
        h = ray_hit(body, Vector((x, y + 3, stt['centerTop'] + 1)), Vector((0, -1, -0.35)))
        if h is None:
            continue
        p, n = h
        tangent = Vector((1, 0.25, 0.1))
        cutter = oriented_box('lamp_cut', p + n * 0.0, n, tangent, 0.5, 0.13, 0.08, mats['Trim'])
        boolean(body, cutter)
        led = oriented_box('headlight_led', p - n * 0.05, n, tangent, 0.44, 0.06, 0.012, mats['Headlight'])
        led.name = f'headlight_{"r" if side > 0 else "l"}'
        nodes.append(led)
        # Glass cover flush with the surface.
        cover = oriented_box('lamp_glass', p - n * 0.004, n, tangent, 0.48, 0.12, 0.004, mats['LampGlass'])
        nodes.append(cover)
        # Amber indicator strip at the outer edge.
        ind = oriented_box('indicator', p - n * 0.035 + Vector((side * 0.2, 0, 0)), n, tangent, 0.06, 0.04, 0.01, mats['Indicator'])
        ind.name = f'indicator_front_{"r" if side > 0 else "l"}'
        nodes.append(ind)
    # --- taillight bar across the tail.
    tail_t = 0.985
    stt = station_at(st, tail_t)
    y = geo.y_of_t(tail_t)
    z_bar = stt['beltY'] + (stt['sideTop'] - stt['beltY']) * 0.45
    width = stt['sillX'] * 1.8
    bar = box('taillight_bar', (0, y - 0.012, z_bar), (width, 0.03, 0.06), material=mats['Taillight'])
    nodes.append(bar)
    for side in (-1, 1):
        round_lamp = cylinder(f'taillight_{"r" if side > 0 else "l"}', (side * width * 0.36, y - 0.03, z_bar), 0.07, 0.02, (math.pi / 2, 0, 0), 32, mats['Taillight'])
        nodes.append(round_lamp)
        rev = box('reverse_light', (side * width * 0.15, y - 0.03, z_bar - 0.09), (0.1, 0.02, 0.03), material=mats['Reverse'])
        nodes.append(rev)
        # Exhausts.
        ex = cylinder('exhaust', (side * 0.18, y + 0.06, stt['floor'] + 0.06), 0.045, 0.16, (math.pi / 2, 0, 0), 24, mats['Exhaust'])
        inner = cylinder('exhaust_inner', (side * 0.18, y + 0.02, stt['floor'] + 0.06), 0.036, 0.1, (math.pi / 2, 0, 0), 24, mats['Trim'])
        nodes += [ex, inner]
    # --- Mirrors on stalks.
    for side in (-1, 1):
        stt = station_at(st, 0.42)
        base = Vector((side * (stt['beltX'] - 0.02), geo.y_of_t(0.42), stt['beltY'] + 0.05))
        stalk = box('mirror_stalk', base + Vector((side * 0.07, 0, 0.03)), (0.14, 0.03, 0.02), (0, 0, side * 0.3), mats['PaintDark'])
        housing = box('mirror', base + Vector((side * 0.17, -0.02, 0.07)), (0.16, 0.08, 0.09), (0, 0, side * 0.25), mats['Paint'])
        glass = box('mirror_glass', base + Vector((side * 0.17, -0.065, 0.07)), (0.14, 0.004, 0.07), (0, 0, side * 0.25), mats['Chrome'])
        nodes += [stalk, housing, glass]
    # --- Rear wing / lip.
    if style.get('wing') == 'lip':
        stt = station_at(st, 0.96)
        lip = box('spoiler', (0, geo.y_of_t(0.965), stt['sideTop'] + 0.02), (stt['sillX'] * 1.9, 0.16, 0.02), (math.radians(-6), 0, 0), mats['Paint'])
        nodes.append(lip)
    elif style.get('wing') == 'wing':
        stt = station_at(st, 0.9)
        z = stt['sideTop'] + 0.18
        wing = box('spoiler', (0, geo.y_of_t(0.95), z), (stt['sillX'] * 2.05, 0.34, 0.03), (math.radians(-8), 0, 0), mats['Carbon'])
        nodes.append(wing)
        for side in (-1, 1):
            nodes.append(box('wing_post', (side * 0.5, geo.y_of_t(0.93), z - 0.1), (0.02, 0.14, 0.2), material=mats['Carbon']))
    # --- Front lower intake panel (dark mesh).
    stt = station_at(st, 0.012)
    nodes.append(box('front_intake', (0, geo.y_of_t(0.012) + 0.015, stt['floor'] + 0.1), (stt['sillX'] * 1.5, 0.03, 0.14), material=mats['Trim']))
    # --- Front splitter and rear diffuser.
    if style.get('splitter'):
        stt = station_at(st, 0.02)
        nodes.append(box('splitter', (0, geo.y_of_t(0.03), stt['floor'] - 0.0), (stt['sillX'] * 1.9, 0.3, 0.02), material=mats['Carbon']))
    if style.get('diffuser'):
        stt = station_at(st, 0.97)
        nodes.append(box('diffuser', (0, geo.y_of_t(0.975), stt['floor'] - 0.01), (stt['sillX'] * 1.7, 0.3, 0.03), (math.radians(10), 0, 0), mats['Carbon']))
        for k in range(-2, 3):
            nodes.append(box('diffuser_fin', (k * 0.16, geo.y_of_t(0.98), stt['floor'] + 0.02), (0.01, 0.28, 0.1), (math.radians(10), 0, 0), mats['Carbon']))
    # --- Side intakes ahead of the rear wheels.
    if style.get('intakes'):
        for side in (-1, 1):
            t0, t1 = 0.64, 0.76
            a, b = station_at(st, t0), station_at(st, t1)
            ya, yb = geo.y_of_t(t0), geo.y_of_t(t1)
            zlo = lerp(a['sillY'], a['beltY'], 0.25)
            zhi = a['beltY'] - 0.03
            def hug(y, z):
                return side * (geo.side_x(geo.t_of_y(y), z) + 0.06)
            poly = [(hug(ya, zlo), ya, zlo), (hug(yb, zlo + 0.02), yb, zlo + 0.02), (hug(yb, zhi), yb, zhi), (hug(ya - 0.02, zhi - 0.01), ya - 0.02, zhi - 0.01)]
            cutter = prism_cutter('intake_cut', poly, (side, 0, 0), 0.12, 0.5, mats['Trim'])
            boolean(body, cutter)
            # Dark inner wall at the back of the scoop.
            inner = [(x - side * 0.1, y, z) for (x, y, z) in poly]
            scoop = prism_cutter(f'side_intake_{"r" if side > 0 else "l"}', inner, (side, 0, 0), 0.004, 0.0, mats['Trim'])
            nodes.append(scoop)
    return nodes


# ------------------------------------------------------------------ glazing
def build_glass(geo, body, mats, cabin):
    """Fit glass to the intact body surface, then cut the openings around it."""
    nodes = []
    st = geo.stations
    t_ws, t_roof_f, t_roof_r, t_rear = cabin['windshield'], cabin['roofFront'], cabin['roofRear'], cabin['rear']
    ws_w = station_at(st, t_ws)
    rf = station_at(st, t_roof_f)
    rr = station_at(st, t_roof_r)
    re = station_at(st, t_rear)
    def top_place(t0, t1, wa, wb):
        return lambda u, v: (u * lerp(wa, wb, v), geo.y_of_t(lerp(t0, t1, v)), 3.0)
    # Windshield and rear window: fit first (surface intact), then open the body around them.
    windshield = glass_panel('windshield', body, top_place(t_ws + 0.02, t_roof_f - 0.012, ws_w['fenderX'] * 0.86, rf['fenderX'] * 0.9), (0, 0, -1), mats['Glass'])
    rear_glass = glass_panel('rear_window', body, top_place(t_roof_r + 0.015, t_rear + 0.04, rr['fenderX'] * 0.62, re['fenderX'] * 0.6), (0, 0, -1), mats['Glass'])
    for panel, t0, t1, wa, wb in ((windshield, t_ws + 0.012, t_roof_f - 0.004, ws_w['fenderX'] * 0.9, rf['fenderX'] * 0.94),
                                  (rear_glass, t_roof_r + 0.008, t_rear + 0.048, rr['fenderX'] * 0.66, re['fenderX'] * 0.64)):
        pts = [v.co for v in panel.data.vertices]
        ys = [p.y for p in pts]
        xs = max(abs(p.x) for p in pts)
        poly = [(-xs, min(ys), 3.0), (xs, min(ys), 3.0), (xs, max(ys), 3.0), (-xs, max(ys), 3.0)]
        cutter = prism_cutter('top_cut', poly, (0, 0, 1), 1.2, 0.5, mats['Trim'])
        boolean(body, cutter)
        nodes.append(panel)
    # Side windows.
    for side in (-1, 1):
        steps = 8
        bottom, top = [], []
        for i in range(steps + 1):
            v = i / steps
            t = lerp(t_ws + 0.04, t_rear - 0.03, v)
            s = station_at(st, t)
            y = geo.y_of_t(t)
            bottom.append((side, y, s['beltY'] + 0.025))
            top.append((side, y, lerp(s['beltY'] + 0.025, s['sideTop'] - 0.045, math.sin(math.pi * v) ** 0.3)))
        # Fit glass to the intact side surface.
        glass = side_glass(f'glass_side_{"r" if side > 0 else "l"}', body, bottom, top, mats['Glass'])
        poly = [hug_side(geo, p) for p in bottom + top[::-1]]
        cutter = prism_cutter('side_cut', poly, (side, 0, 0), 0.14, 0.5, mats['Trim'])
        boolean(body, cutter)
        nodes.append(glass)
    return nodes


def hug_side(geo, p):
    side = 1 if p[0] > 0 else -1
    return (side * (geo.side_x(geo.t_of_y(p[1]), p[2]) + 0.06), p[1], p[2])


_GEO = None

def geo_side_x(y, z):
    return _GEO.side_x(_GEO.t_of_y(y), z)


def side_glass(name, body, bottom, top, mat):
    verts, faces = [], []
    n = len(bottom)
    def fit(bx, y, z):
        h = ray_hit(body, Vector((bx * 3, y, z)), Vector((-bx, 0, 0)))
        if h is not None:
            return tuple(h[0] - h[1] * 0.012)
        # Ray above the real surface: fall back to the analytic side position.
        return (bx * (geo_side_x(y, z) - 0.012), y, z)
    verts += [fit(bx, y, z) for (bx, y, z) in bottom]
    verts += [fit(bx, y, z) for (bx, y, z) in top]
    for i in range(n - 1):
        faces.append((i, i + 1, n + i + 1, n + i))
    obj = mesh_object(name, verts, faces)
    obj.data.materials.append(mat)
    solid = obj.modifiers.new('solid', 'SOLIDIFY')
    solid.thickness = 0.006
    apply_modifier(obj, solid)
    return obj


def glass_panel(name, body, place, ray_dir, mat):
    """A quad panel conformed to the body surface via ray casts, inset a little."""
    verts, faces = [], []
    nu, nv = 6, 6
    for j in range(nv + 1):
        for i in range(nu + 1):
            u = i / nu
            v = j / nv
            # Bilinear in the unit square, mapped through `place`.
            px, py, pz = place(lerp(-1, 1, u), v)
            h = ray_hit(body, Vector((px, py, pz)), Vector(ray_dir))
            p, n = h if h is not None else (Vector((px, py, 0.5)), Vector((0, 0, 1)))
            verts.append(tuple(p - n * 0.012))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            faces.append((a, a + 1, a + nu + 2, a + nu + 1))
    obj = mesh_object(name, verts, faces)
    obj.data.materials.append(mat)
    solid = obj.modifiers.new('solid', 'SOLIDIFY')
    solid.thickness = 0.006
    apply_modifier(obj, solid)
    return obj


# ------------------------------------------------------------------- main
def build_car(spec, out_path, preview_path=None):
    clear_scene()
    bpy.context.scene.cursor.location = (0, 0, 0)
    mats = palette(spec)
    stations = resample_stations(spec['stations'], 25)
    geo = None
    body, y_nose = build_body_loft(spec, stations, mats['Paint'], mats['Interior'])
    geo = CarGeometry(spec, spec['stations'], y_nose)
    subsurf(body, 2)
    # Normalise the overall size to the spec (subdivision shrinks the cage).
    bb = [Vector(c) for c in body.bound_box]
    xs = [v.x for v in bb]; ys = [v.y for v in bb]; zs = [v.z for v in bb]
    sx = spec['width'] / (max(xs) - min(xs))
    sz = (spec['height'] - 0.0) / (max(zs) - min(zs))
    body.scale = (sx, 1.0, sz)
    set_active(body)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    # Wheel arches, one cutter per side so the centre floor survives.
    for front in (True, False):
        w = geo.wheel(front)
        for side in (-1, 1):
            cutter = cylinder('arch', (side * (w['x']), w['y'], w['z']), w['r'] + 0.06, w['width'] + 0.30, (0, math.pi / 2, 0), 64)
            cutter.data.materials.append(mats['Trim'])
            boolean(body, cutter)
    # Wheel-well liners so the wells are closed off from the cabin.
    liners = []
    for front in (True, False):
        w = geo.wheel(front)
        for side in (-1, 1):
            liner = cylinder('well_liner', (side * (w['x'] - w['width'] / 2 - 0.14), w['y'], w['z']), w['r'] + 0.07, 0.01, (0, math.pi / 2, 0), 48, mats['Trim'])
            liners.append(liner)
    # Panel gaps: hood, doors, engine cover.
    L = geo.L
    hood = [(-0.78, 0.07), (-0.8, 0.2), (-0.72, 0.38), (0.72, 0.38), (0.8, 0.2), (0.78, 0.07)]
    if 'gaps' not in SKIP: panel_gap(body, mats['Trim'], [(x, geo.y_of_t(t), 3.0) for (x, t) in hood], (0, 0, -1))
    for side in (-1, 1) if 'gaps' not in SKIP else ():
        for t in (0.40, 0.60, 0.76):
            s = station_at(spec['stations'], t)
            path = [(side * 2.0, geo.y_of_t(t), z) for z in [s['sillY'] + 0.02, lerp(s['sillY'], s['beltY'], 0.5), s['beltY'] - 0.01]]
            panel_gap(body, mats['Trim'], path, (-side, 0, 0))
    engine_cover = [(-0.5, 0.78), (-0.55, 0.9), (0.55, 0.9), (0.5, 0.78)]
    if 'gaps' not in SKIP: panel_gap(body, mats['Trim'], [(x, geo.y_of_t(t), 3.0) for (x, t) in engine_cover], (0, 0, -1))
    # Glazing and lights.
    cabin = {'windshield': 0.40, 'roofFront': 0.52, 'roofRear': 0.66, 'rear': 0.74}
    global _GEO
    _GEO = geo
    glass_nodes = build_glass(geo, body, mats, cabin) if 'glass' not in SKIP else []
    light_nodes = build_lights(geo, body, mats, spec['style']) if 'lights' not in SKIP else []
    # Shell thickness: the inner surface gets the interior material.
    solid = body.modifiers.new('shell', 'SOLIDIFY')
    solid.thickness = 0.03
    solid.offset = -1.0
    solid.material_offset = 1
    solid.material_offset_rim = 1
    solid.use_even_offset = False
    apply_modifier(body, solid)
    if 'bevel' not in SKIP: bevel(body, 0.0025, 2, math.radians(50))
    bpy.ops.object.shade_smooth()
    # Interior and steering wheel.
    interior, steering = build_interior(geo, body, mats, cabin) if 'interior' not in SKIP else (box('interior', (0,0,-5), (0.01,0.01,0.01), material=mats['Interior']), box('steering_wheel', (0,0,-5), (0.01,0.01,0.01), material=mats['Interior']))
    # Wheels: build the right-side ones, mirror to the left.
    wheels = []
    for front in (True, False):
        wr = build_wheel('wheel_fr' if front else 'wheel_rr', geo, front, mats)
        wl = mirror_x(wr, 'wheel_fl' if front else 'wheel_rl')
        wheels += [wr, wl]
        cal_r = build_caliper('caliper_fr' if front else 'caliper_rr', geo, front, mats)
        cal_l = mirror_x(cal_r, 'caliper_fl' if front else 'caliper_rl')
        light_nodes += [cal_r, cal_l]
    # Group everything under an empty so the GLB has one root.
    root = bpy.data.objects.new(spec['id'], None)
    link(root)
    for obj in [body, interior, steering] + glass_nodes + light_nodes + wheels + liners:
        obj.parent = root
    # Export.
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=out_path, export_format='GLB', export_apply=True, use_selection=True,
                              export_yup=True, export_materials='EXPORT', export_extras=True, export_normals=True,
                              export_tangents=False, export_cameras=False, export_lights=False)
    tris = sum(len(p.vertices) - 2 for obj in [body, interior, steering] + glass_nodes + light_nodes + wheels + liners for p in obj.data.polygons)
    if preview_path:
        render_preview(preview_path)
    return tris


def render_preview(path):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'MATERIAL'
    scene.display.shading.show_shadows = True
    scene.display.shading.show_cavity = True
    scene.render.resolution_x = 960
    scene.render.resolution_y = 480
    scene.render.film_transparent = False
    bpy.ops.object.camera_add(location=(7.5, -6.5, 3.2), rotation=(math.radians(68), 0, math.radians(50)))
    scene.camera = bpy.context.object
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.ops.object.camera_add(location=(0.2, -9.5, 1.3), rotation=(math.radians(86), 0, 0))
    scene.camera = bpy.context.object
    scene.render.filepath = path.replace('.png', '_rear.png')
    bpy.ops.render.render(write_still=True)
    bpy.ops.object.camera_add(location=(9.5, 0.5, 1.2), rotation=(math.radians(86), 0, math.radians(90)))
    scene.camera = bpy.context.object
    scene.render.filepath = path.replace('.png', '_side.png')
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    spec_path, out_path = argv[0], argv[1]
    preview = argv[2] if len(argv) > 2 else None
    with open(spec_path) as f:
        spec = json.load(f)
    tris = build_car(spec, out_path, preview)
    print(f'CAR_BUILT {spec["id"]} triangles={tris} bytes={os.path.getsize(out_path)}')
