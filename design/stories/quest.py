"""
The quest. An explorer comes over the map, shades their eyes, and sees it: the
X. Three spadefuls; the third goes clunk. The chest comes up by itself, the
lid flies open, and so does the explorer's hat, which they are far too happy
to notice until it comes down again.
"""
from folk import *
import paint

G = .15
s = start(eye=3.0, world=rgb('#fff0d2'), strength=.16, fstop=.06, tall=5.0, look='AgX - High Contrast', exposure=.05)
X_AT, SPOT, DIG = 1.12, -.62, .66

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
    a, r = u * TAU, v; q = .24 * r
    return (X_AT + q * math.cos(a) * 1.15, -.05 + q * math.sin(a), G + .07 * math.exp(-(r * 1.9) ** 2) * (1 + .3 * math.sin(a * 3) * r) - .004)
sheet(heap, 48, 16, sandm)
rng = random.Random(3); grains = []
for k in range(72): grains.append((ball(rng.uniform(.006, .014), sandm, seg=8), 5.98 + (k % 3) * .9 + rng.uniform(0, .10), rng.uniform(.0, .75), rng.uniform(.7, 1.35), rng.uniform(-.45, .3)))
# the chest: planks and iron, with a lid that is hinged at the back
plank = mat('#ffffff', .6, image=paint.wood(1024, 512, 5, (128, 76, 40), (62, 34, 18), 5), bump=.3, coat=.2); iron = mat('#4A4448', .4, .9, bump=.3, grain=30); gold = mat('#F2B632', .2, 1, glow='#FFB020', power=.25)
chest = empty(); LW, LD, LH = .40, .25, .16
box((LW, LD, LH), plank, chest, (0, 0, LH / 2), bevel=.008); lid = empty(chest, (0, LD / 2, LH))
sheet(lambda u, v: ((v - .5) * LW, -LD / 2 - LD / 2 * math.cos(u * math.pi) , .105 * math.sin(u * math.pi)), 24, 6, plank, lid).modifiers.new('s', 'SOLIDIFY').thickness = .012
for q in (-1, 1): mesh([(q * LW / 2, -LD / 2, 0)] + [(q * LW / 2, -LD / 2 - LD / 2 * math.cos(k * math.pi / 14), .105 * math.sin(k * math.pi / 14)) for k in range(15)], [(0, k, k + 1) for k in range(1, 15)], plank, lid, smooth=False)
for x in (-.155, 0, .155):
    box((.030, LD + .012, LH + .004), iron, chest, (x, 0, LH / 2), bevel=.003)
    sheet(lambda u, v: (x + (v - .5) * .030, -LD / 2 - (LD / 2 + .006) * math.cos(u * math.pi), .112 * math.sin(u * math.pi)), 24, 2, iron, lid).modifiers.new('s', 'SOLIDIFY').thickness = .006
box((.055, .02, .06), gold, chest, (0, -LD / 2 - .008, LH - .02), bevel=.006)
for k in range(70): q = rng.uniform(-.17, .17), rng.uniform(-.10, .10); rod(.024, .006, gold, chest, (*q, LH - .006 + .055 * (1 - (q[0] / .2) ** 2) * (1 - (q[1] / .13) ** 2)), (rng.uniform(-.6, .6), rng.uniform(-.6, .6), 0), seg=18, bevel=.001)
glowm = lamp('POINT', (0, -.02, LH + .10), (0, 0, 0), 0, (1, .74, .30), .06); glowm.parent = chest; glowm.rotation_euler = (0, 0, 0)
coins = [(rod(.024, .006, gold, seg=18, bevel=.001), 9.98 + rng.uniform(0, .25), rng.uniform(-.42, .42), rng.uniform(-.55, -.15), rng.uniform(1.0, 1.7), rng.uniform(5, 14)) for _ in range(18)]
sparkm = glowing('#FFE08A', 7); sparks = [(ball(rng.uniform(.005, .010), sparkm, seg=8), rng.random(), rng.uniform(-.26, .26), rng.uniform(-.1, .1)) for _ in range(22)]
# the spade, held a third of the way down
spade = empty(); steelm = mat('#9AA3AB', .3, 1, bump=.15); haft = mat('#8A5A30', .6, bump=.3); rod(.0085, .34, haft, spade, (.07, 0, 0), (0, math.pi / 2, 0)); rod(.0085, .07, haft, spade, (-.10, 0, 0), (math.pi / 2, 0, 0))
sheet(lambda u, v: (.23 + v * .13, (u - .5) * .10 * (1 - .75 * v ** 4), .012 * (2 * u - 1) ** 2), 14, 12, steelm, spade).modifiers.new('s', 'SOLIDIFY').thickness = .005

