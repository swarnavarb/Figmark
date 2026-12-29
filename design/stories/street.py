"""
Shops for you. The chick has opened a stall: one table, six little cakes. The
robot walks straight past. It stops. It comes back, and pays with a coin that
rings on the stones, and the lights on the stall come on, because now it is a
shop; and one customer is how a queue starts.

`props` makes the lamp post and the flower pot that stand between the shops.
"""
from kit import *
import paint
G = .12
s = start(eye=.95, world=rgb('#BFD3E6'), strength=.55, fstop=.10, tall=4.6, exposure=.1)
stone = mat('#C9B28E', .85, bump=.35, grain=9, mottle=.5, coat=.05); iron = mat('#2E2A33', .4, .6, coat=.3, bump=.1)
if sys.argv[1] == 'props':
    # each alone, on nothing, standing on the bottom of its own picture
    s.render.film_transparent = True; s.cycles.samples = 160; s.render.image_settings.color_mode = 'RGBA'; out_ = os.environ.get('OUT', tempfile.gettempdir()) + '/street'; os.makedirs(out_, exist_ok=True)
    lamp('AREA', (3.5, -3.5, 4), (0, 0, .9), 260, (1, .86, .66), 1.2); lamp('AREA', (-4, -3, 2.5), (0, 0, .9), 110, (.75, .85, 1), 1.5); c = s.camera; c.data.dof.use_dof = False
    def shoot(name, w, h): c.data.lens = 36 * FAR / w; c.location = (0, -FAR, h / 2); c.data.shift_y = 0; s.render.resolution_x, s.render.resolution_y = round(w * 300), round(h * 300); s.render.filepath = f'{out_}/{name}.png'; bpy.ops.render.render(write_still=True)
    if sys.argv[2] == 'lamp':
        rod(.055, .05, iron, at=(0, 0, .025), bevel=.01); rod(.04, .12, iron, at=(0, 0, .10), r2=.022, bevel=.008); rod(.0145, 1.50, iron, at=(0, 0, .88)); ring(.02, .009, iron, at=(0, 0, .45)); ring(.02, .009, iron, at=(0, 0, 1.45))
        rod(.045, .022, iron, at=(0, 0, 1.63), bevel=.006); glass = mat('#fff3d8', .2, coat=1, glow='#FFD58A', power=1.6); rod(.040, .13, glass, at=(0, 0, 1.70), r2=.058)
        for k in range(6): a = k * TAU / 6; wire([(.044 * math.cos(a), .044 * math.sin(a), 1.635), (.062 * math.cos(a), .062 * math.sin(a), 1.768)], .005, iron, None, False)
        rod(.078, .05, iron, at=(0, 0, 1.79), r2=.018, bevel=.006); ball(.014, iron, at=(0, 0, 1.83)); shoot('lamp', .30, 1.90)
    else:
        clay = mat('#B4603A', .8, bump=.3, grain=18, mottle=.3); rod(.075, .12, clay, at=(0, 0, .06), r2=.10, bevel=.006); ring(.10, .012, clay, at=(0, 0, .118)); r = random.Random(3); leaf = mat('#4E8B45', .5, soft=.2)
        for k in range(46): a, q = r.uniform(0, TAU), r.uniform(.01, .10); ball(.022, leaf, at=(q * math.cos(a), q * math.sin(a), .14 + r.uniform(0, .09)), squash=(1, .5, .5), seg=8)
        for k in range(20): a, q = r.uniform(0, TAU), r.uniform(.0, .10); ball(.017, mat(('#E8607F', '#F7D154', '#F6F0E6')[k % 3], .6, soft=.3), at=(q * math.cos(a), q * math.sin(a) - .03, .19 + r.uniform(0, .07)), squash=(1, 1, .7), seg=10)
        shoot('pot', .28, .34)
    sys.exit()

