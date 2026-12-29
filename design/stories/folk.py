"""
Who the stories happen to: little modelled people, each dressed for one film
only, a dog, and a delivery van. All look along +x, stand on z = 0, and are a
unit tall before `size`.
"""
from kit import *
from scipy.interpolate import PchipInterpolator

def loft(rows, m, parent=None, at=(0, 0, 0), n=28, k=26, square=1.0):
    """A closed, rounded shape through ellipses: rows of (z, half-depth, half-width, x)."""
    z = [r[0] for r in rows]; f = [PchipInterpolator(np.linspace(0, 1, len(rows)), [r[i] for r in rows]) for i in range(4)]
    def at_(u, v):
        a = u * TAU; c, s_ = math.cos(a), math.sin(a); q = lambda w: math.copysign(abs(w) ** square, w); e = clamp(min(v, 1 - v) / .02) ** .5
        return (float(f[3](v)) + float(f[1](v)) * q(c) * e, float(f[2](v)) * q(s_) * e, float(f[0](v)))
    o = sheet(at_, n, k, m, parent); o.location = at; return o

THIGH, SHIN, FOOT, HIP_Y = .235, .215, .035, .048
class Person:
    def __init__(self, size=.5, skin='#D9A074', hair='#3A241A', shirt='#3E6FB0', pants='#39415A', shoes='#5A3522', hat=None, pack=None, skirt=None, locks=False, belt=None, scarf=None, short=False, seed=5, big=1.0):
        S = mat(skin, .5, soft=.25, coat=.05); C = mat(shirt, .9, sheen=.5, bump=.25, grain=70, mottle=.12) if isinstance(shirt, str) else shirt; P = mat(pants, .92, sheen=.3, bump=.3, grain=80, mottle=.2)
        L = mat(shoes, .4, coat=.35, bump=.08); K = mat('#15100E', .08, coat=1); H = mat(hair, .6, sheen=.3, mottle=.3, grain=9); W = mat('#F6F2EA', .3, coat=.5)
        self.size = size; self.root = empty(); self.root.scale = (size,) * 3; self.hips = empty(self.root, (0, 0, .485))
        loft([(-.055, .045, .07, 0), (-.02, .062, .088, 0), (.03, .062, .088, 0), (.06, .055, .08, 0)], P, self.hips)
        self.body = empty(self.hips, (0, 0, .03))
        loft([(-.03, .056, .083, 0), (.02, .064, .090, 0), (.09, .066, .088, .002), (.17, .064, .100, 0), (.225, .050, .098, -.004), (.25, .026, .045, -.004)], C, self.body)
        if belt: ring(.071, .012, mat(belt, .45, coat=.3), self.body, (0, 0, -.004)).scale = (.92, 1.26, 1.3); box((.012, .034, .026), mat('#D9A441', .25, 1), self.body, (.074, 0, -.004), bevel=.003)
        if skirt: loft([(-.17, .10, .13, 0), (-.08, .085, .11, 0), (.03, .064, .09, 0)], mat(skirt, .9, sheen=.5, bump=.2, grain=60), self.body)
        if scarf: ring(.044, .020, mat(scarf, .95, sheen=.6, bump=.5, grain=80), self.body, (0, 0, .25))
        rod(.026, .05, S, self.body, (0, 0, .265)); self.head = empty(self.body, (0, 0, .285)); q = big; h = empty(self.head); h.scale = (q,) * 3
        loft([(0, .040, .045, .014), (.03, .068, .066, .010), (.09, .084, .080, .004), (.14, .080, .076, 0), (.18, .045, .044, -.004), (.19, .01, .01, -.004)], S, h)
        ball(.013, S, h, (.090, 0, .078), (1, .85, .8), 14); self.eyes = [ball(.0105, K, h, (.080, s_ * .031, .098), (.6, 1, 1.25), 14) for s_ in (-1, 1)]
        for s_ in (-1, 1): ball(.018, S, h, (.0, s_ * .080, .085), (.7, .4, 1), 12); wire([(.080, s_ * .018, .121), (.083, s_ * .032, .125), (.076, s_ * .044, .120)], .0035, H, h); ball(.014, mat('#D8776A', .7, soft=.3), h, (.073, s_ * .043, .066), (.35, 1, .7), 12)
        wire([(.078, -.020, .050), (.086, 0, .042), (.078, .020, .050)], .0032, mat('#8E3B34', .5), h)
        # hair, combed back from the brow; more of it when it is long
        fluff(.090, H, h, (-.024, 0, .122), (1, 1.0, .95), 4200, .16, seed, thick=.034, droop=.30, curl=.20)
        if locks: fluff(.070, H, h, (-.058, 0, .035), (.75, 1.22, 1.5), 3200, .24, seed + 1, thick=.028, droop=1.2, curl=.2)
        self.hat = None
        if hat:
            F = mat(hat, .9, sheen=.5, bump=.3, grain=50, mottle=.15); self.hat = empty(h, (-.004, 0, .135)); self.hat.rotation_mode = 'XYZ'
            sheet(lambda u, v: (lerp(.070, .150, v) * math.cos(u * TAU), lerp(.070, .150, v) * math.sin(u * TAU) * .95, .016 * abs(math.sin(u * TAU)) ** 3 * v * 1.6 - .012 * v * abs(math.cos(u * TAU))), 48, 8, F, self.hat).modifiers.new('s', 'SOLIDIFY').thickness = .008
            loft([(-.005, .083, .080, 0), (.03, .082, .078, 0), (.07, .070, .066, 0), (.088, .054, .040, 0), (.080, .02, .012, 0)], F, self.hat); ring(.082, .009, mat('#3B2416', .5, coat=.2), self.hat, (0, 0, .012)).scale = (1, .97, 1.3)
        if pack:
            B = mat(pack, .75, bump=.4, grain=35, mottle=.3); D = mat('#4A2C18', .5, coat=.3)
            box((.09, .15, .17), B, self.body, (-.105, 0, .125), bevel=.028); box((.03, .10, .07), B, self.body, (-.160, 0, .09), bevel=.014); rod(.035, .17, mat('#B9A37A', .9, bump=.5, grain=40), self.body, (-.105, 0, .235), (math.pi / 2, 0, 0), bevel=.01)
            for s_ in (-1, 1): wire([(-.07, s_ * .06, .21), (.0, s_ * .064, .245), (.058, s_ * .060, .19), (.062, s_ * .062, .10), (-.05, s_ * .085, .05)], .009, D, self.body)
        def limb(parent, at, a, b, ra, rm, rb, M1, M2):
            u = empty(parent, at); loft([(ra * .9, ra * .4, ra * .4, 0), (0, ra, ra, 0), (-a * .5, (ra + rm) / 2, (ra + rm) / 2, 0), (-a, rm, rm, 0), (-a - rm * .8, rm * .4, rm * .4, 0)], M1, u, n=16, k=16)
            l = empty(u, (0, 0, -a)); loft([(rm * .9, rm * .5, rm * .5, 0), (0, rm, rm, 0), (-b * .5, (rm + rb) / 2, (rm + rb) / 2, 0), (-b, rb, rb, 0)], M2, l, n=16, k=14); return u, l, empty(l, (0, 0, -b))
        self.arms, self.legs = [], []
        for s_ in (-1, 1):
            u, l, e = limb(self.body, (0, s_ * .106, .205), .125, .115, .034, .027, .021, C, S if short else C); ball(.024, S, e, (.002, 0, -.018), (.95, .7, 1.25), 14); ball(.010, S, e, (.020, -s_ * .008, -.012), (.8, .8, 1.5), 10); self.arms.append((u, l, e))
            u, l, e = limb(self.hips, (0, s_ * HIP_Y, 0), THIGH, SHIN, .050, .037, .030, P, P)
            loft([(-.034, .052, .030, .022), (-.024, .056, .033, .022), (-.004, .048, .031, .016), (.022, .030, .028, .0), (.030, .026, .026, 0)], L, e); self.legs.append((u, l, e))
        self.handR, self.handL = self.arms[0][2], self.arms[1][2]

    def pose(self, x=0, y=0, z=0, turn=0, gone=0, stride=0, full=26, hop=0, lean=0, sway=0, nod=0, look=0, tilt=0, armR=None, armL=None, bendR=16, bendL=16, crouch=0, blink=0, twist=0, tuck=0):
        """`gone` is how far it has walked, which puts each foot down where the last step left it; an arm left out swings."""
        r = math.radians; ph = gone / (4 * (THIGH + SHIN) * self.size * math.sin(r(full))) * TAU; reach = 0
        for s_, (u, l, e) in zip((1, -1), self.legs):
            a = stride * s_ * math.sin(ph) + crouch * .95 + tuck; k = 1.9 * stride * max(0, s_ * math.cos(ph)) + crouch * 1.75 + tuck * 1.9 + 3
            u.rotation_euler = (0, -r(a), 0); l.rotation_euler = (0, r(k), 0); e.rotation_euler = (0, r(a - k) * .85, 0)
            reach = max(reach, THIGH * math.cos(r(a)) + SHIN * math.cos(r(a - k)) + FOOT)
        self.root.location = (x, y, z + hop); self.root.rotation_euler = (0, 0, r(turn)); self.hips.location = (-math.sin(r(crouch)) * .10, 0, reach); self.hips.rotation_euler = (0, 0, -r(stride * .25 * math.sin(ph)))
        self.body.rotation_euler = (r(sway), r(lean), r(stride * .4 * math.sin(ph) + twist)); self.head.rotation_euler = (r(tilt), r(nod - lean * .5), r(look - stride * .2 * math.sin(ph)))
        for s_, given, bend, (u, l, e) in zip((-1, 1), (armR, armL), (bendR, bendL), self.arms):
            f, o = given if given else (stride * .95 * s_ * math.sin(ph), 5); u.rotation_euler = (r(s_ * o), -r(f), 0); l.rotation_euler = (0, -r(bend if given else bend + stride * .5), 0)
        for e in self.eyes: e.scale = (1, 1, max(.12, 1 - blink))
    def parts(self): return [self.root, self.hips, self.body, self.head, *self.eyes, *(q for t in (*self.arms, *self.legs) for q in t), *([self.hat] if self.hat else [])]
    def knobs(self): return []


