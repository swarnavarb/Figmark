"""Build app/src/assets/zones.webp, the Shop category row's pictures in one file.

One image instead of thirteen: one request, and Vite gives it a hashed name
under /assets/, which is cached for a year. Cells are 2x the 68px they are
shown at. The order must match ZONE_ORDER in app/src/pages/FeedPage.tsx.

    python3 design/zones/build_sprite.py
"""
from pathlib import Path
from PIL import Image

ORDER = ['everything', 'forwarder', 'artist', 'figures', 'models', 'cards', 'wear',
         'tech', 'electronics', 'beauty', 'bags', 'books', 'home']
CELL = 136
here = Path(__file__).parent
sheet = Image.new('RGBA', (CELL * len(ORDER), CELL), (0, 0, 0, 0))
for i, name in enumerate(ORDER):
    sheet.alpha_composite(Image.open(here / f'{name}.webp').convert('RGBA').resize((CELL, CELL), Image.LANCZOS), (i * CELL, 0))
out = here.parent.parent / 'app' / 'src' / 'assets' / 'zones.webp'
sheet.save(out, quality=82, method=6)
print(out, out.stat().st_size, 'bytes')