skym = mat('#000000', 1, glow='#ffffff', power=.95, image=paint.day()); nt = skym.node_tree; img = next(n for n in nt.nodes if n.type == 'TEX_IMAGE'); nt.links.new(img.outputs[0], nt.nodes[skym['p']].inputs['Emission Color'])
k_ = 40 / FAR; W_, H_ = WIDE * k_ * 1.05, 4.8 * k_; z0 = .95 - .95 * k_
mesh([(-W_ / 2, 26, z0), (W_ / 2, 26, z0), (W_ / 2, 26, z0 + H_), (-W_ / 2, 26, z0 + H_)], [(0, 1, 2, 3)], skym, smooth=False, uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
# setts, each a little worn, laid in rows across the street
g = np.random.default_rng(4); jig = g.uniform(0, 1, (400, 3))
def setts(u, v):
    x, y = (u - .5) * 11, -3.2 + v * 5.6; r = math.floor(y / .11); q = (x + (r % 2) * .08 + jig[r % 400, 0] * .05) / .16; c = math.floor(q); a, b = abs(q - c - .5) * 2, abs(y / .11 - r - .5) * 2
    return (x, y, G - .016 * max(a ** 7, b ** 6) + .005 * (jig[(r * 31 + c * 7) % 400, 1] - .5))
sheet(setts, 1500, 330, stone)
box((16, .10, .05), mat('#A9977B', .8, bump=.3, grain=12), at=(0, 2.45, G + .02), bevel=.015); sheet(lambda u, v: ((u - .5) * 60, 2.5 + v * 23, G + .02), 2, 2, mat('#B7A88C', .9, bump=.3, grain=4))
# the town, out of focus
r = random.Random(12); glassm = mat('#4a5a6c', .1, coat=1); lit = glowing('#FFD9A0', 1.1); roofs = [mat(c, .8, bump=.5, grain=9) for c in ('#A4513B', '#7E4A40', '#5C5660')]; walls = [mat(c, .85, bump=.25, grain=6, mottle=.25) for c in ('#E2B79B', '#D9C6A5', '#C98F7B', '#B9C4BE', '#E8D3B2', '#A9B4C4')]
def house(x, y, w, h, k):
    box((w, 1.6, h), walls[k % 6], at=(x, y + .8, G + h / 2), bevel=.03); trim = mat('#F1E8D8', .7)
    if k % 3: mesh([(x - w / 2 - .06, y - .08, G + h), (x + w / 2 + .06, y - .08, G + h), (x + w / 2 + .06, y + 1.7, G + h), (x - w / 2 - .06, y + 1.7, G + h), (x - w / 2 * .7, y + .8, G + h + .7), (x + w / 2 * .7, y + .8, G + h + .7)], [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5)], roofs[k % 3], smooth=False)
    else: box((w + .12, 1.7, .12), trim, at=(x, y + .8, G + h + .05), bevel=.03)
    n = max(2, int(w / .55))
    for zz in np.arange(.9, h - .35, .85):
        for i in range(n): X = x - w / 2 + (i + .5) * w / n; box((.30, .06, .46), trim, at=(X, y - .01, G + zz), bevel=.01); box((.23, .06, .38), lit if r.random() < .16 else glassm, at=(X, y - .03, G + zz), bevel=.005)
x = -8.5; k = 0
while x < 8.5: w = r.uniform(1.3, 2.1); house(x + w / 2, 5.2 + r.uniform(0, .6), w, r.uniform(1.7, 3.5), k); x += w + r.uniform(0, .10); k += 1
x = -12
while x < 12: w = r.uniform(1.6, 2.6); house(x + w / 2, 11, w, r.uniform(3.4, 6.2), k); x += w + .1; k += 1
leafm = mat('#6E9450', .7, soft=.3, mottle=.6, grain=8)
for X in (-3.3, -1.2, 1.9, 3.7): rod(.05, .8, mat('#5a4432', .9, bump=.6), at=(X, 3.4, G + .4), r2=.035); fluff(.46, leafm, None, (X, 3.4, G + 1.15), (1, 1, 1.1), 2600, .30, int(X * 9) + 50, thick=.05)
for X in (-2.5, .5, 3.0): rod(.018, 1.7, iron, at=(X, 2.75, G + .85)); ball(.075, glowing('#FFE3AE', 2.2), at=(X, 2.75, G + 1.74))

