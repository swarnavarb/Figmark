"""
Shops for you. The street they stand on, for a whole day of forty seconds. A
girl kicks a ball, her brother misses it, and it rolls out in front of the van,
which only just stops. Nobody dares fetch it. The dog does. Then the sun goes
down and the lamps come on, and they are all called home; the van goes by with
its lights on, and a star falls. And in the morning the dog is out first, with
the ball.

The ground is flat and runs well up behind the shops' feet, .55 above the foot
of the band, or they would hang in the air. What is over the roofs is painted
in afterwards (heavens.py), which also says what o'clock it is.

`props` makes the lamp post and the flower pot that stand between the shops.
"""
from folk import *
import paint
from heavens import DAY, daylight, glow, moonlight, lamps_
G = .12
s = start(eye=2.2, world=rgb('#BFD3E6'), strength=.55, fstop=.07, tall=4.6, exposure=.1)
stone = mat('#AE9878', .85, bump=.35, grain=9, mottle=.5, coat=.05); iron = mat('#2E2A33', .4, .6, coat=.3, bump=.1)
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

# setts, each a little worn, laid in rows across the street
g = np.random.default_rng(4); jig = g.uniform(0, 1, (400, 3))
def setts(u, v):
    x, y = (u - .5) * 11, -3.2 + v * 4.7; r = math.floor(y / .11); q = (x + (r % 2) * .08 + jig[r % 400, 0] * .05) / .16; c = math.floor(q); a, b = abs(q - c - .5) * 2, abs(y / .11 - r - .5) * 2
    return (x, y, G - .016 * max(a ** 7, b ** 6) + .005 * (jig[(r * 31 + c * 7) % 400, 1] - .5))
sheet(setts, 1500, 280, stone)
# the kerb, and the pavement the shops stand on, in big worn flags
flag = mat('#C6B596', .8, bump=.3, grain=7, mottle=.45, coat=.08)
def flags(u, v):
    x, y = (u - .5) * 14, 1.58 + v * 6.4; r = math.floor(y / .62); q = (x + (r % 2) * .45 + jig[r % 400, 0] * .2) / .9; c = math.floor(q); a, b = abs(q - c - .5) * 2, abs(y / .62 - r - .5) * 2
    return (x, y, G + .035 - .014 * max(a ** 30, b ** 22) + .004 * (jig[(r * 13 + c * 7) % 400, 1] - .5))
box((16, .10, .07), mat('#B9AA8E', .75, bump=.3, grain=12, mottle=.3), at=(0, 1.54, G + .005), bevel=.015); sheet(flags, 1100, 420, flag); sheet(lambda u, v: ((u - .5) * 60, 7.9 + v * 23, G + .03), 2, 2, flag)
# the town, out of focus
r = random.Random(12); glassm = mat('#4a5a6c', .1, coat=1); panes = [mat('#4a5a6c', .1, coat=1, glow='#FFC777', power=0) for _ in range(5)]; roofs = [mat(c, .8, bump=.5, grain=9) for c in ('#A4513B', '#7E4A40', '#5C5660')]; walls = [mat(c, .85, bump=.25, grain=6, mottle=.25) for c in ('#E2B79B', '#D9C6A5', '#C98F7B', '#B9C4BE', '#E8D3B2', '#A9B4C4')]
def house(x, y, w, h, k):
    box((w, 1.6, h), walls[k % 6], at=(x, y + .8, G + h / 2), bevel=.03); trim = mat('#F1E8D8', .7)
    if k % 3: mesh([(x - w / 2 - .06, y - .08, G + h), (x + w / 2 + .06, y - .08, G + h), (x + w / 2 + .06, y + 1.7, G + h), (x - w / 2 - .06, y + 1.7, G + h), (x - w / 2 * .7, y + .8, G + h + .7), (x + w / 2 * .7, y + .8, G + h + .7)], [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5)], roofs[k % 3], smooth=False)
    else: box((w + .12, 1.7, .12), trim, at=(x, y + .8, G + h + .05), bevel=.03)
    n = max(2, int(w / .55))
    for zz in np.arange(.9, h - .35, .85):
        for i in range(n): X = x - w / 2 + (i + .5) * w / n; box((.30, .06, .46), trim, at=(X, y - .01, G + zz), bevel=.01); box((.23, .06, .38), panes[r.randrange(5)] if r.random() < .52 else glassm, at=(X, y - .03, G + zz), bevel=.005)
