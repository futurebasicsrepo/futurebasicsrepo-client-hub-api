# Faces that are alive (docs/race.md, "Faces"): shared by crew.py, crowd.py and dress.py, run inside Blender with the MPFB add-on.
#   learn(body, mix)            before anything is cut away: how each expression moves the skin, from MakeHuman's own shapes, kept beside it
#   neutral(body, {name: k})    the face at rest: MakeHuman's is a blank stare
#   split(body)                 the front of the face made a surface of its own, 'face', with a picture of its own: three times the detail of the rest
#   bake(...)                   that picture: the skin, with the brows drawn on it hair by hair, the line of the lashes and the edge of the hair
#   follow(o, body)             the lashes and teeth go with the lids and the jaw
#   keys(objects)               the expressions made into shapes the game can mix (src/race/face.js)
import bpy, gzip, os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from bl_ext.user_default.mpfb.services.locationservice import LocationService
SHAPES = {
    'open':  {'mouth-open': .36},
    'blink': {'eye-left-closure': 1, 'eye-right-closure': 1},
    'smile': {'mouth-corner-puller': .75, 'eye-left-slit': .45, 'eye-right-slit': .45, 'mouth-part-later': .12},
    'wide':  {'mouth-retraction': .8, 'mouth-part-later': .5},
    'round': {'mouth-pursing': .55, 'mouth-protusion': .35, 'mouth-open': .06},
    'up':    {'eyebrows-left-up': .9, 'eyebrows-right-up': .9, 'eyebrows-left-inner-up': .5, 'eyebrows-right-inner-up': .5, 'eyebrows-left-extern-up': .5, 'eyebrows-right-extern-up': .5, 'eye-left-opened-up': .5, 'eye-right-opened-up': .5},
    'down':  {'eyebrows-left-down': .9, 'eyebrows-right-down': .9, 'eye-left-slit': .4, 'eye-right-slit': .4},
}
BOX = (.715, .295, .285, .37)   # the front of the face in the skin's picture: left, bottom, width, height, bottom up as Blender counts

def learn(body, mix):
    units = LocationService.get_mpfb_data('targets'); cache = {}
    for name, parts in SHAPES.items():
        a = body.data.attributes.new('k_' + name, 'FLOAT_VECTOR', 'POINT'); out = np.zeros((len(body.data.vertices), 3), np.float32)
        for unit, k in parts.items():
            for kind, share in mix.items():
                if not share: continue
                if (kind, unit) not in cache:
                    rows = [r.split() for r in gzip.open(os.path.join(units, 'expression', 'units', kind, unit + '.target.gz'), 'rt')]; rows = [r for r in rows if len(r) == 4 and r[0].isdigit()]
                    cache[kind, unit] = (np.array([int(r[0]) for r in rows]), np.array([[float(r[1]), -float(r[3]), float(r[2])] for r in rows], np.float32) * .1)
                i, d = cache[kind, unit]; ok = i < len(out); out[i[ok]] += d[ok] * share * k
        a.data.foreach_set('vector', out.ravel())

def moves(o, name):
    d = np.zeros(len(o.data.vertices) * 3, np.float32); o.data.attributes['k_' + name].data.foreach_get('vector', d); return d.reshape(-1, 3)
