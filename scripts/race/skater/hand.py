# The driver's right hand and forearm, with a joint in every finger: bare, and in a glove (src/race/hands.js mirrors it for the left).
# Run inside Blender with the MPFB add-on: blender -b --python hand.py -- <out folder>
import bpy, bmesh, sys, os, json
from mathutils import Vector
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
OUT = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
macro = TargetService.get_default_macro_info_dict(); macro.update({'gender': 0.92, 'age': .5, 'muscle': .66, 'weight': .40, 'proportions': .6, 'height': .58})
body = HumanService.create_human(mask_helpers=True, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
TargetService.bake_targets(body); rig = HumanService.add_builtin_rig(body, 'game_engine', import_weights=True)
if body.data.shape_keys: TargetService.bake_targets(body)
for m in list(body.modifiers): body.modifiers.remove(m)
PART = ('lowerarm', 'hand', 'thumb', 'index', 'middle', 'ring', 'pinky'); mine = lambda n: n.endswith('_r') and any(n.startswith(k) for k in PART)
gi = {g.index: g.name for g in body.vertex_groups}; nails = {g.index for g in body.vertex_groups if g.name == 'fingernails'}
keep = {v.index for v in body.data.vertices if sum(g.weight for g in v.groups if mine(gi[g.group])) > 0.55}
nail = {v.index for v in body.data.vertices if any(g.group in nails for g in v.groups)}
at = body.data.attributes.new('nail', 'FLOAT', 'POINT'); at.data.foreach_set('value', [1.0 if i in nail else 0.0 for i in range(len(body.data.vertices))])
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in keep], context='VERTS')
# only the piece the hand is on (helper bits are left behind)
bm.verts.ensure_lookup_table(); seen, parts = set(), []
for v in bm.verts:
    if v in seen: continue
    st, comp = [v], []; seen.add(v)
    while st:
        a = st.pop(); comp.append(a)
        for e in a.link_edges:
            b = e.other_vert(a)
            if b not in seen: seen.add(b); st.append(b)
    parts.append(comp)
parts.sort(key=len, reverse=True); print('PARTS', [len(p) for p in parts][:8]); bmesh.ops.delete(bm, geom=[v for p in parts[1:] for v in p], context='VERTS')
bm.to_mesh(body.data); bm.free(); body.name = 'bare'
for g in [g for g in body.vertex_groups if not mine(g.name)]: body.vertex_groups.remove(g)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
for b in [b for b in rig.data.edit_bones if not mine(b.name)]: rig.data.edit_bones.remove(b)
bpy.ops.object.mode_set(mode='OBJECT')
uvl = body.data.uv_layers.active.data; isl, face = {}, {}
bm = bmesh.new(); bm.from_mesh(body.data); L = bm.loops.layers.uv.active; bm.faces.ensure_lookup_table(); done = set(); I = []
for f in bm.faces:
    if f in done: continue
    st, comp = [f], []; done.add(f)
    while st:
        a = st.pop(); comp.append(a)
        for l in a.loops:
            for g in l.edge.link_faces:
                if g in done: continue
                m = next(q for q in g.loops if q.edge == l.edge)
                if (l[L].uv - m.link_loop_next[L].uv).length < 1e-4 and (l.link_loop_next[L].uv - m[L].uv).length < 1e-4: done.add(g); st.append(g)
    U = [l[L].uv for a in comp for l in a.loops]; I.append([len(comp), *[round(c, 3) for c in (min(u.x for u in U), max(u.x for u in U), min(u.y for u in U), max(u.y for u in U))]])
bm.free(); print('ISLANDS', sorted(I, reverse=True)[:12])
for o in (body,): 
    for f in o.data.polygons: f.use_smooth = True
print('FACES', len(body.data.polygons), 'VERTS', len(body.data.vertices), 'NAIL', len(nail))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'hand1.blend')); sys.stdout.flush(); os._exit(0)
