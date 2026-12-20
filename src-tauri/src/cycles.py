"""Build one transient Cycles scene from the editor's numeric mesh snapshot."""
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Matrix, Vector
import numpy as np


folder = Path(sys.argv[sys.argv.index('--') + 1])


def status(message):
    print('CIVITAS ' + message, flush=True)


with (folder / 'scene.bin').open('rb') as file:
    length, = struct.unpack('<I', file.read(4))
    data = json.loads(file.read(length))
    blob = file.read()
if data['version'] != 1 or not all(4 <= data[k] <= 4096 for k in ('width', 'height')):
    raise ValueError('Invalid scene header or resolution')
options = data['options']
mode = options['lighting']
interior = mode == 'interior'
sunset = mode == 'sunset'


def array(block, dtype='<f4'):
    offset, size = block
    return np.frombuffer(blob, dtype, size // np.dtype(dtype).itemsize, offset)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.render.resolution_x = data['width']
scene.render.resolution_y = data['height']
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.film_transparent = bool(options.get('transparent', False))
scene.render.image_settings.color_mode = 'RGBA' if scene.render.film_transparent else 'RGB'
scene.render.image_settings.color_depth = '8'
scene.render.filepath = str(folder / 'image.png')
scene.render.use_persistent_data = False
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = float(options['exposure']) + (0.85 if interior else 0)
cycles = scene.cycles
cycles.samples = min(512, max(1, int(options['samples'])))
cycles.use_adaptive_sampling = True
cycles.adaptive_threshold = 0.012 if cycles.samples >= 96 else 0.03
cycles.use_denoising = True
cycles.max_bounces = 12
cycles.diffuse_bounces = 6
cycles.glossy_bounces = 6
cycles.transmission_bounces = 10
cycles.transparent_max_bounces = 16
cycles.caustics_reflective = False
cycles.caustics_refractive = False
cycles.sample_clamp_indirect = 8


def device():
    cycles.device = 'CPU'
    if options['device'] == 'auto':
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for backend in ['OPTIX', 'METAL', 'HIP', 'ONEAPI', 'CUDA']:
            try:
                prefs.compute_device_type = backend
                devices = prefs.get_devices_for_type(backend)
                gpu = next((d for d in devices if d.type == backend), None)
                if gpu:
                    for d in devices:
                        d.use = d.id == gpu.id
                    cycles.device = 'GPU'
                    return backend + ' / ' + gpu.name
            except (TypeError, RuntimeError):
                continue
    return 'CPU'


status('DEVICE ' + device())
# Three and Blender cameras both look down local -Z. Change the world basis
# only, retaining object-local Y-up coordinates for material projection.
basis = Matrix.Rotation(math.pi/2, 4, 'X')


def world(matrix):
    return basis @ Matrix(np.array(matrix).reshape(4, 4).T)


def link(name, resource, transform=None):
    obj = bpy.data.objects.new(name, resource)
    scene.collection.objects.link(obj)
    if transform is not None:
        obj.matrix_world = transform
    return obj


cam = data['camera']
lens = bpy.data.cameras.new('View')
lens.sensor_fit = 'HORIZONTAL'
lens.clip_start = max(0.001, cam['near'])
lens.clip_end = cam['far']
if cam['parallel']:
    lens.type = 'ORTHO'
    lens.ortho_scale = cam['span']
else:
    lens.lens = lens.sensor_width / cam['span']
scene.camera = link('View', lens, world(cam['matrix']))

images = {}
surfaces = {}


def material(spec):
    key = json.dumps(spec)
    if key in surfaces:
        return surfaces[key]
    mat = bpy.data.materials.new('Finish')
    surfaces[key] = mat
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    tree = mat.node_tree
    nodes = tree.nodes
    wire = tree.links.new
    bsdf = nodes.get('Principled BSDF')
    sockets = bsdf.inputs
    rgb = (*spec['rgb'], 1.0)
    sockets['Base Color'].default_value = rgb
    sockets['Roughness'].default_value = spec['rough']
    sockets['Metallic'].default_value = spec['metal']
    sockets['Specular IOR Level'].default_value = 0.36 if spec['rough'] >= 0.8 else 0.5
    kind = spec['finish']
    if spec.get('light'):
        sockets['Emission Color'].default_value = (*spec['light'], 1.0)
        sockets['Emission Strength'].default_value = 16 if interior or sunset else 6
    if spec.get('alpha', 1) < 1:
        if spec['rough'] < 0.15:
            # Solid panes refract camera rays. Pass shadow rays straight through
            # the glazing, so a sun patch doesn't need a specular caustic.
            sockets['Base Color'].default_value = tuple(0.93 + c*0.07 for c in rgb)
            sockets['Transmission Weight'].default_value = 1
            sockets['Metallic'].default_value = 0
            sockets['Roughness'].default_value = 0.022
            sockets['IOR'].default_value = 1.48
            mix = nodes.new('ShaderNodeMixShader')
            wire(nodes.new('ShaderNodeLightPath').outputs['Is Shadow Ray'], mix.inputs[0])
            wire(bsdf.outputs[0], mix.inputs[1])
            transparent = nodes.new('ShaderNodeBsdfTransparent')
            transparent.inputs[0].default_value = (0.94, 0.96, 0.97, 1)
            wire(transparent.outputs[0], mix.inputs[2])
            wire(mix.outputs[0], nodes.get('Material Output').inputs[0])
        else:
            sockets['Alpha'].default_value = spec['alpha']
    if kind == 10:
        # A single sheet represents the surface at the surveyed water level.
        sockets['IOR'].default_value = 1.333
        sockets['Transmission Weight'].default_value = 0.28
        sockets['Roughness'].default_value = 0.115
        sockets['Coat Weight'].default_value = 0.38
        sockets['Coat Roughness'].default_value = 0.06
    if kind == 5:
        sockets['Sheen Weight'].default_value = 0.28 if spec['rough'] > 0.8 else 0.08
    if kind == 7:
        sockets['Anisotropic'].default_value = 0.36
    if kind == 8:
        mix = nodes.new('ShaderNodeMixShader')
        mix.inputs[0].default_value = 0.28
        leaf = nodes.new('ShaderNodeBsdfTranslucent')
        leaf.inputs[0].default_value = rgb
        wire(bsdf.outputs[0],mix.inputs[1])
        wire(leaf.outputs[0],mix.inputs[2])
        wire(mix.outputs[0],nodes.get('Material Output').inputs[0])
    if kind == 4:
        sockets['Coat Weight'].default_value = 0.2
        sockets['Coat Roughness'].default_value = 0.17

    source = None

    def multiply(output):
        nonlocal source
        mix = nodes.new('ShaderNodeMixRGB')
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 1
        if source is None:
            mix.inputs[1].default_value = rgb
        else:
            wire(source, mix.inputs[1])
        wire(output, mix.inputs[2])
        source = mix.outputs[0]
        wire(source, sockets['Base Color'])

    if spec.get('paint'):
        paint = nodes.new('ShaderNodeVertexColor')
        paint.layer_name = 'paint'
        multiply(paint.outputs[0])
    if spec.get('map'):
        offset, size = spec['map']['png']
        if offset not in images:
            path = folder / ('map-%d.png' % offset)
            path.write_bytes(blob[offset:offset+size])
            images[offset] = bpy.data.images.load(str(path))
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = images[offset]
        multiply(tex.outputs[0])
        if spec['rough'] > 0.4:
            bump = nodes.new('ShaderNodeBump')
            bump.inputs['Distance'].default_value = 0.002
            bump.inputs['Strength'].default_value = 0.35
            wire(tex.outputs[0], bump.inputs['Height'])
            wire(bump.outputs[0], sockets['Normal'])
    # Anisotropic grain, mineral veins and microrelief in local metres.
    scales = {1:(2,60,60), 2:(60,2,60), 3:(60,60,2), 4:(1.3,0.7,1.05),
              5:(460,340,460), 6:(110,110,110), 7:(14,460,80), 8:(25,25,25), 9:(0.8,0.8,0.8), 10:(3,1,12)}
    if kind in scales:
        mapping = nodes.new('ShaderNodeVectorMath')
        mapping.operation = 'MULTIPLY'
        mapping.inputs[1].default_value = scales[kind]
        wire(nodes.new('ShaderNodeTexCoord').outputs['Object'], mapping.inputs[0])
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 1
        noise.inputs['Detail'].default_value = 5 if kind in (1,2,3,4,9) else 2
        noise.inputs['Roughness'].default_value = 0.58
        noise.inputs['Distortion'].default_value = 0.6 if kind == 4 else 0.12
        wire(mapping.outputs[0], noise.inputs[0])
        ramp = nodes.new('ShaderNodeValToRGB')
        wire(noise.outputs[0], ramp.inputs[0])
        stops = ramp.color_ramp.elements
        if kind == 4:
            stops[0].position, stops[1].position = 0.37, 0.54
            stops[0].color = (0.81,0.8,0.8,1)
            for t,v in [(0.392,0.86),(0.421,0.70),(0.432,0.47),(0.442,0.78),(0.469,0.94)]:
                stops.new(t).color = (v,v,v,1)
        else:
            contrast = {5:0.23, 6:0.23, 7:0.09, 9:0.18}.get(kind, 0.51)
            stops[0].position, stops[1].position = 0.29,0.71
            stops[0].color = (1-contrast,)*3+(1,)
            stops[1].color = (1+contrast*0.75,)*3+(1,)
        multiply(ramp.outputs[0])
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Distance'].default_value = {4:0.00005,5:0.00048,6:0.001,7:0.00007,9:0.025,10:0.019}.get(kind,0.00065)
        bump.inputs['Strength'].default_value = 0.35
        wire(noise.outputs[0], bump.inputs['Height'])
        wire(bump.outputs[0], sockets['Normal'])
    return mat


def geometry(row):
    positions = array(row['position']).reshape(-1,3)
    vertices = len(positions)
    indices = array(row['index'],'<u4').astype(np.int32) if row.get('index') else np.arange(vertices,dtype=np.int32)
    slots = array(row['slots'],'<u2').astype(np.int32)
    if not vertices or not np.isfinite(positions).all() or not len(slots) or slots.max() >= len(row['surfaces']):
        raise ValueError('Invalid mesh positions or material slots')
    if len(indices) != len(slots)*3 or indices.min() < 0 or indices.max() >= vertices:
        raise ValueError('Invalid mesh indices')
    mesh = bpy.data.meshes.new('Model')
    mesh.vertices.add(vertices)
    mesh.vertices.foreach_set('co',positions.ravel())
    mesh.loops.add(len(indices))
    mesh.loops.foreach_set('vertex_index',indices)
    mesh.polygons.add(len(slots))
    mesh.polygons.foreach_set('loop_start',np.arange(0,len(indices),3,dtype=np.int32))
    mesh.update(calc_edges=True)
    for spec in row['surfaces']:
        mesh.materials.append(material(spec))
    mesh.polygons.foreach_set('material_index',slots)
    if row.get('uv'):
        uv = array(row['uv']).reshape(-1,2)[indices]
        for i,spec in enumerate(row['surfaces']):
            if spec.get('map'):
                matrix = np.array(spec['map']['matrix']).reshape(3,3)
                mask = np.repeat(slots == i,3)
                uv[mask] = uv[mask] @ matrix[:2,:2] + matrix[2,:2]
        mesh.uv_layers.new(name='UV').uv.foreach_set('vector',uv.ravel())
    if row.get('paint'):
        paint = mesh.color_attributes.new('paint','FLOAT_COLOR','POINT')
        colors = np.ones((vertices,4),dtype=np.float32)
        colors[:,:3] = array(row['paint']).reshape(-1,3)
        paint.data.foreach_set('color',colors.ravel())
    if row.get('normal'):
        normals = array(row['normal']).reshape(-1,3)
        if len(normals) != vertices or not np.isfinite(normals).all():
            raise ValueError('Invalid mesh normals')
        mesh.polygons.foreach_set('use_smooth',np.ones(len(slots),dtype=bool))
        mesh.normals_split_custom_set_from_vertices(normals.tolist())
    return mesh


status('BUILD')
meshes = [geometry(row) for row in data['meshes']]
for item in data['instances']:
    link(item['name'], meshes[item['mesh']], world(item['matrix']))
if data['ground']:
    bpy.ops.mesh.primitive_plane_add(size=2000, location=(0,0,-0.015))
    ground = material(dict(rgb=[0.18,0.234,0.125],finish=9,rough=0.96,metal=0))
    bpy.context.object.data.materials.append(ground)
    if not cam['parallel']:
        # Fade the infinite receiver at grazing angles into the lit horizon.
        # Limit this to primary rays to preserve indirect bounce and reflections.
        tree = ground.node_tree
        nodes, wire = tree.nodes, tree.links.new
        fade = nodes.new('ShaderNodeMapRange')
        fade.interpolation_type = 'SMOOTHERSTEP'
        # Keep terrain near the focus even for high aerial and city views.
        distance = cam.get('distance', 4)
        fade.inputs['From Min'].default_value = max(50, 1.8*distance)
        fade.inputs['From Max'].default_value = max(235, 3.5*distance)
        wire(nodes.new('ShaderNodeCameraData').outputs['View Distance'], fade.inputs['Value'])
        primary = nodes.new('ShaderNodeMath')
        primary.operation = 'MULTIPLY'
        wire(fade.outputs[0], primary.inputs[0])
        wire(nodes.new('ShaderNodeLightPath').outputs['Is Camera Ray'], primary.inputs[1])
        mix = nodes.new('ShaderNodeMixShader')
        wire(primary.outputs[0], mix.inputs[0])
        wire(nodes.get('Principled BSDF').outputs[0], mix.inputs[1])
        wire(nodes.new('ShaderNodeBsdfTransparent').outputs[0], mix.inputs[2])
        wire(mix.outputs[0], nodes.get('Material Output').inputs[0])

# A sky gradient and a separate sun keep the key direction predictable. The
# interior softbox follows the camera to act like a large bounce card.
scene.world = bpy.data.worlds.new('Sky')
if bpy.app.version < (5,0,0):
    scene.world.use_nodes = True
sky = scene.world.node_tree
bg = sky.nodes.get('Background')
vector = sky.nodes.new('ShaderNodeTexCoord')
direction = sky.nodes.new('ShaderNodeVectorMath')
direction.operation = 'SCALE'
direction.inputs['Scale'].default_value = -1
sky.links.new(vector.outputs['Normal'],direction.inputs[0])
split = sky.nodes.new('ShaderNodeSeparateXYZ')
sky.links.new(direction.outputs[0],split.inputs[0])
colors = sky.nodes.new('ShaderNodeValToRGB')
sky.links.new(split.outputs['Z'],colors.inputs[0])
lo, hi = colors.color_ramp.elements
lo.color = (1,0.55,0.32,1) if sunset else (0.86,0.935,1,1)
hi.color = {'sunset':(0.18,0.22,0.42,1), 'overcast':(0.78,0.85,0.95,1)}.get(mode, (0.22,0.45,0.9,1))
hi.position = 0.36
sky.links.new(colors.outputs[0], bg.inputs[0])
bg.inputs['Strength'].default_value = {'interior':2.5,'sunset':0.45,'overcast':1.2,'day':0.75}[mode]
key = bpy.data.lights.new('Sun','SUN')
key.energy = {'interior':5.4,'sunset':3.4,'overcast':0.65,'day':3.6}[mode]
key.angle = math.radians(24 if mode == 'overcast' else 1.35)
key.color = (1,0.5,0.24) if sunset else (1,0.88,0.74)
sun = link('Sun',key)
# Model north (-Z) maps to Blender +Y. Sun lamps aim along local -Z.
azimuth = math.radians(options.get('sunAzimuth', 240 if sunset else 156))
altitude = math.radians(options.get('sunElevation', 13 if sunset else 40))
to_sun = Vector((math.sin(azimuth)*math.cos(altitude), math.cos(azimuth)*math.cos(altitude), math.sin(altitude)))
sun.rotation_euler = (-to_sun).to_track_quat('-Z','Y').to_euler()
if interior:
    fill = bpy.data.lights.new('Softbox','AREA')
    fill.shape = 'RECTANGLE'
    fill.size, fill.size_y = 2.2,1.3
    fill.energy = 166
    fill.color = (0.93,0.96,1)
    lamp = link('Softbox',fill)
    offset = -max(0,cam.get('distance',4) - 4) if cam['parallel'] else -0.35
    lamp.matrix_world = scene.camera.matrix_world @ Matrix.Translation((-1.0,1.12,offset)) @ Matrix.Rotation(-0.47,4,'X') @ Matrix.Rotation(-0.33,4,'Y')
status('RENDER')
try:
    bpy.ops.render.render(write_still=True)
except RuntimeError:
    if cycles.device != 'GPU':
        raise
    cycles.device = 'CPU'
    status('DEVICE CPU')
    status('RENDER')
    bpy.ops.render.render(write_still=True)
status('DONE')
