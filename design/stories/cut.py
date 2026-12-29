"""
Cuts the films together and puts them where the app reads them.

    OUT=/tmp/stories python cut.py ../../app/src/assets/stories quest night ...

The rolled frames are only as wide as whoever moved in them, so each is laid on
the empty set (soft at the sides, where the two renders differ by a hair). The
picture is `still`, which is also how the film ends. Needs Pillow and ffmpeg.
"""
import glob, os, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFilter
import stars
CALLED = dict(invitation='carnival', lab='lab', ocean='ocean', cast='stage', quest='map', scene='cinema', night='night', street='street')
# All of the sea moves, so it takes the most; its water hides being drawn smaller.
WIDTH, CRF = dict(ocean=1032), dict(ocean=28)
FPS, SOFT = 24, 20
OUT = os.environ.get('OUT', os.path.join(tempfile.gettempdir(), 'stories'))
def fade(im): m = Image.new('L', im.size, 255); [m.paste(int(255 * k / 12), (0, k, im.width, k + 1)) for k in range(12)]; return m
where, names = sys.argv[1], sys.argv[2:] or list(CALLED)
for name in names:
    frames = sorted(glob.glob(f'{OUT}/{name}/[0-9]*-*.png')); empty = f'{OUT}/{name}/set.png'; got = {int(os.path.basename(f)[:4]) for f in frames}
    assert got == set(range(len(frames))), f'{name}: frames missing'
    base = Image.open(empty).convert('RGB') if os.path.exists(empty) else Image.open(frames[0]).convert('RGB')
    w, h = base.width // 2 * 2, base.height // 2 * 2; to = f'{where}/{CALLED[name]}'
    # The night's sky takes part, so its frames are the whole band and the hill is only the foot of them.
    whole = Image.open(f'{OUT}/{name}/whole.png').convert('RGB') if name == 'night' else None
    if whole: h = whole.height // 2 * 2
    pipe = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', str(FPS), '-i', '-',
        '-vf', f'scale={WIDTH.get(name, w)}:-2:flags=lanczos,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'veryslow', '-crf', str(CRF.get(name, 21)),
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', '-an', f'{to}.mp4'], stdin=subprocess.PIPE)
    for f in frames:
        part = Image.open(f).convert('RGB'); x = int(os.path.basename(f)[5:9]); full = base.copy()
        lap = Image.new('L', part.size, 255)
        if part.width < base.width:
            left, right = SOFT if x else -2 * SOFT, part.width - SOFT if x + part.width < base.width else part.width + 2 * SOFT
            soft = Image.new('L', (part.width + 4 * SOFT, part.height), 0); soft.paste(255, (2 * SOFT + left, 0, 2 * SOFT + right, part.height))
            lap = soft.filter(ImageFilter.BoxBlur((SOFT // 2, 0))).crop((2 * SOFT, 0, 2 * SOFT + part.width, part.height))
        full.paste(part, (x, 0), lap)
        if whole: sky = whole.copy(); sky.paste(full, (0, whole.height - full.height), fade(full)); full = stars.draw(sky, int(os.path.basename(f)[:4]) / FPS)
        pipe.stdin.write(full.crop((0, full.height - h, w, full.height)).tobytes())
    pipe.stdin.close(); assert pipe.wait() == 0
    still = Image.open(f'{OUT}/{name}/still.png').convert('RGB'); still = stars.draw(still, stars.END) if whole else still
    still.save(f'{to}.webp', quality=80, method=6)
    print(name, f'{w}x{h}', len(frames), 'frames', *(f'{os.path.getsize(to + e) // 1024} KB' for e in ('.mp4', '.webp')))
