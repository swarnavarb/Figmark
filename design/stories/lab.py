"""
The lab. Nobody about; a flask simmers. The scanner comes down the bench,
reading each tube as it passes, and goes by the flask; stops; comes back. It
looks harder. The flask coughs, clears, and lights up, and out of its neck,
turning, grows a strand of DNA that was not there before.
"""
from kit import *
import paint
G = .125
s = start(eye=1.0, world=rgb('#0b2a33'), strength=.22, fstop=.07, tall=4.8, exposure=.35)
sheet(lambda u, v: ((u - .5) * 16, -3.5 + v * 5.6, G), 2, 2, mat('#13262c', .16, bump=.05, grain=8, coat=.6))
wall = mat('#17434d', .8, bump=.1); box((20, .1, 9), wall, at=(0, 3.4, 4), bevel=0)
steel, clear = mat('#9FB2B8', .3, 1), mat('#ffffff', .02, glass=1, ior=1.45)
rng = random.Random(4)
def vessel(kind, x, y, z, h, color, level=.5):
    """Blown glass with something in it: thin walls faked by a bright rim, or it would cost a night to render."""
    prof = {'flask': [(.42, 0), (.46, .04), (.30, .40), (.12, .66), (.11, .94), (.14, 1)], 'round': [(.12, 0), (.38, .12), (.46, .34), (.36, .56), (.12, .70), (.11, .94), (.14, 1)], 'tube': [(.05, 0), (.12, .06), (.13, .5), (.13, .95), (.15, 1)], 'jar': [(.34, 0), (.36, .04), (.36, .8), (.30, .88), (.32, 1)]}[kind]
    from scipy.interpolate import PchipInterpolator
    curve = PchipInterpolator([k for _, k in prof], [r for r, _ in prof])
    rad = lambda k: float(curve(clamp(k)))
    o = sheet(lambda u, v: (rad(v) * h * math.cos(u * TAU), rad(v) * h * math.sin(u * TAU), v * h), 40, 30, clear); o.location = (x, y, z)
    liquid = mat(color, .1, soft=.0, glow=color, power=.55) if isinstance(color, str) else color
    q = sheet(lambda u, v: ((rad(min(v, .97) * level + .01) * .95 * (1 if v < .97 else 0)) * h * math.cos(u * TAU), (rad(min(v, .97) * level + .01) * .95 * (1 if v < .97 else 0)) * h * math.sin(u * TAU), min(v, .97) * level * h + .008), 40, 34, liquid); q.location = (x, y, z)
    ring(rad(1) * h, .012 * h, clear, None, (x, y, z + h), a=32, b=8); return o, q
# shelves behind, out of focus
for z in (1.05, 1.95, 2.85, 3.75):
    box((16, .7, .06), mat('#5d4636', .5, bump=.2, grain=9), at=(0, 2.7, z), bevel=.01)
    tube = box((15, .04, .025), glowing('#9BE8F2', 2.6), at=(0, 2.45, z - .05), bevel=.005)
    for x in np.arange(-5, 5.1, .44):
        k = rng.random(); c = rng.choice(['#23C6D8', '#F0A33C', '#E0588C', '#74D06A', '#8E6FE8', '#E6D9B8'])
        if k < .75: vessel(rng.choice(['flask', 'round', 'jar', 'tube', 'jar']), x + rng.uniform(-.06, .06), 2.65, z + .03, rng.uniform(.42, .66), c, rng.uniform(.35, .7))
        else: box((.3, .3, rng.uniform(.25, .45)), mat(rng.choice(['#C7B79A', '#7E9AA0', '#B4573C']), .7), at=(x, 2.7, z + .18), bevel=.02)
for x, h, c in ((-3.1, .8, '#23C6D8'), (-2.45, .55, '#F0A33C'), (2.5, .75, '#E0588C'), (3.05, .5, '#74D06A'), (-1.95, .42, '#8E6FE8'), (1.95, .44, '#23C6D8')): vessel('flask' if h > .6 else 'round', x, 1.1, G, h, c, .5)
# a rack of tubes standing on the bench, low
tubes = []
for x0 in (-1.35, 1.45):
    box((.62, .14, .02), steel, at=(x0, .75, G + .20), bevel=.004); box((.62, .14, .02), steel, at=(x0, .75, G + .01), bevel=.004)
    for k in range(5):
        c = ('#23C6D8', '#74D06A', '#F0A33C', '#E0588C', '#8E6FE8')[k]; m = mat(c, .1, glow=c, power=.55); vessel('tube', x0 - .24 + k * .12, .75, G + .02, .32, m, .5); tubes.append((knob(m), x0 - .24 + k * .12))
