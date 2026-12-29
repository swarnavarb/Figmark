"""
The workshop the story films are made in: camera, lights, materials, shapes.
Who is in them is in folk.py, and each film has a cast and a plot of its own.

A film is a function of time. pose(t) puts everything where it is at t
seconds; film() writes that down for every frame and Blender (the bpy module)
path-traces it. One unit is a hundred CSS pixels at the depth the cast stands
at, z = 0 is the foot of the band, and x = 0 its middle, so what is modelled
here lands where the page expects it. y runs away from the reader.
"""
import math, os, sys, random, tempfile, time
import bpy, bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler

WIDE, FAR = 6.88, 14.0
FPS = 24
TAU = math.tau


# ---- time -------------------------------------------------------------------
def clamp(v, a=0.0, b=1.0): return max(a, min(b, v))
def lerp(a, b, k): return a + (b - a) * k
def ease(t, a, b):
    """0 before a, 1 after b, gently between."""
    k = clamp((t - a) / (b - a)) if b != a else float(t >= a)
    return k * k * (3 - 2 * k)
def out(t, a, b):
    k = clamp((t - a) / (b - a)); return 1 - (1 - k) ** 3
def back(t, a, b, over=1.6):
    """Arrives, goes a little past, settles."""
    k = clamp((t - a) / (b - a)) - 1
    return 1 + (over + 1) * k ** 3 + over * k ** 2
def pulse(t, a, b, soft=0.3): return ease(t, a, a + soft) * (1 - ease(t, b - soft, b))
def hop(t, a, b): k = (t - a) / (b - a); return 4 * k * (1 - k) if 0 < k < 1 else 0.0
def track(keys, t):
    """keys [(time, value or tuple)], eased between."""
    if t <= keys[0][0]: return keys[0][1]
    for (a, u), (b, v) in zip(keys, keys[1:]):
        if t <= b:
            k = ease(t, a, b)
            return tuple(lerp(p, q, k) for p, q in zip(u, v)) if isinstance(u, tuple) else lerp(u, v, k)
    return keys[-1][1]


# ---- the room ---------------------------------------------------------------
def start(eye=1.2, world=(0.02, 0.02, 0.03), strength=1.0, fstop=0.055, look='AgX - Medium High Contrast', exposure=0.0, tall=5.0, focus=FAR):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.use_denoising = True
    s.cycles.denoiser = 'OPENIMAGEDENOISE'
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.03
    s.cycles.max_bounces, s.cycles.diffuse_bounces, s.cycles.glossy_bounces, s.cycles.transmission_bounces = 6, 2, 3, 5
    s.cycles.transparent_max_bounces = 16
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.cycles.sample_clamp_indirect = 4
    s.cycles.seed = 7                                   # the same grain on every frame, so nothing crawls
    s.render.use_persistent_data = True
    s.render.threads_mode = 'AUTO'
    s.render.fps = FPS
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = look
    s.view_settings.exposure = exposure
    w = bpy.data.worlds.new('world'); s.world = w; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (*world, 1); bg.inputs[1].default_value = strength
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam
    cam.location = (0, -FAR, eye); cam.rotation_euler = (math.pi / 2, 0, 0)
    c = cam.data
    c.sensor_width = 36; c.sensor_fit = 'HORIZONTAL'; c.lens = 36 * FAR / WIDE
    c.shift_y = (tall / 2 - eye) / WIDE
    c.clip_end = 200
    if fstop:
        c.dof.use_dof = True; c.dof.focus_distance = focus
        c.dof.aperture_fstop = c.lens / 1000 / (2 * fstop)      # fstop here is the radius of the lens, in units
    s['tall'] = tall
    return s

def link(o, parent=None):
    bpy.context.scene.collection.objects.link(o)
    if parent is not None: o.parent = parent
    return o

def empty(parent=None, at=(0, 0, 0)):
    o = link(bpy.data.objects.new('e', None), parent); o.location = at; return o

def lamp(kind, at, to, power, color=(1, 1, 1), size=1.0, spot=None, blend=0.4):
    d = bpy.data.lights.new('l', kind); d.energy = power; d.color = color
    if kind == 'AREA': d.size = size
    elif kind == 'SUN': d.angle = size
    else: d.shadow_soft_size = size
    if kind == 'SPOT': d.spot_size = math.radians(spot or 40); d.spot_blend = blend
    o = link(bpy.data.objects.new('l', d)); o.location = at
    o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    return o


