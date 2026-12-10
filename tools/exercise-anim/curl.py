# Barbell curl: pose, highlight, barbell, render.
#   .venv/bin/python curl.py still 0 70 135     -> stills at those elbow angles
#   .venv/bin/python curl.py anim               -> frames/####.png
import math, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector
from build import build
from scene import setup, body_material, flat_material
from pose import Poser, rot, aim, twist_to

HERE = os.path.dirname(os.path.abspath(__file__))
TARGETS = [('male-maxmuscle-minweight.target', float(os.environ.get('BUILD', 1.4))), ('african-male-young.target', 1 / 3), ('asian-male-young.target', 1 / 3), ('caucasian-male-young.target', 1 / 3)]
# Extra muscle on the parts that show in most exercises.
TARGETS += [(f'{t}-incr.target', float(os.environ.get('MUSCLE', 1.8))) for t in (
    'r-upperarm-muscle', 'l-upperarm-muscle', 'r-lowerarm-muscle', 'l-lowerarm-muscle',
    'r-upperarm-shoulder-muscle', 'l-upperarm-shoulder-muscle', 'torso-muscle-pectoral', 'torso-muscle-dorsi')]

body, rig, remap, V = build(TARGETS)
body_material(body)
P = Poser(rig)
SIDES = {'R': -1, 'L': 1}  # x sign of each side


def mirror(axis, s):
    # Axis for the right side (x < 0) mirrored to the side with sign s.
    return axis if s < 0 else (axis[0], -axis[1], -axis[2])


THUMB = [float(x) for x in os.environ.get('THUMB', '90,30,60').split(',')]  # swing, base, tip
JOINTS = [float(x) for x in os.environ.get('JOINTS', '60,60,40').split(',')]  # knuckle, middle, tip


def ops_for(elbow, shoulder=0.0, finger=None):
    finger = float(os.environ.get('FINGER', 88)) if finger is None else finger
    ops = {}
    for side, s in SIDES.items():
        o = lambda b: ops.setdefault(f'{b}.{side}', [])
        # Arms hang at the sides, a little out from the body.
        o('upperarm01').append(aim(f'upperarm02.{side}', (0.10 * s, 0.03, -1)))
        o('upperarm01').append(rot(mirror((-1, 0, 0), s), shoulder))
        # Palms forward (supinated): knuckle line pinky->index points away from the body.
        o('lowerarm01').append(aim(f'lowerarm02.{side}', (0.16 * s, 0.0, -1)))  # rest pose has bent elbows
        o('lowerarm02').append(twist_to(f'finger5-1.{side}', f'finger2-1.{side}', (s, 0, 0)))
        o('lowerarm01').append(rot(mirror((-1, 0, 0), s), elbow))
        # Wrist: straight; fingers close around the bar.
        for f in (2, 3, 4, 5):
            for j, deg in zip((1, 2, 3), JOINTS):
                o(f'finger{f}-{j}').append(rot(mirror((-1, 0, 0), s), deg * finger / 88))
        tw, t2, t3 = THUMB
        o('finger1-1').append(thumb_wrap(side, s, tw))
        o('finger1-2').append(rot(mirror((-1, 0, 0), s), t2))
        o('finger1-3').append(rot(mirror((-1, 0, 0), s), t3))
        # Legs under the hips.
        o('upperleg01').append(aim(f'lowerleg02.{side}', (0.05 * s, 0.0, -1), 0.8))
        o('foot').append(aim(f'foot.{side}', (0.12 * s, -1, -0.35), 0.5))
    return ops


def hand_frame(D, side, s):
    wrist = P.p(D, f'wrist.{side}')
    kn = (P.p(D, f'finger3-1.{side}') + P.p(D, f'finger4-1.{side}')) / 2
    hand_dir = (kn - wrist).normalized()
    across = (P.p(D, f'finger2-1.{side}') - P.p(D, f'finger5-1.{side}')).normalized()
    palm = across.cross(hand_dir).normalized() * (-s)
    return wrist, kn, hand_dir, palm


GRIP = {}  # per side: offset of the fist's hole in the hand frame (along hand_dir, palm, across)


