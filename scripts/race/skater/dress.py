# The skater, stage 2: the figure dressed in our pictures, given a beanie, stood on the ground and exported as a GLB.
# Run inside Blender on stage 1's file: blender -b stage1.blend --python dress.py -- <textures folder> <out.glb> <out.blend> <assets folder>
import bpy, bmesh, os, sys
from mathutils import Vector
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.humanservice import HumanService
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import head
a = sys.argv[sys.argv.index('--') + 1:]; TEX, OUT, BLEND, MH = a[:4]
D = bpy.data; rig = D.objects['Human.rig']; body = D.objects['Human']
def only(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o

# the body's shape is fixed, then what the clothes cover is cut away for good
if body.data.shape_keys: TargetService.bake_targets(body)
head.learn(body, {'asian': .2, 'caucasian': .5, 'african': .3}); head.neutral(body, {'smile': .16, 'up': .06})   # what the face can do (head.py)
teeth = HumanService.add_mhclo_asset(os.path.join(MH, 'teeth/teeth_base/teeth_base.mhclo'), body, asset_type='Teeth', subdiv_levels=0, material_type='GAMEENGINE'); lashes = HumanService.add_mhclo_asset(os.path.join(MH, 'eyelashes/eyelashes01/eyelashes01.mhclo'), body, asset_type='Eyelashes', subdiv_levels=0, material_type='GAMEENGINE')
only(body)
for m in [m for m in body.modifiers if m.type == 'MASK']: bpy.ops.object.modifier_apply(modifier=m.name)
head.follow(teeth, body, lower=True); only(teeth); m = teeth.modifiers.new('Fewer', 'DECIMATE'); m.ratio = .36; bpy.ops.object.modifier_move_to_index(modifier='Fewer', index=0); bpy.ops.object.modifier_apply(modifier='Fewer')
# (and what the ready-made cut leaves under a sleeve: a skin face well inside the cloth and not near its edge is never seen until an arm is raised, and then it pokes through)
def inside(cloth, deep=.03, near=.035):
    from mathutils.bvhtree import BVHTree
    from mathutils.kdtree import KDTree
    cw, bw = cloth.matrix_world, body.matrix_world; cm = bmesh.new(); cm.from_mesh(cloth.data); cm.transform(cw); tree = BVHTree.FromBMesh(cm); rim = [v.co.copy() for v in cm.verts if v.is_boundary]; kd = KDTree(len(rim)); [kd.insert(c, i) for i, c in enumerate(rim)]; kd.balance()
    b = bmesh.new(); b.from_mesh(body.data); k = bw.to_scale().x; out = set()
    for v in b.verts:
        w = bw @ v.co; at, n, _, d = tree.find_nearest(w)
        if at is not None and d < near and (w - at).dot(n) < 0.002 and kd.find(w)[2] > deep: out.add(v)
    gone = [f for f in b.faces if all(v in out for v in f.verts)]; bmesh.ops.delete(b, geom=gone, context='FACES'); bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context='VERTS'); b.to_mesh(body.data); b.free(); cm.free(); print('BODY inside', cloth.name, len(gone), 'faces cut,', len(rim), 'on its edge')
inside(D.objects['Human.male_casualsuit06'])
print('BODY after masks', len(body.data.vertices), len(body.data.polygons))

# ---- materials: one plain surface each, our pictures
def mat(name, img, normal=None, rough=0.8, alpha=False):
    m = D.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = 0
    if img:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = D.images.load(os.path.join(TEX, img)); nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if alpha: nt.links.new(t.outputs['Alpha'], b.inputs['Alpha']); m.blend_method = 'CLIP'
    if normal:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = D.images.load(os.path.join(TEX, normal)); t.image.colorspace_settings.name = 'Non-Color'
        n = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs['Color'], n.inputs['Color']); nt.links.new(n.outputs['Normal'], b.inputs['Normal'])
    return m
def dress(o, m): o.data.materials.clear(); o.data.materials.append(m)
dress(body, mat('skin', 'skin.jpg', rough=0.62))
dress(D.objects['Human.male_casualsuit06'], mat('outfit', 'suit.jpg', 'suit-n.jpg', rough=0.9))
dress(D.objects['Human.shoes05'], mat('shoes', 'shoes.jpg', rough=0.7))
dress(D.objects['Human.low-poly'], mat('eyes', 'eye.jpg', rough=0.25))
dress(teeth, mat('teeth', os.path.join(MH, 'teeth/teeth_base/teeth.png'), rough=0.4)); brows = D.objects['Human.eyebrow001']; head.split(body)
body.data.materials.append(mat('face', head.bake(body, os.path.join(MH, 'skins/young_caucasian_male/young_lightskinned_male_diffuse.png'), os.path.join(TEX, 'face-skater.png'), brows=brows, brow_pic=os.path.join(MH, 'eyebrows/eyebrow001/eyebrow001.png'), lashes=lashes, beard=(.16, 0)), rough=0.5)); D.objects.remove(brows); D.objects.remove(lashes)