# ---- materials --------------------------------------------------------------
def rgb(h):
    """'#rrggbb' to the linear numbers a renderer wants."""
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in v)

def mat(color='#888888', rough=0.5, metal=0.0, coat=0.0, bump=0.0, grain=30.0, wear=None, wearing=0.5, glow=None, power=0.0,
        glass=0.0, sheen=0.0, soft=0.0, mottle=0.0, image=None, ior=1.5):
    """One of everything a small object is made of. `wear` is what shows where the paint has gone from the edges."""
    m = bpy.data.materials.new('m'); m.use_nodes = True
    nt = m.node_tree; n, l = nt.nodes, nt.links
    p = next(x for x in n if x.type == 'BSDF_PRINCIPLED'); i = p.inputs
    col = rgb(color) if isinstance(color, str) else color
    i['Base Color'].default_value = (*col, 1)
    i['Roughness'].default_value, i['Metallic'].default_value, i['IOR'].default_value = rough, metal, ior
    i['Coat Weight'].default_value, i['Coat Roughness'].default_value = coat, 0.12
    i['Transmission Weight'].default_value, i['Sheen Weight'].default_value = glass, sheen
    i['Subsurface Weight'].default_value = soft; i['Subsurface Radius'].default_value = (.05, .03, .02)
    if glow: i['Emission Color'].default_value = (*(rgb(glow) if isinstance(glow, str) else glow), 1); i['Emission Strength'].default_value = power
    src = None
    if image:
        t = n.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(image) if isinstance(image, str) else image
        src = t.outputs[0]
    if bump or mottle or wear:
        co = n.new('ShaderNodeTexCoord')
        nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = grain; nz.inputs['Detail'].default_value = 6
        l.new(co.outputs['Object'], nz.inputs['Vector'])
        if mottle:
            mix = n.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = mottle
            if src: l.new(src, mix.inputs[6])
            else: mix.inputs[6].default_value = (*col, 1)
            ramp = n.new('ShaderNodeMapRange'); ramp.inputs[1].default_value, ramp.inputs[2].default_value = .3, .7
            ramp.inputs[3].default_value, ramp.inputs[4].default_value = .35, 1.25
            l.new(nz.outputs[0], ramp.inputs[0]); l.new(ramp.outputs[0], mix.inputs[7]); src = mix.outputs[2]
        if wear:
            # How sharp the shape is just here, from the mesh itself: far quicker than feeling round every edge.
            geo = n.new('ShaderNodeNewGeometry'); edge = n.new('ShaderNodeMath'); edge.operation = 'SUBTRACT'; edge.inputs[1].default_value = .5; l.new(geo.outputs['Pointiness'], edge.inputs[0])
            add = n.new('ShaderNodeMath'); add.operation = 'MULTIPLY_ADD'; add.inputs[1].default_value = 2.4 * wearing; l.new(edge.outputs[0], add.inputs[0]); l.new(nz.outputs[0], add.inputs[2])
            cut = n.new('ShaderNodeMapRange'); cut.inputs[1].default_value, cut.inputs[2].default_value = .69, .74; l.new(add.outputs[0], cut.inputs[0])
            mix = n.new('ShaderNodeMix'); mix.data_type = 'RGBA'
            if src: l.new(src, mix.inputs[6])
            else: mix.inputs[6].default_value = (*col, 1)
            mix.inputs[7].default_value = (*rgb(wear), 1); l.new(cut.outputs[0], mix.inputs[0]); src = mix.outputs[2]
            l.new(cut.outputs[0], i['Metallic'])
        if bump:
            b = n.new('ShaderNodeBump'); b.inputs['Strength'].default_value = bump; b.inputs['Distance'].default_value = .02
            l.new(nz.outputs[0], b.inputs['Height']); l.new(b.outputs[0], i['Normal'])
    if src: l.new(src, i['Base Color'])
    m['p'] = p.name
    return m

def knob(m, name='Emission Strength'):
    """The socket of a material that a film wants to turn as it goes."""
    return m.node_tree.nodes[m['p']].inputs[name]

