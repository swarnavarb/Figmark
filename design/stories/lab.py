"""
The lab. The robot drips something into the flask. It coughs up a puff of
grey, and the chick sneezes. One more drop, of the other bottle: a light
comes up, and out of the neck, turning, grows a strand of DNA, new, and they
lean in to look at what they have made.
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
for x0 in (-1.35, 1.45):
    box((.62, .14, .02), steel, at=(x0, .75, G + .20), bevel=.004); box((.62, .14, .02), steel, at=(x0, .75, G + .01), bevel=.004)
    for k in range(5): vessel('tube', x0 - .24 + k * .12, .75, G + .02, .32, ('#23C6D8', '#74D06A', '#F0A33C', '#E0588C', '#8E6FE8')[k], .5)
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
# smoke, sparks, drops, and the dropper
soot = mist('#c9d2d6', .34, falloff=2.6); puffs = [(ball(.062, soot, seg=24), rng.uniform(-1, 1), rng.uniform(.3, 1.0), k) for k in range(16)]
sparkm = glowing('#9FF0FF', 5); sparks = [(ball(rng.uniform(.004, .009), sparkm, seg=8), rng.uniform(0, 1), rng.uniform(0, TAU), rng.uniform(.06, .22)) for _ in range(26)]
drops = [(ball(.014, mat(c, .05, glow=c, power=2), seg=14), a) for c, a in (('#F0A33C', 2.15), ('#5CF0FF', 7.55))]
dropper = empty(); dropper.rotation_mode = 'QUATERNION'; rod(.013, .15, clear, dropper, (0, 0, .02), r2=.013); rod(.012, .06, mat('#F0A33C', .1, glow='#F0A33C', power=.8), dropper, (0, 0, -.01)); rod(.004, .05, clear, dropper, (0, 0, -.075), r2=.010); ball(.024, mat('#C8372D', .5), dropper, (0, 0, .115), (1, 1, 1.4), 16)

bot = Robot(.44, paint='#E8E0CF', trim='#D8442F'); chick = Chick(.42)
lamp('AREA', (-3.4, -4.2, 3.6), (0, 0, .3), 330, (1, .90, .78), 1.1); lamp('AREA', (3.6, 1.7, 2.8), (0, 0, .3), 230, (.35, .85, 1), 1.4); lamp('AREA', (0, .6, 6), (0, 3, 2.8), 260, (.6, .92, 1), 3)
def pose(t):
    """drops at 2.1 and 7.5; cough 2.6; sneeze 3.7; light 8"""
    x = lerp(-2.4, AT - .37, ease(t, 0, 1.55)); over = pulse(t, 1.45, 2.9, .4) + pulse(t, 6.7, 8.1, .4); jolt = math.exp(-max(0, t - 2.55) * 3) * (t > 2.55); awe = ease(t, 8.2, 9.2)
    back_ = .10 * pulse(t, 2.55, 5.4, .3) + .05 * pulse(t, 8.0, 8.9, .3); glad = hop(t, 10.6, 11.0) + hop(t, 11.1, 11.45)
    bot.pose(x - back_, .0, G, turn=-26 + 10 * awe, walk=ease(t, 0, 1.55) * 6, stride=28 * pulse(t, 0, 1.6, .3), hop=glad * .06, lean=5 * over - 12 * jolt + 5 * awe, nod=8 * over - 14 * jolt + 10 * pulse(t, 4.6, 6.2) - 16 * awe * pulse(t, 8.2, 10.2) + 4 * awe, tilt=12 * pulse(t, 4.7, 6.1) + 6 * math.sin(t * 2.2) * awe,
             look=-24 * pulse(t, 3.6, 4.6), armR=(22 + 62 * over + 50 * awe * pulse(t, 8.5, 12.5), 4 + 14 * awe), armL=(14 + 16 * awe, 4 + 10 * awe), bendR=12 * over + 24, bendL=30, lids=1 * (jolt > .25) + .35 * pulse(t, 4.5, 6.2), eyes=1 + .3 * awe, spin=t * 70, wob=jolt * 40 * math.sin(t * 30) + 6 * math.sin(t * 9) * glad)
    ach = ease(t, 3.05, 3.55) * (t < 3.62); choo = math.exp(-max(0, t - 3.62) * 5) * (t >= 3.62); cg = sum(hop(t, a, a + .34) for a in (9.2, 9.6, 10.7, 11.1))
    flinch = math.exp(-max(0, t - 2.6) * 3) * (t > 2.6)
    cx = AT + .36 + .10 * ease(t, 3.62, 3.8) - .06 * ease(t, 8.4, 9.0) - .02 * ease(t, 4.8, 5.4)
    chick.pose(cx, -.02, G, turn=180 + 24 - 6 * awe, hop=cg * .07 + .05 * hop(t, 3.62, 3.86), squash=.14 * flinch + .12 * choo - .08 * ach, nod=-34 * ach + 34 * choo - 18 * pulse(t, 8.5, 12.4) + 12 * pulse(t, 1.7, 2.5) + 12 * pulse(t, 6.9, 8.1), lean=-10 * ach + 16 * choo, tilt=14 * math.sin(t * 1.6) * pulse(t, 4.6, 6.4) - 8 * awe * math.sin(t * 2.2 + 1), open=26 * ach + 30 * choo + 16 * pulse(t, 8.6, 9.6), blink=1 if ach > .5 or choo > .3 or (t % 2.6) < .1 else 0, flap=50 * choo + 55 * abs(math.sin(t * 16)) * (cg > 0))
    bpy.context.view_layer.update()
    over2 = clamp(over); h = bot.handR.matrix_world.translation; way = Vector((AT, 0, G + .235)) - h; rest = Vector((.5, 0, -1)); way = rest.normalized().lerp(way.normalized(), over2)
    dropper.rotation_quaternion = way.to_track_quat('-Z', 'Y'); dropper.scale = (.92,) * 3; dropper.location = h + way.normalized() * .02
    for o, a in drops:
        q = t - a; o.location = (AT, 0, G + .23 - 2.2 * q * q) if 0 <= q < .24 else (AT, 0, -1); o.scale = (.8, .8, 1.25)
    for o, vx, vz, k in puffs:
        q = t - 2.5 - (k // 3) * .07; o.scale = (max(.01, (.6 + .1 * (k % 5)) * out(q, 0, .5) * (1 + .4 * q) * (1 - ease(q, .7, 2.0))),) * 3 if q > 0 else (.01,) * 3
        o.location = (AT + vx * .20 * (1 - math.exp(-max(0, q) * 2.6)), .02 * vx, G + .23 + vz * .17 * (1 - math.exp(-max(0, q) * 2.2)) + .035 * max(0, q)) if q > 0 else (0, 0, -1); o.rotation_euler = (q, q * vx, k)
    grow = back(t, 8.1, 9.7, .9) if t > 8.1 else 0
    helix.scale = (max(.001, grow ** .6 if grow > 0 else 0),) * 2 + (max(.001, grow),); helix.rotation_euler = (0, 0, t * 1.15); helix.location = (AT, 0, G + .205)
    dud = pulse(t, 2.35, 3.0, .2); live = ease(t, 7.85, 8.6); w = 1 + .10 * math.sin(t * 5) * (1 - ease(t, 11.6, 12.5))
    bright.default_value = .5 * dud + .55 * live * w + .06; tint.default_value = (*(rgb('#F0A33C') if t < 5 else rgb('#23D6E8')), 1); shine.data.energy = 7.5 * live * w; shine.data.shadow_soft_size = .05
    for o, u, a, r in sparks:
        q = ((t - 8.2) * .35 + u) % 1; on = t > 8.2 + u; o.location = (AT + r * math.cos(a + t), r * math.sin(a + t) * .5, G + .2 + q * .42) if on else (0, 0, -1); o.scale = (math.sin(q * math.pi) * .9 + .05,) * 3
film('lab', pose, 12.5, [bot, chick], [helix, dropper, *(o for o, _ in drops), *(p[0] for p in puffs), *(p[0] for p in sparks)], [bright, shine.data, tint], strip=.68, pad=(.35, .45), reach=lambda t: (AT - .8, AT + .8) if t < 7.8 else (-1.7, 1.9))
