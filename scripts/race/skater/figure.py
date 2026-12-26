# The skater, stage 1: a body, its skeleton, skin and clothes from MakeHuman's free assets, saved as a .blend.
# Run inside Blender with the MPFB add-on (see README.md): blender -b --python figure.py -- <assets folder> <out.blend>
import bpy, os, sys
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService

data, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
print('USERDATA', data)
bpy.ops.wm.read_factory_settings(use_empty=True)

macro = TargetService.get_default_macro_info_dict()
macro.update({'gender': 1.0, 'age': 0.5, 'muscle': 0.62, 'weight': 0.42, 'proportions': 0.6, 'height': 0.55})
macro['race'] = {'asian': 0.2, 'caucasian': 0.5, 'african': 0.3}
base = HumanService.create_human(mask_helpers=True, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
print('BASE', base.name, len(base.data.vertices))

TargetService.bake_targets(base)   # the body's shape is fixed first, so the skeleton is fitted to this body where it stands
rig = HumanService.add_builtin_rig(base, 'game_engine', import_weights=True)
print('RIG', rig and rig.name, rig and len(rig.data.bones))

HumanService.set_character_skin(os.path.join(data, 'skins', 'young_caucasian_male', 'young_caucasian_male.mhmat'), base, skin_type='GAMEENGINE')

def wear(rel, kind='Clothes'):
    o = HumanService.add_mhclo_asset(os.path.join(data, rel), base, asset_type=kind, subdiv_levels=0, material_type='GAMEENGINE' if kind != 'Eyes' else 'MAKESKIN')
    print('WEAR', rel, o and o.name, o and len(o.data.vertices)); return o
wear('clothes/male_casualsuit06/male_casualsuit06.mhclo')
wear('clothes/shoes05/shoes05.mhclo')
wear('eyes/low-poly/low-poly.mhclo', 'Eyes')
wear('eyebrows/eyebrow001/eyebrow001.mhclo', 'Eyebrows')

for o in bpy.data.objects: print('OBJ', o.type, o.name, [m.type for m in o.modifiers] if o.type == 'MESH' else '', o.parent and o.parent.name)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
