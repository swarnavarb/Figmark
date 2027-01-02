"""
Cuts the films together and puts them where the app reads them.

    OUT=/tmp/stories python cut.py ../../app/src/assets/stories quest night ...

The rolled frames are only as wide as whoever moved in them, so each is laid on
the empty set (soft at the sides, where the two renders differ by a hair), and
that on the foot of the picture, `still`, so that a film is never so low that a
phone's video chip will not take it. Each goes round without a stop: its last
moment is held for a breath and laid across its first. Whoever swims in front of the cards
is put under the film, in colour and as a shape, for the app to take out again
(storyFront.ts). They are made to be easy
to play: few frames to look back on, twelve a second, and none where nothing moves.
Needs Pillow and ffmpeg.
"""
import glob, json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageFilter
import heavens, stars
CALLED = dict(invitation='carnival', lab='lab', ocean='ocean', cast='stage', quest='map', scene='cinema', night='night', street='street')
# Rendered at FPS, and every EVERY-th shown, as drawn films are: what one costs a phone is each new picture on the screen.
FPS, EVERY, SOFT, W = 24, 2, 20, 1032
# The middle of each, for a screen no wider than 448 (NARROW in StoryFilm.tsx).
PHONE = 672
# How many rows of the picture each covers: `tall` in StoryFilm.tsx, half as many again.
TALL = dict(scene=176, night=720, street=624)
# All of the sea moves, so it takes the most; its water hides being drawn coarser, though much more so and it blinks at each key frame.
CRF = dict(ocean=29, street=26, night=23)
# Seconds the end is held, and seconds it takes to turn into the beginning. The sea never stops, and the street's day comes round by itself.
HOLD, LAP = dict(ocean=0, street=0), dict(ocean=1, street=0)
# The sheet the diver is put on: as big as they are with their light.
FRONT, HOP = (336, 224), 24
OUT = os.environ.get('OUT', os.path.join(tempfile.gettempdir(), 'stories'))
load = lambda f: Image.open(f).convert('RGB')
def fade(w, h, rows=12): return Image.fromarray(np.repeat(np.minimum(255, (np.arange(h) + 1) * 255 // rows).astype('u1')[:, None], w, 1))
def under(t, shot):
    """A picture of the street, out of doors at t: the sky begins where the film does, and the roofs are softened into it.
    Over the heads of the people the town is pressed a little lower, to leave the sun and the moon some sky to cross."""
    w = shot.width; h, foot = round(416 * w / 688), round(64 * w / 688); up = shot.height - foot; low = shot.crop((0, 0, w, up)).resize((w, round(up * .84)), Image.LANCZOS)
    whole = Image.new('RGBA', (w, h), (120, 90, 90, 0)); whole.paste(low, (0, h - foot - low.height)); whole.paste(shot.crop((0, up, w, shot.height)), (0, h - foot)); a = np.asarray(whole, 'f4')
    k = np.asarray(Image.fromarray(a[..., 3].astype('u1')).filter(ImageFilter.GaussianBlur(w / 688)), 'f4')[..., None] / 255
    im = Image.fromarray(np.clip(heavens.sky(t, w, h) * (1 - k) + a[..., :3] * k, 0, 255).astype('u1')); return heavens.gulls(im, t)
def town(hours, t):
    """The street with nobody in it at t, between the two hours it was pictured at."""
    H = heavens.HOURS; i = max(j for j, h in enumerate(H[:-1]) if h <= t); k = (t - H[i]) / (H[i + 1] - H[i])
    return under(t, Image.fromarray(np.clip(hours[i] * (1 - k) + hours[i + 1] * k, 0, 255).astype('u1'), 'RGBA'))
def swimmer(at, n):
    """The diver alone at n, colours multiplied by how much of them there is, over the whole band."""
    im = np.asarray(Image.open(f'{at}/{n}.png').convert('RGBA'), 'f4') / 255; im = np.concatenate([im[..., :3] * im[..., 3:], im[..., 3:]], 2)
    h = round(im.shape[0] * W / im.shape[1]); im = np.stack([np.asarray(Image.fromarray(im[..., c]).resize((W, h), Image.LANCZOS)) for c in range(4)], 2).clip(0, 1)
    # Lit for the sea; the cards are darker, and a black suit would be lost on them.
    return np.concatenate([np.minimum(im[..., :3] * 1.4, im[..., 3:]), im[..., 3:]], 2)
def sheet(part, left, top):
    """What of it falls on the sheet, when its own corner is at left, top there; what reaches past that fades out."""
    w, h = FRONT; out = np.zeros((h, w, 4), 'f4'); a, b = max(0, left), max(0, top); cut_ = part[b - top:h - top, a - left:w - left]; out[b:b + cut_.shape[0], a:a + cut_.shape[1]] = cut_
    edge = lambda n: np.minimum(1, np.minimum(np.arange(n), np.arange(n)[::-1]) / 12); return Image.fromarray((out * (edge(h)[:, None] * edge(w))[..., None]).round().astype('u1'), 'RGBA')
def box(im, least=.02):
    seen = im[..., 3] > least; ys, xs = np.flatnonzero(seen.any(1)), np.flatnonzero(seen.any(0)); return (xs[0], ys[0], xs[-1] + 1, ys[-1] + 1) if len(xs) else None
def cut(where, name):
    at = f'{OUT}/{name}'; frames = sorted(glob.glob(f'{at}/[0-9]*-[0-9]*.png')); empty = f'{at}/set.png'
    assert {int(os.path.basename(f)[:4]) for f in frames} == set(range(len(frames))), f'{name}: frames missing'
    to, h = f'{where}/{CALLED[name]}', TALL.get(name, 144); still = load(f'{at}/still.png')
    if name == 'street': still = under(0, Image.open(f'{at}/still.png')); hours = [np.asarray(Image.open(f'{at}/hour-{h:05.2f}.png'), 'f4') for h in heavens.HOURS]
    elif name == 'night': back = load(f'{at}/whole.png'); still = stars.draw(still, stars.END)
    else: back = still.resize((W, round(still.height * W / still.width)), Image.LANCZOS)
    base = load(empty) if os.path.exists(empty) else None
    def frame(n):
        nonlocal back, base
        if name == 'street': back = town(hours, n / FPS); base = back.crop((0, back.height - 96, *back.size))
        part = load(frames[n]); x = int(os.path.basename(frames[n])[5:9])
        # The sea is filmed by itself, larger.
        if name == 'ocean': part = part.resize((W, round(part.height * W / part.width)), Image.LANCZOS)
        assert x + part.width <= W, f'{name}: {frames[n]} is wider than the film'
        if base is not None and part.width < W:
            left, right = SOFT if x else -2 * SOFT, part.width - SOFT if x + part.width < W else part.width + 2 * SOFT
            soft = Image.new('L', (part.width + 4 * SOFT, part.height), 0); soft.paste(255, (2 * SOFT + left, 0, 2 * SOFT + right, part.height))
            foot = base.copy(); foot.paste(part, (x, 0), soft.filter(ImageFilter.BoxBlur((SOFT // 2, 0))).crop((2 * SOFT, 0, 2 * SOFT + part.width, part.height)))
        else: foot = part
        full = back.copy(); full.paste(foot, (0, full.height - foot.height), fade(*foot.size))
        if name == 'night': full = stars.draw(full, n / FPS)
        return full.crop((0, full.height - h, W, full.height))
    hold, lap = round(HOLD.get(name, .8) * FPS), round(LAP.get(name, .8) * FPS); last = len(frames) - 1; round_ = len(frames) - (1 if name == 'street' else 0) + hold
    shown = range(lap, round_, EVERY); turn = lambda n: (lambda k: k * k * (3 - 2 * k) if k > 0 else 0)((n - (round_ - lap) + 1) / (lap + 1) if lap else 0)
    under = 0
    if name == 'ocean':
        under = FRONT[1]; divers, way = [], []
        for n in shown:
            im, k = swimmer(at, f'{n:04d}-diver'), turn(n)
            if k: im = im * (1 - k) + swimmer(at, f'{n - (round_ - lap):04d}-diver') * k
            b = box(im); way.append(((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) if b else None); divers.append(b and (b, (im[b[1]:b[3], b[0]:b[2]] * 255).round().astype('u1')))
        # A kick or a flicker of the torch is not to shake the sheet; and it goes by hops, the diver moving about on it between them, for moving it is work for the page.
        near = lambda i: [way[j % len(way)] for j in range(i - 6, i + 7) if way[j % len(way)] and abs(way[j % len(way)][0] - way[i][0]) < 200]
        way = [tuple(round((float(np.mean([p[c] for p in near(i)])) - FRONT[c] / 2) / HOP) * HOP for c in (0, 1)) if p else None for i, p in enumerate(way)]
        tall = round(still.height * W / still.width); alone = swimmer(at, 'diver'); b = box(alone); alone = alone[b[1]:b[3], b[0]:b[2]]
        Image.fromarray((np.concatenate([alone[..., :3] / np.maximum(alone[..., 3:], 1e-3), alone[..., 3:]], 2).clip(0, 1) * 255).round().astype('u1'), 'RGBA').save(f'{to}-diver.webp', quality=82, method=6)
        json.dump(dict(wide=FRONT[0], tall=FRONT[1], under=h, rate=FPS // EVERY, at=[int(b[0] - W // 2), int(b[1] - tall), int(b[2] - b[0])], way=[p and [p[0] - W // 2, p[1] - tall] for p in way]), open(f'{to}-diver.json', 'w'), separators=(',', ':'))
    pipe = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{h + under}', '-r', str(FPS // EVERY), '-i', '-',
        *(a for to_, crop in ((f'{to}.mp4', ''), (f'{to}-phone.mp4', f'crop={PHONE}:{h + under},')) for a in (
        '-vf', f'{crop}mpdecimate=hi=256:lo=128:frac=0.01,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-fps_mode', 'vfr', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'veryslow', '-refs', '2', '-bf', '2', '-g', str(8 * FPS // EVERY), '-crf', str(CRF.get(name, 22)),
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', '-an', to_))], stdin=subprocess.PIPE)
    end = None
    for i, n in enumerate(shown):
        k = turn(n)
        if n >= last: im = end = end or frame(last)
        else: im = frame(n)
        if k > 0: im = Image.blend(im, frame(n - (round_ - lap)), k)
        if under:
            sea, im = im, Image.new('RGB', (W, h + under)); im.paste(sea, (0, 0))
            if way[i]:
                b, part = divers[i]; *rgb, shape = sheet(part, b[0] - way[i][0], b[1] - way[i][1]).split()
                im.paste(Image.merge('RGB', rgb), (W // 2 - FRONT[0], h)); im.paste(Image.merge('RGB', [shape] * 3), (W // 2, h))
        pipe.stdin.write(im.tobytes())
    pipe.stdin.close(); assert pipe.wait() == 0
    still.save(f'{to}.webp', quality=80, method=6)
    print(name, f'{W}x{h}', f'{(round_ - lap) / FPS:.1f}s', *(f'{os.path.getsize(to + e) // 1024} KB' for e in ('.mp4', '-phone.mp4', '.webp')))
if __name__ == '__main__':
    for name in sys.argv[2:] or CALLED: cut(sys.argv[1], name)