x = -8.5; k = 0
while x < 8.5: w = r.uniform(1.3, 2.1); house(x + w / 2, 6.7 + r.uniform(0, .5), w, r.uniform(2.5, 3.8), k); x += w + r.uniform(0, .10); k += 1
x = -12
while x < 12: w = r.uniform(1.6, 2.6); house(x + w / 2, 12, w, r.uniform(3.6, 5.3), k); x += w + .1; k += 1
leafm = mat('#6E9450', .7, soft=.3, mottle=.6, grain=8)
for X in (-3.3, -1.2, 1.9, 3.7): rod(.05, .8, mat('#5a4432', .9, bump=.6), at=(X, 6.0, G + .4), r2=.035); fluff(.46, leafm, None, (X, 6.0, G + 1.15), (1, 1, 1.1), 2600, .30, int(X * 9) + 50, thick=.05)
globes = []
for X in (-2.5, .5, 3.0): rod(.018, 1.7, iron, at=(X, 5.7, G + .85)); m = mat('#F6EEDC', .3, coat=.6, glow='#FFD08A', power=0); ball(.075, m, at=(X, 5.7, G + 1.74)); globes.append(knob(m))

# Everyone is small enough to stand clear of the shops in front: only 50 pixels
# of street show below those.
girl = Person(.315, skin='#C68B62', hair='#2A1A14', shirt='#F2B63A', pants='#F2E6D8', shoes='#B8322A', skirt='#F2B63A', locks=True, short=True, seed=3, big=1.28)
boy = Person(.300, skin='#F0C6A0', hair='#8A4A22', shirt='#3C7FC4', pants='#4A4658', shoes='#E8E2D8', short=True, seed=4, big=1.30)
mum = Person(.420, skin='#E3B18A', hair='#4A2418', shirt='#2F8F7A', pants='#2E3350', shoes='#6A3A24', skirt='#C4452E', locks=True, seed=6, big=1.10)
gent = Person(.400, skin='#8A5636', hair='#EDE7DC', shirt='#6A5A88', pants='#3A3440', shoes='#2A1E1A', hat='#4A4450', seed=7, big=1.10)
dog = Dog(.46); van = Van(.74, paint='#D9542F')
stripes_ = paint.stripes((246, 240, 228), (214, 48, 40), 8, 800, 200); R = .052
toy = empty(); sheet(lambda u, v: (R * math.sin(v * math.pi) * math.cos(u * TAU), R * math.sin(v * math.pi) * math.sin(u * TAU), -R * math.cos(v * math.pi)), 40, 22, mat('#ffffff', .35, image=stripes_, coat=.5), toy)
bag = empty(); sheet(lambda u, v: ((.034 + .004 * v) * (1 if u % .5 < .25 else 1) * math.cos(u * TAU), (.052 + .006 * v) * math.sin(u * TAU), -.12 + .10 * v), 24, 6, mat('#F0E4CC', .8, bump=.1, soft=.2), bag); wire([(0, -.03, -.02), (0, -.02, .012), (0, .02, .012), (0, .03, -.02)], .004, mat('#8A5A30', .7), bag)
parcel = box((.11, .13, .09), mat('#C09A66', .85, bump=.2, grain=20), bevel=.006); box((.112, .022, .092), mat('#E6D3A6', .5), parcel, bevel=.003)
# the day's light, the evening's, the night's
sun = lamp('AREA', (5.5, -5.0, 5.2), (0, 0, .2), 1150, (1, .84, .64), .8); fill = lamp('AREA', (-5, -4, 3.5), (0, 0, .3), 130, (.70, .83, 1), 2.4); roofs_ = lamp('AREA', (4, 1, 10), (0, 9, 1.5), 1900, (1, .86, .68), 2)
low = lamp('AREA', (7.5, -2.5, 1.9), (0, 1, .4), 0, (1, .54, .30), 1.0); lowr = lamp('AREA', (7, 0, 5), (0, 9, 2.4), 0, (1, .42, .24), 2)
moon = lamp('AREA', (-4.5, -4.5, 6.5), (0, 0, .2), 0, (.42, .56, 1), 1.0); moonr = lamp('AREA', (-4, 1, 10), (0, 9, 2), 0, (.34, .44, .95), 2)
pools = [lamp('SPOT', (X, .05, 3.2), (X, .25, 0), 0, (1, .70, .36), .12, 52, .9) for X in (-2.35, 0, 2.35)]
shine = lamp('AREA', (0, 3.4, .95), (0, .6, 0), 0, (1, .74, .44), 1); shine.data.shape = 'RECTANGLE'; shine.data.size = 7; shine.data.size_y = .25; shine.visible_camera = False      # what falls out of the shops' own windows
beam = lamp('SPOT', (0, 0, .3), (1, 0, 0), 0, (1, .88, .66), .03, 84, .8)
air = next(n for n in bpy.context.scene.world.node_tree.nodes if n.type == 'BACKGROUND').inputs
def light(t):
    d, g_, n = daylight(t), glow(t), moonlight(t)
    sun.data.energy, fill.data.energy, roofs_.data.energy = 900 * d ** 1.4, 130 * d, 1900 * d ** 1.4; low.data.energy, lowr.data.energy = 420 * g_, 700 * g_; moon.data.energy, moonr.data.energy = 300 * n, 300 * n
    air[1].default_value = .55 * d + .20 * g_ + .24 * n; k = d + g_ + n + 1e-6; air[0].default_value = (*[(a * d + b * g_ + c * n) / k for a, b, c in zip(rgb('#BFD3E6'), rgb('#C98A9A'), rgb('#3A4AA0'))], 1)
    for i, p_ in enumerate(pools): p_.data.energy = 270 * lamps_(t, i * .45)
    for i, m in enumerate(globes): m.default_value = 26 * lamps_(t, .2 + i * .4)
    for i, m in enumerate(panes): knob(m).default_value = (2.6 + .5 * i) * lamps_(t, -.7 + i * .55, i * .5)
    shine.data.energy = 36 * lamps_(t, 0)
