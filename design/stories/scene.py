"""
The scene. Two seats, one box of popcorn, and on the screen an old silent
picture: a rocket comes down on the moon, the robot in it plants its flag, and
somebody is there already. In the stalls the popcorn flies at the landing, the
chick sees who it is up there, and by The End it has gone to sleep on a friend.

The picture on the screen is a film of its own: `python scene.py reel` first.
"""
import sys
REEL = sys.argv[1] == 'reel'
if REEL: sys.argv[1:] = ['roll'] + sys.argv[2:]
from kit import *
import paint, glob
LONG = 13.5
OUT = os.environ.get('OUT', os.path.join(tempfile.gettempdir(), 'stories'))

if REEL or sys.argv[1] == 'reellook':
    if sys.argv[1] == 'reellook': sys.argv[1] = 'look'
    G = .20
    start(eye=.62, world=(.0, .0, .0), strength=0, fstop=.03, tall=1.5, exposure=.25)
    dust = mat('#b9b6ae', .95, bump=.9, grain=5, mottle=.35); r = random.Random(9); pits = [(r.uniform(-4.5, 4.5), r.uniform(.3, 6), r.uniform(.12, .5)) for _ in range(34)]
    def moon(u, v):
        x, y = (u - .5) * 14, -5 + v * 15; z = G + .06 * math.sin(x * 1.3 + 2) * min(1, abs(y)) - .010 * max(0, y - 1) ** 2
        for a, b, q in pits:
            d = math.hypot(x - a, (y - b)) / q
            if d < 1.6: z += q * (.22 * math.exp(-((d - 1) / .22) ** 2) - .20 * (d < 1) * (1 - d * d))
        return (x, y, z)
    sheet(moon, 260, 200, dust); g = np.random.default_rng(2); st = glowing('#ffffff', 5)
    for _ in range(150): ball(g.uniform(.006, .016), st, at=(g.uniform(-9, 9), 14, g.uniform(.3, 3.2)), seg=6)
    ball(.9, mat('#8fa9c4', .6, mottle=.8, grain=2.2), at=(3.4, 12, 1.9))
    lamp('AREA', (-5, -3, 3.4), (0, 0, .4), 420, (1, 1, 1), .5); lamp('AREA', (4, -2, 1.5), (0, 0, .4), 60, (1, 1, 1), 1)
    ship = empty(); ship.scale = (1.3,) * 3; hull, fin = mat('#e8e6e0', .3, coat=.6, bump=.05), mat('#555555', .4, coat=.5)
    prof = [(.0, 1.0), (.09, .88), (.17, .66), (.19, .44), (.15, .18), (.11, .10)]; sheet(lambda u, v: (lerp(prof[min(4, int(v * 5))][0], prof[min(5, int(v * 5) + 1)][0], v * 5 % 1 if v < 1 else 0) * math.cos(u * TAU), lerp(prof[min(4, int(v * 5))][0], prof[min(5, int(v * 5) + 1)][0], v * 5 % 1 if v < 1 else 0) * math.sin(u * TAU), lerp(prof[min(4, int(v * 5))][1], prof[min(5, int(v * 5) + 1)][1], v * 5 % 1 if v < 1 else 0)), 40, 41, hull, ship)
    ring(.075, .018, fin, ship, (0, -.185, .56), (math.pi / 2, 0, 0)); ball(.066, mat('#111111', .05, coat=1), ship, (0, -.165, .56), (1, .4, 1))
    for k in range(3): a = k * TAU / 3 + .5; mesh([(.13 * math.cos(a), .13 * math.sin(a), .38), (.32 * math.cos(a), .32 * math.sin(a), .0), (.12 * math.cos(a), .12 * math.sin(a), .14)], [(0, 1, 2)], fin, ship, smooth=False).modifiers.new('s', 'SOLIDIFY').thickness = .03
    fire = empty(ship, (0, 0, .1)); rod(.02, .5, glowing('#ffffff', 10), fire, (0, 0, -.25), r2=.09, bevel=.001)
    smoke = mist('#ffffff', .6); clouds = [(ball(.16, smoke, seg=20), r.uniform(-1, 1), r.uniform(-1, .2), k) for k in range(20)]
    pole = empty(); rod(.010, .62, hull, pole, (0, 0, .31)); flag = sheet(lambda u, v: (u * .30, .02 * math.sin(u * 7), .40 + v * .20), 14, 6, mat('#ffffff', .7), pole); ball(.045, fin, pole, (.15, -.02, .50), (1, .3, 1))
    bot, chick = Robot(.62), Chick(.62)
    def pose(t):
        """t is the time in the stalls: 2.1 picture begins; 4.6 lands; 6 out; 7.3 the flag; 7.9 somebody; 9 together; 10.9 The End"""
        land = 1 - (1 - clamp((t - 2.0) / 2.6)) ** 2; ship.location = (-1.55, .7, G + 1.7 * (1 - land)); ship.rotation_euler = (0, .06 * math.sin(t * 6) * (1 - land), 0); fire.scale = (1, 1, max(.001, (1 - ease(t, 4.3, 4.65)) * (.8 + .3 * math.sin(t * 47))))
        for o, a, b, k in clouds: q = t - 3.8 - k * .045; o.location = (-1.55 + a * (.2 + 1.1 * (1 - math.exp(-max(q, 0) * 1.6))), .6 + b * .8, G + .1 + .10 * (k % 3)) if q > 0 else (0, 0, -3); o.scale = (max(.01, (1 + max(q, 0) * .5) * ease(q, 0, .4) * (1 - ease(q, 1.3, 2.8))),) * 3
        out_ = ease(t, 5.3, 6.9); x = lerp(-1.5, -.30, out_); moonhop = abs(math.sin(out_ * math.pi * 3)) * .20 * (0 < out_ < 1); see = ease(t, 7.75, 8.0); joy = pulse(t, 8.9, 13.4, .3)
        bot.pose(x, -.05 + .5 * (1 - ease(t, 5.3, 5.8)), G if t > 5.25 else -3, turn=-24, walk=out_ * 5, stride=24 * (0 < out_ < 1), hop=moonhop + joy * .24 * abs(math.sin((t - 8.9) * 2.6)), armR=(20 + 60 * pulse(t, 6.9, 7.6, .2) + 100 * joy + 50 * pulse(t, 7.85, 8.8, .1), 20 * joy), armL=(20 + 100 * joy, 20 * joy), lean=-10 * pulse(t, 7.8, 8.4, .1), nod=-6 * joy, spin=t * 90)
        pole.location = (.12, -.05, G + .5 * (1 - ease(t, 7.0, 7.35)) - .03) if t > 6.95 else (.12, 0, -3); pole.rotation_euler = (0, .1 * math.exp(-max(0, t - 7.35) * 4) * math.sin(t * 40), 0)
        pop = back(t, 7.7, 8.0) if t > 7.7 else 0
        chick.pose(.82 - .22 * ease(t, 8.7, 9.2), -.05, G - .42 * (1 - pop), turn=200, hop=joy * .26 * abs(math.sin((t - 8.9) * 2.6 + .8)), flap=70 * abs(math.sin(t * 15)) * clamp(pulse(t, 8.0, 8.6, .1) + joy), open=20 * joy, tilt=8 * math.sin(t * 3))
    film('reel', pose, LONG, [bot, chick], [ship, fire, pole, *(c[0] for c in clouds)], strip=1.5, samples=14, scale=1.1, pad=(9, 9))
    sys.exit()

