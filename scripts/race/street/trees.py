# Bakes a scanned tree into pictures taken from all round it: blender -b --python trees.py -- <gltf> <out> <res> <views> <all|0,1..> <fuller> <samples>
#   <out>-c<i>.png: its colour, shaded only by its own leaves (an even white sky), cut out;  <out>-n<i>.png: which way each leaf faces
import bpy, sys, math, mathutils, random, json
a = sys.argv[sys.argv.index('--')+1:]; src, out, res, VIEWS, which, fuller, samples = a[0], a[1], int(a[2]), int(a[3]), a[4], int(a[5]), int(a[6])
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src); sc = bpy.context.scene
obs = [o for o in sc.objects if o.type == 'MESH']
for o in obs: o.location = (0, 0, 0)
bpy.context.view_layer.update()
V = mathutils.Vector
if fuller:
    # a street tree is thicker than this one: its leaves and twigs again, turned about the crown's own middle
    o = obs[0]; me = o.data; mats = [m.name for m in me.materials]; leaf = {i for i, n in enumerate(mats) if 'trunk' not in n}
    import numpy as np
    n = len(me.vertices); co = np.empty(n * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); mi = np.empty(len(me.polygons), int); me.polygons.foreach_get('material_index', mi)
    ls = np.empty(len(me.polygons), int); me.polygons.foreach_get('loop_start', ls); lv = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', lv); lead = lv[ls]; W = np.array(o.matrix_world); wc = co @ W[:3, :3].T + W[:3, 3]
    lc = wc[lead[np.isin(mi, list(leaf))]]; cx, cy = np.median(lc[:, 0]), np.median(lc[:, 1])
    import bmesh
    dup = o.copy(); dup.data = me.copy(); sc.collection.objects.link(dup); bm = bmesh.new(); bm.from_mesh(dup.data); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index not in leaf], context='FACES'); bm.to_mesh(dup.data); bm.free()
    for k in range(1, fuller + 1):
        d = dup if k == 1 else dup.copy()
        if k > 1: sc.collection.objects.link(d)
        ang = k * 2 * math.pi / (fuller + 1); d.matrix_world = mathutils.Matrix.Translation((cx, cy, 0)) @ mathutils.Matrix.Rotation(ang, 4, 'Z') @ mathutils.Matrix.Translation((-cx, -cy, 0.0)) @ o.matrix_world
        obs.append(d)
bpy.context.view_layer.update(); pts = [o.matrix_world @ v.co for o in obs for v in (o.data.vertices[i] for i in range(0, len(o.data.vertices), 211))]
zmax = max(p.z for p in pts); R = max(math.hypot(p.x, p.y) for p in pts); size = max(zmax, 2 * R) * 1.03
sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 4; sc.cycles.transparent_max_bounces = 64; sc.render.film_transparent = True
sc.render.resolution_x = sc.render.resolution_y = res; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 1.35
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = size; cam.data.clip_end = 500
views = range(VIEWS) if which == 'all' else [int(x) for x in which.split(',')]
def shoot(tag):
    for i in views:
        t = i / VIEWS * 2 * math.pi; at = V((0, 0, size / 2)); cam.location = at + V((math.cos(t), math.sin(t), 0)) * 100; cam.rotation_euler = (at - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = f'{out}-{tag}{i}.png'; bpy.ops.render.render(write_still=True)
shoot('c')
for m in bpy.data.materials:
    if not m.use_nodes: continue
    nt = m.node_tree; p = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None); o_ = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if not p or not o_: continue
    g = nt.nodes.new('ShaderNodeNewGeometry'); k = nt.nodes.new('ShaderNodeVectorMath'); k.operation = 'MULTIPLY_ADD'; k.inputs[1].default_value = (.5, .5, .5); k.inputs[2].default_value = (.5, .5, .5); nt.links.new(g.outputs['Normal'], k.inputs[0])
    e = nt.nodes.new('ShaderNodeEmission'); nt.links.new(k.outputs[0], e.inputs[0]); mx = nt.nodes.new('ShaderNodeMixShader'); tr = nt.nodes.new('ShaderNodeBsdfTransparent'); al = p.inputs['Alpha']
    if al.is_linked: nt.links.new(al.links[0].from_socket, mx.inputs[0])
    else: mx.inputs[0].default_value = 1
    nt.links.new(tr.outputs[0], mx.inputs[1]); nt.links.new(e.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], o_.inputs[0])
bg.inputs[1].default_value = 0; sc.view_settings.view_transform = 'Raw'; sc.cycles.samples = 16; shoot('n')
json.dump({'size': size, 'height': zmax, 'radius': R}, open(out + '.json', 'w')); print('DONE', size, zmax, R)
