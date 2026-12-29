"""Pictures the sets are papered with: an old map, wood, velvet's folds, a sky. Drawn with numpy and PIL, seeded."""
import math, os, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOM = tempfile.mkdtemp()
def save(im, name): p = os.path.join(ROOM, name + '.png'); im.save(p); return p

def cloud(w, h, step, seed, octaves=5):
    g = np.random.default_rng(seed); out = np.zeros((h, w)); amp = 1; total = 0
    for _ in range(octaves):
        gw, gh = max(2, int(w / step) + 2), max(2, int(h / step) + 2)
        im = Image.fromarray((g.random((gh, gw)) * 255).astype('u1')).resize((w, h), Image.BICUBIC)
        out += np.asarray(im, float) / 255 * amp; total += amp; amp *= .55; step = max(1.5, step / 2.1)
    return out / total

def mixed(a, b, k): return np.array(a, float) * (1 - k[..., None]) + np.array(b, float) * k[..., None]

def map_paper(w=4096, h=3600, per=340, drawings=None):
    """An old chart on parchment. drawings(d, X, Y) inks it, given canvas makers from set units to pixels."""
    n, m, f = cloud(w, h, 700, 1), cloud(w, h, 160, 2), cloud(w, h, 9, 3, 3)
    c = mixed((232, 211, 166), (196, 160, 104), np.clip((n - .46) * 3.2, 0, 1))
    c = c * (0.90 + .20 * m[..., None]) * (.94 + .12 * f[..., None])
    stain = np.clip((cloud(w, h, 420, 9, 2) - .62) * 9, 0, 1) * .16; c *= 1 - stain[..., None]
    ink = Image.new('L', (w, h), 0); d = ImageDraw.Draw(ink); drawings(d, per, w, h); solid = np.asarray(ink) == 254
    ink = ink.filter(ImageFilter.GaussianBlur(1.4)); k = np.asarray(ink, float) / 255 * (.62 + .5 * m)
    k = np.clip(k, 0, 1); c = mixed(c, (74, 42, 20), k)
    # What was inked at 254 is the X, and that is in red.
    c[solid] = c[solid] * .12 + np.array((170, 28, 20)) * .88 * (.75 + .4 * m[solid][:, None])
    return save(Image.fromarray(np.clip(c, 0, 255).astype('u1')), 'map')

