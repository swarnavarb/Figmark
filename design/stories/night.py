"""
Written in the stars. A telescope on a hill follows them as they come out, one
after another, and joins them up; it gets to where the sixth ought to be, and
there is nothing there. Then one falls. It comes down over the brow, lost, and
goes right round the telescope, which cannot keep up, and away again: up, to
the only place that was empty. What happens overhead is in stars.py.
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
# the star
starm = mat('#FFE08A', .3, glow='#FFC94F', power=6); shine = knob(starm)
b = 14; pts = [((.075 if k % 2 == 0 else .036) * math.sin(k * math.pi / 5), 0, (.075 if k % 2 == 0 else .036) * math.cos(k * math.pi / 5)) for k in range(10)]
star = empty(); so = mesh([(0, -.030, 0), (0, .030, 0), *pts], [(0, 2 + k, 2 + (k + 1) % 10) for k in range(10)] + [(1, 2 + (k + 1) % 10, 2 + k) for k in range(10)], starm, star, smooth=False)
q = so.modifiers.new('b', 'BEVEL'); q.width = .010; q.segments = 3
aura = ball(.20, mist('#FFC75A', .22, 1.6, 5.0), star, seg=32); glow = lamp('POINT', (0, 0, 0), (0, 1, 0), 0, (1, .80, .45), .05); glow.parent = star; glow.rotation_euler = (0, 0, 0); glow.location = (0, -.08, .02)
trail = empty(); tm = mist('#FFD98A', .5, 2.6, 2.2); tr = rod(.034, 1, tm, trail, (0, 0, .5), r2=.002, seg=16, bevel=.0001); th = tm.node_tree.nodes['p'].inputs[1]
rng = random.Random(2); motes = [(ball(rng.uniform(.004, .008), glowing('#FFDC92', 8), seg=8), rng.uniform(-1, 1), rng.uniform(0, 1), rng.uniform(.4, 1)) for _ in range(26)]

lamp('AREA', (-4.5, -3.2, 4.2), (0, 0, .3), 150, (.62, .70, 1), 1.4); lamp('AREA', (3.5, 3.2, 3.0), (0, 0, .4), 190, (.95, .55, .85), 1.5); lamp('AREA', (.5, -4.5, 2.0), (0, 0, .4), 34, (1, .82, .62), 1.2)
wash = lamp('AREA', (.8, .6, 4.4), (.3, 0, .2), 0, (1, .86, .60), .8)
# where the star goes while it is down here: over the brow, along the grass, right round the telescope, and off up again
WAY = [(5.9, 2.9, .9, 1.5), (6.25, 1.75, .3, .60), (6.6, 1.05, -.15, .30), (7.0, .45, -.42, .34), (7.4, -.25, -.50, .24), (7.8, -.95, -.20, .40), (8.15, -.75, .42, .58), (8.5, -.05, .50, .44), (8.85, .62, .20, .62), (9.2, .95, .15, 1.35), (9.6, 1.1, .1, 2.6)]
def where(t):
    t = clamp(t, 5.9, 9.6); k = max(i for i, w in enumerate(WAY[:-1]) if w[0] <= t); p = [Vector(WAY[clamp(i, 0, len(WAY) - 1)][1:]) for i in (k - 1, k, k + 1, k + 2)]; u = (t - WAY[k][0]) / (WAY[k + 1][0] - WAY[k][0])
    return .5 * ((2 * p[1]) + (p[2] - p[0]) * u + (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]) * u * u + (3 * p[1] - p[0] - 3 * p[2] + p[3]) * u ** 3)
SKY = [(0, .55, 3.7), (.9, .55, 3.7), (1.6, .85, 3.9), (2.3, 1.1, 3.6), (3.0, 1.4, 3.8), (3.7, 1.65, 3.5), (4.4, 1.95, 3.9), (4.95, 1.95, 3.9), (5.15, -1.6, 4.1), (5.9, 2.9, 2.4)]
def pose(t):
    """to 3.7 it follows the stars as they come out; 4.4 none there; 5 one falls; 6-9.2 down here; 10 it is the sixth; 13"""
    look_ = Vector((track([(a, b) for a, b, _ in SKY], t), .9, track([(a, c) for a, _, c in SKY], t))) if t < 5.9 else where(t - .10) if t < 9.35 else Vector((lerp(1.1, 1.95, ease(t, 9.35, 10)), .5, lerp(2.4, 3.9, ease(t, 9.35, 10))))
    d = look_ - tube.location; yaw = math.atan2(d.y, d.x); up = math.atan2(d.z, math.hypot(d.x, d.y)); start_ = math.exp(-max(0, t - 6.0) * 3) * (t > 6.0) * math.sin(t * 34) * .10
    if yaw > 2.4: yaw -= TAU
    if t > 8.0 and yaw > 0: yaw -= TAU
    yaw = clamp(yaw, -TAU - 1, 1.2); nod_ = .05 * math.sin((t - 10.2) * 9) * math.exp(-max(0, t - 10.2) * 1.4) * (t > 10.2)
    tube.rotation_euler = (0, -clamp(up, -.15, .92) + start_ + nod_ + .02 * math.sin(t * 2.4) * (t < 5) , yaw)
    on = 5.9 < t < 9.6; P = where(t) + Vector((0, 0, G - .15)); v = where(t + .04) - where(t - .04); pw = 1.5 * on
    star.location = P if on else (0, 0, -4); star.scale = (.80,) * 3; star.rotation_euler = (.2, t * 7, .3); shine.default_value = 5.5 * pw + .25; glow.data.energy = 6.0 * pw; aura.scale = (.95,) * 3
    trail.location = P if on else (0, 0, -4); trail.rotation_mode = 'QUATERNION'; trail.rotation_quaternion = (-v if v.length > 1e-5 else Vector((0, 0, 1))).to_track_quat('Z', 'Y'); trail.scale = (1, 1, .55 * clamp(v.length * 6)) if on else (.01,) * 3; th.default_value = .55 * on
    for n, (o, a, u, s_) in enumerate(motes):                     # what it sheds, hanging where it went, then sinking
        born = 6.15 + n * .115; q_ = t - born; o.location = where(born) + Vector((a * .04, a * .03, G - .15 - .06 * q_ - .03 * q_ * q_)) if q_ > 0 else (0, 0, -4); o.location.z = max(o.location.z, G + .02); o.scale = (max(.01, 1 - ease(q_, .8, 2.6)) if q_ > 0 else .01,) * 3
    wash.data.energy = 130 * (ease(t, 10.0, 10.3) * (.55 + .45 * math.exp(-max(0, t - 10.3) * 1.2)))
film('night', pose, 13, [], [star, trail, *(m[0] for m in motes)], [shine, glow.data, wash.data, th], strip=.80, reach=lambda t: (-9, 9), stay=[tube], bare=13)
