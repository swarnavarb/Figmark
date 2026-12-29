"""
The invitation. The fair, at night, and nobody at it. One gold ticket comes
down out of the dark, lands, and has a look about; it hops to the gate, stands
up straight, and the gate lights for it, bulb by bulb. That is all the others
were waiting for: in they come after it, a whole flight of them.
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
# the tickets
from PIL import Image, ImageDraw
def print_(paper, ink_):
    im = Image.new('RGB', (420, 210), paper); d = ImageDraw.Draw(im); d.rectangle((16, 16, 403, 193), outline=ink_, width=7); d.line((300, 16, 300, 193), fill=ink_, width=4)
    d.polygon([(158 + 66 * math.sin(k * math.pi / 5) * (1 if k % 2 == 0 else .42), 105 - 66 * math.cos(k * math.pi / 5) * (1 if k % 2 == 0 else .42)) for k in range(10)], fill=ink_)
    for k in range(4): d.line((326, 52 + k * 34, 380, 52 + k * 34), fill=ink_, width=9)
    return paint.save(im, 'ticket' + paper[1:])
TW, TH_ = .25, .125
def ticket(paper, ink_, glow):
    """Card with bites out of its corners and a bend in it, standing on its short edge's middle."""
    m = mat('#ffffff', .45, image=print_(paper, ink_), bump=.15, grain=40, coat=.3, glow=glow, power=.14); e = empty(); flat = empty(e)
    def pt(u, v):
        x, y = (u - .5), (v - .5); q = clamp((abs(x) * 2 - .86) / .14); lim = 1 - .24 * math.sqrt(max(0, 1 - (1 - q) ** 2)) if q > 0 else 1
        return (x * TW, .016 * math.sin(u * 5.2) + .006 * y, TH_ / 2 + max(-.5 * lim, min(.5 * lim, y)) * TH_)
    sheet(pt, 60, 12, m, flat).modifiers.new('s', 'SOLIDIFY').thickness = .003; return e
hero = ticket('#F6C24A', '#8E3A1C', '#F4BE48'); looks = (('#F2E2C0', '#B5382C', '#F2E2C0'), ('#E9705A', '#5A1420', '#E9705A'), ('#6FC4B8', '#14403E', '#6FC4B8'), ('#F6C24A', '#8E3A1C', '#F4BE48'))
flock = [(ticket(*looks[k % 4]), rng.uniform(-.16, .20), rng.uniform(-.22, .28), rng.uniform(0, TAU), k) for k in range(11)]
rng2 = random.Random(3); dust = [(ball(rng2.uniform(.004, .008), glowing('#FFD98A', 6), seg=8), rng2.random(), rng2.uniform(-.13, .13), rng2.uniform(-.06, .06)) for _ in range(20)]
bulbs = []
# each bulb of the gate has a switch of its own, from the ground up and over
for o in [o for o in bpy.data.objects if o.data and getattr(o.data, 'materials', None) and len(o.data.materials) and o.data.materials[0] == lampm]:
    m = glowing('#FFCE7A', 1); o.data.materials[0] = m; bulbs.append((knob(m), o.location.z + .0 * o.location.x))
