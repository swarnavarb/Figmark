"""
The cast. The curtain is up and the light comes looking for the star: the
robot, stuck with fright in the middle of the stage. It tries to creep off.
The chick hops on, takes a bow to show how it is done, and dances; the robot
taps one foot, then the other, and then there is no stopping it. They bow
together, and roses land at their feet.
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
shell, foot = mat('#B98A34', .3, 1, bump=.2, grain=30), glowing('#FFC98A', 9)
for x in np.arange(-3.3, 3.31, .44):
    rod(.052, .05, shell, at=(x, -1.22, G + .012), rot=(-.5, 0, 0), r2=.036); ball(.024, foot, at=(x, -1.17, G + .036), seg=12)
strip_ = lamp('AREA', (0, -1.9, G + .10), (0, 1.5, .7), 26, (1, .72, .42), 1); strip_.data.shape = 'RECTANGLE'; strip_.data.size = 6.5; strip_.data.size_y = .08
spot = lamp('SPOT', (-1.4, -5.0, 6.6), (0, 0, G), 6500, (1, .93, .80), .06, 9.0, .18)
lamp('AREA', (4, 1.6, 4), (0, 0, .3), 90, (.62, .42, 1), 1.6); lamp('AREA', (-4, 1.6, 4), (0, 0, .3), 70, (1, .35, .55), 1.6)
lamp('AREA', (0, .4, 6.4), (0, 2.9, 4.2), 55, (1, .5, .5), 4)
def aim(x, y): spot.rotation_euler = (Vector((x, y, G + .12)) - spot.location).to_track_quat('-Z', 'Y').to_euler()

petal, leaf = mat('#C4122F', .6, sheen=.7, soft=.15), mat('#3E7A34', .55)
def rose():
    e = empty(); r = random.Random(1)
    for k in range(11):
        a = k * 2.4; q = .006 + k * .0024
        ball(.022 + k * .0008, petal, e, (q * math.cos(a), q * math.sin(a), .1 - k * .0022), (1, .55, .95), 12).rotation_euler = (0, 0, a + 1.57)
    rod(.004, .17, leaf, e, (0, 0, .0), seg=8); ball(.022, leaf, e, (.02, 0, .01), (1.2, .3, .6), 10); return e
rng = random.Random(6)
roses = [(rose(), 11.35 + k * .22, x, y, rng.uniform(-1, 1)) for k, (x, y) in enumerate(((-.72, -.42), (.55, -.50), (-.22, -.62), (.98, -.2), (-1.15, -.16), (.20, -.40)))]

bot = Robot(.46); chick = Chick(.46)
def pose(t):
    """0 the light hunts; 1.6 found; 3 creeps; 4 chick on; 5.4 bow; 6.2 dance; 8 both; 10.6 bow; 13.5"""
    scared = pulse(t, 1.5, 4.6, .15); creep = ease(t, 2.9, 4.0); home = ease(t, 7.6, 8.3)
    x = .12 + .42 * creep - .34 * home
    beat = t * 2.0; b = math.sin(beat * TAU / 2)                    # two steps a second
    tap = pulse(t, 6.4, 7.7, .2); dance = pulse(t, 7.7, 10.5, .25); bow = pulse(t, 10.7, 12.0, .35); up = ease(t, 12.0, 12.4)
    twirl = ease(t, 9.35, 10.15) * 360
    turn = track([(0, 180 + 20), (1.3, 200), (1.62, 270), (2.8, 270), (3.1, 340), (4.2, 340), (4.6, 205), (7.5, 205), (8.0, 270), (14, 270)], t) + twirl
    shiver = math.sin(t * 60) * 1.4 * scared * (1 - creep)
    bot.pose(x + .10 * b * dance, 0, G, turn=turn, hop=abs(b) * .045 * dance + .10 * hop(t, 12.5, 12.9), walk=creep * 5, stride=16 * pulse(t, 2.9, 4.0, .1), sway=shiver * .6 + 9 * b * dance, tilt=shiver + 10 * b * dance - 9 * pulse(t, 5.0, 6.3),
             lean=-7 * scared + 34 * bow, nod=12 * scared + 14 * bow - 8 * up, look=(-34 + 0) * pulse(t, 2.95, 4.1, .1) * -1, eyes=1 + .5 * scared, lids=0 if scared else (.25 if t < 7.4 else 0) + (1 if 6.0 < t < 6.12 or 12.95 < t < 13.07 else 0),
             armR=(track([(0, 0), (1.5, 0), (1.62, 62), (2.8, 62), (3.1, 10), (7.6, 0), (8, 0), (14, 0)], t) + (70 + 70 * b) * dance, 8 + 45 * dance + 70 * bow + 125 * up), armL=(track([(0, 0), (1.5, 0), (1.62, 62), (2.8, 62), (3.1, 10), (7.6, 0), (14, 0)], t) + (70 - 70 * b) * dance, 8 + 45 * dance + 10 * bow + 125 * up),
             bendR=60 * pulse(t, 1.55, 2.9, .1) + 20 * dance, bendL=60 * pulse(t, 1.55, 2.9, .1) + 20 * dance, spin=t * 90, wob=shiver * 5 + 14 * math.sin(t * 13) * dance, squash=.05 * (1 - abs(b)) * dance)
    bot.footR.rotation_euler.y += math.radians(-22) * tap * max(0, b); bot.legL.rotation_euler.y += math.radians(-16) * dance * max(0, b); bot.legR.rotation_euler.y += math.radians(-16) * dance * max(0, -b)
    legs = [(0, -2.35, .01, -2.35, 1), (3.7, -2.35, 5.0, -.50, 5)]
    cx, h, sq, _ = hops(t, legs, .09)
    solo = pulse(t, 6.0, 7.7, .2); cb = pulse(t, 5.2, 5.95, .22); both = max(solo, dance); glad = sum(hop(t, a, a + .34) for a in (12.45, 12.85, 13.2))
    turn = track([(0, -10), (4.7, -10), (5.1, -68), (5.95, -68), (6.2, -40), (7.5, -20), (7.9, -82), (14, -82)], t) + solo * 0 + ease(t, 6.55, 7.05) * 360 - ease(t, 8.6, 9.2) * 360
    chick.pose(cx + .09 * b * both, -.03, G, turn=turn, hop=h + abs(b) * .06 * both + glad * .08, squash=sq + .10 * (1 - abs(b)) * both, lean=36 * max(cb, bow), nod=16 * max(cb, bow) - 12 * up, tilt=14 * b * both, flap=(66 * abs(b)) * both + 60 * max(cb, bow) + 60 * abs(math.sin(t * 17)) * (glad > 0) + 20 * h / .1, open=20 * (glad > 0), blink=1 if (t % 2.9) < .1 else 0)
    # the light: sweeps, finds, follows
    sx = track([(0, -2.0), (.7, 1.5), (1.25, -.35), (1.6, .12), (2.9, .12), (4.0, .54), (4.4, .3), (5.2, -.1), (7.7, 0), (8.3, -.12), (14, -.12)], t)
    aim(sx, .15 * math.sin(t * 3) * (t < 1.4)); spot.data.spot_size = math.radians(track([(0, 7.5), (4.1, 7.5), (5.2, 13), (14, 13)], t)); spot.data.energy = 6500 * track([(0, 1), (4.1, 1), (5.2, 1.0), (14, 1.0)], t)
    for o, a, rx, ry, w in roses:
        k = clamp((t - a) / .62); z = G + .02 + (1 - k) * (.9 - .1 * k) + .9 * k * (1 - k); b2 = .05 * hop(t, a + .62, a + .82)
        o.location = (rx + (1 - k) * w * .5, ry - (1 - k) * .9, z + b2 if t > a else -1); o.rotation_euler = (1.45 + (1 - k) * 7, .1, w * 2 + (1 - k) * 3)
film('cast', pose, 13.5, [bot, chick], [spot, *(r[0] for r in roses)], [spot.data], strip=.68, reach=lambda t: (-2.9, 2.6) if t < 5.4 else (-1.6, 1.5), bare=13.5)