class Dog:
    """Rough-haired and pleased to be asked."""
    def __init__(self, size=.5, coat='#C08A4A', pale='#F1E2C4', seed=8):
        C, W = mat(coat, .9, sheen=.4, soft=.1, mottle=.35, grain=5), mat(pale, .9, sheen=.4, soft=.1); K = mat('#14100E', .1, coat=1)
        self.size = size; self.root = empty(); self.root.scale = (size,) * 3; self.body = empty(self.root, (0, 0, .30))
        fluff(.115, C, self.body, (.13, 0, .0), (1.15, .92, 1.05), 4200, .26, seed, thick=.016, droop=.6); fluff(.105, C, self.body, (-.13, 0, .01), (1.2, .92, .95), 4200, .26, seed + 1, thick=.016, droop=.6); fluff(.110, C, self.body, (0, 0, .0), (1.4, .86, .92), 3600, .24, seed + 2, thick=.016, droop=.6); fluff(.075, W, self.body, (.20, 0, -.035), (.8, .85, 1), 1800, .34, seed + 3, thick=.02, droop=.8)
        self.neck = empty(self.body, (.20, 0, .07)); fluff(.075, C, self.neck, (.02, 0, .04), (1, .9, 1.2), 1800, .24, seed + 4, thick=.02); ring(.078, .010, mat('#C7362C', .4, coat=.4), self.neck, (.018, 0, .025), (0, .35, 0))
        self.head = empty(self.neck, (.055, 0, .11)); fluff(.080, C, self.head, (0, 0, .02), (1.05, .95, .95), 2600, .22, seed + 5, thick=.02); fluff(.045, W, self.head, (.085, 0, -.008), (1.3, .85, .75), 1300, .20, seed + 6, thick=.026); ball(.018, K, self.head, (.146, 0, .010), (.8, 1, .8), 14)
        self.jaw = empty(self.head, (.05, 0, -.030)); fluff(.030, W, self.jaw, (.045, 0, -.008), (1.6, .8, .45), 500, .2, seed + 7, thick=.03); ball(.020, mat('#D9606A', .3, coat=.6), self.jaw, (.052, 0, .004), (1.7, .7, .25), 14)
        self.eyes = [ball(.012, K, self.head, (.072, s_ * .034, .042), seg=14) for s_ in (-1, 1)]; self.ears = []
        for s_ in (-1, 1): e = empty(self.head, (-.005, s_ * .062, .070)); fluff(.040, mat('#8A5A2C', .9, sheen=.4, mottle=.3), e, (.0, s_ * .012, -.040), (.8, .4, 1.35), 900, .3, seed + 9 + s_, thick=.03, droop=.8); self.ears.append(e)
        self.tail = empty(self.body, (-.24, 0, .055)); fluff(.034, C, self.tail, (-.075, 0, .07), (1.0, .8, 2.0), 1100, .6, seed + 12, thick=.035, droop=.1).rotation_euler = (0, -.8, 0)
        self.legs = []
        for fx in (.155, -.155):
            for s_ in (-1, 1): u = empty(self.body, (fx, s_ * .058, -.04)); loft([(.05, .03, .02, 0), (0, .046, .034, 0), (-.11, .030, .025, 0), (-.13, .02, .018, 0)], C, u, n=14, k=12); l = empty(u, (0, 0, -.12)); loft([(.02, .018, .015, 0), (0, .025, .022, 0), (-.10, .021, .020, 0), (-.122, .032, .026, .010), (-.138, .030, .024, .010)], W, l, n=14, k=12); self.legs.append((u, l))
    def pose(self, x=0, y=0, z=0, turn=0, run=0, stride=0, hop=0, lean=0, nod=0, look=0, tilt=0, wag=0, sit=0, open=0, blink=0, ears=0):
        r = math.radians; self.root.location = (x, y, z + hop); self.root.rotation_euler = (0, 0, r(turn)); self.body.location = (0, 0, .30 - .07 * sit); self.body.rotation_euler = (0, r(lean - 28 * sit), 0)
        for i, (u, l) in enumerate(self.legs):
            p = run * TAU + (0, .5, .5, 0)[i] * TAU; a = stride * math.sin(p); k = 1.5 * stride * max(0, math.cos(p)); fore = i < 2
            u.rotation_euler = (0, -r(a + (-28 if fore else 52) * sit + lean), 0); l.rotation_euler = (0, r(k + (0 if fore else 125) * sit), 0)
        self.neck.rotation_euler = (0, r(nod * .5 + 16 * sit), r(look * .4)); self.head.rotation_euler = (r(tilt), r(nod * .5 + 10 * sit), r(look * .6)); self.jaw.rotation_euler = (0, r(open), 0); self.tail.rotation_euler = (0, r(20 * sit), r(wag))
        for s_, e in zip((-1, 1), self.ears): e.rotation_euler = (r(s_ * -ears), 0, 0)
        for e in self.eyes: e.scale = (1, 1, max(.12, 1 - blink))
    def parts(self): return [self.root, self.body, self.neck, self.head, self.jaw, self.tail, *self.eyes, *self.ears, *(q for t in self.legs for q in t)]
    def knobs(self): return []


