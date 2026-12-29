# The crew: eight people, each with a body, a face, skin and hair of their own, in the skater's clothes (src/race/story.js says who they are).
# Run inside Blender with the MPFB add-on, once a person: blender -b --python crew.py -- <assets folder> <textures folder> <who> <out.glb>
# The clothes keep the skater's own layout, so the game dyes them the same way and lends them the same pictures (src/race/player.js): what is
# packed here is the shape, the skin, the brows and the hair. Everybody is scaled until their hips are as high as the skater's, as the moves are
# worked out for that; the game then gives them back their real height.
import bpy, bmesh, math, os, sys
from mathutils import Vector
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

data, TEX, WHO, OUT = sys.argv[sys.argv.index('--') + 1:][:4]
A, C, S = 'african', 'caucasian', 'asian'
# gender 0 a woman to 1 a man; age .5 is 25, .75 about 57; the mix of features; hair, or a beanie; brows
PEOPLE = {
    'nia':   dict(g=0.0, age=.50, muscle=.52, weight=.42, prop=.62, h=.50, mix={A: .85, C: .10, S: .05}, skin='young_african_female', hair='afro01', brow='eyebrow010'),
    'tasha': dict(g=0.05, age=.56, muscle=.72, weight=.46, prop=.70, h=.66, mix={A: .95, C: .05, S: .0}, skin='young_african_female', hair='braid01', brow='eyebrow012'),
    'june':  dict(g=0.0, age=.50, muscle=.46, weight=.36, prop=.60, h=.42, mix={A: .0, C: .10, S: .90}, skin='young_asian_female', hair='bob01', brow='eyebrow010'),
    'mari':  dict(g=0.08, age=.55, muscle=.62, weight=.48, prop=.60, h=.48, mix={A: .20, C: .60, S: .20}, skin='young_caucasian_female', hair='ponytail01', brow='eyebrow012'),
    'dre':   dict(g=1.0, age=.47, muscle=.60, weight=.38, prop=.62, h=.55, mix={A: .95, C: .05, S: .0}, skin='young_african_male', hair=None, brow='eyebrow001'),
    'theo':  dict(g=1.0, age=.62, muscle=.66, weight=.50, prop=.66, h=.70, mix={A: .60, C: .35, S: .05}, skin='middleage_african_male', hair='short04', brow='eyebrow006'),
    'sal':   dict(g=1.0, age=.76, muscle=.52, weight=.78, prop=.40, h=.45, mix={A: .0, C: 1.0, S: .0}, skin='middleage_caucasian_male', hair='short04', pic='grey', brow='eyebrow006'),
    'wes':   dict(g=1.0, age=.54, muscle=.48, weight=.40, prop=.55, h=.66, mix={A: .10, C: .45, S: .45}, skin='young_asian_male', hair='short02', brow='eyebrow001'),
}
P = PEOPLE[WHO]; D = bpy.data
bpy.ops.wm.read_factory_settings(use_empty=True)
macro = TargetService.get_default_macro_info_dict()
macro.update({'gender': P['g'], 'age': P['age'], 'muscle': P['muscle'], 'weight': P['weight'], 'proportions': P['prop'], 'height': P['h']}); macro['race'] = {k: P['mix'][k] for k in (S, C, A)}
body = HumanService.create_human(mask_helpers=True, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
TargetService.bake_targets(body); rig = HumanService.add_builtin_rig(body, 'game_engine', import_weights=True)
def wear(rel, kind='Clothes'): return HumanService.add_mhclo_asset(os.path.join(data, rel), body, asset_type=kind, subdiv_levels=0, material_type='GAMEENGINE' if kind != 'Eyes' else 'MAKESKIN')
suit = wear('clothes/male_casualsuit06/male_casualsuit06.mhclo'); shoes = wear('clothes/shoes05/shoes05.mhclo'); eyes = wear('eyes/low-poly/low-poly.mhclo', 'Eyes'); brows = wear(f"eyebrows/{P['brow']}/{P['brow']}.mhclo", 'Eyebrows')
hair = wear(f"hair/{P['hair']}/{P['hair']}.mhclo", 'Hair') if P['hair'] else None
def only(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
if body.data.shape_keys: TargetService.bake_targets(body)
# the mouth open, for talking (src/race/voice.js): MakeHuman's own shape for each mix of features, kept beside the skin until nothing more is cut away (a
# little under half of it: as wide as a word asks for)
import gzip
from bl_ext.user_default.mpfb.services.locationservice import LocationService
gape = body.data.attributes.new('gape', 'FLOAT_VECTOR', 'POINT')
for kind, share in P['mix'].items():
    if share:
        with gzip.open(os.path.join(LocationService.get_mpfb_data('targets'), 'expression', 'units', kind, 'mouth-open.target.gz'), 'rt') as f:
            for row in f:
                q = row.split()
                if len(q) == 4 and q[0].isdigit(): d = gape.data[int(q[0])]; x, y, z = (float(v) * 0.1 * share * 0.42 for v in q[1:]); d.vector = d.vector + Vector((x, -z, y))
only(body)
for m in [m for m in body.modifiers if m.type == 'MASK']: bpy.ops.object.modifier_apply(modifier=m.name)

# first pass (no pictures yet): which parts of the skin are ever seen, so that only those are kept in its picture (crew-textures.mjs)
if not os.path.exists(os.path.join(TEX, f'skin-{WHO}.jpg')):
    import json
    uv = body.data.uv_layers.active.data; json.dump([[round(c, 4) for l in f.loop_indices for c in uv[l].uv] for f in body.data.polygons], open(os.path.join(TEX, f'seen-{WHO}.json'), 'w')); print('SEEN', WHO, len(body.data.polygons)); sys.stdout.flush(); os._exit(0)

def mat(name, img=None, rough=0.8, alpha=False):
    m = D.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = 0
    if img:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = D.images.load(os.path.join(TEX, img)); nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if alpha: nt.links.new(t.outputs['Alpha'], b.inputs['Alpha']); m.blend_method = 'CLIP'
    return m
def dress(o, m): o.data.materials.clear(); o.data.materials.append(m)
dress(body, mat('skin', f'skin-{WHO}.jpg', .62)); dress(suit, mat('outfit', None, .9)); dress(shoes, mat('shoes', None, .7)); dress(eyes, mat('eyes', None, .25)); dress(brows, mat('brows', f"{P['brow']}.png", .8, True))
if hair: dress(hair, mat('hair', f"{P.get('pic') or P['hair']}.png", .75, True))

if not hair:                                                                           # a beanie, as the skater's is made (dress.py)
    mw = body.matrix_world; gi = body.vertex_groups['head'].index; hw = lambda v: next((g.weight for g in v.groups if g.group == gi), 0.0)
    heads = {v.index for v in body.data.vertices if hw(v) > 0.6}; zs = sorted((mw @ body.data.vertices[i].co).z for i in heads); chin, top = zs[int(len(zs) * 0.02)], zs[-1]; H = top - chin
    ys = [(mw @ body.data.vertices[i].co).y for i in heads if (mw @ body.data.vertices[i].co).z > chin + H * 0.5]; f0, b0 = Vector((0, min(ys), chin + H * 0.75)), Vector((0, max(ys), chin + H * 0.40)); up = Vector((0, -(b0.z - f0.z), (b0.y - f0.y))).normalized(); up = -up if up.z < 0 else up; above = lambda w: (w - f0).dot(up)
    bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table(); keep = [f for f in bm.faces if all(v.index in heads for v in f.verts) and any(above(mw @ v.co) > -0.01 for v in f.verts)]; nb = bmesh.new(); vm = {}; sc = mw.to_scale().x
    for v in {v for f in keep for v in f.verts}: vm[v] = nb.verts.new(mw @ (v.co + v.normal * (0.013 / sc)))
    for f in keep: nb.faces.new([vm[v] for v in f.verts])
    bmesh.ops.bisect_plane(nb, geom=nb.verts[:] + nb.edges[:] + nb.faces[:], plane_co=f0, plane_no=up, clear_inner=True, clear_outer=False); nb.normal_update()
    for v in nb.verts:
        if above(v.co) < 0.042: v.co += v.normal * 0.007
    uv = nb.loops.layers.uv.new('UVMap')
    for f in nb.faces:
        for l in f.loops: w = l.vert.co; l[uv].uv = (math.atan2(w.x, -w.y) / (2 * math.pi) * 2.0 + 0.5, above(w) * 5.0)
    me = D.meshes.new('beanie'); nb.to_mesh(me); nb.free(); bm.free(); bean = D.objects.new('Human.beanie', me); bpy.context.scene.collection.objects.link(bean); bean.parent = rig; bean.matrix_parent_inverse = rig.matrix_world.inverted(); bean.vertex_groups.new(name='head').add(list(range(len(me.vertices))), 1.0, 'REPLACE')
    bean.modifiers.new('Armature', 'ARMATURE').object = rig; only(bean); s = bean.modifiers.new('Solid', 'SOLIDIFY'); s.thickness = 0.009; s.offset = 1; bpy.ops.object.modifier_move_to_index(modifier='Solid', index=0); bpy.ops.object.modifier_apply(modifier='Solid')
    for p in me.polygons: p.use_smooth = True
    dress(bean, mat('beanie', None, .95))

# stood on the ground at the origin, and scaled until the hips are where the skater's are
HIP = float(os.environ.get('HIP', '0') or 0); bpy.context.view_layer.update(); high = lambda: max((o.matrix_world @ v.co).z for o in D.objects if o.type == 'MESH' for v in o.data.vertices); low = lambda: min((o.matrix_world @ v.co).z for o in D.objects if o.type == 'MESH' for v in o.data.vertices)
rig.location.z -= low(); bpy.context.view_layer.update(); hip = (rig.matrix_world @ rig.data.bones['thigh_l'].head_local).z; tall = high()
if HIP: rig.scale = rig.scale * (HIP / hip); rig.location = rig.location * (HIP / hip); bpy.context.view_layer.update(); rig.location.z -= low(); bpy.context.view_layer.update()
moves = [Vector(d.vector) for d in body.data.attributes['gape'].data]; body.data.attributes.remove(body.data.attributes['gape']); body.shape_key_add(name='Basis', from_mix=False); key = body.shape_key_add(name='open', from_mix=False)
for i, v in enumerate(moves): key.data[i].co = body.data.vertices[i].co + v
print('MOUTH', WHO, 'opens', round(max(v.length for v in moves), 4), 'moving', sum(v.length > 1e-5 for v in moves), 'of', len(moves))
bpy.ops.object.select_all(action='DESELECT')
for o in D.objects:
    if o.type in ('MESH', 'ARMATURE'): o.select_set(True)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
print('PERSON', WHO, 'height', round(tall, 3), 'hip', round(hip, 4), 'size', round(hip / HIP, 3) if HIP else '-', 'tris', {o.name.split('.')[-1]: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in D.objects if o.type == 'MESH'})
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_image_format='AUTO', export_animations=False, export_skins=True, export_morph=True, export_morph_normal=False, export_try_sparse_sk=True, export_tangents=False, export_yup=True, export_apply=False, export_materials='EXPORT', export_cameras=False, export_lights=False)