def mist(color, thick=.5, glow=0.0, falloff=1.6):
    """Smoke, or light in the air: thick in the middle of whatever it is on, nothing at the edge."""
    m = bpy.data.materials.new('mist'); m.use_nodes = True; nt = m.node_tree; n, l = nt.nodes, nt.links; n.clear()
    face = n.new('ShaderNodeLayerWeight'); inv = n.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1; l.new(face.outputs['Facing'], inv.inputs[1])
    pw = n.new('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = falloff; l.new(inv.outputs[0], pw.inputs[0])
    ml = n.new('ShaderNodeMath'); ml.operation = 'MULTIPLY'; ml.inputs[1].default_value = thick; ml.name = 'p'; l.new(pw.outputs[0], ml.inputs[0])
    a = n.new('ShaderNodeBsdfTransparent'); mix = n.new('ShaderNodeMixShader'); l.new(ml.outputs[0], mix.inputs[0]); l.new(a.outputs[0], mix.inputs[1])
    if glow: b = n.new('ShaderNodeEmission'); b.inputs[1].default_value = glow
    else: b = n.new('ShaderNodeBsdfDiffuse')
    b.inputs[0].default_value = (*rgb(color), 1); l.new(b.outputs[0], mix.inputs[2]); o = n.new('ShaderNodeOutputMaterial'); l.new(mix.outputs[0], o.inputs[0])
    return m

def glowing(color, power): return mat('#000000', 1, glow=color, power=power)


# ---- shapes -----------------------------------------------------------------
def mesh(verts, faces, m=None, parent=None, at=(0, 0, 0), smooth=True, uv=None):
    d = bpy.data.meshes.new('m'); d.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces]); d.update()
    if smooth: d.polygons.foreach_set('use_smooth', [True] * len(d.polygons))
    if uv is not None:
        layer = d.uv_layers.new()
        idx = np.empty(len(d.loops), int); d.loops.foreach_get('vertex_index', idx)
        layer.data.foreach_set('uv', np.asarray(uv, float)[idx].ravel())
    if m: d.materials.append(m)
    o = link(bpy.data.objects.new('o', d), parent); o.location = at
    return o

def _bm(fn, m, parent, at, rot, smooth=True, bevel=0, cuts=3):
    b = bmesh.new(); fn(b); d = bpy.data.meshes.new('m'); b.to_mesh(d); b.free()
    if smooth: d.polygons.foreach_set('use_smooth', [True] * len(d.polygons))
    if m: d.materials.append(m)
    o = link(bpy.data.objects.new('o', d), parent); o.location = at; o.rotation_euler = rot
    if bevel:
        k = o.modifiers.new('b', 'BEVEL'); k.width = bevel; k.segments = cuts; k.limit_method = 'ANGLE'; k.harden_normals = False
        k = o.modifiers.new('w', 'WEIGHTED_NORMAL')
    return o

def box(size, m=None, parent=None, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.02, cuts=3):
    return _bm(lambda b: (bmesh.ops.create_cube(b, size=1), bmesh.ops.scale(b, vec=size, verts=b.verts)), m, parent, at, rot, True, bevel, cuts)