# the flask it happens in
AT = .20
brew = mat('#3a5a60', .1, glow='#23C6D8', power=0); tint = brew.node_tree.nodes[brew['p']].inputs['Emission Color']; bright = knob(brew)
vessel('round', AT, 0, G + .02, .205, brew, .5); ring(.085, .012, steel, None, (AT, 0, G + .014)); shine = lamp('POINT', (AT, -.12, G + .34), (0, 0, 0), 0, (.45, .95, 1), .05)
# the strand
helix = empty(at=(AT, 0, G + .21)); strands = [mat('#1FB4C8', .2, coat=1, glow='#23D6E8', power=.28), mat('#F07B4C', .2, coat=1, glow='#FF8A50', power=.28)]
pairs = [mat(c, .3, coat=.6, glow=c, power=.7) for c in ('#A48BFF', '#F2C14E', '#5BD08A', '#F078A8')]
TALL, TURNS, R = .205, 1.35, .044
for j, off in enumerate((0, TAU * .42)): wire([(R * math.cos(a * TURNS * TAU + off), R * math.sin(a * TURNS * TAU + off), a * TALL) for a in np.linspace(0, 1, 48)], .0090, strands[j], helix)
for k in range(11):
    a = (k + .5) / 11; p, q = [Vector((R * math.cos(a * TURNS * TAU + o), R * math.sin(a * TURNS * TAU + o), a * TALL)) for o in (0, TAU * .42)]; m = (p + q) / 2
    c = pairs[(k * 7 // 3) % 4], pairs[((k * 7 // 3) % 4) ^ 1]; wire([p, m], .0065, c[0], helix, False); wire([m, q], .0065, c[1], helix, False)
# smoke, sparks, and what goes round in the flask
soot = mist('#c9d2d6', .34, falloff=2.6); puffs = [(ball(.062, soot, seg=24), rng.uniform(-1, 1), rng.uniform(.3, 1.0), k) for k in range(16)]
sparkm = glowing('#9FF0FF', 5); sparks = [(ball(rng.uniform(.004, .009), sparkm, seg=8), rng.uniform(0, 1), rng.uniform(0, TAU), rng.uniform(.06, .22)) for _ in range(26)]
fizz = [(ball(rng.uniform(.004, .009), mat('#ffffff', .05, glow='#CFFBFF', power=.6), seg=8), rng.random(), rng.uniform(0, TAU), rng.uniform(.01, .055), rng.uniform(.5, 1.1)) for _ in range(20)]
# the scanner: a carriage on a rail behind the glass, and a blade of light that it draws along the bench
box((12, .035, .022), steel, at=(0, .42, G + .012), bevel=.004); scan = empty(); shellm, darkm = mat('#E9ECEA', .3, coat=.8), mat('#20282C', .4, coat=.4)
box((.13, .10, .055), shellm, scan, (0, .42, G + .05), bevel=.014); box((.030, .034, .46), shellm, scan, (0, .44, G + .28), bevel=.010); box((.10, .07, .05), shellm, scan, (0, .41, G + .50), bevel=.016); box((.012, .010, .40), darkm, scan, (0, .422, G + .27), bevel=.002)
barm = mat('#0c2a30', .3, glow='#5FF2FF', power=1); bark = knob(barm); box((.007, .006, .38), barm, scan, (0, .416, G + .27), bevel=.001); eyem = mat('#2a0d08', .2, coat=1, glow='#FF7A3C', power=3); eyek = knob(eyem); ball(.013, eyem, scan, (.028, .372, G + .505), seg=14)
sweep = lamp('AREA', (0, .40, G + .30), (0, -1, G + .1), 0, (.40, .95, 1), .3); sweep.data.shape = 'RECTANGLE'; sweep.data.size = .02; sweep.data.size_y = .42; sweep.data.spread = math.radians(70); sweep.parent = scan
line = box((.012, 1.3, .002), glowing('#7FF6FF', 2.2), scan, (0, -.22, G + .003), bevel=0)
lamp('AREA', (-3.4, -4.2, 3.6), (0, 0, .3), 330, (1, .90, .78), 1.1); lamp('AREA', (3.6, 1.7, 2.8), (0, 0, .3), 230, (.35, .85, 1), 1.4); lamp('AREA', (0, .6, 6), (0, 3, 2.8), 260, (.6, .92, 1), 3)
def pose(t):
    """.6 it sets off; 3.6 goes by; 4.3 back; 5 looks harder; 5.9 cough; 7.2 light; 7.6-9.4 the strand; 10.4 off to the far end; 12.5"""
    x = track([(0, -2.9), (.5, -2.9), (3.55, AT + .42), (3.95, AT + .42), (4.75, AT), (9.9, AT), (11.9, 2.02), (13, 2.02)], t); look_ = pulse(t, 4.8, 7.0, .3); x += .035 * math.sin(t * 9) * pulse(t, 5.0, 6.0, .3)
    scan.location = (x, 0, 0); sweep.data.energy = 5 + 14 * look_; bark.default_value = 5 + 9 * look_ + 2 * math.sin(t * 30) * look_; eyek.default_value = 3 + 5 * (math.sin(t * 14) > 0) * look_ + 4 * ease(t, 7.4, 7.8)
    for k, tx in tubes: near = math.exp(-((x - tx) / .085) ** 2); after = ease(t, 8.2 + abs(tx) * .45, 8.5 + abs(tx) * .45); k.default_value = .45 + 2.6 * near + .75 * after
    dud = pulse(t, 5.75, 6.5, .2); live = ease(t, 7.0, 7.7); w = 1 + .10 * math.sin(t * 5) * (1 - ease(t, 11.6, 12.5))
    bright.default_value = .30 + .12 * math.sin(t * 3.1) * (t < 5) * .5 + .5 * dud + .35 * live * w; tint.default_value = (*(rgb('#F0A33C') if t < 6.2 else rgb('#23D6E8')), 1); shine.data.energy = 1.0 * dud + 7.5 * live * w
    for o, u, a, r, s_ in fizz:
        q = (t * s_ * (.55 + .8 * look_ + .5 * live) + u) % 1; o.location = (AT + r * math.cos(a), r * math.sin(a) - .02, G + .035 + q * .075); o.scale = (.4 + .8 * q,) * 3
    for o, vx, vz, k in puffs:
        q = t - 5.8 - (k // 3) * .07; o.scale = (max(.01, (.6 + .1 * (k % 5)) * out(q, 0, .5) * (1 + .4 * q) * (1 - ease(q, .6, 1.7))),) * 3 if q > 0 else (.01,) * 3
        o.location = (AT + vx * .20 * (1 - math.exp(-max(0, q) * 2.6)), .02 * vx, G + .23 + vz * .17 * (1 - math.exp(-max(0, q) * 2.2)) + .035 * max(0, q)) if q > 0 else (0, 0, -1); o.rotation_euler = (q, q * vx, k)
    grow = back(t, 7.4, 9.3, .8) if t > 7.4 else 0
    helix.scale = (max(.001, grow ** .6 if grow > 0 else 0),) * 2 + (max(.001, grow),); helix.rotation_euler = (0, 0, t * 1.15); helix.location = (AT, 0, G + .205)
    for o, u, a, r in sparks:
        q = ((t - 7.5) * .35 + u) % 1; o.location = (AT + r * math.cos(a + t), r * math.sin(a + t) * .5, G + .2 + q * .42) if t > 7.5 + u else (0, 0, -1); o.scale = (math.sin(q * math.pi) * .9 + .05,) * 3
film('lab', pose, 12.5, [], [scan, helix, *(q[0] for q in (*fizz, *puffs, *sparks))], [bright, shine.data, tint, bark, eyek, sweep.data, *(k for k, _ in tubes)], strip=.68, reach=lambda t: (-9, 9))