TALL = .55
who = Person(TALL, skin='#E8B48A', hair='#6A3A1E', shirt='#7E8C46', pants='#B79A68', shoes='#5A3218', hat='#9A6434', pack='#8A4E22', belt='#4A2C18', scarf='#C4452E', big=1.16)
# footprints, which are part of the map once they are made
inkm = mat('#7A5230', .95); prints = []
CYC = 4 * (THIGH + SHIN) * TALL * math.sin(math.radians(27))
for k in range(18):
    x = -2.45 + k * CYC / 2
    if x > DIG - .1: break
    e = empty(at=(x, -.02 + (.034 if k % 2 else -.034), G + .013)); ball(.030, inkm, e, (.012, 0, 0), (1, .62, .05), 14); ball(.018, inkm, e, (-.030, 0, 0), (1, .8, .08), 12); prints.append((e, x))
rose = lamp('AREA', (-7.5, -4.0, 4.4), (0, .3, .2), 1500, (1, .80, .54), 1.0)
lamp('AREA', (4.5, -2, 3.5), (0, .3, .2), 90, (.70, .84, 1), 3)
lamp('AREA', (0, -1, 7), (0, 4.8, 3), 330, (1, .92, .78), 4)

# A card hangs .78 above the foot of the band, so nobody jumps higher than that.
def pose(t):
    """0-2.3 walks; 2.4 looks; 3.7-5 to the X; digs 5.9, 6.8, 7.7 clunk; 8.6 it rises; 10 open; joy; 15"""
    a, b = clamp(t / 2.35), clamp((t - 3.65) / 1.45); a = a * (1.25 - .25 * a ** 4) if a < 1 else 1; b = ease(b, 0, 1)
    x = lerp(lerp(-2.75, SPOT, a), DIG, b); stride = 27 * (pulse(t, -.5, 2.45, .35) + pulse(t, 3.6, 5.15, .3))
    see = pulse(t, 2.55, 3.65, .25); found = hop(t, 3.28, 3.52); on = pulse(t, 5.15, 8.15, .25); s_ = max(clamp(1 - abs(t - q) / .30) for q in (5.85, 6.75, 7.65)); heave = max(pulse(t, q, q + .55, .2) for q in (5.95, 6.85)); clunk = math.exp(-max(0, t - 7.68) * 5) * (t > 7.68)
    away = .16 * ease(t, 8.45, 8.9); wow = pulse(t, 10.0, 10.8, .12); up = ease(t, 10.6, 10.85); joys = (10.75, 11.35, 11.95, 12.55); joy = sum(hop(t, q, q + .5) for q in joys); end = ease(t, 13.2, 13.8)
    jar = math.sin(t * 55) * clunk
    armR = (track([(0, 62), (2.4, 62), (2.8, 62), (3.6, 62), (5.0, 60), (5.3, 58), (8.0, 58), (8.4, 20), (14, 20)], t) - 26 * s_ + 34 * heave, 6)
    armL = (track([(0, 10), (5.0, 10), (5.3, 50), (8.0, 50), (8.4, 20), (14, 20)], t) - 24 * s_ + 30 * heave + 20 * math.sin(t * 9) * (stride > 3) , 6)
    if see > .01: armL = (lerp(armL[0], 142, see), lerp(6, -14, see))
    if t > 8.5: w = 16 * math.sin(t * 15) * (joy > 0); armR = (20 + 40 * pulse(t, 8.7, 10.1) + 135 * up * (1 - .25 * end) + w, 10 + 22 * up); armL = (20 + 30 * pulse(t, 8.7, 10.1) + 138 * up * (1 - .25 * end) - w, 10 + 22 * up)
    who.pose(x - away - .05 * wow, -.02, G, turn=track([(0, -14), (2.4, -14), (2.7, -30), (3.5, -30), (3.7, -12), (8.4, -12), (8.8, -22), (10.6, -22), (11.0, -52), (15, -46)], t), gone=x + 3, stride=stride, armR=armR, armL=armL, full=27, hop=joy * .045 + .03 * found + .03 * hop(t, 10.02, 10.3), bendR=lerp(18, 60, see * 0) + 12 * on, bendL=lerp(20, 96, see) + 14 * on,
             lean=on * 20 + 16 * s_ - 14 * heave - 12 * wow + 2 * jar + 12 * pulse(t, 8.9, 9.9) - 4 * up, nod=10 * on + 8 * pulse(t, 8.6, 9.9) - 10 * up + 8 * end - 5 * see, twist=-14 * heave + 3 * jar, crouch=10 * on + 14 * s_ + 24 * max([0] + [clamp(1 - abs(t - q) / .12) for q in joys]) * (joy == 0 or True) * (t > 10.6) + 10 * pulse(t, 8.9, 9.9), tilt=6 * see * math.sin(t * 4) + 8 * end, look=20 * end - 10 * see, blink=1 if (t % 3.1) < .1 else (.5 * see), tuck=44 * clamp(joy))
    bpy.context.view_layer.update(); hand = who.handR.matrix_world.translation
    ang = math.radians(track([(0, 132), (5.0, 132), (5.35, -48), (8.0, -48), (8.3, -84), (15, -84)], t) - 16 * s_ + 34 * heave) + .06 * jar
    stuck = ease(t, 8.05, 8.4); spade.location = hand.lerp(Vector((DIG - .36, .12, G + .22)), stuck) + Vector((0, 0, 0)); spade.rotation_euler = (0, -ang + .05 * math.sin(t * 40) * math.exp(-max(0, t - 8.4) * 6) * (t > 8.4), 0)
    # the hat: up with the lid, and down again in its own time
    f = clamp((t - 10.05) / 1.95); who.hat.location = (-.004, 0, .135 + 1.0 * 4 * f * (1 - f) * (1 - .25 * f)); who.hat.rotation_euler = (.5 * math.sin(f * math.pi), .35 * math.sin(f * TAU), f * TAU * 2 if f < 1 else 0)
    for e, px in prints: e.scale = (1, 1, 1) if x > px + .10 or t > 5.2 else (.001,) * 3
    rise = back(t, 8.55, 9.45, 1.1) if t > 8.55 else 0; shake = math.sin(t * 46) * (pulse(t, 8.5, 9.2, .1) + pulse(t, 9.55, 10.0, .1))
    chest.location = (X_AT, .0, G - .34 + .345 * rise); chest.rotation_euler = (.0, .025 * shake, -.22 + .02 * shake)
    o_ = back(t, 9.98, 10.3, 1.4) if t > 9.98 else .05 * pulse(t, 9.6, 9.98, .1) * (1 + math.sin(t * 40)); lid.rotation_euler = (-1.75 * o_, 0, 0); on_ = ease(t, 9.98, 10.3); glowm.data.energy = 5.5 * on_ * (1 + .12 * math.sin(t * 5) * (t < 14.4)) + 1.2 * pulse(t, 9.6, 10.0, .1)
    for o, st, vx, vz, vy in grains:
        q = max(0, t - st); z = G + .06 + vz * q - 2.6 * q * q; T = (vz + math.sqrt(vz * vz + 4 * 2.6 * .052)) / 5.2
        o.location = (X_AT - .04 + vx * min(q, T), -.05 + vy * min(q, T), max(z, G + .008) if q < T else G + .008) if t > st else (X_AT, 0, G - .1)
    for o, st, vx, vy, vz, w in coins:
        q = max(0, t - st); T = (vz + math.sqrt(vz * vz + 4 * 2.4 * .2)) / 4.8; p = min(q, T); o.location = (X_AT + vx * p, -.06 + vy * p, max(G + .006, G + .2 + vz * p - 2.4 * p * p)) if t > st else (X_AT, 0, G - .2); o.rotation_euler = (p * w, p * w * .6, vx * 3) if q < T else (0, 0, vx * 3)
    for o, u, px, py in sparks: q = ((t - 10.2) * .42 + u) % 1; o.location = (X_AT + px * (1 + q), py - .02, G + .2 + q * .50) if t > 10.2 + u else (0, 0, -1); o.scale = (max(.01, math.sin(q * math.pi)),) * 3
film('quest', pose, 15, [who], [chest, lid, spade, *(q[0] for q in (*grains, *coins, *sparks))], [glowm.data], strip=.92, pad=(.45, .5), reach=lambda t: (-2.7, .75) if t < 5.2 else (DIG - .55, X_AT + 1.0), bare=15, stay=[e for e, _ in prints])