def places(o):
    d = np.zeros(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', d); return d.reshape(-1, 3)
def neutral(o, mood):
    p = places(o)
    for name, k in mood.items(): p = p + moves(o, name) * k
    o.data.vertices.foreach_set('co', p.ravel()); o.data.update()

def inside(u, v): return BOX[0] <= u <= BOX[0] + BOX[2] and BOX[1] <= v <= BOX[1] + BOX[3]
def split(body, slot=1):
    uv = body.data.uv_layers.active.data
    for f in body.data.polygons:
        front = all(inside(*uv[l].uv) for l in f.loop_indices); f.material_index = slot if front else 0
        if front:
            for l in f.loop_indices: u, v = uv[l].uv; uv[l].uv = ((u - BOX[0]) / BOX[2], (v - BOX[1]) / BOX[3])

def pixels(path):
    im = bpy.data.images.load(path, check_existing=True); w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(h, w, 4)
def tree(o, m):
    o.data.calc_loop_triangles(); at = m @ o.matrix_world; vs = [at @ v.co for v in o.data.vertices]; ts = [tuple(t.vertices) for t in o.data.loop_triangles]; uv = o.data.uv_layers.active.data; return BVHTree.FromPolygons(vs, ts, epsilon=0), vs, ts, [[Vector(uv[l].uv) for l in t.loops] for t in o.data.loop_triangles]
def look(T, pic, p, d, far):
    where, n, i, dist = T[0].ray_cast(p, d, far)
    if i is None: return None
    a, b, c = (T[1][k] for k in T[2][i]); q = where - a; e, f = b - a, c - a; ee, ef, ff, qe, qf = e.dot(e), e.dot(f), f.dot(f), q.dot(e), q.dot(f); det = ee * ff - ef * ef
    if abs(det) < 1e-18: return None
    s, t = (ff * qe - ef * qf) / det, (ee * qf - ef * qe) / det; A, B, C = T[3][i]; u = A.x + (B.x - A.x) * s + (C.x - A.x) * t; v = A.y + (B.y - A.y) * s + (C.y - A.y) * t; h, w = pic.shape[:2]; return pic[int(v % 1 * h) % h, int(u % 1 * w) % w]
def blur(a, n):
    for _ in range(3):
        for ax in (0, 1): k = np.cumsum(np.concatenate([np.repeat(a.take([0], ax), n + 1, ax), a, np.repeat(a.take([-1], ax), n, ax)], ax), ax, dtype=np.float64); L = a.shape[ax]; a = ((k.take(range(2 * n + 1, 2 * n + 1 + L), ax) - k.take(range(0, L), ax)) / (2 * n + 1)).astype(np.float32)
    return a

# The face's picture. Every point of it is somewhere on the face: from there, straight out, is the brow (a card floating a hair's breadth off the skin), or
# the hair. Colours are as the files have them. unit: how long a metre is in the body's own measure
def bake(body, skin, out, size=1024, brows=None, brow_pic=None, hair=None, hair_pic=None, lashes=None, beard=None, lips=None, unit=1.0, slot=1, tone=1.0):
    src = pixels(skin)[..., :3]; H, W = src.shape[:2]; yy, xx = np.mgrid[0:size, 0:size]; fu = (BOX[0] + (xx + .5) / size * BOX[2]) * W - .5; fv = (BOX[1] + (yy + .5) / size * BOX[3]) * H - .5; x0 = np.clip(np.floor(fu).astype(int), 0, W - 2); y0 = np.clip(np.floor(fv).astype(int), 0, H - 2); a = (fu - x0)[..., None]; b = (fv - y0)[..., None]
    pic = ((src[y0, x0] * (1 - a) + src[y0, x0 + 1] * a) * (1 - b) + (src[y0 + 1, x0] * (1 - a) + src[y0 + 1, x0 + 1] * a) * b).astype(np.float32)
    # where on the face each point is, and which way it faces
    body.data.calc_loop_triangles(); uv = body.data.uv_layers.active.data; m = body.matrix_world; vs = [m @ v.co for v in body.data.vertices]; ns = [(m.to_3x3() @ v.normal).normalized() for v in body.data.vertices]; P = np.zeros((size, size, 3), np.float32); N = np.zeros((size, size, 3), np.float32); on = np.zeros((size, size), bool)
    for t in body.data.loop_triangles:
        if body.data.polygons[t.polygon_index].material_index != slot: continue
        q = np.array([uv[l].uv for l in t.loops]) * size - .5; lo = np.maximum(np.floor(q.min(0)).astype(int) - 1, 0); hi = np.minimum(np.ceil(q.max(0)).astype(int) + 2, size)
        if (hi <= lo).any(): continue
        X, Y = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1])); (ax, ay), (bx, by), (cx, cy) = q; det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(det) < 1e-9: continue
        s = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / det; r = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / det; w = 1 - s - r; k = (s > -.02) & (r > -.02) & (w > -.02); A, B, C = (np.array(vs[i]) for i in t.vertices); a1, b1, c1 = (np.array(ns[i]) for i in t.vertices)
        P[Y[k], X[k]] = s[k, None] * A + r[k, None] * B + w[k, None] * C; N[Y[k], X[k]] = s[k, None] * a1 + r[k, None] * b1 + w[k, None] * c1; on[Y[k], X[k]] = True
    I = bpy.data.objects[0].matrix_world.copy(); I.identity(); grain = np.random.default_rng(7)
    lum = pic.mean(2, keepdims=True)
    # the lips a little deeper, warmth in the cheeks and the nose, and pores: a photograph evenly lit has none of the three left
    pores = blur(grain.normal(0, 1, (size, size, 1)).astype(np.float32), 1); pores /= pores.std(); large = blur(grain.normal(0, 1, (size, size, 1)).astype(np.float32), 22); large /= large.std(); pic *= 1 + .020 * pores + .022 * large; pic[..., 0:1] *= 1 + .012 * large
    if lashes is not None:                                                             # the line the lashes make, and the shade under the upper lid
        T = tree(lashes, I); vz = np.array([v.z for v in T[1]]); lo, hi = np.array(T[1]).min(0) - .012 * unit, np.array(T[1]).max(0) + .012 * unit; near = on & (P > lo).all(2) & (P < hi).all(2); dark = np.zeros((size, size, 1), np.float32)
        for y, x in np.argwhere(near):
            d = T[0].find_nearest(Vector(P[y, x]), .006 * unit)[3]
            if d is not None: dark[y, x] = max(0, 1 - d / unit / .0026) ** 1.3
        pic *= 1 - .50 * blur(dark, 1)
    if brows is not None:
        T = tree(brows, I); lo, hi = np.array(T[1]).min(0) - .006 * unit, np.array(T[1]).max(0) + .006 * unit; bp = pixels(brow_pic); near = on & (P > lo).all(2) & (P < hi).all(2); n = 0; al = np.zeros((size, size, 1), np.float32); col = np.zeros(3); 
        for y, x in np.argwhere(near):
            p, d = Vector(P[y, x]), Vector(N[y, x]); c = look(T, bp, p - d * .002 * unit, d, .016 * unit)
            if c is None: c = look(T, bp, p + d * .002 * unit, -d, .008 * unit)
            if c is not None and c[3] > .02: al[y, x] = c[3]; col += c[:3] * c[3]; n += c[3]
        tint = np.array(col / max(n, 1e-6), np.float32); own = lum.mean() * np.array([.30, .23, .19], np.float32) if tint.mean() < .02 else tint; al = np.clip(blur(al, 1) * 1.15, 0, .92); pic = pic * (1 - al) + own * al * (1 + .25 * pores.clip(-1, 1)); print('BROWS', int((al > .2).sum()), 'points', np.round(own, 2))
    if lashes is not None and lips:                                                     # colour on the lips, where the picture is red already
        ey = np.array(T[1]).mean(0); down = (ey[2] - P[..., 2]) / unit; side = np.abs(P[..., 0] - ey[0]) / unit; red = (pic[..., 0] - pic[..., 1]) / np.maximum(pic[..., 0], .05); mid = np.median(red[on]); al = blur((np.clip((red - mid - .03) / .07, 0, 1) * (side < .034) * (down > .048) * (down < .102))[..., None].astype(np.float32), 2) * lips[3]; pic = pic * (1 - al) + np.array(lips[:3], np.float32) * pic.mean(2, keepdims=True) / max(1e-3, float(pic.mean(2)[al[..., 0] > .3].mean() if (al > .3).any() else 1)) * al
    if beard and lashes is not None:                                                    # the shadow of a beard, or the beard: over the lip, along the jaw and under the chin, never on the lips
        ey = np.array(T[1]).mean(0); down = (ey[2] - P[..., 2]) / unit; side = np.abs(P[..., 0] - ey[0]) / unit; back = (P[..., 1] - ey[1]) / unit; s = lambda a, b, v: np.clip((v - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (b - a), 0, 1))
        red = (pic[..., 0] - pic[..., 1]) / np.maximum(pic[..., 0], .05); skin_red = np.median(red[on]); lips = s(skin_red + .045, skin_red + .10, blur(red[..., None], 2)[..., 0]) * (side < .034) * s(.050, .056, down) * (1 - s(.092, .100, down))
        al = np.maximum(s(.046, .056, down) * (side < .035), s(.052, .085, down + side * .35 - .012)) * (1 - s(.112, .135, down)) * (1 - lips) * on; al *= 1 - s(.016, .0, down - .044) * (side < .012) * .9; al = blur(al[..., None].astype(np.float32), 9)
        # hairs, not a tint: fine strokes down the face (which is across the picture), dark ones and white ones
        def strokes(n): a = grain.normal(0, 1, (size, size)).astype(np.float32); q = np.cumsum(np.pad(a, ((0, 0), (n, 0))), 1, dtype=np.float64); a = ((q[:, n:] - q[:, :-n]) / n ** .5).astype(np.float32); return (a / a.std())[..., None]
        k, grey = beard; on1 = np.clip(strokes(7) * .9 + strokes(11) * .5 - .55 + 1.5 * (al * k - .35), 0, 1) * np.clip(al * 1.6, 0, 1); white = np.clip(.5 + 1.2 * strokes(5) * .5 + (grey - .5) * 1.6, 0, 1); base = lum.mean(); tint = base * (np.array([.22, .17, .14], np.float32) * (1 - white) + np.array([1.12, 1.10, 1.06], np.float32) * white); pic = pic * (1 - .16 * al * k); pic = pic * (1 - on1 * .72 * min(1, k * 1.3)) + tint * on1 * .72 * min(1, k * 1.3)
    brow = max(v.z for v in T[1]) if lashes is not None or brows is not None else 9e9  # a lock that hangs over the face throws its own shade; only at its roots is the skin dark
    if hair is not None:                                                               # under the hair and just past its edge the skin is darker: no line where it starts
        T = tree(hair, I); hp = pixels(hair_pic); al = np.zeros((size, size, 1), np.float32); c0 = np.zeros(3); n = 0
        for y, x in np.argwhere(on[::4, ::4]):
            y *= 4; x *= 4; p, d = Vector(P[y, x]), Vector(N[y, x]); c = look(T, hp, p - d * .004 * unit, d, (.030 if p.z > brow else .012) * unit)
            if c is not None and c[3] > .35: al[y:y + 4, x:x + 4] = 1; c0 += c[:3]; n += 1
        if n: al = blur(al, 11); al = np.clip((al + .16 * blur(grain.normal(0, 3, (size, size, 1)).astype(np.float32), 1) * (al > .02) * (al < .98) - .30) / .45, 0, 1); pic = pic * (1 - al * .72) + np.array(c0 / n, np.float32) * .8 * al * .72; print('HAIR over', round(float(al.mean()), 3))
    pic *= tone; im = bpy.data.images.new('face-' + os.path.basename(out), size, size, alpha=False); full = np.ones((size, size, 4), np.float32); full[..., :3] = np.clip(pic, 0, 1); im.pixels.foreach_set(full.ravel()); im.filepath_raw = out; im.file_format = 'PNG'; im.save(); return out

