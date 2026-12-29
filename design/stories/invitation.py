"""
The invitation. The fair, at night. The robot has a ticket and the way in is
just there; but a chick is sitting on the boards outside, with none. The robot
stops, looks at the ticket, and tears it in two. In they go together, and the
gate lights up for them.
"""
from kit import *
import paint
G = .13
s = start(eye=.78, world=rgb('#1a0f33'), strength=.35, fstop=.085, tall=4.6, exposure=.3)
GATE = 1.22
deck = paint.wood(2048, 1024, 8, (118, 76, 50), (54, 32, 24), 8)
def floor(u, v): return ((u - .5) * 16, -4 + v * 10, G)
sheet(floor, 2, 2, mat('#ffffff', .42, image=deck, bump=.25, grain=14, coat=.25), scale_uv=(2.5, 2.8))
sky = mat('#120a26', 1, glow='#241046', power=.35)
box((40, .1, 20), sky, at=(0, 16, 6), bevel=0)
warm, pink, aqua, gold_ = [glowing(c, p) for c, p in (('#FFC27A', 16), ('#FF5C9A', 14), ('#4FE0D0', 12), ('#FFDB66', 16))]
rng = random.Random(8)
# the big wheel, far off and out of focus, only its lamps showing
wheel = empty(at=(1.0, 9.5, 3.7))
iron = mat('#54345e', .5, .4)
for R in (2.5, 2.2, 1.0): ring(R, .03, iron, wheel, rot=(math.pi / 2, 0, 0), a=72, b=6)
for k in range(16):
    a = k * TAU / 16; wire([(0, 0, 0), (2.5 * math.cos(a), 0, 2.5 * math.sin(a))], .018, iron, wheel, False)
    for R in (2.5, 1.75, 1.0): ball(.055, (warm, pink, aqua, gold_)[(k + int(R * 2)) % 4], wheel, (R * math.cos(a), -.05, R * math.sin(a)), seg=10)
    box((.26, .26, .24), mat(('#D8442F', '#E9B23C', '#2FA39A', '#C45AA0')[k % 4], .4), wheel, (2.62 * math.cos(a), 0, 2.62 * math.sin(a) - .14), bevel=.05)
for sx in (-1, 1): wire([(1.0, 9.6, 3.7), (1.0 + sx * 1.6, 9.6, 0)], .06, iron, None, False)
# tents and stalls
def tent(x, y, w, h, a, b):
    A, B = mat(a, .7, bump=.15, grain=20), mat(b, .7, bump=.15, grain=20); n = 16
    for k in range(n):
        p, q = k * TAU / n, (k + 1) * TAU / n; m = A if k % 2 else B
        P = lambda r, t_, z: (x + r * math.cos(t_), y + r * math.sin(t_), z)
        mesh([P(w, p, h * .5), P(w, q, h * .5), P(w * .32, q, h * .74), P(w * .32, p, h * .74), P(.01, p, h), P(.01, q, h), P(w * .96, p, G), P(w * .96, q, G)], [(0, 1, 2, 3), (3, 2, 5, 4), (6, 7, 1, 0)], m, smooth=False)
        ball(.032, warm, at=P(w * 1.01, p, h * .5), seg=8)
tent(-2.3, 5.0, 1.25, 2.9, '#C43A3A', '#F0E2C6'); tent(3.3, 6.2, 1.4, 3.3, '#2E7F8C', '#F0E2C6'); tent(-.3, 7.4, 1.3, 2.7, '#7A3E93', '#F2C35B')
# strings of lamps and flags across the top
def swag(x0, x1, z, y, drop, n, flags):
    P = lambda k: (lerp(x0, x1, k), y, z - drop * 4 * k * (1 - k)); wire([P(k / 14) for k in range(15)], .006, mat('#2a1a22', .8), None)
    for i in range(n):
        p = P((i + .5) / n)
        if flags:
            c = mat(('#D8442F', '#E9B23C', '#2FA39A', '#C45AA0', '#EFE3C8')[(i * 3 + int(z * 7)) % 5], .75, bump=.2, grain=30, soft=.1); t_ = rng.uniform(-.3, .3)
            mesh([(p[0] - .07, p[1], p[2]), (p[0] + .07, p[1], p[2]), (p[0] + .02, p[1] + t_ * .1, p[2] - .15)], [(0, 1, 2)], c, smooth=False)
        else: ball(.030, warm, at=(p[0], p[1], p[2] - .035), seg=12)