# The stall, and everyone at it, are a little smaller than in the other films, to
# stand clear of the shops in front: only 56 pixels of street show below those.
SMALL = .82; before = set(bpy.data.objects); play = empty()
# the stall
TX, TY, TH = .46, .10, .175; woodm = mat('#ffffff', .55, image=paint.wood(1024, 512, 5, (190, 138, 88), (112, 72, 42), 6), coat=.2, bump=.15); cloth = mat('#ffffff', .85, image=paint.stripes((244, 236, 220), (206, 58, 48)), soft=.15, bump=.2, grain=40)
box((.44, .22, .018), woodm, at=(TX, TY, G + TH), bevel=.005); sheet(lambda u, v: (TX + (u - .5) * .45, TY - .115 - .008 * math.sin(u * 60) * v, G + TH + .008 - v * .11), 90, 8, cloth)
for a in (-1, 1):
    for b in (-1, 1): rod(.010, .43 if b > 0 else .40, woodm, at=(TX + a * .20, TY + b * .095, G + (.43 if b > 0 else .40) / 2), seg=12)
sheet(lambda u, v: (TX + (u - .5) * .50, TY + .125 - v * .30, G + .475 - .10 * v - .012 * math.sin(v * math.pi)), 60, 14, cloth); sheet(lambda u, v: (TX + (u - .5) * .50, TY - .175, G + .375 - v * (.035 + .018 * abs(math.sin(u * math.pi * 9)))), 160, 4, cloth)
bulbm = mat('#fff1d0', .15, coat=1, glow='#FFC765', power=1); bulbk = knob(bulbm)
for k in range(9): ball(.0125, bulbm, at=(TX - .22 + k * .055, TY - .19, G + .315 - .012 * math.sin((k / 8) * math.pi)), seg=12)
glowl = lamp('POINT', (TX, TY - .25, G + .30), (0, 0, 0), 0, (1, .76, .42), .10)
def cake(p, at, c):
    e = empty(p, at); rod(.017, .026, mat('#B9713F', .7, bump=.4, grain=60), e, (0, 0, .013), r2=.023, seg=20, bevel=.002); ic = mat(c, .45, soft=.3, coat=.3)
    for i, (R, z) in enumerate(((.022, .032), (.016, .043), (.009, .053))): ball(R, ic, e, (0, 0, z), (1, 1, .62), 16)
    ball(.0065, mat('#D42A36', .15, coat=1), e, (0, 0, .062), seg=12); return e
for k in range(5): cake(None, (TX - .15 + k * .075, TY - .05 + .06 * (k % 2), G + TH + .009), ('#F4A6BE', '#F8F0E0', '#8ED0C4')[k % 3])
CAKE = Vector((TX + .17, TY - .06, G + TH + .009)); sold = cake(None, CAKE, '#F4A6BE'); sold.scale = (1.35,) * 3
coin = empty(); coin.scale = (1.35,) * 3; rod(.030, .007, mat('#F2C14B', .18, 1), coin, (0, 0, 0), (math.pi / 2, 0, 0), bevel=.002, seg=40); ring(.026, .003, mat('#E0A62E', .2, 1), coin, (0, -.004, 0), (math.pi / 2, 0, 0), b=8)

bot, chick = Robot(.47), Chick(.44); q1, q2 = Chick(.36, '#F6EFDC', 11), Chick(.38, '#C98F54', 12)
for o in set(bpy.data.objects) - before - {play}:
    if o.parent is None: o.parent = play