def measure_grip(finger):
    """Find the hole inside the closed fist from the posed mesh, as an offset in the hand frame."""
    import bmesh
    D = P.compute(ops_for(0, finger=finger))
    P.apply(D)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    nr = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('normal', nr); nr = nr.reshape(-1, 3)
    ev.to_mesh_clear()
    report = {}
    for side, s in SIDES.items():
        names = [f'finger{f}-{j}.{side}' for f in range(1, 6) for j in (1, 2, 3)] + [f'metacarpal{k}.{side}' for k in range(1, 5)]
        idx = {body.vertex_groups[n].index for n in names}
        hand = np.array([v.index for v in body.data.vertices if sum(g.weight for g in v.groups if g.group in idx) > 0.5])
        wrist, kn, hd, palm = hand_frame(D, side, s)
        across = hd.cross(palm)
        R = np.array([hd[:], palm[:], across[:]])
        loc = (co[hand] - np.array(kn[:])) @ R.T  # hand frame: (along, palm, across)
        # Middle fingers only: the cross-section the bar passes through.
        mid = np.abs(loc[:, 2]) < 0.012  # the slice through the middle and ring fingers
        pts = loc[mid][:, :2]
        nl = ((nr[hand] @ R.T)[mid])[:, :2]
        best = None
        for a in np.linspace(-0.06, 0.06, 61):
            for b in np.linspace(-0.02, 0.07, 46):
                d = pts - np.array([a, b])
                dist = np.linalg.norm(d, axis=1)
                ang = np.sort(np.arctan2(d[:, 1], d[:, 0]))
                gap = np.max(np.diff(np.concatenate([ang, ang[:1] + 2 * np.pi])))
                cover = 360 - np.degrees(gap)
                clear = dist.min()
                near = np.argsort(dist)[:6]
                if np.mean(np.sum(-d[near] * nl[near], axis=1)) > 0:  # p - v along the normal: must be outside
                    pass
                else:
                    continue
                if cover < 270:
                    continue
                score = 10000 * min(clear, 0.0135) + 0.05 * cover
                if best is None or score > best[0]:
                    best = (score, a, b, cover, clear)
        GRIP[side] = (best[1], best[2])
        report[side] = (round(best[1], 4), round(best[2], 4), round(best[3]), round(best[4] * 1000, 1))
    print('grip (along, palm, cover deg, clearance mm):', report, flush=True)


def grip(D):
    """Where the bar goes: the hole in each fist."""
    pts = []
    for side, s in SIDES.items():
        wrist, kn, hd, palm = hand_frame(D, side, s)
        a, b = GRIP.get(side, (0.012, 0.028))
        pts.append(kn + hd * a + palm * b)
    return pts


def thumb_wrap(side, s, deg):
    def op(P_, D, b):
        _, _, hand_dir, _ = hand_frame(D, side, s)
        from pose import about
        return about(P_.p(D, b), hand_dir * (-s), deg)
    return op


def make_barbell():
    bar_m = flat_material('bar', (0.55, 0.56, 0.58), rough=0.3, metal=0.9)
    plate_m = flat_material('plate', (0.06, 0.06, 0.065), rough=0.6)
    parts = []
    bpy.ops.mesh.primitive_cylinder_add(radius=0.013, depth=1.30, rotation=(0, math.pi / 2, 0), vertices=24)
    bpy.context.object.data.materials.append(bar_m); parts.append(bpy.context.object)
    for x in (() if os.environ.get('NOPLATES') else (-0.47, 0.47)):
        bpy.ops.mesh.primitive_cylinder_add(radius=0.125, depth=0.04, location=(x, 0, 0), rotation=(0, math.pi / 2, 0), vertices=64)
        bpy.context.object.data.materials.append(plate_m); parts.append(bpy.context.object)
        bpy.ops.mesh.primitive_cylinder_add(radius=0.03, depth=0.04, location=(x - 0.045 * (1 if x < 0 else -1), 0, 0), rotation=(0, math.pi / 2, 0), vertices=24)
        bpy.context.object.data.materials.append(bar_m); parts.append(bpy.context.object)
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    bar = bpy.context.object
    bar.name = 'barbell'
    for p in bar.data.polygons:
        p.use_smooth = True
    return bar


