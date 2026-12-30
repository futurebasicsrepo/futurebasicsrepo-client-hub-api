# Second step: one picture layout for hand and forearm, the glove and the sleeve grown from the skin, their relief worked out from where each point
# of the picture lies on the hand, and everything out as one file with one skeleton.
import bpy, bmesh, sys, os, math, numpy as np
from mathutils import Vector
A = sys.argv[sys.argv.index('--') + 1:]; DIR, SKIN = A[0], A[1]; N = 1024
bpy.ops.wm.open_mainfile(filepath=os.path.join(DIR, 'hand1.blend')); body = bpy.data.objects['bare']; rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); D = bpy.data
B = {b.name: (np.array(b.head_local), np.array(b.tail_local)) for b in rig.data.bones}; hand, wrist = B['hand_r'][0], B['lowerarm_r'][0]
# ---- the picture's layout: the hand fills it, the forearm sits in the empty corner
U0, V0, SQ = .355, .006, .205; FA = (.007, .114, .765, .874); FT = (.52, .985, .668, .992); uv = body.data.uv_layers.active.data
raw = np.zeros(len(uv) * 2); uv.foreach_get('uv', raw); raw = raw.reshape(-1, 2); arm = raw[:, 1] > .5
new = np.where(arm[:, None], np.stack([FT[0] + (raw[:, 0] - FA[0]) / (FA[1] - FA[0]) * (FT[1] - FT[0]), FT[2] + (raw[:, 1] - FA[2]) / (FA[3] - FA[2]) * (FT[3] - FT[2])], 1), np.stack([(raw[:, 0] - U0) / SQ, (raw[:, 1] - V0) / SQ], 1)); uv.foreach_set('uv', new.reshape(-1))
me = body.data; nv = len(me.vertices); P = np.zeros(nv * 3); me.vertices.foreach_get('co', P); P = P.reshape(-1, 3); NO = np.array([v.normal[:] for v in me.vertices]); nail = np.zeros(nv); me.attributes['nail'].data.foreach_get('value', nail)
axis = (wrist - hand) / np.linalg.norm(wrist - hand); down = (P - hand) @ axis                                  # how far up the arm from the wrist
flat = np.cross(B['index_01_r'][0] - B['pinky_01_r'][0], B['middle_01_r'][0] - hand); flat /= np.linalg.norm(flat)
FIN = ['thumb', 'index', 'middle', 'ring', 'pinky']; gi = {g.index: g.name for g in body.vertex_groups}; W = np.zeros((nv, 5)); BN = np.zeros((nv, 5, 3))
for v in me.vertices:
    for g in v.groups:
        n = gi[g.group]
        for k, f in enumerate(FIN):
            if n.startswith(f): W[v.index, k] += g.weight; BN[v.index, k, int(n[len(f) + 2]) - 1] += g.weight
# which way is the back of the hand: the side the nails are on
if (NO[nail > .5].mean(0) @ flat) < 0: flat = -flat
print('BACK', flat.round(2), 'NAILS', int((nail > .5).sum()))
# ---- every point of the picture: where it lies on the hand
me.calc_loop_triangles(); T = np.array([t.vertices[:] for t in me.loop_triangles]); TL = np.array([t.loops[:] for t in me.loop_triangles]); UV = new
pos = np.zeros((N, N, 3)); nor = np.zeros((N, N, 3)); fw = np.zeros((N, N, 5)); nl = np.zeros((N, N)); hit = np.zeros((N, N), bool)
for t, l in zip(T, TL):
    a = np.stack([UV[l][:, 0] * N - .5, (1 - UV[l][:, 1]) * N - .5], 1); x0, y0 = np.floor(a.min(0)).astype(int); x1, y1 = np.ceil(a.max(0)).astype(int); x0, y0 = max(0, x0), max(0, y0); x1, y1 = min(N - 1, x1), min(N - 1, y1)
    if x1 < x0 or y1 < y0: continue
    X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); d = (a[1, 1] - a[2, 1]) * (a[0, 0] - a[2, 0]) + (a[2, 0] - a[1, 0]) * (a[0, 1] - a[2, 1])
    if abs(d) < 1e-9: continue
    w0 = ((a[1, 1] - a[2, 1]) * (X - a[2, 0]) + (a[2, 0] - a[1, 0]) * (Y - a[2, 1])) / d; w1 = ((a[2, 1] - a[0, 1]) * (X - a[2, 0]) + (a[0, 0] - a[2, 0]) * (Y - a[2, 1])) / d; w2 = 1 - w0 - w1; m = (w0 > -.02) & (w1 > -.02) & (w2 > -.02)
    if not m.any(): continue
    w = np.stack([w0[m], w1[m], w2[m]], 1); yy, xx = Y[m], X[m]; pos[yy, xx] = w @ P[t]; nor[yy, xx] = w @ NO[t]; fw[yy, xx] = w @ W[t]; nl[yy, xx] = w @ nail[t]; hit[yy, xx] = True
