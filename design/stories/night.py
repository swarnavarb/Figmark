"""
Written in the stars. The chick is at the telescope when one of the stars
comes loose and falls, over the brow of the hill. They find it in the grass,
gone dim. The robot picks it up; it is small, and warm. They throw it back,
and there it is, the eye of a chick made of stars.
"""
from kit import *
import paint
G = .15
s = start(eye=.85, world=rgb('#1c1a4a'), strength=.55, fstop=.016, tall=5.0, exposure=.35)
skym = mat('#000000', 1, glow='#ffffff', power=1.0, image=paint.sky()); nt = skym.node_tree; p = nt.nodes[skym['p']]
img = next(n for n in nt.nodes if n.type == 'TEX_IMAGE'); nt.links.new(img.outputs[0], p.inputs['Emission Color'])
k_ = 34 / FAR; W_, H_ = WIDE * k_ * 1.02, 5.0 * k_ * 1.02; z0 = .85 + (0 - .85) * k_
mesh([(-W_ / 2, 20, z0), (W_ / 2, 20, z0), (W_ / 2, 20, z0 + H_), (-W_ / 2, 20, z0 + H_)], [(0, 1, 2, 3)], skym, smooth=False, uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
def ground(x, y): return G - .02 * (x * .5) ** 2 + .028 * math.sin(x * 1.7 + 1) * (y > 0) * min(1, y) - .05 * max(0, y - .5) ** 1.5 + .012 * math.sin(x * 5 + y * 3) * min(1, abs(y))
soil = mat('#1d2a1a', 1, bump=.6, grain=20)
sheet(lambda u, v: ((u - .5) * 12, -3.4 + v * 7.7, ground((u - .5) * 12, -3.4 + v * 7.7) - .004), 160, 90, soil)
# grass, blade by blade, shorter where they walk
g = np.random.default_rng(3); n = 62000; X = g.uniform(-4.2, 4.2, n); Y = g.uniform(-2.9, 1.9, n) ; keep = g.random(n) < np.clip(1.25 - np.abs(Y + .4) * .22, .3, 1); X, Y = X[keep], Y[keep]; n = len(X)
path = np.exp(-((Y - 0) / .22) ** 2); H = g.uniform(.05, .13, n) * (1 - .84 * path) * np.where(Y < -.3, .72, 1) * (1 + .8 * np.clip(Y - .35, 0, .8)); A = g.uniform(0, TAU, n); B = g.normal(.35, .25, n) * H
Z = np.array([ground(a, b) for a, b in zip(X, Y)]); w = .0045
base = np.c_[X, Y, Z]; side = np.c_[np.cos(A), np.sin(A), 0 * A] * w; lean = np.c_[-np.sin(A), np.cos(A), 0 * A] * B[:, None]
v = np.stack([base - side, base + side, base + lean * .3 + [0, 0, 1] * H[:, None] * .6 - side * .7, base + lean * .3 + [0, 0, 1] * H[:, None] * .6 + side * .7, base + lean + [0, 0, 1] * H[:, None]], 1).reshape(-1, 3)
mesh(v, [q for k in range(0, n * 5, 5) for q in ((k, k + 1, k + 3, k + 2), (k + 2, k + 3, k + 4))], mat('#4d7a3a', .6, soft=.2, mottle=.7, grain=1.6))
for k in range(46):
    x, y = g.uniform(-3.3, 3.3), g.uniform(-.9, 1.1); h = g.uniform(.07, .12)
    rod(.003, h, mat('#4d7a3a', .7), at=(x, y, ground(x, y) + h / 2), seg=6, bevel=.0005); ball(.012, mat(('#F4EFE0', '#C9B6FF', '#FFD98A')[k % 3], .6, glow='#BFB4FF', power=.12), at=(x, y, ground(x, y) + h), squash=(1, 1, .6), seg=8)
for x, y, h in ((-3.1, 2.0, 1.0), (-2.65, 2.3, .8), (2.75, 2.2, .95), (3.25, 1.9, 1.15), (-3.5, 2.4, 1.2)):
    for k in range(5): rod(h * (.30 - k * .052), h * .30, mat('#16281f', .9, bump=.8, grain=30), at=(x, y, ground(x, y) + h * (.2 + k * .17)), r2=h * .02, seg=16, bevel=.002)
# the telescope, brass, on its legs, and a crate to reach it from
brass, dark = mat('#D9A441', .22, 1, bump=.08, grain=40), mat('#3a2418', .5, coat=.4)
TX = -.18; ty = .10; top = Vector((TX, ty, G + .30))
for a in (.4, 2.4, 4.6): wire([top, (TX + .15 * math.cos(a), ty + .13 * math.sin(a), G - .01)], .010, dark, None, False)
ball(.026, brass, at=top, seg=16); tube = empty(at=top + Vector((0, 0, .02)))
for r_, l_, at_ in ((.036, .26, .05), (.046, .05, .19), (.026, .10, -.12), (.032, .02, -.17)): rod(r_, l_, brass if r_ != .036 else mat('#7c2f24', .35, coat=.7), tube, (at_, 0, 0), (0, math.pi / 2, 0))
crate = box((.20, .18, .12), mat('#7a5636', .7, bump=.5, grain=14), at=(TX - .27, ty, G + .055), rot=(0, 0, .1), bevel=.008)
for z in (.03, .085): box((.206, .186, .008), dark, at=(TX - .27, ty, G + z), rot=(0, 0, .1), bevel=.001)
# the star
starm = mat('#FFE08A', .3, glow='#FFC94F', power=6); shine = knob(starm)
b = 14; pts = [((.075 if k % 2 == 0 else .036) * math.sin(k * math.pi / 5), 0, (.075 if k % 2 == 0 else .036) * math.cos(k * math.pi / 5)) for k in range(10)]
star = empty(); so = mesh([(0, -.030, 0), (0, .030, 0), *pts], [(0, 2 + k, 2 + (k + 1) % 10) for k in range(10)] + [(1, 2 + (k + 1) % 10, 2 + k) for k in range(10)], starm, star, smooth=False)
q = so.modifiers.new('b', 'BEVEL'); q.width = .010; q.segments = 3
aura = ball(.20, mist('#FFC75A', .22, 1.6, 5.0), star, seg=32); glow = lamp('POINT', (0, 0, 0), (0, 1, 0), 0, (1, .80, .45), .05); glow.parent = star; glow.rotation_euler = (0, 0, 0); glow.location = (0, -.08, .02)
trail = empty(); tm = mist('#FFD98A', .5, 5, 1.2); tr = rod(.004, 1, tm, trail, (0, 0, .5), r2=.030, seg=16, bevel=.0001); th = tm.node_tree.nodes['p'].inputs[1]
rng = random.Random(2); motes = [(ball(rng.uniform(.004, .008), glowing('#FFDC92', 8), seg=8), rng.uniform(-1, 1), rng.uniform(0, 1), rng.uniform(.4, 1)) for _ in range(26)]

bot = Robot(.47); chick = Chick(.45)
lamp('AREA', (-4.5, -3.2, 4.2), (0, 0, .3), 150, (.62, .70, 1), 1.4); lamp('AREA', (3.5, 3.2, 3.0), (0, 0, .4), 190, (.95, .55, .85), 1.5); lamp('AREA', (.5, -4.5, 2.0), (0, 0, .4), 34, (1, .82, .62), 1.2)
wash = lamp('AREA', (.8, .6, 4.4), (.3, 0, .2), 0, (1, .86, .60), .8)
LAND, REST = 1.35, .86
def pose(t):
    """2.5 falls; 3.1 lands; 4 rests; 6.4 there; 7.2 picked up; 9 thrown; 13"""
    fall = clamp((t - 2.45) / .62); 
    x = lerp(-.98, REST - .33, ease(t, 4.2, 6.2)); start_ = math.exp(-max(0, t - 3.07) * 3) * (t > 3.07); stoop = pulse(t, 6.4, 7.5, .45); lift = ease(t, 7.05, 7.8); wind = pulse(t, 8.2, 8.95, .4); up = back(t, 8.85, 9.15, 1) if t > 8.85 else 0; gaze = ease(t, 9.2, 9.7); glad = hop(t, 10.4, 10.8) + hop(t, 10.9, 11.25)
    down = ease(t, 10.2, 11.6)
    arm = track([(0, 14), (6.3, 20), (6.85, 52), (7.1, 52), (7.8, 88), (8.2, 88), (8.75, 20), (9.0, 165), (10.0, 160), (11.8, 24), (13.5, 24)], t)
    bot.pose(x, -.02, G - .01, turn=track([(0, 8), (3.0, 8), (3.3, -8), (9.2, -18), (10, -40), (14, -40)], t), walk=ease(t, 4.2, 6.2) * 7, stride=27 * pulse(t, 4.2, 6.2, .3), hop=glad * .06 + .05 * hop(t, 3.08, 3.34) + .07 * hop(t, 8.9, 9.25),
             lean=26 * stoop - 10 * wind - 5 * start_ - 5 * gaze, nod=track([(0, -20), (2.5, -20), (3.1, 6), (6.2, 8), (6.8, 22), (7.8, 6), (8.3, -8), (9.2, -30), (14, -26)], t), tilt=8 * pulse(t, 7.5, 8.4) - 8 * down * 1,
             armR=(arm, 4 + 6 * lift), armL=(14 + 50 * start_ + 40 * stoop * .6 + 26 * pulse(t, 7.4, 8.3), 6 + 24 * down), bendR=18 * (1 - clamp(up)), bendL=20, eyes=1 + .3 * lift, lids=1 if (t % 3.4) < .1 else 0, spin=t * 60, wob=start_ * 26 * math.sin(t * 28) + 8 * math.sin(t * 12) * glad)
    CX = TX - .27
    legs = [(0, CX, .01, CX, 1), (4.05, CX, 6.35, REST + .34, 7)]; cx, h, sq, _ = hops(t, legs, .10)
    off = ease(t, 4.05, 4.35); cg = sum(hop(t, a, a + .34) for a in (7.6, 9.2, 9.6, 10.4, 10.8, 11.45, 11.9)); near = ease(t, 11.4, 12.3)
    chick.pose(cx - .30 * near, lerp(ty, .0, off) - .16 * pulse(t, 4.2, 6.2, .5), G + .115 * (1 - off) - .008, turn=track([(0, 14), (3.05, 14), (3.3, -20), (6.1, -14), (6.5, -162), (9.2, -160), (9.9, -132), (14, -132)], t), hop=h + cg * .07 + .06 * hop(t, 3.1, 3.36), squash=sq,
               nod=track([(0, 4), (.8, 4), (1.4, 10), (2.3, 2), (3.0, -14), (3.4, 4), (6.3, 4), (6.7, 14), (7.4, 4), (8.6, -6), (9.2, -34), (14, -30)], t), tilt=6 * math.sin(t * 2) * pulse(t, 0, 2.4) - 10 * ease(t, 12.2, 12.8) + 12 * pulse(t, 6.6, 7.6), flap=60 * abs(math.sin(t * 17)) * (cg > 0) + 60 * start_ + 18 * h / .1, open=22 * (start_ + pulse(t, 9.1, 10.0) + (cg > 0) * .6), blink=.9 if t < 2.3 and .9 < t % 2.3 < 2 else (1 if (t % 2.8) < .1 else 0))
    tube.rotation_euler = (0, math.radians(-26 + 3 * math.sin(t * 1.1) * (t < 2.4) ), 0)
    bpy.context.view_layer.update(); hand = bot.handR.matrix_world.translation
    # where the star is
    if t < 2.45: P, sz, pw = Vector((3.2, 1.6, 3)), .01, 0
    elif t < 3.07: P, sz, pw = Vector((lerp(2.7, LAND, fall), lerp(1.1, .22, fall), lerp(1.9, G + .06, fall))), .9, 1.6
    elif t < 4.3:
        k = (t - 3.07) / 1.2; P = Vector((lerp(LAND, REST, 1 - (1 - min(k, 1)) ** 1.6), lerp(.22, -.03, min(k, 1)), G + .062 + abs(math.sin(min(k, 1) * math.pi * 3)) * .26 * (1 - min(k, 1)) ** 1.7)); sz = 1; pw = lerp(1.3, .20, ease(t, 3.1, 4.3))
    elif t < 7.05: P, sz, pw = Vector((REST, -.03, G + .062)), 1, .15 + .09 * math.sin(t * 4)
    elif t < 9.0: P, sz, pw = Vector((REST, -.03, G + .062)).lerp(hand + Vector((.05, -.03, .03)), ease(t, 7.05, 7.3)), 1, lerp(.2, 1.15, ease(t, 7.1, 8.2)) + .08 * math.sin(t * 6)
    else: q_ = t - 9.0; P, sz, pw = hand.lerp(Vector((REST + .55, .25, 5)), clamp(q_ * 1.25) ** 1.1), .95, 1.8
    if t > 10.2: P, pw = Vector((0, 0, -3)), 0
    star.location = P; star.scale = (max(sz, .01),) * 3; star.rotation_euler = (.1, track([(3.07, -9), (4.3, .28), (7.05, .28), (7.6, 0), (9, 0), (10, 9)], t), .3 * math.sin(t * 2) * lift); shine.default_value = 5.5 * pw + .25; glow.data.energy = 7.5 * pw; aura.scale = (.25 + .75 * min(pw, 1.2),) * 3
    fly = pulse(t, 2.45, 3.12, .06) + pulse(t, 9.03, 9.75, .08); trail.location = P; dirn = Vector((1.35, .9, 1.7)) if t < 5 else Vector((-.25, 0, -1)); trail.rotation_mode = 'QUATERNION'; trail.rotation_quaternion = dirn.to_track_quat('Z', 'Y'); trail.scale = (1, 1, max(.01, .9 * fly)); th.default_value = .55 * clamp(fly)
    for o, a, u, s_ in motes:
        q_ = t - 9.1 - u * .6; o.location = (REST + a * .28 + .03 * math.sin(q_ * 4 + a * 9), -.05 + a * .1, max(G + .03, G + .72 - q_ * .34 * s_)) if q_ > 0 else (0, 0, -2); o.scale = (max(.01, 1 - ease(q_, .9, 2.2)) if q_ > 0 else .01,) * 3
    wash.data.energy = 120 * ease(t, 9.7, 10.6)
film('night', pose, 13, [bot, chick], [star, trail, tube, aura, *(m[0] for m in motes)], [shine, glow.data, wash.data, th], strip=.80, reach=lambda t: (-1.4, 2.7) if 2.3 < t < 4.4 or 8.8 < t < 11.2 else (-.7, .3))
