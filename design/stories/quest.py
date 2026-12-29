"""
The quest. The robot is running down: its key is gone. It slows and stops in
the middle of the map, eyes going out. The chick knocks; nobody home. So it
follows the dotted line to the X, digs, and there is the key. Wound up again,
the robot leaps for joy.
"""
from kit import *
import paint

G = .15
s = start(eye=3.0, world=rgb('#fff0d2'), strength=.16, fstop=.06, tall=5.0, look='AgX - High Contrast', exposure=.05)
X_AT, STOP = 1.12, -.62

def ink(d, per, w, h):
    X = lambda x: w / 2 + x * per
    Y = lambda y: h - (y + 1.4) * per          # y along the sheet from its near edge
    r = random.Random(5)
    # the dotted line to the X, and the X
    pts = [(-.30 + k * .115, -.06 + .16 * math.sin(k * .8)) for k in range(11)]
    for (a, b), (c, e) in zip(pts, pts[1:]): d.line([X(a + .02), Y(b * 1.0), X(c - .045), Y(e)], fill=235, width=15)
    for q in (1, -1):
        d.line([X(X_AT - .26), Y(-.05 - q * .46), X(X_AT + .26), Y(-.05 + q * .46)], fill=254, width=46)
    def mount(x, y, z):
        d.line([X(x - z), Y(y), X(x - z * .3), Y(y + z * 1.5), X(x), Y(y + z * 1.0), X(x + z * .3), Y(y + z * 1.9), X(x + z), Y(y)], fill=210, width=9, joint='curve')
        for k in range(5): d.line([X(x + z * (.36 + k * .1)), Y(y + z * (1.6 - k * .28)), X(x + z * (.30 + k * .1)), Y(y + z * (1.1 - k * .22))], fill=150, width=5)
    for x, y, z in ((-2.9, .5, .34), (-2.2, 1.3, .42), (2.6, 1.0, .4), (3.2, .1, .3), (-1.4, 2.0, .3), (.5, 1.9, .32)): mount(x, y, z)
    # a coast wandering off up the sheet
    x, y, line = -5.5, 4.6, []
    while x < 5.6: x += .05; y += r.uniform(-.09, .09) + (4.8 - y) * .04; line.append((X(x), Y(y)))
    for k in range(4): d.line([(a, b + k * 26) for a, b in line], fill=210 - k * 48, width=9 - k * 2)
    for _ in range(50):
        a, b = r.uniform(-5, 5), r.uniform(5.3, 8.4); q = r.uniform(.07, .15)
        d.arc([X(a - q), Y(b + q * .5), X(a), Y(b - q * .5)], 180, 360, fill=95, width=5); d.arc([X(a), Y(b + q * .5), X(a + q), Y(b - q * .5)], 180, 360, fill=95, width=5)
    # the rose
    cx, cy, R = X(1.45), Y(7.55), .34 * per
    for q in (1, .86, .3): d.ellipse([cx - R * q, cy - R * q, cx + R * q, cy + R * q], outline=190, width=5)
    for k in range(16):
        a = k * math.pi / 8; q = R * (1.22 if k % 4 == 0 else .8 if k % 2 == 0 else .5); p = R * .13
        d.polygon([(cx + q * math.sin(a), cy - q * math.cos(a)), (cx + p * math.sin(a + .8), cy - p * math.cos(a + .8)), (cx, cy)], fill=215)
        d.line([(cx + q * math.sin(a), cy - q * math.cos(a)), (cx + p * math.sin(a - .8), cy - p * math.cos(a - .8))], fill=215, width=4)
tex = paint.map_paper(h=4300, drawings=ink)
R, Y0 = 1.5, 3.4
def sweep(u, v):
    """The sheet lies flat, then curves up into the wall behind."""
    x = (u - .5) * 4096 / 340; a = v * 4300 / 340 - 1.4
    lump = .010 * math.sin(x * 2.1 + a * 1.3) + .008 * math.sin(x * 4.7 - a * 3.1) + .006 * math.sin(a * 7 + x)
    fold = -.012 * math.exp(-((x + 1.72) / .03) ** 2) - .012 * math.exp(-((x - 1.9) / .03) ** 2)
    if a < Y0: return (x, a, G + lump * min(1, abs(a) * .8 + .2) + fold)
    b = a - Y0; q = b / R
    if q < math.pi / 2: return (x, Y0 + R * math.sin(q), G + R - R * math.cos(q) + lump)
    return (x, Y0 + R + lump, G + R + b - R * math.pi / 2)
sheet(sweep, 420, 260, mat('#ffffff', .82, image=tex, bump=.22, grain=16))