def spread(a, h, n=14):                                                                                          # the edges run on a little, so that no seam shows when it is made small
    a, h = a.copy(), h.copy()
    for _ in range(n):
        s = np.zeros_like(a); c = np.zeros(h.shape)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            q = np.roll(h, (dy, dx), (0, 1)); s += np.roll(a, (dy, dx), (0, 1)) * (q if a.ndim == 2 else q[..., None]); c += q
        g = (~h) & (c > 0); a[g] = s[g] / (c[g] if a.ndim == 2 else c[g][:, None]); h |= g
    return a
up = (pos - hand) @ axis; h = np.zeros((N, N)); panel = np.zeros((N, N)); shade = np.ones((N, N)); smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
rng = np.random.default_rng(4)
def noise(n):
    g = rng.random((n + 1, n + 1)); g[-1] = g[0]; g[:, -1] = g[:, 0]; x = np.linspace(0, n, N, endpoint=False); i = x.astype(int); f = x - i; f = f * f * (3 - 2 * f); a = g[i][:, i] * (1 - f) + g[i][:, i + 1] * f; b = g[i + 1][:, i] * (1 - f) + g[i + 1][:, i + 1] * f; return a * (1 - f[:, None]) + b * f[:, None]
seam = np.full((N, N), 1.0); stitch = np.zeros((N, N)); ribs = np.zeros((N, N)); finger = fw.max(2) > .5; which = fw.argmax(2); LEN = []
for k, f in enumerate(FIN):
    J = [B[f'{f}_01_r'][0], B[f'{f}_02_r'][0], B[f'{f}_03_r'][0], B[f'{f}_03_r'][1]]; m = hit & (which == k) & (fw[..., k] > .35); p = pos[m]; best = np.full(len(p), 1e9); along = np.zeros(len(p)); th = np.zeros(len(p)); rad = np.zeros(len(p)); L0 = 0; tips = []
    for i in range(3):
        a, b = J[i], J[i + 1]; L = np.linalg.norm(b - a); ax = (b - a) / L; s = (p - a) @ ax; s2 = np.clip(s, -9 if i == 0 else 0, 9 if i == 2 else L); q = p - a - s2[:, None] * ax; r = np.linalg.norm(q, axis=1)
        back = flat if f != 'thumb' else np.array(NO[(nail > .5) & (W[:, 0] > .5)].mean(0)); bk = back - ax * (back @ ax); bk /= np.linalg.norm(bk); sd = np.cross(ax, bk); g = r < best; best[g] = r[g]; along[g] = (L0 + s)[g]; th[g] = np.arctan2(q @ sd, q @ bk)[g]; rad[g] = r[g]; L0 += L; tips.append(L0)
    LEN.append([round(x * 1000) for x in tips]); d = np.minimum(np.abs(th - 1.62), np.abs(th + 1.62)) * rad; end = np.abs(along - (tips[2] - .004)); sm = seam[m]; seam[m] = np.minimum(sm, d); st = stitch[m]; stitch[m] = np.where(d < .0030, along, st)
    top = np.cos(th); knuck = smooth(.30, .55, top) * np.maximum(smooth(-.010, -.006, along - tips[0]) * (1 - smooth(.008, .012, along - tips[0])), .75 * smooth(-.008, -.005, along - tips[1]) * (1 - smooth(.006, .009, along - tips[1]))); rr = ribs[m]; ribs[m] = np.maximum(rr, knuck * (.55 + .45 * np.cos(along * 2 * math.pi / .0042)))
    pn = panel[m]; panel[m] = np.maximum(pn, smooth(.10, .16, top) * (1 - smooth(tips[1] - .004, tips[1] - .002, along)))