# ---- a beanie, grown from the scalp: the head's own faces above a tilted line, pushed out, with a turned-up cuff
mw = body.matrix_world; gi = body.vertex_groups['head'].index
def hw(v): return next((g.weight for g in v.groups if g.group == gi), 0.0)
heads = {v.index for v in body.data.vertices if hw(v) > 0.6}
zs = sorted((mw @ body.data.vertices[i].co).z for i in heads); chin, top = zs[int(len(zs) * 0.02)], zs[-1]; H = top - chin
ys = [(mw @ body.data.vertices[i].co).y for i in heads if (mw @ body.data.vertices[i].co).z > chin + H * 0.5]; yf, yb = min(ys), max(ys)
print('HEAD', len(heads), round(chin, 3), round(top, 3), round(yf, 3), round(yb, 3))
f0, b0 = Vector((0, yf, chin + H * 0.75)), Vector((0, yb, chin + H * 0.40))        # above the brows in front, low on the nape
up = Vector((0, -(b0.z - f0.z), (b0.y - f0.y))).normalized()
if up.z < 0: up = -up
def above(w): return (w - f0).dot(up)
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
keep = [f for f in bm.faces if all(v.index in heads for v in f.verts) and any(above(mw @ v.co) > -0.01 for v in f.verts)]
kv = {v for f in keep for v in f.verts}
nb = bmesh.new(); vm = {}; sc = mw.to_scale().x
for v in kv: vm[v] = nb.verts.new(mw @ (v.co + v.normal * (0.013 / sc)))
for f in keep: nb.faces.new([vm[v] for v in f.verts])
bmesh.ops.bisect_plane(nb, geom=nb.verts[:] + nb.edges[:] + nb.faces[:], plane_co=f0, plane_no=up, clear_inner=True, clear_outer=False)
nb.normal_update()
for v in nb.verts:                                                                     # the turned-up cuff: the bottom band sits prouder
    d = above(v.co)
    if d < 0.042: v.co += v.normal * 0.007
uv = nb.loops.layers.uv.new('UVMap')
import math
for f in nb.faces:
    for l in f.loops: w = l.vert.co; l[uv].uv = (math.atan2(w.x, -w.y) / (2 * math.pi) * 2.0 + 0.5, above(w) * 5.0)
me = D.meshes.new('beanie'); nb.to_mesh(me); nb.free(); bm.free()
bean = D.objects.new('Human.beanie', me); bpy.context.scene.collection.objects.link(bean); bean.parent = rig; bean.matrix_parent_inverse = rig.matrix_world.inverted()
g = bean.vertex_groups.new(name='head'); g.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
am = bean.modifiers.new('Armature', 'ARMATURE'); am.object = rig
only(bean); s = bean.modifiers.new('Solid', 'SOLIDIFY'); s.thickness = 0.009; s.offset = 1; bpy.ops.object.modifier_move_to_index(modifier='Solid', index=0); bpy.ops.object.modifier_apply(modifier='Solid')
for p in me.polygons: p.use_smooth = True
dress(bean, mat('beanie', 'knit.jpg', rough=0.95))
print('BEANIE', len(me.vertices), len(me.polygons))

head.keys([body, teeth])
# ---- stand it on the ground at the origin, facing -Y (Blender's front), and bake that in
lo = min((o.matrix_world @ v.co).z for o in D.objects if o.type == 'MESH' for v in o.data.vertices)
rig.location.z -= lo; bpy.context.view_layer.update()
bpy.ops.object.select_all(action='DESELECT')
for o in D.objects:
    if o.type in ('MESH', 'ARMATURE'): o.select_set(True)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
hi = max((o.matrix_world @ v.co).z for o in D.objects if o.type == 'MESH' for v in o.data.vertices)
print('HEIGHT', round(hi, 3), 'tris', sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in D.objects if o.type == 'MESH'))
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_image_format='AUTO', export_animations=False, export_skins=True, export_morph=True, export_morph_normal=True, export_try_sparse_sk=True,
                          export_tangents=False, export_yup=True, export_apply=False, export_materials='EXPORT', export_cameras=False, export_lights=False)
print('EXPORTED', os.path.getsize(OUT))