# mountains and pines cut from the same paper, standing up like a pop-up book
card = mat('#C99C5E', .85, bump=.3, grain=20, mottle=.45); snow = mat('#F3E6C8', .85, bump=.2, grain=20)
def peak(x, y, w, h):
    v = [(-w, 0, 0), (0, -.10 * w / .3, h), (w, 0, 0), (0, -.55 * w, 0)]
    mesh([(a + x, b + y, c + G) for a, b, c in v], [(0, 3, 1), (3, 2, 1), (0, 1, 2)], card, smooth=False)
    t = .68; q = [(-w * (1 - t), 0, h * t), (0, 0, h), (w * (1 - t), 0, h * t), (0, -.55 * w * (1 - t) - .10 * w / .3 * t, h * (t - .10))]
    mesh([(a + x, b + y - .012, c + G + .004) for a, b, c in q], [(0, 3, 1), (3, 2, 1)], snow, smooth=False)
for a in ((-1.45, 1.6, .36, .50), (-1.95, 1.9, .42, .66), (-2.6, 1.3, .36, .5), (.35, 2.3, .40, .56), (.95, 2.5, .46, .72), (1.75, 1.7, .34, .5), (2.7, 1.5, .42, .62), (3.2, 1.9, .4, .5)): peak(*a)
green = mat('#6E7A3C', .85, bump=.3, mottle=.4, grain=18)
for x, y, h in ((-.62, 1.8, .34), (-.32, 2.0, .42), (-1.0, 2.2, .36), (2.2, 1.1, .34), (2.42, 1.3, .28), (1.35, 2.0, .3), (-3.0, .8, .3)):
    for k in range(3): rod(h * (.34 - k * .08), h * .42, green, at=(x, y, G + h * (.26 + k * .25)), r2=.002, seg=7, bevel=.001)
    rod(.012, h * .2, card, at=(x, y, G + h * .05), seg=8)

# sand where the X is, and what flies out of it
sandm = mat('#D8B476', .95, bump=.8, grain=60, mottle=.3)
def heap(u, v):
    a, r = u * TAU, v; q = .19 * r
    return (X_AT + q * math.cos(a) * 1.15, -.05 + q * math.sin(a), G + .07 * math.exp(-(r * 1.9) ** 2) * (1 + .3 * math.sin(a * 3) * r) - .004 + (r < .001) * 0)