low, high = min(z for _, z in bulbs), max(z for _, z in bulbs)
lamp('AREA', (-4.5, -4.2, 3.4), (0, 0, .3), 420, (1, .80, .58), 1.2)
lamp('AREA', (3.8, -2.2, 2.4), (0, 0, .4), 60, (1, .45, .75), 1.4)
lamp('AREA', (-1, 3.4, 2.6), (0, 0, .4), 260, (.50, .62, 1), 1.6)
IN = GATE + .03
PLACE = [(.70, .10), (.52, .42), (.18, .24), (-.12, .47), (-.30, .08), (-.66, .33), (-.98, .50), (-1.12, .13), (-1.50, .36), (1.72, .40), (-1.86, .10)]
def pose(t):
    """0-2.6 it falls; 3.2 looks about; 4.2-6 hops; 6.6 stands up; 7-8.2 the lights; 8.4 the rest; 14"""
    # the first ticket: a falling leaf, then somebody
    f = clamp(t / 2.7); g_ = 1 - (1 - f) ** 1.25; swing = math.sin(f * 9.2 + .5) * (1 - f * .75); legs = [(0, -.42, .01, -.42, 1), (4.15, -.42, 6.0, IN, 6)]; hx, h, sq, _ = hops(t, legs, .13)
    x = lerp(-1.25, -.42, g_) + .30 * swing * (1 - f) ** .5 if t < 2.7 else hx; z = lerp(1.02, .0, g_) + .05 * abs(swing) * (1 - f); lie = 1 - back(t, 2.95, 3.35, 1.4) if t > 2.95 else 1
    peer = 26 * pulse(t, 3.4, 3.8, .15) - 26 * pulse(t, 3.8, 4.15, .14); tall_ = pulse(t, 6.25, 8.6, .3); joy = sum(hop(t, a, a + .4) for a in (8.25, 8.75, 12.4, 12.95)); wave = math.sin(t * 9) * pulse(t, 8.9, 12.4, .4); shiver = .012 * math.sin(t * 60) * pulse(t, 6.7, 7.2, .1)
    hero.location = (x + shiver, -.12, G + .004 + (z if t < 2.7 else 0) + h + .09 * joy); hero.scale = (1 + sq * .8 - .05 * tall_, 1, 1 - sq * 1.2 + .10 * tall_)
    a = math.radians
    if t < 2.7: hero.rotation_euler = (a(-68) + .75 * swing, .55 * swing, .3 + f * 2.4)
    else: hero.rotation_euler = (a(-86) * clamp(lie) + a(10) * min(0, lie), a(9) * math.sin((t - 4.15) * 2.7 * math.pi) * pulse(t, 4.15, 6.0, .1) + a(10) * wave, lerp(2.7, 0, ease(t, 2.9, 3.4)) + a(peer) * 1.0 + a(-14) * ease(t, 6.0, 6.4) + TAU * ease(t, 8.25, 8.65))
    lit = 0
    for k, z_ in bulbs: s_ = 6.95 + 1.15 * (z_ - low) / (high - low); v = ease(t, s_, s_ + .10) * (1 + .5 * math.exp(-max(0, t - s_ - .1) * 6)); k.default_value = .4 + 15 * v * (1 + .06 * math.sin(t * 5) * (t < 13.4)); lit += v / len(bulbs)
    gatelight.data.energy = 24 * lit
    # the rest, in a long loose string: across the boards, once round the posts, and up through the gate
    for o, dy, dz, ph, k in flock:
        u = clamp((t - 8.35 - k * .235) / 2.35); go = u * 1.0; settle = ease(u, .72, 1); ang = go * TAU * 1.1 + 2.6
        if u <= 0: o.location = (-4.2, 0, -1); continue
        path = Vector((lerp(-3.9, IN, 1 - (1 - go) ** 1.35), -.18 + dy + .22 * math.sin(go * 6), .26 + dz * .4 + .15 * math.sin(go * 8.5 + ph * .2)))
        rx, rz = PLACE[k]; rest = Vector((rx, .16 - .09 * (k % 4), rz + .035 * math.sin(t * 2.2 + ph) * (1 - ease(t, 12.8, 13.9))))
        p = path.lerp(rest, settle); o.location = (p.x, p.y, G + max(.01, p.z)); still_ = 1 - ease(t, 12.8, 13.9)
        o.rotation_euler = (lerp(math.sin(go * 11 + ph) * 1.0, .30 * math.sin(ph * 5) + .10 * math.sin(t * 1.8 + ph) * still_, settle), lerp(.5 * math.sin(go * 9 + ph), .42 * math.sin(k * 2.3 + .6) + .10 * math.sin(t * 1.5 + ph) * still_, settle), lerp(go * 7 + ph, .55 * math.sin(ph * 2), settle))
    for o, u, dx, dy in dust: q = (t * .8 + u) % 1; on = t < 2.8 or 4.15 < t < 6.2 or 8.2 < t < 9.2; o.location = (hero.location.x + dx - .10 * q, -.12 + dy, hero.location.z + .10 - .10 * q) if on else (0, 0, -1); o.scale = (max(.01, math.sin(q * math.pi)),) * 3
    for o, a_, vx, vy, vz, w in bits:
        q = t - a_ + 3.0
        if q < 0: o.location = (GATE, 1.2, -.5); continue
        z = G + .85 + vz * min(q, .4) - .42 * max(0, q - .25); land = q > .25 and z < G + .004
        if land: z = G + .004; q = .25 + (G + .85 + vz * .4 - z) / .42
        o.location = (IN + vx * (1 - math.exp(-q * 2)) * 1.3 + .02 * math.sin(q * w), -.12 + vy * (1 - math.exp(-q * 2)), z); o.rotation_euler = (0, 0, w) if land else (q * w, q * w * .7, w)
film('invitation', pose, 14, [], [hero, *(q[0] for q in (*flock, *dust, *bits))], [gatelight.data, *(k for k, _ in bulbs)], strip=.72, reach=lambda t: (-1.9, 1.0) if t < 6.8 else ((-.5, GATE + 1.4) if t < 8.3 else (-9, GATE + 2.1)))