print('LENGTHS mm', LEN)
# the back of the hand: a second colour as far as the strap, with a padded shape across the knuckles; the palm in suede with a grip print
nb = nor @ flat; palmy = ~finger & hit; onback = smooth(-.02, .06, nb) * (up < .012); panel = np.where(palmy, onback, panel); edge = np.abs(nb) * .020; seam = np.where(palmy & (up < .01), np.minimum(seam, edge + .0004), seam)
kn = np.full((N, N), 9.0); kc = [B[f'{f}_01_r'][0] for f in FIN[1:]]
for a, b in zip(kc, kc[1:]):
    ab = b - a; s = np.clip(((pos - a) @ ab) / (ab @ ab), 0, 1); q = pos - a - s[..., None] * ab; q = q - (q @ flat)[..., None] * flat; kn = np.minimum(kn, np.linalg.norm(q, axis=2))
pad = (1 - smooth(.0085, .0105, kn)) * smooth(.35, .6, nb); u1 = B['index_01_r'][0] - B['pinky_01_r'][0]; u1 /= np.linalg.norm(u1); across = (pos - hand) @ u1; padr = pad * (.72 + .28 * np.cos(across * 2 * math.pi / .0058))
band = smooth(-.012, -.0105, up) * (1 - smooth(.016, .0175, up))
grain = noise(170) * .55 + noise(330) * .45; cloth = noise(90) * .5 + grain * .5; groove = np.exp(-(seam / .00065) ** 2); welt = np.exp(-((seam - .0017) / .0008) ** 2); th2 = np.where(finger, stitch, across + up); dash = np.exp(-((seam - .0019) / .00042) ** 2) * (np.mod(th2, .0032) < .0021)
grip = np.zeros((N, N)); c1 = (pos - hand) @ u1; c2 = up; gx, gy = np.mod(c1 / .0044, 1) - .5, np.mod(c2 / .0044, 1) - .5; grip = (1 - smooth(.20, .30, np.sqrt(gx * gx + gy * gy))) * smooth(.15, .4, -nb) * (up < -.012)
h = grain * .10 + welt * .30 - groove * .95 + dash * .55 + ribs * .95 * hit + padr * 1.5 + grip * .30 + band * (.9 + .10 * np.cos(up * 2 * math.pi / .0011)); shade = 1 - .42 * groove - .10 * (1 - grain) - .16 * (1 - ribs) * (ribs > .02) - .20 * np.exp(-((kn - .0095) / .0009) ** 2) * smooth(.35, .6, nb); two = np.clip(panel, 0, 1) * (1 - band); third = np.clip(np.maximum(np.maximum(ribs > .12, pad > .5) * 1.0, band), 0, 1)
def normal(h, k): gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k; n = np.stack([-gx, gy, np.ones_like(h)], 2); return n / np.linalg.norm(n, axis=2, keepdims=True) * .5 + .5
def save(name, a, h=hit):
    a = spread(a, h) if h is not None else a; q = np.ones((N, N, 4), np.float32); q[..., :a.shape[2]] = a; im = D.images.new(name, N, N, alpha=False); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(q[::-1].ravel().astype(np.float32)); im.filepath_raw = os.path.join(DIR, name + '.png'); im.file_format = 'PNG'; im.save()