# The windows and globes only glow: as lamps, hundreds of them, they would take all night to draw.
for m in bpy.data.materials: m.cycles.emission_sampling = 'NONE'
GX, BX, STOP, LANE = -1.42, -.62, 1.02, .24
def day(t):
    """1.1 the kick; 1.8 missed; 3.6 it stops; 4.6 so does the van; 5.2 the dog; 7.6 home; 8.8 the van goes; 13.5"""
    # the ball: over the boy, bouncing, out into the road, and home in a mouth
    q = t - 1.12
    if q < 0: B = Vector((GX + .13, -.12, G + R)); roll = 0
    else:
        k = clamp(q / 2.6); e = 1 - (1 - k) ** 2.0; bx = lerp(GX + .13, STOP, e); air = 0
        for a, b, hi in ((0, .95, .30), (.95, 1.55, .13), (1.55, 1.95, .05)): air += hi * hop(q, a, b)
        B = Vector((bx, lerp(-.12, LANE - .10, ease(q, .5, 2.4)), G + R + air)); roll = (bx - GX) / R
    # brother and sister
    kick = pulse(t, .75, 1.3, .16) ; miss = pulse(t, 1.35, 2.1, .2); chase = ease(t, 2.0, 3.2); fear = pulse(t, 3.7, 5.6, .3); yes = (6.05, 6.45, 8.25, 8.65, 9.05, 12.2, 12.6); glad = sum(hop(t, a, a + .36) for a in yes); hug = pulse(t, 7.95, 8.9, .25); bye = pulse(t, 9.6, 11.6, .3); fin = ease(t, 12.0, 12.4)
    gx = lerp(GX, GX + .28, chase); bxx = lerp(BX, BX + .36, chase); bxx = lerp(bxx, -.42, ease(t, 7.0, 7.6)) ; wave = 18 * math.sin(t * 13)
    girl.pose(gx + .02 * kick, -.16, G, turn=track([(0, -8), (3.2, -8), (7.8, -14), (9.4, -20), (9.8, 40), (11.4, 100), (12.0, -40), (14, -40)], t), gone=gx + 3, stride=24 * pulse(t, 2.0, 3.25, .25), hop=glad * .05 + .03 * hop(t, .4, .7), lean=-8 * kick + 10 * pulse(t, .2, .8), look=0, nod=-4,
              armR=(lerp(10, 128, max(fear, clamp(glad * 1.5) , .92 * fin)) - 40 * kick + wave * bye * .0, 14 + 6 * fear), armL=(lerp(12, 128, max(fear, clamp(glad * 1.5), bye, .92 * fin)) + 46 * kick + wave * bye, 16 + 6 * fear), bendR=lerp(20, 105, fear), bendL=lerp(20, 105, fear), blink=1 if (t % 2.9) < .1 else 0)
    if kick: girl.legs[0][0].rotation_euler.y -= math.radians(track([(.75, 0), (.98, -42), (1.12, 48), (1.3, 0)], t)); girl.legs[0][1].rotation_euler.y += math.radians(track([(.75, 0), (.98, 60), (1.12, 0), (1.3, 0)], t))
    boy.pose(bxx, -.10, G, turn=track([(0, 188), (1.6, 188), (2.0, 340), (6.8, 345), (7.6, 200), (9.3, 200), (9.7, 130), (11.4, 170), (12.0, 220), (14, 220)], t), gone=bxx + 3, stride=27 * pulse(t, 2.05, 3.25, .25), crouch=26 * pulse(t, .7, 1.42, .2) + 48 * hug, hop=.10 * hop(t, 1.42, 1.86) + glad * .055 * (1 - hug), lean=14 * pulse(t, .3, 1.4) + 30 * hug, look=0, nod=-14 * miss + 4 * hug,
             armR=(lerp(34, 165, max(miss, clamp(glad * 1.4) * (1 - hug), .75 * fin)) * (1 - hug) + 66 * hug if not fear else lerp(20, 132, fear), 12), armL=(lerp(34, 165, max(miss, clamp(glad * 1.4) * (1 - hug), bye, .75 * fin)) * (1 - hug) + 66 * hug + wave * bye if not fear else lerp(20, 132, fear), 12), bendR=lerp(18, 105, fear), bendL=lerp(18, 105, fear), blink=1 if (t % 3.3) < .1 else 0)
    # the van, coming home the other way
    k = clamp((t - 2.7) / 2.0); inn = 1 - (1 - k) ** 2.1; go = max(0, t - 8.95); vx = lerp(4.5, STOP + .52, inn) - .42 * go ** 2.05; brake = math.exp(-max(0, t - 4.68) * 4) * math.cos(max(0, t - 4.68) * 11) * (t > 4.68) + pulse(t, 3.4, 4.7, .3) * (t <= 4.68)
    van.pose(vx, LANE + .16, G, turn=180, gone=4.5 - vx, dip=3.6 * brake - 2.5 * pulse(t, 8.95, 10.2, .3), bob=.003 * math.sin(t * 38) * (t < 11.5)); knob(van.lit).default_value = .6 + 9 * (pulse(t, 4.75, 4.98, .05) + pulse(t, 5.08, 5.3, .05) + pulse(t, 8.4, 8.58, .05) + pulse(t, 8.68, 8.86, .05))
    # the dog, who has been sitting this out
    d1, d2 = ease(t, 5.15, 6.25), ease(t, 6.55, 7.65); home = GX + .62; dx = lerp(lerp(-1.86, STOP - .20, d1), home, d2); dy = lerp(lerp(.10, LANE - .10, d1), -.20, d2); sit = 1 - ease(t, 4.9, 5.2) + ease(t, 7.9, 8.2); run = pulse(t, 5.15, 6.25, .2) + pulse(t, 6.55, 7.65, .2); grab = pulse(t, 6.2, 6.6, .18); drop_ = pulse(t, 7.65, 8.0, .15)
    dog.pose(dx, dy, G, turn=track([(0, -10), (5.0, -10), (5.3, 14), (6.2, 14), (6.6, 196), (7.5, 196), (7.95, 196), (8.3, 340), (14, 325)], t), run=(d1 * 2.72 + d2 * 2.0) / .50, stride=34 * run, hop=.035 * abs(math.sin((d1 * 2.72 + d2 * 2.0) / .5 * math.pi)) * run + .05 * hop(t, 12.2, 12.6) * 0, lean=16 * grab + 10 * drop_, nod=30 * grab + 26 * drop_ - 8 * ease(t, 3.8, 4.2) * (t < 5) - 6 * ease(t, 8.6, 9), look=22 * math.sin(t * .9) * (t < 3.6), tilt=16 * pulse(t, 2.6, 4.6, .3) + 10 * pulse(t, 9.4, 11.0), wag=32 * math.sin(t * 22) * (.25 + .75 * ease(t, 7.5, 8)), sit=clamp(sit), open=20 * ease(t, 8.2, 8.5) + 26 * pulse(t, 6.15, 6.4, .1), ears=10 * pulse(t, 3.6, 5.2), blink=1 if (t % 2.4) < .1 else 0)
    bpy.context.view_layer.update(); m = dog.head.matrix_world @ Vector((.185, 0, -.04)); rest_ = Vector((home - .02, -.28, G + R))
    if t > 6.38: B = B.lerp(m, ease(t, 6.38, 6.48))
    if t > 7.82: B = m.lerp(rest_, ease(t, 7.82, 8.2)); B.z = lerp(m.z, G + R, out(t, 7.82, 8.05)) + .05 * hop(t, 8.05, 8.3)
    toy.location = B; toy.rotation_euler = (.4, roll if t < 6.4 else (STOP - GX) / R, .3)
    # out shopping: she sees it all; he is on the far side, and sees nothing
    mx = lerp(3.5, 1.46, 1 - (1 - clamp(t / 3.4)) ** 1.5); gasp = pulse(t, 3.9, 5.5, .25); clap = pulse(t, 6.2, 8.4, .3)
    mum.pose(mx, -.12, G, turn=track([(0, 188), (3.4, 188), (3.9, 150), (5.6, 150), (6.2, 200), (14, 206)], t), gone=3.5 - mx, stride=26 * (1 - ease(t, 2.3, 3.4)), full=26, lean=-7 * gasp, nod=-4 * gasp, armR=(20 + 100 * gasp + 40 * clap + 120 * pulse(t, 10.2, 11.4, .3), lerp(6, -6 + 14 * math.sin(t * 20), clap) if clap else 6), armL=(4 + 6 * math.sin(t * 2), 8), bendR=20 + 80 * gasp + 40 * clap + 10 * math.sin(t * 14) * pulse(t, 10.2, 11.4), bendL=8, tilt=5 * ease(t, 9, 9.6), blink=1 if (t % 3.7) < .1 else 0)
    gx2 = -3.4 + .54 * t; gent.pose(gx2, .12, G, turn=0, gone=gx2 + 4, stride=25, full=25, armR=(58, -4), armL=(58, -4), bendR=36, bendL=36)
    bpy.context.view_layer.update(); bag.location = mum.handL.matrix_world.translation + Vector((0, 0, -.02)); bag.rotation_euler = (0, .10 * math.sin(t * 5) * (t < 4), math.radians(200))
    parcel.location = (gent.handR.matrix_world.translation + gent.handL.matrix_world.translation) / 2 + Vector((.01, 0, .045))
