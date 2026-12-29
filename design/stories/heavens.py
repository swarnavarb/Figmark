"""
What o'clock it is on the street, and what is over its roofs: a day that lasts
forty seconds, and comes round to where it began. The clock lights the street
(street.py); the sky is painted here and laid behind it by cut.py: clouds that
drift, the sun over and down, stars, a moon, one that falls, and some gulls.
"""
import math
import numpy as np
DAY = 40.0
def clamp(v, a=0., b=1.): return max(a, min(b, v))
def ease(t, a, b): k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k)
def daylight(t): return 1 - ease(t, 13.2, 17.4) + ease(t, 34.2, 38.2)
def glow(t): return ease(t, 13.0, 15.6) * (1 - ease(t, 16.4, 19.0)) + .8 * ease(t, 32.6, 34.8) * (1 - ease(t, 35.8, 38.4))
def moonlight(t): return ease(t, 15.6, 19.2) * (1 - ease(t, 32.2, 35.2))
def lamps_(t, late=0, early=0):
    """Off by day; one comes on, thinks better of it, and stays."""
    a, b = 16.4 + late, 34.6 - early; return clamp((t - a) / .08) * (1 - .8 * (a + .10 < t < a + .22)) * (1 - ease(t, b, b + .5))
#: The moments the empty street is pictured at; between them it is mixed. Often where the light turns.
HOURS = [0, *np.arange(13.0, 19.61, .55).round(2).tolist(), *np.arange(32.2, 38.81, .55).round(2).tolist(), DAY]
_kept = {}
def _made(w, h):
    from PIL import Image; import paint
    if (w, h) not in _kept:
        d = Image.open(paint.day()).convert('RGB'); n = Image.open(paint.sky()).convert('RGB')
        wide = round(w * 1.35); d = d.resize((wide, round(d.height * wide / d.width)), Image.LANCZOS).crop((0, 30, wide, h + 30)); n = n.resize((w, round(n.height * w / n.width)), Image.LANCZOS).crop((0, 0, w, h))
        _kept[w, h] = np.asarray(d, 'f4'), np.asarray(n, 'f4')
    return _kept[w, h]
