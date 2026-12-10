# Forward kinematics on the rest skeleton, with rotations given in world space, then written
# to the pose bones as basis matrices (no reliance on bone roll).
import math
from mathutils import Matrix, Quaternion, Vector


class Poser:
    def __init__(self, rig):
        self.rig = rig
        bones = rig.data.bones
        self.rest = {b.name: b.matrix_local.copy() for b in bones}
        self.head = {b.name: b.head_local.copy() for b in bones}
        self.tail = {b.name: b.tail_local.copy() for b in bones}
        self.parent = {b.name: (b.parent.name if b.parent else None) for b in bones}
        self.order = []
        todo = [b.name for b in bones if not b.parent]
        while todo:
            n = todo.pop(0)
            self.order.append(n)
            todo += [c.name for c in bones[n].children]

    # Posed positions, given the deltas computed so far.
    def p(self, D, bone, end='head'):
        # A bone not computed yet moves with its nearest computed ancestor.
        a = bone
        while a not in D:
            a = self.parent[a]
        return D[a] @ (self.head[bone] if end == 'head' else self.tail[bone])

    def compute(self, ops):
        """ops: {bone: [op, ...]}, each op a function (poser, D, bone) -> world-space Matrix to apply."""
        D = {}
        for b in self.order:
            par = self.parent[b]
            D[b] = D[par].copy() if par else Matrix.Identity(4)
            for op in ops.get(b, []):
                D[b] = op(self, D, b) @ D[b]
        return D

    def apply(self, D, frame=None):
        for b in self.order:
            pb = self.rig.pose.bones[b]
            rest = self.rest[b]
            par = self.parent[b]
            Dp = D[par] if par else Matrix.Identity(4)
            pb.matrix_basis = rest.inverted() @ Dp.inverted() @ D[b] @ rest
            if frame is not None and D[b] != Dp:
                pb.rotation_mode = 'QUATERNION'
                pb.keyframe_insert('rotation_quaternion', frame=frame)
                pb.keyframe_insert('location', frame=frame)


def about(point, axis, deg):
    axis = Vector(axis).normalized()
    return Matrix.Translation(point) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-point)


def rot(axis, deg):
    """Rotate the bone (and its children) about a world axis through its current head."""
    return lambda P, D, b: about(P.p(D, b), axis, deg)


def aim(end_bone, direction, amount=1.0):
    """Turn the bone so the line from its head to end_bone's tail points along direction."""
    def op(P, D, b):
        h = P.p(D, b)
        cur = (P.p(D, end_bone, 'tail') - h).normalized()
        q = cur.rotation_difference(Vector(direction).normalized())
        q = Quaternion().slerp(q, amount)
        return Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h)
    return op


def twist_to(ref_from, ref_to, target):
    """Twist about the bone's own axis so the ref_from->ref_to vector lines up with target."""
    def op(P, D, b):
        h = P.p(D, b)
        ax = (P.p(D, b, 'tail') - h).normalized()
        v = P.p(D, ref_to) - P.p(D, ref_from)
        t = Vector(target)
        v = (v - ax * v.dot(ax)).normalized()
        t = (t - ax * t.dot(ax)).normalized()
        ang = math.degrees(math.atan2(ax.dot(v.cross(t)), v.dot(t)))
        return about(h, ax, ang)
    return op
