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
TARGETS = [('male-maxmuscle.target', 1.0), ('african-male-young.target', 1 / 3), ('asian-male-young.target', 1 / 3), ('caucasian-male-young.target', 1 / 3)]

body, rig, remap, V = build(TARGETS)
body_material(body)
P = Poser(rig)
SIDES = {'R': -1, 'L': 1}  # x sign of each side


def mirror(axis, s):
    # Axis for the right side (x < 0) mirrored to the side with sign s.
    return axis if s < 0 else (axis[0], -axis[1], -axis[2])


def ops_for(elbow, shoulder=0.0, finger=88.0):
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
            for j, k in ((1, 0.9), (2, 1.15), (3, 0.85)):
                o(f'finger{f}-{j}').append(rot(mirror((-1, 0, 0), s), finger * k))
        o('finger1-1').append(thumb_wrap(side, s, 45))
        for j, k in ((2, 0.5), (3, 0.7)):
            o(f'finger1-{j}').append(rot(mirror((-1, 0, 0), s), finger * k))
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


def grip(D):
    # Centre of the closed fist: just in front of the palm, below the knuckles.
    pts = []
    for side, s in SIDES.items():
        wrist, kn, hand_dir, palm = hand_frame(D, side, s)
        pts.append(kn + palm * 0.028 + hand_dir * 0.012)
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