mound = sheet(heap, 48, 16, sandm)
rng = random.Random(3); grains = []
for k in range(64):
    r = rng.uniform(.005, .012); o = ball(r, sandm, seg=8)
    grains.append((o, 6.6 + (k // 8) * .22 + rng.uniform(0, .08), rng.uniform(-.75, -.1) if k % 5 else rng.uniform(.1, .4), rng.uniform(.7, 1.35), rng.uniform(-.45, .3)))

bot = Robot(.60, key=False); chick = Chick(.58); gold = Key(mat('#F2B632', .2, 1, glow='#FFB020', power=.12), .86)
rose = lamp('AREA', (-7.5, -4.0, 4.4), (0, .3, .2), 1500, (1, .80, .54), 1.0)
lamp('AREA', (4.5, -2, 3.5), (0, .3, .2), 90, (.70, .84, 1), 3)
lamp('AREA', (0, -1, 7), (0, 4.8, 3), 330, (1, .92, .78), 4)

def pose(t):
    # running down: long steps, shorter, none
    k = 1 - (1 - clamp(t / 3.0)) ** 1.7; x = lerp(-2.7, STOP, k)
    dead = ease(t, 2.3, 3.2); alive = back(t, 12.0, 12.45, 2.4) if t > 12 else 0; down = dead * (1 - clamp(alive))
    flick = 1 - dead * (.94 + .06 * math.sin(t * 40) * (t < 3.6))
    eyes = flick if t < 12 else lerp(.06, 1.15, ease(t, 11.9, 12.15)) * (1 - .5 * (12.2 < t < 12.28))
    knock = math.exp(-(t - 4.35) * 5) * math.sin((t - 4.35) * 26) * 5 if t > 4.35 else 0
    wind = ease(t, 10.9, 12.2); shake = math.sin(t * 60) * 1.3 * pulse(t, 11.2, 12.1, .15)
    joy = sum(hop(t, a, a + .5) for a in (12.7, 13.4)) + .5 * hop(t, 14.1, 14.45)
    air = clamp(joy * 2); up = ease(t, 12.5, 12.8) * (1 - .35 * ease(t, 14.4, 15.0))
    bot.pose(x, 0, G, turn=-32 - 18 * ease(t, 12.2, 12.6), walk=k * 9, stride=30 * (1 - ease(t, 1.6, 2.9)), hop=joy * .15,
             nod=26 * down + knock * .5 - 10 * up, lean=9 * down + knock + shake, tilt=7 * down, look=0 if t < 14.4 else 18 * ease(t, 14.4, 14.9),
             armR=(8 + 10 * (1 - down) + 142 * up + 10 * math.sin(t * 14) * up * (t < 14.4), 6 + 20 * up), armL=(8 + 10 * (1 - down) + 150 * up - 10 * math.sin(t * 14) * up * (t < 14.4), 6 + 20 * up),
             bendR=20 * (1 - down), bendL=20 * (1 - down), eyes=eyes, lids=.75 * down, squash=.05 * down - .05 * air + .08 * sum(hop(t, a, a + .16) for a in (12.56, 13.2, 13.9)), wob=knock * 2 + shake * 4 + math.sin(t * 17) * 8 * air)
    # the chick
    legs = [(0, -1.75, 2.4, .10, 6), (3.55, .10, 4.1, STOP + .36, 1), (5.2, STOP + .36, 6.5, X_AT - .25, 4), (8.75, X_AT - .25, 10.5, STOP - .30, 6)]
    cx, h, sq, way = hops(t, legs, .11)
    face = track([(0, -18), (2.5, -18), (2.9, -165), (4.9, -165), (5.2, -14), (8.5, -14), (8.75, -166), (10.45, -166), (10.7, -10), (12.2, -10), (12.7, -40), (16, -40)], t)
    front = -.34 * ease(t, 9.2, 9.8) * (1 - ease(t, 10.2, 10.7)) - .02
    dig = pulse(t, 6.6, 8.3, .2); peck = hop(t, 4.2, 4.42) + hop(t, 4.55, 4.75)
    look = 14 * math.sin(t * 2) * pulse(t, 3.0, 3.6) - 25 * pulse(t, 4.85, 5.2, .1)
    push = ease(t, 10.65, 10.85); crank = pulse(t, 10.9, 12.15, .15)
    glad = sum(hop(t, a, a + .36) for a in (12.45, 12.95, 13.45, 13.95))
    chick.pose(cx + .035 * push - .06 * ease(t, 12.2, 12.6), front, G, turn=face, hop=h + glad * .10, squash=sq + .05 * peck, tilt=(16 * pulse(t, 3.0, 3.5) + 12 * math.sin(t * 13) * crank),
               lean=22 * dig + 14 * peck, nod=24 * dig + 18 * peck - 22 * pulse(t, 8.3, 8.7, .1) - 14 * ease(t, 12.3, 12.7) + 6 * math.sin(t * 13) * crank, look=look + 22 * ease(t, 14.3, 14.8), scratch=dig * 55 * math.sin(t * 24),
               flap=(60 * abs(math.sin(t * 16)) if glad or dig else 0) + 25 * h / .11, open=22 * (glad > 0) + 10 * pulse(t, 3.1, 3.5, .1), blink=1 if (t % 2.7) < .10 else 0)
    # the key: under the sand, up in the air, in the beak, in the back
    bpy.context.view_layer.update()
    gold.root.rotation_mode = 'XYZ'
    if t < 8.62:
        a = clamp((t - 8.18) / .44); rise = 4 * a * (1 - a) * .30
        gold.root.location = (lerp(X_AT + .02, X_AT + .015, a), -.10, G - .05 + rise + .17 * a); gold.root.rotation_euler = (a * 7, -1.2 * a, .4 + a * 5.0)
    elif t < 10.86:
        m = chick.beak.matrix_world @ Matrix.Translation((.055 + .10, 0, 0)); f = 1 if t > 10 else 1
        gold.root.location = m.translation; gold.root.rotation_euler = (math.radians(90) * (1 - ease(t, 10.5, 10.8)), 0, math.radians(face) + (0 if t > 10.5 else 0))
    else:
        m = bot.body.matrix_world @ Matrix.Translation((-.15, 0, .2)); gold.root.location = m.translation
        e = m.to_euler(); gold.root.rotation_euler = (e.x + wind * 20 + max(0, t - 12.2) * -2.2 * (1 - .5 * ease(t, 13, 16)), e.y, e.z)
    for o, a, vx, vz, vy in grains:
        q = t - a
        if q < 0 or q > .9 and False: o.location = (X_AT, -.02, G - .06)
        else:
            q = max(q, 0); z = G + .06 + vz * q - 2.6 * q * q
            if z < G + .008: q = (vz + math.sqrt(vz * vz + 4 * 2.6 * .052)) / 5.2; z = G + .008
            o.location = (X_AT - .04 + vx * q, -.05 + vy * q, z)
    mound.scale = (1, 1, 1)
film('quest', pose, 15.5, [bot, chick], [gold.root, *(g[0] for g in grains)], strip=.92, pad=(.3, .75), reach=lambda t: (X_AT - .7, X_AT + .8) if 6.4 < t < 9.6 else (9, -9))