play.scale = (SMALL,) * 3; play.location = (0, 0, G * (1 - SMALL)); bpy.context.view_layer.update()
sun = lamp('AREA', (5.5, -5.0, 5.2), (0, 0, .2), 1150, (1, .80, .56), .8); lamp('AREA', (-5, -4, 3.5), (0, 0, .3), 130, (.70, .83, 1), 2.4); lamp('AREA', (4, 1, 9), (0, 7, 1), 1500, (1, .82, .60), 2)
def pose(t):
    """2.2 the robot comes; 4.6 gone by; 5.5 stops; 7.4 back; 8.2 the coin; 9.3 the cake, and the lights; 10 the queue; 13.5"""
    out_, home = ease(t, 1.7, 5.3), ease(t, 6.5, 7.7); x = lerp(lerp(-2.95, 1.66, out_), .93, home); think = pulse(t, 5.5, 6.5, .2); pay = pulse(t, 7.9, 8.7, .3); eat = ease(t, 9.2, 9.9); glad = hop(t, 10.5, 10.9) + hop(t, 12.0, 12.4)
    y = -.30 + .22 * ease(t, 6.5, 7.6)
    bot.pose(x, y, G, turn=track([(0, 4), (5.7, 4), (6.5, -172), (7.6, -172), (8.0, -166), (9.9, -160), (10.7, -118), (14, -116)], t), walk=(out_ * 13 + home * 3), stride=27 * (pulse(t, 1.7, 5.3, .4) + pulse(t, 6.5, 7.7, .25)), hop=glad * .05,
             lean=4 * pulse(t, 1.7, 5.2) + 9 * pay, nod=track([(0, 0), (5.4, 0), (5.8, -12), (6.4, 4), (7.6, 12), (9.3, 12), (10, -4), (14, -2)], t), look=38 * think, tilt=9 * think - 7 * ease(t, 11, 12),
             armR=(track([(0, 12), (7.8, 14), (8.2, 82), (8.7, 60), (9.1, 62), (9.35, 72), (10.1, 118), (14, 112)], t), 6 + 10 * eat), armL=(14 + 10 * math.sin(t * 5) * glad, 8 + 26 * glad), bendR=14 + 10 * eat, bendL=20, eyes=1 + .4 * eat, lids=1 if (t % 3.2) < .1 else 0, spin=t * 70, wob=6 * math.sin(t * 10) * glad)
    call = sum(hop(t, a, a + .36) for a in (.35, .8, 1.5, 2.6, 3.0)); sad = ease(t, 4.7, 5.5) * (1 - ease(t, 6.6, 7.0)); joy = sum(hop(t, a, a + .33) for a in (8.75, 9.12, 9.9, 10.3, 11.7, 12.4)); CX = .02
    chick.pose(CX, -.04, G, turn=track([(0, -50), (1.8, -50), (2.4, -160), (3.0, -150), (3.7, -90), (4.6, -24), (6.8, -18), (8.6, -14), (10.1, -40), (11.0, -165), (11.9, -150), (12.6, -70), (14, -66)], t), hop=call * .06 + joy * .08, flap=60 * abs(math.sin(t * 15)) * ((call > 0) + (joy > 0)), open=24 * ((call > 0) + (joy > 0) * .7), nod=30 * sad - 8 * ease(t, 7.2, 8), squash=.12 * sad, tilt=7 * math.sin(t * 1.7) * (1 - sad), blink=.45 * sad if (t % 2.7) > .1 else 1)
    a, h, sq, _ = hops(t, [(0, -3.0, .01, -3.0, 1), (9.7, -3.0, 12.3, -.40, 10)], .09); q1.pose(a, -.06, G, turn=-14 if t < 12.4 else -34, hop=h + .06 * hop(t, 12.7, 13.0), squash=sq, flap=250 * h, tilt=8 * math.sin(t * 2.4))
    a, h, sq, _ = hops(t, [(0, -3.4, .01, -3.4, 1), (10.3, -3.4, 13.0, -.84, 9)], .09); q2.pose(a, .02, G, turn=-10, hop=h, squash=sq, flap=250 * h, tilt=-8 * math.sin(t * 2))
    bpy.context.view_layer.update(); hand = play.matrix_world.inverted() @ bot.handR.matrix_world.translation
    k = ease(t, 8.3, 8.72)
    if t < 7.7: coin.location = (0, 0, -2)
    elif t < 8.3: coin.location = hand + Vector((-.03, -.02, 0))
    else:
        land = Vector((.20, -.20, G + .03)); coin.location = (hand if t < 8.4 else hand).lerp(land, k) + Vector((0, 0, .13 * 4 * k * (1 - k) + .05 * abs(math.sin(max(0, t - 8.72) * 11)) * math.exp(-max(0, t - 8.72) * 4)))
    flat = ease(t, 9.0, 10.0); coin.rotation_euler = (-math.pi / 2 * flat * .97, 0, 14 * out(t, 8.3, 10.0)); coin.location.z -= .022 * flat
    sold.location = CAKE.lerp(hand + Vector((-.01, -.03, .015)), ease(t, 9.0, 9.35))
    on = ease(t, 9.5, 9.7) * (1 - .8 * pulse(t, 9.72, 9.86, .05)); bulbk.default_value = .15 + 16 * on; glowl.data.energy = 2.6 * on
film('street', pose, 13.5, [bot, chick, q1, q2], [coin, sold], [bulbk, glowl.data], strip=.64, reach=lambda t: (-.42, 1.0))
