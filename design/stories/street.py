"""
Shops for you. The street outside them, on an ordinary day. A girl kicks a
ball, her brother misses it, and it rolls out in front of the van, which only
just stops. Nobody dares fetch it. The dog does. The van toots and goes on its
way, and the game has a new player.

`props` makes the lamp post and the flower pot that stand between the shops.
"""
from folk import *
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

# Everyone is small enough to stand clear of the shops in front: only 56 pixels
# of street show below those.
girl = Person(.315, skin='#C68B62', hair='#2A1A14', shirt='#F2B63A', pants='#F2E6D8', shoes='#B8322A', skirt='#F2B63A', locks=True, short=True, seed=3, big=1.28)
boy = Person(.300, skin='#F0C6A0', hair='#8A4A22', shirt='#3C7FC4', pants='#4A4658', shoes='#E8E2D8', short=True, seed=4, big=1.30)
mum = Person(.420, skin='#E3B18A', hair='#4A2418', shirt='#2F8F7A', pants='#2E3350', shoes='#6A3A24', skirt='#C4452E', locks=True, seed=6, big=1.10)
gent = Person(.430, skin='#8A5636', hair='#EDE7DC', shirt='#6A5A88', pants='#3A3440', shoes='#2A1E1A', hat='#4A4450', seed=7, big=1.10)
dog = Dog(.46); van = Van(.86, paint='#D9542F')
stripes_ = paint.stripes((246, 240, 228), (214, 48, 40), 8, 800, 200); R = .052
toy = empty(); sheet(lambda u, v: (R * math.sin(v * math.pi) * math.cos(u * TAU), R * math.sin(v * math.pi) * math.sin(u * TAU), -R * math.cos(v * math.pi)), 40, 22, mat('#ffffff', .35, image=stripes_, coat=.5), toy)
bag = empty(); sheet(lambda u, v: ((.034 + .004 * v) * (1 if u % .5 < .25 else 1) * math.cos(u * TAU), (.052 + .006 * v) * math.sin(u * TAU), -.12 + .10 * v), 24, 6, mat('#F0E4CC', .8, bump=.1, soft=.2), bag); wire([(0, -.03, -.02), (0, -.02, .012), (0, .02, .012), (0, .03, -.02)], .004, mat('#8A5A30', .7), bag)
parcel = box((.11, .13, .09), mat('#C09A66', .85, bump=.2, grain=20), bevel=.006); box((.112, .022, .092), mat('#E6D3A6', .5), parcel, bevel=.003)
lamp('AREA', (5.5, -5.0, 5.2), (0, 0, .2), 1150, (1, .80, .56), .8); lamp('AREA', (-5, -4, 3.5), (0, 0, .3), 130, (.70, .83, 1), 2.4); lamp('AREA', (4, 1, 9), (0, 7, 1), 1500, (1, .82, .60), 2)
GX, BX, STOP, LANE = -1.42, -.62, 1.02, .60
def pose(t):
    """1.1 the kick; 1.8 missed; 3.6 it stops; 4.6 so does the van; 5.2 the dog; 7.6 home; 8.8 the van goes; 14"""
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
    bpy.context.view_layer.update(); m = dog.head.matrix_world @ Vector((.185, 0, -.04)); rest_ = Vector((home - .02, -.40, G + R))
    if t > 6.38: B = B.lerp(m, ease(t, 6.38, 6.48))
    if t > 7.82: B = m.lerp(rest_, ease(t, 7.82, 8.2)); B.z = lerp(m.z, G + R, out(t, 7.82, 8.05)) + .05 * hop(t, 8.05, 8.3)
    toy.location = B; toy.rotation_euler = (.4, roll if t < 6.4 else (STOP - GX) / R, .3)
    # out shopping: she sees it all; he is on the far side, and sees nothing
    mx = lerp(3.5, 1.46, 1 - (1 - clamp(t / 3.4)) ** 1.5); gasp = pulse(t, 3.9, 5.5, .25); clap = pulse(t, 6.2, 8.4, .3)
    mum.pose(mx, -.12, G, turn=track([(0, 188), (3.4, 188), (3.9, 150), (5.6, 150), (6.2, 200), (14, 206)], t), gone=3.5 - mx, stride=26 * (1 - ease(t, 2.3, 3.4)), full=26, lean=-7 * gasp, nod=-4 * gasp, armR=(20 + 100 * gasp + 40 * clap + 120 * pulse(t, 10.2, 11.4, .3), lerp(6, -6 + 14 * math.sin(t * 20), clap) if clap else 6), armL=(4 + 6 * math.sin(t * 2), 8), bendR=20 + 80 * gasp + 40 * clap + 10 * math.sin(t * 14) * pulse(t, 10.2, 11.4), bendL=8, tilt=5 * ease(t, 9, 9.6), blink=1 if (t % 3.7) < .1 else 0)
    gx2 = -3.4 + .54 * t; gent.pose(gx2, 1.75, G, turn=0, gone=gx2 + 4, stride=25, full=25, armR=(58, -4), armL=(58, -4), bendR=36, bendL=36)
    bpy.context.view_layer.update(); bag.location = mum.handL.matrix_world.translation + Vector((0, 0, -.02)); bag.rotation_euler = (0, .10 * math.sin(t * 5) * (t < 4), math.radians(200))
    parcel.location = (gent.handR.matrix_world.translation + gent.handL.matrix_world.translation) / 2 + Vector((.01, 0, .045))
film('street', pose, 13.5, [girl, boy, mum, gent, dog, van], [toy, bag, parcel], strip=.64, pad=(.4, .55))
