# The people on the pavement: ten of them, each with a body, a face, hair and clothes of their own (src/race/crowd.js walks them about).
# Run inside Blender with the MPFB add-on, once a person: blender -b --python crowd.py -- <assets folder> <out folder> <who>
# Everything somebody wears is joined into one mesh of a few thousand triangles with one picture, so that dozens can be drawn at once. The picture is
# four squares side by side (clothes, skin, hair, and shoes with the hat): this moves each part's place in it, and crowd-atlas.mjs puts it together.
import bpy, json, os, sys
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
data, OUT, WHO = sys.argv[sys.argv.index('--') + 1:][:3]
A, C, S = 'african', 'caucasian', 'asian'
P = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'crowd.json')))[WHO]; D = bpy.data
bpy.ops.wm.read_factory_settings(use_empty=True)
macro = TargetService.get_default_macro_info_dict(); macro.update({'gender': P['g'], 'age': P['age'], 'muscle': P.get('muscle', .5), 'weight': P.get('weight', .5), 'proportions': .55, 'height': P['h']}); r = P['race']; macro['race'] = {k: (0.9 if k == r else 0.05) for k in (A, C, S)}
body = HumanService.create_human(mask_helpers=True, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
TargetService.bake_targets(body); rig = HumanService.add_builtin_rig(body, 'game_engine', import_weights=True)
def wear(rel, kind='Clothes'): return HumanService.add_mhclo_asset(os.path.join(data, f'{rel}/{os.path.basename(rel)}.mhclo'), body, asset_type=kind, subdiv_levels=0, material_type='GAMEENGINE')
parts = {'suit': wear('clothes/' + P['suit']), 'shoes': wear('clothes/' + P['shoes'])}
if P.get('hair'): parts['hair'] = wear('hair/' + P['hair'], 'Hair')
if P.get('hat'): parts['hat'] = wear('clothes/' + P['hat'])
parts['brows'] = wear('eyebrows/' + P.get('brow', 'eyebrow001')); parts['eyes'] = wear('eyes/low-poly', 'Eyes'); parts['skin'] = body
def only(o): bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
if body.data.shape_keys: TargetService.bake_targets(body)
for o in parts.values():
    only(o)
    for m in [m for m in o.modifiers if m.type in ('MASK', 'SUBSURF')]:
        try: bpy.ops.object.modifier_apply(modifier=m.name)
        except RuntimeError: o.modifiers.remove(m)
# how many triangles each part may keep, and its place in the picture: [left, up, width, height] of the whole
KEEP = {'suit': 1250, 'skin': 900, 'shoes': 220, 'hair': 700, 'hat': 160, 'brows': 40, 'eyes': 60}
SPOT = {'suit': (0, .5, .5, .5), 'skin': (.5, .5, .5, .5), 'hair': (0, 0, .5, .5), 'shoes': (.5, 0, .25, .25), 'hat': (.75, 0, .25, .25), 'brows': (.5, .25, .25, .25), 'eyes': (.75, .25, .25, .25)}
one = D.materials.new('person'); one.use_nodes = True
for name, o in parts.items():
    only(o); tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if tris > KEEP[name]:
        m = o.modifiers.new('Fewer', 'DECIMATE'); m.ratio = KEEP[name] / tris; m.use_collapse_triangulate = True; bpy.ops.object.modifier_move_to_index(modifier='Fewer', index=0); bpy.ops.object.modifier_apply(modifier='Fewer')
    x, y, w, h = SPOT[name]; layer = o.data.uv_layers.active
    for l in layer.data: u, v = l.uv; l.uv = (x + (.004 + .992 * min(1, max(0, u % 1 if (u < 0 or u > 1) else u))) * w, y + (.004 + .992 * min(1, max(0, v % 1 if (v < 0 or v > 1) else v))) * h)
    layer.name = 'UVMap'; o.data.materials.clear(); o.data.materials.append(one)
    for p in o.data.polygons: p.material_index = 0; p.use_smooth = True
bpy.ops.object.select_all(action='DESELECT')
for o in parts.values(): o.select_set(True)
bpy.context.view_layer.objects.active = body; bpy.ops.object.join()
rig.location.z -= min((body.matrix_world @ v.co).z for v in body.data.vertices); bpy.context.view_layer.update()
HIP = 0.978; hip = (rig.matrix_world @ rig.data.bones['thigh_l'].head_local).z; tall = max((body.matrix_world @ v.co).z for v in body.data.vertices)
rig.scale = rig.scale * (HIP / hip); rig.location = rig.location * (HIP / hip); bpy.context.view_layer.update(); rig.location.z -= min((body.matrix_world @ v.co).z for v in body.data.vertices)
bpy.ops.object.select_all(action='SELECT'); bpy.context.view_layer.objects.active = rig; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f'{WHO}-raw.glb'), export_format='GLB', use_selection=True, export_image_format='NONE', export_animations=False, export_skins=True, export_morph=False, export_tangents=False, export_yup=True)
print('PERSON', WHO, 'height', round(tall, 3), 'size', round(hip / HIP, 3), 'tris', sum(len(p.vertices) - 2 for p in body.data.polygons), 'verts', len(body.data.vertices), 'bones', len(rig.data.bones))