def mark_muscles():
    """Per-vertex weights for the worked muscles, from the rest mesh around the upper arm."""
    me = body.data
    co = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    prim = np.zeros(len(co)); sec = np.zeros(len(co))
    for side, s in SIDES.items():
        sh = np.array(P.head[f'upperarm01.{side}'][:]); el = np.array(P.tail[f'upperarm02.{side}'][:])
        wr = np.array(P.tail[f'lowerarm02.{side}'][:])
        # Shapes are measured on the rest mesh: arms out to the side, the front is -Y.
        def spindle(a, b, t0, t1, width, front, radius=0.075):
            """A muscle belly: widest in the middle, tapering to both ends, centred on `front`."""
            ax = b - a; L = np.linalg.norm(ax); ax /= L
            rel = co - a; t = rel @ ax / L
            radial = rel - np.outer(rel @ ax, ax); r = np.linalg.norm(radial, axis=1) + 1e-9
            fr = front - ax * (front @ ax); fr /= np.linalg.norm(fr)
            f = (radial @ fr) / r  # cos of the angle from the muscle's centre line
            u = np.clip((t - t0) / (t1 - t0), 0, 1)
            # Belly peaks a little below the middle; ends taper to a point.
            prof = (np.sin(np.pi * u ** 0.85) ** 1.2) * ((t > t0) & (t < t1))
            thr = 1 - width * prof ** 2  # cos threshold: wider where the belly is thick
            near = np.clip((radius - r) / 0.02, 0, 1)
            return np.clip((f - thr) / 0.2, 0, 1) * near * np.clip(prof * 2.5, 0, 1)
        # Biceps: front of the upper arm, a little toward the body.
        prim = np.maximum(prim, spindle(sh, el, 0.15, 1.0, 0.8, np.array([0.3 * s, -1, 0.0])))
        # Brachialis (outer side, low on the arm) and brachioradialis (top of the forearm).
        sec = np.maximum(sec, spindle(sh, el, 0.5, 1.05, 0.45, np.array([-1.0 * s, -0.45, 0.0])) * 0.75)
        sec = np.maximum(sec, spindle(el, wr, -0.12, 0.7, 0.55, np.array([-0.6 * s, -1, 0.0]), 0.06) * 0.75)
    # Smooth once over neighbours for soft edges.
    ed = np.zeros(len(me.edges) * 2, dtype=np.int64); me.edges.foreach_get('vertices', ed); ed = ed.reshape(-1, 2)
    for w in (prim, sec):
        for _ in range(2):
            acc = w.copy(); cnt = np.ones(len(w))
            np.add.at(acc, ed[:, 0], w[ed[:, 1]]); np.add.at(acc, ed[:, 1], w[ed[:, 0]])
            np.add.at(cnt, ed[:, 0], 1); np.add.at(cnt, ed[:, 1], 1)
            w[:] = acc / cnt
    for name, w in (('primary', prim), ('secondary', sec)):
        at = me.attributes.new(name, 'FLOAT', 'POINT')
        at.data.foreach_set('value', w.astype(np.float32))


def ease(x):
    return 0.5 - 0.5 * math.cos(math.pi * max(0.0, min(1.0, x)))


mark_muscles()
measure_grip(float(os.environ.get('FINGER', 88)))
bar = make_barbell()
CAM = dict(target=(0, 0, 1.0))
if os.environ.get('CLOSE'):
    CAM = dict(target=tuple(float(x) for x in os.environ['CLOSE'].split(',')), dist=float(os.environ.get('DIST', 1.4)), cam_angle=float(os.environ.get('ANG', -80)))
setup(size=int(os.environ.get('SIZE', 512)), samples=int(os.environ.get('SAMPLES', 24)), **CAM)
sc = bpy.context.scene
if os.environ.get('HIDEBAR'):
    bar.hide_render = True

mode = sys.argv[1] if len(sys.argv) > 1 else 'still'
if mode == 'still':
    for a in sys.argv[2:]:
        e = float(a)
        D = P.compute(ops_for(e, shoulder=10 * e / 128))
        P.apply(D)
        g = grip(D)
        bar.location = (0, (g[0].y + g[1].y) / 2, (g[0].z + g[1].z) / 2)
        sc.render.filepath = os.path.join(HERE, f'pose-{int(e)}.png')
        t = time.time(); bpy.ops.render.render(write_still=True); print('rendered', a, round(time.time() - t, 1), 's')
else:
    N = int(os.environ.get('FRAMES', 40))
    sc.frame_start, sc.frame_end = 0, N - 1
    os.makedirs(os.path.join(HERE, 'frames'), exist_ok=True)
    for f in range(N):
        x = f / N
        # up 0-.42, squeeze .42-.5, down .5-.92, pause at the bottom
        k = ease(x / 0.42) if x < 0.5 else 1 - ease((x - 0.5) / 0.42)
        e = 128 * k
        D = P.compute(ops_for(e, shoulder=10 * k))
        P.apply(D)
        g = grip(D)
        bar.location = (0, (g[0].y + g[1].y) / 2, (g[0].z + g[1].z) / 2)
        sc.render.filepath = os.path.join(HERE, 'frames', f'{f:04d}.png')
        bpy.ops.render.render(write_still=True)
        print('frame', f, flush=True)