save('glove', np.stack([shade, two, third], 2)); save('glove-n', normal(spread(h, hit, 14), 1.5), None)
# ---- the skin: the picture's own colour, with pores and creases from its fine detail and knuckle folds of our own
im = D.images.load(SKIN); im.colorspace_settings.name = 'Non-Color'; w0, h0 = im.size; s = np.zeros(w0 * h0 * 4, np.float32); im.pixels.foreach_get(s); s = s.reshape(h0, w0, 4)[::-1, :, :3]
def look(u, v): x = np.clip(u * w0 - .5, 0, w0 - 1.01); y = np.clip((1 - v) * h0 - .5, 0, h0 - 1.01); i, j = x.astype(int), y.astype(int); fx, fy = (x - i)[..., None], (y - j)[..., None]; return (s[j, i] * (1 - fx) + s[j, i + 1] * fx) * (1 - fy) + (s[j + 1, i] * (1 - fx) + s[j + 1, i + 1] * fx) * fy
X, Y = np.meshgrid((np.arange(N) + .5) / N, 1 - (np.arange(N) + .5) / N); fa = (X > .5) & (Y > .655); uo = np.where(fa, FA[0] + (X - FT[0]) / (FT[1] - FT[0]) * (FA[1] - FA[0]), U0 + X * SQ); vo = np.where(fa, FA[2] + (Y - FT[2]) / (FT[3] - FT[2]) * (FA[3] - FA[2]), V0 + Y * SQ); col = look(uo, vo)
def blur(a, r):
    for ax in (0, 1):
        c = np.cumsum(np.concatenate([np.take(a, range(-r - 1, 0), ax), a, np.take(a, range(0, r), ax)], ax), ax); a = (np.take(c, range(2 * r + 1, 2 * r + 1 + N), ax) - np.take(c, range(0, N), ax)) / (2 * r + 1)
    return a
lum = col.mean(2); fine = lum - blur(blur(lum, 9), 9); fold = np.zeros((N, N))
for k, f in enumerate(FIN[0:]):
    J = [B[f'{f}_01_r'][0], B[f'{f}_02_r'][0], B[f'{f}_03_r'][0], B[f'{f}_03_r'][1]]; m = hit & (fw[..., k] > .4)
    for i, amp in ((1, 1.0), (2, .8)):
        ax = J[i + 1] - J[i - 1]; ax /= np.linalg.norm(ax); bk = flat - ax * (flat @ ax); bk /= np.linalg.norm(bk); q = pos - J[i]; s1 = q @ ax; t = smooth(.1, .5, (nor @ bk)); side = q @ np.cross(ax, bk); wob = s1 + .00035 * np.sin(side * 520 + k * 2 + s1 * 900) - 9 * side * side * np.sign(s1 + 1e-9)
        for off, a in ((-.0042, .5), (-.0021, .9), (0, 1), (.0021, .9), (.0042, .5)): fold += m * t * amp * a * .8 * np.exp(-((wob - off) / .00045) ** 2) * np.exp(-(side / .0065) ** 2)
        fold += m * smooth(.2, .6, -(nor @ bk)) * amp * 1.1 * np.exp(-(s1 / .0006) ** 2)
