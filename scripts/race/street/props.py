# blender -b --python props.py -- <models dir> <out.glb>: scanned street objects (Poly Haven, CC0), cut down to what a passer-by can see
import bpy, sys, math, mathutils
a = sys.argv[sys.argv.index('--')+1:]; root, out = a[0], a[1]; bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; V = mathutils.Vector
def bring(m):
    was = set(sc.objects); bpy.ops.import_scene.gltf(filepath=f'{root}/{m}/{m}.gltf'); return {o.name: o for o in sc.objects if o not in was and o.type == 'MESH'}
def copy(o, at=(0, 0, 0), turn=0, big=1.0, mirror=False):
    n = o.copy(); n.data = o.data.copy(); sc.collection.objects.link(n); n.matrix_world = mathutils.Matrix.Translation(at) @ mathutils.Matrix.Rotation(turn, 4, 'Z') @ mathutils.Matrix.Diagonal((-big if mirror else big, big, big, 1)) @ o.matrix_world.to_quaternion().to_matrix().to_4x4(); return n  # a part keeps its own tilt (the bench's back leans)
def join(name, parts, tris):
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(parts) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = name; o.data.calc_loop_triangles(); n = len(o.data.loop_triangles)
    if n > tris: d = o.modifiers.new('d', 'DECIMATE'); d.ratio = tris / n; bpy.ops.object.modifier_apply(modifier='d')
    print('MADE', name, n, len(o.data.polygons), [round(v, 2) for v in o.dimensions]); return o
keep = []
m = bring('street_lamp_01'); keep.append(join('lantern', [copy(m['street_lamp_01'])], 1500))
m = bring('fire_hydrant'); keep.append(join('hydrant', [copy(m[k]) for k in ('fire_hydrant_aged', 'fire_hydrant_cap_01_aged', 'fire_hydrant_cap_02_aged', 'fire_hydrant_cap_03_aged')], 1300))
m = bring('modular_street_seating'); w = 0.985  # the parts come laid out apart: brought together here
keep.append(join('bench', [copy(m['legs_single'], (-w, 0, 0)), copy(m['legs_single'], (w, 0, 0), mirror=True), copy(m['crossbar'], (0, 0, .16)), copy(m['seat'], (0, 0, .45)), copy(m['seat_back'], (0, 0, .44)), copy(m['back_support_r'], (-.94, 0, .45)), copy(m['back_support_l'], (.94, 0, .45)), copy(m['arm_rest_01'], (-w, 0, .445)), copy(m['arm_rest_01'], (w, 0, .445), mirror=True)], 2200))
p = bring('planter_box_01'); s = bring('shrub_04'); sh = s['shrub_04']; me = sh.data; c = V((sum((v.co for v in me.vertices), V()) / len(me.vertices))); print('SHRUB', c)
keep.append(join('planter', [copy(p['planter_box_01'], big=1.35)], 320))
keep.append(join('shrub', [copy(sh, (-.42 - c.x * 2.2, 0, .5), 0, 2.2), copy(sh, (.36 + c.x * 2.2, 0, .5), math.pi, 2.4)], 1700))
for o in list(sc.objects):
    if o not in keep: bpy.data.objects.remove(o)
for im in bpy.data.images:
    if im.size[0] > 512: im.scale(512, 512)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='AUTO', export_yup=False, export_apply=True); print('DONE')