swag(-3.8, .4, 4.02, .6, .10, 19, True); swag(.4, 3.9, 4.04, .6, .10, 16, True); swag(-4.4, 1.6, 4.40, 2.2, .16, 18, False); swag(1.6, 5, 4.40, 2.2, .14, 11, False)
for x in np.linspace(-4.5, 4.5, 26): ball(.03, (warm, gold_, pink)[int(abs(x) * 7) % 3], at=(x, 4.2 + rng.uniform(-.4, .6), .62 + rng.uniform(0, .5)), seg=8)
# the gate: two striped posts and an arch of bulbs
brass = mat('#D9A441', .25, 1); cream, red = mat('#F2E6CB', .4, coat=.5), mat('#C93430', .35, coat=.6)
lampm = glowing('#FFCE7A', 1); lampk = knob(lampm)
def post(x, y):
    for k in range(9): rod(.055, .09, (cream, red)[k % 2], at=(x, y, G + .045 + k * .09), bevel=.008)
    rod(.075, .05, brass, at=(x, y, G + .025)); ball(.07, brass, at=(x, y, G + .86))
for x, y in ((GATE - .36, .30), (GATE + .42, .30)):
    post(x, y)
    for k in range(5): ball(.030, lampm, at=(x, y - .075, G + .12 + k * .165), seg=14)
for k in range(15):
    a = math.pi * k / 14; ball(.03, lampm, at=(GATE + .03 + .39 * math.cos(a), .26, G + .92 + .34 * math.sin(a)), seg=12)
wire([(GATE + .03 + .39 * math.cos(math.pi * k / 24), .30, G + .90 + .36 * math.sin(math.pi * k / 24)) for k in range(25)], .034, red)
carpet = box((1.7, .62, .012), mat('#8E1F2B', .95, bump=.6, grain=60, sheen=.4), at=(GATE + .75, .28, G + .005), bevel=.004)
gatelight = lamp('POINT', (GATE + .03, -.15, G + .75), (0, 0, 0), 0, (1, .74, .40), .12)
# confetti lying about, and more to come
papers = [mat(c, .6, soft=.1) for c in ('#D8442F', '#E9B23C', '#2FA39A', '#C45AA0', '#F2E6CB')]
for _ in range(90): box((.028, .018, .002), papers[_ % 5], at=(rng.uniform(-3.4, 3.4), rng.uniform(-.7, 1.4), G + .003), rot=(rng.uniform(-.2, .2), rng.uniform(-.2, .2), rng.uniform(0, 3)), bevel=0)
bits = [(box((.032, .020, .002), papers[k % 5], bevel=0), 11.35 + rng.uniform(0, .5), rng.uniform(-.55, .5), rng.uniform(-.45, .1), rng.uniform(.5, 1.0), rng.uniform(1, 6)) for k in range(46)]
# the ticket: two halves that begin as one
im = Image = paint.Image.new('RGB', (420, 210), (244, 190, 72)); d = paint.ImageDraw.Draw(im)
d.rectangle((14, 14, 405, 195), outline=(150, 60, 24), width=6); d.line((210, 14, 210, 195), fill=(150, 60, 24), width=4)
for q in (105, 315): d.polygon([(q + 58 * math.sin(k * math.pi / 5) * (1 if k % 2 == 0 else .42), 105 - 58 * math.cos(k * math.pi / 5) * (1 if k % 2 == 0 else .42)) for k in range(10)], fill=(176, 58, 30))
tk = mat('#ffffff', .5, image=paint.save(im, 'ticket'), bump=.2, grain=40, coat=.2, glow='#F4BE48', power=.10)
def half(k):
    e = empty(); w = .115
    mesh([((k - 1 + a) * w, 0, (b - .5) * w) for b in (0, 1) for a in (0, 1)], [(0, 1, 3, 2)], tk, e, uv=[((k + a) / 2, b) for b in (0, 1) for a in (0, 1)], smooth=False)
    so = e.children[0].modifiers.new('s', 'SOLIDIFY'); so.thickness = .004; return e
left, right = half(0), half(1)

bot = Robot(.52); chick = Chick(.52)
lamp('AREA', (-4.5, -4.2, 3.4), (0, 0, .3), 420, (1, .80, .58), 1.2)
lamp('AREA', (3.8, -2.2, 2.4), (0, 0, .4), 60, (1, .45, .75), 1.4)
lamp('AREA', (-1, 3.4, 2.6), (0, 0, .4), 260, (.50, .62, 1), 1.6)
SAT, STOP = .30, -.22