def later(t):
    """14.4 they are called; 17-22 home; 23-28 the van; 19-33 the late one; 34.4 the dog; 36.6 the ball; 40 is 0"""
    calm = ease(t, 13.5, 14.3); out_ = t < 30; wave = 18 * math.sin(t * 13)
    # their mother calls, and comes by for them
    if out_: mx = 1.46 - .74 * max(0, t - 14.9) + .37 * min(1, max(0, t - 14.9)) ** 1; call = pulse(t, 13.7, 15.0, .25); go = ease(t, 14.7, 15.3)
    else: mx = 3.5 + .9 * (DAY - t); call = 0; go = 1
    mum.pose(mx, -.12, G, turn=lerp(206, 184, go) if out_ else 188, gone=3.5 - mx, stride=26 * go, full=26, armR=(20 + 128 * call, 6), armL=(4 + 6 * math.sin(t * 2) * (1 - go), 8), bendR=20 + (22 + 14 * math.sin(t * 13)) * call, bendL=8, tilt=5 * (1 - go), blink=1 if (t % 3.7) < .1 else 0)
    # the two of them: one look back, and off ahead of her; and at a run in the morning
    a = max(0, t - 17.1); b = max(0, t - 16.7)
    if out_: gx = GX + .28 - .72 * max(0, a - .35 + .35 * math.exp(-a * 3)); bx = -.42 - .82 * max(0, b - .35 + .35 * math.exp(-b * 3)); gs, bs = 25 * ease(t, 17.1, 17.6), 26 * ease(t, 16.7, 17.2)
    else: gx = lerp(-4.4, GX, 1 - (1 - clamp((t - 34.9) / 3.0)) ** 1.6); bx = lerp(-4.6, BX, 1 - (1 - clamp((t - 35.1) / 3.2)) ** 1.6); gs, bs = 30 * (1 - ease(t, 37.0, 37.8)), 32 * (1 - ease(t, 37.4, 38.2))
    aw = lerp(118, 12, calm); hey = pulse(t, 38.2, 39.4, .25)
    girl.pose(gx, -.16, G, turn=track([(13.5, -40), (14.1, -30), (16.6, -30), (17.2, -176), (30, -176), (30.1, -6), (40, -8)], t), gone=gx + 3, stride=gs, nod=-4, hop=.045 * hop(t, 38.4, 38.8), armR=(aw - 2, 14), armL=(aw + 90 * pulse(t, 15.0, 16.4, .3) + wave * pulse(t, 15.0, 16.4, .3) + 110 * hey, 16), bendR=20, bendL=20, blink=1 if (t % 2.9) < .1 else 0)
    boy.pose(bx, -.10, G, turn=track([(13.5, 220), (14.1, 330), (16.2, 330), (16.8, 184), (30, 184), (30.1, -4), (37.6, 0), (38.3, 188), (40, 188)], t), gone=bx + 3, stride=bs, hop=.045 * hop(t, 38.6, 39.0), armR=(lerp(lerp(124, 14, calm), 34, ease(t, 38, 38.8)) + 100 * hey * 0, 12), armL=(lerp(lerp(124, 14, calm), 34, ease(t, 38, 38.8)), 12), bendR=18, bendL=18, blink=1 if (t % 3.3) < .1 else 0)
    # the dog minds the ball: it goes home last, and comes out first
    home = GX + .62; c = max(0, t - 18.3)
    if out_: dx = home - .80 * max(0, c - .3 + .3 * math.exp(-c * 3)); dy = -.20; sit = 1 - ease(t, 17.4, 17.8); run = ease(t, 18.2, 18.7); grab = pulse(t, 17.75, 18.3, .2); held = t > 18.02; turn = track([(13.5, 325), (17.6, 325), (18.0, 300), (18.7, 182), (40, 182)], t)
    else:
        u, w = 1 - (1 - clamp((t - 34.2) / 1.9)) ** 1.5, ease(t, 36.8, 37.9); dx = lerp(lerp(-4.3, GX - .06, u), -1.86, w); dy = lerp(-.12, .10, w); sit = ease(t, 38.0, 38.5); run = 1 - ease(t, 35.6, 36.2) + pulse(t, 36.8, 37.9, .2); grab = pulse(t, 36.2, 36.8, .2); held = t < 36.52; turn = track([(30, -4), (36.7, -4), (37.0, -168), (37.7, -168), (38.2, -10), (40, -10)], t)
    dog.pose(dx, dy, G, turn=turn, run=dx / .5 * (-1 if out_ else 1), stride=30 * run, hop=.030 * abs(math.sin(dx / .5 * math.pi)) * run, lean=14 * grab, nod=30 * grab - 14 * (1 - calm), look=22 * math.sin(t * .9) * pulse(t, 38.4, 40, .3) * 0, wag=32 * math.sin(t * 22) * (1 if t < 39 else lerp(1, .25, t - 39)), sit=clamp(sit), open=20 * (1 - calm) + 24 * pulse(t, 17.8, 18.05, .1), ears=0, tilt=0, blink=1 if (t % 2.4) < .1 else 0)
    bpy.context.view_layer.update(); m = dog.head.matrix_world @ Vector((.185, 0, -.04)); lies = Vector((home - .02, -.28, G + R)) if out_ else Vector((GX + .13, -.12, G + R))
    k = ease(t, 17.95, 18.1) if out_ else 1 - ease(t, 36.5, 36.68); toy.location = lies.lerp(m, k); toy.rotation_euler = (.4, lerp((STOP - GX) / R, 0, ease(t, 24, 25)), .3)
    # the van, on its last round, and the one who took the parcel, coming home without it
    vx = -4.9 + 1.95 * (t - 22.6) if t > 22.6 else -4.9; van.pose(min(vx, 5.2), LANE + .16, G, turn=0, gone=vx, dip=0, bob=.003 * math.sin(t * 38)); knob(van.lit).default_value = 14 * (22 < t < 30)
    beam.location = (vx + .40, LANE + .10, G + .20); beam.rotation_euler = (Vector((1, -.05, -.46))).to_track_quat('-Z', 'Y').to_euler(); beam.data.energy = 100 * (22 < t < 28.5)
    if t < 36: x2 = 3.9 - .55 * (t - 19.4); gent.pose(x2, .12, G, turn=180, gone=-x2, stride=25, full=25, armR=None, armL=None)
    else: x2 = -3.4 - .54 * (DAY - t); gent.pose(x2, .12, G, turn=0, gone=x2 + 4, stride=25, full=25, armR=(58, -4), armL=(58, -4), bendR=36, bendL=36)
    bpy.context.view_layer.update(); bag.location = mum.handL.matrix_world.translation + Vector((0, 0, -.02)); bag.rotation_euler = (0, .10 * math.sin(t * 5) * go, math.radians(200))
    parcel.location = (gent.handR.matrix_world.translation + gent.handL.matrix_world.translation) / 2 + Vector((.01, 0, .045)) if t > 36 else (0, 0, -3)
def pose(t):
    light(t); beam.data.energy = 0
    if t <= 13.5: day(t)
    else: later(t)
def reach(t):
    """Only what can be seen, and as far as the van's lights go."""
    seen = [x for x in (a.root.matrix_world.translation.x for a in (girl, boy, mum, gent, dog, van)) if -3.9 < x < 3.9]
    return (min(seen) - .5, max(seen) + (2.4 if 22 < t < 28.5 else .6)) if seen else (-.3, .3)
film('street', pose, DAY, [girl, boy, mum, gent, dog, van], [toy, bag, parcel, beam], [sun.data, fill.data, roofs_.data, low.data, lowr.data, moon.data, moonr.data, shine.data, beam.data, *(p_.data for p_ in pools), *globes, *(knob(m) for m in panes), air[0], air[1]], strip=.64, reach=reach, still=0, clear=True, only=True)
