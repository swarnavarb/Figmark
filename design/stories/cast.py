"""
The cast. The house goes dark, and the footlights come up one after another
through the haze. Two spotlights go looking for the star, miss each other,
bump, and shy away; then both see it. They meet on the microphone, and down
from the flies comes a star with all its lamps lit: the place is taken by
whoever walks on next.
"""
from kit import *
import paint
G = .13
s = start(eye=.95, world=rgb('#2a0f24'), strength=.12, fstop=.06, tall=5.2, exposure=.35)
boards = paint.wood(2048, 1024, 11, (150, 92, 54), (78, 42, 24), 12)
sheet(lambda u, v: ((u - .5) * 14, -3 + v * 6.2, G), 2, 2, mat('#ffffff', .36, image=boards, bump=.12, grain=12, coat=.25), scale_uv=(2, 1.6))
velvet = mat('#8E1022', .9, sheen=1, bump=.15, grain=60, mottle=.25)
def drape(u, v):
    x = (u - .5) * 14; z = G + v * 8; f = .17 * math.sin(x * 7.5) + .07 * math.sin(x * 17 + 1) + .05 * math.sin(x * 3.1)
    return (x, 2.9 + f * (1 - .25 * v) + .05 * math.sin(v * 5 + x), z)
sheet(drape, 700, 30, velvet)
gold_ = mat('#C9973A', .4, 1, bump=.3, grain=50)
for x in np.arange(-6.9, 6.9, .035): rod(.013, .15, gold_, at=(x, 2.9 + .17 * math.sin(x * 7.5) + .07 * math.sin(x * 17 + 1) + .05 * math.sin(x * 3.1) - .07, G + .08), seg=6, bevel=.001)
# shells with a lamp in each along the front of the stage: low, or they would hide the cast
shell = mat('#B98A34', .3, 1, bump=.2, grain=30); feet = []
for x in np.arange(-3.3, 3.31, .44):
    rod(.052, .05, shell, at=(x, -1.22, G + .012), rot=(-.5, 0, 0), r2=.036); m = mat('#1c1712', .3, coat=1, glow='#FFC98A', power=9); ball(.024, m, at=(x, -1.17, G + .036), seg=12); feet.append((knob(m), abs(x - .22)))