def wood(w=2048, h=1024, planks=9, base=(120, 78, 46), dark=(62, 36, 20), seed=4, gap=6):
    """Boards running along the width."""
    g = np.random.default_rng(seed); im = np.zeros((h, w, 3)); ph = h // planks
    for k in range(planks + 1):
        grain = np.asarray(Image.fromarray((g.random((ph, w // 90 + 2)) * 255).astype('u1')).resize((w, ph), Image.BICUBIC), float) / 255
        wave = np.sin((np.linspace(0, 9, ph)[:, None] + cloud(w, ph, 300, seed * 31 + k, 2) * 7) * 5) * .5 + .5
        v = np.clip(grain * .55 + wave * .35 + g.random((ph, w)) * .12, 0, 1); b = mixed(base, dark, v * .8) * g.uniform(.78, 1.12)
        b[:gap] *= .18; b[gap:gap + 4] *= .6
        cut = int(g.uniform(.1, .9) * w); b[:, cut:cut + 5] *= .25
        y = k * ph; im[y:y + ph] = b[:max(0, h - y)]
    return save(Image.fromarray(np.clip(im, 0, 255).astype('u1')), f'wood{seed}')

def words(text, size=150, ink=(255, 255, 255), paper=(0, 0, 0), font='DejaVuSerif-BoldItalic.ttf', pad=40):
    for p in ('/usr/share/fonts/truetype/dejavu/', ''):
        try: f = ImageFont.truetype(p + font, size); break
        except OSError: f = None
    if f is None: f = ImageFont.load_default(size)
    a, b, c, d = f.getbbox(text); im = Image.new('RGB', (c - a + pad * 2, d - b + pad * 2), paper)
    ImageDraw.Draw(im).text((pad - a, pad - b), text, font=f, fill=ink); return im

def sky(w=3440, h=2300, seed=5):
    """Dusk to deep night, the milky way leaning across it, and a chick in the stars for whoever finds it."""
    g = np.random.default_rng(seed); v = np.linspace(0, 1, h)[:, None] * np.ones((1, w)); x = np.linspace(0, 1, w)[None] * np.ones((h, 1))
    c = mixed((9, 12, 38), (38, 26, 84), np.clip(v * 1.25, 0, 1)); c = mixed(c, (112, 60, 116), np.clip((v - .60) * 2.4, 0, 1) ** 1.6)
    d = (x - .56) * .83 + (v - .28) * .55; band = np.exp(-(d / .13) ** 2); n = cloud(w, h, 520, 11, 6); lane = np.clip((cloud(w, h, 300, 12, 6) - .5) * 5, 0, 1)
    glow = band * np.clip(n * 1.7 - .35, 0, 1.2) * (1 - .75 * lane * np.exp(-(d / .06) ** 2)) * np.clip(1.25 - v * 1.6, 0, 1)
    c = c + glow[..., None] * np.array((92, 84, 132)); im = c
    count = 5200; p = g.random((count, 2)); p = p[g.random(count) < .35 + .65 * np.exp(-(((p[:, 0] - .56) * .83 + (p[:, 1] - .28) * .55) / .16) ** 2)]
    lay = np.zeros((h, w, 3))
    for a, b in p:
        q = g.pareto(2.3) * 46 + 26; X, Y = int(a * (w - 8)) + 3, int(b * (h - 8)) + 3; t = g.choice([0, 1, 2]); col = np.array([(1, .95, .86), (.86, .92, 1), (1, 1, 1)][t]) * min(q, 330)
        lay[Y, X] += col; lay[Y, X + 1] += col * .5; lay[Y + 1, X] += col * .5; lay[Y, X - 1] += col * .3; lay[Y - 1, X] += col * .3
    im = np.clip(im + lay * np.clip(1.5 - v, .5, 1)[..., None], 0, 255); out = Image.fromarray(im.astype('u1')); dr = ImageDraw.Draw(out, 'RGBA')
    # the chick: round body, head, beak, tail; its eye is the star of this story
    P = [(0, 0), (.06, -.02), (.085, .02), (.055, .05), (.075, .11), (.03, .165), (-.05, .165), (-.105, .10), (-.15, .06), (-.085, .06), (-.02, .045), (0, 0)]
    at = lambda q: (w * .690 + q[0] * w * .70, h * .135 + q[1] * w * .52)
    for a, b in zip(P, P[1:]): dr.line([at(a), at(b)], fill=(214, 206, 255, 96), width=3)
    halo = Image.new('RGB', (w, h)); hd = ImageDraw.Draw(halo)
    for k, q in enumerate(P[:-1] + [(.040, .018)]):
        X, Y = at(q); r = 5 if k < 11 else 10; hd.ellipse([X - r * 3, Y - r * 3, X + r * 3, Y + r * 3], fill=(120, 116, 170) if k < 11 else (255, 214, 130)); dr.ellipse([X - r, Y - r, X + r, Y + r], fill=(255, 252, 240, 255))
        if k == 11:
            for e in (64, 40): dr.line([X - e, Y, X + e, Y], fill=(255, 236, 190, 150), width=3); dr.line([X, Y - e, X, Y + e], fill=(255, 236, 190, 150), width=3)
    halo = np.asarray(halo.filter(ImageFilter.GaussianBlur(16)), float); return save(Image.fromarray(np.clip(np.asarray(out, float) + halo, 0, 255).astype('u1')), 'sky')

def day(w=3000, h=2100, seed=21):
    """A late afternoon: blue above, honey at the horizon, heaped clouds lit from the right."""
    v = np.linspace(0, 1, h)[:, None] * np.ones((1, w)); c = mixed((104, 166, 214), (232, 224, 204), np.clip(v * 1.7, 0, 1)); c = mixed(c, (255, 212, 156), np.clip((v - .45) * 2, 0, 1))
    n = cloud(w, h // 2 * 2, 620, seed, 7); far = np.roll(n, (26, -40), (0, 1)); lay = .055 * np.sin(v * 23 + 1.2)
    d = np.clip((n + lay - .535) * 6.5, 0, 1) * np.clip(1.3 - v * 1.25, 0, 1); lit = np.clip(.62 + (n - far) * 5.5, 0, 1)
    c = mixed(c, mixed((176, 170, 190), (255, 247, 232), lit), d * .92)
    return save(Image.fromarray(np.clip(c, 0, 255).astype('u1')), 'day')

def stripes(a, b, n=9, w=900, h=200):
    im = Image.new('RGB', (w, h), a); d = ImageDraw.Draw(im)
    for k in range(0, n, 2): d.rectangle((k * w / n, 0, (k + 1) * w / n, h), fill=b)
    return save(im, 'stripes')
