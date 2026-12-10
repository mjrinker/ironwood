# Build a rigged, skinned MakeHuman figure in Blender from the CC0 base mesh, skeleton and weights.
# Run with the bpy venv:  .venv/bin/python build.py
import json, math, os, sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
MH = os.path.join(HERE, 'mh')


def load_obj(path):
    verts, faces, group = [], [], None
    for line in open(path):
        if line.startswith('v '):
            verts.append([float(x) for x in line.split()[1:4]])
        elif line.startswith('g '):
            group = line.split()[1]
        elif line.startswith('f ') and group == 'body':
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


def to_blender(v):
    # MakeHuman: Y up, decimetres, facing +Z.  Blender: Z up, metres, facing -Y.
    return np.stack([v[:, 0], -v[:, 2], v[:, 1]], axis=1) * 0.1


def build(targets=()):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    verts, faces = load_obj(os.path.join(MH, 'base.obj'))
    for name, w in targets:
        idx, d = load_target(os.path.join(MH, name))
        verts[idx] += w * d
    V = to_blender(verts)
    V[:, 2] -= V[:, 2].min()  # feet on the floor

    # Body mesh: only body faces; keep the vertex numbering of the whole file for weights.
    used = sorted({i for f in faces for i in f})
    remap = {o: n for n, o in enumerate(used)}
    me = bpy.data.meshes.new('body')
    me.from_pydata(V[used].tolist(), [], [[remap[i] for i in f] for f in faces])
    me.update()
    for p in me.polygons:
        p.use_smooth = True
    body = bpy.data.objects.new('body', me)
    bpy.context.scene.collection.objects.link(body)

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
    mod = body.modifiers.new('rig', 'ARMATURE')
    mod.object = rig
    body.parent = rig
    return body, rig, remap, V


if __name__ == '__main__':
    build()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'figure.blend'))
    print('ok')