_r = np.random.default_rng(9); STARS = [(_r.uniform(4, 684), _r.uniform(4, 150), _r.uniform(.35, 1) ** 2, _r.uniform(0, 6.3), _r.uniform(1.2, 3)) for _ in range(90)]
def sky(t, w, h):
    """The sky at t, w by h, as floats 0-255. Places are given in a band 688 wide and 416 tall, of which a phone shows the lower 394."""
    q = w / 688; d, n = _made(w, h); v = np.linspace(0, 1, h)[:, None, None] * 416 / 200
    x0 = ((t + 8) % DAY) * 1.6 * q; i = int(x0); f = x0 - i; day_ = d[:, i:i + w] * (1 - f) + d[:, i + 1:i + 1 + w] * f          # it starts over in the night, unseen
    a, g, m = daylight(t), glow(t), moonlight(t); k = a + g + m
    grey = day_.mean(2, keepdims=True) / 210; top, mid, foot = (np.array(c, 'f4') for c in ((92, 84, 150), (236, 128, 112), (255, 188, 112)))
    e = np.clip(v, 0, 1); dusk = (np.where(e < .5, top + (mid - top) * e * 2, mid + (foot - mid) * (e * 2 - 1))) * (.62 + .42 * grey)
    im = (day_ * a + dusk * g + (n * .8 + np.array((10, 12, 34))) * m) / k
    def blot(x, y, r, col, hard=False):
        x, y, r = x * q, y * q, r * q; R = int(r * (1.2 if hard else 3.2)) + 2; xa, xb, ya, yb = max(0, int(x) - R), min(w, int(x) + R + 1), max(0, int(y) - R), min(h, int(y) + R + 1)
        if xa >= xb or ya >= yb: return
        yy, xx = np.mgrid[ya:yb, xa:xb]; s = np.hypot(xx - x, yy - y)
        if hard: c = np.clip(r - s + .5, 0, 1)[..., None]; im[ya:yb, xa:xb] = im[ya:yb, xa:xb] * (1 - c * hard) + np.array(col, 'f4') * c * hard
        else: im[ya:yb, xa:xb] += np.exp(-(s / (r * .62)) ** 2 / 2)[..., None] * np.array(col, 'f4')
    # the sun: up on the left in the morning, over, and down on the right
    u = ((t - 33.6) % DAY) / 24.2
    if u < 1:
        x, y = 170 + 350 * u, 176 - 112 * math.sin(u * math.pi) ** .8; warm = clamp(1 - a * .75); core = (255, 254 - 30 * warm, 243 - 100 * warm); s_ = min(1, a + g)
        blot(x, y, 70, np.array((120, 74 - 20 * warm, 40 - 14 * warm)) * s_); blot(x, y, 24, np.array((104, 80, 40)) * s_); blot(x, y, 15, core, s_)
    if m > .02:
        for x, y, b, ph, sp in STARS: blot(x, y, .95, np.array((226, 230, 255)) * b * m * (1 + .55 * math.sin(t * sp + ph)))
        u = (t - 16.5) / 19; x, y = 306 + 236 * u, 150 - 86 * math.sin(clamp(u * 1.05 + .06) * math.pi) ** .7                # and the moon after it
        blot(x, y, 46, np.array((40, 44, 70)) * m); blot(x, y, 11.5, (250, 244, 224), m); [blot(x + p, y + o, r, (222, 214, 196), .55 * m) for p, o, r in ((-3, -2, 3), (4, 3, 2.4), (2, -5, 1.8), (-4, 5, 1.6))]
        c = (t - 28.6) / .95
        if 0 < c < 1.25:
            hx, hy = 470 - 210 * c, 44 + 46 * c
            for e_ in np.linspace(0, 1, 46): blot(hx + 72 * e_ * min(1, c * 3) * .96, hy - 72 * e_ * min(1, c * 3) * .28, 1.5 * (1 - e_) + .4, np.array((255, 236, 196)) * .6 * (1 - e_) ** 1.4 * clamp((1.25 - c) * 5))
    return np.clip(im, 0, 255)
def gulls(im, t):
    """Five, in a loose V, over the roofs in the morning."""
    from PIL import Image, ImageDraw
    if not 3.0 < t < 12.5: return im
    w = im.width; q = w / 688; big = 4; lay = Image.new('L', (w, round(170 * q)), 0)
    for i, (dx, dy, s) in enumerate(((0, 0, 1), (-27, -11, .82), (-29, 15, .85), (-60, -19, .7), (-64, 27, .72))):
        x, y = (60 + (t - 3.0) * 62 + dx) * q, (74 + dy * .8 + 5 * math.sin(t * .8 + i)) * q; beat = math.sin(t * 7.5 + i * 1.7) * (.35 + .65 * (math.sin(t * 1.1 + i) > -.3)); L = 13 * s * q; n = round(L * 2.4)
        g = Image.new('L', (n * big, n * big), 0); d = ImageDraw.Draw(g); c = n * big / 2; b = L * big
        for sgn in (-1, 1): d.polygon([(c, c - b * .05), (c + sgn * b * .42, c - b * (.16 + .30 * beat)), (c + sgn * b * .98, c - b * (.02 + .42 * beat)), (c + sgn * b * .46, c - b * (.02 + .22 * beat)), (c, c + b * .10)], fill=205)
        d.ellipse((c - b * .10, c - b * .08, c + b * .10, c + b * .15), fill=220); g = g.resize((n, n), Image.LANCZOS); lay.paste(255, (round(x - n / 2), round(y - n / 2)), g)
    im.paste(Image.new('RGB', lay.size, (70, 62, 82)), (0, 0), lay); return im