G = .15
s = start(eye=.72, world=rgb('#20100c'), strength=.10, fstop=.045, tall=4.8, exposure=.35)
carpet = mat('#4a1016', .95, bump=.6, grain=40, sheen=.4, mottle=.4); sheet(lambda u, v: ((u - .5) * 12, -2.5 + v * 7, G), 2, 2, carpet)
D = 3.0; K = (FAR + D) / FAR; SX, SW, SZ, SH = .42, 2.62, .665, .60
wallm = mat('#2a1214', .9, bump=.2, sheen=.3); velvet = mat('#7a0f1c', .9, sheen=1, bump=.12, grain=60, mottle=.3)
box((16, .1, 8), wallm, at=(0, D + .5, 3), bevel=0)
cx, cz, w, h = SX * K, .72 + (SZ - .72) * K, SW * K, SH * K
def frame(t):
    """The reel, aged: grey, sooted at the edges, jumping in its gate, with its numbers before and its last words after."""
    from PIL import Image, ImageDraw, ImageFilter
    W, H = 756, 165; f = round(t * FPS); g = np.random.default_rng(f)
    got = sorted(glob.glob(f'{OUT}/reel/{f:04d}-*.png'))
    im = Image.open(got[0]).convert('L').resize((W, H)) if got else Image.new('L', (W, H), 90)
    if t < 2.05:
        im = Image.new('L', (W, H), 176); d = ImageDraw.Draw(im); n = 3 - int(t / .69); d.pieslice([W / 2 - 500, H / 2 - 500, W / 2 + 500, H / 2 + 500], -90, -90 + (t / .69 % 1) * 360, fill=138)
        for r in (62, 74): d.ellipse([W / 2 - r, H / 2 - r, W / 2 + r, H / 2 + r], outline=40, width=4)
        d.line([0, H / 2, W, H / 2], fill=70, width=2); d.line([W / 2, 0, W / 2, H], fill=70, width=2); q = paint.words(str(max(1, n)), 100, (0, 0, 0), (255, 255, 255), 'DejaVuSans-Bold.ttf', 4).convert('L'); im.paste(24, (W // 2 - q.width // 2, H // 2 - q.height // 2), Image.eval(q, lambda v: 255 - v))
    if t > 10.6:
        k = ease(t, 10.6, 11.5); R = lerp(430, 0, k); m = Image.new('L', (W, H), 0); ImageDraw.Draw(m).ellipse([W * .56 - R, H * .52 - R, W * .56 + R, H * .52 + R], fill=255); im = Image.composite(im, Image.new('L', (W, H), 8), m.filter(ImageFilter.GaussianBlur(3)))
        q = paint.words('The End', 74, pad=10).convert('L'); q = Image.eval(q, lambda v: int(v * ease(t, 11.4, 12.1))); im.paste(Image.eval(q, lambda v: max(8, int(v * .93))), (W // 2 - q.width // 2, H // 2 - q.height // 2))
    a = np.asarray(im, float) / 255; yy, xx = np.mgrid[-1:1:H * 1j, -1:1:W * 1j]; a = a * (1 - .55 * np.clip(np.abs(xx) ** 6 + np.abs(yy) ** 6, 0, 1)); still = t > LONG - .3
    a = a * (1 if still else g.uniform(.93, 1.04)) + (0 if still else 1) * g.normal(0, .025, a.shape); a = np.roll(a, 0 if still else int(g.integers(-1, 2)), 0)
    if not still and g.random() < .4: a[:, g.integers(0, W)] += .22
    a = np.clip(a ** 1.45 * 1.1, .02, 1); c = np.stack([a * 1.0, a * .93, a * .80, np.ones_like(a)], -1)[::-1]
    p = bpy.data.images.new('screen', W, H, float_buffer=False); p.pixels.foreach_set(c.astype('f4').ravel()); p.update(); return p
pic = frame(0); screen = mat('#050505', .6, image=pic, glow='#ffffff', power=3.4); nt = screen.node_tree; n_ = next(q for q in nt.nodes if q.type == 'TEX_IMAGE'); nt.links.new(n_.outputs[0], nt.nodes[screen['p']].inputs['Emission Color'])
mesh([(cx - w / 2, D, cz - h / 2), (cx + w / 2, D, cz - h / 2), (cx + w / 2, D, cz + h / 2), (cx - w / 2, D, cz + h / 2)], [(0, 1, 2, 3)], screen, smooth=False, uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
gilt = mat('#B98A34', .35, 1, bump=.3, grain=30)
for z in (cz - h / 2 - .05, cz + h / 2 + .05): box((w + .2, .1, .06), gilt, at=(cx, D - .02, z), bevel=.02)
for x in (cx - w / 2 - .06, cx + w / 2 + .06): box((.06, .1, h + .16), gilt, at=(x, D - .02, cz), bevel=.02)
def drape(x0, x1, z1): sheet(lambda u, v: (lerp(x0, x1, u), D + .12 + .09 * math.sin(u * (x1 - x0) * 21) + .03 * math.sin(u * 40 + v), G + v * z1), 260, 12, velvet)
drape(-6, cx - w / 2 - .1, 7); drape(cx + w / 2 + .1, 6, 7)
sheet(lambda u, v: ((u - .5) * 12, D - .1 + .07 * math.sin(u * 190), 1.35 + v * 5.5 - .16 * abs(math.sin(u * 22)) * (1 - v)), 800, 8, velvet)
for x in np.arange(-5.9, 5.9, .06): rod(.02, .12, gilt, at=(x, D - .16, 1.32 - .16 * abs(math.sin((x / 12 + .5) * 22))), seg=6, bevel=.001)
# old lamps on the wall, lit low
for x in (-2.95, 3.05):
    for zz in (2.0, 3.9):
        rod(.02, .2, gilt, at=(x, D - .3, zz - .16)); box((.30, .10, .05), gilt, at=(x, D - .3, zz - .05), bevel=.02)
        ball(.10, glowing('#FFB866', 5), at=(x, D - .32, zz + .06), squash=(1, .6, 1.2)); lamp('POINT', (x, D - .7, zz + .2), (0, 0, 0), 10, (1, .62, .30), .1)
# the row in front
seat = mat('#6d0f1a', .85, sheen=.8, bump=.15, grain=50)
for x in np.arange(-3.3, 3.4, .60): box((.52, .16, .40), seat, at=(x + .04, 1.3, G + .02), rot=(-.12, 0, 0), bevel=.075, cuts=5); box((.05, .3, .24), mat('#2b1710', .4, coat=.5), at=(x - .26, 1.2, G + .02), bevel=.015)
# popcorn
paper = paint.Image.new('RGB', (400, 100), (240, 232, 214)); d = paint.ImageDraw.Draw(paper)
for k in range(10): d.rectangle((k * 40, 0, k * 40 + 19, 100), fill=(196, 38, 34))
PX, PY = -.52, -.10; tub = mat('#ffffff', .55, image=paint.save(paper, 'tub'))
sheet(lambda u, v: ((.082 + .032 * v) * math.cos(u * TAU) + PX, (.082 + .032 * v) * math.sin(u * TAU) + PY, G + .22 * v), 40, 6, tub)
corn = [mat(c, .75, soft=.3, bump=.4, grain=40) for c in ('#F7E9BE', '#F2D98E', '#FBF3DA')]; r = random.Random(4)
def kernel(m, sz):
    e = empty()
    for _ in range(4): ball(sz * r.uniform(.5, .8), m, e, tuple(r.uniform(-.55, .55) * sz for _ in range(3)), seg=10)
    return e
for _ in range(46): a, q = r.uniform(0, TAU), math.sqrt(r.random()) * .10; k = kernel(corn[_ % 3], .021); k.location = (PX + q * math.cos(a), PY + q * math.sin(a), G + .215 + .03 * (1 - q * 9) + r.uniform(0, .015))
fly = [(kernel(corn[k % 3], .021), r.uniform(-.8, .8), r.uniform(-.5, .2), r.uniform(.9, 1.75), r.uniform(0, .10)) for k in range(26)]

bot, chick = Robot(.50), Chick(.48)
lamp('AREA', (-3.5, -3.8, 2.8), (-1, 0, .3), 170, (1, .74, .50), 1.2); lamp('AREA', (3.5, -2.5, 1.6), (-1, 0, .3), 60, (.7, .78, 1), 1.2)
BX, CX = -1.42, -.93
def pose(t):
    """4.6 lands and the popcorn flies; 7.9 'that is me!'; 11 sleepy; 13.5"""
    bang = math.exp(-max(0, t - 4.55) * 2.6) * (t > 4.55); meet = pulse(t, 8.0, 9.4, .25); nap = ease(t, 10.7, 12.3); laugh = pulse(t, 9.0, 10.4, .3)
    bot.pose(BX + .10 * nap, 0, G, turn=track([(0, 28), (4.5, 28), (4.7, 20), (8.2, 28), (8.5, -8), (9.3, -8), (9.8, 28), (11.0, 20), (14, 14)], t), lean=-9 * bang + 2 * math.sin(t * 8) * laugh, nod=-10 - 6 * bang + 24 * meet * .5 + 18 * nap * pulse(t, 11.2, 14.5), look=-6 * meet + 0 * nap, tilt=8 * meet - 6 * nap, hop=.05 * hop(t, 4.57, 4.85),
             armR=(14 + 80 * bang + 12 * laugh + 10 * nap, 4), armL=(16 + 80 * bang + 34 * nap, 6), bendR=24, bendL=26 + 20 * nap, eyes=1 + .3 * bang, lids=(1 if (t % 3.1) < .1 else .1) if t < 12.4 else .45, spin=t * 50, wob=bang * 40 * math.sin(t * 30) + 6 * math.sin(t * 9) * laugh)
    peck = sum(hop(t, a, a + .26) for a in (.7, 1.05, 1.5, 5.9, 6.25)); cg = sum(hop(t, a, a + .32) for a in (8.05, 8.4, 8.75)); clap = laugh
    chick.pose(CX + .09 * ease(t, .2, .5) * (1 - ease(t, 1.9, 2.2)) + .09 * pulse(t, 5.7, 6.7, .2) - .20 * nap - .05 * bang, -.03, G, turn=track([(0, -4), (1.8, -4), (2.2, 34), (4.5, 34), (4.7, 20), (5.7, -4), (6.6, -4), (7.0, 32), (8.3, 32), (8.6, 168), (9.3, 168), (9.7, 32), (10.8, 26), (14, -20)], t), hop=.13 * hop(t, 4.56, 4.95) + cg * .07 + .04 * abs(math.sin(t * 9)) * clap,
               nod=34 * peck - 12 * (1 - nap) * (peck == 0) + 16 * nap, lean=16 * peck, tilt=-15 * nap + 8 * math.sin(t * 2) * pulse(t, 6.8, 8), flap=75 * bang + 60 * abs(math.sin(t * 16)) * (clap + (cg > 0)) * .8, open=30 * bang + 20 * meet, blink=1 if nap > .75 or (t % 2.5) < .1 else (.6 * nap), squash=.06 * nap + (.03 * math.sin(t * 2.6) * nap if t < 13.2 else 0))
    for o, vx, vy, vz, dl in fly:
        q = t - 4.62 - dl
        if q < 0: o.location = (PX, PY, G + .19); continue
        T = (vz + math.sqrt(vz * vz + 4 * 2.5 * .19)) / 5.0; q2 = min(q, T); z = G + .21 + vz * q2 - 2.5 * q2 * q2
        o.location = (PX + vx * q2, PY + vy * q2, max(z, G + .015)); o.rotation_euler = (q2 * 7 * vx, q2 * 9, vy * 5)
def before(t):
    was = n_.image; n_.image = frame(t); bpy.data.images.remove(was)   # Cycles keeps an image it has seen, so each frame is a new one
film('scene', pose, LONG, [bot, chick], [f[0] for f in fly], strip=1.16, reach=lambda t: (-1.9, 1.95), before=before)
