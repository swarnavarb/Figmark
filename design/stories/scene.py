"""
The scene. An empty house, one box of popcorn, and on the screen an old silent
picture: somebody brings home a box, and sets it down. It rattles. They bend to
look - and out springs a bear. Hearts, dancing, The End. The popcorn jumped too.

The picture on the screen is a film of its own: `python scene.py reel` first.
"""
import sys
REEL = sys.argv[1] == 'reel'
if REEL: sys.argv[1:] = ['roll'] + sys.argv[2:]
from folk import *
import paint, glob
LONG = 13.5
OUT = os.environ.get('OUT', os.path.join(tempfile.gettempdir(), 'stories'))

if REEL or sys.argv[1] == 'reellook':
    if sys.argv[1] == 'reellook': sys.argv[1] = 'look'
    G = .16
    start(eye=.62, world=(.0, .0, .0), strength=0, fstop=.03, tall=1.5, exposure=.30)
    floor_ = mat('#ffffff', .4, image=paint.wood(1024, 1024, 9, (170, 170, 170), (90, 90, 90), 7), bump=.15, coat=.3); sheet(lambda u, v: ((u - .5) * 12, -3 + v * 5.2, G), 2, 2, floor_)
    paper = mat('#8d8d8d', .9, mottle=.25, grain=3); box((14, .1, 5), paper, at=(0, 2.2, 2), bevel=0); dark = mat('#4a4a4a', .5, coat=.3); pale = mat('#dedede', .6)
    for x in np.arange(-5, 5, .26): box((.05, .02, 4), mat('#a4a4a4', .9), at=(x, 2.14, 2), bevel=.002)
    box((14, .06, .16), pale, at=(0, 2.12, G + .08), bevel=.01)
    # a window with the moon in it, a lamp, two pictures and a rug
    box((1.0, .05, 1.0), pale, at=(-1.75, 2.12, 1.02), bevel=.01); box((.86, .05, .86), glowing('#8a8a8a', .5), at=(-1.75, 2.10, 1.02), bevel=.002); ball(.13, glowing('#ffffff', 2.4), at=(-1.55, 2.06, 1.16), squash=(1, .1, 1)); [box(q, pale, at=(-1.75, 2.06, 1.02), bevel=.004) for q in ((.04, .04, .9), (.9, .04, .04))]
    for x, z, q in ((1.55, 1.05, .42), (2.25, 1.0, .34)): box((q, .04, q * 1.2), dark, at=(x, 2.12, z), bevel=.012); box((q * .74, .04, q * .92), pale, at=(x, 2.105, z), bevel=.002); ball(q * .2, dark, at=(x, 2.08, z), squash=(1, .1, 1.3))
    sheet(lambda u, v: (.12 + 1.35 * v * math.cos(u * TAU), .1 + .62 * v * math.sin(u * TAU), G + .012), 48, 3, mat('#6c6c6c', 1, bump=.6, grain=40, mottle=.5))
    rod(.02, 1.0, dark, at=(2.75, 1.2, G + .5)); rod(.24, .26, glowing('#ffffff', 1.4), at=(2.75, 1.2, G + 1.08), r2=.14)
    lamp('AREA', (-3.5, -4.2, 3.6), (0, 0, .6), 330, (1, 1, 1), .7); lamp('AREA', (4, -3, 1.8), (0, 0, .5), 70, (1, 1, 1), 1)
    who = Person(.92, skin='#e8e8e8', hair='#1c1c1c', shirt='#f2f2f2', pants='#3a3a3a', shoes='#141414', belt='#151515', scarf='#2a2a2a', big=1.12)
    # the box, its lid, and who is in it, on a spring
    card = mat('#b4b4b4', .7, bump=.15, grain=20); band = mat('#2c2c2c', .5); BW = .36; crate = empty()
    for q in (-1, 1): box((BW, .012, .28), card, crate, (0, q * BW * .42, .14), bevel=.004); box((.012, BW * .84, .28), card, crate, (q * BW / 2, 0, .14), bevel=.004)
    box((BW, BW * .84, .01), card, crate, (0, 0, .006), bevel=.002); box((.06, BW * .84 + .02, .281), band, crate, (0, 0, .1405), bevel=.003); lid = empty(crate, (0, 0, .28)); box((BW + .04, BW * .84 + .04, .045), pale, lid, (0, 0, .02), bevel=.008); box((.062, BW * .84 + .044, .047), band, lid, (0, 0, .02), bevel=.004)
    for q in (-1, 1): ring(.045, .014, band, lid, (q * .045, 0, .062), (math.pi / 2, .5 * q, 0), a=24)
    fur, muz = mat('#a8a8a8', .9, sheen=.4, mottle=.2), mat('#ececec', .9); bk = mat('#0a0a0a', .1, coat=1); bear = empty(crate); bear.scale = (1.15,) * 3; fluff(.105, fur, bear, (0, 0, .0), (1, .9, 1.1), 3000, .2, 3, thick=.02); fluff(.062, muz, bear, (0, -.060, -.01), (1, .6, 1.1), 900, .2, 4, thick=.03)
    face = empty(bear, (0, 0, .165)); fluff(.092, fur, face, (0, 0, 0), (1.05, .95, .95), 3000, .2, 5, thick=.02); fluff(.042, muz, face, (0, -.082, -.022), (1.15, .8, .85), 700, .2, 6, thick=.035); ball(.016, bk, face, (0, -.122, -.008), (1.3, .8, .9), 12)
    for q in (-1, 1): ball(.013, bk, face, (q * .036, -.084, .026), seg=12); fluff(.036, fur, face, (q * .075, 0, .075), (1, .6, 1), 700, .25, 8 + q, thick=.03)
    paws = []
    for q in (-1, 1): e = empty(bear, (q * .085, -.01, .06)); fluff(.040, fur, e, (0, 0, -.07), (.9, .9, 1.9), 900, .22, 11 + q, thick=.03); paws.append(e)
    coil = wire([(.055 * math.cos(k * .8), .055 * math.sin(k * .8), k / 60) for k in range(61)], .008, mat('#dddddd', .2, 1), crate)
    hp = [(16 * math.sin(a) ** 3 / 17, (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a)) / 17) for a in np.linspace(0, TAU, 40, False)]; hm = glowing('#ffffff', 1.6); hearts = []
    for k in range(9): e = empty(); mesh([(0, 0, 0)] + [(a, 0, b) for a, b in hp], [(0, i + 1, (i + 1) % 40 + 1) for i in range(40)], hm, e, smooth=False).modifiers.new('s', 'SOLIDIFY').thickness = .2; hearts.append((e, 7.55 + k * .30, (-1) ** k * (.10 + .05 * (k % 4)), .055 + .018 * (k % 3)))
    AT = .42
    def pose(t):
        """t is the time in the stalls: 2.1 picture begins; 4.7 set down; 5.7 it rattles; 7 the bear; 8.3 joy; 10.6 The End"""
        k = ease(t, 2.0, 4.3); x = lerp(-2.7, AT - .47, k) - .22 * back(t, 7.0, 7.3) * (t > 7) + .16 * ease(t, 8.0, 8.5); down = pulse(t, 4.35, 5.25, .4); peer = pulse(t, 5.9, 7.02, .3); shock = pulse(t, 7.0, 8.0, .12); joy = ease(t, 8.3, 8.6); b = math.sin((t - 8.4) * TAU * .95)
        who.pose(x, 0, G, turn=-14 - 26 * joy, gone=x + 3, stride=27 * pulse(t, 1.8, 4.35, .3), full=27, crouch=34 * down + 12 * peer + 14 * joy * max(0, -b) + 6 * shock, hop=.12 * joy * max(0, b) + .06 * hop(t, 7.0, 7.28), lean=26 * down + 26 * peer - 15 * shock, nod=6 * down + 10 * peer - 8 * joy, sway=7 * joy * b, tilt=8 * joy * b + 9 * pulse(t, 5.3, 5.9),
                 armR=(lerp(lerp(track([(0, 62), (4.3, 62), (4.8, 48), (5.2, 10)], t), 118, shock), 176, joy) + 14 * joy * b, 6 + 14 * shock + 24 * joy), armL=(lerp(lerp(track([(0, 62), (4.3, 62), (4.8, 48), (5.2, 10)], t), 118, shock), 176, joy) - 14 * joy * b, 6 + 14 * shock + 24 * joy), bendR=lerp(26, 80, shock) - 26 * joy, bendL=lerp(26, 80, shock) - 26 * joy, blink=1 if (t % 2.7) < .1 else 0)
        bpy.context.view_layer.update(); held = (who.handR.matrix_world.translation + who.handL.matrix_world.translation) / 2 + Vector((.13, 0, -.12)); put = ease(t, 4.5, 4.85); rat = sum(pulse(t, a, a + .34, .08) for a in (5.45, 6.05, 6.55)); crate.location = held.lerp(Vector((AT, 0, G)), put); crate.location.z = max(crate.location.z, G) + .02 * rat * abs(math.sin(t * 31)); crate.rotation_euler = (0, .09 * rat * math.sin(t * 43), -.18)
        up = clamp((t - 7.0) / .16); jig = math.exp(-max(0, t - 7.1) * 1.5) * math.sin((t - 7.1) * 17) * (t > 7.1); H = lerp(.10, .42 + .13 * jig + .02 * joy * b, up); bear.location = (.03 * jig, 0, H); bear.rotation_euler = (0, .20 * jig + .16 * joy * b, 0); coil.scale = (1, 1, max(.02, H - .1)); face.rotation_euler = (.0, .18 * joy * b, .0)
        for q, e in zip((-1, 1), paws): e.rotation_euler = (0, -q * math.radians(lerp(10, 118 + 22 * math.sin(t * 11) * joy, up)), 0)
        f = clamp((t - 7.0) / .85); lid.location = (.62 * f, .12 * f, .28 + 1.15 * f - 1.42 * f * f); lid.rotation_euler = (0, f * TAU * 1.0, .4 * f)
        for e, st, dx, sz in hearts: q = t - st; e.location = (AT + dx + .04 * math.sin(q * 4), -.12, G + .62 + .30 * q) if q > 0 else (0, 0, -3); e.rotation_euler = (0, .25 * math.sin(q * 3), 0); e.scale = (sz * clamp(q * 4) * (1 - ease(q, 1.6, 2.3)) + .001,) * 3
    film('reel', pose, LONG, [who], [crate, lid, bear, face, *paws, coil, *(h[0] for h in hearts)], strip=1.5, samples=14, scale=1.1, pad=(9, 9))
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

lamp('AREA', (-3.5, -3.8, 2.8), (-1, 0, .3), 170, (1, .74, .50), 1.2); lamp('AREA', (3.5, -2.5, 1.6), (-1, 0, .3), 60, (.7, .78, 1), 1.2)
def pose(t):
    """7.0: out it springs, and up goes the popcorn"""
    for o, vx, vy, vz, dl in fly:
        q = t - 7.04 - dl
        if q < 0: o.location = (PX, PY, G + .19); continue
        T = (vz + math.sqrt(vz * vz + 4 * 2.5 * .19)) / 5.0; q2 = min(q, T); z = G + .21 + vz * q2 - 2.5 * q2 * q2
        o.location = (PX + vx * q2, PY + vy * q2, max(z, G + .015)); o.rotation_euler = (q2 * 7 * vx, q2 * 9, vy * 5)
def before(t):
    was = n_.image; n_.image = frame(t); bpy.data.images.remove(was)   # Cycles keeps an image it has seen, so each frame is a new one
film('scene', pose, LONG, [], [f[0] for f in fly], strip=1.16, reach=lambda t: (-1.45, 1.95), before=before)