strip_ = lamp('AREA', (0, -1.9, G + .10), (0, 1.5, .7), 26, (1, .72, .42), 1); strip_.data.shape = 'RECTANGLE'; strip_.data.size = 6.5; strip_.data.size_y = .08
warm = lamp('SPOT', (-1.6, -5.0, 6.6), (0, 0, G), 9500, (1, .86, .62), .06, 8.0, .2); cool = lamp('SPOT', (1.9, -5.0, 6.6), (0, 0, G), 9500, (.62, .72, 1), .06, 8.0, .2)
lamp('AREA', (4, 1.6, 4), (0, 0, .3), 90, (.62, .42, 1), 1.6); lamp('AREA', (-4, 1.6, 4), (0, 0, .3), 70, (1, .35, .55), 1.6)
lamp('AREA', (0, .4, 6.4), (0, 2.9, 4.2), 55, (1, .5, .5), 4)
def aim(l, x, y): l.rotation_euler = (Vector((x, y, G + .02)) - l.location).to_track_quat('-Z', 'Y').to_euler()
# the microphone: chrome, ribbed, older than anybody who has sung into it
MX = .10; chrome, dark = mat('#D8DADF', .10, 1), mat('#1a1a1e', .5, .5)
rod(.095, .022, dark, at=(MX, 0, G + .012), bevel=.008); ring(.088, .008, chrome, None, (MX, 0, G + .024)); rod(.0085, .27, chrome, at=(MX, 0, G + .155)); rod(.013, .035, chrome, at=(MX, 0, G + .20))
mic = empty(at=(MX, 0, G + .295)); mic.rotation_euler = (-.22, 0, 0)
sheet(lambda u, v: (.042 * math.copysign(abs(math.cos(u * TAU)) ** .7, math.cos(u * TAU)) * math.sin(math.pi * clamp(v, .001, .999)) ** .35, .036 * math.copysign(abs(math.sin(u * TAU)) ** .7, math.sin(u * TAU)) * math.sin(math.pi * clamp(v, .001, .999)) ** .35, -.055 + .125 * v), 40, 26, chrome, mic)
for k in range(5): box((.012 if k == 2 else .008, .010, .085 - .012 * abs(k - 2)), dark, mic, (-.026 + k * .013, -.034, .008), bevel=.003)
for z in (-.028, .012, .042): box((.090, .078, .007), chrome, mic, (0, 0, z), bevel=.003)
# the star that comes down on two wires
star = empty(); pts = [((.215 if k % 2 == 0 else .098) * math.sin(k * math.pi / 5), (.215 if k % 2 == 0 else .098) * math.cos(k * math.pi / 5)) for k in range(10)]; gilt, face = mat('#D9A441', .25, 1, bump=.1), mat('#8E0F22', .5, coat=.3)
mesh([(a * q, y, b * q) for y, q in ((.03, 1), (-.03, 1)) for a, b in pts], [tuple(range(10)), tuple(range(19, 9, -1))] + [(k, (k + 1) % 10, 10 + (k + 1) % 10, 10 + k) for k in range(10)], gilt, star, smooth=False); mesh([(a * .84, -.032, b * .84) for a, b in pts], [tuple(range(9, -1, -1))], face, star, smooth=False)
bulbs = []
for k in range(20): (a, b), (c, d) = pts[k // 2], pts[(k // 2 + 1) % 10]; h = (k % 2) / 2; m = mat('#fff0d8', .2, coat=1, glow='#FFD084', power=0); ball(.0145, m, star, (lerp(a, c, h) * .91, -.045, lerp(b, d, h) * .91), seg=12); bulbs.append(knob(m))
for q in (-1, 1): wire([(q * .125, 0, .04), (q * .125, 0, 6)], .003, dark, star, False)
halo = lamp('POINT', (0, -.20, 0), (0, 0, 0), 0, (1, .76, .42), .12); halo.parent = star; halo.rotation_euler = (0, 0, 0)
haze = [ball(1.0, mist(c, .035, .22, 1.8), at=(x, 1.7, G + .1), squash=(1.7, .5, .5), seg=24) for x, c in ((-1.9, '#FF7A52'), (1.7, '#9A6BFF'), (0, '#FFC08A'))]
rng = random.Random(5); foil = [mat(c, .2, 1) for c in ('#F2C14B', '#F7E2A0', '#E8963A')]; bits = [(box((.026, .016, .0015), foil[k % 3], bevel=0), 8.75 + rng.uniform(0, 1.3), rng.uniform(-1.15, 1.3), rng.uniform(-.7, .25), rng.uniform(1.5, 5), rng.uniform(.9, 1.1)) for k in range(70)]
def pose(t):
    """.3 the footlights; 1.7 two spots; 4.4 bump; 6.4 they meet; 7.2 the star; 8.6 lit; gold; 13"""
    for k, d in feet: a = .35 + d * .42; k.default_value = 9 * (ease(t, a, a + .10) * (1 + .7 * math.exp(-max(0, t - a - .1) * 7)))
    strip_.data.energy = 26 * ease(t, .5, 1.7)
    wx = track([(0, -2.6), (1.7, -2.6), (2.6, -.75), (3.1, -1.25), (3.7, -.9), (4.4, .02), (4.62, -.34), (5.4, -.42), (6.4, MX), (14, MX)], t); cx = track([(0, 2.9), (2.0, 2.9), (2.9, 1.05), (3.3, 1.5), (3.8, 1.2), (4.4, .30), (4.62, .72), (5.4, .80), (6.4, MX), (14, MX)], t)
    peep = pulse(t, 5.0, 6.0, .3); aim(warm, wx + .02 * math.sin(t * 3) * (t < 6), .10 * math.sin(t * 2.1) * (t < 6)); aim(cool, cx + .02 * math.sin(t * 2.7) * (t < 6), -.10 * math.sin(t * 1.9) * (t < 6))
    big = track([(0, 5.6), (4.3, 5.6), (4.5, 4.6), (5.2, 5.0), (6.4, 5.6), (7.2, 5.6), (8.6, 10.5), (14, 10.5)], t); on = ease(t, 1.7, 1.9); jolt = 1 + .5 * math.exp(-max(0, t - 6.4) * 3) * (t > 6.4)
    for l in (warm, cool): l.data.spot_size = math.radians(big); l.data.energy = 9500 * on * jolt * lerp(1, .8, ease(t, 7.2, 8.6))
    k = back(t, 7.1, 8.5, .8) if t > 7.1 else 0; sw = .10 * math.exp(-max(0, t - 8.1) * .9) * math.sin(max(0, t - 8.1) * 3.2) * (1 - ease(t, 12.0, 13.0))
    star.location = (MX + sw * .4, .42, lerp(3.2, G + .315, k)); star.rotation_euler = (0, sw * .6, 0); mic.rotation_euler = (-.22, .03 * math.sin(t * 40) * math.exp(-max(0, t - 6.4) * 5) * (t > 6.4), 0)
    lit = 0
    for n, b in enumerate(bulbs): a = 8.55 + n * .035; v = ease(t, a, a + .06) * (1 if t > 12.2 else .72 + .28 * math.sin(t * 9 - n * .95) * ease(t, 9.4, 9.8) + .28 * (t < 9.4)); b.default_value = 6 * v + .02; lit += v / 20
    halo.data.energy = 1.1 * lit
    for o, a, x, y, w, s_ in bits:
        q = max(0, t - a); z = max(G + .004, G + 1.25 - .40 * s_ * q); o.location = (x + .05 * math.sin(q * w), y, z) if t > a else (0, 0, -1); o.rotation_euler = (q * w, q * w * .7, w) if z > G + .005 else (0, 0, w)
film('cast', pose, 13.5, [], [star, *(b[0] for b in bits)], [warm.data, cool.data, strip_.data, halo.data, *(k for k, _ in feet), *bulbs], strip=.68, reach=lambda t: (-9, 9) if t < 6.6 else (-1.45, 1.65), bare=13.5, stay=[warm, cool, mic])