def ball(r, m=None, parent=None, at=(0, 0, 0), squash=(1, 1, 1), seg=32):
    return _bm(lambda b: (bmesh.ops.create_uvsphere(b, u_segments=seg, v_segments=seg // 2, radius=r), bmesh.ops.scale(b, vec=squash, verts=b.verts)), m, parent, at, (0, 0, 0))
def rod(r, h, m=None, parent=None, at=(0, 0, 0), rot=(0, 0, 0), r2=None, seg=32, bevel=0.0):
    """A cylinder or cone standing on its middle."""
    return _bm(lambda b: bmesh.ops.create_cone(b, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h), m, parent, at, rot, True, bevel or min(r, h) * .12, 2)
def ring(R, r, m=None, parent=None, at=(0, 0, 0), rot=(0, 0, 0), a=48, b=12):
    v = [((R + r * math.cos(q)) * math.cos(p), (R + r * math.cos(q)) * math.sin(p), r * math.sin(q)) for p in np.linspace(0, TAU, a, False) for q in np.linspace(0, TAU, b, False)]
    f = [(i * b + j, ((i + 1) % a) * b + j, ((i + 1) % a) * b + (j + 1) % b, i * b + (j + 1) % b) for i in range(a) for j in range(b)]
    o = mesh(v, f, m, parent, at); o.rotation_euler = rot; return o
def wire(points, r, m=None, parent=None, smooth=True):
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 3; c.resolution_u = 8
    s = c.splines.new('NURBS' if smooth else 'POLY'); s.points.add(len(points) - 1)
    for p, q in zip(s.points, points): p.co = (*q, 1)
    s.use_endpoint_u = True
    if m: c.materials.append(m)
    return link(bpy.data.objects.new('w', c), parent)
def sheet(fn, nu, nv, m, parent=None, scale_uv=(1, 1)):
    """A surface from fn(u, v) -> point, u and v from 0 to 1."""
    U, V = np.linspace(0, 1, nu), np.linspace(0, 1, nv)
    v = [fn(a, b) for b in V for a in U]; uv = [(a * scale_uv[0], b * scale_uv[1]) for b in V for a in U]
    f = [(j * nu + i, j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i) for j in range(nv - 1) for i in range(nu - 1)]
    return mesh(v, f, m, parent, uv=uv)
def fluff(r, m, parent=None, at=(0, 0, 0), squash=(1, 1, 1), n=5000, long=0.22, seed=1, thick=.011, droop=0.25, curl=.35):
    """A ball of down: every strand a thin blade of its own."""
    g = np.random.default_rng(seed)
    d = g.normal(size=(n, 3)); d /= np.linalg.norm(d, axis=1)[:, None]
    side = np.cross(d, g.normal(size=(n, 3))); side /= np.linalg.norm(side, axis=1)[:, None]
    L = r * long * g.uniform(.55, 1.25, n)[:, None]; w = r * thick * g.uniform(.7, 1.3, n)[:, None]
    bend = g.normal(size=(n, 3)) * curl; bend[:, 2] -= droop
    root = d * r * .93; mid = root + (d + bend * .3) * L * .55; tip = root + (d + bend) * L
    S = np.array(squash)
    rows = [(root - side * w), (root + side * w), (mid - side * w * .8), (mid + side * w * .8), tip]
    v = (np.stack(rows, 1).reshape(-1, 3)) * S
    f = [q for k in range(0, n * 5, 5) for q in ((k, k + 1, k + 3, k + 2), (k + 2, k + 3, k + 4))]
    o = mesh(v, f, m, parent, at)
    ball(r * .95, m, o, squash=squash, seg=24)
    return o


def hops(t, legs, high=.10):
    """Goes along [(t0, x0, t1, x1, how many hops)]: gives x, height, squash, which way."""
    x, h, s, way = legs[0][1], 0, 0, None
    for a, p, b, q, n in legs:
        if t >= a:
            k = clamp((t - a) / (b - a)); u = k * n; i = min(int(u), n - 1); f = u - i
            air = clamp((f - .18) / .64); x = lerp(p, q, (i + ease(air, 0, 1) * .4 + air * .6) / n)
            h = 4 * air * (1 - air) * high if k < 1 else 0
            s = (.16 * (1 - ease(f, 0, .18)) + .16 * ease(f, .82, 1)) if 0 < k < 1 else 0
            if k < 1 and k > 0 or way is None: way = 1 if q > p else -1
    return x, h, s, way


# ---- the camera rolls -------------------------------------------------------
def film(name, pose, seconds, actors, extra=(), knobs=(), strip=1.0, samples=22, scale=2.0, pad=(.35, .35), reach=None, still=None, before=None, bare=0, stay=(), clear=False, only=False):
    """
    What to do is on the command line:
      look 1.5,4       a few moments, the whole frame, small and quick
      strip 1.5,4      the same, only the part of the band that moves
      still            the whole band at the last moment: the picture that is there before, after, and instead
      set              the strip with nobody in it, and nothing they move
      whole            the same, the full height of the band, for a film whose sky moves too (stars.py)
      hours 0,13,...   the same at each of these moments, for a film in which the light changes
      roll [from to]   every frame, but only as wide as the actors need: cut.py lays them over the set
    reach(t) -> (x0, x1) widens what is redrawn, for a light that moves.
    clear leaves the sky out of the whole pictures, to be painted in later (heavens.py).
    only: reach says where to look, never mind the actors.
    bare is the moment the empty set is seen at; `stay` moves too, but is left standing in it.
    """
    s = bpy.context.scene; tall = s['tall']
    out_ = os.environ.get('OUT', os.path.join(tempfile.gettempdir(), 'stories')); os.makedirs(f'{out_}/{name}', exist_ok=True)
    frames = round(seconds * FPS); cmd = sys.argv[1]; ends = still if still is not None else seconds
    scale = float(os.environ.get('SCALE', scale)); W, H = round(WIDE * 100 * scale), round(tall * 100 * scale)
    s.cycles.samples = int(os.environ.get('SPP', samples))
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = W, H, 100
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGB'
    movers = [p for a in actors for p in a.parts()] + list(extra) + list(stay)
    knobs = [k for a in actors for k in a.knobs()] + list(knobs)
    def shoot(path, x0=0, x1=None):
        part = x1 is not None; s.render.use_border = s.render.use_crop_to_border = part
        if part: s.render.border_min_x, s.render.border_max_x, s.render.border_min_y, s.render.border_max_y = x0 / W, x1 / W, 0, strip / tall
        s.render.filepath = path; t0 = time.time(); bpy.ops.render.render(write_still=True); print(f'TOOK {time.time() - t0:.1f}', flush=True)
    def see_through(on): s.render.film_transparent = on; s.render.image_settings.color_mode = 'RGBA' if on else 'RGB'
    def at_(t):
        if before: before(t)
        pose(t)
        bpy.context.view_layer.update()
    if cmd in ('look', 'strip'):
        if cmd == 'look': s.render.resolution_percentage = round(100 / scale)
        for t in sys.argv[2].split(','): at_(float(t)); shoot(f'{out_}/{name}/{cmd}-{t}.png', 0, W if cmd == 'strip' else None)
    elif cmd == 'still': see_through(clear); s.cycles.samples = samples * 5; at_(ends); shoot(f'{out_}/{name}/still.png')
    elif cmd in ('set', 'whole', 'hours'):
        see_through(clear and cmd != 'set'); s.cycles.samples = s.cycles.samples * 2 if cmd == 'hours' else samples * 5; at_(bare)
        # What they carry goes too, or it would hang there without them all film long.
        for r in [a.root for a in actors] + [e for e in extra if e.type != 'LIGHT']:
            for o in [r, *r.children_recursive]: o.hide_render = True
        if cmd == 'hours':
            for t in sys.argv[2].split(','): at_(float(t)); shoot(f'{out_}/{name}/hour-{float(t):05.2f}.png')
        else: shoot(f'{out_}/{name}/{cmd}.png', 0, W if cmd == 'set' else None)
    else:
        bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
        lo, hi = (int(sys.argv[2]), int(sys.argv[3])) if len(sys.argv) > 3 else (0, frames)
        lo, hi = max(lo, 0), min(hi, frames); spans = {}
        for f in range(max(lo - 1, 0), min(hi + 1, frames) + 1):
            at_(f / FPS)
            for o in movers:
                for q in ('location', 'rotation_quaternion' if o.rotation_mode == 'QUATERNION' else 'rotation_euler', 'scale'): o.keyframe_insert(q, frame=f)
            for k in knobs: k.keyframe_insert('default_value' if hasattr(k, 'default_value') else 'energy', frame=f)
            xs = [] if only else [a.root.matrix_world.translation.x for a in actors]
            a, b = (min(xs) - pad[0], max(xs) + pad[1]) if xs else (9, -9)
            if reach: c, d = reach(f / FPS); a, b = min(a, c), max(b, d)
            edge = lambda v: int(clamp(v / WIDE + .5) * W) // 16 * 16
            spans[f] = (edge(a), max(edge(a) + 64, min(W, edge(b) + 16)))
        s.render.use_motion_blur = True; s.render.motion_blur_shutter = .35
        for f in range(lo, hi + 1):
            x0, x1 = spans[f]; path = f'{out_}/{name}/{f:04d}-{x0:04d}.png'
            if not os.path.exists(path):
                if before: before(f / FPS)
                s.frame_set(f); shoot(path, x0, x1)
