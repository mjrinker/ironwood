# Camera, lights, materials and render settings shared by the stills and the animation.
import math
import bpy
from mathutils import Vector

BODY = (0.36, 0.355, 0.35)
HIGHLIGHT = (0.86, 0.13, 0.09)
SECONDARY = (0.95, 0.52, 0.42)


def body_material(body):
    m = bpy.data.materials.new('skin')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 0.55
    a1 = nt.nodes.new('ShaderNodeAttribute'); a1.attribute_name = 'primary'
    a2 = nt.nodes.new('ShaderNodeAttribute'); a2.attribute_name = 'secondary'
    m1 = nt.nodes.new('ShaderNodeMix'); m1.data_type = 'RGBA'
    m1.inputs[6].default_value = (*BODY, 1); m1.inputs[7].default_value = (*SECONDARY, 1)
    nt.links.new(a2.outputs['Fac'], m1.inputs[0])
    m2 = nt.nodes.new('ShaderNodeMix'); m2.data_type = 'RGBA'
    m2.inputs[7].default_value = (*HIGHLIGHT, 1)
    nt.links.new(m1.outputs[2], m2.inputs[6])
    nt.links.new(a1.outputs['Fac'], m2.inputs[0])
    nt.links.new(m2.outputs[2], bsdf.inputs['Base Color'])
    body.data.materials.append(m)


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
    sc.view_settings.view_transform = 'Standard'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'

    world = bpy.data.worlds.new('w'); sc.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (1, 1, 1, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.22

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
    key.data.energy = 220; key.data.size = 3
    key.location = (-2.5, -3.0, 3.2)
    key.rotation_euler = (Vector((0, 0, 1.0)) - key.location).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(key)
    rim = bpy.data.objects.new('rim', bpy.data.lights.new('rim', 'AREA'))
    rim.data.energy = 60; rim.data.size = 2
    rim.location = (2.5, 2.5, 2.5)
    rim.rotation_euler = (Vector((0, 0, 1.0)) - rim.location).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(rim)

    # Soft contact shadow on a transparent floor.
    bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
    floor = bpy.context.object
    floor.is_shadow_catcher = True
    return cam