def pose(t):
    """in 0-3, sees 3-4.4, thinks 4.4-6, tears 6.2, gives 6.6-7.6, in 8.3-11, lights 11"""
    k1, k2 = ease(t, 0, 2.9), ease(t, 8.5, 11.2)
    x = lerp(-2.4, STOP, k1 * .92 + .08 * out(t, 2.2, 3.2)); x = lerp(x, GATE - .30, k2)
    away = ease(t, 8.3, 8.8)
    look = 30 * pulse(t, 3.1, 4.3) + 26 * pulse(t, 6.4, 8.1)
    hold = track([(0, 88), (3.3, 88), (4.0, 50), (4.6, 62), (6.0, 62), (6.35, 50), (6.7, 52), (7.6, 56), (8.4, 84), (11.4, 92), (11.8, 158), (14, 150)], t)
    rip = back(t, 6.05, 6.35, 1.2) if t > 6.05 else 0; tremble = math.sin(t * 55) * 2 * pulse(t, 5.75, 6.15, .08)
    glad = sum(hop(t, a, a + .42) for a in (11.9, 12.45, 13.0))
    turn = track([(0, -24), (3.0, -24), (3.5, -20), (4.3, -52), (6.3, -52), (6.7, -16), (8.2, -16), (8.6, -14), (11.2, -18), (11.8, -62), (14, -62)], t)
    bot.pose(x, .02 + .20 * k2, G, turn=turn, walk=k1 * 8 + k2 * 6, stride=30 * (pulse(t, .0, 3.0, .35) if t < 3.2 else pulse(t, 8.5, 11.2, .35)), hop=glad * .09,
             look=look * -.2, nod=16 * pulse(t, 3.2, 4.3) + 12 * pulse(t, 4.4, 6.3) + 15 * pulse(t, 6.4, 8.2) - 12 * ease(t, 11.2, 11.8), tilt=11 * pulse(t, 4.6, 5.9),
             armR=(hold + tremble, 0), armL=(hold * (1 if t < 6.6 else track([(6.6, 1), (7.2, .25), (11.4, .25), (11.8, .95), (14, .95)], t)), 0), bendR=lerp(26, 6, ease(t, 11.4, 11.8)), bendL=22, lids=.4 * pulse(t, 3.4, 4.2) + (1 if 5.1 < t < 5.22 else 0), wob=math.sin(t * 15) * 6 * (pulse(t, 0, 3, .4) + pulse(t, 8.5, 11.2, .4)) + glad * 20, spin=t * -80)
    # the chick: hunched, looks up, takes its half, comes too
    legs = [(0, SAT, .01, SAT + 1e-6, 1), (8.35, SAT, 10.9, GATE + .14, 6)]
    cx, h, sq, _ = hops(t, legs, .085)
    low = 1 - ease(t, 3.2, 3.7); joy = sum(hop(t, a, a + .34) for a in (7.45, 7.85, 11.75, 12.15, 12.55, 12.95))
    sniff = math.sin(t * 30) * 1.6 * low * (math.sin(t * 1.7) > .2)
    turn = track([(0, -40), (3.2, -40), (3.7, -158), (8.1, -158), (8.45, -10), (11.1, -10), (11.6, -76), (14, -76)], t)
    chick.pose(cx + sniff * .0015, lerp(-.02, .12, ease(t, 8.4, 10.8)), G, turn=turn, hop=h + joy * .085, squash=sq + .16 * low, nod=lerp(-16 * pulse(t, 3.4, 8.2) - 10 * ease(t, 11.4, 11.9), 24, low), tilt=sniff + 13 * pulse(t, 5.0, 6.4),
               look=-10 * low, flap=48 * abs(math.sin(t * 17)) * (joy > 0) + 20 * h / .1, open=20 * (joy > 0), blink=1 if (t % 2.3) < .1 or .55 < low and (t % 1.9) < .5 else 0)
    bpy.context.view_layer.update()
    # both hands hold it, then a half in each, then one in a beak
    a, b = bot.handR.matrix_world.translation, bot.handL.matrix_world.translation; r = math.radians
    face = r(-8); mid = (a + b) / 2 + Vector((0, -.05, .045))
    if t < 6.05: left.location = right.location = mid; left.rotation_euler = right.rotation_euler = (r(-8), 0, face)
    else:
        left.location = mid.lerp(a + Vector((.02, -.045, .07)), rip); left.rotation_euler = (r(-8), r(-16 * rip), face)
        q = ease(t, 6.7, 7.3); beak = chick.beak.matrix_world @ Vector((.05, 0, 0)); held = b + Vector((.0, -.05, .06))
        right.location = mid.lerp(held, rip).lerp(beak + Vector((.035, -.03, -.045)), q); right.rotation_euler = (r(-8), r(14 * rip - 10 * q), face)
    lit = ease(t, 10.9, 11.3) * (1 if t > 11.5 else .55 + .45 * (math.sin(t * 70) > -.2)); breath = 1 + .06 * math.sin(t * 5) * (t < 13.6)
    lampk.default_value = .5 + 15 * lit * breath; gatelight.data.energy = 26 * lit * breath
    for o, a, vx, vy, vz, w in bits:
        q = t - a
        if q < 0: o.location = (GATE, 1.2, -.5); continue
        z = G + .85 + vz * min(q, .4) - .42 * max(0, q - .25); land = q > .25 and z < G + .004
        if land: z = G + .004; q = .25 + (G + .85 + vz * .4 - z) / .42
        o.location = (GATE + .03 + vx * (1 - math.exp(-q * 2)) * 1.3 + .02 * math.sin(q * w), -.12 + vy * (1 - math.exp(-q * 2)), z); o.rotation_euler = (0, 0, w) if land else (q * w, q * w * .7, w)
film('invitation', pose, 14, [bot, chick], [left, right, *(b[0] for b in bits)], [lampk, gatelight.data], strip=.72, reach=lambda t: (GATE - 1.5, GATE + 1.3) if t > 10.7 else (9, -9))