def rows(o):
    """which teeth are on the jaw: each is a part of its own, and the biting edge is where the two rows' middles part"""
    n = len(o.data.vertices); par = list(range(n))
    def find(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for e in o.data.edges: par[find(e.vertices[0])] = find(e.vertices[1])
    z = np.array([v.co.z for v in o.data.vertices]); own = np.array([find(i) for i in range(n)]); mids = {k: z[own == k].mean() for k in set(own)}; big = max(set(own), key=lambda k: (own == k).sum()); cut = np.median([m for k, m in mids.items() if k != big]); return np.array([(z[i] if own[i] == big else mids[own[i]]) < cut for i in range(n)], int)
def follow(o, body, lower=False):
    """o's points move as the skin nearest them does. lower: only what is on the jaw (the lower teeth and the tongue)"""
    at = body.matrix_world.inverted() @ o.matrix_world; back = at.inverted().to_3x3(); p = places(body); kd = KDTree(len(p))
    for i, c in enumerate(p): kd.insert(c, i)
    kd.balance(); near = [[(i, 1 / (d + 1e-5)) for _, i, d in kd.find_n(at @ v.co, 4)] for v in o.data.vertices]; row = rows(o) if lower else None
    for name in SHAPES:
        d = moves(body, name); out = np.zeros((len(near), 3), np.float32)
        for k, ws in enumerate(near): s = sum(w for _, w in ws); out[k] = back @ Vector(sum(d[i] * w for i, w in ws) / s)
        if lower: out[row == 0] = 0
        o.data.attributes.new('k_' + name, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', out.ravel())

def keys(objects, names=SHAPES):
    for o in objects:
        d = {n: moves(o, n) for n in SHAPES}
        for n in SHAPES: o.data.attributes.remove(o.data.attributes['k_' + n])
        p = places(o); o.shape_key_add(name='Basis', from_mix=False)
        for n in names:
            if np.abs(d[n]).max() < 1e-5 and o.name.endswith('teeth'): pass
            k = o.shape_key_add(name=n, from_mix=False); k.data.foreach_set('co', (p + d[n]).ravel())