tone = 1 - .17 * np.clip(fold, 0, 1); veins = 0; hh = fine * 7 - fold * .75 + noise(250) * .16 + noise(420) * .13; skin = np.clip(col * tone[..., None] * (1 + .06 * (noise(26) - .5))[..., None], 0, 1); nm = np.clip(nl, 0, 1)
skin = skin * (1 - nm[..., None] * .35) + np.array([.93, .74, .68]) * nm[..., None] * .35; hh = hh * (1 - nm); rough = .56 + .10 * noise(60) - .30 * nm + .10 * np.clip(fold, 0, 1)
save('skin', skin); save('skin-n', normal(spread(hh, hit, 14), 1.25), None); save('skin-r', np.stack([rough] * 3, 2))
# ---- the glove and the sleeve, grown from the skin
def grown(name, cut, out, relax=0, rim=.002):
    o = body.copy(); o.data = body.data.copy(); o.name = name; o.data.name = name; bpy.context.collection.objects.link(o); bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); idx = {v: v.index for v in bm.verts}
    if relax:
        for _ in range(relax): bmesh.ops.smooth_vert(bm, verts=bm.verts[:], factor=.45, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update(); mv = {v: v.normal.copy() * out(idx[v]) for v in bm.verts}
    for v, d in mv.items(): v.co += d
    at, keep = cut; bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=Vector(hand + axis * at), plane_no=Vector(axis), clear_inner=keep > 0, clear_outer=keep < 0)   # a clean cut across the arm
    for mult in (0, 1):                                                                                          # a rolled edge, so that it has a thickness
        E = [e for e in bm.edges if e.is_boundary]; r = bmesh.ops.extrude_edge_only(bm, edges=E); bm.normal_update(); vs = [g for g in r['geom'] if isinstance(g, bmesh.types.BMVert)]; mid = {}
        for v in vs: c = Vector(hand + axis * ((np.array(v.co) - hand) @ axis)); d = (c - v.co).normalized(); v.co += d * (rim if mult == 0 else rim * 2.2) + Vector(axis * (0 if mult == 0 else (.006 if name == 'glove' and (np.array(v.co) - hand) @ axis > 0 else 0)))
    if name == 'sleeve':                                                                                         # past the elbow, out of sight, so that it is never seen to end
        far = max((np.array(v.co) - hand) @ axis for v in bm.verts); 
        for v in bm.verts:
            u = (np.array(v.co) - hand) @ axis
            if u > far - .03: v.co += Vector(axis * .20)
    bm.to_mesh(o.data); bm.free()
    for f in o.data.polygons: f.use_smooth = True
    return o
ANG = np.arctan2((P - hand) @ np.cross(axis, flat), (P - hand) @ flat); wr = lambda i: .0016 * math.sin(down[i] * 190 + 2.1 * math.sin(ANG[i] * 2 + down[i] * 30)) + .0011 * math.sin(down[i] * 330 + ANG[i] * 3)
glove = grown('glove', (.030, -1), lambda i: .0016 + (.0016 if down[i] > -.010 else 0) - (.0004 if nail[i] > .5 else 0), relax=3)
sleeve = grown('sleeve', (.016, 1), lambda i: .0040 + .0055 * min(1, max(0, (down[i] - .018) / .05)) + (wr(i) if down[i] > .034 else 0), relax=2, rim=.0022)
body.data.materials.clear()
for o, c in ((body, (.8, .6, .5, 1)), (glove, (.2, .2, .2, 1)), (sleeve, (.4, .4, .6, 1))):
    o.data.materials.clear(); m = D.materials.new(o.name); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = c; o.data.materials.append(m)
    if not any(x.type == 'ARMATURE' for x in o.modifiers): q = o.modifiers.new('rig', 'ARMATURE'); q.object = rig
    o.parent = rig
    for a in list(o.data.attributes):
        if a.name in ('nail', 'gape') or a.name.startswith('.'): 
            try: o.data.attributes.remove(a)
            except Exception: pass
    print(o.name, len(o.data.vertices), 'verts', sum(len(f.vertices) - 2 for f in o.data.polygons), 'triangles')
for o in list(D.objects):
    if o not in (body, glove, sleeve, rig): D.objects.remove(o)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(DIR, 'hand2.blend')); bpy.ops.export_scene.gltf(filepath=os.path.join(DIR, 'hand-raw.glb'), export_format='GLB', export_yup=False, export_animations=False, export_skins=True, export_materials='EXPORT', export_all_influences=False)
print('SAID', flat.round(4).tolist(), axis.round(4).tolist(), 'THUMB', np.array(NO[(nail > .5) & (W[:, 0] > .5)].mean(0)).round(4).tolist()); sys.stdout.flush(); os._exit(0)
