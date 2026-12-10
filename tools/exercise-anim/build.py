# Build a rigged, skinned MakeHuman figure in Blender from the CC0 base mesh, skeleton and weights,
# with fitted eyes, a painted buzz cut and a pair of workout shorts.
import json, os
import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
MH = os.path.join(HERE, 'mh')


def load_obj(path, group_filter='body'):
    verts, faces, group = [], [], None
    for line in open(path):
        if line.startswith('v '):
            verts.append([float(x) for x in line.split()[1:4]])
        elif line.startswith('g '):
            group = line.split()[1]
        elif line.startswith('f ') and (group_filter is None or group == group_filter):
            faces.append([int(p.split('/')[0]) - 1 for p in line.split()[1:]])
    return np.array(verts), faces


def load_target(path):
    idx, d = [], []
    for line in open(path):
        if line.startswith('#') or not line.strip():
            continue
        p = line.split()
        idx.append(int(p[0]))
        d.append([float(x) for x in p[1:4]])
    return np.array(idx), np.array(d)


def fit_mhclo(clo_path, base):
    """Fit a MakeHuman proxy (.mhclo) to the morphed base mesh; returns its vertices in MH space."""
    scale = np.ones(3)
    rows = []
    in_verts = False
    for line in open(clo_path):
        p = line.split()
        if not p or p[0].startswith('#'):
            continue
        if p[0] in ('x_scale', 'y_scale', 'z_scale'):
            a = 'xyz'.index(p[0][0])
            scale[a] = abs(base[int(p[1])][a] - base[int(p[2])][a]) / float(p[3])
        elif p[0] == 'verts':
            in_verts = True
        elif in_verts and p[0][0].isdigit():
            if len(p) == 1:
                rows.append(([int(p[0])] * 3, [1, 0, 0], [0, 0, 0]))
            elif len(p) >= 9:
                rows.append(([int(x) for x in p[:3]], [float(x) for x in p[3:6]], [float(x) for x in p[6:9]]))
        elif in_verts:
            in_verts = False
    out = np.zeros((len(rows), 3))
    for i, (v, w, d) in enumerate(rows):
        out[i] = sum(w[k] * base[v[k]] for k in range(3)) + np.array(d) * scale
    return out


def to_blender(v):
    # MakeHuman: Y up, decimetres, facing +Z.  Blender: Z up, metres, facing -Y.
    return np.stack([v[:, 0], -v[:, 2], v[:, 1]], axis=1) * 0.1


