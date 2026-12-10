# frames/*.png -> barbell-curl.webp (transparent), barbell-curl.gif (white), previews on light and dark.
import glob, os, sys
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
fps = 24
files = sorted(glob.glob(os.path.join(HERE, 'frames', '*.png')))
frames = [Image.open(f).convert('RGBA') for f in files]
size = int(sys.argv[1]) if len(sys.argv) > 1 else frames[0].width
frames = [f.resize((size, size), Image.LANCZOS) for f in frames]
ms = round(1000 / fps)
frames[0].save(os.path.join(HERE, 'barbell-curl.webp'), save_all=True, append_images=frames[1:], duration=ms, loop=0, quality=82, method=6)
def on(bg):
    out = []
    for f in frames:
        b = Image.new('RGBA', f.size, bg); b.alpha_composite(f); out.append(b.convert('RGB'))
    return out
w = on((255, 255, 255, 255))
w[0].save(os.path.join(HERE, 'barbell-curl.gif'), save_all=True, append_images=w[1:], duration=ms, loop=0, optimize=True)
for name, bg in (('light', (255, 255, 255, 255)), ('dark', (28, 24, 21, 255))):
    fr = on(bg); fr[0].save(os.path.join(HERE, f'preview-{name}.webp'), save_all=True, append_images=fr[1:], duration=ms, loop=0, quality=85)
for p in ('barbell-curl.webp', 'barbell-curl.gif'):
    print(p, os.path.getsize(os.path.join(HERE, p)) // 1024, 'KB')
