"""
The sky over the night film: the stars that take part, drawn over the rendered
one, because they are only light. Five of a constellation come out one by one;
the sixth is not there. A falling star crosses, is lost to sight behind the
cards (it is down on the hill then: night.py), and comes back up to be it.
"""
import math
import numpy as np
from PIL import Image
clamp = lambda v, a=0., b=1.: max(a, min(b, v))
def ease(t, a, b): k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k)
P = [(392, 64), (424, 47), (452, 77), (480, 55), (508, 87), (532, 52)]          # in a picture 688 by 500
OUT = [.7, 1.4, 2.1, 2.8, 3.5, 10.05]
rng = np.random.default_rng(12); TWINKLE = [(*rng.uniform((10, 34), (678, 170)), rng.uniform(.25, .6), rng.uniform(0, 6.28), rng.uniform(1.4, 3.4)) for _ in range(34)]
END = 13.0
def draw(im, t):
    W, H = im.size; q = W / 688; a = np.asarray(im, 'f4').copy(); calm = 1 - ease(t, END - 1.2, END - .1)
    def blot(x, y, r, col):
        x, y, r = x * q, y * q, r * q; R = int(r * 3.2) + 2; x0, x1, y0, y1 = max(0, int(x) - R), min(W, int(x) + R + 1), max(0, int(y) - R), min(H, int(y) + R + 1)
        if x0 >= x1 or y0 >= y1: return
        yy, xx = np.mgrid[y0:y1, x0:x1]; g = np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * (r * .62) ** 2)); a[y0:y1, x0:x1] += g[..., None] * np.array(col, 'f4')
    def rays(x, y, L, k):
        for dx, dy in ((1, 0), (0, 1)):
            for e in np.linspace(-1, 1, int(L * q * 1.4)): blot(x + dx * e * L, y + dy * e * L, .55, np.array((235, 222, 255)) * k * (1 - abs(e)) ** 1.6)
    def line(p, r, k, v):
        n = int(math.dist(p, r) * q / 1.1)
        for i in range(int(n * k)): e = i / n; blot(p[0] + (r[0] - p[0]) * e, p[1] + (r[1] - p[1]) * e, .62, np.array((150, 138, 205)) * v)
    for x, y, b, ph, w in TWINKLE: blot(x, y, 1.05, np.array((225, 228, 255)) * b * (1 + .7 * math.sin(t * w + ph) * calm))
    whole = ease(t, 10.05, 10.5); flash = math.exp(-max(0, t - 10.05) * 2.2) * (t > 10.05); breath = 1 + .10 * math.sin(t * 3) * whole * calm
    for i in range(5):
        s_ = OUT[i + 1] if i < 4 else 10.15; k = ease(t, s_ - .55 if i < 4 else s_, s_ if i < 4 else s_ + .45)
        if k > 0: line(P[i], P[i + 1], k, (.42 + .30 * whole + .8 * flash) * breath)
    for i, (x, y) in enumerate(P):
        k = ease(t, OUT[i], OUT[i] + .22); pop = math.exp(-max(0, t - OUT[i] - .1) * 4) * (t > OUT[i])
        if i == 5 and t < 10.05: blot(x, y, 2.2, np.array((90, 84, 130)) * (.5 + .5 * math.sin(t * 5)) * ease(t, 4.0, 4.5) * (t < 9.9)); continue
        if k <= 0: continue
        big = 1.5 if i == 5 else 1; gold = np.array((255, 226, 160)) if i == 5 else np.array((238, 234, 255))
        blot(x, y, 1.9 * big, gold * k * (1.1 + pop)); blot(x, y, (6 + 5 * pop + 2.5 * whole) * big, gold * .34 * k * breath * (1 + pop)); rays(x, y, (7 + 9 * pop) * big * (1 + .2 * whole), .30 * k * breath)
    def comet(p, r, k, long=74):
        d = math.dist(p, r); ux, uy = (r[0] - p[0]) / d, (r[1] - p[1]) / d; x, y = p[0] + (r[0] - p[0]) * k, p[1] + (r[1] - p[1]) * k; L = min(long, d * k)
        for e in np.linspace(0, 1, 60): blot(x - ux * L * e, y - uy * L * e, 1.7 * (1 - e) + .5, np.array((255, 226, 165)) * .55 * (1 - e) ** 1.4)
        blot(x, y, 2.6, (255, 248, 225)); blot(x, y, 9, np.array((255, 214, 140)) * .55)
    if 5.0 < t < 6.0: comet((150, 26), (640, 196), (t - 5.0) / 1.0)
    if 9.35 < t < 10.05: k = (t - 9.35) / .70; comet((470, 215), P[5], 1 - (1 - k) ** 1.7, 60 * (1 - k) + 6)
    return Image.fromarray(np.clip(a, 0, 255).astype('u1'))