def mesh_object(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts.tolist(), [], faces)
    me.update()
    me.shade_smooth()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def build(targets=()):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    verts, faces = load_obj(os.path.join(MH, 'base.obj'))
    for name, w in targets:
        idx, d = load_target(os.path.join(MH, name))
        verts[idx] += w * d
    eyes_mh = fit_mhclo(os.path.join(MH, 'eyes.mhclo'), verts) if os.path.exists(os.path.join(MH, 'eyes.mhclo')) else None
    V = to_blender(verts)
    floor = V[:, 2].min()
    V[:, 2] -= floor  # feet on the floor

    # Body mesh: only body faces; keep the vertex numbering of the whole file for weights.
    used = sorted({i for f in faces for i in f})
    remap = {o: n for n, o in enumerate(used)}
    body = mesh_object('body', V[used], [[remap[i] for i in f] for f in faces])

    # Skeleton.
    sk = json.load(open(os.path.join(MH, 'default.mhskel')))
    joint = {k: V[v].mean(axis=0) for k, v in sk['joints'].items()}
    arm = bpy.data.armatures.new('rig')
    rig = bpy.data.objects.new('rig', arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    bones = sk['bones']
    for name, b in bones.items():
        eb = arm.edit_bones.new(name)
        eb.head = Vector(joint[b['head']])
        eb.tail = Vector(joint[b['tail']])
        if (eb.tail - eb.head).length < 1e-4:
            eb.tail = eb.head + Vector((0, 0, 0.01))
    for name, b in bones.items():
        if b['parent']:
            arm.edit_bones[name].parent = arm.edit_bones[b['parent']]
    bpy.ops.object.mode_set(mode='OBJECT')

    # Skin weights.
    w = json.load(open(os.path.join(MH, 'default_weights.mhw')))['weights']
    for bname, pairs in w.items():
        vg = body.vertex_groups.new(name=bname)
        for vi, wt in pairs:
            if vi in remap:
                vg.add([remap[vi]], wt, 'REPLACE')

    # Subdivide before skinning: smoother body, and room for muscle shapes (weights interpolate).
    levels = int(os.environ.get('SUBDIV', 2))
    if levels:
        sub = body.modifiers.new('sub', 'SUBSURF')
        sub.levels = sub.render_levels = levels
        bpy.context.view_layer.objects.active = body
        bpy.ops.object.modifier_apply(modifier='sub')

    parts = [body]
    if eyes_mh is not None:
        ev, ef = load_obj(os.path.join(MH, 'eyes.obj'), None)
        E = to_blender(eyes_mh)
        E[:, 2] -= floor
        eyes = mesh_object('eyes', E, ef)
        eyes.vertex_groups.new(name='head').add(list(range(len(E))), 1.0, 'REPLACE')
        paint_eyes(eyes, joint)
        parts.append(eyes)
        brows = paint_brows(body, E)
    else:
        brows = None
    parts.append(make_shorts(body, rig))
    paint_hair(body, rig, brows)

    for ob in parts:
        mod = ob.modifiers.new('rig', 'ARMATURE')
        mod.object = rig
        ob.parent = rig
    return body, rig, remap, V


def vertex_array(me):
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def normals_array(me):
    n = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get('normal', n)
    return n.reshape(-1, 3)


def group_weights(ob, names):
    """Summed skin weight of the given bones, per vertex."""
    idx = {ob.vertex_groups[n].index for n in names if n in ob.vertex_groups}
    out = np.zeros(len(ob.data.vertices))
    for v in ob.data.vertices:
        out[v.index] = sum(g.weight for g in v.groups if g.group in idx)
    return out


def set_attr(me, name, values):
    at = me.attributes.get(name) or me.attributes.new(name, 'FLOAT', 'POINT')
    at.data.foreach_set('value', np.asarray(values, dtype=np.float32))


def paint_eyes(eyes, joint):
    # Iris and pupil: the part of each eyeball facing forward.
    co = vertex_array(eyes.data)
    iris = np.zeros(len(co))
    for side in (-1, 1):
        m = (co[:, 0] * side) > 0
        c = co[m].mean(axis=0)
        d = co[m] - c
        r = np.linalg.norm(d, axis=1) + 1e-9
        f = -(d[:, 1]) / r  # facing -Y
        iris[m] = np.clip((f - 0.86) / 0.04, 0, 1) + np.clip((f - 0.965) / 0.01, 0, 1)
    set_attr(eyes.data, 'iris', np.clip(iris, 0, 2) / 2)


def paint_brows(body, eye_verts):
    """Eyebrows: a thin arc above each eye, on the front of the face."""
    co = vertex_array(body.data)
    nor = normals_array(body.data)
    out = np.zeros(len(co))
    for side in (-1, 1):
        e = eye_verts[(eye_verts[:, 0] * side) > 0]
        c = e.mean(axis=0)
        r = (e[:, 2].max() - e[:, 2].min()) / 2
        dx = (co[:, 0] - c[0]) * side  # + is outward
        arc = c[2] + r + 0.006 + 0.004 * (1 - np.clip(((dx - 0.003) / 0.022) ** 2, 0, 1.5))
        thick = 0.0032 + 0.002 * np.clip(1 - (dx + 0.012) / 0.03, 0, 1)
        on = (dx > -0.014) & (dx < 0.026) & (nor[:, 1] < -0.3) & (co[:, 1] < c[1] + 0.01)
        out = np.maximum(out, on * np.clip((thick - np.abs(co[:, 2] - arc)) / 0.0015, 0, 1))
    return out


def paint_hair(body, rig, brows=None):
    """A buzz cut: the top and back of the head above a hairline, as a body attribute."""
    me = body.data
    co = vertex_array(me)
    head = rig.data.bones['head']
    hz = head.head_local.z
    top = co[:, 2].max()
    w = group_weights(body, ['head'])
    rel = co - np.array([0, head.head_local.y, 0])
    # Front hairline higher than the back and sides.
    front = np.clip(-rel[:, 1] / 0.09, 0, 1)
    line = hz + (top - hz) * (0.40 + 0.22 * front)
    side_ear = np.clip((np.abs(co[:, 0]) - 0.055) / 0.02, 0, 1) * np.clip((0.02 + rel[:, 1]) / 0.03, 0, 1)
    hair = np.clip((co[:, 2] - line) / 0.012, 0, 1) * (w > 0.5)
    hair *= 1 - 0.6 * side_ear * (co[:, 2] < line + 0.03)
    if brows is not None:
        hair = np.maximum(hair, brows * 0.9)
    set_attr(me, 'hair', hair)


def make_shorts(body, rig):
    """Loose workout shorts: a shell over hips and thighs, flaring a little toward the hem."""
    me = body.data
    co = vertex_array(me)
    nor = normals_array(me)
    b = rig.data.bones
    hip = b['upperleg01.L'].head_local.z
    knee = b['lowerleg01.L'].head_local.z
    waist = hip + 0.11
    hem = hip - 0.46 * (hip - knee)
    limbs = group_weights(body, [n.name for n in b if any(k in n.name for k in ('arm', 'hand', 'wrist', 'finger', 'metacarpal'))])
    inside = (co[:, 2] < waist) & (co[:, 2] > hem) & (limbs < 0.01)
    faces = [list(p.vertices) for p in me.polygons if all(inside[i] for i in p.vertices)]
    keep = sorted({i for f in faces for i in f})
    m = {o: n for n, o in enumerate(keep)}
    k = np.array(keep)
    # Offset grows toward the hem; less on the inner thighs so the legs don't collide.
    u = np.clip((waist - co[k, 2]) / (waist - hem), 0, 1)
    inner = np.clip(-np.sign(co[k, 0]) * nor[k, 0], 0, 1)
    off = 0.006 + 0.022 * u ** 1.6 * (1 - 0.8 * inner)
    S = co[k] + nor[k] * off[:, None]
    shorts = mesh_object('shorts', S, [[m[i] for i in f] for f in faces])
    # Same skinning as the skin beneath.
    for vg in body.vertex_groups:
        g = shorts.vertex_groups.new(name=vg.name)
    for new, old in enumerate(keep):
        for g in me.vertices[old].groups:
            shorts.vertex_groups[body.vertex_groups[g.group].name].add([new], g.weight, 'REPLACE')
    # Waistband stripe and a side stripe as attributes for the material.
    # A thin contrasting stripe at the hem.
    set_attr(shorts.data, 'band', np.clip((u - 0.9) / 0.01, 0, 1) * np.clip((0.96 - u) / 0.01, 0, 1))
    sol = shorts.modifiers.new('thick', 'SOLIDIFY')
    sol.thickness = 0.004
    sol.offset = 1
    return shorts


if __name__ == '__main__':
    build()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'figure.blend'))
    print('ok')
