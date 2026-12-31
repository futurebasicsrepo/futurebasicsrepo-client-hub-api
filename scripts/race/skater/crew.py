# The crew: eight people, each with a body, a face, skin and hair of their own, in the skater's clothes (src/race/story.js says who they are).
# Run inside Blender with the MPFB add-on, once a person: blender -b --python crew.py -- <assets folder> <textures folder> <who> <out.glb>
# The clothes keep the skater's own layout, so the game dyes them the same way and lends them the same pictures (src/race/player.js): what is
# packed here is the shape, the skin, the brows and the hair. Everybody is scaled until their hips are as high as the skater's, as the moves are
# worked out for that; the game then gives them back their real height.
import bpy, bmesh, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import head
from mathutils import Vector
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

data, TEX, WHO, OUT = sys.argv[sys.argv.index('--') + 1:][:4]
A, C, S = 'african', 'caucasian', 'asian'
# gender 0 a woman to 1 a man; age .5 is 25, .75 about 57; the mix of features; hair, or a beanie; brows; mood: the face at rest (head.py); beard: how much,
# and how grey; suit, shoes, apron: the two behind the bars, who come in clothes of their own
PEOPLE = {
    'nia':   dict(g=0.0, age=.50, muscle=.52, weight=.42, prop=.62, h=.50, mix={A: .85, C: .10, S: .05}, skin='young_african_female', hair='afro01', brow='eyebrow010', mood={'smile': .22, 'up': .12}),
    'tasha': dict(g=0.05, age=.56, muscle=.72, weight=.46, prop=.70, h=.66, mix={A: .95, C: .05, S: .0}, skin='young_african_female', hair='braid01', brow='eyebrow012', mood={'smile': .16, 'down': .08}),
    'june':  dict(g=0.0, age=.50, muscle=.46, weight=.36, prop=.60, h=.42, mix={A: .0, C: .10, S: .90}, skin='young_asian_female', hair='bob01', brow='eyebrow010', mood={'smile': .24, 'up': .15}),
    'mari':  dict(g=0.08, age=.55, muscle=.62, weight=.48, prop=.60, h=.48, mix={A: .20, C: .60, S: .20}, skin='young_caucasian_female', hair='ponytail01', brow='eyebrow012', mood={'smile': .26}),
    'dre':   dict(g=1.0, age=.47, muscle=.60, weight=.38, prop=.62, h=.55, mix={A: .95, C: .05, S: .0}, skin='young_african_male', hair=None, brow='eyebrow001', mood={'smile': .20, 'up': .10}, beard=(.30, 0)),
    'theo':  dict(g=1.0, age=.62, muscle=.66, weight=.50, prop=.66, h=.70, mix={A: .60, C: .35, S: .05}, skin='middleage_african_male', hair='short04', brow='eyebrow012', mood={'smile': .16, 'down': .10}, beard=(.62, .25)),
    'sal':   dict(g=1.0, age=.76, muscle=.52, weight=.78, prop=.40, h=.45, mix={A: .0, C: 1.0, S: .0}, skin='middleage_caucasian_male', hair='short04', pic='grey', brow='eyebrow012', mood={'smile': .22, 'up': .10}, beard=(.42, .85)),
    'wes':   dict(g=1.0, age=.54, muscle=.48, weight=.40, prop=.55, h=.66, mix={A: .10, C: .45, S: .45}, skin='young_asian_male', hair='short02', brow='eyebrow001', mood={'smile': .24, 'up': .06}, beard=(.22, 0)),
    'lou':   dict(g=1.0, age=.80, muscle=.58, weight=.72, prop=.45, h=.56, mix={A: .0, C: 1.0, S: .0}, skin='middleage_caucasian_male', hair='short04', pic='grey', brow='eyebrow012', suit='male_casualsuit01', shoes='shoes04', apron=(.20, .135, .085), mood={'smile': .30, 'up': .12}, beard=(.85, .9), tone=.92),
    'rosa':  dict(g=0.0, age=.56, muscle=.46, weight=.50, prop=.55, h=.46, mix={A: .20, C: .45, S: .35}, skin='young_caucasian_female2', hair='ponytail01', brow='eyebrow010', lips=(.58, .24, .22, .75), suit='female_casualsuit01', shoes='shoes04', apron=(.060, .085, .080), mood={'smile': .38, 'up': .22}, tone=.80),
}
P = PEOPLE[WHO]; D = bpy.data
bpy.ops.wm.read_factory_settings(use_empty=True)
macro = TargetService.get_default_macro_info_dict()
macro.update({'gender': P['g'], 'age': P['age'], 'muscle': P['muscle'], 'weight': P['weight'], 'proportions': P['prop'], 'height': P['h']}); macro['race'] = {k: P['mix'][k] for k in (S, C, A)}
body = HumanService.create_human(mask_helpers=True, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
TargetService.bake_targets(body); rig = HumanService.add_builtin_rig(body, 'game_engine', import_weights=True)
def wear(rel, kind='Clothes'): return HumanService.add_mhclo_asset(os.path.join(data, rel), body, asset_type=kind, subdiv_levels=0, material_type='GAMEENGINE' if kind != 'Eyes' else 'MAKESKIN')
SUIT, SHOES = P.get('suit', 'male_casualsuit06'), P.get('shoes', 'shoes05'); suit = wear(f'clothes/{SUIT}/{SUIT}.mhclo'); shoes = wear(f'clothes/{SHOES}/{SHOES}.mhclo'); lashes = wear('eyelashes/eyelashes01/eyelashes01.mhclo', 'Eyelashes'); teeth = wear('teeth/teeth_base/teeth_base.mhclo', 'Teeth'); eyes = wear('eyes/low-poly/low-poly.mhclo', 'Eyes'); brows = wear(f"eyebrows/{P['brow']}/{P['brow']}.mhclo", 'Eyebrows')
hair = wear(f"hair/{P['hair']}/{P['hair']}.mhclo", 'Hair') if P['hair'] else None
def only(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
if body.data.shape_keys: TargetService.bake_targets(body)
def fewer(o, most):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n > most: only(o); m = o.modifiers.new('Fewer', 'DECIMATE'); m.ratio = most / n; bpy.ops.object.modifier_move_to_index(modifier='Fewer', index=0); bpy.ops.object.modifier_apply(modifier='Fewer')
fewer(suit, 8000)
head.learn(body, P['mix']); head.neutral(body, P.get('mood', {}))   # what a face can do, and how this one is at rest
only(body)
for m in [m for m in body.modifiers if m.type == 'MASK']: bpy.ops.object.modifier_apply(modifier=m.name)
head.follow(lashes, body); head.follow(teeth, body, lower=True); fewer(teeth, 2600)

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
file = lambda d, ok: os.path.join(data, d, next(f for f in sorted(os.listdir(os.path.join(data, d))) if ok(f)))
dress(body, mat('skin', f'skin-{WHO}.jpg', .55)); dress(eyes, mat('eyes', None, .25)); dress(lashes, mat('lashes', file('eyelashes/eyelashes01', lambda f: f.endswith('.png')), .8, True)); dress(teeth, mat('teeth', file('teeth/teeth_base', lambda f: f.endswith('.png')), .3))
if 'suit' in P: dress(suit, mat('shirt', f'suit-{WHO}.jpg', .9)); dress(shoes, mat('boots', f'boots-{WHO}.jpg', .6))
else: dress(suit, mat('outfit', None, .9)); dress(shoes, mat('shoes', None, .7))
# the front of the face: a picture of its own, with the brows on it
head.split(body); wig = hair; face = head.bake(body, file('skins/' + P['skin'], lambda f: 'diffuse' in f), os.path.join(TEX, f'face-{WHO}.png'), brows=brows, brow_pic=file('eyebrows/' + P['brow'], lambda f: f.endswith('.png') and 'thumb' not in f), hair=wig, hair_pic=wig and os.path.join(TEX, f"{P.get('pic') or P['hair']}.png"), lashes=lashes, beard=P.get('beard'), lips=P.get('lips'), tone=P.get('tone', 1.0)); body.data.materials.append(mat('face', face, .5)); D.objects.remove(brows)
if 'apron' in P:                                                                       # canvas, from the chest to the knee: the front of the clothes, stood a little off them
    mw = suit.matrix_world; bm = bmesh.new(); bm.from_mesh(suit.data); nb = bmesh.new(); vm = {}; pel = (rig.matrix_world @ rig.data.bones['pelvis'].head_local).z; top = (rig.matrix_world @ rig.data.bones['spine_03'].head_local).z + .075; foot = pel - .40; arms = {g.index for g in suit.vertex_groups if any(k in g.name for k in ('arm', 'hand'))}; arm = {v.index for v in suit.data.vertices if sum(g.weight for g in v.groups if g.group in arms) > .12}
    waist = (rig.matrix_world @ rig.data.bones['pelvis'].head_local); cloth = lambda f: (lambda c: foot - .05 < c.z < top + .05 and abs(c.x) < .24 and c.y < waist.y + .05 and not any(v.index in arm for v in f.verts))(mw @ f.calc_center_median())
    keep = [f for f in bm.faces if cloth(f)]; src = {}
    for v in {v for f in keep for v in f.verts}: w = mw @ v.co; vm[v] = nb.verts.new(w + (mw.to_3x3() @ v.normal).normalized() * .009 + Vector((0, -.004, 0))); src[len(src)] = v.index
    for f in keep: nb.faces.new([vm[v] for v in f.verts])
    for _ in range(6): bmesh.ops.smooth_vert(nb, verts=[v for v in nb.verts if not v.is_boundary], factor=.5, use_axis_x=False, use_axis_y=True, use_axis_z=False)
    # cut to its pattern: straight at the hem and the sides, the bib narrowing to the chest. (what each point is held by is looked up again, below, as the cuts make new ones)
    for at, no in [((0, 0, top), (0, 0, 1)), ((0, 0, foot), (0, 0, -1)), ((.185, 0, 0), (1, 0, 0)), ((-.185, 0, 0), (-1, 0, 0)), ((.185, 0, pel + .12), (1, 0, .52)), ((-.185, 0, pel + .12), (-1, 0, .52)), ((0, waist.y + .02, 0), (0, 1, 0))]: bmesh.ops.bisect_plane(nb, geom=nb.verts[:] + nb.edges[:] + nb.faces[:], plane_co=at, plane_no=Vector(no).normalized(), clear_outer=True)
    uv = nb.loops.layers.uv.new('UVMap')
    for f in nb.faces:
        for l in f.loops: w = l.vert.co; l[uv].uv = (w.x / .5 + .5, (w.z - foot) / (top - foot))
    me = D.meshes.new('apron'); nb.to_mesh(me); nb.free(); bm.free(); apron = D.objects.new('Human.apron', me); bpy.context.scene.collection.objects.link(apron); apron.parent = rig; apron.matrix_parent_inverse = rig.matrix_world.inverted()
    kd = head.KDTree(len(suit.data.vertices)); [kd.insert(mw @ v.co, v.index) for v in suit.data.vertices]; kd.balance(); names = {g.index: g.name for g in suit.vertex_groups if g.index not in arms}; [apron.vertex_groups.new(name=n) for n in names.values()]
    for v in me.vertices:
        for q in suit.data.vertices[kd.find(v.co)[1]].groups:
            if q.group in names and q.weight > 0: apron.vertex_groups[names[q.group]].add([v.index], q.weight, 'REPLACE')
    apron.modifiers.new('Armature', 'ARMATURE').object = rig; only(apron); fewer(apron, 1400); so = apron.modifiers.new('Solid', 'SOLIDIFY'); so.thickness = .004; so.offset = 1; bpy.ops.object.modifier_move_to_index(modifier='Solid', index=0); bpy.ops.object.modifier_apply(modifier='Solid')
    for p in me.polygons: p.use_smooth = True
    m = mat('apron', f'apron-{WHO}.jpg', .95); dress(apron, m); print('APRON', len(me.polygons))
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
if P['g'] > .5: D.objects.remove(lashes); lashes = None                                   # a man's are only the line of them, on his face's picture
head.keys([o for o in (body, lashes, teeth) if o])
bpy.ops.object.select_all(action='DESELECT')
for o in D.objects:
    if o.type in ('MESH', 'ARMATURE'): o.select_set(True)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
print('PERSON', WHO, 'height', round(tall, 3), 'hip', round(hip, 4), 'size', round(hip / HIP, 3) if HIP else '-', 'tris', {o.name.split('.')[-1]: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in D.objects if o.type == 'MESH'})
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_image_format='AUTO', export_animations=False, export_skins=True, export_morph=True, export_morph_normal=True, export_try_sparse_sk=True, export_tangents=False, export_yup=True, export_apply=False, export_materials='EXPORT', export_cameras=False, export_lights=False)
