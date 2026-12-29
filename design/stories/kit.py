"""
The workshop the story films are made in: camera, materials, and the two toys
who are in all of them, a wind-up tin robot and a chick made of fluff.

A film is a function of time. pose(t) puts everything where it is at t
seconds; film() writes that down for every frame and Blender (the bpy module)
path-traces it. One unit is a hundred CSS pixels at the depth the toys stand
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


# ---- the robot --------------------------------------------------------------
class Robot:
    """A tin toy, one unit tall, looking along +x: turn is where it looks (0 right, 180 left, -90 at the reader)."""
    def __init__(self, size=0.5, paint='#2FA39A', trim='#D8442F', key=True):
        tin = '#B9B2A4'
        P = mat(paint, .32, coat=.7, wear=tin, wearing=.55, grain=9, bump=.05)
        R = mat(trim, .3, coat=.7, wear=tin, wearing=.5, grain=11)
        C = mat('#EFE3C8', .4, coat=.4, wear=tin, wearing=.35, grain=12)
        M = mat('#A9A7A2', .3, 1, bump=.1, grain=40)
        G = mat('#D9A441', .24, 1, bump=.05, grain=30)
        K = mat('#1A1B1E', .5)
        self.size = size
        self.root = empty(); self.root.scale = (size,) * 3
        self.hips = empty(self.root, (0, 0, .24))
        b = self.body = empty(self.hips)
        box((.30, .40, .34), P, b, (0, 0, .19), bevel=.05, cuts=4)
        box((.02, .27, .20), C, b, (.148, 0, .21), bevel=.012)
        self.bulb = glowing('#FF9A3C', 3)
        rod(.034, .03, G, b, (.165, -.07, .25), (0, math.pi / 2, 0)); ball(.024, self.bulb, b, (.18, -.07, .25))
        rod(.045, .02, G, b, (.163, .065, .235), (0, math.pi / 2, 0)); rod(.036, .022, mat('#FAF3E0', .4), b, (.165, .065, .235), (0, math.pi / 2, 0))
        box((.006, .006, .03), R, b, (.178, .065, .245), (.5, 0, 0), bevel=0)
        for k in range(4): box((.012, .035, .012), (R, G, P, K)[k], b, (.162, -.09 + k * .06, .15), bevel=.004)
        for y in (-1, 1):
            for z in (.05, .33):
                for x in (-.1, .1): ball(.011, M, b, (x, y * .2, z), seg=12)
        rod(.12, .03, M, b, (0, 0, .375))
        # head
        h = self.head = empty(b, (0, 0, .39))
        box((.25, .31, .22), P, h, (0, 0, .12), bevel=.055, cuts=4)
        box((.02, .25, .11), K, h, (.120, 0, .135), bevel=.02)
        self.eyes = glowing('#FFC766', 9)
        self.lids = []
        for y in (-.062, .062):
            ring(.040, .010, G, h, (.133, y, .137), (0, math.pi / 2, 0), 24, 8)
            rod(.036, .012, self.eyes, h, (.131, y, .137), (0, math.pi / 2, 0), seg=24)
            lid = box((.014, .088, .046), P, h, (.143, y, .20), bevel=.005); self.lids.append(lid)
        for y in (-1, 1): rod(.045, .035, R, h, (0, y * .17, .13), (math.pi / 2, 0, 0)); rod(.02, .06, G, h, (0, y * .185, .13), (math.pi / 2, 0, 0))
        for k in range(4): box((.012, .014, .03), M, h, (.124, -.045 + k * .03, .048), bevel=.003)
        self.spring = empty(h, (0, 0, .225))
        wire([(.012 * math.cos(q), .012 * math.sin(q), q / 60) for q in np.linspace(0, 6.6, 24)], .004, M, self.spring)
        self.tip = glowing('#FF4A32', 2.2); ball(.028, self.tip, self.spring, (0, 0, .13), seg=20)
        # limbs, each hung from its joint
        def arm(y):
            a = empty(b, (0, y * .225, .29)); ball(.052, R, a, seg=20)
            for k in range(4): ring(.024, .009, M, a, (0, y * .012, -.05 - k * .025), a=20, b=8)
            fore = empty(a, (0, y * .012, -.14)); rod(.033, .10, P, fore, (0, 0, -.045)); rod(.037, .018, R, fore, (0, 0, -.095))
            for s in (-1, 1): wire([(0, 0, -.10), (s * .04, 0, -.12), (s * .042, 0, -.155), (s * .012, 0, -.18)], .010, M, fore)
            a.rotation_mode = fore.rotation_mode = 'YXZ'
            return a, fore, empty(fore, (0, 0, -.165))
        self.armR, self.foreR, self.handR = arm(-1)        # nearer the reader when it looks right
        self.armL, self.foreL, self.handL = arm(1)
        def leg(y):
            a = empty(self.hips, (0, y * .10, .02)); rod(.042, .18, M, a, (0, 0, -.10)); 
            f = empty(a, (0, 0, -.222)); box((.21, .13, .075), R, f, (.03, 0, 0), bevel=.026, cuts=4); return a, f
        self.legR, self.footR = leg(-1); self.legL, self.footL = leg(1)
        self.key = None
        if key: self.key = Key(G); self.key.root.parent = b; self.key.root.location = (-.15, 0, .2)
        self.gold = G

    def pose(self, x=0, y=0, z=0, turn=0, walk=0, stride=0, lean=0, nod=0, look=0, tilt=0, armR=(0, 0), armL=(0, 0), bendR=0, bendL=0,
             eyes=1, lids=0, spin=0, sway=0, squash=0, hop=0, wob=0):
        """Angles in degrees. walk counts steps; arms are (forward, out)."""
        r = math.radians; ph = walk * math.pi
        s = math.sin(ph) * stride
        bob = abs(math.cos(ph)) * .02 * min(1, stride / 20) if stride else 0
        self.root.location = (x, y, z + hop + bob * self.size)
        self.root.rotation_euler = (0, 0, r(turn))
        self.root.scale = (self.size * (1 + squash * .5), self.size * (1 + squash * .5), self.size * (1 - squash))
        self.hips.rotation_euler = (r(sway + math.cos(ph) * min(stride, 24) * .16), r(lean), 0)
        self.head.rotation_euler = (r(tilt), r(nod), r(look))
        self.legR.rotation_euler = (0, r(-s - lean * .9), 0); self.legL.rotation_euler = (0, r(s - lean * .9), 0)
        self.footR.rotation_euler = (0, r(s), 0); self.footL.rotation_euler = (0, r(-s), 0)
        self.armR.rotation_euler = (r(-armR[1]), r(-armR[0] + s * .8), 0); self.armL.rotation_euler = (r(armL[1]), r(-armL[0] - s * .8), 0)
        self.foreR.rotation_euler = (0, r(-bendR), 0); self.foreL.rotation_euler = (0, r(-bendL), 0)
        self.spring.rotation_euler = (r(wob * .6), r(wob + s * .5), 0)
        for lid in self.lids: lid.location.z = .20 - .046 * lids
        self.glow = [(knob(self.eyes), 9 * eyes), (knob(self.bulb), 3 * eyes), (knob(self.tip), 2.2 * eyes)]
        for k, v in self.glow: k.default_value = v
        if self.key: self.key.root.rotation_euler = (r(spin), 0, 0)
    def parts(self): return [self.root, self.hips, self.head, self.legR, self.legL, self.footR, self.footL, self.armR, self.armL, self.foreR, self.foreL, self.spring, *self.lids, *([self.key.root] if self.key else [])]
    def knobs(self): return [knob(self.eyes), knob(self.bulb), knob(self.tip)]


class Key:
    """The key that winds it: the shaft along +x from the bow, which is a figure of eight."""
    def __init__(self, m=None, size=1.0):
        m = m or mat('#D9A441', .22, 1, bump=.05, grain=30)
        self.root = empty(); self.root.scale = (size,) * 3
        rod(.017, .13, m, self.root, (-.045, 0, 0), (0, math.pi / 2, 0)); rod(.026, .02, m, self.root, (-.10, 0, 0), (0, math.pi / 2, 0))
        for s in (-1, 1): ring(.05, .015, m, self.root, (-.125, s * .058, 0), (0, math.pi / 2, 0), 28, 10)


# ---- the chick --------------------------------------------------------------
class Chick:
    """Looks along +x, half as tall as the robot at the same size. Hops rather than walks."""
    def __init__(self, size=0.5, color='#FFDC3E', seed=3, n=6000):
        D = mat(color, .85, sheen=.4, soft=.15, mottle=.18, grain=7)
        O = mat('#F08A24', .45, soft=.2); K = mat('#0C0B0A', .06, coat=1)
        self.size = size
        self.root = empty(); self.root.scale = (size,) * 3
        self.body = empty(self.root, (0, 0, .05))
        fluff(.17, D, self.body, (0, 0, .15), (1.08, 1, .95), n, .26, seed)
        self.head = empty(self.body, (.075, 0, .315)); fluff(.115, D, self.head, (0, 0, .05), n=int(n * .7), long=.26, seed=seed + 1, thick=.014)
        for a in (-.5, 0, .5): wire([(-.01, a * .02, .15), (-.02, a * .05, .19), (-.045, a * .09, .22)], .006, D, self.head)
        self.beak = empty(self.head, (.112, 0, .042))
        rod(.030, .062, O, self.beak, (.022, 0, .006), (0, math.pi / 2, 0), r2=.003, seg=20)
        self.jaw = empty(self.beak); rod(.022, .042, O, self.jaw, (.014, 0, -.010), (0, math.pi / 2 + .15, 0), r2=.003, seg=20)
        self.eyes = [ball(.0215, K, self.head, (.088, s * .062, .078), seg=20) for s in (-1, 1)]
        self.wings = []
        for s in (-1, 1):
            w = empty(self.body, (.0, s * .155, .20)); fluff(.075, D, w, (-.03, s * .02, -.05), (1.25, .38, .9), int(n * .3), .3, seed + 5 + s, thick=.018); self.wings.append(w)
        fluff(.05, D, self.body, (-.18, 0, .2), (1.2, .8, .7), int(n * .2), .4, seed + 9, thick=.02)
        self.feet = []
        for s in (-1, 1):
            f = empty(self.root, (.01, s * .065, .0)); rod(.010, .08, O, f, (0, 0, .045), seg=12)
            for a in (-.5, 0, .5): wire([(0, 0, .010), (.045 * math.cos(a), .045 * math.sin(a), .013), (.085 * math.cos(a), .085 * math.sin(a), .006)], .009, O, f)
            self.feet.append(f)

    def pose(self, x=0, y=0, z=0, turn=0, hop=0, squash=0, lean=0, nod=0, look=0, tilt=0, flap=0, open=0, blink=0, scratch=0):
        r = math.radians
        self.root.location = (x, y, z + hop); self.root.rotation_euler = (0, 0, r(turn))
        self.body.scale = (1 + squash * .5, 1 + squash * .5, 1 - squash); self.body.rotation_euler = (0, r(lean), 0)
        self.head.rotation_euler = (r(tilt), r(nod), r(look))
        for s, w in zip((-1, 1), self.wings): w.rotation_euler = (r(-s * -flap), 0, 0)
        self.jaw.rotation_euler = (0, r(open), 0)
        for e in self.eyes: e.scale = (1, 1, max(.08, 1 - blink))
        tuck = min(1, hop / (.12 * self.size + 1e-6)) * 35
        for s, f in zip((-1, 1), self.feet): f.rotation_euler = (0, r(tuck + (scratch if s < 0 else 0)), 0)
    def parts(self): return [self.root, self.body, self.head, self.jaw, *self.wings, *self.eyes, *self.feet]
    def knobs(self): return []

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
def film(name, pose, seconds, actors, extra=(), knobs=(), strip=1.0, samples=22, scale=2.0, pad=(.35, .35), reach=None, still=None, before=None, bare=0):
    """
    What to do is on the command line:
      look 1.5,4       a few moments, the whole frame, small and quick
      strip 1.5,4      the same, only the part of the band that moves
      still            the whole band at the last moment: the picture that is there before, after, and instead
      set              the strip with nobody in it, and nothing they move
      roll [from to]   every frame, but only as wide as the actors need: cut.py lays them over the set
    reach(t) -> (x0, x1) widens what is redrawn, for a light that moves.
    bare is the moment whose light the empty set is seen in.
    """
    s = bpy.context.scene; tall = s['tall']
    out_ = os.environ.get('OUT', os.path.join(tempfile.gettempdir(), 'stories')); os.makedirs(f'{out_}/{name}', exist_ok=True)
    frames = round(seconds * FPS); cmd = sys.argv[1]; ends = still if still is not None else seconds
    scale = float(os.environ.get('SCALE', scale)); W, H = round(WIDE * 100 * scale), round(tall * 100 * scale)
    s.cycles.samples = int(os.environ.get('SPP', samples))
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = W, H, 100
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGB'
    movers = [p for a in actors for p in a.parts()] + list(extra)
    knobs = [k for a in actors for k in a.knobs()] + list(knobs)
    def shoot(path, x0=0, x1=None):
        part = x1 is not None; s.render.use_border = s.render.use_crop_to_border = part
        if part: s.render.border_min_x, s.render.border_max_x, s.render.border_min_y, s.render.border_max_y = x0 / W, x1 / W, 0, strip / tall
        s.render.filepath = path; t0 = time.time(); bpy.ops.render.render(write_still=True); print(f'TOOK {time.time() - t0:.1f}', flush=True)
    def at_(t):
        if before: before(t)
        pose(t)
        bpy.context.view_layer.update()
    if cmd in ('look', 'strip'):
        if cmd == 'look': s.render.resolution_percentage = round(100 / scale)
        for t in sys.argv[2].split(','): at_(float(t)); shoot(f'{out_}/{name}/{cmd}-{t}.png', 0, W if cmd == 'strip' else None)
    elif cmd == 'still': s.cycles.samples = samples * 5; at_(ends); shoot(f'{out_}/{name}/still.png')
    elif cmd == 'set':
        s.cycles.samples = samples * 5; at_(bare)
        # What they carry goes too, or it would hang there without them all film long.
        for r in [a.root for a in actors] + [e for e in extra if e.type != 'LIGHT']:
            for o in [r, *r.children_recursive]: o.hide_render = True
        shoot(f'{out_}/{name}/set.png', 0, W)
    else:
        bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
        lo, hi = (int(sys.argv[2]), int(sys.argv[3])) if len(sys.argv) > 3 else (0, frames)
        lo, hi = max(lo, 0), min(hi, frames); spans = {}
        for f in range(max(lo - 1, 0), min(hi + 1, frames) + 1):
            at_(f / FPS)
            for o in movers:
                for q in ('location', 'rotation_quaternion' if o.rotation_mode == 'QUATERNION' else 'rotation_euler', 'scale'): o.keyframe_insert(q, frame=f)
            for k in knobs: k.keyframe_insert('default_value' if hasattr(k, 'default_value') else 'energy', frame=f)
            xs = [a.root.matrix_world.translation.x for a in actors]
            a, b = min(xs) - pad[0], max(xs) + pad[1]
            if reach: c, d = reach(f / FPS); a, b = min(a, c), max(b, d)
            edge = lambda v: int(clamp(v / WIDE + .5) * W) // 16 * 16
            spans[f] = (edge(a), max(edge(a) + 64, min(W, edge(b) + 16)))
        s.render.use_motion_blur = True; s.render.motion_blur_shutter = .35
        for f in range(lo, hi + 1):
            x0, x1 = spans[f]; path = f'{out_}/{name}/{f:04d}-{x0:04d}.png'
            if not os.path.exists(path):
                if before: before(f / FPS)
                s.frame_set(f); shoot(path, x0, x1)