class Van:
    """A little round-shouldered delivery van, .78 long and .44 high at size 1."""
    def __init__(self, size=1, paint='#3F8F8A', roof='#F3EBDA'):
        B, R = mat(paint, .22, coat=1, bump=.02, grain=40), mat(roof, .25, coat=1); G_ = mat('#25323C', .05, coat=1); T = mat('#1B1A1C', .8, bump=.2); C = mat('#D9DCDF', .15, 1)
        self.size = size; self.root = empty(); self.root.scale = (size,) * 3; self.body = empty(self.root, (0, 0, .20))
        def shell(pts, m, w, bev): n = len(pts); return _solid([(a, s_ * w / 2, b) for s_ in (-1, 1) for a, b in pts], [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], m, self.body, bev)
        shell([(-.38, -.13), (.37, -.13), (.39, -.02), (.33, .035), (-.385, .035)], B, .34, .035); shell([(-.385, .02), (.33, .02), (.235, .215), (-.37, .215)], R, .33, .040)
        for a, b in (((.255, .05), (.19, .19)),): shell([(a[0] + .035, .045), (.085, .045), (.085, .180), (.215, .180)], G_, .338, .012)
        shell([(.327, .05), (.315, .05), (.238, .195), (.250, .195)], G_, .27, .004); box((.30, .345, .10), mat('#F7D774', .4, coat=.6), self.body, (-.16, 0, .11), bevel=.004)
        for s_ in (-1, 1): box((.72, .010, .012), C, self.body, (0, s_ * .172, .022), bevel=.003)
        box((.03, .33, .035), C, self.body, (.392, 0, -.105), bevel=.012); box((.03, .33, .035), C, self.body, (-.388, 0, -.105), bevel=.012); self.lit = mat('#fff4dc', .1, coat=1, glow='#FFE2A0', power=.6)
        for s_ in (-1, 1): rod(.032, .02, self.lit, self.body, (.388, s_ * .115, -.050), (0, math.pi / 2, 0), bevel=.004); ring(.034, .006, C, self.body, (.394, s_ * .115, -.050), (0, math.pi / 2, 0)); ball(.014, mat('#C22A22', .2, coat=1, glow='#ff2010', power=.3), self.body, (-.392, s_ * .13, -.045), seg=12)
        self.wheels = []
        for a in (-.235, .235):
            for s_ in (-1, 1): w = empty(self.root, (a, s_ * .150, .075)); rod(.075, .055, T, w, (0, 0, 0), (math.pi / 2, 0, 0), bevel=.014); rod(.045, .058, R, w, (0, 0, 0), (math.pi / 2, 0, 0), bevel=.006); [box((.012, .062, .07), C, w, rot=(0, q, 0), bevel=.003) for q in (0, math.pi / 2)]; rod(.014, .068, C, w, (0, 0, 0), (math.pi / 2, 0, 0)); self.wheels.append(w)
    def pose(self, x=0, y=0, z=0, turn=0, gone=0, dip=0, bob=0):
        self.root.location = (x, y, z); self.root.rotation_euler = (0, 0, math.radians(turn)); self.body.location = (0, 0, .20 + bob); self.body.rotation_euler = (0, math.radians(dip), 0)
        for w in self.wheels: w.rotation_euler = (0, gone / (.075 * self.size), 0)
    def parts(self): return [self.root, self.body, *self.wheels]
    def knobs(self): return [knob(self.lit)]

def _solid(v, f, m, parent, bevel):
    o = mesh(v, f, m, parent); k = o.modifiers.new('b', 'BEVEL'); k.width = bevel; k.segments = 4; k.limit_method = 'ANGLE'; k.angle_limit = .5; o.modifiers.new('w', 'WEIGHTED_NORMAL'); return o
