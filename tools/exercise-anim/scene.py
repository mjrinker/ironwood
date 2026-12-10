# Camera, lights, materials and render settings shared by the stills and the animation.
import math, os
import bpy
from mathutils import Vector

BODY = (0.40, 0.375, 0.355)
HIGHLIGHT = (0.86, 0.13, 0.09)
SECONDARY = (0.95, 0.52, 0.42)


HAIR = (0.035, 0.03, 0.028)
SHORTS = (0.045, 0.05, 0.06)
STRIPE = (0.6, 0.6, 0.62)


def _mix_attr(nt, base, attr, color):
    a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = attr
    m = nt.nodes.new('ShaderNodeMix'); m.data_type = 'RGBA'
    m.inputs[7].default_value = (*color, 1)
    if isinstance(base, tuple):
        m.inputs[6].default_value = (*base, 1)
    else:
        nt.links.new(base, m.inputs[6])
    nt.links.new(a.outputs['Fac'], m.inputs[0])
    return m.outputs[2]


def body_material(body):
    m = bpy.data.materials.new('skin')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 0.5
    c = _mix_attr(nt, BODY, 'secondary', SECONDARY)
    c = _mix_attr(nt, c, 'primary', HIGHLIGHT)
    c = _mix_attr(nt, c, 'hair', HAIR)
    # Darken creases between muscles a little (short-range ambient occlusion).
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
    ao.inputs['Distance'].default_value = float(os.environ.get('AODIST', 0.08))
    ao.only_local = True
    ao.samples = 8
    k = nt.nodes.new('ShaderNodeMapRange')
    k.inputs['To Min'].default_value = float(os.environ.get('AOMIN', 0.35))
    nt.links.new(ao.outputs['AO'], k.inputs['Value'])
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'
    mul.inputs[0].default_value = 1.0
    nt.links.new(c, mul.inputs[6])
    nt.links.new(k.outputs['Result'], mul.inputs[7])
    nt.links.new(mul.outputs[2], bsdf.inputs['Base Color'])
    body.data.materials.append(m)
    sc = bpy.context.scene
    if 'eyes' in sc.objects:
        e = bpy.data.materials.new('eyes'); e.use_nodes = True
        b = e.node_tree.nodes['Principled BSDF']
        b.inputs['Roughness'].default_value = 0.15
        nt.links  # keep linter quiet
        col = _mix_attr(e.node_tree, (0.07, 0.06, 0.055), 'iris', (0.02, 0.018, 0.016))
        e.node_tree.links.new(col, b.inputs['Base Color'])
        sc.objects['eyes'].data.materials.append(e)
    if 'shorts' in sc.objects:
        s = bpy.data.materials.new('shorts'); s.use_nodes = True
        b = s.node_tree.nodes['Principled BSDF']
        b.inputs['Roughness'].default_value = 0.75
        b.inputs['Sheen Weight'].default_value = 0.3
        col = _mix_attr(s.node_tree, SHORTS, 'band', STRIPE)
        s.node_tree.links.new(col, b.inputs['Base Color'])
        sc.objects['shorts'].data.materials.append(s)


def flat_material(name, rgb, rough=0.4, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


def setup(size=512, samples=24, cam_angle=-35, target=(0, 0, 0.95), dist=3.9, lens=70):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.film_transparent = True
    sc.view_settings.view_transform = os.environ.get('VIEW', 'AgX')
    if sc.view_settings.view_transform == 'AgX':
        sc.view_settings.look = os.environ.get('LOOK', 'AgX - Medium High Contrast')
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'

    world = bpy.data.worlds.new('w'); sc.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (1, 1, 1, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = float(os.environ.get('AMBIENT', 0.09))

    # Camera: three-quarter front view from the figure's right, slightly above.
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam); sc.camera = cam
    cam.data.lens = lens
    a = math.radians(cam_angle)
    t = Vector(target)
    cam.location = t + Vector((math.sin(a) * dist * -1, -math.cos(a) * dist, 0.35))
    d = t - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

    key = bpy.data.objects.new('key', bpy.data.lights.new('key', 'AREA'))
    key.data.energy = float(os.environ.get('KEY', 220)); key.data.size = float(os.environ.get('KEYSIZE', 0.9))
    key.location = (-2.0, -3.0, 4.6)
    key.rotation_euler = (Vector((0, 0, 1.0)) - key.location).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(key)
    rim = bpy.data.objects.new('rim', bpy.data.lights.new('rim', 'AREA'))
    rim.data.energy = 120; rim.data.size = 1.0
    rim.location = (2.5, 2.5, 2.5)
    rim.rotation_euler = (Vector((0, 0, 1.0)) - rim.location).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(rim)

    # Soft contact shadow on a transparent floor.
    bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
    floor = bpy.context.object
    floor.is_shadow_catcher = True
    return cam
